// Screenshots of the real UI (the HTML and CSS in src/) with sample data, for the README.
//   npm run build && node scripts/make-screenshots.mjs [path-to-chrome]
// Writes docs/screens/*.png and docs/hero.png. No extension APIs are needed: the pages are
// filled with sample content here, so re-run it after a design change.
import { readFileSync, mkdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import puppeteer from 'puppeteer-core';

const CHROME = process.argv[2] || [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  `${process.env.LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe`,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
].find((p) => p && existsSync(p));
if (!CHROME) { console.error('Chrome not found — pass its path as an argument.'); process.exit(1); }

const root = new URL('../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');
const out = (p) => fileURLToPath(new URL(p, root));
const dataUri = (p, type) => `data:${type};base64,${readFileSync(new URL(p, root)).toString('base64')}`;
mkdirSync(out('docs/screens/'), { recursive: true });
const logo = dataUri('src/icons/logo.svg', 'image/svg+xml');

// ---------- side panel ----------
const panelCss = read('src/sidepanel/sidepanel.css');
const panelBase = read('src/sidepanel/sidepanel.html')
  .replace(/<link rel="stylesheet" href="sidepanel.css" \/>/, `<style>${panelCss}</style>`)
  .replace(/<script[^>]*><\/script>/, '')
  .replace('../icons/logo.svg', logo);

const idle = panelBase
  .replace('<p id="plan-line" class="eyebrow"></p>', '<p id="plan-line" class="eyebrow">جدارات 5 · LinkedIn 5 · Bayt 5 · + مواقع الشركات — المجموع 15</p>')
  .replace(/ disabled/g, '')
  .replace('id="today-num" class="num">0', 'id="today-num" class="num">4')
  .replace('<div id="cost-idle" class="tile cost-tile wide" hidden', '<div id="cost-idle" class="tile cost-tile wide"')
  .replace(/id="cost-today-usd" class="cost-usd">\$0<\/b><span id="cost-today-sar" class="cost-sar"><\/span>/, 'class="cost-usd">$0.42</b><span class="cost-sar">1.58 ر.س</span>')
  .replace(/id="cost-total-usd" class="cost-usd">\$0<\/b><span id="cost-total-sar" class="cost-sar"><\/span>/, 'class="cost-usd">$3.10</b><span class="cost-sar">11.63 ر.س</span>');

const row = (cls, when, what, tag) => `<li class="${cls}"><span class="when">${when}</span><span class="what">${what}</span><span class="tag">${tag}</span></li>`;
const running = panelBase
  .replace('<body>', '<body class="running">')
  .replace('id="view-idle" class="view"', 'id="view-idle" class="view" hidden')
  .replace('id="view-run" class="view" hidden', 'id="view-run" class="view"')
  .replace('<p id="phase" class="phase" role="status" aria-live="polite"></p>', '<p class="phase">جدارات: أعبّي نموذج التقديم…</p>')
  .replace('id="job" class="tile card job wide" hidden', 'id="job" class="tile card job wide"')
  .replace('<span id="job-avatar" class="avatar" aria-hidden="true"></span>', '<span class="avatar" style="--hue:95">م</span>')
  .replace('<p id="job-title" class="job-title"></p>', '<p class="job-title">مشرف سلامة وصحة مهنية</p>')
  .replace('<p id="job-company" class="job-company"></p>', '<p class="job-company">شركة المراعي · الرياض</p>')
  .replace('<li data-step="analyze"><span class="dot"></span><span class="label">تحليل الوظيفة</span><span class="note"></span>', '<li class="done"><span class="dot"></span><span class="label">تحليل الوظيفة</span><span class="note">84%</span>')
  .replace('<li data-step="tailor">', '<li class="done">')
  .replace('<li data-step="open">', '<li class="done">')
  .replace('<li data-step="fill">', '<li class="active">')
  .replace('id="c-applied" class="num">0', 'class="num">4')
  .replace('id="c-skipped" class="num">0', 'class="num">17')
  .replace('<b id="cost-run">$0.0000</b>', '<b>$0.186</b>')
  .replace('<ul id="activity" class="activity"></ul>', `<ul class="activity">${[
    row('applied', '10:42', 'Bayt: HSE Supervisor — Alturki Holding (82%)', 'قدّمت'),
    row('', '10:39', 'محاسب أول — 31% · بعيدة عن تخصصك', 'تخطيت'),
    row('applied', '10:31', 'LinkedIn: Safety Officer — Halliburton (78%)', 'قدّمت'),
    row('', '10:26', 'سكّرت نافذة الكوكيز بالخيار اللي يحفظ خصوصيتك', 'خطوة'),
  ].join('')}</ul>`);

// ---------- results page ----------
const now = Date.now(), H = 3600e3;
const apps = [
  ['linkedin', 'Safety Officer', 'Halliburton', 78, 0.6], ['bayt', 'HSE Supervisor', 'Alturki Holding', 82, 1.2],
  ['jadarat', 'مشرف سلامة', 'شركة المراعي', 84, 2], ['jadarat', 'أخصائي صحة وسلامة مهنية', 'شركة نادك', 76, 26],
  ['linkedin', 'EHS Specialist', 'Apple', 71, 29], ['bayt', 'Facilities Coordinator', 'Saudi Aramco', 74, 75],
].map(([site, title, company, score, ago]) => ({ site, title, company, score, status: 'applied', url: 'https://example.com', date: new Date(now - ago * H).toISOString() }));
const mock = `globalThis.chrome={storage:{local:{get:async()=>({applications:${JSON.stringify(apps)}})},onChanged:{addListener(){}}}};`;
const resultsJs = (await esbuild.build({ entryPoints: [out('src/results/results.js')], bundle: true, write: false, format: 'iife', banner: { js: mock } })).outputFiles[0].text;
const optionsCss = read('src/options/options.css').replace('url("../icons/logo.svg")', `url("${logo}")`);
const results = read('src/results/results.html')
  .replace(/<link rel="stylesheet"[^>]*>\s*<link rel="stylesheet"[^>]*>/, `<style>${optionsCss}${read('src/results/results.css')}</style>`)
  .replace(/<script[^>]*><\/script>/, `<script>${resultsJs.replace(/<\/script/g, '<\\/script')}</script>`);

// ---------- first-run setup (step 1) ----------
const setup = read('src/options/options.html')
  .replace('<link rel="stylesheet" href="options.css" />', `<style>${optionsCss}</style>`)
  .replace(/<script[^>]*><\/script>/g, '')
  .replace('</body>', `<script>
    const $ = (i) => document.getElementById(i);
    $('wizard').hidden = false; $('wizard-nav').hidden = false; $('tabs').hidden = true; $('restart-setup').hidden = true;
    $('page-title').textContent = 'أهلاً! خلنا نجهّز الإضافة';
    document.querySelectorAll('#sections > section').forEach((s) => { s.hidden = Number(s.dataset.step) !== 1; });
    document.querySelectorAll('#stepper li').forEach((li) => { li.className = li.dataset.step === '1' ? 'current' : ''; });
    $('wiz-back').hidden = true;
    for (const id of ['claude-box', 'custom-box']) if ($(id)) $(id).hidden = true;
    $('local-card').classList.add('engine-off');
  </script></body>`);

// ---------- shoot ----------
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true });
const page = await browser.newPage();
await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]); // final frames, no mid-animation
async function shoot(html, file, width, height) {
  await page.setViewport({ width, height, deviceScaleFactor: 2 });
  await page.setContent(html, { waitUntil: 'load' });
  await new Promise((r) => setTimeout(r, 300));
  await page.screenshot({ path: out(file) });
}
await shoot(idle, 'docs/screens/panel-start.png', 380, 760);
await shoot(running, 'docs/screens/panel-running.png', 380, 760);
await shoot(results, 'docs/screens/results.png', 900, 760);
await shoot(setup, 'docs/screens/setup.png', 900, 760);

// Hero: the two panel screens and the results page side by side on the canvas colour.
const img = (p) => dataUri(p, 'image/png');
await shoot(`<!doctype html><html dir="rtl"><body style="margin:0;height:100vh;display:flex;align-items:center;justify-content:center;gap:28px;background:#f4f4f0;font-family:'Segoe UI',Tahoma,sans-serif">
  ${['docs/screens/panel-start.png', 'docs/screens/panel-running.png'].map((p) => `<img src="${img(p)}" style="width:300px;border-radius:22px;box-shadow:0 24px 50px -24px rgba(0,0,0,.35)">`).join('')}
  <img src="${img('docs/screens/results.png')}" style="width:520px;border-radius:22px;box-shadow:0 24px 50px -24px rgba(0,0,0,.35)">
</body></html>`, 'docs/hero.png', 1240, 700);
await browser.close();
console.log('screenshots written to docs/screens/ and docs/hero.png');
