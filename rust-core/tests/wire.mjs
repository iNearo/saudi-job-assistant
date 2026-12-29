import {spawnSync} from 'node:child_process';
import {copyFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
const dir=mkdtempSync(join(process.env.TMPDIR,'wire-'));
const bin=join(dir,'tawzeef-core.exe'), origin='chrome-extension://'+'a'.repeat(32)+'/';
try {
copyFileSync(join(process.env.LOCALAPPDATA,'TawzeefToolchain','target','release','tawzeef-core.exe'),bin);
writeFileSync(join(dir,'com.inearo.tawzeef.json'),JSON.stringify({name:'com.inearo.tawzeef',allowed_origins:[origin]}));
function request(q,who=origin){const body=Buffer.from(JSON.stringify({v:1,...q}));const h=Buffer.alloc(4);h.writeUInt32LE(body.length);const r=spawnSync(bin,[who],{input:Buffer.concat([h,body]),timeout:5000});if(r.error) throw r.error;if(who!==origin){assert.notEqual(r.status,0);assert.equal(r.stdout.length,0);return;}assert.equal(r.status,0,r.stderr.toString());assert.equal(r.stdout.readUInt32LE(),r.stdout.length-4);return JSON.parse(r.stdout.subarray(4))}
request({op:'ping'},origin.replace('aaa','bbb'));assert.equal(request({op:'ping'}).ok,true);
const data={apps:{example:{title:'مدير'}},roles:{},companySites:{}};assert.equal(request({op:'save',data}).ok,true);assert.deepEqual(request({op:'load'}).data,data);assert.equal(request({op:'guard',dry:true,final:true}).allow,false);assert.equal(request({op:'dedupe',previousAt:1,now:2,days:30}).blocked,true);assert.deepEqual(request({op:'analyze',text:'SQL 2022',kind:'cv'}).years,[2022]);assert.match(request({op:'ats',text:'<b> مدير'}).html,/&lt;b&gt; مدير/);console.log('Wire: all seven operations OK; unrelated origin rejected');
} finally {rmSync(dir,{recursive:true,force:true})}
