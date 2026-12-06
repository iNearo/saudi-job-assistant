// Live "what the assistant is doing" bar on the work tab (injected with chrome.scripting).
// Self-contained: executeScript serializes only this function.
// recent: the run's last few lines (oldest first), shown faded above the current one — a short live log.
// mode 'dry': a test run (dev mode) — a tag on the bar says nothing will really be sent.
export function showActivity(text, kind, recent = [], mode = '', scores = []) {
  const $$ = (s, r = document) => { const o = [...r.querySelectorAll(s)]; for (const h of r.querySelectorAll('*')) if (h.shadowRoot) o.push(...$$(s, h.shadowRoot)); return o; }; const $1 = (s) => $$(s)[0] || null; // also inside open shadow roots (LinkedIn's Easy Apply)
  const ID = 'sja-activity';
  let bar = document.getElementById(ID);
  const fresh = !bar; // a new page: show the current line at once (typing it again would look like it vanished)
  window.__sjaLast = text ? [text, kind, recent, mode, scores] : null; // bar-boot.js puts it back if the page wipes it
  if (!text) { bar?.remove(); document.getElementById('sja-cursor')?.remove(); return; }
  if (!bar) {
    bar = document.createElement('div');
    bar.id = ID;
    bar.setAttribute('role', 'status');
    bar.setAttribute('dir', 'rtl');
    const s = bar.style;
    Object.assign(s, {
      position: 'fixed', left: '50%', bottom: '18px', transform: 'translateX(-50%)',
      zIndex: '2147483647', maxWidth: 'min(640px, 92vw)', padding: '10px 16px 10px 14px',
      borderRadius: '14px', background: 'rgba(17, 24, 39, 0.92)', color: '#fff',
      font: '600 14px/1.5 system-ui, "Segoe UI", Tahoma, sans-serif', boxShadow: '0 8px 30px rgba(0,0,0,.25)',
      display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: '4px', pointerEvents: 'none', transition: 'opacity .2s',
    });
    const past = document.createElement('div');
    past.className = 'sja-past';
    // The run's log so far: 6 lines tall, scrolls back (mouse wheel) to everything done on this run.
    Object.assign(past.style, { font: '500 12.5px/1.5 system-ui, "Segoe UI", Tahoma, sans-serif', color: 'rgba(255,255,255,.82)', display: 'flex', flexDirection: 'column', gap: '2px', maxHeight: '9.4em', overflowY: 'auto', pointerEvents: 'auto', overscrollBehavior: 'contain' });
    const row = document.createElement('div');
    Object.assign(row.style, { display: 'flex', alignItems: 'center', gap: '10px' });
    const dot = document.createElement('span');
    dot.className = 'sja-dot';
    Object.assign(dot.style, { width: '10px', height: '10px', borderRadius: '50%', background: '#22c55e', flex: 'none', boxShadow: '0 0 0 0 rgba(34,197,94,.7)', animation: 'sja-pulse 1.4s infinite' });
    const label = document.createElement('span');
    label.className = 'sja-text';
    const style = document.createElement('style');
    style.textContent = '@keyframes sja-pulse{0%{box-shadow:0 0 0 0 rgba(34,197,94,.7)}70%{box-shadow:0 0 0 10px rgba(34,197,94,0)}100%{box-shadow:0 0 0 0 rgba(34,197,94,0)}}#sja-activity .sja-past{scrollbar-width:thin;scrollbar-color:rgba(255,255,255,.28) transparent}#sja-activity .sja-past::-webkit-scrollbar{width:6px}#sja-activity .sja-past::-webkit-scrollbar-thumb{background:rgba(255,255,255,.28);border-radius:3px}#sja-activity .sja-past::-webkit-scrollbar-track{background:transparent}';
    row.append(dot, label);
    const tag = document.createElement('div');
    tag.className = 'sja-mode';
    Object.assign(tag.style, { alignSelf: 'flex-start', display: 'none', alignItems: 'center', gap: '7px', padding: '3px 10px', borderRadius: '999px', background: '#b8f36b', color: '#16181a', font: '800 12px/1.5 system-ui, "Segoe UI", Tahoma, sans-serif' });
    tag.textContent = 'وضع التطوير · تجربة — ما راح ينرسل أي طلب';
    // Test run: each site's score against its target ("Bayt 2 من 3"), a strip above the log.
    const board = document.createElement('div');
    board.className = 'sja-scores';
    Object.assign(board.style, { display: 'none', flexWrap: 'wrap', gap: '6px', paddingBottom: '6px', borderBottom: '1px solid rgba(255,255,255,.14)' });
    // A handle to drag the bar out of the way (kept for the next pages too).
    const grip = document.createElement('div');
    grip.className = 'sja-grip';
    grip.title = 'اسحب لتحريك الشريط';
    Object.assign(grip.style, { alignSelf: 'stretch', height: '14px', margin: '-6px 0 0', cursor: 'grab', pointerEvents: 'auto', display: 'flex', justifyContent: 'center', alignItems: 'center', touchAction: 'none' });
    const knob = document.createElement('span');
    Object.assign(knob.style, { width: '44px', height: '5px', borderRadius: '9px', background: 'rgba(255,255,255,.4)' });
    grip.append(knob);
    grip.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      grip.setPointerCapture(e.pointerId);
      grip.style.cursor = 'grabbing';
      const r = bar.getBoundingClientRect();
      const dx = e.clientX - r.left, dy = e.clientY - r.top;
      const move = (ev) => {
        const pos = { left: Math.max(0, Math.min(innerWidth - 80, ev.clientX - dx)), top: Math.max(0, Math.min(innerHeight - 40, ev.clientY - dy)) };
        window.__sjaPos = pos;
        Object.assign(bar.style, { left: `${pos.left}px`, top: `${pos.top}px`, bottom: 'auto', transform: 'none' });
      };
      const up = () => {
        grip.removeEventListener('pointermove', move);
        grip.style.cursor = 'grab';
        if (window.__sjaPos) globalThis.chrome?.storage?.local?.set({ sjaBarPos: window.__sjaPos }).catch?.(() => {});
      };
      grip.addEventListener('pointermove', move);
      grip.addEventListener('pointerup', up, { once: true });
      grip.addEventListener('pointercancel', up, { once: true });
    });
    if (!window.__sjaPos) globalThis.chrome?.storage?.local?.get('sjaBarPos').then((r) => { if (r?.sjaBarPos && !window.__sjaPos) { window.__sjaPos = r.sjaBarPos; Object.assign(bar.style, { left: `${r.sjaBarPos.left}px`, top: `${r.sjaBarPos.top}px`, bottom: 'auto', transform: 'none' }); } }).catch(() => {});
    bar.append(grip, style, tag, board, past, row);
    document.documentElement.append(bar);
  }
  const modeTag = bar.querySelector('.sja-mode');
  if (modeTag) modeTag.style.display = mode === 'dry' ? 'inline-flex' : 'none';
  const board = bar.querySelector('.sja-scores');
  const boardSig = JSON.stringify(scores || []);
  if (board && board.dataset.sig !== boardSig) {
    board.dataset.sig = boardSig;
    board.style.display = mode === 'dry' && scores?.length ? 'flex' : 'none';
    board.replaceChildren(...(scores || []).map((x) => {
      const tries = x.ok + x.helped + x.failed;
      const color = x.ok >= x.target ? '#4ade80' : tries >= 2 * x.target ? '#f87171' : tries ? '#fbbf24' : 'rgba(255,255,255,.6)';
      const chip = document.createElement('span');
      Object.assign(chip.style, { display: 'inline-flex', flexDirection: 'column', gap: '3px', padding: '4px 9px', borderRadius: '9px', background: 'rgba(255,255,255,.08)', font: '700 12px/1.3 system-ui, "Segoe UI", Tahoma, sans-serif', minWidth: '84px', flex: '1 1 0' }); // stretches across the bar, like the log under it
      const head = document.createElement('span');
      head.style.display = 'flex'; head.style.justifyContent = 'space-between'; head.style.gap = '8px';
      const name = document.createElement('span'); name.textContent = x.name;
      const num = document.createElement('b'); num.textContent = `${x.ok} من ${x.target}`; num.style.color = color;
      head.append(name, num);
      const segs = document.createElement('span');
      segs.style.display = 'flex'; segs.style.gap = '2px';
      for (let i = 0; i < x.target; i++) {
        const seg = document.createElement('i');
        Object.assign(seg.style, { flex: '1', height: '5px', borderRadius: '9px', background: i < x.ok ? '#4ade80' : i < x.ok + x.helped ? '#60a5fa' : 'rgba(255,255,255,.18)' });
        segs.append(seg);
      }
      chip.append(head, segs);
      chip.title = [x.helped ? `${x.helped} بمساعدتك` : '', x.failed ? `فشل ${x.failed}` : ''].filter(Boolean).join(' · ');
      return chip;
    }));
  }
  bar.querySelector('.sja-dot').style.background = kind === 'skipped' ? '#f59e0b' : kind === 'applied' ? '#3b82f6' : '#22c55e';
  // Each new step types itself out, so the eye goes to what's happening now.
  const label = bar.querySelector('.sja-text');
  const full = `مساعد التقديم: ${String(text).slice(0, 160)}`;
  if (fresh) { label.dataset.full = full; label.textContent = full; }
  else if (label.dataset.full !== full) {
    label.dataset.full = full;
    // Paced by the clock on animation frames (smooth even when the page is busy), ~55 letters a second.
    cancelAnimationFrame(window.__sjaTyping);
    const t0 = performance.now();
    const step = (now) => {
      const n = Math.min(full.length, Math.floor((now - t0) * 0.055));
      // The rest of the line is there but see-through, so the bar keeps its size instead of growing letter by letter.
      const rest = document.createElement('span');
      rest.style.opacity = '0';
      rest.textContent = full.slice(n);
      label.replaceChildren(full.slice(0, n), rest);
      if (n < full.length) window.__sjaTyping = requestAnimationFrame(step);
    };
    window.__sjaTyping = requestAnimationFrame(step);
  }
  // Every click the assistant makes on this page (site flows, links, check boxes — not only the ones
  // announced with highlightTarget) moves the pointer there and flashes the spot. This world's click
  // only: the page's own scripts are untouched.
  if (!window.__sjaClickHook) {
    window.__sjaClickHook = true;
    const realClick = HTMLElement.prototype.click;
    HTMLElement.prototype.click = function () {
      try {
        const c = document.getElementById('sja-cursor');
        const r = this.getClientRects().length ? this.getBoundingClientRect() : null;
        if (c && r) {
          c.style.left = `${Math.round(r.left + Math.min(r.width / 2, 40))}px`;
          c.style.top = `${Math.round(r.top + r.height / 2)}px`;
          const ring = document.createElement('div');
          Object.assign(ring.style, { position: 'fixed', left: `${r.left - 6}px`, top: `${r.top - 6}px`, width: `${r.width + 12}px`, height: `${r.height + 12}px`, border: '3px solid #22c55e', borderRadius: '10px', zIndex: '2147483646', pointerEvents: 'none', transition: 'opacity .6s' });
          document.documentElement.append(ring); try { ring.popover = 'manual'; Object.assign(ring.style, { inset: 'auto', margin: '0', padding: '0', background: 'transparent', overflow: 'visible' }); ring.showPopover(); } catch { /* plain layer */ }
          setTimeout(() => { ring.style.opacity = '0'; setTimeout(() => ring.remove(), 650); }, 400);
        }
      } catch { /* the click itself must still happen */ }
      return realClick.call(this);
    };
  }
  // The pointer stays on the page the whole run (parked by the bar until it moves to a field or button).
  if (!document.getElementById('sja-cursor')) {
    const c = document.createElement('div');
    c.id = 'sja-cursor';
    c.innerHTML = '<svg width="26" height="26" viewBox="0 0 24 24"><path d="M4 2l15 11-6.5 1.2L16 21l-3 1.4-3.4-6.6L4 20z" fill="#111827" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    Object.assign(c.style, { position: 'fixed', left: `${innerWidth / 2}px`, top: `${innerHeight - 90}px`, zIndex: '2147483647', pointerEvents: 'none', transition: 'left .45s ease, top .45s ease', filter: 'drop-shadow(0 2px 4px rgba(0,0,0,.35))' });
    document.documentElement.append(c);
  }
  // Above everything, the site's own pop-ups too: a site dialog (LinkedIn's Easy Apply) sits in the
  // browser's top layer, over any z-index. The bar and pointer go there as well, and are lifted back
  // on top whenever a newer dialog or pop-up opens.
  const cursor = document.getElementById('sja-cursor');
  const others = [...document.querySelectorAll(':modal, :popover-open')].filter((el) => el !== bar && el !== cursor);
  const sig = others.length + '|' + others.map((el) => el.id || el.className || el.tagName).join(',');
  for (const el of [bar, cursor]) {
    if (!el) continue;
    try {
      if (!el.popover) {
        el.popover = 'manual';
        // the browser's pop-up look (centered box, border, white) is not wanted
        Object.assign(el.style, { inset: 'auto', margin: '0', border: 'none', overflow: 'visible' });
        if (el === bar) Object.assign(el.style, { left: '50%', bottom: '18px', padding: '10px 16px 10px 14px', background: 'rgba(17, 24, 39, 0.92)', color: '#fff' });
        else Object.assign(el.style, { left: el.style.left || `${innerWidth / 2}px`, top: el.style.top || `${innerHeight - 90}px`, padding: '0', background: 'transparent' });
      }
      if (!el.matches(':popover-open')) el.showPopover();
      else if (el.dataset.top !== sig && others.length) {
        const keep = el.querySelector('.sja-past')?.scrollTop;
        el.hidePopover(); el.showPopover();
        if (keep != null) el.querySelector('.sja-past').scrollTop = keep;
      }
      el.dataset.top = sig;
    } catch { /* no popover support: stays a plain fixed layer */ }
  }
  // Where the user dragged it (the top-layer setup above puts it back in the middle otherwise).
  if (window.__sjaPos) {
    const p = window.__sjaPos;
    Object.assign(bar.style, { left: `${Math.min(p.left, innerWidth - 80)}px`, top: `${Math.min(p.top, innerHeight - 40)}px`, bottom: 'auto', transform: 'none' });
  }
  const past = bar.querySelector('.sja-past');
  const lines = recent.map((t) => `• ${String(t).slice(0, 220)}`);
  // Redraw only when the log changed, and stay where the user scrolled unless they were at the bottom.
  const key = lines.join('|');
  if (past.dataset.lines !== key) {
    const atBottom = past.scrollHeight - past.scrollTop - past.clientHeight < 8;
    past.dataset.lines = key;
    past.replaceChildren(...lines.map((t) => { const line = document.createElement('div'); line.textContent = t; return line; }));
    if (atBottom) past.scrollTop = past.scrollHeight;
  }
}

