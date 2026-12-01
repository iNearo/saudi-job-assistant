// Background service worker: the only place that talks to the Claude API.
// The API key never leaves this context (content scripts never see it).
import {
  extractProfile, extractAddress, generateSearchProfile, analyzeJob, tailorResume, planFormFill,
  decideApplyStep, screenTitles, extractEducationDoc, findCompanyJobs, verifyEmployer, testConnection,
  UserFacingError,
} from '../lib/claude.js';
import { buildResume } from '../lib/resume-guard.js';
import {
  getSettings, getProfile, getSearchProfile, getCachedAnalysis, cacheAnalysis, getAnswers, getRunPlan,
} from '../lib/storage.js';
import { modelFor } from '../lib/models.js';
import { MIN_APPLY_SCORE } from '../lib/fit.js';
import { testLocal, DEFAULT_LOCAL_MODEL } from '../lib/local-model.js';

// Smart mix: each task runs on the model it needs (see lib/models.js).
async function cfg(task, opts) {
  const s = await getSettings();
  const model = modelFor(s, task, opts);
  if (!model) {
    throw new UserFacingError('هذي الخطوة (قراءة الملفات أو التحقق من الشركات) تحتاج مفتاح Claude حالياً — النموذج المدمج ما يسويها للحين.');
  }
  const strongModel = modelFor(s, task, { strong: true });
  // routed = escalating would switch to a stronger model
  return { apiKey: s.apiKey, model, fast: s.fastMode, top: strongModel, routed: model !== strongModel };
}

// Details not shared with little-known employers (applying in "limited" privacy mode).
const SENSITIVE_FIELD = /هوية|إقامة|اقامة|سجل مدني|national ?id|iqama|passport|جواز|iban|آيبان|ايبان|bank|بنك|بنكي|تاريخ الميلاد|date of birth|birth ?date|\bdob\b|العنوان الوطني|رقم المبنى|الرقم الإضافي|الرقم الاضافي|building (no|number)|additional (no|number)|postal|الرمز البريدي|الراتب الحالي|current salary|marital|الحالة الاجتماعية|الحالة الإجتماعية/i;

// Fit scores this close to the apply threshold are re-checked on the top model.
const BORDERLINE = (score) => Math.abs(score - MIN_APPLY_SCORE) <= 10;

// Open the side panel when the toolbar icon is clicked.
chrome.sidePanel
  .setPanelBehavior({ openPanelOnActionClick: true })
  .catch((err) => console.error('sidePanel behavior:', err));

