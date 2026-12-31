// Review draft sources, refine proposals and navigate findings and task records.
function matchesEditScope(message,selection){
  if(message.scope==='detached')
    return [selection?.cardId,selection?.bookId].every(id=>root.TAStore.idKey(id)===undefined);
  try{
    const [,cardId,bookId]=JSON.parse(message.scope);
    return sameChoice(cardId,selection?.cardId) && sameChoice(bookId,selection?.bookId);
  }catch{return false;}
}
// Preserve an unfinished follow-up without re-saving any adopted manuscript
// or its undo receipt. Restoring a diff still requires live source checks.
function keepPendingReview(s,messages){
  const p=s.pairSelection;
  if(!p)return;
  const pending=plan=>plan.operations.some(op=>!op.applied && !op.rejected);
  const plans=s.plans.filter(plan=>sessions().editFor(plan,p)?pending(plan) || plan.editBefore?.length:
    plan.task==='pair-review' && sameChoice(plan.pair.cardId,p.cardId) &&
    sameChoice(plan.pair.bookId,p.bookId) && (root.TAStore.sameId(plan.id,p.batch?.previewId) ||
      pending(plan) || plan.result.omittedDetails?.some(item=>item.retry) ||
      !plan.operations.length && (plan.result.suggestions?.length || plan.result.lockedSkipped?.length || plan.pair.intent==='clarify')));
  if(!p.batch && !p.batchOff && !plans.length && !p.note && !p.writeScope && p.entries===null && !s.selection && !s.instruction && s.editReferences?.mode!=='selected')return;
  messages.push({...sessions().editForm(s),kind:'pending',editKind:s.kind,editEntries:s.entries,
    role:'user',text:p.note,entries:p.entries,writeScope:p.writeScope ?? null,...(p.batch && {batch:p.batch}),
    ...(p.batchOff===true && {batchOff:true}),
    plans:plans.map(plan=>({...plan,result:{...plan.result,rawReply:undefined}}))});
}
function restorePendingReview(s,row,card,book){
  const draft=row.messages.findLast(message=>message.kind==='pending');
  if(!draft)return;
  const p=s.pairSelection;
  if(typeof draft.text==='string')p.note=draft.text;
  if(typeof draft.instruction==='string')s.instruction=draft.instruction;
  if(!card && !book)return;
  if(draft.batchOff===true)p.batchOff=true;
  if(Array.isArray(draft.entries) && book)p.entries=draft.entries;
  if(draft.writeScope && Array.isArray(draft.writeScope.cardFields) && Array.isArray(draft.writeScope.entryIds))
    p.writeScope=draft.writeScope;
  sessions().restoreEditor(s,{...draft,kind:draft.editKind,entries:draft.editEntries},card,book);
  restoreReviewPlans(s,draft.plans,card,book);
}
function restoreReviewPlans(s,plans,card,book){
  const p=s.pairSelection;
  for(const plan of Array.isArray(plans)?plans:[]){
    if(plan?.task==='edit'){sessions().restoreEditPlan(s,plan,card,book);continue;}
    if(plan?.task!=='pair-review' || !sameChoice(plan.pair?.cardId,p.cardId) ||
      !sameChoice(plan.pair?.bookId,p.bookId) || !Array.isArray(plan.operations) || !plan.result)continue;
    try{
      const {pair,result}=plan,core=root.TAPairReview;
      if(pair.intent==='clarify')core.understanding(result);
      else if(!Array.isArray(result.suggestions) || !result.suggestions.every(item=>Array.isArray(item?.sources)))continue;
      if(!plan.operations.every(op=>Array.isArray(op?.path) && ['set','add-entry','delete-entry'].includes(op.kind) &&
        Number.isInteger(op.adviceIndex) && result.suggestions?.[op.adviceIndex]))continue;
      const indices=plan.operations.filter(op=>!op.applied && !op.rejected).map(op=>op.adviceIndex);
      core.checkSources({characters:card?[card]:[],worldBooks:book?[book]:[]},plan,indices);
      s.plans.push(plan);
    }catch{if(!s.selectionStale)s.status='pair.stale';}
  }
}
// Session-only previews can also arrive in an optional backup. A preview
// must still belong to its module, the same creation batch and destination.
function isCreationPreview(plan,batch){
  if(!root.TAStore.sameId(plan?.batchId,batch) || !plan?.task?.startsWith?.('create:') ||
      !Array.isArray(plan.operations) || !plan.result || root.TAStore.idKey(plan.id)===undefined)return false;
  const module=plan.task.slice(7);
  if(!Object.hasOwn(AI().MODULES,module))return false;
  const destinations={character:'characters',world:'worldBooks',prompt:'promptPresets',status:'regexScripts',
    regex:'regexScripts',quick:'quickReplySets',group:'groups',chat:'chats',script:'scripts'};
  return plan.operations.every(op=>{
    if(!Array.isArray(op?.path) || typeof op.key!=='string')return false;
    const path=op.path.join('.');
    if(op.kind==='set'){
      if(module==='sections')return path==='sections' && Object.hasOwn(root.TAStore.emptyLibrary().sections,op.field) ||
        !op.path.length && op.field==='sections';
      return module==='memory' && !op.path.length && op.field==='memoryHtml' ||
        module==='backup' && path==='settings' && op.field==='backupNote';
    }
    if(op.kind!=='add' || root.TAStore.idKey(op.value?.id)===undefined)return false;
    if(module==='graph')return ['graph.nodes','graph.edges'].includes(path);
    if(module==='timeline')return ['timeline.notes','timeline.beats'].includes(path);
    return path===destinations[module] && (module!=='world' || Array.isArray(op.value.entries));
  });
}
function mountPreciseEditor(stage,s){
  const group=document.createElement('details'),title=document.createElement('summary');
  title.textContent=UI().t('选段与逐栏编辑');group.dataset.preciseEditor='';
  group.className='paper stack precise-editor';group.open=!!s.preciseOpen;
  group.ontoggle=()=>{if(group.isConnected)s.preciseOpen=group.open;};
  group.addEventListener('change',()=>{s.preciseOpen=group.open;},true);
  stage.querySelector('[data-pair-panel]').addEventListener('change',event=>{
    if(event.target.matches('[data-pair-card],[data-pair-book]'))flushPersist();
  },true);
  const reference=stage.querySelector('.ai-reference-grid');
  reference.before(group);
  group.append(title,reference,stage.querySelector('[data-ref-scope-panel]'),stage.querySelector('.ai-editor-grid'));
  const messages=s.continuing?[...s.creationHistory,...s.pairMessages || []]:s.pairMessages;
  if(!messages?.length)return;
  const history=document.createElement('details'),label=document.createElement('summary');
  label.textContent=UI().t('创作会话记录');history.dataset.pairMessages='';history.append(label);
  for(const item of messages){
    const line=document.createElement('p');line.dataset.noTranslate='';
    line.textContent=(item.role==='user'?UI().t('我'):'AI')+' · '+item.text;history.append(line);
  }
  group.after(history);
}
function mountAnnotations(host,plan,s){
  const parts=host.querySelector('.draft-parts');
  if(!parts)return;
  const world=plan.task==='create:world',t=UI().t;
  const notes=(s.annotations??={})[plan.id]??=[];
  const apply=document.createElement('button');
  apply.type='button';apply.className='btn btn-small btn-primary';apply.dataset.applyAnnotations=plan.id;
  apply.textContent=t('按批注集中二次修改');
  const active=()=>notes.filter(({key,text})=>text.trim() && !root.NIJANCreation.isLocked(plan,key) &&
    (!world || root.TAStore.byId(plan.operations[0].value.entries,key)));
  const enable=()=>{apply.disabled=s.busy || !!plan.locked || !active().length;};
  for(const part of parts.children){
    const lock=part.querySelector('[data-lock-entry],[data-lock-field]');
    if(!lock)continue;
    const key=lock.dataset.lockEntry ?? lock.dataset.lockField;
    const field=document.createElement('textarea');
    field.rows=1;field.dataset.annotation=key;field.dataset.noTranslate='';field.dataset.nolen='';
    field.placeholder=t('局部批注');field.setAttribute('aria-label',t('局部批注')+' · '+part.querySelector('strong').textContent);
    field.disabled=s.busy || !!plan.locked || root.NIJANCreation.isLocked(plan,key);
    field.value=notes.find(note=>root.TAStore.sameId(note.key,key))?.text ?? '';
    field.oninput=()=>{
      const index=notes.findIndex(note=>root.TAStore.sameId(note.key,key));
      if(index>=0)notes.splice(index,1);
      if(field.value)notes.push({key,text:field.value});
      enable();schedulePersist();
    };
    part.append(field);
  }
  apply.onclick=async()=>{
    const batch=active(),request=draftRequest(plan);
    if(!batch.length || apply.disabled)return;
    request.fields=world?['content']:batch.map(note=>note.key);
    request.entries=world?batch.map(note=>note.key):[];
    request.instruction=batch.map(({key,text})=>
      (world?root.TAStore.byId(plan.operations[0].value.entries,key).comment+' (#'+key+')':t(AI().CARD_FIELDS[key]))+' · '+text).join('\n');
    delete request.reportStamp;
    apply.disabled=true;
    if(await refineDraft(plan)){
      for(const note of batch)if(notes.includes(note))notes.splice(notes.indexOf(note),1);
      persist();refresh();
      const next=document.querySelector('[data-draft-editor="'+CSS.escape(plan.id)+'"]');
      if(next)next.open=true;
    }else enable();
  };
  enable();parts.after(apply);
}
function createStudioReview(ctx) {
  function draftRequest(plan) {
    return (
      data().draftRequests[plan.id] ||
      (data().draftRequests[plan.id] = {
        fields:
          plan.task === "create:character" ? ["description"] : ["content"],
        entries: [],
        instruction: "",
      })
    );
  }
  function draftEditor(plan) {
    if (
      !["create:character", "create:world"].includes(plan.task) ||
      plan.operations.some((op) => op.applied)
    )
      return "";
    const source = plan.operations.find((op) => op.kind === "add");
    if (!source) return "";
    const character = plan.task === "create:character",
      request = draftRequest(plan),
      dictionary = character ? AI().CARD_FIELDS : AI().ENTRY_FIELDS;
    const locked=key=>root.NIJANCreation.isLocked(plan,key);
    if(character)request.fields=request.fields.filter(key=>!locked(key));
    else request.entries=request.entries.filter(id=>root.TAStore.byId(source.value.entries,id) && !locked(id));
    return `<details class="ai-draft-editor" data-draft-editor="${esc(plan.id)}"><summary>${UI().t("只改这份样稿的部分内容")}</summary><p class="help">${UI().t("选择栏位或条目后提出要求，AI 只调整这些部分，其余样稿保留。")}</p>${character ? "" : `<fieldset><legend>${UI().t("允许修改的条目")}</legend>${source.value.entries.map((entry) => `<label class="check"><input type="checkbox" data-draft-entry="${esc(entry.id)}" ${locked(entry.id) ? "disabled" : hasId(request.entries,entry.id) ? "checked" : ""}><span data-no-translate>${esc(entry.comment || "未命名")}</span></label>`).join("")}</fieldset>`}<fieldset><legend>${UI().t("允许修改的栏位")}</legend>${Object.entries(
      dictionary,
    )
      .map(
        ([field, label]) =>
          `<label class="check"><input type="checkbox" data-draft-field="${field}" ${character && locked(field) ? "disabled" : request.fields.includes(field) ? "checked" : ""}>${esc(UI().t(label))}</label>`,
      )
      .join(
        "",
      )}</fieldset><label class="field"><span class="field-label">${UI().t("这份样稿怎么改")}</span><textarea rows="3" data-draft-instruction data-no-translate>${esc(request.instruction)}</textarea></label><p class="help" data-refine-reference></p><button type="button" class="btn btn-primary" data-refine-draft="${esc(plan.id)}" ${data().busy ? "disabled" : ""}>${UI().t("只修改选中的部分")}</button>${(plan.draftDiff || []).map((op) => `<div class="ai-diff"><div><span class="help">${UI().t("修改前")}</span><pre data-no-translate>${esc(display(op.before))}</pre></div><div><span class="help">${UI().t("修改后")}</span><pre data-no-translate>${esc(display(op.after))}</pre></div></div>`).join("")}</details>`;
  }
  async function saveDraftReport(plan,report,active=()=>true){
    flushPersist();
    const s=data();
    const next={...plan,writingReport:report};
    delete next.writingReportUnsaved;
    try{await root.TAStudioDrafts.keep(next,true);}
    catch(error){
      if(s!==ctx.state || !active())return;
      if(error.message==='草稿已在另一窗口更新，请重新打开。')throw error;
      plan.writingReport=report;plan.writingReportUnsaved=true;
      status('writing.reviewNotSaved');UI().toast(UI().t(error.message),{kind:'warning'});return;
    }
    if(s!==ctx.state || !active())return;
    const oldRevision=plan.draftRevision;
    plan.draftRevision=next.draftRevision;plan.writingReport=report;delete plan.writingReportUnsaved;delete plan.draftSaveError;
    if(root.TAStore.sameId(s.writingDraftId,plan.id) && s.writingDraftRevision===oldRevision)root.TAWritingSourceSession.attach(s,plan,true);
    status('writing.reviewReady');
  }
  async function retryDraftReport(plan){
    try{
      const current=await currentWritingDraft(plan);
      if(current!==plan || !plan.writingReportUnsaved || root.TAWritingSourceReview.forPlan(plan).stale)return;
      await saveDraftReport(plan,plan.writingReport);
    }catch(error){UI().toast(UI().t(error.message),{kind:'warning'});}
    finally{refresh();}
  }
  async function checkDraftSources(plan){
    plan=await currentWritingDraft(plan);
    if(!plan)return;
    const value=()=>plan.operations.find(op=>op.kind==='add' && op.path[0]==='characters')?.value;
    if(!value())return;
    const frozen=plan.creationInput?.writingSelections || [];
    const selected=root.TAWritingSourceSession.snapshot(root.TAStore.sameId(data().writingDraftId,plan.id)?data().writingSelections:frozen);
    if(!selected.length){UI().toast(UI().t('writing.selectToCheck'));return;}
    const input=root.TAWritingSourceReview.context(value(),selected);
    await execute('writing.review',async(signal,active)=>{
      const result=await root.NIJANModel.runTask('source-review',input,{signal,profileId:requestProfileId(),label:'writing.review'});
      if(!active())return;
      if(!data().plans.includes(plan) || plan.operations.some(op=>op.applied) ||
         !AI().same(input,root.TAWritingSourceReview.context(value(),selected)))throw Error('writing.stale');
      const report={...result,stamp:root.TAWritingSourceReview.stamp(input)};
      if(!AI().same(selected,frozen))report.writingSelections=selected;
      await saveDraftReport(plan,report,active);
    });
  }
  async function useWritingFinding(original,item){
    const plan=await currentWritingDraft(original,true);
    if(!plan)return;
    const report=root.TAWritingSourceReview.forPlan(plan);
    if(report.stale || !report.findings.some(row=>AI().same(row,item))){
      UI().toast(UI().t('writing.reviewOutdated'),{kind:'warning'});refresh();return;
    }
    const s=data(),sources=root.TAWritingSourceSession,selected=report.writingSelections || plan.creationInput.writingSelections;
    if(!AI().same(sources.snapshot(s.writingSelections),selected)){
      const decision=await root.TAWritingSourcePanel.chooseDraftSources(sources.snapshot(s.writingSelections),selected,true);
      if(decision!=='report-sources')return;
      try{
        if(plan.draftRevision && (await root.TAStudioDrafts.readCurrent(plan))?.revision!==plan.draftRevision)throw Error('writing.reviewOutdated');
      }catch(error){UI().toast(UI().t(error.message),{kind:'warning'});return;}
      if(s!==ctx.state || !root.TAStore.sameId(s.writingDraftId,plan.id))return;
      s.writingSelections=sources.snapshot(selected);sources.edited(s,plan);
    }
    const request=draftRequest(plan);request.fields=[item.field];request.reportStamp=report.stamp;
    request.instruction=UI().t('writing.reviseFrom',{source:item.sourceQuote,draft:item.draftQuote,note:item.note});
    persist();refresh();
    const editor=document.querySelector('[data-draft-editor="'+CSS.escape(plan.id)+'"]');
    if(editor){editor.open=true;editor.querySelector('[data-draft-instruction]')?.focus();}
  }
  function refinementRequest(plan) {
    const request = draftRequest(plan),
      source = plan.operations.find((op) => op.kind === "add"),
      character = plan.task === "create:character";
    const sourceSelection=root.TAStore.sameId(data().writingDraftId,plan.id) ? data().writingSelections : plan.creationInput?.writingSelections;
    const writingSelections=sourceSelection?.length ? root.TAWritingSourceSession.snapshot(sourceSelection) : [];
    const original = AI().copy(source.value),
      targets = character
        ? [
            {
              target: "character",
              id: original.id,
              name: original.name,
              fields: request.fields.slice(),
              value: original,
            },
          ]
        : original.entries
            .filter((entry) => hasId(request.entries,entry.id))
            .map((entry) => ({
              target: "entry",
              id: entry.id,
              name: entry.comment,
              fields: request.fields.slice(),
              value: AI().copy(entry),
            }));
    const s=data(), sameBatch=root.TAStore.sameId(s.creationBatchId,plan.batchId);
    const defaults=sameBatch?s.creationReferences:{cardId:'',bookId:''};
    const { cardId = defaults.cardId, bookId = defaults.bookId } = plan.creationInput?.detachedReferences?.length?defaults:plan.creationInput || {};
    const refCard = character ? original : root.TAStore.byId(lib().characters, cardId);
    const sourceBook = bookContent(root.TAStore.byId(lib().worldBooks,bookId),false);
    // A different batch or book must not silently replace a draft's saved
    // source (including an explicit empty choice). Within it the panel is live.
    const current=s.mode==='create' && sameBatch && root.TAStore.idKey(defaults.bookId)===root.TAStore.idKey(bookId);
    const options=scopeFor(bookId,current ? creationOptions(s) : plan.creationInput?.creationRefOptions);
    const creationInput={...(plan.creationInput || {modules:root.NIJANCreation.modulesForDraft(plan,s.plans)}),
      cardId,bookId,creationRefOptions:AI().copy(options),writingSelections};
    if(sameBatch && creationInput.detachedReferences){delete creationInput.detachedReferences;creationInput.castIds=[...s.creationCast];}
    const query=[current?s.brief:creationInput.brief,request.instruction].filter(Boolean).join('\n');
    const context = {
      instruction: request.instruction.trim(),
      ...(writingSelections.length ? {writingReferences:root.TAWritingSourceSession.request(writingSelections)} : {}),
      targets,
      bookId: character ? undefined : original.id,
      allowClear: false,
      reference: {card:cardContent(refCard),book:null},
      ...(sameBatch ? sessionGuidance(s) : {}),
      history: sameBatch ? AI().copy(s.creationHistory.slice(-16)) : [],
    };
    const {requestBook}=root.TAReferenceScope;
    if(character){
      context.reference.book=requestBook(sourceBook,query,[],options,'edit',context,requestProfileId(),writingSelections);
    }else{
      // Keep the draft and its edit targets separate from the external source.
      // Entry IDs are local to a book and must never select rows in its peer.
      context.reference.book=requestBook(bookContent(original,false),request.instruction,request.entries,{mode:'auto'},'edit',context,requestProfileId(),writingSelections);
      if(sourceBook && !root.TAStore.sameId(sourceBook.id,original.id)){
        context.reference.sourceBook=null;
        context.reference.sourceBook=requestBook(sourceBook,query,[],options,'edit',context,requestProfileId(),writingSelections);
      }
    }
    return {context,creationInput,original};
  }
  function paintRefinement(editor,plan) {
    if(!editor.open || !editor.isConnected || !plan)return;
    const {context}=refinementRequest(plan), t=UI().t;
    const {book,sourceBook}=context.reference;
    const lines=[book,sourceBook].filter(Boolean).map(value=>{
      const scope=AI().describeReference({book:value,card:null}).book;
      const details=[t('ref.count',scope)];
      if(scope.targets)details.push(t('ref.targets',{count:scope.targets}));
      if(scope.overLimit)details.push(t('ref.limit',{count:scope.fitEntries}));
      else if(scope.omitted)details.push(t(scope.mode==='auto'?'ref.omitted':'ref.manualOmitted',{count:scope.omitted}));
      return '<span data-no-translate>'+esc(scope.name)+'</span> · '+esc(details.join(' · '));
    });
    const hint=editor.querySelector('[data-refine-reference]');
    hint.innerHTML=lines.length ? esc(t('参考世界书'))+' · '+lines.join('<br>') : esc(t('未选参考世界书'));
    editor.querySelector('[data-refine-draft]').disabled=data().busy || !!(book?.scope.overLimit || sourceBook?.scope.overLimit);
  }
  async function refineDraft(plan) {
    const s=data();
    if(root.TAStore.sameId(s.creationBatchId,plan.batchId)?!sessions().checkReferences(s,plan.creationInput):plan.creationInput?.detachedReferences?.length){
      if(!root.TAStore.sameId(s.creationBatchId,plan.batchId))UI().toast(UI().t('资料库已更换，请重新选择参考资料后再生成。'),{kind:'warning'});
      return;
    }
    plan=await currentWritingDraft(plan);
    if(!plan)return;
    const request = draftRequest(plan),
      source = plan.operations.find((op) => op.kind === "add"),
      character = plan.task === "create:character";
    if (
      !request.instruction.trim() ||
      (character?request.fields:request.entries).some(key=>root.NIJANCreation.isLocked(plan,key)) ||
      !request.fields.length ||
      (!character && !request.entries.length)
    ) {
      UI().toast(UI().t("先选择要改的栏位或条目，并写下要求。"));
      return;
    }
    const {context,creationInput,original}=refinementRequest(plan);
    if(request.reportStamp && request.reportStamp!==root.TAWritingSourceReview.stamp(root.TAWritingSourceReview.context(source.value,creationInput.writingSelections))){
      UI().toast(UI().t('writing.reviewOutdated'),{kind:'warning'});refresh();return;
    }
    let revised=false;
    const completed=await execute("正在调整选中的样稿内容…", async (signal, active) => {
      const result = await root.NIJANModel.runTask("edit", context, {
        signal,profileId:requestProfileId(),writingSelections:creationInput.writingSelections,
        label: "样稿定向调整",draftId:plan.id,creationInput,
      });
      if (!active()) return;
      if (!data().plans.includes(plan) || !AI().same(source.value, original))
        throw new Error("样稿已变化，请重新提出修改要求。");
      revised=!!await applyRefinement(plan,result,context,creationInput,active);
    },plan.batchId);
    return completed && revised;
  }
  async function retryEditOmission(plan,item){
    const s=data(),profileId=requestProfileId(s);
    if(s.busy || !s.plans.includes(plan))return;
    let context;
    try{context=AI().retryEditOmission(lib(),plan,item);}
    catch(error){UI().toast(UI().t(error.message),{kind:'warning'});return;}
    const before=AI().copy(plan.operations);
    const completed=await execute('正在阅读选中内容，生成修改建议…',async(signal,active)=>{
      const result=await root.NIJANModel.runTask('edit',context,{signal,profileId,label:'定向改稿'});
      if(!active())return;
      if(!s.plans.includes(plan) || !AI().same(before,plan.operations))throw Error('pair.stale');
      Object.assign(plan,AI().mergeEditOmission(lib(),plan,item,result));
      status('studio.editsReady',{count:1});
    },s.creationBatchId,profileId);
    if(completed && UI().state.route==='studio'){
      const op=plan.operations.at(-1);
      document.querySelector('[data-operation="'+CSS.escape(op.key)+'"]')?.focus();
    }
  }
  async function applyRefinement(plan,result,context,creationInput,active){
      const virtual = AI().copy(lib()),
        ordered = data()
          .plans.filter(
            (row) =>
              root.TAStore.sameId(row.batchId,plan.batchId) && row.task.startsWith("create:"),
          )
          .sort(
            (a, b) =>
              Object.keys(AI().MODULES).indexOf(a.task.slice(7)) -
              Object.keys(AI().MODULES).indexOf(b.task.slice(7)),
          );
      for (const row of ordered) {
        const keys = row.operations
          .filter((op) => !op.applied)
          .map((op) => op.key);
        if (keys.length) AI().commit(virtual, AI().copy(row), keys);
      }
      const refined = root.NIJANCreation.refinePlan(
        virtual,
        plan,
        result,
        context,
        creationInput,
      );
      if(creationInput)refined.plan.creationInput=AI().copy(creationInput);
      if(refined.plan.writingReport)refined.plan.writingReport=root.TAWritingSourceReview.afterRevision(plan,refined.plan);
      delete refined.plan.writingReportUnsaved;
      if (!await protectDraft(refined.plan,true) || !active()) return;
      data().plans = data().plans.map((row) =>
        root.TAStore.sameId(row.id,plan.id) ? refined.plan : row,
      );
      if(root.TAStore.sameId(data().writingDraftId,plan.id))root.TAWritingSourceSession?.attach(data(),refined.plan,true);
      const feedback=refined.omitted?.length ? 'pair.draftPartial' :
        refined.count ? 'studio.draftFieldsReady' : '没有实际变化，保留当前样稿。';
      const vars={count:refined.count,omitted:refined.omitted?.length};
      if(root.TAStore.sameId(data().creationBatchId,plan.batchId)){
        rememberCreation('user',UI().t('studio.draftInstruction',{module:UI().t(AI().MODULES[plan.task.slice(7)]),instruction:context.instruction}));
        rememberCreation('assistant',UI().t(feedback,vars));
      }
      status(feedback,vars);
      return refined.plan;
  }
  function previewPlans() {
    const batches = new Map();
    const s=data(),p=s.pairSelection;
    s.plans.forEach((plan) => {
      if(plan.task==='pair-review'){
        if(s.mode!=='pair' || !sameChoice(plan.pair?.cardId,p?.cardId) || !sameChoice(plan.pair?.bookId,p?.bookId))return;
      }else if(s.mode==='pair' && plan.task!=='edit')return;
      const key = root.TAStore.idKey(plan.batchId) ?? plan.id;
      if (!batches.has(key)) batches.set(key, []);
      batches.get(key).push(plan);
    });
    return [...batches.values()].reverse().flat();
  }
  function batchPreviews(plans,s){
    const first=new Set(),counts=new Map(),bundle=root.TACreationBundle;
    for(const plan of plans){
      const id=root.TAStore.idKey(plan.batchId);
      if(id!==undefined && bundle.pending(plan))counts.set(id,(counts.get(id) || 0)+1);
    }
    const result=s.receipt?.bundle;
    const card=result && root.TAStore.byId(lib().characters,result.cardId);
    const packages=new Map();
    for(const plan of bundle.packPlans(plans,result)){
      const id=root.TAStore.idKey(plan.batchId);
      if(id===undefined)continue;
      if(!packages.has(id))packages.set(id,new Set());
      packages.get(id).add(plan.task);
    }
    const resultId=root.TAStore.idKey(result?.batchId);
    const transfer=id=>{
      const tasks=packages.get(id);
      if(!tasks || (tasks.size<2 && (counts.get(id) || 0)<2 && id!==resultId))return '';
      packages.delete(id);
      const button=(key,label)=>`<button type="button" class="btn btn-small" data-${key}="${esc(id)}" ${s.busy?'disabled':''}>${esc(UI().t(label))}</button>`;
      // A desktop character install accepts at most one standalone world book.
      const sync=root.nijanDesktop?.stSyncInspect && !['character','world','sections'].every(k=>tasks.has('create:'+k));
      return button('st-pack','导出酒馆单文件包')+(sync?button('bundle-sync','同步到本机酒馆'):'');
    };
    const action=(key,label)=>`<button type="button" class="btn btn-small" data-bundle-${key}>${esc(UI().t(label))}</button>`;
    const bar=result && s.mode!=='pair' ? `<div class="paper bundle-result" role="status"><strong>${esc(UI().t('整套草稿已采纳'))}</strong>
      ${card?action('open','打开角色卡')+action('png','一键导出成品 PNG'):''}${result.status?action('workshop','去状态栏工坊继续调'):''}
      ${counts.has(resultId)?'':transfer(resultId)}</div>` : '';
    return bar+plans.map(plan=>{
      if(plan.readOnlyContinuation){
        const kind=plan.task.slice(7),id=esc(plan.id),t=UI().t;
        return '<section class="ai-plan paper" data-plan="'+id+'" data-create-module="'+esc(kind)+'">'+
          '<h3>'+esc(t(AI().MODULES[kind]))+' · '+esc(t('根据较早草稿续写的独立预览'))+'</h3>'+
          '<p class="help">'+esc(t('同批角色卡或世界书已变化，请按新稿重跑此模块。'))+'</p>'+
          '<pre data-no-translate>'+esc(JSON.stringify(plan.result[kind],null,2))+'</pre>'+
          '<button type="button" class="btn" data-discard="'+id+'" '+(s.busy?'disabled':'')+'>'+esc(t('关闭这份预览'))+'</button></section>';
      }
      const id=root.TAStore.idKey(plan.batchId),offer=counts.get(id)>=2 && !first.has(id);
      first.add(id);
      const actions=(offer?`<button type="button" class="btn btn-primary" data-adopt-bundle="${esc(id)}" ${s.busy?'disabled':''}>${esc(UI().t('整套采纳并自动绑定'))}</button>`:'')+transfer(id);
      return (actions?'<div class="row">'+actions+'</div>':'')+
        (plan.separateContinuation?'<p class="banner">'+esc(UI().t('根据较早草稿续写的独立预览'))+'</p>':'')+
        root.TAStudioDrafts.delivery(plan)+preview(plan);
    }).join('');
  }
  function worldTestPlans(bookId) {
    // Only proposals from this session can be tested. Opening a world book does
    // not need to rehydrate the independent collection of AI creation drafts.
    let plans=ctx.state?.plans;
    if(!plans){
      try {const saved=JSON.parse(sessionStorage.getItem(KEY) || 'null');if(sessions().inLibrary(saved))plans=saved?.plans;}
      catch {return [];}
    }
    return Array.isArray(plans) ? plans.filter(plan=>root.TADialogueTestPanel.planBooks(plan)
      .some(id=>root.TAStore.sameId(id,bookId))).reverse() : [];
  }
  function findings() {
    const s = data();
    const matches=item=>root.NIJANReview.matches(item,s.cardId,s.bookId);
    const report=matches(s.review) ? s.review : (lib().settings.aiReviews || []).findLast(matches);
    if (!report) return '<p class="help">检查只生成报告，原文保持原样。</p>';
    s.review = report;
    const changed = root.NIJANReview.changed(report,reviewReference());
    return `${changed ? '<p class="banner">报告基于之前的稿件或检查范围，请重新检查。</p>' : ""}<div id="ai-review-report">${root.NIJANReview.html(report, lib())}</div>`;
  }
  function openSource(source, report) {
    const s = data();
    if (source.readOnly || !["character","entry"].includes(source.target)) return;
    const liveBook = root.TAStore.byId(lib().worldBooks,source.bookId);
    const target =
      source.target === "character"
        ? root.TAStore.byId(lib().characters, source.id)
        : root.TAStore.byId(liveBook?.entries,source.id);
    const dictionary =
      source.target === "character" ? AI().CARD_FIELDS : AI().ENTRY_FIELDS;
    if (
      !target ||
      !Object.prototype.hasOwnProperty.call(dictionary, source.field)
    ) {
      UI().toast(UI().t("原条目或栏位已不存在，请重新检查。"));
      return;
    }
    s.selection = null;
    s.allowClear = false;
    s.mode = "pair";s.preciseOpen=true;
    s.targetQuery = "";
    s.focusField = source.field;
    if (source.target === "character") {
      s.kind = "character";
      s.cardId = target.id;
      s.cardFields = [source.field];
    } else {
      s.kind = "world";
      s.bookId = liveBook.id;
      s.entries = [target.id];
      s.focus = target.id;
      s.entryFields = [source.field];
    }
    selectPairTarget(s,s.instruction);
    s.sourceLocation = {...source,id:target.id,bookId:liveBook?.id ?? source.bookId,pending:true};
    s.sourceReport = report ? AI().copy(report) : null;
    status('studio.sourceLocated',{location:source.label});
    persist();
    if (UI().state.route === "studio") refresh();
    else UI().go("studio");
  }
  function returnToReview() {
    const s = data(),
      report = s.sourceReport;
    if (!report) return;
    s.cardId = report.cardId ?? "";
    s.bookId = report.bookId ?? "";
    s.entries = report.entryIds || [];
    s.reviewAll = !report.entryIds;
    s.review = report;
    s.allowClear = false;
    s.mode = "review";
    s.sourceLocation = null;
    status("已返回检查报告。");
    persist();
    refresh();
  }
  function progressLabel(record){
    return ({waiting:record.httpStatus?'已连接，正在等待首个数据包':'等待接口响应',
      receiving:'正在接收接口数据',reasoning:'正在接收推理',writing:'正在接收正文'})[record.phase] || '接收中';
  }
  function openTaskReply(id){
    ctx.taskRecordId=id;
    UI().go('studio');
    const log=document.querySelector('.ai-task-log');
    if(!log)return;
    log.open=true;
    paintRecord();
    const raw=log.querySelector('[data-task-output]')?.closest('details');
    if(raw){raw.open=true;raw.querySelector('summary')?.focus();}
  }
  function paintRecord() {
    const host = document.getElementById("ai-task-record");
    if (!host) return;
    const log=host.closest('.ai-task-log'),s=data();
    if(log)log.ontoggle=()=>{if(log.open)paintRecord();};
    if(log && !log.open && !s.failedRecordId && !s.creationFailures?.length)return;
    // Reasoning-only failures have no continuation snapshot. Show their
    // controls alongside the failed task even while history is collapsed.
    const records=root.NIJANModel.history();
    for(const panel of document.querySelectorAll('[data-failed-recovery],[data-batch-issue]')){
      if(panel.querySelector('[data-reasoning-recovery]'))continue;
      const kind=panel.dataset.batchIssue;
      const id=kind?s.creationFailures?.find(row=>row.kind===kind && root.TAStore.sameId(row.batchId,s.creationBatchId))?.recordId:s.failedRecordId;
      const record=id && records.find(row=>row.id===id);
      if(record?.emptyReason==='reasoning')root.TACreativeRecovery.mountActions(panel,record,s.busy);
    }
    if(log){
      if(!log.open)return;
      const paste=log.querySelector('[data-task-paste]');
      if(paste && !paste.firstChild)root.TACreativeRecovery.mountPaste(paste);
    }
    const selected =
      records.find((record) => record.id === ctx.taskRecordId) ||
      records[records.length - 1];
    if (!selected) {
      if(host.querySelector('select') || !host.firstChild)host.innerHTML='<p class="help">'+esc(UI().t('本次打开还没有模型请求。'))+'</p>';
      return;
    }
    const statuses = {
      running: progressLabel(selected),
      received: "正在校验",
      validated: "已校验",
      partial: "部分内容可用",
      received_raw: "已接收正文",
      needs_input: "等待补充",
      cancelled: "已停止",
      error: "未完成",
    };
    const select = host.querySelector("select");
    const language=root.TAI18n?.prefs.lang;
    const recordKeys=JSON.stringify([language,records.map(record=>[record.id,record.label,record.task,record.startedAt])]);
    if (!select || host.dataset.recordKeys !== recordKeys) {
      host.dataset.recordKeys = recordKeys;
      const translated=key=>esc(UI().t(key));
      const options=records.map(record=>{
        const started=new Date(record.startedAt);
        const when=Number.isFinite(started.getTime()) ? ' · '+started.toLocaleTimeString(language) : '';
        return `<option value="${esc(record.id)}">${esc(root.NIJANModel.taskLabel(record.task,record.label)+when)}</option>`;
      });
      host.innerHTML=`<label class="field"><span class="field-label">${translated('查看哪一次任务')}</span><select id="ai-task-select" data-no-translate>${options.join('')}</select></label>
        <p data-task-status data-no-translate class="help"></p><div data-task-recovery></div><div data-task-readable></div>
        <details><summary>${translated('本次输入范围')}</summary><pre class="ai-model-thought" data-task-scope data-no-translate></pre></details>
        <details><summary>${translated('模型返回的思考')}</summary><pre class="ai-model-thought" data-task-thought data-no-translate></pre></details>
        <details><summary>${translated('原始结果（排查用）')}</summary><pre class="ai-model-thought" data-task-output data-no-translate></pre></details>`;
      host.querySelector("select").onchange = (event) => {
        ctx.taskRecordId = event.target.value;
        paintRecord();
      };
    }
    host.querySelector("select").value = selected.id;
    const statusKey=Object.hasOwn(statuses,selected.status) ? statuses[selected.status] : selected.status || (selected.output ? '已接收正文' : '未完成');
    const statusParts=[UI().t(statusKey)];
    for(const value of [selected.profileName,selected.provider,selected.model])
      if(typeof value==='string' && value.trim())statusParts.push(value);
    const usage=root.NIJANModel.usageLabel(selected.usageStats || selected.usage);
    if(usage)statusParts.push(usage);
    if(selected.bytesReceived)statusParts.push(UI().t('已接收')+' '+(selected.bytesReceived<1024 ? selected.bytesReceived+' B' : (selected.bytesReceived/1024).toFixed(1)+' KiB'));
    if(selected.reasoningEffort && selected.reasoningEffort!=='auto')statusParts.push(UI().t('推理强度')+' '+selected.reasoningEffort);
    if(selected.transportNote)statusParts.push(UI().t(selected.transportNote));
    if(selected.error)statusParts.push(selected.errorCode==='pair-validation'?UI().t(selected.error):root.TACreativeRecovery.recordError(selected));
    if(selected.archiveWarning)statusParts.push(UI().t(selected.archiveWarning));
    host.querySelector("[data-task-status]").textContent=statusParts.filter(Boolean).join(' · ');
    host.querySelector("[data-task-thought]").textContent =
      selected.reasoning || UI().t(selected.emptyReason==='reasoning' ? '接口只返回了推理，没有写作正文。' :
        selected.reasoning===undefined && selected.output ? '本机返回记录保存了当时收到的正文。' : '这个模型没有返回可显示的思考。');
    host.querySelector("[data-task-output]").textContent =
      selected.output || UI().t("尚未返回结果。");
    host.querySelector("[data-task-scope]").textContent =
      selected.scope || UI().t("旧记录没有保存输入范围。");
    root.TACreativeRecovery.mountRecord(host.querySelector('[data-task-recovery]'),selected,records,()=>{
      const state=data(),receipt=state.receipt;
      return receipt?.draft ? [...state.plans,{...receipt.draft,operations:receipt.operations}] : state.plans;
    },data().busy);
    const readable = host.querySelector("[data-task-readable]");
    if (
      selected.task === "review" &&
      selected.status === "validated" &&
      selected.result?.items
    ) {
      const source = JSON.parse(selected.reviewSource || "{}");
      root.NIJANReview.mount(
        readable,
        {
          items: selected.result.items,
          source: selected.reviewSource,
          cardId: source.card?.id ?? null,
          bookId: source.book?.id ?? null,
          entryIds: source.book?.scope?.entryIds || null,
        },
        lib(),
      );
    } else readable.replaceChildren();
  }

  return {
    draftRequest, draftEditor, retryDraftReport, checkDraftSources, useWritingFinding, paintRefinement,
    refineDraft, applyRefinement, retryEditOmission, previewPlans, batchPreviews, worldTestPlans, findings,
    openSource, returnToReview, progressLabel, openTaskReply, paintRecord,
  };
}

const {
  draftRequest, draftEditor, retryDraftReport, checkDraftSources, useWritingFinding, paintRefinement,
  refineDraft, applyRefinement, retryEditOmission, previewPlans, batchPreviews, worldTestPlans, findings,
  openSource, returnToReview, progressLabel, openTaskReply, paintRecord,
} = createStudioReview(studioSession);
