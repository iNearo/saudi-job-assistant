// Debug bridge: the extension sends what it does and every error to this small server on YOUR
// computer only (127.0.0.1), which appends them to debug/log.jsonl — so Claude Code (or you) can
// read what happened in a run. Nothing leaves the machine. Start: npm run debug
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const PORT = 47321;
const dir = path.resolve('debug');
const file = path.join(dir, 'log.jsonl');
fs.mkdirSync(dir, { recursive: true });

http.createServer((req, res) => {
  const origin = req.headers.origin || '';
  // Only the browser extension may write here.
  if (origin && !origin.startsWith('chrome-extension://')) { res.writeHead(403); return res.end(); }
  res.setHeader('access-control-allow-origin', origin || '*');
  res.setHeader('access-control-allow-headers', 'content-type');
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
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
