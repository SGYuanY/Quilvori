// Prepare reference controls and draft navigation before installing public callbacks.
function createStudioControls(ctx) {
  const referencePanels = new WeakMap();
  function paintConnection() {
    root.TAPlaytestPanel?.paintConnection();
    root.TAFirstCardPanel?.paintConnection?.();
    const select = document.getElementById("studio-profile");
    if (!select) return;
    const api = root.NIJANModel, status = api.credentialStatus();
    const available = !status.opening && !status.locked;
    const profiles = available ? api.profiles() : [];
    if (profiles.length !== select.options.length || profiles.some((row, i) =>
      row.id !== select.options[i].value || row.name !== select.options[i].text)) {
      select.replaceChildren();
      for (const row of profiles) select.add(new Option(row.name, row.id));
    }
    const active = profiles.find(row => row.active);
    if (active) select.value = active.id;
    select.disabled = !available || data().busy;
    const s=data(),profileId=requestProfileId(s);
    for(const picker of document.querySelectorAll('[data-studio-request],[data-polish-picker]'))
      root.TAProfilePicker.refresh(picker,picker.hasAttribute('data-polish-picker')?s.polishProfileId:profileId,!available || s.busy);
    const model = available && api.load().model;
    document.getElementById("ai-connection").textContent =
      model || UI().t(status.opening ? "正在解锁保存的密钥…" : "连接模型");
    const details = document.getElementById("ai-model-details");
    if (model || profileId) {
      const limits = api.capabilities(profileId), out = api.effectiveOutputLimit?.(profileId);
      details.textContent = [UI().t("上下文窗口") + " · " + (limits.manual || limits.context || UI().t("接口未提供")),
        UI().t("单次最大输出") + " · " + (out || UI().t("跟随接口")),
        UI().t("推荐推理强度") + " · " + (limits.recommended || UI().t("自动（由接口决定）"))].join("　|　");
    } else details.textContent = status.locked && status.issue ? UI().t(status.issue) : "";
    details.hidden = !details.textContent;
    // A catalog refresh or credential unlock can change the effective limit
    // without changing any of the author's reference selections.
    referencePanels.get(document.querySelector('[data-ref-scope-panel]'))?.();
  }
  const targetSearchText = new WeakMap();
  function targetMatches(item,query) {
    if (!query) return true;
    let cached = targetSearchText.get(item);
    if (!cached || cached.comment !== item.comment || cached.content !== item.content) {
      cached = {comment:item.comment, content:item.content, text:((item.comment || "")+" "+(item.content || "")).toLowerCase()};
      targetSearchText.set(item,cached);
    }
    return cached.text.includes(query);
  }
  function targetRows(list,checked,query) {
    const inspect=esc(UI().t("查看")),filter=query.toLowerCase();
    return list.map(item=>{
      const title=esc(item.comment || UI().t("未命名")),id=esc(item.id);
      return `<div class="ai-target-row" ${targetMatches(item,filter) ? "" : "hidden"}>
        <label class="check"><input type="checkbox" data-target="${id}" ${hasId(checked, item.id) ? "checked" : ""}><span data-no-translate>${title}</span></label>
        <button type="button" class="ai-inspect" data-focus="${id}" data-no-translate aria-label="${inspect} · ${title}">${inspect}</button>
      </div>`;
    }).join("") || `<p class="help">${esc(UI().t("先选择或导入一份内容。"))}</p>`;
  }
  function mountReferencePanel(stage, s) {
    const panel = stage.querySelector('[data-ref-scope-panel]');
    if (!panel) return;
    const t = UI().t, creating = s.mode==='create';
    const options=creating ? creationOptions(s) : editReferences(s);
    const refs=creating ? s.creationReferences : s;
    const sourceBook=root.TAStore.byId(lib().worldBooks,refs.bookId),sourceCard=root.TAStore.byId(lib().characters,refs.cardId);
    const linked = sourceBook && !sourceCard && linkedCard(sourceBook.id);
    const label = key => esc(t(key));
    const names = {auto:creating?'自动按相关性精简':'自动（8 万字内全发）', full:'尽量发送全书', selected:'手动挑选参考条目'};
    const compact=creating && !sourceCard && !sourceBook;
    panel.classList.toggle('qv-ref-compact',compact);
    if(compact)panel.dataset.refEmpty='true';
    else delete panel.dataset.refEmpty;
    const heading=`<h3>${label('本次发给 AI 的参考资料')}</h3>`;
    panel.innerHTML = compact ? `${heading}<span>${label('当前未选参考（可在上方选入参考角色卡或世界书）')}</span>
      <p data-ref-notice role="status" hidden></p>` : `${heading}
      <div class="qv-ref-grid"><section data-ref-card data-state="${sourceCard ? 'complete' : 'missing'}">
        <h4>${label('参考角色卡')}</h4>${sourceCard ? '<strong data-no-translate>'+esc(sourceCard.name)+'</strong> <span data-ref-card-tokens></span>' : '<strong>'+label('未选参考角色卡')+'</strong>'}
        ${linked ? '<button type="button" class="btn btn-small" data-ref-pick-linked-card>'+label('选上关联角色卡')+' · <span data-no-translate>'+esc(linked.name)+'</span></button>' : ''}
      </section><section data-ref-book><h4>${label('参考世界书')}</h4>
        ${sourceBook ? '<strong data-no-translate>'+esc(sourceBook.name)+'</strong>' : label('未选参考世界书')}
        <p data-ref-count></p><p data-ref-targets class="help"></p><p data-ref-notice role="status"></p>
      </section></div>
      ${sourceBook ? `<label class="field"><span class="field-label">${label('世界书参考范围')}</span>
        <select data-ref-book-mode>${Object.entries(names).map(([key,name]) => '<option value="'+key+'">'+label(name)+'</option>').join('')}</select></label>
        <div data-ref-manual hidden><input type="search" data-ref-search aria-label="${label('查找参考条目')}" placeholder="${label('查找参考条目')}">
          <div class="row">
            <button type="button" class="btn btn-small" data-ref-all>${label('全选参考条目')}</button>
            <button type="button" class="btn btn-small" data-ref-clear>${label('清空参考条目')}</button>
            <button type="button" class="btn btn-small" data-ref-constant>${label('勾选常驻条目')}</button>
          </div><div data-ref-options></div></div>
        <details data-ref-included><summary>${label('查看本次包含的参考条目')}</summary><ul></ul></details>` : ''}`;
    const get = selector => panel.querySelector(selector);
    const pick = get('[data-ref-pick-linked-card]');
    if (pick) pick.onclick = () => {
      refs.cardId = linked.id;
      if(creating){persist();refresh();}
      else changeScope();
    };
    const select = get('[data-ref-book-mode]'), manual = get('[data-ref-manual]');
    function paint() {
      const notice=get('[data-ref-notice]');
      let preview;
      try{preview=creating ? creationPreview(s) : {context:editContext(s.instruction.trim()),task:'edit'};}
      catch(error){
        if(!creating || !String(error.message).startsWith('writing.'))throw error;
        notice.textContent=t(error.message);
        notice.hidden=false;
        panel.dataset.overLimit='true';
        for(const submit of stage.querySelectorAll('#ai-create,#ai-create-adjust,#ai-questions,#ai-ideas,#ai-discuss'))submit.disabled=true;
        return;
      }
      if(creating)for(const submit of stage.querySelectorAll('#ai-questions,#ai-ideas,#ai-discuss'))submit.disabled=s.busy;
      const {context,task,projected}=preview;
      const info=AI().describeReference(projected || context.reference);
      const {book:scope} = info, limited = requestTooLarge(context,task);
      const count = get('[data-ref-count]'), targets = get('[data-ref-targets]'), book = get('[data-ref-book]');
      const cardTokens = get('[data-ref-card-tokens]');
      if (cardTokens) cardTokens.textContent = t('ref.tokens', info.card);
      if(count)count.textContent = scope.selected ? t('ref.count', scope) : '';
      if(targets)targets.textContent = scope.targets ? t('ref.targets', {count:scope.targets}) : '';
      const state = limited || scope.omitted ? 'omitted' : !scope.selected ? 'missing' : 'complete';
      if(book)book.dataset.state = state;
      notice.textContent = limited ? t('ref.limit', {count:scope.fitEntries}) :
        scope.omitted ? t(options.mode==='auto'?'ref.omitted':'ref.manualOmitted', {count:scope.omitted}) :
        scope.selected ? t('完整参考') : '';
      notice.hidden=!notice.textContent;
      panel.dataset.overLimit = String(limited);
      for(const editor of stage.querySelectorAll('[data-draft-editor][open]')){
        paintRefinement(editor,root.TAStore.byId(s.plans,editor.dataset.draftEditor));
      }
      for(const submit of stage.querySelectorAll(creating?'#ai-create, #ai-create-adjust':'#ai-revise')){
        submit.disabled=s.busy || limited || (creating && !s.modules.length);
      }
      if (select) {
        select.value = options.mode; manual.hidden = options.mode !== 'selected';
        get('[data-ref-included] ul').innerHTML = scope.entries.map(entry =>
          '<li data-ref-included-id="'+esc(entry.id)+'" data-no-translate>'+esc(entry.name || t('未命名'))+'</li>').join('');
      }
    }
    if (select) {
      const choices = get('[data-ref-options]'), search = get('[data-ref-search]');
      let available = [];
      function showChoices() {
        if (options.mode !== 'selected' || choices.childElementCount) return;
        available = sourceBook.entries.filter(entry => creating || s.kind !== 'world' || !s.entryFields.length || !hasId(s.entries, entry.id));
        choices.innerHTML = available.map(entry => '<label class="check"><input type="checkbox" data-ref-entry="'+esc(entry.id)+'"'+
          (hasId(options.selectedIds, entry.id) ? ' checked' : '')+'><span data-no-translate>'+esc(entry.comment || t('未命名'))+'</span></label>').join('');
      }
      function setSelection(include) {
        options.selectedIds=available.filter(include).map(entry=>entry.id);
        for(const check of choices.querySelectorAll('[data-ref-entry]'))check.checked=hasId(options.selectedIds,check.dataset.refEntry);
        persist();paint();
      }
      get('[data-ref-all]').onclick=()=>setSelection(()=>true);
      get('[data-ref-clear]').onclick=()=>setSelection(()=>false);
      get('[data-ref-constant]').onclick=()=>setSelection(entry=>
        (entry.constant && entry.enabled!==false) || hasId(options.selectedIds,entry.id));
      select.onchange = () => { options.mode = select.value; showChoices(); persist(); paint(); };
      search.oninput = () => {
        const needle = search.value.trim().toLowerCase();
        [...choices.children].forEach((row, i) => { row.hidden = !targetMatches(available[i], needle); });
      };
      choices.onchange = event => {
        const item = root.TAStore.byId(available, event.target.dataset.refEntry);
        if (!item) return;
        options.selectedIds = options.selectedIds.filter(id => !root.TAStore.sameId(id, item.id));
        if (event.target.checked) options.selectedIds.push(item.id);
        persist(); paint();
      };
      showChoices();
    }
    let frame = 0;
    for(const field of stage.querySelectorAll(creating?'#ai-brief,[data-answer],[data-idea]':'#ai-instruction'))field.addEventListener('input', () => {
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; if (panel.isConnected) paint(); });
    });
    referencePanels.set(panel,paint);
    return paint;
  }
  // While IndexedDB resolves the destination, the visible controls still belong to the previous draft.
  function lockDraftForm(){
    const form=document.querySelector('#stage .ai-workbench');
    if(!form)return ()=>{};
    const controls=[...form.querySelectorAll('button:enabled,input:enabled,select:enabled,textarea:enabled')];
    const inert=form.inert,busy=form.getAttribute('aria-busy');
    form.inert=true;form.setAttribute('aria-busy','true');
    for(const control of controls)control.disabled=true;
    return ()=>{
      if(!form.isConnected)return;
      form.inert=inert;
      if(busy===null)form.removeAttribute('aria-busy');else form.setAttribute('aria-busy',busy);
      for(const control of controls)if(control.isConnected)control.disabled=false;
    };
  }
  async function openDraft(id) {
    if(ctx.controller || ctx.openingDraft){
      UI().toast(UI().t('已有任务正在运行，可先打开其他栏目。'),{kind:'warning'});
      return false;
    }
    const s=data(),route=UI().state.route;
    const active=sessionGuard(s);
    const pending=flushPersist();
    const saved=root.TAStudioDrafts.pending().find(row=>root.TAStore.sameId(row.plan.id,id));
    if(!saved)return false;
    let plan=root.TAStore.byId(s.plans,id);
    if(!plan || (!plan.draftRevision && saved.revision)){
      plan=structuredClone(saved.plan);
      s.plans=s.plans.filter(row=>!root.TAStore.sameId(row.batchId,plan.batchId) || row.task!==plan.task).concat(plan);
    }
    const unlock=lockDraftForm();
    ctx.openingDraft=true;
    try{
      const different=!root.TAStore.sameId(s.creationBatchId,plan.batchId);
      // A session conflict must not prevent resolving a newer revision of
      // the same manuscript in the independent drafts table.
      if((await pending===false && different) || !active())return false;
      const owner=different && root.TACreationSessions ? (await root.TACreationSessions.list()).find(row=>
        root.TAStore.sameId(row.drafts?.creationBatchId,plan.batchId)) : null;
      if(!active() || UI().state.route!==route)return false;
      // Commit selections only after the destination owns the form.
      plan=await currentWritingDraft(plan,true,false);
      if(!plan || !active() || ctx.controller || UI().state.route!==route)return false;
      if(owner){
        const restored=sessionState({session:owner});
        restored.plans=hydratedPlans(restored).filter(row=>!root.TAStore.sameId(row.id,id)).concat(plan);
        root.TAWritingSourceSession?.attach(restored,plan,true);
        for(const key of Object.keys(s))delete s[key];
        Object.assign(s,restored);
      }else if(different || !s.brief){
          if(different){
            s.project=null;s.continuing=false;s.continuationMessages=[];s.annotations={};delete s.adaptive;
          }
          const input=plan.creationInput || {};
          const modules=root.NIJANCreation.modulesForDraft(plan,s.plans);
          Object.assign(s,{brief:input.brief ?? plan.request ?? '',modules,questions:structuredClone(input.questions || []),
            answers:structuredClone(input.answers || []),ideas:structuredClone(input.ideas || []),
            creationReferences:{cardId:root.TAStore.byId(lib().characters,input.cardId)?.id ?? '',bookId:root.TAStore.byId(lib().worldBooks,input.bookId)?.id ?? ''},
            creationRefOptions:scopeFor(input.bookId ?? '',AI().copy(input.creationRefOptions)),
            creationCast:(input.castIds || []).map(id=>root.TAStore.byId(lib().characters,id)?.id).filter(id=>id!=null),
            detachedReferences:input.detachedReferences,creationHistory:[],creationMessage:''});
      }
      s.allowClear=false;
      s.mode="create";s.creationBatchId=plan.batchId;s.writingSlot='project';
      persist();await UI().go("studio");
    }finally{ctx.openingDraft=false;unlock();}
    if(!active() || UI().state.route!=='studio' || s.mode!=='create')return false;
    const node=document.querySelector('[data-plan="'+CSS.escape(plan.id)+'"]');
    if(!node)return false;
    node.scrollIntoView({block:"start"});
    node.querySelector("[data-apply]")?.focus({preventScroll:true});
    return true;
  }
  return { paintConnection, targetMatches, targetRows, mountReferencePanel, lockDraftForm, openDraft };
}
const { paintConnection, targetMatches, targetRows, mountReferencePanel, lockDraftForm, openDraft } = createStudioControls(studioSession);
// The session store owns authored choices and conversations. The independent
// draft shelf remains the authority for versioned, unadopted manuscripts.
const SESSION_POINTER='quilvori.creation.active.v1';
const sameChoice=(a,b)=>root.TAStore.idKey(a)===root.TAStore.idKey(b);
const sessionSlot=s=>s.mode==='pair' && !s.continuing?'refineProject':'project';
function hydratedPlans(s){
  const all=root.TAStudioDrafts.rehydrate(s.plans);
  if(!s.sessionOnly)return all;
  const batches=new Set([s.creationBatchId,...s.plans.map(p=>p.batchId)].map(root.TAStore.idKey));
  return all.filter(p=>!root.TAStudioDrafts.isWork(p) || batches.has(root.TAStore.idKey(p.batchId)));
}
function sessionError(ctx,s,meta,error){
  if(error.notified)return;
  const options={kind:'warning',id:'session-save'};
  if(error.code==='session-conflict' && meta){
    meta.conflict=true;
    if(ctx.state===s){
      saveSession(s);ctx.historyPanel?.refresh(meta);
      if(meta!==s.project || !sessions().readOnly(s))options.action={label:UI().t('另存为新会话'),onClick:()=>forkSession(s,meta)};
    }
  }
  UI().toast(UI().t(error.message || '保存当前会话失败，请重试。'),options);
}
function forkSession(s,meta){
  return s[sessionSlot(s)]===meta && (meta!==s.project || !sessions().readOnly(s)) &&
    sessions().fork(studioSession,s,meta,persist,()=>{saveSession(s);refresh();},snapshotSession,SESSION_POINTER);
}
function sessionMeta(row,saved=true){
  const {messages,drafts,writingSelections,brief,modelProfileId,...meta}=row;
  return {...meta,stamp:saved?row.updatedAt:null,renamed:saved && !!row.title};
}
function ensureProject(s){
  const key=sessionSlot(s);
  sessions().switchWriting(s,key);
  if(!s[key]){
    const kind=key==='refineProject'?'pair-refine':s.modules.includes('world') && !s.modules.includes('character')?'world':'character';
    s[key]=sessionMeta(root.TACreationSessions.create({kind}),false);
  }
  return s[key];
}
function sessionGuidance(s){
  if(!sessions().inLibrary(s))return {};
  const meta=s[sessionSlot(s)],memory=meta?.memoryDigest;
  const authoringPresets=(meta?.presetIds || []).flatMap(id=>{
    const item=root.TAAuthoringPresets.byId(lib(),id);
    return item?[{name:item.name,category:item.category,content:item.content}]:[];
  });
  const digest=memory && (memory.toneAndGenre || memory.lockedFacts.length || memory.rejectedDirections.length || memory.acceptedSummary.length);
  return {...(digest?{sessionMemoryDigest:AI().copy(memory)}:{}),...(authoringPresets.length?{authoringPresets}:{})};
}
function snapshotSession(s,meta,expert=s.firstCardExpert){
  const refine=meta.kind==='pair-refine',p=s.pairSelection;
  const lastView=sessions().snapshotView(s,meta,expert);
  const {stamp,explicit,renamed,conflict,...row}=meta;
  const active=s.mode==='pair',bound=meta.boundWorks;
  const plans=s.plans.filter(plan=>refine ? sessions().editFor(plan,p) || plan.task==='pair-review' &&
    sameChoice(plan.pair.cardId,p?.cardId) && sameChoice(plan.pair.bookId,p?.bookId) :
    root.TAStore.sameId(plan.batchId,s.creationBatchId) && plan.task.startsWith('create:'));
  const brief=refine?p?.note || s.instruction:s.brief;
  if(!meta.renamed && brief?.trim())row.title=Array.from(brief.trim().split('\n')[0]).slice(0,48).join('');
  if(refine && p)row.boundWorks={...bound,characterId:p.cardId===''?null:p.cardId,bookId:p.bookId===''?null:p.bookId};
  if(row.status!=='adopted')row.status=plans.length?'draft_ready':'drafting';
  meta.status=row.status;meta.title=row.title;meta.boundWorks=row.boundWorks;
  const fields=['modules','questions','ideas','answers','creationReferences','creationRefOptions','creationCast','creationBatchId','detachedReferences',
      'creationMessage','draftRequests','annotations','writingDraftId','writingDraftRevision','writingSelectionEdited','polishProfileId','adaptive'];
  const drafts=refine?{pairSelection:p,...sessions().editForm(s)}:Object.fromEntries(fields.filter(key=>s[key]!==undefined).map(key=>[key,s[key]]));
  // A saved card/book is referenced by batch; never persist a stale second copy.
  drafts.plans=plans.filter(plan=>!root.TAStudioDrafts.isWork(plan) || !plan.draftRevision || plan.draftSaveError);
  if(s.continuing && active)sessions().captureReview(s);
  const review=refine || s.continuing?s:s.continuationForm;
  const messages=[...(refine?[]:s.creationHistory),...(refine || s.continuing?s.pairMessages || []:s.continuationMessages || []),
    ...(review?s.history.filter(m=>matchesEditScope(m,review.pairSelection)):[])];
  if(row.status==='adopted' && review)savePendingBatches({...review,plans:s.plans},messages);
  return structuredClone({...row,lastView,brief:brief || '',modelProfileId:(active?p?.profileId:s.profileId) ?? '',
    writingSelections:s.writingSelections,messages,drafts:row.status==='adopted'?[]:drafts});
}
function queueSession(ctx,s){
  const meta=s[sessionSlot(s)];
  if(!meta || !['create','pair'].includes(s.mode) || !root.TACreationSessions || meta===s.project && sessions().readOnly(s))return ctx.pendingSession;
  const p=s.pairSelection;
  if(!meta.stamp && !meta.explicit && meta.firstCard && sessions().isBlankStudioSession(s,meta,'character'))return ctx.pendingSession;
  if(!meta.stamp && !meta.explicit && !meta.blueprint && !meta.presetIds.length &&
     !s.writingSelections.length && (s.mode==='pair'?!p?.note && !s.instruction:!s.brief && !s.creationMessage && !s.creationBatchId))return ctx.pendingSession;
  const row=snapshotSession(s,meta),epoch=ctx.historyEpoch;
  const owner=root.TALibraryDB.identity();
  // Serialize saves so fast typing, immediate switching and deletion cannot
  // race a preceding IDB write or resurrect a deleted record.
  const save=async()=>{
    if(meta.conflict || epoch!==ctx.historyEpoch || owner!==root.TALibraryDB.identity() || !sessions().inLibrary(s))return false;
    try{
      const saved=await root.TACreationSessions.save({...row,updatedAt:meta.updatedAt},meta.stamp);
      if(epoch!==ctx.historyEpoch || owner!==root.TALibraryDB.identity())return false;
      meta.stamp=meta.updatedAt=saved.updatedAt;
      if(ctx.state===s && s[sessionSlot(s)]===meta){
        sessions().remember(SESSION_POINTER,s,meta);
        ctx.historyPanel?.refresh(meta);
      }
      return true;
    }catch(error){
      if(epoch===ctx.historyEpoch)sessionError(ctx,s,meta,error);
      return false;
    }
  };
  return ctx.pendingSession=Promise.resolve(ctx.pendingSession).then(save);
}
function sessionState({session:row,card,book}){
  const refine=row.kind==='pair-refine',adopted=row.status==='adopted';
  const s=initial(),form=row.drafts;
  const meta=sessionMeta(row);
  s.sessionOnly=true;
  s[refine?'refineProject':'project']=meta;
  sessions().restoreView(s,row);
  s.writingSlot=sessionSlot(s);
  s.profileId=row.modelProfileId;s.writingSelections=row.writingSelections;
  s.creationHistory=row.messages.filter(m=>!['pair','pending'].includes(m.kind) && !m.scope).map(m=>typeof m==='string'?{role:'user',text:m}:m);
  s.pairMessages=row.messages.filter(m=>m.kind==='pair');
  s.history=row.messages.filter(m=>m.scope);
  s.brief=refine?'':row.brief;s.modules=[refine?'character':row.kind];
  if(!adopted && form && !Array.isArray(form)){
    for(const key of ['modules','questions','answers','ideas','creationCast','detachedReferences'])
      if(Array.isArray(form[key]))s[key]=form[key];
    for(const key of ['creationReferences','creationRefOptions','draftRequests','annotations','pairSelection','adaptive'])
      if(form[key] && typeof form[key]==='object' && !Array.isArray(form[key]))s[key]=form[key];
    for(const key of ['creationMessage','creationBatchId','polishProfileId','writingDraftId','writingDraftRevision'])
      if(['string','number'].includes(typeof form[key]))s[key]=form[key];
    s.writingSelectionEdited=!!form.writingSelectionEdited;
    if(Array.isArray(form.plans) && !refine)s.plans=form.plans.filter(plan=>isCreationPreview(plan,s.creationBatchId));
  }
  if(adopted || s.mode==='pair'){
    s.cardId=card?.id ?? '';s.bookId=book?.id ?? '';
    s.pairSelection={entries:null,note:refine?row.brief:'',...s.pairSelection,cardId:s.cardId,bookId:s.bookId,manualBook:true,profileId:row.modelProfileId};
    if(!book)s.kind='character';
    if(adopted)restorePendingBatches(s,row,card,book);
    else{
      sessions().restoreEditor(s,form,card,book);
      restoreReviewPlans(s,form?.plans,card,book);
    }
    if(adopted && !refine)sessions().captureReview(s);
  }
  return s;
}
async function switchSession(ctx,id,request,target){
  if(ctx.controller || ctx.openingDraft)return false;
  const {kind,deferSave=false}=typeof request==='string'?{kind:request}:request ?? {};
  const read=sessions().readGuard(ctx),unlock=lockDraftForm(),current=ctx.state;
  try{
    const saved=await flushPersist(),meta=current && current[sessionSlot(current)];
    if(!read.current())return false;
    if(meta?.conflict){
      if(!await sessions().discardConflict() || !read.current())return false;
    }else if(saved===false)return false;
    let next,write=false;
    if(kind){
      next=await sessions().newSession(kind,current,meta,{deferSave,initial,ensureProject,sessionState});
      if(!read.current())return false;
      write=!deferSave && next[sessionSlot(next)].stamp==null;
      if(kind==='character' && next.project?.firstCard){
        sessions().clearBlankWizard(next);write=true;
      }
    }else{
      const opened=await root.TACreationSessions.reopen(id,lib());
      if(!read.current())return false;
      if(!opened || !sessions().inLibrary(opened.session))throw Error('目标已不存在，请重新选择。');
      if(target)opened.session.lastView='pair';
      next=sessionState(opened);
      next.plans=hydratedPlans(next);
      const live=root.TAStore.byId(next.plans,next.writingDraftId);
      if(live && root.TAStore.sameId(live.batchId,next.creationBatchId))root.TAWritingSourceSession?.reconcile(next,live);
      if(!sessions().resultMatches(next,target))throw Error('pair.stale');
    }
    ctx.state=next;ctx.revision++;ctx.entering=true;ctx.historyPanel=ctx.pendingSession=null;
    if(write)persist();
    else{saveSession(next);sessions().remember(SESSION_POINTER,next,next[sessionSlot(next)]);}
    if(UI().state.route==='studio')refresh();else await UI().go('studio');
    document.querySelector('.creation-main')?.scrollIntoView({block:'start',behavior:'instant'});
    if(kind && !deferSave)document.querySelector(kind==='pair-refine'?'[data-pair-note]':'#ai-brief')?.focus({preventScroll:true});
    return true;
  }catch(error){UI().toast(UI().t(error.message),{kind:'warning'});return false;}
  finally{read.finish();unlock();}
}
function mountSessionHistory(stage,s,{readOnly:historyOnly=false}={}){
  if(!root.TACreationSessionsPanel || !['create','pair'].includes(s.mode))return;
  const ctx=studioSession,meta=ensureProject(s),readOnly=meta===s.project && (historyOnly || sessions().readOnly(s));
  const main=stage.querySelector('.ai-workbench'),wrap=document.createElement('div');
  wrap.className='creation-workspace';main.classList.add('creation-main');
  if(ctx.entering)main.classList.add('session-enter');
  ctx.entering=false;main.before(wrap);wrap.append(main);
  ctx.historyPanel=root.TACreationSessionsPanel.mount(wrap,{
    session:meta,busy:s.busy,readOnly,
    beforeAction:async()=>s===ctx.state && !ctx.controller && !meta.conflict && await flushPersist()!==false,
    onFork:()=>forkSession(s,meta),
    onNew:kind=>switchSession(ctx,null,kind),onOpen:id=>switchSession(ctx,id),
    onChange:patch=>{
      if(ctx.state!==s)return;
      if(readOnly)return sessions().patchHistory(ctx,s,meta,patch,SESSION_POINTER,saveSession)
        .catch(error=>sessionError(ctx,s,meta,error));
      Object.assign(meta,patch,{explicit:true});
      if(patch.title!==undefined)meta.renamed=true;
      if(patch.memoryDigest)schedulePersist();
      else{persist();return ctx.pendingSession;}
    },
    onDeleted:ids=>{
      if(ctx.state!==s)return;
      for(const key of ['project','refineProject'])if(ids.some(id=>root.TAStore.sameId(id,s[key]?.id)))delete s[key];
      if(ids.some(id=>root.TAStore.sameId(id,meta.id))){
        try{localStorage.removeItem(SESSION_POINTER);}catch{}
        ctx.state=initial();ctx.state.mode=s.mode;ctx.entering=true;
      }
      persist();refresh();
    },
  });
}
function installStudio(ctx) {
  root.TACreationSessionsPanel?.setOpener(id=>switchSession(ctx,id));
  function openFor(options) {
    const s = data();
    flushPersist();
    if(typeof ctx.openingDraft==='object')ctx.openingDraft=false;
    s.allowClear=false;
    const sameScope = options.kind === 'character'
      ? s.kind === 'character' && root.TAStore.sameId(s.cardId, options.cardId)
      : s.kind === 'world' && root.TAStore.sameId(s.bookId, options.bookId) && s.entries.length === 1 && root.TAStore.sameId(s.entries[0], options.entryId);
    if (!sameScope) s.instruction = '';
    s.mode='pair';s.preciseOpen=true;s.kind = options.kind === 'character' ? 'character' : 'world';
    s.selection = null; s.sourceLocation = null; s.sourceReport = null; s.targetQuery = '';
    if (s.kind === 'character') {
      s.cardId = root.TAStore.byId(lib().characters,options.cardId)?.id ?? '';
      s.bookId=root.TAStore.byId(lib().worldBooks,options.referenceBookId)?.id ?? '';
      s.cardFields = (options.fields || ['description']).filter((field) => Object.hasOwn(AI().CARD_FIELDS, field));
      s.focusField = s.cardFields[0] || 'description'; s.focus = s.focusField;
    } else {
      s.bookId = root.TAStore.byId(lib().worldBooks,options.bookId)?.id ?? '';
      s.cardId='';
      if (options.useLinkedCard) {
        s.cardId = linkedCard(s.bookId)?.id ?? '';
        s.editReferences = {bookId:s.bookId, mode:'auto', selectedIds:[]};
      }
      if(Object.hasOwn(options,'referenceCardId'))s.cardId=root.TAStore.byId(lib().characters,options.referenceCardId)?.id ?? '';
      const entry = root.TAStore.byId(book()?.entries,options.entryId);
      s.entries = entry ? [entry.id] : []; s.focus = entry?.id ?? '';
      s.entryFields = ['content']; s.focusField = 'content';
    }
    selectPairTarget(s,options.note ?? s.instruction);
    if(!ctx.controller)s.status = '已定位到原文，请写下本次修改要求。';
    persist(); UI().go('studio');
  }
  if (root.addEventListener) {
    root.addEventListener("pagehide", () => { if (ctx.state) flushPersist(); });
    root.addEventListener("nijan-task", event => {
      if(ctx.controller && root.NIJANModel.recordFor?.(ctx.controller.signal)===event.detail)paintStatus();
      paintRecord();
    });
    root.addEventListener("quilvori-drafts", paintRecord);
    root.addEventListener("quilvori-credential-status", paintConnection);
  }
  let recovering=false;
  async function recoverOutput(record,mode,options={}) {
    if(ctx.controller || recovering)throw Error('已有任务正在运行，可先打开其他栏目。');
    if(!root.NIJANModel.history().includes(record))throw Error('本次输出已无法继续补全。');
    recovering=true;
    let finishContinuation;
    try {
      const s=data(),{task,recovery}=record,{context,creationInput}=recovery,salvage=mode==='salvage';
      let part,source=record,result;
      if(salvage) {
        part=root.NIJANCreationOutput.salvage(record);
        if(!part || recovery.salvaged || recovery.nextId || recovery.delivered)throw Error('本次输出已无法继续补全。');
        result=part.result;
      } else {
        const useProfile=options && Object.hasOwn(options,'profileId')?options.profileId:recovery.profileId;
        const completed=await execute('继续补全剩余输出',async(signal)=>{
          const response=await root.NIJANModel.continueOutput(record,{signal,deferDelivery:true,profileId:useProfile});
          finishContinuation=response.finishContinuation;result=response.result;source=response.record;
        },s.creationBatchId,useProfile);
        if(!completed || ctx.state!==s){
          if(ctx.state===s && !recovery.nextId && !recovery.delivered){
            s.recoveryRecordId=record.id;s.recoveryPreserved=true;if(!s.failedRecordId)s.failedRecordId=record.id;persist();refresh();
          }
          return;
        }
      }
      const active=sessionGuard(s);
      const feedback=salvage ? root.TACreativeRecovery.rescueLabel(task,part) : UI().t('已生成草稿');
      let plan;
      if(task==='create:world' && context.append){
        plan=await deliverAppend(recovery.draftId,creationInput,result,source,context);
        if(!active() || !plan)return;
        if(salvage)creationInput.appendRevision=plan.draftRevision;
      } else if(root.TACreationRecords.isWork(record)) {
        const kind=task.slice(7),hash=source.sourceKey || await root.TACreationRecords.sourceKey(source.output);
        if(!active())return;
        const original=root.NIJANModel.history().find(row=>row.id===recovery.origin);
        plan=await recoverWork(kind,result,hash,source,creationInput,original,recovery.preview);
      } else if(task.startsWith('create:')) {
        plan=await deliverRecoveredModule(record,result);
        if(!active() || !plan)return;
        s.mode='create';
      } else if(task==='pair-review') {
        plan=savePairResult(context,result,recovery.batch,recovery.origin ?? record.id,recovery.writingSelections);
        s.mode='pair';
        Object.assign(root.TAPairReviewPanel.selection(s,lib()),{cardId:plan.pair.cardId,bookId:plan.pair.bookId,
          entries:AI().copy(plan.pair.entryIds),writeScope:AI().copy(plan.pair.writeScope ?? null),manualBook:true,note:plan.request});
        syncPairSelection(s,s.pairSelection);
      } else if(task==='edit' && root.TAStore.idKey(recovery.draftId)!==undefined) {
        plan=root.TAStore.byId(s.plans,recovery.draftId);
        const work=plan?.operations.find(op=>op.kind==='add')?.value;
        const current=target=>target.target==='character' ? work : root.TAStore.byId(work.entries,target.id);
        // A prior offline salvage has already updated this draft. Accept only
        // that exact saved revision, without changing the original model input.
        const prior=recovery.preview?.revision;
        if(!work || root.NIJANCreation.fixed(plan) || (prior ? prior!==plan.draftRevision || plan.draftSaveError :
          context.targets.some(target=>!AI().same(current(target),target.value))))
          throw Error('样稿已变化，请重新提出修改要求。');
        const local=prior ? {...context,targets:context.targets.map(t=>({...t,value:AI().copy(current(t))}))} : context;
        plan=await applyRefinement(plan,result,local,creationInput,active);
      } else {
        plan=AI().proposal(lib(),task,result,context);
        if(task==='edit')plan.editBookId=context.bookId;
        s.mode=task==='edit'?'pair':'create';
        if(task==='edit'){s.preciseOpen=true;selectPairTarget(s,context.instruction);}
        rememberPlan(plan,result,'recovery:'+record.id);
      }
      if(!active() || !plan)return;
      if(task.startsWith('create:'))resolveCreationIssue(record,plan);
      s.allowClear=false;
      if(finishContinuation){
        persist();
        await finishContinuation(true);
        finishContinuation=null;
        if(!active())return;
      }
      if(salvage){
        recovery.salvaged=true;
        if(plan.draftRevision && !plan.draftSaveError)recovery.preview={id:plan.id,revision:plan.draftRevision};
        if(task==='pair-review' && !recovery.batch?.unlocked && !Object.hasOwn(plan.pair,'recoveredFrom')){
          // Preserve the old guard for any other proposals, including accepted edits.
          const stamp={planId:plan.id,revision:plan.pair.revision ?? plan.id,
            states:plan.operations.map(op=>op.applied?'applied':op.rejected?'rejected':'pending')};
          const retained=recovery.batch?.initial?.filter(row=>root.TAStore.byId(s.plans,row.planId));
          recovery.batch=retained ? {initial:[...retained,stamp]} : stamp;
        }
        await root.TACreationRecords.save(record);
        if(!active())return;
      }
      ctx.taskRecordId=source.id;
      status(feedback);
      if(salvage && !recovery.nextId && !recovery.delivered && recovery.round<root.NIJANModel.MAX_CONTINUATION_ROUNDS){
        s.failedRecordId=record.id;s.recoveryRecordId=record.id;s.recoveryPreserved=false;
      }
      if(root.TACreationRecords.isWork(record) || root.TAStore.idKey(recovery.draftId)!==undefined)await openDraft(plan.id);
      else {
        await UI().go('studio');
        const preview=document.querySelector('[data-plan="'+CSS.escape(plan.id)+'"]');
        if(preview){preview.tabIndex=-1;preview.focus({preventScroll:true});preview.scrollIntoView({block:'nearest'});}
      }
      UI().toast(feedback,{kind:'success'});
    } finally {
      try { await finishContinuation?.(false); }
      finally { recovering=false; }
    }
  }
  async function recoverWork(kind,result,sourceKey,record,creationInput,generation=record,preview) {
    if(ctx.controller)throw new Error('已有任务正在运行，可先打开其他栏目。');
    const active=sessionGuard();
    flushPersist();
    const shelf=root.TAStudioDrafts,origin=record && root.TAWorkOutcomes.recordKey({...record,sourceKey});
    const fallback='recovered_'+(origin || sourceKey);
    const peer=origin && shelf.pending().find(({plan})=>plan.operations.some(op=>
      Array.isArray(op.value?.creationRecordKeys) && op.value.creationRecordKeys.includes(origin)));
    if(origin && (peer?.plan.task==='create:'+kind ||
      lib()[kind==='world'?'worldBooks':'characters'].some(work=>work.creationRecordKeys?.includes(origin))))
      throw Error('已有这份草稿或作品');
    const preferred=root.TAStore.idKey(peer?.plan.batchId) ?? root.TAStore.idKey(record?.workBatch) ?? fallback;
    // Only the unmodified preview from this chain may be updated in place.
    const previous=preview && shelf.pending().find(({plan})=>root.TAStore.sameId(plan.id,preview.id))?.plan;
    if(previous && (previous.draftRevision!==preview.revision || previous.task!=='create:'+kind ||
      root.NIJANCreation.fixed(previous)))throw Error('样稿已变化，请重新提出修改要求。');
    const batchId=previous?.batchId ?? (shelf.findSaved(preferred,kind) ? fallback : preferred);
    if(!previous && shelf.findSaved(batchId,kind))throw new Error('草稿已在另一窗口更新，请重新打开。');
    const inputs=creationInput ? AI().copy(creationInput) : {brief:record?.workBrief || '',modules:record?.workKinds || [kind]};
    const selections=root.TACreationRecords.writingSnapshot(record);
    if(selections)inputs.writingSelections=selections;
    const recordId=record?.workOrigin || record?.id;
    const peerKeys=generation ? root.TAWorkOutcomes.peerRecordKeys(generation,root.NIJANModel.history()) : [];
    const plan=root.TACreativeBatch.plan(structuredClone(lib()),kind,result,{brief:inputs.brief},{batchId,inputs,sourceKey,recordId,peerKeys,previous});
    if(previous)plan.id=previous.id;
    await root.TAStudioDrafts.keep(plan,true,draftGuard(active));
    if(!active())throw Error('资料库已变化，请重新打开。');
    if(previous)data().plans=data().plans.filter(old=>!root.TAStore.sameId(old.id,previous.id));
    if(origin)data().plans=data().plans.filter(old=>!(old.task===plan.task && old.draftSaveError && old.operations.some(op=>
      Array.isArray(op.value?.creationRecordKeys) && op.value.creationRecordKeys.includes(origin))));
    rememberPlan(plan,plan.result,'create:'+batchId+':'+kind);
    return plan;
  }
  root.NIJANStudio = {
    openPlaytest:(work=null)=>{
      const s=data();
      s.allowClear=false;s.mode='playtest';persist();UI().go('studio');
      if(!work)return;
      // Use the existing pickers so pending chat, restart confirmation,
      // manual book choices and in-flight requests follow the same policy.
      const kind=work.kind==='character'?'card':'book';
      const picker=document.querySelector('[data-playtest-pick="'+kind+'"]');
      if(!picker || root.TAStore.sameId(picker.value,work.id))return;
      if(picker.disabled){UI().toast(UI().t('已有任务正在运行，可先打开其他栏目。'),{kind:'warning'});return;}
      if(!root.TAStore.byId(kind==='card'?lib().characters:lib().worldBooks,work.id))return;
      picker.value=String(work.id);
      picker.dispatchEvent(new Event('change',{bubbles:true}));
    },
    render, openFor, openPair, openDraft, recoverWork, recoverOutput, migrateSessionDrafts, refreshSavedDrafts, flushPersist, paintConnection,
    selectKit(){const s=data();if(!s.busy){s.allowClear=false;s.mode='create';s.modules=[...root.TACreationBundle.modules];persist();}},
    worldTestPlans,
    resetAfterClear:({worksOnly=false}={})=>{
      root.TAWorldBlueprintPanel?.reset?.();
      if(worksOnly)ctx.revision++;
      else{cancel();root.TAPlaytestPanel?.reset();}
      ctx.historyEpoch=(ctx.historyEpoch || 0)+1;ctx.historyPanel=ctx.pendingSession=ctx.restoredSession=null;
      ctx.openingDraft=false;ctx.checkpoint?.resolve(false);ctx.checkpoint=null;
      try{localStorage.removeItem(SESSION_POINTER);}catch{}
      if (ctx.persistTimer !== null) clearTimeout(ctx.persistTimer);
      ctx.persistTimer=null;ctx.sessionDirty=false;ctx.storageWarning=false;
      ctx.state=worksOnly && ctx.state?sessions().afterReplacement(ctx.state,initial()):null;
      root.TACreativeRecovery?.clear();
      try{sessionStorage.removeItem(KEY);sessionStorage.removeItem(SESSION_POINTER);}catch(_){}
      if(ctx.state)saveSession(ctx.state);
    }, running:()=>!!ctx.controller || recovering || !!root.TAPlaytestPanel?.running(),
    entryTitle,
    cardContent,
    bookContent,
    reference,
    modelReference,
    openSource,
    editContext,
    formatValue: display,
    applyExternal: async (plan) => {
      const first=!root.TAStore.byId(data().plans,plan.id);
      if(first)data().plans.push(plan);
      try{
        return await apply(plan,undefined,undefined,true,{external:true});
      }catch(error){
        if(first)data().plans=data().plans.filter(row=>row!==plan);
        throw error;
      }
    },
  };
}
installStudio(studioSession);
