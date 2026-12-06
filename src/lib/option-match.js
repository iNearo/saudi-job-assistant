// One answer, many sites: the user said "ذكر" once, the next form offers "Male", another "M", another
// "Male / ذكر". This finds the option that means the saved answer, across Arabic and English and the
// small spelling differences between sites — without a model call.
//
// Idea from FormPilot (MIT, github.com/rockbenben/form-pilot): one remembered answer fills the same
// question on any site, even when each site words its options differently.

// Arabic spelling variants that mean the same letter (أ/إ/آ → ا, ة → ه, ى → ي), and no diacritics.
const arabicFold = (s) => s
  .replace(/[ً-ٰٟـ]/g, '')
  .replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي');

export const normOption = (s) => arabicFold(String(s ?? '').toLowerCase())
  .replace(/['’`]/g, '')
  .replace(/[^\p{L}\p{N}+]+/gu, ' ')
  .trim();

// Words that mean the same answer. All entries are written already folded (normOption form).
const GROUPS = [
  ['yes', 'نعم', 'y', 'true', 'ايوه', 'اي نعم'],
  ['no', 'لا', 'n', 'false'],
  ['male', 'ذكر', 'm', 'man', 'رجل'],
  ['female', 'انثي', 'f', 'woman', 'امراه'],
  ['saudi arabia', 'المملكه العربيه السعوديه', 'السعوديه', 'ksa', 'kingdom of saudi arabia', 'المملكه'],
  ['saudi', 'سعودي', 'saudi arabian', 'سعودي الجنسيه', 'سعوديه'],
  ['single', 'اعزب', 'عزباء', 'unmarried', 'never married'],
  ['married', 'متزوج', 'متزوجه'],
  ['divorced', 'مطلق', 'مطلقه'],
  ['widowed', 'ارمل', 'ارمله'],
  ['high school', 'ثانوي', 'ثانويه', 'الثانويه العامه', 'secondary school', 'secondary'],
  ['diploma', 'دبلوم'],
  ['bachelor', 'bachelors', 'bachelor degree', 'bachelors degree', 'بكالوريوس', 'bsc', 'b sc', 'ba', 'undergraduate', 'university degree'],
  ['master', 'masters', 'master degree', 'masters degree', 'ماجستير', 'msc', 'm sc', 'ma'],
  ['phd', 'ph d', 'doctorate', 'doctoral', 'دكتوراه'],
  ['full time', 'fulltime', 'دوام كامل'],
  ['part time', 'parttime', 'دوام جزئي'],
  ['remote', 'عن بعد', 'remotely', 'work from home'],
  ['on site', 'onsite', 'في الموقع', 'من المكتب', 'حضوري'],
  ['hybrid', 'هجين', 'مرن'],
  ['immediately', 'immediate', 'available immediately', 'فورا', 'فوري', 'مباشره'],
  ['riyadh', 'الرياض'],
  ['jeddah', 'jiddah', 'جده'],
  ['dammam', 'الدمام'],
  ['khobar', 'al khobar', 'الخبر'],
  ['dhahran', 'الظهران'],
  ['makkah', 'mecca', 'مكه', 'مكه المكرمه'],
  ['madinah', 'medina', 'المدينه', 'المدينه المنوره'],
  ['arabic', 'العربيه', 'عربي', 'اللغه العربيه'],
  ['english', 'الانجليزيه', 'انجليزي', 'اللغه الانجليزيه', 'الانكليزيه'],
  ['native', 'اللغه الام', 'لغه ام', 'mother tongue'],
  ['fluent', 'طلاقه', 'بطلاقه', 'متقدم', 'advanced', 'proficient'],
  ['intermediate', 'متوسط'],
  ['beginner', 'مبتدئ', 'basic', 'اساسي'],
  ['linkedin', 'لينكد ان', 'لينكدان'],
  ['prefer not to say', 'prefer not to answer', 'i dont wish to answer', 'i do not wish to answer', 'decline to answer',
    'decline to self identify', 'i dont want to answer', 'افضل عدم الاجابه', 'افضل عدم الافصاح'],
];
const GROUP_OF = new Map();
for (const g of GROUPS) for (const w of g) if (!GROUP_OF.has(w)) GROUP_OF.set(w, g);

// "Select…", "-- اختر --": a list's empty first choice is never an answer.
const PLACEHOLDER = /^(select|choose|please select|pick|اختر|اختار|الرجاء الاختيار|يرجي الاختيار|none selected)( one| an option| من القائمه)?$/;

const words = (s) => new Set(s.split(' ').filter(Boolean));
const hasWords = (hay, needle) => ` ${hay} `.includes(` ${needle} `);

/** Same-meaning spellings of an answer (folded), the answer itself first. */
export function optionAlternatives(answer) {
  const a = normOption(answer);
  if (!a) return [];
  const g = GROUP_OF.get(a);
  return g ? [a, ...g.filter((w) => w !== a)] : [a];
}

/** The option (as written on the page) that means `answer`, or null. */
export function matchOption(answer, options = []) {
  const a = normOption(answer);
  if (!a) return null;
  const opts = (options || []).map((o) => ({ o, n: normOption(o) })).filter((x) => x.n && !PLACEHOLDER.test(x.n));
  if (!opts.length) return null;
  const pick = (test) => opts.find(test)?.o ?? null;

  // 1. Same text.
  let hit = pick((x) => x.n === a);
  if (hit != null) return hit;
  // 2. A word for the same thing in the other language ("ذكر" -> "Male").
  const alts = optionAlternatives(a);
  hit = pick((x) => alts.includes(x.n));
  if (hit != null) return hit;
  // 3. A bilingual or longer option holding the answer as whole words ("Male / ذكر", "Bachelor's Degree").
  //    Short answers (yes / no / m) only match an option that starts with that word ("No, I am not")
  //    or is that word plus little else.
  const longEnough = (w) => w.length >= 3;
  hit = pick((x) => alts.some((w) => longEnough(w) && hasWords(x.n, w)));
  if (hit != null) return hit;
  hit = pick((x) => alts.some((w) => x.n.split(' ')[0] === w) || (x.n.split(' ').length <= 3 && alts.some((w) => hasWords(x.n, w))));
  if (hit != null) return hit;
  // 4. An option that is a whole-word part of the answer ("Saudi Arabia" for "Riyadh, Saudi Arabia").
  hit = pick((x) => x.n.length >= 4 && hasWords(a, x.n));
  if (hit != null) return hit;
  // 5. Mostly the same words, either way round.
  const aw = words(a);
  let best = null;
  let bestScore = 0;
  for (const x of opts) {
    const ow = words(x.n);
    const shared = [...aw].filter((w) => ow.has(w)).length;
    const score = shared / Math.max(aw.size, ow.size);
    if (score > bestScore) { bestScore = score; best = x.o; }
  }
  return bestScore >= 0.6 ? best : null;
}
