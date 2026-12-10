// Applications log: prevents duplicates and enforces the daily limit. Local only.
import { ANALYSIS_RULES } from './fit.js';

const KEY = 'applications';

export async function getApplications() {
  const { [KEY]: list = [] } = await chrome.storage.local.get(KEY);
  return list;
}

export async function recordApplication(entry) {
  const list = await getApplications();
  const key = `${entry.site}:${entry.id || entry.url}`;
  const i = list.findIndex((a) => `${a.site}:${a.id || a.url}` === key);
  const item = { ...entry, date: new Date().toISOString() };
  if (i >= 0) list[i] = { ...list[i], ...item };
  else list.unshift(item);
  await chrome.storage.local.set({ [KEY]: list.slice(0, 2000) });
  return item;
}

export async function hasApplied(site, id) {
  const list = await getApplications();
  return list.some((a) => a.site === site && a.id === id && a.status === 'applied');
}

// Same posting on another board (e.g. Bayt and LinkedIn): same company + same title.
const norm = (s) => String(s || '').toLowerCase().replace(/\(سرية\)/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const knownCompany = (c) => norm(c) && !/confidential|سري|غير معلن|undisclosed/i.test(c);

/** Applied to this job before — on this site (same id) or on any site (same company + title). */
export async function alreadyApplied(site, job) {
  const list = await getApplications();
  const sameElsewhere = (a) => knownCompany(job.company) && norm(a.company) === norm(job.company) && norm(a.title) === norm(job.title);
  return list.some((a) => a.status === 'applied' && ((a.site === site && a.id === job.id) || sameElsewhere(a)));
}

// ---------- jobs we decided to skip (not a fit, untrusted employer, closed...) ----------
// Remembered for a month so later runs don't spend time and tokens re-checking them.
const SKIP_KEY = 'skippedJobs';
const SKIP_DAYS = 30;
const MAX_SKIPPED = 3000;
const skipKey = (site, job) => `${site}:${job.id || job.url}`;

export async function rememberSkip(site, job, why) {
  const { [SKIP_KEY]: map = {} } = await chrome.storage.local.get(SKIP_KEY);
  map[skipKey(site, job)] = { why: String(why || '').slice(0, 120), at: Date.now(), rules: ANALYSIS_RULES };
  const keys = Object.keys(map);
  if (keys.length > MAX_SKIPPED) {
    keys.sort((a, b) => map[a].at - map[b].at).slice(0, keys.length - MAX_SKIPPED).forEach((k) => delete map[k]);
  }
  await chrome.storage.local.set({ [SKIP_KEY]: map });
}

const CLOSED_FIX_AT = Date.UTC(2026, 11, 10); // version 2 of the "applying is closed" check (job-status.js)

/** Why we skipped this job in the last month, or null. */
export async function recentlySkipped(site, job) {
  const { [SKIP_KEY]: map = {} } = await chrome.storage.local.get(SKIP_KEY);
  const hit = map[skipKey(site, job)];
  // "0%" skips from before the closing-date fix may be open jobs misread as closed: looked at again
  // (a job that really scored 0 is skipped again from its saved analysis, at no cost).
  if (hit?.why === '0% غير مناسبة' && hit.at < CLOSED_FIX_AT) return null;
  const fresh = hit && hit.rules === ANALYSIS_RULES && Date.now() - hit.at < SKIP_DAYS * 24 * 3600 * 1000;
  return fresh ? hit.why : null;
}

/** Forget skipped jobs (used when the fit rules change). */
export async function clearSkipped() {
  await chrome.storage.local.remove(SKIP_KEY);
}

// Local calendar day (the user's timezone), not UTC.
const localDay = (d) => new Date(d).toLocaleDateString('en-CA');

export async function appliedToday() {
  const list = await getApplications();
  const day = localDay(Date.now());
  return list.filter((a) => a.status === 'applied' && localDay(a.date) === day).length;
}