const handlers = {
  ping: async () => ({ ok: true, version: chrome.runtime.getManifest().version }),

  // Built-in model: download (first time), load on the GPU, run a small Arabic test.
  testLocal: async ({ modelId }) => {
    const s = await getSettings();
    const r = await testLocal(modelId || s.localModel || DEFAULT_LOCAL_MODEL);
    return { ok: true, ...r };
  },

  testConnection: async () => {
    const { apiKey, model, fastMode: fast } = await getSettings();
    await testConnection({ apiKey, model });
    return { ok: true };
  },

  // Stage 1: resume PDF -> structured profile (returned for review, not saved here).
  extractProfile: async ({ pdfBase64 }) => {
    const { apiKey, model, fast } = await cfg('extractProfile');
    const { data, usage } = await extractProfile({ apiKey, model, fast, pdfBase64 });
    return { ok: true, profile: data, usage };
  },

  // Stage 1b: National Address certificate (PDF or image) -> address fields.
  extractAddress: async ({ fileBase64, mediaType }) => {
    const { apiKey, model, fast } = await cfg('extractAddress');
    const { data, usage } = await extractAddress({ apiKey, model, fast, fileBase64, mediaType });
    return { ok: true, address: data, usage };
  },

  // Education certificate (PDF or image) -> education + certifications entries.
  extractEducationDoc: async ({ fileBase64, mediaType }) => {
    const { apiKey, model, fast } = await cfg('extractEducationDoc');
    const { data, usage } = await extractEducationDoc({ apiKey, model, fast, fileBase64, mediaType });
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
      if (cached) return { ok: true, analysis: cached, cached: true };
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
    if (textLen < 200 && job.title && !job.text.includes(job.title)) job.text = `${job.title}\n${job.text || ''}`;
    let { data, usage } = await analyzeJob({ apiKey, model, fast, profile, searchProfile, job });
    // Clear yes/no stays on the cheaper model; only close calls pay for a second opinion.
    if (routed && BORDERLINE(data.score)) {
      ({ data, usage } = await analyzeJob({ apiKey, model: top, fast, profile, searchProfile, job }));
    }
    await cacheAnalysis(job.url, { ...data, url: job.url });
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
    const { data, usage } = await tailorResume({ apiKey, model, fast, profile, analysis, jobText: job.text });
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
  findCompanyJobs: async ({ want, excludeUrls }) => {
    const { apiKey, model, fast } = await cfg('findCompanyJobs');
    const searchProfile = await getSearchProfile();
    const { data } = await findCompanyJobs({ apiKey, model, fast, searchProfile, want, excludeUrls: excludeUrls || [] });
    return { ok: true, jobs: data.jobs };
  },

  // Autopilot: is this employer real (and the apply link official)? Cached per company for 30 days
  // when no specific apply URL is being checked.
  verifyEmployer: async ({ company, jobTitle, applyUrl, sourceUrl }) => {
    const key = (company || '').toLowerCase().replace(/\s+/g, ' ').trim();
    if (!key || /confidential|سري|غير معلن|undisclosed/i.test(key)) {
      return { ok: true, verdict: { legitimate: false, scam: true, officialDomain: '', applyUrlIsOfficial: false, evidence: '', redFlags: ['اسم الشركة غير معلن'] } };
    }
    const { employers = {} } = await chrome.storage.local.get('employers');
    const cached = employers[key];
    const fresh = cached && Date.now() - cached.at < 30 * 24 * 3600 * 1000;
    // Verdicts saved before the scam check existed are redone (an unknown-but-real company may now pass).
    if (fresh && !applyUrl && typeof cached.verdict.scam === 'boolean') return { ok: true, verdict: cached.verdict, cached: true };

    const { apiKey, model, fast } = await cfg('verifyEmployer');
    const { data } = await verifyEmployer({ apiKey, model, fast, company, jobTitle, applyUrl, sourceUrl });
    // Cache real conclusions only — a failed/empty research shouldn't block the company for 30 days.
    if (data.evidence?.trim()) {
      employers[key] = { at: Date.now(), verdict: { ...data, applyUrlIsOfficial: false } }; // URL verdicts aren't reused
      await chrome.storage.local.set({ employers });
    }
    return { ok: true, verdict: data };
  },

  // Autopilot: one decision on an application page. Hard safety rules are
  // enforced here in code, regardless of what the model returns.
  applyStep: async ({ job, history, snapshot, fields, strong }) => {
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
    const answers = await getAnswers();
    const { data, usage } = await decideApplyStep({ apiKey, model, fast, profile, searchProfile, answers, job, history, snapshot, fields });

    const FORBIDDEN = /log ?out|sign ?out|delete|withdraw|remove|unapply|un-apply|pay|password|copy|share|print|تسجيل الخروج|خروج|حذف|سحب|إلغاء التقديم|دفع|نسخ|مشاركة|طباعة/i;
    const btn = snapshot.buttons.find((b) => b.id === data.clickButton);
    const step = { ...data, routed }; // routed = a cheaper model decided; the panel may escalate
    if (data.clickButton && (!btn || FORBIDDEN.test(btn.text))) {
      step.clickButton = '';
      if (!step.fills.length && !step.uploadCvTo) {
        step.status = 'needs_user';
        step.message = 'ما عرفت أكمل بأمان — كمّل الخطوة هذي أنت.';
      }
    }
    const fieldIds = new Set(fields.map((f) => f.id));
    step.fills = step.fills.filter((f) => fieldIds.has(f.id));
    // Little-known employer: sensitive details never leave, whatever the model proposed.
    if (job?.privacy === 'limited') {
      const byId = new Map(fields.map((f) => [f.id, f]));
      step.fills = step.fills.filter((f) => {
        const fld = byId.get(f.id);
        return !SENSITIVE_FIELD.test(`${fld?.label || ''} ${fld?.group || ''}`);
      });
    }
    if (step.uploadCvTo && !snapshot.fileInputs.some((u) => u.id === step.uploadCvTo)) step.uploadCvTo = '';
    return { ok: true, step, usage };
  },

  // history*        — stage 5
};

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.target) return false; // addressed to the offscreen document or a UI page
  const handler = handlers[msg?.type];
  if (!handler) {
    sendResponse({ ok: false, error: `Unknown message type: ${msg?.type}` });
    return false;
  }
  handler(msg)
    .then(sendResponse)
    .catch((err) => {
      if (!(err instanceof UserFacingError)) console.error(err);
      sendResponse({ ok: false, error: String(err?.message || err) });
    });
  return true; // keep the channel open for the async response
});
