// Restores the one model file that is too big for git (GitHub refuses files over 100 MB): the quantized MiniLM (118 MB).
// Downloads ONLY when you run it:  node tools/fetch-models.mjs
// Source and fingerprint are pinned (src/models/NOTICE.txt); a file that does not match is deleted, never used.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const REV = '2c4055b12046f11709e9df2c122e59ffbdc2f900';
const FILES = [
  { path: 'src/models/mini/onnx/model_quantized.onnx', url: `https://huggingface.co/Xenova/paraphrase-multilingual-MiniLM-L12-v2/resolve/${REV}/onnx/model_quantized.onnx`, sha256: '66fc00f5f29afcaff34092e1bdd20008ca3918265a82fb9695a551e510cc4ebc', bytes: 118308126 },
];
const root = fileURLToPath(new URL('..', import.meta.url));
const sha = (b) => createHash('sha256').update(b).digest('hex');
let bad = 0;
for (const f of FILES) {
  const out = root + f.path;
  if (existsSync(out) && sha(readFileSync(out)) === f.sha256) { console.log('ok (already here)', f.path); continue; }
  console.log(`downloading ${(f.bytes / 1e6).toFixed(0)} MB → ${f.path}`);
  const res = await fetch(f.url, { redirect: 'follow' });
  if (!res.ok) { console.error('failed:', res.status, f.url); bad++; continue; }
  const buf = Buffer.from(await res.arrayBuffer());
  if (sha(buf) !== f.sha256) { console.error('fingerprint mismatch — not saved:', f.path); bad++; continue; }
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out + '.part', buf); rmSync(out, { force: true }); renameSync(out + '.part', out);
  console.log('ok', f.path);
}
process.exitCode = bad ? 1 : 0;
