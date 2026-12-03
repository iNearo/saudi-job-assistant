// Live "what the assistant is doing" bar on the work tab (injected with chrome.scripting).
// Self-contained: executeScript serializes only this function.
export function showActivity(text, kind) {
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
  const el = document.querySelector(selector);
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
  const main = document.querySelector('main, [role="main"], article') || document.body;
  const target = main.querySelector('h1') || document.querySelector('h1') || main;
  target.scrollIntoView({ block: 'start', behavior: 'smooth' });
  setTimeout(() => window.scrollBy({ top: -80, behavior: 'smooth' }), 400); // room under sticky headers
}
