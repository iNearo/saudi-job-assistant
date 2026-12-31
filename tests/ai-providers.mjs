// node tests/ai-providers.mjs: Claude / ChatGPT / Gemini only — the cheapest model per job, model fallback, cache, time budget, usage.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const src = new URL('../src/', import.meta.url);
let stored = {};
globalThis.chrome = {
  storage: { local: { get: async (k) => (typeof k === 'string' ? { [k]: stored[k] } : { ...stored }), set: async (o) => Object.assign(stored, o) } },
  runtime: { getURL: (x) => x, getManifest: () => ({ version: '0' }) },
};
for (const f of ['lib/util.js', 'lib/guard.js', 'lib/facts.js', 'lib/notify.js', 'lib/ai.js']) require(fileURLToPath(new URL(f, src)));
const HA = globalThis.HA;
HA.sleep = async () => {};
HA.log = () => {};
let n = 0;
const t = async (name, fn) => { try { await fn(); n++; } catch (e) { console.error('FAIL', name); throw e; } };
const res = (status, body) => ({ status, ok: status >= 200 && status < 300, statusText: '', json: async () => body });
const q = { system: 'Answer', user: 'ping', schema: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'] } };
const cfgOf = (p, extra = {}) => ({ ...HA.ai.DEFAULTS, enabled: true, provider: p, claudeKey: 'sk-ant-k', openaiKey: 'sk-k', geminiKey: 'g-k', ...extra });
const okBody = { claude: { content: [{ type: 'tool_use', input: { ok: true } }], usage: { input_tokens: 1000, output_tokens: 100 } },
  openai: { choices: [{ message: { content: '{"ok":true}' } }], usage: { prompt_tokens: 1000, completion_tokens: 100 } },
  gemini: { candidates: [{ content: { parts: [{ text: '{"ok":true}' }] } }], usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 100 } } };
const modelOf = (url, init) => (/generateContent/.test(url) ? decodeURIComponent(url.match(/models\/([^:]+):/)[1]) : JSON.parse(init.body).model);
const reset = () => { HA.ai.resetPause(); HA.ai.clearCache(); HA.ai._dead = new Set(); stored = {}; };

await t('only Claude, ChatGPT and Gemini; older providers fall back to the built-in engine', async () => {
  assert.deepEqual(Object.keys(HA.ai.TIERS).sort(), ['claude', 'gemini', 'openai']);
  for (const gone of ['rankFree', 'pickOllama', 'ollamaProbe', 'connectOpenRouter', 'freeModels', 'setOffline', 'connectCompanion']) assert.equal(HA.ai[gone], undefined, gone);
  for (const p of ['openrouter', 'ollama', 'companion', 'custom']) {
    stored = { settings: { ai: { provider: p, enabled: true, openrouterKey: 'k' } } };
    const c = await HA.ai.cfg();
    assert.deepEqual([c.provider, c.enabled], ['', false], p);
    assert.equal(HA.ai.mode(c).kind, 'fast');
  }
});

await t('«تلقائي»: the cheapest model for small steps, balanced for documents, strong only when stuck', () => {
  const exp = { claude: ['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5'], openai: ['gpt-6-luna', 'gpt-6.1-terra', 'gpt-6.2-sol'], gemini: ['gemini-3.1-flash-lite', 'gemini-3.8-flash', 'gemini-4-hydrogen'] };
  for (const [p, [fast, normal, hard]] of Object.entries(exp)) {
    const c = cfgOf(p);
    assert.deepEqual([HA.ai.pick(c, 'fast'), HA.ai.pick(c, 'normal'), HA.ai.pick(c, 'hard')], [fast, normal, hard], p);
    assert.equal(modelOf(...HA.ai.buildReq(c, { ...q, tier: 'fast' })), fast);
  }
  // the defaults older versions saved (and gpt-5.6, which no longer exists) mean «تلقائي»
  assert.equal(HA.ai.pick(cfgOf('openai', { openaiModel: 'gpt-5.6' }), 'fast'), 'gpt-6-luna');
  assert.equal(HA.ai.pick(cfgOf('claude', { claudeModel: 'claude-sonnet-5-5' }), 'fast'), 'claude-haiku-5-5');
  // a model the person typed himself is always used
  assert.equal(HA.ai.pick(cfgOf('gemini', { geminiModel: 'gemini-4-neon' }), 'fast'), 'gemini-4-neon');
});

