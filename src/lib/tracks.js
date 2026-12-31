/* Career tracks, job-type catalogue, search-URL builders, level inference and fit scoring (1–10).
   Fresh-graduate and entry-level are deliberately separate tracks. Fit-score idea ported from ApplyPilot (re-written, not copied). */
(function (g) {
  const HA = g.HA;

  HA.TRACKS = [
    { id: "intern", ar: "تدريب تعاوني / متدرب", desc: "للطلاب: تدريب تعاوني أو تدريب منتهي بالتوظيف", years: [0, 0], li: "1", mod: { en: ["intern", "co-op"], ar: ["تدريب تعاوني", "متدرب"] } },
    { id: "fresh", ar: "خريج جديد", desc: "حديث التخرج، بدون خبرة أو أقل من سنة", years: [0, 1], li: "2", mod: { en: ["fresh graduate", "graduate"], ar: ["خريج", "حديث التخرج"] } },
    { id: "entry", ar: "مستوى مبتدئ (Entry level)", desc: "من سنة إلى سنتين خبرة", years: [1, 2], li: "2", mod: { en: ["junior", "entry level"], ar: ["مبتدئ"] } },
    { id: "mid", ar: "متوسط الخبرة", desc: "من 3 إلى 5 سنوات", years: [3, 5], li: "3,4", mod: { en: [], ar: [] } },
    { id: "senior", ar: "خبير / أول", desc: "من 6 إلى 10 سنوات", years: [6, 10], li: "4", mod: { en: ["senior"], ar: ["أول"] } },
    { id: "lead", ar: "قيادي / مدير", desc: "إدارة فرق وأقسام", years: [8, 99], li: "5,6", mod: { en: ["manager", "head"], ar: ["مدير"] } },
  ];
  const ORDER = HA.TRACKS.map((t) => t.id);

  /* job-type catalogue — THE list the «هدفك الوظيفي» picker shows. One field = { g: Arabic name, en: English name (for search), items }.
     One title = [Arabic, English, optional extra search words]. The English value is what a saved goal is matched by: never rename one,
     only add (a renamed value un-ticks it for everyone who chose it). A new field or title is one line here; the picker, its search and
     the job matching pick it up with no other change. */
  HA.CATALOG = [
    { g: "هندسة", en: "engineering", items: [["مهندس مدني", "civil engineer"], ["مهندس موقع", "site engineer"], ["مهندس كهرباء", "electrical engineer"], ["مهندس ميكانيكا", "mechanical engineer"], ["مهندس معماري", "architect", "architecture"], ["مهندس مشاريع", "project engineer"], ["مهندس جودة", "quality engineer", "qa qc"], ["مهندس صيانة", "maintenance engineer"], ["مهندس تخطيط", "planning engineer", "planner"], ["مهندس كيميائي", "chemical engineer"], ["مهندس صناعي", "industrial engineer"], ["مساح", "surveyor", "مساحة"], ["مدير مشاريع", "project manager", "pmp"]] },
    { g: "تقنية المعلومات", en: "it technology software", items: [["مطور برمجيات", "software developer", "مبرمج programmer"], ["مطور ويب", "web developer", "frontend backend"], ["محلل بيانات", "data analyst"], ["عالم بيانات", "data scientist"], ["ذكاء اصطناعي", "machine learning engineer", "ai ml"], ["مهندس شبكات", "network engineer"], ["أمن سيبراني", "cybersecurity analyst", "security soc"], ["مهندس سحابة", "cloud engineer", "aws azure devops"], ["مهندس DevOps", "devops engineer"], ["مختبر برمجيات", "qa tester", "test quality"], ["مدير منتج", "product manager"], ["أخصائي ERP / SAP", "sap consultant", "erp"], ["دعم فني", "it support", "help desk"], ["مصمم واجهات", "ui ux designer"]] },
    { g: "محاسبة ومالية", en: "accounting finance", items: [["محاسب", "accountant"], ["محلل مالي", "financial analyst"], ["مراجع حسابات", "auditor", "audit"], ["أخصائي رواتب", "payroll specialist"], ["أخصائي زكاة وضريبة", "tax specialist", "zakat vat"], ["موظف بنك", "bank teller", "banking"], ["أخصائي تحصيل", "collection specialist", "collections"], ["أمين صندوق", "cashier"]] },
    { g: "موارد بشرية", en: "human resources hr", items: [["أخصائي موارد بشرية", "hr specialist"], ["أخصائي استقطاب", "recruiter", "talent acquisition"], ["شؤون موظفين", "hr coordinator"], ["أخصائي تدريب وتطوير", "training specialist", "learning development"]] },
    { g: "مبيعات وتسويق", en: "sales marketing", items: [["مندوب مبيعات", "sales executive"], ["مبيعات تجزئة", "retail sales", "بائع محل"], ["مشرف معرض", "store supervisor", "showroom"], ["أخصائي تسويق", "marketing specialist"], ["تسويق رقمي", "digital marketing"], ["مدير حساب", "account manager"]] },
    { g: "إدارة ومكتبية", en: "admin office", items: [["مساعد إداري", "administrative assistant"], ["سكرتير تنفيذي", "executive assistant"], ["منسق", "coordinator"], ["موظف استقبال", "receptionist"], ["مدخل بيانات", "data entry"], ["مدير عمليات", "operations manager"]] },
    { g: "خدمة العملاء", en: "customer service", items: [["خدمة عملاء", "customer service"], ["مركز اتصال", "call center", "contact centre"], ["نجاح العملاء", "customer success"]] },
    { g: "لوجستيات ومشتريات", en: "logistics procurement", items: [["سلاسل الإمداد", "supply chain specialist"], ["منسق لوجستي", "logistics coordinator"], ["مشتريات", "procurement specialist", "purchasing buyer"], ["أمين مستودع", "warehouse", "storekeeper"]] },
    { g: "صحة", en: "health medical", items: [["طبيب", "physician", "doctor طبيب عام"], ["طبيب أسنان", "dentist"], ["ممرض", "nurse"], ["صيدلي", "pharmacist"], ["فني مختبر", "lab technician"], ["أخصائي أشعة", "radiology technician"], ["أخصائي علاج طبيعي", "physiotherapist"], ["أخصائي تغذية", "dietitian", "nutritionist"], ["إدارة صحية", "healthcare administrator", "health administration"]] },
    { g: "أمن وسلامة", en: "security safety hse", items: [["حارس أمن", "security guard", "security officer"], ["مشرف أمن", "security supervisor"], ["مهندس سلامة", "hse engineer", "safety engineer"], ["مسؤول سلامة", "hse officer", "safety officer"], ["مشرف سلامة", "safety supervisor"]] },
    { g: "ضيافة وسياحة", en: "hospitality tourism hotel", items: [["موظف استقبال فندق", "front office agent", "hotel front desk"], ["علاقات الضيوف", "guest relations"], ["مرشد سياحي", "tour guide"], ["منسق فعاليات", "event coordinator", "events"], ["طاهٍ", "chef", "cook"], ["مشرف مطعم", "restaurant supervisor", "f&b"]] },
    { g: "إعلام واتصال", en: "media communication pr", items: [["صحفي", "journalist", "reporter"], ["أخصائي علاقات عامة", "public relations specialist", "pr"], ["إدارة حسابات التواصل", "social media specialist"], ["صانع محتوى", "content creator", "content writer"], ["مونتير فيديو", "video editor", "montage"], ["مصور", "photographer"]] },
    { g: "عقار وتطوير", en: "real estate property", items: [["إدارة أملاك", "property manager", "property management"], ["وسيط عقاري", "real estate broker", "agent"], ["أخصائي تأجير", "leasing specialist", "leasing"], ["إدارة مرافق", "facility manager", "facilities"]] },
    { g: "نفط وغاز وطاقة", en: "oil gas energy", items: [["مهندس بترول", "petroleum engineer"], ["مهندس عمليات", "process engineer"], ["مشغل مصنع", "plant operator", "operator"], ["طاقة متجددة", "renewable energy engineer", "solar wind"]] },
    { g: "طيران", en: "aviation airline airport", items: [["مضيف طيران", "cabin crew", "flight attendant"], ["فني صيانة طائرات", "aircraft maintenance technician", "ame"], ["عمليات أرضية", "ground operations"], ["موظف خدمات مطار", "airport services agent", "check-in"]] },
    { g: "سائقون وفنيون", en: "drivers technicians trades", items: [["سائق", "driver"], ["سائق توصيل", "delivery driver", "courier مندوب توصيل"], ["فني كهرباء", "electrician"], ["فني تكييف", "hvac technician", "ac"], ["ميكانيكي", "auto mechanic", "mechanic"], ["لحام", "welder"], ["سباك", "plumber"], ["فني صيانة", "maintenance technician"]] },
    { g: "حكومي وعسكري", en: "government military", items: [["عسكري", "military", "جندي soldier"], ["ضابط", "military officer"], ["موظف حكومي", "government employee", "public sector"], ["إداري حكومي", "government administrator"]] },
    { g: "تدريب وحديثو تخرج", en: "internship graduates trainee", items: [["تدريب تعاوني", "co-op", "cooperative coop intern internship"], ["برنامج تطوير الخريجين", "graduate development program", "gdp"], ["متدرب إداري", "management trainee", "mt"], ["تمهير", "tamheer", "on the job training"]] },
    { g: "تعليم", en: "education teaching", items: [["معلم", "teacher"], ["مدرب", "trainer", "instructor"], ["معلمة رياض أطفال", "kindergarten teacher"]] },
    { g: "قانون", en: "legal law", items: [["مستشار قانوني", "legal advisor", "lawyer محامي"], ["مساعد قانوني", "legal assistant", "paralegal"]] },
    { g: "تصميم", en: "design creative", items: [["مصمم جرافيك", "graphic designer"], ["مصمم داخلي", "interior designer"], ["مصمم موشن", "motion graphics designer", "animation"]] },
  ];
  HA.CITIES = [
    ["الرياض", "Riyadh"], ["جدة", "Jeddah"], ["الدمام", "Dammam"], ["الخبر", "Khobar"], ["مكة المكرمة", "Makkah"], ["المدينة المنورة", "Madinah"],
    ["الجبيل", "Jubail"], ["ينبع", "Yanbu"], ["أبها", "Abha"], ["تبوك", "Tabuk"], ["القصيم", "Qassim"], ["نيوم", "NEOM"],
  ];
  /* the city written in the CV's header (under the name: «Jeddah, Saudi Arabia») — used when «ملفي» has no city */
  const CITY_ALT = { Jeddah: /jedd?ah|jiddah|جد[ةه]/i, Makkah: /makkah|mecca|مك[ةه]/i, Madinah: /madinah|medina|المدين[ةه] المنور/i, Khobar: /khobar|الخبر/i, Riyadh: /riyadh|الرياض/i, Dammam: /dammam|الدمام/i };
  HA.cityFromCv = (text) => {
    const head = String(text || "").slice(0, 700);
    let best = null;
    for (const [ar, en] of HA.CITIES) { const re = CITY_ALT[en] || new RegExp(en + "|" + ar, "i"), at = head.search(re); if (at >= 0 && (!best || at < best.at)) best = { at, en }; }
    return best?.en || "";
  };
  /* kind "site": we search AND apply on the site itself. kind "listing": an announcements site — we sort its ads and apply through
     the official link in each ad (or by e-mail when the ad has one). `countries`: which GCC countries it covers. */
  const ALLC = ["sa", "ae", "qa", "kw", "bh", "om"];
  HA.PLATFORMS = [
    { id: "linkedin", ar: "LinkedIn", kind: "site", countries: ALLC, url: "https://www.linkedin.com/jobs/", note: "يحتاج حسابك مسجّل دخول في المتصفح" },
    { id: "bayt", ar: "Bayt", kind: "site", countries: ALLC, url: "https://www.bayt.com/", note: "bayt.com" },
    { id: "jadarat", ar: "جدارات", kind: "site", countries: ["sa"], url: "https://jadarat.sa/", note: "المنصة الوطنية للتوظيف (تسجيل الدخول عبر نفاذ) — السعودية فقط" },
    { id: "gulftalent", ar: "GulfTalent", kind: "site", countries: ALLC, url: "https://www.gulftalent.com/", note: "gulftalent.com — وظائف السعودية" },
    { id: "naukrigulf", ar: "Naukrigulf", kind: "site", countries: ALLC, url: "https://www.naukrigulf.com/", note: "naukrigulf.com — وظائف السعودية" },
    { id: "indeed", ar: "Indeed", kind: "site", countries: ALLC, url: "https://www.indeed.com/", note: "قد يطلب اختبار تحقق بشري — تكمله أنت" },
    { id: "awamir", ar: "أوامر توظيف", kind: "listing", countries: ["sa"], url: "https://www.awamirtawzif.com/", note: "بحث فقط — افتح الإعلان وقدّم بنفسك من الرابط الرسمي" },
    { id: "ejob3", ar: "كل الوظائف", kind: "listing", countries: ["sa"], url: "https://www.ejob3.com/", note: "بحث فقط — افتح الإعلان وقدّم بنفسك من الرابط الرسمي" },
  ];
  HA.PNAME = Object.fromEntries(HA.PLATFORMS.map((p) => [p.id, p.ar]));


  /* Arabic → canonical English tokens so Arabic titles match English postings and vice-versa */
  const SYN = { مهندس: "engineer", مهندسه: "engineer", محاسب: "accountant", محاسبه: "accounting", مبرمج: "developer", مطور: "developer", برمجيات: "software", بيانات: "data", محلل: "analyst", تحليل: "analyst", مبيعات: "sales", مندوب: "sales", تسويق: "marketing", موارد: "hr", بشريه: "hr", استقطاب: "recruiter", اداري: "administrative", اداريه: "administrative", مساعد: "assistant", سكرتير: "secretary", منسق: "coordinator", عملاء: "customer", خدمه: "service", مشتريات: "procurement", لوجستي: "logistics", لوجستيات: "logistics", مستودع: "warehouse", امدادات: "supply", ممرض: "nurse", ممرضه: "nurse", صيدلي: "pharmacist", مختبر: "lab", معلم: "teacher", قانوني: "legal", مصمم: "designer", مشاريع: "project", مدير: "manager", عمليات: "operations", كهرباء: "electrical", مدني: "civil", ميكانيكا: "mechanical", كيميايي: "chemical", صناعي: "industrial", سلامه: "hse", شبكات: "network", سيبراني: "cybersecurity", امن: "security", دعم: "support", فني: "technical", مالي: "financial", ماليه: "finance", مراجع: "auditor", حسابات: "accounts", موظفين: "hr", شيون: "affairs", موقع: "site", استقبال: "reception", ادخال: "entry", هندسه: "engineer", هندسيه: "engineer", مدنيه: "civil", كهربايه: "electrical", ميكانيكيه: "mechanical", صناعيه: "industrial", برمجه: "developer", مبرمج: "developer", support: "service", programmer: "developer", representative: "rep", representatives: "rep", agent: "rep" };
  const LEVELW = new Set("junior senior sr jr fresh graduate graduates grad intern internship trainee entry level lead head principal associate خريج جديد متدرب مبتدئ تدريب تعاوني حديث التخرج اول".split(" ").map(HA.norm));
  const GENERIC = new Set("job jobs position vacancy opening full time part team member specialist officer مطلوب وظيفه وظيفة شاغره فرصه".split(" ").map(HA.norm));
  const canon = (w) => SYN[w] || w;
  const titleTokens = (s) => [...new Set(HA.tokens(s).map(canon).filter((w) => w.length > 1 && !LEVELW.has(w) && !GENERIC.has(w)))];

  /* light English stemmer used ONLY for the strict goal match: accountant≈accounting, engineer≈engineering, manager≈management */
  const stemEn = (w) => { w = w.replace(/^account(?:ant|ants|ing)$/, "accountg"); for (let i = 0; i < 2; i++) { const n = w.replace(/(ing|ers|er|ors|or|ants|ant|ists|ist|ions|ion|ments|ment|s)$/, ""); if (n.length >= 4 && n !== w) w = n; else break; } return w.replace(/e$/, ""); };
  const gateTokens = (s) => titleTokens(s).map((w) => (/^[a-z]+$/.test(w) ? stemEn(w) : w));
  /* wanted token-set → alternatives (a "developer" target also accepts "engineer": Software Engineer ≈ Software Developer) */
  const altSets = (set) => { const out = [set]; const i = set.indexOf(stemEn("developer")); if (i >= 0 && set.length > 1) out.push(set.map((x, k) => (k === i ? stemEn("engineer") : x))); return out; };

  /* ---------------- search URLs ---------------- */
  const enc = encodeURIComponent;
  const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  HA.buildQuery = (title, track, lang) => {
    const m = track.mod[lang] || [];
    if (!title) return m.length && track.id !== "mid" ? m[0] : "";          // «كل الوظائف»: only the level word (or nothing)
    return m.length && track.id !== "mid" ? `${title} ${m[0]}` : title;
  };
  const byIdP = (id) => HA.PLATFORMS.find((p) => p.id === id);
  const gccCountry = (spec) => spec.country || HA.places.byId.sa;
  /* LinkedIn's own place ids for the six GCC countries: a country-level search is pinned to the right country (a bare name can fall back to the account's home country) */
  const LI_GEO = { sa: "100459316", ae: "104305776", qa: "104170880", kw: "103239229", bh: "100425729", om: "103619019" };
  /* spec = { country, place, label } from HA.places.specs */
  HA.searchUrl = (platform, { title, track, spec, remote }) => {
    const en = title ? title.en || title : "", ar = title ? title.ar || title : "";
    const c = gccCountry(spec), place = spec.place;
    const locName = place ? (place.kind === "custom" ? place.search : place.search + (c.id ? ", " + c.en : "")) : c.en;
    if (platform === "linkedin") {
      const q = HA.buildQuery(en, track, "en");
      return `https://www.linkedin.com/jobs/search/?keywords=${enc(q)}&location=${enc(locName)}${!place && LI_GEO[c.id] ? "&geoId=" + LI_GEO[c.id] : ""}${track.li ? "&f_E=" + enc(track.li) : ""}&f_TPR=r2592000&sortBy=DD${remote ? "&f_WT=2" : ""}`;
    }
    if (platform === "bayt") {
      const q = slug(HA.buildQuery(en, track, "en"));
      const city = place?.bayt || "";
      return `https://www.bayt.com/en/${c.slug}/jobs/${q ? q + "-jobs" : "jobs"}${city ? "-in-" + city : ""}/`;
    }
    if (platform === "jadarat") return `https://jadarat.sa/Jadarat/ExploreJobs#ha-q=${enc(ar)}`;
    if (platform === "gulftalent") return en ? `https://www.gulftalent.com/${c.slug}/jobs/title/${slug(en)}` : `https://www.gulftalent.com/${c.slug}/jobs`;
    if (platform === "naukrigulf") {
      const where = place?.bayt || c.slug, q = slug(HA.buildQuery(en, track, "en"));
      return `https://www.naukrigulf.com/${q ? q + "-" : ""}jobs-in-${where}`;
    }
    if (platform === "indeed") return `https://${c.indeed}.indeed.com/jobs?q=${enc(HA.buildQuery(en, track, "en"))}&l=${enc(place ? place.search : "")}&sort=date&fromage=30`;
    if (platform === "awamir") return "https://www.awamirtawzif.com/jobs";
    if (platform === "ejob3") { const head = String(ar).trim().split(/\s+/)[0]; return head ? `https://www.ejob3.com/jobs?q=${enc(head)}` : "https://www.ejob3.com/jobs"; }   // ads list several positions: search the head word, the strict check decides
    return "";
  };

  /* Build the ordered plan of searches (interleaved so every track/platform is covered before the cap). */
  HA.buildPlan = (goals, cap = 28) => {
    let tracks = HA.TRACKS.filter((t) => (goals.tracks || []).includes(t.id));
    if (!tracks.length) tracks = [{ id: "any", ar: "أي مستوى", years: [0, 30], li: "", mod: { en: [], ar: [] } }];          // no level chosen = every level (no filter), never «search nothing»
    const titles = goals.titlesAll || !(goals.titles || []).length ? [null] : goals.titles.map((t) => (typeof t === "string" ? { ar: t, en: t } : t));
    const specs = HA.places.specs(goals);
    const remote = (goals.workModes || []).includes("remote") && !(goals.workModes || []).some((m) => m !== "remote");
    const buckets = [], seenUrl = new Set();
    /* announcement sites («كل الوظائف» / «أوامر توظيف»): part of the search from the first step — their list page, whatever goals are (or aren't) set */
    for (const pl of goals.platforms || []) {
      const P = byIdP(pl); if (!P || P.kind !== "listing") continue;
      const url = P.url.replace(/\/$/, "") + "/jobs";
      if (!seenUrl.has(url)) { seenUrl.add(url); buckets.push([{ platform: pl, track: tracks[0]?.id || "", title: "كل الوظائف", city: "", url }]); }
    }
    for (const tr of tracks) for (const pl of goals.platforms || []) {
      const P = byIdP(pl); if (!P) continue;
      const list = [];
      const sCountry = (sp) => (sp.country ? sp.country.id : "sa");
      const usable = specs.filter((sp) => P.countries.includes(sCountry(sp)));
      const usedSpecs = P.kind === "listing" || pl === "jadarat" ? usable.slice(0, 1) : usable;     // these sites can't search by place — one query, the location check filters
      for (const ti of titles) for (const sp of usedSpecs) {
        const url = HA.searchUrl(pl, { title: ti, track: tr, spec: sp, remote });
        if (url && !seenUrl.has(url)) { seenUrl.add(url); list.push({ platform: pl, track: tr.id, title: ti ? ti.en || ti.ar : "كل الوظائف", city: P.kind === "listing" || pl === "jadarat" ? "" : sp.label, cc: sCountry(sp), url }); }
        /* Jadarat has two lists: «وظائف القطاع الخاص» (ExploreJobs) and «الإعلانات الوظيفية» (GlobalJobadvertisements — government, semi-government and private) */
        const url2 = pl === "jadarat" && url ? url.replace("/Jadarat/ExploreJobs", "/GlobalJobadvertisements") : "";
        if (url2 && !seenUrl.has(url2)) { seenUrl.add(url2); list.push({ platform: pl, track: tr.id, title: ti ? ti.en || ti.ar : "كل الوظائف", city: "", url: url2 }); }
      }
      buckets.push(list);
    }
    const plan = [];
    for (let i = 0; plan.length < cap; i++) {
      let any = false;
      for (const b of buckets) if (b[i] && plan.length < cap) { plan.push(b[i]); any = true; }
      if (!any) break;
    }
    return plan;
  };

  /* ---------------- level inference ---------------- */
  const YR = "(?:years?|yrs?|yr|سنوات|سنه|سنين)";
  HA.inferLevel = (job) => {
    const title = HA.norm(job.title || "");
    const text = HA.norm(`${job.title || ""}\n${job.description || job.snippet || ""}`);
    const reasons = [];
    let min = null, max = null;
    const near = (idx, len) => /experience|exp\b|خبره/.test(text.slice(Math.max(0, idx - 45), idx + len + 45));
    const pats = [
      [new RegExp(`(\\d{1,2})\\s*(?:-|–|to|الي)\\s*(\\d{1,2})\\s*\\+?\\s*${YR}`, "g"), (m) => [+m[1], +m[2]]],
      [new RegExp(`(?:minimum|min\\.?|at least|لا تقل عن|لاتقل عن|على الاقل|اكثر من|more than|over)\\s*(?:of\\s*)?(\\d{1,2})\\s*\\+?\\s*${YR}`, "g"), (m) => [+m[1], null]],
      [new RegExp(`(\\d{1,2})\\s*\\+\\s*${YR}`, "g"), (m) => [+m[1], null]],
      [new RegExp(`(\\d{1,2})\\s*${YR}\\s*(?:of\\s*)?(?:relevant\\s*|related\\s*|working\\s*|work\\s*|professional\\s*)?(?:experience|exp|خبره)`, "g"), (m) => [+m[1], +m[1]]],
      [new RegExp(`خبره\\s*(?:العمليه\\s*)?(?:لا تقل عن|لاتقل عن|من|تصل الي|حوالي)?\\s*(\\d{1,2})\\s*${YR}`, "g"), (m) => [+m[1], null]],
    ];
    outer: for (const [re, fn] of pats) { let m; while ((m = re.exec(text))) { if (near(m.index, m[0].length) || re === pats[3][0]) { [min, max] = fn(m); break outer; } } }
    if (min === null && /سنتين|two years/.test(text) && /خبره|experience/.test(text)) { min = 2; max = 2; }
    if (min !== null && min > 30) min = null;

    const internRe = /\b(intern|internship|co-?op|trainee)\b|تدريب تعاوني|متدرب|تدريب منتهي بالتوظيف|تمهير/;
    const freshRe = /fresh(?:ly)? (?:grad|graduate)|recent graduate|new grad|graduate (?:program|engineer|trainee|scheme)|\bgraduates?\b(?! school)|حديث(?:ي)? التخرج|خريج(?:ين|ات)? جدد|خريج جديد|برنامج الخريجين|no experience (?:required|needed)|without experience|بدون خبره|لا تشترط خبره|لاتشترط خبره/;
    const isIntern = internRe.test(title) || (internRe.test(text) && /^(intern|trainee)/.test(title));
    const isFresh = freshRe.test(text);
    let level = "unknown";
    if (isIntern) { level = "intern"; reasons.push("تدريب"); }
    else if (/\b(manager|head of|director|vp|chief|supervisor|team lead|lead)\b|مدير|رئيس قسم|مشرف/.test(title)) { level = "lead"; reasons.push("مسمى قيادي"); }
    else if (/\b(senior|sr\.?|principal|staff)\b|(?:^|\s)اول(?:\s|$)|رئيسي|خبير/.test(title)) { level = "senior"; reasons.push("مسمى أول"); }
    else if (min !== null) {
      level = min <= 0 ? (isFresh ? "fresh" : "fresh") : min === 1 ? (isFresh ? "fresh" : "entry") : min <= 2 ? "entry" : min <= 5 ? "mid" : "senior";
      reasons.push(`خبرة مطلوبة ${min}${max && max !== min ? "–" + max : "+"} سنة`);
    } else if (isFresh) { level = "fresh"; reasons.push("خريج جديد"); }
    else if (/\b(junior|jr\.?|entry)\b|مبتدئ/.test(title)) { level = "entry"; reasons.push("مسمى مبتدئ"); }
    else if (/\bentry level\b/.test(text)) { level = "entry"; reasons.push("مستوى مبتدئ"); }
    else if (/\bmid career\b/.test(text)) { level = "mid"; reasons.push("متوسط الخبرة"); }
    if (isFresh && level === "entry" && (min === null || min <= 1)) level = "fresh";
    return { level, min, max, fresh: isFresh, reasons };
  };

  /* how well does a job of level L suit track T (0..1)? Fresh-graduate and entry-level are strict and separate. */
  const FIT = {
    intern: { intern: 1, fresh: 0.35 },
    fresh: { fresh: 1, intern: 0.3, entry: 0.5 },
    entry: { entry: 1, fresh: 0.35, mid: 0.4 },
    mid: { mid: 1, entry: 0.45, senior: 0.45 },
    senior: { senior: 1, mid: 0.45, lead: 0.35 },
    lead: { lead: 1, senior: 0.4 },
  };
  HA.trackFit = (trackId, lv) => {
    if (lv.level === "unknown") return 0.4;
    const tr = HA.TRACKS.find((t) => t.id === trackId);
    if (lv.min !== null && tr && lv.min >= tr.years[1] + 2 && trackId !== "lead") return 0;
    if (trackId === "fresh" && lv.level === "entry" && lv.min !== null) return lv.min >= 2 ? 0 : 0.2;
    if (trackId === "mid" && lv.level === "mid" && lv.min !== null && (lv.min < 2 || lv.min > 6)) return 0.5;
    return (FIT[trackId] || {})[lv.level] || 0;
  };

  /* ---------------- scoring ---------------- */
  const rawTokens = (s) => [...new Set(HA.tokens(s || "").filter((w) => w.length > 1))];
  const wantedTitles = (goals) => (goals.titles || []).map((t) => (typeof t === "string" ? { ar: t, en: t } : t));
  const hasAny = (hay, arr) => arr.some((x) => x && hay.includes(HA.norm(x)));
  /* STRICT goal match: every word of a chosen job type must be in the job's title (or in one of the positions an announcement lists).
     true / false, or null while an announcement's positions are still unknown. «كل الوظائف» turns the gate off. */
  HA.goalCheck = (job, goals) => {
    const wanted = wantedTitles(goals);
    const excluded = (goals.exclude || []).find((x) => x && HA.norm(`${job.title || ""} ${job.description || job.snippet || ""}`).includes(HA.norm(x)));
    if (excluded) return { ok: false, why: `يحتوي «${excluded}»` };
    if (goals.titlesAll || !wanted.length) return { ok: true, why: "كل الوظائف", all: true };
    if (job.announcement && !(job.titles || []).length) return { ok: null, why: "المسميات داخل الإعلان — نقرؤها بعد" };
    const cands = [job.title, ...(job.titles || [])].filter(Boolean).map((c) => ({ c, set: new Set(gateTokens(c)), raw: new Set(rawTokens(c)) }));
    for (const w of wanted) {
      /* the Arabic wording and the English wording are two ways to say the same goal: ALL words of either one must be in the title */
      /* each wording on its own; one made only of level words («تدريب تعاوني», «Intern») has no title words left, so its own words are the goal */
      const sets = [w.ar, w.en].filter(Boolean).flatMap((x) => { const t = gateTokens(x); return t.length ? altSets([...new Set(t)]).map((a) => ({ a })) : [{ a: rawTokens(x), raw: true }]; }).filter((x) => x.a.length);
      if (!sets.length) continue;
      for (const { c, set, raw } of cands) if (sets.some((x) => x.a.every((k) => (x.raw ? raw : set).has(k)))) return { ok: true, why: `يطابق «${w.ar || w.en}»`, best: w, matched: c };
    }
    return { ok: false, why: "المسمى ما يطابق أنواع الوظائف اللي اخترتها" };
  };

  // Same ranking policy as rust-core/src/score.rs when WASM isn't ready.
  function rankJS({ overlap, tracks, goalOk, all, hasTitles, locOk, skills, remote, excluded }, lv) {
    let title = Number(overlap);
    if (goalOk === true && !all) title = 1;
    else if (all || goalOk === null || !hasTitles) title = 0.5;
    let level = 0, trackId = tracks[0];
    for (const t of tracks) { const f = HA.trackFit(t, lv); if (f > level) { level = f; trackId = t; } }
    skills = Number(skills);
    const location = remote || locOk === true ? 1 : locOk === null ? 0.5 : 0.1;
    let score = 10 * (0.4 * title + 0.3 * level + 0.2 * skills + 0.1 * location);
    if (title < 0.2) score = Math.min(score, 4);
    if (level === 0) score = Math.min(score, 3);
    if (excluded) score = Math.min(score, 1);
    if (goalOk === false || locOk === false) score = Math.min(score, 3);
    score = Math.max(1, Math.min(10, Math.round(score)));
    return { score, trackId, parts: { title, level, skills, location }, verdict: score >= 7 ? "good" : score >= 5 ? "maybe" : "weak" };
  }

  HA.scoreJob = (job, goals, cv) => {
    const lv = HA.inferLevel(job);
    const gc = HA.goalCheck(job, goals), lc = HA.places.check(job, goals);
    const cands = [job.title, ...(job.titles || [])].filter(Boolean).map((c) => new Set(titleTokens(c)));
    let overlap = 0, best = gc.best || null;
    for (const w of wantedTitles(goals)) {
      const wt = [...new Set([...titleTokens(w.ar || ""), ...titleTokens(w.en || "")])];
      if (!wt.length) continue;
      for (const jt of cands) { const s = wt.filter((x) => jt.has(x)).length / Math.min(wt.length, 3); if (s > overlap) { overlap = Math.min(1, s); best = best || w; } }
    }
    // skills overlap (job text keywords present in the CV)
    let skills = 0.5;
    const text = `${job.title || ""} ${job.description || job.snippet || ""}`;
    /* the Rust skills engine (lib/tawzeef.wasm, batched by the caller): named skills in Arabic + English, generic ad words ignored.
       Without it (old browser, engine not loaded) the word overlap below — same as before. */
    const sk = typeof cv?.skillFor === "function" ? cv.skillFor(job) : null;
    if (sk && typeof sk.score === "number") skills = Math.max(0, Math.min(1, sk.score));
    else if (cv?.tokenSet && text.length > 120) {
      const freq = {};
      HA.tokens(text).filter((w) => w.length > 3 && !GENERIC.has(w)).forEach((w) => (freq[w] = (freq[w] || 0) + 1));
      const keys = Object.keys(freq).sort((a, b) => freq[b] - freq[a]).slice(0, 25);
      if (keys.length >= 5) skills = keys.filter((k) => cv.tokenSet.has(k)).length / keys.length;
    }
    /* must-have requirements apart from preferred ones, projects and operating experience beside the degree (lib/facts.js) */
    const ft = cv?.facts && HA.facts ? HA.facts.fit(job.description || job.snippet, cv.facts) : null, fs = HA.facts?.skillScore(ft);
    if (fs != null) skills = fs;
    // Only ranking features cross the bridge, not CV or job text.
    const loc = HA.norm(`${job.location || ""} ${job.title || ""}`);
    const remote = (goals.workModes || []).includes("remote") && /remote|عن بعد|work from home/.test(loc + " " + HA.norm(text));
    const excluded = (goals.exclude || []).find((x) => x && HA.norm(text).includes(HA.norm(x)));
    const args = {
      tracks: goals.tracks?.length ? goals.tracks : ["entry"], level: lv.level, min: lv.min,
      goalOk: gc.ok, all: !!gc.all, hasTitles: !!goals.titles?.length, locOk: lc.ok, remote, excluded: !!excluded,
      overlap: String(overlap), skills: String(skills), // exact round-trip through serde_json
    };
    let { score, trackId, parts, verdict } = HA.native?.sync?.("score", args) ?? rankJS(args, lv);
    if (ft?.unmet.length) { score = Math.min(score, 3); verdict = "weak"; }
    const { title, level } = parts;
    const why = [];
    if (ft?.unmet.length) why.push(`شرط إلزامي ما ينطبق: ${ft.unmet[0].why}`); else if (ft?.unknown.length) why.push(`نحتاج تأكيدك: ${ft.unknown[0].q}`);
    if (best && title >= 0.5) why.push(`يطابق «${best.ar || best.en}»`);
    if (sk?.have?.length) why.push(`مهاراتك: ${sk.have.slice(0, 3).join("، ")}`);
    if (sk?.miss?.length) why.push(`ينقصك: ${sk.miss.slice(0, 2).join("، ")}`);
    if (lv.reasons.length) why.push(lv.reasons[0]);
    if (level >= 0.8) why.push("يناسب مسارك"); else if (level === 0) why.push("مستوى الخبرة لا يناسب مسارك");
    if (excluded) why.push(`يحتوي «${excluded}»`);
    return { score, have: sk?.have || [], missing: sk?.miss || [], level: lv.level, years: lv.min, trackId, goalOk: gc.ok, locOk: lc.ok, gateWhy: [gc.ok === false ? gc.why : "", lc.ok === false ? lc.why : ""].filter(Boolean).join(" • "), parts, why, verdict };
  };
})(globalThis);
