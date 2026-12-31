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
    else { const w = await HA.homeWin?.().catch(() => undefined); await ext.tabs.create({ url, ...(w != null ? { windowId: w } : {}) }); }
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
      catch (e) { try { await ext.scripting.executeScript({ target: { tabId: tab.id }, files: ["lib/util.js", "lib/devlog.js", "lib/guard.js", "lib/facts.js", "lib/autofill.js", "content/fx.js", "content/agent.js"] }); await ext.tabs.sendMessage(tab.id, { type: "fx:panel", panel: { title: "الوكيل الذكي", tone: "bad", status: String(e.message || e), buttons: [{ id: "x", label: "حسناً", primary: true }], qid: "done:err", stop: false } }).catch(() => {}); } catch { /* */ } }
      return;
    }
    if (info.menuItemId !== FILL_MENU || !tab?.id) return;
    try { await ext.scripting.executeScript({ target: { tabId: tab.id }, files: ["lib/util.js", "lib/devlog.js", "lib/guard.js", "lib/facts.js", "lib/autofill.js", "content/fillpage.js"] }); }
    catch (e) { HA.log("fillpage_error", { why: String(e.message || e).slice(0, 120) }); }
  });

  /* ---------- context ---------- */
  let cvCache = { at: 0, ctx: null };
  async function cvCtx() {
    const cv = await HA.store.get("cv", null);
    if (!cv) return null;
    if (cvCache.at !== cv.at) cvCache = { at: cv.at, ctx: { text: cv.text, tokenSet: new Set(HA.tokens(cv.text)) } };
    return { ...cvCache.ctx, facts: { cvText: cv.text, profile: (await HA.store.get("profile", null)) || {}, answers: await HA.getAnswers() } };          // must-have requirements are judged on these (lib/facts.js fit)
  }
  /* skills match for many jobs in a few Rust calls (lib/tawzeef.wasm) → a context whose skillFor(job) answers from that batch.
     Any failure → the plain context: scoreJob then uses its old word overlap. */
  const skillText = (j) => `${j.title || ""}\n${(j.description || j.snippet || "").slice(0, 12000)}`;
  async function withSkills(cv, list) {
    if (!cv?.text || !list.length) return cv;
    const map = new Map();
    try {
      for (let i = 0; i < list.length; i += 150) {
        const r = await HA.native.call("skills", { cv: cv.text.slice(0, 300000), jobs: list.slice(i, i + 150).map((j) => ({ id: j.id, text: skillText(j) })) });
        if (!r?.results) return cv;
        for (const x of r.results) map.set(x.id, x);
      }
    } catch { return cv; }
    return { ...cv, skillFor: (j) => map.get(j.id) || null };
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
    return { ...job, score: sc.score, level: sc.level, years: sc.years, trackId: sc.trackId, why: sc.why, verdict: sc.verdict, have: sc.have, missing: sc.missing, goalOk: sc.goalOk, locOk: sc.locOk, gateWhy: sc.gateWhy, gv: 4 };          // gv 4: must-haves apart from preferred skills (lib/facts.js); 3: Saudi Arabia only (jobs located abroad are re-scored out)
  }
  async function upsertJobs(list, meta = {}) {
    const [goals, cv0, now] = [await getGoals(), await cvCtx(), await HA.store.get("jobs", {})];
    const cv = await withSkills(cv0, list.filter((j) => j.url && j.title).map((j) => { const id = jobId(j.url), o = now[id]; return { ...j, id, description: j.description || o?.description || "" }; }));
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
    const [goals, cv0, now] = [await getGoals(), await cvCtx(), await HA.store.get("jobs", {})];
    const cv = await withSkills(cv0, Object.entries(now).map(([id, j]) => ({ ...j, id })));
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
  const CS_FILES = ["lib/util.js", "lib/devlog.js", "lib/guard.js", "lib/facts.js", "lib/places.js", "lib/tracks.js", "lib/sites.js", "lib/autofill.js", "lib/apply.js", "content/assistant.js"];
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
  /* a search page shown to the person (only with «اعرض صفحات البحث»): a green bar on top says what is happening there */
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
  const PERF = { tabs: 0, reused: 0, t0: 0 };          // [PERF] what a search opens (Live Debug / debug bridge)
  /* a page the search shows (only when «اعرض صفحات البحث» is on): a normal background tab with the green bar, closed once it is read */
  async function openTab(url, kind, text) { const w = await HA.homeWin?.().catch(() => undefined), tab = await ext.tabs.create({ url, active: false, ...(w != null ? { windowId: w } : {}) }); PERF.tabs++; if (text) BANNER.set(tab.id, { text, lines: [] }); return { tab }; }
  async function closeTab(o) { BANNER.delete(o.tab.id); await ext.tabs.remove(o.tab.id).catch(() => {}); }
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
    const w = await HA.homeWin?.().catch(() => undefined), t = await ext.tabs.create({ url, active: false, ...(w != null ? { windowId: w } : {}) }); PERF.tabs++;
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
    Object.assign(PERF, { tabs: 0, reused: 0, t0: Date.now() });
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
    const missing = !goals.tracks?.length ? "اختر مساراً واحداً على الأقل (خريج جديد، مبتدئ…)." : (!goals.titlesAll && !goals.titles?.length) ? "اختر نوع وظيفة، أو فعّل «كل الوظائف المتاحة»." : (!goals.placesAll && !goals.places?.length && !goals.customPlaces?.length) ? "اختر مدينة أو منطقة، أو فعّل «كل مدن السعودية»." : "";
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
    HA.devlog.auto("info", `[PERF] search took ${Math.round((Date.now() - PERF.t0) / 1000)} s — ${PERF.tabs} search tabs opened (${PERF.reused} pages re-used an open tab), ${st.found} new jobs${searchHidden ? " — pages hidden" : " — pages shown"}`, { did: { ms: Date.now() - PERF.t0, tabs: PERF.tabs, reused: PERF.reused, found: st.found, hidden: searchHidden } });
    perfStorage("after search");
    await ext.alarms.clear("ha-watch");
  }

  /* ---------- applications ---------- */
  const STATUSES = ["applied", "replied", "interview", "offer", "rejected", "failed", "withdrawn", "needs_user", "dry_run"];
  /* a press that may have sent an application is written down BEFORE it happens and stays until its result is known, whatever ends the run (stop, skip, time-out, a closed browser).
     kind "final" = the last button; anything else = a first «Apply» that may only open the form. A retry never wipes an earlier «final» (was): only a confirmation or his own word does */
  const markSent = (id, run, kind) => id ? HA.store.patch("sentMarks", (m) => { const o = m[id], was = o?.kind === "final" ? { at: o.at, run: o.run } : o?.was; m[id] = { at: Date.now(), run, kind, ...(was && kind !== "final" ? { was } : {}) }; const k = Object.keys(m); if (k.length > 1000) for (const x of k.sort((a, b) => m[a].at - m[b].at).slice(0, k.length - 1000)) delete m[x]; return m; }, {}) : null;
  const clearSent = (id, softOnly) => id ? HA.store.patch("sentMarks", (m) => { const o = m[id]; if (!o || (softOnly && o.kind === "final")) return m; if (softOnly && o.was) m[id] = { ...o.was, kind: "final" }; else delete m[id]; return m; }, {}) : null;
  async function setApp(id, patch, note) {
    if (patch.status === "applied") await clearSent(id);
    await HA.store.patch("apps", (apps) => {
      const a = apps[id] || { history: [] };
      if (!Array.isArray(a.history)) a.history = [];          // older / imported records may have none
      if (patch.status && patch.status !== a.status) a.history.push({ t: Date.now(), status: patch.status, note: note || "" });
      apps[id] = { ...a, ...patch };
      return apps;
    }, {});
  }
  /* every notification goes through HA.notify (lib/notify.js): kept in the 🔔 list, the person's types / quiet hours / grouping respected */
  const note = (id, title, message, sticky, opts) => HA.notify(id, title, message, sticky, opts).catch(() => {});
  async function refreshBadge() {
    try {
      const onb = await HA.store.get("onboarded", false), un = (await HA.notify.unread().catch(() => [])).filter((n) => n.type === "wait" || n.type === "pause");
      const set = (text, color, title) => { ext.action.setBadgeText({ text }); if (text) ext.action.setBadgeBackgroundColor({ color }); ext.action.setTitle({ title }); };
      if (!onb) set("!", "#d97706", "مساعد التوظيف — أكمل الإعداد");
      else if (un.length) set("!" + un.length, "#d97706", `مساعد التوظيف — ${un.length} خطوة تنتظرك`);
      else set("", "#2563eb", "مساعد التوظيف");
    } catch { /* */ }
  }
  ext.runtime.onInstalled.addListener(async (d) => {
    await refreshBadge();
    if (d.reason === "install") await note("ha-welcome", "مساعد التوظيف جاهز 👋", "أكمل الإعداد من الصفحة اللي انفتحت. وثبّت الأيقونة 📌 من قائمة الإضافات (🧩) عشان تنتبه لتنبيهاتها.", true);
  });
  refreshBadge();
  HA.notify.expire().catch(() => {});          // old unread notices (3+ days) stop counting on the icon; the listener below repaints it
  ext.storage.onChanged.addListener((c, area) => { if (area === "local" && (c.onboarded || c.notices)) refreshBadge(); });
  /* a click opens the exact place: the waiting tab (sign-in, paused before submit), the review pop-ups, or the dashboard view of that notice */
  async function openNotice(n) {
    if (!n) return openApp("");
    await HA.notify.markRead([n.id]).catch(() => {});
    if (n.nid === "ha-welcome") return openApp("welcome");
    if (n.tabId != null) { try { const t = await ext.tabs.update(n.tabId, { active: true }); if (t?.windowId != null) await ext.windows?.update?.(t.windowId, { focused: true }); return; } catch { /* the tab is gone: open the list instead */ } }
    return openApp(n.target || "");
  }
  if (ext.notifications?.onClicked) ext.notifications.onClicked.addListener(async (id) => { ext.notifications.clear(id); await openNotice(await HA.notify.byNid(id)); });

  const DONE_STATES = ["applied", "interview", "offer", "replied"];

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
    return withTab(url, async (tid) => { const r = await probeTab(tid, pl === "jadarat" ? 36 : 8); /* Jadarat draws its page slowly (often past 12 s) */ const t = await ext.tabs.get(tid).catch(() => null); return { ...(r || {}), url: t?.url || "" }; }, "", null, true);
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
  /* «سجّل دخول» in the program: the site's sign-in page opens in a normal tab; once the person is in we notice it ourselves and that tab closes */
  async function startLoginWatch(pl) {
    const w = await HA.homeWin?.().catch(() => undefined), t = await ext.tabs.create({ url: LOGIN_URL[pl] || PROBE_URL[pl], active: true, ...(w != null ? { windowId: w } : {}) });
    await HA.store.set("loginWatch", { platform: pl, tabId: t.id, until: Date.now() + 15 * 60e3 });
    return { opened: true };
  }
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
      HA.devlog?.auto("info", `signed in on ${PNAME[w.platform] || w.platform} → its sign-in tab closed`);
      await ext.tabs.remove(w.tabId).catch(() => {}); await openApp();        // signed in: its sign-in tab closes and the program comes back
    }
  });
  async function recordApply(job, res, dryRun, capKey) {
    const map = { submitted: "applied", already: "applied", dry_run: "dry_run", needs_user: "needs_user", closed: "failed", failed: "failed" };
    const status = map[res.status] || "failed";
    const patch = { status, via: res.via || "site", site: res.site || job.source, title: job.title, company: job.company, url: job.url, source: job.source, reason: res.reason || "", questions: res.questions || [], answers: res.answers || [], link: res.url || "", check: res.check || null, cvUsed: res.cvUsed || null, trace: (res.trace || []).slice(-30), lastTry: Date.now() };
    if (capKey) patch.capSite = capKey;                                       // the site the daily cap counts it against
    if (res.tailor) patch.tailored = { at: res.tailor.at, headline: res.tailor.headline || "", gaps: res.tailor.gaps || [], reordered: res.tailor.reordered || 0 };
    if (status === "applied" || res.reason === "unconfirmed") { const rk = HA.guard.roleKey(job.company, job.title); if (rk) await HA.store.patch("appliedRoles", (m) => { const h0 = (m[rk]?.list || (m[rk] ? [m[rk]] : [])).filter((x) => x.jobId !== job.id); m[rk] = { company: job.company, title: job.title, list: [...h0, { jobId: job.id, url: job.url, site: job.source, at: Date.now() }].slice(-10) }; return m; }, {}); }      // company + role, never again on any site
    if (status === "applied") { patch.appliedAt = Date.now(); patch.cvId = await HA.cvlib.currentId().catch(() => null); }
    if (res.status === "closed") patch.reason = "closed";
    await setApp(job.id, patch, status === "applied" ? (res.status === "already" ? "مقدّم مسبقاً" : "قدّم الإضافة نيابة عنك") : res.reason || "");
    HA.log("apply", { job: job.title.slice(0, 40), src: job.source, status: res.status, reason: res.reason || "" });
    if (status === "applied" && res.status !== "already") note("ha-result-" + job.id, "✔ تم التقديم", `${String(job.title || "").slice(0, 60)}${job.company ? " — " + String(job.company).slice(0, 40) : ""} (${PNAME[job.source] || job.source || ""})`, false, { type: "result" });
    else if (status === "failed") note("ha-result-" + job.id, "✖ ما تم التقديم", `${String(job.title || "").slice(0, 50)} — ${String(res.reason || "سبب غير معروف").slice(0, 90)}`, false, { type: "result" });
    HA.devlog.apply(res.status === "failed" ? "error" : res.status === "needs_user" ? "warn" : "info", `result: ${res.status}${res.reason ? " — " + res.reason : ""}${res.ms ? ` [PERF] ${Math.round(res.ms / 1000)} s on ${res.site || job.source}` : ""}`, { url: job.url, job: job.title, did: { status: res.status, via: res.via || "site", site: res.site || job.source, answers: (res.answers || []).slice(0, 30).map((x) => HA.devlog.pair(x.q, x.a)) } });
    /* the run log says what REALLY happened to each job — never «applied» unless it was */
  }

  /* ---------- Dev & Live Logs → Quick Test Runner ---------- */
  async function devTest({ url, sim: forced }) {
    url = String(url || "").trim();
    if (!/^https?:\/\//i.test(url)) throw new Error("الصق رابط وظيفة كامل يبدأ بـ https://");
    const off = await offSite(url); if (off) throw new Error(`الموقع (${PNAME[off] || off}) متوقف من «حساباتي والتقديم».`);
    const pl = hostPlatform(url), host = (() => { try { return new URL(url).hostname; } catch { return ""; } })();
    /* the job's real name and company: the saved ones, else LinkedIn's public posting page. Without the company no site could be linked to it (Amazon's own site read as «unknown»), and a saved job lost its name */
    const old = (await HA.store.get("jobs", {}))[jobId(url)], named = old?.title && !/^اختبار — /.test(old.title) && old.company, info = named ? { title: old.title, company: old.company } : {};
    const li = pl === "linkedin" && !named && (/\/jobs\/view\/(?:[^/?#]*-)?(\d{8,})/.exec(url) || [])[1];
    if (li) { const html = await HA.engine.liPage(li).catch(() => ""), p = HA.liPathOf(html); for (const [k, v] of Object.entries(HA.liInfo(html))) if (v) info[k] = v; if (p) { info.liPath = p; info.easyApply = p === "easy"; } }
    const { ids } = await upsertJobs([{ url, title: "اختبار — " + host, company: "", ...info, source: pl && HA.engine.HOST_RE[pl] ? pl : "external" }]);
    const sim = forced === true ? true : await HA.devlog.dry();          // the «المحاكاة» page always stops before the send
    HA.devlog.auto("info", `quick test started on ${host}${sim ? " (Dry-Run)" : " (LIVE — Dry-Run is off)"}`, { url });
    return HA.engine.start({ ids, sim });
  }

  /* ---------- messages ---------- */
  const H = {
    "app:open": async ({ hash }) => { await openApp(hash); return {}; },
    "search:start": async () => { await startSearch(); return {}; },
    "search:stop": async () => { await stopSearch(); return {}; },
    "listing:fetch": async ({ platform }) => listingFetch(platform),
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
      await HA.store.patch("settings", (s) => { s.apply = { preferEmail: true, dailyCap: 3, ...(s.apply || {}), enabled: { ...((s.apply || {}).enabled || {}), [id]: !!on } }; return s; }, {});
      return {};
    },
    rescore: async () => { await rescoreAll(); return {}; },
    "job:score": async ({ job }) => {
      const [goals, cv0] = [await getGoals(), await cvCtx()], id = jobId(job.url), cv = await withSkills(cv0, [{ ...job, id }]), sc = HA.scoreJob({ ...job, id }, goals, cv);
      const jobs = await HA.store.get("jobs", {}), apps = await HA.store.get("apps", {});
      return { score: sc, id, status: jobs[id]?.status || null, app: apps[id]?.status || null, ready: !!(goals.tracks?.length && (await HA.store.get("profile", null))) };
    },
    "job:save": async ({ job, status }) => { const r = await upsertJobs([job]); const id = r.ids[0]; if (status) await HA.store.patch("jobs", (j) => { if (j[id]) j[id].status = status; return j; }, {}); return { id }; },
    "job:status": async ({ id, status }) => { await HA.store.patch("jobs", (j) => { if (j[id]) j[id].status = status; return j; }, {}); return {}; },
    "app:set": async ({ id, status, via, note }) => { if (!STATUSES.includes(status)) throw new Error("حالة غير معروفة"); await clearSent(id);          // he says himself what happened
      const jobs = await HA.store.get("jobs", {}); const j = jobs[id]; await setApp(id, { status, reason: "", via: via || "manual", ...(status === "applied" ? { appliedAt: Date.now() } : {}), title: j?.title, company: j?.company, url: j?.url, source: j?.source }, note); return {}; },
    "ai:answers": async ({ questions, jobTitle, company }) => {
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
          const ck = HA.facts.check(q.q, a, { answers: A, profile, cvText: cv?.text, company, evidence: r.evidence, facts: HA.ai.facts(profile, A) });
          if (!ck.ok) { HA.devlog?.apply("info", `[FACTS] AI answer not used: ${ck.why}`, { job: jobTitle, sees: { question: q.q } }); continue; }          // no proof → the question goes to the person
          out.push({ q: q.q, a, evidence: String(r.evidence || "").slice(0, 160) });
        }
        /* used for this application only: what an AI concluded is never saved as a fact about the person */
        return { ok: true, answers: out };
      } catch (e) { return { ok: false, why: String(e.message || e).slice(0, 100), answers: [] }; }
    },
    "fill:data": async (_m, sender) => { const SETX = await HA.store.get("settings", {}); let profile = await HA.store.get("profile", null); if (profile && !profile.city) profile = { ...profile, city: HA.cityFromCv?.((await HA.store.get("cv", null))?.text) || "" }; const task = sender?.tab ? Object.values(await HA.store.get("applyTasks", {})).find((t) => t.tabId === sender.tab.id) : null, agr = !task && sender?.tab ? await HA.agent.byTab(sender.tab.id) : null, who = task || (agr && agr.stage !== "done" ? { id: agr.jobId, tailor: agr.tailor } : null), tcv = who?.id ? await HA.cvtailor.file(who.id, who.tailor) : null;          // the script and the agent attach the same file
      const cvF = tcv || (await HA.store.get("cvFile", null)), cvMeta = await HA.store.get("cv", null); return { profile, cvFile: cvF, cvInfo: { name: cvF?.name || "", tailored: !!tcv, has: !!cvF?.b64 || !!cvF?.data, at: cvMeta?.at || cvMeta?.updatedAt || null, chars: String(cvMeta?.text || "").length },  photoFile: await HA.store.get("photoFile", null), docs: await HA.store.get("docs", []), answers: { ...(await HA.getAnswers()), company: task?.job?.company || (sender?.tab ? (await HA.agent.byTab(sender.tab.id))?.jobCompany : "") || "" }, autoSubmit: SETX.apply?.autoSubmit === true, cvText: String((await HA.store.get("cv", null))?.text || "").slice(0, 30000), jobText: await (async () => { const j = task ? (await HA.store.get("jobs", {}))[task.id] : null; return j ? `${j.title || ""}\n${j.salary || ""}\n${String(j.description || j.snippet || "").slice(0, 6000)}` : ""; })(), reqCheck: ((await HA.store.get("settings", {})).apply || {}).reqCheck !== false, reqStrict: ((await HA.store.get("settings", {})).apply || {}).strict === true, trusted: ((await HA.store.get("settings", {})).apply || {}).trusted !== false, aiForms: ((await HA.store.get("settings", {})).answers || {}).aiForms !== false, reviewSecs: Number.isFinite(Number(SETX.apply?.reviewSecs)) && SETX.apply?.reviewSecs !== "" && SETX.apply?.reviewSecs != null ? Number(SETX.apply.reviewSecs) : 10, liExternal: ((await HA.store.get("settings", {})).apply || {}).liExternal !== false }; },
    "fill:file": async ({ id }) => { const meta = (await HA.store.get("docs", [])).find((d) => d.id === id); const b64 = meta && (await HA.store.get("docb:" + id, null)); if (!b64) throw new Error("المستند غير موجود"); return { file: { name: meta.name, type: meta.type, b64 } }; },
    "accounts:check": async ({ platform, open }) => { for (const pl of platform ? [platform] : SITE_PLATFORMS) await (CHECKING[pl + ":" + !!open] ||= checkAccount(pl, open).finally(() => delete CHECKING[pl + ":" + !!open])); return { accounts: await HA.store.get("accounts", {}) }; },
    "account:login": async ({ platform }) => startLoginWatch(platform),
    "apply:poll": async (_m, sender) => {
      if (!sender.tab) return { task: null };
      let out = null;
      await HA.store.patch("applyTasks", (m) => {
        const t = Object.values(m).find((x) => x.tabId === sender.tab.id && !x.result); if (!t) return m;
        if (t.hops >= 8) { t.result = { status: "failed", reason: "تنقّل كثير بين الصفحات", trace: [] }; return m; }
        t.hops++; out = { taskId: t.taskId, id: t.id, job: t.job, dryRun: t.dryRun, hops: t.hops, review: !!t.review, sent: !!t.sentAt }; return m;
      }, {});
      return { task: out };
    },
    /* the last word before a press on a site's page: the run, its task and its tab must still be the same, and a simulation never gets a press that may send */
    "apply:permit": async ({ taskId, kind }, sender) => {
      const rs = await HA.engine.get(); let go = null;
      await HA.store.patch("applyTasks", (m) => {
        const t = m[taskId]; if (!t || t.result || t.tabId !== sender?.tab?.id || !rs?.running || rs.id !== t.runId || (t.dryRun && kind) || HA.engine.cancelled(rs, t.tabId)) return m;
        go = t; if (kind === "final") t.sentAt = Date.now(); return m;
      }, {});
      if (go && kind) await HA.core.markSent(go.id, go.runId, kind);
      return { go: !!go };
    },
    "apply:opened": async ({ taskId }) => { const t = (await HA.store.get("applyTasks", {}))[taskId]; if (t) await HA.core.clearSent(t.id, true); return {}; },
    "apply:step": async ({ taskId, step }) => { await HA.store.patch("applyTasks", (m) => { if (m[taskId]) m[taskId].step = String(step || "").slice(0, 120); return m; }, {}); return {}; },
    /* a click the page can't tell from a real one (the site ignored our scripted click): the browser's debugger presses the mouse at the given point. Optional «debugger» permission; the browser shows its own bar while attached. */
    "apply:trustedClick": async ({ x, y }, sender) => {
      const tabId = sender?.tab?.id; if (!tabId) return { ok: false, why: "no tab" };
      if (!Object.values(await HA.store.get("applyTasks", {})).some((t) => t.tabId === tabId)) return { ok: false, why: "not an application tab" };
      let has = false; try { has = await ext.permissions.contains({ permissions: ["debugger"] }); } catch { /* */ }
      if (!has || !ext.debugger) return { ok: false, why: "إذن «debugger» غير مفعّل (يطلبه البرنامج عند «ابدأ»)" };
      /* a page in a minimized window or a background tab draws nothing, and the browser's mouse event then waits for a frame forever: skip it there (the plain click already ran) */
      const held = !!HA.live?.has(tabId);          // live view: the engine already holds this tab's debugger and the page draws as if shown — click through it, never detach it
      { const tb = await ext.tabs.get(tabId).catch(() => null), wn = tb && (await ext.windows.get(tb.windowId).catch(() => null)); if (!held && (!tb?.active || wn?.state === "minimized")) return { ok: false, why: "the tab is hidden — no real click" }; }
      const tgt = { tabId }, z = (await ext.tabs.getZoom(tabId).catch(() => 1)) || 1; x *= z; y *= z;          // the page may be zoomed out (the small work window): the browser clicks in screen units, not the page's
      try {
        if (!held) await ext.debugger.attach(tgt, "1.3");
        try {
          const ev = (type, extra = {}) => ext.debugger.sendCommand(tgt, "Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1, ...extra });
          await limit((async () => { await ev("mouseMoved", { button: "none", clickCount: 0 }); await HA.sleep(120); await ev("mousePressed"); await HA.sleep(90); await ev("mouseReleased"); })(), 5000, "النقرة الحقيقية");          // never hang the form on one click
        } finally { if (!held) { try { await ext.debugger.detach(tgt); } catch { /* */ } } }
        return { ok: true };
      } catch (e) { return { ok: false, why: String(e.message || e).slice(0, 120) }; }
    },
    "apply:report": async ({ taskId, result }) => { await HA.store.patch("applyTasks", (m) => { if (m[taskId]) m[taskId].result = result; return m; }, {}); return {}; },
    /* a test the diagnostics page asked for and that was refused (no saved jobs, profile missing, a run already going…) goes to the log too: the page's toast is gone after a few seconds */
    "dev:testUrl": async (m) => devTest(m).catch((e) => { HA.devlog.auto("warn", `quick test refused: ${e?.message || e}`); throw e; }),
    "dev:testStop": async () => HA.engine.stop(),
    /* lib/apply.js → aiLook: one look at a whole form step; only fixes that fit the question's real options, never a sensitive / AI-trap question */
    "ai:look": async ({ items, jobTitle, company }) => {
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
        const ck = HA.facts.check(x.q, v, { answers: A, profile, cvText: cv?.text, company }); if (!ck.ok) continue;          // no proof → not written
        fixes.push({ id: x.id, value: v, why: String(f.why || "").slice(0, 80) });
      }
      return { ok: true, fixes };
    },
    /* Gmail, read-only, no setup: the person's signed-in Gmail in this browser — only for the code / link a company site e-mails during a sign-up («رموز التحقق من Gmail») */
    "gmail:status": async () => HA.gmail.status(),
    "gmail:signals": async (_, sender) => {
      if (!sender.url?.startsWith(ext.runtime.getURL("app/"))) throw new Error("not allowed");
      return {signals: await HA.gmail.jobSignals()};
    },
    /* the company-site password the tool made: only for the extension's own page (the person's click in «المواقع»), never for a web page */
    "vault:reveal": async ({ host }, sender) => { if (!String(sender?.url || "").startsWith(ext.runtime.getURL("app/"))) throw new Error("not allowed"); const v = await HA.vault.get(host); return { password: v?.password || "", email: v?.email || "" }; },
    "vault:del": async ({ host }, sender) => { if (!String(sender?.url || "").startsWith(ext.runtime.getURL("app/"))) throw new Error("not allowed"); await HA.vault.del(host); return {}; },
    "gmail:codes": async ({ on }) => {
      const st = on ? await HA.gmail.status() : null;
      if (on && !st.connected) throw new Error("سجّل دخولك في Gmail بهذا المتصفح أول (mail.google.com) ثم جرّب.");
      await HA.store.patch("settings", (s) => { s.agent = { ...(s.agent || {}), gmailCodes: !!on }; return s; }, {});
      return st || {};
    },
    "ai:test": async ({ cfg }) => HA.ai.diagnose(cfg),
    "ai:reviewCv": async (m) => { const r = await HA.ai.reviewCv(m); if (!r) throw new Error("المساعد غير مفعّل أو ما رجع رد. تأكد من المفتاح في الإعدادات."); return r; },
  };
  ext.storage.onChanged.addListener((c, area) => {
    if (area === "local" && (c.apps || c.companySites || c.appliedRoles)) HA.native.mirror().catch(() => {});
  });
  HA.agent.setApp = setApp;
  /* what the apply engine (background/engine.js) uses */
  HA.core = { markSent, clearSent, recordApply, setApp, offSite, hostPlatform };
  Object.assign(H, HA.agent.handlers, HA.engine.handlers, HA.devlog.handlers);
  ext.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    const h = H[msg?.type];
    if (!h) return false;
    Promise.resolve(h(msg, sender)).then((r) => sendResponse({ ok: true, ...(r || {}) })).catch((e) => { HA.log("error", { type: msg.type, why: String(e.message || e).slice(0, 140) }); sendResponse({ ok: false, error: String(e.message || e) }); });
    return true;
  });

  /* ---------- resilience: a worker that woke up continues a search; a run is never continued by itself ---------- */
  async function resume() { await HA.engine.reset("توقف التشغيل (المتصفح أوقف الإضافة مؤقتاً) — اضغط ابدأ من جديد"); HA.agent?.resume?.(); const st = await HA.store.get("searchState", null); if (st?.running) loop(); else await ext.alarms.clear("ha-watch").catch(() => {}); }          // no search left: the minute alarm stops waking the browser (it logged «extension started» every minute)
  const MAIL_ALARM = 'ha-mail-signals';
  async function mailSchedule() {
    if ((await HA.store.get('settings',{})).mailWatch !== true) {
      await ext.alarms.clear(MAIL_ALARM); await HA.store.remove('mailCounts'); return;
    }
    if (!(await ext.alarms.get(MAIL_ALARM))) await ext.alarms.create(MAIL_ALARM,{delayInMinutes:1,periodInMinutes:15});
  }
  ext.storage.onChanged.addListener((c,area) => {
    if (area==='local' && c.settings && c.settings.oldValue?.mailWatch !== c.settings.newValue?.mailWatch) mailSchedule().catch(()=>{});
  });
  mailSchedule().catch(()=>{});
  ext.alarms.onAlarm.addListener(async (a) => {
    if (a.name === 'ha-watch') return resume();
    if (a.name !== MAIL_ALARM || (await HA.store.get('settings',{})).mailWatch !== true) return;
    const last=await HA.store.get('mailCounts',{});
    const hits=await HA.gmail.jobSignals().catch(()=>null);
    const prefs=await HA.store.get('settings',{});
    if (prefs.mailWatch!==true) return;
    if (!hits) return HA.store.set('mailCounts',{...last,error:true});
    const counts=HA.gmail.digest(prefs,hits,last.latest || 0);
    await HA.store.set('mailCounts',{...counts,at:Date.now()});
    if (last.at && counts.newCount) note('ha-mail-update','تحديثات التوظيف',`في Gmail ${counts.newCount} رسالة جديدة محتملة عن طلب أو مقابلة.`,false);
  });
  ext.runtime.onStartup?.addListener(startup);
  /* a NEW browser session: nothing starts by itself — every run still marked «running» is stopped (storage.session is emptied whenever the browser closes) */
  async function freshSession() { try { const s = ext.storage?.session; if (!s) return false; if ((await s.get("haAlive"))?.haAlive) return false; await s.set({ haAlive: Date.now() }); return true; } catch { return false; } }
  async function startup() {
    if (!(await (startup.fresh ||= freshSession()))) return resume();      // one answer per worker: onStartup and the load call never both decide
    const was = [];
    if (await HA.engine.reset("انقفل المتصفح وهو شغّال")) was.push("التقديم");
    if ((await HA.store.get("searchState", null))?.running) { was.push("البحث"); await stopSearch().catch(() => {}); }
    const ags = (await HA.agent?.active?.()) || []; if (ags.length) { was.push("الوكيل"); for (const ag of ags) await HA.agent?.stop?.("انقفل المتصفح وهو شغّال", ag.id).catch(() => {}); }
    if (!was.length) return;
    HA.devlog?.auto("warn", `browser started with a run still marked running (${was.join(", ")}) → stopped, nothing continues by itself`);
    note("ha-restart", "وقّفنا التشغيل", `انقفل المتصفح و${was.join(" و")} كان شغّال. ما نكمل لحالنا — اضغط «ابدأ» إذا تبي تكمل.`, false);
  }
  startup();
})(globalThis);