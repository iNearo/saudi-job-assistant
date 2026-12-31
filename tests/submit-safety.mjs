// Nothing is sent without the person: counts what a site would treat as a sent application, on synthetic pages in an isolated headless Chrome with DNS disabled.
// TMPDIR=<scratch> node tests/submit-safety.mjs
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
const profile = mkdtempSync(join(process.env.TMPDIR || tmpdir(), 'submit-'));
const chrome = spawn(process.env.CHROME_BIN || 'C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--disable-background-networking', '--no-first-run', '--no-default-browser-check', '--host-resolver-rules=MAP * ~NOTFOUND', '--user-data-dir=' + profile, '--remote-debugging-pipe', 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
const gone = new Promise((r) => chrome.once('exit', r)), timer = setTimeout(() => chrome.kill(), 420000);
let seq = 0, buf = ''; const pending = new Map();
chrome.stdio[4].setEncoding('utf8').on('data', (s) => { const p = (buf + s).split('\0'); buf = p.pop(); for (const x of p) { const m = JSON.parse(x); pending.get(m.id)?.(m); pending.delete(m.id); } });
const call = (method, params = {}, sessionId) => new Promise((res, rej) => { const id = ++seq; pending.set(id, (m) => (m.error ? rej(Error(JSON.stringify(m.error))) : res(m.result))); chrome.stdio[3].write(JSON.stringify({ method, params, sessionId, id }) + '\0'); });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const src = (n) => readFileSync(new URL('../src/' + n + '.js', import.meta.url), 'utf8');
const LIBS = ['lib/util', 'lib/guard', 'lib/facts', 'lib/sites', 'lib/autofill', 'lib/apply', 'content/agent'].map(src).join('\n;');
/* __go: what the background answers to «may I press?»; __asked: every question of that kind */
const store = (extra) => `let __store={settings:{}};window.__go=true;window.__asked=[];window.__on=[];globalThis.browser=globalThis.chrome={runtime:{id:'fixture',getURL:()=>'',sendMessage:async m=>{if(m.type==='apply:permit'||m.type==='agent:permit'){__asked.push(m.kind||'');return {ok:true,go:__go}}return m.type==='fill:data'?{profile:{firstName:'Test',lastName:'User',email:'test@example.com'},answers:{},liExternal:true,...${JSON.stringify(extra)}}:{}},onMessage:{addListener(fn){__on.push(fn);window.handler=fn}}},storage:{local:{get:async k=>typeof k==='string'?{[k]:__store[k]}:{...__store},set:async o=>Object.assign(__store,o)},onChanged:{addListener(){}}}};`;
let failed = 0, n = 0; const T0 = Date.now(), ok = (name, cond, got) => { n++; if (process.env.TIMES) console.log(Math.round((Date.now() - T0) / 1000) + ' s'); if (cond) console.log('✔', name); else { failed++; console.log('✘', name, JSON.stringify(got)); } };
/* during(page) drives the page from outside while the scene runs: press(selector) is a real mouse press */
const scene = async (url, body, { extra = {}, during } = {}) => {
  const { targetId } = await call('Target.createTarget', { url: 'about:blank' });
  try {
    const { sessionId: sid } = await call('Target.attachToTarget', { targetId, flatten: true });
    const ev = async (expression) => (await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sid)).result?.value;
    const main = call('Runtime.evaluate', { expression: `(async(location)=>{${store(extra)}\n${LIBS}\n;window.sent=0;window.answer=(p,ms)=>Promise.race([p,new Promise(s=>setTimeout(()=>s({status:'waiting'}),ms))]);\n${body}})(new URL(${JSON.stringify(url)}))`, awaitPromise: true, returnByValue: true }, sid);
    const until = async (expr, ms = 25000) => { for (const t0 = Date.now(); Date.now() - t0 < ms;) { if (await ev(expr).catch(() => false)) return true; await wait(200); } return false; };
    const press = async (sel) => {
      const p = await ev(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return null;const r=e.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`); if (!p) return false;
      await call('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', clickCount: 1, ...p }, sid); await call('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, ...p }, sid); return true;
    };
    const side = during ? during({ ev, until, press }) : null;
    const r = await Promise.race([main, wait(75000).then(() => ({ late: true }))]); await side;
    if (r.late) return { late: true }; if (r.exceptionDetails) return { threw: String(r.exceptionDetails.exception?.description || r.exceptionDetails.text).slice(0, 400) };
    return r.result.value;
  } catch (e) { return { error: e.message }; } finally { await call('Target.closeTarget', { targetId }).catch(() => {}); }
};
const DONE = `document.querySelector('main').innerHTML='<h2>Your application has been submitted</h2>'`;
const oneClick = (label, dry, ms = 15000) => `document.body.innerHTML='<main><h1>Data Analyst</h1><p>Acme Foods</p><button id="first" type="button">${label}</button></main>';
  document.querySelector('#first').onclick=()=>{sent++;${DONE}};
  const r=await answer(HA.apply.run({job:{title:'Data Analyst',company:'Acme Foods'},taskId:'t',dryRun:${dry}}),${ms});return {sent,status:r.status,entry:!!r.entry,panel:!!document.querySelector('#ha-review')};`;
const form = (extra = '') => `document.body.innerHTML='<main><form action="/apply"><label>City<input name="city" value="Riyadh"></label>${extra}<button type="button" id="final">Submit application</button></form></main>';document.querySelector('#final').onclick=()=>{sent++;${DONE}};`;
const run = (dry = false, ms = 40000) => `const r=await answer(HA.apply.run({job:{title:'Data Analyst',company:'Acme Foods'},taskId:'t',dryRun:${dry}}),${ms});`;
const APP = 'https://www.bayt.com/application/';
const PANEL = `!!document.querySelector('#ha-review')`;
try {
  /* 1) a site whose first button sends at once */
  const sites = [['jadarat', 'https://jadarat.sa/JobDetails?JobId=1234', 'تقديم'], ['indeed', 'https://sa.indeed.com/viewjob?jk=1234567890abcdef', 'Apply now'], ['bayt', 'https://www.bayt.com/en/saudi-arabia/jobs/data-analyst-5123456/', 'Easy Apply'], ['naukrigulf', 'https://www.naukrigulf.com/test-jid-12345', 'Apply Now'], ['gulftalent', 'https://www.gulftalent.com/jobs/test-12345', 'Apply Now']];
  for (const [name, u, l] of sites) {
    const [sim, normal, yes] = await Promise.all([scene(u, oneClick(l, true)), scene(u, oneClick(l, false)), scene(u, oneClick(l, false, 45000), { during: async ({ until, press }) => { await until(PANEL); await press('#ha-rv-go'); } })]);
    ok(`${name}: a simulation never presses a first button that may send`, sim.sent === 0 && sim.status === 'dry_run' && sim.entry, sim);
    ok(`${name}: a normal run asks before it`, normal.sent === 0 && normal.panel, normal);
    ok(`${name}: sent once after he approves`, yes.sent === 1 && yes.status === 'submitted', yes);
  }
  /* 2) a plain «Continue» that sends */
  const cont = (dry) => `document.body.innerHTML='<main><form action="/apply"><label>City<input value="Riyadh"></label><p>By clicking Continue you submit your application.</p><button type="submit" id="final">Continue</button></form></main>';document.querySelector('form').onsubmit=e=>{e.preventDefault();sent++;${DONE}};${run(dry, 25000)}return {sent,status:r.status,panel:${PANEL}};`;
  const [c1, c2] = await Promise.all([scene(APP, cont(true)), scene(APP, cont(false))]);
  ok('«By clicking Continue you submit»: 0 sent in a simulation', c1.sent === 0 && c1.status === 'dry_run', c1);
  ok('«By clicking Continue you submit»: asks first in a normal run', c2.sent === 0 && c2.panel, c2);
  /* 3) the review panel */
  const fake = await scene(APP, form() + `const go=HA.apply.run({job:{title:'Data Analyst'},taskId:'t'});for(let i=0;i<80&&!document.querySelector('#ha-review');i++)await new Promise(r=>setTimeout(r,250));document.querySelector('#ha-rv-go').click();const r=await answer(go,9000);return {sent,status:r.status};`);
  ok('the page’s own script cannot press «قدّم الحين»', fake.sent === 0 && fake.status === 'waiting', fake);
  const changed = await scene(APP, form() + run(false, 30000) + `return {sent,status:r.status,panel:${PANEL}};`, { during: async ({ ev, until, press }) => { await until(PANEL); await press('#ha-rv-go'); await ev(`document.querySelector('[name=city]').value='Jeddah'`); } });
  ok('the form changed after he approved: he is asked again, nothing sent', changed.sent === 0 && changed.panel, changed);
  /* 4) stop */
  const stopped = await scene(APP, form() + run() + `await new Promise(r=>setTimeout(r,1500));return {sent,status:r.status,panel:${PANEL}};`, { during: async ({ ev, until }) => { await until(PANEL); await ev(`(window.__go=false,__on.forEach(f=>{try{f({type:'apply:stop'},{id:'fixture'},()=>{})}catch{}}))`); } });
  ok('stop while the panel is open: it closes and nothing is sent', stopped.sent === 0 && stopped.status === 'stopped' && !stopped.panel, stopped);
  const auto = await scene(APP, form() + run(false, 30000) + `return {sent,status:r.status};`, { extra: { autoSubmit: true, reviewSecs: 4 }, during: async ({ ev, until }) => { await until(PANEL); await ev('window.__go=false'); } });
  ok('stop during the automatic countdown (message lost): the last check still blocks the send', auto.sent === 0 && auto.status === 'stopped', auto);
  const autoOk = await scene(APP, form() + run(false, 30000) + `return {sent,status:r.status,asked:__asked};`, { extra: { autoSubmit: true, reviewSecs: 2 } });
  ok('automatic sending he switched on still works, once', autoOk.sent === 1 && autoOk.status === 'submitted' && autoOk.asked.includes('final'), autoOk);
  /* 5) already pressed, the page moved on */
  const again = await scene(APP, form() + `const r=await answer(HA.apply.run({job:{title:'Data Analyst'},taskId:'t',sent:true}),30000);return {sent,status:r.status,reason:r.reason};`);
  ok('after a send whose result was not seen: never pressed again, he is told', again.sent === 0 && again.reason === 'unconfirmed', again);
  const jobUrl = await scene('https://www.bayt.com/en/saudi-arabia/jobs/customer-success-manager-5123456/', `document.body.innerHTML='<main><h1>Customer Success Manager</h1><button id="first">Easy Apply</button></main>';document.querySelector('#first').onclick=()=>{sent++};const r=await answer(HA.apply.run({job:{title:'x'},taskId:'t',sent:true}),30000);return {sent,status:r.status,reason:r.reason};`);
  ok('a job address with «success» in it is no confirmation', jobUrl.sent === 0 && jobUrl.reason === 'unconfirmed', jobUrl);
  const page2 = await scene(APP, `document.body.innerHTML='<main><form action="/apply"><label>City<input name="city" value="Riyadh"></label><label>Street<input name="st" value="A"></label><button type="button" id="final">Submit application</button></form></main>';document.querySelector('#final').onclick=()=>{sent++;${DONE}};const r=await answer(HA.apply.run({job:{title:'x'},taskId:'t',sent:true}),30000);return {sent,status:r.status,warn:/ما شفنا تأكيد/.test(document.querySelector('#ha-review')?.textContent||'')};`);
  ok('the pressed button only led to another form page: goes on, warns and asks before sending', page2.sent === 0 && page2.status === 'waiting' && page2.warn, page2);
  const dialog = await scene('https://jadarat.sa/JobDetails?JobId=1234', `document.body.innerHTML='<main><h1>Data Analyst</h1><button id="first" type="button">تقديم</button></main>';document.querySelector('#first').onclick=()=>document.body.insertAdjacentHTML('beforeend','<div role="dialog"><p>هل توافق على التقديم؟</p><button id="yes" type="button">تأكيد</button></div>');document.addEventListener('click',e=>{if(e.target.id==='yes'){sent++;document.querySelector('[role=dialog]').remove();${DONE}}});const r=await answer(HA.apply.run({job:{title:'x'},taskId:'t'}),40000);return {sent,status:r.status,first:window.__first};`, { during: async ({ ev, until, press }) => { await until(PANEL); await press('#ha-rv-go'); await until(`!${PANEL}`); await until(PANEL); await ev('window.__first=sent'); await press('#ha-rv-go'); } });
  ok('Jadarat: its own confirmation window is reviewed too, then sent once', dialog.first === 0 && dialog.sent === 1 && dialog.status === 'submitted', dialog);
  const mute = await scene(APP, form() + run(false, 30000) + `return {sent,status:r.status};`, { during: async ({ ev, until, press }) => { await until(PANEL); await ev('window.__go=undefined'); await press('#ha-rv-go'); } });
  ok('no clear yes from the background = no press', mute.sent === 0 && mute.status === 'stopped', mute);
  /* the note drawn on two lines */
  const two = await Promise.all(['By clicking Continue<br>you submit your application', '<span style="display:block">بالضغط على متابعة</span>يتم إرسال الطلب'].map((h) => scene(APP, `document.body.innerHTML='<main><form action="/apply"><label>City<input value="Riyadh"></label><p>${h}</p><button type="submit">Continue</button></form></main>';document.querySelector('form').onsubmit=e=>{e.preventDefault();sent++;${DONE}};${run(true, 25000)}return {sent,status:r.status};`)));
  ok('the note on two lines: 0 sent in a simulation', two.every((x) => x.sent === 0 && x.status === 'dry_run'), two);
  /* automatic sending, two steps: the first button moves on, the last one gets no confirmation */
  const steps = await scene(APP, `document.body.innerHTML='<main><form action="/apply"><p id="s">Step one</p><label>City<input name="city" value="Riyadh"></label><button type="button" id="final">Continue</button><p id="note">By clicking Continue you submit your application</p></form></main>';let k=0;document.querySelector('#final').onclick=()=>{sent++;if(!k++){document.querySelector('#s').textContent='Step two';document.querySelector('#note').remove();document.querySelector('#final').textContent='Submit application'}else document.querySelector('form').insertAdjacentHTML('beforeend','<p class="error">Please try later</p>')};${run(false, 60000)}return {sent,status:r.status,reason:r.reason,after:!!r.after};`, { extra: { autoSubmit: true, reviewSecs: 1 } });
  ok('automatic sending: the last press without a confirmation is not taken for «only a step»', steps.sent === 2 && steps.reason === 'validation' && !steps.after, steps);
  /* words of thanks above a form that is still to be filled */
  const thanks = await scene('https://smartapply.indeed.com/beta/indeedapply/form/questions', `document.body.innerHTML='<form role="search"><input name="q"><button>Search</button></form><main><p>Thank you for applying to Acme. Please complete the questions below.</p></main>';setTimeout(()=>{document.querySelector('main').insertAdjacentHTML('beforeend','<form><label>City<input name="city" value="Riyadh"></label><label>Street<input name="st" value="A"></label><button type="button" id="final">Submit application</button></form>');document.querySelector('#final').onclick=()=>{sent++}},0);${run(true, 30000)}return {sent,status:r.status,reason:r.reason};`);
  ok('«Thank you for applying» above an open form is not a sent application; the search box is not the form', thanks.sent === 0 && thanks.status === 'dry_run', thanks);
  const late = await scene('https://smartapply.indeed.com/beta/indeedapply/form/questions', `document.body.innerHTML='<form role="search"><input name="q"><button>Search</button></form><main></main>';setTimeout(()=>{document.querySelector('main').innerHTML='<form><label>City<input name="city" value="Riyadh"></label><label>Street<input name="st" value="A"></label><button type="button">Submit application</button></form>'},2500);${run(true, 30000)}return {sent,status:r.status,reason:r.reason};`);
  ok('a form drawn late is found, not the search box in the header', late.status === 'dry_run', late);
  const bye = await scene('https://smartapply.indeed.com/beta/indeedapply/form/post-apply', `document.body.innerHTML='<form role="search"><input name="q"><button>Search</button></form><main><h1>Thank you for applying</h1></main>';const r=await answer(HA.apply.run({job:{title:'x'},taskId:'t',sent:true}),30000);return {sent,status:r.status};`);
  ok('a real thank-you page with only a search box is a confirmation', bye.status === 'submitted', bye);
  const spy = `window.__msg=[];{const o=chrome.runtime.sendMessage;chrome.runtime.sendMessage=(m)=>{__msg.push(m.type);return o(m)}}`, IND = 'https://smartapply.indeed.com/beta/indeedapply/form/questions';
  const survey = await scene(IND, spy + `document.body.innerHTML='<main><h1>Your application has been submitted</h1><form><label>City<input name="city" value="Riyadh"></label><label>Street<input name="st" value="A"></label><fieldset><legend>How did you like this process?</legend><label><input type="radio" name="q" required>Good</label><label><input type="radio" name="q" required>Bad</label></fieldset><button type="button">Submit feedback</button></form></main>';${run(false, 30000)}return {status:r.status,thanked:!!r.thanked,opened:__msg.includes('apply:opened')};`);
  ok('«submitted» with a survey under it is never taken for a form that only opened', !survey.opened && (survey.status === 'waiting' || survey.thanked), survey);
  const [mark, opened, once] = await Promise.all([
    scene(IND, spy + `document.body.innerHTML='<form><input name="what" placeholder="Job title"><input name="where" placeholder="City"><button>Find</button></form><main><h1>Thank you for applying</h1></main>';${run(false, 30000)}return {sent,status:r.status,opened:__msg.includes('apply:opened')};`),
    scene(IND, spy + form('<label>Street<input name="st" value="A"></label>') + `${run(true, 30000)}return {status:r.status,opened:__msg.includes('apply:opened')};`),
    scene(IND, `document.body.innerHTML='<main><p>We received your application was submitted by mail before</p><form><label>City<input name="city" value="Riyadh"></label><label>Street<input name="st" value="A"></label><button type="button" id="final">Submit application</button></form></main>';document.querySelector('#final').onclick=()=>{sent++};${run(false, 45000)}return {sent,status:r.status,reason:r.reason};`, { during: async ({ until, press }) => { await until(PANEL); await press('#ha-rv-go'); } })]);
  ok('a thank-you page with another two-field form never clears the «may have sent» mark', mark.sent === 0 && !mark.opened, mark);
  ok('an ordinary form that opened does clear it', opened.status === 'dry_run' && opened.opened, opened);
  ok('success words that were on the page before the press confirm nothing', once.sent === 1 && once.reason === 'unconfirmed', once);
  /* 6) the agent's hands */
  const hands = await scene('https://careers.example.invalid/apply', `document.body.innerHTML='<form><label>City<input value="Riyadh"></label><button id="f" type="submit">Submit application</button></form>';document.querySelector('form').onsubmit=e=>{e.preventDefault();sent++};
    const send=(type,action)=>new Promise(r=>{for(const f of __on)f({type,action},{id:'fixture'},r)}),e=(await send('agent:snapshot')).snap.elements.find(x=>/Submit/.test(x.label)),act=(o)=>send('agent:act',{index:e.i,expectedLabel:e.label,expectedKind:e.kind,...o});
    const out=[];for(const o of [{type:'select',value:'x'},{type:'check',checked:true},{type:'fill',value:'x'},{type:'click'}]){const r=await act(o);out.push([o.type,r.ok,sent])}
    __go=false;const late=await act({type:'click',confirmed:true}),n0=sent;__go=true;const yes=await act({type:'click',confirmed:true});return {out,late:late.ok,n0,yes:yes.ok,sent};`);
  ok('agent: select / check / fill / an unapproved click never press the final button', hands.out?.every((x) => x[1] === false && x[2] === 0), hands);
  ok('agent: stopped meanwhile = no press; approved = one', hands.late === false && hands.n0 === 0 && hands.yes === true && hands.sent === 1, hands);
  const note = await scene('https://careers.example.invalid/apply', `document.body.innerHTML='<form><label>City<input value="Riyadh"></label><p>By clicking Continue you submit your application</p><button type="submit">Continue</button></form>';const a=await new Promise(r=>{for(const f of __on)f({type:'agent:snapshot'},{id:'fixture'},r)});document.querySelector('p').remove();const b=await new Promise(r=>{for(const f of __on)f({type:'agent:snapshot'},{id:'fixture'},r)});const g=s=>s.snap.elements.find(x=>x.label==='Continue').act||null;return [g(a),g(b)];`);
  ok('agent: a «Continue» that sends is final, an ordinary one is not', note?.[0] === 'final' && note?.[1] === null, note);
  const kinds = await scene('https://sa.indeed.com/viewjob?jk=1', `const snap=()=>new Promise(r=>{for(const f of __on)f({type:'agent:snapshot'},{id:'fixture'},r)}),of=async(h,l)=>{document.body.innerHTML=h;const e=(await snap()).snap.elements.find(x=>x.label===l);return [e.act||null,!!e.entry].join()};
    return [await of('<main><button>Apply now</button></main>','Apply now'),await of('<main><button>قدّم الآن</button></main>','قدّم الآن'),await of('<div role="dialog"><p>Sure?</p><button>Apply now</button></div>','Apply now'),await of('<div class="popup-dialog" style="position:fixed"><p>Sure?</p><button>Apply now</button></div>','Apply now'),await of('<form><label>First name<input name="firstName"></label><label>Email<input type="email" name="email"></label><button type="button">Submit application</button></form>','Submit application')];`);
  ok('agent: a first «Apply» on the page is an entry; in a confirmation window or a form it is the last button', JSON.stringify(kinds) === '["final,true","final,true","final,false","final,false","final,false"]', kinds);
  const box = await scene('https://sa.indeed.com/x', `document.body.innerHTML='<form role="search"><label>What<input name="q"></label></form><form><label>First name<input name="firstName"></label><label>Email<input type="email" name="email"></label></form>';const s=(await new Promise(r=>{for(const f of __on)f({type:'agent:snapshot'},{id:'fixture'},r)})).snap.elements;return s.map(e=>e.label+!!e.appForm);`);
  ok('agent: the site search box is not an application form', JSON.stringify(box) === '["Whatfalse","First nametrue","Emailtrue"]', box);
  /* 7) self-heal of a list never presses a form button beside it */
  const heal = await scene('https://careers.example.invalid/apply', `document.body.innerHTML='<form><div><label for="s">Nationality</label><select id="s"><option value="">Select</option><option>Saudi</option><option>Other</option></select><button type="submit">Submit application</button></div></form>';document.querySelector('form').onsubmit=e=>{e.preventDefault();sent++};const s=document.querySelector('#s');s.onchange=()=>{s.value=''};
    await HA.autofill.fillIn(document,{profile:{},answers:{nationality:'Saudi|سعودي',custom:[]},cvText:''});return {sent};`);
  ok('a list that keeps resetting never leads to a press on the submit button', heal.sent === 0, heal);
  console.log(failed ? `${failed} FAILED` : `submit safety: ${n} passed`); if (failed) process.exitCode = 1;
} finally { clearTimeout(timer); await call('Browser.close').catch(() => {}); await gone; try { rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); } catch { /* */ } }
