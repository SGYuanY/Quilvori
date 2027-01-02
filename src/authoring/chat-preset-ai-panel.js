// Review the exact projection before sending. Requests live independently of
// the editor, while all writes still require the original library and draft.
(function(root){
  'use strict';
  const ai=root.TAChatPresetAI;
  const {el,raw,row,group,label,input,menu,check,info,badge,panel,modal,t,ui,scope,prompt,scopeLabel,roleText,triggerChoices,
    diff,has,markerName,lib,owner,find,action}=
    root.TAChatPresetPanel.helpers;

  const pages={
    architect:['从零写一套','选题材和偏好，生成一套规则'],
    diagnose:['帮我找毛病','检查冲突、重复和用量'],
    prescribe:['症状开处方','针对实际表现给出修改建议'],
    revise:['改写 / 精简 / 拆块','只改你勾选的规则'],
    explain_block:['白话讲规则','读懂一条规则和关闭它的影响'],
    organize:['整理分组与档位','把常用组合做成快捷开关'],
  };
  let active;
  const reviewFirst='请先处理当前提案，或关闭助手后再切换工具。';
  const storageKey='quilvori.chatPresetProposal.v1',maxBytes=512*1024;
  const validIdentity=id=>typeof id==='string' && /^[A-Za-z0-9_.:-]{1,128}$/.test(id);
  const slotKey=id=>storageKey+':'+id;
  const stores=['localStorage','sessionStorage'];
  const core=root.TAChatPresets;
  const object=value=>!!value && typeof value==='object' && !Array.isArray(value);
  const only=(value,keys)=>object(value) && Object.keys(value).every(key=>keys.includes(key));
  const withinLimit=text=>text.length<=maxBytes && new TextEncoder().encode(text).length<=maxBytes;
  const hasPendingProposal=()=>!!active?.pendingReview;
  const parameters={
    revise:['scopeId','mode','selectedIdentifiers','instruction','styleTarget'],
    prescribe:['scopeId','symptoms','trigger','instruction','selectedIdentifiers','chatSamples','clicheHits'],
    organize:['scopeId','instruction'],
  };
  // Store only the options needed to re-project a live target. In particular,
  // never serialize a request, referenced works, or the source snapshot.
  function targetOptions(kind,input){
    const {scopeId,instruction}=input;
    if(kind==='revise')return {scopeId,instruction,mode:input.mode,
      selectedIdentifiers:input.targets.map(p=>p.identifier),...(input.mode==='adapt_style'?{styleTarget:input.styleTarget}:{})};
    if(kind==='prescribe')return {scopeId,instruction,symptoms:input.symptoms,trigger:input.trigger,
      selectedIdentifiers:input.prompts.filter(p=>p.focused).map(p=>p.identifier),
      chatSamples:input.chatSamples,clicheHits:input.clicheHits};
    return {scopeId,instruction};
  }
  function safeRecord(record,doc){
    if(!object(record) || record.version!==1 || !validIdentity(record.identity) ||
        typeof record.kind!=='string' || typeof record.savedAt!=='string' || !Number.isFinite(Date.parse(record.savedAt)) ||
        !object(record.proposal) || !ai.safeProposalData(record,doc))return false;
    const common=['version','identity','kind','savedAt','proposal','checked'];
    if(record.checked!=null && (!Array.isArray(record.checked) || !record.checked.every(flag=>typeof flag==='boolean')))return false;
    if(record.kind==='architect'){
      if(!only(record,[...common,'links','dedicated','includePrivateSlot']) ||
          typeof record.dedicated!=='boolean' || typeof record.includePrivateSlot!=='boolean')return false;
      if(record.links!=null && (!only(record.links,['characterIds','worldBookIds','personaIds']) ||
          !Object.values(record.links).every(ids=>Array.isArray(ids) && ids.length<=32 && ids.every(core.isId))))return false;
      ai.restoreArchitectProposal(record.proposal);
      return true;
    }
    const {kind,params,proposal}=record;
    if(!Object.hasOwn(parameters,kind) || !only(record,[...common,'presetId','presetName','sourceFingerprint','scopeId','params']) ||
        !core.isId(record.presetId) || typeof record.presetName!=='string' || !core.isId(record.scopeId) ||
        !only(params,parameters[kind]) || !core.sameId(params.scopeId,record.scopeId) ||
        typeof record.sourceFingerprint!=='string' || !/^[a-f\d]+(?:-[a-f\d]+){3}$/.test(record.sourceFingerprint))return false;
    const items=value=>Array.isArray(value) && value.length>0;
    if(kind==='revise')return Object.hasOwn(ai.reviseModes,params.mode) && proposal.mode===params.mode &&
      items(params.selectedIdentifiers) && items(proposal.mode==='split'?proposal.parts:proposal.changes);
    if(kind==='prescribe')return items(proposal.prescriptions) &&
      proposal.prescriptions.some(item=>['edit','add','sampling_hint'].includes(item.action));
    const sections=[proposal.groups,proposal.presets,proposal.toggleableIdentifiers];
    return sections.every(Array.isArray) && sections.some(items);
  }
  function removeBars(){
    root.document?.querySelectorAll?.('[data-cp-saved-proposal]').forEach(node=>node.remove());
  }
  function decodeSaved(text){
    if(!withinLimit(text))return;
    try{
      const record=JSON.parse(text);
      if(safeRecord(record))return record;
    }catch{/* Invalid JSON or proposal structure. */}
  }
  function removeIfUnchanged(storage,key,text){
    try{if(storage.getItem(key)===text)storage.removeItem(key);}
    catch{/* The browser may deny storage access. */}
  }
  function clearSaved(expected,identity=owner()){
    if(!validIdentity(identity))return;
    for(const key of [slotKey(identity),storageKey])for(const store of stores)try{
      const storage=root[store],text=storage.getItem(key);
      if(text==null || expected!==undefined && text!==expected)continue;
      if(key===storageKey){
        const record=decodeSaved(text);
        if(record && record.identity!==identity)continue;
      }
      removeIfUnchanged(storage,key,text);
    }catch{/* The browser may deny storage access. */}
    if(identity===owner())removeBars();
  }
  function readSaved(){
    const identity=owner();
    if(!validIdentity(identity))return;
    // Both scoped stores take precedence over the shared, pre-upgrade key.
    for(const key of [slotKey(identity),storageKey])for(const store of stores)try{
      const storage=root[store],text=storage.getItem(key);
      if(text==null)continue;
      const record=decodeSaved(text);
      if(record?.identity===identity)return {record,text,storage,key};
      if(!record || key!==storageKey)removeIfUnchanged(storage,key,text);
    }catch{/* Continue with the next available store. */}
  }
  function savedProposalSummary(){
    if(hasPendingProposal())return null;
    const record=readSaved()?.record;
    return record?{tool:pages[record.kind][0],title:record.presetName ?? record.proposal.name,savedAt:record.savedAt}:null;
  }
  function persist(box,doc,record){
    try{
      const text=JSON.stringify(record);
      if(record.identity!==owner() || !withinLimit(text) || !safeRecord(record,doc))return false;
      if(root.TAStore.backend!=='indexedDB' && root.TAStore.legacyRevision?.()===null)return false;
      // A different window may have placed another proposal in this slot.
      const previous=readSaved(),key=slotKey(record.identity);
      if(previous?.text!==box.savedText)return false;
      for(const store of stores)try{
        const storage=root[store];
        const expected=previous?.storage===storage && previous.key===key?previous.text:null;
        if(storage.getItem(key)!==expected)return false;
        storage.setItem(key,text);
        // Migrate only after a successful write, including quota fallback.
        if(previous && (previous.key!==key || previous.storage!==storage))
          removeIfUnchanged(previous.storage,previous.key,previous.text);
        box.savedText=text;
        return true;
      }catch{/* Quota or permission denied. Try the session store next. */}
    }catch{/* Retain the in-memory review even if serialization fails. */}
    return false;
  }
  function ask(title,body,actions){
    const reply=ui().ask({title:t(title),body:t(body),actions:actions.map(([id,label,kind])=>({id,label:t(label),kind}))});
    document.querySelector('#modal-root .modal')?.classList.add('cp-confirm');
    return reply;
  }
  const discardTitle='放弃未保存的 AI 预设提案？';
  const discardBody='当前生成的预设提案尚未应用或保存。关闭后会清除本次提案；如需稍后处理，可先收起到后台。';
  const keep=['keep','继续查看'],discard=['discard','丢弃提案','btn-danger'];
  async function discardSavedProposal(){
    const stored=readSaved();
    if(!stored || hasPendingProposal())return;
    if(await ask(discardTitle,'丢弃后无法恢复这份提案。',[keep,discard])==='discard' && !hasPendingProposal()){
      clearSaved(stored.text,stored.record.identity);
    }
  }
  function restoreSavedProposal(origin=root.TAChatPresetPanel.helpers.context(owner(),null)){
    if(active?.pendingReview || active?.dialog.getAttribute('aria-busy')==='true'){
      active.task?.restore();return;
    }
    const stored=readSaved();
    if(!stored || origin.identity!==owner())throw Error('chatPreset.stale');
    const {record}=stored;
    const doc=record.kind==='architect'?null:find(lib().chatPresets,record.presetId);
    const stale=record.kind!=='architect' && (!doc || ai.documentFingerprint(doc)!==record.sourceFingerprint);
    const ctx=origin.session(stale?null:doc);
    if(!stale){
      try{
        stored.proposal=record.kind==='architect'?ai.restoreArchitectProposal(record.proposal):
          ai.restoreTargetProposal(record.kind,ctx.doc,record.params,record.proposal);
      }catch(error){clearSaved(stored.text);throw error;}
    }
    launch(ctx,record.kind,{scopeId:record.scopeId,dedicated:record.dedicated},stored);
  }
  function rescue(box,record){
    const view=el('section','stack'),text=JSON.stringify(record.proposal,null,2);
    view.dataset.cpProposal=record.kind;
    const handle=box.start(record.kind);
    box.pendingReview=true;
    view.append(info('原预设在刷新前已变更，当前提案仅供查看或复制，无法直接写回。'),
      raw('pre',text,'cp-rescue'),row(action('copy-proposal','复制提案',()=>ui().copyText(text),true),
        action('discard-saved-proposal','丢弃暂存提案',async()=>{
          if(await ask(discardTitle,'丢弃后无法恢复这份提案。',[keep,discard])==='discard')box.complete();
        })));
    box.body.append(view);handle.finish();
  }
  function clearReceipt(){
    document.querySelector('[data-toast-id="preset-ai-minimized"]')?.dismissToast?.(true);
  }

  function open(origin,kind='hub',options={}){
    return launch(origin,kind,options);
  }
  function launch(origin,kind,options,stored){
    if(active){
      const busy=active.dialog.getAttribute('aria-busy')==='true';
      const targeted=options.dedicated || options.cardId!=null || options.bookId!=null || options.personaId!=null;
      const resume=kind==='hub' || (!origin.doc && !targeted);
      if(busy || active.pendingReview || (active.task && resume)){
        active.task?.restore();
        active.dialog.focus({preventScroll:true});
        if(kind!=='hub' && (active.pendingReview && (kind!==active.kind || targeted) ||
            busy && targeted))active.notice(t(reviewFirst));
        return;
      }
      active.close();
    }
    const source=kind==='architect'?null:origin.doc;
    if(!stored)origin.guard(source);
    const ctx=stored?origin:origin.session(source),doc=ctx.doc;
    const box=panel(kind==='hub'?'✦ AI 预设助手':pages[kind][0],kind,doc?.name,true,{beforeClose});
    active=box;box.kind=kind;
    const {dialog,body,signal}=box,header=dialog.querySelector('header');
    dialog.tabIndex=-1;
    function minimizeWithFeedback(){
      const handle=box.task;
      if(!handle)return;
      handle.minimize();
      if(dialog.isConnected)return;
      const pending=box.pendingReview;
      const message=pending?'已收起到后台，可从右下角任务条或再次点「✦ AI 预设助手」恢复预览。':
        dialog.getAttribute('aria-busy')==='true'?'已转入后台继续生成，完成后会提醒你查看结果。':'已收起到后台，可从右下角任务条恢复。';
      ui().toast(t(message),{id:'preset-ai-minimized',action:{label:t('立即恢复'),onClick:handle.restore}});
    }
    function forget(){
      if(box.savedText)clearSaved(box.savedText,ctx.identity);
      box.savedText=undefined;
    }
    box.forget=forget;
    box.complete=()=>{forget();box.close();};
    async function beforeClose(){
      if(!box.pendingReview)return true;
      const choice=await ask(discardTitle,discardBody,[
        ...(box.task?[['minimize','收起到后台','btn-primary']]:[]),keep,['discard','丢弃并关闭','btn-danger']]);
      if(signal.aborted)return false;
      if(choice==='minimize')minimizeWithFeedback();
      if(choice==='discard'){forget();return true;}
      return false;
    }
    const home=action('ai-home','返回助手首页',()=>{
      if(dialog.getAttribute('aria-busy')==='true')return;
      if(box.pendingReview){box.notice(t(reviewFirst));return;}
      box.close();open(ctx.currentEditor());
    });
    const hide=action('ai-minimize','收起到后台',minimizeWithFeedback);
    hide.disabled=true;home.hidden=kind==='hub';
    header.insertBefore(row(home,hide),header.lastChild);
    const stage=document.getElementById('stage');
    const navigation=new MutationObserver(()=>{
      if(ctx.identity!==owner())box.close();
      else if(!document.querySelector('[data-prompts-pane="native"]')){
        if(box.task)box.task.minimize();
        else box.close();
      }
    });
    navigation.observe(stage,{childList:true});
    dialog.addEventListener('keydown',event=>{
      if(event.key==='Escape' && !event.isComposing && !event.defaultPrevented){
        event.preventDefault();
        if(box.task)minimizeWithFeedback();else box.close();
      }
    });
    box.release=()=>{
      const previous=box.task;
      box.task=null;box.pendingReview=false;box.refreshCopy=null;
      clearReceipt();previous?.dismiss();hide.disabled=true;
    };
    signal.addEventListener('abort',()=>{
      navigation.disconnect();box.release();
      if(active===box)active=null;
    },{once:true});
    box.start=task=>{
      box.release();
      const handle=root.TABgTaskTray.register({
        id:crypto.randomUUID(),kind:task,label:t(pages[kind][0]),route:'prompts',
        guard(){
          try{ctx.guard();return true;}
          catch(error){return {ok:false,reason:error.message || 'chatPreset.stale'};}
        },
        onHide(){if(box.task===handle)dialog.remove();},
        onOpen(){
          if(box.task!==handle)return;
          clearReceipt();
          if(!document.querySelector('[data-prompts-pane="native"]'))ui().openAddress('prompts.html?tab=native');
          document.body.append(dialog);dialog.focus({preventScroll:true});
          box.refreshCopy?.();
          dialog.querySelector('[data-cp-proposal]')?.scrollIntoView({block:'start'});
        },
        async confirmDismiss(){
          if(!box.pendingReview)return true;
          const choice=await ask('丢弃后台的 AI 预设提案？','丢弃后无法恢复这份提案。',[
            ['open','打开查看结果','btn-primary'],['keep','继续保留在后台'],discard]);
          if(box.task!==handle)return false;
          if(choice==='open')handle.restore();
          if(choice==='discard'){forget();return true;}
          return false;
        },
        onCancel(){if(box.task===handle)box.close();},
        onDismiss(){if(box.task===handle)box.close();},
      });
      box.task=handle;hide.disabled=false;
      return handle;
    };
    box.options=options;
    if(stored){
      box.savedText=stored.text;
      box.params=stored.record.params;
      removeBars();
      if(!stored.proposal){rescue(box,stored.record);return;}
    }
    if(kind==='hub'){
      root.TAChatPresetPanel.helpers.savedProposalBar(body,ctx);
      const cards=el('div','cp-ai-cards');
      if(!doc)body.append(info('打开一份预设后即可使用其他工具。'));
      const current=doc && scope(doc);
      const status=current && root.TAChatPresetUIMeta.read(doc,current.character_id).status;
      for(const [key,[title,summary]] of Object.entries(pages)){
        const button=action(key,title,()=>open(ctx,key));
        button.classList.add('cp-ai-card');
        button.replaceChildren(el('strong',null,t(title)),el('small',null,t(summary)));
        button.disabled=key!=='architect' && (!current || key==='organize' && ['invalid','unsupported'].includes(status));
        if(button.disabled && doc)button.append(info(!current?'请先添加作用域。':'分组配置格式有误，已保留原始数据并暂停快捷切换。'));
        cards.append(button);
      }
      body.append(cards);
    }else{
      try{
        if(kind!=='architect' && !scope(doc))body.append(info('请先添加作用域。'));
        else ({architect,organize,diagnose,revise,prescribe,explain_block:explainBlock})[kind](ctx,box,options);
        if(stored)box.restore(stored.proposal,stored.record);
      }catch(error){box.notice(t(error.message));}
    }
    if(!dialog.contains(document.activeElement))dialog.focus({preventScroll:true});
  }

  function targetGuard(box,handle){
    box.signal.throwIfAborted();
    box.refreshCopy?.(false);
    const check=handle.verifyTarget();
    if(!check.ok)throw Error(check.reason || 'chatPreset.stale');
  }
  function copyButton(ctx,box,apply,next,reason){
    const copy=box.button('apply-copy','基于原快照另存为新预设',async()=>{
      box.signal.throwIfAborted();
      if(ctx.targetState().status!=='doc-changed')throw Error('chatPreset.stale');
      await ctx.createCopy(next(),reason);
      box.complete();
    });
    box.refreshCopy=(selection=true)=>{
      copy.hidden=ctx.targetState().status!=='doc-changed';
      if(selection)copy.disabled=apply.disabled;
    };
    return copy;
  }
  function lockReview(ctx,box,view,record,restored,reset){
    const message=info('提案已暂存，刷新后可在对话预设页恢复。');
    const edit=box.button('revise-brief','修改条件重新生成',async()=>{
      if(await ask('修改条件重新生成？','丢弃后无法恢复这份提案。',[keep,discard])!=='discard')return;
      box.signal.throwIfAborted();
      box.forget();box.release();reset();
    });
    const banner=el('div','cp-proposal-banner',message,edit);
    banner.dataset.cpProposalBanner='';
    view.prepend(banner);
    const choices=[...view.querySelectorAll('input[type=checkbox]')];
    if(restored && record.checked?.length===choices.length){
      // Recompute aggregate permissions only once for a large set of toggles.
      choices.forEach((item,i)=>{
        item.checked=record.checked[i];
        item.onchange?.();
      });
      view.dispatchEvent(new Event('change'));
    }
    function update(){
      if(!box.pendingReview || box.signal.aborted)return;
      record.checked=choices.map(item=>item.checked);
      if(record.kind==='architect')record.includePrivateSlot=view.querySelector('[data-cp-field=proposal-private-slot]').checked;
      const saved=persist(box,ctx.doc,record);
      message.textContent=t(saved?'提案已暂存，刷新后可在对话预设页恢复。':'无法暂存当前提案，请在关闭或刷新前保存。');
      box.refreshCopy?.();
    }
    view.addEventListener('change',update);
    if(!restored)update();
    else box.refreshCopy?.();
  }

  function requestPanel(ctx,box,task,kind,fields,project,render,host=box.body){
    const api=root.NIJANModel,output=el('section','stack');
    let profileId=box.options?.profileId ?? '',revision=0;
    function invalidate(event){
      if(box.pendingReview || event?.target?.closest?.('[data-cp-local-only]'))return;
      revision++;output.replaceChildren();box.release?.();
      box.dialog.querySelector('.cp-message').hidden=true;
    }
    // Clear the previous preflight before a picker reports a removed work.
    fields.addEventListener('input',invalidate,true);
    fields.addEventListener('change',invalidate,true);
    const picker=root.TAProfilePicker.create({profileId,onChange:id=>{profileId=id;invalidate();}});
    root.addEventListener('quilvori-credential-status',()=>{revision++;},{signal:box.signal});
    let immediate=!!box.options?.immediate;
    function present(proposal,handle,verify,input,record){
      const view=el('section','stack');
      view.dataset.cpProposal=kind;
      render(view,proposal,verify,input,record);
      output.replaceChildren(view);
      const readOnly=kind==='diagnose' || kind==='explain_block' ||
        proposal.prescriptions?.every(item=>item.action==='toggle_hint');
      if(handle && !readOnly){
        box.pendingReview=true;
        fields.hidden=fields.inert=foot.hidden=true;
        const {doc,identity}=ctx;
        const saved=record ?? {version:1,identity,kind,savedAt:new Date().toISOString(),proposal,
          ...(kind==='architect'?{links:box.links() ?? null,dedicated:!!box.options.dedicated}:
            {presetId:doc.id,presetName:doc.name,scopeId:input.scopeId,sourceFingerprint:ai.documentFingerprint(doc),
              params:targetOptions(kind,input)})};
        lockReview(ctx,box,view,saved,!!record,()=>{
          fields.hidden=fields.inert=false;foot.hidden=fields.dataset.step!=null && fields.dataset.step!=='3';
          output.replaceChildren();invalidate();box.dialog.scrollTop=0;
        });
      }
      box.notice(t(readOnly?'只读建议':proposal.mode==='split'?'请核对拆分后的规则和顺序。':'请核对并勾选要采纳的内容。'));
      if(handle){
        const check=handle.verifyTarget();
        if(!check.ok)box.notice(t(check.reason || 'chatPreset.stale'));
        handle.finish();
      }
      view.scrollIntoView({block:'start'});
    }
    box.restore=(proposal,record)=>{
      const handle=box.start(task);
      present(proposal,handle,()=>targetGuard(box,handle),null,record);
    };
    async function runInspect(){
      if(box.pendingReview)return;
      const now=immediate;immediate=false;
      ctx.guard();invalidate();
      const input=project(),options={signal:box.signal,profileId};
      if(!input)return;
      const recipient=()=>api.effectiveProfileId(task,{profileId,mode:input.mode});
      const budget=api.inspectRequestBudget(task,input,options);
      if(!budget)throw Error('模型配置已失效');
      const initial=revision,connection=api.connectionIdentity(),target=recipient();
      function guard(handle){
        box.signal.throwIfAborted();
        if(handle){
          // Tray verification includes the live library, target and draft.
          targetGuard(box,handle);
        }else{
          if(initial!==revision || connection!==api.connectionIdentity() || recipient()!==target)
            throw Error('chatPreset.stale');
          ctx.guard();
        }
      }
      const preview=el('section','cp-source stack',raw('strong',budget.scope),raw('small',budget.model),
        info('chatPreset.diagnosticBudget',{input:budget.inputTokens,reply:budget.reservedTokens,
          margin:budget.safetyTokens,window:budget.windowTokens}),info(budget.reason));
      preview.dataset.cpBudget=budget.status;
      if(input.prompts?.some(p=>p.truncated) || input.target?.truncated)preview.append(info('长块已截断，摘录仅作线索。'));
      if(budget.uncertainWindow && budget.fits)preview.append(info('可在模型设置中填写上下文窗口，或先缩小范围。'));
      const ready=api.configured(target);
      if(!ready)preview.append(info('请先在设置里连接模型并解锁密钥。'));
      async function dispatch(){
        // The reviewed work is an input, not a target of the proposal.
          if(box.pendingReview)return;
          if((kind==='architect' || Object.hasOwn(parameters,kind)) && readSaved())
            throw Error('请先恢复或丢弃已暂存的提案。');
        guard();box.checkWork?.();box.notice(t('正在生成…'));
        const handle=box.start?.(task);
        try{
          const proposal=await api.runTask(task,input,{...options,signal:handle?.signal ?? box.signal});
          box.signal.throwIfAborted();
          // A detached drawer can display a completed proposal. Only a
          // current target can accept it. Embedded stitch advice stays modal.
          if(!handle)guard();
          present(proposal,handle,()=>guard(handle),input);
        }catch(error){
          handle?.fail();throw error;
        }finally{
          if(handle && box.task===handle)clearReceipt();
        }
      }
      const send=box.button('request-'+kind,kind==='diagnose'?'发送诊断请求':'发送并生成预览',dispatch,true);
      send.disabled=!ready || !budget.fits;
      if(budget.observedOutputCap>0){
        const observedNote=info('chatPreset.observedCapHint',{count:budget.observedOutputCap});
        observedNote.dataset.cpObservedCap=String(budget.observedOutputCap);
        const resetObserved=box.button('reset-observed-cap','重置本会话上限',async()=>{
          guard();
          api.clearObservedOutput(target);
          root.NIJANStudio?.paintConnection?.();
          // The button owns the busy dialog. Recheck directly, with the
          // one-time immediate send already consumed by the first preview.
          await runInspect();
        });
        preview.append(observedNote,row(send,resetObserved));
      }else preview.append(row(send));
      output.append(preview);preview.scrollIntoView({block:'nearest'});
      if(now && !send.disabled)await dispatch();
    }
    const inspect=box.button('inspect-'+kind,kind==='diagnose'?'AI 体检诊断':'预检发送范围',runInspect);
    const foot=el('div','cp-dialog-foot',picker,inspect);
    host.append(fields,foot,output);
    if(immediate || box.options?.inspect)inspect.click();
    return invalidate;
  }

  function diagnose(ctx,box,options){
    const trigger=triggers('diagnose-trigger');
    if(options.trigger)trigger.value=options.trigger;
    const fields=el('section','stack',label('触发场景',trigger),info('只读诊断仅发送有效块正文和其他可见块的目录。'));
    requestPanel(ctx,box,'chat-preset:diagnose','diagnose',fields,()=>ai.projectDiagnose(ctx.doc,{
      scopeId:scope(ctx.doc).character_id,trigger:trigger.value}),
    (view,result,guard)=>view.append(root.TAChatPresetTools.diagnosisReport({...ctx,guard},box,result)));
  }

  function explainBlock(ctx,box,options){
    const {doc}=ctx,current=scope(doc),ops=root.TAChatPresetStitch;
    const rows=doc.prompts.filter(p=>!ops.isMarker(p) && !ops.isSeparator(p) && !has(doc.meta.noSendIdentifiers,p.identifier));
    if(!rows.length){box.body.append(info('没有可解读的公开规则。'));return;}
    const field=menu('explain-id',rows.map(p=>[p.identifier,(p.name || p.identifier)+' · '+p.identifier]),options.id);
    const fields=el('section','stack',label('选择规则',field),info('只发送这一条的正文、位置和相邻标题。'));
    requestPanel(ctx,box,'chat-preset:explain_block','explain_block',fields,
      ()=>ai.projectExplainBlock(doc,{scopeId:current.character_id,identifier:field.value}),
      (view,result)=>{
        for(const [key,title] of [['summary','一句话总结'],['whatItControls','控制什么'],['impactIfDisabled','关掉会怎样']])
          view.append(el('section','cp-source',el('h3',null,t(title)),raw('p',result[key])));
        if(result.tips?.length)view.append(el('section','cp-source',el('h3',null,t('实用建议')),
          el('ul',null,...result.tips.map(tip=>raw('li',tip)))));
      });
  }

  function choice(key,index,name,...details){
    const control=input(key,index,'checkbox');
    control.checked=true;
    const card=el('section','cp-source stack',el('label','check',control,raw('strong',name)),...details);
    return {card,control};
  }
  const indices=items=>items.flatMap(({control},i)=>control.checked?[i]:[]);
  const labels={temperature:'温度',top_k:'Top K',top_p:'Top P',min_p:'Min P',presence_penalty:'存在惩罚',
    frequency_penalty:'频率惩罚',repetition_penalty:'重复惩罚'};
  const positions={
    main:'主提示词',before_world:'世界书之前',after_world:'世界书之后',after_char:'角色性格之后',
    before_history:'聊天记录之前',after_history:'聊天记录之后',at_depth:'深度注入',
  };
  function languageField(architect=false){
    const modes=[['en_strong',t('英文高约束规则 · 输出中文')],['bilingual',t('英文框架 · 中文要点')],['zh_only',t('纯中文规则')]];
    if(!architect)modes.unshift(['',t('沿用原语言')]);
    return menu('rule-language',modes);
  }
  function workPicker(box){
    const choose=(key,rows)=>menu(key,[['',t('不选择')],...rows.map(r=>[r.id,r.name || r.id])]);
    const card=choose('work-card',lib().characters),book=choose('work-book',lib().worldBooks);
    const persona=choose('work-persona',lib().personas);
    const mode=menu('work-mode',[['dedicated',t('作品专配')],['genre_generic',t('同题材通用')]]);
    const description=el('p','help');
    mode.onchange=()=>{description.textContent=t(mode.value==='dedicated'?
      '参考角色卡自带指令，避免冲突，不照抄设定。':'只提取题材和风格特征，隐去原文和专名。');};
    mode.onchange();
    const range=menu('work-range',[['auto',t('自动选取')],['selected',t('手动选条目')]]);
    const rangeField=label('参考条目',range),entries=el('div','cp-sources');
    const selected=(node,rows,changing=false)=>{
      if(node.value==='')return null;
      const item=find(rows,node.value);
      if(!item){
        if(!changing)throw Error('chatPreset.stale');
        node.value='';box.notice(t('chatPreset.stale'));
      }
      return item;
    };
    function list(){
      const source=selected(book,lib().worldBooks,true);
      rangeField.hidden=!source;
      if(!source)range.value='auto';
      entries.hidden=!source || range.value!=='selected';
      entries.replaceChildren();
      if(entries.hidden)return;
      const rows=source.entries ?? [];
      for(const entry of rows){
        const item=input('work-entry',entry.id,'checkbox');
        entries.append(el('label','check',item,raw('span',entry.comment || entry.keys?.join(' · ') || entry.id)));
      }
      if(!rows.length)entries.append(info('还没有条目'));
    }
    range.onchange=list;
    book.onchange=()=>{range.value='auto';list();};
    persona.onchange=()=>selected(persona,lib().personas,true);
    card.onchange=()=>{
      const current=selected(card,lib().characters,true);
      const linked=current?.embeddedBookId ?? current?.source?.embeddedBookId;
      book.value=find(lib().worldBooks,linked)?.id ?? '';
      book.onchange();
    };
    const {cardId,bookId,personaId,dedicated}=box.options;
    card.value=find(lib().characters,cardId)?.id ?? '';
    book.value=find(lib().worldBooks,bookId)?.id ?? '';
    persona.value=find(lib().personas,personaId)?.id ?? '';
    if(dedicated)mode.value='dedicated';
    book.onchange();
    const node=el('details','cp-source cp-work-picker',el('summary',null,t('参考作品（可选）')),
      el('div','stack',label('参考方式',mode),description,group(label('角色卡',card),label('世界书',book)),
        rangeField,entries,label('玩家人设',persona)));
    node.open=!!(card.value || book.value || persona.value);
    function project(query){
      const selectedCard=selected(card,lib().characters),selectedBook=selected(book,lib().worldBooks),
        selectedPersona=selected(persona,lib().personas);
      if(!selectedCard && !selectedBook && !selectedPersona)return {};
      const manual=selectedBook && range.value==='selected';
      const workContext=ai.projectWorkContext({mode:mode.value,card:selectedCard,persona:selectedPersona,
        book:manual?selectedBook:root.TAReferenceScope.referenceBook(selectedBook,query),
        bookEntryIds:manual?[...entries.querySelectorAll('input:checked')].map(n=>n.value):undefined});
      const links={};
      if(selectedCard)links.characterIds=[selectedCard.id];
      if(selectedBook)links.worldBookIds=[selectedBook.id];
      if(selectedPersona)links.personaIds=[selectedPersona.id];
      return {workContext,links};
    }
    let links;
    return {node,links:()=>links,options(query){
      const receipt=project(query);
      links=receipt.workContext?.mode==='dedicated'?receipt.links:null;
      // Never silently send new source text after a reviewed preflight.
      box.checkWork=()=>{
        if(!root.TAStore.sameValue(receipt,project(query)))throw Error('chatPreset.stale');
      };
      return receipt.workContext?{workContext:receipt.workContext}:{};
    }};
  }
  function writingOptions(box){
    const refs=workPicker(box),language=languageField();
    return {
      fields:[label('规则语言',language),refs.node],
      options:query=>({...refs.options(query),...(language.value?{ruleLanguage:language.value}:{})}),
    };
  }
  function chips(key,choices,initial,plural=false){
    const node=el('div','cp-chips');
    for(const [value,title] of choices){
      const field=input(key,value,plural?'checkbox':'radio');
      field.name=key;field.checked=initial===value;
      node.append(el('label',null,field,el('span',null,t(title))));
    }
    return {node,value:()=>node.querySelector('input:checked')?.value,values:()=>[...node.querySelectorAll('input:checked')].map(f=>f.value)};
  }
  function suggestions(key,titles,target){
    const items=el('div','cp-pills');
    for(const title of titles){
      const button=action(key,title,()=>{
        target.value=t(title);target.dispatchEvent(new Event('input',{bubbles:true}));
      });
      button.setAttribute('aria-pressed','false');items.append(button);
    }
    target.addEventListener('input',()=>{
      for(const button of items.children)button.setAttribute('aria-pressed',String(button.textContent===target.value));
    });
    return items;
  }
  function architect(ctx,box){
    const controls={};
    function field(key,title,max,lines=0){
      const node=input('brief-'+key,'',lines?'textarea':'text');
      node.maxLength=max;
      if(lines)node.rows=lines;
      controls[key]=node;
      return label(title,node);
    }
    const tier=menu('detail-level',[['concise',t('精简骨架')],['standard',t('标准骨架')],['detailed',t('详细骨架')]],'standard');
    const refs=workPicker(box),language=languageField(true);
    const genre=field('genre','题材（必填）',300),pov=field('pov','叙述视角',200);
    controls.genre.required=true;
    const family=chips('target-model-family',[['claude','Claude'],['gemini','Gemini'],['deepseek','DeepSeek'],
      ['openai','OpenAI'],['local','本地模型'],['general','通用']],'general');
    const problems=chips('pain-point',[
      ['impersonation','替玩家说话或行动'],['cliche','套话反复出现'],['ooc','人设跑偏'],['omniscience','角色无所不知'],
      ['summary_ending','结尾爱总结'],['repetition','复读上文'],['wall_of_text','段落太长'],
      ['translationese','翻译腔'],['pacing_slow','节奏拖沓'],['format_drift','格式或状态栏漂移'],
    ],null,true);
    const length=chips('length-feel',[['short','简短'],['medium','适中'],['long','详细展开'],['adaptive','随情节调整']],'adaptive');
    const slot=check('private-slot','前置空白自留槽位（默认仅本地保留）',false,()=>{});
    slot.dataset.cpLocalOnly='';
    box.links=refs.links;
    const titles=['题材与参考','常见问题','视角与篇幅'];
    const steps=[
      el('section','stack',el('h3',null,t('想写什么题材？')),
        suggestions('genre-chip',['现代日常','奇幻古风','细腻情感','悬疑推理','科幻机甲','轻快网文'],controls.genre),
        genre,el('h3',null,t('主力模型')),family.node,refs.node),
      el('section','stack',el('h3',null,t('最想避免哪些问题？')),info('可多选，也可以跳过。'),problems.node),
      el('section','stack',el('h3',null,t('叙述视角')),
        suggestions('pov-chip',['第三人称限知','第二人称沉浸','第一人称贴身'],controls.pov),
        el('h3',null,t('回复篇幅')),length.node,group(label('规则语言',language),label('详细程度',tier)),
        field('freeNote','还有什么要求？（可选）',2000,3),slot,
        el('details','cp-source',el('summary',null,t('高级项')),field('name','预设名称',120),
          field('tone','叙述基调',300),pov,field('pacing','叙事节奏',300),field('rules','希望遵守的写作规则',4000,4))),
    ];
    const progress=el('ol','cp-progress',...titles.map((title,i)=>el('li',null,el('b',null,String(i+1)),t(title))));
    const back=action('wizard-back','上一步',()=>show(step-1)),forward=action('wizard-next','下一步',()=>show(step+1),true);
    const fields=el('section','cp-wizard stack',progress,...steps,row(back,forward));
    let step=0;
    function show(index){
      if(box.pendingReview)return;
      if(index>0 && !controls.genre.value.trim()){
        box.notice(t('请先选择或填写题材。'));controls.genre.focus();return;
      }
      step=index;
      fields.dataset.step=String(step+1);
      steps.forEach((section,i)=>{
        section.hidden=i!==step;
        progress.children[i].setAttribute('aria-current',i===step?'step':'false');
      });
      back.hidden=!step;forward.hidden=step===2;
      fields.nextElementSibling.hidden=step!==2;
      invalidate();box.dialog.scrollTop=0;
    }
    function project(){
      if(step!==2 || !controls.genre.value.trim())throw Error('请先选择或填写题材。');
      const brief={detailLevel:tier.value,targetModelFamily:family.value(),lengthFeel:length.value(),ruleLanguage:language.value};
      const points=problems.values();
      if(points.length)brief.painPoints=points;
      for(const [key,node] of Object.entries(controls))if(node.value.trim())brief[key]=node.value;
      return ai.projectArchitect(brief,refs.options(brief.genre));
    }
    const invalidate=requestPanel(ctx,box,'chat-preset:architect','architect',fields,project,(view,proposal,guard,input,record)=>{
      const initial=slot.querySelector('input');
      if(record)initial.checked=record.includePrivateSlot;
      const slotChoice=check('proposal-private-slot','前置空白自留槽位（默认仅本地保留）',initial.checked,
        on=>{initial.checked=on;});
      slotChoice.dataset.cpLocalOnly='';
      initial.onchange=()=>{
        const control=slotChoice.querySelector('input');
        control.checked=initial.checked;
        control.dispatchEvent(new Event('change',{bubbles:true}));
      };
      view.append(raw('h3',proposal.name),raw('p',proposal.summary),info('系统会自动加入八个占位块。'));
      const blocks=proposal.blocks.map((block,i)=>{
        const meta=row(badge(roleText(block.role),'soft'),badge(t(positions[block.placement]),'soft'));
        if(block.depth!=null)meta.append(badge(t('chatPreset.architectDepth',{depth:block.depth,order:block.order}),'soft'));
        if(!block.enabled)meta.append(badge(t('默认关闭'),'warn'));
        for(const trigger of block.triggers)meta.append(badge(t(triggerChoices.find(([key])=>key===trigger)[1]),'soft'));
        const item=choice('architect-block',i,block.name,meta,raw('pre',block.content));
        view.append(item.card);return item;
      });
      let applySamplingHint=false;
      const hint=proposal.samplingHint;
      if(hint){
        const settings=el('section','cp-source stack');
        const parameters=Object.entries(hint).filter(([key])=>key!=='note');
        if(parameters.length)settings.append(check('apply-sampling','采用采样建议',false,on=>{applySamplingHint=on;}),
          row(...parameters.map(([key,value])=>badge(t(labels[key])+' · '+value,'soft',true))));
        if(hint.note)settings.append(raw('p',hint.note));
        if(settings.childElementCount)view.append(settings);
      }
      view.append(slotChoice);
      const links=record?record.links:refs.links(),link=check('link-works','自动记录关联作品',!!box.options.dedicated,()=>{});
      if(links)view.append(link);
      const save=asTemplate=>async()=>{
        guard();
        const next=ai.buildArchitectPreset(proposal,{selectedIndices:indices(blocks),
          includePrivateSlot:slot.querySelector('input').checked,applySamplingHint});
        if(asTemplate){
          next.meta.isTemplate=true;
          if(root.TAChatPresets.safeLocalText(proposal.summary))
            next.meta.templateSummary=proposal.summary.slice(0,400).replace(/[\ud800-\udbff]$/,'');
        }
        if(links && link.querySelector('input').checked){
          const live={};
          for(const [key,rows] of [['characterIds',lib().characters],['worldBookIds',lib().worldBooks],['personaIds',lib().personas]]){
            const ids=links[key]?.filter(id=>find(rows,id));
            if(ids?.length)live[key]=ids;
          }
          if(Object.keys(live).length)next.meta.linkedWorks=live;
        }
        await ctx.create(next,'AI 搭骨架');box.complete();
      };
      const create=box.button('apply-architect','另存为新预设',save(false),true);
      const pin=box.button('pin-architect','存为我的母版',save(true));
      view.addEventListener('change',()=>{create.disabled=pin.disabled=!indices(blocks).length;});
      view.append(el('div','cp-dialog-foot',create,pin));
    });
    show(0);controls.genre.focus();
  }

  function organize(ctx,box){
    const doc=ctx.doc,scopeId=scope(doc).character_id;
    const instruction=input('organize-instruction',box.params?.instruction ?? '','textarea');
    instruction.rows=3;instruction.maxLength=2000;
    const fields=el('section','stack',info('只发送当前作用域的可见目录、短摘录和快捷配置，不改正文与顺序。'),
      label('整理偏好（可选）',instruction));
    const names=ids=>ids.map(id=>{
      const name=prompt(doc,id)?.name;
      return name?name+' · '+id:String(id);
    }).join(' / ');
    const titles={groups:'分组',presets:'档位',toggleableIdentifiers:'允许切换的规则'};
    function project(){
      try{return ai.projectOrganizeUI(doc,{scopeId,instruction:instruction.value});}
      catch(error){
        // The dangling-reference message already points to the configuration dialog.
        if(!['chatPreset.fixedBlock','chatPreset.notAllowed','chatPreset.exclusiveConflict'].includes(error.code))throw error;
        box.notice(t('chatPreset.repairShortcuts',{settings:t('分组与档位配置'),reason:t(error.code)}));
      }
    }
    requestPanel(ctx,box,'chat-preset:reconcile','organize',fields,project,(view,proposal,guard)=>{
      if(proposal.summary)view.append(raw('p',proposal.summary));
      for(const {section,index,reason} of proposal.omitted ?? []){
        const note=info('chatPreset.omittedShortcut',{section:t(titles[section]),number:index+1,
          reason:t(reason==='locked'?'已锁定':'引用超出可见范围')});
        note.dataset.cpOmitted=String(index);view.append(note);
      }
      view.append(info('勾选的规则会移入对应分组。仅更新发给模型的同名档位，隐藏的分组和档位保持不变。'),
        info('采纳档位时，请一并勾选该档位需要的切换权限。'));
      const choices=(key,make)=>{
        const items=proposal[key].map(make);
        if(items.length)view.append(el('h3',null,t(titles[key])),...items.map(item=>item.card));
        return items;
      };
      const groups=choices('groups',(g,i)=>choice('organize-group',i,g.name,
        row(g.exclusive?badge(t('互斥'),'warn'):null,raw('span',names(g.members)))));
      const presets=choices('presets',(p,i)=>choice('organize-preset',i,p.name,
        p.enable.length?row(badge(t('启用'),'ok'),raw('span',names(p.enable))):null,
        p.disable.length?row(badge(t('禁用'),'soft'),raw('span',names(p.disable))):null));
      const toggles=choices('toggleableIdentifiers',(id,i)=>choice('organize-toggle',i,names([id])));
      const selection=()=>({proposal,groupIndices:indices(groups),presetIndices:indices(presets),toggleIndices:indices(toggles)});
      const summary=el('p','help');summary.setAttribute('role','status');
      const next=()=>ai.applyOrganizeUI(doc,scopeId,selection());
      const apply=box.button('apply-organize','确认应用分组与档位',async()=>{
        guard();await ctx.commit(next(),'AI 整理分组与档位');box.complete();
      },true);
      const previous=root.TAChatPresetUIMeta.read(doc,scopeId).scope;
      function update(){
        const {groupIndices,presetIndices,toggleIndices}=selection();
        apply.disabled=!groupIndices.length && !presetIndices.length && !toggleIndices.length;
        if(apply.disabled){summary.textContent=t('chatPreset.selectProposal');return;}
        try{
          const next=ai.applyOrganizeUI(doc,scopeId,selection());
          const after=root.TAChatPresetUIMeta.read(next,scopeId).scope;
          summary.textContent=Object.entries(titles).map(([key,title])=>
            t(title)+' '+(previous?.[key].length ?? 0)+' → '+after[key].length).join(' · ');
        }catch(error){
          summary.textContent=t(error.message);apply.disabled=true;
        }
      }
      view.append(el('div','cp-dialog-foot',summary,apply,copyButton(ctx,box,apply,next,'AI 整理分组与档位')));
      view.addEventListener('change',update);update();
    });
  }
  const revisionHelp={
    slim:'删去重复内容，保留条件和例外。',
    positive:'把禁止做的事改写成具体的行动指引。',
    sharpen:'用可观察的行为替换空泛要求。',
    adapt_style:'按目标文风或题材调整措辞和节奏。',
    split:'选择当前序列中的一条非空规则，按职责拆成多条。',
    custom:'按你填写的要求修改所选规则。',
  };
  function revise(ctx,box,options){
    const {doc}=ctx,current=scope(doc),writing=writingOptions(box);
    if(!current){box.body.append(info('请先添加作用域。'));return;}
    const scopeId=current.character_id,ops=root.TAChatPresetStitch,bound=root.TAChatPresetUIMeta.controls(doc,scopeId);
    const mode=menu('revise-mode',Object.entries(ai.reviseModes).map(([key,value])=>[key,t(value)]),box.params?.mode ?? 'custom');
    const help=el('p','help'),instruction=input('instruction',box.params?.instruction ?? '','textarea'),style=input('style-target',box.params?.styleTarget ?? '');
    instruction.rows=3;instruction.maxLength=2000;style.maxLength=500;
    const brief=label('修改要求',instruction),styleField=label('目标文风或题材',style);
    const list=el('div','cp-sources'),search=input('revise-search','','search'),amount=badge('','soft');
    search.placeholder=t('搜索规则名或标识');search.setAttribute('aria-label',search.placeholder);
    amount.setAttribute('role','status');help.setAttribute('role','status');
    const rows=doc.prompts.map(p=>{
      const id=p.identifier,field=input('revise-id',id,'checkbox');
      const title=(ops.isMarker(p)?markerName(p):p.name || String(id))+' · '+id;
      field.checked=box.params?has(box.params.selectedIdentifiers,id):core.sameId(id,options.id);
      const reasons=[ops.isMarker(p) && '系统占位块',ops.isSeparator(p) && '分隔条',
        has(doc.meta.lockedIdentifiers,id) && '已锁定',has(doc.meta.noSendIdentifiers,id) && '仅本地保留'].filter(Boolean);
      const splitReason=!bound.resolve(id)?'未编入此作用域':!ai.canSplitRole(p.role)?'chatPreset.splitRole':
        !p.content?.trim()?'空白规则不可拆分':'';
      const note=splitReason && !reasons.length?badge(t(splitReason),'soft'):null;
      const item=el('label','check',field,raw('span',title),note,
        ...reasons.map(key=>badge(t(key),key==='仅本地保留'?'danger':key==='已锁定'?'warn':'soft')));
      list.append(item);field.onchange=filter;
      return {id,field,item,note,disabled:!!reasons.length,on:bound.enabled(id),match:[title,p.name].join(' ').toLocaleLowerCase()};
    });
    const empty=info('没有匹配的规则');list.append(empty);
    const chosen=()=>rows.filter(r=>r.field.checked && !r.field.disabled).map(r=>r.id);
    let enabled=false,selectable=false;
    function filter(){
      const query=search.value.trim().toLocaleLowerCase();
      for(const r of rows)r.item.hidden=!r.match.includes(query) || enabled && !r.on || selectable && r.field.disabled;
      empty.hidden=rows.some(r=>!r.item.hidden);
      amount.textContent=t('chatPreset.chosen',{count:chosen().length});
    }
    function updateMode(){
      const single=mode.value==='split';
      help.textContent=t(revisionHelp[mode.value]);
      styleField.hidden=mode.value!=='adapt_style';
      instruction.required=mode.value==='custom';
      brief.firstElementChild.textContent=t(instruction.required?'修改要求（必填）':'补充说明（可选）');
      let kept=false;
      for(const r of rows){
        r.field.disabled=r.disabled || single && !!r.note;
        if(r.note)r.note.hidden=!single;
        if(r.field.disabled || single && kept)r.field.checked=false;
        kept ||= r.field.checked;
        r.field.type=single?'radio':'checkbox';
        r.field.name='revise-id';
      }
      filter();
    }
    search.oninput=filter;mode.onchange=updateMode;updateMode();
    const filters=row(check('revise-enabled','仅看已启用',false,on=>{enabled=on;filter();}),
      check('revise-selectable','仅看可选',false,on=>{selectable=on;filter();}),amount);
    search.dataset.cpLocalOnly=filters.dataset.cpLocalOnly='';
    const fields=el('section','stack',label('改稿方式',mode),help,
      info('只发送勾选块的全文、公开目录的短摘录和当前顺序。'),search,filters,list,styleField,brief,...writing.fields);
    function project(){
      const selectedIdentifiers=chosen();
      if(!selectedIdentifiers.length)throw Error('请先勾选要改的规则。');
      if(mode.value==='custom' && !instruction.value.trim())throw Error('请填写修改要求。');
      if(mode.value==='adapt_style' && !style.value.trim() && !instruction.value.trim())
        throw Error('请填写目标文风、题材或补充说明。');
      return ai.projectRevise(doc,{scopeId,mode:mode.value,selectedIdentifiers,instruction:instruction.value,
        ...writing.options(instruction.value),...(mode.value==='adapt_style'?{styleTarget:style.value}:{})});
    }
    requestPanel(ctx,box,'chat-preset:revise','revise',fields,project,(view,proposal,guard)=>{
      if(proposal.summary)view.append(raw('p',proposal.summary));
      const review={doc,scopeId,view,proposal};
      const apply=box.button('apply-revise',proposal.mode==='split'?'确认拆分':'确认改稿',async()=>{
        guard();await ctx.commit(next(),'AI 局部改稿');box.complete();
      },true);
      const next=proposal.mode==='split'?splitPreview(review):rewritePreview(review,apply);
      view.append(el('div','cp-dialog-foot',apply,copyButton(ctx,box,apply,next,'AI 局部改稿')));
    });
  }

  function rewritePreview({doc,scopeId,view,proposal},apply){
    for(const {index,reason} of proposal.omitted ?? []){
      const message=info('chatPreset.omittedRevision',{number:index+1,reason:t(reason==='locked'?'已锁定':'引用超出可见范围')});
      message.dataset.cpOmitted=String(index);view.append(message);
    }
    const percent=n=>n===null?'—':(n>0?'+':'')+n+'%';
    const sizes=ai.summarizeReviseChanges(doc,proposal);
    const items=proposal.changes.map(({identifier,content,rationale},i)=>{
      const p=prompt(doc,identifier),{before,after,charChangePercent,tokenChangePercent,scopeIds}=sizes[i];
      const size=info('chatPreset.reviseSize',{from:before.chars,to:after.chars,delta:percent(charChangePercent),
        oldTokens:before.tokens,newTokens:after.tokens,tokenDelta:percent(tokenChangePercent)});
      size.dataset.cpSize=String(i);
      const item=choice('revise-change',i,p.name || String(identifier),size);
      if(scopeIds.length)item.card.append(info('覆盖共享块会影响引用它的所有作用域。'),
        root.TAChatPresetTools.impact(identifier,scopeIds));
      if(rationale)item.card.append(raw('p',rationale));
      item.card.append(diff(p.content ?? '',content));view.append(item.card);
      return item;
    });
    view.addEventListener('change',()=>{apply.disabled=!indices(items).length;});
    return ()=>ai.applyRevise(doc,scopeId,{proposal,changeIndices:indices(items)}).next;
  }

  function splitPreview({doc,scopeId,view,proposal}){
    const preview=ai.applyReviseSplit(doc,scopeId,{proposal});
    if(preview.otherScopes.length){
      const note=info('chatPreset.sharedSplit',{scopes:preview.otherScopes.map(scopeLabel).join(' · ')});
      note.dataset.cpSharedSplit='';view.append(note);
    }
    const original=prompt(doc,proposal.target);
    view.append(el('details','cp-source',raw('summary',original.name || String(original.identifier)),raw('pre',original.content)));
    proposal.parts.forEach(({name,role,content,rationale},i)=>{
      const size=root.TAContext.estimate(content);
      const card=el('section','cp-source stack',row(raw('strong',(i+1)+'. '+name),badge(roleText(role),'soft')),
        info('chatPreset.splitSize',size),raw('pre',content));
      card.dataset.cpPart=String(i);
      if(rationale)card.append(raw('p',rationale));
      view.append(card);
    });
    const reviewed=root.TAChatPresetTools.reviewReferences(preview.next,view,scopeId);
    return ()=>reviewed(ai.applyReviseSplit(doc,scopeId,{proposal}).next);
  }

  const triggers=key=>menu(key,triggerChoices.map(([value,title])=>[value,t(title)]),'normal');
  function where(doc,item){
    const position=item.placement ?? item.anchor;
    if(position==='at_depth')return t('chatPreset.architectDepth',{depth:item.depth,order:item.order});
    const p=prompt(doc,item.anchorId);
    return t(position==='before'?'插在之前':'插在之后')+' · '+(p?.name || item.anchorId)+' · '+item.anchorId;
  }
  function adviceHeader(view,proposal){
    if(proposal.summary)view.append(raw('p',proposal.summary));
    for(const {index,reason,section} of proposal.omitted ?? []){
      const note=info('chatPreset.omittedShortcut',{section:t(section==='conflicts'?'冲突提示':section?'落位建议':'处方'),
        number:index+1,reason:t(reason==='locked'?'已锁定':'引用超出可见范围')});
      note.dataset.cpOmitted=String(index);view.append(note);
    }
  }
  function prescribe(ctx,box){
    const {doc}=ctx,writing=writingOptions(box);
    const current=box.options.scopeId==null?scope(doc):root.TAChatPresetStitch.scopeOf(doc,box.options.scopeId);
    if(!current){box.body.append(info('请先添加作用域。'));return;}
    const scopeId=current.character_id,ops=root.TAChatPresetStitch;
    const symptoms=Object.entries(ai.symptoms).map(([value,title])=>{
      const field=input('symptom',value,'checkbox');
      field.checked=!!box.params?.symptoms?.includes(value);
      return {field,item:el('label','check',field,el('span',null,t(title)))};
    });
    const instruction=input('prescribe-instruction','','textarea'),trigger=triggers('prescribe-trigger');
    instruction.rows=2;instruction.maxLength=2000;
    if(box.params){
      instruction.value=box.params.instruction;
      trigger.value=box.params.trigger;
    }
    const choices=doc.prompts.filter(p=>!has(doc.meta.noSendIdentifiers,p.identifier) && !ops.isMarker(p) && !ops.isSeparator(p))
      .map(p=>{
        const field=input('prescribe-id',p.identifier,'checkbox');
        field.checked=has(box.params?.selectedIdentifiers ?? [],p.identifier);
        return {field,id:p.identifier,item:el('label','check',field,raw('span',(p.name || p.identifier)+' · '+p.identifier))};
      });
    const samples=[],list=el('div','stack'),hits=el('div','cp-actions');
    hits.dataset.cpRadar='';hits.setAttribute('role','status');
    const texts=()=>samples.map(node=>node.value).filter(s=>s.trim());
    function scan(){
      const {counts,total}=root.TAClicheRadar.scanMany(texts());
      hits.replaceChildren(badge(t('chatPreset.localHits',{count:total}),'soft'),
        ...counts.map(item=>badge(item.term+' × '+item.count,'warn',true)));
      return counts.map(({term,count,category})=>({term,count,category}));
    }
    function sample(){
      const area=input('chat-sample','','textarea');area.rows=3;area.maxLength=4000;area.oninput=scan;
      samples.push(area);list.append(el('label','field',el('span','field-label',
        t('chatPreset.sampleNumber',{number:samples.length})),area));
      more.hidden=samples.length===4;
    }
    const more=action('add-sample','再加一段样本',sample);
    if(box.params?.chatSamples?.length){
      for(const text of box.params.chatSamples){sample();samples.at(-1).value=text;}
    }else sample();
    if(box.options.sample)samples[0].value=box.options.sample.slice(0,4000).replace(/[\ud800-\udbff]$/,'');
    scan();
    const fields=el('section','stack',badge(scopeLabel(scopeId),'soft',true),info('选择症状或说明问题，确认前不会改动预设。'),
      el('div','cp-grid cp-source',...symptoms.map(s=>s.item)),label('补充说明（可选）',instruction),
      label('触发场景',trigger),el('details','cp-source',el('summary',null,t('重点关注的规则（可选）')),
        el('div','cp-sources',...choices.map(c=>c.item))),
      info('发送生效和重点关注的规则、其余公开规则的摘录，以及你在下方粘贴的样本和命中统计。'),
      list,row(more,hits),...writing.fields);
    function project(){
      const issues=symptoms.filter(s=>s.field.checked).map(s=>s.field.value);
      if(!issues.length && !instruction.value.trim())throw Error('请先选择症状或填写问题。');
      return ai.projectPrescribe(doc,{scopeId,symptoms:issues,instruction:instruction.value,trigger:trigger.value,
        ...writing.options(instruction.value),selectedIdentifiers:choices.filter(c=>c.field.checked).map(c=>c.id),chatSamples:texts(),clicheHits:scan()});
    }
    requestPanel(ctx,box,'chat-preset:prescribe','prescribe',fields,project,(view,proposal,guard)=>{
      adviceHeader(view,proposal);
      const writable=[];
      proposal.prescriptions.forEach((item,i)=>{
        const {target,evidence,evidenceStatus,action}=item,verified=evidenceStatus==='observed';
        const meta=row(badge(t(verified?'已核对原文':'待核实'),verified?'ok':'warn'));
        const details=[meta,raw('p',item.reason)];
        if(evidence)details.push(raw('pre',evidence));
        if(action==='toggle_hint'){
          const locate=box.button('locate-prescription','定位到编辑器',()=>{
            guard();
            if(box.pendingReview)box.task.minimize();else box.close();
            ctx.locate(target);
          });
          locate.dataset.cpTarget=String(target);
          const card=el('article','cp-source stack',row(badge(t('只读建议'),'soft'),raw('strong',item.title)),...details,
            row(badge(t(item.suggestedEnabled?'建议启用':'建议关闭'),'warn'),
              raw('strong',(prompt(doc,target).name || target)+' · '+target),locate));
          card.dataset.cpHint=String(i);view.append(card);return;
        }
        const {card,control}=choice('prescription',i,item.title,...details);
        writable.push({control,i});
        if(action==='edit'){
          const p=prompt(doc,target);
          meta.append(raw('strong',(p.name || target)+' · '+target));
          const affected=ops.referencingScopes(target,doc).filter(id=>!root.TAChatPresets.sameId(id,scopeId));
          if(affected.length)card.append(info('覆盖共享块会影响引用它的所有作用域。'),root.TAChatPresetTools.impact(target,affected));
          card.append(diff(p.content ?? '',item.content));
        }else if(action==='add'){
          meta.append(badge(t('新增规则'),'ok'),badge(roleText(item.role),'soft'),raw('strong',item.name));
          if(!item.enabled)meta.append(badge(t('默认关闭'),'warn'));
          for(const key of item.triggers)meta.append(badge(t(triggerChoices.find(row=>row[0]===key)[1]),'soft'));
          card.append(raw('small',where(doc,item)),raw('pre',item.content));
        }else{
          control.checked=false;meta.append(badge(t('采用采样建议'),'soft'));
          for(const [key,value] of Object.entries(item.samplingHint)){
            if(key==='note')card.append(raw('p',value));
            else card.append(row(badge(t(labels[key]),'soft'),raw('span',(doc.rawParams[key] ?? '—')+' → '+value)));
          }
        }
        view.append(card);
      });
      const checked=()=>writable.filter(item=>item.control.checked).map(item=>item.i);
      const next=()=>ai.applyPrescribe(doc,scopeId,{proposal,indices:checked()}).next;
      const save=box.button('apply-prescribe','采纳所选处方',async()=>{
        guard();await ctx.commit(next(),'AI 症状处方',scopeId);box.complete();
      },true);
      const update=()=>{save.disabled=!checked().length;};
      view.addEventListener('change',update);update();
      const copy=writable.length?copyButton(ctx,box,save,next,'AI 症状处方'):null;
      view.append(el('div','cp-dialog-foot',save,copy));
    });
  }

  function advise(ctx,box,host,blocks,scopeId){
    const {doc}=ctx,instruction=input('advisor-instruction','','textarea'),tools=root.TAChatPresetTools;
    instruction.rows=2;instruction.maxLength=2000;
    const fields=el('section','cp-source stack',row(el('strong',null,t('AI 缝合顾问')),badge(scopeLabel(scopeId),'soft',true)),
      info('只建议位置，不改源块正文。发送选中块、目标顺序和公开目录摘录。'),
      label('补充说明（可选）',instruction));
    const project=()=>ai.projectStitchAdvisor(doc,blocks,{scopeId,instruction:instruction.value});
    return requestPanel(ctx,box,'chat-preset:reconcile','advisor',fields,project,(view,proposal,guard)=>{
      adviceHeader(view,proposal);
      const source=i=>blocks[i].source+' · '+(blocks[i].prompt.name || blocks[i].prompt.identifier)+' · #'+(i+1);
      for(const conflict of proposal.conflicts){
        const level={high:'高优先级',medium:'中优先级',low:'低优先级',info:'信息提示'}[conflict.severity];
        view.append(el('article','cp-source stack',row(badge(t(level),'warn'),raw('strong',source(conflict.candidateIndex)),
          raw('span',conflict.targetIdentifiers.join(' / '))),raw('p',conflict.detail),raw('p',conflict.suggestion)));
      }
      const items=proposal.placements.map((item,i)=>{
        const {candidateIndex,conflictPolicy,rationale}=item;
        const policy=menu('advisor-policy',[['rename',t('重名时生成新 ID')],['overwrite',t('覆盖同 ID 的共享块')]],'rename');
        const entry=choice('advisor-placement',i,source(candidateIndex),raw('small',where(doc,item)),
          rationale?raw('p',rationale):null,el('details','cp-source',el('summary',null,t('查看原文')),
            raw('pre',blocks[candidateIndex].prompt.content || '')),label('冲突处理',policy));
        if(conflictPolicy==='overwrite')entry.card.append(info('模型建议覆盖。默认保留原块，请自行选择。'));
        view.append(entry.card);return {...entry,policy};
      });
      const summary=el('section','stack'),plan=()=>ai.applyStitchAdvisor(doc,scopeId,{proposal,indices:indices(items),
        policyOverrides:items.map(item=>item.policy.value)});
      let reviewed;
      const save=box.button('apply-advisor','确认缝合',async()=>{
        guard();const next=reviewed(plan().next);
        await ctx.commit(next,'AI 缝合顾问',scopeId);box.close();
      },true);
      function update(){
        summary.replaceChildren();save.disabled=true;
        if(!items.some(item=>item.control.checked))return;
        try{
          const preview=plan();
          for(const c of preview.changes)summary.append(el('details','cp-source',
            el('summary',null,t(c.before?'覆盖现有块':'新增规则')+' · ',raw('strong',c.id)),diff(c.before,c.after)));
          if(preview.changes.some(c=>c.before))summary.append(info('覆盖共享块会影响引用它的所有作用域。'));
          for(const change of preview.crossScopeImpacts)summary.append(tools.impact(change.id,change.scopeIds));
          reviewed=tools.reviewReferences(preview.next,summary);save.disabled=false;
        }catch(error){summary.append(info(error.message));}
      }
      for(const item of items)item.control.onchange=item.policy.onchange=update;
      view.append(summary,el('div','cp-dialog-foot',save));update();
    },host);
  }

  const sides=['a','b'],sideTitle=key=>t(key==='a'?'A · 改前稿':'B · 改后稿');
  function highlight(pre,change,key){
    pre.replaceChildren(change.prefix);
    if(change.changed)pre.append(raw('mark',key==='a'?change.removed:change.added),change.suffix);
  }
  function localComparison(host,result){
    const {a,b,tokenDelta,lore,context,samplingDiff}=result;
    const total=badge(t('ab.tokens',{a:a.totalTokens,b:b.totalTokens,delta:tokenDelta>0?'+'+tokenDelta:tokenDelta}),'soft');
    total.dataset.abDelta=String(tokenDelta);
    host.replaceChildren(row(total,badge(a.protocol,'soft',true)));
    for(const side of sides)if(result[side].overLimit)host.append(row(badge(sideTitle(side),'warn'),
      info('assembler.over',{n:result[side].totalTokens-result[side].contextWindow})));
    const columns=sides.map(key=>{
      const body=raw('pre','');body.dataset.abMessages=key;highlight(body,context,key);
      return el('div',null,el('strong',null,sideTitle(key)),body);
    });
    const settings=el('details','cp-source',el('summary',null,t('采样参数与协议生效差异')));
    settings.dataset.abSampling='';
    for(const item of samplingDiff){
      const line=el('section','cp-sampling-pair',raw('strong',item.key));
      line.dataset.abParam=item.key;
      if(item.changed){line.dataset.abChanged='';settings.open=true;}
      for(const key of sides){
        const param=item[key];
        const value=param?String(param.savedValue)+' · '+t(param.reasonKey)+
          (param.wireValue==null?'':' · '+param.wireField+' = '+param.wireValue):'—';
        line.append(raw('span',key.toUpperCase()+' · '+value));
      }
      settings.append(line);
    }
    const matches=el('section','cp-source stack');
    for(const [key,title] of [['added','B 新增命中'],['removed','B 取消命中'],['kept','两稿共有命中'],
      ['skippedA','A 跳过'],['skippedB','B 跳过']]){
      const hits=lore[key],line=el('details',null,el('summary',null,t(title)+' · '+hits.length));
      line.dataset.abLore=key;
      if(hits.length)line.append(raw('pre',hits.map(hit=>hit.name+' · '+hit.id).join('\n')));
      matches.append(line);
    }
    host.append(el('section','cp-source stack',el('strong',null,t(context.changed?'上下文差异':'两稿上下文一致')),
      group(...columns)),group(matches,settings));
  }

  function replyComparison(host){
    const outputs={},usage={},radar={},status=el('section','cp-source stack');
    status.dataset.abStatus='';
    host.replaceChildren(group(...sides.map(key=>{
      const pre=outputs[key]=raw('pre',''),stats=usage[key]=el('small'),hits=radar[key]=row();
      pre.dataset.abReply=stats.dataset.abUsage=hits.dataset.abRadar=key;
      return el('article','cp-source stack',el('strong',null,sideTitle(key)),pre,stats,hits);
    })),status);
    function write(key,text,record){
      outputs[key].textContent=text;
      if(!record)return;
      const stats=record.usageStats ?? {};
      const lines=['inputTokens','outputTokens','cachedInputTokens','cacheWriteTokens']
        .filter(name=>Number.isFinite(stats[name])).map(name=>t('model.'+name,{count:stats[name]}));
      if(!lines.length)lines.push(t('未回报用量'));
      if(record.transportNote)lines.push(record.transportNote);
      usage[key].textContent=lines.join(' · ');
    }
    function finish(result,reply){
      const compared=root.TAAbPlaytest.compareTurns(result.a.statusInput,result.b.statusInput,reply.a,reply.b);
      for(const key of sides){
        highlight(outputs[key],compared.text,key);
        const report=root.TAClicheRadar.scan(reply[key]);
        radar[key].append(badge(t('chatPreset.localHits',{count:report.total}),'soft'),
          ...report.counts.map(item=>badge(item.term+' × '+item.count,'warn',true)));
      }
      status.append(el('strong',null,t('状态栏对比')));
      if(!compared.status){status.append(info('两稿均未识别到状态栏。'));return;}
      for(const field of compared.status.fields){
        const value=key=>[field[key] ?? '—',key==='a'?field.stageA:field.stageB].filter(x=>x!=null).join(' · ');
        const line=row(badge(field.key,field.changed?'warn':'soft',true),raw('span','A · '+value('a')+' → B · '+value('b')));
        line.dataset.abField=field.key;status.append(line);
      }
      for(const key of sides)status.append(row(badge(sideTitle(key),'soft'),
        info('chatPreset.statusWarnings',{count:compared.status[key].warnings.length})));
    }
    return {write,finish};
  }

  function compare(pair){
    if(pair.identity!==owner())throw Error('chatPreset.stale');
    const {before,after,scopeId}=pair,box=modal('去 A/B 试聊对比改前 vs 改后','preset-ab',t(pair.reason));
    const api=root.NIJANModel,ab=root.TAAbPlaytest,runner=root.TAAbPlaytestPanel.createRunner();
    const library=lib(),cards=library.characters,books=library.worldBooks;
    const snapshots=[before,after].map((doc,i)=>{
      const active=doc.prompt_order.find(s=>root.TAChatPresets.sameId(s.character_id,i?scopeId:pair.beforeScopeId)) ?? scope(doc);
      const title=el('section','cp-source stack',row(badge(sideTitle(sides[i]),'soft'),raw('strong',doc.name)),
        raw('small',doc.meta.updatedAt),active?raw('small',scopeLabel(active.character_id)):info('请先添加作用域。'));
      return {doc,title,id:active?.character_id};
    });
    box.body.append(group(...snapshots.map(s=>s.title)));
    if(snapshots.some(s=>s.id==null))return;
    if(!cards.length && !books.length){box.body.append(info('请先添加角色卡或世界书，再来对比试聊。'));return;}
    const choose=(key,rows)=>menu(key,[['',t('无')],...rows.map(p=>[p.id,p.name || p.id])]);
    const card=choose('ab-card',cards),book=choose('ab-book',books),persona=choose('ab-persona',library.personas ?? []);
    const trigger=triggers('ab-trigger'),opening=menu('ab-greeting',[]),message=input('ab-message','','textarea');
    message.rows=2;message.dataset.abInput='';
    card.value=String(cards[0]?.id ?? '');
    function selectCard(){
      const selected=find(cards,card.value);
      const linked=selected?.embeddedBookId ?? selected?.source?.embeddedBookId;
      book.value=String(find(books,linked)?.id ?? (selected?'':books[0]?.id ?? ''));
      opening.replaceChildren();
      for(const {index,text} of root.TAPlaytest.greetingsOf(selected)){
        const option=new Option(text.slice(0,100),String(index));option.dataset.noTranslate='';opening.add(option);
      }
      if(!opening.length)opening.add(new Option(t('无'),''));
      opening.disabled=!selected;
    }
    selectCard();card.onchange=selectCard;
    let profileId='',preview,connection,frozen;
    const picker=root.TAProfilePicker.create({onChange:id=>{profileId=id;}});
    const controls=el('section','stack',group(label('角色卡',card),label('世界书',book),label('玩家设定',persona)),
      group(label('开场白',opening),label('触发场景',trigger),picker),label('playtest.input',message));
    const local=el('section','stack'),replies=el('section','stack'),notice=el('p','help');
    notice.setAttribute('role','status');
    const current=()=>!box.signal.aborted && owner()===pair.identity;
    const canSend=()=>current() && !!preview && !preview.a.overLimit && !preview.b.overLimit &&
      runner.ready(profileId) && connection===api.connectionIdentity();
    function refresh(event){
      if(event?.type==='change' && event.target===message)return;
      preview=null;local.replaceChildren();replies.replaceChildren();notice.textContent='';
      send.disabled=true;
      if(!current()){box.close();return;}
      if(!card.value && !book.value){notice.textContent=t('请选择角色卡或世界书。');return;}
      try{
        // Editing the player message reassembles context without copying
        // a large card, world book and both presets on each keystroke.
        if(event?.target!==message || !frozen || connection!==api.connectionIdentity()){
          frozen=null;
          const modelConfig=api.load(profileId),caps=api.capabilities(profileId);
          const common={cardId:card.value || null,bookId:book.value || null,personaId:persona.value || null,
            greetingIndex:Number(opening.value),trigger:trigger.value,modelConfig,contextWindow:caps.manual || caps.context || 8192};
          const baseline=ab.captureBaseline(library,common.cardId,common.bookId);
          frozen=snapshots.map(({doc,id})=>ab.captureSideSnapshot(library,{...common,
            presetKind:'native',chatPreset:doc,scopeId:id},baseline));
          connection=api.connectionIdentity();
        }
        preview=ab.compareSides(frozen[0],frozen[1],message.value);
        localComparison(local,preview);
        send.disabled=box.dialog.getAttribute('aria-busy')==='true' || !canSend();
        if(!runner.ready(profileId))notice.textContent=t('请先在设置里连接模型并解锁密钥。');
      }catch(error){notice.textContent=t(error.message);}
    }
    const send=box.button('run-preset-ab','同句运行 A/B 回复',async()=>{
      if(!canSend()){
        if(!current() || !preview || connection!==api.connectionIdentity())throw Error('chatPreset.stale');
        return;
      }
      if(!message.value.trim())throw Error('请先填写玩家消息。');
      const result=preview,view=replyComparison(replies);
      notice.textContent=t('playtest.running');replies.scrollIntoView({block:'nearest'});
      const reply=await runner.run(result,view.write,current,profileId);
      if(!current() || result!==preview || reply.state==='cancelled')return;
      if(reply.state==='failed'){notice.textContent=reply.errors.join('\n');return;}
      if(reply.state!=='complete'){notice.textContent=t('playtest.noModel');return;}
      view.finish(result,reply);notice.textContent=t('playtest.ready');
    },true,canSend);
    controls.addEventListener('change',refresh);message.oninput=refresh;
    box.signal.addEventListener('abort',runner.stop,{once:true});
    root.addEventListener('quilvori-credential-status',()=>{runner.stop();refresh();},{signal:box.signal});
    root.addEventListener('quilvori-library-changed',()=>{if(!current())box.close();},{signal:box.signal});
    box.body.append(controls,info('本地对比不发送数据。运行回复会向当前模型发送两份上下文。'),
      local,el('div','cp-dialog-foot',notice,send),replies);
    refresh();
  }

  root.TAChatPresetAIPanel={open,advise,compare,hasPendingProposal,savedProposalSummary,
    restoreSavedProposal,discardSavedProposal,clearSaved};
})(globalThis);
