// Queue one instruction for the extension's dev tab (see tools/debug-bridge.mjs).
// Usage: node tools/dev-cmd.mjs run-sandbox | test-linkedin | test-bayt | stop | skip | resume | reload
// test-* = no-submit test on the real site: stops before any button that sends or saves.
import fs from 'node:fs';
import path from 'node:path';

const ALLOWED = ['run-sandbox', 'test-linkedin', 'test-bayt', 'stop', 'skip', 'resume', 'reload'];
const name = process.argv[2];
if (!ALLOWED.includes(name)) {
  console.error(`one of: ${ALLOWED.join(', ')}`);
  process.exit(1);
}
fs.mkdirSync('debug', { recursive: true });
fs.writeFileSync(path.join('debug', 'command.json'), JSON.stringify({ id: Date.now(), name }));
console.log(`queued: ${name}`);
