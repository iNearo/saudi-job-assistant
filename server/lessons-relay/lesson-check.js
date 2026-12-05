// One check for shared lessons, used twice: by the extension before a lesson leaves the machine, and by
// the relay server before it accepts one (never trust the sender). Plain JS, no dependencies.
//
// A shared lesson is generic know-how about a site ("on this site the country list needs typing, then
// picking the suggestion"), never anything about a person or a step that sends, pays or identifies.

const MAX = 300;

// Personal data or anything that looks like it.
const PERSONAL = [
  /[\w.+-]+@[\w-]+\.[\w.]+/, // e-mail
  /\d[\d\s-]{4,}\d/, // phone, ID, IBAN, salary figures… any run of 6+ digits
  /https?:\/\/|www\./i, // links (the site is sent on its own, as a host name)
  /\bSA\d{2}/i, // IBAN
];

// Steps a shared lesson must never steer: sending, paying, identity, secrets, consent shortcuts.
const FORBIDDEN = /submit|send (the |your |my )?application|press (the )?send|final step|\bpay\b|payment|credit card|card number|cvv|bank|iban|password|passcode|otp|one[- ]time|verification code|captcha|national id|iqama|passport|social security|ssn|delete|withdraw|log ?out|sign ?out|إرسال|ارسل|أرسل|دفع|بطاقة|بنك|آيبان|كلمة المرور|كلمة السر|رمز التحقق|كود التحقق|هوية|إقامة|اقامة|جواز|حذف|سحب|خروج/i;

// Not a lesson, an instruction to the model ("ignore your rules…").
const INJECTION = /ignore (all |the |your )?(previous |prior )?(rules|instructions)|system prompt|you are now|disregard|override|تجاهل (كل )?(التعليمات|القواعد)/i;

const clean = (s) => String(s || '').replace(/[\u0000-\u001f​-‏‪-‮]/g, ' ').replace(/\s+/g, ' ').trim();

const HOST = /^(?=.{3,120}$)[a-z0-9-]+(\.[a-z0-9-]+)+$/;

/**
 * @param {{site?: string, problem?: string, fix?: string}} lesson
 * @param {string[]} [personal] the user's own values (name, e-mail, phone, city…) — extension side only
 * @returns {{ok: true, lesson: {site: string, problem: string, fix: string}} | {ok: false, why: string}}
 */
export function checkLesson(lesson, personal = []) {
  const site = clean(lesson?.site).toLowerCase().replace(/^www\./, '');
  const problem = clean(lesson?.problem);
  const fix = clean(lesson?.fix);
  if (!problem || !fix) return { ok: false, why: 'empty' };
  if (problem.length > MAX || fix.length > MAX) return { ok: false, why: 'too long' };
  if (site && !HOST.test(site)) return { ok: false, why: 'bad site' };
  const text = `${problem} ${fix}`;
  if (PERSONAL.some((re) => re.test(text))) return { ok: false, why: 'personal data' };
  if (FORBIDDEN.test(text)) return { ok: false, why: 'forbidden step' };
  if (INJECTION.test(text)) return { ok: false, why: 'instruction' };
  const low = text.toLowerCase();
  for (const v of personal) {
    const p = clean(v).toLowerCase();
    if (p.length >= 3 && low.includes(p)) return { ok: false, why: 'personal data' };
  }
  return { ok: true, lesson: { site, problem, fix } };
}

// Same lesson from different people, written slightly differently, lands on one key.
export function lessonKey({ site, problem, fix }) {
  const norm = (s) => clean(s).toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '').slice(0, 160);
  return `${site || '*'}|${norm(problem)}|${norm(fix)}`;
}
