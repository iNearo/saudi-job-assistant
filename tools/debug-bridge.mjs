// Debug bridge: while this runs, every Live Debug event of the extension (src/lib/devlog.js) is appended to debug/log.jsonl,
// so Claude Code (or you) can read a run as it happens. It listens on THIS computer only (127.0.0.1) — nothing leaves the machine.
// Start before testing:  npm run debug     (stop: Ctrl+C)
//
// The extension finds it by itself (no setting, no permission): its background posts each batch of events here,
// and simply skips while the bridge is not running. Every entry is cleaned AGAIN here with the same rules as
// devlog.js — passwords, codes, ID / Iqama / passport numbers, IBANs and card numbers never reach the file.
// It answers each batch with the version in src/manifest.json: after a git pull to a newer version, the extension reloads itself.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const PORT = 47321;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, 'debug');
const file = path.join(dir, 'log.jsonl');

// the extension's own cleaner (lib/util.js + lib/devlog.js run under a stub, as in tests/run.mjs)
globalThis.chrome = { storage: { local: { get: async () => ({}), set: async () => {} } }, runtime: { getURL: (x) => x, getManifest: () => ({ version: '0' }) } };
const require = createRequire(import.meta.url);
for (const f of ['lib/util.js', 'lib/devlog.js']) require(path.join(root, 'src', f));
const { clean } = globalThis.HA.devlog;

fs.mkdirSync(dir, { recursive: true });
let n = 0;
http.createServer((req, res) => {
  const origin = req.headers.origin || '';
  // only the browser extension may write here (a web page cannot: its origin is http(s)://…)
  if (origin && !/^(chrome|moz|safari-web)-extension:\/\//.test(origin)) { res.writeHead(403); return res.end(); }
  res.setHeader('access-control-allow-origin', origin || '*');
  res.setHeader('access-control-allow-headers', 'content-type');
  res.setHeader('access-control-allow-private-network', 'true');
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  if (req.method === 'GET') { res.writeHead(200, { 'content-type': 'text/plain' }); return res.end('ok'); }
  if (req.method !== 'POST') { res.writeHead(405); return res.end(); }
  let body = '';
  req.on('data', (c) => { body += c; if (body.length > 2e6) req.destroy(); });
  req.on('end', () => {
    try {
      const entries = [].concat(JSON.parse(body)).filter((e) => e && typeof e === 'object').slice(0, 500);
      const lines = entries.map(({ t, id, ...e }) => JSON.stringify({ at: new Date(t || Date.now()).toISOString(), ...clean(e) }));      // the timestamp is not a «card number»
      if (lines.length) fs.appendFileSync(file, lines.join('\n') + '\n');
      n += lines.length;
      for (const e of entries) if (['warn', 'error', 'pause', 'heal'].includes(e.kind)) console.log(`${new Date().toTimeString().slice(0, 8)} ${e.src}/${e.kind} ${String(clean(String(e.msg || ''))).slice(0, 140)}`);
      // the version of the files on disk: when it is newer than the running one (after a git pull), the extension reloads itself (lib/devlog.js)
      let version = null;
      try { version = JSON.parse(fs.readFileSync(path.join(root, 'src', 'manifest.json'), 'utf8')).version; } catch { /* */ }
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ version }));
    } catch { res.writeHead(400); }
    res.end();
  });
}).listen(PORT, '127.0.0.1', () => console.log(`debug bridge on http://127.0.0.1:${PORT} -> ${file}\nleave this window open while you test (Ctrl+C to stop)`));
