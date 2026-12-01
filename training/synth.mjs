// Fully synthetic training material, built with the extension's OWN prompt builders.
//
//   node synth.mjs jobs   data/jobs.jsonl 600            # teacher writes job ads
//   node synth.mjs forms  data/forms.jsonl 200           # teacher writes application forms
//   node synth.mjs inputs data/profiles.jsonl data/jobs.jsonl data/forms.jsonl data/inputs-1.jsonl
//   (teacher.mjs data/inputs-1.jsonl data/teacher-1.jsonl)
//   node synth.mjs tailor data/teacher-1.jsonl data/profiles.jsonl data/jobs.jsonl data/inputs-2.jsonl
//   (teacher.mjs data/inputs-2.jsonl data/teacher-2.jsonl)
//
// jobs/forms need the teacher (TEACHER_* env); inputs/tailor are offline.
import { existsSync, readFileSync, appendFileSync, writeFileSync } from 'node:fs';
import { SENIORITY_LEVELS } from '../src/lib/profile-schema.js';
import {
  analyzeRequest, screenRequest, searchProfileRequest, fillRequest, tailorRequest, flattenText,
} from '../src/lib/prompt-builders.js';
import { teacherConfig, askJson, pool, rng } from './lib.mjs';
import { MIN_APPLY_SCORE } from '../src/lib/fit.js';
import { FIELDS, CITIES, EMPLOYER_TYPES, AD_LANG, AD_KIND } from './seeds.mjs';

