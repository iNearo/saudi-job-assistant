/* الأتمتة — «الأتمتة الكاملة» و«الأتمتة التفصيلية»: the whole pipeline, with the person only needed for sign-in.
     «الأتمتة الكاملة» → search every enabled site (announcement sites too) → apply to every fitting job (site, e-mail, official link, company site through the agent)
                         → e-mail the recruiters → send LinkedIn messages to recruiters — all lanes at the same time.
     «الأتمتة التفصيلية» → the person picks the sites / jobs / recruiters; the lanes start from the modal (run:all) and this engine only FOLLOWS them (status card + the agent for what the scripts could not finish).
     (mode «selected» — only what is ticked in the lists — still exists internally.)
   Two ways to run (the person picks, `settings.auto.runMode`): «hands» (بدون تدخل: everything goes by itself, the stop button is always there) and
   «assist» (مع تدخل وتعديل: e-mails / LinkedIn messages open for review one by one, and the smart agent prepares every site application and stops before «Send»).
   Second choice (`settings.auto.control`): «script» (scripts first, the agent finishes what they cannot — fastest) or «agent» (تحكم كامل بالمتصفح: the on-page agent — Claude / Gemini / ChatGPT — opens every site job in a visible tab
   and applies from the first step, like Browser Use; e-mail applications still go by Gmail). The agent needs the key + the «all sites» permission; without them the run falls back to scripts and says so.
   When no job comes out the goal is widened one step at a time (e.g. training → fresh graduate → any job → any place → one level up → a lower match score);
   each step shows a 5-second countdown the person can cancel or skip, and the original goal is kept so «تراجع» restores it.
   Hard rules stay where they were: the person signs in / registers / enters passwords & codes themselves (a notification asks them to), captchas are theirs,
   nothing is sent without the one-time consent, and the strict goal+place gate in startApply still decides every application. */