// Ring around the element we're about to touch, so the user sees it before it happens.
export async function highlightTarget(selector, ms = 650) {
  const $$ = (s, r = document) => { const o = [...r.querySelectorAll(s)]; for (const h of r.querySelectorAll('*')) if (h.shadowRoot) o.push(...$$(s, h.shadowRoot)); return o; }; const $1 = (s) => $$(s)[0] || null; // also inside open shadow roots (LinkedIn's Easy Apply)
  // A visible pointer (not the real mouse) that glides to what the assistant is about to touch.
  const glide = async (el) => {
    let c = document.getElementById('sja-cursor');
    if (!c) {
      c = document.createElement('div');
      c.id = 'sja-cursor';
      c.innerHTML = '<svg width="26" height="26" viewBox="0 0 24 24"><path d="M4 2l15 11-6.5 1.2L16 21l-3 1.4-3.4-6.6L4 20z" fill="#111827" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
      Object.assign(c.style, { position: 'fixed', left: `${innerWidth / 2}px`, top: `${innerHeight - 90}px`, zIndex: '2147483647', pointerEvents: 'none', transition: 'left .45s ease, top .45s ease', filter: 'drop-shadow(0 2px 4px rgba(0,0,0,.35))' });
      document.documentElement.append(c);
      await new Promise((r) => setTimeout(r, 30));
    }
    const r = el.getBoundingClientRect();
    c.style.left = `${Math.round(r.left + Math.min(r.width / 2, 40))}px`;
    c.style.top = `${Math.round(r.top + r.height / 2)}px`;
    await new Promise((res) => setTimeout(res, 480));
    return c;
  };
  const el = $1(selector);
  if (!el) return false;
  el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  await new Promise((r) => setTimeout(r, 250));
  await glide(el);
  const r = el.getBoundingClientRect();
  const ring = document.createElement('div');
  Object.assign(ring.style, {
    position: 'fixed', left: `${r.left - 6}px`, top: `${r.top - 6}px`, width: `${r.width + 12}px`, height: `${r.height + 12}px`,
    border: '3px solid #22c55e', borderRadius: '10px', boxShadow: '0 0 0 4px rgba(34,197,94,.25)',
    zIndex: '2147483646', pointerEvents: 'none', transition: 'opacity .25s',
  });
  document.documentElement.append(ring); try { ring.popover = 'manual'; Object.assign(ring.style, { inset: 'auto', margin: '0', padding: '0', background: 'transparent', overflow: 'visible' }); ring.showPopover(); } catch { /* plain layer */ }
  await new Promise((res) => setTimeout(res, ms));
  ring.style.opacity = '0';
  setTimeout(() => ring.remove(), 300);
  return true;
}

