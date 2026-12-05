// Lessons shared between all users of the tool (see server/lessons-relay):
//  - what this install learned goes to the relay, after the same check the relay runs (nothing personal,
//    nothing about sending / paying / identity);
//  - lessons approved for everyone (they worked for 3 different users) are pulled from the GitHub repo once a day;
//  - lessons still on trial for a site are tried here, and reported back when the job then got through.
// Off with settings.shareLessons === false. Every call is best effort: a network problem never stops a run.
import { checkLesson } from '../../server/lessons-relay/lesson-check.js';

export const RELAY = 'https://lessons-relay-production.up.railway.app';
const APPROVED = 'https://raw.githubusercontent.com/iNearo/saudi-job-assistant/main/lessons/approved.json';
const DAY = 24 * 60 * 60 * 1000;

const enabled = async () => (await chrome.storage.local.get('settings')).settings?.shareLessons !== false;

// A random id for this install (no account, nothing about the user): lets the relay count different users.
async function installId() {
  const { installId: id } = await chrome.storage.local.get('installId');
  if (id) return id;
  const fresh = crypto.randomUUID();
  await chrome.storage.local.set({ installId: fresh });
  return fresh;
}

// The user's own values: a lesson that mentions any of them never leaves the machine.
// Values many people share (a lesson may well say 'pick Saudi Arabia'): not personal on their own.
const COMMON = /^(yes|no|true|false|male|female|saudi|saudi arabia|ksa|english|arabic|riyadh|jeddah|dammam|bachelor|bachelors|master|masters|diploma|full[- ]time|part[- ]time|onsite|remote|hybrid|ذكر|أنثى|سعودي|السعودية|نعم|لا)$/i;

async function personalValues() {
  const { profile } = await chrome.storage.local.get('profile');
  // Every short value in the profile (name, e-mail, phone, city, employers, school…), however it's stored.
  const out = [];
  const walk = (v) => {
    if (typeof v === 'string') { if (v.trim().length >= 4 && v.length <= 60 && !COMMON.test(v.trim())) out.push(v); }
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(profile);
  return out;
}

const post = (path, body) => fetch(`${RELAY}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  .then((r) => r.json()).catch(() => null);

/** Send what this install learned (each lesson checked first; failing ones stay local). */
export async function shareLessons(list) {
  if (!(await enabled())) return { sent: 0, kept: list.length };
  const [install, personal] = await Promise.all([installId(), personalValues()]);
  let sent = 0;
  for (const l of list) {
    const c = checkLesson(l, personal);
    if (!c.ok) continue;
    const r = await post('/v1/lessons', { install, ...c.lesson });
    if (r?.ok) sent++;
  }
  return { sent, kept: list.length - sent };
}

/** Lessons approved for everyone, refreshed from GitHub once a day (checked again on arrival). */
export async function approvedLessons() {
  if (!(await enabled())) return [];
  const { sharedLessons: cache } = await chrome.storage.local.get('sharedLessons');
  if (cache && Date.now() - cache.at < DAY) return cache.lessons;
  try {
    const r = await fetch(APPROVED, { cache: 'no-store' });
    if (!r.ok) throw new Error(String(r.status));
    const data = await r.json();
    const lessons = (data.lessons || []).map((l) => checkLesson(l)).filter((c) => c.ok).map((c) => ({ ...c.lesson, shared: 'approved' }));
    await chrome.storage.local.set({ sharedLessons: { at: Date.now(), lessons } });
    return lessons;
  } catch {
    return cache?.lessons || [];
  }
}

const trialCache = new Map(); // site -> {at, lessons}

/** Lessons still on trial for this site (a few, best first), checked again on arrival. */
export async function trialLessons(site) {
  if (!site || !(await enabled())) return [];
  const hit = trialCache.get(site);
  if (hit && Date.now() - hit.at < 30 * 60 * 1000) return hit.lessons;
  let lessons = [];
  try {
    const r = await fetch(`${RELAY}/v1/trial?site=${encodeURIComponent(site)}`).then((x) => x.json());
    lessons = (r?.lessons || []).map((l) => ({ id: l.id, c: checkLesson(l) })).filter((x) => x.c.ok && x.id).map((x) => ({ ...x.c.lesson, id: x.id, shared: 'trial' }));
  } catch { /* offline: none */ }
  trialCache.set(site, { at: Date.now(), lessons });
  return lessons;
}

/** The job on this site got through while these trial lessons were in use. */
export async function reportWorked(ids) {
  if (!ids?.length || !(await enabled())) return;
  await post('/v1/worked', { install: await installId(), ids: [...new Set(ids)].slice(0, 10) });
}

/** Host of a page, without www. */
export const siteOf = (url) => { try { return new URL(url).host.replace(/^www\./, ''); } catch { return ''; } };
