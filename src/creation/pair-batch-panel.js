// A saved card contains the approved groups. The actual manuscripts are
// projected again from the live selection before each billable step.
(function(root){
  'use strict';
  const engine=()=>root.TABatchRunner,model=()=>root.NIJANModel,ui=()=>root.TAUI;
  const tr=(key,vars)=>ui().t(key,vars);
  const active=new WeakMap(),drafts=new WeakMap(),pickers=new WeakMap();
  const instructionChanged='修改要求已变化，请放弃本次规划后重新规划。';
  const matchesNote=p=>(p.note || '').trim()===(p.batch.instruction || '').trim();
  const states={awaiting_confirm:'等待确认分组',pending:'等待执行',running:'执行中',paused:'已暂停',
    failed:'本批失败',completed:'已完成',stopped:'已停止',skipped:'本批已跳过'};
  const errorLabels={
    'session-save-failed':'保存当前会话失败，请重试。',
    'auth-failed':'鉴权失败，请检查密钥和访问权限。',
    'invalid-key':'请填写有效的接口密钥。',
    'profile-missing':'本次选择的模型配置已不存在，请重新选择。',
    'no-model':'先选择一个模型。',
    'empty-output':'模型没有返回正文，原稿已保留。',
    'header-echo':'回复包含自定义请求头的值，已隔离本次回复。请核对连接设置后重试。',
    'safety-blocked':'模型服务商已因安全策略拦截本次请求，原稿已保留。请调整措辞或更换模型后重试。',
    'incomplete-output':'回复达到模型单次输出上限（含思考 Token），已被截断。上下文窗口超限则指输入和预留输出合计超过窗口大小。',
    'invalid-output':'pair.invalid','pair-validation':'pair.invalid',
  };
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
    if(input.selectedAdvice && !engine().batchTargets(input).length)return false;
    if(p.batchOff)return false;
    if(p.batchMode || !model().outputBudget)return !!p.batchMode;
    return engine().shouldBatchPair(input,budget(id,{automatic:true}));
  }
  function read(p,lib,preview){
    const {byId,idKey}=root.TAStore,book=byId(lib.worldBooks,p.bookId);
    let entries=p.entries,scope=p.writeScope;
    if(entries && preview){
      if(!book)throw Error('pair.stale');
      // Include only the author's own new entries, never a sibling outside
      // the original reading subset. All removals are checked on restore.
      const wanted=new Set(entries.map(idKey));
      for(const op of preview.operations)if(op.applied && op.kind==='add-entry')wanted.add(idKey(op.value.id));
      entries=book.entries.filter(row=>wanted.has(idKey(row.id))).map(row=>row.id);
    }
    if(scope && preview && book && Array.isArray(scope.entryIds)){
      // A direct retry can precede the picker's next render. Only accepted
      // deletions from this preview may narrow the requested scope.
      const removed=new Set(preview.operations.flatMap(op=>op.applied && op.kind==='delete-entry'?[idKey(op.entryId)]:[]));
      if(removed.size)scope={...scope,entryIds:scope.entryIds.filter(id=>!removed.has(idKey(id)))};
    }
    return root.TAPairReview.manuscripts(byId(lib.characters,p.cardId),book,entries,!!preview,scope);
  }
  function contextFor(p,card,host){
    const {s,sessionGuidance}=host;
    const preview=root.TAStore.byId(s.plans,card.previewId);
    const input={...read(p,ui().state.lib,preview),...sessionGuidance(s),intent:'revise',instruction:card.instruction,language:card.language};
    if(s.writingSelections.some(row=>row.parts.length))input.writingReferences=root.TAWritingSourceSession.request(s.writingSelections);
    if(card.clarifications)input.clarifications=card.clarifications;
    if(card.selectedAdvice)input.selectedAdvice=card.selectedAdvice;
    return input;
  }
  async function plan(p,context,profileId,writingSelections,execute,here,persist,s){
    if(p.batch && p.batch.snapshot?.status!=='completed')return;
    const id=profileId || profile(p),limit=budget(id);
    await execute('规划联合精修分组',async(signal,current)=>{
      const result=await model().runTask('pair-review:plan',context,{signal,profileId:id,writingSelections});
      if(!current() || !here())return;
      const {groups,filtered,summary}=engine().planPairBatches(context,result,limit);
      if(!groups.length)throw Error('pair.outsideWriteScope');
      const runner=engine().createPairBatchRunner({manuscripts:context,groups,profileId:id});
      const {instruction,language,clarifications,selectedAdvice}=context;
      p.batch={instruction,language,clarifications,selectedAdvice,summary,filtered:filtered.length,groupErrors:{},
        snapshot:runner.serialize()};
      if(s)s.status=states.awaiting_confirm;
      await persist();
    },undefined,id);
  }
  function restored(p,host,profileId,action,target){
    const {s,persist,refresh}=host,card=p.batch,saved=card.snapshot;
    if(!matchesNote(p))throw Error(instructionChanged);
    const manuscripts=contextFor(p,card,host),liveRevision=engine().revisionBasis(manuscripts);
    const current=()=>p===s.pairSelection && p.batch===card && root.TALibraryDB.identity()===s.libraryIdentity;
    const ensureCurrent=()=>{
      if(!current() || !matchesNote(p) || engine().revisionBasis(contextFor(p,card,host))!==liveRevision)throw Error('pair.stale');
    };
    const errors=Object.assign(Object.create(null),card.groupErrors);
    const legacy=saved.groups.find(g=>g.status==='failed');
    if(legacy && card.error)errors[legacy.id]??={...card.error,code:legacy.error};
    let restoring=true,save=Promise.resolve(true);
    const runner=engine().createPairBatchRunner({manuscripts,groups:saved.groups,profileId:saved.profileId,
      retryHint:id=>errors[id]?.detail,
      onGroupError(id,code,error,signal){
        const record=model().recordFor?.(signal);
        // Only model-filtered diagnostics and local validation keys belong in
        // a portable session. Never save a raw exception or provider reply.
        const key=/^(pair\.\w+|writing\.invalidSelection)$/.test(error?.message)?error.message:undefined;
        const detail=typeof error?.detail==='string' && key?error.detail:undefined;
        const message=key || errorLabels[code] || '模型请求失败';
        errors[id]={id:record?.id,code,message,detail};
      },
      async runBatch(input,{signal}){
        if(!await save)throw Object.assign(Error('保存当前会话失败，请重试。'),{code:'session-save-failed'});
        signal.throwIfAborted();ensureCurrent();
        const writingSelections=structuredClone(s.writingSelections);
        const result=await model().runTask('pair-review',input,{signal,profileId,writingSelections,label:'pair.title'});
        signal.throwIfAborted();ensureCurrent();
        const fresh=root.TAPairReview.proposal(ui().state.lib,input,result,root.TAStore.uid);
        if(writingSelections.length){
          root.TAWritingSourceSession.restoreEdits(fresh.operations,{writingSelections});
          if(fresh.operations.some(op=>op.kind==='add-entry' && /\[\[QV_PIN:\d+\]\]/.test(JSON.stringify(op.value))))
            throw Error('writing.invalidSelection');
        }
        return fresh;
      },
      onChange(state){
        if(restoring || !current())return;
        const {reviewed,...snapshot}=state;
        // Keep one editable preview in the session. Retrying an empty batch
        // temporarily releases its destinations, including across a restart.
        const completed=rows=>rows.filter(g=>g.status==='completed').length;
        if(completed(snapshot.groups)!==completed(card.snapshot.groups)){
          const prior=root.TAStore.byId(s.plans,card.previewId);
          if(reviewed){
            if(prior)Object.assign(prior,reviewed);
            else s.plans.push({...reviewed,scope:'pair-batch:'+reviewed.id,batchReview:true});
            card.previewId=reviewed.id;
          }else{
            if(prior)s.plans.splice(s.plans.indexOf(prior),1);
            delete card.previewId;
          }
        }
        for(const id of Object.keys(errors)){
          const g=snapshot.groups.find(row=>row.id===id);
          if(!g || g.status==='completed')delete errors[id];
        }
        card.groupErrors=errors;delete card.error;
        card.snapshot=snapshot;s.status=states[snapshot.status];
        // A later successful save cannot hide an earlier failed checkpoint.
        save=Promise.all([save,persist()]).then(([prior,ok])=>prior && ok!==false,()=>false);
        refresh();
      },
    });
    const preview=root.TAStore.byId(s.plans,card.previewId);
    const snapshot={...saved,reviewed:preview || null};
    if(profileId!==undefined){
      const safeOutputTokens=engine().pairOutputLimit(budget(profileId));
      const selected=g=>action==='retryFailed'?g.status==='failed':target!=null?g.id===target:
        g.enabled && ['pending','running'].includes(g.status);
      snapshot.groups=saved.groups.map(g=>selected(g)?{...g,safeOutputTokens}:g);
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
      const id=typeof value==='string'?value:value?.id;
      const billable=['confirm','resume','retry','split','retryFailed'].includes(action);
      const profileId=billable?profile({profileId:value?.profileId ?? p.profileId}):undefined;
      const runner=restored(p,host,profileId,action,id);
      if(action==='toggle')return runner.toggleGroup(value.id,value.enabled);
      if(action==='order')return runner.reorderGroups(value);
      if(action==='stop')return runner.stop();
      if(action==='skip')return runner.skipGroup(id);
      await host.execute('pair.running',async(signal)=>{
        const abort=()=>runner.stop();
        active.set(p,runner);signal.addEventListener('abort',abort,{once:true});
        try{
          if(action==='confirm')await runner.confirmAndStart();
          if(action==='resume')await runner.resume();
          if(action==='retry')await runner.retryGroup(id,{note:value?.note});
          if(action==='split')await runner.splitAndRetryGroup(id,{note:value?.note});
          if(action==='retryFailed')await runner.retryFailed();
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
    let auto=false;
    toggle.onchange=()=>{
      p.batchMode=!auto && toggle.checked;
      if(auto && !toggle.checked)p.batchOff=true;
      else delete p.batchOff;
      host.persist();update();
    };
    parent.append(label,hint);
    let matched;
    function update(){
      auto=false;
      try{
        const targets=root.TAWorkLocks.matching(root.TAStore.byId(lib.characters,p.cardId),
          root.TAStore.byId(lib.worldBooks,p.bookId),p.note,p.entries);
        auto=wants({},read(p,lib),p.profileId,targets);
      }catch{/* Empty selection. */}
      toggle.checked=!p.batchOff && (auto || !!p.batchMode);toggle.disabled=host.s.busy;
      hint.hidden=!toggle.checked && !auto;
      hint.textContent=hint.hidden?'':tr(toggle.checked?'pair.batchHint':'pair.batchOffHint',
        {count:budget(p.profileId).safeOutputTokens});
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
  function paintConnection(disabled){
    for(const picker of document.querySelectorAll('[data-pair-batch-model]')){
      const target=pickers.get(picker);
      if(target)root.TAProfilePicker.refresh(picker,target(),disabled);
    }
  }
  function adjustments(p,g,action,busy,split){
    const card=p.batch,rows=drafts.get(card) ?? new Map();
    drafts.set(card,rows);
    const draft=rows.get(g.id) ?? {id:g.id};
    rows.set(g.id,draft);
    const details=node('details'),label=node('label'),note=node('textarea',null,true);
    const target=()=>draft.profileId ?? p.profileId ?? '';
    details.dataset.pairBatchSettings=g.id;details.open=!!draft.open;
    details.append(node('summary',tr('调整模型或补充说明')));
    const mount=()=>{
      if(details.querySelector('[data-pair-batch-model]'))return;
      const picker=root.TAProfilePicker.create({profileId:target(),disabled:busy,onChange:id=>{draft.profileId=id;}});
      picker.dataset.pairBatchModel=g.id;pickers.set(picker,target);label.before(picker);
    };
    label.className='field';
    note.rows=2;note.dataset.pairBatchNote=g.id;note.disabled=busy;note.value=draft.note ?? '';
    note.oninput=()=>{draft.note=note.value;};
    label.append(node('span',tr('本批补充说明（可留空）')),note);
    const bar=node('div');bar.className='row';
    bar.append(action('retryCustom','按以上设置重试',draft,busy));
    if(split)bar.append(action('splitCustom','按以上设置折半重试',draft,busy));
    details.append(label,bar);
    details.ontoggle=()=>{if(details.isConnected){draft.open=details.open;if(details.open)mount();}};
    if(details.open)mount();
    return details;
  }
  function renderCard(box,p,lib,host){
    const card=p.batch,{snapshot}=card;
    const live=active.get(p);
    box.replaceChildren();box.dataset.pairBatchCard='';box.className='bp-box';
    const action=(key,text,value,disabled=false,primary=false)=>{
      const button=node('button',tr(text));button.type='button';
      button.className='btn btn-small'+(primary?' btn-primary':'');
      button.dataset.pairBatch=key;button.disabled=disabled;
      button.onclick=()=>act(p,host,key.replace(/Custom$/,''),value);return button;
    };
    const abandon=action('discard','放弃本次规划',null,host.s.busy);
    const instructionBox=node('p',card.instruction || '',true);instructionBox.className='pb-instruction';
    const recover=snapshot?.status!=='completed' || snapshot.groups?.some(g=>g?.empty || g?.status==='skipped');
    if(!live && !matchesNote(p) && recover){
      box.dataset.status='stale';
      box.append(node('strong',tr('本次规划的修改要求')),instructionBox,node('p',tr(instructionChanged)),abandon);return;
    }
    let state=snapshot;
    try{
      if(!Array.isArray(snapshot.groups) || !snapshot.groups.every(g=>g && Array.isArray(g.cardFields) && Array.isArray(g.entryIds)))
        throw Error('pair.stale');
      if(!live && recover)state=restored(p,host).state;
    }catch{
      box.append(node('strong',tr('本次规划的修改要求')),instructionBox,node('p',tr('pair.stale')),abandon);return;
    }
    const {groups,status}=state,waiting=status==='awaiting_confirm';
    box.dataset.status=status;
    const count=key=>groups.filter(g=>g.status===key).length;
    const done=count('completed'),failed=count('failed'),skipped=count('skipped'),total=Math.max(1,groups.length);
    const unfinished=groups.some(g=>g.enabled && g.status==='pending');

    // Top dashboard header: status pill + counts + visual segmented progress bar + instruction + tip
    const header=node('div');header.className='pb-header';
    const statusRow=node('div');statusRow.className='pb-status-row';
    const statePill=node('strong',tr(states[status]));statePill.className='pb-state-pill';
    const countBadge=node('span',tr('pair.batchCounts',{done,failed,skipped}));countBadge.className='pb-counts';
    statusRow.append(statePill,countBadge);
    const barTrack=node('div');barTrack.className='pb-bar';barTrack.setAttribute('aria-hidden','true');
    for(const [cls,n] of [['pb-bar-done',done],['pb-bar-failed',failed],['pb-bar-skipped',skipped]]){
      if(!n)continue;
      const seg=node('span');seg.className=cls;seg.style.width=((n/total)*100)+'%';barTrack.append(seg);
    }
    header.append(statusRow,barTrack,node('small',tr('本次规划的修改要求')),instructionBox);
    if(card.summary)header.append(node('p',card.summary,true));
    if(failed || skipped || status==='stopped' || groups.some(g=>g.empty)){
      const tip=node('p',tr('可先采纳其他批次的修改。请保留下方预览，直到补救结束。放弃规划会移除分组，已生成的预览仍会保留。'));
      tip.className='pb-note';header.append(tip);
    }
    if(card.filtered)header.append(node('small',tr('pair.batchFilter',{count:card.filtered})));
    box.append(header);

    const book=root.TAStore.byId(lib.worldBooks,p.bookId);
    const titleCounts=new Map();
    for(const g of groups)titleCounts.set(g.title,(titleCounts.get(g.title) ?? 0)+1);
    const titleIndex=new Map();
    const hasIssues=failed>0 || skipped>0 || status==='stopped' || groups.some(g=>g.empty);
    for(const [i,g] of groups.entries()){
      const seen=(titleIndex.get(g.title) ?? 0)+1;
      titleIndex.set(g.title,seen);
      const dupTitle=(titleCounts.get(g.title) ?? 0)>1;
      const seqMatch=String(g.id).match(/^g(\d+)\.(.+)$/);
      const seqLabel=dupTitle?(seqMatch?'#'+seqMatch[1]+'-'+seqMatch[2]:'#'+(i+1)+'-'+seen):'#'+(i+1);
      const targets=[...g.cardFields.map(f=>tr(root.NIJANAI.CARD_FIELDS[f] || f)),
        ...g.entryIds.map(id=>root.TAStore.byId(book?.entries,id)?.comment || String(id))];
      if(g.allowAddEntries)targets.push(tr('允许新增条目'));
      const costText=tr(states[g.status])+' · '+tr('pair.batchCost',{count:g.estimatedTokens});

      const row=node('article');
      row.className='bp-box';row.dataset.pairGroup=g.id;row.dataset.status=g.status;

      // Completed (non-empty) batches fold into a clean compact green strip when failure recovery is active
      if(g.status==='completed' && !g.empty && hasIssues){
        const fold=node('details'),summary=node('summary'),body=node('div');
        fold.className='pb-done-fold';body.className='pb-done-body';
        const left=node('span');left.className='bp-check';
        const badgeDone=node('span','✓ '+tr(states[g.status]));badgeDone.className='pb-done-badge';
        const seq=node('span',seqLabel,true);seq.className='pb-seq';
        left.append(badgeDone,seq,node('strong',g.title,true));
        const meta=node('small',targets.join(' · ')+' · '+tr('pair.batchCost',{count:g.estimatedTokens}),true);
        meta.className='pb-group-meta';
        summary.append(left,meta);
        body.append(node('span',g.rationale,true),node('p',targets.join(' · '),true));
        fold.append(summary,body);row.append(fold);box.append(row);continue;
      }

      const label=node('label'),check=node('input'),head=node('div'),seq=node('span',seqLabel,true);
      head.className='pb-group-head';seq.className='pb-seq';
      label.className='bp-check';check.type='checkbox';check.checked=g.enabled;check.disabled=!waiting || host.s.busy;
      check.onchange=()=>act(p,host,'toggle',{id:g.id,enabled:check.checked});
      label.append(check,seq,node('strong',g.title,true));
      const meta=node('small',costText);meta.className='pb-group-meta';
      head.append(label,meta);
      const targetLine=node('p',targets.join(' · '),true);targetLine.className='pb-targets';
      row.append(head,node('span',g.rationale,true),targetLine);
      const actions=node('div');actions.className='row';
      if(waiting)for(const by of [-1,1]){
        const ids=groups.map(group=>group.id),at=i+by;
        if(ids[at])ids.splice(at,0,...ids.splice(i,1));
        actions.append(action('order',by===1?'下移':'上移',ids,!groups[at] || host.s.busy));
      }
      const pending=g.status==='pending' && ['stopped','paused'].includes(status);
      const retry=state.confirmed && g.enabled && (pending || g.empty || ['failed','skipped'].includes(g.status));
      if(retry){
        const error=card.groupErrors?.[g.id] ?? (g.status==='failed'?card.error:null);
        if(error || g.error){
          const message=tr(error?.message || errorLabels[g.error] || '模型请求失败');
          const errBox=node('div');errBox.className='pb-error-box';
          errBox.append(node('p',[message,g.error].filter(Boolean).join(' · '),true));
          if(error?.detail)errBox.append(node('small',error.detail,true));
          row.append(errBox);
        }
        actions.append(action('retry',g.empty?'重新执行本批':'重试本批',g.id,host.s.busy,true));
        if(targets.length>1)actions.append(action('split','折半拆批重试',g.id,host.s.busy));
        if(pending || g.status==='failed')actions.append(action('skip','跳过本批',g.id,host.s.busy));
        if(error || g.error){
          const raw=action('messages','在系统消息中心查看');
          raw.onclick=()=>{
            const record=model().history().find(r=>r.id===error?.id);
            root.TASystemMessagePanel.open(record?{taskId:record.id,output:record.output,status:record.status}:undefined);
          };
          actions.append(raw);
        }
      }
      if(actions.childElementCount)row.append(actions);
      if(retry)row.append(adjustments(p,g,action,host.s.busy,targets.length>1));
      box.append(row);
    }
    const bar=node('div');bar.className='row';
    if(waiting)bar.append(action('confirm','确认并分批执行',null,host.s.busy || !groups.some(g=>g.enabled),true));
    if(status==='running')bar.append(action('pause','暂停'));
    if(state.confirmed && unfinished && ['paused','stopped'].includes(status))
      bar.append(action('resume','继续未完成批次',null,host.s.busy,true));
    if(failed)bar.append(action('retryFailed','重试全部失败批',null,host.s.busy,true));
    if(['running','paused'].includes(status))bar.append(action('stop','停止'));
    if(status!=='running')bar.append(abandon);
    box.append(bar);
  }
  root.TAPairBatchPanel={wants,plan,act,controls,paintConnection};
})(globalThis);
