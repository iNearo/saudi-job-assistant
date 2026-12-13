/* Reading a graduation document and a CV for the facts forms ask: degree, major, university, graduation date, GPA, current role, languages.
   Text only (a PDF / DOCX with text — a scanned picture has none, the person types it). Nothing is invented: a value is returned only when
   the text names it; the person sees every suggestion and chooses to use it. Used by the app page (profile) and the tests. */
(function (g) {
  const HA = g.HA;
  const T = (s) => String(s || "").replace(/[‎‏‪-‮]/g, "").replace(/[ \t]+/g, " ");
  const lines = (s) => T(s).split(/\n+/).map((x) => x.trim()).filter(Boolean);
  const first = (re, s) => { const m = String(s).match(re); return m ? (m[1] || m[0]).trim() : ""; };

  /* degree level → HA.EDU ids (util.js) */
  const LEVELS = [
    ["phd", /\b(ph\.?\s?d|doctor(?:ate)? of)\b|دكتوراه/i],
    ["master", /\bmaster'?s?\b|\bm\.?\s?(?:sc|a|ba|eng)\b\.?|ماجستير/i],
    ["bachelor", /\bbachelor'?s?\b|\bb\.?\s?(?:sc|a|eng|ba)\b\.?|بكالوريوس/i],
    ["diploma", /\b(?:associate|higher)?\s*diploma\b|دبلوم/i],
    ["secondary", /high school|secondary school|الثانوية|ثانوية عامة|الشهادة الثانوية/i],
  ];
  const level = (s) => { for (const [id, re] of LEVELS) if (re.test(s)) return id; return ""; };

  const MAJOR_EN = /(?:bachelor|master|diploma|degree|b\.?\s?sc|m\.?\s?sc|b\.?\s?a|m\.?\s?a)[^\n]{0,40}?\b(?:in|of)\s+([A-Za-z&,\- ]{3,60}?)(?=\s*(?:\(|,|\n|\bfrom\b|\bwith\b|\bat\b|\bgpa\b|$|\d))/i;
  const MAJOR_AR = /(?:بكالوريوس|ماجستير|دبلوم|دكتوراه)\s*(?:في|فى)?\s*(?:تخصص\s*)?([؀-ۿ ]{3,50}?)(?=\s*(?:من|بتقدير|بمعدل|جامعة|،|\n|$|\d))|تخصص\s*[:：]?\s*([؀-ۿ ]{3,50}?)(?=\s*(?:من|بتقدير|بمعدل|جامعة|،|\n|$|\d))/;
  const UNI = /((?:king|prince|princess|imam|umm|islamic|saudi electronic|al[- ][a-z]+|[a-z]+)\s(?:[a-z]+\s){0,5}?(?:university|college|institute)(?:\s(?:of|for)\s[a-z &]{3,40})?)|((?:university|college|institute) of [a-z &]{3,50})/i;
  const UNI_AR = /((?:جامعة|كلية|معهد)\s[؀-ۿ ]{3,50}?)(?=\s*(?:،|\n|$|بمدينة|في\s|بتقدير|\d))/;
  const YEAR = /\b(19[89]\d|20[0-4]\d)\b/g;
  const GPA = /(?:gpa|cgpa|grade point average|المعدل(?: التراكمي)?)\s*(?:[:：]|of|is|=)?\s*(\d(?:[.,]\d{1,2})?)\s*(?:\/|out of|من)\s*(\d(?:[.,]\d{1,2})?)/i;

  /* the line about the degree: where the level word is */
  const eduLines = (text) => lines(text).filter((l) => level(l) || /university|college|جامعة|كلية|graduat|تخرج/i.test(l));

  /* one document (graduation document / transcript / the CV's education part) → { level, major, uni, grad, gpa } */
  const majorOnly = (m) => (/\bin\s+/i.test(m) ? m.split(/\bin\s+/i).pop() : m).replace(/^(?:the\s+)?(?:degree\s+of\s+)?/i, "");
  function education(text, doc = false) {
    const L = eduLines(text), block = L.slice(0, 8).join("\n"), all = T(text);
    const lv = level(block) || level(all);
    const major = majorOnly(first(MAJOR_EN, block)) || first(MAJOR_AR, block).replace(/^(?:في|فى)\s+/, "") || (block.match(MAJOR_AR) || [])[2] || "";
    const uni = (block.match(UNI) || [])[1] || (block.match(UNI) || [])[2] || first(UNI_AR, block) || first(UNI, all) || first(UNI_AR, all);
    let years = [...block.matchAll(YEAR)].map((m) => +m[1]);
    if (!years.length && doc) years = [...all.matchAll(YEAR)].map((m) => +m[1]).filter((y) => y <= new Date().getFullYear() + 1);      // a certificate dates the graduation anywhere on it (often «… 1446هـ الموافق 2024»)
    const gpa = all.match(GPA);
    return {
      level: lv,
      major: major.replace(/\s+/g, " ").trim().slice(0, 60),
      uni: String(uni || "").replace(/\s+/g, " ").trim().slice(0, 80),
      grad: years.length ? String(Math.max(...years)) : "",
      gpa: gpa ? `${gpa[1].replace(",", ".")}/${gpa[2].replace(",", ".")}` : "",
    };
  }

  /* the latest job in a CV: the line dated «… – Present / حتى الآن», read as «Title – Company» or «Title at Company» */
  const PRESENT = /(?:present|current|now|to date|till date|حتى الآن|حتى الان|حاليا|حالياً|الآن)/i;
  const SEP = /\s+(?:[-–—|@]|at|في|لدى|بشركة)\s+/i;
  function currentRole(text) {
    const L = lines(text);
    for (let i = 0; i < L.length; i++) {
      if (!(PRESENT.test(L[i]) && /\b(19|20)\d\d\b|\d{1,2}\/(19|20)\d\d/.test(L[i]))) continue;
      const MON = /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\b|يناير|فبراير|مارس|أبريل|ابريل|مايو|يونيو|يوليو|أغسطس|اغسطس|سبتمبر|أكتوبر|اكتوبر|نوفمبر|ديسمبر/gi;
      const clean = (s) => s.replace(MON, "").replace(/\(?\b(?:19|20)\d\d\b.*$|\d{1,2}\/(?:19|20)\d\d.*$/, "").replace(/[,،|–—-]\s*$/, "").trim();
      for (const cand of [clean(L[i]), L[i - 1] || "", L[i + 1] || ""].map((x) => x.trim())) {
        if (!cand || cand.replace(/[^A-Za-z\u0600-\u06FF]/g, "").length < 3 || cand.length > 90 || PRESENT.test(cand) || /^(experience|work experience|الخبرات?|الخبرة العملية)/i.test(cand)) continue;
        const parts = cand.split(SEP).map((x) => x.trim()).filter(Boolean);
        if (parts.length >= 2) return { title: parts[0].slice(0, 60), employer: parts[1].slice(0, 60) };
        return { title: cand.slice(0, 60), employer: "" };
      }
    }
    return { title: "", employer: "" };
  }

  /* languages the CV names, with a level when it says one: "Arabic (Native) | English (Fluent)" */
  const LANGS = [["Arabic", /\barabic\b|العربية|عربي/i], ["English", /\benglish\b|الإنجليزية|الانجليزية|إنجليزي|انجليزي/i], ["French", /\bfrench\b|الفرنسية/i],
    ["Urdu", /\burdu\b|الأوردية|الاوردو/i], ["Hindi", /\bhindi\b|الهندية/i], ["Spanish", /\bspanish\b|الإسبانية/i], ["German", /\bgerman\b|الألمانية/i],
    ["Chinese", /\bchinese\b|mandarin|الصينية/i], ["Turkish", /\bturkish\b|التركية/i], ["Tagalog", /\btagalog\b|filipino/i]];
  const LVL = [["Native", /native|mother tongue|اللغة الأم|الأم|لغتي الأم/i], ["Fluent", /fluent|proficient|excellent|ممتاز|طلاقة|بطلاقة/i],
    ["Advanced", /advanced|متقدم/i], ["Intermediate", /intermediate|good|very good|جيد|متوسط/i], ["Basic", /basic|beginner|elementary|مبتدئ|أساسي/i]];
  function languages(text) {
    const L = lines(text), at = L.findIndex((l) => /^(languages?|اللغات|المهارات اللغوية)\b/i.test(l));
    const scope = at >= 0 ? L.slice(at, at + 8) : L.filter((l) => /language|لغة|اللغة/i.test(l));
    const out = [];
    for (const [name, re] of LANGS) {
      const ln = scope.find((l) => re.test(l)); if (!ln) continue;
      const seg = ln.split(/[,،;|•]/).find((x) => re.test(x)) || ln;
      const lv = (LVL.find(([, r]) => r.test(seg)) || [""])[0];
      out.push(lv ? `${name} (${lv})` : name);
    }
    return out.join(" | ");
  }

  /* CV + graduation document → suggestions for the profile (only the empty / different ones are offered) */
  function suggest({ cvText = "", docText = "" } = {}) {
    const d = education(docText, true), c = education(cvText), r = currentRole(cvText);
    return {
      eduLevel: d.level || c.level, eduMajor: d.major || c.major, eduUni: d.uni || c.uni, eduGradDate: d.grad || c.grad, eduGpa: d.gpa || c.gpa,
      curTitle: r.title, curEmployer: r.employer, languages: languages(cvText),
      from: docText ? "doc" : "cv",
    };
  }

  HA.eduparse = { education, currentRole, languages, suggest, level };
})(globalThis);
