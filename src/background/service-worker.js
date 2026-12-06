// Background service worker: the only place that talks to the Claude API.
// The API key never leaves this context (content scripts never see it).
import { approvedLessons, trialLessons, siteOf } from '../lib/shared-lessons.js';
import {
  extractProfile, extractAddress, generateSearchProfile, analyzeJob, tailorResume, planFormFill,
  decideApplyStep, decideRecovery, screenTitles, extractEducationDoc, findCompanyJobs, verifyEmployer, testConnection, checkAdRedFlags,
  UserFacingError,
} from '../lib/claude.js';
import { buildResume } from '../lib/resume-guard.js';
import {
  getSettings, getProfile, getSearchProfile, getCachedAnalysis, cacheAnalysis, getAnswers, getLessons, getRunPlan,
} from '../lib/storage.js';
import { modelFor } from '../lib/models.js';
import { MIN_APPLY_SCORE } from '../lib/fit.js';
import { testLocal, localModelId, isLocal } from '../lib/local-model.js';
import { testGemini } from '../lib/gemini.js';
import { isCustom, detectProvider, listModels, customStructured } from '../lib/openai-compat.js';

// Engines that read text only: PDFs reach them as the text pulled out in the browser.
const textOnly = (model) => isLocal(model) || isCustom(model);
import { trustProblem } from '../lib/sites/companies.js';
import { guardText, isSuspicious, isAiTrap } from '../lib/posting-guard.js';
import { atsFor } from '../lib/ats.js';
import { matchOption } from '../lib/option-match.js';
import { debugLog, catchErrors } from '../lib/debug-log.js';

// Wording a job page uses when it no longer takes applications (not a closing date in the future).
const APPLY_CLOSED = /التقديم\s*(?:غير\s*(?:متاح|متوفر)|مغلق|متوقف)|(?:تم\s*)?(?:إغلاق|اغلاق|انتهاء)\s*(?:باب\s*)?التقديم|انتهى\s*(?:باب\s*)?التقديم|no longer accepting applications|applications? (?:are |is )?(?:now )?closed|this (?:job|position|posting) (?:has )?(?:expired|been filled|is no longer available)/i;

catchErrors('worker');

// Self-debugging loop: after the dev tab reloaded the extension for a new build, reopen it.
// A service worker only starts on an event: without the onInstalled listener (fired by the reload)
// it sometimes didn't run after a reload, and the dev tab never came back.
// Once per worker start (it's called from two places). Right after a reload the old dev tab may still
// be closing and show up in a query, so look twice, a moment apart, before deciding it's open.
let reopening = null;
function reopenDevTab() {
  reopening ||= (async () => {
    const { devReopen } = await chrome.storage.local.get('devReopen');
    if (!devReopen) return;
    const url = chrome.runtime.getURL('sidepanel/sidepanel.html?dev=1');
    const openNow = async () => (await chrome.tabs.query({ url }).catch(() => [])).length > 0; // may need "tabs"; then just open one
    for (const wait of [1500, 2500]) {
      await new Promise((r) => setTimeout(r, wait));
      if (!(await openNow())) { await chrome.tabs.create({ url, active: false }); break; }
    }
    await chrome.storage.local.remove('devReopen');
  })().catch(() => {});
  return reopening;
}
chrome.runtime.onInstalled.addListener(() => { reopenDevTab(); });
reopenDevTab();

// Smart mix: each task runs on the model it needs (see lib/models.js).
async function cfg(task, opts) {
  const s = await getSettings();
  const model = modelFor(s, task, opts);
  if (!model) {
    throw new UserFacingError(s.engine === 'custom' && !s.customModel ? 'اختر النموذج حق الـ API من الإعدادات.' : 'هذي الخطوة (البحث في الإنترنت عن مواقع الشركات) تحتاج مفتاح Claude.');
  }
  const strongModel = modelFor(s, task, { strong: true });
  // routed = escalating would switch to a stronger model
  return { apiKey: s.apiKey, model, fast: s.fastMode, top: strongModel, routed: model !== strongModel };
}

// Details not shared with little-known employers (applying in "limited" privacy mode).
const SENSITIVE_FIELD = /هوية|إقامة|اقامة|سجل مدني|national ?id|iqama|passport|جواز|iban|آيبان|ايبان|bank|بنك|بنكي|تاريخ الميلاد|date of birth|birth ?date|\bdob\b|العنوان الوطني|رقم المبنى|الرقم الإضافي|الرقم الاضافي|building (no|number)|additional (no|number)|postal|الرمز البريدي|الراتب الحالي|current salary|marital|الحالة الاجتماعية|الحالة الإجتماعية/i;

