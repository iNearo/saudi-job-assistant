// Autopilot: one button runs the plan — each site up to its quota, in order, until the
// run total; then (optionally) official company career sites found by web search.
// Runs in the side panel (needs DOMParser and the PDF library); the panel must stay open.
// Pauses with an alert whenever the user is needed (first login, verification codes,
// CAPTCHA, questions the profile can't answer, LinkedIn's final Submit).

import * as bayt from '../lib/sites/bayt.js';
import * as jadarat from '../lib/sites/jadarat.js';
import * as linkedin from '../lib/sites/linkedin.js';
import * as companies from '../lib/sites/companies.js';
import { shareLessons, trialLessons, reportWorked } from '../lib/shared-lessons.js';
import { getSearchProfile, getProfile, getCachedAnalysis, getRunPlan, addAnswers, addLessons, fillQuery, getSettings, getOriginalCv } from '../lib/storage.js';
import { recordApplication, getApplications, alreadyApplied, rememberSkip, recentlySkipped } from '../lib/applications.js';
import { buildResumePdf, resumeFileName } from '../lib/resume-pdf.js';
import { readJobPage } from '../content/adapters/generic.js';
import { collectFormFields, applyFormFill, markFieldStates } from '../content/form-fill.js';
import { optionAlternatives } from '../lib/option-match.js';
import { readGmailCode, typeCode } from '../content/page-agent.js';
import { snapshotPage, clickButton, clickSignupLink, uploadFile, simulatorInboxCode, loginWithCredentials, fillNewPassword, loginState, findProfileLink, collectJobLinks, findNextPage, findSearchTemplate } from '../content/page-agent.js';
import { getCredential, saveCredential, deleteCredential, generatePassword, siteKey } from '../lib/vault.js';
import { MIN_APPLY_SCORE } from '../lib/fit.js';
import { showActivity, highlightTarget, pointAtFields, scrollToMain, markButtons, pageHtml, dismissOverlays, scrollPage, markStopButton, watchUser } from '../content/activity-overlay.js';
import { pageFuncName, sandboxJobs, sandboxOpenApply } from '../content/page-funcs.js';
import { searchUrl, verifyQueries, companyJobQueries, readSearchResults, formatNotes, JOB_BOARDS } from '../lib/web-search.js';
import { debugLog } from '../lib/debug-log.js';

const MAX_STEPS_PER_JOB = 16; // includes up to MAX_RECOVERIES fix-ups
const MAX_RECOVERIES = 4;
const ANALYZE_CONCURRENCY = 4;
const PAUSE_BETWEEN_APPLICATIONS_MS = 2500;
// Pages per title: keep going until the site has no more pages (or the count is reached).
// This is only a safety stop for sites that would serve the same page forever.
const MAX_PAGES = 40;
const SITE_NAMES = { bayt: 'Bayt', jadarat: 'جدارات', linkedin: 'LinkedIn', company: 'مواقع الشركات', sandbox: 'المحاكي' };
const FINAL_SUBMIT = /submit application|^submit$|send application|إرسال الطلب|تقديم الطلب/i;

class Stopped extends Error {}
// The model account can't serve any request (no credit, bad key): every next job would fail the same way.
class AccountProblem extends Stopped {}
const ACCOUNT_DEAD = /credit balance is too low|purchase credits|insufficient_quota|exceeded your current quota|invalid x-api-key|authentication_error|api key not valid|API_KEY_INVALID|permission_denied/i;
class TestDone extends Stopped {}
// Dev tests have a ceiling on paid model calls, so a stuck test can't keep spending.
class SpendCap extends Stopped {}
const MODEL_CALLS = new Set(['analyzeJob', 'applyStep', 'recoverStep', 'verifyEmployer', 'tailorResume', 'screenTitles', 'findCompanyJobs', 'planFormFill']);
const CAP_SITE_TEST = 60;
const CAP_PLAN_TEST = 150; // a no-submit test reached its job count (passes through per-job catches like a stop)
class DrySiteDone extends Stopped {} // dev mode: this site reached its send step — go on to the next site in the plan

// No-submit test on a real site (self-debugging loop): everything runs — search, analysis, opening,
// filling — but nothing that sends or saves is pressed.
// A bare "yes / OK" in a dialog about applying sends it too (Jadarat: تقديم → "هل تريد التقديم؟" نعم).
const CONFIRMS = /^s*(نعم|yes|ok|okay|موافق|متأكد|أنا متأكد|continue|متابعة)s*$/i;
const ABOUT_SENDING = /تقديم|التقديم|تقدم|apply|application|submit|إرسال|ارسال|تأكيد|confirm/i;
// What a page says once an application really went through.
const SENT_PROOF = /application (was )?(sent|submitted)|your application was|applied successfully|thank you for applying|thanks for applying|تم إرسال (طلبك|الطلب)|تم التقديم بنجاح|تم تقديم (طلبك|الطلب)|شكراً لتقديمك|شكرا لتقديمك|تم استلام طلبك/i;
const SENDS_OR_SAVES = /submit|send|apply|confirm|finish|done|save|register|sign ?up|create account|تقديم|تقدم|قدّم|إرسال|ارسال|أرسل|تأكيد|أكد|حفظ|احفظ|إنهاء|تسجيل|إنشاء حساب/i;
const TEST_JOBS = 2;
// A sign-in page's way to a new account, and a site saying the email already has one.
const SIGNUP_LINK = /^\s*(create (an |your )?account|sign ?up|register( now)?|new user|join( now)?|not registered|إنشاء حساب|انشاء حساب|حساب جديد|تسجيل جديد|سجّل الآن|سجل الآن|مستخدم جديد)/i;
const ALREADY_REGISTERED = /already (registered|exists|in use|have an account|taken)|email (address )?(is )?(already|taken)|account (already )?exists|مسجل مسبق|مسجّل مسبق|مستخدم من قبل|موجود مسبق|لديك حساب/i;
// Whether the user has an account on a site the tool didn't create ("user"): kept on this device.
const siteAccount = async (site) => ((await chrome.storage.local.get('siteAccounts')).siteAccounts || {})[site] || '';
const markSiteAccount = async (site) => {
  const { siteAccounts = {} } = await chrome.storage.local.get('siteAccounts');
  await chrome.storage.local.set({ siteAccounts: { ...siteAccounts, [site]: 'user' } });
};
const DRY_PER_SITE = 3; // dev run of the plan: send steps reached on a site before it counts as working

