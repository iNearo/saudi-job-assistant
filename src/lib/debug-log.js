// Debug bridge (opt-in, Settings > للمطورين): sends what the extension does and every error to a
// small server on this computer (tools/debug-bridge.mjs, 127.0.0.1 only), which writes them to
// debug/log.jsonl for Claude Code / the developer to read. Nothing goes to the internet.
// Keys, passwords, files and screenshots are never included.

const ENDPOINT = 'http://127.0.0.1:47321/';
const SECRET = /key|password|token|secret|base64|screenshot|pdf|fileBase64|cred/i;
let enabled = false;
let queue = [];
let timer = null;

chrome.storage.local.get('settings').then(({ settings }) => { enabled = !!settings?.debugBridge; }).catch(() => {});
chrome.storage.onChanged.addListener((c) => { if (c.settings) enabled = !!c.settings.newValue?.debugBridge; });

function clean(v, depth = 0) {
  if (v == null || typeof v === 'number' || typeof v === 'boolean') return v;
  if (typeof v === 'string') return v.length > 1500 ? `${v.slice(0, 1500)}…(${v.length})` : v;
  if (depth > 4) return '…';
  if (Array.isArray(v)) return v.slice(0, 40).map((x) => clean(x, depth + 1));
  if (typeof v === 'object') {
    const out = {};
    for (const [k, x] of Object.entries(v)) out[k] = SECRET.test(k) ? (x ? '[hidden]' : x) : clean(x, depth + 1);
    return out;
  }
  return String(v);
}

function flush() {
  timer = null;
  if (!queue.length) return;
  const batch = queue;
  queue = [];
  fetch(ENDPOINT, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(batch) }).catch(() => {});
}

/** Record one event (no-op unless the user turned the bridge on). */
export function debugLog(src, data) {
  if (!enabled) return;
  queue.push({ src, ...clean(data) });
  if (queue.length > 50) flush();
  else if (!timer) timer = setTimeout(flush, 800);
}

/** Uncaught errors and rejected promises of this page / worker go to the log too. */
export function catchErrors(src) {
  self.addEventListener('error', (e) => debugLog(src, { type: 'crash', message: e.message, where: `${e.filename}:${e.lineno}`, stack: e.error?.stack }));
  self.addEventListener('unhandledrejection', (e) => debugLog(src, { type: 'crash', message: String(e.reason?.message || e.reason), stack: e.reason?.stack }));
}

/** Is the bridge server running? (for the Settings switch) */
export async function bridgeAlive() {
  try { return (await fetch(ENDPOINT, { method: 'GET' })).ok; } catch { return false; }
}
