// node tests/port-edu.cjs [path/to/tawzeef_core.wasm]
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const lib = name => path.join(__dirname, '../src/lib', name);
const source = fs.readFileSync(lib('eduparse.js'), 'utf8');
const wasm = new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync(process.argv[2] || lib('tawzeef.wasm')))).exports;
let calls = 0;
function sync(op, args) {
  assert.equal(op, 'profile');
  const input = Buffer.from(JSON.stringify({ ...args, v: 1, op }));
  const ptr = wasm.reserve_input(input.length);
  assert.ok(ptr);
  new Uint8Array(wasm.memory.buffer, ptr, input.length).set(input);
  const n = wasm.process_input();
  assert.ok(n, 'WASM must accept profile');
  const result = JSON.parse(Buffer.from(wasm.memory.buffer, wasm.output_ptr(), n).toString());
  assert.equal(result.ok, true);
  assert.equal(result.v, 1);
  calls++;
  return result;
}
function load(native) {
  const HA = { native };
  vm.runInNewContext(source, { HA });
  return HA.eduparse;
}
const js = load(), rust = load({ sync }), unavailable = load({ sync: () => null });
const plain = x => JSON.parse(JSON.stringify(x));
function check(method, ...args) {
  const expected = plain(js[method](...args));
  const before = calls;
  const actual = plain(rust[method](...args));
  assert.ok(calls > before, `${method} skipped WASM`);
  assert.deepEqual(actual, expected);
  assert.deepEqual(plain(unavailable[method](...args)), expected);
}
check('education', 'Bachelor of Science in Physics 2019\nMaster in Biology 2023');

const degrees = ["", "Diploma in Art", "Bachelor in Physics", "Master of Science in Biology",
  "بكالوريوس في الحاسب", "دكتوراه في الطب", "High School 2012\nMBA 2019", "B.Sc 2049", "جامعة الاختبار"];
const dates = ["", " 2014 2018", "\n2019 2049", "\nالمعدل التراكمي 4,5 من 5", "\nTest University 2021\nGPA 3.45/4"];
const jobs = ["", "Analyst at Example 2020 - Present", "الخبرة العملية\n2022 حتى الآن\nمحلل لدى شركة",
  "Engineer | Factory\nJan 2017 – Current", "Experience\n2020 - Present\n12", "X".repeat(91) + " 2000 - Now\nAssistant"];
const langs = ["", "Languages: English (good), Arabic (Native) | French", "اللغة العربية بطلاقة، الإنجليزية مبتدئ",
  "Language\nMandarin advanced\nGerman basic\nGerman native", "Languages\n" + "x\n".repeat(7) + "Hindi"];
let cases = 0;
for (const degree of degrees) for (const date of dates) for (const job of jobs) {
  const docText = degree + date;
  const cvText = [job, degrees[(cases + 1) % degrees.length], langs[cases % langs.length]].join("\n");
  check('education', docText, true);
  check('education', cvText);
  check('currentRole', cvText);
  check('languages', cvText);
  check('suggest', { cvText, docText });
  cases++;
}
assert.ok(cases >= 100);
console.log(`${cases} synthetic profiles matched JS and null fallback; ${calls} WASM calls`);
