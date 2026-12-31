/* The workbench selects targets, requests proposals, and applies reviewed fields. */
// The build keeps these shared bindings private to one workbench. Each factory
// reads the same live session across awaits, retries and delayed saves.
const KEY = "realmweave-studio.v2";
const castModules = new Set(['group','graph','script']);
const AI = () => root.NIJANAI,
  UI = () => root.TAUI,
  sessions = () => root.TACreationSessionsPanel,
  lib = () => UI().state.lib;
const studioSession = {
  state: null,
  controller: null,
  committedDraft: null,
  openingDraft: false,
  revision: 0,
  taskRecordId: "",
  persistTimer: null,
  sessionDirty: false,
  storageWarning: false,
};
const requestProfileId = (s=data()) => s.mode==='pair' ? s.pairSelection?.profileId : s.profileId;
const fieldName = (key) =>
  AI().CARD_FIELDS[key] || AI().ENTRY_FIELDS[key] || key;
const esc = (value) => UI().esc(value);
// A library reset discards the session. A stop or a new task invalidates any
// outstanding asynchronous work even when the session object is unchanged.
function sessionGuard(s=data(),revision=studioSession.revision) {
  const owner=root.TALibraryDB?.identity?.();
  return () => studioSession.state===s && studioSession.revision===revision && owner===root.TALibraryDB?.identity?.();
}

