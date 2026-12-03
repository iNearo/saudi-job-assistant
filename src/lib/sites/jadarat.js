// Jadarat (jadarat.sa) adapter. The site is a client-rendered app, so everything runs
// in the working tab. Login is through Nafath (the user's phone), so this site is
// "assist" mode: the extension finds, reads and analyzes; the user presses Apply.
//
// Page functions below are passed to chrome.scripting.executeScript and must be self-contained.

export const site = { id: 'jadarat', name: 'جدارات', mode: 'assist' };
export const LISTING_URL = 'https://jadarat.sa/GlobalJobadvertisements';

// Types a query into the listing search and returns the visible job cards.
export async function searchListing(query) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // The page has many hidden filter inputs; the real search box is the visible one inside a form.
  // (Signed in, the layout can differ: fall back to any visible search box / "ابحث" field.)
  const shown = (i) => i.getClientRects().length > 0 && !i.disabled;
  const findInput = () => [...document.querySelectorAll('input[type="search"]')].find((i) => i.closest('form') && shown(i))
    || [...document.querySelectorAll('input[type="search"], input[type="text"], input:not([type])')].find((i) => shown(i) && /ابحث|بحث|search/i.test(`${i.placeholder} ${i.getAttribute('aria-label') || ''}`));
  const firstTitle = () => document.querySelector('.job-card')?.innerText.split('\n')[0] || '';
  // Jadarat can take 15-20 s to render: wait up to 30 s for the box, then up to 10 s more for the first cards.
  for (let i = 0; i < 60 && !findInput(); i++) await sleep(500);
  for (let i = 0; i < 20 && findInput() && !document.querySelector('.job-card'); i++) await sleep(500);
  const input = findInput();
  if (!input) {
    const inputs = [...document.querySelectorAll('input')].filter(shown).map((i) => `${i.type}:${i.placeholder || ''}`).slice(0, 6);
    return { ok: false, error: `ما لقينا خانة البحث في جدارات (${location.pathname}، ${document.querySelectorAll('.job-card').length} بطاقة، الحقول: ${inputs.join(' | ') || 'ولا حقل'}) — في الصفحة: ${document.body.innerText.replace(/\s+/g, ' ').slice(0, 160)}` };
  }
  const before = firstTitle();
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, query);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
  const form = input.closest('form');
  const go = form?.querySelector('button[type="submit"], button');
  if (go) go.click();
  else input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
  // Results reload: list empties, then refills.
  for (let w = 0; w < 6000 && firstTitle() === before; w += 300) await sleep(300);
  for (let w = 0; w < 10000 && !firstTitle(); w += 300) await sleep(300);
  await sleep(500);
  const cards = [...document.querySelectorAll('.job-card')].map((c, index) => {
    const lines = c.innerText.split('\n').map((s) => s.trim()).filter(Boolean);
    return { index, title: lines[0] || '', company: lines[1] || '', city: lines.find((l) => /^(الرياض|جدة|مكة|المدينة|الدمام|الخبر|الطائف|تبوك|أبها|حائل|بريدة|القصيم|جازان|نجران|الجبيل|ينبع|الأحساء)/.test(l)) || '' };
  });
  return { ok: true, cards };
}

