// Debug bridge: the extension sends what it does and every error to this small server on YOUR
// computer only (127.0.0.1), which appends them to debug/log.jsonl — so Claude Code (or you) can
// read what happened in a run. Nothing leaves the machine. Start: npm run debug
//
// Self-debugging loop: the extension's dev tab (Settings > افتح وضع التطوير) asks GET /state every
// couple of seconds. "build" changes whenever dist/ is rebuilt -> the extension reloads itself.
// "command" is one queued instruction (node tools/dev-cmd.mjs run-sandbox | stop | skip | resume | reload),
// handed out once. Only the simulator can be run this way — never real job sites.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const PORT = 47321;
const dir = path.resolve('debug');
const file = path.join(dir, 'log.jsonl');
const cmdFile = path.join(dir, 'command.json');
const dist = path.resolve('dist');

// Newest change time of the built scripts: a new build = a new value.
function buildId() {
  let newest = 0;
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) walk(f);
      else if (/.(js|html|css|json)$/.test(e.name)) newest = Math.max(newest, fs.statSync(f).mtimeMs);
    }
  };
  try { walk(dist); } catch { /* not built */ }
  return Math.round(newest);
}

function takeCommand() {
  try {
    const c = JSON.parse(fs.readFileSync(cmdFile, 'utf8'));
    fs.rmSync(cmdFile);
    return c;
  } catch { return null; }
}
fs.mkdirSync(dir, { recursive: true });

http.createServer((req, res) => {
  const origin = req.headers.origin || '';
  // Only the browser extension may write here.
  if (origin && !origin.startsWith('chrome-extension://')) { res.writeHead(403); return res.end(); }
  res.setHeader('access-control-allow-origin', origin || '*');
  res.setHeader('access-control-allow-headers', 'content-type');
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  if (req.method === 'GET' && req.url.startsWith('/state')) {
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ build: buildId(), command: takeCommand() }));
  }
  if (req.method === 'GET') { res.writeHead(200, { 'content-type': 'text/plain' }); return res.end('ok'); }
  if (req.method !== 'POST') { res.writeHead(405); return res.end(); }
  let body = '';
  req.on('data', (c) => { body += c; if (body.length > 2e6) req.destroy(); });
  req.on('end', () => {
    try {
      const entries = [].concat(JSON.parse(body));
      fs.appendFileSync(file, entries.map((e) => JSON.stringify({ t: new Date().toISOString(), ...e })).join('\n') + '\n');
      res.writeHead(204);
    } catch { res.writeHead(400); }
    res.end();
  });
}).listen(PORT, '127.0.0.1', () => console.log(`debug bridge on http://127.0.0.1:${PORT} -> ${file}`));
