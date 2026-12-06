// Side panel UI: one Start button (autopilot) + collapsed manual tools.
import { getSettings, getProfile, getSearchProfile, getCachedAnalysis, getRunPlan } from '../lib/storage.js';
import { readJobPage } from '../content/adapters/generic.js';
import { buildResumePdf, resumeFileName } from '../lib/resume-pdf.js';
import { collectFormFields, applyFormFill } from '../content/form-fill.js';
import { appliedToday } from '../lib/applications.js';
import { createAutopilot } from './autopilot.js';
import { getCosts, formatCost, costParts } from '../lib/pricing.js';
import { catchErrors } from '../lib/debug-log.js';
import { startDevLoop } from './dev-loop.js';
import autoAnimate from '@formkit/auto-animate';
import { watchDevSwitch } from '../lib/dev-mode.js';

// The panel opened as a dev tab (Settings > افتح وضع التطوير): runs never send (DRY-RUN).
const DEV_MODE = new URLSearchParams(location.search).get('dev') === '1';

catchErrors('panel');

const $ = (id) => document.getElementById(id);

// Lists glide when a row is added, removed or moved (AutoAnimate, MIT). Off for reduced motion.
if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
  for (const id of ['activity', 'activity-done', 'results', 'setup', 'account-changes']) autoAnimate($(id), { duration: 260, easing: 'cubic-bezier(.2, .8, .2, 1)' });
}
const SITE_LABELS = { bayt: 'Bayt', jadarat: 'جدارات', linkedin: 'LinkedIn', company: 'موقع شركة', sandbox: 'المحاكي' };
const VERDICT_LABELS ={ apply: 'قدّم ✓', maybe: 'مناسبة مع فجوات — قدّم', skip: 'لا تقدّم' };

// "Dev mode on" badge: in the dev tab itself, and in the normal panel while the dev tab is open.
watchDevSwitch((on) => { $('dev-pill').hidden = !on; });
$('dev-pill').addEventListener('click', () => chrome.runtime.openOptionsPage());

const openResults = () => chrome.tabs.create({ url: chrome.runtime.getURL('results/results.html') });
$('btn-results').addEventListener('click', openResults);
$('btn-results-done').addEventListener('click', openResults);

$('open-options').addEventListener('click', (e) => {
  e.preventDefault();
  chrome.runtime.openOptionsPage();
});

function setStatus(text, isError = false) {
  $('status').textContent = text;
  $('status').className = `status${isError ? ' err' : ''}`;
}

// ---------- setup state ----------
async function refreshSetup() {
  const [settings, profile, search] = await Promise.all([getSettings(), getProfile(), getSearchProfile()]);
  const items = [
    { ok: settings.engine === 'gemini' ? !!settings.geminiKey : settings.engine === 'custom' ? !!settings.customModel : !!settings.apiKey || settings.engine === 'local', text: { gemini: 'مفتاح Gemini (مجاني)', local: 'النموذج المدمج (مجاني)', custom: settings.customLabel || 'الـ API حقك' }[settings.engine] || 'مفتاح Claude API' },
    { ok: !!profile, text: 'سيرتك وبياناتك' },
    { ok: !!search, text: 'ملف البحث' },
  ];
  const ready = items.every((i) => i.ok);
  const list = $('setup');
  list.replaceChildren();
  for (const i of items) {
    const li = document.createElement('li');
    li.className = i.ok ? 'ok' : '';
    const mark = document.createElement('span');
    mark.className = 'mark';
    mark.textContent = i.ok ? '✓' : '';
    const a = document.createElement('a');
    a.href = '#';
    a.textContent = i.text;
    a.addEventListener('click', (e) => { e.preventDefault(); chrome.runtime.openOptionsPage(); });
    li.append(mark, a);
    list.append(li);
  }
  list.hidden = ready;
  $('btn-start').disabled = !ready;
  $('btn-profiles').disabled = !ready;
  $('btn-here').disabled = !ready;
  const canThink = settings.engine === 'gemini' ? !!settings.geminiKey : settings.engine === 'custom' ? !!settings.customModel : !!settings.apiKey || settings.engine === 'local';
  $('btn-analyze').disabled = !canThink || !profile;
  $('btn-fill').disabled = !canThink || !profile;
  const plan = await getRunPlan();
  const on = plan.sites.filter((s) => s.enabled && s.quota > 0);
  $('plan-line').textContent = on.map((s) => `${s.name || SITE_LABELS[s.id] || s.id} ${s.quota}`).join(' · ')
    + (plan.companySites !== false ? ' · + مواقع الشركات' : '') + ` — المجموع ${on.reduce((a, s) => a + s.quota, 0)}`;
  const done = await appliedToday();
  setNum('today-num', done);
  // Test page: the last test's scoreboard, or each site of the plan at 0 of its target.
  if (DEV_MODE) {
    const { devScores } = await chrome.storage.local.get('devScores');
    renderScores(devScores?.sites?.length ? devScores.sites
      : on.map((x) => ({ id: x.id, name: x.name || SITE_LABELS[x.id] || x.id, target: x.id === 'linkedin' ? 6 : 3, ok: 0, helped: 0, failed: 0, why: [] })), devScores ? 'last' : 'new');
  }
}