export function createAutopilot(emitToPanel) {
  let stopRequested = false;
  let running = false;
  let dryRun = false; // no-submit run (dev mode / tests): everything happens except sending
  let dryJobs = 0;
  let modelCalls = 0; // paid model calls this run (cached answers don't count)
  let callCap = Infinity;
  let dryLimit = Infinity; // jobs that reach the send step before the run ends
  let dryNextSite = false; // dev run of the plan: DRY_PER_SITE send steps reached = this site works, move on
  // A dev site test that is stopped (to load a fix) picks up where it was: jobs that already reached the
  // send step aren't redone, and the counts carry on. Cleared once the test's goal is reached.
  let testSite = null;
  let testDone = new Map(); // job key -> how it applied (easy / external / '')
  const saveTestProgress = () => testSite && chrome.storage.local.set({ devTestProgress: { site: testSite, count: testDone.size, kinds: { ...liKinds }, done: [...testDone] } }).catch(() => {});
  const liKinds = { easy: 0, external: 0 }; // LinkedIn dev tests: DRY_PER_SITE of each — Easy Apply and the company's own site
  let jobLessons = []; // fixes that worked during the current job, saved once it gets through
  let jobSite = ''; // the site the current job's form is on (for shared lessons)
  // Test page scoreboard: per site, how many jobs reached the send step on their own (ok), with the
  // user's help (helped), or didn't (failed), against a target. A site that keeps failing is left
  // after 2× its target tries, so one broken site doesn't hold up the rest.
  let scores = {};
  let curSite = '';
  let jobHelped = false; // the user sorted out a step of the current job
  const scoreOf = (id) => (scores[id] ||= { id, name: SITE_NAMES[id] || id, target: id === 'linkedin' ? 2 * DRY_PER_SITE : DRY_PER_SITE, ok: 0, helped: 0, failed: 0, why: [] });
  const outOfTries = (sc) => sc.ok >= sc.target || sc.ok + sc.helped + sc.failed >= 2 * sc.target;
  const showScores = () => {
    const sites = Object.values(scores).map((x) => ({ ...x, why: [...x.why] }));
    barScores = sites.filter((x) => x.id === curSite); // the bar shows only the site being worked on
    emit({ type: 'scores', sites });
    if (lastBar[0]) pageBar(...lastBar);
    chrome.storage.local.set({ devScores: { at: Date.now(), sites } }).catch(() => {});
  };
  // A job on the test run that didn't reach the send step.
  const countFail = (why) => {
    if (!dryNextSite || !curSite) return;
    // A posting that's gone (404, expired, closed) says nothing about the tool: not a failed try.
    if (/404|not found|no longer (available|accepting)|expired|غير موجود|لم تعد متاحة|انتهى|منتهي|مغلق|غير متاح/i.test(why || '')) return;
    const sc = scoreOf(curSite);
    sc.failed++;
    sc.why = [...sc.why, why].slice(-3);
    showScores();
    if (outOfTries(sc)) throw new DrySiteDone();
  };

  // A fix only becomes a lesson when the job then got through (sent, or reached the send step in a dry run).
  async function keepLessons() {
    // Lessons other users shared for this site, in use while the job got through: tell the relay they worked.
    if (jobSite) trialLessons(jobSite).then((l) => reportWorked(l.map((x) => x.id))).catch(() => {});
    if (!jobLessons.length) return;
    const list = jobLessons; jobLessons = [];
    await addLessons(list).catch(() => {});
    shareLessons(list.map((l) => ({ ...l, site: l.site || jobSite }))).catch(() => {}); // checked first; nothing personal leaves
    log('step', `تعلّمت ${list.length} درس من اللي صلّحته — بستخدمه في كل المواقع`);
    debugLog('run', { type: 'lessons-learned', lessons: list });
  }

  // [DRY-RUN STOP]: the job reached the step that would send (or save / create an account).
  // Nothing is pressed or recorded; a run of the plan then moves on to the next site.
  async function dryStop(job, what, history, url) {
    const filled = history.map((h) => h.did).filter(Boolean);
    log('step', `[DRY-RUN STOP] ${job.title}: وصلت لخطوة الإرسال النهائي (${what}) وما ضغطته`, { url: job.url });
    debugLog('run', { type: 'dry-run-stop', job: { title: job.title, company: job.company, url: job.url }, page: url, stoppedAt: what, steps: filled });
    stepper('fill', 'done');
    stepper('submit', 'skip', 'تجربة — ما انرسل');
    counts.review++;
    emit({ type: 'counts', ...counts });
    results.push({ site: job.site, siteName: SITE_NAMES[job.site], title: `${job.title} — تجربة (ما انرسل)`, company: job.company, url: job.url });
    await keepLessons();
    if (job.applyKind) liKinds[job.applyKind]++;
    if (testSite) { testDone.set(`${job.site}:${job.id || job.url}`, job.applyKind || ''); await saveTestProgress(); }
    if (++dryJobs >= dryLimit) throw new TestDone();
    if (dryNextSite && curSite) {
      const sc = scoreOf(curSite);
      if (jobHelped) sc.helped++; else sc.ok++; // only jobs it got through on its own count toward the target
      sc.kinds = { ...liKinds }; // LinkedIn: Easy Apply / company site so far (a later test picks up from here)
      showScores();
      log('step', `[DRY-RUN] ${sc.name}: ${sc.ok} من ${sc.target} وصلت لزر الإرسال لحالها${sc.helped ? `، ${sc.helped} بمساعدتك` : ''}${job.applyKind ? ` (Easy Apply ${liKinds.easy}، موقع الشركة ${liKinds.external})` : ''}`);
      if (outOfTries(sc)) throw new DrySiteDone();
    }
    return 'dry';
  }
  let waiter = null;
  let workTabId = null;

  // Everything the panel shows is mirrored on the work tab as a live bar (best effort — the page
  // may be navigating). Pauses that need the user are shown there too.
  let lastBar = ['', ''];
  let barScores = []; // test run: the per-site scoreboard, shown on the bar too
  let barTimer = null;
  const pageBar = (text, kind) => {
    lastBar = [String(text || ''), kind || ''];
    if (workTabId == null) return;
    // undefined isn't a valid executeScript argument; onPage is async, so any error becomes a rejection.
    const lines = barLines.filter((t) => t !== text);
    const mode = dryRun ? 'dry' : '';
    onPage(showActivity, [String(text || ''), kind || '', lines, mode, barScores]).catch(() => {}); // never let the bar stop the run
    // Kept for the next page of this tab: bar-boot.js draws it the moment that page starts.
    if (text) chrome.storage.session.set({ sjaBar: { tabId: workTabId, text: String(text), kind: kind || '', lines, mode, scores: barScores } }).catch(() => {});
  };
  // A page load drops the bar: draw it again the moment the new page is ready.
  chrome.tabs.onUpdated.addListener((id, info) => { if (barTimer && id === workTabId && info.status === 'complete' && lastBar[0]) pageBar(...lastBar); });
  const barLines = []; // the bar's short live log (kept here, so it survives page changes)
  const emit = (e) => {
    emitToPanel(e);
    debugLog('run', e); // every event of the run (debug bridge, when on)
    if (e.type === 'started') {
      barLines.length = 0;
      // The page may reload or navigate (and drop the bar and pointer): put them back every 1.5 s.
      // Same text = no retyping, so this only redraws what's missing.
      clearInterval(barTimer);
      chrome.scripting.registerContentScripts([{ id: 'sja-bar', js: ['content/bar-boot.js'], matches: ['<all_urls>'], runAt: 'document_start', persistAcrossSessions: false }])
        .then(() => debugLog('dev', { type: 'bar-boot', ok: true }))
        .catch((err) => debugLog('dev', { type: 'bar-boot', ok: false, error: String(err?.message || err) })); // 'Duplicate script ID' = already on
      barTimer = setInterval(() => { if (lastBar[0]) pageBar(...lastBar); }, 1000);
    }
    if (e.type === 'finished') {
      clearInterval(barTimer); barTimer = null;
      chrome.storage.session.remove('sjaBar').catch(() => {});
      chrome.scripting.unregisterContentScripts({ ids: ['sja-bar'] }).catch(() => {});
    }
    if (e.type === 'log' && e.kind !== 'error') { barLines.push(e.text); if (barLines.length > 40) barLines.shift(); }
    if (e.type === 'phase') pageBar(e.text);
    else if (e.type === 'log' && e.kind !== 'error') pageBar(e.text, e.kind);
    else if (e.type === 'needs_user') pageBar(`محتاجك: ${e.message}`, 'skipped');
    else if (e.type === 'finished') pageBar('');
  };
  const counts = { applied: 0, skipped: 0, review: 0 };
  const results = [];
  let plan = null; // run plan for the current run

  // ---------- basics ----------
  const checkStop = () => { if (stopRequested) throw new Stopped(); };
  const sleep = (ms) => new Promise((resolve) => {
    const started = Date.now();
    const iv = setInterval(() => { if (stopRequested || Date.now() - started >= ms) { clearInterval(iv); resolve(); } }, 200);
  });
  const log = (kind, text, extra = {}) => emit({ type: 'log', kind, text, ...extra });
  const bump = (k, n = 1) => { counts[k] += n; emit({ type: 'counts', ...counts }); };
  const stepper = (key, state, note) => emit({ type: 'step', key, state, note });

  // Stop must act at once, even while a model call or a rate-limit wait is still running:
  // anything raced against this gives up the moment the user presses stop.
  const stopWaiters = new Set();
  async function raceStop(promise) {
    let reject;
    const gate = new Promise((_, r) => { reject = r; if (stopRequested) r(new Stopped()); else stopWaiters.add(r); });
    try { return await Promise.race([promise, gate]); } finally { stopWaiters.delete(reject); }
  }

  // The background worker can be stopped mid-request (Chrome caps one request at 5 minutes), and a
  // too-slow built-in model steps down a size: both are worth one more try with a fresh request.
  const WORKER_GONE = /message channel closed|Receiving end does not exist|message port closed|Extension context invalidated/i;
  async function send(msg, retried = false) {
    let res;
    try {
      res = await raceStop(chrome.runtime.sendMessage(msg));
    } catch (err) {
      if (err instanceof Stopped || !WORKER_GONE.test(String(err?.message || err))) throw err;
      if (retried) throw new Error('الخدمة الخلفية للإضافة توقفت أثناء الطلب (غالباً النموذج أبطأ من اللازم على جهازك). جرّب Gemini أو نموذج أخف من الإعدادات.');
      log('step', 'الخدمة الخلفية توقفت — أعيد الطلب…');
      await sleep(800);
      return send(msg, true);
    }
    if (!res?.ok) {
      if (!retried && /بطيء جداً.*حجم أصغر/.test(res?.error || '')) {
        log('step', 'النموذج المدمج بطيء — أعيدها بحجم أصغر');
        return send(msg, true);
      }
      if (ACCOUNT_DEAD.test(res?.error || '')) {
        throw new AccountProblem(/credit|quota|purchase/i.test(res.error)
          ? 'رصيد حساب النموذج خلص — اشحن الرصيد (أو بدّل النموذج من الإعدادات) وبعدها شغّل من جديد.'
          : 'مفتاح النموذج مرفوض — تأكد منه في الإعدادات وبعدها شغّل من جديد.');
      }
      throw new Error(res?.error || 'خطأ غير معروف');
    }
    if (MODEL_CALLS.has(msg.type) && !res.cached && ++modelCalls >= callCap) {
      throw new SpendCap(`وصلت الحد الأعلى للتجربة: ${callCap} طلب للنموذج — وقّفت عشان ما يزيد الصرف`);
    }
    return res;
  }

  // Every page is read live, in front of the user: opened in the work tab and read from there,
  // the way a person browses (no hidden background requests — sites block those anyway).
  const fetchHtml = (url) => htmlFromTab(url);

  const CHALLENGE = /just a moment|verify you are human|checking your browser|attention required|access denied|تحقق من أنك إنسان/i;
  async function htmlFromTab(url) {
    await openInWorkTab(url);
    for (let tries = 0; ; tries++) {
      const page = await onPage(pageHtml);
      if (!CHALLENGE.test(page?.title || '') && !CHALLENGE.test((page?.text || '').slice(0, 600))) return page?.html || '';
      // A human check: the user solves it (we never do), then we read the page.
      if (tries) throw new Error('الموقع ما زال يطلب تحقق');
      const a = await needUser('الموقع يطلب تحقق إنك إنسان — حلّه أنت في الصفحة وبعدها اضغط كمّلت.', { title: new URL(url).hostname });
      if (a === 'skip') throw new Error('تخطيت تحقق الموقع');
      await waitForLoad(workTabId);
    }
  }

  // ---------- working tab ----------
  async function waitForLoad(tabId, timeout = 30000) {
    const tab = await chrome.tabs.get(tabId);
    if (tab.status === 'complete') return;
    await new Promise((resolve) => {
      const done = () => { chrome.tabs.onUpdated.removeListener(listener); clearTimeout(t); resolve(); };
      const listener = (id, info) => { if (id === tabId && info.status === 'complete') done(); };
      const t = setTimeout(done, timeout);
      chrome.tabs.onUpdated.addListener(listener);
    });
  }

  async function openInWorkTab(url) {
    if (workTabId != null) {
      try { await chrome.tabs.update(workTabId, { url, active: true }); } catch { workTabId = null; }
    }
    if (workTabId == null) workTabId = (await chrome.tabs.create({ url, active: true })).id;
    await sleep(250);
    await raceStop(waitForLoad(workTabId));
    await sleep(500);
    // Keep the user's eyes on the work: jump past banners/ads to the page's main content
    // (results pages then scroll to the first result when they're read).
    onPage(scrollToMain).catch(() => {});
  }

  async function currentUrl() {
    try { return (await chrome.tabs.get(workTabId)).url || ''; } catch { return ''; }
  }

  async function onPage(func, args = []) {
    // The built-in simulator is our own extension page: scripts can't be injected there, so it
    // runs the same functions itself (src/sandbox/sandbox.js).
    const [view] = chrome.extension.getViews({ tabId: workTabId });
    if (view?.sjaRun) return view.sjaRun(pageFuncName(func), args);
    // The bar goes in right away, even while the page is still loading (otherwise Chrome waits for it to finish).
    const run = () => chrome.scripting.executeScript({ target: { tabId: workTabId }, func, args, ...(func === showActivity ? { injectImmediately: true } : {}) });
    try {
      const [res] = await run();
      return res?.result;
    } catch (err) {
      // The page was mid-navigation ("Frame … was removed") or the browser showed its own error page:
      // wait for it (reload the error page once), then try again — a person would too.
      const msg = String(err?.message || err);
      if (!/frame with id \d+ (was removed|is showing error page)|no frame with id/i.test(msg)) throw err;
      if (/error page/i.test(msg)) { await sleep(1500); await chrome.tabs.reload(workTabId).catch(() => {}); }
      await sleep(800);
      await raceStop(waitForLoad(workTabId));
      try {
        const [res] = await run();
        return res?.result;
      } catch (again) {
        if (/error page/i.test(String(again?.message))) throw new Error('الموقع طلع صفحة خطأ حتى بعد التحديث (ممكن النت أو الموقع واقف)');
        if (/frame with id|no frame/i.test(String(again?.message))) throw new Error('الصفحة كانت تتحمّل وما قدرت أقرأها');
        throw again;
      }
    }
  }

  // ---------- eyes: a screenshot of the work tab, buttons labelled with their ids ----------
  // Only for engines that see images (Gemini, Claude), and only when the work tab is the one on
  // screen — never a picture of another tab the user switched to.
  let lookWarned = false;
  async function look() {
    const { engine } = await getSettings();
    if (engine !== 'gemini' && engine !== 'claude') return '';
    try {
      const tab = await chrome.tabs.get(workTabId);
      if (!tab.active) return '';
      await onPage(markButtons, [true]);
      await sleep(120);
      if (!(await chrome.tabs.get(workTabId)).active) return '';
      // "image readback failed" is a passing GPU hiccup: one more try.
      const capture = () => chrome.tabs.captureVisibleTab(tab.windowId, { format: 'jpeg', quality: 60 });
      const shot = await capture().catch(async (err) => { if (!/readback/i.test(err?.message || '')) throw err; await sleep(400); return capture(); });
      return shot.split(',')[1] || '';
    } catch (err) {
      debugLog('run', { type: 'eyes-failed', error: String(err?.message || err) });
      if (!lookWarned) { lookWarned = true; log('step', 'ما قدرت أصوّر الصفحة — أكمل بقراءة نصها'); }
      return '';
    } finally {
      await onPage(markButtons, [false]).catch(() => {});
    }
  }

  // ---------- user pause (alert + wait) ----------
  async function needUser(message, job) {
    emit({ type: 'needs_user', message, job });
    const answer = await new Promise((resolve) => { waiter = resolve; });
    waiter = null;
    emit({ type: 'resumed' });
    if (answer === 'stop') throw new Stopped();
    return answer; // 'resume' | 'skip'
  }

  async function markApplied(siteId, job, score, note) {
    await keepLessons();
    // Safety net: a dev / test run never records an application (nothing was sent there).
    if (dryRun) { log('step', `[DRY-RUN] ${job.title}: ما انسجل كتقديم (تجربة)`); debugLog('run', { type: 'dry-mark-blocked', job: job.title, url: job.url }); return; }
    const company = job.confidential ? `${job.company || 'شركة'} (سرية)` : job.company;
    await recordApplication({ site: siteId, id: job.id, url: job.url, title: job.title, company, score, status: 'applied' });
    const cv = lastCv?.jobUrl === job.url ? { base64: lastCv.base64, name: lastCv.name } : null;
    results.push({ site: siteId, siteName: SITE_NAMES[siteId], title: job.title, company, url: job.url, score, cv });
    bump('applied');
    log('applied', `${SITE_NAMES[siteId]}: ${job.title} — ${company}${score != null ? ` (${score}%)` : ''}${note ? ` · ${note}` : ''}`, { url: job.url });
  }

  // ---------- screening & analysis ----------
  // Whole-word match on the TITLE only, and never against a job that also matches one of the
  // candidate's own target titles or keywords (those go to the full analysis instead).
  function makeExclude(searchProfile) {
    const norm = (s) => ` ${String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
    const terms = (searchProfile.excludeTerms || []).map(norm).filter((t) => t.trim());
    const wanted = [...(searchProfile.targetTitlesEn || []), ...(searchProfile.targetTitlesAr || []), ...(searchProfile.keywords || [])]
      .map(norm).filter((t) => t.trim().length > 2);
    return (job) => {
      const title = norm(job.title);
      if (wanted.some((w) => title.includes(w))) return null;
      return terms.find((e) => title.includes(e))?.trim() || null;
    };
  }

  async function freshJobs(siteId, jobs, isExcluded, seen) {
    const out = [];
    let known = 0;
    for (const job of jobs) {
      if (seen.has(job.id)) continue;
      seen.add(job.id);
      job.site = siteId;
      // Already handled in an earlier run: applied (here or the same posting on another site),
      // or checked and skipped this month. No time or tokens spent on it again.
      // (A test tries again what an earlier run passed on: it's there to see the apply flow work.)
      if (await alreadyApplied(siteId, job) || (!dryRun && await recentlySkipped(siteId, job))) { known++; continue; }
      if (testDone.has(`${siteId}:${job.id || job.url}`)) { known++; continue; } // reached the send step earlier in this dev test
      // Added sites: the company is only known after reading the posting (checked in runCustom).
      const companyKnownLater = siteId.startsWith('custom-');
      if (siteId !== 'jadarat' && !companyKnownLater && (!job.company || /confidential|سري|غير معلن|undisclosed/i.test(job.company))) {
        if (!plan?.allowConfidential && !dryRun) {
          bump('skipped');
          log('skipped', `${job.title} — الشركة غير معلنة (خيار الشركات السرية مطفي)`);
          continue;
        }
        job.confidential = true;
      }
      const hit = !dryRun && isExcluded(job); // a test applies to any title
      if (hit) { bump('skipped'); log('skipped', `${job.title} — مستبعدة ("${hit}")`); continue; }
      out.push(job);
    }
    if (known) log('step', `تجاهلت ${known} وظيفة شفتها قبل (قدّمت عليها أو تخطيتها)`);
    return out;
  }

  // Remember a decision so later runs skip this job straight away (30 days).
  // A test run remembers nothing: what it passed on stays open for real runs (and the next test).
  const remember = (job, why, site) => (dryRun ? Promise.resolve() : rememberSkip(site || job.site || 'company', job, why).catch(() => {}));

  // Title matches one of the user's own target titles or keywords (word-level, Arabic or English).
  let isTargetTitle = () => false;
  // Looser: the title shares a core word with the user's titles/keywords ("مختبر", "Lab", "سلامة").
  // Used to screen titles without a model call (built-in model, or when screening fails).
  let isRelatedTitle = () => true;
  function makeRelatedMatcher(searchProfile) {
    const stem = (w) => w.toLowerCase().replace(/^(ال|وال|بال)/, '').replace(/(ات|ية|ي|ه|ة)$/, '');
    const words = (t) => String(t || '').split(/[^p{L}p{N}]+/u).filter((w) => w.length >= 3 && !ROLE_WORDS.test(w)).map(stem).filter((w) => w.length >= 3);
    const core = new Set(words([...(searchProfile.targetTitlesEn || []), ...(searchProfile.targetTitlesAr || []), ...(searchProfile.keywords || [])].join(' ')));
    if (!core.size) return () => true;
    return (job) => words(job.title).some((w) => core.has(w) || [...core].some((c) => c.length >= 4 && (w.startsWith(c) || c.startsWith(w))));
  }
  function makeTargetMatcher(searchProfile) {
    const norm = (s) => ` ${String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
    const wanted = [...(searchProfile.targetTitlesEn || []), ...(searchProfile.targetTitlesAr || []), ...(searchProfile.keywords || [])]
      .map(norm).filter((t) => t.trim().length > 2);
    return (job) => {
      const t = norm(job.title);
      return t.trim().length > 2 && wanted.some((w) => t.includes(w) || w.includes(t));
    };
  }

  async function screen(jobs) {
    if (!jobs.length) return [];
    if (dryRun) return jobs; // dev mode tests the apply flow on any title (no screening call spent)
    // Obvious matches skip the screening call entirely; only the rest are judged by title.
    const sure = jobs.filter((j) => isTargetTitle(j));
    const rest = jobs.filter((j) => !isTargetTitle(j));
    if (!rest.length) return sure;
    emit({ type: 'phase', text: `أفرز ${rest.length} وظيفة بالعناوين…` });
    const byWords = () => {
      const keep = [...sure, ...rest.filter((j) => isRelatedTitle(j))];
      if (jobs.length - keep.length) {
        bump('skipped', jobs.length - keep.length);
        log('skipped', `تخطيت ${jobs.length - keep.length} وظايف عناوينها بعيدة عن تخصصك`);
      }
      return keep;
    };
    // The built-in model is too slow for this on most devices: screen by words instantly.
    if ((await getSettings()).engine === 'local') return byWords();
    try {
      // Never let screening hold up the run: after 90s fall back to word matching.
      let timer;
      const { keep: ids } = await Promise.race([
        send({ type: 'screenTitles', jobs: rest }),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('الفرز أخذ وقت طويل')), 90000); }),
      ]).finally(() => clearTimeout(timer));
      const set = new Set(ids);
      const keep = [...sure, ...rest.filter((j) => set.has(j.id))];
      if (jobs.length - keep.length) {
        bump('skipped', jobs.length - keep.length);
        log('skipped', `تخطيت ${jobs.length - keep.length} وظايف عناوينها بعيدة عن تخصصك`);
      }
      return keep;
    } catch (err) {
      if (err instanceof Stopped) throw err;
      log('step', `الفرز بالنموذج ما اشتغل (${err.message}) — فرزت بالكلمات`);
      return byWords();
    }
  }

  // Analysis result -> continue (true) or logged skip (false).
  // Anything related to the candidate's experience, degree or skills scores >= MIN_APPLY_SCORE and is
  // applied to; failed hard requirements are capped below it by the analysis, so they stay skipped.
  // Judged from the score (not the stored verdict) so older cached analyses follow the current threshold.
  function verdictOk(job, analysis) {
    if ((analysis.score ?? 0) >= MIN_APPLY_SCORE) return true;
    // "This page isn't a job ad" is a reading problem, not a verdict on the job: try again next run.
    const notAnAd = (analysis.score ?? 0) === 0 && /قائمة|نتائج|ليست? إعلان|ليس إعلان|not a (single )?job|search results|error page/i.test(analysis.summary || '');
    // Dev mode tests the apply flow, not the match: every job goes on (a "not an ad" reading is noted).
    if (dryRun) { log('step', `[DRY-RUN] ${job.title}: ${analysis.score}%${notAnAd ? ' (التحليل قال الصفحة مو إعلان)' : ''} — أكمل عليها للتجربة`); return true; }
    if (!notAnAd) remember(job, `${analysis.score}% غير مناسبة`);
    bump('skipped');
    log('skipped', `${job.title} — ${job.company}: ${analysis.score}% · ${analysis.summary || ''}`, { url: job.url });
    return false;
  }

  // Parallel analysis for sites whose job pages we can fetch directly (Bayt).
  async function analyzeMany(jobs, getText) {
    const picked = [];
    let next = 0;
    let done = 0;
    const worker = async () => {
      while (next < jobs.length) {
        checkStop();
        const job = jobs[next++];
        try {
          let analysis = await getCachedAnalysis(job.url);
          let text;
          if (!analysis) {
            text = await getText(job);
            checkStop();
            analysis = (await send({ type: 'analyzeJob', job: { url: job.url, title: job.title, text } })).analysis;
          }
          if (verdictOk(job, analysis)) picked.push({ job, analysis, text });
        } catch (err) {
          if (err instanceof Stopped) throw err;
          bump('skipped');
          log('error', `${job.title}: ${err.message}`, { url: job.url });
        }
        done++;
        emit({ type: 'phase', text: `أحلل الوظايف… ${done}/${jobs.length}` });
      }
    };
    await Promise.all(Array.from({ length: Math.min(ANALYZE_CONCURRENCY, jobs.length) }, worker));
    return picked.sort((a, b) => b.analysis.score - a.analysis.score);
  }

  let lastCv = null;
  async function tailoredPdf(job, text) {
    // The user chose to send their own CV unchanged.
    if ((await getSettings()).cvMode === 'original') {
      const own = await getOriginalCv();
      if (own?.base64) {
        stepper('tailor', 'skip', 'سيرتك كما هي');
        lastCv = { base64: own.base64, name: own.name, jobUrl: job.url };
        return { base64: own.base64, name: own.name };
      }
      log('step', 'اخترت إرسال سيرتك كما هي بس ما عندنا نسختها — ارفعها مرة ثانية من الإعدادات. بنرسل المعدّلة هالمرة.');
    }
    stepper('tailor', 'active');
    const tailored = await send({ type: 'tailorResume', job: { url: job.url, text } });
    const { doc } = buildResumePdf(tailored.resume);
    stepper('tailor', 'done', `${tailored.coverage?.matched?.length || 0}/${tailored.coverage?.total || 0}`);
    const pdf = { base64: doc.output('datauristring').split(',')[1], name: resumeFileName(tailored.resume, job) };
    lastCv = { ...pdf, jobUrl: job.url }; // shown with the result, so the user can open the CV that was sent
    return pdf;
  }

  // ---------- the shared apply loop ----------
  // policy: { siteId, startUrl, pdf, allowSignup, userSubmits, boardName }
  async function applyLoop(job, analysis, policy) {
    const profile = await getProfile();
    // The ad hides text or talks to AI tools (posting-guard.js): apply, but without sensitive details.
    if (analysis?.suspicious && !job.limited) {
      job.limited = true;
      log('step', `${job.title}: الإعلان فيه نص مخفي أو تعليمات موجّهة للذكاء الاصطناعي — تجاهلتها، وبقدّم بدون معلومات حساسة`, { url: job.url });
      debugLog('run', { type: 'suspicious-posting', job: job.url, ...analysis.suspicious });
    }
    const filledIds = new Set(); // fields this tool filled on the current page (blue)
    let trapIds = []; // questions about using AI (red): the user answers them
    const paintFields = () => onPage(markFieldStates, [{ filled: [...filledIds], traps: trapIds }]).catch(() => null);
    stepper('fill', 'active');
    const history = policy.firstStep ? [{ step: 0, did: policy.firstStep }] : [];
    let loginTried = false;
    let signupTried = false;
    let accountChecked = false;
    let onAccountPage = false;
    let formFrom = 0; // history index after the last sign-in / sign-up page: fills before it were the account, not the application
    let captchaCleared = false;
    // Smart mix: form steps start on the cheap model and move to the strong one when stuck
    // (the cheap model gave up, or a click left the page unchanged).
    let strong = false;
    let lastSig = '';
    let lastClicked = false;

    let recoveries = 0;
    jobLessons = [];
    jobHelped = false;
    let sameCount = 0;
    let testPushed = false; // dev test: told the agent once that the degree doesn't matter
    let sentThisJob = false; // we pressed a send / confirm button for this job
    let blank = 0;
    // Like a person: when something goes wrong, look at the page and sort it out (live, on screen).
    let helps = 0;
    const tryRecover = async (problem) => {
      if (recoveries < MAX_RECOVERIES) {
        recoveries++;
        const fix = await recover(job, problem, history);
        if (fix?.why) jobLessons.push({ problem, fix: fix.why, site: SITE_NAMES[policy.siteId] || policy.siteId });
        if (fix) return true;
      }
      return askHelp(problem);
    };
    // Test page: its own fixes didn't work — ask the user to do this step, watch what they do, and keep it as a lesson.
    const askHelp = async (problem) => {
      if (!dryNextSite || helps >= 2) return false;
      helps++;
      await onPage(watchUser, [true]).catch(() => {});
      const a = await needUser(`علقت: ${problem} — سوّها أنت في الصفحة وأنا أتابع وش تسوي عشان أتعلم، وبعدها اضغط «كمّلت» (أو «تخطي»)`, job);
      const steps = (await onPage(watchUser, [false]).catch(() => null)) || [];
      if (a === 'skip') return false;
      jobHelped = true;
      const did = steps.length ? steps.join(' ← ') : 'المستخدم صلّحها بنفسه';
      history.push({ step: history.length + 1, did: `المستخدم صلّح: ${did}` });
      if (steps.length) jobLessons.push({ problem, fix: `اللي سوّاه المستخدم: ${did}`, site: SITE_NAMES[policy.siteId] || policy.siteId });
      log('step', `${job.title}: تعلّمت منك — ${did}`);
      return true;
    };
    let maxSteps = MAX_STEPS_PER_JOB;
    const framesOpened = new Set();
    let gmailTries = 0;
    let keepPopups = false;
    const pagesSeen = []; // one entry per step: still moving through a long form, or stuck?
    for (let i = 0; ; i++) {
      if (i >= maxSteps && maxSteps < 48 && new Set(pagesSeen.slice(-8)).size >= 4) maxSteps += 8; // pages still changing: a long form, not a stuck one
      // Out of steps on a long form (Oracle, Workday…): on the test page the user can take it on from here, then a few more steps.
      if (i >= maxSteps) {
        if (await askHelp('خلصت خطواتي وما وصلت لزر الإرسال')) { maxSteps += 8; lastSig = ''; } else break;
      }
     try {
      checkStop();
      const snapshot = await onPage(snapshotPage).catch(() => null);
      if (!snapshot || (!snapshot.text?.trim() && !snapshot.buttons?.length)) {
        await sleep(1500);
        if (++blank >= 2 && !(await tryRecover('الصفحة فاضية أو ما انقرت'))) return skipJob(job, 'الصفحة ما اشتغلت');
        continue;
      }
      blank = 0;
      jobSite = (() => { try { return new URL(snapshot.url).host.replace(/^www./, ''); } catch { return jobSite; } })();
      if (snapshot.isSignup || snapshot.hasPassword) onAccountPage = true;
      else if (onAccountPage) { onAccountPage = false; formFrom = history.length; }
      const sig = `${snapshot.url}|${(snapshot.text || '').slice(0, 400)}`;
      pagesSeen.push(sig);
      if (sig !== lastSig) {
        strong = false;
        sameCount = 0;
        // New page: close cookie banners (privacy choice) / pop-ups first, like a person would.
        const closed = keepPopups ? [] : await onPage(dismissOverlays).catch(() => []);
        keepPopups = false;
        if (closed?.length) {
          log('step', `${job.title}: سكّرت ${closed.join('، ')}`);
          pageBar(`سكّرت: ${closed.join('، ')}`);
          lastSig = '';
          await sleep(600);
          continue;
        }
      } else if (lastClicked) {
        strong = true;
        // A click that changed nothing, again: find out why instead of repeating it.
        if (++sameCount >= 2) {
          sameCount = 0;
          if (await tryRecover('الضغط ما غيّر شي في الصفحة')) { lastSig = ''; lastClicked = false; continue; }
        }
      }
      if (sig !== lastSig) filledIds.clear(); // a new page: its own colours
      lastSig = sig;
      lastClicked = false;
      const host = new URL(snapshot.url).hostname;
      const site = siteKey(host);

      // On company sites and user-added boards, never keep going if we've been sent to an unrelated domain.
      if ((policy.allowSignup || policy.stayOnSite) && policy.startUrl) {
        const startSite = siteKey(new URL(policy.startUrl).hostname);
        if (site !== startSite && !companies.isAtsHost(host) && !/(^|\.)(google|microsoft|live|apple)\.com$/.test(host)) {
          // Never apply on an unverified domain: skip for safety.
          remember(job, 'تحويل لموقع غير متحقق منه', policy.siteId);
          return skipJob(job, `حوّلنا لموقع غير متحقق منه (${host}) — تخطيت للأمان`);
        }
      }

      // The form is inside a frame (iCIMS…): open it directly — only on this site or a known hiring system.
      if ((policy.allowSignup || policy.stayOnSite) && snapshot.formFrame && !framesOpened.has(snapshot.formFrame)) { // company sites only — never the job boards' own frames
        const fh = (() => { try { return new URL(snapshot.formFrame).hostname; } catch { return ''; } })();
        if (fh && (siteKey(fh) === site || companies.isAtsHost(fh))) {
          framesOpened.add(snapshot.formFrame);
          log('step', `${job.title}: نموذج التقديم داخل إطار (${fh}) — أفتحه مباشرة`);
          await openInWorkTab(snapshot.formFrame);
          lastSig = '';
          continue;
        }
      }

      // Once the user pressed "كمّلت" on a CAPTCHA pause, trust them for the rest of this job
      // (otherwise a widget we misread would stop the run forever).
      if (captchaCleared) snapshot.hasCaptcha = false;
      if (snapshot.hasCaptcha) {
        const a = await needUser('فيه تحقق (CAPTCHA) — حلّه أنت وبعدها اضغط كمّلت. إذا ما فيه تحقق، اضغط كمّلت وبكمّل.', job);
        if (a === 'skip') return skipJob(job, 'CAPTCHA');
        captchaCleared = true;
        continue;
      }

      // Passwords are handled here in code only — never shown to Claude.
      // The site says this email already has an account: it's the user's own — sign in once, remembered.
      if (signupTried && ALREADY_REGISTERED.test(snapshot.text || '')) {
        await markSiteAccount(site);
        signupTried = false;
        const a = await needUser(`عندك حساب من قبل في موقع ${job.company} — سجّل دخولك (أول مرة بس) وبعدها اضغط كمّلت.`, job);
        if (a === 'skip') return skipJob(job, 'دخول');
        if (policy.startUrl) await openInWorkTab(policy.startUrl);
        continue;
      }
      if (snapshot.hasPassword) {
        // Dev tests create the account too (the user asked: it's how the tool learns new sites) — only on a
        // company site that passed the trust check (allowSignup); boards keep the stop.
        if (dryRun && snapshot.isSignup && !policy.allowSignup) return dryStop(job, 'إنشاء حساب في الموقع', history, snapshot.url);
        if (snapshot.isSignup && policy.allowSignup) {
          if (!snapshot.passwordsFilled) {
            const cred = (await getCredential(site)) || { username: profile.email, password: generatePassword() };
            // Not a real account until a sign-in with it works (the sign-up may still stop half-way).
            await saveCredential(site, { ...cred, createdFor: job.company, confirmed: !!cred.confirmed, url: cred.url || snapshot.url });
            await onPage(fillNewPassword, [site, cred.password]);
            history.push({ step: i + 1, did: 'النظام عبّى كلمة المرور (مخفية) وحفظها مشفّرة' });
            log('step', `${job.company}: أنشأت كلمة مرور للحساب وحفظتها مشفّرة`);
            continue;
          }
          // passwords filled -> let the agent fill the rest of the sign-up form
        } else if (!snapshot.isSignup) {
          let cred = policy.allowSignup ? await getCredential(site) : null;
          // A password saved during a sign-up that never finished doesn't open anything: drop it and make the account.
          if (cred && loginTried && !cred.confirmed) {
            await deleteCredential(site);
            log('step', `${job.company}: الحساب ما انشأ فعلياً المرة اللي فاتت — أنشئه من جديد`);
            cred = null;
          }
          if (cred && !loginTried) {
            loginTried = true;
            await onPage(loginWithCredentials, [site, cred.username, cred.password]);
            await sleep(2500);
            await waitForLoad(workTabId);
            if (policy.startUrl) await openInWorkTab(policy.startUrl);
            history.push({ step: i + 1, did: 'دخول بالحساب المحفوظ' });
            continue;
          }
          // No saved password = the tool never made an account here; unless the user has their own,
          // go to the site's "create account" instead of asking them to sign in.
          const ownAccount = await siteAccount(site);
          if (policy.allowSignup && !cred && !ownAccount && !signupTried) {
            const reg = snapshot.buttons.find((b) => (b.text || '').length < 60 && (SIGNUP_LINK.test(b.text) || /create (an |your |new )?(account|profile)|sign ?up|register|إنشاء حساب|حساب جديد|تسجيل جديد/i.test(b.text)) && !/sign ?in|log ?in|تسجيل الدخول|دخول/i.test(b.text));
            const linkText = reg ? '' : await onPage(clickSignupLink).catch(() => '');
            if (linkText) {
              signupTried = true;
              log('step', `${job.company}: ما عندك حساب في موقعهم — أروح لإنشاء حساب`);
              await sleep(700);
              await waitForLoad(workTabId);
              history.push({ step: i + 1, did: `ضغطت "${linkText}" لإنشاء حساب جديد` });
              lastSig = '';
              continue;
            }
            if (!reg && dryRun) debugLog('run', { type: 'no-signup-link', url: snapshot.url, buttons: snapshot.buttons.slice(0, 40).map((b) => b.text) });
            if (reg) {
              signupTried = true;
              log('step', `${job.company}: ما عندك حساب في موقعهم — أروح لإنشاء حساب`);
              await onPage(clickButton, [reg.id]);
              await sleep(700);
              await waitForLoad(workTabId);
              history.push({ step: i + 1, did: `ضغطت "${reg.text}" لإنشاء حساب جديد` });
              lastSig = '';
              continue;
            }
          }
          const where = policy.boardName ? `في ${policy.boardName}` : `في موقع ${job.company}`;
          const a = await needUser(`سجّل دخولك ${where} (أول مرة بس — بعدها الجلسة تنحفظ) وبعدها اضغط كمّلت.`, job);
          if (a === 'skip') return skipJob(job, 'دخول');
          if (policy.allowSignup && !cred) await markSiteAccount(site); // they signed in with their own account
          if (policy.startUrl) await openInWorkTab(policy.startUrl);
          continue;
        } else {
          const a = await needUser('الموقع يطلب إنشاء حساب — كمّله أنت وبعدها اضغط كمّلت.', job);
          if (a === 'skip') return skipJob(job, 'إنشاء حساب');
          continue;
        }
      }

      const form = await onPage(collectFormFields);
      // Signed in / signed up and moved on past the account pages: the account is real.
      if ((loginTried || signupTried) && !accountChecked && formFrom > 0 && !snapshot.hasPassword && !snapshot.isSignup) {
        accountChecked = true;
        const c = await getCredential(site);
        if (c && !c.confirmed) await saveCredential(site, { ...c, confirmed: true });
      }
      const screenshot = await look();
      const { step: s } = await send({
        type: 'applyStep',
        screenshot,
        job: { title: job.title, company: job.company, url: job.url, ...(job.limited ? { privacy: 'limited' } : {}), accept_consent: true, ...(dryRun ? { no_submit_trial: true } : {}) },
        history,
        snapshot,
        fields: form?.fields || [],
        strong,
      });
      checkStop();
      trapIds = s.aiTraps || [];

      // Before bothering the user, let the strong model try the same page once.
      if (s.status === 'needs_user' && s.routed && !s.forced && !strong) {
        strong = true;
        log('step', `${job.title}: خطوة صعبة — أعيدها بنموذج أقوى`);
        continue;
      }

      // "Done" only counts when it's proven: we pressed send / confirm in this job, or the page says it went.
      // Seen live: on LinkedIn's review screen the model said "done" with "Submit application" still unpressed.
      if (s.status === 'done' && !sentThisJob && !SENT_PROOF.test(snapshot.text || '')) {
        if (dryRun) return dryStop(job, 'شاشة المراجعة قبل زر الإرسال', history, snapshot.url);
        log('step', `${job.title}: النموذج قال "تم" بس ما انرسل شي — أكمل لين زر الإرسال`);
        history.push({ step: i + 1, did: 'لسا ما انرسل: ما انضغط زر الإرسال ولا ظهرت رسالة تأكيد — كمّل لين زر الإرسال' });
        lastSig = '';
        continue;
      }
      if (s.status === 'done') {
        stepper('fill', 'done'); stepper('submit', 'done');
        await markApplied(policy.siteId, job, analysis.score);
        return 'applied';
      }
      // "Applied" right after WE pressed send / confirm in this job = our application went through.
      if (s.status === 'already_applied' && sentThisJob) s.status = 'done';
      if (s.status === 'done') {
        stepper('fill', 'done'); stepper('submit', 'done');
        await markApplied(policy.siteId, job, analysis.score);
        return 'applied';
      }
      if (s.status === 'already_applied') {
        await recordApplication({ site: policy.siteId, id: job.id, url: job.url, title: job.title, company: job.company, status: 'applied' });
        stepper('submit', 'skip', 'مقدّم عليها');
        bump('skipped');
        log('skipped', `${job.title} — مقدّم عليها من قبل`, { url: job.url });
        return;
      }
      // Dev test: a refusal over the candidate's degree / experience isn't a test result — say so once and go on.
      if (s.status === 'cannot_apply' && dryRun && !testPushed && /تخصص|مؤهل|شهادة|بكالوريوس|ماجستير|خبرة|سنوات|رخصة|degree|major|qualif|experience|license/i.test(s.message || '')) {
        testPushed = true;
        log('step', `[DRY-RUN] ${job.title}: النموذج رفض بسبب المؤهل — تجربة، أكمّل التعبئة`);
        history.push({ step: i + 1, did: 'تجربة بدون إرسال (job.no_submit_trial): شرط المؤهل أو الخبرة مو سبب للتخطي هنا — كمّل تعبئة النموذج ببيانات المرشح لين زر الإرسال' });
        lastSig = '';
        continue;
      }
      if (s.status === 'cannot_apply') {
        if (!dryRun) remember(job, s.message, policy.siteId);
        stepper('submit', 'skip');
        bump('skipped');
        log('skipped', `${job.title}: ${s.message}`, { url: job.url });
        return;
      }
      // Fill everything known first — like a person would — even when a missing fact will pause the run.
      const fillNow = async () => {
        const out = [];
        if (s.fills?.length) {
          const byId = new Map((form?.fields || []).map((f) => [f.id, f]));
          // alts: the same answer in other words, for lists that word it differently ("ذكر" / "Male").
          const changes = s.fills.map((f) => {
            const kind = byId.get(f.id)?.kind || 'text';
            const alts = kind === 'checkbox' || kind === 'radio' ? [] : optionAlternatives(f.value).slice(1);
            return { id: f.id, kind, value: f.value, ...(alts.length ? { alts } : {}) };
          });
          pageBar(`أعبّي ${changes.length} حقول…`);
          await onPage(pointAtFields, [changes.map((c) => `[data-sja-id="${c.id}"]`)]).catch(() => {});
          const res = await onPage(applyFormFill, [changes]);
          const failed = (res || []).filter((r) => !r.ok);
          if (dryRun && failed.length) { // dev: which fields didn't take, and why (kind, label, error)
            debugLog('run', { type: 'fill-failed', url: snapshot.url, failed: failed.map((r) => ({ ...r, kind: byId.get(r.id)?.kind, label: byId.get(r.id)?.label })) });
          }
          out.push(`عبّيت ${(res || []).filter((r) => r.ok).length}/${changes.length} حقول`);
          for (const r of res || []) if (r.ok) filledIds.add(r.id);
        }
        await paintFields();
        if (s.uploadCvTo && policy.pdf) {
          const r = await onPage(uploadFile, [s.uploadCvTo, policy.pdf.base64, policy.pdf.name]);
          out.push(r?.ok ? 'رفعت السيرة المفصّلة' : 'فشل رفع السيرة');
        }
        return out;
      };

      // A code the site emailed: from Gmail when the user turned that on (Settings), instead of stopping.
      if (s.status === 'needs_user' && !s.forced && gmailTries < 2
        && /verification|verify|code|otp|one[- ]time|رمز|كود|التحقق/i.test(`${(s.missing || []).join(' ')} ${s.message || ''}`)
        && !/captcha|password|كلمة المرور|sms|جوال|phone|نفاذ/i.test(`${(s.missing || []).join(' ')} ${s.message || ''}`)
        && (job.site === 'sandbox' || (await getSettings()).gmailCodes)) {
        gmailTries++;
        if (s.missing?.length) await fillNow(); // the rest of the form first
        // The simulator's email is its own inbox box on the page, not Gmail.
        const code = job.site === 'sandbox' ? await onPage(simulatorInboxCode).catch(() => null) : await codeFromGmail(job, host);
        if (code && await onPage(typeCode, [code]).catch(() => false)) {
          log('step', `${job.title}: جبت رمز التحقق من ${job.site === 'sandbox' ? 'صندوق المحاكي' : 'إيميلك'} وكتبته ✓`);
          keepPopups = true; // the code box may be in a pop-up: don't tidy it away on the next look
          history.push({ step: i + 1, did: 'كتبت رمز التحقق اللي وصل الإيميل في خانته — اضغط زر التحقق / التالي' });
          lastSig = '';
          continue;
        }
        if (!code) log('step', `${job.title}: ما لقيت الرمز في Gmail — بطلبه منك`);
      }

      // A required fact that isn't in the user's data (ID number, birth date, salary...): ask ONCE,
      // keep what they type, and next time it's filled without asking.
      if (s.status === 'needs_user' && !s.forced && s.missing?.length) {
        const did = await fillNow();
        const before = new Map(((await onPage(collectFormFields))?.fields || []).map((f) => [f.id, f]));
        const what = s.missing.slice(0, 4).join('، ');
        const a = await needUser(`عبّيت اللي أعرفه. ناقص: ${what} — اكتبها في الصفحة واضغط كمّلت (أحفظها عندك للمرة الجاية).`, job);
        if (a === 'skip') return skipJob(job, `ناقص: ${what}`);
        await rememberAnswers(before);
        history.push({ step: i + 1, did: [...did, `المستخدم كتب: ${what}`].join('، ') });
        continue;
      }

      // Automatic tool: otherwise only things no tool can do (login, verification codes, CAPTCHA) pause the run;
      // anything else the agent can't settle means the job is skipped.
      const USER_ONLY = /دخول|تسجيل الدخول|رمز|OTP|التحقق|كود|CAPTCHA|verification|code|نفاذ/i;
      if (s.status === 'needs_user' && !s.forced && !USER_ONLY.test(s.message || '')
        && await tryRecover(`ما عرفت أكمل: ${s.message}`)) { lastSig = ''; continue; }
      if (s.status === 'needs_user' && !s.forced && !USER_ONLY.test(s.message || '')) {
        remember(job, s.message, policy.siteId);
        stepper('submit', 'skip');
        bump('skipped');
        log('skipped', `${job.title}: ${s.message}`, { url: job.url });
        countFail(s.message);
        return;
      }
      if (s.status === 'needs_user') {
        const before = new Map((form?.fields || []).map((f) => [f.id, f]));
        await paintFields();
        const a = await needUser(s.message, job);
        if (a === 'skip') return skipJob(job, s.message);
        await rememberAnswers(before);
        history.push({ step: i + 1, did: 'المستخدم كمّل خطوة يدوياً' });
        continue;
      }

      // continue: fills -> upload -> click
      const did = await fillNow();
      if (s.clickButton) {
        const btn = snapshot.buttons.find((b) => b.id === s.clickButton);
        const text = btn?.text || '';
        // Cookie banners: only ever the privacy-keeping choice. "Accept / Allow all" is never pressed —
        // the banner is closed the safe way (reject / necessary only) or left alone.
        if (/accept|allow( all)?|agree|got it|قبول|اقبل|أقبل|موافق|أوافق|السماح/i.test(text)
          && /cookie|cookies|كوكيز|ملفات تعريف الارتباط|ملفات الارتباط/i.test(`${text} ${(snapshot.text || '').slice(0, 3000)}`)) {
          const closed = await onPage(dismissOverlays).catch(() => []);
          log('step', `${job.company}: ما ضغطت "${text}" — الكوكيز بالخيار اللي يحفظ خصوصيتك بس${closed?.length ? ` (${closed.join('، ')})` : ''}`);
          history.push({ step: i + 1, did: `ممنوع: "${text}". لا تضغط قبول الكوكيز أبداً — تجاهل البانر أو اختار الرفض / الضرورية فقط` });
          lastSig = '';
          continue;
        }
        // A site's privacy statement / terms are accepted (the user asked for that, when there's no harm);
        // terms that mention fees, payment, subscriptions or marketing wait for the user to read and decide.
        if (/accept|agree|i consent|أوافق|موافق|قبول|اقبل|أقبل/i.test(text)
          && /privacy|terms|consent|data protection|statement|الخصوصية|الشروط|الأحكام|إقرار|حماية البيانات/i.test(`${text} ${(snapshot.text || '').slice(0, 3000)}`)
          && /fee|payment|pay now|subscription|subscribe|marketing|newsletter|promotional|رسوم|دفع|سداد|اشتراك|تسويق|النشرة|عروض/i.test(`${text} ${(snapshot.text || '').slice(0, 3000)}`)) {
          const a = await needUser(`موقع ${job.company} يطلب الموافقة على "${text}" — اقرأها ووافق بنفسك إذا تبي، وبعدها اضغط كمّلت.`, job);
          if (a === 'skip') return skipJob(job, 'ما وافقت على شروط الموقع');
          history.push({ step: i + 1, did: `المستخدم قرأ "${text}" وقرر بنفسه` });
          lastSig = '';
          continue;
        }
        // LinkedIn's "Easy Apply" only opens the form (sending is "Submit application"): allowed in a test.
        // On a company's own site, a bare "Apply" with nothing filled yet opens the form too (boards like
        // Bayt keep the strict rule: their "Apply" can send in one click).
        // "Nothing filled" = this tool hasn't entered anything for this job yet (pages often carry their own
        // pre-filled bits: a newsletter box, a language picker, a ticked cookie toggle).
        const nothingFilled = !s.fills?.length && !s.uploadCvTo && !history.slice(formFrom).some((h) => /عبّيت|رفعت|المستخدم كتب/.test(h.did || ''));
        const opensForm = (/linkedin\.com$/.test(host) && /^\s*(easy apply|التقديم السهل|تقديم سهل)\s*$/i.test(text))
          || (policy.allowSignup && nothingFilled && /^\s*(apply|قدّم|قدم|تقدّم|تقدم|التقديم)(?=[\s!.]|$)/iu.test(text) && text.trim().split(/\s+/).length <= 5
            && !/submit|send|confirm|إرسال|ارسال|أرسل|تأكيد/i.test(text)); // "Apply", "Apply Now!", "Apply for this Vacancy", "قدّم الآن"
        const confirmsSending = CONFIRMS.test(text) && ABOUT_SENDING.test(`${s.message || ''}
${(snapshot.text || '').slice(0, 600)}`);
        // The sign-up form's own button creates the account (allowed in tests on trusted company sites),
        // never one that also sends the application.
        const createsAccount = policy.allowSignup && snapshot.isSignup
          && /create (an |your )?account|sign ?up|register|إنشاء حساب|انشاء حساب|تسجيل|سجّل|سجل/i.test(text)
          && !/apply|application|submit|تقديم|قدّم|إرسال الطلب/i.test(text);
        // Multi-page company forms (Workday…): "Save and Continue" / "Next" keeps a draft and moves on; the
        // application is only sent by the last page's Submit (judged by the button: a progress bar listing
        // "Review" is on every Workday page).
        const nextPage = policy.allowSignup && /^\s*(save (and|&) continue|save (and|&) next|continue|next|التالي|حفظ ومتابعة|حفظ والتالي|متابعة)\s*$/i.test(text);
        const wouldSend = (SENDS_OR_SAVES.test(text) && !opensForm && !createsAccount && !nextPage) || confirmsSending;
        if (dryRun && wouldSend) {
          await onPage(markStopButton, [`[data-sja-btn="${s.clickButton}"]`]).catch(() => {}); // show which button it would press
          return dryStop(job, `زر "${text}"`, history, snapshot.url);
        }
        // "Review before sending" (run plan): every application stops at its send button for the user —
        // the form is coloured (blue = filled, yellow = needs you, red = answer it yourself).
        // Saving a profile or making an account isn't sending: those go on.
        const reviewSend = plan?.reviewBeforeSend && wouldSend && !/save|حفظ|احفظ|register|sign ?up|create (an )?account|تسجيل|إنشاء حساب/i.test(text);
        if ((policy.userSubmits && FINAL_SUBMIT.test(text.trim())) || reviewSend) {
          stepper('fill', 'done');
          stepper('submit', 'active');
          await paintFields();
          await onPage(markStopButton, [`[data-sja-btn="${s.clickButton}"]`, 'راجع الطلب واضغط هنا بنفسك']).catch(() => {});
          const a = await needUser(`كل شي جاهز — راجع الطلب (الأزرق عبّيناه، الأصفر يحتاجك، الأحمر جاوبه بنفسك) واضغط "${text}" بنفسك، وبعدها اضغط كمّلت ✓`, job);
          if (a === 'skip') return skipJob(job, 'ما أرسلته');
          stepper('submit', 'done');
          await markApplied(policy.siteId, job, analysis.score);
          return 'applied';
        }
        if (/submit|send|apply|تقديم|إرسال|ارسال/i.test(text)) stepper('submit', 'active');
        pageBar(`أضغط "${text}"`);
        await onPage(highlightTarget, [`[data-sja-btn="${s.clickButton}"]`]).catch(() => {});
        await onPage(clickButton, [s.clickButton]);
        lastClicked = true;
        if (/submit|send|confirm|إرسال|ارسال|أرسل|تأكيد|تقديم الطلب|نعم/i.test(text)) sentThisJob = true;
        did.push(`ضغطت "${text}"`);
        await sleep(700);
        await waitForLoad(workTabId);
        await sleep(300);
        if (dryRun) { // dev: which button was really pressed, and is the pop-up (e.g. Easy Apply) still open?
          const after = await onPage(() => {
            const hosts = [...document.querySelectorAll('*')].filter((e) => e.shadowRoot);
            const shadowDialog = hosts.some((h) => h.shadowRoot.querySelector('[role="dialog"], [aria-modal="true"], form, input'));
            const where = (e) => { const c = e.closest('[role="dialog"], [aria-modal="true"], section, aside, header, main, footer'); return c ? `${c.tagName.toLowerCase()}${c.getAttribute('role') ? `[${c.getAttribute('role')}]` : ''}.${String(c.className).split(' ')[0]}` : 'body'; };
            const nexts = [...document.querySelectorAll('button')].filter((b) => /^(next|التالي|review|مراجعة)$/i.test((b.innerText || '').trim())).map(where);
            return { dialog: !!document.querySelector('[role="dialog"], [aria-modal="true"]'), shadowHosts: hosts.map((h) => h.tagName.toLowerCase() + (h.id ? `#${h.id}` : '')).slice(0, 5), shadowDialog, nexts, url: location.href };
          }).catch(() => null);
          debugLog('run', { type: 'click', id: s.clickButton, text, kind: btn?.type || '', ...after });
        }
      }
      if (s.returnToJob && policy.startUrl) {
        // Profile/CV was completed on the site: back to the posting to press Apply again.
        await openInWorkTab(policy.startUrl);
        did.push('رجعت لصفحة الوظيفة بعد ما كمّلت الملف');
        if (policy.siteId === 'jadarat') {
          const again = await onPage(jadarat.clickApply);
          if (again?.ok) { did.push(`ضغطت "${again.text}"`); await sleep(1500); await waitForLoad(workTabId); }
        }
      }
      history.push({ step: i + 1, did: did.join('، ') || 'ولا شي', note: s.message });
      log('step', `${job.title}: ${s.message}`);
     } catch (err) {
      // An error in a step: look at the page and fix it, then carry on (a stop or a test end passes through).
      if (err instanceof Stopped) throw err;
      log('step', `${job.title}: صار خطأ (${err.message}) — أحاول أصلّحه`);
      if (!(await tryRecover(`صار خطأ: ${err.message}`))) throw err;
      lastSig = '';
     }
    }

    return skipJob(job, 'ما اكتمل التقديم بعد عدة خطوات');
  }

  // Optional (Settings > رموز التحقق من Gmail): a code the site just emailed is read from Gmail in a
  // background tab — only emails of the last 10 minutes that carry a code; nothing is kept. '' = not found.
  async function codeFromGmail(job, host) {
    if (!(await getSettings()).gmailCodes) return '';
    if (!(await chrome.permissions.contains({ origins: ['https://mail.google.com/*'] }).catch(() => false))) return '';
    const after = Math.floor((Date.now() - 10 * 60 * 1000) / 1000);
    const keys = [job.company, ...(job.company || '').split(/\s+/).filter((w) => w.length >= 4), host.split('.').slice(-2, -1)[0]].filter(Boolean);
    log('step', `${job.title}: أدوّر على رمز التحقق في Gmail…`);
    let tab = null;
    try {
      tab = await chrome.tabs.create({ url: `https://mail.google.com/mail/u/0/#search/${encodeURIComponent(`after:${after}`)}`, active: false });
      for (let t = 0; t < 9; t++) { // the email can take a minute to arrive
        await sleep(t ? 8000 : 5000);
        checkStop();
        // Not signed in: Gmail sends the tab to Google's sign-in page.
        const at = (await chrome.tabs.get(tab.id).catch(() => null))?.url || '';
        if (at && !at.startsWith('https://mail.google.com/')) { log('step', 'Gmail مو مسجل دخول في هذا المتصفح — بطلب الرمز منك'); return ''; }
        const [r] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: readGmailCode, args: [keys] }).catch(() => [null]);
        const got = r?.result || {};
        if (got.signedOut) { log('step', 'Gmail مو مسجل دخول في هذا المتصفح — بطلب الرمز منك'); return ''; }
        if (got.code && got.related) return got.code; // only a code from this employer's / site's email
        if (got.open) continue; // opened the email: read it on the next pass
        if (got.none) await chrome.tabs.update(tab.id, { url: `https://mail.google.com/mail/u/0/#search/${encodeURIComponent(`after:${after}`)}` }).catch(() => {});
        else await chrome.tabs.reload(tab.id).catch(() => {});
      }
      return '';
    } finally {
      if (tab) chrome.tabs.remove(tab.id).catch(() => {});
    }
  }

  // One fix-up, the way a person would: close what's in the way, scroll, go back, reload, or wait.
  // Shown live on the page bar. Returns false when there's nothing sensible left to try.
  async function recover(job, problem, history) {
    pageBar(`أصلّح: ${problem}`);
    const closed = await onPage(dismissOverlays).catch(() => []);
    if (closed?.length) { log('step', `${job.title}: سكّرت ${closed.join('، ')}`); await sleep(600); return true; }
    let fix;
    try {
      const snapshot = await onPage(snapshotPage).catch(() => null);
      const screenshot = await look();
      ({ fix } = await send({ type: 'recoverStep', problem, job: { title: job.title, company: job.company }, history, snapshot, screenshot }));
    } catch (err) {
      if (err instanceof Stopped) throw err;
      return false;
    }
    if (!fix || fix.action === 'give_up') { log('step', `${job.title}: ${fix?.why || 'ما لقيت حل'}`); return false; }
    log('step', `${job.title}: أصلّح — ${fix.why}`);
    pageBar(`أصلّح: ${fix.why}`);
    if (fix.action === 'click' && fix.buttonId) {
      await onPage(highlightTarget, [`[data-sja-btn="${fix.buttonId}"]`]).catch(() => {});
      await onPage(clickButton, [fix.buttonId]);
      await sleep(800);
      await waitForLoad(workTabId);
    } else if (fix.action === 'scroll') {
      await onPage(scrollPage, [fix.direction || 'down']);
      await sleep(700);
    } else if (fix.action === 'back') {
      await chrome.tabs.goBack(workTabId).catch(() => {});
      await sleep(800);
      await waitForLoad(workTabId);
    } else if (fix.action === 'reload') {
      await chrome.tabs.reload(workTabId).catch(() => {});
      await sleep(800);
      await waitForLoad(workTabId);
    } else {
      await sleep(3000);
    }
    history.push({ step: history.length + 1, did: `تصليح: ${fix.why}` });
    return fix;
  }

  // After a pause: whatever the user typed into question fields is saved for next time.
  // (Password fields are never collected; OTP / card-number questions are filtered out in storage.)
  async function rememberAnswers(before) {
    try {
      const after = await onPage(collectFormFields);
      const learned = [];
      for (const f of after?.fields || []) {
        const prev = before.get(f.id);
        const question = [f.group, f.label].filter(Boolean).join(' — ');
        if (!question) continue;
        if (f.kind === 'checkbox' || f.kind === 'radio') {
          // Agreeing to terms / privacy / consent is the user's call each time: never kept as an answer to reuse.
          if (/agree|consent|terms|privacy|conditions|accept|أوافق|موافق|الشروط|الأحكام|الخصوصية|إقرار|أقر/i.test(`${f.group} ${f.label}`)) continue;
          if (f.group && f.checked && !prev?.checked) learned.push({ question: f.group, answer: f.label }); // no question text = nothing to reuse
        } else if (f.value && f.value !== prev?.value) {
          learned.push({ question, answer: f.value });
        }
      }
      if (learned.length) debugLog('run', { type: 'answers-learned', learned, ...(dryRun ? { read: (after?.fields || []).filter((f) => f.kind !== 'text' || f.value).slice(0, 25).map(({ id, kind, group, label, value, checked, options }) => ({ id, kind, group, label, value, checked, options: options?.slice(0, 6) })) } : {}) });
      if (learned.length) {
        await addAnswers(learned);
        log('step', `تعلّمت ${learned.length} إجابة — المرة الجاية ما أوقفك عليها`);
      }
    } catch { /* page may have navigated away; nothing to learn */ }
  }

  function skipJob(job, why) {
    stepper('submit', 'skip');
    bump('skipped');
    log('skipped', `${job.title} — ${why}`, { url: job.url });
    remember(job, `تخطّي: ${why}`); // passed on (by the user, or the step limit): don't bring it back next run
    countFail(why);
  }

  // ---------- sign in first (results then match the user's account) ----------
  // Checked once per run, for every enabled site, before any searching (see run()).
  const loginCache = {};
  async function ensureLoggedIn(siteId, url) {
    if (siteId in loginCache) return loginCache[siteId];
    const name = SITE_NAMES[siteId];
    let asked = false;
    for (let attempt = 0; attempt < 3; attempt++) {
      checkStop();
      emit({ type: 'phase', text: `${name}: نتأكد إنك مسجل دخول…` });
      await openInWorkTab(url);
      const state = await onPage(loginState);
      // Jadarat: "can't tell" means ask once; after the user confirms, trust them.
      const unsure = state === null && siteId === 'jadarat' && !asked;
      if (state !== false && !unsure) {
        log('step', `${name}: مسجل دخول ✓`);
        return (loginCache[siteId] = true);
      }
      const how = siteId === 'jadarat' ? 'بالنفاذ' : '';
      const a = await needUser(`سجّل دخولك في ${name} ${how} (أول مرة بس — بعدها الجلسة تنحفظ)، وبعدها اضغط كمّلت. إذا أنت مسجل أصلاً، اضغط كمّلت.`, { title: name, company: '' });
      asked = true;
      if (a === 'skip') { log('skipped', `${name}: تخطيته (ما تم تسجيل الدخول)`); return (loginCache[siteId] = false); }
    }
    log('error', `${name}: ما قدرت أتأكد من تسجيل الدخول — بكمّل`);
    return (loginCache[siteId] = true);
  }

  // ---------- account check: suggest fixes to the user's profile on the site ----------
  const ACCOUNT_SITES = new Set(['bayt', 'jadarat']); // LinkedIn profiles are edited in pop-ups — left to the user
  const SAVE_BUTTON = /^(save|save changes|update|submit changes|حفظ|حفظ التغييرات|تحديث|تعديل وحفظ)\b/i;

  // A question with buttons in the side panel (e.g. the first-visit profile suggestion).
  async function askChoice(message, options) {
    emit({ type: 'choice', message, options });
    const answer = await new Promise((resolve) => { waiter = resolve; });
    waiter = null;
    emit({ type: 'choice_done' });
    if (answer === 'stop') throw new Stopped();
    return answer;
  }

  // First time we're signed in on a site that keeps a CV / professional file: offer the profile
  // tool once (never again for that site, whatever the answer; the tool stays in the panel).
  async function offerProfileReview(siteId, startUrl) {
    const { profileOffered = {} } = await chrome.storage.local.get('profileOffered');
    if (profileOffered[siteId]) return;
    profileOffered[siteId] = Date.now();
    await chrome.storage.local.set({ profileOffered });
    const name = SITE_NAMES[siteId];
    const what = siteId === 'jadarat' ? 'ملف مهني' : 'سيرة ذاتية';
    const c = await askChoice(
      `أول مرة ندخل ${name} — فيه ${what} مرتبطة بحسابك. تبي أراجعها الحين وأقترح تعديلات من سيرتك؟ (أنت توافق على كل تعديل)`,
      [{ id: 'now', label: 'راجعها الحين' }, { id: 'later', label: 'لاحقاً' }],
    );
    if (c === 'now') await reviewAccount(siteId, startUrl);
    else log('step', `${name}: تقدر تراجع ${what} متى ما تبي من زر "راجع ملفي في المواقع"`);
  }

  async function askApproval(review) {
    emit({ type: 'account_review', ...review });
    const answer = await new Promise((resolve) => { waiter = resolve; });
    waiter = null;
    emit({ type: 'account_review_done' });
    if (answer === 'stop') throw new Stopped();
    return answer && typeof answer === 'object' ? answer : { approved: [] };
  }

  // The user's own profile / CV page on a site (Jadarat calls it "الملف المهني"):
  // 1) the address saved from before, 2) a "profile / CV" link on the site, 3) ask the user ONCE to
  // open it, then remember the address for every later run.
  async function profilePageFor(siteId, startUrl) {
    const { profilePages = {} } = await chrome.storage.local.get('profilePages');
    if (profilePages[siteId]) return profilePages[siteId];
    await openInWorkTab(startUrl);
    let link = await onPage(findProfileLink);
    if (!link) {
      const name = SITE_NAMES[siteId];
      const a = await needUser(`افتح صفحة ملفك المهني / سيرتك الذاتية في ${name} (في نفس التبويب)، وبعدها اضغط كمّلت. أسويها مرة وحدة وأحفظ مكانها.`, { title: name, company: '' });
      if (a === 'skip') return '';
      const here = await currentUrl();
      const sameSite = (() => { try { return siteKey(new URL(here).hostname) === siteKey(new URL(startUrl).hostname); } catch { return false; } })();
      if (!sameSite || here.split('#')[0] === startUrl.split('#')[0]) return '';
      link = here;
    }
    profilePages[siteId] = link;
    await chrome.storage.local.set({ profilePages });
    return link;
  }

  // Runs only when the user asks: from the "راجع ملفي" tool, or by accepting the first-visit suggestion.
  async function reviewAccount(siteId, startUrl) {
    const name = SITE_NAMES[siteId];
    const { accountReviewed = {} } = await chrome.storage.local.get('accountReviewed');
    const markReviewed = async () => {
      accountReviewed[siteId] = Date.now();
      await chrome.storage.local.set({ accountReviewed });
    };

    emit({ type: 'phase', text: `${name}: أراجع حسابك…` });
    const link = await profilePageFor(siteId, startUrl);
    if (!link) { log('skipped', `${name}: ما لقيت صفحة ملفك — بسألك عنها المرة الجاية`); return; }
    await openInWorkTab(link);
    // A saved address that now lands elsewhere (expired link, login page) is forgotten.
    const landed = await currentUrl();
    if (new URL(landed).pathname !== new URL(link).pathname || (await onPage(loginState)) === false) {
      const { profilePages = {} } = await chrome.storage.local.get('profilePages');
      delete profilePages[siteId];
      await chrome.storage.local.set({ profilePages });
      log('skipped', `${name}: رابط ملفك المحفوظ ما عاد يشتغل — بدوّره من جديد المرة الجاية`);
      return;
    }
    const form = await onPage(collectFormFields);
    if (!form?.fields?.length) {
      log('skipped', `${name}: صفحة ملفك ما فيها حقول تتعدل مباشرة — راجعها بنفسك`, { url: link });
      return markReviewed();
    }
    let suggestion;
    try {
      suggestion = await send({ type: 'planFormFill', form });
    } catch (err) {
      log('error', `${name}: ما قدرت أراجع حسابك (${err.message})`);
      return;
    }
    const labelOf = (f) => f.label || f.group || f.id;
    if (!suggestion.changes.length && !suggestion.needsUser.length) {
      log('step', `${name}: حسابك مكتمل ✓`);
      return markReviewed();
    }

    const decision = await askApproval({
      site: name,
      url: link,
      changes: suggestion.changes.map((c) => ({
        id: c.id, label: labelOf(c.field), value: c.value, source: c.source,
        current: 'checked' in c.field ? (c.field.checked ? 'محدد' : 'غير محدد') : (c.field.value || ''),
      })),
      missing: suggestion.needsUser.map((n) => ({ label: labelOf(n.field), why: n.why })),
    });
    await markReviewed();
    const chosen = suggestion.changes
      .filter((c) => decision.approved.includes(c.id))
      .map((c) => ({ id: c.id, kind: c.field.kind, value: c.value }));
    if (!chosen.length) { log('skipped', `${name}: ما عدّلت حسابك (رفضت الاقتراحات)`); return; }

    const res = await onPage(applyFormFill, [chosen]);
    const okN = (res || []).filter((r) => r.ok).length;
    const snap = await onPage(snapshotPage);
    const save = snap?.buttons.find((b) => SAVE_BUTTON.test(b.text.trim()));
    if (save) {
      await onPage(clickButton, [save.id]); // the user approved these exact changes
      await sleep(1500);
      log('step', `${name}: عدّلت ${okN} حقل في حسابك وحفظت ✓`, { url: link });
    } else {
      await needUser(`عبّيت ${okN} حقل في ملفك على ${name} — اضغط زر الحفظ في الصفحة، وبعدها كمّلت.`, { title: name, company: '' });
      log('step', `${name}: عدّلت ${okN} حقل في حسابك ✓`, { url: link });
    }
  }

  // ---------- trust gates (mandatory) ----------
  // The employer must be a real, verifiable company — otherwise we don't apply.
  async function employerOk(job, adText = '') {
    if (job.confidential) {
      // Only reachable when the user enabled confidential companies; applying stays on the job board.
      if (plan?.allowConfidential || dryRun) { stepper('analyze', 'done', 'شركة سرية'); return true; } // a test goes on (safety checks on the apply site still apply)
      // Said out loud (it used to drop the job silently): no company named = not applied.
      stepper('analyze', 'skip', 'شركة غير معلنة');
      bump('skipped');
      log('skipped', `${job.title}: ما قدّمت — الإعلان ما يذكر اسم الشركة (الشركات السرية مقفلة في الإعدادات)`, { url: job.url });
      return false;
    }
    stepper('analyze', 'active', 'تحقق من الشركة');
    let verdict;
    let failed = false;
    try {
      verdict = await verifyCompany({ company: job.company, jobTitle: job.title, sourceUrl: job.url, adText });
    } catch (err) {
      if (err instanceof Stopped) throw err;
      failed = true; // a temporary error — try this job again next run
      verdict = { legitimate: false, redFlags: [`ما قدرنا نتحقق: ${err.message}`] };
    }
    // Not well known, but researched and no scam signs: apply, without any sensitive details.
    if (!verdict.legitimate && !failed && verdict.scam === false) {
      job.limited = true;
      stepper('analyze', 'done', 'شركة غير معروفة — بدون معلومات حساسة');
      log('step', `${job.company}: شركة غير معروفة بس ما فيها علامات احتيال — بقدّم بدون معلومات حساسة`, { url: job.url });
      return true;
    }
    if (!verdict.legitimate) {
      if (!failed) remember(job, 'شركة غير موثقة');
      bump('skipped');
      log('skipped', `${job.company || 'شركة غير معلنة'}: ما قدّمت — ما قدرنا نثبت إنها شركة حقيقية${verdict.redFlags?.length ? ` (${verdict.redFlags.join('، ')})` : ''}`, { url: job.url });
      stepper('analyze', 'skip', 'شركة غير موثقة');
      return false;
    }
    stepper('analyze', 'done', 'شركة موثقة ✓');
    job.companyDomain = verdict.officialDomain;
    return true;
  }

  // ---------- web search for engines that can't search themselves ----------
  // Bing, in a background tab of the user's own browser, like a person searching. A CAPTCHA ends
  // the search (never solved); whatever was found so far is used.
  async function googleNotes(queries, exclude = []) {
    if ((await getSettings()).engine === 'claude') return ''; // Claude searches on its own
    const searches = [];
    let tab;
    try {
      // Its own tab, in front of the user (live), so the work tab keeps its page; closed afterwards.
      tab = await chrome.tabs.create({ url: 'about:blank', active: true });
      for (const [i, q] of queries.entries()) {
        checkStop();
        if (i) await sleep(2500 + Math.random() * 2000); // a person's pace — rapid searches trigger checks
        await chrome.tabs.update(tab.id, { url: searchUrl(q) });
        await sleep(300);
        await raceStop(waitForLoad(tab.id));
        await sleep(400);
        await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: showActivity, args: [`أبحث في النت: ${q}`, ''] }).catch(() => {});
        const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: readSearchResults });
        const r = res?.result;
        if (!r || r.captcha) { log('step', 'محرك البحث طلب تحقق — كمّلت بدون بحث'); break; }
        searches.push({ query: q, results: r.results || [] });
      }
    } catch (err) {
      if (err instanceof Stopped) throw err;
    } finally {
      if (tab) await chrome.tabs.remove(tab.id).catch(() => {});
      if (workTabId != null) await chrome.tabs.update(workTabId, { active: true }).catch(() => {}); // back to the work
    }
    return formatNotes(searches, exclude);
  }

  // Company check: cached / free verdicts come straight back; otherwise search first, then judge.
  async function verifyCompany(msg) {
    const r = await send({ type: 'verifyEmployer', ...msg });
    if (!r.needsSearch) return r.verdict;
    emit({ type: 'phase', text: `أبحث في النت عن ${msg.company}…` });
    const searchNotes = await googleNotes(verifyQueries(msg.company, msg.applyUrl));
    return (await send({ type: 'verifyEmployer', ...msg, searchNotes })).verdict;
  }

  // An external apply link must be the company's official site (Claude's research + code checks).
  async function externalSiteOk(job, url) {
    let verdict;
    try {
      verdict = await verifyCompany({ company: job.company, jobTitle: job.title, applyUrl: url, sourceUrl: job.url });
    } catch (err) {
      if (err instanceof Stopped) throw err;
      verdict = { legitimate: false, applyUrlIsOfficial: false };
    }
    // Free mode can't research the company: a link whose domain matches the company name and an ad
    // with no scam signs is accepted, and the application then goes without sensitive details.
    const freeOk = verdict.free && !verdict.scam && verdict.applyUrlIsOfficial;
    const check = (extra = {}) => companies.trustProblem({
      company: job.company,
      companyDomain: verdict.officialDomain,
      applyUrl: url,
      trust: {
        officialDomain: !!((verdict.legitimate || freeOk) && verdict.applyUrlIsOfficial),
        evidence: verdict.evidence || (freeOk ? 'النطاق يطابق اسم الشركة' : ''),
        ...extra,
      },
    });
    let problem = check();
    // A known company on a hiring system under a short name (cnx.wd1.myworkdayjobs.com = Concentrix):
    // accepted only if the company's own official site links to that exact host.
    const host = new URL(url).hostname.toLowerCase();
    if ((problem === 'النطاق ما يطابق الشركة' || problem === 'ما ثبت إنه الموقع الرسمي') && companies.isAtsHost(host) && verdict.legitimate && verdict.officialDomain
      && await officialSiteLinksTo(job, verdict.officialDomain, host)) {
      problem = check({ officialDomain: true, evidence: `موقع ${verdict.officialDomain} الرسمي يربط على ${host}`, linkedFromOfficial: host });
      if (!problem) log('step', `${job.company}: موقعهم الرسمي ${verdict.officialDomain} يربط على ${host} ✓`);
    }
    if (problem) {
      bump('skipped');
      log('skipped', `${job.company}: ما قدّمت — رابط التقديم مو موقع رسمي (${problem}): ${new URL(url).hostname}`, { url: job.url });
      stepper('open', 'skip', 'موقع غير موثوق');
      remember(job, `رابط تقديم غير رسمي: ${new URL(url).hostname}`); // don't re-check (two model calls) every run
      return false;
    }
    if (!verdict.legitimate) job.limited = true; // not researched: no sensitive details
    log('step', `${job.company}: موقع التقديم يطابق الشركة ✓${job.limited ? ' — بدون معلومات حساسة' : ''}`);
    return true;
  }

  // Does the company's own official site link to this hiring-system host? Read live (its careers
  // pages, then home page); the official domain must itself look like the company's. Remembered.
  async function officialSiteLinksTo(job, domain, host) {
    domain = domain.toLowerCase().replace(/^www\./, '');
    if (companies.isAtsHost(domain) || companies.trustProblem({ company: job.company, companyDomain: domain, applyUrl: `https://${domain}/`, trust: { officialDomain: true, evidence: 'check' } })) return false;
    const key = `${domain}|${host}`;
    const { atsLinks = {} } = await chrome.storage.local.get('atsLinks');
    if (key in atsLinks) return atsLinks[key];
    log('step', `${job.company}: أتأكد إن موقعهم الرسمي ${domain} يربط على ${host}…`);
    let linked = false;
    for (const page of [`https://${domain}/careers`, `https://careers.${domain}/`, `https://jobs.${domain}/`, `https://${domain}/`]) {
      try {
        const html = (await fetchHtml(page)).toLowerCase();
        const final = new URL((await chrome.tabs.get(workTabId)).url).hostname.toLowerCase().replace(/^www\./, '');
        if (final === host) { linked = true; break; } // the official careers address sends you straight there
        if (!(final === domain || final.endsWith(`.${domain}`))) continue; // redirected somewhere else
        if (html.includes(`//${host}`)) { linked = true; break; }
      } catch (err) {
        if (err instanceof Stopped) throw err;
      }
    }
    await chrome.storage.local.set({ atsLinks: { ...atsLinks, [key]: linked } });
    return linked;
  }

  // Clicks LinkedIn's external Apply and returns where it leads (new tab or same tab).
  async function followExternalApply() {
    const created = new Promise((resolve) => {
      const onCreated = (tab) => {
        if (tab.openerTabId !== workTabId) return;
        chrome.tabs.onCreated.removeListener(onCreated);
        resolve(tab.id);
      };
      chrome.tabs.onCreated.addListener(onCreated);
      setTimeout(() => { chrome.tabs.onCreated.removeListener(onCreated); resolve(null); }, 8000);
    });
    await onPage(linkedin.clickApply);
    const newTabId = await created;
    let url = '';
    if (newTabId) {
      for (let i = 0; i < 30; i++) {
        await sleep(500);
        const t = await chrome.tabs.get(newTabId).catch(() => null);
        url = t?.url || t?.pendingUrl || '';
        if (url && !/^about:|linkedin\.com/.test(url) && t.status === 'complete') break;
      }
      await chrome.tabs.remove(newTabId).catch(() => {});
    } else {
      url = await currentUrl();
    }
    return url && /^https?:/.test(url) && !/linkedin\.com/.test(url) ? url : '';
  }

  function showJob(job, analysis) {
    emit({ type: 'job', job });
    stepper('analyze', 'done', `${analysis.score}%`);
  }

  // ---------- site: Bayt ----------
  async function runBayt(searchProfile, quota) {
    let applied = 0;
    if (!(await ensureLoggedIn('bayt', 'https://www.bayt.com/en/saudi-arabia/jobs/'))) return 0;
    const isExcluded = makeExclude(searchProfile);
    const seen = new Set();
    // Like a person: one title in the user's city, page 1, page 2, ... until a page has nothing,
    // then the next city (up to two), then the next title. Bayt can't search several titles at once.
    const cities = (searchProfile.cities || []).slice(0, 2);
    const places = cities.length ? cities : [''];
    for (const title of searchProfile.targetTitlesEn || []) {
     for (const city of places) {
      for (let pageNo = 1; pageNo <= MAX_PAGES; pageNo++) {
      checkStop();
      const url = bayt.pageUrl(title, city, pageNo);
      if (!url) break;
      emit({ type: 'phase', text: `Bayt: ${title}${city ? ` — ${city}` : ''} — صفحة ${pageNo}` });
      let jobs = [];
      try {
        jobs = bayt.parseResults(await fetchHtml(url)).filter((j) => !j.external);
      } catch (err) {
        if (!err.notFound) log('error', err.message); // 404 = no results for this title/city
        break;
      }
      if (!jobs.length) break; // past the last page
      // Past the last page Bayt shows page 1 again: nothing new on this page = done with this search.
      if (!jobs.some((j) => !seen.has(j.id))) break;
      const keep = await screen(await freshJobs('bayt', jobs, isExcluded, seen));
      const picked = await analyzeMany(keep, async (job) => bayt.parseJobText(await fetchHtml(job.url)));

      for (const { job, analysis, text } of picked) {
        checkStop();
        emit({ type: 'phase', text: `Bayt: ${applied} من ${quota}` });
        try {
          showJob(job, analysis);
          const adText = text || bayt.parseJobText(await fetchHtml(job.url)); // cached analyses carry no text
          if (!(await employerOk(job, adText))) continue; // mandatory: real company only
          const pdf = await tailoredPdf(job, adText);
          stepper('open', 'active');
          const startUrl = bayt.applyUrl(job);
          await openInWorkTab(startUrl);
          stepper('open', 'done');
          if ((await applyLoop(job, analysis, { siteId: 'bayt', startUrl, pdf, boardName: 'Bayt' })) === 'applied') {
            if (++applied >= quota) return applied;
            await sleep(PAUSE_BETWEEN_APPLICATIONS_MS);
          }
        } catch (err) {
          if (err instanceof Stopped) throw err;
          bump('skipped');
          log('error', `${job.title}: ${err.message}`, { url: job.url });
        }
      }
      }
     }
    }
    return applied;
  }

  // ---------- site: Jadarat ----------
  async function runJadarat(searchProfile, quota) {
    let applied = 0;
    const isExcluded = makeExclude(searchProfile);
    const seen = new Set();
    const queries = searchProfile.targetTitlesAr || [];
    if (!queries.length) { log('error', 'ما فيه مسميات عربية في ملف البحث — جدارات تبحث بالعربي.'); return 0; }
    if (!(await ensureLoggedIn('jadarat', jadarat.LISTING_URL))) return 0;
    // Like a person: type one title, apply through page 1, then page 2, ... (12 jobs per page)
    // until the pages run out, then the next title. Jadarat's search takes one title at a time.
    const maxPage = MAX_PAGES;
    const openListing = async (query, page) => {
      await openInWorkTab(jadarat.LISTING_URL);
      let res = await onPage(jadarat.searchListing, [query]);
      // Jadarat sometimes leaves the page blank (no box, no cards): reload once, like a person would.
      if (!res?.ok && !res?.end) {
        log('step', 'جدارات: الصفحة ما اشتغلت — أحدّثها وأجرب مرة ثانية');
        await chrome.tabs.reload(workTabId).catch(() => {});
        await sleep(800);
        await raceStop(waitForLoad(workTabId));
        res = await onPage(jadarat.searchListing, [query]);
      }
      // Still no box (seen live: a filters panel with date fields instead of the list): look at the
      // page and sort it out like a person (close the panel, scroll...), then try once more.
      if (!res?.ok && !res?.end && await recover({ title: 'البحث في جدارات', company: 'جدارات' }, `خانة البحث وقائمة الوظائف مو ظاهرة (${res?.error || ''})`, [])) {
        res = await onPage(jadarat.searchListing, [query]);
      }
      if (!res?.ok) return res;
      return page > 1 ? onPage(jadarat.goToPage, [page]) : res;
    };

    for (const query of queries) {
     for (let page = 1; page <= maxPage; page++) {
      checkStop();
      emit({ type: 'phase', text: `جدارات: أبحث عن "${query}"${page > 1 ? ` — صفحة ${page}` : ''}…` });
      const res = await openListing(query, page);
      if (!res?.ok) { if (!res?.end) log('error', res?.error || 'البحث في جدارات ما اشتغل'); break; }
      const cards = res.cards.map((c) => ({ id: jadarat.jobKey(c), index: c.index, title: c.title, company: c.company, city: c.city }));
      if (!cards.length) break;
      const keep = await screen(await freshJobs('jadarat', cards, isExcluded, seen));

      for (const job of keep) {
        checkStop();
        emit({ type: 'job', job });
        stepper('analyze', 'active');
        try {
          // Open the job's details page (twice if the first click didn't take). Never analyze the list itself.
          let details = null;
          for (let attempt = 0; attempt < 2 && !details?.ok; attempt++) {
            if (!(await openListing(query, page))?.ok) break;
            if (!(await onPage(jadarat.openCard, [job.index]))?.ok) break;
            await sleep(1200);
            await waitForLoad(workTabId);
            details = await onPage(jadarat.readDetails);
          }
          if (!details?.ok) {
            stepper('analyze', 'skip', 'ما انفتحت');
            log('skipped', `${job.title} — ما انفتحت صفحة تفاصيل الوظيفة، بجربها مرة ثانية في التشغيلة الجاية`);
            debugLog('run', { type: 'jadarat-details-failed', job: job.title, url: details?.url, seen: details?.seen });
            continue; // technical: not remembered as unsuitable
          }
          // The listing can reorder between searches; make sure we opened the same job.
          const firstWord = job.title.split(/\s+/)[0];
          if (firstWord && !details.text.includes(firstWord)) { stepper('analyze', 'skip', 'تغيّرت القائمة'); continue; }
          job.url = details.url;
          const { analysis } = await send({ type: 'analyzeJob', job: { url: details.url, title: job.title, text: details.text } });
          checkStop();
          if (!verdictOk(job, analysis)) { stepper('analyze', 'skip', `${analysis.score}%`); continue; }
          stepper('analyze', 'done', `${analysis.score}%`);
          stepper('tailor', 'skip', 'جدارات تستخدم ملفك فيها');
          stepper('open', 'done');
          // Press "تقديم" in code — the generic agent once clicked "copy ad number" instead.
          const pressed = await onPage(jadarat.clickApply);
          if (pressed?.already) {
            await recordApplication({ site: 'jadarat', id: job.id, url: job.url, title: job.title, company: job.company, status: 'applied' });
            bump('skipped'); log('skipped', `${job.title} — مقدّم عليها من قبل`); continue;
          }
          if (pressed?.login) { delete loginCache.jadarat; if (!(await ensureLoggedIn('jadarat', details.url))) return applied; }
          if (pressed?.ok) { await sleep(1500); await waitForLoad(workTabId); }
          stepper('submit', 'active');
          if ((await applyLoop(job, analysis, {
            siteId: 'jadarat', startUrl: details.url, boardName: 'جدارات (بالنفاذ)',
            firstStep: pressed?.ok ? `ضغطت زر "${pressed.text}" في صفحة الوظيفة` : '',
          })) === 'applied') {
            if (++applied >= quota) return applied;
            await sleep(PAUSE_BETWEEN_APPLICATIONS_MS);
          }
        } catch (err) {
          if (err instanceof Stopped) throw err;
          bump('skipped');
          log('error', `${job.title}: ${err.message}`);
        }
      }
     }
    }
    return applied;
  }

  // ---------- site: LinkedIn (user presses the final Submit) ----------
  async function runLinkedIn(searchProfile, quota) {
    let applied = 0;
    const isExcluded = makeExclude(searchProfile);
    const seen = new Set();
    if (!(await ensureLoggedIn('linkedin', 'https://www.linkedin.com/jobs/'))) return 0;
    // Like a person: type several titles at once (LinkedIn understands OR), search all of Saudi Arabia
    // once (the analysis checks the city), then page 1, page 2, ... before the next group of titles.
    const titles = searchProfile.targetTitlesEn || [];
    const groups = [];
    for (let i = 0; i < titles.length; i += 3) groups.push(titles.slice(i, i + 3));

    for (const group of groups) {
      const query = linkedin.orQuery(group);
      for (let pageNo = 1; pageNo <= MAX_PAGES; pageNo++) {
        checkStop();
        emit({ type: 'phase', text: `LinkedIn: ${group.join('، ')} — صفحة ${pageNo}` });
        await openInWorkTab(linkedin.searchUrl(query, 'Saudi Arabia', pageNo));
        if (linkedin.isLoginWall(await currentUrl())) {
          const a = await needUser('سجّل دخولك في LinkedIn (أول مرة بس) وبعدها اضغط كمّلت.', { title: 'LinkedIn', company: '' });
          if (a === 'skip') return applied;
          await openInWorkTab(linkedin.searchUrl(query, 'Saudi Arabia', pageNo));
        }
        const cards = (await onPage(linkedin.readCards)) || [];
        if (dryRun && pageNo === 1 && cards.length < 3) { // dev: too few cards = the layout changed; log its shape
          const shape = await onPage(linkedin.resultsDebug).catch(() => null);
          debugLog('run', { type: 'linkedin-no-cards', query, pageNo, cards: cards.length, ...shape });
        }
        if (!cards.length) {
          const seenPage = await onPage(linkedin.resultsDebug).catch(() => null);
          debugLog('run', { type: 'linkedin-no-cards', query, pageNo, ...seenPage });
          if (pageNo === 1) log('step', `LinkedIn: ما قريت ولا وظيفة من صفحة النتائج (${seenPage?.jobLinks ?? 0} رابط وظايف في الصفحة)`);
          break; // past the last page (or nothing found)
        }
        const jobs = cards.map((c) => ({ ...c, url: linkedin.jobUrl(c.id) }));
        const keep = await screen(await freshJobs('linkedin', jobs, isExcluded, seen));

        for (const job of keep) {
          checkStop();
          emit({ type: 'job', job });
          stepper('analyze', 'active');
          try {
            await openInWorkTab(job.url);
            const page = await onPage(readJobPage);
            let analysis = await getCachedAnalysis(job.url);
            if (!analysis) analysis = (await send({ type: 'analyzeJob', job: { url: job.url, title: job.title, text: page?.text || '', hidden: page?.hidden || 0 } })).analysis;
            checkStop();
            if (!verdictOk(job, analysis)) { stepper('analyze', 'skip', `${analysis.score}%`); continue; }
            stepper('analyze', 'done', `${analysis.score}%`);

            // Mandatory: the employer must be real.
            if (!(await employerOk(job, page?.text || ''))) continue;

            const info = await onPage(linkedin.applyInfo);
            // Dev tests try both ways of applying: DRY_PER_SITE Easy Apply and DRY_PER_SITE on the company's site.
            if (dryRun && info?.kind && liKinds[info.kind] >= DRY_PER_SITE) {
              log('step', `[DRY-RUN] ${job.title}: ${info.kind === 'easy' ? 'Easy Apply' : 'موقع الشركة'} — جربت ${DRY_PER_SITE} منها، أدوّر على النوع الثاني`);
              continue;
            }
            if (info?.kind) job.applyKind = info.kind;
            if (info?.kind === 'easy') {
              const pdf = await tailoredPdf(job, page?.text || '');
              stepper('open', 'done');
              const r = await applyLoop(job, analysis, { siteId: 'linkedin', startUrl: job.url, pdf, userSubmits: true, boardName: 'LinkedIn' });
              if (r === 'applied') { if (++applied >= quota) return applied; await sleep(PAUSE_BETWEEN_APPLICATIONS_MS); }
              continue;
            }
            if (info?.kind !== 'external') { bump('skipped'); log('skipped', `${job.title} — ما لقيت زر التقديم`, { url: job.url }); continue; }
            if (job.confidential) { bump('skipped'); log('skipped', `${job.title} — شركة سرية برابط خارجي، ما نقدّم (ما نقدر نتحقق من الموقع)`, { url: job.url }); continue; }

            // External apply: follow LinkedIn's link to the company's site, then verify that site.
            stepper('open', 'active');
            const externalUrl = await followExternalApply();
            if (!externalUrl) { bump('skipped'); log('skipped', `${job.title} — ما قدرت أوصل لرابط التقديم الخارجي`, { url: job.url }); continue; }
            const siteOk = await externalSiteOk(job, externalUrl);
            if (!siteOk) continue;
            const pdf = await tailoredPdf(job, page?.text || '');
            await openInWorkTab(externalUrl);
            stepper('open', 'done');
            const r = await applyLoop({ ...job, url: externalUrl }, analysis, { siteId: 'linkedin', startUrl: externalUrl, pdf, allowSignup: true });
            if (r === 'applied') {
              if (++applied >= quota) return applied;
              await sleep(PAUSE_BETWEEN_APPLICATIONS_MS);
            }
          } catch (err) {
            if (err instanceof Stopped) throw err;
            bump('skipped');
            log('error', `${job.title}: ${err.message}`, { url: job.url });
          }
        }
      }
    }
    return applied;
  }

  // ---------- a job site the user added (results page -> postings -> apply) ----------
  // The user chose the board; each EMPLOYER must still pass the mandatory trust check.
  async function runCustom(site, searchProfile, quota) {
    let applied = 0;
    const isExcluded = makeExclude(searchProfile);
    const seen = new Set();
    // Saved link is a plain listing? Use the site's own search box, like a person would.
    let searchUrl = site.searchUrl;
    if (!searchUrl.includes('{q}')) {
      await openInWorkTab(site.searchUrl);
      const tpl = await onPage(findSearchTemplate).catch(() => '');
      if (tpl) { searchUrl = tpl; log('step', `${site.name}: بستخدم خانة البحث في الموقع، وأبحث مسمّى مسمّى`); }
    }
    const titles = [...new Set([...(searchProfile.targetTitlesAr || []), ...(searchProfile.targetTitlesEn || [])])];
    let staleQueries = 0;
    // A listing link: its own pages first, newest ads (on many boards the search box doesn't really search) —
    // their titles are screened; then the search, title by title, for what's left.
    const queries = searchUrl.includes('{q}') ? [...(searchUrl !== site.searchUrl ? [null] : []), ...titles] : [null];
    // Like a person: one title, page 1, page 2 (the site's own "next" link), ... then the next title.
    for (const q of queries) {
     let url = q == null ? site.searchUrl : fillQuery(searchUrl, q);
     for (let pageNo = 1; pageNo <= MAX_PAGES && url; pageNo++) {
      checkStop();
      emit({ type: 'phase', text: `${site.name}: ${q ? `"${q}" — ` : 'كل الوظايف — '}صفحة ${pageNo}` });
      await openInWorkTab(url);
      // A link back to the listing / search page itself ("تصفح أحدث الوظائف") is navigation, not a job.
      const bare = (u) => String(u || '').split('#')[0].replace(/\/+$/, '').toLowerCase();
      const jobs = ((await onPage(collectJobLinks)) || []).filter((j) => bare(j.url) !== bare(site.searchUrl) && bare(j.url) !== bare(url));
      const nextUrl = (await onPage(findNextPage)) || '';
      if (!jobs.length) { if (pageNo === 1) log('step', `${site.name}: ما فيه نتائج${q ? ` لـ "${q}"` : ''}`, { url }); break; }
      if (pageNo > 1 && !jobs.some((j) => !seen.has(j.id))) break; // the same results again = past the last page
      const fresh = await freshJobs(site.id, jobs, isExcluded, seen);
      log('step', `${site.name}: ${q ? `"${q}" ` : ''}صفحة ${pageNo} — ${jobs.length} وظيفة، ${fresh.length} جديدة`);
      // Searches that keep bringing back nothing new (the site's search doesn't really search): stop, don't go through every title.
      if (pageNo === 1) staleQueries = fresh.length ? 0 : staleQueries + 1;
      if (staleQueries >= 4) { log('step', `${site.name}: آخر 4 بحوث ما جابت شي جديد — خلصت اللي في الموقع`); return applied; }
      const keep = await screen(fresh);

      for (const job of keep) {
        checkStop();
        emit({ type: 'phase', text: `${site.name}: ${applied} من ${quota}` });
        emit({ type: 'job', job });
        stepper('analyze', 'active');
        try {
          await openInWorkTab(job.url);
          const page = await onPage(readJobPage);
          const { analysis } = await send({ type: 'analyzeJob', job: { url: job.url, title: job.title, text: page?.text || '', hidden: page?.hidden || 0 } });
          checkStop();
          if (!verdictOk(job, analysis)) { stepper('analyze', 'skip', `${analysis.score}%`); continue; }
          job.title = analysis.job?.title || job.title;
          job.company = analysis.job?.company || '';
          if (!job.company || /confidential|سري|غير معلن|undisclosed/i.test(job.company)) job.confidential = true;
          showJob(job, analysis);
          if (!(await employerOk(job, page?.text || ''))) continue; // mandatory: real company only
          // News-style boards only post the ad: applying is on the employer's own site, behind a link
          // ("اضغط هنا للانتقال إلى بوابة التقديم الرسمية", often a short link). Follow it, and go on only if
          // where it lands is the company's official site — same check as LinkedIn's outside links.
          const out = await onPage(() => {
            const APPLY = /تقديم|التقديم|قدّم|قدم الآن|بوابة|رابط التقديم|apply/i;
            const a = [...document.querySelectorAll('main a[href], article a[href], a[href]')].find((x) => x.getClientRects().length
              && /^https?:/.test(x.href) && new URL(x.href).hostname !== location.hostname && APPLY.test(x.innerText || ''));
            return a?.href || '';
          }).catch(() => '');
          let startUrl = job.url;
          let applyAs = { siteId: site.id, boardName: site.name, stayOnSite: true };
          if (out) {
            stepper('open', 'active');
            await openInWorkTab(out);
            const landed = (await chrome.tabs.get(workTabId).catch(() => null))?.url || '';
            if (!/^https?:/.test(landed) || new URL(landed).hostname === new URL(job.url).hostname) { bump('skipped'); log('skipped', `${job.title} — رابط التقديم ما فتح`, { url: job.url }); countFail('رابط التقديم ما فتح'); continue; }
            log('step', `${job.title}: رابط التقديم يودّي على ${new URL(landed).hostname}`);
            if (!(await externalSiteOk(job, landed))) continue;
            startUrl = landed;
            job.url = landed;
            applyAs = { siteId: site.id, allowSignup: true };
          }
          const pdf = await tailoredPdf(job, page?.text || '');
          await openInWorkTab(startUrl);
          stepper('open', 'done');
          if ((await applyLoop(job, analysis, { ...applyAs, startUrl, pdf })) === 'applied') {
            if (++applied >= quota) return applied;
            await sleep(PAUSE_BETWEEN_APPLICATIONS_MS);
          }
        } catch (err) {
          if (err instanceof Stopped) throw err;
          bump('skipped');
          log('error', `${job.title}: ${err.message}`, { url: job.url });
        }
      }
      url = nextUrl && nextUrl !== url ? nextUrl : ''; // the site's own next page, if any
     }
    }
    return applied;
  }

  // ---------- built-in application simulator (test the whole flow and see what was sent) ----------
  async function runSandbox(searchProfile, quota) {
    let applied = 0;
    const url = chrome.runtime.getURL('sandbox/sandbox.html');
    await openInWorkTab(url);
    const cards = ((await onPage(sandboxJobs)) || []).filter((c) => c.open);
    log('step', `المحاكي: ${cards.length} وظايف للتجربة — المخرجات تطلع في لوحة المراقبة على يسار الصفحة`);
    for (const card of cards) {
      checkStop();
      const job = { id: card.id, url: `${url}#${card.id}`, title: card.title, company: card.company, site: 'sandbox' };
      emit({ type: 'phase', text: `المحاكي: ${applied} من ${quota}` });
      emit({ type: 'job', job });
      stepper('analyze', 'active');
      try {
        const { analysis } = await send({ type: 'analyzeJob', job: { url: job.url, title: job.title, text: card.text } });
        checkStop();
        if (!verdictOk(job, analysis)) { stepper('analyze', 'skip', `${analysis.score}%`); continue; }
        showJob(job, analysis);
        const pdf = await tailoredPdf(job, card.text);
        const opened = await onPage(sandboxOpenApply, [card.id]);
        if (!opened?.ok) { skipJob(job, 'ما انفتح نموذج التقديم'); continue; }
        await sleep(500);
        stepper('open', 'done');
        if ((await applyLoop(job, analysis, { siteId: 'sandbox', pdf, boardName: 'المحاكي' })) === 'applied') {
          if (++applied >= quota) return applied;
        }
      } catch (err) {
        if (err instanceof Stopped) throw err;
        bump('skipped');
        log('error', `${job.title}: ${err.message}`);
      }
    }
    return applied;
  }

  // ---------- developer test on a real site, nothing sent (the self-debugging loop starts this) ----------
  async function runSiteTest(siteId) {
    const searchProfile = await getSearchProfile();
    if (!searchProfile) throw new Error('ارفع سيرتك من الإعدادات أولاً.');
    if (!SITE_RUNNERS[siteId] || siteId === 'sandbox') throw new Error(`موقع غير معروف: ${siteId}`);
    plan = await getRunPlan();
    isTargetTitle = makeTargetMatcher(searchProfile);
    isRelatedTitle = makeRelatedMatcher(searchProfile);
    log('step', `تجربة على ${SITE_NAMES[siteId]} بدون إرسال — نوقف قبل أي زر يرسل أو يحفظ (${siteId === 'linkedin' ? `${DRY_PER_SITE} Easy Apply و${DRY_PER_SITE} على موقع الشركة` : `${TEST_JOBS} وظايف`})`);
    const { devTestProgress: saved } = await chrome.storage.local.get('devTestProgress');
    testSite = siteId;
    if (saved?.site === siteId && saved.count) {
      dryJobs = saved.count;
      Object.assign(liKinds, saved.kinds || {});
      testDone = new Map((saved.done || []).map((d) => (Array.isArray(d) ? d : [d, ''])));
      log('step', `[DRY-RUN] أكمل التجربة من حيث وقفت — ${dryJobs} وصلت لزر الإرسال قبل${siteId === 'linkedin' ? ` (Easy Apply ${liKinds.easy}، موقع الشركة ${liKinds.external})` : ''}`);
    } else testDone = new Map();
    try {
      await SITE_RUNNERS[siteId](searchTerms(searchProfile), 99);
    } catch (err) {
      if (!(err instanceof TestDone)) throw err;
      await chrome.storage.local.remove('devTestProgress'); // goal reached: the next test starts fresh
    } finally {
      testSite = null;
    }
    return `انتهت التجربة على ${SITE_NAMES[siteId]} — ${dryJobs} وظايف وصلت لزر الإرسال وما أرسلت شي`;
  }

  // ---------- developer test: the simulator only (the self-debugging loop starts this) ----------
  async function runSandboxTest() {
    const searchProfile = await getSearchProfile();
    if (!searchProfile) throw new Error('ارفع سيرتك من الإعدادات أولاً.');
    plan = await getRunPlan();
    isTargetTitle = makeTargetMatcher(searchProfile);
    isRelatedTitle = makeRelatedMatcher(searchProfile);
    const n = await runSandbox(searchTerms(searchProfile), 3);
    return `تجربة المحاكي: قدّمت ${n} من 3`;
  }

  // ---------- "continue here": the user is on an application page and hands it over ----------
  // No search, no list: read this page, check it's safe (mandatory: real company, official or known
  // site), then fill and continue from where it is.
  const BOARD_HOSTS = { 'jadarat.sa': 'jadarat', 'bayt.com': 'bayt', 'linkedin.com': 'linkedin' };
  async function runHere(tabId) {
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    const url = tab?.url || '';
    const isSandbox = url.startsWith(chrome.runtime.getURL('sandbox/'));
    if (!isSandbox && !/^https:\/\//.test(url)) return 'افتح صفحة التقديم (رابط يبدأ بـ https) وبعدها اضغط الزر.';
    workTabId = tabId;
    plan = await getRunPlan();
    const host = isSandbox ? '' : new URL(url).hostname.replace(/^www\./, '');
    const custom = plan.sites.find((s) => s.custom && s.searchUrl && siteKey(new URL(s.searchUrl).hostname) === siteKey(host));
    const board = isSandbox ? 'sandbox' : Object.entries(BOARD_HOSTS).find(([d]) => host === d || host.endsWith(`.${d}`))?.[1] || custom?.id || '';
    const siteId = board || 'company';
    if (custom) SITE_NAMES[custom.id] = custom.name;
    SITE_NAMES.here = 'هذي الصفحة';

    emit({ type: 'phase', text: 'أقرأ الصفحة اللي قدامك…' });
    await onPage(scrollToMain).catch(() => {});
    const page = await onPage(readJobPage).catch(() => null);
    const text = page?.text || '';
    const job = { id: url, url, title: page?.title || tab.title || '', company: '', site: siteId };
    emit({ type: 'job', job });
    stepper('analyze', 'active');
    const { analysis } = await send({ type: 'analyzeJob', job: { url, title: job.title, text, hidden: page?.hidden || 0 } });
    checkStop();
    job.title = analysis.job?.title || job.title;
    job.company = analysis.job?.company || '';
    if (isSandbox && !job.company) job.company = 'المحاكي';
    showJob(job, analysis); // the user chose this job: the score is shown, not used to skip

    // Mandatory trust check, same rules as the full run.
    if (!isSandbox) {
      if (board) {
        if (!job.company || /confidential|سري|غير معلن|undisclosed/i.test(job.company)) job.confidential = true;
        if (!(await employerOk(job, text))) return 'ما كمّلت: ما قدرنا نثبت إن الشركة حقيقية — للأمان ما نقدّم.';
      } else {
        if (!job.company) return 'ما عرفت اسم الشركة من الصفحة — ما أقدر أتأكد إنها موثوقة، فما كمّلت. افتح صفحة الوظيفة نفسها وجرّب.';
        if (!(await externalSiteOk(job, url))) return `ما كمّلت: ${host} مو الموقع الرسمي لـ ${job.company} — للأمان ما نقدّم فيه.`;
      }
    }

    const pdf = await tailoredPdf(job, text);
    stepper('open', 'done', 'الصفحة الحالية');
    const result = await applyLoop(job, analysis, {
      siteId, startUrl: url, pdf, boardName: isSandbox ? 'المحاكي' : (custom?.name || job.company),
      stayOnSite: !isSandbox, allowSignup: siteId === 'company', userSubmits: siteId === 'linkedin',
    });
    return result === 'applied' ? `قدّمت ✓ — ${job.title}${job.company ? ` (${job.company})` : ''}` : 'ما اكتمل التقديم في هذي الصفحة — شوف النشاط تحت.';
  }

  // ---------- official company career sites (web search, trust is mandatory) ----------
  async function runCompanies(searchProfile, quota) {
    let applied = 0;
    const isExcluded = makeExclude(searchProfile);
    const tried = new Set((await getApplications()).filter((a) => a.site === 'company').map((a) => a.url));

    // Engines without their own web search get search results gathered in the browser (once per run).
    let notes;
    for (let round = 0; round < 4 && applied < quota; round++) {
      checkStop();
      emit({ type: 'phase', text: 'أدوّر في النت على مواقع توظيف رسمية للشركات…' });
      let found = [];
      try {
        if (notes === undefined && (await getSettings()).engine !== 'claude') {
          notes = await googleNotes(companyJobQueries(searchProfile), JOB_BOARDS);
          if (!notes) { log('step', 'البحث في النت ما جاب نتائج — تخطيت مواقع الشركات'); break; }
        }
        found = (await send({ type: 'findCompanyJobs', want: Math.min(10, (quota - applied) * 3), excludeUrls: [...tried], searchNotes: notes })).jobs;
      } catch (err) {
        if (err instanceof Stopped) throw err;
        log('error', `البحث في النت: ${err.message}`);
        break;
      }
      const fresh = found.filter((j) => !tried.has(j.applyUrl));
      if (!fresh.length) { log('step', 'ما لقيت وظايف جديدة في مواقع الشركات'); break; }

      for (const item of fresh) {
        checkStop();
        tried.add(item.applyUrl);
        const job = { id: item.applyUrl, url: item.applyUrl, title: item.title, company: item.company, site: 'company' };
        if (await alreadyApplied('company', job) || await recentlySkipped('company', job)) continue; // handled before
        const problem = companies.trustProblem(item);
        if (problem) { bump('skipped'); log('skipped', `${item.company}: رفضتها — ${problem}`); continue; }
        if (isExcluded(job)) { bump('skipped'); continue; }

        emit({ type: 'job', job });
        stepper('analyze', 'active');
        try {
          await openInWorkTab(item.applyUrl);
          const page = await onPage(readJobPage);
          const { analysis } = await send({ type: 'analyzeJob', job: { url: item.applyUrl, title: item.title, text: page?.text || '', hidden: page?.hidden || 0 } });
          checkStop();
          if (!verdictOk(job, analysis)) { stepper('analyze', 'skip', `${analysis.score}%`); continue; }
          stepper('analyze', 'done', `${analysis.score}%`);
          log('step', `${item.company}: موقع رسمي ✓ — ${item.trust.evidence}`);
          const pdf = await tailoredPdf(job, page?.text || '');
          stepper('open', 'done');
          if ((await applyLoop(job, analysis, { siteId: 'company', startUrl: item.applyUrl, pdf, allowSignup: true })) === 'applied') {
            if (++applied >= quota) return applied;
            await sleep(PAUSE_BETWEEN_APPLICATIONS_MS);
          }
        } catch (err) {
          if (err instanceof Stopped) throw err;
          bump('skipped');
          log('error', `${item.company}: ${err.message}`, { url: item.applyUrl });
        }
      }
    }
    return applied;
  }

  // What a site walks through, in order, like a person widening a search that came up short:
  // 1) the exact target titles, 2) the profile's keywords, 3) the core word of each title
  // ("مشرف سلامة" -> "سلامة", "HSE Supervisor" -> "HSE"). Exact titles on Jadarat often return only
  // a handful of jobs; the core word finds the rest, and the analysis keeps only relevant ones.
  // Split by language: English for Bayt/LinkedIn, Arabic for Jadarat.
  const ROLE_WORDS = /^(أخصائي|اخصائي|اختصاصي|فني|مشرف|مدير|منسق|مساعد|موظف|مسؤول|مسئول|رئيس|كبير|أول|اول|مهندس|محلل|ممثل|مندوب|ضابط|عامل|خبير|قسم|إدارة|ادارة|مركز|عام|عامة|خدمات|management|general|services|center|centre|specialist|technician|supervisor|manager|coordinator|assistant|officer|senior|junior|lead|head|engineer|analyst|executive|associate|representative|of|and|the|in)$/i;
  // Describing words, not a field: alone they match unrelated posts ("مهنية" -> training programmes).
  const QUALIFIERS = /^(مهنية|مهني|تجاري|تجارية|ميداني|ميدانية|إداري|اداري|إدارية|ادارية|فنية|عليا|معتمد|معتمدة|professional|commercial|field)$/i;
  function coreWords(titles) {
    const words = [];
    for (const t of titles) {
      for (const w of String(t).split(/[\s/،,()-]+/)) {
        const clean = w.trim();
        if (clean.length >= 3 && !ROLE_WORDS.test(clean) && !QUALIFIERS.test(clean) && !/^و[ء-ي]/.test(clean)) words.push(clean);
      }
    }
    return words;
  }
  function searchTerms(sp) {
    const isArabic = (s) => /[؀-ۿ]/.test(s);
    const uniq = (list) => [...new Set(list.map((s) => String(s || '').trim()).filter(Boolean))];
    const en = uniq([...(sp.targetTitlesEn || []), ...(sp.keywords || []).filter((k) => !isArabic(k))]);
    const ar = uniq([...(sp.targetTitlesAr || []), ...(sp.keywords || []).filter(isArabic)]);
    return {
      ...sp,
      targetTitlesEn: uniq([...en, ...coreWords(sp.targetTitlesEn || [])]),
      targetTitlesAr: uniq([...ar, ...coreWords(sp.targetTitlesAr || [])]),
    };
  }

  const SITE_RUNNERS = { bayt: runBayt, jadarat: runJadarat, linkedin: runLinkedIn, sandbox: runSandbox };
  const SITE_START = { bayt: 'https://www.bayt.com/en/saudi-arabia/jobs/', jadarat: jadarat.LISTING_URL, linkedin: 'https://www.linkedin.com/jobs/' };

  // ---------- the profile tool on its own: sign in, then review the CV / professional file ----------
  async function runProfiles() {
    plan = await getRunPlan();
    const sites = plan.sites.filter((s) => !s.custom && ACCOUNT_SITES.has(s.id));
    if (!sites.length) return 'ما فيه مواقع فيها ملف مهني في خطتك (جدارات أو Bayt).';
    for (const k of Object.keys(loginCache)) delete loginCache[k];
    let reviewed = 0;
    for (const s of sites) {
      checkStop();
      if (!(await ensureLoggedIn(s.id, SITE_START[s.id]))) continue;
      try { await reviewAccount(s.id, SITE_START[s.id]); reviewed++; } catch (err) {
        if (err instanceof Stopped) throw err;
        log('error', `${SITE_NAMES[s.id]}: ${err.message}`);
      }
    }
    return reviewed ? `راجعت ملفك في ${reviewed} ${reviewed === 1 ? 'موقع' : 'مواقع'} ✓` : 'ما قدرت أراجع ولا ملف.';
  }

  // ---------- main ----------
  async function run() {
    const searchProfile = await getSearchProfile();
    if (!searchProfile) throw new Error('ارفع سيرتك من الإعدادات أولاً.');
    plan = await getRunPlan();
    isTargetTitle = makeTargetMatcher(searchProfile);
    isRelatedTitle = makeRelatedMatcher(searchProfile);
    const runnerFor = (s) => (s.custom ? (sp, quota) => runCustom(s, sp, quota) : SITE_RUNNERS[s.id]);
    const sites = plan.sites.filter((s) => s.enabled && s.quota > 0 && (s.custom ? s.searchUrl : SITE_RUNNERS[s.id]));
    for (const s of sites) if (s.custom) SITE_NAMES[s.id] = s.name;
    const target = sites.reduce((a, s) => a + s.quota, 0); // total = sum of enabled sites' counts
    if (!target) return 'ما فيه مواقع مفعّلة في خطة التشغيل.';
    if (dryNextSite) {
      // Pick up from the last test: what each site already reached counts on (fresh tries for the rest).
      // Once every site has passed, the next test starts from zero.
      const { devScores } = await chrome.storage.local.get('devScores');
      const last = new Map((devScores?.sites || []).map((x) => [x.id, x]));
      const allPassed = sites.every((x) => last.get(x.id)?.ok >= last.get(x.id)?.target);
      for (const x of sites) {
        const sc = scoreOf(x.id);
        const prev = !allPassed && last.get(x.id);
        if (prev) { sc.ok = Math.min(prev.ok || 0, sc.target); sc.kinds = { ...(prev.kinds || {}) }; }
      }
      const from = sites.find((x) => scoreOf(x.id).ok < scoreOf(x.id).target);
      if (!allPassed && last.size && from) log('step', `[DRY-RUN] أكمل من التجربة اللي قبل — أبدأ من ${scoreOf(from.id).name}`);
      showScores();
    }
    const passed = (id) => dryNextSite && scoreOf(id).ok >= scoreOf(id).target; // test page: done in an earlier test

    // 1) Sign in everywhere first, so the user does all logins at once and can then step away.
    // (Added sites: we can't tell their login state; the apply steps ask for a login if a page needs one.)
    for (const k of Object.keys(loginCache)) delete loginCache[k];
    for (const s of sites) {
      checkStop();
      if (!s.custom && s.id !== 'sandbox' && !passed(s.id)) await ensureLoggedIn(s.id, SITE_START[s.id]);
    }
    // 2) First visit to a site with a CV / professional file: OFFER the profile tool once.
    for (const s of sites) {
      checkStop();
      if (loginCache[s.id] && ACCOUNT_SITES.has(s.id) && !passed(s.id)) {
        try { await offerProfileReview(s.id, SITE_START[s.id]); } catch (err) {
          if (err instanceof Stopped) throw err;
          log('error', `${SITE_NAMES[s.id]}: ${err.message}`);
        }
      }
    }

    // 3) Search and apply, site by site, like a person: each site goes title by title (titles, then
    // keywords) and page by page until ITS count is reached, and is left only when it has nothing
    // more for this profile.
    let total = 0;
    const perSite = {};
    const terms = searchTerms(searchProfile);
    const runSite = async (id, quota, fn) => {
      // Test page: a site that passed in the last test isn't tried again — the test picks up at the one that failed.
      if (dryNextSite && scoreOf(id).ok >= scoreOf(id).target) { log('step', `[DRY-RUN] ${scoreOf(id).name}: نجح قبل (${scoreOf(id).ok} من ${scoreOf(id).target}) — أكمل من اللي بعده`); return; }
      log('step', `بدأنا ${SITE_NAMES[id]}`);
      emit({ type: 'phase', text: `${SITE_NAMES[id]}: الهدف ${quota}` });
      let done = 0;
      curSite = id;
      if (dryNextSite) showScores();
      const carried = dryNextSite ? scoreOf(id).kinds || {} : {};
      liKinds.easy = carried.easy || 0; liKinds.external = carried.external || 0;
      try {
        done = await fn(terms, quota);
      } catch (err) {
        if (err instanceof DrySiteDone) { const sc = scoreOf(id); log('step', `[DRY-RUN] ${sc.name}: ${sc.ok} من ${sc.target}${sc.ok >= sc.target ? ' — الموقع شغال' : ' — جربت كفاية'}، أنتقل للموقع اللي بعده`); return; }
        if (err instanceof Stopped) throw err;
        log('error', `${SITE_NAMES[id]}: ${err.message}`);
      }
      if (dryNextSite) { const sc = scoreOf(id); log('step', `[DRY-RUN] ${sc.name}: خلصت الوظايف المناسبة — ${sc.ok} من ${sc.target}، أنتقل للي بعده`); return; }
      if (done < quota) log('step', `${SITE_NAMES[id]}: خلصت كل المسميات والصفحات — قدّمت ${done} من ${quota}، أنتقل للي بعده`);
      perSite[id] = (perSite[id] || 0) + done;
      total += done;
    };

    for (const s of sites) {
      checkStop();
      await runSite(s.id, s.quota, runnerFor(s));
    }
    // Anything the sites couldn't fill comes from official company career sites.
    // (A test run on the simulator alone doesn't go on to real company sites.)
    if (plan.companySites !== false && total < target && sites.some((x) => x.id !== 'sandbox')) {
      // Finding company career sites needs live web search (a Claude feature); free mode skips it.
      const s = await getSettings();
      await runSite('company', target - total, runCompanies);
    }

    const parts = Object.entries(perSite).map(([id, n]) => `${SITE_NAMES[id]} ${n}`);
    return total >= target
      ? `خلّصنا ✓ — ${total} تقديم (${parts.join('، ')})`
      : `خلّصت النتائج المتاحة — ${total} من ${target} (${parts.join('، ') || 'ولا موقع'})`;
  }

  return {
    get running() { return running; },
    // mode: 'apply' (the full run) or 'profiles' (only the CV / professional-file tool).
    async start({ mode = 'apply', tabId, site, dry = false } = {}) {
      if (running) return;
      running = true;
      stopRequested = false;
      // Dev mode (the panel opened as a dev tab) never sends: a real run that stops at the send step.
      // The simulator is fake, so it's sent there to test the whole flow.
      dryRun = mode === 'site-test' || (dry && mode !== 'sandbox' && mode !== 'profiles');
      dryJobs = 0;
      dryLimit = mode === 'site-test' ? (site === 'linkedin' ? 2 * DRY_PER_SITE : TEST_JOBS) : mode === 'here' ? 1 : Infinity;
      liKinds.easy = 0; liKinds.external = 0;
      scores = {}; curSite = ''; barScores = [];
      dryNextSite = dryRun && mode === 'apply'; // the dev tab's plan run: one send step per site, then the next site
      modelCalls = 0;
      callCap = mode === 'site-test' ? CAP_SITE_TEST : dryNextSite ? CAP_PLAN_TEST : Infinity;
      chrome.storage.local.set({ runActive: Date.now() }).catch(() => {}); // the dev loop won't reload mid-run
      Object.assign(counts, { applied: 0, skipped: 0, review: 0 });
      results.length = 0;
      emit({ type: 'started', mode });
      emit({ type: 'counts', ...counts });
      if (dryRun) log('step', '[DRY-RUN] وضع التطوير: تشغيل حقيقي على المواقع، يوقف قبل زر الإرسال النهائي — ما ينرسل ولا ينحسب شي');
      let reason;
      try {
        reason = mode === 'profiles' ? await runProfiles() : mode === 'here' ? await runHere(tabId) : mode === 'sandbox' ? await runSandboxTest() : mode === 'site-test' ? await runSiteTest(site) : await run();
      } catch (err) {
        reason = err instanceof TestDone ? '' : err instanceof AccountProblem || err instanceof SpendCap ? err.message : err instanceof Stopped ? 'وقّفت التشغيل.' : `توقف بسبب خطأ: ${err.message}`;
      } finally {
        if (dryRun) reason = `[DRY-RUN] انتهت التجربة — ${dryJobs} وظيفة وصلت لزر الإرسال وما انرسل شي، ${modelCalls} طلب للنموذج${reason ? ` (${reason})` : ''}`;
        running = false;
        chrome.storage.local.remove('runActive').catch(() => {});
        emit({ type: 'finished', reason, counts: { ...counts }, results: [...results] });
      }
    },
    stop() {
      stopRequested = true;
      for (const reject of stopWaiters) reject(new Stopped());
      stopWaiters.clear();
      if (waiter) waiter('stop');
    },
    resume() { if (waiter) waiter('resume'); },
    skip() { if (waiter) waiter('skip'); },
    approveAccount(ids) { if (waiter) waiter({ approved: ids }); },
    rejectAccount() { if (waiter) waiter({ approved: [] }); },
    choose(id) { if (waiter) waiter(id); },
  };
}
