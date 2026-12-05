// Queue one instruction for the extension's dev tab (see tools/debug-bridge.mjs).
// Usage: node tools/dev-cmd.mjs run-sandbox | test-linkedin | test-bayt | stop | skip | resume | reload
// test-* = no-submit test on the real site: stops before any button that sends or saves.
import fs from 'node:fs';
import path from 'node:path';

// forget <site:id>: delete one wrongly recorded application (e.g. forget linkedin:4493087714).
const ALLOWED = ['run-sandbox', 'test-linkedin', 'test-bayt', 'stop', 'skip', 'resume', 'reload', 'forget'];
const name = process.argv[2];
if (!ALLOWED.includes(name)) {
  console.error(`one of: ${ALLOWED.join(', ')}`);
  process.exit(1);
}
fs.mkdirSync('debug', { recursive: true });
const arg = process.argv[3] || '';
if (name === 'forget' && !/^[\w-]+:\S+$/.test(arg)) { console.error('forget needs site:id'); process.exit(1); }
fs.writeFileSync(path.join('debug', 'command.json'), JSON.stringify({ id: Date.now(), name, arg }));
console.log(`queued: ${name}`);
