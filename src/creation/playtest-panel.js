/* The tab owns a single conversation. A request outlives its panel, never its session. */
(function(root){
  'use strict';
  const key='quilvori-playtest.v1', core=root.TAPlaytest;
  const ui=()=>root.TAUI, model=()=>root.NIJANModel, library=()=>ui().state.lib;
  const tr=(key,vars)=>ui().t(key,vars), t=(key,vars)=>tr('playtest.'+key,vars);
  const byId=(rows,id)=>root.TAStore.byId(rows,id);
  const panel=()=>document.querySelector('[data-playtest-panel]');
  let session=null,input='',editing=null,beforeEdit='',issue='',cacheIssue='',timer=null,job=null,saving=false,view='next';
  let raw=false,direct=false,filters={regex:[],quick:[]},disposeDisplay,profileId='';
  let radar={};
  function persist(){
    clearTimeout(timer);timer=null;
    if(!session)return;
    try{sessionStorage.setItem(key,JSON.stringify({session,input,editing,beforeEdit,issue,filters}));cacheIssue='';}
    catch{cacheIssue='playtest.cacheFull';}
    panel()?.paintNotices();
  }
  function schedulePersist(){clearTimeout(timer);timer=setTimeout(persist,200);}
  function bookDefaults(book){return {budget:Number(book?.stBookFields?.token_budget ?? 2048),
    scanDepth:Number(book?.stBookFields?.scan_depth ?? 2),recursion:!!book?.stBookFields?.recursive_scanning};}
  function linkedBook(card){return byId(library().worldBooks,card?.embeddedBookId ?? card?.source?.embeddedBookId);}
  function initialize(preferredCardId){
    if(session)return;
    try{
      const cached=sessionStorage.getItem(key);
      if(cached){
        const value=JSON.parse(cached);
        if(!value || !core.validSession(value.session))throw Error();
        session=value.session;input=typeof value.input==='string'?value.input:'';
        editing=Number.isInteger(value.editing) && session.messages[value.editing]?value.editing:null;
        beforeEdit=editing!==null && typeof value.beforeEdit==='string'?value.beforeEdit:'';
        issue=typeof value.issue==='string'?value.issue:'';
        for(const kind of ['regex','quick']){
          const rows=value.filters?.[kind],works=kind==='regex'?library().regexScripts:library().quickReplySets;
          if(Array.isArray(rows))filters[kind]=rows.filter(row=>typeof row?.checked==='boolean' && byId(works,row.id));
        }
        view=!input && editing===null && session.lastInspection?'sent':'next';return;
      }
    }catch{cacheIssue='playtest.cacheRead';}
    const card=byId(library().characters,preferredCardId),book=linkedBook(card);
    const limits=model().capabilities(profileId);
    session=core.createSession({bookId:book?.id,contextWindow:limits.manual || limits.context || 8192,...bookDefaults(book)},card);
  }
  function reset(){
    radar={};
    disposeDisplay?.();raw=direct=false;filters={regex:[],quick:[]};profileId='';
    const previous=job;job=null;previous?.controller.abort();
    clearTimeout(timer);timer=null;session=null;editing=null;input=beforeEdit=issue=cacheIssue='';view='next';
    try{sessionStorage.removeItem(key);}catch{cacheIssue='playtest.cacheFull';}
  }
  function redraw(){const host=panel();if(host)mount(host);}
  function canSend(){const api=model(),state=api.credentialStatus();return !state.locked && !state.opening && api.configured(profileId);}
  function updateBadge(){
    const tab=document.querySelector('.ai-mode-tabs [data-mode="playtest"]');
    if(tab){tab.dataset.running=String(!!job);if(job)tab.setAttribute('aria-label',t('running'));else tab.removeAttribute('aria-label');}
  }
  function nextState(){
    if(editing!==null && input.trim())return core.editMessage(session,editing,input);
    return input.trim() ? core.appendUser(session,input) : session;
  }
  async function send(regenerate=false){
    if(job || saving || editing!==null || !canSend())return;
    let base,built,inspection;
    try{
      base=regenerate?core.regenerateState(session):nextState();
      if(base.messages.at(-1)?.role!=='user')throw Error('playtest.empty');
      built=core.buildTurn(base,library(),model().load(profileId));inspection=core.inspect(built);
    }catch(error){issue=tr(error.message);panel()?.paintNotices();return;}
    if(!regenerate){session=base;input='';}
    issue='';view='sent';
    const active={controller:new AbortController(),inspection,output:'',reasoning:'',regenerate};
    job=active;persist();redraw();updateBadge();
    function progress(event){
      if(job!==active || event.detail!==model().recordFor(active.controller.signal))return;
      active.output=event.detail.output;active.reasoning=event.detail.reasoning;
      panel()?.paintStream();
    }
    root.addEventListener('nijan-task',progress);
    try{
      const result=await model().chat(built.modelMessages,{signal:active.controller.signal,profileId,label:t('tab'),scopeSummary:t('scope'),
        sampling:built.sampling});
      if(job!==active)return;
      session=regenerate ? core.addSwipe(session,built,result.text,result.record.reasoning,inspection)
        : core.finishTurn(base,built,result.text,result.record.reasoning,inspection);
      if(!panel())ui().toast(t('ready'),{id:'playtest-result',kind:'success',
        action:{label:t('return'),onClick:()=>root.NIJANStudio.openPlaytest()}});
    }catch(error){
      if(job!==active)return;
      issue=error.message;view=session.lastInspection && regenerate?'sent':'next';
      if(!panel())ui().toast(issue,{id:'playtest-result',kind:'warning',action:{label:t('return'),onClick:()=>root.NIJANStudio.openPlaytest()}});
    }finally{
      root.removeEventListener('nijan-task',progress);
      if(job===active){job=null;persist();redraw();updateBadge();}
    }
  }
  function errorToast(error){ui().toast(tr(error.message),{kind:'error'});}
  async function restart(selection,card){
    const expected=session;
    try{
      if(editing!==null || beforeEdit.trim() || input.trim() || session.messages.some(m=>!m.greeting)){
        const answer=await ui().ask({title:t('restart'),body:t('restartConfirm'),
          actions:[{id:'cancel',label:tr('取消')},{id:'restart',label:t('restart'),kind:'btn-primary'}]});
        if(answer!=='restart' || expected!==session || job || saving){redraw();return;}
      }
      if(card && !byId(library().characters,card.id)){errorToast(Error('playtest.stale'));redraw();return;}
      direct=false;
      if(!root.TAStore.sameId(card?.id,session.cardId))filters.quick=[];
      session=core.createSession(selection,card);radar.tracker?.clear();
      input=beforeEdit=issue='';editing=null;view='next';persist();redraw();
    }catch(error){errorToast(error);redraw();}
  }
  async function saveCase(){
    const owner=session,last=owner.turns.at(-1);
    if(!last || !owner.lastInspection || job || saving || view!=='sent')return;
    saving=true;redraw();
    try{
      if(!await ui().flush() || session!==owner)throw Error('playtest.stale');
      const lib=library(),book=byId(lib.worldBooks,last.bookId);
      if(!book)throw Error('playtest.stale');
      if(byId(lib.dialogueTests,last.savedId))return;
      const test=core.toDialogueTest(owner,last,book,root.TAStore.uid);
      if(byId(lib.dialogueTests,test.id))throw Error('playtest.stale');
      const candidate={...lib,dialogueTests:[...lib.dialogueTests,test]};
      root.TAStore.verify(candidate);
      // Appending also changes the collection's order, as in the world editor's new-case path.
      await ui().commitLibrary(candidate);
      if(session===owner){session=core.markCaseSaved(owner,test.id);persist();}
      ui().toast(t('saved',{name:test.name}),{kind:'success'});
    }catch(error){errorToast(error);}
    finally{saving=false;redraw();}
  }
  async function reviewExample(owner,index,options){
    const content=el('div'),preview=el('div'),user=authored('textarea'),assistant=authored('textarea');
    user.value=owner.messages[index-1].content;assistant.value=owner.messages[index].content;
    user.rows=3;assistant.rows=5;user.dataset.exampleRole='user';assistant.dataset.exampleRole='assistant';
    preview.dataset.examplePreview='';preview.setAttribute('aria-live','polite');
    content.append(field(tr('persona.userRole'),user),field(tr('persona.assistantRole'),assistant),preview);
    const answer=ui().ask({title:tr('收进对话示例'),body:t('exampleSplit'),content,actions:[
      {id:'cancel',label:tr('取消')},{id:'save-example',label:tr('收进对话示例'),kind:'btn-primary'}]});
    const confirm=content.parentElement.querySelector('[data-act=save-example]');
    function update(){
      confirm.disabled=true;
      options.user=user.value;options.assistant=assistant.value;
      const {parsed,safe}=core.previewExample(owner,index,options);
      preview.replaceChildren();
      for(const {role,content} of parsed)
        preview.append(el('strong',tr('persona.'+role+'Role')),authored('pre',content,'ctx-prose'));
      confirm.disabled=!safe;
    }
    user.oninput=assistant.oninput=update;update();
    return await answer==='save-example';
  }
  async function saveExample(index,card){
    if(job || saving || editing!==null || card.lockedFields?.includes('mes_example') || !root.TAStore.sameId(card.id,session.cardId))return;
    const owner=session,expected=structuredClone(card);
    saving=true;redraw();
    try{
      const options={card:expected,persona:structuredClone(byId(library().personas,owner.personaId))};
      if(!core.previewExample(owner,index,options).safe && !await reviewExample(owner,index,options))return;
      if(!await ui().flush() || session!==owner)throw Error('playtest.stale');
      const lib=library(),current=byId(lib.characters,owner.cardId);
      if(current?.lockedFields?.includes('mes_example'))throw Error('已锁定，点击解锁后手改');
      if(!root.TAStore.sameValue(current,expected) || !root.TAStore.sameValue(byId(lib.personas,owner.personaId),options.persona))
        throw Error('资料库已变化，请重新打开。');
      const updated={...current,mes_example:core.appendExample(owner,index,current.mes_example,options),updatedAt:new Date().toISOString()};
      const next={...lib,characters:lib.characters.map(row=>root.TAStore.sameId(row.id,current.id)?updated:row)};
      await root.TAHistory.commitWorks(next,[['characters',expected]],{reason:'收进对话示例前',
        historyRequired:true,recordChanges:true,scopes:[['characters',current.id]]});
      ui().toast(tr('已收进角色卡的对话示例，可在角色卡历史中撤销。'),{kind:'success'});
    }catch(error){errorToast(error);}
    finally{saving=false;redraw();}
  }
  async function switchSwipe(index,choice){
    if(job || saving || editing!==null)return;
    const owner=session;
    if(index<owner.messages.length-1){
      const answer=await ui().ask({title:tr('切换候选回复'),body:tr('切换这条回复会删除后续对话和候选回复。继续吗？'),
        actions:[{id:'cancel',label:tr('取消')},{id:'switch',label:tr('切换候选回复'),kind:'btn-primary'}]});
      if(answer!=='switch' || owner!==session || job || saving || editing!==null)return;
    }
    try{
      session=core.selectSwipe(owner,index,choice);view=session.lastInspection?'sent':'next';issue='';persist();redraw();
    }catch(error){errorToast(error);}
  }
  function el(tag,text,cls){
    const node=document.createElement(tag);if(text!=null)node.textContent=text;if(cls)node.className=cls;return node;
  }
  function authored(tag,text,cls){const node=el(tag,text,cls);node.dataset.noTranslate='';return node;}
  function action(id,title,fn,cls='btn btn-small'){
    const node=el('button',title,cls);node.type='button';node.dataset.playtestAction=id;node.onclick=fn;return node;
  }
  function field(title,control){const label=el('label',null,'field');label.append(el('span',title,'field-label'),control);return label;}
  function opt(select,value,label,raw=false){
    const node=raw?authored('option',label):el('option',label);node.value=String(value);select.add(node);
  }
  function picker(id,rows,selected){
    const select=el('select'),names=root.TAWorkRelations.duplicateNames(rows);select.dataset.playtestPick=id;
    opt(select,'',tr('不选用'));for(const row of rows)opt(select,row.id,root.TAWorkPage.itemLabel(row,names),true);
    select.value=String(selected ?? '');select.disabled=!!job || saving;return select;
  }
  function details(title,open=false){const node=el('details');node.append(el('summary',title));node.open=open;return node;}
  function updateSelection(changes){
    if(job || saving)return;
    session={...session,...changes};view='next';issue='';persist();redraw();
  }
  function applyJump(work){
    if(!work)return;
    if(job || saving){ui().toast(tr('已有任务正在运行，可先打开其他栏目。'),{kind:'warning'});return;}
    const lib=library();
    const explicitCardId=work.cardId ?? (work.kind==='character'?work.id:null);
    const bookId=work.bookId ?? (work.kind==='book'?work.id:null);
    const personaId=work.personaId ?? (work.kind==='persona'?work.id:null);
    const explicitCard=byId(lib.characters,explicitCardId),persona=byId(lib.personas,personaId);
    const preset=work.presetKind==='native'?byId(lib.chatPresets,work.presetId):null;
    const scope=preset?.prompt_order.find(row=>root.TAStore.sameId(row.character_id,work.scopeId));
    if((explicitCardId!=null && !explicitCard) || (bookId!=null && !byId(lib.worldBooks,bookId)) || (personaId!=null && !persona) ||
        (work.presetKind==='native' && (!preset?.prompt_order.length || (work.scopeId!=null && !scope))))return errorToast(Error('playtest.stale'));
    initialize(explicitCardId);
    // A book jump inherits the restored session, even if its old card is gone.
    const inheritCard=explicitCardId==null && !preset;
    const card=inheritCard?byId(lib.characters,session.cardId):explicitCard;
    const changed=!inheritCard && (card?!root.TAStore.sameId(card.id,session.cardId):session.cardId!=null);
    const manual=bookId!=null || session.manualBook;
    const book=manual?byId(lib.worldBooks,bookId ?? session.bookId):linkedBook(card);
    const changes={cardId:card?.id ?? null,manualBook:manual,bookId:book?.id ?? null};
    if(!root.TAStore.sameId(session.bookId,book?.id) && (session.bookId!=null || book))Object.assign(changes,bookDefaults(book));
    if(persona)changes.personaId=persona.id;
    if(preset)Object.assign(changes,{presetKind:'native',presetId:preset.id,
      scopeId:scope?.character_id ?? preset.meta.activeScopeId ?? preset.prompt_order[0]?.character_id ?? null});
    if(changed)return restart({...session,...changes,greetingIndex:0},card);
    updateSelection(changes);
  }
  function tunePreset(){
    if(job || saving || session.presetKind!=='native' || !byId(library().chatPresets,session.presetId))return;
    const {cardId,bookId,personaId,scopeId,messages}=session;
    const sample=messages.findLast(message=>message.role==='assistant' && !message.greeting)?.content;
    root.TAChatPresetPanel.openPreset(session.presetId,{assistant:'prescribe',cardId,bookId,personaId,scopeId,sample});
  }
  function controls(lib){
    const box=el('section',null,'playtest-config assembler-pickers'),card=byId(lib.characters,session.cardId);
    const cardPick=picker('card',lib.characters,session.cardId),bookPick=picker('book',lib.worldBooks,session.bookId);
    cardPick.onchange=()=>{
      const next=byId(lib.characters,cardPick.value),book=session.manualBook?byId(lib.worldBooks,session.bookId):linkedBook(next);
      void restart({...session,cardId:next?.id ?? null,bookId:book?.id ?? null,greetingIndex:0,...bookDefaults(book)},next);
    };
    const bookGroup=el('div',null,'assembler-book-field');
    bookPick.onchange=()=>{const next=byId(lib.worldBooks,bookPick.value);updateSelection({bookId:next?.id ?? null,manualBook:true,...bookDefaults(next)});};
    const follow=action('follow',tr('assembler.follow'),()=>{
      const next=linkedBook(card);updateSelection({bookId:next?.id ?? null,manualBook:false,...bookDefaults(next)});
    });
    follow.disabled=!session.manualBook || !!job || saving;bookGroup.append(field(tr('世界书'),bookPick),follow);
    box.append(field(tr('角色卡'),cardPick),bookGroup);
    const persona=picker('persona',lib.personas,session.personaId);
    persona.onchange=()=>updateSelection({personaId:byId(lib.personas,persona.value)?.id ?? null});
    const [preset,scopes]=root.TAContextAssemblerPanel.presetControls(lib,session,'playtest',updateSelection,!!job || saving);
    const presetGroup=el('div',null,'assembler-book-field');
    presetGroup.append(preset);
    if(session.presetKind==='native' && byId(lib.chatPresets,session.presetId)){
      const tune=action('tune-preset',tr('去改这套预设'),tunePreset);
      tune.disabled=!!job || saving;presetGroup.append(tune);
    }
    box.append(field(tr('assembler.persona'),persona),presetGroup,scopes);
    const greetings=core.greetingsOf(card),g=el('select');g.dataset.playtestPick='greeting';
    if(!greetings.length)opt(g,'',tr('不选用'));
    for(const item of greetings)opt(g,item.index,item.index?tr('assembler.alternate',{n:item.index}):tr('assembler.greeting'));
    g.value=String(session.greetingIndex);g.disabled=!greetings.length || !!job || saving;
    g.onchange=()=>restart({...session,greetingIndex:Number(g.value)},card);box.append(field(tr('assembler.greeting'),g));
    for(const [id,title,min,max] of [['contextWindow',tr('assembler.window'),1],['budget',tr('世界书预算（token）'),0],['scanDepth',tr('扫描最近消息数'),0,1000]]){
      const control=el('input');control.type='number';control.min=min;control.step='1';if(max!==undefined)control.max=max;
      control.value=session[id];control.dataset.playtestParam=id;control.disabled=!!job || saving;
      control.oninput=()=>{
        const value=control.valueAsNumber;
        if(!Number.isSafeInteger(value) || !control.validity.valid)return;
        session={...session,[id]:value};view='next';schedulePersist();panel()?.scheduleInspection();
      };
      control.onchange=()=>{control.value=session[id];};box.append(field(title,control));
    }
    const recursive=el('input');recursive.type='checkbox';recursive.checked=session.recursion;recursive.dataset.playtestParam='recursion';
    recursive.disabled=!!job || saving;recursive.onchange=()=>updateSelection({recursion:recursive.checked});
    const label=el('label',null,'check');label.append(recursive,el('span',tr('递归扫描')));box.append(label);
    return box;
  }
  // Only explicit choices override the links of the current card and book.
  function checklist(kind,rows,linked,change,allowed=()=>true){
    const box=details(tr(kind==='regex'?'试聊启用资料库正则':'试聊快捷回复集')),list=el('div',null,'playtest-options');
    box.className='assembler-fold';box.hidden=!rows.length;
    if(kind==='regex')box.dataset.playtestRegexPicker='';
    else box.dataset.playtestQuickPicker='';
    const count=el('small',null,'help'),selected=()=>rows.filter(row=>allowed(row) && (byId(filters[kind],row.id)?.checked ?? linked(row)));
    const refresh=()=>{count.textContent=' · '+selected().length+' / '+rows.length;};
    box.firstChild.append(count);box.append(list);
    for(const row of rows){
      const label=el('label',null,'check'),check=el('input');check.type='checkbox';
      if(kind==='regex')check.dataset.playtestRegex=row.id;
      else check.dataset.playtestQuickSet=row.id;
      check.disabled=!allowed(row);
      check.checked=!check.disabled && (byId(filters[kind],row.id)?.checked ?? linked(row));
      check.onchange=()=>{
        filters[kind]=filters[kind].filter(item=>!root.TAStore.sameId(item.id,row.id));
        filters[kind].push({id:row.id,checked:check.checked});
        refresh();schedulePersist();change();
      };
      label.append(check,authored('span',(kind==='regex'?row.scriptName:row.name) || String(row.id)));
      if(linked(row))label.append(el('small',tr('已关联作品'),'help'));
      list.append(label);
    }
    refresh();return {box,selected};
  }
  function quickReplies(lib,card,book,compose){
    const linked=set=>root.TAStore.sameId(set.workSource?.characterId,card?.id) || root.TAStore.sameId(set.workSource?.bookId,book?.id);
    const picker=checklist('quick',lib.quickReplySets,linked,refresh);
    const bar=el('div',null,'playtest-replies'),buttons=el('div',null,'row'),label=el('label',null,'check'),sendNow=el('input');
    sendNow.type='checkbox';sendNow.dataset.playtestDirect='';sendNow.checked=direct;
    sendNow.onchange=()=>{direct=sendNow.checked;};
    label.append(sendNow,el('span',tr('点击直接发送')));bar.append(buttons,label);
    function connection(ok){
      sendNow.disabled=!ok || !!job || saving || editing!==null;
      for(const button of buttons.children)button.disabled=!!job || saving || editing!==null;
    }
    function refresh(){
      buttons.replaceChildren();
      for(const set of picker.selected())for(const reply of set.replies){
        if(reply.stSettings?.isHidden===true || !reply.message?.trim())continue;
        const button=action('quick-reply',reply.label || reply.title || reply.message,()=>{
          if(job || saving || editing!==null)return;
          const persona=byId(lib.personas,session.personaId),player=persona && root.TAPersonas.writing(persona);
          const message=reply.message.replace(/\{\{(char|user)\}\}/gi,(_,key)=>key.toLowerCase()==='char'?card?.name || 'Character':player?.name || 'User');
          compose.value+=(compose.value && !compose.value.endsWith('\n')?'\n':'')+message;
          compose.dispatchEvent(new Event('input',{bubbles:true}));
          if(direct && set.stSettings?.disableSend!==true && canSend())void send();
          else compose.focus();
        });
        button.dataset.noTranslate='';button.title=reply.title || reply.message;buttons.append(button);
      }
      bar.hidden=!buttons.childElementCount;connection(canSend());
    }
    refresh();return {bar,picker:picker.box,connection};
  }
  function expressionPreview(rows,transcript){
    const box=el('section',null,'playtest-expressions');
    box.hidden=!rows.length;
    if(!rows.length)return {box,update(){}};
    const portrait=authored('img'),buttons=el('div',null,'playtest-expression-options'),caption=authored('strong');
    portrait.dataset.playtestPortrait='';portrait.decoding='async';
    buttons.setAttribute('role','group');buttons.setAttribute('aria-label',tr('手动预览表情'));
    caption.setAttribute('aria-live','polite');
    const match=core.expressionMatcher(rows);
    let selected;
    function paint(row){
      if(!row || row===selected)return;
      selected=row;
      portrait.src=row.dataUrl;portrait.alt=caption.textContent=row.tag ?? row.label;
      for(const [index,button] of [...buttons.children].entries()){
        button.setAttribute('aria-pressed',String(rows[index]===row));
      }
    }
    const counts=new Map();
    for(const row of rows)counts.set(row.tag ?? row.label,(counts.get(row.tag ?? row.label) || 0)+1);
    for(const row of rows){
      const tag=row.tag ?? row.label;
      const button=action('expression',counts.get(tag)>1?row.file:tag,()=>paint(row));
      button.dataset.noTranslate='';button.dataset.playtestExpression=tag;button.title=row.file;
      buttons.append(button);
    }
    const info=el('div'),head=el('div',null,'row');
    head.append(el('span',tr('表情预览'),'help'),caption);
    info.append(head,buttons,el('small',tr('点击标签预览。角色回复中的表情标记会自动切换立绘。'),'help'));
    box.append(portrait,info);
    const latest=transcript.slice().reverse().find(row=>row.message.role==='assistant' && match(row.message.content));
    paint(latest && match(latest.message.content) || rows.find(r=>r.fallback) || rows.find(r=>r.label==='neutral') || rows[0]);
    return {box,update:text=>paint(match(text))};
  }

  function applies(script,role,depth){
    if(!script || script.disabled || typeof script.findRegex!=='string' || !script.findRegex)return false;
    // Legacy local scripts may omit both flags. A native display script can target prompts as well.
    if(!script.markdownOnly && (script.promptOnly || script.markdownOnly===false))return false;
    if(depth!==undefined && (script.minDepth!=null && script.minDepth>=-1 && depth<script.minDepth ||
        script.maxDepth!=null && script.maxDepth>=0 && depth>script.maxDepth))return false;
    const p=script.placement;
    if(role==='user')return Array.isArray(p) && p.includes(1);
    const legacy=script.markdownOnly===undefined && script.promptOnly===undefined;
    return role==='assistant' && (Array.isArray(p) ? p.includes(2) || legacy && !p.length : legacy && p==null);
  }
  // The immutable message may move to a different depth as the conversation grows.
  // The display result and its HTML stay outside both session storage and buildTurn.
  const displayCache=new WeakMap();
  async function transform(runner,scripts,content,active){
    const errors=[];
    let hits=0,text=content;
    for(const script of scripts){
      if(!active())return;
      try{
        // Keep both capture substitution and trimming in the disposable Worker.
        const replacement={playtest:true,replaceString:String(script.replaceString ?? ''),
          trimStrings:Array.isArray(script.trimStrings)?script.trimStrings:[]};
        const sticker=script.workSource?.stickerPackId!=null || String(script.stId ?? script.id).startsWith('quilvori-sticker-');
        const parts=sticker?root.TAStatusPreview.markdownParts(text):[text];
        const trials=await runner.run(script.findRegex,parts.filter((_,i)=>!(i%2)),replacement);
        if(!active())return;
        const failed=trials.find(trial=>!trial.ok);
        if(failed)throw Error(failed.error);
        if(!trials.some(trial=>trial.matches.length))continue;
        hits++;
        text=sticker?parts.map((part,i)=>i%2?part:core.stickerBranches(trials[i/2].replaced)).join(''):trials[0].replaced;
        if(text.length>root.TAStatusPreview.inputLimit){
          text=text.slice(0,root.TAStatusPreview.inputLimit);
          errors.push(tr('预览已达到长度或复杂度上限。'));
          break;
        }
      }catch(error){
        if(!active())return;
        errors.push([script.scriptName,tr(error.message)].filter(Boolean).join(' · '));
      }
    }
    return {text,hits,errors};
  }
  function paintResult(row,result,expressions){
    const {box,message}=row,body=box.querySelector('.playtest-output');
    row.refreshMotion=null;
    body.replaceChildren();
    const plain=authored('p',message.content,'playtest-text'),preview=el('div');
    preview.append(plain);body.append(preview);
    if(!result || (!result.hits && !result.errors.length))return;
    const {hits,text,errors}=result,meta=el('div',null,'playtest-effects');
    if(hits){
      const label=el('small',t('hits',{n:hits}),'help');label.dataset.playtestHits=hits;
      const toggle=action('toggle-raw','',()=>{original=!original;paint();});
      let original=false;
      function paint(){
        toggle.textContent=tr(original?'渲染效果':'原始文本');
        row.refreshMotion=null;
        if(!original && /<[a-z][\w:-]*(?=[\s/>])/i.test(text)){
          const frame=authored('iframe',null,'playtest-preview');
          frame.setAttribute('sandbox','');frame.setAttribute('referrerpolicy','no-referrer');
          frame.title=tr('状态栏渲染预览');
          row.refreshMotion=()=>{frame.srcdoc=core.stickerDocument(text,expressions,document.documentElement.dataset.motion);};
          row.refreshMotion();preview.replaceChildren(frame);
        }else{
          plain.textContent=original?message.content:text;preview.replaceChildren(plain);
        }
      }
      meta.append(label,toggle);paint();
    }
    body.append(meta);
    for(const error of errors){
      const note=authored('small',error);note.dataset.playtestError='';meta.append(note);
    }
  }
  function displayTools(history,rows,lib,card,book,expressions){
    const embedded=card?.stMetadata?.extensions?.regex_scripts;
    const managed=lib.regexScripts.filter(script=>script.workSource?.stickerPackId!=null);
    // When the current card has its own exported copy, prefer the live workshop link.
    const local=(Array.isArray(embedded)?embedded:[]).filter(item=>!root.TAStSyncMerge.stickerParts(item) ||
      !managed.some(script=>root.TAStore.sameId(script.workSource.characterId,card?.id) &&
        root.TAStore.sameId(item.id,script.stId ?? script.id)));
    const available=lib.regexScripts.filter(script=>(applies(script,'assistant') || applies(script,'user')) &&
      !local.some(item=>root.TAStore.sameId(item?.id,script.id)));
    const prepared=new Map();
    let stale=false;
    for(const script of managed){
      try{
        const copy=core.stickerScript(lib,card,book,script);
        if(copy)prepared.set(script,copy);
      }catch{stale=true;}
    }
    const picker=checklist('regex',available,row=>prepared.has(row),render,
      row=>row.workSource?.stickerPackId==null || prepared.has(row));
    const modes=el('div',null,'playtest-modes'),runners=[];
    for(const id of ['rendered','raw']){
      const button=action(id,tr(id==='raw'?'原始文本':'渲染效果'),()=>{raw=id==='raw';render();});modes.append(button);
    }
    if(stale){
      const warning=el('small',tr('添加、改名或删除后，请重新生成贴纸规则。'),'help');
      warning.setAttribute('role','alert');modes.append(warning);
    }
    let generation=0;
    function cancel(){
      generation++;
      for(const runner of runners)runner.cancel();
      runners.length=0;
    }
    function render(){
      cancel();
      for(const button of modes.querySelectorAll('button')){
        const pressed=(button.dataset.playtestAction==='raw')===raw;
        button.setAttribute('aria-pressed',String(pressed));button.classList.toggle('btn-primary',pressed);
      }
      const scripts=[...picker.selected().map(row=>prepared.get(row) ?? row),...local],queue=[],current=generation;
      const active=()=>current===generation && history.isConnected;
      const options=JSON.stringify(scripts.map(s=>s && [s.scriptName,s.findRegex,s.replaceString,s.disabled,s.placement,
        s.markdownOnly,s.promptOnly,s.minDepth,s.maxDepth,s.trimStrings,s.stId ?? s.id,s.workSource?.stickerPackId]));
      for(const [index,row] of rows.entries()){
        const {message,box}=row,depth=rows.length-1-index;
        const chain=raw?[]:scripts.filter(script=>applies(script,message.role,depth));
        const signature=root.TAI18n.prefs.lang+'/'+depth+'/'+options,cached=displayCache.get(message);
        const result=chain.length && cached?.signature===signature?cached.result:null;
        paintResult(row,result,expressions);
        const pending=!!chain.length && !result;box.setAttribute('aria-busy',String(pending));
        if(pending)queue.push({row,chain,signature});
      }
      // Keep timeouts local to one message. Bound concurrency and start with the newest reply.
      async function run(runner){
        while(active() && queue.length){
          const {row,chain,signature}=queue.pop();
          const result=await transform(runner,chain,row.message.content,active);
          if(!active())return;
          if(!result.errors.length)displayCache.set(row.message,{signature,result});
          const atEnd=history.scrollHeight-history.scrollTop-history.clientHeight<40;
          paintResult(row,result,expressions);row.box.setAttribute('aria-busy','false');
          if(atEnd)history.scrollTop=history.scrollHeight;
        }
      }
      const count=Math.min(2,queue.length);
      for(let i=0;i<count;i++){
        const runner=root.TARegexRunner.createRunner();runners.push(runner);void run(runner);
      }
    }
    const observer=new MutationObserver(records=>{
      if(!history.isConnected){dispose();return;}
      if(records.some(record=>record.attributeName==='data-motion'))for(const row of rows)row.refreshMotion?.();
    });
    function dispose(){
      observer.disconnect();cancel();
      if(disposeDisplay===dispose)disposeDisplay=null;
    }
    disposeDisplay=dispose;
    observer.observe(document.documentElement,{attributes:true,attributeFilter:['data-motion']});
    observer.observe(document.body,{childList:true,subtree:true});
    return {picker:picker.box,modes,render};
  }
  function transcriptMessage(message,index,card){
    const box=el('article',null,'playtest-message');box.dataset.role=message.role;
    const heading=el('div',null,'playtest-message-head');
    heading.append(el('strong',tr('persona.'+message.role+'Role')));
    if(index!==null){
      const busy=!!job || saving || editing!==null;
      if(message.swipes){
        const current=message.swipeIndex,total=message.swipes.length,group=el('div',null,'playtest-swipes');
        const prev=action('swipe-prev','‹',()=>switchSwipe(index,current-1)),next=action('swipe-next','›',()=>switchSwipe(index,current+1));
        prev.setAttribute('aria-label',tr('上一个候选回复'));next.setAttribute('aria-label',tr('下一个候选回复'));
        prev.disabled=busy || current===0;next.disabled=busy || current===total-1;
        const counter=el('span',(current+1)+' / '+total);counter.dataset.playtestSwipe='';
        group.append(prev,counter,next);heading.append(group);
      }
      if(card && message.role==='assistant' && !message.greeting && session.messages[index-1]?.role==='user'){
        const save=action('save-example',tr('收进对话示例'),()=>saveExample(index,card));
        const locked=card.lockedFields?.includes('mes_example');
        save.disabled=busy || !!locked;
        if(locked)save.title=tr('已锁定，点击解锁后手改');
        heading.append(save);
      }
      const edit=action('edit-message',tr('编辑'),()=>startEdit(index));edit.disabled=!!job || saving;edit.dataset.index=index;heading.append(edit);
    }
    const thought=details(t('reasoning'));thought.className='playtest-reasoning';thought.hidden=!message.reasoning;
    thought.append(authored('pre',message.reasoning || ''));
    const output=el('div',null,'playtest-output');
    if(index===null)output.append(authored('p',message.content,'playtest-text'));
    box.append(heading,thought,output);return box;
  }
  function startEdit(index){
    if(job || saving || !session.messages[index])return;
    if(editing===null)beforeEdit=input;
    editing=index;input=session.messages[index].content;issue='';view='next';persist();redraw();
    panel()?.querySelector('[data-playtest-input]')?.focus();
  }
  function mount(host,preferredCardId){
    disposeDisplay?.();
    initialize(preferredCardId);
    const lib=library(),card=byId(lib.characters,session.cardId),book=byId(lib.worldBooks,session.bookId);
    const setup=controls(lib),layout=el('div',null,'playtest-layout'),left=el('section',null,'playtest-chat'),right=el('aside',null,'playtest-inspector');
    const history=el('div',null,'playtest-history');history.setAttribute('role','log');history.setAttribute('aria-label',tr('assembler.history'));
    const rows=[];
    session.messages.forEach((message,i)=>{
      if(job?.regenerate && i===session.messages.length-1 && message.role==='assistant')return;
      const box=transcriptMessage(message,i,card);history.append(box);rows.push({message,box});
    });
    let live=null;
    if(job){
      const record=model().recordFor(job.controller.signal);
      if(record){job.output=record.output;job.reasoning=record.reasoning;}
      live=transcriptMessage({role:'assistant',content:job.output,reasoning:job.reasoning},null);
      live.dataset.playtestLive='';history.append(live);
    }
    const notices=authored('p',null,'help playtest-notice');notices.setAttribute('role','status');
    const connection=el('div',null,'row'),connectionName=authored('span',null,'help');
    const profile=root.TAProfilePicker.create({profileId,disabled:!!job || saving,onChange:id=>{
      if(job || saving)return;
      const previous=model().capabilities(profileId),next=model().capabilities(id);
      profileId=id;
      // Preserve an author's custom estimate when changing the recipient.
      const auto=session.contextWindow===(previous.manual || previous.context || 8192);
      updateSelection(auto ? {contextWindow:next.manual || next.context || 8192} : {});
    }});
    const settings=action('settings',t('settings'),()=>document.querySelector('[data-shell=settings]')?.click());
    connection.append(profile,connectionName,settings);
    const compose=authored('textarea');compose.rows=3;compose.value=input;compose.dataset.playtestInput='';
    const expressions=core.expressionRows(lib,card,book),portrait=expressionPreview(expressions,rows);
    if(job)portrait.update(job.output);
    const display=displayTools(history,rows,lib,card,book,expressions),quick=quickReplies(lib,card,book,compose);
    const tools=el('div',null,'playtest-tools');tools.append(display.picker,quick.picker);
    tools.hidden=display.picker.hidden && quick.picker.hidden;
    connection.append(display.modes);
    const actions=el('div',null,'row');
    const submit=action('send',editing===null?t('send'):t('applyEdit'),()=>{
      if(editing===null){void send();return;}
      try{session=core.editMessage(session,editing,input);editing=null;input=beforeEdit;beforeEdit=issue='';view='next';persist();redraw();}catch(error){errorToast(error);}
    },'btn btn-primary');
    const cancelEdit=action('cancel-edit',tr('取消'),()=>{editing=null;input=beforeEdit;beforeEdit='';persist();redraw();});cancelEdit.hidden=editing===null;
    const stop=action('stop',tr('停止'),()=>job?.controller.abort()),again=action('regenerate',t('regenerate'),()=>send(true));
    const previous=action('edit',t('edit'),()=>startEdit(session.messages.length-1));
    const clear=action('restart',t('restart'),()=>restart(session,card));
    actions.append(submit,cancelEdit,stop,again,previous,clear);
    left.append(connection,portrait.box,history,notices,quick.bar,field(editing===null?t('input'):t('editing'),compose),actions);
    const lens=el('select');lens.dataset.playtestView='';opt(lens,'next',t('next'));opt(lens,'sent',t('sent'));
    const overview=el('div',null,'assembler-metrics'),categories=el('ul',null,'assembler-legend');
    const total=el('strong'),bar=el('div',null,'assembler-bar'),warning=el('p',null,'assembler-warning');
    bar.setAttribute('aria-hidden','true');warning.setAttribute('role','status');overview.append(total,bar,categories,warning);
    const source=details(t('messages')),sourceList=el('div');source.dataset.playtestMessages='';source.append(sourceList);
    const activation=details(tr('assembler.triggers'),true),items=el('div');activation.append(items);
    const story=el('section',null,'playtest-story'),caseButton=action('save-case',t('saveCase'),saveCase);
    const target=el('select');target.dataset.playtestTarget='';target.setAttribute('aria-label',t('target'));
    if(card){
      opt(target,'card',tr('角色卡')+' · '+card.name,true);
      opt(target,'opening',session.greetingIndex?tr('assembler.alternate',{n:session.greetingIndex}):tr('开场白'));
      for(const key of ['description','personality','scenario'])opt(target,key,tr(root.NIJANAI.CARD_FIELDS[key]));
    }
    if(book){
      opt(target,'book',tr('世界书')+' · '+book.name,true);
      for(const entry of book.entries)opt(target,'entry:'+entry.id,entry.comment || String(entry.id),true);
    }
    async function returnTo(choice,inspection){
      if(job || saving)return;
      try{
        if(!session)throw Error('playtest.missing');
        persist();
        await root.TASearch.open(core.editTarget(session,choice,inspection));
      }catch(error){errorToast(error);}
    }
    const editTarget=action('return',tr('返回修改'),()=>returnTo(target.value));
    const revise=action('revise',t('revise'),()=>{
      if(job || saving)return;
      persist();
      if(target.value==='card')root.NIJANStudio.openFor({kind:'character',cardId:card.id,referenceBookId:book?.id ?? null,fields:['description']});
      else if(book){const entry=target.value.startsWith('entry:')?byId(book.entries,target.value.slice(6)):null;
        root.NIJANStudio.openFor({kind:'world',bookId:book.id,entryId:entry?.id ?? null,referenceCardId:card?.id ?? null});}
    });
    const footer=el('div',null,'row playtest-footer');footer.append(caseButton,target,editTarget,revise);
    target.onchange=()=>{revise.hidden=['opening','description','personality','scenario'].includes(target.value);};
    if(card){
      const opening=action('return-opening',tr('返回修改')+' · '+
        (session.greetingIndex?tr('assembler.alternate',{n:session.greetingIndex}):tr('开场白')),()=>returnTo('opening'));
      opening.dataset.playtestReturnOpening='';opening.disabled=!!job || saving;left.append(opening);
    }
    const positionNote=el('small',tr('assembler.position9'),'help');positionNote.hidden=byId(lib.personas,session.personaId)?.position!==9;
    const status=root.TAPlaytestStatusPanel.create({card,messages:session.messages,busy:!!job || saving || editing!==null,
      commit(edit){
        if(job || saving || editing!==null || !status.isConnected)return;
        try{
          session=edit(session,byId(library().characters,session.cardId));
          view='next';issue='';persist();redraw();
          const newSource=panel()?.querySelector('[data-playtest-messages]');
          if(source.open && newSource)newSource.open=true;
          if(!cacheIssue)ui().toast(tr('已更新最新回复中的状态块。'),{kind:'success'});
          panel()?.querySelector('[data-playtest-action="status-apply"]')?.focus({preventScroll:true});
        }catch(error){errorToast(error);redraw();}
      },
    },{el,authored,action,details,field,opt,tr,t});
    right.append(el('h3',t('inspector')),field(t('view'),lens),overview,positionNote,source,status);
    root.TAClicheRadarPanel?.mountPlaytest(right,radar,()=>job?.regenerate?session.messages.slice(0,-1):session.messages);
    right.append(activation,story,footer);
    layout.append(left,right);host.replaceChildren(setup,tools,layout);display.render();
    let displayed=null,frame=null;
    const percent=new Intl.NumberFormat(root.TAI18n.prefs.lang,{style:'percent',maximumFractionDigits:1});
    host.paintNotices=()=>{notices.textContent=[issue,cacheIssue?tr(cacheIssue):'',job?t('running'):''].filter(Boolean).join(' · ');notices.hidden=!notices.textContent;};
    host.paintStream=()=>{
      if(!live || !job)return;
      const nearBottom=history.scrollHeight-history.scrollTop-history.clientHeight<40;
      live.querySelector('.playtest-text').textContent=job.output;
      portrait.update(job.output);
      const note=live.querySelector('details');note.hidden=!job.reasoning;note.querySelector('pre').textContent=job.reasoning;
      if(nearBottom)history.scrollTop=history.scrollHeight;
    };
    host.paintConnection=()=>{
      const ok=canSend(),busy=!!job || saving,last=session.messages.at(-1);
      quick.connection(ok);
      root.TAProfilePicker.refresh(profile,profileId,busy);
      connectionName.textContent=ok ? (profileId ? '' : model().load().model) : t('noModel');
      connectionName.hidden=!connectionName.textContent;settings.disabled=!!job;
      submit.disabled=busy || (editing===null && (!ok || (!input.trim() && last?.role!=='user'))) || (editing!==null && !input.trim());
      compose.disabled=busy;stop.hidden=!job;again.disabled=busy || editing!==null || !!input.trim() || !ok || last?.role!=='assistant' || last.greeting ||
        session.messages.at(-2)?.role!=='user';
      previous.disabled=busy || editing!==null || !session.messages.length;clear.disabled=busy;
      lens.disabled=!!job;lens.options[1].disabled=!job && !session.lastInspection;
      const sent=session.turns.at(-1),sentBook=byId(lib.worldBooks,sent?.bookId);
      caseButton.disabled=busy || view!=='sent' || !session.lastInspection || !sentBook || !!byId(lib.dialogueTests,sent?.savedId);
      target.disabled=editTarget.disabled=revise.disabled=busy || (!card && !book);
    };
    function drawMessages(){
      sourceList.replaceChildren();if(!source.open || !displayed)return;
      for(const m of displayed.modelMessages){
        const row=el('div');row.append(el('strong',tr('persona.'+m.role+'Role')),authored('pre',m.content,'ctx-prose'));sourceList.append(row);
      }
    }
    function drawEntries(){
      items.replaceChildren();if(!activation.open || !displayed || !session)return;
      items.append(el('p',tr('assembler.budgetUsed',{used:displayed.budgetUsed,limit:displayed.limit}),'help'));
      const rows=displayed.entries,sourceBook={bookId:displayed.bookId ?? (view==='sent'?session.turns.at(-1)?.bookId:session.bookId)};
      function group(key,title,list){
        const section=el('section');section.dataset.playtestGroup=key;
        section.append(el('h4',tr(title)+' · '+list.length));items.append(section);
        if(key==='verify')section.append(el('p',tr('正则、宏、概率和黏性等效果需在酒馆实际试聊确认。'),'help'));
        if(key==='skipped' && list.some(item=>item.reason==='超出预算'))
          section.append(el('p',tr('世界书预算不足，标为超出预算的条目未加入本次消息。'),'help'));
        let index=0;
        const more=action('more',tr('assembler.more'),next);
        function next(){
          more.remove();const end=Math.min(list.length,index+32);
          while(index<end){
            const item=list[index++],line=el('div',null,'playtest-hit');
            line.append(authored('strong',item.name));
            if(key!=='verify'){
              line.dataset.playtestHit=String(item.id);line.dataset.kind=item.kind;
              line.append(el('span',item.kind==='constant'?tr('恒定'):item.kind==='triggered'?t('triggered'):tr('未注入')));
              if(item.reason)line.append(el('small',tr(item.reason)));
              if(item.hits.length)line.append(authored('small',item.hits.join(', ')));
              if(item.tokens!==undefined)line.append(el('small',t('entryCost',{count:item.tokens})));
            }
            if(item.verify.length)line.append(el('small',tr('需在 SillyTavern 验证')+' · '+item.verify.map(v=>tr(v)).join(', ')));
            const edit=action('return-entry',tr('返回修改'),()=>returnTo('entry:'+item.id,sourceBook));
            edit.dataset.playtestReturnEntry=String(item.id);
            edit.disabled=!!job || saving || sourceBook.bookId==null;line.append(edit);section.append(line);
          }
          if(index<list.length)section.append(more);
        }
        next();
      }
      if(!rows.length)items.append(el('p',tr('本次本地模拟未选中条目。'),'help'));
      group('active','为什么出现这段',rows.filter(item=>item.kind!=='skipped'));
      group('skipped','本次没加载哪些内容',rows.filter(item=>item.kind==='skipped'));
      group('verify','需在 SillyTavern 验证',rows.filter(item=>item.verify.length));
    }
    function drawInspection(){
      let error='';
      try{displayed=job?.inspection || (view==='sent' && session.lastInspection) || core.inspect(core.buildTurn(nextState(),library()));}
      catch(e){displayed=null;error=tr(e.message);}
      lens.value=job?'sent':view;bar.replaceChildren();categories.replaceChildren();
      // A swipe may have been sent with a different book than the next-turn selection.
      const origin=!job && view==='sent' && session.lastInspection && byId(lib.worldBooks,session.turns.at(-1)?.bookId);
      caseButton.textContent=t('saveCase');
      if(origin && !root.TAStore.sameId(origin.id,book?.id))caseButton.append(authored('span',' · '+origin.name));
      total.textContent=displayed?t('usage',{used:displayed.totalTokens,limit:displayed.contextWindow}):error;
      warning.hidden=!displayed?.overLimit;warning.textContent=displayed?.overLimit?tr('assembler.over',{n:displayed.totalTokens-displayed.contextWindow}):'';
      for(const [key,stat] of Object.entries(displayed?.byCategory || {})){
        const segment=el('span');segment.dataset.category=key;segment.style.width=100*stat.share+'%';bar.append(segment);
        const legend=el('li'),swatch=el('i');swatch.dataset.category=key;
        legend.append(swatch,el('span',tr('assembler.'+key)),el('small',stat.tokens+' · '+percent.format(stat.share)));categories.append(legend);
      }
      drawMessages();drawEntries();host.paintConnection();
    }
    source.ontoggle=drawMessages;activation.ontoggle=drawEntries;
    lens.onchange=()=>{view=lens.value;drawInspection();};
    host.scheduleInspection=()=>{if(frame===null)frame=requestAnimationFrame(()=>{frame=null;if(host.isConnected && host.scheduleInspection===schedule)drawInspection();});};
    const schedule=host.scheduleInspection;
    compose.oninput=()=>{input=compose.value;view='next';issue='';schedulePersist();host.paintNotices();host.paintConnection();schedule();};
    compose.onkeydown=e=>{if(!e.isComposing && (e.ctrlKey || e.metaKey) && e.key==='Enter' && !submit.disabled){e.preventDefault();submit.click();}};
    const branches=core.branches(book,card?.name || '');
    const latestChoice=new Map(session.storyChoices.filter(c=>root.TAStore.sameId(c.bookId,book?.id)).map(c=>[c.marker.ruleId,c]));
    if(branches.length)story.append(el('h4',t('branches')),el('small',t('branchHelp'),'help'));
    for(const branch of branches){
      const row=el('div',null,'row'),chosen=latestChoice.get(branch.rule.id);row.append(authored('strong',branch.name));
      for(const choice of ['reveal','alternative']){
        if(!branch.rule[choice])continue;
        const pick=action('choice',branch.rule[choice],()=>{
          try{session=core.chooseStory(session,book,branch.entryId,choice,card?.name || '');view='next';issue='';persist();redraw();}catch(e){errorToast(e);}
        });
        pick.dataset.noTranslate='';pick.dataset.choice=choice;pick.dataset.entryId=String(branch.entryId);
        const selected=branch.enabled && root.TAStore.sameId(chosen?.entryId,branch.entryId) &&
          chosen.marker.choice===choice && chosen.marker.text===branch.rule[choice];
        pick.setAttribute('aria-pressed',String(selected));pick.classList.toggle('btn-primary',selected);
        pick.disabled=!!job || saving || editing!==null || !branch.enabled;row.append(pick);
      }
      story.append(row);
    }
    host.paintNotices();drawInspection();updateBadge();history.scrollTop=history.scrollHeight;
  }
  root.addEventListener?.('pagehide',()=>{disposeDisplay?.();if(session)persist();});
  root.addEventListener?.('pageshow',event=>{if(event.persisted)redraw();});
  root.TAPlaytestPanel={mount,applyJump,reset,running:()=>!!job,paintConnection:()=>panel()?.paintConnection?.(),updateBadge};
})(globalThis);
