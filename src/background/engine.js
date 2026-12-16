/* The apply engine (v3). One job at a time, in ONE visible work tab next to the program's page: no pop-up windows, no queue.
   For each job:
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
  const FX_FILES = ["lib/util.js", "lib/guard.js", "lib/autofill.js", "content/fx.js", "content/agent.js"];
  const PNAME = HA.PNAME || {};
  const LOGIN_URL = { linkedin: "https://www.linkedin.com/login", bayt: "https://www.bayt.com/en/login/", jadarat: "https://jadarat.sa/UserTypeSelection#ha-seeker", naukrigulf: "https://www.naukrigulf.com/jobseeker/login", indeed: "https://secure.indeed.com/auth" };
  const HOST_RE = { linkedin: /(^|\.)linkedin\.com$/, bayt: /(^|\.)bayt\.com$/, jadarat: /(^|\.)jadarat\.sa$/, gulftalent: /(^|\.)gulftalent\.com$/, naukrigulf: /(^|\.)naukrigulf\.com$/, indeed: /(^|\.)indeed\.com$/ };
  /* the script stopped for one of these: the agent goes on from the same page */
  const TO_AGENT = new Set(["questions", "no_apply_button", "no_apply_response", "no_button", "no_form", "no_modal", "validation", "selfheal", "too_many_steps", "requirements", "external", "external_li"]);
  const DONE_STATES = ["applied", "interview", "offer", "replied"];
  const get = () => HA.store.get(KEY, null);
  const patch = (p) => HA.store.patch(KEY, (s) => ({ ...(s || {}), ...p }), {});
  const clip = (s, n) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);
  const hostOf = (u) => { try { return new URL(u).hostname; } catch { return ""; } };
  const platformOf = (u) => { const h = hostOf(u); return Object.keys(HOST_RE).find((k) => HOST_RE[k].test(h)) || null; };
  const log = (lvl, msg, job, extra = {}) => HA.devlog?.apply(lvl, msg, { url: job?.url, job: job?.title, ...extra });
  let running = null, waiter = null;

  const alive = async (id) => { const s = await get(); return !!s?.running && s.id === id; };
  const setResult = (id, r) => HA.store.patch(KEY, (s) => ({ ...s, results: { ...(s.results || {}), [id]: r } }), {});

  /* ---------- the work tab ---------- */
  const loadDone = (tabId, ms = 35000) => new Promise((res) => {
    const l = (id, ch) => { if (id === tabId && ch.status === "complete") done(); };
    const to = setTimeout(done, ms);
    function done() { clearTimeout(to); ext.tabs.onUpdated.removeListener(l); res(); }
    ext.tabs.onUpdated.addListener(l);
  });
  async function workTab() {
    const s = await get();
    if (s?.tabId != null) { const t = await ext.tabs.get(s.tabId).catch(() => null); if (t) return t; }
    const app = (await ext.tabs.query({ url: ext.runtime.getURL("app/index.html") + "*" }).catch(() => []))[0];
    const t = await ext.tabs.create({ url: ext.runtime.getURL("app/wait.html"), active: true, ...(app ? { windowId: app.windowId, index: app.index + 1 } : {}) });
    await patch({ tabId: t.id });
    return t;
  }
  async function go(tabId, url) {
    const wait = loadDone(tabId);
    await ext.tabs.update(tabId, { url, active: true });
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
    const s = await get(), n = s ? Object.keys(s.results || {}).length + 1 : 0, of = s?.queue?.length || 0;
    try { await ext.tabs.sendMessage(tabId, { type: "fx:panel", panel: { title: (s?.sim ? "محاكاة" : "مساعد التوظيف") + (of ? ` — ${Math.min(n, of)} من ${of}` : ""), tone: "run", ...o } }); return true; } catch { return false; }
  }
  /* waits for the person's answer on the bar (re-drawn when the page reloads), or `stopWhen()` becoming true, or the time limit */
  async function askPerson(tabId, ui, { ms, stopWhen, runId } = {}) {
    const qid = "eng:" + HA.uid();
    const answer = new Promise((res) => { waiter = { qid, res }; });
    let got = null; answer.then((a) => { got = a; });
    let lastUrl = "";
    for (const t0 = Date.now(); Date.now() - t0 < ms;) {
      if (got) break;
      if (!(await alive(runId))) { got = "stopped"; break; }
      const t = await ext.tabs.get(tabId).catch(() => null);
      if (!t) { got = "closed"; break; }
      if (t.url !== lastUrl && t.status === "complete") { lastUrl = t.url; await bar(tabId, { tone: "idle", qid, ...ui }); }
      if (stopWhen && (await stopWhen(t))) { got = "done"; break; }
      await HA.sleep(2500);
    }
    if (waiter?.qid === qid) waiter = null;
    return got || "timeout";
  }
  function answer({ qid, answer: a }) { if (waiter && waiter.qid === qid) { const w = waiter; waiter = null; w.res(a); } return {}; }

  /* ---------- sign-in: in the work tab itself; noticed by itself once the person is in ---------- */
  async function signedIn(tabId, pl) {
    try { const r = await ext.tabs.sendMessage(tabId, { type: "ha:probe" }); if (r?.ready) return !!r.loggedIn; } catch { /* no helper on this page */ }
    const t = await ext.tabs.get(tabId).catch(() => null);
    return !!(t && HA.signin?.urlSaysIn?.(pl, t.url));
  }
  async function signIn(pl, tab, job, s) {
    if (!LOGIN_URL[pl]) return false;
    log("warn", `sign-in: ${PNAME[pl] || pl} is signed out → its sign-in page is open in the work tab`, job);
    await go(tab.id, LOGIN_URL[pl]); await front(tab.id);
    HA.notify?.("ha-login-" + pl, `سجّل دخولك في ${PNAME[pl] || pl}`, "صفحة الدخول مفتوحة قدامك — أول ما تدخل نكمل التقديم لحالنا.", true, { tabId: tab.id });
    const a = await askPerson(tab.id, { status: `سجّل دخولك في ${PNAME[pl] || pl}`, body: "سجّل دخولك بنفسك في هذي الصفحة — أول ما تدخل نكمل لحالنا. (ما نكتب كلمات المرور ولا الرموز)", buttons: [{ id: "done", label: "سجّلت، كمّل", primary: true }, { id: "skip", label: "تخطّ" }] },
      { ms: (s.sim ? 6 : 15) * 60e3, runId: s.id, stopWhen: async (t) => HOST_RE[pl]?.test(hostOf(t.url)) && !/login|signin|auth|UserTypeSelection/i.test(t.url) && (await signedIn(t.id, pl)) });
    if (a === "done") { await HA.store.patch("accounts", (m) => ({ ...m, [pl]: { ...(m[pl] || {}), loggedIn: true, why: "", at: Date.now() } }), {}); log("info", `signed in on ${PNAME[pl] || pl} → the application goes on`, job); return true; }
    return false;
  }

  /* ---------- 1) the job's own text, for the CV keywords ---------- */
  async function readJob(job, tabId) {
    if (String(job.description || "").length > 300) return job;
    try {
      const [r] = await ext.scripting.executeScript({ target: { tabId }, func: () => { const m = document.querySelector("main, [role=main], article") || document.body; return (m.innerText || "").replace(/\n{3,}/g, "\n\n").slice(0, 8000); } });
      const text = String(r?.result || "");
      if (text.length > 200) { await HA.store.patch("jobs", (all) => { if (all[job.id]) all[job.id].description = text; return all; }, {}); return { ...job, description: text }; }
    } catch { /* no access to this page */ }
    return job;
  }

  /* a job page that opens the company's site in a NEW tab (target=_blank / window.open): that page comes into the work tab instead, and the step waiting on it ends */
  let popped = null;
  ext.tabs.onCreated?.addListener(async (t) => {
    const s = await get(); if (!s?.running || s.tabId == null || t.openerTabId !== s.tabId) return;
    let url = t.pendingUrl || t.url || "";
    for (let i = 0; i < 20 && !/^https?:/i.test(url); i++) { await HA.sleep(500); const x = await ext.tabs.get(t.id).catch(() => null); if (!x) return; url = x.pendingUrl || x.url || ""; }
    if (!/^https?:/i.test(url)) return;
    await ext.tabs.remove(t.id).catch(() => {});
    popped = url; log("info", `the job page opened ${hostOf(url)} in a new tab — it comes into the work tab`, null);
  });

  /* ---------- 2) the site's script ---------- */
  async function script(job, tab, s) {
    const taskId = HA.uid(); popped = null;
    await HA.store.patch("applyTasks", (m) => { m[taskId] = { taskId, id: job.id, tabId: tab.id, job: { id: job.id, url: job.url, title: job.title, company: job.company, source: job.source }, dryRun: !!s.sim, hops: 0, startedAt: Date.now() }; return m; }, {});
    try { await ext.tabs.sendMessage(tab.id, { type: "apply:kick" }); } catch { /* the page polls by itself when it loads */ }
    let result = null;
    for (const t0 = Date.now(); Date.now() - t0 < 240e3;) {
      await HA.sleep(1000);
      const task = (await HA.store.get("applyTasks", {}))[taskId];
      if (!task) break;
      if (task.result) { result = task.result; break; }
      if (popped) { result = { status: "needs_user", reason: "external", url: popped, trace: ["الوظيفة فتحت موقع الشركة في تبويب جديد — نكمّل فيه هنا"] }; popped = null; break; }
      if (!(await alive(s.id))) { result = { status: "stopped", trace: [] }; break; }
    }
    await HA.store.patch("applyTasks", (m) => { delete m[taskId]; return m; }, {});
    return result || { status: "needs_user", reason: "timeout", trace: ["ما رد السكربت خلال 4 دقائق"] };
  }

  /* ---------- 3) the smart agent, in the same tab ---------- */
  const histLine = (h) => (h.t === "ask_user" ? `سؤال: ${clip(h.q, 60)} ← ${clip(h.a, 40)}` : `${h.t}${h.label ? " «" + clip(h.label, 40) + "»" : ""}${h.res ? " — " + clip(h.res, 70) : ""}`);
  async function agent(job, tab, s, hint) {
    if (!HA.ai.ready(await HA.ai.cfg())) return { status: "needs_user", reason: "no_ai", trace: ["الوكيل الذكي يحتاج مفتاح ذكاء اصطناعي (الإعدادات) — بدونه وقفنا هنا"] };
    const t = await ext.tabs.get(tab.id).catch(() => null); if (!t) return { status: "stopped", trace: [] };
    const pl = platformOf(t.url);
    try { await HA.agent.start({ url: t.url, tabId: tab.id, jobId: job.id, hint, engine: { dry: !!s.sim, account: pl ? "has" : null } }); }
    catch (e) { return { status: "failed", reason: clip(e.message || e, 140), trace: [] }; }
    let run = null, since = 0;
    for (;;) {
      await HA.sleep(1500);
      run = await HA.store.get("agentRun", null);
      if (!run || run.stage === "done") break;
      if (popped) { const u = popped; popped = null; await go(tab.id, u); }          // the agent pressed «Apply» and the site opened in a new tab: it continues here
      if (!(await alive(s.id))) { await HA.agent.stop("أوقفت التشغيل"); break; }
      if (run.waiting) { since ||= Date.now(); if (Date.now() - since > (s.sim ? 5 : 15) * 60e3) { await HA.agent.park("انتظرناك وقت طويل"); } }
      else since = 0;
    }
    run = (await HA.store.get("agentRun", null)) || run;
    const st = run?.result?.status, why = clip(run?.result?.summary || st || "", 200), trace = (run?.history || []).slice(-25).map(histLine);
    if (st === "submitted") return { status: "submitted", via: "agent", trace };
    if (st === "ready_to_submit") return s.sim ? { status: "dry_run", via: "agent", trace } : { status: "needs_user", reason: "final", via: "agent", trace: [...trace, why] };
    if (st === "stopped") return { status: "stopped", via: "agent", trace };
    return { status: run?.waiting || st === "stuck" ? "needs_user" : "failed", reason: why || "agent", via: "agent", trace };
  }

  /* ---------- one job ---------- */
  async function one(job, s) {
    const t0 = Date.now(), steps = [], add = (x) => { for (const l of [].concat(x || [])) if (l) steps.push(clip(l, 160)); };
    const tab = await workTab();
    await go(tab.id, job.url); await front(tab.id);
    await bar(tab.id, { status: `نفتح الوظيفة: ${clip(job.title, 60)}`, body: [job.company, PNAME[job.source] || job.source].filter(Boolean).join(" — ") });
    add(`فتحنا الوظيفة (${PNAME[job.source] || job.source})`);
    job = await readJob(job, tab.id);
    if (s.tailor) {
      await bar(tab.id, { status: "نجهّز نسخة من سيرتك لهذي الوظيفة…", body: "من محتوى سيرتك فقط — ما نضيف شي ما عندك." });
      const tl = await HA.cvtailor.forJob(job).catch(() => null);
      add(tl ? `جهّزنا نسخة من السيرة لهذي الوظيفة${tl.ats?.kw != null ? ` (تطابق الكلمات ${tl.ats.baseKw ?? "?"}% ← ${tl.ats.kw}%)` : ""}` : "السيرة الأصلية (ما قدرنا نجهّز نسخة لهذي الوظيفة)");
      await go(tab.id, job.url);                                    // the script starts from a freshly loaded job page
    }
    /* a company's own careers page has no site script: the agent applies there from the first step (after the trust check in background/agent.js) */
    let res = HOST_RE[job.source] ? await script(job, tab, s) : { status: "needs_user", reason: "external", trace: [] }; add(res.trace);
    log("info", `script: ${res.status}${res.reason ? " — " + res.reason : ""}`, job);
    if (res.status === "needs_user" && res.reason === "login") {
      if (await signIn(job.source, tab, job, s)) { add("سجّلت دخولك — نعيد المحاولة"); await go(tab.id, job.url); res = await script(job, tab, s); add(res.trace); }
    }
    if (res.status === "needs_user" && res.reason === "captcha") {
      const a = await askPerson(tab.id, { status: "فيه تحقق «أنا لست روبوت»", body: "حلّه أنت في الصفحة ثم اضغط «كمّلت».", buttons: [{ id: "done", label: "كمّلت", primary: true }, { id: "skip", label: "تخطّ" }] }, { ms: (s.sim ? 4 : 10) * 60e3, runId: s.id });
      if (a === "done") { add("حليت التحقق — نكمل"); res = await script(job, tab, s); add(res.trace); }
    }
    if (res.status === "needs_user" && res.reason === "unconfirmed" && !s.sim) {
      add("ما ظهر تأكيد بعد الإرسال — نفتح الوظيفة مرة ثانية ونتأكد");
      await go(tab.id, job.url); const again = await script(job, tab, s); add(again.trace);
      if (again.status === "already") res = { ...again, status: "submitted", proof: "already" };
    }
    if ((res.status === "needs_user" && TO_AGENT.has(res.reason)) || res.status === "failed") {
      if (res.url && /^https?:/i.test(res.url) && ["external", "external_li"].includes(res.reason)) { add(`التقديم على موقع الشركة: ${hostOf(res.url)}`); await go(tab.id, res.url); }
      await bar(tab.id, { status: "الوكيل الذكي يكمّل من هنا…", body: "يشوف الصفحة ويقرر خطوة بخطوة." });
      add("الوكيل الذكي يكمّل من نفس الصفحة");
      const hint = res.reason === "selfheal" || res.reason === "validation" ? clip((res.trace || []).slice(-4).join(" | "), 600) : "";
      const ag = await agent(job, tab, s, hint); add(ag.trace); res = { ...ag, trace: steps };
    }
    res.ms = Date.now() - t0; res.steps = steps.slice(-40);
    if (s.sim && ["dry_run", "needs_user", "failed"].includes(res.status)) await shot(job.id, tab.id);
    return res;
  }
  /* the simulation keeps a picture of the page where each job stopped (this device only, never in the log) */
  async function shot(id, tabId) {
    try { const t = await ext.tabs.get(tabId); if (!t.active) return; await HA.store.set("simShot:" + id, { at: Date.now(), url: await ext.tabs.captureVisibleTab(t.windowId, { format: "jpeg", quality: 55 }) }); } catch { /* hidden / no access */ }
  }
  const verdict = (r, sim) => {
    if (r.status === "submitted" || r.status === "already") return { k: "sent", t: r.status === "already" ? "مقدّم عليها من قبل" : "✔ تم التقديم" };
    if (r.status === "dry_run") return { k: "ok", t: "✔ وصل لآخر خطوة (ما ضغطنا إرسال)" };
    if (r.status === "closed") return { k: "skip", t: "الوظيفة مقفلة" };
    if (r.status === "stopped") return { k: "skip", t: "أوقفت التشغيل" };
    if (r.status === "needs_user") return { k: "wait", t: "⏸ يحتاجك: " + (WHY[r.reason] || r.reason || "خطوة منك") };
    return { k: "fail", t: "✗ فشل: " + (r.reason || "سبب غير معروف") };
  };
  const WHY = { login: "تسجيل دخول", captcha: "تحقق «أنا لست روبوت»", questions: "أسئلة ما لقينا جوابها", final: "زر الإرسال ينتظرك", unconfirmed: "ما تأكدنا إن الطلب وصل", no_ai: "مفتاح الذكاء الاصطناعي", timeout: "ما رد الموقع", daily_limit: "حد الموقع اليومي", scam: "موقع مشبوه" };

  /* ---------- the run ---------- */
  async function start({ ids = [], sim = false, perSite = 3 } = {}) {
    if ((await get())?.running && running) throw new Error("فيه تشغيل شغّال — أوقفه أو انتظره.");
    const [profile, cvFile, jobs, apps, settings] = [await HA.store.get("profile", null), await HA.store.get("cvFile", null), await HA.store.get("jobs", {}), await HA.store.get("apps", {}), await HA.store.get("settings", {})];
    if (!profile?.firstName || !cvFile) throw new Error("أكمل بياناتك وارفع سيرتك أولاً (ملفي).");
    if (!sim && !settings.auto?.consent) throw new Error("وافق أولاً: «فاهم إن الأداة تعبّي الطلبات وتقدّم عني».");
    const ap = await HA.applySettings();
    let queue = [...new Set(ids)].filter((id) => jobs[id] && !DONE_STATES.includes(apps[id]?.status) && ap.enabled[jobs[id].source] !== false);
    if (sim && !ids.length) {                                        // no choice: a few saved jobs from every switched-on site — no filter on field or place
      const per = {};
      for (const j of Object.values(jobs).sort((a, b) => (b.foundAt || 0) - (a.foundAt || 0))) {
        if (!j?.id || DONE_STATES.includes(apps[j.id]?.status) || ap.enabled[j.source] !== true || !HOST_RE[j.source] || (per[j.source] || 0) >= perSite) continue;
        per[j.source] = (per[j.source] || 0) + 1; queue.push(j.id);
      }
    }
    if (!queue.length) throw new Error(sim ? "ما فيه وظائف محفوظة من المواقع المفعّلة — اضغط «ابحث عن وظائف» أول." : "ما فيه وظائف جديدة في الاختيار.");
    if (sim) for (const k of Object.keys(await ext.storage.local.get(null))) if (k.startsWith("simShot:")) await HA.store.remove(k);
    const id = HA.uid(), tailor = sim ? HA.ai.usable(await HA.ai.cfg()) : settings.auto?.tailorCv !== false && HA.ai.usable(await HA.ai.cfg());
    await HA.store.set(KEY, { id, running: true, sim: !!sim, tailor, queue, results: {}, cur: null, tabId: null, startedAt: Date.now(), msg: "نبدأ…" });
    log("info", `${sim ? "simulation" : "apply run"} started: ${queue.length} jobs${sim ? " (stops before every final submit)" : ""}`, null, { sees: { queue: queue.map((x) => `${jobs[x].title} — ${jobs[x].source}`).slice(0, 40) } });
    running = loop(id).finally(() => { running = null; });
    return { started: true, count: queue.length };
  }
  async function loop(runId) {
    const ka = setInterval(() => ext.runtime.getPlatformInfo?.().catch(() => {}), 20000);          // the worker must not sleep in the middle of a job
    try {
      const s = await get();
      for (const id of s.queue) {
        if (!(await alive(runId))) return;
        if ((await get()).results?.[id]) continue;
        const job = (await HA.store.get("jobs", {}))[id]; if (!job) continue;
        await patch({ cur: id, msg: `نقدّم: ${clip(job.title, 60)}` });
        let res;
        try { res = await one(job, await get()); } catch (e) { res = { status: "failed", reason: clip(e.message || e, 160), steps: [] }; }
        const v = verdict(res, s.sim);
        await setResult(id, { status: res.status, k: v.k, text: v.t, reason: res.reason || "", via: res.via || "script", steps: res.steps || [], ms: res.ms || 0, site: job.source, title: job.title, company: job.company, url: job.url, at: Date.now() });
        log(v.k === "fail" ? "error" : v.k === "wait" ? "warn" : "info", `result: ${res.status}${res.reason ? " — " + res.reason : ""} (${Math.round((res.ms || 0) / 1000)} s)`, job);
        if (!s.sim && res.status !== "stopped") await HA.core.recordApply(job, { ...res, trace: res.steps }, false);
      }
      const fin = await get(); if (!fin?.running || fin.id !== runId) return;
      const r = Object.values(fin.results || {}), n = (k) => r.filter((x) => x.k === k).length;
      const msg = fin.sim ? `انتهت المحاكاة: ${n("ok")} من ${r.length} وصلت لآخر خطوة` : `انتهينا: ${n("sent")} طلب مُرسل • ${n("wait")} ينتظرك • ${n("fail")} ما نجح`;
      await patch({ running: false, cur: null, msg, endedAt: Date.now() });
      HA.notify?.("ha-run-done", fin.sim ? "انتهت المحاكاة" : "انتهى التقديم", msg, false, { type: "done" });
      await finishTab(fin);
    } finally { clearInterval(ka); }
  }
  /* the run is over: the work tab closes and the program's page comes back */
  async function finishTab(s) {
    if (s?.tabId == null) return;
    await ext.tabs.remove(s.tabId).catch(() => {});
    const app = (await ext.tabs.query({ url: ext.runtime.getURL("app/index.html") + "*" }).catch(() => []))[0];
    if (app) await front(app.id);
  }
  async function stop() {
    const s = await get(); if (!s?.running) return {};
    await patch({ running: false, cur: null, msg: "أوقفته أنت", endedAt: Date.now() });
    if (waiter) answer({ qid: waiter.qid, answer: "stopped" });
    await HA.store.remove("applyTasks");
    const ag = await HA.store.get("agentRun", null); if (ag && ag.stage !== "done") await HA.agent.stop("أوقفت التشغيل");
    log("info", "run stopped by the person", null);
    return {};
  }
  /* the browser started again, or the worker woke up without its loop: a run is never continued by itself */
  async function reset(why) {
    const s = await get(); if (!s?.running || running) return false;
    await patch({ running: false, cur: null, msg: why || "توقف التشغيل", endedAt: Date.now() });
    return true;
  }

  HA.engine = {
    start, stop, answer, reset, get, LOGIN_URL, HOST_RE,
    handlers: {
      "engine:start": async (m) => start(m),
      "engine:stop": async () => stop(),
      "engine:state": async () => ({ state: await get() }),
      "engine:shot": async ({ id }) => ({ shot: await HA.store.get("simShot:" + id, null) }),
      "engine:show": async () => { const s = await get(); if (s?.tabId != null) await front(s.tabId); return {}; },
    },
  };
})(globalThis);
