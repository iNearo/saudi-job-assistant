// Split teacher examples into train + a held-out set you review by hand (review.html).
//   node split.mjs data/teacher.jsonl [perTask=40]
// -> data/train.jsonl, data/eval_review.jsonl
// The review set uses REAL inputs only, and every synthetic variant of a held-out input is kept
// out of training too (same job ad / page), so the test measures unseen cases honestly.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { verdictFor } from '../src/lib/fit.js';

const [, , inPath, perTaskArg] = process.argv;
if (!inPath) { console.error('usage: node split.mjs <teacher.jsonl> [perTask]'); process.exit(1); }
const PER_TASK = Number(perTaskArg || 40);
const outDir = dirname(inPath.split(',')[0]);

// Accepts several teacher files: node split.mjs data/teacher-1.jsonl,data/teacher-2.jsonl
const rows = inPath.split(',').flatMap((p) => readFileSync(p, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)));
for (const r of rows) {
  r.base = r.base || r.id; r.source = r.source || 'real';
  // Same rule the extension applies after the model answers: verdict follows the score.
  if (r.task === 'analyzeJob' && r.output && typeof r.output.score === 'number') {
    const score = Math.max(0, Math.min(100, Math.round(r.output.score)));
    r.output = { ...r.output, score, verdict: verdictFor(score) };
  }
}

// Deterministic order (same split every run) so a reviewed set stays valid.
const score = (h) => parseInt(String(h).slice(0, 8), 16);

const heldBases = new Set();
const review = [];
const tasks = [...new Set(rows.map((r) => r.task))];
for (const task of tasks) {
  // Prefer real inputs for the test; with none (fully synthetic data), hold out synthetic groups.
  const realOnly = rows.filter((r) => r.task === task && r.source === 'real');
  const pool = realOnly.length ? realOnly : rows.filter((r) => r.task === task);
  const key = (r) => score(/^[0-9a-f]{8}/.test(r.base) ? r.base : r.id);
  const real = pool.sort((a, b) => key(a) - key(b));
  // One review example per distinct group (base), at most 10% of the groups: a held-out group's
  // other rows leave training too, so this keeps the loss small.
  const groups = new Set(real.map((r) => r.base));
  const n = Math.min(PER_TASK, Math.floor(groups.size * 0.1));
  const picked = new Set();
  for (const r of real) {
    if (picked.size >= n) break;
    if (picked.has(r.base) || heldBases.has(r.base)) continue;
    picked.add(r.base); review.push(r); heldBases.add(r.base);
  }
}
const train = rows.filter((r) => !heldBases.has(r.base));

for (const task of tasks) {
  const t = train.filter((r) => r.task === task);
  console.log(`${task.padEnd(22)} review=${String(review.filter((r) => r.task === task).length).padStart(3)}  train=${String(t.length).padStart(5)} (synthetic ${t.filter((r) => r.source !== 'real').length})`);
}

const line = (r) => JSON.stringify({ id: r.id, task: r.task, system: r.system, prompt: r.prompt, schema: r.schema, output: r.output });
writeFileSync(join(outDir, 'train.jsonl'), train.map(line).join('\n') + '\n');
writeFileSync(join(outDir, 'eval_review.jsonl'), review.map(line).join('\n') + '\n');
console.log(`train=${train.length} -> ${join(outDir, 'train.jsonl')}\nreview=${review.length} -> ${join(outDir, 'eval_review.jsonl')} (open review.html)`);
