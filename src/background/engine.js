/* The apply engine (v3). Sites run SIDE BY SIDE: one worker per site (settings.apply.slots, «إعدادات متقدمة»), each in its own work tab, each taking
   one site's jobs one after another — a slow or blocked site (Jadarat waiting for a sign-in) never holds up the others. When a worker's site has no
   jobs left, the next site waiting takes its slot. The person watches all of them in one tab: app/monitor.html (2x2). With 1 slot it is the old
   single visible work tab. For each job:
     1) open the job in the work tab and read its text (the CV keywords come from it);
     2) a copy of the CV for this job (only from what the CV already says — lib/cvtailor.js);
     3) the site's script (lib/apply.js) presses «Apply» and fills the form;
     4) whatever the script could not finish, the smart agent (background/agent.js) continues IN THE SAME TAB, step by step: look → decide → act → look again;
     5) sign-in / captcha / a question only the person can answer: the program's bar on the page waits for him («كمّلت / تخطّ»).
   A job counts as applied only with proof: the page's own confirmation, or the job page saying «applied» when it is opened again.
   The simulation (sim) runs the same thing on every job it is given (no filter) and stops before every final submit; nothing is recorded in «طلباتي». */
(function (g) {
  const HA = g.HA, ext = HA.ext;
  const KEY = "runState";
  const FX_FILES = ["lib/util.js", "lib/guard.js", "lib/facts.js", "lib/autofill.js", "content/fx.js", "content/agent.js"];
  const PNAME = HA.PNAME || {};
  const LOGIN_URL = { linkedin: "https://www.linkedin.com/login", bayt: "https://www.bayt.com/en/login/", jadarat: "https://jadarat.sa/UserTypeSelection#ha-seeker", naukrigulf: "https://www.naukrigulf.com/jobseeker/login", indeed: "https://secure.indeed.com/auth" };
  const HOST_RE = { linkedin: /(^|\.)linkedin\.com$/, bayt: /(^|\.)bayt\.com$/, jadarat: /(^|\.)jadarat\.sa$/, gulftalent: /(^|\.)gulftalent\.com$/, naukrigulf: /(^|\.)naukrigulf\.com$/, indeed: /(^|\.)indeed\.com$/ };
  /* the script stopped for one of these: the agent goes on from the same page */
  const TO_AGENT = new Set(["questions", "site_error", "no_apply_button", "no_apply_response", "no_button", "no_form", "no_modal", "validation", "selfheal", "too_many_steps", "external", "external_li"]);
  const DONE_STATES = ["applied", "interview", "offer", "replied"];
  const get = () => HA.store.get(KEY, null);
  const patch = (p) => HA.store.patch(KEY, (s) => ({ ...(s || {}), ...p }), {});
  const clip = (s, n) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);
  const hostOf = (u) => { try { return new URL(u).hostname; } catch { return ""; } };
  const platformOf = (u) => { const h = hostOf(u); return Object.keys(HOST_RE).find((k) => HOST_RE[k].test(h)) || null; };
  const log = (lvl, msg, job, extra = {}) => HA.devlog?.apply(lvl, msg, { url: job?.url, job: job?.title, ...extra });
  let running = null;
  const waiters = new Map();                          // qid → resolve (one per slot waiting for the person)
  const cancel = new Set();                           // slot numbers whose current job the person skipped («تخطّي» on the monitor)
  const claimed = new Set();                          // company + role being applied to right now (two sites can list the same job)
  const parallel = (s) => (s?.slots?.length || 1) > 1;
  /* a slot's state for the monitor; when it starts waiting for the person («يحتاجك») the person is taken to that site's tab, and back to the monitor when it is done */
  async function setSlot(i, p) {
    let was = null;
    await HA.store.patch(KEY, (s) => { if (!s?.slots?.[i]) return s; const o = s.slots[i]; was = !!o.wait; if (p.msg && p.msg !== o.msg) o.feed = [...(o.feed || []), { at: Date.now(), t: p.msg }].slice(-8); Object.assign(o, p, { at: Date.now() }); return s; }, {});
    if (was === null || !("wait" in p) || !!p.wait === was) return;
    if (p.wait) { const s = await get(), t = s?.slots?.[i]?.tabId; if (t != null && !(s.slots || []).some((x, k) => k !== i && x.wait && x.shown)) { await HA.store.patch(KEY, (x) => { if (x?.slots?.[i]) x.slots[i].shown = true; return x; }, {}); await front(t); } }
    else { await HA.store.patch(KEY, (x) => { if (x?.slots?.[i]) x.slots[i].shown = false; return x; }, {}); await nextOrMonitor(); }
  }
  /* after a «يحتاجك» step: the next site still waiting for the person, otherwise the monitor (and the work tabs fold away again) */
  async function nextOrMonitor() {
    const s = await get(); if (!s?.slots) return;
    const k = s.slots.findIndex((x) => x.wait && x.tabId != null);
    if (k >= 0) { await HA.store.patch(KEY, (x) => { x.slots[k].shown = true; return x; }, {}); return front(s.slots[k].tabId); }
    if (windowed(s)) return;                                                   // own windows: they stay on top where the person sees them
    if (s.monitorTab != null && (await ext.tabs.get(s.monitorTab).catch(() => null))) await front(s.monitorTab);
    await fold(true);
  }
  /* the work tabs live in ONE tab group «مساعد التوظيف», folded, so the tab bar stays clean (Chrome / Edge; other browsers: plain tabs) */
  async function groupTab(tabId) {
    if (!ext.tabs.group || !ext.tabGroups) return;
    try {
      const s = await get(), t = await ext.tabs.get(tabId).catch(() => null);
      let gid = s?.groupId != null && (await ext.tabGroups.get(s.groupId).catch(() => null)) ? s.groupId : null;
      /* a group «مساعد التوظيف» from an earlier run still open in this window is used again — a new one each run piled up in the browser's saved-groups bar */
      if (gid == null && t) { const old = (await ext.tabGroups.query({ windowId: t.windowId, title: "مساعد التوظيف" }).catch(() => []))[0]; if (old) { gid = old.id; await patch({ groupId: gid }); } }
      const id = await ext.tabs.group(gid != null ? { tabIds: [tabId], groupId: gid } : { tabIds: [tabId] });
      if (gid == null) { await patch({ groupId: id }); await ext.tabGroups.update(id, { title: "مساعد التوظيف", color: "green", collapsed: true }); }
    } catch { /* the window does not allow groups */ }
  }
  async function fold(on) { const s = await get(); if (s?.groupId == null || !ext.tabGroups) return; try { await ext.tabGroups.update(s.groupId, { collapsed: !!on }); } catch { /* the group is gone, or its tab is in front */ } }

  const alive = async (id) => { const s = await get(); return !!s?.running && s.id === id; };
  const setResult = (id, r, runId) => HA.store.patch(KEY, (s) => (runId && s.id !== runId ? s : { ...s, results: { ...(s.results || {}), [id]: r } }), {});          // a job that ends late never writes into a newer run

  /* ---------- the work tab ---------- */
  const loadDone = (tabId, ms = 35000) => new Promise((res) => {
    const l = (id, ch) => { if (id === tabId && ch.status === "complete") done(); };
    const to = setTimeout(done, ms);
    function done() { clearTimeout(to); ext.tabs.onUpdated.removeListener(l); res(); }
    ext.tabs.onUpdated.addListener(l);
  });
  /* slot i's tab (slot 0 = the single work tab of a one-slot run, shown in front; side-by-side workers stay in the background, watched on the monitor) */
  async function workTab(i = 0) {
    const s = await get(), id = s?.slots?.[i]?.tabId ?? (i === 0 ? s?.tabId : null);
    if (id != null) { const t = await ext.tabs.get(id).catch(() => null); if (t) return t; }
    const app = (await ext.tabs.query({ url: ext.runtime.getURL("app/*") }).catch(() => []))[0];
    if (parallel(s) && s.windows && ext.windows?.create) { const t = await paneWindow(i, s.slots.length, ext.runtime.getURL("app/wait.html")); if (t) { await setSlot(i, { tabId: t.id }); return t; } }
    const t = await ext.tabs.create({ url: ext.runtime.getURL("app/wait.html"), active: !parallel(s), ...(app ? { windowId: app.windowId, index: app.index + 1 + i } : await inHome()) });
    if (s?.slots?.[i]) await setSlot(i, { tabId: t.id }); else await patch({ tabId: t.id });
    if (parallel(s)) await groupTab(t.id);
    if (s?.live) await liveOn(t.id);
    return t;
  }
  /* the person's own browser window: every tab the program opens goes there (never a new window) — the window of the program's page, else the last
     normal window he used (a popup window left from an earlier run does not count) */
  HA.homeWin = async () => {
    const app = (await ext.tabs.query({ url: ext.runtime.getURL("app/*") }).catch(() => []))
      .map(async (t) => ({ t, w: await ext.windows.get(t.windowId).catch(() => null) }));
    for (const x of await Promise.all(app)) if (x.w?.type === "normal") return x.w.id;
    const w = await ext.windows.getLastFocused({ windowTypes: ["normal"] }).catch(() => null);
    return w?.type === "normal" ? w.id : undefined;
  };
  const inHome = async () => { const id = await HA.homeWin(); return id != null ? { windowId: id } : {}; };
  /* side by side: every worker gets its OWN small window, tiled over the screen (1 = full, 2 = halves, 3-4 = quarters), so the person watches all of them
     live — and a page in a visible window keeps drawing (Jadarat's list draws nothing in a background tab). The windows open without taking the focus. */
  async function screenBox() {
    const w = await ext.windows.getLastFocused().catch(() => null) || (await ext.windows.getAll().catch(() => []))[0];
    return { left: w?.left ?? 0, top: w?.top ?? 0, width: Math.max(800, w?.width ?? 1280), height: Math.max(600, w?.height ?? 800) };
  }
  function tile(i, n, b) {
    const cols = n > 1 ? 2 : 1, rows = n > 2 ? 2 : 1, w = Math.floor(b.width / cols), h = Math.floor(b.height / rows);
    return { left: b.left + (i % cols) * w, top: b.top + Math.floor(i / cols) * h, width: w, height: h };
  }
  async function paneWindow(i, n, url, tabId) {
    try {
      const st = await get(), b = st?.screen || await screenBox(); if (!st?.screen) await patch({ screen: b });
      const base = { ...(tabId != null ? { tabId } : { url }), type: "popup", focused: false };          // popup: no tab strip / bookmarks bar — the page gets the space
      /* the browser refuses bounds that are not half on the screen («Bounds must be at least 50% within visible screen space»): then a window of its own size */
      const win = await ext.windows.create({ ...base, ...tile(i, n, b) }).catch(() => ext.windows.create(base));
      const t = win.tabs?.[0] || (await ext.tabs.query({ windowId: win.id }))[0];
      await setSlot(i, { windowId: win.id }); if (t) await zoomFit(t.id); return t;
    } catch (e) { log("warn", `own window failed: ${clip(e.message || e, 120)} — a background tab instead`, null); return null; }
  }
  /* the page drawn smaller in its quarter, so the person sees the whole form, not a strip of it: the zoom follows the window's size (a 1300 × 900 page fits),
     only in THIS tab (scope per-tab: the person's own zoom for the site is untouched) — and per-tab zoom resets on every page load, so it is set again */
  async function zoomFit(tabId) {
    try {
      const t = await ext.tabs.get(tabId), w = await ext.windows.get(t.windowId);
      const f = Math.max(0.5, Math.min(1, Math.round(Math.min((w.width || 1300) / 1300, (w.height || 900) / 900) * 20) / 20));
      await ext.tabs.setZoomSettings(tabId, { mode: "automatic", scope: "per-tab" }); await ext.tabs.setZoom(tabId, f);
    } catch { /* closed, or a page the browser will not zoom */ }
  }
  ext.tabs.onUpdated?.addListener(async (tabId, ch) => { if (ch.status !== "loading" && ch.status !== "complete") return; const s = await get(); if (s?.running && (s.slots || []).some((x) => x.tabId === tabId && x.windowId != null)) zoomFit(tabId); });
  const windowed = (s) => parallel(s) && (s?.slots || []).some((x) => x.windowId != null);
  /* a live picture of every worker's window on the monitor — only when the person allowed «all sites» (captureVisibleTab needs <all_urls>; checked 2026-12-19:
     jadarat.sa in host_permissions is not enough). Without it the pane says the page is in its window. */
  async function shootAll() {
    const s = await get(); if (!s?.running || !s.slots) return;
    if (s.live) return Promise.all(s.slots.filter(x => x.tabId != null).map(x => paneShot(x.i).catch(() => null)));
    for (const x of s.slots) if (x.tabId != null) { await paneShot(x.i); await HA.sleep(600); }
  }
  async function go(tabId, url, show) {
    /* the tab already shows this page (only the #part differs, or nothing): the browser would just jump inside it — no load, no page script,
       and the job then waits out its whole time limit (seen with a Jadarat ad retried in front). Such a page is reloaded instead. */
    const cur = (await ext.tabs.get(tabId).catch(() => null))?.url || "", base = (u) => String(u).split("#")[0];
    const same = !!cur && base(cur) === base(url);
    if (same && cur !== url) { await ext.tabs.update(tabId, show === false ? { url } : { url, active: true }).catch(() => {}); await HA.sleep(400); }          // checked 2026-12-18: an identical / #-only address keeps the same document
    else if (same && show !== false) await ext.tabs.update(tabId, { active: true }).catch(() => {});
    const wait = loadDone(tabId);
    if (same) await ext.tabs.reload(tabId);
    else await ext.tabs.update(tabId, show === false ? { url } : { url, active: true });
    await wait; await HA.sleep(1200);
  }
  async function front(tabId) { try { const t = await ext.tabs.update(tabId, { active: true }); await ext.windows.update(t.windowId, { focused: true }); } catch { /* closed */ } }

  /* ---------- the program's bar on the page (content/fx.js, through content/agent.js) ---------- */
  async function inject(tabId) {
    try { const p = await ext.tabs.sendMessage(tabId, { type: "agent:ping" }); if (p?.ok) return true; } catch { /* not there yet */ }
    try { await ext.scripting.executeScript({ target: { tabId }, files: FX_FILES }); return true; } catch { return false; }
  }
  async function bar(tabId, o) {
    if (!(await inject(tabId))) return false;
    const s = await get(), n = s ? Object.keys(s.results || {}).length + 1 : 0, of = s?.queue?.length || 0;      // (all sites together)
    try { await ext.tabs.sendMessage(tabId, { type: "fx:panel", panel: { title: (s?.sim ? "محاكاة" : "مساعد التوظيف") + (of ? ` — ${Math.min(n, of)} من ${of}` : ""), tone: "run", ...o } }); return true; } catch { return false; }
  }
  /* waits for the person's answer on the bar (re-drawn when the page reloads), or `stopWhen()` becoming true, or the time limit */
  async function askPerson(tabId, ui, { ms, stopWhen, runId } = {}) {
    const qid = "eng:" + HA.uid();
    const answer = new Promise((res) => { waiters.set(qid, res); });
    let got = null; answer.then((a) => { got = a; });
    let lastUrl = "";
    for (const t0 = Date.now(); Date.now() - t0 < ms;) {
      if (got) break;
      if (!(await alive(runId))) { got = "stopped"; break; }
      const t = await ext.tabs.get(tabId).catch(() => null);
      if (!t) { got = "closed"; break; }
      { const si = (await get())?.slots?.findIndex((x) => x.tabId === tabId); if (si >= 0 && cancel.has(si)) { got = "skip"; break; } }      // «تخطّي» on the monitor
      if (t.url !== lastUrl && t.status === "complete") { lastUrl = t.url; await bar(tabId, { tone: "idle", qid, ...ui }); }
      if (stopWhen && (await stopWhen(t))) { got = "done"; break; }
      await HA.sleep(2500);
    }
    waiters.delete(qid);
    return got || "timeout";
  }
  function answer({ qid, answer: a }) { const r = waiters.get(qid); if (r) { waiters.delete(qid); r(a); } return {}; }

  /* ---------- sign-in: in the work tab itself; noticed by itself once the person is in ---------- */
  async function signedIn(tabId, pl) {
    try { const r = await ext.tabs.sendMessage(tabId, { type: "ha:probe" }); if (r?.ready) return !!r.loggedIn; } catch { /* no helper on this page */ }
    const t = await ext.tabs.get(tabId).catch(() => null);
    return !!(t && HA.signin?.urlSaysIn?.(pl, t.url));
  }
  async function signIn(pl, tab, job, s) {
    if (!LOGIN_URL[pl]) return false;
    log("warn", `sign-in: ${PNAME[pl] || pl} is signed out → its sign-in page is open in the work tab`, job);
    await go(tab.id, LOGIN_URL[pl], !parallel(s)); if (!parallel(s)) await front(tab.id);
    const a = await askPerson(tab.id, { status: `سجّل دخولك في ${PNAME[pl] || pl}`, body: "سجّل دخولك بنفسك في هذي الصفحة — أول ما تدخل نكمل لحالنا. (ما نكتب كلمات المرور ولا الرموز)", buttons: [{ id: "done", label: "سجّلت، كمّل", primary: true }, { id: "skip", label: "تخطّ" }] },
      { ms: (s.sim ? 6 : 15) * 60e3, runId: s.id, stopWhen: async (t) => HOST_RE[pl]?.test(hostOf(t.url)) && !/login|signin|auth|UserTypeSelection/i.test(t.url) && (await signedIn(t.id, pl)) });
    if (a === "done") { await HA.store.patch("accounts", (m) => ({ ...m, [pl]: { ...(m[pl] || {}), loggedIn: true, why: "", at: Date.now() } }), {}); log("info", `signed in on ${PNAME[pl] || pl} → the application goes on`, job); return true; }
    return false;
  }

  /* before the first job: every site of this run that needs an account (LinkedIn, Jadarat, Bayt, …) is checked once — open one of its jobs, see if the
     person is signed in, and if not, the sign-in page waits for him now, not in the middle of the run. A site he does not sign in to: its jobs wait for him */
  async function preflight(runId) {
    const s = await get(), jobs = await HA.store.get("jobs", {}), by = {};
    for (const id of s.queue) { const j = jobs[id]; if (j && LOGIN_URL[j.source] && !by[j.source] && !s.results?.[id]) by[j.source] = j; }
    for (const [pl, job] of Object.entries(by)) {
      if (!(await alive(runId))) return;
      await patch({ msg: `نتأكد إنك مسجّل دخول في ${PNAME[pl] || pl}…` });
      const tab = await workTab(0); await go(tab.id, openUrl(job)); await front(tab.id);
      let inNow = false; for (let i = 0; i < 6 && !inNow; i++) { if (i) await HA.sleep(2000); inNow = await signedIn(tab.id, pl); }      // a page still drawing its header reads as signed out: ~10 s before deciding
      if (inNow) { log("info", `sign-in check: ${PNAME[pl] || pl} → signed in`, job); continue; }
      if (await signIn(pl, tab, job, { ...s, slots: null })) continue;      // the sign-in check is in front of the person, one site at a time
      if (!(await alive(runId))) return;
      log("warn", `sign-in check: ${PNAME[pl] || pl} → still signed out — its jobs wait for you`, job);
      for (const id of s.queue) if (jobs[id]?.source === pl) await setResult(id, { status: "needs_user", k: "wait", text: `سجّل دخولك في ${PNAME[pl] || pl} ثم أعد التشغيل`, reason: "login", via: "script", steps: [], ms: 0, site: pl, title: jobs[id].title, company: jobs[id].company, url: jobs[id].url, at: Date.now() });
    }
  }

  /* ---------- 1) the job's own text, for the CV keywords ---------- */
  /* a title our list reader took from a badge / help link instead of the job («How promoted jobs are ranked», «Promoted») is put right from the job page */
  const BAD_TITLE = /^(how promoted jobs are ranked|promoted( by hirer)?|viewed|easy apply|actively reviewing|be an early applicant|كيف يتم ترتيب الوظائف المروّ?جة|مُ?روَّ?ج)$/i;
  async function fixTitle(job, tabId) {
    if (!BAD_TITLE.test(String(job.title || "").trim())) return job;
    try {
      const [r] = await ext.scripting.executeScript({ target: { tabId }, func: () => { const h = [...document.querySelectorAll("h1")].map((x) => (x.innerText || "").trim()).find((x) => x && x.length < 160); return h || String(document.title || "").split(/\s[|\-–]\s/)[0].trim(); } });
      const t = String(r?.result || "").replace(/\s+/g, " ").trim();
      if (!t || BAD_TITLE.test(t) || /^(linkedin|jobs?)$/i.test(t)) return job;
      await HA.store.patch("jobs", (all) => { if (all[job.id]) all[job.id].title = t; return all; }, {});
      log("info", `fixed the job title from its page: «${clip(job.title, 40)}» → «${clip(t, 60)}»`, { ...job, title: t });
      return { ...job, title: t };
    } catch { return job; }
  }
  async function readJob(job, tabId) {
    job = await fixTitle(job, tabId);
    if (String(job.description || "").length > 300 || /#ha-j=/.test(openUrl(job))) return job;          // a Jadarat list page is not the ad's own text
    try {
      const [r] = await ext.scripting.executeScript({ target: { tabId }, func: () => { const m = document.querySelector("main, [role=main], article") || document.body; return (m.innerText || "").replace(/\n{3,}/g, "\n\n").slice(0, 8000); } });
      const text = String(r?.result || "");
      if (text.length > 200) { await HA.store.patch("jobs", (all) => { if (all[job.id]) all[job.id].description = text; return all; }, {}); return { ...job, description: text }; }
    } catch { /* no access to this page */ }
    return job;
  }

  /* a job page that opens the company's site in a NEW tab (target=_blank / window.open): that page comes into the work tab instead, and the step waiting on it ends */
  const popped = new Map();            // work tab id → the company page it opened in a new tab
  const workTabs = (s) => [s?.tabId, ...(s?.slots || []).map((x) => x.tabId)].filter((x) => x != null);
  ext.tabs.onCreated?.addListener(async (t) => {
    let opener = t.openerTabId;
    if (opener == null) opener = (await ext.tabs.get(t.id).catch(() => null))?.openerTabId;          // some new tabs carry the opener only on the tab itself, not in the event
    const s = await get(); if (!s?.running || opener == null || !workTabs(s).includes(opener)) return;
    t = { ...t, openerTabId: opener };
    let url = t.pendingUrl || t.url || "";
    for (let i = 0; i < 20 && !/^https?:/i.test(url); i++) { await HA.sleep(500); const x = await ext.tabs.get(t.id).catch(() => null); if (!x) return; url = x.pendingUrl || x.url || ""; }
    if (!/^https?:/i.test(url)) return;
    try { const u = new URL(url); if (/(^|\.)linkedin\.com$/i.test(u.hostname) && /\/safety\/go|\/redir\//.test(u.pathname) && /^https?:/i.test(u.searchParams.get("url") || "")) url = u.searchParams.get("url"); } catch { /* keep it */ }          // LinkedIn's «leaving LinkedIn» wrapper → the company's real address
    await ext.tabs.remove(t.id).catch(() => {});
    popped.set(t.openerTabId, url); log("info", `the job page opened ${hostOf(url)} in a new tab — it comes into the work tab`, null);
  });

  /* ---------- 2) the site's script ---------- */
  const REVIEW_MS = 15 * 60e3;          // the same limit as reviewGate in lib/apply.js
  /* a press was made and its result is not known → «unconfirmed», never tried again by itself */
  const UNSURE = new Set(["timeout", "no_apply_response", "no_form", "no_button", "no_apply_button", "unconfirmed", "stopped", "skipped", "failed"]);
  const ON_PAGE = new Set(["no_apply_response", "no_form", "no_button", "no_apply_button"]);
  /* since = when the agent took over (0 for the script) */
  async function settled(job, s, res, since = 0) {
    if (s.sim || ["submitted", "already"].includes(res.status)) return res;
    const mk = (await HA.store.get("sentMarks", {}))[job.id]; if (!mk || mk.run !== s.id) return res;
    if (since ? mk.at < since : res.after) return res;          // the site went on to another step after that button. The mark stays, and every further send is his to approve (review in one())
    if (mk.kind !== "final" && !since && res.status !== "failed" && !res.thanked) {          // thanked = the page already had words of a sent application (a survey can follow them)
      if (!UNSURE.has(res.reason || res.status)) { await HA.core.clearSent(job.id, true); return res; }          // the site answered with something else (a sign-in, a form): that first «Apply» sent nothing
      if (!s.auto && ON_PAGE.has(res.reason)) return res;          // the agent looks at the page; it sends nothing without him
    }
    return { ...res, status: "needs_user", reason: "unconfirmed", trace: [...(res.trace || []), "انضغط زر ممكن يرسل وما شفنا تأكيد — تأكد من الموقع قبل أي محاولة ثانية"] };
  }
  const script = async (job, tab, s, slot, review) => settled(job, s, await script0(job, tab, s, slot, review));
  const agent = async (job, tab, s, hint, slot, review) => { const at = Date.now(); return settled(job, s, await agent0(job, tab, s, hint, slot, review), at); };
  async function script0(job, tab, s, slot = 0, review = false) {
    const taskId = HA.uid(); popped.delete(tab.id);
    await HA.store.patch("applyTasks", (m) => { m[taskId] = { taskId, id: job.id, tabId: tab.id, job: { id: job.id, url: job.url, title: job.title, company: job.company, source: job.source }, dryRun: !!s.sim, runId: s.id, tailor: !!s.tailor, review, hops: 0, startedAt: Date.now() }; return m; }, {});
    /* the coloured frame shows the person the program is working here — for the site scripts (LinkedIn Easy Apply, Bayt, Jadarat) too, not only the AI agent */
    const frame = async (on) => { if (((await HA.store.get("settings", {})).agent?.fx || {}).frame === false) return; if (on && !(await inject(tab.id))) return; try { await ext.tabs.sendMessage(tab.id, { type: "fx:frame", on }); } catch { /* the page is reloading */ } };
    await frame(true);
    try { await ext.tabs.sendMessage(tab.id, { type: "apply:kick" }); } catch { /* the page polls by itself when it loads */ }
    let result = null, limit = 240e3, looking = false, said = "";          // while the review panel waits for the person, the 4 minutes do not count
    for (const t0 = Date.now(); Date.now() - t0 < limit;) {
      await HA.sleep(1000);
      const task = (await HA.store.get("applyTasks", {}))[taskId];
      if (!task && !(await alive(s.id))) { result = { status: "stopped", trace: [] }; break; }
      if (!task) break;
      if (task.result) { result = task.result; break; }
      if (popped.has(tab.id)) { result = { status: "needs_user", reason: "external", url: popped.get(tab.id), trace: ["الوظيفة فتحت موقع الشركة في تبويب جديد — نكمّل فيه هنا"] }; popped.delete(tab.id); break; }
      if (!(await alive(s.id))) { result = { status: "stopped", trace: [] }; break; }
      if (cancel.has(slot)) { result = { status: "skipped", trace: ["تخطّيتها من شاشة المتابعة"] }; break; }
      if (task.step && task.step !== said) { said = task.step; if (said.startsWith("⏳")) limit = Math.max(limit, Date.now() - t0 + 180e3); const w = task.step.startsWith("🧐"); if (w && !looking) limit = Date.now() - t0 + REVIEW_MS + 60e3; else if (!w && looking) limit = Date.now() - t0 + 240e3; await setSlot(slot, { msg: clip(task.step, 80), ...(w !== looking ? { wait: w } : {}) }); looking = w; }
    }
    await HA.store.patch("applyTasks", (m) => { delete m[taskId]; return m; }, {});
    if (!result || ["stopped", "skipped"].includes(result.status)) {          // the page may still be working or showing the review panel: end it there too
      try { await ext.tabs.sendMessage(tab.id, { type: "apply:stop" }); } catch { /* the page is gone */ }
    }
    await frame(false);
    await keepDetail(job, tab.id);
    return result || { status: "needs_user", reason: "timeout", trace: ["ما رد السكربت خلال 4 دقائق"] };
  }

  /* a Jadarat ad kept as «#ha-j=» is reached through its list (search → card → «التفاصيل»), slow in a background tab. Once its real /JobDetails page
     is open, that address is kept (the same for every visitor — checked 2026-12-17): the next try, or the next run, opens it straight away */
  const openUrl = (job) => job.detailUrl || job.url;
  async function keepDetail(job, tabId) {
    if (!/#ha-j=/.test(job.url || "") || job.detailUrl) return;
    const t = await ext.tabs.get(tabId).catch(() => null), u = t?.url || "";
    if (!/^https:\/\/(www\.)?jadarat\.sa\/JobDetails\?[^#]*Param=/i.test(u)) return;
    job.detailUrl = u;
    await HA.store.patch("jobs", (all) => { if (all[job.id]) all[job.id].detailUrl = u; return all; }, {});
    log("info", "جدارات: حفظنا رابط صفحة الإعلان — المرة الجاية تنفتح مباشرة بدون البحث في القائمة", job);
  }

  /* ---------- 3) the smart agent, in the same tab ---------- */
  const histLine = (h) => (h.t === "ask_user" ? `سؤال: ${clip(h.q, 60)} ← ${clip(h.a, 40)}` : `${h.t}${h.label ? " «" + clip(h.label, 40) + "»" : ""}${h.res ? " — " + clip(h.res, 70) : ""}`);
  async function agent0(job, tab, s, hint, slot = 0, review = false) {
    if (!HA.ai.agentReady(await HA.ai.cfg())) return { status: "needs_user", reason: "no_ai", trace: ["المزوّد المختار مو مفعّل. اختر المساعد المدمج من الإعدادات أو فعّل المزوّد."] };
    const t = await ext.tabs.get(tab.id).catch(() => null); if (!t) return { status: "stopped", trace: [] };
    const pl = platformOf(t.url);
    let runId;
    try { runId = (await HA.agent.start({ url: t.url, tabId: tab.id, jobId: job.id, hint, engine: { dry: !!s.sim, auto: !!s.auto && !review, tailor: !!s.tailor, account: pl ? "has" : null } }))?.runId; }
    catch (e) { return { status: "failed", reason: clip(e.message || e, 140), trace: [] }; }
    const watch = {};
    let run = null, since = 0, said = "", open = null;
    for (;;) {
      await HA.sleep(1500);
      run = await HA.agent.getRun(runId);
      if (!run || run.stage === "done") break;
      if (popped.has(tab.id)) { const u = popped.get(tab.id); popped.delete(tab.id); await go(tab.id, u, !parallel(s)); }          // the agent pressed «Apply» and the site opened in a new tab: it continues here
      if (!(await alive(s.id))) { await HA.agent.stop("أوقفت التشغيل", runId); break; }
      if (cancel.has(slot)) { await HA.agent.stop("تخطّيتها", runId); run = await HA.agent.getRun(runId); return { status: "skipped", via: "agent", trace: ["تخطّيتها من شاشة المتابعة"] }; }
      if (s.sim && HA.agent.simExpired(watch, run)) {
        const reason = "ما تغيّرت خطوة المحاكاة خلال ٣ دقائق — يحتاج مراجعة يدوية";
        await HA.agent.stop(reason, runId);
        return { status: "needs_user", via: "agent", reason, trace: [reason] };
      }
      const now = run.waiting ? "⏸ يحتاجك: " + clip(run.lastPanel?.status || "خطوة منك", 70) : clip(run.lastPanel?.status || run.history?.at(-1)?.label || "", 80);
      if (now && now !== said) { said = now; await setSlot(slot, { msg: now, wait: !!run.waiting }); }
      if (run.waiting) { open = run.waiting; since ||= Date.now(); if (Date.now() - since > (s.sim ? 5 : 15) * 60e3) { await HA.agent.park("انتظرناك وقت طويل", runId); } }
      else { since = 0; open = null; }
    }
    run = (await HA.agent.getRun(runId)) || run;
    const st = run?.result?.status, why = clip(run?.result?.summary || st || "", 200), trace = (run?.history || []).slice(-25).map(histLine), answers = run?.answers || [];
    if (st === "submitted") return { status: "submitted", via: "agent", trace, answers };
    if (st === "closed") return { status: "closed", via: "agent", trace };
    if (st === "already") return { status: "already", via: "agent", trace };
    if (st === "ready_to_submit") return s.sim ? { status: "dry_run", via: "agent", trace, answers, simUsed: run.simUsed || [], simOwn: run.simOwn || [] } : { status: "needs_user", reason: "final", via: "agent", answers, trace: [...trace, why] };
    if (open?.kind === "confirm_submit") return { status: "needs_user", reason: "final", via: "agent", answers, trace };          // filled and ready, nobody pressed send
    if (open?.kind === "ask" && open.question) return { status: "needs_user", reason: "questions", via: "agent", trace, questions: [{ q: clip(open.question, 200), options: open.options || [], why: "ما لقينا جواب مؤكد في بياناتك" }] };
    if (st === "stopped") return { status: "stopped", via: "agent", trace };
    return { status: run?.waiting || st === "stuck" ? "needs_user" : "failed", reason: why || "agent", via: "agent", trace };
  }

  const fitStop = (ft, askToo) => ft.unmet.length ? { status: "needs_user", reason: "requirements", why: ft.unmet.map((u) => u.why).join("، "), questions: [] }
    : askToo && ft.unknown.length ? { status: "needs_user", reason: "fit_unknown", why: ft.unknown.map((u) => u.q).join(" • "), questions: ft.unknown } : null;
  /* ---------- one job ---------- */
  async function one(job, s, slot = 0) {
    /* a Jadarat ad reached through its list (no saved address yet) opens in FRONT even side by side: the list draws nothing in a background tab
       (checked 2026-12-18 in a test browser: hidden → «no search box» after 32 s; in front → the ad open in 19 s). Back to the monitor right after. */
    /* 2026-12-19: the list DOES draw in a background tab, only slowly (28–47 s, measured 4 times) — so it stays in the background with longer waits (lib/sites.js);
       the old 32 s limit gave up just before it drew. Only if that still fails does the retry below bring it in front. */
    const viaList = false;
    const t0 = Date.now(), steps = [], show = !parallel(s) || viaList, add = (x) => { for (const l of [].concat(x || [])) if (l) { steps.push(clip(l, 160)); setSlot(slot, { msg: clip(l, 80) }); } };
    const tab = await workTab(slot);
    await go(tab.id, openUrl(job), show); if (show) await front(tab.id);
    await bar(tab.id, { status: `نفتح الوظيفة: ${clip(job.title, 60)}`, body: [job.company, PNAME[job.source] || job.source].filter(Boolean).join(" — ") });
    add(`فتحنا الوظيفة (${PNAME[job.source] || job.source})`);
    job = await readJob(job, tab.id); let review = false;          // review = this one waits for the person even with automatic sending on
    /* the job's place read from its OWN page: a job saved with no location (a LinkedIn card read wrong) that the page shows in Dubai is not applied to.
       Only the short «·» meta lines near the top («Dubai, Dubai, United Arab Emirates · 3 days ago»), not the body text. */
    { const head = String(job.description || "").slice(0, 900).split(/\n/).map((x) => x.trim()).filter((x) => x && x.length < 140 && /·|•/.test(x)).map((x) => x.split(/[·•]/)[0].trim());
      if (!String(job.location || "").trim() && head.length && HA.places?.abroad?.(head[0])) { await HA.store.patch("jobs", (all) => { if (all[job.id]) all[job.id].location = head[0]; return all; }, {}); log("info", `skipped: the job page puts it outside Saudi Arabia (${clip(head[0], 60)})`, job); return { status: "skipped", reason: "abroad", trace: [`الوظيفة خارج السعودية (${clip(head[0], 50)})`] }; } }
    /* must-have requirements against what the person confirmed, his CV and projects (lib/facts.js). Not met → no application; not known → he is asked first.
       A simulation sends nothing: it only says what would have happened and goes on. */
    { const [cv0, pf, an, st0] = [await HA.store.get("cv", null), await HA.store.get("profile", null), await HA.getAnswers(), await HA.store.get("settings", {})], ft = HA.facts.fit(job.description || job.snippet, { cvText: cv0?.text, profile: pf || {}, answers: an }), stop = fitStop(ft, st0.apply?.reqCheck !== false);
      if (stop) { log("info", `requirements: ${stop.why}`, job); if (!s.sim) return { ...stop, ms: Date.now() - t0, steps: [...steps, stop.why] }; add("محاكاة فقط — في التقديم الحقيقي كنا نوقف هنا: " + stop.why); }
      if (ft.skipped && s.auto) { review = true; add("ما قدرنا نقرأ شروط الوظيفة كاملة — بنراجعها معك قبل الإرسال"); } }
    if (s.tailor) {
      await bar(tab.id, { status: "نجهّز نسخة من سيرتك لهذي الوظيفة…", body: "من محتوى سيرتك فقط — ما نضيف شي ما عندك." });
      const tl = await HA.cvtailor.forJob(job).catch(() => null);
      add(tl ? `جهّزنا نسخة من السيرة لهذي الوظيفة${tl.ats?.kw != null ? ` (تطابق الكلمات ${tl.ats.baseKw ?? "?"}% ← ${tl.ats.kw}%)` : ""}` : "السيرة الأصلية (ما قدرنا نجهّز نسخة لهذي الوظيفة)");
      await go(tab.id, openUrl(job), show);                         // the script starts from a freshly loaded job page
    }
    /* a company's own careers page has no site script: the agent applies there from the first step (after the trust check in background/agent.js) */
    let res = HOST_RE[job.source] ? await script(job, tab, s, slot, review) : { status: "needs_user", reason: "external", trace: [] }; review ||= !!res.pressed; add(res.trace);          // a button that may send was already pressed: whatever goes on from here waits for him, also with automatic sending
    log("info", `script: ${res.status}${res.reason ? " — " + res.reason : ""}`, job);
    if (viaList) await nextOrMonitor();
    if (res.status === "needs_user" && res.reason === "login") {
      await setSlot(slot, { msg: `⏸ يحتاجك: سجّل دخولك في ${PNAME[job.source] || job.source}`, wait: true });
      if (await signIn(job.source, tab, job, s)) { add("سجّلت دخولك — نعيد المحاولة"); await setSlot(slot, { wait: false }); await go(tab.id, openUrl(job), show); res = await script(job, tab, s, slot, review); review ||= !!res.pressed; add(res.trace); }
    }
    /* a site's script that got no answer in a background tab (side by side) gets ONE more try with its tab in front — some pages only act when shown */
    if (res.status === "needs_user" && ["timeout", "hidden"].includes(res.reason) && !show && (await alive(s.id))) {          // hidden: Jadarat's list draws nothing in a background tab
      add("ما ردّت الصفحة وهي في الخلفية — نعيدها والتبويب قدامك");
      log("warn", `background tab gave no answer → one retry in front (${PNAME[job.source] || job.source})`, job);
      await front(tab.id); await go(tab.id, openUrl(job)); res = await script(job, tab, s, slot, review); review ||= !!res.pressed; add(res.trace);
      await nextOrMonitor();
    }
    if (res.status === "needs_user" && res.reason === "captcha") {
      await setSlot(slot, { msg: "⏸ يحتاجك: تحقق «أنا لست روبوت» — افتح التبويب", wait: true });
      const a = await askPerson(tab.id, { status: "فيه تحقق «أنا لست روبوت»", body: "حلّه أنت في الصفحة ثم اضغط «كمّلت».", buttons: [{ id: "done", label: "كمّلت", primary: true }, { id: "skip", label: "تخطّ" }] }, { ms: (s.sim ? 4 : 10) * 60e3, runId: s.id });
      await setSlot(slot, { wait: false });
      if (a === "done") { add("حليت التحقق — نكمل"); res = await script(job, tab, s, slot, review); review ||= !!res.pressed; add(res.trace); }
    }
    const liPath = job.source === 'linkedin' ? (['external','external_li'].includes(res.reason) ? 'external' : res.liPath) : null;
    if (res.reason === "unconfirmed" || res.reason === "external_li") {
      res.status = "needs_user";
      add(res.reason === "unconfirmed" ? "ما ظهر تأكيد الإرسال — راجع الطلب يدويًا بدون إعادة الإرسال" : "التقديم الخارجي في LinkedIn معطّل");
    } else if ((res.status === "needs_user" && TO_AGENT.has(res.reason)) || res.status === "failed") {
      /* LinkedIn's «Apply» button opened the company's site in a NEW tab (no address in the page): wait for that tab (up to 10 s) so the agent starts ON the company's
         site — starting on LinkedIn would make it think the person already has an account there and skip the sign-up */
      if (res.reason === "external" && !res.url) for (let w = 0; w < 20 && !popped.has(tab.id); w++) await HA.sleep(500);
      if (res.reason === "external" && !res.url && popped.has(tab.id)) { res.url = popped.get(tab.id); popped.delete(tab.id); }
      if (res.url && /^https?:/i.test(res.url) && ["external", "external_li"].includes(res.reason)) { add(`التقديم على موقع الشركة: ${hostOf(res.url)}`); await go(tab.id, res.url, show); }
      await bar(tab.id, { status: "الوكيل الذكي يكمّل من هنا…", body: "يشوف الصفحة ويقرر خطوة بخطوة." });
      add("الوكيل الذكي يكمّل من نفس الصفحة");
      const hint = res.reason === "selfheal" || res.reason === "validation" ? clip((res.trace || []).slice(-4).join(" | "), 600) : "";
      const ag = await agent(job, tab, s, hint, slot, review); add(ag.trace); res = { ...ag, trace: steps };
      await keepDetail(job, tab.id);                                // the agent may have reached the Jadarat ad itself
    }
    if (liPath) {          // what the page really showed is kept on the job
      if (s.sim) res.liPath = liPath;
      await HA.store.patch("jobs", (all) => { if (all[job.id]) { all[job.id].liPath = liPath; all[job.id].easyApply = liPath === "easy"; } return all; }, {});
    }
    res.ms = Date.now() - t0; res.steps = steps.slice(-40);
    if (cancel.has(slot)) { cancel.delete(slot); if (res.reason !== "unconfirmed" && !["submitted", "already"].includes(res.status)) res.status = "skipped"; }
    if (s.sim && ["dry_run", "needs_user", "failed"].includes(res.status)) await shot(job.id, tab.id);
    return res;
  }
  /* the simulation keeps a picture of the page where each job stopped (this device only, never in the log) */
  async function shot(id, tabId) {
    try { const t = await ext.tabs.get(tabId); if (!t.active) return; await HA.store.set("simShot:" + id, { at: Date.now(), url: await ext.tabs.captureVisibleTab(t.windowId, { format: "jpeg", quality: 55 }) }); } catch { /* hidden / no access */ }
  }
  const verdict = (r, sim) => {
    if (r.status === "submitted" || r.status === "already") return { k: "sent", t: r.status === "already" ? "مقدّم عليها من قبل" : "✔ تم التقديم" };
    if (r.status === "dry_run") return { k: "ok", t: (r.entry ? "✔ وقفنا عند زر التقديم (ممكن يرسل بضغطة وحدة، فما ضغطناه)" : "✔ وصل لآخر خطوة (ما ضغطنا إرسال)") + (r.simUsed?.length ? ` — ${r.simUsed.length} سؤال تعبّى بقيمة تجريبية` : "") + (r.simOwn?.length ? ` — يبقى عليك: ${r.simOwn.join("، ")}` : "") };
    if (r.status === "closed" || (r.status !== "needs_user" && /\b404\b|no longer (accepting|available)|not (currently )?accepting applications|job (is )?(closed|expired|removed)|غير متاحة للتقديم|غير موجود|لم تعد متاح|انتهى التقديم|محذوف/i.test(r.reason || ""))) return { k: "skip", t: "الوظيفة مقفلة أو انحذفت" };      // a removed job is not a failure of the tool
    if (r.status === "stopped") return { k: "skip", t: "أوقفت التشغيل" };
    if (r.status === "skipped") return { k: "skip", t: r.reason === "abroad" ? "الوظيفة خارج السعودية" : "تخطّيتها" };
    if (r.status === "needs_user") return { k: "wait", t: "⏸ يحتاجك: " + (WHY[r.reason] || r.reason || "خطوة منك") };
    return { k: "fail", t: "✗ فشل: " + (r.reason || "سبب غير معروف") };
  };
  const WHY = { login: "تسجيل دخول", captcha: "تحقق «أنا لست روبوت»", questions: "أسئلة ما لقينا جوابها", final: "زر الإرسال ينتظرك", review_edit: "وقفته عشان تعدّل", cancelled: "ألغيت الإرسال", requirements: "شرط إلزامي ما ينطبق عليك", fit_unknown: "شروط نحتاج تأكيدك عليها", unconfirmed: "ما تأكدنا إن الطلب وصل", no_ai: "مفتاح الذكاء الاصطناعي", timeout: "ما رد الموقع", hidden: "الصفحة ما انرسمت بالخلفية", site_error: "صفحة خطأ من الموقع", daily_limit: "حد الموقع اليومي", scam: "موقع مشبوه" };

  /* applied before: the saved company + role list, and (for applications made before that list existed) «طلباتي» itself */
  async function roleSeen(rk, roles, apps, jobs, selfId, days) {
    const r = roles[rk], prev = (r?.list || (r ? [r] : [])).map((x) => ({ at: x.at, jobId: x.jobId, url: x.url }));
    for (const [jid, a] of Object.entries(apps)) if (jid !== selfId && DONE_STATES.includes(a?.status) && HA.guard.roleKey(a.company || jobs[jid]?.company, a.title || jobs[jid]?.title) === rk) prev.push({ at: a.appliedAt || a.at || 0, jobId: jid, url: a.url });
    const j = jobs[selfId] || {};
    const others = prev.filter(p => p.jobId !== selfId || !p.at);
    if (HA.guard.roleBlocked(others, { id: selfId, url: j.url, postedAt: j.postedAt || j.posted || j.date }, days)) return true;
    const previousAt = others.reduce((last, p) => Math.max(last, Number(p.at) || 0), 0);
    return previousAt > 0 && (await HA.native.call("dedupe", {previousAt, now:Date.now(), days}))?.blocked === true;
  }
  /* the public posting page of a LinkedIn job (no account, nothing sent), a short pause between pages */
  async function liPage(id, again = true) {
    const ac = new AbortController(), to = setTimeout(() => ac.abort(), 8000);
    try {
      const r = await fetch(`https://www.linkedin.com/jobs-guest/jobs/api/jobPosting/${id}`, { credentials: "omit", signal: ac.signal });
      if (r.status === 404 || r.status === 410) return "";
      if (r.ok) return await r.text();
      if (r.status !== 429 || !again) throw new Error("HTTP " + r.status);
    } finally { clearTimeout(to); await HA.sleep(700); }
    await HA.sleep(2500);                       // LinkedIn answers 429 now and then: wait, one more try
    return liPage(id, false);
  }
  /* ---------- the run ---------- */
  let starting = false;          // two quick presses on «ابدأ» never make two runs
  async function start(o) { if (starting) throw new Error("فيه تشغيل يبدأ الحين — انتظر لحظة."); starting = true; try { return await start0(o); } finally { starting = false; } }
  async function start0({ ids = [], sim = false, perSite = 3, slots, fromTab } = {}) {
    if ((await get())?.running && running) throw new Error("فيه تشغيل شغّال — أوقفه أو انتظره.");
    const [profile, cvFile, jobs, apps, settings] = [await HA.store.get("profile", null), await HA.store.get("cvFile", null), await HA.store.get("jobs", {}), await HA.store.get("apps", {}), await HA.store.get("settings", {})];
    if (!profile?.firstName || !cvFile) throw new Error("أكمل بياناتك وارفع سيرتك أولاً (ملفي).");
    if (!sim && !settings.auto?.consent) throw new Error("علّم مربع الموافقة في نافذة التقديم أولاً.");
    const ap = await HA.applySettings(), marks = await HA.store.get("sentMarks", {});
    let queue = [...new Set(ids)].filter((id) => jobs[id] && HOST_RE[jobs[id].source] && !DONE_STATES.includes(apps[id]?.status) && (ids.length === 1 || !(HA.guard.noBulk(apps[id]) || marks[id])) && ap.enabled[jobs[id].source] !== false);
    if (sim && !ids.length) {                                        // no choice: a few saved jobs from every switched-on site — no filter on field or place
      /* random picks (the person's choice 2026-12-19): each simulation tries different saved jobs instead of the same newest ones every time */
      const pool = Object.values(jobs); for (let k = pool.length - 1; k > 0; k--) { const r = Math.floor(Math.random() * (k + 1)); [pool[k], pool[r]] = [pool[r], pool[k]]; }
      const eligible = pool.filter(j => j?.id && !/^اختبار — /.test(j.title || "") && !/^(how promoted jobs are ranked|كيف يتم ترتيب الوظائف)/i.test(j.title || "") && !DONE_STATES.includes(apps[j.id]?.status) && ap.enabled[j.source] === true && HOST_RE[j.source] && !HA.places?.abroadJob?.(j));
      const external = settings.apply?.liExternal !== false;
      const kinds = await HA.liResolve(eligible, perSite, liPage, { external });
      if (Object.keys(kinds).length) {
        for (const j of eligible) if (kinds[j.id]) j.liPath = kinds[j.id];
        await HA.store.patch("jobs", (all) => { for (const [k, p] of Object.entries(kinds)) if (all[k]) { all[k].liPath = p; all[k].easyApply = p === "easy"; } return all; }, {});
      }
      log("info", `LinkedIn job types read: ${Object.values(kinds).filter((x) => x === "easy").length} Easy Apply, ${Object.values(kinds).filter((x) => x === "external").length} external`, null);
      queue = HA.simPick(eligible, perSite, settings.apply?.liExternal !== false).map(j => j.id);
    }
    if (!queue.length) throw new Error(sim ? "ما فيه وظائف محفوظة من المواقع المفعّلة — اضغط «ابحث عن وظائف» أول." : "ما فيه وظائف جديدة في الاختيار.");
    if (sim) for (const k of Object.keys(await ext.storage.local.get(null))) if (k.startsWith("simShot:")) await HA.store.remove(k);
    const id = HA.uid(), tailor = sim ? HA.ai.usable(await HA.ai.cfg()) : settings.auto?.tailorCv !== false && HA.ai.usable(await HA.ai.cfg());
    /* side by side: one worker per site, up to «عدد المواقع في نفس الوقت» (0 = all sites) */
    const sites = [...new Set(queue.map((x) => jobs[x].source))], n = HA.native.workers(sites.length, slots ?? settings.apply?.slots ?? 0, sim);
    { const old = await get(); for (const x of old?.slots || []) if (x.windowId != null) await ext.windows.remove(x.windowId).catch(() => {}); }
    for (let k = 0; k < Math.max(4, n, (await get())?.slots?.length || 0); k++) await HA.store.remove("paneShot:" + k);          // pictures of an earlier run never show in this one's panes          // windows left from an earlier «نوافذ» run
    /* side by side runs in background tabs (folded group) unless the person chose «أبي أشوف المواقع وهي تشتغل» (own windows) */
    const live = settings.apply?.live === true && !!(await ext.permissions.contains({ permissions: ["debugger"] }).catch(() => false));
    await HA.store.set(KEY, { id, running: true, sim: !!sim, auto: !sim && settings.apply?.autoSubmit === true, tailor, delaySeconds: settings.apply?.delaySeconds, windows: settings.apply?.windows === true, live, queue, results: {}, cur: null, tabId: null, startedAt: Date.now(), msg: "نبدأ…",
      slots: n > 1 ? Array.from({ length: n }, (_, i) => ({ i, site: null, tabId: null, jobId: null, title: "", msg: "ينتظر دوره…", feed: [], wait: false, done: 0, at: Date.now() })) : null, sitesLeft: sites });
    log("info", `${sim ? "simulation" : "apply run"} started: ${queue.length} jobs${sim ? " (stops before every final submit)" : ""}`, null, { sees: { queue: queue.map((x) => `${jobs[x].title} — ${jobs[x].source}`).slice(0, 40) } });
    cancel.clear(); claimed.clear();
    running = loop(id).finally(() => { running = null; });
    if (n > 1) await openMonitor(fromTab);
    return { started: true, count: queue.length, slots: n };
  }
  const OTHER_NATION = /\b(uae|emirati|qatari|kuwaiti|omani|bahraini|egyptian|jordanian|indian|filipino)s? nationals?( only)?\b|\bemirati(sation)?\b.{0,20}\b(only|national)|nationals? of the (uae|united arab emirates|state of qatar|kuwait|oman|bahrain)|للمواطنين (الإماراتيين|الاماراتيين|القطريين|الكويتيين|العمانيين|البحرينيين)|(إماراتي|اماراتي|قطري|كويتي|عماني|بحريني) الجنسية فقط/i;
  /* one job of the queue, in slot i: the company + role check, the application, the result */
  async function runJob(id, s, i) {
    if (!(await alive(s.id))) return;
    if ((await get()).results?.[id]) return;
    const job = (await HA.store.get("jobs", {}))[id]; if (!job) return;
    /* the same job title at the same company — applied before on any site, or already earlier in this run — is skipped */
    const rk = HA.guard.roleKey(job.company, job.title), cur = await get();
    const seen = rk && (claimed.has(rk) || await roleSeen(rk, await HA.store.get("appliedRoles", {}), await HA.store.get("apps", {}), await HA.store.get("jobs", {}), id, (await HA.store.get("settings", {})).apply?.roleCooldownDays ?? 180)
      || Object.entries(cur.results || {}).some(([jid, r]) => jid !== id && ["sent", "ok"].includes(r.k) && HA.guard.roleKey(r.company, r.title) === rk));
    if (seen || (rk && claimed.has(rk))) {
      const t = "تم التقديم مسبقاً على نفس المسمى في هذه الشركة";
      await setResult(id, { status: "skipped", k: "skip", text: t, reason: "same_role", via: "script", steps: [], ms: 0, site: job.source, title: job.title, company: job.company, url: job.url, at: Date.now() });
      log("info", `skipped: ${t} — ${clip(job.company, 40)} / ${clip(job.title, 60)}`, job);
      return;
    }
    /* a job only for another country's citizens («UAE Nationals Only», «Emirati National», «للمواطنين الإماراتيين») is skipped before anything is opened */
    if (OTHER_NATION.test(`${job.title} ${String(job.description || "").slice(0, 1500)}`)) {
      const t = "الوظيفة لمواطني دولة ثانية فقط";
      await setResult(id, { status: "skipped", k: "skip", text: t, reason: "nationality", via: "script", steps: [], ms: 0, site: job.source, title: job.title, company: job.company, url: job.url, at: Date.now() });
      log("info", `skipped: ${t} — ${clip(job.title, 70)}`, job);
      return;
    }
    /* Saudi Arabia only: a job located in another country (Dubai, Doha…, or a Bayt /uae/ address) is never opened */
    if (HA.places?.abroadJob?.(job)) {
      const t = "الوظيفة خارج السعودية";
      await setResult(id, { status: "skipped", k: "skip", text: t, reason: "abroad", via: "script", steps: [], ms: 0, site: job.source, title: job.title, company: job.company, url: job.url, at: Date.now() });
      log("info", `skipped: ${t} — ${clip(job.title, 70)}`, job);
      return;
    }
    if (rk) claimed.add(rk);
    const delay = Math.min(60, Math.max(0, Number(s.delaySeconds) || 0));
    if (delay) { await HA.sleep(delay * 1000); if (!(await alive(s.id))) return; }
    await patch({ cur: id, msg: `نقدّم: ${clip(job.title, 60)}` });
    await setSlot(i, { jobId: id, title: job.title, company: job.company || "", msg: "نفتح الوظيفة…", wait: false });
    let res;
    try { res = await one(job, await get(), i); } catch (e) { res = { status: "failed", reason: clip(e.message || e, 160), steps: [] }; }
    if (rk && res.reason !== "unconfirmed" && !["submitted", "already", "dry_run"].includes(res.status)) claimed.delete(rk);
    const v = verdict(res, s.sim);
    await setResult(id, { status: res.status, ...(res.liPath ? {liPath: res.liPath} : {}), k: v.k, text: v.t, reason: res.reason || "", via: res.via || "script", answers: (res.answers || []).slice(0, 40), steps: res.steps || [], ms: res.ms || 0, site: job.source, title: job.title, company: job.company, url: job.url, at: Date.now() }, s.id);
    if ((await get())?.id === s.id) await setSlot(i, { msg: v.t, wait: false, done: ((await get()).slots?.[i]?.done || 0) + 1 });
    log(v.k === "fail" ? "error" : v.k === "wait" ? "warn" : "info", `result: ${res.status}${res.reason ? " — " + res.reason : ""} (${Math.round((res.ms || 0) / 1000)} s)`, job);
    /* a filled form left for the person keeps its tab: the next job opens a new one */
    if (!s.sim && ["final", "review_edit", "manual"].includes(res.reason)) { const x = await get(); if (x?.slots?.[i]) await setSlot(i, { tabId: null }); else await patch({ tabId: null }); }
    if (!s.sim && !["stopped", "skipped"].includes(res.status)) await HA.core.recordApply(job, { ...res, trace: res.steps }, false);
  }
  async function loop(runId) {
    const ka = setInterval(() => ext.runtime.getPlatformInfo?.().catch(() => {}), 20000);          // the worker must not sleep in the middle of a job
    const cam = setInterval(() => shootAll().catch(() => {}), 5000);
    try {
      await preflight(runId);
      const s = await get(), jobs = await HA.store.get("jobs", {});
      if (!s.slots) { for (const id of s.queue) { if (!(await alive(runId))) return; await runJob(id, s, 0); } }
      else {
        /* the queue by site (in its order); each worker takes the next site that is left and applies to its jobs one by one */
        const bySite = new Map(); for (const id of s.queue) { const k = jobs[id]?.source || "?"; if (!bySite.has(k)) bySite.set(k, []); bySite.get(k).push(id); }
        const left = [...bySite.keys()];
        if (s.tabId != null) { await setSlot(0, { tabId: s.tabId }); if (s.windows && ext.windows?.create) await paneWindow(0, s.slots.length, null, s.tabId); else await groupTab(s.tabId); if (s.live) await liveOn(s.tabId); }          // the sign-in check's tab becomes slot 1's, moved into window 1
        await nextOrMonitor();                                                               // the sign-ins are done: the person watches the monitor
        const worker = async (i) => {
          for (let site; (site = left.shift());) {
            if (!(await alive(runId))) return;
            await HA.store.patch(KEY, (x) => ({ ...x, sitesLeft: [...left] }), {});
            await setSlot(i, { site, jobId: null, title: "", msg: `نبدأ ${PNAME[site] || site}: ${bySite.get(site).length} وظيفة`, wait: false });
            for (const id of bySite.get(site)) { if (!(await alive(runId))) return; await runJob(id, s, i); }
          }
          await setSlot(i, { site: null, jobId: null, title: "", company: "", msg: "خلص — ما بقى مواقع", wait: false, idle: true });
          const t = (await get())?.slots?.[i]?.tabId; if (t != null) { await ext.tabs.remove(t).catch(() => {}); await setSlot(i, { tabId: null }); }      // its sites are done: its tab closes
        };
        await Promise.allSettled(s.slots.map((_, i) => worker(i)));
      }
      const fin = await get(); if (!fin?.running || fin.id !== runId) return;
      const r = Object.values(fin.results || {}), n = (k) => r.filter((x) => x.k === k).length;
      const msg = fin.sim ? `انتهت المحاكاة: ${n("ok")} من ${r.length} وصلت لآخر خطوة` : `انتهينا: ${n("sent")} طلب مُرسل • ${n("wait")} ينتظرك • ${n("fail")} ما نجح`;
      await patch({ running: false, cur: null, msg, endedAt: Date.now() });
      HA.notify?.("ha-run-done", fin.sim ? "انتهت المحاكاة" : "انتهى التقديم", msg, false, { type: "done" });
      await finishTab(fin);
    } finally { clearInterval(ka); clearInterval(cam); await liveOff(); }
  }
  /* the run is over: the work tab closes and the program's page comes back */
  async function finishTab(s) {
    const tabs = workTabs(s).filter((t) => !(s.slots || []).some((x) => x.tabId === t && x.wait)); if (!tabs.length) return;      // a tab still waiting for the person stays open
    for (const t of tabs) await ext.tabs.remove(t).catch(() => {});
    if (s.slots) { if (s.monitorTab != null) await front(s.monitorTab); return; }               // side by side: the monitor stays in front with the totals
    const app = (await ext.tabs.query({ url: ext.runtime.getURL("app/index.html") + "*" }).catch(() => []))[0];
    if (app) await front(app.id);
  }
  async function stop() {
    const s = await get(); if (!s?.running) return {};
    await patch({ running: false, cur: null, msg: "أوقفته أنت", endedAt: Date.now() });
    await liveOff();
    for (const q of [...waiters.keys()]) answer({ qid: q, answer: "stopped" });
    /* the pages themselves stop too: their review panel closes and nothing more is pressed. A press already made keeps its mark until its job records it */
    const tabs = Object.values(await HA.store.get("applyTasks", {})).map((t) => t.tabId);
    for (const t of tabs) ext.tabs.sendMessage(t, { type: "apply:stop" }).catch(() => {});
    if (!running) await HA.store.patch("applyTasks", () => ({}), {});
    for (const ag of (await HA.agent.active?.()) || []) await HA.agent.stop("أوقفت التشغيل", ag.id);
    log("info", "run stopped by the person", null);
    return {};
  }
  /* the browser started again, or the worker woke up without its loop: a run is never continued by itself */
  async function reset(why) {
    const s = await get(); if (!s?.running || running) return false;
    await patch({ running: false, cur: null, msg: why || "توقف التشغيل", endedAt: Date.now() });
    await HA.store.patch("applyTasks", () => ({}), {});
    /* pressed just before the browser closed: kept as «unconfirmed» */
    if (!s.sim) { const jobs = await HA.store.get("jobs", {}), apps = await HA.store.get("apps", {}); for (const [id, mk] of Object.entries(await HA.store.get("sentMarks", {}))) if (mk.run === s.id && jobs[id] && !DONE_STATES.includes(apps[id]?.status)) await HA.core?.recordApply(jobs[id], { status: "needs_user", reason: "unconfirmed", trace: ["انضغط زر ممكن يرسل ثم توقف المتصفح — تأكد من الموقع"] }, false).catch(() => {}); }
    for (const ag of (await HA.agent?.active?.()) || []) if (ag.engine) await HA.agent.stop(why || "توقف التشغيل", ag.id).catch(() => {});          // the run's agents end with it
    return true;
  }

  /* the 2x2 monitor (app/monitor.html): one tab that shows every worker; opened (or brought forward) when a side-by-side run starts */
  async function openMonitor(fromTab) {
    const url = ext.runtime.getURL("app/monitor.html");
    const had = (await ext.tabs.query({ url: url + "*" }).catch(() => []))[0];
    if (had) { await patch({ monitorTab: had.id }); return front(had.id); }
    if (fromTab != null && (await ext.tabs.get(fromTab).catch(() => null))?.url?.startsWith(ext.runtime.getURL("app/"))) { await ext.tabs.update(fromTab, { url, active: true }); await patch({ monitorTab: fromTab }); return; }      // the page the person pressed «ابدأ» on becomes the monitor
    const app = (await ext.tabs.query({ url: ext.runtime.getURL("app/index.html") + "*" }).catch(() => []))[0];
    const t = await ext.tabs.create({ url, active: true, ...(app ? { windowId: app.windowId, index: app.index + 1 } : await inHome()) });
    await patch({ monitorTab: t.id });
  }
  /* a still picture of a worker's page for its pane — only possible while that tab is the one showing in its window (the browser's rule) */
  /* «وضع العرض الحي» (settings.apply.live, the person's choice 2026-12-20): the browser's debugger is attached to the WORK tabs only — never any other tab —
     and told the tab is shown (Emulation.setFocusEmulationEnabled: the page draws and runs as if in front, checked in a test browser: Jadarat's list in 4 s,
     tab still hidden). Then Page.captureScreenshot gives a live picture of a background tab. The browser shows its «started debugging» bar meanwhile.
     Everything is detached when the run ends. */
  const LIVE = new Set(); HA.live = LIVE;
  let liveHooked = false;
  async function liveOn(tabId) {
    if (tabId == null || !ext.debugger) return false; if (LIVE.has(tabId)) return true;
    if (!liveHooked) { liveHooked = true; ext.debugger.onDetach?.addListener((src) => LIVE.delete(src.tabId)); ext.tabs.onRemoved?.addListener((id) => LIVE.delete(id)); }
    const T = { tabId };
    try { await ext.debugger.attach(T, "1.3"); } catch (e) { if (!/already attached/i.test(String(e?.message || e))) return false; }          // after a worker restart we may still hold it
    try { await ext.debugger.sendCommand(T, "Emulation.setFocusEmulationEnabled", { enabled: true }); LIVE.add(tabId); return true; } catch { try { await ext.debugger.detach(T); } catch { /* */ } return false; }
  }
  async function liveOff() { for (const id of [...LIVE]) { LIVE.delete(id); try { await ext.debugger.detach({ tabId: id }); } catch { /* closed */ } } }
  async function paneShot(i) {
    const s = await get(), t = s?.slots?.[i]?.tabId != null && (await ext.tabs.get(s.slots[i].tabId).catch(() => null)); if (!t) return null;
    let url = null;
    if (s.live && (await liveOn(t.id))) { try { const r = await ext.debugger.sendCommand({ tabId: t.id }, "Page.captureScreenshot", { format: "jpeg", quality: 40 }); if (r?.data) url = "data:image/jpeg;base64," + r.data; } catch { /* the page is between two loads */ } }
    if (!url && t.active) { try { url = await ext.tabs.captureVisibleTab(t.windowId, { format: "jpeg", quality: 45 }); } catch { /* */ } }
    if (!url) return null;
    await HA.store.set("paneShot:" + i, { at: Date.now(), url, tabId: t.id, site: s.slots[i].site, jobId: s.slots[i].jobId }); return url;
  }

  const cancelled = (s, tabId) => cancel.has(s?.slots ? s.slots.findIndex((x) => x.tabId === tabId) : 0);          // «تخطّي» counts from the moment it is pressed
  HA.engine = { cancelled,
    start, stop, answer, reset, get, liPage, LOGIN_URL, HOST_RE, tile, _live: { on: liveOn, off: liveOff, shot: paneShot }, _popped: popped,
    handlers: {
      "engine:start": async (m, sender) => start({ ...m, fromTab: sender?.tab?.id }),
      "engine:stop": async () => stop(),
      "engine:state": async () => ({ state: await get() }),
      "engine:shot": async ({ id }) => ({ shot: await HA.store.get("simShot:" + id, null) }),
      "engine:show": async ({ slot } = {}) => { const s = await get(), t = slot != null ? s?.slots?.[slot]?.tabId : s?.slots ? null : s?.tabId; if (t != null) { await front(t); setTimeout(() => paneShot(slot), 1500); } else if (s?.slots) await openMonitor(); return {}; },
      "engine:skip": async ({ slot }) => { const s = await get(); if (!s?.running || !s.slots?.[slot]?.jobId) return {}; cancel.add(slot); log("info", `skipped by the person on the monitor: ${s.slots[slot].title}`, null); return {}; },
      "engine:monitor": async () => { await openMonitor(); return {}; },
    },
  };
})(globalThis);