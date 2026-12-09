/* The tab owns a single conversation. A request outlives its panel, never its session. */
(function(root){
  'use strict';
  const key='quilvori-playtest.v1', core=root.TAPlaytest;
  const ui=()=>root.TAUI, model=()=>root.NIJANModel, library=()=>ui().state.lib;
  const tr=(key,vars)=>ui().t(key,vars), t=(key,vars)=>tr('playtest.'+key,vars);
  const byId=(rows,id)=>root.TAStore.byId(rows,id);
  const panel=()=>document.querySelector('[data-playtest-panel]');
  let session=null,input='',editing=null,beforeEdit='',issue='',cacheIssue='',timer=null,job=null,saving=false,view='next';
  function persist(){
    clearTimeout(timer);timer=null;
    if(!session)return;
    try{sessionStorage.setItem(key,JSON.stringify({session,input,editing,beforeEdit,issue}));cacheIssue='';}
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
      const raw=sessionStorage.getItem(key);
      if(raw){
        const value=JSON.parse(raw);
        if(!value || !core.validSession(value.session))throw Error();
        session=value.session;input=typeof value.input==='string'?value.input:'';
        editing=Number.isInteger(value.editing) && session.messages[value.editing]?value.editing:null;
        beforeEdit=editing!==null && typeof value.beforeEdit==='string'?value.beforeEdit:'';
        issue=typeof value.issue==='string'?value.issue:'';
        view=!input && editing===null && session.lastInspection?'sent':'next';return;
      }
    }catch{cacheIssue='playtest.cacheRead';}
    const card=byId(library().characters,preferredCardId),book=linkedBook(card);
    session=core.createSession({bookId:book?.id,contextWindow:model().capabilities().context || 8192,...bookDefaults(book)},card);
  }
  function reset(){
    const previous=job;job=null;previous?.controller.abort();
    clearTimeout(timer);timer=null;session=null;editing=null;input=beforeEdit=issue=cacheIssue='';view='next';
    try{sessionStorage.removeItem(key);}catch{cacheIssue='playtest.cacheFull';}
  }
  function redraw(){const host=panel();if(host)mount(host);}
  function canSend(){const api=model(),state=api.credentialStatus();return !state.locked && !state.opening && api.configured();}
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
      built=core.buildTurn(base,library());inspection=core.inspect(built);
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
      const result=await model().chat(built.modelMessages,{signal:active.controller.signal,label:t('tab'),scopeSummary:t('scope')});
      if(job!==active)return;
      session=core.finishTurn(base,built,result.text,result.record.reasoning,inspection);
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
      if(input.trim() || session.messages.some(m=>!m.greeting)){
        const answer=await ui().ask({title:t('restart'),body:t('restartConfirm'),
          actions:[{id:'cancel',label:tr('取消')},{id:'restart',label:t('restart'),kind:'btn-primary'}]});
        if(answer!=='restart' || expected!==session || job || saving){redraw();return;}
      }
      if(card && !byId(library().characters,card.id)){errorToast(Error('playtest.stale'));redraw();return;}
      session=core.createSession(selection,card);input=beforeEdit=issue='';editing=null;view='next';persist();redraw();
    }catch(error){errorToast(error);redraw();}
  }
  async function saveCase(){
    const owner=session,last=owner.turns.at(-1);
    if(!last || !owner.lastInspection || job || saving || view!=='sent')return;
    saving=true;redraw();
    try{
      if(!await ui().flush() || session!==owner)throw Error('playtest.stale');
      const lib=library(),book=byId(lib.worldBooks,last.bookId);
      if(!book || !root.TAStore.sameId(book.id,owner.bookId))throw Error('playtest.stale');
      if(byId(lib.dialogueTests,last.savedId))return;
      const test=core.toDialogueTest(owner,last,book,root.TAStore.uid);
      if(byId(lib.dialogueTests,test.id))throw Error('playtest.stale');
      const candidate={...lib,dialogueTests:[...lib.dialogueTests,test]};
      root.TAStore.verify(candidate);
      // Appending also changes the collection's order, as in the world editor's new-case path.
      await ui().commitLibrary(candidate);
      if(session===owner){session={...owner,turns:[...owner.turns.slice(0,-1),{...last,savedId:test.id}]};persist();}
      ui().toast(t('saved',{name:test.name}),{kind:'success'});
    }catch(error){errorToast(error);}
    finally{saving=false;redraw();}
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
    for(const [id,rows] of [['persona',lib.personas],['preset',lib.promptPresets]]){
      const select=picker(id,rows,session[id+'Id']);select.onchange=()=>updateSelection({[id+'Id']:byId(rows,select.value)?.id ?? null});
      box.append(field(tr('assembler.'+id),select));
    }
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
  function transcriptMessage(message,index){
    const box=el('article',null,'playtest-message');box.dataset.role=message.role;
    const heading=el('div',null,'playtest-message-head');
    heading.append(el('strong',tr('persona.'+message.role+'Role')));
    if(index!==null){
      const edit=action('edit-message',tr('编辑'),()=>startEdit(index));edit.disabled=!!job || saving;edit.dataset.index=index;heading.append(edit);
    }
    const thought=details(t('reasoning'));thought.className='playtest-reasoning';thought.hidden=!message.reasoning;
    thought.append(authored('pre',message.reasoning || ''));
    const output=authored('p',message.content,'playtest-text');box.append(heading,thought,output);return box;
  }
  function startEdit(index){
    if(job || saving || !session.messages[index])return;
    if(editing===null)beforeEdit=input;
    editing=index;input=session.messages[index].content;issue='';view='next';persist();redraw();
    panel()?.querySelector('[data-playtest-input]')?.focus();
  }
  function mount(host,preferredCardId){
    initialize(preferredCardId);
    const lib=library(),card=byId(lib.characters,session.cardId),book=byId(lib.worldBooks,session.bookId);
    const setup=controls(lib),layout=el('div',null,'playtest-layout'),left=el('section',null,'playtest-chat'),right=el('aside',null,'playtest-inspector');
    const history=el('div',null,'playtest-history');history.setAttribute('role','log');history.setAttribute('aria-label',tr('assembler.history'));
    session.messages.forEach((m,i)=>{if(!(job?.regenerate && i===session.messages.length-1 && m.role==='assistant'))history.append(transcriptMessage(m,i));});
    let live=null;
    if(job){
      const record=model().recordFor(job.controller.signal);
      if(record){job.output=record.output;job.reasoning=record.reasoning;}
      live=transcriptMessage({role:'assistant',content:job.output,reasoning:job.reasoning},null);
      live.dataset.playtestLive='';history.append(live);
    }
    const notices=authored('p',null,'help playtest-notice');notices.setAttribute('role','status');
    const connection=el('div',null,'row'),connectionName=authored('span',null,'help');
    const settings=action('settings',t('settings'),()=>document.querySelector('[data-shell=settings]')?.click());connection.append(connectionName,settings);
    const compose=authored('textarea');compose.rows=3;compose.value=input;compose.dataset.playtestInput='';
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
    left.append(connection,history,notices,field(editing===null?t('input'):t('editing'),compose),actions);
    const lens=el('select');lens.dataset.playtestView='';opt(lens,'next',t('next'));opt(lens,'sent',t('sent'));
    const overview=el('div',null,'assembler-metrics'),categories=el('ul',null,'assembler-legend');
    const total=el('strong'),bar=el('div',null,'assembler-bar'),warning=el('p',null,'assembler-warning');
    bar.setAttribute('aria-hidden','true');warning.setAttribute('role','status');overview.append(total,bar,categories,warning);
    const source=details(t('messages')),sourceList=el('div');source.append(sourceList);
    const activation=details(tr('assembler.triggers'),true),items=el('div');activation.append(items);
    const story=el('section',null,'playtest-story'),caseButton=action('save-case',t('saveCase'),saveCase);
    const target=el('select');target.dataset.playtestTarget='';target.setAttribute('aria-label',t('target'));
    if(card)opt(target,'card',tr('角色卡')+' · '+card.name,true);
    if(book){
      opt(target,'book',tr('世界书')+' · '+book.name,true);
      for(const entry of book.entries)opt(target,'entry:'+entry.id,entry.comment || String(entry.id),true);
    }
    const revise=action('revise',t('revise'),()=>{
      if(job || saving)return;
      if(target.value==='card')root.NIJANStudio.openFor({kind:'character',cardId:card.id,referenceBookId:book?.id ?? null,fields:['description']});
      else if(book){const entry=target.value.startsWith('entry:')?byId(book.entries,target.value.slice(6)):null;
        root.NIJANStudio.openFor({kind:'world',bookId:book.id,entryId:entry?.id ?? null,referenceCardId:card?.id ?? null});}
    });
    const footer=el('div',null,'row playtest-footer');footer.append(caseButton,target,revise);
    const positionNote=el('small',tr('assembler.position9'),'help');positionNote.hidden=byId(lib.personas,session.personaId)?.position!==9;
    right.append(el('h3',t('inspector')),field(t('view'),lens),overview,positionNote,source,activation,story,footer);
    layout.append(left,right);host.replaceChildren(setup,layout);
    let displayed=null,frame=null;
    const percent=new Intl.NumberFormat(root.TAI18n.prefs.lang,{style:'percent',maximumFractionDigits:1});
    host.paintNotices=()=>{notices.textContent=[issue,cacheIssue?tr(cacheIssue):'',job?t('running'):''].filter(Boolean).join(' · ');notices.hidden=!notices.textContent;};
    host.paintStream=()=>{
      if(!live || !job)return;
      const nearBottom=history.scrollHeight-history.scrollTop-history.clientHeight<40;
      live.querySelector('.playtest-text').textContent=job.output;
      const note=live.querySelector('details');note.hidden=!job.reasoning;note.querySelector('pre').textContent=job.reasoning;
      if(nearBottom)history.scrollTop=history.scrollHeight;
    };
    host.paintConnection=()=>{
      const ok=canSend(),busy=!!job || saving,last=session.messages.at(-1);
      connectionName.textContent=ok?model().load().model:t('noModel');settings.disabled=!!job;
      submit.disabled=busy || (editing===null && (!ok || (!input.trim() && last?.role!=='user'))) || (editing!==null && !input.trim());
      compose.disabled=busy;stop.hidden=!job;again.disabled=busy || editing!==null || !!input.trim() || !ok || last?.role!=='assistant' ||
        session.messages.at(-2)?.role!=='user';
      previous.disabled=busy || editing!==null || !session.messages.length;clear.disabled=busy;
      lens.disabled=!!job;lens.options[1].disabled=!job && !session.lastInspection;
      const sent=session.turns.at(-1);
      caseButton.disabled=busy || view!=='sent' || !session.lastInspection || !root.TAStore.sameId(sent?.bookId,book?.id) || !!byId(lib.dialogueTests,sent?.savedId);
      target.disabled=revise.disabled=busy || (!card && !book);
    };
    function drawMessages(){
      sourceList.replaceChildren();if(!source.open || !displayed)return;
      for(const m of displayed.modelMessages){
        const row=el('div');row.append(el('strong',tr('persona.'+m.role+'Role')),authored('pre',m.content,'ctx-prose'));sourceList.append(row);
      }
    }
    function drawEntries(){
      items.replaceChildren();if(!activation.open || !displayed)return;
      items.append(el('p',tr('assembler.budgetUsed',{used:displayed.budgetUsed,limit:displayed.limit}),'help'));
      const rows=displayed.entries;let index=0;
      const more=action('more',tr('assembler.more'),next);
      function next(){
        more.remove();const end=Math.min(rows.length,index+32);
        while(index<end){
          const item=rows[index++],line=el('div',null,'playtest-hit');line.dataset.playtestHit=String(item.id);line.dataset.kind=item.kind;
          line.append(authored('strong',item.name),el('span',item.kind==='constant'?tr('恒定'):item.kind==='triggered'?t('triggered'):tr('未注入')));
          if(item.reason)line.append(el('small',tr(item.reason)));if(item.hits.length)line.append(authored('small',item.hits.join(', ')));
          if(item.verify.length)line.append(el('small',tr('需在 SillyTavern 验证')+' · '+item.verify.map(v=>tr(v)).join(', ')));
          items.append(line);
        }
        if(index<rows.length)items.append(more);
      }
      if(!rows.length)items.append(el('p',tr('本次本地模拟未选中条目。'),'help'));
      next();
    }
    function drawInspection(){
      let error='';
      try{displayed=job?.inspection || (view==='sent' && session.lastInspection) || core.inspect(core.buildTurn(nextState(),library()));}
      catch(e){displayed=null;error=tr(e.message);}
      lens.value=job?'sent':view;bar.replaceChildren();categories.replaceChildren();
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
  root.addEventListener?.('pagehide',()=>{if(session)persist();});
  root.TAPlaytestPanel={mount,reset,running:()=>!!job,paintConnection:()=>panel()?.paintConnection?.(),updateBadge};
})(globalThis);
