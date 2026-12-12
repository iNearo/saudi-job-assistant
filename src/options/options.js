// Options page: API key, resume upload + extraction, profile review/edit.
import { watchDevTab, openDevMode, closeDevMode } from '../lib/dev-mode.js';
import {
  getSettings, saveSettings, getProfile, saveProfile, getSearchProfile, saveSearchProfile, MODELS,
  getRunPlan, saveRunPlan, getDocs, saveDoc, getOriginalCv, saveOriginalCv, makeCustomSite, DEFAULT_RUN_PLAN, SITE_PRESETS,
} from '../lib/storage.js';
import {
  emptyProfile, emptyExperience, emptyEducation, emptyCertification, emptySearchProfile,
  EXPERIENCE_FIELDS, EDUCATION_FIELDS, CERTIFICATION_FIELDS, ADDRESS_FIELDS, SENIORITY_LEVELS,
  DEFAULT_DAILY_LIMIT,
} from '../lib/profile-schema.js';
import { LOCAL_MODELS, localModelId } from '../lib/local-model.js';
import { detectProvider } from '../lib/openai-compat.js';
import { pdfToText } from '../lib/pdf-text.js';
import { analyzeCv } from '../lib/cv-ats.js';
import { exportBackup, validateBackup, restoreBackup, undoInfo, undoRestore } from '../lib/backup.js';
import { countInputs, allInputs, clearInputs } from '../lib/training-store.js';
import { getCosts, resetCosts, formatCost } from '../lib/pricing.js';
import { bridgeAlive } from '../lib/debug-log.js';
import { listCredentialSites, getCredential } from '../lib/vault.js';

const $ = (id) => document.getElementById(id);
const MAX_PDF_MB = 20;

const LABELS = {
  fullNameEn: 'الاسم (إنجليزي)', fullNameAr: 'الاسم (عربي)', email: 'البريد الإلكتروني',
  phone: 'الجوال', linkedinUrl: 'رابط LinkedIn', nationality: 'الجنسية',
  headline: 'التخصص / المسمى الوظيفي', summary: 'نبذة مختصرة',
  currentSalary: 'الراتب الحالي (ريال)', expectedSalary: 'الراتب المتوقع (ريال)',
  noticePeriodDays: 'فترة الإشعار (أيام)',
  buildingNo: 'رقم المبنى', street: 'الشارع', district: 'الحي', city: 'المدينة',
  postalCode: 'الرمز البريدي', additionalNo: 'الرقم الإضافي', unitNo: 'رقم الوحدة',
  title: 'المسمى', company: 'الشركة', location: 'المدينة', start: 'من', end: 'إلى',
  degree: 'الدرجة', field: 'التخصص', institution: 'الجامعة / الجهة',
  graduationYear: 'سنة التخرج', gpa: 'المعدل',
  name: 'الشهادة', issuer: 'الجهة المانحة', year: 'السنة',
};
// Fields typed in Latin script → left-to-right inputs.
const LTR = new Set(['fullNameEn', 'email', 'phone', 'linkedinUrl', 'currentSalary',
  'expectedSalary', 'noticePeriodDays', 'buildingNo', 'postalCode', 'additionalNo', 'unitNo', 'gpa',
  'graduationYear', 'year']);

let profile = emptyProfile();

// ---------- status helper ----------
function setStatus(el, text, kind = '') {
  el.textContent = text;
  el.className = `status ${kind}`;
}

async function send(msg) {
  const res = await chrome.runtime.sendMessage(msg);
  if (!res?.ok) throw new Error(res?.error || 'خطأ غير معروف');
  return res;
}

// ---------- 1. settings ----------
const modelChoice = () => ($('model').value === 'auto'
  ? { model: 'claude-opus-5-5', autoRoute: true }
  : { model: $('model').value, autoRoute: false });