// ---------- test page scoreboard ----------
// One row per site: "3 من 3" (reached the send step on its own), plus how many needed the user and why others failed.
function renderScores(sites, when = 'live') {
  if (!DEV_MODE) return;
  for (const id of ['scores-idle', 'scores-run', 'scores-done']) {
    const box = $(id);
    box.hidden = !sites.length;
    box.querySelector('.score-list').replaceChildren(...sites.map((x) => {
      const tries = x.ok + x.helped + x.failed;
      const state = x.ok >= x.target ? 'pass' : tries >= 2 * x.target ? 'fail' : tries ? 'going' : 'idle';
      const li = el('li', `score ${state}`);
      const head = el('div', 'score-head');
      head.append(el('b', 'score-name', x.name), el('span', 'score-num', `${x.ok} من ${x.target}`));
      const bar = el('div', 'score-bar');
      for (let i = 0; i < x.target; i++) bar.append(el('i', i < x.ok ? 'ok' : i < x.ok + x.helped ? 'helped' : ''));
      const note = [
        state === 'pass' ? 'شغال ✓' : state === 'fail' ? (x.ok ? 'ما وصل للهدف' : 'ما عرف') : state === 'going' && when === 'live' ? 'يجرب…' : when === 'new' ? 'ما تجرّب بعد' : '',
        x.helped ? `${x.helped} بمساعدتك` : '',
        x.failed ? `فشل ${x.failed}${x.why?.length ? `: ${x.why[x.why.length - 1]}` : ''}` : '',
      ].filter(Boolean).join(' · ');
      li.append(head, bar, el('span', 'cap', note));
      return li;
    }));
  }
}

// ---------- current tab ----------
async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

// Show a cached analysis when switching to a job already analyzed.
let current = null; // cached analysis for the active tab (or null)

async function showCachedForActiveTab() {
  const tab = await activeTab();
  const cached = tab?.url?.startsWith('http') ? await getCachedAnalysis(tab.url) : null;
  current = cached;
  $('btn-tailor').disabled = !cached;
  if (cached) renderAnalysis(cached, { cached: true });
  else $('result').hidden = true;
  if (cached?.tailored) renderTailored(cached.tailored, { cached: true });
  else $('tailored').hidden = true;
}

chrome.tabs.onActivated.addListener(() => { setStatus(''); showCachedForActiveTab(); });
chrome.tabs.onUpdated.addListener((_id, info, tab) => {
  if (tab.active && info.url) { setStatus(''); showCachedForActiveTab(); }
});

// ---------- analyze ----------
// Optional host access, asked once. Pages are only read when the user clicks a button.
// <all_urls> (not just https://*/*): the screenshot the agent sees with (captureVisibleTab) requires it.
const SITE_ACCESS = { origins: ['<all_urls>'] };

