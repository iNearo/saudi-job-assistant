/* What «ابدأ الكل» / «تقديم تلقائي» will touch: ONE place that decides which jobs and which recruiters are eligible, used by the automation engine
   (background) and by the toolbar popup data. Pure functions over a snapshot of storage — nothing here sends anything.
   modes:  "all"      → everything the program can do (every fitting job, every recruiter the saved filters pick)
           "selected" → only what the person ticked (jobs ticked in the jobs list, recruiters ticked / picked by name) */
(function (g) {
  const HA = g.HA;
  const APPLIED = ["applied", "replied", "interview", "offer"];
  const PRI = ["أولى", "ثانية", "ثالثة", "رابعة", "خامسة", "سادسة", "سابعة", "ثامنة", "تاسعة", "عاشرة"];
  const PR = (r) => { const m = String(r.priority || "").match(new RegExp(PRI.join("|"))); return m ? PRI.indexOf(m[0]) : 99; };
  const dayStart = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };
  /* a job kept for ANOTHER Gulf nationality (Emiratisation, «Omani nationals only», …) is closed to a Saudi job seeker whatever its title */
  const OTHER_NAT = /emirati[sz]ation|omani[sz]ation|qatari[sz]ation|kuwaiti[sz]ation|bahraini[sz]ation|(uae|emirati|omani|qatari|kuwaiti|bahraini) nationals?( only)?|للمواطنين (الإماراتيين|العمانيين|القطريين|الكويتيين|البحرينيين)|توطين (الإمارات|عمان|قطر|الكويت|البحرين)/i;
  const otherNat = (j) => OTHER_NAT.test(`${j.title || ""} ${j.snippet || ""} ${String(j.description || "").slice(0, 3000)}`);
  const fits = (j) => j.goalOk === true && j.locOk === true && !otherNat(j) && !HA.places?.abroadJob?.(j);          // never a job located outside Saudi Arabia, even one scored before that rule
  /* when was it applied: the stamp, or — for an application whose stamp was lost by an older manual status change — the moment its history says «applied» */
  const appliedTime = (a) => a?.appliedAt || (a?.history || []).find((x) => x.status === "applied")?.t || 0;
  const todayCount = (apps) => Object.values(apps || {}).filter((a) => APPLIED.includes(a.status) && appliedTime(a) >= dayStart()).length;
  /* the daily limit is PER SITE (settings.apply.siteCaps[site]); a site with no number of its own uses the general default (dailyCap) */
  const siteKey = (a) => a?.capSite || (a?.via === "email" || a?.site === "gmail" ? "gmail" : a?.source || a?.site || "");
  /* hard ceiling: never more than SITE_MAX applications a day on one site (Gmail counts as one site), whatever number is saved — a lower number still wins */
  const SITE_MAX = 3;
  const capOf = (ap, site) => { const v = ap?.siteCaps?.[site], n = v !== undefined && v !== null && v !== "" && Number.isFinite(+v) ? Math.max(0, Math.round(+v)) : (ap?.dailyCap ?? SITE_MAX); return Math.min(SITE_MAX, n); };
  const usedToday = (apps, site) => Object.values(apps || {}).filter((a) => APPLIED.includes(a.status) && appliedTime(a) >= dayStart() && siteKey(a) === site).length;
  /* keep, per site, only as many jobs as that site still has room for today (the order is kept) */
  function limitBySite(list, apps, ap, siteOf = (j) => j.source) {
    const used = {}, out = [];
    for (const j of list) { const k = siteOf(j), c = (used[k] ??= usedToday(apps, k)); if (c < capOf(ap, k)) { used[k]++; out.push(j); } }
    return out;
  }
  const roomTotal = (apps, ap, sites) => sites.reduce((n, k) => n + Math.max(0, capOf(ap, k) - usedToday(apps, k)), 0);

  /* ---------- obstacles per site: what stopped (or will stop) a site today — read-only, from what the runs already recorded ----------
     kinds: cap (daily limit reached) · login (sign-in / session wall) · captcha (human check, rate limit, blocking pop-up)
            form (form or button missing, fields changed, unanswered questions) · guard (a safety rule or a stop before the final submit — by design)
            other (closed job, extension permission, unknown) */
  const OBST_KIND = {
    login: "login", ext_perm: "other", captcha: "captcha", no_modal: "captcha",
    no_form: "form", no_apply_button: "form", no_button: "form", validation: "form", too_many_steps: "form", questions: "form", requirements: "guard", fit_unknown: "guard", selfheal: "form", unconfirmed: "form", no_profile: "form",
    final: "guard", confirm: "guard", review: "guard", review_edit: "guard", manual: "guard", cv_unverified: "guard",
    closed: "other", disabled: "other", external: "other", external_li: "other", cancelled: "other",
  };
  const kindOf = (a) => {
    if (a.status === "dry_run") return "guard";
    const r = String(a.reason || "");
    if (OBST_KIND[r]) return OBST_KIND[r];
    if (/captcha|كابتشا|recaptcha|hcaptcha|turnstile|robot|429|rate.?limit|too many|حد الطلبات/i.test(r)) return "captcha";
    if (/login|sign.?in|تسجيل الدخول|سجّل دخول|session|نفاذ/i.test(r)) return "login";
    if (/selector|field|حقل|form|نموذج|زر|button|سؤال|question/i.test(r)) return "form";
    if (/guard|safety|أمان|حساس|password|otp|iqama|إقامة|هوية|iban|consent|موافقة|الإرسال/i.test(r)) return "guard";
    return "other";
  };
  const lastAt = (a) => Math.max(a?.appliedAt || 0, a?.at || 0, ...((a?.history || []).map((x) => x.t || 0)));
  /* → { site: { used, cap, kinds: { kind: { n, reason, title } } } } for every site with something to say today */
  function obstacles(apps, ap, extra = {}) {
    const out = {}, d0 = dayStart(), at = (k) => (out[k] ||= { used: usedToday(apps, k), cap: capOf(ap, k), kinds: {} });
    const add = (k, kind, reason, title) => { const o = at(k).kinds; o[kind] ||= { n: 0, reason: "", title: "" }; o[kind].n++; if (reason && !o[kind].reason) o[kind].reason = String(reason).slice(0, 160); if (title && !o[kind].title) o[kind].title = String(title).slice(0, 80); };
    for (const a of Object.values(apps || {})) {
      if (!["needs_user", "failed", "dry_run"].includes(a.status) || lastAt(a) < d0) continue;
      add(siteKey(a) || "?", kindOf(a), a.reason, a.title);
    }
    for (const k of new Set([...Object.keys(ap?.enabled || {}).filter((s) => ap.enabled[s] !== false), ...Object.keys(out), ...Object.values(apps || {}).filter((a) => APPLIED.includes(a.status) && appliedTime(a) >= d0).map(siteKey)])) { const u = usedToday(apps, k), c = capOf(ap, k); if (c > 0 && u >= c) { at(k); out[k].kinds.cap = { n: 1, reason: `${u} من ${c}`, title: "" }; } }
    for (const k of extra.loginBlocked || []) add(k, "login", "", "");
    for (const k of extra.capped || []) { at(k); out[k].kinds.cap ||= { n: 1, reason: `${out[k].used} من ${out[k].cap}`, title: "" }; }
    for (const k of Object.keys(out)) if (!Object.keys(out[k].kinds).length) delete out[k];
    return out;
  }

  /* the same job posted on two sites (same title + same company) is ONE job: never apply to it twice */
  const clean = (s) => HA.norm(String(s || "")).replace(/[^\p{L}\p{N} ]/gu, " ").replace(/\s+/g, " ").trim();
  const HIDDEN_CO = /confidenti|undisclosed|not disclosed|سري|غير معلن|شركه (سريه|خاصه)$/i;       // «Confidential» is not ONE company: two such jobs with the same title are two jobs (v0.4 applications.js)
  const dupKey = (j) => { const t = clean(j.title), c = clean(j.company); return t.length >= 4 && c.length >= 2 && !HIDDEN_CO.test(c) ? t + "|" + c : ""; };
  const appliedKeys = (apps, jobs) => {
    const ks = new Set();
    for (const [id, a] of Object.entries(apps || {})) if (APPLIED.includes(a.status)) { const k = dupKey({ title: a.title || jobs?.[id]?.title, company: a.company || jobs?.[id]?.company }); if (k) ks.add(k); }
    return ks;
  };

  async function snapshot() {
    const [jobs, apps, recs, settings, goals, profile, cv, cvFile, sel, accounts] = [await HA.store.get("jobs", {}), await HA.store.get("apps", {}), await HA.store.get("recruiters", {}), await HA.store.get("settings", {}), await HA.store.get("goals", null), await HA.store.get("profile", null), await HA.store.get("cv", null), await HA.store.get("cvFile", null), await HA.store.get("selection", {}), await HA.store.get("accounts", {})];
    const [ap, gm] = [await HA.applySettings(), await (HA.gmailOn && (await HA.gmailOn()) && HA.gmail?.status ? HA.gmail.status() : Promise.resolve({ connected: false })).catch(() => ({ connected: false }))];
    return { jobs, apps, recs, settings, goals, profile, cv, cvFile, accounts, ap, gm, O: HA.outreach?.cfg?.(settings.outreach) || {}, sel: { jobs: new Set(sel.jobs || []), recs: new Set(sel.recs || []) } };
  }

  const applyOff = (j, s) => s.ap.enabled[j.source] === false && !(j.emails?.length && s.gm.connected && s.ap.enabled.gmail && s.ap.preferEmail !== false);
  /* every fitting job not applied yet (nor already applied under the same title + company), best score first */
  function eligibleJobs(s, loose = false) {
    const done = appliedKeys(s.apps, s.jobs), seen = new Set();
    /* loose = the customer's own filters gave too little: also the jobs whose place is right and that are in HIS field by major / CV (never an excluded word, never another field) */
    const ok = (j) => fits(j) || (loose && j.locOk === true && j.goalOk !== true && jobFit(j, s.goals || {}, { profile: s.profile, cvText: s.cv?.text }) === "field");
    return Object.values(s.jobs).filter((j) => ok(j) && !APPLIED.includes(s.apps[j.id]?.status) && s.apps[j.id]?.reason !== "closed" && !applyOff(j, s))          // a posting found closed is never tried again
      .filter((j) => { const k = dupKey(j); if (k && done.has(k)) return false; if (k) { if (seen.has(k)) return false; seen.add(k); } return true; }).sort((a, b) => (b.score || 0) - (a.score || 0));
  }
  const SOFT_POOL = 8, SOFT_FLOOR = 3.5;
  /* a diagnostics-page run (s.devRun): every job found (or every job ticked) is queued; `bypassed` says what a normal run would have left out and why */
  function jobIds(s, mode, minScore = s.settings?.auto?.minScore ?? 5) {
    const r = jobIds0(s, mode, minScore);
    if (s.devRun !== true) return r;
    const keep = new Set(r.ids), all = Object.values(s.jobs).filter((j) => !applyOff(j, s)).sort((a, b) => (b.score || 0) - (a.score || 0));
    const pick = mode === "selected" ? all.filter((j) => s.sel.jobs.has(j.id)) : all;
    const why = (j) => (APPLIED.includes(s.apps[j.id]?.status) ? "already applied" : j.goalOk === false ? "not one of the chosen job types" : j.locOk === false ? "outside the chosen places" : !fits(j) ? "goal / place not confirmed yet"
      : (j.score || 0) < minScore ? `score ${j.score || 0} below the minimum ${minScore}` : jobFit(j, s.goals || {}, { profile: s.profile, cvText: s.cv?.text }) === "off" ? "outside the field (strict)" : "duplicate, or over the daily / per-site limit");
    return { ...r, ids: pick.map((j) => j.id), left: Math.max(r.left, pick.length), test: true, bypassed: pick.filter((j) => !keep.has(j.id)).map((j) => ({ title: j.title, url: j.url, why: why(j) })) };
  }
  function jobIds0(s, mode, minScore) {
    const el = eligibleJobs(s), sitesOn = Object.keys(s.ap.enabled || {}).filter((k) => s.ap.enabled[k] !== false), left = roomTotal(s.apps, s.ap, [...new Set([...sitesOn, ...el.map((j) => j.source)])]);
    const strict = s.settings?.apply?.strict !== false, inField = (j) => !strict || jobFit(j, s.goals || {}, { profile: s.profile, cvText: s.cv?.text }) !== "off";      // «تقديم صارم» (default): a job outside his field (and not a general one) is never queued
    let pick = mode === "selected" ? el.filter((j) => s.sel.jobs.has(j.id)) : el.filter((j) => (j.score || 0) >= minScore && inField(j));
    /* too few → apply to MORE of what suits him instead of stopping: (1) a softer score floor for jobs in his field, (2) jobs in his field that his own title filter missed (e.g. IT support for a CS graduate) — best first, after the ones above */
    if (mode !== "selected" && strict && pick.length < SOFT_POOL) {
      const have = new Set(pick.map((j) => j.id)), add = (list) => { for (const j of list) if (!have.has(j.id)) { have.add(j.id); pick.push(j); } };
      add(el.filter((j) => (j.score || 0) >= SOFT_FLOOR && inField(j)));
      if (pick.length < SOFT_POOL) add(eligibleJobs(s, true).filter((j) => (j.score || 0) >= SOFT_FLOOR && inField(j)));
    }
    const list = limitBySite(pick, s.apps, s.ap);
    return { ids: list.map((j) => j.id), left, eligible: el.length, soft: pick.length - el.filter((j) => (j.score || 0) >= minScore && inField(j)).length };
  }

  /* recruiters */
  const usable = (ch, r) => (ch === "email" ? !!r.email && r.st?.email !== "sent" : !!r.linkedin && !["sent", "requested"].includes(r.st?.li));
  const startCfg = (s) => { const any = Object.values(s.recs).some((r) => PR(r) < 99); const sf = { industry: "all", priorityOnly: any, perCompany: true, ...(s.O.start || {}) }; if (!any) sf.priorityOnly = false; return sf; };
  function recIds(s, ch, mode) {
    const base = Object.values(s.recs).filter((r) => usable(ch, r)).sort((a, b) => PR(a) - PR(b) || (a.company || "").localeCompare(b.company || "")), sf = startCfg(s);
    const explicit = mode === "selected";
    let ids;
    if (explicit) ids = base.filter((r) => s.sel.recs.has(r.id)).map((r) => r.id);
    else { ids = base.filter((r) => (sf.industry === "all" || r.industry === sf.industry) && (!sf.priorityOnly || PR(r) < 99)).map((r) => r.id); if (sf.perCompany) ids = HA.outreach.limitPerCompany(ids, s.recs, 1); }
    const used = Object.values(s.recs).filter((r) => (ch === "email" ? r.st?.email === "sent" && r.st.emailAt >= dayStart() : ["sent", "requested"].includes(r.st?.li) && r.st.liAt >= dayStart())).length;
    const room = Math.max(0, s.O[ch].dailyCap - used);
    return { ids: ids.slice(0, room), eligible: ids.length, room, explicit, perCompany: !explicit && sf.perCompany ? 1 : 0 };
  }
  /* is this channel allowed to run at all (and if not, why — in the person's words) */
  function channel(s, ch) {
    if (ch === "email") return !s.gm.connected ? { ok: false, why: "Gmail غير مربوط" } : s.ap.enabled.gmail === false ? { ok: false, why: "التقديم بالإيميل (Gmail) متوقف من اللوحة" } : { ok: true };
    if (s.ap.enabled.linkedin === false) return { ok: false, why: "LinkedIn متوقف من اللوحة" };
    if (s.settings.apply?.liMessages === false) return { ok: false, why: "مراسلة المسؤولين على LinkedIn متوقفة" };
    return { ok: true };
  }

  /* the dashboard numbers (today / total / streak / last 7 days) — the same rules the side panel uses */
  const dkey = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  function stats(apps) {
    const rows = Object.values(apps || {}).filter((a) => APPLIED.includes(a.status) && appliedTime(a)), byDay = {};
    for (const a of rows) (byDay[dkey(appliedTime(a))] ||= []).push(a);
    const cur = new Date(); cur.setHours(12, 0, 0, 0); if (!byDay[dkey(Date.now())]) cur.setDate(cur.getDate() - 1);
    let streak = 0; while (byDay[dkey(cur)]) { streak++; cur.setDate(cur.getDate() - 1); }
    const week = Array.from({ length: 7 }, (_, i) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - (6 - i)); const k = dkey(d); return { k, n: byDay[k]?.length || 0 }; });
    return { total: rows.length, today: byDay[dkey(Date.now())]?.length || 0, streak, hitToday: !!byDay[dkey(Date.now())], week };
  }

  /* when no job comes out: the next, gentler change we can try (one change per step). `text` is what the person reads in the countdown (5 seconds, cancellable).
     A step changes the goals (apply) and/or the automation settings (auto: e.g. the lowest match score we accept); `search:false` = scoring only, no new search needed.
     Order: gentler first — level wording, then any job type, any place, one level up, and last the minimum match score. The person's exclusions («استبعد») are never touched. */
  /* the person's field → job titles to search. From the major he typed («التخصص») and, second, from his CV text. Only names of jobs —
     nothing is added to his CV or profile. Keyword → titles (Arabic / English). */
  const CS_MAJOR = /computer|software|informat|\bit\b|cyber|network|data science|artificial|machine learning|(?<![\u0600-\u06FF])(?:ال)?حاس(?:ب|وب)(?!ة)|برمج|معلومات|سيبران|شبكات|بيانات|ذكاء اصطناعي/i;
  const FIELDS = [
    [/civil|structur|construction|مدني|مدنية|إنشا|انشا/i, [["مهندس مدني", "civil engineer"], ["مهندس موقع", "site engineer"], ["مهندس كميات", "quantity surveyor"], ["مهندس إنشائي", "structural engineer"]]],
    [/electric|كهرب/i, [["مهندس كهرباء", "electrical engineer"], ["مهندس صيانة", "maintenance engineer"]]],
    [/mechanic|ميكانيك/i, [["مهندس ميكانيكا", "mechanical engineer"], ["مهندس صيانة", "maintenance engineer"]]],
    [/chemical eng|هندسة كيميائية|الهندسة الكيميائية|هندسه كيميائيه/i, [["مهندس كيميائي", "chemical engineer"], ["مهندس عمليات", "process engineer"]]],
    [/industrial|صناعي|صناعية/i, [["مهندس صناعي", "industrial engineer"], ["مهندس جودة", "quality engineer"]]],
    [CS_MAJOR, [["مطور برمجيات", "software developer"], ["مبرمج", "programmer"], ["مطور ويب", "web developer"], ["مهندس برمجيات", "software engineer"], ["تقنية معلومات", "information technology"], ["دعم فني", "it support"], ["محلل نظم", "systems analyst"], ["محلل بيانات", "data analyst"], ["مهندس شبكات", "network engineer"], ["أمن سيبراني", "cybersecurity analyst"], ["مختبر برمجيات", "qa tester"], ["مدير قواعد بيانات", "database administrator"]]],
    [/account|financ|محاسب|مالي|مالية/i, [["محاسب", "accountant"], ["محلل مالي", "financial analyst"], ["مراجع حسابات", "auditor"]]],
    [/human resource|\bhr\b|موارد بشرية/i, [["أخصائي موارد بشرية", "hr specialist"], ["أخصائي استقطاب", "recruiter"]]],
    [/marketing|تسويق/i, [["أخصائي تسويق", "marketing specialist"], ["تسويق رقمي", "digital marketing"]]],
    [/business|management|إدارة أعمال|ادارة اعمال|إدارة/i, [["مساعد إداري", "administrative assistant"], ["منسق", "coordinator"], ["محلل أعمال", "business analyst"]]],
    [/supply|logistic|لوجست|إمداد|امداد/i, [["سلاسل الإمداد", "supply chain specialist"], ["منسق لوجستي", "logistics coordinator"]]],
    [/architect|عمارة|معماري/i, [["مهندس معماري", "architect"]]],
    [/design|تصميم/i, [["مصمم جرافيك", "graphic designer"], ["مصمم واجهات", "ui ux designer"]]],
    [/nurs|تمريض/i, [["ممرض", "nurse"]]],
    [/pharm|صيدل/i, [["صيدلي", "pharmacist"]]],
    [/law|legal|قانون|حقوق|أنظمة/i, [["مساعد قانوني", "legal assistant"], ["أخصائي قانوني", "legal specialist"]]],
    [/english|translat|ترجمة|لغة إنجليزية|اللغة الانجليزية/i, [["مترجم", "translator"]]],
    [/electronic|إلكترونيات|الكترونيات/i, [["مهندس إلكترونيات", "electronics engineer"]]],
    [/telecom|اتصالات/i, [["مهندس اتصالات", "telecommunications engineer"]]],
    [/petroleum|بترول|نفط/i, [["مهندس بترول", "petroleum engineer"]]],
    [/biomedical|هندسة طبية|طبية حيوية/i, [["مهندس أجهزة طبية", "biomedical engineer"]]],
    [/medicin|surgery|طب بشري|الطب والجراحة|طب وجراحة|\bmbbs\b/i, [["طبيب عام", "general practitioner"], ["طبيب مقيم", "resident doctor"]]],
    [/dentist|dental|طب الأسنان|طب الاسنان|طب أسنان|طب اسنان/i, [["طبيب أسنان", "dentist"]]],
    [/laborator|medical technolog|مختبر|تقنية طبية|تقنيه طبيه/i, [["أخصائي مختبر", "laboratory specialist"], ["فني مختبر", "laboratory technician"]]],
    [/radiolog|أشعة|اشعة/i, [["أخصائي أشعة", "radiology specialist"]]],
    [/physiotherap|physical therapy|علاج طبيعي/i, [["أخصائي علاج طبيعي", "physiotherapist"]]],
    [/public health|health informatic|health administration|الصحة العامة|صحة عامة|معلومات صحية|إدارة صحية|ادارة صحية/i, [["أخصائي صحة عامة", "public health specialist"], ["أخصائي معلومات صحية", "health information specialist"], ["إدارة مستشفيات", "healthcare administrator"]]],
    [/nutrition|dietet|تغذية/i, [["أخصائي تغذية", "clinical dietitian"]]],
    [/physics|فيزياء/i, [["فيزيائي", "physicist"], ["مدرس فيزياء", "physics teacher"]]],
    [/mathemat|statistic|رياضيات|إحصاء|احصاء/i, [["إحصائي", "statistician"], ["محلل بيانات", "data analyst"], ["مدرس رياضيات", "math teacher"]]],
    [/chemistry|الكيمياء|كيمياء/i, [["كيميائي", "chemist"], ["أخصائي مختبر", "laboratory specialist"]]],
    [/biolog|microbio|biotech|أحياء|احياء|تقنية حيوية/i, [["أخصائي أحياء", "biologist"], ["أخصائي مختبر", "laboratory specialist"]]],
    [/geolog|جيولوج/i, [["جيولوجي", "geologist"]]],
    [/environment|بيئة|بيئي/i, [["أخصائي بيئة", "environmental specialist"], ["أخصائي صحة وسلامة", "hse specialist"]]],
    [/safety|سلامة/i, [["أخصائي صحة وسلامة مهنية", "hse officer"], ["مراقب سلامة", "safety officer"]]],
    [/educat|teach|تربية|تربوي|تعليم|معلم/i, [["معلم", "teacher"], ["أخصائي تربوي", "educational specialist"], ["منسق تدريب", "training coordinator"]]],
    [/psycholog|علم النفس|علم نفس/i, [["أخصائي نفسي", "psychologist"], ["مرشد طلابي", "student counselor"]]],
    [/social work|sociolog|خدمة اجتماعية|الخدمة الاجتماعية|علم الاجتماع/i, [["أخصائي اجتماعي", "social worker"]]],
    [/media|journalis|إعلام|اعلام|صحاف/i, [["أخصائي إعلام", "media specialist"], ["محرر محتوى", "content writer"], ["صحفي", "journalist"]]],
    [/public relations|علاقات عامة|العلاقات العامة/i, [["أخصائي علاقات عامة", "public relations specialist"]]],
    [/economic|اقتصاد/i, [["محلل اقتصادي", "economic analyst"], ["محلل مالي", "financial analyst"]]],
    [/banking|مصرف|بنوك/i, [["موظف مصرفي", "banking officer"], ["أخصائي ائتمان", "credit analyst"]]],
    [/shari|islamic|الشريعة|شريعة|دراسات إسلامية|دراسات اسلامية|أصول الدين/i, [["باحث شرعي", "sharia researcher"], ["معلم تربية إسلامية", "islamic studies teacher"]]],
    [/arabic language|arabic literature|لغة عربية|اللغة العربية/i, [["مدقق لغوي", "proofreader"], ["محرر محتوى", "content writer"], ["معلم لغة عربية", "arabic teacher"]]],
    [/agricultur|زراع/i, [["مهندس زراعي", "agricultural engineer"]]],
    [/food|غذاء|أغذية|اغذية/i, [["أخصائي جودة أغذية", "food quality specialist"]]],
    [/tourism|hospitality|سياحة|سياحه|فندق/i, [["أخصائي سياحة", "tourism specialist"], ["منسق فعاليات", "events coordinator"]]],
    [/aviation|طيران/i, [["أخصائي عمليات طيران", "aviation operations specialist"]]],
    /* majors for the newer picker fields (tracks.js HA.CATALOG) */
    [/security stud|criminal|علوم أمنية|العلوم الأمنية|العلوم الامنية/i, [["مشرف أمن", "security supervisor"], ["حارس أمن", "security guard"]]],
    [/real estate|عقار/i, [["إدارة أملاك", "property manager"], ["أخصائي تأجير", "leasing specialist"]]],
    [/renewable|energy|طاقة/i, [["طاقة متجددة", "renewable energy engineer"], ["مهندس عمليات", "process engineer"]]],
    [/military|عسكري|عسكرية|حربية/i, [["عسكري", "military"]]],
    [/hvac|refrigerat|تبريد|تكييف/i, [["فني تكييف", "hvac technician"]]],
    [/aircraft|aeronautic|aerospace|طائرات/i, [["فني صيانة طائرات", "aircraft maintenance technician"]]],
  ];
  /* the broad WORDS of a field (major regex → job-title regex): a job whose title carries one of them is in that field even when the exact title is not in the lists above */
  const FIELD_KW = [
    [CS_MAJOR, /\b(?:software|developer|programmer|web|frontend|front end|backend|back end|full ?stack|mobile|android|ios|network|(?:information |computer )?systems? (?:analyst|administrator|admin|support|developer)|information systems?|database|dba|cyber|information security|infosec|devops|cloud|qa|tester|testing|data (?:analyst|analysis|scientist|engineer|science|warehouse)|analytics|machine learning|ai|it|information technology|technical support|help ?desk|sysadmin|erp|sap)\b|برمج|مطور|شبك|نظم|قواعد بيانات|تحليل بيانات|علم البيانات|محلل بيانات|مهندس بيانات|سيبران|أمن المعلومات|امن المعلومات|تقنية المعلومات|تقنيه المعلومات|دعم فني|ذكاء اصطناعي/i],
    [/account|financ|محاسب|مالي|مالية/i, /\b(?:accountant|accounting|account|audit(?:or)?|finance|financial|payroll|tax|treasury)\b|محاسب|مراجع|مالي|مالية|ذمم|حسابات|رواتب/i],
    [/human resource|\bhr\b|موارد بشرية/i, /\b(?:hr|human resources?|recruit(?:er|ment)?|talent|payroll|employee relations)\b|موارد بشرية|استقطاب|توظيف|شؤون موظفين|شوون موظفين/i],
    [/marketing|تسويق/i, /\b(?:marketing|brand|seo|social media|content|digital|campaign)\b|تسويق|محتوى|إعلان|اعلان|سوشيال/i],
  ];
  /* jobs outside the field that ask for little experience — only when the person agrees (the «general» option) */
  const GENERAL = [["خدمة عملاء", "customer service"], ["مركز اتصال", "call center"], ["موظف إداري", "administrative officer"], ["مساعد إداري", "administrative assistant"], ["موظف استقبال", "receptionist"], ["سكرتير", "secretary"], ["مدخل بيانات", "data entry"], ["دعم فني", "it support"], ["منسق", "coordinator"], ["مندوب مبيعات", "sales executive"]];
  const GENERAL_TEMP = [["وظيفة مؤقتة", "temporary"], ["عمل موسمي", "seasonal"], ["عقد مؤقت", "temporary contract"]];
  const fieldTitles = (text) => { const out = []; for (const [re, list] of FIELDS) if (re.test(String(text || ""))) for (const [ar, en] of list) if (!out.some((x) => x.en === en)) out.push({ ar, en }); return out; };
  const hasT = (goals, t) => (goals.titles || []).some((x) => (typeof x === "string" ? x : x.en || x.ar || "").toLowerCase() === t.en);
  const newOnes = (goals, list) => list.filter((t) => !hasT(goals, t));
  const addTitles = (list) => (g) => ({ ...g, titlesAll: false, titles: [...(g.titles || []), ...list.filter((t) => !hasT(g, t))] });
  const names = (list) => list.slice(0, 4).map((t) => t.ar).join("، ") + (list.length > 4 ? "…" : "");
  /* titles named in the CV itself (the catalogue's names, or the field keywords) — the CV is read for its WORDS only, nothing is invented */
  const cvTitles = (cvText) => {
    const low = String(cvText || "").toLowerCase().slice(0, 12000), out = [];
    for (const gr of HA.CATALOG || []) for (const [ar, en] of gr.items) if ((low.includes(en) || low.includes(ar)) && !out.some((x) => x.en === en)) out.push({ ar, en });
    for (const t of fieldTitles(low)) if (!out.some((x) => x.en === t.en)) out.push(t);
    return out.slice(0, 6);
  };
  /* ---- the field gate: a job is applied to only when it is IN the person's field (his chosen titles, his major, the titles in his CV) or one of the «open to anyone» jobs
     (customer service, call centre, technical support, data entry, reception…). An electrician job for an IT graduate is «off» — never applied to, even when nothing else is left. ---- */
  /* THE list of jobs that any bachelor's holder can take whatever the major (kept in one place; the gate and the search use it). Arabic words are compared after HA.norm (ة/ه، أ/ا …). */
  const GEN_AR = ["خدمة العملاء", "خدمة عملاء", "علاقات العملاء", "نجاح العملاء", "تجربة العملاء", "سعادة العملاء", "مركز اتصال", "مركز الاتصال", "مركز اتصالات", "كول سنتر", "موظف استقبال", "موظفة استقبال", "استقبال", "سكرتير", "سكرتيرة", "سكرتاريا", "مساعد إداري", "مساعدة إدارية", "موظف إداري", "موظفة إدارية", "أخصائي إداري", "أخصائية إدارية", "مسؤول إداري", "شؤون إدارية", "مدخل بيانات", "إدخال بيانات", "موظف إدخال", "دعم فني", "مكتب المساعدة", "مساعد مكتب", "موظف مكتب", "موظف أرشيف", "أرشفة", "مساعد تنفيذي", "مساعد شخصي", "مندوب مبيعات", "مندوبة مبيعات", "موظف مبيعات", "موظفة مبيعات", "مستشار مبيعات", "ممثل مبيعات", "مبيعات هاتفية", "تسويق هاتفي", "منسق", "منسقة", "مؤقت", "موسمي", "علاقات حكومية"];
  const GEN_EN = ["customer (?:service|care|support|success|experience|happiness|relations?)", "call ?cent(?:er|re)", "contact ?cent(?:er|re)", "help ?desk", "service desk", "(?:it|technical|tech|desktop) support", "receptionist", "front desk", "secretary", "(?:administrative|admin|executive|personal|office) assistant", "(?:administrative|admin) (?:officer|coordinator|specialist|clerk|executive)", "office (?:administrator|clerk|coordinator)", "data entry", "document control(?:ler)?", "coordinator", "sales (?:executive|representative|rep|associate|advisor|consultant|agent)", "inside sales", "tele ?sales", "tele ?marketing", "temporary", "seasonal", "government relations"];
  const GENERAL_RE = new RegExp(GEN_AR.map((x) => HA.norm(x)).join("|") + "|\\b(?:" + GEN_EN.join("|") + ")\\b", "i");
  const isGeneral = (job) => GENERAL_RE.test(HA.norm([job?.title, ...(job?.titles || [])].filter(Boolean).join(" | ")));
  /* → "field" | "general" | "off" */
  const jobFit = (job, goals = {}, ctx = {}) => {
    if (!job) return "field";
    const explicit = !goals.titlesAll && (goals.titles || []).length;
    if (explicit && HA.goalCheck(job, goals).ok === true) return "field";
    const mine = [...fieldTitles(String(ctx.profile?.eduMajor || "")), ...cvTitles(ctx.cvText || ctx.cv?.text || "")];
    if (mine.length && HA.goalCheck(job, { titles: mine, exclude: goals.exclude }).ok === true) return "field";
    const major = String(ctx.profile?.eduMajor || ""), jt = [job?.title, ...(job?.titles || [])].filter(Boolean).join(" | ");
    if (major && FIELD_KW.some(([m, k]) => m.test(major) && k.test(jt)) && HA.goalCheck(job, { titles: [], exclude: goals.exclude }).ok !== false) return "field";
    if (HA.goalCheck(job, { titles: [], exclude: goals.exclude }).ok === false) return "off";            // an excluded word
    if (isGeneral(job)) return "general";
    return "off";
  };

  /* ctx: { profile, cvText, skip:Set of step ids the person said no to }. Order: level → his field (major, then CV) → place → (asked) general jobs → one level up → any job → lower match score */
  function widenStep(goals, auto = {}, ctx = {}) {
    const t = goals.tracks || [], skip = ctx.skip || new Set(), ok = (st) => (st && !skip.has(st.id) ? st : null);
    if (t.includes("intern")) return { id: "intern>fresh", search: true, text: "نحوّل الهدف من «تدريب» إلى «خريج جديد»", apply: (g) => ({ ...g, tracks: [...new Set(g.tracks.map((x) => (x === "intern" ? "fresh" : x)))] }) };
    if (t.includes("fresh") && !t.includes("entry")) return { id: "fresh+entry", search: true, text: "نضيف «مستوى مبتدئ (Entry level)» جنب «خريج جديد»", apply: (g) => ({ ...g, tracks: [...new Set([...g.tracks, "entry"])] }) };
    if (!goals.titlesAll || ctx.strict !== false) {
      const major = String(ctx.profile?.eduMajor || "").trim(), byMajor = newOnes(goals, fieldTitles(major));
      const s1 = byMajor.length && ok({ id: "major", search: true, text: `نبحث حسب تخصصك (${major.slice(0, 40)}): ${names(byMajor)}`, apply: addTitles(byMajor), titles: byMajor });
      if (s1) return s1;
      const byCv = newOnes(goals, cvTitles(ctx.cvText));
      const s2 = byCv.length && ok({ id: "cv", search: true, text: `نبحث حسب مجال سيرتك: ${names(byCv)} — ونكيّف سيرتك لكل وظيفة`, apply: addTitles(byCv), titles: byCv });
      if (s2) return s2;
    }
    if (!goals.placesAll) return { id: "places>all", search: true, ask: true, text: "نوسّع المكان إلى كل مدن السعودية", apply: (g) => ({ ...g, placesAll: true }) };
    if ((!goals.titlesAll || ctx.strict !== false) && !skip.has("general")) {
      const gen = newOnes(goals, GENERAL.map(([ar, en]) => ({ ar, en })));
      if (gen.length) {
        const ms = Math.min(auto.minScore ?? 5, 4);
        return { id: "general", search: true, ask: auto.general !== true, titles: gen, auto: { minScore: ms },
          text: auto.general === true ? `نقدّم كمان على وظائف عامة ما تحتاج خبرة عالية: ${names(gen)}` : `نقدّم على وظائف عامة ما تحتاج خبرة عالية (${names(gen)}) حتى لو مو من تخصصك`,
          apply: (g) => ({ ...addTitles(gen)(g), tracks: [...new Set([...(g.tracks || []).filter((x) => x !== "intern"), "fresh", "entry"])] }) };
      }
    }
    if (!t.includes("mid")) return { id: "tracks+mid", search: true, text: "نضيف «متوسط الخبرة» (2–5 سنوات) لمساراتك", apply: (g) => ({ ...g, tracks: [...new Set([...(g.tracks || []), "mid"])] }) };
    if (!goals.titlesAll && ctx.strict === false) return { id: "titles>all", search: true, text: "نبحث في كل الوظائف بدل الأنواع اللي حددتها", apply: (g) => ({ ...g, titlesAll: true }) };
    if ((auto.minScore ?? 5) > 3) return { id: "minScore3", search: false, text: "نقبل الوظائف حتى لو التطابق ضعيف (وحتى لو مستواها أعلى من مسارك) — الأقوى أول", apply: (g) => g, auto: { minScore: 3 } };
    /* the very last rung: temporary / seasonal jobs (open to anyone) — only when he says yes */
    if (!skip.has("temp")) {
      const tmp = newOnes(goals, GENERAL_TEMP.map(([ar, en]) => ({ ar, en })));
      if (tmp.length) return { id: "temp", search: true, ask: true, titles: tmp, auto: { minScore: Math.min(auto.minScore ?? 5, 3) }, text: `نقدّم كمان على وظائف مؤقتة وموسمية (${names(tmp)}) — ما تحتاج تخصص`, apply: addTitles(tmp) };
    }
    return null;
  }

  /* the order the channels go in («طابور»): the person arranges it; anything missing is appended in the default order */
  const CHANNELS = [["email", "✉ التقديم بالإيميل (Gmail)"], ["linkedin", "LinkedIn"], ["jadarat", "جدارات"], ["bayt", "Bayt"], ["others", "باقي المواقع (GulfTalent، Naukrigulf، Indeed، روابط الإعلانات)"], ["recruiters", "مراسلة مسؤولي التوظيف (إيميل + LinkedIn)"]];
  const ORDER = (auto = {}) => { const ids = CHANNELS.map((c) => c[0]), mine = (Array.isArray(auto.order) ? auto.order : []).filter((x) => ids.includes(x)); return [...new Set([...mine, ...ids])]; };
  /* which channels the person ticked in «ترتيب التقديم» (default: all) — only those run, in the saved order */
  const ORDER_ON = (auto = {}) => { const all = ORDER(auto), on = Array.isArray(auto.orderOn) ? auto.orderOn.filter((x) => all.includes(x)) : null; return on && on.length ? all.filter((k) => on.includes(k)) : all; };
  /* «وظايف تناسبك»: the titles the person's major and CV point to (catalogue names only — the same lists the field gate uses), for him to add to his goals */
  const suggestTitles = (major, cvText) => { const out = []; const byMajor = fieldTitles(String(major || "")); for (const t of byMajor.length ? byMajor : cvTitles(cvText))   /* the major decides; the CV words (e.g. «English» → translator) only when no major is known */ if (!out.some((x) => x.en === t.en)) out.push(t); return out.slice(0, 10); };
  /* «ما نقدّم في موقع غير موثوق ولا شركة وهمية»: is this company site safe to apply / make an account on? Only the address, the company name and the page's own words.
     scam  → skip the job (asks for a fee / payment / bank details, contact only by WhatsApp / Telegram, «guaranteed job», free website builders, link shorteners, an IP or punycode address);
     trusted → a known applicant-tracking system / job site, or an address that carries the company's own name; anything else → unknown: the agent may still read it, but never makes an account there. */
  const ATS_HOST = /(^|\.)(myworkdayjobs\.com|workday\.com|greenhouse\.io|lever\.co|successfactors\.(com|eu)|sapsf\.(com|eu)|taleo\.net|oraclecloud\.com|smartrecruiters\.com|icims\.com|jobvite\.com|ashbyhq\.com|bamboohr\.com|recruitee\.com|workable\.com|teamtailor\.com|breezy\.hr|personio\.(de|com)|zohorecruit\.(com|eu|in|sa)|applytojob\.com|avature\.net|csod\.com|eightfold\.ai|phenompeople\.com|ultipro\.com|paylocity\.com|linkedin\.com|bayt\.com|jadarat\.sa|indeed\.com|gulftalent\.com|naukrigulf\.com)$/i;
  const NO_SIGNUP = /(^|\.)(gov\.sa|nafath\.sa|absher\.sa|iam\.gov\.sa)$|bank|pay(ment)?s?\b|wallet/i;   // never an account here
  const FREE_HOST = /(^|\.)(blogspot\.com|wixsite\.com|weebly\.com|sites\.google\.com|forms\.gle|docs\.google\.com|github\.io|netlify\.app|vercel\.app|000webhostapp\.com|ngrok(-free)?\.(io|app)|godaddysites\.com|jimdosite\.com|webflow\.io|carrd\.co|linktr\.ee|bit\.ly|tinyurl\.com|cutt\.ly|rebrand\.ly|t\.me|wa\.me)$/i;
  const BAD_TLD = /\.(xyz|top|click|buzz|icu|loan|monster|cyou|rest|quest|sbs|cfd|tk|ml|ga|cf|gq)$/i;
  const RED = [[/\b(registration|processing|application|training|visa|onboarding)\s+fees?\b|\bpay (a |the )?(fee|deposit)\b|رسوم (تسجيل|التسجيل|التقديم|معالجة|المعالجة|التدريب|التأشيرة)|ادفع (مبلغ|رسوم)|تحويل (مبلغ|بنكي)/i, "يطلب رسوم أو دفع"],
    [/wire transfer|western union|moneygram|bitcoin|\busdt\b|crypto ?(wallet|payment)/i, "يطلب تحويل أموال أو عملات رقمية"],
    [/\b(iban|card number|cvv|bank account (number|details))\b|رقم (الآيبان|الايبان|البطاقة)|بيانات (حسابك )?البنكي/i, "يطلب بيانات بنكية"],
    [/guaranteed (job|placement|employment)|وظيفة مضمونة|توظيف مضمون|قبول مضمون/i, "يعد بوظيفة مضمونة"],
    [/(contact|message|reach) (us|hr|the recruiter)? ?(only )?(on|via|through) (whatsapp|telegram)|تواصل (معنا )?(عبر|على|في) (الواتس|واتساب|الواتساب|تيليجرام|التليجرام)/i, "التواصل بالواتساب أو تيليجرام فقط"]];
  const CO_STOP = new Set(["company", "co", "ltd", "limited", "llc", "inc", "group", "holding", "holdings", "saudi", "arabia", "ksa", "the", "and", "for", "est", "establishment", "international", "intl", "services", "solutions", "trading", "contracting", "al"]);
  function siteTrust(url, company, text) {
    let u; try { u = new URL(url); } catch { return { level: "scam", why: "عنوان غير صالح" }; }
    const host = u.hostname.toLowerCase(), why = [];
    if (u.protocol !== "https:") why.push("الموقع بدون https");
    if (/^\d{1,3}(\.\d{1,3}){3}$|^\[/.test(host)) why.push("العنوان رقم IP بدل اسم");
    if (/(^|\.)xn--/.test(host)) why.push("عنوان بحروف مموّهة (punycode)");
    if (FREE_HOST.test(host)) why.push("موقع مجاني أو رابط مختصر — مو موقع شركة");
    if (BAD_TLD.test(host)) why.push("نطاق يكثر فيه الاحتيال");
    const t = String(text || "").slice(0, 8000);
    for (const [re, w] of RED) if (re.test(t)) why.push(w);
    if (why.length) return { level: "scam", why: why.join("، "), host };
    if (ATS_HOST.test(host)) return { level: "trusted", host, signup: !NO_SIGNUP.test(host) };
    const toks = String(company || "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((w) => w.length >= 3 && !CO_STOP.has(w));
    const flat = host.replace(/[^a-z0-9]/g, "");
    if (toks.length && toks.some((w) => flat.includes(w))) return { level: "trusted", host, signup: !NO_SIGNUP.test(host) };
    return { level: "unknown", host, why: "ما قدرنا نربط الموقع باسم الشركة", signup: false };
  }
  HA.plan = { siteTrust, otherNat, suggestTitles, jobFit, isGeneral, ORDER_ON, APPLIED, PR, fits, todayCount, appliedTime, siteKey, capOf, SITE_MAX, obstacles, obstacleKind: kindOf, usedToday, limitBySite, roomTotal, dupKey, appliedKeys, snapshot, eligibleJobs, jobIds, recIds, channel, usable, startCfg, stats, widenStep, applyOff, fieldTitles, cvTitles, GENERAL, CHANNELS, ORDER };
})(globalThis);
