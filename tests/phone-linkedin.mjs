// Real-browser regression for the phone rule and both LinkedIn paths. Isolated headless Chrome over pipes; synthetic pages only; no network, nothing sent.
// TMPDIR=<scratch> node tests/phone-linkedin.mjs            (source content scripts on synthetic DOM)
// TMPDIR=<scratch> node tests/phone-linkedin.mjs <dist>     (+ the packaged service worker: LinkedIn's new tab is caught and unwrapped)
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as sleep } from 'node:timers/promises';
import assert from 'node:assert/strict';
const DIST = process.argv[2] || '';
const profile = mkdtempSync(join(process.env.TMPDIR || tmpdir(), 'phoneli-'));
const chrome = spawn(process.env.CHROME_BIN || 'C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--disable-background-networking', '--no-first-run', '--no-default-browser-check', '--user-data-dir=' + profile, '--enable-unsafe-extension-debugging', '--remote-debugging-pipe', 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
const done = new Promise((r) => chrome.once('exit', r));
let seq = 0, buf = ''; const pending = new Map();
chrome.stdio[4].setEncoding('utf8').on('data', (s) => { const parts = (buf + s).split('\0'); buf = parts.pop(); for (const p of parts) { const m = JSON.parse(p); pending.get(m.id)?.(m); pending.delete(m.id); } });
const call = (method, params = {}, sessionId) => new Promise((res, rej) => { const id = ++seq; pending.set(id, (m) => (m.error ? rej(Error(JSON.stringify(m.error))) : res(m.result))); chrome.stdio[3].write(JSON.stringify({ method, params, sessionId, id }) + '\0'); });
const timer = setTimeout(() => chrome.kill(), 90000);
const src = (n) => readFileSync(new URL('../src/' + n + '.js', import.meta.url), 'utf8');
let failed = 0; const ok = (name, cond, got) => { if (cond) console.log('✔', name); else { failed++; console.log('✘', name, JSON.stringify(got)); } };
try {
  const { targetId } = await call('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await call('Target.attachToTarget', { targetId, flatten: true });
  const ev = async (expression) => { const r = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
  const STORE = `let __store={settings:{apply:{liFollow:false}}};globalThis.browser=globalThis.chrome={runtime:{id:'fixture',getURL:()=>'',sendMessage:async m=>m.type==='fill:data'?{profile:{firstName:'Test',lastName:'User',email:'test@example.com',phone:'+966551234567'},answers:{authorized:'Yes'},reviewSecs:0,liExternal:true}:{},onMessage:{addListener(fn){window.handler=fn}}},storage:{local:{get:async k=>typeof k==='string'?{[k]:__store[k]}:{...__store},set:async o=>Object.assign(__store,o)},onChanged:{addListener(){}}}};`;
  const LIBS = [src('lib/util'), src('lib/guard'), src('lib/sites'), src('lib/autofill'), src('lib/apply'), src('content/agent')].join('\n;');
  await ev([STORE, LIBS].join('\n;'));
  const scene = async (url, body) => { const { targetId: tid } = await call('Target.createTarget', { url: 'about:blank' }); try { const { sessionId: sid } = await call('Target.attachToTarget', { targetId: tid, flatten: true }); const r = await call('Runtime.evaluate', { expression: `(async(location)=>{${STORE}\n${LIBS}\n;document.addEventListener('click',e=>{if(e.target.closest('a'))e.preventDefault()},true);\n${body}})(new URL(${JSON.stringify(url)}))`, awaitPromise: true, returnByValue: true }, sid); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; } finally { await call('Target.closeTarget', { targetId: tid }).catch(() => {}); } };

  /* ---- 1. the phone rule on real DOM shapes (autofill) ---- */
  const P = { phone: '+966551234567', firstName: 'Test' };
  const fill = async (html, sel = '#ph', rootSel = 'form') => ev(`(async()=>{document.body.innerHTML=${JSON.stringify(html)};const root=document.querySelector('${rootSel}')||document.body;await HA.autofill.fillIn(root,{profile:${JSON.stringify(P)},answers:{}});return document.querySelector('${sel}').value})()`);
  const CC_OPTS = ['Saudi Arabia (+966)', 'United Arab Emirates (+971)', 'Kuwait (+965)', 'Qatar (+974)', 'Bahrain (+973)', 'Egypt (+20)'].map((o) => `<option>${o}</option>`).join('');
  ok('screenshot form: «Country Phone Code» select + «Phone Number» → 551234567',
    (await fill(`<form><label for="cc">Country Phone Code*</label><select id="cc" required><option value="">Select</option>${CC_OPTS}</select><label for="ph">Phone Number*</label><input id="ph" required></form>`)) === '551234567');
  ok('the same form, prefilled «+966551234567» (the bug) → rewritten to 551234567',
    (await fill(`<form><label for="cc">Country Phone Code*</label><select id="cc"><option>Saudi Arabia (+966)</option></select><label for="ph">Phone Number*</label><input id="ph" value="+966551234567"></form>`)) === '551234567');
  ok('a code list with no label (only «+966 / +971 …» options) still counts',
    (await fill(`<form><div><select id="x">${CC_OPTS}</select><input id="ph" type="tel" aria-label="Mobile"></div></form>`)) === '551234567');
  ok('LinkedIn Easy Apply shape: «Phone country code» + «Mobile phone number» in separate blocks',
    (await fill(`<form><div class="fb-dash-form-element"><label for="c">Phone country code</label><select id="c">${CC_OPTS}</select></div><div class="fb-dash-form-element"><label for="ph">Mobile phone number</label><input id="ph" type="text" required></div></form>`)) === '551234567');
  ok('intl-tel-input with a separate dial code → local number',
    (await fill(`<form><div class="iti iti--separate-dial-code"><div class="iti__selected-dial-code">+966</div><input id="ph" type="tel" aria-label="Phone"></div></form>`)) === '551234567');
  ok('«Phone number (without country code)» alone → local number',
    (await fill(`<form><label for="ph">Phone number (without country code)</label><input id="ph"></form>`)) === '551234567');
  ok('one phone box, no code anywhere → E.164 +966551234567',
    (await fill(`<form><label for="ph">Phone</label><input id="ph" type="tel"></form>`)) === '+966551234567');
  ok('one phone box asking «05xxxxxxxx» → 0551234567',
    (await fill(`<form><label for="ph">رقم الجوال</label><input id="ph" placeholder="05xxxxxxxx"></form>`)) === '0551234567');
  ok('one phone box maxlength=10 → 0551234567',
    (await fill(`<form><label for="ph">Mobile</label><input id="ph" maxlength="10"></form>`)) === '0551234567');
  ok('a code select in ANOTHER form does not change this box → E.164',
    (await fill(`<form id="a"><select>${CC_OPTS}</select><input aria-label="Work phone"></form><form id="b"><label for="ph">Phone</label><input id="ph" type="tel"></form>`, '#ph', '#b')) === '+966551234567');
  ok('a typed «Country code» box gets +966, the number box the local number',
    JSON.stringify(await ev(`(async()=>{document.body.innerHTML='<form><label for="cc">Country code</label><input id="cc"><label for="ph">Phone number</label><input id="ph"></form>';await HA.autofill.fillIn(document.querySelector('form'),{profile:${JSON.stringify(P)},answers:{}});return [cc.value,ph.value]})()`)) === JSON.stringify(['+966', '551234567']));

  /* ---- 2. the agent's own fill (AI / Rust answer «+966…») goes through the same rule ---- */
  const agentFill = await ev(`(async()=>{document.body.innerHTML='<form><label for="cc">Country Phone Code</label><select id="cc">${CC_OPTS.replace(/'/g, "\\'")}</select><label for="ph">Phone Number</label><input id="ph" required><label for="ph2">Office phone</label></form><form><label for="one">Phone</label><input id="one" type="tel"></form>';
    const send=(type,action)=>new Promise(r=>handler({type,action},{id:'fixture'},r));const s=(await send('agent:snapshot')).snap;
    const a=s.elements.find(e=>e.label==='Phone Number'),b=s.elements.find(e=>e.label==='Phone');
    await send('agent:act',{type:'fill',index:a.i,value:'+966551234567',expectedLabel:a.label,expectedKind:'input'});
    await send('agent:act',{type:'fill',index:b.i,value:'0551234567',expectedLabel:b.label,expectedKind:'input'});
    return [ph.value,one.value]})()`);
  ok('agent fill: split → 551234567, single box → +966551234567', JSON.stringify(agentFill) === JSON.stringify(['551234567', '+966551234567']), agentFill);

  /* ---- 3. LinkedIn Easy Apply end to end (simulation: stops at «Submit application», never presses it) ---- */
  const li = await scene('https://www.linkedin.com/jobs/view/1234567/', `
    __store.settings={apply:{liFollow:false}};
    document.body.innerHTML='<nav id="global-nav"></nav><main><h1>Data Analyst</h1><button id="easy" class="jobs-apply-button" aria-label="Easy Apply to Data Analyst">Easy Apply</button></main>';
    let finalClicks=0,steps=[];
    const S=[
      '<h3>Contact info</h3><div class="fb-dash-form-element"><label for="cc">Phone country code</label><select id="cc" required><option>Select an option</option>${CC_OPTS.replace(/'/g, "\\'")}</select></div><div class="fb-dash-form-element"><label for="ph">Mobile phone number</label><input id="ph" required value="+966551234567"></div><div class="fb-dash-form-element"><label for="em">Email address</label><input id="em" required value="test@example.com"></div><button id="next1">Next</button>',
      '<h3>Additional questions</h3><fieldset><legend>Are you legally authorized to work in Saudi Arabia?</legend><label><input type="radio" name="au" value="Yes" required>Yes</label><label><input type="radio" name="au" value="No">No</label></fieldset><button id="rev">Review</button>',
      '<h3>Review your application</h3><label for="fc"><input type="checkbox" id="fc" checked> Follow Acme to stay up to date with their page.</label><button id="final">Submit application</button>'];
    let at=0;const draw=()=>{const m=document.querySelector('.jobs-easy-apply-modal');m.innerHTML='<div>Apply to Acme</div>'+S[at];steps.push(m.querySelector('h3').textContent)};
    document.addEventListener('click',e=>{const id=e.target.id;if(id==='final'){finalClicks++;e.preventDefault();return}
      if(id==='easy'){e.preventDefault();if(!document.querySelector('.jobs-easy-apply-modal')){document.body.insertAdjacentHTML('beforeend','<div role="dialog" aria-modal="true" class="jobs-easy-apply-modal"></div>');draw()}}
      if(id==='next1'){e.preventDefault();window.__phone=ph.value;window.__cc=cc.value;at=1;draw()}
      if(id==='rev'){e.preventDefault();window.__auth=document.querySelector('input[name=au]:checked')?.value||'';at=2;draw()}},true);
    const r=await HA.apply.run({job:{title:'Data Analyst'},taskId:'li',dryRun:true,trusted:false});
    return {status:r.status,reason:r.reason||'',finalClicks,steps,phone:window.__phone,cc:window.__cc,auth:window.__auth,follow:document.querySelector('#fc')?.checked,trace:r.trace.slice(-6)};`);
  console.log('   Easy Apply:', JSON.stringify({ ...li, trace: undefined }));
  ok('Easy Apply: modal opened and walked Contact info → Additional questions → Review', JSON.stringify(li.steps) === JSON.stringify(['Contact info', 'Additional questions', 'Review your application']), li);
  ok('Easy Apply: phone «+966551234567» rewritten to 551234567, code = Saudi Arabia (+966)', li.phone === '551234567' && /\+966/.test(li.cc), li);
  ok('Easy Apply: screening radio answered from the saved answer (Yes)', li.auth === 'Yes', li);
  ok('Easy Apply: «Follow company» unticked (liFollow off)', li.follow === false, li);
  ok('Easy Apply: simulation stops at «Submit application» — 0 presses', li.status === 'dry_run' && li.finalClicks === 0, li);

  /* ---- 4. LinkedIn external «Apply» ---- */
  const ext1 = await scene('https://www.linkedin.com/jobs/view/7654321/', `document.body.innerHTML='<nav id="global-nav"></nav><main><h1>Engineer</h1><a role="button" href="https://www.linkedin.com/safety/go?url=https%3A%2F%2Fcareers.example.com%2Fjob%2F77">Apply</a></main>';
    const r=await HA.apply.run({job:{title:'Engineer'},taskId:'x1',dryRun:true,trusted:false});return {reason:r.reason,url:r.url}`);
  ok('External Apply link: hands over the company address, LinkedIn wrapper removed', ext1.reason === 'external' && ext1.url === 'https://careers.example.com/job/77', ext1);
  const ext2 = await scene('https://www.linkedin.com/jobs/view/7654322/', `document.body.innerHTML='<nav id="global-nav"></nav><main><h1>Engineer</h1><button id="ap" aria-label="Apply on company website">Apply</button></main>';
    let clicked=0;document.querySelector('#ap').addEventListener('click',()=>clicked++);
    const r=await HA.apply.run({job:{title:'Engineer'},taskId:'x2',dryRun:true,trusted:false});return {reason:r.reason,url:r.url||'',clicked}`);
  ok('External Apply button (opens a new tab): pressed once, reported as external for the engine to catch the tab', ext2.reason === 'external' && ext2.clicked >= 1 && !ext2.url, ext2);
  __off: {
    const off = await scene('https://www.linkedin.com/jobs/view/1/', `document.body.innerHTML='<nav id="global-nav"></nav><main><a role="button" href="https://careers.example.com/j">Apply</a></main>';
      const old=chrome.runtime.sendMessage;chrome.runtime.sendMessage=async m=>m.type==='fill:data'?{profile:{},liExternal:false}:{};
      const r=await HA.apply.run({job:{title:'E'},taskId:'x3',dryRun:true,trusted:false});chrome.runtime.sendMessage=old;return r.reason`);
    ok('External Apply switched off by the person → left for them (external_li)', off === 'external_li', off);
  }

  /* ---- 5. the packaged service worker: LinkedIn's new tab is caught, unwrapped and removed ---- */
  if (DIST) {
    const { id } = await call('Extensions.loadUnpacked', { path: DIST });
    const { targetId: app } = await call('Target.createTarget', { url: `chrome-extension://${id}/app/index.html` });
    let sw = null; for (let i = 0; i < 40 && !sw; i++) { await sleep(250); sw = (await call('Target.getTargets')).targetInfos.find((t) => t.type === 'service_worker' && t.url.includes(id)); }
    const { sessionId: s2 } = await call('Target.attachToTarget', { targetId: sw.targetId, flatten: true });
    const evw = async (e) => { const r = await call('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }, s2); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description); return r.result.value; };
    await sleep(2500);          // let the fresh profile's startup clean-up run first (it stops any run left «running»)
    const got = await evw(`(async()=>{const work=await chrome.tabs.create({url:'about:blank',active:false});
      await HA.store.set('runState',{running:true,id:'t',tabId:work.id,slots:[]});
      const child=await chrome.tabs.create({url:'https://www.linkedin.com/safety/go?url=https%3A%2F%2Fcareers.example.com%2Fjob%2F9',openerTabId:work.id,active:false});
      for(let i=0;i<70&&!HA.engine._popped.has(work.id);i++)await new Promise(r=>setTimeout(r,200));
      const url=HA.engine._popped.get(work.id)||'',childGone=!(await chrome.tabs.get(child.id).catch(()=>null));
      HA.engine._popped.delete(work.id);await HA.store.set('runState',null);await chrome.tabs.remove(work.id).catch(()=>{});return {url,childGone}})()`);
    ok('service worker: the tab LinkedIn opens is caught, its real address kept, the extra tab closed', got.url === 'https://careers.example.com/job/9' && got.childGone, got);
    await call('Target.closeTarget', { targetId: app }).catch(() => {});
  }
  console.log(failed ? `${failed} FAILED` : 'phone + LinkedIn: all passed');
  if (failed) process.exitCode = 1;
} finally { await call('Browser.close').catch(() => {}); await done; clearTimeout(timer); rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); }
