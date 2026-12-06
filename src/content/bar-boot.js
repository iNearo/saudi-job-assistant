// Registered for the length of a run (document_start on every page): the work tab draws the
// "what the assistant is doing" bar the instant a new page starts, so it never disappears between pages.
// Other tabs get nothing back and draw nothing.
import { showActivity } from './activity-overlay.js';

chrome.runtime.sendMessage({ type: 'sja-bar-state' }).then((st) => {
  if (!st?.text) return;
  window.__sjaLast = [st.text, st.kind || '', st.lines || [], st.mode || '', st.scores || []];
  // Latest state (the run updates it on this page too); cleared when the run ends.
  const draw = () => { if (window.__sjaLast && document.documentElement) showActivity(...window.__sjaLast); };
  draw();
  // Pages that rebuild the whole document while loading (framework hydration, redirects, document.open)
  // wipe the bar: put it back at once instead of waiting for the run's next update.
  let queued = false;
  new MutationObserver(() => {
    if (queued || document.getElementById('sja-activity')) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; if (!document.getElementById('sja-activity')) draw(); });
  }).observe(document, { childList: true, subtree: true });
  // Dev log only (the worker drops it when the debug bridge is off): is the bar really on screen?
  for (const ms of [300, 2500]) {
    setTimeout(() => {
      const bar = document.getElementById('sja-activity');
      const r = bar?.getBoundingClientRect();
      chrome.runtime.sendMessage({ type: 'sja-bar-check', ms, present: !!bar, inHtml: bar?.parentNode === document.documentElement, h: Math.round(r?.height || 0), y: Math.round(r?.top || 0), vh: innerHeight, ready: document.readyState, hidden: document.hidden }).catch(() => {});
    }, ms);
  }
}).catch(() => {});
