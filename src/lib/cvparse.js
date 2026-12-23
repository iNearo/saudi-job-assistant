/* CV file → text (PDF via vendored pdf.js, DOCX via built-in zip reader, TXT). Used in the app page only. */
(function (g) {
  const HA = g.HA;
  const AR_LETTER = /[؀-ۿﭐ-﷿ﹰ-﻿]/;
  const PRESENTATION = /[ﭐ-﷿ﹰ-﻿]/;
  const BIDI = /[‎‏‪-‮⁦-⁩]/g;

  /* One visual line of pdf.js items → logical text. Handles the three ways PDFs store Arabic. */
  function lineToText(items) {
    const raw = items.map((i) => i.s).join("");
    const arabic = AR_LETTER.test(raw);
    const visual = PRESENTATION.test(raw);               // shaped glyphs stored in visual (left→right) order
    const letters = raw.replace(/[^A-Za-z؀-ۿ]/g, ""), arN = (letters.match(/[؀-ۿ]/g) || []).length;
    const rtlLogical = !visual && arabic && arN >= letters.length * 0.5;   // Arabic-dominant line → runs are laid out right-to-left
    const sorted = items.slice().sort((a, b) => (rtlLogical ? b.x - a.x : a.x - b.x));
    let out = "", prev = null;
    for (const it of sorted) {
      const s = visual && it.rtl && it.s.length > 1 ? [...it.s].reverse().join("") : it.s;   // pdf.js bidi-reverses multi-glyph RTL chunks; restore visual order
      if (prev && s && !/^\s/.test(s) && !/\s$/.test(out)) {
        const gap = rtlLogical ? prev.x - (it.x + it.w) : it.x - (prev.x + prev.w);
        if (gap > Math.max(1.2, it.h * 0.18)) out += " ";
      }
      out += s; prev = it;
    }
    out = out.replace(BIDI, "");
    if (visual) {
      out = out.normalize("NFKC");
      const words = out.split(/\s+/).filter(Boolean).reverse();
      out = words.map((w) => (AR_LETTER.test(w) ? [...w].reverse().join("") : w)).join(" ");
    } else if (arabic) out = out.normalize("NFKC");
    return out.replace(/[ \t]+/g, " ").trim();
  }

  async function pdfText(buf, maxPages = 6) {
    const pdfjs = await import(HA.ext.runtime.getURL("vendor/pdf.mjs"));
    pdfjs.GlobalWorkerOptions.workerSrc = HA.ext.runtime.getURL("vendor/pdf.worker.min.mjs");
    const doc = await pdfjs.getDocument({ data: new Uint8Array(buf.slice(0)) }).promise;
    const pages = [];
    for (let p = 1; p <= Math.min(doc.numPages, maxPages); p++) {
      const page = await doc.getPage(p), { items } = await page.getTextContent();
      const rows = [];
      for (const c of items) {
        if (!c.str) continue;
        const y = c.transform[5], h = c.height || 10;
        let row = rows.find((r) => Math.abs(r.y - y) <= Math.max(2.5, h * 0.45));
        if (!row) rows.push((row = { y, items: [] }));
        row.items.push({ x: c.transform[4], w: c.width || 0, h, s: c.str, rtl: c.dir === "rtl" });
      }
      rows.sort((a, b) => b.y - a.y);
      pages.push(rows.map((r) => lineToText(r.items)).filter(Boolean).join("\n"));
    }
    await doc.destroy();
    return pages.join("\n\n").trim();
  }

  /* the Latin side of a two-language form, left to right: digits printed one per box keep their order (used for the national address proof) */
  async function pdfLatinLines(buf, maxPages = 2) {
    const pdfjs = await import(HA.ext.runtime.getURL("vendor/pdf.mjs"));
    pdfjs.GlobalWorkerOptions.workerSrc = HA.ext.runtime.getURL("vendor/pdf.worker.min.mjs");
    const doc = await pdfjs.getDocument({ data: new Uint8Array(buf.slice(0)) }).promise, out = [];
    for (let p = 1; p <= Math.min(doc.numPages, maxPages); p++) {
      const { items } = await (await doc.getPage(p)).getTextContent(), rows = [];
      for (const c of items) {
        if (!c.str?.trim() || AR_LETTER.test(c.str)) continue;
        const y = c.transform[5]; let row = rows.find((r) => Math.abs(r.y - y) <= 5);
        if (!row) rows.push((row = { y, items: [] })); row.items.push({ x: c.transform[4], s: c.str.trim() });
      }
      rows.sort((a, b) => b.y - a.y); out.push(...rows.map((r) => r.items.sort((a, b) => a.x - b.x).map((i) => i.s).join(" ")));
    }
    await doc.destroy(); return out;
  }

  /* minimal zip reader → DOCX text (uses DecompressionStream, available in all current browsers) */
  async function inflateRaw(u8) {
    const ds = new DecompressionStream("deflate-raw");
    const stream = new Blob([u8]).stream().pipeThrough(ds);
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  async function docxText(buf) {
    const u8 = new Uint8Array(buf), dv = new DataView(buf);
    let eocd = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 66000); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error("ملف DOCX غير صالح");
    let off = dv.getUint32(eocd + 16, true); const n = dv.getUint16(eocd + 10, true);
    for (let k = 0; k < n; k++) {
      if (dv.getUint32(off, true) !== 0x02014b50) break;
      const method = dv.getUint16(off + 10, true), csize = dv.getUint32(off + 20, true);
      const nl = dv.getUint16(off + 28, true), el = dv.getUint16(off + 30, true), cl = dv.getUint16(off + 32, true), lho = dv.getUint32(off + 42, true);
      const name = new TextDecoder().decode(u8.subarray(off + 46, off + 46 + nl));
      off += 46 + nl + el + cl;
      if (name !== "word/document.xml") continue;
      const lnl = dv.getUint16(lho + 26, true), lel = dv.getUint16(lho + 28, true), start = lho + 30 + lnl + lel;
      const data = u8.subarray(start, start + csize);
      const xml = new TextDecoder().decode(method === 0 ? data : await inflateRaw(data));
      return xml.replace(/<w:tab\/>/g, "\t").replace(/<\/w:p>/g, "\n").replace(/<w:br\/>/g, "\n").replace(/<[^>]+>/g, "")
        .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/\n{3,}/g, "\n\n").trim();
    }
    throw new Error("ما لقينا نص داخل ملف DOCX");
  }

  /* the links the CV file carries (the «LinkedIn» word is usually a hyperlink, its address is not in the text): PDF link annotations,
     DOCX external relationships, and any address written in the text. Only https / mailto-free web links, de-duplicated. */
  async function zipEntry(buf, want) {
    const u8 = new Uint8Array(buf), dv = new DataView(buf); let eocd = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 66000); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) return "";
    let off = dv.getUint32(eocd + 16, true); const n = dv.getUint16(eocd + 10, true);
    for (let k = 0; k < n; k++) {
      if (dv.getUint32(off, true) !== 0x02014b50) break;
      const method = dv.getUint16(off + 10, true), csize = dv.getUint32(off + 20, true), nl = dv.getUint16(off + 28, true), el = dv.getUint16(off + 30, true), cl = dv.getUint16(off + 32, true), lho = dv.getUint32(off + 42, true);
      const name = new TextDecoder().decode(u8.subarray(off + 46, off + 46 + nl)); off += 46 + nl + el + cl;
      if (name !== want) continue;
      const start = lho + 30 + dv.getUint16(lho + 26, true) + dv.getUint16(lho + 28, true), data = u8.subarray(start, start + csize);
      return new TextDecoder().decode(method === 0 ? data : await inflateRaw(data));
    }
    return "";
  }
  const goodLink = (u) => { try { const x = new URL(String(u).trim()); return /^https?:$/.test(x.protocol) && x.hostname.includes(".") ? x.href : ""; } catch { return ""; } };
  async function cvLinks(buf, name = "", text = "") {
    const out = [];
    try {
      if (/\.pdf$/i.test(name) || new TextDecoder().decode(new Uint8Array(buf).subarray(0, 5)) === "%PDF-") {
        const pdfjs = await import(HA.ext.runtime.getURL("vendor/pdf.mjs"));
        pdfjs.GlobalWorkerOptions.workerSrc = HA.ext.runtime.getURL("vendor/pdf.worker.min.mjs");
        const doc = await pdfjs.getDocument({ data: new Uint8Array(buf.slice(0)) }).promise;
        for (let p = 1; p <= Math.min(doc.numPages, 6); p++) for (const a of await (await doc.getPage(p)).getAnnotations()) if (a.url) out.push(a.url);
      } else if (/\.docx$/i.test(name)) {
        const rels = await zipEntry(buf, "word/_rels/document.xml.rels");
        for (const m of rels.matchAll(/Target="([^"]+)"[^>]*TargetMode="External"|TargetMode="External"[^>]*Target="([^"]+)"/g)) out.push((m[1] || m[2]).replace(/&amp;/g, "&"));
      }
    } catch { /* a file we cannot open: the text below still counts */ }
    for (const m of String(text).matchAll(/(?:https?:\/\/|www\.)[^\s|,;()<>"]+|(?:[a-z]{2,3}\.)?linkedin\.com\/in\/[^\s|,;()<>"]+/gi)) out.push(/^https?:/i.test(m[0]) ? m[0] : "https://" + m[0]);
    return [...new Set(out.map(goodLink).filter(Boolean))].slice(0, 12);
  }
  HA.cvLinks = cvLinks;
  HA.parseCvFile = async (file) => {
    const buf = await file.arrayBuffer(), name = file.name.toLowerCase();
    let text = "";
    if (file.type === "application/pdf" || name.endsWith(".pdf")) text = await pdfText(buf);
    else if (name.endsWith(".docx")) text = await docxText(buf);
    else if (file.type.startsWith("text/") || name.endsWith(".txt")) text = new TextDecoder().decode(buf);
    else throw new Error("نوع الملف غير مدعوم. استخدم PDF أو DOCX أو TXT.");
    return { text, buf };
  };
  HA._cv = { lineToText, pdfText, pdfLatinLines, docxText };
})(globalThis);
