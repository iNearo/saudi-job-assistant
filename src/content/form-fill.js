// Generic form reading and filling. Both functions are passed to
// chrome.scripting.executeScript({ func }) and run inside the page, so each must
// be fully self-contained (no imports, no outside references).
//
// Safety: never reads or fills password, hidden or file inputs, nor bot traps (boxes a person can't
// see or reach, like Workday's "beecatcher"); never clicks submit/apply/next buttons.
//
// Workday handling and the bot-trap rule draw on workday-autofill (MIT,
// github.com/HarshadLambate/workday-autofill). Field colours (blue = check it, yellow = needs you,
// red = answer it yourself) follow application-autofill (MIT, github.com/nusyislam/application-autofill).

export function collectFormFields() {
  const $$ = (s, r = document) => { const o = [...r.querySelectorAll(s)]; for (const h of r.querySelectorAll('*')) if (h.shadowRoot) o.push(...$$(s, h.shadowRoot)); return o; }; const $1 = (s) => $$(s)[0] || null; // also inside open shadow roots (LinkedIn's Easy Apply)
  const ATTR = 'data-sja-id';
  const clean = (s) => (s || '').replace(/\s+/g, ' ').replace(/\*/g, '').trim();
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    const st = getComputedStyle(el);
    return el.getClientRects().length > 0 && (r.width > 0 || r.height > 0)
      && st.visibility !== 'hidden' && st.display !== 'none';
  };

  // Best human-readable label for an element.
  const labelOf = (el) => {
    if (el.id) {
      const l = $1(`label[for="${CSS.escape(el.id)}"]`);
      if (l && clean(l.innerText)) return clean(l.innerText);
    }
    const aria = el.getAttribute('aria-label');
    if (aria) return clean(aria);
    const by = el.getAttribute('aria-labelledby');
    if (by) {
      const t = by.split(/\s+/).map((id) => (el.getRootNode().getElementById?.(id) || document.getElementById(id))?.innerText || '').join(' ');
      if (clean(t)) return clean(t);
    }
    const wrapping = el.closest('label');
    if (wrapping && clean(wrapping.innerText)) return clean(wrapping.innerText);
    // Nearest preceding text inside the field's container.
    let node = el;
    for (let depth = 0; depth < 4 && node; depth++) {
      node = node.parentElement;
      if (!node) break;
      const lbl = node.querySelector('label, legend, h3, h4, p, span');
      if (lbl && !lbl.contains(el) && clean(lbl.innerText) && clean(lbl.innerText).length < 120) {
        return clean(lbl.innerText);
      }
    }
    return clean(el.getAttribute('placeholder') || el.name || '');
  };

  // An option's own text ("Yes"), never its group's question: some forms (LinkedIn) label every
  // radio with the question, which made a saved answer read "question -> question".
  const optionLabel = (el, group) => {
    const ok = (t) => t && t !== group && t.length < 80;
    const own = labelOf(el);
    if (ok(own)) return own;
    // The browser's own label links (work inside shadow roots), then the text right beside the box.
    for (const l of el.labels || []) { const t = clean(l.innerText); if (ok(t)) return t; }
    for (const sib of [el.nextElementSibling, el.previousElementSibling]) {
      const t = clean(sib?.innerText);
      if (ok(t) && !sib.querySelector('input')) return t;
    }
    // The nearest container holding only this box: its text without the question.
    let node = el.parentElement;
    for (let d = 0; d < 3 && node; d++, node = node.parentElement) {
      if (node.querySelectorAll('input[type="radio"], input[type="checkbox"]').length > 1) break;
      const t = clean((node.innerText || '').replace(group, ''));
      if (ok(t)) return t;
    }
    const v = clean(el.value);
    return ok(v) && !/^(on|true|false)$/i.test(v) ? v : own;
  };

  // Question text for a checkbox/radio group.
  const groupQuestion = (el) => {
    const fs = el.closest('fieldset');
    const legend = fs?.querySelector('legend');
    if (legend) return clean(legend.innerText);
    // Walk up; the question is the nearest preceding sibling that isn't another option.
    const isOption = (e) => e.matches('input, label') || e.querySelector('input[type="checkbox"], input[type="radio"]');
    let node = el.parentElement;
    for (let depth = 0; depth < 5 && node; depth++, node = node.parentElement) {
      let prev = node.previousElementSibling;
      while (prev && (!clean(prev.innerText) || isOption(prev))) prev = prev.previousElementSibling;
      if (prev && clean(prev.innerText).length < 120) return clean(prev.innerText);
    }
    return '';
  };

  // Bot traps: a text box a person never sees or reaches (Workday's hidden "beecatcher", an off-screen
  // "leave this empty" field). Filling one marks the application as a bot: never read, never filled.
  const honeypot = (el) => {
    if (el.matches('[data-automation-id="beecatcher"]')) return true;
    const hint = `${el.name} ${el.id} ${typeof el.className === 'string' ? el.className : ''} ${el.getAttribute('autocomplete') || ''} ${el.getAttribute('aria-label') || ''} ${el.placeholder || ''}`;
    if (/honey ?pot|\bhpot\b|bot.?(trap|check|catcher)|leave (this )?(field )?(blank|empty)|do ?not ?fill|اتركه فارغ|لا تعبئ/i.test(hint)) return true;
    const r = el.getBoundingClientRect();
    const away = r.right + scrollX < 0 || r.bottom + scrollY < 0 || r.left + scrollX > document.documentElement.scrollWidth + 50;
    const seeThrough = el.checkVisibility && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
    const unreachable = el.tabIndex < 0 || !!el.closest('[aria-hidden="true"]');
    return (away || seeThrough || (r.width <= 1 && r.height <= 1)) && unreachable;
  };

  // Workday splits dates into Month / Day / Year boxes and repeats blocks ("Work Experience 2"): a bare
  // label ("Month", "Job Title") says too little — add the field's question and its numbered block.
  const inContext = (el, label) => {
    let out = label;
    const part = (el.getAttribute('data-automation-id') || '').match(/^dateSection(Month|Day|Year)-input$/);
    if (part || /^(month|day|year|mm|dd|yyyy|yy|الشهر|اليوم|السنة)$/i.test(label)) {
      const box = el.closest('[data-automation-id^="formField-"], fieldset, [role="group"]');
      const q = box && clean(box.querySelector('label, legend')?.innerText);
      out = `${q && q !== label && q.length < 80 ? `${q} — ` : ''}${part ? part[1] : label}`;
    }
    const block = el.closest('[data-automation-id^="workExperience-"], [data-automation-id^="education-"], [data-automation-id^="language-"], [data-automation-id^="certification-"], [role="group"][aria-labelledby]');
    if (block) {
      const by = block.getAttribute('aria-labelledby');
      const h = by ? document.getElementById(by.split(/\s+/)[0]) : block.querySelector('h2, h3, h4, h5, [role="heading"]');
      const title = clean(h?.innerText);
      if (title && title.length < 60 && /\d/.test(title) && !out.startsWith(title)) out = `${title} — ${out}`;
    }
    return out;
  };

  // Continue numbering after ids from earlier reads, so new fields never reuse an id.
  let n = Math.max(0, ...[...$$(`[${ATTR}]`)].map((e) => Number(e.getAttribute(ATTR).slice(1)) || 0));
  const idFor = (el) => {
    if (!el.getAttribute(ATTR)) el.setAttribute(ATTR, `f${++n}`);
    return el.getAttribute(ATTR);
  };

  const fields = [];
  const skipTypes = new Set(['password', 'hidden', 'file', 'submit', 'button', 'reset', 'image']);
  const seenCombos = new Set();

  for (const el of $$('input, textarea, select, [role="combobox"], [aria-haspopup="listbox"]')) {
    const type = (el.getAttribute('type') || '').toLowerCase();
    if (skipTypes.has(type)) continue;
    if (/pass(word)?|otp|captcha/i.test(`${el.name} ${el.id} ${el.autocomplete}`)) continue;
    const isBox = type === 'checkbox' || type === 'radio';
    // Custom checkboxes often hide the real input; check its label instead.
    const target = isBox && !visible(el) ? (el.closest('label') || el.parentElement) : el;
    if (!target || !visible(target)) continue;
    if (el.disabled) continue;
    if (!isBox && el.tagName !== 'SELECT' && honeypot(el)) continue;

    if (isBox) {
      const group = groupQuestion(el);
      fields.push({
        id: idFor(el),
        kind: type,
        group,
        label: optionLabel(el, group),
        checked: el.checked,
      });
    } else if (el.tagName === 'SELECT') {
      fields.push({
        id: idFor(el),
        kind: 'select',
        label: inContext(el, labelOf(el)),
        value: el.selectedOptions[0]?.text?.trim() || '',
        options: [...el.options].map((o) => o.text.trim()).filter(Boolean).slice(0, 300),
      });
    } else if (el.matches('[role="combobox"], [aria-haspopup="listbox"], [data-uxi-widget-type="selectinput"]') || (el.readOnly && el.tagName === 'INPUT')) {
      const root = el.closest('[role="combobox"]') || el;
      if (seenCombos.has(root)) continue;
      seenCombos.add(root);
      fields.push({
        id: idFor(el),
        kind: 'combobox',
        label: inContext(el, labelOf(el)),
        value: clean(el.value || el.innerText),
      });
    } else {
      fields.push({
        id: idFor(el),
        kind: el.tagName === 'TEXTAREA' ? 'textarea' : type || 'text',
        label: inContext(el, labelOf(el)),
        value: el.value || '',
        required: el.required || el.getAttribute('aria-required') === 'true',
      });
    }
  }

  return { url: location.href, title: document.title, fields: fields.slice(0, 150) };
}