await t('less hidden reasoning on cheap steps: ChatGPT effort none/low, Gemini thinking minimal/low; nothing forced when stuck', () => {
  const ob = (tier) => JSON.parse(HA.ai.buildReq(cfgOf('openai'), { ...q, tier })[1].body);
  assert.deepEqual([ob('fast').reasoning_effort, ob('normal').reasoning_effort, ob('hard').reasoning_effort], ['none', 'low', undefined]);
  const gb = (tier) => JSON.parse(HA.ai.buildReq(cfgOf('gemini'), { ...q, tier })[1].body).generationConfig.thinkingConfig;
  assert.deepEqual([gb('fast')?.thinkingLevel, gb('normal')?.thinkingLevel, gb('hard')], ['minimal', 'low', undefined]);
  assert.equal(JSON.parse(HA.ai.buildReq({ ...cfgOf('openai'), _bare: true }, { ...q, tier: 'fast' })[1].body).reasoning_effort, undefined);
  const cb = JSON.parse(HA.ai.buildReq(cfgOf('claude'), q)[1].body);
  assert.deepEqual(cb.system[0].cache_control, { type: 'ephemeral' }, 'the long instructions stay cached (~10 % price on repeats)');
});

await t('every provider: an agent step answers on its cheapest model and the use is counted', async () => {
  for (const p of ['claude', 'openai', 'gemini']) {
    reset();
    const seen = [];
    HA.ai._fetch = async (url, init) => { seen.push(modelOf(url, init)); return res(200, okBody[p]); };
    assert.deepEqual(await HA.ai.json({ ...q, cfg: cfgOf(p), fast: true }), { ok: true }, p);
    assert.equal(seen[0], HA.ai.TIERS[p].fast);
    await HA.ai._track;
    assert.equal(stored.aiUsage.calls, 1); assert.deepEqual([stored.aiUsage.in, stored.aiUsage.out], [1000, 100]);
    const [pi, po] = HA.ai.PRICE[HA.ai.TIERS[p].fast];
    assert.ok(Math.abs(stored.aiUsage.cost - (1000 * pi + 100 * po) / 1e6) < 1e-12, p + ' cost');
  }
});

await t('the same question twice: the second answer comes from memory, no second charge', async () => {
  reset();
  let calls = 0;
  HA.ai._fetch = async () => { calls++; return res(200, okBody.gemini); };
  const a = await HA.ai.json({ ...q, cfg: cfgOf('gemini'), fast: true });
  a.ok = 'changed by the caller';
  assert.deepEqual(await HA.ai.json({ ...q, cfg: cfgOf('gemini'), fast: true }), { ok: true }, 'a copy, not the caller\'s object');
  assert.equal(calls, 1);
  await HA.ai._track;
  assert.deepEqual([stored.aiUsage.calls, stored.aiUsage.cached], [1, 1]);
  await HA.ai.json({ ...q, user: 'another page', cfg: cfgOf('gemini'), fast: true });
  assert.equal(calls, 2);
  await HA.ai.json({ ...q, cfg: cfgOf('gemini'), file: { type: 'application/pdf', b64: 'QQ==' } });
  await HA.ai.json({ ...q, cfg: cfgOf('gemini'), file: { type: 'application/pdf', b64: 'QQ==' } });
  assert.equal(calls, 4, 'documents are never answered from memory');
});

