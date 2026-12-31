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
  const byIds = (el, a) => (el.getAttribute(a) || "").split(/\s+/).filter(Boolean).map((id) => (el.getRootNode?.()?.getElementById?.(id) || document.getElementById(id))?.innerText || "").join(" ").trim();
  /* the question a «Yes / No» choice answers: without it every choice on the page reads the same */
  const questionOf = (el) => {
    const g = el.closest("[role=radiogroup],fieldset,[role=group]"); if (!g) return "";
    return clip(byIds(g, "aria-labelledby") || g.querySelector(":scope > legend")?.innerText || g.getAttribute("aria-label") || "", 420);
  };
  /* the words beside a box the site never tied to it (LinkedIn's new form: a list of boxes named «_r_48_», two radios both named after the question):
     the text of the largest block around it that holds no other field */
  const besideBox = (el) => { let t = ""; for (let a = el.parentElement, k = 0; a && k < 6; a = a.parentElement, k++) { if (a.querySelectorAll("input:not([type=hidden]),select,textarea").length > 1) break; const x = String(a.innerText || "").replace(/\s+/g, " ").trim(); if (x) { t = x; break; } } return t.length <= 110 ? t : ""; };
  const mates = (el) => { const root = el.getRootNode?.() || document; return el.name ? [...root.querySelectorAll("input[type=radio]")].filter((r) => r.name === el.name && r.form === el.form) : []; };
  /* the full question over a native radio */
  const radioQ = (el) => questionOf(el) || clip(el.closest("fieldset")?.querySelector("legend")?.innerText || "", 420);
  const boxLabel = (el, kind) => {
    const base = A.labelOf(el);
    if (kind === "checkbox") return base || besideBox(el);
    const g = mates(el), same = g.length > 1 && !!base && g.every((r) => A.labelOf(r) === base);
    if (base && !same) return base;
    const q = radioQ(el) || base, texts = g.map((r) => A.optText?.(r, q) || ""), i = g.indexOf(el), own = i < 0 ? A.optText?.(el, q) || "" : texts[i];
    if (own && texts.filter((x) => x === own).length < 2) return own;
    return g.length === 2 && /^(are|is|do|does|did|have|has|can|will|would|were|was|هل)\b|\b(do|are|would|will) you\b/i.test(q) && !texts.some(Boolean) ? (i ? "No" : "Yes") : base;      // captions nobody can read: a yes / no pair lists Yes first
  };
  /* the options a list box shows right now */
  const listNow = (el) => (el.getAttribute("aria-controls") || el.getAttribute("aria-owns") || "").split(/\s+/).filter(Boolean).flatMap((id) => [...(document.getElementById(id)?.querySelectorAll("[role=option]") || [])]).filter(vis).map((o) => o.innerText.replace(/\s+/g, " ").trim()).filter((t) => t && !/^(no selection|select|--|اختر)/i.test(t));
  const boxQ = (el, label) => { const q = radioQ(el); if (q && q !== label) return q; const b = el.tagName === "INPUT" && el.type === "radio" ? clip(A.labelOf(el), 400) : ""; return b && b !== label && !b.startsWith(label) ? b : ""; };
  const riskyQ = (el, label) => { if (el.type !== "radio") return false; const q = N(boxQ(el, label)); return MARKETING.test(q) || (CONSENT.test(q) && CONSENT_RISKY.test(q)); };
  const labelOf = (el, kind) => {
    if (el.tagName === "INPUT" && ["checkbox", "radio"].includes(kind)) return clip(boxLabel(el, kind) || el.name || el.id, 110);
    /* <button role=radio>No</button> (Oracle): its own text is its name — the container's first label made «No» read as «Yes» */
    if (["checkbox", "radio"].includes(kind) && el.tagName !== "INPUT") { const own = byIds(el, "aria-labelledby") || el.innerText?.trim() || el.getAttribute("aria-label"); if (own) return clip(own, 110); }
    if (["input", "textarea", "select", "checkbox", "radio", "file", "password"].includes(kind) && el.tagName !== "DIV" && el.tagName !== "SPAN") return clip(A.labelOf(el) || el.name || el.id, 110);
    const host = el.getRootNode?.()?.host;          // a button inside a web component (<spl-button>): its text is slotted from the host
    return clip(host?.getAttribute?.("aria-label") || el.innerText || el.getAttribute("aria-label") || el.value || el.title || el.querySelector("img[alt]")?.alt || host?.innerText || host?.getAttribute?.("aria-label"), 90);
  };
  /* a button is judged by its own words, not by the password box it stands next to («Continue» on Amazon's new-password page was refused) */
  const ownWords = (el) => HA.norm([el.getAttribute("aria-label"), el.innerText || el.value, el.title].filter(Boolean).join(" "));
  const sensitiveEl = (el, kind) => kind === "button" || kind === "link" ? A.BLOCK.test(ownWords(el)) : kind === "password" || A.BLOCK.test(A.blobOf(el)) || /one-time-code/.test(el.getAttribute("autocomplete") || "");

  /* a checkbox / radio drawn by its label (the real <input> is hidden or 1px, e.g. Oracle «I agree with the terms»): it counts when its label shows */
  const shownBox = (el) => el.tagName === "INPUT" && ((/^(checkbox|radio)$/i.test(el.type) && [...(el.labels || []), el.closest("label")].some((l) => l && vis(l)))
    || (/^file$/i.test(el.type) && (() => { const r = el.getBoundingClientRect(), cs = getComputedStyle(el); return r.width >= 2 && r.height >= 2 && cs.display !== "none" && cs.visibility !== "hidden"; })()));      // a see-through file field laid over a drop zone (opacity 0)
  /* a list drawn as a button («Country code», «Select country/region» on Amazon): pressing it opens a search box and / or options that are not role=option */
  const PICKER = /^(select|choose)\b|\b(country|region|dial(ling)?|area) ?(\/ ?region )?(code)?\b|^(اختر|اختيار)|الدوله|رمز الدوله|مفتاح الدوله/i;
  const isPicker = (el, label) => (el.hasAttribute("aria-haspopup") || el.hasAttribute("aria-expanded") || PICKER.test(N(label))) && !el.closest("nav,header,footer,[role=navigation],[role=banner],[role=menubar],[role=option],[role=listbox]") && !isUpload(el, label) && !classify(el, N(label));
  const deepAll = (sel, root = document) => { const o = [...root.querySelectorAll(sel)]; for (const e of root.querySelectorAll("*")) if (e.shadowRoot) o.push(...deepAll(sel, e.shadowRoot)); return o; };
  /* the question a list button answers: every one of them reads «Select One» on Workday, so the words around it are the question. Never taken from a block that holds a second list or field. */
  const UNSET = /^(select|choose|please select|--|اختر|اختيار|حدد)\b.{0,25}$|^(اختر|حدد)/i;
  function pickerInfo(el) {
    const own = String(el.innerText || el.value || "").replace(/\s+/g, " ").trim(), star = [];
    const tidy = (t) => { let x = String(t || "").replace(/\s+/g, " ").trim(); if (own) x = x.split(own).join(" "); if (/[*＊]|\brequired\b|مطلوب/i.test(x)) star.push(1); return x.replace(/\bselect one\b|\brequired\b|مطلوب|[*＊]/gi, " ").replace(/\s+/g, " ").trim(); };
    const good = (t) => t.length > 2 && t.length < 600; let q = "";
    for (const t of [[...(el.labels || [])].map((l) => l.innerText).join(" "), byIds(el, "aria-labelledby"), el.getAttribute("aria-label")]) { const x = tidy(t); if (!q && good(x)) q = x; }
    for (let n = el.parentElement, i = 0; !q && n && i < 7 && !/^(FORM|BODY|MAIN)$/.test(n.tagName); n = n.parentElement, i++) {
      if ([...n.querySelectorAll("button[aria-haspopup],button[aria-expanded],select,textarea,input:not([type=hidden])")].some((x) => x !== el && vis(x))) break;
      const x = tidy(n.innerText); if (good(x)) q = x;
    }
    return { q: clip(q, 300), required: el.getAttribute("aria-required") === "true" || star.length > 0, value: UNSET.test(own) ? "" : clip(own, 80) };
  }
  const picked = new WeakMap();          // a button that keeps its own name after the choice («Country code»): what was chosen in it
  async function pickFromButton(el, value, any) {
    const want = String(value ?? "").trim() || (any ? "*" : ""); if (!want || want.length > 120) return { err: "اكتب اسم الخيار" };
    const OPT = "[role=option],[role=menuitem],[role=menuitemradio],[role=radio],li,button", TXT = "input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=file])";
    const before = new Set(deepAll(OPT + "," + TXT).filter(vis)), fresh = (s) => deepAll(s).filter((x) => vis(x) && !before.has(x) && x !== el);
    /* already open (an earlier step opened it): its options are the ones the button names, else it is closed and opened again */
    if (el.getAttribute("aria-expanded") === "true") { el.click(); await sleep(400); before.clear(); deepAll(OPT + "," + TXT).filter(vis).forEach((x) => before.add(x)); }
    FX?.ripple(el); el.click();
    const opts = () => fresh(OPT).filter((x) => !x.querySelector(OPT) && x.innerText.trim() && x.innerText.length < 120 && !x.disabled).map((x) => ({ el: x, text: x.innerText.replace(/\s+/g, " ").trim() }));
    for (let i = 0; i < 12 && !opts().length && !fresh(TXT).length; i++) await sleep(200);
    const code = (/\+\s?(\d{1,4})(?!\d)/.exec(want) || [])[1];
    const find = () => { const l = opts();
      if (any) { const r = l.filter((o) => !UNSET.test(o.text) && !classify(o.el, N(o.text)) && !o.el.closest("a[href]")); return r.find((o) => /^(no|لا)$/i.test(o.text)) || r[0] || null; }          // simulation only
      if (code) { const h = l.filter((o) => new RegExp("(^|\\D)\\+?" + code + "(?!\\d)").test(o.text)); if (h.length === 1) return h[0]; const s = code === "966" && h.find((o) => /saudi|السعودي/i.test(o.text)); return s || null; }
      return A.pickOption(l, want) || (() => { const x = l.filter((o) => N(o.text).startsWith(N(want))); return x.length === 1 ? x[0] : null; })(); };
    let hit = find(); const box = fresh(TXT)[0];
    if (!hit && box) for (const q of code === "966" ? ["Saudi", "966"] : [code || want]) { setVal(box, q); for (let i = 0; i < 10 && !hit; i++) { await sleep(200); hit = find(); } if (hit) break; }
    if (!hit) { const seen = opts().slice(0, 12).map((o) => clip(o.text, 30)).join(" | "); if (box) setVal(box, ""); el.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); if (el.getAttribute("aria-expanded") === "true") el.click(); return { err: "ما لقيت خيار يطابق «" + clip(want, 40) + "»" + (seen ? ". الخيارات: " + seen : "") }; }
    if (classify(hit.el, N(hit.text)) || hit.el.closest("a[href]")) return { err: "هذا مو خيار في قائمة" };
    /* already the chosen one («selected, Saudi Arabia +966»): pressing it again could undo it — the list is only closed */
    const isOn = /^selected\b|^محدد/i.test(hit.text) || hit.el.getAttribute("aria-selected") === "true" || hit.el.getAttribute("aria-checked") === "true" || hit.el.getAttribute("aria-pressed") === "true";
    if (!isOn) { hit.el.scrollIntoView({ block: "center" }); hit.el.click(); await sleep(400); }
    /* a list that stays open after the choice (Amazon) hides the rest of the form behind 200 countries */
    const open = () => el.isConnected && (box ? box.isConnected && vis(box) : opts().length > 1), esc = (x) => { for (const t of ["keydown", "keyup"]) x.dispatchEvent(new KeyboardEvent(t, { key: "Escape", code: "Escape", keyCode: 27, bubbles: true })); };
    for (const shut of [() => esc(box || el), () => el.click(), () => { for (const t of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) document.body.dispatchEvent(new MouseEvent(t, { bubbles: true })); }]) { if (!open()) break; shut(); await sleep(350); }
    const text = hit.text.replace(/^selected,?\s*/i, ""); picked.set(el, text);
    return { ok: true, text };
  }
  /* «Upload file» as a plain button: the real file field is hidden behind it (Amazon and most modern forms), or the page makes it only when the button is pressed */
  const UPLOAD = /^(upload|attach|add|choose|select|browse)\b.{0,25}\b(files?|resume|cv|documents?|device|computer)\b|^(upload|attach|browse)( files?)?$|^(رفع|ارفع|ارفاق|إرفاق|تحميل|اختر|اختيار)\s*(ال)?(ملف|سيره|سيرة|مستند)/i, CLOUD = /linkedin|google|dropbox|onedrive|icloud|indeed/i;
  const isUpload = (el, label) => { const l = String(label || "").replace(/\s+/g, " ").trim(); return UPLOAD.test(l) && !CLOUD.test(l); };
  const filesIn = (root) => { const o = [...root.querySelectorAll("input[type=file]")]; for (const e of root.querySelectorAll("*")) if (e.shadowRoot) o.push(...filesIn(e.shadowRoot)); return o; };
  function fileBehind(el) {
    for (let n = el, k = 0; n && k < 8; n = n.parentElement || n.getRootNode?.()?.host, k++) {
      if (/^(BODY|HTML)$/.test(n.tagName)) break;
      const f = filesIn(n).filter((i) => !i.disabled); if (f.length) return f.length === 1 ? f[0] : null;
    }
    const all = filesIn(document).filter((i) => !i.disabled); return all.length === 1 ? all[0] : null;
  }
  /* what the button uploads: the hidden field's own words, then the button's, then the title of its step */
  function uploadKind(el, label, inp) {
    /* «do not include your passport or ID photo» is advice about the CV, not a request for them */
    const asks = (t) => String(t || "").split(/[.!\n؟?]+/).filter((x) => !/\b(do not|don'?t|avoid|exclude|without|remove|never|not include)\b|لا ت|بدون|تجنب/i.test(x)).join(" \n ");
    const bare = N([inp?.name, inp?.id, inp?.getAttribute("aria-label")].filter(Boolean).join(" ")), k0 = inp ? A.fileKind(inp) : "unknown";
    const k = k0 === "blocked" && !A.IDISH.test(bare) && !A.IDISH.test(N(asks(A.labelOf(inp)))) ? "unknown" : k0; if (k === "blocked" || A.BLOCK.test(N(label)) || A.IDISH.test(N(label))) return "blocked";
    if (!["doc", "unknown"].includes(k)) return k;
    for (let n = el, i = 0; n && i < 5; n = n.parentElement || n.getRootNode?.()?.host, i++) {
      const t = N(asks(String(n.innerText || "").slice(0, 600))); if (/^(BODY|HTML)$/.test(n.tagName)) break;
      if (A.IDISH.test(t)) return "blocked"; if (/resume|\bcv\b|curriculum|سيره/.test(t)) return "cv";
    }
    return k;
  }
  /* one part of a date drawn as separate little boxes (Workday «From: MM / YYYY»): the box may be see-through, zero-sized or aria-hidden while the person sees «MM» in its place */
  const PART_Q = '[data-automation-id^="formField"],fieldset,[role=group]';
  function datePart(el) {
    if (el.tagName !== "INPUT" || el.disabled || el.readOnly) return null;
    const id = (el.getAttribute("data-automation-id") || "") + " " + (el.id || ""), known = /dateSection(Month|Day|Year)/i.exec(id);
    const m = known || (roleOf(el) === "spinbutton" ? /^\s*(month|day|year)\s*$/i.exec(el.getAttribute("aria-label") || "") : null); if (!m) return null;
    let up = el.parentElement, shown = vis(el); for (let i = 0; !shown && up && i < 4; up = up.parentElement, i++) { const r = up.getBoundingClientRect(); shown = vis(up) && r.width > 4 && r.height > 4; }
    if (!shown) return null;
    const box = el.closest(PART_Q), head = box && ([...box.querySelectorAll("legend,label")].map((x) => x.innerText?.trim()).find((t) => t && !/^(month|day|year)$|^current value is/i.test(t)) || byIds(box, "aria-labelledby") || box.getAttribute("aria-label") || "").replace(/current value is\s*[\dMDY/.-]*/gi, " ") || "";
    const part = m[1].toLowerCase(), now = el.getAttribute("aria-valuenow"), name = clip(head.replace(/[*＊]/g, " ").replace(/\s+/g, " ").trim(), 80);
    return { part, q: (name ? name + " — " : "") + (part === "month" ? "Month (MM)" : part === "day" ? "Day (DD)" : "Year (YYYY)"), required: /[*＊]/.test(head) || el.required || el.getAttribute("aria-required") === "true", value: el.value || (+now > 0 ? now : ""), secret: /birth|\bdob\b|ميلاد/i.test(head) || A.BLOCK.test(N(head)) || A.IDISH.test(N(head)) };
  }
  /* «06/2026», «2026-06», «June 2026», «6» → the number this part takes */
  function partValue(part, raw) {
    const s = String(raw ?? "").trim(), y = (/\b(19|20)\d{2}\b/.exec(s) || [""])[0], rest = s.replace(y, " "), nums = rest.match(/\d{1,2}/g) || [];
    if (part === "year") return y;
    const mi = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"].findIndex((x) => new RegExp("\\b" + x, "i").test(s));
    const iso = /^(19|20)\d{2}-\d{1,2}-\d{1,2}$/.test(s);
    const v = part === "month" ? (mi >= 0 ? mi + 1 : nums.length === 1 || iso ? +nums[0] : 0) : (mi >= 0 || (nums.length === 1 && !y) ? +nums[0] : iso ? +nums[1] : 0);
    return v >= 1 && v <= (part === "month" ? 12 : 31) ? String(v).padStart(2, "0") : "";
  }
  /* a typed date box with a calendar beside it: the shape it wants is read from its placeholder / error, else the usual ones are tried in ONE step (the agent spent ten steps guessing on Amazon) */
  const badDate = (el) => el.getAttribute("aria-invalid") === "true" || (el.willValidate && !el.validity.valid);
  const isDateBox = (el) => el.tagName === "INPUT" && /^(text|tel|)$/.test(el.type || "") && (/\b(d{1,2}|m{1,3}|y{4})[\/. -]+(d{1,2}|m{1,3}|y{2,4})/i.test(el.placeholder || "") || (() => { for (let n = el.parentElement, i = 0; n && i < 4; n = n.parentElement, i++) { if ([...n.querySelectorAll("input:not([type=hidden])")].some((x) => x !== el && vis(x))) return false; if ([...n.querySelectorAll("button")].some((b) => /calendar|pick a date|choose date|التقويم/i.test((b.getAttribute("aria-label") || "") + " " + b.innerText))) return true; } return false; })());
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function dateParts(raw) {
    const s = String(raw || "").trim(); let m;
    if ((m = /^(\d{4})-(\d{1,2})(?:-(\d{1,2}))?$/.exec(s))) return { y: +m[1], mo: +m[2], d: +(m[3] || 0) };
    if ((m = /^(\d{1,2})[\/.-](\d{4})$/.exec(s))) return { y: +m[2], mo: +m[1], d: 0 };
    if ((m = /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/.exec(s))) return +m[1] > 12 ? { y: +m[3], mo: +m[2], d: +m[1] } : { y: +m[3], mo: +m[1], d: +m[2] };
    const mi = MON.findIndex((x) => new RegExp("\\b" + x, "i").test(s)), y = /\b(19|20)\d{2}\b/.exec(s); if (mi < 0 || !y) return null;
    const d = /\b(\d{1,2})\b/.exec(s.replace(y[0], " ")); return { y: +y[0], mo: mi + 1, d: d ? +d[1] : 0 };
  }
  async function fillDate(el, raw) {
    const p = dateParts(raw); if (!p || p.mo < 1 || p.mo > 12 || p.d > 31) return null;
    const d = p.d || new Date(p.y, p.mo, 0).getDate(), z = (n) => String(n).padStart(2, "0"), mon = MON[p.mo - 1];          // no day known: the month's last day, which also cannot be read as a month
    const make = (f) => f.replace(/y{4}/i, p.y).replace(/y{2}/i, String(p.y).slice(2)).replace(/m{3,}/i, "\u0001").replace(/m{1,2}/i, z(p.mo)).replace(/d{1,2}/i, z(d)).replace("\u0001", mon);
    const said = (el.placeholder || "") + " " + (A.errNear?.(el) || "") + " " + byIds(el, "aria-describedby"), want = /\b(?:d{1,2}|m{1,4}|y{4})(?:[\/. ,-]+(?:d{1,2}|m{1,4}|y{2,4})){1,2}\b/i.exec(said)?.[0];
    /* never «Enter» in a form: SAP SuccessFactors sends the whole application on it (MBRF 2026-12-24) */
    const put = async (v) => { el.focus?.(); setVal(el, v); el.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", code: "Tab", keyCode: 9, bubbles: true, cancelable: true })); el.dispatchEvent(new FocusEvent("focusout", { bubbles: true })); await sleep(450); return el.isConnected && !!el.value && !badDate(el); };
    for (const f of [...new Set([want, "MM/DD/YYYY", "DD/MM/YYYY", "YYYY-MM-DD", "MMM DD, YYYY", "DD MMM YYYY", "MM/YYYY"].filter(Boolean))]) if (await put(make(f))) { A.mark(el); return { ok: true, note: "typed as " + f.toUpperCase() + ", the page took it" }; }
    const err = clip(A.errNear?.(el) || byIds(el, "aria-describedby") || "", 160);
    HA.devlog?.agent("warn", "a date box turned every format down", { url: location.href, did: { asks: clip(said, 200), says: err } });
    return fail("الموقع رفض التاريخ بكل الصيغ" + (err ? ". رسالته: «" + err + "»" : "") + " — do not try other formats: the site refuses this DATE, not its shape. Go on with the other fields");
  }
  async function fillPart(el, p, raw) {
    const v = partValue(p.part, raw); if (!v) return fail("القيمة ما تناسب خانة " + p.q);
    /* Workday moves on to the next part by itself once two digits are in: the month can land in the year («06» → 2006). Each part is read back, one more try, and a neighbour we disturbed gets its own value back */
    const box = el.closest(PART_Q), sibs = box ? [...box.querySelectorAll("input")].filter((x) => x !== el && datePart(x)).map((x) => [x, datePart(x).value]) : [];
    const put = async (x, val) => { x.focus?.(); x.click(); x.select?.(); setVal(x, val); x.dispatchEvent(new FocusEvent("focusout", { bubbles: true })); await sleep(350); return +(datePart(x)?.value || 0) === +val; };
    let ok = await put(el, v); if (!ok) ok = await put(el, v);
    if (!ok) return fail("الموقع ما قبل التاريخ في خانة " + p.q);
    for (const [x, was] of sibs) if (was && x.isConnected && datePart(x)?.value !== was) await put(x, was);
    if (+(datePart(el)?.value || 0) !== +v) return fail("الموقع غيّر التاريخ في خانة " + p.q);
    const odd = sibs.filter(([x, was]) => !was && x.isConnected && datePart(x)?.value).map(([x]) => datePart(x)); if (odd.length) { A.mark(el); return { ok: true, note: "typed; the site also put " + odd.map((o) => o.value + " in " + o.part).join(", ") + " by itself — write the right value there next" }; }
    A.mark(el); return { ok: true, note: "typed" };
  }
  /* a «Calendar» button with no readable date box next to it: the shape of that part of the page is logged once (tags and names only, never a value) */
  let shapeLogged = "";
  function logDateShape(list) {
    const b = list.find((e) => /^(calendar|التقويم)$/i.test(String(e.getAttribute?.("aria-label") || e.innerText || "").trim())); if (!b || shapeLogged === location.pathname) return;
    const box = b.closest(PART_Q) || b.parentElement?.parentElement; if (!box || [...box.querySelectorAll("input")].some((i) => list.includes(i))) return; shapeLogged = location.pathname;
    const shape = [...box.querySelectorAll("*")].slice(0, 40).map((x) => { const r = x.getBoundingClientRect(); return x.tagName.toLowerCase() + ["role", "type", "data-automation-id", "aria-hidden", "aria-label", "aria-disabled", "contenteditable"].map((k) => x.hasAttribute(k) ? "[" + k + "=" + clip(x.getAttribute(k), 40) + "]" : "").join("") + (x.disabled ? "[off]" : "") + (x.readOnly ? "[ro]" : "") + " " + Math.round(r.width) + "x" + Math.round(r.height) + (getComputedStyle(x).visibility === "hidden" ? " hidden" : ""); });
    HA.devlog?.agent("warn", "a date field nobody can read on this page", { url: location.href, did: { shape } });
  }
  function collect() {
    const out = [], seen = new Set();
    const SEL = 'a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=link],[role=checkbox],[role=radio],[role=switch],[role=combobox],[role=option],[role=menuitem],[role=tab],[onclick],[contenteditable=""],[contenteditable="true"]';
    const walk = (root) => {
      for (const el of root.querySelectorAll(SEL)) { if (!seen.has(el)) { seen.add(el); out.push(el); } }
      for (const el of root.querySelectorAll("*")) if (el.shadowRoot) walk(el.shadowRoot);
    };
    walk(document);
    const ok = out.filter((el) => datePart(el) || !el.closest("[aria-hidden=true]") && !el.disabled && !el.closest('[aria-disabled=true]') && (vis(el) || shownBox(el)) && el !== document.getElementById("ha-fx-host"));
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
    /* an open list of dozens of plain buttons (all countries) goes last, so the form's own fields stay inside the 110-item cap */
    const crowd = new Map(), listOf = (el) => (el.tagName === "BUTTON" ? el.closest("ul,ol,[role=listbox],[role=list],[role=menu]") || el.parentElement : null);
    for (const el of ok) { const l = listOf(el); if (l) crowd.set(l, (crowd.get(l) || 0) + 1); }
    const crowded = (el) => (crowd.get(listOf(el)) || 0) > 40, all = [...first, ...steps, ...needed, ...ok.filter((el) => !inDlg(el) && !lifted.has(el))];
    return [...all.filter((el) => !crowded(el)), ...all.filter(crowded)];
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
  /* the «no» button of a cookie notice: refuses the optional cookies, or takes the necessary ones only. Never «accept all», never a button outside a cookie notice. */
  const COOKIE_NO = /^(?:(?:decline|reject|refuse|deny)(?: all| optional| non[- ]?essential| unnecessary)*(?: cookies)?|(?:accept |allow |use )?(?:only )?(?:strictly )?(?:necessary|essential|required)(?: cookies)?(?: only)?|continue without accepting|رفض(?: الكل| الجميع)?|(?:قبول )?(?:ملفات تعريف الارتباط )?الضروري[ةه] فقط)$/i;
  const COOKIE_TXT = /\bcookies?\b|ملفات (?:تعريف )?الارتباط/i;
  function cookieNo(el, label) {
    if (!COOKIE_NO.test(String(label || "").replace(/\s+/g, " ").trim())) return false;
    for (let n = el.parentElement || el.getRootNode?.()?.host, k = 0; n && k < 10; n = n.parentElement || n.getRootNode?.()?.host, k++) {
      if (/^(BODY|HTML|MAIN|FORM)$/.test(n.tagName) || n.querySelector("input:not([type=hidden]):not([type=checkbox]), select, textarea")) return false;
      const t = String(n.innerText || ""); if (t.length > 3000) return false;
      if (COOKIE_TXT.test(t.replace(label, "")) || /cookie|onetrust|gdpr/i.test(n.id + " " + (n.getAttribute("class") || "") + " " + (n.getAttribute("aria-label") || ""))) return true;
    }
    return false;
  }
  /* an agreement on the page: the «Accept» button of an open window (or of a page with no fields), judged by the WHOLE text the person would accept */
  const AGREE_YES = /^(i )?(agree|accept|consent)( and continue| & continue)?$|^(أوافق|اوافق|موافق|قبول)( ومتابعة)?$/i, AGREE_NO = /^((i )?(decline|disagree)|i (do not|don'?t) (agree|accept)|لا أوافق|لا اوافق|رفض)$/i;
  const AGREE_TXT = /privacy|terms|consent|agreement|personal data|الخصوصي|الشروط|موافق|اتفاقي|البيانات الشخصي/i;
  const openBox = (el) => { for (let n = el; n; n = n.getRootNode?.()?.host) { const d = n.closest?.('[role="dialog"],[role="alertdialog"],[aria-modal="true"],dialog[open]'); if (d) return d; } return null; };
  function agreement(el, label) {
    const l = String(label || "").replace(/\s+/g, " ").trim(), win = /^(continue|متابعة)$/i.test(l) && openBox(el);
    /* a small window that IS the consent statement and says «click on Continue» (SAP / Hikma): Continue is its «Accept» */
    const yes = AGREE_YES.test(l) || (!!win && /(consent|privacy) statement|بيان (الخصوصية|الموافقة)/i.test(String(win.innerText || ""))), no = !yes && AGREE_NO.test(l);
    if ((!yes && !no) || !HA.agreement) return null;
    const box = openBox(el) || document.body;
    if ([...box.querySelectorAll("input:not([type=hidden]),select,textarea")].some(vis)) return null;
    const t = String(box.innerText || "");
    if (/\bcookies?\b|ملفات (تعريف )?الارتباط/i.test(t.slice(0, 400)) || HA.agreement.sends(t)) return null;
    const frame = [...box.querySelectorAll("iframe,embed,object")].some(vis);
    if (!frame && !AGREE_TXT.test(t)) return null;
    if (no) return { agreeNo: true };
    const why = HA.agreement.risk(t) || (frame ? "ما قدرنا نقرأ نصها" : "");
    return { agree: why ? "risky" : "ok", ...(why ? { agreeWhy: why } : {}), ...(/must (accept|agree)|required to (accept|agree)|لا يمكن المتابعة|يجب (عليك )?(الموافقة|قبول)/i.test(t) ? { agreeMust: true } : {}) };
  }
  /* «Read and accept the privacy statement»: a link that only OPENS the text (SuccessFactors) */
  const agreeOpen = (el, label) => /\b(read|review|view)\b.{0,20}\b(accept|agree)\b|(اقرأ|اطلع).{0,25}(وافق|الموافقة|اقبل)/i.test(String(label || "")) && !el.closest("[aria-hidden=true]") && (el.getAttribute("aria-haspopup") === "dialog" || el.getAttribute("role") === "button") && !/^https?:/i.test(el.getAttribute("href") || "");
  /* a box the site ticked by itself that only signs the person up for messages */
  const MAILS = /(receive|send me|get|hear)\b.{0,30}\b(notifications?|updates?|news|alerts?|e-?mails?|more about)|newsletter|marketing|promotion|job alerts?|talent (community|network)|(استلام|استقبال|ارسال|إرسال).{0,20}(إشعارات|اشعارات|رسائل|تنبيهات)|نشر[هة]|تسويق/i;
  const optOut = (el, n) => {
    if (CONSENT.test(n) || A.isRequired(el)) return false;
    const p = el.closest("tr,li,label") || el.parentElement, near = p && p.querySelectorAll("input,select,textarea").length === 1 ? N(p.textContent).slice(0, 300) : "";
    return MAILS.test(n + " " + N(el.labels?.[0]?.textContent || "") + " " + near);
  };
  /* what would clicking this do? login | account | final (submits an application) | null */
  /* a page whose only fields are an e-mail / user name and one password: its «Submit» signs in, it sends no application (JD on Workday was reported as «reached the last step») */
  const signInOnly = (el, n) => { if (!/^(submit|ارسال|إرسال)$/i.test(n) || el.closest("a[href]")) return false;
    const box = el.closest("[role=dialog],[aria-modal=true],dialog");          // a sign-in window over a page that has its own sign-in form: only the window counts
    const f = deepAll("input:not([type=hidden]),select,textarea").filter((x) => (!box || box.contains(x)) && vis(x) && !x.disabled && !/^(submit|button|image|reset)$/i.test(x.type || "")), pw = f.filter((x) => x.type === "password"), rest = f.filter((x) => x.type !== "password" && x.type !== "checkbox");
    return pw.length === 1 && rest.length <= 1 && rest.every((x) => x.tagName === "INPUT" && /e-?mail|user|login|بريد|مستخدم/i.test(A.labelOf(x) + " " + x.type + " " + x.name + " " + x.id)); };
  const classify = (el, n) => {
    if (signInOnly(el, n)) return "login";
    if (LOGIN.test(n) && !SUBMIT.test(n)) return "login";
    if (ACCOUNT.test(n) && !SUBMIT.test(n)) return "account";
    /* «Apply» is the final button only inside a form that holds the application's own fields. A <button> is type=submit by default, and many
       job pages wrap the whole page in one form with just a search box: there «APPLY NOW» only OPENS the application, it does not send it. */
    const form = el.closest("form"), inForm = !!form && applicantForm(form);
    if (SUBMIT.test(n) || (APPLYWORD.test(n) && (inForm || /(^|\.)(naukrigulf\.com|gulftalent\.com|bayt\.com|jadarat\.sa|indeed\.com)$/i.test(location.hostname)))) return "final";          /* on the job boards themselves «Apply» / «تقديم» may send in one click (or one «نعم»): always final there */          /* there the job page's «Apply» may send the application in one click */
    /* «By clicking Continue you submit your application»: that Continue is the final button */
    if (/^(next|next step|continue|proceed|save (and|&) continue|التالي|متابعه|استمرار|حفظ ومتابعه)$/.test(n) && HA.agreement?.clickSends((form || el.closest("[role=dialog],main") || document.body).innerText)) return "final";
    return null;
  };
  /* a job board's own «Apply», outside the application form: it may send, or only open the form */
  const appBox = (el) => { const fm = el.closest("form,[role=dialog],[aria-modal=true],dialog"); return !!fm && applicantForm(fm); };
  const popup = (el) => { for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) if (/modal|popup|dialog/i.test(String(p.className?.baseVal ?? p.className)) && /fixed|absolute/.test(getComputedStyle(p).position)) return true; return false; };          // a pop-up window with no role
  const isEntry = (el, n) => APPLYWORD.test(n) && /\bapply\b|تقديم|تقدم|قدم/.test(n) && !/submit|send|confirm|complete|finish|finalize|ارسال|اعتماد|تاكيد|اتمام|تقديم الطلب/.test(n) && !el.closest("[role=dialog],[aria-modal=true],dialog") && !popup(el) && !appBox(el);
  const describe = () => {
    const list = collect(); try { logDateShape(list); } catch { /* */ } els = []; const items = [], destinations = new Map();
    const selected = list.filter(el => el.tagName==='INPUT' && el.type==='radio' && el.name && el.checked);
    let truncated=false;
    for (const el of list) {
      if (items.length >= 110) {
        if (A.isRequired(el) || el.getAttribute('aria-invalid')==='true') truncated=true;
        continue;
      }
      const kind = kindOf(el), label = labelOf(el, kind);
      if (kind === "button" && el.tabIndex < 0 && el.parentElement?.querySelector("input[role=combobox]")) continue;          // the arrow drawn beside a list box: the box itself is listed
      if (!label && !["input", "textarea", "select", "file", "password", "checkbox", "radio"].includes(kind)) continue;
      const i = els.push(el) - 1, sens = sensitiveEl(el, kind), n = N(label);
      const d = { i, kind, label: HA.guard ? HA.guard.text(label).text : label }; if (el.closest("form, [role=dialog], [aria-modal=true], dialog")) { d.inForm = true; if (appBox(el)) d.appForm = true; }
      if (HA.guard?.isAiTrap(label)) d.aiTrap = true;
      if (kind==='input' || kind==='select') {
        const group=el.closest('fieldset,section,[role=group]');
        const title=group?.querySelector(':scope > legend,:scope > h2,:scope > h3,:scope > [role=heading]');
        if (title && vis(title)) d.section=clip(title.innerText,80);
        else if (group?.getAttribute('aria-label')) d.section=clip(group.getAttribute('aria-label'),80);
      }
      if (kind==='radio' || kind==='checkbox') { const q = kind === 'radio' ? boxQ(el, label) : questionOf(el); if (q && q !== label) d.question = HA.guard ? HA.guard.text(q).text : q;
        if (kind === 'radio' && HA.guard?.isAiTrap(q || label)) { if (HA.guard.isAiNotes(q || label)) { d.notes = true; delete d.aiTrap; } else d.aiTrap = true; } }
      if (kind==='radio' && el.tagName!=='INPUT' && el.closest('[role=radiogroup],fieldset,[role=group]')?.querySelector('[role=radio][aria-checked=true]')) d.groupAnswered=true;
      if (kind==='button' && el.closest('[role=option],[role=listbox]') && !el.closest('a[href]')) d.option = true;
      if (kind==='radio' && el.tagName==='INPUT' && el.name && selected.some(r=>r.name===el.name && r.form===el.form && r.getRootNode()===el.getRootNode())) d.groupAnswered=true;
      if (kind==='input' && (roleOf(el)==='combobox' || el.hasAttribute('aria-autocomplete'))) d.combo=true;
      if (el.type && !["text", "button", "submit"].includes(el.type) && el.tagName === "INPUT") d.type = el.type;
      if (kind === "input" || kind === "textarea" || kind === "select" || kind === "password") {
        /* a dropdown still on its placeholder («--», «Select One»: an option whose value is empty) is EMPTY — it was read as filled with «--» and the agent never chose */
        d.value = sens ? (el.value ? "[hidden]" : "") : clip(el.tagName === "SELECT" ? (el.value === "" ? "" : el.selectedOptions[0]?.textContent) : el.value ?? el.textContent, 80);
        if (!sens && !d.value && kind === "input") { const c = A.chosen?.(el); if (c) d.value = c; }
        if (A.isRequired(el)) d.required = true;
        if (el.value && (el.getAttribute("aria-invalid") === "true" || (el.willValidate && !el.validity.valid))) { d.invalid = true; const er = clip(A.errNear?.(el) || "", 120); if (er && !sens) d.error = HA.guard ? HA.guard.text(er).text : er; }
        if (el.placeholder && !sens) d.hint = clip(el.placeholder, 40);
        /* the placeholder («--», «Select One»: empty value) is not a choice — picking it changes nothing (Taleo-like page in the training ground looped on «--») */
        if (el.tagName === "SELECT") { const real = [...el.options].filter((o) => o.value !== "" && !o.disabled); d.options = (real.length ? real : [...el.options].filter((o) => o.textContent.trim())).slice(0, 40).map((o) => clip(o.textContent, 50)); }
      }
      if (kind === "checkbox" || kind === "radio") { d.checked = el.checked ?? el.getAttribute("aria-checked") === "true"; if (!d.notes && riskyQ(el, label)) { d.consent = true; d.consentRisky = true; } else if (!d.notes && isConsent(el, n)) { d.consent = true; if (!harmlessConsent(el, n) || HA.agreement?.risk(consentText(el, n))) d.consentRisky = true; } if (kind === "checkbox" && d.checked && optOut(el, n)) d.optOut = true; if (A.isRequired(el)) d.required = true; }
      if (sens) d.sensitive = true;
      const dp = kind === "input" ? datePart(el) : null; if (dp) { d.question = HA.guard ? HA.guard.text(dp.q).text : dp.q; d.datePart = dp.part; d.value = dp.secret ? (dp.value ? "[hidden]" : "") : dp.value; if (dp.required) d.required = true; if (dp.secret) d.sensitive = true; }
      if (kind === "button" && !d.option && isPicker(el, label)) { d.picker = true; const p = pickerInfo(el); if (p.q && N(p.q) !== N(label)) d.question = HA.guard ? HA.guard.text(p.q).text : p.q; if (p.required) d.required = true; d.value = picked.get(el) || p.value; if (A.BLOCK.test(N(p.q)) || A.IDISH.test(N(p.q))) d.sensitive = true; if (HA.guard?.isAiTrap(p.q)) d.aiTrap = true; }
      if (kind === "button" && isUpload(el, label)) { const inp = fileBehind(el); d.uploadBtn = inp ? "field" : "open"; d.fileKind = uploadKind(el, label, inp); if (inp?.accept) d.accept = clip(inp.accept, 80); if (inp?.files?.length) d.value = clip([...inp.files].map((f) => f.name).join(", "), 80); }
      if (kind === "file") { d.fileKind = A.fileKind(el); if (el.accept) d.accept = clip(el.accept, 40); d.value = el.files?.length ? clip([...el.files].map((f) => f.name).join(", "), 80) : ""; if (A.isRequired(el)) d.required = true; }
      if (kind === "link") { try { const u = new URL(el.href, location.href); if (u.origin===location.origin && u.protocol==='https:' && el.getAttribute('href') && u.href!==location.href && !el.hasAttribute('download')) {
        if (!destinations.has(u.href)) destinations.set(u.href, destinations.size+1);
        d.entryTarget=destinations.get(u.href);
      } d.href = u.hostname + clip(u.pathname, 40); if (!sameSite(u.href)) d.external = true; } catch { /* */ } }
      if (kind === "button" || kind === "link") {
        const c = classify(el, n); if (c) { d.act = c; if (c === "final" && isEntry(el, n)) d.entry = true; } else if (kind === "button" && cookieNo(el, label)) d.cookieNo = true;
        else if (agreeOpen(el, label)) d.agreeOpen = true; else if (kind === "button") Object.assign(d, agreement(el, label) || {});
      }
      items.push(d);
    }
    /* the list puts empty fields first; `pos` keeps the page's own order (which «Year» is From, which is To) */
    els.map((el, i) => [el, i]).sort((a, b) => a[0] === b[0] ? 0 : a[0].compareDocumentPosition(b[0]) & 4 ? -1 : 1).forEach(([, i], p) => { if (items[i]) items[i].pos = p; });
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
  /* the password boxes the person can really use now: a sign-in window open over a sign-up form (Workday) counts alone, never the form behind it */
  const inFront = (l) => { const live = l.filter((i) => vis(i) && !i.closest("[aria-hidden=true],[inert]")), box = live.map((i) => openBox(i)).filter(Boolean).at(-1); return box ? live.filter((i) => box.contains(i)) : live; };
  const pwBoxes = () => inFront([...document.querySelectorAll("input[type=password]")]);
  function fillPw(pw, mode) {
    const boxes = pwBoxes().filter((i) => !i.disabled && !i.readOnly && !i.value);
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
    const pw = pwBoxes().filter((i) => !i.value);
    if (!pw.length) return false;
    for (const i of pw) if (!i.getAttribute("autocomplete") || /^(off|on|current-password)$/i.test(i.getAttribute("autocomplete"))) i.setAttribute("autocomplete", "new-password");   // tells the browser: offer a strong new password here
    pw[0].scrollIntoView({ block: "center" }); pw[0].focus();
    try { pw[0].style.outline = "3px solid #f59f00"; pw[0].style.outlineOffset = "2px"; } catch { /* */ }
    return true;
  }
  function flags() {
    const pw = pwBoxes(), pwBox = pw.length ? openBox(pw[0]) : null;
    const cap = [...document.querySelectorAll('iframe[src*="recaptcha"],iframe[src*="hcaptcha"],iframe[src*="turnstile"],iframe[src*="captcha"],.g-recaptcha,.h-captcha,.cf-turnstile,[data-sitekey]')].some((e) => { const r = e.getBoundingClientRect(); return r.width >= 100 && r.height >= 40 && vis(e); }) || CAPTXT.test(document.body?.innerText?.slice(0, 4000) || "");
    const otp = [...document.querySelectorAll("input")].some((i) => vis(i) && !i.value && (/one-time-code/.test(i.getAttribute("autocomplete") || "") || /\b(otp|verification code|one.?time)\b|رمز التحقق|رمز التاكيد|رمز التفعيل/.test(N(A.labelOf(i) + " " + (i.name || "") + " " + (i.id || "")))));
    const confirmPw = [...document.querySelectorAll("input")].some((i) => vis(i) && !i.closest("[aria-hidden=true],[inert]") && (!pwBox || pwBox.contains(i)) && /confirm.{0,6}password|retype|repeat password|تاكيد كلمه المرور|اعاده كلمه المرور/.test(N(A.labelOf(i) + " " + (i.name || ""))));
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
    let el = els[a.index];
    if (!el || !el.isConnected) return fail("العنصر ما عاد موجود — خذ لقطة جديدة");
    const kind = kindOf(el), label = labelOf(el, kind);
    await HA.userGate?.wait();                      // the person touched the page → wait (5 s hands-off / 15 s with intervention)
    el.scrollIntoView({ block: "center", behavior: "instant" });
    FX?.highlight(el, label);
    await sleep(380);
    if (!el.isConnected || el.disabled || (!datePart(el) && el.closest('[aria-busy=true],[aria-disabled=true],[aria-hidden=true]')) ||
        (a.expectedKind && a.expectedKind!==kindOf(el)) ||
        (a.expectedLabel != null && a.expectedLabel!==(HA.guard?.text(labelOf(el,kind)).text ?? labelOf(el,kind)))) return fail('تغيّر النموذج، نحتاج قراءة جديدة');
    const n = N(label);

    if (type === "fill") {
      if (!["input", "textarea"].includes(kind)) return fail("هذا العنصر ما يقبل كتابة");
      if (sensitiveEl(el, kind)) return fail("حقل حسّاس (كلمة مرور/رمز/هوية/جواز/آيبان/بطاقة/تاريخ ميلاد) — يعبّيه المستخدم بنفسه");
      if (HA.guard?.isAiTrap(label)) return fail("سؤال عن الذكاء الاصطناعي أو فخ للبوتات — يجاوبه المستخدم بنفسه (ask_user)");
      { const dp = datePart(el); if (dp) return dp.secret ? fail("حقل حسّاس (تاريخ ميلاد) — يعبّيه المستخدم بنفسه") : fillPart(el, dp, a.value); }
      let v = String(a.value ?? ""); if (v.length > 2000) return fail("النص طويل");
      if (isDateBox(el)) { const r = await fillDate(el, v); if (r) return r; }
      if (A.isPhoneBox?.(el, HA.norm(label)) && A.parsePhone(v)) v = A.phoneFor(v, el);          // one phone rule: a separate country-code box next to it → the local number only
      el.focus?.();
      if (el.isContentEditable) { el.textContent = v; el.dispatchEvent(new InputEvent("input", { bubbles: true, data: v })); } else setVal(el, v);
      A.mark(el);
      if (el.getAttribute("role") === "combobox" || el.getAttribute("aria-autocomplete")) { if (!v.trim()) return { ok: true, note: "cleared" }; const hit = await A.pickSuggestion(el, v).catch(() => false); return { ok: true, note: hit ? "typed and picked the matching option" : "typed, but NO matching option was picked from its list — use select, or open the list and click the option" }; }
      return { ok: true, note: "typed" };
    }
    if (type === "select") {
      if (sensitiveEl(el, kind)) return fail("حقل حسّاس");
      if (HA.guard?.isAiTrap(label)) return fail("سؤال عن الذكاء الاصطناعي أو فخ للبوتات — يجاوبه المستخدم بنفسه (ask_user)");
      if (el.tagName === "SELECT") { const o = pickOpt(el, a.value); if (!o) return fail("ما لقيت خيار يطابق «" + clip(a.value, 40) + "». الخيارات: " + [...el.options].slice(0, 12).map((x) => clip(x.textContent, 30)).join(" | ")); setVal(el, o.value); A.mark(el); return { ok: true, note: "selected " + clip(o.textContent, 40) }; }
      if (kind==='input' && (roleOf(el)==='combobox' || el.hasAttribute('aria-autocomplete'))) {
        const value=String(a.value ?? '').trim();
        if (a.any) {          // simulation: any real option of this list
          el.focus(); if (el.getAttribute('aria-expanded') !== 'true') { el.click(); await sleep(900); }
          const ids = (el.getAttribute('aria-controls') || el.getAttribute('aria-owns') || '').split(/\s+/).filter(Boolean), roots = ids.map((id) => document.getElementById(id)).filter(Boolean);
          const o = (roots.length ? roots : [document]).flatMap((r) => [...r.querySelectorAll('[role=option]')]).find((x) => vis(x) && x.innerText.trim() && !/^(select|choose|--|اختر|no selection)/i.test(x.innerText.trim()) && !x.querySelector('a[href]'));
          if (!o) return fail('ما ظهرت خيارات في القائمة');
          o.click(); await sleep(300); return { ok: true, note: 'simulation: picked an option' };
        }
        if (!value || value.length>120) return fail('راجع اختيار القائمة');
        const old = el.value, had = !!old; el.focus();          // the choice made earlier is never wiped by a second try
        if (el.tagName==='INPUT' && !el.readOnly) setVal(el,value);
        else if (el.getAttribute('aria-expanded')!=='true' && !el.closest('a,button')) el.click();
        const hit=await A.pickSuggestion(el,value);
        if (!hit) {
          if (!had && el.isConnected && el.tagName==='INPUT' && !el.readOnly && el.value===value) setVal(el,'');
          let L = listNow(el);
          /* the text typed above narrowed the list to nothing: show the whole list again and read what it really offers («Course» on SAP) */
          if (el.isConnected && el.tagName === 'INPUT' && !el.readOnly && el.getAttribute('role') === 'combobox' && el.hasAttribute('aria-expanded')) {
            const show = async (v) => { setVal(el, v); el.dispatchEvent(new KeyboardEvent('keyup', { key: v ? v.slice(-1) : 'Backspace', bubbles: true })); await sleep(600); if (!listNow(el).length) { el.click(); await sleep(700); } return listNow(el); };
            L = await show('');
            if (L.length >= 100 && !L.some((t) => /\bother\b|أخرى|اخرى/i.test(t))) L = [...L, ...(await show('Other')).filter((t) => /\bother\b/i.test(t))];
            if (el.isConnected && el.value !== old) setVal(el, old);
          }
          const few = [...L.slice(0, 12), ...L.slice(12).filter((t) => /\bother\b|أخرى|اخرى/i.test(t)).slice(0, 2)];
          return fail('ما لقينا خيار مطابق في قائمة الحقل' + (few.length ? '. الخيارات: ' + few.map((t) => clip(t, 30)).join(' | ') + (L.length > few.length ? ' … (' + L.length + ')' : '') + ' — choose the closest one or «Other»' : ''));
        }
        return {ok:true,note:'selected matching suggestion'};
      }
      if (kind === "button" && isPicker(el, label) && (a.any || String(a.value ?? "").trim())) {
        const p = pickerInfo(el); if (HA.guard?.isAiTrap(p.q)) return fail("سؤال عن الذكاء الاصطناعي — يجاوبه المستخدم بنفسه (ask_user)"); if (A.BLOCK.test(N(p.q)) || A.IDISH.test(N(p.q))) return fail("حقل حسّاس");
        const r = await pickFromButton(el, a.value, a.any); return r.ok ? { ok: true, note: "selected " + clip(r.text, 40) } : fail(r.err); }
      if (kind !== "button" || !isPicker(el, label)) return fail("هذا مو قائمة اختيار — استخدم click للأزرار");          // «select» on a plain button would press it without the final-button rules
      FX?.ripple(el); el.click(); await sleep(500); return { ok: true, note: "opened — pick the option in the next snapshot" };
    }
    if (type === "check") {
      if (!["checkbox", "radio"].includes(kind)) return fail("هذا مو خانة اختيار");
      if (isConsent(el, n) || (el.closest("label")?.textContent && CONSENT.test(N(el.closest("label").textContent)))) {
        const risky = !harmlessConsent(el, n) || MARKETING.test(n) || !!HA.agreement?.risk(consentText(el, n));
        if (a.checked !== false && risky) return fail("خانة موافقة فيها رسوم/اشتراك/تسويق — المستخدم يقرر بنفسه");
        if (a.checked === false && !risky) return fail("ما نشيل موافقة الشروط");          // un-ticking a marketing / fees box is always allowed: it only keeps the person out of it
      }
      if (a.checked !== false && riskyQ(el, label) && !HA.guard?.isAiNotes(boxQ(el, label))) return fail("سؤال موافقة فيه رسوم/اشتراك/تسويق — المستخدم يقرر بنفسه");
      const cur = el.checked ?? el.getAttribute("aria-checked") === "true", want = a.checked !== false;
      if (cur !== want && !(kind === "radio" && !want)) {
        const on = () => el.checked ?? el.getAttribute("aria-checked") === "true", settle = async () => { for (let i = 0; i < 8; i++) { await sleep(100); if (el.isConnected && on() !== want) continue; await sleep(150); if (!el.isConnected || on() === want) return true; } return false; };
        FX?.ripple(el); el.click();
        /* some boxes ignore a click on the hidden input or take it back when the page redraws (Workday terms box): look again, then press its label once */
        if (kind === "checkbox" && !(await settle())) { const lb = el.labels?.[0] || el.closest("label"); if (lb && !lb.querySelector("a[href]")) lb.click(); else el.click(); if (!(await settle())) return fail("الخانة ما قبلت العلامة"); }
      }
      return { ok: true, note: want ? "checked" : "unchecked" };
    }
    if (type === "upload") {
      const behind = !isFileIn(el);          // judged by uploadKind below
      if (behind) {
        if (kind !== "button" || !isUpload(el, label)) return fail("هذا مو حقل رفع ملف");
        if (uploadKind(el, label, fileBehind(el)) === "blocked") return fail("حقل رفع هوية/جواز — ما نرفع وثائق الهوية");
        let inp = fileBehind(el);
        if (!inp && a.armed) { el.click(); for (let i = 0; i < 12 && !inp; i++) { await sleep(200); inp = document.querySelector("input[type=file][data-ha-picked]") || fileBehind(el); } }          // the page's own picker is held back by the background script meanwhile
        if (!inp) return fail("ما لقينا خانة الملف ورا الزر");
        el = inp;
      }
      const fk = behind ? "" : A.fileKind(el); if (fk === "blocked") return fail("حقل رفع هوية/جواز — ما نرفع وثائق الهوية");
      const all = (a.files || []).slice(0, 3); if (!all.length) return fail("ما فيه ملف");
      /* only files the field accepts (the job's tailored Word copy first, then the person's original CV — whichever the field takes) */
      const files = all.filter((f) => A.fileFits(el, f)); if (!files.length) return fail(`الخانة تقبل ${clip(el.accept, 40)} بس، والملف ${all.map((f) => f.name).join(" / ")} — يحتاج المستخدم يرفع نسخة بهالنوع`);
      const dt = new DataTransfer();
      for (const f of el.multiple && !a.one ? files : files.slice(0, 1)) dt.items.add(new File([HA.fromB64(f.b64)], f.name, { type: f.type || "application/octet-stream" }));
      el.files = dt.files; el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); A.mark(el);
      return { ok: true, note: "uploaded " + [...dt.files].map((f) => f.name).join(", ") };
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
      FX?.ripple(el); await sleep(120);
      if (act2 === "final") { const p = await ext.runtime.sendMessage({ type: "agent:permit", entry: isEntry(el, n) }).catch(() => null); if (p?.go !== true) return { ok: false, stopped: true, err: "توقف التشغيل قبل الإرسال" }; }
      el.click();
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
          const boxes=pwBoxes();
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