async function analyze(force = false) {
  const btn = $('btn-analyze');

  // permissions.request must be the FIRST async call in the click handler,
  // otherwise Chrome drops the user gesture and refuses to show the prompt.
  let granted = false;
  try {
    granted = await chrome.permissions.request(SITE_ACCESS);
  } catch (err) {
    return setStatus(`ما قدرنا نطلب الإذن: ${err.message}`, true);
  }
  if (!granted) return setStatus('لازم توافق على إذن قراءة الصفحات عشان نحلل الوظيفة.', true);

  const tab = await activeTab();
  if (!tab?.url?.startsWith('https')) {
    return setStatus('افتح صفحة الوظيفة في التبويب الحالي أولاً.', true);
  }

  btn.disabled = true;
  setStatus('جاري قراءة الإعلان…');
  try {
    const [injection] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: readJobPage,
    });
    const job = injection?.result;
    if (!job) throw new Error('ما قدرنا نقرأ الصفحة.');

    setStatus('جاري التحليل… (ممكن ياخذ نص دقيقة)');
    const res = await chrome.runtime.sendMessage({ type: 'analyzeJob', job, force });
    if (!res?.ok) throw new Error(res?.error || 'خطأ غير معروف');
    renderAnalysis(res.analysis, { cached: res.cached, usage: res.usage });
    current = res.analysis;
    $('btn-tailor').disabled = false;
    if (!res.cached) $('tailored').hidden = true; // fresh analysis invalidates the old resume
    setStatus('');
  } catch (err) {
    setStatus(err.message, true);
  } finally {
    btn.disabled = false;
  }
}

$('btn-analyze').addEventListener('click', () => analyze(false));

// ---------- tailored resume ----------
function downloadPdf(tailored) {
  const { doc, overflow } = buildResumePdf(tailored.resume);
  doc.save(resumeFileName(tailored.resume, current?.job));
  return overflow;
}

async function tailor(force = false) {
  const btn = $('btn-tailor');
  let granted = false;
  try {
    granted = await chrome.permissions.request(SITE_ACCESS); // first await: keeps the user gesture
  } catch (err) {
    return setStatus(`ما قدرنا نطلب الإذن: ${err.message}`, true);
  }
  if (!granted) return setStatus('لازم توافق على إذن قراءة الصفحات.', true);

  const tab = await activeTab();
  btn.disabled = true;
  setStatus('جاري تفصيل السيرة… (ممكن ياخذ دقيقة)');
  try {
    const [injection] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: readJobPage });
    const job = injection?.result;
    if (!job) throw new Error('ما قدرنا نقرأ الصفحة.');
    const res = await chrome.runtime.sendMessage({ type: 'tailorResume', job, force });
    if (!res?.ok) throw new Error(res?.error || 'خطأ غير معروف');
    const overflow = downloadPdf(res);
    renderTailored(res, { cached: res.cached, usage: res.usage, overflow });
    setStatus('نزلت السيرة ✓ — شوفها في التنزيلات.');
  } catch (err) {
    setStatus(err.message, true);
  } finally {
    btn.disabled = false;
  }
}

$('btn-tailor').addEventListener('click', () => tailor(false));

function renderTailored(t, { cached = false, usage, overflow = false } = {}) {
  const box = $('tailored');
  box.replaceChildren();
  box.append(el('div', 'job-title', 'السيرة المفصّلة'));

  const { matched = [], missing = [], total = 0 } = t.coverage || {};
  box.append(el('p', null, `الكلمات المفتاحية في السيرة: ${matched.length} من ${total}`));
  if (matched.length || missing.length) {
    const chips = el('div', 'chips');
    matched.forEach((k) => chips.append(el('span', 'chip', k)));
    missing.forEach((k) => chips.append(el('span', 'chip missing', k)));
    box.append(chips);
    if (missing.length) {
      box.append(el('p', 'job-meta', 'الكلمات المشطوبة مو موجودة في ملفك، فما أضفناها. لو عندك فعلاً هذي المهارة، أضفها في الإعدادات.'));
    }
  }

  const warnings = [...(t.warnings || [])];
  if (overflow) warnings.push('السيرة أطول من صفحة حتى بعد التصغير — اختصر بعض الإنجازات في ملفك.');
  if (warnings.length) {
    const ul = el('ul');
    warnings.forEach((w) => ul.append(el('li', 'warn', w)));
    box.append(el('h3', null, 'تنبيهات'), ul);
  }

  const actions = el('div', 'actions');
  const again = el('button', 'link', 'نزّل مرة ثانية');
  again.addEventListener('click', () => downloadPdf(t));
  const redo = el('button', 'link', 'أعد التفصيل');
  redo.addEventListener('click', () => tailor(true));
  actions.append(again, redo);
  box.append(actions);

  const info = cached ? 'نسخة محفوظة' : usage ? `توكنز: ${usage.input_tokens} دخول / ${usage.output_tokens} خروج` : '';
  if (info) box.append(el('div', 'meta', info));
  box.hidden = false;
}

