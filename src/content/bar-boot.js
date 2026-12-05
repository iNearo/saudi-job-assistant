// Registered for the length of a run (document_start on every page): the work tab draws the
// "what the assistant is doing" bar the instant a new page starts, so it never disappears between pages.
// Other tabs get nothing back and draw nothing.
import { showActivity } from './activity-overlay.js';

chrome.runtime.sendMessage({ type: 'sja-bar-state' }).then((st) => {
  if (!st?.text) return;
  const draw = () => showActivity(st.text, st.kind || '', st.lines || []);
  if (document.documentElement) draw();
  else document.addEventListener('readystatechange', draw, { once: true });
}).catch(() => {});
