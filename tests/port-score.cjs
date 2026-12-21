// node tests/port-score.cjs [path/to/tawzeef_core.wasm]
const assert = require('node:assert/strict');
const fs = require('node:fs');
require('../src/lib/util.js');
require('../src/lib/tracks.js');
const wasm = new WebAssembly.Instance(new WebAssembly.Module(
  fs.readFileSync(process.argv[2] || require.resolve('../src/lib/tawzeef.wasm'))
)).exports;
function sync(op, args) {
  assert.equal(op, 'score');
  const bytes = Buffer.from(JSON.stringify({ v: 1, op, ...args }));
  const ptr = wasm.reserve_input(bytes.length);
  assert.ok(ptr);
  new Uint8Array(wasm.memory.buffer, ptr, bytes.length).set(bytes);
  const size = wasm.process_input();
  assert.ok(size, 'score must be registered in WASM');
  const out = JSON.parse(Buffer.from(wasm.memory.buffer, wasm.output_ptr(), size).toString());
  assert.equal(out.ok, true);
  assert.equal(out.v, 1);
  return out;
}
HA.places = { check: job => ({ ok: job.locOk, why: 'location' }) };
const tracks = HA.TRACKS.map(t => t.id);
const titles = ['Data Analyst', 'Junior Data Analyst', 'Senior Data Analyst', 'Data Analyst Intern',
  'Fresh Graduate', 'Data Manager', 'محلل بيانات', 'Accounting', 'Remote Data Analyst'];
const verdicts = new Set();
let cases = 0;
for (const title of titles) for (const locOk of [true, false, null]) {
  for (let i = 0; i < 16; i++) {
    const job = { title, locOk, description: i ? `${i} years of experience` : '', announcement: i === 4 || i === 5,
      titles: i === 5 ? ['Data Analyst'] : [] };
    const goals = { titles: i === 6 ? [] : [{ en: 'Data Analyst', ar: 'محلل بيانات' }, 'Accounting'],
      tracks: i === 0 ? [] : [tracks[i % 6], tracks[(i + 2) % 6]], titlesAll: i === 7,
      exclude: i === 8 ? ['experience'] : [], workModes: ['remote'] };
    const cv = i === 9 ? {} : { skillFor: () => ({ score: (i - 1) / 12, have: ['SQL'], miss: ['Excel'] }) };
    HA.native = null;
    const expected = HA.scoreJob(job, goals, cv);
    let result;
    HA.native = { sync(...args) { return result = sync(...args); } };
    const actual = HA.scoreJob(job, goals, cv);
    assert.ok(result, 'scoreJob must call the Rust scorer');
    for (const key of ['score', 'trackId', 'verdict', 'parts']) assert.deepEqual(result[key], expected[key]);
    assert.deepEqual(actual, expected);
    verdicts.add(actual.verdict);
    cases++;
  }
}
assert.equal(verdicts.size, 3);
console.log(`score: ${cases} WASM/JS comparisons passed`);
