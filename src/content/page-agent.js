// Page-side helpers for the autopilot apply loop. Each function is passed to
// chrome.scripting.executeScript({ func }) and must be fully self-contained.

// Snapshot of the page for Claude: buttons, file inputs, blockers, short text.
// (Form fields come from collectFormFields in form-fill.js.)
export function snapshotPage() {
  const $$ = (s, r = document) => { const o = [...r.querySelectorAll(s)]; for (const h of r.querySelectorAll('*')) if (h.shadowRoot) o.push(...$$(s, h.shadowRoot)); return o; }; const $1 = (s) => $$(s)[0] || null; // also inside open shadow roots (LinkedIn's Easy Apply)
  const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    const st = getComputedStyle(el);
    return el.getClientRects().length > 0 && (r.width > 0 || r.height > 0) && st.visibility !== 'hidden' && st.display !== 'none';
  };

  // Text a person can't see (see-through, tiny, off-screen, same colour as the page) but a model
  // would read: an ad can hide instructions for AI tools there. Left out of what we read.
  const hiddenTexts = (root) => {
    const out = [];
    if (!root) return out;
    const W = document.documentElement.scrollWidth;
    const opaque = (c) => c && c !== 'transparent' && !/rgba\(.*,\s*0\)$/.test(c);
    const bgOf = (el) => { for (let e = el; e; e = e.parentElement) { const s = getComputedStyle(e); if (s.backgroundImage !== 'none') return ''; if (opaque(s.backgroundColor)) return s.backgroundColor; } return 'rgb(255, 255, 255)'; }; // '' = a picture behind: can't tell
    for (const el of root.querySelectorAll('*')) {
      if (out.length >= 40) break;
      if (/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|SVG|OPTION)$/i.test(el.tagName)) continue;
      const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(' ').replace(/\s+/g, ' ').trim();
      if (own.length < 25) continue;
      if (el.checkVisibility && !el.checkVisibility()) continue; // display:none — never read anyway
      const st = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      const seeThrough = el.checkVisibility && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
      const tiny = parseFloat(st.fontSize) < 4 || ((r.width <= 2 || r.height <= 2) && st.overflow !== 'visible');
      const away = r.right + scrollX < 0 || r.bottom + scrollY < 0 || r.left + scrollX > W + 50;
      const blank = !opaque(st.color) || st.color === bgOf(el);
      if (seeThrough || tiny || away || blank) out.push(own);
    }
    return out;
  };
  const stripHidden = (text, list) => list.reduce((t, h) => t.replace(new RegExp(h.split(' ').map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+'), 'g'), ''), text);

  // Number buttons afresh each time: ids left from an earlier snapshot would collide with the new
  // numbering (e.g. a confirm dialog's button getting the same id as an apply button behind it).
  $$('[data-sja-btn]').forEach((el) => el.removeAttribute('data-sja-btn'));
  let b = 0;
  const buttons = [];
  // An open pop-up (LinkedIn's Easy Apply, a confirm box) comes first, the way a person looks at it —
  // otherwise its buttons can fall past the limit behind the page's own dozens of buttons.
  const BTN = 'button, input[type="submit"], input[type="button"], a[role="button"], a.btn, a[class*="button"], [role="button"]';
  const openDialogs = [...$$('[role="dialog"], [aria-modal="true"]')].filter(visible);
  // An open custom drop-down (Workday / Oracle style: a button that opens a list) comes first: its options are what to click next.
  const openOptions = [...$$('[role="listbox"] [role="option"], [role="listbox"] li')].filter(visible).slice(0, 15);
  const ordered = [...new Set([...openOptions, ...openDialogs.flatMap((d) => [...d.querySelectorAll(BTN)]), ...$$(BTN)])];
  for (const el of ordered) {
    if (!visible(el) || el.disabled) continue;
    const text = clean(el.innerText || el.value || el.getAttribute('aria-label'));
    if (!text || text.length > 60) continue;
    if (/نسخ|مشاركة|طباعة|المفضلة|^copy|share|print|bookmark|favou?rite/i.test(text)) continue; // never part of applying
    if (!el.getAttribute('data-sja-btn')) el.setAttribute('data-sja-btn', `b${++b}`);
    buttons.push({ id: el.getAttribute('data-sja-btn'), text, type: el.getAttribute('type') || el.tagName.toLowerCase() });
    if (buttons.length >= 25) break;
  }
  // Long forms (SuccessFactors, Workday) carry dozens of small buttons (Add, Edit, pickers): the form's own
  // Next / Apply / Submit at the bottom can fall past the limit — keep those in.
  const ACTION = /^(submit|apply|send|next|continue|save|review|finish|done|إرسال|ارسال|أرسل|تقديم|قدّم|قدم|التالي|متابعة|حفظ|مراجعة|إنهاء)(?=[\s!.»›>]|$)/iu;
  for (const el of ordered) {
    if (buttons.length >= 32) break;
    if (el.getAttribute('data-sja-btn') || !visible(el) || el.disabled) continue;
    const text = clean(el.innerText || el.value || el.getAttribute('aria-label'));
    if (!text || text.length > 40 || !ACTION.test(text)) continue;
    el.setAttribute('data-sja-btn', `b${++b}`);
    buttons.push({ id: el.getAttribute('data-sja-btn'), text, type: el.getAttribute('type') || el.tagName.toLowerCase() });
  }
  // Plain links that lead to the profile / CV (sites ask to complete it before applying).
  for (const el of $$('a[href]')) {
    if (buttons.length >= 30) break;
    if (el.getAttribute('data-sja-btn') || !visible(el)) continue;
    const text = clean(el.innerText || el.getAttribute('aria-label'));
    if (!text || text.length > 60 || !/(السيرة|الملف المهني|الملف الشخصي|ملفي|استكمال|أكمل|إكمال|complete|profile|resume|\bcv\b)/i.test(text)) continue;
    if (/خروج|log ?out|sign ?out/i.test(text)) continue;
    el.setAttribute('data-sja-btn', `b${++b}`);
    buttons.push({ id: el.getAttribute('data-sja-btn'), text, type: 'link' });
  }

  let f = 0;
  const fileInputs = [];
  // Numbered afresh like the buttons: a redrawn upload box must never share an id left on another one.
  $$('[data-sja-file]').forEach((el) => el.removeAttribute('data-sja-file'));
  for (const el of $$('input[type="file"]')) {
    // Upload inputs are often hidden behind a styled button, but one inside a hidden section (a closed form) isn't usable.
    if (!el.parentElement || el.parentElement.getClientRects().length === 0) continue;
    el.setAttribute('data-sja-file', `u${++f}`);
    const forLabel = el.id && $1(`label[for="${CSS.escape(el.id)}"]`)?.innerText;
    const label = clean(el.closest('label')?.innerText || forLabel || el.getAttribute('aria-label') || el.name || el.parentElement?.innerText);
    fileInputs.push({ id: el.getAttribute('data-sja-file'), label: label.slice(0, 100), accept: el.accept || '', hasFile: el.files?.length > 0 });
  }

  const passwordFields = [...$$('input[type="password"]')].filter(visible);
  const hasPassword = passwordFields.length > 0;
  // Sign-up vs. login, judged on the password's own form (login pages often link to "Register"):
  // sign-up = two password boxes (password + confirm), or a register-type submit button,
  // or several personal-detail fields next to the password.
  let isSignup = false;
  if (hasPassword) {
    const form = passwordFields[0].closest('form') || passwordFields[0].closest('[role="dialog"], main') || document.body;
    const submitText = [...form.querySelectorAll('button, input[type="submit"]')].filter(visible)
      .map((b) => (b.innerText || b.value || '').trim()).join(' ');
    const otherInputs = [...form.querySelectorAll('input:not([type="password"]):not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="submit"])')].filter(visible).length;
    isSignup = passwordFields.length >= 2
      || /create (an )?account|sign ?up|^register|إنشاء حساب|تسجيل جديد|حساب جديد/i.test(submitText)
      || otherInputs >= 3;
  }
  const passwordsFilled = hasPassword && passwordFields.every((p) => p.value.length > 0);
  // A CAPTCHA the user must actually solve: a VISIBLE checkbox/challenge widget. Invisible reCAPTCHA
  // (v3 / size=invisible, used by many sites and ad scripts) and its corner badge don't count.
  const hasCaptcha = [...$$('iframe[src*="recaptcha"], iframe[src*="hcaptcha"], iframe[src*="turnstile"], iframe[src*="challenges.cloudflare"]')]
    .some((f) => {
      const src = f.getAttribute('src') || '';
      if (/size=invisible/.test(src) || f.closest('.grecaptcha-badge')) return false;
      if (/recaptcha/.test(src) && !/\/(anchor|bframe)/.test(src)) return false;
      const r = f.getBoundingClientRect();
      const st = getComputedStyle(f);
      return r.width >= 100 && r.height >= 50 && st.visibility !== 'hidden' && st.display !== 'none' && Number(st.opacity) > 0.1;
    });

  return {
    url: location.href,
    title: document.title,
    // Main content only, trimmed: enough to read the step/question, not the whole site chrome.
    // Open dialogs first (confirmations, Easy Apply steps), then the main content.
    text: clean(stripHidden([...$$('[role="dialog"], [aria-modal="true"]')].filter(visible).map((d) => d.innerText).join('\n')
      + '\n' + ($$('main, [role="main"]').find(visible) || document.body)?.innerText, hiddenTexts(document.body))).slice(0, 2500), // the shown page, not one an app hid
    buttons,
    fileInputs,
    hasPassword,
    isSignup,
    passwordsFilled,
    hasCaptcha,
    // The application form sits in a big frame from another address (iCIMS and some company sites):
    // its fields can't be read from here, so the run opens that address on its own.
    formFrame: (() => {
      const own = [...$$('input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="submit"]), select, textarea')].filter(visible).length;
      if (own > 2) return '';
      const big = [...document.querySelectorAll('iframe[src]')].filter((f) => {
        const r = f.getBoundingClientRect();
        return /^https?:/.test(f.src) && r.width >= 400 && r.height >= 300 && visible(f) && !/recaptcha|hcaptcha|turnstile|youtube|vimeo|maps.google|doubleclick|facebook/.test(f.src);
      }).sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0];
      return big?.src || '';
    })(),
  };
}

// Is the user signed in on this job board? true / false (null = can't tell).
export async function loginState() {
  const $$ = (s, r = document) => { const o = [...r.querySelectorAll(s)]; for (const h of r.querySelectorAll('*')) if (h.shadowRoot) o.push(...$$(s, h.shadowRoot)); return o; }; const $1 = (s) => $$(s)[0] || null; // also inside open shadow roots (LinkedIn's Easy Apply)
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  await sleep(800); // let client-rendered headers appear
  const host = location.hostname;
  const visible = (el) => el.getClientRects().length > 0;
  const texts = [...$$('a, button')].filter(visible).map((e) => (e.innerText || '').trim());
  const hrefs = [...$$('a[href]')].filter(visible).map((a) => a.getAttribute('href'));
  if (/jadarat\.sa$/.test(host)) {
    // The header login is an icon; the reliable signal is the job cards' button ("سجل الدخول للتقديم"
    // when logged out), and the cards render a few seconds late. Wait for them before deciding.
    const LOGGED_OUT = /^(تسجيل دخول|تسجيل الدخول|سجل الدخول للتقديم|سجل الدخول)$/;
    for (let waited = 0; waited < 14000; waited += 500) {
      const now = [...$$('a, button')].filter(visible).map((e) => (e.innerText || '').trim());
      if (now.some((t) => LOGGED_OUT.test(t))) return false;
      if (now.some((t) => t === 'التفاصيل')) return true; // cards are there and none asks to log in
      await sleep(500);
    }
    return null; // couldn't tell (no cards loaded)
  }
  if (/bayt\.com$/.test(host)) {
    const loggedOut = hrefs.some((h) => /\/en\/login\/?$|\/ar\/login\/?$|\/register-j\//.test(h || '')) || texts.some((t) => /^(log in|تسجيل الدخول)$/i.test(t));
    return !loggedOut;
  }
  if (/linkedin\.com$/.test(host)) {
    if (/\/(login|authwall|checkpoint|signup)/.test(location.pathname)) return false;
    const loggedOut = texts.some((t) => /^(sign in|join now|تسجيل الدخول|انضم الآن)$/i.test(t));
    return !loggedOut;
  }
  return null;
}

// Job postings linked from a search-results page on any job site: [{ id, url, title, company }].
export async function collectJobLinks() {
  const $$ = (s, r = document) => { const o = [...r.querySelectorAll(s)]; for (const h of r.querySelectorAll('*')) if (h.shadowRoot) o.push(...$$(s, h.shadowRoot)); return o; }; const $1 = (s) => $$(s)[0] || null; // also inside open shadow roots (LinkedIn's Easy Apply)
  // Client-rendered result lists: wait until the number of links stops growing (max ~3s).
  let prev = -1;
  for (let i = 0; i < 6; i++) {
    const n = $$('a[href]').length;
    if (n === prev && n > 20) break;
    prev = n;
    await new Promise((r) => setTimeout(r, 500));
  }
  const JOBISH = /(job|vacanc|career|position|opening|opportunit|posting|وظيف|وظائف|فرص)/i;
  const BAD = /(login|signin|sign-in|register|signup|logout|privacy|terms|about|contact|faq|help|blog|news|compan|employer|salar|category|categor|\/tags?\/|page=|sort=|alert|cid-\d|browse|search-jobs|jobs-by|by-(location|industry|nationality|city)|job-?titles?\/|\/titles?\/)/i;
  const visible = (el) => el.getClientRects().length > 0;
  const seen = new Set();
  const out = [];
  for (const a of $$('a[href]')) {
    if (!visible(a) || !a.href.startsWith(location.origin)) continue;
    if (a.closest('header, nav, footer, [role="navigation"]')) continue; // site menus, not results
    const u = new URL(a.href);
    u.hash = '';
    const path = u.pathname + u.search;
    const text = (a.innerText || a.textContent || '').trim().replace(/\s+/g, ' ');
    if (text.length < 5 || text.length > 160) continue;
    if (/^(وظائف|وظايف|jobs?)\s|\bjobs in\b|^(more|view all|see all|عرض الكل|المزيد)/i.test(text)) continue; // "related searches" links
    if (!JOBISH.test(path) && !/\d{4,}/.test(u.pathname)) continue; // job pages usually carry an id
    if (BAD.test(path) || u.href === location.href.split('#')[0] || seen.has(u.href)) continue;
    seen.add(u.href);
    if (!out.length) a.scrollIntoView({ block: 'center', behavior: 'smooth' }); // show the user the results we read
    out.push({ id: u.href, url: u.href, title: text.split(/ [|•·] /)[0].slice(0, 120), company: '' });
    if (out.length >= 30) break;
  }
  // Most boards give each ad a number (/jobs/9440): when they do, links without one are lists (a job title's page…), not ads.
  const withId = out.filter((j) => /\/\d{3,}(\/|$)/.test(new URL(j.url).pathname));
  return withId.length >= 3 ? withId : out;
}

// The site's own search box as a link template with {q} ('' if none / not a GET form).
// Lets a user-added site be searched title by title even when its saved link is a plain listing.
export function findSearchTemplate() {
  const $$ = (s, r = document) => { const o = [...r.querySelectorAll(s)]; for (const h of r.querySelectorAll('*')) if (h.shadowRoot) o.push(...$$(s, h.shadowRoot)); return o; }; const $1 = (s) => $$(s)[0] || null; // also inside open shadow roots (LinkedIn's Easy Apply)
  const forms = [...$$('form')].filter((f) => (f.getAttribute('method') || 'get').toLowerCase() === 'get');
  const form = forms.find((f) => f.matches('[role="search"]') || f.querySelector('input[type="search"]'))
    || forms.find((f) => f.querySelector('input[name="q"], input[name="query"], input[name="keyword"], input[name="keywords"], input[name="search"], input[name="s"]'));
  if (!form) return '';
  const box = form.querySelector('input[type="search"], input[name="q"], input[name="query"], input[name="keyword"], input[name="keywords"], input[name="search"], input[name="s"], input[type="text"]');
  if (!box?.name) return '';
  let action;
  try { action = new URL(form.getAttribute('action') || location.pathname, location.href); } catch { return ''; }
  if (action.origin !== location.origin) return '';
  const params = new URLSearchParams();
  for (const h of form.querySelectorAll('input[type="hidden"][name]')) params.set(h.name, h.value);
  const rest = params.toString();
  return `${action.origin}${action.pathname}?${rest ? `${rest}&` : ''}${encodeURIComponent(box.name)}={q}`;
}

// Link to the next page of search results on any site ('' if there is none).
export function findNextPage() {
  const $$ = (s, r = document) => { const o = [...r.querySelectorAll(s)]; for (const h of r.querySelectorAll('*')) if (h.shadowRoot) o.push(...$$(s, h.shadowRoot)); return o; }; const $1 = (s) => $$(s)[0] || null; // also inside open shadow roots (LinkedIn's Easy Apply)
  const visible = (el) => el.getClientRects().length > 0;
  const rel = $1('a[rel="next"][href], link[rel="next"][href]');
  if (rel) return rel.href;
  const NEXT = /^(next|next page|التالي|الصفحة التالية|›|»|>|→|←)$/i;
  for (const a of $$('a[href]')) {
    if (!visible(a) || !a.href.startsWith(location.origin) || a.href === location.href) continue;
    const label = `${(a.innerText || '').trim()}|${a.getAttribute('aria-label') || ''}|${a.title || ''}`;
    const [text, aria, title] = label.split('|');
    if (NEXT.test(text) || /next page|الصفحة التالية|التالي/i.test(`${aria} ${title}`)) return a.href;
  }
  return '';
}

// Find the link to the signed-in user's own profile / CV page on this site ('' if none).
/** A sign-in page's plain link to a new account ("Create an account", "New user? Register"): clicks it, returns its text. */
export function clickSignupLink() {
  const $ = (s, r = document) => { const o = [...r.querySelectorAll(s)]; for (const h of r.querySelectorAll('*')) if (h.shadowRoot) o.push(...$(s, h.shadowRoot)); return o; }; const $1 = (s) => $(s)[0] || null; // also inside open shadow roots (LinkedIn's Easy Apply)
  const YES = /create (an |your |new )?(account|profile)|sign ?up|register|new user|not registered|إنشاء حساب|انشاء حساب|حساب جديد|تسجيل جديد|مستخدم جديد/i;
  const NO = /sign ?in|log ?in|تسجيل الدخول|دخول|forgot|نسيت/i;
  const visible = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  for (const a of $('a, [onclick], span[role="link"]')) {
    const t = (a.innerText || a.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim();
    if (!t || t.length > 60 || !YES.test(t) || NO.test(t) || !visible(a)) continue;
    a.scrollIntoView({ block: 'center' });
    a.click();
    return t;
  }
  return '';
}

export function findProfileLink() {
  const $$ = (s, r = document) => { const o = [...r.querySelectorAll(s)]; for (const h of r.querySelectorAll('*')) if (h.shadowRoot) o.push(...$$(s, h.shadowRoot)); return o; }; const $1 = (s) => $$(s)[0] || null; // also inside open shadow roots (LinkedIn's Easy Apply)
  const TEXT = /(my ?profile|edit (my )?profile|my cv|my resume|view profile|الملف المهني|ملفي المهني|الملف الشخصي|ملفي الشخصي|ملفي|السيرة الذاتية|سيرتي الذاتية|سيرتي|بياناتي|حسابي)/i;
  const HREF = /(profile|\/cv\b|resume|myworkspace|personal|professional|career-?file|individual)/i;
  const BAD = /(log ?out|sign ?out|خروج|company|employer|\/jobs?\/|search)/i;
  const scored = [...$$('a[href]')]
    .filter((a) => a.href.startsWith(location.origin) && !BAD.test(`${a.pathname} ${a.textContent}`))
    .map((a) => {
      const words = `${a.textContent || ''} ${a.getAttribute('aria-label') || ''} ${a.title || ''}`;
      return { href: a.href, score: (TEXT.test(words) ? 2 : 0) + (HREF.test(a.pathname) ? 1 : 0) };
    })
    .filter((x) => x.score > 0)
    .sort((x, y) => y.score - x.score);
  return scored[0]?.href || '';
}

// Sign-up: type the generated password into every visible password box (password + confirm).
// Refuses unless the page is on the expected site.
export function fillNewPassword(expectedSite, password) {
  const $$ = (s, r = document) => { const o = [...r.querySelectorAll(s)]; for (const h of r.querySelectorAll('*')) if (h.shadowRoot) o.push(...$$(s, h.shadowRoot)); return o; }; const $1 = (s) => $$(s)[0] || null; // also inside open shadow roots (LinkedIn's Easy Apply)
  const host = location.hostname.toLowerCase();
  if (!(host === expectedSite || host.endsWith(`.${expectedSite}`))) return { ok: false, error: 'wrong-site' };
  const visible = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  const fields = [...$$('input[type="password"]')].filter(visible);
  for (const el of fields) {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, password);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.dispatchEvent(new Event('blur', { bubbles: true }));
  }
  return { ok: fields.length > 0, count: fields.length };
}

export function clickButton(id) {
  const $$ = (s, r = document) => { const o = [...r.querySelectorAll(s)]; for (const h of r.querySelectorAll('*')) if (h.shadowRoot) o.push(...$$(s, h.shadowRoot)); return o; }; const $1 = (s) => $$(s)[0] || null; // also inside open shadow roots (LinkedIn's Easy Apply)
  const el = $1(`[data-sja-btn="${id}"]`);
  if (!el) return { ok: false, error: 'الزر اختفى' };
  el.scrollIntoView({ block: 'center' });
  el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
  el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  el.click();
  return { ok: true };
}

// Types saved credentials (created earlier by fillNewPassword) into a login form and submits it.
// Refuses to run unless the page is on the credential's own site.
export function loginWithCredentials(expectedSite, username, password) {
  const $$ = (s, r = document) => { const o = [...r.querySelectorAll(s)]; for (const h of r.querySelectorAll('*')) if (h.shadowRoot) o.push(...$$(s, h.shadowRoot)); return o; }; const $1 = (s) => $$(s)[0] || null; // also inside open shadow roots (LinkedIn's Easy Apply)
  const host = location.hostname.toLowerCase();
  if (!(host === expectedSite || host.endsWith(`.${expectedSite}`))) return { ok: false, error: 'wrong-site' };
  const visible = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  const pass = [...$$('input[type="password"]')].find(visible);
  if (!pass) return { ok: false, error: 'no-password-field' };
  const scope = pass.form || pass.closest('form, [role="dialog"], main, body');
  const user = [...scope.querySelectorAll('input[type="email"], input[type="text"], input:not([type])')]
    .filter(visible)
    .find((el) => /mail|user|login|account|بريد|مستخدم/i.test(`${el.name} ${el.id} ${el.type} ${el.placeholder} ${el.autocomplete}`))
    || [...scope.querySelectorAll('input[type="email"], input[type="text"]')].filter(visible)[0];

  const set = (el, value) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };
  if (user) { user.focus(); set(user, username); }
  pass.focus();
  set(pass, password);

  const buttons = [...scope.querySelectorAll('button, input[type="submit"]')].filter(visible);
  const submit = buttons.find((b) => b.type === 'submit')
    || buttons.find((b) => /log ?in|sign ?in|continue|دخول|تسجيل/i.test(b.innerText || b.value));
  if (submit) submit.click();
  else if (pass.form) pass.form.requestSubmit();
  else return { ok: false, error: 'no-submit' };
  return { ok: true };
}

/** The simulator's pretend email: the 6-digit code shown in its inbox box. */
export function simulatorInboxCode() {
  return document.querySelector('.fl-inbox')?.innerText.match(/\b\d{6}\b/)?.[0] || null;
}

export function uploadFile(id, base64, fileName) {
  const $$ = (s, r = document) => { const o = [...r.querySelectorAll(s)]; for (const h of r.querySelectorAll('*')) if (h.shadowRoot) o.push(...$$(s, h.shadowRoot)); return o; }; const $1 = (s) => $$(s)[0] || null; // also inside open shadow roots (LinkedIn's Easy Apply)
  const el = $1(`[data-sja-file="${id}"]`);
  if (!el) return { ok: false, error: 'حقل الرفع اختفى' };
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const file = new File([bytes], fileName, { type: 'application/pdf' });
  const dt = new DataTransfer();
  dt.items.add(file);
  el.files = dt.files;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  return { ok: el.files.length > 0 };
}

// Gmail search results (optional "codes from Gmail"): the newest email in the window that carries a
// verification code. An open email is read in full; a code only in a row that isn't open gets opened.
// keys: words for the company / apply site. Only an email that names one of them is used, and never
// one that looks like a bank, government-login or account-security code (those are never typed into a
// job site, even when the employer's name is in them). Returns { code } / { open } / { signedOut } / {}.
export function readGmailCode(keys) {
  if (/accounts\.google\.com/.test(location.host)) return { signedOut: true };
  const WORD = /code|verification|verify|otp|passcode|one[- ]time|رمز|كود|التحقق/i;
  const PRIVATE = /\bbank\b|banking|بنك|مصرف|nafath|نفاذ|absher|أبشر|ابشر|tawakkalna|توكلنا|sadad|سداد|\bmada\b|مدى|stc ?pay|paypal|apple ?id|google account|microsoft account|transaction|purchase|payment|عملية شراء|عملية دفع|حوالة|تحويل|password reset|reset your password|إعادة تعيين كلمة المرور|2-step|two-step|التحقق بخطوتين/i;
  const pick = (t) => {
    const m = t.match(/(?:code|رمز|كود|otp|passcode|pin)[^0-9]{0,60}?(\d{4,8})(?!\d)/i) || t.match(/(?<!\d)(\d{4,8})(?!\d)[^0-9]{0,40}(?:is your|هو رمز|رمز التحقق)/i);
    return m ? m[1] : '';
  };
  const norm = (x) => String(x || '').toLowerCase();
  const related = (t) => keys.some((k) => k && norm(t).includes(norm(k)));
  const open = [...document.querySelectorAll('.a3s')].filter((e) => e.getClientRects().length).map((e) => e.innerText).join('\n');
  if (open) {
    const head = document.querySelector('h2.hP')?.innerText || '';
    const from = [...document.querySelectorAll('.gD[email]')].map((e) => e.getAttribute('email')).join(' ');
    const all = `${head} ${open} ${from}`;
    const code = WORD.test(head + open) && related(all) && !PRIVATE.test(all) ? pick(head + ' ' + open) : '';
    return code ? { code, related: true } : { none: true };
  }
  const rows = [...document.querySelectorAll('tr.zA')].filter((r) => r.getClientRects().length && WORD.test(r.innerText || ''));
  if (!rows.length) return {};
  const scored = rows.map((r) => ({ r, text: (r.innerText || '') + ' ' + [...r.querySelectorAll('[email]')].map((e) => e.getAttribute('email')).join(' ') }));
  // Only an email from this employer / site — never "the only code there" (it could be a bank's).
  const best = scored.find((x) => related(x.text) && !PRIVATE.test(x.text));
  if (!best) return {};
  const code = pick(best.text);
  if (code) return { code, related: related(best.text) };
  best.r.click(); // the code isn't in the preview: open it, read it next time
  return { open: true };
}

// Put a verification code into the page: one box, or one digit per box. Typed like a person (the
// page's own typing handlers run — code widgets often ignore a value that's just set), then checked.
export function typeCode(code) {
  const $$ = (q, r = document) => { const o = [...r.querySelectorAll(q)]; for (const h of r.querySelectorAll('*')) if (h.shadowRoot) o.push(...$$(q, h.shadowRoot)); return o; };
  const vis = (e) => e.getClientRects().length > 0 && !e.disabled && !e.readOnly;
  const all = $$('input').filter(vis).filter((i) => !/^(hidden|checkbox|radio|submit|button|password|email|file|search)$/.test(i.type));
  const label = (i) => [i.labels?.[0]?.innerText, i.getAttribute('aria-label'), i.placeholder, i.name, i.id, i.className, i.autocomplete].filter(Boolean).join(' ');
  const type = (i, text) => {
    i.focus();
    i.select?.();
    let ok = false;
    try { ok = document.execCommand('insertText', false, text); } catch { ok = false; }
    if (!ok || i.value !== text) { // no execCommand here: set it and send the key / input events by hand
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, text);
      for (const ch of text) {
        i.dispatchEvent(new KeyboardEvent('keydown', { key: ch, bubbles: true }));
        i.dispatchEvent(new KeyboardEvent('keyup', { key: ch, bubbles: true }));
      }
      i.dispatchEvent(new Event('input', { bubbles: true }));
    }
    i.dispatchEvent(new Event('change', { bubbles: true }));
  };
  // One box per digit: short boxes side by side (maxlength 1, or tiny ones), as many as the code or more.
  const boxes = all.filter((i) => i.maxLength === 1 || (i.getBoundingClientRect().width < 70 && /pin|otp|code|digit|verif|رمز/i.test(label(i))));
  if (boxes.length >= code.length) {
    boxes.slice(0, code.length).forEach((b, k) => type(b, code[k]));
    return boxes.slice(0, code.length).map((b) => b.value).join('') === code;
  }
  // One box: the one that is plainly for the code. "Postcode", "country code", "promo code" aren't.
  const NOT_IT = /country|post ?code|postal|zip|promo|coupon|discount|referral|voucher|dial|area code|بريدي|الدولة|خصم|ترويج|كوبون|قسيمة/i;
  const score = (i) => {
    const l = label(i);
    if (i.autocomplete === 'one-time-code') return 3;
    const strong = /verif|otp|one[- ]?time|passcode|التحقق|رمز التحقق|رمز التفعيل/i.test(l);
    if (strong) return 2;
    return /code|pin|رمز|كود/i.test(l) && !NOT_IT.test(l) ? 1 : 0;
  };
  const f = all.map((i) => ({ i, s: score(i) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s)[0]?.i;
  if (!f) return false;
  type(f, code);
  return f.value.split(' ').join('') === code;
}
