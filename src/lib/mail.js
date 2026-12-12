/* Application e-mail templates: variables ({name}, {date}…), a ready English and Arabic letter, rendering and safety checks.
   Shared by the background (drafts / sending) and the settings page (editor + preview). */
(function (g) {
  const HA = g.HA;
  const DEFAULTS = {
    en: {
      subject: "Application for {position} – {name}",
      body: `{name}
{phone}
{email}
{location}

{date}

Dear Hiring Manager,

I am writing to express my interest in the {position} position at {company}. With {education}, I am well-equipped to contribute effectively to your team.

My attached resume gives the details of my education, training and hands-on experience, including the work and projects most relevant to this role.

I am particularly drawn to {company} and am eager to contribute to your organization's success by applying my skills and continuing to grow with your team.

I am confident that my technical foundation, dedication and effective communication make me a valuable asset to your team. I would appreciate the opportunity to discuss how my background and experience align with your needs in more detail. Please find my resume attached for your review.

Thank you for considering my application. I look forward to the possibility of contributing to {company}.

Sincerely,
{name}`,
    },
    ar: {
      subject: "التقديم على وظيفة {position} — {name}",
      body: `{name}
{phone}
{email}
{location}

{date}

السادة مسؤولي التوظيف المحترمين،
السلام عليكم ورحمة الله وبركاته،

أتقدم لشغل وظيفة ({position}) لدى {company}، ويسعدني التعبير عن اهتمامي بالانضمام إلى فريقكم. وأرى أن مؤهلي العلمي ({education}) يؤهلني للإسهام بفاعلية في العمل.

أرفقت سيرتي الذاتية وفيها تفاصيل تعليمي وتدريبي وخبراتي ومشاريعي الأقرب لهذه الوظيفة.

يسعدني أن تتاح لي فرصة لمناقشة مدى ملاءمة خلفيتي لاحتياجاتكم بمزيد من التفصيل.

شاكراً لكم حسن اهتمامكم ووقتكم،
{name}`,
    },
  };
  const VARS = [["name", "الاسم الكامل"], ["first", "الاسم الأول"], ["last", "الاسم الأخير"], ["phone", "الجوال"], ["email", "الإيميل"], ["location", "المدينة"], ["date", "تاريخ الإرسال"], ["position", "المسمى الوظيفي"], ["company", "الجهة"], ["education", "المؤهل"], ["source", "الموقع"]];
  const pad = (n) => String(n).padStart(2, "0");
  const fmtDate = (d = new Date()) => `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()}`;
  const EN_EDU = { secondary: "a High School qualification", diploma: "a Diploma", bachelor: "a Bachelor's Degree", master: "a Master's Degree", phd: "a Doctorate (PhD)" };

  /* every variable for one job + the person; the date is the day this runs (the day the message is sent) */
  function vars(job, p, lang, when = new Date()) {
    const ar = lang === "ar", parts = String(p.eduMajor || "").split("|").map((x) => x.trim()).filter(Boolean);
    const majorEn = parts.find((x) => /[A-Za-z]/.test(x)) || "", majorAr = parts.find((x) => /[؀-ۿ]/.test(x)) || "";
    const E = (HA.EDU || []).find((x) => x.id === p.eduLevel);
    const education = ar ? (E ? `${E.ar}${majorAr ? " في " + majorAr : ""}` : "حسب سيرتي المرفقة") : (E ? `${EN_EDU[E.id]}${majorEn ? " in " + majorEn : ""}` : "my academic background and training");
    const cityRow = (HA.CITIES || []).find((c) => c[1] === p.city);
    const location = p.city ? (ar ? `${cityRow ? cityRow[0] : p.city}، السعودية` : `${p.city}, Saudi Arabia`) : "";
    const first = ar ? p.firstName : p.firstNameEn || p.firstName, last = ar ? p.lastName : p.lastNameEn || p.lastName;
    return {
      name: `${first || ""} ${last || ""}`.trim(), first: first || "", last: last || "", phone: p.phone || "", email: p.email || "", location, date: fmtDate(when),
      position: job.title || "", company: job.company || (ar ? "شركتكم الكريمة" : "your company"), education, source: (HA.PNAME && HA.PNAME[job.source]) || "",
    };
  }
  /* {key} → value. A line that holds only an empty variable (no phone, no city…) disappears. Unknown {words} stay so they can be reported. */
  function render(text, v) {
    const has = (k) => Object.prototype.hasOwnProperty.call(v, k), out = [];
    for (const line of String(text || "").split("\n")) {
      const only = line.trim().match(/^\{(\w+)\}$/);
      if (only && has(only[1]) && !v[only[1]]) continue;
      out.push(line.replace(/\{(\w+)\}/g, (m, k) => (has(k) ? v[k] : m)));
    }
    return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  }
  const unresolved = (s) => [...new Set(String(s || "").match(/\{\w+\}/g) || [])];
  /* the person's own template (settings.mail[lang]) or the ready one */
  function build(job, p, lang, mailSettings, when) {
    const t = { ...DEFAULTS[lang], ...((mailSettings || {})[lang] || {}) }, v = vars(job, p, lang, when);
    return { subject: render(t.subject, v), body: render(t.body, v), date: v.date };
  }
  HA.mail = { DEFAULTS, VARS, fmtDate, vars, render, unresolved, build };
})(globalThis);