// ---------- render ----------
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function list(title, items) {
  if (!items?.length) return [];
  const ul = el('ul');
  items.forEach((t) => ul.append(el('li', null, t)));
  return [el('h3', null, title), ul];
}

function renderAnalysis(a, { cached = false, usage } = {}) {
  const box = $('result');
  box.replaceChildren();

  const meta = [a.job?.company, a.job?.location].filter(Boolean).join(' · ');
  box.append(el('div', 'job-title', a.job?.title || 'وظيفة'));
  if (meta) box.append(el('div', 'job-meta', meta));

  const row = el('div', 'score-row');
  row.append(el('span', `score ${a.verdict}`, `${a.score}%`), el('span', `verdict ${a.verdict}`, VERDICT_LABELS[a.verdict]));
  box.append(row);
  if (a.summary) box.append(el('p', null, a.summary));

  box.append(
    ...list('ليش تناسبك', a.reasons_for),
    ...list('ليش ممكن ما تناسبك', a.reasons_against),
    ...list('متطلبات ناقصة', a.missing_requirements),
  );

  if (a.keywords?.length) {
    const chips = el('div', 'chips');
    a.keywords.forEach((k) => chips.append(el('span', 'chip', k)));
    box.append(el('h3', null, 'كلمات الإعلان المفتاحية'), chips);
  }

  const foot = el('div', 'meta');
  const info = cached
    ? 'نتيجة محفوظة'
    : usage ? `توكنز: ${usage.input_tokens} دخول / ${usage.output_tokens} خروج` : '';
  foot.append(el('span', null, info));
  const again = el('button', 'link', 'أعد التحليل');
  again.addEventListener('click', () => analyze(true));
  foot.append(again);
  box.append(foot);

  box.hidden = false;
}

// ---------- smart form fill ----------
function fieldName(f) {
  if (f.kind === 'checkbox' || f.kind === 'radio') return [f.group, f.label].filter(Boolean).join(' ← ');
  return f.label || f.id;
}
function showValue(f, v) {
  if (f.kind === 'checkbox' || f.kind === 'radio') return v === 'true' || v === true ? '✓ محدد' : '✗ غير محدد';
  return v || '(فاضي)';
}

async function fill() {
  const btn = $('btn-fill');
  let granted = false;
  try {
    granted = await chrome.permissions.request(SITE_ACCESS); // first await: keeps the user gesture
  } catch (err) {
    return setStatus(`ما قدرنا نطلب الإذن: ${err.message}`, true);
  }
  if (!granted) return setStatus('لازم توافق على إذن قراءة الصفحات.', true);

  const tab = await activeTab();
  if (!tab?.url?.startsWith('https')) return setStatus('افتح صفحة النموذج أولاً.', true);
  btn.disabled = true;
  setStatus('جاري قراءة النموذج…');
  try {
    const [injection] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: collectFormFields });
    const form = injection?.result;
    if (!form?.fields?.length) throw new Error('ما لقينا حقول نموذج في الصفحة.');
    setStatus(`لقينا ${form.fields.length} حقل — جاري تجهيز القيم من ملفك…`);
    const res = await chrome.runtime.sendMessage({ type: 'planFormFill', form });
    if (!res?.ok) throw new Error(res?.error || 'خطأ غير معروف');
    renderFillPlan(tab.id, res);
    setStatus(res.changes.length ? 'راجع التغييرات تحت واضغط "طبّق".' : 'كل الحقول اللي نقدر نعبيها صحيحة أصلاً ✓');
  } catch (err) {
    setStatus(err.message, true);
  } finally {
    btn.disabled = false;
  }
}