// ---------- page text is data ----------
// Everything a site wrote (page text, button and field labels, options) goes through the posting
// guard before a model sees it. Field labels that ask about using AI, or set a trap for AI tools,
// are marked ai_trap: never filled by the tool.
function guardSnapshot(snapshot) {
  if (!snapshot) return snapshot;
  const g = guardText(snapshot.text);
  return {
    ...snapshot,
    text: g.text,
    title: guardText(snapshot.title).text,
    buttons: (snapshot.buttons || []).map((b) => ({ ...b, text: guardText(b.text).text })),
    fileInputs: (snapshot.fileInputs || []).map((u) => ({ ...u, label: guardText(u.label).text })),
  };
}
function guardField(f) {
  const out = { ...f };
  for (const k of ['label', 'group', 'value']) if (typeof out[k] === 'string') out[k] = guardText(out[k]).text;
  if (Array.isArray(out.options)) out.options = out.options.map((o) => guardText(o).text);
  if (isAiTrap(`${f.group || ''} ${f.label || ''}`)) out.ai_trap = true;
  return out;
}
// Notes for the tracking system the page is on (Workday, SuccessFactors…), sent with the job.
function siteHints(url) {
  const ats = atsFor(url);
  return ats ? { site_system: ats.name, site_hints: ats.hints } : {};
}

// ---------- same behaviour whatever the engine ----------
// Smaller models (Flash-Lite, the built-in model, a custom API) don't always follow the
// "fill what you know, list what's missing" rule. This net does it in code, for every engine:
// a required personal-fact field left empty is filled from the user's saved answers, or else
// listed as missing so the run asks the user once instead of skipping or submitting half-empty.
const PERSONAL_FACT = /هوية|إقامة|اقامة|سجل مدني|national ?id|iqama|id number|تاريخ الميلاد|date of birth|birth ?date|\bdob\b|passport|جواز|iban|آيبان|ايبان|الراتب المتوقع|expected salary|desired salary|فترة الإشعار|فترة الاشعار|notice period/i;
const NOT_A_GAP = /مغلق|closed|انتهى|expired|خارجي|external|اختبار|assessment|\btest\b|مقدّم|already/i;
const norm = (t) => String(t || '').toLowerCase().replace(/[*:؟?()\-–—_|/\\.,،]/g, ' ').replace(/\s+/g, ' ').trim();

// A saved answer for this question (exact, or one contains the other when long enough to be specific).
function savedAnswer(answers, label) {
  const key = norm(label);
  if (!key) return null;
  return answers.find((a) => {
    const q = norm(a.question);
    return q && (q === key || (Math.min(q.length, key.length) >= 12 && (q.includes(key) || key.includes(q))));
  }) || null;
}

// Every question the user already answered during a pause is filled here from the saved answer,
// in code, and dropped from "missing" — so the same question never stops the run twice.
function fillSaved(step, fields, answers) {
  const filled = new Set(step.fills.map((f) => f.id));
  const answered = [];
  const groups = new Map();
  for (const f of fields) if (f.kind === 'radio' && f.group) groups.set(f.group, [...(groups.get(f.group) || []), f]);
  for (const [group, opts] of groups) {
    if (opts.some((o) => o.checked || filled.has(o.id))) continue;
    const saved = savedAnswer(answers, group);
    const label = saved && matchOption(saved.answer, opts.map((o) => o.label));
    const pick = label != null && opts.find((o) => o.label === label);
    if (pick) { step.fills.push({ id: pick.id, value: 'true' }); answered.push(group); }
  }
  for (const f of fields) {
    if (f.kind === 'checkbox' || f.kind === 'radio' || filled.has(f.id)) continue;
    const unset = !f.value || (f.kind === 'select' && !(f.options || []).slice(1).includes(f.value));
    if (!unset) continue;
    const label = [f.group, f.label].filter(Boolean).join(' — ');
    const saved = savedAnswer(answers, label) || savedAnswer(answers, f.label);
    if (!saved) continue;
    let value = saved.answer;
    if (f.kind === 'select') { value = matchOption(saved.answer, f.options); if (value == null) continue; }
    step.fills.push({ id: f.id, value });
    answered.push(f.label || label);
  }
  if (!answered.length || !step.missing.length) return;
  const covered = (m) => answered.some((q) => { const a = norm(q), b = norm(m); return a === b || (Math.min(a.length, b.length) >= 12 && (a.includes(b) || b.includes(a))); });
  const before = step.missing.length;
  step.missing = step.missing.filter((m) => !covered(m));
  // The pause was only for questions now answered: carry on instead of asking again.
  if (step.status === 'needs_user' && before && !step.missing.length) {
    step.status = 'continue';
    step.message = '';
  }
}

