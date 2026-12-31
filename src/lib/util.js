/* مساعد التوظيف — shared helpers (classic script; works in pages, service worker, Firefox event page, content scripts). */
(function (g) {
  const HA = (g.HA = g.HA || {});
  const ext = g.browser ?? g.chrome;
  HA.ext = ext;
  // Simulation quotas are by path; workers and login checks remain per platform.
  HA.liKind = (label, href = '') => {
    const s = String(label || '').replace(/[\u200b-\u200f]/g,'').replace(/\s+/g,' ').trim();
    if (/filter|فلتر|تصفية/i.test(s) || /[?&]f_AL=|\/jobs\/search/i.test(href)) return null;
    if (/^easy apply\b|^(?:ال)?تقديم (?:ال)?(?:سهل|سريع)/i.test(s) || /[?&]openSDUIApplyFlow=true/i.test(href)) return 'easy';
    if (/^apply(?:$| (?:now|on|at|to)\b)|^(?:ال)?تقديم(?:$| على موقع)|^التقدم على موقع/i.test(s)) return 'external';
    return null;
  };
  HA.simGroup = (job, observed) => {
    if (job.source !== 'linkedin') return job.source;
    if (observed === 'easy') return 'liEasy';
    if (observed === 'external') return 'liExternal';
    if (job.liPath === 'external') return 'liExternal';
    return job.liPath === 'easy' || job.easyApply === true ? 'liEasy' : 'linkedin';
  };
  /* search cards rarely say which kind a job is; the public posting page does: its apply control is «onsite» (Easy Apply) or «offsite» (the company's site) */
  HA.liPathOf = (html) => {
    const on = /apply-link-onsite/.test(html || ''), off = /apply-link-offsite/.test(html || '');
    return on === off ? null : on ? 'easy' : 'external';
  };
  /* the title, company and place written on the public posting page */
  HA.liInfo = (html) => {
    const ent = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", '#x27': "'", nbsp: ' ' };
    const get = (rx) => ((rx.exec(html || '') || [])[1] || '').replace(/<[^>]*>/g, ' ').replace(/&(#?\w+);/g, (m, k) => ent[k.toLowerCase()] ?? m).replace(/\s+/g, ' ').trim().slice(0, 160);
    return { title: get(/topcard__title[^>]*>([^<]+)/), company: get(/topcard__org-name-link[^>]*>([^<]+)/), location: get(/topcard__flavor--bullet[^>]*>([^<]+)/) };
  };
  /* finds the type of saved LinkedIn jobs, in the pool's order, only until both quotas are full; at most `max` pages, and it stops after 4 failures in a row */
  HA.liResolve = async (pool, limit, read, { external = true, max = 40 } = {}) => {
    const have = { easy: 0, external: external ? 0 : limit }, found = {}, unknown = [];
    for (const j of pool) { const k = HA.simGroup(j); if (k === 'liEasy') have.easy++; else if (k === 'liExternal') have.external++; else if (k === 'linkedin') unknown.push(j); }
    let asked = 0, bad = 0;
    for (const j of unknown) {
      if ((have.easy >= limit && have.external >= limit) || asked >= max || bad >= 4) break;
      const id = (/\/jobs\/view\/(?:[^/?#]*-)?(\d{8,})/.exec(j.url || '') || [])[1]; if (!id) continue;
      asked++;
      try { const p = HA.liPathOf(await read(id)); bad = 0; if (p) { found[j.id] = p; have[p]++; } } catch { bad++; }
    }
    return found;
  };
  HA.simPick = (pool, limit, external = true) => {
    const counts = new Map();
    return pool.filter(job => {
      const key = HA.simGroup(job), n = counts.get(key) || 0;
      if (key === 'linkedin' || (!external && key === 'liExternal') || n >= limit) return false;
      counts.set(key, n + 1);
      return true;
    });
  };

  /* «لمست الماوس أو الكيبورد»: whatever the automation is about to do on a page waits until the person has been still for a while —
     5 seconds when he asked for «بدون تدخل», 15 seconds with «مع تدخل وتعديل». Only real input counts (a script click is not trusted). */
  HA.userGate = (() => {
    if (typeof document === "undefined" || typeof addEventListener !== "function") return { wait: async () => {}, secs: async () => 0 };
    let last = 0, note = null;
    const bump = (e) => { if (e.isTrusted) last = Date.now(); };
    for (const ev of ["mousemove", "mousedown", "keydown", "wheel", "touchstart", "touchmove"]) addEventListener(ev, bump, { capture: true, passive: true });
    const secs = async () => { try { const s = (await HA.store.get("settings", {})).auto || {}; return s.runMode === "assist" ? 15 : 5; } catch { return 5; } };
    const show = (t) => {
      try {
        if (!note) { note = document.createElement("div"); note.id = "ha-pause"; note.setAttribute("role", "status"); note.style.cssText = "all:initial;position:fixed;bottom:16px;right:16px;z-index:2147483647;background:#92400e;color:#fff;font:600 13px/1.5 Tahoma,Arial,sans-serif;padding:8px 14px;border-radius:10px;direction:rtl;box-shadow:0 4px 14px rgba(0,0,0,.3)"; (document.documentElement || document.body).append(note); }
        note.textContent = t;
      } catch { /* */ }
    };
    const hide = () => { try { note?.remove(); } catch { /* */ } note = null; };
    return {
      secs,
      async wait() {
        const n = await secs(); let shown = false;
        for (;;) {
          const left = n * 1000 - (Date.now() - last);
          if (left <= 0) break;
          shown = true; show(`⏸ لمست الصفحة — الأتمتة تنتظر ${Math.ceil(left / 1000)} ثانية بعد آخر حركة منك`);
          await new Promise((r) => setTimeout(r, Math.min(left, 500)));
        }
        if (shown) hide();
      },
    };
  })();
  HA.sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  HA.uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  HA.hash = (s) => { let h = 5381; s = String(s); for (let i = 0; i < s.length; i++) h = ((h << 5) + h) ^ s.charCodeAt(i); return (h >>> 0).toString(36); };

  /* ---- storage (chrome.storage.local, promise style in Chrome MV3 and Firefox) ---- */
  HA.store = {
    async get(key, def) { const o = await ext.storage.local.get(key); return o[key] === undefined ? def : o[key]; },
    async set(key, val) { await ext.storage.local.set({ [key]: val }); return val; },
    /* read-modify-write, one at a time per key: several lanes (applications, e-mails, LinkedIn…) can now work at the same time without overwriting each other */
    patch(key, fn, def = {}) {
      const L = (HA.store._locks ||= {}), run = (L[key] || Promise.resolve()).then(async () => { const cur = await HA.store.get(key, def); const next = (await fn(structuredClone(cur))) ?? cur; await HA.store.set(key, next); return next; });
      L[key] = run.catch(() => {});
      return run;
    },
    async remove(key) { await ext.storage.local.remove(key); },
  };


  /* education levels. alts: first = English label, last = Arabic label (forms with options match any of them) */
  HA.EDU = [
    { id: "secondary", ar: "ثانوي", en: "High School", alts: ["High School", "Secondary School", "Secondary", "الثانوية العامة", "ثانوي"] },
    { id: "diploma", ar: "دبلوم", en: "Diploma", alts: ["Diploma", "Associate Degree", "دبلوم"] },
    { id: "bachelor", ar: "بكالوريوس", en: "Bachelor's Degree", alts: ["Bachelor's Degree", "Bachelor", "Bachelors", "BSc", "بكالوريوس", "بكالريوس", "ليسانس"] },
    { id: "master", ar: "ماجستير", en: "Master's Degree", alts: ["Master's Degree", "Master", "Masters", "MSc", "ماجستير"] },
    { id: "phd", ar: "دكتوراه", en: "Doctorate (PhD)", alts: ["Doctorate (PhD)", "Doctorate", "PhD", "Doctoral", "دكتوراه"] },
  ];
  /* extra documents the person can attach later (never national ID / passport) */
  HA.DOC_KINDS = [["grad", "وثيقة تخرج"], ["transcript", "السجل الأكاديمي"], ["cert", "شهادة / دورة"], ["exp", "شهادة خبرة"], ["lang", "شهادة لغة"], ["license", "رخصة مهنية"]];

  /* saved answers used by the apply engine; "A|B" = alternatives (English|Arabic) */
  HA.ANSWER_DEFAULTS = { yearsExp: "0", salary: "", notice: "Immediately|فوراً", relocate: "Yes|نعم", authorized: "Yes|نعم", sponsorship: "No|لا", nationality: "Saudi|سعودي", linkedin: "", birthDate: "", birthPlace: "", gender: "", maritalStatus: "", custom: [] };
  /* only what the person confirmed (lib/facts.js): starting values he never touched and answers an AI wrote are left out */
  HA.getAnswers = async () => HA.facts.confirmed((await HA.store.get("settings", {})).answers);
  /* a saved answer fits a question when its words are in it — the same question worded a little differently (other job, other site, a number that changed) still matches */
  const QSTOP = new Set(["the", "and", "you", "your", "are", "for", "with", "have", "has", "that", "this", "what", "please", "will", "can", "any", "how", "many", "does", "did", "was", "were", "from", "into", "our", "هل", "ما", "هو", "هي", "في", "من", "على", "الي", "التي", "الذي", "انت", "لديك", "لدي", "عن"]);
  HA.qWords = (s) => [...new Set(HA.norm(String(s || "")).replace(/\d[\d,.]*/g, " ").replace(/[^a-z\u0621-\u064a\s]/g, " ").split(/\s+/).filter((w) => w.length >= 3 && !QSTOP.has(w)))];
  /* an answer saved for a one-to-three-word question («Country», «Degree») belongs to a question about as short: «… within the 4th civil degree …» got «Bachelor's Degree»
     and «Mobile Number (with Country code)» got «Saudi Arabia». `label` = the visible question only, without the field's technical names */
  HA.keyFits = (k, label) => {
    const kw = [...new Set(HA.qWords(k))], lw = [...new Set(HA.qWords(label))]; if (!kw.length || kw.length > 3) return true;
    const PH = /phone|mobile|جوال|هاتف|موبايل/; if (PH.test(HA.norm(label)) && !PH.test(HA.norm(k))) return false;
    return lw.length <= kw.length + 3;
  };
  HA.matchAnswer = (q, list, label = q, company = "") => {
    const lw = HA.qWords(q); if (!lw.length) return null; let best = null, bs = 0;
    for (const c of list || []) {
      if (!c || !c.k || !c.a || !HA.keyFits(c.k, label) || (HA.facts && !HA.facts.usable(c, label || q, company))) continue; const kw = HA.qWords(c.k); if (!kw.length) continue;
      const inter = kw.filter((w) => lw.includes(w)).length, cont = inter / kw.length, jac = inter / (kw.length + lw.length - inter);
      const sc = kw.length <= 3 ? (cont === 1 ? 1 : 0) : (jac >= 0.7 ? jac : cont >= 0.9 && kw.length >= 4 ? cont * 0.8 : 0);
      const w = sc + (c.ai ? 0 : 0.001);                          // the person's own answer wins a tie
      if (sc > 0 && w > bs) { bs = w; best = c; }
    }
    return best;
  };
  /* questions the AI must never answer (and a script never guesses): the person answers them himself */
  HA.SENSITIVE_Q = /convict|criminal|arrest|felony|offen[cs]e|جريم|سوابق|محكوم|disab|handicap|اعاق|race|ethnic|gender|\bsex\b|religio|veteran|pregnan|marital|health|medical|medication|illness|visa status|immigra|passport|national id|\bssn\b|social security|bank|iban|credit|salary history|previous salary|current salary|last salary|references?\b|referee|consent|i agree|certify|declare|acknowledg|terms|privacy|gdpr|signature|sign here|الراتب الحالي|الراتب السابق|اقر|أقر|اوافق|أوافق|الشروط|الخصوصيه/i;
  /* a platform is on for applying when the person chose it (goals.platforms) unless they switched it explicitly in the side panel; Gmail is on only when the person connected it (or switched it on) */
  /* his mailbox is read only after he switched one of the two Gmail options on */
  HA.gmailOn = async () => { const s = await HA.store.get("settings", {}); return s.agent?.gmailCodes === true || s.mailWatch === true; };
  HA.applySettings = async () => {
    const a = (await HA.store.get("settings", {})).apply || {}, g = await HA.store.get("goals", null), chosen = Array.isArray(g?.platforms) ? g.platforms : [];
    const def = Object.fromEntries(["linkedin", "bayt", "jadarat", "gulftalent", "naukrigulf", "indeed", "awamir", "ejob3"].map((id) => [id, chosen.includes(id)]));
    /* Gmail is on only when it is connected (and the person hasn't switched it off); never "on" for an account that was never linked */
    const gm = (await HA.gmailOn()) && HA.gmail?.status ? await HA.gmail.status().catch(() => null) : null;
    return { preferEmail: true, dailyCap: 3, hourlyCap: 0, delayMode: "auto", delayMin: 20, delayMax: 55, emailMode: "review", ...a, enabled: { ...def, gmail: !!gm?.connected, ...(a.enabled || {}) } };
  };

  /* the sites that are really ON: chosen in the goals AND not switched off in «حساباتي والتقديم» — search, the jobs list and apply all use this one answer */
  /* the person switched sites ON in «حساباتي والتقديم» but never ticked them in the goals: those switched-on sites are the platforms to search (a site that is off is never turned on here) */
  HA.ensurePlatforms = async () => {
    const g = (await HA.store.get("goals", null)) || { tracks: [], titles: [], titlesAll: false, places: [], customPlaces: [], placesAll: false, platforms: [], workModes: [], exclude: [] };
    if (Array.isArray(g.platforms) && g.platforms.length) return g.platforms;
    const ap = await HA.applySettings(), ids = (HA.PLATFORMS || []).map((p) => p.id).filter((id) => ap.enabled?.[id] === true);
    if (ids.length) await HA.store.set("goals", { ...g, platforms: ids });
    return ids;
  };
  HA.activePlatforms = (goals, ap) => (Array.isArray(goals?.platforms) ? goals.platforms : []).filter((id) => ap?.enabled?.[id] !== false);

  /* ---- assistant / activity log (shown in Settings) ---- */
  let logQ = Promise.resolve();
  HA.log = (type, data = {}) => {
    logQ = logQ.then(async () => {
      const l = await HA.store.get("log", []);
      l.push({ t: Date.now(), type, ...data });
      await HA.store.set("log", l.slice(-150));
    }).catch(() => {});
    return logQ;
  };

  /* ---- Arabic-aware text normalisation ---- */
  const AR_D = "٠١٢٣٤٥٦٧٨٩", FA_D = "۰۱۲۳۴۵۶۷۸۹";
  /* a line on the live card (#ha-feed) of an automation page — does nothing on pages the person browses normally */
  HA.feedPush = (text, key) => {
    try {
      const f = document.getElementById("ha-feed"); if (!f || !document.getElementById("ha-auto-banner") || !text) return;
      const rows = [...f.children].slice(1), last = rows[rows.length - 1];
      const hh = new Date().toTimeString().slice(0, 8), t = `${hh}  ${String(text).slice(0, 110)}`;
      if (key && last && last.dataset.key === key) { last.textContent = t; return; }
      if (last) { last.style.fontWeight = "500"; last.style.opacity = ".82"; last.style.color = ""; }
      const d = document.createElement("div"); d.dataset.key = key || ""; d.style.cssText = "display:block;margin:1px 0;font-weight:700;color:#fff"; d.textContent = t; f.appendChild(d);
      while (f.children.length > 8) f.removeChild(f.children[1]);
    } catch { /* */ }
  };

  HA.normDigits = (s) => String(s || "").replace(/[٠-٩]/g, (d) => AR_D.indexOf(d)).replace(/[۰-۹]/g, (d) => FA_D.indexOf(d));
  HA.norm = (s) => HA.normDigits(s).toLowerCase()
    .replace(/[ً-ٰٟـ]/g, "")
    .replace(/[إأآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/ؤ/g, "و").replace(/ئ/g, "ي");
  HA.stem = (w) => {
    w = HA.norm(w);
    for (const p of ["وبال", "وال", "بال", "كال", "فال", "لل", "ال"]) if (w.startsWith(p) && w.length - p.length >= 3) return w.slice(p.length);
    if (w[0] === "و" && w.length >= 5) return w.slice(1);
    return w;
  };
  const TOKEN = /[\p{L}\p{M}][\p{L}\p{M}\p{N}+#.\-]{1,}/gu;
  HA.tokenPairs = (s) => (String(s || "").match(TOKEN) || []).map((w) => w.replace(/^[.\-]+|[.\-]+$/g, "")).filter((w) => w.length > 1).map((w) => ({ orig: w, key: HA.stem(w) }));
  HA.tokens = (s) => HA.tokenPairs(s).map((x) => x.key);
  HA.isArabic = (s) => { s = String(s || ""); const a = (s.match(/[؀-ۿ]/g) || []).length, l = (s.match(/[A-Za-z]/g) || []).length; return a > l; };

  HA.EMAIL_RE = /[a-z0-9._%+\-]+@[a-z0-9\-]+(?:\.[a-z0-9\-]+)*\.[a-z]{2,}/gi;
  HA.findEmails = (text) => {
    const bad = /(no-?reply|donotreply|noreply|example\.com|sentry|wixpress|@(linkedin|bayt|jadarat|facebook|google|gstatic)\.)/i;
    return [...new Set((String(text || "").match(HA.EMAIL_RE) || []).map((e) => e.toLowerCase()).filter((e) => !bad.test(e)))];
  };

  /* an announcement's apply link: named as one, or an address that looks like one, or the only outside link there is. Several unknown links = none is guessed (a news link was taken once) */
  HA.APPLY_LINK = /رابط التقديم|التقديم عبر|للتقديم|قدم|سجل (هنا|الان|الآن)|للتسجيل|التسجيل (عبر|من)|apply|register here/i;
  HA.onlyApplyLink = (urls) => { const u = [...new Set(urls)], good = u.filter((x) => /career|jobs?\b|recruit|apply|vacanc|talent|hiring|employment|tawdif|tawtheef|workday|taleo|successfactors|greenhouse|lever\.co/i.test(x)); return good.length === 1 ? good[0] : u.length === 1 ? u[0] : ""; };
  HA.canonUrl = (u) => { try { const x = new URL(u), li = /(^|\.)linkedin\.com$/i.test(x.hostname) && x.searchParams.get("currentJobId"); if (/^\d{6,}$/.test(li || "")) return `https://www.linkedin.com/jobs/view/${li}`; const hk = /^#ha-j=/.test(x.hash) ? x.hash : ""; x.hash = ""; for (const k of [...x.searchParams.keys()]) if (/^(utm_|trk|refid|trackingid|position|pagenum|origin|eBP|lipi|currentjobid|alternatechannel|refId)/i.test(k)) x.searchParams.delete(k); return x.origin + x.pathname.replace(/\/+$/, "") + (x.search || "") + hk; } catch { return String(u || ""); } };

  HA.toB64 = (u8) => { let s = ""; const C = 0x8000; for (let i = 0; i < u8.length; i += C) s += String.fromCharCode.apply(null, u8.subarray(i, i + C)); return btoa(s); };
  HA.fromB64 = (b64) => { const s = atob(b64), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; };
  HA.utf8b64 = (str) => HA.toB64(new TextEncoder().encode(str));
  HA.b64url = (u8) => HA.toB64(u8).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

  /* ---- theme: «auto» (follows the system), «light» or «dark» — settings.ui.theme. The extension pages set data-theme on <html> (app.css reads it);
     the panels drawn on job sites ask HA.theme.isDark() and pick their colours from HA.theme.pal(). ---- */
  HA.theme = {
    MODES: ["auto", "light", "dark"],
    of: (s) => (["light", "dark"].includes(s?.ui?.theme) ? s.ui.theme : "auto"),
    mode: async () => HA.theme.of(await HA.store.get("settings", {})),
    set: (mode) => HA.store.patch("settings", (s) => { s.ui = { ...(s.ui || {}), theme: HA.theme.MODES.includes(mode) ? mode : "auto" }; return s; }, {}),
    dark: (mode) => mode === "dark" || (mode === "auto" && !!g.matchMedia?.("(prefers-color-scheme: dark)").matches),
    isDark: async () => HA.theme.dark(await HA.theme.mode().catch(() => "auto")),
    apply(mode) {
      const el = g.document?.documentElement; if (!el) return;
      if (mode === "light" || mode === "dark") el.setAttribute("data-theme", mode); else el.removeAttribute("data-theme");
      try { g.localStorage.setItem("ha-theme", mode); } catch { /* */ }
    },
    /* the same colours as app.css, for panels inside job-site pages (no app.css there) */
    pal: (dark) => (dark
      ? { bg: "#16201d", ink: "#eaf1ee", mute: "#9fb1aa", line: "#33443e", field: "#111a17", brand: "#2bb98a", brandInk: "#04281d", good: "#6fe0b0", goodBg: "#12392a", maybe: "#f2cf7a", maybeBg: "#3a2e0e", weak: "#ff9d8c", weakBg: "#43201a" }
      : { bg: "#ffffff", ink: "#14201c", mute: "#5b6b66", line: "#cdd8d3", field: "#f8faf9", brand: "#0b6b4f", brandInk: "#ffffff", good: "#0a6a43", goodBg: "#d9f3e6", maybe: "#7a5600", maybeBg: "#fdf0cf", weak: "#9a2a18", weakBg: "#fbdcd6" }),
  };
  /* the extension's own pages: the last choice at once (no flash), then the saved one, and every change after */
  if (g.document && /^(chrome|moz|safari-web)-extension:$/.test(g.location?.protocol || "")) {
    try { HA.theme.apply(g.localStorage.getItem("ha-theme") || "auto"); } catch { /* */ }
    HA.theme.mode().then(HA.theme.apply).catch(() => {});
    try { ext.storage.onChanged.addListener((c, area) => { if (area === "local" && c.settings) HA.theme.apply(HA.theme.of(c.settings.newValue)); }); } catch { /* */ }
  }
})(globalThis);
