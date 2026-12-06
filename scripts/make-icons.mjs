// Renders the extension icons from src/icons/logo.svg (16px uses the simpler logo-small.svg).
//   node scripts/make-icons.mjs [path-to-chrome]
// Mark: the panel's dark tile + a lime tick (applied) + a white spark (the AI doing the work).
// Uses the Chrome already installed on the machine (puppeteer-core downloads no browser).
import { readFileSync, existsSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const CHROME = process.argv[2] || [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  `${process.env.LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe`,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
].find((p) => p && existsSync(p));
if (!CHROME) { console.error('Chrome not found — pass its path as an argument.'); process.exit(1); }

const big = readFileSync(new URL('../src/icons/logo.svg', import.meta.url), 'utf8');
const small = readFileSync(new URL('../src/icons/logo-small.svg', import.meta.url), 'utf8');
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true });
const page = await browser.newPage();
for (const size of [16, 32, 48, 128]) {
  const svg = (size <= 16 ? small : big).replace('<svg ', `<svg width="${size}" height="${size}" `);
  await page.setViewport({ width: size, height: size, deviceScaleFactor: 1 });
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg}</body></html>`);
  const path = new URL(`../src/icons/icon${size}.png`, import.meta.url);
  await page.screenshot({ path: decodeURIComponent(path.pathname.replace(/^\/(\w:)/, '$1')), omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
}
await browser.close();
console.log('icons written to src/icons/');
