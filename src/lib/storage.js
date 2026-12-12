// Thin wrapper over chrome.storage.local. Everything stays on this device.

export const DEFAULT_MODEL = 'claude-opus-5-5';

export const MODELS = [
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5 لكل شي (الأدق والأغلى)' },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5 لكل شي (أرخص وأسرع)' },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5 لكل شي (الأرخص)' },
];

export async function getSettings() {
  const { settings } = await chrome.storage.local.get('settings');
  return { apiKey: '', model: DEFAULT_MODEL, fastMode: false, autoRoute: true, engine: 'gemini', geminiKey: '', localModel: '', collectTraining: false,...(settings || {}) };
}

// Which documents the user has uploaded (name + date only; the files themselves aren't kept).
export async function getDocs() {
  const { docs } = await chrome.storage.local.get('docs');
  return docs || {};
}

export async function saveDoc(kind, info) {
  const docs = await getDocs();
  if (kind === 'education') {
    docs.education = [...(docs.education || []).filter((d) => d.name !== info.name), info].slice(-10);
  } else {
    docs[kind] = info;
  }
  await chrome.storage.local.set({ docs });
}

// The user's own CV file, kept on this device so it can be sent as-is (settings.cvMode = 'original').
export async function getOriginalCv() {
  const { originalCv } = await chrome.storage.local.get('originalCv');
  return originalCv || null; // { name, base64, at }
}

export async function saveOriginalCv(cv) {
  await chrome.storage.local.set({ originalCv: cv });
}

export async function saveSettings(patch) {
  const current = await getSettings();
  const settings = { ...current, ...patch };
  await chrome.storage.local.set({ settings });
  return settings;
}

export async function getProfile() {
  const { profile } = await chrome.storage.local.get('profile');
  return profile || null;
}

export async function saveProfile(profile) {
  await chrome.storage.local.set({ profile, profileUpdatedAt: new Date().toISOString() });
  await chrome.storage.local.remove('analyses'); // old analyses no longer reflect the profile
}

// Run plan: which sites, how many on each, and the total for one run.
export const DEFAULT_RUN_PLAN = {
  total: 15,
  companySites: true, // after the sites, search official company career sites until the total
  allowConfidential: false, // apply to "confidential company" posts (only on the job board itself)
  sites: [
    { id: 'jadarat', enabled: true, quota: 5 },
    { id: 'bayt', enabled: true, quota: 5 },
    { id: 'linkedin', enabled: true, quota: 5 },
    { id: 'sandbox', enabled: false, quota: 3 }, // built-in simulator for testing; off unless turned on
  ],
};

export const BUILTIN_SITES = DEFAULT_RUN_PLAN.sites.map((s) => s.id);

export async function getRunPlan() {
  const { runPlan } = await chrome.storage.local.get('runPlan');
  if (!runPlan) return { ...structuredClone(DEFAULT_RUN_PLAN), removed: [] };
  // Built-in sites introduced after the plan was saved are listed but OFF — the user didn't choose
  // them. Built-ins the user deleted stay deleted (plan.removed). Custom sites are kept as saved.
  const removed = runPlan.removed || [];
  const sites = [...runPlan.sites];
  for (const s of DEFAULT_RUN_PLAN.sites) {
    if (!sites.some((x) => x.id === s.id) && !removed.includes(s.id)) sites.push({ ...s, enabled: false });
  }
  return { companySites: true, allowConfidential: false, ...runPlan, removed, sites };
}

/** Put a search title into a custom site's link: words-with-dashes in the path, encoded in the query. */
export function fillQuery(searchUrl, q) {
  const at = searchUrl.indexOf('{q}');
  if (at < 0) return searchUrl;
  const inPath = !searchUrl.slice(0, at).includes('?');
  const value = inPath
    ? encodeURIComponent(q.trim().toLowerCase().replace(/\s+/g, '-'))
    : encodeURIComponent(q.trim()).replace(/%20/g, '+');
  return searchUrl.replace('{q}', value);
}

/**
 * A user-added job site. `searchUrl` is a results-page link; if the word the user searched for is
 * given, it is replaced by {q} so we can search with each target title. Returns { site } or { error }.
 */
export function makeCustomSite({ name, url, word }) {
  let u;
  try { u = new URL(String(url || '').trim()); } catch { return { error: 'الرابط غير صحيح.' }; }
  if (u.protocol !== 'https:') return { error: 'لازم الرابط يبدأ بـ https.' };
  let searchUrl = u.href;
  const w = String(word || '').trim();
  if (w) {
    const variants = [encodeURIComponent(w), encodeURIComponent(w).replace(/%20/g, '+'), w.replace(/\s+/g, '+'), w.replace(/\s+/g, '-'), w];
    const hit = variants.find((v) => searchUrl.toLowerCase().includes(v.toLowerCase()));
    if (!hit) return { error: `ما لقيت كلمة "${w}" داخل الرابط. تأكد إنه رابط صفحة النتائج بعد البحث.` };
    const at = searchUrl.toLowerCase().indexOf(hit.toLowerCase());
    searchUrl = `${searchUrl.slice(0, at)}{q}${searchUrl.slice(at + hit.length)}`;
  }
  const id = `custom-${u.hostname.replace(/^www\./, '').replace(/[^a-z0-9]+/gi, '-')}-${Date.now().toString(36)}`;
  return { site: { id, custom: true, name: String(name || '').trim() || u.hostname.replace(/^www\./, ''), searchUrl, enabled: true, quota: 3 } };
}

