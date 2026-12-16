/* مساعد التوظيف — main app (wizard + dashboard). Plain JS, no build step. */
(function (g) {
  const HA = g.HA, UI = HA.ui, h = UI.h, ext = HA.ext, send = UI.send;
  const $main = document.getElementById("main"), $top = document.getElementById("top");
  const S = { profile: null, cv: null, goals: null, settings: {}, view: "jobs" };
  const STATUS_AR = { applied: "قدّمت", replied: "ردّوا", interview: "مقابلة", offer: "عرض", rejected: "رُفضت", needs_user: "تحتاج منك", dry_run: "تجربة (ما أُرسل)", failed: "ما تم", withdrawn: "سحبت" };
  const REASON_AR = { final: "عبّينا الطلب في LinkedIn ووقفنا عند زر الإرسال — اضغطه بنفسك من الصفحة المفتوحة", selfheal: "الموقع رفض يثبّت قيمة حقل حتى بعد إعادة المحاولة (Self-Debug) — سلّمناه للوكيل الذكي، أو عبّه بنفسك", manual: "قلت إنك تقدّم على هذا الموقع بنفسك — افتح الرابط وكمّل (بياناتك وسيرتك جاهزة)", cancelled: "ألغيت التقديم من لوحة المراجعة قبل الإرسال — ما أُرسل شي", review_edit: "أوقفناه قبل الإرسال عشان تعدّل بنفسك — النافذة باقية مفتوحة، عدّل واضغط Submit", external_li: "تقديمها على موقع الشركة (مو Easy Apply) — التركيز الحين على Easy Apply، افتحها وقدّم بنفسك", cv_unverified: "ما أخذنا سيرة جاهزة من LinkedIn (ما نقدر نتأكد إنها تناسب ATS والوظيفة) — ارفع سيرتك من هنا أو اختر السيرة بنفسك.", ext_perm: "نحتاج إذن «كل المواقع» عشان نفتح مواقع الشركات بالسكربت — فعّله من الإعدادات ← التقديم على مواقع الشركات.", no_form: "ما لقينا نموذج تقديم في صفحة الشركة — افتحه وقدّم بنفسك.", requirements: "سيرتك ما تغطي متطلباً في الوظيفة (التفاصيل تحت). قدّم يدوياً لو تبي، أو أوقف «فحص السيرة» من الإعدادات.", login: "ما فيه جلسة دخول في الموقع — سجّل دخولك من المتصفح ثم أعد المحاولة.", captcha: "الموقع طلب اختبار تحقق (كابتشا) — أكمله بنفسك.", questions: "فيه أسئلة ما عندنا جواب لها — أجب عنها هنا ثم أعد المحاولة.", external: "التقديم عبر الرابط الرسمي للجهة (غالباً يحتاج حسابك أو نفاذ) — افتحه وأكمل هناك.", unconfirmed: "ما تأكدنا أن الطلب انرسل — افتح الوظيفة وتحقق.", no_apply_button: "ما لقينا زر التقديم في الصفحة.", daily_limit: "لنكدن وقّف التقديم السهل لليوم (حدّه اليومي) — نكمّل بكرة", no_button: "وقفنا في نموذج ما فهمنا خطوته.", validation: "الموقع طلب تصحيح بيانات.", no_modal: "ما فتح نموذج التقديم.", too_many_steps: "النموذج طويل أو متكرر.", no_profile: "بياناتك ناقصة.", closed: "الوظيفة مغلقة.", disabled: "التقديم معطّل لهذه المنصة من اللوحة اليمنى — فعّله وأعد المحاولة.", review: "المسودة جاهزة — راجعها وأرسلها من النافذة المنبثقة.", confirm: "مع تدخلك: الوكيل الذكي يجهّز الطلب ويوقف قبل «إرسال» عشان تراجعه — شغّل الوكيل، أو افتح الوظيفة وقدّم بنفسك.", agent: "الوكيل الذكي يقدّم عنك — إذا وقف على خطوة منك (تسجيل دخول أو رمز) يجيك إشعار.", gmail_draft: "حفظنا المسودة في Gmail — راجعها وأرسلها من هناك.", template: "قالب الرسالة فيه متغيّرات غير معروفة — صحّحه من الإعدادات." };
  const STATUS_CLS = { applied: "", replied: "gray", interview: "good", offer: "good", rejected: "weak", needs_user: "maybe", dry_run: "gray", failed: "weak", withdrawn: "gray" };
  const PNAME = HA.PNAME;
  const MODES = [["onsite", "حضوري"], ["hybrid", "هجين"], ["remote", "عن بعد"]];
  const EMPTY_GOALS = { tracks: [], titles: [], titlesAll: false, places: [], customPlaces: [], placesAll: false, platforms: [], workModes: [], exclude: [] };
  /* goals saved by older versions had one «cities» list (empty = anywhere) */
  const migrateGoals = (g0) => { const g1 = { ...EMPTY_GOALS, ...(g0 || {}) }; for (const k of Object.keys(EMPTY_GOALS)) if (Array.isArray(EMPTY_GOALS[k]) && !Array.isArray(g0?.[k])) g1[k] = []; if (g0 && g0.places === undefined && g0.placesAll === undefined) { g1.customPlaces = [...(g0.cities || [])]; g1.placesAll = !(g0.cities || []).length; } delete g1.cities; return g1; };
  const goalsDone = () => (S.goals.titlesAll || S.goals.titles.length > 0) && (S.goals.placesAll || S.goals.places.length > 0 || S.goals.customPlaces.length > 0);

  /* what the person ticked (jobs in the list, recruiters by name) survives page changes and is what «الأتمتة التفصيلية» works on (also from the toolbar popup) */
  class PSet extends Set {
    constructor(key) { super(); this.key = key; }
    _save() { clearTimeout(this._t); this._t = setTimeout(() => HA.store.patch("selection", (x) => ({ ...x, [this.key]: [...this] }), {}).catch(() => {}), 150); }
    add(v) { super.add(v); this._save(); return this; }
    delete(v) { const r = super.delete(v); this._save(); return r; }
    clear() { super.clear(); this._save(); }
    load(list) { for (const v of list || []) super.add(v); }
  }
  async function load() {
    const o = await ext.storage.local.get(["profile", "cv", "goals", "settings", "onboarded", "logos"]);
    S.logos = o.logos || {};
    S.onboarded = !!o.onboarded;
    S.profile = o.profile || null; S.cv = o.cv || null; S.goals = migrateGoals(o.goals); S.settings = o.settings || {}; S._base = structuredClone(S.settings);
    if (!load.sel) { load.sel = true; const sel = await HA.store.get("selection", {}); SEL.load(sel.jobs); RV.sel.load(sel.recs); }
  }
  /* settings changed elsewhere (the toolbar popup's consent, another tab): keep this page's copy in step so its next save doesn't undo them */
  /* Two writers touch «settings»: this page (saveSettings, whole object) and the small panels that patch storage directly (the run-mode / control / order toggles).
     Saving the whole stale copy used to wipe what the panels had just saved, so choices «went back to default». Now every external change is merged INTO this
     copy in place (objects other code is holding stay valid), and a save first brings in whatever storage has that this page did not change itself. */
  const isObj = (x) => x && typeof x === "object" && !Array.isArray(x), J = (x) => JSON.stringify(x === undefined ? null : x);
  function mergeIn(dst, base, cur) {
    for (const k of Object.keys(cur || {})) {
      const c = cur[k], b = base?.[k], d = dst[k];
      if (J(c) === J(b)) continue;                                      // storage did not change this since we last looked
      if (isObj(c) && isObj(d)) { mergeIn(d, isObj(b) ? b : {}, c); continue; }
      if (d === undefined || J(d) === J(b)) dst[k] = c;                 // we did not touch it ourselves → take the stored value
    }
    for (const k of Object.keys(base || {})) if (!(k in (cur || {})) && J(dst[k]) === J(base[k])) delete dst[k];
  }
  const syncSettings = (cur) => { if (!isObj(S.settings)) S.settings = {}; mergeIn(S.settings, S._base || {}, cur || {}); S._base = structuredClone(cur || {}); };
  ext.storage.onChanged.addListener((c, area) => { if (area === "local" && c.settings && isObj(c.settings.newValue)) syncSettings(c.settings.newValue); });
  const saveGoals = () => HA.store.set("goals", S.goals);
  const saveSettings = async () => { syncSettings(await HA.store.get("settings", {})); await HA.store.set("settings", S.settings); S._base = structuredClone(S.settings); };
  const isReady = () => !!(S.profile?.firstName && S.profile?.lastName && S.cv && S.goals.tracks.length && goalsDone());

  /* ================= CV handling (shared by wizard + CV tab) ================= */
  /* the city the person gives is put in the places they apply in (unless a chosen place already covers it, or they chose «all») */
  const CITY_PLACE = { Riyadh: "riyadh", Jeddah: "jeddah", Abha: "abha", Makkah: "makkah", Madinah: "madinah", Tabuk: "tabuk", Qassim: "qassim" };
  async function addCityToGoals(city) {
    const G = S.goals, row = HA.CITIES.find((c) => c[1] === city);
    if (!row || G.placesAll) return false;
    if (HA.places.selection(G).length && HA.places.check({ location: row[1] }, { ...G, workModes: [] }).ok === true) return false;
    const id = CITY_PLACE[city];
    if (id) G.places.push(id); else G.customPlaces.push(row[0]);
    await saveGoals(); send({ type: "rescore" }).catch(() => {}); return true;
  }
  /* the name in the CV vs the name in the profile: warn, and let the person go on at their own responsibility */
  const nameChk = () => (S.cv ? HA.names.checkCv(S.cv.text, S.profile || {}) : { status: "unknown" });
  const nameAcked = () => { const a = S.settings.nameAck; return !!a && a.cv === S.cv?.at && a.sig === HA.names.signature(S.profile); };
  const nameBlocked = () => nameChk().status === "mismatch" && !nameAcked();
  /* The verdict in one line, shown wherever the person looks (side panel, readiness check, CV tab): the check never stays silent. */
  function nameVerdict() {
    if (!S.cv) return { level: "unk", text: "ارفع سيرتك عشان نتأكد إن اسمك فيها يطابق اسمك في البرنامج." };
    const r = nameChk(), p = S.profile || {};
    if (r.status === "unknown") return { level: "unk", text: "ما قدرنا نقرأ نص كافٍ من السيرة عشان نتأكد من الاسم (يمكن صورة أو ملف ممسوح)." };
    if (r.status === "ok") return { level: "ok", text: "✔ الاسم يطابق السيرة — " + (r.arIn && r.enIn ? "العربي والإنجليزي موجودين فيها" : r.arIn ? "الاسم العربي موجود في السيرة والإنجليزي نفس الشخص" : "الاسم الإنجليزي موجود في السيرة والعربي نفس الشخص") };
    if (r.status === "partial") return { level: pairAcked() ? "ok" : "warn", text: pairAcked() ? "تركت الاسمين كما هم (الاسم العربي والإنجليزي مو متطابقين تماماً)" : "⚠ الاسم العربي والإنجليزي مو متطابقين مع السيرة — صحّحهم من «السيرة وATS»" };
    return { level: nameAcked() ? "ok" : "bad", text: nameAcked() ? "تابعت باختلاف الاسم على مسؤوليتك" : `⚠ الاسم في السيرة${r.detected ? ` («${r.detected.text}»)` : ""} ما يطابق اسمك في البرنامج (${[p.firstName, p.lastName].filter(Boolean).join(" ") || "—"} / ${[p.firstNameEn, p.lastNameEn].filter(Boolean).join(" ") || "—"})` };
  }
  const nameLine = (id = "nameStat", onclick = null) => {
    const v = nameVerdict(), bad = v.level === "bad" || v.level === "warn";
    return h("div", { class: "hint" + (v.level === "ok" ? " ok" : ""), id, "data-level": v.level, role: bad ? "alert" : "status", style: bad ? "margin:8px 0 0;background:var(--maybe-bg);color:var(--maybe);padding:8px 10px;border-radius:12px" + (onclick ? ";cursor:pointer" : "") : "margin:6px 0 0" + (onclick ? ";cursor:pointer" : ""), onclick }, v.text);
  };
  const pairAcked = () => !!S.settings.namePairAck && S.settings.namePairAck === HA.names.signature(S.profile);
  /* The name in the CV isn't the name in the program (mismatch) or only one language agrees with it (partial).
     Adopting the CV name always updates BOTH languages: the language the CV is written in is taken as written, the other one is the
     matching spelling (dictionary of common names, otherwise an approximate transliteration the person reviews before saving). */
  function nameBox(onChange) {
    const r = nameChk(); if (r.status !== "mismatch" && r.status !== "partial") return null;
    const partial = r.status === "partial"; if (partial && pairAcked()) return null;
    const p = S.profile, fix = r.fix, box = h("div", { class: "warn", id: "nameWarn", role: "alert" });
    let editing = false;
    const done = async () => { onChange?.(); };
    const apply = async (v, approx) => {
      Object.assign(p, v); await HA.store.set("profile", p);
      UI.toast(approx ? "اعتمدنا الاسمين (العربي والإنجليزي). الترجمة تقريبية — راجعها من «بياناتي»." : "اعتمدنا الاسم من السيرة بالعربي والإنجليزي", approx ? 7000 : 3500); await done();
    };
    const panel = () => {
      const f = fix || {}, err = h("div", { class: "hint err" });
      const i = (k, ltr) => h("input", { id: "nm_" + k, value: f[k] || p[k] || "", dir: ltr ? "ltr" : "auto", autocomplete: "off" });
      const fa = i("firstName"), la = i("lastName"), fe = i("firstNameEn", true), le = i("lastNameEn", true);
      const go = async () => {
        const v = { firstName: fa.value.trim(), lastName: la.value.trim(), firstNameEn: fe.value.trim(), lastNameEn: le.value.trim() };
        if (!HA.names.arabicOnly(v.firstName) || !HA.names.arabicOnly(v.lastName)) return (err.textContent = "الاسم العربي لازم يكون بحروف عربية.");
        if (!HA.names.latinOnly(v.firstNameEn) || !HA.names.latinOnly(v.lastNameEn)) return (err.textContent = "الاسم الإنجليزي لازم يكون بحروف إنجليزية.");
        await apply(v, false);
      };
      return h("div", { class: "card", id: "namePanel", style: "margin:8px 0;background:var(--card, #fff);color:var(--ink, inherit)" },
        h("b", {}, "راجع الاسمين قبل الاعتماد"),
        h("div", { class: "hint" }, "الاسم اللي في السيرة يُؤخذ كما هو، والاسم باللغة الثانية يُقترح بالإملاء الشائع."
          + (fix?.approx?.en ? " ⚠ الإنجليزي ترجمة تقريبية — تأكد من الإملاء." : "") + (fix?.approx?.ar ? " ⚠ العربي ترجمة تقريبية — تأكد من الإملاء." : "")),
        h("div", { class: "grid g2" }, UI.field("الاسم الأول (عربي)", fa), UI.field("الاسم الأخير (عربي)", la), UI.field("First name (English)", fe), UI.field("Last name (English)", le)),
        err, h("div", { class: "row" }, h("button", { class: "btn p sm", id: "applyNames", onclick: go }, "اعتمد الاسمين"), h("button", { class: "btn sm", onclick: () => { editing = false; draw(); } }, "إلغاء")));
    };
    const draw = () => {
      const acked = partial ? pairAcked() : nameAcked(), d = r.detected, ap = fix?.approx;
      const shown = `اسمك في البرنامج: ${p.firstName || "—"} ${p.lastName || ""} — ${p.firstNameEn || "—"} ${p.lastNameEn || ""}.`;
      const fixTxt = fix ? ` الاسم المقترح: ${fix.firstName} ${fix.lastName} — ${fix.firstNameEn} ${fix.lastNameEn}${ap?.ar || ap?.en ? " (الترجمة تقريبية)" : ""}.` : "";
      box.replaceChildren(
        h("b", {}, acked ? (partial ? "تركت الاسمين كما هم" : "تابعت باختلاف الاسم على مسؤوليتك") : partial ? "⚠ الاسم العربي والإنجليزي مو متطابقين" : "⚠ الاسم في السيرة ما يطابق اسمك في البرنامج"),
        h("div", { class: "hint", style: "color:inherit;margin:4px 0" }, partial
          ? `${shown} السيرة فيها اسمك بلغة واحدة فقط من الاثنتين، والاسم باللغة الثانية في البرنامج مختلف أو ناقص.${fixTxt} لازم الاسمين يكونون نفس الشخص حتى ما يحصل التباس في التقديم.`
          : `${shown}${d ? ` الاسم اللي قرأناه من السيرة: «${d.text}».` : " ما قدرنا نحدد الاسم في أعلى السيرة."}${fixTxt} التقديم باسمين مختلفين قد يسبب رفض الطلب أو التباس عند الجهة.`),
        editing ? panel() : null,
        h("div", { class: "row" },
          fix && !editing ? h("button", { class: "btn sm", id: "useCvName", onclick: async () => { if (ap?.ar || ap?.en) { editing = true; draw(); } else await apply({ firstName: fix.firstName, lastName: fix.lastName, firstNameEn: fix.firstNameEn, lastNameEn: fix.lastNameEn }, false); } }, partial ? "حدّث الاسمين" : "اعتمد الاسم من السيرة") : null,
          !editing ? h("button", { class: "btn sm", id: "editNames", onclick: () => { editing = true; draw(); } }, "عدّل الاسمين يدوياً") : null,
          acked ? h("button", { class: "btn sm", onclick: async () => { delete S.settings[partial ? "namePairAck" : "nameAck"]; await saveSettings(); draw(); await done(); } }, "تراجع")
                : h("button", { class: "btn sm", id: partial ? "pairAck" : "nameAck", onclick: async () => { if (partial) S.settings.namePairAck = HA.names.signature(p); else S.settings.nameAck = { cv: S.cv.at, sig: HA.names.signature(p) }; await saveSettings(); draw(); await done(); } }, partial ? "الاسمين صحيحين — تجاهل" : "أتابع على مسؤوليتي")));
    };
    draw(); return box;
  }
  /* live hint under the 4 name fields: «the English name doesn't match the Arabic one — suggested: …» (never blocks).
     getP() → the 4 current values, apply(fields) → writes the suggested ones. */
  function pairHint(getP, apply) {
    const box = h("div", { class: "hint", id: "pairHint", style: "display:none;margin:6px 0;padding:8px 10px;border-radius:10px;background:var(--maybe-bg);color:var(--maybe)" });
    let src = "ar";
    const update = (from) => {
      if (from) src = from;
      const p = getP(), sg = HA.names.pairSuggest(p, src);
      if (!sg) { box.style.display = "none"; box.replaceChildren(); return; }
      const f = sg.fields, toEn = src === "ar", cur = (k) => (k in f ? f[k] : p[k]) || "";
      const txt = toEn ? `${cur("firstNameEn")} ${cur("lastNameEn")}`.trim() : `${cur("firstName")} ${cur("lastName")}`.trim();
      const empty = toEn ? !p.firstNameEn && !p.lastNameEn : !p.firstName && !p.lastName;
      box.style.display = "";
      box.replaceChildren(h("span", {}, `${empty ? (toEn ? "ما كتبت الاسم بالإنجليزي" : "ما كتبت الاسم بالعربي") : (toEn ? "الاسم الإنجليزي ما يطابق العربي" : "الاسم العربي ما يطابق الإنجليزي")} — المقترح: `), h("b", { dir: toEn ? "ltr" : "rtl" }, txt), sg.approx ? h("span", {}, " (تقريبي — راجعه)") : null, " ",
        h("button", { class: "btn sm", id: "pairApply", type: "button", onclick: () => { apply(f); update(); } }, "طبّق"));
    };
    return { el: box, update };
  }
  async function ingestCv(file) {
    if (file.size > 8 * 1024 * 1024) throw new Error("الملف أكبر من 8 ميجابايت.");
    const { text, buf } = await HA.parseCvFile(file);
    if (text.replace(/\s/g, "").length < 80) throw new Error("ما قدرنا نقرأ نص كافٍ من الملف. إذا كانت السيرة صورة (ممسوحة ضوئياً) أنشئ نسخة نصية PDF أو DOCX.");
    const ats = HA.ats.analyze(text, {});
    const type = file.type || (file.name.toLowerCase().endsWith(".docx") ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document" : file.name.toLowerCase().endsWith(".txt") ? "text/plain" : "application/pdf");
    S.cv = { name: file.name, size: file.size, text, at: Date.now(), ats: ats.total };
    await HA.store.set("cv", S.cv);
    const b64 = HA.toB64(new Uint8Array(buf));
    await HA.store.set("cvFile", { name: file.name, type, b64 });
    await HA.cvlib.save({ name: file.name, type, size: file.size, b64, text, ats: ats.total, at: S.cv.at }).catch(() => {});   // every upload stays as a numbered version
    send({ type: "rescore" }).catch(() => {});
    return { text, ats, guess: HA.ats.guessContact(text) };
  }
  /* «ما عندي سيرة»: a short form → a plain one-column CV (standard headings, no tables / pictures / columns — what ATS systems read best), written with the
     same .docx writer as the tailored copies (cvtailor.buildDocx). Only what the person types goes in — nothing is invented. It then becomes his CV exactly like
     an uploaded file: attached to e-mails, uploaded in forms, kept as a version, ATS-checked. The form is kept (`cvDraft`) so he can edit and build it again. */
  function cvBuilder(onDone) {
    const p = S.profile || {}, AR = /[؀-ۿ]/;
    const part = (v, en) => { const s = String(v || "").split("|").map((x) => x.trim()).filter(Boolean); return (en ? s.find((x) => !AR.test(x)) : s.find((x) => AR.test(x))) || s[0] || ""; };
    const lang = h("select", { id: "cbLang" }, h("option", { value: "en" }, "إنجليزي (الأنسب لأنظمة ATS)"), h("option", { value: "ar" }, "عربي"));
    const F = {}, inp = (k, ph, area) => { const el = h(area ? "textarea" : "input", { id: "cb_" + k, placeholder: ph, ...(area ? { style: "min-height:96px" } : { type: "text" }) }); el.addEventListener("input", () => { el.dataset.touched = "1"; }); return (F[k] = el); };
    const fields = [
      ["name", "الاسم الكامل", "مثال: Abdullah Alzahrani"], ["headline", "المسمى اللي تتقدّم له", "مثال: Civil Engineer"],
      ["email", "الإيميل", "name@example.com"], ["phone", "الجوال", "05xxxxxxxx"], ["city", "المدينة", "Riyadh"],
      ["major", "التخصص", "Civil Engineering"], ["uni", "الجامعة / الجهة", "King Saud University"], ["grad", "سنة التخرج", "2025"], ["gpa", "المعدل (اختياري)", "4.2/5"],
    ].map(([k, l, ph]) => UI.field(l, inp(k, ph)));
    const big = [
      ["summary", "نبذة قصيرة (سطرين أو ثلاثة)", "مثال: Civil engineering graduate with site-training experience in…"],
      ["skills", "المهارات (افصل بفاصلة)", "AutoCAD, Primavera P6, Excel, Teamwork"],
      ["exp", "الخبرات والتدريب — كل وظيفة في فقرة: أول سطر «المسمى | الجهة | الفترة»، وتحته إنجازاتك سطر سطر", "Site Engineer Trainee | ABC Contracting | 2024\nFollowed up concrete works on a 5-floor building\nPrepared daily site reports"],
      ["certs", "الشهادات والدورات (سطر لكل وحدة)", "PMP Fundamentals — 2024"], ["langs", "اللغات (افصل بفاصلة)", "Arabic (native), English (good)"],
    ].map(([k, l, ph]) => UI.field(l, inp(k, ph, k !== "skills" && k !== "langs")));
    const fill = () => {
      const en = lang.value === "en", t0 = (S.goals?.titles || [])[0] || {};
      const v = { name: en ? `${p.firstNameEn || ""} ${p.lastNameEn || ""}` : `${p.firstName || ""} ${p.lastName || ""}`, headline: part(p.curTitle, en) || (en ? t0.en : t0.ar) || "", email: p.email, phone: p.phone,
        city: (HA.CITIES || []).find((c) => c[0] === p.city || c[1] === p.city)?.[en ? 1 : 0] || p.city, major: part(p.eduMajor, en), uni: part(p.eduUni, en), grad: p.eduGradDate, gpa: p.eduGpa };
      for (const k in v) if (F[k] && !F[k].dataset.touched) F[k].value = String(v[k] || "").trim();
    };
    lang.addEventListener("change", fill);
    const lines = (s) => String(s || "").split(/\n/).map((x) => x.replace(/^[\s•\-*–]+/, "").trim()).filter(Boolean);
    const list = (s) => String(s || "").split(/[,،\n]/).map((x) => x.trim()).filter(Boolean);
    const build = () => {
      const en = lang.value === "en", V = (k) => F[k].value.trim(), lvl = (HA.EDU || []).find((e) => e.id === p.eduLevel);
      const experience = V("exp").split(/\n\s*\n/).map(lines).filter((b) => b.length).map((b) => { const [role = "", org = "", period = ""] = b[0].split(/\s*[|]\s*/); return { role, org, period, bullets: b.slice(1) }; });
      const degree = [lvl ? (en ? lvl.en : lvl.ar) : "", V("major")].filter(Boolean).join(en ? " — " : " — ");
      const education = degree || V("uni") ? [{ degree, org: V("uni"), period: V("grad"), details: V("gpa") ? (en ? "GPA: " : "المعدل: ") + V("gpa") : "" }] : [];
      const extra = [];
      if (lines(V("certs")).length) extra.push({ heading: en ? "Certifications" : "الشهادات والدورات", items: lines(V("certs")) });
      if (list(V("langs")).length) extra.push({ heading: en ? "Languages" : "اللغات", items: list(V("langs")) });
      return { name: V("name"), headline: V("headline"), contact: [V("email"), V("phone"), V("city")].filter(Boolean), summary: V("summary"), skills: list(V("skills")), experience, education, extra };
    };
    const out = h("div", { id: "cbOut" });
    const go = h("button", { class: "btn p", type: "button", id: "cbGo", onclick: (e) => UI.busy(e.currentTarget, async () => {
      const st = build();
      if (!st.name || !st.contact.some((x) => x.includes("@"))) return UI.toast("اكتب اسمك وإيميلك على الأقل.", 5000);
      if (!st.experience.length && !st.education.length) return UI.toast("أضف تعليمك أو خبرة وحدة على الأقل.", 5000);
      const type = "application/vnd.openxmlformats-officedocument.wordprocessingml.document", name = `CV - ${st.name.replace(/[^\p{L}\p{N} .-]/gu, "").trim() || "CV"}.docx`;
      const b64 = HA.cvtailor.buildDocx(st, { order: {} }), text = HA.cvtailor.docText(st), size = HA.fromB64(b64).length, ats = HA.ats.analyze(text, {});
      S.cv = { name, size, text, at: Date.now(), ats: ats.total, made: true };
      await HA.store.set("cv", S.cv); await HA.store.set("cvFile", { name, type, b64 });
      await HA.cvlib.save({ name, type, size, b64, text, ats: ats.total, at: S.cv.at }).catch(() => {});
      await HA.store.set("cvDraft", { lang: lang.value, v: Object.fromEntries(Object.entries(F).map(([k, el]) => [k, el.value])) });
      send({ type: "rescore" }).catch(() => {});
      const dl = h("a", { class: "btn", id: "cbDl", href: URL.createObjectURL(new Blob([HA.fromB64(b64)], { type })), download: name }, "⬇ نزّل السيرة (Word)");
      out.replaceChildren(h("p", { class: "ok" }, `✔ سوّينا سيرتك «${name}» — فحص ATS: ${ats.total}/100. صارت هي السيرة اللي ترسل وترفع في التقديم.`), dl);
      UI.toast("سيرتك جاهزة ✔", 4000);
      onDone?.({ text, ats });
    }) }, "✨ أنشئ سيرتي");
    HA.store.get("cvDraft", null).then((d) => { if (d?.lang) lang.value = d.lang; fill(); for (const [k, v] of Object.entries(d?.v || {})) if (F[k] && v) { F[k].value = v; F[k].dataset.touched = "1"; } }).catch(fill);
    return h("div", { class: "cv-builder", id: "cvBuilder" },
      h("p", { class: "hint", style: "margin-top:0" }, "عبّ اللي عندك بس — نكتب منه سيرة بصيغة Word بعمود واحد وعناوين واضحة (الشكل اللي تقرأه أنظمة ATS صح). ما نضيف شي ما كتبته."),
      UI.field("لغة السيرة", lang), h("div", { class: "grid g2" }, fields), big, h("div", { class: "row", style: "gap:8px;margin-top:10px" }, go), out);
  }
  function cvDrop(onFile) {
    const input = h("input", { type: "file", accept: ".pdf,.docx,.txt,application/pdf", hidden: true });
    const box = h("div", { class: "drop", tabindex: "0", role: "button", "aria-label": "ارفع السيرة الذاتية" }, h("div", { style: "font-size:34px" }, "📄"), h("b", {}, "اضغط لاختيار السيرة أو اسحبها هنا"), h("div", { class: "hint" }, "PDF أو DOCX أو TXT — حتى 8 ميجابايت. الملف يبقى على جهازك."), input);
    const pick = () => input.click();
    box.addEventListener("click", (e) => { if (e.target !== input) pick(); });
    box.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(); } });
    ["dragenter", "dragover"].forEach((ev) => box.addEventListener(ev, (e) => { e.preventDefault(); box.classList.add("over"); }));
    ["dragleave", "drop"].forEach((ev) => box.addEventListener(ev, (e) => { e.preventDefault(); box.classList.remove("over"); }));
    box.addEventListener("drop", (e) => { const f = e.dataTransfer?.files?.[0]; if (f) onFile(f); });
    input.addEventListener("change", () => { if (input.files[0]) onFile(input.files[0]); input.value = ""; });
    return box;
  }

  /* ================= photo · education · documents ================= */
  const photoUrl = (f) => (f?.b64 ? `data:${f.type || "image/jpeg"};base64,${f.b64}` : "");
  const fmtSize = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + " م.ب" : Math.max(1, Math.round(n / 1024)) + " ك.ب");
  async function resizePhoto(file) {
    if (!/^image\/(png|jpe?g|webp)$/i.test(file.type)) throw new Error("اختر صورة بصيغة PNG أو JPG أو WEBP.");
    if (file.size > 10 * 1024 * 1024) throw new Error("الصورة أكبر من 10 ميجابايت.");
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 640 / Math.max(bmp.width, bmp.height)), w = Math.max(1, Math.round(bmp.width * k)), hh = Math.max(1, Math.round(bmp.height * k));
    const cv = document.createElement("canvas"); cv.width = w; cv.height = hh;
    const c = cv.getContext("2d"); c.fillStyle = "#fff"; c.fillRect(0, 0, w, hh); c.drawImage(bmp, 0, 0, w, hh);
    const blob = await new Promise((res) => cv.toBlob(res, "image/jpeg", 0.88));
    if (!blob) throw new Error("تعذّرت معالجة الصورة.");
    return { name: "profile-photo.jpg", type: "image/jpeg", b64: HA.toB64(new Uint8Array(await blob.arrayBuffer())), w, h: hh };
  }
  /* optional profile photo — kept on this device, used only when a site asks for a photo (e.g. creating an account) */
  function photoBlock(onChange) {
    const wrap = h("div", { class: "photo-row" }), errBox = h("div");
    const setErr = (t) => errBox.replaceChildren(...(t ? [h("div", { class: "hint err" }, t)] : []));
    const input = h("input", { type: "file", accept: "image/png,image/jpeg,image/webp", hidden: true, id: "photoInput" });
    input.addEventListener("change", async () => {
      const f = input.files[0]; input.value = ""; if (!f) return;
      try { await HA.store.set("photoFile", await resizePhoto(f)); setErr(""); await draw(); onChange?.(); UI.toast("تم حفظ الصورة"); } catch (e) { setErr(e.message); }
    });
    const draw = async () => {
      const f = await HA.store.get("photoFile", null), ini = (S.profile?.firstName || "؟").trim()[0] || "؟";
      wrap.replaceChildren(h("div", { class: "avatar big", "aria-hidden": "true" }, f ? h("img", { src: photoUrl(f), alt: "" }) : ini),
        h("div", { style: "flex:1;min-width:200px" }, h("b", {}, "الصورة الشخصية (اختياري)"),
          h("div", { class: "hint" }, "تبقى على جهازك، وتُستخدم فقط لما موقع يطلب صورة (مثل إنشاء حساب أو ملف شخصي). ما نرفعها لأي مكان ثاني."),
          h("div", { class: "row", style: "margin-top:8px" }, h("button", { type: "button", class: "btn sm", id: "photoBtn", onclick: () => input.click() }, f ? "تغيير الصورة" : "اختر صورة"),
            f ? h("button", { type: "button", class: "btn sm danger", onclick: async () => { await HA.store.remove("photoFile"); await draw(); onChange?.(); } }, "حذف الصورة") : null), errBox), input);
    };
    draw(); return wrap;
  }
  /* education level + field of study. autosave=true writes to the stored profile on change (settings / CV tab). */
  function eduFields(autosave) {
    const p = S.profile || (S.profile = {});
    const level = h("select", { id: "eduLevel" }, h("option", { value: "" }, "— اختر مستواك —"), HA.EDU.map((e) => h("option", { value: e.id, selected: p.eduLevel === e.id }, e.ar)));
    const major = h("input", { id: "eduMajor", type: "text", value: p.eduMajor || "", placeholder: "مثال: Civil Engineering | هندسة مدنية", autocomplete: "off" });
    if (autosave) {
      const save = async () => { const q = S.profile; q.eduLevel = level.value; q.eduMajor = major.value.trim(); await HA.store.set("profile", q); UI.toast("تم الحفظ"); };
      level.addEventListener("change", save); major.addEventListener("change", save);
    }
    return { level, major, el: h("div", { class: "grid g2" }, UI.field("المستوى التعليمي", level), UI.field("التخصص (اختياري)", major, "اكتبه إنجليزي ثم | ثم عربي عشان يناسب كل المواقع.")) };
  }
  /* the facts forms ask beyond level and major (university, graduation, GPA, current role, languages) + «اقترح من سيرتي ووثيقتي»: read the CV and the
     graduation document (a PDF with text) and offer what they say — nothing changes until the person presses «استخدم». The titles his major and CV
     point to are offered for his goals («وظايف تناسبك»). */
  const EDU_MORE = [["eduUni", "الجامعة / الجهة التعليمية", "مثال: King Saud University | جامعة الملك سعود"], ["eduGradDate", "سنة التخرج", "مثال: 2025"],
    ["eduGpa", "المعدل", "مثال: 4.2/5"], ["curTitle", "المسمى الوظيفي الحالي أو الأخير", "مثال: Accountant | محاسب"],
    ["curEmployer", "جهة العمل الحالية أو الأخيرة", "مثال: Almarai | المراعي"], ["languages", "اللغات ومستواها", "مثال: Arabic (Native) | English (Fluent)"]];
  const EDU_NAMES = { eduLevel: "المستوى التعليمي", eduMajor: "التخصص", ...Object.fromEntries(EDU_MORE.map(([k, l]) => [k, l])) };
  async function eduDocText() {
    const d = (await HA.store.get("docs", [])).filter((x) => ["grad", "transcript"].includes(x.kind) && !x.noFile).sort((a, b) => (b.at || 0) - (a.at || 0))[0];
    if (!d) return { text: "", why: "none" };
    const base = { name: d.title || d.name, id: d.id, type: d.type };
    if (d.type !== "application/pdf") return { ...base, text: "", why: "image" };
    try { const b64 = await HA.store.get("docb:" + d.id, ""); const text = await HA._cv.pdfText(HA.fromB64(b64).buffer); return { ...base, text, why: text.trim().length > 40 ? "" : "scan" }; }
    catch { return { ...base, text: "", why: "scan" }; }
  }
  function eduMore() {
    const p = S.profile || (S.profile = {}), inputs = {};
    const save = async () => { for (const [k] of EDU_MORE) S.profile[k] = inputs[k].value.trim(); await HA.store.set("profile", S.profile); UI.toast("تم الحفظ"); };
    for (const [k, , ph] of EDU_MORE) { inputs[k] = h("input", { type: "text", id: "pf-" + k, value: p[k] || "", placeholder: ph, autocomplete: "off" }); inputs[k].addEventListener("change", save); }
    const box = h("div", { id: "eduSuggest" });
    const setField = async (k, v) => {
      if (inputs[k]) { inputs[k].value = v; S.profile[k] = v; }
      else { const el = document.getElementById(k); if (el) { el.value = v; el.dispatchEvent(new Event("change")); } S.profile[k] = v; }
      await HA.store.set("profile", S.profile);
    };
    const read = async (quiet) => {
      const doc = await eduDocText(), scan = doc.why === "image" || doc.why === "scan";
      /* with the AI agent on, the CV and the document (the file itself: a scan or a PDF with text) are UNDERSTOOD, not just searched for words.
         Once per CV + document: the answer is kept («profileAi») and read again only when one of them changes. Without the AI: the rules (lib/eduparse.js). */
      const cvText = S.cv?.text || "", key = `${doc.id || "-"}:${S.cv?.at || 0}:${cvText.length}`, kept = await HA.store.get("profileAi", null);
      let aiDoc = kept?.key === key ? kept.out : null, aiFail = "", aiOff = false;
      if (!aiDoc && (doc.id || cvText.trim())) {
        const cfg = await HA.ai.cfg();
        if (!HA.ai.usable(cfg)) aiOff = true;
        else if (eduMore.busy !== key) {
          eduMore.busy = key;
          box.replaceChildren(h("div", { class: "hint", id: "eduAiBusy", style: "margin:8px 0" }, `📄 نقرأ ${doc.id ? "سيرتك ووثيقتك" : "سيرتك"} ونفهمها بالذكاء الاصطناعي… (ثواني)`));
          try { aiDoc = await HA.ai.readProfile({ cvText, file: doc.id ? { type: doc.type, b64: await HA.store.get("docb:" + doc.id, "") } : null }); } catch { aiDoc = null; } finally { eduMore.busy = null; }
          if (aiDoc) await HA.store.set("profileAi", { key, out: aiDoc, at: Date.now() });
          else aiFail = HA.ai.lastError() || "ما رجع رد";
        } else return;
      }
      const sg0 = HA.eduparse.suggest({ cvText: S.cv?.text || "", docText: doc.text });
      const sg = aiDoc ? { ...sg0, ...Object.fromEntries(Object.entries(aiDoc).filter(([, v]) => v)) } : sg0;
      const rows = Object.entries(EDU_NAMES).filter(([k]) => sg[k] && HA.norm(String(sg[k])) !== HA.norm(String(S.profile[k] || "")));
      const lvl = (v) => (HA.EDU.find((e) => e.id === v) || {}).ar || v;
      const note = scan && aiDoc ? null
        : aiFail ? h("div", { class: "hint err" }, `ما قدرنا نفهم ${scan ? `«${doc.name}»` : "سيرتك ووثيقتك"} بالذكاء الاصطناعي (${aiFail})${scan ? ". اكتب بياناته بيدك فوق." : " — هذي اقتراحات من القراءة العادية."}`)
        : scan ? h("div", { class: "hint" }, `«${doc.name}» صورة أو ملف ممسوح ما فيه نص نقدر نقراه${aiOff ? " — فعّل «وكيل الذكاء الاصطناعي» من الإعدادات ونقراها لك، أو اكتب بياناته بيدك فوق." : " — اكتب بياناته بيدك فوق."}`)
        : doc.why === "none" ? h("div", { class: "hint" }, "ما رفعت «وثيقة تخرج» بعد — ارفعها تحت (PDF) ونقرا منها التخصص والجامعة وسنة التخرج.") : null;
      const titles = HA.plan.suggestTitles(sg.eduMajor || S.profile.eduMajor, S.cv?.text || ""), has = new Set((S.goals.titles || []).map((t) => (typeof t === "string" ? t : t.en || t.ar || "").toLowerCase()));
      const fresh = titles.filter((t) => !has.has(t.en));
      box.replaceChildren(
        rows.length ? h("div", { class: "card", style: "margin:10px 0;padding:12px" }, h("b", {}, aiDoc ? `فهمنا من ${doc.id ? "سيرتك ووثيقتك" : "سيرتك"} (بالذكاء الاصطناعي):` : `لقينا في ${doc.text ? "وثيقتك وسيرتك" : "سيرتك"}:`),
          h("ul", { class: "dv-res" }, rows.map(([k, l]) => h("li", {}, h("span", {}, `${l}: `), h("b", {}, k === "eduLevel" ? lvl(sg[k]) : sg[k]), " ",
            h("button", { type: "button", class: "btn sm", onclick: async (e) => { await setField(k, sg[k]); e.target.closest("li").remove(); UI.toast("تم الحفظ"); } }, "استخدم")))),
          h("div", { class: "row", style: "margin-top:6px" }, h("button", { type: "button", class: "btn p sm", id: "eduUseAll", onclick: async () => { for (const [k] of rows) await setField(k, sg[k]); UI.toast("حفظنا الكل — تقدر تعدّل أي خانة"); read(true); } }, "استخدم الكل")))
          : quiet ? null : h("div", { class: "hint", style: "margin:8px 0" }, "ما لقينا شي جديد غير اللي في ملفك."),
        note,
        titles.length ? h("div", { class: "card", style: "margin:10px 0;padding:12px" }, h("b", {}, "💼 وظايف تناسبك (من تخصصك وسيرتك)"),
          h("div", { class: "row", style: "gap:6px;margin:6px 0" }, titles.map((t) => h("span", { class: `tag ${has.has(t.en) ? "good" : ""}` }, (has.has(t.en) ? "✓ " : "") + t.ar))),
          fresh.length ? h("button", { type: "button", class: "btn sm", id: "eduAddTitles", onclick: async () => { S.goals = { ...S.goals, titlesAll: false, titles: [...(S.goals.titles || []), ...fresh] }; await saveGoals(); UI.toast(`أضفنا ${fresh.length} وظيفة لأهدافك — تعدّلها من «الأهداف»`); read(true); } }, `أضف ${fresh.length} لأهدافي`)
            : h("div", { class: "hint" }, "كلها في أهدافك.")) : null);
    };
    if (eduMore.on) document.removeEventListener("ha:edu-doc", eduMore.on);       // one listener: the page is drawn again on every visit
    eduMore.on = () => box.isConnected && read(true); document.addEventListener("ha:edu-doc", eduMore.on);
    setTimeout(() => read(true), 0);
    return h("div", {}, h("div", { class: "grid g2" }, EDU_MORE.map(([k, l]) => UI.field(l, inputs[k]))),
      h("div", { class: "row", style: "margin-top:8px" }, h("button", { type: "button", class: "btn", id: "eduRead", onclick: (e) => UI.busy(e.target, () => read(false)) }, "📄 اقترح من سيرتي ووثيقتي")), box);
  }
  /* extra documents added later (graduation document, certificates…) — attached only to a matching upload field */
  async function docsBlock() {
    const kindOf = (k) => (HA.DOC_KINDS.find((x) => x[0] === k) || [k, k])[1];
    const kind = h("select", { id: "docKind" }, HA.DOC_KINDS.map(([v, l]) => h("option", { value: v }, l)));
    const title = h("input", { type: "text", id: "docTitle", placeholder: "اسم المستند (اختياري) مثل: شهادة PMP", autocomplete: "off" });
    const input = h("input", { type: "file", id: "docInput", accept: ".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg", hidden: true });
    const msg = h("div", { class: "hint" }), list = h("div");
    let attachTo = null;                                   // a certificate saved by name only that now gets its file
    const draw = async () => {
      const docs = await HA.store.get("docs", []);
      list.replaceChildren(docs.length ? h("ul", { class: "docs", id: "docList" }, docs.map((d) => h("li", {}, h("div", {}, h("b", {}, d.title || d.name), h("div", { class: "hint" }, d.noFile ? `${kindOf(d.kind)} • بدون ملف (مسجّلة بالاسم فقط)` : `${kindOf(d.kind)} • ${d.name} • ${fmtSize(d.size)}`)),
        h("div", { class: "row", style: "gap:6px" },
          d.noFile ? h("button", { type: "button", class: "btn sm", onclick: () => { attachTo = d.id; input.click(); } }, "أرفق ملف") : null,
          h("button", { type: "button", class: "btn sm danger", onclick: async () => { await HA.store.remove("docb:" + d.id); await HA.store.patch("docs", (L) => L.filter((x) => x.id !== d.id), []); draw(); } }, "حذف"))))) : h("p", { class: "hint" }, "ما أضفت مستندات بعد."));
    };
    input.addEventListener("change", async () => {
      const f = input.files[0]; input.value = ""; const target = attachTo; attachTo = null; if (!f) return;
      try {
        const ext0 = (f.name.split(".").pop() || "").toLowerCase(), type = f.type || ({ pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg" })[ext0] || "";
        if (!/^(application\/pdf|image\/(png|jpeg))$/.test(type)) throw new Error("الصيغ المدعومة: PDF أو PNG أو JPG.");
        if (f.size > 8 * 1024 * 1024) throw new Error("الملف أكبر من 8 ميجابايت.");
        const docs = await HA.store.get("docs", []);
        if (!target && docs.length >= 20) throw new Error("وصلت الحد الأقصى (20 مستند). احذف مستنداً قديماً أولاً.");
        if (docs.reduce((a, d) => a + (d.size || 0), 0) + f.size > 40 * 1024 * 1024) throw new Error("مجموع المستندات تجاوز 40 ميجابايت.");
        if (target) {
          await HA.store.set("docb:" + target, HA.toB64(new Uint8Array(await f.arrayBuffer())));
          await HA.store.patch("docs", (L) => L.map((d) => (d.id === target ? { ...d, noFile: false, name: f.name, type, size: f.size, at: Date.now() } : d)), []);
          UI.toast("أرفقنا الملف بالشهادة"); return draw();
        }
        const id = HA.uid();
        await HA.store.set("docb:" + id, HA.toB64(new Uint8Array(await f.arrayBuffer())));
        await HA.store.patch("docs", (L) => [...L, { id, kind: kind.value, title: title.value.trim(), name: f.name, type, size: f.size, at: Date.now() }], []);
        title.value = ""; msg.textContent = ""; msg.className = "hint"; UI.toast("تمت إضافة المستند"); draw();
        if (["grad", "transcript"].includes(kind.value)) document.dispatchEvent(new Event("ha:edu-doc"));     // a graduation document: read it for the profile suggestions
      } catch (e) { msg.textContent = e.message; msg.className = "hint err"; }
    });
    await draw();
    return h("div", {}, h("p", { class: "hint" }, "أضف أي شي جديد على ملفك بأي وقت (بملف أو بدون ملف). نرفقه تلقائياً فقط لما يطلب الموقع مرفقاً من نفس النوع (مثل حقل «شهادة التخرج»)، وما نرفع شي لحقول الهوية أو الجواز."),
      h("div", { class: "grid g2" }, UI.field("نوع المستند", kind), UI.field("الاسم", title)),
      h("div", { class: "row" }, h("button", { type: "button", class: "btn", id: "docAdd", onclick: () => input.click() }, "＋ إضافة المستند"),
        h("button", { type: "button", class: "btn", id: "docAddNoFile", onclick: async () => {
          const t = title.value.trim();
          if (!t) { msg.textContent = "اكتب اسم الشهادة أو المستند أولاً (مثل: شهادة PMP)."; msg.className = "hint err"; return title.focus(); }
          const docs = await HA.store.get("docs", []);
          if (docs.length >= 20) { msg.textContent = "وصلت الحد الأقصى (20 مستند). احذف مستنداً قديماً أولاً."; msg.className = "hint err"; return; }
          await HA.store.patch("docs", (L) => [...L, { id: HA.uid(), kind: kind.value, title: t, name: t, type: "", size: 0, noFile: true, at: Date.now() }], []);
          title.value = ""; msg.textContent = ""; msg.className = "hint"; UI.toast("أضفناها لسيرتك — تظهر في السير المكيّفة، وتقدر ترفق ملفها بأي وقت"); draw();
        } }, "＋ أضفها للسيرة"), input), h("p", { class: "hint", style: "margin:4px 0 0" }, "«إضافة المستند» = تختار ملفه وتضيفه. «أضفها للسيرة» = بالاسم فقط بدون ملف (ترفق الملف لاحقاً). الشهادات والدورات والرخص اللي تضيفها تنكتب في قسم «Certifications» في سيرك المكيّفة. ما نرفع للمواقع إلا اللي لها ملف."), msg, list);
  }

  /* ================= onboarding wizard ================= */
  const STEP_NAMES = ["اسمك", "سيرتك", "هدفك", "المواقع"];
  function wizard(step = 1) {
    $top.hidden = true; document.getElementById("shell").classList.add("solo"); document.getElementById("side").hidden = true;
    const bar = h("ol", { class: "steps", "aria-label": "مراحل الإعداد" }, STEP_NAMES.map((name, i) =>
      h("li", { class: i + 1 < step ? "done" : i + 1 === step ? "cur" : "", "aria-current": i + 1 === step ? "step" : null },
        h("span", { "aria-hidden": "true" }, i + 1), name)));
    S.step = step;
    const go = (n) => { wizard(n); window.scrollTo(0, 0); };
    const body = [wizStep1, wizStep2, wizStep3, wizStep4][step - 1](go);
    $main.replaceChildren(h("section", { class: "setup-flow", "aria-label": "إعداد مساعد التوظيف" },
      h("header", { class: "setup-heading" },
        h("img", { src: "../icons/icon48.png", width: 42, height: 42, alt: "" }),
        h("div", {}, h("h1", {}, "مساعد التوظيف"), h("p", { class: "stepname" }, `الخطوة ${step} من ${STEP_NAMES.length}`))),
      bar, body));
  }

  function wizStep1(go) {
    const p = S.profile || {};
    const f = (id, ph = "", type = "text") => h("input", { id, type, value: p[id] || "", placeholder: ph, autocomplete: "off", dir: type === "email" || type === "tel" || /En$/.test(id) ? "ltr" : "auto" });
    const fn = f("firstName", "مثال: إبراهيم، عبدالله"), ln = f("lastName", "مثال: العسيري، الزهراني"), fne = f("firstNameEn", "Example: Ibrahim, Abdullah"), lne = f("lastNameEn", "Example: Alasiri, Alzahrani"), em = f("email", "name@gmail.com", "email"), ph = f("phone", "05xxxxxxxx", "tel");
    const city = h("select", { id: "city" }, h("option", { value: "" }, "— اختر مدينتك —"), HA.CITIES.map((c) => h("option", { value: c[1], selected: p.city === c[1] }, c[0])));
    const err = h("div", { class: "hint err" }), edu = eduFields(false);
    /* the Arabic and the English name are one person: when one language is typed, the other is suggested (never forced) */
    const nameHint = pairHint(() => ({ firstName: fn.value.trim(), lastName: ln.value.trim(), firstNameEn: fne.value.trim(), lastNameEn: lne.value.trim() }), (fl) => { for (const [k, el] of [["firstName", fn], ["lastName", ln], ["firstNameEn", fne], ["lastNameEn", lne]]) if (k in fl) el.value = fl[k]; });
    [fn, ln].forEach((el) => el.addEventListener("input", () => nameHint.update("ar"))); [fne, lne].forEach((el) => el.addEventListener("input", () => nameHint.update("en")));
    const next = h("button", { class: "btn p", onclick: async () => {
      const v = { firstName: fn.value.trim(), lastName: ln.value.trim(), firstNameEn: fne.value.trim(), lastNameEn: lne.value.trim(), email: em.value.trim(), phone: ph.value.trim(), city: city.value, eduLevel: edu.level.value, eduMajor: edu.major.value.trim() };
      if (!v.firstName || !v.lastName) return (err.textContent = "اكتب الاسم الأول والأخير بالعربي.");
      if (!v.firstNameEn || !v.lastNameEn) return (err.textContent = "اكتب اسمك بالإنجليزي كذلك (تقدر تضغط الاقتراح).");
      if (!HA.names.arabicOnly(v.firstName) || !HA.names.arabicOnly(v.lastName)) return (err.textContent = "الاسم العربي لازم يكون بحروف عربية (بدون أرقام أو حروف إنجليزية).");
      if (!HA.names.latinOnly(v.firstNameEn) || !HA.names.latinOnly(v.lastNameEn)) return (err.textContent = "الاسم الإنجليزي لازم يكون بحروف إنجليزية.");
      if (v.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.email)) return (err.textContent = "الإيميل غير صحيح — اكتبه صح أو اتركه فاضي.");
      if (v.phone && !/^[+\d][\d\s\-]{6,}$/.test(HA.normDigits(v.phone))) return (err.textContent = "رقم الجوال غير صحيح.");
      v.phone = HA.normDigits(v.phone).replace(/[\s\-]/g, "");
      S.profile = { ...p, ...v }; await HA.store.set("profile", S.profile); await addCityToGoals(v.city); go(2);
    } }, "التالي ←");
    return h("div", { class: "card" }, h("h2", {}, "عرّفنا على نفسك"), h("p", { class: "lead" }, "نستخدمها لتعبئة نماذج التقديم. تبقى على جهازك فقط."),
      h("div", { class: "set-safe", role: "note" }, (S.settings.apply?.liSubmit !== false ? `🛡 ما يكتب كلمات مرور أو ${(S.settings.agent?.gmailCodes === true ? "رمز الجوال" : "رموز تحقق")} أو أرقام هوية.` : `🛡 ما يكتب كلمات مرور أو ${(S.settings.agent?.gmailCodes === true ? "رمز الجوال" : "رموز تحقق")} أو أرقام هوية، وفي LinkedIn أنت تضغط زر الإرسال بنفسك.`)),
      h("div", { class: "grid g2" }, UI.field("الاسم الأول (عربي)", fn), UI.field("الاسم الأخير (عربي)", ln)),
      h("div", { class: "grid g2" }, UI.field("First name (English)", fne), UI.field("Last name (English)", lne)), nameHint.el,
      UI.field("الإيميل (يفضّل إضافته)", em),
      h("details", { class: "wiz-more" }, h("summary", {}, "بيانات إضافية (اختياري): الجوال، المدينة، التعليم، الصورة"),
        h("div", { class: "grid g2" }, UI.field("الجوال", ph), UI.field("مدينتك", city)), edu.el, photoBlock()),
      err, h("div", { class: "row space", style: "margin-top:12px" }, h("button", { class: "btn", id: "wizRestore", type: "button", title: "لو عندك ملف نسخة احتياطية من قبل (جهاز جديد أو بعد إعادة التركيب)", onclick: () => chooseBackup(async () => { await load(); if (S.onboarded) nav("jobs"); else route(); }) }, "↩ عندي نسخة احتياطية (استرجع بياناتي)"), next));
  }

  function wizStep2(go) {
    const out = h("div"), nbox = h("div"), next = h("button", { class: "btn p", disabled: !S.cv || nameBlocked(), onclick: () => go(3) }, "التالي ←");
    const refreshName = () => { nbox.replaceChildren(nameBox(refreshName) || (S.cv ? nameLine("nameOk") : "")); next.disabled = !S.cv || nameBlocked(); };
    const showCv = (res) => {
      const c = [h("div", { class: "row space" }, h("div", {}, h("b", {}, "📎 " + S.cv.name), h("div", { class: "hint" }, `${Math.round(S.cv.size / 1024)} ك.ب — تم استخراج ${res.ats.wc} كلمة`)), h("button", { class: "btn sm", onclick: () => { S.cv = null; HA.store.remove("cv"); HA.store.remove("cvFile"); out.replaceChildren(drop); next.disabled = true; } }, "تغيير")), h("h3", {}, "نتيجة فحص ATS"), UI.atsView(res.ats)];
      out.replaceChildren(h("div", {}, c));
    };
    const onFile = async (file) => {
      out.replaceChildren(h("p", { class: "muted" }, "نقرأ السيرة…"));
      try {
        const res = await ingestCv(file);
        if (!S.profile.phone && res.guess.phone) { S.profile.phone = res.guess.phone; await HA.store.set("profile", S.profile); }
        showCv(res); refreshName();
      } catch (e) { out.replaceChildren(drop, h("p", { class: "err" }, e.message)); }
    };
    const drop = cvDrop(onFile);
    if (S.cv) { const res = { ats: HA.ats.analyze(S.cv.text, {}) }; showCv(res); refreshName(); } else out.append(drop, h("details", { class: "wiz-more", id: "wizCvMake" }, h("summary", {}, "ما عندي سيرة — أنشئها لي"), cvBuilder((res) => { showCv(res); refreshName(); })));
    return h("div", { class: "card" }, h("h2", {}, "ارفع سيرتك الذاتية"), h("p", { class: "lead" }, "نفحصها فوراً بمعايير أنظمة تتبّع المتقدمين (ATS) ونعطيك تعديلات واضحة. هي نفسها السيرة التي تُرفق مع الإيميل وتُرفع في نماذج التقديم. وتقدر لاحقاً تضيف شهاداتك ووثيقة تخرجك من تبويب «السيرة»."), out,
      nbox, h("div", { class: "row space", style: "margin-top:16px" }, h("button", { class: "btn", onclick: () => go(1) }, "→ السابق"), next));
  }

  /* goals editor (used by wizard step 3 and the settings tab) */
  const EXCL_EXAMPLES = ["مبيعات ميدانية", "عمولة", "سائق", "كاشير", "تسويق شبكي"];
  function goalsEditor(onChange, brief) {
    const G = S.goals, ch = () => { saveGoals(); onChange?.(); };
    const toggle = (arr, v, on) => { const i = arr.indexOf(v); if (on && i < 0) arr.push(v); if (!on && i >= 0) arr.splice(i, 1); ch(); };
    const hasTitle = (it) => G.titles.some((t) => !t.custom && t.en === it[1]);
    const trackCards = HA.TRACKS.map((t) => { const b = h("button", { type: "button", class: "tcard", "aria-pressed": String(G.tracks.includes(t.id)) }, h("b", {}, t.ar), h("span", {}, t.desc)); b.addEventListener("click", () => { const on = b.getAttribute("aria-pressed") !== "true"; b.setAttribute("aria-pressed", String(on)); toggle(G.tracks, t.id, on); }); return b; });

    /* ---- job types: «اخترت» strip (every chosen title, any field), one search over all fields and titles (ar / en), a grid of field chips
       (one field opens at a time) and one box for a title that is not in the list. The data is HA.CATALOG (tracks.js) only. ---- */
    const titlesBox = h("div", { class: "gp" }), allT = h("div", { class: "allopt" });
    const parseCustom = (v) => { const [ar, en] = v.split("|").map((x) => x.trim()); return { ar, en: en || ar }; };
    const drawTitles = () => {
      allT.replaceChildren(UI.chip("✓ كل الوظائف المتاحة (بدون تحديد هدف)", G.titlesAll, (on) => { G.titlesAll = on; ch(); drawTitles(); }),
        h("p", { class: "hint", style: "margin:4px 0 0" }, G.titlesAll ? "راح نعرض كل الوظائف المناسبة لمستواك بغض النظر عن المسمى. تقدر تضيّق بالاستبعاد تحت." : "أو حدّد الأنواع اللي تبيها تحت — الوظائف اللي تطلع ويقدّم عليها البرنامج تطابقها."));
      titlesBox.hidden = !!G.titlesAll;
    };
    const OTHER = "أخرى", FIELDS = [...HA.CATALOG, { g: OTHER, en: "other", items: [] }];
    const asT = (t) => (typeof t === "string" ? { ar: t, en: t, custom: true } : t);
    const fieldOf = (t) => { t = asT(t); return t.custom ? (HA.CATALOG.some((f) => f.g === t.cat) ? t.cat : OTHER) : HA.CATALOG.find((f) => f.items.some((it) => it[1] === t.en))?.g || OTHER; };
    const count = (f) => G.titles.filter((t) => fieldOf(t) === f.g).length;
    const setTitle = (it, on) => { if (on && !hasTitle(it)) G.titles.push({ ar: it[0], en: it[1] }); if (!on) G.titles = G.titles.filter((t) => asT(t).custom || t.en !== it[1]); ch(); draw(); };
    const drop = (t) => { G.titles = G.titles.filter((x) => x !== t); ch(); draw(); };
    const nrm = (s) => HA.norm(String(s || ""));
    let openF = FIELDS.find((f) => count(f))?.g || null;
    const mineBox = h("div", { class: "gp-mine" }), gridBox = h("div", { class: "gp-grid" }), openBox = h("div"), ownHint = h("p", { class: "hint", style: "margin:4px 0 0" });
    const search = h("input", { type: "search", placeholder: "ابحث بالمسمى أو المجال — عربي أو English", "aria-label": "ابحث عن مسمى أو مجال" });
    const own = h("input", { type: "text", placeholder: "مثال: مشرف جودة | Quality Supervisor — ثم Enter", "aria-label": "مسمى وظيفي غير موجود في القائمة" });
    const ownChip = (t) => h("button", { type: "button", class: "chip gp-custom", "aria-pressed": "true", onclick: () => drop(t) }, `${asT(t).ar} · خاص  ✕`);
    /* titles whose own words match, then every title of a field whose Arabic name matches; the English field name only when nothing else does */
    const hits = (q) => { const ws = nrm(q).split(/\s+/).filter(Boolean); if (!ws.length) return null; const has = (txt) => ws.every((w) => nrm(txt).includes(w)), all = HA.CATALOG.flatMap((f) => f.items.map((it) => [it, f]));
      const own = all.filter(([it]) => has(it.join(" "))); const byName = all.filter(([it, f]) => has(f.g) && !own.some(([x]) => x === it)); return own.length || byName.length ? [...own, ...byName] : all.filter(([, f]) => has(f.en)); };
    const draw = () => {
      const n = G.titles.length;
      mineBox.hidden = !n;
      mineBox.replaceChildren(h("div", { class: "gp-mine-h" }, h("b", {}, "اخترت"), h("span", { class: "gp-count" }, String(n)), h("span", { class: "hint", style: "margin:0" }, "— اضغط ✕ لإزالة أي واحد")),
        h("div", { class: "chips", style: "margin:6px 0 0" }, G.titles.map((t) => (asT(t).custom ? ownChip(t) : h("button", { type: "button", class: "chip", "aria-pressed": "true", onclick: () => drop(t) }, `${t.ar}  ✕`)))));
      gridBox.replaceChildren(...FIELDS.map((f) => { const c = count(f), on = openF === f.g;
        return h("button", { type: "button", class: "gp-f" + (on ? " on" : c ? " has" : ""), "aria-expanded": String(on), onclick: () => { openF = on ? null : f.g; search.value = ""; draw(); } }, h("span", {}, f.g), c ? h("span", { class: "gp-n" }, String(c)) : null); }));
      const r = hits(search.value), f = FIELDS.find((x) => x.g === openF);
      if (r) openBox.replaceChildren(h("div", { class: "row space" }, h("b", {}, `نتائج «${search.value.trim()}»`), h("span", { class: "hint", style: "margin:0" }, `${r.length} مسمى`)),
        r.length ? h("div", { class: "chips" }, r.map(([it, fl]) => { const b = UI.chip(it[0], hasTitle(it), (on) => setTitle(it, on)); b.append(h("small", { class: "gp-in" }, ` · ${fl.g}`)); return b; }))
          : h("p", { class: "hint" }, "ما لقينا هذا المسمى في القائمة — اكتبه تحت ويصير هدف خاص ↓"));
      else if (f) { const mine = G.titles.filter((t) => asT(t).custom && fieldOf(t) === f.g);
        openBox.replaceChildren(h("div", { class: "row space" }, h("b", {}, f.g), h("span", { class: "hint", style: "margin:0" }, `${f.items.length ? `${f.items.length} مسمى • ` : ""}اخترت ${count(f)}`)),
          h("div", { class: "chips" }, f.items.map((it) => UI.chip(it[0], hasTitle(it), (on) => setTitle(it, on))), mine.map(ownChip)),
          f.items.length ? null : h("p", { class: "hint", style: "margin:0" }, "هنا تظهر المسميات اللي تكتبها بنفسك ولا تتبع مجال من المجالات."));
      } else openBox.replaceChildren();
      openBox.className = r || f ? "gp-open" : "";
      ownHint.textContent = `ينحفظ كهدف خاص تحت «${f && f.g !== OTHER ? f.g : OTHER}». اكتبه عربي أو إنجليزي، أو الاثنين بينهم | (الإنجليزي أدق في LinkedIn وIndeed).`;
    };
    const addOwn = () => { const c = parseCustom(own.value); if (!c.ar) return; if (!G.titles.some((t) => asT(t).custom && asT(t).ar === c.ar)) G.titles.push({ ...c, custom: true, cat: openF && openF !== OTHER ? openF : OTHER }); own.value = ""; ch(); draw(); };
    own.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); addOwn(); } });
    search.addEventListener("input", draw);
    titlesBox.append(mineBox, h("div", { class: "gp-search" }, h("span", { class: "gp-ico", "aria-hidden": "true" }, "⌕"), search), gridBox, openBox,
      h("div", { class: "gp-own" }, h("label", { class: "f", style: "margin:0 0 4px" }, "ما لقيت مسماك؟ اكتبه هنا"), h("div", { class: "row", style: "flex-wrap:nowrap" }, own, h("button", { type: "button", class: "btn sm p", style: "white-space:nowrap", onclick: addOwn }, "+ أضف")), ownHint));
    draw(); drawTitles();

    /* ---- places ---- */
    const P = HA.places, placesBox = h("div"), allP = h("div", { class: "allopt" }), customBox = h("span", { style: "display:contents" });
    const pChip = (p, label) => UI.chip(label || p.ar, G.places.includes(p.id), (on) => toggle(G.places, p.id, on));
    const cust = h("input", { type: "text", class: "inl", placeholder: "اكتب مدينة ثم Enter (الخبر، الدوحة…)" });
    const drawCustom = () => customBox.replaceChildren(...G.customPlaces.map((t) => h("button", { type: "button", class: "chip", "aria-pressed": "true", onclick: () => { G.customPlaces = G.customPlaces.filter((x) => x !== t); ch(); drawCustom(); } }, t + "  ✕")));
    cust.addEventListener("keydown", (e) => { if (e.key !== "Enter") return; e.preventDefault(); const v = cust.value.trim(); if (v && !G.customPlaces.includes(v)) { G.customPlaces.push(v); cust.value = ""; ch(); drawCustom(); } });
    drawCustom();
    placesBox.append(
      h("h4", { class: "sub" }, "مناطق المملكة (13 منطقة)"), h("div", { class: "chips" }, P.regions.map((r) => pChip(r))), h("p", { class: "hint", style: "margin:4px 0 8px" }, "المنطقة تشمل مدنها (مثلاً «مكة المكرمة» تشمل جدة والطائف، و«عسير» تشمل أبها وخميس مشيط ومحايل)."),
      h("h4", { class: "sub" }, "مدن بعينها"), h("div", { class: "chips" }, P.cities.map((c) => pChip(c)), customBox, cust),
      h("h4", { class: "sub" }, "دول مجلس التعاون الخليجي"), h("div", { class: "chips" }, P.countries.map((c) => pChip(c))),
      h("p", { class: "hint" }, "ما نعرض ولا نقدّم إلا على وظيفة موقعها يطابق المدينة/المنطقة/الدولة اللي اخترتها."));
    const drawPlaces = () => {
      allP.replaceChildren(UI.chip("✓ الكل (أي مدينة أو دولة)", G.placesAll, (on) => { G.placesAll = on; ch(); drawPlaces(); }),
        h("p", { class: "hint", style: "margin:4px 0 0" }, G.placesAll ? "بدون فلترة على المكان." : "اختر مكاناً أو أكثر، أو فعّل «الكل»."));
      placesBox.hidden = !!G.placesAll;
    };
    drawPlaces();

    /* ---- exclusions ---- */
    const exclBox = h("div", { class: "chips" }), excl = h("input", { type: "text", class: "exclin", placeholder: "اكتب كلمة ثم Enter — مثال: مبيعات ميدانية، عمولة، سائق" });
    const drawExcl = () => exclBox.replaceChildren(...G.exclude.map((x) => h("button", { type: "button", class: "chip", "aria-pressed": "true", onclick: () => { G.exclude = G.exclude.filter((y) => y !== x); ch(); drawExcl(); drawEx(); } }, x + "  ✕")));
    const addEx = (raw) => { for (const x of String(raw).split(/[,،\n]/).map((v) => v.trim()).filter(Boolean)) if (!G.exclude.includes(x)) G.exclude.push(x); ch(); drawExcl(); drawEx(); };
    excl.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); addEx(excl.value); excl.value = ""; } });
    excl.addEventListener("change", () => { if (excl.value.trim()) { addEx(excl.value); excl.value = ""; } });
    const exBox = h("div", { class: "chips" });
    const drawEx = () => exBox.replaceChildren(...EXCL_EXAMPLES.filter((x) => !G.exclude.includes(x)).map((x) => h("button", { type: "button", class: "chip ex", onclick: () => addEx(x) }, "+ " + x)));
    drawExcl(); drawEx();

    return h("div", {},
      h("h3", {}, "مستواك (اختر واحد أو أكثر)"), h("p", { class: "hint", style: "margin-top:-4px" }, "«خريج جديد» و«مستوى مبتدئ» مساران منفصلان — اختر الاثنين أو أحدهما حسب خبرتك."), h("div", { class: "tracks" }, trackCards),
      h("h3", {}, "هدفك الوظيفي"), allT, titlesBox,
      h("h3", {}, "المكان (مدينة أو منطقة أو دولة)"), allP, placesBox,
      ...(() => { const more = [h("h3", {}, "نمط العمل"), h("div", { class: "chips" }, MODES.map(([id, ar]) => UI.chip(ar, G.workModes.includes(id), (on) => toggle(G.workModes, id, on)))),
      h("h3", {}, "كلمات مفتاحية تستبعد (اختياري)"), h("p", { class: "hint", style: "margin-top:-4px" }, "أي وظيفة فيها واحدة من هذي الكلمات ما تظهر ولا نقدّم عليها. اضغط مثال لإضافته أو اكتب كلمتك:"),
      exBox, excl, exclBox]; return brief ? [h("details", { class: "wiz-more" }, h("summary", {}, "خيارات إضافية (اختياري): نمط العمل، كلمات تستبعد"), ...more)] : more; })());
  }

  function wizStep3(go) {
    const err = h("div", { class: "hint err" });
    return h("div", { class: "card" }, h("h2", {}, "وش تبحث عنه؟"), h("p", { class: "lead" }, "اختر مستواك ونوع الوظيفة والمكان — الباقي تقدر تغيّره بعدين."), goalsEditor(null, true), err,
      h("div", { class: "row space", style: "margin-top:16px" }, h("button", { class: "btn", onclick: () => go(2) }, "→ السابق"), h("button", { class: "btn p", onclick: () => { if (!S.goals.tracks.length) return (err.textContent = "اختر مساراً واحداً على الأقل."); if (!S.goals.titlesAll && !S.goals.titles.length) return (err.textContent = "اختر نوع وظيفة، أو فعّل «كل الوظائف المتاحة»."); if (!S.goals.placesAll && !S.goals.places.length && !S.goals.customPlaces.length) return (err.textContent = "اختر مدينة أو منطقة أو دولة، أو فعّل «الكل»."); go(4); } }, "التالي ←")));
  }

  /* one switch per place we can apply: LinkedIn / Bayt / Jadarat (search + apply together here) and Gmail (apply by e-mail) */
  async function setPlatform(id, on) {
    const G = S.goals, i = G.platforms.indexOf(id);
    if (on && i < 0) G.platforms.push(id); if (!on && i >= 0) G.platforms.splice(i, 1);
    await saveGoals(); await setEnabled(id, on);
  }
  /* Gmail + AI setup blocks (wizard step 4 and Settings) */
  /* ---- choosing a platform must also CONNECT it: one row per chosen platform with its real sign-in state ----
     (the sign-in itself — password, Nafath, codes — is always the person's; we open the page and detect it) */
  const connectPanels = new Set();
  const refreshPanels = () => { for (const p of [...connectPanels]) { if (!p.el.isConnected) { connectPanels.delete(p); continue; } p.draw(); } };
  function connectPanel() {
    const box = h("div", { id: "connectPanel", class: "connect" });
    const draw = async () => {
      const chosen = S.goals.platforms || [], sites = chosen.filter((id) => SITE_IDS.includes(id)), lists = chosen.filter((id) => !SITE_IDS.includes(id));
      box.hidden = !chosen.length; if (!chosen.length) return box.replaceChildren();
      const acc = await HA.store.get("accounts", {}), ls = await HA.store.get("listingState", {});
      const row = (id) => {
        const ac = acc[id] || {}, on = ac.loggedIn === true, off = ac.loggedIn === false;
        const txt = checking[id] ? "نفحص الحساب… (قد ينفتح تبويب بالخلفية)" : on ? "✔ الحساب مربوط" : off ? "غير مربوط — اضغط «سجّل دخول»" : ac.why || "ما انفحص بعد — اضغط «تحقق»، أو «سجّل دخول» إذا ما سجّلت";
        return h("div", { class: "acct", "data-p": id }, h("div", { class: "mark m-" + id, "aria-hidden": "true" }, logoEl(id)),
          h("div", {}, h("b", {}, PNAME[id]), h("div", { class: "st " + (checking[id] ? "unk" : on ? "on" : off ? "off" : "unk") }, txt)),
          h("div", { class: "btns" },
            on ? null : h("button", { class: "btn sm p", type: "button", "data-act": "login", onclick: async () => { try { await send({ type: "account:login", platform: id }); UI.toast(`فتحنا صفحة الدخول في ${PNAME[id]} — سجّل دخولك بنفسك وبنكتشف ذلك تلقائياً`, 5000); } catch (er) { UI.toast(er.message, 5000); } } }, "سجّل دخول"),
            h("button", { class: "btn sm", type: "button", "data-act": "check", disabled: checking[id] || undefined, onclick: () => checkPlatforms([id], true) }, on ? "إعادة فحص" : "تحقق")));
      };
      const lrow = (id) => {
        const s = ls[id] || {}, n = s.count;
        const txt = s.running ? "نجلب الروابط المباشرة من الموقع…" : s.error ? "⚠ " + s.error : n ? `✔ ${n} رابط مباشر جاهز — تلقاها في صفحة «الوظائف»` : "بدون حساب — نجلب الروابط المباشرة";
        return h("div", { class: "acct", "data-p": id }, h("div", { class: "mark m-" + id, "aria-hidden": "true" }, logoEl(id)),
          h("div", {}, h("b", {}, PNAME[id]), h("div", { class: "st " + (s.error ? "off" : n ? "on" : "unk") }, txt)),
          h("div", { class: "btns" }, h("button", { class: "btn sm", type: "button", "data-act": "fetch", disabled: s.running || undefined, onclick: () => fetchListing(id) }, n ? "حدّث الروابط" : "اجلب الروابط")));
      };
      box.replaceChildren(h("h3", { style: "margin:10px 0 2px" }, "اربط حساباتك في المنصات المختارة"),
        h("p", { class: "hint", style: "margin:0 0 4px" }, sites.length ? "اختيار المنصة لحاله ما يكفي: لازم تسجّل دخولك فيها (نفتح لك صفحة الدخول). الدخول ونفاذ وكلمة المرور والرموز كلها منك أنت — الإضافة ما تكتبها، وتكتشف الربط تلقائياً." : "المنصات المختارة مواقع إعلانات بدون حساب."),
        ...sites.map(row), ...lists.map(lrow));
    };
    const p = { el: box, draw }; connectPanels.add(p); draw(); return p;
  }
  /* announcement sites (كل الوظائف / أوامر توظيف) need no account: the moment they are on we read their list and keep the DIRECT links */
  async function fetchListing(id) {
    UI.toast(`نجلب الروابط المباشرة من ${PNAME[id]}…`, 3500);
    /* the site's permission (an update can leave it ungranted — then the page never answers): asked right here, in the click */
    const P = HA.PLATFORMS.find((x) => x.id === id);
    if (P?.url) { try { const o = new URL(P.url).hostname.replace(/^www\./, ""); const origins = [`https://${o}/*`, `https://*.${o}/*`]; if (!(await ext.permissions.contains({ origins }))) await ext.permissions.request({ origins }); } catch { /* */ } }
    try { const r = await send({ type: "listing:fetch", platform: id }); UI.toast(r?.count ? `جاهز: ${r.count} رابط مباشر من ${PNAME[id]} (في صفحة «الوظائف»)` : `ما لقينا إعلانات في ${PNAME[id]} حالياً`, 5000); }
    catch (e) { UI.toast(`${PNAME[id]}: ${e.message}`, 6000); }
    refreshPanels(); S.refreshListing?.();
  }
  function platformsBlock() {
    const G = S.goals;
    const sum = h("p", { class: "hint", id: "platSummary", role: "status" });
    const drawSum = () => { const n = S.goals.platforms.map((id) => PNAME[id] || id); sum.className = n.length ? "hint ok" : "hint err"; sum.textContent = n.length ? `المنصات المختارة (${n.length}): ${n.join("، ")}` : "ما اخترت أي منصة بعد — اضغط على المنصة اللي تبيها."; };
    drawSum();
    const cp = connectPanel();
    const afterPick = (id) => {
      cp.draw();
      if (SITE_IDS.includes(id)) { UI.toast(`اخترت ${PNAME[id]} — اربط حسابك فيها: اضغط «سجّل دخول» في الأسفل.`, 6000); checkPlatforms([id]); }
      else fetchListing(id);
      setTimeout(() => cp.el.scrollIntoView?.({ block: "nearest", behavior: "smooth" }), 200);
    };
    return h("div", {}, h("div", { class: "chips" }, HA.PLATFORMS.map((p) => UI.chip([logoEl(p.id), p.ar], G.platforms.includes(p.id), async (on) => { await setPlatform(p.id, on); drawSum(); on ? afterPick(p.id) : cp.draw(); }))), sum, cp.el,
      h("details", { class: "how" }, h("summary", {}, "ملاحظات عن كل موقع"), h("ul", { class: "hint", style: "margin:4px 0;padding:0 18px" }, HA.PLATFORMS.map((p) => h("li", {}, `${p.ar}: ${p.note}`)))),
      h("p", { class: "hint" }, "البحث يفتح صفحات المنصات في تبويبات خلفية بحسابك أنت (لازم تكون مسجّل دخول). لا نخزّن كلمات سر ولا نضغط «إرسال» نيابة عنك في المواقع."));
  }
  function gmailBlock(rerender) {
    const box = h("div"), cid = (S.settings.gmail?.clientId) || "";
    const redirect = ext.identity.getRedirectURL();
    const idIn = h("input", { type: "text", value: cid, dir: "ltr", placeholder: "xxxxxxxx.apps.googleusercontent.com", autocomplete: "off" });
    const save = h("button", { class: "btn", onclick: async () => { S.settings.gmail = { ...(S.settings.gmail || {}), clientId: idIn.value.trim() }; await saveSettings(); UI.toast("تم حفظ Client ID"); draw(); } }, "حفظ");
    const draw = async () => {
      const st = await send({ type: "gmail:status" }).catch(() => ({ connected: false }));
      const cur = S.settings.gmail?.clientId || st.bundledCid;
      const stat = st.connected
        ? h("div", { class: "row space" }, h("span", { class: "ok" }, "✔ مربوط: " + st.email), h("div", { class: "row" }, h("button", { class: "btn sm", onclick: async (e) => { await UI.busy(e.target, async () => { try { const r = await send({ type: "gmail:sync" }); UI.toast(r.updated ? `تحدّثت ${r.updated} حالة` : "لا جديد"); } catch (er) { UI.toast(er.message); } }); } }, "تحقق من الردود الآن"), h("button", { class: "btn sm danger", onclick: async () => { await send({ type: "gmail:disconnect" }); draw(); rerender?.(); } }, "فك الربط")))
        : h("button", { class: "btn p", disabled: !cur, onclick: async (e) => { await UI.busy(e.target, async () => { try { await send({ type: "gmail:connect" }); UI.toast("تم ربط Gmail"); draw(); rerender?.(); } catch (er) { UI.toast(er.message, 6000); } }); } }, "ربط حساب Gmail");
      box.replaceChildren(stat, !cur && !st.connected ? h("p", { class: "hint" }, "أدخل Client ID أولاً (الخطوات أدناه) ثم اضغط ربط.") : null);
    };
    draw();
    return h("div", {}, box,
      h("details", { class: "how", open: !cid || undefined }, h("summary", {}, "إعداد الربط (مرة واحدة، 5 دقائق)"), h("ol", {},
        h("li", {}, "افتح ", h("a", { href: "https://console.cloud.google.com/apis/credentials", target: "_blank", rel: "noopener" }, "Google Cloud Console"), " وأنشئ مشروعاً، ثم فعّل «Gmail API» من المكتبة."),
        h("li", {}, "من «OAuth consent screen» اختر External وأضف إيميلك ضمن Test users."),
        h("li", {}, "من Credentials ← Create credentials ← OAuth client ID ← النوع «Web application»."),
        h("li", {}, "ضع هذا الرابط في Authorized redirect URIs:"), h("div", { class: "copy" }, h("input", { readonly: true, value: redirect, "aria-label": "Redirect URI" }), h("button", { class: "btn sm", onclick: () => { navigator.clipboard?.writeText(redirect).then(() => UI.toast("تم النسخ")); } }, "نسخ")),
        h("li", {}, "انسخ Client ID والصقه في الحقل أدناه.")),
        h("p", { class: "hint" }, "الصلاحيات المطلوبة: إرسال الإيميل (gmail.send) وقراءة الردود (gmail.readonly). الرمز يُحفظ على جهازك فقط، وتقدر تفك الربط بأي وقت.")),
      h("div", { class: "row" }, h("div", { style: "flex:1;min-width:240px" }, idIn), save));
  }
  /* the AI agent: the person picks ONE (Claude / Gemini / ChatGPT-OpenAI); only that agent's key, model and API address are shown */
  const AGENTS = [
    { id: "claude", name: "Claude", by: "Anthropic", key: "claudeKey", model: "claudeModel", url: "claudeUrl", ph: "claude-sonnet-5-5", keyPh: "مفتاح Claude API (sk-ant-…)" },
    { id: "gemini", name: "Gemini", by: "Google", key: "geminiKey", model: "geminiModel", url: "geminiUrl", ph: "gemini-3.8-flash", keyPh: "مفتاح Gemini API" },
    { id: "openai", name: "ChatGPT", by: "OpenAI", key: "openaiKey", model: "openaiModel", url: "openaiUrl", ph: "gpt-5.6", keyPh: "مفتاح OpenAI API (sk-…)" },
    /* for the developer's own testing: shown only while the debug bridge runs (or when already picked) — answers come from `claude -p` on this computer */
    { id: "local", name: "Claude Code", by: "على جهازي", local: true },
  ];
  function aiBlock() {
    const a = { ...HA.ai.DEFAULTS, ...(S.settings.ai || {}) };
    const upd = async (patch) => { S.settings.ai = { ...a, ...patch, autoOnDone: true }; Object.assign(a, patch, { autoOnDone: true }); await saveSettings(); };
    const en = h("input", { type: "checkbox", checked: a.enabled || undefined, id: "ai-en" });
    en.addEventListener("change", () => upd({ enabled: en.checked }));
    /* a key that works must not stay «off»: typing a key / a passing test / picking an agent that already has a key switches the AI on (the person can still switch it off) */
    const turnOn = async () => { if (!a.enabled) { await upd({ enabled: true }); en.checked = true; return true; } return false; };
    const fields = h("div", { id: "aiFields" }), res = h("span", { class: "hint", id: "aiRes" });
    const cur = () => AGENTS.find((x) => x.id === a.provider);
    const drawFields = () => {
      const A = cur();
      if (A?.local) {
        const t = h("button", { class: "btn sm", id: "ai-test", onclick: (e) => UI.busy(e.target, async () => {
          res.className = "hint"; res.textContent = "نختبر… (أول مرة ممكن تاخذ نص دقيقة)";
          try { const r = await send({ type: "ai:test", cfg: { ...a, enabled: true } }); const woke = r.passed ? await turnOn() : false; res.className = "hint " + (r.passed ? "ok" : "err"); res.textContent = (r.passed ? "✔ " : "✘ ") + (r.why || "") + (woke ? " — وفعّلنا الوكيل." : ""); }
          catch (er) { res.className = "hint err"; res.textContent = "✘ " + er.message; }
        }) }, "اختبار");
        return fields.replaceChildren(h("p", { class: "hint", id: "aiLocalModel" }, "النموذج تلقائي حسب الاحتياج: Haiku السريع للخطوات الصغيرة (الفرز وتعبئة النماذج)، Sonnet لفهم السيرة والوثائق والرسائل، وOpus الأقوى بس لما يعلق الوكيل."), h("p", { class: "hint", id: "aiLocalNote" }, "بدون مفتاح ولا فلوس API: الأسئلة يجاوبها Claude Code على جهازك باشتراكك في Claude. يشتغل بس وجسر التشخيص (npm run debug) شغّال، وأبطأ من الـ API (كل سؤال ثواني)، وينحسب من حد استخدام اشتراكك. لتجربتك أنت بس."), h("div", { class: "row" }, t, res));
      }
      if (!A) return fields.replaceChildren(h("p", { class: "hint", id: "aiPick" }, "اختر الوكيل اللي تبي تستخدمه (Claude أو Gemini أو ChatGPT/OpenAI) وبعدها حط مفتاحه."));
      const key = h("input", { type: "password", value: a[A.key], dir: "ltr", autocomplete: "off", placeholder: A.keyPh, id: "ai-key" }), model = h("input", { type: "text", value: a[A.model], dir: "ltr", autocomplete: "off", placeholder: A.ph, id: "ai-model" });
      if (a[A.url] && HA.ai.isWebsiteUrl(a[A.url])) { upd({ [A.url]: HA.ai.URLS[A.id] }); a[A.url] = HA.ai.URLS[A.id]; }      // a page link pasted here earlier → back to the official API address
      const url = h("input", { type: "url", value: a[A.url], dir: "ltr", autocomplete: "off", placeholder: HA.ai.URLS[A.id], id: "ai-url" });
      key.addEventListener("change", async () => { const c = HA.ai.cleanKey(key.value); if (c !== key.value) key.value = c; await upd({ [A.key]: c }); if (c) await turnOn(); });
      model.addEventListener("change", () => upd({ [A.model]: model.value.trim() || HA.ai.DEFAULTS[A.model] }));
      url.addEventListener("change", async () => {
        const v = url.value.trim() || HA.ai.URLS[A.id]; let valid = false;
        try { const x = new URL(v); valid = x.protocol === "https:" || (x.protocol === "http:" && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(x.hostname)); } catch { /* not a link */ }
        if (!valid) { url.value = a[A.url]; return UI.toast("الرابط لازم يبدأ بـ https:// (أو http://localhost لجهازك).", 5000); }
        if (HA.ai.isWebsiteUrl(v)) { await upd({ [A.url]: HA.ai.URLS[A.id] }); url.value = HA.ai.URLS[A.id]; return UI.toast("هذا رابط صفحة في موقع الشركة مو رابط الـ API. المفتاح تلصقه في خانة المفتاح، والرابط خليناه الرسمي.", 8000); }
        const ep = HA.ai.endpoint({ [A.url]: v }, A.id);
        await upd({ [A.url]: v }); url.value = v;
        try { const o = new URL(ep).origin; if (!/^https:\/\/(api\.openai\.com|api\.anthropic\.com|generativelanguage\.googleapis\.com)$/.test(o)) { const ok = await ext.permissions.request({ origins: [o + "/*"] }); if (!ok) UI.toast("بدون صلاحية هذا الموقع ما نقدر نتصل بالرابط الجديد.", 6000); else UI.toast("انتبه: مفتاحك يُرسل لهذا الرابط بالذات — حطه فقط لو تثق فيه.", 7000); } } catch { /* ignore */ }
      });
      const reset = h("button", { class: "btn sm", type: "button", id: "ai-url-reset", onclick: async () => { await upd({ [A.url]: HA.ai.URLS[A.id] }); url.value = HA.ai.URLS[A.id]; } }, "الرابط الرسمي");
      const test = h("button", { class: "btn sm", id: "ai-test", onclick: async (e) => {
        const clean = HA.ai.cleanKey(key.value); if (clean !== key.value) key.value = clean;     // spaces / new lines / hidden marks from the paste never reach the request
        await upd({ [A.key]: clean, [A.model]: model.value.trim() || HA.ai.DEFAULTS[A.model] });
        await UI.busy(e.target, async () => {
          res.className = "hint"; res.textContent = "نختبر…";
          try {
            const r = await send({ type: "ai:test", cfg: { ...a, enabled: true } });
            const woke = r.passed ? await turnOn() : false;
            res.className = "hint " + (r.passed ? "ok" : "err");
            res.replaceChildren(h("div", {}, (r.passed ? "✔ " : "✘ ") + (r.why || (r.passed ? "يعمل" : "فشل")) + (r.passed ? (woke ? " — وفعّلنا وكيل الذكاء الاصطناعي تلقائياً." : a.enabled ? " — وكيل الذكاء الاصطناعي مفعّل." : "") : "")), !r.passed && r.raw ? h("div", { dir: "ltr", style: "font-size:12px;opacity:.85;margin-top:3px;word-break:break-word;text-align:left" }, (r.status ? r.status + " — " : "") + r.raw) : null);
          } catch (er) { res.textContent = "✘ " + er.message; res.className = "hint err"; }
        });
      } }, "اختبار");
      fields.replaceChildren(UI.field(`مفتاح ${A.name} (${A.by}) API`, key),
        /* the service address is NOT something the person needs: it is kept out of sight (and out of the way) unless they open «متقدم» */
        h("details", { id: "aiAdv", open: !!((a[A.url] && a[A.url] !== HA.ai.URLS[A.id]) || (a[A.model] && a[A.model] !== HA.ai.DEFAULTS[A.model])), style: "margin:8px 0" },
          h("summary", { class: "hint", style: "cursor:pointer;margin:0" }, "متقدّم — الموديل ورابط الخدمة (البرنامج يضبطهم تلقائياً، ما تحتاج تغيّرهم)"),
          h("div", { style: "margin:8px 0" }, UI.field("الموديل", model), h("p", { class: "hint" }, A.id === "claude" ? "تلقائي: البرنامج يجرّب موديلات Claude المعروفة ويستخدم اللي يشتغل في حسابك. غيّره فقط لو طلع موديل جديد تبيه." : "غيّره فقط لو الموديل الافتراضي ما اشتغل في حسابك.")),
          h("div", { class: "warn", id: "aiUrlNote", style: "margin:8px 0" }, "يرجى ترك الرابط بدون تغيير لضمان استمرار عمل البرنامج. الرابط رابط مباشر لخدمة الوكيل (API) وليس رابط صفحة."),
          UI.field(`رابط خدمة ${A.id === "openai" ? "ChatGPT / OpenAI" : A.name}`, h("div", { class: "row", style: "gap:6px;flex-wrap:nowrap" }, h("div", { style: "flex:1;min-width:0" }, url), reset)),
          h("p", { class: "hint" }, A.id === "openai" ? "للمستخدم المتقدّم فقط: بوابة متوافقة مع OpenAI (مثل OpenRouter أو خادم محلي). المفتاح يُرسل لهذا الرابط فقط." : "للمستخدم المتقدّم فقط: بوابة وسيطة. المفتاح يُرسل لهذا الرابط فقط. مفتاحك الطويل (sk-ant-…) مكانه خانة المفتاح، مو هنا.")),
        h("div", { class: "row" }, test, res));
    };
    const seg = h("div", { class: "row", role: "radiogroup", "aria-label": "الوكيل", id: "aiAgents", style: "gap:8px;margin:4px 0 10px" }, AGENTS.map((A) => {
      const b = h("button", { type: "button", class: "btn" + (a.provider === A.id ? " p" : ""), role: "radio", "aria-checked": String(a.provider === A.id), id: "ai-" + A.id, style: "flex:1;min-width:110px;flex-direction:column;gap:2px;padding:8px 10px" }, h("b", {}, A.name), h("small", { style: "opacity:.8" }, A.by));
      b.addEventListener("click", async () => { await upd({ provider: A.id }); if (a[A.key]) await turnOn(); seg.querySelectorAll("button").forEach((x) => { const on = x.id === "ai-" + A.id; x.classList.toggle("p", on); x.setAttribute("aria-checked", String(on)); }); res.textContent = ""; drawFields(); });
      if (A.local && a.provider !== "local") { b.hidden = true; fetch("http://127.0.0.1:47321/", { cache: "no-store", signal: AbortSignal.timeout(1500) }).then((r) => { if (r.ok) b.hidden = false; }).catch(() => {}); }      // the bridge runs → show it
      return b;
    }));
    drawFields();
    return h("div", {}, h("p", { class: "hint", style: "margin-top:0" }, "اختياري. الإضافة تشتغل بالقواعد بدونه. مع المفتاح: «الوكيل الذكي» يتحكم بالمتصفح ويكمّل التقديم المتعثّر، ويكيّف سيرتك للوظيفة (من محتواها الحقيقي فقط)، ويصيغ رسالة التقديم، ويصنّف ردود الإيميل، ويراجع سيرتك. أول ما تحط المفتاح وينجح الاختبار يتفعّل تلقائياً. المفتاح يبقى على جهازك ويُرسل فقط لمزوّد الخدمة الذي تختاره."),
      h("label", { class: "row", for: "ai-en", style: "margin-bottom:8px;cursor:pointer" }, en, h("b", {}, "تفعيل وكيل الذكاء الاصطناعي")),
      h("b", {}, "اختر الوكيل"), seg, fields,
      h("div", { style: "margin-top:10px" }, h("b", {}, "📄 السيرة اللي ترسل في التقديم"), cvChoice("ai-tailor", S.settings.auto?.tailorCv !== false, async (v) => { S.settings.auto = { ...(S.settings.auto || {}), tailorCv: v }; await saveSettings(); })),
      (() => { const c = h("input", { type: "checkbox", id: "auto-general", checked: S.settings.auto?.general === true || undefined }); c.addEventListener("change", async () => { S.settings.auto = { ...(S.settings.auto || {}), general: c.checked }; await saveSettings(); }); return h("label", { class: "row", for: "auto-general", style: "margin-top:10px;cursor:pointer;align-items:flex-start;flex-wrap:nowrap" }, h("span", { style: "flex:none;margin-top:2px" }, c), h("span", {}, h("b", {}, "🧰 لو ما لقينا في تخصصك: وظائف عامة ما تحتاج خبرة عالية"), h("div", { class: "hint", style: "margin:2px 0 0" }, "الأتمتة تبحث أول بتخصصك ثم بمجال سيرتك؛ لو ما طلع شي تقدّم على دعم فني وخدمة عملاء وإدخال بيانات ومساعد إداري واستقبال ومبيعات (خريج/مبتدئ) وتكيّف سيرتك. مطفي = نسألك وقتها."))); })());
  }


  /* ---------- smart agent settings: optional, uses this browser + your own AI key ---------- */
  async function agentBlock() {
    const A = () => (S.settings.agent = { enabled: false, mode: "review", askMode: true, ...(S.settings.agent || {}) });
    const FX = () => (S.settings.fx = { icon: true, frame: true, highlight: true, ripple: true, ...(S.settings.fx || {}) });
    const a = A(), fx = FX();
    const en = h("input", { type: "checkbox", id: "agent-en", checked: a.enabled || undefined });
    en.addEventListener("change", async () => {
      if (en.checked) {
        let ok = false; try { ok = await ext.permissions.request({ origins: ["*://*/*"] }); } catch { /* */ }
        if (!ok) { en.checked = false; return UI.toast("بدون صلاحية «كل المواقع» ما يشتغل الوكيل — تقدر تفعّله لاحقاً.", 6000); }
        if (!HA.ai.ready({ ...HA.ai.DEFAULTS, ...(S.settings.ai || {}) })) UI.toast("الوكيل يحتاج وكيل ذكاء اصطناعي مفعّل مع مفتاحه (Claude أو Gemini أو ChatGPT/OpenAI) — اختره من قسم «وكيل الذكاء الاصطناعي».", 8000);
      } else { try { await ext.permissions.remove({ origins: ["*://*/*"] }); } catch { /* */ } }
      A().enabled = en.checked; await saveSettings(); UI.toast(en.checked ? "فعّلنا الوكيل" : "أوقفنا الوكيل");
    });
    const codeBox = h("input", { type: "checkbox", id: "agent-gmailCodes", checked: a.gmailCodes === true || undefined });
    codeBox.addEventListener("change", async () => {
      if (codeBox.checked && !(await send({ type: "gmail:status" }).catch(() => ({}))).connected) { codeBox.checked = false; return UI.toast("اربط Gmail أولاً (الإعدادات ← المواقع والتقديم ← Gmail) — نقرا منه رسالة التحقق.", 6000); }
      A().gmailCodes = codeBox.checked; await saveSettings(); UI.toast(codeBox.checked ? "نقرا رمز التحقق من رسالة الشركة في Gmail ونكتبه" : "رموز التحقق تكتبها أنت");
    });
    const regBox = h("input", { type: "checkbox", id: "agent-register", checked: a.register || undefined }); regBox.addEventListener("change", async () => { A().register = regBox.checked; await saveSettings(); });
    const radio = (v, t) => { const r = h("input", { type: "radio", name: "agmode", value: v, checked: a.mode === v || undefined }); r.addEventListener("change", async () => { A().mode = v; await saveSettings(); }); return h("label", { class: "row", style: "gap:6px;cursor:pointer" }, r, t); };
    const ask = h("input", { type: "checkbox", checked: a.askMode !== false || undefined }); ask.addEventListener("change", async () => { A().askMode = ask.checked; await saveSettings(); });
    const fxBox = (k, t) => { const c = h("input", { type: "checkbox", checked: fx[k] !== false || undefined }); c.addEventListener("change", async () => { FX()[k] = c.checked; await saveSettings(); if (k === "icon" && c.checked) send({ type: "fx:test" }).catch(() => {}); }); return h("label", { class: "row", style: "gap:6px;cursor:pointer" }, c, t); };
    const [sites, log] = [await HA.store.get("companySites", {}), await HA.store.get("agentLog", [])];
    const url = h("input", { type: "url", dir: "ltr", placeholder: "https://careers.example.com/jobs/123", id: "agentUrl" });
    const stT = { submitted: "قُدّم", ready_to_submit: "جاهز للإرسال", stopped: "أُوقف", stuck: "علق", failed: "فشل", not_found: "ما لقينا الوظيفة", skipped: "تُخطّي" };
    return h("div", {},
      h("p", { class: "hint", style: "margin-top:0" }, "اختياري. وكيل يفتح موقع الشركة في نافذة وسط الشاشة، يقرأ الصفحة ويعبّي بياناتك ويجاوب الأسئلة من سيرتك، ويسألك لو احتاج شي. يشتغل في متصفحك أنت وبمفتاح الذكاء الاصطناعي حقك (Gemini / Claude / ChatGPT) — فكرته مستوحاة من أداة browser-use لكنه مكتوب داخل الإضافة."),
      h("label", { class: "row", for: "agent-en", style: "margin-bottom:8px;cursor:pointer" }, en, h("b", {}, "تفعيل الوكيل الذكي (يطلب صلاحية «كل المواقع»)")),
      HA.autoui.registerRow(regBox, "agent-register"),
      h("label", { class: "card row", for: "agent-gmailCodes", style: "gap:8px;cursor:pointer;margin:8px 0;padding:10px;align-items:flex-start;flex-wrap:nowrap" }, h("span", { style: "flex:none;margin-top:2px" }, codeBox),
        h("span", {}, h("b", {}, "📧 رموز التحقق من Gmail (مقفل افتراضياً)"), h("div", { class: "hint", style: "margin:2px 0 0" }, "لما تنشئ حساب في موقع شركة ويرسل لك رمز أو رابط تفعيل على الإيميل: نقراه من رسالة نفس الشركة اللي وصلت الحين ونكتبه أو نفتحه. ما نحفظ الرمز ولا نكتبه في السجل، وما نلمس رسائل البنوك أو نفاذ/أبشر أو الدفع. رمز الجوال (SMS) والكابتشا وكلمة المرور تبقى عليك.")) ),
      h("ul", { class: "hint", style: "margin:0 0 10px;padding-inline-start:18px" },
        h("li", {}, "ما يكتب كلمات المرور ولا رمز الجوال ولا رقم الهوية/الجواز/الآيبان، وما يحل الكابتشا — يوقف ويقولك وش تسوي. رمز الإيميل بس لو فعّلت «رموز التحقق من Gmail». كلمة المرور يقترحها المتصفح ويحفظها لك."),
        h("li", {}, "ما يخرج من الموقع، وما يجهّز نموذج تسجيل إلا لو اخترت «لا، أنشئ لي حساب» أو فعّلت «جهّز لي التسجيل» (وكلمة المرور والموافقة والرمز منك دائماً)."),
        h("li", {}, "زر «إيقاف» ظاهر دايماً في اللوحة اللي تحت الصفحة، وإغلاق النافذة يوقفه.")),
      h("div", { class: "grid g2" },
        h("div", {}, h("b", {}, "طريقة التقديم الافتراضية"), radio("auto", "تحكّم آلي كامل — يسوي كل شي بدون أسئلة، وأنت بس تسجّل دخولك أو تنشئ حسابك لو طلب الموقع (يجيك إشعار)"), radio("review", "مراجعة قبل التقديم (يوقف قبل زر الإرسال)"), radio("direct", "تقديم فوري"), h("label", { class: "row", style: "gap:6px;cursor:pointer;margin-top:6px" }, ask, "اسألني كل مرة")),
        h("div", {}, h("b", {}, "المؤثرات"), fxBox("icon", "موجة على أيقونة الإضافة (تنبيه)"), fxBox("frame", "إطار موجي حول الصفحة أثناء العمل"), fxBox("highlight", "تظليل العنصر اللي يتعامل معه"), fxBox("ripple", "تموّج عند الضغط"))),
      h("div", { class: "row", style: "margin-top:10px" }, h("div", { style: "flex:1;min-width:240px" }, url),
        h("button", { class: "btn p", onclick: async (e) => { await UI.busy(e.target, async () => { try { await send({ type: "agent:start", url: url.value.trim() }); UI.toast("فتحنا نافذة الوكيل", 4000); } catch (er) { UI.toast(er.message, 7000); } }); } }, "🤖 شغّل الوكيل على رابط")),
      h("p", { class: "hint" }, "أو افتح أي صفحة تقديم، كليك يمين ← «شغّل الوكيل الذكي في هذه الصفحة»."),
      Object.keys(sites).length ? h("div", {}, h("b", {}, "مواقع الشركات اللي حددت حالة حسابك فيها"), h("div", { class: "row", style: "gap:6px;margin:6px 0" }, Object.entries(sites).map(([host, v]) => h("span", { class: "tag " + (v.has ? "good" : "gray") }, `${host} — ${v.has ? "عندي حساب" : "بدون حساب"} `, h("button", { class: "btn sm", "aria-label": "إزالة " + host, style: "padding:0 6px", onclick: async () => { await send({ type: "agent:site", host, has: null }); viewSettings(); } }, "✕"))))) : null,
      log.length ? h("details", { class: "how" }, h("summary", {}, "آخر تشغيلات الوكيل"), h("ul", { class: "hl" }, log.slice(0, 8).map((l) => h("li", {}, h("span", { class: "tm" }, new Date(l.at).toLocaleDateString("ar-SA-u-ca-gregory-nu-latn")), h("span", { class: "tx" }, `${l.host} — ${stT[l.status] || l.status}${l.summary ? ": " + l.summary : ""}`))))) : null);
  }

  /* «المواقع المسجّل فيها»: the company sites the agent prepared or made an account on (agent.js → portals). Never a password: the browser keeps that. */
  async function portalsCard() {
    const ST = { prepared: ["جهّزنا التسجيل — ينتظر كلمة مرورك", "maybe"], verified: ["تم تأكيد الإيميل", "maybe"], registered: ["الحساب جاهز", "good"] };
    const box = h("div", { class: "card", id: "portalsCard" });
    const draw = async () => {
      const L = Object.values(await HA.store.get("portals", {})).sort((a, b) => (b.at || 0) - (a.at || 0));
      box.replaceChildren(h("h2", {}, "المواقع المسجّل فيها"),
        h("p", { class: "hint", style: "margin-top:0" }, "مواقع الشركات اللي أنشأنا لك فيها حساب أو جهّزنا التسجيل (من «تقديم خارجي» في LinkedIn وغيره). كلمات المرور ما نحفظها: يحفظها متصفحك."),
        L.length ? h("ul", { class: "docs", id: "portalList" }, L.map((p) => h("li", {},
          h("div", {}, h("b", {}, p.name || p.host), " ", h("span", { class: `tag ${(ST[p.status] || [])[1] || ""}` }, (ST[p.status] || [p.status])[0]),
            h("div", { class: "hint" }, [h("bdi", {}, p.host), p.email ? h("span", {}, "الإيميل: ", h("bdi", {}, p.email)) : null, p.job ? h("span", {}, "أول وظيفة: ", h("bdi", {}, p.job)) : null, h("bdi", {}, new Date(p.at || p.firstAt).toLocaleDateString("en-GB"))].filter(Boolean).flatMap((x, i) => (i ? [" • ", x] : [x])))),
          h("div", { class: "row", style: "gap:6px" }, p.url ? popLink(p.url, "افتح") : null,
            h("button", { type: "button", class: "btn sm danger", onclick: async () => { await HA.store.patch("portals", (m) => { delete m[p.host]; return m; }, {}); draw(); } }, "شيل من القائمة")))))
          : h("div", { class: "hint" }, "ما فيه مواقع للحين — تنضاف هنا تلقائياً أول ما الوكيل يجهّز لك تسجيل في موقع شركة."));
    };
    await draw(); return box;
  }

  /* saved answers the apply engine uses for application questions */
  const TRACK_YEARS = { intern: 0, fresh: 0, entry: 1, mid: 3, senior: 6, lead: 8 };
    /* what the AI answered from the CV (kept so the next job does not ask again) — review, edit, or turn it into your own answer */
  const aiBox = () => {
      const box = h("div", { id: "aiAnswers", style: "margin-top:12px" });
      const draw = async () => {
        const cur = (await HA.store.get("settings", {})).answers || {}, auto = cur.autoCustom || [], on = cur.aiForms !== false;
        const stuck = await stalledOnQuestions("");
        box.replaceChildren(
          h("h3", {}, "أسئلة التقديم والذكاء الاصطناعي (API)"),
          h("label", { class: "row", style: "gap:8px;align-items:center;cursor:pointer" }, (() => { const c = h("input", { type: "checkbox", id: "aiFormsOn", checked: on || undefined }); c.addEventListener("change", async () => { await HA.store.patch("settings", (st) => { st.answers = { ...(st.answers || {}), aiForms: c.checked }; return st; }, {}); }); return c; })(), h("span", {}, "اخلّ الذكاء الاصطناعي يجاوب أسئلة التقديم اللي ما عندي لها إجابة — من سيرتي ومعلوماتي فقط. اللي ما يلقاه في السيرة يرجّعه لي بدل ما يخمّن، وأسئلة حساسة (سوابق، صحة، ديانة، موافقات…) ما يجاوبها أبداً.")),
          auto.length ? h("div", { class: "hint", style: "margin-top:8px" }, `إجابات كتبها الذكاء الاصطناعي من سيرتك (${auto.length}) — راجعها: تُستخدم تلقائياً في الوظايف الجاية.`) : h("div", { class: "hint" }, "ما كتب إجابات للحين (يحتاج مفتاح API في «الذكاء الاصطناعي»)."),
          ...auto.slice().reverse().slice(0, 30).map((c) => h("div", { class: "row", style: "margin:4px 0;flex-wrap:nowrap" }, h("span", { style: "flex:1;min-width:0;font-size:12.5px" }, c.k, c.ev ? h("div", { class: "hint", style: "margin:0" }, "من السيرة: " + c.ev) : null),
            (() => { const i = h("input", { type: "text", value: c.a, style: "width:150px" }); i.addEventListener("change", async () => { await HA.store.patch("settings", (st) => { const x = (st.answers?.autoCustom || []).find((y) => y.k === c.k); if (x) x.a = i.value.trim(); return st; }, {}); }); return i; })(),
            h("button", { class: "btn sm", type: "button", title: "احذفها", onclick: async () => { await HA.store.patch("settings", (st) => { st.answers = { ...(st.answers || {}), autoCustom: (st.answers?.autoCustom || []).filter((y) => y.k !== c.k) }; return st; }, {}); draw(); } }, "✕"))),
          h("div", { class: "row", style: "margin-top:8px" }, h("button", { class: "btn sm p", id: "retryStalled", type: "button", disabled: !stuck.length || undefined, onclick: async (e) => { await UI.busy(e.target, async () => { try { await send({ type: "apply:start", ids: stuck, dryRun: false }); UI.toast(`أعدنا المحاولة على ${stuck.length} وظيفة كانت موقوفة على أسئلة`, 5000); location.hash = "jobs"; } catch (er) { UI.toast(er.message, 6000); } }); } }, stuck.length ? `أعد محاولة ${stuck.length} وظيفة موقوفة على أسئلة صار لها جواب` : "ما فيه وظايف موقوفة تنتظر هالأجوبة")));
      };
      draw(); return box;
    };
  function answersBlock() {
    const dflt = Math.min(...(S.goals.tracks.length ? S.goals.tracks : ["fresh"]).map((t) => TRACK_YEARS[t] ?? 0));
    const A = { ...HA.ANSWER_DEFAULTS, yearsExp: String(dflt), ...(S.settings.answers || {}) };
    A.custom = [...(A.custom || [])];
    const save = async (k, v) => { A[k] = v; S.settings.answers = { ...A }; await saveSettings(); };
    const inp = (k, ph, dir = "auto") => { const i = h("input", { type: "text", value: A[k] || "", placeholder: ph, dir }); i.addEventListener("change", () => save(k, i.value.trim())); return i; };
    const yn = (k) => { const sel = h("select", {}, h("option", { value: "Yes|نعم", selected: /^yes/i.test(A[k]) || undefined }, "نعم"), h("option", { value: "No|لا", selected: /^no/i.test(A[k]) || undefined }, "لا")); sel.addEventListener("change", () => save(k, sel.value)); return sel; };
    const list = h("div");
    const drawCustom = () => list.replaceChildren(...A.custom.map((c, i) => h("div", { class: "row", style: "margin-bottom:6px" },
      h("input", { type: "text", value: c.k, placeholder: "كلمة من السؤال", style: "flex:1;min-width:140px", onchange: (e) => { A.custom[i].k = e.target.value.trim(); save("custom", A.custom); } }),
      h("input", { type: "text", value: c.a, placeholder: "إجابتك", style: "flex:1;min-width:140px", onchange: (e) => { A.custom[i].a = e.target.value.trim(); save("custom", A.custom); } }),
      h("button", { class: "btn sm", onclick: () => { A.custom.splice(i, 1); save("custom", A.custom); drawCustom(); } }, "✕"))));
    drawCustom();
    if (!S.settings.answers) save("yearsExp", String(dflt));
    return h("div", {}, h("p", { class: "hint", style: "margin-top:0" }, "تُستخدم لتعبئة أسئلة التقديم الشائعة. أجب بصدق — الإضافة ما تخترع إجابات، وأي سؤال ما عندها جواب له توقف عنده وتخبرك."),
      h("div", { class: "grid g2" }, UI.field("سنوات خبرتك الإجمالية", inp("yearsExp", "0", "ltr")), UI.field("الراتب المتوقع شهرياً (ريال)", inp("salary", "مثال: 8000", "ltr"), "اتركه فاضي = نكتب راتب الإعلان لو مذكور، وإلا الراتب المتعارف عليه لمستوى الوظيفة (تقدير تقريبي بالسوق السعودي). كتبت رقم؟ نستخدمه دايماً."),
        UI.field("متى تقدر تباشر؟", inp("notice", "Immediately|فوراً"), "الصيغة «English|عربي»: نختار حسب لغة الموقع."), UI.field("الجنسية", inp("nationality", "Saudi|سعودي")),
        UI.field("مستعد للانتقال لمدينة أخرى؟", yn("relocate")), UI.field("لديك حق العمل في السعودية؟", yn("authorized")), UI.field("تحتاج كفالة/نقل خدمات؟", yn("sponsorship")), UI.field("رابط LinkedIn (اختياري)", inp("linkedin", "https://linkedin.com/in/…", "ltr"))),
      h("h3", {}, "بيانات شخصية تطلبها بعض النماذج"), h("div", { class: "hint" }, "نعبّيها بس في الخانات اللي تطلبها (تاريخ الميلاد، مكان الميلاد، الجنس، الحالة الاجتماعية). لو ما حطيتها ووقف التقديم عند سؤال منها، تلقى تنبيه في «طلباتي». رقم الهوية والجواز والآيبان ما نخزنها ولا نعبّيها أبداً."),
      h("div", { class: "grid g2" }, UI.field("تاريخ الميلاد", (() => { const i = h("input", { type: "date", id: "ansBirthDate", value: A.birthDate || "", dir: "ltr", max: new Date().toISOString().slice(0, 10) }); i.addEventListener("change", () => save("birthDate", i.value)); return i; })()),
        UI.field("مكان الميلاد", inp("birthPlace", "مثال: الرياض|Riyadh")),
        UI.field("الجنس", (() => { const x = h("select", { id: "ansGender" }, [["", "—"], ["Male|ذكر", "ذكر"], ["Female|أنثى", "أنثى"]].map(([v, t]) => h("option", { value: v, selected: (A.gender || "") === v || undefined }, t))); x.addEventListener("change", () => save("gender", x.value)); return x; })()),
        UI.field("الحالة الاجتماعية", (() => { const x = h("select", { id: "ansMarital" }, [["", "—"], ["Single|أعزب", "أعزب"], ["Married|متزوج", "متزوج"], ["Divorced|مطلق", "مطلق"], ["Widowed|أرمل", "أرمل"]].map(([v, t]) => h("option", { value: v, selected: (A.maritalStatus || "") === v || undefined }, t))); x.addEventListener("change", () => save("maritalStatus", x.value)); return x; })())),
      h("h3", {}, "إجابات مخصصة"), h("div", { class: "hint" }, "إذا سؤال تكرر عليك: اكتب كلمة منه والإجابة، ونستخدمها كل مرة."), list,
      h("button", { class: "btn sm", style: "margin-top:6px", onclick: () => { A.custom.push({ k: "", a: "" }); drawCustom(); } }, "＋ إضافة إجابة"),
      aiBox());
  }
  /* pace and safety of applying: gap between messages, hourly and daily limits, and how e-mails go out */
  const PACE_DEFAULTS = { preferEmail: true, dailyCap: 3, hourlyCap: 0, delayMode: "auto", delayMin: 20, delayMax: 55, emailMode: "review" };
  const limitsText = (P0) => { const P = { ...PACE_DEFAULTS, ...P0 }; return `⏱ الفاصل بين كل طلب: ${P.delayMode === "custom" ? `${P.delayMin}–${P.delayMax} ثانية` : "تلقائي (20–55 ثانية للمواقع و10–25 للإيميل)"} • الحد: ${P.hourlyCap ? P.hourlyCap + " بالساعة" : "بدون حد ساعي"} و${Math.min(P.dailyCap, HA.plan.SITE_MAX)} باليوم لكل موقع (الأعلى ${HA.plan.SITE_MAX})`; };
  function applyPrefsBlock() {
    const P = { ...PACE_DEFAULTS, ...(S.settings.apply || {}) };
    const warnBox = h("div"), sum = h("div", { class: "hint" });
    const num = (v, lo, hi, d) => { const n = Math.round(+HA.normDigits(String(v)) || 0); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
    const show = () => {
      const fast = (P.delayMode === "custom" && P.delayMin < 10) || P.hourlyCap > 20 || P.dailyCap > 60;
      warnBox.replaceChildren(...(fast ? [h("div", { class: "warn" }, "⚠ سرعة عالية: بعض المنصات (خصوصاً LinkedIn) تقيّد الحسابات اللي تقدّم بسرعة. المقترح: فاصل 20 ثانية فأكثر، وحد 10 بالساعة، و25 باليوم.")] : []));
      sum.textContent = limitsText(P).replace(/^⏱ /, "الإعداد الحالي: ");
    };
    const save = async (patch) => { Object.assign(P, patch); S.settings.apply = { ...P }; await saveSettings(); show(); };
    const em = h("input", { type: "checkbox", checked: P.preferEmail || undefined, id: "pe" }); em.addEventListener("change", () => save({ preferEmail: em.checked }));
    const li = h("input", { type: "checkbox", checked: P.liSubmit !== false || undefined, id: "liSubmit" }); li.addEventListener("change", () => save({ liSubmit: li.checked }));
    const radio = (name, value, on, label, onChange) => { const r = h("input", { type: "radio", name, value, checked: on || undefined }); r.addEventListener("change", () => r.checked && onChange(value)); return h("label", { class: "radio" }, r, h("span", {}, label)); };
    const dmin = h("input", { type: "number", min: "10", max: "900", value: P.delayMin, style: "max-width:100px", dir: "ltr", id: "delayMin" }), dmax = h("input", { type: "number", min: "10", max: "900", value: P.delayMax, style: "max-width:100px", dir: "ltr", id: "delayMax" });
    const setCustomEnabled = () => { dmin.disabled = dmax.disabled = P.delayMode !== "custom"; };
    const fixDelay = () => { const a = num(dmin.value, 10, 900, 20), b = Math.max(a, num(dmax.value, 10, 900, 55)); dmin.value = a; dmax.value = b; save({ delayMin: a, delayMax: b }); };
    dmin.addEventListener("change", fixDelay); dmax.addEventListener("change", fixDelay);
    const hourly = h("input", { type: "number", min: "0", max: "100", value: P.hourlyCap, style: "max-width:110px", dir: "ltr", id: "hourlyCap" }); hourly.addEventListener("change", () => { const n = num(hourly.value, 0, 100, 0); hourly.value = n; save({ hourlyCap: n }); });
    const daily = h("input", { type: "number", min: "1", max: String(HA.plan.SITE_MAX), value: Math.min(P.dailyCap, HA.plan.SITE_MAX), style: "max-width:110px", dir: "ltr", id: "dailyCap", title: `الحد الأعلى ${HA.plan.SITE_MAX} طلبات لكل موقع باليوم` }); daily.addEventListener("change", () => { const n = num(daily.value, 1, HA.plan.SITE_MAX, HA.plan.SITE_MAX); daily.value = n; save({ dailyCap: n }); });
    const suggest = h("button", { type: "button", class: "btn sm", id: "pacePick", onclick: () => { hourly.value = 10; daily.value = HA.plan.SITE_MAX; save({ hourlyCap: 10, dailyCap: HA.plan.SITE_MAX, delayMode: "auto" }); document.querySelector('input[name="delayMode"][value="auto"]').checked = true; setCustomEnabled(); UI.toast("طبّقنا المقترح"); } }, "استخدم المقترح");
    setCustomEnabled(); show();
    const delayAuto = radio("delayMode", "auto", P.delayMode !== "custom", "كما هو (تلقائي): 20–55 ثانية بين طلبات المواقع، و10–25 ثانية بين الإيميلات", (v) => { save({ delayMode: v }); setCustomEnabled(); });
    const delayCustom = radio("delayMode", "custom", P.delayMode === "custom", "أحدّد الفاصل بنفسي (بالثواني):", (v) => { save({ delayMode: v }); setCustomEnabled(); });
    return h("div", {},
      h("label", { class: "row", for: "pe", style: "cursor:pointer;margin-bottom:10px" }, em, h("span", {}, "إذا الوظيفة فيها إيميل تواصل: قدّم بالإيميل (Gmail) بدل نموذج الموقع")),
      h("label", { class: "row", for: "liSubmit", style: "cursor:pointer;margin-bottom:4px" }, li, h("span", {}, h("b", {}, "LinkedIn: أرسل الطلب عني"), " — نعبّي ونضغط «Submit application» بدل ما نوقف لك عنده")),
      h("p", { class: "hint", style: "margin:0 0 12px" }, "⚠ LinkedIn يمنع الأتمتة في شروطه وقد يقيّد الحسابات اللي تقدّم تلقائياً بكثرة — حدّ ٣ طلبات باليوم يقلّل الخطر. رسائل المسؤولين في LinkedIn تبقى للمراجعة."),
      h("h4", { class: "sub" }, "الإيميلات: كيف تنرسل؟"),
      radio("emailMode", "review", P.emailMode !== "direct", "أراجع الرسالة قبل الإرسال — تظهر لك نافذة منبثقة تعدّل فيها وترسل (أو تحفظها مسودة في Gmail)", (v) => save({ emailMode: v })),
      radio("emailMode", "direct", P.emailMode === "direct", "أرسل مباشرة بدون مراجعة — تنرسل من Gmail لمسؤولي التوظيف حسب القالب", (v) => save({ emailMode: v })),
      h("h4", { class: "sub" }, "الفاصل بين كل رسالة/طلب"), delayAuto, delayCustom,
      h("div", { class: "row", style: "margin:0 28px 6px" }, h("span", { class: "hint" }, "من"), dmin, h("span", { class: "hint" }, "إلى"), dmax, h("span", { class: "hint" }, "ثانية")),
      h("h4", { class: "sub" }, "الحدود"),
      h("div", { class: "grid g2" }, UI.field("الحد في الساعة", hourly, "0 = بدون حد. لو وصلنا الحد ننتظر ونكمل تلقائياً."), UI.field("الحد في اليوم كامل", daily, "نتوقف تلقائياً عند الحد ونكمل بكرة.")),
      h("div", { class: "row", style: "margin:4px 0" }, h("span", { class: "hint" }, "المقترح: 10 بالساعة و25 باليوم مع الفاصل التلقائي."), suggest),
      sum, warnBox);
  }

  /* the e-mail letter: ready English and Arabic versions the person can edit; {variables} are filled when it is sent */
  function mailBlock() {
    const M = () => (S.settings.mail ||= {});
    let lang = "en", last = null;
    const subj = h("input", { type: "text", id: "mailSubj", dir: "auto" }), body = h("textarea", { id: "mailBody", dir: "auto", style: "min-height:380px;line-height:1.75" });
    const langSel = h("select", { id: "mailLang" }, h("option", { value: "en" }, "الرسالة الإنجليزية"), h("option", { value: "ar" }, "الرسالة العربية"));
    const cur = () => ({ ...HA.mail.DEFAULTS[lang], ...(M()[lang] || {}) });
    const fill = () => { const t = cur(); subj.value = t.subject; body.value = t.body; subj.dir = body.dir = lang === "ar" ? "rtl" : "ltr"; };
    const save = async () => {
      const bad = HA.mail.unresolved(`${subj.value}\n${body.value}`).filter((x) => !HA.mail.VARS.some(([k]) => `{${k}}` === x));
      M()[lang] = { subject: subj.value, body: body.value }; await saveSettings();
      UI.toast(bad.length ? "حفظنا، لكن فيه متغيّرات غير معروفة: " + bad.join(" ") : "تم حفظ القالب", bad.length ? 6000 : 3200);
    };
    for (const el of [subj, body]) { el.addEventListener("focus", () => (last = el)); el.addEventListener("change", save); }
    langSel.addEventListener("change", () => { lang = langSel.value; fill(); });
    const insert = (t) => { const el = last || body, a = el.selectionStart ?? el.value.length, b = el.selectionEnd ?? a; el.value = el.value.slice(0, a) + t + el.value.slice(b); el.focus(); el.selectionStart = el.selectionEnd = a + t.length; el.dispatchEvent(new Event("change")); };
    const chips = h("div", { class: "chips" }, HA.mail.VARS.map(([k, l]) => h("button", { type: "button", class: "chip vr", title: `{${k}}`, onclick: () => insert(`{${k}}`) }, `${l} {${k}}`)));
    const preview = () => {
      const job = lang === "ar" ? { title: "مهندس مدني", company: "شركة المثال", source: "linkedin" } : { title: "Civil Engineer", company: "Example Company", source: "linkedin" };
      const r = HA.mail.build(job, { ...(S.profile || {}), email: S.profile?.email || "you@example.com" }, lang, { ...M(), [lang]: { subject: subj.value, body: body.value } });
      const close = UI.modal("معاينة الرسالة", h("div", {}, h("div", { class: "hint" }, "هكذا تظهر برسالة وظيفة تجريبية. التاريخ = تاريخ الإرسال."), h("b", { dir: "auto" }, r.subject), h("pre", { dir: "auto", style: "white-space:pre-wrap;font:inherit;line-height:1.8;margin:10px 0" }, r.body), h("button", { class: "btn", onclick: () => close() }, "إغلاق")));
    };
    const reset = h("button", { type: "button", class: "btn sm", onclick: async () => { delete M()[lang]; await saveSettings(); fill(); UI.toast("رجّعنا القالب الجاهز"); } }, "رجّع القالب الجاهز");
    fill();
    return h("div", {},
      h("p", { class: "hint" }, "هذا القالب يُستخدم لرسائل التقديم (يدوياً أو ضمن الدفعة). الاسم والتاريخ وبيانات الوظيفة تتعبّى تلقائياً. الاسم الأول والأخير من بياناتك، والتاريخ هو يوم الإرسال الفعلي."),
      UI.field("اللغة", langSel), UI.field("عنوان الرسالة", subj), UI.field("نص الرسالة", body),
      h("div", { class: "hint" }, "اضغط متغيّراً لإدراجه مكان المؤشر:"), chips,
      h("div", { class: "row", style: "margin-top:10px" }, h("button", { type: "button", class: "btn", id: "mailPreview", onclick: preview }, "معاينة"), reset));
  }

  /* ---------- review popup: one drafted message per window; closing it hands the screen to the next one ---------- */
  async function closeThisWindow() {
    try { const w = await ext.windows.getCurrent(); if (w?.type === "popup") return void (await ext.windows.remove(w.id)); } catch { /* */ }
    location.hash = "jobs";
  }
  async function viewReview(id) {
    $top.hidden = true; document.getElementById("shell").classList.add("solo"); document.getElementById("side").hidden = true; S.view = "review";
    const wrap = h("div", { style: "max-width:660px;margin:0 auto" }); $main.replaceChildren(wrap);
    let shown = null, closing = false;
    const find = async () => { const q = await HA.store.get("reviewQ", []); return { it: id ? q.find((x) => x.id === id) : q[0], n: q.length }; };
    const bye = (ms = 500) => { closing = true; setTimeout(closeThisWindow, ms); };
    const draw = async () => {
      const [{ it, n }, gm] = [await find(), await send({ type: "gmail:status" }).catch(() => ({ connected: false }))];
      shown = it?.id || null;
      if (!it) { wrap.replaceChildren(h("div", { class: "card empty" }, h("h2", {}, "ما فيه رسائل تنتظر المراجعة ✔"), h("button", { class: "btn p", onclick: closeThisWindow }, "إغلاق"))); if (id) bye(1200); return; }
      const to = h("input", { type: "email", dir: "ltr", value: it.to || "", id: "rvTo" }), subj = h("input", { type: "text", dir: "auto", value: it.subject || "", id: "rvSubj" }), body = h("textarea", { dir: "auto", id: "rvBody", style: "min-height:340px;line-height:1.75" });
      body.value = it.body || "";
      const note = h("div", { class: "hint" });
      const act = (fn, msg) => async (e) => { await UI.busy(e.target, async () => { try { await fn(); wrap.replaceChildren(h("div", { class: "card empty" }, h("h2", {}, msg))); bye(); } catch (er) { note.textContent = er.message; note.className = "hint err"; } }); };
      const cur = () => ({ id: it.id, to: to.value.trim(), subject: subj.value.trim(), body: body.value, draftDate: it.date });
      wrap.replaceChildren(h("div", { class: "card" },
        h("div", { class: "row space" }, h("b", {}, n > 1 ? `رسائل تنتظر مراجعتك: ${n}` : "رسالة تنتظر مراجعتك"), h("span", { class: "tag gray" }, it.by === "ai" ? "كتبها المساعد الذكي" : "من قالبك")),
        h("h3", { style: "margin:8px 0 2px" }, it.title), h("div", { class: "meta muted" }, it.company),
        UI.field("إلى", to), UI.field("الموضوع", subj), UI.field("نص الرسالة", body),
        h("div", { class: "hint" }, `المرفق: ${S.cv?.name || "السيرة الذاتية"} • التاريخ في الرسالة يتحدّث تلقائياً لتاريخ الإرسال الفعلي.`), !gm.connected ? h("p", { class: "err" }, "Gmail غير مربوط — اربطه من الإعدادات.") : null, note,
        h("div", { class: "row space", style: "margin-top:12px" },
          h("div", { class: "row" },
            h("button", { class: "btn p", id: "rvSend", disabled: !gm.connected || undefined, onclick: act(() => send({ type: "mail:send", ...cur() }), "✔ أُرسلت") }, "إرسال الآن"),
            h("button", { class: "btn", id: "rvDraft", disabled: !gm.connected || undefined, title: "تُحفظ في مسودات Gmail وترسلها من هناك (أول مرة يطلب صلاحية المسودات)", onclick: act(() => send({ type: "mail:gmailDraft", ...cur() }), "حُفظت مسودة في Gmail") }, "حفظ مسودة في Gmail")),
          h("div", { class: "row" },
            h("button", { class: "btn", id: "rvLater", title: "تبقى في قائمة الانتظار وتقدر ترجع لها من لوحة التحكم", onclick: closeThisWindow }, "لاحقاً"),
            h("button", { class: "btn", id: "rvSkip", onclick: act(() => send({ type: "review:skip", id: it.id }), "تم التخطّي") }, "تخطَّ")))));
    };
    await draw();
    ext.storage.onChanged.addListener((c, area) => { if (area !== "local" || !c.reviewQ || S.view !== "review" || closing) return; if (shown && !(c.reviewQ.newValue || []).some((x) => x.id === shown)) draw(); });
  }

  function wizStep4(go) {
    return h("div", {},
      h("div", { class: "card" }, h("h2", {}, "المنصات"), platformsBlock()),
      h("details", { class: "card wiz-more" }, h("summary", {}, "ربط Gmail (اختياري): للتقديم بالإيميل وتتبّع الردود"), gmailBlock()),
      h("p", { class: "hint" }, "الإجابات الجاهزة وطريقة التقديم والذكاء الاصطناعي على الإعدادات المناسبة — تغيّرها من الإعدادات ← متقدم."),
      h("div", { class: "row space" }, h("button", { class: "btn", onclick: () => go(3) }, "→ السابق"), h("button", { class: "btn p", id: "wizStart", onclick: async () => {
        if (!S.goals.platforms.length) return UI.toast("اختر منصة واحدة على الأقل.");
        const acc = await HA.store.get("accounts", {}), unlinked = S.goals.platforms.filter((id) => SITE_IDS.includes(id) && acc[id]?.loggedIn !== true);
        const go = async () => { S.onboarded = true; await HA.store.set("onboarded", true); nav("jobs"); setTimeout(() => tour(), 900); };
        if (!unlinked.length) return go();
        let close; const body = h("div", {}, h("p", { style: "margin-top:0" }, `ما ربطت حسابك في: ${unlinked.map((id) => PNAME[id]).join("، ")}. بدون تسجيل دخول ما نقدر نبحث ولا نقدّم في هذي المنصات.`),
          h("p", { class: "hint" }, "الدخول منك أنت (نفاذ/كلمة المرور/الرمز) — نفتح لك الصفحة ونكتشف الربط تلقائياً. تقدر تربطها بعدين من اللوحة اليمنى."),
          h("div", { class: "row" }, h("button", { class: "btn p", id: "wizLinkNow", onclick: () => { close(); document.getElementById("connectPanel")?.scrollIntoView({ block: "center", behavior: "smooth" }); } }, "أربطها الحين"), h("button", { class: "btn", id: "wizLater", onclick: async () => { close(); await go(); } }, "أكمل وأربطها بعدين")));
        close = UI.modal("اربط حساباتك أول", body);
      } }, "ابدأ ←")));
  }

  /* «how it works»: 4 cards pointing at the real controls. Esc / «تخطَّ» closes; shown once after setup, again from Settings. */
  const TOUR = [
    ["#jobsStart", "ابدأ من هنا", "اضغط «ابدأ التقديم» (نعرض لك ملخص وتأكيد قبل البداية)، أو «بحث فقط بدون تقديم». حالة التشغيل تظهر تحته مباشرة."],
    [".acct-card", "حساباتي", "حساباتك وزر «افحص». تسجيل الدخول دائماً منك أنت."],
    ["#sideTools > summary", "أدوات إضافية", "الأتمتة التفصيلية وسجل التقديم — لما تحتاجها."],
    ['#nav [data-view="apps"]', "طلباتي", "كل طلب وحالته وردود الشركات في مكان واحد."],
    ["#bellBtn", "نخبرك لما نحتاجك", "تسجيل دخول، سؤال، أو أي شي يحتاج قرارك — تلقاه هنا."],
  ];
  async function tour(force) {
    if (!force && S.settings.ui?.tourDone) return;
    document.getElementById("haTour")?.remove();
    const steps = TOUR.filter(([sel]) => { const el = document.querySelector(sel); return el && el.offsetParent !== null; });
    if (!steps.length) return;
    let i = 0;
    const spot = h("div", { class: "tour-spot" }), card = h("div", { class: "tour-card", role: "dialog", "aria-modal": "true", "aria-labelledby": "tourT" });
    const root = h("div", { id: "haTour", class: "tour" }, spot, card);
    const end = async () => { root.remove(); document.removeEventListener("keydown", key); S.settings.ui = { ...(S.settings.ui || {}), tourDone: true }; await saveSettings(); };
    const key = (e) => { if (e.key === "Escape") end(); };
    const show = () => {
      const el = document.querySelector(steps[i][0]);
      el.scrollIntoView({ block: "center" });
      place(el);                                           // an instant scroll: the new position is known at once
    };
    const place = (el) => {
      const [, t, d] = steps[i], r = el.getBoundingClientRect(), pad = 6;
      Object.assign(spot.style, { top: r.top - pad + "px", left: r.left - pad + "px", width: r.width + pad * 2 + "px", height: Math.min(r.height, innerHeight - 40) + pad * 2 + "px" });
      const last = i === steps.length - 1;
      card.replaceChildren(h("small", {}, `${i + 1} من ${steps.length}`), h("b", { id: "tourT" }, t), h("p", {}, d),
        h("div", { class: "row space" }, h("button", { type: "button", class: "lnk", onclick: end }, "تخطَّ"),
          h("button", { type: "button", class: "btn p sm", id: "tourNext", onclick: () => (last ? end() : (i++, show())) }, last ? "تمام" : "التالي")));
      /* the card goes under the target, or above it when there is no room — always fully inside the window */
      const ch = card.offsetHeight, below = r.bottom + 14 + ch < innerHeight;
      Object.assign(card.style, { top: Math.max(12, Math.min(below ? r.bottom + 14 : r.top - ch - 14, innerHeight - ch - 12)) + "px", left: Math.max(12, Math.min(r.left + r.width / 2 - card.offsetWidth / 2, innerWidth - card.offsetWidth - 12)) + "px" });
      card.querySelector("#tourNext").focus({ preventScroll: true });
    };
    document.body.append(root); document.addEventListener("keydown", key); show();
  }

  /* ================= dashboard ================= */

  /* ================= recruiters: import a list (Excel / CSV / Google Sheets link) → filter by field → ONE message to the selected ones ================= */
  const INDUSTRY_AR = { "Government Administration": "إدارة حكومية", "Hospital & Health Care": "المستشفيات والرعاية الصحية", "International Trade & Development": "التجارة الدولية والتنمية", Utilities: "المرافق (كهرباء/مياه)", "Management Consulting": "الاستشارات الإدارية", Sports: "الرياضة", "Nonprofit Organization Management": "القطاع غير الربحي", "Oil & Energy": "النفط والطاقة", "Information Technology & Services": "تقنية المعلومات", "Airlines/aviation": "الطيران", "Higher Education": "التعليم العالي", "Environmental Services": "الخدمات البيئية", "Government Relations": "العلاقات الحكومية" };
  const SENIOR_AR = { manager: "مدير", senior: "متقدّم", director: "مدير إدارة", partner: "شريك/ممثل", trainee: "متدرّب", head: "رئيس", entry: "مبتدئ", vp: "نائب رئيس", cxo: "تنفيذي", owner: "مالك" };
  const EST = { sent: ["أُرسل ✓", "good"], draft: ["مسودة", "maybe"], skipped: ["تخطّي", "gray"], failed: ["فشل", "weak"] };
  const LST = { sent: ["أُرسلت ✓", "good"], requested: ["دعوة ✓", "good"], opened: ["فُتح", "maybe"], skipped: ["تخطّي", "gray"], nomessage: ["بدون رسالة", "gray"], notfound: ["الرابط خطأ", "weak"], failed: ["فشل", "weak"] };
  const PR = (r) => { const m = String(r.priority || "").match(/أولى|ثانية|ثالثة|رابعة|خامسة|سادسة|سابعة|ثامنة|تاسعة|عاشرة/); return m ? ["أولى", "ثانية", "ثالثة", "رابعة", "خامسة", "سادسة", "سابعة", "ثامنة", "تاسعة", "عاشرة"].indexOf(m[0]) : 99; };
  const RV = { f: { industry: "all", state: "all", seniority: "all", priority: "all", contact: "all", q: "" }, sel: new PSet("recs"), ch: "email", show: 120, per: true };

  async function readSheetFile(name, buf) {
    if (/\.xls$/i.test(name)) throw new Error("صيغة xls القديمة ما نقرأها — افتح الملف واحفظه كـ xlsx أو csv.");
    if (/\.(csv|tsv|txt)$/i.test(name)) return HA.sheet.parseCsv(new TextDecoder("utf-8").decode(buf));
    const sheets = await HA.sheet.parseXlsx(buf); if (!sheets.length) throw new Error("الملف فاضي.");
    return sheets.sort((a, b) => b.rows.length - a.rows.length)[0].rows;
  }
  async function mergeRecruiters(list) {
    const all = await HA.store.get("recruiters", {}); let added = 0;
    for (const r of list) { if (all[r.id]) all[r.id] = { ...all[r.id], ...r, st: all[r.id].st || {} }; else { all[r.id] = { ...r, st: {}, addedAt: Date.now() }; added++; } }
    await HA.store.set("recruiters", all);
    return { added, total: list.length, email: list.filter((r) => r.email).length, li: list.filter((r) => r.linkedin).length };
  }
  function mappingModal(rows, d, done) {
    const sel = {}, headers = d.headers.length ? d.headers : Array.from({ length: d.width }, (_, i) => "عمود " + (i + 1));
    const body = h("div", {}, h("p", { class: "muted", style: "margin-top:0" }, "ما قدرنا نعرف عمود الإيميل أو رابط LinkedIn تلقائياً. اختر الأعمدة:"),
      h("div", { class: "grid g2" }, HA.sheet.FIELDS.map(([k, l]) => { const s = h("select", {}, h("option", { value: "-1" }, "— ما فيه —"), headers.map((t, i) => h("option", { value: String(i), selected: d.map[k] === i || undefined }, `${i + 1}. ${String(t).slice(0, 40)}`))); sel[k] = s; return UI.field(l, s); })),
      h("div", { class: "row", style: "margin-top:10px" }, h("button", { class: "btn p", onclick: () => { const map = Object.fromEntries(Object.entries(sel).map(([k, s]) => [k, +s.value])); if (map.email < 0 && map.linkedin < 0) return UI.toast("لازم نحدد عمود الإيميل أو رابط LinkedIn."); close(); done(HA.sheet.toRecruiters(rows, d, map)); } }, "استيراد")));
    const close = UI.modal("اختيار الأعمدة", body);
  }
  async function importRows(rows) {
    const d = HA.sheet.detect(rows), fin = async (list) => { if (!list.length) return UI.toast("ما لقينا مسؤولين فيهم إيميل أو رابط LinkedIn.", 6000); const r = await mergeRecruiters(list); UI.toast(`استوردنا ${r.total} مسؤول (${r.email} بإيميل، ${r.li} برابط LinkedIn)${r.added < r.total ? ` — ${r.total - r.added} كانوا موجودين` : ""}`, 6000); viewRecruiters(); };
    if (d.map.email < 0 && d.map.linkedin < 0) return mappingModal(rows, d, fin);
    return fin(HA.sheet.toRecruiters(rows, d));
  }
  async function importGoogle(url) {
    const id = HA.sheet.googleId(url); if (!id) throw new Error("الرابط مو رابط Google Sheets/Drive صحيح.");
    const ok = await ext.permissions.request({ origins: ["https://docs.google.com/*", "https://drive.google.com/*", "https://*.googleusercontent.com/*"] }).catch(() => false);
    if (!ok) throw new Error("بدون صلاحية القراءة من Google ما نقدر نقرأ الرابط — أو نزّل الملف وارفعه من «اختيار ملف».");
    for (const u of [`https://docs.google.com/spreadsheets/d/${id}/export?format=xlsx`, `https://drive.google.com/uc?export=download&id=${id}`, `https://docs.google.com/spreadsheets/d/${id}/export?format=csv`]) {
      try {
        const res = await fetch(u, { credentials: "include" }); if (!res.ok) continue;
        const buf = await res.arrayBuffer(), u8 = new Uint8Array(buf);
        if (u8[0] === 0x50 && u8[1] === 0x4b) return (await HA.sheet.parseXlsx(buf)).sort((a, b) => b.rows.length - a.rows.length)[0].rows;
        const txt = new TextDecoder().decode(u8); if (!/^\s*<(!doctype|html)/i.test(txt) && txt.includes(",")) return HA.sheet.parseCsv(txt);
      } catch { /* next */ }
    }
    throw new Error("ما قدرت أقرأ الرابط (لازم تكون مسجّل دخول Google في هذا المتصفح والملف يفتح لك). نزّل الملف من Drive (ملف ← تنزيل ← Microsoft Excel) وارفعه من «اختيار ملف».");
  }

  async function viewRecruiters() {
    const O = () => (S.settings.outreach = HA.outreach.cfg(S.settings.outreach));
    const wrap = h("div"); $main.replaceChildren(wrap);
    await send({ type: "recruiters:seed" }).catch(() => {});                       // the ready list ships with the extension: make sure it is in
    const all = await HA.store.get("recruiters", {}), list = Object.values(all), ready = list.filter((r) => r.src === "ready").length;
    const fileIn = h("input", { type: "file", accept: ".xlsx,.csv,.tsv,.txt,.xls", hidden: true, id: "recFile" });
    fileIn.addEventListener("change", async () => { const f = fileIn.files[0]; if (!f) return; try { await importRows(await readSheetFile(f.name, await f.arrayBuffer())); } catch (e) { UI.toast(e.message, 7000); } fileIn.value = ""; });
    const link = h("input", { type: "url", dir: "ltr", placeholder: "https://docs.google.com/spreadsheets/d/…", id: "recLink" });
    const head = h("div", { class: "card" },
      h("div", { class: "row space" }, h("h2", { style: "margin:0" }, "المسؤولون (مسؤولو التوظيف)"), h("span", { class: "tag", id: "recCount" }, `${list.length} مسؤول`)),
      h("p", { class: "hint" }, ready ? `القائمة جاهزة داخل الإضافة (${ready} مسؤول من الجهات الحكومية والصحية والطاقة وغيرها) — افرز بالمجال، حدّد، واكتب رسالة وحدة تروح لكل واحد باسمه وشركته. بياناتهم تبقى على جهازك.` : "افرز بالمجال، حدّد، واكتب رسالة وحدة تروح لكل واحد باسمه وشركته. بياناتهم تبقى على جهازك فقط — فقط الرسائل اللي ترسلها أنت."),
      h("div", { class: "row" }, fileIn, h("button", { class: "btn", id: "recAddFile", onclick: () => fileIn.click() }, "➕ أضف مسؤولين من ملف (Excel / CSV)"),
        h("details", { class: "how", style: "flex:1;min-width:260px;margin:0" }, h("summary", {}, "➕ أو من شيت (رابط Google Sheets)"), h("div", { class: "row", style: "margin-top:8px" }, h("div", { style: "flex:1;min-width:220px" }, link),
          h("button", { class: "btn", onclick: async (e) => { await UI.busy(e.target, async () => { try { await importRows(await importGoogle(link.value.trim())); } catch (er) { UI.toast(er.message, 9000); } }); } }, "استيراد من الرابط"))),
        h("button", { class: "btn", id: "recRestore", title: "يرجّع القائمة الجاهزة اللي مع الإضافة (ما يلمس اللي راسلتهم ولا اللي أضفتهم)", onclick: async (e) => { await UI.busy(e.target, async () => { const r = await send({ type: "recruiters:seed", force: true }); UI.toast(r.added ? `رجّعنا ${r.added} مسؤول` : "القائمة الجاهزة كاملة"); viewRecruiters(); }); } }, "↺ استعادة القائمة الجاهزة"),
        list.length ? h("button", { class: "btn danger", onclick: async () => { if (confirm("يحذف كل المسؤولين وحالاتهم من هذا المتصفح (تقدر ترجّع الجاهزة بزر الاستعادة). متأكد؟")) { await HA.store.set("recruiters", {}); RV.sel.clear(); viewRecruiters(); } } }, "حذف القائمة") : null));
    wrap.append(head);
    if (!list.length) return void wrap.append(UI.empty("👥", "ما فيه مسؤولين بعد", "استورد ملفك أو رابط الشيت من فوق، أو رجّع القائمة الجاهزة."));

    /* ----- filters (the field/industry first) ----- */
    const uniq = (k) => { const c = {}; list.forEach((r) => { if (r[k]) c[r[k]] = (c[r[k]] || 0) + 1; }); return Object.entries(c).sort((a, b) => b[1] - a[1]); };
    const lab = { industry: (v) => INDUSTRY_AR[v] || v, seniority: (v) => SENIOR_AR[v] || v, state: (v) => v.replace(/ Province$/, ""), priority: (v) => v };
    const filt = (k, title) => { const opts = uniq(k); if (!opts.length) return null; const s = h("select", { "aria-label": title }, h("option", { value: "all" }, `${title}: الكل`), opts.map(([v, n]) => h("option", { value: v, selected: RV.f[k] === v || undefined }, `${lab[k](v)} (${n})`))); s.addEventListener("change", () => { RV.f[k] = s.value; drawList(); }); return s; };
    const q = h("input", { type: "search", placeholder: "بحث بالاسم أو الشركة أو المسمّى…", value: RV.f.q, "aria-label": "بحث" }); q.addEventListener("input", () => { RV.f.q = q.value; clearTimeout(q._t); q._t = setTimeout(drawList, 200); });
    const contact = h("select", { "aria-label": "حالة المراسلة" }, [["all", "كل الحالات"], ["new", "ما راسلتهم بعد"], ["done", "اللي راسلتهم"]].map(([v, t]) => h("option", { value: v, selected: RV.f.contact === v || undefined }, t))); contact.addEventListener("change", () => { RV.f.contact = contact.value; drawList(); });
    const bar = h("div", { class: "card" }, h("div", { class: "grid g3" }, filt("industry", "المجال"), filt("state", "المنطقة"), filt("seniority", "المستوى"), filt("priority", "الأولوية"), contact, q));
    const $lst = h("div", { class: "card" }), $cmp = h("div", { class: "card" });
    wrap.append(bar, $lst, $cmp);

    const stOf = (r) => (RV.ch === "email" ? r.st?.email : r.st?.li);
    const usable = (r) => (RV.ch === "email" ? !!r.email && r.st?.email !== "sent" : !!r.linkedin && !["sent", "requested"].includes(r.st?.li));
    const visible = () => {
      const f = RV.f, nq = HA.norm(f.q);
      return list.filter((r) => (f.industry === "all" || r.industry === f.industry) && (f.state === "all" || r.state === f.state) && (f.seniority === "all" || r.seniority === f.seniority) && (f.priority === "all" || r.priority === f.priority)
        && (f.contact === "all" || (f.contact === "new" ? !r.st?.email && !r.st?.li : !!(r.st?.email || r.st?.li)))
        && (!nq || HA.norm([r.name, r.company, r.companyAr, r.title].join(" ")).includes(nq))).sort((a, b) => PR(a) - PR(b) || (a.company || "").localeCompare(b.company || "") || (a.name || "").localeCompare(b.name || ""));
    };
    const tagFor = (map, v) => (v && map[v] ? h("span", { class: "tag " + map[v][1] }, map[v][0]) : null);
    function drawList() {
      const vis = visible(), shown = vis.slice(0, RV.show), ok = vis.filter(usable), allSel = ok.length && ok.every((r) => RV.sel.has(r.id));
      const selAll = h("input", { type: "checkbox", checked: allSel || undefined, id: "recAll", "aria-label": "تحديد كل الظاهر" });
      selAll.addEventListener("change", () => { for (const r of ok) selAll.checked ? RV.sel.add(r.id) : RV.sel.delete(r.id); drawList(); drawCount(); });
      $lst.replaceChildren(
        h("div", { class: "row space", style: "margin-bottom:6px" }, h("label", { class: "row", for: "recAll", style: "cursor:pointer;gap:8px" }, selAll, h("b", {}, `تحديد الكل (${ok.length} صالح للمراسلة من ${vis.length} ظاهر)`)), h("span", { class: "muted" }, `المحدد: ${RV.sel.size}`)),
        vis.length ? h("ul", { class: "rec-list", style: "list-style:none;margin:0;padding:0;max-height:520px;overflow:auto" }, shown.map((r) => {
          const c = h("input", { type: "checkbox", checked: RV.sel.has(r.id) || undefined, disabled: !usable(r) || undefined, "aria-label": "تحديد " + (r.name || r.email) });
          c.addEventListener("change", () => { c.checked ? RV.sel.add(r.id) : RV.sel.delete(r.id); drawCount(); selAll.checked = ok.length > 0 && ok.every((x) => RV.sel.has(x.id)); $lst.querySelector("span.muted").textContent = `المحدد: ${RV.sel.size}`; });
          return h("li", { style: "display:flex;gap:10px;align-items:flex-start;padding:8px 4px;border-top:1px solid var(--line)" }, c,
            h("div", { style: "flex:1;min-width:0" }, h("b", {}, r.name || r.email || "—"), r.priority ? h("span", { class: "tag maybe", style: "margin-inline-start:6px" }, r.priority) : null,
              h("div", { class: "muted", style: "font-size:13px" }, [r.title, (RV.ch === "li" || !r.companyAr ? r.company : r.company + " — " + r.companyAr)].filter(Boolean).join(" • ")),
              h("div", { class: "row", style: "gap:6px;margin-top:4px" }, r.industry ? h("span", { class: "tag gray" }, lab.industry(r.industry)) : null, r.state ? h("span", { class: "tag gray" }, lab.state(r.state)) : null,
                r.email ? h("span", { class: "tag gray", dir: "ltr" }, "✉ " + r.email) : h("span", { class: "tag weak" }, "بدون إيميل"), tagFor(EST, r.st?.email), r.linkedin ? h("a", { class: "tag gray", href: r.linkedin, target: "_blank", rel: "noopener", onclick: (e) => { e.preventDefault(); send({ type: "popup:open", url: r.linkedin }).catch(() => {}); } }, "in") : h("span", { class: "tag weak" }, "بدون LinkedIn"), tagFor(LST, r.st?.li))));
        })) : h("p", { class: "muted" }, "ما فيه مسؤولين بهذا الفرز."),
        vis.length > RV.show ? h("button", { class: "btn sm", style: "margin-top:8px", onclick: () => { RV.show += 200; drawList(); } }, `عرض المزيد (${vis.length - RV.show})`) : null);
    }

    /* ----- the ONE message ----- */
    const cur = () => O(); const isLi = () => RV.ch === "li";
    const subj = h("input", { type: "text", dir: "auto", id: "recSubj" }), bodyT = h("textarea", { dir: "auto", id: "recBody", style: "min-height:250px;line-height:1.75" }), liT = h("textarea", { dir: "auto", id: "recLi", style: "min-height:130px;line-height:1.75" });
    const counter = h("div", { class: "hint" });
    let focusEl = bodyT;
    const loadMsg = () => { const c = HA.outreach.current(cur(), "email"), l = HA.outreach.current(cur(), "li"); subj.value = c.subject; bodyT.value = c.body; liT.value = l.text; };
    const saveMsg = async () => { const o = O(); o.msg = { ...o.msg, email: { subject: subj.value, body: bodyT.value }, li: liT.value }; await saveSettings(); counter.textContent = isLi() ? `${liT.value.length} حرف — ملاحظة التواصل تُقصّ عند 200 حرف، والرسالة المباشرة تتحمّل أكثر.` : ""; };
    for (const e of [subj, bodyT, liT]) { e.addEventListener("change", saveMsg); e.addEventListener("input", () => { if (isLi()) counter.textContent = `${liT.value.length} حرف — ملاحظة التواصل تُقصّ عند 200 حرف.`; clearTimeout(saveMsg._t); saveMsg._t = setTimeout(saveMsg, 600); }); e.addEventListener("focus", () => (focusEl = e)); }
    const insertVar = (k) => { const e = isLi() ? liT : focusEl === subj ? subj : bodyT, a = e.selectionStart ?? e.value.length, b = e.selectionEnd ?? a; e.setRangeText(`{${k}}`, a, b, "end"); e.focus(); saveMsg(); };
    const tabBtn = (v, t) => h("button", { class: "btn" + (RV.ch === v ? " p" : ""), type: "button", "aria-pressed": String(RV.ch === v), onclick: () => { RV.ch = v; RV.sel.clear(); drawList(); drawCmp(); } }, t);
    const aiIn = h("input", { type: "text", placeholder: "وش تبي تركّز عليه؟ مثال: خريج جديد، أبي تدريب، أهتم بالمشاريع… (اختياري)", id: "recAiHint" });
    const aiBox = h("div", { hidden: true, class: "row", style: "margin:8px 0" }, h("div", { style: "flex:1;min-width:240px" }, aiIn),
      h("button", { class: "btn p", id: "recAiGo", onclick: async (e) => { await UI.busy(e.target, async () => { e.target.textContent = "نكتب…"; try {
        const lang = isLi() ? "en" : HA.isArabic(bodyT.value) ? "ar" : "en", ind = lab.industry(RV.f.industry === "all" ? [...RV.sel].map((id) => all[id]?.industry).find(Boolean) || "" : RV.f.industry);
        const r = await send({ type: "ai:draftOutreach", channel: RV.ch, lang, instruction: aiIn.value.trim(), industry: ind, position: (() => { const t = (S.goals.titles || [])[0]; return typeof t === "string" ? t : t?.en || t?.ar || ""; })(), current: isLi() ? { text: liT.value } : { subject: subj.value, body: bodyT.value } });
        if (isLi()) liT.value = r.text; else { subj.value = r.subject; bodyT.value = r.body; } await saveMsg(); UI.toast("كتبنا لك مسودة — عدّل عليها كما تبي"); aiBox.hidden = true; } catch (er) { UI.toast(er.message, 7000); } }); } }, "اكتب"));
    const modeRadio = (key, v, t) => { const r = h("input", { type: "radio", name: "recmode-" + RV.ch, checked: cur()[key].mode === v || undefined }); r.addEventListener("change", async () => { O()[key].mode = v; await saveSettings(); }); return h("label", { class: "row", style: "gap:6px;cursor:pointer;margin:2px 0" }, r, t); };
    const num = (grp, k, min, max) => { const i = h("input", { type: "number", min, max, value: cur()[grp][k], style: "width:90px" }); i.addEventListener("change", async () => { O()[grp][k] = Math.max(min, Math.min(max, +i.value || min)); i.value = O()[grp][k]; await saveSettings(); }); return i; };
    const sendBtn = h("button", { class: "btn p", id: "recSend", onclick: () => confirmSend() }, "أرسل");
    const status = h("div", { class: "hint", id: "recStatus", style: "display:grid;gap:3px" });
    function drawCount() { const ids = chosen(); sendBtn.textContent = `${isLi() ? "راسلهم في LinkedIn" : "أرسل الإيميل"} (${ids.length})`; sendBtn.disabled = !ids.length; }
    const chosen = () => [...RV.sel].filter((id) => all[id] && usable(all[id]));
    function drawCmp() {
      loadMsg(); const o = cur(), li = isLi();
      $cmp.replaceChildren(
        h("div", { class: "row space" }, h("h2", { style: "margin:0" }, "الرسالة (وحدة لكل اللي تحددهم)"), h("div", { class: "row" }, tabBtn("email", "✉ إيميل"), tabBtn("li", "LinkedIn"))),
        h("p", { class: "hint" }, "عدّل النص كما تبي (هذا الكوفر ليتر). المتغيرات بين {} تتبدّل لكل مسؤول (اسمه وشركته…). تقدر تطلب مني أكتبه لك."),
        li ? null : UI.field("العنوان", subj), UI.field(li ? "نص الرسالة (إنجليزي)" : "نص الإيميل", li ? liT : bodyT), li ? counter : null,
        li ? h("p", { class: "hint", id: "liEnNote", style: "margin:0" }, "رسائل LinkedIn وملاحظة التواصل تنكتب دايماً بالإنجليزي (الاسم والشركة والمؤهل كلها بالإنجليزي). لو كتبت نص عربي نستبدله بالقالب الإنجليزي.") : null,
        h("div", { class: "row", style: "gap:6px;margin:6px 0" }, HA.outreach.VARS.map(([k, t]) => h("button", { type: "button", class: "chip vr", title: t, onclick: () => insertVar(k) }, `{${k}}`))),
        h("div", { class: "row", style: "margin:6px 0" },
          h("button", { class: "btn", id: "recAi", onclick: () => { const on = aiBox.hidden; UI.fold(aiBox, on); if (on) aiIn.focus(); } }, "✨ اكتب لي الرسالة بالذكاء الاصطناعي"),
          h("button", { class: "btn", onclick: () => { const r = list.find((x) => RV.sel.has(x.id)) || visible()[0]; if (!r) return; const m = HA.outreach.build(RV.ch, r, S.profile, S.goals, S.settings.outreach, li ? { text: liT.value } : { subject: subj.value, body: bodyT.value }); UI.modal("معاينة — " + (r.name || r.email), h("div", {}, li ? null : h("p", {}, h("b", {}, "العنوان: "), m.subject), h("pre", { style: "white-space:pre-wrap;font:inherit;line-height:1.75;margin:0" }, li ? m.text : m.body))); } }, "معاينة"),
          h("button", { class: "btn", onclick: async () => { if (!confirm("يستبدل نص الرسالة بالقالب الجاهز. متأكد؟")) return; const lang = li ? "en" : HA.isArabic(bodyT.value) ? "en" : "ar"; if (li) liT.value = HA.outreach.TPL.en.li; else { subj.value = HA.outreach.TPL[lang].subject; bodyT.value = HA.outreach.TPL[lang].body; } await saveMsg(); } }, li ? "قالب جاهز (إنجليزي)" : "قالب جاهز (عربي ⇄ إنجليزي)")),
        aiBox,
        h("div", { class: "grid g2", style: "margin-top:8px" },
          h("div", {}, h("b", {}, "طريقة الإرسال"), li ? [modeRadio("li", "auto", "تلقائي — نرسلها بنفسنا بفاصل بين كل رسالة"), modeRadio("li", "review", "يدوي — نكتب الرسالة وأنت تضغط «إرسال»")] : [modeRadio("email", "direct", "تلقائي — نرسلها كلها بفاصل بين كل رسالة"), modeRadio("email", "review", "يدوي — كل رسالة تنفتح لك تراجعها وترسلها")]),
          h("div", {}, li ? h("p", { class: "hint", style: "margin:0" }, "في LinkedIn نفتح ملف كل شخص في نافذة وسط الشاشة (وحدة وحدة)، وإذا ما كان بينكم تواصل نرسل دعوة مع ملاحظة قصيرة.") : (() => { const a = h("input", { type: "checkbox", checked: o.email.attachCv || undefined }); a.addEventListener("change", async () => { O().email.attachCv = a.checked; await saveSettings(); }); return h("label", { class: "row", style: "gap:6px;cursor:pointer" }, a, "أرفق سيرتي الذاتية"); })())),
        h("details", { class: "how" }, h("summary", {}, "حدود وفواصل (متقدم)"), h("div", { class: "row", style: "margin-top:8px;gap:14px" },
          h("label", { class: "row", style: "gap:6px" }, "الحد اليومي", num(li ? "li" : "email", "dailyCap", 1, li ? 40 : 100)), h("label", { class: "row", style: "gap:6px" }, "فاصل بين الرسائل (ثانية) من", num(li ? "li" : "email", "delayMin", 5, 900)), h("label", { class: "row", style: "gap:6px" }, "إلى", num(li ? "li" : "email", "delayMax", 5, 1800))),
          h("p", { class: "hint" }, "الفواصل والحد اليومي تحميك من الحظر أو تصنيف رسائلك كسبام. ما ننصح ترفعها كثير.")),
        li ? h("p", { class: "hint err" }, "تنبيه: الأتمتة على LinkedIn تخالف شروط استخدامهم وقد تقيّد حسابك. الوضع اليدوي أأمن.") : null,
        h("div", { class: "row space", style: "margin-top:10px" }, sendBtn, h("button", { class: "btn danger", onclick: async () => { await send({ type: "outreach:stop", channel: RV.ch }).catch(() => {}); UI.toast("أوقفنا المراسلة"); drawStatus(); } }, "إيقاف المراسلة الجارية")),
        status);
      drawCount(); drawStatus();
    }
    async function drawStatus() {
      const { states = {} } = await send({ type: "outreach:state" }).catch(() => ({}));
      const line = (k, name) => { const s = states[k]; return s ? `${s.running ? "⏳ " : ""}${name}: ${s.msg || ""} — تمّت ${s.counts?.ok || 0}، تخطّي/تعذّر ${s.counts?.skip || 0}${s.lastError ? ` (${s.lastError})` : ""}` : ""; };
      status.replaceChildren(...[line("email", "إيميل"), line("li", "LinkedIn")].filter(Boolean).map((t) => h("div", {}, t)));
    }
    function confirmSend() {
      const ids0 = chosen(), o = cur(), li = isLi(), ch = RV.ch, mode = o[li ? "li" : "email"].mode, cap = o[ch].dailyCap;
      let per = RV.per, ackG = false;
      const ids = () => (per ? HA.outreach.limitPerCompany(ids0, all, 1) : ids0);
      const msgNow = () => (li ? { text: liT.value } : { subject: subj.value, body: bodyT.value });
      const warn = () => HA.outreach.guard(ch, ids().map((i) => all[i]), S.profile, S.goals, o, msgNow());
      const ackBox = h("input", { type: "checkbox", id: "ackGen" });
      const go = h("button", { class: "btn p", id: "recGo", onclick: async (e) => { await UI.busy(e.target, async () => { try { const L = ids(); close(); const r = await send({ type: "outreach:start", channel: ch, ids: L, mode: li ? (mode === "auto" ? "auto" : "review") : mode, msg: msgNow(), perCompany: per ? 1 : 0, ackGeneric: ackBox.checked }); RV.sel.clear(); UI.toast(r.mode === "review" && !li ? `جهّزنا ${r.queued} رسالة — تنفتح لك وحدة وحدة للمراجعة` : `بدأنا مع ${r.queued} مسؤول`, 6000); viewRecruiters(); } catch (er) { UI.toast(er.message, 9000); } }); } }, "ابدأ");
      const body = h("div");
      const gate = () => { go.disabled = (!!warn() && !ackBox.checked) || !ids().length; };
      function draw() {
        const L = ids(), w = warn(), shown = L.slice(0, 3).map((i) => { const r = all[i], m = HA.outreach.build(ch, r, S.profile, S.goals, o, msgNow()), t = li ? m.text : m.body, g = String(r.name || "").split(/\s+/)[0]; return { r, line: (t.split("\n").find((x) => g && x.includes(g)) || t.split("\n").find((x) => x.trim()) || "").trim().slice(0, 100) }; });
        body.replaceChildren(
          h("p", { style: "margin-top:0" }, `${li ? "LinkedIn" : "إيميل"} — ${L.length} مسؤول — ${li ? (mode === "auto" ? "تلقائي" : "يدوي (أنت تضغط إرسال)") : mode === "direct" ? "تلقائي" : "يدوي (تراجع كل رسالة)"}`),
          h("div", { class: "hint", style: "margin:0 0 4px" }, "كل واحد يوصله اسمه وشركته هو (أمثلة من اللي حددتهم):"),
          h("ul", { class: "hint", id: "recSamples", style: "margin:0 0 8px;padding-inline-start:18px" }, shown.map((x) => h("li", {}, h("b", {}, x.r.name || x.r.email), " — " + (HA.isArabic(li ? liT.value : bodyT.value) && x.r.companyAr ? x.r.companyAr : x.r.company || "") + " ← «" + x.line + "»"))),
          (() => { const c = h("input", { type: "checkbox", id: "perCo", checked: per || undefined }); c.addEventListener("change", () => { per = c.checked; RV.per = per; draw(); }); return h("label", { class: "row", for: "perCo", style: "gap:6px;cursor:pointer;margin:4px 0" }, c, h("span", {}, `مسؤول واحد فقط لكل جهة${ids0.length !== L.length || per ? ` (${ids0.length} محدد ← ${L.length})` : ""} — ما نرسل لكل موظفي نفس الجهة`)); })(),
          w ? h("div", { class: "warn", style: "margin:6px 0" }, w, h("label", { class: "row", for: "ackGen", style: "gap:6px;cursor:pointer;margin-top:6px" }, ackBox, h("span", {}, "أكّد: أبي نفس النص يروح للكل"))) : null,
          h("ul", { class: "hint", style: "padding-inline-start:18px" }, !li && mode === "direct" ? h("li", {}, `نرسل واحد واحد بفاصل ${o.email.delayMin}–${o.email.delayMax} ثانية، وبحد أقصى ${cap} اليوم (الباقي تكمله بكرة).`) : null, li ? h("li", {}, `حد أقصى ${cap} يومياً وبينهم فاصل — وتقدر توقف في أي لحظة.`) : null, h("li", {}, "اللي راسلتهم قبل ما يتكرر لهم الإرسال.")),
          li && mode === "auto" ? h("p", { class: "hint", style: "margin:6px 0" }, "⚠ LinkedIn يمنع الأتمتة في شروطه وقد يقيّد الحساب — الحد اليومي والفاصل بين الرسائل يقلّلون الخطر. تقدر تحوّلها «يدوي» أي وقت.") : null,
          h("div", { class: "row", style: "margin-top:10px" }, go, h("button", { class: "btn", onclick: () => close() }, "إلغاء")));
        ackBox.onchange = gate; gate();
      }
      const close = UI.modal("تأكيد المراسلة", body); draw();
    }
    drawList(); drawCmp();
  }
  ext.storage.onChanged.addListener((c, area) => { if (area !== "local" || S.view !== "recruiters" || !(c.recruiters || c["outreachState:email"] || c["outreachState:li"])) return; clearTimeout(viewRecruiters._t); viewRecruiters._t = setTimeout(() => { const f = document.activeElement; if (f && /^(INPUT|TEXTAREA|SELECT)$/.test(f.tagName) && document.getElementById("main")?.contains(f)) return; viewRecruiters(); }, 800); });

  const VIEWS = { jobs: viewJobs, apps: viewApps, recruiters: viewRecruiters, profile: viewProfile, cv: viewCv, settings: viewSettings };
  const firstStep = () => (!(S.profile?.firstName && S.profile?.lastName) ? 1 : !S.cv ? 2 : !(S.goals.tracks.length && goalsDone()) ? 3 : 4);
  /* external pages open in the small pop-up frame, one at a time (a middle-click still opens a normal tab) */
  const popLink = (url, label, cls = "btn sm") => h("a", { class: cls, href: url, target: "_blank", rel: "noopener", onclick: (e) => { e.preventDefault(); send({ type: "popup:open", url }).catch(() => window.open(url, "_blank", "noopener")); } }, label);
  /* smart agent (optional): runs the application on the employer's own site, in a popup, with the person's own AI key */
  const agentOn = () => !!S.settings.agent?.enabled;
  const agentBtn = (url, jobId, cls = "btn sm") => (agentOn() && url ? h("button", { class: cls, title: "الوكيل الذكي يفتح الصفحة في نافذة وسط الشاشة ويعبّي ويقدّم حسب اختيارك", onclick: async (e) => { await UI.busy(e.target, async () => { try { await send({ type: "agent:start", url, jobId }); UI.toast("فتحنا نافذة الوكيل — تابعه من اللوحة اللي تحت الصفحة", 5000); } catch (er) { UI.toast(er.message, 7000); } }); } }, "🤖 خلّ الوكيل يقدّم") : null);
  /* ---------- safe refresh: re-read everything from chrome.storage.local and redraw, without wiping what the person is typing ----------
     A field counts as "unsaved" when its value differs from the one it had when it was drawn. After the redraw we put such a value back,
     unless storage changed that very field in the meantime (then the stored value wins). */
  const FIELD_SEL = "input:not([type=file]):not([type=hidden]),textarea,select";
  const fieldVal = (el) => (el.type === "checkbox" || el.type === "radio" ? el.checked : el.value);
  const markInit = (root) => root?.querySelectorAll(FIELD_SEL).forEach((el) => { if (!("_haInit" in el)) el._haInit = fieldVal(el); });
  const initWatch = new MutationObserver(() => { clearTimeout(initWatch._t); initWatch._t = setTimeout(() => { markInit($main); markInit(document.getElementById("side")); }, 30); });
  initWatch.observe(document.body, { childList: true, subtree: true });
  UI.foldWatch(document.body);                                       // long explanations show one line + «؟»
  const fieldKeys = (root, scope) => {
    const seen = {}, out = [];
    root?.querySelectorAll(FIELD_SEL).forEach((el) => {
      const sig = [scope, el.tagName, el.type, el.id || el.name || el.getAttribute("aria-label") || el.getAttribute("placeholder") || el.dataset.k || ""].join("|"); const n = (seen[sig] = (seen[sig] || 0) + 1);
      out.push([sig + "#" + n, el]);
    });
    return out;
  };
  const snapshotFields = () => {
    const snap = new Map();
    for (const [scope, root] of [["main", $main], ["side", document.getElementById("side")]])
      for (const [k, el] of fieldKeys(root, scope)) if ("_haInit" in el && fieldVal(el) !== el._haInit) snap.set(k, { init: el._haInit, value: fieldVal(el) });
    return snap;
  };
  const restoreFields = (snap) => {
    let n = 0;
    for (const [scope, root] of [["main", $main], ["side", document.getElementById("side")]])
      for (const [k, el] of fieldKeys(root, scope)) {
        const s = snap.get(k); if (!s) continue;
        if (fieldVal(el) !== s.init) continue;                          // storage changed this field: keep the stored value
        if (el.type === "checkbox" || el.type === "radio") el.checked = s.value; else el.value = s.value;
        el._haInit = s.init; n++;
      }
    return n;
  };
  S.refreshing = false;
  async function refreshData() {
    if (S.refreshing) return; S.refreshing = true;
    try {
      document.activeElement?.blur?.(); await HA.sleep(80);              // a field being edited saves itself first (change event)
      const snap = snapshotFields(), y = g.scrollY;
      await load();                                                      // profile, CV, goals, settings, logos ← chrome.storage.local
      await route();                                                     // redraw the current page and the side panel
      await HA.sleep(60); restoreFields(snap); g.scrollTo(0, y);
      UI.toast("تم تحديث البيانات بنجاح مع الحفاظ على جميع معلوماتك");
    } finally { S.refreshing = false; }
  }
  /* nothing typed is lost when the tab closes: a field still being edited is committed (its own save runs) */
  const flushEdit = () => { try { document.activeElement?.blur?.(); } catch { /* ignore */ } };
  g.addEventListener("pagehide", flushEdit); document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flushEdit(); });
  const nav = (hash) => { if (location.hash === "#" + hash) route(); else location.hash = hash; };
  /* once: LinkedIn applications and recruiter messages became automatic — say so, and where to switch them off */
  /* «السيرة اللي ترسل»: the same CV file as it is, or a copy tailored for each job (that one needs the AI agent). One setting: settings.auto.tailorCv */
  function cvChoice(name, tailor, set, aiOk = true) {
    const opt = (v, title, hint) => {
      const r = h("input", { type: "radio", name, value: v ? "tailor" : "same", checked: v === !!tailor || undefined, disabled: (v && !aiOk) || undefined });
      r.addEventListener("change", () => { if (r.checked) set(v); });
      return h("label", { class: "row", style: "gap:8px;cursor:pointer;margin:4px 0;align-items:flex-start;flex-wrap:nowrap" }, h("span", { style: "flex:none;margin-top:2px" }, r), h("span", {}, h("b", {}, title), h("div", { class: "hint", style: "margin:2px 0 0" }, hint)));
    };
    return h("div", { role: "radiogroup", "aria-label": "السيرة اللي ترسل" },
      opt(false, "📄 نفس سيرتي — بدون أي تعديل", "نرسل ملفك الأصلي كما هو في كل طلب."),
      opt(true, "✂ كيّف سيرتي لكل وظيفة", aiOk ? "نسخة لكل وظيفة نرتّب فيها ملخّصك ومهاراتك من محتوى سيرتك فقط — ما نضيف خبرة ولا شهادة ولا مهارة ما عندك. ملفك الأصلي ما يتغيّر." : "يحتاج وكيل الذكاء الاصطناعي (مفتاح Claude) من الإعدادات."));
  }
  function liAutoNotice() {
    if (S.settings.notices?.liAuto || document.querySelector("#modal-root > *")) return;
    S.settings.notices = { ...(S.settings.notices || {}), liAuto: true }; saveSettings();
    const close = UI.modal("الإرسال صار تلقائي", h("div", { id: "liAutoNote" },
      h("p", {}, "طلبات LinkedIn تُرسل بنفسها، ورسائل المسؤولين (LinkedIn والإيميل) تُرسل تلقائياً مع فاصل بين كل رسالة."),
      h("div", { class: "hint", style: "background:var(--maybe-bg);color:var(--maybe);padding:10px 12px;border-radius:12px;margin:8px 0" }, "تنبيه: LinkedIn يمنع الأتمتة في شروطه وقد يقيّد الحساب."),
      h("p", { class: "hint" }, "تبغاها يدوي؟ الإعدادات ← المواقع والتقديم: شيل ✓ «LinkedIn: أرسل الطلب عني». وفي صفحة المسؤولين اختر «يدوي»."),
      h("div", { class: "row", style: "gap:8px;margin-top:10px" },
        h("button", { class: "btn p", type: "button", onclick: () => close() }, "تمام"),
        h("button", { class: "btn", type: "button", onclick: () => { close(); nav("settings"); } }, "افتح الإعدادات"))));
  }
  function route() {
    let [name, arg] = location.hash.replace(/^#/, "").split("/");
    if (name === "review") return viewReview(arg);
    if (name === "start") { history.replaceState(null, "", "#jobs"); name = "jobs"; setTimeout(() => startHub("all"), 500); }       // the toolbar popup's «▶ ابدأ» opens the same start box
    if (name === "dev") { history.replaceState(null, "", "#settings/adv"); name = "settings"; g.open(ext.runtime.getURL("debug/index.html"), "_blank"); }   // Live Debug is its own page now
    if (name === "detailed") { history.replaceState(null, "", "#jobs"); name = "jobs"; setTimeout(() => detailedFlow(), 400); }       // the toolbar popup's «الأتمتة التفصيلية»
    if (name === "welcome" || !S.onboarded) return wizard(name === "welcome" && S.step ? S.step : firstStep());
    $top.hidden = false; document.getElementById("shell").classList.remove("solo"); document.getElementById("side").hidden = false; S.refreshJobs = null; drawSide(); autoCheck(); if (!S.settings.notices?.liAuto) setTimeout(liAutoNotice, 600);
    S.view = VIEWS[name] ? name : "jobs";
    document.body.classList.add("nav-enter"); clearTimeout(route._t); route._t = setTimeout(() => document.body.classList.remove("nav-enter"), 700);   // the page-entrance motion plays when a page opens, never on a redraw
    /* the long control panel belongs to the dashboard only — settings, CV, applications… open as plain wide pages */
    { const onDash = S.view === "jobs"; document.getElementById("side").hidden = !onDash; document.getElementById("shell").classList.toggle("solo", !onDash); }
    const activeView = { cv: "profile", recruiters: "apps", dev: "settings" }[S.view] || S.view;
    $top.querySelectorAll("#nav button").forEach((b) => b.setAttribute("aria-current", b.dataset.view === activeView ? "page" : "false")); drawNavBadge();
    { const cur = $top.querySelector("#nav button[aria-current=page]"), nav = cur?.parentElement; if (cur && nav.scrollWidth > nav.clientWidth) nav.scrollTo({ left: cur.offsetLeft - (nav.clientWidth - cur.offsetWidth) / 2 }); }          // phone: the menu is one scrolling row — keep the open page in view
    const shown = S.view === "profile" ? viewProfile(arg) : VIEWS[S.view]();
    if (name === "compose" && arg) openCompose(arg);
    return shown;
  }
  document.getElementById("nav").addEventListener("click", (e) => { const v = e.target.closest("button")?.dataset.view; if (v) location.hash = v; });
  g.addEventListener("hashchange", route);


  /* ================= accounts panel (right side): LinkedIn / Jadarat / Bayt / Gmail =================
     Each row: is the account connected (signed in), and is applying on that platform switched on.
     Signing in is always done by the person — we only open the login page and notice when they're in. */
  const MARKS = { linkedin: "L", jadarat: "ج", bayt: "B", gulftalent: "G", naukrigulf: "N", indeed: "i", awamir: "أ", ejob3: "ك", gmail: "✉" };
  /* each site's own logo: read once from the site itself (we already have access to it) and kept on this device; a letter shows until then */
  /* Jadarat is run by the Human Resources Development Fund (هدف): when the platform's own icon can't be read, we use the Fund's. Gmail's comes from the browser's own icon cache. */
  const LOGO_SITES = { linkedin: "https://www.linkedin.com/", bayt: "https://www.bayt.com/", jadarat: "https://jadarat.sa/", hadaf: "https://www.hrdf.org.sa/", gulftalent: "https://www.gulftalent.com/", naukrigulf: "https://www.naukrigulf.com/", indeed: "https://www.indeed.com/", awamir: "https://www.awamirtawzif.com/", ejob3: "https://www.ejob3.com/", gmail: "https://mail.google.com/" };
  const LOGO_FALLBACK = { jadarat: ["hadaf"] };
  const LOGO_V = 4;
  /* Gmail is not a job site we browse, so the browser may never have seen its icon: take it from Google's own servers first (official Gmail icon), then the browser's copy */
  const LOGO_DIRECT = { gmail: ["https://ssl.gstatic.com/ui/v1/icons/mail/rfr/gmail.ico", "https://www.gstatic.com/images/branding/product/2x/gmail_2020q4_48dp.png", "https://mail.google.com/favicon.ico"] };
  const lgNodes = new Set();
  const logoOf = (id) => S.logos?.[id]?.d || S.logos?.[(LOGO_FALLBACK[id] || [])[0]]?.d || "";
  const paintLogo = (el, id) => { const d = logoOf(id); el.replaceChildren(d ? h("img", { src: d, alt: "", draggable: "false" }) : (MARKS[id] || "•")); el.classList.toggle("has", !!d); };
  const logoEl = (id, cls = "") => { const el = h("span", { class: "lgw " + cls, "aria-hidden": "true" }); paintLogo(el, id); lgNodes.add([el, id]); return el; };
  const repaintLogos = () => { for (const n of [...lgNodes]) { if (!n[0].isConnected) lgNodes.delete(n); else paintLogo(n[0], n[1]); } };
  /* image bytes → data URL; the type is read from the bytes, because some sites send icons with a wrong or empty content-type */
  const sniffMime = (u) => {
    const a = u.subarray(0, 12), at = (s) => [...s].every((c, i) => a[i] === c.charCodeAt(0));
    if (a[0] === 0x89 && at("\x89PNG")) return "image/png";
    if (a[0] === 0xff && a[1] === 0xd8) return "image/jpeg";
    if (at("GIF8")) return "image/gif";
    if (at("RIFF") && String.fromCharCode(...a.subarray(8, 12)) === "WEBP") return "image/webp";
    if (a[0] === 0 && a[1] === 0 && a[2] === 1 && a[3] === 0) return "image/x-icon";
    if (/^\s*(<\?xml|<svg)/i.test(new TextDecoder().decode(u.subarray(0, 200)))) return "image/svg+xml";
    return "";
  };
  const toData = async (url, ms = 9000) => {
    const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
    try {
      const r = await fetch(url, { credentials: "omit", signal: c.signal }); if (!r.ok) throw new Error("x");
      const u = new Uint8Array(await r.arrayBuffer()); if (!u.length || u.length > 400000) throw new Error("x");
      const mime = sniffMime(u); if (!mime) throw new Error("x");
      return `data:${mime};base64,${HA.toB64(u)}`;
    } finally { clearTimeout(t); }
  };
  const favUrl = (page) => ext.runtime.getURL("/_favicon/") + "?pageUrl=" + encodeURIComponent(page) + "&size=64";
  async function fetchLogo(id, globe) {
    const base = LOGO_SITES[id], cands = [];
    for (const u of LOGO_DIRECT[id] || []) { try { const d = await toData(u); if (d !== globe) return d; } catch { /* next source */ } }
    if (!LOGO_DIRECT[id]) {
      try {
        const c = new AbortController(), t = setTimeout(() => c.abort(), 9000);
        const r = await fetch(base, { credentials: "omit", signal: c.signal }).finally(() => clearTimeout(t)), doc = new DOMParser().parseFromString(await r.text(), "text/html");
        for (const l of doc.querySelectorAll('link[rel~="icon"], link[rel="apple-touch-icon"], link[rel="apple-touch-icon-precomposed"]')) {
          const href = l.getAttribute("href"); if (!href) continue;
          const size = parseInt(String(l.getAttribute("sizes") || "").split("x")[0], 10) || 0, ty = String(l.getAttribute("type") || href).toLowerCase();
          cands.push({ u: new URL(href, r.url || base).href, sc: (/apple/.test(l.getAttribute("rel")) ? 3 : 0) + (/svg|png/.test(ty) ? 2 : 0) + (size >= 48 && size <= 256 ? 2 : size ? 1 : 0) });
        }
      } catch { /* fall back to the standard paths */ }
      cands.sort((a, b) => b.sc - a.sc);
      for (const path of ["/favicon.ico", "/apple-touch-icon.png"]) cands.push({ u: new URL(path, base).href });
      for (const c of cands.slice(0, 5)) { try { const d = await toData(c.u); if (d !== globe) return d; } catch { /* next one */ } }
    }
    /* the browser's own copy of the site's icon (Chromium): works once the person has been on that site */
    try { const d = await toData(favUrl(base), 4000); if (d && d !== globe) return d; } catch { /* not available (Firefox) or never visited */ }
    return null;
  }
  async function ensureLogos() {
    const DAY = 864e5, cur = (await HA.store.get("logos", {})) || {};
    let globe = null; try { globe = await toData(favUrl("https://ha-no-such-site.invalid/"), 3000); } catch { /* */ }
    for (const id of Object.keys(LOGO_SITES)) {
      const c = cur[id];
      if (c && c.v === LOGO_V && Date.now() - c.at < (c.d ? 30 : 1) * DAY) continue;
      const d = await fetchLogo(id, globe).catch(() => null);
      cur[id] = d ? { d, at: Date.now(), v: LOGO_V } : { at: Date.now(), v: LOGO_V };      // a miss is tried again tomorrow (or on the next version)
      await HA.store.set("logos", cur); S.logos = cur; repaintLogos();
    }
  }

  const TIPS = { jadarat: "الدخول عبر نفاذ: افتح الموقع واضغط «تسجيل دخول» أعلى الصفحة.", gulftalent: "افتح الموقع واضغط «Login» أعلى الصفحة.", indeed: "قد يطلب Indeed اختبار تحقق بشري — تكمله أنت." };
  const ORDER = ["linkedin", "jadarat", "bayt", "gulftalent", "naukrigulf", "indeed", "awamir", "ejob3"];
  const ACCT = [...ORDER.map((id) => { const p = HA.PLATFORMS.find((x) => x.id === id); return { id, ar: p.ar, kind: p.kind, mark: MARKS[id], tip: TIPS[id] }; }), { id: "gmail", ar: "Gmail", kind: "gmail", mark: "G" }];
  const SITE_IDS = ACCT.filter((a) => a.kind === "site").map((a) => a.id);
  /* sites default to "the ones you chose"; Gmail defaults to "connected" (never on for an account that was never linked) */
  const enabled = () => { const ex = (S.settings.apply || {}).enabled || {}; return { ...Object.fromEntries(ACCT.map((a) => [a.id, a.id !== "gmail" && (S.goals?.platforms || []).includes(a.id)])), gmail: !!S.gm?.connected, ...ex }; };
  const applyOff = (j) => enabled()[j.source] === false && !(j.emails?.length && S.gm?.connected && enabled().gmail && (S.settings.apply?.preferEmail ?? true));
  const setEnabled = async (id, on) => {
    if (id === "gmail" && on && !S.gm?.connected) return UI.toast("اربط Gmail أولاً (من «إعداد الربط» أو «ربط Gmail»)، وبعدها يتفعّل التقديم بالإيميل.", 5000);
    S.settings.apply = { preferEmail: true, dailyCap: 3, ...(S.settings.apply || {}), enabled: { ...((S.settings.apply || {}).enabled || {}), [id]: on } }; await saveSettings(); drawSide(); S.refreshJobs?.();
  };
  const checking = {};
  /* `open` = the person pressed a button: allowed to look in a background tab, and always says what it found (never a silent click) */
  async function checkPlatforms(list, open = false) {
    for (const pl of list) {
      if (checking[pl]) continue;
      checking[pl] = true; drawSide(); refreshPanels();
      try {
        const r = await Promise.race([send({ type: "accounts:check", platform: pl, open }), HA.sleep(70000).then(() => { throw new Error(`فحص ${PNAME[pl]} طوّل — جرّب «سجّل دخول» وكمّل الدخول بنفسك`); })]);
        const ac = r?.accounts?.[pl] || {};
        if (open) UI.toast(ac.loggedIn === true ? `✔ ${PNAME[pl]}: حسابك مربوط` : ac.loggedIn === false ? `${PNAME[pl]}: غير مسجّل دخول — اضغط «سجّل دخول»` : `${PNAME[pl]}: ${ac.why || "ما قدرنا نتأكد"}`, 6000);
      } catch (e) { UI.toast(e.message, 6000); }
      checking[pl] = false; drawSide(); refreshPanels();
    }
  }
  const STALE = 60 * 60e3;
  async function autoCheck() {
    if (autoCheck.ran) return; autoCheck.ran = true;
    S.gm = await send({ type: "gmail:status" }).catch(() => ({ connected: false }));
    const acc = await HA.store.get("accounts", {}), en = enabled();
    const stale = SITE_IDS.filter((p) => p !== "indeed" && en[p] && S.goals.platforms.includes(p) && !(acc[p]?.at > Date.now() - STALE));
    if (stale.length && document.visibilityState === "visible") checkPlatforms(stale);
  }

  /* ---------- my dashboard (top of the right panel): who, streak, today / total, start-stop, history ---------- */
  const APPLIED_ST = ["applied", "replied", "interview", "offer"];
  const dayKey = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  const daysAr = (n) => (n === 1 ? "يوم" : n === 2 ? "يومين" : n >= 3 && n <= 10 ? `${n} أيام` : `${n} يوم`);
  const dayDiff = (a, b) => Math.round((Date.parse(b + "T12:00:00") - Date.parse(a + "T12:00:00")) / 864e5);
  const siteLabel = (a) => (a.via === "email" || a.site === "gmail" ? "Gmail" : a.via === "manual" ? "يدوي" : PNAME[a.site || a.source] || a.source || "—");
  function applyStats(apps) {
    const rows = Object.entries(apps || {}).map(([id, a]) => ({ id, ...a, appliedAt: HA.plan.appliedTime(a) })).filter((a) => APPLIED_ST.includes(a.status) && a.appliedAt).sort((x, y) => y.appliedAt - x.appliedAt);
    const byDay = {}, bySite = {};
    for (const a of rows) { (byDay[dayKey(a.appliedAt)] ||= []).push(a); const l = siteLabel(a); bySite[l] = (bySite[l] || 0) + 1; }
    const today = dayKey(Date.now()), cur = new Date(); cur.setHours(12, 0, 0, 0);
    if (!byDay[today]) cur.setDate(cur.getDate() - 1);                       // the streak survives until the day is over
    let streak = 0; while (byDay[dayKey(cur)]) { streak++; cur.setDate(cur.getDate() - 1); }
    let best = 0, run = 0, prev = null;
    for (const k of Object.keys(byDay).sort()) { run = prev && dayDiff(prev, k) === 1 ? run + 1 : 1; best = Math.max(best, run); prev = k; }
    const week = Array.from({ length: 7 }, (_, i) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - (6 - i)); const k = dayKey(d); return { k, n: byDay[k]?.length || 0, wd: d.toLocaleDateString("ar-SA-u-ca-gregory", { weekday: "short" }), dn: d.getDate(), isToday: i === 6 }; });
    return { rows, byDay, bySite, total: Object.values(apps || {}).filter((a) => APPLIED_ST.includes(a?.status)).length, today: byDay[today]?.length || 0, streak, best, week, hitToday: !!byDay[today] };
  }
  async function historyModal() {
    const st = applyStats(await HA.store.get("apps", {})), days = Object.keys(st.byDay).sort().reverse();
    const body = h("div", {}, h("p", { class: "muted", style: "margin-top:0" }, `${st.total} طلب في ${daysAr(days.length)} • أطول سلسلة: ${daysAr(st.best)}`),
      days.length ? days.map((k) => { const list = st.byDay[k], sites = {}; list.forEach((a) => { const l = siteLabel(a); sites[l] = (sites[l] || 0) + 1; });
        return h("div", { class: "hday" }, h("div", { class: "row space" }, h("b", {}, new Date(k + "T12:00:00").toLocaleDateString("ar-SA-u-ca-gregory-nu-latn", { weekday: "long", day: "numeric", month: "long" })), h("span", { class: "tag" }, `${list.length} طلب`)),
          h("div", { class: "row", style: "gap:6px;margin:4px 0" }, Object.entries(sites).map(([l, n]) => h("span", { class: "tag gray" }, `${l} ${n}`))),
          h("ul", { class: "hl" }, list.map((a) => h("li", {}, h("span", { class: "tm" }, new Date(a.appliedAt).toLocaleTimeString("ar-SA-u-ca-gregory-nu-latn", { hour: "2-digit", minute: "2-digit" })), h("span", { class: "tx" }, a.url ? h("a", { href: a.url, target: "_blank", rel: "noopener" }, a.title || a.url) : (a.title || "—"), h("span", { class: "muted" }, ` — ${[a.company, siteLabel(a)].filter(Boolean).join(" • ")}`))))));
      }) : h("p", { class: "muted" }, "ما فيه طلبات مسجّلة بعد."));
    UI.modal("سجل التقديم", body);
  }
  async function startApplyFromPanel() {
    const [jobs, apps, pf] = [await HA.store.get("jobs", {}), await HA.store.get("apps", {}), S.settings.apply || {}];
    const cand = Object.values(jobs).filter((j) => fits(j) && j.score >= 7 && !APPLIED_ST.includes(apps[j.id]?.status) && !applyOff(j)).sort((a, b) => b.score - a.score), left = cand.length;
    const ids = HA.plan.limitBySite(cand, apps, pf).map((j) => j.id);
    if (!ids.length) return UI.toast(left ? "وصلت الحد اليومي لمواقع هالوظائف (غيّره من «الحد اليومي لكل موقع» في لوحة التحكم)." : "ما فيه وظائف مطابقة (ملاءمة 7+) جاهزة للتقديم — شغّل البحث أو اختر وظائف من القائمة.", 5000);
    confirmApply(ids);
  }
  /* what is running right now, one short line per lane (they all work at the same time) */
  const runLines = (ap, oe, ol) => {
    const lines = [];
    /* the job applications have their own card on the dashboard (board D) — only the recruiter messaging lines are shown here */
    if (oe?.running) lines.push(`✉ إيميل للمسؤولين: ${oe.msg || ""} (تمّت ${oe.counts?.ok || 0})`);
    if (ol?.running) lines.push(`LinkedIn للمسؤولين: ${ol.msg || ""} (تمّت ${ol.counts?.ok || 0})`);
    return h("div", { class: "hint", id: "runLines", style: "margin:8px 0 0;display:grid;gap:3px" }, lines.slice(0, 7).map((l) => h("div", {}, l)));
  };
  /* ---------- the daily limit PER SITE (with each site's logo) — editable right here; a site with no number of its own uses the general default from the settings ---------- */
  const CAP_SITES = ["linkedin", "jadarat", "bayt", "gulftalent", "naukrigulf", "indeed", "awamir", "ejob3", "gmail"];
  function siteCapsBlock(st, apps) {
    const en = enabled(), ap = { ...PACE_DEFAULTS, ...(S.settings.apply || {}) };
    const ids = CAP_SITES.filter((id) => en[id] !== false && (id !== "gmail" || en.gmail)), show = ids.length ? ids : ["linkedin"];
    const nm = (id) => (id === "gmail" ? "Gmail" : PNAME[id] || id);
    const rows = show.map((id) => {
      const used = HA.plan.usedToday(apps, id), capv = HA.plan.capOf(ap, id), own = ap.siteCaps && ap.siteCaps[id] != null && ap.siteCaps[id] !== "";
      const MAX = HA.plan.SITE_MAX, full = (n) => n > 0 && used >= n, cntTx = (n) => (full(n) ? `✔ وصل حدّه اليوم (${used} من ${n}) — يكمل بكرة` : `اليوم ${used} من ${n}`);
      const cnt = h("div", { class: "cnt", id: `capCnt-${id}`, role: "status" }, cntTx(capv));
      const bar = h("i", { style: `width:${capv ? Math.min(100, Math.round((used / capv) * 100)) : 100}%` });
      const inp = h("input", { type: "number", min: "0", max: String(MAX), value: String(capv), id: `capIn-${id}`, dir: "ltr", "aria-label": `الحد اليومي لـ ${nm(id)}`, title: own ? "حد خاص بهالموقع" : "الحد العام (غيّره لو تبي حد خاص)" });
      const set = async (v) => {
        const n = Math.max(0, Math.min(MAX, Math.round(Number(v)) || 0)); inp.value = String(n);
        S.settings.apply = { ...PACE_DEFAULTS, ...(S.settings.apply || {}), siteCaps: { ...((S.settings.apply || {}).siteCaps || {}), [id]: n } }; await saveSettings();
        cnt.textContent = cntTx(n); bar.style.width = (n ? Math.min(100, Math.round((used / n) * 100)) : 100) + "%"; row.classList.toggle("full", n > 0 && used >= n);
        UI.toast(Number(v) > MAX ? `الحد الأعلى ${MAX} طلبات لكل موقع باليوم — ${nm(id)} صار ${n}` : `حدّ ${nm(id)} اليومي صار ${n}`, 3500);
      };
      inp.addEventListener("change", () => set(inp.value));
      const stp = (t, d, label) => h("button", { class: "stp", type: "button", id: `capStep${d > 0 ? "Up" : "Dn"}-${id}`, title: label, "aria-label": label, onclick: () => set(Number(inp.value || 0) + d) }, t);
      const row = h("div", { class: "capr" + (capv > 0 && used >= capv ? " full" : ""), "data-site": id }, h("div", { class: "mark m-" + id, "aria-hidden": "true" }, logoEl(id)), h("div", { class: "cn" }, h("b", {}, nm(id)), cnt, h("div", { class: "bar" }, bar)),
        h("div", { class: "stepper" }, stp("−", -1, `نقّص الحد 1`), inp, stp("+", 1, `زِد الحد 1`)));
      return row;
    });
    return h("div", { class: "caps", id: "siteCaps" }, h("div", { class: "caps-h" }, h("b", {}, "🎚 حد التقديم اليومي لكل موقع"), h("div", { class: "hint", style: "margin:2px 0 0" }, `بحد أقصى ${HA.plan.SITE_MAX} طلبات لكل موقع باليوم. تقدر تنزّله من هنا (يتطبّق فورًا).`)), ...rows);
  }
  const weekMsg = (st, apps) => {
    const room = HA.plan.roomTotal(apps, { ...PACE_DEFAULTS, ...(S.settings.apply || {}) }, Object.keys(enabled()).filter((k) => enabled()[k] !== false && CAP_SITES.includes(k)));
    const w7 = st.week.reduce((n, w) => n + w.n, 0);
    if (st.today) return `🔥 اليوم ${st.today} طلب${room ? ` — باقي لك ${room} تقدر تكملها` : " — وصلت حدودك لليوم، ممتاز"} • آخر 7 أيام: ${w7}`;
    return st.streak ? `قدّم اليوم عشان تحافظ على سلسلتك (${daysAr(st.streak)})` : `ابدأ اليوم — أول طلب يبدأ سلسلتك • آخر 7 أيام: ${w7}`;
  };

  /* ---------- TWO start buttons (full / detailed) and each ends in THIS confirmation box: «تمام — ابدأ» / «إلغاء». Nothing starts before «تمام». ---------- */
  const detailedFlow = () => { const L = S.settings.auto?.lastCustom; startAllModal({ pickOnly: true, ...(L ? { restore: L } : {}) }); };       // pick the details → back to the confirmation box
  function startHub(kind = "all") {
    const custom = kind === "custom", L = S.settings.auto?.lastCustom;
    const ap = { ...PACE_DEFAULTS, ...(S.settings.apply || {}) }, en = enabled();
    const lims = CAP_SITES.filter((id) => en[id] !== false && (id !== "gmail" || en.gmail)).map((id) => `${id === "gmail" ? "Gmail" : PNAME[id] || id} ${HA.plan.capOf(ap, id)}`).join(" • ");
    const body = h("div", { id: "startHub", "data-kind": kind },
      custom
        ? h("div", { class: "card", style: "margin:0 0 8px;padding:10px" }, h("b", {}, "اللي اخترته"), h("ul", { class: "tips", id: "hubLines", style: "margin:6px 0" }, ((L && L.lines) || ["—"]).map((x) => h("li", {}, x))), h("button", { class: "btn sm", type: "button", id: "hubEdit", onclick: () => { close(); detailedFlow(); } }, "✎ عدّل الاختيار"))
        : h("p", { style: "margin-top:0" }, "بنبحث في المواقع اللي فعّلتها، ننتقي الوظائف المناسبة، نقدّم ونراسل مسؤولي التوظيف — كل شي تلقائي."), h("ul", { class: "tips", id: "hubAccess", style: "margin:6px 0" }, h("li", {}, "✔ صلاحية كل المواقع + التحكم الكامل بالصفحة (الوكيل الذكي لو مفتاح Claude جاهز)"), h("li", {}, "✔ مواقع الشركات (أرامكو، الراجحي…): يسألك مرة وحدة «عندك حساب؟» ويتذكر اختيارك"), h("li", {}, "🔒 كلمات المرور والرموز والموافقة على الشروط دايماً عليك")),
      h("div", { class: "card", style: "margin:8px 0;padding:10px" }, h("b", {}, "طريقة الاشتغال"),
        HA.autoui.modeToggle(S.settings.auto?.runMode, { id: "hubRunMode", onChange: (m) => { S.settings.auto = { ...(S.settings.auto || {}), runMode: m }; } }),
        HA.autoui.controlToggle(S.settings.auto?.control, { id: "hubControl", onChange: (c) => { S.settings.auto = { ...(S.settings.auto || {}), control: c }; if (c === "agent") S.settings.agent = { ...(S.settings.agent || {}), enabled: true, mode: "auto", askMode: false }; } })),
      h("div", { class: "hint", id: "hubLimits" }, "الحد اليومي: " + (lims || "—") + " — تغيّره من لوحة التحكم."),
      h("p", { class: "hint", style: "margin:8px 0 0" }, "ما يبدأ شي قبل ما تضغط «تمام»."),
      h("div", { class: "row space", style: "margin-top:12px" },
        h("button", { class: "btn p", id: "hubGo", onclick: async () => { close(); await saveSettings(); if (custom && L) startAllModal({ restore: L, autoGo: true }); else if (custom) detailedFlow(); else { const aiR = HA.ai.ready({ ...HA.ai.DEFAULTS, ...(S.settings.ai || {}) }); S.settings.apply = { ...(S.settings.apply || {}), external: true, trusted: true, liExternal: true }; if (aiR) { S.settings.auto = { ...(S.settings.auto || {}), control: "agent" }; S.settings.agent = { ...(S.settings.agent || {}), enabled: true, mode: "auto", askMode: false }; } await saveSettings(); HA.autoui.start("all", { onChange: drawSide, direct: true }); } } }, "✔ تمام — ابدأ"),
        h("button", { class: "btn", id: "hubCancel", onclick: () => close() }, "إلغاء")));
    const close = UI.modal(custom ? "الأتمتة التفصيلية — تأكيد" : "الأتمتة الكاملة — تأكيد", body);
  }

  async function profileCard(apps) {
    const rq = await HA.store.get("reviewQ", []), p = S.profile || {}, photo = await HA.store.get("photoFile", null), st = applyStats(apps), ap = await HA.store.get("applyState", null), oe = await HA.store.get("outreachState:email", null), ol = await HA.store.get("outreachState:li", null), runA = !!ap?.running, run = runA || !!oe?.running || !!ol?.running, cap = S.settings.apply?.dailyCap ?? 25;
    const nameAr = [p.firstName, p.lastName].filter(Boolean).join(" ") || "—", nameEn = [p.firstNameEn, p.lastNameEn].filter(Boolean).join(" ");
    const mx = Math.max(5, ...st.week.map((w) => w.n)), sites = Object.entries(st.bySite).sort((a, b) => b[1] - a[1]);
    return h("div", { class: "card prof" }, h("div", { class: "pc pc1" },
      h("div", { class: "pr-top" }, h("div", { class: "avatar", "aria-hidden": "true" }, photo ? h("img", { src: photoUrl(photo), alt: "" }) : (p.firstName || "؟").trim()[0]),
        h("div", {}, h("b", { class: "pr-name" }, nameAr), nameEn ? h("div", { class: "pr-en", dir: "ltr" }, nameEn) : null)),
      sideNameLine(),
      h("details", { class: "stats-fold", open: S.settings.ui?.statsOpen || undefined, ontoggle: (e) => { const on = e.target.open; if (!!S.settings.ui?.statsOpen !== on) { (S.settings.ui ||= {}).statsOpen = on; saveSettings(); } } },
        h("summary", {}, `📊 إحصائياتي وحد اليوم — اليوم ${st.today} • الإجمالي ${st.total}${st.streak ? ` • 🔥 ${st.streak}` : ""}`),
      h("div", { class: "streak" + (st.hitToday ? " on" : "") }, h("span", { class: "flame", id: "streakNum", "aria-label": `${st.streak} أيام متتالية` }, h("span", { class: "fire", "aria-hidden": "true" }, "🔥"), h("em", {}, String(st.streak))),
        h("div", {}, h("b", {}, st.streak ? `${daysAr(st.streak)} متتالية` : "لا توجد سلسلة بعد"), h("div", { class: "sub" }, st.hitToday ? `أفضل سلسلة: ${daysAr(Math.max(st.best, st.streak))}` : st.streak ? "قدّم اليوم عشان ما تنقطع السلسلة" : "قدّم اليوم وابدأ سلسلتك"))),
      h("div", { class: "kpis k2" }, h("div", {}, h("b", { id: "kpiToday" }, String(st.today)), h("span", {}, "اليوم")), h("div", {}, h("b", { id: "kpiTotal" }, String(st.total)), h("span", {}, "الإجمالي"))),
      siteCapsBlock(st, apps),
      h("div", { class: "wk", id: "weekStrip", "aria-label": "آخر 7 أيام" }, st.week.map((w) => h("div", { class: w.isToday ? "td" : "", title: `${w.k}: ${w.n} طلب` }, h("span", { class: "wn" }, String(w.n)), h("i", { style: `height:${Math.max(5, Math.round((w.n / mx) * 40))}px`, class: w.n ? "on" : "" }), h("small", {}, w.isToday ? "اليوم" : w.wd), h("small", { class: "dn" }, String(w.dn))))),
      h("div", { class: "hint", id: "weekMsg", style: "margin:4px 0 0;text-align:center" }, weekMsg(st, apps)),
      sites.length ? h("div", { class: "row", style: "gap:6px;margin:8px 0 0" }, sites.slice(0, 6).map(([l, n]) => h("span", { class: "tag gray" }, `${l} ${n}`))) : null)),
      h("div", { class: "pc pc2" },
      run ? runLines(ap, oe, ol) : null,
      HA.ai.ready({ ...HA.ai.DEFAULTS, ...(S.settings.ai || {}) }) ? null : HA.autoui.aiNotice(HA.autoui.aiState(S.settings.ai), { id: "aiHint", soft: true, why: "يكمّل التقديم المتعثّر ويكيّف سيرتك — أضف مفتاحه من الإعدادات.", onFixed: async () => { S.settings = await HA.store.get("settings", {}); drawSide(); } }),
      null), h("div", { class: "pc pc3" },
      rq.length ? h("button", { class: "btn", style: "width:100%", onclick: () => send({ type: "review:open" }) }, `✉ مراجعة ${rq.length} رسالة قبل الإرسال`) : null));
  }
  ext.storage.onChanged.addListener((c, area) => { if (area === "local" && (c.accounts || c.listingState || c.loginWatch)) { clearTimeout(refreshPanels._t); refreshPanels._t = setTimeout(refreshPanels, 150); } });
  ext.storage.onChanged.addListener((c, area) => { if (area === "local" && c.apps && S.view === "jobs") { clearTimeout(drawSide._ta); drawSide._ta = setTimeout(() => { if (!document.activeElement?.closest?.("#siteCaps")) drawSide(); }, 700); } });
  /* the name verdict in the side panel follows the profile / CV (only that line is redrawn — the rest of the panel is left alone) */
  const sideNameLine = () => nameLine("nameStat", () => { location.hash = "#cv"; });
  ext.storage.onChanged.addListener((c, area) => { if (area === "local" && c.inbox) { clearTimeout(drawSide._t); drawSide._t = setTimeout(() => { if (S.view === "jobs") drawSide(); }, 400); } if (area === "local" && (c.profile || c.cv)) { if (c.cv?.newValue && JSON.stringify(c.cv.newValue) !== JSON.stringify(S.cv)) S.cv = c.cv.newValue; if (c.profile?.newValue && JSON.stringify(c.profile.newValue) !== JSON.stringify(S.profile)) S.profile = c.profile.newValue; clearTimeout(sideNameLine._t); sideNameLine._t = setTimeout(() => document.getElementById("nameStat")?.replaceWith(sideNameLine()), 200); } });

  /* ---------- replies / interviews / offers / recruiter messages found in Gmail: marked so they can't be missed ---------- */
  const INBOX_KIND = { offer: ["🎉", "عرض وظيفي", "good"], interview: ["📅", "مقابلة", "good"], message: ["💬", "رسالة", "maybe"], replied: ["↩", "رد", "gray"], rejected: ["✖", "اعتذار", "weak"] };
  async function inboxCard() {
    const all = Object.values(await HA.store.get("inbox", {})).sort((a, b) => (b.at || 0) - (a.at || 0));
    const gm = S.gm || {}; if (!gm.connected && !all.length) return null;
    const rank = { offer: 0, interview: 1, message: 2, replied: 3, rejected: 4 };
    const items = all.filter((x) => !x.seen || ["offer", "interview", "message"].includes(x.kind)).sort((a, b) => (a.seen - b.seen) || (rank[a.kind] - rank[b.kind]) || (b.at - a.at)).slice(0, 6);
    const unseen = all.filter((x) => !x.seen).length, hasStar = (await send({ type: "inbox:hasStar" }).catch(() => ({}))).ok;
    const row = (x) => { const k = INBOX_KIND[x.kind] || INBOX_KIND.replied;
      return h("div", { class: "inbox-row", style: "padding:6px 0;border-top:1px dashed var(--line)" + (x.seen ? ";opacity:.7" : "") },
        h("div", { class: "row space", style: "gap:6px" },
          h("div", { style: "min-width:0" }, h("span", { class: "tag " + k[2], style: "margin-inline-end:6px" }, `${k[0]} ${k[1]}`), !x.seen ? h("span", { class: "tag", style: "background:#c2410c;color:#fff;margin-inline-end:6px" }, "جديد") : null, h("b", {}, x.from || "—")),
          h("button", { class: "btn sm", type: "button", title: x.starred ? "شيل النجمة" : "ضع نجمة", "aria-label": "نجمة", onclick: async () => { await send({ type: "inbox:star", id: x.id }); drawSide(); } }, x.starred ? "★" : "☆")),
        h("div", { class: "hint", style: "margin:2px 0 0" }, (x.subject || x.snippet || "").slice(0, 110)),
        h("div", { class: "row", style: "gap:6px;margin-top:4px" }, popLink(`https://mail.google.com/mail/u/0/#inbox/${x.threadId || x.id}`, "افتحه في Gmail", "btn sm"), !x.seen ? h("button", { class: "btn sm", type: "button", onclick: async () => { await send({ type: "inbox:seen", id: x.id }); drawSide(); } }, "قرأته") : null, x.gstar ? h("span", { class: "hint" }, "★ منجّم في Gmail") : null));
    };
    return h("div", { class: "card", id: "inboxCard" }, h("div", { class: "row space" }, h("h3", { style: "margin:0" }, `📬 الردود والمقابلات والعروض${unseen ? ` (${unseen} جديد)` : ""}`), unseen ? h("button", { class: "btn sm", type: "button", onclick: async () => { await send({ type: "inbox:seen" }); drawSide(); } }, "علّم الكل مقروء") : null),
      items.length ? h("div", {}, items.map(row)) : h("p", { class: "hint" }, gm.connected ? "ما فيه ردود جديدة. نفحص إيميلك كل نصف ساعة (وتقدر تضغط «تحقق من الردود»)." : "اربط Gmail ونعلّمك أي رد أو مقابلة أو عرض أو رسالة من مسؤول توظيف."),
      gm.connected && !hasStar ? h("div", { class: "row", style: "gap:6px;margin-top:6px" }, h("button", { class: "btn sm", type: "button", onclick: async (e) => { await UI.busy(e.target, async () => { try { await send({ type: "inbox:grantStar" }); UI.toast("تم — بننجّم المهم في Gmail نفسه"); drawSide(); } catch (er) { UI.toast(er.message, 6000); } }); } }, "☆ نجّم المهم في Gmail أيضاً"), h("span", { class: "hint" }, "يطلب إذن تعديل النجوم فقط. بدونه النجمة داخل البرنامج.")) : null,
      h("p", { class: "hint", style: "margin:6px 0 0" }, "رسائل LinkedIn تنكشف عن طريق إشعارات LinkedIn اللي توصل إيميلك (فعّلها من إعدادات LinkedIn)."));
  }
  /* ---------- «عوائق اليوم»: per site, what stopped it today (limit reached, sign-in, captcha / blocking pop-up, form changed, a safety stop) — read-only ---------- */
  const OBST_UI = {
    cap: ["⛔", "وصل حد اليوم", "يكمل بكرة تلقائياً.", "gray"],
    login: ["🔒", "يحتاج تسجيل دخولك", "سجّل دخولك في الموقع (الإضافة ما تكتب كلمات المرور)، ثم اضغط «افحص» في «حساباتي».", "weak"],
    captcha: ["🛡", "تحقق بشري أو حد طلبات", "كابتشا أو نافذة تمنع المتابعة أو الموقع حدّ الطلبات — حلّها بنفسك من الصفحة، أو انتظر شوي.", "weak"],
    form: ["🧩", "النموذج تغيّر أو ناقص", "حقل أو زر ما لقيناه، أو سؤال ما عرفنا جوابه — جاوبه مرة في «إجاباتي الجاهزة» أو كمّله بنفسك.", "maybe"],
    guard: ["✋", "وقفة أمان", "قاعدة أمان أوقفت الخطوة (رمز، هوية، موافقة، أو زر الإرسال في LinkedIn / وضع الاختبار) — هذا مقصود.", "info"],
    other: ["ℹ", "أسباب ثانية", "وظيفة مغلقة، صلاحية ناقصة، أو رابط خارجي.", "gray"],
  };
  async function obstaclesCard(apps) {
    const ap = { ...PACE_DEFAULTS, ...(S.settings.apply || {}) }, [ss, as] = [await HA.store.get("searchState", null), await HA.store.get("applyState", null)];
    const O = HA.plan.obstacles(apps, ap, { loginBlocked: [...new Set([...(ss?.blocked || []), ...(as?.blocked || [])])], capped: as?.capped || [] });
    const sites = Object.keys(O).sort((a, b) => Object.keys(O[b].kinds).length - Object.keys(O[a].kinds).length);
    if (!sites.length) return null;
    const nm = (id) => (id === "gmail" ? "Gmail" : PNAME[id] || id), ORD = ["login", "captcha", "form", "cap", "guard", "other"];
    return h("div", { class: "card", id: "obstCard" },
      h("div", { class: "row space" }, h("h2", { style: "margin:0" }, "🚧 عوائق اليوم"), h("span", { class: "tag maybe" }, `${sites.length} موقع`)),
      h("p", { class: "hint", style: "margin:2px 0 6px" }, "اللي وقّف كل موقع اليوم. البرنامج ما يتخطّى أي قاعدة أمان — بعضها يحتاجك."),
      sites.map((id) => h("div", { class: "obst", "data-site": id },
        h("div", { class: "row space", style: "gap:6px" }, h("b", {}, nm(id)), h("span", { class: "hint", style: "margin:0" }, `اليوم ${O[id].used} من ${O[id].cap}`)),
        h("div", { class: "obst-row" }, ORD.filter((k) => O[id].kinds[k]).map((k) => { const [ic, t, , tone] = OBST_UI[k], x = O[id].kinds[k];
          return h("span", { class: "tag " + tone, "data-kind": k, title: x.title ? "مثال: " + x.title : "" }, `${ic} ${t}${k !== "cap" && x.n > 1 ? " × " + x.n : ""}`); })))),
      h("details", { class: "how", id: "obstFix" }, h("summary", {}, "وش أسوي؟"), h("ul", { class: "tips", style: "margin:6px 0 0" },
        ORD.filter((k) => sites.some((id) => O[id].kinds[k])).map((k) => h("li", {}, h("b", {}, OBST_UI[k][1] + ": "), OBST_UI[k][2])))));
  }
  async function drawSide() {
    const $side = document.getElementById("side");
    if ($side.hidden) return;
    const [gm, acc, apps0] = [await send({ type: "gmail:status" }).catch(() => ({ connected: false })), await HA.store.get("accounts", {}), await HA.store.get("apps", {})];
    S.gm = gm;
    const prof = await profileCard(apps0);
    const en = enabled(), hasCid = !!(S.settings.gmail?.clientId || gm.bundledCid);
    en.gmail = !!(en.gmail && gm.connected);          // Gmail is on only once connected (and not switched off by hand)
    const stateOf = (a) => (a.kind === "listing" ? "na" : a.id === "gmail" ? (gm.connected ? "on" : "off") : acc[a.id]?.loggedIn === true ? "on" : acc[a.id]?.loggedIn === false ? "off" : "unk");
    const rows = ACCT.map((a) => {
      const st = stateOf(a), ac = acc[a.id] || {}, isG = a.id === "gmail", isL = a.kind === "listing";
      const text = isL ? "موقع إعلانات — بدون حساب" : checking[a.id] ? "نفحص الحساب…" : isG ? (gm.connected ? "الحساب مربوط: " + gm.email : hasCid ? "غير مربوط" : "غير مربوط — أضف Client ID") : st === "on" ? "الحساب مربوط" : st === "off" ? "غير مربوط — سجّل دخولك" : ac.why || "ما انفحص بعد";
      const sw = h("button", { class: "sw", type: "button", role: "switch", "aria-checked": String(!!en[a.id]), "aria-label": (isG ? "التقديم بالإيميل عبر " : "التقديم في ") + a.ar, onclick: () => setEnabled(a.id, !en[a.id]) }, h("i"));
      const btns = [];
      if (isG) {
        if (gm.connected) btns.push(h("button", { class: "btn sm", onclick: async (e) => { await UI.busy(e.target, async () => { try { const r = await send({ type: "gmail:sync" }); UI.toast(r.updated ? `تحدّثت ${r.updated} حالة` : "لا ردود جديدة"); } catch (er) { UI.toast(er.message); } }); } }, "تحقق من الردود"), h("button", { class: "btn sm danger", onclick: async () => { await send({ type: "gmail:disconnect" }); drawSide(); } }, "فك الربط"));
        else if (hasCid) btns.push(h("button", { class: "btn sm p", onclick: async (e) => { await UI.busy(e.target, async () => { try { await send({ type: "gmail:connect" }); UI.toast("تم ربط Gmail"); drawSide(); } catch (er) { UI.toast(er.message, 6000); } }); } }, "ربط Gmail"));
        else btns.push(h("button", { class: "btn sm p", onclick: () => { location.hash = "settings"; UI.toast("أضف Client ID في قسم Gmail ثم اربط"); } }, "إعداد الربط"));
      } else if (!isL) {
        if (st !== "on") btns.push(h("button", { class: "btn sm p", onclick: async () => { try { await send({ type: "account:login", platform: a.id }); UI.toast(`فتحنا صفحة الدخول — سجّل دخولك بنفسك وبنكتشف ذلك تلقائياً`, 5000); } catch (er) { UI.toast(er.message, 5000); } } }, "سجّل دخول"));
        btns.push(h("button", { class: "btn sm", disabled: checking[a.id] || undefined, onclick: () => checkPlatforms([a.id], true) }, st === "on" ? "إعادة فحص" : "تحقق"));
      }
      return h("div", { class: "acct" }, h("div", { class: "mark m-" + a.id, "aria-hidden": "true" }, logoEl(a.id)),
        h("div", {}, h("b", {}, a.ar), h("div", { class: "st " + (checking[a.id] ? "unk" : st) }, text),
          h("div", { class: "sub" }, (isL ? (en[a.id] ? "نفرز إعلاناته ونقدّم عبر الرابط الرسمي لكل إعلان" : "متوقف") : en[a.id] ? (isG ? "التقديم بالإيميل مفعّل" : "التقديم مفعّل") : (isG ? (gm.connected ? "التقديم بالإيميل متوقف" : "ما فيه تقديم بالإيميل قبل ما تربط Gmail") : "التقديم متوقف")) + (!isG && !isL && ac.at ? " • فُحص " + UI.ago(ac.at) : ""))),
        h("div", { class: "swl" }, sw, h("span", {}, en[a.id] ? "مفعّل" : "متوقف")),
        btns.length ? h("div", { class: "btns" }, ...btns) : null,
        a.id === "linkedin" ? (() => { const c = h("input", { type: "checkbox", id: "liMsgToggle", checked: S.settings.apply?.liMessages !== false || undefined, style: "width:18px;height:18px;min-height:0;flex:none" }); c.addEventListener("change", async () => { S.settings.apply = { preferEmail: true, dailyCap: 3, ...(S.settings.apply || {}), liMessages: c.checked }; await saveSettings(); }); return h("label", { class: "row", for: "liMsgToggle", style: "grid-column:2/-1;gap:8px;cursor:pointer;margin-top:6px;flex-wrap:nowrap;align-items:flex-start" }, c, h("span", { class: "sub", style: "margin:0" }, "راسل مسؤولي التوظيف على LinkedIn (رسائل خاصة) مع التقديم — داخل «الأتمتة الكاملة» أو «الأتمتة التفصيلية» وتفعيل LinkedIn")); })() : null,
        !isG && st === "off" && a.tip ? h("div", { class: "sub", style: "grid-column:2/-1" }, a.tip) : null);
    });
    const cs = Object.entries(await HA.store.get("companySites", {})).filter(([, v]) => v.has);
    const compRows = cs.length ? h("div", { class: "acct", style: "display:block" }, h("b", {}, "مواقع الشركات"), h("div", { class: "sub" }, "مواقع وظائف شركات حددت إن عندك حساب فيها (تسجيل الدخول منك أنت)."),
      h("div", { class: "row", style: "gap:6px;margin-top:6px" }, cs.map(([host, v]) => h("span", { class: "tag good", style: "gap:4px" }, popLink("https://" + host + "/", host, "lk"), h("button", { class: "btn sm", "aria-label": "إزالة " + host, style: "padding:0 6px", onclick: async () => { await send({ type: "agent:site", host, has: null }); drawSide(); } }, "✕"))))) : null;
    const need = ACCT.filter((a) => a.kind !== "listing"), ready = need.filter((a) => en[a.id] && stateOf(a) === "on").length;
    /* checks on top; the long list of accounts hides behind one button (open/closed is remembered) */
    const ui = (S.settings.ui = S.settings.ui || {}), open0 = ui.accountsOpen === true;
    const list = h("div", { id: "acctList", hidden: !open0 }, h("p", { class: "hint", style: "margin:0 0 4px" }, "«جاهز» = الحساب مربوط والتقديم مفعّل."), ...rows, compRows,
      h("button", { class: "btn sm", id: "checkReady", style: "margin-top:8px", onclick: () => readinessModal() }, "🩺 فحص جاهزية التقديم بالتفصيل"));
    const tglLabel = (on) => [h("span", { "aria-hidden": "true" }, on ? "▴ " : "▾ "), on ? "إخفاء الحسابات" : "عرض الحسابات"];
    const tgl = h("button", { class: "btn acct-toggle", id: "acctToggle", type: "button", "aria-expanded": String(open0), "aria-controls": "acctList" }, ...tglLabel(open0));
    const setOpen = async (on) => { UI.fold(list, on); tgl.setAttribute("aria-expanded", String(on)); tgl.replaceChildren(...tglLabel(on)); if ((S.settings.ui ||= {}).accountsOpen !== on) { S.settings.ui.accountsOpen = on; await saveSettings(); } };
    tgl.addEventListener("click", () => setOpen(list.hidden));
    const wide = S.settings.ui?.wide === true;
    document.getElementById("shell").classList.toggle("wide", wide);
    const wideBtn = h("button", { class: "btn sm", id: "wideToggle", type: "button", "aria-pressed": String(wide), title: wide ? "رجّع اللوحة عمود جنب الوظائف" : "اعرض اللوحة بالعرض فوق الوظائف — كل التفاصيل ظاهرة بدون التفاف", onclick: async () => { S.settings.ui.wide = !wide; await saveSettings(); drawSide(); } }, wide ? "↕ عرض جانبي" : "↔ عرض بالعرض");
    const inboxEl = await inboxCard().catch(() => null), obstEl = await obstaclesCard(await HA.store.get("apps", {})).catch(() => null);
    const accountCard = h("div", { class: "card acct-card" },
      h("div", { class: "row space" }, h("h2", {}, "حساباتي"), h("span", { class: "tag " + (ready === need.length ? "good" : ready ? "maybe" : "weak") }, `${ready} من ${need.length} جاهز`)),
      h("div", { class: "sumbar", "aria-hidden": "true" }, need.map((a) => h("i", { class: en[a.id] && stateOf(a) === "on" ? "ok" : "" }))),
      h("div", { class: "row acct-bar", id: "acctChecks" }, tgl,
        h("button", { class: "btn sm", id: "checkAll", title: "يفحص إذا حساباتك مربوطة", onclick: () => { setOpen(true); checkPlatforms(SITE_IDS.filter((p) => en[p])); } }, "🔄 افحص")),
      list,
      h("p", { class: "hint", style: "margin:10px 0 0" }, "🔒 تسجيل الدخول دائماً منك أنت."));
    /* everyday view: accounts, today's numbers, obstacles. Everything else waits in «أدوات إضافية» (closed until opened; remembered) */
    const nSel = SEL.size + RV.sel.size, toolsOpen = S.settings.ui?.toolsOpen === true;
    const tools = h("details", { class: "card section-fold side-tools", id: "sideTools", open: toolsOpen || undefined, ontoggle: (e) => { const on = e.target.open; if (!!S.settings.ui?.toolsOpen !== on) { (S.settings.ui ||= {}).toolsOpen = on; saveSettings(); } } },
      h("summary", {}, "🧰 أدوات إضافية"),
      h("div", { class: "section-fold-body side-tools-body" },
        h("button", { class: "btn", type: "button", id: "startCustom", onclick: () => detailedFlow() }, nSel ? `🎛 الأتمتة التفصيلية (${nSel} محدد)` : "🎛 الأتمتة التفصيلية"),
        h("p", { class: "hint", style: "margin:-2px 0 4px" }, "تختار بنفسك المواقع والوظائف والمسؤولين بدل الاختيار التلقائي."),
        h("button", { class: "btn", type: "button", id: "historyBtn", onclick: () => historyModal() }, "🗓 سجل التقديم بالأيام"),
        wideBtn));
    $side.replaceChildren(inboxEl, accountCard, obstEl, prof, tools);
  }
  const applyMoved = (ch) => { const o = ch?.oldValue || {}, n = ch?.newValue || {}; return !!o.running !== !!n.running || Object.keys(o.results || {}).length !== Object.keys(n.results || {}).length || !!o.waiting !== !!n.waiting; };
  ext.storage.onChanged.addListener((c, area) => {
    if (area !== "local" || S.view !== "jobs") return;          // the side panel only exists on the dashboard; route() draws it when you come back
    if (c.applyState && !applyMoved(c.applyState) && Object.keys(c).length === 1) return;          // only the step message changed
    if (!(c.accounts || c.gmailAuth || c.loginWatch || c.applyState || c.profile || c.photoFile || c.reviewQ || c.companySites || c["outreachState:email"] || c["outreachState:li"] || c.autoState || c.selection)) return;
    /* the automation card redraws itself; the whole panel only when it starts / stops */
    if (Object.keys(c).every((k) => k === "autoState" || k === "selection") && !(c.selection) && !!c.autoState?.oldValue?.running === !!c.autoState?.newValue?.running) return;
    if (!(c.accounts || c.gmailAuth || c.loginWatch)) { clearTimeout(drawSide._t); drawSide._t = setTimeout(drawSide, 500); return; }
    if (c.accounts) for (const a of ACCT) { const n = c.accounts.newValue?.[a.id], o = c.accounts.oldValue?.[a.id]; if (n?.loggedIn === true && o?.loggedIn !== true && !checking[a.id]) UI.toast(`✔ تم ربط حسابك في ${a.ar}`); }
    drawSide();
  });

  /* ---------- jobs view ---------- */
  const F = { track: "all", platform: "all", place: "all", min: 5, q: "", showAll: false, showOff: false };
  const fits = (j) => j.goalOk === true && j.locOk === true;
  /* an ad from «كل الوظائف» / «أوامر توظيف» whose positions we haven't read yet: it shows up right away (marked «قيد القراءة») and becomes applicable once the check passes */
  const pendingAd = (j) => !SITE_IDS.includes(j.source) && !fits(j) && j.goalOk !== false && j.locOk !== false;
  const SEL = new PSet("jobs");
  const DONE = ["applied", "replied", "interview", "offer"];
  let DUPK = new Set();                                   // title|company of every job already applied to (the same job on another site counts as applied)
  async function viewJobs() {
    const wrap = h("div"), prog = h("div"), aprog = h("div"), live = h("div", { class: "live-prev" }), lbox = h("div", { id: "listingBox" }), list = h("div"), bar = h("div", { class: "selbar", hidden: true });
    const acard = HA.autoui.card({ noStop: true });          // the live automation status, made ONCE (it redraws itself) and kept right under the start box
    $main.replaceChildren(wrap); wrap.append(prog, acard, aprog, lbox, list, bar);
    /* board D: one card per running job — title, one status line, a bar, one row per site / lane */
    const runCard = (icon, title, sub, pct, rows, extra = []) => h("div", { class: "card runcard" }, h("div", { class: "rc-h" }, h("b", {}, icon + " " + title), sub ? h("div", { class: "hint", style: "margin:2px 0 0" }, sub) : null),
      pct == null ? null : h("div", { class: "prog" }, h("i", { style: `width:${Math.max(2, Math.min(100, pct))}%` })),
      rows.length ? h("div", { class: "rc-rows" }, rows.map(([a, b, c]) => h("div", { class: "rc-row" }, h("b", {}, a), h("span", {}, b), h("em", {}, c || "")))) : null, ...extra);
    const drawProg = async () => {
      const [st, auto, ap0, oe0, ol0, acc0, jobs0] = await Promise.all(["searchState", "autoState", "applyState", "outreachState:email", "outreachState:li", "accounts", "jobs"].map((k) => HA.store.get(k, null)));
      const run = !!st?.running, hidden = S.settings.auto?.showSearch !== true, busyAny = !!(auto?.running || ap0?.running || oe0?.running || ol0?.running);
      /* ONE main action: «ابدأ التقديم» (search + apply, with the usual confirmation), and a quiet «بحث فقط» link — it becomes «إيقاف» while anything runs */
      const nFit = Object.values(jobs0 || {}).filter((j) => fits(j) && j.status !== "dismissed").length, en0 = enabled();
      const ready = [S.profile?.firstName && S.cv ? ["ok", "ملفك جاهز"] : ["warn", "كمّل ملفك"],
        ...SITE_IDS.filter((p) => en0[p] && (S.goals.platforms || []).includes(p)).map((p) => { const a = (acc0 || {})[p] || {}; return a.loggedIn === true ? ["ok", PNAME[p] + " مربوط"] : a.loggedIn === false ? ["bad", PNAME[p] + ": سجّل دخولك"] : ["warn", PNAME[p] + ": اضغط «تحقق»"]; })];
      const pills = h("div", { class: "ready-pills" }, ready.slice(0, 6).map(([k, t]) => h("span", { class: "rpill" }, h("i", { class: "rdot " + k }), t)));
      const stopAny = h("button", { id: "jobsSearch", type: "button", class: "btn danger start-go", onclick: (e) => UI.busy(e.currentTarget, async () => {
        try { if (run) await send({ type: "search:stop" }); await send({ type: "auto:stop" }).catch(() => {}); await send({ type: "apply:stop" }).catch(() => {}); await send({ type: "outreach:stop" }).catch(() => {}); } catch (err) { UI.toast(err.message, 6000); }
        if (prog.isConnected) drawProg(); }) }, auto?.running ? "■ إيقاف الأتمتة" : run && !busyAny ? "■ إيقاف البحث" : "■ إيقاف الكل");
      const goBtn = h("button", { id: "jobsSearch", type: "button", class: "btn p lg start-go", onclick: () => startHub("all") }, "ابدأ التقديم");
      const startBox = h("section", { class: "hero-band start-box", id: "jobsStart" },
        h("div", { class: "hero-row" },
          h("div", { class: "hero-txt" },
            h("div", { class: "eyebrow" }, run ? "البحث شغّال الحين" : busyAny ? "التقديم شغّال الحين" : nFit ? `${nFit} وظيفة تناسبك` : "مساعد التوظيف"),
            h("h1", { class: "display" }, "الوظائف"),
            h("p", { class: "hero-lead", id: "startNext" }, run || busyAny ? "التفاصيل تحت — تقدر توقف أي وقت." : "نبحث في مواقعك ونقدّم على المطابق فقط — ٣ طلبات لكل موقع باليوم. أي شي يحتاجك نوقف ونعلّمك.")),
          h("div", { class: "hero-act" }, run || busyAny ? stopAny : goBtn)),
        pills);
      const pct = st?.plan?.length ? Math.round(((st.phase === "search" ? st.idx : st.plan.length) / st.plan.length) * (st.phase === "enrich" ? 85 : 80) + (st.phase === "enrich" && st.enrich?.length ? (st.eidx / st.enrich.length) * 15 : 0)) : 0;
      const head = h("div", {}, startBox, !run && st?.msg ? h("p", { class: "hint last-search" }, "آخر بحث: " + st.msg + (st.finishedAt ? " • " + UI.ago(st.finishedAt) : "")) : null);
      const errs = st?.errors?.length ? h("ul", { class: "hint err", style: "margin:10px 0 0;padding:0 18px" }, [...new Set(st.errors)].slice(-4).map((x) => h("li", {}, x))) : null;
      if (!run) return prog.replaceChildren(h("div", {}, head, errs));          // idle: a plain section title, not another card
      const bySite = {}; (st.plan || []).forEach((p, i) => { const k = p.platform || "?"; (bySite[k] ||= { n: 0, done: 0 }).n++; if (st.phase !== "search" || i < st.idx) bySite[k].done++; });
      const rows = Object.entries(bySite).map(([k, v]) => [PNAME[k] || k, (st.blocked || []).includes(k) ? "يحتاج تسجيل دخولك" : v.done >= v.n ? "✓ خلصنا" : st.site === k ? `${v.done + 1} من ${v.n} بحث — الحين` : v.done ? `${v.done} من ${v.n}` : "بالانتظار", ""]);
      const sub = st.phase === "enrich" && st.enrich?.length ? `نقرأ تفاصيل أفضل الوظائف: ${Math.min(st.eidx + 1, st.enrich.length)} من ${st.enrich.length}` : `بحث ${Math.min(st.idx + 1, st.plan?.length || 0)} من ${st.plan?.length || 0} • ${st.msg || ""} • ${st.found || 0} وظيفة جديدة حتى الآن`;
      prog.replaceChildren(head, runCard("🔎", hidden ? "البحث جاري — بالخلفية بدون نوافذ" : "البحث جاري", sub, pct, rows, [errs]));
    };
    const drawApplyProg = async () => {
      const st = await HA.store.get("applyState", null);
      if (!st?.queue?.length) return aprog.replaceChildren();
      const n = Object.values(st.results || {}), okN = n.filter((r) => r === "submitted" || r === "already").length, needN = n.filter((r) => String(r).startsWith("needs_user")).length, failN = n.filter((r) => r === "failed").length;
      const waits = (st.running ? Object.keys(st.waits && Object.keys(st.waits).length ? st.waits : st.waiting ? { [st.waiting.platform]: 1 } : {}) : []).map((pl) => h("div", { class: "rc-wait" }, h("b", {}, `سجّل دخولك في ${PNAME[pl]} من النافذة اللي انفتحت (الدخول عليك أنت)، ونكمل تلقائياً.`), h("div", { class: "row", style: "margin-top:8px" },
        h("button", { class: "btn sm p", onclick: () => send({ type: "apply:force", platform: pl }) }, "أنا مسجّل دخول — تابع"), h("button", { class: "btn sm", onclick: () => send({ type: "apply:skip", platform: pl }) }, "تخطَّ هذه المنصة"))));
      const lanes = st.running ? Object.entries(st.lanes || {}).filter(([, m]) => !/خلّصنا$/.test(m)).map(([l, m]) => [l === "email" ? "الإيميل" : PNAME[l] || l, String(m).replace(/^[^:]{1,20}:\s*/, ""), ""]) : [];
      const title = st.running ? (st.dryRun ? "التقديم جاري — اختبار (يوقف قبل الإرسال)" : "التقديم جاري") : "آخر دفعة تقديم";
      const sub = `${st.running ? `طلب ${Math.min((st.idx || 0) + 1, st.queue.length)} من ${st.queue.length} • ` : ""}تم ${okN} • تنتظرك ${needN}${failN ? ` • ما نجح ${failN}` : ""}${st.msg ? " — " + st.msg : ""}`;
      /* «النشاط» — the 0.x log: time · the job (a link) · what happened · a coloured tag, newest first. From «طلباتي» history, so it is the same for every run */
      const apps = await HA.store.get("apps", {}), jobsAll = await HA.store.get("jobs", {}), since = st.startedAt || 0, ACTAG = { applied: ["applied", "قدّمت"], needs_user: ["review", "راجعها"], skipped: ["skipped", "تخطيت"], failed: ["error", "خطأ"], error: ["error", "خطأ"] };
      const acts = st.queue.flatMap((id) => (apps[id]?.history || []).filter((x) => x.t >= since && ACTAG[x.status]).map((x) => ({ id, x }))).sort((p, q) => q.x.t - p.x.t).slice(0, 60);
      const actList = acts.length ? h("div", { style: "margin-top:10px" }, h("b", {}, "النشاط"), h("ul", { class: "activity", id: "applyActivity" }, acts.map(({ id, x }) => { const j = jobsAll[id] || {}, a = apps[id] || {}, url = j.url || a.url, tg = ACTAG[x.status];
        return h("li", { class: tg[0] }, h("span", { class: "when" }, new Date(x.t).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })), h(url ? "a" : "span", { class: "what", ...(url ? { href: url, target: "_blank", rel: "noopener" } : {}) }, h("b", {}, String(j.title || a.title || "وظيفة").slice(0, 60)), (j.company || a.company) ? " — " + (j.company || a.company) : "", x.note ? " — " + String(x.note).slice(0, 90) : ""), h("span", { class: "tag" }, tg[1])); }))) : null;
      aprog.replaceChildren(runCard("📨", title, sub, st.running ? Math.round(((st.idx || 0) / st.queue.length) * 100) : null, lanes, [...waits, st.running ? live : null,
        actList,
        st.running ? h("p", { class: "hint", style: "margin:8px 0 0" }, "اترك المتصفح مفتوح — نقدّم في تبويبات بالخلفية بحساباتك. الإيقاف من «■ إيقاف الكل».") : h("div", { class: "row", style: "margin-top:8px" }, h("button", { class: "btn sm", onclick: async () => { await HA.store.remove("applyState"); drawApplyProg(); } }, "إخفاء"))]));
    };
    const drawBar = () => {
      bar.hidden = !SEL.size;
      bar.replaceChildren(h("b", {}, `المحدد: ${SEL.size}`), h("div", { class: "row" },
        h("button", { class: "btn p", onclick: () => confirmApply([...SEL]) }, `قدّم على المحدد (${SEL.size})`),
        h("button", { class: "btn", onclick: () => { SEL.clear(); drawList(); } }, "مسح التحديد")));
    };
    const drawList = async () => {
      let jobs = Object.values(await HA.store.get("jobs", {})); const apps = await HA.store.get("apps", {});
      /* jobs of a site that is switched off in «حساباتي والتقديم» (e.g. كل الوظائف / أوامر توظيف) disappear from the list until it is switched on again */
      const AP = await HA.applySettings(), siteOff = (j) => AP.enabled[j.source] === false, offN = jobs.filter(siteOff).length;
      if (!F.showOff) jobs = jobs.filter((j) => !siteOff(j));
      DUPK = HA.plan.appliedKeys(apps, Object.fromEntries(jobs.map((j) => [j.id, j])));
      if (jobs.some((j) => j.gv !== 2) && !viewJobs._rescored) { viewJobs._rescored = true; await send({ type: "rescore" }).catch(() => {}); jobs = Object.values(await HA.store.get("jobs", {})); }
      const matching = jobs.filter(fits).length;
      const selPlaces = S.goals.placesAll ? [] : HA.places.selection(S.goals);
      if (F.place !== "all" && !selPlaces.some((x) => x.id === F.place)) F.place = "all";
      const placeOk = (j) => { if (F.place === "all") return true; const pl = selPlaces.find((x) => x.id === F.place); return !pl || HA.places.check(j, { placesAll: false, workModes: [], places: pl.kind === "custom" ? [] : [pl.id], customPlaces: pl.kind === "custom" ? [pl.ar] : [] }).ok === true; };
      const pass = jobs.filter((j) => (F.showAll || fits(j) || pendingAd(j)) && placeOk(j) && (F.track === "all" || (j.tracks || []).includes(F.track) || j.trackId === F.track) && (F.platform === "all" || j.source === F.platform) && (F.showAll || pendingAd(j) || (!SITE_IDS.includes(j.source) && F.min <= 5) || j.score >= F.min) && j.status !== "dismissed" && (!F.q || HA.norm(`${j.title} ${j.company} ${(j.titles || []).join(" ")}`).includes(HA.norm(F.q)))).sort((a, b) => b.score - a.score || b.foundAt - a.foundAt);
      const sel = (opts, val, on) => { const s = h("select", { style: "width:auto;min-height:38px" }, opts.map(([v, l]) => h("option", { value: v, selected: String(val) === String(v) }, l))); s.addEventListener("change", () => on(s.value)); return s; };
      const pickable = pass.filter((j) => fits(j) && !DONE.includes(apps[j.id]?.status));
      const previousSearch = list.querySelector(".jobs-toolbar-search input");
      const caret = previousSearch && document.activeElement === previousSearch
        ? [previousSearch.selectionStart, previousSearch.selectionEnd] : null;
      const search = h("input", {
        type: "search", placeholder: "ابحث في النتائج…", "aria-label": "ابحث في النتائج", value: F.q,
        oninput: (e) => { F.q = e.target.value; clearTimeout(drawList._t); drawList._t = setTimeout(drawList, 200); },
      });
      const filters = h("div", { class: "card jobs-toolbar" },
        h("div", { class: "row jobs-toolbar-search" },
          search,
          h("span", { class: "hint" }, `${pass.length} من ${jobs.length}`)),
        h("details", { class: "how jobs-filters", open: list.querySelector(".jobs-filters")?.open },
          h("summary", {}, "🎛 الفلاتر والتحديد"),
          h("div", { class: "row" },
            sel([["all", "كل المسارات"], ...HA.TRACKS.filter((t) => S.goals.tracks.includes(t.id)).map((t) => [t.id, t.ar])], F.track, (v) => { F.track = v; drawList(); }),
            sel([["all", "كل المنصات"], ...HA.PLATFORMS.map((p) => [p.id, p.ar])], F.platform, (v) => { F.platform = v; drawList(); }),
            selPlaces.length > 1 ? sel([["all", "كل المدن المختارة"], ...selPlaces.map((p) => [p.id, p.ar])], F.place, (v) => { F.place = v; drawList(); }) : null,
            sel([[1, "كل التقييمات"], [5, "ملاءمة 5+"], [7, "ملاءمة 7+"]], F.min, (v) => { F.min = +v; drawList(); }),
            h("button", { class: "btn sm", onclick: () => { pickable.filter((j) => j.score >= 7).slice(0, 60).forEach((j) => SEL.add(j.id)); drawList(); } }, "حدّد الأفضل (7+)"),
            h("button", { class: "btn sm", onclick: () => { pickable.slice(0, 60).forEach((j) => SEL.add(j.id)); drawList(); } }, "حدّد الكل"),
            h("button", { class: "btn sm" + (F.showAll ? " p" : ""), title: "الوظائف اللي تطابق هدفك ومكانك فقط تظهر وتُقدَّم. هذا الزر للاطلاع فقط.", onclick: () => { F.showAll = !F.showAll; drawList(); } }, F.showAll ? "إخفاء غير المطابقة" : `اعرض غير المطابقة (${jobs.length - matching})`),
            offN ? h("button", { class: "btn sm" + (F.showOff ? " p" : ""), id: "showOff", title: "وظائف مواقع مطفّاة من «حساباتي والتقديم» — ما تُقدَّم ولا تُبحث", onclick: () => { F.showOff = !F.showOff; drawList(); } }, F.showOff ? `إخفاء وظائف المواقع المطفّاة (${offN})` : `مخفي ${offN} وظيفة من مواقع مطفّاة — أظهرها`) : null)));
      list.replaceChildren(jobs.length ? filters : "", pass.length ? pass.slice(0, 200).map((j) => jobCard(j, apps[j.id], drawList, drawBar)) : emptyState(jobs.length, matching));
      function emptyState(total, matching) {          /* short message + the buttons that fix it, right in the card */
        const b = (id, t, on, p) => h("button", { class: "btn sm" + (p ? " p" : ""), type: "button", id, onclick: on }, t);
        if (!total) return UI.empty("🔎", "ما فيه وظائف بعد", "اضغط «ابدأ التقديم» أو «بحث فقط» فوق ونجيب لك الوظائف من مواقعك.", h("div", { class: "row empty-acts" }, b("emptyGoal", "🎯 هدفي ومكاني", () => { location.hash = "#settings/goal"; })));
        if (matching) return UI.empty("🎛", "ما فيه وظائف بهذه الفلاتر", "", h("div", { class: "row empty-acts" }, b("emptyReset", "↺ امسح الفلاتر", () => { Object.assign(F, { track: "all", platform: "all", place: "all", min: 5, q: "" }); drawList(); }, true)));
        return UI.empty("🎯", "ما فيه وظائف تطابق هدفك ومكانك", `لقينا ${total} وظيفة بس ما تطابق.`, h("div", { class: "row empty-acts" },
          b("emptyGoal", "✎ عدّل هدفي ومكاني", () => { location.hash = "#settings/goal"; }, true), b("emptyShowAll", "👁 اعرض غير المطابقة", () => { F.showAll = true; drawList(); })));
      }
      if (caret && search.isConnected) {
        search.focus({ preventScroll: true });
        search.setSelectionRange(...caret);
      }
      drawBar();
    };
    /* direct links from the announcement sites (كل الوظائف / أوامر توظيف): shown as soon as they are switched on, whatever the goals */
    const drawListing = async () => {
      const chosen = HA.activePlatforms(S.goals, await HA.applySettings()).filter((id) => !SITE_IDS.includes(id));
      if (!chosen.length) return lbox.replaceChildren();
      const [ls, jobsAll] = [await HA.store.get("listingState", {}), await HA.store.get("jobs", {})];
      lbox.replaceChildren(...chosen.map((id) => {
        const s = ls[id] || {}, items = (s.ids || []).map((x) => jobsAll[x]).filter((j) => j && j.status !== "dismissed"), n = items.length;
        const status = s.running ? "نجلب الروابط المباشرة من الموقع…" : s.error ? "⚠ " + s.error : s.at ? `آخر جلب ${UI.ago(s.at)} — ${n} رابط مباشر` : "لسا ما جلبنا الروابط من هذا الموقع.";
        return h("div", { class: "card", id: "direct-" + id },
          h("div", { class: "row space" }, h("h3", { style: "margin:0" }, `🔗 روابط مباشرة — ${PNAME[id]}`), h("span", { class: "tag " + (n ? "good" : "gray") }, `${n} رابط`)),
          h("div", { class: "hint", style: "margin:4px 0 8px" }, status + " — كل رابط يفتح الإعلان نفسه. التقديم يتم من الرابط الرسمي داخل الإعلان."),
          ...items.slice(0, 10).map((j) => h("div", { class: "row space direct-item", style: "padding:6px 0;border-top:1px solid var(--line)" }, h("div", { style: "min-width:0;flex:1" }, h("b", { style: "display:block" }, j.title), h("div", { class: "hint", style: "margin:0" }, [j.company, j.posted].filter(Boolean).join(" • "))), popLink(j.url, "افتح الرابط"))),
          h("div", { class: "row", style: "margin-top:8px" },
            h("button", { class: "btn sm p", "data-act": "fetch", disabled: s.running || undefined, onclick: () => fetchListing(id) }, s.at ? "حدّث الروابط" : "اجلب الروابط"),
            n > 10 ? h("button", { class: "btn sm", onclick: () => { F.platform = id; F.showAll = true; drawList(); list.scrollIntoView({ behavior: "smooth", block: "start" }); } }, `اعرض الكل في القائمة (${n})`) : null));
      }));
    };
    /* «معاينة حيّة»: while a run goes, a small picture of each site's window (asked every few seconds, only while this page is in front) and what it does now */
    const drawLive = async () => {
      if (!live.isConnected || document.hidden) return;
      const r = await send({ type: "apply:preview" }).catch(() => null), st = await HA.store.get("applyState", {});
      live.replaceChildren(...(r?.list || []).map((p) => {
        const name = p.name || "نافذة التقديم", msg = p.free ? "تنتظر الوظيفة الجاية" : String((p.slot === "main" ? st.msg : st.lanes?.[p.slot]) || "…").replace(/^[^:]{1,20}:\s*/, "");
        return h("div", { class: "lp-card" + (st.waits?.[p.slot] ? " need" : "") },
          h("div", { class: "lp-h" }, h("b", {}, name), h("button", { class: "btn sm", onclick: () => send({ type: "apply:showWin", slot: p.slot }) }, "افتح النافذة")),
          p.url ? h("img", { class: "lp-img", src: p.url, alt: "صورة نافذة " + name }) : h("div", { class: "lp-img lp-none" }, "النافذة مصغّرة أو مغطّاة — ما تنصوّر"),
          h("div", { class: "lp-msg" }, msg));
      }));
    };
    clearInterval(viewJobs._lp); viewJobs._lp = setInterval(drawLive, 4000);
    S.refreshJobs = drawList; S.refreshListing = drawListing;
    await drawProg(); await drawApplyProg(); await drawListing(); await drawList();
    const onChange = (c, area) => { if (area !== "local" || S.view !== "jobs") return; if (c.searchState || c.autoState || (c.applyState && !!c.applyState.oldValue?.running !== !!c.applyState.newValue?.running) || c["outreachState:email"] || c["outreachState:li"]) drawProg(); else if (c.accounts || c.jobs || c.profile || c.cvFile) { clearTimeout(onChange._p); onChange._p = setTimeout(() => { if (S.view === "jobs") drawProg(); }, 400); } if (c.applyState) drawApplyProg(); if (c.listingState || c.jobs) { clearTimeout(onChange._l); onChange._l = setTimeout(drawListing, 300); } if (c.jobs || c.apps || c.settings) { clearTimeout(onChange._t); onChange._t = setTimeout(drawList, 400); } if (c.settings) { clearTimeout(onChange._s); onChange._s = setTimeout(drawListing, 500); } };
    if (viewJobs._l) ext.storage.onChanged.removeListener(viewJobs._l);
    viewJobs._l = onChange; ext.storage.onChanged.addListener(onChange);
  }
  function scoreBadge(j) { return h("div", { class: "score ring " + (j.score >= 7 ? "good" : j.score >= 5 ? "maybe" : "weak"), style: `--p:${Math.max(0, Math.min(10, +j.score || 0)) * 10}`, title: "تقييم الملاءمة من 10", "aria-label": `ملاءمة ${j.score} من 10` }, h("span", {}, j.score, h("small", {}, "/10"))); }
  function jobCard(j, app, redraw, redrawBar) {
    const track = HA.TRACKS.find((t) => t.id === j.trackId);
    const why = [...(j.why || []), j.aiNote ? "المساعد: " + j.aiNote : null, j.skip && Date.now() - (j.skip.at || 0) < 7 * 864e5 ? "تخطّتها الأتمتة: " + j.skip.why : null].filter(Boolean).slice(0, 4);
    const mark = async (s) => { await send({ type: "job:status", id: j.id, status: s }); SEL.delete(j.id); redraw(); };
    const dup = !DONE.includes(app?.status) && DUPK.has(HA.plan.dupKey(j)), done = DONE.includes(app?.status) || dup, fit = fits(j), pending = !fit && (j.goalOk === null || j.locOk === null) && j.goalOk !== false && j.locOk !== false;
    const cb = h("input", { type: "checkbox", checked: SEL.has(j.id) || undefined, disabled: done || !fit || undefined, "aria-label": "تحديد للتقديم", style: "width:20px;height:20px;min-height:0;accent-color:var(--brand)" });
    cb.addEventListener("change", () => { cb.checked ? SEL.add(j.id) : SEL.delete(j.id); redrawBar(); });
    const acts = h("div", { class: "acts" }, popLink(j.url, "فتح الوظيفة"), agentBtn(j.url, j.id),
      done ? null : h("button", { class: "btn sm p", disabled: applyOff(j) || !fit || undefined, title: !fit ? "ما يطابق هدفك أو مكانك — ما نقدّم عليه" : applyOff(j) ? "التقديم معطّل لهذه المنصة (من اللوحة اليمنى)" : undefined, onclick: () => confirmApply([j.id]) }, "قدّم عني"),
      j.emails?.length ? h("button", { class: "btn sm", onclick: () => openCompose(j.id) }, "إيميل يدوي") : null,
      app || done ? null : h("button", { class: "btn sm", onclick: async () => { await send({ type: "app:set", id: j.id, status: "applied", via: "manual", note: "سُجّل يدوياً" }); UI.toast("سُجّل في طلباتي"); redraw(); } }, "سجّلت التقديم"),
      j.status === "saved" ? h("button", { class: "btn sm", onclick: () => mark("new") }, "إلغاء الحفظ") : h("button", { class: "btn sm", onclick: () => mark("saved") }, "حفظ"),
      h("button", { class: "btn sm", onclick: () => mark("dismissed"), title: "إخفاء" }, "✕"));
    return h("div", { class: "card job" }, h("div", { class: "selcol" }, cb, scoreBadge(j)),
      h("div", {}, h("h3", {}, j.title), h("div", { class: "meta" }, [j.company, j.location].filter(Boolean).join(" • ")),
        h("div", { class: "row", style: "margin:6px 0 0;gap:6px" }, h("span", { class: "tag gray" }, logoEl(j.source), PNAME[j.source] || j.source || ""), track ? h("span", { class: "tag" }, track.ar) : null, j.years ? h("span", { class: "tag gray" }, `خبرة ${j.years}+ سنة`) : null, app ? h("span", { class: "tag " + (STATUS_CLS[app.status] || "") }, STATUS_AR[app.status] || app.status) : null, dup ? h("span", { class: "tag gray", title: "قدّمت على نفس الوظيفة (الاسم والشركة) في موقع ثاني — ما نكررها" }, "سبق التقديم عليها") : null, j.emails?.length ? h("span", { class: "tag good" }, "فيه إيميل") : null, j.announcement ? h("span", { class: "tag gray" }, "إعلان") : null, !fit ? h("span", { class: "tag " + (pending ? "maybe" : "weak") }, pending ? "نقرأ تفاصيل الإعلان…" : "لا يطابق: " + (j.gateWhy || "هدفك أو مكانك")) : null),
        j.titles?.length ? h("div", { class: "hint", style: "margin-top:4px" }, "المسميات: " + j.titles.slice(0, 5).join("، ") + (j.titles.length > 5 ? "…" : "")) : null,
        why.length ? h("ul", {}, why.map((w) => h("li", {}, w))) : null), acts);
  }

  /* is each platform ready to apply? (signed in + the apply entry point is on the page) — read-only */
  async function readinessModal() {
    const body = h("div", {}, h("p", { class: "muted" }, "نفحص من الخلفية بدون ما نفتح أي تبويب أو نافذة: نتأكد أنك مسجّل دخول في كل منصة. بعض المنصات (مثل جدارات) ما تنفحص بصمت، وهذي نتأكد منها وقت التقديم. ما نقدّم على شي."));
    const list = h("div", {}, h("p", {}, "نفحص… (قد يأخذ نصف دقيقة)")); body.append(list);
    const close = UI.modal("جاهزية التقديم", body);
    try {
      const r = await send({ type: "apply:check" });
      list.replaceChildren(h("ul", { class: "tips" },
        h("li", { id: "rdName" }, h("b", {}, "الاسم والسيرة: "), (() => { const v = nameVerdict(); return h("span", { class: v.level === "ok" ? "ok" : v.level === "unk" ? "" : "err" }, v.text, v.level === "bad" || v.level === "warn" ? h("span", {}, " ", h("a", { href: "#cv", onclick: () => close() }, "افتح السيرة وصحّح")) : null); })()),
        ...r.platforms.map((p) => h("li", {}, h("b", {}, PNAME[p.platform] + ": "),
          p.error ? h("span", { class: "err" }, "تعذّر الفحص — " + p.error) : p.note ? p.note :
          p.loggedIn === null ? h("span", { class: "err" }, "ما قدرنا نتأكد من حالة الدخول (الصفحة ما اكتمل عرضها). أعد الفحص.") :
          !p.loggedIn ? h("span", {}, h("span", { class: "err" }, "غير مسجّل دخول. "), h("a", { href: p.loginUrl, target: "_blank", rel: "noopener" }, "افتح صفحة الدخول"), " وسجّل بنفسك (نفاذ/حسابك) ثم أعد الفحص.") :
          p.canApply ? h("span", { class: "ok" }, "جاهز ✔ (مسجّل دخول وزر التقديم ظاهر)") : h("span", { class: "err" }, "مسجّل دخول لكن ما ظهر زر التقديم في وظيفة العيّنة (يمكن مغلقة أو مقدّم عليها) — جرّب «تجربة بدون إرسال» على وظيفة."))),
        h("li", {}, h("b", {}, "Gmail: "), r.gmail.connected ? h("span", { class: "ok" }, "مربوط ✔ " + r.gmail.email) : h("span", {}, "غير مربوط — التقديم بالإيميل غير متاح (من الإعدادات)."))),
        h("p", { class: "hint" }, "نصيحة: لأول دفعة اختر «تجربة أولاً» في نافذة التقديم، شوف النتيجة في «طلباتي»، ثم قدّم فعلياً."));
    } catch (e) { list.replaceChildren(h("p", { class: "err" }, e.message)); }
  }

  /* one explicit approval for a batch; after it the extension applies on the person's signed-in sessions */
  async function confirmApply(ids) {
    const [jobs, gm, P] = [await HA.store.get("jobs", {}), await send({ type: "gmail:status" }).catch(() => ({ connected: false })), { ...PACE_DEFAULTS, ...(S.settings.apply || {}) }];
    S.gm = gm;
    const sel0 = ids.map((id) => jobs[id]).filter(Boolean), unfit = sel0.filter((j) => !fits(j)), sel = sel0.filter(fits);
    const en = enabled(), acc = await HA.store.get("accounts", {});
    const mail = sel.filter((j) => j.emails?.length && gm.connected && P.preferEmail && en.gmail), rest = sel.filter((j) => !mail.includes(j));
    const site = rest.filter((j) => en[j.source] !== false), off = rest.filter((j) => en[j.source] === false);
    const finalIds = [...mail, ...site].map((j) => j.id);
    const byP = {}; site.forEach((j) => (byP[j.source] = (byP[j.source] || 0) + 1));
    const agree = h("input", { type: "checkbox", id: "ag", style: "width:20px;height:20px;min-height:0;accent-color:var(--brand)" });
    const go = h("button", { class: "btn p", disabled: true, onclick: async (e) => { await UI.busy(e.target, async () => { try { await send({ type: "apply:start", ids: finalIds }); close(); UI.toast("بدأ التقديم"); } catch (er) { UI.toast(er.message, 6000); } }); } }, "ابدأ التقديم");
    const nm = nameChk().status === "mismatch", nameAg = nm && !nameAcked() ? h("input", { type: "checkbox", id: "nameAg", style: "width:20px;height:20px;min-height:0;accent-color:var(--brand)" }) : null;
    const gate = () => (go.disabled = !agree.checked || !finalIds.length || (nameAg && !nameAg.checked));
    agree.addEventListener("change", gate); nameAg?.addEventListener("change", gate);
    const close = UI.modal(`التقديم على ${finalIds.length} وظيفة`, h("div", {},
      h("ul", { class: "tips" }, mail.length ? h("li", {}, P.emailMode === "direct" ? `📧 ${mail.length} بالإيميل عبر Gmail — تنرسل مباشرة بدون مراجعة (مع سيرتك مرفقة)` : `📧 ${mail.length} بالإيميل — نجهّز المسودات وتظهر لك في نافذة منبثقة تراجعها وترسلها`) : null, ...Object.entries(byP).map(([p, n]) => h("li", {}, HA.PLATFORMS.find((x) => x.id === p)?.kind === "listing" ? `🔗 ${n} من ${PNAME[p] || p} عبر الرابط الرسمي في الإعلان (وما يقدر نكمله بالكامل نعطيك الرابط)` : `🌐 ${n} في ${PNAME[p] || p} عبر نموذج الموقع`, acc[p]?.loggedIn === false ? h("span", { class: "err" }, " — غير مسجّل دخول: نوقف ونفتح لك صفحة الدخول") : null)), unfit.length ? h("li", { class: "err" }, `⛔ ${unfit.length} وظيفة ما تطابق هدفك أو مكانك — ما راح تُقدَّم`) : null, off.length ? h("li", { class: "err" }, `⛔ ${off.length} وظيفة منصتها معطّلة للتقديم — ما راح تُقدَّم (فعّلها من اللوحة اليمنى)`) : null),
      !finalIds.length ? h("p", { class: "err" }, "ما فيه شي قابل للتقديم في هذا الاختيار — فعّل المنصة من اللوحة اليمنى.") : null,
      h("div", { class: "hint" }, limitsText(P)),
      !gm.connected && sel.some((j) => j.emails?.length) ? h("p", { class: "hint" }, "بعض الوظائف فيها إيميل لكن Gmail غير مربوط — ستُقدَّم عبر الموقع إن أمكن.") : null,
      h("p", {}, "ستفتح الإضافة كل وظيفة في تبويب خلفي، تعبّي النموذج من بياناتك وإجاباتك المحفوظة، وترسل الطلب نيابةً عنك بحسابك المسجّل دخوله. أي شي ما قدرت تجاوب عليه (سؤال جديد، رمز تحقق، كابتشا، تسجيل دخول) توقف عنده وتضعه تحت «تحتاج منك» بدل ما تخمّن."),
      h("div", { class: "hint", style: "background:var(--maybe-bg);color:var(--maybe);padding:10px 12px;border-radius:12px;margin:8px 0" }, `تنبيه: بعض المنصات (خصوصاً LinkedIn) تمنع التقديم الآلي في شروطها وقد تقيّد الحساب. لذلك نترك 20–55 ثانية بين الطلبات ونتوقف عند ${Math.min(+P.dailyCap || HA.plan.SITE_MAX, HA.plan.SITE_MAX)} طلبات لكل موقع في اليوم. تأكد أنك مسجّل دخولك في المنصات.`),
      nm ? h("div", { class: "warn" }, "⚠ الاسم في سيرتك ما يطابق الاسم في البرنامج — التقديم باسمين مختلفين قد يسبب رفض الطلب.") : null,
      nameAg ? h("label", { class: "row", for: "nameAg", style: "cursor:pointer;margin:8px 0" }, nameAg, h("span", {}, "أتحمّل مسؤولية التقديم مع اختلاف الاسم")) : null,
      h("label", { class: "row", for: "ag", style: "cursor:pointer;margin:8px 0" }, agree, h("b", {}, "أوافق أن تقدّم الإضافة على هذه الوظائف نيابةً عني")),
      h("div", { class: "row space", style: "margin-top:12px" }, h("button", { class: "btn", onclick: () => close() }, "إلغاء"), go)));
  }


  /* ---------- «الأتمتة التفصيلية»: the person picks sites / jobs / recruiters; job applications (LinkedIn + sites + Gmail) and messages to recruiters start TOGETHER, and the agent follows what the scripts cannot finish ---------- */
  async function startAllModal(opts = {}) {
    const O = () => (S.settings.outreach = HA.outreach.cfg(S.settings.outreach));
    const [jobsAll, apps, gm, recMap] = [await HA.store.get("jobs", {}), await HA.store.get("apps", {}), await send({ type: "gmail:status" }).catch(() => ({ connected: false })), await HA.store.get("recruiters", {})];
    S.gm = gm;
    const P = { ...PACE_DEFAULTS, ...(S.settings.apply || {}) }, en = enabled(), recs = Object.values(recMap), day0 = new Date().setHours(0, 0, 0, 0);
    const anyPriority = recs.some((r) => PR(r) < 99);
    const o0 = O(), sf = (o0.start = { industry: "all", priorityOnly: anyPriority, perCompany: true, ...(o0.start || {}) });   // (two O() calls in one expression put «start» on a copy that was never saved)
    if (!anyPriority) sf.priorityOnly = false;
    /* 1) jobs */
    const left = 1e6;          // the daily limit is per site now (HA.plan.limitBySite below)
    /* what can be applied to = every fitting job not applied yet; WHICH of them is the person's choice: the ones ticked in the jobs list (or ticked here), otherwise the best matches (7+) */
    const doneKeys = HA.plan.appliedKeys(apps, jobsAll), seenKeys = new Set();
    const eligibleJobs = Object.values(jobsAll).filter((j) => fits(j) && !APPLIED_ST.includes(apps[j.id]?.status) && !applyOff(j)).sort((a, b) => b.score - a.score).filter((j) => { const k = HA.plan.dupKey(j); if (!k) return true; if (doneKeys.has(k) || seenKeys.has(k)) return false; seenKeys.add(k); return true; });
    const fromTicks = SEL.size > 0;
    const selJ = new Set(fromTicks ? eligibleJobs.filter((j) => SEL.has(j.id)).map((j) => j.id) : HA.plan.limitBySite(eligibleJobs.filter((j) => j.score >= 7), apps, P).map((j) => j.id));
    let jobList = [];
    const siteOff = new Set(), aiOk = HA.ai.ready({ ...HA.ai.DEFAULTS, ...(S.settings.ai || {}) }), AG = S.settings.agent || {}, AU = S.settings.auto || {};
    /* the search: ON by default (that is what «ابحث في LinkedIn» means) unless the person ticked specific jobs himself; the sites listed are the ones in his goals that are switched on, plus any site that already has jobs */
    const searchOn = h("input", { type: "checkbox", id: "saSearch", checked: !fromTicks || undefined }), widenOn = h("input", { type: "checkbox", id: "saWiden", checked: AU.widen !== false || undefined }), generalOn = h("input", { type: "checkbox", id: "saGeneral", checked: AU.general === true || undefined }), tailorOn = h("input", { type: "checkbox", id: "saTailor", checked: AU.tailorCv !== false || undefined, disabled: !aiOk || undefined });
    const platIds = HA.PLATFORMS.filter((x) => ((S.goals.platforms || []).includes(x.id) || x.id === "linkedin") && en[x.id] !== false).map((x) => x.id);   // LinkedIn is always offered (ticked) while its account is switched on — the person unticks it if he does not want it
    const agentOn = h("input", { type: "checkbox", id: "saAgent", checked: aiOk || undefined, disabled: !aiOk || undefined }), regOn = h("input", { type: "checkbox", id: "saReg", checked: AG.register || undefined, disabled: !aiOk || undefined });
    const recalcJobs = () => { jobList = HA.plan.limitBySite(eligibleJobs.filter((j) => selJ.has(j.id) && !siteOff.has(j.source)), apps, P); };
    recalcJobs();
    const lanes = () => { const c = {}; for (const j of jobList) { const k = j.emails?.length && gm.connected && en.gmail && P.preferEmail ? "Gmail" : PNAME[j.source] || j.source; c[k] = (c[k] || 0) + 1; } return c; };
    const openSt = {}, scrollSt = {}; let jobsTouched = false;
    /* a tick-list the person can open to choose exactly who/what goes (nothing outside it is touched) */
    const pickBox = (key, rows, checkedIds, onToggle, total, buttons) => {
      const d = h("details", { class: "how", id: "pickbox-" + key, open: openSt[key] || undefined, style: "margin-top:8px" },
        h("summary", {}, `اختر بنفسك (${checkedIds.size} من ${total})`),
        h("div", { class: "row", style: "gap:6px;margin:6px 0" }, buttons.map(([t, fn, id]) => h("button", { type: "button", class: "btn sm", id: id || undefined, onclick: fn }, t))),
        h("div", { "data-scroll": key, style: "max-height:220px;overflow:auto;border:1px solid var(--line);border-radius:10px;padding:4px 10px" },
          rows.map((r) => { const c = h("input", { type: "checkbox", id: `pk-${key}-${r.id}`, checked: checkedIds.has(r.id) || undefined, style: "width:18px;height:18px;min-height:0;flex:none" }); c.addEventListener("change", () => onToggle(r.id, c.checked)); return h("label", { class: "row", for: c.id, style: "gap:8px;cursor:pointer;margin:3px 0;flex-wrap:nowrap;align-items:center" }, c, h("span", { style: "min-width:0;overflow-wrap:anywhere" }, r.text)); })));
      d.addEventListener("toggle", () => { openSt[key] = d.open; });
      return d;
    };
    /* 2+3) recruiters: the saved message; everybody gets their OWN name and company */
    /* the ones ticked in the «المسؤولون» tab (if any) are the choice; otherwise the filters below pick them */
    const selR = { email: RV.sel.size ? new Set(RV.sel) : null, li: RV.sel.size ? new Set(RV.sel) : null };
    const usableRec = (ch, r) => (ch === "email" ? r.email && r.st?.email !== "sent" : r.linkedin && !["sent", "requested"].includes(r.st?.li));
    const baseOf = (ch) => recs.filter((r) => usableRec(ch, r)).sort((a, b) => PR(a) - PR(b) || (a.company || "").localeCompare(b.company || ""));
    const autoOf = (ch) => { let ids = baseOf(ch).filter((r) => (sf.industry === "all" || r.industry === sf.industry) && (!sf.priorityOnly || PR(r) < 99)).map((r) => r.id); const n = ids.length; if (sf.perCompany) ids = HA.outreach.limitPerCompany(ids, recMap, 1); return { ids, n }; };
    const pick = (ch) => {
      const base = baseOf(ch), explicit = !!selR[ch];
      const au = explicit ? null : autoOf(ch), ids0 = explicit ? base.map((r) => r.id).filter((id) => selR[ch].has(id)) : au.ids;
      const used = recs.filter((r) => (ch === "email" ? r.st?.email === "sent" && r.st.emailAt >= day0 : ["sent", "requested"].includes(r.st?.li) && r.st.liAt >= day0)).length;
      const room = Math.max(0, O()[ch].dailyCap - used);
      return { ids: ids0.slice(0, room), eligible: explicit ? ids0.length : au.n, room, used, explicit, base };
    };
    const sample = (ch, ids) => ids.slice(0, 3).map((id) => { const r = recMap[id], m = HA.outreach.build(ch, r, S.profile, S.goals, O()), t = ch === "li" ? m.text : m.body, g = String(r.name || "").split(/\s+/)[0]; const line = t.split("\n").find((l) => g && l.includes(g)) || t.split("\n").find((l) => l.trim()) || ""; return { r, line: line.trim().slice(0, 90) }; });
    const on = { jobs: jobList.length > 0, email: false, li: false }, ack = { email: false, li: false };
    const nm = nameChk().status === "mismatch" && !nameAcked();
    const agree = h("input", { type: "checkbox", id: "saAgree" }), nameAg = nm ? h("input", { type: "checkbox", id: "saName" }) : null;
    const box = h("div"), go = h("button", { class: "btn p", id: "saGo", disabled: true }, opts.pickOnly ? "✔ اعتمد الاختيار" : "ابدأ الأتمتة التفصيلية");
    const industries = (() => { const c = {}; recs.forEach((r) => { if (r.industry) c[r.industry] = (c[r.industry] || 0) + 1; }); return Object.entries(c).sort((a, b) => b[1] - a[1]); })();
    const liOff = en.linkedin === false || S.settings.apply?.liMessages === false;
    on.email = recs.some((r) => r.email) && gm.connected; on.li = recs.some((r) => r.linkedin) && !liOff;
    /* «same as last time»: the choices saved when «ابدأ» was pressed come back (the person only changes what he wants) */
    const R = opts.restore;
    if (R) {
      if (R.on) { on.email = !!R.on.email && recs.some((r) => r.email) && gm.connected; on.li = !!R.on.li && recs.some((r) => r.linkedin) && !liOff; if (R.on.jobs === false) on.jobs = false; }
      for (const x of R.siteOff || []) siteOff.add(x);
      recalcJobs(); if (R.on?.jobs !== false) on.jobs = jobList.length > 0;
      if (typeof R.search === "boolean") searchOn.checked = R.search;
      if (aiOk && typeof R.agent === "boolean") agentOn.checked = R.agent;
      agree.checked = !!R.agree;
    }
    const chk = (id, checked, onchange, text, dis) => { const c = h("input", { type: "checkbox", id, checked: checked || undefined, disabled: dis || undefined }); c.addEventListener("change", () => onchange(c.checked)); return h("label", { class: "row", for: id, style: "gap:8px;cursor:pointer;margin:2px 0" }, c, h("span", {}, text)); };
    const chk2 = (id, input, title, hint) => h("label", { class: "row", for: id, style: "gap:8px;cursor:pointer;margin:2px 0;align-items:flex-start;flex-wrap:nowrap" }, h("span", { style: "flex:none;margin-top:2px" }, input), h("span", {}, title, h("div", { class: "hint", style: "margin:2px 0 0" }, hint)));
    const AUTO_REG = () => HA.autoui.registerRow(regOn, "saReg");
    const modeRad = (ch, v, t) => { const r = h("input", { type: "radio", name: "samode-" + ch, checked: O()[ch].mode === v || undefined }); r.addEventListener("change", async () => { O()[ch].mode = v; await saveSettings(); draw(); }); return h("label", { class: "row", style: "gap:6px;cursor:pointer;margin:2px 0" }, r, t); };
    function gate() {
      const any = on.jobs || on.email || on.li || searchOn.checked, pe = pick("email"), pl = pick("li");
      const needAck = (on.email && guardOf("email", pe.ids) && !ack.email) || (on.li && guardOf("li", pl.ids) && !ack.li);
      go.disabled = !any || !agree.checked || (nameAg && !nameAg.checked) || needAck || (on.jobs && !searchOn.checked && !jobList.length) || (on.email && !pe.ids.length) || (on.li && !pl.ids.length);
    }
    const guardOf = (ch, ids) => (ids.length >= 2 ? HA.outreach.guard(ch, ids.map((i) => recMap[i]), S.profile, S.goals, O()) : "");
    function recRow(ch, title, icon) {
      const pk = pick(ch), g = guardOf(ch, pk.ids), cantMail = ch === "email" ? !gm.connected : liOff;
      const ready = ch === "email" ? recs.some((r) => r.email) : recs.some((r) => r.linkedin);
      return h("div", { class: "card", style: "margin:8px 0;padding:12px" },
        chk("sa-" + ch, on[ch], (v) => { on[ch] = v; draw(); }, h("b", {}, `${icon} ${title} — ${pk.ids.length} مسؤول`), cantMail || !ready || !pk.ids.length),
        cantMail ? h("div", { class: "hint err" }, ch === "email" ? "اربط Gmail أولاً من اللوحة اليمين." : "مراسلة LinkedIn متوقفة — فعّل LinkedIn و«راسل مسؤولي التوظيف» من الحسابات في اللوحة اليمين.") : !ready ? h("div", { class: "hint" }, "ما فيه مسؤولين — من تبويب «المسؤولون».") : !pk.ids.length ? h("div", { class: "hint" }, pk.room ? "ما فيه مسؤولين بهذا الفرز." : `وصلت الحد اليومي (${O()[ch].dailyCap}) — كمّل بكرة.`) : h("div", { class: "hint" }, `${pk.eligible} مسؤول مطابق — اليوم نرسل ${pk.ids.length} (الحد اليومي ${O()[ch].dailyCap}${pk.used ? `، أُرسل ${pk.used}` : ""}).`),
        !cantMail && ready && pk.base.length ? h("div", { style: "margin-top:6px" },
          h("div", { class: "hint", id: "saWho-" + ch, style: "margin:4px 0" }, pk.explicit ? `نراسل اللي حدّدتهم بس (${pk.ids.length}) — الفرز و«مسؤول لكل جهة» ما يطبّق عليهم.` : "اخترناهم من الفرز اللي فوق — تقدر تحدد بأسمائهم من «اختر بنفسك»."),
          pickBox(ch, pk.base.slice(0, 150).map((r) => ({ id: r.id, text: `${r.name || r.email}${r.company ? " — " + r.company : ""}${PR(r) < 99 ? " 🥇" : ""}` })), new Set(pk.ids), (id, v) => { if (!selR[ch]) selR[ch] = new Set(pk.ids); v ? selR[ch].add(id) : selR[ch].delete(id); draw(); }, pk.base.length, [
            ["الكل", () => { selR[ch] = new Set(pk.base.map((r) => r.id)); draw(); }, "pkAll-" + ch], ["ولا واحد", () => { selR[ch] = new Set(); draw(); }, "pkNone-" + ch], ["رجّع الفرز التلقائي", () => { selR[ch] = null; draw(); }, "pkAuto-" + ch]])) : null,
        on[ch] && pk.ids.length ? h("div", { style: "margin-top:6px" },
          h("div", { class: "hint", style: "margin:0 0 4px" }, "كل واحد يوصله اسمه وشركته هو (أمثلة):"),
          h("ul", { class: "hint", style: "margin:0;padding-inline-start:18px", id: "sample-" + ch }, sample(ch, pk.ids).map((x) => h("li", {}, h("b", {}, x.r.name), " — " + (HA.isArabic(HA.outreach.current(O(), ch).text || HA.outreach.current(O(), ch).body || "") && x.r.companyAr ? x.r.companyAr : x.r.company) + " ← «" + x.line + "»"))),
          g ? h("div", { class: "warn", style: "margin-top:6px" }, g, chk("ack-" + ch, ack[ch], (v) => { ack[ch] = v; gate(); }, "أكّد: أبي نفس النص يروح للكل")) : null,
          h("div", { class: "row", style: "gap:14px;margin-top:6px" }, ch === "email" ? [modeRad("email", "review", "يدوي (أراجع كل رسالة)"), modeRad("email", "direct", "تلقائي (نرسل بفاصل)")] : [modeRad("li", "review", "يدوي (أنت تضغط إرسال)"), modeRad("li", "auto", "تلقائي (نضغط إرسال)")])) : null);
    }
    function draw() {
      box.querySelectorAll("[data-scroll]").forEach((e) => { scrollSt[e.dataset.scroll] = e.scrollTop; });
      box.replaceChildren(
        h("p", { class: "hint", style: "margin-top:0" }, "كل اللي تفعّله تحت يشتغل في نفس الوقت (كل موقع وكل قناة بمسار مستقل وبحدّه وفاصله). المراجعات اللي تحتاج منك تطلع وحدة وحدة."),
        h("div", { class: "card", id: "saModeCard", style: "margin:8px 0;padding:12px" }, h("b", {}, "طريقة الاشتغال"), h("div", { style: "margin-top:6px" }, HA.autoui.modeToggle(S.settings.auto?.runMode, { id: "saRunMode", onChange: (m) => { S.settings.auto = { ...(S.settings.auto || {}), runMode: m }; } }), HA.autoui.controlToggle(S.settings.auto?.control, { id: "saControl", onChange: (c) => { S.settings.auto = { ...(S.settings.auto || {}), control: c }; if (c === "agent") S.settings.agent = { ...(S.settings.agent || {}), enabled: true, mode: "auto", askMode: false }; } }))),
        HA.autoui.orderBox(S.settings.auto || {}, { id: "saOrder" }),
        h("div", { class: "card", style: "margin:8px 0;padding:12px" },
          chk("sa-jobs", on.jobs, (v) => { on.jobs = v; gate(); }, h("b", {}, `🔎 التقديم على الوظائف — ${jobList.length} وظيفة`), !jobList.length),
          jobList.length ? h("div", { class: "row", style: "gap:6px;margin-top:6px" }, Object.entries(lanes()).map(([k, n]) => h("span", { class: "tag gray" }, `${k} ${n}`))) : h("div", { class: "hint" }, !left ? "وصلت الحد اليومي للتقديم." : eligibleJobs.length ? "ما حدّدت أي وظيفة — افتح «اختر بنفسك» وعلّم اللي تبي." : "ما فيه وظائف مطابقة — شغّل البحث."),
          eligibleJobs.length && selJ.size ? h("div", { class: "hint", id: "saJobsNote", style: "margin-top:4px" }, jobsTouched || fromTicks ? `نقدّم على اللي حدّدته بس (${selJ.size}) — مو على كل الوظائف.` : "ما حدّدت وظائف في القائمة، فاخترنا أفضل المطابقات (7+). تقدر تغيّر الاختيار هنا.") : null,
          (() => { const held = [...selJ].filter((id) => !jobList.some((j) => j.id === id)).length; return held ? h("div", { class: "hint err" }, `${held} من المحدد وصل موقعها حدّه اليومي — تتأجل لبكرة (تغيّر الحد من «الحد اليومي لكل موقع» في لوحة التحكم).`) : null; })(),
          eligibleJobs.length ? pickBox("jobs", eligibleJobs.slice(0, 150).map((j) => ({ id: j.id, text: `${j.title}${j.company ? " — " + j.company : ""} · ${PNAME[j.source] || j.source} · ${j.score}/10` })), selJ, (id, v) => { jobsTouched = true; const had = jobList.length > 0; v ? selJ.add(id) : selJ.delete(id); recalcJobs(); if (!had && jobList.length) on.jobs = true; draw(); }, eligibleJobs.length, [
            ["الكل", () => { jobsTouched = true; eligibleJobs.forEach((j) => selJ.add(j.id)); recalcJobs(); on.jobs = jobList.length > 0; draw(); }, "pkAllJobs"], ["ولا واحد", () => { jobsTouched = true; selJ.clear(); recalcJobs(); on.jobs = false; draw(); }, "pkNoneJobs"],
            ["الأفضل (7+)", () => { jobsTouched = true; selJ.clear(); eligibleJobs.filter((j) => j.score >= 7).forEach((j) => selJ.add(j.id)); recalcJobs(); on.jobs = jobList.length > 0; draw(); }, "pkBestJobs"]]) : null,
          jobList.length ? h("div", { class: "hint", style: "margin-top:4px" }, `LinkedIn وبيات وجدارات وغيرها + الإيميل: كل موقع بمساره. ${limitsText(P)}`) : null,
          null),
        (() => {
          const by = {}; eligibleJobs.filter((j) => selJ.has(j.id)).forEach((j) => (by[j.source] = (by[j.source] || 0) + 1));
          const ids = [...new Set([...platIds, ...Object.keys(by)])].filter((x) => PNAME[x]);
          const sitesNow = ids.filter((x) => !siteOff.has(x));
          return h("div", { class: "card", id: "saSites", style: "margin:8px 0;padding:12px" }, h("b", {}, "🌐 المواقع اللي نشتغل عليها"),
            h("div", { class: "hint", style: "margin:2px 0 6px" }, "شيل علامة أي موقع ما تبي نبحث أو نقدّم فيه الحين."),
            ids.length ? h("div", { class: "row", style: "gap:14px" }, ids.map((src) => chk("site-" + src, !siteOff.has(src), (v) => { v ? siteOff.delete(src) : siteOff.add(src); recalcJobs(); on.jobs = jobList.length > 0 || on.jobs; draw(); }, `${PNAME[src] || src} (${by[src] || 0})`)))
              : h("div", { class: "hint err" }, "ما اخترت مواقع في أهدافك — اختر موقع من «الأهداف» أو من الحسابات."),
            h("div", { style: "margin-top:8px;border-top:1px dashed var(--line);padding-top:8px" },
              chk2("saSearch", searchOn, h("b", {}, "🔎 ابحث عن وظائف جديدة في المواقع المحددة"), sitesNow.length ? `نبحث في ${sitesNow.map((x) => PNAME[x]).join("، ")} بأهدافك المحفوظة، وبعدها نقدّم على أفضل المطابقات${selJ.size ? " + اللي حدّدته" : ""}.` : "حدّد موقع واحد على الأقل."),
              chk2("saWiden", widenOn, h("b", {}, "🧭 لو ما طلعت وظائف: عدّل الفلتر والأهداف تلقائياً"), "يطلع لك تنبيه ويعطيك 5 ثواني (تلغي أو تطبّق الحين)، وبعدها يوسّع خطوة خطوة: المستوى ← تخصصك ← مجال سيرتك ← المكان ← المستوى الأعلى ← كل الوظائف ← حد التطابق، ويعيد البحث. وتقدر ترجّع هدفك الأصلي بضغطة."),
              chk2("saGeneral", generalOn, h("b", {}, "🧰 لو ما لقينا في تخصصك: قدّم كمان على وظائف عامة ما تحتاج خبرة عالية"), "مثل الدعم الفني وخدمة العملاء وإدخال البيانات والمساعد الإداري والاستقبال والمبيعات — بمستوى خريج/مبتدئ، ونكيّف سيرتك لكل وظيفة. لو ما علّمتها نسألك وقتها (نعم/لا)."),
              h("div", { style: "margin-top:6px" }, h("b", {}, "📄 السيرة اللي ترسل"), cvChoice("saCv", tailorOn.checked && aiOk, (v) => { tailorOn.checked = v; }, aiOk)))); })(),
        h("div", { class: "card", id: "saAgentCard", style: "margin:8px 0;padding:12px" }, aiOk
          ? h("div", {}, chk2("saAgent", agentOn, h("b", {}, "🤖 الوكيل الذكي يتحكم بالمتصفح ويكمّل اللي ما يقدر السكربت يكمّله"), "موقع بعد موقع، وأنت ما تسوي شي. اللي يقدر عليه السكربت يخلص بدون الوكيل وبسرعة. يطلب صلاحية «كل المواقع» مرة وحدة."), AUTO_REG())
          : HA.autoui.aiNotice(HA.autoui.aiState(S.settings.ai), { id: "saAiNotice", why: "عشان يكمّل التقديم المتعثّر بنفسه (LinkedIn، مواقع الجهات) أضف مفتاح Claude من الإعدادات.", onFixed: async () => { S.settings = await HA.store.get("settings", {}); close(); startAllModal(); } })),
        h("div", { class: "card", style: "margin:8px 0;padding:12px" }, h("b", {}, "مين نراسل من المسؤولين؟"),
          h("div", { class: "grid g2", style: "margin-top:6px" },
            (() => { const sel = h("select", { id: "saIndustry", "aria-label": "المجال" }, h("option", { value: "all" }, "المجال: الكل"), industries.map(([v, n]) => h("option", { value: v, selected: sf.industry === v || undefined }, `${INDUSTRY_AR[v] || v} (${n})`))); sel.addEventListener("change", async () => { sf.industry = sel.value; await saveSettings(); draw(); }); return sel; })(),
            h("div", {}, chk("saPri", sf.priorityOnly, async (v) => { sf.priorityOnly = v; await saveSettings(); draw(); }, "أصحاب الأولوية فقط (🥇 أولى ← الأعلى)", !anyPriority), chk("saPer", sf.perCompany, async (v) => { sf.perCompany = v; await saveSettings(); draw(); }, "مسؤول واحد لكل جهة (ما نرسل لكل موظفي نفس الجهة)"))),
          h("div", { class: "hint", style: "margin-top:4px" }, "الرسالة هي اللي كتبتها في تبويب «المسؤولون» — ", h("a", { href: "#recruiters", onclick: () => { close(); } }, "عدّلها من هنا"))),
        recRow("email", "إيميل لمسؤولي التوظيف", "✉"),
        recRow("li", "رسائل LinkedIn لمسؤولي التوظيف", "💬"),
        on.li && O().li.mode === "auto" ? h("p", { class: "hint", style: "margin:6px 0" }, "⚠ LinkedIn يمنع الأتمتة في شروطه وقد يقيّد الحساب — الحد اليومي والفاصل بين الرسائل يقلّلون الخطر. تقدر تحوّلها «يدوي» أي وقت.") : null,
        nm ? h("div", { class: "warn" }, "⚠ الاسم في سيرتك ما يطابق الاسم في البرنامج.") : null,
        nameAg ? h("label", { class: "row", for: "saName", style: "cursor:pointer;margin:6px 0" }, nameAg, h("span", {}, "أتحمّل مسؤولية التقديم مع اختلاف الاسم")) : null,
        h("label", { class: "row", for: "saAgree", style: "cursor:pointer;margin:8px 0" }, agree, h("b", {}, "أوافق أن تقدّم الإضافة وترسل نيابةً عني")));
      box.querySelectorAll("[data-scroll]").forEach((e) => { e.scrollTop = scrollSt[e.dataset.scroll] || 0; });
      gate();
    }
    agree.addEventListener("change", gate); nameAg?.addEventListener("change", gate);
    go.addEventListener("click", async () => {
      await UI.busy(go, async () => {
        const pe = pick("email"), pl = pick("li"), payload = { type: "run:all" };
        const assist = S.settings.auto?.runMode === "assist", doSearch = searchOn.checked, dryRun = false;      // «Stop Before Final Submit» is a Live Debug option only
        const sitesSel = [...new Set([...platIds, ...eligibleJobs.map((j) => j.source)])].filter((x) => PNAME[x] && !siteOff.has(x));
        let agentGo = false; const wantAgent = S.settings.auto?.control === "agent" && aiOk;
        const wantExt = (S.settings.apply || {}).external !== false && (doSearch || on.jobs), wantAgt = aiOk && (agentOn.checked || wantAgent);
        let okAll = false;        // «all sites»: one question covers both the company-site script and the smart agent (it must be asked from this click)
        const wantTrusted = (S.settings.apply || {}).trusted !== false && (doSearch || on.jobs);
        if (!opts.pickOnly && (wantExt || wantAgt || wantTrusted)) {
          try { okAll = await ext.permissions.request({ origins: ["*://*/*"], ...(wantTrusted ? { permissions: ["debugger"] } : {}) }); } catch { okAll = false; }
          if (!okAll && wantTrusted) { try { okAll = await ext.permissions.request({ origins: ["*://*/*"] }); } catch { okAll = false; } }       // refused together → ask for «all sites» alone (the real-click helper stays off)
        }
        if (!opts.pickOnly && wantExt && !okAll) UI.toast("ما أعطيت صلاحية «كل المواقع» — روابط مواقع الشركات ما بنفتحها بالسكربت (تطلع لك للتقديم اليدوي)", 6000);
        if (wantAgt && !opts.pickOnly) {
          const okp = okAll;
          if (okp) { agentGo = true; S.settings.agent = { ...(S.settings.agent || {}), enabled: true, mode: "auto", askMode: false, register: regOn.checked }; }
          else UI.toast("ما أعطيت صلاحية «كل المواقع» — نكمّل بدون الوكيل", 6000);
        }
        if (!opts.pickOnly && assist && !agentGo) UI.toast("«مع تدخل» يحتاج الوكيل الذكي عشان يجهّز مواقع التقديم — بدونه الإيميلات ورسائل LinkedIn بس تطلع لك للمراجعة، ومواقع التقديم تنحفظ في «طلباتي».", 8000);
        S.settings.auto = { ...(S.settings.auto || {}), widen: widenOn.checked, general: generalOn.checked, tailorCv: tailorOn.checked && aiOk };
        /* with a search the engine does the applying (after the search, the filter widening and the pick); without one the ticked jobs start right here */
        if (!doSearch && on.jobs && jobList.length) payload.jobs = { ids: jobList.map((j) => j.id), dryRun, assist, tailor: tailorOn.checked && aiOk, agentFirst: wantAgent && agentGo };
        if (on.email && pe.ids.length) payload.email = { ids: pe.ids, mode: assist ? "review" : O().email.mode, perCompany: sf.perCompany && !pe.explicit ? 1 : 0, ackGeneric: ack.email };
        if (on.li && pl.ids.length) payload.li = { ids: pl.ids, mode: assist || O().li.mode !== "auto" ? "review" : "auto", perCompany: sf.perCompany && !pl.explicit ? 1 : 0, ackGeneric: ack.li };
        const ORD = HA.plan.ORDER_ON(S.settings.auto || {}).map((k) => (HA.plan.CHANNELS.find((c) => c[0] === k) || [k, k])[1].replace(/ \(.*\)$/, ""));
        S.settings.auto.lastCustom = { at: Date.now(), on: { ...on }, siteOff: [...siteOff], search: doSearch, dry: dryRun, agent: agentOn.checked, agree: true,
          lines: [`المواقع: ${sitesSel.map((x) => PNAME[x]).join("، ") || "—"}${doSearch ? " — مع بحث جديد" : ""}`, on.jobs || doSearch ? `التقديم على الوظائف: نعم${dryRun ? " (تجربة قبل الإرسال)" : ""}` : "التقديم على الوظائف: لا",
            `مراسلة المسؤولين: ${[on.email ? "إيميل" : "", on.li ? "LinkedIn" : ""].filter(Boolean).join(" + ") || "لا"}`,
            `طريقة الاشتغال: ${assist ? "🖐 مع تدخل وتعديل" : "⚡ بدون تدخل"} • ${S.settings.auto?.control === "agent" ? "🖱 تحكم كامل بالمتصفح" : "🧩 التحكم البسيط"}`,
            `الترتيب: ${S.settings.auto?.flow === "parallel" ? "⚡ دفعة وحدة" : "🚶 طابور"} — ${ORD.join(" ← ")}`,
            `لو ما طلعت وظائف: ${widenOn.checked ? "نوسّع الفلتر" : "ما نوسّع"}${generalOn.checked ? " + وظائف عامة" : ""} • تكييف السيرة: ${tailorOn.checked && aiOk ? "نعم" : "لا"}`] };
        await saveSettings();
        if (opts.pickOnly) { close(); UI.toast("اعتمدنا اختيارك ✔ — اضغط «تمام — ابدأ» لما تكون جاهز", 4500); return startHub("custom"); }       // the only start button is «تمام — ابدأ» in the start box
        let r; try { r = await send(payload); } catch (e) { return UI.toast(e.message, 7000); }
        const row = (ok, t) => h("li", { class: ok ? "ok" : "err" }, (ok ? "✔ " : "✘ ") + t);
        const lines = [];
        if (payload.jobs) lines.push(row(r.jobs?.ok, r.jobs?.ok ? `التقديم على ${payload.jobs.ids.length} وظيفة بدأ (كل موقع بمساره)${assist ? " — مع تدخلك" : ""}` : `الوظائف: ${r.jobs?.error}`));
        if (payload.email) lines.push(row(r.email?.ok, r.email?.ok ? (r.email.mode === "review" ? `جهّزنا ${r.email.queued} رسالة إيميل للمراجعة — تطلع لك وحدة وحدة` : `إيميل المسؤولين بدأ (${r.email.queued})`) : `إيميل المسؤولين: ${r.email?.error}`));
        if (payload.li) lines.push(row(r.li?.ok, r.li?.ok ? `LinkedIn للمسؤولين بدأ (${r.li.queued}) — ${r.li.mode === "auto" ? "تلقائي" : "يدوي"}` : `LinkedIn للمسؤولين: ${r.li?.error}`));
        if (doSearch || r.jobs?.ok || r.email?.ok || r.li?.ok) {
          try {
            const f = await send({ type: "auto:follow", jobIds: on.jobs ? jobList.map((j) => j.id) : [], agent: agentGo, search: doSearch, sites: doSearch ? sitesSel : [], runMode: assist ? "assist" : "hands", control: wantAgent && agentGo ? "agent" : "script", tailor: tailorOn.checked && aiOk, dryRun });
            if (doSearch) lines.push(row(!f.busy, f.busy ? "الأتمتة شغّالة الحين — أوقفها أول" : `نبحث في ${sitesSel.map((x) => PNAME[x]).join("، ")} ثم نقدّم${widenOn.checked ? " (ولو ما طلعت وظائف نوسّع الفلتر بعد تنبيه 5 ثواني)" : ""}`));
            if (agentGo) lines.push(row(true, assist ? "الوكيل الذكي يجهّز الطلبات ويوقف قبل الإرسال عشان تراجعها" : "الوكيل الذكي يتابع ويكمّل المتعثّر موقع بعد موقع"));
          } catch (e) { if (doSearch) lines.push(row(false, "البحث: " + e.message)); }
        }
        box.replaceChildren(h("h3", { style: "margin-top:0" }, "بدأنا"), h("ul", { class: "tips", id: "saResult" }, lines), h("p", { class: "hint" }, "تقدر تتابع من اللوحة اليمين، وتوقف الكل بزر «إيقاف الكل»."), h("div", { class: "row", style: "margin-top:10px" }, h("button", { class: "btn p", onclick: () => close() }, "تمام")));
        go.hidden = true; footer.hidden = true; S.refreshJobs?.(); drawSide();
        if (lines.length && lines.every((l) => l.className === "ok")) { close(); UI.toast("بدأنا ✔ — تابع من اللوحة اليمين، وتوقف الكل بزر «إيقاف»", 5000); }          // confirmed in the start box already: no second «بدأنا / تمام» step
      });
    });
    const footer = h("div", { class: "row space", style: "margin-top:12px" }, go, h("button", { class: "btn", onclick: () => close() }, "إلغاء"));       // «إلغاء» + «ابدأ» only BEFORE it starts — once started only the progress and «تمام» remain
    const close = UI.modal("الأتمتة التفصيلية", h("div", {}, box, footer));
    draw();
    if (opts.autoGo) {                       // «▶ ابدأ» in the summary starts right away: the form stays out of sight (it only comes back if something changed since last time)
      box.hidden = true; footer.hidden = true; const wait = h("p", { class: "hint", id: "saStarting" }, "نبدأ الأتمتة…"); box.before(wait);
      const back = () => { wait.remove(); box.hidden = false; footer.hidden = false; };
      if (!go.disabled) { go.click(); const t0 = Date.now(), iv = setInterval(() => { if (box.querySelector("#saResult")) { clearInterval(iv); wait.remove(); box.hidden = false; } else if (Date.now() - t0 > 20000) { clearInterval(iv); back(); } }, 250); }
      else { back(); UI.toast("فيه شي تغيّر من آخر مرة (مثلاً ما بقي وظائف أو مسؤولين) — راجع الاختيارات واضغط «ابدأ».", 7000); }
    }
  }
  /* «🎛 الأتمتة التفصيلية»: the first time the full form; after that the last choices with «▶ ابدأ» / «✎ عدّل» */
  function customStart() {
    const L = S.settings.auto?.lastCustom;
    if (!L) return startAllModal();
    HA.autoui.summary("الأتمتة التفصيلية", L.lines || [], { id: "customSummary", startText: "▶ ابدأ الأتمتة التفصيلية", onStart: () => startAllModal({ restore: L, autoGo: true }), onEdit: () => startAllModal({ restore: L }) });
  }

  /* ---------- e-mail composer ---------- */
  async function openCompose(id) {
    const jobs = await HA.store.get("jobs", {}), job = jobs[id];
    if (!job) return UI.toast("الوظيفة غير موجودة.");
    const gm = await send({ type: "gmail:status" }).catch(() => ({ connected: false }));
    const to = h("input", { type: "email", dir: "ltr", value: job.emails?.[0] || "" }), subj = h("input", { type: "text" }), body = h("textarea", { style: "min-height:240px" });
    let draftDate = "";
    const note = h("div", { class: "hint" }, "نجهّز المسودة…"), sendBtn = h("button", { class: "btn p", disabled: true }, "إرسال من Gmail");
    const close = UI.modal("التقديم بالإيميل — " + job.title, h("div", {},
      !gm.connected ? h("p", { class: "err" }, "Gmail غير مربوط. اربطه من الإعدادات أولاً.") : null,
      UI.field("إلى", to), UI.field("الموضوع", subj), UI.field("نص الرسالة", body), h("div", { class: "hint" }, `المرفق: ${S.cv?.name || "—"} • من: ${gm.email || S.profile.email || "—"}`), note,
      h("div", { class: "row space", style: "margin-top:12px" }, h("button", { class: "btn", onclick: () => close() }, "إلغاء"), sendBtn)));
    try { const d = await send({ type: "mail:draft", id }); if (!to.value) to.value = d.to || ""; subj.value = d.subject; body.value = d.body; draftDate = d.date || ""; note.textContent = d.by === "ai" ? "المسودة كتبها المساعد الذكي — راجعها قبل الإرسال." : "هذا قالب جاهز — عدّله قبل الإرسال."; sendBtn.disabled = !gm.connected; }
    catch (e) { note.textContent = e.message; note.className = "hint err"; }
    sendBtn.addEventListener("click", async () => {
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to.value.trim())) return UI.toast("إيميل المستلم غير صحيح.");
      if (!subj.value.trim() || !body.value.trim()) return UI.toast("الموضوع والنص مطلوبان.");
      await UI.busy(sendBtn, async () => { sendBtn.textContent = "يرسل…"; try { await send({ type: "mail:send", id, to: to.value.trim(), subject: subj.value.trim(), body: body.value, draftDate }); close(); UI.toast("✔ أُرسل التقديم وسُجّل في طلباتي"); S.refreshJobs?.(); if (S.view === "apps") viewApps(); } catch (e) { note.textContent = e.message; note.className = "hint err"; } });
    });
  }

  /* jobs that stopped on application questions which the saved answers (the person's and the AI's) now cover */
  /* jobs that stopped because the program needs an answer from the person: a red number on «طلباتي» in the top bar, and a banner (with the missing questions) inside the list */
  const waitingOnMe = (apps) => Object.values(apps || {}).filter((a) => a && a.status === "needs_user" && (a.reason === "questions" || a.reason === "validation") && (a.questions || []).some((q) => q?.q));
  async function drawNavBadge() {
    try {
      const n = waitingOnMe(await HA.store.get("apps", {})).length, b = document.querySelector('#nav button[data-view="apps"]'); if (!b) return;
      b.querySelector(".nbadge")?.remove(); b.title = n ? `${n} وظيفة واقفة تنتظر إجابة منك` : "";
      if (n) b.append(h("span", { class: "nbadge", id: "navAppsBadge", role: "status", "aria-label": `${n} وظيفة تنتظر إجابتك` }, String(n)));
    } catch { /* */ }
  }
  ext.storage.onChanged.addListener((c, area) => { if (area === "local" && c.apps) { clearTimeout(drawNavBadge._t); drawNavBadge._t = setTimeout(drawNavBadge, 500); } });
  async function stalledOnQuestions(exceptId) {
    const A = await HA.getAnswers(), apps = await HA.store.get("apps", {});
    return Object.values(apps || {}).filter((a) => a && a.id !== exceptId && a.status === "needs_user" && (a.reason === "questions" || a.reason === "validation") && (a.questions || []).length && a.questions.every((q) => q?.q && HA.matchAnswer(q.q, A.custom))).map((a) => a.id);
  }
  /* a stopped application: say why, collect answers for unknown questions once, offer a retry */
  function needsBlock(r) {
    const why = REASON_AR[r.reason] || (r.status === "dry_run" ? "جهّزنا الطلب ووقفنا قبل الإرسال (تجربة). إذا النتيجة تمام، قدّم بدون تجربة." : r.reason || "");
    const qs = (r.questions || []).filter((q) => q?.q);
    const rows = qs.map((q) => { const inp = h("input", { type: "text", placeholder: q.options?.length ? "اختر: " + q.options.join(" / ") : "إجابتك", style: "flex:1;min-width:160px" }); return { q, inp, el: h("div", { class: "row", style: "margin:6px 0" }, h("span", { style: "flex:1;min-width:180px" }, q.q), inp) }; });
    const retry = h("button", { class: "btn sm p", onclick: async (e) => {
      await UI.busy(e.target, async () => {
        const A = { ...HA.ANSWER_DEFAULTS, ...(S.settings.answers || {}) }; A.custom = [...(A.custom || [])];
        for (const x of rows) if (x.inp.value.trim()) A.custom.push({ k: x.q.q.replace(/\s+/g, " ").slice(0, 160), a: x.inp.value.trim() });
        S.settings.answers = A; await saveSettings();
        const n = (await stalledOnQuestions(r.id)).length;          // the same answers may now cover other stopped jobs — they are only retried when YOU press «أعد محاولة الوظايف الموقوفة» in «إجاباتي الجاهزة»
        try { await send({ type: "apply:start", ids: [r.id], dryRun: false }); UI.toast(n ? `حفظنا إجاباتك وأعدنا المحاولة على هالوظيفة. فيه ${n} وظيفة ثانية وقفت على نفس الأسئلة — تعيدها من «إجاباتي الجاهزة» وقت ما تبي` : "حفظنا إجاباتك وأعدنا المحاولة", 7000); location.hash = "jobs"; } catch (er) { UI.toast(er.message, 6000); }
      });
    } }, rows.length ? "احفظ الإجابات وأعد المحاولة" : "أعد المحاولة");
    return h("div", { style: "margin-top:10px;padding-top:10px;border-top:1px dashed var(--line)" }, why ? h("p", { style: "margin:0 0 6px" }, why) : null, ...rows.map((x) => x.el),
      h("div", { class: "row" }, r.link ? popLink(r.link, "افتح رابط التقديم الرسمي", "btn sm p") : null, r.url ? popLink(r.url, "افتح الوظيفة وأكمل بنفسك") : null, agentBtn(r.link || r.url, r.id, "btn sm p"), r.reason === "external" ? null : r.reason === "review" ? h("button", { class: "btn sm p", onclick: () => send({ type: "review:open" }) }, "افتح نافذة المراجعة") : r.reason === "gmail_draft" ? null : retry),
      r.trace?.length ? h("details", { class: "how" }, h("summary", {}, "تفاصيل ما صار (للتشخيص)"), h("pre", { style: "white-space:pre-wrap;font-size:12px;margin:6px 0 0" }, r.trace.join("\n"))) : null);
  }

  /* the saved tailored CVs (cvLib): download / edit / JSON Resume / delete */
  const saveBlob = (name, type, bytes) => { const a = h("a", { href: URL.createObjectURL(new Blob([bytes], { type })), download: name }); document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500); };
  const b64Bytes = (b64) => { const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };
  const dlTailored = async (id) => { const e = await HA.cvtailor.get(id); if (!e) return UI.toast("هذي النسخة انحذفت.", 4000); const f = HA.cvtailor.fileOf(e); saveBlob(f.name, f.type, b64Bytes(f.b64)); };
  const dlJsonResume = async (id) => { const e = await HA.cvtailor.get(id); if (!e) return UI.toast("هذي النسخة انحذفت.", 4000); saveBlob(`resume-${String(e.company || e.id).replace(/[^\p{L}\p{N}]+/gu, "-").slice(0, 30)}.json`, "application/json", new TextEncoder().encode(JSON.stringify(HA.cvtailor.jsonResume(e), null, 2))); };
  /* the editor: the person changes the headline, summary, skills and bullets of the copy by hand (his own words — we do not fact-check his edits); saving keeps it for that job and it is never regenerated over */
  async function openCvEditor(id, after) {
    const e = await HA.cvtailor.get(id); if (!e) return UI.toast("هذي النسخة انحذفت.", 4000);
    const lines = (a) => (a || []).join("\n"), d = e.doc;
    const headline = h("input", { id: "cve-headline", value: d.headline || "", maxlength: 140 }), summary = h("textarea", { id: "cve-summary", style: "min-height:90px" }, d.summary || ""), skills = h("textarea", { id: "cve-skills", style: "min-height:90px" }, lines(d.skills));
    const exps = (d.experience || []).map((x, i) => ({ x, ta: h("textarea", { id: "cve-b" + i, style: "min-height:90px" }, lines(x.bullets)) }));
    const save = h("button", { class: "btn p", id: "cve-save", onclick: async (ev) => { await UI.busy(ev.target, async () => {
      try { await HA.cvtailor.save(id, { headline: headline.value, summary: summary.value, skills: skills.value.split("\n"), experience: exps.map((q) => ({ bullets: q.ta.value.split("\n") })) }); close(); UI.toast("حفظنا تعديلاتك — هذي النسخة تُستخدم لهذي الوظيفة ولا تتغيّر من نفسها."); await after?.(); } catch (er) { UI.toast(er.message, 5000); }
    }); } }, "احفظ التعديلات");
    const close = UI.modal(`تعديل السيرة — ${e.jobTitle || ""}`, h("div", { id: "cvEditor" },
      h("p", { class: "hint", style: "margin-top:0" }, "هذي نسختك المعدّلة لهالوظيفة. عدّل اللي تبي — اللي تكتبه مسؤوليتك، فاكتب بس اللي هو حقيقي في خبرتك. سطر لكل مهارة / نقطة."),
      UI.field("العنوان المهني", headline), UI.field("الملخص", summary), UI.field("المهارات (سطر لكل مهارة)", skills),
      exps.map((q, i) => UI.field(`نقاط الخبرة ${i + 1}: ${[q.x.role, q.x.org].filter(Boolean).join(" — ")}`, q.ta)),
      h("div", { class: "row space", style: "margin-top:10px" }, h("button", { class: "btn", onclick: () => close() }, "إلغاء"), save)));
  }
  /* «كيّف سيرتي»: what was changed for this application and what the job asks that the CV does not show (never added) */
  function tailoredNote(r) {
    const t = r.tailored || {};
    return h("details", { class: "how", id: "tcv-" + r.id }, h("summary", {}, "✂ قدّمنا بسيرة مكيّفة لهذي الوظيفة"),
      h("div", { class: "hint", style: "margin:6px 0 0" }, "أعدنا ترتيب سيرتك وملخّصك بحسب الوظيفة من محتواها الحقيقي فقط — ما أضفنا خبرة ولا شهادة ولا مهارة ما عندك. سيرتك الأصلية ما تغيّرت، والنسخة محفوظة لك في «السيرة وATS ← سيري المعدّلة».", t.headline ? h("div", {}, "العنوان: " + t.headline) : null),
      t.gaps?.length ? h("div", { class: "warn", style: "margin:6px 0" }, "الوظيفة تطلب وما يظهر في سيرتك (ما أضفناه): " + t.gaps.join("، ")) : null,
      h("div", { class: "row", style: "gap:6px" }, h("button", { class: "btn sm", type: "button", onclick: () => dlTailored(r.id) }, "نزّل النسخة المكيّفة"), h("button", { class: "btn sm", type: "button", onclick: () => openCvEditor(r.id) }, "عدّلها")));
  }
  /* «سيري المعدّلة»: every tailored copy, saved for the person (part of the backup) */
  async function cvTailoredCard(after) {
    const L = await HA.cvtailor.list();
    const rows = L.map((e) => h("div", { class: "card", style: "margin:8px 0;padding:12px", id: "tcvRow-" + e.id },
      h("div", { class: "row space" }, h("div", { style: "min-width:0" }, h("b", {}, `${e.jobTitle || "وظيفة"}${e.company ? " — " + e.company : ""}`, e.edited ? h("span", { class: "tag good", style: "margin-inline-start:8px" }, "عدّلتها") : null),
        h("div", { class: "hint" }, `${UI.fmtDate(e.at)}${e.headline ? " • " + e.headline : ""}`), e.ats ? h("div", { class: "hint", id: "tcvAts-" + e.id }, `ATS (نفس فحص «السيرة وATS»): ${e.ats.total}/100${e.ats.base != null ? ` — الأصلية ${e.ats.base}` : ""}${e.ats.kw != null ? ` • كلمات الوظيفة ${e.ats.kw}%${e.ats.baseKw != null ? ` (الأصلية ${e.ats.baseKw}%)` : ""}` : ""}`) : null,
        e.gaps?.length ? h("div", { class: "hint" }, "الوظيفة تطلب وما يظهر في سيرتك: " + e.gaps.join("، ")) : null),
        h("div", { class: "row", style: "gap:6px;flex-wrap:wrap" }, h("button", { class: "btn sm p", onclick: () => openCvEditor(e.id, after) }, "عدّل"), h("button", { class: "btn sm", onclick: () => dlTailored(e.id) }, "نزّل Word"), h("button", { class: "btn sm", onclick: () => dlJsonResume(e.id) }, "JSON Resume"),
          h("button", { class: "btn sm danger", onclick: async () => { await HA.cvtailor.remove(e.id); await after?.(); } }, "احذف")))));
    return h("div", { class: "card", id: "cvTailored" }, h("h2", {}, `✂ سيري المعدّلة (${L.length})`),
      h("p", { class: "hint", style: "margin-top:0" }, "كل سيرة كيّفناها لوظيفة تنحفظ هنا على جهازك (وتدخل في النسخة الاحتياطية). تقدر تعدّلها بيدك، تنزّلها Word، أو تصدّرها بصيغة JSON Resume (صيغة مفتوحة تقرأها أدوات سير كثيرة). النسخة اللي تعدّلها ما تتغيّر من نفسها."),
      L.length ? rows : h("p", { class: "hint", id: "tcvEmpty" }, "ما فيه نسخ بعد — تظهر هنا بعد ما تشتغل الأتمتة بخيار «كيّف سيرتي لكل وظيفة»."));
  }

  /* ---------- applications view ---------- */
  async function viewApps() {
    const wrap = h("section", { class: "applications-page" }); $main.replaceChildren(wrap);
    const [apps, jobs, gm, review] = await Promise.all([
      HA.store.get("apps", {}), HA.store.get("jobs", {}),
      send({ type: "gmail:status" }).catch(() => ({ connected: false })), HA.store.get("reviewQ", []),
    ]);
    wrap.append(h("header", { class: "row space page-heading" }, h("h1", {}, "طلباتي"),
      h("a", { class: "btn sm", href: "#recruiters" }, "مسؤولو التوظيف")));
    if (review.length) {
      const reviewButton = h("button", { class: "btn p", type: "button", onclick: async (e) => {
        await UI.busy(e.currentTarget, async () => {
          try { await send({ type: "review:open" }); }
          catch (err) { UI.toast(err.message, 6000); }
        });
      } }, "راجع الرسائل");
      wrap.append(h("div", { class: "card row space application-alert" },
        h("div", {}, h("h2", {}, "تحتاج مراجعتك"), h("p", { class: "hint" }, `رسائل تنتظر المراجعة قبل الإرسال: ${review.length}`)), reviewButton));
    }
    const rows = Object.entries(apps).map(([id, a]) => ({ id, ...a, job: jobs[id] })).sort((a, b) => (b.appliedAt || 0) - (a.appliedAt || 0));
    const counts = ["applied", "needs_user", "replied", "interview", "offer", "rejected"].map((s) => [s, rows.filter((r) => r.status === s).length]);
    const vers = await HA.cvlib.list().catch(() => []), vMap = Object.fromEntries(vers.map((v) => [v.id, v]));
    const cvLabel = (r) => {
      const u = r.cvUsed, base = r.cvId && vMap[r.cvId] ? `السيرة: ${vMap[r.cvId].name} (نسخة ${vMap[r.cvId].n})` : "";
      if (!u) return base;
      if (!u.attached) return "⚠ بدون سيرة مرفقة";
      return `📄 ${u.site || u.name || "السيرة"} — ${u.tailored ? "نسخة معدّلة لهذي الوظيفة" : "الأصلية بدون تعديل"}${base ? " • " + base : ""}`;
    };
    const sync = h("button", { class: "btn", disabled: !gm.connected, onclick: async (e) => { await UI.busy(e.target, async () => { e.target.textContent = "نتحقق…"; try { const r = await send({ type: "gmail:sync" }); UI.toast(r.updated ? `تحدّثت ${r.updated} حالة` : "لا جديد في الردود"); viewApps(); } catch (er) { UI.toast(er.message, 6000); } }); } }, "تحقق من ردود Gmail");
    /* the box of jobs already applied to: nothing in it is ever applied to again — by link, or by the same title + company on another site */
    const doneRows = rows.filter((r) => DONE.includes(r.status)), q = h("input", { type: "search", id: "apQ", placeholder: "ابحث في الوظائف المقدَّم عليها…", "aria-label": "بحث" }), listEl = h("div", { id: "appliedList", style: "max-height:240px;overflow:auto;margin-top:8px" });
    const imp = h("textarea", { id: "apImport", placeholder: "قدّمت على وظائف خارج البرنامج؟ الصق روابطها (رابط في كل سطر) أو اكتب «اسم الوظيفة | الشركة» ونتجاوزها دائماً.", style: "min-height:70px" });
    const drawApplied = () => {
      const t = q.value.trim().toLowerCase(), L = doneRows.filter((r) => !t || `${r.title || r.job?.title || ""} ${r.company || r.job?.company || ""}`.toLowerCase().includes(t));
      listEl.replaceChildren(L.length ? L.map((r) => h("div", { class: "row space", style: "padding:6px 0;border-top:1px solid var(--line);flex-wrap:nowrap" },
        h("div", { style: "min-width:0" }, h("b", {}, r.job?.title || r.title || "وظيفة"), h("div", { class: "hint" }, [r.job?.company || r.company, siteLabel(r), UI.fmtDate(r.appliedAt || r.importedAt), r.via === "manual" && r.importedAt ? "أُضيفت يدوياً" : "", cvLabel(r)].filter(Boolean).join(" • "))),
        r.url ? h("a", { class: "btn sm", href: r.url, target: "_blank", rel: "noopener" }, "فتح") : null)) : h("p", { class: "hint" }, doneRows.length ? "ما فيه نتيجة." : "ما قدّمت على شي بعد."));
    };
    q.addEventListener("input", drawApplied); drawApplied();
    const noneYet = !doneRows.length;
    const appliedBox = h("div", { class: "card applied-tools", id: "appliedBox" }, h("div", { class: "row space" }, h("h3", { style: "margin:0" }, "الوظائف اللي قدّمت عليها"), h("span", { class: "tag good", id: "appliedCount" }, `${doneRows.length} وظيفة`)),
      h("p", { class: "hint", style: "margin:4px 0 8px" }, "أي وظيفة هنا ما نقدّم عليها مرة ثانية — لا بنفس الرابط ولا بنفس الاسم والشركة من موقع ثاني."), h("div", { class: "row", style: "margin-bottom:8px" }, q, h("button", { class: "btn sm", id: "apCvs", onclick: () => nav("cv") }, "عرض السير المقدَّم بها")), listEl,
      h("details", { class: "how", style: "margin-top:8px" }, h("summary", {}, "أضف وظائف قدّمت عليها خارج البرنامج"), imp,
        h("div", { class: "row", style: "margin-top:6px" }, h("button", { class: "btn sm", id: "apImportGo", onclick: async (e) => { await UI.busy(e.target, async () => { try { const r = await send({ type: "applied:import", text: imp.value }); UI.toast(`أضفنا ${r.added} وظيفة${r.skipped ? ` (تجاوزنا ${r.skipped})` : ""}`); viewApps(); } catch (er) { UI.toast(er.message, 5000); } }); } }, "أضفها للمقدَّم عليها"))));
    if (noneYet) { q.parentElement.hidden = true; listEl.hidden = true; }          // nothing applied yet: no empty search box or list, only the «add from outside» fold
    S.gm = gm; { const ib = await inboxCard().catch(() => null); if (ib) wrap.append(ib); }
    { const w = waitingOnMe(apps); if (w.length) { const qs = [...new Set(w.flatMap((a) => (a.questions || []).map((q) => String(q.q || "").trim()).filter(Boolean)))].slice(0, 8);
        wrap.append(h("div", { class: "card", id: "waitBanner", style: "border:1px solid var(--maybe);background:var(--maybe-bg);margin-bottom:12px" }, h("b", {}, `⚠ ${w.length} وظيفة واقفة — البرنامج يحتاج إجابتك`),
          h("div", { class: "hint", style: "margin:4px 0" }, "جاوب الأسئلة مرة وحدة (من الوظيفة نفسها أو من «إعدادات ← إجاباتي الجاهزة») وتنحفظ لكل الوظايف الجاية. الأسئلة المطلوبة:"),
          h("ul", { style: "margin:4px 0;padding-inline-start:20px" }, qs.map((x) => h("li", {}, x))),
          h("div", { class: "hint" }, "تاريخ الميلاد ومكان الميلاد والجنس والحالة الاجتماعية: تقدر تضيفها مرة وحدة في «الإعدادات ← إجاباتي الجاهزة ← بيانات شخصية»."))); } }
    const applicationCard = (r) => h("div", { class: "card application-row" }, h("div", { class: "row space" }, h("div", { class: "app-head" }, h("i", { class: "st-dot st-" + r.status, "aria-hidden": "true" }), h("h3", { style: "margin:0" }, r.job?.title || r.title || "وظيفة"), h("div", { class: "meta muted" }, [r.job?.company || r.company, UI.fmtDate(r.appliedAt), r.via === "email" ? "بالإيميل" : r.via === "site" ? "من الموقع" : "يدوي", cvLabel(r)].filter(Boolean).join(" • "))),
        h("select", { style: "width:auto", "aria-label": "الحالة", onchange: async (e) => { await send({ type: "app:set", id: r.id, status: e.target.value, via: r.via, note: "تعديل يدوي" }); viewApps(); } }, Object.entries(STATUS_AR).map(([v, l]) => h("option", { value: v, selected: v === r.status }, l)))),
        r.lastReply ? h("p", { class: "hint", style: "margin:8px 0 0" }, "آخر رد: " + r.lastReply) : null,
        r.tailored ? tailoredNote(r) : null,
        r.answers?.length ? h("details", { class: "how" }, h("summary", {}, `الإجابات اللي عبّيناها في هالتقديم (${r.answers.length})`), h("div", { style: "margin-top:6px" }, ...r.answers.map((a) => h("div", { style: "margin:3px 0;font-size:13px" }, h("span", { class: "hint", style: "margin:0" }, String(a.q).slice(0, 120) + " ← "), h("b", {}, a.a), h("span", { class: "hint", style: "margin:0" }, ` (${a.src})`))), h("p", { class: "hint" }, "غلط شي؟ عدّل إجابتك في «إجاباتي الجاهزة» وتنطبق على الجاي، أو افتح الوظيفة وعدّل بنفسك."))) : null,
        ["needs_user", "failed", "dry_run"].includes(r.status) ? needsBlock(r) : null,
        r.history?.length > 1 ? h("details", { class: "how" }, h("summary", {}, "السجل"), h("ul", {}, r.history.map((x) => h("li", {}, `${UI.fmtDate(x.t)} — ${STATUS_AR[x.status] || x.status}${x.note ? " (" + x.note.slice(0, 60) + ")" : ""}`)))) : null);
    const pendingRows = rows.filter((r) => r.status === "needs_user");
    if (pendingRows.length) wrap.append(h("section", { class: "pending-applications", "aria-label": "طلبات تحتاج إجراء" },
      h("h2", {}, "تحتاج إجراء"), pendingRows.map(applicationCard)));
    const historyRows = rows.filter((r) => r.status !== "needs_user");
    const history = h("div");
    const historySearch = h("input", { type: "search", placeholder: "ابحث في سجل الطلبات…", "aria-label": "ابحث في سجل الطلبات" });
    const drawHistory = () => {
      const filter = HA.norm(historySearch.value.trim());
      const matches = historyRows.filter((r) => HA.norm([r.job?.title || r.title, r.job?.company || r.company].filter(Boolean).join(" ")).includes(filter));
      history.replaceChildren(matches.length ? matches.map(applicationCard) : h("p", { class: "hint" }, "ما فيه طلب يطابق البحث."));
    };
    historySearch.addEventListener("input", drawHistory);
    drawHistory();
    wrap.append(h("div", { class: "row space page-heading" }, h("h2", {}, "سجل الطلبات"), sync),
      sectionFold("البحث في الطلبات السابقة وإضافة طلب خارجي", appliedBox),
      rows.length ? sectionFold("ملخص حالات الطلبات", h("div", { class: "grid g3 application-counts" }, counts.map(([s, n]) => h("div", { class: "card", style: "text-align:center;margin:0;padding:12px" }, h("div", { style: "font-size:26px;font-weight:700" }, n), h("div", { class: "hint" }, STATUS_AR[s]))))) : null,
      !gm.connected ? h("p", { class: "hint" }, "اربط Gmail من الإعدادات لنتابع الردود تلقائياً كل نصف ساعة.") : null,
      historyRows.length ? h("div", { class: "application-history" }, historySearch, history) : null,
      !rows.length ? UI.empty("📨", "ما قدّمت على شيء بعد", "أول ما تقدّم، تلقى كل طلب وحالته هنا.", h("button", { class: "btn p", onclick: () => { location.hash = "#jobs"; } }, "شوف الوظائف")) : null);
  }

  function profileHeading(title) {
    return h("header", { class: "page-heading" },
      h("a", { class: "section-back", href: "#profile" }, "ملفي"),
      h("h1", {}, title));
  }

  function viewProfile(section) {
    if (section === "account" || section === "goal") return viewSettings(section);
    const links = [
      ["#cv", "file-user", "السيرة الذاتية", S.cv?.name || "أضف سيرتك وافحص توافقها"],
      ["#profile/goal", "target", "هدفي الوظيفي", "المسارات والمسميات وأماكن العمل"],
      ["#profile/account", "user", "بياناتي", "الاسم وبيانات التواصل والمؤهل"],
    ];
    $main.replaceChildren(h("section", { class: "focused-page" },
      h("header", { class: "page-heading" }, h("h1", {}, "ملفي")),
      links.map(([href, icon, title, subtitle]) => h("a", { class: "card section-link", href },
        HA.icon(icon), h("span", {}, h("b", {}, title), h("span", { class: "hint" }, subtitle))))));
  }

  function sectionFold(title, content) {
    return h("details", { class: "card section-fold" },
      h("summary", {}, title), h("div", { class: "section-fold-body" }, content));
  }

  /* ---------- my CVs: every uploaded version, which applications used it ---------- */
  async function cvVersionsCard(after) {
    await HA.cvlib.ensure().catch(() => {});
    const [L, apps, cur, jobs] = [await HA.cvlib.list(), await HA.store.get("apps", {}), await HA.cvlib.currentId().catch(() => null), await HA.store.get("jobs", {})];
    const usedBy = (id) => Object.entries(apps).filter(([, a]) => a.cvId === id && DONE.includes(a.status)).map(([jid, a]) => ({ id: jid, ...a, job: jobs[jid] })).sort((a, b) => (b.appliedAt || 0) - (a.appliedAt || 0));
    const dl = async (v) => { const b = await HA.cvlib.blob(v.id); if (!b?.b64) return UI.toast("الملف غير موجود", 4000); const bin = atob(b.b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); const a = h("a", { href: URL.createObjectURL(new Blob([u], { type: v.type || "application/octet-stream" })), download: v.name }); document.body.append(a); a.click(); a.remove(); };
    const rows = L.map((v) => {
      const u = usedBy(v.id), isCur = v.id === cur, det = h("div", { hidden: true, class: "hint", style: "margin:6px 0 0" }, u.length ? h("ul", { class: "hl" }, u.map((a) => h("li", {}, h("span", { class: "tm" }, UI.fmtDate(a.appliedAt)), h("span", { class: "tx" }, `${a.job?.title || a.title || "وظيفة"} — ${a.job?.company || a.company || ""} • ${siteLabel(a)}`)))) : "ما انرسلت لأي طلب بعد.");
      return h("div", { class: "card", style: "margin:8px 0;padding:12px", id: "cvv-" + v.id },
        h("div", { class: "row space" }, h("div", { style: "min-width:0" }, h("b", {}, `نسخة ${v.n} — ${v.name}`, isCur ? h("span", { class: "tag good", style: "margin-inline-start:8px" }, "الحالية") : null),
          h("div", { class: "hint" }, `${fmtSize(v.size)} • رُفعت ${UI.fmtDate(v.at)}${v.ats != null ? " • ATS " + v.ats : ""} • استُخدمت في ${u.length} طلب`)),
          h("div", { class: "row", style: "gap:6px" }, h("button", { class: "btn sm", onclick: () => dl(v) }, "تحميل"), u.length ? h("button", { class: "btn sm", onclick: () => UI.fold(det, det.hidden) }, "الطلبات") : null,
            isCur ? null : h("button", { class: "btn sm p", onclick: async (e) => { await UI.busy(e.target, async () => { try { await HA.cvlib.use(v.id); S.cv = await HA.store.get("cv", null); send({ type: "rescore" }).catch(() => {}); UI.toast("اعتمدنا هذي النسخة كسيرتك الحالية"); after?.(); } catch (er) { UI.toast(er.message, 5000); } }); } }, "اعتمدها"),
            isCur ? null : h("button", { class: "btn sm danger", onclick: async () => { try { await HA.cvlib.remove(v.id); after?.(); } catch (er) { UI.toast(er.message, 5000); } } }, "حذف"))), det);
    });
    return h("div", { class: "card", id: "cvVersions" }, h("h2", {}, "سيراتي"), h("p", { class: "hint", style: "margin-top:0" }, "كل سيرة ترفعها (أو تعدّلها وترفعها من جديد) تنحفظ كنسخة مرقّمة على جهازك فقط، وكل طلب يتذكر أي نسخة انرسلت معه. الإضافة ما تعدّل سيرتك بنفسها — «التعديل» هو النسخة الأحدث اللي ترفعها أنت."), rows.length ? rows : h("p", { class: "hint" }, "ما فيه نسخ بعد."));
  }

  /* ---------- CV + ATS view ---------- */
  async function viewCv() {
    const wrap = h("section", { class: "focused-page" }, profileHeading("السيرة الذاتية"));
    $main.replaceChildren(wrap);
    if (!S.cv) {
      wrap.append(sectionFold("ما عندك سيرة؟ أنشئها هنا", h("div", { class: "card" }, cvBuilder(() => viewCv()))));
      wrap.append(h("div", { class: "card" }, cvDrop(async (file) => {
        try { await ingestCv(file); viewCv(); }
        catch (e) { UI.toast(e.message, 6000); }
      })));
      return;
    }
    const kw = h("textarea", { placeholder: "الصق وصف وظيفة هنا لنقارن كلماتها المفتاحية بسيرتك…", style: "min-height:130px" }), out = h("div"), kwOut = h("div"), aiOut = h("div");
    const ats = HA.ats.analyze(S.cv.text, {});
    const drawAts = (r) => out.replaceChildren(UI.atsView(r));
    drawAts(ats);
    const nameSlot = h("div"), refreshName = () => nameSlot.replaceChildren(nameBox(refreshName) || nameLine("nameOk"));
    const replace = cvDrop(async (f) => { try { const r = await ingestCv(f); drawAts(r.ats); refreshName(); head.querySelector("b").textContent = "📎 " + S.cv.name; UI.toast("تم تحديث السيرة"); } catch (e) { UI.toast(e.message, 6000); } });
    const head = h("div", { class: "row space" }, h("div", {}, h("b", {}, "📎 " + S.cv.name), h("div", { class: "hint" }, "هذي السيرة المرفقة مع الإيميلات")), h("button", { class: "btn sm", onclick: () => replace.querySelector("input").click() }, "استبدال"));
    const match = h("button", { class: "btn", onclick: () => { const r = HA.ats.analyze(S.cv.text, { jd: kw.value }); if (!r.kw) return kwOut.replaceChildren(h("p", { class: "hint" }, "الصق وصفاً أطول.")); kwOut.replaceChildren(h("p", {}, h("b", {}, `التطابق مع الوظيفة: ${r.kw.pct}%`)), r.kw.miss.length ? h("div", {}, h("div", { class: "hint" }, "كلمات ناقصة في سيرتك (أضفها لو تنطبق عليك فعلاً):"), h("div", { class: "chips" }, r.kw.miss.slice(0, 20).map((k) => h("span", { class: "tag weak" }, k)))) : h("p", { class: "ok" }, "سيرتك تغطي كلمات الوظيفة."), r.kw.hit.length ? h("div", { class: "chips" }, r.kw.hit.slice(0, 20).map((k) => h("span", { class: "tag good" }, k))) : null); } }, "قارن مع الوظيفة");
    const ai = h("button", { class: "btn", onclick: async (e) => { await UI.busy(e.target, async () => { e.target.textContent = "المساعد يراجع…"; try { const r = await send({ type: "ai:reviewCv", cv: S.cv.text, issues: ats.cats.flatMap((c) => c.tips || []), missing: [], score: ats.total }); aiOut.replaceChildren(h("p", {}, r.summary), h("ul", { class: "tips" }, (r.fixes || []).map((x) => h("li", {}, h("b", {}, x.where + ": "), x.problem, h("br"), "← " + x.suggestion)))); } catch (er) { UI.toast(er.message, 6000); } }); } }, "✨ مراجعة المساعد الذكي");
    const eduCard = h("div", { class: "card" }, h("h2", {}, "مؤهلي ومستنداتي"), eduFields(true).el, eduMore(), h("h3", {}, "مستندات إضافية (شهادات، وثيقة تخرج…)"), await docsBlock());
    refreshName();
    wrap.append(
      h("div", { class: "card cv-overview" }, head, nameSlot,
        h("h3", {}, "السيرة اللي ترسل في التقديم"), cvChoice("cvSend", S.settings.auto?.tailorCv !== false && HA.ai.ready({ ...HA.ai.DEFAULTS, ...(S.settings.ai || {}) }), async (v) => { S.settings.auto = { ...(S.settings.auto || {}), tailorCv: v }; await saveSettings(); UI.toast(v ? "نكيّف سيرتك لكل وظيفة" : "نرسل نفس سيرتك بدون أي تعديل"); }, HA.ai.ready({ ...HA.ai.DEFAULTS, ...(S.settings.ai || {}) })),
        h("h3", {}, "فحص ATS"), out),
      sectionFold("نسخ السيرة", await cvVersionsCard(() => viewCv())),
      sectionFold("السير المعدّلة", await cvTailoredCard(() => viewCv())),
      sectionFold("المؤهل والمستندات", eduCard),
      sectionFold(S.cv.made ? "عدّل سيرتي المنشأة" : "أنشئ سيرة جديدة من نموذج", h("div", { class: "card" }, cvBuilder(() => viewCv()))),
      sectionFold("مطابقة وصف وظيفة", h("div", {}, kw, h("div", { class: "row", style: "margin-top:8px" }, match, ai), kwOut, aiOut)),
      h("div", { hidden: true }, replace));
  }

  /* ---------- settings view ---------- */
  /* choose a backup file → validate → review → restore. `after` runs once data was restored/undone (the caller redraws). */
  function chooseBackup(after) {
    const pick = h("input", { type: "file", accept: ".json,application/json", hidden: true, id: "bkFile" });
    pick.addEventListener("change", async () => {
      const f = pick.files[0]; pick.value = ""; pick.remove(); if (!f) return;
      try { openRestore(f.name, await HA.backup.validate(await f.text()), after); } catch (er) { UI.toast("تعذّرت قراءة الملف: " + er.message, 6000); }
    });
    document.body.append(pick); pick.click();
  }
  function openRestore(fname, v, after) {
    const body = h("div", { id: "bkReview" });
    if (!v.ok) {
      body.append(h("p", { class: "err" }, "ما نقدر نستورد هذا الملف — ما غيّرنا شي في بياناتك:"), h("ul", {}, v.errors.map((x) => h("li", {}, x))), h("div", { class: "row" }, h("button", { class: "btn", onclick: () => close() }, "إغلاق")));
      var close = UI.modal("استيراد نسخة احتياطية", body); return;
    }
    const c = v.summary.counts, when = v.summary.createdAt ? new Date(v.summary.createdAt).toLocaleString("ar-SA-u-nu-latn") : "—";
    const mode = { v: "merge" };
    const mk = (val, title, desc) => h("label", { class: "opt", style: "display:flex;gap:10px;align-items:flex-start;margin:6px 0;cursor:pointer" }, h("input", { type: "radio", name: "bkMode", value: val, checked: val === "merge" || undefined, style: "margin-top:4px", onchange: () => { mode.v = val; sure.style.display = val === "replace" ? "" : "none"; go.disabled = val === "replace" && !sureChk.checked; } }), h("span", {}, h("b", {}, title), h("div", { class: "hint" }, desc)));
    const sureChk = h("input", { type: "checkbox", id: "bkSure", style: "width:20px;height:20px;min-height:0;accent-color:var(--brand)", onchange: () => { go.disabled = mode.v === "replace" && !sureChk.checked; } });
    const sure = h("label", { class: "row", style: "display:none;gap:8px;align-items:center;margin:6px 0" }, sureChk, h("span", {}, "أفهم أن الاستبدال يغيّر الأقسام الموجودة في النسخة (وأقدر أتراجع بعده)."));
    const go = h("button", { class: "btn p", id: "bkGo", onclick: async (e) => { await UI.busy(e.target, async () => { try { const r = await HA.backup.restore(v.env, { mode: mode.v }); close(); await after?.(); UI.toast(`تمت الاستعادة (${mode.v === "merge" ? "دمج" : "استبدال"}): ${r.written.length} قسم${r.skippedBundled ? ` — ${r.skippedBundled} من القائمة الجاهزة ما لقيناهم` : ""}`, 6500); } catch (er) { UI.toast(er.message, 7000); } }); } }, "استعد");
    body.append(
      h("p", {}, `الملف: ${fname}`), h("div", { class: "hint" }, `تاريخ النسخة: ${when}${v.summary.extVersion ? ` • إصدار ${v.summary.extVersion}` : ""} • فحص السلامة ✔`),
      h("ul", { class: "tips" }, h("li", {}, `الأقسام: ${v.summary.sections.join("، ")}`), h("li", {}, `${c.recruiters} مسؤول (بحالاتهم) • ${c.apps} طلب • ${c.jobs} وظيفة • ${c.docs} مستند`),
        h("li", {}, v.summary.includesKeys ? "فيها مفاتيح الذكاء الاصطناعي." : "بدون مفاتيح الذكاء الاصطناعي (مفاتيحك الحالية ما تتأثر).")),
      v.warnings.length ? h("ul", { class: "warn" }, v.warnings.map((w) => h("li", {}, w))) : null,
      h("h3", {}, "كيف تبي تستعيدها؟"),
      mk("merge", "دمج (الأضمن)", "بياناتك الحالية تبقى وتنضاف اللي ناقصة (طلبات، مسؤولون، مستندات…)، وإعداداتك وخياراتك ومفاتيح الـAPI ترجع من النسخة."),
      mk("replace", "استبدال", "الأقسام اللي في النسخة تحل محل الحالية. الأقسام اللي مو في النسخة تبقى."),
      sure, h("div", { class: "row", style: "margin-top:10px" }, go, h("button", { class: "btn", onclick: () => close() }, "إلغاء")));
    var close = UI.modal("استيراد نسخة احتياطية", body);
  }

  /* ================= data: safe refresh, backup / restore, wipe ================= */
  const fmtN = (n) => Number(n || 0).toLocaleString("en-US");
  /* ---------- update: a GitHub release or a .zip file; your data is never part of an update ---------- */
  function updateCard() {
    const cfg = () => (S.settings.update = { repo: HA.update.OFFICIAL, auto: false, ...(S.settings.update || {}) });
    const cur = ext.runtime.getManifest(), U = HA.update, canWrite = typeof g.showDirectoryPicker === "function";
    const out = h("div", { id: "updOut", role: "status", "aria-live": "polite" });
    const repoIn = h("input", { id: "updRepo", type: "text", dir: "ltr", value: cfg().repo, placeholder: "owner/repo  أو  https://github.com/owner/repo", autocomplete: "off" });
    const auto = h("input", { type: "checkbox", id: "updAuto", checked: cfg().auto || undefined, disabled: !U.parseRepo(cfg().repo) || undefined, style: "width:20px;height:20px;min-height:0;accent-color:var(--brand)" });
    const fileIn = h("input", { type: "file", id: "updZip", accept: ".zip,application/zip", hidden: true });
    const say = (...kids) => { out.replaceChildren(...kids.filter(Boolean)); try { out.scrollIntoView({ block: "center", behavior: "smooth" }); } catch { /* */ } };
    const hostsAsk = ["https://api.github.com/*", "https://github.com/*", "https://raw.githubusercontent.com/*", "https://objects.githubusercontent.com/*", "https://release-assets.githubusercontent.com/*"];
    /* GitHub answers cross-origin requests; if the browser still blocks one we ask once for the GitHub hosts and retry */
    const viaGithub = async (fn) => {
      try { return await fn(); } catch (e) {
        if (!(e instanceof TypeError)) throw e;
        let ok = false; try { ok = await ext.permissions.request({ origins: hostsAsk }); } catch { /* */ }
        if (!ok) throw new Error("تعذّر الوصول لـ GitHub (الشبكة أو الصلاحية). تأكد من الاتصال، أو استخدم «حدّث من ملف».");
        return fn();
      }
    };
    const saveRepo = async () => {
      const v = repoIn.value.trim(), r = U.parseRepo(v);
      if (v && !r) return UI.toast("المستودع لازم يكون بالشكل owner/repo أو رابط GitHub.", 5000);
      const c = cfg(); c.repo = r ? `${r.owner}/${r.repo}` : ""; if (!r) c.auto = false; repoIn.value = c.repo; auto.disabled = !r; auto.checked = !!c.auto;
      await saveSettings(); send({ type: "update:schedule" }).catch(() => {}); UI.toast(r ? "تم حفظ مصدر التحديث" : "تم مسح مصدر التحديث");
      drawSrc(); if (r) checkSrc();
    };
    /* ---- is the update source the official repository? ---- */
    const srcBadge = h("span", { id: "updSrcBadge", class: "tag" }), srcInfo = h("div", { id: "updSrcInfo", class: "hint", role: "status", "aria-live": "polite", style: "margin:4px 0 0" });
    const resetBtn = h("button", { class: "btn sm", id: "updResetRepo", type: "button", onclick: async () => { repoIn.value = U.OFFICIAL; await saveRepo(); checkSrc(); } }, "↩ استعادة المستودع الأصلي");
    const drawSrc = () => {
      const v = cfg().repo, off = U.isOfficial(v);
      srcBadge.className = "tag " + (!v ? "gray" : off ? "good" : "maybe");
      srcBadge.textContent = !v ? "بدون مصدر" : off ? "✔ رسمي · موثّق" : "⚠ مصدر مخصّص · غير موثّق";
      resetBtn.hidden = off;
    };
    const fmtD = (t) => { try { return new Date(t).toLocaleDateString("ar-SA-u-nu-latn", { year: "numeric", month: "short", day: "numeric" }); } catch { return ""; } };
    const checkSrc = async (btn) => {
      drawSrc(); const v = cfg().repo; if (!v) { srcInfo.textContent = ""; return null; }
      const go = async () => {
        srcInfo.textContent = "نتحقق من المصدر في GitHub…";
        try {
          const i = await viaGithub(() => U.repoInfo(v));
          const ver = [i.release ? `آخر إصدار ${i.release.tag}${i.release.at ? " (" + fmtD(i.release.at) + ")" : ""}` : "بدون إصدارات منشورة", i.commit ? `آخر تعديل ${i.commit.sha}${i.commit.at ? " (" + fmtD(i.commit.at) + ")" : ""}` : ""].filter(Boolean).join(" • ");
          srcInfo.replaceChildren(i.official ? `✔ هذا المستودع الرسمي ${i.full}. ${ver}`
            : `⚠ المالك: ${i.owner}${i.fork ? ` — نسخة متفرّعة (fork) من ${i.parent || "مستودع ثاني"}` : " — مو نسخة من المستودع الرسمي"}${i.archived ? " — مؤرشف" : ""}. ${ver}. نطلب تأكيدك قبل أي تحديث منه.`);
          return i;
        } catch (er) { srcInfo.textContent = "⛔ " + er.message; return null; }
      };
      return btn ? UI.busy(btn, go) : go();
    };
    const checkBtn = h("button", { class: "btn sm", id: "updCheckSrc", type: "button", onclick: (e) => checkSrc(e.currentTarget) }, "🔍 تحقق من المصدر");
    /* updates from a custom source: say what it is and wait for an explicit yes */
    const askCustom = (repo) => new Promise((done) => {
      let ok = false;
      const close = UI.modal("تحديث من مصدر غير موثّق", h("div", { id: "updCustomAsk" },
        h("p", {}, "المستودع ", h("code", { dir: "ltr" }, repo), " مو المستودع الرسمي (", h("code", { dir: "ltr" }, U.OFFICIAL), "). أي أحد يقدر يرفع ملفات فيه، فثبّت منه بس لو تعرف صاحبه وتثق فيه."),
        h("p", { class: "hint" }, "نفحص الحزمة بنفس الطريقة (نفس الإضافة، مسارات آمنة، وتنبيه لأي صلاحيات جديدة)، ونحفظ نسخة احتياطية قبل الكتابة."),
        h("div", { class: "row", style: "gap:8px;flex-wrap:wrap" },
          h("button", { class: "btn p", type: "button", id: "updCustomNo", onclick: () => close() }, "إلغاء"),
          h("button", { class: "btn", type: "button", id: "updCustomOfficial", onclick: async () => { close(); repoIn.value = U.OFFICIAL; await saveRepo(); checkSrc(); } }, "↩ استخدم الرسمي"),
          h("button", { class: "btn danger", type: "button", id: "updCustomYes", onclick: () => { ok = true; close(); } }, "أفهم المخاطرة — كمّل"))));
      const root = document.getElementById("modal-root"), mo = new MutationObserver(() => { if (!root.childElementCount) { mo.disconnect(); done(ok); } });
      mo.observe(root, { childList: true });
    });
    auto.addEventListener("change", async () => { const c = cfg(); c.auto = auto.checked && !!U.parseRepo(c.repo); await saveSettings(); send({ type: "update:schedule" }).catch(() => {}); UI.toast(c.auto ? "فعّلنا الفحص التلقائي اليومي (إشعار فقط — التثبيت دائماً بموافقتك)" : "أوقفنا الفحص التلقائي", 5000); });

    /* ---- the extension's own folder: linked ONCE (verified), then every update is «choose the file → done» ---- */
    const linkState = h("span", { id: "updLink", class: "hint" }, "…");
    const NOPICK = "إذا كان مجلد الإضافة داخل «التنزيلات» أو «سطح المكتب» أو مجلد نظام فالمتصفح يمنع الكتابة فيه. انقل المجلد لمكان عادي (مثل C:\\Tawzeef أو Documents) ثم من chrome://extensions احذف الإضافة وحمّلها من هذا المجلد.";
    const getTarget = async (interactive) => {
      let dir = await U.loadTarget(); if (!dir) return null;
      try { let st = await dir.queryPermission({ mode: "readwrite" }); if (st !== "granted" && interactive) st = await dir.requestPermission({ mode: "readwrite" }); if (st === "granted") return dir; } catch { /* */ }
      return null;
    };
    const refreshLink = async () => {
      const d = await U.loadTarget().catch(() => null);
      if (!d) { linkState.textContent = "غير مربوط — اضغط «🚚 جهّز مجلد ثابت» (الأسهل) أو «اربط مجلد الإضافة» لو تعرف المجلد."; return null; }
      linkState.textContent = `مجلد مربوط: ${d.name}…`;
      let live = null; try { if ((await d.queryPermission({ mode: "readwrite" })) === "granted") { try { await U.verifyTarget(d, cur); live = true; } catch { live = false; } } } catch { /* */ }
      const cl = await HA.store.get("updClone", null).catch(() => null);
      linkState.textContent = live === true ? `✔ مجلد الإضافة مربوط وهو اللي المتصفح شغّال منه (${d.name}) — التحديثات بدون أسئلة`
        : live === false ? (cl && cl.name === d.name ? `⏳ جهّزنا المجلد «${d.name}» لكن المتصفح لسا شغّال من مجلد ثاني — باقي خطوة: chrome://extensions ← Load unpacked ← اختر «${d.name}» (مرة وحدة بس).` : `⚠ المجلد المربوط (${d.name}) مو هو اللي المتصفح شغّال منه — اضغط «🚚 جهّز مجلد ثابت».`)
        : `✔ مجلد الإضافة مربوط (${d.name}) — نتأكد منه عند أول تحديث`;
      return d;
    };
    /* «جهّز مجلد ثابت»: copy the extension into an empty folder the person makes; one «Load unpacked» on it, then updates never ask which folder again */
    const cloneFlow = async () => {
      say(h("div", { class: "hint" }, "الحين يطلع مربع: أنشئ مجلد فاضي جديد (زر «New folder») بمكان ثابت ما تحذفه ولا تنقله، مثل C:\\Tawzeef، واختره ثم «Select Folder». الإضافة تنسخ نفسها فيه كاملة."));
      let dir; try { dir = await g.showDirectoryPicker({ mode: "readwrite", id: "tawzeef-stable", startIn: "documents" }); } catch (er) { if (er?.name === "AbortError") { say(h("div", { class: "hint err" }, "ما اخترت مجلد — ما تغيّر شي.")); return null; } say(h("div", { class: "hint err" }, "⛔ تعذّر فتح المجلد: " + er.message + " — " + NOPICK)); return null; }
      try { const env = await HA.backup.collect({ includeKeys: true }); UI.download(`tawzeef-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(env)); } catch { /* the safety copy never blocks */ }
      try {
        const r = await U.cloneSelf(dir, (i, n) => say(h("div", { class: "hint" }, `ننسخ الإضافة في «${dir.name}» … ${i} من ${n}`)));
        await U.saveTarget(dir); await HA.store.set("updClone", { name: dir.name, at: Date.now(), version: cur.version }); await refreshLink();
        say(h("div", { id: "cloneDone" }, h("div", { class: "ok" }, `✔ نسخنا الإضافة (${r.files} ملف) في المجلد «${dir.name}». باقي خطوة وحدة، مرة وحدة بس:`),
          h("ol", { style: "margin:6px 18px;line-height:1.9" },
            h("li", {}, "افتح صفحة الإضافات: ", h("button", { class: "btn sm", type: "button", onclick: () => ext.tabs.create({ url: "chrome://extensions/" }) }, "chrome://extensions")),
            h("li", {}, "اضغط «Load unpacked / تحميل غير مضغوط» (لازم «وضع المطوّر» شغّال) واختر المجلد «" + dir.name + "»."),
            h("li", {}, "لو قال إن الإضافة موجودة، اضغط «إزالة» على القديمة وكرر الخطوة 2 — بياناتك محفوظة في نسخة احتياطية نزّلناها لك الحين (تستوردها من «البيانات والنسخ الاحتياطي»). غالباً ما تحتاج هذا.")),
          h("div", { class: "hint" }, "بعدها افتح الإضافة وارجع هنا: لازم يظهر «✔ مربوط وهو اللي المتصفح شغّال منه». من هنا كل تحديث (GitHub أو zip) ينكتب في هذا المجلد بدون ما يسألك.")));
      } catch (er) { say(h("div", { class: "hint err" }, "⛔ " + er.message)); }
      return dir;
    };
    const pickTarget = async () => {          // ask for the folder, VERIFY it is the one the browser runs from, remember it
      say(h("div", { class: "hint" }, `الحين يطلع مربع اختيار مجلد — مو استخراج ولا تفك شي: اختر المجلد اللي المتصفح شغّال الإضافة منه (اللي فيه app و background و lib)، غالباً اسمه Tawzeef-Assistant-${cur.version} داخل Downloads، ثم اضغط «Select Folder». الإضافة تكتب التحديث فيه بنفسها. لو ما تذكره: chrome://extensions ← تفاصيل ← «المصدر».`));
      let dir; try { dir = await g.showDirectoryPicker({ mode: "readwrite", startIn: "downloads" }); } catch (er) { if (er?.name === "AbortError") { say(h("div", { class: "hint err" }, "ما اخترت مجلد — ما تغيّر شي.")); return null; } say(h("div", { class: "hint err" }, "⛔ تعذّر فتح المجلد: " + er.message + " — " + NOPICK)); return null; }
      say(h("div", { class: "hint" }, `نتأكد إن «${dir.name}» هو مجلد الإضافة الشغّال…`));
      try { await U.verifyTarget(dir, cur); } catch (er) { await U.clearTarget(); say(h("div", {}, h("div", { class: "hint err" }, "⛔ " + er.message), h("div", { class: "row", style: "margin-top:6px" }, h("button", { class: "btn p", type: "button", onclick: () => cloneFlow() }, "🚚 جهّز مجلد ثابت (الأسهل — بدون تخمين)"), h("button", { class: "btn", type: "button", onclick: () => ext.tabs.create({ url: "chrome://extensions/?id=" + ext.runtime.id }) }, "افتح صفحة الإضافة وشوف مسار المجلد (Source)")))); return null; }
      await U.saveTarget(dir); refreshLink(); return dir;
    };
    const runApply = async (dir, insp, btn) => {
      const go = async () => {
        try {
          say(h("div", { class: "hint" }, "نحفظ نسخة احتياطية ثم نكتب الملفات…"));
          try { const env = await HA.backup.collect({ includeKeys: true }); UI.download(`tawzeef-backup-before-update-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(env)); } catch { /* the safety copy must never block the update */ }
          const r = await U.applyTo(dir, insp, cur); await U.saveTarget(dir);
          say(h("div", { class: "ok", id: "updDone" }, `✔ تم التحديث إلى ${insp.version} (${r.written} ملف${r.removed ? "، وحُذف " + r.removed + " ملف قديم" : ""}). الإضافة تعيد التشغيل الحين وبياناتك محفوظة كما هي.`));
          UI.toast(`✔ تم التحديث إلى ${insp.version} — تعيد التشغيل…`, 5000);
          try { await HA.store.set("pendingUpdate", { to: insp.version, from: ext.runtime.getManifest().version, at: Date.now() }); } catch { /* */ }
          setTimeout(() => (g.__haReload || (() => ext.runtime.reload()))(), 1500);
        } catch (er) {
          const wrong = /المتصفح محمّل/.test(er.message); if (wrong) await U.clearTarget();
          UI.toast("ما اكتمل التحديث: " + er.message, 9000);
          say(h("div", {}, h("div", { class: "hint err" }, "ما اكتمل التحديث: " + er.message + " — ما تأثرت بياناتك."), wrong ? h("div", { class: "row", style: "margin-top:6px" }, h("button", { class: "btn p", type: "button", onclick: () => cloneFlow() }, "🚚 جهّز مجلد ثابت (الأسهل — بدون تخمين)"), h("button", { class: "btn", type: "button", onclick: () => ext.tabs.create({ url: "chrome://extensions/?id=" + ext.runtime.id }) }, "افتح صفحة الإضافة وشوف مسار المجلد (Source)")) : null));
        }
      };
      return btn ? UI.busy(btn, go) : go();
    };

    /* no linked folder: never ask «which folder is the browser running from?» — save a backup, then the one step only the person can do: drop the file on the extensions page */
    const dropFlow = async (insp, src, bytes) => {
      try { const env = await HA.backup.collect({ includeKeys: true }); UI.download(`tawzeef-backup-before-update-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(env)); } catch { /* the safety copy never blocks */ }
      try { await HA.store.set("pendingUpdate", { to: insp.version, from: cur.version, at: Date.now() }); } catch { /* */ }
      const zname = `Tawzeef-Assistant-${insp.version}.zip`;
      say(h("div", { class: "card", id: "updDrop", style: "margin:8px 0" },
        h("b", {}, `✔ الملف سليم — ${cur.version} ← ${insp.version}`),
        h("div", { class: "hint", style: "margin:6px 0" }, "حفظنا لك نسخة احتياطية من بياناتك (في التنزيلات). متصفحك ما يخلّي الإضافة تبدّل ملفاتها بنفسها، فباقي خطوة وحدة سريعة منك:"),
        h("ol", { style: "margin:6px 0;padding-inline-start:20px;line-height:1.9" },
          h("li", {}, "اضغط «افتح صفحة الإضافات»."),
          h("li", {}, "اسحب ", h("b", {}, bytes ? zname : String(src).replace(/^ملف /, "")), " وأفلته على الصفحة — الإضافة تتحدّث وبياناتك تبقى.")),
        h("div", { class: "row", style: "gap:8px;flex-wrap:wrap" },
          h("button", { class: "btn p", type: "button", id: "updDropOpen", onclick: () => ext.tabs.create({ url: "chrome://extensions" }) }, "افتح صفحة الإضافات"),
          bytes ? h("button", { class: "btn", type: "button", id: "updDropSave", onclick: () => saveBlob(zname, "application/zip", bytes) }, "⬇ نزّل الملف") : null),
        null));
    };
    /* the review step: same for a downloaded release, a chosen zip and an unzipped folder */
    const review = async (insp, src, expectHash, bytes) => {
      const hashBad = expectHash && insp.sha256 && expectHash !== insp.sha256;
      const errs = [...insp.errors, ...(hashBad ? ["بصمة SHA-256 للملف ما تطابق اللي في الإصدار — الملف تالف أو معدَّل."] : [])];
      const warn = insp.warnings;
      /* clean package + folder already linked → just do it (no extra questions) */
      let stale = "";
      if (canWrite) {
        const dir0 = await getTarget(false);
        if (dir0) {
          try { await U.verifyTarget(dir0, cur); if (!errs.length && !warn.length) { say(h("div", { class: "hint" }, `${src}: ${cur.version} ← ${insp.version} — نطبّق التحديث…`)); return runApply(dir0, insp, null); } }
          catch { await U.clearTarget(); refreshLink(); stale = `المجلد اللي كان مربوط (${dir0.name}) مو هو اللي المتصفح شغّال منه الحين (غالباً حمّلت الإضافة من مجلد ثاني). اضغط «تحديث الآن» وننقلك للخطوة الباقية.`; }
        }
      }
      const ack = warn.length ? h("input", { type: "checkbox", id: "updAck", style: "width:20px;height:20px;min-height:0;accent-color:var(--brand)" }) : null;
      const apply = h("button", { class: "btn p", id: "updApply", type: "button", disabled: !!errs.length || undefined, onclick: async (e) => {
        if (ack && !ack.checked) return UI.toast("اقرأ التنبيهات وأكّد (علّم المربع) قبل التطبيق.", 5000);
        let dir = await getTarget(true);
        if (dir) { try { await U.verifyTarget(dir, cur); } catch { await U.clearTarget(); refreshLink(); dir = null; } }
        if (!dir) return dropFlow(insp, src, bytes);          // no linked folder → no folder questions: backup + «drag the file onto the extensions page» (your data stays: same extension id)
        await runApply(dir, insp, e.target);
      } }, "تحديث الآن");
      say(h("div", { class: "card", id: "updReview", style: "margin:8px 0" },
        h("b", {}, `${src}: ${cur.version} ← ${insp.version || "؟"}`),
        stale ? h("div", { class: "warn", style: "margin:6px 0" }, "⚠ " + stale) : null,
        h("div", { class: "hint" }, `${insp.files.length} ملف${insp.skipped ? ` (تجاهلنا ${insp.skipped} ملف خارج مجلدات الإضافة)` : ""} • SHA-256: `, h("code", { dir: "ltr", style: "word-break:break-all" }, insp.sha256 ? insp.sha256.slice(0, 16) + "…" : "—"), expectHash ? (hashBad ? " ✗ ما تطابق" : " ✔ تطابق") : ""),
        ...errs.map((x) => h("div", { class: "hint err" }, "⛔ " + x)),
        ...(insp.notes || []).map((x) => h("div", { class: "hint" }, "ℹ " + x)),
        ...warn.map((x) => h("div", { class: "warn", style: "margin:6px 0" }, "⚠ " + x)),
        ack ? h("label", { class: "row", style: "gap:8px;align-items:center;margin:6px 0" }, ack, h("span", {}, "فهمت التنبيهات وأبي أكمل")) : null,
        canWrite
          ? h("div", { class: "row" }, apply, h("span", { class: "hint" }, "نحفظ لك نسخة احتياطية ونوريك الخطوة الباقية — بدون أسئلة عن المجلدات."))
          : h("div", { class: "hint" }, "متصفحك ما يسمح للإضافة بالكتابة في مجلدها (مثل Firefox). فك الحزمة فوق مجلد الإضافة يدوياً ثم أعد تحميلها من صفحة الإضافات — بياناتك تبقى لأن هوية الإضافة ثابتة.")));
    };

    /* one click: look at the GitHub repository (its files, or the newest Release's zip), download, check, and — when the extension folder is linked — apply */
    const ghBtn = h("button", { class: "btn p", id: "updGh", type: "button", style: "font-size:16px;padding:12px 18px", onclick: (e) => UI.busy(e.target, async () => {
      const repo = cfg().repo;
      if (!U.parseRepo(repo)) { repoIn.focus(); return say(h("div", { class: "hint err" }, "اكتب مستودع GitHub في الخانة فوق (مثل owner/repo) واضغط «حفظ» أول.")); }
      if (repoIn.value.trim() && U.parseRepo(repoIn.value) && repoIn.value.trim() !== repo) { repoIn.focus(); return say(h("div", { class: "hint err" }, "غيّرت المستودع وما حفظته — اضغط «حفظ» أول.")); }
      if (!U.isOfficial(repo) && !(await askCustom(repo))) return say(h("div", { class: "hint" }, "ما حدّثنا — المصدر غير موثّق ولم تؤكّد."));
      say(h("div", { class: "hint" }, "نفحص آخر نسخة في GitHub…"));
      try {
        const info = await viaGithub(() => U.discover(repo)), newer = U.compareVersions(info.version, cur.version) > 0;
        await HA.store.set("updateInfo", { checkedAt: Date.now(), current: cur.version, latest: info.version, newer, notes: String(info.notes || "").slice(0, 600), url: info.url, notified: true });
        if (!newer) return say(h("div", { class: "ok", id: "updLatest" }, `✔ إصدارك (${cur.version}) هو الأحدث — على GitHub: ${info.version}.`));
        say(h("div", { class: "hint" }, `نسخة جديدة ${info.version} — ننزّلها…`));
        if (info.kind === "repo") {
          const files = await viaGithub(() => info.load((d, n) => say(h("div", { class: "hint" }, `ننزّل الملفات ${d} / ${n}…`))));
          await review(await U.inspect(files, cur, null), `GitHub ${info.version}`, null);
        } else {
          const { zip, want } = await viaGithub(() => info.load());
          await review(await U.inspect(await U.readZip(zip), cur, zip), `إصدار GitHub ${info.version}`, want, zip);
        }
      } catch (er) { say(h("div", { class: "hint err" }, "⛔ " + er.message)); }
    }) }, "🔄 حدّث من GitHub");
    fileIn.addEventListener("change", async () => {
      const f = fileIn.files[0]; if (!f) return; fileIn.value = "";
      try { say(h("div", { class: "hint" }, `نقرأ «${f.name}»…`)); const buf = new Uint8Array(await f.arrayBuffer()); await review(await U.inspect(await U.readZip(buf), cur, buf), `ملف ${f.name}`, null, buf); }
      catch (er) { say(h("div", { class: "hint err" }, "⛔ " + er.message)); }
    });
    const zipBtn = h("button", { class: "btn", id: "updFile", type: "button", onclick: () => fileIn.click() }, "📦 أو من ملف zip…");
    const cloneBtn = canWrite ? h("button", { class: "btn p", id: "updCloneBtn", type: "button", onclick: () => cloneFlow() }, "🚚 جهّز مجلد ثابت (الأسهل)") : null;
    const linkBtn = canWrite ? h("button", { class: "btn", id: "updLinkBtn", type: "button", onclick: async () => { const d = await pickTarget(); if (d) say(h("div", { class: "ok" }, `✔ تم ربط مجلد الإضافة «${d.name}» — من الحين أي تحديث ينطبق مباشرة.`)); } }, "🔗 اربط مجلد الإضافة") : null;
    refreshLink(); drawSrc();
    return h("div", { class: "card", id: "updateCard" }, h("h2", {}, "تحديث البرنامج"),
      h("p", { class: "hint" }, "إصدارك الحالي: ", h("b", { id: "updVer", dir: "ltr" }, cur.version), ". بياناتك محفوظة في المتصفح بهوية الإضافة — تبقى مع أي تحديث. الشي الوحيد اللي يمسحها هو «إزالة» الإضافة، ولهذا نحفظ لك نسخة تلقائية ترجّعها بضغطة."),
      h("div", { class: "card", id: "updEasy", style: "background:var(--panel2,rgba(43,185,141,.08));margin:8px 0" }, h("b", {}, "الطريقة الأسهل (بدون أي ربط مجلدات):"),
        h("ol", { style: "margin:6px 0;padding-inline-start:20px;line-height:1.9" },
          h("li", {}, "نزّل ملف الإضافة الجديد (zip) — ولا تفكّه."),
          h("li", {}, "افتح صفحة الإضافات: ", h("button", { class: "btn sm", type: "button", id: "updOpenExt", onclick: () => ext.tabs.create({ url: "chrome://extensions" }) }, "افتح chrome://extensions"), " وتأكد إن «وضع المطور» شغّال."),
          h("li", {}, "اسحب الملف (zip أو المجلد المفكوك) وأفلته على الصفحة — الإضافة تتحدّث وبياناتك تبقى."),
          h("li", {}, "لو رفضت أو قالت «موجودة»: اضغط «إزالة» على القديمة، اسحب الملف مرة ثانية، وبعدها في أول شاشة اضغط ", h("b", {}, "«↩ عندي نسخة احتياطية»"), " وكل بياناتك ترجع.")),
        h("div", { class: "row" }, h("button", { class: "btn p", type: "button", id: "updBackupNow", onclick: async (e) => { await UI.busy(e.target, async () => { const env = await HA.backup.collect({ includeKeys: true }); UI.download(`tawzeef-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(env)); await HA.store.patch("settings", (st) => ({ ...st, autoBackupAt: Date.now() }), {}); UI.toast("حفظنا نسخة احتياطية في التنزيلات — احتفظ فيها قبل أي إزالة", 5000); }); } }, "⬇ احفظ نسخة احتياطية الحين"), h("span", { class: "hint", style: "margin:0" }, "(فيها إعداداتك ومفاتيح الـAPI — الملف سرّي، لا ترسله لأحد). نسوي نسخة تلقائية كل يومين وإنت فاتح الإضافة."))),
      h("div", { class: "grid g2" }, UI.field("مستودع GitHub (عام)", h("div", { class: "row", style: "flex-wrap:nowrap" }, h("div", { style: "flex:1;min-width:0" }, repoIn), h("button", { class: "btn", id: "updSave", type: "button", onclick: saveRepo }, "حفظ")), "المستودع اللي فيه ملفات الإضافة نفسها (محتوى المجلد المفكوك: manifest.json وبقية الملفات). ما تحتاج zip ولا Release — نقرأ الملفات مباشرة.")),
      h("div", { id: "updSrc", style: "margin:4px 0 8px" },
        h("div", { class: "row", style: "gap:8px;flex-wrap:wrap;align-items:center" }, srcBadge, checkBtn, resetBtn), srcInfo,
        h("p", { class: "hint", style: "margin:6px 0 0" }, `ليش تكتب المستودع؟ عشان البرنامج يتحدّث مباشرة من GitHub بضغطة، بدون ما تنزّل ملف zip وتفكّه بنفسك. وتقدر تغيّره لو تبي تجرّب نسخة ثانية (fork) أو تبدّل بين مستودعات. ننصح بالمستودع الرسمي ${U.OFFICIAL} — هو الافتراضي.`)),
      h("label", { class: "row", style: "gap:8px;align-items:center;margin:8px 0" }, auto, h("span", {}, "فحص تلقائي كل يوم وإشعار لما تنزل نسخة جديدة (ما يثبّت شي لوحده).")),
      h("div", { class: "row" }, fileIn, ghBtn, zipBtn),
      out);
  }

  async function dataCard(log) {
    const stats = h("p", { class: "hint", id: "dataStats" }), undoBox = h("div", { id: "undoBox" });
    const drawStats = async () => {
      const o = await ext.storage.local.get(["recruiters", "apps", "jobs", "docs", "cv"]), n = (x) => Object.keys(x || {}).length;
      const bytes = await ext.storage.local.getBytesInUse?.(null).catch(() => 0);
      stats.textContent = `محفوظ على جهازك الحين: ${fmtN(n(o.recruiters))} مسؤول، ${fmtN(n(o.apps))} طلب، ${fmtN(n(o.jobs))} وظيفة، ${fmtN((o.docs || []).length)} مستند${o.cv ? "، والسيرة" : ""}${bytes ? " — " + (bytes / 1048576).toFixed(1) + " م.ب" : ""}.`;
    };
    const drawUndo = async () => {
      const u = await HA.backup.undoInfo();
      undoBox.replaceChildren(u ? h("div", { class: "row", style: "margin-top:8px" }, h("button", { class: "btn", id: "bkUndo", onclick: async (e) => { if (!confirm("يرجّع بياناتك كما كانت قبل آخر استعادة. متأكد؟")) return; await UI.busy(e.target, async () => { try { const r = await HA.backup.undo(); await refreshAfter(); UI.toast(`تم التراجع (${r.keys} قسم)`); } catch (er) { UI.toast(er.message, 6000); } }); } }, "↩ تراجع عن آخر استعادة"), h("span", { class: "hint" }, `آخر استعادة: ${new Date(u.at).toLocaleString("ar-SA-u-nu-latn")}`)) : null);
    };
    const refreshAfter = async () => { await drawStats(); await drawUndo(); await refreshData(); };
    const keysChk = h("input", { type: "checkbox", id: "bkKeys", checked: true, style: "width:20px;height:20px;min-height:0;accent-color:var(--brand)" });
    const bkDate = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
    const doExport = async (e) => UI.busy(e.target, async () => {
      try {
        const env = await HA.backup.collect({ includeKeys: keysChk.checked }), c = env.counts;
        UI.download(`tawzeef-backup-${bkDate()}.json`, JSON.stringify(env));
        UI.toast(`تم التصدير: ${c.recruiters} مسؤول، ${c.apps} طلب، ${c.docs} مستند${env.includesKeys ? " (مع مفاتيحك — احفظ الملف بأمان)" : ""}`, 6000);
      } catch (er) { UI.toast("تعذّر التصدير: " + er.message, 6000); }
    });
    drawStats(); drawUndo();
    /* the automatic copy in Downloads: OFF unless the person switches it on, and never with his keys */
    const abChk = h("input", { type: "checkbox", id: "autoBackupOn", checked: S.settings.autoBackup === true || undefined, style: "width:20px;height:20px;min-height:0;accent-color:var(--brand)" });
    abChk.addEventListener("change", async () => { S.settings.autoBackup = abChk.checked; await saveSettings(); UI.toast(abChk.checked ? "بنحفظ نسخة احتياطية في التنزيلات كل يومين (بدون مفاتيحك)" : "ما بننزّل أي نسخة لحالنا", 4000); });
    return h("div", { class: "card", id: "dataCard" }, h("h2", {}, "البيانات والنسخ الاحتياطي"),
      h("label", { class: "row", for: "autoBackupOn", style: "gap:8px;cursor:pointer;margin:6px 0" }, abChk, h("span", {}, "نسخة احتياطية تلقائية في التنزيلات كل يومين (بدون مفاتيحك)")),
      h("p", { class: "hint" }, "الحفظ تلقائي: كل تعديل (بياناتك، السيرة، المسؤولون، القوالب، الإعدادات) يُحفظ فوراً في تخزين المتصفح على جهازك، ولا يضيع بإغلاق المتصفح ولا بإعادة تحميل الإضافة أو تحديثها. حذف الإضافة نفسها من المتصفح يمسح بياناتها — صدّر نسخة قبل ما تحذفها."), stats,
      h("div", { class: "row", style: "margin:10px 0" },
        h("button", { class: "btn p", id: "refreshData", onclick: (e) => UI.busy(e.target, () => refreshData().catch((er) => UI.toast("تعذّر التحديث: " + er.message, 6000))) }, "🔄 تحديث البيانات"),
        h("span", { class: "hint" }, "يعيد قراءة بياناتك من التخزين ويحدّث الشاشة بدون ما يمسح اللي تكتبه.")),
      h("h3", {}, "نسخة احتياطية"),
      h("div", { class: "row" },
        h("button", { class: "btn", id: "bkExport", onclick: doExport }, "⬇ تصدير نسخة احتياطية (JSON)"),
        h("button", { class: "btn", id: "bkImport", onclick: () => chooseBackup(refreshAfter) }, "⬆ استيراد نسخة احتياطية")),
      h("label", { class: "row", style: "gap:8px;align-items:center;margin:8px 0" }, keysChk, h("span", {}, "أضمّن مفاتيح الذكاء الاصطناعي (مفعّل افتراضياً عشان الاسترجاع ينقل كل شي — الملف يصير سرّي، لا ترسله لأحد). ما نصدّر رمز Gmail أبداً: تربطه من جديد.")),
      h("p", { class: "hint" }, "النسخة تشمل: بياناتك، السيرة والصورة والمستندات، الهدف الوظيفي، الإعدادات والقوالب، المسؤولين وحالاتهم، الطلبات والوظائف. قائمة المسؤولين الجاهزة ما تنصدّر (ترجع مع الإضافة) — بس اللي راسلتهم."), undoBox,
      h("div", { class: "row", style: "margin-top:14px;border-top:1px solid var(--line);padding-top:12px" },
        h("button", { class: "btn danger", onclick: async () => { if (confirm("يمسح كل بياناتك وسيرتك وإعداداتك من هذا المتصفح، وما يمكن التراجع عنه. صدّرت نسخة احتياطية؟ متأكد تبي تمسح؟")) { await send({ type: "gmail:disconnect" }).catch(() => {}); await ext.storage.local.clear(); location.hash = "welcome"; location.reload(); } } }, "مسح كل شيء")));
  }

  /* the channels that are switched on (settings «حساباتي والتقديم»): e-mail, LinkedIn, Jadarat, Bayt, the rest, and recruiters */
  async function orderOnly() {
    const en = (await HA.applySettings()).enabled || {}, on = (id) => en[id] !== false, set = new Set(["recruiters"]);
    if (on("gmail")) set.add("email"); if (on("linkedin")) set.add("linkedin"); if (on("jadarat")) set.add("jadarat"); if (on("bayt")) set.add("bayt");
    if (["gulftalent", "naukrigulf", "indeed", "awamir", "ejob3"].some(on)) set.add("others");
    return set;
  }
  /* Settings: 7 sections, one at a time. Every card is the same one as before (same controls, same saved keys) — only where it sits changed. */
  const SET_SECS = [["account", "حسابي وسيرتي", "👤"], ["goal", "هدفي الوظيفي", "🎯"], ["sites", "المواقع والتقديم", "🌐"], ["notify", "الإشعارات", "🔔"], ["look", "المظهر واللغة", "🎨"], ["data", "البيانات والنسخ", "💾"], ["adv", "متقدم", "⚙"]];
  function settingsLayout(wrap, C) {
    const [me, goal, sites, gmail, answers, prefs, order, req, review, extc, mail, ai, agent, data, upd] = C;
    const adv = [
      ["التقديم", [["إجاباتي الجاهزة", answers], ["ترتيب الأتمتة", order], ["فحص السيرة قبل التقديم", req],
        ["مراجعة قبل الإرسال", review], ["مواقع الشركات", extc]]],
      ["الرسائل والذكاء الاصطناعي", [["رسالة التقديم بالإيميل", mail], ["إعدادات الذكاء الاصطناعي", ai], ["الوكيل الذكي", agent]]],
      ["الإضافة", [["تحديث الإضافة", upd]]],
    ];
    const body = {
      account: [me, (() => { const slot = h("div"); portalsCard().then((c) => slot.replaceWith(c)).catch(() => {}); return slot; })(), h("div", { class: "card set-link" }, h("div", {}, h("b", {}, "سيرتي الذاتية"), h("div", { class: "hint" }, "ارفع سيرتك أو حدّثها، وشوف فحص ATS.")), h("button", { class: "btn", type: "button", onclick: () => nav("cv") }, "افتح السيرة ←"))],
      goal: [goal],
      sites: [sites, searchPagesCard(), prefs, gmail],
      notify: [notifyCard()],
      look: [h("div", { class: "card" }, h("h2", {}, "المظهر واللغة"),
        h("div", { class: "set-row" }, h("div", {}, h("b", {}, "المظهر"), h("div", { class: "hint" }, "تلقائي يتبع إعداد جهازك.")), UI.themeSeg()),
        h("div", { class: "set-row" }, h("div", {}, h("b", {}, "جولة «كيف يشتغل»"), h("div", { class: "hint" }, "أربع بطاقات قصيرة تعرّفك على البرنامج.")), h("button", { class: "btn", type: "button", id: "tourAgain", onclick: () => { nav("jobs"); setTimeout(() => tour(true), 300); } }, "شغّل الجولة")))],
      data: [data],
      adv: [...adv.map(([label, sections]) => h("section", { class: "settings-group" },
        h("h3", {}, label), sections.map(([title, card]) => sectionFold(title, card)))),
        h("a", { class: "btn", href: ext.runtime.getURL("debug/index.html"), target: "_blank", id: "openDebug" }, "🐞 افتح صفحة التشخيص")],
    };
    const want = location.hash.split("/")[1], first = SET_SECS.some(([k]) => k === want) ? want : "account";
    const panes = {}, menu = h("nav", { class: "set-menu", "aria-label": "أقسام الإعدادات" });
    const show = (k) => {
      for (const [id, el] of Object.entries(panes)) el.hidden = id !== k;
      menu.querySelectorAll("button").forEach((b) => b.setAttribute("aria-current", b.dataset.sec === k ? "page" : "false"));
      { const cur = menu.querySelector("button[aria-current=page]"); if (cur && menu.scrollWidth > menu.clientWidth) menu.scrollTo({ left: cur.offsetLeft - (menu.clientWidth - cur.offsetWidth) / 2 }); }
      history.replaceState(null, "", "#settings/" + k); window.scrollTo(0, 0);
    };
    for (const [k, label, ic] of SET_SECS) {
      menu.append(h("button", { type: "button", "data-sec": k, onclick: () => show(k) }, h("span", { "aria-hidden": "true" }, ic), label));
      panes[k] = h("section", { class: "set-pane", "aria-label": label }, ...body[k]);
    }
    const safe = h("div", { class: "set-safe", role: "note" }, (S.settings.apply?.liSubmit !== false ? `🛡 ما يكتب كلمات مرور أو ${(S.settings.agent?.gmailCodes === true ? "رمز الجوال" : "رموز تحقق")} أو أرقام هوية أبداً.` : `🛡 ما يكتب كلمات مرور أو ${(S.settings.agent?.gmailCodes === true ? "رمز الجوال" : "رموز تحقق")} أو أرقام هوية أبداً، وفي LinkedIn أنت تضغط زر الإرسال بنفسك.`));
    wrap.append(h("header", { class: "row space page-heading" }, h("h1", {}, "الإعدادات"),
      h("a", { class: "section-back", href: "#jobs" }, "العودة إلى الوظائف")),
      safe, h("div", { class: "set-wrap" }, menu, h("div", { class: "set-body" }, ...Object.values(panes))));
    show(first);
  }
  /* searching reads each site in ONE background tab (no windows, no focus); this shows the pages instead, with the green bar and the live card */
  function searchPagesCard() {
    const c = h("input", { type: "checkbox", role: "switch", id: "showSearch", checked: (S.settings.auto || {}).showSearch === true || undefined });
    c.addEventListener("change", async () => { S.settings.auto = { ...(S.settings.auto || {}), showSearch: c.checked }; await saveSettings(); UI.toast(c.checked ? "صفحات البحث بتظهر لك وهي تشتغل" : "البحث يشتغل بالخلفية — بدون نوافذ ولا تبويبات تظهر لك"); });
    return h("div", { class: "card" }, h("label", { class: "set-row", for: "showSearch" }, h("div", {}, h("b", {}, "اعرض صفحات البحث"), h("div", { class: "hint" }, "مطفأ: البحث بالخلفية بتبويب واحد لكل موقع، بدون نوافذ.")), c));
  }
  /* 🔔 notifications: all on/off, each kind, quiet hours, group many into one (settings.notify; lib/notify.js reads it) */
  function notifyCard() {
    const N = HA.notify, cfg = () => N.cfgOf(S.settings), save = async (fn) => { const c = cfg(); fn(c); S.settings.notify = c; await saveSettings(); paint(); };
    const sw = (id, on, onchange) => { const c = h("input", { type: "checkbox", role: "switch", id, checked: on || undefined }); c.addEventListener("change", () => onchange(c.checked)); return c; };
    const box = h("div");
    const paint = async () => {
      const c = cfg(), perm = await N.permission();
      const time = (k) => { const i = h("input", { type: "time", id: "nq" + k, value: c.quiet[k], disabled: !c.quiet.on || undefined }); i.addEventListener("change", () => save((x) => { x.quiet[k] = i.value || x.quiet[k]; })); return i; };
      box.replaceChildren(
        perm === "denied" ? h("div", { class: "set-warn" }, "المتصفح قافل تنبيهات سطح المكتب — بتلقاها في 🔔 وشارة الأيقونة. تفتحها من إعدادات المتصفح ← الإشعارات.") : null,
        h("label", { class: "set-row", for: "nOn" }, h("div", {}, h("b", {}, "التنبيهات"), h("div", { class: "hint" }, "لو طفّيتها تبقى في قائمة 🔔 فقط.")), sw("nOn", c.on, (v) => save((x) => { x.on = v; }))),
        h("div", { class: "set-group", "aria-disabled": String(!c.on) }, N.TYPES.map((t) => h("label", { class: "set-row", for: "nT" + t.id }, h("div", {}, h("b", {}, t.ar), t.sub ? h("div", { class: "hint" }, t.sub) : null), sw("nT" + t.id, c.types[t.id] !== false, (v) => save((x) => { x.types[t.id] = v; }))))),
        h("label", { class: "set-row", for: "nQ" }, h("div", {}, h("b", {}, "ساعات الهدوء"), h("div", { class: "hint" }, "ما يطلع تنبيه بهالوقت — يبقى في 🔔.")), sw("nQ", c.quiet.on, (v) => save((x) => { x.quiet.on = v; }))),
        h("div", { class: "set-row sub" }, h("label", { for: "nqfrom" }, "من"), time("from"), h("label", { for: "nqto" }, "إلى"), time("to")),
        h("label", { class: "set-row", for: "nG" }, h("div", {}, h("b", {}, "اجمع التنبيهات المتشابهة"), h("div", { class: "hint" }, "وقت التشغيل الطويل: تنبيه واحد بعدد، بدل عشرات.")), sw("nG", c.group, (v) => save((x) => { x.group = v; }))));
    };
    paint();
    return h("div", { class: "card" }, h("h2", {}, "الإشعارات"), box);
  }
  async function viewSettings(profileSection) {
    const wrap = h("section", { class: profileSection ? "focused-page" : "settings-page" });
    $main.replaceChildren(wrap);
    if (profileSection === "goal") {
      wrap.append(profileHeading("هدفي الوظيفي"), h("div", { class: "card" },
        goalsEditor(() => send({ type: "rescore" }).catch(() => {}))));
      return;
    }
    const p = S.profile || (S.profile = {}), NI = {}, nameHint = pairHint(() => p, async (fl) => { Object.assign(p, fl); await HA.store.set("profile", p); for (const k in fl) if (NI[k]) NI[k].value = fl[k]; UI.toast("تم تحديث الاسم وحفظه"); }), PH = { firstName: "مثال: إبراهيم، عبدالله", lastName: "مثال: العسيري، الزهراني", firstNameEn: "Example: Ibrahim, Abdullah", lastNameEn: "Example: Alasiri, Alzahrani", email: "اختياري", phone: "اختياري" }, inp = (k, type = "text") => { const i = h("input", { type, value: p[k] || "", placeholder: PH[k] || "", dir: type === "email" || type === "tel" || /En$/.test(k) ? "ltr" : "auto" }); i.addEventListener("change", async () => {
      const v = i.value.trim();
      if (/^(firstName|lastName)$/.test(k) && !HA.names.arabicOnly(v)) { i.value = p[k] || ""; return UI.toast("الاسم العربي لازم يكون بحروف عربية.", 5000); }
      if (/^(firstName|lastName)En$/.test(k) && !HA.names.latinOnly(v)) { i.value = p[k] || ""; return UI.toast("الاسم الإنجليزي لازم يكون بحروف إنجليزية.", 5000); }
      p[k] = v; await HA.store.set("profile", p); UI.toast("تم الحفظ");
      if (/^(firstName|lastName)(En)?$/.test(k)) nameHint.update(/En$/.test(k) ? "en" : "ar");
    }); NI[k] = i; return i; };
    const citySel = h("select", { id: "cityS" }, h("option", { value: "" }, "— اختر مدينتك —"), HA.CITIES.map((c) => h("option", { value: c[1], selected: p.city === c[1] }, c[0])));
    citySel.addEventListener("change", async () => { p.city = citySel.value; await HA.store.set("profile", p); UI.toast((await addCityToGoals(p.city)) ? "حفظنا مدينتك وأضفناها لأماكن التقديم" : "تم الحفظ"); });
    const me = h("div", { class: "card" }, h("h2", {}, "بياناتي"), photoBlock(), h("div", { class: "grid g2" }, UI.field("الاسم الأول (عربي)", inp("firstName")), UI.field("الاسم الأخير (عربي)", inp("lastName")), UI.field("First name (English)", inp("firstNameEn")), UI.field("Last name (English)", inp("lastNameEn"))), nameHint.el, h("div", { class: "grid g2" }, UI.field("الإيميل (يفضّل إضافته)", inp("email", "email"), "إضافة الإيميل تمكّن الإضافة من إرسال الرسائل مباشرة لمديري ومسؤولي التوظيف."), UI.field("الجوال (اختياري)", inp("phone", "tel")), UI.field("مدينتك (تُضاف لأماكن التقديم)", citySel)), eduFields(true).el);
    if (profileSection === "account") {
      wrap.append(profileHeading("بياناتي"), me);
      return;
    }
    const log = await HA.store.get("log", []);
    const C = [me,
      h("div", { class: "card" }, h("h2", {}, "هدفي الوظيفي"), goalsEditor(() => send({ type: "rescore" }).catch(() => {}))),
      h("div", { class: "card" }, h("h2", {}, "المنصات"), platformsBlock()),
      h("div", { class: "card" }, h("h2", {}, "Gmail"), gmailBlock()),
      h("div", { class: "card" }, h("h2", {}, "إجاباتي الجاهزة للتقديم"), answersBlock()),
      h("div", { class: "card" }, h("h2", {}, "طريقة التقديم"), applyPrefsBlock()),
      h("div", { class: "card", id: "orderCard" }, h("h2", {}, "ترتيب الأتمتة: طابور أو دفعة وحدة"), h("p", { class: "hint", style: "margin-top:0" }, "المواقع المفعّلة فقط."), HA.autoui.orderBox(S.settings.auto || {}, { id: "stOrder", only: await orderOnly() })),
      h("div", { class: "card", id: "reqCard" }, h("h2", {}, "فحص السيرة قبل التقديم"), (() => { const c = h("input", { type: "checkbox", id: "reqCheck", checked: (S.settings.apply || {}).reqCheck !== false || undefined }); c.addEventListener("change", async () => { S.settings.apply = { ...(S.settings.apply || {}), reqCheck: c.checked }; await saveSettings(); UI.toast(c.checked ? "بنفحص مطابقة سيرتك للمتطلبات قبل كل تقديم" : "ما بنفحص المطابقة — نقدّم مباشرة", 3500); }); const st = h("input", { type: "checkbox", id: "reqStrict", checked: (S.settings.apply || {}).strict !== false || undefined }); st.addEventListener("change", async () => { S.settings.apply = { ...(S.settings.apply || {}), strict: st.checked }; await saveSettings(); UI.toast(st.checked ? "تقديم صارم: ما نقدّم على اللي بعيد عن مجالك أو ما تطابقه سيرتك" : "تنبيه فقط: نكمّل التقديم ونكتب لك التنبيه", 4000); });
        return h("div", {}, h("label", { class: "row", for: "reqCheck", style: "gap:8px;cursor:pointer" }, c, h("span", {}, "قارن سيرتي بمتطلبات كل وظيفة، ونبّهني في «طلباتي».")),
          h("label", { class: "row", for: "reqStrict", style: "gap:8px;cursor:pointer;margin-top:6px" }, st, h("span", {}, "تقديم صارم: تخصصي فقط + الوظائف العامة (خدمة عملاء، استقبال…)."))); })()),
      h("div", { class: "card", id: "reviewCard" }, h("h2", {}, "مراجعتك قبل الإرسال"), (() => {
        const n = h("input", { type: "number", id: "reviewSecs", min: 0, max: 120, style: "width:80px", value: String((S.settings.apply || {}).reviewSecs ?? 10) });
        n.addEventListener("change", async () => { const v = Math.max(0, Math.min(120, Number(n.value) || 0)); S.settings.apply = { ...(S.settings.apply || {}), reviewSecs: v }; await saveSettings(); UI.toast(v ? `بتظهر لك لوحة مراجعة ${v} ثانية قبل كل إرسال (تلغي أو تعدّل بنفسك)` : "بدون لوحة مراجعة — يرسل مباشرة", 4500); });
        const x = h("input", { type: "checkbox", id: "liExtOn", checked: (S.settings.apply || {}).liExternal === true || undefined });
        x.addEventListener("change", async () => { S.settings.apply = { ...(S.settings.apply || {}), liExternal: x.checked }; await saveSettings(); UI.toast(x.checked ? "بنجرب وظايف LinkedIn الخارجية (Apply ↗) بالسكربت" : "وظايف LinkedIn الخارجية تنترك لك — التركيز على Easy Apply", 4500); });
        return h("div", {}, h("p", { class: "hint" }, "لوحة بإجاباتك وعدّاد قبل كل «Submit»: قدّم، ألغِ، أو عدّل بنفسك. 0 = بدون لوحة."),
          h("label", { class: "row", for: "reviewSecs", style: "gap:8px" }, h("span", {}, "ثواني المراجعة قبل الإرسال:"), n),
          h("label", { class: "row", for: "liExtOn", style: "gap:8px;cursor:pointer;margin-top:8px" }, x, h("span", {}, "جرّب وظائف LinkedIn اللي تقديمها على موقع الشركة (تجريبي).")));
      })()),
      h("div", { class: "card", id: "extCard" }, h("h2", {}, "التقديم على مواقع الشركات (الروابط الخارجية)"), (() => {
        const c = h("input", { type: "checkbox", id: "extOn", checked: (S.settings.apply || {}).external !== false || undefined }), stt = h("span", { class: "hint", id: "extState" }, "…");
        const refresh = async () => { let ok = false; try { ok = await ext.permissions.contains({ origins: ["*://*/*"] }); } catch { /* */ } stt.textContent = ok ? "✔ الإذن مفعّل" : "⚠ الإذن غير مفعّل — اضغط «اسمح بمواقع الشركات»"; return ok; };
        c.addEventListener("change", async () => { S.settings.apply = { ...(S.settings.apply || {}), external: c.checked }; await saveSettings(); UI.toast(c.checked ? "بنجرب نقدّم على روابط الشركات بالسكربت" : "روابط الشركات تطلع لك للتقديم اليدوي", 3500); });
        const allow = h("button", { class: "btn sm p", type: "button", id: "extAllow", onclick: async () => { let ok = false; try { ok = await ext.permissions.request({ origins: ["*://*/*"] }); } catch { /* */ } await refresh(); UI.toast(ok ? "تم — نقدر نفتح مواقع الشركات" : "ما انمنح الإذن", 3500); } }, "اسمح بمواقع الشركات");
        refresh();
        return h("div", {}, h("label", { class: "row", for: "extOn", style: "gap:8px;cursor:pointer" }, c, h("span", {}, "قدّم على روابط مواقع الشركات إذا ما تحتاج حساب.")),
          h("label", { class: "row", for: "trustedOn", style: "gap:8px;cursor:pointer;margin-top:8px" }, (() => { const t = h("input", { type: "checkbox", id: "trustedOn", checked: (S.settings.apply || {}).trusted !== false || undefined }); t.addEventListener("change", async () => { S.settings.apply = { ...(S.settings.apply || {}), trusted: t.checked }; await saveSettings(); UI.toast(t.checked ? "لو LinkedIn تجاهل الضغط، نجرب ضغطة حقيقية من المتصفح" : "ما نستخدم الضغطة الحقيقية", 3500); }); return t; })(), h("span", {}, "ضغطة حقيقية إذا LinkedIn تجاهل الزر (يطلب إذن «debugger»).")),
          h("div", { class: "row", style: "gap:8px;margin-top:6px" }, allow, stt),
          h("div", { class: "hint" }, "ما ننشئ حسابات ولا نسجّل دخول ولا نعلّم خانات الموافقة على الشروط — لو الموقع يطلب ذلك يتوقف ويرجع لك."));
      })()),
      h("div", { class: "card" }, h("h2", {}, "رسالة التقديم بالإيميل"), mailBlock()),
      h("div", { class: "card" }, h("h2", {}, "وكيل الذكاء الاصطناعي"), aiBlock()),
      h("div", { class: "card" }, h("h2", {}, "الوكيل الذكي (يشتغل في متصفحك)"), await agentBlock()),
      await dataCard(log), updateCard()];
    settingsLayout(wrap, C);
  }

  /* ================= boot ================= */
  (async () => {
    await load();
    document.getElementById("tools")?.append(...[UI.floatButton?.()].filter(Boolean), UI.themeButton(), UI.bell((n) => {    // 📌 floating panel (app/float.js)    // top bar: Light / Dark / Automatic, and the 🔔 list
      if (n.target === "review") return send({ type: "review:open" }).catch(() => nav("apps"));
      nav(n.target || "jobs");
    }));
    await HA.store.get("pendingUpdate", null).then(async (pu) => {      // after an in-app update: say what REALLY runs now (the browser decides, not the file we wrote)
      if (!pu || Date.now() - (pu.at || 0) > 36e5) { if (pu) await HA.store.remove("pendingUpdate"); return; }
      await HA.store.remove("pendingUpdate"); const now = ext.runtime.getManifest().version;
      await HA.store.patch("meta", (x) => ({ ...x, seen: true }), {});
      if (now === pu.to) UI.toast(`✔ الإضافة شغّالة الحين على النسخة ${now}.`, 7000);
      else UI.toast(`الملفات انكتبت (${pu.to}) لكن المتصفح لسا شغّال على ${now}. افتح chrome://extensions واضغط ⟳ (إعادة التحميل) عند «مساعد التوظيف». لو ما تغيّر الرقم فالمجلد اللي اخترته مو اللي المتصفح محمّل منه.`, 20000);
    }).catch(() => {});
    HA.store.get("meta", null).then(async (m) => { if (m?.reason === "update" && !m.seen && Date.now() - (m.at || 0) < 864e5) { await HA.store.patch("meta", (x) => ({ ...x, seen: true }), {}); UI.toast(`تم تحديث الإضافة إلى ${m.version}${m.prevVersion ? " (من " + m.prevVersion + ")" : ""} — بياناتك كما هي.`, 8000); } }).catch(() => {});
    ensureLogos().catch(() => {});
    /* a safety copy in Downloads every 2 days while the app is open: if the extension is ever removed (the only thing that wipes its data), «↩ عندي نسخة احتياطية» brings everything back */
    (async () => { try { const st = await HA.store.get("settings", {}), pr = await HA.store.get("profile", null); if (!pr || st.autoBackup !== true || Date.now() - (st.autoBackupAt || 0) < 2 * 864e5) return; const env = await HA.backup.collect({ includeKeys: false }); UI.download(`tawzeef-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(env)); await HA.store.patch("settings", (x) => ({ ...x, autoBackupAt: Date.now() }), {}); UI.toast("حفظنا نسخة احتياطية تلقائية في التنزيلات (بدون مفاتيحك) — توقفها من الإعدادات ← البيانات", 6000); } catch { /* */ } })();
    if (!location.hash) location.hash = S.onboarded ? "jobs" : "welcome";
    route();
    /* [PERF] how long this page took to show, and how often storage changes make it redraw (numbers only, to Live Debug) */
    try {
      const perfLog = (msg, did) => HA.ext.runtime.sendMessage({ type: "dev:log", e: { src: "AUTO", kind: "info", msg: "[PERF] dashboard " + msg, did } }).catch(() => {});
      requestAnimationFrame(() => setTimeout(() => perfLog(`opened in ${Math.round(performance.now())} ms`, { ms: Math.round(performance.now()) }), 0));
      let ev = 0, bytes = 0; const keys = {};
      HA.ext.storage.onChanged.addListener((c, area) => { if (area !== "local") return; ev++; for (const k in c) { const b = JSON.stringify(c[k].newValue ?? null).length; bytes += b; keys[k] = (keys[k] || 0) + 1; } });
      setInterval(() => { if (!ev) return; perfLog(`${ev} storage changes in the last 60 s (${Math.round(bytes / 1024)} KB re-read): ${Object.entries(keys).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, n]) => `${k}×${n}`).join(", ")}`, { events: ev, kb: Math.round(bytes / 1024), keys: { ...keys } }); ev = 0; bytes = 0; for (const k in keys) delete keys[k]; }, 60e3);
    } catch { /* */ }
  })().catch((e) => { $main.replaceChildren(h("div", { class: "card" }, h("h2", {}, "تعذّر تشغيل الواجهة"), h("pre", { dir: "ltr" }, String(e.stack || e)))); });
})(globalThis);
