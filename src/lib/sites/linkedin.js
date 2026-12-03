// LinkedIn adapter. Runs in the user's own logged-in session in the working tab.
// The final "Submit application" click is always left to the user (LinkedIn bans automated submission).

export const site = { id: 'linkedin', name: 'LinkedIn' };

export function searchUrl(query, location = 'Saudi Arabia', page = 1) {
  const p = new URLSearchParams({ keywords: query, location, sortBy: 'DD' }); // newest, Easy Apply and external
  if (page > 1) p.set('start', String((page - 1) * 25)); // LinkedIn pages hold 25 jobs
  return `https://www.linkedin.com/jobs/search/?${p}`;
}

/** LinkedIn search accepts boolean OR: several titles in one search, like a person would type. */
export const orQuery = (titles) => titles.map((t) => `"${String(t).replace(/"/g, '')}"`).join(' OR ');

// Page function: what kind of Apply button does this job have?
export async function applyInfo() {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const find = () => [...document.querySelectorAll('.jobs-apply-button, button[aria-label*="Apply" i], a[aria-label*="Apply" i], button, a')]
    .filter((b) => b.getClientRects().length > 0)
    .find((b) => /^(easy apply|apply|تقديم سهل|تقديم|قدّم)$/i.test((b.innerText || '').trim()) || /apply/i.test(b.getAttribute('aria-label') || ''));
  let btn = null;
  for (let i = 0; i < 16 && !(btn = find()); i++) await sleep(500);
  if (!btn) return { kind: 'none' };
  const label = `${btn.innerText} ${btn.getAttribute('aria-label') || ''}`;
  const easy = /easy apply|تقديم سهل/i.test(label);
  btn.setAttribute('data-sja-apply', '1');
  return { kind: easy ? 'easy' : 'external', href: btn.tagName === 'A' ? btn.href : '' };
}

export function clickApply() {
  const btn = document.querySelector('[data-sja-apply="1"]');
  if (!btn) return { ok: false };
  btn.click();
  return { ok: true };
}

export const jobUrl = (id) => `https://www.linkedin.com/jobs/view/${id}/`;

export const isLoginWall = (url) => /linkedin\.com\/(login|authwall|checkpoint|uas\/login|signup)/.test(url);

// Page function: reads job cards from a search results page (logged-in or guest markup).
export async function readCards() {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();
  for (let i = 0; i < 20 && !document.querySelector('li[data-occludable-job-id], [data-job-id], .base-card'); i++) await sleep(500);
  // Scroll the results list so lazy cards render.
  const list = document.querySelector('.jobs-search-results-list, .scaffold-layout__list, .jobs-search__results-list');
  for (let i = 0; i < 6 && list; i++) { list.scrollBy(0, 800); await sleep(400); }

  const cards = [];
  for (const li of document.querySelectorAll('li[data-occludable-job-id], div[data-job-id]')) {
    const id = li.getAttribute('data-occludable-job-id') || li.getAttribute('data-job-id');
    const a = li.querySelector('a[href*="/jobs/view/"]');
    const title = clean(a?.getAttribute('aria-label') || a?.innerText).replace(/ with verification$/i, '');
    const company = clean(li.querySelector('.artdeco-entity-lockup__subtitle, .job-card-container__primary-description, .job-card-container__company-name')?.innerText);
    if (id && title) cards.push({ id, title, company });
  }
  if (!cards.length) {
    for (const c of document.querySelectorAll('.base-card[data-entity-urn*="jobPosting"]')) {
      const id = c.getAttribute('data-entity-urn').split(':').pop();
      cards.push({ id, title: clean(c.querySelector('.base-search-card__title')?.innerText), company: clean(c.querySelector('.base-search-card__subtitle')?.innerText) });
    }
  }
  if (!cards.length) {
    // Any layout (LinkedIn keeps changing its markup): every link to a job, by its id.
    const idOf = (href) => (href.match(/\/jobs\/view\/(?:[^/?]*-)?(\d{6,})/) || href.match(/[?&]currentJobId=(\d{6,})/) || [])[1];
    for (const a of document.querySelectorAll('a[href*="/jobs/view/"], a[href*="currentJobId="]')) {
      const id = idOf(a.getAttribute('href') || '');
      const card = a.closest('li, [data-job-id], [data-view-name*="job"], div[class*="card"]') || a.parentElement;
      const lines = clean(card?.innerText).length ? card.innerText.split('\n').map(clean).filter(Boolean) : [];
      const title = clean(a.getAttribute('aria-label') || a.innerText || lines[0]).replace(/ with verification$/i, '');
      const company = lines.find((l) => l !== title && !/ago|منذ|applicants|متقدم|promoted|easy apply|التقديم السهل/i.test(l)) || '';
      if (id && title) cards.push({ id, title, company });
    }
  }
  const seen = new Set();
  return cards.filter((c) => !seen.has(c.id) && seen.add(c.id));
}

/** When no cards were read: what the results page had instead (for the run log). */
export function resultsDebug() {
  const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();
  return { url: location.href, jobLinks: document.querySelectorAll('a[href*="/jobs/"]').length, text: clean(document.body.innerText).slice(0, 240) };
}
