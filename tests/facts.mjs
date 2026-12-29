// what may be said about the person, on every path. Invented people, CVs and companies only; nothing here opens a site or sends anything.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
let mem = {};
const area = { get: async (k) => (k === null ? structuredClone(mem) : typeof k === 'string' ? { [k]: structuredClone(mem[k]) } : Object.fromEntries(Object.keys(k).map((x) => [x, structuredClone(mem[x] ?? k[x])]))), set: async (o) => { Object.assign(mem, structuredClone(o)); }, remove: async (k) => { for (const x of [].concat(k)) delete mem[x]; } };
globalThis.chrome = { runtime: { id: 'x', getURL: (x) => x, getManifest: () => ({ version: '0' }), sendMessage: async () => ({}), onMessage: { addListener() {} } }, storage: { local: area, onChanged: { addListener() {} } } };
for (const f of ['util', 'guard', 'facts', 'places', 'tracks', 'autofill']) require(`../src/lib/${f}.js`);
const { HA } = globalThis, X = HA.facts;
let n = 0; const t = async (name, fn) => { try { await fn(); n++; } catch (e) { console.error('FAIL ' + name); throw e; } };

const CV = 'Sample Person\nIT Support Technician – Sample Trading Co, Jan 2022 – Present\nProjects: built a stock dashboard with Excel and Power BI\nSkills: Excel, Active Directory, Linux, Windows Server\n3 years of experience with Linux servers\nEDUCATION\nBachelor of Science in Geology, Example University';
const profile = { eduLevel: 'bachelor', eduMajor: 'Geology', curEmployer: 'Sample Trading Co' };
const ans = (o = {}) => X.confirmed({ ...o, ok: Object.fromEntries(Object.keys(o).map((k) => [k, true])) });
const fill = (q, o = {}, el = { type: 'text', placeholder: '', getAttribute: () => null }) => HA.autofill.moreFacts(HA.norm(q), el, { ...ans(o), cvText: CV.toLowerCase() }, profile);
const ck = (q, v, o = {}, more = {}) => X.check(q, v, { answers: ans(o), profile, cvText: CV, ...more }).ok;

