(function(root){
  'use strict';
  const {t,tr,node,button,field,mountReport}=root.TADialogueReport;
  const ui=()=>root.TAUI,store=()=>root.TAStore;
  const sameId=(a,b)=>store().sameId(a,b);
  const casesFor=bookId=>ui().state.lib.dialogueTests.filter(row=>sameId(row.bookId,bookId));
  const pending=op=>!op.applied && !op.rejected;
  const bookEdit=op=>['set','add-entry','delete-entry'].includes(op?.kind) && Array.isArray(op.path) && op.path.length===1 && op.path[0]==='worldBooks';
  function planBooks(plan) {
    if(!['edit','pair-review'].includes(plan?.task) || !Array.isArray(plan.operations))return [];
    return [...new Map(plan.operations.filter(op=>bookEdit(op) && pending(op)).map(op=>[store().idKey(op.id),op.id])).values()];
  }
  function planLabel(plan) {
    const time=new Date(plan.createdAt).toLocaleString(document.documentElement.lang);
    return t('revision',{name:[plan.request || plan.result?.summary,time].filter(Boolean).join(' · ')});
  }
  function snapshotLabel(row) {
    const when=new Date(row.time).toLocaleString(document.documentElement.lang);
    return t('snapshot',{name:[row.label || tr(row.reason),when,'#'+row.seq].join(' · ')});
  }
  function proposedVersions(book,plan) {
    const chosen=plan.operations.filter(op=>pending(op) && op.selected!==false);
    if(!chosen.some(op=>bookEdit(op) && sameId(op.id,book.id)))throw Error('dialogue.chooseEdits');
    const {next}=root.TAHistory.preview(plan,chosen.map(op=>op.key));
    return {before:{book,label:t('current')},after:{book:store().byId(next.worldBooks,book.id),label:planLabel(plan)}};
  }
  function liveBook(bookId) {
    const book=store().byId(ui().state.lib.worldBooks,bookId);
    if(!book)throw Error('dialogue.sourceGone');
    return book;
  }
  const info=(error)=>ui().toast(tr(error.message),{kind:'error'});
  function expectPicker(host,book,draft,changed) {
    const summary=node('summary'),search=node('input'),list=node('div',null,'dialogue-expect-list'),pager=node('nav');
    search.type='search';search.dataset.dialogueSearch='';
    host.append(summary,field(tr('按名称或正文查找'),search),list,pager);
    let show,available=[];
    const expected=new Map();
    function heading(){summary.textContent=t('expect')+' · '+draft.expectations.length;}
    const filter=()=>{
      const query=search.value.trim().toLocaleLowerCase();
      show(available.filter(item=>!query || [item.name,item.id,item.content].some(value=>String(value??'').toLocaleLowerCase().includes(query))),true);
    };
    function refresh() {
      heading();
      if(!host.open)return;
      expected.clear();
      for(const row of draft.expectations)expected.set(String(row.id),row);
      const present=new Set(book.entries.map(entry=>String(entry.id)));
      available=book.entries.map(entry=>({id:entry.id,name:entry.comment || String(entry.id),content:entry.content}));
      for(const row of draft.expectations)if(!present.has(String(row.id)))available.push({...row,missing:true});
      if(!show){
        show=root.TACollectionControls.mountGalleryPager(pager,{},entries=>{
          list.replaceChildren(...entries.map(row=>{
            const select=node('select'),key=String(row.id);
            select.dataset.dialogueExpect=key;
            for(const choice of ['either','on','off'])select.add(new Option(t(choice),choice));
            select.value=expected.has(key)?expected.get(key).active?'on':'off':'either';
            select.onchange=()=>{
              if(select.value==='either')expected.delete(key);
              else expected.set(key,{id:row.id,name:row.name,active:select.value==='on'});
              draft.expectations=[...expected.values()];heading();changed();
            };
            return field(row.name+' (#'+row.id+')'+(row.missing?' · '+t('missing'):''),select);
          }));
        });
        pager.setAttribute('aria-label',t('expect'));
      }
      filter();
    }
    search.oninput=filter;host.ontoggle=refresh;heading();
    return refresh;
  }
  function caseDefaults(book) {
    return {dialogue:'',budget:book.stBookFields?.token_budget ?? 2048,
      scanDepth:book.stBookFields?.scan_depth ?? 2,recursion:!!book.stBookFields?.recursive_scanning};
  }
  function changedCase(book,draft,values) {
    const original=draft.original || {...(draft.defaults ?? caseDefaults(book)),name:'',expectations:[]};
    return Object.entries(values).some(([key,value])=>key==='expectations'?!store().sameValue(original[key],value):
      !Object.is(key==='name'?original.name.trim():original[key],value));
  }
  function mount(book,head,body,controls,state) {
    const draft=state.caseEditor ??= {id:'',name:'',expectations:[],original:null,defaults:caseDefaults(book)};
    const pick=node('select'),name=node('input'),source=node('select');
    pick.dataset.dialogueCase='';name.dataset.dialogueName='';source.dataset.dialogueSource='';
    name.value=draft.name;
    head.className='dialogue-case-head';
    head.append(field(t('cases'),pick),field(t('name'),name));
    const expectations=node('details',null,'dialogue-expect'),actions=node('div',null,'ctx-controls');
    const save=button(t('save'),()=>saveCase().catch(info)),del=button(tr('删除'),()=>{
      const item=store().byId(casesFor(book.id),draft.id);
      if(item)root.TAIntegrityPanel.remove('dialogueTests',item);
    });
    save.dataset.dialogueSave='';del.dataset.dialogueDelete='';
    const one=button(t('run'),()=>run(false),true),all=button(t('runAll'),()=>run(true));
    one.dataset.dialogueRun='';all.dataset.dialogueRunAll='';
    actions.append(one,all,save,del);
    const results=node('div',null,'dialogue-results');results.dataset.dialogueReport='';
    const report=mountReport(results);
    const storyNote=node('small',tr('storyTurn.caseEdits'),'help');
    body.append(expectations,field(t('source'),source),storyNote,actions,results);
    function refreshSaveLabel(){
      storyNote.hidden=!draft.original?.storyScene;
      save.textContent=(!storyNote.hidden && controls.read().dialogue!==draft.original.dialogue)?tr('storyTurn.saveCopy'):t('save');
    }
    const invalidate=()=>{refreshSaveLabel();report.clear();};
    const changed=()=>{controls.changed();invalidate();};
    const refreshExpect=expectPicker(expectations,book,draft,changed);
    function options() {
      const rows=casesFor(book.id);
      pick.replaceChildren(new Option(t('new'),''));
      const seen=new Set(),duplicates=new Set();
      for(const row of rows){if(seen.has(row.name))duplicates.add(row.name);seen.add(row.name);}
      for(const row of rows)pick.add(new Option(row.name+(duplicates.has(row.name)?' (#'+row.id+')':''),String(row.id)));
      pick.value=String(draft.id);
      del.disabled=!store().byId(rows,draft.id);all.disabled=!rows.length;
    }
    function value() {
      return {...controls.read(),name:name.value.trim(),expectations:draft.expectations};
    }
    function use(item) {
      Object.assign(draft,{id:item?.id ?? '',name:item?.name ?? '',expectations:structuredClone(item?.expectations || []),
        original:item ? structuredClone(item) : null,defaults:caseDefaults(book)});
      name.value=draft.name;controls.write(item || draft.defaults);options();refreshExpect();changed();
    }
    function dirty() {
      return changedCase(book,draft,value());
    }
    async function selectCase(id) {
      if(sameId(draft.id,id) && draft.original)return true;
      if(dirty() && await ui().ask({title:t('discard'),actions:[{id:'cancel',label:tr('取消')},{id:'switch',label:t('switch')}]})!=='switch')return false;
      if(!head.isConnected)return false;
      const item=store().byId(casesFor(book.id),id);
      if(id!=='' && !item){info(new Error('dialogue.caseGone'));return false;}
      use(item);
      return true;
    }
    pick.onchange=()=>{
      const selected=pick.value;pick.value=String(draft.id);
      void selectCase(selected).catch(info);
    };
    name.oninput=()=>{draft.name=name.value;changed();};
    function checked(saving) {
      const item={...value(),id:draft.id===''?'preview':draft.id,bookId:book.id};
      if(draft.original?.storyScene && draft.original.dialogue===item.dialogue)item.storyScene=draft.original.storyScene;
      if(!item.dialogue.trim() || (saving && !item.name))throw Error(saving?'dialogue.form':'dialogue.sample');
      if(!Number.isSafeInteger(item.budget) || item.budget<0 || !Number.isSafeInteger(item.scanDepth) ||
        item.scanDepth<0 || item.scanDepth>1000)throw Error('dialogue.settings');
      return item;
    }
    async function saveCase() {
      const item=checked(true),lib=ui().state.lib,rows=lib.dialogueTests;
      liveBook(book.id);
      const existing=store().byId(rows,draft.id);
      if(draft.original && (!existing || !root.NIJANAI.same(existing,draft.original)))throw Error('资料库已变化，请重新打开。');
      const original=draft.original,oldId=draft.id;
      const replacing=!!existing && (!existing.storyScene || !!item.storyScene);
      const saved=replacing?{...existing,...item,id:existing.id}:{...item,id:store().uid('case')};
      const dialogueTests=replacing?rows.map(row=>row===existing?saved:row):[...rows,saved];
      await ui().commitLibrary({...lib,dialogueTests},[],false,null,
        replacing?{scopes:[['dialogueTests',saved.id]]}:{});
      if(draft.original===original && draft.id===oldId){
        if(head.isConnected && !changedCase(book,{original:saved},value()))use(saved);
        else{draft.id=saved.id;draft.original=structuredClone(saved);controls.changed();}
      }
      ui().toast(t('saved',{name:saved.name}),{kind:'success'});
    }
    let loading=0;
    async function sources() {
      const serial=++loading;
      let snapshots=[];
      try {
        if(root.TALibraryDB?.database())snapshots=(await root.TAHistory.inventory('worldBooks',book.id)).rows;
      } catch(error){if(serial===loading && head.isConnected)info(error);return;}
      if(serial!==loading || !head.isConnected)return;
      const selected=state.testComparison || '';
      const choices=[new Option(t('current'),'')];
      for(const row of snapshots)choices.push(new Option(snapshotLabel(row),'snapshot:'+row.seq));
      for(const plan of root.NIJANStudio.worldTestPlans(book.id))choices.push(new Option(planLabel(plan),'plan:'+plan.id));
      if(selected && !choices.some(option=>option.value===selected))choices.push(new Option(t('sourceGone'),selected));
      if(choices.length!==source.options.length ||
        choices.some((option,i)=>source.options[i].value!==option.value || source.options[i].text!==option.text)){
        source.replaceChildren(...choices);source.value=selected;
      }
    }
    source.add(new Option(t('current'),''));
    if(state.testComparison)source.add(new Option(t('loadingSource'),state.testComparison,false,true));
    source.onfocus=sources;
    source.onchange=()=>{state.testComparison=source.value;report.clear();};
    async function versions() {
      const selected=state.testComparison,current=liveBook(book.id);
      if(!selected)return {after:{label:t('current'),book:current}};
      if(selected.startsWith('snapshot:')){
        const row=await root.TAHistory.get(Number(selected.slice(9)));
        if(row?.kind==='worldBooks' && sameId(row.id,book.id) && sameId(row.value?.id,book.id)){
          return {before:{label:snapshotLabel(row),book:row.value,seq:row.seq},after:{label:t('current'),book:liveBook(book.id)}};
        }
      }else{
        const plan=root.NIJANStudio.worldTestPlans(book.id).find(p=>p.id===selected.slice(5));
        if(plan)return proposedVersions(current,plan);
      }
      void sources();
      throw Error('dialogue.sourceGone');
    }
    function run(batch) {
      try {void report.run(batch?casesFor(book.id):[checked(false)],versions);}
      catch(error){report.clear();info(error);}
    }
    const latest=store().byId(casesFor(book.id),draft.id);
    if(draft.original && !root.NIJANAI.same(draft.original,latest)){
      if(!dirty())use(latest);
      else if(!latest){draft.id='';draft.original=null;}
    }
    options();controls.changed();refreshSaveLabel();
    return {open:sources,invalidate,entries:refreshExpect,selectCase};
  }
  async function openCase(bookId,caseId) {
    if(!store().byId(casesFor(bookId),caseId)){info(new Error('dialogue.caseGone'));return false;}
    if(ui().state.route!=='lore' || !sameId(ui().state.sel.book,bookId)){
      if(!await root.TASearch.open({kind:'book',id:bookId,field:'name',selectOnly:true}))return false;
    }
    return root.TAContextPanel.selectDialogueCase(bookId,caseId);
  }
  function mountImpactCases(container,{bookId,caseIds,baselineLibrary,candidateLibrary,checkCurrent,snapshotSeq}) {
    if(!caseIds.length)return {dispose(){}};
    const host=node('div',null,'dialogue-results'),report=mountReport(host,checkCurrent);
    const run=button(t('runAffected',{count:caseIds.length}),runAffected);
    run.dataset.dialogueRunAffected='';host.dataset.dialogueImpactReport='';
    container.append(run,host);
    async function runAffected() {
      if(run.disabled)return;
      run.disabled=true;
      try {
        if(checkCurrent && !await checkCurrent())throw Error('dialogue.reportStale');
        if(!run.isConnected)return;
        const baseline=baselineLibrary || ui().state.lib;
        const ids=new Set(caseIds.map(String));
        const cases=baseline.dialogueTests.filter(row=>sameId(row.bookId,bookId) && ids.has(String(row.id)));
        if(cases.length!==ids.size)throw Error('dialogue.caseGone');
        await report.run(cases,()=>{
          const book=store().byId(baseline.worldBooks,bookId);
          if(!book)throw Error('dialogue.sourceGone');
          const current={label:t('current'),book};
          if(!candidateLibrary)return {after:current};
          const proposed=store().byId(candidateLibrary.worldBooks,bookId);
          if(!proposed)throw Error('dialogue.sourceGone');
          return {before:current,after:{label:t('proposed'),book:proposed,seq:snapshotSeq}};
        });
      }catch(error){
        report.clear();
        const notice=node('p',tr(error.message),'help');notice.setAttribute('role','alert');host.append(notice);
      }finally{run.disabled=false;}
    }
    return {dispose(){report.clear();run.remove();host.remove();}};
  }
  function mountCandidate(anchor,id,getPlan,options={}) {
    const details=node('details',null,'dialogue-proposal'),host=node('div');
    details.dataset.dialogueProposal=String(id);details.dataset.noTranslate='';
    details.append(node('summary',t('beforeApply')),host);
    anchor.before(details);
    const report=mountReport(host);
    function refresh(){
      report.clear();
      if(!details.open)return;
      const cases=casesFor(id);
      if(cases.length){
        void report.run(cases,()=>{
          const plan=getPlan();
          if(!plan)throw Error('dialogue.chooseEdits');
          return proposedVersions(liveBook(id),plan);
        });
        return;
      }
      host.append(node('p',t('noCases'),'help'),button(t('openBook'),async()=>{
        options.close?.();
        await root.TASearch.open({kind:'book',id,field:'name',selectOnly:true});
        const target=document.querySelector('details[data-context="trigger"]');
        if(target){target.open=true;target.querySelector('summary').focus();target.scrollIntoView({block:'start'});}
      }));
    }
    details.ontoggle=()=>{
      if(details.isConnected){options.toggled?.(details.open);refresh();}
    };
    details.open=!!options.open;
    return refresh;
  }
  function mountProposal(parent,plan) {
    const anchor=parent.querySelector('[data-apply]').parentElement;
    const mounts=planBooks(plan).map(id=>mountCandidate(anchor,id,()=>plan));
    return ()=>{for(const refresh of mounts)refresh();};
  }
  root.TADialogueTestPanel={mount,mountProposal,mountCandidate,planBooks,openCase,mountImpactCases,changedCase};
})(globalThis);