const [, , cmd, ...args] = process.argv;
const read = (p) => readFileSync(p, 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
const countLines = (p) => (existsSync(p) ? readFileSync(p, 'utf8').split('\n').filter(Boolean).length : 0);

// ---------- teacher-written material ----------

const JOB_SCHEMA = {
  type: 'object',
  properties: { title: { type: 'string' }, company: { type: 'string' }, city: { type: 'string' }, text: { type: 'string' } },
  required: ['title', 'company', 'city', 'text'],
  additionalProperties: false,
};
const JOB_SYSTEM = `You write realistic but FICTIONAL job postings as they appear on Saudi job sites (Jadarat, Bayt, LinkedIn, company career pages).
- Company names: plausible Saudi/regional employers; job details invented.
- text: the full posting as plain text (600-2500 characters): short company intro, responsibilities, requirements, and where natural: years of experience, degree, "preferred" vs required items, nationality/gender conditions, salary/benefits, how to apply. Mix in the noise real pages have (a line like "Similar jobs" or a footer) about 1 time in 4.
- Write in the requested language. Return JSON only.`;

const FORM_FIELD = {
  type: 'object',
  properties: {
    id: { type: 'string' }, kind: { type: 'string', enum: ['text', 'email', 'tel', 'number', 'date', 'url', 'textarea', 'select', 'combobox', 'checkbox', 'radio'] },
    label: { type: 'string' }, value: { type: 'string' }, required: { type: 'boolean' },
    options: { type: 'array', items: { type: 'string' } }, group: { type: 'string' },
  },
  required: ['id', 'kind', 'label', 'value', 'required', 'options', 'group'],
  additionalProperties: false,
};
const FORM_SCHEMA = {
  type: 'object',
  properties: { url: { type: 'string' }, title: { type: 'string' }, fields: { type: 'array', items: FORM_FIELD } },
  required: ['url', 'title', 'fields'],
  additionalProperties: false,
};
const FORM_SYSTEM = `You write realistic job-application / account-profile web forms as a browser extension reads them on Saudi job sites and company career portals.
- 6-25 fields with ids "f1", "f2", ... in page order. kinds: text, email, tel, number, date, url, textarea, select (with options), combobox, checkbox/radio (with group = the question, label = the option).
- Typical fields: names (Arabic/English), email, mobile, nationality, city, national address, degree, major, university, graduation year, GPA, years of experience, current/expected salary, notice period, LinkedIn, cover letter, work type, screening questions (yes/no), and sometimes national ID/Iqama, password-like or consent/terms checkboxes.
- value: mostly empty; sometimes pre-filled (correct or WRONG/outdated) as on a returning user's profile page.
- url: a plausible https URL of the site; title: the page title. Arabic or English as requested. Return JSON only.`;

async function genJobs(outPath, count = 600, seed = 11) {
  const cfg = teacherConfig();
  const r = rng(seed);
  const have = countLines(outPath);
  const seeds = Array.from({ length: count }, (_, i) => ({
    id: `job-${i + 1}`, field: r.pick(FIELDS), level: r.pick(SENIORITY_LEVELS), city: r.pick(CITIES),
    employer: r.weighted(EMPLOYER_TYPES), lang: r.weighted(AD_LANG), kind: r.weighted(AD_KIND), remote: r.next() < 0.1,
  })).slice(have);
  console.log(`${have} jobs exist, generating ${seeds.length}`);
  let ok = 0;
  await pool(seeds, Number(process.env.TEACHER_CONCURRENCY || 8), async (s) => {
    const user = `Write one posting:\n- Seed field: ${s.field[0]} (${s.field[1]})\n- Kind: ${s.kind}\n- Level: ${s.level}\n- City: ${s.city}${s.remote ? ' (remote possible)' : ''}\n- Employer type: ${s.employer}\n- Language: ${s.lang}`;
    const out = await askJson(cfg, { system: JOB_SYSTEM, user, schema: JOB_SCHEMA, temperature: 0.9 }).catch((e) => { console.warn(e.message); return null; });
    if (out) { appendFileSync(outPath, `${JSON.stringify({ id: s.id, seed: s, ...out })}\n`); ok++; }
  });
  console.log(`jobs: +${ok} -> ${outPath}`);
}

async function genForms(outPath, count = 200, seed = 13) {
  const cfg = teacherConfig();
  const r = rng(seed);
  const have = countLines(outPath);
  const SITES = ['Jadarat profile page', 'Bayt application form', 'Bayt CV/profile page', 'LinkedIn Easy Apply step', 'Workday career site', 'SuccessFactors career site', 'Taleo career site', 'a company career page (custom)', 'a government entity career portal'];
  const seeds = Array.from({ length: count }, (_, i) => ({
    id: `form-${i + 1}`, site: r.pick(SITES), lang: r.weighted([['English', 55], ['Arabic', 45]]), prefilled: r.next() < 0.35,
  })).slice(have);
  console.log(`${have} forms exist, generating ${seeds.length}`);
  let ok = 0;
  await pool(seeds, Number(process.env.TEACHER_CONCURRENCY || 8), async (s) => {
    const user = `Write one form:\n- Site: ${s.site}\n- Language: ${s.lang}\n- Pre-filled values: ${s.prefilled ? 'yes, some of them outdated or wrong' : 'mostly empty'}`;
    const out = await askJson(cfg, { system: FORM_SYSTEM, user, schema: FORM_SCHEMA, temperature: 0.9 }).catch((e) => { console.warn(e.message); return null; });
    if (out) { appendFileSync(outPath, `${JSON.stringify({ id: s.id, seed: s, ...out })}\n`); ok++; }
  });
  console.log(`forms: +${ok} -> ${outPath}`);
}

// Fields in the shape the extension's form reader produces (no empty extras).
function readerField(f) {
  if (f.kind === 'checkbox' || f.kind === 'radio') return { id: f.id, kind: f.kind, group: f.group, label: f.label, checked: /^(true|yes|on|1)$/i.test(f.value) };
  if (f.kind === 'select') return { id: f.id, kind: 'select', label: f.label, value: f.value, options: f.options };
  if (f.kind === 'combobox') return { id: f.id, kind: 'combobox', label: f.label, value: f.value };
  return { id: f.id, kind: f.kind, label: f.label, value: f.value, required: f.required };
}

// ---------- offline: build task inputs with the extension's builders ----------

const row = (task, req, meta) => ({
  task, system: req.system, prompt: flattenText(req.content), schema: req.schema, source: 'synthetic',
  base: meta.base, meta,
});

function buildInputs(profilesPath, jobsPath, formsPath, outPath, seed = 17) {
  const r = rng(seed);
  const profiles = read(profilesPath);
  const jobs = read(jobsPath);
  const forms = existsSync(formsPath) ? read(formsPath) : [];
  const fieldOf = (x) => x.seed?.field?.[0];
  const out = [];

  for (const job of jobs) {
    // 2 candidates from the same field + 1 from anywhere: fits, near-misses and clear skips.
    const same = profiles.filter((p) => fieldOf(p) === fieldOf(job));
    const picks = [r.pick(same.length ? same : profiles), r.pick(same.length ? same : profiles), r.pick(profiles)];
    for (const p of new Set(picks)) {
      const jobPage = { url: `https://jobs.example.sa/${job.id}`, title: job.title, text: `${job.title}\n${job.company} — ${job.city}\n\n${job.text}` };
      out.push(row('analyzeJob', analyzeRequest({ profile: p.profile, searchProfile: p.searchProfile, job: jobPage }), { base: job.id, profileId: p.id, jobId: job.id }));
    }
  }
  for (const p of profiles) {
    out.push(row('generateSearchProfile', searchProfileRequest({ profile: p.profile }), { base: p.id, profileId: p.id }));
    // A results page: ~15 titles, about a third from the candidate's field.
    const same = jobs.filter((j) => fieldOf(j) === fieldOf(p));
    const list = Array.from({ length: 15 }, (_, k) => (k % 3 === 0 && same.length ? r.pick(same) : r.pick(jobs)));
    const results = [...new Map(list.map((j) => [j.id, j])).values()].map((j, k) => ({ id: String(1000 + k), title: j.title, company: j.company }));
    out.push(row('screenTitles', screenRequest({ profile: p.profile, searchProfile: p.searchProfile, jobs: results }), { base: p.id, profileId: p.id }));
  }
  for (const f of forms) {
    const p = r.pick(profiles);
    const form = { url: f.url, title: f.title, fields: f.fields.map(readerField) };
    out.push(row('planFormFill', fillRequest({ profile: p.profile, searchProfile: p.searchProfile, form }), { base: f.id, profileId: p.id, formId: f.id }));
  }
  writeFileSync(outPath, out.map((x) => JSON.stringify(x)).join('\n') + '\n');
  const by = out.reduce((m, x) => ({ ...m, [x.task]: (m[x.task] || 0) + 1 }), {});
  console.table(by);
  console.log(`${out.length} inputs -> ${outPath}`);
}

// Tailored resumes only for pairs the teacher judged worth applying to (like the extension).
function buildTailor(teacherPath, profilesPath, jobsPath, outPath) {
  const profiles = new Map(read(profilesPath).map((p) => [p.id, p]));
  const jobs = new Map(read(jobsPath).map((j) => [j.id, j]));
  const out = [];
  for (const t of read(teacherPath)) {
    if (t.task !== 'analyzeJob' || !t.meta || (t.output?.score ?? 0) < MIN_APPLY_SCORE) continue;
    const p = profiles.get(t.meta.profileId); const j = jobs.get(t.meta.jobId);
    if (!p || !j) continue;
    out.push(row('tailorResume', tailorRequest({ profile: p.profile, analysis: t.output, jobText: `${j.title}\n${j.company} — ${j.city}\n\n${j.text}` }), { base: j.id, profileId: p.id, jobId: j.id }));
  }
  writeFileSync(outPath, out.map((x) => JSON.stringify(x)).join('\n') + '\n');
  console.log(`${out.length} tailor inputs -> ${outPath}`);
}

if (cmd === 'jobs') await genJobs(args[0], Number(args[1] || 600));
else if (cmd === 'forms') await genForms(args[0], Number(args[1] || 200));
else if (cmd === 'inputs') buildInputs(args[0], args[1], args[2], args[3]);
else if (cmd === 'tailor') buildTailor(args[0], args[1], args[2], args[3]);
else { console.error('usage: node synth.mjs jobs|forms|inputs|tailor ...'); process.exit(1); }