(function (g) {
  const HA = g.HA, ext = HA.ext;
  const KEY = "autoState";
  let runner = null;                                              // the run() promise of THIS worker life (a restarted worker resumes from storage)
  const get = () => HA.store.get(KEY, null);
  const patch = (p) => HA.store.patch(KEY, (s) => (s ? { ...s, ...p } : s), null);
  const log = (text) => (HA.devlog?.auto(/ما بدأ|توقف|خطأ|تعذّر|ما قدرنا/.test(String(text)) ? "warn" : "info", text), HA.store.patch(KEY, (s) => (s ? { ...s, log: [...(s.log || []), { t: Date.now(), text }].slice(-30), msg: text } : s), null));
  const alive = async (id) => { const s = await get(); return !!s && s.running && s.id === id; };
  const core = () => HA.core;

  /* a desktop notification (never blocks anything; no notifications = nothing happens) */
  HA.notify = HA.notify || (async (id, title, message, sticky) => {
    try {
      if (!ext.notifications) return;
      const o = { type: "basic", iconUrl: ext.runtime.getURL("icons/icon128.png"), title, message, priority: 2 };
      try { await ext.notifications.create(id, sticky ? { ...o, requireInteraction: true } : o); } catch { await ext.notifications.create(id, o); }
    } catch { /* notifications unavailable */ }
  });

  const cfgOf = (s) => ({ consent: false, dryRun: false, liRisk: false, countdown: 5, widen: true, runMode: "hands", control: "script", ...(s.settings?.auto || {}) });

  /* ---------- can it start? (what is missing, in the person's words) ---------- */
  async function check(mode) {
    const s = await HA.plan.snapshot(), c = cfgOf(s), needs = [];
    const name = s.cv ? HA.names.checkCv(s.cv.text, s.profile || {}) : { status: "unknown" }, ack = s.settings.nameAck;
    if (!(s.profile?.firstName && s.profile?.lastName) || !s.cvFile) needs.push({ id: "profile", text: "أكمل بياناتك (الاسم) وارفع سيرتك أولاً." });
    if (!(s.goals?.platforms || []).length) {
      const got = await HA.ensurePlatforms().catch(() => []);                           // sites already switched on in «حساباتي والتقديم» count as chosen
      if (got.length) { s.goals = { ...(s.goals || {}), platforms: got }; }
      else needs.push({ id: "platforms", text: "اختر منصة: شغّل موقع من «حساباتي والتقديم» أو علّمه في «أهدافي»." });
    }
    if (name.status === "mismatch" && !(ack && ack.cv === s.cv?.at && ack.sig === HA.names.signature(s.profile))) needs.push({ id: "name", text: "الاسم في سيرتك ما يطابق الاسم في البرنامج — أكّد أو صحّح من «السيرة وATS»." });
    const jobs = HA.plan.jobIds(s, mode), plan = { jobs: jobs.ids.length, eligible: jobs.eligible, left: jobs.left, email: 0, li: 0, search: false, liMode: s.O.li.mode, emailMode: s.O.email.mode, why: {} };
    for (const ch of ["email", "li"]) { const a = HA.plan.channel(s, ch); if (!a.ok) { plan.why[ch] = a.why; continue; } plan[ch] = HA.plan.recIds(s, ch, mode).ids.length; if (!plan[ch]) plan.why[ch] = mode === "selected" ? "ما حدّدت مسؤولين" : "ما فيه مسؤولين مطابقين"; }
    if (mode === "all") { const st = await HA.store.get("searchState", null); plan.search = !jobs.ids.length || !st?.startedAt || Date.now() - st.startedAt > 6 * 3600e3; }
    if (mode === "selected" && !plan.jobs && !plan.email && !plan.li) needs.push({ id: "empty", text: "ما حدّدت شي — علّم وظائف في قائمة «الوظائف» أو مسؤولين في «المسؤولون»، أو استخدم «الأتمتة الكاملة»." });
    if (!c.consent) needs.push({ id: "consent", text: "نحتاج موافقتك مرة وحدة قبل ما نقدّم ونراسل نيابةً عنك." });
    else if (plan.li && s.O.li.mode === "auto" && !c.liRisk) needs.push({ id: "consent", text: "رسائل LinkedIn التلقائية تحتاج تأكيدك للمخاطر." });
    plan.agent = await agentInfo();
    return { ready: !needs.length, needs, plan, cfg: { dryRun: c.dryRun, countdown: c.countdown, liRisk: c.liRisk, consent: c.consent, runMode: c.runMode === "assist" ? "assist" : "hands", control: c.control === "agent" ? "agent" : "script", order: HA.plan.ORDER(c), flow: c.flow === "parallel" ? "parallel" : "queue", showTabs: c.showTabs !== false, general: c.general === true }, modes: { email: s.O.email.mode, li: s.O.li.mode } };
  }

  /* ---------- lanes ---------- */
  async function recruiterLanes(id, mode, assist) {
    const s = await HA.plan.snapshot();
    for (const ch of ["email", "li"]) {
      const label = ch === "email" ? "إيميل المسؤولين" : "رسائل LinkedIn للمسؤولين";
      const a = HA.plan.channel(s, ch); if (!a.ok) { await log(`${label}: تخطّينا — ${a.why}`); continue; }
      const r = HA.plan.recIds(s, ch, mode); if (!r.ids.length) { await log(`${label}: ما فيه أحد مطابق اليوم${r.room ? "" : " (وصلنا الحد اليومي)"}`); continue; }
      try {
        const m = assist ? "review" : ch === "email" ? s.O.email.mode : s.O.li.mode === "auto" ? "auto" : "review";
        const res = await HA.outreachBg.start({ channel: ch, ids: r.ids, mode: m, perCompany: r.perCompany, ackGeneric: false });
        await log(`${label}: بدأنا (${res.queued}) — ${m === "review" ? "تطلع لك للمراجعة وحدة وحدة" : "تلقائي"}`);
      } catch (e) { await log(`${label}: ما بدأ — ${String(e.message || e).slice(0, 140)}`); }
    }
  }

  async function waitSearch(id) {
    const t0 = Date.now();
    for (;;) {
      if (!(await alive(id))) return false;
      const st = await HA.store.get("searchState", null);
      if (!st?.running) return true;
      if (Date.now() - t0 > 25 * 60e3) return true;
      await patch({ phase: "search", msg: `نبحث في المواقع… ${st.msg ? "(" + String(st.msg).slice(0, 60) + ")" : ""}` });
      await HA.sleep(2500);
    }
  }
  /* → { ok } | { ok:false, code:"sites_off", sites:[…] } | { ok:false, why } */
  async function search(id, sites) {
    try { await core().startSearch(sites?.length ? { platforms: sites, auto: true } : { auto: true }); }
    catch (e) { if (e.code !== "sites_off") await log(`البحث: ${String(e.message || e).slice(0, 120)}`); return { ok: false, code: e.code || "", sites: e.sites || [], why: String(e.message || e) }; }
    await waitSearch(id);
    const st = await HA.store.get("searchState", null);
    await log(`خلّصنا البحث — لقينا ${st?.found ?? 0} وظيفة`);
    return { ok: true };
  }
  const SNAME = { linkedin: "LinkedIn", bayt: "Bayt", jadarat: "جدارات", gulftalent: "GulfTalent", naukrigulf: "Naukrigulf", indeed: "Indeed", awamir: "أوامر توظيف", ejob3: "كل الوظائف" };
  /* the sites the person chose are all switched off in «حساباتي والتقديم»: changing the filter cannot help — offer to switch them on (5-second notice), then search */
  async function sitesOn(id, r, c) {
    const list = (r.sites || []).filter((x) => SNAME[x]); if (!list.length) { await log("البحث: ما اخترت أي موقع — اختر موقع من «أهدافي» أو من «الأتمتة التفصيلية»"); return false; }
    const step = { id: "sites:on", ask: true, text: `المواقع اللي اخترتها (${list.map((x) => SNAME[x]).join("، ")}) مطفّاة في «حساباتي والتقديم» — نشغّلها ونبحث فيها` };       // a question: a switched-off site is never switched on without a «yes»
    const dec = await countdown(id, step, Math.max(1, Math.min(60, +c.countdown || 5)));
    await patch({ fallback: null });
    if (dec === "cancel") { await log("ما شغّلنا المواقع (ما وافقت) — بدون موقع شغّال ما نقدر نبحث، فما غيّرنا الفلتر"); return false; }
    await HA.store.patch("settings", (x) => { x.apply = { preferEmail: true, dailyCap: 25, ...(x.apply || {}) }; x.apply.enabled = { ...(x.apply.enabled || {}), ...Object.fromEntries(list.map((k) => [k, true])) }; return x; }, {});
    await log(`شغّلنا ${list.map((x) => SNAME[x]).join("، ")} ونبحث فيها الحين (تقدر تطفيها من «حساباتي والتقديم»)`);
    return true;
  }

  /* the 10-second notice before the goal is changed: «apply now» / «cancel» from the panel, otherwise it applies when the time is up */
  /* ask: a step that needs a «yes» (jobs outside his field) — when the time is up without an answer it is skipped, never applied */
  async function countdown(id, step, secs) {
    const ask = !!step.ask; if (ask) secs = Math.max(secs, 20);
    await patch({ phase: "fallback", fallback: { id: step.id, text: step.text, ask, secs, deadline: Date.now() + secs * 1000, decision: null }, msg: ask ? `ما طلعت وظائف في تخصصك — ${step.text}؟` : `ما طلعت وظائف — ${step.text} بعد ${secs} ثواني` });
    HA.notify("ha-auto-fb", ask ? "ما لقينا وظائف في تخصصك" : "ما طلعت وظائف تطابق هدفك", ask ? `${step.text}؟ افتح الإضافة واضغط «نعم» خلال ${secs} ثانية.` : `بعد ${secs} ثواني: ${step.text}. افتح الإضافة لو تبي تلغي.`);
    for (;;) {
      if (!(await alive(id))) return "cancel";
      const s = await get(), f = s?.fallback;
      if (f?.decision === "cancel") return "cancel";
      if (f?.decision === "now") return "apply";
      if (Date.now() >= f.deadline) return ask ? "cancel" : "apply";
      await HA.sleep(250);
    }
  }

  /* the jobs this run will apply to: every fitting job (best first) — limited to the chosen sites in «التفصيلية», plus the jobs the person ticked himself */
  function pickJobs(sn, mode, s) {
    const j = HA.plan.jobIds(sn, mode === "selected" ? "selected" : "all");
    let ids = j.ids;
    if (s.sites?.length) ids = ids.filter((x) => s.sites.includes(sn.jobs[x]?.source));
    if (s.only?.length && mode !== "selected") { const el = new Set(HA.plan.eligibleJobs(sn).map((x) => x.id)); ids = [...new Set([...s.only.filter((x) => el.has(x)), ...ids])]; }
    HA.devlog?.auto("scan", `job pool (lib/plan.js, ${mode}): ${ids.length} to apply, ${j.eligible ?? "?"} eligible, ${j.left ?? "?"} left in today's limit`, { sees: { sites: s.sites?.length ? s.sites : "all", first: ids.slice(0, 15).map((x) => `${String(sn.jobs[x]?.title || x).slice(0, 50)} — ${sn.jobs[x]?.source || ""}`) } });
    return { ...j, ids };
  }
  async function waitOutreach(id) { for (let i = 0; i < 2400; i++) { if (!(await alive(id))) return; const [e, l] = [await HA.store.get("outreachState:email", null), await HA.store.get("outreachState:li", null)]; if (!e?.running && !l?.running) return; await HA.sleep(3000); } }
  async function waitApply(id) { for (let i = 0; i < 2400; i++) { if (!(await alive(id))) return; if (!(await HA.store.get("applyState", null))?.running) return; await HA.sleep(3000); } }
  const MAX_WIDEN = 8, LOW_POOL = 3;          // fewer than this many jobs to apply to → widen step by step (field → qualification → open jobs → temporary), asking before anything outside his field
  async function run(id) {
    try {
      let s = await get(); const mode = s.mode, custom = mode === "custom", assist = s.runMode === "assist";
      if (custom && !s.search) return await runCustom(id);              // «التفصيلية» without a search: the lanes were started from the modal, this engine only follows them
      const eff = custom ? "all" : mode;
      const A0 = (await HA.store.get("settings", {})).auto || {}, queue = (A0.flow || "queue") === "queue", order = HA.plan.ORDER_ON(A0);
      const recOn = order.includes("recruiters"), recFirst = recOn && (!queue || order.indexOf("recruiters") === 0);            // «طابور»: the recruiters go where the person put them (first = before the applications, else after)
      if (!s.started?.rec && recFirst) { await patch({ started: { ...(s.started || {}), rec: true } }); await recruiterLanes(id, mode, assist); if (queue) await waitOutreach(id); }
      if (!(await alive(id))) return;
      const snap = async () => HA.plan.snapshot();
      let sn = await snap(), jobs = pickJobs(sn, eff, s), c = cfgOf(sn), noSites = false;
      /* 1) search (all / detailed-with-search): when nothing is ready yet, the last search is old, or the person asked for a search */
      if (eff === "all" && !s.started?.search) {
        await patch({ started: { ...(s.started || {}), search: true } });
        const st = await HA.store.get("searchState", null);
        if (custom || !jobs.ids.length || !st?.startedAt || Date.now() - st.startedAt > 6 * 3600e3) {
          await patch({ phase: "search" }); let r = await search(id, s.sites);
          if (r.code === "sites_off") { if (await sitesOn(id, r, c)) r = await search(id, s.sites); if (r.code === "sites_off") noSites = true; }
        }
        sn = await snap(); jobs = pickJobs(sn, eff, s);
      }
      /* 2) still nothing → change the goals / filters step by step: a notice with a 5-second countdown (cancel / apply now), then search again */
      const skip = new Set(), ctx = { profile: await HA.store.get("profile", null), cvText: String((await HA.store.get("cv", null))?.text || ""), skip, strict: (await HA.store.get("settings", {})).apply?.strict !== false };
      for (let n = 0; eff === "all" && !noSites && jobs.ids.length < LOW_POOL && c.widen !== false && n < MAX_WIDEN + 3 && (await alive(id)); n++) {
        const goals = await HA.store.get("goals", null); const step = goals && HA.plan.widenStep(goals, (await HA.store.get("settings", {})).auto || {}, ctx); if (!step) break;
        const dec = await countdown(id, step, Math.max(1, Math.min(60, +c.countdown || 5)));
        if (dec === "cancel" && step.ask) { skip.add(step.id); await patch({ fallback: null }); await log(`تخطّينا: ${step.text} (ما وافقت)`); continue; }
        if (dec === "cancel") { await patch({ fallback: null }); await log("ما غيّرنا الفلتر (ألغيت) — نكمّل بدونها"); break; }
        const cur = await get(); if (!cur?.undo) await patch({ undo: { goals, minScore: sn.settings?.auto?.minScore ?? null } });
        await HA.store.set("goals", step.apply(goals));
        if (step.auto) await HA.store.patch("settings", (x) => { x.auto = { ...(x.auto || {}), ...step.auto }; return x; }, {});
        await patch({ fallback: null, phase: "search" }); await log(`غيّرنا الفلتر: ${step.text}`);
        await core().rescoreAll();
        sn = await snap(); jobs = pickJobs(sn, eff, s);
        if (jobs.ids.length < LOW_POOL && step.search !== false) { const r = await search(id, s.sites); if (r.code === "sites_off") { noSites = true; break; } sn = await snap(); jobs = pickJobs(sn, eff, s); }
      }
      if (!(await alive(id))) return;
      /* 3) apply */
      s = await get();
      if (jobs.ids.length && !s.started?.apply) {
        let ids = jobs.ids.slice(0, jobs.left);
        if (jobs.test) for (const b of (jobs.bypassed || []).filter((b) => ids.some((i) => sn.jobs[i]?.url === b.url)).slice(0, 80)) HA.devlog.test(`filter skipped — a normal run would leave it out: ${b.why}`, b);
        /* «all» mode: pick like a recruiter — each pick/skip gets a reason (what the person ticked himself in «selected» mode is never second-guessed) */
        if (eff === "all" && ids.length) ids = (await screen(id, sn, jobs.ids.slice(0, jobs.left + 40))).slice(0, jobs.left);
        if (!ids.length) await log(jobs.ids.length && jobs.left ? "ما بقي وظائف تستاهل التقديم بعد الانتقاء" : "وصلنا الحد اليومي للتقديم — نكمّل بكرة");
        else {
          await patch({ started: { ...(s.started || {}), apply: true }, phase: "apply", only: custom ? ids : s.only });
          const dry = (s.dryRun == null ? !!c.dryRun : !!s.dryRun) || (await HA.devlog.dry());      // the Dev & Live Logs «Dry-Run» switch (ON by default) wins
          let agentFirst = false;
          if (s.control === "agent" && !dry) {
            const info = await agentInfo();
            if (info.ready && info.on && info.perm) agentFirst = true;
            else await log("«تحكم كامل بالمتصفح» يحتاج الوكيل الذكي (المفتاح + تفعيله + صلاحية «كل المواقع») — ما هو جاهز، فنقدّم بالسكربت ونحفظ اللي ما انتهى في «طلباتي»");
          }
          try { await core().startApply({ ids, dryRun: dry, assist, tailor: s.tailor !== false, agentFirst }); await log(`بدأنا نحاول التقديم على ${ids.length} وظيفة (نتيجة كل وظيفة تظهر هنا)${dry ? " (تجربة بدون إرسال)" : ""}${agentFirst ? " — الوكيل يقود المتصفح ويقدّم بنفسه" : ""}${assist ? " — مع تدخلك: نجهّز ونوقف قبل الإرسال" : ""} — كل موقع بمساره`); }
          catch (e) { await log(`التقديم: ${String(e.message || e).slice(0, 140)}`); }
        }
      } else if (!jobs.ids.length) await log(eff === "selected" ? "ما فيه وظائف محددة جاهزة للتقديم" : noSites ? "ما قدرنا نبحث لأن المواقع مطفّاة — شغّل LinkedIn أو جدارات (أو غيرها) من «حساباتي والتقديم» وابدأ من جديد" : "ما لقينا وظائف للتقديم عليها حتى بعد تغيير الفلتر");
      /* 4) wait for the lanes to finish; then hand what the scripts could not finish to the browser agent (if the person switched it on) */
      await patch({ phase: "wait" });
      if (recOn && !(await get())?.started?.rec && (await alive(id))) {
        if (queue) await waitApply(id);
        await patch({ started: { ...((await get())?.started || {}), rec: true } }); await recruiterLanes(id, mode, assist);
      }
      await agentLane(id, custom ? new Set((await get())?.only || []) : null, custom ? s.agent !== false : true, assist, s.tailor !== false);   // waits for the lanes AND works on what the scripts leave, at the same time
      if (!(await alive(id))) return;
      await finish(id, "done");
    } catch (e) {
      HA.log("auto_error", { why: String(e.message || e).slice(0, 140) });
      await patch({ running: false, phase: "error", msg: "توقفت الأتمتة: " + String(e.message || e).slice(0, 140), endedAt: Date.now() });
    } finally { runner = null; }
  }

  async function laneBusy() {
    const [ap, oe, ol, se] = [await HA.store.get("applyState", null), await HA.store.get("outreachState:email", null), await HA.store.get("outreachState:li", null), await HA.store.get("searchState", null)];
    return !!(ap?.running || oe?.running || ol?.running || se?.running);
  }
  async function laneMsg() { const ap = await HA.store.get("applyState", null); await patch({ phase: "wait", msg: ap?.running ? `التقديم شغّال: ${ap.idx || 0}/${ap.queue?.length || 0}` : "نكمّل المراسلة…", counts: { done: ap?.idx || 0, total: ap?.queue?.length || 0 } }); }
  /* the recruiter's pick: reasons for every job taken or left (stored on the run for the report) */
  async function screen(id, sn, pool) {
    const all = await HA.store.get("jobs", {}), list = pool.map((i) => all[i]).filter(Boolean);
    await patch({ phase: "screen", msg: `🔎 قاعدين نفحص ${list.length} وظيفة ونقارنها بمجالك وسيرتك…` }); await log(`🔎 بدأ الفحص: ${list.length} وظيفة — البرنامج شغّال`);
    const r = await HA.screen.pick(list, { goals: sn.goals, profile: sn.profile, cv: sn.cv, answers: sn.settings?.answers }, { ai: sn.settings?.auto?.aiScreen !== false });      // the rules decide (instant); the AI second opinion is opt-in («auto.aiScreen») because it is one call per borderline job
    const title = (i) => String(all[i]?.title || "").slice(0, 50);
    HA.devlog?.auto("scan", `screening: kept ${r.keep.length} of ${list.length}`, { sees: { kept: r.keep.slice(0, 40).map((k) => `${title(k.id)} — ${String(k.why || "").slice(0, 90)}`), skipped: r.skip.slice(0, 40).map((x) => `${String(x.title || "").slice(0, 50)} — ${String(x.why || "").slice(0, 90)}`) }, did: { aiReviewed: r.asked || 0 } });
    await patch({ screen: { kept: r.keep.length, skipped: r.skip.length, ai: r.asked, picks: r.keep.slice(0, 12).map((k) => ({ id: k.id, title: title(k.id), why: k.why })), skips: r.skip.slice(0, 15).map((x) => ({ id: x.id, title: String(x.title || "").slice(0, 50), why: x.why })) } });
    await log(`انتقينا ${r.keep.length} من ${list.length}${r.skip.length ? ` وتخطّينا ${r.skip.length}${r.skip[0] ? " — مثلاً: " + String(r.skip[0].why).slice(0, 70) : ""}` : ""}${r.asked ? ` (راجعنا ${r.asked} بالذكاء الاصطناعي)` : ""}`);
    /* the less fitting ones are not thrown away (unless «تقديم صارم» is on): they go after the best ones, with the warning already logged above */
    if (sn.settings?.dev?.testAny === true) { for (const x of r.skip) HA.devlog.test(`screening skipped — a normal run would leave it out: ${String(x.why || "").slice(0, 120)}`, { title: x.title, url: all[x.id]?.url }); return pool; }
    if (sn.settings?.apply?.strict === false && r.skip.length) { await log(`تنبيه: ${r.skip.length} وظيفة أقل ملاءمة — نقدّم عليها بعد الأفضل (من الإعدادات تقدر تشغّل «تقديم صارم»)`); return [...r.keep.map((k) => k.id), ...r.skip.map((x) => x.id)]; }
    return r.keep.map((k) => k.id);
  }

  /* the smart (browser-use style) agent finishes what the scripts could not: LinkedIn applications with extra questions, the company's own site, odd forms.
     It never logs in / registers / solves a captcha for the person — it stops and a notification asks him; a question it cannot answer from his data waits in «طلباتي» (the run goes on). */
  const AGENT_WHY = new Set(["agent", "external", "questions", "no_modal", "no_button", "no_apply_button", "too_many_steps", "unconfirmed", "validation", "no_apply_response", "confirm", "selfheal"]);
  async function agentInfo() {
    const [st, ai] = [await HA.store.get("settings", {}), await HA.ai.cfg()], A = st.agent || {};
    let perm = false; try { perm = await ext.permissions.contains({ origins: ["*://*/*"] }); } catch { /* */ }
    return { on: !!(A.enabled && A.mode === "auto"), ready: HA.ai.ready(ai), hasKey: HA.ai.hasKey(ai), perm, provider: ai.provider || "", register: !!A.register };
  }
  const waitingFor = (ap, only, seen) => Object.entries(ap?.results || {}).map(([jid, r]) => { const m = /^needs_user:(.*)$/.exec(String(r)); return m && AGENT_WHY.has(m[1]) ? [jid, m[1]] : null; }).filter((x) => x && (!only || only.has(x[0])) && !(seen && seen.has(x[0])));
  const JOB_MS = 5 * 60e3, PARK_MS = 2 * 60e3, JOB_MS_ASSIST = 8 * 60e3, PARK_MS_ASSIST = 3 * 60e3;       // «مع تدخل»: the person is expected to review — wait much longer before moving on
  /* The lanes (sites / e-mail / LinkedIn) run with scripts — fast, no AI. Whatever a script cannot finish (LinkedIn with extra questions, the company's own site, odd forms)
     is handed to the on-page agent AS SOON AS it shows up, while the other lanes are still working. One site at a time; a site that waits for the person
     (sign-in, sign-up, code) is parked in «طلباتي» after a few minutes so the agent goes on to the next site. */
  async function agentLane(id, only, useAgent = true, assist = false, tailor = false) {
    const seen = new Set(); let n = 0, tried = 0, gate = null, i = 0; const cap = 25, jobMs = assist ? JOB_MS_ASSIST : JOB_MS, parkMs = assist ? PARK_MS_ASSIST : PARK_MS;
    for (;;) {
      if (!(await alive(id))) return;
      const ap = await HA.store.get("applyState", null), todo = waitingFor(ap, only, seen);
      if (!todo.length || n >= cap || !useAgent) {
        if (await laneBusy()) { if (i++ % 3 === 0) await laneMsg(); await HA.sleep(3000); continue; }
        break;
      }
      if (gate === null) { const info = await agentInfo(); gate = !info.ready ? "key" : !info.on || !info.perm ? "perm" : "ok"; }
      if (gate !== "ok") { if (await laneBusy()) { await HA.sleep(3000); continue; } break; }
      /* scripts and agent never work on the same site at once: «طابور» → the agent starts after the scripts finished; «دفعة وحدة» → not while that site's script lane is still busy */
      const A1 = (await HA.store.get("settings", {})).auto || {};
      if ((A1.flow || "queue") === "queue" && ap?.running) { if (i++ % 3 === 0) await laneMsg(); await HA.sleep(3000); continue; }
      const [jid, why] = todo[0];
      const jobs = await HA.store.get("jobs", {}), j = jobs[jid], a = (await HA.store.get("apps", {}))[jid] || {}, url = why === "external" ? (a.link || j?.applyUrl || j?.url) : j?.url;
      if (j && ap?.running && /نقدّم|فاصل/.test(String(ap.lanes?.[j.source] || ""))) { await HA.sleep(3000); continue; }
      seen.add(jid);
      if (!j || !url || (a.agentTries || 0) >= 2 || HA.plan.APPLIED.includes(a.status)) continue;
      const off = await core().offSite(url);
      if (off) { await HA.agent.setApp?.(jid, { status: "needs_user", reason: "disabled" }, `الموقع (${SNAME[off] || off}) متوقف من «حساباتي والتقديم» — ما فتحناه`); continue; }
      n++; tried++;
      if (tailor) { const m = await HA.cvtailor.forJob(j); if (m) await HA.agent.setApp?.(jid, { tailored: { at: m.at, headline: m.headline || "", gaps: m.gaps || [], reordered: m.reordered || 0 } }, ""); } else await HA.cvtailor.drop(jid);
      await HA.agent.setApp?.(jid, { agentTries: (a.agentTries || 0) + 1 }, "");
      await patch({ phase: "agent", msg: `الوكيل يكمّل التقديم (${n}): ${String(j.title || "").slice(0, 40)}` });
      const hint = why === "selfheal" ? (a.questions || []).slice(0, 8).map((q) => `- «${String(q.q).slice(0, 80)}»: ${q.why || ""}`).join("\n") : "";
      try { await HA.agent.start({ url, jobId: jid, lane: true, review: assist, hint }); }
      catch (e) { const m = String(e.message || e); if (/جاري/.test(m)) { seen.delete(jid); n--; tried--; await HA.sleep(5000); continue; } await log(`الوكيل: ${m.slice(0, 120)}`); break; }
      const t0 = Date.now(); let last = "";
      for (;;) {
        if (!(await alive(id))) return;
        const r = await HA.store.get("agentRun", null); if (!r || r.stage === "done") break;
        if (r.waiting && Date.now() - (r.waiting.at || Date.now()) > parkMs) { await HA.agent.park?.("ينتظرك (تسجيل دخول أو إنشاء حساب أو رمز) — خلّصه من النافذة المفتوحة أو من «طلباتي»"); break; }
        if (Date.now() - t0 > jobMs) { await HA.agent.stop?.("انتهت المهلة"); break; }
        const line = r.waiting ? `الوكيل ينتظرك في ${r.host}${assist ? " — راجع الطلب في النافذة وأرسله" : ""}` : `الوكيل يشتغل على ${r.host || ""} — خطوة ${r.step || 0}`;
        if (line !== last) { last = line; await patch({ msg: line }); }
        await HA.sleep(2000);
      }
    }
    const apps = await HA.store.get("apps", {}), all = waitingFor(await HA.store.get("applyState", null), only, null), got = all.filter(([jid]) => HA.plan.APPLIED.includes(apps[jid]?.status)).length, q = all.filter(([jid]) => (apps[jid]?.questions || []).length && apps[jid]?.status === "needs_user").length;
    const left = all.filter(([jid]) => !HA.plan.APPLIED.includes(apps[jid]?.status) && apps[jid]?.status !== "needs_user").length;
    if (gate === "key") { await log(`${all.length} وظيفة ما قدر السكربت يكملها (LinkedIn / مواقع الجهات) — الوكيل الذكي يكمّلها لو أضفت مفتاح Claude (أو Gemini / OpenAI) من الإعدادات. حفظناها لك في «طلباتي».`); await patch({ agent: { ...(((await get())?.agent) || {}), waiting: all.length, why: "key" } }); }
    else if (gate === "perm") { await log(`${all.length} وظيفة تنتظر الوكيل الذكي — فعّل الوكيل وخيار «تحكّم آلي كامل» من الإعدادات (يطلب صلاحية «كل المواقع» مرة وحدة).`); await patch({ agent: { ...(((await get())?.agent) || {}), waiting: all.length, why: "perm" } }); }
    else if (!useAgent && all.length) await log(`${all.length} وظيفة ما قدر السكربت يكملها — حفظناها لك في «طلباتي».`);
    else if (tried) { await patch({ agent: { tried, applied: got, questions: q } }); await log(`الوكيل: جرّب ${tried} — قدّم على ${got}${q ? `، و${q} تنتظر جوابك في «طلباتي»` : ""}${left ? `، و${left} بقيت` : ""}`); }
  }
  /* «الأتمتة التفصيلية»: the lanes were started from the modal; here we only follow them — status card, then the agent for the jobs that were chosen */
  async function runCustom(id) {
    try {
      const s = await get(); await patch({ phase: "wait" });
      await agentLane(id, new Set(s?.only || []), s?.agent !== false, s?.runMode === "assist", s?.tailor !== false);
      if (!(await alive(id))) return;
      await finish(id, "done");
    } catch (e) {
      HA.log("auto_error", { why: String(e.message || e).slice(0, 140) });
      await patch({ running: false, phase: "error", msg: "توقفت الأتمتة: " + String(e.message || e).slice(0, 140), endedAt: Date.now() });
    } finally { runner = null; }
  }
  async function follow({ jobIds = [], agent = true, search = false, sites = [], runMode, tailor, dryRun, control } = {}) {
    const cur = await get(); if (cur?.running && runner) return { started: false, busy: true };
    const id = HA.uid(), sn = await HA.store.get("settings", {}), rm = (runMode || cfgOf({ settings: sn }).runMode) === "assist" ? "assist" : "hands";
    await HA.store.set(KEY, { id, running: true, mode: "custom", phase: search ? "start" : "wait", startedAt: Date.now(), msg: search ? "🔎 جاري فحص الوظائف — نبدأ البحث…" : "🔎 جاري فحص الوظائف والتقديم…", log: [], started: { rec: true, apply: !search }, only: (jobIds || []).slice(0, 400), agent: !!agent, search: !!search, sites: (sites || []).slice(0, 12), runMode: rm, control: (control || cfgOf({ settings: sn }).control) === "agent" ? "agent" : "script", tailor: tailor !== false, dryRun: dryRun == null ? null : !!dryRun, fallback: null, undo: null, plan: {} });
    await ext.alarms.create("ha-watch", { periodInMinutes: 1 });
    runner = run(id);
    return { started: true };
  }

  async function finish(id, phase) {
    const [ap, oe, ol, apps] = [await HA.store.get("applyState", null), await HA.store.get("outreachState:email", null), await HA.store.get("outreachState:li", null), await HA.store.get("apps", {})];
    const res = Object.values(ap?.results || {}), n = (k) => res.filter((r) => r === k).length;
    const parts = [];
    if (ap) parts.push(`قدّمنا على ${n("applied")} وظيفة${n("dry_run") ? ` (+${n("dry_run")} تجربة)` : ""}${res.filter((r) => String(r).startsWith("needs_user")).length ? `، ${res.filter((r) => String(r).startsWith("needs_user")).length} تحتاج منك خطوة` : ""}`);
    if (oe) parts.push(`إيميل: ${oe.counts?.ok || 0}`);
    if (ol) parts.push(`LinkedIn: ${ol.counts?.ok || 0}`);
    void apps;
    const cur = await get();
    if (cur?.screen?.skipped) parts.push(`تخطّينا ${cur.screen.skipped} وظيفة ما تناسبك`);
    if (cur?.agent?.tried) parts.push(`الوكيل الذكي: ${cur.agent.applied || 0}/${cur.agent.tried}`);
    if (ap && !n("applied") && !n("dry_run") && (ap.queue || []).length) {      // nothing was actually applied: say it plainly, with the reasons
      const RS = { login: "ما فيه جلسة دخول", captcha: "طلب تحقق بشري", no_modal: "ما انفتح نموذج التقديم", no_apply_button: "ما لقينا زر التقديم", external: "التقديم عبر موقع الشركة", questions: "أسئلة تحتاج جوابك", requirements: "السيرة ما تطابق", validation: "الموقع رفض الإرسال", unconfirmed: "ما تأكد الإرسال", no_button: "ما لقينا زر التالي", closed: "الوظيفة مغلقة", disabled: "الموقع معطّل", failed: "فشل" };
      const cnt = {}; for (const jid of ap.queue) { const a = apps[jid]; const k = a?.reason || a?.status; if (k && a?.status !== "applied") cnt[k] = (cnt[k] || 0) + 1; }
      const top = Object.entries(cnt).sort((x, y) => y[1] - x[1]).slice(0, 3).map(([k, v]) => `${RS[k] || k} (${v})`).join("، ");
      parts.unshift(`⚠ ما تم التقديم على أي وظيفة فعلياً${top ? " — الأسباب: " + top : ""} — افتح «طلباتي» و«تفاصيل ما صار»`);
    }
    void apps;
    const summary = parts.length ? parts.join(" • ") : "ما كان فيه شي نسويه الحين";
    await patch({ running: false, phase, endedAt: Date.now(), summary, msg: "خلّصت الأتمتة — " + summary, fallback: null });
    HA.notify("ha-auto-done", "خلّصت الأتمتة", summary);
    HA.pulse?.burst?.(4000);
  }

  /* ---------- public ---------- */
  async function start({ mode }) {
    mode = mode === "selected" ? "selected" : "all";
    const cur = await get(); if (cur?.running && runner) throw new Error("الأتمتة شغّالة الحين — أوقفها أولاً.");
    const c = await check(mode); if (!c.ready) return { started: false, ...c };
    const id = HA.uid();
    await HA.store.set(KEY, { id, running: true, mode, phase: "start", startedAt: Date.now(), msg: "🔎 جاري فحص الوظائف…", log: [{ t: Date.now(), text: "🔎 جاري فحص الوظائف — البرنامج شغّال" }], started: {}, runMode: c.cfg.runMode, control: c.cfg.control, tailor: (await HA.store.get("settings", {})).auto?.tailorCv !== false, fallback: null, undo: null, plan: c.plan });
    await ext.alarms.create("ha-watch", { periodInMinutes: 1 });
    runner = run(id);
    return { started: true, ...c };
  }
  async function stop() {
    const s = await get(); if (!s?.running) return {};
    await patch({ running: false, phase: "stopped", msg: "أوقفتها أنت.", endedAt: Date.now(), fallback: null });
    try { await core().stopSearch(); } catch { /* */ } try { await core().stopApply(); } catch { /* */ } try { await HA.outreachBg.stop(); } catch { /* */ } try { await HA.agent.stop?.("أوقفتها أنت."); } catch { /* */ }
    return {};
  }
  async function undoGoals() {
    const s = await get(); if (!s?.undo?.goals) throw new Error("ما فيه توسيع نرجّعه.");
    await HA.store.set("goals", s.undo.goals);
    await HA.store.patch("settings", (x) => { const a = { ...(x.auto || {}) }; if (s.undo.minScore == null) delete a.minScore; else a.minScore = s.undo.minScore; x.auto = a; return x; }, {});
    await core().rescoreAll(); await patch({ undo: null }); await log("رجّعنا هدفك والفلتر الأصليين");
    return {};
  }
  async function resume() { const s = await get(); if (s?.running && !runner) runner = run(s.id); }

  HA.auto = { check, start, stop, resume, undoGoals, get, follow, agentLane, note: (t) => log(t) };
  HA.auto.handlers = {
    "auto:check": async ({ mode }) => check(mode === "selected" ? "selected" : "all"),
    "auto:start": async ({ mode }) => start({ mode }),
    "auto:stop": async () => stop(),
    "auto:follow": async ({ jobIds, agent, search, sites, runMode, tailor, dryRun, control }) => follow({ jobIds, agent, search, sites, runMode, tailor, dryRun, control }),
    "auto:state": async () => ({ state: await get() }),
    "auto:fallback": async ({ decision }) => { await HA.store.patch(KEY, (s) => (s?.fallback ? { ...s, fallback: { ...s.fallback, decision: decision === "now" ? "now" : "cancel" } } : s), null); return {}; },
    "auto:undo": async () => undoGoals(),
  };
})(globalThis);
