// Queue one instruction for the extension's dev tab (see tools/debug-bridge.mjs).
// Usage: node tools/dev-cmd.mjs run-plan (no-submit test of every site in the plan) | run-sandbox | test-linkedin | test-bayt | stop | skip | resume | reload
// test-* = no-submit test on the real site: stops before any button that sends or saves.
import fs from 'node:fs';
import path from 'node:path';

// forget <site:id>: delete one wrongly recorded application (e.g. forget linkedin:4493087714).
const ALLOWED = ['run-plan', 'run-sandbox', 'test-linkedin', 'test-bayt', 'stop', 'skip', 'resume', 'reload', 'forget'];
const name = process.argv[2];
if (!ALLOWED.includes(name)) {
  console.error(`one of: ${ALLOWED.join(', ')}`);
  process.exit(1);
}
fs.mkdirSync('debug', { recursive: true });
const arg = process.argv[3] || '';
if (name === 'forget' && !/^[\w-]+:\S+$/.test(arg)) { console.error('forget needs site:id'); process.exit(1); }
// One slot: wait until the dev tab has taken the previous command, so a "stop" is never overwritten
// (a background tab may only check once a minute).
const file = path.join('debug', 'command.json');
const until = Date.now() + 120000;
while (fs.existsSync(file) && Date.now() < until) await new Promise((r) => setTimeout(r, 1000));
if (fs.existsSync(file)) { console.error(`the dev tab hasn't taken "${JSON.parse(fs.readFileSync(file, 'utf8')).name}" yet — is it open?`); process.exit(1); }
fs.writeFileSync(file, JSON.stringify({ id: Date.now(), name, arg }));
console.log(`queued: ${name}`);
