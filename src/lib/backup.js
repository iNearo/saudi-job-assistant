// Backup and restore of everything the user has set up (chrome.storage.local, this device only).
// Adapted from Tawzeef Assistant's backup (same idea: one JSON file + SHA-256 check, validate
// everything before writing, merge or replace, one undo point).
// Never exported: the password vault (its key is non-extractable, so the ciphertext is useless
// on another device), caches, run state, dev data. API keys only when the user ticks the box.

export const FORMAT = 'saudi-job-assistant-backup';
export const VERSION = 1;
const MAX_CHARS = 300 * 1024 * 1024;
const UNDO = 'restoreUndo';

// key -> [label, shape check]
const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const arrOf = (f) => (v) => Array.isArray(v) && v.every(f);
const B64 = /^[A-Za-z0-9+/=\s]*$/;
export const KEYS = {
  profile: ['بياناتي', isObj],
  profileUpdatedAt: ['تاريخ تعديل بياناتي', (v) => typeof v === 'string'],
  settings: ['الإعدادات', isObj],
  docs: ['قائمة الوثائق', isObj],
  originalCv: ['ملف سيرتك الأصلي', (v) => isObj(v) && typeof v.name === 'string' && typeof v.base64 === 'string' && B64.test(v.base64)],
  runPlan: ['خطة التشغيل', isObj],
  searchProfile: ['ملف البحث', isObj],
  answers: ['إجاباتي المحفوظة', arrOf((a) => isObj(a) && typeof a.question === 'string')],
  lessons: ['الدروس المتعلّمة', arrOf(isObj)],
  applications: ['سجل التقديمات', arrOf(isObj)],
  skippedJobs: ['الوظائف المتخطّاة', (v) => isObj(v) || Array.isArray(v)],
  siteAccounts: ['حساباتي في المواقع', isObj],
  accountReviewed: ['مراجعة الحسابات', isObj],
  profilePages: ['صفحات الملف في المواقع', isObj],
  atsLinks: ['روابط أنظمة التوظيف', isObj],
  employers: ['فحص جهات التوظيف', isObj],
  profileOffered: ['حالة عرض الملف', (v) => typeof v === 'boolean' || isObj(v)],
};
const SECRET_SETTINGS = ['apiKey', 'geminiKey', 'customKey'];

const clone = (x) => (x === undefined ? undefined : structuredClone(x));
const empty = (v) => v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length);

export async function sha256(text) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const countsOf = (d) => ({
  applications: Array.isArray(d.applications) ? d.applications.length : 0,
  answers: Array.isArray(d.answers) ? d.answers.length : 0,
  lessons: Array.isArray(d.lessons) ? d.lessons.length : 0,
  profile: d.profile ? 1 : 0,
  cv: d.originalCv ? 1 : 0,
});

/** Builds the backup envelope from a storage snapshot (pure: `all` is chrome.storage.local.get(null)). */
export async function buildBackup(all, { includeKeys = false, extVersion = '' } = {}) {
  const data = {};
  for (const k of Object.keys(KEYS)) if (all[k] !== undefined) data[k] = clone(all[k]);
  if (data.settings && !includeKeys) for (const k of SECRET_SETTINGS) if (k in data.settings) data.settings[k] = '';
  return {
    format: FORMAT, version: VERSION, extVersion, createdAt: new Date().toISOString(),
    includesKeys: !!includeKeys, counts: countsOf(data), sha256: await sha256(JSON.stringify(data)), data,
  };
}

const noProto = (x, depth = 0) => {
  if (!x || typeof x !== 'object' || depth > 14) return true;
  for (const k of Object.keys(x)) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') return false;
    if (!noProto(x[k], depth + 1)) return false;
  }
  return true;
};

/** Text or object -> { ok, errors, warnings, env, summary }. Nothing is written here. */
export async function validateBackup(input) {
  const errors = []; const warnings = [];
  let env = input;
  if (typeof input === 'string') {
    if (input.length > MAX_CHARS) return { ok: false, errors: ['الملف كبير جداً.'], warnings };
    try { env = JSON.parse(input); } catch { return { ok: false, errors: ['الملف مو JSON سليم (يمكن مقطوع أو تالف).'], warnings }; }
  }
  if (!isObj(env) || env.format !== FORMAT) return { ok: false, errors: ['هذا الملف مو نسخة احتياطية من مساعد التقديم.'], warnings };
  if (!Number.isInteger(env.version) || env.version > VERSION) return { ok: false, errors: ['النسخة من إصدار أحدث — حدّث الإضافة أولاً.'], warnings };
  if (!isObj(env.data)) return { ok: false, errors: ['ما فيه بيانات داخل الملف.'], warnings };
  if ((await sha256(JSON.stringify(env.data))) !== env.sha256) errors.push('بصمة الملف ما تطابق محتواه — الملف تغيّر أو تلف بعد التصدير.');
  if (!noProto(env.data)) errors.push('الملف فيه مفاتيح غير مسموحة.');
  const data = {}; const skipped = [];
  for (const [k, v] of Object.entries(env.data)) {
    if (!KEYS[k]) { skipped.push(k); continue; }
    if (!KEYS[k][1](v)) { errors.push(`قسم «${KEYS[k][0]}» شكله غير صحيح.`); continue; }
    data[k] = v;
  }
  if (skipped.length) warnings.push(`تجاهلت ${skipped.length} قسم مو معروف: ${skipped.slice(0, 4).join('، ')}.`);
  if (!Object.keys(data).length) errors.push('ما لقيت بيانات أقدر أستوردها.');
  return {
    ok: !errors.length, errors, warnings, env: { ...env, data },
    summary: { createdAt: env.createdAt, extVersion: env.extVersion, includesKeys: !!env.includesKeys, counts: countsOf(data), sections: Object.keys(data).map((k) => KEYS[k][0]) },
  };
}

