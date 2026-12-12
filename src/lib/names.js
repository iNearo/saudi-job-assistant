/* Names: the Arabic name fields must hold Arabic letters, and the name written in the CV should be the one in the profile.
   The Arabic and the English name are one person — when one language changes the other must follow, so this file also
   matches an Arabic name with its English spelling (common-names dictionary + a rule-based fallback, flagged "approximate").
   Everything is local; nothing here blocks anything by itself — the app shows a warning and lets the person continue at their own responsibility. */
(function (g) {
  const HA = g.HA;
  const MARKS = /[\s'’.\-ـً-ٰٟ‌-‏]/g;
  /* Arabic-script letters only (spaces, hyphen, apostrophe, dot, tatweel and diacritics are fine) */
  const arabicOnly = (s) => { const t = String(s || "").replace(MARKS, ""); return !!t && /^[ء-يٮ-ۓٱ]+$/.test(t); };
  const latinOnly = (s) => /^[A-Za-z][A-Za-z\s'.\-]*$/.test(String(s || "").trim());

  const words = (s) => HA.norm(String(s || "")).split(/[^a-zء-يٮ-ۓٱ]+/).filter((w) => w.length >= 2);
  const squish = (s) => words(s).join("");
  /* every word of `field` appears in the CV (as a word, or glued like «عبد الله»/«عبدالله») */
  const hasField = (field, set, glued) => { const w = words(field); return !!w.length && (w.every((x) => set.has(x)) || glued.includes(w.join(""))); };

  /* ───────────── dictionary of common Saudi / Arabic names ─────────────
     [arabic, main English spelling, other spellings…]. Family names carry the «ال». */
  const FIRST = [
    ["ابراهيم", "Ibrahim", "Ebrahim", "Ibrahem"], ["اسماعيل", "Ismail", "Ismael"], ["محمد", "Mohammed", "Muhammad", "Mohammad", "Mohamed", "Muhammed"],
    ["احمد", "Ahmed", "Ahmad"], ["عبدالله", "Abdullah", "Abdallah", "Abdulla", "Abdalla", "Abd Allah"], ["عبدالرحمن", "Abdulrahman", "Abdurrahman", "Abdelrahman", "Abdul Rahman"],
    ["عبدالعزيز", "Abdulaziz", "Abdelaziz", "Abdul Aziz"], ["عبدالمجيد", "Abdulmajeed", "Abdulmajid"], ["عبدالمحسن", "Abdulmohsen", "Abdulmuhsin"],
    ["عبدالكريم", "Abdulkarim", "Abdelkarim"], ["عبداللطيف", "Abdullatif", "Abdulatif"], ["عبدالاله", "Abdulilah", "Abdulelah"], ["عبدالرزاق", "Abdulrazzaq", "Abdulrazak"],
    ["عبدالوهاب", "Abdulwahab", "Abdelwahab"], ["عبدالسلام", "Abdulsalam", "Abdelsalam"], ["عبدالهادي", "Abdulhadi"], ["عبدالمالك", "Abdulmalik"], ["عبدالجبار", "Abduljabbar"],
    ["خالد", "Khalid", "Khaled"], ["فهد", "Fahad", "Fahd", "Fahed"], ["سعود", "Saud", "Saoud"], ["سعد", "Saad"], ["سلمان", "Salman"], ["سلطان", "Sultan"],
    ["تركي", "Turki", "Turky"], ["نايف", "Naif", "Nayef", "Nayif"], ["فيصل", "Faisal", "Faysal"], ["ناصر", "Nasser", "Naser"], ["منصور", "Mansour", "Mansoor"],
    ["مشعل", "Mishal", "Meshal"], ["بندر", "Bandar"], ["ماجد", "Majed", "Majid"], ["ماهر", "Maher"], ["وليد", "Waleed", "Walid"], ["يوسف", "Yousef", "Yusuf", "Youssef", "Yousuf", "Yousif"],
    ["علي", "Ali"], ["عمر", "Omar", "Umar"], ["عثمان", "Othman", "Osman", "Uthman"], ["حسن", "Hassan", "Hasan"], ["حسين", "Hussain", "Hussein", "Husain"], ["حمد", "Hamad"],
    ["حمزه", "Hamza"], ["رائد", "Raed", "Rayed"], ["راشد", "Rashed", "Rashid"], ["رياض", "Riyadh", "Riyad"], ["زياد", "Ziyad", "Ziad"], ["سامي", "Sami"], ["صالح", "Saleh", "Salih"],
    ["طلال", "Talal"], ["عادل", "Adel", "Adil"], ["عدنان", "Adnan"], ["عصام", "Essam", "Issam"], ["علاء", "Alaa", "Alaa'"], ["عماد", "Emad", "Imad"], ["عمار", "Ammar"],
    ["غازي", "Ghazi"], ["فارس", "Fares", "Faris"], ["فواز", "Fawaz"], ["قاسم", "Qasim", "Kasim"], ["كريم", "Karim"], ["لؤي", "Louay", "Luay"], ["مازن", "Mazen", "Mazin"],
    ["مبارك", "Mubarak"], ["متعب", "Mutaib", "Mutab", "Mteb"], ["محسن", "Mohsen", "Muhsin"], ["مروان", "Marwan"], ["مصطفى", "Mustafa", "Mostafa"], ["معاذ", "Muath", "Moaz", "Muadh"],
    ["مهند", "Muhannad", "Mohanad"], ["نواف", "Nawaf"], ["هاني", "Hani"], ["هشام", "Hisham", "Hesham"], ["هيثم", "Haitham", "Haytham"], ["وائل", "Wael"], ["ياسر", "Yasser", "Yaser"],
    ["يزيد", "Yazeed", "Yazid"], ["انس", "Anas"], ["ايمن", "Ayman"], ["باسل", "Basil", "Basel"], ["بدر", "Badr"], ["بسام", "Bassam"], ["جاسم", "Jasim", "Jassim"], ["جمال", "Jamal"],
    ["حاتم", "Hatem", "Hatim"], ["حامد", "Hamed", "Hamid"], ["خليل", "Khalil"], ["ريان", "Rayan", "Rayyan"], ["زايد", "Zayed"], ["سالم", "Salem", "Salim"], ["سامر", "Samer"],
    ["سعيد", "Saeed", "Said"], ["سيف", "Saif", "Seif"], ["شادي", "Shadi"], ["صلاح", "Salah"], ["طارق", "Tariq", "Tarek"], ["عايض", "Ayed", "Ayid"], ["فراس", "Firas"],
    ["فرحان", "Farhan"], ["مالك", "Malik"], ["مشاري", "Mishari", "Meshari"], ["معتز", "Moataz", "Mutaz"], ["ممدوح", "Mamdouh", "Mamduh"], ["مهدي", "Mahdi"], ["ناجي", "Naji"],
    ["نبيل", "Nabil"], ["نزار", "Nizar"], ["ثامر", "Thamer", "Thamir"], ["ذياب", "Dhiyab", "Thiyab"], ["عبيد", "Obaid", "Ubaid"], ["عوض", "Awad"], ["غانم", "Ghanem"], ["ظافر", "Zafer", "Dhafer"],
    ["نوره", "Noura", "Nourah", "Nora"], ["سارة", "Sarah", "Sara"], ["فاطمه", "Fatimah", "Fatima"], ["عائشه", "Aisha", "Aishah"], ["مريم", "Maryam", "Mariam"], ["هند", "Hind"],
    ["ريم", "Reem", "Rim"], ["لينا", "Lina"], ["هدى", "Huda", "Hoda"], ["منى", "Mona", "Muna"], ["سلمى", "Salma"], ["امل", "Amal"], ["منيره", "Munira", "Muneera"],
    ["لطيفه", "Latifa", "Latifah"], ["هيفاء", "Haifa", "Haifaa"], ["دانه", "Dana", "Danah"], ["جود", "Joud", "Jood"], ["لمى", "Lama"], ["رهف", "Rahaf"], ["غاده", "Ghada"],
    ["شهد", "Shahad"], ["اسماء", "Asma", "Asmaa"], ["خديجه", "Khadijah", "Khadija"], ["زينب", "Zainab", "Zaynab"], ["عبير", "Abeer"], ["وفاء", "Wafa", "Wafaa"], ["اروى", "Arwa"], ["ساره", "Sarah"],
  ];
  const LAST = [
    ["العسيري", "Alasiri", "Asiri", "Alaseri", "Aseri"], ["الزهراني", "Alzahrani", "Zahrani", "Alzahrany"], ["العتيبي", "Alotaibi", "Otaibi", "Alutaibi", "Alotaibe", "Alotaiby"],
    ["القحطاني", "Alqahtani", "Qahtani", "Alkahtani", "Kahtani", "Alqahtany"], ["الغامدي", "Alghamdi", "Ghamdi"], ["الحربي", "Alharbi", "Harbi"], ["المطيري", "Almutairi", "Mutairi", "Almotairi"],
    ["الدوسري", "Aldosari", "Dosari", "Aldossari", "Aldawsari"], ["الشهري", "Alshehri", "Shehri", "Alshahri"], ["المالكي", "Almalki", "Malki"], ["الشمراني", "Alshamrani", "Shamrani"],
    ["العنزي", "Alanazi", "Anazi", "Alenezi", "Aleneizi", "Alanzi"], ["السبيعي", "Alsubaie", "Subaie", "Alsubaiee", "Alsabiee"], ["السعدي", "Alsaadi", "Saadi"], ["البلوي", "Albalawi", "Balawi"],
    ["الرويلي", "Alruwaili", "Ruwaili", "Alrowaili"], ["الهاجري", "Alhajri", "Hajri"], ["الشريف", "Alshareef", "Alsharif", "Sharif"], ["العمري", "Alamri", "Alomari", "Omari"],
    ["الجهني", "Aljuhani", "Juhani", "Aljohani"], ["الحارثي", "Alharthi", "Harthi", "Alharthy"], ["الثقفي", "Althaqafi", "Thaqafi"], ["الاحمدي", "Alahmadi", "Ahmadi"],
    ["الخالدي", "Alkhalidi", "Khalidi"], ["الفيفي", "Alfaifi", "Faifi"], ["الشهراني", "Alshahrani", "Shahrani"], ["البقمي", "Albugami", "Bogami", "Albogami"],
    ["الرشيدي", "Alrashidi", "Rashidi"], ["السهلي", "Alsahli", "Sahli"], ["الصاعدي", "Alsaedi", "Alsaidi"], ["الجابري", "Aljabri", "Jabri"], ["الحازمي", "Alhazmi", "Hazmi"],
    ["المحمدي", "Almohammadi", "Mohammadi"], ["الدرويش", "Aldarwish", "Darwish"], ["السلمي", "Alsulami", "Sulami"], ["القرني", "Alqarni", "Qarni"], ["الاسمري", "Alasmari", "Asmari"],
    ["اليامي", "Alyami", "Yami"], ["الشمري", "Alshammari", "Shammari", "Alshamri"], ["الخثعمي", "Alkhathami", "Khathami"], ["الحمدان", "Alhamdan", "Hamdan"], ["العجمي", "Alajmi", "Ajmi"],
    ["البيشي", "Albeshi", "Bishi", "Albishi"], ["التميمي", "Altamimi", "Tamimi"], ["السديري", "Alsudairi", "Sudairi"], ["الراشد", "Alrashed", "Alrashid"], ["القرشي", "Alqurashi", "Qurashi"],
    ["المنصور", "Almansour", "Mansour"], ["الفهد", "Alfahad"], ["الزايدي", "Alzaidi", "Zaidi"], ["العلي", "Alali"], ["الغنام", "Alghannam", "Ghannam"], ["البراك", "Albarrak", "Barrak"],
    ["الدهمشي", "Aldahmashi", "Dahmashi"], ["العمراني", "Alomrani", "Omrani"], ["الحسني", "Alhasani", "Hasani"], ["المهنا", "Almuhanna", "Muhanna"], ["العبدالله", "Alabdullah", "Abdullah"],
  ];

  /* Arabic letters → plain form (no diacritics / tatweel; every hamza and alef shape → ا; ى → ي) */
  const nAr0 = (s) => String(s || "").replace(/[ً-ٰٟ]/g, "").replace(/ـ/g, "").replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/[ؤ]/g, "و").replace(/[ئ]/g, "ي").replace(/[^ء-يٮ-ۓ\s]/g, " ").replace(/\s+/g, " ").trim();
  /* dictionary key for an Arabic word: also ة→ه */
  const keyAr = (s) => nAr0(s).replace(/ة/g, "ه").replace(/\s+/g, "");
  /* dictionary key for an English name: lowercase letters only; «Al-»/«El »/«Al » glued */
  const keyEn = (s) => String(s || "").toLowerCase().replace(/\b(a|e)l[\s\-’']+(?=[a-z])/g, "al").replace(/[^a-z]/g, "");

  const AR2EN = { first: new Map(), last: new Map() }, EN2AR = { first: new Map(), last: new Map() };
  const addDict = (kind, rows) => rows.forEach(([ar, en, ...alts]) => {
    AR2EN[kind].set(keyAr(ar), en);
    [en, ...alts].forEach((e, i) => {
      const k = keyEn(e); if (!EN2AR[kind].has(k) || i === 0) EN2AR[kind].set(k, ar);
      if (kind === "last" && /^al/.test(k) && k.length >= 5) { const k2 = k.slice(2); if (!EN2AR.last.has(k2)) EN2AR.last.set(k2, ar); }
    });
  });
  addDict("first", FIRST); addDict("last", LAST);
  const cap = (w) => w ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w;

  /* ───────────── rule-based transliteration (only for names that are not in the dictionary) ───────────── */
  const L_CONS = { ب: "b", ت: "t", ث: "th", ج: "j", ح: "h", خ: "kh", د: "d", ذ: "dh", ر: "r", ز: "z", س: "s", ش: "sh", ص: "s", ض: "d", ط: "t", ظ: "z", غ: "gh", ف: "f", ق: "q", ك: "k", ل: "l", م: "m", ن: "n", ه: "h" };
  function ruleLatin(word) {
    const w = nAr0(word).replace(/\s/g, ""); let out = "", cons = 0, prevCons = false;
    for (let i = 0; i < w.length; i++) {
      const c = w[i], first = i === 0, last = i === w.length - 1;
      if (c === "ا") { out += "a"; cons = 0; prevCons = false; }
      else if (c === "ع") { out += "a"; cons = 0; prevCons = false; }
      else if (c === "و") { if (first) { out += "w"; cons = 1; prevCons = true; } else { out += "o"; cons = 0; prevCons = false; } }
      else if (c === "ي") { if (first) { out += "y"; cons = 1; prevCons = true; } else { out += "i"; cons = 0; prevCons = false; } }
      else if (c === "ة") { out += "ah"; cons = 0; prevCons = false; }
      else if (c === "ء") { /* hamza: nothing */ }
      else if (L_CONS[c]) { if (prevCons && cons === 1) { out += "a"; cons = 0; } out += L_CONS[c]; cons++; prevCons = true; }
      if (last) { /* nothing to add: a final consonant stays bare */ }
    }
    return cap(out);
  }
  const A_CONS = { b: "ب", p: "ب", t: "ت", j: "ج", d: "د", r: "ر", z: "ز", s: "س", f: "ف", v: "ف", q: "ق", k: "ك", c: "ك", l: "ل", m: "م", n: "ن", g: "ج", w: "و", y: "ي", h: "ه" };
  function ruleArabic(word) {
    let w = String(word || "").toLowerCase().replace(/[^a-z]/g, "");
    if (/^(al|el)/.test(w) && w.length > 4) return "ال" + ruleArabic(w.slice(2));
    const DI = { sh: "ش", kh: "خ", th: "ث", dh: "ذ", gh: "غ", ph: "ف" }, LONG = { aa: "ا", ee: "ي", ii: "ي", oo: "و", uu: "و", ou: "و", ai: "ي", ay: "ي", ei: "ي", ey: "ي", au: "و", aw: "و" };
    let out = "", i = 0;
    while (i < w.length) {
      const two = w.slice(i, i + 2), c = w[i], atStart = i === 0, atEnd = i === w.length - 1;
      if (DI[two]) { out += DI[two]; i += 2; continue; }
      if (LONG[two]) { out += LONG[two]; i += 2; continue; }
      if (c === w[i + 1] && !/[aeiou]/.test(c)) { i++; continue; }
      if (/[aeiou]/.test(c)) {
        if (atStart) out += "ا";
        else if (atEnd && (c === "i")) out += "ي";
        else if (c === "i" && i === w.length - 2 && !/[aeiou]/.test(w[i + 1])) out += "ي";
        else if (atEnd && (c === "a")) out += "ه";
        else if (atEnd && (c === "o")) out += "و";
        i++; continue;
      }
      if (c === "h" && atStart) { out += "ح"; i++; continue; }
      if (A_CONS[c]) out += A_CONS[c];
      i++;
    }
    return out;
  }

  /* one word / one field → { text, approx } */
  function wordToLatin(ar, kind) {
    const k = keyAr(ar); if (!k) return { text: "", approx: false };
    const hit = AR2EN[kind]?.get(k) || AR2EN[kind === "first" ? "last" : "first"].get(k); if (hit) return { text: hit, approx: false };
    if (kind === "last" && !k.startsWith("ال")) { const h2 = AR2EN.last.get("ال" + k); if (h2) return { text: cap(h2.replace(/^Al(?=[a-z]{3,})/, "")), approx: false }; }
    if (/^عبد.{3,}/.test(k)) {
      const rest = k.slice(3), isAl = rest.startsWith("ال");
      const r = wordToLatin(isAl ? rest.slice(2) : rest, "first");
      return { text: (isAl ? "Abdul" : "Abd") + r.text.toLowerCase(), approx: true };
    }
    if (kind === "last" && k.startsWith("ال") && k.length > 4) return { text: "Al" + ruleLatin(k.slice(2)).toLowerCase(), approx: true };
    return { text: ruleLatin(k), approx: true };
  }
  function wordToArabic(en, kind) {
    const k = keyEn(en); if (!k) return { text: "", approx: false };
    const hit = EN2AR[kind]?.get(k) || EN2AR[kind === "first" ? "last" : "first"].get(k); if (hit) return { text: hit, approx: false };
    return { text: ruleArabic(k), approx: true };
  }
  /* a whole field («Abdullah», «Mohammed Ali»…) */
  function toLatin(ar, kind = "first") {
    const parts = nAr0(ar).split(" ").filter(Boolean); if (!parts.length) return { text: "", approx: false };
    const rs = parts.map((w) => wordToLatin(w, kind));
    return { text: rs.map((r) => r.text).join(" "), approx: rs.some((r) => r.approx) };
  }
  function toArabic(en, kind = "first") {
    const parts = String(en || "").trim().replace(/\b(a|e)l[\s\-’']+(?=[a-z])/gi, "al").split(/[\s\-]+/).filter(Boolean); if (!parts.length) return { text: "", approx: false };
    const rs = parts.map((w) => wordToArabic(w, kind));
    return { text: rs.map((r) => r.text).join(" "), approx: rs.some((r) => r.approx) };
  }

  /* ───────────── "is this the same name in the other language?" — consonant skeleton ───────────── */
  const SK_AR = { ب: "b", پ: "b", ت: "t", ط: "t", ث: "t", ج: "g", غ: "g", چ: "g", ح: "h", ه: "h", خ: "k", ك: "k", ق: "k", گ: "k", د: "d", ض: "d", ذ: "d", ر: "r", ز: "z", ظ: "z", س: "s", ش: "s", ص: "s", ف: "f", ل: "l", م: "m", ن: "n" };
  const SK_LAT = { b: "b", p: "b", t: "t", j: "g", g: "g", c: "k", k: "k", q: "k", d: "d", r: "r", z: "z", s: "s", f: "f", v: "f", l: "l", m: "m", n: "n", h: "h" };
  const collapse = (s) => s.replace(/(.)\1+/g, "$1");
  function skelArWord(word, strip) {
    let w = nAr0(word).replace(/\s/g, ""); if (strip && w.length > 3 && w.startsWith("ال")) w = w.slice(2);
    let o = ""; for (let i = 0; i < w.length; i++) { const c = w[i]; if (SK_AR[c]) o += SK_AR[c]; else if (i === 0 && c === "و") o += "w"; else if (i === 0 && c === "ي") o += "y"; }
    return o;
  }
  function skelLatWord(word, strip) {
    let w = String(word || "").toLowerCase().replace(/[^a-z]/g, ""); if (strip && w.length > 4 && /^(al|el)/.test(w)) w = w.slice(2);
    w = w.replace(/kh/g, "k").replace(/sh/g, "s").replace(/th/g, "t").replace(/dh/g, "d").replace(/gh/g, "g").replace(/ph/g, "f");
    let o = ""; for (let i = 0; i < w.length; i++) { const c = w[i]; if (SK_LAT[c]) o += SK_LAT[c]; else if (c === "x") o += "ks"; else if (i === 0 && (c === "y" || c === "w")) o += c; }
    return o;
  }
  const skelAr = (s, strip) => collapse(nAr0(s).split(" ").map((w) => skelArWord(w, strip)).join(""));
  const skelLat = (s, strip) => collapse(String(s || "").toLowerCase().replace(/\b(a|e)l[\s\-’']+(?=[a-z])/g, "al").split(/[^a-z]+/).filter(Boolean).map((w) => skelLatWord(w, strip)).join(""));
  function lev(a, b) {
    const m = a.length, n = b.length; if (!m) return n; if (!n) return m;
    let prev = Array.from({ length: n + 1 }, (_, j) => j);
    for (let i = 1; i <= m; i++) { const cur = [i]; for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = cur; }
    return prev[n];
  }
  /* two skeletons are "the same name" when they are equal, equal without the weak letters h/w/y (Abdulla/عبدالله), or — for long names only — one letter apart */
  const weak = (s) => s.replace(/[hwy]/g, "");
  const close = (a, b) => { if (!a || !b) return true; if (a === b) return true; if (weak(a) && weak(a) === weak(b)) return true; const d = lev(a, b), m = Math.max(a.length, b.length); return (m >= 6 && d <= 1) || (m >= 9 && d <= 2); };
  /* Arabic field vs English field of the same part of the name: true / false (null when one of them is empty) */
  function sameName(ar, en) {
    if (!String(ar || "").trim() || !String(en || "").trim()) return null;
    const ke = keyEn(en);
    for (const kind of ["first", "last"]) { const t = EN2AR[kind].get(ke); if (t && keyAr(t) === keyAr(ar)) return true; }
    for (const kind of ["first", "last"]) { const t = AR2EN[kind].get(keyAr(ar)); if (t && keyEn(t) === ke) return true; }
    const A = [skelAr(ar, true), skelAr(ar, false)], B = [skelLat(en, true), skelLat(en, false)];
    return A.some((a) => B.some((b) => close(a, b)));
  }

  /* the 4 profile fields: do the Arabic and the English name describe the same person? */
  function pairCheck(p) {
    const fa = String(p?.firstName || "").trim(), la = String(p?.lastName || "").trim(), fe = String(p?.firstNameEn || "").trim(), le = String(p?.lastNameEn || "").trim();
    const first = fa && fe ? sameName(fa, fe) !== false : null, last = la && le ? sameName(la, le) !== false : null;
    if (!(fa && la && fe && le)) return { status: "missing", first, last };
    return { status: first && last ? "ok" : "mismatch", first, last };
  }
  /* suggestion for the OTHER language of a name pair — only the parts that disagree (or are empty).
     from = "ar" → suggests firstNameEn/lastNameEn; from = "en" → suggests firstName/lastName. Returns null when nothing to change. */
  function pairSuggest(p, from) {
    const pc = pairCheck(p), out = {}; let approx = false;
    const parts = from === "ar" ? [["firstName", "firstNameEn", "first"], ["lastName", "lastNameEn", "last"]] : [["firstNameEn", "firstName", "first"], ["lastNameEn", "lastName", "last"]];
    for (const [src, dst, kind] of parts) {
      const s = String(p?.[src] || "").trim(); if (!s) continue;
      const cur = String(p?.[dst] || "").trim(), same = kind === "first" ? pc.first : pc.last;
      if (cur && same !== false) continue;
      const t = from === "ar" ? toLatin(s, kind) : toArabic(s, kind);
      if (t.text && t.text !== cur) { out[dst] = t.text; if (t.approx) approx = true; }
    }
    return Object.keys(out).length ? { fields: out, approx } : null;
  }

  const HEADING = /^(cv|resume|curriculum|vitae|السيره|السيرة|الذاتيه|الذاتية|profile|contact|personal|information|summary|objective)$/i;
  /* the plausible «name lines» of a CV: 2–4 words, letters only, not a heading */
  function nameLines(text) {
    const lines = String(text || "").split(/\n+/).map((l) => l.trim()).filter(Boolean).slice(0, 12), out = [];
    lines.forEach((l, idx) => {
      if (/[\d@:/\\|•·]/.test(l) || l.length > 48) return;
      const w = l.split(/\s+/).filter(Boolean);
      if (w.length < 2 || w.length > 4 || w.some((x) => HEADING.test(HA.norm(x)))) return;
      if (!w.every((x) => /^[A-Za-zء-يٮ-ۓٱ'’.\-]+$/.test(x))) return;
      out.push({ text: l, lang: /[؀-ۿ]/.test(l) ? "ar" : "en", first: w.slice(0, -1).join(" "), last: w[w.length - 1], idx });
    });
    return out;
  }
  const guessName = (text) => { const a = nameLines(text)[0]; if (!a) return null; const { idx, ...r } = a; return r; };
  /* the name as the CV writes it, in each language it appears in (a Latin line that is not the same person as the Arabic one — a job title, say — is ignored) */
  function guessNames(text) {
    const ls = nameLines(text); let ar = ls.find((x) => x.lang === "ar") || null, en = ls.find((x) => x.lang === "en") || null;
    if (ar && en && !(sameName(ar.first, en.first) !== false && sameName(ar.last, en.last) !== false)) { if (ar.idx < en.idx) en = null; else ar = null; }
    return { ar, en };
  }

  /* what the profile names should become when the CV is the truth: both languages, the missing/other one transliterated (flagged approximate) */
  function cvFix(text, p) {
    const gn = guessNames(text); let ar = gn.ar, en = gn.en, from = "cv";
    if (!ar && !en) {
      const set = new Set(words(text)), glued = squish(text), pair = (a, b) => hasField(a, set, glued) && hasField(b, set, glued);
      if (pair(p?.firstName, p?.lastName)) ar = { first: p.firstName, last: p.lastName };
      else if (pair(p?.firstNameEn, p?.lastNameEn)) en = { first: p.firstNameEn, last: p.lastNameEn };
      from = "profile";
    }
    if (!ar && !en) return null;
    let fa, la, fe, le, aprAr = false, aprEn = false;
    if (ar && en) { fa = ar.first; la = ar.last; fe = en.first; le = en.last; }
    else if (ar) { fa = ar.first; la = ar.last; const f = toLatin(fa, "first"), l = toLatin(la, "last"); fe = f.text; le = l.text; aprEn = f.approx || l.approx; }
    else { fe = en.first; le = en.last; const f = toArabic(fe, "first"), l = toArabic(le, "last"); fa = f.text; la = l.text; aprAr = f.approx || l.approx; }
    return { firstName: fa, lastName: la, firstNameEn: fe, lastNameEn: le, approx: { ar: aprAr, en: aprEn }, from, detectedLang: ar && !en ? "ar" : en && !ar ? "en" : "both" };
  }

  /* CV name vs profile names. status:
       ok       – the CV has the name (Arabic or English) and the other language is the same person's name
       partial  – the CV has one language's name but the other language in the profile is empty / a different name (non-blocking)
       mismatch – the CV has neither (blocking until fixed or acknowledged)
       unknown  – no readable CV text
     also: detected (first plausible name line), pair (Arabic↔English consistency), fix (suggested names for BOTH languages) */
  /* a name is "in the CV" only where a name can honestly be: the top of the CV, a labelled line («الاسم: …» / «Name: …») or a short line that is nothing but a name —
     NOT any sentence that happens to contain both words (an employer called «Alasiri Group», a colleague called Ibrahim …). */
  const lineHasPair = (line, a, b) => { const set = new Set(words(line)), glued = squish(line); return hasField(a, set, glued) && hasField(b, set, glued); };
  const NAME_LABEL = /(?:^|[\s|:،,\-–•·])(?:الاسم|اسمي|اسم|full\s*name|name)\s*[:：]/i;
  function nameZone(text) {
    const lines = String(text || "").split(/\n+/).map((l) => l.trim()).filter(Boolean);
    return lines.filter((l, i) => NAME_LABEL.test(l) || words(l).length <= 6 || (i < 8 && words(l).length <= 10));
  }
  const wordsOf = (s) => String(s || "").split(/\s+/).filter(Boolean);
  /* an Arabic first+last and an English first+last are the same person (dictionary + consonant skeleton) — so «Ibrahim Asiri» in the CV is fine for ابراهيم العسيري */
  const crossMatch = (arFirst, arLast, enFirst, enLast) =>
    !!(arFirst && arLast && enFirst && enLast) && [enFirst, ...wordsOf(enFirst)].some((w) => sameName(arFirst, w) === true) && sameName(arLast, enLast) === true;
  function checkCv(cvText, p) {
    const t = String(cvText || "");
    if (words(t).length < 15) return { status: "unknown", detected: null, pair: pairCheck(p), fix: null };
    const gn = guessNames(t), detected = guessName(t), zone = nameZone(t);
    const set = new Set(words(t)), glued = squish(t);
    const here = (a, b) => (zone.some((l) => lineHasPair(l, a, b))) || (!gn.ar && !gn.en && hasField(a, set, glued) && hasField(b, set, glued));   // no name line at all (odd layout) → the old whole-text test
    const arIn = here(p?.firstName, p?.lastName) || (!!gn.en && crossMatch(p?.firstName, p?.lastName, gn.en.first, gn.en.last));
    const enIn = here(p?.firstNameEn, p?.lastNameEn) || (!!gn.ar && crossMatch(gn.ar.first, gn.ar.last, p?.firstNameEn, p?.lastNameEn));
    const pc = pairCheck(p);
    let status;
    if (!arIn && !enIn) status = "mismatch";
    else if ((arIn && enIn) || pc.status === "ok") status = "ok";
    else status = "partial";
    return { status, detected, pair: pc, arIn, enIn, cvAr: gn.ar, cvEn: gn.en, fix: status === "ok" ? null : cvFix(t, p) };
  }
  const signature = (p) => HA.norm([p?.firstName, p?.lastName, p?.firstNameEn, p?.lastNameEn].join("|"));

  HA.names = { arabicOnly, latinOnly, guessName, guessNames, checkCv, signature, toLatin, toArabic, sameName, pairCheck, pairSuggest, cvFix, skelAr, skelLat };
})(globalThis);