async function initSettings() {
  const s = await getSettings();
  const select = $('model');
  // "Auto" = every step on the model it needs (Opus is the ceiling); a named model = that model for everything.
  const auto = s.autoRoute !== false;
  select.add(new Option('تلقائي (Auto) — كل خطوة بالنموذج اللي تحتاجه · مستحسن', 'auto', false, auto));
  for (const m of MODELS) select.add(new Option(m.label, m.id, false, !auto && m.id === s.model));
  const showAutoHint = () => { $('auto-hint').hidden = select.value !== 'auto'; };
  showAutoHint();
  select.addEventListener('change', async () => { showAutoHint(); await saveSettings(modelChoice()); });
  $('api-key').value = s.apiKey;
  $('fast-mode').checked = s.fastMode === true;
  $('fast-mode').addEventListener('change', () => saveSettings({ fastMode: $('fast-mode').checked }));

  // Debug bridge (local log for Claude Code): needs permission for 127.0.0.1 and the server running.
  const debugStatus = async () => {
    if (!$('debug-bridge').checked) return setStatus($('debug-status'), '');
    const alive = await bridgeAlive();
    setStatus($('debug-status'), alive ? 'شغّال ✓ — Claude Code يتابع (debug/log.jsonl)' : 'وضع التطوير شغّال بس البرنامج مو شغّال — شغّل npm run debug', alive ? 'ok' : 'err');
  };
  $('debug-bridge').checked = !!s.debugBridge;
  debugStatus();
  $('debug-bridge').addEventListener('change', async () => {
    const on = $('debug-bridge').checked;
    if (on) {
      let ok = false;
      try { ok = await chrome.permissions.request({ origins: ['http://127.0.0.1/*'] }); } catch { ok = false; }
      if (!ok) { $('debug-bridge').checked = false; return setStatus($('debug-status'), 'لازم توافق على الإذن عشان يشتغل وضع التطوير.', 'err'); }
    }
    await saveSettings({ debugBridge: on });
    debugStatus();
  });

  // Verification codes from Gmail: off by default; turning it on asks Chrome for access to mail.google.com.
  $('gmail-codes').checked = !!s.gmailCodes;
  $('gmail-codes').addEventListener('change', async () => {
    const on = $('gmail-codes').checked;
    if (on) {
      let ok = false;
      try { ok = await chrome.permissions.request({ origins: ['https://mail.google.com/*'] }); } catch { ok = false; }
      if (!ok) { $('gmail-codes').checked = false; return setStatus($('gmail-status'), 'لازم توافق على الإذن عشان نقدر نقرا الرمز من Gmail.', 'err'); }
    }
    await saveSettings({ gmailCodes: on });
    setStatus($('gmail-status'), on ? 'شغّال ✓ — الرموز تنجاب من Gmail' : 'مطفي — بنطلب الرمز منك', on ? 'ok' : '');
  });

  $('open-dev').addEventListener('click', openDevMode);
  $('close-dev').addEventListener('click', closeDevMode);
  watchDevTab((on) => {
    $('dev-state').hidden = !on;
    $('close-dev').hidden = !on;
    $('open-dev').textContent = on ? 'روح لصفحة التجربة' : 'افتح صفحة التجربة';
  }, 1500);

  $('save-settings').addEventListener('click', async () => {
    await saveSettings({ apiKey: $('api-key').value.trim(), ...modelChoice(), fastMode: $('fast-mode').checked });
    setStatus($('settings-status'), 'تم الحفظ ✓', 'ok');
  });

  // Built-in model
  const localSel = $('local-model');
  for (const m of LOCAL_MODELS) localSel.add(new Option(m.label, m.id, false, m.id === localModelId(s.localModel)));
  const showSize = () => {
    const m = LOCAL_MODELS.find((x) => x.id === localSel.value);
    $('local-size').textContent = `الحجم المستخدم على جهازك: ${m ? m.label.split('(')[0].trim() : '—'} — نختاره تلقائياً.`;
  };
  showSize();
  // Two choices: an API (provider: Gemini / Claude / any other) or the built-in model.
  $('engine-kind').value = s.engine === 'local' ? 'local' : 'api';
  $('engine').value = ['gemini', 'claude', 'custom'].includes(s.engine) ? s.engine : 'gemini';
  const showEngine = () => {
    const e = engineValue();
    $('api-box').hidden = e === 'local';
    $('gemini-box').hidden = e !== 'gemini';
    $('claude-box').hidden = e !== 'claude';
    $('custom-box').hidden = e !== 'custom';
    $('local-card').classList.toggle('engine-off', e !== 'local'); // a class: tabs and the wizard drive [hidden] on cards
  };
  showEngine();
  const onEngine = async () => { showEngine(); await saveSettings({ engine: engineValue() }); };
  $('engine-kind').addEventListener('change', onEngine);
  $('engine').addEventListener('change', onEngine);
  // Bring your own API: paste a link (and key), we recognise the provider and list its models.
  $('custom-url').value = s.customUrl || '';
  $('custom-key').value = s.customKey || '';
  $('custom-model').value = s.customModel || '';
  if (s.customLabel) setStatus($('custom-status'), `محفوظ: ${s.customLabel}`, 'ok');
  $('custom-detect').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const url = $('custom-url').value.trim();
    const key = $('custom-key').value.trim();
    let found;
    try { found = detectProvider(url, key); } catch (err) { setStatus($('custom-status'), err.message, 'err'); return; }
    if (found.kind === 'custom') {
      // Chrome asks the user once to allow this address (must be the first await of the click).
      const origin = `${new URL(found.baseUrl).origin}/*`;
      let granted = false;
      try { granted = await chrome.permissions.request({ origins: [origin] }); } catch { granted = false; }
      if (!granted) { setStatus($('custom-status'), 'لازم تسمح للإضافة توصل لهذا الرابط.', 'err'); return; }
    }
    btn.disabled = true;
    setStatus($('custom-status'), 'نتعرّف عليه…');
    try {
      if (found.kind === 'claude') {
        await saveSettings({ engine: 'claude', apiKey: key || s.apiKey });
        $('api-key').value = key || $('api-key').value;
        $('engine-kind').value = 'api'; $('engine').value = 'claude'; showEngine();
        setStatus($('settings-status'), 'هذا رابط Claude — حطيت المفتاح في خانة Claude ✓', 'ok');
        return;
      }
      if (found.kind === 'gemini') {
        await saveSettings({ engine: 'gemini', geminiKey: key || s.geminiKey });
        $('gemini-key').value = key || $('gemini-key').value;
        $('engine-kind').value = 'api'; $('engine').value = 'gemini'; showEngine();
        setStatus($('gemini-status'), 'هذا Gemini — حطيت المفتاح في خانته ✓', 'ok');
        return;
      }
      const r = await send({ type: 'detectApi', url, key });
      await saveSettings({ engine: 'custom', customUrl: url, customKey: key, customBaseUrl: r.baseUrl, customLabel: r.label });
      const list = $('custom-models');
      list.replaceChildren(...(r.models || []).map((m) => new Option(m, m)));
      setStatus($('custom-status'), r.models?.length
        ? `تعرّفت: ${r.label} — فيه ${r.models.length} نموذج، اختر واحد تحت`
        : `تعرّفت: ${r.label} — اكتب اسم النموذج تحت`, 'ok');
      $('custom-model').focus();
    } catch (err) {
      setStatus($('custom-status'), err.message, 'err');
    } finally { btn.disabled = false; }
  });
  $('custom-model').addEventListener('change', () => saveSettings({ customModel: $('custom-model').value.trim() }));
  $('custom-test').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    await saveSettings({ customModel: $('custom-model').value.trim() });
    setStatus($('custom-test-status'), 'نجرّب…');
    try {
      const r = await send({ type: 'testCustom' });
      const right = /jeddah/i.test(r.data?.city || '') && r.data?.isEngineering === true;
      setStatus($('custom-test-status'), right ? 'يشتغل ✓' : 'رد بس الجواب غلط — جرّب نموذج أقوى', right ? 'ok' : 'err');
    } catch (err) {
      setStatus($('custom-test-status'), err.message, 'err');
    } finally { btn.disabled = false; }
  });

  $('gemini-key').value = s.geminiKey || '';
  $('get-gemini-key').addEventListener('click', () => {
    chrome.tabs.create({ url: 'https://aistudio.google.com/apikey' });
    setStatus($('gemini-status'), 'بعد ما تنسخ المفتاح، ارجع لهذي الصفحة والصقه.');
  });
  // Pasting a key is enough: it is cleaned up, saved and tested right away.
  const GEMINI_KEY = /AIza[0-9A-Za-z_-]{30,}/;
  let lastTestedKey = '';
  const testGeminiKey = async () => {
    const btn = $('test-gemini');
    btn.disabled = true;
    await saveSettings({ geminiKey: $('gemini-key').value.trim(), engine: 'gemini' });
    setStatus($('gemini-status'), 'نجرّب…');
    try {
      const r = await send({ type: 'testGemini' });
      const right = /jeddah/i.test(r.data?.city || '') && r.data?.isEngineering === true;
      setStatus($('gemini-status'), right ? 'يشتغل ✓' : 'اتصل بس الرد غريب — جرّب مرة ثانية', right ? 'ok' : 'err');
    } catch (err) {
      setStatus($('gemini-status'), err.message, 'err');
    } finally { btn.disabled = false; }
  };
  $('test-gemini').addEventListener('click', testGeminiKey);
  $('gemini-key').addEventListener('input', () => {
    const hit = $('gemini-key').value.match(GEMINI_KEY);
    if (!hit) return;
    if ($('gemini-key').value !== hit[0]) $('gemini-key').value = hit[0]; // pasted with spaces or extra text
    if (hit[0] !== lastTestedKey) { lastTestedKey = hit[0]; testGeminiKey(); }
  });
  $('gemini-key').addEventListener('change', () => saveSettings({ geminiKey: $('gemini-key').value.trim() }));
  localSel.addEventListener('change', () => saveSettings({ localModel: localSel.value }));
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.target === 'ui' && msg.type === 'localProgress') {
      const pct = Math.round((msg.value || 0) * 100);
      setStatus($('local-status'), `جاري التحميل ${pct}% — ${msg.text?.split(' - ')[0] || ''}`);
    }
  });
  $('test-local').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    setStatus($('local-status'), 'نجهّز النموذج… (أول مرة ياخذ وقت حسب الإنترنت)');
    try {
      const r = await send({ type: 'testLocal', modelId: localSel.value });
      const right = /jeddah/i.test(r.data?.city || '') && r.data?.isEngineering === true;
      // The device may have needed a smaller size: show and keep the one that actually ran.
      const used = LOCAL_MODELS.find((m) => m.id === r.modelId);
      if (r.modelId && r.modelId !== localSel.value) {
        localSel.value = r.modelId;
        await saveSettings({ localModel: r.modelId });
      }
      showSize();
      const size = used ? ` (${used.label.split('(')[0].trim()})` : '';
      setStatus($('local-status'), `${right ? 'شغال ✓' : 'اشتغل بس جوابه غلط ✗'}${size} — رد خلال ${(r.ms / 1000).toFixed(1)} ث: ${JSON.stringify(r.data)}`, right ? 'ok' : 'err');
    } catch (err) {
      setStatus($('local-status'), err.message, 'err');
    } finally {
      btn.disabled = false;
    }
  });

  // Live Claude cost
  const MODEL_NAMES = { 'claude-opus-5-5': 'Opus 5.5', 'claude-sonnet-5-5': 'Sonnet 5.5', 'claude-haiku-5-5': 'Haiku 5.5' };
  const renderCosts = async () => {
    const c = await getCosts();
    $('cost-today').textContent = formatCost(c.today);
    $('cost-total').textContent = formatCost(c.total);
    $('cost-calls').textContent = String(c.calls);
    $('cost-models').replaceChildren(...Object.entries(c.byModel).sort((a, b) => b[1] - a[1]).map(([m, usd]) => {
      const li = document.createElement('li');
      li.textContent = `${MODEL_NAMES[m] || m}: ${formatCost(usd)}`;
      return li;
    }));
  };
  renderCosts();
  chrome.storage.onChanged.addListener((ch, area) => { if (area === 'local' && ch.costs) renderCosts(); });
  $('cost-reset').addEventListener('click', async () => {
    if (!confirm('تصفّر عداد التكلفة؟ (ما يأثر على فاتورتك الفعلية)')) return;
    await resetCosts();
    renderCosts();
  });

  // Training inputs (anonymized, opt-in)
  const refreshCount = async () => {
    try { setStatus($('training-status'), `عندك ${await countInputs()} مثال`); } catch { /* storage unavailable */ }
  };
  $('share-lessons').checked = s.shareLessons !== false;
  $('share-lessons').addEventListener('change', () => saveSettings({ shareLessons: $('share-lessons').checked }));
  $('collect-training').checked = s.collectTraining === true;
  $('collect-training').addEventListener('change', () => saveSettings({ collectTraining: $('collect-training').checked }));
  refreshCount();
  $('export-training').addEventListener('click', async () => {
    const rows = await allInputs();
    if (!rows.length) return setStatus($('training-status'), 'ما فيه أمثلة للحين — فعّل الجمع وشغّل الإضافة.', 'err');
    const jsonl = rows.map(({ task, system, prompt, template, view, schema }) => JSON.stringify({ task, system, prompt, template, view, schema })).join('\n');
    const url = URL.createObjectURL(new Blob([jsonl], { type: 'application/x-ndjson' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `training-inputs-${new Date().toISOString().slice(0, 10)}.jsonl` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    setStatus($('training-status'), `صدّرت ${rows.length} مثال ✓`, 'ok');
  });
  $('clear-training').addEventListener('click', async () => {
    if (!confirm('تمسح كل أمثلة التدريب المحفوظة؟ ما تقدر ترجعها.')) return;
    await clearInputs();
    refreshCount();
  });

  $('test-connection').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    await saveSettings({ apiKey: $('api-key').value.trim(), ...modelChoice() });
    btn.disabled = true;
    setStatus($('settings-status'), 'جاري الاختبار…');
    try {
      await send({ type: 'testConnection' });
      setStatus($('settings-status'), 'الاتصال شغال ✓', 'ok');
    } catch (err) {
      setStatus($('settings-status'), err.message, 'err');
    } finally {
      btn.disabled = false;
    }
  });
}