$('btn-fill').addEventListener('click', fill);

function renderFillPlan(tabId, plan) {
  const box = $('fill');
  box.replaceChildren();
  box.append(el('div', 'job-title', 'تعبئة النموذج'));

  const rows = [];
  for (const c of plan.changes) {
    const row = el('label', 'change');
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = true;
    const isFix = c.field.kind !== 'checkbox' && c.field.kind !== 'radio' && c.field.value;
    const vals = el('span', 'vals');
    if (isFix || c.field.kind === 'checkbox' || c.field.kind === 'radio') {
      const old = c.field.kind === 'checkbox' || c.field.kind === 'radio' ? c.field.checked : c.field.value;
      vals.append(el('span', 'old', showValue(c.field, old)), ' ← ');
    }
    vals.append(el('span', null, showValue(c.field, c.value)));
    row.append(cb, el('span', 'lbl', fieldName(c.field)), vals, el('span', 'src', c.source));
    rows.push({ cb, change: c, row });
    box.append(row);
  }

  if (plan.needsUser.length) {
    const ul = el('ul');
    plan.needsUser.forEach((n) => ul.append(el('li', 'warn', `${fieldName(n.field)}: ${n.why}`)));
    box.append(el('h3', null, 'عبّها أنت'), ul);
  }

  if (rows.length) {
    const apply = el('button', null, 'طبّق المحدد');
    apply.style.marginTop = '10px';
    apply.addEventListener('click', async () => {
      const selected = rows.filter((r) => r.cb.checked);
      if (!selected.length) return;
      apply.disabled = true;
      setStatus('جاري التعبئة…');
      try {
        const changes = selected.map((r) => ({ id: r.change.id, kind: r.change.field.kind, value: r.change.value }));
        const [injection] = await chrome.scripting.executeScript({ target: { tabId }, func: applyFormFill, args: [changes] });
        const results = injection?.result || [];
        const byId = new Map(results.map((r) => [r.id, r]));
        let ok = 0;
        for (const r of selected) {
          const result = byId.get(r.change.id);
          const mark = el('span', result?.ok ? 'src ok' : 'src bad', result?.ok ? '✓ تعبّى' : `✗ ${result?.error || 'ما تعبّى'}`);
          r.row.append(mark);
          if (result?.ok) ok++;
        }
        setStatus(`تعبّى ${ok} من ${selected.length}. الحقول المعبّاة عليها إطار أخضر — راجع الصفحة واضغط حفظ/التالي بنفسك.`);
      } catch (err) {
        setStatus(err.message, true);
        apply.disabled = false;
      }
    });
    box.append(apply);
  }

  const u = plan.usage;
  if (u) box.append(el('div', 'meta', `توكنز: ${u.input_tokens} دخول / ${u.output_tokens} خروج`));
  box.hidden = false;
}

// ---------- autopilot UI ----------
const views = { idle: $('view-idle'), run: $('view-run'), done: $('view-done') };
// Switching screens (start -> running -> done) cross-fades with the browser's View Transitions.
function show(view) {
  const swap = () => { for (const [k, v] of Object.entries(views)) v.hidden = k !== view; };
  if (views[view]?.hidden && document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) document.startViewTransition(swap);
  else swap();
}