await t('a model this account cannot use is skipped and remembered (no paying twice for the same 404)', async () => {
  reset();
  const seen = [];
  HA.ai._fetch = async (url, init) => { const m = modelOf(url, init); seen.push(m); return m === 'claude-haiku-5-5' ? res(404, { error: { message: 'model: claude-haiku-5-5 not found' } }) : res(200, okBody.claude); };
  assert.deepEqual(await HA.ai.json({ ...q, cfg: cfgOf('claude'), fast: true }), { ok: true });
  assert.deepEqual(seen, ['claude-haiku-5-5', 'claude-sonnet-5-5']);
  seen.length = 0;
  await HA.ai.json({ ...q, user: 'next step', cfg: cfgOf('claude'), fast: true });
  assert.deepEqual(seen, ['claude-sonnet-5-5']);
});

await t('a model that refuses the effort / thinking setting is asked again without it', async () => {
  reset();
  const bodies = [];
  HA.ai._fetch = async (url, init) => { const b = JSON.parse(init.body); bodies.push(b); return 'reasoning_effort' in b ? res(400, { error: { message: "Unsupported parameter: 'reasoning_effort'" } }) : res(200, okBody.openai); };
  assert.deepEqual(await HA.ai.json({ ...q, cfg: cfgOf('openai'), fast: true }), { ok: true });
  assert.equal(bodies.length, 2); assert.equal(bodies[1].reasoning_effort, undefined);
});

await t('time budget: busy or slow service → null inside 45 s for every provider, then a short pause', async () => {
  const realNow = Date.now;
  try {
    for (const p of ['claude', 'openai', 'gemini']) {
      reset(); let clock = realNow(); Date.now = () => clock;
      const waits = [];
      HA.ai._fetch = async (url, init, ms) => { waits.push(ms); clock += ms; const e = new Error('The operation was aborted'); e.name = 'AbortError'; throw e; };
      assert.equal(await HA.ai.json({ ...q, cfg: cfgOf(p), fast: true, budget: 45000 }), null, p);
      assert.ok(waits.reduce((a, b) => a + b, 0) <= 45000, `${p} waited ${waits.join('+')}`);
      HA.ai._fetch = async () => res(429, {}); clock = realNow();
      HA.ai.resetPause();
      assert.equal(await HA.ai.json({ ...q, user: 'x', cfg: cfgOf(p), fast: true, budget: 45000 }), null);
    }
  } finally { Date.now = realNow; reset(); }
});

await t('a rejected key or no balance stops at once and pauses 10 min', async () => {
  reset();
  let calls = 0;
  HA.ai._fetch = async () => { calls++; return res(401, { error: { message: 'invalid x-api-key' } }); };
  assert.equal(await HA.ai.json({ ...q, cfg: cfgOf('claude'), fast: true }), null);
  assert.equal(calls, 1);
  assert.equal(HA.ai.usable(cfgOf('claude')), false);
  assert.match(HA.ai.lastError(), /المفتاح مرفوض/);
  reset();
});

await t('status pill: ⚡ without a service, ☁️ with the service name and «تلقائي · يوفّر الرصيد»', () => {
  assert.equal(HA.ai.mode({ provider: '' }).kind, 'fast');
  for (const p of ['claude', 'openai', 'gemini']) {
    const m = HA.ai.mode(cfgOf(p));
    assert.equal(m.kind, 'cloud'); assert.match(m.label, new RegExp(HA.ai.NAMES[p])); assert.match(m.model, /يوفّر الرصيد/);
  }
  assert.equal(HA.ai.mode(cfgOf('claude', { claudeModel: 'claude-opus-5-5' })).model, 'claude-opus-5-5');
  assert.equal(HA.ai.mode({ ...cfgOf('claude'), enabled: false }).kind, 'fast');
  assert.equal(HA.ai.escalates({ provider: '' }), false);
  assert.equal(HA.ai.escalates(cfgOf('gemini')), true);
});

