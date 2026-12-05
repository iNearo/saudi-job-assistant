// Official company career sites, found by web search. Trust is MANDATORY:
// Claude must justify it, and this code independently rejects anything that isn't
// on the company's own domain or on a recognised applicant-tracking system for it.

export const site = { id: 'company', name: 'مواقع الشركات' };

// Recognised applicant-tracking systems companies host their official career pages on.
const ATS_HOSTS = [
  'myworkdayjobs.com', 'taleo.net', 'successfactors.com', 'successfactors.eu', 'sapsf.com', 'sapsf.eu',
  'oraclecloud.com', 'smartrecruiters.com', 'greenhouse.io', 'lever.co', 'workable.com', 'bamboohr.com',
  'icims.com', 'recruitee.com', 'zohorecruit.com', 'jobvite.com', 'ashbyhq.com', 'teamtailor.com',
  'personio.de', 'personio.com', 'breezy.hr', 'csod.com', 'ultipro.com', 'brassring.com',
];

// Never trusted as an "official company site": aggregators, social media, forms, shorteners, agencies.
const BLOCKED = [
  'indeed.', 'linkedin.com', 'glassdoor.', 'naukrigulf.', 'gulftalent.', 'tanqeeb.', 'wuzzuf.', 'akhtaboot.',
  'bayt.com', 'jadarat.sa', 'monster.', 'careerjet.', 'jooble.', 'talent.com', 'jobzaty.', 'drjobpro.', 'expatriates.',
  'facebook.', 'instagram.', 'x.com', 'twitter.', 't.me', 'telegram.', 'wa.me', 'whatsapp.', 'tiktok.', 'snapchat.',
  'docs.google.', 'forms.gle', 'bit.ly', 'tinyurl.', 'linktr.ee', 'blogspot.', 'wordpress.com', 'wixsite.', 'sites.google.',
];

const normalize = (s) => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

export const isAtsHost = (host) => ATS_HOSTS.some((a) => host === a || host.endsWith(`.${a}`));

// Returns null when trusted, otherwise the reason it was rejected.
export function trustProblem(item) {
  let u;
  try { u = new URL(item.applyUrl); } catch { return 'رابط غير صالح'; }
  if (u.protocol !== 'https:') return 'الرابط مو https';
  const host = u.hostname.toLowerCase();
  // Whole labels only: "x.com" blocks x.com / *.x.com, not concentrix.com; "indeed." blocks indeed.com, sa.indeed.com…
  if (BLOCKED.some((b) => (b.endsWith('.') ? `.${host}`.includes(`.${b}`) : host === b || host.endsWith(`.${b}`)))) return 'موقع وسيط أو غير رسمي';
  if (!item.trust?.officialDomain || !(item.trust?.evidence || '').trim()) return 'ما ثبت إنه الموقع الرسمي';

  const STOP = ['company', 'group', 'saudi', 'arabia', 'arabian', 'the', 'and', 'ltd', 'llc', 'com', 'www', 'careers', 'jobs', 'holding'];
  const nameTokens = (item.company || '').split(/[\s.\-_/()]+/).map(normalize).filter((t) => t.length >= 3 && !STOP.includes(t));
  const onAts = ATS_HOSTS.some((a) => host === a || host.endsWith(`.${a}`));

  if (onAts) {
    // ATS pages must name the company in the subdomain, path or tenant parameter.
    const where = normalize(host + u.pathname + u.search);
    const domainLabel = normalize((item.companyDomain || '').split('.')[0]);
    if ([...nameTokens, domainLabel].some((t) => t && t.length >= 3 && where.includes(t))) return null;
    // A short tenant name (cnx = Concentrix) is accepted only when the company's own official site
    // was seen linking to this exact ATS host (checked live by the caller).
    return item.trust?.linkedFromOfficial === host ? null : 'النطاق ما يطابق الشركة';
  }

  // Otherwise the link must be on the company's own domain...
  const domain = (item.companyDomain || '').toLowerCase().replace(/^www\./, '');
  if (!domain || !(host === domain || host.endsWith(`.${domain}`))) return 'النطاق ما يطابق الشركة';
  // ...and that domain must look like the company's, not a lookalike ("aramco-jobs-apply.net").
  const label = domain.split('.')[0];
  if (/job|apply|career|hiring|recruit|vacanc|employ|wazaif|tawzeef/.test(label)) return 'نطاق مشبوه (يشبه الشركة)';
  if (/-/.test(label) && !nameTokens.some((t) => normalize(label) === t)) return 'نطاق مشبوه (يشبه الشركة)';
  const labelN = normalize(label);
  if (nameTokens.length && !nameTokens.some((t) => labelN.includes(t) || t.includes(labelN))) {
    // Acronym domains (stc, sabic) are common; accept when the label is the initials of the name.
    const initials = (item.company || '').split(/\s+/).map((w) => w[0] || '').join('').toLowerCase();
    if (!initials.includes(labelN)) return 'النطاق ما يطابق اسم الشركة';
  }
  return null;
}
