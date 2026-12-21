// No page HTML, answers or profile data cross this boundary.
(function({HA,chrome}){
 let opening,release,pending=0;
 const url='models/index.html';
 async function open(){
   if(await chrome.offscreen.hasDocument())return;
   await chrome.offscreen.createDocument({url,reasons:['WORKERS'],justification:'Run packaged multilingual ONNX field classification locally.'});
 }
 const deny=/\b(?:password|pin|salary|bank|card|passport|id|otp|phone|birth|previous|prior|last|former|desired|preferred|expected|reference|relative|future|years?|address|country|date|degree|gpa|pay|age|visa|consent|agree|authorize|willing|relocate|how many)\b|سابق|راتب|رمز|التحقق|رقم|هويه|حساب|تاريخ|مكان الميلاد|الولاده|الجنسية|جنسيه|موافق|مطلوب|تفضل|عنوان|سنوات|معدل|دوله|جواز/i;
 const anchors={city:/\bcity\b|مدينه|مدينة/i,eduUni:/university|college|institution|جامع|كلي[هة]/i,eduMajor:/major|field of study|speciali[sz]ation|discipline|تخصص/i,curEmployer:/employer|company|organization|شرك|جهه|جهة/i,curTitle:/job title|position|role|مسمي|مسمى|منصب/i};
 async function match(labels){
   const result=labels.map(()=>null),items=[];
   for(const [i,s] of labels.entries()){
     if(typeof s!=='string'||s.length>96||!s.trim()||/[^\p{L}\p{M} *?؟:،,'.-]/u.test(s)||deny.test(HA.norm(s))||HA.guard.isAiTrap(s)||!Object.values(anchors).some(r=>r.test(s)))continue;
     items.push({i,s});if(items.length===12)break;
   }
   if(!items.length||!chrome?.offscreen?.hasDocument)return result;
   clearTimeout(release);pending++;
   try {
     await (opening ||= open().finally(()=>{opening=null}));
     const answer=await chrome.runtime.sendMessage({type:'mini:rank',labels:items.map(x=>x.s)});
     if(!answer?.rows)throw Error(answer?.error||'Model unavailable');
     answer.rows.forEach((row,j)=>{
       const {i,s}=items[j];
       if(row.score<0.68||row.margin<0.075||!anchors[row.key]?.test(s))return;
       if(row.key.startsWith('cur')&&!/current|present|حالي|الآن/i.test(s))return;
       result[i]=row;
     });return result;
   } finally {
     if(!--pending)release=setTimeout(()=>chrome.offscreen.closeDocument().catch(()=>{}),20000);
   }
 }
 /* once, after the update: what earlier versions left behind — the in-browser model (~460 MB in the browser cache), the OpenRouter / Ollama /
    desktop-app settings and keys. The person goes back to the built-in engine and picks Claude, ChatGPT or Gemini again if he wants. */
 const LEGACY_KEYS=['offline','offlineDevice','hybrid','openrouterKey','openrouterModel','ollamaModel','companionUrl','companionKey','companionModel','customUrl','customKey','customModel'];
 async function cleanup(){
   try {
     const ai=(await HA.store.get('settings',{})).ai||{};
     const OLD={claudeModel:'claude-sonnet-5-5',geminiModel:'gemini-3.8-flash',openaiModel:'gpt-5.6'};      // old defaults → «تلقائي»
     if(LEGACY_KEYS.some(k=>k in ai)||['openrouter','ollama','companion','custom'].includes(ai.provider)||Object.entries(OLD).some(([k,v])=>ai[k]===v))
       await HA.store.patch('settings',s=>{const a={...(s.ai||{})};for(const k of LEGACY_KEYS)delete a[k];for(const [k,v] of Object.entries(OLD))if(a[k]===v)a[k]='';if(['openrouter','ollama','companion','custom'].includes(a.provider)){a.provider='';a.enabled=false;}s.ai=a;return s;},{});
     if(globalThis.caches)await caches.delete('transformers-cache');
   } catch { /* next start tries again */ }
 }
 HA.semantic={match,cleanup};
 cleanup();
})(globalThis);
