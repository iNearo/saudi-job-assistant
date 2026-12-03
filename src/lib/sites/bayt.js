// Bayt.com adapter: search URLs, result parsing, job text, apply URL.
// Parsing runs in the side panel (DOMParser), on HTML fetched with the user's session.

const BASE = 'https://www.bayt.com';

const slug = (s) => (s || '')
  .toLowerCase()
  .replace(/&/g, ' and ')
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-|-$/g, '');

export const site = { id: 'bayt', name: 'Bayt', mode: 'auto', matches: (url) => /(^|\.)bayt\.com$/.test(new URL(url).hostname) };

// Bayt's own city slugs (checked against bayt.com): common spellings -> Bayt's.
const CITY_ALIASES = {
  makkah: 'mecca', 'makkah-al-mukarramah': 'mecca', 'mecca': 'mecca',
  madinah: 'medina', 'al-madinah': 'medina', 'medinah': 'medina', 'madina': 'medina',
  tabuk: 'tabouk', jazan: 'jizan', gizan: 'jizan',
  'al-khobar': 'khobar', alkhobar: 'khobar',
  hofuf: 'al-ahsa', 'al-hofuf': 'al-ahsa', 'al-hasa': 'al-ahsa', alahsa: 'al-ahsa', ahsa: 'al-ahsa',
  qassim: 'alqasim', 'al-qassim': 'alqasim', 'al-qasim': 'alqasim',
  'al-jubail': 'jubail', 'al-kharj': 'kharj', 'khamis-mushayt': 'khamis-mushait',
  'ar-riyadh': 'riyadh', 'riyadh-city': 'riyadh', 'jiddah': 'jeddah', jedda: 'jeddah',
  'ad-dammam': 'dammam', 'at-taif': 'taif', 'al-taif': 'taif',
};
const ARABIC_CITIES = { 'الرياض': 'riyadh', 'جدة': 'jeddah', 'مكة': 'mecca', 'مكة المكرمة': 'mecca', 'المدينة': 'medina', 'المدينة المنورة': 'medina', 'الدمام': 'dammam', 'الخبر': 'khobar', 'الطائف': 'taif', 'تبوك': 'tabouk', 'أبها': 'abha', 'جازان': 'jizan', 'حائل': 'hail', 'بريدة': 'buraidah', 'القصيم': 'alqasim', 'الجبيل': 'jubail', 'ينبع': 'yanbu', 'الأحساء': 'al-ahsa', 'نجران': 'najran', 'الظهران': 'dhahran' };

export function citySlug(city) {
  const c = (city || '').trim();
  if (ARABIC_CITIES[c]) return ARABIC_CITIES[c];
  const s = slug(c);
  return CITY_ALIASES[s] || s;
}

// Titles x cities x pages, most specific first. Bayt pages list ~16-30 jobs each.
export function searchUrls(searchProfile, { maxTitles = 4, maxCities = 3, pages = 2 } = {}) {
  const titles = (searchProfile.targetTitlesEn || []).slice(0, maxTitles).map(slug).filter(Boolean);
  const cities = [...new Set((searchProfile.cities || []).slice(0, maxCities).map(citySlug).filter(Boolean))];
  const urls = [];
  for (let page = 1; page <= pages; page++) {
    for (const t of titles) {
      const paths = cities.length ? cities.map((c) => `${t}-jobs-in-${c}`) : [`${t}-jobs`];
      for (const p of paths) urls.push(`${BASE}/en/saudi-arabia/jobs/${p}/${page > 1 ? `?page=${page}` : ''}`);
    }
  }
  return urls;
}

/** Results page `page` for one title (and optional city), the way a person pages through Bayt. */
export function pageUrl(title, city, page = 1) {
  const t = slug(title);
  if (!t) return '';
  const c = city ? citySlug(city) : '';
  const path = c ? `${t}-jobs-in-${c}` : `${t}-jobs`;
  return `${BASE}/en/saudi-arabia/jobs/${path}/${page > 1 ? `?page=${page}` : ''}`;
}

export function parseResults(html) {
  const unescape = (t) => (/&[#\w]+;/.test(t) ? new DOMParser().parseFromString(t, 'text/html').documentElement.textContent : t);
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const jobs = [];
  for (const li of doc.querySelectorAll('li[data-job-id]')) {
    const a = li.querySelector('h2 a[href]');
    if (!a) continue;
    const id = li.getAttribute('data-job-id');
    const company = li.querySelector('.job-company-location-wrapper')?.textContent.replace(/\s+/g, ' ').trim() || '';
    jobs.push({
      site: 'bayt',
      id,
      url: new URL(a.getAttribute('href'), BASE).href,
      // Bayt double-encodes some titles ("&amp;" in the attribute): decode what's left.
      title: unescape((a.getAttribute('title') || a.textContent).trim()),
      company,
      // External (aggregated) jobs apply on another site; we only auto-apply on Bayt itself.
      external: a.getAttribute('data-automation-is_aggregated') === '1',
    });
  }
  return jobs;
}

export function parseJobText(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const root = doc.querySelector('#job_card') || doc.querySelector('main') || doc.body;
  root.querySelectorAll('script, style, noscript').forEach((n) => n.remove());
  return (root.textContent || '').replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n\n').trim();
}

export function applyUrl(job) {
  return `${BASE}/en/job/apply/index/${job.id}/`;
}