await t('diagnose: one call on the cheapest model, and it says which model does what', async () => {
  reset();
  const seen = [];
  HA.ai._fetch = async (url, init) => { seen.push(modelOf(url, init)); return res(200, okBody.gemini); };
  const r = await HA.ai.diagnose(cfgOf('gemini'));
  assert.equal(r.passed, true); assert.deepEqual(seen, ['gemini-3.1-flash-lite']);
  assert.match(r.why, /gemini-3\.1-flash-lite/); assert.match(r.why, /gemini-3\.8-flash/);
});

await t('«إيقاف» returns to the built-in engine and keeps the key', async () => {
  stored = { settings: { ai: { provider: 'gemini', geminiKey: 'g', enabled: true } } };
  await HA.ai.disconnect();
  assert.deepEqual([stored.settings.ai.provider, stored.settings.ai.enabled, stored.settings.ai.geminiKey], ['', false, 'g']);
});

await t('🔔 a notice is seen when its page opens; 3-day-old ones stop counting; «mark all»; badge text', async () => {
  const now = Date.now();
  stored = { notices: [{ id: 'a', t: now, target: 'apps', read: false }, { id: 'b', t: now, target: 'settings/notify', read: false }, { id: 'c', t: now - 4 * 864e5, target: 'jobs', read: false }, { id: 'd', t: now, target: 'jobs', read: false }] };
  const unread = () => stored.notices.filter((x) => !x.read).map((x) => x.id);
  await HA.notify.expire(now); assert.deepEqual(unread(), ['a', 'b', 'd']);
  await HA.notify.markTarget('settings'); assert.deepEqual(unread(), ['a', 'd']);
  await HA.notify.markTarget('apps'); assert.deepEqual(unread(), ['d']);
  await HA.notify.markRead(); assert.deepEqual(unread(), []);
  assert.deepEqual([0, 1, 99, 100, 130].map(HA.notify.badge), ['', '1', '99', '99+', '99+']);
});

await t('LinkedIn type comes from the posting page, only until each quota is full', async () => {
  const on = '<button data-tracking-control-name="public_jobs_apply-link-onsite">Apply</button>', off = '<code id="x"></code><a data-tracking-control-name="public_jobs_apply-link-offsite_contextual-sign-in-modal_join-link">Join</a>';
  assert.deepEqual([on, off, '<p>No longer accepting applications</p>', on + off, ''].map(HA.liPathOf), ['easy', 'external', null, null, null]);
  const job = (id, extra = {}) => ({ id, source: 'linkedin', easyApply: false, url: 'https://www.linkedin.com/jobs/view/' + id + '/', ...extra });
  const pages = { 10000001: on, 10000002: off, 10000003: '', 10000004: off, 10000005: on, 10000006: on };
  let asked = [];
  const read = async (id) => { asked.push(id); return pages[id]; };
  const pool = [job('10000001'), { id: 'b', source: 'bayt' }, ...['10000002', '10000003', '10000004', '10000005', '10000006'].map((x) => job(x))];
  assert.deepEqual(await HA.liResolve(pool, 1, read), { 10000001: 'easy', 10000002: 'external' });
  assert.deepEqual(asked, ['10000001', '10000002'], 'stops once both are full');
  asked = [];
  assert.deepEqual(await HA.liResolve(pool, 1, read, { external: false }), { 10000001: 'easy' });
  asked = [];
  await HA.liResolve([job('10000001', { liPath: 'easy' }), job('10000002', { liPath: 'external' }), job('10000005')], 1, read);
  assert.deepEqual(asked, [], 'known types are not asked again');
  let calls = 0;
  assert.deepEqual(await HA.liResolve(pool, 3, async () => { calls++; throw Error('429'); }), {});
  assert.equal(calls, 4, 'four failures in a row: stop asking');
  calls = 0; await HA.liResolve(Array.from({ length: 80 }, (_, i) => job(String(20000000 + i))), 3, async () => { calls++; return ''; });
  assert.equal(calls, 40, 'bounded');
});

console.log(`ai providers: ${n} passed`);
