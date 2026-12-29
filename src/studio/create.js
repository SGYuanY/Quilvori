// Build creation requests, extend a world and adopt or undo a batch.
function createStudioBatches(ctx) {
  async function create() {
    if(data().project?.status==='adopted')return continueProject(data());
    return generateCreation("");
  }
  function creationPlans(batchId=data().creationBatchId,s=data()) {
    const order = Object.keys(AI().MODULES);
    return s
      .plans.filter(
        (plan) =>
          root.TAStore.sameId(plan.batchId,batchId) &&
          plan.task.startsWith("create:"),
      )
      .sort(
        (a, b) =>
          order.indexOf(a.task.slice(7)) - order.indexOf(b.task.slice(7)),
      );
  }
  function creationDrafts() {
    return Object.fromEntries(
      creationPlans().map((plan) => [
        plan.task.slice(7),
        root.NIJANCreation.draftResult(plan)[plan.task.slice(7)],
      ]),
    );
  }
  function syncCreationInputs() {
    const stage = document.getElementById("stage"),
      s = data();
    if (!stage) return;
    const brief = stage.querySelector("#ai-brief");
    if (brief) s.brief = brief.value;
    stage.querySelectorAll("[data-idea]").forEach((input) => {
      const idea = s.ideas[Number(input.dataset.idea)];
      if (idea) idea.accepted = input.checked;
    });
    stage.querySelectorAll("[data-answer]").forEach((input) => {
      const answer = s.answers[Number(input.dataset.answer)];
      if (answer) answer.answer = input.value;
    });
    if (stage.querySelector("[data-module]"))
      s.modules = [...stage.querySelectorAll("[data-module]:checked")].map(
        (input) => input.dataset.module,
      );
    const message = stage.querySelector("#ai-creation-message");
    if (message) s.creationMessage = message.value;
    persist();
  }
  function rememberCreation(role, text) {
    data().creationHistory.push({ role, text });
    persist();
  }
  // Build the next request for both live disclosure and delivery. Each later
  // module is budgeted again once earlier replies have joined the context.
  function creationContext(module,{snapshot,inputs,reference,instruction,virtual,created,previousDrafts,plans}) {
    const task='create:'+module, options=inputs.creationRefOptions;
    const guidance=snapshot.guidance ?? sessionGuidance(snapshot);
    const profileId=snapshot.profileId ?? data().profileId;
    const project=(context)=>root.TAReferenceScope.requestBook(reference.book,snapshot.brief,[],options,task,context,profileId,snapshot.writingSelections);
    if(module==='status'){
      const settings={};
      const character=created.character ?? previousDrafts.character ?? reference.card;
      const world=created.world ?? previousDrafts.world;
      if(character)settings.character=AI().copy(character);
      const context={...guidance,brief:snapshot.brief,instruction,ideas:contextIdeas(snapshot),answers:snapshot.answers,
        created:settings,currentDraft:previousDrafts.status ?? null};
      if(snapshot.writingSelections?.some(row=>row.parts.length))
        context.writingReferences=root.TAWritingSourceSession.request(snapshot.writingSelections);
      if(world)settings.world=AI().copy(world);
      else if(reference.book){settings.world=null;settings.world=project(context);}
      return context;
    }
    const context=root.NIJANCreation.context(snapshot,{
      instruction, previousDrafts, currentDraft:previousDrafts[module], created, reference:{card:reference.card,book:null},
    });
    Object.assign(context,guidance);
    // Include locks before projecting references so the exact outgoing request
    // (even a combined card + book response) fits the selected model.
    if(module==='character' || module==='world'){
      const card=plans.find(p=>p.task==='create:character'),book=plans.find(p=>p.task==='create:world');
      if(card?.lockedFields?.length)context.lockedCardFields=context.lockedFields=[...card.lockedFields];
      if(book?.lockedEntryIds?.length){
        const entries=book.operations.find(op=>op.kind==='add').value.entries;
        const locked=new Set(book.lockedEntryIds.map(root.TAStore.idKey));
        context.lockedEntryIds=[...book.lockedEntryIds];
        context.lockedEntries=entries.flatMap(({id,comment},index)=>
          locked.has(root.TAStore.idKey(id))?[{id,comment,index}]:[]);
      }
    }
    context.history=AI().copy(snapshot.creationHistory.slice(-16));
    const peer=(kind,collection)=>plans.find(plan=>plan.task==='create:'+kind)?.operations
      .find(op=>op.kind==='add' && op.path[0]===collection)?.value;
    if(castModules.has(module)){
      const selected=new Set([...inputs.castIds,inputs.cardId,peer('character','characters')?.id].map(root.TAStore.idKey));
      context.availableCharacters=virtual.characters.filter(row=>selected.has(root.TAStore.idKey(row.id))).map(({id,name})=>({id,name}));
      if(module==='script')context.selectedCast=true;
    }
    if(module==='quick'){
      // Explicit reference choices win. Peers remain available in created,
      // and supply the default sources for a new kit without external works.
      return root.TACreationAssist.quickContext(virtual,{
        characterId:reference.card?.id ?? peer('character','characters')?.id,
        bookId:reference.book?.id ?? peer('world','worldBooks')?.id,creationRefOptions:options,profileId,writingSelections:snapshot.writingSelections,
      },snapshot.brief,context);
    }
    context.reference.book=project(context);
    return context;
  }
  function creationPreview(s) {
    const plans=creationPlans(),modules=root.NIJANCreation.modulesToRun(s.modules,plans);
    const module=modules[0] || 'character', previousDrafts=creationDrafts();
    const created=Object.fromEntries(Object.entries(previousDrafts).filter(([kind])=>!modules.includes(kind)));
    const inputs={creationRefOptions:creationOptions(s),castIds:s.creationCast,cardId:s.creationReferences.cardId};
    const virtual={...lib()};
    // Pending works have not entered the library yet. Preview their names and
    // source IDs without cloning or committing the entire library on each key.
    if(module==='quick' || castModules.has(module)){
      for(const collection of ['characters','worldBooks']){
        const pending=plans.flatMap(p=>p.operations.filter(op=>!op.applied && op.kind==='add' && op.path[0]===collection).map(op=>op.value));
        virtual[collection]=[...virtual[collection],...pending];
      }
    }
    const context=creationContext(module,{snapshot:s,inputs,reference:reference(false),instruction:'',virtual,created,previousDrafts,plans});
    const projected=module==='status' ? {card:context.created.character,book:context.created.world?.scope?context.created.world:null} : context.reference;
    const wire=root.TAWritingSourceSession?.maskPins?.(context,s.writingSelections) ?? context;
    return {context:wire,task:'create:'+module,projected};
  }
  // Append requests carry a compact index, never a second copy of a large
  // working manuscript. The draft identity and revision stay on this device.
  async function extendWorld(plan,count,instruction,snapshot,inputs,sources){
    if(plan?.task!=='create:world' || !Number.isInteger(count) || count<3 || count>15)return false;
    const draft=plan.operations.find(op=>op.kind==='add').value;
    const actor=creationPlans(plan.batchId).find(p=>p.task==='create:character');
    const context=root.NIJANCreation.context(snapshot,{
      instruction,created:actor?root.NIJANCreation.draftResult(actor):{},reference:{card:sources.card,book:null},
    });
    Object.assign(context,snapshot.guidance);
    context.append={name:draft.name,count,existing:draft.entries.map(({comment,keys,secondaryKeys})=>({comment,keys,secondaryKeys}))};
    context.reference.book=root.TAReferenceScope.requestBook(sources.book,[snapshot.brief,instruction].join('\n'),
      [],inputs.creationRefOptions,'create:world',context,requestProfileId(),inputs.writingSelections);
    const creationInput={...inputs,appendRevision:plan.draftRevision ?? null};
    return execute('继续追加新条目',async(signal,active)=>{
      const result=await root.NIJANModel.runTask('create:world',context,{
        signal,profileId:requestProfileId(),label:UI().t('继续追加新条目'),workBatch:root.TAStore.idKey(plan.batchId),draftId:plan.id,creationInput,writingSelections:inputs.writingSelections,
      });
      if(!active())return;
      const record=root.NIJANModel.recordFor(signal);
      const next=await deliverAppend(plan.id,creationInput,result,record,context);
      if(active())status('studio.appended',{count:next.operations[0].value.entries.length-draft.entries.length});
    },plan.batchId);
  }
  async function deliverAppend(id,creationInput,result,record,context){
    const s=data(),active=sessionGuard(s),plan=root.TAStore.byId(s.plans,id);
    const {appendRevision,...inputs}=creationInput;
    if(plan?.task!=='create:world' || root.NIJANCreation.fixed(plan) || !root.TAStore.sameId(plan.batchId,record.workBatch) ||
        (plan.draftRevision ?? null)!==appendRevision)throw Error('样稿已变化，请重新提出修改要求。');
    const sourceKey=record.sourceKey || await root.TACreationRecords.sourceKey(record.output);
    if(!active())return;
    const next=root.NIJANCreation.appendWorld(lib(),plan,result,{recordId:record.workOrigin || record.id,sourceKey,inputs,context});
    next.creationInput=AI().copy(inputs);
    await root.TAStudioDrafts.keep(next,true,draftGuard(active));
    if(!active())return;
    s.plans=s.plans.map(old=>old===plan?next:old);
    if(root.TAStore.sameId(s.writingDraftId,plan.id))root.TAWritingSourceSession?.attach(s,next,true);
    persist();return next;
  }
  function creationGuard(s) {
    const active=sessionGuard(s), mode=s.mode, route=UI().state.route, batch=root.TAStore.idKey(s.creationBatchId);
    return ()=>active() && !ctx.controller && !ctx.openingDraft && s.mode===mode && UI().state.route===route &&
      root.TAStore.idKey(s.creationBatchId)===batch;
  }
  // Keep unresolved failures separate from the transient task status. Looking
  // at a reply or rerunning one module must not drop the other retry actions.
  function settleCreation(s,batchId,kind,issue,instruction){
    const retained=(s.creationFailures || []).filter(row=>!root.TAStore.sameId(row.batchId,batchId) || row.kind!==kind);
    if(issue){
      const row={...issue,batchId,instruction};
      const source=root.TAStore.byId(root.NIJANModel.history(),row.recordId);
      // Durable work and continuation records already have a local copy.
      // Only keep a sanitized fallback for a failed, session-only reply.
      if(source?.output && !source.recovery && !root.TACreationRecords.isWork(source))
        row.rawReply=root.TASystemMessagePanel?.clean(source.output);
      retained.push(row);
    }else if(retained.length===(s.creationFailures?.length ?? 0))return;
    s.creationFailures=retained.slice(-24);
    persist();
  }
  function resolveCreationIssue(record,plan){
    const s=data(),origin=record.recovery?.origin ?? record.id;
    s.creationFailures=s.creationFailures?.filter(row=>!root.TAStore.sameId(row.batchId,plan.batchId) ||
      row.kind!==record.task.slice(7) || !root.TAStore.sameId(row.recordId,origin));
  }
  async function deliverRecoveredModule(record,result){
    const {task,recovery}=record,kind=task.slice(7),s=data(),active=sessionGuard(s),{context}=recovery;
    let batchId=root.TAStore.idKey(recovery.batch) ?? root.TAStore.uid('batch');
    // A second window can revise or delete a durable peer without changing
    // this window's library head. Refresh just the drafts used by this reply.
    const batch=root.TACreativeBatch;
    const stamps=recovery.creationInput?.companionDrafts ?? batch.companionDrafts(creationPlans(batchId),context);
    for(const [peer,stamp] of Object.entries(stamps)){
      if(stamp.revision==null || !batch.isWork(peer))continue;
      const plan=creationPlans(batchId).find(p=>p.task==='create:'+peer);
      if(!plan?.draftRevision || plan.draftSaveError)continue;
      const current=await root.TAStudioDrafts.readCurrent(plan);
      if(!active())return;
      if(current?.revision!==plan.draftRevision)refreshSavedDrafts();
    }
    const changed=batch.companionsChanged(creationPlans(batchId),recovery);
    let previous=creationPlans(batchId).find(p=>p.task===task),inputs=recovery.creationInput;
    if(kind==='status' && inputs?.writingSelections && !root.TAStore.sameValue(
      root.TAWritingSourceSession.request(inputs.writingSelections),context.writingReferences)){
      inputs={...inputs};delete inputs.writingSelections;
    }
    const failure=s.creationFailures?.find(row=>root.TAStore.sameId(row.batchId,batchId) && row.kind===kind);
    // A late continuation must never replace a newer delivery or a manually
    // edited/locked draft. Give it a separate preview and adoption receipt.
    if(changed || (failure && !root.TAStore.sameId(failure.recordId,recovery.origin)) || (previous && (!failure || root.NIJANCreation.fixed(previous) ||
       !AI().same(root.NIJANCreation.draftResult(previous)[kind],context.currentDraft)))){
      previous=null;
      batchId=root.TAStore.uid('batch');
      inputs={...inputs,modules:[kind]};
    }
    const {virtual}=root.NIJANCreation.stageDrafts(lib(),creationPlans(batchId),[kind]);
    const plan=root.TACreativeBatch.plan(virtual,kind,result,context,{previous,batchId,inputs,separate:changed});
    if(changed){
      plan.separateContinuation=true;
      const reason='同批角色卡或世界书已变化，请按新稿重跑此模块。';
      if(failure && root.TAStore.sameId(failure.recordId,recovery.origin))failure.reason=reason;
      else if(!failure && root.TAStore.sameId(s.creationBatchId,recovery.batch) &&
          !creationPlans(recovery.batch).some(p=>p.task===task))
        settleCreation(s,recovery.batch,kind,{kind,reason,recordId:recovery.origin},context.instruction || '');
    }
    if(previous)s.plans=s.plans.filter(p=>p!==previous);
    rememberPlan(plan,plan.result,'create:'+batchId+':'+kind);
    return plan;
  }
  async function polishDraft(first,context,virtual,signal,current,profileId){
    const {batchId,creationInput:inputs,task}=first,kind=task.slice(7);
    const instruction=[context.instruction,UI().t('本次仅润色 currentDraft，保留原有事实、结构、锁定内容和原文直插占位符。')].filter(Boolean).join('\n');
    const input={...context,modules:[kind],instruction,currentDraft:root.NIJANCreation.draftResult(first)[kind]};
    if(first.lockedEntryIds?.length){
      input.lockedEntryIds=[...first.lockedEntryIds];
      const locked=new Set(first.lockedEntryIds.map(root.TAStore.idKey));
      input.lockedEntries=first.operations[0].value.entries.flatMap(({id,comment},index)=>
        locked.has(root.TAStore.idKey(id))?[{id,comment,index}]:[]);
    }
    if(first.lockedFields?.length)input.lockedCardFields=input.lockedFields=[...first.lockedFields];
    status('正在润色，起草底稿已保留。');
    const result=await root.NIJANModel.runTask(task,input,{profileId,signal,label:'润色终稿',workBatch:batchId,
      workKinds:[kind],writingSelections:inputs.writingSelections,creationInput:inputs});
    if(!current())return;
    const record=root.NIJANModel.recordFor(signal);
    const next=root.TACreativeBatch.plan(virtual,kind,result,input,{previous:first,batchId,inputs,
      recordId:record?.id,sourceKey:record?.sourceKey});
    root.NIJANCreation.keepDraft(first,next);
    if(first.writingReport)next.writingReport=root.TAWritingSourceReview.afterRevision(first,next);
    if(!await protectDraft(next,true) || !current())return;
    return next;
  }
  async function generateCreation(instruction,onlyPlan=null,appendCount=0,retry=null,resumeKind=null,skip=false) {
    if(ctx.controller || ctx.openingDraft) return false;
    const s = data();
    syncCreationInputs();
    if(retry && (!s.creationFailures?.includes(retry) || !root.TAStore.sameId(retry.batchId,s.creationBatchId)))return false;
    if(onlyPlan && (!s.plans.includes(onlyPlan) || root.NIJANCreation.fixed(onlyPlan)))return false;
    const batchId=root.TAStore.idKey(onlyPlan?.batchId) ?? root.TAStore.idKey(s.creationBatchId) ?? root.TAStore.uid('batch');
    const archived=onlyPlan && (!root.TAStore.sameId(batchId,s.creationBatchId) || s.mode!=='create') ? onlyPlan.creationInput || {} : null;
    if(archived?.detachedReferences?.length || !archived && !sessions().checkReferences(s,onlyPlan?.creationInput)){
      if(archived)UI().toast(UI().t('资料库已更换，请重新选择参考资料后再生成。'),{kind:'warning'});
      return false;
    }
    const brief=(archived ? archived.brief : s.brief) || onlyPlan?.creationInput?.brief || onlyPlan?.request || '';
    const selected=archived ? root.NIJANCreation.modulesForDraft(onlyPlan,s.plans) : [...s.modules];
    if(retry && !selected.includes(retry.kind))selected.push(retry.kind);
    if(onlyPlan && !brief.trim() && !instruction)instruction=UI().t(appendCount?'继续追加新条目':'只重跑这一栏');
    if (!onlyPlan && !brief.trim()) {
      UI().toast(UI().t("先写下创作要求。"));
      return false;
    }
    if (!onlyPlan && !selected.length) {
      status('请选择至少一种创作内容。');
      return false;
    }
    // A draft read can outlive this tab. Resolve the creation selections now,
    // including a deliberately empty choice and the numeric ID zero.
    const current=creationGuard(s), refs=archived || s.creationReferences;
    const sources={card:cardContent(root.TAStore.byId(lib().characters,refs.cardId)),
      book:bookContent(root.TAStore.byId(lib().worldBooks,refs.bookId))};
    const snapshot = {brief,guidance:archived?{}:sessionGuidance(s),profileId:s.profileId || '',modules:[...selected],answers:AI().copy(archived ? archived.answers || [] : s.answers),
        ideas:AI().copy(archived ? archived.ideas || [] : s.ideas),creationHistory:AI().copy(archived ? [] : s.creationHistory)},
      inputs = {brief,modules:onlyPlan ? root.NIJANCreation.modulesForDraft(onlyPlan,s.plans) : [...selected],
        questions:AI().copy(archived ? archived.questions || [] : s.questions),answers:snapshot.answers,ideas:snapshot.ideas,
        cardId:sources.card?.id ?? '',bookId:sources.book?.id ?? '',castIds:[...(archived ? archived.castIds || [] : s.creationCast)]};
    inputs.creationRefOptions=AI().copy(scopeFor(inputs.bookId,archived?archived.creationRefOptions:creationOptions(s)));
    const ownDraft=onlyPlan && (archived || onlyPlan.task!=='create:status') && !root.TAStore.sameId(onlyPlan.id,s.writingDraftId);
    const revision=s.writingDraftRevision;
    let writing=AI().copy(ownDraft ? onlyPlan.creationInput?.writingSelections : s.writingSelections);
    if(!archived && !await currentCreationSources())return false;
    if(!current() || (onlyPlan && !s.plans.includes(onlyPlan)))return false;
    // An explicit resolution of a newer saved revision supersedes the old excerpts.
    if(!ownDraft && s.writingDraftRevision!==revision)writing=s.writingSelections;
    const existing=creationPlans(batchId);
    const modules=root.NIJANCreation.modulesToRun(selected,existing,resumeKind || retry?.kind || onlyPlan?.task.slice(7));
    if(!modules.length){
      const message='所选模块均已锁定或采用。请解锁一栏，或另起一稿。';
      status(message);UI().toast(UI().t(message));return false;
    }
    if(onlyPlan || retry)snapshot.modules=[...modules];
    if(writing?.some(row=>row.parts.length)){
      try{
        inputs.writingSelections=root.TAWritingSourceSession.snapshot(writing);
        root.TAWritingSourceSession.request(inputs.writingSelections);
      }catch(error){UI().toast(UI().t(error.message),{kind:'warning'});return false;}
      snapshot.writingSelections=inputs.writingSelections;
    }
    if(appendCount){
      if(!existing.includes(onlyPlan)){UI().toast(UI().t('样稿已变化，请重新提出修改要求。'));return false;}
      return extendWorld(onlyPlan,appendCount,instruction,snapshot,inputs,sources);
    }
    const workRun = root.TAStore.uid('generation');
    const profileId=snapshot.profileId,relay=s.mode==='create' && s.relayEnabled===true;
    const polishProfileId=s.polishProfileId || '';
    if(!onlyPlan)s.creationBatchId=batchId;
    if (instruction && !onlyPlan && !retry) {
      rememberCreation("user", instruction);
      snapshot.creationHistory=AI().copy(s.creationHistory);
      s.creationMessage = "";
    }
    return execute("正在准备创作…", async (signal, active) => {
      const viewBatch=root.TAStore.idKey(s.creationBatchId);
      const current=()=>active() && ctx.controller?.signal===signal && !signal.aborted &&
        root.TAStore.idKey(s.creationBatchId)===viewBatch;
      const {virtual,created,previousDrafts}=root.NIJANCreation.stageDrafts(lib(),existing,modules);
      const previousFor=module=>existing.find(row=>row.task==='create:'+module);
      const contextFor=module=>creationContext(module,{snapshot,inputs,reference:sources,instruction,virtual,created,previousDrafts,plans:creationPlans(batchId)});
      let failedId;
      const engine=modules.some(kind=>s.adaptive?.[kind]?.enabled || s.adaptive?.[kind]?.progress || previousFor(kind)?.adaptive!=null)?root.TACreationAdaptive:root.TACreativeBatch;
      const {delivered,issues,paused}=await engine.run({
        modules,contextFor,active:current,
        settle:(kind,issue)=>settleCreation(s,batchId,kind,issue,instruction),
        async request(module,context,offered){
          status('creation.generating',{kind:module});
          const creationInput=root.TACreativeBatch.isWork(module)?inputs:
            {...inputs,companionDrafts:root.TACreativeBatch.companionDrafts(creationPlans(batchId),context)};
          try{
            return await root.NIJANModel.runTask('create:'+module,context,{
              signal,profileId,label:'创作'+AI().MODULES[module],workKinds:offered,workBatch:batchId,
              workRun,workSelection:modules.filter(root.TACreativeBatch.isWork),
              writingSelections:inputs.writingSelections,creationInput,
              collectWorks:root.TACreativeBatch.isWork(module),
            });
          } finally {
            const last=root.NIJANModel.recordFor(signal);
            if(last?.recovery)failedId=last.id;
          }
        },
        async deliver(module,result,context,sourceKey,recordId,peerKeys){
          const previous=previousFor(module);
          let plan;
          try{
            plan=root.TACreativeBatch.plan(virtual,module,result,context,{previous,batchId,inputs,sourceKey,recordId,peerKeys});
          }catch(error){
            if(previous)created[module]=previousDrafts[module];
            error.recordId=recordId ?? root.NIJANModel.recordFor(signal)?.id;
            throw error;
          }
          if(module==='character' && previous?.writingReport){
            plan.writingReport=root.TAWritingSourceReview.afterRevision(previous,plan);
          }
          if(!await protectDraft(plan,!!previous) || !current())return;
          created[module]=plan.result[module];
          if(previous)s.plans=s.plans.filter(row=>!root.TAStore.sameId(row.id,previous.id));
          rememberPlan(plan,plan.result,'create:'+batchId+':'+module);
          if(root.TAStore.sameId(s.creationBatchId,batchId) && (root.TAStore.sameId(previous?.id,s.writingDraftId) || !onlyPlan && modules.filter(root.TACreativeBatch.isWork).length===1 && root.TACreativeBatch.isWork(module))){
            root.TAWritingSourceSession?.attach(s,plan,true);
          }
          // The author can stop here or lose the second request without
          // losing the first delivery, including its restored local passages.
          if(relay && !plan.draftSaveError){
            try{
              const next=await polishDraft(plan,context,virtual,signal,current,polishProfileId);
              if(!current() || !next)return;
              s.plans=s.plans.map(item=>item===plan?next:item);
              created[module]=next.result[module];
              if(root.TAStore.sameId(s.writingDraftId,plan.id))root.TAWritingSourceSession.attach(s,next,true);
              persist();
            }catch(error){
              if(!current())return;
              if(error.message==='草稿已在另一窗口更新，请重新打开。')throw error;
              plan.relayError=String(error.message || '润色未完成，起草底稿已保留。');
              UI().toast(UI().t('润色未完成，起草底稿已保留。')+' '+UI().t(plan.relayError),{kind:'warning'});
              persist();
            }
          }
          if(plan.draftSaveError && recordId){
            const record=root.NIJANModel.history().find(row=>row.id===recordId);
            if(record){
              record.failedDraftKinds=[...new Set([...(record.failedDraftKinds || []),module])];
              await root.TACreationRecords.save(record);
            }
          }
        },
      },{s,signal,profileId,inputs,batchId,created,virtual,lib,draftGuard,refresh,persist,
        enabled:!onlyPlan && s.mode==='create',resumeKind,skip,instruction});
      if(!current())return;
      if(paused){status('已暂停');return;}
      const message=status('studio.creationResult',{delivered,issues});
      if(issues.length && failedId)s.failedRecordId=failedId;
      if(!archived && root.TAStore.sameId(s.creationBatchId,batchId))rememberCreation('assistant',message);
      if(issues.length)UI().toast(message,{kind:delivered.length?'warning':'error'});
    },batchId);
  }
  function contextIdeas(s = data()) {
    return root.NIJANCreation.selectedIdeas(s.ideas);
  }
  async function sendCreation(adjust) {
    if (ctx.controller) return;
    const s = data();
    const dialogue = root.NIJANCreativeDialogue;
    syncCreationInputs();
    const note = s.creationMessage.trim();
    const instruction = adjust ? dialogue.revisionInstruction(note, s.creationHistory, s.status) : note;
    if (!instruction) {
      UI().toast(UI().t(adjust ? "请先输入修改意见，或聊一聊再改稿。" : "先写下要和 AI 沟通的建议。"));
      return;
    }
    if (!s.brief.trim()) {
      UI().toast(UI().t("先写下创作目标。"));
      return;
    }
    if (!requestProfileId(s) && !root.NIJANModel.configured()) {
      UI().toast(UI().t("先在设置里连接模型。"));
      UI().openSettings();
      return;
    }
    if (adjust) {
      if(s.project?.status==='adopted')return continueProject(s);
      const started = await generateCreation(instruction);
      if (s===ctx.state && !started && note && !s.creationMessage) {
        s.creationMessage = note;
        persist();
        refresh();
      }
      return;
    }
    const current=creationGuard(s);
    if(!await currentCreationSources() || !current())return;
    const context = root.NIJANCreation.context(s, {
      instruction: note,
      previousDrafts: creationDrafts(),
    });
    context.history=context.history.slice(-16);
    Object.assign(context,sessionGuidance(s));
    modelReference(s.brief,[],'discuss',context);
    s.creationMessage = "";
    rememberCreation("user", note);
    const submitted = s.creationHistory.at(-1);
    const completed = await execute("正在阅读当前稿和你的建议…", async (signal, active) => {
      const result = await root.NIJANModel.runTask("discuss", context, { signal,profileId:s.profileId,writingSelections:s.writingSelections,label:"创作沟通" });
      if (!active()) return;
      rememberCreation("assistant", result.reply);
      s.creationHistory.at(-1).kind = "discussion";
      status("讨论已有答复。可以继续聊，也可以按最近讨论改稿。");
    });
    if (s===ctx.state && !completed && s.creationHistory.includes(submitted)) {
      s.creationHistory = s.creationHistory.filter(item => item !== submitted);
      if (!s.creationMessage && !ctx.controller) s.creationMessage = note;
      persist();
      refresh();
    }
  }
  async function questionsOrIdeas(task) {
    syncCreationInputs();
    const s = data();
    if (!s.brief.trim()) {
      UI().toast(UI().t("先写下创作要求。"));
      return;
    }
    const current=creationGuard(s);
    if(!await currentCreationSources() || !current())return;
    const dialogue = root.NIJANCreativeDialogue;
    const inputs = root.NIJANCreation.context(s);
    const context = {
      ...sessionGuidance(s),brief: inputs.brief, modules: inputs.modules, answers: inputs.answers, ideas: inputs.ideas,
      ...(inputs.writingReferences ? {writingReferences:inputs.writingReferences} : {}),
    };
    modelReference(inputs.brief,[],task,context);
    const isQuestion = task === "questions";
    const lang = root.TAI18n?.prefs?.lang;
    await execute(
      isQuestion ? "正在梳理必要问题…" : "正在构思创作方向…",
      async (signal, active) => {
        let result, error;
        try {
          result = await root.NIJANModel.runTask(task, context, { signal,profileId:s.profileId,writingSelections:s.writingSelections,label:isQuestion ? "创作追问" : "创作灵感" });
        } catch (caught) {
          error = caught;
        }
        if (!active()) return;
        const { items, local } = dialogue.options(task, result, error, context, lang);
        if (isQuestion) {
          s.answers = dialogue.answeredQuestions(s.answers, items, local);
          s.questions = s.answers.map(row => row.question);
          status(local ? "模型没有给出可用问题。下面是本地生成的可选问题。" : "问题已列出。可以选答，也可以直接开始写。");
        } else {
          s.ideas = dialogue.availableIdeas(s.ideas, items, local);
          status(local ? "模型没有给出可用灵感。下面是本地提供的可选方向。" : "可以选择喜欢的方向，也可以直接生成。");
        }
      },
    );
  }

  async function adoptBundle(batchId){
    const s=data(),bundle=root.TACreationBundle,drafts=root.TAStudioDrafts;
    if(s.busy)return;
    const unlock=lockDraftForm();
    let change;
    try{
      change=await ctx.beginCommit?.(s);
      const bound=root.TAStore.sameId(batchId,s.creationBatchId)?s.project?.boundWorks:null;
      const proposal=await bundle.prepareForAdoption(lib(),s.plans,batchId,UI().t,bound);
      if(!proposal || s!==data())return;
      const {next,targets,draftWorks,receipt,members,skipped}=proposal;
      if(!receipt){
        bundle.markSkipped(members,skipped);
        if(skipped?.size)bindAdoption(s,batchId);
        status('已保留现有段落预设，未覆盖旧内容。');persist();refresh();return;
      }
      const changes=members.map(p=>drafts.onAdopt(p,receipt)).filter(Boolean);
      await root.TAHistory.commitWorks(next,targets,{draftWorks,reason:'整套采纳并自动绑定',historyRequired:true,
        recordChanges:true,draft:changes.length?changes:null,session:change?.prepare(next,receipt,members,undefined,skipped)});
      bundle.markSkipped(members,skipped);
      const applied=new Set(receipt.operations.map(op=>op.key));
      for(const plan of members){
        for(const op of plan.operations)if(applied.has(op.key))op.applied=true;
        if(drafts.isWork(plan)){delete plan.draftRevision;delete plan.draftSaveError;}
      }
      s.receipt=receipt;
      if(!change){trackSelection(receipt.operations);bindAdoption(s,batchId);}
      finishCommit(s,change,'整套草稿已采纳');refresh();
    }catch(error){
      if(error.code==='session-conflict')sessionError(ctx,s,change?.meta ?? error.meta,error);
      else UI().toast(UI().t(error.message),{kind:'error'});
    }
    finally{unlock();}
  }
  async function transferBundle(button){
    const s=data(),bundle=root.TACreationBundle;
    if(s.busy || button.disabled)return;
    const sync=button.hasAttribute('data-bundle-sync');
    const batchId=button.dataset.bundleSync ?? button.dataset.stPack;
    button.disabled=true;
    let transaction;
    try{
      const plans=bundle.packPlans(s.plans,s.receipt?.bundle);
      if(!sync){
        let work=null;
        for(const [task,kind] of [['create:character','character'],['create:world','book']]){
          const plan=plans.find(row=>row.task===task && root.TAStore.sameId(row.batchId,batchId));
          const op=plan?.operations.find(row=>row.kind==='add' && (row.applied || !row.rejected));
          const value=op?.applied?root.TAStore.byId(lib()[op.path[0]],op.value.id):op?.value;
          if(value){work={kind,id:value.id,name:value.name};break;}
        }
        transaction=root.TASystemMessagePanel?.beginExport(work);
      }
      const {name,assets}=await bundle.transfer(lib(),plans,batchId,UI().t);
      if(sync)root.TAStSyncPanel.open(assets);
      else await root.TAStPack.download(name,assets,{transaction});
    }catch(error){
      const message=error.code && error.code!=='card.localPortrait'?root.TAStPack.message(error):UI().t(error.message);
      UI().toast(message,{kind:error.code==='download-cancelled'?'warning':'error',transaction});
    }
    finally{button.disabled=false;}
  }
  async function undoBundle(s,change){
    const receipt=s.receipt,next=structuredClone(lib()),plans=structuredClone(receipt.bundle.plans);
    AI().undo(next,receipt);
    const changes=[];
    for(const plan of plans){
      const draft=root.TAStudioDrafts.onUndo(plan);
      if(draft){changes.push(draft);plan.draftRevision=draft.row.revision;}
    }
    const restored=new Map(plans.map(plan=>[root.TAStore.idKey(plan.id),plan]));
    const pending=s.plans.map(plan=>{
      const key=root.TAStore.idKey(plan.id),copy=restored.get(key);restored.delete(key);return copy || plan;
    }).concat([...restored.values()]);
    await UI().commitLibrary(next,[],false,changes.length?changes:null,{
      session:change?.prepare(next,receipt,[],pending),forbidBoundDeletion:AI().addedWorks(receipt)});
    s.plans=pending;
  }

  return {
    create, creationPlans, syncCreationInputs, rememberCreation, creationPreview, deliverAppend,
    deliverRecoveredModule, resolveCreationIssue,
    generateCreation, contextIdeas, sendCreation, questionsOrIdeas, adoptBundle, transferBundle, undoBundle,
  };
}

