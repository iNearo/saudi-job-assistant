/* Form filling used by the on-page helper and by the apply engine.
   Fills what we can answer (profile + saved answers), never touches passwords / ID numbers / IBAN / OTP / captcha,
   never ticks consent boxes, and reports required questions it could not answer so a human can answer them once. */
(function (g) {
  const HA = g.HA;
  const BLOCK = new RegExp(["password", "passwd", "كلمة المرور", "iban", "آيبان", "ايبان", "national.?id", "\\b(personal|identity|taxpayer|tax|citizen|civil|resident|government) id\\b", "\\b(id|identity|identification) (number|no)\\b", "\\btax (number|no)\\b", "iqama", "رقم الهوية", "الهوية الوطنية", "رقم الاقامة", "رقم الإقامة", "passport", "جواز", "captcha", "otp", "one.?time", "رمز التحقق", "رمز التأكيد", "card.?number", "cvv", "expir"].map((x) => /[؀-ۿ]/.test(x) ? HA.norm(x) : x).join("|"), "i");

  const clean = (s) => String(s || "").replace(/\s+/g, " ").replace(/\b(required|مطلوب)\b|[*＊]/gi, "").trim();
  const vis = (el) => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length) && getComputedStyle(el).visibility !== "hidden";

  /* the visible question text of a control */
  function labelOf(el) {
    const parts = [];
    for (const l of el.labels || []) parts.push(l.innerText);
    const lb = el.getAttribute("aria-labelledby"); if (lb) lb.split(/\s+/).forEach((id) => parts.push((el.getRootNode?.().getElementById?.(id) || document.getElementById(id))?.innerText));
    parts.push(el.getAttribute("aria-label"));
    if (!parts.filter(Boolean).length) {
      const fs = el.closest("fieldset"); if (fs) parts.push(fs.querySelector("legend")?.innerText);
      if (!parts.filter(Boolean).length) { const c = el.closest("[class*='form-element'], [class*='field'], [class*='Field'], .form-group, .form-row, div"); if (c) parts.push((c.querySelector("label, legend, [class*='label'], span")?.innerText) || ""); }
    }
    if (!parts.filter(Boolean).length) parts.push(el.placeholder, el.title);
    const seen = new Set(); return clean(parts.filter(Boolean).map((p) => clean(p)).filter((p) => p && !seen.has(HA.norm(p)) && seen.add(HA.norm(p))).join(" "));      // <label> and aria-label often say the same thing («Country Country»): once
  }
  const blobOf = (el) => HA.norm([labelOf(el), el.getAttribute("autocomplete"), el.name, el.id, el.type].filter(Boolean).join(" "));
  const isRequired = (el) => el.required || el.getAttribute("aria-required") === "true" || /[*＊]/.test([...(el.labels || [])].map((l) => l.innerText).join(" ")) || /\b(required|مطلوب)\b/i.test([...(el.labels || [])].map((l) => l.innerText).join(" "));

  const setVal = (el, v) => {
    const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : el.tagName === "SELECT" ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el, v);
    const typeahead = el.getAttribute?.("role") === "combobox" || !!el.getAttribute?.("aria-autocomplete");          // a type-and-pick box (react-select on Greenhouse, Workday): no «change»/«blur» — they close the list and clear what was typed before a suggestion is picked
    if (typeahead && !document.hasFocus()) { el.dispatchEvent(new FocusEvent("focus")); el.dispatchEvent(new FocusEvent("focusin", { bubbles: true })); }      // a window in the back (a sign-in pop-up has the focus) gets no focus event from .focus(): the list would never open
    for (const t of typeahead ? ["input"] : ["input", "change", "blur"]) el.dispatchEvent(new Event(t, { bubbles: true }));
  };
  const mark = (el) => { try { el.style.outline = "2px solid #2563eb"; el.style.outlineOffset = "2px"; el.setAttribute("data-ha-filled", "1"); } catch { /* */ } };
  /* the page in colours (v0.4): blue = we filled it (check it), yellow = required and still empty, red = a question about AI (answer it yourself) — with a small key in the corner */
  function paint(root) {
    let need = 0, ai = 0;
    for (const el of root.querySelectorAll("input, textarea, select")) {
      if (el.disabled || el.type === "hidden" || /^(submit|button|image|reset)$/.test(el.type) || !vis(el) || el.hasAttribute("data-ha-filled")) continue;
      const q = labelOf(el), empty = el.type === "radio" || el.type === "checkbox" ? !root.querySelector(`input[name="${CSS.escape(el.name || "-")}"]:checked`) && !el.checked : !String(el.value || "").trim();
      const c = HA.guard?.isAiTrap?.(q) ? "#dc2626" : isRequired(el) && empty ? "#f59e0b" : ""; if (!c) continue;
      try { el.style.outline = `2px solid ${c}`; el.style.outlineOffset = "2px"; } catch { /* */ } if (c === "#dc2626") ai++; else need++;
    }
    if (document.getElementById("ha-key")) return;
    const k = document.createElement("div"); k.id = "ha-key"; k.dir = "rtl";
    k.style.cssText = "position:fixed;left:12px;bottom:12px;z-index:2147483646;background:#111827;color:#f9fafb;font:12px/1.7 system-ui,sans-serif;padding:8px 12px;border-radius:10px;box-shadow:0 4px 14px rgba(0,0,0,.3);opacity:.93;cursor:pointer";
    const dot = (c, t) => { const r = document.createElement("div"), d = document.createElement("span"); d.style.cssText = `display:inline-block;width:10px;height:10px;border-radius:3px;margin-inline-end:6px;border:2px solid ${c}`; r.append(d, t); return r; };
    k.append(dot("#2563eb", "عبّيناها — راجعها"), dot("#f59e0b", `مطلوبة وفاضية${need ? ` (${need})` : ""}`), dot("#dc2626", `سؤال عن الذكاء الاصطناعي — جاوبه أنت${ai ? ` (${ai})` : ""}`));
    k.title = "اضغط لإخفاء"; k.onclick = () => k.remove(); document.body.appendChild(k);
  }

  /* phone numbers: «05xxxxxxxx» / «+9665…» / «009665…» → which country-code option to pick, and the number to type.
     ONE rule everywhere (autofill, the agent's own fills, page fixes):
       a separate country-code box next to the number (select, combobox, intl-tel-input dial code) → the local number only: no +966 / 00966 / 966, no leading 0 → 551234567
       one phone box → what the box asks for (placeholder / pattern / maxlength: «05…» → 0551234567, «+966…» → +966551234567), else E.164 +966551234567 */
  const digits = (v) => String(v || "").replace(/[^\d+]/g, "");
  const CC = ["966", "971", "965", "974", "973", "968", "20", "962", "1", "44", "91", "92", "63", "880", "977", "94", "249", "212", "216", "213", "961", "963", "964", "967"];
  const CODE_RE = /country (phone |dial(ing)? |calling )?code|phone (country|code)|dial(ing)? code|calling code|country prefix|phone prefix|رمز الدول|مفتاح الدول|كود الدول|رمز الاتصال|مفتاح الاتصال|مفتاح الهاتف/;
  const NOT_CODE = /without|excluding|exclude|no country|بدون|من غير|دون (رمز|مفتاح|كود)/;
  /* «Mobile Number (with Country code)» (SAP) is the NUMBER, written with its code — not the code box (it got «+966» alone) */
  const WITH_CODE = /\b(with|including|include|incl)\b.{0,14}\bcode\b|(مع|شامل|متضمن) (ال)?(رمز|مفتاح|كود)/;
  /* «+966 55 123 4567» → { cc: "966", nat: "551234567" }; a Saudi number written locally («05…», «5…») is +966; anything unreadable → null */
  function parsePhone(v) {
    let d = digits(v); if (!d) return null;
    if (d.startsWith("00")) d = "+" + d.slice(2);
    if (d.startsWith("+")) { const n = d.slice(1).replace(/\D/g, ""), cc = CC.filter((c) => n.startsWith(c)).sort((a, b) => b.length - a.length)[0]; return cc ? { cc, nat: n.slice(cc.length).replace(/^0/, "") } : null; }
    d = d.replace(/\D/g, "");
    if (/^9665\d{8}$/.test(d)) return { cc: "966", nat: d.slice(3) };
    if (/^0?5\d{8}$/.test(d)) return { cc: "966", nat: d.replace(/^0/, "") };
    return null;
  }
  /* ctx = { split, placeholder, pattern, maxLength } — pure, so it is unit-tested without a page */
  function formatPhone(phone, ctx = {}) {
    const p = parsePhone(phone); if (!p) return String(phone || "");
    if (ctx.split) return p.nat;
    const ph = String(ctx.placeholder || "").replace(/\s/g, ""), pat = String(ctx.pattern || ""), max = +ctx.maxLength > 0 ? +ctx.maxLength : 0;
    if (/^(\+|00)\d/.test(ph) || /\\\+|\[\+\]/.test(pat)) return "+" + p.cc + p.nat;
    if (/^9665/.test(ph) || (max && max === p.cc.length + p.nat.length)) return p.cc + p.nat;
    if (/^0\d|^0x|^05/i.test(ph) || /\^\(?0|\^05/.test(pat) || (max && max <= p.nat.length + 1 && max > p.nat.length)) return "0" + p.nat;
    if ((/^5\d|^5x/i.test(ph) && p.cc === "966") || (max && max === p.nat.length)) return p.nat;
    return "+" + p.cc + p.nat;
  }
  /* is `x` a country-code control (not the number box itself)? */
  const isCodeCtl = (x, el) => {
    if (!x || x === el || x.type === "hidden" || x.disabled) return false;
    const t = HA.norm(labelOf(x) + " " + (x.id || "") + " " + (x.name || "") + " " + (x.getAttribute?.("aria-label") || ""));
    if (CODE_RE.test(t) && !NOT_CODE.test(t) && !WITH_CODE.test(t)) return true;
    if (/phonenumber-country|countrycode|country_code|dialcode|dial_code|phonecode|phone_code/i.test((x.id || "") + " " + (x.name || ""))) return true;
    if (x.tagName === "SELECT") return [...x.options].slice(0, 40).filter((o) => /\(?\+\d{1,4}\)?/.test(o.textContent)).length >= 5;     // a list of «+966 / +971 …»
    return false;
  };
  /* the number box's surroundings: a code control in the same small group (walk up a few parents, never past the form / dialog), or an intl-tel-input with a separate dial code */
  function phoneCtx(el) {
    const ctx = { split: false, placeholder: el.getAttribute?.("placeholder") || "", pattern: el.getAttribute?.("pattern") || "", maxLength: el.maxLength > 0 && el.maxLength < 30 ? el.maxLength : 0 };
    const lbl = HA.norm(labelOf(el) + " " + ctx.placeholder);
    if (WITH_CODE.test(lbl) && !NOT_CODE.test(lbl)) return ctx;
    if (NOT_CODE.test(lbl) && /code|رمز|مفتاح|كود/.test(lbl)) { ctx.split = true; return ctx; }      // «Phone number (without country code)»
    const iti = el.closest?.(".iti, .intl-tel-input, .react-tel-input, .PhoneInput, .vti__input, [class*=phone-input]");
    if (iti?.querySelector(".iti__selected-dial-code, .selected-dial-code, .PhoneInputCountrySelect, select")) { ctx.split = true; return ctx; }
    let node = el.parentElement;
    for (let up = 0; node && up < 6; up++, node = node.parentElement) {
      const found = [...node.querySelectorAll("select, input:not([type=hidden]), [role=combobox], button[aria-haspopup]")].some((x) => isCodeCtl(x, el));
      if (found) { ctx.split = true; break; }
      if (node.matches?.("form, [role=dialog], fieldset")) break;
    }
    return ctx;
  }
  const phoneFor = (phone, el) => (el ? formatPhone(phone, phoneCtx(el)) : String(phone || ""));
  const isPhoneBox = (el, lbl) => el && el.tagName !== "SELECT" && (el.type === "tel" || /phone|mobile|cell|whatsapp|جوال|هاتف|موبايل|واتس|رقم التواصل/.test(lbl)) && !(CODE_RE.test(lbl) && !NOT_CODE.test(lbl) && !WITH_CODE.test(lbl)) && !/extension|\bext\b|تحويله|فرعي/.test(lbl);
  function phoneCountry(phone) {
    const d = digits(phone);
    if (/^(\+|00)966|^0?5\d{8}$/.test(d)) return "Saudi Arabia (+966)|+966|Saudi Arabia|السعودية";
    if (/^(\+|00)971/.test(d)) return "United Arab Emirates (+971)|+971|United Arab Emirates";
    if (/^(\+|00)965/.test(d)) return "Kuwait (+965)|+965|Kuwait";
    if (/^(\+|00)974/.test(d)) return "Qatar (+974)|+974|Qatar";
    if (/^(\+|00)973/.test(d)) return "Bahrain (+973)|+973|Bahrain";
    if (/^(\+|00)968/.test(d)) return "Oman (+968)|+968|Oman";
    if (/^(\+|00)20/.test(d)) return "Egypt (+20)|+20|Egypt";
    return null;
  }
  /* the tool/skill a question is about (the words after with / in / using / of …) */
  const STOP = new Set(["the", "a", "an", "and", "or", "of", "in", "with", "using", "any", "work", "working", "professional", "experience", "years", "year", "role", "job", "this", "that", "your", "you", "have", "do", "to", "for", "on", "at", "as", "is", "are", "مع", "في", "على"]);
  const GENERIC = new Set(["total", "overall", "field", "industry", "role", "position", "similar", "relevant", "related", "current", "general", "this", "these", "such", "area", "sector", "company", "companies", "organization", "العمليه", "المجال", "هذا"]);
  const toolOf = (lbl) => { const m = String(lbl).match(/\b(?:with|using|in|of|on|مع|في)\b\s+([^?.,:;()\n]{2,50})/i); return m ? m[1].trim() : ""; };
  const toolFound = (lbl, A) => {
    const t = toolOf(lbl), cv = A.cvText || ""; if (!t || cv.length < 80) return false;
    const words = t.toLowerCase().split(/[\s/,&]+/).filter((w) => w.length >= 2 && !STOP.has(w)); if (!words.length) return false;
    const has = (w) => new RegExp("(^|[^a-z0-9+#.])" + w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "($|[^a-z0-9+#])", "i").test(cv);
    return words.some(has);
  };

  /* the visible text of one radio option: its <label>, aria text, the text beside it — never the raw value «on» */
  const optText = (r, question = "") => {
    const qn = HA.norm(question || "");
    const isQ = (x) => { const n = HA.norm(x); return !!qn && !!n && (n === qn || n.includes(qn) || (n.length > 10 && qn.includes(n))); };      // the group's own title is never an option
    const bad = (x) => !x || /^(on|off|true|false|\d{1,2}|radio)$/i.test(x) || x.length > 80 || isQ(x);
    const root = r.getRootNode?.() || document;
    const wrapper = () => { let a = r; for (let k = 0; k < 5 && a.parentElement; k++) { const up = a.parentElement; if (up.querySelectorAll("input[type=radio]").length > 1) break; a = up; } return a !== r ? a.innerText : ""; };      // the box that holds ONLY this radio and its caption
    const tries = [
      () => [...(r.labels || [])].map((l) => l.innerText).join(" "),
      () => r.closest("label")?.innerText,
      () => (r.id && root.querySelector?.(`label[for="${CSS.escape(r.id)}"]`))?.innerText,
      () => r.getAttribute("data-test-text-selectable-option__input") || r.closest("[data-test-text-selectable-option]")?.innerText,
      () => (r.getAttribute("aria-labelledby") || "").split(/\s+/).map((id) => (root.getElementById?.(id) || document.getElementById(id))?.innerText).filter((x) => !bad(clean(x))).join(" "),
      () => r.getAttribute("aria-label"),
      () => r.nextElementSibling?.innerText || r.nextSibling?.textContent,
      wrapper,
      () => r.parentElement?.innerText,
      () => r.value,
    ];
    for (const f of tries) { let t = ""; try { t = clean(f() || ""); } catch { /* */ } if (!bad(t)) return t; }
    return "";
  };

  /* ---- answers worked out from the profile + CV + job (never invented: no match → null → we ask once) ---- */
  const yn = (b) => (b ? "Yes|نعم" : "No|لا");
  const EDU_ORDER = ["secondary", "diploma", "bachelor", "master", "phd"];
  const FIELD_FAM = [
    { k: /\b(it|information technology|information systems?|computer|computing|software|cyber ?security|networks?|informatics|data|artificial intelligence|ai)\b|تقنيه المعلومات|حاسب|حاسوب|معلومات|برمجه|امن سيبراني|شبكات/, name: "it" },
    { k: /engineer|هندس/, name: "eng" },
    { k: /business|management|administration|اداره|اعمال/, name: "biz" },
    { k: /account|finance|محاسب|ماليه/, name: "fin" },
  ];
  const famOf = (t) => FIELD_FAM.filter((f) => f.k.test(t)).map((f) => f.name);
  const cvEdu = (A) => { const cv = A.cvText || ""; const out = []; for (const ln of cv.split(/\n+/)) if (/bachelor|b\.?sc|master|m\.?sc|diploma|phd|degree|بكالوريوس|ماجستير|دبلوم|graduat|university|جامعه|تخرج/.test(HA.norm(ln))) out.push(ln); return out.join(" \n "); };
  const gradYear = (A) => {
    const ys = []; for (const ln of cvEdu(A).split("\n")) for (const m of ln.matchAll(/\b(20[0-3]\d)\b/g)) ys.push(+m[1]);
    return ys.length ? Math.max(...ys) : 0;
  };
  const postedSalary = (txt) => {
    const t = String(txt || ""); const num = (x) => +String(x).replace(/[, ]/g, "");
    const re = /(?:sar|sr|ريال|ر\.س)\s*([\d][\d,]{3,6})(?:\s*(?:-|–|to|الى|إلى)\s*(?:sar|sr|ريال)?\s*([\d][\d,]{3,6}))?|([\d][\d,]{3,6})(?:\s*(?:-|–|to)\s*([\d][\d,]{3,6}))?\s*(?:sar|sr|ريال|ر\.س)/i;
    const m = t.match(re); if (!m) return 0;
    const a = num(m[1] || m[3]), b = num(m[2] || m[4] || 0); let v = b ? (a + b) / 2 : a;
    if (v > 60000) v = v / 12;                       // an annual figure
    return v >= 2500 && v <= 60000 ? Math.round(v / 500) * 500 : 0;
  };
  const typicalSalary = (title, yrs) => {          // rough Saudi market figures by level (SAR / month) — used only when the person left the field empty and the ad shows no salary
    const t = HA.norm(title || ""); const y = +yrs || 0;
    if (/intern|trainee|تدريب|متدرب|co-?op/.test(t)) return 4000;
    if (/director|head of|مدير عام|vp\b|رئيس/.test(t)) return 25000;
    if (/manager|lead|مدير|قائد فريق|principal/.test(t)) return 18000;
    if (/senior|sr\.?\b|خبير|استشاري/.test(t)) return 14000;
    if (/fresh|graduate|junior|jr\.?\b|entry|associate|حديث التخرج|خريج|مبتدئ/.test(t)) return 7000;
    return y >= 8 ? 16000 : y >= 5 ? 13000 : y >= 3 ? 10000 : y >= 1 ? 8000 : 7000;
  };
  const salaryAnswer = (lbl, A) => {
    if (/\b(aed|usd|\$|kwd|qar|omr|bhd|eur|gbp|dirham|dollar)\b|درهم|دولار/.test(lbl)) return null;
    let v = String(A.salary || "").match(/\d[\d,]*/)?.[0]; v = v ? +v.replace(/,/g, "") : 0;
    let why = "";
    if (!v) { const posted = postedSalary(A.jobText); if (posted) { v = posted; why = "راتب الإعلان"; } else { v = typicalSalary(A.jobTitle, A.yearsExp); why = "المتعارف عليه للمستوى"; } }
    if (/annual|yearly|per year|سنوي/.test(lbl) && !/month|شهري/.test(lbl)) v *= 12;
    if (why && A.note) A.note(`الراتب المتوقع: ${v} (${why}) — عدّله من «إجاباتي الجاهزة» لو تبي رقم ثاني`);
    return String(v);
  };
  /* «Are you registered with the Saudi Council of Engineers (SCE)?» → Yes only when the CV names it */
  const memberFound = (lbl, A) => {
    const cv = A.cvText || ""; if (cv.length < 80) return null;
    const ac = (lbl.match(/\(([a-z]{2,8})\)/) || [])[1];
    if (ac && new RegExp("(^|[^a-z])" + ac + "($|[^a-z])", "i").test(cv)) return true;
    const after = (lbl.match(/\b(?:with|by|from|of|in)\s+(?:the\s+)?([^?.,:;()\n]{4,70})/) || [])[1] || "";
    const ws = after.split(/\s+/).filter((w) => w.length >= 4 && !STOP.has(w)); if (ws.length < 2) return false;
    return ws.filter((w) => cv.includes(w)).length >= Math.min(2, ws.length);
  };
  /* profile-derived yes/no and value questions → string | null (null = we cannot know: ask the person once) */
  function derived(lbl, A, p) {
    if (/salary|الراتب|راتب/.test(lbl) && /(interest|accept|acceptable|comfortable|okay|agree|suit|works? for you|match|happy|مهتم|مناسب|موافق|تقبل|يناسبك)/.test(lbl) && !/(expect|desired|توقع|المطلوب)/.test(lbl.replace(/are you interested/, ""))) return "Yes|نعم";
    if (/(expected|expectation|desired|required|current)\s*(monthly |annual |basic )?(salary|pay|compensation|remuneration)|salary (expectation|requirement)|الراتب المتوقع|الراتب المطلوب|توقعات.{0,10}(الراتب|مالي)/.test(lbl) && !/(interest|agree)/.test(lbl)) return salaryAnswer(lbl, A);
    /* nationality yes/no: «Are you a Saudi national / citizen?» */
    { const m = lbl.match(/(?:are you|هل (?:انت|انتي))\s+(?:a |an )?([a-zء-ي ]{3,25}?)\s+(?:national|citizen)\b|(?:هل انت|هل أنت) (سعودي|مواطن[^؟?]*)/);
      if (m) { const want = (m[1] || m[2] || ""), mine = String(A.nationality || "").toLowerCase().split("|").map((x) => HA.norm(x.trim())).filter(Boolean); if (mine.length) return yn(mine.some((x) => HA.norm(want).includes(x) || x.includes(HA.norm(want).split(" ")[0]))); } }
    /* graduation year: «Are you a 2026 graduate?» */
    { const m = lbl.match(/\b(20[0-3]\d)\b.{0,12}(?:graduate|grad)\b|graduat\w*.{0,25}\b(?:in|of|class of)\s+(20[0-3]\d)\b|(?:خريج|تخرج).{0,15}(20[0-3]\d)/);
      if (m) { const want = +(m[1] || m[2] || m[3]), gy = gradYear(A); if (gy) return yn(gy === want); } }
    /* degree questions: level + field («Do you hold a Bachelor's degree in Engineering?», «…in IT or a related field») */
    { const dm = lbl.match(/(bachelor|master|doctor|phd|diploma|بكالوريوس|ماجستير|دكتوراه|دبلوم)(?:'?s)?(?: degree)?.{0,30}?(?:\b(?:in|of|from)\b|في)\s+([a-zء-ي &/,\-]{2,60}?)(?:\s+or\s+(?:a\s+)?(?:related|similar|equivalent|relevant)|\?|؟|$|\s+from\b)/)
        || lbl.match(/(?:graduat\w+|holder|degree).{0,30}?(bachelor|master|diploma|بكالوريوس|ماجستير|دبلوم).{0,30}?(?:\b(?:in|of)\b|في)\s+([a-zء-ي &/,\-]{2,60}?)(?:\s+or\s|\?|؟|$)/);
      if (dm && p.eduLevel) {
        const lv = /bachelor|بكالوريوس/.test(dm[1]) ? "bachelor" : /master|ماجستير/.test(dm[1]) ? "master" : /phd|doctor|دكتوراه/.test(dm[1]) ? "phd" : "diploma";
        if (EDU_ORDER.indexOf(p.eduLevel) < EDU_ORDER.indexOf(lv)) return yn(false);
        const major = HA.norm(String(p.eduMajor || "")) || HA.norm(cvEdu(A)); if (!major) return null;
        const fq = HA.norm(dm[2]), fam = famOf(fq), mfam = famOf(major);
        const wordHit = fq.split(/[\s,/&]+/).filter((w) => w.length >= 4 && !/^(related|field|degree|similar)$/.test(w)).some((w) => major.includes(w));
        if (fam.length) return yn(fam.some((f) => mfam.includes(f)) || wordHit);
        return wordHit ? yn(true) : null;
      } }
    /* memberships / registrations: yes only if the CV names it */
    if (/\b(registered|registration|member|membership|licensed|license|accredited|accreditation|certified|enrolled)\b.{0,40}\b(with|in|by|of)\b|\bhold\b.{0,30}\b(licen[cs]e|membership|accreditation)\b|\bsce\b|هل (انت )?(مسجل|عضو)/.test(lbl) && /(council|commission|authority|association|society|institute|order|syndicate|scfhs|sce|pmp|cpa|هيئه|مجلس|جمعيه|نقابه|رخصه)/.test(lbl)) { const f = memberFound(lbl, A); if (f !== null) return yn(f); }
    /* current employment: «Are you currently employed?» — from the CV's latest line («Present» / «حتى الآن») */
    if (/(are you|do you)\s+(currently\s+)?(employed|working)\b|currently (employed|working)|هل انت (حاليا )?(موظف|تعمل)/.test(lbl)) {
      /* «… employed in <a named company>?»: about THAT company, not about having a job («Yes» was put for Radisson) */
      const at = /(?:employed|working|work|تعمل|موظف)\s+(?:in|at|by|for|with|لدي|في|مع)\s+(.{2,60}?)\s*[?؟*]*\s*$/.exec(lbl)?.[1] || "";
      if (/\b(group|company|hotels?|ltd|llc|inc|corp|corporation|our|us)\b|شركه|مجموعه|لدينا/.test(at)) {
        const cur = HA.norm(p.curEmployer || ""), name = at.replace(/\b(the|group|company|hotels?|ltd|llc|inc|corp|corporation|our|us|this)\b|شركه|مجموعه|لدينا/g, " ").replace(/\s+/g, " ").trim();
        return cur && name ? yn(cur.includes(name) || name.includes(cur)) : null;
      }
      const cv = HA.norm(A.cvText || ""); if (cv.length < 80) return null;
      return yn(/(20\d\d|\b\d{1,2}\/20\d\d)\s*(?:-|–|—|to|الى)\s*(present|current|now|till date|to date|حتي الان|حاليا|الان)/.test(cv));
    }
    return null;
  }

  /* university, GPA, graduation date, current role, languages: what the person saved (CV page → «مؤهلي ومستنداتي»), else what the CV says. Nothing invented —
     no source → null (the field waits for him, as before). */
  const LANG_Q = [["english", /english|انجليزي/], ["arabic", /arabic|عربي/], ["french", /french|فرنسي/], ["urdu", /urdu|اورد/], ["hindi", /hindi|هندي/], ["spanish", /spanish|اسباني/], ["german", /german|الماني/], ["chinese", /chinese|mandarin|صيني/], ["turkish", /turkish|تركي/]];
  const LANG_LVL = [["native", /native|mother|bilingual|اللغه الام|الام\b/], ["fluent", /fluent|proficient|excellent|full professional|ممتاز|طلاقه/], ["advanced", /advanced|very good|متقدم|جيد جدا/], ["intermediate", /intermediate|good|conversational|متوسط|جيد/], ["basic", /basic|beginner|elementary|مبتدي|اساسي/]];
  const LVL_ANS = { native: "Native|Native or bilingual|Mother tongue|Bilingual|Excellent|اللغة الأم|ممتاز", fluent: "Fluent|Full professional|Advanced|Excellent|Proficient|طلاقة|ممتاز|متقدم", advanced: "Advanced|Professional working|Very good|Fluent|متقدم|جيد جداً|جيد جدا", intermediate: "Intermediate|Limited working|Good|Conversational|متوسط|جيد", basic: "Basic|Elementary|Beginner|مبتدئ|أساسي" };
  const myLangs = (A, p) => {            // [{ k: "english", lvl: "fluent" | "" }] — or null when nothing tells us
    let src = HA.norm(p.languages || "");
    if (!src) { const cv = HA.norm(A.cvText || ""), i = cv.search(/\blanguages?\b|اللغات|المهارات اللغويه/); if (i < 0) return null; src = cv.slice(i, i + 260); }
    const out = [];
    for (const [k, re] of LANG_Q) { const m = src.match(new RegExp(`[^|,،;\\n•]*(?:${re.source})[^|,،;\\n•]*`)); if (m) out.push({ k, lvl: (LANG_LVL.find(([, r]) => r.test(m[0])) || [""])[0] }); }
    return out.length ? out : null;
  };
  const cvLine = (A, re) => (String(A.cvText || "").split(/\n+/).find((l) => re.test(HA.norm(l))) || "").trim();
  function moreFacts(lbl, el, A, p) {
    const yesNo = /^(do|are|can|have|is) you\b|^هل\b|\?$|؟$/.test(lbl) && /^(do|are|can|have|is) you|^هل/.test(lbl);
    /* languages */
    const lq = LANG_Q.find(([, re]) => re.test(lbl));
    if (lq && /language|speak|fluen|proficien|level|اللغه|تجيد|تتحدث|تتكلم|مستوي|اتقان/.test(lbl)) {
      const L = myLangs(A, p); if (!L) return null;
      const mine = L.find((x) => x.k === lq[0]);
      if (yesNo) { if (!mine) return yn(false); if (/fluen|proficien|طلاقه|ممتاز|اتقان|تجيد/.test(lbl)) return mine.lvl ? yn(["native", "fluent", "advanced"].includes(mine.lvl)) : null; return yn(true); }
      if (/level|proficien|fluen|مستوي|اتقان|درجه/.test(lbl)) return mine?.lvl ? LVL_ANS[mine.lvl] : null;
      return null;
    }
    if (/^(languages?( you speak| spoken)?|what languages|اللغات|اللغات التي تتحدثها|اللغات التي تجيدها)\b/.test(lbl)) return p.languages || null;
    /* university */
    if (/\b(university|college|institution|school name|name of (the )?(university|institution|school|college))\b|الجامعه|الجهه التعليميه|الكليه|المعهد/.test(lbl)
      && !/degree|major|level|year|date|gpa|country|city|location|grade|درجه|تخصص|سنه|تاريخ|معدل|دوله|مدينه|مستوي/.test(lbl) && !yesNo) {
      return p.eduUni || cvLine(A, /\buniversity\b|\bcollege\b|جامعه|كليه/).replace(/^.*?((?:[A-Z][\w&'.-]*\s){0,5}(?:University|College)(?:\s+of\s+[\w &]+)?|(?:جامعة|كلية)\s[^\d,،|]+).*$/, "$1").slice(0, 80) || null;
    }
    /* GPA */
    if (/\b(c?gpa|grade point|cumulative (grade|average)|academic (grade|average))\b|المعدل( التراكمي)?|المعدل الدراسي/.test(lbl) && !/scale|out of|من كم/.test(lbl)) {
      const gpa = p.eduGpa || (String(A.cvText || "").match(/(?:gpa|cgpa|المعدل(?: التراكمي)?)\s*(?:[:：]|of|is)?\s*(\d(?:[.,]\d{1,2})?\s*(?:\/|out of|من)\s*\d(?:[.,]\d{1,2})?)/i) || [])[1] || "";
      if (!gpa) return null;
      return el.type === "number" || /^\d/.test(String(el.placeholder || "")) ? gpa.split(/\/|out of|من/)[0].trim().replace(",", ".") : gpa.replace(/\s+/g, "");
    }
    /* graduation date / year (a plain value — the yes/no «2026 graduate?» is handled in derived) */
    if (/(graduation|graduated|completion|expected graduation) (date|year)|year of (graduation|completion)|graduation\b|سنه التخرج|تاريخ التخرج|عام التخرج/.test(lbl) && !yesNo) {
      const y = String(p.eduGradDate || "") || (gradYear(A) ? String(gradYear(A)) : "");
      if (!y) return null;
      if (el.type === "date") return /^\d{4}-\d{2}-\d{2}$/.test(y) ? y : null;
      return y;
    }
    /* current / latest role and employer */
    if (/(current|present|latest|most recent|last) (job |position |role )?title|(current|present) (position|role|job)\b|المسمي الوظيفي (الحالي|الاخير)|الوظيفه (الحاليه|الاخيره)/.test(lbl) && !yesNo) return p.curTitle || null;
    if (/(current|present|latest|most recent|last) (employer|company|organization|organisation)|employer name|name of (your )?(current )?employer|جهه العمل( الحاليه| الاخيره)?|(الشركه|المنشاه) (الحاليه|الاخيره)|اسم (الشركه|جهه العمل) (الحاليه|الاخيره)/.test(lbl) && !yesNo) return p.curEmployer || null;
    return null;
  }
  /* what do we answer for this question? → string | null */
  let SRC = "cv"; const srcNow = () => ({ saved: "إجابتك المحفوظة", ai: "الذكاء الاصطناعي من سيرتك", cv: "من سيرتك/ملفك" }[SRC] || "من سيرتك/ملفك");
  /* birth date / place, gender, marital status: ONLY from what the person saved himself (Settings → إجاباتي). No value saved → the field stays empty and the job waits for it (a notice shows in «طلباتي»). */
  const MON_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const MON_AR = ["يناير|كانون الثاني", "فبراير|شباط", "مارس|آذار", "أبريل|نيسان", "مايو|أيار", "يونيو|حزيران", "يوليو|تموز", "أغسطس|آب", "سبتمبر|أيلول", "أكتوبر|تشرين الأول", "نوفمبر|تشرين الثاني", "ديسمبر|كانون الأول"];
  function birthFor(lbl, el, iso) {
    const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})$/); if (!m) return null;
    const [, y, mo, d] = m, mi = +mo - 1;
    if (el.type === "date") return iso;
    if (el.tagName === "SELECT" || el.type === "number" || /^(year|month|day|yyyy|mm|dd)$/i.test(el.placeholder || "") || /\b(year|month|day)\b|سنه|شهر|يوم/.test(lbl)) {
      if (/year|yyyy|سنه|عام/.test(lbl)) return y;
      if (/month|\bmm\b|شهر/.test(lbl)) return `${+mo}|${mo}|${MON_EN[mi]}|${MON_EN[mi].slice(0, 3)}|${MON_AR[mi]}`;
      if (/\bday\b|\bdd\b|يوم/.test(lbl)) return `${+d}|${d}`;
    }
    const ph = String(el.placeholder || "").toLowerCase();
    if (/^y/.test(ph)) return iso;
    if (/^m/.test(ph)) return `${mo}/${d}/${y}`;
    return `${d}/${mo}/${y}`;
  }
  /* a search box whose choice is already shown as a chip beside it (Workday «Saudi Arabia (+966)»): the box itself stays empty, the field is answered */
  function chosen(el) {
    if (el.value || el.tagName !== "INPUT") return "";
    for (let n = el.parentElement, i = 0; n && i < 6 && !/^(FORM|BODY|MAIN)$/.test(n.tagName); n = n.parentElement, i++) {
      if ([...n.querySelectorAll("input:not([type=hidden]),select,textarea")].some((x) => x !== el && vis(x))) break;
      const c = [...n.querySelectorAll('[data-automation-id="selectedItem"],[aria-label*="delete to clear" i],[class*="multi-value__label" i],[class*="multiValue" i]')].find((x) => vis(x) && x.innerText.trim());
      if (c) return clean(c.innerText).slice(0, 80);
    }
    return "";
  }
  function answerFor(b, el, A) {
    const lbl = b; SRC = "cv";
    let seen = lbl; try { seen = HA.norm(labelOf(el)) || lbl; } catch { /* a field without a page (tests) */ }
    for (const c of A.custom || []) if (c.k && c.a && !c.ai && lbl.includes(HA.norm(c.k)) && HA.keyFits(c.k, seen)) { SRC = "saved"; return String(c.a); }
    { const m = HA.matchAnswer(lbl, A.custom, seen); if (m) { SRC = m.ai ? "ai" : "saved"; return String(m.a); } }
    const p = A.profile || {};
    if (/place of birth|birth ?place|city of birth|country of birth|مكان (ال)?(ميلاد|ولاده)|بلد (ال)?ميلاد|محل (ال)?ميلاد/.test(lbl)) return A.birthPlace;
    if (/date of birth|birth ?date|\bdob\b|birthday|\bborn\b|تاريخ (ال)?(ميلاد|ولاده)|\bميلاد|(^|\s)birth\b/.test(lbl)) return birthFor(lbl, el, A.birthDate);
    if (/\bgender\b|\bsex\b|(^|\s)الجنس(\s|$)/.test(lbl) && !/nationalit|الجنسيه/.test(lbl)) return A.gender;
    if (/marital|الحاله الاجتماعيه/.test(lbl)) return A.maritalStatus;
    { const d = derived(lbl, A, p); if (d != null && d !== "") return d; }
    if (el.type === "email" || /e-?mail|البريد/.test(lbl)) return p.email;
    if (el.tagName === "SELECT" && (CODE_RE.test(lbl) || isCodeCtl(el, null)) && !NOT_CODE.test(lbl)) return phoneCountry(p.phone);   // «Phone country code»: Saudi Arabia (+966) …
    if (/extension|\bext\b|تحويله|الرقم الفرعي|رقم فرعي/.test(lbl)) return null;      // «Phone Extension»: an office line's extra digits — a mobile has none, left empty
    /* «Phone number (without country code)» is the NUMBER box, not the code box (training ground 2026-12-19: it got «+966») */
    if (el.tagName !== "SELECT" && CODE_RE.test(lbl) && !NOT_CODE.test(lbl) && !WITH_CODE.test(lbl)) { const pp = parsePhone(p.phone); return pp ? "+" + pp.cc : null; }   // a typed country-code box gets the code, never the number
    if (el.type === "tel" || /phone|mobile|cell|whatsapp|جوال|هاتف|موبايل|واتس|رقم التواصل/.test(lbl)) return phoneFor(p.phone, el);
    /* father / middle / mother: never the person's own first or family name («legalName--…» in Workday's ids once read as «lname») */
    const latin = /latin|\bin english\b|بالانجليزي/.test(lbl), arField = !latin && (/[\u0600-\u06ff]/.test(lbl) || /\barabic\b/.test(lbl)) || !latin && (!/[a-z]/.test(lbl) && /^ar/i.test(document.documentElement.lang || ""));
    const nm = (k) => (arField ? p[k] || p[k + "En"] : p[k + "En"] || p[k]) || "";      // Arabic field → Arabic name, English field → English name
    /* father and grandfather: only as the person saved them in «ملفي»; a mother's name, a father's job or nationality stay empty */
    if (/father|mother|\bmiddle.?name|second.?name|third.?name|اسم الاب|اسم الام|اسم (ال)?والد|اسم الجد|الاسم الاوسط|الاسم الثاني|الاسم الثالث/.test(lbl)) {
      if (/mother|اسم الام|والده|والدت|occupation|job|nationalit|phone|مهنه|جنسيه|جوال/.test(lbl)) return null;
      if (/grand.?father|third.?name|اسم الجد|الاسم الثالث/.test(lbl)) return nm("grandName") || null;
      return /name|اسم/.test(lbl) ? nm("fatherName") || null : null;
    }
    if (/first.?name|given.?name|(?<![a-z])fname(?![a-z])|forename|الاسم الاول/.test(lbl)) return nm("firstName");
    if (/last.?name|family.?name|surname|(?<![a-z])lname(?![a-z])|اسم العايله|الاسم الاخير|اللقب/.test(lbl)) return nm("lastName");
    if (/full.?name|your name|^name\b|الاسم الكامل|اسمك|^الاسم$/.test(lbl)) return `${nm("firstName")} ${nm("lastName")}`.trim();
    if (/linkedin|لينكد/.test(lbl)) return A.linkedin || p.linkedin || "";
    /* the national address (optional, «ملفي»): each box gets its own part */
    if (/postal|zip|post ?code|الرمز البريدي/.test(lbl)) return p.addrPostal || null;
    if (/additional (number|no)|الرقم الاضافي/.test(lbl)) return p.addrExtra || null;
    if (/building (number|no)|رقم المبن/.test(lbl)) return p.addrBuilding || null;
    if (/district|neighbou?rhood|(^|\s)الحي(\s|$)/.test(lbl)) return p.addrDistrict || null;
    if (/\bstreet\b|الشارع/.test(lbl) && !/address/.test(lbl)) return p.addrStreet || null;
    if (/address line ?2|العنوان 2/.test(lbl)) return p.addrStreet && p.addrDistrict ? p.addrDistrict : null;
    if (/address line ?1|street address|home address|^\s*address\s*\*?\s*$|^\s*العنوان\s*\*?\s*$|عنوان السكن/.test(lbl)) return p.addrStreet ? [[p.addrBuilding, p.addrStreet].filter(Boolean).join(" "), p.addrDistrict].filter(Boolean).join(", ") : null;
    if (/\bcity\b|current location|location \(city\)|المدينه|مدينه الاقامه/.test(lbl)) { const c = HA.CITIES?.find((x) => x[1] === p.city); return c ? c[1] : p.city || ""; }
    if (/nationality|الجنسيه/.test(lbl)) return A.nationality;
    if (/notice period|available to start|start date|when can you start|earliest start|فتره الاشعار|متى يمكنك|المباشره/.test(lbl)) return A.notice;
    if (/expected (?:monthly |annual )?salary|desired salary|salary expectation|الراتب المتوقع|الراتب المطلوب/.test(lbl)) return salaryAnswer(lbl, A);
    if (/relocat|willing to move|الانتقال|الانتقال للعمل/.test(lbl)) return A.relocate;
    if (/sponsor|كفاله|نقل خدمات/.test(lbl)) return A.sponsorship;
    if (/(authori[sz]ed|eligible|legally|right).{0,30}work|work.{0,20}(authori|permit)|حق العمل|مصرح لك بالعمل/.test(lbl)) return A.authorized;
    if (/education(al)? (level|qualification|attainment)|level of education|highest (level of )?(education|degree|qualification)|degree level|المستوي (التعليمي|العلمي|الدراسي)|الموهل( العلمي| التعليمي)?|الدرجه العلميه/.test(lbl)) {
      const E = (HA.EDU || []).find((x) => x.id === p.eduLevel); if (E) return E.alts.join("|");
    }
    if (p.eduMajor && /(field|area) of study|\bmajor\b|specializ|specialty|speciality|التخصص|المجال الدراسي/.test(lbl) && !/\b(job|position|role)\b|وظيف|مهني/.test(lbl)) return p.eduMajor;
    { const m = moreFacts(lbl, el, A, p); if (m != null && m !== "") return m; }
    if (/years?.{0,12}(of )?(work |professional |total |overall |relevant )?experience|سنوات الخبره|عدد سنوات/.test(lbl)) {
      const tw = toolOf(lbl).toLowerCase().split(/[\s/,&]+/).filter((w) => w.length >= 2 && !STOP.has(w) && !GENERIC.has(w));
      const toolSpecific = tw.length > 0 && !/(total|overall|اجمالي)/.test(lbl);
      if (!toolSpecific) return A.yearsExp;
      return A.expMode === "ask" ? null : (toolFound(lbl, A) ? A.yearsExp : "0");        // a tool-specific «years with X»: our real experience if the CV mentions X, otherwise an honest 0 — never an invented number
    }
    /* «Do you have experience with X?» / «Are you proficient in X?» → Yes only if the CV mentions X, otherwise No (honest, and the form can still be sent) */
    if (A.expMode !== "ask" && /\b(do you have|have you|are you|can you|do you hold|are you familiar|هل لديك|هل تملك|هل انت|هل أنت)\b.{0,60}(experience|proficien|familiar|knowledge|skilled|certif|worked with|خبره|خبرة|معرفه|اتقان|شهاده)/.test(lbl) && el.type !== "number" && el.type !== "text") {
      const t = toolOf(lbl); if (t) return toolFound(lbl, A) ? "Yes|نعم" : "No|لا";
    }
    return null;
  }
  const alts = (ans) => String(ans ?? "").split("|").map((x) => x.trim()).filter(Boolean);
  const textAns = (ans, label) => { const a = alts(ans); return a.length > 1 && HA.isArabic(label) ? a[a.length - 1] : a[0] || ""; };
  const pickOption = (opts, ans) => { for (const one of alts(ans)) { const h = pickOne(opts, one); if (h) return h; } return null; };
  const pickOne = (opts, ans) => {
    const a = HA.norm(String(ans)).trim();
    if (!a || PLACEHOLDER.test(sm(a))) return null;
    const exact = opts.filter(o => HA.norm(o.text).trim() === a);
    if (exact.length) return exact.length === 1 ? exact[0] : null;
    return sameMeaning(opts, a);
  };
  /* «ذكر» saved once, «Male» on the page; «Bachelor» → «Bachelor's Degree (BSc)»: same meaning across Arabic / English and wording (from v0.4 option-match.js).
     Whole words only, never a placeholder, never an option that says the opposite («I do not wish…» for «Yes»); nothing close → null (the field is left alone). */
  const SAME = [["yes", "نعم", "ايوه", "اجل", "y"], ["no", "لا", "n"], ["male", "ذكر", "man", "رجل"], ["female", "انثي", "woman", "امراه"],
    ["saudi arabia", "المملكه العربيه السعوديه", "السعوديه", "ksa", "kingdom of saudi arabia"], ["saudi", "سعودي", "saudi arabian", "سعوديه"],
    ["single", "اعزب", "عزباء", "unmarried"], ["married", "متزوج", "متزوجه"], ["high school", "ثانوي", "ثانويه", "secondary"], ["diploma", "دبلوم"],
    ["bachelor", "bachelors", "bachelor degree", "bachelors degree", "بكالوريوس", "bsc", "undergraduate"], ["master", "masters", "master degree", "masters degree", "ماجستير", "msc"],
    ["phd", "doctorate", "دكتوراه"], ["full time", "دوام كامل"], ["part time", "دوام جزئي"], ["remote", "عن بعد", "work from home"], ["on site", "onsite", "حضوري"], ["hybrid", "هجين"],
    ["immediately", "immediate", "available immediately", "فورا", "فوري"], ["riyadh", "الرياض"], ["jeddah", "jiddah", "جده"], ["dammam", "الدمام"], ["khobar", "al khobar", "الخبر"],
    ["dhahran", "الظهران"], ["makkah", "mecca", "مكه", "مكه المكرمه"], ["madinah", "medina", "المدينه المنوره"], ["arabic", "العربيه", "عربي"], ["english", "الانجليزيه", "انجليزي"],
    ["native", "اللغه الام", "mother tongue"], ["fluent", "بطلاقه", "متقدم", "advanced", "proficient"], ["intermediate", "متوسط"], ["beginner", "مبتدئ", "basic"],
    ["prefer not to say", "prefer not to answer", "i do not wish to answer", "decline to answer", "decline to self identify", "افضل عدم الاجابه"]];
  const sm = (s) => HA.norm(s).replace(/['’`]/g, "").replace(/[^\p{L}\p{N}+]+/gu, " ").trim();
  const SAME_OF = new Map(); for (const g of SAME) for (const w of g) if (!SAME_OF.has(w)) SAME_OF.set(w, g);
  const PLACEHOLDER = /^(select|choose|please select|اختر|اختار|الرجاء الاختيار|none selected)( one| an option| من القائمه)?$/;
  const NEGATED = /\b(not|dont|do not|never|no|non|without|unavailable)\b| (لا|لست|غير|بدون|ليس) /;
  function sameMeaning(opts, ans) {
    const a = sm(ans); if (!a) return null;
    const words = SAME_OF.get(a) || [a];
    const neg = NEGATED.test(` ${a} `);
    const list = opts.map(o => ({o, n:sm(o.text)})).filter(x => x.n && !PLACEHOLDER.test(x.n));
    const unique = rows => rows.length === 1 ? rows[0].o : null;
    const exact = list.filter(x => words.includes(x.n));
    if (exact.length) return unique(exact);
    const safe = list.filter(x => NEGATED.test(` ${x.n} `) === neg);
    if (words.includes('yes') || words.includes('no')) {
      return unique(safe.filter(x => words.some(w => w.length > 1 && x.n.startsWith(w + ' ')) && !/(?:^| )(?:yes|نعم) .*?(?:no|لا)(?: |$)|(?:^| )(?:no|لا) .*?(?:yes|نعم)(?: |$)/.test(x.n)));
    }
    const has = (hay,w) => ` ${hay} `.includes(` ${w} `);
    return unique(safe.filter(x => words.some(w => w.length >= 3 && has(x.n,w)) || (x.n.length >= 4 && has(a,x.n))));
  }
  /* a type-ahead (city, school, skill): wait for the list and click the suggestion that MEANS the value — never just the first one (v0.4 form-fill.js) */
  async function pickSuggestion(el, value) {
    const rt = el.getRootNode?.() || document, Q = '[role="listbox"] [role="option"], [role="option"], [data-automation-id="promptOption"], .basic-typeahead__selectable';
    let opened = false, keyed = false;
    for (let t = 0; t < 10; t++) {
      await HA.sleep(t ? 250 : 600);
      if (!el.isConnected || el.disabled || el.getAttribute('aria-disabled') === 'true') return false;
      // An ARIA owner can point to a portal elsewhere in the document. Never
      // pick from an unrelated listbox while the owned one is still loading.
      const ids = (el.getAttribute('aria-controls') || el.getAttribute('aria-owns') || '').trim().split(/\s+/).filter(Boolean);
      const roots = ids.length ? ids.map(id => rt.getElementById?.(id) || document.getElementById(id)).filter(Boolean) : [rt,document];
      const nodes = [...new Set(roots.flatMap(r => [...r.querySelectorAll(Q)]))].filter(o => vis(o) && !o.closest('[aria-hidden=true],[aria-disabled=true],[disabled],a[href],button[type=submit]') && !o.querySelector('a[href],button,input'));
      if (!ids.length && new Set(nodes.map(o => o.closest('[role=listbox]') || o.parentElement)).size > 1) continue;
      const opts = nodes.map(o => ({o,text:clean(o.innerText || o.textContent || '')})).filter(x=>x.text);
      /* SAP's list: it opens on a press and filters on a key, not on «input» */
      if (!opts.length && !opened && t >= 2 && el.getAttribute("role") === "combobox" && el.hasAttribute("aria-expanded") && !el.closest("a,button")) { opened = true; el.click(); continue; }
      if (!opts.length) continue;
      const head = opts.filter((x) => HA.norm(x.text.split(/[,،]/)[0]) === HA.norm(value));          // «Jeddah, Makkah» is «Jeddah»
      const hit = pickOption(opts, value) || (head.length === 1 ? head[0] : null);
      if (hit) { hit.o.click(); return true; }
      if (opened && !keyed && el.value) { keyed = true; el.dispatchEvent(new KeyboardEvent("keyup", { key: String(el.value).slice(-1), bubbles: true })); t = Math.min(t, 1); continue; }          // a long list shows 200 rows at a time: this narrows it to what was typed
      if (t >= 4) return false;                      // a list is there but nothing in it is our value: leave it (a wrong city is worse than an empty one)
    }
    return false;
  }
  /* bot traps (Workday «beecatcher», an off-screen «leave this empty» box): a person never sees or reaches them — filling one flags the application (v0.4 form-fill.js) */
  const honeypot = (el) => {
    if (el.matches?.('[data-automation-id="beecatcher"]')) return true;
    const hint = `${el.name} ${el.id} ${typeof el.className === "string" ? el.className : ""} ${el.getAttribute("autocomplete") || ""} ${el.getAttribute("aria-label") || ""} ${el.placeholder || ""}`;
    if (/honey ?pot|\bhpot\b|bot.?(trap|check|catcher)|leave (this )?(field )?(blank|empty)|do ?not ?fill|اتركه فارغ|لا تعبئ/i.test(hint)) return true;
    const r = el.getBoundingClientRect(), away = r.right + scrollX < 0 || r.bottom + scrollY < 0 || r.left + scrollX > document.documentElement.scrollWidth + 50;
    const seeThrough = el.checkVisibility && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
    return (away || seeThrough || (r.width <= 1 && r.height <= 1)) && (el.tabIndex < 0 || !!el.closest('[aria-hidden="true"]'));
  };

  /* what is a file input for? decides what (if anything) we are allowed to put in it */
  const IDISH = /birth.?cert|شهاده (ال)?ميلاد|national.?id|\bid\b.{0,12}(photo|card|copy|scan|picture)|(photo|copy|scan|picture).{0,12}\bid\b|iqama|passport|residence permit|driving licen[cs]e|هويه|اقامه|جواز|رخصه القياده/;
  const DOCMAP = { grad: ["grad"], transcript: ["transcript"], exp: ["exp"], lang: ["lang"], license: ["license"], cert: ["cert", "lang", "license"] };
  function fileKind(i) {
    const b = blobOf(i), acc = String(i.accept || "").toLowerCase();
    if (BLOCK.test(b) || IDISH.test(b)) return "blocked";
    if (/resume|\bcv\b|curriculum|سيره/.test(b)) return "cv";
    if (/transcript|academic record|grade report|السجل الاكاديمي|كشف الدرجات/.test(b)) return "transcript";
    if (/graduat|degree|diploma|التخرج|الشهاده الجامعيه|الموهل/.test(b)) return "grad";
    if (/experience (letter|certificate)|شهاده خبره|خطاب خبره/.test(b)) return "exp";
    if (/ielts|toefl|language (certificate|proficiency)|شهاده اللغه/.test(b)) return "lang";
    if (/licen[cs]e|accreditation|scfhs|هيئه المهندسين|رخصه|ترخيص|عضويه/.test(b)) return "license";
    if (/certificat|course|training|شهاده|شهادات|دوره|دورات/.test(b)) return "cert";
    if (/photo|picture|avatar|headshot|profile.?(pic|image)|selfie|صوره/.test(b) || (acc && acc.split(",").every((x) => /^\s*(image\/|\.(png|jpe?g|webp|gif|heic))/.test(x)))) return "photo";
    return /pdf|doc/.test(acc) ? "doc" : "unknown";
  }
  /* does this file fit the field's «accept» list («.pdf», «application/pdf», «image/*»…)? No list = anything. A Word CV in a PDF-only field was
     uploaded without a word (training ground 2026-12-19) — the site then refuses it or keeps an empty field. */
  function fileFits(inp, f) {
    const acc = String(inp?.accept || "").toLowerCase().split(",").map((x) => x.trim()).filter(Boolean); if (!acc.length) return true;
    const name = String(f?.name || "").toLowerCase(), type = String(f?.type || "").toLowerCase(), ext = (/\.[a-z0-9]+$/.exec(name) || [""])[0];
    return acc.some((a) => (a.startsWith(".") ? ext === a : a.endsWith("/*") ? type.startsWith(a.slice(0, -1)) : type === a));
  }
  const fetchDoc = (id) => HA.ext.runtime.sendMessage({ type: "fill:file", id }).then((r) => (r?.ok ? r.file : null)).catch(() => null);

  /* fill every control inside root. returns what was filled and which required questions are unanswered */
  async function fillIn(root, { profile, cvFile, photoFile, docs, answers = {}, cvText = "", jobText = "", jobTitle = "", note = null, upload = true, strictFiles = false, getDoc = fetchDoc }) {
    const A = { ...answers, profile, cvText: String(cvText || "").toLowerCase(), jobText: String(jobText || "") + " " + String((root.innerText || "").slice(0, 3000)), jobTitle, note };
    const filled = [], unknown = [], detail = [], exp = [];          // exp: what each field should now hold (checked by selfHeal)
    const pressRadio = async (r) => {          // a normal click; if the page ignores it (React widgets), click its caption, then ask the browser for a REAL mouse click
      try { r.scrollIntoView?.({ block: "center" }); } catch { /* */ }
      r.click(); await HA.sleep(180); if (r.checked) return;
      const cap = r.labels?.[0] || r.closest("label") || r.parentElement; try { cap?.click(); } catch { /* */ } await HA.sleep(180); if (r.checked) return;
      if (HA.trustedClick) { try { await HA.trustedClick(cap || r); } catch { /* */ } await HA.sleep(250); }
    };
    const seenRadio = new Set();
    for (const el of root.querySelectorAll("input, textarea, select")) {
      if (HA.autofill) HA.autofill.at = el.name || el.id || el.getAttribute("aria-label") || el.type;          // the field being filled now (its name, never its value): a stalled fill says where
      if (el.disabled || el.readOnly || el.type === "hidden" || el.type === "file" || /submit|button|image|reset|password/.test(el.type)) continue;
      if (!vis(el) || honeypot(el)) continue;
      const b = blobOf(el), q = labelOf(el);
      if (BLOCK.test(b)) { if (isRequired(el) && !el.value) unknown.push({ q: q || el.name || "حقل حساس", why: "حقل حساس لا نعبّيه (هوية/رمز/كلمة سر)" }); continue; }

      if (el.type === "checkbox") {
        if (/follow|تابع|newsletter|نشره|updates|marketing|promotional/.test(b) && el.checked) { el.click(); mark(el); }
        else if (isRequired(el) && !el.checked) unknown.push({ q: q || "موافقة", why: "يحتاج موافقتك على شروط" });
        continue;
      }
      if (el.type === "radio") {
        const name = el.name || labelOf(el); if (seenRadio.has(name)) continue; seenRadio.add(name);
        const group = [...root.querySelectorAll(`input[type=radio]`)].filter((r) => (r.name || labelOf(r)) === name && vis(r));
        if (group.some((r) => r.checked)) continue;
        const question = clean(el.closest("fieldset")?.querySelector("legend")?.innerText || el.closest("[class*='form-element'], [class*='field'], div")?.querySelector("legend, label, span")?.innerText || q);
        if (/resume|\bcv\b|سيره/.test(HA.norm(question)) || group.some((r) => /\.(pdf|docx?)\b/i.test([...(r.labels || [])].map((l) => l.innerText).join(" ")))) continue;      // saved-resume cards: chosen by the apply engine, not a question
        const ans = answerFor(HA.norm(question), el, A);
        const opts = group.map((r) => ({ r, text: optText(r, question) }));
        if (opts.length === 2 && opts.some((o) => !o.text) && /^(are|is|do|does|did|have|has|can|will|would|were|was|هل)\b/i.test(clean(question))) { opts[0].text = opts[0].text || "Yes"; opts[1].text = opts[1].text || "No"; }      // a yes/no pair whose captions could not be read: LinkedIn always lists Yes first
        const hit = ans != null && ans !== "" ? pickOption(opts, ans) : null;
        if (hit) { await pressRadio(hit.r); mark(hit.r); exp.push({ el: hit.r, q: question, kind: "radio", text: hit.text }); filled.push(question); detail.push({ q: question, a: hit.text, src: srcNow() }); } else unknown.push({ q: question, why: "سؤال ما عندنا إجابة له", options: opts.map((o) => o.text).slice(0, 6) });
        continue;
      }
      if (el.tagName === "SELECT") {
        if (el.value && !/^(select|choose|اختر|--)/i.test(el.selectedOptions[0]?.textContent.trim() || "")) continue;
        const ans = answerFor(b, el, A);
        const opts = [...el.options].filter((o) => o.value && !o.disabled && !/^(select|choose|اختر|--)/i.test(o.textContent.trim())).map((o) => ({ o, text: clean(o.textContent) }));
        const hit = ans != null && ans !== "" ? pickOption(opts, ans) : null;
        if (hit) { setVal(el, hit.o.value); mark(el); exp.push({ el, q, kind: "select", v: hit.o.value, text: hit.text }); filled.push(q); detail.push({ q, a: hit.text, src: srcNow() }); } else if (isRequired(el)) unknown.push({ q, why: "سؤال ما عندنا إجابة له", options: opts.map((o) => o.text).slice(0, 6) });
        continue;
      }
      // text-like
      /* a number already in the box (LinkedIn / the site prefilled «+966…») next to its own country-code box: the SAME number, re-typed without the code */
      if (el.value && isPhoneBox(el, b) && parsePhone(el.value)) { const ctx = phoneCtx(el); if (ctx.split) { const local = formatPhone(el.value, ctx); if (local !== el.value.trim()) { el.focus?.(); setVal(el, local); mark(el); note?.(`📞 رقم الجوال بدون مفتاح الدولة (${local.length} أرقام) — المفتاح في خانته`); } continue; } }
      if (el.value && el.value.trim() && !el.hasAttribute("data-ha-filled")) continue;
      if (chosen(el)) continue;
      let ans = answerFor(b, el, A);
      if (ans != null && el.type === "number") { const n = String(ans).match(/\d+(?:\.\d+)?/); ans = n ? n[0] : null; }
      if (ans == null || String(ans).trim() === "") { if (isRequired(el) && !el.value) unknown.push({ q: q || el.name, why: "سؤال ما عندنا إجابة له" }); continue; }
      ans = textAns(ans, q); if (!ans) continue;
      if (isPick(el) && /^\+?[\d\s()-]{7,}$/.test(String(ans))) ans = /^\+?966|^05/.test(String(ans).replace(/\s/g, "")) ? "Saudi Arabia" : null;      // a «Phone» pick-list is the COUNTRY-CODE box (Greenhouse): the country, never the number
      if (!ans) continue;
      el.focus?.(); setVal(el, String(ans)); mark(el); exp.push({ el, q: q || el.name, kind: "text", v: String(ans), loose: el.getAttribute("role") === "combobox" || !!el.getAttribute("aria-autocomplete") || /^(number|date|tel|month|time)$/.test(el.type) }); filled.push(q || el.name); if (q) detail.push({ q, a: String(ans).slice(0, 120), src: srcNow() });
      if (el.getAttribute("role") === "combobox" || el.getAttribute("aria-autocomplete")) {         // typeahead: the suggestion that means the answer, not the first one
        await pickSuggestion(el, String(ans));
      }
    }
    const files = [];
    if (upload) {
      const inputs = [...root.querySelectorAll("input[type=file]")].filter((i) => !i.disabled && !i.files?.length);
      const kinds = new Map(inputs.map((i) => [i, fileKind(i)]));
      const put = (inp, list) => {
        list = list.filter((f) => fileFits(inp, f));
        if (!list.length) { unknown.push({ q: labelOf(inp) || "رفع ملف", why: `الخانة تقبل ${String(inp.accept).slice(0, 40)} بس` }); return false; }
        const dt = new DataTransfer();
        for (const f of inp.multiple ? list : list.slice(0, 1)) dt.items.add(new File([HA.fromB64(f.b64)], f.name, { type: f.type || "application/octet-stream" }));
        inp.files = dt.files;
        inp.dispatchEvent(new Event("input", { bubbles: true })); inp.dispatchEvent(new Event("change", { bubbles: true }));
        mark(inp); return true;
      };
      if (cvFile) {
        const generic = inputs.filter((i) => ["doc", "unknown"].includes(kinds.get(i)));
        const target = inputs.find((i) => kinds.get(i) === "cv") || (strictFiles ? null : generic.find((i) => kinds.get(i) === "doc") || (generic.length === 1 ? generic[0] : null));
        if (target) { try { if (put(target, [cvFile])) files.push("السيرة"); } catch { /* the site blocks programmatic file set */ } }
      }
      if (photoFile) {
        for (const i of inputs.filter((x) => kinds.get(x) === "photo")) { try { if (put(i, [photoFile])) { files.push("الصورة الشخصية"); break; } } catch { /* */ } }
      }
      const mine = [...(docs || [])].filter((d) => !d.noFile).sort((a, b) => (b.at || 0) - (a.at || 0));        // a certificate saved by name only has no file to attach
      for (const i of inputs) {
        const want = DOCMAP[kinds.get(i)]; if (!want || !mine.length) continue;
        const pick = mine.filter((d) => want.includes(d.kind)); if (!pick.length) continue;
        try {
          const list = [];
          for (const d of (i.multiple ? pick : pick.slice(0, 1))) { const f = await getDoc(d.id); if (f?.b64) list.push(f); }
          if (list.length && put(i, list)) { files.push(...(i.multiple ? pick : pick.slice(0, 1)).map((d) => d.title || d.name)); }
        } catch { /* */ }
      }
    }
    const file = files.length > 0;
    const stuck = exp.length && (await Promise.resolve(HA.devlog?.healOn?.()).catch(() => true)) !== false ? await selfHeal(exp, root).catch(() => []) : [];       // Live Debug → «Self-Debug Auto-Heal» (ON by default)
    try { paint(root); } catch { /* */ }
    return { filled, unknown, file, files, detail, stuck };
  }

  /* ---------- self-debug: did what we typed / picked really stay? ----------
     React / Vue «controlled» inputs can silently throw a value away, a page can re-draw a field, a real <select> can hide behind a custom dropdown.
     After a fill, every value is checked; one that did not hold goes through 3 steps: (1) native setter + the full event sequence (React value tracker reset),
     (2) a re-scan for the same field by its label (re-drawn / hidden custom widget), (3) what is still stuck is returned so the caller hands it to the AI agent.
     Each cycle is written to the Live Debug stream as [SELF-DEBUG] Detected → Diagnosed → Retried → Resolved / Escalated. Passwords / codes / IDs are never filled at all (BLOCK). */
  const nv = (s) => String(s == null ? "" : s).replace(/\s+/g, " ").trim().toLowerCase();
  const protoOf = (el) => (el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : el.tagName === "SELECT" ? HTMLSelectElement.prototype : HTMLInputElement.prototype);
  const isPick = (el) => el?.getAttribute?.("role") === "combobox" || !!el?.getAttribute?.("aria-autocomplete");
  function held(x, el = x.el) {
    if (!el?.isConnected) {      // the page re-drew the question after the answer (LinkedIn does): the answer counts if the new copy of the same question has it ticked
      const q = nv(x.q).slice(0, 40); return x.kind === "radio" && !!q && [...document.querySelectorAll("input[type=radio]:checked")].some((r) => nv(r.labels?.[0]?.innerText || r.value) === nv(x.text) && nv(r.closest("fieldset, [role=radiogroup], [data-test-form-element], [class*=form-element i]")?.innerText || "").includes(q));
    }
    if (x.kind === "radio") return !!el.checked;
    if (x.kind === "select") return el.value === x.v;
    if (el.getAttribute("aria-invalid") === "true") return false;
    if (isPick(el)) { const shown = nv((el.closest("[class*=container i], [class*=control i]") || el.parentElement)?.innerText), w = nv(x.v); if (w && shown && (shown.includes(w) || (shown.length > 2 && w.includes(shown)))) return true; }      // a type-and-pick box empties its typing area once a choice is made: the choice shows beside it
    const v = nv(el.value), w = nv(x.v);
    return v === w || (x.loose && !!v && (v.includes(w) || w.includes(v)));
  }
  function diagnose(x) {
    const el = x.el;
    if (!el.isConnected) return "field was re-drawn (element replaced)";
    if (x.kind === "select" && !vis(el)) return "hidden native <select> behind a custom dropdown";
    if (!vis(el)) return "field is hidden / covered";
    if (el.getAttribute("aria-invalid") === "true") return "site validation rejected the value";
    return x.kind === "radio" ? "click ignored by a custom radio widget" : "controlled input reset the value (React/Vue)";
  }
  function forceSet(el, v) {                         // step 1: what frameworks listen to
    try { el.focus?.(); el.dispatchEvent(new FocusEvent("focusin", { bubbles: true })); } catch { /* */ }
    const set = Object.getOwnPropertyDescriptor(protoOf(el), "value").set;
    try { el._valueTracker?.setValue?.(""); } catch { /* */ }      // React keeps the last value here and ignores an «input» that does not change it
    set.call(el, el.tagName === "SELECT" ? v : ""); set.call(el, v);
    el.dispatchEvent(new InputEvent("input", { bubbles: true, composed: true, inputType: "insertText", data: String(v) }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    el.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, key: "End" }));
    el.dispatchEvent(new FocusEvent("blur")); el.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  }
  async function retryOn(x, el) {
    if (x.kind === "radio") { const cap = el.labels?.[0] || el.closest("label"); try { (cap || el).click(); } catch { /* */ } await HA.sleep(200); if (!el.checked && HA.trustedClick) { try { await HA.trustedClick(cap || el); } catch { /* */ } await HA.sleep(300); } return held(x, el); }
    if (isPick(el)) { el.focus(); setVal(el, x.v); await pickSuggestion(el, x.v); await HA.sleep(300); return held(x, el); }      // no blur here: it would close the list and clear the box
    forceSet(el, x.v); await HA.sleep(250); return held(x, el);
  }
  /* step 2: the same field found again by its label / aria-label / placeholder; a hidden <select> through the custom dropdown that replaces it */
  async function rescan(x, root) {
    const want = nv(x.q);
    const pool = [...(root.isConnected ? root : document).querySelectorAll(x.kind === "radio" ? "input[type=radio]" : x.kind === "select" ? "select" : "input, textarea")]
      .filter((e) => e !== x.el && !e.disabled && vis(e) && !BLOCK.test(blobOf(e)));
    const twin = pool.find((e) => want && (nv(labelOf(e)) === want || nv(e.getAttribute("aria-label")) === want || nv(e.placeholder) === want) && (x.kind !== "radio" || nv(e.labels?.[0]?.innerText || e.value) === nv(x.text)));
    if (twin && (await retryOn(x, twin))) { x.el = twin; return "re-found the field by its label"; }
    if (x.kind === "select" && x.el.isConnected) {
      const box = x.el.closest("div, label, fieldset"), opener = box && [...box.querySelectorAll('[role="combobox"], [aria-haspopup="listbox"], button')].find(vis);
      if (opener) {
        opener.click(); await HA.sleep(450);
        const opt = [...document.querySelectorAll('[role="option"], li[data-value], [class*="option" i]')].filter(vis).find((o) => nv(o.innerText) === nv(x.text));
        if (opt) { opt.click(); await HA.sleep(350); if (held(x)) return "picked it in the custom dropdown"; }
        try { document.activeElement?.blur?.(); document.body.click(); } catch { /* */ }
      }
    }
    return "";
  }
  async function selfHeal(exp, root) {
    const stuck = [], log = (kind, msg, did) => HA.devlog?.push({ src: "FILL", kind, msg, url: location.href, did });
    await HA.sleep(350);                                                         // let the page's own handlers run first
    for (const x of exp) {
      if (held(x)) continue;
      const diag = diagnose(x), seen = HA.devlog ? HA.devlog.pair(x.q, x.text || x.v) : null, steps = [];
      let ok = false;
      if (x.el.isConnected && (x.kind !== "select" || vis(x.el))) { steps.push("native setter + focus/input/change/blur"); ok = await retryOn(x, x.el); }
      if (!ok) { const how = await rescan(x, root); steps.push("DOM re-scan (label / aria-label / placeholder / container)"); if (how) { ok = true; steps.push(how); } }
      log(ok ? "heal" : "warn", `[SELF-DEBUG] Detected: «${String(x.q).slice(0, 60)}» did not keep its value → Diagnosed: ${diag} → Retried: ${steps.join(" → ")} → ${ok ? "Resolved" : "Escalated to the AI agent"}`, { field: x.q, wanted: seen?.a ?? null, steps, result: ok ? "resolved" : "escalated" });
      if (!ok) stuck.push({ q: x.q, want: seen?.a ?? "", why: diag });
    }
    return stuck;
  }

  /* ---------- «يفهم الصفحة مثل الإنسان»: the whole step as a person sees it ----------
     Every visible question with its type, options, what it holds NOW and the page's own error beside it — for one AI look per step (lib/apply.js → aiLook).
     Never in it: sensitive fields (BLOCK: ID / codes / passwords / bank), passwords, files, checkboxes (consent stays with the person). Contact details go as «(filled)». */
  const PRIVATE = /phone|mobile|tel\b|جوال|هاتف|e-?mail|بريد|address|عنوان/;
  const errNear = (el) => {
    let t = "";
    try {
      for (const id of (el.getAttribute("aria-describedby") || "").split(/\s+/).filter(Boolean)) t += " " + (document.getElementById(id)?.innerText || "");
      const box = el.closest("fieldset, [class*='form-element'], [class*='form-group'], [class*='field']");
      const near = clean(box?.querySelector("[role=alert], [class*='error'], [class*='invalid'], [data-testid='text-input-helper-text'] > p:not([aria-live])")?.innerText || el.closest("fieldset")?.nextElementSibling?.matches?.("p") && el.closest("fieldset").nextElementSibling.innerText || ""); if (near && !clean(t).includes(near)) t += " " + near;
    } catch { /* */ }
    return clean(t).slice(0, 140);
  };
  const radioQuestion = (el) => clean(el.closest("fieldset")?.querySelector("legend")?.innerText || el.closest("[class*='form-element'], [class*='field'], div")?.querySelector("legend, label, span")?.innerText || labelOf(el));
  function snapshot(root) {
    const items = [], els = [], seen = new Set();
    for (const el of root.querySelectorAll("input, textarea, select")) {
      if (items.length >= 40) break;
      if (el.disabled || el.readOnly || el.type === "hidden" || /^(file|submit|button|image|reset|password|checkbox)$/.test(el.type) || !vis(el) || honeypot(el)) continue;
      const b = blobOf(el); if (BLOCK.test(b)) continue;
      const base = { id: items.length, required: isRequired(el), error: errNear(el) };
      if (el.type === "radio") {
        const name = el.name || labelOf(el); if (seen.has(name)) continue; seen.add(name);
        const group = [...root.querySelectorAll("input[type=radio]")].filter((r) => (r.name || labelOf(r)) === name && vis(r)), q = radioQuestion(el);
        if (/resume|\bcv\b|سيره/.test(HA.norm(q))) continue;       // saved-resume cards: the apply engine picks those
        const opts = group.map((r) => ({ r, text: optText(r, q) })).filter((o) => o.text);
        if (!q || !opts.length) continue;
        items.push({ ...base, type: "choice", q: q.slice(0, 200), options: opts.map((o) => o.text).slice(0, 30), value: opts.find((o) => o.r.checked)?.text || "", required: base.required || group.some(isRequired) });
        els.push({ kind: "radio", opts }); continue;
      }
      const q = clean(labelOf(el) || el.placeholder || el.name || "").slice(0, 200); if (!q) continue;
      if (el.tagName === "SELECT") {
        const opts = [...el.options].filter((o) => o.value && !o.disabled && !/^(select|choose|اختر|--)/i.test(o.textContent.trim()));
        items.push({ ...base, type: "select", q, options: opts.map((o) => clean(o.textContent)).slice(0, 60), value: opts.includes(el.selectedOptions[0]) ? clean(el.selectedOptions[0].textContent) : "" });
        els.push({ kind: "select", el, opts }); continue;
      }
      const v = String(el.value || "").trim();
      items.push({ ...base, type: el.tagName === "TEXTAREA" ? "long text" : /^(number|date|month|email|tel|url)$/.test(el.type) ? el.type : "text", q, value: v && PRIVATE.test(b) ? "(filled)" : v.slice(0, 200) });
      els.push({ kind: "text", el, priv: PRIVATE.test(b) });
    }
    return { items, els };
  }
  /* one fix from the AI look: the value must be one of the real options for a choice; contact / sensitive fields are never changed */
  async function applyFix(snap, id, value) {
    const e = snap.els[id], v = String(value ?? "").trim(); if (!e || !v) return false;
    if (e.kind === "radio") {
      const hit = e.opts.find((o) => HA.norm(o.text) === HA.norm(v)); if (!hit) return false;
      const r = hit.r; try { r.scrollIntoView?.({ block: "center" }); } catch { /* */ }
      r.click(); await HA.sleep(180);
      if (!r.checked) { const cap = r.labels?.[0] || r.closest("label") || r.parentElement; try { cap?.click(); } catch { /* */ } await HA.sleep(180); if (!r.checked && HA.trustedClick) { try { await HA.trustedClick(cap || r); } catch { /* */ } await HA.sleep(250); } }
      mark(r); return !!r.checked;
    }
    if (e.kind === "select") { const o = e.opts.find((x) => HA.norm(clean(x.textContent)) === HA.norm(v)); if (!o) return false; setVal(e.el, o.value); mark(e.el); return e.el.value === o.value; }
    if (e.priv || BLOCK.test(blobOf(e.el))) return false;
    let val = v; if (isPhoneBox(e.el, HA.norm(labelOf(e.el))) && parsePhone(v)) val = phoneFor(v, e.el); if (e.el.type === "number") { const n = v.match(/\d+(?:\.\d+)?/); if (!n) return false; val = n[0]; }
    e.el.focus?.(); setVal(e.el, val); mark(e.el);
    if (e.el.getAttribute("role") === "combobox" || e.el.getAttribute("aria-autocomplete")) await pickSuggestion(e.el, val);
    return true;
  }

  HA.autofill = {
    errNear, chosen, answerFor, snapshot, applyFix, pickOption, pickSuggestion, honeypot, parsePhone, formatPhone, phoneCtx, phoneFor, isPhoneBox, isCodeCtl, optText,
    moreFacts, selfHeal, labelOf, vis, fileKind, fileFits, BLOCK, IDISH, birthFor, blobOf, isRequired, setVal, mark, clean,
    fillIn,
    /* the helper-panel "fill my details" button */
    async run({ profile, cvFile, photoFile, docs, answers, strictFiles }) {
      const r = await fillIn(document, { profile, cvFile, photoFile, docs, answers: answers || {}, strictFiles: !!strictFiles });
      return { filled: r.filled, skipped: r.unknown.map((u) => u.q), file: r.file, files: r.files, stuck: r.stuck };
    },
  };
})(globalThis);
