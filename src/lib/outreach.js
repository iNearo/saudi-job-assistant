/* Messages to recruiters / hiring managers (e-mail and LinkedIn): ready English + Arabic templates, variables, safe defaults.
   Shared by the settings page (editor + preview) and the background (drafting / sending). */
(function (g) {
  const HA = g.HA;
  const TPL = {
    en: {
      subject: "Interested in {position} opportunities – {name}",
      body: `Dear {rgreet},

I hope you are doing well. My name is {name}, and I hold {education}, based in {location}.

I am looking for an opportunity as {position}. I would be grateful if you could consider my attached resume for any suitable opening at {rcompany}, or pass my profile to the relevant team.

Thank you for your time and consideration.

Best regards,
{name}
{phone}
{email}`,
      li: "Hi {rgreet}, I'm {name} — {education}. I'm looking for {position} opportunities and would appreciate it if you'd consider my profile for any openings at {rcompany}. Thank you!",
    },
    ar: {
      subject: "اهتمام بفرص وظيفة {position} — {name}",
      body: `السلام عليكم ورحمة الله وبركاته،
الأستاذ/ة {rgreet} المحترم/ة،

أنا {name}، وأحمل {education}، وأقيم في {location}.

أبحث عن فرصة وظيفية في مجال ({position})، وسيسعدني لو تكرمتم بالنظر في سيرتي الذاتية المرفقة لأي فرصة مناسبة لدى {rcompany}، أو تحويلها للفريق المعني.

شاكراً لكم وقتكم واهتمامكم،
{name}
{phone}
{email}`,
      li: "السلام عليكم {rgreet}، أنا {name} — {education}. أبحث عن فرص في مجال {position} وسأكون شاكراً لو نظرتم في ملفي لأي فرصة لدى {rcompany}. شكراً لكم!",
    },
  };
  /* settings.outreach: the ONE message per channel the person edits (msg), plus modes / caps / delays.
     msg.email = {subject, body}, msg.li = text.  Empty → the ready English template. */
  const DEFAULTS = {
    msg: {},
    email: { mode: "review", dailyCap: 20, delayMin: 40, delayMax: 100, attachCv: true },
    li: { mode: "review", dailyCap: 10, delayMin: 60, delayMax: 150 },
  };
  const VARS = [["rgreet", "اسم المسؤول (أو «Hiring Manager»)"], ["rfirst", "اسمه الأول"], ["rname", "اسمه الكامل"], ["rcompany", "شركته"], ["rtitle", "مسمّاه"], ["position", "الوظيفة المستهدفة"], ["name", "اسمك"], ["education", "مؤهلك"], ["location", "مدينتك"], ["phone", "جوالك"], ["email", "إيميلك"], ["date", "تاريخ الإرسال"]];
  const cfg = (s) => ({ ...DEFAULTS, ...(s || {}), msg: { ...(s?.msg || {}) }, email: { ...DEFAULTS.email, ...(s?.email || {}) }, li: { ...DEFAULTS.li, ...(s?.li || {}), mode: "review" } });     // LinkedIn: the person always presses Send (an old saved «auto» is read as «review»)
  /* the message currently set for a channel (or the ready template in `lang`) */
  /* LinkedIn messages and invitation notes are always written in English (an Arabic text there falls back to the ready English one) */
  const liText = (t) => (t && !HA.isArabic(t) ? t : TPL.en.li);
  const current = (c, kind, lang = "en") => (kind === "li" ? { text: liText(c.msg?.li) } : { subject: c.msg?.email?.subject || TPL[lang].subject, body: c.msg?.email?.body || TPL[lang].body });
  const HONOR = /^(dr|eng|engr|mr|mrs|ms|miss|prof|sheikh|د|م|أ)\.?$/i;
  const firstWord = (n) => { const t = String(n || "").trim().split(/\s+/).filter(Boolean); return t.length > 1 && HONOR.test(t[0]) ? t[1] : t[0] || ""; };
  const greetWord = (n) => { const t = String(n || "").trim().split(/\s+/).filter(Boolean); return t.length > 1 && HONOR.test(t[0]) ? `${t[0]} ${t[1]}` : t[0] || ""; };
  const companyKey = (r) => HA.norm(String(r.company || r.companyAr || "")).replace(/[^\p{L}\p{N} ]/gu, "").replace(/\s+/g, " ").trim();
  /* «Maximus Ksa | ماكسيموس السعودية» → the part in the language of the message (never an Arabic company name inside an English message) */
  const AR = /[ء-يٮ-ۓ]/, LAT = /[A-Za-z]/;
  const segs = (s) => String(s || "").split(/\s*(?:\||\/|\s[-–—]\s)\s*/).map((x) => x.trim()).filter(Boolean);
  const inLang = (s, lang) => {
    s = String(s || "").trim(); if (!s) return "";
    if (lang === "ar") return AR.test(s) ? segs(s).find((x) => AR.test(x) && !LAT.test(x)) || segs(s).find((x) => AR.test(x)) || s : s;
    if (!AR.test(s)) return s;
    return segs(s).find((x) => LAT.test(x) && !AR.test(x)) || "";
  };
  const HONOR_EN = { "د": "Dr", "م": "Eng", "أ": "Mr" };
  function enName(n) {
    n = String(n || "").trim(); if (!AR.test(n)) return n;
    const lat = inLang(n, "en"); if (lat) return lat;
    const t = n.split(/\s+/); let pre = "";
    if (t.length > 1 && HONOR.test(t[0])) { pre = HONOR_EN[t[0].replace(/\.$/, "")] || ""; t.shift(); }
    const body = HA.names?.toLatin ? t.map((w, i) => HA.names.toLatin(w, i ? "last" : "first").text).join(" ") : t.join(" ");
    return (pre ? pre + ". " : "") + body;
  }
  function vars(rec, profile, goals, lang) {
    const t = (goals?.titles || [])[0], pos = (lang === "ar" ? t?.ar || t?.en : t?.en || t?.ar) || (lang === "ar" ? "وظيفة تناسب مؤهلي" : "a role that fits my background");
    const co = lang === "ar" ? (rec.companyAr || inLang(rec.company, "ar")) : inLang(rec.company, "en") || inLang(rec.companyAr, "en");
    const v = HA.mail.vars({ title: pos, company: co || rec.company }, profile, lang);
    const nm = lang === "ar" ? rec.name : enName(rec.name), first = firstWord(nm);
    return { ...v, position: pos, company: co || (lang === "ar" ? v.company : "your company"), rname: nm || "", rfirst: first, rgreet: greetWord(nm) || (lang === "ar" ? "مسؤول التوظيف" : "Hiring Manager"), rcompany: co || (lang === "ar" ? "شركتكم الكريمة" : "your company"), rtitle: rec.title || "" };
  }
  /* kind: "email" → {subject, body, lang, date};  "li" → {text, lang}.  The words of the message decide which language the variables (education, city…) are written in. */
  function build(kind, rec, profile, goals, settings, override) {
    const c = cfg(settings), cur = { ...current(c, kind), ...(override || {}) };
    if (kind === "li") { const v = vars(rec, profile, goals, "en"); return { text: HA.mail.render(liText(cur.text), v), lang: "en" }; }       // LinkedIn: English, whatever else is set
    const sample = `${cur.subject} ${cur.body}`, lang = HA.isArabic(sample) ? "ar" : "en", v = vars(rec, profile, goals, lang);
    return { subject: HA.mail.render(cur.subject, v), body: HA.mail.render(cur.body, v), lang, date: v.date };
  }
  /* «per-person» safety: the same message must NOT go to everybody with the same greeting and company.
     Returns "" when fine, otherwise the reason (Arabic). One recipient is always fine. */
  const PERSONAL = /\{(rgreet|rname|rfirst|rcompany)\}/;
  function guard(kind, recs, profile, goals, settings, override) {
    if (!recs || recs.length < 2) return "";
    const c = cfg(settings), cur = { ...current(c, kind), ...(override || {}) }, text = kind === "li" ? liText(cur.text) : `${cur.subject}\n${cur.body}`;
    if (!PERSONAL.test(text)) return "الرسالة ما فيها اسم المسؤول ولا اسم شركته ({rgreet} أو {rcompany}) — كل المسؤولين بيستلمون نفس النص تماماً. أضف المتغيّرات من الأزرار تحت الرسالة، أو أكّد إنك تبي كذا.";
    const outs = new Set(recs.map((r) => { const m = build(kind, r, profile, goals, settings, override); return kind === "li" ? m.text : m.subject + "\n" + m.body; }));
    if (outs.size < 2) return "كل الرسائل بتطلع بنفس النص (أسماء وشركات المسؤولين المحددين متشابهة أو ناقصة) — راجع الرسالة والمحددين.";
    return "";
  }
  /* at most `n` people from the same company/entity in one batch (keeps the order given) */
  function limitPerCompany(ids, all, n) {
    const seen = {}, out = [];
    for (const id of ids) { const r = all[id], k = r ? companyKey(r) : ""; if (!k) { out.push(id); continue; } seen[k] = (seen[k] || 0) + 1; if (seen[k] <= n) out.push(id); }
    return out;
  }
  HA.outreach = Object.assign(HA.outreach || {}, { TPL, DEFAULTS, VARS, cfg, current, vars, build, guard, limitPerCompany, companyKey, PERSONAL, liText, inLang, enName });
})(globalThis);
