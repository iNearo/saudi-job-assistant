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

/** Calls back with true/false now and whenever it changes (checked every few seconds). */
export function watchDevTab(cb, ms = 3000) {
  let last = null;
  const check = async () => { const on = !!(await devTab()); if (on !== last) { last = on; cb(on); } };
  check();
  return setInterval(check, ms);
}
