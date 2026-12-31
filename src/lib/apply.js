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
  const SUCCESS = /(application (?:was )?(?:sent|submitted)|your application (?:was|has been) (?:sent|submitted)|successfully (?:applied|submitted)|(?<!\b(?:once|after|when|if|until|as soon as)\b[^.\n]{0,30})(?:have |has been |was )received your (?:job )?application|your (?:job )?application (?:was|has been) (?:successfully )?(?:received|submitted)|thank you for applying|you(?:'|’)?ve applied|تم استلام (?:طلبك|الطلب)|تم (?:التقديم|تقديم|(?:إرسال|ارسال)(?! (?:ال)?(?:رمز|كود|رابط|رسالة|بريد|إيميل)))|تقدمت بنجاح|شكرا لتقديمك|شكراً لتقديمك|تم تقديم طلبك)/i;
  const LI_LIMIT = /reached (?:today'?s|the daily) easy apply limit|exceeded the daily application limit|continue applying tomorrow|limit daily submissions/i;      // LinkedIn's own daily cap (seen by GodsScion / naumov bots)
  const ALREADY = /(already applied|you(?:'|’)?ve already applied|applied (?:\d|on|today|yesterday|just)|تم التقديم مسبق|سبق وأن قدمت|سبق و قدمت|قدمت مسبق|تم التقديم على هذه الوظيفة|استعراض طلب التقديم|عرض طلب التقديم)/i;      // Jadarat: «استعراض طلب التقديم» replaces «تقديم» once you applied
  const CLOSED = { test: (t) => HA.applyClosed(t) };     /* lib/guard.js: a closing-DATE label is not «closed» */
  const WALL = /(i'?m not a robot|verify you'?re human|security verification|let'?s do a quick security check|التحقق الأمني|لست روبوت)/i;

  const waitFor = async (fn, ms = 8000, step = 250) => { const t0 = Date.now(); for (;;) { let v; try { v = fn(); } catch { v = null; } if (v) return v; if (Date.now() - t0 > ms) return null; await HA.sleep(step); } };
  const BTN = "button, a[role=button], [role=button], a.btn, a[class*=btn], a[class*=button], a[href*=\"openSDUIApplyFlow\"], input[type=submit], input[type=button]";
  /* ---- which button to press: every visible candidate is scored, never just «the first one in the page» ----
     Signals: its own words (bilingual, short text beats a whole card that happens to contain «Apply»), the aria-label / value / title,
     a real <button> / type=submit, a «primary» look, where it sits (a page's nav / header / footer is not the form), and whether it is
     really on top (not covered by a pop-up or cookie banner). A sign-in / sign-up / «Continue with Google» control is never a form step.
     The choice and its reasons go to Live Debug (kind «click»): findBtn.why(el), and findBtn.miss for «nothing safe to press». */
  const LBL = (e) => `${T(e)} ${e.getAttribute?.("aria-label") || ""} ${e.value || ""} ${e.getAttribute?.("title") || ""}`.replace(/\s+/g, " ").trim();
  const NOT_A_STEP = /\b(sign ?in|log ?in|sign ?up|register|create (an |your )?account)\b|continue with (google|linkedin|apple|facebook|microsoft)|تسجيل الدخول|تسجيل دخول|انشاء حساب|إنشاء حساب|حساب جديد/i;
  const covered = (e) => {
    try {
      const r = e.getBoundingClientRect(); if (!r.width || !r.height) return false;
      const x = r.left + r.width / 2, y = r.top + r.height / 2, w = e.ownerDocument.defaultView;
      if (y < 0 || x < 0 || y > w.innerHeight || x > w.innerWidth) return false;          // off-screen: we scroll to it before pressing
      const rt = e.getRootNode(), top = (rt.elementFromPoint ? rt : e.ownerDocument).elementFromPoint(x, y);
      if (!top || top === e || e.contains(top) || top.contains(e) || /^ha-/.test(top.id || "") || top.closest?.("[id^='ha-']")) return false;
      return T(top.closest("[role=dialog], dialog, [aria-modal=true], [class*=modal i], [class*=cookie i], [class*=overlay i], [id*=cookie i]") || top).slice(0, 60) || top.tagName.toLowerCase();
    } catch { return false; }
  };
  function scoreBtn(e, re, root) {
    const t = T(e), aria = e.getAttribute("aria-label") || "", lbl = LBL(e), why = [];
    let s = 0;
    if (re.test(t)) { s += t.length <= 30 ? 4 : t.length <= 60 ? 2 : 0; why.push(`text «${t.slice(0, 30)}»`); }
    if (aria && re.test(aria)) { s += 3; why.push(`aria-label «${aria.slice(0, 30)}»`); }
    if (e.value && re.test(e.value)) { s += 2; why.push("value"); }
    if (!s) { s = 1; why.push("words spread over the label"); }
    if (e.tagName === "BUTTON" || /^(submit|button)$/.test(e.type || "")) { s += 1; why.push(e.type === "submit" ? "type=submit" : "<button>"); }
    else if (e.getAttribute("role") === "button") { s += 0.5; why.push("role=button"); }
    if (/primary|cta|main|submit/i.test(`${e.className?.baseVal ?? e.className ?? ""} ${e.getAttribute("data-testid") || ""}`)) { s += 1; why.push("primary"); }
    if (root !== document && root.contains?.(e)) { s += 1; why.push("inside the form"); }
    if (knownHere(e)) { s += 2; why.push("worked on this site before"); }
    if (e.closest("nav, header, footer, [role=navigation], [role=banner], [role=contentinfo]")) { s -= 3; why.push("in the page's nav/header/footer"); }
    if (t.length > 60) { s -= 2; why.push("long text (a whole card?)"); }
    const cov = covered(e); if (cov) { s -= 4; why.push(`covered by «${String(cov).slice(0, 40)}»`); }
    return { s, why, cov };
  }
  const findBtn = (root, re, opts = {}) => {
    const all = deepAll(BTN, root), cand = [], off = [];
    for (const e of all) {
      const lbl = LBL(e);
      if (!re.test(lbl) || (opts.not && opts.not.test(lbl))) continue;
      if (!vis(e)) { off.push(`«${lbl.slice(0, 24)}» hidden`); continue; }
      if (e.disabled || e.getAttribute("aria-disabled") === "true") { off.push(`«${lbl.slice(0, 24)}» disabled`); continue; }
      if (NOT_A_STEP.test(lbl) && !NOT_A_STEP.test(re.source)) { off.push(`«${lbl.slice(0, 24)}» is a sign-in / sign-up control`); continue; }
      cand.push({ e, lbl, ...scoreBtn(e, re, root) });
    }
    cand.sort((a, b) => b.s - a.s);
    const best = cand[0];
    if (!best || best.s <= 0) { findBtn.miss = { want: re.source.slice(0, 80), seen: all.filter(vis).map((e) => LBL(e).slice(0, 24)).filter(Boolean).slice(0, 12), off: off.slice(0, 6), low: cand.slice(0, 3).map((c) => `«${c.lbl.slice(0, 24)}» ${c.why.join(", ")}`) }; return null; }
    WHY.set(best.e, { label: best.lbl.slice(0, 50), score: best.s, why: best.why, rivals: cand.slice(1, 4).map((c) => `«${c.lbl.slice(0, 24)}» ${c.s}`), off: off.slice(0, 4), cov: best.cov });
    return best.e;
  };
  const WHY = new WeakMap();
  findBtn.why = (e) => WHY.get(e) || null;
  /* Live Debug: what we pressed and why / why nothing could be pressed */
  const logPick = (e, purpose = "press") => { const w = WHY.get(e); DL?.push({ src: "APPLY", kind: "click", msg: `[CLICK] ${purpose}: «${(w?.label || LBL(e)).slice(0, 40)}»${w ? ` — score ${w.score}: ${w.why.join(", ")}${w.rivals.length ? ` — other candidates: ${w.rivals.join(" | ")}` : ""}` : ""}`, url: location.href, sees: w ? { off: w.off } : null }); };
  const logMiss = (purpose, job) => { const m = findBtn.miss; DL?.push({ src: "APPLY", kind: "click", msg: `[CLICK] ${purpose}: no safe button to press${m ? ` (looked for /${m.want}/)` : ""}`, job: job || "", url: location.href, sees: m ? { buttonsOnPage: m.seen, rejected: m.off, weak: m.low } : null }); };
  /* a «Next / Continue» that really ends the application: in a stop-before-submit run it is treated as the final button */
  const FINALISH = /\b(submit|send|finish|complete|confirm|apply now|finalize)\b|إرسال|ارسال|تقديم الطلب|اعتماد|إنهاء|انهاء|إتمام|اتمام|تأكيد التقديم|قدّم الآن|قدم الان/i;

  /* ---- «Self-Debug Auto-Heal» as an engineer: a step that fails is not given up on at once. It works like a developer would:
     Detected (what went wrong) → Diagnosed (the evidence on the page) → Tried fixes one at a time, each one VERIFIED → Resolved, or Escalated to the person.
     Each fix and its result shows in the live card («🛠») and in Live Debug (Self-Debug filter). What worked on a site (the label of its Next / Apply
     button) is remembered for the next job on the same site (healMemo). It never touches sign-in, captcha, consent / terms or a final submit —
     those stay with the person, and a stop-before-submit run still stops there. Settings → Live Debug → «Self-Debug Auto-Heal» switches it off. ---- */
  let MEMO = {};
  const host0 = () => location.hostname.replace(/^www\./, "");
  const loadMemo = async () => { try { MEMO = (await HA.store.get("healMemo", {})) || {}; } catch { MEMO = {}; } };
  const knownHere = (e) => { const m = MEMO[host0()]; if (!m) return false; const l = LBL(e).slice(0, 60); return !!l && (m.next === l || m.apply === l); };
  function remember(purpose, el) {
    const h = host0(), l = LBL(el).slice(0, 60); if (!l || MEMO[h]?.[purpose] === l) return;
    (MEMO[h] ||= {})[purpose] = l;
    HA.store.patch("healMemo", (x) => { x[h] = { ...(x[h] || {}), [purpose]: l, at: Date.now() }; const ks = Object.keys(x); if (ks.length > 200) delete x[ks.sort((a, b) => (x[a].at || 0) - (x[b].at || 0))[0]]; return x; }, {}).catch(() => {});
  }
  /* pop-ups in the way (cookie bar, newsletter, «download our app»): only their own close / not-now / reject button — never «accept / agree»,
     never the box the form itself lives in (on LinkedIn that «Dismiss» would throw the application away) */
  const CLOSE_RE = /^(close|dismiss|×|✕|✖|x|not now|no,? thanks|maybe later|later|skip|reject all|reject|decline|decline all|continue without accepting|إغلاق|اغلاق|لاحقا|لاحقاً|ليس الآن|تخطي|تخطّي|رفض|رفض الكل)$/i;
  function closeOverlays(keep) {
    let n = 0;
    const boxes = deepAll("[role=dialog], dialog[open], [aria-modal=true], [class*=cookie i], [id*=cookie i], [class*=consent i], [id*=consent i], [class*=popup i], [class*=newsletter i], [class*=banner i][class*=fixed i]")
      .filter((b) => vis(b) && !(keep && (b.contains(keep) || keep.contains?.(b))) && !b.querySelector("input:not([type=hidden]):not([type=checkbox]), select, textarea"));
    for (const b of boxes) {
      const x = deepAll(BTN + ", [aria-label]", b).find((e) => vis(e) && !e.disabled && CLOSE_RE.test(LBL(e).trim()));
      if (x) { try { x.click(); n++; } catch { /* */ } }
    }
    return n;
  }
  const errorsIn = (root) => [...deepAll('[role=alert], [aria-invalid=true], .artdeco-inline-feedback--error, [class*="error" i], [class*="invalid" i], [data-testid="text-input-helper-text"] > p:not([aria-live]), fieldset + p', root)].filter(vis).map((e) => T(e) || e.getAttribute("aria-label") || e.name || "").filter(Boolean).slice(0, 4);
  /* fixes: [[Arabic for the card, English for the log, async fn → false when it does not apply here]]; verify → a truthy result when it worked */
  async function engineer(problem, step, o, evidence, fixes, verify) {
    if ((await HA.devlog?.healOn?.()) === false) return null;
    const tried = [];
    step(`🛠 مشكلة: ${problem.ar} — نشخّص ونجرّب حلول…`);
    for (const [ar, en, fix] of fixes) {
      let applies = true; try { applies = (await fix()) !== false; } catch { applies = false; }
      if (!applies) continue;
      tried.push(en);
      let v = null; try { v = await verify(); } catch { v = null; }
      if (v) {
        step(`🛠 انحلّت: ${problem.ar} ← ${ar} ✔`);
        DL?.push({ src: "APPLY", kind: "heal", msg: `[SELF-DEBUG] Detected: ${problem.en} → Diagnosed: ${evidence || "no visible cause"} → Tried: ${tried.join(" → ")} → Verified → Resolved`, url: location.href, job: o.job?.title });
        return v;
      }
    }
    step(tried.length ? `🛠 جرّبنا ${tried.length} حلول لـ«${problem.ar}» وما زبطت — نرجعها لك` : `🛠 «${problem.ar}»: ما فيه حل آمن نجرّبه — نرجعها لك`);
    DL?.push({ src: "APPLY", kind: "warn", msg: `[SELF-DEBUG] Detected: ${problem.en} → Diagnosed: ${evidence || "no visible cause"} → Tried: ${tried.join(" → ") || "nothing safe to try"} → Escalated to the person`, url: location.href, job: o.job?.title });
    return null;
  }
  const scrollEnd = async (root) => { try { (root && root !== document ? root : document.scrollingElement).scrollTo?.({ top: 1e6, behavior: "instant" }); window.scrollTo(0, document.body.scrollHeight); } catch { /* */ } await HA.sleep(1500); };
  const relaxedBtn = (root) => deepAll("button[type=submit], input[type=submit], button:not([type])", root).filter((e) => vis(e) && !e.disabled && !/search|filter|بحث|فلتر|تصفية/i.test(`${LBL(e)} ${e.closest("form")?.getAttribute("action") || ""} ${e.closest("form")?.getAttribute("role") || ""}`) && !e.closest("[role=search], header, nav") && LBL(e).trim() && !/search|filter|baytgpt|بحث|فلتر|تصفية/i.test(`${e.closest("form, [class*=gpt i], [class*=search i]")?.textContent?.slice(0, 400) || ""} ${e.closest("form")?.querySelector("input[type=search], input[name*=search i], input[name*=keyword i], textarea[placeholder*=job i]") ? "search" : ""}`) && !NOT_A_STEP.test(LBL(e)) && !CLOSE_RE.test(LBL(e).trim()) && !/back|previous|cancel|السابق|رجوع|إلغاء|الغاء/i.test(LBL(e))).pop() || null;
  const scrollTop = async () => { try { window.scrollTo(0, 0); } catch { /* */ } await HA.sleep(1500); };
  /* the Apply button is not there: pop-ups, a lazy page, a slow page — then look again */
  const healFind = (o, step, finder) => engineer({ ar: "ما لقينا زر التقديم", en: "no Apply button found" }, step, o,
    `buttons on the page: ${deepAll(BTN).filter(vis).map((e) => LBL(e).slice(0, 20)).filter(Boolean).slice(0, 8).join(" | ") || "none"}`,
    [["سكّرنا نافذة منبثقة كانت فوق الصفحة", "closed a pop-up over the page", async () => closeOverlays() > 0 && (await HA.sleep(800), true)],
     ["نزلنا لآخر الصفحة (أزرار تتحمّل متأخر)", "scrolled to the end (lazy buttons)", () => scrollEnd()],
     ["رجعنا لأعلى الصفحة وانتظرنا التحميل", "scrolled back to the top and waited", async () => { await scrollTop(); await HA.sleep(2500); }]],
    () => finder());
  const click = (e) => { e.scrollIntoView?.({ block: "center" }); e.click(); };
  /* asked right before every press: is this very run still on? Stop, skip, a time-out or a newer run cancels it, and the background never allows a sending press in a simulation.
     kind: "final" = the application's last button, "entry" = a job board's first «Apply» (may send at once), "maybe" = a button we are not sure about */
  const STOP = "stopped by the person"; let curTask = null, halted = false, closePanel = null;
  const permit = async (kind = "") => {
    let r = null; if (!halted && curTask) { try { r = await ext.runtime.sendMessage({ type: "apply:permit", taskId: curTask.taskId, kind }); } catch { r = { go: false }; } }
    if (halted || (curTask && r?.go !== true)) throw new Error(STOP);          // no clear yes = no press
  };
  const gclick = async (e, purpose, kind) => { await HA.userGate.wait(); await permit(kind); logPick(e, purpose); click(e); };       // waits while the person is touching the page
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
  let trustedDead = false;                       // a real click that got no answer once will get none on this page: stop waiting on each field
  async function trustedClick(el) {
    if (trustedDead || document.visibilityState === "hidden") return { ok: false, why: "the page is hidden (minimized or covered) — no real click" };
    try {
      el.scrollIntoView?.({ block: "center" }); await HA.sleep(350);
      const r = el.getBoundingClientRect(); let x = r.left + r.width / 2, y = r.top + r.height / 2, w = el.ownerDocument.defaultView;
      while (w && w.frameElement) { const fr = w.frameElement.getBoundingClientRect(); x += fr.left; y += fr.top; w = w.parent; }
      return await Promise.race([ext.runtime.sendMessage({ type: "apply:trustedClick", x: Math.round(x), y: Math.round(y) }).then((r) => { if (/ما ردّت خلال|hidden/.test(r?.why || "")) trustedDead = true; return r; }), HA.sleep(8000).then(() => { trustedDead = true; return { ok: false, why: "no answer in 8 s" }; })]);          // one click never holds the whole form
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
  function reqCheck(desc, cvText, profile, answers) { return HA.facts.fit(desc, { cvText, profile: profile || {}, answers: answers || {} }); }          // one rule for every path (lib/facts.js)
  const jobText = () => { for (const sel of ["#job-details", ".jobs-description__content", ".jobs-box__html-content", '[class*="jobs-description"]', ".description__text", "article", "main"]) { const e = deepOne(sel); const t = e ? (e.innerText || e.textContent || "") : ""; if (t.length > 200) return t; } return ""; };

  /* Dev & Live Logs (lib/devlog.js): every step line, plus what each form step showed and what was typed into it */
  const DL = HA.devlog, SAFE_WHY = /^(captcha|login|cv_unverified)$/;
  const devStep = (task, m) => { const t = String(m); if (!DL || /^✍️/.test(t)) return; DL.apply(/captcha|تحقق بشري|خطأ|⚠|ما لقينا|ما انفتح|ما ظهر|رفض/.test(t) ? "warn" : /^(صفحة|🔎)/.test(t) ? "scan" : "info", t, { job: task.job?.title, url: location.href }); };
  const devSees = (root) => ({
    fields: deepAll("input:not([type=hidden]), select, textarea", root).filter(vis).slice(0, 30).map((e) => `${(e.getAttribute("aria-label") || e.labels?.[0]?.innerText || e.placeholder || e.name || "").replace(/\s+/g, " ").trim().slice(0, 50) || "?"} (${e.tagName === "INPUT" ? e.type || "text" : e.tagName.toLowerCase()}${e.required || e.getAttribute("aria-required") === "true" ? ", required" : ""})`),
    buttons: deepAll(BTN, root).filter(vis).map((e) => (T(e) || e.getAttribute("aria-label") || e.value || "").slice(0, 30)).filter(Boolean).slice(0, 12),
  });
  async function run(task) {
    const tr = []; curTask = task; halted = false;
    const tell = (m) => { try { ext.runtime.sendMessage({ type: "apply:step", taskId: task.taskId, step: String(m).slice(0, 120) })?.catch?.(() => {}); } catch { /* */ } };          // the monitor shows it, and knows when the page waits for the person
    const step = (m) => { tr.push(String(m).slice(0, 320)); if (tr.length > 60) tr.shift(); live(m); tell(m); devStep(task, m); try { sessionStorage.setItem("haTrace", JSON.stringify({ id: task.taskId, tr })); } catch { /* */ } };
    try { const k = JSON.parse(sessionStorage.getItem("haTrace") || "null"); if (k && k.id === task.taskId && Array.isArray(k.tr)) { tr.push(...k.tr.slice(-40), "↻ كمّلنا بعد انتقال الصفحة"); } } catch { /* */ }     // a page that reloads (e.g. the direct apply link) keeps what was already done
    const need = (reason, extra = {}) => { DL?.[SAFE_WHY.test(reason) ? "safety" : "apply"]("warn", `needs you: ${reason}`, { job: task.job?.title, url: location.href, sees: extra.questions ? { questions: extra.questions.slice(0, 12).map((q) => q.q) } : null }); return { status: "needs_user", reason, ...extra, trace: tr }; };
    const done = (status, extra = {}) => ({ status, ...extra, trace: tr });
    try {
      await loadMemo();
      const data = await ext.runtime.sendMessage({ type: "fill:data" });
      const o = { ...task, cvInfo: data.cvInfo || null, profile: data.profile, cvFile: data.cvFile, photoFile: data.photoFile, docs: data.docs || [], answers: data.answers || {}, cvText: data.cvText || "", jobText: data.jobText || "", reqCheck: data.reqCheck, reqStrict: data.reqStrict, aiForms: data.aiForms, reviewSecs: data.reviewSecs, autoSubmit: data.autoSubmit === true && task.review !== true, liExternal: data.liExternal, trusted: task.trusted ?? data.trusted };
      if (!o.profile) return need("no_profile");
      /* the page is ready when it has something to press or fill — not a fixed pause (2.5 s at most, as before) */
      for (let w = 0; w < 10 && !(document.readyState === "complete" && document.querySelector("button, input:not([type=hidden]), select, textarea, [role=button]")); w++) await HA.sleep(250);
      step(`صفحة: ${location.hostname}${location.pathname.slice(0, 50)}`);
      /* the final button was already pressed and the page moved on: only look for the confirmation, never fill or press again */
      if (task.sent) {
        const ok = await waitFor(() => arrived(true) || ALREADY.test(allText()) || /\/(thank-?you|application-(submitted|complete|confirmation)|apply\/(success|confirmation|complete))\b/i.test(location.pathname), 10000) || arrived();          // a job called «Customer Success Manager» in the address is no confirmation
        if (ok) { step("تأكد النجاح بعد انتقال الصفحة"); return done("submitted"); }
        /* another form page: that button was only a step. With him reviewing every send we may go on; automatic sending stops here */
        const more = [...document.querySelectorAll("form")].some((x) => [...x.querySelectorAll("input:not([type=hidden]):not([type=search]):not([type=submit]):not([type=button]), select, textarea")].filter((y) => vis(y) || y.type === "file").length >= 2);
        if (o.autoSubmit || !more || HA.sites.isJobPage()) { step("انضغط الإرسال وما ظهر تأكيد — ما نعيد الإرسال"); return need("unconfirmed"); }
        o.pressed = o.after = true; step("الموقع فتح صفحة ثانية بعد الضغط — نكمّل وترجع لك قبل أي إرسال");
      }
      if (captcha()) { step("اختبار تحقق (captcha)"); return need("captcha"); }
      const s = HA.sites.site();
      /* which CV goes with this application — said up front, kept in the record, and shown in the live bar */
      const ci = o.cvInfo || {}; o.cvUsed = { name: ci.name || "", tailored: !!ci.tailored, at: ci.at || null, attached: !!ci.has, site: "" };
      step(`🔎 بدأ الفحص — الوظيفة على ${s || location.hostname}`);
      step(ci.has ? `📄 السيرة المرسلة: «${ci.name || "بدون اسم"}» (${ci.tailored ? "نسخة معدّلة لهذي الوظيفة" : "سيرتك الأصلية بدون تعديل"})` : "⚠ ما فيه ملف سيرة محفوظ — التقديم بدون سيرة مرفقة");
      const wrap = async (pr) => { const r = await pr; if (r && typeof r === "object") { if (o.liPath) r.liPath = o.liPath; r.cvUsed = o.cvUsed; if (o.thanked) r.thanked = true; if (o.pressed) r.pressed = true; if (o.after) r.after = true;          // stopped on a later step than the pressed button
         if (o.answerLog?.length) r.answers = o.answerLog.slice(0, 60); } return r; };
      if (s === "linkedin") return await wrap(linkedin(o, step, need, done));
      if (s === "bayt") return await wrap(bayt(o, step, need, done));
      if (s === "jadarat") return await wrap(jadarat(o, step, need, done));
      if (s === "gulftalent" || s === "naukrigulf" || s === "indeed") return await wrap(generic(o, step, need, done, s));
      return await wrap(external(o, step, need, done));
    } catch (e) { if (e?.message === STOP) { tr.push("توقف التشغيل — ما انضغط شي بعدها"); return done("stopped"); } step("خطأ: " + String(e.message || e)); return done("failed", { reason: String(e.message || e).slice(0, 120) }); }
  }

  /* the last look before «Submit»: what we answered for THIS job, a countdown, and three buttons — send now / cancel / «I'll finish it myself». Nothing is sent while the person hovers the panel. */
  /* what the approval covers: the answers and what the form holds. Anything new after it → the person looks again */
  const gateSig = (o, root) => HA.hash(JSON.stringify([(o.answerLog || []).map((x) => [x.q, x.a]), root ? deepAll("input:not([type=hidden]):not([type=submit]):not([type=button]), select, textarea", root).filter((e) => vis(e) || e.type === "file").map((e) => [e.name || e.id || "", /^(checkbox|radio)$/.test(e.type) ? e.checked : e.value]) : [], root && !root.querySelector("input:not([type=hidden]), select, textarea") ? T(root).slice(0, 2000) : ""]));          // a window with no fields is approved by its words
  /* the answers as the page holds them NOW (an AI correction or the site itself may have changed one) */
  const shownNow = (o, root) => { const list = (o.answerLog || []).map((x) => ({ ...x })); try { for (const it of root ? HA.autofill.snapshot(root).items : []) { const x = it.value && it.value !== "(filled)" && list.find((y) => HA.norm(y.q) === HA.norm(it.q)); if (x) x.a = it.value; } } catch { /* */ } return list; };
  async function reviewGate(o, step, root, entry) {
    const sig = gateSig(o, root);
    if (o.okSig === sig) return "go";
    const auto = o.autoSubmit === true, secs = auto ? Math.max(0, Math.min(120, Number(o.reviewSecs) || 0)) : 15 * 60; if (!secs) return "go";          // default: nothing is sent until the person presses; the countdown exists only when he switched automatic sending on
    const list = shownNow(o, root), P = HA.theme.pal(await HA.theme.isDark().catch(() => true));       // the person's Light / Dark / Automatic choice
    return await new Promise((resolve) => {
      const box = document.createElement("div"); box.id = "ha-review"; box.setAttribute("dir", "rtl");
      box.style.cssText = `position:fixed;z-index:2147483647;top:12px;left:50%;transform:translateX(-50%);width:min(520px,94vw);max-height:80vh;overflow:auto;background:${P.bg};color:${P.ink};border:2px solid ${P.brand};border-radius:14px;padding:14px 16px;font:14px/1.6 system-ui,Segoe UI,Tahoma,sans-serif;box-shadow:0 10px 40px #0007`;
      const esc = (x) => String(x == null ? "" : x).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
      const rows = list.length ? list.map((a) => `<div style="margin:3px 0;border-bottom:1px dashed ${P.line};padding-bottom:3px"><div style="opacity:.8;font-size:12.5px">${esc(String(a.q).slice(0, 110))}</div><b>${esc(a.a)}</b> <span style="opacity:.6;font-size:11.5px">(${esc(a.src)})</span></div>`).join("") : '<div style="opacity:.75">ما فيه أسئلة إضافية — عبّينا بيانات الملف فقط.</div>';
      box.innerHTML = `<div style="font-weight:700;font-size:15px">قبل الإرسال — راجع تقديمك</div><div style="opacity:.85;font-size:12.5px">${esc([String(o.job?.title || "").slice(0, 70), o.job?.company].filter(Boolean).join(" — "))}${o.cvUsed?.name ? " • السيرة: " + esc(o.cvUsed.name) : ""}</div>${o.pressed ? `<div style="margin-top:6px;color:#c0453a;font-weight:600">ضغطنا زر إرسال قبل وما شفنا تأكيد. تأكد إن الطلب ما وصل قبل ما ترسل.</div>` : ""}${entry ? `<div style="margin-top:6px;font-size:12.5px">هذا أول زر تقديم في الموقع، وممكن يرسل الطلب مباشرة. إذا فتح نموذج نعبّيه ونرجع نراجعه معك.</div>` : ""}<div style="margin:8px 0">${rows}</div><div id="ha-rv-t" style="margin:6px 0;color:${P.brand};font-weight:600"></div><div style="display:flex;gap:8px;flex-wrap:wrap"><button id="ha-rv-go" style="background:${P.brand};color:${P.brandInk};border:0;border-radius:9px;padding:8px 14px;font-weight:700;cursor:pointer">قدّم الحين</button><button id="ha-rv-edit" style="background:#e0a82b;color:#321;border:0;border-radius:9px;padding:8px 14px;font-weight:700;cursor:pointer">أوقف — أعدّل بنفسي</button><button id="ha-rv-no" style="background:#c0453a;color:#fff;border:0;border-radius:9px;padding:8px 14px;font-weight:700;cursor:pointer">إلغاء التقديم</button></div>`;
      document.documentElement.appendChild(box);
      let left = secs, paused = false, fin = false;
      const t = box.querySelector("#ha-rv-t"), paint = () => { t.textContent = !auto ? "ما ينرسل شي إلا إذا ضغطت «قدّم الحين»" : paused ? "متوقف مؤقتاً لأنك على اللوحة — اضغط «قدّم الحين» لما تجهز" : `يُرسل تلقائياً بعد ${left} ث`; };
      const end = (v) => { if (fin) return; fin = true; closePanel = null; clearInterval(iv); box.remove(); if (v === "go") o.okSig = sig; resolve(v); };
      closePanel = () => end("stopped");
      box.addEventListener("mouseenter", () => { paused = true; paint(); }); box.addEventListener("mouseleave", () => { paused = false; paint(); });
      const mine = (v) => (e) => { if (e.isTrusted) end(v); };          // a real press by the person — never the page's own script
      box.querySelector("#ha-rv-go").onclick = mine("go"); box.querySelector("#ha-rv-no").onclick = mine("cancel"); box.querySelector("#ha-rv-edit").onclick = mine("edit");
      let beat = 0;
      const iv = setInterval(() => { if (++beat % 5 === 0) permit().catch(() => end("stopped")); if (paused && auto) return; left--; if (left <= 0) end(auto ? "go" : "late"); else paint(); }, 1000); paint();
      step(auto ? `⏳ لوحة المراجعة قبل الإرسال (${secs} ث) — تقدر تلغي أو تعدّل بنفسك` : "🧐 الطلب جاهز — راجعه في الصفحة واضغط «قدّم الحين»");
    });
  }

  /* the one door to a final button in a normal run: null = the person agreed (or switched automatic sending on), else the result to return */
  async function gateStop(o, step, need, root, entry) {
    let g = "";
    for (let k = 0; k < 4; k++) {
      g = await reviewGate(o, step, root?.(), entry); if (g !== "go") break;
      if (o.autoSubmit) return null;
      await HA.userGate.wait();                              // he has just used the mouse: the form may change while we wait
      if (gateSig(o, root?.()) === o.okSig) return null;
      step("تغيّر النموذج بعد مراجعتك — راجعه مرة ثانية");
    }
    if (g === "stopped") throw new Error(STOP);
    if (g === "go") g = "late";
    if (g === "cancel") { step("ألغيت التقديم من لوحة المراجعة — ما أُرسل شي"); return need("cancelled"); }
    if (g === "late") { step("انتظرنا مراجعتك وما ضغطت — الطلب معبّى وما انرسل"); return need("final", { keepOpen: true }); }
    step("أوقفنا قبل الإرسال — عدّل بنفسك واضغط Submit"); return need("review_edit", { keepOpen: true });
  }

  /* Dry-Run: everything up to the final button is done; that button is marked (the background draws the fx highlight on it), never pressed, and the tab stays open */
  /* stop on the final button and leave it to the person. mine = a normal run where the person chose to press it (LinkedIn with «أرسل الطلب عني» off); otherwise a diagnostics-page run */
  /* a job board's first «Apply» may send the application in one click: a simulation stops before it, a normal run asks first */
  async function entryStop(o, btn, step, need, done) {
    if (o.dryRun) { step(`زر «${T(btn).slice(0, 30)}» ممكن يقدّم بضغطة وحدة — المحاكاة توقف قبله`); return pauseAtFinal(o, btn, step, (s, x) => done(s, { ...x, entry: true })); }
    return gateStop(o, step, need, null, true);
  }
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

  /* ---------- «يفهم الصفحة مثل الإنسان» ----------
     After the rules filled a step, ONE quick AI look at the whole step (every question, what it holds now, the page's errors) — like a person checking
     before «Next»: fills what is empty but answerable, corrects a wrong mapping / choice, answers what the page flagged. Only with the AI agent on and
     «يجاوب الذكاء الاصطناعي» not switched off; never a sensitive field, a password, a file or a checkbox (lib/autofill.js → snapshot). */
  async function aiLook(root, o, step) {
    const snap = HA.autofill.snapshot(root); if (!snap.items.length) return [];
    const t0 = Date.now(), res = await HA.ext.runtime.sendMessage({ type: "ai:look", items: snap.items, jobTitle: o.job?.title || "", company: o.job?.company || "" }).catch(() => null);
    const secs = Math.round((Date.now() - t0) / 1000);
    if (!res?.ok) return [];
    const done = [];
    for (const f of res.fixes || []) { const x = snap.items[f.id]; if (x && (await HA.autofill.applyFix(snap, f.id, f.value).catch(() => false))) done.push({ q: x.q, a: f.value, was: x.value, why: f.why }); }
    DL?.apply("info", `[LOOK] AI looked at ${snap.items.length} fields in ${secs}s — ${done.length} fixed`, { job: o.job?.title, url: location.href, did: { fixes: done.slice(0, 20).map((d) => DL.pair(d.q, d.a)) } });
    step(done.length ? `👀 راجعنا الصفحة (${secs} ث) وصلّحنا ${done.length}: ${done.map((d) => `«${String(d.q).slice(0, 40)}» ← ${String(d.a).slice(0, 30)}${d.why ? ` (${String(d.why).slice(0, 40)})` : ""}`).join(" • ")}` : `👀 راجعنا الصفحة (${secs} ث) — كل شي صحيح`);
    return done;
  }

  /* ---------- shared: walk a (possibly multi-step) form until it is submitted ---------- */
  async function walkForm(o, root, step, need, done, cfg) {
    let lastSig = ""; const nextHealed = new Set(); let forced = null, relaxed = null; const unsure = new WeakSet();
    /* may this «Next» send the application? its words, the page's own note, or a button we could not name */
    const maySend = (b) => FINALISH.test(LBL(b)) || unsure.has(b) || !!HA.agreement?.clickSends((cfg.root() || root).innerText || (document.body.innerText || ""));          // with its line breaks: two lines are two sentences
    // forced: a button the engineer found when the usual words matched none
    for (let i = 0; i < cfg.maxSteps; i++) {
      const cur = cfg.root();
      if (cur) root = cur;
      if (!cur) { const ok = SUCCESS.test(allText()) || cfg.gone?.(); step(ok ? "اختفى النموذج مع علامة نجاح" : "اختفى النموذج بدون تأكيد"); return ok ? done("submitted") : need("unconfirmed"); }
      if (SUCCESS.test(T(root)) && !findBtn(root, cfg.next) && !findBtn(root, cfg.submit)) { step("رسالة نجاح داخل النموذج"); cfg.close?.(root); return done("submitted"); }
      if (i === 0 && SUCCESS.test(allText())) o.thanked = true; else if (i === 0) { try { ext.runtime.sendMessage({ type: "apply:opened", taskId: o.taskId })?.catch?.(() => {}); } catch { /* */ } }          // the first «Apply» only opened this form (with words of thanks on the page it may have sent: the mark stays)
      { const safe = findBtn(root, /^continue applying$/i); if (safe && /safety|reminder/i.test(T(root).slice(0, 600)) && i < 12) { step("تنبيه أمان من لنكدن — نضغط «Continue applying»"); await gclick(safe); await HA.sleep(1500); continue; } }
      await waitFor(() => realControls(cfg.root() || root) > 0, 20000);         // a step that is still loading is not an empty step (a lone «Dismiss» button does not count)
      await HA.userGate.wait();
      const fillArgs = () => ({ profile: o.profile, cvFile: o.cvFile, photoFile: o.photoFile, docs: o.docs, answers: o.answers, cvText: o.cvText, jobText: o.jobText, jobTitle: o.job?.title || "", note: (m) => step("💬 " + m), ...(cfg.fillOpts?.(root) || {}) });
      const r = await Promise.race([HA.autofill.fillIn(root, fillArgs()), HA.sleep(90000).then(() => null)]);          // a fill that never ends must not hold the whole run
      if (!r) { DL?.apply("warn", `fill stalled 90 s at field «${HA.autofill.at || "?"}»`, { job: o.job?.title, url: location.href }); step("⚠ التعبئة علقت — نرجّع الطلب لك تكمّله"); return need("unconfirmed"); }
      /* questions with no saved answer: the AI (when the person set an API key) answers them from the CV / profile ONLY — a fact it cannot find stays UNKNOWN and goes back to the person */
      if (r.unknown.length && o.aiForms !== false) {
        const ask = r.unknown.filter((u) => u.q && !HA.SENSITIVE_Q.test(u.q) && !/حقل حساس|موافقتك على شروط/.test(u.why || "")).map((u) => ({ q: u.q, options: u.options || [] }));
        if (ask.length) {
          step(`🤖 ${ask.length} سؤال بلا إجابة محفوظة — نسأل الذكاء الاصطناعي (من سيرتك فقط)…`);
          const ai = await HA.ext.runtime.sendMessage({ type: "ai:answers", questions: ask, jobTitle: o.job?.title || "", company: o.job?.company || "" }).catch(() => null);
          if (ai?.answers?.length) {
            o.answers = { ...o.answers, custom: [...(o.answers?.custom || []), ...ai.answers.map((a) => ({ k: a.q, a: a.a, ai: true, co: o.job?.company || "" }))] };
            step("🤖 جاوب من سيرتك: " + ai.answers.map((a) => `«${String(a.q).slice(0, 40)}» ← ${String(a.a).slice(0, 30)}`).join(" • "));
            const r2 = await HA.autofill.fillIn(root, { profile: o.profile, cvFile: o.cvFile, photoFile: o.photoFile, docs: o.docs, answers: o.answers, cvText: o.cvText, jobText: o.jobText, jobTitle: o.job?.title || "", note: (m) => step("💬 " + m), upload: false, ...(cfg.fillOpts?.(root) || {}), });
            r.filled.push(...r2.filled); r.detail = [...(r.detail || []), ...(r2.detail || [])]; r.unknown = r2.unknown; r.stuck = [...(r.stuck || []), ...(r2.stuck || [])];
          } else if (ai && ai.why === "no_ai") step("ما فيه مفتاح API شغّال — نرجّع الأسئلة لك (أضف المفتاح من الإعدادات عشان يجاوب عنك)");
          else if (ai?.ok) step("الذكاء الاصطناعي ما لقى الجواب في سيرتك — يرجع لك السؤال بدل ما يخمّن");
        }
      }
      if (o.aiForms !== false) {
        const fixed = await aiLook(root, o, step), was = (q) => fixed.some((d) => HA.norm(d.q) === HA.norm(q));
        if (r.stuck?.length) { const now = HA.autofill.snapshot(root).items; r.stuck = r.stuck.filter((x) => !now.some((it) => HA.norm(it.q) === HA.norm(x.q) && it.value && HA.norm(it.value) === HA.norm(x.want))); }      // a re-drawn field that DOES show the answer now is not stuck
        if (fixed.length) { r.filled.push(...fixed.map((d) => d.q)); r.detail = [...(r.detail || []), ...fixed.map((d) => ({ q: d.q, a: d.a, src: "AI" }))]; r.unknown = r.unknown.filter((u) => !was(u.q)); r.stuck = (r.stuck || []).filter((x) => !was(x.q)); }
      }
      DL?.apply("scan", `form step ${i + 1}: what the page shows`, { job: o.job?.title, url: location.href, sees: devSees(root) });
      DL?.fill("fill", `form step ${i + 1}: filled ${r.filled.length}${r.unknown.length ? `, ${r.unknown.length} unanswered` : ""}`, { job: o.job?.title, url: location.href, did: { values: (r.detail || []).slice(0, 40).map((d) => DL.pair(d.q, d.a)), filledLabels: r.filled.slice(0, 40), files: r.files || [], unanswered: r.unknown.slice(0, 20).map((u) => `${u.q}${u.why ? " — " + u.why : ""}`) } });
      for (const d of r.detail || []) {          // the newest answer to a question is the one kept and reviewed
        const old = (o.answerLog ||= []).find((x) => x.q === d.q); if (old && old.a === d.a) continue;
        if (old) Object.assign(old, { a: d.a, src: d.src }); else o.answerLog.push({ ...d });
        step(`✍️ «${String(d.q).slice(0, 55)}» ← ${String(d.a).slice(0, 40)} (${d.src})`);
      }
      step(`خطوة ${i + 1}: عبّينا ${r.filled.length}${r.files?.length ? " + " + r.files.join("، ") : ""}${r.unknown.length ? `، بلا إجابة ${r.unknown.length}` : ""}`);
      { const af = await cfg.afterFill?.(root); if (af?.need) return need(af.need, { questions: [{ q: af.q, why: af.why }] }); }
      /* self-debug step 3: fields the page kept throwing away (after retry + re-scan) go to the AI agent with the exact reason (background/auto.js → agentLane) */
      if (r.stuck?.length) { step(`🛠 Self-Debug: ${r.stuck.length} حقل ما ثبتت قيمته بعد إعادة المحاولة — نسلّمه للوكيل الذكي: ${r.stuck.map((x) => "«" + String(x.q).slice(0, 40) + "»").join("، ")}`); return need("selfheal", { questions: r.stuck.map((x) => ({ q: x.q, why: "Self-Debug: " + x.why })) }); }
      if (r.unknown.length) return need("questions", { questions: r.unknown });
      if (captcha()) return need("captcha");
      const fin = forced && FINALISH.test(LBL(forced)) ? forced : null; if (fin) forced = null;      // a final-looking button found by the engineer goes through the same final-submit rules
      const submit = findBtn(root, cfg.submit) || fin;
      if (submit) {
        if (o.dryRun || cfg.userSubmits) return pauseAtFinal(o, submit, step, done, !o.dryRun);
        { const stop = await gateStop(o, step, need, () => cfg.root() || root); if (stop) return stop; }
        step(`ضغط «${T(submit).slice(0, 30)}»`); o.after = false;
        const okLines = () => allText().split("\n").map((x) => x.trim()).filter((x) => SUCCESS.test(x)), had = new Set(okLines()), fresh = () => okLines().some((x) => !had.has(x));          // words that were there before the press confirm nothing
        await gclick(submit, "final submit (confirmed)", "final");
        const ok = await waitFor(() => fresh() || cfg.success?.() || !cfg.root() || /thank|success|confirmation|applied/i.test(location.pathname + location.search), 14000);
        if (ok && (fresh() || cfg.success?.())) { step("تأكد النجاح"); cfg.close?.(cfg.root()); return done("submitted"); }
        const errs = [...deepAll('[role=alert], .artdeco-inline-feedback--error, .error, [class*="error" i]')].filter(vis).map(T).filter(Boolean).slice(0, 4);
        if (errs.length) { step("أخطاء بعد الإرسال: " + errs.join(" | ")); return need("validation", { questions: errs.map((q) => ({ q, why: "الموقع رفض الإرسال" })) }); }
        step(ok ? "اختفى النموذج لكن بدون نص تأكيد" : "ما ظهر تأكيد بعد الإرسال");
        return need("unconfirmed");
      }
      const nxt = forced || findBtn(root, cfg.next); forced = null;
      if (!nxt) {
        const again = await waitFor(() => { const rr = cfg.root() || root; return findBtn(rr, cfg.submit) || findBtn(rr, cfg.next); }, 8000);       // maybe still drawing: look once more
        if (again) { i--; continue; }
        {
          const r0 = cfg.root() || root;
          const healed = await engineer({ ar: "ما لقينا زر التالي أو الإرسال", en: "no Next / Submit button" }, step, o,
            `buttons in the form: ${deepAll(BTN, r0).filter(vis).map((e) => LBL(e).slice(0, 20)).filter(Boolean).slice(0, 8).join(" | ") || "none"}${errorsIn(r0).length ? "; errors: " + errorsIn(r0).join(" | ") : ""}`,
            [["سكّرنا نافذة منبثقة فوق النموذج", "closed a pop-up over the form", async () => closeOverlays(cfg.root() || root) > 0 && (await HA.sleep(800), true)],
             ["نزلنا لآخر النموذج (الزر كان تحت)", "scrolled to the end of the form", () => scrollEnd(cfg.root() || root)],
             ["استخدمنا زر الإرسال الأساسي للنموذج (type=submit)", "used the form's own submit-type button", () => { relaxed = relaxedBtn(cfg.root() || root); return !!relaxed; }]],
            () => { const r1 = cfg.root() || root; return findBtn(r1, cfg.submit) || findBtn(r1, cfg.next) || relaxed; });
          if (healed) { if (healed === relaxed) { forced = relaxed; unsure.add(relaxed); } relaxed = null; i--; continue; }
        }
        const rr = cfg.root() || root;
        step("ما لقينا زر التالي/الإرسال — الأزرار: " + deepAll(BTN, rr).filter(vis).map((e) => (T(e) || e.getAttribute("aria-label") || "").slice(0, 24)).filter(Boolean).slice(0, 10).join(" | ") + " — نص النافذة: «" + T(rr).slice(0, 160) + "» (" + String(rr.tagName || "").toLowerCase() + "." + String(rr.className || "").toString().slice(0, 40) + ")");
        return (logMiss("next / submit", o.job?.title), need("no_button"));
      }
      const sig = T(root).slice(0, 300) + root.querySelectorAll("input,select,textarea").length;
      /* the step did not move: the engineer tries the likely causes one by one (site validation → re-fill; a pop-up over the button → close it; a click the page ignored → real browser click) */
      if (sig === lastSig && i > 0 && !nextHealed.has(sig)) {
        nextHealed.add(sig);
        const sigNow = () => { const rr = cfg.root(); return rr ? T(rr).slice(0, 300) + rr.querySelectorAll("input,select,textarea").length : "gone"; };
        const press = async () => { if (maySend(nxt)) return false; await gclick(nxt, "next step (retry)"); await waitFor(() => sigNow() !== sig, 5000); };
        const errs0 = errorsIn(root);
        const moved = await engineer({ ar: `«${T(nxt).slice(0, 30)}» ما حرّك النموذج`, en: `«${T(nxt).slice(0, 30)}» did not move the form` }, step, o,
          errs0.length ? "site validation: " + errs0.join(" | ") : "no error shown — the click was ignored (covered / needs a real click)",
          [["الذكاء الاصطناعي قرأ أخطاء الموقع وصحّح الأجوبة ثم ضغطنا", "AI read the site's errors, corrected the answers and pressed again", async () => { if (!errs0.length || o.aiForms === false) return false; const fx = await aiLook(root, o, step); if (!fx.length) return false; return press(); }],
           ["عبّينا الخطوة من جديد ثم ضغطنا", "re-filled this step and pressed again", async () => { if (!errs0.length) return false; const r2 = await HA.autofill.fillIn(root, fillArgs()); if (!r2.filled.length) return false; return press(); }],
           ["سكّرنا نافذة كانت فوق الزر ثم ضغطنا", "closed a pop-up over the button and pressed again", async () => { if (!closeOverlays(root)) return false; await HA.sleep(600); return press(); }],
           ["ضغطة متصفح حقيقية", "real browser click", async () => { if (maySend(nxt)) return false; await permit(); const tc = await trustedClick(nxt); if (!tc?.ok) for (const t of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) nxt.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, composed: true, view: window })); await waitFor(() => sigNow() !== sig, 6000); }]],
          () => sigNow() !== sig);
        if (moved) { remember("next", nxt); await HA.sleep(700); continue; }
      }
      if (sig === lastSig && i > 0) { const errs = [...root.querySelectorAll('[role=alert], .artdeco-inline-feedback--error, [class*="error" i]')].filter(vis).map(T).filter(Boolean).slice(0, 4); step("الخطوة ما تقدمت"); return need("validation", { questions: errs.map((q) => ({ q, why: "الموقع يطلب تصحيحاً" })) }); }
      lastSig = sig;
      if ((o.dryRun || cfg.userSubmits) && maySend(nxt)) { DL?.safety("pause", `«${LBL(nxt).slice(0, 40)}» looks like the final submit (not a plain Next) — not pressed`, { job: o.job?.title, url: location.href }); return pauseAtFinal(o, nxt, step, done, !o.dryRun); }
      const sendy = maySend(nxt) ? (unsure.has(nxt) ? "maybe" : "final") : "";
      if (sendy) { const stop = await gateStop(o, step, need, () => cfg.root() || root); if (stop) return stop; }          // a «Next» that really sends
      step(`ضغط «${T(nxt).slice(0, 30)}»`); if (sendy) o.after = false; await gclick(nxt, "next step", sendy);
      if (await waitFor(() => { const rr = cfg.root(); return !rr || T(rr).slice(0, 300) + rr.querySelectorAll("input,select,textarea").length !== sig; }, 6000)) { remember("next", nxt); if (sendy === "final" && cfg.root() && realControls(cfg.root()) > 0 && !SUCCESS.test(allText())) o.pressed = o.after = true; }      // it worked: next time on this site this label wins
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
    const MODAL = '[data-testid="dialog-content"], .jobs-easy-apply-modal, [role="dialog"][aria-labelledby*="easy-apply"], [data-test-modal-id="easy-apply-modal"], div[role="dialog"], [role="dialog"], [aria-modal="true"], dialog[open], .artdeco-modal, [class*="artdeco-modal" i], [class*="easy-apply" i][class*="modal" i]';
    const MSGISH = /msg-overlay|messaging|compose message|you are on the messaging overlay|conversation list/i;
    const APPLYISH = /application (?:was )?(?:sent|submitted)|your application|apply to |contact info|submit application|review your application|additional questions|phone country code|mobile phone number|email address|resume|work experience|home address|voluntary self|equal employment|التقديم على|معلومات الاتصال|إرسال الطلب|مراجعة طلبك/i;
    const looksApply = (e) => { if (!e) return false; const own = `${e.className || ""} ${e.id || ""} ${e.getAttribute?.("aria-label") || ""}`; if (/jobs-easy-apply-modal|easy-apply-modal|easy-apply/i.test(own) && !MSGISH.test(own)) return true; if (MSGISH.test(own)) return false; const t = T(e); return APPLYISH.test(t.slice(0, 2500)) && !/you are on the messaging overlay|compose message/i.test(t.slice(0, 600)); };
    const byHeading = () => {           // no dialog markup we know: find the form by its heading, then the nearest container that has the Next/Review/Submit button
      for (const hd of deepAll("h1, h2, h3, [role=heading]").filter((e) => vis(e) && /^(apply to\b|contact info|review your application|additional questions|resume|work experience|education)/i.test(T(e)))) {
        let c = hd.parentElement; for (let k = 0; k < 9 && c; k++, c = c.parentElement) if (deepAll("button, [role=button]", c).some((b) => vis(b) && /^(next|review|submit application|continue|التالي)|submit application|review/i.test(`${T(b)} ${b.getAttribute("aria-label") || ""}`))) return c;
      }
      return null;
    };
    const STRONG = '[data-testid="dialog-content"], .jobs-easy-apply-modal, [role="dialog"][aria-labelledby*="easy-apply"], [data-test-modal-id="easy-apply-modal"], [role="dialog"], [aria-modal="true"], dialog[open]';
    const hasNext = (e) => deepAll("button, [role=button]", e).some((b) => vis(b) && /^(next|review|submit|continue|done|dismiss|التالي)|submit application|review/i.test(`${T(b)} ${b.getAttribute("aria-label") || ""}`));
    const modalNow = () => {
      const cands = deepAll(STRONG).filter((e) => vis(e) && looksApply(e));
      return cands.find((e) => realControls(e) > 0)                                   // the pop-up that really has the form, not a header-only shell
        || deepAll(MODAL).filter((e) => vis(e) && looksApply(e) && hasNext(e) && realControls(e) > 0).sort((a, b) => T(a).length - T(b).length)[0]
        || byHeading() || cands[0] || null;
    };
    const modalPre = () => modalNow();
    const easy = modalPre() ? null : await waitFor(liEasy, 12000);          // the form may already be open (the page was reloaded into «…/apply/?openSDUIApplyFlow=true» by the previous try)
    if (LI_LIMIT.test(bodyText().slice(0, 6000))) { step("لنكدن: وصلت حد التقديم السهل اليومي — نوقف لنكدن لليوم ونكمّل باقي المواقع"); return need("daily_limit"); }
    if (easy || modalPre()) o.liPath = "easy";
    if (!o.liPath) {
      if (ALREADY.test(bodyText()) || findBtn(document, /^applied$|^تم التقديم$/i)) { step("مقدّم مسبقاً"); return done("already"); }
      if (HA.currentPostingClosed?.() ?? CLOSED.test(bodyText().slice(0, 4000))) { step("الوظيفة مغلقة"); return done("closed"); }
      const EXT_RE = /^apply$|^apply (on|to|at|now)\b|^تقديم$|^التقديم/i;       // the visible text OR the aria-label on its own (a merged «Apply Apply on company website» would match neither anchor)
      const ext_ = deepAll(BTN + ', a[href*="/safety/go"], a[aria-label^="apply" i], a[aria-label^="تقديم"]').filter((e) => vis(e) && !e.disabled && e.getAttribute("aria-disabled") !== "true" && !/easy apply|تقديم سريع/i.test(`${T(e)} ${e.getAttribute("aria-label") || ""}`) && !e.closest("nav, header, [role=navigation]")).find((e) => EXT_RE.test(T(e).trim()) || EXT_RE.test((e.getAttribute("aria-label") || "").trim()));
      if (ext_) {                                  // «Apply» (not Easy Apply) leads to the company's own page: hand over its REAL address (LinkedIn wraps it in /safety/go/?url=…)
        const unwrap = (h) => { try { const u = new URL(h, location.href); return /\/safety\/go/.test(u.pathname) && u.searchParams.get("url") ? u.searchParams.get("url") : u.href; } catch { return ""; } };
        const raw = ext_.getAttribute("href") || document.querySelector('a[href*="/safety/go"]')?.getAttribute("href") || "";
        const real = raw && !/^(javascript|#)/.test(raw) ? unwrap(raw) : "";
        if (!o.liExternal) { step("هذي وظيفة تقديمها على موقع الشركة (مو Easy Apply) — التركيز الحين على Easy Apply، تركناها لك"); return need("external_li"); }
        if (!real) {                                 // a <button>: the real address only exists once LinkedIn opens the company's page — click it and let the background read that tab
          step("زر «Apply» خارجي (مو Easy Apply) — نضغطه ونلقط رابط موقع الشركة اللي يفتحه لنكدن");
          let opened = false;
          if (o.trusted !== false) { const tc = await trustedClick(ext_); opened = !!tc?.ok; }          // a real click from the browser: a script click has no «user activation», so LinkedIn's window.open could be blocked as a pop-up
          if (!opened) await gclick(ext_);
          { const at = location.href; for (let w = 0; w < 10 && location.href === at && !findBtn(document, /^continue( applying)?$|^متابعة$/i); w++) await HA.sleep(250); }          // the confirm dialog or the new page, 2.5 s at most
          const dlg = findBtn(document, /^continue( applying)?$|^متابعة$/i); if (dlg && /leave|external|company|website|linkedin/i.test(allText().slice(0, 3000))) { step("نافذة تأكيد من لنكدن — نضغط «Continue»"); try { await gclick(dlg); } catch { /* */ } await HA.sleep(1500); }
          return need("external", { url: "" });
        }
        step("التقديم عبر موقع الشركة: " + real.slice(0, 80)); return need("external", { url: real });
      }
      step("ما لقينا زر التقديم — الأزرار الظاهرة: " + deepAll(BTN).filter(vis).map((e) => T(e).slice(0, 22) || (e.getAttribute("aria-label") || "").slice(0, 22)).filter(Boolean).slice(0, 14).join(" | "));
      return (logMiss("apply button", o.job?.title), need("no_apply_button"));
    }
    /* does the CV meet what this job asks? (years / degree / required certificates / key skills) — before anything is opened or sent */
    if (o.reqCheck !== false) {
      const c = reqCheck(jobText(), o.cvText, o.profile, o.answers);
      if (c.skipped) step("فحص السيرة: ما قدرنا نقرأ متطلبات الوظيفة — نكمّل");
      else if (c.unmet.length || c.unknown.length) {
        const why = [...c.unmet.map((u) => u.why), ...c.unknown.map((u) => u.q)].join(" • ");
        if (o.dryRun) step("فحص السيرة ✗ (محاكاة، نكمّل للتجربة): " + why);
        else { step("فحص السيرة ✗ " + why); return c.unmet.length ? need("requirements", { check: c }) : need("fit_unknown", { questions: c.unknown, check: c }); }
      }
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
    const liFollow = (await HA.store.get("settings", {}))?.apply?.liFollow === true;
    const res = await walkForm(o, modal, step, need, done, {
      maxSteps: 14, root: modalSel, userSubmits: !liSubmit,
      submit: /submit application|إرسال الطلب|تقديم الطلب|إرسال طلب/i, next: /^(review|next|continue)|review your application|continue to next step|التالي|مراجعة|متابعة/i,
      /* LinkedIn keeps resumes from earlier applications (maybe a different version, maybe not ATS-friendly). We never pick one of them blindly:
         we upload OUR file (original or tailored for this job), then make sure the selected card is ours — otherwise we stop and tell the person. */
      afterFill: async (m) => {
        /* «Follow <company> to stay up to date»: unticked unless the person switched on «LinkedIn · تابع الشركة» (settings.apply.liFollow) */
        const follow = [...m.querySelectorAll('input[type=checkbox]')].filter((c) => /follow-?company/i.test(c.id || "") || /^follow\b|to stay up to date|تابع (ال)?شركة|متابعة (ال)?شركة/i.test(T(c.closest("label") || (c.id && m.querySelector(`label[for="${CSS.escape(c.id)}"]`)) || c.parentElement || c)));
        for (const f of follow) if (f.checked !== liFollow) { f.click(); await HA.sleep(150); if (f.checked !== liFollow) { try { (f.closest("label") || f.parentElement)?.click(); } catch { /* */ } } }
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
      success: () => !!findBtn(document, /^applied$/i),
      close: () => { const d = findBtn(document, /^(done|dismiss|close)$|^تم$|^إغلاق$/i) || deepOne('button[aria-label="Dismiss"], button[aria-label="إغلاق"]'); if (d) d.click(); },
    });
    return res;
  }

  /* ---------- Bayt: job page → Easy Apply link → (register/login | form) ---------- */
  async function bayt(o, step, need, done) {
    if (/\/(register|login|signin|sign-in)/i.test(location.pathname)) { step("وصلنا لصفحة تسجيل/دخول Bayt"); return need("login"); }
    /* Bayt's «You're about to leave Bayt» page: its «Skip CV download and apply» link goes to the company site — never «Download CV and apply» (nothing is downloaded) */
    if (/\/job\/apply\/external\/\d+/.test(location.pathname)) {
      const links = [...document.querySelectorAll("a[onclick*=openNewTab]")], a = links.find((x) => /skip/i.test(T(x))) || links.find((x) => !/download/i.test(T(x)));
      let url = ""; try { const m = a && /openNewTab\(\s*['"]([^'"]+)/.exec(a.getAttribute("onclick")); url = m ? new URL(m[1], location.href).href : ""; } catch { /* */ }
      step(url ? "Bayt: صفحة «تغادر Bayt» — نروح لموقع الشركة بدون تنزيل السيرة" : "Bayt: صفحة «تغادر Bayt» بدون رابط لموقع الشركة");
      return need("external", { url });
    }
    const isJob = /\/jobs\/[^/]+-\d{5,}\/?/.test(location.pathname);
    if (isJob) {
      const body = document.body.innerText;
      if (ALREADY.test(body)) return done("already");
      if (CLOSED.test(body.slice(0, 4000))) return done("closed");
      const findApply = () => findBtn(document, /apply|تقديم|قدم/i, { not: /alert|share|save/i });

      const btn = (await waitFor(findApply, 8000)) || (await healFind(o, step, findApply));
      if (!btn) { step("ما لقينا زر التقديم"); return (logMiss("apply button", o.job?.title), need("no_apply_button")); }
      /* «Apply on company site» / «Apply via link»: the application is on the employer's own site — hand its address to the company-site lane (no Bayt form to wait for) */
      if (/company (site|website)|apply via link|external|موقع الشركة/i.test(`${T(btn)} ${btn.getAttribute("aria-label") || ""}`)) {
        const href = btn.getAttribute("href") || btn.closest("a")?.getAttribute("href") || ""; let url = ""; try { url = href && !/^(javascript|#)/.test(href) ? new URL(href, location.href).href : ""; } catch { /* */ }
        if (url && !/(^|\.)bayt\.com$/i.test(new URL(url).hostname)) { step("التقديم عبر موقع الشركة: " + url.slice(0, 80)); return need("external", { url }); }
        const DL0 = new Set(document.querySelectorAll('[role="dialog"], dialog[open], [class*="modal"]'));
        step(`ضغط «${T(btn).slice(0, 30)}» — يفتح موقع الشركة`); try { await gclick(btn); } catch { /* */ }
        /* a window Bayt shows first («you are leaving Bayt» / sign-in): its outside link is the company site; else say what it shows */
        const pop = await waitFor(() => [...document.querySelectorAll('[role="dialog"], dialog[open], [class*="modal"]')].find((d) => !DL0.has(d) && vis(d) && T(d).trim()), 3000);
        if (pop) {
          const out = [...pop.querySelectorAll("a[href]")].map((x) => { try { return new URL(x.getAttribute("href"), location.href); } catch { return null; } }).find((u) => u && /^https?:$/.test(u.protocol) && !/(^|\.)bayt\.com$/i.test(u.hostname));
          if (out) { step("التقديم عبر موقع الشركة: " + out.href.slice(0, 80)); return need("external", { url: out.href }); }
          if (pop.querySelector("input[type=password]") || /sign in|log in|login|register|تسجيل الدخول/i.test(T(pop).slice(0, 300))) { step("Bayt طلب تسجيل الدخول قبل موقع الشركة"); return need("login"); }
          step("بعد الضغط طلعت نافذة: «" + T(pop).replace(/\s+/g, " ").slice(0, 140) + "»");
        }
        return need("external", { url: "" });
      }
      { const stop = await entryStop(o, btn, step, need, done); if (stop) return stop; }
      step(`ضغط «${T(btn).slice(0, 30)}»`);
      const CTRL = "input:not([type=hidden]), select, textarea", before = new Set(document.querySelectorAll(CTRL));      // fields on the page before the click: the form is whatever NEW fields appear (Bayt may open it in a panel that is no «dialog»)
      const u0 = location.href; await gclick(btn, "apply (approved)", "entry");
      /* the pop-up with the FORM in it — not the first empty shell / loading box (it showed «0 fields, 0 buttons»): wait for one that has controls, else take the shell */
      const DLG = '[role="dialog"], dialog[open], .modal.is-open, [class*="modal"][class*="open"]', COOKIE = /cookie|consent|gdpr|privacy (settings|preferences)|ملفات تعريف الارتباط|baytgpt|filter jobs with/i, shells = () => [...document.querySelectorAll(DLG)].filter((d) => vis(d) && !COOKIE.test(`${d.id} ${typeof d.className === "string" ? d.className : ""} ${d.getAttribute("aria-label") || ""} ${T(d).slice(0, 300)}`));      // the cookie-settings window is a dialog too: never the form
      const oldDlg = new Set(document.querySelectorAll(DLG));
      const fresh = () => { const e = [...document.querySelectorAll(CTRL)].find((x) => !before.has(x) && vis(x) && x.type !== "search" && !x.closest("[role=search], header, nav, form[action*=search i], form[action*=jobs i]") && !/search|filter|keyword|بحث/i.test(`${x.name} ${x.placeholder} ${x.getAttribute("aria-label") || ""}`) && !COOKIE.test(T(x.closest(DLG) || document.createElement("i")).slice(0, 300))); return e && (e.closest("form, " + DLG + ", [class*=popup], [class*=drawer], [class*=panel], [class*=apply]") || e.closest("section, main") || document); };
      const dlg = (await waitFor(() => (location.href !== u0 ? "nav" : SUCCESS.test(allText()) ? "ok" : shells().find((d) => !oldDlg.has(d) && d.querySelector("input:not([type=hidden]), select, textarea, button, [role=button]")) || fresh()), 12000)) || shells().find((d) => !oldDlg.has(d)) || null;      // only a window that opened AFTER the click (Bayt keeps its «BaytGPT» filter panel open on the page)
      if (dlg === "ok") { step("تأكد النجاح"); return done("submitted"); }
      if (dlg && dlg !== "nav" && dlg.querySelector?.("input[type=password]")) { step("Bayt طلب تسجيل الدخول"); return need("login"); }
      if (dlg === "nav" || !dlg) { step(dlg ? "انتقلنا لصفحة التقديم" : "ما صار شي بعد الضغط"); return dlg ? { status: "navigated", trace: [] } : need(o.autoSubmit ? "unconfirmed" : "no_apply_response"); }          // with automatic sending a second press could send twice
      return walkForm(o, dlg, step, need, done, bFormCfg(dlg));
    }
    const root = document.querySelector("form[action*='apply' i], main form, form") || document;
    return walkForm(o, root, step, need, done, bFormCfg(root));
  }
  const bFormCfg = (root) => ({ maxSteps: 8, root: () => (root === document || document.contains(root) ? root : null), submit: /submit|send application|apply now|confirm|إرسال|ارسال|تقديم|قدّم|تأكيد/i, next: /next|continue|التالي|متابعة/i });

  /* ---------- Jadarat: job page → «تقديم» → (confirmation dialog) ---------- */
  async function jadarat(o, step, need, done) {
    /* Jadarat sometimes answers with its own error page (_error.html, a «RELOAD» button) — often right after a sign-in: open the job again, at most 3 times */
    if (/\/_error\.html/i.test(location.pathname)) {
      if ((o.hops || 0) > 3 || !/^https:\/\/(www\.)?jadarat\.sa\//i.test(o.job?.url || "")) { step("جدارات رجّعت صفحة خطأ أكثر من مرة"); return need("site_error"); }
      step("جدارات رجّعت صفحة خطأ — نعيد فتح الإعلان"); await HA.sleep(2500); location.assign(o.job.url); await HA.sleep(15000); return { status: "navigated", trace: [] };
    }
    if (/#ha-j=/.test(location.href)) {                 // an ad from «الإعلانات الوظيفية»: open it from the list first
      step("جدارات: نفتح الإعلان من «الإعلانات الوظيفية»");
      const r = await HA.sites.ready(); if (r && r.ok === false) {
        step(r.why);
        if (document.visibilityState === "hidden") { step("جدارات ما ترسم القائمة والتبويب في الخلفية"); return need("hidden"); }          // the engine tries once more with the tab in front
        return /انتهى|انحذف/.test(r.why) ? done("closed") : need("no_apply_button");
      }
    }
    const APPLY_RE = /^(تقديم|قدّم|قدم|التقديم|تقديم الطلب|(ال)?تقديم (على|لـ?) (هذه |هذي )?الوظيفة|قدّم (الآن|على الوظيفة)|تقدّم (الآن|للوظيفة))$/;
    const guestNow = () => findBtn(document, /سجل الدخول للتقديم|تسجيل الدخول للتقديم/) || /أنت تتصفح كزائر/.test(document.body.innerText);
    /* a signed-in ad draws its «تقديم» button last (it asks the server about this person first — seen after 10+ s): wait until the page says
       something — the button, the guest sign-in button, «already applied» or «closed» — not a fixed 9 s */
    await waitFor(() => findBtn(document, APPLY_RE) || guestNow() || ALREADY.test(document.body.innerText) || CLOSED.test(document.body.innerText), 25000, 400);
    const apply = findBtn(document, APPLY_RE) || (await waitFor(() => findBtn(document, APPLY_RE), 1500)), loginBtn = !apply && guestNow();
    if (!apply) {
      if (loginBtn || /أنت تتصفح كزائر/.test(document.body.innerText)) { step("جدارات: ما فيه جلسة دخول (نفاذ)"); return need("login"); }
      if (ALREADY.test(document.body.innerText)) return done("already");
      if (CLOSED.test(document.body.innerText)) return done("closed");
      step("ما لقينا زر التقديم — الأزرار الظاهرة: " + [...document.querySelectorAll("button, a.btn, [role=button]")].filter(vis).map((b) => T(b).slice(0, 24)).filter(Boolean).slice(0, 10).join(" | ")); return (logMiss("apply button", o.job?.title), need("no_apply_button"));
    }
    { const stop = await entryStop(o, apply, step, need, done); if (stop) return stop; }
    step(`ضغط «${T(apply)}»`); const u0 = location.href; await gclick(apply, "apply (approved)", "entry");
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
      const findApply = () => findBtn(document, /easy apply|apply now|apply for this job|apply on|^apply$|التقديم السهل|قدم(?:ي)? الآن|قدّم الآن|تقديم الآن|^تقديم$|^التقديم/i, { not: /alert|save|share|حفظ|تنبيه|مشاركة|company site|موقع الشركة/i });

      const btn = (await waitFor(findApply, 9000)) || (await healFind(o, step, findApply));
      if (!btn) { step("ما لقينا زر التقديم"); return (logMiss("apply button", o.job?.title), need("no_apply_button")); }
      const href = btn.tagName === "A" && btn.getAttribute("href") && !/^(javascript|#)/.test(btn.getAttribute("href")) ? btn.href : "";
      if (href && fam(new URL(href).hostname) !== fam(location.hostname)) { step("التقديم عبر موقع خارجي"); return need("external", { url: href }); }
      { const stop = await entryStop(o, btn, step, need, done); if (stop) return stop; }
      step(`ضغط «${T(btn).slice(0, 30)}»`);
      const u0 = location.href; await gclick(btn, "apply (approved)", "entry");
      const after = await waitFor(() => (location.href !== u0 ? "nav" : document.querySelector('[role="dialog"], .modal, [class*="modal" i][class*="open" i], form[action*="apply" i]')) || (SUCCESS.test(allText()) ? "ok" : null), 8000);
      if (after === "ok") { step("تأكد النجاح"); return done("submitted"); }
      if (after === "nav") { step("انتقلنا لصفحة التقديم"); return { status: "navigated", trace: [] }; }
      if (!after) { step("ما صار شي بعد الضغط"); return need(o.autoSubmit ? "unconfirmed" : "no_apply_response"); }
      if (o.dryRun && !after.querySelector?.("input,select,textarea")) return pauseAtFinal(o, findBtn(after, gFormCfg(after).submit), step, done);
      return walkForm(o, after, step, need, done, gFormCfg(after));
    }
    /* a page we were sent to by the apply button (e.g. smartapply.indeed.com, an application form) */
    const anyForm = () => document.querySelector("form[action*='apply' i], main form, form");
    const root = (await waitFor(() => (arrived(true) && !formOf() ? "ok" : formOf() || document.querySelector("form[action*='apply' i]") || [...document.querySelectorAll("form")].find((x) => x.getAttribute("role") !== "search" && findBtn(x, /^(submit|continue|next|review)\b|^(إرسال|ارسال|التالي|متابعة|تقديم)/i))), 8000)) || (arrived() ? "ok" : anyForm());          // a slow page draws its form late; the header's search box is not it
    if (root === "ok") { step("تأكد النجاح"); return done("submitted"); }
    if (!root) { step("ما لقينا نموذج تقديم في هذه الصفحة"); return (logMiss("next / submit", o.job?.title), need("no_button")); }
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
      const shortApplication = n === 1 && !!findBtn(f, /submit (?:an |your )?application|send application|إرسال الطلب|تقديم الطلب/i);
      return (n >= 2 || shortApplication) && !/search|subscribe|newsletter|login|sign-?in/i.test(`${f.id} ${f.className} ${f.getAttribute("role") || ""}`);
    });
    forms.sort((a, b) => b.querySelectorAll("input, select, textarea").length - a.querySelectorAll("input, select, textarea").length);
    if (forms[0]) return forms[0];
    const loose = [...document.querySelectorAll("input:not([type=hidden]), select, textarea")].filter((e) => vis(e) && !/^(search|submit|button)$/i.test(e.type));
    return loose.length >= 3 ? document.querySelector("main") || document.body : null;
  };
  /* «Thank you for applying. Please complete the questions below» is no confirmation while the form is still there */
  const arrived = (sure) => { const t = allText(); return SUCCESS.test(t.replace(/thank you for applying|شكراً? لتقديمك/gi, " ")) || (!sure && SUCCESS.test(t) && !formOf()); };          // sure = words that need no waiting for a form drawn late
  async function external(o, step, need, done) {
    step(`موقع الشركة: ${location.hostname}${location.pathname.slice(0, 40)}`);
    const wait0 = await waitFor(() => document.readyState === "complete" && (document.body?.innerText || "").length > 200, 12000); if (!wait0) step("الصفحة بطيئة التحميل");
    if (captcha() || HA.sites.challenge?.()) { step("اختبار تحقق بشري"); return need("captcha"); }
    const txt = () => (document.body?.innerText || "").slice(0, 5000);
    if (ALREADY.test(txt())) { step("مقدّم مسبقاً"); return done("already"); }
    if (CLOSED.test(txt())) { step("الوظيفة مغلقة"); return done("closed"); }
    let root = await waitFor(formOf, 5000);
    if (!root) {
      const findApply = () => findBtn(document, APPLY_BTN, { not: /alert|save|share|linkedin|حفظ|تنبيه|مشاركة/i }) || findBtn(document, /^apply\b|^قدّم|^تقديم/i, { not: /alert|save|share|حفظ|تنبيه|مشاركة/i });
      const btn = findApply() || (await healFind(o, step, findApply));
      if (!btn) { step("ما لقينا نموذج تقديم ولا زر «Apply» في هذي الصفحة"); return (logMiss("apply button", o.job?.title), need("no_form")); }
      const href = btn.tagName === "A" && btn.getAttribute("href") && !/^(javascript|#)/.test(btn.getAttribute("href")) ? btn.href : "";
      // A short form or a one-click ATS may have no visible fields. Never treat its submit as navigation.
      if (FINALISH.test(LBL(btn)) || btn.form || btn.closest('form') || (o.dryRun && !href)) {
        if (o.dryRun) return pauseAtFinal(o, btn, step, done);
        if (!href || btn.form || btn.closest('form')) return need('manual');
      }
      step(`ضغط «${T(btn).slice(0, 30)}»`); const u0 = location.href;
      await gclick(btn);
      root = await waitFor(formOf, 9000);
      if (!root && href && location.href === u0) { step("نفتح رابط التقديم مباشرة"); location.assign(href); await HA.sleep(15000); return { status: "navigated", trace: [] }; }
      if (!root && location.href !== u0) return { status: "navigated", trace: [] };
      if (!root) { step("ما انفتح نموذج بعد الضغط"); return (logMiss("apply button", o.job?.title), need("no_form")); }
    }
    if (root.querySelector('input[type="password"]') || /create (?:an )?account|sign (?:in|up) to apply|log ?in to apply|register to apply|سجّل الدخول للتقديم|إنشاء حساب/i.test(T(root).slice(0, 1500))) { step("الموقع يطلب حساب (تسجيل/دخول) — هذا عليك أنت"); return need("login"); }
    step("لقينا نموذج التقديم — نبدأ التعبئة");
    return walkForm(o, root, step, need, done, {
      maxSteps: 10, root: () => (document.contains(root) ? root : formOf()),
      submit: /submit(?: your)?(?: application)?|send application|apply(?: now)?$|إرسال|ارسال|قدّم|تقديم/i,
      next: /^(next|continue|save and continue|next step)|التالي|متابعة/i,
    });
  }

  HA.apply = { run, findBtn, FINALISH, NOT_A_STEP, heal: { engineer, closeOverlays, relaxedBtn, healFind } };      // findBtn: also for checking a page from the console (HA.apply.findBtn(document, /apply/i) then .why(el))

  /* ---------- pick up a task the background opened this tab for ---------- */
  /* asked once when the page loads, and again when the background says «apply:kick» (the work window is re-used: the page can load before its task is written) */
  async function boot() {
    if (g.__haApplyBoot) return; g.__haApplyBoot = true;
    let r; try { r = await ext.runtime.sendMessage({ type: "apply:poll" }); } catch { r = null; }
    if (!r?.ok || !r.task) { g.__haApplyBoot = false; return; }
    const result = await run(r.task);
    if (result.status === "navigated") return;     // the next page load continues the task
    ext.runtime.sendMessage({ type: "apply:report", taskId: r.task.taskId, result }).catch(() => {});
  }
  if (!g.__haKick) { g.__haKick = true; try { ext.runtime.onMessage.addListener((m) => { if (m?.type === "apply:kick") boot(); if (m?.type === "apply:stop") { halted = true; closePanel?.(); } }); } catch { /* */ } }
  boot();
})(globalThis);