const {
  create, creationPlans, syncCreationInputs, rememberCreation, creationPreview, deliverAppend,
  deliverRecoveredModule, resolveCreationIssue,
  generateCreation, contextIdeas, sendCreation, questionsOrIdeas, adoptBundle, transferBundle, undoBundle,
} = createStudioBatches(studioSession);
function finishCommit(s,change,message,vars){
  change?.finish();
  if(!change?.durable)return status(message,vars);
  s.status=message;s.statusVars=vars;delete s.failedRecordId;delete s.recoveryRecordId;delete s.recoveryPreserved;
  saveSession(s);paintStatus();
  sessions().remember(SESSION_POINTER,s,change.meta);
  studioSession.historyPanel?.refresh(change.meta);
}
function creationAuthoringOptions(s){
  const meta=ensureProject(s),ctx=studioSession;
  let before;
  return {
    cardId:s.creationReferences.cardId,bookId:s.creationReferences.bookId,overview:s.brief,
    writingSelections:s.writingSelections,profileId:s.profileId,relayEnabled:s.relayEnabled,polishProfileId:s.polishProfileId,
    blueprint:meta.blueprint ?? null,conflicted:()=>!!meta.conflict,onFork:()=>forkSession(s,meta),
    onBlueprint(project,receipt,event){
      if(ctx.state!==s || s.project!==meta || !sessions().inLibrary(s))return false;
      meta.blueprint=project;meta.explicit=true;
      if(event==='adopt'){
        const {kind,status,boundWorks,memoryDigest}=meta;
        before=structuredClone({kind,status,boundWorks,memoryDigest});
        if(status!=='adopted')meta.kind='world';
        meta.status='adopted';meta.boundWorks.bookId=receipt.bookId;
        meta.boundWorks.characterId=receipt.operations.find(op=>op.path[0]==='characters')?.id ?? boundWorks.characterId;
        noteAcceptance(meta,root.TAStore.byId(lib().worldBooks,receipt.bookId)?.name);
      }else if(event==='undo' && before){
        Object.assign(meta,before);before=null;
      }
      if(event!=='save')return persist();
      if(!ctx.checkpoint){
        const ticket=ctx.checkpoint={};
        ticket.promise=new Promise(resolve=>{ticket.resolve=resolve;});
      }
      schedulePersist();return ctx.checkpoint.promise;
    },
  };
}

