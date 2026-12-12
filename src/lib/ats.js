/* ATS check — bilingual (Arabic + English), 100% local.
   Category structure adapted from "ATS Resume Checker" (MIT, hugounoclaw); rewritten for Arabic CVs
   (the original penalises any non-ASCII character and only tokenises Latin words). */
(function (g) {
  const HA = g.HA, { norm, normDigits, stem, tokenPairs, tokens } = HA;

  const EN_ACTION = "led managed developed designed implemented created built launched increased reduced improved optimized delivered achieved drove spearheaded coordinated executed established supervised trained negotiated analyzed streamlined automated generated saved mentored planned oversaw resolved migrated".split(" ");
  const AR_ACTION = "قاد ادار طور صمم نفذ انشا اطلق حقق رفع خفض حسن وفر نسق اشرف درب فاوض حلل بنى بني اعد خطط راجع طبق عزز ساهم انجز قيادة تطوير تصميم تنفيذ تحسين تدريب".split(" ").map(norm);
  const ACTION = new Set([...EN_ACTION, ...AR_ACTION]);
  /* first-person past (قدت، طوّرت، أدرت) is how Arabic CVs are usually written: strip the ت */
  const FIRST_PERSON = new Map([["قدت", "قاد"], ["ادرت", "ادار"], ["بنيت", "بنى"], ["اعددت", "اعد"]].map(([a, b]) => [norm(a), norm(b)]));
  const isAction = (w) => { const s = stem(w); return ACTION.has(w) || ACTION.has(s) || ACTION.has(FIRST_PERSON.get(s)) || (s.length >= 4 && s.endsWith("ت") && ACTION.has(s.slice(0, -1))); };
  const STOP = new Set(("a an the and or of to in for with on at by from as is are be we our you your they their this that will can role job work team years year experience strong ability skills using etc must have has had who which should including required preferred plus other such into across over under within more most than also able good well " +
    "في من على الى إلى عن مع او أو ان أن هذا هذه ذلك التي الذي الذين كل بعد قبل عند لدى لدي ضمن حتى ثم كما قد لا لم لن يكون تكون كان وظيفة وظيفه مطلوب المطلوب خبره خبرة سنوات سنه سنة لديه لديها يجب القدره القدرة مهارات مهاره عمل العمل فريق الشركة شركة نبحث تبحث للعمل").split(/\s+/).map(norm));
  const SECTIONS = {
    experience: /(work experience|professional experience|employment|experience|الخبرات|الخبره|الخبرة|الخبرات العملية|الخبره العمليه|الخبرات المهنية|التدريب)/i,
    education: /(education|qualifications|المؤهلات|المؤهل|التعليم|الشهادات الدراسية|المؤهل العلمي)/i,
    skills: /(skills|technical skills|core competencies|المهارات|مهارات)/i,
    summary: /(summary|profile|objective|نبذة|ملخص|الملخص|الهدف الوظيفي|نبذه)/i,
  };

  function analyze(resume, opts = {}) {
    const text = String(resume || "").trim(), nt = norm(text);
    const wc = text.split(/\s+/).filter(Boolean).length;
    const cats = [], tk = tokens(text), tkSet = new Set(tk);
    const N = HA.normDigits(text);

    const hasEmail = /[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}/i.test(text);
    const hasPhone = /(\+?\s?9{2}6[\s\-]?5|\b05)[\d\s\-]{7,}|\+?\d[\d\s().\-]{8,}\d/.test(N);
    const hasLinkedIn = /linkedin\.com/i.test(text);
    cats.push({ key: "بيانات التواصل", score: (hasEmail ? 8 : 0) + (hasPhone ? 5 : 0) + (hasLinkedIn ? 2 : 0), max: 15, tips: [
      !hasEmail && { p: "hi", t: "ما لقينا إيميل. حطه نص عادي أعلى السيرة (مو داخل ترويسة أو صورة)." },
      !hasPhone && { p: "hi", t: "ما لقينا رقم جوال. أضفه بصيغة واضحة مثل 05xxxxxxxx أو +9665xxxxxxxx." },
      !hasLinkedIn && { p: "lo", t: "رابط LinkedIn يرفع الثقة (اختياري)." }].filter(Boolean) });

    const sec = Object.fromEntries(Object.entries(SECTIONS).map(([k, re]) => [k, re.test(text)]));
    cats.push({ key: "عناوين الأقسام القياسية", score: (sec.experience ? 8 : 0) + (sec.education ? 5 : 0) + (sec.skills ? 5 : 0) + (sec.summary ? 2 : 0), max: 20, tips: [
      !sec.experience && { p: "hi", t: "أضف عنوان واضح «الخبرات العملية» أو «Work Experience». أنظمة التوظيف تعتمد على أسماء الأقسام المعروفة. (للخريج الجديد: «التدريب والمشاريع».)" },
      !sec.education && { p: "me", t: "أضف قسم «التعليم» أو «Education»." },
      !sec.skills && { p: "me", t: "أضف قسم «المهارات» ليستخرج النظام مهاراتك بدقة." },
      !sec.summary && { p: "lo", t: "نبذة قصيرة (سطرين إلى ثلاثة) أعلى السيرة تساعد." }].filter(Boolean) });

    const tabCols = (text.match(/\t/g) || []).length + (text.match(/ {3,}\S+ {3,}\S/g) || []).length;
    const odd = (text.match(/[^\p{L}\p{M}\p{N}\p{P}\s+$%@#&/=<>|~^`]/gu) || []).length;
    let c3 = 15; if (tabCols > 6) c3 -= 7; else if (tabCols > 2) c3 -= 3; if (odd > 25) c3 -= 6; else if (odd > 10) c3 -= 3;
    cats.push({ key: "تنسيق يقرأه النظام", score: Math.max(0, c3), max: 15, tips: [
      tabCols > 2 && { p: "hi", t: "السيرة تبدو بأعمدة أو جداول. أنظمة التوظيف تخلط الأعمدة، الأفضل عمود واحد." },
      odd > 10 && { p: "me", t: "فيها رموز وأيقونات كثيرة. استبدلها بنقطة • أو شرطة عادية." }].filter(Boolean) });

    const av = [...tkSet].filter(isAction).length;
    cats.push({ key: "أفعال الإنجاز", score: Math.min(15, Math.round((av / 8) * 15)), max: 15, tips: [
      av < 8 && { p: "me", t: `ابدأ نقاط الخبرة بأفعال قوية (قدت، طوّرت، خفّضت، Led, Built…). لقينا ${av} والمطلوب 8 أو أكثر.` }].filter(Boolean) });

    const nums = (N.match(/(\$\s?\d|\d+\s?%|\d+\s?(?:ريال|ر\.?\s?س|(?:sar|k|m)\b)|\b\d{2,}\b)/gi) || []).length;
    cats.push({ key: "إنجازات بأرقام", score: Math.min(15, Math.round((nums / 8) * 15)), max: 15, tips: [
      nums < 6 && { p: "hi", t: `أضف أرقام لإنجازاتك (نسب، مبالغ، عدد، وقت وُفّر). لقينا ${nums} فقط. للخريج: أرقام مشروع التخرج أو التدريب.` }].filter(Boolean) });

    let c6 = 10, lenTip = null;
    if (wc < 200) { c6 = 3; lenTip = { p: "me", t: `السيرة قصيرة (${wc} كلمة). المعتاد 400 إلى 800.` }; }
    else if (wc < 400) { c6 = 7; lenTip = { p: "lo", t: `قصيرة شوي (${wc} كلمة). أضف نقاط إنجاز مقاسة.` }; }
    else if (wc > 1100) { c6 = 6; lenTip = { p: "lo", t: `طويلة (${wc} كلمة). اختصرها لصفحة أو صفحتين.` }; }
    cats.push({ key: "الطول", score: c6, max: 10, tips: [lenTip].filter(Boolean) });

    const dates = (N.match(/((19|20)\d{2})|\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{4}|\d{1,2}\/\d{4}/gi) || []).length;
    cats.push({ key: "التواريخ", score: dates >= 2 ? 10 : dates === 1 ? 5 : 0, max: 10, tips: [
      dates < 2 && { p: "me", t: "أضف تواريخ واضحة (مثل: 2021 – 2024). النظام يبني خط زمني منها." }].filter(Boolean) });

    const total = cats.reduce((a, c) => a + c.score, 0);

    let kw = null;
    const seen = new Set(), cand = [];
    const add = (orig) => { const k = norm(orig).includes(" ") ? norm(orig) : stem(orig); if (k && !seen.has(k)) { seen.add(k); cand.push({ orig, k }); } };
    (opts.keywords || []).map((k) => String(k).trim()).filter(Boolean).forEach(add);
    if (opts.jd && String(opts.jd).trim().length > 40) {
      const pairs = tokenPairs(opts.jd).filter((x) => x.key.length > 2 && !STOP.has(x.key) && !STOP.has(norm(x.orig)));
      const freq = {}, first = {};
      pairs.forEach((x) => { freq[x.key] = (freq[x.key] || 0) + 1; first[x.key] ||= x.orig; });
      Object.keys(freq).filter((k) => freq[k] >= 2 || k.length >= 5).sort((a, b) => freq[b] - freq[a]).slice(0, 30).forEach((k) => add(first[k]));
    }
    const list = cand.slice(0, 40);
    if (list.length) {
      const hit = [], miss = [];
      for (const { orig, k } of list) {
        const ok = k.includes(" ") ? nt.includes(k) : tkSet.has(k) || tk.some((w) => k.length >= 4 && (w.startsWith(k) || (k.startsWith(w) && w.length >= 4)));
        (ok ? hit : miss).push(orig);
      }
      kw = { pct: Math.round((hit.length / list.length) * 100), hit, miss };
    }
    return { total, cats, kw, wc };
  }

  /* guess name / email / phone / city from raw CV text to pre-fill the first step */
  function guessContact(text) {
    const t = String(text || "");
    const email = (t.match(HA.EMAIL_RE) || [])[0] || "";
    const ph = (HA.normDigits(t).match(/(?:\+?966|00966|0)?\s?5[\d\s\-]{8,12}/) || [])[0] || "";
    let name = "";
    for (const line of t.split(/\n/).slice(0, 8)) {
      const l = line.trim();
      if (!l || /@|\d{4,}|linkedin|http|curriculum|resume|cv\b|السيرة|سيرة/i.test(l) || l.length > 40) continue;
      const words = l.split(/\s+/);
      if (words.length >= 2 && words.length <= 4) { name = l; break; }
    }
    const parts = name.split(/\s+/);
    return { email, phone: ph.replace(/[\s\-]/g, ""), first: parts[0] || "", last: parts.length > 1 ? parts[parts.length - 1] : "" };
  }

  HA.ats = { analyze, guessContact };
})(globalThis);
