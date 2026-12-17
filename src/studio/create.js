// Build creation requests, extend a world and adopt or undo a batch.
function createStudioBatches(ctx) {
  async function create() {
    return generateCreation("");
  }
  function creationPlans(batchId=data().creationBatchId) {
    const order = Object.keys(AI().MODULES);
    return data()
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
    data().creationHistory = data().creationHistory.slice(-16);
    persist();
  }
  // Build the next request for both live disclosure and delivery. Each later
  // module is budgeted again once earlier replies have joined the context.
  function creationContext(module,{snapshot,inputs,reference,instruction,virtual,created,previousDrafts,plans}) {
    const task='create:'+module, options=inputs.creationRefOptions;
    const project=(context)=>root.TAReferenceScope.requestBook(reference.book,snapshot.brief,[],options,task,context);
    if(module==='status'){
      const settings={};
      const character=created.character ?? previousDrafts.character ?? reference.card;
      const world=created.world ?? previousDrafts.world;
      if(character)settings.character=AI().copy(character);
      const context={brief:snapshot.brief,instruction,ideas:contextIdeas(snapshot),answers:snapshot.answers,
        created:settings,currentDraft:previousDrafts.status ?? null};
      if(world)settings.world=AI().copy(world);
      else if(reference.book){settings.world=null;settings.world=project(context);}
      return context;
    }
    const context=root.NIJANCreation.context(snapshot,{
      instruction, previousDrafts, currentDraft:previousDrafts[module], created, reference:{card:reference.card,book:null},
    });
    // Include locks before projecting references so the exact outgoing request
    // (even a combined card + book response) fits the selected model.
    if(module==='character' || module==='world'){
      const card=plans.find(p=>p.task==='create:character'),book=plans.find(p=>p.task==='create:world');
      if(card?.lockedFields?.length)context.lockedFields=[...card.lockedFields];
      if(book?.lockedEntryIds?.length){
        const entries=book.operations.find(op=>op.kind==='add').value.entries;
        const locked=new Set(book.lockedEntryIds.map(root.TAStore.idKey));
        context.lockedEntryIds=[...book.lockedEntryIds];
        context.lockedEntries=entries.flatMap(({id,comment},index)=>
          locked.has(root.TAStore.idKey(id))?[{id,comment,index}]:[]);
      }
    }
    context.history=AI().copy(snapshot.creationHistory);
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
        bookId:reference.book?.id ?? peer('world','worldBooks')?.id,creationRefOptions:options,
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
    return {context,task:'create:'+module,projected};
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
    context.append={name:draft.name,count,existing:draft.entries.map(({comment,keys,secondaryKeys})=>({comment,keys,secondaryKeys}))};
    context.reference.book=root.TAReferenceScope.requestBook(sources.book,[snapshot.brief,instruction].join('\n'),
      [],inputs.creationRefOptions,'create:world',context);
    const creationInput={...inputs,appendRevision:plan.draftRevision ?? null};
    return execute('继续追加新条目',async(signal,active)=>{
      const result=await root.NIJANModel.runTask('create:world',context,{
        signal,label:UI().t('继续追加新条目'),workBatch:root.TAStore.idKey(plan.batchId),draftId:plan.id,creationInput,writingSelections:inputs.writingSelections,
      });
      if(!active())return;
      const record=root.NIJANModel.recordFor(signal);
      const next=await deliverAppend(plan.id,creationInput,result,record);
      if(active())status('studio.appended',{count:next.operations[0].value.entries.length-draft.entries.length});
    },plan.batchId);
  }
  async function deliverAppend(id,creationInput,result,record){
    const s=data(),active=sessionGuard(s),plan=root.TAStore.byId(s.plans,id);
    const {appendRevision,...inputs}=creationInput;
    if(plan?.task!=='create:world' || root.NIJANCreation.fixed(plan) || !root.TAStore.sameId(plan.batchId,record.workBatch) ||
        (plan.draftRevision ?? null)!==appendRevision)throw Error('样稿已变化，请重新提出修改要求。');
    const sourceKey=record.sourceKey || await root.TACreationRecords.sourceKey(record.output);
    if(!active())return;
    const next=root.NIJANCreation.appendWorld(lib(),plan,result,{recordId:record.workOrigin || record.id,sourceKey});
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
  function rememberCreationIssues(s,batchId,delivered,issues,instruction){
    const settled=new Set([...delivered,...issues.map(issue=>issue.kind)]);
    const retained=(s.creationFailures || []).filter(row=>!root.TAStore.sameId(row.batchId,batchId) || !settled.has(row.kind));
    const records=root.NIJANModel.history();
    for(const issue of issues){
      const row={...issue,batchId,instruction};
      const source=records.find(record=>record.id===row.recordId);
      // Durable work and continuation records already have a local copy.
      // Only keep a sanitized fallback for a failed, session-only reply.
      if(source?.output && !source.recovery && !root.TACreationRecords.isWork(source))
        row.rawReply=root.TASystemMessagePanel?.clean(source.output);
      retained.push(row);
    }
    s.creationFailures=retained.slice(-24);
  }
  function resolveCreationIssue(record){
    const s=data(),origin=record.recovery?.origin ?? record.id;
    s.creationFailures=s.creationFailures?.filter(row=>row.kind!==record.task.slice(7) || row.recordId!==origin);
  }
  function deliverRecoveredModule(record,result){
    const {task,recovery}=record,kind=task.slice(7),s=data(),{context}=recovery;
    let batchId=root.TAStore.idKey(recovery.batch) ?? root.TAStore.uid('batch');
    let previous=creationPlans(batchId).find(p=>p.task===task),inputs=recovery.creationInput;
    const failure=s.creationFailures?.find(row=>root.TAStore.sameId(row.batchId,batchId) && row.kind===kind);
    // A late continuation must never replace a newer delivery or a manually
    // edited/locked draft. Give it a separate preview and adoption receipt.
    if((failure && failure.recordId!==recovery.origin) || (previous && (!failure || root.NIJANCreation.fixed(previous) ||
       !AI().same(root.NIJANCreation.draftResult(previous)[kind],context.currentDraft)))){
      previous=null;
      batchId=root.TAStore.uid('batch');
      inputs={...inputs,modules:[kind]};
    }
    const {virtual}=root.NIJANCreation.stageDrafts(lib(),creationPlans(batchId),[kind]);
    const plan=root.TACreativeBatch.plan(virtual,kind,result,context,{previous,batchId,inputs});
    if(previous)s.plans=s.plans.filter(p=>p!==previous);
    rememberPlan(plan,plan.result,'create:'+batchId+':'+kind);
    return plan;
  }
  async function generateCreation(instruction,onlyPlan=null,appendCount=0,retry=null) {
    if(ctx.controller || ctx.openingDraft) return false;
    const s = data();
    syncCreationInputs();
    if(retry && (!s.creationFailures?.includes(retry) || !root.TAStore.sameId(retry.batchId,s.creationBatchId)))return false;
    if(onlyPlan && (!s.plans.includes(onlyPlan) || root.NIJANCreation.fixed(onlyPlan)))return false;
    const batchId=root.TAStore.idKey(onlyPlan?.batchId) ?? root.TAStore.idKey(s.creationBatchId) ?? root.TAStore.uid('batch');
    const archived=onlyPlan && (!root.TAStore.sameId(batchId,s.creationBatchId) || s.mode!=='create') ? onlyPlan.creationInput || {} : null;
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
    const snapshot = {brief,modules:[...selected],answers:AI().copy(archived ? archived.answers || [] : s.answers),
        ideas:AI().copy(archived ? archived.ideas || [] : s.ideas),creationHistory:AI().copy(archived ? [] : s.creationHistory)},
      inputs = {brief,modules:onlyPlan ? root.NIJANCreation.modulesForDraft(onlyPlan,s.plans) : [...selected],
        questions:AI().copy(archived ? archived.questions || [] : s.questions),answers:snapshot.answers,ideas:snapshot.ideas,
        cardId:sources.card?.id ?? '',bookId:sources.book?.id ?? '',castIds:[...(archived ? archived.castIds || [] : s.creationCast)]};
    inputs.creationRefOptions=AI().copy(scopeFor(inputs.bookId,archived?archived.creationRefOptions:creationOptions(s)));
    const ownDraft=onlyPlan && !root.TAStore.sameId(onlyPlan.id,s.writingDraftId);
    const revision=s.writingDraftRevision;
    let writing=AI().copy(ownDraft ? onlyPlan.creationInput?.writingSelections : s.writingSelections);
    if(!archived && !await currentCreationSources())return false;
    if(!current() || (onlyPlan && !s.plans.includes(onlyPlan)))return false;
    // An explicit resolution of a newer saved revision supersedes the old excerpts.
    if(!ownDraft && s.writingDraftRevision!==revision)writing=s.writingSelections;
    const existing=creationPlans(batchId);
    const modules=root.NIJANCreation.modulesToRun(selected,existing,retry?.kind || onlyPlan?.task.slice(7));
    if(!modules.length){
      const message='所选模块均已锁定或采用。请解锁一栏，或另起一稿。';
      status(message);UI().toast(UI().t(message));return false;
    }
    if(onlyPlan || retry)snapshot.modules=[...modules];
    if(writing?.some(row=>row.parts.length)){
      inputs.writingSelections=root.TAWritingSourceSession.snapshot(writing);
      snapshot.writingSelections=inputs.writingSelections;
    }
    if(appendCount){
      if(!existing.includes(onlyPlan)){UI().toast(UI().t('样稿已变化，请重新提出修改要求。'));return false;}
      return extendWorld(onlyPlan,appendCount,instruction,snapshot,inputs,sources);
    }
    const workRun = root.TAStore.uid('generation');
    if(!onlyPlan)s.creationBatchId=batchId;
    if (instruction && !onlyPlan && !retry) {
      rememberCreation("user", instruction);
      snapshot.creationHistory=AI().copy(s.creationHistory);
      s.creationMessage = "";
    }
    return execute("正在准备创作…", async (signal, active) => {
      const {virtual,created,previousDrafts}=root.NIJANCreation.stageDrafts(lib(),existing,modules);
      const previousFor=module=>existing.find(row=>row.task==='create:'+module);
      const contextFor=module=>creationContext(module,{snapshot,inputs,reference:sources,instruction,virtual,created,previousDrafts,plans:creationPlans(batchId)});
      let failedId;
      const {delivered,issues}=await root.TACreativeBatch.run({
        modules,contextFor,active,
        async request(module,context,offered){
          status('creation.generating',{kind:module});
          try{
            return await root.NIJANModel.runTask('create:'+module,context,{
              signal,label:'创作'+AI().MODULES[module],workKinds:offered,workBatch:batchId,
              workRun,workSelection:modules.filter(root.TACreativeBatch.isWork),
              writingSelections:inputs.writingSelections,creationInput:inputs,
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
          if(!await protectDraft(plan,!!previous) || !active())return;
          created[module]=plan.result[module];
          if(previous)s.plans=s.plans.filter(row=>!root.TAStore.sameId(row.id,previous.id));
          rememberPlan(plan,plan.result,'create:'+batchId+':'+module);
          if(root.TAStore.sameId(s.creationBatchId,batchId) && (root.TAStore.sameId(previous?.id,s.writingDraftId) || !onlyPlan && modules.filter(root.TACreativeBatch.isWork).length===1 && root.TACreativeBatch.isWork(module))){
            root.TAWritingSourceSession?.attach(s,plan,true);
          }
          if(plan.draftSaveError && recordId){
            const record=root.NIJANModel.history().find(row=>row.id===recordId);
            if(record){
              record.failedDraftKinds=[...new Set([...(record.failedDraftKinds || []),module])];
              await root.TACreationRecords.save(record);
            }
          }
        },
      }).catch(error=>{
        if(active() && error.issues?.length)rememberCreationIssues(s,batchId,[],error.issues,instruction);
        throw error;
      });
      if(!active())return;
      rememberCreationIssues(s,batchId,delivered,issues,instruction);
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
    if (!root.NIJANModel.configured()) {
      UI().toast(UI().t("先在设置里连接模型。"));
      UI().openSettings();
      return;
    }
    if (adjust) {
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
    modelReference(s.brief,[],'discuss',context);
    s.creationMessage = "";
    rememberCreation("user", note);
    const submitted = s.creationHistory.at(-1);
    const completed = await execute("正在阅读当前稿和你的建议…", async (signal, active) => {
      const result = await root.NIJANModel.runTask("discuss", context, { signal, label: "创作沟通" });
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
      brief: inputs.brief, modules: inputs.modules, answers: inputs.answers, ideas: inputs.ideas,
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
          result = await root.NIJANModel.runTask(task, context, { signal, label: isQuestion ? "创作追问" : "创作灵感" });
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
    try{
      const {next,targets,draftWorks,receipt,members}=bundle.prepare(lib(),s.plans,batchId,UI().t);
      const changes=members.map(p=>drafts.onAdopt(p,receipt)).filter(Boolean);
      await root.TAHistory.commitWorks(next,targets,{draftWorks,reason:'整套采纳并自动绑定',historyRequired:true,
        recordChanges:true,draft:changes.length?changes:null});
      const applied=new Set(receipt.operations.map(op=>op.key));
      for(const plan of members){
        for(const op of plan.operations)if(applied.has(op.key))op.applied=true;
        if(drafts.isWork(plan)){delete plan.draftRevision;delete plan.draftSaveError;}
      }
      s.receipt=receipt;trackSelection(receipt.operations);status('整套草稿已采纳');persist();refresh();
    }catch(error){UI().toast(UI().t(error.message),{kind:'error'});}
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
  async function undoBundle(s){
    const receipt=s.receipt,next=structuredClone(lib()),plans=structuredClone(receipt.bundle.plans);
    AI().undo(next,receipt);
    const changes=[];
    for(const plan of plans){
      const draft=root.TAStudioDrafts.onUndo(plan);
      if(draft){changes.push(draft);plan.draftRevision=draft.row.revision;}
    }
    await UI().commitLibrary(next,[],false,changes.length?changes:null);
    const restored=new Map(plans.map(plan=>[root.TAStore.idKey(plan.id),plan]));
    s.plans=s.plans.map(plan=>{
      const key=root.TAStore.idKey(plan.id),copy=restored.get(key);restored.delete(key);return copy || plan;
    }).concat([...restored.values()]);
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
