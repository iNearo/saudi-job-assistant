import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {readFileSync} from 'node:fs';
import {setTimeout as sleep} from 'node:timers/promises';
import assert from 'node:assert/strict';
const profile=mkdtempSync(join(process.env.TMPDIR || tmpdir(),'taw21-'));
const chrome=spawn(process.env.CHROME_BIN || 'C:/Program Files/Google/Chrome/Application/chrome.exe',['--headless=new','--host-resolver-rules=MAP * ~NOTFOUND','--disable-background-networking','--no-first-run','--no-default-browser-check','--user-data-dir='+profile,'--enable-unsafe-extension-debugging','--remote-debugging-pipe','about:blank'],{stdio:['ignore','ignore','ignore','pipe','pipe']});
const done=new Promise(r=>chrome.once('exit',r));
let seq=0,buf='';const pending=new Map();
chrome.stdio[4].setEncoding('utf8').on('data',s=>{const parts=(buf+s).split('\0');buf=parts.pop();for(const p of parts){const m=JSON.parse(p);pending.get(m.id)?.(m);pending.delete(m.id)}});
function call(method,params={},sessionId){return new Promise((res,rej)=>{const id=++seq;pending.set(id,m=>m.error?rej(Error(JSON.stringify(m.error))):res(m.result));chrome.stdio[3].write(JSON.stringify({method,params,sessionId,id})+'\0')})}
const timer=setTimeout(()=>chrome.kill(),180000);
const {fileURLToPath}=await import('node:url');
try {
 const {id}=await call('Extensions.loadUnpacked',{path:process.argv[2]||fileURLToPath(new URL('../dist',import.meta.url))});
 await call('Target.createTarget',{url:`chrome-extension://${id}/app/index.html`});await sleep(1800);
 const sw=(await call('Target.getTargets')).targetInfos.find(t=>t.type==='service_worker'&&t.url.includes(id));assert(sw);
 const {sessionId}=await call('Target.attachToTarget',{targetId:sw.targetId,flatten:true});
 const {result,exceptionDetails}=await call('Runtime.evaluate',{expression:`(async()=>{
  const t=performance.now();
  const choice=await HA.semantic.plan({kind:'field',label:'In which municipality do you reside?'});
  const cold=Math.round(performance.now()-t);
  await HA.store.set('profile',{city:'Jeddah'});
  const run={trust:{test:{level:'trusted'}},history:[]};
  const evaluate=e=>HA.agent.decide(run,{host:'test',elements:[{i:1,...e}]});
  const field=await evaluate({kind:'input',label:'In which municipality do you reside?',required:true});
  const link=await evaluate({kind:'link',label:'Begin your application',entryTarget:1});
  const arabic=await HA.semantic.plan({kind:'field',label:'ما اسم الجامعة التي درست فيها؟'});
  const unsupported=await HA.semantic.plan({kind:'field',label:'Expected salary'});
  await HA.store.set('settings',{ai:{hybrid:false}});
  const disabled=await evaluate({kind:'input',label:'In which municipality do you reside?',required:true});
  return {choice,cold,field,link,arabic,unsupported,disabled:disabled.type,total:Math.round(performance.now()-t)};
 })()`,awaitPromise:true,returnByValue:true},sessionId);
 if(exceptionDetails)throw Error(exceptionDetails.exception?.description||exceptionDetails.text);
 console.log(result.value);
 assert.equal(result.value.choice,'A');assert.equal(result.value.field.value,'Jeddah');assert.equal(result.value.link.localStart,true);
 assert.equal(result.value.arabic,'B');assert.equal(result.value.unsupported,'X');assert.equal(result.value.disabled,'need_user');
} finally {await call('Browser.close');await done;clearTimeout(timer);rmSync(profile,{recursive:true,force:true,maxRetries:5})}
