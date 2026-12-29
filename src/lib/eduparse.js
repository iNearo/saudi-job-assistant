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
  // Keep regex extraction in JS; send only candidate facts to WASM.
  function decide(kind, data, fallback) {
    const reply = HA.native?.sync?.("profile", { kind, data });
    return reply?.ok && reply.v === 1 && reply.result != null ? reply.result : fallback(data);
  }
  const matches = (pairs, text) => pairs.filter(([, re]) => re.test(text)).map(([id]) => id);
  const yearsIn = (text) => [...text.matchAll(YEAR)].map((m) => +m[1]);
  function educationFacts(text, doc) {
    const block = eduLines(text).slice(0, 8).join("\n"), all = T(text);
    const levels = matches(LEVELS, block), years = yearsIn(block);
    const ar = block.match(MAJOR_AR), uni = block.match(UNI), gpa = all.match(GPA);
    const clean = (s) => (s || "").replace(/\s+/g, " ").trim();
    return {
      levels: levels.length ? levels : matches(LEVELS, all),
      majors: [majorOnly(first(MAJOR_EN, block)), first(MAJOR_AR, block).replace(/^(?:في|فى)\s+/, ""), ar?.[2]].map(clean),
      schools: [uni?.[1], uni?.[2], first(UNI_AR, block), first(UNI, all), first(UNI_AR, all)].map(clean),
      years, otherYears: doc && !years.length ? yearsIn(all) : [], cutoff: new Date().getFullYear() + 1,
      gpa: gpa ? gpa.slice(1, 3) : [],
    };
  }
  function resolveEducation(f) {
    const years = f.years.length ? f.years : f.otherYears.filter(y => y <= f.cutoff);
    return {
      level: f.levels[0] || "",
      major: (f.majors.find(Boolean) || "").slice(0, 60), uni: (f.schools.find(Boolean) || "").slice(0, 80),
      grad: years.length ? String(Math.max(...years)) : "",
      gpa: f.gpa.map(x => x.replace(",", ".")).join("/"),
    };
  }
  function education(text, doc = false) {
    return decide("education", educationFacts(text, doc), resolveEducation);
  }

  /* the latest job in a CV: the line dated «… – Present / حتى الآن», read as «Title – Company» or «Title at Company» */
  const PRESENT = /(?:present|current|now|to date|till date|حتى الآن|حتى الان|حاليا|حالياً|الآن)/i;
  const SEP = /\s+(?:[-–—|@]|at|في|لدى|بشركة)\s+/i;
  function currentRole(text) {
    const L = lines(text), candidates = [];
    for (let i = 0; i < L.length; i++) {
      if (!(PRESENT.test(L[i]) && /\b(19|20)\d\d\b|\d{1,2}\/(19|20)\d\d/.test(L[i]))) continue;
      const MON = /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\b|يناير|فبراير|مارس|أبريل|ابريل|مايو|يونيو|يوليو|أغسطس|اغسطس|سبتمبر|أكتوبر|اكتوبر|نوفمبر|ديسمبر/gi;
      const clean = (s) => s.replace(MON, "").replace(/\(?\b(?:19|20)\d\d\b.*$|\d{1,2}\/(?:19|20)\d\d.*$/, "").replace(/[,،|–—-]\s*$/, "").trim();
      for (const cand of [clean(L[i]), L[i - 1] || "", L[i + 1] || ""].map((x) => x.trim())) {
        if (!cand || cand.length > 90 || PRESENT.test(cand) || /^(experience|work experience|الخبرات?|الخبرة العملية)/i.test(cand)) continue;
        const parts = cand.split(SEP).map((x) => x.trim()).filter(Boolean);
        candidates.push({text:cand, parts});
      }
    }
    return decide('role', candidates, rows => {
      for (const {text, parts} of rows) {
        if (text.replace(/[^A-Za-z\u0600-\u06FF]/g, "").length < 3) continue;
        if (parts.length >= 2) return { title: parts[0].slice(0, 60), employer: parts[1].slice(0, 60) };
        return { title: text.slice(0, 60), employer: "" };
      }
      return { title: "", employer: "" };
    });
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
      out.push({name, levels:matches(LVL, seg)});
    }
    return decide('languages', out, rows => rows.map(({name, levels}) => levels[0] ? `${name} (${levels[0]})` : name).join(" | "));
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

  /* national address: only these five facts and the city, each checked for its shape. The name and ID number on the proof are never returned. */
  function cleanAddress(o) {
    const dg = (v, n) => { const x = String(v || "").replace(/[٠-٩]/g, (c) => "٠١٢٣٤٥٦٧٨٩".indexOf(c)).replace(/\s/g, ""); return new RegExp("^\\d{" + n + "}$").test(x) ? x : ""; };
    const tx = (v) => { const x = String(v || "").replace(/\s+/g, " ").trim().slice(0, 80); return /\d{7,}/.test(x) || !/\p{L}{2}/u.test(x) ? "" : x; };
    return { addrBuilding: dg(o?.building, 4), addrStreet: tx(o?.street), addrDistrict: tx(o?.district), addrPostal: dg(o?.postal, 5), addrExtra: dg(o?.extra, 4), city: tx(o?.city) };
  }
  /* the lines of the SPL «Address Proof» (cvparse.js pdfLatinLines): the values are on the line under their labels */
  function address(lines) {
    const L = (lines || []).map((x) => String(x).replace(/\s+/g, " ").trim()).filter(Boolean), under = (rx) => { const i = L.findIndex((x) => rx.test(x)); return i < 0 ? "" : L[i + 1] || ""; };
    const row = (s) => { const m = /^((?:\d ?){4})(?!\d)\s*(.*?)\s*(?:(?:\d ?){4})?$/.exec(s); return m ? [m[1], m[2]] : ["", ""]; };
    const [building, street] = row(under(/^Building (No|Number)\b/i)), [extra, district] = row(under(/^(Secondary|Additional) (No|Number)\b/i));
    const postal = (/^(?:\d ?){5}/.exec(under(/^(Postal|Zip) Code\b/i)) || [""])[0], city = under(/^City\b/i);
    return cleanAddress({ building, street, extra, district, postal, city });
  }

  HA.eduparse = { address, cleanAddress, education, currentRole, languages, suggest, level };
})(globalThis);