// Alert: a soft two-note chime, repeated while we wait, plus a "!" on the toolbar icon.
let audioCtx = null;
let chimeTimer = null;
function chime() {
  if (!audioCtx) return;
  const now = audioCtx.currentTime;
  [[880, 0], [660, 0.22]].forEach(([freq, at]) => {
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, now + at);
    gain.gain.exponentialRampToValueAtTime(0.35, now + at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + at + 0.45);
    osc.connect(gain).connect(audioCtx.destination);
    osc.start(now + at);
    osc.stop(now + at + 0.5);
  });
}
function startAlert(message) {
  // Sound only (repeats until the user acts) + a "!" on the toolbar icon — no Windows notification.
  chime();
  clearInterval(chimeTimer);
  chimeTimer = setInterval(chime, 12000);
  chrome.action.setBadgeBackgroundColor({ color: '#FFD919' });
  chrome.action.setBadgeText({ text: '!' });
}
function stopAlert() {
  clearInterval(chimeTimer);
  chimeTimer = null;
  chrome.action.setBadgeText({ text: '' });
}

const TAGS = { applied: 'قدّمت', review: 'راجعها', skipped: 'تخطيت', error: 'خطأ', step: 'خطوة' };
function addActivity(kind, text, url) {
  if (kind === 'step') return; // step chatter stays out of the list
  for (const listId of ['activity', 'activity-done']) {
    // Row card: time badge · text · status pill (pattern from the Dribbble "Events" list).
    const li = el('li', kind);
    li.append(el('span', 'when', new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })));
    if (url) {
      const a = el('a', 'what', text);
      a.href = url;
      a.target = '_blank';
      li.append(a);
    } else li.append(el('span', 'what', text));
    li.append(el('span', 'tag', TAGS[kind] || kind));
    $(listId).prepend(li);
    while ($(listId).children.length > 60) $(listId).lastChild.remove();
  }
}

// Built-in model download/load progress (first run downloads it once): shown on the running step.
chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.target === 'ui' && msg.type === 'engineStatus') { $('phase').textContent = msg.text; return; }
  if (msg?.target !== 'ui' || msg.type !== 'localProgress') return;
  const note = document.querySelector('.steps li.active .note');
  if (!note) return;
  const pct = Math.round((msg.value || 0) * 100);
  const text = String(msg.text || '');
  note.textContent = /fetch|download/i.test(text) && !/loading/i.test(text) ? `تنزيل النموذج المدمج ${pct}% (مرة وحدة بس)`
    : pct > 0 && pct < 100 ? `تجهيز النموذج ${pct}%` : text.split(' - ')[0].slice(0, 60);
});

function setStep(key, state, note) {
  const li = document.querySelector(`.steps li[data-step="${key}"]`);
  if (!li) return;
  li.className = state;
  li.querySelector('.note').textContent = note || '';
}

// Suggested fixes to the user's account on a site: one checkbox per change, all ticked by default.
function renderAccountReview(e) {
  $('account-title').textContent = `حسابك في ${e.site}`;
  const list = $('account-changes');
  list.replaceChildren();
  for (const c of e.changes) {
    const li = el('li');
    const label = el('label');
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = true;
    box.value = c.id;
    const text = el('span');
    text.append(el('b', null, `${c.label}: `), document.createTextNode(`${c.current || 'فاضي'} ← ${c.value}`));
    if (c.source) text.append(el('small', null, c.source));
    label.append(box, text);
    li.append(label);
    list.append(li);
  }
  list.hidden = !e.changes.length;
  $('btn-account-ok').hidden = !e.changes.length;
  $('btn-account-no').textContent = e.changes.length ? 'لا، خلّه زي ما هو' : 'تمام، كمّل';
  $('account-missing-list').replaceChildren(...e.missing.map((m) => el('li', null, `${m.label} — ${m.why}`)));
  $('account-missing').hidden = !e.missing.length;
  $('account').hidden = false;
  startAlert(`اقتراحات لتعديل حسابك في ${e.site}`);
}