// The pointer visits each field about to be filled, in order (at most 8), so the user can follow along.
export async function pointAtFields(selectors) {
  const $$ = (s, r = document) => { const o = [...r.querySelectorAll(s)]; for (const h of r.querySelectorAll('*')) if (h.shadowRoot) o.push(...$$(s, h.shadowRoot)); return o; }; const $1 = (s) => $$(s)[0] || null; // also inside open shadow roots (LinkedIn's Easy Apply)
  // A visible pointer (not the real mouse) that glides to what the assistant is about to touch.
  const glide = async (el) => {
    let c = document.getElementById('sja-cursor');
    if (!c) {
      c = document.createElement('div');
      c.id = 'sja-cursor';
      c.innerHTML = '<svg width="26" height="26" viewBox="0 0 24 24"><path d="M4 2l15 11-6.5 1.2L16 21l-3 1.4-3.4-6.6L4 20z" fill="#111827" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
      Object.assign(c.style, { position: 'fixed', left: `${innerWidth / 2}px`, top: `${innerHeight - 90}px`, zIndex: '2147483647', pointerEvents: 'none', transition: 'left .45s ease, top .45s ease', filter: 'drop-shadow(0 2px 4px rgba(0,0,0,.35))' });
      document.documentElement.append(c);
      await new Promise((r) => setTimeout(r, 30));
    }
    const r = el.getBoundingClientRect();
    c.style.left = `${Math.round(r.left + Math.min(r.width / 2, 40))}px`;
    c.style.top = `${Math.round(r.top + r.height / 2)}px`;
    await new Promise((res) => setTimeout(res, 480));
    return c;
  };
  for (const sel of selectors.slice(0, 8)) {
    const el = $1(sel);
    if (!el) continue;
    const target = el.getClientRects().length ? el : (el.closest('label') || el.parentElement);
    if (!target) continue;
    target.scrollIntoView({ block: 'center', behavior: 'smooth' });
    await new Promise((r) => setTimeout(r, 200));
    await glide(target);
  }
  return true;
}

