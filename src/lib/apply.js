/* Apply engine (content-script side). Runs ONE application on the page the background opened for it.
   Task-driven: the background stores `applyTask` for a tab; this script picks it up on every page load of that tab (so flows that
   navigate keep going), performs what the current page needs, and writes a result. It only reports "submitted" when it saw positive
   evidence; anything it cannot answer or confirm is handed back to the person as "needs you" — it never guesses answers,
   never enters passwords / OTP / ID numbers, never ticks consent boxes, and stops at captchas.
   Selectors for LinkedIn Easy Apply, Bayt and Jadarat apply flows are written from their public structure and are text/aria based. */
(function (g) {
  const HA = g.HA, ext = HA.ext;
  const T = (e) => (e?.innerText || e?.textContent || "").replace(/\s+/g, " ").trim();
  const vis = (e) => HA.autofill.vis(e);
  const SUCCESS = /(application (?:was )?(?:sent|submitted)|your application (?:was|has been) (?:sent|submitted)|successfully (?:applied|submitted)|thank you for applying|you(?:'|’)?ve applied|تم (?:التقديم|تقديم|إرسال|ارسال)|تقدمت بنجاح|شكرا لتقديمك|شكراً لتقديمك|تم تقديم طلبك)/i;
  const ALREADY = /(already applied|you(?:'|’)?ve already applied|applied (?:\d|on|today|yesterday|just)|تم التقديم مسبق|سبق وأن قدمت|سبق و قدمت|قدمت مسبق|تم التقديم على هذه الوظيفة)/i;
  const CLOSED = { test: (t) => HA.applyClosed(t) };     /* lib/guard.js: a closing-DATE label is not «closed» */
  const WALL = /(i'?m not a robot|verify you'?re human|security verification|let'?s do a quick security check|التحقق الأمني|لست روبوت)/i;

  const waitFor = async (fn, ms = 8000, step = 250) => { const t0 = Date.now(); for (;;) { let v; try { v = fn(); } catch { v = null; } if (v) return v; if (Date.now() - t0 > ms) return null; await HA.sleep(step); } };
  const BTN = "button, a[role=button], [role=button], a.btn, a[class*=btn], a[class*=button], a[href*=\"openSDUIApplyFlow\"], input[type=submit], input[type=button]";
  const findBtn = (root, re, opts = {}) => deepAll(BTN, root).filter((e) => vis(e) && !e.disabled && e.getAttribute("aria-disabled") !== "true")
    .find((e) => re.test(`${T(e)} ${e.getAttribute("aria-label") || ""} ${e.value || ""}`) && !(opts.not && opts.not.test(`${T(e)} ${e.getAttribute("aria-label") || ""}`)));
  const click = (e) => { e.scrollIntoView?.({ block: "center" }); e.click(); };
  const gclick = async (e) => { await HA.userGate.wait(); click(e); };       // waits while the person is touching the page
  const captcha = () => !!document.querySelector('iframe[src*="recaptcha"], iframe[src*="hcaptcha"], iframe[src*="captcha"], [class*="captcha" i]:not(script)') || WALL.test(document.body.innerText.slice(0, 3000));

  /* LinkedIn's newer layout draws its pop-ups (the Easy Apply form among them) inside a SHADOW ROOT (#interop-outlet) — document.querySelector can't see in there.
     These helpers look in the page AND in every open shadow root. */
  const shadowHosts = () => { const out = []; const seen = new Set(); const add = (e) => { if (e && e.shadowRoot && !/^ha-/.test(e.id || "") && !seen.has(e)) { seen.add(e); out.push(e); } };
    add(document.getElementById("interop-outlet")); for (const e of document.querySelectorAll('[data-testid*="shadow" i], [id*="interop" i]')) add(e);
    if (!out.length && /linkedin\.com$/.test(location.hostname)) for (const e of document.querySelectorAll("div, section, aside")) add(e);   // none of the known hosts: scan (LinkedIn only)
    return out; };
  const deepAll = (sel, root = document, depth = 0) => { let out = [...root.querySelectorAll(sel)];
    for (const h of (root === document ? shadowHosts() : [...root.querySelectorAll("*")].filter((e) => e.shadowRoot))) out = out.concat(deepAll(sel, h.shadowRoot, depth));
    if (depth < 2) for (const f of root.querySelectorAll("iframe")) { let d = null; try { d = f.contentDocument; } catch { /* other origin */ } if (d && d.documentElement) out = out.concat(deepAll(sel, d, depth + 1)); }      // a same-origin frame (LinkedIn draws some pop-ups in one)
    return out; };
  /* controls that mean the form has really loaded: fields, or a real action button — NOT the «Dismiss / Close» that a still-empty pop-up already shows */
  const CLOSEY = /^(dismiss|close|x|✕|إغلاق|اغلاق)$/i;
  const realControls = (r) => deepAll("input:not([type=hidden]), select, textarea", r).filter(vis).length + deepAll("button, [role=button], a[role=button]", r).filter((b) => vis(b) && !CLOSEY.test(T(b)) && !CLOSEY.test((b.getAttribute("aria-label") || "").trim()) && !/dismiss|close/i.test(b.getAttribute("aria-label") || "")).length;
  /* a click the page cannot tell from a real one: the browser itself presses the mouse at the element's centre (needs the optional «debugger» permission; the browser shows its own «debugging» bar while it happens) */
  async function trustedClick(el) {
    try {
      el.scrollIntoView?.({ block: "center" }); await HA.sleep(350);
      const r = el.getBoundingClientRect(); let x = r.left + r.width / 2, y = r.top + r.height / 2, w = el.ownerDocument.defaultView;
      while (w && w.frameElement) { const fr = w.frameElement.getBoundingClientRect(); x += fr.left; y += fr.top; w = w.parent; }
      return await ext.runtime.sendMessage({ type: "apply:trustedClick", x: Math.round(x), y: Math.round(y) });
    } catch (e) { return { ok: false, why: String(e.message || e) }; }
  }
  HA.trustedClick = trustedClick;
  const deepOne = (sel) => deepAll(sel)[0] || null;
  const allText = () => { let t = document.body.innerText || ""; for (const h of shadowHosts()) t += " " + (h.shadowRoot.textContent || ""); return t; };

  /* the green bar on the page shows, under the job name, what is happening right now */
  const live = (m) => { try { const b = document.getElementById("ha-auto-banner"); if (!b) return; let l = b.querySelector("#ha-live"); if (!l) { l = document.createElement("div"); l.id = "ha-live"; l.style.cssText = "display:block;font-weight:400;font-size:12px;opacity:.92"; b.appendChild(l); } l.textContent = "⟵ " + String(m).slice(0, 110); } catch { /* */ } try { HA.feedPush?.(String(m).slice(0, 100)); } catch { /* */ } };

  /* ---------- «does my CV meet what the job asks?» — read from the job page itself, rules only (no AI): years, degree, required certificates, key skills ---------- */
  const SKILLS = ["python", "java", "javascript", "typescript", "c++", "c#", "sql", "mysql", "postgresql", "oracle", "mongodb", "aws", "azure", "gcp", "docker", "kubernetes", "linux", "windows server", "active directory", "networking", "tcp/ip", "firewall", "fortinet", "palo alto", "cisco", "siem", "splunk", "qradar", "incident response", "penetration testing", "vulnerability", "nessus", "wireshark", "iso 27001", "nist", "risk assessment", "devops", "terraform", "ansible", "ci/cd", "git", "react", "angular", "node.js", "php", "laravel", "django", ".net", "spring", "machine learning", "data analysis", "power bi", "tableau", "excel", "sap", "erp", "autocad", "revit", "primavera", "etabs", "staad", "matlab", "solidworks", "plc", "scada", "ifrs", "quickbooks", "payroll", "recruitment", "salesforce", "crm", "seo", "photoshop", "illustrator", "figma", "scrum", "agile", "jira", "itil", "project management", "autodesk", "hvac", "primavera p6", "ms project", "sap fico", "odoo"];
  const CERTS = ["pmp", "cissp", "cisa", "cism", "ceh", "oscp", "ccna", "ccnp", "ccie", "security+", "itil", "prince2", "socpa", "acca", "cpa", "cma", "cfa", "scfhs", "cisco certified", "pmi-acp", "six sigma"];
  const EDU_RANK = { secondary: 0, diploma: 1, bachelor: 2, master: 3, phd: 4 };
  const hasTerm = (text, t) => { const e = t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); return new RegExp("(^|[^a-z0-9+#.])" + e + "($|[^a-z0-9+#])", "i").test(text); };
  function reqCheck(descRaw, cvRaw, profile, answers) {
    const desc = String(descRaw || "").toLowerCase(), cv = String(cvRaw || "").toLowerCase();
    if (desc.length < 150 || cv.length < 80) return { ok: true, skipped: true, issues: [], missing: [], coverage: null };
    const issues = [], missing = [];
    const sents = desc.split(/[\n.•·;]+/).map((x) => x.trim()).filter(Boolean);
    const MUST = /(required|must|mandatory|minimum|essential|يشترط|مطلوب|لازم|إلزامي|الزامي)/i, SOFT = /(preferred|plus|advantage|nice to have|desirable|bonus|مفضل|ميزة|يفضل)/i;
    /* years of experience asked (the lowest number of each mention; the highest of those) */
    let need = 0;
    for (const m of desc.matchAll(/(\d{1,2})\s*(?:\+|plus)?\s*(?:-|–|to)?\s*(\d{1,2})?\s*\+?\s*(?:years?|yrs?|سنوات|سنه|سنين)\b[^.\n]{0,45}?(?:experience|exp\b|خبر)|(?:experience|خبر)[^.\n]{0,40}?(\d{1,2})\s*\+?\s*(?:years?|yrs?|سنوات|سنه)/g)) {
      const n = +(m[1] || m[3]); if (n && n <= 20) need = Math.max(need, n);
    }
    const have = parseFloat(String(answers?.yearsExp ?? "").replace(/[^\d.]/g, ""));
    if (need && Number.isFinite(have) && need > have + 1) { issues.push(`يطلب ${need} سنوات خبرة وسيرتك ${have}`); missing.push(`${need}+ سنوات خبرة`); }
    /* degree */
    const rank = EDU_RANK[profile?.eduLevel];
    if (rank != null) {
      let req = -1;
      for (const x of sents) { if (!MUST.test(x) || SOFT.test(x)) continue; if (/(ph\.?d|doctorate|دكتوراه)/.test(x)) req = Math.max(req, 4); else if (/(master|msc|mba|ماجستير)/.test(x)) req = Math.max(req, 3); else if (/(bachelor|bsc|بكالوريوس|university degree|ليسانس)/.test(x)) req = Math.max(req, 2); }
      if (req > rank) { const nm = ["", "", "بكالوريوس", "ماجستير", "دكتوراه"][req]; issues.push(`يشترط ${nm} ومؤهلك أقل`); missing.push(nm); }
    }
    /* certificates that are asked as a must */
    for (const c of CERTS) { if (!hasTerm(desc, c) || hasTerm(cv, c)) continue; const asked = sents.some((x) => hasTerm(x, c) && MUST.test(x) && !SOFT.test(x)); if (asked) { issues.push(`شهادة ${c.toUpperCase()} مطلوبة وما هي في سيرتك`); missing.push(c.toUpperCase()); } }
    /* key skills: how many of the job's skills does the CV mention */
    const inJob = SKILLS.filter((t) => hasTerm(desc, t)), inCv = inJob.filter((t) => hasTerm(cv, t)), coverage = inJob.length >= 5 ? Math.round((inCv.length / inJob.length) * 100) : null;
    if (coverage != null && coverage < 30) { const miss = inJob.filter((t) => !inCv.includes(t)).slice(0, 5); issues.push(`سيرتك تغطي ${coverage}% فقط من مهارات الوظيفة (ينقص: ${miss.join("، ")})`); missing.push(...miss); }
    else if (coverage != null) missing.push(...inJob.filter((t) => !inCv.includes(t)).slice(0, 4));
    return { ok: !issues.length, issues, missing: [...new Set(missing)], coverage, yearsNeeded: need || null };
  }
  const jobText = () => { for (const sel of ["#job-details", ".jobs-description__content", ".jobs-box__html-content", '[class*="jobs-description"]', ".description__text", "article", "main"]) { const e = deepOne(sel); const t = e ? (e.innerText || e.textContent || "") : ""; if (t.length > 200) return t; } return ""; };

  /* Dev & Live Logs (lib/devlog.js): every step line, plus what each form step showed and what was typed into it */
  const DL = HA.devlog, SAFE_WHY = /^(captcha|login|cv_unverified)$/;
  const devStep = (task, m) => { const t = String(m); if (!DL || /^✍️/.test(t)) return; DL.apply(/captcha|تحقق بشري|خطأ|⚠|ما لقينا|ما انفتح|ما ظهر|رفض/.test(t) ? "warn" : /^(صفحة|🔎)/.test(t) ? "scan" : "info", t, { job: task.job?.title, url: location.href }); };
  const devSees = (root) => ({
    fields: deepAll("input:not([type=hidden]), select, textarea", root).filter(vis).slice(0, 30).map((e) => `${(e.getAttribute("aria-label") || e.labels?.[0]?.innerText || e.placeholder || e.name || "").replace(/\s+/g, " ").trim().slice(0, 50) || "?"} (${e.tagName === "INPUT" ? e.type || "text" : e.tagName.toLowerCase()}${e.required || e.getAttribute("aria-required") === "true" ? ", required" : ""})`),
    buttons: deepAll(BTN, root).filter(vis).map((e) => (T(e) || e.getAttribute("aria-label") || e.value || "").slice(0, 30)).filter(Boolean).slice(0, 12),
  });
  async function run(task) {
    const tr = []; const step = (m) => { tr.push(String(m).slice(0, 320)); if (tr.length > 60) tr.shift(); live(m); devStep(task, m); try { sessionStorage.setItem("haTrace", JSON.stringify({ id: task.taskId, tr })); } catch { /* */ } };
    try { const k = JSON.parse(sessionStorage.getItem("haTrace") || "null"); if (k && k.id === task.taskId && Array.isArray(k.tr)) { tr.push(...k.tr.slice(-40), "↻ كمّلنا بعد انتقال الصفحة"); } } catch { /* */ }     // a page that reloads (e.g. the direct apply link) keeps what was already done
    const need = (reason, extra = {}) => { DL?.[SAFE_WHY.test(reason) ? "safety" : "apply"]("warn", `needs you: ${reason}`, { job: task.job?.title, url: location.href, sees: extra.questions ? { questions: extra.questions.slice(0, 12).map((q) => q.q) } : null }); return { status: "needs_user", reason, ...extra, trace: tr }; };
    const done = (status, extra = {}) => ({ status, ...extra, trace: tr });
    try {
      const data = await ext.runtime.sendMessage({ type: "fill:data" });
      const o = { ...task, cvInfo: data.cvInfo || null, profile: data.profile, cvFile: data.cvFile, photoFile: data.photoFile, docs: data.docs || [], answers: data.answers || {}, cvText: data.cvText || "", jobText: data.jobText || "", reqCheck: data.reqCheck, reqStrict: data.reqStrict, aiForms: data.aiForms, reviewSecs: data.reviewSecs, liExternal: data.liExternal };
      if (!o.profile) return need("no_profile");
      /* the page is ready when it has something to press or fill — not a fixed pause (2.5 s at most, as before) */
      for (let w = 0; w < 10 && !(document.readyState === "complete" && document.querySelector("button, input:not([type=hidden]), select, textarea, [role=button]")); w++) await HA.sleep(250);
      step(`صفحة: ${location.hostname}${location.pathname.slice(0, 50)}`);
      if (captcha()) { step("اختبار تحقق (captcha)"); return need("captcha"); }
      const s = HA.sites.site();
      /* which CV goes with this application — said up front, kept in the record, and shown in the live bar */
      const ci = o.cvInfo || {}; o.cvUsed = { name: ci.name || "", tailored: !!ci.tailored, at: ci.at || null, attached: !!ci.has, site: "" };
      step(`🔎 بدأ الفحص — الوظيفة على ${s || location.hostname}`);
      step(ci.has ? `📄 السيرة المرسلة: «${ci.name || "بدون اسم"}» (${ci.tailored ? "نسخة معدّلة لهذي الوظيفة" : "سيرتك الأصلية بدون تعديل"})` : "⚠ ما فيه ملف سيرة محفوظ — التقديم بدون سيرة مرفقة");
      const wrap = async (pr) => { const r = await pr; if (r && typeof r === "object") { r.cvUsed = o.cvUsed; if (o.answerLog?.length) r.answers = o.answerLog.slice(0, 60); } return r; };
      if (s === "linkedin") return await wrap(linkedin(o, step, need, done));
      if (s === "bayt") return await wrap(bayt(o, step, need, done));
      if (s === "jadarat") return await wrap(jadarat(o, step, need, done));
      if (s === "gulftalent" || s === "naukrigulf" || s === "indeed") return await wrap(generic(o, step, need, done, s));
      return await wrap(external(o, step, need, done));
    } catch (e) { step("خطأ: " + String(e.message || e)); return done("failed", { reason: String(e.message || e).slice(0, 120) }); }
  }

  /* the last look before «Submit»: what we answered for THIS job, a countdown, and three buttons — send now / cancel / «I'll finish it myself». Nothing is sent while the person hovers the panel. */
  async function reviewGate(o, step) {
    const secs = Math.max(0, Math.min(120, Number(o.reviewSecs) || 0)); if (!secs) return "go";
    const list = o.answerLog || [], P = HA.theme.pal(await HA.theme.isDark().catch(() => true));       // the person's Light / Dark / Automatic choice
    return await new Promise((resolve) => {
      const box = document.createElement("div"); box.id = "ha-review"; box.setAttribute("dir", "rtl");
      box.style.cssText = `position:fixed;z-index:2147483647;top:12px;left:50%;transform:translateX(-50%);width:min(520px,94vw);max-height:80vh;overflow:auto;background:${P.bg};color:${P.ink};border:2px solid ${P.brand};border-radius:14px;padding:14px 16px;font:14px/1.6 system-ui,Segoe UI,Tahoma,sans-serif;box-shadow:0 10px 40px #0007`;
      const esc = (x) => String(x == null ? "" : x).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
      const rows = list.length ? list.map((a) => `<div style="margin:3px 0;border-bottom:1px dashed ${P.line};padding-bottom:3px"><div style="opacity:.8;font-size:12.5px">${esc(String(a.q).slice(0, 110))}</div><b>${esc(a.a)}</b> <span style="opacity:.6;font-size:11.5px">(${esc(a.src)})</span></div>`).join("") : '<div style="opacity:.75">ما فيه أسئلة إضافية — عبّينا بيانات الملف فقط.</div>';
      box.innerHTML = `<div style="font-weight:700;font-size:15px">قبل الإرسال — راجع تقديمك</div><div style="opacity:.85;font-size:12.5px">${esc(String(o.job?.title || "").slice(0, 70))}${o.cvUsed?.name ? " • السيرة: " + esc(o.cvUsed.name) : ""}</div><div style="margin:8px 0">${rows}</div><div id="ha-rv-t" style="margin:6px 0;color:${P.brand};font-weight:600"></div><div style="display:flex;gap:8px;flex-wrap:wrap"><button id="ha-rv-go" style="background:${P.brand};color:${P.brandInk};border:0;border-radius:9px;padding:8px 14px;font-weight:700;cursor:pointer">قدّم الحين</button><button id="ha-rv-edit" style="background:#e0a82b;color:#321;border:0;border-radius:9px;padding:8px 14px;font-weight:700;cursor:pointer">أوقف — أعدّل بنفسي</button><button id="ha-rv-no" style="background:#c0453a;color:#fff;border:0;border-radius:9px;padding:8px 14px;font-weight:700;cursor:pointer">إلغاء التقديم</button></div>`;
      document.documentElement.appendChild(box);
      let left = secs, paused = false, fin = false;
      const t = box.querySelector("#ha-rv-t"), paint = () => { t.textContent = paused ? "متوقف مؤقتاً لأنك على اللوحة — اضغط «قدّم الحين» لما تجهز" : `يُرسل تلقائياً بعد ${left} ث`; };
      const end = (v) => { if (fin) return; fin = true; clearInterval(iv); box.remove(); resolve(v); };
      box.addEventListener("mouseenter", () => { paused = true; paint(); }); box.addEventListener("mouseleave", () => { paused = false; paint(); });
      box.querySelector("#ha-rv-go").onclick = () => end("go"); box.querySelector("#ha-rv-no").onclick = () => end("cancel"); box.querySelector("#ha-rv-edit").onclick = () => end("edit");
      const iv = setInterval(() => { if (paused) return; left--; if (left <= 0) end("go"); else paint(); }, 1000); paint();
      step(`🧐 لوحة المراجعة قبل الإرسال (${secs} ث) — تقدر تلغي أو تعدّل بنفسك`);
    });
  }

  /* Dry-Run: everything up to the final button is done; that button is marked (the background draws the fx highlight on it), never pressed, and the tab stays open */
  /* stop on the final button and leave it to the person. mine = a normal run where the person chose to press it (LinkedIn with «أرسل الطلب عني» off); otherwise a diagnostics-page run */
  function pauseAtFinal(o, btn, step, done, mine) {
    let label = "";
    if (btn) { try { label = (T(btn) || btn.getAttribute("aria-label") || btn.value || "").slice(0, 40); btn.setAttribute("data-ha-final", "1"); btn.scrollIntoView?.({ block: "center" }); btn.style.outline = "3px solid #f59e0b"; btn.style.outlineOffset = "3px"; } catch { /* */ } }
    if (mine) {
      step(`✋ عبّينا كل شي ووقفنا عند زر «${label || "الإرسال"}» — في LinkedIn أنت تضغطه بنفسك`);
      DL?.safety("pause", "LinkedIn: the person presses the final submit", { job: o.job?.title, url: location.href, sees: { finalButton: label || "?" } });
      return done("needs_user", { reason: "final", keepOpen: true, paused: true, finalLabel: label });
    }
    step(`⏸ وضع التجربة (Dry-Run): وقفنا قبل زر «${label || "الإرسال"}» — ما انضغط، والصفحة مفتوحة لمراجعتك`);
    DL?.safety("pause", DL.PAUSE_MSG, { job: o.job?.title, url: location.href, sees: { finalButton: label || "?" } });
    return done("dry_run", { keepOpen: true, paused: true, finalLabel: label });
  }

  /* ---------- shared: walk a (possibly multi-step) form until it is submitted ---------- */
  async function walkForm(o, root, step, need, done, cfg) {
    let lastSig = ""; const nextHealed = new Set();
    for (let i = 0; i < cfg.maxSteps; i++) {
      const cur = cfg.root();
      if (cur) root = cur;
      if (!cur) { const ok = SUCCESS.test(allText()) || cfg.gone?.(); step(ok ? "اختفى النموذج مع علامة نجاح" : "اختفى النموذج بدون تأكيد"); return ok ? done("submitted") : need("unconfirmed"); }
      if (SUCCESS.test(T(root)) && !findBtn(root, cfg.next) && !findBtn(root, cfg.submit)) { step("رسالة نجاح داخل النموذج"); cfg.close?.(root); return done("submitted"); }
      { const safe = findBtn(root, /^continue applying$/i); if (safe && /safety|reminder/i.test(T(root).slice(0, 600)) && i < 12) { step("تنبيه أمان من لنكدن — نضغط «Continue applying»"); await gclick(safe); await HA.sleep(1500); continue; } }
      await waitFor(() => realControls(cfg.root() || root) > 0, 20000);         // a step that is still loading is not an empty step (a lone «Dismiss» button does not count)
      await HA.userGate.wait();
      const r = await HA.autofill.fillIn(root, { profile: o.profile, cvFile: o.cvFile, photoFile: o.photoFile, docs: o.docs, answers: o.answers, cvText: o.cvText, jobText: o.jobText, jobTitle: o.job?.title || "", note: (m) => step("💬 " + m), ...(cfg.fillOpts?.(root) || {}) });
      /* questions with no saved answer: the AI (when the person set an API key) answers them from the CV / profile ONLY — a fact it cannot find stays UNKNOWN and goes back to the person */
      if (r.unknown.length && o.aiForms !== false) {
        const ask = r.unknown.filter((u) => u.q && !HA.SENSITIVE_Q.test(u.q) && !/حقل حساس|موافقتك على شروط/.test(u.why || "")).map((u) => ({ q: u.q, options: u.options || [] }));
        if (ask.length) {
          step(`🤖 ${ask.length} سؤال بلا إجابة محفوظة — نسأل الذكاء الاصطناعي (من سيرتك فقط)…`);
          const ai = await HA.ext.runtime.sendMessage({ type: "ai:answers", questions: ask, jobTitle: o.job?.title || "" }).catch(() => null);
          if (ai?.answers?.length) {
            o.answers = { ...o.answers, custom: [...(o.answers?.custom || []), ...ai.answers.map((a) => ({ k: a.q, a: a.a, ai: true }))] };
            step("🤖 جاوب من سيرتك: " + ai.answers.map((a) => `«${String(a.q).slice(0, 40)}» ← ${String(a.a).slice(0, 30)}`).join(" • "));
            const r2 = await HA.autofill.fillIn(root, { profile: o.profile, cvFile: o.cvFile, photoFile: o.photoFile, docs: o.docs, answers: o.answers, cvText: o.cvText, jobText: o.jobText, jobTitle: o.job?.title || "", note: (m) => step("💬 " + m), upload: false, ...(cfg.fillOpts?.(root) || {}), });
            r.filled.push(...r2.filled); r.detail = [...(r.detail || []), ...(r2.detail || [])]; r.unknown = r2.unknown; r.stuck = [...(r.stuck || []), ...(r2.stuck || [])];
          } else if (ai && ai.why === "no_ai") step("ما فيه مفتاح API شغّال — نرجّع الأسئلة لك (أضف المفتاح من الإعدادات عشان يجاوب عنك)");
          else if (ai?.ok) step("الذكاء الاصطناعي ما لقى الجواب في سيرتك — يرجع لك السؤال بدل ما يخمّن");
        }
      }
      DL?.apply("scan", `form step ${i + 1}: what the page shows`, { job: o.job?.title, url: location.href, sees: devSees(root) });
      DL?.fill("fill", `form step ${i + 1}: filled ${r.filled.length}${r.unknown.length ? `, ${r.unknown.length} unanswered` : ""}`, { job: o.job?.title, url: location.href, did: { values: (r.detail || []).slice(0, 40).map((d) => DL.pair(d.q, d.a)), filledLabels: r.filled.slice(0, 40), files: r.files || [], unanswered: r.unknown.slice(0, 20).map((u) => `${u.q}${u.why ? " — " + u.why : ""}`) } });
      for (const d of r.detail || []) if (!(o.answerLog ||= []).some((x) => x.q === d.q)) { o.answerLog.push(d); step(`✍️ «${String(d.q).slice(0, 55)}» ← ${String(d.a).slice(0, 40)} (${d.src})`); }
      step(`خطوة ${i + 1}: عبّينا ${r.filled.length}${r.files?.length ? " + " + r.files.join("، ") : ""}${r.unknown.length ? `، بلا إجابة ${r.unknown.length}` : ""}`);
      { const af = await cfg.afterFill?.(root); if (af?.need) return need(af.need, { questions: [{ q: af.q, why: af.why }] }); }
      /* self-debug step 3: fields the page kept throwing away (after retry + re-scan) go to the AI agent with the exact reason (background/auto.js → agentLane) */
      if (r.stuck?.length) { step(`🛠 Self-Debug: ${r.stuck.length} حقل ما ثبتت قيمته بعد إعادة المحاولة — نسلّمه للوكيل الذكي: ${r.stuck.map((x) => "«" + String(x.q).slice(0, 40) + "»").join("، ")}`); return need("selfheal", { questions: r.stuck.map((x) => ({ q: x.q, why: "Self-Debug: " + x.why })) }); }
      if (r.unknown.length) return need("questions", { questions: r.unknown });
      if (captcha()) return need("captcha");
      const submit = findBtn(root, cfg.submit);
      if (submit) {
        if (o.dryRun || cfg.userSubmits) return pauseAtFinal(o, submit, step, done, !o.dryRun);
        { const g = await reviewGate(o, step); if (g === "cancel") { step("ألغيت التقديم من لوحة المراجعة — ما أُرسل شي"); return need("cancelled"); } if (g === "edit") { step("أوقفنا قبل الإرسال — عدّل بنفسك واضغط Submit"); return need("review_edit", { keepOpen: true }); } }
        step(`ضغط «${T(submit).slice(0, 30)}»`); await gclick(submit);
        const ok = await waitFor(() => SUCCESS.test(allText()) || cfg.success?.() || !cfg.root() || /thank|success|confirmation|applied/i.test(location.pathname + location.search), 14000);
        if (ok && (SUCCESS.test(allText()) || cfg.success?.())) { step("تأكد النجاح"); cfg.close?.(cfg.root()); return done("submitted"); }
        const errs = [...deepAll('[role=alert], .artdeco-inline-feedback--error, .error, [class*="error" i]')].filter(vis).map(T).filter(Boolean).slice(0, 4);
        if (errs.length) { step("أخطاء بعد الإرسال: " + errs.join(" | ")); return need("validation", { questions: errs.map((q) => ({ q, why: "الموقع رفض الإرسال" })) }); }
        step(ok ? "اختفى النموذج لكن بدون نص تأكيد" : "ما ظهر تأكيد بعد الإرسال");
        return need("unconfirmed");
      }
      const nxt = findBtn(root, cfg.next);
      if (!nxt) {
        const again = await waitFor(() => { const rr = cfg.root() || root; return findBtn(rr, cfg.submit) || findBtn(rr, cfg.next); }, 8000);       // maybe still drawing: look once more
        if (again) { i--; continue; }
        const rr = cfg.root() || root;
        step("ما لقينا زر التالي/الإرسال — الأزرار: " + deepAll(BTN, rr).filter(vis).map((e) => (T(e) || e.getAttribute("aria-label") || "").slice(0, 24)).filter(Boolean).slice(0, 10).join(" | ") + " — نص النافذة: «" + T(rr).slice(0, 160) + "» (" + String(rr.tagName || "").toLowerCase() + "." + String(rr.className || "").toString().slice(0, 40) + ")");
        return need("no_button");
      }
      const sig = T(root).slice(0, 300) + root.querySelectorAll("input,select,textarea").length;
      /* self-debug for «Next»: the step did not move — retry once with a real browser click before giving up */
      if (sig === lastSig && i > 0 && !nextHealed.has(sig) && (await HA.devlog?.healOn?.()) !== false) {
        nextHealed.add(sig);
        const errs0 = [...root.querySelectorAll('[role=alert], .artdeco-inline-feedback--error, [class*="error" i]')].filter(vis).map(T).filter(Boolean).slice(0, 3);
        const tc = await trustedClick(nxt); if (!tc?.ok) for (const t of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) nxt.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, composed: true, view: window }));
        const sigNow = () => { const rr = cfg.root(); return rr ? T(rr).slice(0, 300) + rr.querySelectorAll("input,select,textarea").length : "gone"; };
        await waitFor(() => sigNow() !== sig, 6000);
        const moved = sigNow() !== sig;
        DL?.push({ src: "APPLY", kind: moved ? "heal" : "warn", msg: `[SELF-DEBUG] Detected: «${T(nxt).slice(0, 30)}» did not move the form → Diagnosed: ${errs0.length ? "site validation: " + errs0.join(" | ") : "click ignored (covered / needs a real click)"} → Retried: ${tc?.ok ? "real browser click" : "full mouse-event sequence"} → ${moved ? "Resolved" : "Escalated"}`, url: location.href, job: o.job?.title });
        if (moved) { await HA.sleep(700); continue; }
      }
      if (sig === lastSig && i > 0) { const errs = [...root.querySelectorAll('[role=alert], .artdeco-inline-feedback--error, [class*="error" i]')].filter(vis).map(T).filter(Boolean).slice(0, 4); step("الخطوة ما تقدمت"); return need("validation", { questions: errs.map((q) => ({ q, why: "الموقع يطلب تصحيحاً" })) }); }
      lastSig = sig;
      step(`ضغط «${T(nxt).slice(0, 30)}»`); await gclick(nxt);
      await waitFor(() => { const rr = cfg.root(); return !rr || T(rr).slice(0, 300) + rr.querySelectorAll("input,select,textarea").length !== sig; }, 6000);
      await HA.sleep(700);
    }
    return need("too_many_steps");
  }

  /* ---------- LinkedIn Easy Apply (modal, no navigation) ---------- */
  async function linkedin(o, step, need, done) {
    /* signed in? the same check as the account card (members-only links / address) — the old «#global-nav» test failed on LinkedIn's new layout and blocked every LinkedIn job */
    let pr = HA.sites.probe(); for (let i = 0; i < 10 && !pr.ready; i++) { await HA.sleep(800); pr = HA.sites.probe(); }
    if (pr.ready && !pr.loggedIn && !document.querySelector("#global-nav, .global-nav, header.global-nav")) { step("ما فيه جلسة LinkedIn"); return need("login"); }
    const bodyText = () => allText();
    /* Easy Apply is a <button> or (newer) an <a href=".../apply/?openSDUIApplyFlow=true"> — text, or aria-label «Easy Apply to …» */
    /* careful: the search pages also carry an «Easy Apply» FILTER pill (a link to …&f_AL=true) — clicking it would just reload a filtered search and never apply.
       So: not a filter / not a search link / not inside the search or filter bar; and the real apply button (…openSDUIApplyFlow, .jobs-apply-button, «Easy Apply to <job>») wins. */
    const liEasy = () => {
      const lab = (e) => `${T(e)} ${e.getAttribute("aria-label") || ""}`;
      const c = deepAll(BTN + ", [data-view-name*=\"apply\" i], [componentkey*=\"apply\" i]").filter((e) => vis(e) && !e.disabled && e.getAttribute("aria-disabled") !== "true" && /easy apply|التقديم السهل|تقديم سهل/i.test(lab(e)))
        .filter((e) => !/filter|فلتر/i.test(lab(e)) && !/[?&]f_AL=|\/jobs\/search/i.test(e.getAttribute("href") || "") && !e.closest('[class*="filter" i], .jobs-search-box, [role="toolbar"], [role="search"]'));
      return c.find((e) => /openSDUIApplyFlow/.test(e.getAttribute("href") || "")) || c.find((e) => /jobs-apply-button/.test(String(e.className))) || c.find((e) => /^easy apply to/i.test(e.getAttribute("aria-label") || "")) || c[0] || null;
    };
    if (!/\/apply\//.test(location.pathname)) { try { sessionStorage.removeItem("haApplyNav"); } catch { /* */ } }
    /* the Easy Apply pop-up — and NOT LinkedIn's messaging overlay («You are on the messaging overlay», «Compose message»), which is also a dialog and sits in the same container:
       taking it for the form is what made the walk see «no fields, no buttons» */
    const MODAL = '.jobs-easy-apply-modal, [role="dialog"][aria-labelledby*="easy-apply"], [data-test-modal-id="easy-apply-modal"], div[role="dialog"], [role="dialog"], [aria-modal="true"], dialog[open], .artdeco-modal, [class*="artdeco-modal" i], [class*="easy-apply" i][class*="modal" i]';
    const MSGISH = /msg-overlay|messaging|compose message|you are on the messaging overlay|conversation list/i;
    const APPLYISH = /application (?:was )?(?:sent|submitted)|your application|apply to |contact info|submit application|review your application|additional questions|phone country code|mobile phone number|email address|resume|work experience|home address|voluntary self|equal employment|التقديم على|معلومات الاتصال|إرسال الطلب|مراجعة طلبك/i;
    const looksApply = (e) => { if (!e) return false; const own = `${e.className || ""} ${e.id || ""} ${e.getAttribute?.("aria-label") || ""}`; if (/jobs-easy-apply-modal|easy-apply-modal|easy-apply/i.test(own) && !MSGISH.test(own)) return true; if (MSGISH.test(own)) return false; const t = T(e); return APPLYISH.test(t.slice(0, 2500)) && !/you are on the messaging overlay|compose message/i.test(t.slice(0, 600)); };
    const byHeading = () => {           // no dialog markup we know: find the form by its heading, then the nearest container that has the Next/Review/Submit button
      for (const hd of deepAll("h1, h2, h3, [role=heading]").filter((e) => vis(e) && /^(apply to\b|contact info|review your application|additional questions|resume|work experience|education)/i.test(T(e)))) {
        let c = hd.parentElement; for (let k = 0; k < 9 && c; k++, c = c.parentElement) if (deepAll("button, [role=button]", c).some((b) => vis(b) && /^(next|review|submit application|continue|التالي)|submit application|review/i.test(`${T(b)} ${b.getAttribute("aria-label") || ""}`))) return c;
      }
      return null;
    };
    const STRONG = '.jobs-easy-apply-modal, [role="dialog"][aria-labelledby*="easy-apply"], [data-test-modal-id="easy-apply-modal"], [role="dialog"], [aria-modal="true"], dialog[open]';
    const hasNext = (e) => deepAll("button, [role=button]", e).some((b) => vis(b) && /^(next|review|submit|continue|done|dismiss|التالي)|submit application|review/i.test(`${T(b)} ${b.getAttribute("aria-label") || ""}`));
    const modalNow = () => {
      const cands = deepAll(STRONG).filter((e) => vis(e) && looksApply(e));
      return cands.find((e) => realControls(e) > 0)                                   // the pop-up that really has the form, not a header-only shell
        || deepAll(MODAL).filter((e) => vis(e) && looksApply(e) && hasNext(e) && realControls(e) > 0).sort((a, b) => T(a).length - T(b).length)[0]
        || byHeading() || cands[0] || null;
    };
    const modalPre = () => modalNow();
    const easy = modalPre() ? null : await waitFor(liEasy, 12000);          // the form may already be open (the page was reloaded into «…/apply/?openSDUIApplyFlow=true» by the previous try)
    if (!easy && !modalPre()) {
      if (ALREADY.test(bodyText()) || findBtn(document, /^applied$|^تم التقديم$/i)) { step("مقدّم مسبقاً"); return done("already"); }
      if (CLOSED.test(bodyText().slice(0, 4000))) { step("الوظيفة مغلقة"); return done("closed"); }
      const EXT_RE = /^apply$|^apply (on|to|at|now)\b|^تقديم$|^التقديم/i;       // the visible text OR the aria-label on its own (a merged «Apply Apply on company website» would match neither anchor)
      const ext_ = deepAll(BTN).filter((e) => vis(e) && !e.disabled && e.getAttribute("aria-disabled") !== "true" && !/easy apply|تقديم سريع/i.test(`${T(e)} ${e.getAttribute("aria-label") || ""}`) && !e.closest("nav, header, [role=navigation]")).find((e) => EXT_RE.test(T(e).trim()) || EXT_RE.test((e.getAttribute("aria-label") || "").trim()));
      if (ext_) {                                  // «Apply» (not Easy Apply) leads to the company's own page: hand over its REAL address (LinkedIn wraps it in /safety/go/?url=…)
        const unwrap = (h) => { try { const u = new URL(h, location.href); return /\/safety\/go/.test(u.pathname) && u.searchParams.get("url") ? u.searchParams.get("url") : u.href; } catch { return ""; } };
        const raw = ext_.getAttribute("href") || document.querySelector('a[href*="/safety/go"]')?.getAttribute("href") || "";
        const real = raw && !/^(javascript|#)/.test(raw) ? unwrap(raw) : "";
        if (!real && !o.liExternal) { step("هذي وظيفة تقديمها على موقع الشركة (مو Easy Apply) — التركيز الحين على Easy Apply، تركناها لك"); return need("external_li"); }
        if (!real) {                                 // a <button>: the real address only exists once LinkedIn opens the company's page — click it and let the background read that tab
          step("زر «Apply» خارجي (مو Easy Apply) — نضغطه ونلقط رابط موقع الشركة اللي يفتحه لنكدن");
          let opened = false;
          if (o.trusted !== false) { const tc = await trustedClick(ext_); opened = !!tc?.ok; }          // a real click from the browser: a script click has no «user activation», so LinkedIn's window.open could be blocked as a pop-up
          if (!opened) { try { await gclick(ext_); } catch { try { ext_.click(); } catch { /* */ } } }
          { const at = location.href; for (let w = 0; w < 10 && location.href === at && !findBtn(document, /^continue( applying)?$|^متابعة$/i); w++) await HA.sleep(250); }          // the confirm dialog or the new page, 2.5 s at most
          const dlg = findBtn(document, /^continue( applying)?$|^متابعة$/i); if (dlg && /leave|external|company|website|linkedin/i.test(allText().slice(0, 3000))) { step("نافذة تأكيد من لنكدن — نضغط «Continue»"); try { await gclick(dlg); } catch { /* */ } await HA.sleep(1500); }
          return need("external", { url: "" });
        }
        step("التقديم عبر موقع الشركة: " + real.slice(0, 80)); return need("external", { url: real });
      }
      step("ما لقينا زر التقديم — الأزرار الظاهرة: " + deepAll(BTN).filter(vis).map((e) => T(e).slice(0, 22) || (e.getAttribute("aria-label") || "").slice(0, 22)).filter(Boolean).slice(0, 14).join(" | "));
      return need("no_apply_button");
    }
    /* does the CV meet what this job asks? (years / degree / required certificates / key skills) — before anything is opened or sent */
    if (o.reqCheck !== false) {
      const c = reqCheck(jobText(), o.cvText, o.profile, o.answers);
      if (c.skipped) step("فحص السيرة: ما قدرنا نقرأ متطلبات الوظيفة — نكمّل");
      else if (!c.ok && !o.reqStrict) step("⚠ تنبيه: السيرة ما تغطي بالكامل — " + c.issues.join(" • ") + " — نكمّل التقديم");
      else if (!c.ok) { step("فحص السيرة ✗ " + c.issues.join(" • ")); return need("requirements", { questions: c.issues.map((q) => ({ q, why: "السيرة ما تغطي متطلب في الوظيفة (التقديم الصارم شغّال في الإعدادات — تقدر تقدّم يدوياً)" })), check: c }); }
      else step(`فحص السيرة ✓${c.coverage != null ? " تغطية المهارات " + c.coverage + "%" : ""}${c.missing.length ? " — ما ذكرت: " + c.missing.slice(0, 4).join("، ") : ""}`);
    }
    const modalSel = modalNow;
    const hasBody = (m) => m && m.querySelector && realControls(m) > 0;
    const readyModal = () => { const m = modalSel(); return hasBody(m) ? m : null; };          // the pop-up exists AND its content has loaded (not an empty skeleton)
    let modal = null;
    if (easy) {
      await HA.sleep(1500);                         // let the page finish loading before the first click (an early click on a page that is not ready is ignored)
      step("فتح Easy Apply"); await gclick(easy);
      modal = await waitFor(readyModal, 10000);
      if (!modal) {
        step("ما انفتح النموذج — نعيد الضغط بحدث ماوس كامل");
        for (const t of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) easy.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, composed: true, view: window }));
        modal = await waitFor(readyModal, 6000);
      }
      if (!modal && o.trusted !== false) {
        step("نجرب ضغطة حقيقية من المتصفح"); const tc = await trustedClick(easy);
        if (tc && tc.ok) modal = await waitFor(readyModal, 10000); else step("الضغطة الحقيقية ما تمت: " + String(tc?.why || "بدون رد").slice(0, 90));
      }
      const href = easy.getAttribute?.("href") || "";      // only a REAL apply link from the page itself (a guessed address gives LinkedIn's «This page doesn't exist»)
      if (!modal && /openSDUIApplyFlow/.test(href) && !sessionStorage.getItem("haApplyNav")) {
        sessionStorage.setItem("haApplyNav", "1"); step("نفتح رابط التقديم مباشرة"); location.assign(new URL(href, location.href).href); await HA.sleep(20000);   // the page reloads; the task continues there
      }
    } else { step("نموذج التقديم مفتوح أصلاً"); modal = await waitFor(readyModal, 10000) || modalPre(); }
    if (!modal) {
      const dd = deepAll("[role=dialog], [aria-modal=true]").length, sh = shadowHosts().length, here = location.pathname.slice(0, 60), fr = [...document.querySelectorAll("iframe")].map((f) => (f.src || "").slice(0, 60)).filter(Boolean).slice(0, 3).join(" , ");
      step(`ما فتح نموذج التقديم — محتوى الحاويات: «${shadowHosts().map((h) => (h.shadowRoot.textContent || "").replace(/\s+/g, " ").trim().slice(0, 90)).join(" | ")}» — صفحة ${here}، نوافذ ظاهرة ${dd}، حاويات shadow ${sh}، iframes: ${fr || "لا"}، زر الضغط: «${T(easy).slice(0, 40)}» (${easy.tagName}${easy.getAttribute("href") ? " " + easy.getAttribute("href").slice(0, 70) : ""})`);
      return need("no_modal");
    }
    /* LinkedIn: we fill everything and press «Submit application» — unless the person switched off «LinkedIn: أرسل الطلب عني» (settings.apply.liSubmit) */
    const liSubmit = (await HA.store.get("settings", {}))?.apply?.liSubmit !== false;
    const res = await walkForm(o, modal, step, need, done, {
      maxSteps: 14, root: modalSel, userSubmits: !liSubmit,
      submit: /submit application|إرسال الطلب|تقديم الطلب|إرسال طلب/i, next: /^(review|next|continue)|review your application|continue to next step|التالي|مراجعة|متابعة/i,
      /* LinkedIn keeps resumes from earlier applications (maybe a different version, maybe not ATS-friendly). We never pick one of them blindly:
         we upload OUR file (original or tailored for this job), then make sure the selected card is ours — otherwise we stop and tell the person. */
      afterFill: async (m) => {
        const f = m.querySelector('input[type=checkbox][id*="follow-company"]'); if (f?.checked) f.click();
        const base = String(o.cvFile?.name || "").replace(/\.[a-z0-9]+$/i, "").toLowerCase().replace(/[\s_-]+/g, ""); if (!base) return null;
        const cards = () => [...m.querySelectorAll('[class*="document-upload"], [class*="resume"], label, [role="radio"], li')].filter(vis).filter((e) => T(e).length < 300 && /\.(pdf|docx?)\b|resume|سيره/i.test(T(e)));
        const norm = (e) => T(e).toLowerCase().replace(/[\s_-]+/g, "");
        if (!cards().length) return null;                                    // not the resume step
        const key = base.slice(0, 22);
        await waitFor(() => cards().some((e) => norm(e).includes(key)), 7000);
        const mine = cards().find((e) => norm(e).includes(key));
        const sel = (e) => { const i = e.querySelector?.('input[type="radio"]') || (e.matches?.('input[type="radio"]') ? e : null); return (i && i.checked) || e.getAttribute?.("aria-checked") === "true" || /selected|checked/.test(String(e.className)); };
        if (!mine) { step("⚠ سيرتنا ما ظهرت في قائمة سير لنكدن — ما اخترنا سيرة جاهزة من لنكدن (ما نقدر نتأكد منها)"); return { need: "cv_unverified", q: "سيرة التقديم", why: "السير الجاهزة في لنكدن ما نعتمدها قبل التأكد من توافقها مع ATS وتناسب الوظيفة — ارفع سيرتك أو اختارها بنفسك" }; }
        if (!sel(mine)) { (mine.querySelector?.('input[type="radio"]') || mine).click(); await HA.sleep(500); }
        if (o.cvUsed) o.cvUsed.site = o.cvFile.name || "";
        step(`📄 اخترنا سيرتنا «${o.cvFile.name}» (${o.cvInfo?.tailored ? "معدّلة لهذي الوظيفة" : "الأصلية"}) ولا أخذنا من سير لنكدن الجاهزة`);
        return null;
      },
      success: () => !!findBtn(document, /^applied$/i) || SUCCESS.test(allText()),
      close: () => { const d = findBtn(document, /^(done|dismiss|close)$|^تم$|^إغلاق$/i) || deepOne('button[aria-label="Dismiss"], button[aria-label="إغلاق"]'); if (d) d.click(); },
    });
    return res;
  }

  /* ---------- Bayt: job page → Easy Apply link → (register/login | form) ---------- */
  async function bayt(o, step, need, done) {
    if (/\/(register|login|signin|sign-in)/i.test(location.pathname)) { step("وصلنا لصفحة تسجيل/دخول Bayt"); return need("login"); }
    const isJob = /\/jobs\/[^/]+-\d{5,}\/?/.test(location.pathname);
    if (isJob) {
      const body = document.body.innerText;
      if (ALREADY.test(body)) return done("already");
      if (CLOSED.test(body.slice(0, 4000))) return done("closed");
      const btn = await waitFor(() => findBtn(document, /apply|تقديم|قدم/i, { not: /alert|share|save/i }), 8000);
      if (!btn) { step("ما لقينا زر التقديم"); return need("no_apply_button"); }
      step(`ضغط «${T(btn).slice(0, 30)}»`);
      const u0 = location.href; await gclick(btn);
      const dlg = await waitFor(() => (location.href !== u0 ? "nav" : document.querySelector('[role="dialog"], .modal.is-open, [class*="modal"][class*="open"]')), 6000);
      if (dlg === "nav" || !dlg) { step(dlg ? "انتقلنا لصفحة التقديم" : "ما صار شي بعد الضغط"); return dlg ? { status: "navigated", trace: [] } : need("no_apply_response"); }
      return walkForm(o, dlg, step, need, done, bFormCfg(dlg));
    }
    const root = document.querySelector("form[action*='apply' i], main form, form") || document;
    return walkForm(o, root, step, need, done, bFormCfg(root));
  }
  const bFormCfg = (root) => ({ maxSteps: 8, root: () => (root === document || document.contains(root) ? root : null), submit: /submit|send application|apply now|confirm|إرسال|ارسال|تقديم|قدّم|تأكيد/i, next: /next|continue|التالي|متابعة/i });

  /* ---------- Jadarat: job page → «تقديم» → (confirmation dialog) ---------- */
  async function jadarat(o, step, need, done) {
    if (/#ha-j=/.test(location.href)) {                 // an ad from «الإعلانات الوظيفية»: open it from the list first
      step("جدارات: نفتح الإعلان من «الإعلانات الوظيفية»");
      const r = await HA.sites.ready(); if (r && r.ok === false) { step(r.why); return /انتهى|انحذف/.test(r.why) ? done("closed") : need("no_apply_button"); }
    }
    const loginBtn = findBtn(document, /سجل الدخول للتقديم|تسجيل الدخول للتقديم/);
    const apply = await waitFor(() => findBtn(document, /^(تقديم|قدّم|قدم|التقديم|تقديم الطلب|(ال)?تقديم (على|لـ?) (هذه |هذي )?الوظيفة|قدّم (الآن|على الوظيفة)|تقدّم (الآن|للوظيفة))$/), 9000);
    if (!apply) {
      if (loginBtn || /أنت تتصفح كزائر/.test(document.body.innerText)) { step("جدارات: ما فيه جلسة دخول (نفاذ)"); return need("login"); }
      if (ALREADY.test(document.body.innerText)) return done("already");
      if (CLOSED.test(document.body.innerText)) return done("closed");
      step("ما لقينا زر التقديم — الأزرار الظاهرة: " + [...document.querySelectorAll("button, a.btn, [role=button]")].filter(vis).map((b) => T(b).slice(0, 24)).filter(Boolean).slice(0, 10).join(" | ")); return need("no_apply_button");
    }
    step(`ضغط «${T(apply)}»`); const u0 = location.href; await gclick(apply);
    await HA.sleep(1800);
    const dlg = () => [...document.querySelectorAll('[role="dialog"], .popup-dialog, [class*="popup" i], [class*="modal" i]')].find((d) => vis(d) && findBtn(d, /تأكيد|نعم|موافق|متابعة|تقديم|إرسال|التالي/));
    if (!dlg()) {
      if (location.href !== u0) return { status: "navigated", trace: [] };
      if (SUCCESS.test(allText())) return done("submitted");
      step("ما ظهرت نافذة تأكيد"); return need("unconfirmed");
    }
    return walkForm(o, dlg(), step, need, done, { maxSteps: 6, root: dlg, submit: /^(تأكيد|نعم|موافق|تقديم|إرسال|تأكيد التقديم)$/, next: /^(التالي|متابعة)$/ });
  }

  /* ---------- GulfTalent / Naukrigulf / Indeed: job page → apply button → (dialog | next page | direct submit) ----------
     Written from each site's public page structure (button texts, forms); not verified on a signed-in session — the first runs should be dry-runs. */
  const NAMES = { gulftalent: "GulfTalent", naukrigulf: "Naukrigulf", indeed: "Indeed" };
  const fam = (h) => String(h).split(".").slice(-2).join(".");
  async function generic(o, step, need, done, site) {
    const nm = NAMES[site];
    if (HA.sites.challenge?.()) { step(`${nm}: اختبار تحقق بشري`); return need("captcha"); }
    const pr = HA.sites.probe();
    if (/login|signin|auth|account\/login/i.test(location.pathname + location.hostname) && !HA.sites.isJobPage()) { step(`${nm}: صفحة دخول`); return need("login"); }
    if (pr.ready && !pr.loggedIn) { step(`${nm}: ما فيه جلسة دخول`); return need("login"); }
    if (HA.sites.isJobPage()) {
      const body = document.body.innerText;
      if (ALREADY.test(body)) { step("مقدّم مسبقاً"); return done("already"); }
      if (CLOSED.test(body.slice(0, 4000))) { step("الوظيفة مغلقة"); return done("closed"); }
      const btn = await waitFor(() => findBtn(document, /easy apply|apply now|apply for this job|apply on|^apply$|التقديم السهل|قدم(?:ي)? الآن|قدّم الآن|تقديم الآن|^تقديم$|^التقديم/i, { not: /alert|save|share|حفظ|تنبيه|مشاركة|company site|موقع الشركة/i }), 9000);
      if (!btn) { step("ما لقينا زر التقديم"); return need("no_apply_button"); }
      const href = btn.tagName === "A" && btn.getAttribute("href") && !/^(javascript|#)/.test(btn.getAttribute("href")) ? btn.href : "";
      if (href && fam(new URL(href).hostname) !== fam(location.hostname)) { step("التقديم عبر موقع خارجي"); return need("external", { url: href }); }
      step(`ضغط «${T(btn).slice(0, 30)}»`);
      const u0 = location.href; await gclick(btn);
      const after = await waitFor(() => (location.href !== u0 ? "nav" : document.querySelector('[role="dialog"], .modal, [class*="modal" i][class*="open" i], form[action*="apply" i]')) || (SUCCESS.test(allText()) ? "ok" : null), 8000);
      if (after === "ok") { step("تأكد النجاح"); return done("submitted"); }
      if (after === "nav") { step("انتقلنا لصفحة التقديم"); return { status: "navigated", trace: [] }; }
      if (!after) { step("ما صار شي بعد الضغط"); return need("no_apply_response"); }
      if (o.dryRun && !after.querySelector?.("input,select,textarea")) return pauseAtFinal(o, findBtn(after, gFormCfg(after).submit), step, done);
      return walkForm(o, after, step, need, done, gFormCfg(after));
    }
    /* a page we were sent to by the apply button (e.g. smartapply.indeed.com, an application form) */
    const root = document.querySelector("form[action*='apply' i], main form, form");
    if (!root) { step("ما لقينا نموذج تقديم في هذه الصفحة"); return need("no_button"); }
    return walkForm(o, root, step, need, done, gFormCfg(root));
  }
  const gFormCfg = (root) => ({
    maxSteps: 12, root: () => (root === document || document.contains(root) ? root : document.querySelector('[role="dialog"], form') || null),
    submit: /submit(?: your)? application|submit|send application|apply now|^apply$|إرسال|ارسال|قدّم|تقديم|تأكيد/i, next: /^(next|continue|review|save and continue)|التالي|متابعة|مراجعة/i,
  });


  /* ---------- a company site / ATS (Greenhouse, Lever, Workable, Ashby, SmartRecruiters, a company «Careers» page…) reached from an «Apply» link ----------
     Best effort, only for pages that take an application WITHOUT an account: find the form (clicking «Apply» first if needed), fill it from the profile, upload the CV, and send.
     Never registers, never signs in, never ticks consent/terms, stops at captchas; a page that asks for an account or has questions we can't answer goes back to the person. */
  const APPLY_BTN = /^(apply(?: now| here| for this (?:job|position|role)| to this (?:job|position|role))?|apply online|start (?:your )?application|submit (?:an )?application|i(?:'|’)?m interested|قدّم(?:ي)?(?: الآن| على هذه الوظيفة)?|قدم(?:ي)?(?: الآن)?|تقديم|التقديم(?: على الوظيفة| الآن)?)$/i;
  const formOf = () => {
    const forms = [...document.querySelectorAll("form")].filter((f) => {
      const n = [...f.querySelectorAll("input, select, textarea")].filter((e) => !/^(hidden|submit|button|image|reset|search)$/i.test(e.type) && (vis(e) || e.type === "file")).length;
      return n >= 2 && !/search|subscribe|newsletter|login|sign-?in/i.test(`${f.id} ${f.className} ${f.getAttribute("role") || ""}`);
    });
    forms.sort((a, b) => b.querySelectorAll("input, select, textarea").length - a.querySelectorAll("input, select, textarea").length);
    if (forms[0]) return forms[0];
    const loose = [...document.querySelectorAll("input:not([type=hidden]), select, textarea")].filter((e) => vis(e) && !/^(search|submit|button)$/i.test(e.type));
    return loose.length >= 3 ? document.querySelector("main") || document.body : null;
  };
  async function external(o, step, need, done) {
    step(`موقع الشركة: ${location.hostname}${location.pathname.slice(0, 40)}`);
    const wait0 = await waitFor(() => document.readyState === "complete" && (document.body?.innerText || "").length > 200, 12000); if (!wait0) step("الصفحة بطيئة التحميل");
    if (captcha() || HA.sites.challenge?.()) { step("اختبار تحقق بشري"); return need("captcha"); }
    const txt = () => (document.body?.innerText || "").slice(0, 5000);
    if (ALREADY.test(txt())) { step("مقدّم مسبقاً"); return done("already"); }
    if (CLOSED.test(txt())) { step("الوظيفة مغلقة"); return done("closed"); }
    let root = await waitFor(formOf, 5000);
    if (!root) {
      const btn = findBtn(document, APPLY_BTN, { not: /alert|save|share|linkedin|حفظ|تنبيه|مشاركة/i }) || findBtn(document, /^apply\b|^قدّم|^تقديم/i, { not: /alert|save|share|حفظ|تنبيه|مشاركة/i });
      if (!btn) { step("ما لقينا نموذج تقديم ولا زر «Apply» في هذي الصفحة"); return need("no_form"); }
      const href = btn.tagName === "A" && btn.getAttribute("href") && !/^(javascript|#)/.test(btn.getAttribute("href")) ? btn.href : "";
      step(`ضغط «${T(btn).slice(0, 30)}»`); const u0 = location.href;
      await gclick(btn);
      root = await waitFor(formOf, 9000);
      if (!root && href && location.href === u0) { step("نفتح رابط التقديم مباشرة"); location.assign(href); await HA.sleep(15000); return { status: "navigated", trace: [] }; }
      if (!root && location.href !== u0) return { status: "navigated", trace: [] };
      if (!root) { step("ما انفتح نموذج بعد الضغط"); return need("no_form"); }
    }
    if (root.querySelector('input[type="password"]') || /create (?:an )?account|sign (?:in|up) to apply|log ?in to apply|register to apply|سجّل الدخول للتقديم|إنشاء حساب/i.test(T(root).slice(0, 1500))) { step("الموقع يطلب حساب (تسجيل/دخول) — هذا عليك أنت"); return need("login"); }
    step("لقينا نموذج التقديم — نبدأ التعبئة");
    return walkForm(o, root, step, need, done, {
      maxSteps: 10, root: () => (document.contains(root) ? root : formOf()),
      submit: /submit(?: your)?(?: application)?|send application|apply(?: now)?$|إرسال|ارسال|قدّم|تقديم/i,
      next: /^(next|continue|save and continue|next step)|التالي|متابعة/i,
    });
  }

  HA.apply = { run };

  /* ---------- pick up a task the background opened this tab for ---------- */
  (async () => {
    if (g.__haApplyBoot) return; g.__haApplyBoot = true;
    let r; try { r = await ext.runtime.sendMessage({ type: "apply:poll" }); } catch { return; }
    if (!r?.ok || !r.task) return;
    const result = await run(r.task);
    if (result.status === "navigated") return;     // the next page load continues the task
    ext.runtime.sendMessage({ type: "apply:report", taskId: r.task.taskId, result }).catch(() => {});
  })();
})(globalThis);
