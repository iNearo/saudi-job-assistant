/* نسخ احتياطي واستعادة — كل بيانات المستخدم في chrome.storage.local (على جهازه فقط).
   • التصدير: ملف JSON واحد فيه (معلوماتك، السيرة، الصورة، المستندات، الأهداف، الإعدادات، المسؤولين وحالاتهم، الطلبات…) + بصمة SHA-256 للتحقق.
   • الاستيراد: يتحقق من الملف كامل (الصيغة، الإصدار، البصمة، شكل كل بيان) قبل ما يلمس شي، ثم دمج (الحالي يفوز) أو استبدال، مع نقطة تراجع.
   • ما يُصدَّر أبداً: رموز Gmail (قصيرة العمر، تربطها من جديد)، حالة المحركات المؤقتة، الشعارات المخزّنة، السجل. مفاتيح الذكاء الاصطناعي اختيارية وبتأكيد صريح.
   • مسؤولو القائمة الجاهزة (المضمّنة بالإضافة) ما نصدّر بياناتهم — نصدّر بس حالتك معهم (من راسلت)؛ القائمة نفسها ترجع من الإضافة. */
(function (g) {
  const HA = g.HA, ext = HA.ext;
  const FORMAT = "tawzeef-assistant-backup", VERSION = 1, MAX_BYTES = 400 * 1024 * 1024;
  /* the data keys (everything else in storage is temporary engine state, caches or secrets and is never exported) */
  const KNOWN = ["profile", "cv", "cvFile", "photoFile", "docs", "goals", "settings", "recruiters", "recruitersSeed", "apps", "jobs", "companySites", "portals", "onboarded", "reviewQ", "cvLib"];
  const isDocBlob = (k) => /^docb:[A-Za-z0-9_-]{1,64}$/.test(k);
  const isDataKey = (k) => KNOWN.includes(k) || isDocBlob(k);
  const AI_KEYS = ["geminiKey", "claudeKey", "openaiKey"];
  const UNDO = "restoreUndo";
  const isObj = (x) => x && typeof x === "object" && !Array.isArray(x);
  const empty = (v) => v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length);
  const clone = (x) => (x === undefined ? undefined : structuredClone(x));
  const B64 = /^[A-Za-z0-9+/=\s]*$/;

  async function sha256(text) {
    const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
  }
  /* what we keep of a recruiter: the bundled-list people are not exported (they come back with the extension) — only what the person did with them */
  const slimRecruiters = (all) => {
    const out = {};
    for (const [id, r] of Object.entries(all || {})) {
      if (r?.src === "ready") { if (r.st && Object.keys(r.st).length) out[id] = { id, src: "ready", st: r.st }; continue; }
      out[id] = r;
    }
    return out;
  };
  const stripKeys = (settings) => { if (!settings?.ai) return settings; const s = clone(settings); for (const k of AI_KEYS) if (k in s.ai) s.ai[k] = ""; return s; };

  async function collect({ includeKeys = false } = {}) {
    const all = await ext.storage.local.get(null), data = {};
    for (const [k, v] of Object.entries(all)) { if (!isDataKey(k) || v === undefined) continue; data[k] = v; }
    if (data.recruiters) data.recruiters = slimRecruiters(data.recruiters);
    if (data.settings && !includeKeys) data.settings = stripKeys(data.settings);
    const text = JSON.stringify(data);
    const env = { format: FORMAT, version: VERSION, app: "مساعد التوظيف", extVersion: ext.runtime.getManifest().version, createdAt: new Date().toISOString(), includesKeys: !!includeKeys, counts: countsOf(data), sha256: await sha256(text), data };
    return env;
  }
  function countsOf(d) {
    const n = (x) => (x && typeof x === "object" ? Object.keys(x).length : 0);
    return { profile: d.profile ? 1 : 0, cv: d.cv ? 1 : 0, docs: Array.isArray(d.docs) ? d.docs.length : 0, recruiters: n(d.recruiters), apps: n(d.apps), jobs: n(d.jobs), reviewQ: Array.isArray(d.reviewQ) ? d.reviewQ.length : 0, companySites: n(d.companySites) };
  }

  /* ---------- validation: nothing is written unless all of this passes ---------- */
  const noProto = (x, depth = 0) => {
    if (!x || typeof x !== "object" || depth > 12) return true;
    for (const k of Object.keys(x)) { if (k === "__proto__" || k === "constructor" || k === "prototype") return false; if (!noProto(x[k], depth + 1)) return false; }
    return true;
  };
  const SHAPES = {
    profile: (v) => isObj(v),
    cv: (v) => isObj(v) && typeof v.text === "string",
    cvFile: (v) => isObj(v) && typeof v.name === "string" && typeof v.b64 === "string" && B64.test(v.b64),
    photoFile: (v) => isObj(v) && typeof v.b64 === "string" && B64.test(v.b64),
    docs: (v) => Array.isArray(v) && v.every((d) => isObj(d) && /^[A-Za-z0-9_-]{1,64}$/.test(String(d.id))),
    goals: (v) => isObj(v) && ["tracks", "titles", "places", "customPlaces", "platforms", "workModes", "exclude"].every((k) => v[k] === undefined || Array.isArray(v[k])),
    settings: (v) => isObj(v),
    recruiters: (v) => isObj(v) && Object.entries(v).every(([id, r]) => isObj(r) && String(r.id) === id && (r.src === "ready" ? true : typeof r.email === "string" || typeof r.linkedin === "string")),
    recruitersSeed: (v) => isObj(v),
    apps: (v) => isObj(v) && Object.values(v).every(isObj),
    jobs: (v) => isObj(v) && Object.values(v).every(isObj),
    companySites: (v) => v !== null && typeof v === "object",
    onboarded: (v) => typeof v === "boolean",
    reviewQ: (v) => Array.isArray(v) && v.every(isObj),
    cvLib: (v) => isObj(v) && Object.values(v).every((e) => isObj(e) && isObj(e.doc)),
  };
  const LABEL = { profile: "بياناتك الشخصية", cv: "نص السيرة", cvFile: "ملف السيرة", photoFile: "الصورة الشخصية", docs: "قائمة المستندات", goals: "هدفك الوظيفي", settings: "الإعدادات", recruiters: "المسؤولون", recruitersSeed: "حالة القائمة الجاهزة", apps: "طلباتي", jobs: "الوظائف المحفوظة", companySites: "مواقع الشركات", onboarded: "حالة الإعداد", reviewQ: "رسائل بانتظار المراجعة", cvLib: "سيري المعدّلة" };

  /* text → {ok, errors, warnings, env, summary}. Old plain exports (no envelope) are accepted with a warning. */
  async function validate(input) {
    const errors = [], warnings = [];
    let env = input;
    if (typeof input === "string") {
      if (input.length > MAX_BYTES) return { ok: false, errors: ["الملف كبير جداً."], warnings };
      try { env = JSON.parse(input); } catch { return { ok: false, errors: ["الملف مو JSON سليم (يمكن مقطوع أو تالف)."], warnings }; }
    }
    if (!isObj(env)) return { ok: false, errors: ["محتوى الملف مو نسخة احتياطية."], warnings };
    let legacy = false;
    if (env.format === undefined && KNOWN.some((k) => k in env)) { env = { format: FORMAT, version: 0, legacy: true, data: env }; legacy = true; warnings.push("هذا ملف تصدير قديم (بدون بصمة تحقق ولا ملفات السيرة والمستندات)."); }
    if (env.format !== FORMAT) return { ok: false, errors: ["هذا الملف مو نسخة احتياطية من «مساعد التوظيف»."], warnings };
    if (!Number.isInteger(env.version) || env.version > VERSION) return { ok: false, errors: ["النسخة من إصدار أحدث من إضافتك — حدّث الإضافة أولاً."], warnings };
    if (!isObj(env.data)) return { ok: false, errors: ["ما فيه بيانات داخل الملف."], warnings };
    if (!legacy) {
      const sum = await sha256(JSON.stringify(env.data));
      if (sum !== env.sha256) errors.push("بصمة الملف ما تطابق محتواه — الملف تغيّر أو تلف بعد التصدير.");
    }
    if (!noProto(env.data)) errors.push("الملف فيه مفاتيح غير مسموحة.");
    const data = {}, skipped = [];
    for (const [k, v] of Object.entries(env.data)) {
      if (!isDataKey(k)) { skipped.push(k); continue; }
      if (isDocBlob(k)) { if (typeof v !== "string" || !B64.test(v)) errors.push(`ملف مستند تالف (${k}).`); else data[k] = v; continue; }
      if (!SHAPES[k](v)) { errors.push(`قسم «${LABEL[k]}» شكله غير صحيح — ما راح نستورده.`); continue; }
      data[k] = v;
    }
    if (skipped.length) warnings.push(`تجاهلنا ${skipped.length} قسم مو معروف: ${skipped.slice(0, 4).join("، ")}.`);
    if (Array.isArray(data.docs)) { const miss = data.docs.filter((d) => !d.noFile && !(("docb:" + d.id) in data)); if (miss.length) warnings.push(`${miss.length} مستند ما فيه ملفه داخل النسخة.`); }
    if (!Object.keys(data).length) errors.push("ما لقينا بيانات نقدر نستوردها.");
    return { ok: !errors.length, errors, warnings, env: { ...env, data }, summary: { createdAt: env.createdAt, extVersion: env.extVersion, includesKeys: !!env.includesKeys, counts: countsOf(data), sections: Object.keys(data).filter((k) => !isDocBlob(k)).map((k) => LABEL[k]).filter(Boolean) } };
  }

  /* ---------- merge: what the person has now wins; the backup only fills what's missing ---------- */
  const fillEmpty = (cur, inc) => { const o = { ...cur }; for (const [k, v] of Object.entries(inc || {})) if (empty(o[k]) && !empty(v)) o[k] = v; return o; };
  const deepFill = (cur, inc) => {
    if (!isObj(cur) || !isObj(inc)) return empty(cur) ? inc : cur;
    const o = { ...cur }; for (const [k, v] of Object.entries(inc)) o[k] = k in o ? deepFill(o[k], v) : v; return o;
  };
  /* settings: the BACKUP wins wherever it has a value (a fresh install only holds defaults — those must not hide the person's real options / API keys); what the backup lacks stays as it is */
  const deepOverride = (cur, inc) => {
    if (!isObj(cur) || !isObj(inc)) return empty(inc) ? cur : inc;
    const o = { ...cur }; for (const [k, v] of Object.entries(inc)) o[k] = k in o ? deepOverride(o[k], v) : v; return o;
  };
  const ST_DONE = ["sent", "requested", "draft", "skipped", "opened"];
  function mergeRecruiter(cur, inc) {
    const o = fillEmpty(cur, { ...inc, st: undefined }), st = { ...(cur.st || {}) };
    for (const ch of ["email", "li"]) {
      const a = cur.st?.[ch], b = inc.st?.[ch]; if (!b) continue;
      const take = !a || (ST_DONE.includes(b) && !ST_DONE.includes(a)) || ((inc.st[ch + "At"] || 0) > (cur.st?.[ch + "At"] || 0) && ST_DONE.includes(b) === ST_DONE.includes(a));
      if (take) { st[ch] = b; if (inc.st[ch + "At"]) st[ch + "At"] = inc.st[ch + "At"]; if (inc.st.threadId && ch === "email") st.threadId = inc.st.threadId; }
    }
    return { ...o, st };
  }
  const stamp = (a) => a?.updatedAt || a?.appliedAt || a?.at || 0;
  function mergeKey(key, cur, inc, ctx) {
    switch (key) {
      case "profile": return isObj(cur) ? fillEmpty(cur, inc) : inc;
      case "cv": case "cvFile": case "photoFile": return cur || inc;
      case "docs": { const have = new Set((cur || []).map((d) => d.id)), add = inc.filter((d) => !have.has(d.id)); ctx.newDocs = add.map((d) => d.id); return [...(cur || []), ...add]; }
      case "goals": return cur && (cur.tracks?.length || cur.titles?.length || cur.places?.length || cur.titlesAll) ? cur : inc;
      case "settings": return isObj(cur) ? deepOverride(cur, inc) : inc;
      case "recruiters": { const o = { ...(cur || {}) }; for (const [id, r] of Object.entries(inc)) { if (o[id]) o[id] = mergeRecruiter(o[id], r); else if (r.src === "ready") ctx.lostReady = (ctx.lostReady || 0) + 1; else o[id] = r; } return o; }
      case "apps": { const o = { ...(cur || {}) }; for (const [id, a] of Object.entries(inc)) if (!o[id] || stamp(a) > stamp(o[id])) o[id] = a; return o; }
      case "cvLib": { const o = { ...(cur || {}) }; for (const [id, e] of Object.entries(inc)) if (!o[id] || (e.editedAt || e.at || 0) > (o[id].editedAt || o[id].at || 0)) o[id] = e; return o; }
      case "jobs": return { ...inc, ...(cur || {}) };
      case "companySites": return Array.isArray(cur) || Array.isArray(inc) ? [...new Set([...(cur || []), ...(inc || [])].map((x) => JSON.stringify(x)))].map((x) => JSON.parse(x)) : { ...(inc || {}), ...(cur || {}) };
      case "recruitersSeed": return cur || inc;
      case "onboarded": return !!cur || !!inc;
      case "reviewQ": { const have = new Set((cur || []).map((x) => x.id)); return [...(cur || []), ...inc.filter((x) => !have.has(x.id))]; }
      default: return cur ?? inc;
    }
  }
  function replaceKey(key, cur, inc, ctx) {
    if (key === "settings" && isObj(cur?.ai) && isObj(inc.ai)) { const s = clone(inc); for (const k of AI_KEYS) if (empty(s.ai[k]) && !empty(cur.ai[k])) s.ai[k] = cur.ai[k]; return s; }   // a backup without keys never erases the keys you have
    if (key === "recruiters") {
      const o = {}; for (const [id, r] of Object.entries(cur || {})) if (r.src === "ready") o[id] = r;          // the bundled list stays; user-added people come from the backup
      for (const [id, r] of Object.entries(inc)) { if (r.src === "ready") { if (o[id]) o[id] = { ...o[id], st: { ...(o[id].st || {}), ...(r.st || {}) } }; else ctx.lostReady = (ctx.lostReady || 0) + 1; } else o[id] = r; }
      return o;
    }
    return inc;
  }

  async function running() {
    const [a, e, l, s] = await Promise.all(["applyState", "outreachState:email", "outreachState:li", "searchState"].map((k) => HA.store.get(k, null)));
    const out = []; if (a?.running) out.push("التقديم"); if (e?.running || l?.running) out.push("مراسلة المسؤولين"); if (s?.running) out.push("البحث");
    return out;
  }

  /* env must come from validate(). mode: "merge" | "replace". */
  async function restore(env, { mode = "merge" } = {}) {
    if (!["merge", "replace"].includes(mode)) throw new Error("طريقة استعادة غير معروفة.");
    const busy = await running(); if (busy.length) throw new Error(`أوقف ${busy.join(" و")} أولاً ثم أعد الاستيراد (عشان ما يتعارض مع التقديم التلقائي).`);
    const inc = env.data, keys = Object.keys(inc).filter((k) => !isDocBlob(k));
    const cur = await ext.storage.local.get(null), ctx = {}, write = {}, remove = [];
    for (const k of keys) {
      const v = mode === "merge" ? mergeKey(k, clone(cur[k]), clone(inc[k]), ctx) : replaceKey(k, clone(cur[k]), clone(inc[k]), ctx);
      if (v !== undefined) write[k] = v;
    }
    /* document files follow the documents list */
    if ("docs" in write) {
      const ids = new Set(write.docs.map((d) => String(d.id)));
      for (const id of ids) { const bk = "docb:" + id; if (bk in inc && (mode === "replace" || !(bk in cur))) write[bk] = inc[bk]; }
      if (mode === "replace") for (const k of Object.keys(cur)) if (isDocBlob(k) && !ids.has(k.slice(5))) remove.push(k);
      write.docs = write.docs.filter((d) => d.noFile || ("docb:" + d.id) in write || ("docb:" + d.id) in cur);
    }
    /* undo point: only what we are about to touch (kept until the next restore) */
    const prev = {}, absent = [];
    for (const k of [...Object.keys(write), ...remove]) { if (k in cur) prev[k] = cur[k]; else absent.push(k); }
    await ext.storage.local.set({ [UNDO]: { at: Date.now(), mode, prev, absent } });
    try {
      await ext.storage.local.set(write);
      if (remove.length) await ext.storage.local.remove(remove);
    } catch (e) {                                   // something went wrong halfway: put everything back
      await ext.storage.local.set(prev).catch(() => {}); if (absent.length) await ext.storage.local.remove(absent).catch(() => {});
      throw new Error("تعذّر حفظ النسخة، رجّعنا بياناتك كما كانت: " + String(e.message || e).slice(0, 100));
    }
    return { mode, written: Object.keys(write).filter((k) => !isDocBlob(k)).map((k) => LABEL[k]).filter(Boolean), skippedBundled: ctx.lostReady || 0 };
  }
  async function undoInfo() { const u = await HA.store.get(UNDO, null); return u ? { at: u.at, mode: u.mode, keys: Object.keys(u.prev).length + u.absent.length } : null; }
  async function undo() {
    const busy = await running(); if (busy.length) throw new Error(`أوقف ${busy.join(" و")} أولاً.`);
    const u = await HA.store.get(UNDO, null); if (!u) throw new Error("ما فيه استعادة نتراجع عنها.");
    await ext.storage.local.set(u.prev); if (u.absent.length) await ext.storage.local.remove(u.absent);
    await ext.storage.local.remove(UNDO); return { keys: Object.keys(u.prev).length + u.absent.length };
  }

  HA.backup = { FORMAT, VERSION, KNOWN, collect, validate, restore, undo, undoInfo, isDataKey, running };
})(globalThis);
