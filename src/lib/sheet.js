/* Spreadsheet import for the recruiters list: CSV and Excel (.xlsx) are read right here in the browser (no upload anywhere),
   then the columns are recognised by their header words (Arabic + English) and by what the cells look like (e-mails, LinkedIn links).
   The person always sees the recognised columns and can change them before anything is imported. */
(function (g) {
  const HA = g.HA;
  const td = new TextDecoder("utf-8");

  /* ---------- CSV (comma / semicolon / tab, quotes, BOM) ---------- */
  function parseCsv(text) {
    text = String(text || "").replace(/^﻿/, "");
    const first = text.split(/\r?\n/, 1)[0] || "";
    const delim = [",", ";", "\t"].map((d) => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
    const rows = []; let row = [], cur = "", q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
      else if (c === '"') q = true;
      else if (c === delim) { row.push(cur); cur = ""; }
      else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cur); rows.push(row); row = []; cur = ""; }
      else cur += c;
    }
    if (cur || row.length) { row.push(cur); rows.push(row); }
    return rows.filter((r) => r.some((c) => String(c).trim()));
  }

  /* ---------- XLSX: a zip of XML files ---------- */
  const u16 = (b, o) => b[o] | (b[o + 1] << 8), u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
  async function inflateRaw(u8) {
    const ds = new DecompressionStream("deflate-raw"), w = ds.writable.getWriter();
    w.write(u8); w.close();
    return new Uint8Array(await new Response(ds.readable).arrayBuffer());
  }
  function zipEntries(buf) {
    const b = new Uint8Array(buf);
    let e = -1; for (let i = b.length - 22; i >= Math.max(0, b.length - 70000); i--) if (u32(b, i) === 0x06054b50) { e = i; break; }
    if (e < 0) throw new Error("الملف مو Excel صالح (xlsx).");
    const n = u16(b, e + 10); let p = u32(b, e + 16); const out = new Map();
    for (let i = 0; i < n; i++) {
      if (u32(b, p) !== 0x02014b50) break;
      const method = u16(b, p + 10), csize = u32(b, p + 20), nl = u16(b, p + 28), xl = u16(b, p + 30), cl = u16(b, p + 32), off = u32(b, p + 42);
      const name = td.decode(b.subarray(p + 46, p + 46 + nl));
      out.set(name, { method, csize, off });
      p += 46 + nl + xl + cl;
    }
    return { b, out };
  }
  async function readEntry(z, name) {
    const m = z.out.get(name); if (!m) return null;
    const lo = m.off, start = lo + 30 + u16(z.b, lo + 26) + u16(z.b, lo + 28), data = z.b.subarray(start, start + m.csize);
    return td.decode(m.method === 0 ? data : await inflateRaw(data));
  }
  const unx = (s) => String(s).replace(/&(#x?[0-9a-f]+|amp|lt|gt|quot|apos);/gi, (m, k) => ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }[k.toLowerCase()] ?? (k[1] === "x" || k[1] === "X" ? String.fromCodePoint(parseInt(k.slice(2), 16)) : String.fromCodePoint(+k.slice(1)))));
  const texts = (xml) => [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => unx(m[1])).join("");
  const colIdx = (ref) => { let n = 0; for (const ch of ref.replace(/\d+/g, "")) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
  const attr = (s, k) => (s.match(new RegExp(`\\b${k}="([^"]*)"`)) || [])[1];

  async function parseXlsx(buf) {
    const z = zipEntries(buf);
    const wb = await readEntry(z, "xl/workbook.xml"); if (!wb) throw new Error("الملف مو Excel صالح (xlsx).");
    const rels = await readEntry(z, "xl/_rels/workbook.xml.rels") || "";
    const target = {}; for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) target[attr(m[0], "Id")] = attr(m[0], "Target");
    const shared = []; const ss = await readEntry(z, "xl/sharedStrings.xml");
    if (ss) for (const m of ss.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)) shared.push(texts(m[1].replace(/<rPh\b[\s\S]*?<\/rPh>/g, "")));
    const sheets = [];
    for (const m of wb.matchAll(/<sheet\b[^>]*>/g)) {
      const name = unx(attr(m[0], "name") || "Sheet"), rid = attr(m[0], "r:id") || attr(m[0], "id"), t = target[rid]; if (!t) continue;
      const path = t.startsWith("/") ? t.slice(1) : "xl/" + t.replace(/^\.\//, "");
      const xml = await readEntry(z, path); if (!xml) continue;
      const relPath = path.replace(/worksheets\/([^/]+)$/, "worksheets/_rels/$1.rels"), srel = await readEntry(z, relPath) || "", links = {};
      for (const r of srel.matchAll(/<Relationship\b[^>]*>/g)) if (/hyperlink/.test(r[0])) links[attr(r[0], "Id")] = unx(attr(r[0], "Target") || "");
      const hl = {}; for (const h of xml.matchAll(/<hyperlink\b[^>]*>/g)) { const ref = attr(h[0], "ref"), id = attr(h[0], "r:id") || attr(h[0], "id"); if (ref && links[id]) hl[ref] = links[id]; }
      const rows = [];
      for (const r of xml.matchAll(/<row\b[^>]*?(?:\br="(\d+)")?[^>]*>([\s\S]*?)<\/row>/g)) {
        const cells = [];
        for (const c of r[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
          const a = c[1], ref = attr(a, "r") || "", t = attr(a, "t"), body = c[2] || "";
          let v = (body.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
          if (t === "s") v = shared[+v] ?? ""; else if (t === "inlineStr") v = texts(body); else if (v !== undefined) v = unx(v); else v = "";
          const f = (body.match(/<f\b[^>]*>([\s\S]*?)<\/f>/) || [])[1];
          const fu = f && unx(f).match(/HYPERLINK\(\s*"([^"]+)"/i);
          if (hl[ref] && !/^https?:/i.test(v)) v = v ? `${v} ${hl[ref]}` : hl[ref];
          else if (fu && !/^https?:/i.test(v)) v = v ? `${v} ${fu[1]}` : fu[1];
          cells[ref ? colIdx(ref) : cells.length] = String(v);
        }
        if (cells.some((x) => x && String(x).trim())) rows.push(Array.from(cells, (x) => x ?? ""));
      }
      sheets.push({ name, rows });
    }
    return sheets;
  }

  /* ---------- recognise the columns ---------- */
  const SYN = {
    name: /\b(full ?name|name|contact|recruiter|hr|manager|person)\b|الاسم|اسم|المسوول|مسوول|جهه الاتصال/,
    first: /\b(first ?name|given)\b|الاسم الاول/,
    last: /\b(last ?name|surname|family)\b|الاسم الاخير|العايله/,
    title: /\b(job ?title|title|position|role|designation|headline)\b|المسمي|الوظيفه|المنصب/,
    company: /\b(company|organi[sz]ation|employer|firm|business)\b|الشركه|المنشاه|الجهه|المؤسسه/,
    email: /e-?mail|\bmail\b|البريد|ايميل|الايميل/,
    linkedin: /linked ?in|لينكد|لنكد|\bprofile\b|\burl\b|\blink\b|رابط/,
    phone: /phone|mobile|\btel\b|whats ?app|جوال|هاتف|موبايل|رقم التواصل|الرقم/,
    city: /\bcity\b|location|region|country|المدينه|الموقع|المنطقه/,
    notes: /note|comment|remark|ملاحظ/,
    industry: /\b(industry|sector|field|domain)\b|المجال|القطاع|التخصص/,
    state: /\b(state|province|region)\b|المنطقه|المحافظه/,
    seniority: /seniority|\blevel\b|المستوي الوظيفي/,
    priority: /priority|اولويه/,
    companyAr: /(الجهه|الشركه|المنشاه).*(عربي|arabic)|(عربي|arabic).*(الجهه|الشركه)|company.*arabic/,
  };
  const EMAIL = /^[^@\s,;]+@[^@\s,;]+\.[^@\s,;]+$/, LI = /linkedin\.com\/(in|pub|sales\/lead|comm\/in)\//i;
  function detect(rows) {
    let hi = 0;
    for (let i = 0; i < Math.min(rows.length, 10); i++) { const r = rows[i] || [], words = r.filter((c) => c && !EMAIL.test(String(c).trim()) && !LI.test(String(c)) && String(c).length < 40); if (words.length >= 2 && words.length >= r.filter(Boolean).length - 1 && r.some((c) => Object.values(SYN).some((re) => re.test(HA.norm(c))))) { hi = i; break; } }
    const head = (rows[hi] || []).map((c) => HA.norm(String(c || "")).replace(/[_\-./]+/g, " ").trim());
    const data = rows.slice(hi + 1), width = Math.max(0, ...rows.map((r) => r.length));
    const map = Object.fromEntries(Object.keys(SYN).map((k) => [k, -1])), used = new Set();
    const pick = (k, test) => { for (let c = 0; c < width; c++) if (!used.has(c) && test(c)) { map[k] = c; used.add(c); return; } };
    const frac = (c, re) => { const v = data.map((r) => String(r[c] || "").trim()).filter(Boolean); return v.length ? v.filter((x) => re.test(x)).length / v.length : 0; };
    pick("email", (c) => frac(c, new RegExp(EMAIL.source.slice(1, -1))) >= 0.5 || SYN.email.test(head[c]));
    pick("linkedin", (c) => frac(c, LI) >= 0.4 || (SYN.linkedin.test(head[c]) && frac(c, /linkedin|^https?:/i) > 0));
    for (const k of ["companyAr", "priority", "industry", "seniority"]) pick(k, (c) => SYN[k].test(head[c]) && !(k === "seniority" && /functional/.test(head[c])));
    for (const k of ["first", "last", "company", "title", "phone", "city", "state", "notes"]) pick(k, (c) => SYN[k].test(head[c]) && !(k === "company" && /website|linkedin|domain|size|revenue|description|funding|technolog|address|founded|phone|uid/.test(head[c])) && !(k === "city" && /company|\bstate\b/.test(head[c])) && !(k === "state" && /company/.test(head[c])));
    pick("name", (c) => SYN.name.test(head[c]) && !SYN.company.test(head[c]));
    if (map.name < 0 && map.first < 0) pick("name", (c) => c !== map.email && data.slice(0, 20).filter((r) => /^[\p{L}][\p{L} .'’-]{2,}$/u.test(String(r[c] || "").trim())).length >= Math.min(5, data.length) * 0.6);
    return { headerRow: hi, headers: (rows[hi] || []).map((c) => String(c || "")), map, width };
  }

  /* ---------- rows → recruiters ---------- */
  const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
  function linkedinOf(v) { const m = String(v || "").match(/https?:\/\/(?:[\w-]+\.)?linkedin\.com\/(?:in|pub)\/[^\s"'<>,;)]+/i) || String(v || "").match(/(?:^|\s)((?:[\w-]+\.)?linkedin\.com\/(?:in|pub)\/[^\s"'<>,;)]+)/i); if (!m) return ""; let u = m[1] && !m[0].startsWith("http") ? "https://" + m[1] : m[0]; u = u.replace(/^http:/i, "https:").replace(/[?#].*$/, "").replace(/\/+$/, "") + "/"; return u; }
  function toRecruiters(rows, d, map = d.map) {
    const out = [], seen = new Set(), cell = (r, k) => (map[k] >= 0 ? clean(r[map[k]]) : "");
    for (const r of rows.slice(d.headerRow + 1)) {
      const email = (cell(r, "email").match(/[^@\s,;<>()]+@[^@\s,;<>()]+\.[^@\s,;<>()]+/) || [""])[0].toLowerCase();
      const li = linkedinOf(map.linkedin >= 0 ? r[map.linkedin] : r.join(" "));
      const name = cell(r, "name") || `${cell(r, "first")} ${cell(r, "last")}`.trim();
      if (!email && !li) continue;
      const id = HA.hash(email || li.toLowerCase());
      if (seen.has(id)) continue; seen.add(id);
      const pr = cell(r, "priority");
      out.push({ id, name, title: cell(r, "title"), company: cell(r, "company"), companyAr: cell(r, "companyAr"), email, linkedin: li, phone: cell(r, "phone"), city: cell(r, "city") || cell(r, "state"), state: cell(r, "state"), industry: cell(r, "industry"), seniority: cell(r, "seniority"), priority: /^[—–-]?$/.test(pr) ? "" : pr, notes: cell(r, "notes") });
    }
    return out;
  }

  /* a Google Sheets / Drive link → the file id */
  const googleId = (url) => (String(url || "").match(/\/(?:d|folders)\/([\w-]{20,})/) || String(url || "").match(/[?&]id=([\w-]{20,})/) || [])[1] || "";
  HA.sheet = { parseCsv, parseXlsx, detect, toRecruiters, googleId, linkedinOf, FIELDS: [["industry", "المجال"], ["state", "المنطقة"], ["seniority", "المستوى"], ["priority", "الأولوية"], ["companyAr", "الجهة (عربي)"], ["name", "الاسم"], ["first", "الاسم الأول"], ["last", "الاسم الأخير"], ["title", "المسمّى الوظيفي"], ["company", "الشركة"], ["email", "الإيميل"], ["linkedin", "رابط LinkedIn"], ["phone", "الجوال"], ["city", "المدينة"], ["notes", "ملاحظات"]] };
})(globalThis);
