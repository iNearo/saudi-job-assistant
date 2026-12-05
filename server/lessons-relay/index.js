// Lessons relay: the one place the extension sends what it learned, so every user gets better.
//
//  POST /v1/lessons   {install, site, problem, fix}  -> checked again here, kept as "on trial"
//  GET  /v1/trial?site=host                         -> up to 5 trial lessons for that site
//  POST /v1/worked    {install, ids:[...]}           -> "the job got through with these lessons"
//  GET  /health
//
// A trial lesson is published to everyone (lessons/approved.json in the GitHub repo, which the extension
// pulls) once it worked for 3 different users — told apart by network address as well as install id, so
// one person can't vote three times. Nothing personal is stored: addresses are kept only as salted hashes.
//
// Env: PORT, DATA_DIR (a Railway volume), GITHUB_TOKEN (contents: write on the repo only), GITHUB_REPO
// (owner/name), GITHUB_BRANCH (default main), SALT (any random text).
import http from 'node:http';
import { createHash, randomUUID } from 'node:crypto';
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { checkLesson, lessonKey } from './lesson-check.js';

const PORT = Number(process.env.PORT || 8080);
const DATA = process.env.DATA_DIR || './data';
const FILE = `${DATA}/state.json`;
const REPO = process.env.GITHUB_REPO || 'iNearo/saudi-job-assistant';
const BRANCH = process.env.GITHUB_BRANCH || 'main';
const PATH = 'lessons/approved.json';
const NEEDED = 3; // different users it must have worked for
const SALT = process.env.SALT || 'change-me';

const hash = (s) => createHash('sha256').update(`${SALT}|${s}`).digest('hex').slice(0, 24);

// ---- state: { trial: {id: lesson}, approved: [lesson], seen: {key: id} } ----
let state = { trial: {}, approved: [], seen: {} };
try { state = { ...state, ...JSON.parse(await readFile(FILE, 'utf8')) }; } catch { /* first start */ }
let saving = Promise.resolve();
const save = () => (saving = saving.then(async () => {
  await mkdir(DATA, { recursive: true });
  await writeFile(`${FILE}.tmp`, JSON.stringify(state));
  await rename(`${FILE}.tmp`, FILE);
}).catch((e) => console.error('save', e.message)));

// ---- abuse limits: requests per address per hour; trial lessons per site ----
const hits = new Map();
const limited = (who, max = 60) => {
  const now = Date.now();
  const h = (hits.get(who) || []).filter((t) => now - t < 3600_000);
  h.push(now);
  hits.set(who, h);
  return h.length > max;
};
const TRIAL_PER_SITE = 30;

// ---- publishing to GitHub (debounced; only when something was approved) ----
let publishTimer = null;
async function publish() {
  const token = process.env.GITHUB_TOKEN;
  if (!token) return console.warn('publish skipped: no GITHUB_TOKEN');
  const api = `https://api.github.com/repos/${REPO}/contents/${PATH}`;
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'lessons-relay' };
  const cur = await fetch(`${api}?ref=${BRANCH}`, { headers });
  const sha = cur.ok ? (await cur.json()).sha : undefined;
  const body = JSON.stringify({ updated: new Date().toISOString(), lessons: state.approved }, null, 2);
  const res = await fetch(api, {
    method: 'PUT', headers,
    body: JSON.stringify({ message: `Shared lessons: ${state.approved.length} approved`, content: Buffer.from(body).toString('base64'), branch: BRANCH, ...(sha ? { sha } : {}) }),
  });
  if (!res.ok) console.error('publish failed', res.status, (await res.text()).slice(0, 200));
}
// On start: the shared file exists in the repo (the extension pulls it) — writing it once also proves the token works.
if (process.env.GITHUB_TOKEN) {
  fetch(`https://api.github.com/repos/${REPO}/contents/${PATH}?ref=${BRANCH}`, { headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, 'User-Agent': 'lessons-relay' } })
    .then((r) => (r.status === 404 ? publish().then(() => console.log('approved.json created')) : console.log('github ok', r.status)))
    .catch((e) => console.error('github check', e.message));
}
const schedulePublish = () => { clearTimeout(publishTimer); publishTimer = setTimeout(() => publish().catch((e) => console.error('publish', e.message)), 30_000); };

// ---- http ----
const send = (res, code, data) => {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' });
  res.end(JSON.stringify(data));
};
const readBody = (req) => new Promise((resolve) => {
  let b = '';
  req.on('data', (c) => { b += c; if (b.length > 8000) req.destroy(); });
  req.on('end', () => { try { resolve(JSON.parse(b || '{}')); } catch { resolve(null); } });
});
const INSTALL = /^[a-f0-9-]{16,64}$/i;

http.createServer(async (req, res) => {
  try {
    if (req.method === 'OPTIONS') return send(res, 204, {});
    const url = new URL(req.url, 'http://x');
    const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
    const who = hash(ip);
    if (url.pathname === '/health') return send(res, 200, { ok: true, trial: Object.keys(state.trial).length, approved: state.approved.length });
    if (limited(who)) return send(res, 429, { ok: false, error: 'slow down' });

    if (req.method === 'POST' && url.pathname === '/v1/lessons') {
      const b = await readBody(req);
      if (!b || !INSTALL.test(b.install || '')) return send(res, 400, { ok: false, error: 'bad request' });
      const c = checkLesson(b);
      if (!c.ok) return send(res, 422, { ok: false, error: c.why });
      const key = lessonKey(c.lesson);
      if (state.seen[key]) return send(res, 200, { ok: true, id: state.seen[key], known: true });
      if (Object.values(state.trial).filter((l) => l.site === c.lesson.site).length >= TRIAL_PER_SITE) return send(res, 200, { ok: true, full: true });
      const id = randomUUID();
      state.trial[id] = { id, ...c.lesson, from: hash(b.install), votes: [], at: new Date().toISOString() };
      state.seen[key] = id;
      save();
      return send(res, 200, { ok: true, id });
    }

    if (req.method === 'GET' && url.pathname === '/v1/trial') {
      const site = String(url.searchParams.get('site') || '').toLowerCase().replace(/^www\./, '');
      const list = Object.values(state.trial).filter((l) => l.site === site || !l.site)
        .sort((a, b) => b.votes.length - a.votes.length).slice(0, 5)
        .map(({ id, site: s, problem, fix }) => ({ id, site: s, problem, fix }));
      return send(res, 200, { ok: true, lessons: list });
    }

    if (req.method === 'POST' && url.pathname === '/v1/worked') {
      const b = await readBody(req);
      if (!b || !INSTALL.test(b.install || '') || !Array.isArray(b.ids)) return send(res, 400, { ok: false, error: 'bad request' });
      const voter = hash(b.install);
      let promoted = 0;
      for (const id of b.ids.slice(0, 10)) {
        const l = state.trial[id];
        if (!l || l.from === voter) continue; // the one who sent it can't vote for it
        if (l.votes.some((v) => v.i === voter || v.a === who)) continue; // one vote per user and per address
        l.votes.push({ i: voter, a: who });
        if (new Set(l.votes.map((v) => v.a)).size >= NEEDED) {
          state.approved.push({ site: l.site, problem: l.problem, fix: l.fix, approved: new Date().toISOString() });
          delete state.trial[id];
          promoted++;
        }
      }
      save();
      if (promoted) schedulePublish();
      return send(res, 200, { ok: true, promoted });
    }

    send(res, 404, { ok: false, error: 'not found' });
  } catch (e) {
    console.error(e);
    send(res, 500, { ok: false, error: 'server error' });
  }
}).listen(PORT, () => console.log(`lessons relay on ${PORT}`));