// ---------- 2. resume extraction ----------
// Free mode (built-in model): read the PDF's text right here and send that along with the file.
async function fileMessage(file) {
  const s = await getSettings();
  const fileBase64 = await fileToBase64(file);
  // Claude and Gemini read the file itself; the built-in model and other APIs get the PDF's text.
  if (s.engine !== 'local' && s.engine !== 'custom') return { fileBase64, mediaType: file.type };
  if (file.type !== 'application/pdf') {
    throw new Error('بهذا المحرك نقرأ ملفات PDF بس — ارفعها PDF (الصور يقرأها Gemini أو Claude).');
  }
  const text = await pdfToText(await file.arrayBuffer());
  if (text.replace(/\s/g, '').length < 80) {
    throw new Error('الملف صورة ممسوحة بدون نص — ارفع نسخة PDF نصية (صدّرها من Word أو Google Docs).');
  }
  return { fileBase64, mediaType: file.type, text };
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

// Keep values the user already has (e.g. address from the certificate, salary typed
// by hand) when the new resume doesn't mention them.
function mergeProfile(old, fresh) {
  const out = { ...emptyProfile(), ...fresh };
  if (!old) return out;
  for (const [k, v] of Object.entries(old)) {
    if (k === 'nationalAddress') continue;
    const empty = out[k] == null || out[k] === '' || (Array.isArray(out[k]) && !out[k].length);
    if (empty && v) out[k] = v;
  }
  out.nationalAddress = { ...emptyProfile().nationalAddress };
  for (const k of Object.keys(out.nationalAddress)) {
    out.nationalAddress[k] = fresh.nationalAddress?.[k] || old.nationalAddress?.[k] || '';
  }
  return out;
}

// The search profile is built from the whole saved profile (CV + education documents), so it is
// regenerated whenever either changes. The user's daily limit survives.
async function refreshSearchProfile() {
  const gen = await send({ type: 'generateSearchProfile' });
  const old = await getSearchProfile();
  search = { ...emptySearchProfile(), ...gen.searchProfile, dailyLimit: old?.dailyLimit ?? DEFAULT_DAILY_LIMIT };
  await saveSearchProfile(search);
  renderSearchForm();
}

// ---------- saved documents (name + date shown under each upload box) ----------
const fmtDate = (t) => new Date(t).toLocaleDateString('ar-SA-u-nu-latn', { year: 'numeric', month: 'short', day: 'numeric' });

async function recordDoc(kind, file) {
  await saveDoc(kind, { name: file.name, at: Date.now() });
  await renderDocs();
}

async function renderDocs() {
  const docs = await getDocs();
  const line = (d) => `✓ محفوظ: ${d.name} — ${fmtDate(d.at)}`;
  const show = (id, text) => { const el = $(id); el.textContent = text; el.hidden = !text; };
  // CVs uploaded before file names were recorded: the extracted data is what matters.
  const legacy = !docs.resume && (await getProfile())?.experience?.length ? '✓ بيانات سيرتك محفوظة' : '';
  show('resume-saved', docs.resume ? line(docs.resume) : legacy);
  show('address-saved', docs.address ? line(docs.address) : '');
  show('edu-saved', (docs.education || []).map(line).join('\n'));
}

// One step for the user: pick the PDF -> profile + search profile are extracted and saved.
async function processResume() {
  const btn = $('extract');
  const status = $('extract-status');
  const file = $('resume-file').files[0];
  if (!file) return setStatus(status, 'اختر ملف PDF أولاً.', 'err');
  if (file.type !== 'application/pdf') return setStatus(status, 'الملف لازم يكون PDF.', 'err');
  if (file.size > MAX_PDF_MB * 1024 * 1024) {
    return setStatus(status, `الملف أكبر من ${MAX_PDF_MB} ميجا.`, 'err');
  }

  btn.disabled = true;
  try {
    setStatus(status, '١/٢ جاري قراءة سيرتك… (ممكن تاخذ دقيقة)');
    const doc = await fileMessage(file);
    const res = await send({ type: 'extractProfile', pdfBase64: doc.fileBase64, pdfText: doc.text });
    profile = mergeProfile(await getProfile(), res.profile);
    await saveProfile(profile);
    renderForm();

    await recordDoc('resume', file);
    await saveOriginalCv({ name: file.name, base64: await fileBase64(file), at: Date.now() });
    renderCvMode();
    setStatus(status, '٢/٢ جاري تجهيز ملف البحث (المسميات والمدن والوظايف اللي ما تناسبك)…');
    await refreshSearchProfile();

    setStatus(status, 'جاهز ✓ — حفظنا بياناتك وملف البحث. تقدر تبدأ التقديم من اللوحة الجانبية، والتعديل تحت اختياري.', 'ok');
  } catch (err) {
    setStatus(status, err.message, 'err');
  } finally {
    btn.disabled = false;
  }
}

const fileBase64 = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).split(',')[1]);
  reader.onerror = () => reject(new Error('ما قدرنا نقرأ الملف.'));
  reader.readAsDataURL(file);
});

