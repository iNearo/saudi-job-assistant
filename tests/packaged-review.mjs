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
  ok('no page errors', !errors.length, errors);
  console.log(failed ? `${failed} FAILED` : 'packaged review: all passed');
} catch (e) { failed++; console.error(e); } finally { clearTimeout(timer); await call('Browser.close').catch(() => {}); await Promise.race([gone, sleep(4000)]); try { rmSync(dir, { recursive: true, force: true }); } catch { /* busy */ } }
process.exit(failed ? 1 : 0);
