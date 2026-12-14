/* The workbench selects targets, requests proposals, and applies reviewed fields. */
(function (root) {
  "use strict";
  const KEY = "realmweave-studio.v2";
  const castModules = new Set(['group','graph','script']);
  const AI = () => root.NIJANAI,
    UI = () => root.TAUI,
    lib = () => UI().state.lib;
  let state = null,
    controller = null,
    openingDraft = false,
    revision = 0,
    taskRecordId = "";
  let persistTimer = null, sessionDirty = false;
  const fieldName = (key) =>
    AI().CARD_FIELDS[key] || AI().ENTRY_FIELDS[key] || key;
  const esc = (value) => UI().esc(value);
  function initial() {
    return {
      mode: "edit",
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
    if (!state) {
      let saved = null;
      try {
        saved = JSON.parse(sessionStorage.getItem(KEY) || "null");
      } catch (_) {}
      state = Object.assign(
        initial(),
        saved && typeof saved === "object" ? saved : {},
      );
      state.busy = false;
      if (root.TAStudioDrafts?.ready()) state.plans = root.TAStudioDrafts.rehydrate(state.plans);
      if (
        saved &&
        !Object.prototype.hasOwnProperty.call(saved, "creationBatchId")
      ) {
        state.creationBatchId =
          state.plans.findLast((plan) => plan.task.startsWith("create:"))
            ?.batchId ?? "";
      }
      if (!saved || !Object.prototype.hasOwnProperty.call(saved, "cardId"))
        state.cardId =
          UI().state.sel.character ?? lib().characters[0]?.id ?? "";
      if (!saved || !Object.prototype.hasOwnProperty.call(saved, "bookId"))
        state.bookId =
          UI().state.sel.book ?? lib().worldBooks[0]?.id ?? "";
      state.cardId=root.TAStore.byId(lib().characters,state.cardId)?.id ?? '';
      state.bookId=root.TAStore.byId(lib().worldBooks,state.bookId)?.id ?? '';
      const oldInput=saved && !Object.hasOwn(saved,'creationReferences') && root.TAStore.idKey(state.creationBatchId)!==undefined
        ? state.plans.findLast(plan=>root.TAStore.sameId(plan.batchId,state.creationBatchId) && plan.creationInput)?.creationInput : null;
      const refs=oldInput || state.creationReferences || {};
      state.creationReferences={cardId:root.TAStore.byId(lib().characters,refs.cardId)?.id ?? '',bookId:root.TAStore.byId(lib().worldBooks,refs.bookId)?.id ?? ''};
      state.creationRefOptions=scopeFor(state.creationReferences.bookId,AI().copy(oldInput?.creationRefOptions) ?? state.creationRefOptions);
      if(!Array.isArray(state.creationCast))state.creationCast=[];
      if(!Array.isArray(state.writingSelections) || (state.writingSelections.length && !root.TAWritingSourceSession?.valid(state.writingSelections)))state.writingSelections=[];
      if(state.writingDraftId && root.TAWritingSourceSession){
        const previous=Array.isArray(saved?.plans)?saved.plans.find(plan=>plan.id===state.writingDraftId):undefined;
        if(!Object.hasOwn(saved || {},'writingDraftRevision')){
          state.writingDraftRevision=previous?.draftRevision??null;
          if(previous)root.TAWritingSourceSession.edited(state,previous);
          else state.writingSelectionEdited=state.writingSelections.some(row=>row.parts.length);
        }
        const live=state.plans.find(plan=>plan.id===state.writingDraftId);
        if(live)root.TAWritingSourceSession.reconcile(state,live,previous);
      }
    }
    return state;
  }
  async function migrateSessionDrafts(library) {
    try {
      const raw=sessionStorage.getItem(KEY);
      if(!raw)return;
      const saved=JSON.parse(raw);
      if(Array.isArray(saved?.plans) && await root.TAStudioDrafts.importSession(saved.plans,library) && sessionStorage.getItem(KEY)===raw){
        sessionStorage.setItem(KEY,JSON.stringify(saved));
      }
    }catch(_) { /* The durable library still opens when session storage is unavailable. */ }
  }
  function flushPersist() {
    if (persistTimer !== null) clearTimeout(persistTimer);
    persistTimer = null;
    if (!state || !sessionDirty) return;
    try {
      sessionStorage.setItem(KEY, JSON.stringify(state));
      sessionDirty = false;
    } catch (_) {
      /* Preview remains in memory if the tab quota is full. */
    }
  }
  function persist() {
    sessionDirty = true;
    flushPersist();
  }
  function schedulePersist() {
    sessionDirty = true;
    clearTimeout(persistTimer);
    persistTimer = setTimeout(flushPersist,200);
  }
  function refreshSavedDrafts(){
    if(!state)return;
    const previous=state.plans.find(plan=>plan.id===state.writingDraftId);
    state.plans=root.TAStudioDrafts.rehydrate(state.plans);
    const live=state.plans.find(plan=>plan.id===state.writingDraftId);
    if(live)root.TAWritingSourceSession?.reconcile(state,live,previous);
    persist();
  }
  async function currentWritingDraft(original,activate=false){
    const s=data(),owner=s.writingDraftId,route=UI().state.route,shelf=root.TAStudioDrafts,sources=root.TAWritingSourceSession;
    if(!sources)return original;
    let plan=original;
    try{
      if(plan.draftRevision && !plan.operations.some(op=>op.applied) && !shelf.libraryItem(plan)){
        const row=await shelf.readCurrent(plan);
        if(s!==state || s.writingDraftId!==owner || (activate && UI().state.route!==route))return null;
        if(!row || row.plan.id!==plan.id)throw Error('草稿已在另一窗口更新，请重新打开。');
        if(plan.draftRevision!==row.revision){
          plan=structuredClone(row.plan);
          s.plans=s.plans.map(old=>old.id===plan.id?plan:old);
        }
      }
      if((activate || owner===plan.id) && !sources.reconcile(s,plan,original)){
        const choice=await root.TAWritingSourcePanel.chooseDraftSources(sources.snapshot(s.writingSelections),plan.creationInput?.writingSelections || []);
        if(!['window-sources','saved-sources'].includes(choice))return null;
        const row=await shelf.readCurrent(plan);
        if(s!==state || s.writingDraftId!==owner || (activate && UI().state.route!==route) || row?.revision!==plan.draftRevision)throw Error('草稿已在另一窗口更新，请重新打开。');
        sources.attach(s,plan,choice==='window-sources');
      }
      persist();return plan;
    }catch(error){UI().toast(UI().t(error.message),{kind:'warning'});return null;}
  }
  async function currentCreationSources(){
    if(openingDraft)return false;
    const s=data();
    if(!s.writingDraftId)return true;
    const plan=s.plans.find(row=>row.id===s.writingDraftId);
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
      context.reference.book=root.TAReferenceScope.requestBook(value.book,query,ids,creationOptions(s),task,context);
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
    return model.editEnvelopeSize(context,task) + root.TAReferenceScope.escapedLength(JSON.stringify(context)) > model.requestLimit();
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
      ...(s.mode === 'edit' && s.editReferences?.mode && s.editReferences.mode !== 'auto' && root.TAStore.sameId(s.editReferences.bookId,s.bookId)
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
      targets,
      bookId: s.bookId,
      reference: {card:sources.card, book:null},
      allowClear: s.allowClear,
      selection: AI().copy(s.selection),
      history: s.history.filter((item) => item.scope === key).slice(-8),
      previousProposal: previous ? previous.result : null,
    };
    context.reference.book = root.TAReferenceScope.requestBook(sources.book, instruction,
      targets.filter(item => item.target === 'entry').map(item => item.id),editReferences(s),'edit',context);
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
      if (stage) {
        render(stage);
        if (root.TAI18n) root.TAI18n.localize(stage);
      }
    }
  }
  function statusText(s=data()) {
    const vars=s.statusVars || {}, t=UI().t;
    const record=controller && root.NIJANModel.recordFor?.(controller.signal);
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
    delete data().failedRecordId;
    persist();
    return paintStatus();
  }
  function cancel(message) {
    revision += 1;
    if (controller) controller.abort();
    controller = null;
    data().busy = false;
    if (message) status(message);
  }
  function changeScope() {
    data().selection = null;
    data().sourceLocation = null;
    if (!controller) status("选择已更新，请写下修改要求。");
    persist();
    refresh();
  }
  async function execute(label, operation) {
    flushPersist();
    if (!root.NIJANModel.configured()) {
      status("先在设置里连接模型，并选择一个。");
      UI().openSettings();
      return false;
    }
    if (controller) {UI().toast(UI().t('已有任务正在运行，可先打开其他栏目。'));return false;}
    const startMode=data().mode, startScope=scopeKey();
    const version = ++revision;
    controller = new AbortController();
    data().busy = true;
    status(label);
    refresh();
    const signal = controller.signal;
    try {
      await operation(signal, () => version === revision);
      return version === revision;
    } catch (error) {
      if (version === revision) {
        if(error.code==='needs-input')status('studio.needsInput',{question:error.message});
        else status(error.message);
        const record=root.NIJANModel.recordFor?.(signal);
        if(record)data().failedRecordId=record.id;
        UI().toast(statusText(),{kind:'error',...(record && {taskId:record.id, action:{
          label:UI().t('原始结果（排查用）'),onClick:()=>openTaskReply(record.id),
        }})});
        if (error.code === "needs-input") {
          if (startMode === "create")
            rememberCreation("assistant", error.message);
          else
            data().history.push({
              role: "assistant",
              scope: startScope,
              text: error.message,
            });
        }
      }
    } finally {
      if (version === revision) {
        data().busy = false;
        controller = null;
        persist();
        refresh();
      }
    }
  }
  async function protectDraft(plan,guardLibrary=false) {
    flushPersist();
    try {
      await root.TAStudioDrafts.keep(plan,guardLibrary);
    } catch (error) {
      if(guardLibrary && error.message==='草稿已在另一窗口更新，请重新打开。')throw error;
      // Keep a usable model result in the preview even when this device is full.
      plan.draftSaveError=error.message;
      UI().toast(UI().t(error.message),{kind:"warning"});
    }
    persist();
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
  function openPair(kind,id) {
    const s=data();
    root.TAPairReviewPanel.openWork(s,lib(),kind,id);
    if(!controller)s.status='';
    persist();UI().go('studio');
  }
  // Kept locally with interrupted requests, outside the model's input.
  function pairRevision(plan){
    return {planId:plan.id,revision:plan.pair.revision ?? plan.id,
      states:plan.operations.map(op=>op.applied?'applied':op.rejected?'rejected':'pending')};
  }
  function savePairResult(context,result,guard){
    const s=data(),core=root.TAPairReview;
    const fresh=core.proposal(lib(),context,result,root.TAStore.uid);
    const scope=JSON.stringify(['pair-review',fresh.pair.cardId,fresh.pair.bookId,context.intent,fresh.pair.entryIds]);
    if(!guard?.planId){
      if(context.rewrite)throw Error('pair.stale');
      rememberPlan(fresh,result,scope);return fresh;
    }
    const prior=s.plans.find(p=>p.task==='pair-review' && p.id===guard.planId);
    if(!prior || !AI().same(guard,pairRevision(prior)))throw Error('pair.stale');
    const index=context.rewrite?.index,combined=core.combine(prior,fresh,index);
    combined.pair.revision=root.TAStore.uid('review');
    // Keep the original proposal id and operation keys so Undo still finds them.
    Object.assign(prior,combined);
    if(index===undefined){
      prior.scope=scope;delete prior.followUpNote;delete prior.rewriteNotes;
    }else if(prior.rewriteNotes)delete prior.rewriteNotes[index];
    persist();return prior;
  }
  async function requestPair(intent,previous,indices,options={}) {
    const s=data(),p=root.TAPairReviewPanel.selection(s,lib());
    let context;
    try {
      const card=root.TAStore.byId(lib().characters,p.cardId),book=root.TAStore.byId(lib().worldBooks,p.bookId);
      const rewrite=options.rewriteIndex!==undefined,followUp=rewrite || !!options.followUpInstruction,prior=previous?.pair;
      let range=p.entries;
      if(prior && (!s.plans.includes(previous) || !root.TAStore.sameId(prior.cardId,card?.id) ||
        !root.TAStore.sameId(prior.bookId,book?.id)))throw Error('pair.stale');
      if(followUp && prior.entryIds!==null){
        const key=root.TAStore.idKey,reviewed=new Set(prior.entryIds.map(key)),selected=range===null?null:new Set(range.map(key));
        for(const op of previous.operations)if(op.kind==='add-entry' && op.applied)reviewed.add(key(op.value.id));
        range=book.entries.filter(e=>reviewed.has(key(e.id)) && (!selected || selected.has(key(e.id)))).map(e=>e.id);
      }
      context={...root.TAPairReview.manuscripts(card,book,range,followUp),intent,instruction:previous?.request ?? p.note.trim(),language:document.documentElement.lang || 'en'};
      if(prior?.clarifications || options.clarifications)context.clarifications=options.clarifications ?? prior.clarifications;
      if(rewrite){
        Object.assign(context,root.TAPairReview.rewrite(previous,options.rewriteIndex,options.followUpInstruction,context));
      }else if(followUp){
        Object.assign(context,root.TAPairReview.followup(previous,options.followUpInstruction));
      }else if(previous){
        const pair=previous.pair;
        const currentIds=context.book.scope.mode==='full'?null:context.book.entries.map(entry=>entry.id);
        if(JSON.stringify(currentIds?.map(String))!==JSON.stringify(pair.entryIds?.map(String)))throw Error('pair.stale');
        if(!options.clarifications){
          if(!indices?.length)throw Error('pair.pickAdvice');
          root.TAPairReview.checkSources(lib(),previous,indices);
          context.selectedAdvice=indices.map(i=>{const {title,advice,sources}=previous.result.suggestions[i];return {title,advice,sources};});
        }
      }
    } catch(error){UI().toast(UI().t(error.message),{kind:'warning'});return;}
    const guard=context.rewrite || context.previousProposal ? pairRevision(previous) : undefined;
    let created;
    await execute('pair.running',async(signal,active)=>{
      const result=await root.NIJANModel.runTask('pair-review',context,{signal,label:'pair.title',workBatch:guard});
      if(!active())return;
      // runTask has validated the individual suggestions and recorded any omissions.
      // Building the proposal still checks the live manuscripts against this request.
      created=savePairResult(context,result,guard);status('pair.ready');
    });
    if(!created)return;
    const showResult=()=>{
      const panel=document.querySelector('[data-plan="'+CSS.escape(created.id)+'"]');
      if(!panel)return false;
      const target=context.rewrite ? panel.querySelector('[data-pair-index="'+context.rewrite.index+'"]') : panel;
      if(!target)return false;
      target.tabIndex=-1;target.focus({preventScroll:true});target.scrollIntoView({block:'nearest'});return true;
    };
    if(UI().state.route==='studio' && s.mode==='pair' && showResult())return;
    UI().toast(created.pair.cardName+' × '+created.pair.bookName,{id:'pair-review-result',kind:'success',title:UI().t('pair.ready'),
      action:{label:UI().t('pair.openResult'),onClick:()=>{
        if(!s.plans.includes(created))return;
        s.mode='pair';Object.assign(p,{cardId:created.pair.cardId,bookId:created.pair.bookId,entries:AI().copy(created.pair.entryIds),manualBook:true,note:created.request});
        persist();UI().go('studio');showResult();
      }}});
  }
  async function revise() {
    const s = data(),
      instruction = s.instruction.trim(),
      context = editContext(instruction),
      scope = scopeKey();
    if (!instruction || !context.targets.length) {
      UI().toast(UI().t("先勾选要修改的条目或栏位，并写下要求。"));
      return;
    }
    if (requestTooLarge(context)) {
      UI().toast(UI().t('ref.limit', {count:context.reference.book?.scope.fitEntries || 0}), {kind:'warning'});
      return;
    }
    await execute("正在阅读选中内容，生成修改建议…", async (signal, active) => {
      s.history.push({ role: "user", scope, text: instruction });
      s.history = s.history.slice(-16);
      const result = await root.NIJANModel.runTask("edit", context, {
        signal,
        label: "定向改稿",
      });
      if (!active()) return;
      const plan = AI().proposal(lib(), "edit", result, context);
      rememberPlan(plan, result, scope);
      s.history.push({
        role: "assistant",
        scope,
        text: plan.operations.length ? UI().t('studio.editsReady',{count:plan.operations.length}) : UI().t('模型未提出实际修改，原稿保持原样。'),
      });
      s.history = s.history.slice(-16);
      status(plan.operations.length ? 'studio.editsReady' : '模型未提出实际修改，原稿保持原样。',{count:plan.operations.length});
    });
  }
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
  async function extendWorld(plan,count,instruction,snapshot,inputs,sources,archived){
    if(plan?.task!=='create:world' || !Number.isInteger(count) || count<3 || count>15)return false;
    const draft=plan.operations.find(op=>op.kind==='add').value;
    const actor=creationPlans(plan.batchId).find(p=>p.task==='create:character');
    snapshot.creationHistory=archived ? [] : data().creationHistory;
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
    });
  }
  async function deliverAppend(id,creationInput,result,record){
    const s=data(),plan=s.plans.find(row=>row.task==='create:world' && row.id===id);
    const {appendRevision,...inputs}=creationInput;
    if(!plan || root.NIJANCreation.fixed(plan) || !root.TAStore.sameId(plan.batchId,record.workBatch) ||
        (plan.draftRevision ?? null)!==appendRevision)throw Error('样稿已变化，请重新提出修改要求。');
    const sourceKey=record.sourceKey || await root.TACreationRecords.sourceKey(record.output);
    const next=root.NIJANCreation.appendWorld(lib(),plan,result,{recordId:record.workOrigin || record.id,sourceKey});
    next.creationInput=AI().copy(inputs);
    await root.TAStudioDrafts.keep(next,true);
    s.plans=s.plans.map(old=>old===plan?next:old);
    if(s.writingDraftId===plan.id)root.TAWritingSourceSession?.attach(s,next,true);
    persist();return next;
  }
  async function generateCreation(instruction,onlyPlan=null,appendCount=0) {
    if(controller) return false;
    const s = data();
    syncCreationInputs();
    if(onlyPlan && (!s.plans.includes(onlyPlan) || root.NIJANCreation.fixed(onlyPlan)))return false;
    const batchId=root.TAStore.idKey(onlyPlan?.batchId) ?? root.TAStore.idKey(s.creationBatchId) ?? root.TAStore.uid('batch');
    const archived=onlyPlan && (!root.TAStore.sameId(batchId,s.creationBatchId) || s.mode!=='create') ? onlyPlan.creationInput || {} : null;
    const brief=(archived ? archived.brief : s.brief) || onlyPlan?.creationInput?.brief || onlyPlan?.request || '';
    const selected=archived ? root.NIJANCreation.modulesForDraft(onlyPlan,s.plans) : s.modules;
    if(onlyPlan && !brief.trim() && !instruction)instruction=UI().t(appendCount?'继续追加新条目':'只重跑这一栏');
    if (!onlyPlan && !brief.trim()) {
      UI().toast(UI().t("先写下创作要求。"));
      return false;
    }
    if (!onlyPlan && !selected.length) {
      status('请选择至少一种创作内容。');
      return false;
    }
    if(!archived && !await currentCreationSources())return false;
    const existing=creationPlans(batchId);
    const modules=root.NIJANCreation.modulesToRun(selected,existing,onlyPlan?.task.slice(7));
    if(!modules.length){
      const message='所选模块均已锁定或采用。请解锁一栏，或另起一稿。';
      status(message);UI().toast(UI().t(message));return false;
    }
    const sources=archived ? {card:cardContent(root.TAStore.byId(lib().characters,archived.cardId)),
      book:bookContent(root.TAStore.byId(lib().worldBooks,archived.bookId))} : reference();
    // Freeze only the inputs for this request. The session can hold many previous full drafts.
    const snapshot = {brief,modules:onlyPlan ? [...modules] : [...selected],answers:AI().copy(archived ? archived.answers || [] : s.answers),
        ideas:AI().copy(archived ? archived.ideas || [] : s.ideas)},
      inputs = {brief,modules:onlyPlan ? root.NIJANCreation.modulesForDraft(onlyPlan,s.plans) : [...selected],
        questions:AI().copy(archived ? archived.questions || [] : s.questions),answers:snapshot.answers,ideas:snapshot.ideas,
        cardId:sources.card?.id ?? '',bookId:sources.book?.id ?? '',castIds:[...(archived ? archived.castIds || [] : s.creationCast)]};
    inputs.creationRefOptions=AI().copy(scopeFor(inputs.bookId,archived?archived.creationRefOptions:creationOptions(s)));
    const writing=onlyPlan && onlyPlan.id!==s.writingDraftId ? onlyPlan.creationInput?.writingSelections : s.writingSelections;
    if(writing?.some(row=>row.parts.length)){
      inputs.writingSelections=root.TAWritingSourceSession.snapshot(writing);
      snapshot.writingSelections=inputs.writingSelections;
    }
    if(appendCount){
      if(!existing.includes(onlyPlan)){UI().toast(UI().t('样稿已变化，请重新提出修改要求。'));return false;}
      return extendWorld(onlyPlan,appendCount,instruction,snapshot,inputs,sources,archived);
    }
    const workRun = root.TAStore.uid('generation');
    if(!onlyPlan)s.creationBatchId=batchId;
    if (instruction && !onlyPlan) {
      rememberCreation("user", instruction);
      s.creationMessage = "";
    }
    return execute("正在准备创作…", async (signal, active) => {
      const {virtual,created,previousDrafts}=root.NIJANCreation.stageDrafts(lib(),existing,modules);
      const previousFor=module=>existing.find(row=>row.task==='create:'+module);
      snapshot.creationHistory=AI().copy(archived ? [] : s.creationHistory);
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
          const plan=root.TACreativeBatch.plan(virtual,module,result,context,{previous,batchId,inputs,sourceKey,recordId,peerKeys});
          if(module==='character' && previous?.writingReport){
            plan.writingReport=root.TAWritingSourceReview.afterRevision(previous,plan);
          }
          await protectDraft(plan,!!previous);
          created[module]=plan.result[module];
          if(previous)s.plans=s.plans.filter(row=>row.id!==previous.id);
          rememberPlan(plan,plan.result,'create:'+batchId+':'+module);
          if(root.TAStore.sameId(s.creationBatchId,batchId) && (previous?.id===s.writingDraftId || !onlyPlan && modules.filter(root.TACreativeBatch.isWork).length===1 && root.TACreativeBatch.isWork(module))){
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
      });
      if(!active())return;
      const message=status('studio.creationResult',{delivered,issues});
      if(issues.length && failedId)s.failedRecordId=failedId;
      if(!archived)rememberCreation('assistant',message);
      if(issues.length)UI().toast(message,{kind:delivered.length?'warning':'error'});
    });
  }
  function contextIdeas(s = data()) {
    return root.NIJANCreation.selectedIdeas(s.ideas);
  }
  async function sendCreation(adjust) {
    if (controller) return;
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
      if (!started && note && !s.creationMessage) {
        s.creationMessage = note;
        persist();
        refresh();
      }
      return;
    }
    if(!await currentCreationSources())return;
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
    if (!completed && s.creationHistory.includes(submitted)) {
      s.creationHistory = s.creationHistory.filter(item => item !== submitted);
      if (!s.creationMessage && !controller) s.creationMessage = note;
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
    if(!await currentCreationSources())return;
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
  async function review() {
    const context = reviewReference();
    if (!context.card && !context.book) {
      UI().toast(UI().t("先选一张角色卡或一本世界书。"));
      return;
    }
    await execute("正在对照原文检查…", async (signal, active) => {
      const result = await root.NIJANModel.runTask("review", context, {
        signal,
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
  function trackSelection(operations, reverse = false) {
    const s=data(), selection=s.selection;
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
      data().selection = null;
      return;
    }
    const prefix = before.slice(0, selection.start),
      suffix = before.slice(selection.end);
    if (
      before.slice(selection.start, selection.end) !== selection.text ||
      !after.startsWith(prefix) ||
      !after.endsWith(suffix)
    ) {
      data().selection = null;
      return;
    }
    const end = after.length - suffix.length;
    data().selection =
      end > selection.start
        ? Object.assign({}, selection, {
            end,
            text: after.slice(selection.start, end),
          })
        : null;
  }
  async function apply(plan, keys, reason, propagateError=false) {
    flushPersist();
    try {
      const selectedKeys = keys || plan.operations.filter((op) => !op.applied && !op.rejected).map((op) => op.key);
      // A single reply set cannot use the bundle's pending or skipped sources.
      if(plan.task==='create:quick' && selectedKeys.length && !root.TACreationAssist.quickSourcesAvailable(plan))
        throw new Error('参考作品或条目已移除。请重新选择参考资料，再生成这套回复。');
      const receipt=await root.TAHistory.apply(plan, selectedKeys, reason);
      if(['edit','pair-review'].includes(plan.task) && data().receipt?.proposalId===plan.id)
        receipt.previous=data().receipt;
      data().receipt=receipt;
      const work=root.TAStudioDrafts.libraryItem(plan);
      if(work){
        // The preview may be dismissed before the author chooses Undo.
        const {operations,...draft}=plan;
        receipt.draft=draft;
      }
      trackSelection(receipt.operations);
      const adds = plan.operations.filter(
        (op) => op.applied && op.kind === "add",
      );
      adds.forEach((op) => {
        if (op.path[0] === "characters") UI().state.sel.character = op.value.id;
        if (op.path[0] === "worldBooks") UI().state.sel.book = op.value.id;
      });
      status(UI().state.save==='error' ? '内容已应用，但本地存储保存失败，请先导出备份。' : 'studio.editsApplied',{count:receipt.operations.length});
      persist();
      refresh();
      if(work){
        UI().toast(work.name,{id:'ai-apply',kind:'success',title:UI().t('已收入作品库'),action:{label:UI().t('打开已收录作品'),onClick:()=>root.TAStudioDrafts.openWork(plan)}});
      }else UI().toast(UI().t('修改已写入对应栏位。'), { id: 'ai-apply', kind: 'success', title: UI().t('修改已保存'), action: { label: UI().t('撤销'), onClick: () => {
        if (data().receipt === receipt) undo();
        else UI().toast(UI().t('请使用当前预览中的撤销按钮。'));
      } } });
      return data().receipt;
    } catch (error) {
      if(propagateError)throw error;
      UI().toast(UI().t(error.message));
      return null;
    }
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
    try{
      const plans=bundle.packPlans(s.plans,s.receipt?.bundle);
      const {name,assets}=await bundle.transfer(lib(),plans,batchId,UI().t);
      if(sync)root.TAStSyncPanel.open(assets);
      else root.TAStPack.download(name,assets);
    }catch(error){
      const message=error.code && error.code!=='card.localPortrait'?root.TAStPack.message(error):UI().t(error.message);
      UI().toast(message,{kind:'error'});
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
  async function undo() {
    flushPersist();
    try {
      const s = data();
      if(!s.receipt)return;
      if(s.receipt.bundle)await undoBundle(s);
      else{
        const next = AI().copy(lib()), plan = s.plans.find(item=>item.id===s.receipt.proposalId);
        const copy = plan ? AI().copy(plan) : s.receipt.draft && {...s.receipt.draft,operations:AI().copy(s.receipt.operations)};
        AI().undo(next,s.receipt,copy);
        const draft=root.TAStudioDrafts.onUndo(copy);
        await UI().commitLibrary(next,[],false,draft);
        if (copy) {
          if(draft)copy.draftRevision=draft.row.revision;
          if(plan)Object.assign(plan,copy);
          else s.plans.push(copy);
        }
      }
      trackSelection(s.receipt.operations, true);
      s.receipt = s.receipt.previous ?? null;
      status("已撤销上一次应用。");
      persist();
      // The Undo toast follows the author across pages. Rebind the visible editor
      // to the committed records before it accepts another edit.
      if(UI().state.route==='studio')refresh();
      else UI().renderStage();
    } catch (error) {
      UI().toast(UI().t(error.message));
    }
  }
  function manualSave(stage) {
    flushPersist();
    const selected = current();
    if (!selected) return;
    try {
      const value = stage.querySelector("#ai-original").value;
      const field = data().focusField;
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
      const plan = AI().proposal(lib(), "edit", result, context);
      if (!plan.operations.length) {
        UI().toast(UI().t("内容没有变化。"));
        return;
      }
      rememberPlan(plan, result, scopeKey());
      apply(plan, undefined, "手工改稿前");
    } catch (error) {
      UI().toast(UI().t(error.message));
    }
  }
  async function importFile(kind) {
    const creating=data().mode==='create';
    const file = await UI().pickFile(
      kind === "character"
        ? ".json,.png,application/json,image/png"
        : ".json,application/json",
    );
    if (!file) return;
    try {
      const {card,book,avatarOmitted} = await root.TAFolderImport.importDocument(kind,file);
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
      status("已导入本地库，请选择要修改的内容。");refresh();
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
        try{AI().editOperation(plan,op,op.kind==='set'?values[op.field]:values);}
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
    const s=data();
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
      else await protectDraft(next,true);
      s.plans=s.plans.map(p=>p.id===plan.id?next:p);
      if(s.writingDraftId===next.id)root.TAWritingSourceSession?.attach(s,next,true);
      persist();refresh();return true;
    }catch(error){UI().toast(UI().t(error.message),{kind:'warning'});return false;}
    finally{unlock();}
  }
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
      if(s!==state || !active())return;
      if(error.message==='草稿已在另一窗口更新，请重新打开。')throw error;
      plan.writingReport=report;plan.writingReportUnsaved=true;
      status('writing.reviewNotSaved');UI().toast(UI().t(error.message),{kind:'warning'});return;
    }
    if(s!==state || !active())return;
    const oldRevision=plan.draftRevision;
    plan.draftRevision=next.draftRevision;plan.writingReport=report;delete plan.writingReportUnsaved;delete plan.draftSaveError;
    if(s.writingDraftId===plan.id && s.writingDraftRevision===oldRevision)root.TAWritingSourceSession.attach(s,plan,true);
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
    const selected=root.TAWritingSourceSession.snapshot(data().writingDraftId===plan.id?data().writingSelections:frozen);
    if(!selected.length){UI().toast(UI().t('writing.selectToCheck'));return;}
    const input=root.TAWritingSourceReview.context(value(),selected);
    await execute('writing.review',async(signal,active)=>{
      const result=await root.NIJANModel.runTask('source-review',input,{signal,label:'writing.review'});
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
      if(s!==state || s.writingDraftId!==plan.id)return;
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
    const sourceSelection=data().writingDraftId===plan.id ? data().writingSelections : plan.creationInput?.writingSelections;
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
    const s=data(), defaults=s.creationReferences;
    const { cardId = defaults.cardId, bookId = defaults.bookId } = plan.creationInput || {};
    const refCard = character ? original : root.TAStore.byId(lib().characters, cardId);
    const sourceBook = bookContent(root.TAStore.byId(lib().worldBooks,bookId),false);
    // A different batch or book must not silently replace a draft's saved
    // source (including an explicit empty choice). Within it the panel is live.
    const current=s.mode==='create' && root.TAStore.sameId(s.creationBatchId,plan.batchId) &&
      root.TAStore.sameId(defaults.bookId,bookId);
    const options=scopeFor(bookId,current ? creationOptions(s) : plan.creationInput?.creationRefOptions);
    const creationInput={...(plan.creationInput || {modules:root.NIJANCreation.modulesForDraft(plan,s.plans)}),
      cardId,bookId,creationRefOptions:AI().copy(options),writingSelections};
    const query=[current?s.brief:creationInput.brief,request.instruction].filter(Boolean).join('\n');
    const context = {
      instruction: request.instruction.trim(),
      ...(writingSelections.length ? {writingReferences:root.TAWritingSourceSession.request(writingSelections)} : {}),
      targets,
      bookId: character ? undefined : original.id,
      allowClear: false,
      reference: {card:cardContent(refCard),book:null},
      history: AI().copy(data().creationHistory),
    };
    const {requestBook}=root.TAReferenceScope;
    if(character){
      context.reference.book=requestBook(sourceBook,query,[],options,'edit',context);
    }else{
      // Keep the draft and its edit targets separate from the external source.
      // Entry IDs are local to a book and must never select rows in its peer.
      context.reference.book=requestBook(bookContent(original,false),request.instruction,request.entries,{mode:'auto'},'edit',context);
      if(sourceBook && !root.TAStore.sameId(sourceBook.id,original.id)){
        context.reference.sourceBook=null;
        context.reference.sourceBook=requestBook(sourceBook,query,[],options,'edit',context);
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
    await execute("正在调整选中的样稿内容…", async (signal, active) => {
      const result = await root.NIJANModel.runTask("edit", context, {
        signal,
        label: "样稿定向调整",draftId:plan.id,creationInput,
      });
      if (!active()) return;
      if (!data().plans.includes(plan) || !AI().same(source.value, original))
        throw new Error("样稿已变化，请重新提出修改要求。");
      await applyRefinement(plan,result,context,creationInput,active);
    });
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
      );
      if(creationInput)refined.plan.creationInput=AI().copy(creationInput);
      if(refined.plan.writingReport)refined.plan.writingReport=root.TAWritingSourceReview.afterRevision(plan,refined.plan);
      delete refined.plan.writingReportUnsaved;
      await protectDraft(refined.plan,true);
      if (!active()) return;
      data().plans = data().plans.map((row) =>
        row.id === plan.id ? refined.plan : row,
      );
      if(data().writingDraftId===plan.id)root.TAWritingSourceSession?.attach(data(),refined.plan,true);
      rememberCreation('user',UI().t('studio.draftInstruction',{module:UI().t(AI().MODULES[plan.task.slice(7)]),instruction:context.instruction}));
      const feedback=refined.count ? 'studio.draftFieldsReady' : '没有实际变化，保留当前样稿。';
      rememberCreation('assistant',UI().t(feedback,{count:refined.count}));
      status(feedback,{count:refined.count});
      return refined.plan;
  }
  function previewPlans() {
    const batches = new Map();
    const s=data(),p=s.pairSelection;
    s.plans.forEach((plan) => {
      if(plan.task==='pair-review' ? (s.mode!=='pair' || !root.TAStore.sameId(plan.pair?.cardId,p?.cardId) || !root.TAStore.sameId(plan.pair?.bookId,p?.bookId)) : s.mode==='pair')return;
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
      const id=root.TAStore.idKey(plan.batchId),offer=counts.get(id)>=2 && !first.has(id);
      first.add(id);
      const actions=(offer?`<button type="button" class="btn btn-primary" data-adopt-bundle="${esc(id)}" ${s.busy?'disabled':''}>${esc(UI().t('整套采纳并自动绑定'))}</button>`:'')+transfer(id);
      return (actions?'<div class="row">'+actions+'</div>':'')+
        root.TAStudioDrafts.delivery(plan)+preview(plan);
    }).join('');
  }
  function worldTestPlans(bookId) {
    // Only proposals from this session can be tested. Opening a world book does
    // not need to rehydrate the independent collection of AI creation drafts.
    let plans=state?.plans;
    if(!plans){
      try {plans=JSON.parse(sessionStorage.getItem(KEY) || 'null')?.plans;}
      catch {return [];}
    }
    return Array.isArray(plans) ? plans.filter(plan=>root.TADialogueTestPanel.planBooks(plan)
      .some(id=>root.TAStore.sameId(id,bookId))).reverse() : [];
  }
  function findings() {
    const s = data();
    const report =
      (s.review && (s.review.cardId ?? "")===s.cardId && (s.review.bookId ?? "")===s.bookId ? s.review : null) ||
      (lib().settings.aiReviews || []).findLast(
        (item) =>
        (item.cardId ?? "") === s.cardId && (item.bookId ?? "") === s.bookId,
      );
    if (!report) return '<p class="help">检查只生成报告，原文保持原样。</p>';
    s.review = report;
    const changed = report.source !== JSON.stringify(reviewReference());
    return `${changed ? '<p class="banner">报告基于之前的稿件或检查范围，请重新检查。</p>' : ""}<div id="ai-review-report">${root.NIJANReview.html(report, lib())}</div>`;
  }
  function openSource(source, report) {
    const s = data();
    const target =
      source.target === "character"
        ? lib().characters.find((card) => card.id === source.id)
        : lib()
            .worldBooks.find((book) => book.id === source.bookId)
            ?.entries.find((entry) => entry.id === source.id);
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
    s.mode = "edit";
    s.targetQuery = "";
    s.focusField = source.field;
    if (source.target === "character") {
      s.kind = "character";
      s.cardId = source.id;
      s.cardFields = [source.field];
    } else {
      s.kind = "world";
      s.bookId = source.bookId;
      s.entries = [source.id];
      s.focus = source.id;
      s.entryFields = [source.field];
    }
    s.sourceLocation = Object.assign({}, source, { pending: true });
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
    taskRecordId=id;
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
    const log=host.closest('.ai-task-log');
    if(log){
      log.ontoggle=()=>{if(log.open)paintRecord();};
      if(!log.open)return;
      const paste=log.querySelector('[data-task-paste]');
      if(paste && !paste.firstChild)root.TACreativeRecovery.mountPaste(paste);
    }
    const records = root.NIJANModel.history();
    const selected =
      records.find((record) => record.id === taskRecordId) ||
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
        taskRecordId = event.target.value;
        paintRecord();
      };
    }
    host.querySelector("select").value = selected.id;
    const statusKey=Object.hasOwn(statuses,selected.status) ? statuses[selected.status] : selected.status || (selected.output ? '已接收正文' : '未完成');
    const statusParts=[UI().t(statusKey)];
    if(typeof selected.model==='string' && selected.model.trim())statusParts.push(selected.model);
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
  const referencePanels = new WeakMap();
  function paintConnection() {
    root.TAPlaytestPanel?.paintConnection();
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

    const model = available && api.load().model;
    document.getElementById("ai-connection").textContent =
      model || UI().t(status.opening ? "正在解锁保存的密钥…" : "连接模型");
    const details = document.getElementById("ai-model-details");
    if (model) {
      const limits = api.capabilities();
      details.textContent = [
        UI().t("上下文窗口") + " · " + (limits.manual || limits.context || UI().t("接口未提供")),
        UI().t("推荐推理强度") + " · " + (limits.recommended || UI().t("自动（由接口决定）")),
      ].join("　|　");
    } else {
      details.textContent = status.locked && status.issue ? UI().t(status.issue) : "";
    }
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
    panel.innerHTML = `<h3>${label('本次发给 AI 的参考资料')}</h3>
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
      const {context,task,projected}=creating ? creationPreview(s) : {context:editContext(s.instruction.trim()),task:'edit'};
      const info=AI().describeReference(projected || context.reference);
      const {book:scope} = info, limited = requestTooLarge(context,task);
      const count = get('[data-ref-count]'), targets = get('[data-ref-targets]'), notice = get('[data-ref-notice]');
      const cardTokens = get('[data-ref-card-tokens]');
      if (cardTokens) cardTokens.textContent = t('ref.tokens', info.card);
      count.textContent = scope.selected ? t('ref.count', scope) : '';
      targets.textContent = scope.targets ? t('ref.targets', {count:scope.targets}) : '';
      const state = limited || scope.omitted ? 'omitted' : !scope.selected ? 'missing' : 'complete';
      get('[data-ref-book]').dataset.state = state;
      notice.textContent = limited ? t('ref.limit', {count:scope.fitEntries}) :
        scope.omitted ? t(options.mode==='auto'?'ref.omitted':'ref.manualOmitted', {count:scope.omitted}) :
        scope.selected ? t('完整参考') : '';
      panel.dataset.overLimit = String(limited);
      for(const editor of stage.querySelectorAll('[data-draft-editor][open]')){
        paintRefinement(editor,s.plans.find(plan=>plan.id===editor.dataset.draftEditor));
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
  function studioHeading(s) {
    const pairMode=s.mode==="pair", panel=s.mode==="context"?'assembler':s.mode==="playtest"?'playtest':'';
    return `<header class="ws-studio-heading"><div><h2>${UI().t(panel ? panel+'.tab' : pairMode ? 'pair.title' : s.mode === 'create' ? '先写个大概 💭' : s.mode === 'review' ? '查查有没有矛盾 🔎' : '想改哪儿？')}</h2><p>${UI().t(panel ? panel+'.about' : pairMode ? 'pair.about' : s.mode === 'create' ? '人物、背景，或者一段还没成形的想法，都可以。' : s.mode === 'review' ? '对照你选的卡和世界书，把说不通的地方找出来。' : '左边选内容，右边说要求。改完先看稿，再决定用不用。')}</p></div></header>
      <div class="ai-panel-heading"><div class="ai-mode-tabs" role="tablist" aria-label="AI 工作模式">${[
        ["edit", "修改已有"],
        ["pair", UI().t("pair.title")],
        ["create", "新建创作"],
        ["review", "检查逻辑"],
        ["context", UI().t("assembler.tab")],
        ["playtest", UI().t("playtest.tab")],
      ]
        .map(
          ([mode, label]) =>
            `<button type="button" role="tab" class="btn ${s.mode === mode ? "btn-primary" : ""}" aria-selected="${s.mode === mode}" data-mode="${mode}">${label}</button>`,
        )
        .join(
          "",
        )}</div>${panel ? "" : `<button type="button" class="btn btn-small" id="ai-connection" data-no-translate></button><label>${UI().t("模型配置")} <select id="studio-profile" data-no-translate></select></label>`}</div>`;
  }
  function bindModeTabs(stage,s) {
    root.TAPlaytestPanel?.updateBadge();
    stage.querySelectorAll("[data-mode]").forEach(
      (button) =>
        (button.onclick = () => {
          s.mode = button.dataset.mode;
          if(s.mode==='pair' && !controller)s.status='';
          persist();
          refresh();
        }),
    );
  }
  function render(stage) {
    UI().bindWork?.();
    const s = data();
    if (s.mode === "playtest") {
      stage.innerHTML = `<div class="ai-workbench mode-playtest">${studioHeading(s)}<section class="paper assembler-panel playtest-panel" data-playtest-panel></section></div>`;
      bindModeTabs(stage,s);
      root.TAPlaytestPanel.mount(stage.querySelector('[data-playtest-panel]'),s.cardId);
      return;
    }
    if (s.mode === "context") {
      stage.innerHTML = `<div class="ai-workbench mode-context">${studioHeading(s)}<section class="paper assembler-panel" data-assembler-panel></section></div>`;
      bindModeTabs(stage,s);
      root.TAContextAssemblerPanel.mount(stage.querySelector('[data-assembler-panel]'),lib(),s.cardId);
      return;
    }
    const logWasOpen=stage.querySelector('.ai-task-log')?.open || false;
    const oldTargets=stage.querySelector('.ai-target-list');
    const targetScroll=oldTargets?.scrollTop || 0;
    const targetControl=oldTargets?.contains(document.activeElement) ? document.activeElement : null;
    const pairMode=s.mode==="pair",
      pairSelection=pairMode ? root.TAPairReviewPanel.selection(s,lib()) : null,
      shownPlans=previewPlans(),
      currentItem = pairMode ? null : current(),
      allFields = s.kind === "character" ? AI().CARD_FIELDS : AI().ENTRY_FIELDS;
    if (!Object.prototype.hasOwnProperty.call(allFields, s.focusField))
      s.focusField = s.kind === "character" ? "description" : "content";
    const original = currentItem && currentItem.item[s.focusField];
    const failedRecord=s.status && s.failedRecordId && root.NIJANModel.history().find(row=>row.id===s.failedRecordId);
    const refs=s.mode==='create'?s.creationReferences:s;
    const referenceBook=root.TAStore.byId(lib().worldBooks,refs.bookId);
    const list = pairMode ? [] :
      s.kind === "world"
        ? (book() && book().entries) || []
        : Object.entries(AI().CARD_FIELDS).map(([key, label]) => ({
            id: key,
            comment: UI().t(label),
          }));
    const checked = s.kind === "world" ? s.entries : s.cardFields;
    const selectedTargets = list.filter((item) => hasId(checked, item.id));
    const contextChips = `<div class="ws-context"><small>${UI().t('这次只改')}</small>${selectedTargets.slice(0, 6).map((item) => `<button type="button" class="ws-context-chip" data-context-remove="${esc(item.id)}" aria-label="${esc(UI().t('移出本次范围'))}: ${esc(item.comment)}"><span data-no-translate>${esc(item.comment)}</span>${root.TAWorkspace.icon('close')}</button>`).join('')}${selectedTargets.length > 6 ? `<span class="ws-context-empty">+${selectedTargets.length - 6}</span>` : ''}${!selectedTargets.length ? `<span class="ws-context-empty">${UI().t('先在左侧选择修改范围')}</span>` : ''}</div>`;
    stage.innerHTML = `<div class="ai-workbench mode-${s.mode}" data-busy="${s.busy}">${studioHeading(s)}
      <p id="ai-model-details" class="help" data-no-translate hidden></p>
      <div class="ai-reference-grid" ${pairMode ? "hidden" : ""}>${pairMode ? "" : choice("ai-card-pick", s.mode === "edit" && s.kind === "character" ? "正在修改的角色卡" : "参考角色卡", lib().characters, refs.cardId)}${pairMode ? "" : choice("ai-book-pick", s.mode === "edit" && s.kind === "world" ? "正在修改的世界书" : "参考世界书", lib().worldBooks, refs.bookId)}<div class="ai-import-actions"><button type="button" class="btn btn-small" id="ai-import-card">导入角色卡文件</button><button type="button" class="btn btn-small" id="ai-import-world">导入世界书文件</button></div></div>
      ${s.mode === "edit" || s.mode === "create" ? '<section class="paper qv-ref-panel" data-ref-scope-panel></section>' : !pairMode && referenceBook?.entries.length > 50 ? '<p class="help">大书按相关性提供参考，选中原文会完整发送；本次参考范围可在任务记录中查看。</p>' : ""}
      <p class="ai-task-status" role="status" id="ai-status">${esc(statusText(s))}</p>${s.sourceLocation ? `<div class="review-location-notice"><span>原文地址：${esc(s.sourceLocation.label)}</span>${s.sourceReport ? '<button type="button" class="btn btn-small" id="ai-return-review">返回检查报告</button>' : ""}</div>` : ""}
      ${failedRecord ? `<div data-failed-recovery></div><button type="button" class="btn btn-small" data-open-task-reply>${esc(UI().t("原始结果（排查用）"))}</button>` : ""}
      ${legacyDraft() ? '<div class="row"><p class="help">上个版本的创作草稿已保留，可先导出备份。</p><button class="btn btn-small" type="button" id="ai-export-legacy">导出旧版草稿</button></div>' : ""}
      ${
        s.mode === "edit"
          ? `<div class="ai-editor-grid">
        <aside class="paper ai-target-panel"><div class="row"><button type="button" class="btn btn-small ${s.kind === "world" ? "btn-primary" : ""}" data-kind="world">世界书条目</button><button type="button" class="btn btn-small ${s.kind === "character" ? "btn-primary" : ""}" data-kind="character">角色卡栏位</button></div><label class="field"><span class="field-label">查找${s.kind === "world" ? "条目" : "栏位"}</span><input id="ai-target-search" type="search" value="${esc(s.targetQuery)}" placeholder="按名称或正文查找"></label><p class="help">已选 ${checked.length} ${s.kind === "world" ? "条" : "栏"}，可多选。</p><div class="ai-target-list" data-scope="${esc(JSON.stringify([s.kind,s.kind==='world'?s.bookId:s.cardId]))}">${targetRows(list,checked,s.targetQuery)}</div></aside>
        <section class="paper ai-source-panel"><div class="ai-panel-heading"><h3>${esc(currentItem ? currentItem.item.name || currentItem.item.comment : "原文")}</h3><span class="tag">${s.kind === "world" ? "世界书" : "角色卡"}</span></div><label class="field"><span class="field-label">查看栏位</span><select id="ai-field-pick">${Object.entries(
          allFields,
        )
          .map(
            ([key, label]) =>
              `<option value="${key}"${key === s.focusField ? " selected" : ""}>${label}</option>`,
          )
          .join(
            "",
          )}</select></label><label class="field ai-original-field"><span class="field-label">原文（可以手工编辑）</span><textarea id="ai-original" rows="12" ${currentItem ? "" : "disabled"}>${esc(Array.isArray(original) ? original.join(s.focusField === "alternate_greetings" ? "\n\n---\n\n" : "，") : original || "")}</textarea></label>${s.focusField === "alternate_greetings" ? '<p class="help">每条备用开场用单独一行 --- 分隔，正文中的换行会保留。</p>' : ""}<div class="row"><button type="button" class="btn btn-small" id="ai-save-manual" ${currentItem ? "" : "disabled"}>保存手工修改</button><button type="button" class="btn btn-small" id="ai-use-selection" ${currentItem && typeof original === "string" ? "" : "disabled"}>只改选中文字</button></div>${s.selection ? `<p class="help">已限定选区：${esc(s.selection.text)} <button type="button" class="btn btn-small" id="ai-clear-selection">解除选区</button></p>` : ""}${
          s.kind === "world"
            ? `<fieldset class="ai-field-scope"><legend>允许 AI 修改的栏位</legend>${Object.entries(
                AI().ENTRY_FIELDS,
              )
                .map(
                  ([key, label]) =>
                    `<label class="check"><input type="checkbox" data-entry-field="${key}" ${s.entryFields.includes(key) ? "checked" : ""}>${label}${key === "secondaryKeys" ? "（可留白）" : ""}</label>`,
                )
                .join("")}</fieldset>`
            : '<p class="help">左侧勾选的栏位允许修改；可选栏位可以留白。</p>'
        }</section>
        <section class="paper ai-chat-panel"><h3>${root.TAWorkspace.icon('studio')}和 AI 商量</h3>${contextChips}<p class="help">${s.kind === "world" ? `只改选中的 ${s.entries.length} 条世界书条目` : `只改选中的 ${s.cardFields.length} 个角色卡栏位`}。其他内容用于参考。</p><label class="field"><span class="field-label">这次怎么改</span><textarea id="ai-instruction" rows="5" placeholder="例如：把选中人物的年级改为大三，保留其余经历。">${esc(s.instruction)}</textarea></label><div class="ws-quick-instructions">${[['说自然点', '让表达更自然，保留原意。'], ['补点细节', '补充具体细节，保持设定一致。'], ['删掉重复', '精简重复内容，保留关键信息。']].map(([label, text]) => `<button type="button" data-quick-instruction="${esc(UI().t(text))}">${esc(UI().t(label))}</button>`).join('')}</div><label class="check"><input id="ai-allow-clear" type="checkbox" ${s.allowClear ? "checked" : ""}>允许按本次要求清空选中栏位</label><button type="button" class="btn btn-primary" id="ai-revise" ${s.busy ? "disabled" : ""}>${esc(UI().t("请 AI 改一版"))}</button>${s.busy ? '<button class="btn" type="button" id="ai-stop">停止</button>' : ""}<div class="ai-conversation">${s.history
          .filter((item) => item.scope === scopeKey())
          .slice(-6)
          .map(
            (item) =>
              `<div class="ai-conversation-item"><b>${item.role === "user" ? "我的要求" : "任务反馈"}</b><p>${esc(item.text)}</p></div>`,
          )
          .join("")}</div></section>
      </div>`
          : ""
      }
      ${
        s.mode === "create"
          ? `<div class="ai-creation-grid"><section class="paper ai-create"><label class="field"><span class="field-label">想写什么？</span><textarea id="ai-brief" rows="5" placeholder="人物是谁，故事在哪儿发生？写几句就行，细节可以边聊边补。">${esc(s.brief)}</textarea></label><a class="work-page-link" href="sections.html?part=style">${esc(UI().t("workPage.studioStyle"))}</a><fieldset class="ai-module-choices"><legend>这次写哪些</legend>${Object.entries(
              AI().MODULES,
            )
              .map(
                ([key, label]) =>
                  `<label class="check"><input type="checkbox" data-module="${key}" ${s.modules.includes(key) ? "checked" : ""}>${esc(UI().t(label))}</label>`,
              )
              .join(
                "",
              )}</fieldset><p class="help">勾上需要的就好。写完先看稿，喜欢了再收进资料库。</p><div class="row"><button type="button" class="btn" id="ai-questions" ${s.busy ? "disabled" : ""}>先问我几个问题</button><button type="button" class="btn" id="ai-ideas" ${s.busy ? "disabled" : ""}>来点灵感 💡</button><button type="button" class="btn btn-primary" id="ai-create" ${s.busy ? "disabled" : ""}>开始写</button>${s.busy ? '<button class="btn" type="button" id="ai-stop">停止</button>' : ""}</div><p id="creation-feedback" class="help" aria-live="polite">${esc(statusText(s))}</p>${s.questions.map((question, index) => `<label class="field"><span class="field-label"><span data-no-translate>${esc(question)}</span>${s.answers[index]?.local ? ` <small class="muted">${esc(UI().t("本地提问"))}</small>` : ""}</span><input data-answer="${index}" value="${esc((s.answers[index] && s.answers[index].answer) || "")}"></label>`).join("")}<fieldset class="ai-idea-options"><legend>生成的灵感（勾选即采用）</legend>${s.ideas.map((idea, index) => `<label class="check"><input type="checkbox" data-idea="${index}" ${idea.accepted ? "checked" : ""}><span data-no-translate>${esc(idea.text)}</span>${idea.local ? ` <small class="muted">${esc(UI().t("本地灵感"))}</small>` : ""}</label>`).join("") || '<p class="help">没想好？点一下“来点灵感”，也许就有头绪了。</p>'}</fieldset><div class="ai-adopted-ideas" id="ai-adopted-ideas"><strong>${UI().t("creation.adopted", { count: contextIdeas(s).length })}</strong>${contextIdeas(
              s,
            )
              .map((idea) => `<p>${esc(idea)}</p>`)
              .join("")}</div></section>
        <section class="paper ai-create-dialog"><h3>边聊边改</h3><p class="help">${esc(UI().t(s.busy ? '可以先写下下一条想法，本轮完成后再发送。' : '讨论或修改时，会参考当前稿件和已选灵感。'))}</p><div class="ai-creation-conversation" aria-live="polite">${s.creationHistory.map((item) => `<article class="ai-conversation-item"><b>${item.role === "user" ? "我" : item.kind === "discussion" ? "AI" : "AI／任务反馈"}</b><p>${esc(item.text)}</p></article>`).join("") || '<p class="help">有想法就直接说，边聊边把稿子改顺。</p>'}</div><label class="field"><span class="field-label">还有什么想补充的？</span><textarea id="ai-creation-message" rows="3" placeholder="例如：人物不要一开始就认识主角，先从借书相识；先和我讨论这样安排是否合理。">${esc(s.creationMessage)}</textarea></label><div class="row"><button type="button" class="btn" id="ai-discuss" ${s.busy ? "disabled" : ""}>聊一聊</button><button type="button" class="btn btn-primary" id="ai-create-adjust" ${s.busy ? "disabled" : ""}>${esc(UI().t(!s.creationMessage.trim() && root.NIJANCreativeDialogue.lastDiscussion(s.creationHistory, s.status) ? "按最近讨论改稿" : "按输入改稿"))}</button>${s.busy ? '<button type="button" class="btn" id="ai-discuss-stop">停止</button>' : ""}<button type="button" class="btn btn-small" id="ai-create-new" ${s.busy ? "disabled" : ""}>另起一稿</button></div></section></div>`
          : ""
      }
      ${pairMode ? '<section class="paper stack ai-pair-panel" data-pair-panel></section>' : ""}
      ${s.mode === "review" ? `<section class="paper ai-review"><div class="ai-panel-heading"><h3>逻辑与人设检查</h3><button class="btn btn-primary" id="ai-review" type="button" ${s.busy ? "disabled" : ""}>对照原文检查</button></div><p class="help">检查所选角色卡和世界书，展示原文证据、位置和原因。可选空栏不算错误。</p>${book() && s.entries.length ? `<label class="check"><input type="checkbox" id="ai-review-all" ${s.reviewAll ? "checked" : ""}>检查整本世界书（${book().entries.length} 条）</label><p class="help">${s.reviewAll ? "本次检查整本书。" : `本次只检查已选的 ${s.entries.length} 条，报告不会代表整本书。`}</p>` : '<p class="help">大书可以先在“修改已有”勾选条目，再回这里分批检查。</p>'}${s.busy ? '<button class="btn" type="button" id="ai-stop">停止</button>' : ""}${findings()}</section>` : ""}
      <section class="ai-previews"><div class="ai-panel-heading"><h3>看看这一版</h3><button class="btn btn-small" id="ai-undo" type="button" ${s.receipt && !s.busy && (!pairMode || shownPlans.some(plan=>plan.id===s.receipt.proposalId)) ? "" : "disabled"}>撤销上一次应用</button></div>${batchPreviews(shownPlans,s) || '<p class="help">写好会放在这里。对照着看，合适的再留下。</p>'}</section>
      <details class="paper ai-task-log" ${logWasOpen ? 'open' : ''}><summary>任务记录与模型返回</summary><div id="ai-task-record"></div><div data-task-paste></div></details>
    </div>`;
    const paintReferences=mountReferencePanel(stage,s);
    const bind = (selector, event, fn) => {
      const element = stage.querySelector(selector);
      if (element) element.addEventListener(event, fn);
    };
    bindModeTabs(stage,s);
    stage.querySelectorAll("[data-kind]").forEach(
      (button) =>
        (button.onclick = () => {
          s.kind = button.dataset.kind;
          s.targetQuery = "";
          s.focusField = s.kind === "world" ? "content" : "description";
          changeScope();
        }),
    );
    const openReply=stage.querySelector('[data-open-task-reply]');
    if(openReply){
      openReply.onclick=()=>openTaskReply(failedRecord.id);
      root.TACreativeRecovery.mountActions(stage.querySelector('[data-failed-recovery]'),failedRecord,s.busy);
    }
    if(pairMode){
      root.TAPairReviewPanel.controls(stage.querySelector('[data-pair-panel]'),pairSelection,lib(),{persist:schedulePersist,refresh,request:requestPair},s.busy);
      for(const el of stage.querySelectorAll('[data-pair-report]')){
        const plan=shownPlans.find(p=>p.id===el.closest('[data-plan]').dataset.plan);
        root.TAPairReviewPanel.report(el,plan,requestPair,schedulePersist,s.busy);
        const footer=el.closest('[data-plan]').querySelector('.pair-followup');
        if(footer)root.TAPairReviewPanel.followup(footer,plan,requestPair,schedulePersist,s.busy);
      }
      bind('[data-pair-stop]','click',()=>{cancel('已停止请求，原稿保持原样。');refresh();});
    }
    for(const parent of stage.querySelectorAll('[data-plan]')){
      const plan=shownPlans.find(item=>item.id===parent.dataset.plan);
      if(!plan || (plan.task!=='pair-review' && plan.task!=='edit'))continue;
      const refreshTests=root.TADialogueTestPanel.mountProposal(parent,plan);
      const boxes=[...parent.querySelectorAll('[data-operation]:not(:disabled)')],accept=parent.querySelector('[data-apply]');
      const update=()=>{accept.disabled=s.busy || !!parent.querySelector('[data-operation-editor]') || !boxes.some(box=>box.checked);};
      for(const checkbox of parent.querySelectorAll('[data-operation]')){
        const op=plan.operations.find(item=>item.key===checkbox.dataset.operation);
        mountOperationEditor(checkbox.closest('.ai-change'),plan,op,update,refreshTests);
      }
      for(const box of boxes){
        const op=plan.operations.find(item=>item.key===box.dataset.operation);
        box.checked=op.selected!==false;
        box.onchange=()=>{op.selected=box.checked;update();persist();refreshTests();};
      }
      update();
    }
    paintConnection();
    bind("#studio-profile", "change", event => {
      try {
        syncCreationInputs();
        root.NIJANModel.selectProfile(event.target.value);
        refresh();
      } catch (error) {
        paintConnection();
        UI().toast(UI().t(error.message),{kind:'error'});
      }
    });
    bind("#ai-connection", "click", () =>
      document.querySelector('[data-shell="settings"]').click(),
    );
    bind("#ai-card-pick", "change", (event) => {
      refs.cardId = root.TAStore.byId(lib().characters,event.target.value)?.id ?? '';
      if(s.mode==='create'){persist();refresh();return;}
      changeScope();
    });
    bind("#ai-book-pick", "change", (event) => {
      refs.bookId = root.TAStore.byId(lib().worldBooks,event.target.value)?.id ?? '';
      if(s.mode==='create'){creationOptions(s);persist();refresh();return;}
      s.targetQuery = "";s.entries = [];s.focus = "";
      changeScope();
    });
    bind("#ai-import-card", "click", () => importFile("character"));
    bind("#ai-import-world", "click", () => importFile("world"));
    bind("#ai-export-legacy", "click", () =>
      UI().downloadJson("创作台旧稿备份.json", legacyDraft()),
    );
    stage.querySelectorAll("[data-target]").forEach(
      (input) =>
        (input.onchange = () => {
          const values = s.kind === "world" ? s.entries : s.cardFields;
          const target = s.kind === 'world' ? root.TAStore.byId(book()?.entries,input.dataset.target)?.id : input.dataset.target;
          if(target==null)return;
          if (input.checked) {
            if (!hasId(values, target)) values.push(target);
            s.focus = target;
            if (s.kind === "character") s.focusField = input.dataset.target;
          } else {
            const index = values.findIndex(id => root.TAStore.sameId(id, target));
            if (index >= 0) values.splice(index, 1);
          }
          changeScope();
        }),
    );
    stage.querySelectorAll("[data-focus]").forEach(
      (button) =>
        (button.onclick = () => {
          s.focus = s.kind==='world' ? root.TAStore.byId(book()?.entries,button.dataset.focus)?.id ?? '' : button.dataset.focus;
          if (s.kind === "character") s.focusField = button.dataset.focus;
          persist();
          refresh();
        }),
    );
    stage.querySelectorAll("[data-entry-field]").forEach(
      (input) =>
        (input.onchange = () => {
          s.entryFields = [
            ...stage.querySelectorAll("[data-entry-field]:checked"),
          ].map((box) => box.dataset.entryField);
          changeScope();
        }),
    );
    const rows=stage.querySelectorAll('.ai-target-row');
    bind("#ai-target-search", "input", (event) => {
      const query = event.target.value.toLowerCase();
      s.targetQuery = event.target.value;
      schedulePersist();
      rows.forEach((row,index) => {
        const hidden = !targetMatches(list[index],query);
        if (row.hidden !== hidden) row.hidden = hidden;
      });
    });
    bind("#ai-field-pick", "change", (event) => {
      s.focusField = event.target.value;
      persist();
      refresh();
    });
    bind("#ai-instruction", "input", (event) => {
      s.instruction = event.target.value;
      schedulePersist();
    });
    bind("#ai-allow-clear", "change", (event) => {
      s.allowClear = event.target.checked;
      persist();
      refresh();
    });
    bind("#ai-revise", "click", revise);
    bind("#ai-stop", "click", () => {
      cancel("已停止请求，原稿保持原样。");
      refresh();
    });
    bind("#ai-save-manual", "click", () => manualSave(stage));
    bind("#ai-use-selection", "click", () => {
      const area = stage.querySelector("#ai-original"),
        selected = current();
      if (!selected || area.selectionStart === area.selectionEnd) {
        UI().toast(UI().t("先在原文中选中一段文字。"));
        return;
      }
      if (area.value !== selected.item[s.focusField]) {
        UI().toast(UI().t("先保存手工修改，再选择文字。"));
        return;
      }
      const focusField = s.focusField;
      s.selection = {
        id: selected.item.id,
        field: focusField,
        start: area.selectionStart,
        end: area.selectionEnd,
        text: area.value.slice(area.selectionStart, area.selectionEnd),
      };
      if (s.kind === "world") {
        s.entries = [selected.item.id];
        s.entryFields = [focusField];
      } else s.cardFields = [focusField];
      persist();
      refresh();
    });
    bind("#ai-clear-selection", "click", () => {
      s.selection = null;
      persist();
      refresh();
    });
    bind("#ai-brief", "input", (event) => {
      s.brief = event.target.value;
      schedulePersist();
    });
    const briefField=stage.querySelector('#ai-brief')?.closest('label');
    if(briefField)root.TAWritingSourcePanel?.mount(briefField,s,()=>{
      root.TAWritingSourceSession.edited(s,s.plans.find(row=>row.id===s.writingDraftId));
      schedulePersist();paintReferences();
    });
    for(const preview of stage.querySelectorAll('[data-plan]')){
      const plan=shownPlans.find(row=>row.id===preview.dataset.plan);
      const paint=root.TAStudioDrafts.mountPreview(preview,plan);
      if(plan?.task.startsWith('create:') && !plan.operations.some(op=>op.applied)){
        root.TAStudioDrafts.controls(preview,plan,{busy:s.busy,update:updateDraft,rerun:generateCreation,paint,
          rewrite:rewriteDraft,append:(p,{topic,count})=>generateCreation(topic,p,count)});
      }
      if(!plan || !['create:character','create:world'].includes(plan.task) ||
         (!plan.writingReport && !plan.creationInput?.writingSelections?.length && !lib().writingReferences?.length))continue;
      const host=document.createElement('div');host.className='writing-draft-sources';
      preview.querySelector('.ai-plan-request')?.after(host);
      root.TAWritingSourceReview.mount(host,plan,s.busy,checkDraftSources,item=>useWritingFinding(plan,item),retryDraftReport);
      if(!plan.operations.some(op=>op.applied)){
        const choose=document.createElement('button');choose.type='button';choose.className='btn btn-small';
        choose.textContent=UI().t('writing.editDraftSources');choose.dataset.editDraftSources=plan.id;choose.disabled=s.busy;
        choose.onclick=async()=>{
          s.writingPanelOpen=true;
          if(!await openDraft(plan.id))return;
          const panel=document.querySelector('[data-writing-references]');
          if(panel){panel.open=true;panel.querySelector('summary')?.focus();panel.scrollIntoView({block:'nearest'});}
        };host.append(choose);
      }
    }
    const moduleChoices=stage.querySelector('.ai-module-choices');
    if(moduleChoices){
      const hint=moduleChoices.nextElementSibling,cast=document.createElement('details'),title=document.createElement('summary');
      title.textContent=UI().t('可供模型引用的角色');cast.append(title);hint.after(cast);
      cast.ontoggle=()=>{if(cast.open && !cast.querySelector('fieldset'))root.TACreationAssist.castFields(cast,'studio',s.creationCast,ids=>{s.creationCast=ids;persist();paintReferences();});};
      const paintModules=()=>{
        const empty=!s.modules.length;
        hint.textContent=UI().t(empty?'请选择至少一种创作内容。':'勾上需要的就好。写完先看稿，喜欢了再收进资料库。');
        cast.hidden=!s.modules.some(kind=>castModules.has(kind));
      };
      moduleChoices.onchange=()=>{
        s.modules=[...moduleChoices.querySelectorAll('[data-module]:checked')].map(box=>box.dataset.module);
        persist();paintModules();paintReferences();
      };
      const kit=document.createElement('button');kit.type='button';kit.className='btn btn-small';
      kit.dataset.completeKit='';kit.disabled=s.busy;kit.textContent=UI().t('完整出卡套装');
      kit.onclick=()=>{
        for(const box of moduleChoices.querySelectorAll('[data-module]'))box.checked=root.TACreationBundle.modules.includes(box.dataset.module);
        moduleChoices.onchange();
      };
      moduleChoices.prepend(kit);moduleChoices.prepend(moduleChoices.querySelector('legend'));
      paintModules();
    }
    stage.querySelectorAll("[data-answer]").forEach(
      (input) =>
        (input.oninput = () => {
          s.answers[Number(input.dataset.answer)].answer = input.value;
          schedulePersist();
        }),
    );
    stage.querySelectorAll("[data-idea]").forEach(
      (input) =>
        (input.onchange = () => {
          s.ideas[Number(input.dataset.idea)].accepted = input.checked;
          persist();
          const adopted = stage.querySelector("#ai-adopted-ideas");
          if (adopted)
            adopted.innerHTML = `<strong>${UI().t("creation.adopted", { count: contextIdeas(s).length })}</strong>${contextIdeas(
              s,
            )
              .map((idea) => `<p>${esc(idea)}</p>`)
              .join("")}`;
        }),
    );
    bind("#ai-create", "click", create);
    bind("#ai-creation-message", "input", (event) => {
      s.creationMessage = event.target.value;
      const button = stage.querySelector("#ai-create-adjust");
      const hasDiscussion = root.NIJANCreativeDialogue.lastDiscussion(s.creationHistory, s.status);
      if (button) button.textContent = UI().t(!s.creationMessage.trim() && hasDiscussion ? "按最近讨论改稿" : "按输入改稿");
      schedulePersist();
    });
    bind("#ai-discuss-stop", "click", () => stage.querySelector("#ai-stop")?.click());
    bind("#ai-discuss", "click", () => sendCreation(false));
    bind("#ai-create-adjust", "click", () => sendCreation(true));
    bind("#ai-create-new", "click", () => {
      s.creationBatchId = "";
      s.creationHistory = [];
      s.questions=[]; s.answers=[]; s.ideas=[];
      s.writingSelections=[];
      s.writingDraftId=null;s.writingDraftRevision=null;s.writingSelectionEdited=false;
      s.creationMessage = "";
      status("已另起一稿；之前的预览仍保留在下方。");
      persist();
      refresh();
    });
    bind("#ai-questions", "click", () => questionsOrIdeas("questions"));
    bind("#ai-ideas", "click", () => questionsOrIdeas("ideas"));
    bind("#ai-review", "click", review);
    root.NIJANReview.bind(stage.querySelector("#ai-review-report"), s.review);
    bind("#ai-return-review", "click", returnToReview);
    bind("#ai-review-all", "change", (event) => {
      s.reviewAll = event.target.checked;
      persist();
      refresh();
    });
    bind("#ai-undo", "click", undo);
    for(const button of stage.querySelectorAll('[data-adopt-bundle]'))button.onclick=()=>adoptBundle(button.dataset.adoptBundle);
    for(const button of stage.querySelectorAll('[data-st-pack],[data-bundle-sync]'))button.onclick=()=>transferBundle(button);
    const bundle=s.receipt?.bundle, bundleCard=()=>root.TAStore.byId(lib().characters,bundle?.cardId);
    bind('[data-bundle-open]','click',()=>{const card=bundleCard();if(card)root.TASearch.open({kind:'character',id:card.id,field:'name',selectOnly:true});});
    bind('[data-bundle-png]','click',async()=>{
      const current=bundleCard();if(!current)return;
      try{await root.TACharacterEditor.exportPng(current,root.TAStore.byId(lib().worldBooks,current.embeddedBookId ?? current.source?.embeddedBookId));}
      catch(error){UI().toast(UI().t('export.cardFailed',{reason:UI().t(error.message)}),{kind:'error'});}
    });
    bind('[data-bundle-workshop]','click',()=>root.TAStatusBuilderPanel.openSpec(bundle.status,bundle.cardId,bundle.scriptId));
    stage.querySelectorAll("[data-open-delivery]").forEach(btn => { btn.onclick=()=>root.TAStudioDrafts.openWork(s.plans.find(plan=>plan.id===btn.dataset.openDelivery)); });
    stage.querySelectorAll("[data-apply]").forEach(
      (button) =>
        (button.onclick = () => {
          const node = button.closest("[data-plan]");
          apply(
            s.plans.find((plan) => plan.id === button.dataset.apply),
            [...node.querySelectorAll("[data-operation]:checked")].map(
              (box) => box.dataset.operation,
            ),
          );
        }),
    );
    stage.querySelectorAll('[data-apply-one]').forEach((button) => {
      button.onclick = () => apply(s.plans.find((plan) => plan.id === button.dataset.applyOne), [button.dataset.key]);
    });
    async function chooseSuggestion(plan,op,rejected){
      if(s!==state || s.busy || !s.plans.includes(plan) || !op || op.applied || !!op.rejected===rejected)return;
      if(root.TAStudioDrafts.isWork(plan)){
        const unlock=lockDraftForm(),prior=plan.draftRevision;
        try{
          await root.TAStudioDrafts.setRejected(plan,op,rejected);
          if(s!==state || !s.plans.includes(plan))return;
          if(s.writingDraftId===plan.id && s.writingDraftRevision===prior)s.writingDraftRevision=plan.draftRevision;
        }catch(error){UI().toast(UI().t(error.message),{kind:'warning'});return;}
        finally{unlock();}
      }else op.rejected=rejected;
      persist();refresh();
      if(rejected)UI().toast(UI().t('这项建议已跳过，原文保持原样。'), {id:'ai-suggestion',kind:'info',
        action:{label:UI().t('恢复此项'),onClick:()=>chooseSuggestion(plan,op,false)}});
    }
    stage.querySelectorAll('[data-reject-one]').forEach(button=>{
      button.onclick=()=>{
        const plan=s.plans.find(item=>item.id===button.dataset.rejectOne);
        const op=plan?.operations.find(item=>item.key===button.dataset.key);
        return chooseSuggestion(plan,op,!op?.rejected);
      };
    });
    stage.querySelectorAll("[data-discard]").forEach(
      (button) =>
        (button.onclick = async () => {
          const dropping=s.plans.find(row=>row.id===button.dataset.discard);
          try { await root.TAStudioDrafts.discard(dropping); } catch(error){ UI().toast(UI().t(error.message),{kind:"error"});return; }
          s.plans = s.plans.filter(
            (plan) => plan.id !== button.dataset.discard,
          );
          persist();
          refresh();
        }),
    );
    stage
      .querySelectorAll("#ai-card-pick,#ai-book-pick,[data-pair-card],[data-pair-book]")
      .forEach((select) => UI().enhanceSelect(select));
    paintRecord();
    stage.querySelectorAll("[data-draft-editor]").forEach((editor) => {
      const plan = s.plans.find((row) => row.id === editor.dataset.draftEditor),
        request = draftRequest(plan);
      // Closed and archived previews incur no projection cost while typing.
      editor.ontoggle=()=>paintRefinement(editor,plan);
      let timer;
      editor.addEventListener('input',()=>{
        clearTimeout(timer);
        timer=setTimeout(()=>paintRefinement(editor,plan),120);
      });
      editor.querySelectorAll("[data-draft-field]").forEach(
        (input) =>
          (input.onchange = () => {
            request.fields = [
              ...editor.querySelectorAll("[data-draft-field]:checked"),
            ].map((node) => node.dataset.draftField);
            persist();
          }),
      );
      editor.querySelectorAll("[data-draft-entry]").forEach(
        (input) =>
          (input.onchange = () => {
            request.entries = [
              ...editor.querySelectorAll("[data-draft-entry]:checked"),
            ].map((node) => node.dataset.draftEntry);
            persist();
          }),
      );
      editor.querySelector("[data-draft-instruction]").oninput = (event) => {
        request.instruction = event.target.value;
        delete request.reportStamp;
        schedulePersist();
      };
      editor.querySelector("[data-refine-draft]").onclick = () =>
        refineDraft(plan);
    });
    // Embedded panels share a save callback for typing and discrete selections.
    const workbench=stage.querySelector('.ai-workbench');
    workbench.addEventListener('change',flushPersist);
    workbench.addEventListener('click',event=>{if(event.target.closest('button'))flushPersist();});
    if (root.TAWorkspace) root.TAWorkspace.enhance(stage);
    const newTargets=stage.querySelector('.ai-target-list');
    if(oldTargets && newTargets && oldTargets.dataset.scope===newTargets.dataset.scope){
      newTargets.scrollTop=targetScroll;
      if(targetControl){
        const attr=targetControl.hasAttribute('data-focus') ? 'data-focus' : 'data-target';
        const id=targetControl.getAttribute(attr);
        if(id!==null)newTargets.querySelector(`[${attr}="${CSS.escape(id)}"]`)?.focus({preventScroll:true});
      }
    }
    if (s.sourceLocation?.pending) {
      s.sourceLocation.pending = false;
      const area = stage.querySelector("#ai-original"),
        quote = s.sourceLocation.quote;
      if (area) {
        area.scrollIntoView({ block: "center" });
        area.focus({ preventScroll: true });
        const offset = quote ? area.value.indexOf(quote) : -1;
        if (offset >= 0) {
          area.setSelectionRange(offset, offset + quote.length);
          area.scrollTop =
            area.value.slice(0, offset).split("\n").length * 20 - 60;
        } else if (quote)
          UI().toast(UI().t("当前原文已变化，已打开对应栏位；请重新检查。"));
      }
    }
  }
  function openFor(options) {
    const s = data();
    const sameScope = options.kind === 'character'
      ? s.kind === 'character' && root.TAStore.sameId(s.cardId, options.cardId)
      : s.kind === 'world' && root.TAStore.sameId(s.bookId, options.bookId) && s.entries.length === 1 && root.TAStore.sameId(s.entries[0], options.entryId);
    if (!sameScope) s.instruction = '';
    s.mode = 'edit'; s.kind = options.kind === 'character' ? 'character' : 'world';
    s.selection = null; s.sourceLocation = null; s.sourceReport = null; s.targetQuery = '';
    if (s.kind === 'character') {
      s.cardId = root.TAStore.byId(lib().characters,options.cardId)?.id ?? '';
      if(Object.hasOwn(options,'referenceBookId'))s.bookId=root.TAStore.byId(lib().worldBooks,options.referenceBookId)?.id ?? '';
      s.cardFields = (options.fields || ['description']).filter((field) => Object.hasOwn(AI().CARD_FIELDS, field));
      s.focusField = s.cardFields[0] || 'description'; s.focus = s.focusField;
    } else {
      s.bookId = root.TAStore.byId(lib().worldBooks,options.bookId)?.id ?? '';
      if (options.useLinkedCard) {
        s.cardId = linkedCard(s.bookId)?.id ?? '';
        s.editReferences = {bookId:s.bookId, mode:'auto', selectedIds:[]};
      }
      if(Object.hasOwn(options,'referenceCardId'))s.cardId=root.TAStore.byId(lib().characters,options.referenceCardId)?.id ?? '';
      const entry = root.TAStore.byId(book()?.entries,options.entryId);
      s.entries = entry ? [entry.id] : []; s.focus = entry?.id ?? '';
      s.entryFields = ['content']; s.focusField = 'content';
    }
    if(!controller)s.status = '已定位到原文，请写下本次修改要求。';
    persist(); UI().go('studio');
  }
  if (root.addEventListener) {
    root.addEventListener("pagehide", () => { if (state) persist(); });
    root.addEventListener("nijan-task", event => {
      if(controller && root.NIJANModel.recordFor?.(controller.signal)===event.detail)paintStatus();
      paintRecord();
    });
    root.addEventListener("quilvori-drafts", paintRecord);
    root.addEventListener("quilvori-credential-status", paintConnection);
  }
  let recovering=false;
  async function recoverOutput(record,mode) {
    if(controller || recovering)throw Error('已有任务正在运行，可先打开其他栏目。');
    if(!root.NIJANModel.history().includes(record))throw Error('本次输出已无法继续补全。');
    recovering=true;
    try {
      const s=data(),{task,recovery}=record,{context,creationInput}=recovery;
      const salvage=mode==='salvage';
      let part,source=record,result;
      if(salvage) {
        part=root.NIJANCreationOutput.salvage(record);
        if(!part || recovery.salvaged)throw Error('本次输出已无法继续补全。');
        result=part.result;
      } else {
        const completed=await execute('继续补全剩余输出',async(signal)=>{
          const response=await root.NIJANModel.continueOutput(record,{signal});
          result=response.result;
          source=response.record;
        });
        if(!completed)return;
      }
      const feedback=salvage ? root.TACreativeRecovery.rescueLabel(task,part) : UI().t('已生成草稿');
      let plan;
      if(task==='create:world' && context.append){
        plan=await deliverAppend(recovery.draftId,creationInput,result,source);
        if(salvage)creationInput.appendRevision=plan.draftRevision;
      } else if(root.TACreationRecords.isWork(record)) {
        const kind=task.slice(7),hash=source.sourceKey || await root.TACreationRecords.sourceKey(source.output);
        const original=root.NIJANModel.history().find(row=>row.id===recovery.origin);
        plan=await recoverWork(kind,result,hash,source,creationInput,original);
      } else if(task==='pair-review') {
        plan=savePairResult(context,result,recovery.batch);
        s.mode='pair';
        Object.assign(root.TAPairReviewPanel.selection(s,lib()),{cardId:plan.pair.cardId,bookId:plan.pair.bookId,
          entries:AI().copy(plan.pair.entryIds),manualBook:true,note:plan.request});
      } else if(task==='edit' && recovery.draftId) {
        plan=s.plans.find(item=>item.id===recovery.draftId);
        const work=plan?.operations.find(op=>op.kind==='add')?.value;
        if(!work || root.NIJANCreation.fixed(plan) || context.targets.some(target=>{
          const current=target.target==='character' ? work : root.TAStore.byId(work.entries,target.id);
          return !AI().same(current,target.value);
        }))throw Error('样稿已变化，请重新提出修改要求。');
        plan=await applyRefinement(plan,result,context,creationInput,()=>true);
      } else {
        plan=AI().proposal(lib(),task,result,context);
        s.mode=task==='edit'?'edit':'create';
        if(task.startsWith('create:')){
          plan.batchId=recovery.batch || root.TAStore.uid('batch');
          plan.creationInput=creationInput;
        }
        rememberPlan(plan,result,'recovery:'+record.id);
      }
      if(salvage){
        recovery.salvaged=true;
        await root.TACreationRecords.save(record);
      }
      taskRecordId=source.id;
      status(feedback);
      if(root.TACreationRecords.isWork(record) || recovery.draftId)await openDraft(plan.id);
      else {
        await UI().go('studio');
        const preview=document.querySelector('[data-plan="'+CSS.escape(plan.id)+'"]');
        if(preview){preview.tabIndex=-1;preview.focus({preventScroll:true});preview.scrollIntoView({block:'nearest'});}
      }
      UI().toast(feedback,{kind:'success'});
    } finally {recovering=false;}
  }

  async function recoverWork(kind,result,sourceKey,record,creationInput,generation=record) {
    if(controller)throw new Error('已有任务正在运行，可先打开其他栏目。');
    flushPersist();
    const shelf=root.TAStudioDrafts,origin=record && root.TAWorkOutcomes.recordKey({...record,sourceKey});
    const fallback='recovered_'+(origin || sourceKey);
    const peer=origin && shelf.pending().find(({plan})=>plan.operations.some(op=>
      Array.isArray(op.value?.creationRecordKeys) && op.value.creationRecordKeys.includes(origin)));
    if(origin && (peer?.plan.task==='create:'+kind ||
      lib()[kind==='world'?'worldBooks':'characters'].some(work=>work.creationRecordKeys?.includes(origin))))
      throw Error('已有这份草稿或作品');
    const preferred=root.TAStore.idKey(peer?.plan.batchId) ?? root.TAStore.idKey(record?.workBatch) ?? fallback;
    const batchId=shelf.findSaved(preferred,kind) ? fallback : preferred;
    if(shelf.findSaved(batchId,kind))throw new Error('草稿已在另一窗口更新，请重新打开。');
    const inputs=creationInput ? AI().copy(creationInput) : {brief:record?.workBrief || '',modules:record?.workKinds || [kind]};
    const selections=root.TACreationRecords.writingSnapshot(record);
    if(selections)inputs.writingSelections=selections;
    const recordId=record?.workOrigin || record?.id;
    const peerKeys=generation ? root.TAWorkOutcomes.peerRecordKeys(generation,root.NIJANModel.history()) : [];
    const plan=root.TACreativeBatch.plan(structuredClone(lib()),kind,result,{brief:inputs.brief},{batchId,inputs,sourceKey,recordId,peerKeys});
    await root.TAStudioDrafts.keep(plan,true);
    if(origin)data().plans=data().plans.filter(old=>!(old.task===plan.task && old.draftSaveError && old.operations.some(op=>
      Array.isArray(op.value?.creationRecordKeys) && op.value.creationRecordKeys.includes(origin))));
    rememberPlan(plan,plan.result,'create:'+batchId+':'+kind);
    return plan;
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
    if(openingDraft)return false;
    const s=data(),route=UI().state.route;
    const saved=root.TAStudioDrafts.pending().find(row=>row.plan.id===id);
    if(!saved)return false;
    let plan=s.plans.find(row=>row.id===id);
    if(!plan || (!plan.draftRevision && saved.revision)){
      plan=structuredClone(saved.plan);
      s.plans=s.plans.filter(row=>!root.TAStore.sameId(row.batchId,plan.batchId) || row.task!==plan.task).concat(plan);
    }
    const unlock=lockDraftForm();
    openingDraft=true;
    try{
      if(!controller){
        plan=await currentWritingDraft(plan,true);
        if(!plan || s!==state || UI().state.route!==route)return false;
        if(!root.TAStore.sameId(s.creationBatchId,plan.batchId) || !s.brief){
          const input=plan.creationInput || {};
          const modules=root.NIJANCreation.modulesForDraft(plan,s.plans);
          Object.assign(s,{brief:input.brief ?? plan.request ?? '',modules,questions:structuredClone(input.questions || []),
            answers:structuredClone(input.answers || []),ideas:structuredClone(input.ideas || []),
            creationReferences:{cardId:root.TAStore.byId(lib().characters,input.cardId)?.id ?? '',bookId:root.TAStore.byId(lib().worldBooks,input.bookId)?.id ?? ''},
            creationRefOptions:scopeFor(input.bookId ?? '',AI().copy(input.creationRefOptions)),
            creationCast:(input.castIds || []).map(id=>root.TAStore.byId(lib().characters,id)?.id).filter(id=>id!=null),
            creationHistory:[],creationMessage:''});
        }
        s.mode="create";s.creationBatchId=plan.batchId;
      }
      persist();await UI().go("studio");
    }finally{openingDraft=false;unlock();}
    const node=document.querySelector('[data-plan="'+CSS.escape(plan.id)+'"]');
    node?.scrollIntoView({block:"start"});
    node?.querySelector("[data-apply]")?.focus({preventScroll:true});
    return true;
  }
  root.NIJANStudio = {
    openPlaytest:()=>{data().mode='playtest';persist();UI().go('studio');},
    render, openFor, openPair, openDraft, recoverWork, recoverOutput, migrateSessionDrafts, refreshSavedDrafts, flushPersist, paintConnection,
    selectKit(){const s=data();if(!s.busy){s.mode='create';s.modules=[...root.TACreationBundle.modules];persist();}},
    worldTestPlans,
    resetAfterClear:()=>{
      cancel();root.TAPlaytestPanel?.reset();
      if (persistTimer !== null) clearTimeout(persistTimer);
      persistTimer=null;sessionDirty=false;state=null;
      root.TACreativeRecovery?.clear();
      try{sessionStorage.removeItem(KEY);}catch(_){}
    }, running:()=>!!controller || !!root.TAPlaytestPanel?.running(),
    entryTitle,
    cardContent,
    bookContent,
    reference,
    modelReference,
    openSource,
    editContext,
    formatValue: display,
    applyExternal: async (plan) => {
      const first=!data().plans.some(row=>row.id===plan.id);
      if(first)data().plans.push(plan);
      try{
        return await apply(plan,undefined,undefined,true);
      }catch(error){
        if(first)data().plans=data().plans.filter(row=>row!==plan);
        throw error;
      }
    },
  };
})(typeof globalThis !== "undefined" ? globalThis : window);