// Send the user's own CV unchanged, or a copy tailored to each job.
async function renderCvMode() {
  const [s, cv] = await Promise.all([getSettings(), getOriginalCv()]);
  $('cv-mode').value = s.cvMode === 'original' ? 'original' : 'tailor';
  const note = $('cv-mode-note');
  if ($('cv-mode').value === 'original') {
    note.textContent = cv ? `نرسل "${cv.name}" كما هو. وما نستهلك طلبات من النموذج لتعديل السيرة.` : 'ارفع سيرتك فوق مرة ثانية عشان نحفظ نسختها ونرسلها كما هي.';
    note.hidden = false;
  } else note.hidden = true;
}

function initExtract() {
  renderCvMode();
  $('cv-mode').addEventListener('change', async () => { await saveSettings({ cvMode: $('cv-mode').value }); renderCvMode(); });
  $('resume-file').addEventListener('change', processResume);
  $('extract').addEventListener('click', processResume);
}

// ---------- 2b. national address certificate ----------
const ADDRESS_TYPES = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];

function initAddress() {
  $('extract-address').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const status = $('address-status');
    const file = $('address-file').files[0];
    if (!file) return setStatus(status, 'اختر الملف أولاً.', 'err');
    if (!ADDRESS_TYPES.includes(file.type)) {
      return setStatus(status, 'الملف لازم يكون PDF أو صورة (PNG / JPG).', 'err');
    }
    if (file.size > MAX_PDF_MB * 1024 * 1024) {
      return setStatus(status, `الملف أكبر من ${MAX_PDF_MB} ميجا.`, 'err');
    }

    btn.disabled = true;
    setStatus(status, 'جاري قراءة العنوان…');
    try {
      const res = await send({ type: 'extractAddress', ...(await fileMessage(file)) });
      // Only overwrite fields the certificate actually had; keep the rest.
      const found = Object.entries(res.address).filter(([, v]) => v);
      if (!found.length) return setStatus(status, 'ما لقينا بيانات عنوان في الملف. تأكد إنه شهادة العنوان الوطني.', 'err');
      const saved = await getProfile();
      if (saved) profile = { ...emptyProfile(), ...saved, nationalAddress: { ...emptyProfile().nationalAddress, ...saved.nationalAddress } };
      for (const [k, v] of found) profile.nationalAddress[k] = v;
      await saveProfile(profile);
      renderForm();
      await recordDoc('address', file);
      setStatus(status, `تم وحُفظ ✓ — ${found.length} حقول في "العنوان الوطني" (تقدر تراجعها في تبويب بياناتي).`, 'ok');
    } catch (err) {
      setStatus(status, err.message, 'err');
    } finally {
      btn.disabled = false;
    }
  });
}

// ---------- 2c. education certificate ----------
const normKey = (s) => (s || '').toLowerCase().replace(/[^a-z0-9؀-ۿ]/g, '');

// The document is authoritative: it overwrites matching entries' printed fields and adds new ones.
function mergeEntries(list, incoming, keyOf) {
  let added = 0;
  let updated = 0;
  for (const item of incoming) {
    const k = keyOf(item);
    const existing = k && list.find((x) => keyOf(x) === k);
    if (existing) {
      for (const [f, v] of Object.entries(item)) if (v) existing[f] = v;
      updated++;
    } else {
      list.push(item);
      added++;
    }
  }
  return { added, updated };
}

function initEducation() {
  $('edu-file').addEventListener('change', async (e) => {
    const input = e.currentTarget;
    const status = $('edu-status');
    const file = input.files[0];
    if (!file) return;
    if (!ADDRESS_TYPES.includes(file.type)) return setStatus(status, 'الملف لازم يكون PDF أو صورة (PNG / JPG).', 'err');
    if (file.size > MAX_PDF_MB * 1024 * 1024) return setStatus(status, `الملف أكبر من ${MAX_PDF_MB} ميجا.`, 'err');

    input.disabled = true;
    setStatus(status, 'جاري قراءة الشهادة…');
    try {
      const res = await send({ type: 'extractEducationDoc', ...(await fileMessage(file)) });
      const edu = res.education.filter((x) => x.degree || x.institution);
      const certs = res.certifications.filter((x) => x.name);
      if (!edu.length && !certs.length) return setStatus(status, 'ما لقينا بيانات تعليم في الملف.', 'err');

      const saved = await getProfile();
      if (saved) profile = { ...emptyProfile(), ...saved, ...{ nationalAddress: { ...emptyProfile().nationalAddress, ...saved.nationalAddress } } };
      const e1 = mergeEntries(profile.education, edu, (x) => normKey(x.institution) + normKey(x.degree));
      const e2 = mergeEntries(profile.certifications, certs, (x) => normKey(x.name));
      await saveProfile(profile);
      renderForm();
      await recordDoc('education', file);
      const parts = [];
      if (e1.added || e1.updated) parts.push(`التعليم: ${e1.added} جديد، ${e1.updated} محدّث`);
      if (e2.added || e2.updated) parts.push(`الشهادات: ${e2.added} جديد، ${e2.updated} محدّث`);
      setStatus(status, `تم وحُفظ ✓ — ${parts.join(' · ')}. جاري تحديث ملف البحث…`);
      if (await getSearchProfile() || profile.experience?.length) await refreshSearchProfile();
      setStatus(status, `تم وحُفظ ✓ — ${parts.join(' · ')}، وحدّثنا ملف البحث.`, 'ok');
    } catch (err) {
      setStatus(status, err.message, 'err');
    } finally {
      input.disabled = false;
      input.value = '';
    }
  });
}

