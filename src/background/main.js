/* مساعد التوظيف — background (Chrome/Edge/Brave service worker, Firefox event page).
   Orchestrates search → score → enrich → (optional AI review); sends/tracks applications through Gmail.
   All state lives in storage.local so the loop can resume if the browser suspends the worker. */
(function (g) {
  const HA = g.HA, ext = HA.ext;
  const APP = () => ext.runtime.getURL("app/index.html");
  const PNAME = HA.PNAME;
  const SITE_PLATFORMS = HA.PLATFORMS.filter((p) => p.kind === "site").map((p) => p.id);   // those with an account (aggregator sites need none)
  const jobId = (url) => HA.hash(HA.canonUrl(url));

  async function openApp(hash = "") {
    const url = APP() + (hash ? "#" + hash : "");
    const tabs = await ext.tabs.query({ url: APP() + "*" }).catch(() => []);
    if (tabs[0]) { await ext.tabs.update(tabs[0].id, { active: true, url: hash ? url : undefined }); await ext.windows.update(tabs[0].windowId, { focused: true }).catch(() => {}); }
    else await ext.tabs.create({ url });
  }
  ext.action.onClicked.addListener(() => openApp());
  /* install / update / reload: the person's data in chrome.storage.local is never touched here (an update keeps it; a fresh install that finds old data goes straight to the app) */
  ext.runtime.onInstalled.addListener(async (d) => {
    try {
      const v = ext.runtime.getManifest().version, meta = await HA.store.get("meta", {});
      await HA.store.set("meta", { ...meta, schema: 1, version: v, prevVersion: d.previousVersion || meta.version || "", reason: d.reason, at: Date.now() });
      if (d.reason === "install") openApp((await HA.store.get("onboarded", false)) ? "jobs" : "welcome");
    } catch { if (d.reason === "install") openApp("welcome"); }
  });

  /* right-click → fill this page (e.g. an account-creation form on any site). Works only on the tab the person invoked it on (activeTab). */
  const FILL_MENU = "ha-fill-page", AGENT_MENU = "ha-agent-page";
  let menuP = null;
  const mkMenu = () => (menuP = menuP || (async () => {
    try {
      if (!ext.contextMenus) return;
      await ext.contextMenus.removeAll();
      ext.contextMenus.create({ id: FILL_MENU, title: "عبّي بياناتي في هذه الصفحة — مساعد التوظيف", contexts: ["page", "editable"] }, () => void ext.runtime.lastError);
      ext.contextMenus.create({ id: AGENT_MENU, title: "شغّل الوكيل الذكي في هذه الصفحة — مساعد التوظيف", contexts: ["page"] }, () => void ext.runtime.lastError);
    } catch { /* menus unavailable */ }
  })());
  ext.runtime.onInstalled.addListener(mkMenu); mkMenu();
  if (ext.contextMenus?.onClicked) ext.contextMenus.onClicked.addListener(async (info, tab) => {
    if (info.menuItemId === AGENT_MENU && tab?.id) {
      try { await HA.agent.start({ tabId: tab.id, url: tab.url, fromMenu: true }); }
      catch (e) { try { await ext.scripting.executeScript({ target: { tabId: tab.id }, files: ["lib/util.js", "lib/devlog.js", "lib/guard.js", "lib/autofill.js", "content/fx.js", "content/agent.js"] }); await ext.tabs.sendMessage(tab.id, { type: "fx:panel", panel: { title: "الوكيل الذكي", tone: "bad", status: String(e.message || e), buttons: [{ id: "x", label: "حسناً", primary: true }], qid: "done:err", stop: false } }).catch(() => {}); } catch { /* */ } }
      return;
    }
    if (info.menuItemId !== FILL_MENU || !tab?.id) return;
    try { await ext.scripting.executeScript({ target: { tabId: tab.id }, files: ["lib/util.js", "lib/devlog.js", "lib/guard.js", "lib/autofill.js", "content/fillpage.js"] }); }
    catch (e) { HA.log("fillpage_error", { why: String(e.message || e).slice(0, 120) }); }
  });

  /* ---------- context ---------- */
  let cvCache = { at: 0, ctx: null };
  async function cvCtx() {
    const cv = await HA.store.get("cv", null);
    if (!cv) return null;
    if (cvCache.at !== cv.at) cvCache = { at: cv.at, ctx: { text: cv.text, tokenSet: new Set(HA.tokens(cv.text)) } };
    return cvCache.ctx;
  }
    /* goals saved by older versions: one free «cities» list → the new places fields; no cities used to mean «anywhere» */
  async function getGoals() {
    const g0 = await HA.store.get("goals", null);
    if (!g0) return { tracks: [], titles: [], titlesAll: false, places: [], customPlaces: [], placesAll: false, platforms: [], workModes: [], exclude: [] };
    if (g0.places || g0.placesAll !== undefined || g0.customPlaces) return { titlesAll: false, places: [], customPlaces: [], placesAll: false, ...g0 };
    const old = g0.cities || [], goals = { ...g0, titlesAll: !!g0.titlesAll, places: [], customPlaces: old, placesAll: !old.length };
    delete goals.cities;
    await HA.store.set("goals", goals);
    return goals;
  }

  function applyScore(job, sc) {
    return { ...job, score: sc.score, level: sc.level, years: sc.years, trackId: sc.trackId, why: sc.why, verdict: sc.verdict, goalOk: sc.goalOk, locOk: sc.locOk, gateWhy: sc.gateWhy, gv: 2 };
  }
  async function upsertJobs(list, meta = {}) {
    const [goals, cv] = [await getGoals(), await cvCtx()];
    let added = 0; const ids = [];
    await HA.store.patch("jobs", (jobs) => {
      for (const j of list) {
        if (!j.url || !j.title) continue;
        const id = jobId(j.url), old = jobs[id];
        if (!old) added++;
        const merged = { ...(old || {}), ...j, id, description: j.description || old?.description || "", emails: [...new Set([...(old?.emails || []), ...(j.emails || [])])] };
        jobs[id] = { ...applyScore(merged, HA.scoreJob(merged, goals, cv)), foundAt: old?.foundAt || Date.now(), status: old?.status || "new", tracks: [...new Set([...(old?.tracks || []), ...(meta.track ? [meta.track] : [])])], aiNote: old?.aiNote };
        ids.push(id);
      }
      const keys = Object.keys(jobs);
      if (keys.length > 1500) keys.filter((k) => jobs[k].status === "new").sort((a, b) => jobs[a].score - jobs[b].score || jobs[a].foundAt - jobs[b].foundAt).slice(0, keys.length - 1500).forEach((k) => delete jobs[k]);
      return jobs;
    }, {});
    return { added, ids };
  }
  async function rescoreAll() {
    const [goals, cv] = [await getGoals(), await cvCtx()];
    await HA.store.patch("jobs", (jobs) => { for (const k of Object.keys(jobs)) { const j = jobs[k]; jobs[k] = { ...applyScore(j, HA.scoreJob(j, goals, cv)), aiNote: undefined }; } return jobs; }, {});
  }

  /* ---------- tab helpers ---------- */
  async function waitComplete(tabId, ms = 35000) {
    const t0 = Date.now();
    for (;;) {
      const t = await ext.tabs.get(tabId).catch(() => null);
      if (!t) throw new Error("التبويب أُغلق");
      if (t.status === "complete") return;
      if (Date.now() - t0 > ms) return;
      await HA.sleep(500);
    }
  }
  /* «Receiving end does not exist»: the page is still loading its ads/trackers (it never reaches "complete" in time) so our helper was not put in yet —
     we put it in ourselves (same files as the manifest; the helper ignores a second copy) and ask again */
  const CS_FILES = ["lib/util.js", "lib/devlog.js", "lib/guard.js", "lib/places.js", "lib/tracks.js", "lib/sites.js", "lib/autofill.js", "lib/apply.js", "content/assistant.js"];
  /* a promise with a time limit: rejects with «what» after ms */
  const limit = (p, ms, what) => { let to; return Promise.race([p, new Promise((_, rej) => { to = setTimeout(() => rej(new Error(`${what}: ما ردّت خلال ${Math.round(ms / 1000)} ث`)), ms); })]).finally(() => clearTimeout(to)); };
  async function sendToTab(tabId, msg, tries = 8, ms = msg?.type === "ha:scrape" ? 120000 : 45000) {
    let last, injected = false;
    for (let i = 0; i < tries; i++) {
      try { const r = await limit(ext.tabs.sendMessage(tabId, msg), ms, "الصفحة"); if (r) return r; } catch (e) { last = e; if (/ما ردّت خلال/.test(String(e.message))) { HA.devlog.auto("warn", `[WATCHDOG] the page did not answer «${msg?.type}» in ${Math.round(ms / 1000)} s — stopped waiting`); break; } }
      if (!injected && /Receiving end does not exist|Could not establish connection/i.test(String(last?.message || last || ""))) {
        injected = true; try { await ext.scripting.executeScript({ target: { tabId }, files: CS_FILES }); await HA.sleep(600); continue; } catch { /* no access to that page */ }
      }
      await HA.sleep(1200);
    }
    throw new Error("الصفحة ما استجابت" + (last ? ` (${String(last.message || last).slice(0, 60)})` : ""));
  }
  /* the pages the automation opens: in front (the person sees each page — and a hidden tab is slowed down by the browser, which made LinkedIn half-work),
     with a green bar on top saying what is happening there. «auto.showTabs: false» keeps them in the background. With «دفعة وحدة» (all lanes at once)
     each site has its own window, side by side (see WORKS below). */
  const themeArgs = async () => [await HA.theme.mode().catch(() => "auto"), HA.theme.pal(false), HA.theme.pal(true)];
  const BANNER = new Map();          // tabId → { text, lines: [{t, key}] }
  /* the green bar on top (what the page is for) + a live feed card at the bottom (what we just did / noticed). Runs INSIDE the page: no outside references. */
  function paintBanner(text, lines, mode, PL, PD) {
    try {
      const P = (mode === "dark" || (mode !== "light" && matchMedia("(prefers-color-scheme: dark)").matches) ? PD : PL) || { bg: "#081c16", ink: "#e8fff5", line: "#1d3a31", brand: "#0b6b4f", brandInk: "#fff", good: "#7ff0c4" };
      let b = document.getElementById("ha-auto-banner");
      if (!b) { b = document.createElement("div"); b.id = "ha-auto-banner"; b.setAttribute("role", "status"); b.style.cssText = "all:initial;position:fixed;top:0;left:0;right:0;z-index:2147483647;background:#0b6b4f;color:#fff;font:600 13.5px/1.6 'IBM Plex Sans Arabic','Segoe UI',Tahoma,Arial,sans-serif;padding:8px 16px;direction:rtl;text-align:right;box-shadow:0 2px 10px rgba(0,0,0,.35);pointer-events:none"; (document.body || document.documentElement).appendChild(b); }
      b.style.background = P.brand; b.style.color = P.brandInk;
      b.textContent = "مساعد التوظيف — " + text;
      let f = document.getElementById("ha-feed");
      if (!f) { f = document.createElement("div"); f.id = "ha-feed"; f.setAttribute("role", "log"); f.style.cssText = "all:initial;position:fixed;left:12px;bottom:12px;width:390px;max-width:46vw;z-index:2147483647;background:rgba(8,28,22,.93);color:#e8fff5;font:500 12.5px/1.65 'IBM Plex Sans Arabic','Segoe UI',Tahoma,Arial,sans-serif;padding:10px 14px;border-radius:14px;direction:rtl;text-align:right;box-shadow:0 4px 18px rgba(0,0,0,.45);border:1px solid #1f8f6a;pointer-events:none"; (document.body || document.documentElement).appendChild(f); }
      Object.assign(f.style, { background: P.bg, color: P.ink, border: "1px solid " + P.line });
      f.replaceChildren();
      const hd = document.createElement("div"); hd.style.cssText = "font-weight:700;margin-bottom:3px;color:" + P.brand; hd.textContent = "وش قاعدين نسوي الحين"; f.appendChild(hd);
      const ls = (lines || []).slice(-7);
      ls.forEach((l, i) => { const d = document.createElement("div"); d.dataset.key = l.key || ""; d.style.cssText = "display:block;margin:1px 0;" + (i === ls.length - 1 ? "font-weight:700;color:" + P.ink : "opacity:.82"); d.textContent = l.t; f.appendChild(d); });
    } catch { /* */ }
  }
  const banner = async (tabId, text) => {
    if (!tabId) return;
    if (text) BANNER.set(tabId, { text, lines: BANNER.get(tabId)?.lines || [] }); else { BANNER.delete(tabId); return; }
    try { const st = BANNER.get(tabId); await ext.scripting.executeScript({ target: { tabId }, func: paintBanner, args: [st.text, st.lines, ...(await themeArgs())] }); } catch { /* no access (a company site without the «all sites» permission) */ }
  };
  /* one line on the live card of a work page: «📥 قرأنا 25 وظيفة» … a line with the same key replaces the previous one instead of piling up */
  const feed = async (tabId, line, key = "") => {
    const st = BANNER.get(tabId); if (!st || !line) return;
    const hh = new Date().toTimeString().slice(0, 8);
    const l = { t: `${hh}  ${String(line).slice(0, 110)}`, key };
    if (key && st.lines.length && st.lines[st.lines.length - 1].key === key) st.lines[st.lines.length - 1] = l; else st.lines.push(l);
    if (st.lines.length > 12) st.lines.shift();
    try { await ext.scripting.executeScript({ target: { tabId }, func: paintBanner, args: [st.text, st.lines, ...(await themeArgs())] }); } catch { /* */ }
  };
  ext.tabs.onUpdated.addListener((tabId, ch) => { if (ch.status === "complete" && BANNER.has(tabId)) { const st = BANNER.get(tabId); banner(tabId, st.text); } });
  ext.tabs.onRemoved.addListener((tabId) => BANNER.delete(tabId));
  const autoCfg = async () => (await HA.store.get("settings", {})).auto || {};
  const showTabs = async () => (await autoCfg()).showTabs !== false;          // «دفعة وحدة» too: each site has its own visible window (a hidden page draws nothing and real clicks wait on it)
  /* the work pages open in a small pop-up WINDOW (no tab bar, nothing mixed into the person's own tabs) — «auto.window: "tab"» brings back a normal tab */
  const PERF = { tabs: 0, wins: 0, reused: 0, t0: 0 };          // [PERF] what a search opens (Live Debug / debug bridge)
  /* ONE fixed work window: each job (and each shown search page) loads in the same window instead of a new window opening and closing per job.
     Between jobs it shows «نجهّز الوظيفة الجاية» (app/wait.html) and does not grab the focus again; it closes itself 20 s after the last job.
     A page left for the person to finish (keepOpen) stays theirs: that window stops being the work window and the next job gets a new one. */
  /* «طابور»: one window (slot "main"). «دفعة وحدة»: one FIXED window per site (slot = its lane), side by side as a grid, each re-used job after job */
  const WORKS = new Map();                   // slot → { winId, tabId, free, prev, idle }
  let SLOTS = [];                            // the lanes running at once (set by applyLoop); empty = one window
  const slotOf = async (job) => (SLOTS.length > 1 ? await laneOf(job) : "main");
  ext.windows?.onRemoved?.addListener((id) => { for (const [k, w] of WORKS) if (w.winId === id) { clearTimeout(w.idle); WORKS.delete(k); } });
  /* its place and size: small, always in the bottom-right corner (the same frame as the pop-ups, background/popups.js) */
  async function workBounds(slot) {
    let b = null; try { b = await ext.windows.getLastFocused({ windowTypes: ["normal"] }); } catch { /* */ }          // the person's browser window (never a pop-up): its bottom-right corner
    const bw = b?.width || 1280, bh = b?.height || 800, bl = b?.left ?? 0, bt = b?.top ?? 0, w = Math.min(560, bw - 40), h = Math.min(720, bh - 40);
    const i = SLOTS.indexOf(slot);
    if (SLOTS.length > 1 && i >= 0) { const n = SLOTS.length, cols = Math.ceil(Math.sqrt(n)), rows = Math.ceil(n / cols), cw = Math.floor(bw / cols), ch = Math.floor(bh / rows); return { width: cw, height: ch, left: bl + (i % cols) * cw, top: bt + Math.floor(i / cols) * ch }; }          // its tile of the grid          // a small corner window — the page inside is zoomed out (workZoom) so sites still show their desktop layout
    return { width: w, height: h, left: Math.max(0, bl + bw - w - 16), top: Math.max(0, bt + bh - h - 16) };
  }
  /* a small window would make sites switch to their PHONE layout (other buttons, other pop-ups — the rules here are written for the desktop one).
     So the page inside is zoomed out until it is ~1200 CSS px wide: desktop layout in a small window. Only this tab (per-tab), set again after each navigation. */
  const DESK = 1200;
  async function workZoom(tabId) {
    try {
      const t = await ext.tabs.get(tabId), w = await ext.windows.get(t.windowId); const z = Math.max(0.4, Math.min(1, Math.round(((w.width || DESK) - 20) / DESK * 100) / 100));
      await ext.tabs.setZoomSettings?.(tabId, { mode: "automatic", scope: "per-tab" }).catch(() => {});
      if (Math.abs(((await ext.tabs.getZoom(tabId).catch(() => 1)) || 1) - z) > 0.01) await ext.tabs.setZoom(tabId, z);
    } catch { /* closed / no zoom API */ }
  }
  ext.tabs?.onUpdated?.addListener((id, ch) => { if (ch.status === "loading" && [...WORKS.values()].some((w) => w.tabId === id)) workZoom(id); });
  ext.windows?.onBoundsChanged?.addListener((x) => { for (const w of WORKS.values()) if (w.winId === x.id) workZoom(w.tabId); });
  /* the windows this extension opened (work windows, sign-in pop-ups), remembered with the page each shows until it closes. Chrome's «continue where
     you left off» brings them back when the browser opens again; then (onStartup: a real browser start, not an extension reload) the restored
     ones are closed — nothing from a past run shows up by itself. Window ids are per session, so they are matched by their page. */
  const OURS = "ourWins", pageOf = (u) => String(u || "").split("#")[0];
  let oursM = null; const ours = async () => (oursM ||= await HA.store.get(OURS, {})), oursSave = () => HA.store.set(OURS, oursM).catch(() => {});
  HA.trackWin = (win) => { if (win?.id != null) ours().then((m) => { m[win.id] = pageOf(win.tabs?.[0]?.pendingUrl || win.tabs?.[0]?.url); oursSave(); }); return win; };
  ext.windows?.onRemoved?.addListener(async (id) => { const m = await ours(); if (id in m) { delete m[id]; oursSave(); } });
  ext.tabs?.onUpdated?.addListener(async (id, ch, tab) => { if (!ch.url) return; const m = await ours(), p = pageOf(ch.url); if (tab.windowId in m && m[tab.windowId] !== p) { m[tab.windowId] = p; oursSave(); } });
  ext.runtime.onStartup?.addListener(async () => {
    const pages = new Set(Object.values(await HA.store.get(OURS, {})).filter(Boolean)); oursM = {}; await oursSave();
    if (!pages.size) return;
    let n = 0;
    for (const wait of [0, 3000, 10000, 25000]) {          // Chrome restores its windows a moment after it starts
      await HA.sleep(wait);
      for (const w of await ext.windows.getAll({ populate: true, windowTypes: ["popup"] }).catch(() => [])) {
        const t = w.tabs || []; if (!(w.id in oursM) && t.length === 1 && pages.has(pageOf(t[0].pendingUrl || t[0].url))) { await ext.windows.remove(w.id).catch(() => {}); n++; }
      }
    }
    if (n) HA.devlog?.auto("info", `closed ${n} window(s) of a past run that the browser restored at start`);
  });
  async function createWork(url, slot) {          // saved place first; a place now off-screen (another monitor) falls back to the size alone, then the browser's default
    const b = await workBounds(slot), base = { url, type: "popup", focused: SLOTS.length < 2 };          // side-by-side windows never take the focus from each other
    for (const t of [b, { width: b.width, height: b.height }, {}]) { try { return HA.trackWin(await ext.windows.create({ ...base, ...t })); } catch { /* next */ } }
    return null;
  }
  /* while the person signs in, the idle work window (empty, between jobs) goes down to the taskbar: one window on screen, not two */
  const workDown = () => { const w = WORKS.get("main"); if (SLOTS.length < 2 && w?.free) ext.windows.update(w.winId, { state: "minimized" }).catch(() => {}); };          // the grid windows stay where they are
  async function workReuse(url, slot) {
    const W = WORKS.get(slot); if (!W?.free) return null;
    const cur = await ext.tabs.get(W.tabId).catch(() => null);
    if (!cur || cur.windowId !== W.winId) { WORKS.delete(slot); return null; }
    clearTimeout(W.idle); W.free = false;
    await ext.windows.update(W.winId, { state: "normal" }).catch(() => {});          // back from the taskbar (it went down while a sign-in pop-up waited)
    const wait = loadDone(cur.id); await ext.tabs.update(cur.id, { url }).catch(() => {}); await wait;
    return (await ext.tabs.get(cur.id).catch(() => null)) || cur;
  }
  async function openTab(url, kind, text, slot = "main") {
    const cfg = await autoCfg(), active = await showTabs(kind);
    if (kind === "search") PERF.tabs++;
    const prev = active ? (await ext.tabs.query({ active: true, lastFocusedWindow: true }).catch(() => []))[0] : null;
    let tab = null, win = null;
    if (active && cfg.window !== "tab" && ext.windows?.create) {
      tab = await workReuse(url, slot);
      if (tab) { win = { id: WORKS.get(slot).winId, work: true }; if (kind === "search") PERF.reused++; }
      else {
        try { win = await createWork(url, slot); tab = win?.tabs?.[0] || null; if (win && kind === "search") PERF.wins++; } catch { win = null; tab = null; }
        if (win && tab) { win.work = true; WORKS.set(slot, { winId: win.id, tabId: tab.id, free: false, prev }); workZoom(tab.id); }
      }
    }
    if (!tab) tab = await ext.tabs.create({ url, active });
    if (text) BANNER.set(tab.id, { text, lines: [] });
    return { tab, prev, win };
  }
  async function closeTab(o) {
    BANNER.delete(o.tab.id);
    const slot = o.win?.work ? [...WORKS].find(([, w]) => w.winId === o.win.id && w.tabId === o.tab.id)?.[0] : null, W = slot && WORKS.get(slot);
    if (W) {          // the work window stays: it waits for the next job
      W.free = true; await ext.tabs.update(o.tab.id, { url: ext.runtime.getURL("app/wait.html") }).catch(() => {});
      clearTimeout(W.idle);
      W.idle = setTimeout(async () => {
        if (!W.free || WORKS.get(slot) !== W) return;
        const w = W; WORKS.delete(slot); await ext.windows.remove(w.winId).catch(() => {});
        if (w.prev?.id) { ext.tabs.update(w.prev.id, { active: true }).catch(() => {}); if (w.prev.windowId != null) ext.windows?.update?.(w.prev.windowId, { focused: true }).catch(() => {}); }
      }, 20000);
      return;
    }
    if (o.win?.id != null) await ext.windows.remove(o.win.id).catch(() => {}); else await ext.tabs.remove(o.tab.id).catch(() => {});
    if (o.prev?.id) { ext.tabs.update(o.prev.id, { active: true }).catch(() => {}); if (o.prev.windowId != null) ext.windows?.update?.(o.prev.windowId, { focused: true }).catch(() => {}); }
  }
  /* searching WITHOUT opening and closing pages: while a search runs, each site gets ONE background tab — never a window, never focus — that is
     re-used for every query and job page of that site, and closed once when the search ends. «auto.showSearch: true» (Settings → المواقع والتقديم →
     «اعرض صفحات البحث») brings back the visible pages with the green bar and the live card. */
  const SEARCH_TABS = new Map();          // site → tabId
  let searchHidden = false;               // set when a search starts
  const showSearch = async () => (await autoCfg()).showSearch === true;
  /* resolves when the tab finished loading (or after ms) — registered BEFORE the navigation so a fast page is never missed */
  const loadDone = (tabId, ms = 35000) => new Promise((res) => {
    const l = (id, ch) => { if (id === tabId && ch.status === "complete") done(); };
    const to = setTimeout(() => done(), ms);
    function done() { clearTimeout(to); ext.tabs.onUpdated.removeListener(l); res(); }
    ext.tabs.onUpdated.addListener(l);
  });
  const noHash = (u) => String(u || "").split("#")[0];
  async function searchTab(url) {
    const key = hostPlatform(url) || "other";
    const id = SEARCH_TABS.get(key);
    if (id != null) {
      const cur = await ext.tabs.get(id).catch(() => null);
      if (cur) {
        if (noHash(cur.url) === noHash(url) && cur.status === "complete") { await ext.tabs.update(id, { url }).catch(() => {}); PERF.reused++; return id; }   // same page, other words (Jadarat): no reload
        const wait = loadDone(id); await ext.tabs.update(id, { url }); await wait; PERF.reused++; return id;
      }
      SEARCH_TABS.delete(key);
    }
    const t = await ext.tabs.create({ url, active: false }); PERF.tabs++;
    const wait = loadDone(t.id);
    ext.tabs.update(t.id, { autoDiscardable: false }).catch(() => {});          // the browser must not unload it between two queries
    SEARCH_TABS.set(key, t.id); await wait;
    return t.id;
  }
  async function closeSearchTabs() { for (const id of SEARCH_TABS.values()) { BANNER.delete(id); await ext.tabs.remove(id).catch(() => {}); } SEARCH_TABS.clear(); }
  async function withTab(url, fn, text = "", post = null, own = false) {
    if (looping && searchHidden && !own) {                                    // `own`: an account check gets its own tab, never the running search's
      const id = await searchTab(url);
      const res = await fn(id);
      if (post) await post(res, id);
      return res;
    }
    const o = await openTab(url, "search", text);
    try {
      await waitComplete(o.tab.id); if (text) await banner(o.tab.id, text);
      await feed(o.tab.id, "⏳ الصفحة انفتحت — ننتظر تتحمّل الوظائف");
      await HA.sleep(2500);
      const res = await fn(o.tab.id);
      if (post) await post(res, o.tab.id);
      return res;
    } finally { await closeTab(o); }
  }
  /* a site switched off in «حساباتي والتقديم» is never opened — whatever link leads to it (an ad's official link, the agent) */
  const HOST_OF = [["linkedin", /(^|\.)linkedin\.com$/], ["bayt", /(^|\.)bayt\.com$/], ["jadarat", /(^|\.)jadarat\.sa$/], ["gulftalent", /(^|\.)gulftalent\.com$/], ["naukrigulf", /(^|\.)naukrigulf\.com$/], ["indeed", /(^|\.)indeed\.com$/], ["awamir", /(^|\.)awamirtawzif\.com$/], ["ejob3", /(^|\.)ejob3\.com$/]];
  const hostPlatform = (u) => { try { const h = new URL(u).hostname; return (HOST_OF.find(([, re]) => re.test(h)) || [])[0] || null; } catch { return null; } };
  async function offSite(u) { const pl = hostPlatform(u); return pl && (await HA.applySettings()).enabled[pl] === false ? pl : null; }

  /* ---------- search loop ---------- */
  let looping = false;
  const setSearch = (patch) => HA.store.patch("searchState", (s) => ({ ...s, ...patch }), {});
  async function startSearch({ platforms, auto } = {}) {
    Object.assign(PERF, { tabs: 0, wins: 0, reused: 0, t0: Date.now() });
    searchHidden = !(await showSearch());
    const goals = await getGoals();
    if (platforms?.length) goals.platforms = [...new Set(platforms)];
    else if (!goals.platforms?.length) goals.platforms = await HA.ensurePlatforms().catch(() => []);          // «الأتمتة التفصيلية»: only the sites the person ticked (even if they were not in the saved goals)
    if (!goals.platforms?.length) throw new Error("اختر منصة واحدة على الأقل.");
    const chosen = [...goals.platforms];
    goals.platforms = HA.activePlatforms(goals, await HA.applySettings());         // a site switched off in «حساباتي والتقديم» is not searched
    if (!goals.platforms.length) { const e = new Error("كل المواقع اللي اخترتها مطفّاة — شغّل موقع واحد على الأقل من «حساباتي والتقديم»."); e.code = "sites_off"; e.sites = chosen; throw e; }
    /* the announcement sites need no goals; LinkedIn / Bayt / … do */
    const siteChosen = goals.platforms.some((id) => HA.PLATFORMS.find((p) => p.id === id && p.kind !== "listing")), listChosen = goals.platforms.some((id) => HA.PLATFORMS.find((p) => p.id === id && p.kind === "listing"));
    const missing = !goals.tracks?.length ? "اختر مساراً واحداً على الأقل (خريج جديد، مبتدئ…)." : (!goals.titlesAll && !goals.titles?.length) ? "اختر نوع وظيفة، أو فعّل «كل الوظائف المتاحة»." : (!goals.placesAll && !goals.places?.length && !goals.customPlaces?.length) ? "اختر مدينة أو منطقة أو دولة، أو فعّل «الكل»." : "";
    const gap = auto ? "" : missing;          // the automation fills the gaps itself (any level, any job type, Saudi Arabia) — it never skips LinkedIn because a box was left empty
    if (siteChosen && gap && !listChosen) throw new Error(gap);
    /* «كل الوظائف» (or no titles) with the field gate on: search WORDS from his field (major + CV), not a blind first page — Jadarat in particular has no way to browse thousands of ads */
    let planGoals = goals;
    if ((await HA.applySettings()).strict !== false) {
      try {
        const [prof, cv] = [await HA.store.get("profile", null), await HA.store.get("cv", null)], seen = new Set(), ft = [];
        for (const t of [...HA.plan.fieldTitles(String(prof?.eduMajor || "")), ...HA.plan.cvTitles(String(cv?.text || ""))]) if (!seen.has(t.en)) { seen.add(t.en); ft.push(t); }
        const mine = (goals.titles || []).map((t) => (typeof t === "string" ? { ar: t, en: t } : t));
        if (goals.titlesAll || !mine.length) { if (ft.length) planGoals = { ...goals, titlesAll: false, titles: ft.slice(0, 8) }; }
        else {          // his own titles first, then a few more from his field so related jobs (e.g. IT support for a CS graduate) are searched too
          const has = new Set(mine.map((t) => String(t.en || t.ar || "").toLowerCase())), extra = ft.filter((t) => !has.has(String(t.en).toLowerCase())).slice(0, 4);
          if (extra.length) planGoals = { ...goals, titles: [...mine, ...extra] };
        }
      } catch { /* keep the goals as they are */ }
    }
    const plan = HA.buildPlan(planGoals, goals.maxSearches || 28);
    if (!plan.length) throw new Error("ما قدرنا نبني بحث من اختياراتك.");
    await HA.store.set("searchState", { running: true, startedAt: Date.now(), plan, idx: 0, found: 0, touched: [], phase: "search", msg: "نبدأ…", errors: siteChosen && gap ? [`منصات الحساب (LinkedIn وغيرها) ما انبحث فيها: ${gap}`] : [], blocked: [] });
    await ext.alarms.create("ha-watch", { periodInMinutes: 1 });
    loop();
  }
  /* announcement sites (no account): the moment one is switched on we read its list page and keep the DIRECT links — no goals or search needed.
     These jobs only show in the «direct links» card (they still go through the strict goal/place check before anything is applied). */
  const listingBusy = new Set();
  async function listingFetch(platform) {
    const P = HA.PLATFORMS.find((p) => p.id === platform && p.kind === "listing"); if (!P) throw new Error("منصة غير معروفة");
    if (listingBusy.has(platform)) return { busy: true };
    listingBusy.add(platform);
    const setL = (patch) => HA.store.patch("listingState", (s) => ({ ...s, [platform]: { ...(s[platform] || {}), ...patch } }), {});
    await setL({ running: true, error: "" });
    try {
      /* straight from the site's HTML — no page opened; the old page reading is the fallback when the site refuses a plain request */
      let r = null;
      try { const jobs = await HA.listing.list(platform, P.url + "jobs"); if (jobs.length) r = { jobs, blocked: false }; } catch { /* fall back */ }
      if (!r) r = await withTab(P.url + "jobs", (tid) => sendToTab(tid, { type: "ha:scrape", query: "" }), `نقرأ إعلانات ${P.ar}`);
      if (r.blocked) throw new Error(r.blocked === "captcha" ? "طلب الموقع اختبار تحقق بشري — افتحه وأكمله بنفسك ثم أعد المحاولة" : "الموقع طلب تسجيل دخول");
      const list = (r.jobs || []).filter((j) => j.url && j.title).slice(0, 60);
      const { added, ids } = await upsertJobs(list, {});
      await setL({ running: false, at: Date.now(), count: list.length, added, ids, error: list.length ? "" : r.note || "ما لقينا إعلانات في الصفحة — ممكن الموقع غيّر تصميمه" });
      return { count: list.length, added };
    } catch (e) { await setL({ running: false, at: Date.now(), error: String(e.message || e).slice(0, 120) }); throw e; }
    finally { listingBusy.delete(platform); }
  }
  async function stopSearch() { await setSearch({ running: false, phase: "stopped", msg: "تم الإيقاف" }); await ext.alarms.clear("ha-watch"); await closeSearchTabs(); }

  async function loop() {
    if (looping) return; looping = true;
    try {
      for (;;) {
        let st = await HA.store.get("searchState", null);
        if (!st?.running) break;
        if (st.phase === "search") {
          if (st.idx >= st.plan.length) {
            const jobs = await HA.store.get("jobs", {});
            // read the ad page for: good-scoring jobs, and any job whose position list / city we still don't know (announcement sites) — the strict goal/place check needs them
            const need = (j) => j && !j.description && (j.goalOk === null || j.locOk === null || (j.score >= 4 && j.goalOk !== false && j.locOk !== false));
            const pick = [...new Set(st.touched)].map((id) => jobs[id]).filter(need).sort((a, b) => b.score - a.score).slice(0, 26).map((j) => j.id);
            await setSearch({ phase: "enrich", enrich: pick, eidx: 0, msg: "نقرأ تفاصيل أفضل الوظائف…" });
            continue;
          }
          const step = st.plan[st.idx];
          if (st.blocked.includes(step.platform)) { await setSearch({ idx: st.idx + 1 }); continue; }
          await setSearch({ msg: `${PNAME[step.platform]}: ${step.title}${step.city ? " — " + step.city : ""}`, site: step.platform });
          HA.devlog.auto("scan", `search ${st.idx + 1} of ${st.plan.length} — ${PNAME[step.platform]}: ${step.title}${step.city ? " — " + step.city : ""} — ${st.found || 0} new jobs so far`);
          try {
            const q = step.platform === "jadarat" ? decodeURIComponent((step.url.split("#ha-q=")[1] || "")) : "";
            let r = null;
            const verdict = (j) => j.goalOk === false ? "بعيدة عن مجالك" : j.locOk === false ? "خارج الأماكن اللي اخترتها" : "";
            /* what we do with a page's result — runs while the page is still open, so the live card tells the person what was read, kept and skipped */
            const slog = (msg, sees) => HA.devlog.push({ src: "AUTO", kind: "search", msg: `[SEARCH] ${PNAME[step.platform]} «${step.title}»${step.city ? " — " + step.city : ""}: ${msg}`, url: step.url, sees });
            const handle = async (rr, tid) => {
              const say = (t, k) => (tid ? feed(tid, t, k) : null);
              if (rr.blocked) {
                slog(`blocked — ${rr.blocked === "captcha" ? "human check (captcha)" : "needs a sign-in"}; this site is skipped for the rest of the run`);
                const cur = await HA.store.get("searchState");
                await say(rr.blocked === "captcha" ? "⛔ الموقع طلب اختبار تحقق بشري — أكمله بنفسك ثم أعد البحث" : "⛔ ما فيه جلسة دخول — سجّل دخولك في المتصفح ثم أعد البحث");
                if (searchHidden && tid) {          // the person has to act: this page is now theirs (kept open, not re-used), with the reason on it and in a notification
                  for (const [k, v] of SEARCH_TABS) if (v === tid) SEARCH_TABS.delete(k);
                  const why = rr.blocked === "captcha" ? `${PNAME[step.platform]} طلب اختبار تحقق بشري — أكمله بنفسك ثم أعد البحث` : `سجّل دخولك في ${PNAME[step.platform]} بنفسك ثم أعد البحث`;
                  BANNER.set(tid, { text: why, lines: [] }); await banner(tid, why);
                  note("ha-need-" + step.platform, rr.blocked === "captcha" ? "خطوة تنتظرك: اختبار تحقق" : `خطوة تنتظرك: تسجيل دخول ${PNAME[step.platform]}`, why + " — اضغط هنا لفتح الصفحة.", true, { type: "wait", tabId: tid });
                }
                await setSearch({ blocked: [...cur.blocked, step.platform], errors: [...cur.errors, `${PNAME[step.platform]}: ${rr.blocked === "captcha" ? "طلب الموقع اختبار تحقق بشري — افتحه في المتصفح وأكمله بنفسك ثم أعد البحث" : "سجّل دخولك في المتصفح ثم أعد البحث"}`] });
                return;
              }
              if (rr.note) { const c = await HA.store.get("searchState"); await say("⚠ " + rr.note); await setSearch({ errors: [...c.errors, `${PNAME[step.platform]}: ${rr.note}`] }); }
              let list = rr.jobs || [];
              await say(list.length ? `📥 قرأنا ${list.length} وظيفة من الصفحة` : "⚠ ما لقينا ولا وظيفة في هالصفحة (فاضية؟ تحتاج دخول؟ أو ما فيه نتايج) — نكمّل للي بعدها", "read");
              if (step.platform === "linkedin" && step.cc && HA.places.byId[step.cc]) {          // the page must really be the country the banner says
                const want = HA.places.byId[step.cc], withLoc = list.filter((j) => j.location);
                if (withLoc.length >= 4) {
                  const inside = withLoc.filter((j) => HA.places.inCountryRaw(j.location, want)).length;
                  if (inside / withLoc.length < 0.4) {
                    const seen = HA.places.countries.map((c) => [c, withLoc.filter((j) => HA.places.inCountryRaw(j.location, c)).length]).sort((a, b) => b[1] - a[1])[0];
                    const cur0 = await HA.store.get("searchState");
                    await say(`⚠ طلبنا ${want.ar} لكن النتايج من ${seen && seen[1] ? seen[0].ar : "مكان ثاني"} — ما نحسبها لـ ${want.ar}`);
                    await setSearch({ errors: [...(cur0.errors || []), `LinkedIn: طلبنا ${want.ar} لكن النتايج طلعت ${seen && seen[1] ? seen[0].ar : "من مكان ثاني"} — ما حسبناها لـ ${want.ar}`] });
                    list = withLoc.filter((j) => HA.places.inCountryRaw(j.location, want));      // keep only what really is in the requested country
                  }
                }
              }
              const { added, ids } = await upsertJobs(list, { track: step.track });
              { const jn = await HA.store.get("jobs", {}), seen0 = ids.map((x) => jn[x]).filter(Boolean), off = seen0.filter((j) => verdict(j));
                slog(list.length ? `read ${list.length} cards — new ${added}, already saved ${Math.max(0, list.length - added)}, fit ${seen0.length - off.length}, skipped ${off.length}` : `0 cards — ${rr.note || rr.error || "no reason given"}`,
                  { query: q || step.title, city: step.city || "", skipped: off.slice(0, 5).map((j) => `${String(j.title).slice(0, 40)}: ${verdict(j)}`) }); }
              const cur = await HA.store.get("searchState");
              await setSearch({ found: (cur.found || 0) + added, touched: [...cur.touched, ...ids] });
              if (list.length) {
                const jobsNow = await HA.store.get("jobs", {}), seen = ids.map((i) => jobsNow[i]).filter(Boolean);
                const skipped = seen.filter((j) => verdict(j)), good = seen.length - skipped.length;
                await say(`💾 جديدة ${added} انحفظت في «الوظائف» — مكررة ${Math.max(0, list.length - added)} — مناسبة ${good}، متخطّاة ${skipped.length}`, "keep");
                for (const j of skipped.slice(0, 2)) await say(`⏭ تخطّينا «${String(j.title || "").slice(0, 38)}» — ${verdict(j)}`);
                const top = seen.filter((j) => !verdict(j)).sort((a, b) => (b.score || 0) - (a.score || 0)).slice(0, 2);
                for (const j of top) await say(`✔ «${String(j.title || "").slice(0, 38)}» — ${j.company || ""} (نقاط ${j.score ?? "—"})`);
              }
              if (!searchHidden) await HA.sleep(2200);          // time to read the card before the page closes (only when the pages are shown)
            };
            if (HA.PLATFORMS.find((p) => p.id === step.platform)?.kind === "listing") { try { const jobs = await HA.listing.list(step.platform, step.url); if (jobs.length) { r = { jobs, blocked: false }; await handle(r, 0); } } catch { /* page reading below */ } }
            if (!r) r = await limit(withTab(step.url, (tid) => sendToTab(tid, { type: "ha:scrape", query: q }), `نبحث في ${PNAME[step.platform]}: ${step.title}${step.city ? " — " + step.city : ""} (${st.idx + 1} من ${st.plan.length})`, handle), 180000, `بحث ${PNAME[step.platform]}`).catch(async (er) => { if (/ما ردّت خلال/.test(String(er.message))) { HA.devlog.auto("error", `[WATCHDOG] search step stopped after 3 min — ${PNAME[step.platform]}: ${step.title} — moving to the next one`); const k = step.platform, id = SEARCH_TABS.get(k); if (id != null) { SEARCH_TABS.delete(k); ext.tabs.remove(id).catch(() => {}); } } throw er; });
          } catch (e) { const cur = await HA.store.get("searchState"); HA.devlog.push({ src: "AUTO", kind: "error", msg: `[SEARCH] ${PNAME[step.platform]} «${step.title}»: ${String(e.message || e).slice(0, 160)}`, url: step.url }); await setSearch({ errors: [...(cur.errors || []), `${PNAME[step.platform]}: ${String(e.message || e).slice(0, 80)}`] }); }
          await setSearch({ idx: (await HA.store.get("searchState")).idx + 1 });
          await HA.sleep(1800 + Math.random() * 2200);
        } else if (st.phase === "enrich") {
          if (st.eidx >= (st.enrich || []).length) { await finish(); review().catch(() => {}); break; }
          const jobs = await HA.store.get("jobs", {}), job = jobs[st.enrich[st.eidx]];
          if (job) {
            await setSearch({ msg: `نقرأ: ${job.title.slice(0, 40)}` });
            try {
              let d = null, saved = false;
              if (job.announcement && /^(awamir|ejob3)$/.test(job.source || "")) { try { d = await HA.listing.detail(job.url); if (!d?.description) d = null; } catch { d = null; } }
              if (!d) d = await withTab(job.url, (tid) => sendToTab(tid, { type: "ha:detail" }, 5), `نقرأ تفاصيل الوظيفة: ${String(job.title || "").slice(0, 50)} (${st.eidx + 1} من ${st.enrich.length})`, async (dd, tid) => {
                await feed(tid, dd?.description ? `📄 قرأنا التفاصيل (${dd.description.length} حرف) ونطابقها مع سيرتك وأهدافك` : "⚠ ما قدرنا نقرأ تفاصيل هذي الوظيفة — نكمّل بالبيانات اللي عندنا");
                if (dd?.description) { await upsertJobs([{ url: job.url, title: job.title, company: job.company || dd.company, location: dd.location || job.location, description: dd.description, emails: dd.emails, ...(dd.announcement ? { announcement: true, titles: dd.titles || [], applyUrl: dd.applyUrl || "" } : {}) }]); saved = true;
                  const j2 = (await HA.store.get("jobs", {}))[job.id];
                  await feed(tid, j2 ? (j2.goalOk === false ? `⏭ بعيدة عن مجالك — ما راح نقدّم عليها` : j2.locOk === false ? `⏭ خارج الأماكن اللي اخترتها — ما راح نقدّم عليها` : `✔ مناسبة — نقاطها ${j2.score ?? "—"}${j2.emails?.length ? "، فيها إيميل للتقديم" : ""}`) : "✔ انحفظت التفاصيل");
                }
                if (!searchHidden) await HA.sleep(1800);
              });
              if (d?.description && !saved) await upsertJobs([{ url: job.url, title: job.announcement ? job.title : job.title, company: job.company || d.company, location: d.location || job.location, description: d.description, emails: d.emails, ...(d.announcement ? { announcement: true, titles: d.titles || [], applyUrl: d.applyUrl || "" } : {}) }]);
            } catch { /* keep the search-card data */ }
            await HA.sleep(1500 + Math.random() * 1500);
          }
          await setSearch({ eidx: st.eidx + 1 });
        } else break;
      }
    } finally { looping = false; if (!(await HA.store.get("searchState", null))?.running) await closeSearchTabs(); }
  }
  /* the AI's second opinion on borderline search results runs AFTER the search is finished and never delays anything: not while «الأتمتة» is running, and not when the AI is paused */
  async function review() {
    const ai = await HA.ai.cfg(); if (!HA.ai.usable(ai)) return;
    if ((await HA.store.get("autoState", null))?.running) return;
    const st = await HA.store.get("searchState"), jobs = await HA.store.get("jobs", {}), cv = await HA.store.get("cv", null), goals = await getGoals();
    const cand = [...new Set(st.touched || [])].map((id) => jobs[id]).filter((j) => j && j.description && j.score >= 5 && j.score <= 7 && !j.aiNote).slice(0, 6);
    for (const j of cand) {
      if (!HA.ai.usable(ai)) return;
      const r = await HA.ai.reviewJob({ job: j, goals, cvText: cv?.text, rules: j });
      if (!r) continue;
      const final = Math.max(j.score - 2, Math.min(j.score + 2, r.fit));
      await HA.store.patch("jobs", (all) => { if (all[j.id]) { all[j.id].aiNote = r.reason; all[j.id].aiFit = r.fit; all[j.id].score = final; all[j.id].verdict = final >= 7 ? "good" : final >= 5 ? "maybe" : "weak"; } return all; }, {});
      HA.log("ai_review", { job: j.title.slice(0, 50), rules: j.score, ai: r.fit });
    }
  }
  async function finish() {
    const st = await HA.store.get("searchState");
    await setSearch({ running: false, phase: "done", msg: `انتهينا — ${st.found} وظيفة جديدة`, finishedAt: Date.now() });
    HA.devlog.auto("info", `[PERF] search took ${Math.round((Date.now() - PERF.t0) / 1000)} s — ${PERF.tabs} search tabs opened (${PERF.wins} as pop-up windows, ${PERF.reused} pages re-used an open tab), ${st.found} new jobs${searchHidden ? " — pages hidden" : " — pages shown"}`, { did: { ms: Date.now() - PERF.t0, tabs: PERF.tabs, windows: PERF.wins, reused: PERF.reused, found: st.found, hidden: searchHidden } });
    perfStorage("after search");
    await ext.alarms.clear("ha-watch");
  }

  /* ---------- applications ---------- */
  const STATUSES = ["applied", "replied", "interview", "offer", "rejected", "failed", "withdrawn", "needs_user", "dry_run"];
  async function setApp(id, patch, note) {
    await HA.store.patch("apps", (apps) => {
      const a = apps[id] || { history: [] };
      if (patch.status && patch.status !== a.status) a.history.push({ t: Date.now(), status: patch.status, note: note || "" });
      apps[id] = { ...a, ...patch };
      return apps;
    }, {});
  }
  const nameOf = (p, lang) => (lang === "ar" ? `${p.firstName} ${p.lastName}` : `${p.firstNameEn || p.firstName} ${p.lastNameEn || p.lastName}`).trim();
  /* ---- the application e-mail: template (settings.mail, or the ready English/Arabic letter) → draft → review popup or direct send ---- */
  async function withEmail(p) { if (p.email) return p; const g = await HA.gmail.status().catch(() => ({})); return g.email ? { ...p, email: g.email } : p; }
  async function draft(id, { ai: useAi = true } = {}) {
    const [jobs, p0, cv, st] = [await HA.store.get("jobs", {}), await HA.store.get("profile", null), await HA.store.get("cv", null), await HA.store.get("settings", {})];
    const job = jobs[id]; if (!job || !p0) throw new Error("بيانات ناقصة");
    const p = await withEmail(p0);
    const lang = HA.isArabic(`${job.title} ${job.description || job.snippet || ""}`) ? "ar" : "en";
    const base = HA.mail.build(job, p, lang, st.mail);
    const ai = await HA.ai.cfg();
    if (useAi && HA.ai.usable(ai)) { const r = await HA.ai.draftEmail({ job, profile: p, cvText: cv?.text, lang }); if (r?.subject && r?.body) return { ...r, by: "ai", to: job.emails?.[0] || "", date: "" }; }
    return { ...base, by: "template", to: job.emails?.[0] || "" };
  }
  /* the date in the letter is the day it is actually sent: a draft that waited for review gets today's date */
  const freshDate = (txt, draftDate) => { const today = HA.mail.fmtDate(); return draftDate && draftDate !== today ? String(txt).split(draftDate).join(today) : txt; };
  async function sendMail({ id, to, subject, body, draftDate }) {
    if (String(id).startsWith("r:")) { const r = await HA.outreachBg.sendReviewed(id.slice(2), { to, subject, body, draftDate }, false); await removeReview(id); HA.log("email_sent", { kind: "recruiter" }); return r; }
    const [p, file, jobs] = [await HA.store.get("profile", null), await HA.store.get("cvFile", null), await HA.store.get("jobs", {})];
    if (!p || !file) throw new Error("أكمل بياناتك وارفع السيرة أولاً.");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to || "")) throw new Error("الإيميل غير صحيح.");
    subject = freshDate(subject, draftDate); body = freshDate(body, draftDate);
    const bad = HA.mail.unresolved(`${subject}\n${body}`); if (bad.length) throw new Error("في الرسالة متغيّرات ما انحلّت: " + bad.join(" ") + " — عدّلها أو احذفها.");
    const cvf = (await HA.cvtailor.file(id)) || file;                                // the copy tailored for this job (when «كيّف سيرتي» made one), otherwise the CV as it is
    const r = await HA.gmail.send({ to, subject, text: body, fromName: nameOf(p, "en"), attachments: [{ name: cvf.name, type: cvf.type, b64: cvf.b64 }] });
    const job = jobs[id];
    await setApp(id, { status: "applied", via: "email", site: "gmail", appliedAt: Date.now(), threadId: r.threadId, to, subject, title: job?.title, company: job?.company, reason: "", questions: [], cvId: await HA.cvlib.currentId().catch(() => null) }, "أُرسل بالإيميل إلى " + to);
    await removeReview(id);
    HA.log("email_sent", { job: (job?.title || "").slice(0, 50) });
    return r;
  }
  async function saveGmailDraft({ id, to, subject, body, draftDate }) {
    if (String(id).startsWith("r:")) { const r = await HA.outreachBg.sendReviewed(id.slice(2), { to, subject, body, draftDate }, true); await removeReview(id); return r; }
    const [p, file, jobs] = [await HA.store.get("profile", null), await HA.store.get("cvFile", null), await HA.store.get("jobs", {})];
    if (!p || !file) throw new Error("أكمل بياناتك وارفع السيرة أولاً.");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to || "")) throw new Error("الإيميل غير صحيح.");
    subject = freshDate(subject, draftDate); body = freshDate(body, draftDate);
    const r = await HA.gmail.draft({ to, subject, text: body, fromName: nameOf(p, "en"), attachments: [{ name: file.name, type: file.type, b64: file.b64 }] });
    const job = jobs[id];
    await setApp(id, { status: "needs_user", via: "email", site: "gmail", reason: "gmail_draft", title: job?.title, company: job?.company, to, subject }, "حُفظت مسودة في Gmail");
    await removeReview(id);
    return r;
  }

  /* ---- review queue: drafts wait here; the icon shows how many; a small popup window lets the person edit and send ---- */
  const getQ = () => HA.store.get("reviewQ", []);
  async function queueReview(job, d) {
    const prev = await getQ();
    await HA.store.set("reviewQ", [...prev.filter((x) => x.id !== job.id), { id: job.id, to: d.to, subject: d.subject, body: d.body, date: d.date || "", title: job.title, company: job.company || "", by: d.by, at: Date.now() }]);
    await refreshBadge();
    await HA.popups.enqueue({ kind: "review", key: "review:" + job.id, url: APP() + "#review/" + job.id, w: 700, h: 880 });
  }
  HA.rv = { add: async (item) => { const prev = await getQ(); await HA.store.set("reviewQ", [...prev.filter((x) => x.id !== item.id), { ...item, at: Date.now() }]); await refreshBadge(); await HA.popups.enqueue({ kind: "review", key: "review:" + item.id, url: APP() + "#review/" + item.id, w: 700, h: 880 }); } };
  async function removeReview(id) { const q = await getQ(); if (q.some((x) => x.id === id)) await HA.store.set("reviewQ", q.filter((x) => x.id !== id)); await refreshBadge(); }
  /* every pending draft becomes its own popup; they appear one after the other, each after the previous one is closed */
  async function openReview() {
    for (const it of await getQ()) await HA.popups.enqueue({ kind: "review", key: "review:" + it.id, url: APP() + "#review/" + it.id, w: 700, h: 880 });
  }
  /* every notification goes through HA.notify (lib/notify.js): kept in the 🔔 list, the person's types / quiet hours / grouping respected */
  const note = (id, title, message, sticky, opts) => HA.notify(id, title, message, sticky, opts).catch(() => {});
  async function refreshBadge() {
    try {
      const [onb, q, upd] = [await HA.store.get("onboarded", false), await getQ(), await HA.store.get("updateInfo", null)];
      const set = (text, color, title) => { ext.action.setBadgeText({ text }); if (text) ext.action.setBadgeBackgroundColor({ color }); ext.action.setTitle({ title }); };
      HA.pulse?.set(!onb || q.length > 0);
      const ib = await inboxUnseen().catch(() => []), un = (await HA.notify.unread().catch(() => [])).filter((n) => n.type === "wait" || n.type === "pause");
      if (!onb) set("!", "#d97706", "مساعد التوظيف — أكمل الإعداد");
      else if (un.length) set("!" + un.length, "#d97706", `مساعد التوظيف — ${un.length} خطوة تنتظرك (افتح 🔔 في لوحة التحكم)`);      // also when desktop notifications are blocked
      else if (ib.length) set("★" + ib.length, "#c2410c", `مساعد التوظيف — ${ib.length} رد مهم (مقابلة/عرض/رسالة) ينتظرك`);
      else if (q.length) set(String(q.length), "#2563eb", `مساعد التوظيف — ${q.length} رسالة تنتظر مراجعتك`);
      else if (upd?.newer && upd.latest && HA.update.compareVersions(upd.latest, ext.runtime.getManifest().version) > 0) set("↑", "#0f6b4f", `مساعد التوظيف — تحديث ${upd.latest} متاح (الإعدادات ← تحديث البرنامج)`);
      else set("", "#2563eb", "مساعد التوظيف");
    } catch { /* */ }
  }
  ext.runtime.onInstalled.addListener(async (d) => {
    await refreshBadge();
    if (d.reason === "install") await note("ha-welcome", "مساعد التوظيف جاهز 👋", "أكمل الإعداد من الصفحة اللي انفتحت. وثبّت الأيقونة 📌 من قائمة الإضافات (🧩) عشان تنتبه لتنبيهاتها.", true);
  });
  refreshBadge();
  ext.storage.onChanged.addListener((c, area) => { if (area === "local" && (c.onboarded || c.reviewQ || c.updateInfo || c.notices)) refreshBadge(); });
  /* a click opens the exact place: the waiting tab (sign-in, paused before submit), the review pop-ups, or the dashboard view of that notice */
  async function openNotice(n) {
    if (!n) return openApp("");
    await HA.notify.markRead([n.id]).catch(() => {});
    if (n.nid === "ha-welcome") return openApp("welcome");
    if (n.target === "review") return openReview();
    if (n.tabId != null) { try { const t = await ext.tabs.update(n.tabId, { active: true }); if (t?.windowId != null) await ext.windows?.update?.(t.windowId, { focused: true }); return; } catch { /* the tab is gone: open the list instead */ } }
    return openApp(n.target || "");
  }
  if (ext.notifications?.onClicked) ext.notifications.onClicked.addListener(async (id) => { ext.notifications.clear(id); await openNotice(await HA.notify.byNid(id)); });

  /* ---------- the inbox watcher: replies / interviews / offers / recruiter messages → a badge, a notification and (if allowed) a Gmail star ---------- */
  const INBOX_AR = { interview: "📅 مقابلة", offer: "🎉 عرض وظيفي", message: "💬 رسالة", replied: "↩ رد", rejected: "✖ اعتذار" };
  const IMPORTANT = ["interview", "offer", "message"];
  async function inboxSync() {
    const st = await HA.gmail.status(); if (!st.connected) return { added: 0 };
    const cur = await HA.store.get("inbox", {}), r = await HA.gmail.inbox(cur);
    const fresh = r.items.filter((x) => !cur[x.id]);
    if (fresh.length) {
      const starred = IMPORTANT.filter(() => true), gm = await HA.gmail.star(fresh.filter((x) => starred.includes(x.kind)).map((x) => x.id)).catch(() => 0);
      await HA.store.patch("inbox", (all) => { for (const x of fresh) all[x.id] = { ...x, seen: false, starred: IMPORTANT.includes(x.kind), gstar: gm > 0 && IMPORTANT.includes(x.kind) }; const keys = Object.keys(all).sort((a, b) => (all[b].at || 0) - (all[a].at || 0)); for (const k of keys.slice(120)) delete all[k]; return all; }, {});
      const top = fresh.find((x) => x.kind === "offer") || fresh.find((x) => x.kind === "interview") || fresh.find((x) => x.kind === "message") || fresh[0];
      if (IMPORTANT.includes(top.kind) || fresh.length) await note("ha-inbox", `${INBOX_AR[top.kind] || "رد"} — ${top.from || "جديد"}`, `${top.subject}${fresh.length > 1 ? `\n(+${fresh.length - 1} رد آخر)` : ""}`, IMPORTANT.includes(top.kind));
      HA.log("inbox", { added: fresh.length });
    }
    await HA.store.set("lastInbox", Date.now()); await refreshBadge();
    return { added: fresh.length };
  }
  const inboxUnseen = async () => Object.values(await HA.store.get("inbox", {})).filter((x) => !x.seen && IMPORTANT.includes(x.kind));

  async function gmailSync() {
    const st = await HA.gmail.status(); if (!st.connected) return { updated: 0 };
    const apps = await HA.store.get("apps", {}), res = await HA.gmail.sync(apps), ai = await HA.ai.cfg();
    let n = 0, asked = 0;
    const byRules = (t) => /interview|مقابلة|assessment|اختبار|schedule a call|دعوة/i.test(t) ? "interview" : /unfortunately|regret to|not (be )?(moving|proceed)|declin|نأسف|للأسف|لم يتم اختيارك|غير مناسب/i.test(t) ? "rejected" : /job offer|offer letter|عرض وظيفي|congratulations|تهانينا/i.test(t) ? "offer" : null;
    for (const r of res) {
      const a = apps[r.jobId]; if (a?.lastReplyId === r.lastId) continue;
      let status = r.status;
      if (status === "replied") { const q = byRules(`${r.subject} ${r.snippet}`); if (q) status = q; else if (HA.ai.usable(ai) && asked < 5) { asked++; status = (await HA.ai.classifyReply({ subject: r.subject, snippet: r.snippet })) || status; } }
      if (status === "other" || status === "info") status = "replied";
      await setApp(r.jobId, { status, lastReplyId: r.lastId, lastReply: r.snippet.slice(0, 200) }, r.subject);
      n++;
    }
    await HA.store.set("lastSync", Date.now());
    return { updated: n };
  }


  /* ---------- apply queue: the person approves a batch once; we work through it on their signed-in sessions ---------- */
  const DONE_STATES = ["applied", "interview", "offer", "replied"];
  let applying = false;
  const setApply = (patch) => HA.store.patch("applyState", (s) => ({ ...s, ...patch }), {});
  const todayCount = (apps) => { const d0 = new Date(); d0.setHours(0, 0, 0, 0); return Object.values(apps).filter((a) => a.appliedAt >= d0.getTime() && ["email", "site"].includes(a.via) && a.status !== "failed").length; };

  /* every real send/submission (used for the hourly and daily limits) and the pause between two of them, in seconds */
  const sentTimes = (apps) => Object.values(apps).filter((a) => a.appliedAt && ["email", "site"].includes(a.via) && a.status !== "failed").map((a) => a.appliedAt).sort((x, y) => x - y);
  const pickGap = (prefs, kind) => {
    const floor = kind === "email" ? 10 : 20;          // the safe minimum (protects the account from «too fast = a bot» limits)
    if (prefs.delayMode === "custom") { const a = Math.max(floor, +prefs.delayMin || floor), b = Math.max(a, +prefs.delayMax || a); return a + Math.random() * (b - a); }
    return kind === "email" ? 10 + Math.random() * 15 : 20 + Math.random() * 35;      // default: 20–55 s between site applications, 10–25 s between e-mails
  };
  /* [PERF] the biggest storage keys (sizes only) */
  async function perfStorage(when) {
    try { const all = await ext.storage.local.get(null), sz = Object.entries(all).map(([k, v]) => [k, JSON.stringify(v ?? null).length]).sort((a, b) => b[1] - a[1]);
      HA.devlog.auto("info", `[PERF] storage ${when}: ${Math.round(sz.reduce((n, [, b]) => n + b, 0) / 1024)} KB in ${sz.length} keys — ${sz.slice(0, 6).map(([k, b]) => `${k} ${Math.round(b / 1024)} KB`).join(", ")}`, { did: sz.slice(0, 15).map(([k, b]) => `${k}: ${b}`) }); } catch { /* */ }      // "key: bytes" lines, not {key: bytes}: a storage key is not a field label (cvv:<id> is a CV version, not a card CVV)
  }
  setTimeout(() => perfStorage("at start"), 8000);
  async function startApply({ ids, dryRun: dry0, tabId, assist, tailor, agentFirst, devRun }) {
    const test = !!devRun, dryRun = !!dry0 || test;                      // `devRun`: started from the diagnostics page — skips the filters and always stops before the final submit; normal runs keep their own stops (LinkedIn switched to manual, review panel, e-mail review)
    const tlog = (id, what) => HA.devlog.test(`filter skipped — a normal run would reject it: ${what}`, jobs[id]);
    const [p, cv, goals, apps, jobs] = [await HA.store.get("profile", null), await HA.store.get("cvFile", null), await getGoals(), await HA.store.get("apps", {}), await HA.store.get("jobs", {})];
    try { HA.auto?.note?.(cv ? `📄 السيرة اللي بتنرسل: «${cv.name || "بدون اسم"}»${(tailor ? " — وبنعدّل نسخة لكل وظيفة" : " — بدون تعديل")}` : "⚠ ما فيه ملف سيرة محفوظ — التقديم بيكون بدون سيرة مرفقة. ارفع سيرتك أول."); } catch { /* */ }
    if (!p || !cv) throw new Error("أكمل بياناتك وارفع السيرة أولاً.");
    const doneKeys = HA.plan.appliedKeys(apps, jobs), seenKeys = new Set();
    const fresh0 = [...new Set(ids)].filter((id) => jobs[id] && (!DONE_STATES.includes(apps[id]?.status) || (test && tlog(id, `already applied (${apps[id]?.status})`))));
    /* the same job on two sites (same title + same company) is one job: skip it when already applied, and keep only one copy inside this batch */
    const fresh = fresh0.filter((id) => { const k = HA.plan.dupKey(jobs[id]); if (!k) return true; if (doneKeys.has(k) || seenKeys.has(k)) return test ? tlog(id, "same title + company as another application (duplicate)") : false; seenKeys.add(k); return true; });
    const dupSkipped = fresh0.length - fresh.length;
    if (!fresh.length) throw new Error(dupSkipped ? "كل الوظائف المختارة سبق التقديم عليها (نفس الاسم والشركة في موقع ثاني)." : "ما فيه وظائف جديدة في الاختيار (يمكن قدّمت عليها).");
    const [pf, gm0] = [await HA.applySettings(), await HA.gmail.status().catch(() => ({ connected: false }))];
    /* a job that looks far from the chosen field / place is NOT dropped any more: it gets a warning (shown in «طلباتي» and on the page bar) and the application goes ahead.
       «apply.strict» (Settings → فحص السيرة) brings the old behaviour back: only jobs that match the goal AND the place are applied to. */
    const cvc = await cvCtx(), warns = {}, strict = pf.strict !== false, prof0 = await HA.store.get("profile", null);       // strict is the DEFAULT now: off-field jobs are not applied to
    for (const id of fresh) { const sc = HA.scoreJob(jobs[id], goals, cvc), fit0 = HA.plan.jobFit(jobs[id], goals, { profile: prof0, cvText: cvc?.text }); if (fit0 === "off") warns[id] = "تنبيه: الوظيفة خارج تخصصك وما هي من الوظائف العامة"; else if (sc.locOk !== true) warns[id] = "تنبيه: مكان الوظيفة خارج المدينة/الدولة اللي حددتها"; }
    if (test) for (const id of fresh) if (warns[id]) tlog(id, `field / place / strict gate — ${warns[id]}`);
    const fitOk = strict && !test ? fresh.filter((id) => !warns[id]) : fresh;
    const gateSkipped = fresh.length - fitOk.length + dupSkipped;
    if (!fitOk.length) throw new Error(`الوظائف المختارة (${fresh.length}) ما هي من تخصصك ولا من الوظائف العامة (خدمة عملاء، دعم فني، مركز اتصال، إدخال بيانات…) أو خارج المدينة/الدولة اللي حددتها.`);
    const queue = fitOk.filter((id) => (jobs[id].emails?.length && gm0.connected && pf.enabled.gmail && pf.preferEmail) || pf.enabled[jobs[id].source] !== false);
    if (!queue.length) throw new Error("التقديم معطّل للمنصات اللي اخترت منها الوظائف — فعّله من اللوحة اليمنى.");
    const cap = (await HA.applySettings()).dailyCap;
    if (applying && (await HA.store.get("applyState", null))?.running) throw new Error("فيه تقديم شغّال الحين — أوقفه أولاً أو انتظر ينتهي.");
    await HA.store.set("applyState", { running: true, startedAt: Date.now(), devRun: test, queue, idx: 0, warns, dryRun: !!dryRun, assist: !!assist, tailor: !!tailor, agentFirst: !!agentFirst, tabId: tabId || null, results: {}, blocked: [], waits: {}, lanes: {}, startedAt: Date.now(), msg: gateSkipped ? `نبدأ… (استبعدنا ${gateSkipped} لأنها ما تطابق هدفك/مكانك)` : "نبدأ…", cap, gateSkipped });
    HA.devlog.auto("info", `apply run started: ${queue.length} jobs${dryRun ? " (Dry-Run: stops before every final submit)" : " (LIVE: real submissions)"}`, { sees: { queue: queue.slice(0, 40).map((id) => `${jobs[id]?.title || id} — ${jobs[id]?.source || ""}`), skippedByGate: gateSkipped, warnings: Object.keys(warns).length } });
    if (!dryRun) HA.devlog.safety("warn", "Dry-Run is OFF — this run submits applications for real", {});
    if (test) HA.devlog.test(`test run of ${queue.length} jobs: daily / hourly limits and the pause between jobs are not applied; every job stops before its final submit`);
    await ext.alarms.create("ha-watch", { periodInMinutes: 1 });
    applyLoop();
  }
  /* Live Debug: up to SITE_MAX saved jobs on every enabled site; every one is filled to its last step and stopped (never sent, never counted) */
  /* a diagnostics run: a picture of the page as it stood when the application stopped (its last step, or where it got stuck), so the person can check
     the results afterwards. Kept on this device only, one key per job ("devShot:<id>", "devShot:r:<id>" for the second try) — never in the log or the backup.
     Only a page that is in front in its own window can be pictured; the pages of a run open that way by default. */
  async function devShot(id, tabId) {
    try {
      const t = await ext.tabs.get(tabId); if (!t?.active) return false;
      const a = await HA.store.get("applyState", {}), key = (a.retried ? "r:" : "") + id;
      const url = await ext.tabs.captureVisibleTab(t.windowId, { format: "jpeg", quality: 55 });
      await HA.store.set("devShot:" + key, { at: Date.now(), url });
      await HA.store.patch("applyState", (x) => ({ ...x, shots: [...new Set([...(x.shots || []), key])] }), {});
      return true;
    } catch (e) { HA.devlog.test(`no screenshot of this page (${String(e.message || e).slice(0, 90)})`); return false; }
  }
  /* «معاينة حيّة»: the program page asks (only while it is open) for a small picture of each site's work window. Kept in memory only:
     never stored, logged or backed up. A minimized or covered window draws nothing, so it keeps its last picture. Chrome allows ~2 pictures a second. */
  const PREVIEW = new Map();                 // slot → { at, url }
  async function previews() {
    for (const k of PREVIEW.keys()) if (!WORKS.has(k)) PREVIEW.delete(k);
    for (const [k, w] of WORKS) {
      try { const wn = await ext.windows.get(w.winId); if (wn.state !== "minimized") { PREVIEW.set(k, { at: Date.now(), url: await ext.tabs.captureVisibleTab(w.winId, { format: "jpeg", quality: 35 }) }); await HA.sleep(550); } } catch { /* hidden / closed: keep the last one */ }
    }
    return [...WORKS.keys()].map((slot) => ({ slot, name: slot === "main" ? "" : laneName(slot), free: !!WORKS.get(slot)?.free, ...(PREVIEW.get(slot) || {}) }));
  }
  async function devSiteRun() {
    for (const k of (await HA.store.get("applyState", null))?.shots || []) await HA.store.remove("devShot:" + k);      // the pictures of the last test go with it
    const [jobs, apps, pf, gm] = [await HA.store.get("jobs", {}), await HA.store.get("apps", {}), await HA.applySettings(), await HA.gmail.status().catch(() => ({ connected: false }))];
    const per = {}, ids = [], siteOf = {};
    for (const j of Object.values(jobs).sort((a, b) => (b.score || 0) - (a.score || 0))) {
      if (!j?.id || DONE_STATES.includes(apps[j.id]?.status)) continue;
      const key = j.emails?.length && gm.connected && pf.enabled.gmail && pf.preferEmail ? "gmail" : LISTING.includes(j.source) ? (j.applyUrl && routeOf(j.applyUrl)) || "other" : j.source;
      if (!key || pf.enabled[key] === false || (per[key] || 0) >= HA.plan.SITE_MAX) continue;
      per[key] = (per[key] || 0) + 1; ids.push(j.id); siteOf[j.id] = key;
    }
    if (!ids.length) throw new Error("ما فيه وظائف محفوظة تنفع للاختبار — اضغط «بحث فقط» أول.");
    const nameOf = (k) => (k === "gmail" ? "Gmail" : k === "other" ? "مواقع الشركات" : PNAME[k] || k);
    await startApply({ ids, dryRun: true, devRun: true });
    await HA.store.patch("applyState", (x) => ({ ...x, siteOf, siteName: Object.fromEntries(Object.keys(per).map((k) => [k, nameOf(k)])) }), {});
    HA.devlog.test(`site test run: ${ids.length} jobs, up to ${HA.plan.SITE_MAX} per site — every one stops before its final submit`);
    return { count: ids.length, sites: Object.fromEntries(Object.entries(per).map(([k, n]) => [k === "gmail" ? "Gmail" : k === "other" ? "مواقع الشركات" : PNAME[k] || k, n])) };
  }
  /* after the first pass of a diagnostics run: every job that did not reach its last step gets ONE more try —
     with the smart agent when it is set up (it also stops before the final submit on a test run), else the script again. Sign-in / captcha wait for the person and are not retried. */
  async function devRetry(cur) {
    const jobs = await HA.store.get("jobs", {});
    const bad = (cur.queue || []).filter((id) => { const r = String(cur.results?.[id] || ""); return r && r !== "dry_run" && !/^needs_user:(login|captcha)$/.test(r); });
    await setApply({ retried: true, retry: {} });
    for (const id of bad) {
      if (!(await HA.store.get("applyState", null))?.running) return;
      const job = jobs[id]; if (!job) continue;
      await setLane("retry", `🔁 محاولة ثانية: ${String(job.title || "").slice(0, 40)}`);
      let out;
      try {
        await HA.agent.start({ url: job.url, jobId: id });
        let run = null;
        /* up to 8 min, but a test never waits for the person (an agent question) and never sits still: no new step for 2 min → it ends here */
        let lastStep = -1, still = 0;
        for (let t = 0; t < 240; t++) { await HA.sleep(2000); run = (await HA.agent.handlers["agent:state"]()).run; if (!run || run.stage === "done" || !(await HA.store.get("applyState", null))?.running) break; if (run.waiting) { HA.devlog.test("the agent asks the person — a test does not wait; the attempt ends here", job); break; } if (run.step !== lastStep) { lastStep = run.step; still = 0; } else if (++still >= 60) { HA.devlog.test("the agent made no step for 2 min — the attempt ends here", job); break; } }
        if (run?.tabId) await devShot(id, run.tabId);
        if (run && run.stage !== "done") await HA.agent.stop("انتهت مهلة المحاولة الثانية");
        const s = run?.result?.status;
        out = { status: s === "ready_to_submit" ? "dry_run" : "failed", via: "agent", why: s === "ready_to_submit" ? "" : String(run?.result?.summary || s || "ما رد الوكيل").slice(0, 160) };
      } catch (e) {
        HA.devlog.test(`retry without the agent (${String(e.message || e).slice(0, 80)}) — the script tries once more`, job);
        try { const res = await applyOne(job, await HA.store.get("applyState", null)); out = { status: res.status === "needs_user" ? "needs_user:" + (res.reason || "") : res.status, via: "script", why: String(res.reason || (res.trace || []).slice(-1)[0] || "").slice(0, 160) }; }
        catch (e2) { out = { status: "failed", via: "script", why: String(e2.message || e2).slice(0, 160) }; }
      }
      await HA.store.patch("applyState", (x) => ({ ...x, retry: { ...(x.retry || {}), [id]: out } }), {});
    }
  }
  async function stopApply() {
    const tasks = await HA.store.get("applyTasks", {});
    await setApply({ running: false, msg: "تم الإيقاف", waits: {}, waiting: null, lanes: {} }); await HA.store.remove("applyTasks");
    await HA.popups.closeByPrefix("login:");                                   // the "sign in" windows we opened for the lanes that were waiting
    for (const t of Object.values(tasks)) if (t?.tabId) ext.tabs.remove(t.tabId).catch(() => {});
  }

  /* ---- lanes: every site (LinkedIn, Bayt, Jadarat…) and Gmail is its own lane; all lanes work at the SAME time (inside one lane: one at a time, with that lane's own gap) ---- */
  let inflight = 0, claimChain = Promise.resolve(); const laneInf = {};
  const claimSlot = (fn) => { const p = claimChain.then(fn); claimChain = p.catch(() => {}); return p; };
  async function laneOf(job) {
    const [gm, prefs] = [await HA.gmail.status().catch(() => ({ connected: false })), await HA.applySettings()];
    if (job.emails?.length && gm.connected && prefs.enabled.gmail && prefs.preferEmail) return "email";
    if (LISTING.includes(job.source)) return (job.applyUrl && routeOf(job.applyUrl)) || "other";
    return job.source;
  }
  const setLane = (lane, msg) => HA.store.patch("applyState", (s) => ({ ...s, lanes: { ...(s.lanes || {}), [lane]: msg } }), {});
  const laneName = (l) => (l === "email" ? "Gmail" : PNAME[l] || l);
  /* one lane: returns why it stopped ("done" | "cap" | "stopped") */
  async function runLane(lane, ids) {
    const capped = new Set();
    for (const id of ids) {
      let st = await HA.store.get("applyState", null);
      if (!st?.running) return "stopped";
      if (id in (st.results || {})) continue;
      const [jobs, prefs] = [await HA.store.get("jobs", {}), await HA.applySettings()], job = jobs[id];
      if (!job) { await HA.store.patch("applyState", (s) => ({ ...s, idx: (s.idx || 0) + 1, results: { ...s.results, [id]: "failed" } }), {}); continue; }
      /* caps are shared by all lanes: look at what was sent today + what is being sent right now */
      if (capped.has(job.source) && job.source === "linkedin") { await HA.store.patch("applyState", (x) => ({ ...x, idx: (x.idx || 0) + 1, results: { ...x.results, [id]: "cap" } }), {}); continue; }      // LinkedIn said «daily Easy Apply limit»: its other jobs wait for tomorrow
      let counted = false; const capKey = lane === "email" ? "gmail" : LISTING.includes(job.source) && lane !== "other" ? lane : (job.source || lane);   // an ad that leads to Bayt counts against Bayt
      if (!st.dryRun) {
        for (;;) {
          const gate = await claimSlot(async () => {
            const inf = inflight, apps = await HA.store.get("apps", {});                // «in flight» is read BEFORE the sent list, so one running job is never missed
            if (HA.plan.usedToday(apps, capKey) + (laneInf[capKey] || 0) >= HA.plan.capOf(prefs, capKey)) return { cap: true };
            if (prefs.hourlyCap > 0) {
              const rec = sentTimes(apps).filter((t) => t >= Date.now() - 3600e3);
              if (rec.length + inf >= prefs.hourlyCap) return { until: rec.length ? rec[Math.max(0, rec.length - prefs.hourlyCap)] + 3600e3 : Date.now() + 60e3 };
            }
            inflight++; laneInf[capKey] = (laneInf[capKey] || 0) + 1; return { ok: true };
          });
          if (gate.cap) { capped.add(capKey); await HA.store.patch("applyState", (x) => ({ ...x, idx: (x.idx || 0) + 1, results: { ...x.results, [id]: "cap" }, capped: [...new Set([...(x.capped || []), capKey])] }), {}); break; }
          if (gate.ok) { counted = true; break; }
          if (!gate.until) break;
          const mins = Math.max(1, Math.ceil((gate.until - Date.now()) / 60e3));
          await setLane(lane, `وصلنا حد الساعة (${prefs.hourlyCap}) — نكمل بعد ${mins} دقيقة تقريباً`);
          await HA.sleep(5000);
          if (!(await HA.store.get("applyState"))?.running) return "stopped";
        }
      }
      if (!st.dryRun && !counted) continue;                                       // this site reached ITS daily limit: the rest of its jobs wait for tomorrow, the other sites go on
      let res;
      try {
        await setLane(lane, `${laneName(lane)}: نقدّم ${String(job.title || "").slice(0, 36)}`);
        st = await HA.store.get("applyState", null);
        const t0 = Date.now(), wd = setTimeout(async () => {
          HA.devlog.apply("error", `[WATCHDOG] this application has run for 10 min with no result — stopping it and moving on`, { url: job.url, job: job.title });
          await HA.store.patch("applyTasks", (m) => { for (const [k, v] of Object.entries(m || {})) if (v.id === job.id) delete m[k]; return m; }, {});
        }, 10 * 60e3);
        try { res = await applyOne(job, st); } finally { clearTimeout(wd); }
        res.ms = Date.now() - t0;
      } catch (e) { res = { status: "failed", reason: String(e.message || e).slice(0, 120), trace: [] }; }
      if (res?.reason === "daily_limit") { capped.add(job.source); await HA.store.patch("applyState", (x) => ({ ...x, capped: [...new Set([...(x.capped || []), job.source])] }), {}); }
      try { if (!st?.devRun) /* a diagnostics run writes nothing to «طلباتي» */ await recordApply(job, res, st?.dryRun, capKey); } finally { if (counted) { inflight = Math.max(0, inflight - 1); laneInf[capKey] = Math.max(0, (laneInf[capKey] || 0) - 1); } }
      const cur = await HA.store.get("applyState");
      if (!cur?.running) return "stopped";
      const blocked = res.reason === "login" || res.reason === "captcha" ? [...new Set([...(cur.blocked || []), job.source])] : cur.blocked || [];
      await HA.store.patch("applyState", (s) => ({ ...s, idx: (s.idx || 0) + 1, results: { ...s.results, [id]: res.status === "needs_user" ? "needs_user:" + (res.reason || "") : res.status }, ...(s.devRun ? { why: { ...(s.why || {}), [id]: String(res.reason || (res.trace || []).slice(-1)[0] || "").slice(0, 160) } } : {}), blocked: [...new Set([...(s.blocked || []), ...blocked])] }), {});
      /* the gap before the next one in the SAME lane (other lanes keep going meanwhile) */
      const gap = !cur.dryRun && (res.via !== "email" || res.status === "submitted") ? pickGap(prefs, res.via === "email" ? "email" : "site") : 0;
      const more = ids.some((x) => !(x in (cur.results || {})) && x !== id);
      if (gap && more) {
        HA.devlog.apply("info", `pause ${Math.round(gap)} s before the next ${laneName(lane)} application (safe minimum ${res.via === "email" ? 10 : 20} s)`);
        for (let t = 0; t < gap; t += 2) { if (!(await HA.store.get("applyState"))?.running) return "stopped"; if (t % 6 === 0) await setLane(lane, `${laneName(lane)}: فاصل أمان — التالي بعد ${Math.max(1, Math.round(gap - t))} ث`); await HA.sleep(2000); }
      }
    }
    await setLane(lane, `${laneName(lane)}: ${capped.size ? "وصلنا حدّه اليومي" : "خلّصنا"}`);
    return capped.size ? "cap" : "done";
  }
  async function applyLoop() {
    if (applying) return; applying = true;
    const ka = setInterval(() => ext.runtime.getPlatformInfo?.().catch(() => {}), 20000);
    try {
      const st0 = await HA.store.get("applyState", null);
      if (!st0?.running) return;
      const jobs = await HA.store.get("jobs", {}), lanes = {};
      for (const id of st0.queue) { if (id in (st0.results || {})) continue; const job = jobs[id]; if (!job) continue; (lanes[await laneOf(job)] ||= []).push(id); }
      /* «طابور» (default): one channel after the other in the person's order (e.g. e-mail → LinkedIn → Jadarat → …); «دفعة وحدة»: all lanes at the same time */
      const a = await autoCfg(), order = HA.plan.ORDER_ON(a), rank = (l) => { const k = l === "email" ? "email" : ["linkedin", "jadarat", "bayt"].includes(l) ? l : "others"; const i = order.indexOf(k); return i < 0 ? 99 : i; };
      for (const l of Object.keys(lanes)) if (rank(l) >= 99) delete lanes[l];        // a channel the person un-ticked in «ترتيب التقديم» does not run
      HA.devlog.auto("scan", `lanes chosen (${(a.flow || "queue") === "queue" ? "one after the other" : "all at once"})`, { sees: Object.fromEntries(Object.entries(lanes).sort((x, y) => rank(x[0]) - rank(y[0])).map(([l, ids]) => [laneName(l), ids.length])) });
      /* sign-in check for EVERY chosen site right at the start (all at once, not waiting for each lane): a site the person is signed out of gets its sign-in page opened now, so they sign in while the first lanes run */
      if (!st0.isolated) for (const pl of Object.keys(lanes).filter((l) => LOGIN_URL[l])) preLogin(pl, jobs[lanes[pl][0]]).catch(() => {});
      let why;
      SLOTS = (a.flow || "queue") === "queue" ? [] : Object.keys(lanes).sort((x, y) => rank(x) - rank(y));
      if ((a.flow || "queue") === "queue") { why = []; for (const [lane, ids] of Object.entries(lanes).sort((x, y) => rank(x[0]) - rank(y[0]))) { const w = await runLane(lane, ids); why.push(w); if (w === "stopped") break; } }
      else why = await Promise.all(Object.entries(lanes).map(([lane, ids]) => runLane(lane, ids)));
      const cur = await HA.store.get("applyState", null);
      if (cur?.running && cur.devRun) {
        await devRetry(cur);
        const fin = await HA.store.get("applyState", null), q = fin?.queue || [], okN = q.filter((id) => fin.results?.[id] === "dry_run" || fin.retry?.[id]?.status === "dry_run").length;
        if (fin?.running) { await setApply({ running: false, waits: {}, waiting: null, lanes: {}, msg: `اختبار التشخيص: ${okN} من ${q.length} وصلت لآخر خطوة` }); note("ha-run-done", "انتهى اختبار التشخيص", `${okN} من ${q.length} وصلت لآخر خطوة — التفاصيل في صفحة التشخيص`, false, { type: "done" }); }
        return;
      }
      if (cur?.running) {
        const ok = Object.values(cur.results || {}).filter((r) => r === "submitted" || r === "already").length;
        { const r = Object.values(cur.results || {}), bad = r.filter((x) => x === "failed").length, wait = r.filter((x) => x === "needs_user" || x === "dry_run").length;
          note("ha-run-done", "انتهى التشغيل", `${ok} طلب مُرسل • ${wait} ينتظرك • ${bad} ما نجح`, false, { type: "done", target: "apps" }); }
        await setApply({ running: false, waits: {}, waiting: null, msg: why.includes("cap") ? `وصلنا الحد اليومي لـ ${(cur.capped || []).map((k) => (k === "gmail" ? "Gmail" : PNAME[k] || k)).join("، ") || "موقع"} — ${ok} طلب مرسل. الباقي يكمل بكرة.` : `انتهينا — ${ok} طلب مرسل` });
      }
    } finally { clearInterval(ka); applying = false; SLOTS = []; await ext.alarms.clear("ha-watch").catch(() => {});
      const q = await getQ(); if (q.length) await note("ha-review", "رسائل تنتظر مراجعتك", `${q.length} رسالة تقديم جاهزة — راجعها وأرسلها من النافذة المنبثقة.`, false); const sst = await HA.store.get("searchState", null); if (sst?.running) ext.alarms.create("ha-watch", { periodInMinutes: 1 });
    }
  }


  /* ---------- sign-in is the person's job: pause, open the login page, continue by itself once they are in ---------- */
  const LOGIN_URL = { linkedin: "https://www.linkedin.com/login", bayt: "https://www.bayt.com/en/login/", jadarat: "https://jadarat.sa/UserTypeSelection#ha-seeker", gulftalent: null, naukrigulf: "https://www.naukrigulf.com/jobseeker/login", indeed: "https://secure.indeed.com/auth" };
  const loginOk = {};
  const PROBE_URL = { linkedin: "https://www.linkedin.com/feed/", bayt: "https://www.bayt.com/en/saudi-arabia/jobs/", jadarat: "https://jadarat.sa/Jadarat/ExploreJobs", gulftalent: "https://www.gulftalent.com/saudi-arabia/jobs", naukrigulf: "https://www.naukrigulf.com/jobs-in-saudi-arabia", indeed: "https://sa.indeed.com/" };
  const HOST_RE = { linkedin: /(^|\.)linkedin\.com$/, bayt: /(^|\.)bayt\.com$/, jadarat: /(^|\.)jadarat\.sa$/, gulftalent: /(^|\.)gulftalent\.com$/, naukrigulf: /(^|\.)naukrigulf\.com$/, indeed: /(^|\.)indeed\.com$/ };
  const HOST_PATTERNS = { linkedin: ["https://www.linkedin.com/*"], bayt: ["https://*.bayt.com/*"], jadarat: ["https://jadarat.sa/*", "https://*.jadarat.sa/*"], gulftalent: ["https://*.gulftalent.com/*"], naukrigulf: ["https://*.naukrigulf.com/*"], indeed: ["https://*.indeed.com/*"] };
  async function probeTab(tid, tries = 8) {
    let r = null;
    for (let i = 0; i < tries; i++) {
      try { r = await ext.tabs.sendMessage(tid, { type: "ha:probe" }); } catch { r = null; }
      if (r?.ready) return r;
      await HA.sleep(1500);
    }
    return r;
  }
  /* 1) read the page silently with the browser's cookies  2) look at a tab of that site that is ALREADY open (nothing navigates)  3) only when `allowTab` (we are about to apply there anyway): open one */
  async function probeSilent(url, pl) {
    const c = new AbortController(), t = setTimeout(() => c.abort(), 15000);
    try {
      const res = await fetch(url, { credentials: "include", redirect: "follow", cache: "no-store", signal: c.signal, headers: { accept: "text/html,application/xhtml+xml" } });
      const html = (await res.text()).slice(0, 700000), r = HA.signin.fromHtml(pl, html, res.url, res.status);
      return { ...r, url: res.url, silent: true };
    } catch { return { ready: false, silent: true, url: "" }; } finally { clearTimeout(t); }
  }
  async function probeOpenTab(pl) {
    const pats = HOST_PATTERNS[pl]; if (!pats) return null;
    for (const tab of await ext.tabs.query({ url: pats }).catch(() => [])) {
      let h = ""; try { h = new URL(tab.url).hostname; } catch { continue; }
      if (!HOST_RE[pl]?.test(h) || tab.status !== "complete") continue;
      try { const r = await ext.tabs.sendMessage(tab.id, { type: "ha:probe" }); if (r?.ready) return { ...r, url: tab.url, silent: true }; } catch { /* no content script there */ }
      if (HA.signin.urlSaysIn(pl, tab.url)) return { ready: true, loggedIn: true, url: tab.url, silent: true };         // the tab is on a members-only page
    }
    return null;
  }
  const probe = async (url, pl, { allowTab = true } = {}) => {
    if (pl) {
      const s = await probeSilent(url, pl); if (s.ready && !s.wall && (s.loggedIn || !allowTab)) return s;      // a bot-check page answered the background read: it says nothing about the sign-in — look at a real tab (the browser passes the check there)
      const o = await probeOpenTab(pl); if (o) return o;
      if (!allowTab) return { ready: false, silent: true, url: s.url || "" };
      /* «signed out» from the raw page text is only a first guess (the member's header is often drawn later by the page's own scripts):
         like a person, look at the drawn page in a background tab before believing it */
      if (s.ready && !s.wall) HA.devlog?.auto("info", `login check: ${PNAME[pl] || pl} looks signed out in the page text — looking at the drawn page to be sure`);
    }
    return withTab(url, async (tid) => { const r = await probeTab(tid, pl === "jadarat" ? 16 : 8); /* Jadarat draws its page slowly (often past 12 s) */ const t = await ext.tabs.get(tid).catch(() => null); return { ...(r || {}), url: t?.url || "" }; }, "", null, true);
  };
  const setAccount = (pl, patch) => HA.store.patch("accounts", (a) => ({ ...a, [pl]: { ...(a[pl] || {}), ...patch, at: Date.now() } }), {});
  /* signed in? true / false / null (couldn't tell). Read-only: opens a background tab and looks at the page. */
  /* `open`: the person pressed «تحقق» — when the page text can't tell (Jadarat is drawn by JavaScript), look at it in a background tab instead of giving up silently */
  const CHECKING = {};                                                          // one check per site at a time: a second press waits for the running one
  async function checkAccount(pl, open = false) {
    let r;
    if (!PROBE_URL[pl]) { await setAccount(pl, { loggedIn: true, why: "لا يحتاج حساب" }); return; }
    try { r = await probe(PROBE_URL[pl], pl, { allowTab: !!open }); } catch (e) { await setAccount(pl, { loggedIn: null, why: String(e.message || e).slice(0, 80) }); return; }
    let host = ""; try { host = new URL(r.url).hostname; } catch { /* empty */ }
    let loggedIn = r.ready ? !!r.loggedIn : null, why = "";
    if (/^chrome-error:|^about:neterror/.test(r.url || "")) { loggedIn = null; why = "تعذّر فتح الموقع (تحقق من الاتصال)"; }
    else if (host && !HOST_RE[pl].test(host)) { loggedIn = false; why = "حوّلنا الموقع لصفحة دخول"; }
    else if (r.wall) { loggedIn = null; why = "الموقع طلب اختبار تحقق بشري — أكمله بنفسك ثم أعد الفحص"; }
    else if (r.ready === undefined) why = "الصفحة ما استجابت";
    else if (!r.ready) why = open ? "فتحنا الصفحة وما قدرنا نحدد — اضغط «سجّل دخول» وكمّل الدخول بنفسك، وبنكتشفه تلقائياً" : pl === "jadarat" ? "جدارات ما تنفحص بالخلفية — اضغط «تحقق» أو «سجّل دخول»" : "ما قدرنا نتأكد بدون فتح صفحات — اضغط «تحقق» أو «سجّل دخول»";
    await setAccount(pl, { loggedIn, why });
    if (loggedIn) loginOk[pl] = Date.now(); else delete loginOk[pl];
  }
  /* a run starts (before its search): each site it will apply on (chosen in «أهدافي» / «حساباتي والتقديم») gets the start-of-run sign-in check below,
     so a site the person is signed OUT of opens its sign-in page right away and the search goes on meanwhile — not after a long search */
  async function loginFirst() {
    const pf = await HA.applySettings(), out = [];
    for (const pl of SITE_PLATFORMS) if (pf.enabled[pl] === true && LOGIN_URL[pl] && (await preLogin(pl).catch(() => false))) out.push(PNAME[pl] || pl);
    return out;
  }
  /* the sign-in itself is the person's: open the login page and notice by ourselves once they're in */
  async function startLoginWatch(pl) {
    workDown(); await HA.popups.enqueue({ kind: "login", key: "login:" + pl, url: LOGIN_URL[pl] || PROBE_URL[pl], w: 900, h: 860, data: { platform: pl } });
    return { queued: true };
  }
  HA.popups.handlers.login = {
    onShown: (c) => HA.store.set("loginWatch", { platform: c.data.platform, tabId: c.tabId, until: Date.now() + 15 * 60e3 }),
    onClosed: async (c) => { const w = await HA.store.get("loginWatch", null); if (w?.tabId === c.tabId) await HA.store.remove("loginWatch"); },
    /* another window waits behind this sign-in window: look at its page (like a person would) — signed in already → it can close */
    isDone: async (c) => {
      const pl = c.data?.platform, r = await probeTab(c.tabId, 2); if (!(r?.ready && r.loggedIn)) return false;
      await setAccount(pl, { loggedIn: true, why: "" }); loginOk[pl] = Date.now();
      HA.devlog?.auto("info", `signed in on ${PNAME[pl] || pl} (seen on its open sign-in window) → closed it, the next window opens`);
      return true;
    },
  };
  HA.popups.handlers.page = {}; HA.popups.handlers.review = {};
  ext.tabs.onUpdated.addListener(async (tabId, info) => {
    if (info.status !== "complete" && !info.url) return;                        // a sign-in that only changes the address (single-page sites) counts too
    const w = await HA.store.get("loginWatch", null);
    if (!w) return;
    if (w.tabId !== tabId) {                                                     // Nafath can bring the person back in another tab: any tab of that site counts
      const t = await ext.tabs.get(tabId).catch(() => null); let h = ""; try { h = new URL(t?.url || "").hostname; } catch { /* not a page */ }
      if (!HOST_RE[w.platform]?.test(h)) return;
    }
    if (Date.now() > w.until) { await HA.store.remove("loginWatch"); return; }
    await HA.sleep(2500);
    let r = await probeTab(tabId, w.platform === "jadarat" ? 10 : 4);           // Jadarat settles slowly: give it time before deciding
    if (!r?.ready) { const t = await ext.tabs.get(tabId).catch(() => null); if (t && HA.signin.urlSaysIn(w.platform, t.url)) r = { ready: true, loggedIn: true }; }
    if (r?.ready && r.loggedIn && (await HA.store.get("loginWatch", null))?.platform === w.platform) {
      await setAccount(w.platform, { loggedIn: true, why: "" }); loginOk[w.platform] = Date.now(); await HA.store.remove("loginWatch");
      HA.devlog?.auto("info", `signed in on ${PNAME[w.platform] || w.platform} → its sign-in window closed`);
      await HA.popups.closeByKey("login:" + w.platform);                        // signed in: close the sign-in window, so the next one (another site) can open
      note("ha-login-" + w.platform, `✓ سجّلت دخولك في ${PNAME[w.platform] || w.platform}`, "قفلنا صفحة الدخول ونكمل التقديم.");
    }
  });
  /* platforms waiting for the person to sign in (several lanes can wait at once); `waiting` keeps the first one for the older display */
  const setWait = (pl, w, msg) => HA.store.patch("applyState", (x) => {
    const waits = { ...(x.waits || {}) }; if (w) waits[pl] = w; else delete waits[pl];
    const first = Object.entries(waits)[0];
    return { ...x, waits, waiting: first ? { platform: first[0], ...first[1] } : null, ...(w && msg ? { lanes: { ...(x.lanes || {}), [pl]: msg } } : {}) };
  }, {});
  async function preLogin(pl, job) {
    if (loginOk[pl] && Date.now() - loginOk[pl] < 15 * 60e3) return;
    let r = null; try { r = await probe(PROBE_URL[pl] || job?.url, pl); } catch { return; }
    if (!r?.ready || r.wall) return;      // only a bot check answered: the lane's own check decides later                                                     // could not tell: the lane's own check decides later
    if (r.loggedIn) { loginOk[pl] = Date.now(); await setAccount(pl, { loggedIn: true, why: "" }); return; }
    await setAccount(pl, { loggedIn: false, why: "" });
    HA.devlog?.auto("warn", `login check at the start: ${PNAME[pl] || pl} — signed OUT → its sign-in page opened now`);
    workDown(); await HA.popups.enqueue({ kind: "login", key: "login:" + pl, url: LOGIN_URL[pl], w: 900, h: 860, data: { platform: pl } });
    note("ha-login-" + pl, `سجّل دخولك في ${PNAME[pl]}`, `فتحنا لك صفحة الدخول في ${PNAME[pl]} من البداية — سجّل دخولك بنفسك وكمّل، والتقديم شغّال في المواقع الثانية.`);
    return true;
  }
  async function ensureLogin(job) {
    const pl = job.source;
    if (loginOk[pl] && Date.now() - loginOk[pl] < 15 * 60e3) return true;
    let opened = null;
    const w0 = Date.now();                                   /* by the clock: a round (pause + a check that may open the site) takes far longer than 14 s */
    for (let waited = 0; Date.now() - w0 <= 600e3; waited = Math.round((Date.now() - w0) / 1000)) {
      const cur = await HA.store.get("applyState", null);
      if (!cur?.running) { if (opened) HA.popups.closeByKey("login:" + pl); return false; }
      if ((cur.force || []).includes(pl)) { loginOk[pl] = Date.now(); if (opened) HA.popups.closeByKey("login:" + pl); await setWait(pl, null); return true; }
      if ((cur.skip || []).includes(pl)) { if (opened) HA.popups.closeByKey("login:" + pl); await setWait(pl, null); return false; }
      /* LinkedIn: a job page is public and its code always mentions «sign-in» / «authwall», even for a member — only a members-only page (/feed) tells */
      let r = null; try { r = await probe(pl === "linkedin" ? PROBE_URL.linkedin : job.url, pl); } catch { /* retry */ }
      if (r?.ready && r.loggedIn) { loginOk[pl] = Date.now(); await setAccount(pl, { loggedIn: true, why: "" }); if (opened) HA.popups.closeByKey("login:" + pl); await setWait(pl, null); return true; }
      if (!opened && (r?.ready || waited >= 14)) {
        await setAccount(pl, { loggedIn: r?.ready && !r.wall ? false : null, why: r?.ready && !r.wall ? "" : r?.wall ? "الموقع طلب اختبار تحقق بشري — أكمله بنفسك" : "ما قدرنا نتأكد" });
        { let host = ""; try { host = new URL(r?.url || "").hostname; } catch { /* */ } HA.devlog?.auto("warn", `login check: ${PNAME[pl] || pl} — ${r?.ready && !r.wall ? "the page says signed OUT" : "could not tell from the page"}${r?.wall ? " (a human check)" : ""}${host ? " at " + host : ""}${r?.silent ? " (background read)" : " (tab)"} → opened the sign-in window, the run waits up to 10 min`); }      // why the run stopped for a sign-in
        workDown(); await HA.popups.enqueue({ kind: "login", key: "login:" + pl, url: LOGIN_URL[pl] || job.url, w: 900, h: 860, data: { platform: pl } }); opened = true;
        await setWait(pl, { since: Date.now() }, `بانتظار تسجيل دخولك في ${PNAME[pl]}`);
        note("ha-login-" + pl, `سجّل دخولك في ${PNAME[pl]}`, `التقديم واقف عند ${PNAME[pl]} لين تسجّل دخولك بنفسك (أو تنشئ حساب جديد وتكتب بياناتك) — ينفتح لك الموقع في نافذة، وبعدها يكمّل لحاله.`, true);
      }
      await HA.sleep(10000);
    }
    await setWait(pl, null); await HA.store.patch("applyState", (x) => ({ ...x, skip: [...new Set([...(x.skip || []), pl])] }), {});
    if (opened) HA.popups.closeByKey("login:" + pl);
    return false;
  }
  async function readiness() {
    const goals = await getGoals(), jobs = Object.values(await HA.store.get("jobs", {})), out = [];
    for (const pl of (goals.platforms || []).filter((x) => SITE_PLATFORMS.includes(x))) {
      const sample = jobs.filter((j) => j.source === pl).sort((a, b) => b.score - a.score)[0];
      if (!sample) { out.push({ platform: pl, note: "ما فيه وظيفة محفوظة من هذه المنصة لفحصها — شغّل البحث أولاً." }); continue; }
      try { const r = await probe(sample.url, pl, { allowTab: false }); if (r.ready) await setAccount(pl, { loggedIn: !!r.loggedIn, why: "" }); out.push({ platform: pl, loggedIn: r.ready ? !!r.loggedIn : null, canApply: !!r.canApply, loginUrl: LOGIN_URL[pl] || sample.url,
        note: r.ready ? "" : r.wall ? "الموقع طلب اختبار تحقق بشري — أكمله بنفسك ثم أعد الفحص." : pl === "jadarat" ? "جدارات صفحاتها تنرسم بالجافاسكربت وما تنفحص بصمت — بنتأكد من دخولك وقت التقديم." : "ما قدرنا نتأكد بدون فتح صفحات — بنتأكد وقت التقديم." }); }
      catch (e) { out.push({ platform: pl, error: String(e.message || e).slice(0, 100) }); }
    }
    return { platforms: out, gmail: await HA.gmail.status().catch(() => ({ connected: false })) };
  }

  /* announcement sites (Awamir / ejob3) don't take applications: use the ad's e-mail, or send the application through the official link when that link is a job page on a site we can drive */
  const SITE_OF_HOST = [["linkedin", /(^|\.)linkedin\.com$/, /\/jobs\/view\//], ["bayt", /(^|\.)bayt\.com$/, /-\d{5,}\/?$/], ["gulftalent", /(^|\.)gulftalent\.com$/, /\/jobs\/[a-z0-9-]+-\d{4,}/i], ["naukrigulf", /(^|\.)naukrigulf\.com$/, /-jid-\d+/], ["indeed", /(^|\.)indeed\.com$/, /viewjob|[?&]jk=/]];
  const routeOf = (u) => { try { const x = new URL(u); const hit = SITE_OF_HOST.find(([, h, p]) => h.test(x.hostname) && p.test(x.pathname + x.search)); return hit ? hit[0] : null; } catch { return null; } };
  const LISTING = HA.PLATFORMS.filter((p) => p.kind === "listing").map((p) => p.id);


  /* ---------- «روابط الشركات»: an «Apply» link that leaves the job site (company career page / Greenhouse / Lever / Workable …) is tried by the SCRIPT first;
     the smart agent (API) is the fallback for what it can't do. Needs the optional «all sites» permission (asked once, from a click in the app). ---------- */
  const EXT_FILES = ["lib/util.js", "lib/devlog.js", "lib/guard.js", "lib/places.js", "lib/tracks.js", "lib/sites.js", "lib/autofill.js", "lib/apply.js"];
  const EXT_TABS = new Set();
  async function injectExt(tabId) {
    try {
      const has = await ext.scripting.executeScript({ target: { tabId }, func: () => !!globalThis.__haApplyBoot });
      if (has?.[0]?.result) return true;
      await ext.scripting.executeScript({ target: { tabId }, files: EXT_FILES }); return true;
    } catch { return false; }
  }
  ext.tabs.onUpdated.addListener((tabId, ch) => { if (ch.status === "complete" && EXT_TABS.has(tabId)) injectExt(tabId); });
  ext.tabs.onRemoved.addListener((tabId) => EXT_TABS.delete(tabId));
  const extAllowed = async () => { try { return await ext.permissions.contains({ origins: ["*://*/*"] }); } catch { return false; } };
  const stillOn = async (st) => (st.isolated ? !!(await HA.store.get("devTest", null))?.running : !!(await HA.store.get("applyState"))?.running);
  /* Dry-Run paused on the final button: draw the fx highlight on it, pulse the toolbar icon, notify, and bring the (kept-open) tab to the front */
  async function pauseCue(tabId, job, res) {
    try { await ext.scripting.executeScript({ target: { tabId }, files: ["content/fx.js"] }); } catch { /* */ }
    try {
      await ext.scripting.executeScript({ target: { tabId }, args: [(res.status === "dry_run" ? "⏸ Dry-Run — " : "✋ اضغطه بنفسك — ") + String(res.finalLabel || "Submit").slice(0, 40)], func: (label) => {
        const find = (r) => { const e = r.querySelector("[data-ha-final]"); if (e) return e; for (const x of r.querySelectorAll("*")) if (x.shadowRoot) { const y = find(x.shadowRoot); if (y) return y; } return null; };
        const el = find(document), fx = globalThis.HA?.fx; if (!el || !fx) return false;
        fx.cfg({ highlight: true, frame: true }); fx.frame(true); el.scrollIntoView({ block: "center" }); fx.highlight(el, label, 10 * 60e3); return true;
      } });
    } catch { /* */ }
    HA.pulse?.burst(6000);
    HA.notify?.("ha-dry-pause", res.status === "dry_run" ? "وقفنا قبل الإرسال النهائي" : "LinkedIn: اضغط «إرسال» بنفسك", `${String(job.title || "").slice(0, 60)} — زر «${String(res.finalLabel || "الإرسال").slice(0, 30)}» مظلل وما انضغط. اضغطه بنفسك إذا الطلب صحيح.`, true, { tabId });
    try { const t = await ext.tabs.update(tabId, { active: true }); if (t?.windowId != null) await ext.windows?.update?.(t.windowId, { focused: true }); } catch { /* */ }
  }
  async function externalLane(job, url, st) {
    const t0 = { status: "needs_user", reason: "external", url, trace: [] };
    if ((await HA.applySettings()).external === false) return { ...t0, trace: ["التقديم على روابط الشركات بالسكربت متوقف من الإعدادات — افتح الرابط وقدّم بنفسك (أو يجرّبه الوكيل الذكي)"] };
    if (!/^https?:\/\//i.test(url || "")) return t0;
    if (!(await extAllowed())) return { ...t0, reason: "ext_perm", trace: ["ما عندنا إذن «كل المواقع» لفتح مواقع الشركات بالسكربت — فعّله من الإعدادات ← التقديم (زر «اسمح بمواقع الشركات»)"] };
    const bt = `نقدّم عبر موقع الشركة: ${String(job.title || "").slice(0, 45)}${job.company ? " — " + String(job.company).slice(0, 35) : ""}`;
    const opened = await openTab(url, "apply", bt, await slotOf(job)), t = opened.tab, taskId = HA.uid();
    EXT_TABS.add(t.id);
    await HA.store.patch("applyTasks", (m) => { m[taskId] = { taskId, id: job.id, tabId: t.id, job: { id: job.id, url, title: job.title, company: job.company, source: "external" }, dryRun: !!st.dryRun, hops: 0, startedAt: Date.now(), ext: true }; return m; }, {});
    await waitComplete(t.id).catch(() => {}); await injectExt(t.id); await banner(t.id, bt); ext.tabs.sendMessage(t.id, { type: "apply:kick" }).catch(() => {});
    let result = null;
    for (let i = 0; i < 200; i++) {
      await HA.sleep(1000);
      const task = (await HA.store.get("applyTasks", {}))[taskId];
      if (!task) { result = { status: "failed", reason: "أُلغيت المهمة", trace: [] }; break; }
      if (task.result) { result = task.result; break; }
      if (!(await stillOn(st))) { result = { status: "failed", reason: "أوقفها المستخدم", trace: [] }; break; }
    }
    await HA.store.patch("applyTasks", (m) => { delete m[taskId]; return m; }, {});
    EXT_TABS.delete(t.id);
    if (result?.keepOpen && !st.devRun) { BANNER.delete(t.id); if (result.paused) await pauseCue(t.id, job, result); } else { if (st.devRun) await devShot(job.id, t.id); await closeTab(opened); }
    if (!result) return { ...t0, trace: ["ما رد الموقع خلال المهلة — افتح الرابط وكمّل بنفسك"] };
    const tr = [`🌐 موقع الشركة (${(() => { try { return new URL(url).hostname; } catch { return ""; } })()})`, ...(result.trace || [])];
    return { ...result, url: result.url || url, trace: tr, site: "external" };
  }

  /* wrapper: records WHERE the application really went (the routed site, or Gmail) for the dashboard */
  async function applyOne(job, st) {
    const ctx = {}, r = await applyOne0(job, st, ctx);
    r.site = r.via === "email" ? "gmail" : ctx.site || job.source;
    if (ctx.tailor) r.tailor = ctx.tailor;
    return r;
  }
  /* LinkedIn «Apply» (not Easy Apply) opens the company's page in a NEW tab through LinkedIn's /externalApply or /safety/go redirect.
     We read the real address from that tab (or from the job tab if it navigated itself), close the stray tab, and continue on the company's site in our own tab. */
  async function captureExternal(jobTabId, before, ms = 24000) {
    const realOf = (u) => { try { const x = new URL(u); const h = x.hostname.replace(/^www\./, ""); if (/(^|\.)linkedin\.com$/.test(h)) { const p = x.searchParams.get("url"); return p && /(externalApply|safety\/go)/.test(x.pathname) ? p : ""; } if (/(^|\.)bayt\.com$/.test(h)) return ""; return /^https?:$/.test(x.protocol) ? x.href : ""; } catch { return ""; } };
    const jw = (await ext.tabs.get(jobTabId).catch(() => null))?.windowId;
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      const all = await ext.tabs.query({}).catch(() => []);
      for (const x of all) {
        const u = x.pendingUrl || x.url || ""; if (!u) continue;
        if (x.id === jobTabId) { const r = realOf(u); if (r) return { url: r, stray: 0 }; continue; }
        if (!before.has(x.id) && (x.openerTabId === jobTabId || (jw && x.windowId === jw))) { const r = realOf(u); if (r) return { url: r, stray: x.id }; }      // a new tab in the same work window counts too (sites that open it with «noopener» leave no opener)
      }
      await HA.sleep(600);
    }
    return null;
  }
  async function applyOne0(job, st, ctx) {
    if (LISTING.includes(job.source)) {
      const gm = await HA.gmail.status().catch(() => ({ connected: false })), prefs = await HA.applySettings();
      const emailOk = job.emails?.length && gm.connected && prefs.enabled.gmail && prefs.preferEmail;
      if (!emailOk) {
        const via = job.applyUrl ? routeOf(job.applyUrl) : null;
        if (!job.applyUrl) return { status: "needs_user", reason: "external", url: job.url, trace: ["ما لقينا رابط تقديم رسمي في الإعلان — افتح الإعلان وقدّم من الجهة نفسها"] };
        const off = await offSite(job.applyUrl);
        if (off) return { status: "needs_user", reason: "disabled", url: job.applyUrl, trace: [`رابط التقديم في ${PNAME[off]} وهو متوقف من «حساباتي والتقديم» — ما فتحناه`] };
        if (!via) { const x = await externalLane(job, job.applyUrl, st); ctx.site = "external"; return x.status === "needs_user" && x.reason === "external" && !(x.trace || []).length ? { ...x, trace: ["التقديم عبر رابط الجهة الرسمي (غالباً يحتاج حسابك/نفاذ) — افتحه وكمّل بنفسك"] } : x; }
        if (prefs.enabled[via] === false) return { status: "needs_user", reason: "disabled", url: job.applyUrl, trace: [`رابط التقديم في ${PNAME[via]} وهو معطّل من اللوحة اليمنى`] };
        job = { ...job, url: job.applyUrl, source: via }; ctx.site = via;
      }
    }
    if ((st.blocked || []).includes(job.source)) return { status: "needs_user", reason: "login", trace: ["تخطّينا: سبق وطلب الموقع تسجيل دخول"] };
    const gm = await HA.gmail.status().catch(() => ({ connected: false })), prefs = await HA.applySettings();
    const emailOk = job.emails?.length && gm.connected && prefs.enabled.gmail && prefs.preferEmail;
    if (!emailOk && prefs.enabled[job.source] === false) return { status: "needs_user", reason: "disabled", trace: [`التقديم في ${PNAME[job.source]} معطّل من اللوحة اليمنى`] };
    if (emailOk) {
      if (st.tailor && !st.dryRun) ctx.tailor = await HA.cvtailor.forJob(job); else await HA.cvtailor.drop(job.id);
      const d = await draft(job.id, { ai: false });                    // bulk applications: the saved template, instantly — no AI call per job
      const bad = HA.mail.unresolved(`${d.subject}\n${d.body}`);
      if (bad.length) return { status: "needs_user", reason: "template", via: "email", trace: ["قالب الرسالة فيه متغيّرات غير معروفة: " + bad.join(" ")] };
      if (st.dryRun) return { status: "dry_run", via: "email", trace: [`مسودة إلى ${d.to}: ${d.subject}`] };
      if (prefs.emailMode !== "direct" || st.assist) { await queueReview(job, d); return { status: "needs_user", reason: "review", via: "email", trace: [`المسودة جاهزة للمراجعة قبل الإرسال إلى ${d.to}`] }; }
      await sendMail({ id: job.id, to: d.to, subject: d.subject, body: d.body, draftDate: d.date });
      return { status: "submitted", via: "email", trace: [`أُرسل إيميل إلى ${d.to}`] };
    }
    /* «مع تدخل وتعديل»: a site application is not sent by a script — the smart agent prepares it and stops before «Send» (or the person opens it himself) */
    /* «تحكم كامل بالمتصفح»: no script for site jobs — the agent opens the job in a visible tab and applies from the first step */
    if (st.agentFirst && !st.tabId && !st.dryRun) return { status: "needs_user", reason: "agent", url: job.url, trace: ["تحكم كامل بالمتصفح: الوكيل الذكي يفتح الوظيفة ويقدّم بنفسه"] };
    if (st.assist && !st.tabId && !st.dryRun) return { status: "needs_user", reason: "confirm", url: job.url, trace: ["مع تدخلك: نجهّز الطلب ونوقف قبل الإرسال — تراجعه وتضغط «إرسال» أنت"] };
    if (!st.tabId && !st.isolated && !(await ensureLogin(job))) return { status: "needs_user", reason: "login", trace: [`ما فيه جلسة دخول في ${PNAME[job.source]} — سجّل دخولك بنفسك ثم أعد المحاولة`] };
    if (st.tailor) ctx.tailor = await HA.cvtailor.forJob(job); else await HA.cvtailor.drop(job.id);      // «كيّف سيرتي»: a copy of the CV chosen for THIS job, from what the CV already says
    const tab = st.tabId ? await ext.tabs.get(st.tabId).catch(() => null) : null;
    const ap0 = await HA.store.get("applyState", {}), nth = Object.keys(ap0?.results || {}).length + 1, tot = (ap0?.queue || []).length;
    const bt = `🔎 جاري فحص الوظيفة والتقديم عليها: ${String(job.title || "").slice(0, 50)}${job.company ? " — " + String(job.company).slice(0, 40) : ""} (${PNAME[job.source] || job.source}) • ${nth} من ${tot}`;
    const before = new Set((await ext.tabs.query({}).catch(() => [])).map((x) => x.id));
    const opened = tab ? null : await openTab(job.url, "apply", bt, await slotOf(job));
    const t = tab || opened.tab;
    const taskId = HA.uid();
    await HA.store.patch("applyTasks", (m) => { m[taskId] = { taskId, id: job.id, tabId: t.id, job: { id: job.id, url: job.url, title: job.title, company: job.company, source: job.source }, dryRun: !!st.dryRun, hops: 0, startedAt: Date.now() }; return m; }, {});
    if (tab) { BANNER.set(t.id, { text: bt, lines: BANNER.get(t.id)?.lines || [] }); await ext.tabs.update(t.id, { url: job.url }); } else { await waitComplete(t.id).catch(() => {}); await banner(t.id, bt); ext.tabs.sendMessage(t.id, { type: "apply:kick" }).catch(() => {}); }      // a re-used work window has loaded the page BEFORE the task existed: its one poll found nothing — tell it now
    let result = null;
    for (let i = 0; i < 160; i++) {
      await HA.sleep(1000);
      const task = (await HA.store.get("applyTasks", {}))[taskId];
      if (!task) { result = { status: "failed", reason: "أُلغيت المهمة", trace: [] }; break; }
      if (task.result) { result = task.result; break; }
      if (!(await stillOn(st))) { result = { status: "failed", reason: "أوقفها المستخدم", trace: [] }; break; }
    }
    await HA.store.patch("applyTasks", (m) => { delete m[taskId]; return m; }, {});
    let via = "";
    if (result && result.status === "needs_user" && result.reason === "external" && !result.url && ["linkedin", "bayt"].includes(job.source) && !st.tabId) {
      const cap = await captureExternal(t.id, before);
      if (cap?.url) { result = { ...result, url: cap.url }; via = (() => { try { return new URL(cap.url).hostname; } catch { return ""; } })(); if (cap.stray) await ext.tabs.remove(cap.stray).catch(() => {}); }
    }
    const quiet = !!st.devRun;                                                 // a diagnostics run: close the tab at the last step, no pop-to-front, no notice
    if (quiet && opened) await devShot(job.id, t.id);
    if (opened && (quiet || !result?.keepOpen)) await closeTab(opened); else BANNER.delete(t.id);
    if (result?.paused && !quiet) await pauseCue(t.id, job, result);
    if (via) result = { ...result, trace: [...(result.trace || []), `🔗 رابط موقع الشركة من لنكدن: ${via}`] };
    if (result && result.status === "needs_user" && result.reason === "external" && result.url && !st.tabId) { const x = await externalLane(job, result.url, st); return { ...x, trace: [...(result.trace || []), ...(x.trace || [])] }; }
    return result || { status: "failed", reason: "انتهت المهلة بدون رد من الصفحة", trace: [] };
  }

  async function recordApply(job, res, dryRun, capKey) {
    const map = { submitted: "applied", already: "applied", dry_run: "dry_run", needs_user: "needs_user", closed: "failed", failed: "failed" };
    const status = map[res.status] || "failed";
    const patch = { status, via: res.via || "site", site: res.site || job.source, title: job.title, company: job.company, url: job.url, source: job.source, reason: res.reason || "", questions: res.questions || [], answers: res.answers || [], link: res.url || "", check: res.check || null, cvUsed: res.cvUsed || null, trace: (res.trace || []).slice(-30), lastTry: Date.now() };
    { const w = (await HA.store.get("applyState", null))?.warns?.[job.id]; if (w) { patch.warn = w; patch.trace = [w, ...patch.trace].slice(0, 30); } }
    if (capKey) patch.capSite = capKey;                                       // the site the daily cap counts it against
    if (res.tailor) patch.tailored = { at: res.tailor.at, headline: res.tailor.headline || "", gaps: res.tailor.gaps || [], reordered: res.tailor.reordered || 0 };
    if (status === "applied") { patch.appliedAt = Date.now(); patch.cvId = await HA.cvlib.currentId().catch(() => null); }
    if (res.status === "closed") patch.reason = "closed";
    await setApp(job.id, patch, status === "applied" ? (res.status === "already" ? "مقدّم مسبقاً" : "قدّم الإضافة نيابة عنك") : res.reason || "");
    HA.log("apply", { job: job.title.slice(0, 40), src: job.source, status: res.status, reason: res.reason || "" });
    if (status === "applied" && res.status !== "already") note("ha-result-" + job.id, "✔ تم التقديم", `${String(job.title || "").slice(0, 60)}${job.company ? " — " + String(job.company).slice(0, 40) : ""} (${PNAME[job.source] || job.source || ""})`, false, { type: "result" });
    else if (status === "failed") note("ha-result-" + job.id, "✖ ما تم التقديم", `${String(job.title || "").slice(0, 50)} — ${String(res.reason || "سبب غير معروف").slice(0, 90)}`, false, { type: "result" });
    HA.devlog.apply(res.status === "failed" ? "error" : res.status === "needs_user" ? "warn" : "info", `result: ${res.status}${res.reason ? " — " + res.reason : ""}${res.ms ? ` [PERF] ${Math.round(res.ms / 1000)} s on ${res.site || job.source}` : ""}`, { url: job.url, job: job.title, did: { status: res.status, via: res.via || "site", site: res.site || job.source, answers: (res.answers || []).slice(0, 30).map((x) => HA.devlog.pair(x.q, x.a)) } });
    /* the run log says what REALLY happened to each job — never «applied» unless it was */
    try { const au = HA.auto?.note && (await HA.store.get("autoState", null)); if (au?.running) { const t = String(job.title || "").slice(0, 38), w = status === "applied" ? (res.status === "already" ? "مقدّم مسبقاً" : "✔ تم التقديم") : status === "dry_run" ? "تجربة (وقفنا قبل الإرسال)" : status === "needs_user" ? "✋ ما تم — " + (res.reason || "يحتاجك") : "✗ ما تم — " + (res.reason || "فشل"); await HA.auto.note(`${t}: ${w}`); } } catch { /* */ }
  }

  /* ---------- Dev & Live Logs → Quick Test Runner ---------- */
  async function devTest({ url }) {
    url = String(url || "").trim();
    if (!/^https?:\/\//i.test(url)) throw new Error("الصق رابط وظيفة كامل يبدأ بـ https://");
    if ((await HA.store.get("devTest", null))?.running) throw new Error("فيه اختبار شغّال — انتظره أو أوقفه.");
    if ((await HA.store.get("applyState", null))?.running) throw new Error("فيه دفعة تقديم شغّالة — أوقفها أول.");
    if (!(await HA.store.get("profile", null)) || !(await HA.store.get("cvFile", null))) throw new Error("أكمل بياناتك وارفع السيرة أولاً.");
    const off = await offSite(url); if (off) throw new Error(`الموقع (${PNAME[off] || off}) متوقف من «حساباتي والتقديم».`);
    const dryRun = await HA.devlog.dry(), pl = hostPlatform(url), source = pl && !LISTING.includes(pl) ? pl : "external";
    let host = ""; try { host = new URL(url).hostname; } catch { /* */ }
    const job = { id: "devtest:" + HA.hash(url), url, title: "Quick test — " + host, company: "", source };
    const st = { isolated: true, dryRun, results: {}, blocked: [], tailor: false };
    await HA.store.set("devTest", { running: true, url, dryRun, startedAt: Date.now() });
    HA.devlog.auto("info", `quick test started on ${host}${dryRun ? " (Dry-Run)" : " (LIVE — Dry-Run is off)"}`, { url, job: job.title, sees: { route: source } });
    (async () => {
      let res;
      const t0 = Date.now();
      try { res = source === "external" ? await externalLane(job, url, st) : await applyOne(job, st); res.ms = Date.now() - t0; }
      catch (e) { res = { status: "failed", reason: String(e.message || e).slice(0, 160), trace: [] }; }
      HA.devlog.auto(res.status === "failed" ? "error" : res.status === "needs_user" ? "warn" : "info", `quick test finished: ${res.status}${res.reason ? " — " + res.reason : ""}`, { url, job: job.title, did: { status: res.status, trace: (res.trace || []).slice(-25) } });
      await HA.store.set("devTest", { running: false, url, dryRun, startedAt: Date.now(), endedAt: Date.now(), status: res.status, reason: res.reason || "" });
    })();
    return { started: true, dryRun };
  }

  /* ---------- messages ---------- */
  const H = {
    "app:open": async ({ hash }) => { await openApp(hash); return {}; },
    "search:start": async () => { await startSearch(); return {}; },
    "search:stop": async () => { await stopSearch(); return {}; },
    "listing:fetch": async ({ platform }) => listingFetch(platform),
    /* the toolbar popup: everything its compact dashboard shows, in one call */
    "popup:data": async () => {
      const [profile, photo, apps, accounts, onboarded, rq, logos, cvFile, sel] = [await HA.store.get("profile", null), await HA.store.get("photoFile", null), await HA.store.get("apps", {}), await HA.store.get("accounts", {}), await HA.store.get("onboarded", false), await getQ(), await HA.store.get("logos", {}), await HA.store.get("cvFile", null), await HA.store.get("selection", {})];
      const [ap, gm, goals] = [await HA.applySettings(), await HA.gmail.status().catch(() => ({ connected: false })), await getGoals()];
      const ORDER = ["linkedin", "jadarat", "bayt", "gulftalent", "naukrigulf", "indeed", "awamir", "ejob3"];
      const list = [...ORDER.map((id) => { const P = HA.PLATFORMS.find((x) => x.id === id); return { id, ar: P.ar, kind: P.kind }; }), { id: "gmail", ar: "Gmail", kind: "gmail" }].map((a) => ({ ...a, on: a.id === "gmail" ? !!(gm.connected && ap.enabled.gmail !== false) : ap.enabled[a.id] !== false && !!ap.enabled[a.id], state: a.kind === "listing" ? "na" : a.id === "gmail" ? (gm.connected ? "on" : "off") : accounts[a.id]?.loggedIn === true ? "on" : accounts[a.id]?.loggedIn === false ? "off" : "unk", logo: logos[a.id]?.d || "" }));
      const aiReady = HA.ai.ready(await HA.ai.cfg());
      return { aiReady, onboarded, ready: !!(profile?.firstName && profile?.lastName && cvFile && goals.tracks?.length), profile: profile ? { firstName: profile.firstName, lastName: profile.lastName, firstNameEn: profile.firstNameEn, lastNameEn: profile.lastNameEn } : null, photo: photo?.b64 ? { type: photo.type, b64: photo.b64 } : null, stats: HA.plan.stats(apps), cap: Object.keys(ap.enabled || {}).filter((k) => ap.enabled[k] !== false).reduce((n, k) => n + HA.plan.capOf(ap, k), 0) || HA.plan.capOf(ap, ""), accounts: list, selected: { jobs: (sel.jobs || []).length, recs: (sel.recs || []).length }, liMessages: (await HA.store.get("settings", {})).apply?.liMessages !== false, review: rq.length, gmail: gm.connected ? gm.email : "" };
    },
    "apply:liMessages": async ({ on }) => { await HA.store.patch("settings", (s) => { s.apply = { preferEmail: true, dailyCap: 3, ...(s.apply || {}), liMessages: !!on }; return s; }, {}); return {}; },
    /* jobs the person applied to OUTSIDE the program: links (one per line) or «title | company» — we never apply to them again */
    "applied:import": async ({ text }) => {
      const lines = String(text || "").split(/\n+/).map((x) => x.trim()).filter(Boolean).slice(0, 300); let added = 0, skipped = 0;
      for (const ln of lines) {
        let id, patch;
        if (/^https?:\/\//i.test(ln)) { id = jobId(ln); patch = { url: ln }; }
        else { const [t, c] = ln.split(/\s*[|｜]\s*/); if (!t || t.length < 3) { skipped++; continue; } id = "m" + HA.hash(HA.norm(t) + "|" + HA.norm(c || "")); patch = { title: t.trim(), company: (c || "").trim() }; }
        const apps = await HA.store.get("apps", {}); if (DONE_STATES.includes(apps[id]?.status)) { skipped++; continue; }
        const j = (await HA.store.get("jobs", {}))[id];
        await setApp(id, { status: "applied", via: "manual", site: "manual", importedAt: Date.now(), title: j?.title || patch.title || "", company: j?.company || patch.company || "", url: patch.url || j?.url || "", reason: "", questions: [] }, "أُضيفت من المقدَّم عليها (خارج البرنامج)");
        added++;
      }
      return { added, skipped };
    },
    "apply:toggle": async ({ id, on }) => {
      if (id === "gmail" && on && !(await HA.gmail.status().catch(() => ({}))).connected) throw new Error("اربط Gmail أولاً من البرنامج.");
      await HA.store.patch("settings", (s) => { s.apply = { preferEmail: true, dailyCap: 3, ...(s.apply || {}), enabled: { ...((s.apply || {}).enabled || {}), [id]: !!on } }; return s; }, {});
      return {};
    },
    "update:schedule": async () => { await HA.update.schedule(); return {}; },
    rescore: async () => { await rescoreAll(); return {}; },
    "job:score": async ({ job }) => {
      const [goals, cv] = [await getGoals(), await cvCtx()], sc = HA.scoreJob(job, goals, cv), id = jobId(job.url);
      const jobs = await HA.store.get("jobs", {}), apps = await HA.store.get("apps", {});
      return { score: sc, id, status: jobs[id]?.status || null, app: apps[id]?.status || null, ready: !!(goals.tracks?.length && (await HA.store.get("profile", null))) };
    },
    "job:save": async ({ job, status }) => { const r = await upsertJobs([job]); const id = r.ids[0]; if (status) await HA.store.patch("jobs", (j) => { if (j[id]) j[id].status = status; return j; }, {}); return { id }; },
    "job:status": async ({ id, status }) => { await HA.store.patch("jobs", (j) => { if (j[id]) j[id].status = status; return j; }, {}); return {}; },
    "app:set": async ({ id, status, via, note }) => { if (!STATUSES.includes(status)) throw new Error("حالة غير معروفة"); const jobs = await HA.store.get("jobs", {}); const j = jobs[id]; await setApp(id, { status, via: via || "manual", ...(status === "applied" ? { appliedAt: Date.now() } : {}), title: j?.title, company: j?.company, url: j?.url, source: j?.source }, note); return {}; },
    "ai:answers": async ({ questions, jobTitle }) => {
      try {
        const ai = await HA.ai.cfg(); if (!HA.ai.usable(ai)) return { ok: false, why: "no_ai", answers: [] };
        const sett = await HA.store.get("settings", {}); if ((sett.answers || {}).aiForms === false) return { ok: false, why: "off", answers: [] };
        const qs = (questions || []).filter((q) => q && q.q && !HA.SENSITIVE_Q.test(q.q)).slice(0, 12);
        if (!qs.length) return { ok: true, answers: [] };
        const A = await HA.getAnswers(), profile = await HA.store.get("profile", {}), cv = await HA.store.get("cv", null);
        const res = await HA.ai.answerForm({ questions: qs, profile, cvText: String(cv?.text || ""), answers: A, jobTitle });
        if (!res) return { ok: false, why: "ai_failed", answers: [] };
        const out = [];
        for (const r of res) {
          const q = qs[r.id]; if (!q) continue; const a = String(r.answer || "").trim();
          if (!a || /^unknown$/i.test(a) || /^unknown\b/i.test(a)) continue;
          if (q.options?.length && !q.options.some((o) => HA.norm(o) === HA.norm(a))) continue;      // a choice must be one of the real options
          out.push({ q: q.q, a, evidence: String(r.evidence || "").slice(0, 160) });
        }
        if (out.length) await HA.store.patch("settings", (st) => { const an = st.answers || {}; const cur = an.autoCustom || []; for (const o of out) if (!cur.some((c) => HA.norm(c.k) === HA.norm(o.q))) cur.push({ k: String(o.q).replace(/\s+/g, " ").slice(0, 160), a: o.a, ev: o.evidence, at: Date.now() }); st.answers = { ...an, autoCustom: cur.slice(-300) }; return st; }, {});
        return { ok: true, answers: out };
      } catch (e) { return { ok: false, why: String(e.message || e).slice(0, 100), answers: [] }; }
    },
    "fill:data": async (_m, sender) => { const SETX = await HA.store.get("settings", {}); const profile = await HA.store.get("profile", null); if (profile && !profile.email) { const g = await HA.gmail.status().catch(() => ({})); if (g.email) profile.email = g.email; } { const ar = await HA.store.get("agentRun", null); if (profile && ar && ar.stage !== "done" && ar.account === "none" && ar.tabId === sender?.tab?.id) { const g = await HA.gmail.status().catch(() => ({})); if (g.email) profile.email = g.email; } }      /* a company-site sign-up: the connected Gmail address, so the site's verification e-mail arrives where «رموز التحقق من Gmail» can read it */ const task = sender?.tab ? Object.values(await HA.store.get("applyTasks", {})).find((t) => t.tabId === sender.tab.id) : null, tcv = task ? await HA.cvtailor.file(task.id) : null; const cvF = tcv || (await HA.store.get("cvFile", null)), cvMeta = await HA.store.get("cv", null); return { profile, cvFile: cvF, cvInfo: { name: cvF?.name || "", tailored: !!tcv, has: !!cvF?.b64 || !!cvF?.data, at: cvMeta?.at || cvMeta?.updatedAt || null, chars: String(cvMeta?.text || "").length },  photoFile: await HA.store.get("photoFile", null), docs: await HA.store.get("docs", []), answers: await HA.getAnswers(), cvText: String((await HA.store.get("cv", null))?.text || "").slice(0, 30000), jobText: await (async () => { const j = task ? (await HA.store.get("jobs", {}))[task.id] : null; return j ? `${j.title || ""}\n${j.salary || ""}\n${String(j.description || j.snippet || "").slice(0, 6000)}` : ""; })(), reqCheck: ((await HA.store.get("settings", {})).apply || {}).reqCheck !== false, reqStrict: ((await HA.store.get("settings", {})).apply || {}).strict === true, trusted: ((await HA.store.get("settings", {})).apply || {}).trusted !== false, aiForms: ((await HA.store.get("settings", {})).answers || {}).aiForms !== false, reviewSecs: Number.isFinite(Number(SETX.apply?.reviewSecs)) && SETX.apply?.reviewSecs !== "" && SETX.apply?.reviewSecs != null ? Number(SETX.apply.reviewSecs) : 10, liExternal: ((await HA.store.get("settings", {})).apply || {}).liExternal === true }; },
    "fill:file": async ({ id }) => { const meta = (await HA.store.get("docs", [])).find((d) => d.id === id); const b64 = meta && (await HA.store.get("docb:" + id, null)); if (!b64) throw new Error("المستند غير موجود"); return { file: { name: meta.name, type: meta.type, b64 } }; },
    /* «ابدأ الكل»: job applications (every site + Gmail, one lane each) and recruiter e-mail / LinkedIn messages start TOGETHER; one failing part never blocks the others */
    "run:all": async (m) => {
      const out = {}, run = async (k, fn) => { try { out[k] = { ok: true, ...(await fn()) }; } catch (e) { out[k] = { ok: false, error: String(e.message || e) }; } };
      await Promise.all([
        m.jobs && run("jobs", async () => { await startApply({ ids: m.jobs.ids, dryRun: m.jobs.dryRun, assist: m.jobs.assist, tailor: m.jobs.tailor, agentFirst: m.jobs.agentFirst }); return {}; }),
        m.email && run("email", () => HA.outreachBg.start({ ...m.email, channel: "email" })),
        m.li && run("li", () => HA.outreachBg.start({ ...m.li, channel: "li" })),
      ].filter(Boolean));
      return out;
    },
    "apply:start": async ({ ids, dryRun }) => { await startApply({ ids, dryRun }); return {}; },
    "apply:here": async ({ id, dryRun }, sender) => { await startApply({ ids: [id], dryRun, tabId: sender.tab?.id }); return {}; },
    "apply:stop": async () => { await stopApply(); return {}; },
    "apply:check": async () => readiness(),
    "accounts:check": async ({ platform, open }) => { for (const pl of platform ? [platform] : SITE_PLATFORMS) await (CHECKING[pl + ":" + !!open] ||= checkAccount(pl, open).finally(() => delete CHECKING[pl + ":" + !!open])); return { accounts: await HA.store.get("accounts", {}) }; },
    "account:login": async ({ platform }) => startLoginWatch(platform),
    "apply:force": async ({ platform }) => { await HA.store.patch("applyState", (x) => ({ ...x, force: [...new Set([...(x.force || []), platform])] }), {}); return {}; },
    "apply:preview": async () => ({ list: applying ? await previews() : [] }),
    "apply:showWin": async ({ slot }) => { const w = WORKS.get(slot); if (w) await ext.windows.update(w.winId, { focused: true, state: "normal" }).catch(() => {}); return {}; },
    "apply:skip": async ({ platform }) => { await HA.store.patch("applyState", (x) => ({ ...x, skip: [...new Set([...(x.skip || []), platform])] }), {}); return {}; },
    "apply:poll": async (_m, sender) => {
      if (!sender.tab) return { task: null };
      let out = null;
      await HA.store.patch("applyTasks", (m) => {
        const t = Object.values(m).find((x) => x.tabId === sender.tab.id && !x.result); if (!t) return m;
        if (t.hops >= 8) { t.result = { status: "failed", reason: "تنقّل كثير بين الصفحات", trace: [] }; return m; }
        t.hops++; out = { taskId: t.taskId, id: t.id, job: t.job, dryRun: t.dryRun, hops: t.hops }; return m;
      }, {});
      return { task: out };
    },
    /* a click the page can't tell from a real one (the site ignored our scripted click): the browser's debugger presses the mouse at the given point. Optional «debugger» permission; the browser shows its own bar while attached. */
    "apply:trustedClick": async ({ x, y }, sender) => {
      const tabId = sender?.tab?.id; if (!tabId) return { ok: false, why: "no tab" };
      if (!Object.values(await HA.store.get("applyTasks", {})).some((t) => t.tabId === tabId)) return { ok: false, why: "not an application tab" };
      let has = false; try { has = await ext.permissions.contains({ permissions: ["debugger"] }); } catch { /* */ }
      if (!has || !ext.debugger) return { ok: false, why: "إذن «debugger» غير مفعّل (يطلبه البرنامج عند «ابدأ»)" };
      /* a page in a minimized window or a background tab draws nothing, and the browser's mouse event then waits for a frame forever: skip it there (the plain click already ran) */
      { const tb = await ext.tabs.get(tabId).catch(() => null), wn = tb && (await ext.windows.get(tb.windowId).catch(() => null)); if (!tb?.active || wn?.state === "minimized") return { ok: false, why: "the tab is hidden — no real click" }; }
      const tgt = { tabId }, z = (await ext.tabs.getZoom(tabId).catch(() => 1)) || 1; x *= z; y *= z;          // the page may be zoomed out (the small work window): the browser clicks in screen units, not the page's
      try {
        await ext.debugger.attach(tgt, "1.3");
        try {
          const ev = (type, extra = {}) => ext.debugger.sendCommand(tgt, "Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1, ...extra });
          await limit((async () => { await ev("mouseMoved", { button: "none", clickCount: 0 }); await HA.sleep(120); await ev("mousePressed"); await HA.sleep(90); await ev("mouseReleased"); })(), 5000, "النقرة الحقيقية");          // never hang the form on one click
        } finally { try { await ext.debugger.detach(tgt); } catch { /* */ } }
        return { ok: true };
      } catch (e) { return { ok: false, why: String(e.message || e).slice(0, 120) }; }
    },
    "apply:report": async ({ taskId, result }) => { await HA.store.patch("applyTasks", (m) => { if (m[taskId]) m[taskId].result = result; return m; }, {}); return {}; },
    "mail:draft": async ({ id }) => draft(id),
    "mail:send": async (m) => sendMail(m),
    "mail:gmailDraft": async (m) => saveGmailDraft(m),
    "review:open": async () => { await openReview(); return {}; },
    "popup:open": async ({ url, key }) => { if (!/^https?:\/\//i.test(url || "")) throw new Error("رابط غير صالح"); await HA.popups.enqueue({ kind: "page", key: key || "page:" + HA.hash(url), url, w: 980, h: 860 }); return {}; },
    "popup:state": async () => HA.popups.state(),
    "fx:test": async () => { HA.pulse?.burst(4500); return {}; },
    /* a test the diagnostics page asked for and that was refused (no saved jobs, profile missing, a run already going…) goes to the log too: the page's toast is gone after a few seconds */
    "dev:testUrl": async (m) => devTest(m).catch((e) => { HA.devlog.auto("warn", `quick test refused: ${e?.message || e}`); throw e; }),
    "dev:siteRun": async () => devSiteRun().catch((e) => { HA.devlog.auto("warn", `site test run refused: ${e?.message || e}`); throw e; }),
    "dev:testStop": async () => { await HA.store.patch("devTest", (x) => ({ ...(x || {}), running: false, status: "stopped" }), null); return {}; },
    "review:skip": async ({ id }) => { if (String(id).startsWith("r:")) await HA.outreachBg.skipReview(id.slice(2)); await removeReview(id); return {}; },
    "gmail:connect": async () => {
      const email = await HA.gmail.connect();
      /* connecting Gmail IS the person's choice to apply by e-mail → switch it on (it stays off until then) */
      await HA.store.patch("settings", (s) => { s.apply = { preferEmail: true, dailyCap: 3, ...(s.apply || {}), enabled: { ...((s.apply || {}).enabled || {}), gmail: true } }; return s; }, {});
      return { email };
    },
    "gmail:disconnect": async () => { await HA.gmail.disconnect(); await ext.alarms.clear("ha-gmail"); return {}; },
    "gmail:status": async () => ({ ...(await HA.gmail.status()), bundledCid: !!(await HA.gmail.bundledClientId()) }),
    "gmail:sync": async () => { const r = await gmailSync(); let added = 0; try { added = (await inboxSync()).added; } catch (e) { HA.log("inbox_error", { why: String(e.message || e).slice(0, 120) }); } return { ...r, updated: (r.updated || 0) + added, inbox: added }; },
    "inbox:seen": async ({ id }) => { await HA.store.patch("inbox", (all) => { for (const k of id ? [id] : Object.keys(all)) if (all[k]) all[k].seen = true; return all; }, {}); await refreshBadge(); return {}; },
    "inbox:star": async ({ id }) => { await HA.store.patch("inbox", (all) => { if (all[id]) all[id].starred = !all[id].starred; return all; }, {}); return {}; },
    "inbox:grantStar": async () => { await HA.gmail.grantModify(); return { ok: true }; },
    "inbox:hasStar": async () => ({ ok: await HA.gmail.hasModify() }),
    /* lib/apply.js → aiLook: one look at a whole form step; only fixes that fit the question's real options, never a sensitive / AI-trap question */
    "ai:look": async ({ items, jobTitle }) => {
      const PRIVATE_Q = /name|اسم|phone|mobile|جوال|e-?mail|بريد|address|عنوان|city|مدينة|university|جامعة/i;      // personal / per-profile facts are not kept as reusable answers
      const ai = await HA.ai.cfg(); if (!HA.ai.usable(ai)) return { ok: false, why: "no_ai", fixes: [] };
      if (((await HA.store.get("settings", {})).answers || {}).aiForms === false) return { ok: false, why: "off", fixes: [] };
      const list = (items || []).filter((x) => x && x.q && !HA.SENSITIVE_Q.test(x.q) && !HA.guard?.isAiTrap(x.q)).slice(0, 40);
      if (!list.length) return { ok: true, fixes: [] };
      const [profile, cv, A] = [await HA.store.get("profile", {}), await HA.store.get("cv", null), await HA.getAnswers()];
      const got = await HA.ai.lookStep({ items: list, profile, cvText: String(cv?.text || ""), answers: A, jobTitle });
      if (!got) return { ok: false, why: "ai_failed", fixes: [] };
      const byId = new Map(list.map((x) => [x.id, x])), fixes = [];
      for (const f of got) {
        const x = byId.get(f.id), v = String(f.value ?? "").trim().slice(0, 300);
        if (!x || !v || /^unknown$/i.test(v) || HA.norm(v) === HA.norm(x.value) || x.value === "(filled)") continue;
        if (x.options?.length && !x.options.some((o) => HA.norm(o) === HA.norm(v))) continue;
        fixes.push({ id: x.id, value: v, why: String(f.why || "").slice(0, 80) });
      }
      const keep = fixes.map((f) => ({ q: byId.get(f.id).q, a: f.value, ev: f.why })).filter((o) => !PRIVATE_Q.test(o.q));
      if (keep.length) await HA.store.patch("settings", (st) => { const an = st.answers || {}; const cur = an.autoCustom || []; for (const o of keep) { const old = cur.find((c) => HA.norm(c.k) === HA.norm(o.q)); if (old) Object.assign(old, { a: o.a, ev: o.ev, at: Date.now() }); else cur.push({ k: String(o.q).replace(/\s+/g, " ").slice(0, 160), a: o.a, ev: o.ev, at: Date.now() }); } st.answers = { ...an, autoCustom: cur.slice(-300) }; return st; }, {});
      return { ok: true, fixes };
    },
    "ai:test": async ({ cfg }) => HA.ai.diagnose(cfg),
    "ai:draftOutreach": async (m) => { const r = await HA.ai.draftOutreach({ ...m, profile: await HA.store.get("profile", {}), cvText: (await HA.store.get("cv", null))?.text }); if (!r) throw new Error("المساعد الذكي غير مفعّل أو ما رجع رد — فعّله وأضف المفتاح من الإعدادات."); return r; },
    "ai:reviewCv": async (m) => { const r = await HA.ai.reviewCv(m); if (!r) throw new Error("المساعد غير مفعّل أو ما رجع رد. تأكد من المفتاح في الإعدادات."); return r; },
  };
  HA.agent.setApp = setApp;
  /* what the automation engine (background/auto.js) drives */
  HA.core = { loginFirst, startSearch, stopSearch, startApply, stopApply, rescoreAll, recordApply, offSite, hostPlatform };
  Object.assign(H, HA.agent.handlers, HA.outreachBg.handlers, HA.auto.handlers, HA.devlog.handlers);
  ext.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    const h = H[msg?.type];
    if (!h) return false;
    Promise.resolve(h(msg, sender)).then((r) => sendResponse({ ok: true, ...(r || {}) })).catch((e) => { HA.log("error", { type: msg.type, why: String(e.message || e).slice(0, 140) }); sendResponse({ ok: false, error: String(e.message || e) }); });
    return true;
  });

  /* ---------- resilience: resume after the worker was suspended; periodic Gmail sync ---------- */
  async function resume() { HA.update?.schedule?.().catch(() => {}); HA.auto?.resume?.(); HA.agent?.resume?.(); HA.outreachBg?.resume?.(); HA.outreachBg?.seed?.().catch(() => {}); const st = await HA.store.get("searchState", null); if (st?.running && !looping) loop(); const ap = await HA.store.get("applyState", null); if (ap?.running && !applying) applyLoop(); }
  ext.alarms.onAlarm.addListener(async (a) => {
    if (a.name === "ha-watch") resume();
    if (a.name === "ha-gmail") { try { await inboxSync(); } catch (e) { HA.log("inbox_error", { why: String(e.message || e).slice(0, 120) }); } try { await gmailSync(); } catch (e) { HA.log("gmail_error", { why: String(e.message || e).slice(0, 120) }); } }
    if (a.name === "ha-update") await updateTick();
  });
  /* optional daily check of the person's GitHub repo: only TELLS them (badge + notification); installing is always their click in Settings */
  async function updateTick() {
    try {
      const r = await HA.update.autoCheck(); if (!r?.newer) return;
      const info = await HA.store.get("updateInfo", {}); if (info.notified) return;
      await HA.store.patch("updateInfo", (i) => ({ ...i, notified: true }), {});
      await note("ha-update", "فيه تحديث لمساعد التوظيف", `الإصدار ${r.info.version} متاح (إصدارك ${ext.runtime.getManifest().version}). افتح الإعدادات ← تحديث البرنامج. بياناتك ما تتأثر.`, false);
    } catch (e) { HA.log("update_check_error", { why: String(e.message || e).slice(0, 120) }); }
  }
  ext.runtime.onStartup?.addListener(startup);
  /* a NEW browser session (Chrome closed and opened again, or the extension reloaded): nothing starts by itself. Every run still marked «running» is stopped,
     with a note — the person presses «ابدأ» again if he wants. Only a worker that went idle and woke up inside the SAME session resumes.
     storage.session is emptied whenever the browser closes. */
  async function freshSession() { try { const s = ext.storage?.session; if (!s) return false; if ((await s.get("haAlive"))?.haAlive) return false; await s.set({ haAlive: Date.now() }); return true; } catch { return false; } }
  async function startup() {
    if (!(await (startup.fresh ||= freshSession()))) return resume();      // one answer per worker: onStartup and the load call never both decide
    HA.update?.schedule?.().catch(() => {}); HA.outreachBg?.seed?.().catch(() => {});
    const was = [];
    if ((await HA.store.get("applyState", null))?.running) { was.push("التقديم"); await stopApply().catch(() => {}); }
    if ((await HA.store.get("searchState", null))?.running) { was.push("البحث"); await stopSearch().catch(() => {}); }
    if ((await HA.auto?.get?.().catch(() => null))?.running) { was.push("الأتمتة"); await HA.auto.stop().catch(() => {}); }
    const ag = await HA.store.get("agentRun", null); if (ag && ag.stage !== "done") { was.push("الوكيل"); await HA.agent?.stop?.("انقفل المتصفح وهو شغّال").catch(() => {}); }
    for (const ch of ["email", "li"]) if ((await HA.store.get("outreachState:" + ch, null))?.running) { was.push("الرسائل"); await HA.outreachBg?.stop?.(ch).catch(() => {}); }
    if (!was.length) return;
    HA.devlog?.auto("warn", `browser started with a run still marked running (${was.join(", ")}) → stopped, nothing continues by itself`);
    note("ha-restart", "وقّفنا التشغيل", `انقفل المتصفح و${[...new Set(was)].join(" و")} كان شغّال. ما نكمل لحالنا — اضغط «ابدأ التقديم» إذا تبي تكمل.`, false);
  }
  (async () => { await startup(); if ((await HA.gmail.status()).connected) ext.alarms.create("ha-gmail", { periodInMinutes: 30 }); })();
  ext.storage.onChanged.addListener((c) => { if (c.gmailAuth?.newValue?.email && !c.gmailAuth?.oldValue?.email) ext.alarms.create("ha-gmail", { periodInMinutes: 30 }); });
})(globalThis);
