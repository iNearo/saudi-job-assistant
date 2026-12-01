// Reads the job posting from the current page.
// IMPORTANT: readJobPage is passed to chrome.scripting.executeScript({ func }),
// so it is serialized and run inside the page. It must be fully self-contained:
// no imports, no references to anything outside its own body.

export function readJobPage() {
  const clean = (s) => (s || '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();

  // 1. If the user highlighted text, trust that first.
  const selection = clean(window.getSelection()?.toString());
  if (selection.length > 200) {
    return { url: location.href, title: document.title, text: selection, source: 'selection' };
  }

  // 2. Known job sites: the description containers (first match wins).
  const host = location.hostname;
  const siteSelectors = [
    // LinkedIn job view / search results right pane
    [/linkedin\.com$/, ['.job-details-jobs-unified-top-card__container--two-pane',
      '.jobs-search__job-details--container', '.jobs-details', '.jobs-description']],
    // Bayt and Bayt-powered company portals
    [/bayt\.com$/, ['#job-description', '[data-automation-id="job-description"]', '.card-content']],
    // Workable
    [/workable\.com$/, ['[data-ui="job-description"]', 'main']],
    // Jadarat (OutSystems app)
    [/jadarat\.sa$/, ['.job-details', '.card-detail', 'main']],
  ];
  for (const [re, selectors] of siteSelectors) {
    if (!re.test(host)) continue;
    const parts = [];
    for (const sel of selectors) {
      document.querySelectorAll(sel).forEach((el) => {
        const t = clean(el.innerText);
        if (t && !parts.some((p) => p.includes(t))) parts.push(t);
      });
      if (parts.join('\n').length > 500) break;
    }
    const text = parts.join('\n\n');
    if (text.length > 300) return { url: location.href, title: document.title, text, source: host };
  }

  // 3. Generic: <main>/<article>, else the largest text block, else the body.
  const candidates = [...document.querySelectorAll('main, article, [role="main"]')];
  let best = candidates
    .map((el) => clean(el.innerText))
    .sort((a, b) => b.length - a.length)[0];
  if (!best || best.length < 300) best = clean(document.body?.innerText);

  return { url: location.href, title: document.title, text: best || '', source: 'generic' };
}
