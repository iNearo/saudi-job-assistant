// Packs what the Colab notebook needs into training/colab-code.zip:
// the training scripts + the extension's pure prompt modules (so Colab builds identical prompts).
//   npm run pack:colab
import { mkdirSync, rmSync, cpSync, writeFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const stage = join(root, 'training', '.pack');
const out = join(root, 'training', 'colab-code.zip');
const SCRIPTS = ['lib.mjs', 'seeds.mjs', 'profiles.mjs', 'synth.mjs', 'teacher.mjs', 'augment.mjs', 'split.mjs', 'review.html'];
const LIB = ['profile-schema.js', 'candidate-views.js', 'prompts.js', 'prompt-builders.js', 'fit.js'];

rmSync(stage, { recursive: true, force: true });
mkdirSync(join(stage, 'training'), { recursive: true });
mkdirSync(join(stage, 'src', 'lib'), { recursive: true });
for (const f of SCRIPTS) cpSync(join(root, 'training', f), join(stage, 'training', f));
for (const f of LIB) cpSync(join(root, 'src', 'lib', f), join(stage, 'src', 'lib', f));
writeFileSync(join(stage, 'package.json'), JSON.stringify({ type: 'module', private: true }));
if (existsSync(out)) rmSync(out);
execFileSync('tar', ['-a', '-c', '-f', out, '-C', stage, 'package.json', 'training', 'src'], { stdio: 'inherit' });
rmSync(stage, { recursive: true, force: true });
console.log(`-> ${out}`);
