// Web search for every engine. Claude searches on its own; for the others (Gemini free tier, the
// built-in model, any API the user brings) the side panel searches Bing in a tab in front of the user (live), in
// their own browser — like a person would — and the model reads the results. (Bing: its result
// links carry the real address, while Google's are opaque redirects.)
// If the search page shows a CAPTCHA, searching stops (we never try to get past it) and the caller falls back.

export const JOB_BOARDS = ['indeed.com', 'linkedin.com', 'glassdoor.com', 'bayt.com', 'naukrigulf.com', 'gulftalent.com', 'tanqeeb.com', 'facebook.com', 'x.com', 'twitter.com', 'wdeftksa.com', 'bawabatjobs.com', 'jadarat.sa', 'youtube.com', 'tiktok.com', 'instagram.com'];

export const searchUrl = (q) => `https://www.bing.com/search?q=${encodeURIComponent(q)}&setlang=ar&cc=SA`;

/** Queries to check an employer (is it real, what is its official site). */
export function verifyQueries(company, applyUrl) {
  let host = '';
  try { host = applyUrl ? new URL(applyUrl).hostname.replace(/^www./, '') : ''; } catch { /* no link */ }
  // Two searches at most: the company itself, and the apply link's site if there is one.
  return [`"${company}" السعودية الموقع الرسمي`, ...(host ? [host] : [])];
}

/** Queries to find open postings on official company career sites for the candidate's titles. */
export function companyJobQueries(searchProfile) {
  // Three searches: the first English and Arabic titles on the web, quoted; job boards are filtered out after.
  const en = (searchProfile.targetTitlesEn || []).slice(0, 2).map((t) => `"${t}" job Saudi Arabia careers apply`);
  const ar = (searchProfile.targetTitlesAr || []).slice(0, 1).map((t) => `وظيفة "${t}" السعودية التقديم`);
  return [...en, ...ar];
}

/**
 * Page function (runs on a Bing results page): { results: [{ title, url, snippet }] } or { captcha: true }.
 * Self-contained: injected with chrome.scripting.
 */
export function readSearchResults() {
  const challenge = /خطوة واحدة أخيرة|الرجاء حل التحدي|one last step|solve the challenge|verify you are (a )?human/i;
  if (document.querySelector('#b_captcha, iframe[src*="captcha"], iframe[src*="challenges.cloudflare"]')
    || (!document.querySelector('#b_results li.b_algo') && challenge.test(document.body?.innerText || ''))) return { captcha: true };
  // Bing result links go through bing.com/ck/a?...&u=a1<base64url of the real address>.
  const real = (href) => {
    try {
      const u = new URL(href, location.href);
      const p = u.searchParams.get('u');
      if (u.hostname.endsWith('bing.com') && p?.startsWith('a1')) {
        const b = p.slice(2).replace(/-/g, '+').replace(/_/g, '/');
        return new TextDecoder().decode(Uint8Array.from(atob(b + '='.repeat((4 - (b.length % 4)) % 4)), (c) => c.charCodeAt(0)));
      }
      return u.href;
    } catch { return ''; }
  };
  const out = [];
  for (const li of document.querySelectorAll('#b_results > li.b_algo')) {
    const a = li.querySelector('h2 a');
    const url = a ? real(a.getAttribute('href')) : '';
    if (!/^https?:\/\//.test(url)) continue;
    try { if (new URL(url).hostname.endsWith('bing.com')) continue; } catch { continue; }
    const title = a.innerText.trim();
    const snippet = (li.querySelector('.b_caption p, .b_lineclamp2, .b_lineclamp3, .b_algoSlug')?.innerText || li.innerText.replace(title, ''))
      .replace(/\s+/g, ' ').trim().slice(0, 300);
    if (out.some((r) => r.url === url)) continue;
    out.push({ title, url, snippet });
    if (out.length >= 10) break;
  }
  return { results: out };
}

/** Results of several searches as numbered notes a model can read. */
export function formatNotes(searches, exclude = []) {
  let n = 0;
  return searches
    .map(({ query, results }) => {
      const kept = results.filter((r) => {
        try { const h = new URL(r.url).hostname.replace(/^www\./, ''); return !exclude.some((d) => h === d || h.endsWith(`.${d}`)); } catch { return false; }
      });
      return kept.length ? `Search: ${query}\n${kept.map((r) => `[${++n}] ${r.title}\n${r.url}\n${r.snippet}`).join('\n\n')}` : '';
    })
    .filter(Boolean)
    .join('\n\n---\n\n');
}
