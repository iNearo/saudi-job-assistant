/* One place that decides what may be said about the person, for every application path (site scripts, form filler, AI answers, the agent, the engine).
   Order of sources: 1) what the person confirmed himself, 2) his CV and projects, 3) a conclusion that follows from those two.
   Nothing found = UNKNOWN: the question goes back to him. Silence in the CV is never a «No», and never a number. */
(function (g) {
  const HA = g.HA, N = (s) => HA.norm(String(s ?? "")).replace(/\s+/g, " ").trim();
  const YES = "Yes|نعم", NO = "No|لا";
  const esc = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  /* ---------- 1) what the person confirmed ---------- */
  const STD = ["yearsExp", "salary", "notice", "relocate", "authorized", "sponsorship", "nationality", "linkedin", "birthDate", "birthPlace", "gender", "maritalStatus"];
  /* older versions wrote the starting values («Yes» to relocating, 0 years…) next to the person's own: a value equal to its default, or a number of years
     (it was taken from the chosen track), counts only after he confirmed it (answers.ok) */
  const isOk = (a, k) => { const v = String(a?.[k] ?? "").trim(); return !!v && (!!a.ok?.[k] || (k !== "yearsExp" && v !== String(HA.ANSWER_DEFAULTS?.[k] || ""))); };
  const unconfirmed = (a) => STD.filter((k) => String(a?.[k] ?? "").trim() && !isOk(a, k));
  const mineAuto = (x) => x?.ev === "إجابتك";          // typed by the person on the agent's panel; everything else in autoCustom was written by an AI and is never used as a fact
  function confirmed(a0) {
    const a = a0 || {}, out = {};
    for (const k of STD) out[k] = isOk(a, k) ? a[k] : "";
    out.custom = [...(a.custom || []), ...(a.autoCustom || []).filter(mineAuto)].filter((c) => c?.k && c.a && !HA.guard?.isIdQ?.(c.k));
    return out;
  }
  /* never kept: ID / bank numbers, passwords, codes, birth date (it has its own field), consent */
  const NOSAVE = /password|passcode|\botp\b|verification code|one.?time|كلمه (ال)?(مرور|سر)|رمز (ال)?(تحقق|تاكيد)|card number|\bcvv\b|date of birth|birth ?date|تاريخ (ال)?ميلاد|consent|i agree|i certify|terms (and|&)|privacy (policy|statement)|signature|اوافق|اقر |توقيع/;
  const entry = (q, a, ctx = {}) => {
    const k = String(q || "").replace(/\s+/g, " ").trim().slice(0, 200), v = String(a ?? "").trim().slice(0, 300);
    if (!k || !v || HA.guard?.isIdQ?.(k) || NOSAVE.test(N(k)) || HA.guard?.isAiTrap?.(k)) return null;
    return { k, a: v, by: "me", at: Date.now(), ...(ctx.company ? { co: String(ctx.company).slice(0, 80) } : {}), ...(ctx.job ? { job: String(ctx.job).slice(0, 80) } : {}), ...(ctx.host ? { host: ctx.host } : {}), ...(ctx.src ? { src: ctx.src } : {}) };
  };
  /* the same question (for a question about a company: the same company too) keeps one answer, the newest */
  const put = (list, e) => [...(list || []).filter((c) => !(N(c.k) === N(e.k) && (!companyQ(e.k) || sameCo(c.co, e.co)))), e].slice(-400);
  async function remember(q, a, ctx) {
    const e = entry(q, a, ctx); if (!e) return false;
    await HA.store.patch("settings", (st) => { const an = st.answers || {}; st.answers = { ...an, custom: put(an.custom, e), autoCustom: (an.autoCustom || []).filter((c) => N(c.k) !== N(e.k)) }; return st; }, {});
    return true;
  }

  /* ---------- what a question is about ---------- */
  function companyQ(q) {
    const t = N(q); if (/^i (currently|still) work here/.test(t)) return false;          // a box inside one job of the work history, about THAT employer
    return /\b(work|worked|working|employed|employee|intern|interned|appl(y|ied)|interviewed|contractor)\b.{0,70}\b(here|for us|with us|at us|(our|this|the) (company|group|organi[sz]ation|firm|employer|bank|hospital|hotel)|its (affiliates|subsidiaries))\b/.test(t)
      || /\b(ever|previously|formerly|before|currently|current|former|past)\b.{0,40}\b(worked|employed|work|working|employee|interned|applied|interviewed)\b.{0,12}\b(for|at|by|to)\b/.test(t)
      || /\b(worked|employed|interned|applied)\b.{0,12}\b(for|at|by|to)\b.{0,60}\b(before|previously|in the past)\b/.test(t)
      || /\bemployed (in|with)\b/.test(t) || /\b(former|previous|ex.?|current) (employee|staff|intern)\b/.test(t)
      || /\b(relatives?|family members?|spouse|friends?|acquaintances?)\b.{0,70}\b(work|works|working|employed|employee|company|group|organi[sz]ation)\b/.test(t)
      || /\bwhy\b.{0,40}\b(join|work (for|at|with)|this (company|role|position)|us)\b/.test(t)
      || /(سبق|عملت|تعمل|موظف|تقدمت|تدربت|قدمت).{0,50}(لدينا|معنا|عندنا|شركتنا|(ال)?شركه|مجموعه|لدي )/.test(t)
      || /(قريب|اقارب|اقرباء|احد افراد).{0,60}(يعمل|يعملون|موظف|لدينا|الشركه|شركه)/.test(t) || /(لماذا|ليش|لم ).{0,30}(الانضمام|العمل (لدينا|معنا|في شركه))/.test(t);
  }
  const coKey = (s) => N(s).replace(/\b(the|co|company|group|ltd|llc|inc|corp|corporation|plc|holding|international|sa|ksa|saudi arabia)\b|شركه|مجموعه|القابضه|المحدوده/g, " ").replace(/[^a-z0-9\u0621-\u064a]+/g, " ").trim();
  const sameCo = (a, b) => { const x = coKey(a), y = coKey(b); return !!x && x === y; };          // «Acme» is not «Acme Logistics»
  /* expected / current / accept / other, or null when it is not about pay */
  function salaryKind(q) {
    const t = N(q); if (!/\b(salary|salaries|pay|wage|compensation|remuneration|package)\b|راتب|رواتب|الاجر\b/.test(t)) return null;
    if (/\b(current|currently|present|last|latest|previous|existing|drawn|drawing|history)\b|حالي|سابق|الاخير|تتقاضي/.test(t)) return "current";
    if (/\b(accept|acceptable|comfortable|okay|ok with|agree|suits?|works? for you|match(es)?|happy|interested|willing)\b|مهتم|مناسب|موافق|توافق|تقبل|يناسبك/.test(t)) return "accept";
    if (/expect|desired|require|asking|minimum|توقع|مطلوب|ترغب/.test(t)) return "expected";
    return "other";
  }
  const YR = "(?:years?|yrs?|سنوات|سنه|سنين|اعوام)";
  const yearsQ = (q) => { const t = N(q); return new RegExp(`${YR}.{0,45}(experience|خبر(ه|ات|تك))|(experience|خبر(ه|ات|تك)).{0,35}${YR}|how many years|كم (سنه|سنوات)|عدد سنوات`).test(t); };
  const askedYears = (q) => { const t = N(q), m = t.match(new RegExp(`(\\d{1,2})\\s*(?:\\+|plus)?\\s*(?:(?:-|–|to|الي)\\s*\\d{1,2})?\\s*\\+?\\s*${YR}`)); return m ? +m[1] : /سنتين|two years/.test(t) ? 2 : null; };
  const yesNoQ = (q) => /^(do|does|did|are|is|have|has|had|can|could|will|would|were|was|هل|عندك|لديك)\b|^(هل|عندك|لديك)( |$)/.test(N(q).replace(/^[\d.)\s*-]+/, ""));
  const STOP = new Set(("the a an and or of in with using any work working worked professional experience experienced years year yrs role job this that your you have has do does did to for on at as is are be been how many much what least minimum more than plus over before previously ever currently current strong good hands level knowledge proficient proficiency familiar familiarity skilled skills skill tool tools total overall field industry position similar relevant related general these such area sector company companies organization practical proven solid previous basic advanced we our employment employed full-time part-time full part time today date till until now " +
    "هل لديك عندك خبره خبرات خبرتك معرفه مع في علي من كم عدد سنوات سنه سنين اي هذا المجال العمليه العمل او و التعامل استخدام مجال").split(" "));
  const sig = (t) => [...new Set(N(t).replace(/[?؟!"'’“”«»()[\]:;*]/g, " ").split(/[\s,،]+/).map((w) => (/^\.net\b/.test(w) ? w.replace(/[.\-]+$/, "") : w.replace(/^[.\-]+|[.\-]+$/g, ""))).filter((w) => w.length >= 2 && !/^\d+\+?$/.test(w) && !STOP.has(w)))];
  /* the tool / subject after «with, in, using…», else what follows «have / hold / know» */
  function topicOf(q) {
    const t = N(q), m = t.match(/(?:\b(?:with|using|in|of|on)|(?:^|\s)(?:مع|في|علي))\s+((?:[^?؟.!؛;:\n]|\.(?=[a-z0-9])){2,90})/);
    if (m && sig(m[1]).length) return m[1];
    const h = t.match(/(?:\b(?:have|hold|possess|know|speak|use)|لديك|عندك|تملك|تجيد)\s+(?:an? |any |the )?((?:[^?؟.!;:\n]|\.(?=[a-z0-9])){2,70})/);
    return h && sig(h[1]).length ? h[1] : "";
  }
  /* every meaningful word of the subject is in the CV (any one side of «X or Y»), and not next to a «no / without» */
  const hasWord = (cv, w) => { const re = new RegExp(`(^|[^a-z0-9+#\\u0621-\\u064a])(?:ال|وال|بال|و|ب)?${esc(w.replace(/^ال(?=.{3})/, "").replace(/(?<=[a-z]{3})s$/, ""))}s?(?=$|[^a-z0-9+#\\u0621-\\u064a])`, "g"); let m; while ((m = re.exec(cv))) if (!/\b(no|not|without|never|lack)\b[^.\n]{0,18}$|(بدون|لا يوجد|ليس)[^.\n]{0,18}$/.test(cv.slice(Math.max(0, m.index - 24), m.index + 1))) return true; return false; };
  const inCv = (topic, cvText) => {
    const cv = HA.norm(cvText || ""); if (cv.length < 80 || !topic) return false;
    return N(topic).split(/\s+or\s+|\s+او\s+|\s*\/\s*/).some((p) => { const w = sig(p); return w.length > 0 && w.every((x) => hasWord(cv, x)); });
  };
  /* years with one subject: only when the CV itself says the number beside it («7 years in support, 1 year using Python» → Python 1) */
  function topicYears(topic, cvText) {
    const w = sig(topic); if (!w.length) return null; let best = null;
    for (const line of HA.norm(cvText || "").split(/\n+|\.\s+|[•;؛]/)) { if (!w.every((x) => hasWord(line, x))) continue;
      const yr = (t) => [...t.matchAll(new RegExp(`(\\d{1,2})\\s*\\+?\\s*${YR}`, "g"))].map((m) => +m[1]).filter((n) => n <= 45), all = yr(line); if (!all.length) continue;
      const own = all.length === 1 ? all : line.split(/[,،]|\band\b|\s+و(?=\d)/).filter((c) => w.every((x) => hasWord(c, x))).flatMap((c) => { const n = yr(c); return n.length === 1 ? n : []; });
      if (own.length) best = Math.max(best || 0, ...own); }
    return best;
  }
  const num = (v) => { const m = HA.normDigits(String(v ?? "")).replace(/[,٬]/g, "").match(/\d+(?:\.\d+)?/); return m ? +m[0] : null; };
  /* → «Yes» / «No» / a number as text / null. The total is never given as the years of one tool or field. */
  function years(q, answers, cvText) {
    const topic = topicOf(q), spec = sig(topic).length > 0, total = num(answers?.yearsExp), n = askedYears(q);
    let have = spec ? topicYears(topic, cvText) : total;
    if (spec && have == null && total === 0) have = 0;                                   // no work at all → none in this subject either
    if (n != null && yesNoQ(q)) return have != null ? (have >= n ? YES : NO) : spec && total != null && total < n ? NO : null;          // less in total than what is asked: less in the subject too
    return have == null ? null : String(have);
  }

  /* ---------- may this saved answer be used for this question? ---------- */
  const FILL = new Set("currently please position role job indicate select specify company provide enter kindly following below".split(" "));
  const digits = (s) => (HA.normDigits(String(s || "")).match(/\d+/g) || []).sort().join();
  function usable(c, q, company) {
    if (!c?.k || !c.a) return false;
    if (companyQ(q) || companyQ(c.k)) { if (!company || !sameCo(c.co, company)) return false; }          // about one company: never carried to another
    const sk = salaryKind(q), ck = salaryKind(c.k); if (sk || ck) { if (sk !== ck && !(ck === "other" && sk === "expected")) return false; }
    if (digits(c.k) !== digits(q) && (digits(c.k) || (yearsQ(q) && yesNoQ(q)))) return false;          // «2 years?» says nothing about «8 years?»
    if (yearsQ(q) || yearsQ(c.k)) { if (yearsQ(q) !== yearsQ(c.k) && HA.qWords(c.k).length > 3) return false; const a = sig(topicOf(c.k)), b = sig(topicOf(q)); if (a.join() !== b.join() && (a.some((x) => !b.includes(x)) || b.some((x) => !a.includes(x)))) return false; }
    const kw = HA.qWords(c.k), lw = HA.qWords(q);
    if (kw.length > 3 && kw.some((w) => !lw.includes(w) && !FILL.has(w)) && lw.some((w) => !kw.includes(w) && !FILL.has(w))) return false;          // one word swapped for another («Excel» → «Python») is another question
    { const a = sig(topicOf(c.k)), b = sig(topicOf(q)); if (yesNoQ(c.k) && yesNoQ(q) && a.length && b.length && a.some((x) => !b.includes(x)) && b.some((x) => !a.includes(x))) return false; }
    return true;
  }

  /* ---------- may this answer (from an AI) be written? ---------- */
  const yn = (v) => (/^(yes|y|true|نعم|ايوه|اجل)\b|^نعم/.test(N(v)) ? "yes" : /^(no|n|false|none|never|not applicable|n\/a|لا|لا يوجد|ابدا)(\b|$|\s)/.test(N(v)) ? "no" : "");
  const same = (a, b) => String(a ?? "").split("|").some((x) => { const p = N(x), v = N(b); return !!p && (p === v || (yn(p) && yn(p) === yn(v)) || (num(p) != null && num(p) === num(v) && !/[a-z\u0621-\u064a]/.test(p + v))); });
  const STDQ = [["relocate", /relocat|willing to move|الانتقال/], ["sponsorship", /sponsor|كفاله|نقل خدمات/], ["authorized", /(authori[sz]ed|eligible|legally|right).{0,30}work|حق العمل|مصرح/], ["notice", /notice period|available to start|start date|when can you (start|join)|earliest start|فتره الاشعار|متي (يمكنك|تقدر)|المباشره/], ["nationality", /nationalit|national\b|citizen|الجنسيه|سعودي/], ["gender", /\bgender\b|\bsex\b|(^|\s)الجنس(\s|$)/], ["maritalStatus", /marital|الحاله الاجتماعيه/]];
  const RANK = ["secondary", "diploma", "bachelor", "master", "phd"];
  const degreeIn = (t) => (/ph\.?d|doctor(ate|al)|دكتوراه/.test(t) ? 4 : /master|\bm\.?sc\b|\bmba\b|ماجستير/.test(t) ? 3 : /bachelor|\bb\.?sc\b|بكالوريوس|university degree|undergraduate|شهاده جامعيه/.test(t) ? 2 : /diploma|دبلوم/.test(t) ? 1 : -1);
  const days = (v) => { const t = N(v); if (/immediate|now|right away|asap|فور|الان|مباشره/.test(t)) return 0; const n = /شهرين/.test(t) ? 2 : /اسبوعين/.test(t) ? 2 : num(t) ?? (/month|week|شهر|اسبوع/.test(t) ? 1 : null); return n == null ? null : /month|شهر|اشهر/.test(t) ? n * 30 : /week|اسبوع|اسابيع/.test(t) ? n * 7 : n; };
  /* → { ok, why }. ctx: { answers (confirmed), profile, cvText, company, said: [{k,a}] answers given in this run, evidence } */
  function check(q, v, ctx = {}) {
    const t = N(q), A = ctx.answers || {}, no = (why) => ({ ok: false, why }), yes = { ok: true, why: "" }, w = yn(v), cv = ctx.cvText || "", p = ctx.profile || {};
    if (!t || !String(v ?? "").trim()) return yes;
    const said = (ctx.said || []).filter((c) => N(c.k) === t).at(-1); if (said) return same(said.a, v) || N(v).includes(N(said.a)) || N(said.a).includes(N(v)) ? yes : no("يخالف جوابك في هذا الطلب");
    const saved = HA.matchAnswer(q, A.custom, q, ctx.company); if (saved && !saved.ai) return same(saved.a, v) || (N(v).length > 3 && (N(saved.a).includes(N(v)) || N(v).includes(N(saved.a)))) ? yes : no("يخالف إجابتك المحفوظة");
    const sk = salaryKind(q); if (sk) { const s = num(A.salary), x = num(v), year = /\b(annual(ly)?|yearly|per (year|annum)|a year)\b|سنوي|في السنه/.test(t), fx = /\b(usd|dollars?|aed|dirhams?|eur|euros?|gbp|pounds?|qar|kwd|bhd|omr|egp|inr)\b|[$€£]|دولار|درهم|يورو|دينار|جنيه/.test(`${t} ${N(v)}`); return sk === "expected" && s && !fx && x === (year ? s * 12 : s) ? yes : no(sk === "expected" ? "ما أكدت راتبك المتوقع" : "سؤال راتب ما أكدت جوابه"); }
    if (companyQ(q)) { const cur = N(p.curEmployer), about = ctx.company && (w === "yes") && /\b(work|worked|employed|employee)\b|عملت|موظف/.test(t) && !/relative|family|friend|spouse|قريب|اقارب|appl|تقدم/.test(t) && sig(coKey(ctx.company)).length && sig(coKey(ctx.company)).every((x) => hasWord(HA.norm(cv + "\n" + cur), x)); return about ? yes : no("سؤال يخص هذي الشركة وما فيه دليل"); }
    if (yearsQ(q)) {
      const have = years(q, A, cv); if (have == null) return no("ما فيه عدد سنوات مؤكد لهذا الشي");
      if (w || /^(Yes|No)\|/.test(have)) return w === yn(have.split("|")[0]) ? yes : no("ما يطابق سنوات خبرتك المؤكدة");
      const r = N(v).match(/(\d+)\s*(?:-|–|to|الي)\s*(\d+)/), h = +have; if (r) return h >= +r[1] && h <= +r[2] ? yes : no("ما يطابق سنوات خبرتك المؤكدة");
      const x = num(v); return x === h || (/\+|more|over|اكثر/.test(N(v)) && h >= x) || (/less|under|اقل/.test(N(v)) && h < x) ? yes : no("ما يطابق سنوات خبرتك المؤكدة");
    }
    const std = STDQ.find(([, re]) => re.test(t));
    if (std && (w || ["gender", "maritalStatus", "nationality", "notice"].includes(std[0]))) {
      const mine = A[std[0]]; if (!mine) return no("ما أكدت هالمعلومة في «إجاباتي»");
      if (std[0] === "nationality" && w) { const s = String(mine).split("|").some((x) => N(x) && t.includes(N(x))); return (w === "yes") === s ? yes : no("يخالف جنسيتك المحفوظة"); }
      if (std[0] === "notice" && !w && !same(mine, v)) { const a = days(String(mine).split("|")[0]), b = days(v); if (a == null || b == null || Math.abs(a - b) > 3) return no("يخالف موعد المباشرة اللي أكدته"); }
      return std[0] === "notice" || same(mine, v) || N(v).includes(N(String(mine).split("|")[0])) ? (std[0] === "notice" && w ? no("ما أكدت هالمعلومة في «إجاباتي»") : yes) : no("يخالف إجابتك المؤكدة");
    }
    if (HA.SENSITIVE_Q?.test(q)) return /prefer not|not wish|decline|افضل عدم/.test(N(v)) ? yes : no("سؤال شخصي جوابه عندك أنت");
    if (w && (yesNoQ(q) || /[?؟]\s*\*?\s*$/.test(String(q).trim()))) {
      const dg = degreeIn(t), rk = RANK.indexOf(p.eduLevel); if (dg > 0 && rk >= 0 && !/\bin\b|\bof\b| في /.test(t.replace(/bachelor'?s? of|master'?s? of/g, ""))) return (rk >= dg) === (w === "yes") ? yes : no("يخالف مؤهلك المحفوظ");
      if (w === "no") return no("عدم ذكر الشي في السيرة ما يعني «لا»");
      if (/\b(willing|able to|comfortable|available|can you|could you|would you|ready|accept|open to)\b|مستعد|تقبل|تقدر|موافق|يناسبك/.test(t)) return no("سؤال عن رغبتك، جوابه عندك أنت");
      if (/currently (employed|working)|are you employed/.test(t)) return /(present|current|now|till date|حتي الان|حاليا)/.test(HA.norm(cv)) ? yes : no("ما لقينا دليل في سيرتك");
      return inCv(topicOf(q), cv) ? yes : no("ما لقينا دليل في سيرتك");
    }
    if (/how many|number of|(^|\s)كم(\s|$)|عدد /.test(t) && num(v) != null) return new RegExp(`(^|[^\\d])${num(v)}([^\\d]|$)`).test(HA.normDigits(cv)) ? yes : no("رقم ما له دليل في سيرتك");
    if (ctx.evidence !== undefined) return grounded(ctx.evidence, `${cv}\n${ctx.facts || ""}`) || grounded(v, `${cv}\n${ctx.facts || ""}`) ? yes : no("ما فيه دليل من سيرتك");
    return yes;
  }
  /* the quoted line is really in the source (most of its words, in one stretch of text) */
  function grounded(quote, source) {
    const a = sig(quote); if (!a.length || /^(none|n\/a|unknown|-)$/.test(N(quote))) return false;
    const src = HA.norm(source); if (src.replace(/\s+/g, " ").includes(N(quote))) return true;
    return src.split(/\n+/).some((l) => a.filter((w) => hasWord(l, w)).length >= Math.max(1, Math.ceil(a.length * 0.7)));
  }

  /* ---------- does the person qualify? ----------
     desc: the ad. → { verdict: "ok" | "review" | "no", unmet, unknown, preferred, have, missing, coverage, yearsNeeded }
     unmet = a must he does not meet, by facts he confirmed; unknown = a must nothing answers (he is asked); preferred things never block. */
  const SKILLS = ["python", "java", "javascript", "typescript", "c++", "c#", "sql", "mysql", "postgresql", "oracle", "mongodb", "aws", "azure", "gcp", "docker", "kubernetes", "linux", "windows server", "active directory", "networking", "tcp/ip", "firewall", "fortinet", "palo alto", "cisco", "siem", "splunk", "qradar", "incident response", "penetration testing", "nessus", "wireshark", "iso 27001", "nist", "devops", "terraform", "ansible", "ci/cd", "git", "react", "angular", "node.js", "php", "laravel", "django", ".net", "machine learning", "data analysis", "power bi", "tableau", "excel", "sap", "erp", "autocad", "revit", "primavera", "etabs", "staad", "matlab", "solidworks", "plc", "scada", "ifrs", "quickbooks", "payroll", "salesforce", "crm", "seo", "photoshop", "illustrator", "figma", "scrum", "agile", "jira", "project management", "hvac", "ms project", "odoo", "haccp", "gmp", "inventory", "logistics", "warehouse", "supply chain", "procurement", "customer service", "quality control", "laboratory"];
  const CERTS = ["pmp", "cissp", "cisa", "cism", "ceh", "oscp", "ccna", "ccnp", "ccie", "security+", "prince2", "socpa", "acca", "cpa", "cma", "cfa", "scfhs", "pmi-acp", "six sigma", "nebosh"];
  const term = (t, x) => new RegExp(`(^|[^a-z0-9+#.])${esc(x)}(?=$|[^a-z0-9+#])`, "i").test(t);
  const MUST = /\b(required|requires?|must|mandatory|minimum|at least|essential|need(ed)?)\b|يشترط|مطلوب|لازم|الزامي|لا تقل|لا يقل|ضروري/, SOFT = /\b(preferred|preferably|a plus|is plus|advantage|advantageous|nice to have|desirable|desired|bonus|ideally|asset)\b|مفضل|يفضل|ميزه|افضليه/;
  const NOTREQ = /\b(not|no longer) (strictly )?(required|mandatory|essential|needed|necessary|a must)\b|\bno\b[^,،]{0,30}\b(required|needed|necessary)\b|(لا|ما) (يشترط|يلزم|تشترط)|(غير|مو|ليس|ليست) (مطلوب|الزامي|ضروري|شرط)/;
  const H_SOFT = /^(preferred|nice to have|bonus|desirable|good to have|plus|المهارات المفضله|يفضل|مزايا اضافيه)/, H_MUST = /^(requirements?|qualifications?|minimum|required|must have|what (you|we).{0,25}(need|bring|looking)|who you are|skills|job requirements?|المتطلبات|الشروط|الموهلات|المهارات المطلوبه|شروط)/, H_END = /^(responsibilit|duties|about (us|the)|benefits|what we offer|key (tasks|responsib)|job description|overview|how to apply|similar jobs|people also|المهام|المسووليات|عن الشركه|المزايا|نبذه)/;
  /* «Python required, SAP preferred» / «PMP is required, a cover letter is not»: every part keeps its own word. A part with no word of its own follows the parts around it, and «required» wins when they disagree */
  const word = (p) => (NOTREQ.test(p) ? "soft" : SOFT.test(p) ? "soft" : MUST.test(p) ? "must" : "");
  function clauses(x) {
    if (!(NOTREQ.test(x) || SOFT.test(x)) || !MUST.test(x.replace(new RegExp(NOTREQ.source, "g"), " "))) return [{ x, k: word(x) }];
    /* «Python (required)» stays one part; «(cover letter not required)» is a part of its own */
    let ps = x.replace(/\(([^()]*)\)/g, (_, c) => (c.trim().split(/\s+/).length <= 2 ? ` ${c} ` : `, ${c} ,`)).split(/[,،]|[\/:](?=[^\/:]*\b(?:not|no longer)\b)|\s[-–—|]\s|\bbut\b|\bwhile\b|\bhowever\b|\s+و(?=(?:لا|ما) (?:يشترط|يلزم|تشترط))|\s+(?:لكن|ولكن)\s+/);
    ps = ps.flatMap((p) => { const at = [...p.matchAll(/\band\b/g)].find((m) => word(p.slice(0, m.index)) === "must" && word(p.slice(m.index)) === "soft" || word(p.slice(0, m.index)) === "soft" && word(p.slice(m.index)) === "must"); return at ? [p.slice(0, at.index), p.slice(at.index + 3)] : [p]; }).map((p) => p.trim()).filter(Boolean);
    const ks = ps.map(word);
    return ps.map((p, i) => { if (ks[i]) return { x: p, k: ks[i] }; const a = ks.slice(0, i).reverse().find(Boolean), b = ks.slice(i + 1).find(Boolean); return { x: p, k: a === "must" || b === "must" ? "must" : a || b || "" }; });
  }
  function lines(desc) {
    let sec = ""; const out = [];
    for (const raw of HA.norm(desc).split(/\n+|[•·▪●;؛]|(?<=[a-z\u0621-\u064a)])\.\s+/)) {
      const x = raw.replace(/^[\s\-*–]+/, "").replace(/\s+/g, " ").trim(); if (!x) continue;
      const head = x.length < 70 && (/[:：]$/.test(x) || x.split(" ").length <= 6);
      if (head) { if (H_SOFT.test(x)) { sec = "soft"; if (/[:：]$/.test(x) || x.split(" ").length <= 3) continue; } else if (H_MUST.test(x)) { sec = "must"; } else if (H_END.test(x)) { sec = ""; } }
      if (/\d+\s*%|applicants|other candidates/.test(x)) continue;          // LinkedIn's applicant statistics are not requirements
      for (const p of clauses(x)) out.push({ x: p.x, kind: p.k === "soft" || (sec === "soft" && p.k !== "must") ? "soft" : p.k === "must" ? "must" : sec === "must" ? "listed" : "" });
    }
    return out;
  }
  const FAM = [["it", /\b(it|information technology|information systems?|computer|computing|software|cyber ?security|informatics|data science|artificial intelligence)\b|تقنيه المعلومات|حاسب|برمج|سيبراني/], ["eng", /engineer|هندس/], ["biz", /business|management|administration|marketing|اداره|اعمال|تسويق/], ["fin", /account|finance|economics|محاسب|ماليه|اقتصاد/], ["law", /\blaw\b|legal|قانون|حقوق/], ["bio", /biolog|botan|life science|microbio|biochem|agricultur|food science|احياء|نبات|زراع|علوم الاغذيه/], ["health", /nursing|medicine|pharmac|clinical|تمريض|طب|صيدل/], ["chem", /chemi|كيمي/]];
  const famOf = (t) => FAM.filter(([, re]) => re.test(t)).map(([k]) => k);
  function fit(desc, { cvText = "", profile = {}, answers = {} } = {}) {
    const res = { verdict: "ok", unmet: [], unknown: [], preferred: [], have: [], missing: [], coverage: null, yearsNeeded: null, skipped: false };
    const short = String(desc || "").trim().length < 150; if (!String(desc || "").trim()) return { ...res, skipped: true };          // a short ad is still read: what it does ask for counts
    const L = lines(desc), must = L.filter((l) => l.kind === "must" || l.kind === "listed"), cv = HA.norm(cvText), total = num(answers.yearsExp), noCv = cv.length < 80;
    const said = (q) => { const m = HA.matchAnswer(q, answers.custom, q); return m && !m.ai ? yn(m.a) : ""; };
    const ask = (q, why, key) => { const s = key ? "" : said(q); if (s === "yes") return; if (s === "no") res.unmet.push({ t: q, why: `${why}، وجاوبت «لا»` }); else if (!res.unknown.some((u) => u.q === q)) res.unknown.push({ q, why, options: key ? [] : ["نعم", "لا"], ...(key ? { key } : {}) }); };
    /* years: the lowest number that is enough in a line; the highest line counts */
    let need = 0, topic = "";
    for (const { x, kind } of L) {
      if (kind === "soft" || (/\b(our|we have|founded|established|company has|history)\b/.test(x) && kind !== "must")) continue;
      const ns = [...x.matchAll(new RegExp(`(\\d{1,2})\\s*(?:\\+|plus)?\\s*(?:(?:-|–|to|الي)\\s*\\d{1,2})?\\s*\\+?\\s*${YR}[^.\\n]{0,60}?(?:experience|exp\\b|خبر)|(?:experience|خبره?)[^.\\n]{0,40}?(\\d{1,2})\\s*\\+?\\s*(?:-|–|to|الي)?\\s*\\d{0,2}\\s*${YR}`, "g"))].map((m) => +(m[1] || m[2])).filter((n) => n <= 20);
      if (/سنتين/.test(x) && /خبر/.test(x)) ns.push(2);
      if (ns.length && Math.min(...ns) > need) { need = Math.min(...ns); topic = x; }
    }
    res.yearsNeeded = need || null;
    /* years with one named tool are proved by the CV for that tool, never by the total */
    for (const { x, kind } of L) {
      if (kind !== "must" && kind !== "listed") continue;
      for (const s of SKILLS) { const m = x.match(new RegExp(`(\\d{1,2})\\s*\\+?\\s*(?:(?:-|–|to|الي)\\s*\\d{1,2})?\\s*\\+?\\s*${YR}[^.\\n]{0,25}?(?:experience|خبره)?\\s*(?:with|using|in|of|في|مع)\\s+${esc(s)}(?=$|[^a-z0-9+#])`)); if (!m || (total != null && total < +m[1])) continue;
        const have = topicYears(s, cvText); if (have == null) ask(`عندك ${+m[1]} سنوات خبرة في ${s}؟`, `الوظيفة تطلب ${+m[1]} سنوات في ${s}`); else if (have < +m[1]) res.unmet.push({ t: `${+m[1]} سنوات في ${s}`, why: `تطلب ${+m[1]} سنوات في ${s} وعندك ${have}` }); }
    }
    if (need) { if (total == null) ask("كم سنوات خبرتك الإجمالية؟", `الوظيفة تطلب ${need} سنوات خبرة`, "yearsExp"); else if (total < need) { res.unmet.push({ t: `${need} سنوات خبرة`, why: `تطلب ${need} سنوات وعندك ${total}` }); res.missing.push(`${need}+ سنوات خبرة`); } }
    /* degree level and field: fit by the field, or by projects and operating experience when the ad accepts a related field */
    const tags = SKILLS.filter((s) => must.some((l) => term(l.x, s))), got = tags.filter((s) => term(cv, s) || said(`عندك خبرة في ${s}؟`) === "yes");
    const major = N(profile.eduMajor), rk = RANK.indexOf(profile.eduLevel); let lvl = -1;
    for (const { x, kind } of must) {
      const all = [/ph\.?d|doctorate|دكتوراه/, /master|\bmsc\b|\bmba\b|ماجستير/, /bachelor|\bbsc\b|بكالوريوس|university degree/, /diploma|دبلوم/, /high school|secondary|ثانوي/].map((re, i) => (re.test(x) ? 4 - i : -1)).filter((n) => n >= 0);
      if (!all.length) continue; const low = Math.min(...all), eq = /or (an )?equivalent|equivalent experience|او ما يعادل/.test(x); if (!eq) lvl = Math.max(lvl, low);
      const f = x.match(/(?:degree|bachelor'?s?|master'?s?|diploma|بكالوريوس|ماجستير|دبلوم)[^.]{0,25}?(?:\bin\b|\bof\b|(?:^|\s)في\s|تخصص)\s*(?:an? |any )?([^.]{3,110})/); if (!f || low < 1) continue;
      if (/\bany\b|all majors|اي تخصص|جميع التخصصات/.test(x)) continue;
      const open = eq || /\b(related|relevant|similar|equivalent|appropriate|suitable)\b|ذات (ال)?علاقه|ذو علاقه|مشابه/.test(x), words = sig(f[1]).filter((w) => w.length >= 4 && !/^(degree|discipline|relevant|related|university|recognized|accredited)$/.test(w)), fams = famOf(f[1]);
      if (!major || !words.length) { if (words.length) ask("وش تخصصك الجامعي؟", "الوظيفة تطلب تخصص محدد", "eduMajor"); continue; }
      if (words.some((w) => hasWord(major, w)) || fams.some((k) => famOf(major).includes(k))) { res.have.push("تخصصك"); continue; }
      if (open && got.length >= 2) { res.have.push(`خبرة تشغيل ومشاريع: ${got.slice(0, 3).join("، ")}`); continue; }
      if (open || kind !== "must" || !fams.length) ask(`تخصصك مقبول لشرط «${f[1].slice(0, 60).trim()}»؟`, "تخصصك مو مذكور في الشرط"); else res.unmet.push({ t: f[1].slice(0, 60).trim(), why: "يشترط تخصص غير تخصصك" });
    }
    if (lvl > 0 && rk < 0) ask("وش أعلى مؤهل عندك؟", "الوظيفة تشترط مؤهل", "eduLevel"); else if (lvl > rk && lvl > 0) { const nm = ["", "دبلوم", "بكالوريوس", "ماجستير", "دكتوراه"][lvl]; res.unmet.push({ t: nm, why: `يشترط ${nm} ومؤهلك أقل` }); res.missing.push(nm); }
    /* certificates and skills: not in the CV = unknown, never «he has none» */
    for (const l of must) {
      const cs = CERTS.filter((c) => term(l.x, c)); if (!cs.length) continue;
      const at = cs.map((c) => l.x.indexOf(c)), mid = l.x.slice(Math.min(...at), Math.max(...at));          // the words between the names decide, not a «24/7» elsewhere in the line
      if (cs.length > 1 && !/\band\b|\sو/.test(mid) && (/\bor\b|\/|(^|\s)او(\s|$)/.test(mid) || /any of|one of|احد|احدي/.test(l.x))) { if (cs.some((c) => term(cv, c) || said(`عندك شهادة ${c.toUpperCase()}؟`) === "yes")) continue; ask(`عندك وحدة من شهادات ${cs.map((c) => c.toUpperCase()).join(" / ")}؟`, "الوظيفة تطلب وحدة منها"); continue; }          // «CCNA or CCNP»: one is enough
      for (const c of cs) if (!term(cv, c)) { res.missing.push(c.toUpperCase()); ask(`عندك شهادة ${c.toUpperCase()}؟`, "شهادة إلزامية وما هي في سيرتك"); }
    }
    if (!noCv) for (const s of tags) { if (got.includes(s)) { res.have.push(s); continue; } res.missing.push(s); if (must.some((l) => l.kind === "must" && term(l.x, s))) ask(`عندك خبرة في ${s}؟`, "مهارة إلزامية وما هي في سيرتك"); }
    if (tags.length >= 3 && !noCv) { res.coverage = Math.round((got.length / tags.length) * 100); if (res.coverage < 30) for (const s of tags.filter((k) => !got.includes(k)).slice(0, 3)) ask(`عندك خبرة في ${s}؟`, `سيرتك تغطي ${res.coverage}% من المهارات المطلوبة`); }
    for (const s of [...SKILLS, ...CERTS]) if (!tags.includes(s) && L.some((l) => l.kind === "soft" && term(l.x, s))) res.preferred.push({ t: s, have: term(cv, s) });
    res.missing = [...new Set(res.missing)]; res.have = [...new Set(res.have)];
    res.skipped = short && !res.unmet.length && !res.unknown.length;
    res.verdict = res.unmet.length ? "no" : res.unknown.length ? "review" : "ok";
    return res;
  }
  /* 0..1 for the ranking: the must-have skills weigh four times the preferred ones; null = the ad names too few to judge */
  const skillScore = (f) => { if (!f || f.skipped || f.coverage == null) return null; const pr = f.preferred.length ? f.preferred.filter((x) => x.have).length / f.preferred.length : null; return pr == null ? f.coverage / 100 : (0.8 * f.coverage) / 100 + 0.2 * pr; };

  HA.facts = { STD, confirmed, unconfirmed, isOk, entry, put, remember, companyQ, sameCo, salaryKind, yearsQ, years, topicOf, topicYears, inCv, usable, check, grounded, fit, skillScore, yesNoQ, yn };
})(globalThis);
