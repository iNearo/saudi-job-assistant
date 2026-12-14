/* Update: check a GitHub repository for a newer release, or take a new package from a .zip file, check it, and (Chromium) write it over the
   extension folder — then reload. Your data lives in the browser's extension storage under the extension's fixed ID, so it is not part of the
   files and is not touched; a backup file is saved before anything is written anyway.
   Nothing here installs by itself: every install is started by a click, and the downloaded package is verified first
   (same extension, safe file paths, no new permissions without a visible warning). */
(function (g) {
  const HA = g.HA, ext = HA.ext;
  const MANAGED = ["app", "background", "content", "data", "debug", "fonts", "icons", "lib", "popup", "vendor"];   // every top folder of src/: one left out is never written (an update without debug/ broke the diagnostics page)
  const LIMITS = { files: 1200, one: 30 * 1024 * 1024, total: 90 * 1024 * 1024 };

  /* ---------- small helpers ---------- */
  /* «owner/repo», «https://github.com/owner/repo(.git)(/…)» → { owner, repo } or null */
  function parseRepo(s) {
    const t = String(s || "").trim().replace(/^git@github\.com:/, "https://github.com/").replace(/\.git$/, "").replace(/\/+$/, "");
    const m = t.match(/^(?:https?:\/\/(?:www\.)?github\.com\/)?([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/([A-Za-z0-9._-]{1,100})(?:\/.*)?$/);
    return m ? { owner: m[1], repo: m[2] } : null;
  }
  const parts = (v) => String(v || "").replace(/^v/i, "").split(/[.\-+]/).map((x) => (/^\d+$/.test(x) ? +x : 0)).slice(0, 4);
  /* 1 if a > b, -1 if a < b, 0 if equal (numeric parts only) */
  function compareVersions(a, b) { const x = parts(a), y = parts(b); for (let i = 0; i < 4; i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d > 0 ? 1 : -1; } return 0; }
  const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
  const sha256 = async (u8) => hex(await crypto.subtle.digest("SHA-256", u8));
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = (u8) => { let c = 0xffffffff; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  async function inflateRaw(u8, max) {
    const ds = new DecompressionStream("deflate-raw"), w = ds.writable.getWriter(); w.write(u8); w.close();
    const rd = ds.readable.getReader(), chunks = []; let n = 0;
    for (;;) { const { done, value } = await rd.read(); if (done) break; n += value.length; if (n > max) throw new Error("ملف داخل الحزمة أكبر من المسموح"); chunks.push(value); }
    const out = new Uint8Array(n); let o = 0; for (const c of chunks) { out.set(c, o); o += c.length; } return out;
  }

  /* ---------- zip reader (store + deflate, CRC-checked, no zip64) ---------- */
  async function readZip(buf) {
    const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf), dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    let e = -1; for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; }
    if (e < 0) throw new Error("الملف مو zip صحيح");
    const total = dv.getUint16(e + 10, true); let p = dv.getUint32(e + 16, true);
    if (total === 0xffff || p === 0xffffffff) throw new Error("صيغة zip64 غير مدعومة");
    if (total > LIMITS.files) throw new Error("عدد ملفات الحزمة أكبر من المسموح");
    const td = new TextDecoder(), out = []; let sum = 0;
    for (let i = 0; i < total; i++) {
      if (dv.getUint32(p, true) !== 0x02014b50) throw new Error("فهرس zip تالف");
      const flags = dv.getUint16(p + 8, true), method = dv.getUint16(p + 10, true), crc = dv.getUint32(p + 16, true), cs = dv.getUint32(p + 20, true), us = dv.getUint32(p + 24, true);
      const nl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lo = dv.getUint32(p + 42, true);
      const name = td.decode(u8.subarray(p + 46, p + 46 + nl)); p += 46 + nl + el + cl;
      if (flags & 1) throw new Error("الحزمة مشفّرة بكلمة سر");
      if (name.endsWith("/")) continue;
      if (us > LIMITS.one) throw new Error("ملف داخل الحزمة أكبر من المسموح: " + name);
      sum += us; if (sum > LIMITS.total) throw new Error("حجم الحزمة بعد الفك أكبر من المسموح");
      if (dv.getUint32(lo, true) !== 0x04034b50) throw new Error("رأس ملف تالف: " + name);
      const start = lo + 30 + dv.getUint16(lo + 26, true) + dv.getUint16(lo + 28, true), raw = u8.subarray(start, start + cs);
      const data = method === 0 ? raw.slice() : method === 8 ? await inflateRaw(raw, us + 1) : null;
      if (!data) throw new Error("طريقة ضغط غير مدعومة في: " + name);
      if (data.length !== us || crc32(data) !== crc) throw new Error("الملف تالف (فشل فحص CRC): " + name);
      out.push({ name, data });
    }
    return out;
  }

  /* ---------- inspect a package against the running extension ---------- */
  const listOf = (m, k) => (Array.isArray(m?.[k]) ? m[k] : []);
  const allHosts = (m) => [...listOf(m, "host_permissions"), ...listOf(m, "optional_host_permissions"), ...listOf(m, "content_scripts").flatMap((c) => c.matches || []), ...(m?.externally_connectable?.matches || [])];
  /* files: [{name,data}] from readZip; cur = the running manifest. Never throws: returns { ok, errors, warnings, … }. */
  async function inspect(files, cur, zipBytes) {
    const errors = [], warnings = [], r = { ok: false, errors, warnings, version: null, manifest: null, files: [], skipped: 0, permsAdded: [], sha256: zipBytes ? await sha256(zipBytes) : "" };
    // a single wrapping folder (GitHub «zipball» style) is stripped
    let list = files.map((f) => ({ ...f, name: f.name.replace(/^\.\//, "") }));
    if (!list.some((f) => f.name === "manifest.json")) {
      const tops = new Set(list.map((f) => f.name.split("/")[0])); const top = tops.size === 1 ? [...tops][0] : null;
      if (top && list.some((f) => f.name === top + "/manifest.json")) list = list.map((f) => ({ ...f, name: f.name.slice(top.length + 1) }));
    }
    const mf = list.find((f) => f.name === "manifest.json");
    if (!mf) { errors.push("ما فيه manifest.json في الحزمة — هذا مو ملف الإضافة."); return r; }
    let m; try { m = JSON.parse(new TextDecoder().decode(mf.data)); } catch { errors.push("manifest.json تالف."); return r; }
    r.manifest = m; r.version = m.version;
    // safe paths only, inside the folders this extension owns
    const keep = [];
    for (const f of list) {
      const n = f.name;
      if (!n || n.includes("\\") || n.includes("\0") || n.startsWith("/") || /^[A-Za-z]:/.test(n) || n.split("/").some((s) => s === ".." || s === "." || s === "")) { errors.push("مسار غير آمن داخل الحزمة: " + n.slice(0, 80)); continue; }
      if (n === "manifest.json" || (MANAGED.includes(n.split("/")[0]) && n.includes("/"))) keep.push(f); else r.skipped++;
    }
    if (errors.length) return r;
    r.files = keep;
    const names = new Set(keep.map((f) => f.name));
    // it must be THIS extension
    if (m.name !== cur.name) errors.push(`اسم الإضافة في الحزمة («${m.name}») غير اسم إضافتك («${cur.name}»).`);
    if (cur.key && m.key !== cur.key) errors.push("مفتاح الإضافة في الحزمة يختلف — هذي مو نفس الإضافة (كان ستتغيّر هويتها وتضيع بياناتك).");
    if (m.update_url) errors.push("الحزمة تحدّد رابط تحديث خارجي (update_url) — مرفوضة.");
    if (m.manifest_version !== 3) errors.push("الحزمة مو Manifest V3.");
    // everything the manifest points at must be in the package
    const need = [m.background?.service_worker, m.action?.default_popup, m.options_page, ...Object.values(m.icons || {}), ...listOf(m, "content_scripts").flatMap((c) => c.js || [])].filter(Boolean);
    const miss = need.filter((x) => !names.has(String(x).replace(/^\//, "")));
    if (miss.length) errors.push("الحزمة ناقصة (ملفات يذكرها manifest وما لقيناها): " + miss.slice(0, 4).join("، "));
    if (!names.has("app/index.html")) errors.push("الحزمة ناقصة: app/index.html");
    if (errors.length) return r;
    // version
    const cmp = compareVersions(m.version, cur.version);
    r.cmp = cmp;
    if (cmp < 0) warnings.push(`هذا إصدار أقدم (${m.version}) من إصدارك الحالي (${cur.version}).`);
    if (cmp === 0) r.notes = ["نفس رقم إصدارك الحالي — سيُعاد كتابة الملفات بالنسخة الجديدة."];
    // permissions
    const added = [];
    for (const k of ["permissions", "optional_permissions"]) for (const p of listOf(m, k)) if (!listOf(cur, k).includes(p) && !listOf(cur, "permissions").includes(p)) added.push(p);
    const curH = new Set(allHosts(cur)); for (const h of allHosts(m)) if (!curH.has(h)) added.push(h);
    r.permsAdded = [...new Set(added)];
    if (r.permsAdded.length) warnings.push("هذا التحديث يطلب صلاحيات إضافية: " + r.permsAdded.slice(0, 8).join("، "));
    if (JSON.stringify(m.content_security_policy || null) !== JSON.stringify(cur.content_security_policy || null)) warnings.push("تغيّرت سياسة الأمان (CSP) في الحزمة.");
    r.ok = true; return r;
  }

  /* ---------- the unzipped folder as a source (instead of the zip), and remembering the extension folder after the first verified update ---------- */
  async function readDir(root) {
    const out = []; let sum = 0;
    const walk = async (d, prefix) => {
      for await (const [n, h] of d.entries()) {
        if (n.startsWith(".")) continue;
        if (h.kind === "directory") { await walk(h, prefix + n + "/"); continue; }
        const f = await h.getFile(); if (f.size > LIMITS.one) throw new Error("ملف أكبر من المسموح: " + prefix + n);
        sum += f.size; if (sum > LIMITS.total || out.length >= LIMITS.files) throw new Error("المجلد أكبر من المسموح — هذا مو مجلد الإضافة");
        out.push({ name: prefix + n, data: new Uint8Array(await f.arrayBuffer()) });
      }
    };
    await walk(root, ""); return out;
  }
  const idb = () => new Promise((res, rej) => { const r = indexedDB.open("ha-fs", 1); r.onupgradeneeded = () => r.result.createObjectStore("h"); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const idbDo = async (mode, fn) => { try { const db = await idb(); return await new Promise((res) => { const t = db.transaction("h", mode), q = fn(t.objectStore("h")); t.oncomplete = () => res(q?.result ?? null); t.onerror = () => res(null); t.onabort = () => res(null); }); } catch { return null; } };
  const saveTarget = (h) => idbDo("readwrite", (st) => st.put(h, "target"));
  const loadTarget = () => idbDo("readonly", (st) => st.get("target"));
  const clearTarget = () => idbDo("readwrite", (st) => st.delete("target"));

  /* ---------- write the package over the extension folder (File System Access API: Chromium) ---------- */
  async function dirPath(root, path, create) {
    let d = root; const segs = path.split("/"); const file = segs.pop();
    for (const s of segs) d = await d.getDirectoryHandle(s, { create });
    return { d, file };
  }
  async function listFiles(dir, prefix = "") {
    const out = [];
    for await (const [name, h] of dir.entries()) { if (h.kind === "directory") out.push(...(await listFiles(h, prefix + name + "/"))); else out.push(prefix + name); }
    return out;
  }
  /* root = the folder the person picked. Verifies it IS this extension's folder first, writes manifest.json last, then removes files that no longer exist. */
  /* NEVER a name starting with «_»: Chrome refuses to load an extension whose folder holds such a file («Filenames starting with "_" are reserved») — a probe file
     that could not be deleted right after being read (Windows keeps it locked a moment) used to leave the extension DISABLED after the reload. */
  const PROBE = "ha-probe.txt";
  /* is this folder REALLY the one the browser runs the extension from? (manifest check + a probe file fetched back through the running extension) */
  async function verifyTarget(root, cur) {
    for (const n of ["_ha_probe.txt", PROBE]) { try { await root.removeEntry(n); } catch { /* not there */ } }          // leftovers (the «_» one is what broke the 1.0.23/1.0.24 updates)
    let old;
    try { const fh = await root.getFileHandle("manifest.json"); old = JSON.parse(await (await fh.getFile()).text()); } catch { throw new Error("هذا المجلد مو مجلد الإضافة (ما لقينا manifest.json). اختر نفس المجلد اللي حمّلت منه الإضافة في صفحة الإضافات."); }
    if (old.name !== cur.name || (cur.key && old.key !== cur.key)) throw new Error("المجلد المختار فيه إضافة ثانية — اختر مجلد «مساعد التوظيف» نفسه.");
    /* is the picked folder REALLY the one the browser runs the extension from? A copy of the folder looks identical (same manifest) — writing there «updates» a copy and nothing changes.
       So: put a probe file in it and ask the running extension for that file by its own address. */
    try {
      const nonce = Math.random().toString(36).slice(2) + Date.now(), fh = await root.getFileHandle(PROBE, { create: true }), w = await fh.createWritable(); await w.write(nonce); await w.close();
      let seen = null; try { const r = await fetch(ext.runtime.getURL(PROBE) + "?" + nonce, { cache: "no-store" }); seen = r.ok ? (await r.text()).trim() : ""; } catch { seen = null; }
      try { await root.removeEntry(PROBE); } catch { /* */ }
      if (seen !== nonce) throw new Error(`هذا مو المجلد اللي المتصفح محمّل منه الإضافة (${old.version && old.version !== cur.version ? `هذا مجلد نسخة ${old.version} والشغّالة عندك ${cur.version}` : "نسخة ثانية من نفس الإصدار"}). افتح chrome://extensions ← «مساعد التوظيف» ← تفاصيل، وشوف مسار المصدر، واختر نفس المجلد. أو الأسهل: «جهّز مجلد ثابت» وتنتهي من هالمشكلة.`);
    } catch (e) { if (/المتصفح محمّل/.test(String(e.message))) throw e; throw new Error("ما قدرنا نتأكد إن هذا المجلد هو اللي المتصفح محمّل منه (" + (e?.name || e?.message || "خطأ") + ") — ما تغيّر أي ملف."); }
    return true;
  }


  /* «جهّز مجلد ثابت»: the extension writes a complete copy of ITSELF into an empty folder the person made — a folder we know the name of.
     The person then does «Load unpacked» on that folder once, and from then on every update goes into it (no guessing which folder the browser runs from). */
  async function cloneSelf(root, progress) {
    const r0 = await fetch(ext.runtime.getURL("data/files.json"), { cache: "no-store" }); if (!r0.ok) throw new Error("ما لقينا قائمة ملفات الإضافة (data/files.json) — حدّث لنسخة أحدث وجرّب.");
    const list = await r0.json(); if (!Array.isArray(list) || !list.includes("manifest.json")) throw new Error("قائمة الملفات ناقصة.");
    const names = []; for await (const [n] of root.entries()) names.push(n);
    if (names.length) {
      let mine = false; try { const fh = await root.getFileHandle("manifest.json"); const m = JSON.parse(await (await fh.getFile()).text()); mine = m.name === ext.runtime.getManifest().name; } catch { /* */ }
      if (!mine) throw new Error("المجلد اللي اخترته مو فاضي. أنشئ مجلد جديد فاضي (زر «New folder» في المربع) مثل C:\\Tawzeef واخترته.");
    }
    const body = list.filter((p) => p !== "manifest.json"); let i = 0;
    const put = async (path) => {
      const res = await fetch(ext.runtime.getURL(path), { cache: "no-store" }); if (!res.ok) throw new Error("تعذّر قراءة " + path);
      const data = await res.arrayBuffer(); const { d, file } = await dirPath(root, path, true);
      const fh = await d.getFileHandle(file, { create: true }), w = await fh.createWritable(); await w.write(data); await w.close();
    };
    for (const path of body) { await put(path); progress?.(++i, list.length); }
    await put("manifest.json"); progress?.(list.length, list.length);          // the manifest last: a half-copied folder is never loadable
    return { files: list.length };
  }

  async function applyTo(root, insp, cur) {
    if (!insp.ok) throw new Error("الحزمة ما اجتازت الفحص");
    await verifyTarget(root, cur);
    const writeOne = async (f) => { try { const { d, file } = await dirPath(root, f.name, true); const fh = await d.getFileHandle(file, { create: true }), w = await fh.createWritable(); await w.write(f.data); await w.close(); } catch (e) { throw new Error(`تعذّرت الكتابة على ${f.name} (${e?.name || e?.message || "خطأ"})`); } };
    /* nothing is changed until EVERY file is known to be writable: a half-written update (some new files, some old) is what breaks an extension and forces a clean reinstall */
    const blocked = [];
    for (const f of insp.files) {
      try { const { d, file } = await dirPath(root, f.name, true); const fh = await d.getFileHandle(file, { create: true }), w = await fh.createWritable(); await w.abort(); }
      catch (e) { blocked.push(`${f.name} (${e?.name || "خطأ"})`); if (blocked.length >= 4) break; }
    }
    if (blocked.length) throw new Error("المتصفح ما يسمح بالكتابة على: " + blocked.join("، ") + ". ما تغيّر أي ملف. اختر مجلد الإضافة نفسه (مو داخل التنزيلات أو سطح المكتب) أو حدّث يدوياً بنسخ الملفات فوق المجلد.");
    const body = insp.files.filter((f) => f.name !== "manifest.json"), man = insp.files.find((f) => f.name === "manifest.json");
    for (const f of body) await writeOne(f);
    await writeOne(man);
    const keep = new Set(insp.files.map((f) => f.name)); let removed = 0;
    for (const top of MANAGED) {
      let td; try { td = await root.getDirectoryHandle(top); } catch { continue; }
      for (const p of await listFiles(td, top + "/")) if (!keep.has(p)) { try { const { d, file } = await dirPath(root, p, false); await d.removeEntry(file); removed++; } catch { /* leave it */ } }
    }
    try { await root.removeEntry(PROBE); } catch { /* */ }
    let onDisk = ""; try { onDisk = String(JSON.parse(await (await (await root.getFileHandle("manifest.json")).getFile()).text()).version || ""); } catch { /* */ }
    if (onDisk && onDisk !== String(insp.version)) throw new Error(`بعد الكتابة، رقم النسخة في المجلد ${onDisk} مو ${insp.version} — التحديث ما اكتمل.`);
    return { written: insp.files.length, removed, onDisk };
  }

  /* ---------- GitHub ---------- */
  const API = "https://api.github.com";
  /* the official source: updates from anywhere else are allowed, but marked «غير موثّق» and need an explicit yes first */
  const OFFICIAL = "iNearo/saudi-job-assistant";
  const isOfficial = (repoStr) => { const r = parseRepo(repoStr); return !!r && `${r.owner}/${r.repo}`.toLowerCase() === OFFICIAL.toLowerCase(); };
  /* who owns the repository, is it a fork (of what), newest release and newest commit — every failure comes back as a clear Arabic message */
  async function repoInfo(repoStr, opts = {}) {
    const r = parseRepo(repoStr); if (!r) { const e = new Error("اكتب المستودع بالشكل owner/repo أو رابط GitHub الكامل."); e.code = "input"; throw e; }
    const f = opts.fetch || fetch, base = `${API}/repos/${r.owner}/${r.repo}`;
    const get = async (url, soft) => {
      let res; try { res = await f(url, { headers: { Accept: "application/vnd.github+json" }, cache: "no-store" }); }
      catch { const e = new Error("ما قدرنا نوصل لـ GitHub — تأكد من الاتصال وجرّب مرة ثانية."); e.code = "network"; throw e; }
      if (soft && res.status === 404) return null;
      if (res.status === 404) { const e = new Error("ما لقينا هذا المستودع (أو هو خاص). تأكد من الاسم."); e.code = 404; throw e; }
      if (res.status === 403 || res.status === 429) {
        const reset = +res.headers?.get?.("x-ratelimit-reset") || 0, mins = reset ? Math.max(1, Math.ceil((reset * 1000 - Date.now()) / 60000)) : 0;
        const e = new Error(`GitHub وصل حد الطلبات المسموح${mins ? ` — جرّب بعد ${mins} دقيقة` : " — جرّب بعد شوي"}.`); e.code = "rate"; throw e;
      }
      if (!res.ok) { const e = new Error("GitHub ردّ بخطأ (" + res.status + ")."); e.code = res.status; throw e; }
      return res.json();
    };
    const meta = await get(base), branch = meta.default_branch || "main";
    const [rel, commit] = [await get(`${base}/releases/latest`, true).catch(() => null), await get(`${base}/commits/${encodeURIComponent(branch)}`, true).catch(() => null)];
    const full = meta.full_name || `${r.owner}/${r.repo}`;
    return { full, official: full.toLowerCase() === OFFICIAL.toLowerCase(), owner: meta.owner?.login || r.owner, fork: !!meta.fork, parent: meta.parent?.full_name || "", archived: !!meta.archived,
      url: meta.html_url || `https://github.com/${full}`, branch, release: rel ? { tag: rel.tag_name || "", at: rel.published_at || "" } : null,
      commit: commit?.sha ? { sha: commit.sha.slice(0, 7), at: commit.commit?.committer?.date || "" } : null };
  }
  /* latest published release → { version, tag, name, notes, url, published, asset:{name,size,api,url}|null, sums|null } */
  async function latest(repoStr, opts = {}) {
    const r = parseRepo(repoStr); if (!r) throw new Error("اكتب المستودع بالشكل owner/repo أو رابط GitHub الكامل.");
    const f = opts.fetch || fetch;
    const res = await f(`${API}/repos/${r.owner}/${r.repo}/releases/latest`, { headers: { Accept: "application/vnd.github+json" }, cache: "no-store" });
    if (res.status === 404) throw new Error("ما لقينا إصداراً منشوراً (Release) في هذا المستودع. انشر إصداراً وارفق معه ملف zip للإضافة.");
    if (res.status === 403 || res.status === 429) throw new Error("GitHub رفض الطلب مؤقتاً (حد الطلبات). جرّب بعد شوي.");
    if (!res.ok) throw new Error("تعذّر الوصول إلى GitHub (" + res.status + ").");
    const j = await res.json(), assets = j.assets || [];
    const zip = assets.find((a) => /\.zip$/i.test(a.name) && /tawzeef|assistant|extension/i.test(a.name)) || assets.find((a) => /\.zip$/i.test(a.name)) || null;
    const sums = assets.find((a) => /sha-?256(sums)?(\.txt)?$/i.test(a.name) || (zip && a.name === zip.name + ".sha256")) || null;
    return { version: String(j.tag_name || "").replace(/^v/i, ""), tag: j.tag_name, name: j.name || j.tag_name, notes: String(j.body || "").slice(0, 3000), url: j.html_url, published: j.published_at,
      asset: zip ? { name: zip.name, size: zip.size, api: zip.url, url: zip.browser_download_url } : null, sums: sums ? { name: sums.name, api: sums.url, url: sums.browser_download_url } : null };
  }
  async function download(a, opts = {}) {
    const f = opts.fetch || fetch;
    if (a.size > LIMITS.total) throw new Error("حجم الملف أكبر من المسموح");
    let res;
    try { res = await f(a.api, { headers: { Accept: "application/octet-stream" }, redirect: "follow", cache: "no-store" }); if (!res.ok) throw new Error("x"); }
    catch { res = await f(a.url, { redirect: "follow", cache: "no-store" }); }
    if (!res.ok) throw new Error("تعذّر تنزيل ملف الإصدار (" + res.status + ").");
    const buf = new Uint8Array(await res.arrayBuffer()); if (buf.length > LIMITS.total) throw new Error("الملف أكبر من المسموح");
    return buf;
  }
  /* "<sha256>  <file name>" lines, or just the hash */
  async function expectedHash(sums, zipName, opts = {}) {
    if (!sums) return null;
    try {
      const f = opts.fetch || fetch; let res = await f(sums.api, { headers: { Accept: "application/octet-stream" }, redirect: "follow", cache: "no-store" }); if (!res.ok) res = await f(sums.url, { redirect: "follow", cache: "no-store" });
      const t = await res.text();
      for (const line of t.split(/\r?\n/)) { const m = line.trim().match(/^([a-f0-9]{64})(?:\s+\*?(.+))?$/i); if (m && (!m[2] || m[2].trim().split("/").pop() === zipName)) return m[1].toLowerCase(); }
    } catch { /* no hash available */ }
    return null;
  }


  /* ---------- GitHub, files straight from the repository (no zip, no Release needed) ----------
     The repository holds the extension's files (the contents of the unzipped package: manifest.json at the top, or inside one folder). We read the file list of the default branch,
     take the newest commit, and download every file from raw.githubusercontent.com at that exact commit. */
  const RAW = "https://raw.githubusercontent.com";
  async function ghJson(f, url) {
    const res = await f(url, { headers: { Accept: "application/vnd.github+json" }, cache: "no-store" });
    if (res.status === 404) { const e = new Error("ما لقينا المستودع (أو هو خاص). تأكد من الاسم، وإن المستودع عام (Public)."); e.code = 404; throw e; }
    if (res.status === 403 || res.status === 429) throw new Error("GitHub رفض الطلب مؤقتاً (حد الطلبات). جرّب بعد شوي.");
    if (!res.ok) throw new Error("تعذّر الوصول إلى GitHub (" + res.status + ").");
    return res.json();
  }
  async function fromRepo(repoStr, opts = {}) {
    const r = parseRepo(repoStr); if (!r) throw new Error("اكتب المستودع بالشكل owner/repo أو رابط GitHub الكامل.");
    const f = opts.fetch || fetch, base = `${API}/repos/${r.owner}/${r.repo}`;
    const meta = await ghJson(f, base), branch = opts.branch || meta.default_branch || "main";
    const commit = await ghJson(f, `${base}/commits/${encodeURIComponent(branch)}`), sha = commit.sha;
    const tree = await ghJson(f, `${base}/git/trees/${commit.commit?.tree?.sha || sha}?recursive=1`);
    if (tree.truncated) throw new Error("المستودع كبير جداً للقراءة المباشرة — ارفع ملفات الإضافة فقط (محتوى مجلد extension).");
    const blobs = (tree.tree || []).filter((t) => t.type === "blob");
    const mans = blobs.filter((b) => /(^|\/)manifest\.json$/.test(b.path)).sort((a, b) => a.path.length - b.path.length);
    if (!mans.length) { const e = new Error("ما لقينا manifest.json في المستودع — ارفع ملفات الإضافة نفسها (محتوى المجلد المفكوك) على GitHub."); e.code = "nomanifest"; throw e; }
    const prefix = mans[0].path.slice(0, -"manifest.json".length), mine = blobs.filter((b) => b.path.startsWith(prefix) && !/(^|\/)\.[^/]*$/.test(b.path.slice(prefix.length)));
    if (mine.length > 600 || mine.reduce((a, b) => a + (b.size || 0), 0) > LIMITS.total) throw new Error("حجم ملفات المستودع أكبر من المسموح للتحديث المباشر.");
    const rawUrl = (p) => `${RAW}/${r.owner}/${r.repo}/${sha}/${p.split("/").map(encodeURIComponent).join("/")}`;
    const mres = await f(rawUrl(mans[0].path), { cache: "no-store" }); if (!mres.ok) throw new Error("تعذّر قراءة manifest.json من GitHub (" + mres.status + ").");
    let version = ""; try { version = String(JSON.parse(await mres.text()).version || ""); } catch { throw new Error("manifest.json في المستودع تالف."); }
    return { kind: "repo", version, sha, branch, notes: String(commit.commit?.message || "").slice(0, 600), url: meta.html_url + "/commit/" + sha, count: mine.length,
      async load(progress) {
        const out = []; let done = 0, i = 0;
        const worker = async () => { for (;;) { const b = mine[i++]; if (!b) return; const res = await f(rawUrl(b.path), { cache: "no-store" }); if (!res.ok) throw new Error(`تعذّر تنزيل ${b.path} (${res.status})`); out.push({ name: b.path.slice(prefix.length), data: new Uint8Array(await res.arrayBuffer()) }); progress?.(++done, mine.length); } };
        await Promise.all(Array.from({ length: 6 }, worker));
        return out;
      } };
  }
  /* one answer for the UI and the daily check: files from the repository if it has them, else the newest Release's zip */
  async function discover(repoStr, opts = {}) {
    try { return await fromRepo(repoStr, opts); }
    catch (e) {
      if (e.code !== "nomanifest" && e.code !== 404) throw e;
      let rel; try { rel = await latest(repoStr, opts); } catch (e2) { throw e.code === "nomanifest" ? e : e2; }
      if (!rel.asset) throw e;
      return { kind: "release", version: rel.version, notes: rel.notes, url: rel.url, async load() { const buf = await download(rel.asset, opts), want = await expectedHash(rel.sums, rel.asset.name, opts).catch(() => null); return { zip: buf, want }; } };
    }
  }

  /* ---------- the optional automatic check (background): look once a day, tell the person; never install ---------- */
  async function autoCheck() {
    const s = (await HA.store.get("settings", {})).update || {};
    if (!s.auto || !parseRepo(s.repo || OFFICIAL)) return null;
    let info;
    try { info = await discover(s.repo || OFFICIAL); } catch (e) { await HA.store.set("updateInfo", { checkedAt: Date.now(), error: String(e.message || e).slice(0, 140) }); return null; }
    const cur = ext.runtime.getManifest().version, newer = compareVersions(info.version, cur) > 0;
    const prev = await HA.store.get("updateInfo", null);
    await HA.store.set("updateInfo", { checkedAt: Date.now(), current: cur, latest: info.version, newer, notes: info.notes.slice(0, 600), url: info.url, notified: newer && prev?.latest === info.version ? !!prev.notified : false });
    return { newer, info };
  }
  async function schedule() {
    const s = (await HA.store.get("settings", {})).update || {};
    if (s.auto && parseRepo(s.repo || OFFICIAL)) await ext.alarms.create("ha-update", { delayInMinutes: 1, periodInMinutes: 720 }); else await ext.alarms.clear("ha-update");
  }

  HA.update = { OFFICIAL, isOfficial, repoInfo, cloneSelf, fromRepo, discover, readDir, saveTarget, loadTarget, clearTarget, parseRepo, compareVersions, readZip, inspect, applyTo, verifyTarget, latest, download, expectedHash, sha256, crc32, autoCheck, schedule, MANAGED };
})(globalThis);