// ---------- motion helpers ----------
// Restart a CSS animation class (removing and re-adding alone doesn't replay it).
function replay(node, cls) {
  node.classList.remove(cls);
  void node.offsetWidth; // reflow
  node.classList.add(cls);
}
// Numbers count up to their new value, then bump.
const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
function setNum(id, value) {
  const node = $(id);
  const from = Number(node.textContent) || 0;
  if (from === value) return;
  if (reduceMotion() || value < from) { node.textContent = value; return; }
  const start = performance.now();
  const dur = Math.min(600, 120 * (value - from) + 200);
  const tick = (now) => {
    const t = Math.min(1, (now - start) / dur);
    node.textContent = Math.round(from + (value - from) * (1 - (1 - t) ** 3));
    if (t < 1) requestAnimationFrame(tick); else replay(node, 'bump');
  };
  requestAnimationFrame(tick);
}
function confetti(count = 14) {
  const box = $('confetti');
  box.replaceChildren(...Array.from({ length: count }, (_, i) => {
    const piece = document.createElement('i');
    const angle = (Math.PI * 2 * i) / count + Math.random() * 0.4;
    const dist = 70 + Math.random() * 60;
    piece.style.setProperty('--x', `${Math.cos(angle) * dist}px`);
    piece.style.setProperty('--y', `${Math.sin(angle) * dist * 0.8 + 30}px`);
    piece.style.setProperty('--r', `${Math.round(Math.random() * 360)}deg`);
    return piece;
  }));
}

// ---------- live Claude cost (recorded by the service worker on every API reply) ----------
let runBase = null; // total at the start of the current run
let lastApplied = 0;
async function renderCost() {
  const c = await getCosts();
  $('cost-idle').hidden = !c.calls;
  for (const [key, usd] of [['today', c.today], ['total', c.total]]) {
    const p = costParts(usd || 0);
    $(`cost-${key}-usd`).textContent = p.usd;
    $(`cost-${key}-sar`).textContent = p.sar;
  }
  if (runBase != null) {
    const run = Math.max(0, c.total - runBase);
    const text = formatCost(run);
    if ($('cost-run').textContent !== text) { $('cost-run').textContent = text; replay($('cost-run'), 'tick'); }
    $('cost-per').textContent = lastApplied ? `· ${formatCost(run / lastApplied)} لكل تقديم` : '';
  }
}
chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes.costs) renderCost(); });
renderCost();