// `changes`: [{ id, kind, value, alts? }] — value is a string; for checkbox/radio "true"/"false".
// alts: the same answer in other words ("ذكر" -> "male", "m"), tried when the value isn't an option.
export async function applyFormFill(changes) {
  const $$ = (s, r = document) => { const o = [...r.querySelectorAll(s)]; for (const h of r.querySelectorAll('*')) if (h.shadowRoot) o.push(...$$(s, h.shadowRoot)); return o; }; const $1 = (s) => $$(s)[0] || null; // also inside open shadow roots (LinkedIn's Easy Apply)
  const ATTR = 'data-sja-id';
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // Same folding as option-match.js: Arabic letter variants and punctuation don't stop a match.
  const norm = (s) => String(s || '').toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
    .replace(/['’`]/g, '').replace(/[^\p{L}\p{N}+]+/gu, ' ').trim();
  // Blue: filled by the assistant — the user may want to check it (see markFieldStates).
  const mark = (el) => { el.style.outline = '2px solid #2563eb'; el.style.outlineOffset = '2px'; el.title = 'عبّاه المساعد — راجعه'; };

  // React/Vue-friendly value setter.
  const setNativeValue = (el, value) => {
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };

  const clickLike = (el) => {
    el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    el.click();
  };

  // First the exact text, then the same answer in other words; whole words only for short ones.
  const pickText = (texts, wants) => {
    const list = texts.map((t, i) => ({ i, n: norm(t) })).filter((x) => x.n);
    for (const w of wants) { const hit = list.find((x) => x.n === w); if (hit) return hit.i; }
    for (const w of wants) { const hit = list.find((x) => x.n.startsWith(`${w} `) || x.n.startsWith(w) && w.length >= 3); if (hit) return hit.i; }
    for (const w of wants) { const hit = list.find((x) => ` ${x.n} `.includes(` ${w} `) || (w.length >= 4 && x.n.includes(w))); if (hit) return hit.i; }
    return -1;
  };
  const wantsOf = (c) => [...new Set([c.value, ...(c.alts || [])].map(norm).filter(Boolean))];
  const findOption = (c) => {
    const opts = [...$$('[role="option"], [data-automation-id="promptOption"], [data-automation-id="promptLeafNode"], [role="listbox"] li, ul[class*="option"] li, li[class*="option"], div[class*="option"]')]
      .filter((o) => o.offsetParent !== null && norm(o.innerText));
    const i = pickText(opts.map((o) => o.innerText), wantsOf(c));
    return i >= 0 ? opts[i] : null;
  };
  // Workday's date parts take typed digits only: type them the way a keyboard would.
  const typeInto = (el, value) => {
    el.focus();
    el.select?.();
    const typed = document.execCommand && document.execCommand('insertText', false, value);
    if (!typed || el.value.replace(/\D/g, '') !== String(value).replace(/\D/g, '')) setNativeValue(el, value);
  };

  const results = [];
  for (const c of changes) {
    const el = $1(`[${ATTR}="${c.id}"]`);
    if (!el) { results.push({ id: c.id, ok: false, error: 'الحقل اختفى من الصفحة' }); continue; }
    // Let the user follow along: bring each field into view before filling it.
    el.scrollIntoView({ block: 'center' });
    await sleep(150);
    try {
      if (c.kind === 'checkbox' || c.kind === 'radio') {
        const want = c.value === 'true';
        if (el.checked !== want) {
          const lbl = el.closest('label') || (el.id && $1(`label[for="${CSS.escape(el.id)}"]`));
          clickLike(lbl || el);
          await sleep(50);
          if (el.checked !== want) clickLike(el);
        }
        mark(el.closest('label') || el.parentElement || el);
        results.push({ id: c.id, ok: el.checked === want });
      } else if (c.kind === 'select') {
        const i = pickText([...el.options].map((o) => o.text), wantsOf(c));
        const opt = i >= 0 ? el.options[i] : null;
        if (!opt) throw new Error('الخيار غير موجود');
        el.value = opt.value;
        el.dispatchEvent(new Event('change', { bubbles: true }));
        mark(el);
        results.push({ id: c.id, ok: true });
      } else if (c.kind === 'combobox') {
        clickLike(el);
        await sleep(300);
        const typeable = el.tagName === 'INPUT' && !el.readOnly ? el
          : el.querySelector('input:not([readonly])') || document.activeElement;
        if (typeable && typeable.tagName === 'INPUT' && !typeable.readOnly) {
          setNativeValue(typeable, c.value);
          await sleep(700);
        }
        let opt = findOption(c);
        // Workday's search boxes list matches only after Enter.
        if (!opt && typeable?.tagName === 'INPUT') {
          for (const type of ['keydown', 'keyup']) typeable.dispatchEvent(new KeyboardEvent(type, { bubbles: true, key: 'Enter', code: 'Enter', keyCode: 13 }));
          for (let t = 0; t < 6 && !opt; t++) { await sleep(300); opt = findOption(c); }
        }
        if (!opt) throw new Error('ما لقينا الخيار في القائمة — اختره يدوياً');
        clickLike(opt);
        await sleep(200);
        mark(el);
        results.push({ id: c.id, ok: true });
      } else if (/^dateSection(Month|Day|Year)-input$/.test(el.getAttribute('data-automation-id') || '')) {
        typeInto(el, String(c.value));
        el.blur();
        mark(el);
        results.push({ id: c.id, ok: el.value.replace(/\D/g, '') !== '' });
      } else {
        el.focus();
        setNativeValue(el, c.value);
        // A text box with a suggestion list (city on LinkedIn, many ATS forms): typing alone isn't accepted,
        // the matching suggestion has to be picked.
        const typeahead = el.getAttribute('role') === 'combobox' || el.getAttribute('aria-autocomplete') || el.getAttribute('aria-controls') || el.getAttribute('list');
        if (typeahead) {
          el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: String(c.value).slice(-1) }));
          el.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: String(c.value).slice(-1) }));
          let opt = null;
          for (let t = 0; t < 8 && !opt; t++) { await sleep(250); opt = findOption(c); }
          if (opt) { clickLike(opt); await sleep(250); }
        } else el.blur();
        mark(el);
        results.push({ id: c.id, ok: true });
      }
    } catch (err) {
      results.push({ id: c.id, ok: false, error: String(err.message || err) });
    }
    await sleep(120);
  }
  return results;
}

