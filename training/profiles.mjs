// Generate diverse, fictional CVs for the Saudi job market (the teacher writes the details,
// this script picks the mix so the set covers many fields, levels, cities and backgrounds).
//   node profiles.mjs data/profiles.jsonl 300 [seed=7]
// Safe to re-run: keeps existing profiles and adds until the count is reached.
import { existsSync, readFileSync, appendFileSync } from 'node:fs';
import { PROFILE_SCHEMA, SEARCH_PROFILE_SCHEMA, SENIORITY_LEVELS } from '../src/lib/profile-schema.js';
import { teacherConfig, askJson, pool, rng } from './lib.mjs';
import { FIELDS, CITIES, NATIONALITY, EDUCATION, CV_LANG, QUIRKS } from './seeds.mjs';

const [, , outPath, countArg, seedArg] = process.argv;
if (!outPath) { console.error('usage: node profiles.mjs <out.jsonl> [count=300] [seed=7]'); process.exit(1); }
const COUNT = Number(countArg || 300);
const r = rng(Number(seedArg || 7));
const cfg = teacherConfig();

const SENIORITY = SENIORITY_LEVELS.map((s) => [s, s === 'fresh_graduate' ? 22 : s === '10+' ? 12 : 22]);

const SCHEMA = { type: 'object', properties: { profile: PROFILE_SCHEMA, searchProfile: SEARCH_PROFILE_SCHEMA }, required: ['profile', 'searchProfile'], additionalProperties: false };

const SYSTEM = `You write realistic but completely FICTIONAL job-seeker profiles for the Saudi Arabia job market, used to train an assistant.
Rules:
- Invent everything. Never use a real person. Names must be plausible for the nationality but fictional.
- Email: firstname.lastname<number>@example.com. Phone: Saudi mobile 05XXXXXXXX with random digits. LinkedIn: https://www.linkedin.com/in/<fictional-handle>.
- National address fields: plausible for the city, fictional numbers (buildingNo 4 digits, postalCode 5 digits, additionalNo 4 digits).
- Employers: plausible Saudi or regional companies; may include well-known large employers, but job details are invented.
- Dates as "MMM YYYY" or "Present". Experience must match the seniority. Bullets: concrete, with numbers where natural.
- Skills only those supported by the experience and education. Salaries in SAR, realistic for the level; noticePeriodDays 0, 30, 60 or 90.
- searchProfile: target titles in Arabic and English that fit THIS person, keywords from their field, cities (home city first), and excludeTerms = titles that look similar by name but are a different job.
- Return JSON only.`;

const have = existsSync(outPath) ? readFileSync(outPath, 'utf8').split('\n').filter(Boolean).length : 0;
const todo = Math.max(0, COUNT - have);
console.log(`${have} profiles exist, generating ${todo}`);
// Advance the RNG past existing ones so re-runs continue the same sequence.
const seeds = Array.from({ length: have + todo }, () => ({
  field: r.pick(FIELDS), seniority: r.weighted(SENIORITY), city: r.pick(CITIES), nationality: r.weighted(NATIONALITY),
  education: r.weighted(EDUCATION), cvLang: r.weighted(CV_LANG), quirk: r.weighted(QUIRKS), gender: r.next() < 0.5 ? 'female' : 'male',
})).slice(have);

let ok = 0; let failed = 0;
await pool(seeds, Number(process.env.TEACHER_CONCURRENCY || 4), async (s, i) => {
  const user = `Create one profile:
- Field: ${s.field[0]} (${s.field[1]})
- Seniority: ${s.seniority}
- Lives in: ${s.city}
- Nationality: ${s.nationality}
- Highest education: ${s.education}
- Gender: ${s.gender}
- CV style: ${s.cvLang}
- Particularity: ${s.quirk}`;
  try {
    const out = await askJson(cfg, { system: SYSTEM, user, schema: SCHEMA, temperature: 0.9 });
    if (!out) { failed++; return; }
    appendFileSync(outPath, `${JSON.stringify({ id: `syn-${have + i + 1}`, seed: s, ...out })}\n`);
    ok++;
  } catch (err) {
    failed++;
    console.warn(`skip: ${err.message}`);
  }
  if ((ok + failed) % 20 === 0) console.log(`${ok + failed}/${seeds.length} ok=${ok} failed=${failed}`);
});
console.log(`done: ok=${ok} failed=${failed} -> ${outPath}`);