// ---------- merge: what is on this device wins; the backup fills what's missing ----------
const fillEmpty = (cur, inc) => { const o = { ...cur }; for (const [k, v] of Object.entries(inc || {})) if (empty(o[k]) && !empty(v)) o[k] = v; return o; };
// settings: the backup wins where it has a value (a fresh install only has defaults), but an
// empty key in the backup never erases a key you already have.
const overrideSettings = (cur, inc) => { const o = { ...(cur || {}) }; for (const [k, v] of Object.entries(inc || {})) if (!empty(v) || !(k in o)) o[k] = v; return o; };
const time = (x) => Date.parse(x?.date || x?.at || '') || 0;
function mergeList(cur, inc, keyOf) {
  const out = [...(cur || [])]; const idx = new Map(out.map((x, i) => [keyOf(x), i]));
  for (const x of inc) {
    const k = keyOf(x);
    if (!idx.has(k)) { idx.set(k, out.length); out.push(x); } else if (time(x) > time(out[idx.get(k)])) out[idx.get(k)] = x;
  }
  return out.sort((a, b) => time(b) - time(a));
}
const appKey = (a) => `${a.site}:${a.id || a.url}`;
const textKey = (x) => x.key || `${x.question || x.problem}|${x.answer || x.fix}`;

export function mergeKey(key, cur, inc) {
  if (cur === undefined || cur === null) return inc;
  switch (key) {
    case 'profile': return isObj(cur) ? fillEmpty(cur, inc) : inc;
    case 'settings': return overrideSettings(cur, inc);
    case 'originalCv': case 'profileUpdatedAt': case 'profileOffered': return cur;
    case 'applications': return mergeList(cur, inc, appKey).slice(0, 2000);
    case 'answers': return mergeList(cur, inc, textKey).slice(0, 200);
    case 'lessons': return mergeList(cur, inc, textKey).slice(0, 40);
    default:
      if (isObj(cur) && isObj(inc)) return { ...inc, ...cur };
      if (Array.isArray(cur) && Array.isArray(inc)) return [...cur, ...inc.filter((x) => !cur.some((c) => JSON.stringify(c) === JSON.stringify(x)))];
      return cur;
  }
}

function replaceKey(key, cur, inc) {
  if (key !== 'settings' || !isObj(cur)) return inc;
  const s = clone(inc);
  for (const k of SECRET_SETTINGS) if (empty(s[k]) && !empty(cur[k])) s[k] = cur[k]; // a backup without keys keeps yours
  return s;
}

/** Writes a validated envelope. mode: 'merge' | 'replace'. Keeps one undo point. */
export async function restoreBackup(env, { mode = 'merge' } = {}) {
  if (!['merge', 'replace'].includes(mode)) throw new Error('طريقة استعادة غير معروفة.');
  const cur = await chrome.storage.local.get(null);
  if (cur.runActive) throw new Error('أوقف التشغيل أولاً ثم أعد الاستيراد.');
  const write = {};
  for (const [k, v] of Object.entries(env.data)) {
    write[k] = mode === 'merge' ? mergeKey(k, clone(cur[k]), clone(v)) : replaceKey(k, clone(cur[k]), clone(v));
  }
  const prev = {}; const absent = [];
  for (const k of Object.keys(write)) { if (k in cur) prev[k] = cur[k]; else absent.push(k); }
  await chrome.storage.local.set({ [UNDO]: { at: Date.now(), mode, prev, absent } });
  try {
    await chrome.storage.local.set(write);
    if ('profile' in write) await chrome.storage.local.remove('analyses'); // old analyses no longer match
  } catch (e) {
    await chrome.storage.local.set(prev).catch(() => {});
    if (absent.length) await chrome.storage.local.remove(absent).catch(() => {});
    throw new Error(`تعذّر الحفظ، رجّعت بياناتك كما كانت: ${String(e.message || e).slice(0, 100)}`);
  }
  return { mode, written: Object.keys(write).map((k) => KEYS[k][0]) };
}

export async function undoInfo() {
  const { [UNDO]: u } = await chrome.storage.local.get(UNDO);
  return u ? { at: u.at, mode: u.mode } : null;
}

export async function undoRestore() {
  const { [UNDO]: u } = await chrome.storage.local.get(UNDO);
  if (!u) throw new Error('ما فيه استعادة أتراجع عنها.');
  await chrome.storage.local.set(u.prev);
  if (u.absent.length) await chrome.storage.local.remove(u.absent);
  await chrome.storage.local.remove(UNDO);
}

/** Collects this device's data and returns { name, text } for download. */
export async function exportBackup({ includeKeys = false } = {}) {
  const all = await chrome.storage.local.get(null);
  const env = await buildBackup(all, { includeKeys, extVersion: chrome.runtime.getManifest().version });
  const day = new Date().toISOString().slice(0, 10);
  return { name: `saudi-job-assistant-backup-${day}.json`, text: JSON.stringify(env) };
}
