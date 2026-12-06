// Builds src/ into dist/: bundles JS entry points with esbuild, copies static files.
import * as esbuild from 'esbuild';
import { cp, rm, mkdir } from 'node:fs/promises';

const watch = process.argv.includes('--watch');
// --release: minified, no source maps (smaller, and the code is much harder to read).
// Note: a browser extension's code always ships to the user's machine; minifying hides it from
// casual reading, it can't make it secret.
const release = process.argv.includes('--release');
// Optional version for releases (from the git tag in CI): --version=1.2.3
const versionArg = process.argv.find((a) => a.startsWith('--version='))?.split('=')[1];

const entryPoints = {
  'background/service-worker': 'src/background/service-worker.js',
  'sidepanel/sidepanel': 'src/sidepanel/sidepanel.js',
  'options/options': 'src/options/options.js',
  'results/results': 'src/results/results.js',
  'content/content': 'src/content/content.js',
  'content/bar-boot': 'src/content/bar-boot.js',
  'offscreen/offscreen': 'src/offscreen/offscreen.js',
  'sandbox/sandbox': 'src/sandbox/sandbox.js',
};

const staticFiles = [
  'manifest.json',
  'sidepanel/sidepanel.html',
  'sidepanel/sidepanel.css',
  'options/options.html',
  'options/options.css',
  'results/results.html',
  'results/results.css',
  'offscreen/offscreen.html',
  'sandbox/sandbox.html',
  'sandbox/sandbox.css',
  'icons',
];

async function copyStatic() {
  for (const f of staticFiles) {
    await cp(`src/${f}`, `dist/${f}`, { recursive: true, force: true }).catch((e) => {
      if (e.code !== 'ENOENT') throw e;
    });
  }
  // pdf.js worker (reads PDFs in the browser for the free built-in model)
  await cp('node_modules/pdfjs-dist/build/pdf.worker.min.mjs', 'dist/pdf.worker.min.mjs', { force: true });
}

await rm('dist', { recursive: true, force: true });
await mkdir('dist', { recursive: true });
await copyStatic();

const options = {
  entryPoints,
  outdir: 'dist',
  bundle: true,
  format: 'esm',
  target: 'chrome120',
  sourcemap: !release,
  minify: release,
  legalComments: release ? 'none' : 'inline',
  drop: release ? ['debugger'] : [],
  logLevel: 'info',
};

// Stamp the release version into dist/manifest.json.
async function stampVersion() {
  if (!versionArg) return;
  const { readFile, writeFile } = await import('node:fs/promises');
  const m = JSON.parse(await readFile('dist/manifest.json', 'utf8'));
  m.version = versionArg.replace(/^v/, '');
  await writeFile('dist/manifest.json', JSON.stringify(m, null, 2));
}

if (watch) {
  const ctx = await esbuild.context({
    ...options,
    plugins: [{ name: 'copy-static', setup: (b) => b.onEnd(copyStatic) }],
  });
  await ctx.watch();
} else {
  await esbuild.build(options);
  await stampVersion();
}
