// Generic form reading and filling. Both functions are passed to
// chrome.scripting.executeScript({ func }) and run inside the page, so each must
// be fully self-contained (no imports, no outside references).
//
// Safety: never reads or fills password, hidden or file inputs; never clicks
// submit/apply/next buttons. The user always reviews and submits.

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
        label: labelOf(el),
        value: el.selectedOptions[0]?.text?.trim() || '',
        options: [...el.options].map((o) => o.text.trim()).filter(Boolean).slice(0, 300),
      });
    } else if (el.matches('[role="combobox"], [aria-haspopup="listbox"]') || (el.readOnly && el.tagName === 'INPUT')) {
      const root = el.closest('[role="combobox"]') || el;
      if (seenCombos.has(root)) continue;
      seenCombos.add(root);
      fields.push({
        id: idFor(el),
        kind: 'combobox',
        label: labelOf(el),
        value: clean(el.value || el.innerText),
      });
    } else {
      fields.push({
        id: idFor(el),
        kind: el.tagName === 'TEXTAREA' ? 'textarea' : type || 'text',
        label: labelOf(el),
        value: el.value || '',
        required: el.required || el.getAttribute('aria-required') === 'true',
      });
    }
  }

  return { url: location.href, title: document.title, fields: fields.slice(0, 150) };
}

// `changes`: [{ id, kind, value }] — value is a string; for checkbox/radio "true"/"false".
export async function applyFormFill(changes) {
  const $$ = (s, r = document) => { const o = [...r.querySelectorAll(s)]; for (const h of r.querySelectorAll('*')) if (h.shadowRoot) o.push(...$$(s, h.shadowRoot)); return o; }; const $1 = (s) => $$(s)[0] || null; // also inside open shadow roots (LinkedIn's Easy Apply)
  const ATTR = 'data-sja-id';
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const norm = (s) => (s || '').toLowerCase().replace(/\s+/g, ' ').trim();
  const mark = (el) => { el.style.outline = '2px solid #0b6e4f'; el.style.outlineOffset = '2px'; };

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

  const findOption = (value) => {
    const want = norm(value);
    const opts = [...$$('[role="option"], [role="listbox"] li, ul[class*="option"] li, li[class*="option"], div[class*="option"]')]
      .filter((o) => o.offsetParent !== null && norm(o.innerText));
    return opts.find((o) => norm(o.innerText) === want)
      || opts.find((o) => norm(o.innerText).startsWith(want))
      || opts.find((o) => norm(o.innerText).includes(want));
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
        const opt = [...el.options].find((o) => norm(o.text) === norm(c.value))
          || [...el.options].find((o) => norm(o.text).includes(norm(c.value)));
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
        const opt = findOption(c.value);
        if (!opt) throw new Error('ما لقينا الخيار في القائمة — اختره يدوياً');
        clickLike(opt);
        await sleep(200);
        mark(el);
        results.push({ id: c.id, ok: true });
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
          for (let t = 0; t < 8 && !opt; t++) { await sleep(250); opt = findOption(c.value); }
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
