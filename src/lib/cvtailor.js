/* «كيّف سيرتي للوظيفة»: for ONE application, a copy of the person's own CV — summary, headline, skills order and bullet order chosen for that job.
   It is built ONLY from what the CV already says:
     1. the AI turns the CV text into sections (cached per CV) and every item must be found in the original text — anything it made up is dropped;
     2. the AI chooses a headline, a short summary, which skills go first and the order of the bullets — never new facts;
     3. the headline / summary are checked: every number and every capitalised word (a company, a tool, a certificate) must already be in the CV;
     4. what the job asks for and the CV does not show is NOT added — it is reported as a «gap» to the person.
   The original CV file is never changed. Every copy is SAVED for the person in a library (`cvLib`, on this device, part of the backup) — not a temporary file:
   he can open it, edit it by hand, download the .docx or a JSON Resume file, delete it. A copy he edited is never regenerated over.
   Any failure (no AI, bad answer, nothing to change) returns null and the original CV is used. */
(function (g) {
  const HA = g.HA, MAXLIB = 300, LIB = "cvLib";
  const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  const N = (s) => HA.norm(String(s || "")).replace(/\s+/g, " ").trim();
  const AR = /[؀-ۿ]/g;
  const isAr = (s) => (String(s).match(AR) || []).length >= Math.max(2, String(s).replace(/\s/g, "").length * 0.3);
  const clip = (s, n) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);
  const toks = (s) => N(s).split(/[^\p{L}\p{N}+#.]+/u).filter((w) => w.length > 1);

  /* is this string (about) in the original text? */
  function supported(str, src, srcTokens, min = 0.85) {
    const n = N(str); if (!n) return false;
    if (src.includes(n)) return true;
    const t = toks(str).filter((w) => w.length > 2); if (!t.length) return false;
    return t.filter((w) => srcTokens.has(w)).length / t.length >= min;
  }
  /* numbers and capitalised Latin words in a free-text field must already be in the CV (they are the places where a made-up fact would sit) */
  function factsOk(text, srcRaw, srcNorm) {
    const t = String(text || "");
    for (const m0 of t.match(/\d[\d.,%+]*/g) || []) { const m = m0.replace(/[.,]+$/, ""); if (!srcRaw.includes(m) && !srcNorm.includes(N(m))) return false; }
    for (const m of t.matchAll(/\b[A-Z][A-Za-z0-9+#.]*\b/g)) {
      const w = m[0].replace(/\.+$/, ""), atStart = m.index === 0 || /[.!?]\s*$/.test(t.slice(0, m.index));
      if (atStart && /^[A-Z][a-z]+$/.test(w)) continue;                       // an ordinary word that opens a sentence
      if (!srcNorm.includes(N(w))) return false;
    }
    return true;
  }

  /* ---------- 1) the CV as sections (cached) ---------- */
  const S_STRUCT = { type: "object", properties: {
    name: { type: "string" }, headline: { type: "string" }, contact: { type: "array", items: { type: "string" } }, summary: { type: "string" }, skills: { type: "array", items: { type: "string" } },
    experience: { type: "array", items: { type: "object", properties: { role: { type: "string" }, org: { type: "string" }, period: { type: "string" }, bullets: { type: "array", items: { type: "string" } } }, required: ["role", "bullets"] } },
    education: { type: "array", items: { type: "object", properties: { degree: { type: "string" }, org: { type: "string" }, period: { type: "string" }, details: { type: "string" } }, required: ["degree"] } },
    extra: { type: "array", items: { type: "object", properties: { heading: { type: "string" }, items: { type: "array", items: { type: "string" } } }, required: ["heading", "items"] } },
  }, required: ["name", "skills", "experience", "education"] };

  const BUL_MAX = 600, ITEM_MAX = 600, OLD_CUT = [200, 400];          // OLD_CUT: where copies made before 2026-12-19 were cut
  /* a line the old reader cut exactly at 200 / 400 letters (mid-sentence, e.g. «…between tenants,») is finished from the CV's own text — up to the end of
     that sentence only, never anything new */
  function mend(doc, cvText) {
    const flat = String(cvText || "").replace(/\s+/g, " ");
    if (!doc || !flat) return doc;
    const fix = (s) => {
      const t = String(s || ""); if (!OLD_CUT.includes(t.length) || /[.!?؟]$/.test(t)) return s;
      const i = flat.indexOf(t); if (i < 0) return s;
      const m = /^[^.!?؟]{0,300}[.!?؟](?=\s|$)/.exec(flat.slice(i + t.length)); return m ? t + m[0] : s;
    };
    for (const e of doc.experience || []) e.bullets = (e.bullets || []).map(fix);
    for (const x of doc.extra || []) x.items = (x.items || []).map(fix);
    return doc;
  }
  async function structure(cvText, cfg) {
    const key = "cvStruct:" + HA.hash(cvText), cached = await HA.store.get(key, null);
    if (cached?.v === 2 && cached.data) return cached.data;          // v2: longer items kept whole (v1 cut a project line at 200 letters, mid-sentence)
    const raw = await HA.ai.json({ cfg, fast: true, maxTokens: 6000, schema: S_STRUCT,
      system: "You convert a resume into JSON sections. COPY the words EXACTLY as written in the resume (same language, same spelling, same numbers). Do not translate, summarise, correct, merge, reword or add anything. Put contact details (phone, e-mail, city, links) in `contact`. Anything that is not summary / skills / experience / education goes to `extra` with its own heading (certifications, languages, courses, projects, volunteering…). Keep the order of the resume.",
      user: "RESUME:\n" + String(cvText).slice(0, 14000) });
    if (!raw || !Array.isArray(raw.experience) || !Array.isArray(raw.skills)) return null;
    /* keep only what the original really contains */
    const src = N(cvText), srcT = new Set(toks(cvText)); let total = 0, kept = 0;
    const keep = (s, min) => { if (!String(s || "").trim()) return false; total++; const ok = supported(s, src, srcT, min); if (ok) kept++; return ok; };
    const out = {
      name: clip(raw.name, 90), headline: keep(raw.headline || "", 0.7) ? clip(raw.headline, 120) : "", contact: (raw.contact || []).filter((x) => keep(x, 0.9)).map((x) => clip(x, 120)),
      summary: raw.summary && keep(raw.summary, 0.8) ? clip(raw.summary, 900) : "", skills: (raw.skills || []).filter((x) => keep(x, 0.9)).map((x) => clip(x, 70)).slice(0, 60),
      experience: (raw.experience || []).slice(0, 12).map((e) => ({ role: keep(e.role || "", 0.7) ? clip(e.role, 100) : "", org: keep(e.org || "", 0.7) ? clip(e.org, 100) : "", period: keep(e.period || "", 0.7) ? clip(e.period, 50) : "", bullets: (e.bullets || []).filter((b) => keep(b, 0.8)).map((b) => clip(b, BUL_MAX)).slice(0, 12) })).filter((e) => e.role || e.org),
      education: (raw.education || []).slice(0, 8).map((e) => ({ degree: keep(e.degree || "", 0.7) ? clip(e.degree, 120) : "", org: keep(e.org || "", 0.7) ? clip(e.org, 100) : "", period: keep(e.period || "", 0.7) ? clip(e.period, 50) : "", details: e.details && keep(e.details, 0.8) ? clip(e.details, 200) : "" })).filter((e) => e.degree || e.org),
      extra: (raw.extra || []).slice(0, 8).map((x) => ({ heading: clip(x.heading, 60), items: (x.items || []).filter((i) => keep(i, 0.8)).map((i) => clip(i, ITEM_MAX)).slice(0, 20) })).filter((x) => x.heading && x.items.length),
    };
    if (!out.name || total < 5 || kept / total < 0.8 || (!out.experience.length && !out.education.length)) return null;       // the AI did not read this CV faithfully → do not touch it
    await HA.store.set(key, { v: 2, data: out, at: Date.now() });
    return out;
  }

  /* ---------- 2) the choice for one job ---------- */
  const S_PLAN = { type: "object", properties: {
    headline: { type: "string" }, summary: { type: "string" }, skills_first: { type: "array", items: { type: "string" } },
    bullet_order: { type: "array", items: { type: "object", properties: { exp: { type: "integer" }, order: { type: "array", items: { type: "integer" } } }, required: ["exp", "order"] } },
    gaps: { type: "array", items: { type: "string" } },
  }, required: ["summary", "skills_first", "gaps"] };

  async function choose(st, job, cvText, cfg) {
    const brief = { skills: st.skills, experience: st.experience.map((e, i) => ({ exp: i, role: e.role, org: e.org, bullets: e.bullets.map((b, j) => `${j}: ${b}`) })), education: st.education.map((e) => `${e.degree} — ${e.org}`) };
    const raw = await HA.ai.json({ cfg, fast: true, maxTokens: 1800, schema: S_PLAN,
      system: "You tailor an existing resume for ONE job, like a careful career coach. HARD RULES: use ONLY facts that are in the resume. Never invent or imply employers, job titles, dates, numbers, degrees, certificates, tools or skills that the resume does not show. If the job asks for something the resume does not show, do NOT add it — write it in `gaps` (short, in Arabic). You may: (1) write a 2–3 sentence professional summary built from resume facts, using the job's own vocabulary only where the resume really supports it; (2) write a short headline from the person's real roles / skills; (3) `skills_first`: the skills most relevant to the job, copied EXACTLY from the skills list, best first; (4) `bullet_order`: for each experience (`exp`) the indexes of its bullets, most relevant first (every index once). Write the summary and headline in the language of the resume.",
      user: `JOB\nTitle: ${clip(job.title, 120)}\nCompany: ${clip(job.company, 80)}\nDescription: ${clip(job.description || job.snippet || "", 3500)}\n\nRESUME SECTIONS (JSON):\n${JSON.stringify(brief).slice(0, 9000)}` });
    if (!raw) return null;
    const srcRaw = String(cvText), srcNorm = N(cvText), plan = { headline: "", summary: "", skills: null, order: {}, gaps: [] };
    if (raw.summary && factsOk(raw.summary, srcRaw, srcNorm) && String(raw.summary).length <= 700) plan.summary = clip(raw.summary, 700);
    if (raw.headline && factsOk(raw.headline, srcRaw, srcNorm) && String(raw.headline).length <= 120) plan.headline = clip(raw.headline, 120);
    // Native selection returns indices only; keep the original strings and fact checks here.
    const gaps = (raw.gaps || []).map((x) => clip(x, 100));
    const selected = HA.native?.sync?.('tailor', {
      skills: st.skills, keys: st.skills.map(N), first: Array.from(raw.skills_first || [], N),
      counts: st.experience.map((e) => e.bullets.length), orders: raw.bullet_order || [], gaps,
    });
    if (selected?.ok) {
      plan.skills = selected.skills && selected.skills.map((i) => st.skills[i]);
      plan.order = selected.order;
      plan.gaps = selected.gaps.map((i) => gaps[i]);
      return plan;
    }
    const sk = new Map(st.skills.map((x) => [N(x), x])), first = [];
    for (const x of raw.skills_first || []) { const k = N(x); if (sk.has(k) && !first.includes(sk.get(k))) first.push(sk.get(k)); }
    if (first.length) plan.skills = [...first, ...st.skills.filter((x) => !first.includes(x))];
    for (const o of raw.bullet_order || []) {
      const e = st.experience[o.exp]; if (!e || !Array.isArray(o.order)) continue;
      const ord = o.order.filter((i, p, a) => Number.isInteger(i) && i >= 0 && i < e.bullets.length && a.indexOf(i) === p);
      if (ord.length) plan.order[o.exp] = [...ord, ...e.bullets.map((_, i) => i).filter((i) => !ord.includes(i))];
    }
    plan.gaps = (raw.gaps || []).map((x) => clip(x, 100)).filter(Boolean).slice(0, 6);
    return plan;
  }

  /* ---------- 3) the .docx (one column, ATS friendly; Arabic paragraphs are right-to-left) ---------- */
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  let DOC_RTL = false;                                                    // an Arabic CV: every paragraph runs right-to-left (a line with only dates / numbers would otherwise sit on the left)
  /* the page must be ONE A4 page when it can: the text is laid out at the first size step whose estimated height fits (checked against Word renders 2026-12-19:
     a copy estimated over the page really spilled two lines onto page 2). Sizes in half-points, spacing in twips. */
  const STEPS = [
    { body: 21, small: 19, h2: 24, name: 36, head: 24, h2b: 120, bul: 10, role: 60 },
    { body: 20, small: 18, h2: 22, name: 32, head: 22, h2b: 100, bul: 0, role: 40 },
    { body: 19, small: 17, h2: 21, name: 30, head: 21, h2b: 80, bul: 0, role: 30 },
  ];
  const PAGE_PT = (16838 - 1440) / 20, WIDTH_PT = (11906 - 1440) / 20;
  let Z = STEPS[0], EST = 0;
  /* the height a paragraph takes: Arial averages half an em per letter, lines wrap a little early on whole words */
  const estimate = (text, size, before, after, bullet) => { const cpl = Math.max(20, Math.floor((WIDTH_PT - (bullet ? 15 : 0)) / (size / 4) * 0.92)); return Math.max(1, Math.ceil(String(text).length / cpl)) * (size / 2) * 1.16 + (before + after) / 20; };
  function para(text, { bold = false, size = Z.body, color = "", after = 60, before = 0, bullet = false, border = false } = {}) {
    EST += estimate((bullet ? "• " : "") + text, size, before, after, bullet) + (border ? 3 : 0);
    const rtl = DOC_RTL || isAr(text), rpr = `<w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/>${bold ? "<w:b/><w:bCs/>" : ""}${rtl ? "<w:rtl/>" : ""}${color ? `<w:color w:val="${color}"/>` : ""}<w:sz w:val="${size}"/><w:szCs w:val="${size}"/></w:rPr>`;
    const ppr = `<w:pPr>${border ? '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="999999"/></w:pBdr>' : ""}<w:spacing w:before="${before}" w:after="${after}"/>${bullet ? '<w:ind w:start="300" w:hanging="200"/>' : ""}${rtl ? "<w:bidi/>" : ""}</w:pPr>`;
    return `<w:p>${ppr}<w:r>${rpr}<w:t xml:space="preserve">${esc((bullet ? "• " : "") + text)}</w:t></w:r></w:p>`;
  }
  /* the contact line; a web address in it (linkedin.com/in/…) is a real link in Word (its own relationship), the text stays readable for an ATS */
  let RELS = [];
  function contactPara(items, links = {}) {
    EST += estimate(items.join("  |  "), Z.small, 0, 40);
    const rpr = (link) => `<w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/>${link ? '<w:color w:val="0563C1"/><w:u w:val="single"/>' : '<w:color w:val="444444"/>'}<w:sz w:val="${Z.small}"/><w:szCs w:val="${Z.small}"/></w:rPr>`;
    const run = (t, link) => `<w:r>${rpr(link)}<w:t xml:space="preserve">${esc(t)}</w:t></w:r>`;
    const parts = items.map((c, i) => {
      const t = String(c), sep = i ? run("  |  ") : "";
      const url = links[t] || (/^https?:\/\/\S+$/i.test(t) ? t : "");
      if (/^https:\/\//i.test(url)) { const id = "rIdL" + (RELS.length + 1); RELS.push({ id, url }); return sep + `<w:hyperlink r:id="${id}">${run(t, true)}</w:hyperlink>`; }
      return sep + run(t);
    });
    return `<w:p><w:pPr><w:spacing w:before="0" w:after="40"/>${DOC_RTL ? "<w:bidi/>" : ""}</w:pPr>${parts.join("")}</w:p>`;
  }
  /* the size step a CV is laid out at (0 = normal); the in-tool preview uses the same one */
  function fitStep(st, plan) { for (let k = 0; k < STEPS.length; k++) { layout(st, plan, k); if (EST <= PAGE_PT + 6) return k; /* calibrated on Word renders: an estimate of 772 pt fitted, 797 pt spilled two lines */ } return STEPS.length - 1; }
  function documentXml(st, plan) { return layout(st, plan, fitStep(st, plan)); }
  function layout(st, plan, step) {
    RELS = []; EST = 0; Z = STEPS[step];
    plan = plan || {}; plan.order = plan.order || {};
    const ar = isAr([st.summary, st.experience[0]?.role, st.skills.join(" ")].join(" ")), L = (DOC_RTL = ar) ? { sum: "الملخص المهني", sk: "المهارات", ex: "الخبرات", ed: "التعليم" } : { sum: "Summary", sk: "Skills", ex: "Experience", ed: "Education" };
    /* tight spacing and 1.27 cm margins: a graduate's CV fits ONE page */
    const P = [], h2 = (t) => P.push(para(t, { bold: true, size: Z.h2, color: "1F3864", before: Z.h2b, after: 40, border: true }));
    P.push(para(st.name, { bold: true, size: Z.name, after: 40 }));
    const head = plan.headline || st.headline; if (head) P.push(para(head, { size: Z.head, color: "444444", after: 40 }));
    if (st.contact.length) P.push(contactPara(st.contact, st.links || {}));
    const sum = plan.summary || st.summary; if (sum) { h2(L.sum); P.push(para(sum)); }
    const skills = plan.skills || st.skills; if (skills.length) { h2(L.sk); P.push(para(skills.join("  •  "))); }
    if (st.experience.length) { h2(L.ex); st.experience.forEach((e, i) => { P.push(para([e.role, e.org].filter(Boolean).join(" — "), { bold: true, after: 0, before: Z.role })); if (e.period) P.push(para(e.period, { size: Z.small, color: "555555", after: 20 })); for (const k of plan.order[i] || e.bullets.map((_, j) => j)) P.push(para(e.bullets[k], { bullet: true, after: Z.bul })); }); }
    if (st.education.length) { h2(L.ed); for (const e of st.education) { P.push(para([e.degree, e.org].filter(Boolean).join(" — "), { bold: true, after: 0, before: 40 })); if (e.period || e.details) P.push(para([e.period, e.details].filter(Boolean).join("  •  "), { size: Z.small, color: "555555", after: 20 })); } }
    for (const x of st.extra) { h2(x.heading); if (x.items.length > 1 && x.items.every((it) => String(it).length <= 60)) P.push(para(x.items.join("  •  "), { after: 20 })); else for (const it of x.items) P.push(para(it, { bullet: true, after: Z.bul })); }          // short items (languages) on one line
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>${P.join("")}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="720" w:right="720" w:bottom="720" w:left="720" w:header="360" w:footer="360" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  }
  /* for the preview: the step the .docx uses, and its sizes in points */
  const layoutOf = (doc) => { const k = fitStep({ contact: [], skills: [], experience: [], education: [], extra: [], ...doc }, { order: {} }); return { step: k, estPt: Math.round(EST), pagePt: Math.round(PAGE_PT), pt: Object.fromEntries(["body", "small", "h2", "name", "head"].map((x) => [x, STEPS[k][x] / 2])) }; };

  const crcT = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = (u) => { let c = 0xffffffff; for (let i = 0; i < u.length; i++) c = crcT[(c ^ u[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  /* a zip with stored (uncompressed) entries — enough for a .docx */
  function zip(files) {
    const enc = new TextEncoder(), parts = [], central = []; let off = 0;
    for (const f of files) {
      const nm = enc.encode(f.name), data = enc.encode(f.text), crc = crc32(data), size = data.length;
      const lh = new DataView(new ArrayBuffer(30)); lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(12, 0x21, true); lh.setUint32(14, crc, true); lh.setUint32(18, size, true); lh.setUint32(22, size, true); lh.setUint16(26, nm.length, true);
      const ch = new DataView(new ArrayBuffer(46)); ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(14, 0x21, true); ch.setUint32(16, crc, true); ch.setUint32(20, size, true); ch.setUint32(24, size, true); ch.setUint16(28, nm.length, true); ch.setUint32(42, off, true);
      parts.push(new Uint8Array(lh.buffer), nm, data); central.push(new Uint8Array(ch.buffer), nm); off += 30 + nm.length + size;
    }
    const cd = central.reduce((a, b) => a + b.length, 0), end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, cd, true); end.setUint32(16, off, true);
    const all = [...parts, ...central, new Uint8Array(end.buffer)], out = new Uint8Array(all.reduce((a, b) => a + b.length, 0)); let p = 0; for (const b of all) { out.set(b, p); p += b.length; }
    return out;
  }
  const b64 = (u) => { let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
  function buildDocx(st, plan) {
    return b64(zip([
      { name: "[Content_Types].xml", text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>' },
      { name: "_rels/.rels", text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>' },
      { name: "word/document.xml", text: documentXml(st, plan) },
      ...(RELS.length ? [{ name: "word/_rels/document.xml.rels", text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + RELS.map((r) => `<Relationship Id="${r.id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${esc(r.url).replace(/"/g, "&quot;")}" TargetMode="External"/>`).join("") + "</Relationships>" }] : []),
    ]));
  }

  /* ---------- 4) the library of saved copies ---------- */
  const safe = (s) => String(s || "").replace(/[^\p{L}\p{N} .-]/gu, "").trim();
  const libGet = () => HA.store.get(LIB, {});
  /* the final CV for one job: the structured CV with the chosen headline / summary / skills order / bullet order applied (this is what the person edits and what the .docx shows) */
  function resolve(st, plan) {
    const p = plan || {}, order = p.order || {};
    return { name: st.name, headline: p.headline || st.headline || "", contact: [...(st.contact || [])], summary: p.summary || st.summary || "", skills: [...(p.skills || st.skills || [])],
      experience: (st.experience || []).map((e, i) => ({ role: e.role, org: e.org, period: e.period, bullets: (order[i] || e.bullets.map((_, j) => j)).map((k) => e.bullets[k]).filter((x) => x !== undefined) })),
      education: (st.education || []).map((e) => ({ ...e })), extra: (st.extra || []).map((x) => ({ heading: x.heading, items: [...x.items] })) };
  }
  /* certificates / courses / licences the person added under «مؤهلي ومستنداتي» (with or without a file) — his own stated facts — go in a «Certifications» section,
     unless the CV already names them */
  const CERT_KINDS = ["cert", "lang", "license"];
  function withCerts(doc, docs, cvText) {
    const low = String(cvText || "").toLowerCase(), have = new Set();
    for (const x of doc.extra || []) for (const it of x.items || []) have.add(String(it).toLowerCase());
    const add = (Array.isArray(docs) ? docs : []).filter((d) => CERT_KINDS.includes(d.kind)).map((d) => String(d.title || d.name || "").replace(/\.[a-z0-9]{2,4}$/i, "").replace(/\s+/g, " ").trim())
      .filter((t) => t && t.length <= 120 && !low.includes(t.toLowerCase()) && !have.has(t.toLowerCase()));
    if (!add.length) return doc;
    const ar = isAr([doc.summary, doc.experience?.[0]?.role, (doc.skills || []).join(" ")].join(" ")), head = ar ? "الشهادات والدورات" : "Certifications";
    const ex = (doc.extra || []).find((x) => /certif|licen|course|شهاد|دورات|رخص/i.test(x.heading || ""));
    if (ex) ex.items = [...ex.items, ...[...new Set(add)]]; else doc.extra = [...(doc.extra || []), { heading: head, items: [...new Set(add)] }];
    return doc;
  }
  const CITY_EN = { "الرياض": "Riyadh", "جدة": "Jeddah", "مكة": "Makkah", "مكة المكرمة": "Makkah", "المدينة": "Madinah", "المدينة المنورة": "Madinah", "الدمام": "Dammam", "الخبر": "Khobar", "الظهران": "Dhahran", "الطائف": "Taif", "تبوك": "Tabuk", "أبها": "Abha", "خميس مشيط": "Khamis Mushait", "حائل": "Hail", "بريدة": "Buraidah", "القصيم": "Qassim", "جازان": "Jazan", "جيزان": "Jazan", "نجران": "Najran", "الجبيل": "Jubail", "ينبع": "Yanbu", "الأحساء": "Al Ahsa", "الاحساء": "Al Ahsa", "الباحة": "Al Baha", "محايل": "Muhayil", "محايل عسير": "Muhayil Asir", "القطيف": "Qatif", "حفر الباطن": "Hafar Al Batin", "سكاكا": "Sakaka", "عرعر": "Arar", "الخرج": "Al Kharj" };
  const CITY_ALL = new Set([...Object.keys(CITY_EN), ...Object.values(CITY_EN)].map((x) => x.toLowerCase()));
  const cityKnown = (x) => CITY_ALL.has(String(x || "").trim().toLowerCase()) || /^(makkah|mecca|medina|al[ -]\w+|riyadh|jeddah|dammam|khobar)$/i.test(String(x || "").trim());
  /* the contact line of any copy (also ones saved earlier): the word «LinkedIn» stays as it is and becomes a clickable link to the profile (doc.links — the
     person's choice: a word, not the address) or goes when no profile address is known, and a «relocate to» a place that is not a city (a company name) goes */
  function tidyContact(doc, { linkedin = "" } = {}) {
    if (!doc) return doc;
    const li = (() => { try { const x = new URL(linkedin); return /(^|\.)linkedin\.com$/i.test(x.hostname) && /^\/in\//.test(x.pathname) ? "https://www.linkedin.com" + x.pathname.replace(/\/+$/, "") : ""; } catch { return ""; } })();
    doc.links = { ...(doc.links || {}) };
    doc.contact = (doc.contact || []).flatMap((c) => {
      const t = String(c).trim();
      if (/^linked ?in$/i.test(t) || /^(https?:\/\/)?(www\.)?linkedin\.com\/in\//i.test(t)) { if (!li) return []; doc.links.LinkedIn = li; return ["LinkedIn"]; }
      const m = /^(?:open to relocate to|مستعد للانتقال إلى)\s+([^,،]+)/i.exec(t); if (m && !cityKnown(m[1])) return [];
      return [t];
    });
    return doc;
  }
  // The vacancy's city says nothing about willingness to relocate. Clean old copies in memory.
  function prepare(source, cvText, edited = false) {
    const doc = mend(JSON.parse(JSON.stringify(source)), cvText);
    const key = s => String(s || '').toLowerCase().replace(/\s+/g,' ').trim();
    const original = key(cvText);
    doc.contact = (doc.contact || []).filter(s => !/^(open to relocate to|مستعد للانتقال إلى)\s/i.test(key(s)) || original.includes(key(s)));
    const sections = doc.extra || [];
    const projects = sections.filter(x => /^(?:(?:selected |personal )?projects?|operation(?:al|s)? tools|المشاريع|المشروعات|الأدوات التشغيلية|أدوات تشغيلية)$/.test(key(x.heading)));
    if (!projects.length) return doc;
    const seen = new Set();
    const items = projects.flatMap(x => x.items || []).filter(s => {
      const k = key(s).replace(/^[•–-]\s*|[.。]$/g,'');
      if (!k || seen.has(k)) return false;
      seen.add(k); return true;
    });
    const first = projects[0];
    first.items = items;
    if (projects.length > 1) first.heading = isAr(first.heading) ? 'المشاريع' : 'Projects';
    doc.extra = sections.filter(x => !projects.includes(x) || (x === first && items.length));
    if (edited) return doc;
    const details = key(items.join(' '));
    const covered = /work permits?\b/.test(details) && /attendance/.test(details) && /operational data/.test(details) && /web[- ]based tools/.test(details);
    for (const role of doc.experience || []) {
      const kept = role.bullets.filter(s => !seen.has(key(s).replace(/\.$/,'')) && !(covered &&
        /^develop(?:ed)? web[- ]based tools to support mall workflows,? including work permits, attendance, (?:and )?operational data (?:access|viewing)\.?$/i.test(key(s))));
      if (kept.length) role.bullets = kept;
    }
    if (covered && doc.summary) doc.summary = doc.summary.replace(/, (maintains staff rosters), and has developed web[- ]based tools for mall workflows(?=\.)/i,' and $1').replace(/,? and has developed web[- ]based tools for mall workflows(?=\.)/i,'');
    return doc;
  }
  function contactFit(doc, job, profile) {
    const c = [...(doc.contact || [])], all = c.join(" ").toLowerCase();
    if (profile?.email && !all.includes(String(profile.email).toLowerCase())) c.push(profile.email);
    const ph = String(profile?.phone || "").replace(/\s/g, ""); if (ph && !all.replace(/[\s\-()]/g, "").includes(ph.replace(/^\+?966/, "").replace(/^0/, ""))) c.push(profile.phone);
    doc.contact = c;
    return doc;
  }
  const docText = (d) => [d.name, d.headline, (d.contact || []).join(" | "), d.summary, (d.skills || []).join(", "), ...(d.experience || []).flatMap((e) => [e.role, e.org, e.period, ...(e.bullets || [])]), ...(d.education || []).flatMap((e) => [e.degree, e.org, e.period, e.details]), ...(d.extra || []).flatMap((x) => [x.heading, ...(x.items || [])])].filter(Boolean).join("\n");
  /* the same ATS check as «السيرة وATS», on the original and on the tailored copy, against this job's description */
  function atsOf(doc, cvText, jd) {
    if (!HA.ats?.analyze) return null;
    try { const a = HA.ats.analyze(docText(doc), { jd: jd || "" }), b = HA.ats.analyze(cvText, { jd: jd || "" }); return { total: a.total, kw: a.kw?.pct ?? null, base: b.total, baseKw: b.kw?.pct ?? null }; } catch { return null; }
  }
  const metaOf = (e) => ({ ats: e.ats || null, at: e.at, headline: e.headline || "", summary: e.summary || "", skillsFirst: e.skillsFirst || [], gaps: e.gaps || [], reordered: e.reordered || 0, edited: !!e.edited });
  const fileName = (e) => `CV - ${e.fileName || safe(e.doc?.name) || "CV"}.docx`;
  const fileOf = (e) => ({ name: fileName(e), type: DOCX, b64: buildDocx(e.doc, { order: {} }) });
  async function put(entry) {
    await HA.store.patch(LIB, (L) => {
      L[entry.id] = entry; const ids = Object.keys(L);
      if (ids.length > MAXLIB) for (const old of ids.filter((x) => !L[x].edited).sort((a, b) => (L[a].at || 0) - (L[b].at || 0)).slice(0, ids.length - MAXLIB)) delete L[old];
      return L;
    }, {});
  }
  async function forJob(job) {
    try {
      const [cv, profile] = [await HA.store.get("cv", null), await HA.store.get("profile", null)];
      if (!job?.id) return null;
      const text = String(cv?.text || ""), hash = HA.hash ? String(HA.hash(text)) : String(text.length), ex = (await libGet())[job.id];
      if (ex?.active && !ex.edited && ex.cvHash !== hash) await HA.store.patch(LIB, (L) => { if (L[job.id]) L[job.id].active = false; return L; }, {});      // the CV changed since: never attach that old copy by mistake
      /* a copy already saved for this job is reused (no new AI call) — always when the person edited it, and when the CV has not changed since */
      if (ex && (ex.edited || ex.cvHash === hash)) {
        const docs = ex.edited ? null : await HA.store.get("docs", []);          // a certificate added since goes in too (never into a copy the person edited himself)
        await HA.store.patch(LIB, (L) => { const e = L[job.id]; if (e) { e.active = true; if (docs) e.doc = withCerts(mend(e.doc, text), docs, text); } return L; }, {});
        return metaOf(ex);
      }
      const ai = await HA.ai.cfg();
      if (!HA.ai.usable(ai)) return null;
      if (text.trim().length < 300) return null;
      const st = await structure(text, ai); if (!st) return null;
      const plan = await choose(st, job, text, ai); if (!plan) return null;
      const changed = !!(plan.summary || plan.headline || plan.skills || Object.keys(plan.order).length);
      if (!changed) return null;
      const nm = safe([profile?.firstNameEn || profile?.firstName, profile?.lastNameEn || profile?.lastName].filter(Boolean).join(" ")) || "CV";
      const entry = { id: job.id, at: Date.now(), jobTitle: clip(job.title, 120), company: clip(job.company, 80), cvHash: hash, fileName: nm, active: true, edited: false,
        headline: plan.headline, summary: plan.summary, skillsFirst: (plan.skills || []).slice(0, 6), gaps: plan.gaps, reordered: Object.keys(plan.order).length, doc: tidyContact(contactFit(withCerts(prepare(resolve(st, plan), text), await HA.store.get("docs", []), text), job, profile), { linkedin: await linkedinOf(cv) }) };
      entry.ats = atsOf(entry.doc, text, job.description || job.desc || "");
      await put(entry);
      HA.log("cv_tailored", { job: String(job.title || "").slice(0, 40), gaps: plan.gaps.length });
      return metaOf(entry);
    } catch (e) { HA.log("cv_tailor_error", { why: String(e.message || e).slice(0, 120) }); return null; }
  }
  /* the saved copy to ATTACH for an application (only when tailoring is on for that run), or null → the original CV */
  async function file(jobId, on) {
    if (!jobId) return null;
    if (!(on ?? (await HA.store.get("settings", {})).auto?.tailorCv !== false)) return null;
    const e = (await libGet())[jobId]; if (!e?.active || !e.doc) return null;
    const cv = await HA.store.get("cv", null), text = String(cv?.text || "");
    if (e.cvHash && e.cvHash !== String(HA.hash(text)) && !(e.edited && (e.editedAt || 0) > (cv?.at || cv?.updatedAt || Infinity))) return null;          // made from a CV he replaced since: the current CV goes instead (unless he edited this copy after that)
    return fileFor(e);
  }
  /* the .docx of a saved copy, with any line the old reader cut finished from the CV text */
  async function fileFor(e) { const cv = await HA.store.get("cv", null); return fileOf({ ...e, doc: tidyContact(prepare(e.doc, cv?.text, e.edited), { linkedin: await linkedinOf(cv) }) }); }
  /* the person's LinkedIn address: his own answer first, else the link in his CV file */
  async function linkedinOf(cv) { const a = ((await HA.store.get("settings", {})).answers || {}).linkedin; return String(a || "").trim() || (cv?.links || []).find((u) => /linkedin\.com\/in\//i.test(u)) || ""; }
  /* «tailoring is off for this run»: the saved copy stays in the library but is not attached */
  async function drop(jobId) { await HA.store.patch(LIB, (L) => { if (L[jobId]) L[jobId].active = false; return L; }, {}); }
  async function list() { return Object.values(await libGet()).sort((a, b) => (b.at || 0) - (a.at || 0)); }
  async function get(jobId) {
    const e = (await libGet())[jobId];
    if (!e?.doc) return e || null;
    const cv = await HA.store.get("cv", null);
    return {...e, doc: prepare(e.doc, cv?.text, e.edited)};
  }
  async function remove(jobId) { await HA.store.patch(LIB, (L) => { delete L[jobId]; return L; }, {}); }
  /* the person's own edit: whatever he writes is his (no fact check — it is his CV); the copy is then used for that job and never regenerated */
  async function save(jobId, doc) {
    const clean = (a) => (Array.isArray(a) ? a : []).map((x) => String(x ?? "").replace(/\s+/g, " ").trim()).filter(Boolean);
    await HA.store.patch(LIB, (L) => {
      const e = L[jobId]; if (!e) return L;
      const d = { ...e.doc, headline: clip(doc.headline, 140), summary: clip(doc.summary, 1200), skills: clean(doc.skills).slice(0, 80),
        experience: (e.doc.experience || []).map((x, i) => ({ ...x, bullets: clean(doc.experience?.[i]?.bullets).slice(0, 20) })) };
      L[jobId] = { ...e, doc: d, headline: d.headline, summary: d.summary, edited: true, active: true, editedAt: Date.now() };
      return L;
    }, {});
    return get(jobId);
  }

  /* ---------- 5) JSON Resume (jsonresume.org): the open format many resume tools and themes read ---------- */
  const years = (period) => { const m = String(period || "").match(/((?:19|20)\d{2})(?:\D+((?:19|20)\d{2}|present|حتى الآن|الحالي))?/i); return m ? { startDate: m[1], endDate: /^\d/.test(m[2] || "") ? m[2] : "" } : {}; };
  function jsonResume(entry) {
    const d = entry.doc, email = (d.contact || []).find((x) => /@/.test(x)) || "", phone = (d.contact || []).find((x) => /^[+\d][\d\s()-]{6,}$/.test(x)) || "", place = (d.contact || []).filter((x) => x !== email && x !== phone);
    return { $schema: "https://raw.githubusercontent.com/jsonresume/resume-schema/v1.0.0/schema.json",
      basics: { name: d.name, label: d.headline, email, phone, summary: d.summary, location: place.length ? { address: place.join(", ") } : undefined },
      work: (d.experience || []).map((e) => ({ name: e.org, position: e.role, ...years(e.period), summary: "", highlights: e.bullets })),
      education: (d.education || []).map((e) => ({ institution: e.org, studyType: e.degree, ...years(e.period) })),
      skills: d.skills.length ? [{ name: "Skills", keywords: d.skills }] : [] };
  }
  HA.cvtailor = { prepare, layoutOf, mend, tidyContact, linkedinOf, fileFor, docText, atsOf, contactFit, forJob, file, drop, list, get, remove, save, resolve, fileOf, jsonResume, structure, choose, buildDocx, zip, factsOk, supported };
})(globalThis);