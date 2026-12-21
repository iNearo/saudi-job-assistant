/* The smart agent's hands and eyes inside one page (injected on demand into the tab the agent works in; never auto-injected on every site).
   snapshot → a numbered list of what can be clicked/typed (the model only sees this, never the page's scripts)
   act      → ONE action on one numbered element, with the safety rules enforced HERE as well as in the background:
              never password / one-time-code / ID / passport / IBAN / card / birth-date fields, never consent boxes, never captcha,
              final-submit / account-creation / leaving-the-site clicks only when the background marks the action as confirmed by the person. */
(function (g) {
  if (g.__haAgentLoaded) return; g.__haAgentLoaded = true;
  const HA = g.HA, ext = HA.ext, A = HA.autofill, FX = g.__haFx || HA.fx;
  let els = [], seq = 0;

  const N = (s) => HA.norm(String(s || ""));
  const clip = (s, n = 90) => String(s || "").replace(/\s+/g, " ").trim().slice(0, n);
  const vis = (el) => { if (!el.isConnected) return false; const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return false; const cs = getComputedStyle(el); return cs.visibility !== "hidden" && cs.display !== "none" && +cs.opacity !== 0; };

  /* a terms / privacy box the person agreed the tool may tick (consent-rule, 2026-12-06): harmless only. Anything about money, a subscription, marketing or sharing with others waits for the person */
  const CONSENT_RISKY = /fee|pay|payment|charge|card|bank|subscri|newsletter|marketing|promotion|offers?\b|advert|third[- ]part|share my|partners|sms|whatsapp|رسوم|دفع|سداد|بطاق|بنك|اشتراك|نشر[هة]|تسويق|عروض|اعلان|إعلان|طرف ثالث|شركاء|رسائل/i;
  const consentText = (el, n) => n + " " + N((el.labels?.[0] || el.closest("label"))?.textContent || "") + " " + N(el.parentElement?.textContent || "").slice(0, 300);
  const harmlessConsent = (el, n) => !CONSENT_RISKY.test(consentText(el, n));
  /* a box that signs the person up for marketing is a consent box even without «I agree» in it («Yes, send me marketing emails … from partners» was ticked
     as an ordinary checkbox — training ground 2026-12-19). It is never ticked by the tool. */
  const MARKETING = /newsletter|marketing|promotion|promotional|special offers|offers from|advert|partners|third[- ]part|job alerts? by (sms|whatsapp)|نشر[هة] (اخباري|إخباري)|تسويق|عروض|اعلانات|إعلانات|شركاء/i;
  const isConsent = (el, n) => CONSENT.test(n) || MARKETING.test(n) || MARKETING.test(N(el.closest?.("label")?.textContent || ""));
  const CONSENT = new RegExp(["agree", "accept", "terms", "privacy", "consent", "policy", "i have read", "i confirm", "acknowledge", "اوافق", "موافق", "الشروط", "الاحكام", "الخصوصيه", "سياسه", "اقر", "اطلعت", "اتعهد"].join("|"), "i");
  const SUBMIT = /\b(submit( application)?|send application|confirm application|complete application|finish application|finalize)\b|ارسال الطلب|تقديم الطلب|اعتماد الطلب|تاكيد الطلب|اتمام التقديم|ارسال طلب|قدم الان/;
  const APPLYWORD = /\b(apply|submit|send|finish|confirm)\b|^تقديم$|^تقدم$|^ارسال$|^ارسل$|^اعتماد$|تقدم الان|قدم/;
  const LOGIN = /\b(log ?in|sign ?in)\b|تسجيل الدخول|دخول/;
  const ACCOUNT = /\b(sign ?up|register|create (an |your )?account|join now|get started)\b|انشاء حساب|حساب جديد|تسجيل جديد|^تسجيل$|سجل الان/;
  const CAPTXT = /verify (that )?you('| a)?re (a )?human|i'?m not a robot|are you a robot|لست روبوت|اثبت انك انسان|التحقق من انك انسان/i;
  const ATS = ["greenhouse.io", "lever.co", "myworkdayjobs.com", "workday.com", "smartrecruiters.com", "icims.com", "taleo.net", "oraclecloud.com", "successfactors.com", "successfactors.eu", "bamboohr.com", "jobvite.com", "ashbyhq.com", "recruitee.com", "teamtailor.com", "breezy.hr", "workable.com", "personio.com", "personio.de", "applytojob.com", "dayforcehiring.com", "ultipro.com", "paylocity.com", "zohorecruit.com", "zohorecruit.sa", "talentlyft.com", "hirehive.com", "jazz.co"];
  const rd = (host) => { const p = String(host).toLowerCase().split("."); if (p.length >= 3 && p[p.length - 1].length === 2 && ["com", "co", "org", "net", "gov", "edu"].includes(p[p.length - 2])) return p.slice(-3).join("."); return p.slice(-2).join("."); };
  const sameSite = (u) => { try { const x = new URL(u, location.href); return /^https?:$/.test(x.protocol) && (rd(x.hostname) === rd(location.hostname) || ATS.some((a) => x.hostname === a || x.hostname.endsWith("." + a))); } catch { return false; } };

  const isFileIn = (el) => el.tagName === "INPUT" && el.type === "file";
  const roleOf = (el) => el.getAttribute("role") || "";
  const TYPES = ["text", "search", "email", "tel", "url", "number", "date", "datetime-local", "month", "week", "time", "textarea"];
  const kindOf = (el) => {
    if (el.tagName === "SELECT") return "select";
    if (el.tagName === "TEXTAREA") return "textarea";
    if (el.tagName === "INPUT") { const t = (el.type || "text").toLowerCase(); if (t === "checkbox") return "checkbox"; if (t === "radio") return "radio"; if (t === "file") return "file"; if (["submit", "button", "image", "reset"].includes(t)) return "button"; if (t === "password") return "password"; return "input"; }
    const r = roleOf(el);
    if (r === "checkbox" || r === "radio" || r === "switch") return r === "radio" ? "radio" : "checkbox";
    if (r === "combobox" || r === "textbox" || r === "searchbox") return "input";
    if (el.isContentEditable && !el.closest("a,button")) return "textarea";
    if (el.tagName === "A") return "link";
    return "button";
  };
  const labelOf = (el, kind) => {
    if (["input", "textarea", "select", "checkbox", "radio", "file", "password"].includes(kind) && el.tagName !== "DIV" && el.tagName !== "SPAN") return clip(A.labelOf(el) || el.name || el.id, 110);
    const host = el.getRootNode?.()?.host;          // a button inside a web component (<spl-button>): its text is slotted from the host
    return clip(host?.getAttribute?.("aria-label") || el.innerText || el.getAttribute("aria-label") || el.value || el.title || el.querySelector("img[alt]")?.alt || host?.innerText || host?.getAttribute?.("aria-label"), 90);
  };
  const sensitiveEl = (el, kind) => kind === "password" || A.BLOCK.test(A.blobOf(el)) || /one-time-code/.test(el.getAttribute("autocomplete") || "");

  /* a checkbox / radio drawn by its label (the real <input> is hidden or 1px, e.g. Oracle «I agree with the terms»): it counts when its label shows */
  const shownBox = (el) => el.tagName === "INPUT" && ((/^(checkbox|radio)$/i.test(el.type) && [...(el.labels || []), el.closest("label")].some((l) => l && vis(l)))
    || (/^file$/i.test(el.type) && (() => { const r = el.getBoundingClientRect(), cs = getComputedStyle(el); return r.width >= 2 && r.height >= 2 && cs.display !== "none" && cs.visibility !== "hidden"; })()));      // a see-through file field laid over a drop zone (opacity 0)
  function collect() {
    const out = [], seen = new Set();
    const SEL = 'a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=link],[role=checkbox],[role=radio],[role=switch],[role=combobox],[role=option],[role=menuitem],[role=tab],[onclick],[contenteditable=""],[contenteditable="true"]';
    const walk = (root) => {
      for (const el of root.querySelectorAll(SEL)) { if (!seen.has(el)) { seen.add(el); out.push(el); } }
      for (const el of root.querySelectorAll("*")) if (el.shadowRoot) walk(el.shadowRoot);
    };
    walk(document);
    const ok = out.filter((el) => !el.closest("[aria-hidden=true]") && !el.disabled && !el.closest('[aria-disabled=true]') && (vis(el) || shownBox(el)) && el !== document.getElementById("ha-fx-host"));
    /* the open pop-up first (LinkedIn's form sits at the end of the page and fell past the 110-item cap), then the step buttons, then the rest (v0.4 page-agent.js) */
    const dlg = [...document.querySelectorAll('[role="dialog"], [aria-modal="true"], dialog[open]')].filter(vis), inDlg = (el) => dlg.some((d) => d.contains(el));
    const STEPBTN = /^(next|continue|review|submit|apply|easy apply|التالي|متابعة|مراجعة|إرسال|ارسال|تقديم|قدّم)/i, isStep = (el) => STEPBTN.test(String(el.innerText || el.value || el.getAttribute("aria-label") || "").trim());
    /* the form of an element inside a web component (shadow DOM: Oracle / SAP buttons) is the host's form */
    const formOf = (el) => { for (let n = el; n; n = n.getRootNode?.()?.host) { const f = n.closest?.("form"); if (f) return f; } return null; };
    const APPLYBTN = /^(apply|easy apply|تقديم|قدّم)/i, first = ok.filter(inDlg), steps = ok.filter((el) => !inDlg(el) && isStep(el) && (formOf(el) || APPLYBTN.test(String(el.innerText || el.getAttribute("aria-label") || "").trim())));      // a lone «Next» outside any form is a carousel arrow: not lifted
    /* a step button that is not lifted still stays in the list (training ground 2026-12-19: a «Submit Application» inside a web component was dropped from BOTH lists) */
    /* then the REQUIRED fields still empty: a form with 140 optional questions first pushed «Full Name *» past the 110-item cap (training ground 2026-12-19) */
    const needed = ok.filter((el) => !inDlg(el) && !steps.includes(el) && /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) && !/^(checkbox|radio|button|submit|image|reset)$/i.test(el.type || "") && A.isRequired(el) && !String(el.value || "").trim());
    const lifted = new Set([...steps, ...needed]);
    return [...first, ...steps, ...needed, ...ok.filter((el) => !inDlg(el) && !lifted.has(el))];
  }
  /* a form someone fills to apply: a visible name / e-mail / phone / CV / question field — not a site search box */
  const SEARCHY = /search|keyword|query|^q$|location|بحث/i;
  const applicantForm = (form) => [...form.querySelectorAll("input,select,textarea")].some((i) => {
    const t = (i.type || "").toLowerCase();
    if (["hidden", "submit", "button", "search", "image", "reset"].includes(t)) return false;
    if (SEARCHY.test([i.name, i.id, i.placeholder, i.getAttribute("aria-label"), i.getAttribute("role")].filter(Boolean).join(" "))) return false;
    if (t === "file") return true;
    const r = i.getBoundingClientRect(); return r.width > 0 && r.height > 0;
  });
  /* what would clicking this do? login | account | final (submits an application) | null */
  const classify = (el, n) => {
    if (LOGIN.test(n) && !SUBMIT.test(n)) return "login";
    if (ACCOUNT.test(n) && !SUBMIT.test(n)) return "account";
    /* «Apply» is the final button only inside a form that holds the application's own fields. A <button> is type=submit by default, and many
       job pages wrap the whole page in one form with just a search box: there «APPLY NOW» only OPENS the application, it does not send it. */
    const form = el.closest("form"), inForm = !!form && applicantForm(form);
    if (SUBMIT.test(n) || (APPLYWORD.test(n) && (inForm || /(^|\.)(naukrigulf\.com|gulftalent\.com|bayt\.com|jadarat\.sa)$/i.test(location.hostname)))) return "final";          /* on the job boards themselves «Apply» / «تقديم» may send in one click (or one «نعم»): always final there */          /* there the job page's «Apply» may send the application in one click */
    return null;
  };
  const describe = () => {
    const list = collect(); els = []; const items = [], destinations = new Map();
    const selected = list.filter(el => el.tagName==='INPUT' && el.type==='radio' && el.name && el.checked);
    let truncated=false;
    for (const el of list) {
      if (items.length >= 110) {
        if (A.isRequired(el) || el.getAttribute('aria-invalid')==='true') truncated=true;
        continue;
      }
      const kind = kindOf(el), label = labelOf(el, kind);
      if (!label && !["input", "textarea", "select", "file", "password", "checkbox", "radio"].includes(kind)) continue;
      const i = els.push(el) - 1, sens = sensitiveEl(el, kind), n = N(label);
      const d = { i, kind, label: HA.guard ? HA.guard.text(label).text : label }; if (el.closest("form, [role=dialog], [aria-modal=true], dialog")) d.inForm = true;
      if (HA.guard?.isAiTrap(label)) d.aiTrap = true;
      if (kind==='input' || kind==='select') {
        const group=el.closest('fieldset,section,[role=group]');
        const title=group?.querySelector(':scope > legend,:scope > h2,:scope > h3,:scope > [role=heading]');
        if (title && vis(title)) d.section=clip(title.innerText,80);
        else if (group?.getAttribute('aria-label')) d.section=clip(group.getAttribute('aria-label'),80);
      }
      if (kind==='radio' && el.tagName==='INPUT' && el.name && selected.some(r=>r.name===el.name && r.form===el.form && r.getRootNode()===el.getRootNode())) d.groupAnswered=true;
      if (kind==='input' && (roleOf(el)==='combobox' || el.hasAttribute('aria-autocomplete'))) d.combo=true;
      if (el.type && !["text", "button", "submit"].includes(el.type) && el.tagName === "INPUT") d.type = el.type;
      if (kind === "input" || kind === "textarea" || kind === "select" || kind === "password") {
        /* a dropdown still on its placeholder («--», «Select One»: an option whose value is empty) is EMPTY — it was read as filled with «--» and the agent never chose */
        d.value = sens ? (el.value ? "[hidden]" : "") : clip(el.tagName === "SELECT" ? (el.value === "" ? "" : el.selectedOptions[0]?.textContent) : el.value ?? el.textContent, 80);
        if (A.isRequired(el)) d.required = true;
        if (el.placeholder && !sens) d.hint = clip(el.placeholder, 40);
        /* the placeholder («--», «Select One»: empty value) is not a choice — picking it changes nothing (Taleo-like page in the training ground looped on «--») */
        if (el.tagName === "SELECT") { const real = [...el.options].filter((o) => o.value !== "" && !o.disabled); d.options = (real.length ? real : [...el.options].filter((o) => o.textContent.trim())).slice(0, 40).map((o) => clip(o.textContent, 50)); }
      }
      if (kind === "checkbox" || kind === "radio") { d.checked = el.checked ?? el.getAttribute("aria-checked") === "true"; if (isConsent(el, n)) { d.consent = true; if (!harmlessConsent(el, n)) d.consentRisky = true; } if (A.isRequired(el)) d.required = true; }
      if (sens) d.sensitive = true;
      if (kind === "file") { d.fileKind = A.fileKind(el); if (el.accept) d.accept = clip(el.accept, 40); d.value = el.files?.length ? clip([...el.files].map((f) => f.name).join(", "), 80) : ""; if (A.isRequired(el)) d.required = true; }
      if (kind === "link") { try { const u = new URL(el.href, location.href); if (u.origin===location.origin && u.protocol==='https:' && el.getAttribute('href') && u.href!==location.href && !el.hasAttribute('download')) {
        if (!destinations.has(u.href)) destinations.set(u.href, destinations.size+1);
        d.entryTarget=destinations.get(u.href);
      } d.href = u.hostname + clip(u.pathname, 40); if (!sameSite(u.href)) d.external = true; } catch { /* */ } }
      if (kind === "button" || kind === "link") {
        const c = classify(el, n); if (c) d.act = c;
      }
      items.push(d);
    }
    const step = [...document.querySelectorAll('[aria-current="step"],form h1,form h2,[role=dialog] h2')].find(vis);
    const busy = list.some(el=>el.closest('[aria-busy=true]')) || [...document.querySelectorAll('form[aria-busy=true],[role=dialog][aria-busy=true],main[aria-busy=true]')].some(vis);
    const invalid = list.some(el=>el.getAttribute('aria-invalid')==='true' || (el.willValidate && el.value && !el.validity.valid && !el.validity.valueMissing));
    return {elements:items,stepTitle:clip(step?.innerText,90),busy,invalid,truncated};
  };

  /* «رموز التحقق من Gmail»: put the code the site e-mailed into the page — one box, or one digit per box. Typed like a person (code widgets often
     ignore a value that is only set), then checked. Never a postcode / country-code / promo-code field. (from the earlier version, git 1072117) */
  function typeCode(code) {
    code = String(code || "").replace(/\D/g, ""); if (!/^\d{4,8}$/.test(code)) return false;
    const deep = (q, r = document) => { const o = [...r.querySelectorAll(q)]; for (const x of r.querySelectorAll("*")) if (x.shadowRoot) o.push(...deep(q, x.shadowRoot)); return o; };
    const all = deep("input").filter((i) => vis(i) && !i.disabled && !i.readOnly && !/^(hidden|checkbox|radio|submit|button|password|email|file|search)$/.test(i.type));
    const label = (i) => [A.labelOf(i), i.getAttribute("aria-label"), i.placeholder, i.name, i.id, i.autocomplete].filter(Boolean).join(" ");
    const type = (i, text) => {
      i.focus(); i.select?.();
      let ok = false; try { ok = document.execCommand("insertText", false, text); } catch { ok = false; }
      if (!ok || i.value !== text) {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(i, text);
        for (const ch of text) { i.dispatchEvent(new KeyboardEvent("keydown", { key: ch, bubbles: true })); i.dispatchEvent(new KeyboardEvent("keyup", { key: ch, bubbles: true })); }
        i.dispatchEvent(new Event("input", { bubbles: true }));
      }
      i.dispatchEvent(new Event("change", { bubbles: true }));
    };
    const boxes = all.filter((i) => i.maxLength === 1 || (i.getBoundingClientRect().width < 70 && /pin|otp|code|digit|verif|رمز/i.test(label(i))));
    if (boxes.length >= code.length) { boxes.slice(0, code.length).forEach((b, k) => type(b, code[k])); return boxes.slice(0, code.length).map((b) => b.value).join("") === code; }
    const NOT_IT = /country|post ?code|postal|zip|promo|coupon|discount|referral|voucher|dial|area code|بريدي|الدولة|خصم|ترويج|كوبون|قسيمة/i;
    const score = (i) => { const l = label(i); if (i.autocomplete === "one-time-code") return 3; if (/verif|otp|one[- ]?time|passcode|التحقق|رمز التحقق|رمز التفعيل/i.test(l)) return 2; return /code|pin|رمز|كود/i.test(l) && !NOT_IT.test(l) ? 1 : 0; };
    const f = all.map((i) => ({ i, s: score(i) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s)[0]?.i;
    if (!f) return false;
    type(f, code); return f.value.replace(/\s/g, "") === code;
  }
  /* sign-up: show the person the password box — the browser offers its own strong password there and saves it (we never see it) */
  /* the password the extension made for this company site (sign-up: every empty password box — the «confirm» one too; sign-in: the one box).
     The value comes from the extension's encrypted store, goes into the page's own password field and nowhere else (never logged). */
  function fillPw(pw, mode) {
    const boxes = [...document.querySelectorAll("input[type=password]")].filter((i) => vis(i) && !i.disabled && !i.readOnly && !i.value);
    if (!boxes.length || !pw) return 0;
    for (const i of boxes) {
      i.setAttribute("autocomplete", mode === "login" ? "current-password" : "new-password");
      i.focus(); let ok = false; try { ok = document.execCommand("insertText", false, pw); } catch { ok = false; }
      if (!ok || i.value !== pw) { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(i, pw); i.dispatchEvent(new Event("input", { bubbles: true })); }
      i.dispatchEvent(new Event("change", { bubbles: true })); i.blur?.();
    }
    return boxes.filter((i) => i.value === pw).length;
  }
  function pwHint() {
    const pw = [...document.querySelectorAll("input[type=password]")].filter((i) => vis(i) && !i.value);
    if (!pw.length) return false;
    for (const i of pw) if (!i.getAttribute("autocomplete") || /^(off|on|current-password)$/i.test(i.getAttribute("autocomplete"))) i.setAttribute("autocomplete", "new-password");   // tells the browser: offer a strong new password here
    pw[0].scrollIntoView({ block: "center" }); pw[0].focus();
    try { pw[0].style.outline = "3px solid #f59f00"; pw[0].style.outlineOffset = "2px"; } catch { /* */ }
    return true;
  }
  function flags() {
    const pw = [...document.querySelectorAll("input[type=password]")].filter(vis);
    const cap = [...document.querySelectorAll('iframe[src*="recaptcha"],iframe[src*="hcaptcha"],iframe[src*="turnstile"],iframe[src*="captcha"],.g-recaptcha,.h-captcha,.cf-turnstile,[data-sitekey]')].some((e) => { const r = e.getBoundingClientRect(); return r.width >= 100 && r.height >= 40 && vis(e); }) || CAPTXT.test(document.body?.innerText?.slice(0, 4000) || "");
    const otp = [...document.querySelectorAll("input")].some((i) => vis(i) && !i.value && (/one-time-code/.test(i.getAttribute("autocomplete") || "") || /\b(otp|verification code|one.?time)\b|رمز التحقق|رمز التاكيد|رمز التفعيل/.test(N(A.labelOf(i) + " " + (i.name || "") + " " + (i.id || "")))));
    const confirmPw = [...document.querySelectorAll("input")].some((i) => vis(i) && /confirm.{0,6}password|retype|repeat password|تاكيد كلمه المرور|اعاده كلمه المرور/.test(N(A.labelOf(i) + " " + (i.name || ""))));
    const body = String(document.body?.innerText || "").slice(0, 6000);
    const sms = otp && /\b(sms|text message|mobile|phone)\b|رساله نصيه|رسالة نصية|جوالك|الجوال|هاتفك/i.test(body) && !/e-?mail|inbox|البريد|ايميل|إيميل/i.test(body);           // a code sent to the phone: only the person has it
    const mailLink = !pw.length && /check your (e-?mail|inbox)|verify your e-?mail|(sent|emailed) (you )?(a|an|the) (verification|confirmation|activation) (e-?mail|link)|activate your account|confirm your e-?mail|تحقق من بريدك|تفقد بريدك|ارسلنا (لك )?(رابط|رسالة)|أرسلنا (لك )?(رابط|رسالة)|فعّل حسابك|فعل حسابك|تأكيد البريد/i.test(body);
    return { captcha: !!cap, otp: !!otp, otpSms: !!sms, mailLink, password: pw.length, passwordEmpty: pw.some((i) => !i.value), register: pw.length >= 2 || confirmPw };
  }
  const fillable = () => [...document.querySelectorAll("input:not([type=hidden]):not([type=password]):not([type=file]):not([type=checkbox]):not([type=radio]):not([type=submit]):not([type=button]),textarea,select")].filter((e) => vis(e) && !e.disabled && !e.readOnly && !sensitiveEl(e, kindOf(e)));

  const snapshot = () => ({
    url: location.href, host: location.hostname, title: clip(document.title, 120), flags: flags(),
    emptyFields: fillable().filter((e) => !e.value || !String(e.value).trim()).length,
    scroll: { y: Math.round(scrollY), max: Math.max(0, Math.round(document.documentElement.scrollHeight - innerHeight)) },
    ...describe(),
    closed: HA.currentPostingClosed?.(),
    /* a big application form drawn in an <iframe> (iCIMS / Taleo embeds): the agent cannot see inside it, so it is offered as its own address */
    frames: [...document.querySelectorAll("iframe[src]")].filter((f) => { const r = f.getBoundingClientRect(); return r.width >= 300 && r.height >= 200 && vis(f); })
      .map((f) => ({ src: String(f.src).slice(0, 400), same: sameSite(f.src), title: clip(f.title || f.name, 60) })).filter((f) => /^https:/i.test(f.src)).slice(0, 3),
    ...(() => {                                       /* lib/guard.js: hidden text removed, lines that talk to an AI quoted as data */
      if (!HA.guard) return { text: clip(document.body?.innerText, 2600) };
      const g = HA.guard.pageText(document.body, 6000);
      return { text: clip(g.text, 2600), suspicious: g.suspicious || undefined };
    })(),
  });

  const sleep = HA.sleep;
  const setVal = A.setVal;
  const fail = (err) => ({ ok: false, err });
  const pickOpt = (el, want) => {
    const opts = [...el.options].filter(o => !o.disabled && o.value !== "" && o.textContent.trim());
    return A.pickOption(opts.map(o => ({o, text:o.textContent})), want)?.o;
  };

  /* Dev & Live Logs: what the agent did on the page (typed values are cleaned by lib/devlog.js; sensitive fields are refused below anyway) */
  async function act(a) { const r = await act0(a); try { const el = els[a?.index], k = el ? kindOf(el) : ""; HA.devlog?.agent(r?.ok ? "agent" : "warn", `${a?.type || "?"}${el ? " → " + labelOf(el, k).slice(0, 50) : ""}: ${r?.ok ? r.note || "ok" : r?.err || "failed"}`, { url: location.href, did: { action: a?.type, element: el ? labelOf(el, k).slice(0, 60) : null, value: a?.type === "fill" && el && sensitiveEl(el, k) ? "[محجوب]" : a?.value ?? (a?.files ? a.files.map((f) => f.name) : null) } }); } catch { /* */ } return r; }
  async function act0(a) {
    const type = String(a?.type || "");
    if (type === "wait") { await sleep(Math.min(+a.ms || 1200, 4000)); return { ok: true, note: "waited" }; }
    if (type === "scroll") { scrollBy({ top: (a.dir === "up" ? -1 : 1) * Math.round(innerHeight * 0.8), behavior: "smooth" }); await sleep(450); return { ok: true, note: "scrolled" }; }
    const el = els[a.index];
    if (!el || !el.isConnected) return fail("العنصر ما عاد موجود — خذ لقطة جديدة");
    const kind = kindOf(el), label = labelOf(el, kind);
    await HA.userGate?.wait();                      // the person touched the page → wait (5 s hands-off / 15 s with intervention)
    el.scrollIntoView({ block: "center", behavior: "instant" });
    FX?.highlight(el, label);
    await sleep(380);
    if (!el.isConnected || el.disabled || el.closest('[aria-busy=true],[aria-disabled=true],[aria-hidden=true]') ||
        (a.expectedKind && a.expectedKind!==kindOf(el)) ||
        (a.expectedLabel != null && a.expectedLabel!==(HA.guard?.text(labelOf(el,kind)).text ?? labelOf(el,kind)))) return fail('تغيّر النموذج، نحتاج قراءة جديدة');
    const n = N(label);

    if (type === "fill") {
      if (!["input", "textarea"].includes(kind)) return fail("هذا العنصر ما يقبل كتابة");
      if (sensitiveEl(el, kind)) return fail("حقل حسّاس (كلمة مرور/رمز/هوية/جواز/آيبان/بطاقة/تاريخ ميلاد) — يعبّيه المستخدم بنفسه");
      if (HA.guard?.isAiTrap(label)) return fail("سؤال عن الذكاء الاصطناعي أو فخ للبوتات — يجاوبه المستخدم بنفسه (ask_user)");
      let v = String(a.value ?? ""); if (v.length > 2000) return fail("النص طويل");
      if (A.isPhoneBox?.(el, HA.norm(label)) && A.parsePhone(v)) v = A.phoneFor(v, el);          // one phone rule: a separate country-code box next to it → the local number only
      el.focus?.();
      if (el.isContentEditable) { el.textContent = v; el.dispatchEvent(new InputEvent("input", { bubbles: true, data: v })); } else setVal(el, v);
      A.mark(el);
      if (el.getAttribute("role") === "combobox" || el.getAttribute("aria-autocomplete")) await sleep(900);
      return { ok: true, note: "typed" };
    }
    if (type === "select") {
      if (sensitiveEl(el, kind)) return fail("حقل حسّاس");
      if (HA.guard?.isAiTrap(label)) return fail("سؤال عن الذكاء الاصطناعي أو فخ للبوتات — يجاوبه المستخدم بنفسه (ask_user)");
      if (el.tagName === "SELECT") { const o = pickOpt(el, a.value); if (!o) return fail("ما لقيت خيار يطابق «" + clip(a.value, 40) + "». الخيارات: " + [...el.options].slice(0, 12).map((x) => clip(x.textContent, 30)).join(" | ")); setVal(el, o.value); A.mark(el); return { ok: true, note: "selected " + clip(o.textContent, 40) }; }
      if (kind==='input' && (roleOf(el)==='combobox' || el.hasAttribute('aria-autocomplete'))) {
        const value=String(a.value ?? '').trim();
        if (!value || value.length>120 || el.value || el.closest('[aria-invalid=true]')) return fail('راجع اختيار القائمة');
        el.focus();
        if (el.tagName==='INPUT' && !el.readOnly) setVal(el,value);
        else if (el.getAttribute('aria-expanded')!=='true' && !el.closest('a,button')) el.click();
        const hit=await A.pickSuggestion(el,value);
        if (!hit) {
          if (el.isConnected && el.tagName==='INPUT' && !el.readOnly && el.value===value) setVal(el,'');
          return fail('ما لقينا خيار مطابق في قائمة الحقل');
        }
        return {ok:true,note:'selected matching suggestion'};
      }
      FX?.ripple(el); el.click(); await sleep(500); return { ok: true, note: "opened — pick the option in the next snapshot" };
    }
    if (type === "check") {
      if (!["checkbox", "radio"].includes(kind)) return fail("هذا مو خانة اختيار");
      if (isConsent(el, n) || (el.closest("label")?.textContent && CONSENT.test(N(el.closest("label").textContent)))) {
        const risky = !harmlessConsent(el, n) || MARKETING.test(n);
        if (a.checked !== false && risky) return fail("خانة موافقة فيها رسوم/اشتراك/تسويق — المستخدم يقرر بنفسه");
        if (a.checked === false && !risky) return fail("ما نشيل موافقة الشروط");          // un-ticking a marketing / fees box is always allowed: it only keeps the person out of it
      }
      const cur = el.checked ?? el.getAttribute("aria-checked") === "true", want = a.checked !== false;
      if (cur !== want && !(kind === "radio" && !want)) { FX?.ripple(el); el.click(); }
      return { ok: true, note: want ? "checked" : "unchecked" };
    }
    if (type === "upload") {
      if (!isFileIn(el)) return fail("هذا مو حقل رفع ملف");
      const fk = A.fileKind(el); if (fk === "blocked") return fail("حقل رفع هوية/جواز — ما نرفع وثائق الهوية");
      const all = (a.files || []).slice(0, 3); if (!all.length) return fail("ما فيه ملف");
      /* only files the field accepts (the job's tailored Word copy first, then the person's original CV — whichever the field takes) */
      const files = all.filter((f) => A.fileFits(el, f)); if (!files.length) return fail(`الخانة تقبل ${clip(el.accept, 40)} بس، والملف ${all.map((f) => f.name).join(" / ")} — يحتاج المستخدم يرفع نسخة بهالنوع`);
      const dt = new DataTransfer();
      for (const f of el.multiple && !a.one ? files : files.slice(0, 1)) dt.items.add(new File([HA.fromB64(f.b64)], f.name, { type: f.type || "application/octet-stream" }));
      el.files = dt.files; el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); A.mark(el);
      return { ok: true, note: "uploaded " + files.map((f) => f.name).join(", ") };
    }
    if (type === "click") {
      if (a.checkReady) {
        // Re-read after the interaction delay: a dependent field may have appeared.
        const fresh = describe();
        const missing = fresh.elements.some(e => e.required && (
          e.kind==='radio' && !e.consent ? !e.checked && !e.groupAnswered :
          e.consent || e.kind==='checkbox' ? !e.checked : !String(e.value ?? '').trim()));
        if (fresh.busy || fresh.invalid || fresh.truncated || missing || !els.includes(el)) return fail('تغيّر النموذج أو فيه حقل مطلوب، نعيد القراءة');
      }
      if (kind === "file") return fail("استخدم upload لحقول الملفات");
      if (kind === "password" || sensitiveEl(el, kind)) return fail("حقل حسّاس");
      if ((kind === "checkbox" || kind === "radio") && CONSENT.test(n) && !harmlessConsent(el, n)) return fail("خانة موافقة فيها رسوم/اشتراك/تسويق — المستخدم يقرر بنفسه");
      const act2 = kind === "button" || kind === "link" ? classify(el, n) : null;
      if ((act2 === "final" || act2 === "account") && !a.confirmed) return fail("needs_confirm:" + act2);
      if (el.tagName === "A" && el.href && !sameSite(el.href) && !a.confirmed) return fail("needs_confirm:external");
      if (el.tagName === "A" && /^https?:/i.test(el.href) && el.target && el.target !== "_self") el.target = "_self";
      /* a form's send button while the browser's own checks fail («Please select an item»): the click does nothing at all, and the agent used to read
         «clicked», press it again and stop as a loop (training ground, Workday-like steps, 2026-12-19). The page's own reasons go back to it instead. */
      const form = el.closest("form"), sends = form && !form.noValidate && !el.formNoValidate && (el.tagName === "BUTTON" ? (el.getAttribute("type") || "submit").toLowerCase() === "submit" : /^(submit|image)$/i.test(el.type || ""));
      if (sends && !form.checkValidity()) {
        const bad = [...form.elements].filter((x) => x.willValidate && !x.validity.valid).slice(0, 6).map((x) => `«${clip(A.labelOf(x) || x.name || x.id || "?", 50)}»: ${x.validationMessage || "ناقص"}`);
        bad.length && form.querySelector(":invalid")?.scrollIntoView?.({ block: "center" });
        return fail("الصفحة ما تقبل الإرسال لين تعبّي: " + bad.join("؛ "));
      }
      FX?.ripple(el); await sleep(120); el.click();
      return { ok: true, note: "clicked" };
    }
    return fail("نوع الإجراء غير مسموح: " + type);
  }

  async function autofill() {
    const d = await ext.runtime.sendMessage({ type: "fill:data" });
    if (!d?.ok || !d.profile) return { ok: false, err: "ما فيه بيانات محفوظة" };
    const r = await A.fillIn(document, { ...d, strictFiles: true });
    HA.devlog?.fill("fill", `agent form-filler: filled ${r.filled.length}${r.unknown.length ? `, ${r.unknown.length} unanswered` : ""}`, { url: location.href, did: { values: (r.detail || []).slice(0, 40).map((d) => HA.devlog.pair(d.q, d.a)), files: r.files || [], unanswered: r.unknown.slice(0, 20).map((u) => u.q) } });
    const first = document.querySelector("[data-ha-filled]"); if (first) FX?.highlight(first, "عبّينا " + r.filled.length + " حقل", 1600);
    return { ok: true, filled: r.filled.slice(0, 30), unknown: r.unknown.slice(0, 12), files: r.files, stuck: (r.stuck || []).slice(0, 8) };
  }

  /* numbered yellow boxes over what the agent can act on (v0.4 markButtons): drawn only for the moment of a screenshot when it is stuck, then removed.
     Our own frame / panel is hidden meanwhile so the picture shows the page itself. */
  function boxes(on) {
    document.getElementById("ha-boxes")?.remove();
    const fx = document.getElementById("ha-fx-host"); if (fx) fx.style.visibility = on ? "hidden" : "";
    const key = document.getElementById("ha-key"); if (key) key.style.visibility = on ? "hidden" : "";
    if (!on) return 0;
    const host = document.createElement("div"); host.id = "ha-boxes"; host.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:2147483647";
    let n = 0;
    els.forEach((el, i) => {
      if (!el?.isConnected || n >= 60) return; const r = el.getBoundingClientRect();
      if (r.width < 4 || r.height < 4 || r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) return;
      const b = document.createElement("div"); b.style.cssText = `position:fixed;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;border:2px solid #facc15;box-sizing:border-box`;
      const t = document.createElement("span"); t.textContent = i; t.style.cssText = "position:absolute;left:-2px;top:-16px;background:#facc15;color:#000;font:bold 11px/14px monospace;padding:0 3px";
      b.appendChild(t); host.appendChild(b); n++;
    });
    document.documentElement.appendChild(host); return n;
  }

  ext.runtime.onMessage.addListener((m, sender, reply) => {
    if (!m || sender.id !== ext.runtime.id) return false;
    const run = async () => {
      switch (m.type) {
        case "agent:ping": return { ok: true, url: location.href };
        case "agent:snapshot": return { ok: true, snap: snapshot() };
        case "agent:boxes": { const n = boxes(!!m.on); if (m.on) await new Promise((r) => { requestAnimationFrame(() => requestAnimationFrame(r)); setTimeout(r, 400); });          /* a minimized window draws no frames: never wait on them forever */ return { ok: true, n }; }
        case "agent:act": return await act(m.action || {});
        case "agent:autofill": return await autofill();
        case "agent:typeCode": return { ok: typeCode(m.code) };
        case "agent:pwHint": return { ok: pwHint() };
        case "agent:fillPw": {
          if (location.protocol!=='https:' || location.host!==m.host || window.top!==window) return {ok:false};
          const boxes=[...document.querySelectorAll('input[type=password]')].filter(vis);
          if (!boxes.length || boxes.length>2 || boxes.some(i=>i.form && new URL(i.form.action || location.href,location.href).origin!==location.origin)) return {ok:false};
          const n = fillPw(m.pw, m.mode); return { ok: n > 0, n }; }
        case "fx:cfg": FX?.cfg(m.cfg); return { ok: true };
        case "fx:frame": FX?.frame(!!m.on); return { ok: true };
        case "fx:panel": FX?.panel(m.panel); return { ok: true };
        case "fx:clear": FX?.clearPanel(); return { ok: true };
        case "fx:destroy": FX?.destroy(); return { ok: true };
        case "fx:final": { const el = els[m.index]; if (!el?.isConnected) return { ok: false }; el.setAttribute("data-ha-final", "1"); el.scrollIntoView({ block: "center" }); FX?.frame(true); FX?.highlight(el, m.label || "⏸ Dry-Run", 10 * 60e3); return { ok: true }; }
        default: return null;
      }
    };
    if (!/^(agent|fx):/.test(m.type || "")) return false;
    run().then((r) => reply(r), (e) => reply({ ok: false, err: String(e.message || e).slice(0, 160) }));
    return true;
  });
})(globalThis);