// Ready-made job boards the user can add with one click (search links checked in Tawzeef Assistant).
// They run as custom sites: same trust rules, {q} becomes each target title.
export const SITE_PRESETS = [
  { name: 'GulfTalent', url: 'https://www.gulftalent.com/saudi-arabia/jobs/title/accountant', word: 'accountant' },
  { name: 'Naukrigulf', url: 'https://www.naukrigulf.com/accountant-jobs-in-saudi-arabia', word: 'accountant' },
  { name: 'Indeed', url: 'https://sa.indeed.com/jobs?q=accountant&sort=date&fromage=30', word: 'accountant', note: 'قد يطلب اختبار تحقق بشري — تكمله أنت' },
];

export async function saveRunPlan(runPlan) {
  await chrome.storage.local.set({ runPlan });
}

// Answers the user typed into application questions while the autopilot was paused.
// Reused next time so the same question doesn't stop the run again.
// Saved answers stay on this device (ID / IBAN included, so the user types them once). One-time
// secrets and card numbers are never kept.
const SENSITIVE_LABEL = /password|كلمة المرور|كلمة السر|otp|verification|رمز التحقق|رمز التفعيل|كود|cvv|cvc|card number|رقم البطاقة|بطاقة ائتمان|بطاقة الائتمان|credit card/i;

const CONSENT = /agree|consent|terms|privacy|conditions|أوافق|موافق|الشروط|الأحكام|الخصوصية|إقرار|أقر/i;

export async function getAnswers() {
  const { answers = [] } = await chrome.storage.local.get('answers');
  // An "answer" that only repeats its question (an old misread radio) is no answer; agreeing to terms /
  // privacy is the user's call on each site, never a saved answer (older saves are ignored too).
  return answers.filter((a) => a.answer !== a.question && !CONSENT.test(`${a.question} ${a.answer}`));
}

export async function addAnswers(list) {
  const answers = await getAnswers();
  for (const { question, answer } of list) {
    if (!question || !answer || answer === question || SENSITIVE_LABEL.test(question)) continue;
    const key = question.toLowerCase().replace(/\s+/g, ' ').trim();
    const i = answers.findIndex((a) => a.key === key);
    const item = { key, question, answer, at: new Date().toISOString() };
    if (i >= 0) answers[i] = item; else answers.unshift(item);
  }
  await chrome.storage.local.set({ answers: answers.slice(0, 200) });
}

// Lessons learned: a problem the agent got stuck on and the fix that got the application through.
// Shared across sites, so a new site doesn't repeat an old mistake. Local only, newest first.
export async function getLessons() {
  const { lessons } = await chrome.storage.local.get('lessons');
  return Array.isArray(lessons) ? lessons : [];
}

export async function addLessons(list) {
  const lessons = await getLessons();
  for (const { problem, fix, site } of list) {
    if (!problem || !fix) continue;
    const key = `${problem}|${fix}`.toLowerCase().replace(/\s+/g, ' ').trim();
    const i = lessons.findIndex((l) => l.key === key);
    const item = { key, problem, fix, site: site || '', worked: (i >= 0 ? lessons[i].worked || 1 : 0) + 1, at: new Date().toISOString() };
    if (i >= 0) lessons.splice(i, 1);
    lessons.unshift(item);
  }
  await chrome.storage.local.set({ lessons: lessons.slice(0, 40) });
}

export async function getSearchProfile() {
  const { searchProfile } = await chrome.storage.local.get('searchProfile');
  return searchProfile || null;
}

export async function saveSearchProfile(searchProfile) {
  await chrome.storage.local.set({ searchProfile });
  await chrome.storage.local.remove('analyses');
}

// Analyses cached per job URL so re-opening a job doesn't cost another call.
const MAX_CACHED_ANALYSES = 300;

export function normalizeJobUrl(url) {
  try {
    const u = new URL(url);
    // Drop only tracking/UI params; everything else may identify the job
    // (Jadarat's ?Param=..., Workday/Greenhouse ids, LinkedIn currentJobId...).
    const TRACKING = /^(utm_.*|ref|refid|referer|src|source|trk|trackingid|position|pagenum|originalsubdomain|lipi|eBP|gclid|fbclid|from_job_search|jobtab|isfromjobfair)$/i;
    const params = new URLSearchParams();
    [...u.searchParams.keys()].sort().forEach((k) => { if (!TRACKING.test(k)) params.set(k, u.searchParams.get(k)); });
    const q = params.toString();
    return `${u.origin}${u.pathname.replace(/\/+$/, '')}${q ? `?${q}` : ''}`;
  } catch {
    return url;
  }
}

import { ANALYSIS_RULES } from './fit.js'; // analyses made under older rules are redone

// "The page says applying is closed" (decided in code, no model call). Version 1 of that check took a
// closing-date label ("تاريخ انتهاء التقديم: …") for "closed": its verdicts are read again.
export const CLOSED_SUMMARY = 'الصفحة تقول التقديم غير متاح — تخطيت';

export async function getCachedAnalysis(url) {
  const { analyses = {} } = await chrome.storage.local.get('analyses');
  const a = analyses[normalizeJobUrl(url)];
  if (a?.summary === CLOSED_SUMMARY && a.closedCheck !== 2) return null;
  return a && a.rules === ANALYSIS_RULES ? a : null;
}

export async function cacheAnalysis(url, analysis) {
  const { analyses = {} } = await chrome.storage.local.get('analyses');
  analyses[normalizeJobUrl(url)] = { ...analysis, rules: ANALYSIS_RULES, analyzedAt: new Date().toISOString() };
  const keys = Object.keys(analyses);
  if (keys.length > MAX_CACHED_ANALYSES) {
    keys
      .sort((a, b) => analyses[a].analyzedAt.localeCompare(analyses[b].analyzedAt))
      .slice(0, keys.length - MAX_CACHED_ANALYSES)
      .forEach((k) => delete analyses[k]);
  }
  await chrome.storage.local.set({ analyses });
}
