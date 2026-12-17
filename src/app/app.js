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

  /* the jobs the person ticked survive page changes */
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
    if (!load.sel) { load.sel = true; const sel = await HA.store.get("selection", {}); SEL.load(sel.jobs); }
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
      err, h("div", { class: "row space", style: "margin-top:12px" }, h("span"), next));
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
    return h("div", { class: "card" }, h("h2", {}, "ارفع سيرتك الذاتية"), h("p", { class: "lead" }, "نفحصها فوراً بمعايير أنظمة تتبّع المتقدمين (ATS) ونعطيك تعديلات واضحة. هي نفسها السيرة التي تُرفق مع الإيميل وتُرفع في نماذج التقديم. "), out,
      (() => { const slot = h("div", { class: "hint" }, "…"); docsBlock().then((el) => slot.replaceWith(el)).catch(() => slot.remove()); return h("details", { class: "wiz-more", id: "wizDocs" }, h("summary", {}, "ارفع وثيقة التخرج وشهاداتك (اختياري)"), slot); })(),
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
  function platformsBlock(withConnect = true) {          // settings shows the choice only: signing in lives on «المواقع»
    const G = S.goals;
    const sum = h("p", { class: "hint", id: "platSummary", role: "status" });
    const drawSum = () => { const n = S.goals.platforms.map((id) => PNAME[id] || id); sum.className = n.length ? "hint ok" : "hint err"; sum.textContent = n.length ? `المنصات المختارة (${n.length}): ${n.join("، ")}` : "ما اخترت أي منصة بعد — اضغط على المنصة اللي تبيها."; };
    drawSum();
    const cp = connectPanel();
    const afterPick = (id) => {
      cp.draw();
      if (SITE_IDS.includes(id)) { UI.toast(withConnect ? `اخترت ${PNAME[id]} — اربط حسابك فيها: اضغط «سجّل دخول» في الأسفل.` : `اخترت ${PNAME[id]} — اربط حسابك فيها من «المواقع».`, 6000); checkPlatforms([id]); }
      else fetchListing(id);
      if (withConnect) setTimeout(() => cp.el.scrollIntoView?.({ block: "nearest", behavior: "smooth" }), 200);
    };
    return h("div", {}, h("div", { class: "chips" }, HA.PLATFORMS.map((p) => UI.chip([logoEl(p.id), p.ar], G.platforms.includes(p.id), async (on) => { await setPlatform(p.id, on); drawSum(); on ? afterPick(p.id) : cp.draw(); }))), sum, withConnect ? cp.el : h("a", { class: "btn sm", href: "#sites", style: "margin-top:4px" }, "🔗 الحسابات وتسجيل الدخول في «المواقع»"),
      h("details", { class: "how" }, h("summary", {}, "ملاحظات عن كل موقع"), h("ul", { class: "hint", style: "margin:4px 0;padding:0 18px" }, HA.PLATFORMS.map((p) => h("li", {}, `${p.ar}: ${p.note}`)))),
      h("p", { class: "hint" }, "البحث يفتح صفحات المنصات في تبويبات خلفية بحسابك أنت (لازم تكون مسجّل دخول). لا نخزّن كلمات سر ولا نضغط «إرسال» نيابة عنك في المواقع."));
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

  /* «المواقع المسجّل فيها»: the company sites the agent prepared or made an account on (agent.js → portals). Never a password: the browser keeps that. */
  async function portalsCard() {
    const ST = { prepared: ["جهّزنا التسجيل", "maybe"], verified: ["تم تأكيد الإيميل", "maybe"], registered: ["الحساب جاهز", "good"] };
    const box = h("div", { class: "card", id: "portalsCard" });
    const draw = async () => {
      const L = Object.values(await HA.store.get("portals", {})).sort((a, b) => (b.at || 0) - (a.at || 0)), vaultHosts = new Set(Object.keys(await HA.store.get("vault", {})));
      /* the password the tool made for this site: shown only on a click, hidden again after 30 s */
      const pwButton = (host) => { const out = h("bdi", { dir: "ltr", style: "font-family:monospace" }); let t;
        const b = h("button", { type: "button", class: "btn sm", onclick: async () => {
          if (out.textContent) { out.textContent = ""; b.textContent = "🔑 كلمة المرور"; return; }
          const r = await ext.runtime.sendMessage({ type: "vault:reveal", host }).catch(() => null);
          if (!r?.ok || !r.password) return UI.toast("ما قدرنا نفتحها — غيّر كلمة المرور من الموقع (نسيت كلمة المرور)");
          out.textContent = r.password; b.textContent = "إخفاء"; clearTimeout(t); t = setTimeout(() => { out.textContent = ""; b.textContent = "🔑 كلمة المرور"; }, 30e3);
        } }, "🔑 كلمة المرور");
        const c = h("button", { type: "button", class: "btn sm", onclick: async () => { const r = await ext.runtime.sendMessage({ type: "vault:reveal", host }).catch(() => null); if (r?.password) { await navigator.clipboard.writeText(r.password).catch(() => {}); UI.toast("نسخناها"); } } }, "انسخ");
        return h("span", { class: "row", style: "gap:6px" }, b, c, out); };
      box.replaceChildren(h("h2", {}, "المواقع المسجّل فيها"),
        h("p", { class: "hint", style: "margin-top:0" }, "مواقع الشركات اللي أنشأنا لك فيها حساب أو جهّزنا التسجيل (من «تقديم خارجي» في LinkedIn وغيره). كلمة المرور نسوّيها قوية ومختلفة لكل موقع، ومحفوظة مشفّرة في جهازك بس — تقدر تشوفها من هنا."),
        L.length ? h("ul", { class: "docs", id: "portalList" }, L.map((p) => h("li", {},
          h("div", {}, h("b", {}, p.name || p.host), " ", h("span", { class: `tag ${(ST[p.status] || [])[1] || ""}` }, (ST[p.status] || [p.status])[0]),
            h("div", { class: "hint" }, [h("bdi", {}, p.host), p.email ? h("span", {}, "الإيميل: ", h("bdi", {}, p.email)) : null, p.job ? h("span", {}, "أول وظيفة: ", h("bdi", {}, p.job)) : null, h("bdi", {}, new Date(p.at || p.firstAt).toLocaleDateString("en-GB"))].filter(Boolean).flatMap((x, i) => (i ? [" • ", x] : [x])))),
          h("div", { class: "row", style: "gap:6px;flex-wrap:wrap" }, p.url ? popLink(p.url, "افتح") : null, (vaultHosts.has(p.host) ? pwButton(p.host) : null),
            h("button", { type: "button", class: "btn sm danger", onclick: async () => {
              if (vaultHosts.has(p.host) && !confirm("نشيل الموقع وكلمة المرور المحفوظة له؟ انسخها أول لو تحتاجها — بعد الحذف ما ترجع.")) return;
              await HA.store.patch("portals", (m) => { delete m[p.host]; return m; }, {}); await ext.runtime.sendMessage({ type: "vault:del", host: p.host }).catch(() => {}); draw();
            } }, "شيل من القائمة")))))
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
          h("div", { class: "row", style: "margin-top:8px" }, h("button", { class: "btn sm p", id: "retryStalled", type: "button", disabled: !stuck.length || undefined, onclick: async (e) => { await UI.busy(e.target, async () => { try { await send({ type: "engine:start", ids: stuck }); UI.toast(`أعدنا المحاولة على ${stuck.length} وظيفة كانت موقوفة على أسئلة`, 5000); location.hash = "jobs"; } catch (er) { UI.toast(er.message, 6000); } }); } }, stuck.length ? `أعد محاولة ${stuck.length} وظيفة موقوفة على أسئلة صار لها جواب` : "ما فيه وظايف موقوفة تنتظر هالأجوبة")));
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

  function wizStep4(go) {
    return h("div", {},
      h("div", { class: "card" }, h("h2", {}, "المنصات"), platformsBlock()),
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
    ['#nav [data-view="sites"]', "المواقع", "حساباتك في مواقع التوظيف، ومواقع الشركات اللي سجّلنا لك فيها. تسجيل الدخول دائماً منك أنت."],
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

  const VIEWS = { jobs: viewJobs, sim: viewSim, apps: viewApps, profile: viewProfile, cv: viewCv, sites: viewSites, settings: viewSettings };
  /* every page opens with the same heading: title, one short line, and its actions on the other side */
  const pageHead = (title, lead, ...acts) => h("header", { class: "page-heading" }, h("div", { class: "ph-t" }, h("h1", {}, title), lead ? h("p", { class: "lead" }, lead) : null), acts.filter(Boolean).length ? h("div", { class: "ph-a" }, acts) : null);
  const firstStep = () => (!(S.profile?.firstName && S.profile?.lastName) ? 1 : !S.cv ? 2 : !(S.goals.tracks.length && goalsDone()) ? 3 : 4);
  /* external pages open in the small pop-up frame, one at a time (a middle-click still opens a normal tab) */
  const popLink = (url, label, cls = "btn sm") => h("a", { class: cls, href: url, target: "_blank", rel: "noopener" }, label);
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
  function route() {
    let [name, arg] = location.hash.replace(/^#/, "").split("/");
    if (name === "start") { history.replaceState(null, "", "#jobs"); name = "jobs"; }
    if (name === "dev") { history.replaceState(null, "", "#settings/adv"); name = "settings"; g.open(ext.runtime.getURL("debug/index.html"), "_blank"); }   // Live Debug is its own page now
    if (name === "welcome" || !S.onboarded) return wizard(name === "welcome" && S.step ? S.step : firstStep());
    $top.hidden = false; document.getElementById("shell").classList.remove("solo"); S.refreshJobs = null; autoCheck();
    S.view = VIEWS[name] ? name : "jobs";
    document.body.classList.add("nav-enter"); clearTimeout(route._t); route._t = setTimeout(() => document.body.classList.remove("nav-enter"), 700);   // the page-entrance motion plays when a page opens, never on a redraw
    const activeView = { cv: "profile", dev: "settings" }[S.view] || S.view;
    $top.querySelectorAll("#nav button").forEach((b) => b.setAttribute("aria-current", b.dataset.view === activeView ? "page" : "false")); drawNavBadge();
    { const cur = $top.querySelector("#nav button[aria-current=page]"), nav = cur?.parentElement; if (cur && nav.scrollWidth > nav.clientWidth) nav.scrollTo({ left: cur.offsetLeft - (nav.clientWidth - cur.offsetWidth) / 2 }); }          // phone: the menu is one scrolling row — keep the open page in view
    const shown = S.view === "profile" ? viewProfile(arg) : VIEWS[S.view]();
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
  const ACCT = [...ORDER.map((id) => { const p = HA.PLATFORMS.find((x) => x.id === id); return { id, ar: p.ar, kind: p.kind, mark: MARKS[id], tip: TIPS[id] }; })];
  const SITE_IDS = ACCT.filter((a) => a.kind === "site").map((a) => a.id);
  /* sites default to "the ones you chose"; Gmail defaults to "connected" (never on for an account that was never linked) */
  const enabled = () => { const ex = (S.settings.apply || {}).enabled || {}; return { ...Object.fromEntries(ACCT.map((a) => [a.id, (S.goals?.platforms || []).includes(a.id)])), ...ex }; };
  const applyOff = (j) => enabled()[j.source] === false;
  const setEnabled = async (id, on) => {
    S.settings.apply = { ...(S.settings.apply || {}), enabled: { ...((S.settings.apply || {}).enabled || {}), [id]: on } }; await saveSettings(); drawSide(); S.refreshJobs?.();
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

  async function profileCard(apps) {
    const p = S.profile || {}, photo = await HA.store.get("photoFile", null), st = applyStats(apps);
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
      h("div", { class: "wk", id: "weekStrip", "aria-label": "آخر 7 أيام" }, st.week.map((w) => h("div", { class: w.isToday ? "td" : "", title: `${w.k}: ${w.n} طلب` }, h("span", { class: "wn" }, String(w.n)), h("i", { style: `height:${Math.max(5, Math.round((w.n / mx) * 40))}px`, class: w.n ? "on" : "" }), h("small", {}, w.isToday ? "اليوم" : w.wd), h("small", { class: "dn" }, String(w.dn))))),
      sites.length ? h("div", { class: "row", style: "gap:6px;margin:8px 0 0" }, sites.slice(0, 6).map(([l, n]) => h("span", { class: "tag gray" }, `${l} ${n}`))) : null)),
      h("div", { class: "pc pc2" },
      HA.ai.ready({ ...HA.ai.DEFAULTS, ...(S.settings.ai || {}) }) ? null : h("p", { class: "hint", id: "aiHint" }, "اربط الذكاء الاصطناعي من «الإعدادات ← إعدادات متقدمة» عشان يكمّل الوكيل المواقع اللي ما يعرفها السكربت."),
      null), h("div", { class: "pc pc3" },
      null));
  }
  ext.storage.onChanged.addListener((c, area) => { if (area === "local" && (c.accounts || c.listingState || c.loginWatch)) { clearTimeout(refreshPanels._t); refreshPanels._t = setTimeout(refreshPanels, 150); } });
  ext.storage.onChanged.addListener((c, area) => { if (area === "local" && c.apps && S.view === "sites") { clearTimeout(drawSide._ta); drawSide._ta = setTimeout(drawSide, 700); } });
  /* the name verdict in the side panel follows the profile / CV (only that line is redrawn — the rest of the panel is left alone) */
  const sideNameLine = () => nameLine("nameStat", () => { location.hash = "#cv"; });
  ext.storage.onChanged.addListener((c, area) => { if (area === "local" && (c.profile || c.cv)) { if (c.cv?.newValue && JSON.stringify(c.cv.newValue) !== JSON.stringify(S.cv)) S.cv = c.cv.newValue; if (c.profile?.newValue && JSON.stringify(c.profile.newValue) !== JSON.stringify(S.profile)) S.profile = c.profile.newValue; clearTimeout(sideNameLine._t); sideNameLine._t = setTimeout(() => document.getElementById("nameStat")?.replaceWith(sideNameLine()), 200); } });

  async function drawSide() {
    const $side = document.getElementById("sitesAccts");
    if (!$side) return;
    const acc = await HA.store.get("accounts", {});
    const en = enabled();
    const stateOf = (a) => (a.kind === "listing" ? "na" : acc[a.id]?.loggedIn === true ? "on" : acc[a.id]?.loggedIn === false ? "off" : "unk");
    const rows = ACCT.map((a) => {
      const st = stateOf(a), ac = acc[a.id] || {}, isL = a.kind === "listing";
      const text = isL ? "موقع إعلانات — بدون حساب" : checking[a.id] ? "نفحص الحساب…" : st === "on" ? "الحساب مربوط" : st === "off" ? "غير مربوط — سجّل دخولك" : ac.why || "ما انفحص بعد";
      const sw = h("button", { class: "sw", type: "button", role: "switch", "aria-checked": String(!!en[a.id]), "aria-label": "التقديم في " + a.ar, onclick: () => setEnabled(a.id, !en[a.id]) }, h("i"));
      const btns = [];
      if (!isL) {
        if (st !== "on") btns.push(h("button", { class: "btn sm p", onclick: async () => { try { await send({ type: "account:login", platform: a.id }); UI.toast(`فتحنا صفحة الدخول — سجّل دخولك بنفسك وبنكتشف ذلك تلقائياً`, 5000); } catch (er) { UI.toast(er.message, 5000); } } }, "سجّل دخول"));
        btns.push(h("button", { class: "btn sm", disabled: checking[a.id] || undefined, onclick: () => checkPlatforms([a.id], true) }, st === "on" ? "إعادة فحص" : "تحقق"));
      }
      return h("div", { class: "acct" }, h("div", { class: "mark m-" + a.id, "aria-hidden": "true" }, logoEl(a.id)),
        h("div", {}, h("b", {}, a.ar), h("div", { class: "st " + (checking[a.id] ? "unk" : st) }, text),
          h("div", { class: "sub" }, (isL ? (en[a.id] ? "نفرز إعلاناته ونقدّم عبر الرابط الرسمي لكل إعلان" : "متوقف") : en[a.id] ? "التقديم مفعّل" : "التقديم متوقف") + (!isL && ac.at ? " • فُحص " + UI.ago(ac.at) : ""))),
        h("div", { class: "swl" }, sw, h("span", {}, en[a.id] ? "مفعّل" : "متوقف")),
        btns.length ? h("div", { class: "btns" }, ...btns) : null,
        st === "off" && a.tip ? h("div", { class: "sub", style: "grid-column:2/-1" }, a.tip) : null);
    });
    const cs = Object.entries(await HA.store.get("companySites", {})).filter(([, v]) => v.has);
    const compRows = cs.length ? h("div", { class: "acct", style: "display:block" }, h("b", {}, "مواقع الشركات"), h("div", { class: "sub" }, "مواقع وظائف شركات حددت إن عندك حساب فيها (تسجيل الدخول منك أنت)."),
      h("div", { class: "row", style: "gap:6px;margin-top:6px" }, cs.map(([host, v]) => h("span", { class: "tag good", style: "gap:4px" }, popLink("https://" + host + "/", host, "lk"), h("button", { class: "btn sm", "aria-label": "إزالة " + host, style: "padding:0 6px", onclick: async () => { await send({ type: "agent:site", host, has: null }); drawSide(); } }, "✕"))))) : null;
    const need = ACCT.filter((a) => a.kind !== "listing"), ready = need.filter((a) => en[a.id] && stateOf(a) === "on").length;
    const accountCard = h("div", { class: "card acct-card" },
      h("div", { class: "row space" }, h("h2", {}, "مواقع التوظيف"), h("span", { class: "tag " + (ready === need.length ? "good" : ready ? "maybe" : "weak") }, `${ready} من ${need.length} جاهز`)),
      h("div", { class: "sumbar", "aria-hidden": "true" }, need.map((a) => h("i", { class: en[a.id] && stateOf(a) === "on" ? "ok" : "" }))),
      h("div", { class: "row space acct-bar", id: "acctChecks" }, h("p", { class: "hint", style: "margin:0" }, "«جاهز» = الحساب مربوط والتقديم مفعّل. تسجيل الدخول دائماً منك أنت."),
        h("button", { class: "btn sm", id: "checkAll", title: "يفحص إذا حساباتك مربوطة", onclick: () => checkPlatforms(SITE_IDS.filter((p) => en[p])) }, "🔄 افحص الكل")),
      h("div", { id: "acctList" }, ...rows), compRows);
    $side.replaceChildren(accountCard);
  }
  /* «المواقع»: the job sites (signed in? applying on?), the company sites you said you have an account on, and the ones we registered you on */
  async function viewSites() {
    const wrap = h("section", { class: "sites-page" }), accts = h("div", { id: "sitesAccts" });
    $main.replaceChildren(wrap);
    wrap.append(pageHead("المواقع", "حساباتك في مواقع التوظيف، ومواقع الشركات اللي سجّلنا لك فيها."), accts);
    await drawSide();
    wrap.append(await portalsCard());
  }
  ext.storage.onChanged.addListener((c, area) => {
    if (area !== "local" || S.view !== "sites") return;          // the accounts list lives on «المواقع»; route() draws it when you come back
    if (!(c.accounts || c.loginWatch || c.profile || c.photoFile || c.companySites || (c.runState && !!c.runState.oldValue?.running !== !!c.runState.newValue?.running))) return;
    if (!(c.accounts || c.loginWatch)) { clearTimeout(drawSide._t); drawSide._t = setTimeout(drawSide, 500); return; }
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
    const wrap = h("div"), prog = h("div"), aprog = h("div"), lbox = h("div", { id: "listingBox" }), list = h("div"), bar = h("div", { class: "selbar", hidden: true });
    $main.replaceChildren(wrap); wrap.append(prog, aprog, lbox, list, bar);
    /* board D: one card per running job — title, one status line, a bar, one row per site / lane */
    const runCard = (icon, title, sub, pct, rows, extra = []) => h("div", { class: "card runcard" }, h("div", { class: "rc-h" }, h("b", {}, icon + " " + title), sub ? h("div", { class: "hint", style: "margin:2px 0 0" }, sub) : null),
      pct == null ? null : h("div", { class: "prog" }, h("i", { style: `width:${Math.max(2, Math.min(100, pct))}%` })),
      rows.length ? h("div", { class: "rc-rows" }, rows.map(([a, b, c]) => h("div", { class: "rc-row" }, h("b", {}, a), h("span", {}, b), h("em", {}, c || "")))) : null, ...extra);
    const drawProg = async () => {
      const [st, rs, acc0, jobs0] = await Promise.all(["searchState", "runState", "accounts", "jobs"].map((k) => HA.store.get(k, null)));
      const run = !!st?.running, hidden = S.settings.auto?.showSearch !== true, busyAny = !!rs?.running;
      /* ONE main action: «ابدأ التقديم» (search + apply, with the usual confirmation), and a quiet «بحث فقط» link — it becomes «إيقاف» while anything runs */
      const nFit = Object.values(jobs0 || {}).filter((j) => fits(j) && j.status !== "dismissed").length, en0 = enabled();
      const ready = [S.profile?.firstName && S.cv ? ["ok", "ملفك جاهز"] : ["warn", "كمّل ملفك"],
        ...SITE_IDS.filter((p) => en0[p] && (S.goals.platforms || []).includes(p)).map((p) => { const a = (acc0 || {})[p] || {}; return a.loggedIn === true ? ["ok", PNAME[p] + " مربوط"] : a.loggedIn === false ? ["bad", PNAME[p] + ": سجّل دخولك"] : ["warn", PNAME[p] + ": اضغط «تحقق»"]; })];
      const pills = h("div", { class: "ready-pills" }, ready.slice(0, 6).map(([k, t]) => h("span", { class: "rpill" }, h("i", { class: "rdot " + k }), t)));
      const stopAny = h("button", { id: "jobsSearch", type: "button", class: "btn danger start-go", onclick: (e) => UI.busy(e.currentTarget, async () => {
        try { if (run) await send({ type: "search:stop" }); if (busyAny) await send({ type: "engine:stop" }); } catch (err) { UI.toast(err.message); }
        if (prog.isConnected) drawProg(); }) }, busyAny ? "■ إيقاف التقديم" : "■ إيقاف البحث");
      const goBtn = h("button", { id: "jobsSearch", type: "button", class: "btn p lg start-go", onclick: () => startRun() }, "ابدأ التقديم");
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
      const rs = await HA.store.get("runState", null);
      if (!rs?.queue?.length || rs.sim) return aprog.replaceChildren();          // a simulation shows on its own page
      const jobsAll = await HA.store.get("jobs", {}), R = Object.entries(rs.results || {}), cnt = (k) => R.filter(([, r]) => r.k === k).length;
      const title = rs.running ? "التقديم شغّال — التبويب قدامك" : "آخر دفعة تقديم";
      const sub = `${rs.running ? `وظيفة ${Math.min(R.length + 1, rs.queue.length)} من ${rs.queue.length} • ` : ""}قُدّم ${cnt("sent")} • تنتظرك ${cnt("wait")} • ما نجح ${cnt("fail")}${rs.msg ? " — " + rs.msg : ""}`;
      const rows = R.slice(-8).reverse().map(([id, r]) => [r.title || jobsAll[id]?.title || "وظيفة", r.text || "", PNAME[r.site] || r.site || ""]);
      aprog.replaceChildren(runCard("📨", title, sub, rs.running ? Math.round((R.length / rs.queue.length) * 100) : null, rows,
        [rs.running ? h("div", { class: "row", style: "margin-top:8px" }, h("button", { class: "btn sm", type: "button", onclick: () => send({ type: "engine:show" }) }, "اعرض تبويب التقديم")) : null]));
    };
    const drawBar = () => {
      bar.hidden = !SEL.size;
      bar.replaceChildren(h("b", {}, `المحدد: ${SEL.size}`), h("div", { class: "row" },
        h("button", { class: "btn p", onclick: () => startRun([...SEL]) }, `قدّم على المحدد (${SEL.size})`),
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
        if (!total) return UI.empty("🔎", "ما فيه وظائف بعد", "اضغط «ابدأ التقديم» أو «بحث فقط» فوق ونجيب لك الوظائف من مواقعك.", h("div", { class: "row empty-acts" }, b("emptyGoal", "🎯 هدفي ومكاني", () => { location.hash = "#profile/goal"; })));
        if (matching) return UI.empty("🎛", "ما فيه وظائف بهذه الفلاتر", "", h("div", { class: "row empty-acts" }, b("emptyReset", "↺ امسح الفلاتر", () => { Object.assign(F, { track: "all", platform: "all", place: "all", min: 5, q: "" }); drawList(); }, true)));
        return UI.empty("🎯", "ما فيه وظائف تطابق هدفك ومكانك", `لقينا ${total} وظيفة بس ما تطابق.`, h("div", { class: "row empty-acts" },
          b("emptyGoal", "✎ عدّل هدفي ومكاني", () => { location.hash = "#profile/goal"; }, true), b("emptyShowAll", "👁 اعرض غير المطابقة", () => { F.showAll = true; drawList(); })));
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
    S.refreshJobs = drawList; S.refreshListing = drawListing;
    await drawProg(); await drawApplyProg(); await drawListing(); await drawList();
    const onChange = (c, area) => { if (area !== "local" || S.view !== "jobs") return; if (c.searchState || (c.runState && !!c.runState.oldValue?.running !== !!c.runState.newValue?.running)) drawProg(); else if (c.accounts || c.jobs || c.profile || c.cvFile) { clearTimeout(onChange._p); onChange._p = setTimeout(() => { if (S.view === "jobs") drawProg(); }, 400); } if (c.runState) drawApplyProg(); if (c.listingState || c.jobs) { clearTimeout(onChange._l); onChange._l = setTimeout(drawListing, 300); } if (c.jobs || c.apps || c.settings) { clearTimeout(onChange._t); onChange._t = setTimeout(drawList, 400); } if (c.settings) { clearTimeout(onChange._s); onChange._s = setTimeout(drawListing, 500); } };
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
    const acts = h("div", { class: "acts" }, popLink(j.url, "فتح الوظيفة"),
      done ? null : h("button", { class: "btn sm p", disabled: applyOff(j) || !fit || undefined, title: !fit ? "ما يطابق هدفك أو مكانك — ما نقدّم عليه" : applyOff(j) ? "التقديم معطّل لهذه المنصة (من اللوحة اليمنى)" : undefined, onclick: () => startRun([j.id]) }, "قدّم عني"),
      app || done ? null : h("button", { class: "btn sm", onclick: async () => { await send({ type: "app:set", id: j.id, status: "applied", via: "manual", note: "سُجّل يدوياً" }); UI.toast("سُجّل في طلباتي"); redraw(); } }, "سجّلت التقديم"),
      j.status === "saved" ? h("button", { class: "btn sm", onclick: () => mark("new") }, "إلغاء الحفظ") : h("button", { class: "btn sm", onclick: () => mark("saved") }, "حفظ"),
      h("button", { class: "btn sm", onclick: () => mark("dismissed"), title: "إخفاء" }, "✕"));
    return h("div", { class: "card job" }, h("div", { class: "selcol" }, cb, scoreBadge(j)),
      h("div", {}, h("h3", {}, j.title), h("div", { class: "meta" }, [j.company, j.location].filter(Boolean).join(" • ")),
        h("div", { class: "row", style: "margin:6px 0 0;gap:6px" }, h("span", { class: "tag gray" }, logoEl(j.source), PNAME[j.source] || j.source || ""), track ? h("span", { class: "tag" }, track.ar) : null, j.years ? h("span", { class: "tag gray" }, `خبرة ${j.years}+ سنة`) : null, app ? h("span", { class: "tag " + (STATUS_CLS[app.status] || "") }, STATUS_AR[app.status] || app.status) : null, dup ? h("span", { class: "tag gray", title: "قدّمت على نفس الوظيفة (الاسم والشركة) في موقع ثاني — ما نكررها" }, "سبق التقديم عليها") : null, j.emails?.length ? h("span", { class: "tag good" }, "فيه إيميل") : null, j.announcement ? h("span", { class: "tag gray" }, "إعلان") : null, !fit ? h("span", { class: "tag " + (pending ? "maybe" : "weak") }, pending ? "نقرأ تفاصيل الإعلان…" : "لا يطابق: " + (j.gateWhy || "هدفك أو مكانك")) : null),
        j.titles?.length ? h("div", { class: "hint", style: "margin-top:4px" }, "المسميات: " + j.titles.slice(0, 5).join("، ") + (j.titles.length > 5 ? "…" : "")) : null,
        why.length ? h("ul", {}, why.map((w) => h("li", {}, w))) : null), acts);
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
        try { await send({ type: "engine:start", ids: [r.id] }); UI.toast(n ? `حفظنا إجاباتك وأعدنا المحاولة على هالوظيفة. فيه ${n} وظيفة ثانية وقفت على نفس الأسئلة — تعيدها من «إجاباتي الجاهزة» وقت ما تبي` : "حفظنا إجاباتك وأعدنا المحاولة", 7000); location.hash = "jobs"; } catch (er) { UI.toast(er.message, 6000); }
      });
    } }, rows.length ? "احفظ الإجابات وأعد المحاولة" : "أعد المحاولة");
    return h("div", { style: "margin-top:10px;padding-top:10px;border-top:1px dashed var(--line)" }, why ? h("p", { style: "margin:0 0 6px" }, why) : null, ...rows.map((x) => x.el),
      h("div", { class: "row" }, r.link ? popLink(r.link, "افتح رابط التقديم الرسمي", "btn sm p") : null, r.url ? popLink(r.url, "افتح الوظيفة وأكمل بنفسك") : null, r.reason === "external" ? null : retry),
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
    const [apps, jobs] = await Promise.all([HA.store.get("apps", {}), HA.store.get("jobs", {})]);
    wrap.append(pageHead("طلباتي", "كل طلب وحالته في مكان واحد.", h("button", { class: "btn sm", type: "button", id: "historyBtn", onclick: () => historyModal() }, "🗓 سجل التقديم بالأيام")));
    const rows = Object.entries(apps).map(([id, a]) => ({ id, ...a, job: jobs[id] })).sort((a, b) => (b.appliedAt || 0) - (a.appliedAt || 0));
    const counts = ["applied", "needs_user", "replied", "interview", "offer", "rejected"].map((s) => [s, rows.filter((r) => r.status === s).length]);
    const vers = await HA.cvlib.list().catch(() => []), vMap = Object.fromEntries(vers.map((v) => [v.id, v]));
    const cvLabel = (r) => {
      const u = r.cvUsed, base = r.cvId && vMap[r.cvId] ? `السيرة: ${vMap[r.cvId].name} (نسخة ${vMap[r.cvId].n})` : "";
      if (!u) return base;
      if (!u.attached) return "⚠ بدون سيرة مرفقة";
      return `📄 ${u.site || u.name || "السيرة"} — ${u.tailored ? "نسخة معدّلة لهذي الوظيفة" : "الأصلية بدون تعديل"}${base ? " • " + base : ""}`;
    };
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
    wrap.append(h("div", { class: "row space page-heading" }, h("h2", {}, "سجل الطلبات")),
      sectionFold("البحث في الطلبات السابقة وإضافة طلب خارجي", appliedBox),
      rows.length ? sectionFold("ملخص حالات الطلبات", h("div", { class: "grid g3 application-counts" }, counts.map(([s, n]) => h("div", { class: "card", style: "text-align:center;margin:0;padding:12px" }, h("div", { style: "font-size:26px;font-weight:700" }, n), h("div", { class: "hint" }, STATUS_AR[s]))))) : null,
      historyRows.length ? h("div", { class: "application-history" }, historySearch, history) : null,
      !rows.length ? UI.empty("📨", "ما قدّمت على شيء بعد", "أول ما تقدّم، تلقى كل طلب وحالته هنا.", h("button", { class: "btn p", onclick: () => { location.hash = "#jobs"; } }, "شوف الوظائف")) : null);
  }

  /* «ملفي»: one page, four tabs — my details, the CV, my qualification and certificates, my goal */
  const PROF_TABS = [["account", "بياناتي", "user", "#profile/account"], ["cv", "السيرة", "file-user", "#cv"], ["docs", "المؤهل والوثيقة", "file-text", "#profile/docs"], ["goal", "هدفي الوظيفي", "target", "#profile/goal"]];
  function profileHeading(key) {
    return h("div", {}, pageHead("ملفي", "بياناتك وسيرتك ومؤهلك — نعبّي منها نماذج التقديم، وتبقى على جهازك."),
      h("nav", { class: "tabs", "aria-label": "أقسام ملفي" }, PROF_TABS.map(([k, l, ic, href]) => h("a", { href, "aria-current": k === key ? "page" : null }, HA.icon(ic), l))));
  }

  function viewProfile(section) {
    if (section === "docs") return viewDocs();
    return viewSettings(section === "goal" ? "goal" : "account");
  }
  async function viewDocs() {
    const wrap = h("section", { class: "focused-page" }, profileHeading("docs"));
    $main.replaceChildren(wrap);
    wrap.append(h("div", { class: "card" }, h("h2", {}, "مؤهلي"), eduFields(true).el, eduMore()),
      h("div", { class: "card" }, h("h2", {}, "الوثيقة والشهادات"), h("p", { class: "hint", style: "margin-top:0" }, "ارفع وثيقة التخرج وشهاداتك. نرفقها في النماذج اللي تطلبها."), await docsBlock()));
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
    const wrap = h("section", { class: "focused-page" }, profileHeading("cv"));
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
    refreshName();
    wrap.append(
      h("div", { class: "card cv-overview" }, head, nameSlot,
        h("h3", {}, "السيرة اللي ترسل في التقديم"), cvChoice("cvSend", S.settings.auto?.tailorCv !== false && HA.ai.ready({ ...HA.ai.DEFAULTS, ...(S.settings.ai || {}) }), async (v) => { S.settings.auto = { ...(S.settings.auto || {}), tailorCv: v }; await saveSettings(); UI.toast(v ? "نكيّف سيرتك لكل وظيفة" : "نرسل نفس سيرتك بدون أي تعديل"); }, HA.ai.ready({ ...HA.ai.DEFAULTS, ...(S.settings.ai || {}) })),
        h("h3", {}, "فحص ATS"), out),
      sectionFold("نسخ السيرة", await cvVersionsCard(() => viewCv())),
      sectionFold("السير المعدّلة", await cvTailoredCard(() => viewCv())),
      sectionFold(S.cv.made ? "عدّل سيرتي المنشأة" : "أنشئ سيرة جديدة من نموذج", h("div", { class: "card" }, cvBuilder(() => viewCv()))),
      sectionFold("مطابقة وصف وظيفة", h("div", {}, kw, h("div", { class: "row", style: "margin-top:8px" }, match, ai), kwOut, aiOut)),
      h("div", { hidden: true }, replace));
  }

  /* Settings: the everyday choices on one page; everything technical waits closed inside «إعدادات متقدمة» */
  function settingsLayout(wrap, C) {
    const [, , sites, answers, req, extc, ai] = C;
    const look = h("div", { class: "card" }, h("h2", {}, "المظهر"),
      h("div", { class: "set-row" }, h("div", {}, h("b", {}, "المظهر"), h("div", { class: "hint" }, "تلقائي يتبع إعداد جهازك.")), UI.themeSeg()),
      h("div", { class: "set-row" }, h("div", {}, h("b", {}, "جولة «كيف يشتغل»"), h("div", { class: "hint" }, "بطاقات قصيرة تعرّفك على البرنامج.")), h("button", { class: "btn", type: "button", id: "tourAgain", onclick: () => { nav("jobs"); setTimeout(() => tour(true), 300); } }, "شغّل الجولة")));
    const adv = h("details", { class: "card adv-fold", id: "advSettings", open: location.hash.split("/")[1] === "adv" || undefined },
      h("summary", {}, h("span", { class: "adv-t" }, h("b", {}, "⚙ إعدادات متقدمة"), h("span", { class: "hint" }, "الإجابات الجاهزة، فحص السيرة، مواقع الشركات، صفحات البحث، الذكاء الاصطناعي، التشخيص"))),
      h("div", { class: "adv-body" }, sectionFold("إجاباتي الجاهزة", answers), sectionFold("فحص السيرة قبل التقديم", req), sectionFold("مواقع الشركات", extc), sectionFold("صفحات البحث", searchPagesCard()), sectionFold("الذكاء الاصطناعي", ai), sectionFold("التقديم على أكثر من موقع", (() => {
          const sl = h("select", { id: "runSlots" }, [1, 2, 3, 4].map((v) => h("option", { value: v, selected: (S.settings.apply?.slots ?? 4) === v || undefined }, v === 1 ? "1 (موقع واحد، التبويب قدامك)" : String(v))));
          sl.addEventListener("change", async () => { S.settings.apply = { ...(S.settings.apply || {}), slots: Number(sl.value) }; await saveSettings(); UI.toast("تم الحفظ"); });
          const lim = h("input", { type: "number", id: "runLimit", min: 0, max: 500, value: S.settings.apply?.runLimit || 0, style: "width:90px" });
          lim.addEventListener("change", async () => { const v = Math.min(500, Math.max(0, Math.round(Number(lim.value) || 0))); lim.value = v; S.settings.apply = { ...(S.settings.apply || {}), runLimit: v }; await saveSettings(); UI.toast("تم الحفظ"); });
          return h("div", {}, h("label", { class: "row", for: "runSlots", style: "gap:8px" }, h("span", {}, "عدد المواقع اللي نقدّم فيها في نفس الوقت"), sl),
            h("p", { class: "hint" }, "كل موقع في تبويب لحاله، فموقع بطيء (مثل جدارات) ما يوقف الباقي. تتابعها في «شاشة المتابعة» (4 مربعات)."),
            h("label", { class: "row", for: "runLimit", style: "gap:8px;margin-top:8px" }, h("span", {}, "حد الطلبات في التشغيلة الوحدة"), lim, h("span", { class: "hint" }, "0 = بدون حد")));
        })()), sectionFold("عدم تكرار التقديم", (() => {
          const n = h("input", { type: "number", id: "roleCool", min: 0, max: 730, value: S.settings.apply?.roleCooldownDays ?? 180, style: "width:90px" });
          n.addEventListener("change", async () => { const v = Math.min(730, Math.max(0, Math.round(Number(n.value) || 0))); n.value = v; S.settings.apply = { ...(S.settings.apply || {}), roleCooldownDays: v }; await saveSettings(); UI.toast("تم الحفظ"); });
          return h("div", {}, h("label", { class: "row", for: "roleCool", style: "gap:8px" }, h("span", {}, "ما نقدّم على نفس المسمى في نفس الشركة قبل مرور"), n, h("span", {}, "يوم")),
            h("p", { class: "hint" }, "يشمل كل المواقع (LinkedIn وجدارات وBayt ومواقع الشركات). بعد المدة نقدّم من جديد بس لو الإعلان جديد (رابط أو رقم مختلف)."));
        })()),
        h("a", { class: "btn", href: ext.runtime.getURL("debug/index.html"), target: "_blank", id: "openDebug" }, "🐞 افتح صفحة التشخيص")));
    wrap.append(pageHead("الإعدادات", "الأساسيات هنا. كل شي تقني داخل «إعدادات متقدمة»."),
      h("div", { class: "set-safe", role: "note" }, `🛡 ما يكتب كلمات مرور أو ${S.settings.agent?.gmailCodes === true ? "رموز الجوال" : "رموز تحقق"} أو أرقام هوية، وما يحل الكابتشا — يوقف ويقولك.`),
      sites, gmailCard(), notifyCard(), look, adv);
    if (adv.open) setTimeout(() => adv.scrollIntoView({ block: "start" }), 50);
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
  /* Gmail, no setup: reads the person's signed-in Gmail in this browser — only the code / activation link a company careers site e-mails during a sign-up.
     Never SMS, banks, Nafath / Absher or payments; nothing sent or kept */
  function gmailCard() {
    const box = h("div"), call = (m) => ext.runtime.sendMessage(m).then((r) => { if (!r?.ok) throw new Error(r?.error || "ما ضبط"); return r; });
    const paint = async () => {
      const st = await call({ type: "gmail:status" }).catch(() => ({})), on = S.settings.agent?.gmailCodes === true;
      const c = h("input", { type: "checkbox", role: "switch", id: "gmCodes", checked: on || undefined });
      c.addEventListener("change", async () => {
        try { await call({ type: "gmail:codes", on: c.checked }); S.settings = await HA.store.get("settings", {}); UI.toast(c.checked ? "تمام — نقرأ رموز التحقق من Gmail" : "وقّفنا قراءة الرموز"); }
        catch (e) { c.checked = false; UI.toast(e.message); }
        paint();
      });
      box.replaceChildren(
        h("label", { class: "set-row", for: "gmCodes" }, h("div", {}, h("b", {}, "رموز التحقق من Gmail"),
          h("div", { class: "hint" }, "لما موقع شركة يرسل رمز تحقق أو رابط تفعيل وقت التسجيل، نقرأه من Gmail ونكتبه بنفسنا. رسالة الشركة بس — ما نقرأ رسائل البنوك أو نفاذ أو الدفع، ورموز الجوال لا. ما نرسل ولا نحفظ شي.")), c),
        st.connected ? h("p", { class: "hint" }, "✔ مسجّل في Gmail: " + (st.email || "")) : h("p", { class: "hint" }, "ما فيه دخول لـ Gmail بهذا المتصفح. ", h("a", { href: "https://mail.google.com/", target: "_blank", rel: "noopener" }, "افتح Gmail وسجّل دخولك"), " ثم شغّل الخيار."));
    };
    paint();
    return h("div", { class: "card", id: "gmailCard" }, h("h2", {}, "Gmail — رموز التحقق"), box);
  }
  async function viewSettings(profileSection) {
    const wrap = h("section", { class: profileSection ? "focused-page" : "settings-page" });
    $main.replaceChildren(wrap);
    if (profileSection === "goal") {
      wrap.append(profileHeading("goal"), h("div", { class: "card" },
        goalsEditor(() => send({ type: "rescore" }).catch(() => {}))));
      return;
    }
    const p = S.profile || (S.profile = {}), NI = {}, nameHint = pairHint(() => p, async (fl) => { Object.assign(p, fl); await HA.store.set("profile", p); for (const k in fl) if (NI[k]) NI[k].value = fl[k]; UI.toast("تم تحديث الاسم وحفظه"); }), PH = { firstName: "مثال: إبراهيم، عبدالله", lastName: "مثال: العسيري، الزهراني", firstNameEn: "Example: Ibrahim, Abdullah", lastNameEn: "Example: Alasiri, Alzahrani", email: "اختياري", phone: "اختياري", addrBuilding: "مثال: 7524", addrStreet: "مثال: شارع الأمير سلطان", addrDistrict: "مثال: حي الروضة", addrPostal: "مثال: 23434", addrExtra: "مثال: 3157" }, inp = (k, type = "text") => { const i = h("input", { type, value: p[k] || "", placeholder: PH[k] || "", dir: type === "email" || type === "tel" || /En$/.test(k) ? "ltr" : "auto" }); i.addEventListener("change", async () => {
      const v = i.value.trim();
      if (/^(firstName|lastName)$/.test(k) && !HA.names.arabicOnly(v)) { i.value = p[k] || ""; return UI.toast("الاسم العربي لازم يكون بحروف عربية.", 5000); }
      if (/^(firstName|lastName)En$/.test(k) && !HA.names.latinOnly(v)) { i.value = p[k] || ""; return UI.toast("الاسم الإنجليزي لازم يكون بحروف إنجليزية.", 5000); }
      p[k] = v; await HA.store.set("profile", p); UI.toast("تم الحفظ");
      if (/^(firstName|lastName)(En)?$/.test(k)) nameHint.update(/En$/.test(k) ? "en" : "ar");
    }); NI[k] = i; return i; };
    const citySel = h("select", { id: "cityS" }, h("option", { value: "" }, "— اختر مدينتك —"), HA.CITIES.map((c) => h("option", { value: c[1], selected: p.city === c[1] }, c[0])));
    citySel.addEventListener("change", async () => { p.city = citySel.value; await HA.store.set("profile", p); UI.toast((await addCityToGoals(p.city)) ? "حفظنا مدينتك وأضفناها لأماكن التقديم" : "تم الحفظ"); });
    const me = h("div", { class: "card" }, h("h2", {}, "بياناتي"), photoBlock(), h("div", { class: "grid g2" }, UI.field("الاسم الأول (عربي)", inp("firstName")), UI.field("الاسم الأخير (عربي)", inp("lastName")), UI.field("First name (English)", inp("firstNameEn")), UI.field("Last name (English)", inp("lastNameEn"))), nameHint.el, h("div", { class: "grid g2" }, UI.field("الإيميل (يفضّل إضافته)", inp("email", "email"), "إضافة الإيميل تمكّن الإضافة من إرسال الرسائل مباشرة لمديري ومسؤولي التوظيف."), UI.field("الجوال (اختياري)", inp("phone", "tel")), UI.field("مدينتك (تُضاف لأماكن التقديم)", citySel)),
      h("details", { class: "addr", open: !!(p.addrStreet || p.addrPostal) || undefined }, h("summary", {}, "العنوان الوطني (اختياري) — لمواقع الشركات اللي تطلب العنوان"),
        h("p", { class: "hint" }, "تلقاه في «سبل» أو «أبشر». يتعبّى في الخانات المطلوبة بس، ويبقى في جهازك."),
        h("div", { class: "grid g2" }, UI.field("رقم المبنى", inp("addrBuilding")), UI.field("الشارع", inp("addrStreet")), UI.field("الحي", inp("addrDistrict")), UI.field("الرمز البريدي", inp("addrPostal")), UI.field("الرقم الإضافي", inp("addrExtra")))),
      eduFields(true).el);
    if (profileSection === "account") {
      wrap.append(profileHeading("account"), await profileCard(await HA.store.get("apps", {})), me);
      return;
    }
    const C = [me,
      null,
      h("div", { class: "card" }, h("h2", {}, "مواقع البحث والتقديم"), platformsBlock(false)),
      h("div", { class: "card" }, h("h2", {}, "إجاباتي الجاهزة للتقديم"), answersBlock()),
      h("div", { class: "card", id: "reqCard" }, h("h2", {}, "فحص السيرة قبل التقديم"), (() => { const c = h("input", { type: "checkbox", id: "reqCheck", checked: (S.settings.apply || {}).reqCheck !== false || undefined }); c.addEventListener("change", async () => { S.settings.apply = { ...(S.settings.apply || {}), reqCheck: c.checked }; await saveSettings(); UI.toast(c.checked ? "بنفحص مطابقة سيرتك للمتطلبات قبل كل تقديم" : "ما بنفحص المطابقة — نقدّم مباشرة", 3500); }); const st = h("input", { type: "checkbox", id: "reqStrict", checked: (S.settings.apply || {}).strict !== false || undefined }); st.addEventListener("change", async () => { S.settings.apply = { ...(S.settings.apply || {}), strict: st.checked }; await saveSettings(); UI.toast(st.checked ? "تقديم صارم: ما نقدّم على اللي بعيد عن مجالك أو ما تطابقه سيرتك" : "تنبيه فقط: نكمّل التقديم ونكتب لك التنبيه", 4000); });
        return h("div", {}, h("label", { class: "row", for: "reqCheck", style: "gap:8px;cursor:pointer" }, c, h("span", {}, "قارن سيرتي بمتطلبات كل وظيفة، ونبّهني في «طلباتي».")),
          h("label", { class: "row", for: "reqStrict", style: "gap:8px;cursor:pointer;margin-top:6px" }, st, h("span", {}, "تقديم صارم: تخصصي فقط + الوظائف العامة (خدمة عملاء، استقبال…)."))); })()),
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
      h("div", { class: "card" }, h("h2", {}, "وكيل الذكاء الاصطناعي"), aiBlock())];
    settingsLayout(wrap, C);
  }

  /* ================= «ابدأ التقديم» / «قدّم عني»: one box with the consent, then the engine applies one job after another in ONE tab in front of you ================= */
  function pickRunIds() {          // no choice made: EVERY matching saved job (no cap per site in a normal run — the 3 per site is the simulation's), never one applied to before; an optional limit per run in «إعدادات متقدمة»
    const out = [], lim = Math.max(0, Number(S.settings.apply?.runLimit) || 0);
    return HA.store.get("jobs", {}).then(async (jobs) => {
      const apps = await HA.store.get("apps", {});
      for (const j of Object.values(jobs).filter((x) => fits(x) && x.status !== "dismissed" && !DONE.includes(apps[x.id]?.status) && !applyOff(x)).sort((a, b) => (b.score || 0) - (a.score || 0))) {
        if (lim && out.length >= lim) break;
        out.push(j.id);
      }
      return out;
    });
  }
  function startRun(ids) {
    const consent = h("input", { type: "checkbox", id: "runConsent", checked: S.settings.auto?.consent === true || undefined, style: "width:20px;height:20px;min-height:0;flex:none" });
    const body = h("div", { id: "runBox" },
      h("p", { style: "margin-top:0" }, ids?.length ? `بنقدّم على ${ids.length === 1 ? "هالوظيفة" : ids.length + " وظائف"} في تبويب قدامك، وحدة ورا الثانية.` : (S.settings.apply?.slots ?? 4) > 1 ? `بنقدّم على كل الوظائف المطابقة لك، ${S.settings.apply?.slots ?? 4} مواقع في نفس الوقت — تتابعها كلها في شاشة وحدة.` : "بنقدّم على كل الوظائف المطابقة لك في تبويب قدامك، وحدة ورا الثانية."),
      h("ul", { class: "tips" },
        h("li", {}, "تسجيل الدخول والكابتشا منك — نوقف في نفس التبويب ونكمّل لحالنا بعدها."),
        h("li", {}, "ما نحسب الطلب «مقدَّم» إلا لما نشوف إنه انرسل فعلاً."),
        h("li", {}, "توقف أي وقت من الشريط اللي فوق الصفحة.")),
      h("label", { class: "row", for: "runConsent", style: "gap:8px;cursor:pointer;flex-wrap:nowrap;align-items:flex-start" }, consent, h("span", {}, h("b", {}, "فاهم إن الأداة تعبّي الطلبات وتقدّم عني"))),
      h("div", { class: "row space", style: "margin-top:12px" },
        h("button", { class: "btn p", id: "runGo", type: "button", onclick: (e) => {
          if (!consent.checked) return UI.toast("علّم «فاهم إن الأداة تعبّي الطلبات وتقدّم عني» أولاً.", 5000);
          const perm = ext.permissions.request({ origins: ["*://*/*"] }).catch(() => false);          // company career sites need it (asked here, while the click still counts)
          UI.busy(e.currentTarget, async () => {
            S.settings.auto = { ...(S.settings.auto || {}), consent: true }; await saveSettings();
            await perm;
            const list = ids?.length ? ids : await pickRunIds();
            if (!list.length) { close(); return UI.toast("ما فيه وظائف مطابقة جديدة — ابحث عن وظائف أول.", 6000); }
            try { const r = await send({ type: "engine:start", ids: list }); close(); UI.toast(`بدأنا: ${r.count} وظيفة — التبويب قدامك.`); }
            catch (err) { UI.toast(err.message, 7000); }
          });
        } }, "تمام — ابدأ"),
        h("button", { class: "btn", type: "button", onclick: () => close() }, "إلغاء")));
    const close = UI.modal("التقديم عنك", body);
  }

  /* ================= «المحاكاة»: applies like a normal run on your saved jobs — no screening — and stops before EVERY final send.
     One card per job: ✔ reached the last step / ✗ failed (where and why) / ⏸ needs you; its steps, a picture of the last page, and the CV built from the job's words ================= */
  const SIM_ICON = { ok: "✔", sent: "✔", fail: "✗", wait: "⏸", skip: "↷" };
  const SIM_CLS = { ok: "good", sent: "good", fail: "weak", wait: "maybe", skip: "gray" };
  async function simCvModal(j) {
    const jd = String(j.description || ""), orig = S.cv?.text || "";
    if (jd.length < 80) return UI.modal("السيرة لهذي الوظيفة", h("p", { class: "hint" }, "ما قرينا وصف الوظيفة بعد (يُقرأ لما نفتحها في المحاكاة)."));
    const e = await HA.cvtailor.get(j.id).catch(() => null), tText = e?.doc ? HA.cvtailor.docText(e.doc) : "";
    const a0 = HA.ats.analyze(orig, { jd }), a1 = tText ? HA.ats.analyze(tText, { jd }) : null;
    const chips = (list, cls) => h("div", { class: "chips" }, (list || []).slice(0, 30).map((k) => h("span", { class: "tag " + cls }, k)));
    const col = (title, a, text) => h("div", { class: "card", style: "margin:0" },
      h("div", { class: "row space" }, h("b", {}, title), a?.kw ? h("span", { class: "tag " + (a.kw.pct >= 70 ? "good" : a.kw.pct >= 45 ? "maybe" : "weak") }, `تطابق ${a.kw.pct}%`) : null),
      a ? h("div", { class: "hint", style: "margin:4px 0" }, `تقييم ATS: ${a.total}/100`) : null,
      a?.kw ? [h("div", { class: "hint" }, "كلمات الوظيفة الموجودة:"), chips(a.kw.hit, "good"), a.kw.miss.length ? [h("div", { class: "hint", style: "margin-top:6px" }, "الناقصة:"), chips(a.kw.miss, "weak")] : null] : null,
      text ? h("details", { class: "how" }, h("summary", {}, "النص"), h("pre", { style: "white-space:pre-wrap;font-size:12px;max-height:320px;overflow:auto" }, text)) : null);
    UI.modal("السيرة لهذي الوظيفة — " + (j.title || ""), h("div", {},
      h("p", { class: "hint", style: "margin-top:0" }, "كلمات الوظيفة مقابل سيرتك. النسخة المعدّلة ترتّب ملخّصك ومهاراتك من محتوى سيرتك فقط — ما تضيف شي ما عندك."),
      h("div", { class: "grid g2" }, col("سيرتك الأصلية", a0, ""), a1 ? col("النسخة المعدّلة لهذي الوظيفة", a1, tText) : h("div", { class: "card", style: "margin:0" }, h("b", {}, "النسخة المعدّلة"), h("p", { class: "hint" }, HA.ai.ready({ ...HA.ai.DEFAULTS, ...(S.settings.ai || {}) }) ? "ما انبنت لهالوظيفة (الوصف قصير أو صار خطأ)." : "تحتاج ربط الذكاء الاصطناعي من الإعدادات."))),
      e ? h("div", { class: "row", style: "margin-top:10px" }, h("button", { class: "btn sm", type: "button", onclick: () => dlTailored(j.id) }, "⬇ نزّل نسخة Word")) : null));
  }
  async function viewSim() {
    const wrap = h("section", { class: "sim-page" }), ctl = h("div"), totals = h("div"), list = h("div", { id: "simList" });
    $main.replaceChildren(wrap);
    wrap.append(pageHead("المحاكاة", "يقدّم على وظائفك المحفوظة مثل التقديم العادي — بدون فلترة — ويوقف قبل زر الإرسال الأخير. ما يُرسل أي طلب. لكل وظيفة تشوف: وصل لآخر خطوة ✔، أو وقف وين وليش ✗، والسيرة اللي جهّزها من كلمات الوظيفة."),
      ctl, totals, list);
    const per = h("select", { id: "simPer", style: "width:auto", "aria-label": "عدد الوظائف لكل موقع" }, [1, 2, 3, 5].map((n) => h("option", { value: String(n), selected: n === (S.simPer || 3) || undefined }, `${n} لكل موقع`)));
    per.addEventListener("change", () => { S.simPer = +per.value; });
    const url = h("input", { type: "url", dir: "ltr", id: "simUrl", placeholder: "أو الصق رابط وظيفة وحدة…", style: "flex:1;min-width:220px" });
    const go = h("button", { class: "btn p", id: "simGo", type: "button", onclick: (e) => {
      const perm = ext.permissions.request({ origins: ["*://*/*"] }).catch(() => false);          // company career sites need «كل المواقع»
      UI.busy(e.currentTarget, async () => {
        await perm;
        try { const r = url.value.trim() ? await send({ type: "dev:testUrl", url: url.value.trim(), sim: true }) : await send({ type: "engine:start", sim: true, perSite: S.simPer || 3 }); UI.toast(`بدأت المحاكاة: ${r.count} وظيفة — التبويب قدامك.`); }
        catch (err) { UI.toast(err.message, 7000); }
      });
    } }, "▶ ابدأ المحاكاة");
    const stop = h("button", { class: "btn danger", id: "simStop", type: "button", onclick: () => send({ type: "engine:stop" }).catch(() => {}) }, "■ إيقاف");
    const show = h("button", { class: "btn", type: "button", onclick: () => send({ type: "engine:show" }).catch(() => {}) }, "اعرض التبويب");
    const draw = async () => {
      if (!wrap.isConnected) return;
      const [rs, jobs] = [await HA.store.get("runState", null), await HA.store.get("jobs", {})];
      const on = !!rs?.running, sim = rs?.sim ? rs : null;
      ctl.replaceChildren(h("div", { class: "card row", style: "gap:8px;flex-wrap:wrap" }, on ? [stop, show, h("span", { class: "hint" }, rs.msg || "…")] : [go, per, url]));
      if (!sim) { totals.replaceChildren(); return list.replaceChildren(on ? h("p", { class: "hint" }, "فيه تقديم عادي شغّال — انتظره يخلص.") : UI.empty("🧪", "ما سوّينا محاكاة بعد", "اضغط «ابدأ المحاكاة»: ناخذ من وظائفك المحفوظة في كل موقع مفعّل.")); }
      const rows = sim.queue.map((id) => ({ id, j: jobs[id] || { id, title: "وظيفة" }, r: sim.results?.[id] || null }));
      const bySite = {};
      for (const x of rows) { const k = x.j.source || "?"; const b = (bySite[k] ||= { n: 0, ok: 0, done: 0 }); b.n++; if (x.r) { b.done++; if (x.r.k === "ok" || x.r.k === "sent") b.ok++; } }
      const done = rows.filter((x) => x.r).length, ok = rows.filter((x) => x.r && (x.r.k === "ok" || x.r.k === "sent")).length;
      totals.replaceChildren(h("div", { class: "card" },
        h("div", { class: "row space" }, h("h2", { style: "margin:0" }, `وصل لآخر خطوة: ${ok} من ${done}`), h("span", { class: "hint" }, on ? `نشتغل… ${done} من ${rows.length}` : `خلصت ${sim.endedAt ? UI.ago(sim.endedAt) : ""}`)),
        h("div", { class: "row", style: "gap:6px;margin-top:8px" }, Object.entries(bySite).map(([k, b]) => h("span", { class: "tag " + (b.done && b.ok === b.done ? "good" : b.ok ? "maybe" : b.done ? "weak" : "gray") }, logoEl(k), `${PNAME[k] || k}: ${b.ok}/${b.done}${b.done < b.n ? ` (باقي ${b.n - b.done})` : ""}`)))));
      list.replaceChildren(...rows.map(({ id, j, r }) => {
        const cur = on && sim.cur === id, shot = h("div");
        return h("div", { class: "card sim-card", "data-k": r?.k || (cur ? "run" : "wait") },
          h("div", { class: "row space", style: "flex-wrap:nowrap;gap:8px" },
            h("div", { style: "min-width:0" }, h("b", {}, j.title || "وظيفة"), h("div", { class: "hint" }, [j.company, PNAME[j.source] || j.source].filter(Boolean).join(" • "))),
            h("span", { class: "tag " + (r ? SIM_CLS[r.k] || "gray" : "gray") }, r ? `${SIM_ICON[r.k] || ""} ${r.k === "ok" ? "وصل لآخر خطوة" : r.k === "fail" ? "فشل" : r.k === "wait" ? "يحتاجك" : r.k === "sent" ? "قُدّم" : "تخطّي"}` : cur ? "⏳ شغّال الحين" : "في الانتظار")),
          r ? h("p", { style: "margin:6px 0 0" }, r.text || "", r.ms ? h("span", { class: "hint" }, ` • ${Math.round(r.ms / 1000)} ث`) : null, r.via ? h("span", { class: "hint" }, ` • ${r.via === "agent" ? "الوكيل" : "السكربت"}`) : null) : null,
          r?.steps?.length ? h("details", { class: "how" }, h("summary", {}, `الخطوات (${r.steps.length})`), h("ol", { style: "margin:6px 0 0;padding-inline-start:20px;font-size:13px" }, r.steps.slice(-40).map((t) => h("li", {}, String(t))))) : null,
          h("div", { class: "row", style: "gap:6px;margin-top:8px" },
            j.url ? popLink(j.url, "افتح الوظيفة") : null,
            h("button", { class: "btn sm", type: "button", onclick: () => simCvModal(j) }, "📄 السيرة لهذي الوظيفة"),
            r && (r.k === "ok" || r.k === "wait" || r.k === "fail") ? h("button", { class: "btn sm", type: "button", onclick: async () => { const s = (await send({ type: "engine:shot", id }).catch(() => ({})))?.shot?.url; shot.replaceChildren(s ? h("img", { src: s, alt: "صورة آخر صفحة", style: "max-width:100%;border:1px solid var(--line);border-radius:8px;margin-top:8px" }) : h("p", { class: "hint" }, "ما فيه صورة لهالوظيفة.")); } }, "🖼 صورة آخر صفحة") : null),
          shot);
      }));
    };
    await draw();
    const onChange = (c, area) => { if (area !== "local" || S.view !== "sim" || !(c.runState || c.jobs)) return; clearTimeout(onChange._t); onChange._t = setTimeout(draw, 300); };
    if (viewSim._l) ext.storage.onChanged.removeListener(viewSim._l);
    viewSim._l = onChange; ext.storage.onChanged.addListener(onChange);
  }

  /* ================= boot ================= */
  (async () => {
    await load();
    document.getElementById("tools")?.append(UI.bell((n) => nav(n.target || "jobs")), UI.themeButton(),          // the rail's foot: 🔔, Light / Dark / Automatic, and «تحديث»
      h("button", { type: "button", class: "ib", id: "refreshBtn", title: "تحديث البيانات", "aria-label": "تحديث البيانات", onclick: () => refreshData() }, "🔄"));
    HA.store.get("meta", null).then(async (m) => { if (m?.reason === "update" && !m.seen && Date.now() - (m.at || 0) < 864e5) { await HA.store.patch("meta", (x) => ({ ...x, seen: true }), {}); UI.toast(`تم تحديث الإضافة إلى ${m.version}${m.prevVersion ? " (من " + m.prevVersion + ")" : ""} — بياناتك كما هي.`, 8000); } }).catch(() => {});
    ensureLogos().catch(() => {});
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