function fillGaps(step, fields, answers) {
  if (step.status === 'done' || step.status === 'already_applied') return;
  if (step.status === 'cannot_apply' && NOT_A_GAP.test(step.message || '')) return;
  fillSaved(step, fields, answers);
  // A login / OTP / CAPTCHA pause (needs_user with nothing missing) stays as it is.
  if (step.status === 'needs_user' && !step.missing.length) return;
  const filled = new Set(step.fills.map((f) => f.id));
  const gaps = [];
  for (const f of fields) {
    if (f.kind === 'checkbox' || f.kind === 'radio' || f.value || filled.has(f.id)) continue;
    const label = `${f.group || ''} ${f.label || ''}`.trim();
    if (!(f.required || /\*\s*$/.test(f.label || '')) || !PERSONAL_FACT.test(label)) continue;
    const key = norm(label);
    const saved = key && answers.find((a) => {
      const q = norm(a.question);
      return q && (q === key || q.includes(key) || key.includes(q));
    });
    if (saved) step.fills.push({ id: f.id, value: saved.answer });
    else gaps.push((f.label || f.group || '').replace(/\s*\*\s*$/, '').trim());
  }
  // A required question about using AI on this application: the user answers it personally.
  for (const f of fields) {
    if (!f.ai_trap || f.value || f.checked || filled.has(f.id)) continue;
    if (f.kind === 'radio' || f.kind === 'checkbox') {
      if (fields.some((o) => o.group === f.group && (o.checked || filled.has(o.id)))) continue;
    }
    if (f.required || /\*\s*$/.test(f.label || '')) gaps.push(`${(f.group || f.label || '').replace(/\s*\*\s*$/, '').trim()} (سؤال عن الذكاء الاصطناعي — جاوبه بنفسك)`);
  }
  const missing = [...new Set([...step.missing, ...gaps])].filter(Boolean);
  step.missing = missing;
  if (!missing.length || step.forced) return;
  // Don't press on (or give up) with a required personal fact still empty: ask once.
  if (step.status === 'continue' || step.status === 'cannot_apply' || step.status === 'needs_user') {
    step.status = 'needs_user';
    step.clickButton = '';
    step.returnToJob = false;
    step.message = `ناقص: ${missing.join('، ')}`;
  }
}

// ---------- free company check (no paid model, no web search) ----------
// Registrable domain: careers.almarai.com -> almarai.com, jobs.stc.com.sa -> stc.com.sa
function registrableDomain(host) {
  const parts = host.toLowerCase().replace(/^www\./, '').split('.');
  const second = parts[parts.length - 2] || '';
  const n = /^(com|net|org|gov|edu|med|sch)$/.test(second) && parts.length > 2 ? 3 : 2;
  return parts.slice(-n).join('.');
}

async function freeVerify({ company, jobTitle, applyUrl, adText }) {
  const text = String(adText || '');
  const flags = [];
  if (/[\w.+-]+@(gmail|hotmail|yahoo|outlook|live|icloud)\.[a-z.]+/i.test(text)) flags.push('إيميل مجاني بدل إيميل الشركة');
  if (/(wa\.me|whatsapp|واتس|واتساب|telegram|تلقرام|تليجرام|تيليجرام)/i.test(text)) flags.push('التواصل واتساب أو تيليجرام');
  if (/(رسوم|دفع مبلغ|تحويل مبلغ|application fee|registration fee|processing fee|training fee)/i.test(text)) flags.push('يطلب رسوم أو مبلغ');
  if (text.trim().length > 80) {
    try {
      const { apiKey, model, fast } = await cfg('verifyEmployer');
      const { data } = await checkAdRedFlags({ apiKey, model, fast, company, jobTitle, adText: text });
      if (data.scam) flags.push(...(data.redFlags.length ? data.redFlags : ['علامات احتيال في الإعلان']));
    } catch { /* the code checks above still stand */ }
  }
  // An external apply link counts as official only when its domain matches the company name
  // (lookalike domains, link shorteners and Arabic-only names fail; ATS pages must name the company).
  let officialDomain = '';
  let applyUrlIsOfficial = false;
  if (applyUrl) {
    try {
      const domain = registrableDomain(new URL(applyUrl).hostname);
      const hasLatinName = /[a-z]{3,}/i.test(company || '');
      const problem = hasLatinName
        ? trustProblem({ company, companyDomain: domain, applyUrl, trust: { officialDomain: true, evidence: 'free check: domain matches the company name' } })
        : 'اسم الشركة بالعربي فقط — ما نقدر نطابقه مع النطاق';
      if (!problem) { applyUrlIsOfficial = true; officialDomain = domain; }
    } catch { /* invalid URL -> not official */ }
  }
  return {
    legitimate: false,
    scam: flags.length > 0,
    officialDomain,
    applyUrlIsOfficial,
    evidence: '', // not cached: the verdict depends on this ad's text
    redFlags: flags,
    free: true,
  };
}

