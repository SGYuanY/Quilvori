(function(root){
  'use strict';
  if(!root.document?.createElement)return;
  const ui=()=>root.TAUI,lib=()=>ui().state.lib,core=()=>root.TAEditorCopilot;
  const tr=(key,vars)=>ui().t(key,vars), esc=value=>ui().esc(value), label=key=>esc(tr(key));
  const byId=(rows,id)=>root.TAStore.byId(rows,id);
  const same=(a,b)=>a==null && b==null || root.TAStore.sameId(a,b);
  const modes={auto:'自动（8 万字内全发）',full:'尽量发送全书',selected:'手动挑选参考条目'};
  const phases={waiting:'等待接口响应',receiving:'正在接收接口数据',reasoning:'正在接收推理',writing:'正在接收正文'};
  const triggerSelector='[data-act="editor-copilot"]';
  let drawer,session,opener,observer,scopeFrame;
  const identity=()=>root.TALibraryDB?.identity?.() ?? root.TAStore.legacyIdentity?.();
  const current=s=>!!s && s===session && s.libraryIdentity===identity();
  const get=selector=>drawer?.querySelector(selector);
  const author=text=>'<span data-no-translate>'+esc(text)+'</span>';
  function button(key,attr,cls='btn btn-small'){
    return '<button type="button" class="'+cls+'" '+attr+'>'+label(key)+'</button>';
  }
  const sparkleIcon='<svg class="qv-copilot-icon" viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 2.2l1.85 4.95L16.8 9l-4.95 1.85L10 15.8l-1.85-4.95L3.2 9l4.95-1.85L10 2.2z"/><path d="M16 14l.65 1.75L18.4 16.4l-1.75.65L16 18.8l-.65-1.75-1.75-.65 1.75-.65L16 14z"/></svg>';
  function mount(host,compact=false){
    const el=document.createElement('button');
    el.type='button';el.className=compact?'btn btn-small qv-copilot-trigger':'btn qv-copilot-trigger';el.dataset.act='editor-copilot';
    el.innerHTML=sparkleIcon+'<span>'+label('AI 写作助手')+'</span>';el.setAttribute('aria-controls','editor-copilot');
    el.setAttribute('aria-expanded',String(!!drawer));
    el.onclick=()=>open(el);host.append(el);
    return el;
  }
  function binding(){
    const state=ui().state;
    if(state.missingAttachment || !document.querySelector('#stage '+triggerSelector))return null;
    if(state.route==='characters' && state.cardView!=='gallery'){
      const card=byId(lib().characters,state.sel.character);
      if(card)return {page:'character',id:card.id,entryId:null,peer:byId(lib().worldBooks,card.embeddedBookId ?? card.source?.embeddedBookId)?.id ?? null};
    }
    if(state.route==='lore'){
      const book=byId(lib().worldBooks,state.sel.book);
      if(book){
        const readers=root.TAWorkRelations.readers(lib(),book.id);
        return {page:'world',id:book.id,entryId:byId(book.entries,state.sel.entry)?.id ?? null,
          peer:(byId(readers,state.sel.character) || readers[0])?.id ?? null};
      }
    }
    return null;
  }
  function create(b){
    return {libraryIdentity:identity(),page:b.page,id:b.id,entryId:b.entryId,peer:b.peer,manual:false,mode:'auto',selectedIds:[],
      cardFields:core().defaults(ui().state.openFold?.char),bookRange:b.page==='character'?'none':b.entryId==null?'book':'current',
      instruction:'',followup:'',plan:null,confirmation:null,receipt:null,controller:null,saving:false,unchecked:new Set(),live:null,error:''};
  }
  function invalidate(s){
    s.controller?.abort();s.controller=null;s.plan=null;s.revision=null;s.confirmation=null;s.followup='';s.live=null;s.error='';s.unchecked.clear();
  }
  function reset(){
    if(session)invalidate(session);
    session=null;
    sync();
  }
  function sync(){
    if(!drawer)return;
    const b=binding();
    if(!b){close(false);return;}
    if(!current(session) || b.page!==session.page || !same(b.id,session.id)){
      if(session)invalidate(session);
      session=create(b);
    }else{
      const s=session, entriesChanged=!same(b.entryId,s.entryId);
      if(s.peer!=null && !byId(s.page==='world'?lib().characters:lib().worldBooks,s.peer))s.manual=false;
      const peerChanged=!s.manual && !same(s.peer,b.peer);
      if(peerChanged || entriesChanged && !s.refreshing)invalidate(s);
      if(peerChanged){s.peer=b.peer;s.selectedIds=[];}
      s.entryId=b.entryId;
      if(s.page==='world' && s.entryId==null)s.bookRange='book';
    }
    render();
  }
  function selection(s){
    const cardPage=s.page==='character';
    return {...s,cardId:cardPage?s.id:s.peer,bookId:cardPage?s.peer:s.id};
  }
  function round(s){
    const extra=s.useMemory && s.memory ? {sessionMemoryDigest:structuredClone(s.memory)} : {};
    if(s.confirmation){
      const p=s.confirmation;
      extra.clarifications=root.TAPairReview.confirm(p.result,p.answers || [],p.correction || '');
    }
    if(s.revision){
      extra.previousProposal=core().summarize(s.revision);
      if(s.followup.trim())extra.followUpInstruction=s.followup.trim();
    }
    return {instruction:s.instruction.trim(),language:root.TAI18n.prefs.lang,...extra};
  }
  function prepare(s,only){
    // Both actions share one displayed list, even on protocols with different system envelopes.
    const scope=selection(s),input=round(s);
    if(only){
      scope.cardFields=only.target==='character'?[only.field]:[];
      scope.bookRange=only.target==='entry'?'current':'none';
      if(only.target==='entry'){scope.entryId=only.id;scope.page='world';}
      if(only.target==='character')scope.page='character';
      input.instruction=[input.instruction,tr('只改这一项，保留其他内容。'),only.field].join('\n');
      delete input.previousProposal;delete input.followUpInstruction;
    }
    return core().build(lib(),scope,input,ctx=>Math.max(...['copilot:clarify','copilot:revise'].map(task=>
      root.NIJANModel.editEnvelopeSize(ctx,task,s.profileId))));
  }
  function heading(s){
    const chosen=selection(s),card=byId(lib().characters,chosen.cardId),book=byId(lib().worldBooks,chosen.bookId);
    const entry=byId(book?.entries,s.entryId),names=s.page==='character'?[card?.name]:[book?.name,entry?.comment];
    get('[data-copilot-work]').textContent=names.filter(Boolean).join(' / ');
    return {card,book};
  }
  function picker(rows,selected,key){
    const duplicates=root.TAWorkRelations.duplicateNames(rows);
    return '<label class="field">'+label(key)+'<select data-copilot-peer><option value="">'+label('不选用')+'</option>'+
      rows.map(row=>'<option data-no-translate value="'+esc(row.id)+'" '+(same(row.id,selected)?'selected':'')+'>'+
        esc(root.TAWorkPage.itemLabel(row,duplicates))+'</option>').join('')+'</select></label>';
  }
  function options(s,book){
    if(s.page==='character'){
      const fields=root.TAPairReview.fields.character;
      return picker(lib().worldBooks,s.peer,'参考世界书')+'<details data-copilot-fields><summary>'+esc(tr('copilot.fieldCount',{count:s.cardFields.length}))+
        '</summary><div class="copilot-fields">'+fields.map(f=>'<label class="check"><input type="checkbox" data-copilot-field="'+f+'" '+
          (s.cardFields.includes(f)?'checked':'')+'>'+label(root.NIJANAI.CARD_FIELDS[f])+'</label>').join('')+'</div>'+
        button('全选常用栏位','data-copilot-all-fields')+'</details>'+
        (book?'<label class="check"><input type="checkbox" data-copilot-linked '+(s.bookRange==='book'?'checked':'')+'>'+label('允许同时修改世界书')+'</label>':'');
    }
    return picker(lib().characters,s.peer,'参考角色卡')+
      '<label class="field">'+label('条目修改范围')+'<select data-copilot-range>'+
      (s.entryId==null?'':'<option value="current" '+(s.bookRange==='current'?'selected':'')+'>'+label('只改当前条目')+'</option>')+
      '<option value="book" '+(s.bookRange==='book'?'selected':'')+'>'+label('全书增删改')+'</option></select></label>';
  }
  function scopeControls(s,book){
    if(!book)return '';
    return '<label class="field">'+label('世界书参考范围')+'<select data-ref-book-mode>'+
      Object.entries(modes).map(([value,key])=>'<option value="'+value+'" '+(s.mode===value?'selected':'')+'>'+label(key)+'</option>').join('')+'</select></label>'+
      (s.mode!=='selected'?'':'<div data-copilot-manual>'+book.entries.filter(e=>s.page!=='world' || !same(e.id,s.entryId)).map(e=>
        '<label class="check"><input type="checkbox" data-ref-entry="'+esc(e.id)+'" '+(s.selectedIds.some(id=>same(id,e.id))?'checked':'')+'>'+
          author(e.comment || String(e.id))+'</label>').join('')+'</div>');
  }
  function paintScope(){
    if(!drawer)return;
    if(!current(session))return sync();
    const s=session,{card,book}=heading(s),prepared=prepare(s),info=root.NIJANAI.describeReference(prepared.input.reference);
    const scope=get('[data-copilot-scope]'), stats=info.book;
    scope.dataset.overLimit=String(prepared.overLimit);
    get('[data-ref-card]').innerHTML=card?label('参考角色卡')+' · '+author(card.name)+' · '+esc(tr('ref.tokens',info.card)):
      label(s.page==='world'?'仅世界书模式':'未选参考角色卡');
    get('[data-ref-count]').innerHTML=book?author(book.name)+' · '+esc(tr('ref.count',stats)):'';
    get('[data-ref-targets]').textContent=stats.targets?tr('ref.targets',{count:stats.targets}):'';
    get('[data-ref-included] ul').innerHTML=stats.entries.map(e=>'<li data-ref-included-id="'+esc(e.id)+'" data-no-translate>'+esc(e.name || String(e.id))+'</li>').join('');
    const details=get('[data-ref-included]');details.hidden=!book;
    get('[data-ref-notice]').textContent=prepared.overLimit?tr('ref.limit',{count:stats.fitEntries}):
      s.mode==='auto' && stats.omitted?tr('ref.omitted',{count:stats.omitted}):book && !stats.omitted?tr('完整参考'):'';
    const busy=!!s.controller || s.saving || !!s.memoryRead;
    for(const el of drawer.querySelectorAll('[data-copilot-action],[data-pair-confirm],[data-copilot-refine]')){
      const revise=el.dataset.copilotAction!=='clarify';
      el.disabled=busy || prepared.overLimit || revise && s.page==='character' && !s.cardFields.length && s.bookRange==='none' ||
        el.hasAttribute('data-copilot-refine') && !s.followup.trim();
    }
  }
  function scheduleScope(){
    if(scopeFrame)cancelAnimationFrame(scopeFrame);
    scopeFrame=requestAnimationFrame(()=>{scopeFrame=0;paintScope();});
  }
  function live(){
    if(!drawer)return;
    const s=session,box=get('[data-copilot-live]'),record=s.live;
    box.hidden=!s.controller && !record && !s.error;
    box.dataset.running=String(!!s.controller);
    get('[data-copilot-phase]').textContent=s.error || (s.controller?tr(phases[record?.phase] || phases.waiting):
      record?tr(({cancelled:'已停止',error:'未完成',validated:'已校验',received:'正在校验'})[record.status] || '已校验'):'');
    const reasoning=get('[data-copilot-thinking]');
    reasoning.textContent=record?.reasoning || '';reasoning.hidden=!reasoning.textContent;
    get('[data-copilot-stop]').hidden=!s.controller;
  }
  root.addEventListener('nijan-task',event=>{
    const s=session,r=event.detail;
    if(!current(s) || !s.controller || root.NIJANModel.recordFor(s.controller.signal)?.id!==r.id)return;
    s.live={phase:r.phase,status:r.status,reasoning:root.TASystemMessagePanel.clean(r.reasoning)};
    live();
  });
  function showError(s,error,taskId){
    s.error=root.TASystemMessagePanel.clean(tr(error.message));live();
    ui().toast(s.error,{kind:'error',taskId});
  }
  function showPlan(s){
    const host=get('[data-copilot-result]'),plan=s.plan;
    if(!plan)return;
    const busy=!!s.controller || s.saving;
    if(plan.task==='copilot:clarify'){
      root.TAPairReviewPanel.clarifyCard(host,plan,()=>send('revise'),scheduleScope,busy,[['revise','按此生成改稿']]);
      host.querySelector('[data-pair-confirm]').dataset.copilotConfirm='';
      return;
    }
    host.innerHTML='<p data-no-translate>'+esc(plan.result.summary)+'</p>'+plan.operations.map(op=>{
      const item=plan.result.suggestions[op.index],preview=root.TAPairReviewPanel.operationPreview(op);
      const locked=op.applied || op.rejected,field=root.NIJANAI.CARD_FIELDS[op.field] || root.NIJANAI.ENTRY_FIELDS[op.field];
      const value=v=>esc(Array.isArray(v)?v.join('\n'):v ?? '');
      const body=op.kind==='set'?'<p>'+label(field || op.field)+'</p><details><summary>'+label('采用前原文')+
        '</summary><pre data-no-translate>'+value(op.before)+'</pre></details><p>'+label('建议改为')+'</p><pre data-no-translate>'+value(op.after)+'</pre>':preview.body;
      return '<article data-copilot-operation="'+esc(op.key)+'" data-kind="'+op.kind+'"><label class="check"><input type="checkbox" data-copilot-check '+
        (locked || busy?' disabled':'')+(!locked && !s.unchecked.has(op.key)?' checked':'')+'>'+preview.tag+' '+author(op.label)+'</label>'+body+
        '<details><summary>'+label('pair.sources')+'</summary>'+item.sources.map(src=>'<blockquote data-no-translate>'+esc(src.quote || tr('pair.blank'))+'</blockquote>').join('')+'</details>'+
        (locked?'<p>'+label(op.applied?'已采用':'已跳过')+'</p>':'<div class="row">'+button('采用这条','data-copilot-apply')+button('先跳过','data-copilot-skip')+'</div>')+'</article>';
    }).join('')+button('采用勾选的修改','data-copilot-apply-checked','btn btn-primary')+
      '<label class="field">'+label('不满意？继续微调这份方案')+'<textarea rows="2" data-no-translate data-copilot-followup>'+esc(s.followup)+'</textarea></label>'+
      button('按新意见微调','data-copilot-refine');
    get('[data-copilot-apply-checked]').disabled=busy || !host.querySelector('[data-copilot-check]:checked');
    const {card,book}=heading(s);
    root.TAWorkLocks.skipped(host,plan,{card,book,disabled:busy,retry:hit=>{
      if(!current(s) || s.plan!==plan)throw Error('pair.stale');
      ui().renderStage();
      return send('revise',hit);
    }});
  }
  function render(){
    if(!drawer)return;
    if(!current(session))return sync();
    const s=session,body=get('[data-copilot-body]'),{book}=heading(s);
    const expanded=[...body.querySelectorAll('details[open]')].map(el=>el.dataset.copilotFields!==undefined?'[data-copilot-fields]':
      el.dataset.refIncluded!==undefined?'[data-ref-included]':null).filter(Boolean);
    const scroll=body.scrollTop,focus=document.activeElement;
    const attribute=body.contains(focus) && Array.from(focus.attributes).find(a=>/^data-(copilot-|ref-book-mode|ref-entry)/.test(a.name));
    body.innerHTML='<fieldset data-copilot-options>'+options(s,book)+
      '<label class="check"><input type="checkbox" data-copilot-memory '+(s.useMemory?'checked':'')+'>'+label('遵循该作品创作共识记忆')+'</label>'+
      (s.useMemory && !s.memoryRead ? s.memory ?
        '<details data-copilot-digest><summary>'+label('本次发送的创作记忆')+'</summary><pre data-no-translate>'+
          esc([s.memory.toneAndGenre,...s.memory.lockedFacts,...s.memory.rejectedDirections,...s.memory.acceptedSummary].filter(Boolean).join('\n'))+'</pre></details>' :
        '<p class="help" role="status">'+label('当前作品没有创作共识记忆。')+'</p>' : '')+'</fieldset>'+
      '<section data-copilot-scope><h3>'+label('本次发给 AI 的参考资料')+'</h3><p data-ref-card></p>'+scopeControls(s,book)+
      '<p data-ref-count></p><p data-ref-targets></p><details data-ref-included><summary>'+label('查看本次包含的参考条目')+
      '</summary><ul></ul></details><p data-ref-notice role="status"></p></section>'+
      '<label class="field">'+label('写作要求')+'<textarea data-no-translate data-copilot-instruction rows="3">'+esc(s.instruction)+'</textarea></label>'+
      '<div class="row">'+button('先核对理解','data-copilot-action="clarify"')+button('请 AI 改稿','data-copilot-action="revise"','btn btn-primary')+'</div>'+
      '<section data-copilot-live><div class="row"><span data-copilot-phase data-no-translate role="status"></span>'+button('停止','data-copilot-stop')+
      '</div><pre data-copilot-thinking data-no-translate></pre></section><section data-copilot-result></section>'+
      (s.receipt?button('撤销上一次应用','data-copilot-undo'):'');
    const picker=root.TAProfilePicker.create({profileId:s.profileId,disabled:!!s.controller || s.saving,
      onChange:id=>{s.profileId=id;paintScope();get('header > div').refreshAuthoringBadge?.();}});
    get('[data-copilot-options]').prepend(picker);
    root.TAAuthoringPresetPanel?.mountCompactBadge?.(get('header > div'),{
      task:'copilot:revise',profileId:()=>s.profileId,busy:()=>!!s.controller || s.saving,
    });
    showPlan(s);
    if(s.controller || s.saving){
      for(const control of body.querySelectorAll('input,select,textarea,button'))control.disabled=!control.hasAttribute('data-copilot-stop');
    }
    paintScope();live();
    for(const selector of expanded)get(selector).open=true;
    if(attribute)body.querySelector('['+attribute.name+'="'+CSS.escape(attribute.value)+'"]')?.focus({preventScroll:true});
    body.scrollTop=scroll;
  }
  async function send(intent,only){
    const s=session;
    if(!current(s))return sync();
    if(!drawer || s.controller || s.saving || s.memoryRead)return;
    const {input,overLimit}=prepare(s,only);
    if(overLimit){paintScope();return;}
    const task='copilot:'+intent,guard=core().capture(lib(),core().works(input)),controller=new AbortController();
    s.controller=controller;s.error='';s.live=null;render();
    try{
      const result=await root.NIJANModel.runTask(task,input,{label:root.NIJANModel.taskLabel(task),signal:controller.signal,profileId:s.profileId});
      if(!current(s) || s.controller!==controller || controller.signal.aborted)return;
      core().assertCurrent(lib(),guard);
      const plan=root.NIJANAI.proposal(lib(),task,result,input);
      if(only && plan.operations.some(op=>!same(only.id,op.entryId ?? op.id) ||
          (only.target==='character')!==(op.path[0]==='characters') || op.kind!==only.action ||
          op.kind==='set' && op.field!==only.field))throw Error('pair.outside');
      s.plan=plan;
      if(intent==='clarify')s.confirmation=s.plan;
      else s.revision=s.plan;
      s.unchecked.clear();s.followup='';
    }catch(error){
      if(current(s) && s.controller===controller && !controller.signal.aborted)showError(s,error,root.NIJANModel.recordFor(controller.signal)?.id);
    }finally{
      if(s.controller===controller){s.controller=null;if(session===s)render();}
    }
  }
  async function write(undo,keys){
    const s=session;
    if(!current(s))return sync();
    if(!drawer || s.controller || s.saving)return;
    s.saving=true;s.error='';render();
    try{
      if(undo){
        const {receipt,plan}=s.receipt,restored=structuredClone(plan),next=structuredClone(lib());
        root.NIJANAI.undo(next,receipt,restored);
        const works=[],scopes=[];
        for(const op of receipt.operations){
          const kind=op.path[0],item=byId(lib()[kind],op.id);
          if(!works.some(([k,r])=>k===kind && same(r.id,item.id))){works.push([kind,item]);scopes.push([kind,item.id]);}
        }
        await root.TAHistory.commitWorks(next,works,{reason:'回滚前',historyRequired:true,recordChanges:true,scopes});
        if(!current(s))return;
        Object.assign(plan,restored);s.receipt=null;
        if(s.plan!==plan){s.plan=null;s.revision=null;s.confirmation=null;s.followup='';}
      }else{
        const plan=s.plan,receipt=await root.TAHistory.apply(plan,keys);
        if(!current(s))return;
        s.receipt={receipt,plan};
      }
      s.refreshing=true;ui().renderStage();
    }catch(error){if(current(s)){if(!undo && s.plan && error.lockedSkipped)s.plan.lockedSkipped=error.lockedSkipped;showError(s,error);}}
    finally{s.saving=false;s.refreshing=false;if(s===session)render();}
  }
  function handleClick(event){
    if(!current(session))return sync();
    const el=event.target.closest('button');
    if(!el || el.disabled)return;
    const s=session,op=s.plan?.operations.find(o=>o.key===el.closest('[data-copilot-operation]')?.dataset.copilotOperation);
    if(el.matches('[data-copilot-close]'))close();
    else if(el.matches('[data-copilot-stop]'))s.controller?.abort();
    else if(el.matches('[data-copilot-all-fields]')){invalidate(s);s.cardFields=[...root.TAPairReview.fields.character];render();}
    else if(el.dataset.copilotAction)send(el.dataset.copilotAction);
    else if(el.matches('[data-copilot-refine]'))send('revise');
    else if(el.matches('[data-copilot-apply]') && op)write(false,[op.key]);
    else if(el.matches('[data-copilot-skip]') && op){op.rejected=true;render();}
    else if(el.matches('[data-copilot-apply-checked]'))write(false,s.plan.operations.filter(o=>!o.rejected && !o.applied && !s.unchecked.has(o.key)).map(o=>o.key));
    else if(el.matches('[data-copilot-undo]'))write(true);
  }
  async function handleChange(event){
    const el=event.target,s=session;
    if(!current(s))return sync();
    if(el.matches('[data-copilot-memory]')){
      invalidate(s);
      s.useMemory=el.checked;s.memory=null;s.memoryRead=null;
      if(!s.useMemory){render();return;}
      const read=s.memoryRead=root.TACreationSessions.exportMemoryDigestFor(s.page,s.id);
      paintScope();
      try{
        const digest=await read;
        if(current(s) && read===s.memoryRead)s.memory=digest;
      }catch(error){
        if(current(s) && read===s.memoryRead){s.useMemory=false;showError(s,error);}
      }finally{
        if(session===s && read===s.memoryRead){s.memoryRead=null;render();}
      }
      return;
    }
    if(el.matches('[data-copilot-check]')){
      const key=el.closest('article').dataset.copilotOperation;
      if(el.checked)s.unchecked.delete(key);else s.unchecked.add(key);
      get('[data-copilot-apply-checked]').disabled=!get('[data-copilot-check]:checked');return;
    }
    if(!el.matches('[data-copilot-peer],[data-copilot-field],[data-copilot-linked],[data-copilot-range],[data-ref-book-mode],[data-ref-entry]'))return;
    invalidate(s);
    if(el.matches('[data-copilot-peer]')){
      s.manual=true;s.peer=byId(s.page==='character'?lib().worldBooks:lib().characters,el.value)?.id ?? null;
      s.selectedIds=[];s.receipt=null;if(s.page==='character')s.bookRange='none';
    }else if(el.matches('[data-copilot-field]'))s.cardFields=[...drawer.querySelectorAll('[data-copilot-field]:checked')].map(c=>c.dataset.copilotField);
    else if(el.matches('[data-copilot-linked]'))s.bookRange=el.checked?'book':'none';
    else if(el.matches('[data-copilot-range]'))s.bookRange=el.value;
    else if(el.matches('[data-ref-book-mode]'))s.mode=el.value;
    else s.selectedIds=[...drawer.querySelectorAll('[data-ref-entry]:checked')].map(c=>c.dataset.refEntry);
    render();
  }
  function position(){
    if(!drawer)return;
    const main=drawer.parentElement,stage=document.getElementById('stage');
    drawer.style.setProperty('--copilot-top',Math.max(0,stage.getBoundingClientRect().top-main.getBoundingClientRect().top)+'px');
  }
  function leftInput(event){
    if(event.target.closest('#stage'))scheduleScope();
  }
  function escape(event){
    if(event.key!=='Escape' || event.defaultPrevented || document.querySelector('dialog[open],#modal-root.show,[popover]:popover-open'))return;
    event.preventDefault();close();
  }
  function open(trigger){
    opener=trigger;
    if(drawer){get('[data-copilot-close]').focus();return;}
    const main=document.querySelector('.main');
    drawer=document.createElement('aside');drawer.id='editor-copilot';drawer.dataset.copilotDrawer='';
    drawer.setAttribute('aria-labelledby','copilot-title');
    drawer.innerHTML='<header><div><h2 id="copilot-title">'+label('AI 写作助手')+'</h2><p data-copilot-work data-no-translate></p></div>'+
      button('关闭','data-copilot-close')+'</header><div data-copilot-body></div>';
    main.append(drawer);main.classList.add('copilot-open');position();sync();
    drawer.onclick=handleClick;drawer.onchange=handleChange;
    drawer.oninput=e=>{
      if(e.target.matches('[data-copilot-instruction]'))session.instruction=e.target.value;
      if(e.target.matches('[data-copilot-followup]')){
        session.followup=e.target.value;
        paintScope();
        return;
      }
      scheduleScope();
    };
    observer=new ResizeObserver(position);
    for(const el of main.children)if(el!==drawer)observer.observe(el);
    document.addEventListener('keydown',escape);document.addEventListener('input',leftInput);document.addEventListener('change',leftInput);
    document.querySelectorAll(triggerSelector).forEach(el=>el.setAttribute('aria-expanded','true'));
    get('[data-copilot-close]').focus({preventScroll:true});
  }
  function close(restore=true){
    if(!drawer)return;
    const panel=drawer,wasHeader=opener?.closest('.ws-editor-heading');
    session?.controller?.abort();
    if(session){
      session.controller=null;
      // A temporary route change can return to the same work. Explicit close revokes consent.
      if(restore){session.useMemory=false;session.memory=null;session.memoryRead=null;}
    }
    drawer=null;observer?.disconnect();cancelAnimationFrame(scopeFrame);scopeFrame=0;
    document.removeEventListener('keydown',escape);document.removeEventListener('input',leftInput);document.removeEventListener('change',leftInput);
    panel.parentElement.classList.remove('copilot-open');panel.inert=true;panel.removeAttribute('id');panel.removeAttribute('data-copilot-drawer');panel.dataset.closing='';
    const animations=panel.getAnimations().filter(a=>a.animationName==='copilot-out');
    if(animations.length)Promise.allSettled(animations.map(a=>a.finished)).then(()=>panel.remove());else panel.remove();
    document.querySelectorAll(triggerSelector).forEach(el=>el.setAttribute('aria-expanded','false'));
    if(restore)(opener?.isConnected?opener:(wasHeader && document.querySelector('.ws-editor-heading '+triggerSelector)) || document.querySelector(triggerSelector))?.focus();
  }
  root.TAEditorCopilotPanel={mount,sync,reset};
})(globalThis);