function savePendingBatches(review,messages){
  keepPendingReview(review,messages);
  const batch=review.pairSelection?.batch;
  if(!batch || ['stopped','completed'].includes(batch.snapshot?.status))return;
  const saved=messages.findLast(m=>m.kind==='pending');
  if(saved)saved.batch=batch;
  else messages.push({role:'user',kind:'pending',text:review.pairSelection.note,batch});
}
function restorePendingBatches(s,row,card,book){
  restorePendingReview(s,row,card,book);
  if(card || book)s.pairSelection.batch=row.messages.findLast(m=>m.kind==='pending')?.batch;
}
function createStudioState(ctx) {
  function initial() {
    return {
      libraryIdentity:root.TALibraryDB?.identity?.(),
      mode: "pair",
      kind: "world",
      cardId: "",
      bookId: "",
      entries: [],
      cardFields: ["description"],
      entryFields: ["content"],
      focus: "",
      focusField: "content",
      targetQuery: "",
      instruction: "",
      brief: "",
      modules: ["character", "world"],
      allowClear: false,
      manualEdits: {},
      selection: null,
      plans: [],
      history: [],
      questions: [],
      answers: [],
      ideas: [],
      receipt: null,
      status: "先选择内容，再写下要怎么改。",
      busy: false,
      review: null,
      reviewAll: false,
      sourceLocation: null,
      sourceReport: null,
      creationMessage: "",
      creationHistory: [],
      creationBatchId: "",
      creationReferences: {cardId:'',bookId:''},
      creationRefOptions: {bookId:'',mode:'auto',selectedIds:[]},
      writingSelections: [],
      writingDraftId: null,
      writingDraftRevision: null,
      writingSelectionEdited: false,
      creationCast: [],
      draftRequests: {},
    };
  }
  function data() {
    if (!ctx.state) {
      let saved = null,legacy=false;
      try {saved=JSON.parse(sessionStorage.getItem(KEY) || 'null');}catch{}
      if(saved && !sessions().inLibrary(saved))saved=null;
      if(!saved && ctx.restoredSession && sessions().inLibrary(ctx.restoredSession.session))saved=sessionState(ctx.restoredSession);
      if(!saved)try{
        const old=JSON.parse(localStorage.getItem(KEY) || 'null');
        if(old?.mode==='edit' && sessions().inLibrary(old)){saved=old;legacy=true;}
      }catch{}
      ctx.restoredSession=null;
      ctx.state = Object.assign(initial(),saved && typeof saved === "object" ? saved : {});
      if(ctx.state.mode==='edit'){
        ctx.state.mode='pair';ctx.state.preciseOpen=true;
        selectPairTarget(ctx.state,ctx.state.instruction);
        if(saveSession(ctx.state) && legacy)try{localStorage.removeItem(KEY);}catch{}
      }
      ctx.state.busy = false;
      ctx.state.allowClear = false;
      if (root.TAStudioDrafts?.ready()) ctx.state.plans = hydratedPlans(ctx.state);
      if(saved && !Object.hasOwn(saved,'creationBatchId'))
        ctx.state.creationBatchId=ctx.state.plans.findLast(plan=>plan.task.startsWith('create:'))?.batchId ?? '';
      if (!saved || !Object.prototype.hasOwnProperty.call(saved, "cardId"))
        ctx.state.cardId =
          UI().state.sel.character ?? lib().characters[0]?.id ?? "";
      if (!saved || !Object.prototype.hasOwnProperty.call(saved, "bookId"))
        ctx.state.bookId =
          UI().state.sel.book ?? lib().worldBooks[0]?.id ?? "";
      ctx.state.cardId=root.TAStore.byId(lib().characters,ctx.state.cardId)?.id ?? '';
      ctx.state.bookId=root.TAStore.byId(lib().worldBooks,ctx.state.bookId)?.id ?? '';
      if(ctx.state.selection)sessions().checkSelection(ctx.state,card(),book());
      const oldInput=saved && !Object.hasOwn(saved,'creationReferences') && root.TAStore.idKey(ctx.state.creationBatchId)!==undefined
        ? ctx.state.plans.findLast(plan=>root.TAStore.sameId(plan.batchId,ctx.state.creationBatchId) && plan.creationInput)?.creationInput : null;
      const refs=oldInput || ctx.state.creationReferences || {};
      ctx.state.creationReferences={cardId:root.TAStore.byId(lib().characters,refs.cardId)?.id ?? '',bookId:root.TAStore.byId(lib().worldBooks,refs.bookId)?.id ?? ''};
      ctx.state.creationRefOptions=scopeFor(ctx.state.creationReferences.bookId,AI().copy(oldInput?.creationRefOptions) ?? ctx.state.creationRefOptions);
      if(!Array.isArray(ctx.state.creationCast))ctx.state.creationCast=[];
      if(!Array.isArray(ctx.state.writingSelections) || (ctx.state.writingSelections.length && !root.TAWritingSourceSession?.valid(ctx.state.writingSelections)))ctx.state.writingSelections=[];
      if(root.TAStore.idKey(ctx.state.writingDraftId)!==undefined && root.TAWritingSourceSession){
        const previous=Array.isArray(saved?.plans)?root.TAStore.byId(saved.plans,ctx.state.writingDraftId):undefined;
        if(!Object.hasOwn(saved || {},'writingDraftRevision')){
          ctx.state.writingDraftRevision=previous?.draftRevision??null;
          if(previous)root.TAWritingSourceSession.edited(ctx.state,previous);
          else ctx.state.writingSelectionEdited=ctx.state.writingSelections.some(row=>row.parts.length);
        }
        const live=root.TAStore.byId(ctx.state.plans,ctx.state.writingDraftId);
        if(live)root.TAWritingSourceSession.reconcile(ctx.state,live,previous);
      }
    }
    return ctx.state;
  }
  async function migrateSessionDrafts(library) {
    try {
      const raw=sessionStorage.getItem(KEY);
      const saved=JSON.parse(raw || 'null');
      const owner=root.TALibraryDB.identity();
      const adjusted=await sessions().restorePointer(ctx,library,saved,SESSION_POINTER,sessionSlot,sessionState);
      if(owner!==root.TALibraryDB.identity() || !raw || sessionStorage.getItem(KEY)!==raw)return;
      if(!sessions().inLibrary(saved)){sessionStorage.removeItem(KEY);return;}
      const imported=Array.isArray(saved?.plans) && await root.TAStudioDrafts.importSession(saved.plans,library);
      if((imported || adjusted) && owner===root.TALibraryDB.identity() && sessionStorage.getItem(KEY)===raw)saveSession(saved);
    }catch(_) { /* The durable library still opens when session storage is unavailable. */ }
  }
  // Keep the complete redacted replies in the live task and preview. Bound the
  // optional reload copies, newest first, without touching the author's fields.
  function sessionCopy(s,budget){
    function limited(row){
      if(!row?.rawReply)return row;
      if(row.rawReply.length<=budget){budget-=row.rawReply.length;return row;}
      const {rawReply,...rest}=row;return rest;
    }
    const plans=s.plans.slice(),creationFailures=s.creationFailures?.slice();
    for(let i=plans.length-1;i>=0;i--){
      const plan=plans[i];
      if(plan.task==='pair-review' && plan.result?.rawReply)plans[i]={...plan,result:limited(plan.result)};
    }
    for(let i=(creationFailures?.length ?? 0)-1;i>=0;i--)creationFailures[i]=limited(creationFailures[i]);
    // A new page load must not silently start a second, billable request.
    return {...s,libraryIdentity:s.libraryIdentity ?? root.TALibraryDB.identity(),plans,creationFailures,relayEnabled:false};
  }
  function saveSession(s){
    const save=value=>sessionStorage.setItem(KEY,JSON.stringify(value));
    try{save(sessionCopy(s,512*1024));return true;}
    catch{
      try{
        const core=sessionCopy(s,0),shelf=root.TAStudioDrafts;
        // Rehydrate only exact, durably saved copies from IndexedDB.
        if(shelf?.ready())core.plans=core.plans.filter(plan=>!shelf.isWork(plan) || !plan.draftRevision ||
          plan.draftSaveError || plan.writingReportUnsaved || plan.operations.some(op=>op.applied) ||
          shelf.findSaved(plan.batchId,plan.task.slice(7))?.draftRevision!==plan.draftRevision);
        try{save(core);return true;}
        catch{
          // An oversized selection must not bring back yesterday's anchors.
          // Keep the owner's revision and mark the cleared selection as edited.
          save({...core,writingSelections:[],writingSelectionEdited:true,status:'上次未能保存全部更改，请重新勾选写作档案。'});
        }
      }catch{
        try{sessionStorage.removeItem(KEY);}catch{ /* Storage may be blocked entirely. */ }
      }
      if(!ctx.storageWarning){
        ctx.storageWarning=true;
        UI().toast(UI().t('工作台无法保存全部更改。刷新前请先复制输入和草稿，刷新后请重新勾选写作档案。'),
          {id:'studio-storage',kind:'warning',category:'storage'});
      }
      return false;
    }
  }
  function flushPersist() {
    if (ctx.persistTimer !== null) clearTimeout(ctx.persistTimer);
    ctx.persistTimer = null;
    if (!ctx.state || !ctx.sessionDirty) return ctx.pendingSession;
    if(['create','pair'].includes(ctx.state.mode))sessions().switchWriting(ctx.state,sessionSlot(ctx.state));
    ctx.sessionDirty=!saveSession(ctx.state);
    if(!ctx.sessionDirty)ctx.storageWarning=false;
    const pending=queueSession(ctx,ctx.state);
    ctx.checkpoint?.resolve(pending);ctx.checkpoint=null;
    return pending;
  }
  function persist() {
    ctx.sessionDirty = true;
    return flushPersist();
  }
  function schedulePersist() {
    ctx.sessionDirty = true;
    clearTimeout(ctx.persistTimer);
    ctx.persistTimer = setTimeout(flushPersist,200);
  }
  function refreshSavedDrafts(){
    if(!ctx.state)return;
    const previous=root.TAStore.byId(ctx.state.plans,ctx.state.writingDraftId);
    ctx.state.plans=hydratedPlans(ctx.state);
    const live=root.TAStore.byId(ctx.state.plans,ctx.state.writingDraftId);
    if(live)root.TAWritingSourceSession?.reconcile(ctx.state,live,previous);
    saveSession(ctx.state);
  }
  async function currentWritingDraft(original,activate=false,saveChoice=true){
    const s=data(),owner=s.writingDraftId,route=UI().state.route,shelf=root.TAStudioDrafts,sources=root.TAWritingSourceSession;
    if(!sources)return original;
    const active=sessionGuard(s),mode=s.mode;
    const current=()=>active() && mode===s.mode && route===UI().state.route &&
      root.TAStore.idKey(s.writingDraftId)===root.TAStore.idKey(owner);
    let plan=original;
    try{
      if(plan.draftRevision && !plan.operations.some(op=>op.applied) && !shelf.libraryItem(plan)){
        const row=await shelf.readCurrent(plan);
        if(!current())return null;
        if(!row || !root.TAStore.sameId(row.plan.id,plan.id))throw Error('草稿已在另一窗口更新，请重新打开。');
        if(plan.draftRevision!==row.revision){
          plan=structuredClone(row.plan);
          s.plans=s.plans.map(old=>root.TAStore.sameId(old.id,plan.id)?plan:old);
        }
      }
      if((activate || root.TAStore.sameId(owner,plan.id)) && !sources.reconcile(s,plan,original)){
        const choice=await root.TAWritingSourcePanel.chooseDraftSources(sources.snapshot(s.writingSelections),plan.creationInput?.writingSelections || []);
        if(!current() || !['window-sources','saved-sources'].includes(choice))return null;
        const row=await shelf.readCurrent(plan);
        if(!current())return null;
        if(row?.revision!==plan.draftRevision)throw Error('草稿已在另一窗口更新，请重新打开。');
        sources.attach(s,plan,choice==='window-sources');
      }
      if(saveChoice)persist();
      return plan;
    }catch(error){UI().toast(UI().t(error.message),{kind:'warning'});return null;}
  }
  async function currentCreationSources(){
    if(ctx.openingDraft)return false;
    const s=data();
    if(!sessions().checkReferences(s,root.TAStore.byId(s.plans,s.writingDraftId)?.creationInput))return false;
    if(root.TAStore.idKey(s.writingDraftId)===undefined)return true;
    const plan=root.TAStore.byId(s.plans,s.writingDraftId);
    if(plan)return !!await currentWritingDraft(plan);
    // A closed or discarded preview no longer owns this visible selection.
    s.writingDraftId=null;s.writingDraftRevision=null;s.writingSelectionEdited=false;persist();
    return true;
  }
  const hasId = (ids, id) => ids.some(value => root.TAStore.sameId(value, id));
  function card() {
    return root.TAStore.byId(lib().characters, data().cardId);
  }
  function book() {
    return root.TAStore.byId(lib().worldBooks, data().bookId);
  }
  function cardContent(value) {
    if (!value) return null;
    return Object.assign(
      { id: value.id },
      Object.fromEntries(
        Object.keys(AI().CARD_FIELDS)
          .filter((key) => Object.prototype.hasOwnProperty.call(value, key))
          .map((key) => [key, AI().copy(value[key])]),
      ),
    );
  }
  function bookContent(value, copyEntries = true) {
    return value
      ? {
          id: value.id,
          name: value.name,
          description: value.description || "",
          entries: copyEntries ? AI().copy(value.entries || []) : value.entries || [],
        }
      : null;
  }
  function reference(copyEntries = true) {
    const s=data(), refs=s.mode==='create' ? s.creationReferences : s;
    return {
      card: cardContent(root.TAStore.byId(lib().characters,refs.cardId)),
      book: bookContent(root.TAStore.byId(lib().worldBooks,refs.bookId), copyEntries),
    };
  }
  function legacyDraft() {
    try {
      const old = JSON.parse(
        sessionStorage.getItem("nijan-studio-draft") || "null",
      );
      return old && typeof old === "object" && JSON.stringify(old).length > 2
        ? old
        : null;
    } catch (_) {
      return null;
    }
  }
  function scopeFor(bookId, options) {
    return options && (root.TAStore.sameId(bookId,options.bookId) || (bookId==='' && options.bookId==='')) &&
      ['auto','selected','full'].includes(options.mode) && Array.isArray(options.selectedIds)
        ? options : {bookId,mode:'auto',selectedIds:[]};
  }
  function creationOptions(s) {
    s.creationRefOptions=scopeFor(s.creationReferences.bookId,s.creationRefOptions);
    return s.creationRefOptions;
  }
  function modelReference(query, targets = [], task = 'discuss', context = {}) {
    const value = reference(false), s = data();
    const ids = targets.filter(target => target.target === 'entry').map(target => target.id);
    if(s.mode==='create'){
      context.reference={card:value.card,book:null};
      context.reference.book=root.TAReferenceScope.requestBook(value.book,query,ids,creationOptions(s),task,context,s.profileId,s.writingSelections);
      return context.reference;
    }
    value.book = AI().referenceBook(value.book,query,ids);
    return value;
  }
  function reviewReference() {
    const value = reference(),
      s = data();
    value.book = AI().reviewBook(
      value.book,
      s.entries.length && !s.reviewAll ? s.entries : null,
    );
    return value;
  }
  function editReferences(s) {
    s.editReferences=scopeFor(s.bookId,s.editReferences);
    return s.editReferences;
  }
  function linkedCard(bookId) {
    const readers = root.TAWorkRelations.readers(lib(), bookId);
    return root.TAStore.byId(readers, UI().state.sel.character) || readers[0];
  }
  function requestTooLarge(context,task='edit') {
    const book=task==='create:status'?context.created.world:context.reference.book;
    if (book?.scope?.mode==='reference') return book.scope.overLimit;
    const model=root.NIJANModel;
    const id=requestProfileId();
    return model.editEnvelopeSize(context,task,id) + root.TAReferenceScope.escapedLength(JSON.stringify(context)) > model.requestLimit(undefined,id);
  }
  function scopeKey() {
    const s = data();
    return JSON.stringify([
      s.kind,
      s.cardId,
      s.bookId,
      s.entries.slice().sort(),
      s.cardFields.slice().sort(),
      s.entryFields.slice().sort(),
      s.selection,
      ...(s.mode === 'pair' && s.editReferences?.mode && s.editReferences.mode !== 'auto' && root.TAStore.sameId(s.editReferences.bookId,s.bookId)
        ? [s.editReferences.mode, s.editReferences.mode === 'selected' ? [...s.editReferences.selectedIds].sort() : []] : []),
    ]);
  }
  function editContext(instruction) {
    const s = data(),
      targets = [];
    if (s.kind === "character" && card() && s.cardFields.length)
      targets.push({
        target: "character",
        id: card().id,
        name: card().name,
        fields: s.cardFields.slice(),
        value: cardContent(card()),
      });
    if (s.kind === "world" && book() && s.entryFields.length)
      (book().entries || [])
        .filter((entry) => hasId(s.entries, entry.id))
        .forEach((entry) =>
          targets.push({
            target: "entry",
            id: entry.id,
            name: entry.comment,
            fields: s.entryFields.slice(),
            value: AI().copy(entry),
          }),
        );
    const key = scopeKey(),
      previous = s.plans.findLast(
        (plan) => plan.scope === key && plan.task === "edit",
      );
    const sources = reference(false);
    const context = {
      instruction,
      ...sessionGuidance(s),
      targets,
      bookId: s.bookId,
      ...AI().lockContext(card(),null,{targets}),
      reference: {card:sources.card, book:null},
      allowClear: s.allowClear,
      selection: AI().copy(s.selection),
      history: s.history.filter((item) => item.scope === key).slice(-8),
      previousProposal: previous ? previous.result : null,
    };
    context.reference.book = root.TAReferenceScope.requestBook(sources.book, instruction,
      targets.filter(item => item.target === 'entry').map(item => item.id),editReferences(s),'edit',context,requestProfileId(s));
    Object.assign(context,AI().lockContext(card(),context.reference.book,context));
    return context;
  }
  function current() {
    const s = data();
    if (s.kind === "character") {
      const item = card();
      return item ? { item, target: "character", fields: s.cardFields } : null;
    }
    const b = book(),
      item =
        root.TAStore.byId(b?.entries, s.focus) ||
        b?.entries.find(entry => hasId(s.entries, entry.id));
    return item ? { item, target: "entry", fields: s.entryFields } : null;
  }
  function display(value) {
    if (value === undefined || value === null || value === "")
      return "（留白）";
    if (Array.isArray(value))
      return value.length ? value.map(display).join("\n\n") : "（留白）";
    if (typeof value === "object") {
      const labels = {
        entries: "条目",
        blocks: "提示词块",
        name: "名称",
        content: "正文",
        comment: "条目名",
        replies: "快捷回复",
        message: "回复",
        mes: "消息",
        label: "名称",
        line: "台词",
        members: "成员",
        characterId: "角色",
        description: "描述",
        enabled: "启用",
        constant: "恒定启用",
        selective: "使用次关键词",
        position: "注入位置",
        depth: "深度",
        order: "顺序",
        outletName: "Outlet 名称",
        talkativeness: "话多程度",
        activation: "发言方式",
        speaker: "说话人",
        from: "起点",
        to: "终点",
        role: "消息角色",
        floor: "楼层",
        trigger: "触发词",
        scriptName: "脚本名",
        findRegex: "匹配表达式",
        replaceString: "替换内容",
        beats: "情节节拍",
        notes: "作者注",
        nodes: "人物",
        edges: "关系",
        scenario: "情景",
        body: "正文",
        summary: "情节",
        html: "HTML",
        note: "说明",
      };
      return Object.entries(value)
        .filter(
          ([key]) =>
            ![
              "id",
              "createdAt",
              "updatedAt",
              "avatarAssetId",
              "expressionAssetIds",
              "workSource",
              "creationSource",
              "creationRecordKeys",
              "creationPeerKeys",
              "messageStamp",
              "x",
              "y",
            ].includes(key),
        )
        .map(([key, val]) => {
          let shown = display(val);
          if ((key === "characterId" || key === "speaker") && val!=null && val!=="") {
            const known =
              root.TAStore.byId(lib().characters,val) ||
              data()
                .plans.flatMap((plan) => plan.operations)
                .find(
                  (op) =>
                    op.kind === "add" &&
                    op.path[0] === "characters" &&
                    root.TAStore.sameId(op.value.id,val),
                )?.value;
            shown = known?.name || (val === "narrator" ? "旁白" : shown);
          }
          if (key === "position")
            shown =
              root.TAFormats.POSITIONS.find((item) => item.id === val)?.label ||
              shown;
          if (key === "activation" && val === "natural") shown = "自然发言";
          return `${labels[key] || fieldName(key)}：${shown}`;
        })
        .join("\n");
    }
    return typeof value === "boolean" ? (value ? "是" : "否") : String(value);
  }
  function refresh() {
    if (UI().state.route === "studio") {
      const stage = document.getElementById("stage");
      if (stage && !stage.querySelector('[data-world-blueprint]')) {
        render(stage);
        if (root.TAI18n) root.TAI18n.localize(stage);
        root.TAWorldBlueprintPanel?.syncStage?.(stage, "studio");
      }
    }
  }
  function statusText(s=data()) {
    const vars=s.statusVars || {}, t=UI().t;
    const record=ctx.controller && root.NIJANModel.recordFor?.(ctx.controller.signal);
    const phase=record && (record.status==='running'?progressLabel(record):record.status==='received'?'正在校验':'');
    const label=s.status==='creation.generating' && vars.kind?t(s.status,{module:t(AI().MODULES[vars.kind])}):t(s.status,vars);
    if(phase)return label+' · '+t(phase);
    if(s.status==='studio.creationResult' && Array.isArray(vars.issues) && Array.isArray(vars.delivered)){
      const lines=vars.issues.map(({kind,reason})=>t(AI().MODULES[kind])+' · '+t(reason || '没有有效内容，原稿保持原样。'));
      if(vars.delivered.length)lines.unshift(t('已生成草稿')+' · '+vars.delivered.map(kind=>t(AI().MODULES[kind])).join(' / '));
      return lines.join('\n') || t('没有有效内容，原稿保持原样。');
    }
    return label;
  }
  function paintStatus(){
    const label=statusText();
    for (const node of document.querySelectorAll("#ai-status, #creation-feedback")) {
      if(node.textContent!==label)node.textContent=label;
    }
    return label;
  }
  function status(message, vars) {
    data().status = String(message || "模型没有返回有效答复。");
    data().statusVars = vars;
    delete data().failedRecordId;delete data().recoveryRecordId;delete data().recoveryPreserved;
    persist();
    return paintStatus();
  }
  function showStoppedDelivery({row,expected}){
    const s=data(),saved=row.plan;
    const old=s.plans.find(plan=>plan.task===saved.task && root.TAStore.sameId(plan.batchId,saved.batchId));
    // The transaction won the race with Stop. Only replace its own predecessor,
    // never an unrelated preview or a newer revision from another window.
    if((old?.draftRevision ?? null)===expected && !old?.operations.some(op=>op.applied)){
      const next=structuredClone(saved);
      s.plans=s.plans.filter(plan=>plan!==old).concat(next);
      if(root.TAStore.sameId(s.writingDraftId,old?.id))root.TAWritingSourceSession?.attach(s,next,true);
    }
    status('已停止后续请求。已完成的草稿已保存到本机。');
  }
  function draftGuard(active=sessionGuard()){
    const s=data(),revision=ctx.revision,signal=ctx.controller?.signal;
    return {signal,active,onCommit(change){
      if(!signal || ctx.state!==s)return;
      if(active())ctx.committedDraft=change;
      else if(signal.aborted && ctx.revision===revision+1 && !ctx.controller){
        showStoppedDelivery(change);refresh();
      }
    }};
  }
  function cancel(message) {
    const delivery=ctx.committedDraft;
    ctx.committedDraft=null;
    ctx.revision += 1;
    if (ctx.controller) ctx.controller.abort();
    ctx.controller = null;
    data().busy = false;
    data().allowClear = false;
    if(message && delivery)showStoppedDelivery(delivery);
    else if(message)status(message);
  }
  function changeScope() {
    data().allowClear = false;
    data().selectionStale = false;
    data().selection = null;
    data().sourceLocation = null;
    if(data().mode==='pair'){
      const s=data();
      const retained=sameChoice(s.pairSelection?.cardId,s.cardId) && sameChoice(s.pairSelection?.bookId,s.bookId);
      selectPairTarget(s,retained?s.pairSelection?.note || '':'');
    }
    if (!ctx.controller) status("选择已更新，请写下修改要求。");
    persist();
    refresh();
  }
  async function execute(label, operation, historyBatch=data().creationBatchId,profileId=requestProfileId()) {
    flushPersist();
    if (!profileId && !root.NIJANModel.configured()) {
      status("先在设置里连接模型，并选择一个。");
      UI().openSettings();
      return false;
    }
    if (ctx.controller) {UI().toast(UI().t('已有任务正在运行，可先打开其他栏目。'));return false;}
    const s=data(), startMode=s.mode, startScope=scopeKey();
    const active=sessionGuard(s,++ctx.revision);
    ctx.committedDraft=null;
    const controller=ctx.controller=new AbortController(),signal=controller.signal;
    s.busy = true;s.allowClear = false;
    try {
      status(label);
      refresh();
      await operation(signal, active);
      return active();
    } catch (error) {
      if (active()) {
        if(error.code==='needs-input')status('studio.needsInput',{question:error.message});
        else status(error.message);
        const record=root.NIJANModel.recordFor?.(signal),t=UI().t;
        if(record){data().failedRecordId=record.id;if(record.recovery){data().recoveryRecordId=record.id;data().recoveryPreserved=false;}}
        const budget=/^budget-(?:uncertain|exceeded)$/.test(error?.code) && !record?.output && !record?.reasoning;
        const reasoning=error.suggestLowerEffort || (record?.emptyReason==='reasoning' && !record.output?.trim());
        const focus=reasoning?'set-reasoning':budget?'model-window':'';
        UI().toast(statusText(),{kind:'error',taskId:record?.id,settings:!!focus,action:focus
          ? {label:t(reasoning?'调整推理强度':'打开模型设置'),onClick:()=>UI().openSettings({focus,profileId:record?.profileId ?? profileId})}
          : record && {label:t('原始结果（排查用）'),onClick:()=>openTaskReply(record.id)}});
        if (error.code === "needs-input") {
          if (startMode === "create") {
            if(root.TAStore.idKey(s.creationBatchId)===root.TAStore.idKey(historyBatch))rememberCreation("assistant", error.message);
          } else data().history.push({
            role: "assistant", scope: startScope,
            text: error.message,
          });
        }
      }
    } finally {
      if (ctx.controller===controller) {
        s.busy = false;
        ctx.controller = null;
        ctx.committedDraft=null;
        if(active()){persist();refresh();}
      }
    }
  }
  async function protectDraft(plan,guardLibrary=false) {
    const active=sessionGuard();
    flushPersist();
    try {
      await root.TAStudioDrafts.keep(plan,guardLibrary,draftGuard(active));
    } catch (error) {
      if(!active())return false;
      if(guardLibrary && error.message==='草稿已在另一窗口更新，请重新打开。')throw error;
      // Keep a usable model result in the preview even when this device is full.
      plan.draftSaveError=error.message;
      UI().toast(UI().t(error.message),{kind:"warning"});
    }
    if(!active())return false;
    persist();return true;
  }
  function rememberPlan(plan, result, scope) {
    plan.result = AI().copy(result);
    plan.scope = scope;
    data().plans = data().plans.filter(
      (old) =>
        !["edit","pair-review"].includes(old.task) ||
        old.scope !== scope ||
        old.operations.some((op) => op.applied),
    );
    data().plans.push(plan);
    const completed = data().plans.filter(
      (item) =>
        item.operations.length && item.operations.every((op) => op.applied),
    );
    data().plans = data().plans.filter(
      (item) => !completed.includes(item) || completed.slice(-8).includes(item),
    );
    persist();
  }

  return {
    initial, data, migrateSessionDrafts, saveSession, flushPersist, persist, schedulePersist, refreshSavedDrafts,
    currentWritingDraft, currentCreationSources, hasId, card, book, cardContent, bookContent, reference,
    legacyDraft, scopeFor, creationOptions, modelReference, reviewReference, editReferences,
    linkedCard, requestTooLarge, scopeKey, editContext, current, display, refresh, statusText,
    paintStatus, status, cancel, changeScope, execute, draftGuard, protectDraft, rememberPlan,
  };
}

const {
  initial, data, migrateSessionDrafts, saveSession, flushPersist, persist, schedulePersist, refreshSavedDrafts,
  currentWritingDraft, currentCreationSources, hasId, card, book, cardContent, bookContent, reference,
  legacyDraft, scopeFor, creationOptions, modelReference, reviewReference, editReferences,
  linkedCard, requestTooLarge, scopeKey, editContext, current, display, refresh, statusText,
  paintStatus, status, cancel, changeScope, execute, draftGuard, protectDraft, rememberPlan,
} = createStudioState(studioSession);
