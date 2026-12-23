// Debug bridge: while this runs, every Live Debug event of the extension (src/lib/devlog.js) is appended to debug/log.jsonl,
// so Claude Code (or you) can read a run as it happens. It listens on THIS computer only (127.0.0.1) — nothing leaves the machine.
// Start before testing:  npm run debug     (stop: Ctrl+C)
//
// The extension finds it by itself (no setting, no permission): its background posts each batch of events here,
// and simply skips while the bridge is not running. Every entry is cleaned AGAIN here with the same rules as
// devlog.js — passwords, codes, ID / Iqama / passport numbers, IBANs and card numbers never reach the file.
// It answers each batch with the version in src/manifest.json: after a git pull to a newer version, the extension reloads itself.
// POST /ai: the agent «Claude Code على جهازي» (settings ← الذكاء الاصطناعي). The extension's AI questions are answered by Claude Code on
// THIS computer (`claude -p`), on the person's own Claude subscription instead of a paid API key (ANTHROPIC_API_KEY is removed for it).
// For your own testing only: it works only while this bridge runs. No tools, no project files: the model only answers in JSON.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import os from 'node:os';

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

/* ---- POST /ai → claude -p ---- */
const WIN = process.platform === 'win32', CLAUDE = process.env.CLAUDE_BIN || 'claude';
const AI_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tawzeef-ai-'));      // an empty folder: nothing of the project for the model to read
let aiRunning = 0; const aiWait = [], AI_MAX = 2;
const slot = () => (aiRunning < AI_MAX ? (aiRunning++, Promise.resolve()) : new Promise((r) => aiWait.push(r)));
const free = () => { const nx = aiWait.shift(); if (nx) nx(); else aiRunning--; };
/* the first complete JSON object among other words / tags (the same as lib/ai.js) */
const firstJson = (s) => { for (let i = s.indexOf("{"); i >= 0; i = s.indexOf("{", i + 1)) { let d = 0, q = false; for (let k = i; k < s.length; k++) { const c = s[k]; if (q) { if (c === "\\") k++; else if (c === '"') q = false; continue; } if (c === '"') q = true; else if (c === "{") d++; else if (c === "}" && !--d) { try { const o = JSON.parse(s.slice(i, k + 1)); if (o && Object.keys(o).length) return o; } catch { /* not this one */ } break; } } } return null; };
const jsonIn = (t) => { const x = String(t || '').replace(/^\s*```(?:json)?|```\s*$/g, '').trim(); try { return JSON.parse(x); } catch { const m = x.match(/\{[\s\S]*\}/); try { return m ? JSON.parse(m[0]) : null; } catch { return null; } } };
const FILE_EXT = { 'application/pdf': 'pdf', 'image/png': 'png', 'image/jpeg': 'jpg' };
function askClaude({ system, user, schema, model, file }) {
  return new Promise((resolve) => {
    const tag = `${Date.now()}-${Math.random().toString(36).slice(2)}`, sp = path.join(AI_DIR, `sys-${tag}.txt`);
    /* a document sent with the question (a scanned graduation document): saved in the empty folder, and the model may only READ files there */
    const fx = FILE_EXT[file?.type], fp = fx && file.b64 ? path.join(AI_DIR, `doc-${tag}.${fx}`) : '';
    if (fp) { fs.writeFileSync(fp, Buffer.from(String(file.b64), 'base64')); user = `The document is the file ${path.basename(fp)} in the current folder: open it with the Read tool, then answer.\n\n${user || ''}`; }
    fs.writeFileSync(sp, `${system || ''}\n\nReply with ONE JSON object only, no other text, matching this JSON Schema:\n${JSON.stringify(schema || {})}`);
    const q = (a) => (WIN ? `"${a}"` : a);
    const args = ['-p', '--output-format', 'json', '--system-prompt-file', q(sp), '--tools', fp ? 'Read' : WIN ? '""' : '', '--no-session-persistence', '--strict-mcp-config', '--disable-slash-commands'];
    if (/^[a-z0-9.-]{3,40}$/i.test(model || '')) args.push('--model', model);
    const env = { ...process.env }; delete env.ANTHROPIC_API_KEY; delete env.ANTHROPIC_AUTH_TOKEN;      // the subscription, never a paid key
    let out = '', err = '', done = false;
    const end = (r) => { if (done) return; done = true; clearTimeout(timer); fs.rm(sp, () => {}); if (fp) fs.rm(fp, () => {}); resolve(r); };
    let p; try { p = WIN ? spawn([/\s/.test(CLAUDE) ? `"${CLAUDE}"` : CLAUDE, ...args].join(" "), { cwd: AI_DIR, env, shell: true, windowsHide: true })      // claude.cmd needs a shell on Windows; every part is ours (the person's text goes in through stdin)
      : spawn(CLAUDE, args, { cwd: AI_DIR, env, windowsHide: true }); } catch (e) { return end({ status: 502, why: 'missing' }); }
    const timer = setTimeout(() => { try { p.kill(); } catch { /* */ } end({ status: 504, why: 'timeout' }); }, 150000);
    p.stdout.on('data', (c) => { out += c; }); p.stderr.on('data', (c) => { err += c; });
    p.on('error', () => end({ status: 502, why: 'missing' }));
    p.on('close', (code) => {
      const r = jsonIn(out), text = String(r?.result ?? '');
      if (/not recognized|not found|ENOENT/i.test(err) && !r) return end({ status: 502, why: 'missing' });
      if (/log ?in|logged in|\/login|authenticat/i.test(text + err) && (code || r?.is_error)) return end({ status: 401, why: 'login' });
      if (/usage limit|rate limit|limit reached|resets? (at|in)/i.test(text + err) && (code || r?.is_error)) return end({ status: 429, why: 'limit' });
      const ans = r && !r.is_error ? jsonIn(text) || firstJson(text) : null;
      end(ans ? { status: 200, out: ans } : { status: 502, why: 'bad', raw: (text || err).slice(0, 200) });
    });
    p.stdin.end(String(user || ''));
  });
}
const AI_WHY = {
  missing: 'Claude Code مو مثبّت على الجهاز: شغّل npm install -g @anthropic-ai/claude-code وبعدها claude مرة وحدة وسجّل دخولك.',
  login: 'Claude Code مو مسجّل دخول: شغّل الأمر claude وسجّل دخولك باشتراكك.',
  limit: 'وصلت حد استخدام اشتراك Claude. انتظر لين يتجدد.',
  timeout: 'Claude Code ما ردّ خلال دقيقتين ونص.',
  bad: 'Claude Code ردّ بشي غير متوقع.',
};
async function aiRoute(req, res, body) {
  let q; try { q = JSON.parse(body); } catch { res.writeHead(400); return res.end(); }
  await slot();
  const t0 = Date.now();
  let r; try { r = await askClaude(q); } finally { free(); }
  console.log(`${new Date().toTimeString().slice(0, 8)} AI ${r.status === 200 ? 'ok' : r.why} in ${Math.round((Date.now() - t0) / 1000)}s`);
  res.writeHead(r.status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(r.status === 200 ? { out: r.out } : { error: { message: AI_WHY[r.why] + (r.raw ? ' — ' + r.raw : '') } }));
}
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
  req.on('data', (c) => { body += c; if (body.length > (req.url === '/ai' ? 30e6 : 2e6)) req.destroy(); });      // /ai may carry a document (up to 8 MB → ~11 MB base64)
  req.on('end', () => {
    if (req.url === '/ai') {
      if (!/^(chrome|moz|safari-web)-extension:\/\//.test(origin)) { res.writeHead(403); return res.end(); }      // the extension only
      return aiRoute(req, res, body).catch(() => { if (!res.headersSent) res.writeHead(500); res.end(); });
    }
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
