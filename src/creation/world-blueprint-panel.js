(function(root){
  'use strict';
  const app=()=>root.TAUI,lib=()=>app().state.lib,core=()=>root.TAWorldBlueprint;
  const tr=(key,vars)=>app().t(key,vars),find=(rows,id)=>root.TAStore.byId(rows,id);
  const same=(a,b)=>root.TAStore.sameId(a,b);
  const sources={ai_write:'AI 精写',verbatim:'原文直插',preset:'套用预设',inherit:'原样继承'};
  const lengths={short:'精简 · 约 300 字',standard:'标准 · 约 800 字',deep:'深度 · 1,500 字以上'};
  const steps=['骨架与原料','目录蓝图','逐条精写','体检与入库'];
  function node(tag,cls,text){
    const el=document.createElement(tag);
    if(cls)el.className=cls;
    if(text!=null)el.textContent=text;
    return el;
  }
  function authored(tag,cls,text){
    const el=node(tag,cls,text);el.dataset.noTranslate='';return el;
  }
  function group(cls,...children){
    const el=node('div',cls);el.append(...children);return el;
  }
  const actions=(...children)=>group('bp-actions',...children);
  const grid=(...children)=>group('bp-grid',...children);
  function button(key,label,action,primary=false,disabled=false){
    const b=node('button','btn btn-small'+(primary?' btn-primary':''),tr(label));
    b.type='button';b.dataset.bp=key;b.disabled=disabled;b.onclick=action;
    return b;
  }
  function field(label,input){
    const el=node('label','field bp-field');el.append(node('span','field-label',tr(label)),input);return el;
  }
  function check(key,label,checked,change){
    const box=node('input');box.type='checkbox';box.dataset.bpField=key;
    box.checked=checked;box.onchange=()=>change(box.checked);
    const el=node('label','bp-check');el.append(box,node('span',null,tr(label)));return el;
  }
  function select(key,value,options,change){
    const list=authored('select');list.dataset.bpField=key;
    for(const [id,label] of options){
      const item=authored('option',null,label);item.value=String(id);list.append(item);
    }
    list.value=String(value ?? '');list.onchange=()=>change(list.value);
    return list;
  }
  const labels=options=>Object.entries(options).map(([id,label])=>[id,tr(label)]);
  function workOptions(rows){
    const duplicates=root.TAWorkRelations.duplicateNames(rows);
    return [['',tr('不选用')],...rows.map(item=>[item.id,root.TAWorkPage.itemLabel(item,duplicates)])];
  }
  // Keep one checkpoint owner and one set of DOM controls across route changes.
  let live;
  const owner=()=>root.TALibraryDB?.identity?.();
  function reset(){
    const session=live;live=null;session?.dispose();
  }
  function mountActive(stage,route){
    if(live && live.libraryIdentity!==owner())reset();
    if(!live || live.entry!==route)return false;
    live.dock.remove();
    stage.dataset.route=route;
    stage.ondragover=stage.ondrop=stage.ondragleave=stage.refreshDraftShelf=null;
    if(live.panel.parentElement!==stage){stage.replaceChildren(live.panel);stage.scrollTop=0;}
    live.sync();
    return true;
  }
  function syncStage(stage,route){
    if(mountActive(stage,route) || !live)return;
    live.panel.remove();live.sync();
    if(live.dock.parentElement!==stage)stage.append(live.dock);
  }
  // Tests can temporarily close both entrances without overriding a busy host.
  let testEnabled=true;
  const controls=new WeakMap();
  function setupEntry(control){
    if(!controls.has(control))controls.set(control,{label:control.textContent,busy:control.disabled});
    const {label,busy}=controls.get(control);
    control.disabled=!testEnabled || busy;
    control.textContent=testEnabled?label:label+' · '+tr('暂未开放（重构中）');
    if(testEnabled)control.removeAttribute('title');
    else control.title=tr('蓝图模式正在重构，将在后续版本重新开放。');
  }
  function setTestEnabled(enabled){
    if(typeof enabled!=='boolean')return;
    testEnabled=enabled;
    document.querySelectorAll('[data-blueprint-new],[data-blueprint-expand]').forEach(setupEntry);
  }
  function mountStudio(host,getOptions,busy){
    const create=button('new','蓝图模式建新世界书',()=>{
      const {bookId,...options}=getOptions();
      open(options);
    },true,busy);
    setupEntry(create);
    create.dataset.blueprintNew='';host.append(create);
  }
  function open(options={}){
    if(!testEnabled)return;
    if(live && live.libraryIdentity!==owner())reset();
    if(live){live.activate();return live?.panel;}
    const target=find(lib().worldBooks,options.bookId);
    if(root.TAStore.idKey(options.bookId)!==undefined && !target){
      app().toast(tr('资料库已变化，请重新打开。'),{kind:'error'});return;
    }
    const entry=app().state.route,libraryIdentity=owner();
    const panel=node('section','world-blueprint paper');
    panel.dataset.worldBlueprint='';panel.setAttribute('role','region');panel.tabIndex=-1;
    const active=()=>live?.panel===panel && owner()===libraryIdentity;
    const heading=node('h2',null,tr(target?'按蓝图扩写新条目':'蓝图模式建新世界书'));
    heading.id='bp-title';panel.setAttribute('aria-labelledby',heading.id);
    const status=authored('p','bp-warning'),storageNotice=authored('p','bp-warning');
    status.setAttribute('role','alert');storageNotice.setAttribute('role','status');
    storageNotice.hidden=status.hidden=true;
    const nav=node('nav','bp-steps'),body=node('div','bp-body'),footer=node('div','bp-footer');
    const close=button('close','关闭',requestClose);
    storageNotice.dataset.bpUnsaved='';
    const fork=button('fork','另存为新会话',async()=>{
      if(running())return;
      saving=true;panel.inert=true;
      try{await settled();if(checkpointBlocked)await observe(options.onFork?.());}
      catch(error){blocked(error);}
      finally{panel.inert=false;saving=false;}
    });
    fork.hidden=true;
    const views=actions(),advancedRows=new Set();
    let view='simple';
    for(const [value,label] of [['simple','简洁视图'],['advanced','高级视图']]){
      const control=button('view',label,()=>{
        view=value;advancedRows.clear();paintViews();
        for(const el of body.querySelectorAll('[data-bp-advanced],[data-bp-row-advanced]'))
          el.open=view==='advanced' || el.hasAttribute('data-bp-selected');
      });
      control.dataset.bpView=value;views.append(control);
    }
    function paintViews(){
      for(const el of views.children)el.setAttribute('aria-pressed',String(el.dataset.bpView===view));
    }
    paintViews();
    function extra(key,title,selected,...children){
      const el=node('details','bp-extra');
      const row=key!=='setup';
      el.dataset[row?'bpRowAdvanced':'bpAdvanced']='';
      if(selected)el.dataset.bpSelected='';
      el.open=view==='advanced' || selected || advancedRows.has(key);
      el.ontoggle=()=>el.open?advancedRows.add(key):advancedRows.delete(key);
      el.append(node('summary',null,title),grid(...children));
      return el;
    }
    let p,queue,receipt,restorable,outlineRequest,saving=false,dirty=false;
    let cancelPrompt,translatePrompt,lastRecord,warningId,statusKey,storageDetail;
    let renderedLang=root.TAI18n?.prefs?.lang;
    const hits=new Map(),cache=node('span','bp-muted'),phase=node('span','bp-muted');
    cache.dataset.bpCache='';cache.hidden=true;phase.dataset.bpPhase='';phase.setAttribute('role','status');
    const thoughts=node('details'),reasoning=authored('pre'),stream=authored('pre');
    reasoning.dataset.bpThought='';stream.dataset.bpStream='';
    thoughts.append(node('summary',null,tr('思考过程')),reasoning);
    const openMessages=()=>root.TASystemMessagePanel.open(lastRecord ? {
      taskId:lastRecord.id,output:lastRecord.output,status:lastRecord.status} : warningId);
    const messages=()=>button('open-messages','在系统消息中心查看',openMessages);
    const output=group('bp-live',actions(phase,cache,messages()),thoughts,stream);
    output.hidden=true;
    const warnings=button('open-messages','系统消息中心',()=>root.TASystemMessagePanel.open(warningId));
    warnings.hidden=true;
    const dockTitle=authored('strong'),dockProgress=node('span'),dockPhase=node('span');
    const back=button('return','回到蓝图工作台',activate,true),dockMessages=messages();
    const dock=group('bp-actions bp-dock',dockTitle,dockProgress,dockPhase,back,dockMessages);
    dock.dataset.blueprintDock='';
    const header=group('bp-header',heading,views,close);
    panel.append(header,nav,status,storageNotice,fork,output,warnings,body,footer);
    // Keep the Studio's live session owner mounted for checkpoint saves
    // and forks. Switching projects remains available after closing.
    const sessions=options.onBlueprint && document.querySelector('#stage .creation-sessions');
    if(sessions){sessions.hidden=true;panel.append(sessions);}
    function activate(){
      if(app().state.route!==entry)app().go(entry);
      else app().renderStage();
      panel.focus({preventScroll:true});
    }
    function sync(){
      back.textContent=tr('回到蓝图工作台');
      dockMessages.textContent=tr('在系统消息中心查看');
      if(hits.size)cache.textContent=tr('bp.cache',{count:[...hits.values()].reduce((n,v)=>n+v,0)});
      if(statusKey)status.textContent=tr(statusKey);
      if(storageDetail)storageNotice.textContent=tr('蓝图断点未保存，请在关闭前重试。')+' '+tr(storageDetail);
      const lang=root.TAI18n?.prefs?.lang;
      if(panel.isConnected && lang!==renderedLang){
        renderedLang=lang;
        heading.textContent=tr(target?'按蓝图扩写新条目':'蓝图模式建新世界书');
        close.textContent=tr('关闭');fork.textContent=tr('另存为新会话');
        for(const control of views.children)control.textContent=tr(control.dataset.bpView==='simple'?'简洁视图':'高级视图');
        thoughts.querySelector('summary').textContent=tr('思考过程');
        output.querySelector('button').textContent=tr('在系统消息中心查看');
        warnings.textContent=tr('系统消息中心');
        translatePrompt?.();
        // Only the form is rebuilt. The live stream, request and editor-owned
        // text survive, including uncommitted separators in a keyword field.
        const controls=()=>[...panel.querySelectorAll('.bp-body input,.bp-body textarea,.bp-body select,.bp-body button,.bp-footer button,.bp-steps button')];
        const prior=controls(),focus=prior.indexOf(document.activeElement);
        const activeField=prior[focus],start=activeField?.selectionStart,end=activeField?.selectionEnd;
        if(p)paint();
        else{body.replaceChildren();footer.replaceChildren();offerRecovery();}
        const next=controls();
        for(const [i,el] of next.entries()){
          const old=prior[i];
          if(old?.dataset.bpField && old.dataset.bpField===el.dataset.bpField && el.matches('textarea,input:not([type=checkbox])')){
            el.value=old.value;el.scrollTop=old.scrollTop;
          }
        }
        next[focus]?.focus({preventScroll:true});
        if(start!=null && end!=null)next[focus]?.setSelectionRange?.(start,end);
      }
      updateDock();
    }
    function updateDock(){
      if(lastRecord)phase.textContent=tr(lastRecord.label)+' · '+tr('bp.bytes',{count:lastRecord.bytes});
      const project=p || restorable;
      dockTitle.textContent=project?.title || tr(target?'按蓝图扩写新条目':'蓝图模式建新世界书');
      const rows=project?.rows.filter(r=>r.selected) || [];
      dockProgress.textContent=tr('bp.progress',{count:rows.filter(r=>r.state==='done').length,
        total:rows.length,failed:rows.filter(r=>r.state==='error').length});
      dockPhase.textContent=checkpointBlocked?tr('蓝图断点未保存，请在关闭前重试。'):
        queue?.paused?tr('暂停'):running() || lastRecord?.status==='cancelled'?
          phase.textContent || tr('等待接口响应'):status.textContent;
    }
    function stop(){
      outlineRequest?.abort();queue?.stop();
      if(lastRecord?.status==='running'){
        lastRecord.status='cancelled';lastRecord.label='已停止';updateDock();
      }
    }
    function onTask({detail:record}){
      const signal=outlineRequest?.signal ?? queue?.signal;
      if(!active() || !signal || !record || root.NIJANModel.recordFor(signal)!==record ||
          signal.aborted && record.status!=='cancelled')return;
      output.hidden=false;
      const stage=record.phase==='reasoning'?'正在接收推理':record.output?'正在接收正文':'等待接口响应';
      const label=record.status==='running'?stage:record.status==='error'?'精写失败':record.status==='cancelled'?'已停止':'已完成';
      lastRecord={id:record.id,output:record.output,status:record.status,label,bytes:record.bytesReceived || 0};
      const cached=record.usageStats?.cachedInputTokens;
      if(cached>0){
        hits.set(record.id,cached);
        cache.hidden=false;cache.textContent=tr('bp.cache',{count:[...hits.values()].reduce((n,v)=>n+v,0)});
      }
      reasoning.textContent=record.reasoning || '';thoughts.hidden=!record.reasoning;
      const follow=stream.scrollHeight-stream.clientHeight-stream.scrollTop<20;
      stream.textContent=record.output || '';stream.hidden=!record.output;
      if(follow)stream.scrollTop=stream.scrollHeight;
      updateDock();
    }
    let pending,event='save';
    const release=options.onBlueprint && core().sessionCheckpoint(options.blueprint,
      next=>observe(options.onBlueprint(next,receipt ?? null,receipt?'adopt':next?event:'clear')));
    let sourceBookId=null,checkpointBlocked=false;
    const slots=new Map(),progress=node('p','bp-muted');
    const fill=node('span'),meter=group('bp-progress',fill);
    meter.setAttribute('aria-hidden','true');
    progress.setAttribute('role','status');
    const running=()=>queue?.running || !!outlineRequest || saving;
    const badge=root.TAAuthoringPresetPanel?.mountCompactBadge?.(header,{
      task:()=>p?.step===1?'world-blueprint:outline':'world-blueprint:entry',
      profileId:()=>p?.profileId ?? options.profileId,busy:running,
    });
    const chosenCard=()=>find(lib().characters,p.cardId);
    const selected=()=>p.rows.filter(r=>r.selected);
    const attached=id=>find(p.materials,id);
    function alertMessage(text,category='ai'){
      if(!active())return;
      const saved=root.TASystemMessagePanel?.record({category,severity:'error',event:heading.textContent,
        summary:text,detail:text,route:entry});
      warningId=saved?.id;warnings.hidden=false;
    }
    function report(error){
      statusKey=error?.message || error;
      status.hidden=!error;status.textContent=error?tr(statusKey):'';
      if(error)alertMessage(status.textContent);
      else warnings.hidden=!checkpointBlocked;
      updateDock();
    }
    function blocked(error){
      const conflict=options.conflicted?.();
      checkpointBlocked=!!error;storageNotice.hidden=!error;fork.hidden=!error || !conflict;
      storageDetail=error && (conflict?'创作会话已在别处更新，请重新打开。':error.message || '保存当前会话失败，请重试。');
      if(error)storageNotice.textContent=tr('蓝图断点未保存，请在关闭前重试。')+' '+tr(storageDetail);
      if(error)alertMessage(storageNotice.textContent,'storage');
      else warnings.hidden=status.hidden;
      updateDock();
    }
    function observe(write){
      const task=Promise.resolve(write).then(ok=>ok===false?new Error('保存当前会话失败，请重试。'):null,
        error=>error || new Error('保存当前会话失败，请重试。'));
      pending=task;
      return task.then(error=>{if(active() && pending===task)blocked(error);});
    }
    async function settled(){
      let task;
      do{task=pending;await task;}while(task!==pending);
    }
    function persist(reason='save'){
      if(!p || receipt || !active())return;
      event=reason;
      try{
        if(p.outlinePending && !core().outlineCurrent(p,lib())){
          delete p.outlinePending;
          panel.querySelector('[data-bp-outline-pending]')?.remove();
          report('蓝图或目标已变化，请重新生成目录。');
        }
        core().save(p);
        if(!release)blocked(null);
      }catch(e){
        pending=null;blocked(e);
      }finally{event='save';}
    }
    function repaint(){
      dirty=true;persist();paint();
    }
    function navigate(step){
      if(running())return;
      p.step=step;report();persist();paint();body.scrollTop=0;
    }
    function confirm(title,detail){
      if(cancelPrompt || !active())return Promise.resolve(false);
      return new Promise(resolve=>{
        const prompt=group('bp-confirm bp-box',node('strong',null,tr(title)),node('p',null,tr(detail)));
        prompt.setAttribute('role','alert');
        const end=ok=>{
          cancelPrompt=translatePrompt=null;prompt.remove();
          for(const el of [nav,body,footer,close,fork,views])el.inert=false;
          resolve(ok && active());
        };
        cancelPrompt=()=>end(false);
        for(const el of [nav,body,footer,close,fork,views])el.inert=true;
        prompt.append(actions(button('cancel','取消',cancelPrompt),button('confirm','确定',()=>end(true),true)));
        translatePrompt=()=>{
          prompt.querySelector('strong').textContent=tr(title);
          prompt.querySelector('p').textContent=tr(detail);
          prompt.querySelector('[data-bp=cancel]').textContent=tr('取消');
          prompt.querySelector('[data-bp=confirm]').textContent=tr('确定');
        };
        panel.insertBefore(prompt,nav);prompt.querySelector('button').focus();
      });
    }
    // A queued rewrite may finish before the request processing the queue.
    // Keep every owner alive until its cancellation has scheduled its save.
    const tasks=new Set();
    async function track(task){
      tasks.add(task);
      try{return await task;}finally{tasks.delete(task);}
    }
    async function requestClose(){
      if(saving || cancelPrompt)return;
      if(running() && !await confirm('停止','停止当前请求并关闭蓝图工作台？'))return;
      saving=true;panel.inert=true;
      try{
        stop();
        while(tasks.size)await Promise.allSettled([...tasks]);
        await settled();
      }finally{panel.inert=false;saving=false;}
      if(!active())return;
      if(checkpointBlocked && !await confirm('关闭','断点未保存，关闭会丢失最近的修改。')){
        if(p && active())paint();
        return;
      }
      reset();app().renderStage();
      document.querySelector(target?'[data-blueprint-expand]':'[data-blueprint-new]')?.focus({preventScroll:true});
    }
    function dispose(){
      cancelPrompt?.();outlineRequest?.abort();queue?.stop();release?.();
      root.removeEventListener('nijan-task',onTask);dock.remove();panel.remove();
    }
    live={libraryIdentity,entry,panel,dock,activate,dispose,sync};
    root.addEventListener('nijan-task',onTask);activate();
    function start(saved){
      lastRecord=warningId=undefined;hits.clear();advancedRows.clear();
      cache.hidden=output.hidden=true;phase.textContent=reasoning.textContent=stream.textContent='';
      const card=find(lib().characters,options.cardId);
      p=saved || core().project({title:target?.name ?? tr('新世界书'),bookId:target?.id ?? null,
        overview:target?.description ?? options.overview ?? '',profileId:options.profileId,cardId:card?.id ?? null,
        relayEnabled:options.relayEnabled,polishProfileId:options.polishProfileId});
      queue=core().queue(p,lib,changed);
      dirty=!!saved;sourceBookId=p.rows.find(r=>r.sourceBookId!==null)?.sourceBookId ?? null;
      report();paint();
    }
    async function fresh(){
      if(!await confirm('清空另起','清空当前蓝图、成稿和断点？资料库中的作品将保留。'))return;
      try{core().clear(p || restorable || undefined);}
      catch(e){report(e);return;}
      if(!release)blocked(null);
      restorable=null;receipt=null;start();
    }
    function offerRecovery(){
      const compatible=restorable && (target?same(target.id,restorable.bookId):restorable.bookId===null);
      if(restorable){
        const count=restorable.rows.filter(r=>r.selected && r.state==='done').length;
        body.append(authored('h3',null,restorable.title),node('p',null,tr('bp.saved',{count,total:restorable.rows.length})));
        if(!compatible)body.append(node('p','bp-warning',tr('上次蓝图属于另一目标，请从原入口恢复或清空另起。')));
      }
      footer.append(button('clear','清空另起',fresh));
      if(compatible)footer.append(button('restore','恢复上次蓝图断点继续精写',()=>start(restorable),true));
    }
    function textField(key,label,object,rows=0,change){
      const input=authored(rows?'textarea':'input');input.dataset.bpField=key;
      if(rows)input.rows=rows;
      input.value=object[key] ?? '';
      input.oninput=()=>{
        if(change)change(input.value);else object[key]=input.value;
        dirty=true;persist();if(key==='title')updateDock();
      };
      return field(label,input);
    }
    function picker(obj,key,label='本次模型'){
      const control=root.TAProfilePicker.create({profileId:obj[key],label,
        onChange:id=>{if(!obj.locked && obj.state!=='running'){obj[key]=id;persist();badge?.();}}});
      control.dataset.bpPicker=key;return control;
    }
    function modeControls(host,r){
      const modes={default:'跟随蓝图默认模型',single:'指定单个模型',relay:'两段接力（起草模型 → 润色模型）'};
      if(r.source==='preset')delete modes.relay;
      const mode=select('modelMode',r.modelMode,labels(modes),value=>{
        if(r.locked || r.state==='running')return;
        r.modelMode=value;persist();paintModels();
      });
      const extra=group('bp-models');
      function paintModels(){
        extra.replaceChildren();
        if(r.modelMode!=='default')extra.append(picker(r,'profileId'));
        if(r.modelMode==='relay')extra.append(picker(r,'polishProfileId','润色模型'));
        if(r.locked || r.state==='running')for(const el of extra.querySelectorAll('select'))el.disabled=true;
      }
      paintModels();host.append(field('行级模型',mode),extra);
    }
    function materials(){
      const choices=new Map();
      for(const doc of lib().writingReferences)choices.set(root.TAStore.idKey(doc.id),{doc,id:doc.id,name:doc.name});
      for(const item of [...options.writingSelections || [],...p.materials]){
        if(!item.parts?.length)continue;
        const k=root.TAStore.idKey(item.id);
        choices.set(k,{...choices.get(k),id:item.id,name:item.name,selection:item});
      }
      return [...choices.values()];
    }
    function material(choice,priority){
      if(!choice.selection)return core().selectDocument(choice.doc,priority);
      const item={...choice.selection,priority};
      if(priority!=='verbatim-patch')delete item.patchedText;
      if(priority==='verbatim' && choice.doc && choice.doc.edition===item.edition)
        item.parts=root.TAWritingReferences.pinParts(choice.doc,item.parts);
      return root.TAWritingSourceSession.snapshot([item])[0];
    }
    function pinSlot(item){
      const hero=chosenCard()?.name;
      return core().row({comment:item.name,category:tr('原文直插'),source:'verbatim',referenceId:item.id,
        keys:hero?[hero]:[],sourceNames:(item.replacements || []).map(pair=>pair.from)});
    }
    function chooseMaterial(choice,priority){
      try{
        const item=priority && material(choice,priority);
        const linked=r=>r.source==='verbatim' && same(r.referenceId,choice.id);
        if(!item || !root.TAWritingReferences.isPin(item)){
          // Keep completed copies and explicitly edited slots. An unselected
          // reference must never become a whole-document fallback on resume.
          for(const r of p.rows.filter(linked))if(r.state!=='done'){
            r.selected=false;r.referenceId=null;
          }
        }else if(!p.rows.some(linked))p.rows.push(pinSlot(item));
        p.materials=p.materials.filter(m=>!same(m.id,choice.id));
        if(item)p.materials.push(item);
        repaint();
      }catch(e){report(e);}
    }
    function materialList(){
      const host=group('bp-box',node('h3',null,tr('参考档案与直插原文')),
        node('p','bp-muted',tr('普通参考随请求发送，直插原文仅提供简短摘要。')));
      const choices=materials();
      if(!choices.length)host.append(node('p','bp-muted',tr('writing.noSources')));
      for(const choice of choices){
        const selected=attached(choice.id),initial=choice.selection;
        const priority=root.TAWritingReferences.priority(selected || initial || {});
        const line=actions(),pick=check('material','',!!selected,on=>chooseMaterial(choice,on?priority:null));
        pick.firstChild.dataset.bpRef=String(choice.id);
        pick.lastChild.replaceWith(authored('span',null,choice.name));line.append(pick);
        if(selected){
          const modes={normal:'普通参考',verbatim:'原文直插'};
          if(priority==='anchor')modes.anchor='硬锚点';
          if(priority==='verbatim-patch' || find(options.writingSelections,choice.id)?.priority==='verbatim-patch')
            modes['verbatim-patch']='原文直插 · 局部校准';
          const menu=select('priority',priority,labels(modes),value=>{
            const pinned=find(options.writingSelections,choice.id);
            chooseMaterial(value==='verbatim-patch' && pinned?{...choice,selection:pinned}:choice,value);
          });
          menu.dataset.bpRefMode=String(choice.id);menu.setAttribute('aria-label',tr('写法来源'));
          line.append(menu);
        }
        host.append(line);
      }
      return host;
    }
    async function replaceSkeleton(id){
      if(dirty && !await confirm('更换蓝图骨架','替换待写的 AI 槽位？已完成和本地来源的条目将保留。')){paint();return;}
      try{
        const rows=id==='book'?core().extract(lib(),sourceBookId):core().skeletons().find(s=>s.id===id).rows;
        if(id==='book' && !rows.length)throw Error('所选世界书没有条目。');
        p.rows=[...rows,...p.rows.filter(r=>r.locked || r.state==='done' || r.source!=='ai_write')];
        p.skeleton=id;repaint();
      }catch(e){report(e);paint();}
    }
    function inheritChoices(){
      const choices=p.rows.filter(r=>r.sourceEntryId!==null && r.constant && !r.locked && r.state!=='done');
      if(!choices.length)return null;
      const host=group('bp-box',node('h3',null,tr('带入常驻条目')));
      for(const r of choices){
        const pick=check('carry','',r.source!=='ai_write',yes=>changeSource(r,yes?'inherit':'ai_write'));
        pick.lastChild.replaceWith(authored('span',null,r.comment));
        const line=actions(pick);
        if(r.source!=='ai_write')line.append(field('写法来源',select('carryMode',r.source,labels({
          inherit:'原样继承',preset:'套用预设',
        }),value=>changeSource(r,value))));
        host.append(line);
      }
      return host;
    }
    function scope(){
      const host=group('bp-scope',node('p','bp-muted',
        tr('模型会收到所选角色卡、总纲、名单、目录、普通参考及前序成稿或摘要。')));
      if(selected().some(r=>r.source==='preset' && r.adaptMode==='ai'))
        host.append(node('p','bp-muted',tr('语义改配会发送预设正文和换名规则，扩写时仅附上原书条目索引。')));
      return host;
    }
    function setup(){
      const skeletons=core().skeletons();
      const choices=skeletons.map(s=>[s.id,s.name]);
      if(p.skeleton==='book')choices.push(['book',tr('从已有世界书抽取骨架')]);
      const skeleton=select('skeleton',p.skeleton,choices,value=>void replaceSkeleton(value));
      const source=select('sourceBookId',sourceBookId,workOptions(lib().worldBooks),value=>{
        sourceBookId=find(lib().worldBooks,value)?.id ?? null;extract.disabled=sourceBookId===null;
      });
      const extract=button('extract','从已有世界书抽取骨架',()=>replaceSkeleton('book'),false,sourceBookId===null);
      const card=select('cardId',p.cardId,workOptions(lib().characters),value=>{
        const prior=chosenCard()?.name;
        p.cardId=find(lib().characters,value)?.id ?? null;
        for(const r of p.rows)if(r.source==='preset' && !r.locked && r.state!=='done')
          for(const pair of r.replacements)if(!pair.to || pair.to===prior)pair.to=chosenCard()?.name || '';
        repaint();
      });
      const title=textField('title','世界书名称',p);title.querySelector('input').readOnly=!!target;
      body.append(grid(title,field('目标角色卡',card)));
      if(target)body.append(node('p','bp-muted',tr('bp.expand',{count:target.entries.length})));
      body.append(group('bp-box',grid(field('蓝图骨架',skeleton),field('骨架来源书',source),actions(extract)),
        authored('p','bp-muted',p.rows.map(r=>r.comment).slice(0,12).join(' · ')+(p.rows.length>12?' …':''))),
        grid(textField('overview','本次世界观总纲',p,4),textField('cast','角色名单',p,4)));
      body.append(picker(p,'profileId'));
      const models=group('bp-models',check('relayEnabled','两段接力（起草模型 → 润色模型）',p.relayEnabled,value=>{p.relayEnabled=value;repaint();}));
      if(p.relayEnabled)models.append(picker(p,'polishProfileId','润色模型'));
      const carry=p.skeleton==='book' && inheritChoices();
      const count=Number(p.relayEnabled)+p.materials.length+p.rows.filter(r=>r.constant && r.source!=='ai_write').length;
      body.append(extra('setup',tr('bp.options',{count}),!!count,models,materialList(),...carry?[carry]:[]),scope());
      if(p.outlinePending){
        const {offset,total}=p.outlinePending;
        const saved=actions(node('span','bp-muted',tr('bp.outlinePending',{offset,total})),
          button('continue-outline','继续生成剩余目录',()=>generateOutline(true),true));
        saved.dataset.bpOutlinePending='';footer.append(saved);
      }
      footer.append(button('manual','手动编辑目录',()=>navigate(2)),button('outline','生成目录蓝图',()=>generateOutline(),!p.outlinePending));
    }
    function generateOutline(resume=false){return track(outline(resume));}
    async function outline(resume){
      if(running())return;
      if(!resume && p.outlinePending){delete p.outlinePending;persist();}
      const request=new AbortController();outlineRequest=request;report();paint();
      try{
        await core().outline(p,lib(),request.signal,{resume});
        if(active() && !request.signal.aborted){p.step=2;dirty=true;persist();body.scrollTop=0;}
      }catch(e){
        if(active() && p.outlinePending){p.step=1;dirty=true;persist();}
        if(active() && !request.signal.aborted)report(e);
      }
      finally{outlineRequest=null;if(active())paint();}
    }

    function numberField(r,key,label){
      const input=authored('input');input.type='number';input.step='1';
      if(key==='depth')input.min='0';
      input.dataset.bpField=key;input.value=r[key];
      input.oninput=()=>{
        if(!input.validity.valid || !Number.isSafeInteger(input.valueAsNumber))return;
        r[key]=input.valueAsNumber;dirty=true;persist();
      };
      input.onchange=()=>{input.value=r[key];};
      return field(label,input);
    }
    function keyField(r,key,label){
      const state={[key]:r[key].join('，')};
      return textField(key,label,state,0,value=>{r[key]=value.split(/[,，、\n]/).map(s=>s.trim()).filter(Boolean);});
    }
    function mappings(host,r){
      for(const pair of r.replacements){
        const from=textField('from','旧名或旧词',pair),to=textField('to','新名或新词',pair);
        from.querySelector('input').maxLength=to.querySelector('input').maxLength=256;
        host.append(from,to,button('drop-name','删除',()=>{
          r.replacements=r.replacements.filter(item=>item!==pair);repaint();
        }));
      }
      host.append(button('add-name','添加换名规则',()=>{
        r.replacements.push({from:'',to:''});repaint();
      },false,r.replacements.length>=128));
    }
    function bindPreset(r){
      root.TAAuthoringPresetsPanel.open({cardId:p.cardId,bookId:p.bookId,profileId:p.profileId,onSelect:preset=>{
        if(!active() || !p.rows.includes(r) || r.state==='done' || r.locked)return;
        try{core().attachPreset(r,preset,chosenCard());repaint();}
        catch(e){report(e);}
      }});
    }
    function changeSource(r,source){
      if(source===r.source || r.locked || r.state==='done')return;
      Object.assign(r,{source,referenceId:null,presetId:null,sourceNames:[],replacements:[],adaptMode:'local',
        state:'idle',error:'',warning:''});
      if(source==='inherit' || source==='preset')r.sourceNames=lib().characters
        .filter(c=>same(root.TAEntryImpact.cardBook(c),r.sourceBookId)).map(c=>c.name).filter(Boolean);
      if(source==='preset'){
        if(r.modelMode==='relay')r.modelMode='default';
        if(!r.replacements.length)r.replacements=r.sourceNames.map(from=>({from,to:chosenCard()?.name || ''}));
      }
      repaint();
    }
    function sourceControls(host,r){
      const choices={...sources};
      if(r.sourceEntryId===null)delete choices.inherit;
      const menu=select('source',r.source,labels(choices),value=>changeSource(r,value));
      const done=r.state==='done';menu.disabled=done;
      host.append(field('写法来源',menu));
      if(r.source==='verbatim'){
        const choices=materials();
        const reference=select('referenceId',r.referenceId,workOptions(choices),value=>{
          const choice=find(choices,value);
          try{
            if(choice){
              const priority=root.TAWritingReferences.priority(choice.selection || {});
              const selection=material(choice,priority==='verbatim-patch'?priority:'verbatim');
              p.materials=p.materials.filter(item=>!same(item.id,choice.id)).concat(selection);
              r.sourceNames=(selection.replacements || []).map(pair=>pair.from);
              if(!r.comment)r.comment=choice.name;
            }else r.sourceNames=[];
            r.referenceId=choice?.id ?? null;repaint();
          }catch(e){reference.value=String(r.referenceId ?? '');report(e);}
        });
        reference.disabled=done;host.append(field('直插档案',reference));
      }
      if(r.source==='preset'){
        let preset;
        try{preset=core().presetFor(lib(),r);}catch(e){report(e);}
        if(preset)host.append(authored('strong',null,preset.name));
        host.append(button('preset','规则与人设预设库',()=>bindPreset(r),false,done),
          field('改配方式',select('adaptMode',r.adaptMode,labels({local:'本地变量替换',ai:'语义智能改配'}),value=>{
            r.adaptMode=value;repaint();
          })));
        mappings(host,r);
      }
      if(r.source==='inherit')mappings(host,r);
      if(r.source==='ai_write' || r.source==='preset' && r.adaptMode==='ai')modeControls(host,r);
    }
    function tableRow(r,i){
      const marker=actions(node('strong',null,String(i+1)),check('selected','启用',r.selected,on=>{
        r.selected=on;persist();
      }));
      const move=by=>{
        const at=p.rows.indexOf(r);p.rows.splice(at,1);p.rows.splice(at+by,0,r);repaint();
      };
      const remove=async()=>{
        if(r.locked || r.content && !await confirm('删除','移除这个槽位及其正文？'))return;
        p.rows=p.rows.filter(item=>item!==r);repaint();
      };
      const identity=group('bp-cell',marker,textField('category','分组',r),textField('comment','条目名',r),
        actions(button('up','上移',()=>move(-1),false,i===0),button('down','下移',()=>move(1),false,i===p.rows.length-1),
          button('remove','删除',remove,false,r.locked)));
      const trigger=group('bp-cell',check('constant','常驻',r.constant,on=>{r.constant=on;persist();}),
        keyField(r,'keys','主关键词'),keyField(r,'secondaryKeys','次关键词'),
        check('selective','按次关键词条件触发',r.selective,on=>{r.selective=on;persist();}),
        field('注入位置',select('position',r.position,root.TAFormats.POSITIONS.map(s=>[s.id,tr(s.label)]),value=>{
          r.position=value;repaint();
        })),actions(numberField(r,'depth','注入深度 @D'),numberField(r,'order','顺序')));
      if(r.position==='outlet')trigger.append(textField('outletName','出口名称',r));
      const detail=group('bp-cell',field('字数档位',select('length',r.length,labels(lengths),value=>{
        r.length=value;persist();
      })),textField('summary','内容提要',r,4));
      const origin=group('bp-cell');sourceControls(origin,r);
      const badge=core().residues(r).length?tr('旧名残留'):r.source!=='ai_write'?tr(sources[r.source]):'';
      const advanced=extra(r.id,[tr('触发、注入与写法'),badge].filter(Boolean).join(' · '),false,trigger,origin);
      const line=group('bp-row',identity,detail,advanced);line.dataset.bpRow=r.id;
      slots.set(r,line);
      if(r.locked){
        for(const el of line.querySelectorAll('input,button,select,textarea'))if(!el.matches('[data-bp-field="selected"],[data-bp="up"],[data-bp="down"]'))el.disabled=true;
        identity.append(node('small','bp-muted',tr('只读锁已开启')));
      }
      return line;
    }
    // A book-sized plan must be easy to navigate even when rows have
    // unequal heights. Resolve the live row, including after queue repaints.
    function directoryJump(list){
      if(list.length<8)return;
      const title=tr('跳转到蓝图条目');
      const jump=select('jump','',[['',title],...list.map((r,i)=>[r.id,String(i+1)])],id=>{
        const target=slots.get(find(list,id));
        if(!target)return;
        jump.value='';
        target.tabIndex=-1;target.focus({preventScroll:true});target.scrollIntoView({block:'start'});
      });
      jump.setAttribute('aria-label',title);
      const refresh=()=>list.forEach((r,i)=>{
        const name=[String(i+1),r.category,r.comment,r.state==='error'?tr('精写失败'):''].filter(Boolean).join(' · ');
        if(jump.options[i+1].textContent!==name)jump.options[i+1].textContent=name;
      });
      jump.onpointerdown=jump.onfocus=refresh;refresh();
      const bar=actions(jump);bar.classList.add('bp-jump');
      if(p.step===2){
        const toggle=check('all','勾选全部条目',false,on=>{
          for(const r of list){
            r.selected=on;slots.get(r).querySelector('[data-bp-field="selected"]').checked=on;
          }
          persist();
        });
        const update=()=>{
          const total=selected().length;
          toggle.firstChild.checked=total===list.length;
          toggle.firstChild.indeterminate=total>0 && total<list.length;
        };
        update();bar.append(toggle);
        body.querySelector('.bp-table').onchange=event=>{
          if(event.target.dataset.bpField==='selected')update();
        };
      }
      body.prepend(bar);
    }
    function table(){
      const controls=actions(button('add','新增槽位',()=>{
        const next=core().row({order:100+p.rows.length*10});p.rows.push(next);repaint();
        const added=slots.get(next);
        added?.classList.add('is-new');
        added?.querySelector('[data-bp-field="comment"]')?.focus();
      }),button('outline','生成目录蓝图',()=>generateOutline()));
      body.append(controls,scope(),group('bp-table',...p.rows.map(tableRow)));
      directoryJump(p.rows);
      footer.append(button('back','上一步',()=>navigate(1)),button('review','逐条精写',()=>navigate(3)),
        button('start','开始按蓝图精写',run,true));
    }

    function oldNames(r){
      const list=core().residues(r);
      if(!list.length)return node('span');
      const names={comment:'条目名',category:'分组',content:'正文',keys:'主关键词',secondaryKeys:'次关键词'};
      const info=authored('p','bp-warning',tr('旧名残留')+' · '+list.map(hit=>
        tr(names[hit.field])+' '+hit.from+' @'+(hit.start+1)).join(' · '));
      info.setAttribute('role','alert');return info;
    }
    function queueItem(r,index){
      const pending=queue.pending(r),busy=r.state==='running' || pending,done=r.state==='done';
      const row=node('article','bp-queue-item');row.dataset.bpRow=r.id;row.dataset.state=r.state;
      const stateText=()=>tr(pending?'等待重写':{idle:'等待精写',done:'已完成',running:'精写中',error:'精写失败'}[r.state]);
      const state=node('span','bp-muted',tr(sources[r.source])+' · '+stateText());
      const heading=authored('strong',null,(index+1)+' · '+r.comment);
      const head=actions(heading,state);
      const lock=root.TAWorkLocks.button('bp','lock',r.locked,r.comment,false);
      lock.disabled=busy || !done;
      lock.onclick=()=>{r.locked=!r.locked;changed(r);};
      head.append(lock);row.append(head);
      if(r.error || r.warning){
        const reason=authored('p','bp-warning',tr(r.error || r.warning));reason.setAttribute('role','alert');
        if(r.error)reason.dataset.bpError='';
        row.append(reason);
        if(r.draft && !r.polished)row.append(node('p','bp-muted',tr('润色未完成，起草底稿已保留。')));
      }
      if(r.draft && r.polished){
        const versions=actions();
        for(const [key,label] of [['draft','起草底稿'],['polished','润色终稿']]){
          const switcher=button(key,label,async()=>{
            if(r.version==='manual' && !await confirm(label,'切换版本会替换当前手改正文。'))return;
            core().version(r,key);changed(r);
          },false,busy || r.locked || r.version===key);
          switcher.setAttribute('aria-pressed',String(r.version===key));versions.append(switcher);
        }
        row.append(versions);
      }
      if(r.pendingText){
        const {stage,partialContent}=r.pendingText;
        const resume=button('continue','继续续写',()=>run(r,true),true,busy || r.locked || queue.running);
        const kept=actions(node('span','bp-muted',tr('bp.partial',{stage:tr(stage==='polish'?'润色终稿':'起草底稿'),
          count:Array.from(partialContent).length})),resume);
        kept.dataset.bpPartial='';row.append(kept);
      }
      const hits=group('bp-residues',oldNames(r));
      const content=textField('content','正文',r,done?6:2,value=>{
        core().edit(r,value);hits.replaceChildren(oldNames(r));progressText();
        row.querySelector('[data-bp-error]')?.remove();row.querySelector('[data-bp-partial]')?.remove();
        lock.disabled=r.state!=='done';row.dataset.state=r.state;
        state.textContent=tr(sources[r.source])+' · '+stateText();
        if(!queue.running)queueFooter();
      });
      content.querySelector('textarea').readOnly=busy || r.locked;
      row.append(hits);
      if(r.source==='preset'){
        try{
          const preset=core().presetFor(lib(),r);
          if(preset){
            const before=authored('textarea');before.value=preset.content;before.rows=6;before.readOnly=true;
            row.append(grid(field('预设原文',before),content));
          }else row.append(content);
        }catch{row.append(content);}
        const pairs=r.replacements.filter(pair=>pair.from && pair.to);
        if(pairs.length && core().residues(r).length)row.append(button('repair','替换残留旧名',()=>{
          if(r.locked || r.state==='running')return;
          try{core().repair(r);changed(r);}catch(e){report(e);}
        },false,r.locked || busy));
      }else row.append(content);
      const options=group('bp-grid');
      const ai=r.source==='ai_write' || r.source==='preset' && r.adaptMode==='ai';
      if(ai){
        options.append(textField('instruction','单条批注',r,2));
        const model=group('bp-models');modeControls(model,r);options.append(model);
      }
      const rewrite=button('rewrite',ai?'换模型或单条重写':'重新套用',()=>run(r));
      options.append(actions(rewrite));
      if(busy || r.locked)for(const el of options.querySelectorAll('button,input,textarea,select'))el.disabled=true;
      row.append(options);
      slots.set(r,row);return row;
    }
    function progressText(){
      const list=selected(),count=list.filter(r=>r.state==='done').length;
      fill.style.width=(list.length?100*count/list.length:0)+'%';
      progress.textContent=tr('bp.progress',{count,total:list.length,
        failed:list.filter(r=>r.state==='error').length});
    }
    function queueFooter(){
      updateDock();
      for(const [r,slot] of slots){
        const resume=slot.querySelector('[data-bp="continue"]');
        if(resume)resume.disabled=queue.running || r.locked || !r.pendingText;
      }
      footer.replaceChildren();
      if(queue.running)footer.append(
        button('pause',queue.paused?'继续':'暂停',()=>{
          if(queue.paused)queue.resume();else queue.pause();queueFooter();
        }),button('stop','停止',stop,true));
      else footer.append(button('back','上一步',()=>navigate(2)),
        button('start','开始按蓝图精写',run,true,!selected().some(r=>r.state==='idle')),
        button('check','本地快速体检',()=>navigate(4),false,!selected().length));
    }
    function drawQueue(){
      progressText();
      const list=selected();
      body.append(progress,meter,scope(),...list.map(queueItem));
      directoryJump(list);
      queueFooter();
    }
    function changed(r){
      if(!active())return;
      persist();
      if(p.step!==3)return;
      if(r && (r.error || r.warning))alertMessage(tr(r.error || r.warning));
      const previous=slots.get(r);
      if(previous)previous.replaceWith(queueItem(r,selected().indexOf(r)));
      progressText();queueFooter();
      for(const b of nav.querySelectorAll('button'))b.disabled=running();
    }
    function run(one,continuing=false){if(!saving)return track(runQueue(one,continuing));}
    async function runQueue(one,continuing){
      const row=one && p.rows.includes(one)?one:null;
      if(!row && !selected().length){report('先勾选要精写的条目。');return;}
      report();
      if(p.step!==3)navigate(3);
      try{
        if(continuing)await queue.continueEntry(row.id);
        else if(row)await queue.rewrite(row.id);
        else await queue.run();
      }catch(e){report(e);}
    }

    function checks(){
      const result=core().health(p,lib()),card=chosenCard(),bound=card && root.TAEntryImpact.cardBook(card);
      const list=selected();
      const box=(key,items)=>{
        const section=group('bp-box',node('h3',null,tr(key)+' · '+items.length));
        if(items.length)section.append(...items.map(text=>authored('p','bp-warning',text)));
        return section;
      };
      body.append(node('p','bp-muted',tr('bp.totals',result)),
        grid(box('孤岛死条目',result.orphans),box('主关键词撞车',result.collisions.map(hit=>hit.key+' · '+hit.comments.join(' / '))),
          box('旧名残留',result.warnings.map(hit=>hit.comment+' · '+hit.from+' @'+(hit.start+1)))));
      if(result.unfinished)body.append(node('p','bp-warning',tr('bp.unfinished',{count:result.unfinished})));
      const unresolved=list.some(r=>r.source==='preset' && core().residues(r).length);
      if(unresolved)
        body.append(node('p','bp-warning',tr('请先处理预设中残留的旧名。')));
      const preview=group('bp-box',authored('h3',null,p.title));
      for(const r of list){
        const item=node('details');
        item.append(authored('summary',null,[r.comment,r.locked?tr('已锁定'):''].filter(Boolean).join(' · ')),
          authored('pre',null,r.content));preview.append(item);
      }
      body.append(preview);
      let binding=bound!=null?'':card?'replace':'keep';
      const save=button('commit','收入资料库',()=>apply(binding,bound),true);
      const update=()=>{
        save.disabled=unresolved || !list.length || !!result.unfinished || !target && !binding;
        save.textContent=tr(target?'合并追加到当前世界书':
          binding==='keep'?'收入资料库':'收入资料库并绑定角色卡');
      };
      if(card && !target){
        const modes=bound!=null?[['',tr('请选择更新绑定或保留原绑定。')],['replace',tr('更新绑定为新书')],['keep',tr('保留原绑仅入库')]]:
          [['replace',tr('将新世界书关联到角色卡')],['keep',tr('仅收入资料库')]];
        body.append(authored('strong',null,card.name),field('角色卡绑定',select('bind',binding,modes,value=>{
          binding=value;update();
        })));
        if(bound!=null)body.append(authored('p','bp-muted',tr('当前世界书')+' · '+(find(lib().worldBooks,bound)?.name ?? bound)));
      }
      update();footer.append(button('back','上一步',()=>navigate(3)),save);
    }
    async function apply(bind,expectedBinding){
      if(running() || receipt)return;
      report();saving=true;panel.inert=true;
      try{
        await settled();
        if(checkpointBlocked)return;
        receipt=await core().commit(p,{bind,expectedBinding});
        if(!active())return;
        try{core().clear(p);await settled();}catch(e){report(e);}
      }catch(e){report(e);}
      finally{panel.inert=false;saving=false;paint();}
    }
    async function undo(){
      if(running() || !receipt)return;
      report();saving=true;panel.inert=true;
      try{
        await core().undo(receipt);
        receipt=null;persist('undo');await settled();
      }catch(e){report(e);}
      finally{panel.inert=false;saving=false;paint();}
    }
    function paint(){
      if(!active())return;
      badge?.();updateDock();slots.clear();
      const top=body.scrollTop;
      body.replaceChildren();nav.replaceChildren();footer.replaceChildren();
      if(receipt){
        body.append(node('h3',null,tr('蓝图已收入资料库')),authored('p',null,p.title));
        // Both actions revalidate against the current library. A commit
        // may have replaced the book before the shell's next render.
        const revert=button('undo','撤销蓝图入库',undo),finish=button('finish','完成',requestClose,true);
        revert.dataset.currentLibrary=finish.dataset.currentLibrary='';
        footer.append(revert,finish);
        return;
      }
      for(const [i,key] of steps.entries()){
        const item=button('step',key,()=>navigate(i+1),false,running());
        item.textContent=(i+1)+' · '+tr(key);item.dataset.bpStep=i+1;
        if(i+1===p.step)item.setAttribute('aria-current','step');nav.append(item);
      }
      if(outlineRequest){
        body.append(node('p','bp-muted',tr('正在生成目录蓝图…')));
        footer.append(button('stop','停止',stop));return;
      }
      if(p.step===1)footer.append(button('clear','清空另起',fresh));
      try{
        [setup,table,drawQueue,checks][p.step-1]();
      }catch(e){
        report(e);
        if(!footer.querySelector('[data-bp="clear"]'))footer.append(button('clear','清空另起',fresh));
      }
      body.scrollTop=top;
    }
    try{restorable=core().load();}
    catch(e){report(e);offerRecovery();return panel;}
    if(restorable)offerRecovery();else start();
    updateDock();return panel;
  }
  root.TAWorldBlueprintPanel={open,mountStudio,setupEntry,setTestEnabled,syncStage,mountActive,reset};
})(globalThis);
