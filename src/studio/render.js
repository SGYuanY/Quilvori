// Render the workbench and bind its controls to the current session.
function createStudioRenderer(ctx) {
  function mountCreationIssues(stage,s){
    if(s.mode!=='create')return;
    const issues=s.creationFailures?.filter(row=>root.TAStore.sameId(row.batchId,s.creationBatchId) && Object.hasOwn(AI().MODULES,row.kind));
    if(!issues?.length)return;
    for(const label of stage.querySelectorAll('#ai-status,#creation-feedback'))label.style.whiteSpace='pre-line';
    const panel=document.createElement('section'),list=document.createElement('ul'),t=UI().t;
    panel.dataset.batchIssues='';list.className='work-outcomes';
    const heading=document.createElement('h4');heading.textContent=t('未完成的模块');
    panel.append(heading,list);
    const records=new Map(root.NIJANModel.history().map(record=>[record.id,record]));
    for(const issue of issues){
      const row=document.createElement('li'),kind=issue.kind;
      let record=records.get(issue.recordId);
      for(let i=0;i<8 && record?.recovery?.nextId;i++){
        const next=records.get(record.recovery.nextId);
        if(next?.status!=='error')break;
        record=next;
      }
      row.dataset.batchIssue=kind;
      const reason=record && record.id!==issue.recordId ? record.error : issue.reason;
      row.innerHTML=`<strong>${esc(t(AI().MODULES[kind]))}</strong>
        <div class="row"><button class="btn btn-small" type="button" data-retry-module="${kind}">${esc(t('只重跑该模块'))}</button>
        <button class="btn btn-small" type="button" data-view-module-output="${kind}">${esc(t('查看本次原稿'))}</button></div>
        <p class="help" data-no-translate>${esc(t(reason || '没有有效内容，原稿保持原样。'))}</p>`;
      const retry=row.querySelector('[data-retry-module]'),view=row.querySelector('[data-view-module-output]');
      for(const button of [retry,view])button.setAttribute('aria-label',button.textContent+' · '+t(AI().MODULES[kind]));
      retry.disabled=s.busy;
      retry.onclick=()=>generateCreation(issue.instruction || '',null,0,issue);
      view.disabled=!record && !issue.rawReply;
      if(view.disabled)view.title=t('本次没有可查看的原稿。');
      view.onclick=()=>{
        if(record && root.NIJANModel.history().some(item=>item.id===record.id))openTaskReply(record.id);
        else if(issue.rawReply)root.TASystemMessagePanel.open({taskId:issue.recordId,output:issue.rawReply,status:'error'});
        else UI().toast(t('本次没有可查看的原稿。'));
      };
      if(record?.recovery)root.TACreativeRecovery.mountActions(row,record,s.busy);
      if(kind==='world')root.TACreationAdaptive.offer(row,record,s,generateCreation);
      list.append(row);
    }
    stage.querySelector('.ai-previews > .ai-panel-heading').after(panel);
  }
  function mountDestinations(stage,plans,s){
    const groups=new Map(),receipt=s.receipt?.bundle,t=UI().t;
    for(const button of stage.querySelectorAll('[data-adopt-bundle],[data-st-pack],[data-bundle-sync]')){
      const id=button.dataset.adoptBundle ?? button.dataset.stPack ?? button.dataset.bundleSync;
      groups.set(id,button.parentElement);
    }
    const result=stage.querySelector('.bundle-result'),resultId=root.TAStore.idKey(receipt?.batchId);
    if(result && !groups.has(resultId))groups.set(resultId,result);
    const labels={prompt:'提示词预设',memory:'HTML 记忆区'};
    const line=(key,kinds)=>`<div class="row"><strong>${esc(t(key))}</strong>
      <span>${esc(kinds.map(kind=>t(labels[kind] || AI().MODULES[kind])).join(' / '))}</span></div>`;
    for(const [id,actions] of groups){
      const {pending,pack,local}=root.TACreationBundle.destinations(plans,id,receipt);
      const guide=document.createElement('section');
      guide.className='paper stack';guide.dataset.bundleDestinations=id;
      const sync=actions.querySelector('[data-bundle-sync]');
      const separateSync=!sync && root.nijanDesktop?.stSyncInspect && ['character','world','sections'].every(kind=>pack.includes(kind));
      guide.innerHTML=(actions.querySelector('[data-adopt-bundle]') ? line('整套采纳后自动写入对应栏位',pending) : '')+
        (pack.length ? line(sync?'酒馆包 · 一键导出或同步到本机酒馆':'酒馆包 · 一键导出',pack) : '')+
        (separateSync ? `<p class="help" data-bundle-separate-sync>${esc(t('角色卡、世界书和段落预设同批时，整套同步不可用。可一键导出酒馆包，或采纳后分开同步到本机酒馆。'))}</p>` : '')+
        (local.length ? line('仅保存在本地',local) : '')+
        (local.includes('memory') ? `<p class="help">${esc(t('HTML 记忆区只保存在本地「记忆区」页面，SillyTavern 不支持原生导入。'))}</p>` : '');
      actions.after(guide);
    }
  }
  function studioHeading(s) {
    const pairMode=s.mode==="pair", panel=s.mode==="context"?'assembler':s.mode==="playtest"?'playtest':'';
    return `<header class="ws-studio-heading"><div><h2>${UI().t(panel ? panel+'.tab' : pairMode ? 'pair.title' : s.mode === 'create' ? '先写个大概 💭' : s.mode === 'review' ? '查查有没有矛盾 🔎' : '想改哪儿？')}</h2><p>${UI().t(panel ? panel+'.about' : pairMode ? 'pair.about' : s.mode === 'create' ? '人物、背景，或者一段还没成形的想法，都可以。' : s.mode === 'review' ? '对照你选的卡和世界书，把说不通的地方找出来。' : '左边选内容，右边说要求。改完先看稿，再决定用不用。')}</p></div></header>
      <div class="ai-panel-heading"><div class="ai-mode-tabs" role="tablist" aria-label="AI 工作模式">${[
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
          flushPersist();s.allowClear = false;
          s.mode = button.dataset.mode;
          if(s.mode==='pair' && s.project?.status==='adopted' && !s.continuing && !s.refineProject && !ctx.controller)return continueProject(s);
          if(s.mode==='pair' && !ctx.controller)s.status='';
          persist();
          refresh();
        }),
    );
  }
  function mountProfiles(stage,s){
    const row=document.createElement('div');row.className='qv-request-models';
    const picker=root.TAProfilePicker.create({profileId:s.profileId,disabled:s.busy,
      onChange:id=>{s.profileId=id;persist();paintConnection();}});
    picker.dataset.studioRequest='';row.append(picker);
    if(s.mode==='create'){
      const label=document.createElement('label'),check=document.createElement('input');
      label.className='check';check.type='checkbox';check.dataset.relayToggle='';
      check.checked=s.relayEnabled===true;check.disabled=s.busy;
      label.append(check,UI().t('两段接力（起草模型 → 润色模型）'));
      const polish=root.TAProfilePicker.create({profileId:s.polishProfileId,label:'润色模型',disabled:s.busy,
        onChange:id=>{s.polishProfileId=id;persist();}});
      polish.dataset.polishPicker='';
      const hint=document.createElement('small');hint.className='help';hint.textContent=UI().t('每个模块会额外请求一次润色，保留两版供选择。');
      const show=()=>{polish.hidden=hint.hidden=!check.checked;};
      check.onchange=()=>{s.relayEnabled=check.checked;show();persist();};
      show();row.append(label,polish,hint);
      const tools=document.createElement('div');tools.className='row qv-authoring-tools';
      root.TAWorldBlueprintPanel.mountStudio(tools,()=>creationAuthoringOptions(s),s.busy);
      root.TAAuthoringPresetsPanel?.mountStudioButton?.(tools,s.busy);
      root.TASections?.mountStudioStyleBar?.(stage.querySelector('[data-studio-style]'),s.busy);
      stage.querySelector('.ai-create').prepend(tools);root.TACreationAdaptive.mount(stage,s,{generateCreation,persist,cancel,refresh});
    }
    stage.querySelector('#ai-model-details').before(row);
  }
  function versionControls(host,plan,s){
    if(plan.relayError){
      const notice=document.createElement('p');notice.dataset.relayFailed='';notice.setAttribute('role','status');
      notice.dataset.noTranslate='';notice.textContent=UI().t('润色未完成，起草底稿已保留。')+' '+UI().t(plan.relayError);
      host.querySelector('.ai-plan-request')?.after(notice);
    }
    if(!plan.relay || plan.operations.some(op=>op.applied))return;
    const row=document.createElement('div');row.className='row';
    for(const [version,label] of [['draft','起草底稿'],['polished','润色终稿']]){
      const button=document.createElement('button');button.type='button';button.className='btn btn-small';
      button.textContent=UI().t(label);button.dataset.relayVersion=version;
      button.disabled=s.busy || !!plan.locked || plan.relay.selected===version;
      button.setAttribute('aria-pressed',String(plan.relay.selected===version));
      button.onclick=()=>updateDraft(plan,null,null,{version});
      row.append(button);
    }
    host.querySelector('.ai-plan-request')?.after(row);
  }
  function render(stage) {
    UI().bindWork?.();
    const s = data();
    if(mountFirstCard(stage,s))return;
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
    const oldTargets=stage.querySelector('.ai-editor-grid .ai-target-list');
    const targetScroll=oldTargets?.scrollTop || 0;
    const targetControl=oldTargets?.contains(document.activeElement) ? document.activeElement : null;
    const pairMode=s.mode==="pair",
      pairSelection=pairMode ? currentPair(s) : null,
      shownPlans=previewPlans(),
      currentItem = current(),
      allFields = s.kind === "character" ? AI().CARD_FIELDS : AI().ENTRY_FIELDS;
    if (!Object.prototype.hasOwnProperty.call(allFields, s.focusField))
      s.focusField = s.kind === "character" ? "description" : "content";
    const original = currentItem && currentItem.item[s.focusField];
    const originalText=Array.isArray(original)?original.join(s.focusField==='alternate_greetings'?'\n\n---\n\n':'，'):String(original ?? '');
    const editKey=currentItem && manualKey(s,currentItem);
    const manualText=editKey && s.manualEdits[editKey]!==undefined?s.manualEdits[editKey]:originalText;
    const history=root.NIJANModel.history();
    const failedRecord=s.status && s.failedRecordId && history.find(row=>row.id===s.failedRecordId);
    const recoveryRecord=s.status && (failedRecord?.recovery ? failedRecord :
      s.recoveryRecordId && history.find(row=>row.id===s.recoveryRecordId && row.recovery && !row.recovery.nextId && !row.recovery.delivered));
    const refs=s.mode==='create'?s.creationReferences:s,referenceBook=root.TAStore.byId(lib().worldBooks,refs.bookId);
    const list=s.kind==="world"?(book()&&book().entries)||[]:Object.entries(AI().CARD_FIELDS).map(([key,label])=>({id:key,comment:UI().t(label)}));
    const checked = s.kind === "world" ? s.entries : s.cardFields;
    const selectedTargets = list.filter((item) => hasId(checked, item.id));
    const contextChips = `<div class="ws-context"><small>${UI().t('这次只改')}</small>${selectedTargets.slice(0, 6).map((item) => `<button type="button" class="ws-context-chip" data-context-remove="${esc(item.id)}" aria-label="${esc(UI().t('移出本次范围'))}: ${esc(item.comment)}"><span data-no-translate>${esc(item.comment)}</span>${root.TAWorkspace.icon('close')}</button>`).join('')}${selectedTargets.length > 6 ? `<span class="ws-context-empty">+${selectedTargets.length - 6}</span>` : ''}${!selectedTargets.length ? `<span class="ws-context-empty">${UI().t('先在左侧选择修改范围')}</span>` : ''}</div>`;
    stage.innerHTML = `<div class="ai-workbench mode-${s.mode}" data-busy="${s.busy}">${studioHeading(s)}
      <p id="ai-model-details" class="help" data-no-translate hidden></p>
      ${pairMode ? '<section class="paper stack ai-pair-panel" data-pair-panel></section>' : ""}
      <div class="ai-reference-grid">${choice("ai-card-pick", pairMode && s.kind === "character" ? "正在修改的角色卡" : "参考角色卡", lib().characters, refs.cardId)}${choice("ai-book-pick", pairMode && s.kind === "world" ? "正在修改的世界书" : "参考世界书", lib().worldBooks, refs.bookId)}<div class="ai-import-actions"><button type="button" class="btn btn-small" id="ai-import-card">导入角色卡文件</button><button type="button" class="btn btn-small" id="ai-import-world">导入世界书文件</button></div></div>
      ${pairMode || s.mode === "create" ? '<section class="paper qv-ref-panel" data-ref-scope-panel></section>' : !pairMode && referenceBook?.entries.length > 50 ? '<p class="help">大书按相关性提供参考，选中原文会完整发送；本次参考范围可在任务记录中查看。</p>' : ""}
      <p class="ai-task-status" role="status" id="ai-status">${esc(statusText(s))}</p>${s.sourceLocation ? `<div class="review-location-notice"><span>原文地址：${esc(s.sourceLocation.label)}</span>${s.sourceReport ? '<button type="button" class="btn btn-small" id="ai-return-review">返回检查报告</button>' : ""}</div>` : ""}
      ${failedRecord || recoveryRecord ? `<div data-failed-recovery></div>${failedRecord ? `<button type="button" class="btn btn-small" data-open-task-reply>${esc(UI().t("原始结果（排查用）"))}</button>` : ""}` : ""}
      ${legacyDraft() ? '<div class="row"><p class="help">上个版本的创作草稿已保留，可先导出备份。</p><button class="btn btn-small" type="button" id="ai-export-legacy">导出旧版草稿</button></div>' : ""}
      ${
        pairMode
          ? `<div class="ai-editor-grid">
        <aside class="paper ai-target-panel"><div class="row"><button type="button" class="btn btn-small ${s.kind === "world" ? "btn-primary" : ""}" data-kind="world">世界书条目</button><button type="button" class="btn btn-small ${s.kind === "character" ? "btn-primary" : ""}" data-kind="character">角色卡栏位</button></div><label class="field"><span class="field-label">查找${s.kind === "world" ? "条目" : "栏位"}</span><input id="ai-target-search" type="search" value="${esc(s.targetQuery)}" placeholder="按名称或正文查找"></label><p class="help">已选 ${checked.length} ${s.kind === "world" ? "条" : "栏"}，可多选。</p><div class="ai-target-list" data-scope="${esc(JSON.stringify([s.kind,s.kind==='world'?s.bookId:s.cardId]))}">${targetRows(list,checked,s.targetQuery)}</div></aside>
        <section class="paper ai-source-panel"><div class="ai-panel-heading"><h3 data-no-translate>${esc(currentItem ? currentItem.item.name || currentItem.item.comment : UI().t("原文"))}</h3><span class="tag">${s.kind === "world" ? "世界书" : "角色卡"}</span></div><label class="field"><span class="field-label">查看栏位</span><select id="ai-field-pick">${Object.entries(
          allFields,
        )
          .map(
            ([key, label]) =>
              `<option value="${key}"${key === s.focusField ? " selected" : ""}>${label}</option>`,
          )
          .join(
            "",
          )}</select></label><label class="field ai-original-field"><span class="field-label">原文（可以手工编辑）</span><textarea id="ai-original" data-no-translate rows="12" ${currentItem ? "" : "disabled"}>${esc(manualText)}</textarea></label>${s.focusField === "alternate_greetings" ? '<p class="help">每条备用开场用单独一行 --- 分隔，正文中的换行会保留。</p>' : ""}<div class="row"><button type="button" class="btn btn-small" id="ai-save-manual" ${currentItem ? "" : "disabled"}>保存手工修改</button><button type="button" class="btn btn-small" id="ai-use-selection" ${currentItem && typeof original === "string" ? "" : "disabled"}>只改选中文字</button></div>${s.selection ? `<p class="help">已限定选区：${esc(s.selection.text)} <button type="button" class="btn btn-small" id="ai-clear-selection">解除选区</button></p>` : ""}${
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
        <section class="paper ai-chat-panel"><h3>${root.TAWorkspace.icon('studio')}和 AI 商量</h3>${contextChips}<p class="help">${s.kind === "world" ? `只改选中的 ${s.entries.length} 条世界书条目` : `只改选中的 ${s.cardFields.length} 个角色卡栏位`}。其他内容用于参考。</p><label class="field"><span class="field-label">这次怎么改</span><textarea id="ai-instruction" data-no-translate rows="5" placeholder="例如：把选中人物的年级改为大三，保留其余经历。">${esc(s.instruction)}</textarea></label><div class="ws-quick-instructions">${[['说自然点', '让表达更自然，保留原意。'], ['补点细节', '补充具体细节，保持设定一致。'], ['删掉重复', '精简重复内容，保留关键信息。']].map(([label, text]) => `<button type="button" data-quick-instruction="${esc(UI().t(text))}">${esc(UI().t(label))}</button>`).join('')}</div><label class="check"><input id="ai-allow-clear" type="checkbox" ${s.busy ? "disabled" : ""} ${s.allowClear ? "checked" : ""}>允许按本次要求清空选中栏位</label><button type="button" class="btn btn-primary" id="ai-revise" ${s.busy ? "disabled" : ""}>${esc(UI().t("请 AI 改一版"))}</button>${s.busy ? '<button class="btn" type="button" id="ai-stop">停止</button>' : ""}<div class="ai-conversation">${s.history
          .filter((item) => item.scope === scopeKey())
          .slice(-6)
          .map(
            (item) =>
              `<div class="ai-conversation-item"><b>${item.role === "user" ? "我的要求" : "任务反馈"}</b><p data-no-translate>${esc(item.text)}</p></div>`,
          )
          .join("")}</div></section>
      </div>`
          : ""
      }
      ${
        s.mode === "create"
          ? `<div class="ai-creation-grid"><section class="paper ai-create"><label class="field"><span class="field-label">想写什么？</span><textarea id="ai-brief" data-no-translate rows="5" placeholder="人物是谁，故事在哪儿发生？写几句就行，细节可以边聊边补。">${esc(s.brief)}</textarea></label><div data-studio-style></div><fieldset class="ai-module-choices"><legend>这次写哪些</legend>${Object.entries(
              AI().MODULES,
            ).filter(([key])=>key!=='prompt' || s.modules.includes('prompt'))
              .map(
                ([key, label]) =>
                  `<label class="check"><input type="checkbox" data-module="${key}" ${s.modules.includes(key) ? "checked" : ""}>${esc(UI().t(label))}</label>`,
              )
              .join(
                "",
              )}</fieldset><p class="help">勾上需要的就好。写完先看稿，喜欢了再收进资料库。</p><div class="row"><button type="button" class="btn" id="ai-questions" ${s.busy ? "disabled" : ""}>先问我几个问题</button><button type="button" class="btn" id="ai-ideas" ${s.busy ? "disabled" : ""}>来点灵感 💡</button><button type="button" class="btn btn-primary" id="ai-create" ${s.busy ? "disabled" : ""}>开始写</button>${s.busy ? '<button class="btn" type="button" id="ai-stop">停止</button>' : ""}</div><p id="creation-feedback" class="help" aria-live="polite">${esc(statusText(s))}</p>${s.questions.map((question, index) => `<label class="field"><span class="field-label"><span data-no-translate>${esc(question)}</span>${s.answers[index]?.local ? ` <small class="muted">${esc(UI().t("本地提问"))}</small>` : ""}</span><input data-answer="${index}" data-no-translate value="${esc((s.answers[index] && s.answers[index].answer) || "")}"></label>`).join("")}<fieldset class="ai-idea-options"><legend>生成的灵感（勾选即采用）</legend>${s.ideas.map((idea, index) => `<label class="check"><input type="checkbox" data-idea="${index}" ${idea.accepted ? "checked" : ""}><span data-no-translate>${esc(idea.text)}</span>${idea.local ? ` <small class="muted">${esc(UI().t("本地灵感"))}</small>` : ""}</label>`).join("") || '<p class="help">没想好？点一下“来点灵感”，也许就有头绪了。</p>'}</fieldset><div class="ai-adopted-ideas" id="ai-adopted-ideas"><strong>${UI().t("creation.adopted", { count: contextIdeas(s).length })}</strong>${contextIdeas(
              s,
            )
              .map((idea) => `<p data-no-translate>${esc(idea)}</p>`)
              .join("")}</div></section>
        <section class="paper ai-create-dialog"><h3>边聊边改</h3><p class="help">${esc(UI().t(s.busy ? '可以先写下下一条想法，本轮完成后再发送。' : '讨论或修改时，会参考当前稿件和已选灵感。'))}</p><div class="ai-creation-conversation" aria-live="polite">${s.creationHistory.map((item) => `<article class="ai-conversation-item"><b>${item.role === "user" ? "我" : item.kind === "discussion" ? "AI" : "AI／任务反馈"}</b><p data-no-translate>${esc(item.text)}</p></article>`).join("") || `<p class="help">${esc(UI().t("有想法就直接说，边聊边把稿子改顺。"))}</p>`}</div><label class="field"><span class="field-label">还有什么想补充的？</span><textarea id="ai-creation-message" data-no-translate rows="3" placeholder="例如：人物不要一开始就认识主角，先从借书相识；先和我讨论这样安排是否合理。">${esc(s.creationMessage)}</textarea></label><div class="row"><button type="button" class="btn" id="ai-discuss" ${s.busy ? "disabled" : ""}>聊一聊</button><button type="button" class="btn btn-primary" id="ai-create-adjust" ${s.busy ? "disabled" : ""}>${esc(UI().t(!s.creationMessage.trim() && root.NIJANCreativeDialogue.lastDiscussion(s.creationHistory, s.status) ? "按最近讨论改稿" : "按输入改稿"))}</button>${s.busy ? '<button type="button" class="btn" id="ai-discuss-stop">停止</button>' : ""}<button type="button" class="btn btn-small" id="ai-create-new" ${s.busy ? "disabled" : ""}>另起一稿</button></div></section></div>`
          : ""
      }
      ${s.mode === "review" ? `<section class="paper ai-review"><div class="ai-panel-heading"><h3>逻辑与人设检查</h3><button class="btn btn-primary" id="ai-review" type="button" ${s.busy ? "disabled" : ""}>对照原文检查</button></div><p class="help">检查所选角色卡和世界书，展示原文证据、位置和原因。可选空栏不算错误。</p>${book() && s.entries.length ? `<label class="check"><input type="checkbox" id="ai-review-all" ${s.reviewAll ? "checked" : ""}>检查整本世界书（${book().entries.length} 条）</label><p class="help">${s.reviewAll ? "本次检查整本书。" : `本次只检查已选的 ${s.entries.length} 条，报告不会代表整本书。`}</p>` : '<p class="help">'+esc(UI().t('可在精修台的逐栏编辑区选择条目，再来分批检查。'))+'</p>'}${s.busy ? '<button class="btn" type="button" id="ai-stop">停止</button>' : ""}${findings()}</section>` : ""}
      <section class="ai-previews"><div class="ai-panel-heading"><h3>看看这一版</h3><button class="btn btn-small" id="ai-undo" type="button" ${s.receipt && !s.busy && (!pairMode || root.TAStore.byId(shownPlans,s.receipt.proposalId)) ? "" : "disabled"}>撤销上一次应用</button></div>${batchPreviews(shownPlans,s) || '<p class="help">写好会放在这里。对照着看，合适的再留下。</p>'}</section>
      <details class="paper ai-task-log" ${logWasOpen ? 'open' : ''}><summary>任务记录与模型返回</summary><div id="ai-task-record"></div><div data-task-paste></div></details>
    </div>`;
    if(!pairMode)mountProfiles(stage,s);else mountPreciseEditor(stage,s);
    const paintReferences=mountReferencePanel(stage,s);
    mountCreationIssues(stage,s);
    mountDestinations(stage,shownPlans,s);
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
    if(openReply && failedRecord)openReply.onclick=()=>openTaskReply(failedRecord.id);
    if(recoveryRecord)root.TACreativeRecovery.mountActions(stage.querySelector('[data-failed-recovery]'),recoveryRecord,s.busy,{preserved:!!s.recoveryPreserved || (!!failedRecord && failedRecord.id!==recoveryRecord.id)});
    if(pairMode){
      root.TAPairReviewPanel.controls(stage.querySelector('[data-pair-panel]'),pairSelection,lib(),{persist:schedulePersist,refresh,request:requestPair,onSelection:p=>syncPairSelection(s,p),batches:{s,sessionGuidance,persist,execute,refresh}},s.busy);
      for(const el of stage.querySelectorAll('[data-pair-report]')){
        const plan=root.TAStore.byId(shownPlans,el.closest('[data-plan]').dataset.plan);
        root.TAPairReviewPanel.report(el,plan,requestPair,schedulePersist,s.busy,pairSelection);
        const footer=el.closest('[data-plan]').querySelector('.pair-followup');
        if(footer)root.TAPairReviewPanel.followup(footer,plan,requestPair,schedulePersist,s.busy);
      }
      bind('[data-pair-stop]','click',()=>{cancel('已停止请求，原稿保持原样。');refresh();});
    }
    for(const parent of stage.querySelectorAll('[data-plan]')){
      const plan=root.TAStore.byId(shownPlans,parent.dataset.plan);
      if(!plan || (plan.task!=='pair-review' && plan.task!=='edit'))continue;
      if(plan.task==='edit')root.TAWorkLocks.skipped(parent,plan,{
        book:root.TAStore.byId(lib().worldBooks,plan.editBookId),disabled:s.busy,retry:hit=>rewriteUnlocked(plan,hit)});
      if(plan.task==='edit')root.TAPairReviewPanel.editOmissions(parent,plan,{
        book:root.TAStore.byId(lib().worldBooks,plan.editBookId),disabled:s.busy,retry:item=>retryEditOmission(plan,item)});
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
        s.allowClear=false;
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
          s.allowClear=false;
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
      s.allowClear=false;
      s.focusField = event.target.value;
      persist();
      refresh();
    });
    if(editKey && pairMode){
      // Assign the value directly too: HTML parsing strips a leading newline.
      const area=stage.querySelector('#ai-original');
      area.value=manualText;
      if(root.TAWorkLocks.locked(currentItem.item,s.kind==='character'?s.focusField:undefined)){
        area.readOnly=true;area.title=UI().t('已锁定，点击解锁后手改');
        stage.querySelector('#ai-save-manual').disabled=true;
      }
      bind('#ai-original','input',()=>{
        if(area.value===originalText)delete s.manualEdits[editKey];
        else s.manualEdits[editKey]=area.value;
        schedulePersist();
      });
    }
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
      s.allowClear=false;s.selectionSource=area.value;s.selectionStale=false;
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
      s.allowClear=false;s.selection = null;s.selectionStale=false;
      persist();
      refresh();
    });
    bind("#ai-brief", "input", (event) => {
      s.brief = event.target.value;
      schedulePersist();
    });
    const sourceAnchor=pairMode?stage.querySelector('[data-pair-panel]'):stage.querySelector('#ai-brief')?.closest('label');
    if(sourceAnchor)root.TAWritingSourcePanel?.mount(sourceAnchor,s,()=>{
      root.TAWritingSourceSession.edited(s,root.TAStore.byId(s.plans,s.writingDraftId));
      schedulePersist();paintReferences();
    });
    for(const preview of stage.querySelectorAll('[data-plan]')){
      const plan=root.TAStore.byId(shownPlans,preview.dataset.plan);
      if(plan?.readOnlyContinuation)continue;
      versionControls(preview,plan,s);
      const paint=root.TAStudioDrafts.mountPreview(preview,plan);
      if(plan?.task.startsWith('create:') && !plan.operations.some(op=>op.applied)){
        root.TAStudioDrafts.controls(preview,plan,{busy:s.busy,update:updateDraft,rerun:generateCreation,paint,
          rewrite:rewriteDraft,append:(p,{topic,count})=>generateCreation(topic,p,count)});
        mountAnnotations(preview,plan,s);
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
      mountCreationChoices(moduleChoices,s,paintReferences);
      const hint=moduleChoices.nextElementSibling,cast=document.createElement('details'),title=document.createElement('summary');
      title.textContent=UI().t('可供模型引用的角色');cast.append(title);hint.after(cast);
      cast.ontoggle=()=>{if(cast.open && !cast.querySelector('fieldset'))root.TACreationAssist.castFields(cast,'studio',s.creationCast,ids=>{s.creationCast=ids;persist();paintReferences();});};
      const paintModules=()=>{
        const empty=!s.modules.length;
        hint.textContent=UI().t(empty?'请选择至少一种创作内容。':'勾上需要的就好。写完先看稿，喜欢了再收进资料库。');
        cast.hidden=!s.detachedReferences?.includes('cast') && !s.modules.some(kind=>castModules.has(kind));
      };
      moduleChoices.onchange=()=>{
        s.modules=[...moduleChoices.querySelectorAll('[data-module]:checked')].map(box=>box.dataset.module);
        moduleChoices.querySelector('[data-module=prompt]:not(:checked)')?.closest('label')?.remove();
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
              .map((idea) => `<p data-no-translate>${esc(idea)}</p>`)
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
      flushPersist();s.project=null;s.continuing=false;s.continuationMessages=[];s.annotations={};
      delete s.continuationForm;delete s.detachedReferences;
      s.creationBatchId = "";delete s.adaptive;s.modules=s.modules.filter(key=>key!=='prompt');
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
    stage.querySelectorAll("[data-open-delivery]").forEach(btn => { btn.onclick=()=>root.TAStudioDrafts.openWork(root.TAStore.byId(s.plans,btn.dataset.openDelivery)); });
    stage.querySelectorAll("[data-apply]").forEach(
      (button) =>
        (button.onclick = () => {
          const node = button.closest("[data-plan]");
          apply(
            root.TAStore.byId(s.plans,button.dataset.apply),
            [...node.querySelectorAll("[data-operation]:checked")].map(
              (box) => box.dataset.operation,
            ),
          );
        }),
    );
    stage.querySelectorAll('[data-apply-one]').forEach((button) => {
      button.onclick = () => apply(root.TAStore.byId(s.plans,button.dataset.applyOne), [button.dataset.key]);
    });
    async function chooseSuggestion(plan,op,rejected){
      if(s!==ctx.state || s.busy || !s.plans.includes(plan) || !op || op.applied || !!op.rejected===rejected)return;
      if(root.TAStudioDrafts.isWork(plan)){
        const unlock=lockDraftForm(),prior=plan.draftRevision;
        try{
          await root.TAStudioDrafts.setRejected(plan,op,rejected);
          if(s!==ctx.state || !s.plans.includes(plan))return;
          if(root.TAStore.sameId(s.writingDraftId,plan.id) && s.writingDraftRevision===prior)s.writingDraftRevision=plan.draftRevision;
        }catch(error){UI().toast(UI().t(error.message),{kind:'warning'});return;}
        finally{unlock();}
      }else op.rejected=rejected;
      if(plan.task.startsWith('create:'))bindAdoption(s,plan.batchId);
      persist();refresh();
      if(rejected)UI().toast(UI().t('这项建议已跳过，原文保持原样。'), {id:'ai-suggestion',kind:'info',
        action:{label:UI().t('恢复此项'),onClick:()=>chooseSuggestion(plan,op,false)}});
    }
    stage.querySelectorAll('[data-reject-one]').forEach(button=>{
      button.onclick=()=>{
        const plan=root.TAStore.byId(s.plans,button.dataset.rejectOne);
        const op=plan?.operations.find(item=>item.key===button.dataset.key);
        return chooseSuggestion(plan,op,!op?.rejected);
      };
    });
    stage.querySelectorAll("[data-discard]").forEach(
      (button) =>
        (button.onclick = async () => {
          const dropping=root.TAStore.byId(s.plans,button.dataset.discard);
          try { await root.TAStudioDrafts.discard(dropping); } catch(error){ UI().toast(UI().t(error.message),{kind:"error"});return; }
          s.plans = s.plans.filter(
            (plan) => !root.TAStore.sameId(plan.id,button.dataset.discard),
          );
          if(dropping.task.startsWith('create:'))bindAdoption(s,dropping.batchId);
          persist();refresh();
        }),
    );
    stage
      .querySelectorAll("#ai-card-pick,#ai-book-pick,[data-pair-card],[data-pair-book]")
      .forEach((select) => UI().enhanceSelect(select));
    paintRecord();
    stage.querySelectorAll("[data-draft-editor]").forEach((editor) => {
      const plan = root.TAStore.byId(s.plans,editor.dataset.draftEditor),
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
    mountSessionHistory(stage,s);
    root.TAAuthoringPresetPanel?.mountBadge?.(stage,s);
    if (root.TAWorkspace) root.TAWorkspace.enhance(stage);
    const newTargets=stage.querySelector('.ai-editor-grid .ai-target-list');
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
  return { render };
}
const { render } = createStudioRenderer(studioSession);
