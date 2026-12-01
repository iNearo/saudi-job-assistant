// Multiply real inputs with synthetic CVs: the same job ad / application page, seen by many
// different candidates, so the model learns to judge the PERSON, not memorize one profile.
//   node augment.mjs data/training-inputs.jsonl data/profiles.jsonl data/inputs-augmented.jsonl [perInput=3]
// Output keeps every real input and adds `perInput` synthetic variants of each.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { renderView, CANDIDATE_SLOT, TASK_VIEW } from '../src/lib/candidate-views.js';

const [, , inputsPath, profilesPath, outPath, perArg] = process.argv;
if (!inputsPath || !profilesPath || !outPath) {
  console.error('usage: node augment.mjs <inputs.jsonl> <profiles.jsonl> <out.jsonl> [perInput=3]');
  process.exit(1);
}
const PER = Number(perArg || 3);
const read = (p) => readFileSync(p, 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
const inputs = read(inputsPath);
const profiles = read(profilesPath);
if (!profiles.length) { console.error('no profiles — run profiles.mjs first'); process.exit(1); }

// Deterministic choice per input, spread across the whole profile set.
const pickIndexes = (key, n) => {
  const h = createHash('sha1').update(key).digest();
  const start = h.readUInt32BE(0) % profiles.length;
  const step = 1 + (h.readUInt32BE(4) % Math.max(1, profiles.length - 1));
  return Array.from({ length: Math.min(n, profiles.length) }, (_, k) => (start + k * step) % profiles.length);
};

const out = [];
const stats = {};
for (const row of inputs) {
  // base links a real input with its synthetic variants (split.mjs keeps them on the same side).
  const base = createHash('sha1').update(`${row.task}\n${row.prompt}`).digest('hex');
  out.push({ task: row.task, system: row.system, prompt: row.prompt, schema: row.schema, source: 'real', base });
  stats[row.task] = stats[row.task] || { real: 0, synthetic: 0, noTemplate: 0 };
  stats[row.task].real++;
  const view = row.view || TASK_VIEW[row.task];
  if (!row.template || !view) { stats[row.task].noTemplate++; continue; }

  for (const idx of pickIndexes(row.prompt, PER)) {
    const { profile, searchProfile, id } = profiles[idx];
    let prompt = row.template.replace(CANDIDATE_SLOT, JSON.stringify(renderView(view, profile, searchProfile)));
    // Saved answers belonged to the real user; a synthetic candidate starts with none.
    prompt = prompt.replace(/<user_answers>[\s\S]*?<\/user_answers>/, '<user_answers>[]</user_answers>');
    out.push({ task: row.task, system: row.system, prompt, schema: row.schema, source: id, base });
    stats[row.task].synthetic++;
  }
}

writeFileSync(outPath, out.map((r) => JSON.stringify(r)).join('\n') + '\n');
console.table(stats);
console.log(`${out.length} inputs -> ${outPath}`);