function noteAcceptance(meta,text){
  const value=text?.trim();
  if(!value || meta.memoryDigest.acceptedSummary.includes(value))return;
  meta.memoryDigest=root.TACreationSessions.extractDigestPatch(meta.memoryDigest,{
    acceptedSummary:[...meta.memoryDigest.acceptedSummary,value],
  });
}
function bindAdoption(s,batchId,library=lib()){
  if(!s.project || !root.TAStore.sameId(batchId,s.creationBatchId))return;
  const meta=s.project,{bound,names,status}=root.TACreationBundle.adoptions(library,creationPlans(batchId,s),meta.boundWorks);
  meta.boundWorks=bound;meta.status=status;
  if(meta.firstCard)meta.firstCard=root.TAFirstCard.bind(meta.firstCard,bound,library,status==='adopted');
  if(meta.status==='adopted'){
    noteAcceptance(meta,names.join(' · '));
    if(!meta.renamed && names.length){meta.title=names.join(' · ');meta.renamed=true;}
  }
}
function continueProject(s){
  const meta=s.project,{card,book}=root.TACreationSessions.currentWorks({...meta,writingSelections:s.writingSelections},lib());
  if(!card && !book){UI().toast(UI().t('目标已不存在，请重新选择。'));return;}
  flushPersist();
  s.continuing=true;s.allowClear=false;s.preciseOpen=false;s.mode='pair';s.pairMessages=s.continuationMessages || [];
  const previous=s.continuationForm;
  s.pairSelection={entries:null,note:s.creationMessage,profileId:s.profileId,...previous?.pairSelection,
    cardId:card?.id ?? '',bookId:book?.id ?? '',manualBook:true};
  syncPairSelection(s,s.pairSelection);
  if(previous)sessions().restoreEditor(s,previous,card,book);
  persist();refresh();
  document.querySelector('[data-pair-note]')?.focus();
}
function mountFirstCard(stage,s){
  return root.TAFirstCardPanel?.mount(stage,s,{data,lib,refresh,persist,schedulePersist,flushPersist,sessionGuard,creationPlans,
    saveSession,snapshotSession,adoptBundle,undo,mountSessionHistory,ctx:studioSession,
    open:(id,kind)=>switchSession(studioSession,id,kind),
    remember:next=>sessions().remember(SESSION_POINTER,next,next.project),
    conflict:error=>sessionError(studioSession,s,s.project,error)});
}
function mountCreationChoices(host,s){
  const meta=ensureProject(s);
  root.TAFirstCardPanel?.launchers(host.closest('.ai-create'),s.busy,s);
  if(meta.status==='adopted'){
    const resume=document.createElement('button');resume.type='button';resume.className='btn btn-primary';
    resume.dataset.continueProject='';resume.textContent=UI().t('继续精修已入库作品');resume.disabled=s.busy;
    resume.onclick=()=>continueProject(s);host.closest('.ai-create').prepend(resume);
  }
}