// Bring the job itself into view (title / description), past banners and ads.
export function scrollToMain() {
  const $$ = (s, r = document) => { const o = [...r.querySelectorAll(s)]; for (const h of r.querySelectorAll('*')) if (h.shadowRoot) o.push(...$$(s, h.shadowRoot)); return o; }; const $1 = (s) => $$(s)[0] || null; // also inside open shadow roots (LinkedIn's Easy Apply)
  const main = $1('main, [role="main"], article') || document.body;
  const target = main.querySelector('h1') || $1('h1') || main;
  target.scrollIntoView({ block: 'start', behavior: 'smooth' });
  setTimeout(() => window.scrollBy({ top: -80, behavior: 'smooth' }), 400); // room under sticky headers
}

/**
 * "Eyes": put a small yellow badge with its id (b1, b2…) on every button/link the agent may click,
 * so a screenshot shows the model which id is which. show=false removes them (and brings the bar back).
 * Self-contained: executeScript serializes only this function.
 */
export function markButtons(show) {
  const $$ = (s, r = document) => { const o = [...r.querySelectorAll(s)]; for (const h of r.querySelectorAll('*')) if (h.shadowRoot) o.push(...$$(s, h.shadowRoot)); return o; }; const $1 = (s) => $$(s)[0] || null; // also inside open shadow roots (LinkedIn's Easy Apply)
  const LAYER = 'sja-marks';
  document.getElementById(LAYER)?.remove();
  const bar = document.getElementById('sja-activity');
  if (!show) { if (bar) bar.style.visibility = ''; return 0; }
  if (bar) bar.style.visibility = 'hidden'; // keep the screenshot clean
  const layer = document.createElement('div');
  layer.id = LAYER;
  Object.assign(layer.style, { position: 'fixed', inset: '0', pointerEvents: 'none', zIndex: '2147483646' });
  let n = 0;
  for (const el of $$('[data-sja-btn]')) {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2 || r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue;
    const box = document.createElement('div');
    Object.assign(box.style, {
      position: 'fixed', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`,
      outline: '2px solid #facc15', borderRadius: '4px',
    });
    const tag = document.createElement('span');
    tag.textContent = el.getAttribute('data-sja-btn');
    Object.assign(tag.style, {
      position: 'absolute', top: '-9px', left: '-6px', background: '#facc15', color: '#000', direction: 'ltr',
      font: '700 11px/1.2 system-ui, sans-serif', padding: '1px 4px', borderRadius: '4px',
    });
    box.append(tag);
    layer.append(box);
    n++;
  }
  document.documentElement.append(layer);
  return n;
}

/** The page as a person sees it after it loaded (for sites that refuse background requests). */
export function pageHtml() {
  const $$ = (s, r = document) => { const o = [...r.querySelectorAll(s)]; for (const h of r.querySelectorAll('*')) if (h.shadowRoot) o.push(...$$(s, h.shadowRoot)); return o; }; const $1 = (s) => $$(s)[0] || null; // also inside open shadow roots (LinkedIn's Easy Apply)
  return { html: document.documentElement.outerHTML, title: document.title, text: document.body?.innerText || '' };
}

/**
 * Clears what a person would close before going on: cookie banners (always the privacy-keeping
 * choice — reject / necessary only; never "accept"), "download our app" bars, newsletter or
 * chat pop-ups. Only buttons inside fixed / dialog layers are touched. Returns what was closed.
 * Self-contained: executeScript serializes only this function.
 */
export function dismissOverlays() {
  const $$ = (s, r = document) => { const o = [...r.querySelectorAll(s)]; for (const h of r.querySelectorAll('*')) if (h.shadowRoot) o.push(...$$(s, h.shadowRoot)); return o; }; const $1 = (s) => $$(s)[0] || null; // also inside open shadow roots (LinkedIn's Easy Apply)
  const REJECT = /^(reject( all)?|decline( all)?|necessary only|only necessary|essential only|use necessary cookies only|refuse|رفض( الكل)?|الضرورية فقط|ملفات الضرورية فقط)$/i;
  const CLOSE = /^(×|✕|✖|x|close|dismiss|not now|no,? thanks|maybe later|skip|later|إغلاق|اغلاق|أغلق|ليس الآن|لاحقاً|لاحقا|لا شكراً|لا شكرا|تخطي)$/i;
  const NEVER = /accept|agree|allow|موافق|أوافق|قبول|اقبل|subscribe|اشترك|sign ?up|log ?in|apply|تقديم|submit|إرسال/i;
  const layerOf = (el) => {
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      const st = getComputedStyle(n);
      if (st.position === 'fixed' || st.position === 'sticky' || n.getAttribute('role') === 'dialog' || n.getAttribute('aria-modal') === 'true'
        || /cookie|consent|gdpr|banner|modal|popup|overlay|newsletter|app-?banner/i.test(`${n.id} ${n.className}`)) return n;
    }
    return null;
  };
  const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };
  const label = (el) => (el.innerText || el.getAttribute('aria-label') || el.getAttribute('title') || '').replace(/\s+/g, ' ').trim();
  const closed = [];
  const buttons = [...$$('button, [role="button"], a[href="#"], a:not([href])')].filter(visible);
  for (const pass of [REJECT, CLOSE]) {
    for (const el of buttons) {
      const t = label(el);
      if (!t || t.length > 40 || NEVER.test(t) || !pass.test(t) || el.closest('#sja-legend')) continue; // not our own colour key
      const layer = layerOf(el);
      if (!layer || el.closest('form')?.querySelector('input[type="password"], input[type="file"]')) continue;
      // "Decline / Reject" is for cookie banners only — never a privacy statement or terms the user must read.
      if (pass === REJECT && !/cookie|كوكيز|ملفات تعريف الارتباط|ملفات الارتباط/i.test(layer.innerText || '')) continue;
      // Never close the application itself: a pop-up holding form fields or about applying
      // (LinkedIn's Easy Apply, a site's apply modal) stays open.
      // Judge the whole pop-up, not just the bit around the close button (Workday's "Start Your Application").
      const popup = el.closest('[role="dialog"], [aria-modal="true"], dialog') || layer;
      if (pass === CLOSE && [layer, popup].some((box) => box.querySelector('input:not([type="checkbox"]):not([type="hidden"]), select, textarea, [role="combobox"], [role="textbox"], [contenteditable="true"]')
        || /apply|application|resume|cv\b|experience|education|employment|qualification|الخبرة|التعليم|المؤهل|تقديم|التقديم|طلب التوظيف|السيرة/i.test(box.innerText || ''))) continue;
      el.click();
      closed.push(t);
      if (closed.length >= 3) return closed;
    }
  }
  return closed;
}

/** Scroll the page like a person looking for the rest of the form. */
export function scrollPage(direction) {
  const $$ = (s, r = document) => { const o = [...r.querySelectorAll(s)]; for (const h of r.querySelectorAll('*')) if (h.shadowRoot) o.push(...$$(s, h.shadowRoot)); return o; }; const $1 = (s) => $$(s)[0] || null; // also inside open shadow roots (LinkedIn's Easy Apply)
  window.scrollBy({ top: (direction === 'up' ? -1 : 1) * Math.round(innerHeight * 0.8), behavior: 'smooth' });
  return { y: scrollY };
}

/** Dev-mode stop: a lasting red outline + tag on the send button that was NOT pressed (doesn't block). */
export function markStopButton(selector, tip = 'تجربة: هنا وقفت الأداة وما ضغطت') {
  const $$ = (s, r = document) => { const o = [...r.querySelectorAll(s)]; for (const h of r.querySelectorAll('*')) if (h.shadowRoot) o.push(...$$(s, h.shadowRoot)); return o; }; const $1 = (s) => $$(s)[0] || null; // also inside open shadow roots (LinkedIn's Easy Apply)
  const el = $1(selector);
  if (!el) return false;
  el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  el.style.outline = '3px dashed #ef4444';
  el.style.outlineOffset = '4px';
  el.setAttribute('title', tip);
  return true;
}

// Test page: while the user sorts out a step the assistant got stuck on, note WHAT they did —
// the buttons/options they pressed and the labels of the fields they filled (never the values) —
// so it becomes a lesson. watchUser(true) starts, watchUser(false) stops and returns the steps.
export function watchUser(on) {
  if (!on) {
    window.__sjaUserOff?.();
    const steps = window.__sjaUser || [];
    window.__sjaUser = null;
    return steps;
  }
  window.__sjaUserOff?.();
  const steps = [];
  window.__sjaUser = steps;
  const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 50);
  const push = (s) => { if (s && steps[steps.length - 1] !== s && steps.length < 20) steps.push(s); };
  const labelOf = (f) => clean(f.labels?.[0]?.innerText || f.getAttribute('aria-label') || f.placeholder || f.name || '');
  const onClick = (e) => {
    if (!e.isTrusted) return; // our own clicks are not the user's
    const path = e.composedPath ? e.composedPath() : [e.target];
    const t = path.find((n) => n instanceof Element && n.matches('button, a, [role="button"], [role="option"], [role="menuitem"], [role="tab"], label, summary'));
    if (!t || t.closest('#sja-activity')) return;
    const text = clean(t.innerText || t.getAttribute('aria-label') || t.title || '');
    if (text) push(`ضغط "${text}"`);
  };
  const onChange = (e) => {
    if (!e.isTrusted) return;
    const f = e.composedPath ? e.composedPath()[0] : e.target;
    if (!(f instanceof Element) || !f.matches('input, select, textarea')) return;
    const label = labelOf(f);
    if (f.type === 'file') push(`رفع ملف في "${label || 'الملف'}"`);
    else if (f.type === 'checkbox' || f.type === 'radio') push(`${f.checked ? 'اختار' : 'شال'} "${label}"`);
    else if (f.tagName === 'SELECT') push(`اختار من "${label}"`);
    else if (label) push(`عبّى "${label}"`);
  };
  document.addEventListener('click', onClick, true);
  document.addEventListener('change', onChange, true);
  window.__sjaUserOff = () => { document.removeEventListener('click', onClick, true); document.removeEventListener('change', onChange, true); window.__sjaUserOff = null; };
  return true;
}
