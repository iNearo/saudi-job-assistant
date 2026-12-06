// Self-debugging loop (developer only): when the panel page is opened as a tab with ?dev=1 and the
// debug bridge is on, it follows the local bridge (tools/debug-bridge.mjs):
//  - a new build in dist/ -> the extension reloads itself and the worker reopens this tab;
//  - a queued command -> run the simulator, a NO-SUBMIT test on LinkedIn / Bayt (stops before any
//    button that sends or saves; nothing is applied or recorded), stop, skip, resume, or reload.
// A real application can't be started from here: run-plan is forced to a no-submit test (dry). Keys never leave the browser.
import { debugLog } from '../lib/debug-log.js';

const STATE = 'http://127.0.0.1:47321/state';

// A run in the side panel (or another tab) — a reload would kill it. Stale marks (> 2 h) are ignored.
async function runElsewhere() {
  const { runActive } = await chrome.storage.local.get('runActive');
  return !!runActive && Date.now() - runActive < 2 * 60 * 60 * 1000;
}

export function startDevLoop(autopilot, onStart) {
  if (new URLSearchParams(location.search).get('dev') !== '1') return;
  document.title = 'صفحة التجربة — مساعد التقديم';
  document.body.classList.add('dev-mode');
  const banner = document.createElement('div');
  banner.className = 'dev-banner';
  banner.setAttribute('role', 'note');
  banner.textContent = 'صفحة التجربة: تقديم حقيقي على المواقع يمشي لين آخر خطوة ويوقف قبل زر الإرسال — ما ينرسل ولا ينحسب شي';
  document.body.prepend(banner);
  // Its own words, so it's never mistaken for the real panel.
  const brand = document.querySelector('.brand');
  if (brand) brand.lastChild.textContent = ' صفحة التجربة';
  const title = document.querySelector('.hero-title');
  if (title) title.textContent = 'نقدّم لين آخر خطوة ونوقف';
  const sub = document.querySelector('.hero-sub');
  if (sub) sub.textContent = 'تقديم حقيقي على المواقع اللي في خطتك، بس نوقف قبل زر الإرسال النهائي. ما ينرسل أي طلب ولا ينحسب.';
  const start = document.getElementById('btn-start');
  if (start) start.lastChild.textContent = 'ابدأ التجربة';
  const pill = document.getElementById('dev-pill');
  if (pill) pill.lastChild.textContent = 'تجربة';
  let firstBuild = null;
  const tick = async () => {
    const { settings } = await chrome.storage.local.get('settings');
    if (!settings?.debugBridge) return;
    let state;
    try { state = await (await fetch(STATE)).json(); } catch { return; } // bridge not running
    if (firstBuild == null) { firstBuild = state.build; debugLog('dev', { type: 'dev-ready', build: state.build }); }
    else if (state.build !== firstBuild && !autopilot.running && !(await runElsewhere())) {
      debugLog('dev', { type: 'reloading', build: state.build });
      await chrome.storage.local.set({ devReopen: true });
      setTimeout(() => chrome.runtime.reload(), 300); // let the log line go out
      return;
    }
    const c = state.command;
    if (!c) return;
    debugLog('dev', { type: 'command', name: c.name, id: c.id, running: autopilot.running });
    if (c.name === 'run-sandbox' && !autopilot.running) {
      // `run-sandbox wizard` picks the simulator's style for this visit (it rotates on its own otherwise).
      const k = ['classic', 'wizard', 'otp', 'longform', 'gov'].indexOf(c.arg);
      if (k >= 0) await chrome.storage.local.set({ sandboxStyle: k - 1 });
      onStart({ mode: 'sandbox' });
    }
    // Real sites: a no-submit test only (stops before any button that sends or saves).
    else if (/^test-(linkedin|bayt)$/.test(c.name) && !autopilot.running) onStart({ mode: 'site-test', site: c.name.slice(5) });
    // The run plan (every enabled site), always as a no-submit test: dry is forced here.
    else if (c.name === 'run-plan' && !autopilot.running) onStart({ mode: 'apply', dry: true });
    else if (c.name === 'stop') autopilot.stop();
    else if (c.name === 'skip') autopilot.skip();
    else if (c.name === 'resume') autopilot.resume();
    else if (c.name === 'forget' && c.arg === 'skips:unofficial') {
      // Retry jobs once skipped for an unofficial apply link (after the trust check was widened).
      const { skippedJobs = {} } = await chrome.storage.local.get('skippedJobs');
      const gone = Object.keys(skippedJobs).filter((k) => /^رابط تقديم غير رسمي/.test(skippedJobs[k].why || ''));
      gone.forEach((k) => delete skippedJobs[k]);
      await chrome.storage.local.set({ skippedJobs });
      debugLog('dev', { type: 'forgot', key: c.arg, removed: gone.length });
    }
    else if (c.name === 'forget' && /^skips:since-\d+$/.test(c.arg)) {
      // Jobs skipped in the last N minutes (by a bug since fixed) are tried again.
      const since = Date.now() - Number(c.arg.split('-')[1]) * 60000;
      const { skippedJobs = {} } = await chrome.storage.local.get('skippedJobs');
      const gone = Object.keys(skippedJobs).filter((k) => (skippedJobs[k].at || 0) >= since);
      gone.forEach((k) => delete skippedJobs[k]);
      await chrome.storage.local.set({ skippedJobs });
      debugLog('dev', { type: 'forgot', key: c.arg, removed: gone.length });
    }
    else if (c.name === 'forget' && /^test:undo-\d+$/.test(c.arg)) {
      // The last N results of the saved site test were wrong (e.g. stopped too early): redo those jobs.
      const { devTestProgress: p } = await chrome.storage.local.get('devTestProgress');
      if (p) {
        const n = Number(c.arg.split('-')[1]);
        const gone = (p.done || []).splice(-n, n);
        for (const d of gone) {
          const kind = (Array.isArray(d) && d[1]) || (p.kinds.external > 0 ? 'external' : 'easy');
          p.kinds[kind] = Math.max(0, (p.kinds[kind] || 0) - 1);
        }
        p.count = p.done.length;
        await chrome.storage.local.set({ devTestProgress: p });
        debugLog('dev', { type: 'forgot', key: c.arg, removed: gone.length, kinds: p.kinds });
      }
    }
    else if (c.name === 'forget' && /^[\w-]+:\S+$/.test(c.arg || '')) {
      const { applications = [] } = await chrome.storage.local.get('applications');
      const keep = applications.filter((a) => `${a.site}:${a.id || a.url}` !== c.arg);
      await chrome.storage.local.set({ applications: keep });
      debugLog('dev', { type: 'forgot', key: c.arg, removed: applications.length - keep.length });
    }
    else if (c.name === 'reload' && !autopilot.running) { await chrome.storage.local.set({ devReopen: true }); chrome.runtime.reload(); }
  };
  // One dev tab follows the bridge at a time (a reopened tab next to an old one would double up);
  // a second tab waits and takes over if the first is closed.
  navigator.locks.request('sja-dev-loop', () => new Promise(() => {
    setInterval(() => { tick().catch(() => {}); }, 2000);
  }));
}