/* 1) pay */
await t('the expected salary never answers a question about the current one', () => {
  for (const q of ['Current salary', 'What is your current monthly salary?', 'الراتب الحالي', 'Last drawn salary']) { assert.equal(fill(q, { salary: '9000' }), null, q); assert.equal(ck(q, '9000', { salary: '9000' }), false, q); }
});
await t('no salary is guessed: not from the ad, not from the market', () => {
  assert.equal(ck('Expected salary', '8000'), false); assert.equal(ck('Expected salary', '9000', { salary: '9000' }), true); assert.equal(ck('Expected salary', '12000', { salary: '9000' }), false);
});
await t('no offer is accepted for the person', () => { for (const q of ['Salary is 4000 SAR, are you comfortable with this?', 'هل الراتب 4000 مناسب لك؟']) { assert.equal(ck(q, 'Yes', { salary: '9000' }), false, q); assert.equal(fill(q, { salary: '3000' }), null, q); } });
/* 2) silence is UNKNOWN; a company's question stays with that company */
await t('not in the CV is unknown, never «No»', () => {
  for (const q of ['Do you have experience with Kubernetes?', 'هل لديك خبرة في SAP؟', 'Have you ever worked for Acme Holding?', 'Do any of your relatives work at Acme Holding?']) assert.equal(ck(q, 'No', {}, { company: 'Acme Holding' }), false, q);
  assert.equal(ck('Do you have experience with Excel?', 'Yes'), true); assert.equal(ck('Do you have experience with Kubernetes?', 'Yes'), false);
});
await t('an answer about one company is not used for another', () => {
  const list = [X.entry('Have you previously worked for this company?', 'No', { company: 'Acme Holding' })], q = 'Have you previously worked for this company?';
  assert.equal(HA.matchAnswer(q, list, q, 'Acme Holding')?.a, 'No'); assert.equal(HA.matchAnswer(q, list, q, 'Beta Foods'), null); assert.equal(HA.matchAnswer(q, list, q), null);
});
/* 3) years */
await t('total years are not years of one tool or field', () => {
  assert.equal(X.years('How many years of experience do you have?', { yearsExp: '5' }, CV), '5');
  assert.equal(X.years('How many years of experience do you have with Python?', { yearsExp: '5' }, CV), null);
  assert.equal(X.years('How many years of experience do you have with Linux?', { yearsExp: '5' }, CV), '3');
  assert.equal(ck('How many years of experience do you have with Python?', '5', { yearsExp: '5' }), false);
  assert.equal(ck('Years of experience in cybersecurity', '0', { yearsExp: '5' }), false);
  assert.equal(X.years('Do you have 8 years of experience with Python?', { yearsExp: '5' }, CV), 'No|لا', 'less in total than what is asked');
  assert.equal(X.years('Do you have 2 years of experience with Python?', { yearsExp: '5' }, CV), null);
});
await t('a saved answer is not moved to another tool or number', () => {
  const L = [{ k: 'How many years of experience do you have with Excel?', a: '4' }, { k: 'Do you have 2 years of experience in sales?', a: 'Yes' }], m = (q) => HA.matchAnswer(q, L, q)?.a ?? null;
  assert.equal(m('How many years of experience do you have with Excel?'), '4'); assert.equal(m('How many years of experience do you have with Python?'), null); assert.equal(m('Do you have 8 years of experience in sales?'), null);
});
/* 4) order of sources */
await t('starting values and old AI answers are not facts', () => {
  const a = X.confirmed({ ...HA.ANSWER_DEFAULTS, yearsExp: '3', autoCustom: [{ k: 'Do you know SAP?', a: 'Yes', ev: 'AI' }, { k: 'Preferred shift?', a: 'Morning', ev: 'إجابتك' }] });
  for (const k of ['yearsExp', 'relocate', 'authorized', 'sponsorship', 'nationality', 'notice']) assert.equal(a[k], '', k);
  assert.deepEqual(a.custom.map((c) => c.k), ['Preferred shift?']);
  assert.equal(X.confirmed({ relocate: 'Yes|نعم', ok: { relocate: true } }).relocate, 'Yes|نعم'); assert.equal(X.confirmed({ relocate: 'No|لا' }).relocate, 'No|لا');
});
await t('what the person confirmed beats the CV and the AI', () => { const o = { custom: [{ k: 'Do you have experience with Excel?', a: 'No' }] }, A = X.confirmed(o); assert.equal(X.check('Do you have experience with Excel?', 'Yes', { answers: A, profile, cvText: CV }).ok, false); });
await t('his wishes are his to answer', () => { assert.equal(ck('Are you willing to relocate?', 'Yes'), false); assert.equal(ck('Are you willing to relocate?', 'Yes', { relocate: 'Yes|نعم' }), true); assert.equal(ck('Are you willing to work night shifts?', 'Yes'), false); });
await t('a quoted proof must really be in the CV', () => { assert.equal(X.grounded('3 years of experience with Linux servers', CV), true); assert.equal(X.grounded('certified Kubernetes administrator', CV), false); });
/* 5) corrections */
await t('a correction is kept with its context, replaces the old one, and can be removed', async () => {
  mem = { settings: {} };
  assert.equal(await X.remember('Preferred work location?', 'Riyadh', { company: 'Acme Holding', job: 'Analyst', host: 'jobs.example.com' }), true);
  await X.remember('Preferred work location?', 'Jeddah', { company: 'Beta Foods', job: 'Clerk' });
  let c = mem.settings.answers.custom; assert.equal(c.length, 1); assert.deepEqual([c[0].a, c[0].co, c[0].job, c[0].by], ['Jeddah', 'Beta Foods', 'Clerk', 'me']);
  const q = 'Have you worked for this company before?'; await X.remember(q, 'No', { company: 'Acme Holding' }); await X.remember(q, 'Yes', { company: 'Beta Foods' });
  c = mem.settings.answers.custom; assert.equal(c.filter((x) => x.k === q).length, 2, 'one per company');
  for (const s of ['National ID number', 'Password', 'IBAN', 'Verification code']) assert.equal(await X.remember(s, '123'), false, s);
});
await t('an AI answer is never written to the saved answers', async () => { const main = await readFile(new URL('../src/background/main.js', import.meta.url), 'utf8'); assert.doesNotMatch(main, /autoCustom/); assert.equal((main.match(/HA\.facts\.check\(/g) || []).length, 2); });
/* 6) requirements */
const ad = (s) => 'We are hiring for our office in Riyadh. The role supports daily operations and works with several teams across the business every day.\n' + s;
const fit = (s, o = {}, p = profile) => X.fit(ad(s), { cvText: CV, profile: p, answers: ans(o) });
await t('preferred skills never block, must-haves do', () => {
  const a = fit('Requirements:\n- Excel is required\nPreferred:\n- SAP\n- PMP', { yearsExp: '3' }); assert.equal(a.verdict, 'ok', JSON.stringify(a)); assert.ok(a.preferred.some((x) => x.t === 'sap'));
  assert.equal(fit('Requirements:\n- PMP certificate is required', { yearsExp: '3' }).verdict, 'review', 'not in the CV: ask');
  assert.equal(X.fit(ad('Requirements:\n- PMP certificate is required'), { cvText: CV, profile, answers: X.confirmed({ custom: [{ k: 'عندك شهادة PMP؟', a: 'لا' }] }) }).verdict, 'no');
});
await t('years and degree', () => {
  assert.equal(fit('Requirements:\n- Minimum 7 years of experience', { yearsExp: '3' }).verdict, 'no'); assert.equal(fit('Requirements:\n- Minimum 2 years of experience', { yearsExp: '3' }).verdict, 'ok');
  assert.equal(fit('Requirements:\n- Minimum 2 years of experience').unknown[0].key, 'yearsExp'); assert.equal(fit("Requirements:\n- Master's degree is required", { yearsExp: '3' }).verdict, 'no');
  assert.equal(fit('Preferred:\n- 7 years of experience is a plus', { yearsExp: '3' }).verdict, 'ok');
});
await t('projects and operating experience count beside the degree', () => {
  const a = fit('Requirements:\n- Bachelor degree in Information Technology or a related field is required\n- Active Directory\n- Linux\n- Windows Server', { yearsExp: '3' }); assert.equal(a.verdict, 'ok', JSON.stringify(a)); assert.ok(a.have.some((x) => /خبرة تشغيل/.test(x)));
  assert.equal(fit('Requirements:\n- Bachelor degree in Civil Engineering is required', { yearsExp: '3' }).verdict, 'no');
});
await t('a job he does not qualify for is ranked weak', () => {
  const goals = { tracks: ['entry'], titles: [], titlesAll: true, placesAll: true }, job = { title: 'Support Engineer', location: 'Riyadh', description: ad('Requirements:\n- Minimum 9 years of experience') };
  const s = HA.scoreJob(job, goals, { text: CV, tokenSet: new Set(HA.tokens(CV)), facts: { cvText: CV, profile, answers: ans({ yearsExp: '3' }) } }); assert.ok(s.score <= 3); assert.equal(s.verdict, 'weak'); assert.match(s.why[0], /شرط إلزامي/);
});
/* 7) every path goes through it, and nothing is sent without the person */
await t('wiring: agent, engine, scripts', async () => {
  const rd = (f) => readFile(new URL('../src/' + f, import.meta.url), 'utf8'), [ag, en, ap, ai] = await Promise.all(['background/agent.js', 'background/engine.js', 'lib/apply.js', 'lib/ai.js'].map(rd));
  assert.match(ag, /if \(a && !quick\) \{ const g = await factGate\(run, snap, a\)/); assert.doesNotMatch(ag, /honest answer is "No"/); assert.doesNotMatch(ai, /treat as fresh graduate/);
  assert.match(ag, /engine\.dry \|\| !engine\.auto \? "review" : "direct"/); assert.match(en, /auto: !sim && settings\.apply\?\.autoSubmit === true/);
  assert.doesNotMatch(en.match(/const TO_AGENT = .*/)[0], /requirements|fit_unknown/, 'an unmet must-have is not handed to the agent');
  assert.match(ap, /end\(auto \? "go" : "late"\)/); assert.match(ap, /if \(FINALISH\.test\(LBL\(nxt\)\)\) \{ const stop = await gateStop/);
  assert.equal((ap.match(/await reviewGate\(/g) || []).length, 1, 'one door');
});
console.log(`facts: ${n} passed`);
