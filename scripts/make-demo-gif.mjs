// Renders docs/demo.svg (CSS-animated) into docs/demo.gif, which plays everywhere — the GitHub
// mobile app and some browsers show animated SVGs as a still image.
//   node scripts/make-demo-gif.mjs [path-to-chrome]
// Uses the Chrome already installed on the machine (puppeteer-core downloads no browser).
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import puppeteer from 'puppeteer-core';
import { PNG } from 'pngjs';
import gifenc from 'gifenc';

const { GIFEncoder, quantize, applyPalette } = gifenc;
const CHROME = process.argv[2] || [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  `${process.env.LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe`,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
].find((p) => p && existsSync(p));
if (!CHROME) { console.error('Chrome not found — pass its path as an argument.'); process.exit(1); }

const WIDTH = 800;
const HEIGHT = 450;
const LOOP_MS = 20000; // one full cycle of the SVG animation
const FPS = 12;

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--force-prefers-reduced-motion=false'] });
const page = await browser.newPage();
await page.setViewport({ width: WIDTH, height: HEIGHT, deviceScaleFactor: 1 });
await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]);
const svg = readFileSync(new URL('../docs/demo.svg', import.meta.url), 'utf8');
await page.setContent(`<!doctype html><html><body style="margin:0;background:#f9f6f2">${svg}</body></html>`, { waitUntil: 'load' });
await page.evaluate(() => document.fonts.ready);

const gif = GIFEncoder();
let last = null;
let pending = 0; // ms the previous frame should stay on screen
let frames = 0;

const flush = () => {
  if (!last) return;
  gif.writeFrame(last.index, WIDTH, HEIGHT, { palette: last.palette, delay: pending });
  frames++;
};

// Freeze every CSS animation at time ms (delays included) and wait until that state is painted
// (two animation frames), so a capture never shows the previous state.
const seek = (ms) => page.evaluate((t) => new Promise((done) => {
  for (const a of document.getAnimations()) { a.pause(); a.currentTime = t; }
  requestAnimationFrame(() => requestAnimationFrame(done));
}), ms);

// Optional: save one still frame to check it, e.g. PREVIEW_MS=14000 PREVIEW_OUT=frame.png
if (process.env.PREVIEW_MS) {
  await seek(Number(process.env.PREVIEW_MS));
  writeFileSync(process.env.PREVIEW_OUT || 'frame.png', await page.screenshot({ type: 'png' }));
}

// Start 1s in, so the first frame (the thumbnail apps show) already has step 1 on screen.
const START = 1000;
const step = 1000 / FPS;
for (let t = START; t < START + LOOP_MS; t += step) {
  await seek(t);
  const png = PNG.sync.read(await page.screenshot({ type: 'png', clip: { x: 0, y: 0, width: WIDTH, height: HEIGHT } }));
  const rgba = new Uint8Array(png.data.buffer, png.data.byteOffset, png.data.length);
  // Identical to the previous frame (a "hold"): just keep the previous one on screen longer.
  if (last && Buffer.compare(Buffer.from(rgba), last.raw) === 0) { pending += step; continue; }
  flush();
  const palette = quantize(rgba, 256);
  last = { raw: Buffer.from(rgba), palette, index: applyPalette(rgba, palette) };
  pending = step;
}
flush();
gif.finish();
await browser.close();

const out = new URL('../docs/demo.gif', import.meta.url);
writeFileSync(out, gif.bytes());
console.log(`docs/demo.gif — ${frames} frames, ${(gif.bytes().length / 1024 / 1024).toFixed(2)} MB (${pathToFileURL(out.pathname).href ? 'ok' : ''})`);
