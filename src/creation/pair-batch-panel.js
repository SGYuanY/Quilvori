// A saved card contains the approved groups. The actual manuscripts are
// projected again from the live selection before each billable step.
(function(root){
  'use strict';
  const engine=()=>root.TABatchRunner,model=()=>root.NIJANModel,ui=()=>root.TAUI;
  const tr=(key,vars)=>ui().t(key,vars);
  const active=new WeakMap();
  const instructionChanged='修改要求已变化，请放弃本次规划后重新规划。';
  const matchesNote=p=>(p.note || '').trim()===(p.batch.instruction || '').trim();
  const states={awaiting_confirm:'等待确认分组',pending:'等待执行',running:'执行中',paused:'已暂停',
    failed:'本批失败',completed:'已完成',stopped:'已停止'};
  const profile=p=>p.profileId || model().profiles().find(row=>row.active)?.id || '';
  function budget(id,{automatic=false}={}){
    const limit=model().outputBudget('pair-review',id);
    if(limit.source!=='estimated')return limit;
    // A short unmetered fragment alone must not force a small review into
    // batches. Keep the lower text budget for hints and confirmed groups.
    const hard=model().outputBudget('pair-review',id,{measuredOnly:true});
    const target=automatic?Math.max(root.TAModelProviders.planningFloor,limit.safeOutputTokens):limit.safeOutputTokens;
    return {...hard,safeOutputTokens:Math.min(target,engine().pairOutputLimit(hard))};
  }
  function wants(p,input,id,targets){
    // An explicit lock preflight identifies individual destinations. The
    // remaining manuscript is reference material for this decision.
    if(!input.writeScope && targets?.length)input={...input,writeScope:{
      cardFields:targets.flatMap(t=>t.field?[t.field]:[]),
      entryIds:targets.flatMap(t=>t.entry?[t.entry.id]:[]),allowAddEntries:false}};
    if(p.batchMode || !model().outputBudget)return !!p.batchMode;
    return engine().shouldBatchPair(input,budget(id,{automatic:true}));
  }
  function read(p,lib){
    const {byId}=root.TAStore;
    return root.TAPairReview.manuscripts(byId(lib.characters,p.cardId),byId(lib.worldBooks,p.bookId),p.entries,false,p.writeScope);
  }
  function contextFor(p,card,host){
    const {s,sessionGuidance}=host;
    const input={...read(p,ui().state.lib),...sessionGuidance(s),intent:'revise',instruction:card.instruction,language:card.language};
    if(s.writingSelections.some(row=>row.parts.length))input.writingReferences=root.TAWritingSourceSession.request(s.writingSelections);
    if(card.clarifications)input.clarifications=card.clarifications;
    if(card.selectedAdvice)input.selectedAdvice=card.selectedAdvice;
    return input;
  }
  async function plan(p,context,profileId,writingSelections,execute,here,persist,s){
    if(p.batch && !['completed','stopped'].includes(p.batch.snapshot?.status))return;
    const id=profileId || profile(p),limit=budget(id);
    await execute('规划联合精修分组',async(signal,current)=>{
      const result=await model().runTask('pair-review:plan',context,{signal,profileId:id,writingSelections});
      if(!current() || !here())return;
      const {groups,filtered,summary}=engine().planPairBatches(context,result,limit);
      if(!groups.length)throw Error('pair.outsideWriteScope');
      const runner=engine().createPairBatchRunner({manuscripts:context,groups,profileId:id});
      const {instruction,language,clarifications,selectedAdvice}=context;
      p.batch={instruction,language,clarifications,selectedAdvice,summary,filtered:filtered.length,
        snapshot:runner.serialize()};
      if(s)s.status=states.awaiting_confirm;
      await persist();
    },undefined,id);
  }
  function restored(p,host,profileId){
    const {s,persist,refresh}=host,card=p.batch,saved=card.snapshot;
    if(!matchesNote(p))throw Error(instructionChanged);
    const manuscripts=contextFor(p,card,host);
    const revision=()=>root.TAFirstCard.revision(JSON.stringify(contextFor(p,card,host)));
    const current=()=>p===s.pairSelection && p.batch===card && root.TALibraryDB.identity()===s.libraryIdentity;
    let restoring=true,save;
    // Validate the original plan and its sources. The model used to execute
    // an approved group is selected independently at confirm/resume/retry.
    const runner=engine().createPairBatchRunner({manuscripts,groups:saved.groups,profileId:saved.profileId,
      async runBatch(input,{signal}){
        if(await save===false)throw Error('保存当前会话失败，请重试。');
        signal.throwIfAborted();
        if(!current() || !matchesNote(p) || revision()!==saved.revision)throw Error('pair.stale');
        const writingSelections=structuredClone(s.writingSelections);
        try{
          const result=await model().runTask('pair-review',input,{signal,profileId,writingSelections,label:'pair.title'});
          signal.throwIfAborted();
          if(!current() || !matchesNote(p) || revision()!==saved.revision)throw Error('pair.stale');
          const fresh=root.TAPairReview.proposal(ui().state.lib,input,result,root.TAStore.uid);
          if(writingSelections.length){
            root.TAWritingSourceSession.restoreEdits(fresh.operations,{writingSelections});
            if(fresh.operations.some(op=>op.kind==='add-entry' && /\[\[QV_PIN:\d+\]\]/.test(JSON.stringify(op.value))))
              throw Error('writing.invalidSelection');
          }
          delete card.error;
          return fresh;
        }catch(e){
          const record=model().recordFor(signal);
          card.error={id:record?.id,message:tr(e.message)};
          throw e;
        }
      },
      onChange(state){
        if(restoring || !current())return;
        const {reviewed,...snapshot}=state;
        // The normal Studio preview is already saved with this session.
        // Keep a single editable copy so restored checks and selections agree.
        const count=snapshot.groups.filter(g=>g.status==='completed').length;
        if(reviewed && count!==card.snapshot.groups.filter(g=>g.status==='completed').length){
          const prior=root.TAStore.byId(s.plans,reviewed.id);
          if(prior)Object.assign(prior,reviewed);
          else s.plans.push({...reviewed,scope:'pair-batch:'+reviewed.id,batchReview:true});
          card.previewId=reviewed.id;
        }
        card.snapshot=snapshot;s.status=states[snapshot.status];
        save=persist();refresh();
      },
    });
    const preview=root.TAStore.byId(s.plans,card.previewId);
    const snapshot={...saved,reviewed:preview || null};
    if(profileId!==undefined){
      const safeOutputTokens=engine().pairOutputLimit(budget(profileId));
      snapshot.groups=saved.groups.map(g=>g.status==='completed' || !g.enabled?g:{...g,safeOutputTokens});
    }
    runner.restore(snapshot);
    restoring=false;
    return runner;
  }
  async function act(p,host,action,value){
    if(!p.batch)return;
    const live=active.get(p);
    try{
      if(live){
        if(action==='pause')live.pause();
        if(action==='stop')live.stop();
        return;
      }
      if(host.s.busy)return;
      if(action==='discard'){delete p.batch;host.s.status='';host.persist();host.refresh();return;}
      const profileId=['confirm','resume','retry','split'].includes(action)?profile(p):undefined;
      const runner=restored(p,host,profileId);
      if(action==='toggle')return runner.toggleGroup(value.id,value.enabled);
      if(action==='order')return runner.reorderGroups(value);
      if(action==='stop')return runner.stop();
      await host.execute('pair.running',async(signal)=>{
        const abort=()=>runner.stop();
        active.set(p,runner);signal.addEventListener('abort',abort,{once:true});
        try{
          if(action==='confirm')await runner.confirmAndStart();
          if(action==='resume')await runner.resume();
          if(action==='retry')await runner.retryGroup(value);
          if(action==='split')await runner.splitAndRetryGroup(value);
        }finally{
          active.delete(p);signal.removeEventListener('abort',abort);
        }
      },undefined,profileId);
    }catch(error){ui().toast(tr(error.message),{kind:'warning'});}
  }
  function node(tag,text,authored=false){
    const el=document.createElement(tag);
    if(authored)el.dataset.noTranslate='';
    if(text!=null)el.textContent=text;
    return el;
  }
  function controls(parent,p,lib,host){
    const toggle=node('input');toggle.type='checkbox';toggle.dataset.pairBatchMode='';
    const label=node('label'),hint=node('p');hint.className='help';hint.dataset.pairBatchHint='';
    label.className='bp-check';label.append(toggle,node('span',tr('分批规划精修')));
    toggle.onchange=()=>{p.batchMode=toggle.checked;host.persist();update();};
    parent.append(label,hint);
    let matched;
    function update(){
      let auto=false;
      try{
        const targets=root.TAWorkLocks.matching(root.TAStore.byId(lib.characters,p.cardId),
          root.TAStore.byId(lib.worldBooks,p.bookId),p.note,p.entries);
        auto=wants({},read(p,lib),p.profileId,targets);
      }catch{/* Empty selection. */}
      toggle.checked=auto || !!p.batchMode;toggle.disabled=host.s.busy || auto;
      hint.hidden=!toggle.checked;
      hint.textContent=toggle.checked?tr('pair.batchHint',{count:budget(p.profileId).safeOutputTokens}):'';
      if(p.batch && matched!==matchesNote(p)){
        matched=matchesNote(p);
        const box=parent.querySelector('[data-pair-batch-card]') || node('section');
        if(!box.parentElement)parent.append(box);
        renderCard(box,p,lib,host);
      }
    }
    update();
    return update;
  }
  function renderCard(box,p,lib,host){
    const card=p.batch,{snapshot}=card;
    const live=active.get(p);
    box.replaceChildren();box.dataset.pairBatchCard='';box.className='bp-box';
    box.append(node('strong',tr('本次规划的修改要求')),node('p',card.instruction || '',true));
    const action=(key,text,value,disabled=false)=>{
      const button=node('button',tr(text));button.type='button';button.className='btn btn-small';
      button.dataset.pairBatch=key;button.disabled=disabled;
      button.onclick=()=>act(p,host,key,value);return button;
    };
    const abandon=action('discard','放弃本次规划',null,host.s.busy);
    if(!live && !matchesNote(p) && !['completed','stopped'].includes(snapshot?.status)){
      box.dataset.status='stale';
      box.append(node('p',tr(instructionChanged)),abandon);return;
    }
    let state=snapshot;
    try{
      if(!Array.isArray(snapshot.groups) || !snapshot.groups.every(g=>g && Array.isArray(g.cardFields) && Array.isArray(g.entryIds)))
        throw Error('pair.stale');
      if(!live && !['completed','stopped'].includes(snapshot.status))state=restored(p,host).state;
    }catch{
      box.append(node('p',tr('pair.stale')),abandon);return;
    }
    const {groups,status}=state,waiting=status==='awaiting_confirm';
    box.dataset.status=status;
    box.append(node('strong',tr(states[status])),node('p',card.summary,true));
    if(card.filtered)box.append(node('p',tr('pair.batchFilter',{count:card.filtered})));
    const book=root.TAStore.byId(lib.worldBooks,p.bookId);
    for(const [i,g] of groups.entries()){
      const row=node('article'),label=node('label'),check=node('input');
      row.className='bp-box';row.dataset.pairGroup=g.id;row.dataset.status=g.status;
      label.className='bp-check';check.type='checkbox';check.checked=g.enabled;check.disabled=!waiting || host.s.busy;
      check.onchange=()=>act(p,host,'toggle',{id:g.id,enabled:check.checked});
      label.append(check,node('strong',g.title,true));
      const targets=[...g.cardFields.map(f=>tr(root.NIJANAI.CARD_FIELDS[f] || f)),
        ...g.entryIds.map(id=>root.TAStore.byId(book?.entries,id)?.comment || String(id))];
      if(g.allowAddEntries)targets.push(tr('允许新增条目'));
      row.append(label,node('span',g.rationale,true),node('p',targets.join(' · '),true),
        node('small',tr(states[g.status])+' · '+tr('pair.batchCost',{count:g.estimatedTokens})));
      const actions=node('div');actions.className='row';
      if(waiting)for(const by of [-1,1]){
        const ids=groups.map(group=>group.id),at=i+by;
        if(ids[at])ids.splice(at,0,...ids.splice(i,1));
        actions.append(action('order',by===1?'下移':'上移',ids,!groups[at] || host.s.busy));
      }
      if(g.status==='failed'){
        row.append(node('p',card.error?.message || g.error,true));
        const record=model().history().find(r=>r.id===card.error?.id);
        const raw=action('messages','在系统消息中心查看');
        raw.onclick=()=>root.TASystemMessagePanel.open(record?{taskId:record.id,output:record.output,status:record.status}:undefined);
        actions.append(raw,action('retry','重试本批',g.id,host.s.busy));
        if(targets.length>1)actions.append(action('split','折半拆批重试',g.id,host.s.busy));
      }
      if(actions.childElementCount)row.append(actions);
      box.append(row);
    }
    const bar=node('div');bar.className='row';
    if(waiting)bar.append(action('confirm','确认并分批执行',null,host.s.busy || !groups.some(g=>g.enabled)));
    if(status==='running')bar.append(action('pause','暂停'));
    if(status==='paused')bar.append(action('resume','继续',null,host.s.busy));
    if(['running','paused'].includes(status))bar.append(action('stop','停止'));
    else bar.append(abandon);
    box.append(bar);
  }
  root.TAPairBatchPanel={wants,plan,act,controls};
})(globalThis);