// After a search: move to result page `page` (1 = stay) with the "go to next page" button,
// waiting each time for the list to empty and refill. Returns the cards on that page.
export async function goToPage(page) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // Track the highlighted page number (titles repeat across pages, e.g. many "محاسب").
  const activePage = () => document.querySelector('.jobs-pagination .pagination-button.is--active')?.innerText.trim() || '';
  const hasCards = () => document.querySelectorAll('.job-card').length > 0;
  for (let p = 1; p < page; p++) {
    const next = [...document.querySelectorAll('.jobs-pagination button, .jobs-pagination a')]
      .find((b) => /next page/i.test(b.getAttribute('aria-label') || '') && !b.disabled && b.getClientRects().length > 0);
    if (!next) return { ok: false, end: true, cards: [] }; // no more pages
    const want = String(Number(activePage() || p) + 1);
    next.click();
    for (let w = 0; w < 8000 && activePage() !== want; w += 300) await sleep(300);
    for (let w = 0; w < 10000 && !hasCards(); w += 300) await sleep(300);
    if (activePage() !== want || !hasCards()) return { ok: false, end: true, cards: [] };
    await sleep(500); // let the new cards finish rendering
  }
  const cards = [...document.querySelectorAll('.job-card')].map((c, index) => {
    const lines = c.innerText.split('\n').map((s) => s.trim()).filter(Boolean);
    return { index, title: lines[0] || '', company: lines[1] || '', city: lines.find((l) => /^(الرياض|جدة|مكة|المدينة|الدمام|الخبر|الطائف|تبوك|أبها|حائل|بريدة|القصيم|جازان|نجران|الجبيل|ينبع|الأحساء)/.test(l)) || '' };
  });
  return { ok: true, cards };
}

// Opens the details of card #index (on the listing page).
export function openCard(index) {
  const card = document.querySelectorAll('.job-card')[index];
  if (!card) return { ok: false };
  const btn = [...card.querySelectorAll('button, a')].find((b) => b.innerText.trim() === 'التفاصيل');
  if (!btn) return { ok: false };
  btn.click();
  return { ok: true };
}

// Reads the job details page.
export async function readDetails() {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // Only a real details page counts — otherwise we'd analyze the results list as if it were an ad.
  // The URL and breadcrumb ("تفاصيل الوظيفة") change before the content: wait for the ad's own
  // sections (some ads have no description, only duties / qualifications / the ad number).
  const onDetails = () => /JobDetails/i.test(location.pathname)
    && /الوصف الوظيفي|الواجبات والمهام|المؤهلات|الخبرة العملية|الرقم التعريفي للإعلان|ينتهي التقديم بعد/.test(document.body.innerText);
  for (let i = 0; i < 30 && !onDetails(); i++) await sleep(500);
  if (!onDetails()) return { ok: false, url: location.href, seen: document.body.innerText.replace(/\s+/g, ' ').slice(0, 300) }; // what was there instead (debug log)
  // The page also lists the employer's other jobs as cards: leave them out, or the ad reads like a list.
  let raw = document.body.innerText;
  for (const card of document.querySelectorAll('.job-card')) raw = raw.replace(card.innerText, '');
  const text = raw.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n');
  const start = text.indexOf('تفاصيل الوظيفة');
  return { ok: true, url: location.href, title: document.title, text: (start > 0 ? text.slice(start) : text).slice(0, 20000) };
}

// On the job details page: press the Apply button itself (never "copy ad number", share, etc.).
export async function clickApply() {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const visible = (el) => el.getClientRects().length > 0 && !el.disabled;
  const APPLY = /^(تقديم|التقديم|قدم الآن|قدّم الآن|تقدم الآن|التقديم على الوظيفة|تقديم على الوظيفة|تقديم طلب)$/;
  const NOT = /نسخ|مشاركة|طباعة|المفضلة|copy|share|print/i;
  for (let i = 0; i < 20; i++) {
    // The posting's own buttons only (not "similar jobs" cards, header or footer).
    const els = [...document.querySelectorAll('button, a, [role="button"]')].filter(visible).filter((e) => !e.closest('.job-card, header, footer, nav'));
    const texts = els.map((e) => (e.innerText || '').trim().replace(/\s+/g, ' '));
    if (texts.some((t) => t === 'سجل الدخول للتقديم')) return { ok: false, login: true };
    if (texts.some((t) => /تم التقديم|مقدم مسبقا|سبق التقديم|تم تقديم/.test(t))) return { ok: false, already: true };
    const idx = texts.findIndex((t) => APPLY.test(t) && !NOT.test(t));
    if (idx >= 0) { els[idx].click(); return { ok: true, text: texts[idx] }; }
    await sleep(500);
  }
  return { ok: false };
}

// Stable id across sessions (the URL parameter is encrypted per visit).
export const jobKey = (card) => `${card.title}|${card.company}|${card.city}`.toLowerCase();
