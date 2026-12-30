// Propose, inspect and apply changes to existing work and individual draft fields.
function currentPair(s){
  const p=root.TAPairReviewPanel.selection(s,lib());
  if(!sameChoice(s.bookId,p.bookId) || !sameChoice(s.cardId,p.cardId))syncPairSelection(s,p);
  return p;
}
function syncPairSelection(s,p){
  const meta=s.continuing?s.project:s.refineProject;
  const bound=meta?.boundWorks;
  const switched=bound && ((bound.characterId!=null && !sameChoice(bound.characterId,p.cardId)) ||
    (bound.bookId!=null && !sameChoice(bound.bookId,p.bookId)));
  const detached=s.detachedTarget || meta?.status==='adopted' && bound.characterId==null && bound.bookId==null;
  if(switched || (s.continuing || detached) && (!sameChoice(bound?.characterId,p.cardId) || !sameChoice(bound?.bookId,p.bookId))){
    // Never apply a different work's consensus to newly selected manuscripts.
    if(s.continuing)s.continuationMessages=s.pairMessages;
    sessions().switchWriting(s,'refineProject');
    s.writingSelections=[];s.writingDraftId=null;s.writingDraftRevision=null;s.writingSelectionEdited=false;
    s.continuing=false;s.refineProject=null;s.pairMessages=[];delete s.detachedTarget;delete p.batch;delete p.batchOff;
  }
  if(s.mode==='pair')ensureProject(s);
  if(!sameChoice(s.bookId,p.bookId)){s.entries=[];s.focus='';}
  if(!sameChoice(s.cardId,p.cardId) || !sameChoice(s.bookId,p.bookId))s.instruction='';
  s.cardId=p.cardId;s.bookId=p.bookId;s.selection=null;s.allowClear=false;s.selectionStale=false;
  if(!root.TAStore.byId(lib().worldBooks,p.bookId))s.kind='character';
  else if(!root.TAStore.byId(lib().characters,p.cardId))s.kind='world';
}
function selectPairTarget(s,note=''){
  const character=s.kind==='character';
  const writeScope=character || s.entries.length ? {
    cardFields:character?[...s.cardFields]:[],entryIds:character?[]:[...s.entries],allowAddEntries:false,
  } : null;
  s.pairSelection={cardId:s.cardId,bookId:s.bookId,entries:null,manualBook:true,note,writeScope,profileId:s.pairSelection?.profileId ?? s.profileId};
  syncPairSelection(s,s.pairSelection);
}
function markRefined(s,plan){
  const meta=s.refineProject;
  if(!meta || !sameChoice(plan.pair.cardId,s.pairSelection?.cardId) || !sameChoice(plan.pair.bookId,s.pairSelection?.bookId))return;
  meta.status='adopted';
  noteAcceptance(meta,plan.result.summary);
}
function createStudioEdits(ctx) {
  function openPair(kind,id,options={}) {
    const s=data();
    flushPersist();
    if(typeof ctx.openingDraft==='object')ctx.openingDraft=false;
    s.allowClear=false;s.preciseOpen=false;
    root.TAPairReviewPanel.openWork(s,lib(),kind,id);
    if(options.note!==undefined)Object.assign(s.pairSelection,{note:options.note,entries:null,
      writeScope:{cardFields:['description'],entryIds:[],allowAddEntries:false}});
    syncPairSelection(s,s.pairSelection);
    if(!ctx.controller)s.status='';
    persist();UI().go('studio');
  }
  // Kept locally with interrupted requests, outside the model's input.
  function pairRevision(plan){
    return {planId:plan.id,revision:plan.pair.revision ?? plan.id,
      states:plan.operations.map(op=>op.applied?'applied':op.rejected?'rejected':'pending')};
  }
  function initialPairRevision(context){
    const {idKey}=root.TAStore;
    const ids=!context.book || context.book.scope.mode==='full'?null:context.book.entries.map(row=>idKey(row.id));
    // An empty list is a guard too. A later first preview must survive an
    // interrupted request made when the scope was still empty.
    const initial=data().plans.filter(({task,pair})=>task==='pair-review' && !Object.hasOwn(pair,'recoveredFrom') &&
      sameChoice(pair.cardId,context.card?.id) && sameChoice(pair.bookId,context.book?.id) &&
      AI().same(pair.writeScope ?? null,context.writeScope ?? null) &&
      pair.intent===context.intent && AI().same(pair.entryIds?.map(idKey) ?? null,ids)).map(pairRevision);
    return {initial};
  }
  function savePairResult(context,result,guard,sourceId,writingSelections){
    const s=data(),core=root.TAPairReview;
    const fresh=core.proposal(lib(),context,result,root.TAStore.uid);
    if(writingSelections?.length){
      root.TAWritingSourceSession.restoreEdits(fresh.operations,{writingSelections});
      if(fresh.operations.some(op=>op.kind==='add-entry' && /\[\[QV_PIN:\d+\]\]/.test(JSON.stringify(op.value))))throw Error('writing.invalidSelection');
    }
    const scope=JSON.stringify(['pair-review',fresh.pair.cardId,fresh.pair.bookId,context.intent,fresh.pair.entryIds,fresh.pair.writeScope ?? null]);
    if(guard?.unlocked){rememberPlan(fresh,fresh.result,'retry:'+fresh.id);return fresh;}
    if(!context.rewrite && !context.previousProposal){
      // Pre-guard recovery records cannot prove ownership of an existing preview.
      if(!AI().same(guard ?? {initial:[]},initialPairRevision(context))){
        fresh.pair.recoveredFrom=sourceId ?? null;
        rememberPlan(fresh,fresh.result,'recovery:'+fresh.id);return fresh;
      }
      rememberPlan(fresh,fresh.result,scope);return fresh;
    }
    if(root.TAStore.idKey(guard?.planId)===undefined)throw Error('pair.stale');
    const prior=root.TAStore.byId(s.plans,guard.planId);
    if(prior?.task!=='pair-review' || !AI().same(guard,pairRevision(prior)))throw Error('pair.stale');
    const {index,retry}=context.rewrite ?? {};
    if(retry){
      const item=prior.result.omittedDetails?.find(d=>d.number===retry.number && d.reason===retry.reason);
      Object.assign(prior,core.mergeOmitted(prior,fresh,item));persist();return prior;
    }
    const combined=core.combine(prior,fresh,index);
    combined.pair.revision=root.TAStore.uid('review');
    if(Object.hasOwn(prior.pair,'recoveredFrom'))combined.pair.recoveredFrom=prior.pair.recoveredFrom;
    // Keep the original proposal id and operation keys so Undo still finds them.
    Object.assign(prior,combined);
    if(index===undefined){
      if(!Object.hasOwn(prior.pair,'recoveredFrom'))prior.scope=scope;
      delete prior.followUpNote;delete prior.rewriteNotes;
    }else if(prior.rewriteNotes)delete prior.rewriteNotes[index];
    persist();return prior;
  }
  async function requestPair(intent,previous,indices,options={}) {
    const s=data(),p=root.TAPairReviewPanel.selection(s,lib());
    let context,lockTargets;
    try {
      const selected=()=>[root.TAStore.byId(lib().characters,p.cardId),root.TAStore.byId(lib().worldBooks,p.bookId)];
      const [beforeCard,beforeBook]=selected();
      const note=[previous?.request ?? p.note,options.followUpInstruction,options.clarifications?.correction,
        ...(options.clarifications?.questions || []).map(q=>q.answer)].filter(Boolean).join('\n');
      lockTargets=root.TAWorkLocks.matching(beforeCard,beforeBook,note,p.entries);
      if(!options.retryOmitted && !options.unlocked && !await root.TAWorkLocks.preflight(beforeCard,beforeBook,note,p.entries))return;
      if(s!==data() || s.mode!=='pair' || ctx.controller || !sameChoice(beforeCard?.id,p.cardId) ||
          !sameChoice(beforeBook?.id,p.bookId))throw Error('pair.stale');
      const [card,book]=selected();
      const rewrite=options.rewriteIndex!==undefined,followUp=rewrite || !!options.retryOmitted || !!options.followUpInstruction,prior=previous?.pair;
      let range=p.entries;
      if(prior && (!s.plans.includes(previous) || !sameChoice(prior.cardId,card?.id) ||
        !sameChoice(prior.bookId,book?.id)))throw Error('pair.stale');
      if(followUp && prior.entryIds!==null){
        const key=root.TAStore.idKey,reviewed=new Set(prior.entryIds.map(key)),selected=range===null?null:new Set(range.map(key));
        for(const op of previous.operations)if(op.kind==='add-entry' && op.applied)reviewed.add(key(op.value.id));
        range=book.entries.filter(e=>reviewed.has(key(e.id)) && (!selected || selected.has(key(e.id)))).map(e=>e.id);
      }
      context={...root.TAPairReview.manuscripts(card,book,range,followUp,p.writeScope),...sessionGuidance(s),intent,instruction:previous?.request ?? p.note.trim(),language:document.documentElement.lang || 'en'};
      if(previous?.batchReview && !context.writeScope)context.writeScope=prior.writeScope;
      if(prior && !root.TAPairReview.sameWriteScope(prior.writeScope,context.writeScope,previous))throw Error('pair.stale');
      if(s.writingSelections.some(row=>row.parts.length))context.writingReferences=root.TAWritingSourceSession.request(s.writingSelections);
      if(prior?.clarifications || options.clarifications)context.clarifications=options.clarifications ?? prior.clarifications;
      if(options.retryOmitted){const {sessionMemoryDigest,authoringPresets,writingReferences,clarifications,language}=context;
        context={...root.TAPairReview.retryOmitted(previous,options.retryOmitted,options.followUpInstruction || '',context),
          intent:prior.intent,instruction:previous.request,language,...(sessionMemoryDigest && {sessionMemoryDigest}),...(authoringPresets && {authoringPresets}),...(writingReferences && {writingReferences}),...(clarifications && {clarifications})};
      }else if(options.unlocked){
        Object.assign(context,root.TAPairReview.retryLocked(context,options.unlocked,UI().t('只改这一项，保留其他内容。')));
      }else if(rewrite){
        Object.assign(context,root.TAPairReview.rewrite(previous,options.rewriteIndex,options.followUpInstruction,context));
      }else if(followUp){
        Object.assign(context,root.TAPairReview.followup(previous,options.followUpInstruction));
      }else if(previous){
        const pair=previous.pair;
        const currentIds=!context.book || context.book.scope.mode==='full'?null:context.book.entries.map(entry=>entry.id);
        if(!AI().same(currentIds?.map(root.TAStore.idKey),pair.entryIds?.map(root.TAStore.idKey)))throw Error('pair.stale');
        if(!options.clarifications){
          if(!indices?.length)throw Error('pair.pickAdvice');
          root.TAPairReview.checkSources(lib(),previous,indices);
          context.selectedAdvice=indices.map(i=>{const {title,advice,sources}=previous.result.suggestions[i];return {title,advice,sources};});
        }
      }
    } catch(error){UI().toast(UI().t(error.message),{kind:'warning'});return;}
    const guard=options.unlocked ? {unlocked:true} : context.rewrite || context.previousProposal ? pairRevision(previous) : initialPairRevision(context);
    const profileId=options.profileId ?? p.profileId;let created;
    const project=ensureProject(s),writingSelections=structuredClone(s.writingSelections);
    // openWork may mutate the picker in place while the provider responds.
    const origin={...s,pairSelection:structuredClone(p),writingSelections,pairMessages:[...s.pairMessages || []]};
    const target={libraryIdentity:s.libraryIdentity,sessionId:project.id,cardId:p.cardId,bookId:p.bookId};
    const here=()=>s===ctx.state && s.mode==='pair' && s[sessionSlot(s)]===project &&
      sameChoice(s.pairSelection?.cardId,target.cardId) && sameChoice(s.pairSelection?.bookId,target.bookId);
    project.explicit=true;
    if(intent==='revise' && !context.rewrite && !context.previousProposal && !options.unlocked && root.TAPairBatchPanel.wants(p,context,profileId,lockTargets))
      return root.TAPairBatchPanel.plan(p,context,profileId,writingSelections,execute,here,persist,s);
    await execute('pair.running',async(signal,active)=>{
      const result=await root.NIJANModel.runTask('pair-review',context,{signal,profileId,writingSelections,label:'pair.title',workBatch:guard});
      if(!active())return;
      created=savePairResult(context,result,guard,root.NIJANModel.recordFor?.(signal)?.id,writingSelections);
      const response=[result.summary || result.understanding,...(result.suggestions || []).map(item=>item.title+' · '+item.advice),
        ...(result.questions || []).map(item=>item.question)].filter(Boolean).join('\n');
      const messages=[{role:'user',kind:'pair',text:options.retryOmitted ? [UI().t('只重拟这条'),options.retryOmitted.title].filter(Boolean).join(' · ') :
        context.followUpInstruction || context.instruction || UI().t('pair.title')},
        {role:'assistant',kind:'pair',text:response || UI().t('pair.ready')}];
      target.planId=created.id;
      if(here()){
        (s.pairMessages??=[]).push(...messages);
        if(s.continuing)s.continuationMessages=s.pairMessages;
        status('pair.ready');
      }else{
        origin.plans=s.plans;origin.pairMessages.push(...messages);
        if(s.project===project)s.continuationMessages=origin.pairMessages;
        if(s.refineProject===project || s.continuing && s.project===project)s.pairMessages=origin.pairMessages;
        queueSession(ctx,origin);
        if(s.status==='pair.running')s.status='';
      }
    },s.creationBatchId,profileId);
    if(!created)return;
    const showResult=()=>{
      const panel=document.querySelector('[data-plan="'+CSS.escape(created.id)+'"]');
      if(!panel)return false;
      const target=context.rewrite ? panel.querySelector('[data-pair-index="'+context.rewrite.index+'"]') : panel;
      if(!target)return false;
      target.tabIndex=-1;target.focus({preventScroll:true});target.scrollIntoView({block:'nearest'});return true;
    };
    if(UI().state.route==='studio' && here() && showResult())return;
    UI().toast([created.pair.cardName,created.pair.bookName].filter(Boolean).join(' × '),{id:'pair-review-result',kind:'success',title:UI().t('pair.ready'),
      action:{label:UI().t('pair.openResult'),onClick:async()=>{
        if(ctx.controller || ctx.openingDraft)return UI().toast(UI().t('已有任务正在运行，可先打开其他栏目。'),{kind:'warning'});
        if(target.libraryIdentity!==root.TALibraryDB.identity())return UI().toast(UI().t('pair.stale'),{kind:'warning'});
        if(here() && sessions().resultMatches(s,target))await UI().go('studio');
        else if(!await switchSession(ctx,target.sessionId,null,target))return;
        showResult();
      }}});
  }
  async function rewriteUnlocked(plan,hit){
    const s=data(),character=hit.target==='character';
    if(s.busy || !s.plans.includes(plan))throw Error('pair.stale');
    const book=root.TAStore.byId(lib().worldBooks,plan.editBookId);
    const row=root.TAStore.byId(character?lib().characters:book?.entries,hit.id);
    if(!row || !Object.hasOwn(character?AI().CARD_FIELDS:AI().ENTRY_FIELDS,hit.field))throw Error('pair.stale');
    const context={instruction:[plan.request,UI().t('只改这一项，保留其他内容。')].filter(Boolean).join('\n'),
      bookId:book?.id,targets:[{target:hit.target,id:row.id,name:row.name ?? row.comment,fields:[hit.field],
        value:root.TAPairReview.project(row,hit.target)}],reference:{card:null,book:null},allowClear:false,
      ...AI().lockContext(character?row:null,character?null:{entries:[row]})};
    await execute('正在阅读选中内容，生成修改建议…',async(signal,active)=>{
      const result=await root.NIJANModel.runTask('edit',context,{signal,profileId:requestProfileId(s),label:'定向改稿'});
      if(!active())return;
      const next=AI().proposal(lib(),'edit',result,context);
      next.editBookId=book?.id;
      rememberPlan(next,result,'retry:'+next.id);
      status('studio.editsReady',{count:next.operations.length});
    });
  }
  async function revise() {
    const s = data();
    if(!sessions().selectionValid(s,card(),book())){
      UI().toast(UI().t(sessions().staleSelection),{kind:'warning'});return;
    }
    const instruction=s.instruction.trim(), context=editContext(instruction), scope=scopeKey();
    if (!instruction || !context.targets.length) {
      UI().toast(UI().t("先勾选要修改的条目或栏位，并写下要求。"));
      return;
    }
    if (requestTooLarge(context)) {
      UI().toast(UI().t('ref.limit', {count:context.reference.book?.scope.fitEntries || 0}), {kind:'warning'});
      return;
    }
    if(s.writingSelections.some(row=>row.parts.length)){
      context.writingReferences=root.TAWritingSourceSession.request(s.writingSelections);
      // Keep exactly the entries shown in the scope preview. Added passages
      // and the anchor instruction must both fit in the actual wire budget.
      const model=root.NIJANModel,limit=model.requestLimit(undefined,requestProfileId(s)),json=JSON.stringify(context);
      if(json.length>limit || model.editEnvelopeSize(context,'edit',requestProfileId(s))+root.TAReferenceScope.escapedLength(json)>limit){
        UI().toast(UI().t('writing.tooMuch'),{kind:'warning'});
        return;
      }
    }
    await execute("正在阅读选中内容，生成修改建议…", async (signal, active) => {
      s.history.push({ role: "user", scope, text: instruction });
      const result = await root.NIJANModel.runTask("edit", context, {
        signal,profileId:requestProfileId(s),writingSelections:s.writingSelections,label:"定向改稿"});
      if (!active()) return;
      const plan = AI().proposal(lib(), "edit", result, context);
      plan.editBookId=context.bookId;
      rememberPlan(plan, result, scope);
      s.history.push({
        role: "assistant",
        scope,
        text: plan.operations.length ? UI().t('studio.editsReady',{count:plan.operations.length}) : UI().t('模型未提出实际修改，原稿保持原样。'),
      });
      status(plan.operations.length ? 'studio.editsReady' : '模型未提出实际修改，原稿保持原样。',{count:plan.operations.length});
    });
  }

  async function review() {
    const context = reviewReference();
    if (data().entries.length && !data().reviewAll && !context.book?.entries.length) {
      UI().toast(UI().t("目标已不存在，请重新选择。"),{kind:'warning'});
      return;
    }
    if (!context.card && !context.book) {
      UI().toast(UI().t("先选一张角色卡或一本世界书。"));
      return;
    }
    await execute("正在对照原文检查…", async (signal, active) => {
      const result = await root.NIJANModel.runTask("review", context, {
        signal,profileId:data().profileId,
        label: "逻辑与人设检查",
      });
      if (!active()) return;
      const report = {
        id: root.TAStore.uid("review"),
        cardId: context.card && context.card.id,
        bookId: context.book && context.book.id,
        source: JSON.stringify(context),
        entryIds: context.book?.scope?.entryIds || null,
        createdAt: new Date().toISOString(),
        items: result.items,
      };
      data().review = report;
      const saved = lib().settings.aiReviews || [];
      lib().settings.aiReviews = saved.concat(report).slice(-10);
      UI().markDirty('settings');
      status(result.items.length ? 'studio.reviewFindings' : '检查完成，未发现有原文证据支持的冲突。',{count:result.items.length});
    });
  }
  function trackSelection(operations, reverse = false, s=data()) {
    const selection=s.selection;
    if (!selection) return;
    const op = operations.find(
      (item) =>
        item.kind === "set" &&
        (s.kind==='world'
          ? item.path[0]==='worldBooks' && root.TAStore.sameId(item.id,s.bookId) && root.TAStore.sameId(item.entryId,selection.id)
          : item.path[0]==='characters' && root.TAStore.sameId(item.id,selection.id)) &&
        item.field === selection.field,
    );
    if (!op) return;
    const before = reverse ? op.after : op.before,
      after = reverse ? op.before : op.after;
    if (typeof before !== "string" || typeof after !== "string") {
      s.selection = null;
      return;
    }
    const prefix = before.slice(0, selection.start),
      suffix = before.slice(selection.end);
    if (
      before.slice(selection.start, selection.end) !== selection.text ||
      !after.startsWith(prefix) ||
      !after.endsWith(suffix)
    ) {
      s.selection = null;
      return;
    }
    const end = after.length - suffix.length;
    s.selectionSource=after;
    s.selection =
      end > selection.start
        ? Object.assign({}, selection, {
            end,
            text: after.slice(selection.start, end),
          })
        : null;
  }
  async function apply(plan,keys,reason,propagateError=false,{manual,external=false}={}) {
    const s=data(),unlock=lockDraftForm(),bundle=root.TACreationBundle;
    let change;
    try {
      if(!external)change=await ctx.beginCommit(s,manual);
      let review, selectedKeys = keys || plan.operations.filter((op) => !op.applied && !op.rejected).map((op) => op.key);
      if(plan.task==='create:sections'){
        const ops=plan.operations.filter(op=>!op.applied && !op.rejected && selectedKeys.includes(op.key));
        review=await bundle.resolveSectionConflicts(lib(),ops,UI().t,[plan]);
        if(!review || s!==data() || !s.plans.includes(plan))return null;
        selectedKeys=ops.filter(op=>!review.excludedKeys.has(op.key)).map(op=>op.key);
        if(!selectedKeys.length && review.excludedKeys.size){
          bundle.markSkipped([plan],review.skipped);
          if(review.skipped.size)bindAdoption(s,plan.batchId);
          status('已保留现有段落预设，未覆盖旧内容。');persist();refresh();return null;
        }
      }
      // A single reply set cannot use the bundle's pending or skipped sources.
      if(plan.task==='create:quick' && selectedKeys.length && !root.TACreationAssist.quickSourcesAvailable(plan))
        throw new Error('参考作品或条目已移除。请重新选择参考资料，再生成这套回复。');
      const receipt=await root.TAHistory.apply(plan,selectedKeys,reason,{
        session:change && ((next,receipt)=>change.prepare(next,receipt,[plan],undefined,review?.skipped)),
      });
      if(review)bundle.markSkipped([plan],review.skipped);
      if(external)receipt.external=true;
      else if(['edit','pair-review'].includes(plan.task) && root.TAStore.sameId(s.receipt?.proposalId,plan.id))
        receipt.previous=s.receipt;
      s.receipt=receipt;
      const work=root.TAStudioDrafts.libraryItem(plan);
      if(plan.task.startsWith('create:')){
        // The preview may be dismissed before the author chooses Undo.
        const {operations,...draft}=plan;
        receipt.draft=draft;
      }
      if(!change && !external){
        trackSelection(receipt.operations);
        if(manual && s.manualEdits[manual.key]===manual.value)delete s.manualEdits[manual.key];
      }
      for(const op of plan.operations){
        if(!op.applied || op.kind!=='add')continue;
        if(op.path[0]==='characters')UI().state.sel.character=op.value.id;
        if(op.path[0]==='worldBooks')UI().state.sel.book=op.value.id;
      }
      if(external)saveSession(s);
      else finishCommit(s,change,UI().state.save==='error' ? '内容已应用，但本地存储保存失败，请先导出备份。' : 'studio.editsApplied',{count:receipt.operations.length});
      refresh();
      if(work){
        UI().toast(work.name,{id:'ai-apply',kind:'success',title:UI().t('已收入作品库'),action:{label:UI().t('打开已收录作品'),onClick:()=>root.TAStudioDrafts.openWork(plan)}});
      }else UI().toast(UI().t('修改已写入对应栏位。'), { id: 'ai-apply', kind: 'success', title: UI().t('修改已保存'), action: { label: UI().t('撤销'), onClick: () => {
        if (data().receipt === receipt) undo();
        else UI().toast(UI().t('请使用当前预览中的撤销按钮。'));
      } } });
      return receipt;
    } catch (error) {
      if(!external && error.lockedSkipped?.length){plan.lockedSkipped=error.lockedSkipped;persist();refresh();}
      if(error.code==='session-conflict')sessionError(ctx,s,change?.meta ?? error.meta,error);
      if(propagateError)throw error;
      if(error.code!=='session-conflict')UI().toast(UI().t(error.message));
      return null;
    }finally{unlock();}
  }

  async function undo() {
    const s=data(),receipt=s.receipt,unlock=lockDraftForm();
    let change;
    try {
      if(!receipt?.external)change=await ctx.beginCommit(s);
      if(!receipt || receipt!==s.receipt)return;
      if(receipt.sessionBefore && !change)throw Error('资料库已变化，请重新打开。');
      if(receipt.bundle)await undoBundle(s,change);
      else{
        const next = AI().copy(lib()), plan = root.TAStore.byId(s.plans,s.receipt.proposalId);
        const copy = plan ? AI().copy(plan) : s.receipt.draft && {...s.receipt.draft,operations:AI().copy(s.receipt.operations)};
        AI().undo(next,s.receipt,copy);
        const draft=root.TAStudioDrafts.onUndo(copy);
        if(draft)copy.draftRevision=draft.row.revision;
        const pending=plan?s.plans.map(p=>p===plan?copy:p):copy?[...s.plans,copy]:s.plans;
        await UI().commitLibrary(next,[],false,draft,{session:change?.prepare(next,receipt,[],pending),forbidBoundDeletion:AI().addedWorks(receipt)});
        if (copy) {
          if(plan)Object.assign(plan,copy);
          else s.plans.push(copy);
        }
      }
      if(!change && !receipt.external)trackSelection(receipt.operations,true);
      s.receipt = s.receipt.previous ?? null;
      if(receipt.external)saveSession(s);
      else finishCommit(s,change,"已撤销上一次应用。");
      // The Undo toast follows the author across pages. Rebind the visible editor
      // to the committed records before it accepts another edit.
      if(UI().state.route==='studio')refresh();
      else UI().renderStage();
    } catch (error) {
      if(error.code==='session-conflict')sessionError(ctx,s,change?.meta ?? error.meta,error);
      else UI().toast(UI().t(error.message));
    }finally{unlock();}
  }
  function manualKey(s,selected) {
    const key=root.TAStore.idKey;
    // An imported edition can reuse the same IDs for unrelated text. Keep the
    // pending edit available if the exact source is restored, never overlay it
    // on another edition just because its field and IDs happen to match.
    const entry=selected.target==='entry', item=selected.item;
    return JSON.stringify([selected.target,entry?key(s.bookId):null,key(item.id),s.focusField,
      entry?book()?.name:null,entry?item.comment:item.name,item[s.focusField]]);
  }
  async function manualSave(stage) {
    flushPersist();
    const s=data(),selected = current();
    if (!selected) return;
    try {
      const value = stage.querySelector("#ai-original").value;
      const field = s.focusField,key=manualKey(s,selected);
      const after = [
        "keys",
        "secondaryKeys",
        "tags",
        "alternate_greetings",
      ].includes(field)
        ? value
            .split(
              field === "alternate_greetings" ? /^\s*---\s*$/m : /[,，、\n]/,
            )
            .map((item) => item.trim())
            .filter(Boolean)
        : value;
      const context = {
        instruction: "手工编辑",
        bookId: data().bookId,
        allowClear: data().allowClear,
        targets: [
          {
            target: selected.target,
            id: selected.item.id,
            fields: [field],
            value: AI().copy(selected.item),
          },
        ],
      };
      const result = {
        changes: [
          {
            target: selected.target,
            id: selected.item.id,
            fields: { [field]: after },
          },
        ],
      };
      s.allowClear=false;
      stage.querySelector('#ai-allow-clear').checked=false;
      const plan = AI().proposal(lib(), "edit", result, context);
      if(plan.lockedSkipped?.length){UI().toast(UI().t('已锁定，点击解锁后手改'),{kind:'warning'});return;}
      if (!plan.operations.length) {
        delete s.manualEdits[key];persist();
        UI().toast(UI().t("内容没有变化。"));
        return;
      }
      rememberPlan(plan, result, scopeKey());
      await apply(plan,undefined,"手工改稿前",false,{manual:{key,value}});
    } catch (error) {
      UI().toast(UI().t(error.message));
    }
  }
  async function importFile(kind) {
    const creating=data().mode==='create';
    const file = await UI().pickFile(kind === "character"
      ? ".json,.png,application/json,image/png" : ".json,application/json");
    if (!file) return;
    try {
      const {card,book,avatarOmitted,cancelled,reused}=await root.TAFolderImport.importDocument(kind,file);
      if(cancelled)return;
      if (card) {
        if(creating)data().creationReferences.cardId=card.id;
        else {data().cardId = card.id; data().kind = "character"; data().focusField = "description";}
        if (avatarOmitted) UI().toast(UI().t("PNG 太大，没有收进素材库，卡面文字已经导入"));
      }
      if (book) {
        if(creating)data().creationReferences.bookId=book.id;
        else {
          data().bookId = book.id; data().entries = []; data().focus = "";
          if (!card) data().kind = "world";
        }
      }
      if(!creating)changeScope();
      status(reused?'已打开库中已有作品':'已导入本地库，请选择要修改的内容。');refresh();
    } catch (error) {
      UI().toast(UI().t(error.message));
    }
  }
  function entryTitle(entry) {
    const name = String(
      (entry &&
        (entry["条目名"] || entry.comment || entry.name || entry.title)) ||
        "",
    ).trim();
    if (name && name !== "未命名") return name;
    const line =
      String((entry && (entry["正文"] || entry.content || entry.body)) || "")
        .trim()
        .split("\n")
        .find((line) => line.trim()) || "";
    return line.length > 18 ? `${line.slice(0, 18)}…` : line;
  }
  function choice(id, label, list, value) {
    return `<label class="field"><span class="field-label">${label}</span><select id="${id}"><option value="">不选用</option>${list.map((item) => `<option data-no-translate value="${esc(item.id)}"${root.TAStore.sameId(item.id, value) ? " selected" : ""}>${esc(item.name || "未命名")}</option>`).join("")}</select></label>`;
  }
  function mountOperationEditor(article,plan,op,update,refreshTests){
    if(op.applied || !['set','add-entry'].includes(op.kind))return;
    const t=UI().t;
    function action(key,attr,run){
      const el=document.createElement('button');
      el.type='button';el.className='btn btn-small';el.textContent=t(key);
      el.dataset[attr]='';el.onclick=run;return el;
    }
    const button=action('手改内容','editOperation',()=>{
      if(data().busy || op.applied)return;
      const open=article.querySelector('[data-operation-editor]');
      if(open){open.querySelector('[data-cancel-operation]').click();return;}
      const panel=document.createElement('section');
      panel.dataset.operationEditor='';panel.className='draft-inline-panel stack';
      const fields=op.kind==='set'?{[op.field]:op.after}:Object.fromEntries(
        Object.keys(AI().ENTRY_FIELDS).map(key=>[key,op.value[key]]));
      const readers={};
      for(const [key,value] of Object.entries(fields)){
        const list=Array.isArray(value),group=document.createElement('div');
        group.className='stack';
        const title=document.createElement('strong');title.textContent=t(fieldName(key));
        if(list)group.append(title);
        const add=action('添加一项','addOpItem',()=>item('').focus());
        function item(text){
          const row=document.createElement('div'),label=document.createElement('label');
          row.className='stack';label.className='field';
          const area=document.createElement('textarea');
          area.rows=['keys','secondaryKeys','tags','comment','name'].includes(key)?2:5;
          area.value=text;area.dataset.opField=key;area.dataset.noTranslate='';
          area.setAttribute('aria-label',title.textContent);
          if(!list)label.append(title);
          label.append(area);row.append(label);
          if(list)row.append(action('移除此项','removeOpItem',()=>{row.remove();add.focus();}));
          group.insertBefore(row,list?add:null);
          return area;
        }
        if(list){add.dataset.addOpItem=key;group.append(add);value.forEach(item);}
        else item(value);
        readers[key]=()=>{
          const values=Array.from(group.querySelectorAll('textarea'),node=>node.value);
          return list?values:values[0];
        };
        panel.append(group);
      }
      const siblings=article.querySelectorAll('[data-apply-one],[data-reject-one]');
      const close=()=>{
        panel.remove();button.setAttribute('aria-expanded','false');
        for(const control of siblings)control.disabled=false;
        update();button.focus({preventScroll:true});
      };
      const save=action('保存到预览','saveOperation',()=>{
        if(data().busy || !data().plans.includes(plan))return;
        const values=Object.fromEntries(Object.entries(readers).map(([key,read])=>[key,read()]));
        try{AI().editOperation(plan,op,op.kind==='set'?values[op.field]:values,lib());}
        catch{UI().toast(t('请检查必填内容和列表格式，保留选区外原文。'),{kind:'warning'});return;}
        persist();
        // Keep the open dialogue report mounted while recomputing its cases.
        const fresh=document.createElement('template');
        fresh.innerHTML=previewChange(plan,op,false);
        const selector='.ai-diff,.pair-entry-preview';
        article.querySelector(selector).replaceWith(fresh.content.querySelector(selector));
        if(op.kind==='add-entry')article.querySelector('.check span').textContent=root.TAPairReviewPanel.opLabel(plan,op);
        close();refreshTests();
      });
      save.classList.add('btn-primary');
      const actions=document.createElement('div');actions.className='row';
      actions.append(save,action('取消','cancelOperation',close));panel.append(actions);
      for(const control of siblings)control.disabled=true;
      article.append(panel);button.setAttribute('aria-expanded','true');update();
      panel.querySelector('textarea,button')?.focus();
    });
    button.disabled=data().busy;button.setAttribute('aria-expanded','false');
    article.querySelector('[data-reject-one]').before(button);
  }
  function previewChange(plan,op,busy){
    const pair=plan.task==='pair-review',detail=pair?root.TAPairReviewPanel.operationPreview(op):{};
    const added=op.kind==='add',id=esc(plan.id),key=esc(op.key),disabled=busy?'disabled':'';
    const stateLabel=op.applied?'已应用':op.rejected?'已跳过':'';
    const actions=op.applied?'':`<div class="ws-change-actions">
      ${op.rejected?'':`<button type="button" class="btn btn-primary" data-apply-one="${id}" data-key="${key}" ${disabled}>${UI().t('采用这条')}</button>`}
      <button type="button" class="btn" data-reject-one="${id}" data-key="${key}" ${disabled}>${UI().t(op.rejected?'再看看':'先跳过')}</button></div>`;
    const diff=detail.body ?? `<div class="ai-diff">
      <div><span class="help">${UI().t(added?'目标':'修改前')}</span><pre data-no-translate>${esc(added?UI().t('新建到对应模块'):display(op.before))}</pre></div>
      <div><span class="help">${UI().t(added?'生成内容':'修改后')}</span><pre data-no-translate>${esc(display(added?op.value:op.after))}</pre></div></div>`;
    return `<article class="ai-change${op.applied?' applied':''}${op.rejected?' rejected':''}">
      <div class="ws-change-heading">${detail.tag || ''}<label class="check">
      <input type="checkbox" data-operation="${key}" ${stateLabel?'disabled':'checked'}>
      <span data-no-translate>${esc(pair?root.TAPairReviewPanel.opLabel(plan,op):op.label)}</span>${stateLabel?' · '+UI().t(stateLabel):''}
      </label>${actions}</div>${plan.task==='create:status'?`<details><summary>${esc(UI().t('查看底层代码（一般不用看）'))}</summary>${diff}</details>`:diff}</article>`;
  }
  function preview(plan) {
    const pair=plan.task==='pair-review',clarifying=pair && plan.pair.intent==='clarify',busy=data().busy;
    const pending=plan.operations.filter(op=>!op.applied && !op.rejected).length;
    const heading=pair?'pair.title':plan.task==='edit'?'修改预览':AI().MODULES[plan.task.slice(7)] || '整理结果';
    const count=pending?UI().t('studio.pendingChanges',{count:pending}):UI().t(plan.operations.length?'已处理':'无实际修改');
    const changes=plan.operations.map(op=>previewChange(plan,op,busy)).join('');
    return `<section class="ai-plan paper" data-plan="${esc(plan.id)}">
      <div class="ai-panel-heading"><h3>${esc(UI().t(heading))}</h3>${clarifying?'':`<span class="help">${esc(count)}</span>`}</div>
      ${pair && Object.hasOwn(plan.pair,'recoveredFrom')?`<p class="help" data-pair-recovered="${esc(plan.pair.recoveredFrom ?? '')}">${esc(UI().t('来自较早审稿任务的独立预览'))}</p>`:''}
      <p class="help ai-plan-request">${esc(new Date(plan.createdAt).toLocaleTimeString())}${plan.request?` · <span data-no-translate>${esc(plan.request)}</span>`:''}</p>
      ${pair?'<div class="pair-report" data-pair-report></div>':''}
      ${changes || (pair?'':`<p class="help">${UI().t('没有实际修改。')}</p>`)}
      <div class="row"><button class="btn btn-primary" type="button" ${pair && !pending?'hidden':''} data-apply="${esc(plan.id)}" ${!pending || busy?'disabled':''}>${UI().t(root.TAStudioDrafts.isWork(plan)?'收入作品库':'采用勾选的修改')}</button>
      <button class="btn" type="button" data-discard="${esc(plan.id)}" ${busy?'disabled':''}>${UI().t('关闭这份预览')}</button></div>
      ${draftEditor(plan)}${pair && !clarifying?'<div class="pair-followup"></div>':''}</section>`;
  }
  function rewriteDraft(plan,{field,entryId}){
    if(data().busy || !data().plans.includes(plan) || root.NIJANCreation.isLocked(plan,field ?? entryId))return;
    const request=draftRequest(plan);
    request.fields=[field ?? 'content'];
    request.entries=field?[]:[entryId];
    request.instruction='';delete request.reportStamp;
    persist();refresh();
    const editor=document.querySelector('[data-draft-editor="'+CSS.escape(plan.id)+'"]');
    if(editor){
      editor.open=true;
      editor.querySelector('[data-draft-instruction]').focus();
      editor.scrollIntoView({block:'nearest'});
    }
  }
  async function updateDraft(plan,result,entryOrder,action){
    const s=data(),active=sessionGuard(s);
    if(s.busy || !s.plans.includes(plan) || plan.operations.some(op=>op.applied))return false;
    const unlock=lockDraftForm();
    try{
      let next;
      if(action)next=root.NIJANCreation.changeDraft(plan,action);
      else if(result){
        const peers=creationPlans(plan.batchId).filter(p=>p!==plan && p.task==='create:character');
        const characters=[...lib().characters];
        for(const peer of peers){
          const card=peer.operations.find(op=>op.kind==='add')?.value;
          if(card && !root.TAStore.byId(characters,card.id))characters.push(card);
        }
        next=root.NIJANCreation.editDraft({...lib(),characters},plan,result,entryOrder);
        if(next.writingReport)next.writingReport=root.TAWritingSourceReview.afterRevision(plan,next);
      }else next={...plan,locked:!plan.locked};
      if(action)await root.TAStudioDrafts.keep(next,true);
      else if(!await protectDraft(next,true))return false;
      if(!active())return false;
      s.plans=s.plans.map(p=>root.TAStore.sameId(p.id,plan.id)?next:p);
      if(root.TAStore.sameId(s.writingDraftId,next.id))root.TAWritingSourceSession?.attach(s,next,true);
      persist();refresh();return true;
    }catch(error){UI().toast(UI().t(error.message),{kind:'warning'});return false;}
    finally{unlock();}
  }

  return {
    openPair, savePairResult, requestPair, revise, rewriteUnlocked, review, trackSelection, apply, undo,
    manualKey, manualSave, importFile, entryTitle, choice, mountOperationEditor, preview, rewriteDraft, updateDraft,
  };
}

const {
  openPair, savePairResult, requestPair, revise, rewriteUnlocked, review, trackSelection, apply, undo,
  manualKey, manualSave, importFile, entryTitle, choice, mountOperationEditor, preview, rewriteDraft, updateDraft,
} = createStudioEdits(studioSession);
studioSession.beginCommit=(s,manual)=>sessions().beginCommit(studioSession,s,{
  slotOf:sessionSlot,active:sessionGuard(s),flush:flushPersist,snapshot:snapshotSession,
  bind:bindAdoption,track:trackSelection,manual,
  refine:(view,plan)=>view.continuing?noteAcceptance(view.project,plan.result.summary):markRefined(view,plan),
});
