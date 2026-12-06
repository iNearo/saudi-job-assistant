// Is the dev tab (the panel opened with ?dev=1) open right now? The extension sees its own pages
// through runtime.getContexts — no extra permission. Used for the "dev mode on" badge.
export async function devTab() {
  try {
    const ctx = await chrome.runtime.getContexts({ contextTypes: ['TAB'] });
    return ctx.find((c) => /\/sidepanel\/sidepanel\.html\?(.*&)?dev=1/.test(c.documentUrl || '')) || null;
  } catch {
    return null;
  }
}

/** Bring the dev tab to the front. */
export async function focusDevTab() {
  const t = await devTab();
  if (!t) return false;
  await chrome.tabs.update(t.tabId, { active: true });
  if (t.windowId != null) await chrome.windows.update(t.windowId, { focused: true }).catch(() => {});
  return true;
}

const DEV_URL = () => chrome.runtime.getURL('sidepanel/sidepanel.html?dev=1');

/** Turn dev mode on (open the dev tab, or bring it forward). */
export async function openDevMode() {
  if (!(await focusDevTab())) await chrome.tabs.create({ url: DEV_URL() });
}

/** Start a no-submit test on the simulator page: in the open dev tab, or open one that starts it. */
export async function trySimulator() {
  if (await focusDevTab()) await chrome.runtime.sendMessage({ type: 'dev-try-sandbox' }).catch(() => {});
  else await chrome.tabs.create({ url: `${DEV_URL()}&try=sandbox` });
}

/** Turn dev mode off (close the dev tab). */
export async function closeDevMode() {
  const t = await devTab();
  if (t) await chrome.tabs.remove(t.tabId).catch(() => {});
}

/** Calls back with true/false now and whenever it changes (checked every few seconds). */
export function watchDevTab(cb, ms = 3000) {
  let last = null;
  const check = async () => { const on = !!(await devTab()); if (on !== last) { last = on; cb(on); } };
  check();
  return setInterval(check, ms);
}
