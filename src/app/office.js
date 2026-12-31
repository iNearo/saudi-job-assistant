/* The jobs workspace is a view only. The engine still owns submission and preflight. */
(function (HA) {
  const { h, modal } = HA.ui;
  const button = (label, click, props = {}, icon) => h('button', { type: 'button', class: 'btn sm', onclick: click, ...props }, icon ? HA.icon(icon) : null, label);
  const field = (label, value) => h('div', { class: 'office-field' }, h('small', {}, label), value || 'غير مذكور');
  function select(id, opts, value, change) {
    const s = h('select', { id, 'aria-label': opts[0][1] }, opts.map(([v,t]) => h('option', { value:v, selected:v === value }, t)));
    s.onchange = () => change(s.value);
    return s;
  }
  function mode(j) {
    const text = HA.norm([j.workMode, j.workplaceType, j.location, j.title].filter(Boolean).join(' '));
    if (/\bhybrid\b|هجين/.test(text)) return 'hybrid';
    if (/\b(?:onsite|on.site)\b|حضوري|غير متاح عن بعد|not remote/.test(text)) return 'onsite';
    if (/\bremote\b|عن بعد/.test(text)) return 'remote';
    return '';
  }
  function create({ S, fits, MODES, STATUS_AR, nav, jobCard, drawBar }) {
    let active, tab = 0, inspect = false, location = '', work = '', match = '', latest = true;
    let context, cache = new Map(), inputs;
    const modeText = j => MODES.find(([id]) => id === mode(j))?.[1];
    function update(answers) {
      context = { cvText:S.cv?.text || '', profile:S.profile || {}, answers };
      const key = JSON.stringify([context.profile, answers]);
      if (!inputs || inputs.key !== key || inputs.text !== context.cvText || cache.size > 1500) cache.clear();
      inputs = { key, text:context.cvText };
    }
    function fit(j) {
      const text = j.description || j.snippet || '', old = cache.get(j.id);
      if (old?.text === text) return old.result;
      const result = HA.facts.fit(text, context);
      cache.set(j.id, { text, result });
      return result;
    }
    function status(j) {
      const f = fit(j);
      if (f.verdict === 'no') return ['no','شرط إلزامي غير مستوفى'];
      if (j.goalOk === false || j.locOk === false) return ['no','خارج هدفك أو موقعك'];
      if (f.skipped) return ['unknown','الوصف غير مكتمل'];
      if (!fits(j) || f.unknown.length) return ['unknown','يحتاج تأكيدك'];
      if (!f.have.length) return ['unknown','لا توجد أدلة كافية'];
      return ['ok','مطابقة مدعومة ببياناتك'];
    }
    function signal(j) {
      const [k,t] = status(j);
      return h('span', {class:'office-signal '+k}, t);
    }
    function include(j) {
      return (!location || j.location === location) && (!work || mode(j) === work) && (!match || status(j)[0] === match);
    }
    function filters(jobs, redraw) {
      const cities = [...new Set([...jobs.map(j=>j.location), location].filter(Boolean))].sort((a,b)=>String(a).localeCompare(String(b),'ar'));
      return h('div',{class:'office-filters'},
        select('deskCity',[['','كل المدن'], ...cities.map(x=>[x,x])],location,v=>{location=v;redraw();}),
        select('deskMode',[['','نمط العمل'],...MODES],work,v=>{work=v;redraw();}),
        select('deskMatch',[['','كل الفرص'],['ok','مطابقة مدعومة'],['unknown','تحتاج مراجعة'],['no','غير مطابقة']],match,v=>{match=v;redraw();}));
    }
    function evidence(j) {
      const f = fit(j), line = (label, values) => values.length ? field(label,values.join('، ')) : null;
      return h('div',{class:'office-evidence'},signal(j),
        !fits(j) && j.gateWhy ? field('الهدف والمكان',j.gateWhy) : null,
        line('مذكور في ملفك أو سيرتك',f.have), line('شروط غير مستوفاة',f.unmet.map(x=>x.why || x.t)),
        line('أسئلة تحتاج إجابتك',f.unknown.map(x=>x.q)), line('مهارات مفضلة',f.preferred.map(x=>x.t)),
        line('لم نجدها في بياناتك، وهذا لا يعني عدم امتلاكها',f.missing),
        f.skipped ? h('p',{class:'hint'},'ما عندنا وصف كافٍ لفحص الشروط. راجع الإعلان الأصلي.') : null);
    }
    function board(jobs, apps, redraw, list) {
      const before = list.querySelector('.office-list'), oldY = before?.scrollTop || 0;
      const oldDetail = list.querySelector('.office-detail')?.scrollTop || 0, previous = active;
      if (!jobs.some(j=>j.id===active)) { active=jobs[0].id; tab=0; inspect=false; }
      let index = jobs.findIndex(j=>j.id===active);
      const result = h('div',{class:'office-list'}), detail = h('article',{class:'office-detail','aria-label':'تفاصيل الوظيفة'});
      const root = h('section',{class:'office-board'},result,detail);
      const rail = h('div',{class:'office-rail'},h('b',{},`النتائج: ${jobs.length}`),button(latest?'الأحدث':'الأعلى تقييمًا',()=>{latest=!latest;redraw();},{class:'office-link'},'arrow-up-down'));
      let shown = 0;
      const rows = [];
      function fill(to) {
        for (;shown<Math.min(jobs.length,to);shown++) {
          const n=shown, j=jobs[n];
          const b=button(h('span',{},h('strong',{},j.title || 'وظيفة',j.status==='saved'?HA.icon('star'):null),
            h('small',{},[j.company,j.location].filter(Boolean).join(' · ')),signal(j)),()=>pick(n),
            {class:'desk-result','aria-current':String(n===index)});
          if (j.foundAt) b.append(h('time',{title:'وقت العثور على الوظيفة'},HA.ui.ago(j.foundAt)));
          rows.push(b); result.append(b);
        }
        if (shown < jobs.length) result.append(button('عرض المزيد',e=>{e.currentTarget.remove();fill(shown+80);},{class:'btn office-more'}));
      }
      function pick(n) {
        if (!root.isConnected || n<0 || n>=jobs.length) return;
        if (n>=shown) { result.querySelector('.office-more')?.remove(); fill(n+80); }
        rows[index].setAttribute('aria-current','false');
        index=n; active=jobs[n].id; tab=0; inspect=true;
        rows[n].setAttribute('aria-current','true'); render();
        if (window.matchMedia('(max-width:700px)').matches) root.scrollIntoView({block:'start'});
        else { const b=rows[n], y=b.offsetTop; if(y<result.scrollTop) result.scrollTop=y;
          if(y+b.offsetHeight>result.scrollTop+result.clientHeight) result.scrollTop=y+b.offsetHeight-result.clientHeight; }
      }
      function compare() {
        const j=jobs[index], other=jobs[index+1] || jobs[index-1];
        if (!other) return;
        const box=h('div',{class:'desk-compare'});
        const column=(item, n, top)=>h('section',{},top,h('p',{},item.company || 'الشركة غير مذكورة'),
          field('الموقع',item.location),field('نمط العمل',modeText(item)), field('الخبرة',item.years?`${item.years}+ سنة` : ''),
          field('المطابقة',signal(item)),field('المتطلبات', [...fit(item).unmet.map(x=>x.why||x.t),...fit(item).unknown.map(x=>x.q),...fit(item).have].filter(Boolean).join('، ') || (fit(item).skipped?'الوصف غير مكتمل':'لا توجد بيانات كافية')),
          button('عرض الوظيفة',()=>{ close(); pick(n); }));
        const left=column(j,index,h('b',{},j.title));
        const opts=jobs.map((x,i)=>[String(i),[x.title,x.company].join(' — ')]).filter(([i])=>+i!==index);
        const choose=select('compareJob',opts,String(jobs.indexOf(other)),v=>paint(+v));
        choose.setAttribute('aria-label','الوظيفة الثانية');
        function paint(n) { box.replaceChildren(left,column(jobs[n],n,choose)); }
        paint(jobs.indexOf(other));
        const close=modal('مقارنة وظيفتين',box);
      }
      function render() {
        root.classList.toggle('inspect',inspect);
        const j=jobs[index], app=apps[j.id], f=fit(j);
        const card=jobCard(j,app,redraw,drawBar,f.verdict==='no');
        const acts=card.querySelector('.acts'), selectBox=card.querySelector('.selcol'), meta=card.children[1];
        const back=button('النتائج',()=>{inspect=false;root.classList.remove('inspect');rows[index].focus();},{class:'office-back'},'arrow-right');
        const prev=button('السابقة',()=>pick(index-1),{class:'office-link',disabled:index===0},'arrow-right');
        const next=button('التالية',()=>pick(index+1),{class:'office-link',disabled:index===jobs.length-1},'arrow-left');
        const save=button(j.status==='saved'?'محفوظة':'حفظ',()=>card.querySelector('.job-save')?.click(),{'aria-pressed':String(j.status==='saved')},'star');
        const compareBtn=button('قارن',compare,{id:'deskCompare',disabled:jobs.length<2,title:jobs.length<2?'تحتاج وظيفتين في النتائج':'مقارنة وظيفتين'},'move-horizontal');
        const tabs=h('div',{class:'office-tabs'},['التفاصيل','مطابقة السيرة','إجاباتي'].map((label,i)=>button(label,()=>{tab=i;render();detail.querySelectorAll('.office-tabs button')[i].focus();},{'aria-pressed':String(tab===i)})));
        const info=h('div',{class:'office-copy'});
        if (tab===0) {
          info.append(h('h3',{},'وصف الوظيفة'),h('p',{dir:'auto',class:'office-text'},j.description || j.snippet || 'الوصف غير متوفر. افتح الإعلان للاطلاع عليه.'),signal(j));
          meta.querySelector('h3')?.remove(); meta.querySelector('.meta')?.remove();
          info.append(h('details',{class:'how'},h('summary',{},'تفاصيل التقييم والمصدر'),meta));
        } else if (tab===1) info.append(evidence(j));
        else {
          info.append(h('h3',{},'إجابات هذا الطلب'));
          if (app?.answers?.length) info.append(...app.answers.map(a=>field(a.q, String(a.a ?? ''))));
          else info.append(h('p',{class:'hint'},'ما فيه إجابات مسجّلة لهذا الطلب. تظهر هنا بعد تعبئة النموذج.'));
          if(app?.questions?.length)info.append(button('مراجعة الأسئلة',()=>nav('apps')));
          info.append(button('إجاباتي الجاهزة',()=>nav('settings/answers')));
        }
        const title=h('div',{class:'office-job-head'},h('div',{},h('h2',{},h('bdi',{},j.title)),h('p',{},j.company || 'الشركة غير مذكورة')),h('div',{class:'row'},compareBtn,save));
        const where=h('div',{class:'office-meta'},[j.location,modeText(j),app ? STATUS_AR[app.status] : '',j.years?`خبرة ${j.years}+ سنة`:''].filter(Boolean).join('　·　'));
        const foot=h('div',{class:'office-actions'},selectBox,acts);
        card.replaceChildren(h('div',{class:'office-step'},back,h('small',{},`الوظيفة ${index+1} من ${jobs.length}`),prev,next),title,where,tabs,info,foot);
        detail.replaceChildren(card); detail.scrollTop=0;
      }
      result.append(rail); fill(Math.max(80,index+1,Math.ceil(oldY/65)+30)); render();
      requestAnimationFrame(()=>{if(result.isConnected && active===previous) { result.scrollTop=oldY; detail.scrollTop=oldDetail; }});
      root.move=delta=>pick(index+delta);
      return root;
    }
    return { board, filters, update, fit, include, get filtered(){return Boolean(location || work || match);}, get latest(){return latest;}, reset(){location=work=match='';} };
  }
  window.addEventListener('keydown',e=>{
    if(!e.target?.closest || e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || e.target.closest('input,textarea,select,[contenteditable],.more') || document.querySelector('.modal-bg,#bellDrop:not([hidden]),.tour-card')) return;
    const board=document.querySelector('.office-board');
    if(e.key==='/' && document.querySelector('.jobs-toolbar-search input')){e.preventDefault();document.querySelector('.jobs-toolbar-search input').focus();}
    if(board && ['ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();board.move(e.key==='ArrowUp'?-1:1);}
  });
  HA.office={ create };
})(globalThis.HA);