// Fit scores this close to the apply threshold are re-checked on the top model.
const BORDERLINE = (score) => Math.abs(score - MIN_APPLY_SCORE) <= 10;
// "This page is a results list / not a job ad": a reading problem, not a verdict on the job (never cached).
const NOT_AN_AD = (a) => (a?.score ?? 0) === 0 && /قائمة|نتائج|ليست? إعلان|ليس إعلان|not a (single )?job|search results|error page/i.test(a?.summary || '');

// Open the side panel when the toolbar icon is clicked.
chrome.sidePanel
  .setPanelBehavior({ openPanelOnActionClick: true })
  .catch((err) => console.error('sidePanel behavior:', err));

// This install's lessons first, then ones other users shared: approved for everyone, and a few still on
// trial for this site (they're reported back when the job gets through).
async function lessonsFor(url) {
  const site = siteOf(url || '');
  const [own, approved, trial] = await Promise.all([getLessons(), approvedLessons().catch(() => []), trialLessons(site).catch(() => [])]);
  const forSite = (l) => !l.site || l.site === site || site.endsWith('.' + l.site);
  return [...own, ...approved.filter(forSite).slice(0, 6), ...trial.filter(forSite)];
}

const handlers = {
  ping: async () => ({ ok: true, version: chrome.runtime.getManifest().version }),

  // Built-in model: download (first time), load on the GPU, run a small Arabic test.
  testLocal: async ({ modelId }) => {
    const s = await getSettings();
    const r = await testLocal(localModelId(modelId || s.localModel));
    return { ok: true, ...r };
  },

  // "Bring your own API": recognise what the user pasted and list the models it offers.
  detectApi: async ({ url, key }) => {
    const found = detectProvider(url, key);
    if (found.kind !== 'custom') return { ok: true, ...found };
    let models = [];
    try { models = await listModels(found.baseUrl, key); } catch (err) {
      if (err?.status !== 404) throw err; // some APIs don't list models: the user types one
    }
    return { ok: true, ...found, models };
  },

  testCustom: async () => {
    const s = await getSettings();
    const { data } = await customStructured({
      baseUrl: s.customBaseUrl, key: s.customKey, model: s.customModel, label: s.customLabel,
      system: 'You read job ads (Arabic or English) and answer in JSON.',
      content: 'إعلان: مطلوب مهندس كهرباء للعمل في مدينة جدة، خبرة 3 سنوات. استخرج المدينة (بالإنجليزي) وهل الوظيفة هندسية.',
      schema: { type: 'object', properties: { city: { type: 'string' }, isEngineering: { type: 'boolean' } }, required: ['city', 'isEngineering'] },
    });
    return { ok: true, data };
  },

  testGemini: async () => {
    const { geminiKey } = await getSettings();
    return { ok: true, data: await testGemini(geminiKey) };
  },

  testConnection: async () => {
    const { apiKey, model, fastMode: fast } = await getSettings();
    await testConnection({ apiKey, model });
    return { ok: true };
  },

  // Stage 1: resume PDF -> structured profile (returned for review, not saved here).
  // pdfText: the PDF's text read in the browser — what the free built-in model works from.
  extractProfile: async ({ pdfBase64, pdfText }) => {
    const { apiKey, model, fast } = await cfg('extractProfile');
    const { data, usage } = await extractProfile({ apiKey, model, fast, pdfBase64, pdfText: textOnly(model) ? pdfText : '' });
    return { ok: true, profile: data, usage };
  },

  // Stage 1b: National Address certificate (PDF or image) -> address fields.
  extractAddress: async ({ fileBase64, mediaType, text }) => {
    const { apiKey, model, fast } = await cfg('extractAddress');
    const { data, usage } = await extractAddress({ apiKey, model, fast, fileBase64, mediaType, text: textOnly(model) ? text : '' });
    return { ok: true, address: data, usage };
  },

  // Education certificate (PDF or image) -> education + certifications entries.
  extractEducationDoc: async ({ fileBase64, mediaType, text }) => {
    const { apiKey, model, fast } = await cfg('extractEducationDoc');
    const { data, usage } = await extractEducationDoc({ apiKey, model, fast, fileBase64, mediaType, text: textOnly(model) ? text : '' });
    return { ok: true, ...data, usage };
  },

  // Stage 2a: suggest a search profile from the saved profile (returned for review).
  generateSearchProfile: async () => {
    const { apiKey, model, fast } = await cfg('generateSearchProfile');
    const profile = await getProfile();
    if (!profile) throw new UserFacingError('احفظ بياناتك أولاً (قسم ٣).');
    const { data, usage } = await generateSearchProfile({ apiKey, model, fast, profile });
    return { ok: true, searchProfile: data, usage };
  },

  // Stage 2b: analyze a job page. `job` = { url, title, text } read by the side panel.
  analyzeJob: async ({ job, force }) => {
    if (!force) {
      const cached = await getCachedAnalysis(job.url);
      if (cached && !NOT_AN_AD(cached)) return { ok: true, analysis: cached, cached: true };
    }
    const { apiKey, model, fast, top, routed } = await cfg('analyzeJob');
    const [profile, savedSearch, plan] = await Promise.all([getProfile(), getSearchProfile(), getRunPlan()]);
    // The plan's "apply even without the required years" switch travels with the search profile.
    const searchProfile = savedSearch && plan.ignoreExperience ? { ...savedSearch, ignoreYears: true } : savedSearch;
    if (!profile) throw new UserFacingError('ارفع سيرتك واحفظ بياناتك من الإعدادات أولاً.');
    // Short ads are fine (judged by title and whatever is there); only an empty page is refused.
    const textLen = (job?.text || '').trim().length;
    if (textLen < 20 && !(job?.title || '').trim()) {
      throw new UserFacingError('ما لقينا نص إعلان في الصفحة. افتح صفحة الوظيفة نفسها (مو قائمة النتائج)، أو ظلّل نص الإعلان وجرّب.');
    }
    // The page itself says applying is closed: skip without asking the model (no cost, no guessing).
    if (APPLY_CLOSED.test(job.text || '')) {
      const data = { score: 0, verdict: 'skip', summary: 'الصفحة تقول التقديم غير متاح — تخطيت' };
      await cacheAnalysis(job.url, { ...data, url: job.url });
      return { ok: true, analysis: data };
    }
    if (textLen < 200 && job.title && !job.text.includes(job.title)) job.text = `${job.title}\n${job.text || ''}`;
    // Strangers wrote this text: hidden characters out, lines that talk to the AI quoted as data.
    const guard = guardText(job.text);
    job = { ...job, text: guard.text, title: guardText(job.title).text };
    let { data, usage } = await analyzeJob({ apiKey, model, fast, profile, searchProfile, job });
    // Clear yes/no stays on the cheaper model; only close calls pay for a second opinion.
    if (routed && BORDERLINE(data.score)) {
      ({ data, usage } = await analyzeJob({ apiKey, model: top, fast, profile, searchProfile, job }));
    }
    // A posting that hides text or talks to the AI: applied to without sensitive details (see autopilot).
    if (isSuspicious(guard, job.hidden || 0)) data = { ...data, suspicious: { lines: guard.flagged.slice(0, 5), hidden: job.hidden || 0, invisible: guard.invisible } };
    if (!NOT_AN_AD(data)) await cacheAnalysis(job.url, { ...data, url: job.url }); // a misread page is read again next time
    return { ok: true, analysis: data, usage };
  },

  // Stage 3: tailored one-page resume for the analyzed job. Returns the checked
  // resume content; the side panel renders the PDF.
  tailorResume: async ({ job, force }) => {
    const analysis = await getCachedAnalysis(job.url);
    if (!analysis) throw new UserFacingError('حلل الوظيفة أولاً.');
    if (analysis.tailored && !force) return { ok: true, ...analysis.tailored, cached: true };

    const { apiKey, model, fast } = await cfg('tailorResume');
    const profile = await getProfile();
    if (!profile) throw new UserFacingError('ارفع سيرتك واحفظ بياناتك من الإعدادات أولاً.');
    const { data, usage } = await tailorResume({ apiKey, model, fast, profile, analysis, jobText: guardText(job.text).text });
    const tailored = buildResume(profile, data, analysis);
    await cacheAnalysis(job.url, { ...analysis, tailored });
    return { ok: true, ...tailored, usage };
  },

  // tailorResume    — stage 3
  // Stage 4: form fields read by the side panel -> proposed values for review.
  planFormFill: async ({ form }) => {
    if (!form?.fields?.length) throw new UserFacingError('ما لقينا حقول نموذج في الصفحة.');
    const { apiKey, model, fast } = await cfg('planFormFill');
    const [profile, searchProfile] = await Promise.all([getProfile(), getSearchProfile()]);
    if (!profile) throw new UserFacingError('ارفع سيرتك واحفظ بياناتك من الإعدادات أولاً.');
    const { data, usage } = await planFormFill({ apiKey, model, fast, profile, searchProfile, form });
    // Drop anything pointing at a field that wasn't in the form.
    const byId = new Map(form.fields.map((f) => [f.id, f]));
    const changes = data.changes.filter((c) => byId.has(c.id)).map((c) => ({ ...c, field: byId.get(c.id) }));
    const needsUser = data.needsUser.filter((n) => byId.has(n.id)).map((n) => ({ ...n, field: byId.get(n.id) }));
    return { ok: true, changes, needsUser, usage };
  },

  // Autopilot: keep only plausible titles from a results page (one cheap call).
  screenTitles: async ({ jobs }) => {
    if (!jobs?.length) return { ok: true, keep: [] };
    const { apiKey, model, fast } = await cfg('screenTitles');
    const [profile, searchProfile] = await Promise.all([getProfile(), getSearchProfile()]);
    const { data } = await screenTitles({ apiKey, model, fast, profile, searchProfile, jobs });
    const ids = new Set(jobs.map((j) => j.id));
    return { ok: true, keep: data.keep.filter((id) => ids.has(id)) };
  },

  // Autopilot: web search for postings on official company career sites.
  findCompanyJobs: async ({ want, excludeUrls, searchNotes }) => {
    const { apiKey, model, fast } = await cfg('findCompanyJobs');
    const searchProfile = await getSearchProfile();
    const { data } = await findCompanyJobs({ apiKey, model, fast, searchProfile, want, excludeUrls: excludeUrls || [], notes: searchNotes });
    return { ok: true, jobs: data.jobs };
  },

  // Autopilot: is this employer real (and the apply link official)? Cached per company for 30 days
  // when no specific apply URL is being checked.
  verifyEmployer: async ({ company, jobTitle, applyUrl, sourceUrl, adText: rawAd, searchNotes }) => {
    const adText = guardText(rawAd).text;
    const key = (company || '').toLowerCase().replace(/\s+/g, ' ').trim();
    if (!key || /confidential|سري|غير معلن|undisclosed/i.test(key)) {
      return { ok: true, verdict: { legitimate: false, scam: true, officialDomain: '', applyUrlIsOfficial: false, evidence: '', redFlags: ['اسم الشركة غير معلن'] } };
    }
    // Engines without their own web search (Gemini free, built-in, other APIs): the ad + domain rules
    // first (a scam sign ends it), then a web search we run for them. Without search results the
    // verdict stays "no scam signs" only, so applying happens without sensitive details.
    const freeEngine = /^(local:|gemini-|custom:)/.test((await cfg('verifyEmployer')).model);
    let free = null;
    if (freeEngine) {
      free = await freeVerify({ company, jobTitle, applyUrl, adText });
      if (free.scam) return { ok: true, verdict: free };
    }
    const { employers = {} } = await chrome.storage.local.get('employers');
    const cached = employers[key];
    const fresh = cached && Date.now() - cached.at < 30 * 24 * 3600 * 1000;
    // Verdicts saved before the scam check existed are redone (an unknown-but-real company may now pass).
    if (fresh && !applyUrl && typeof cached.verdict.scam === 'boolean') return { ok: true, verdict: cached.verdict, cached: true };
    // The same company with the same apply-link host: its link verdict was already researched (30 days).
    let linkHost = '';
    try { linkHost = new URL(applyUrl).hostname.toLowerCase(); } catch { /* no link */ }
    const seenLink = fresh && linkHost && cached.links?.[linkHost];
    if (seenLink && typeof cached.verdict.scam === 'boolean') return { ok: true, verdict: { ...cached.verdict, ...seenLink }, cached: true };

    // Engines that can't search: the side panel searches Google and calls again with the results.
    if (free && searchNotes === undefined) return { ok: true, needsSearch: true };
    const { apiKey, model, fast } = await cfg('verifyEmployer');
    let { data } = await verifyEmployer({ apiKey, model, fast, company, jobTitle, applyUrl, sourceUrl, notes: searchNotes }).catch(() => ({ data: { evidence: '' } }));
    if (free) {
      if (!data.evidence?.trim()) return { ok: true, verdict: free }; // search gave nothing: free verdict
      // An apply link is official only by the code's domain rules, or when it sits on the official
      // domain the search found — never on the model's word alone.
      let onOfficial = false;
      try { onOfficial = !!data.officialDomain && registrableDomain(new URL(applyUrl).hostname) === registrableDomain(data.officialDomain); } catch { /* no link */ }
      data = { ...data, applyUrlIsOfficial: free.applyUrlIsOfficial || onOfficial, redFlags: [...(data.redFlags || []), ...free.redFlags] };
    }
    // Cache real conclusions only — a failed/empty research shouldn't block the company for 30 days.
    if (data.evidence?.trim()) {
      // The company verdict is kept without a link; each link host's verdict is kept beside it.
      const links = { ...(fresh ? cached.links : {}), ...(linkHost ? { [linkHost]: { applyUrlIsOfficial: !!data.applyUrlIsOfficial, evidence: data.evidence } } : {}) };
      employers[key] = { at: Date.now(), verdict: { ...data, applyUrlIsOfficial: false }, links };
      await chrome.storage.local.set({ employers });
    }
    return { ok: true, verdict: data };
  },

  // Something went wrong on the page: one recovery action (the strong model, it needs judgement).
  recoverStep: async ({ problem, job, history, snapshot: rawSnapshot, screenshot }) => {
    const snapshot = rawSnapshot && guardSnapshot(rawSnapshot);
    if (snapshot) job = { ...job, ...siteHints(snapshot.url) };
    const { apiKey, model, fast } = await cfg('applyStep', { strong: true });
    const lessons = await lessonsFor(snapshot?.url);
    const { data, usage } = await decideRecovery({ apiKey, model, fast, problem, job, history, snapshot, lessons, screenshot: textOnly(model) ? '' : screenshot });
    const FORBIDDEN = /log ?out|sign ?out|delete|withdraw|remove|unapply|pay|password|copy|share|print|submit|send|accept|agree|تسجيل الخروج|خروج|حذف|سحب|إلغاء التقديم|دفع|نسخ|مشاركة|طباعة|إرسال|موافق|أوافق|قبول/i;
    const btn = (snapshot?.buttons || []).find((b) => b.id === data.buttonId);
    if (data.action === 'click' && (!btn || FORBIDDEN.test(btn.text))) return { ok: true, fix: { action: 'give_up', why: 'ما لقيت طريقة آمنة أكمل فيها' }, usage };
    return { ok: true, fix: data, usage };
  },

  // Autopilot: one decision on an application page. Hard safety rules are
  // enforced here in code, regardless of what the model returns.
  applyStep: async ({ job, history, snapshot: rawSnapshot, fields: rawFields = [], strong, screenshot }) => {
    // Page text and field labels were written by the site: guarded before the model reads them.
    const snapshot = guardSnapshot(rawSnapshot);
    const fields = rawFields.map(guardField);
    job = { ...job, ...siteHints(snapshot.url) };
    // Login pages are handled by the side panel in code; here we only let a sign-up page
    // through once the system has filled its password boxes.
    if (snapshot.hasCaptcha || (snapshot.hasPassword && !(snapshot.isSignup && snapshot.passwordsFilled))) {
      return {
        ok: true,
        step: {
          status: 'needs_user', fills: [], uploadCvTo: '', clickButton: '', returnToJob: false, forced: true,
          message: snapshot.hasCaptcha ? 'فيه تحقق (CAPTCHA) — حلّه أنت.' : 'الصفحة تطلب تسجيل دخول — سجّل دخولك أنت.',
        },
      };
    }
    const { apiKey, model, fast, routed } = await cfg('applyStep', { strong });
    const [profile, searchProfile] = await Promise.all([getProfile(), getSearchProfile()]);
    const [answers, lessons] = await Promise.all([getAnswers(), lessonsFor(snapshot?.url)]);
    const { data, usage } = await decideApplyStep({ apiKey, model, fast, profile, searchProfile, answers, lessons, job, history, snapshot, fields, screenshot: textOnly(model) ? '' : screenshot });

    const FORBIDDEN = /log ?out|sign ?out|delete|withdraw|remove|unapply|un-apply|pay|password|copy|share|print|تسجيل الخروج|خروج|حذف|سحب|إلغاء التقديم|دفع|نسخ|مشاركة|طباعة/i;
    const btn = snapshot.buttons.find((b) => b.id === data.clickButton);
    const step = { ...data, routed }; // routed = a cheaper model decided; the panel may escalate
    step.missing = Array.isArray(data.missing) ? data.missing.filter(Boolean) : [];
    if (data.clickButton && (!btn || FORBIDDEN.test(btn.text))) {
      step.clickButton = '';
      if (!step.fills.length && !step.uploadCvTo) {
        step.status = 'needs_user';
        step.message = 'ما عرفت أكمل بأمان — كمّل الخطوة هذي أنت.';
      }
    }
    const fieldIds = new Set(fields.map((f) => f.id));
    step.fills = step.fills.filter((f) => fieldIds.has(f.id));
    // Never answer a question about using AI (or an AI trap) for the user; their own saved answer may (fillGaps).
    const traps = new Set(fields.filter((f) => f.ai_trap).map((f) => f.id));
    step.fills = step.fills.filter((f) => !traps.has(f.id));
    // A select's value should be one of its options: "ذكر" from the model becomes the page's "Male".
    // (No match: the value goes as it is, and the page's own matching has its try.)
    const kinds = new Map(fields.map((f) => [f.id, f]));
    step.fills = step.fills.map((f) => {
      const fld = kinds.get(f.id);
      if (fld?.kind !== 'select' || (fld.options || []).includes(f.value)) return f;
      const value = matchOption(f.value, fld.options);
      return value == null ? f : { ...f, value };
    });
    // Little-known employer: sensitive details never leave, whatever the model proposed.
    if (job?.privacy === 'limited') {
      const byId = new Map(fields.map((f) => [f.id, f]));
      step.fills = step.fills.filter((f) => {
        const fld = byId.get(f.id);
        return !SENSITIVE_FIELD.test(`${fld?.label || ''} ${fld?.group || ''}`);
      });
    }
    if (step.uploadCvTo && !snapshot.fileInputs.some((u) => u.id === step.uploadCvTo)) step.uploadCvTo = '';
    fillGaps(step, fields, answers);
    // Little-known employer asking for a sensitive detail we'd have to give: skip, don't ask.
    if (job?.privacy === 'limited' && step.missing.some((m) => SENSITIVE_FIELD.test(m))) {
      return { ok: true, step: { ...step, status: 'cannot_apply', fills: [], clickButton: '', message: 'جهة غير معروفة وتطلب بيانات حساسة — تخطيتها.' }, usage };
    }
    step.aiTraps = [...traps]; // shown in red on the page: the user answers these
    return { ok: true, step, usage };
  },

  // history*        — stage 5
};

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.target) return false; // addressed to the offscreen document or a UI page
  // The run's on-page bar, asked for by each new page of the work tab (bar-boot.js) — kept out of the log.
  if (msg?.type === 'sja-bar-check') { const { type, ...m } = msg; debugLog('dev', { type: 'bar-check', host: (() => { try { return new URL(_sender.url).host; } catch { return ''; } })(), ...m }); return false; }
  if (msg?.type === 'sja-bar-state') {
    chrome.storage.session.get('sjaBar').then(({ sjaBar }) => {
      const match = !!sjaBar && sjaBar.tabId === _sender.tab?.id;
      if (sjaBar) debugLog('dev', { type: 'bar-state', match, tab: _sender.tab?.id, barTab: sjaBar.tabId, host: (() => { try { return new URL(_sender.url).host; } catch { return ''; } })() });
      sendResponse(match ? sjaBar : null);
    });
    return true;
  }
  const handler = handlers[msg?.type];
  if (!handler) {
    sendResponse({ ok: false, error: `Unknown message type: ${msg?.type}` });
    return false;
  }
  const t0 = Date.now();
  handler(msg)
    .then((res) => {
      // What each request decided (apply steps in detail) — for the debug bridge, when it's on.
      const s = res?.step;
      debugLog('worker', {
        type: msg.type, ms: Date.now() - t0, ok: res?.ok !== false, error: res?.error,
        ...(s ? { step: { status: s.status, message: s.message, missing: s.missing, clickButton: s.clickButton, fills: s.fills?.length, upload: !!s.uploadCvTo, routed: s.routed } } : {}),
        ...(msg.type === 'applyStep' ? { page: msg.snapshot?.url, eyes: !!msg.screenshot } : {}),
        ...(res?.needsSearch ? { needsSearch: true } : {}),
        ...(res?.verdict ? { verdict: res.verdict } : {}),
        ...(res?.analysis ? { score: res.analysis.score, decision: res.analysis.decision } : {}),
      });
      sendResponse(res);
    })
    .catch((err) => {
      if (!(err instanceof UserFacingError)) console.error(err);
      debugLog('worker', { type: msg.type, ms: Date.now() - t0, ok: false, error: String(err?.message || err), stack: err instanceof UserFacingError ? undefined : err?.stack });
      sendResponse({ ok: false, error: String(err?.message || err) });
    });
  return true; // keep the channel open for the async response
});
