// Reads the job posting from the current page.
// IMPORTANT: readJobPage is passed to chrome.scripting.executeScript({ func }),
// so it is serialized and run inside the page. It must be fully self-contained:
// no imports, no references to anything outside its own body.

export function readJobPage() {
  const clean = (s) => (s || '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();

  // Text a person can't see (see-through, tiny, off-screen, same colour as the page) but a model
  // would read: an ad can hide instructions for AI tools there. Left out of what we read.
  const hiddenTexts = (root) => {
    const out = [];
    if (!root) return out;
    const W = document.documentElement.scrollWidth;
    const opaque = (c) => c && c !== 'transparent' && !/rgba\(.*,\s*0\)$/.test(c);
    const bgOf = (el) => { for (let e = el; e; e = e.parentElement) { const s = getComputedStyle(e); if (s.backgroundImage !== 'none') return ''; if (opaque(s.backgroundColor)) return s.backgroundColor; } return 'rgb(255, 255, 255)'; }; // '' = a picture behind: can't tell
    for (const el of root.querySelectorAll('*')) {
      if (out.length >= 40) break;
      if (/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|SVG|OPTION)$/i.test(el.tagName)) continue;
      const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(' ').replace(/\s+/g, ' ').trim();
      if (own.length < 25) continue;
      if (el.checkVisibility && !el.checkVisibility()) continue; // display:none — never read anyway
      const st = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      const seeThrough = el.checkVisibility && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
      const tiny = parseFloat(st.fontSize) < 4 || ((r.width <= 2 || r.height <= 2) && st.overflow !== 'visible');
      const away = r.right + scrollX < 0 || r.bottom + scrollY < 0 || r.left + scrollX > W + 50;
      const blank = !opaque(st.color) || st.color === bgOf(el);
      if (seeThrough || tiny || away || blank) out.push(own);
    }
    return out;
  };
  const stripHidden = (text, list) => list.reduce((t, h) => t.replace(new RegExp(h.split(' ').map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+'), 'g'), ''), text);
  const hidden = hiddenTexts(document.body);
  const read = (t) => clean(stripHidden(t || '', hidden));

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
        const t = read(el.innerText);
        if (t && !parts.some((p) => p.includes(t))) parts.push(t);
      });
      if (parts.join('\n').length > 500) break;
    }
    const text = parts.join('\n\n');
    if (text.length > 300) return { url: location.href, title: document.title, text, source: host, hidden: hidden.length };
  }

  // 3. Generic: <main>/<article>, else the largest text block, else the body.
  const candidates = [...document.querySelectorAll('main, article, [role="main"]')];
  let best = candidates
    .map((el) => read(el.innerText))
    .sort((a, b) => b.length - a.length)[0];
  if (!best || best.length < 300) best = read(document.body?.innerText);

  return { url: location.href, title: document.title, text: best || '', source: 'generic', hidden: hidden.length };
}
