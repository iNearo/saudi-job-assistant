import {env,pipeline} from './runtime/transformers.min.js';
const base=new URL('./',import.meta.url).href;
env.allowRemoteModels=false;
env.allowLocalModels=true;
env.localModelPath=base;
env.useBrowserCache=false;
Object.assign(env.backends.onnx.wasm,{wasmPaths:base+'runtime/',numThreads:1,proxy:false});
const groups={
 eduUni:['Name of the university you attended','Graduation university or college','اسم الجامعة التي تخرجت منها'],
 eduMajor:['Academic major or field of study','What did you study at university','التخصص العلمي في الجامعة'],
 city:['Your current city of residence','City where you live now','في أي مدينة تسكن حاليا'],
 curEmployer:['Company you currently work for','Current employer name','اسم الجهة التي تعمل لديها حاليا'],
 curTitle:['Current job title','What is your current position','ما مسماك الوظيفي الحالي'],
 reject:['Preferred work location','Home address','Previous employment history','Graduation year','Degree level','Years of experience','Country of residence','المؤهل العلمي','الراتب المطلوب']
};
const examples=Object.entries(groups).flatMap(([key,items])=>items.map(text=>({key,text})));
let model,queue=Promise.resolve();
async function load(){
 const encoder=await pipeline('feature-extraction','mini',{dtype:'q8',device:'wasm',local_files_only:true});
 const embed=async texts=>(await encoder(texts,{pooling:'mean',normalize:true})).tolist();
 const refs=await embed(examples.map(x=>x.text));
 return {embed,refs};
}
async function classify(labels){
 const {embed,refs}=await(model ||= load());
 const vectors=await embed(labels);
 return vectors.map(v=>{
  const scores={};
  refs.forEach((ref,i)=>{const k=examples[i].key; scores[k]=Math.max(scores[k]||0,ref.reduce((s,x,j)=>s+x*v[j],0));});
  const [[key,score],[,second]]=Object.entries(scores).sort((a,b)=>b[1]-a[1]);
  return {key,score:+score.toFixed(3),margin:+(score-second).toFixed(3)};
 });
}
chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
 if(sender.id!==chrome.runtime.id || sender.tab || msg?.type!=='mini:rank') return false;
 const {labels}=msg;
 if(!Array.isArray(labels)||!labels.length||labels.length>12||!labels.every(x=>typeof x==='string'&&x.length<=96))return false;
 queue=queue.then(()=>classify(labels)).then(rows=>reply({rows})).catch(e=>{model=null;reply({error:String(e.message).slice(0,260)})});
 return true;
});
