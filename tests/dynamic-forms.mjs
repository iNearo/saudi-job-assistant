import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {readFileSync} from 'node:fs';
import {setTimeout as sleep} from 'node:timers/promises';
import assert from 'node:assert/strict';
const profile=mkdtempSync(join(process.env.TMPDIR || tmpdir(),'taw21-'));
const chrome=spawn(process.env.CHROME_BIN || 'C:/Program Files/Google/Chrome/Application/chrome.exe',['--headless=new','--disable-background-networking','--no-first-run','--no-default-browser-check','--user-data-dir='+profile,'--remote-debugging-pipe','about:blank'],{stdio:['ignore','ignore','ignore','pipe','pipe']});
const done=new Promise(r=>chrome.once('exit',r));
let seq=0,buf='';const pending=new Map();
chrome.stdio[4].setEncoding('utf8').on('data',s=>{const parts=(buf+s).split('\0');buf=parts.pop();for(const p of parts){const m=JSON.parse(p);pending.get(m.id)?.(m);pending.delete(m.id)}});
function call(method,params={},sessionId){return new Promise((res,rej)=>{const id=++seq;pending.set(id,m=>m.error?rej(Error(JSON.stringify(m.error))):res(m.result));chrome.stdio[3].write(JSON.stringify({method,params,sessionId,id})+'\0')})}
const timer=setTimeout(()=>chrome.kill(),25000);
try {
 const {targetId}=await call('Target.createTarget',{url:'about:blank'});
 const {sessionId}=await call('Target.attachToTarget',{targetId,flatten:true});
 async function evaluate(expression){
   const {result,exceptionDetails}=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true},sessionId);
   assert(!exceptionDetails,result.description);return result.value;
 }
 const src=name=>readFileSync(new URL('../src/'+name+'.js',import.meta.url),'utf8');
 await evaluate([src('lib/util'),src('lib/guard'),src('lib/autofill'),`HA.ext={runtime:{id:'fixture',onMessage:{addListener(fn){window.handler=fn}}}};`,src('content/agent')].join('\n;'));
 const data=await evaluate(`(async()=>{
 const send=(type,action)=>new Promise(resolve=>handler({type,action},{id:'fixture'},resolve));
 const scan=async()=>{const res=await send('agent:snapshot');if(!res.ok)throw Error(res.err);return res.snap};
 document.body.innerHTML='<form aria-busy="true"><h2 aria-current="step">Education</h2><input required role="combobox" aria-label="Current city" aria-controls="cities"><div id="cities" role="listbox"></div><input type="radio" name="a" required aria-label="One"><input type="radio" name="a" required checked aria-label="Two"><button type="button">Review application</button></form><div role="listbox"><div role="option" id="wrong">Jeddah</div></div>';
 const form=document.querySelector('form'),city=form.querySelector('input');let wrong=0,chosen=0,clicked=0;
 document.querySelector('#wrong').onclick=()=>wrong++;
 const busy=(await scan()).busy;form.removeAttribute('aria-busy');
 city.oninput=()=>setTimeout(()=>{const list=document.querySelector('#cities');list.innerHTML='<div role="option">Riyadh</div><div role="option">Jeddah</div>';list.lastChild.onclick=()=>{chosen++;list.replaceChildren();city.setAttribute('aria-expanded','false');form.insertAdjacentHTML('beforeend','<input required aria-label="University name">')}},720);
 const s=await scan(),field=s.elements.find(e=>e.label==='Current city');
 const picked=await send('agent:act',{type:'select',index:field.i,value:'Jeddah',expectedLabel:field.label,expectedKind:'input'});
 const after=await scan();const next=after.elements.find(e=>e.label==='Review application');
 const btn=form.querySelector('button');btn.onclick=()=>clicked++;btn.innerText='Continue';
 const stale=await send('agent:act',{type:'click',index:next.i,expectedLabel:next.label,expectedKind:'button'});
 city.setAttribute('aria-invalid','true');const invalid=(await scan()).invalid;
 city.removeAttribute('aria-invalid');form.innerHTML='<fieldset><legend>Current employment</legend><input required aria-label="Job title" value="Analyst"></fieldset><button type="button">Next</button>';
 const step2=await scan(),next2=step2.elements.find(e=>e.label==='Next');
 let advanced=0;form.querySelector('button').onclick=()=>advanced++;
 setTimeout(()=>form.insertAdjacentHTML('beforeend','<input required aria-label="University name">'),80);
 await send('agent:act',{type:'click',index:next2.i,expectedLabel:next2.label,expectedKind:'button',checkReady:true});
 document.body.innerHTML='<main><h1>Laboratory Chemist</h1><p>Not currently accepting applications</p></main>';
 const closed=(await scan()).closed;
 document.body.innerHTML='<main><h1>Open vacancy</h1><p>Currently accepting applications</p><h2>Similar jobs</h2><p>Not currently accepting applications</p></main>';
 const unrelated=(await scan()).closed;
 return {closed,unrelated,advanced,section:step2.elements.find(e=>e.label==='Job title').section,busy,combo:field.combo,step:s.stepTitle,group:s.elements.find(e=>e.kind==='radio'&&!e.checked)?.groupAnswered,chosen,wrong,ok:picked.ok,newField:after.elements.some(e=>e.label==='University name'),clicked,stale:stale.ok,invalid};
 })()`);
 console.log(data);assert.deepEqual(data,{closed:true,unrelated:false,advanced:0,section:'Current employment',busy:true,combo:true,step:'Education',group:true,chosen:1,wrong:0,ok:true,newField:true,clicked:0,stale:false,invalid:true});
} finally {await call('Browser.close');await done;clearTimeout(timer);rmSync(profile,{recursive:true,force:true,maxRetries:5})}
