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
const timer = setTimeout(() => chrome.kill(), 180000);
const src = (n) => readFileSync(new URL('../src/' + n + '.js', import.meta.url), 'utf8');
let failed = 0; const ok = (name, cond, got) => { if (cond) console.log('✔', name); else { failed++; console.log('✘', name, JSON.stringify(got)); } };
try {
  const { targetId } = await call('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await call('Target.attachToTarget', { targetId, flatten: true });
  const ev = async (expression) => { const r = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
  const STORE = `let __store={settings:{apply:{liFollow:false}}};globalThis.browser=globalThis.chrome={runtime:{id:'fixture',getURL:()=>'',sendMessage:async m=>/permit$/.test(m.type)?{ok:true,go:true}:m.type==='fill:data'?{profile:{firstName:'Test',lastName:'User',email:'test@example.com',phone:'+966551234567'},answers:{authorized:'Yes'},reviewSecs:0,liExternal:true}:{},onMessage:{addListener(fn){window.handler=fn}}},storage:{local:{get:async k=>typeof k==='string'?{[k]:__store[k]}:{...__store},set:async o=>Object.assign(__store,o)},onChanged:{addListener(){}}}};`;
  const LIBS = [src('lib/util'), src('lib/guard'), src('lib/facts'), src('lib/sites'), src('lib/autofill'), src('lib/apply'), src('content/agent')].join('\n;');
  await ev([STORE, LIBS].join('\n;'));
  const scene = async (url, body, during) => { const { targetId: tid } = await call('Target.createTarget', { url: 'about:blank' }); try { const { sessionId: sid } = await call('Target.attachToTarget', { targetId: tid, flatten: true }); const side = during?.(sid); const r = await call('Runtime.evaluate', { expression: `(async(location)=>{${STORE}\n${LIBS}\n;document.addEventListener('click',e=>{if(e.target.closest('a'))e.preventDefault()},true);\n${body}})(new URL(${JSON.stringify(url)}))`, awaitPromise: true, returnByValue: true }, sid); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; } finally { await call('Target.closeTarget', { targetId: tid }).catch(() => {}); } };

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

  /* ---- 3b. a NORMAL run on the same synthetic page: nothing is sent before the person presses (review is the default) ---- */
  const gate = (pick) => scene('https://www.linkedin.com/jobs/view/1234568/', `
    document.body.innerHTML='<nav id="global-nav"></nav><main><h1>Data Analyst</h1><button id="easy" class="jobs-apply-button" aria-label="Easy Apply to Data Analyst">Easy Apply</button></main>';
    let finalClicks=0,early=0,text='';
    document.addEventListener('click',e=>{const id=e.target.id;
      if(id==='easy'&&!document.querySelector('.jobs-easy-apply-modal')){e.preventDefault();document.body.insertAdjacentHTML('beforeend','<div role="dialog" aria-modal="true" class="jobs-easy-apply-modal"><div>Apply to Acme</div><fieldset><legend>Are you legally authorized to work in Saudi Arabia?</legend><label><input type="radio" name="au" value="Yes" required>Yes</label><label><input type="radio" name="au" value="No">No</label></fieldset><button id="final">Submit application</button></div>')}
      if(id==='final'){finalClicks++;e.preventDefault();document.querySelector('.jobs-easy-apply-modal').innerHTML='<h3>Your application was sent to Acme</h3>'}},true);
    const run=HA.apply.run({job:{title:'Data Analyst',company:'Acme'},taskId:'gate',trusted:false});
    for(let i=0;i<120&&!document.querySelector('#ha-review');i++)await new Promise(r=>setTimeout(r,250));
    await new Promise(r=>setTimeout(r,2500));early=finalClicks;text=document.querySelector('#ha-review')?.textContent||'';
    window.__press='#${pick}';const r=await run;return {status:r.status,reason:r.reason||'',early,finalClicks,text,trace:r.trace.slice(-5)};`, async (sid) => {          // the person's own press: a real mouse click, a script click is ignored by the panel
    const ev2 = async (x) => (await call('Runtime.evaluate', { expression: x, returnByValue: true }, sid)).result?.value; let p = null;
    for (let i = 0; i < 300 && !p; i++) { await sleep(150); p = await ev2(`(()=>{const e=window.__press&&document.querySelector(window.__press);if(!e)return null;const r=e.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`).catch(() => null); }
    if (p) for (const type of ['mousePressed', 'mouseReleased']) await call('Input.dispatchMouseEvent', { type, button: 'left', clickCount: 1, ...p }, sid);
  });
  const go = await gate('ha-rv-go'), edit = await gate('ha-rv-edit'), no = await gate('ha-rv-no');
  ok('review: the panel names the job, the company and the answers, and nothing is sent while it waits', go.early === 0 && /Data Analyst — Acme/.test(go.text) && /authorized to work/.test(go.text) && /Yes/.test(go.text), go);
  ok('review: «قدّم الحين» sends once', go.finalClicks === 1 && go.status === 'submitted', go);
  ok('review: «أعدّل بنفسي» and «ألغِ» send nothing', edit.finalClicks === 0 && edit.reason === 'review_edit' && no.finalClicks === 0 && no.reason === 'cancelled', { edit, no });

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
  {
    const Q = 'As part of our interview process, we may use an AI-powered assistant for note-taking purposes. Do you consent to the use of these tools during the interview?';
    const opt = (id, name, t, type) => `<div><div><input type="${type}" id="${id}" ${name ? `name="${name}"` : ''} ${type === 'radio' ? 'required' : ''}></div><div><p>${t}</p></div></div>`;
    const html = `<form><fieldset><legend>${Q}</legend>${opt('_r_1_', 'n1', 'Yes', 'radio')}${opt('_r_2_', 'n1', 'No', 'radio')}</fieldset><fieldset><legend>Do you agree to receive marketing offers?</legend>${opt('_r_3_', 'n2', 'Yes', 'radio')}${opt('_r_4_', 'n2', 'No', 'radio')}</fieldset><section><p>Languages</p>${opt('_r_48_', '', 'Arabic', 'checkbox')}${opt('_r_4a_', '', 'English', 'checkbox')}</section><button type="button">Next</button></form>`;
    const g = await ev(`(async()=>{document.body.innerHTML=${JSON.stringify(html)};const send=(type,action)=>new Promise(r=>handler({type,action},{id:'fixture'},r));const s=(await send('agent:snapshot')).snap.elements,no=s.filter(e=>e.kind==='radio')[1];
      const a=await send('agent:act',{type:'check',index:no.i,checked:true,expectedLabel:no.label,expectedKind:'radio'});const b=await send('agent:act',{type:'check',index:s.filter(e=>e.kind==='radio')[2].i,checked:true});
      return {l:s.filter(e=>['radio','checkbox'].includes(e.kind)).map(e=>[e.label,!!e.notes,!!e.aiTrap,!!e.consentRisky,(e.question||'').slice(0,10)]),a,b,no:document.getElementById('_r_2_').checked,mk:document.getElementById('_r_3_').checked}})()`);
    ok('unlabelled boxes: each option reads its own words, the question stays with it', JSON.stringify(g.l.map((x) => x[0])) === JSON.stringify(['Yes', 'No', 'Yes', 'No', 'Arabic', 'English']) && g.l[0][4] === 'As part of', g);
    ok('interview-notes choice can be answered «No»; a marketing question stays with the person', g.no && g.l[1][1] && !g.l[1][2] && !g.l[1][3] && !g.mk && g.l[2][3], g);
  }
  {
    const g = await ev(`(async()=>{const box=(l)=>'<div><input role="combobox" aria-label="'+l+'" aria-expanded="false" aria-controls="'+l+'_l"><button type="button" tabindex="-1" aria-label="'+l+'">x</button></div>';
      document.body.innerHTML='<form>'+box('Country')+box('Gender')+'<label for="m">Mobile Number (with Country code)</label><input id="m"><button type="button">Next</button></form>';
      const all={Country:['No Selection','Algeria'],Gender:['No Selection','Female','Male']};
      for(const i of document.querySelectorAll('input[role=combobox]')){const n=i.getAttribute('aria-label'),show=(a)=>{document.getElementById(n+'_l')?.remove();const u=document.createElement('ul');u.id=n+'_l';u.setAttribute('role','listbox');u.innerHTML=a.map(x=>'<li role="option"><a title="'+x+'">'+x+'</a></li>').join('');document.body.append(u);i.setAttribute('aria-expanded','true');for(const o of u.children)o.onclick=()=>{i.value=o.innerText;i.dataset.ok='1';u.remove();i.setAttribute('aria-expanded','false')}};
        i.onclick=()=>show(all[n]);i.onkeyup=()=>show(n==='Country'&&/saudi/i.test(i.value)?['Saudi Arabia']:all[n])}
      const send=(type,action)=>new Promise(r=>handler({type,action},{id:'fixture'},r));const s=async()=>(await send('agent:snapshot')).snap.elements,l0=await s();
      for(const [q,v] of [['Country','Saudi Arabia'],['Gender','Male']]){const e=(await s()).find(x=>x.label===q);await send('agent:act',{type:'select',index:e.i,value:v,expectedLabel:q,expectedKind:'input'})}
      const m=document.getElementById('m'),A=HA.autofill;
      return {n:l0.filter(e=>e.kind==='button').length,v:[...document.querySelectorAll('input[role=combobox]')].map(i=>i.value+(i.dataset.ok||'')).join(),m:A.answerFor(A.blobOf(m),m,{profile:{phone:'0551234567'},custom:[]})}})()`);
    ok('SAP lists: opened by a press, narrowed by a key, option with an inner <a> picked; its arrow is not listed', g.v === 'Saudi Arabia1,Male1' && g.n === 1, g);
    ok('«Mobile Number (with Country code)» gets the whole number', g.m === '+966' + '551234567', g);
  }
  {
    const g = await ev(`(async()=>{let sent=0;document.body.innerHTML='<form><label for="bd">Start Date</label><input id="bd" placeholder="MM/DD/YYYY"><label for="c1">Country</label><input id="c1" role="combobox" aria-expanded="false"><label for="n1">City</label><input id="n1"><button type="button">Next</button></form>';
      const f=document.querySelector('form');f.addEventListener('keydown',e=>{if(e.key==='Enter'||e.keyCode===13)sent++});f.addEventListener('submit',e=>{e.preventDefault();sent++});
      const send=(type,action)=>new Promise(r=>handler({type,action},{id:'fixture'},r)),out=[];
      for(const [q,type,value] of [['Start Date','fill','01/02/2027'],['City','fill','Jeddah'],['Country','select','Saudi Arabia']]){const e=(await send('agent:snapshot')).snap.elements.find(x=>x.label===q);out.push(!!(await send('agent:act',{type,index:e.i,value,expectedLabel:q,expectedKind:'input'}))?.ok)}
      return {sent,out,v:document.getElementById('bd').value}})()`);
    ok('filling never presses Enter in a form (SAP sends the application on it)', g.sent === 0 && g.out[0] && /2027/.test(g.v), g);
  }
  {
    const g = await ev(`(async()=>{const send=(type,action)=>new Promise(r=>handler({type,action},{id:'fixture'},r)),act=async(h)=>{document.body.innerHTML='<form>'+h+'<button type="submit">Submit</button></form>';return (await send('agent:snapshot')).snap.elements.find(e=>e.label==='Submit')?.act||''};
      const mail='<label for="e">Email Address</label><input id="e">',pw='<label for="p">Password</label><input id="p" type="password">';
      const two=async()=>{document.body.innerHTML='<form><input type="password" aria-label="Password"><input aria-label="Email"></form><div role="dialog" aria-modal="true">'+mail+pw+'<button>Submit</button></div>';return (await send('agent:snapshot')).snap.elements.find(e=>e.label==='Submit')?.act||''};if(await two()!=='login')return ['dialog'];
      return [await act(mail+pw),await act(mail+pw+'<label for="c">Cover letter</label><textarea id="c"></textarea>'),await act(mail+'<label for="q">City</label><input id="q">'),await act(mail+pw+'<label for="q">First name</label><input id="q">')]})()`);
    ok('«Submit» on a page with only e-mail + password signs in; on any other form it stays the final button', g.join() === 'login,final,final,final', g);
  }
  {
    const g = await ev(`(async()=>{const send=(type,action)=>new Promise(r=>handler({type,action},{id:'fixture'},r));document.body.innerHTML='<form><label>First year<input id="y1" value="2020"></label><label>Second year<input id="y2"></label><input type="checkbox" id="k"><label for="k">I use Excel</label><input type="checkbox" id="z"><label for="z">I use Word</label><button type="button">Next</button></form>';
      const k=document.getElementById('k');let n=0;k.addEventListener('click',()=>{if(++n===1)setTimeout(()=>{k.checked=false},30)});let zc=0;document.getElementById('z').addEventListener('click',()=>zc++);
      const el=async(q)=>(await send('agent:snapshot')).snap.elements.find(e=>e.label===q);
      const p=[(await el('First year')).pos,(await el('Second year')).pos],r=[];for(const q of ['I use Excel','I use Word']){const e=await el(q);r.push(!!(await send('agent:act',{type:'check',index:e.i,checked:true,expectedLabel:q,expectedKind:'checkbox'}))?.ok)}
      return {p:p[0]<p[1],r,k:k.checked,z:document.getElementById('z').checked,zc}})()`);
    ok('page order is kept; a box that took the tick back is ticked again, a normal one once', g.p && g.r.every(Boolean) && g.k && g.z && g.zc === 1, g);
  }
  {
    const g = await ev(`(async()=>{document.body.innerHTML='<form><label for="c">Course</label><input id="c" role="combobox" aria-expanded="false" aria-controls="c_l"><button type="button">Next</button></form>';
      const i=document.getElementById('c'),all=[...Array(250)].map((_,n)=>'Course '+n).concat('Other');
      const show=()=>{document.getElementById('c_l')?.remove();const u=document.createElement('ul');u.id='c_l';u.setAttribute('role','listbox');u.innerHTML=all.filter(x=>x.toLowerCase().includes(i.value.toLowerCase())).slice(0,200).map(x=>'<li role="option"><a>'+x+'</a></li>').join('');document.body.append(u);i.setAttribute('aria-expanded','true');for(const o of u.children)o.onclick=()=>{i.value=o.innerText;i.dataset.ok='1';u.remove();i.setAttribute('aria-expanded','false')}};
      i.onclick=show;i.onkeyup=show;
      const send=(type,action)=>new Promise(r=>handler({type,action},{id:'fixture'},r)),pick=async(value)=>{const e=(await send('agent:snapshot')).snap.elements.find(x=>x.label==='Course');return send('agent:act',{type:'select',index:e.i,value,expectedLabel:'Course',expectedKind:'input'})};
      const a=await pick('Geology'),left=i.value,b=await pick('Other');return {a:JSON.stringify(a),left,b:!!b?.ok,v:i.value+(i.dataset.ok||'')}})()`);
    ok('a value the list does not have: the real options and «Other» are reported, nothing typed stays, then «Other» is picked', /Course 0/.test(g.a) && /Other/.test(g.a.replace('«Other»', '')) && g.left === '' && g.b && g.v === 'Other1', g);
  }
  console.log(failed ? `${failed} FAILED` : 'phone + LinkedIn: all passed');
  if (failed) process.exitCode = 1;
} finally { await call('Browser.close').catch(() => {}); await done; clearTimeout(timer); rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); }
