// node tests/port-tailor.cjs [path/to/tawzeef_core.wasm]
const assert = require('node:assert/strict');
const fs = require('node:fs');
const wasm = new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync(
  process.argv[2] || require.resolve('../src/lib/tawzeef.wasm')))).exports;
let calls = 0;
function sync(op, args) {
  assert.equal(op, 'tailor');
  const bytes = Buffer.from(JSON.stringify({ v: 1, op, ...args }));
  const ptr = wasm.reserve_input(bytes.length);
  assert.ok(ptr);
  new Uint8Array(wasm.memory.buffer, ptr, bytes.length).set(bytes);
  const size = wasm.process_input();
  assert.ok(size, 'tailor operation not registered');
  const result = JSON.parse(Buffer.from(wasm.memory.buffer, wasm.output_ptr(), size).toString());
  assert.equal(result.ok, true);
  assert.equal(result.v, 1);
  calls++;
  return result;
}
const HA = globalThis.HA = { norm: s => s.toLowerCase() };
require('../src/lib/cvtailor.js');
async function main() {
  for (let n = 0; n < 160; n++) {
    const skills = ['SQL', 'C++', 'تحليل بيانات', 'sql', 'Rust', 'Rust', '🔧'].slice(0, n % 8);
    const experience = [n % 13, (n * 3) % 11].map(count => ({
      bullets: Array.from({ length: count }, (_, i) => `item ${i}`)
    }));
    const st = { skills, experience, education: [] };
    const raw = {
      headline: n % 2 ? 'SQL' : 'UnknownTool 900', summary: 'analysis',
      skills_first: n % 5 ? ['missing', ' RUST ', 'SQL', 'sql', 'تحليل  بيانات', '🔧'] : [],
      bullet_order: [
        { exp: 0, order: [3, 1, 3, 0, -1, 4.5, '2', null, true, 50] },
        { exp: '1', order: [n % 4, 2, 2, 1] }, { exp: 5, order: [0] },
        { exp: 0, order: n % 3 ? [5, 2] : [] }, { exp: 1, order: 'invalid' }
      ],
      gaps: [' ', ' gap  one ', null, 'نقص', 'a'.repeat(110), 'b', 'c', 'd', 'e'].slice(0, n % 10)
    };
    HA.ai = { json: async () => raw };
    const choose = () => HA.cvtailor.choose(st, {}, 'SQL analysis', {});
    HA.native = { sync: () => null };
    const expected = await choose();
    HA.native = { sync };
    const actual = await choose();
    assert.equal(calls, n + 1, 'choose must use native selection');
    assert.deepEqual(actual, expected, `plan ${n}`);
    assert.deepEqual(HA.cvtailor.resolve(st, actual), HA.cvtailor.resolve(st, expected));
  }
  console.log(`tailor: ${calls} synthetic WASM plans match JS`);
}
main().catch(err => { console.error(err); process.exitCode = 1; });
