// Text out of a PDF, in the browser (pdf.js) — so the free built-in model can read a CV or a
// certificate without sending the file anywhere. Scanned PDFs (images only) have no text layer.
import * as pdfjs from 'pdfjs-dist';

pdfjs.GlobalWorkerOptions.workerSrc = chrome.runtime.getURL('pdf.worker.min.mjs');

/** Returns the PDF's text, page by page, lines rebuilt from text positions. */
export async function pdfToText(buffer, { maxPages = 10 } = {}) {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buffer) }).promise;
  const pages = [];
  for (let n = 1; n <= Math.min(doc.numPages, maxPages); n++) {
    const page = await doc.getPage(n);
    const { items } = await page.getTextContent();
    // Group text runs into lines by their vertical position; keep page order top to bottom.
    const lines = new Map();
    for (const it of items) {
      if (!it.str?.trim()) continue;
      const y = Math.round(it.transform[5] / 3) * 3;
      if (!lines.has(y)) lines.set(y, []);
      lines.get(y).push({ x: it.transform[4], w: it.width || 0, size: Math.abs(it.transform[0]) || it.height || 10, s: it.str, rtl: it.dir === 'rtl' });
    }
    const text = [...lines.entries()]
      .sort((a, b) => b[0] - a[0])
      .map(([, runs]) => {
        const rtl = runs.filter((r) => r.rtl).length > runs.length / 2;
        runs.sort((a, b) => (rtl ? b.x - a.x : a.x - b.x)); // Arabic lines read right to left
        // Some PDFs (Chrome's print, some Word exports) put every Arabic letter in its own run: a space
        // only where there is a real gap, or the words come out as separate letters.
        let out = '';
        runs.forEach((r, i) => {
          if (i) {
            const prev = runs[i - 1];
            const gap = rtl ? prev.x - (r.x + r.w) : r.x - (prev.x + prev.w);
            if (!prev.w || !r.w || gap > Math.min(prev.size, r.size) * 0.15) out += ' ';
          }
          out += r.s;
        });
        // NFKC turns Arabic presentation forms (ﺍﻟﺨﺒﺮﺓ) back into normal letters (الخبرة).
        return out.normalize('NFKC').replace(/\s+/g, ' ').trim();
      })
      .join('\n');
    pages.push(text);
  }
  await doc.destroy();
  return pages.join('\n\n').trim();
}