// Colours on the form, so the user sees at a glance what to look at:
//   blue   = filled by the assistant (check it),
//   yellow = a required field still empty (needs you),
//   red    = a question about using AI / an AI trap (answer it yourself).
// `filled` / `traps`: data-sja-id values. Returns how many fields of each colour.
export function markFieldStates({ filled = [], traps = [] } = {}) {
  const $$ = (s, r = document) => { const o = [...r.querySelectorAll(s)]; for (const h of r.querySelectorAll('*')) if (h.shadowRoot) o.push(...$$(s, h.shadowRoot)); return o; };
  const COLOR = { filled: '#2563eb', need: '#d97706', trap: '#dc2626' };
  const TIP = { filled: 'عبّاه المساعد — راجعه', need: 'مطلوب وفاضي — يحتاجك', trap: 'سؤال عن استخدام الذكاء الاصطناعي — جاوبه بنفسك' };
  const isBox = (el) => el.type === 'checkbox' || el.type === 'radio';
  const paint = (el, kind) => {
    const t = isBox(el) ? (el.closest('label') || el.parentElement || el) : el;
    t.style.outline = `2px solid ${COLOR[kind]}`;
    t.style.outlineOffset = '2px';
    t.title = TIP[kind];
  };
  const visible = (el) => el.getClientRects().length > 0 || (isBox(el) && (el.closest('label') || el.parentElement)?.getClientRects().length > 0);
  const empty = (el) => {
    if (isBox(el)) return el.type === 'radio' ? !(el.name && $$(`input[type="radio"][name="${CSS.escape(el.name)}"]`).some((r) => r.checked)) && !el.checked : !el.checked;
    if (el.tagName === 'SELECT') return !el.value || el.selectedIndex <= 0 && /^(|select.*|choose.*|اختر.*|--.*)$/i.test((el.selectedOptions[0]?.text || '').trim());
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') return !el.value;
    return /^(|select one|select|choose|اختر.*)$/i.test((el.innerText || '').trim());
  };
  const filledSet = new Set(filled);
  const trapSet = new Set(traps);
  const count = { filled: 0, need: 0, trap: 0 };
  for (const el of $$('[data-sja-id]')) {
    if (!visible(el)) continue;
    const id = el.getAttribute('data-sja-id');
    let kind = '';
    if (trapSet.has(id)) kind = 'trap';
    else if (filledSet.has(id) && !(isBox(el) && !el.checked)) kind = 'filled';
    else if ((el.required || el.getAttribute('aria-required') === 'true') && empty(el)) kind = 'need';
    if (!kind) continue;
    paint(el, kind);
    count[kind]++;
  }
  // A small key in the corner (once per page), only when something is coloured.
  if (count.filled + count.need + count.trap > 0 && !document.getElementById('sja-legend')) {
    const box = document.createElement('div');
    box.id = 'sja-legend';
    box.dir = 'rtl';
    Object.assign(box.style, {
      position: 'fixed', top: '12px', left: '12px', zIndex: '2147483645', background: 'rgba(17, 24, 39, 0.9)', color: '#fff',
      font: '12px/1.6 system-ui, sans-serif', padding: '6px 10px', borderRadius: '8px', display: 'flex', gap: '10px', alignItems: 'center',
    });
    for (const k of ['filled', 'need', 'trap']) {
      const item = document.createElement('span');
      const dot = document.createElement('span');
      Object.assign(dot.style, { display: 'inline-block', width: '10px', height: '10px', borderRadius: '2px', background: COLOR[k], marginInlineEnd: '4px', verticalAlign: 'middle' });
      item.append(dot, { filled: 'عبّيناه، راجعه', need: 'يحتاجك', trap: 'جاوبه بنفسك' }[k]);
      box.append(item);
    }
    const close = document.createElement('button');
    close.textContent = '×';
    close.setAttribute('aria-label', 'إخفاء');
    Object.assign(close.style, { background: 'none', border: '0', color: '#fff', cursor: 'pointer', font: 'inherit', padding: '0 2px' });
    close.addEventListener('click', () => box.remove());
    box.append(close);
    document.documentElement.append(box);
  }
  return count;
}