// ---------- 3. profile form ----------
function input(key, value, onChange, { textarea = false } = {}) {
  const label = document.createElement('label');
  label.textContent = LABELS[key] || key;
  const el = document.createElement(textarea ? 'textarea' : 'input');
  el.value = value ?? '';
  if (LTR.has(key)) el.dir = 'ltr';
  el.addEventListener('input', () => onChange(el.value));
  label.append(el);
  return label;
}

// List of strings edited as one textarea (one item per line).
function listInput(labelText, list, onChange, hint) {
  const label = document.createElement('label');
  label.textContent = labelText;
  const el = document.createElement('textarea');
  el.value = (list || []).join('\n');
  el.placeholder = hint || 'عنصر في كل سطر';
  el.addEventListener('input', () =>
    onChange(el.value.split('\n').map((s) => s.trim()).filter(Boolean)));
  label.append(el);
  return label;
}

function grid(...children) {
  const d = document.createElement('div');
  d.className = 'grid';
  d.append(...children);
  return d;
}

function heading(text) {
  const h = document.createElement('h3');
  h.textContent = text;
  return h;
}

function repeatable(title, key, fields, makeEmpty, { bullets = false } = {}) {
  const wrap = document.createElement('div');
  wrap.append(heading(title));
  profile[key].forEach((item, i) => {
    const box = document.createElement('div');
    box.className = 'item';
    const head = document.createElement('div');
    head.className = 'item-head';
    const n = document.createElement('strong');
    n.textContent = `#${i + 1}`;
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'danger';
    del.textContent = 'حذف';
    del.addEventListener('click', () => { profile[key].splice(i, 1); renderForm(); });
    head.append(n, del);
    box.append(head, grid(...fields.map((f) => input(f, item[f], (v) => { item[f] = v; }))));
    if (bullets) {
      box.append(listInput('المهام والإنجازات', item.bullets, (v) => { item.bullets = v; },
        'إنجاز في كل سطر'));
    }
    wrap.append(box);
  });
  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'secondary';
  add.textContent = '+ إضافة';
  add.addEventListener('click', () => { profile[key].push(makeEmpty()); renderForm(); });
  wrap.append(add);
  return wrap;
}

function renderForm() {
  const form = $('profile-form');
  form.replaceChildren();
  const set = (k) => (v) => { profile[k] = v; };
  const addr = profile.nationalAddress;

  form.append(
    heading('البيانات الشخصية'),
    grid(...['fullNameEn', 'fullNameAr', 'email', 'phone', 'linkedinUrl', 'nationality']
      .map((k) => input(k, profile[k], set(k)))),
    input('headline', profile.headline, set('headline')),
    input('summary', profile.summary, set('summary'), { textarea: true }),

    heading('العنوان الوطني'),
    grid(...ADDRESS_FIELDS.map((k) => input(k, addr[k], (v) => { addr[k] = v; }))),

    repeatable('الخبرات', 'experience', EXPERIENCE_FIELDS, emptyExperience, { bullets: true }),
    repeatable('التعليم', 'education', EDUCATION_FIELDS, emptyEducation),
    repeatable('الشهادات', 'certifications', CERTIFICATION_FIELDS, emptyCertification),

    heading('المهارات واللغات'),
    listInput('المهارات (هذي المصدر الوحيد للمهارات في السيرة المفصّلة)', profile.skills,
      set('skills'), 'مهارة في كل سطر'),
    listInput('اللغات', profile.languages, set('languages'), 'مثال: Arabic (Native)'),

    heading('الراتب والإشعار'),
    grid(...['currentSalary', 'expectedSalary', 'noticePeriodDays']
      .map((k) => input(k, profile[k], set(k)))),
  );
}

function initProfile() {
  $('save-profile').addEventListener('click', async () => {
    const status = $('profile-status');
    if (!profile.fullNameEn && !profile.fullNameAr) {
      return setStatus(status, 'اكتب اسمك على الأقل.', 'err');
    }
    if (profile.linkedinUrl && !/^https?:\/\//i.test(profile.linkedinUrl)) {
      profile.linkedinUrl = `https://${profile.linkedinUrl}`;
    }
    await saveProfile(profile);
    $('review-banner').hidden = true;
    renderForm();
    setStatus(status, 'تم حفظ بياناتك ✓', 'ok');
  });
}

// ---------- 4. search profile ----------
const SENIORITY_LABELS = {
  fresh_graduate: 'حديث تخرج', '1-3': 'خبرة 1-3 سنوات', '3-5': 'خبرة 3-5 سنوات',
  '5-10': 'خبرة 5-10 سنوات', '10+': 'خبرة أكثر من 10 سنوات',
};

let search = emptySearchProfile();

function renderSearchForm() {
  const form = $('search-form');
  form.replaceChildren();
  const set = (k) => (v) => { search[k] = v; };

  const seniority = document.createElement('label');
  seniority.textContent = 'المستوى';
  const sel = document.createElement('select');
  for (const lvl of SENIORITY_LEVELS) {
    sel.add(new Option(SENIORITY_LABELS[lvl], lvl, false, lvl === search.seniority));
  }
  sel.addEventListener('change', () => { search.seniority = sel.value; });
  seniority.append(sel);

  const remote = document.createElement('label');
  const cb = document.createElement('input');
  cb.type = 'checkbox';
  cb.checked = !!search.remoteOk;
  cb.style.display = 'inline';
  cb.style.width = 'auto';
  cb.addEventListener('change', () => { search.remoteOk = cb.checked; });
  remote.append(cb, ' أقبل العمل عن بعد');

  form.append(
    grid(
      listInput('المسميات (عربي)', search.targetTitlesAr, set('targetTitlesAr'), 'مسمى في كل سطر'),
      listInput('المسميات (إنجليزي)', search.targetTitlesEn, set('targetTitlesEn'), 'One title per line'),
    ),
    grid(seniority, remote),
    listInput('الكلمات المفتاحية', search.keywords, set('keywords'), 'كلمة في كل سطر'),
    listInput('المدن', search.cities, set('cities'), 'مدينة في كل سطر'),
    listInput('وظايف لا تقدّم عليها — مسمّاها قريب من تخصصك بس شغلها مختلف (وحدة في كل سطر)', search.excludeTerms,
      set('excludeTerms'), 'كلمة في كل سطر'),
  );
}

