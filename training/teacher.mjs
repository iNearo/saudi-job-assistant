// Teacher: an open-source model answers each input -> training examples.
// Works with any OpenAI-compatible endpoint (a host for open models, or your own vLLM server).
//
//   $env:TEACHER_BASE_URL = "https://<provider>/v1"   # or http://localhost:8000/v1 for vLLM
//   $env:TEACHER_API_KEY  = "<key>"                     # you set it; never committed
//   $env:TEACHER_MODEL    = "<open model id, e.g. a large Qwen instruct model>"
//   node teacher.mjs data/inputs-augmented.jsonl data/teacher.jsonl
//
// Use a teacher whose license allows training on its outputs (e.g. Apache-2.0 Qwen models).
// Safe to stop and re-run: finished inputs are skipped.
import { createReadStream, existsSync, appendFileSync, readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { createHash } from 'node:crypto';
import { teacherConfig, askJson, pool, SUFFIX } from './lib.mjs';

const [, , inPath, outPath] = process.argv;
if (!inPath || !outPath) { console.error('usage: node teacher.mjs <inputs.jsonl> <out.jsonl>'); process.exit(1); }
const cfg = teacherConfig();

const idOf = (r) => createHash('sha1').update(`${r.task}\n${r.prompt}`).digest('hex');
const done = new Set(existsSync(outPath)
  ? readFileSync(outPath, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l).id)
  : []);

const rows = [];
for await (const line of createInterface({ input: createReadStream(inPath, 'utf8') })) {
  if (!line.trim()) continue;
  const r = JSON.parse(line);
  r.id = idOf(r);
  if (!done.has(r.id)) rows.push(r);
}
console.log(`${rows.length} inputs to teach (${done.size} already done)`);

let ok = 0; let failed = 0;
await pool(rows, Number(process.env.TEACHER_CONCURRENCY || 4), async (r) => {
  try {
    const output = await askJson(cfg, { system: r.system, user: `${r.prompt}\n\n${SUFFIX}`, schema: r.schema });
    if (output) {
      appendFileSync(outPath, `${JSON.stringify({ id: r.id, task: r.task, system: r.system, prompt: r.prompt, schema: r.schema, output, source: r.source || 'real', base: r.base || r.id, meta: r.meta, teacher: cfg.model })}\n`);
      ok++;
    } else failed++;
  } catch (err) {
    failed++;
    console.warn(`skip ${r.task}: ${err.message}`);
  }
  if ((ok + failed) % 25 === 0) console.log(`${ok + failed}/${rows.length}  ok=${ok} failed=${failed}`);
});
console.log(`done: ok=${ok} failed=${failed} -> ${outPath}`);
