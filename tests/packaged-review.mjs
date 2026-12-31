// The BUILT extension in an isolated headless Chrome with an invented person and no network: nothing can be sent anywhere.
// npm run build && TMPDIR=<scratch> node tests/packaged-review.mjs [screenshot.png]
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
const DIST = fileURLToPath(new URL('../dist', import.meta.url)), SHOT = process.argv[2] || '';
const dir = mkdtempSync(join(process.env.TMPDIR || tmpdir(), 'pkg-'));
const chrome = spawn(process.env.CHROME_BIN || 'C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--disable-background-networking', '--no-first-run', '--no-default-browser-check', '--host-resolver-rules=MAP * ~NOTFOUND', '--window-size=1280,1500', '--user-data-dir=' + dir, '--enable-unsafe-extension-debugging', '--remote-debugging-pipe', 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
const gone = new Promise((r) => chrome.once('exit', r)), timer = setTimeout(() => { console.log('✘ timed out'); chrome.kill(); process.exit(1); }, 170000);
let seq = 0, buf = '', failed = 0; const pending = new Map(), errors = [];
chrome.stdio[4].setEncoding('utf8').on('data', (s) => { const parts = (buf + s).split('\0'); buf = parts.pop(); for (const p of parts) { const m = JSON.parse(p); if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); pending.get(m.id)?.(m); pending.delete(m.id); } });
const call = (method, params = {}, sessionId) => new Promise((res, rej) => { const id = ++seq; pending.set(id, (m) => (m.error ? rej(Error(JSON.stringify(m.error))) : res(m.result))); chrome.stdio[3].write(JSON.stringify({ method, params, sessionId, id }) + '\0'); });
const ok = (name, cond, got) => { if (cond) console.log('✔', name); else { failed++; console.log('✘', name, JSON.stringify(got)); } };
const evOn = (sid) => async (expression) => { const r = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }, sid); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
try {
  const { id } = await call('Extensions.loadUnpacked', { path: DIST });
  const { targetId } = await call('Target.createTarget', { url: `chrome-extension://${id}/app/index.html` }), { sessionId } = await call('Target.attachToTarget', { targetId, flatten: true });
  await call('Runtime.enable', {}, sessionId); const page = evOn(sessionId);
  let sw = null; for (let i = 0; i < 40 && !sw; i++) { await sleep(250); sw = (await call('Target.getTargets')).targetInfos.find((t) => t.type === 'service_worker' && t.url.includes(id)); }
  const { sessionId: s2 } = await call('Target.attachToTarget', { targetId: sw.targetId, flatten: true }), bg = evOn(s2); await sleep(2500);
  const long = 'We are hiring for our office in Riyadh. The role supports daily operations and works with several teams across the business every day of the week. We offer a friendly team and a clear plan for growth in the coming period.';
  await bg(`(async()=>{const cvText='Sample Person\\nIT Support Technician – Sample Trading Co, Jan 2022 – Present\\nSkills: Excel, Linux\\nBachelor of Science in Geology, Example University';
    await HA.store.set('profile',{firstName:'Sample',lastName:'Person',firstNameEn:'Sample',lastNameEn:'Person',email:'sample@example.com',eduLevel:'bachelor',eduMajor:'Geology'});
    await HA.store.set('cv',{text:cvText,at:1,name:'cv.docx'});await HA.store.set('cvFile',{name:'cv.docx',type:'x',b64:'QQ=='});
    await HA.store.set('goals',{tracks:['entry'],titles:[],titlesAll:true,places:[],customPlaces:[],placesAll:true,platforms:['linkedin'],workModes:[],exclude:[]});
    await HA.store.set('onboarded',true);await HA.store.set('accounts',{linkedin:{loggedIn:true,at:Date.now()}});
    await HA.store.set('settings',{auto:{consent:true,tailorCv:false},apply:{enabled:{linkedin:true}},dev:{bridge:false},answers:{...HA.ANSWER_DEFAULTS,yearsExp:'2',autoCustom:[{k:'Do you know SAP?',a:'Yes',ev:'AI'}]}});
    await HA.store.set('jobs',{a:{id:'a',url:'https://www.linkedin.com/jobs/view/1/',source:'linkedin',title:'Support Engineer',company:'Acme',location:'Riyadh',description:${JSON.stringify(long + '\n' + long + '\nRequirements:\n- PMP certificate is required')}}})})()`);

  /* the agent's gate on the packaged worker */
  const gate = await bg(`(async()=>{const el=(o)=>({i:1,kind:'input',label:'',...o}),run={jobCompany:'Acme',history:[]},g=async(e,v,more=[])=>{const r=await HA.agent.factGate(run,{elements:[el(e),...more]},{type:e.kind==='radio'?'check':'fill',index:1,value:v,checked:true});return r?r.ask.question+'|'+r.ask.options.join():'write'};
    return [await g({label:'Current salary'},'9000'),await g({label:'Years of experience with Python'},'2'),await g({kind:'radio',question:'Have you worked for Acme before?',label:'No'},'',[{i:2,kind:'radio',question:'Have you worked for Acme before?',label:'Yes'}]),await g({label:'City'},'Riyadh'),await g({kind:'radio',question:'Do you have experience with Excel?',label:'Yes'},'')]})()`);
  ok('agent: current salary, years with a tool and a company question go to the person; a supported answer is written', JSON.stringify(gate) === JSON.stringify(['Current salary|', 'Years of experience with Python|', 'Have you worked for Acme before?|No,Yes', 'write', 'write']), gate);

  /* a normal run of a job with a must-have nothing answers: it stops and asks, before any form */
  const res = await bg(`(async()=>{const sm=chrome.tabs.sendMessage.bind(chrome.tabs);chrome.tabs.sendMessage=(t,m,...x)=>m?.type==='ha:probe'?Promise.resolve({ready:true,loggedIn:true}):sm(t,m,...x);await HA.engine.handlers['engine:start']({ids:['a']}).catch(e=>{throw e});for(let i=0;i<100;i++){const s=await HA.store.get('runState');if(s?.results?.a)return {r:s.results.a,auto:s.auto,app:(await HA.store.get('apps',{})).a};await HA.sleep(500)}return {late:await HA.store.get('runState')}})()`);
  ok('engine: an unanswered must-have stops the application and asks', res.r?.reason === 'fit_unknown' && res.auto === false, res);
  await sleep(800);
  ok('the question is kept with the job for the person', /PMP/.test((await bg(`HA.store.get('apps',{}).then(a=>JSON.stringify(a.a?.questions||[]))`))), res.app);

  /* the pages */
  await call('Page.reload', {}, sessionId); await sleep(2500);
  const find = async (sel, views) => { for (const v of views) { await page(`location.hash=${JSON.stringify(v)}`); await sleep(900); if (await page(`(()=>{for(const d of document.querySelectorAll('details'))d.open=true;return !!document.querySelector(${JSON.stringify(sel)})})()`)) return v; } return ''; };
  const views = await page(`[...new Set([...document.querySelectorAll('a[href^="#"]')].map(a=>a.getAttribute('href').slice(1)))]`);
  const at = await find('#confirmAnswers', [...views, 'answers', 'profile', 'settings', 'cv', 'apply', 'settings/answers', 'profile/answers']);
  ok('old starting values wait for a confirmation', !!at, views);
  if (at) {
    if (SHOT) { const box = (await page(`(()=>{for(let i=0;i<3;i++)for(const d of document.querySelectorAll('details'))d.open=true;const e=document.querySelector('#confirmAnswers');e.scrollIntoView({behavior:'instant',block:'start'});const r=e.getBoundingClientRect();return {x:0,y:r.y+scrollY-40,width:1020,height:r.height+520,scale:1}})()`)); await sleep(500); writeFileSync(SHOT, Buffer.from((await call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: box }, sessionId)).data, 'base64')); }
    const before = await bg(`HA.getAnswers().then(a=>[a.relocate,a.yearsExp,a.custom.length])`);
    await page(`document.querySelector('[data-ok="relocate"]').click()`); await sleep(700);
    const after = await bg(`HA.getAnswers().then(a=>[a.relocate,a.yearsExp,a.custom.length])`);
    ok('only what he pressed becomes an answer', JSON.stringify([before, after]) === JSON.stringify([['', '', 0], ['Yes|نعم', '', 0]]), { before, after });
  }
  const ap = await find('.applications-page', ['apps', ...views]); await sleep(500);
  ok('the stopped job shows its question with a list to choose from', !!ap && await page(`[...document.querySelectorAll('.applications-page select')].some(s=>/PMP/.test(s.getAttribute('aria-label')||''))`), ap);
  /* simple layout: the card has two buttons and a menu, the menu bar has five pages, one switch turns a site on for search and applying */
  await bg(`HA.store.patch('jobs',(j)=>({...j,b:{id:'b',url:'https://www.linkedin.com/jobs/view/2/',source:'linkedin',title:'IT Support Technician',company:'Beta',location:'Riyadh',score:8,verdict:'good',status:'new',tracks:['entry'],goalOk:true,locOk:true,gv:4,foundAt:Date.now()},c:{id:'c',url:'https://www.linkedin.com/jobs/view/3/',source:'linkedin',title:'Help Desk',company:'Gamma',location:'Jeddah',workMode:'remote',score:7,verdict:'good',status:'new',tracks:['entry'],goalOk:true,locOk:true,gv:4,foundAt:1}}),{})`);
  await bg(`HA.store.patch('apps',a=>({...a,b:{id:'b',status:'needs_user',answers:[{q:'Sample city?',a:'Riyadh'}]}}),{})`);
  await page(`location.hash='jobs'`); await sleep(2000);
  const card = await page(`(()=>{const c=document.querySelector('.job .acts');return {n:[...c.children].length,menu:c.querySelectorAll('.more-menu button').length,nav:[...document.querySelectorAll('#nav button')].map(b=>b.dataset.view).join()}})()`);
  ok('job card: apply, open, more; five pages in the menu', card.n <= 3 && card.menu >= 2 && card.nav === 'home,jobs,apps,profile,settings', card);
  ok('workspace: compare actual jobs, missing description is unknown', await page(`(()=>{const q=s=>document.querySelector(s);q('#deskCompare')?.click();const t=q('.desk-compare')?.textContent||'';return t.includes('Gamma')&&t.includes('Beta')&&t.includes('الوصف غير مكتمل')})()`));
  await page(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))`); await sleep(400);
  await page(`(()=>{const m=document.querySelector('#deskMode');if(m){m.value='remote';m.dispatchEvent(new Event('change'))}})()`); await sleep(800);
  ok('workspace: remote filter selects only known remote jobs',await page(`document.querySelectorAll('.desk-result').length===1&&document.querySelector('.desk-result').textContent.includes('Gamma')`));
  await page(`document.querySelector('#officeReset')?.click()`); await sleep(800);
  ok('one click clears filters',await page(`document.querySelector('#deskMode')?.value==='' && document.querySelectorAll('.desk-result').length>=2`));
  ok('answer tab shows recorded answers as text', await page(`(()=>{[...document.querySelectorAll('.desk-result')].find(b=>b.textContent.includes('Beta'))?.click();document.querySelectorAll('.office-tabs button')[2]?.click();return /Sample city.*Riyadh/s.test(document.querySelector('.office-copy')?.textContent)})()`));
  await page(`location.hash='sites'`); await sleep(1200);
  await page(`(()=>{document.querySelector('#moreSites').open=true;document.querySelector('#moreSites [role=switch][aria-label*="Bayt"],#moreSites [role=switch][aria-label*="بيت"]').click()})()`); await sleep(1200);
  const on = await bg(`(async()=>[(await HA.store.get('goals')).platforms.includes('bayt'),(await HA.applySettings()).enabled.bayt])()`);
  ok('one switch: the site is searched and applied on', on[0] === true && on[1] === true, on);
  await page(`location.hash='home'`); await sleep(1500);
  await page(`document.querySelector('#bellBtn').click()`); await sleep(550);
  ok('reminder names work authorization',await page(`document.querySelector('#setupCard')?.textContent.includes('حق العمل')`));
  ok('setup actions only inside the bell', await page(`!document.querySelector('#main #setupCard')&&!!document.querySelector('#bellDrop:not([hidden]) #setupCard button')`));
  await page(`document.querySelector('#bellBtn').click()`);

  ok('home has no simulation shortcut', await page(`![...document.querySelectorAll('#main button,#main a')].some(b=>/محاكاة|بدون إرسال/.test(b.textContent))`));
  await page(`location.hash='settings'`); await sleep(1200);
  ok('simulation lives only inside the checks fold', await page(`(()=>{const a=document.querySelector('#main a[href="#sim"]'),d=a?.closest('details');if(!d||d.open||!d.querySelector('#reqCheck'))return false;d.querySelector('summary').click();return d.open&&a.getClientRects().length>0})()`));

  await page(`document.querySelector('#reviewFirstOn').click()`);await sleep(350);
  ok('accidental switch cannot enable automatic sending',await page(`document.querySelector('#reviewFirstOn').checked && !!document.querySelector('#confirmAutoSend')`) && !(await bg(`HA.store.get('settings',{}).then(s=>s.apply?.autoSubmit)`)));
  await page(`document.querySelector('#cancelAutoSend')?.click()`);await sleep(300);
  /* the background's last word before a press on a site page */
  const tabId = await page(`chrome.tabs.getCurrent().then(t=>t.id)`), may = (kind) => page(`chrome.runtime.sendMessage({type:'apply:permit',taskId:'t1',kind:${JSON.stringify(kind)}}).then(r=>r.go)`);
  const seed = (dry, run = 'r1') => bg(`(async()=>{await HA.store.set('runState',{id:'r1',running:true,queue:[],results:{}});await HA.store.set('applyTasks',{t1:{taskId:'t1',id:'b',tabId:${tabId},runId:'${run}',dryRun:${dry},hops:0,job:{}}})})()`);
  await seed(true); const sim = [await may(''), await may('entry'), await may('maybe'), await may('final')];
  ok('simulation: the background refuses every press that may send', JSON.stringify(sim) === '[true,false,false,false]', sim);
  await seed(false, 'older'); const old = await may('final'); await seed(false); const real = await may('final'), mark = await page(`chrome.runtime.sendMessage({type:'apply:poll'}).then(r=>r.task?.sent)`);
  ok('a normal run may send, an older run may not, and the send is remembered for the next page', old === false && real === true && mark === true, { old, real, mark });
  await bg(`HA.engine.stop()`); ok('after stop nothing may be pressed', (await may('')) === false && (await may('final')) === false);
  ok('two quick starts never make two runs', await bg(`Promise.allSettled([HA.engine.handlers['engine:start']({ids:['zz']}),HA.engine.handlers['engine:start']({ids:['zz']})]).then(r=>/انتظر لحظة/.test(String(r[1].reason?.message)))`));
  /* a press that may have sent is remembered whatever ends the run */
  const marks = await bg(`(async()=>{const J={id:'b',url:'https://www.linkedin.com/jobs/view/2/',source:'linkedin',title:'IT Support Technician',company:'Beta'},out={};
    await HA.store.set('sentMarks',{});await HA.core.markSent('b','r9','final');await HA.store.set('runState',{id:'r9',running:true,queue:['b'],results:{}});await HA.engine.reset('test');const a=(await HA.store.get('apps',{})).b;out.reset=[a.status,a.reason];
    await HA.core.setApp('b',{status:'needs_user',reason:'login'});out.bulk=await HA.engine.handlers['engine:start']({ids:['b','zz']}).then(()=>'started',e=>e.message);
    await HA.core.clearSent('b',true);out.kept=!!(await HA.store.get('sentMarks')).b;await HA.core.recordApply(J,{status:'submitted'},false);out.gone=!(await HA.store.get('sentMarks')).b;
    await HA.core.markSent('b','r9','entry');await HA.core.clearSent('b',true);out.soft=!(await HA.store.get('sentMarks')).b;
    await HA.core.markSent('b','r1','final');await HA.core.markSent('b','r2','entry');await HA.core.clearSent('b',true);const k=(await HA.store.get('sentMarks')).b;out.retry=k?.kind+k?.run;
    await HA.store.patch('apps',a=>({...a,b:{...a.b,status:'needs_user',reason:'unconfirmed'}}),{});return out})()`);
  await page(`chrome.runtime.sendMessage({type:'app:set',id:'b',status:'failed'})`); const said = await bg(`(async()=>[(await HA.store.get('apps')).b.reason,!!(await HA.store.get('sentMarks')).b].join())()`);
  ok('a cancelled retry never wipes the earlier send; his own word does', marks.retry === 'finalr1' && said === ',false', { marks, said });
  ok('a send with no seen result survives a closed browser and a later retry, and stays out of bulk runs', marks.reset.join() === 'needs_user,unconfirmed' && /ما فيه وظائف جديدة/.test(marks.bulk) && marks.kept && marks.gone && marks.soft, marks);
  /* his mailbox: not read while both Gmail options are off */
  const mail = await bg(`(async()=>{const f=fetch;let n=0;globalThis.fetch=(u,...x)=>{if(/mail\\.google/.test(String(u)))n++;return f(u,...x)};try{await HA.applySettings();const off=n;await HA.store.patch('settings',s=>({...s,agent:{...(s.agent||{}),gmailCodes:true}}),{});await HA.applySettings();return [off,n]}finally{globalThis.fetch=f;await HA.store.patch('settings',s=>({...s,agent:{...(s.agent||{}),gmailCodes:false}}),{})}})()`);
  ok('Gmail is not opened before he switches it on', mail[0] === 0 && mail[1] === 1, mail);
  /* the search can be started from the page */
  await page(`location.hash='jobs'`); await sleep(1500);
  await page(`document.querySelector('#searchNow')?.click()`); let plan = 0; for (let i = 0; i < 20 && !plan; i++) { await sleep(300); plan = await bg(`HA.store.get('searchState',null).then(s=>s?.plan?.length||0)`); }
  ok('«ابحث عن وظائف» starts a real search', plan > 0, plan); await page(`chrome.runtime.sendMessage({type:'search:stop'})`); await sleep(500);

  /* a new person: the CV first, his data is read from it, nothing is saved before he agrees */
  await bg(`(async()=>{for(const k of ['profile','cv','cvFile','goals','onboarded','cvDraft'])await HA.store.remove(k)})()`);
  await page(`location.hash='welcome'`); await call('Page.reload', {}, sessionId); await sleep(2500);
  const cvLines = ['Sara Alharbi', 'Accountant', 'Riyadh, Saudi Arabia | sara@example.com | 0551234567', 'WORK EXPERIENCE', 'Accountant - Sample Co, Jan 2024 - Present', 'Prepared monthly reports and invoices in Excel for the finance team', 'EDUCATION', 'Bachelor of Accounting, Example University, 2023'];
  await page(`(()=>{const i=document.querySelector('input[type=file]'),d=new DataTransfer();d.items.add(new File([${JSON.stringify(cvLines.join('\n'))}],'cv.txt',{type:'text/plain'}));i.files=d.files;i.dispatchEvent(new Event('change',{bubbles:true}))})()`); await sleep(2500);
  const next = `[...document.querySelectorAll('#main button.p')].filter(b=>b.offsetParent&&/التالي/.test(b.textContent)).at(-1).click()`;
  await page(next); await sleep(900);
  const read = await page(`['firstName','lastName','firstNameEn','lastNameEn','email','phone','city','eduLevel'].map(k=>document.getElementById(k).value).join('|')`), saved = await bg(`HA.store.get('profile',null).then(p=>p?.email||'')`);
  ok('setup: the data is read from the CV and waits for his check', read === 'سارة|الحربي|Sara|Alharbi|sara@example.com|0551234567|Riyadh|bachelor' && saved === '', { read, saved });
  await page(next); await sleep(1200);
  ok('setup: job titles suggested from the CV, long lists folded', await page(`!!document.querySelector('#wizTitles:not([open])')&&document.querySelectorAll('.gp-mine .chip').length>0`), await page(`document.querySelector('.stepname')?.textContent`));
  ok('no page errors', !errors.length, errors);
  console.log(failed ? `${failed} FAILED` : 'packaged review: all passed');
} catch (e) { failed++; console.error(e); } finally { clearTimeout(timer); await call('Browser.close').catch(() => {}); await Promise.race([gone, sleep(4000)]); try { rmSync(dir, { recursive: true, force: true }); } catch { /* busy */ } }
process.exit(failed ? 1 : 0);