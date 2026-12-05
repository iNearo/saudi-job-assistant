// Live "what the assistant is doing" bar on the work tab (injected with chrome.scripting).
// Self-contained: executeScript serializes only this function.
export function showActivity(text, kind) {
  const $$ = (s, r = document) => { const o = [...r.querySelectorAll(s)]; for (const h of r.querySelectorAll('*')) if (h.shadowRoot) o.push(...$$(s, h.shadowRoot)); return o; }; const $1 = (s) => $$(s)[0] || null; // also inside open shadow roots (LinkedIn's Easy Apply)
  const ID = 'sja-activity';
  let bar = document.getElementById(ID);
  if (!text) { bar?.remove(); return; }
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
      display: 'flex', alignItems: 'center', gap: '10px', pointerEvents: 'none', transition: 'opacity .2s',
    });
    const dot = document.createElement('span');
    dot.className = 'sja-dot';
    Object.assign(dot.style, { width: '10px', height: '10px', borderRadius: '50%', background: '#22c55e', flex: 'none', boxShadow: '0 0 0 0 rgba(34,197,94,.7)', animation: 'sja-pulse 1.4s infinite' });
    const label = document.createElement('span');
    label.className = 'sja-text';
    const style = document.createElement('style');
    style.textContent = '@keyframes sja-pulse{0%{box-shadow:0 0 0 0 rgba(34,197,94,.7)}70%{box-shadow:0 0 0 10px rgba(34,197,94,0)}100%{box-shadow:0 0 0 0 rgba(34,197,94,0)}}';
    bar.append(style, dot, label);
    document.documentElement.append(bar);
  }
  bar.querySelector('.sja-dot').style.background = kind === 'skipped' ? '#f59e0b' : kind === 'applied' ? '#3b82f6' : '#22c55e';
  bar.querySelector('.sja-text').textContent = `مساعد التقديم: ${String(text).slice(0, 160)}`;
}

// Ring around the element we're about to touch, so the user sees it before it happens.
export async function highlightTarget(selector, ms = 650) {
  const $$ = (s, r = document) => { const o = [...r.querySelectorAll(s)]; for (const h of r.querySelectorAll('*')) if (h.shadowRoot) o.push(...$$(s, h.shadowRoot)); return o; }; const $1 = (s) => $$(s)[0] || null; // also inside open shadow roots (LinkedIn's Easy Apply)
  const el = $1(selector);
  if (!el) return false;
  el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  await new Promise((r) => setTimeout(r, 250));
  const r = el.getBoundingClientRect();
  const ring = document.createElement('div');
  Object.assign(ring.style, {
    position: 'fixed', left: `${r.left - 6}px`, top: `${r.top - 6}px`, width: `${r.width + 12}px`, height: `${r.height + 12}px`,
    border: '3px solid #22c55e', borderRadius: '10px', boxShadow: '0 0 0 4px rgba(34,197,94,.25)',
    zIndex: '2147483646', pointerEvents: 'none', transition: 'opacity .25s',
  });
  document.documentElement.append(ring);
  await new Promise((res) => setTimeout(res, ms));
  ring.style.opacity = '0';
  setTimeout(() => ring.remove(), 300);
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
      if (!t || t.length > 40 || NEVER.test(t) || !pass.test(t)) continue;
      const layer = layerOf(el);
      if (!layer || el.closest('form')?.querySelector('input[type="password"], input[type="file"]')) continue;
      // Never close the application itself: a pop-up holding form fields or about applying
      // (LinkedIn's Easy Apply, a site's apply modal) stays open.
      if (pass === CLOSE && (layer.querySelector('input:not([type="checkbox"]):not([type="hidden"]), select, textarea')
        || /apply|application|تقديم|التقديم|طلب التوظيف|السيرة/i.test(layer.innerText || ''))) continue;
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
export function markStopButton(selector) {
  const $$ = (s, r = document) => { const o = [...r.querySelectorAll(s)]; for (const h of r.querySelectorAll('*')) if (h.shadowRoot) o.push(...$$(s, h.shadowRoot)); return o; }; const $1 = (s) => $$(s)[0] || null; // also inside open shadow roots (LinkedIn's Easy Apply)
  const el = $1(selector);
  if (!el) return false;
  el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  el.style.outline = '3px dashed #ef4444';
  el.style.outlineOffset = '4px';
  el.setAttribute('title', 'تجربة: هنا وقفت الأداة وما ضغطت');
  return true;
}
