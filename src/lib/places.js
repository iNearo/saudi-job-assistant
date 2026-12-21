/* Places: the 13 regions of Saudi Arabia, extra cities (Jeddah, Abha, Muhayil Asir), free-typed cities, and a STRICT location check —
   a job counts only if its location text names a place the person selected (or "All"). Saudi Arabia only (the person's call, 2026-12-17):
   the other GCC countries are no longer offered or searched, and a job whose location is in one of them is always «outside». */
(function (g) {
  const HA = g.HA;
  const N = (s) => HA.norm(s).replace(/\s+/g, " ").trim();
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  /* Latin aliases match whole words; Arabic aliases match as a word start-anywhere (so «بالرياض» matches «الرياض») but not inside a longer word */
  const mkTest = (aliases) => {
    const parts = [...new Set(aliases.map(N).filter(Boolean))].map((a) => (/[a-z]/.test(a) ? `(?:^|[^a-z])${esc(a)}(?![a-z])` : `${esc(a)}(?![\\u0621-\\u064a])`));
    return parts.length ? new RegExp(parts.join("|")) : null;
  };

  /* [id, ar, en, LinkedIn/Indeed location string, Bayt city slug, [[city aliases…], …]] — a region matches every city inside it */
  const KSA = [
    ["riyadh", "الرياض", "Riyadh", "Riyadh", "riyadh", [["الرياض", "riyadh"], ["الخرج", "al kharj", "kharj"], ["الدرعية", "diriyah"], ["المجمعة", "majmaah"], ["الزلفي", "zulfi"], ["الدوادمي", "dawadmi"], ["وادي الدواسر", "wadi ad-dawasir", "wadi aldawasir"], ["عفيف", "afif"], ["شقراء", "shaqra"], ["القويعية", "quwayiyah"]]],
    ["makkah", "مكة المكرمة", "Makkah", "Makkah Province", "makkah", [["مكة المكرمة", "مكة", "makkah", "mecca", "makka"], ["جدة", "jeddah", "jiddah", "jedda"], ["الطائف", "taif"], ["رابغ", "rabigh"], ["القنفذة", "qunfudhah", "al qunfudhah"], ["الليث", "al lith"], ["خليص", "khulais"], ["ثول", "thuwal", "kaust", "كاوست"], ["الجموم", "jumum"]]],
    ["madinah", "المدينة المنورة", "Madinah", "Medina Province", "madinah", [["المدينة المنورة", "madinah", "medina", "madina", "al madinah"], ["ينبع", "yanbu"], ["العلا", "alula", "al ula"], ["خيبر", "khaybar"], ["مهد الذهب", "mahd adh dhahab"]]],
    ["qassim", "القصيم", "Qassim", "Al-Qassim Province", "buraydah", [["القصيم", "qassim", "qasim", "al qassim"], ["بريدة", "buraydah", "buraidah"], ["عنيزة", "unaizah", "unayzah"], ["الرس", "ar rass"], ["المذنب", "al mithnab"], ["البكيرية", "bukayriyah"]]],
    ["eastern", "المنطقة الشرقية", "Eastern Province", "Eastern Province", "dammam", [["المنطقة الشرقية", "الشرقية", "eastern province", "eastern region"], ["الدمام", "dammam"], ["الخبر", "khobar", "al khobar", "alkhobar"], ["الظهران", "dhahran"], ["الجبيل", "jubail"], ["القطيف", "qatif"], ["الهفوف", "hofuf"], ["الأحساء", "al ahsa", "alahsa", "al hasa", "ahsa"], ["حفر الباطن", "hafar al batin", "hafar albatin"], ["رأس تنورة", "ras tanura"], ["الخفجي", "khafji"], ["بقيق", "abqaiq"], ["النعيرية", "nairiyah"], ["سيهات", "saihat"]]],
    ["asir", "عسير", "Asir", "Asir Province", "abha", [["عسير", "asir", "aseer", "assir"], ["أبها", "abha"], ["خميس مشيط", "khamis mushait", "khamis mushayt"], ["محايل", "محايل عسير", "muhayil", "mahayel", "muhayil asir"], ["بيشة", "bisha"], ["رجال ألمع", "rijal almaa"], ["أحد رفيدة", "ahad rafidah"], ["النماص", "namas"], ["تنومة", "tanomah"], ["سراة عبيدة", "sarat abidah"]]],
    ["tabuk", "تبوك", "Tabuk", "Tabuk Province", "tabuk", [["تبوك", "tabuk"], ["نيوم", "neom"], ["ضباء", "duba"], ["أملج", "umluj"], ["الوجه", "al wajh", "alwajh"], ["تيماء", "tayma"], ["حقل", "haql"], ["شرما", "sharma"]]],
    ["hail", "حائل", "Hail", "Ha'il Province", "hail", [["حائل", "hail", "ha'il"], ["بقعاء", "baqaa"]]],
    ["northern", "الحدود الشمالية", "Northern Borders", "Northern Borders Province", "arar", [["الحدود الشمالية", "northern borders"], ["عرعر", "arar"], ["رفحاء", "rafha"], ["طريف", "turaif"]]],
    ["jazan", "جازان", "Jazan", "Jazan Province", "jazan", [["جازان", "jazan", "jizan", "gizan"], ["جيزان"], ["صبيا", "sabya"], ["أبو عريش", "abu arish"], ["فرسان", "farasan"], ["صامطة", "samtah"]]],
    ["najran", "نجران", "Najran", "Najran Province", "najran", [["نجران", "najran"]]],
    ["baha", "الباحة", "Al Baha", "Al Bahah Province", "al-baha", [["الباحة", "al baha", "albaha", "baha", "al bahah"], ["بلجرشي", "baljurashi"], ["المخواة", "mikhwah"]]],
    ["jouf", "الجوف", "Al Jouf", "Al Jawf Province", "sakaka", [["الجوف", "al jouf", "al jawf", "jouf", "jawf"], ["سكاكا", "sakaka"], ["دومة الجندل", "dumat al jandal"], ["القريات", "al qurayyat", "qurayyat"], ["طبرجل", "tabarjal"]]],
  ];
  /* cities offered on their own (the person asked for these three on top of the 13 regions) */
  const CITIES = [
    ["jeddah", "جدة", "Jeddah", "Jeddah", "jeddah", [["جدة", "jeddah", "jiddah", "jedda"]]],
    ["abha", "أبها", "Abha", "Abha", "abha", [["أبها", "abha"]]],
    ["muhayil", "محايل عسير", "Muhayil Asir", "Muhayil", "", [["محايل", "محايل عسير", "muhayil", "mahayel", "muhayil asir"]]],
  ];
  /* [id, ar, en, slug(bayt/gulftalent/naukrigulf), indeed domain, aliases] — the one country searched */
  const COUNTRIES = [
    ["sa", "السعودية", "Saudi Arabia", "saudi-arabia", "sa", ["المملكة العربية السعودية", "السعودية", "saudi arabia", "saudi", "ksa", "kingdom of saudi arabia"]],
  ];
  /* countries never searched: only used to tell a job located there («Dubai», «Doha, Qatar») and keep it out */
  const ABROAD = [
    ["ae", "الإمارات", "United Arab Emirates", "uae", "ae", ["الإمارات", "الامارات العربية المتحدة", "uae", "united arab emirates", "dubai", "دبي", "abu dhabi", "أبوظبي", "ابو ظبي", "sharjah", "الشارقة", "ajman", "عجمان", "ras al khaimah", "رأس الخيمة", "fujairah", "الفجيرة", "umm al quwain"]],
    ["qa", "قطر", "Qatar", "qatar", "qa", ["قطر", "qatar", "doha", "الدوحة"]],
    ["kw", "الكويت", "Kuwait", "kuwait", "kw", ["الكويت", "kuwait"]],
    ["bh", "البحرين", "Bahrain", "bahrain", "bh", ["البحرين", "bahrain", "manama", "المنامة"]],
    ["om", "عُمان", "Oman", "oman", "om", ["سلطنة عمان", "oman", "muscat", "مسقط", "salalah", "صلالة"]],
    ["eg", "مصر", "Egypt", "egypt", "eg", ["مصر", "egypt", "cairo", "القاهرة"]],
    ["jo", "الأردن", "Jordan", "jordan", "jo", ["الأردن", "الاردن", "jordan", "amman"]],
    ["in", "الهند", "India", "india", "in", ["الهند", "india", "bangalore", "bengaluru", "mumbai", "new delhi", "hyderabad", "chennai", "pune"]],
    ["pk", "باكستان", "Pakistan", "pakistan", "pk", ["باكستان", "pakistan", "karachi", "lahore", "islamabad"]],
  ];

  const mkPlace = (kind, row) => {
    const [id, ar, en, search, bayt, cities] = row;
    const aliases = [ar, en, ...cities.flat()];
    return { id, kind, country: "sa", ar, en, search, bayt, aliases, test: mkTest(aliases), cities };
  };
  const regions = KSA.map((r) => mkPlace("region", r)), cities = CITIES.map((r) => mkPlace("city", r));
  const countries = COUNTRIES.map(([id, ar, en, slug, indeed, aliases]) => ({ id, kind: "country", country: id, ar, en, slug, indeed, search: en, aliases: [ar, en, ...aliases], test: mkTest([ar, en, ...aliases]) }));
  const KSA_ANY = mkTest([...countries[0].aliases, ...regions.flatMap((r) => r.aliases), ...cities.flatMap((c) => c.aliases)]);
  const ABROAD_ANY = mkTest(ABROAD.flatMap(([, ar, en, , , aliases]) => [ar, en, ...aliases]));
  /* the location names a place outside Saudi Arabia and nothing inside it (a «Riyadh, Saudi Arabia · Dubai» office list stays in) */
  const abroad = (loc) => { const t = N(loc || ""); return !!t && ABROAD_ANY.test(t) && !KSA_ANY.test(t); };
  /* the job's own address says the country, even when its card showed no location (Bayt /en/uae/jobs/…, ae.indeed.com, Naukrigulf «jobs-in-dubai») */
  const ABROAD_URL = /bayt\.com\/(?:[a-z]{2}\/)?(?:uae|qatar|kuwait|bahrain|oman|egypt|jordan|lebanon|iraq|morocco|algeria|tunisia|india|pakistan)\/jobs\/|gulftalent\.com\/(?:uae|qatar|kuwait|bahrain|oman)\/|naukrigulf\.com\/.*jobs-in-(?:uae|dubai|abu-dhabi|sharjah|ajman|qatar|doha|kuwait|bahrain|manama|oman|muscat)\b|\/\/(?:ae|qa|kw|bh|om|eg|jo|in|pk)\.indeed\.com\//i;
  const abroadJob = (job) => !!job && (abroad([job.location, job.locHint].filter(Boolean).join(" ")) || ABROAD_URL.test(String(job.url || "")));
  const byId = Object.fromEntries([...regions, ...cities, ...countries].map((p) => [p.id, p]));
  const cityIndex = [...regions.flatMap((r) => r.cities.map((c) => ({ names: c.map(N), ar: c[0], en: c[1] || c[0], region: r }))), ...cities.map((c) => ({ names: c.cities[0].map(N), ar: c.ar, en: c.en, region: null }))];

  /* a city typed by the person: resolve it to known aliases (so «الخبر» also matches "Khobar"), otherwise match the text as typed */
  function custom(text) {
    const t = N(text);
    if (!t) return null;
    const hit = cityIndex.find((c) => c.names.includes(t));
    if (hit) { const aliases = hit.names, en = String(hit.en).replace(/\b[a-z]/g, (c) => c.toUpperCase()); return { id: "custom:" + t, kind: "custom", country: "sa", ar: text.trim(), en, search: en, bayt: N(hit.en).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""), aliases, test: mkTest(aliases) }; }
    if (countries[0].aliases.map(N).includes(t)) return null;                     // «السعودية» typed = the whole country = «الكل»
    if (abroad(t)) return null;                                                     // a place outside Saudi Arabia (an old «الدوحة» / «Dubai») is not searched
    return { id: "custom:" + t, kind: "custom", country: null, ar: text.trim(), en: text.trim(), search: text.trim(), bayt: "", aliases: [text], test: mkTest([text]) };
  }

  function selection(goals) {
    const sel = [];
    for (const id of goals.places || []) if (byId[id]) sel.push(byId[id]);
    for (const t of goals.customPlaces || []) { const c = custom(t); if (c) sel.push(c); }
    return sel;
  }
  const inCountry = (loc, c) => !!(c.test?.test(loc) || (c.id === "sa" && KSA_ANY.test(loc)));

  /* strict: true = inside a selected place (or "All"), false = outside, null = the job has no readable location yet */
  function check(job, goals) {
    const loc = N([job.location, job.locHint].filter(Boolean).join(" "));
    if (abroad(loc) || abroadJob(job)) return { ok: false, why: "خارج السعودية" };
    if (goals.placesAll) return { ok: true, why: "كل مدن السعودية" };
    const sel = selection(goals);
    if (!sel.length) return { ok: true, why: "" };
    if ((goals.workModes || []).includes("remote") && /remote|عن بعد|work from home/.test(N(`${job.location || ""} ${job.title || ""}`))) return { ok: true, why: "عن بعد" };
    if (!loc) return { ok: null, why: "موقع الوظيفة غير معروف بعد" };
    const hit = sel.find((p) => (p.kind === "country" ? inCountry(loc, p) : p.test?.test(loc)));
    return hit ? { ok: true, why: hit.ar } : { ok: false, why: "خارج الأماكن اللي اخترتها" };
  }

  /* where to search: a country-level query when many places are chosen in one country, otherwise one query per place */
  function specs(goals) {
    if (goals.placesAll) return [{ country: countries[0], place: null, label: "كل مدن السعودية" }];
    const sel = selection(goals);
    if (!sel.length) return [{ country: countries[0], place: null, label: "السعودية" }];
    const out = [], by = {};
    for (const p of sel) (by[p.country || "?"] ||= []).push(p);
    for (const [cid, list] of Object.entries(by)) {
      const country = byId[cid] || null;
      if (cid !== "?" && list.some((p) => p.kind === "country")) { out.push({ country, place: null, label: country.ar }); continue; }
      if (cid !== "?" && list.length > 3) { out.push({ country, place: null, label: `${country.ar} (عدة أماكن)` }); continue; }
      for (const p of list) out.push({ country, place: p, label: p.ar });
    }
    return out;
  }

  HA.places = { regions, cities, countries, byId, custom, selection, check, specs, inCountry, inCountryRaw: (loc, c) => inCountry(N(loc), c), abroad, abroadJob };
})(globalThis);