const autopilot = createAutopilot((e) => {
  switch (e.type) {
    case 'started':
      lastApplied = 0;
      getCosts().then((c) => { runBase = c.total; renderCost(); });
      $('activity').replaceChildren();
      $('activity-done').replaceChildren();
      $('job').hidden = true;
      $('btn-stop').disabled = false;
      document.body.classList.add('running');
      show('run');
      break;
    case 'phase': $('phase').textContent = e.text; break;
    case 'job':
      $('job').hidden = false;
      replay($('job'), 'enter');
      $('job-title').textContent = e.job.title;
      $('job-company').textContent = e.job.company;
      // Company avatar: first letter on a colour picked from the name (stable per company).
      {
        const name = (e.job.company || e.job.title || '؟').trim();
        const hue = [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
        $('job-avatar').textContent = name.replace(/^(شركة|مؤسسة|مجموعة|the)\s+/i, '').charAt(0).toUpperCase() || '؟';
        $('job-avatar').style.setProperty('--hue', hue);
        replay($('job-avatar'), 'pop-in');
      }
      document.querySelectorAll('.steps li').forEach((li) => { li.className = ''; li.querySelector('.note').textContent = ''; });
      break;
    case 'step': setStep(e.key, e.state, e.note); break;
    case 'scores': renderScores(e.sites); break;
    case 'counts':
      setNum('c-applied', e.applied);
      lastApplied = e.applied;
      renderCost();
      setNum('c-skipped', e.skipped);
      break;
    case 'log': addActivity(e.kind, e.text, e.url); break;
    case 'needs_user':
      $('needs-msg').textContent = e.message;
      $('needs').hidden = false;
      startAlert(e.message);
      break;
    case 'resumed':
      $('needs').hidden = true;
      stopAlert();
      break;
    case 'choice':
      $('choice-msg').textContent = e.message;
      $('choice-actions').replaceChildren(...e.options.map((o, i) => {
        const b = el('button', i === 0 ? 'primary' : 'ghost', o.label);
        b.addEventListener('click', () => autopilot.choose(o.id));
        return b;
      }));
      $('choice').hidden = false;
      startAlert(e.message);
      break;
    case 'choice_done':
      $('choice').hidden = true;
      stopAlert();
      break;
    case 'account_review': renderAccountReview(e); break;
    case 'account_review_done':
      $('account').hidden = true;
      stopAlert();
      break;
    case 'finished':
      stopAlert();
      document.body.classList.remove('running');
      if (e.counts.applied) confetti(); else $('confetti').replaceChildren();
      $('needs').hidden = true;
      $('done-reason').textContent = e.reason;
      $('done-counts').textContent = `قدّمت ${e.counts.applied} · تخطيت ${e.counts.skipped}`;
      getCosts().then((c) => {
        const run = runBase == null ? 0 : Math.max(0, c.total - runBase);
        $('done-cost').textContent = `تكلفة النموذج في هالتشغيلة: ${formatCost(run)}${e.counts.applied ? ` (${formatCost(run / e.counts.applied)} لكل تقديم)` : ''}`;
        runBase = null;
      });
      $('results').replaceChildren();
      if (!e.results?.length) $('results').append(el('li', null, 'ولا تقديم في هذي التشغيلة.'));
      for (const r of e.results || []) {
        const li = el('li', 'applied');
        li.append(el('span', 'tag', SITE_LABELS[r.site] || r.siteName || r.site));
        const a = el('a', null, `${r.title} — ${r.company}${r.score != null ? ` (${r.score}%)` : ''}`);
        a.href = r.url || '#';
        a.target = '_blank';
        li.append(a);
        if (r.cv?.base64) {
          // The tailored CV that was sent with this application.
          const bytes = Uint8Array.from(atob(r.cv.base64), (c) => c.charCodeAt(0));
          const cv = el('a', 'cv-link', 'السيرة 📄');
          cv.href = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
          cv.target = '_blank';
          cv.title = r.cv.name;
          li.append(' ', cv);
        }
        $('results').append(li);
      }
      show('done');
      refreshSetup();
      break;
    default: break;
  }
});

async function startAutopilot(mode = 'apply') {
  // The click is our user gesture: ask for site access and unlock audio now.
  let granted = false;
  try { granted = await chrome.permissions.request(SITE_ACCESS); } catch { granted = false; }
  if (!granted) { $('today').textContent = 'لازم توافق على إذن قراءة الصفحات عشان نبدأ.'; return; }
  audioCtx = audioCtx || new AudioContext();
  // "Continue here": the tab the user is looking at right now (asked after the permission, which needs the click).
  let tabId;
  if (mode === 'here') {
    [{ id: tabId } = {}] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tabId) return;
  }
  autopilot.start({ mode, tabId, dry: DEV_MODE }); // dev tab: real sites, stops before the final send
}

$('btn-start').addEventListener('click', () => startAutopilot('apply'));
$('btn-again').addEventListener('click', () => startAutopilot('apply'));
$('btn-profiles').addEventListener('click', () => startAutopilot('profiles'));
$('btn-here').addEventListener('click', () => startAutopilot('here'));
$('btn-stop').addEventListener('click', () => { $('btn-stop').disabled = true; autopilot.stop(); });
$('btn-resume').addEventListener('click', () => autopilot.resume());
$('btn-skip').addEventListener('click', () => autopilot.skip());
$('btn-account-ok').addEventListener('click', () => {
  const ids = [...$('account-changes').querySelectorAll('input:checked')].map((b) => b.value);
  autopilot.approveAccount(ids);
});
$('btn-account-no').addEventListener('click', () => autopilot.rejectAccount());
window.addEventListener('beforeunload', stopAlert);

// ---------- boot ----------
refreshSetup();
// Developer: self-debugging loop (only in a tab opened with ?dev=1 and the debug bridge on).
// The simulator test needs no site permission and no click.
startDevLoop(autopilot, (opts) => { audioCtx = audioCtx || new AudioContext(); autopilot.start(opts); });
showCachedForActiveTab();
chrome.storage.onChanged.addListener((changes) => {
  if (changes.settings || changes.profile || changes.searchProfile || changes.applications || changes.runPlan) refreshSetup();
});
show('idle');