function initSearch() {
  $('gen-search').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const status = $('gen-search-status');
    btn.disabled = true;
    setStatus(status, 'جاري التوليد…');
    try {
      const res = await send({ type: 'generateSearchProfile' });
      search = { ...emptySearchProfile(), ...res.searchProfile, dailyLimit: search.dailyLimit };
      renderSearchForm();
      $('search-banner').hidden = false;
      setStatus(status, 'تم ✓ — راجعه تحت', 'ok');
    } catch (err) {
      setStatus(status, err.message, 'err');
    } finally {
      btn.disabled = false;
    }
  });

  $('save-search').addEventListener('click', async () => {
    const status = $('search-status');
    if (!search.targetTitlesAr.length && !search.targetTitlesEn.length) {
      return setStatus(status, 'أضف مسمى واحد على الأقل.', 'err');
    }
    await saveSearchProfile(search);
    $('search-banner').hidden = true;
    setStatus(status, 'تم حفظ ملف البحث ✓', 'ok');
  });
}

// ---------- run plan ----------
const PLAN_SITE_INFO = {
  jadarat: { name: 'جدارات', note: 'تلقائي — أول مرة تدخل بالنفاذ' },
  bayt: { name: 'Bayt', note: 'تلقائي — أول مرة تسجل دخولك' },
  linkedin: { name: 'LinkedIn', note: 'نعبي Easy Apply، وأنت تضغط Submit (شروط LinkedIn)' },
  sandbox: { name: 'المحاكي (تجربة)', note: 'موقع تقديم تجريبي داخل الإضافة — تشوف فيه كل اللي عبّته الأداة وأرسلته' },
};

const siteName = (s) => s.name || PLAN_SITE_INFO[s.id]?.name || s.id;
const siteNote = (s) => (s.custom ? `موقع أضفته — ${new URL(s.searchUrl.replace('{q}', 'x')).hostname}` : PLAN_SITE_INFO[s.id]?.note || '');

async function initPlan() {
  const plan = await getRunPlan();
  let sites = plan.sites.map((s) => ({ ...s }));
  let removed = [...plan.removed];
  const box = $('plan-sites');
  $('plan-companies').checked = plan.companySites !== false;
  $('plan-confidential').checked = plan.allowConfidential === true;
  $('plan-review').checked = plan.reviewBeforeSend === true;

  // The total is always the sum of the enabled sites' counts.
  const sumOf = (list) => list.filter((s) => s.enabled).reduce((a, s) => a + s.quota, 0);
  const updateTotal = () => { $('plan-total-view').textContent = sumOf(sites); };
  // Every change saves itself — no need to remember the save button.
  let saveTimer = null;
  const autoSave = () => {
    updateTotal();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => savePlan(), 400);
  };

  const render = () => {
    box.replaceChildren();
    for (const s of sites) {
      const row = document.createElement('div');
      row.className = 'plan-row';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = s.enabled;
      cb.addEventListener('change', () => { s.enabled = cb.checked; autoSave(); });
      const name = document.createElement('span');
      name.className = 'plan-name';
      name.textContent = siteName(s);
      const note = document.createElement('span');
      note.className = 'muted small';
      note.textContent = siteNote(s);
      const num = document.createElement('input');
      Object.assign(num, { type: 'number', min: '0', max: '50', dir: 'ltr', value: s.quota, className: 'plan-num' });
      num.addEventListener('input', () => { s.quota = Math.max(0, Number(num.value) || 0); autoSave(); });
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'ghost plan-del';
      del.title = `احذف ${siteName(s)}`;
      del.setAttribute('aria-label', del.title);
      del.textContent = '✕';
      del.addEventListener('click', () => {
        if (!confirm(`تحذف ${siteName(s)} من خطة التشغيل؟`)) return;
        sites = sites.filter((x) => x !== s);
        if (!s.custom) removed = [...new Set([...removed, s.id])];
        render();
        autoSave();
      });
      const label = document.createElement('label');
      label.className = 'inline';
      label.append(cb, name);
      const info = document.createElement('div');
      info.append(label, note);
      const right = document.createElement('div');
      right.className = 'plan-right';
      right.append(num, del);
      row.append(info, right);
      box.append(row);
    }
    // Deleted built-in sites can come back.
    const restore = $('plan-restore');
    restore.replaceChildren();
    for (const id of removed) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'link';
      b.textContent = `+ رجّع ${PLAN_SITE_INFO[id]?.name || id}`;
      b.addEventListener('click', () => {
        removed = removed.filter((x) => x !== id);
        sites.push({ ...DEFAULT_RUN_PLAN.sites.find((x) => x.id === id) });
        render();
        autoSave();
      });
      restore.append(b);
    }
    updateTotal();
  };
  render();

  for (const p of SITE_PRESETS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'ghost small-btn';
    b.textContent = `+ ${p.name}`;
    if (p.note) b.title = p.note;
    b.addEventListener('click', () => {
      const { site } = makeCustomSite(p);
      if (sites.some((x) => x.custom && new URL(x.searchUrl).hostname === new URL(site.searchUrl).hostname)) {
        return setStatus($('add-status'), `${p.name} مضاف من قبل.`, 'err');
      }
      sites.push(site);
      render();
      autoSave();
      setStatus($('add-status'), `انضاف ${p.name} ✓ — بنبحث فيه بمسمياتك.${p.note ? ` (${p.note})` : ''}`, 'ok');
    });
    $('plan-presets').append(b);
  }

  $('plan-add').addEventListener('click', () => {
    const { site, error } = makeCustomSite({ name: $('add-name').value, url: $('add-url').value, word: $('add-word').value });
    if (error) return setStatus($('add-status'), error, 'err');
    if (sites.some((x) => x.searchUrl === site.searchUrl)) return setStatus($('add-status'), 'هذا الموقع مضاف من قبل.', 'err');
    sites.push(site);
    render();
    autoSave();
    $('add-name').value = ''; $('add-url').value = ''; $('add-word').value = '';
    setStatus($('add-status'), site.searchUrl.includes('{q}')
      ? `انضاف ${site.name} ✓ — بنبحث فيه بمسمياتك.`
      : `انضاف ${site.name} ✓ — بنستخدم نفس صفحة النتائج (ما حددت كلمة البحث).`, 'ok');
  });
  $('plan-companies').addEventListener('change', autoSave);
  $('plan-confidential').addEventListener('change', autoSave);
  $('plan-review').addEventListener('change', autoSave);
  $('plan-experience').checked = plan.ignoreExperience === true;
  $('plan-experience').addEventListener('change', async () => {
    // Earlier verdicts were made under the other rule: forget them so jobs are judged again.
    await chrome.storage.local.remove(['analyses', 'skippedJobs']);
    autoSave();
  });

  savePlan = async () => {
    const list = sites.map((s) => ({ ...s, quota: Math.max(0, Number(s.quota) || 0) }));
    const total = sumOf(list);
    if (!total) { setStatus($('plan-status'), 'فعّل موقع واحد على الأقل بعدد أكبر من صفر.', 'err'); return false; }
    await saveRunPlan({
      total, sites: list, removed,
      companySites: $('plan-companies').checked,
      allowConfidential: $('plan-confidential').checked,
      ignoreExperience: $('plan-experience').checked,
      reviewBeforeSend: $('plan-review').checked,
    });
    const on = list.filter((s) => s.enabled && s.quota > 0).map(siteName);
    setStatus($('plan-status'), `انحفظت تلقائياً ✓ — ${on.join('، ')} · المجموع ${total}`, 'ok');
    return true;
  };
  $('plan-save').addEventListener('click', () => savePlan());
}
let savePlan = async () => true;

