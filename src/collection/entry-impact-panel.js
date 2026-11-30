/* Read-only links for a world book or a selection of its entries. */
(function(root){
  'use strict';
  const ui=()=>root.TAUI, tr=(key,vars)=>ui().t(key,vars), t=(key,vars)=>tr('impact.'+key,vars);
  const byId=(rows,id)=>root.TAStore.byId(rows,id);
  const kinds={quickReplies:'快捷回复',cases:'dialogue.cases',characters:'角色卡',personas:'persona.titlePage'};
  const panels=new WeakMap(),startupKey='quilvoriEntryImpact';
  let monitoring=false,staged=false;
  function node(tag,text,cls){
    const el=document.createElement(tag);
    if(text!=null)el.textContent=text;
    if(cls)el.className=cls;
    return el;
  }
  function button(text,click,cls='btn btn-small'){
    const el=node('button',text,cls);el.type='button';el.onclick=click;return el;
  }
  const label=(name,id)=>(name || tr('未命名'))+' · '+tr('workPage.libraryId',{id});
  function pages(host,items,render){
    const list=node('ul',null,'impact-list');
    let offset=0;
    const more=button(tr('显示更多'),()=>append(true));
    function append(focus){
      const start=offset;
      for(const item of items.slice(offset,offset+24)){
        const li=node('li');li.append(render(item));list.append(li);
      }
      offset=list.childElementCount;more.hidden=offset===items.length;
      if(focus)list.children[start]?.querySelector('button,summary')?.focus();
    }
    host.append(list,more);append(false);
  }
  function monitor(){
    if(monitoring)return;
    monitoring=true;
    const check=()=>{for(const el of document.querySelectorAll('[data-entry-impact]'))void panels.get(el)?.check();};
    for(const event of ['quilvori-library-changed','focus','pageshow'])root.addEventListener(event,check);
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)check();});
  }
  function mount(host,options){
    const {bookId,entryIds=null}=options;
    const identity=root.TALibraryDB.identity();
    const panel=node('section',null,'entry-impact'),notice=node('div',null,'impact-notice'),body=node('div',null,'impact-body');
    panel.dataset.entryImpact='';panel.dataset.noTranslate='';notice.hidden=true;
    notice.setAttribute('aria-live','polite');panel.append(notice,body);host.replaceChildren(panel);
    let live,revision,disposed=false,stale=false,foreign=false,generation=0,tests;
    const isCurrent=()=>!disposed && !stale && panel.dataset.impactState==='current' &&
      live===ui().state.lib && ui().state.save==='saved' &&
      (!root.TALibraryDB.database() || revision===root.TALibraryDB.revision());
    function invalidate(reload=false,message){
      if(disposed)return;
      const changed=!stale || (reload && !foreign);
      if(!changed)return;
      const hadFocus=panel.contains(document.activeElement);
      stale=true;foreign||=reload;panel.dataset.impactState='stale';tests?.dispose();tests=null;
      body.hidden=true;notice.hidden=false;
      const status=node('p',message || t(foreign?'foreign':'stale'),'help');status.setAttribute('role','alert');
      const retry=button(t(foreign?'reload':'refresh'),refresh);retry.dataset.impactRefresh='';
      notice.replaceChildren(status,retry);
      options.onStale?.({reload:foreign});
      if(hadFocus)retry.focus({preventScroll:true});
    }
    async function check(){
      const seq=generation;
      if(disposed || foreign || panel.dataset.impactState==='saving')return false;
      try{
        const current=await root.TALibraryDB.assertCurrent(options.snapshotSeq);
        if(seq!==generation || disposed)return false;
        if(current!==revision || !isCurrent())invalidate();
      }catch(error){
        if(seq===generation && !disposed){
          const other=error.code==='library-revision';
          invalidate(other,other?null:tr(error.message));
        }
      }
      return seq===generation && isCurrent();
    }
    async function go(fn){
      if(!await check() || !panel.isConnected)return;
      options.onNavigate?.();
      await fn();
    }
    function visit(kind,row){
      if(kind==='cases')return root.TADialogueTestPanel.openCase(bookId,row.id);
      if(kind==='quickReplies'){
        if(row.entryIds.length)return root.TACreationAssist.openEntryReference({set:row,entryIds:row.entryIds});
        return ui().openAddress('quick.html#'+encodeURIComponent(row.id));
      }
      if(kind==='characters')return ui().openAddress(root.TAWorkPage.href('character',row.id));
      return root.TASearch.open({kind:'persona',id:row.id,field:'name',selectOnly:true});
    }
    function draw(){
      generation++;tests?.dispose();tests=null;
      stale=false;foreign=false;live=ui().state.lib;
      // A legacy store can become unreadable after startup. The guarded read
      // below then reports the error and leaves the author a retry button.
      try{revision=root.TALibraryDB.database()?root.TALibraryDB.revision():root.TAStore.legacyRevision();}
      catch{revision=null;}
      panel.dataset.impactState='current';notice.hidden=true;notice.replaceChildren();body.hidden=false;body.replaceChildren();
      const baseline=options.baselineLibrary || live,candidate=options.candidateLibrary;
      const book=byId(baseline.worldBooks,bookId),proposed=byId(candidate?.worldBooks,bookId);
      const originals=new Map((book?.entries || []).map(entry=>[String(entry.id),entry]));
      const changes=new Map((proposed?.entries || []).map(entry=>[String(entry.id),entry]));
      const entryName=id=>(originals.get(String(id)) || changes.get(String(id)))?.comment;
      const heading=node('div',label(book?.name,bookId),'impact-scope');
      heading.append(node('small',entryIds===null?t('all'):entryIds.length===1?
        label(entryName(entryIds[0]),entryIds[0]):t('entries',{count:entryIds.length})));
      body.append(heading);
      if(!book){
        body.append(node('p',t('missing'),'help'));return;
      }
      const impact=root.TAEntryImpact.inspect(baseline,bookId,entryIds);
      function entryLink(id){
        const entry=originals.get(String(id)),text=label(entryName(id),id);
        if(!entry)return node('span',text);
        const select=button(text,()=>go(()=>root.TASearch.open({kind:'entry',id:entry.id,parentId:book.id,field:'content'})),'impact-entry');
        select.dataset.impactEntry=String(id);return select;
      }
      if(entryIds?.length===1 && !originals.has(String(entryIds[0])) && !changes.has(String(entryIds[0]))){
        heading.append(node('small',t('removedEntry')));
      }else if(entryIds?.length>1){
        const selected=node('details'),summary=node('summary',t('entries',{count:entryIds.length}));
        selected.append(summary);heading.lastChild.replaceWith(selected);
        selected.ontoggle=()=>{if(selected.open && selected.childElementCount===1)pages(selected,entryIds,entryLink);};
      }
      function rowNode(kind,row){
        const content=node('div'),open=button(null,()=>go(()=>visit(kind,row)),'impact-link');
        open.dataset.impactTarget=kind;open.dataset.impactId=String(row.id);
        open.append(node('span',row.name || tr('未命名')),node('small',tr('workPage.libraryId',{id:row.id})));
        content.append(open);
        if(row.entryIds?.length && entryIds?.length!==1){
          const details=node('details'),summary=node('summary',t('entries',{count:row.entryIds.length}));
          details.append(summary);details.ontoggle=()=>{
            if(details.open && details.childElementCount===1)pages(details,row.entryIds,entryLink);
          };content.append(details);
        }
        return content;
      }
      function group(scope,buckets){
        const part=node('section',null,'impact-group');part.dataset.impactGroup=scope;
        part.append(node('h4',t(scope)));
        for(const [kind,rows] of buckets){
          if(!rows.length)continue;
          part.append(node('h5',tr(kinds[kind])+' · '+rows.length));
          pages(part,rows,row=>rowNode(kind,row));
        }
        if(part.childElementCount===1)part.append(node('p',t(scope==='direct'?'noDirect':'noShared'),'help'));
        body.append(part);
      }
      const sources=['quickReplies','cases'];
      group('direct',sources.map(kind=>[kind,impact[kind].filter(row=>row.entryIds.length)]));
      group('shared',[['characters',impact.characters],['personas',impact.personas],
        ...sources.map(kind=>[kind,impact[kind].filter(row=>!row.entryIds.length)])]);
      if(impact.cases.length){
        const report=node('div',null,'impact-tests');body.append(report);
        tests=root.TADialogueTestPanel.mountImpactCases(report,{bookId,caseIds:impact.cases.map(row=>row.id),
          baselineLibrary:baseline,candidateLibrary:candidate,snapshotSeq:options.snapshotSeq,checkCurrent:isCurrent});
      }
    }
    async function load(focus=false){
      const seq=++generation;
      let rerun=false;
      if(ui().state.save!=='saved'){
        // An editor input starts a debounced save. Draw from the new revision
        // only after that save finishes, including a write already in flight.
        stale=false;panel.dataset.impactState='saving';
        tests?.dispose();tests=null;body.hidden=true;notice.hidden=false;
        const saving=node('p',tr('正在写入…'),'help');saving.setAttribute('role','status');notice.replaceChildren(saving);
        const count=root.TAEntryImpact.inspect(ui().state.lib,bookId,entryIds).cases.length;
        if(count){
          const queue=button(tr('dialogue.runAffected',{count}),()=>{rerun=true;queue.disabled=true;});
          queue.dataset.dialogueRunAffected='';notice.append(queue);
        }
        try{await root.TADialogueReport.saveManuscript();}
        catch(error){if(!disposed && seq===generation)invalidate(false,tr(error.message));return;}
      }
      if(disposed || seq!==generation)return;
      if(options.baselineLibrary && options.baselineLibrary!==ui().state.lib){invalidate();return;}
      draw();void check();
      if(rerun)body.querySelector('[data-dialogue-run-affected]')?.click();
      if(focus)body.querySelector('button:not([hidden])')?.focus({preventScroll:true});
    }
    function refresh(){
      if(disposed)return;
      if(identity!==root.TALibraryDB.identity()){
        options.onNavigate?.();ui().go('home');ui().toast(t('libraryReplaced'),{kind:'warning'});return;
      }
      if(options.onRefresh)return options.onRefresh({reload:foreign});
      if(foreign)return reopen(bookId,entryIds);
      return load(true);
    }
    function dispose(){
      disposed=true;panels.delete(panel);tests?.dispose();tests=null;
      if(staged){clearStartup();staged=false;}
    }
    monitor();panels.set(panel,{check});void load();
    return {isCurrent,invalidate,refresh,dispose};
  }
  async function show(bookId,entryIds){
    const host=node('div');
    const view=mount(host,{bookId,entryIds,onNavigate:()=>host.closest('.modal')?.querySelector('[data-act=close]')?.click()});
    try{
      const closed=ui().ask({title:t('open'),content:host,actions:[{id:'close',label:tr('关闭')}]});
      host.closest('.modal').classList.add('impact-dialog');
      await closed;
    }finally{view.dispose();}
  }
  function open(bookId,entryId){return show(bookId,entryId==null?null:[entryId]);}
  function clearStartup(){
    if(!Object.hasOwn(root.history.state || {},startupKey))return;
    const rest={...root.history.state};delete rest[startupKey];root.history.replaceState(rest,'');
  }
  function replySelection(source,lib){
    if(!source)return null;
    const card=byId(lib.characters,source.characterId),book=byId(lib.worldBooks,source.bookId);
    if(!card && !book)return null;
    const selected=new Set((Array.isArray(source.entryIds)?source.entryIds:[]).map(root.TAStore.idKey));
    return {characterId:card?.id ?? '',bookId:book?.id ?? '',scope:source.scope==='selected'?'selected':'relevant',
      entryIds:(book?.entries || []).filter(entry=>selected.has(String(entry.id))).map(entry=>entry.id)};
  }
  function reopen(bookId,entryIds){
    if(ui().state.save!=='saved'){ui().toast(t('saveFirst'),{kind:'warning'});return false;}
    const loseCases=root.TAContextPanel?.hasUnsavedCases?.();
    if(loseCases && !root.confirm(t('discardCases')))return false;
    try{
      const reply=replySelection(ui().state.replyReference,ui().state.lib);
      // Carry IDs only within the same library; another tab may have restored a backup with identical IDs.
      root.history.replaceState({...root.history.state,[startupKey]:{identity:root.TALibraryDB.identity(),bookId,entryIds,reply}},'');staged=true;
      if(loseCases)root.TAContextPanel.allowCaseUnloadOnce();
      root.location.reload();return true;
    }catch(error){if(loseCases)root.TAContextPanel.cancelCaseUnload();clearStartup();staged=false;ui().toast(tr(error.message),{kind:'error'});return false;}
  }
  function resume(){
    const target=root.history.state?.[startupKey];if(!target)return;
    clearStartup();
    if(!target.identity || target.identity!==root.TALibraryDB.identity()){
      root.history.replaceState(null,'','#/home');ui().go('home');ui().toast(t('libraryReplaced'),{kind:'warning'});return;
    }
    if(!root.TAStore.idKey(target.bookId) || !(target.entryIds===null ||
      (Array.isArray(target.entryIds) && target.entryIds.every(root.TAStore.idKey))))return;
    if(target.reply)ui().state.replyReference=replySelection(target.reply,ui().state.lib);
    void show(target.bookId,target.entryIds);
  }
  root.TAEntryImpactPanel={open,mount,reopen,resume};
})(globalThis);