// ---------- layout: tabs (settings) and first-run setup (wizard) ----------
const sectionsEl = () => [...document.querySelectorAll('#sections > section')];

function showTab(tab) {
  document.querySelectorAll('#tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === tab)));
  sectionsEl().forEach((s) => { s.hidden = s.dataset.tab !== tab; });
  try { localStorage.setItem('sja-tab', tab); } catch { /* storage may be blocked */ }
}

function initTabs() {
  document.querySelectorAll('#tabs button').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));
}

let wizStep = 1;
const LAST_STEP = 5;

function showStep(n) {
  wizStep = n;
  sectionsEl().forEach((s) => { s.hidden = Number(s.dataset.step) !== n; });
  document.querySelectorAll('#stepper li').forEach((li) => {
    const k = Number(li.dataset.step);
    li.className = k < n ? 'done' : k === n ? 'current' : '';
  });
  $('wiz-back').hidden = n === 1 || n === LAST_STEP;
  $('wiz-next').textContent = n === 3 ? 'التالي (أو تخطَّ)' : n === LAST_STEP ? 'افتح الإعدادات' : 'التالي';
  setStatus($('wiz-hint'), '');
  window.scrollTo({ top: 0 });
}

// 'local', or the chosen API provider: 'gemini' | 'claude' | 'custom' (= settings.engine).
function engineValue() { return $('engine-kind').value === 'local' ? 'local' : $('engine').value; }

// Each step's "Next" checks that its part is done.
async function canLeaveStep(n) {
  if (n === 1) {
    // Free modes: the built-in model needs no key; Gemini needs its free key.
    if (engineValue() === 'local') { await saveSettings({ engine: 'local' }); return true; }
    if (engineValue() === 'custom') {
      const model = $('custom-model').value.trim();
      if (!model) { setStatus($('wiz-hint'), 'الصق رابط الـ API واضغط "تعرّف"، وبعدها اختر النموذج.', 'err'); return false; }
      await saveSettings({ customModel: model, engine: 'custom' });
      setStatus($('wiz-hint'), 'نجرّب الـ API…');
      try { await send({ type: 'testCustom' }); } catch (err) { setStatus($('wiz-hint'), err.message, 'err'); return false; }
      return true;
    }
    if (engineValue() === 'gemini') {
      const gk = $('gemini-key').value.trim();
      if (!gk) { setStatus($('wiz-hint'), 'الصق مفتاح Gemini المجاني (من aistudio.google.com/apikey).', 'err'); return false; }
      await saveSettings({ geminiKey: gk, engine: 'gemini' });
      setStatus($('wiz-hint'), 'نتأكد من المفتاح…');
      try { await send({ type: 'testGemini' }); } catch (err) { setStatus($('wiz-hint'), err.message, 'err'); return false; }
      return true;
    }
    const key = $('api-key').value.trim();
    if (!key) { setStatus($('wiz-hint'), 'الصق مفتاح Claude، أو اختر Gemini المجاني.', 'err'); return false; }
    await saveSettings({ engine: 'claude', apiKey: key, ...modelChoice(), fastMode: $('fast-mode').checked });
    setStatus($('wiz-hint'), 'نتأكد من المفتاح…');
    try { await send({ type: 'testConnection' }); } catch (err) { setStatus($('wiz-hint'), err.message, 'err'); return false; }
    return true;
  }
  if (n === 2) {
    if (!(await getProfile()) || !(await getSearchProfile())) { setStatus($('wiz-hint'), 'اختر ملف سيرتك واستنى رسالة "جاهز ✓".', 'err'); return false; }
    return true;
  }
  if (n === 4) return savePlan();
  return true;
}

function enterSettings() {
  $('wizard').hidden = true;
  $('wizard-nav').hidden = true;
  $('tabs').hidden = false;
  $('restart-setup').hidden = false;
  $('page-title').textContent = 'الإعدادات';
  let tab = 'plan';
  try { tab = localStorage.getItem('sja-tab') || 'plan'; } catch { /* ignore */ }
  showTab(tab);
}

function enterWizard() {
  $('wizard').hidden = false;
  $('wizard-nav').hidden = false;
  $('tabs').hidden = true;
  $('restart-setup').hidden = true;
  $('page-title').textContent = 'أهلاً! خلنا نجهّز الإضافة';
  showStep(1);
}

function initWizard() {
  $('wiz-back').addEventListener('click', () => showStep(Math.max(1, wizStep - 1)));
  $('wiz-next').addEventListener('click', async () => {
    if (wizStep === LAST_STEP) { await saveSettings({ setupDone: true }); enterSettings(); return; }
    const btn = $('wiz-next');
    btn.disabled = true;
    try {
      if (await canLeaveStep(wizStep)) {
        if (wizStep + 1 === LAST_STEP) await saveSettings({ setupDone: true });
        showStep(wizStep + 1);
      }
    } finally {
      btn.disabled = false;
    }
  });
  $('restart-setup').addEventListener('click', enterWizard);
}

// ---------- boot ----------
// Accounts the assistant created for the user on company sites: site, email, password (shown on request).
async function initAccounts() {
  const list = $('accounts-list');
  const sites = await listCredentialSites();
  list.replaceChildren();
  if (!sites.length) {
    const li = document.createElement('li');
    li.className = 'muted small';
    li.textContent = 'لسا ما أنشأ المساعد أي حساب.';
    list.append(li);
    return;
  }
  for (const { site, savedAt } of sites) {
    const cred = await getCredential(site);
    const li = document.createElement('li');
    const name = document.createElement(cred?.url ? 'a' : 'b');
    name.textContent = site;
    if (cred?.url) { name.href = cred.url; name.target = '_blank'; name.rel = 'noopener'; }
    const who = document.createElement('span');
    who.className = 'muted small';
    who.textContent = ` — ${cred?.username || ''}${cred?.createdFor ? ` (${cred.createdFor})` : ''}${savedAt ? ` · ${new Date(savedAt).toLocaleDateString('ar-SA')}` : ''}${cred?.confirmed === false ? ' · لسا ما اكتمل إنشاؤه' : ''}`;
    const pass = document.createElement('code');
    pass.dir = 'ltr';
    pass.textContent = '••••••••';
    const show = document.createElement('button');
    show.type = 'button';
    show.className = 'ghost small';
    show.textContent = 'اعرض';
    show.addEventListener('click', () => {
      const hidden = pass.textContent.startsWith('•');
      pass.textContent = hidden ? (cred?.password || '') : '••••••••';
      show.textContent = hidden ? 'اخفِ' : 'اعرض';
    });
    const copy = document.createElement('button');
    copy.type = 'button';
    copy.className = 'ghost small';
    copy.textContent = 'انسخ';
    copy.addEventListener('click', async () => {
      await navigator.clipboard.writeText(cred?.password || '');
      copy.textContent = 'انسخت ✓';
      setTimeout(() => { copy.textContent = 'انسخ'; }, 1500);
    });
    li.append(name, who, document.createElement('br'), pass, ' ', show, ' ', copy);
    list.append(li);
  }
}

// ---------- local ATS check of the saved CV ----------
let cvTextCache = null;
async function savedCvText() {
  if (cvTextCache) return cvTextCache;
  const cv = await getOriginalCv();
  if (!cv?.base64) return '';
  const bin = atob(cv.base64.replace(/^data:[^,]*,/, ''));
  const buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  cvTextCache = await pdfToText(buf.buffer);
  return cvTextCache;
}

function initAtsCheck() {
  $('resume-file').addEventListener('change', () => { cvTextCache = null; });
  $('ats-run').addEventListener('click', async () => {
    const status = $('ats-status'); const out = $('ats-result');
    $('ats-run').disabled = true;
    try {
      setStatus(status, 'جاري القراءة…');
      const text = await savedCvText();
      if (!text) return setStatus(status, 'ارفع سيرتك (PDF) أولاً.', 'err');
      if (text.replace(/\s/g, '').length < 80) return setStatus(status, 'سيرتك صورة ممسوحة — أنظمة التوظيف ما تقدر تقراها. صدّرها PDF نصي من Word أو Google Docs.', 'err');
      const r = analyzeCv(text, { jd: $('ats-jd').value });
      out.replaceChildren();
      const head = document.createElement('p');
      head.className = 'ats-total';
      head.textContent = `النتيجة: ${r.total} من 100`;
      out.append(head);
      const PRI = { hi: 'مهم', me: 'متوسط', lo: 'تحسين' };
      for (const c of r.cats) {
        const row = document.createElement('div');
        row.className = 'ats-cat';
        const t = document.createElement('b');
        t.textContent = `${c.key}: ${c.score}/${c.max}`;
        row.append(t);
        for (const tip of c.tips) {
          const li = document.createElement('p');
          li.className = `muted small ats-tip ${tip.p}`;
          li.textContent = `${PRI[tip.p] || ''} — ${tip.t}`;
          row.append(li);
        }
        out.append(row);
      }
      if (r.kw) {
        const kw = document.createElement('div');
        kw.className = 'ats-cat';
        const t = document.createElement('b');
        t.textContent = `تطابق الكلمات المفتاحية مع الوظيفة: ${r.kw.pct}%`;
        kw.append(t);
        const add = (label, list) => {
          if (!list.length) return;
          const p = document.createElement('p');
          p.className = 'muted small';
          p.textContent = `${label}: ${list.join('، ')}`;
          kw.append(p);
        };
        add('موجودة', r.kw.hit);
        add('ناقصة (أضفها إذا فعلاً عندك)', r.kw.miss);
        out.append(kw);
      }
      out.hidden = false;
      setStatus(status, '');
    } catch (e) {
      setStatus(status, `تعذّر الفحص: ${e.message || e}`, 'err');
    } finally {
      $('ats-run').disabled = false;
    }
  });
}

// ---------- backup / restore ----------
async function renderUndo() {
  const u = await undoInfo().catch(() => null);
  $('backup-undo').hidden = !u;
}

function initBackup() {
  const status = $('backup-status');
  renderUndo();
  $('backup-export').addEventListener('click', async () => {
    try {
      const { name, text } = await exportBackup({ includeKeys: $('backup-keys').checked });
      const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url; a.download = name; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      setStatus(status, `تم التصدير: ${name}`, 'ok');
    } catch (e) {
      setStatus(status, `تعذّر التصدير: ${e.message || e}`, 'err');
    }
  });
  $('backup-import').addEventListener('click', () => $('backup-file').click());
  $('backup-file').addEventListener('change', async () => {
    const file = $('backup-file').files[0];
    $('backup-file').value = '';
    if (!file) return;
    try {
      const v = await validateBackup(await file.text());
      if (!v.ok) return setStatus(status, v.errors.join(' '), 'err');
      const mode = $('backup-mode').value;
      const when = v.summary.createdAt ? new Date(v.summary.createdAt).toLocaleString('ar-SA') : 'تاريخ غير معروف';
      const msg = [`نسخة ${when}`, `فيها: ${v.summary.sections.join('، ')}`, ...v.warnings,
        mode === 'replace' ? 'راح تستبدل الأقسام اللي فيها باللي في الملف.' : 'راح تندمج: اللي عندك الحين يبقى، والملف يكمّل الناقص.', 'تكمل؟'].join('\n');
      if (!confirm(msg)) return setStatus(status, 'ألغيت الاستيراد.');
      const r = await restoreBackup(v.env, { mode });
      setStatus(status, `تمت الاستعادة (${r.written.length} قسم). أعد فتح الصفحة عشان تشوف بياناتك.`, 'ok');
      renderUndo();
    } catch (e) {
      setStatus(status, e.message || String(e), 'err');
    }
  });
  $('backup-undo').addEventListener('click', async () => {
    if (!confirm('ترجع بياناتك مثل ما كانت قبل آخر استيراد؟')) return;
    try {
      await undoRestore();
      setStatus(status, 'تم التراجع. أعد فتح الصفحة.', 'ok');
      renderUndo();
    } catch (e) {
      setStatus(status, e.message || String(e), 'err');
    }
  });
}

(async () => {
  await initSettings();
  initAccounts().catch(() => {});
  initAtsCheck();
  initBackup();
  initExtract();
  initAddress();
  initEducation();
  renderDocs();
  initProfile();
  initSearch();
  await initPlan();
  $('address-file').addEventListener('change', () => $('extract-address').click()); // pick file = extract
  initTabs();
  initWizard();
  const s = await getSettings();
  const complete = (s.apiKey || s.engine === 'local' || (s.engine === 'gemini' && s.geminiKey) || (s.engine === 'custom' && s.customModel)) && (await getProfile()) && (await getSearchProfile());
  if (s.setupDone || complete) enterSettings();
  else enterWizard();
  const savedSearch = await getSearchProfile();
  if (savedSearch) search = { ...emptySearchProfile(), ...savedSearch };
  renderSearchForm();
  const saved = await getProfile();
  if (saved) {
    const base = emptyProfile();
    profile = { ...base, ...saved, nationalAddress: { ...base.nationalAddress, ...saved.nationalAddress } };
  }
  renderForm();
})();
