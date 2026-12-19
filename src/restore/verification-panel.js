/* The latest restore report stays in this window across ordinary stage renders. */
(function(root){
  'use strict';
  const ui=()=>root.TAUI,db=()=>root.TALibraryDB,tr=(key,vars)=>ui().t(key,vars);
  const t=(key,vars)=>tr('verifyRestore.'+key,vars);
  const searchKinds={characters:'character',worldBooks:'book',personas:'persona',promptPresets:'preset',regexScripts:'regex'};
  const startupKey='quilvoriRestoreCheck';
  let last,checkingImages,monitoring=false;
  function node(tag,text,cls){
    const el=document.createElement(tag);if(text!=null)el.textContent=text;if(cls)el.className=cls;return el;
  }
  function typeName(kind){
    return root.TABackupReview.typeNames[kind]?tr(root.TABackupReview.typeNames[kind]):t(kind);
  }
  function label(where){
    const lib=ui().state.lib;
    const nested={'graph.nodes':lib?.graph.nodes,'graph.edges':lib?.graph.edges,'timeline.notes':lib?.timeline.notes,'timeline.beats':lib?.timeline.beats};
    const rows=Object.hasOwn(nested,where.kind)?nested[where.kind]:lib?.[where.kind];
    const found=where.id!=null && !where.name && !last?.stale && Array.isArray(rows)?root.TAStore.byId(rows,where.id):null;
    const name=where.name || found?.name || found?.scriptName || found?.comment || found?.title || found?.label;
    return typeName(where.kind)+(where.id==null?'':' · '+(name?name+' ':'')+'(#'+where.id+')');
  }
  function button(text,action){
    const el=node('button',text,'btn btn-small');el.type='button';el.dataset.currentLibrary='';
    el.onclick=async()=>{try{await action();}catch(error){ui().toast(tr(error.message),{kind:'error'});}};
    return el;
  }
  async function current(report){
    try{
      const revision=await db().assertCurrent();
      if(revision!==report.revision)return false;
      if(report.backend==='indexedDB'){
        const guard=await db().replacementGuard();
        if(guard.token!==report.token || db().revision()!==report.revision)return false;
      }
      return true;
    }catch{return false;}
  }
  async function checkVisible(){
    const report=last,box=document.querySelector('[data-restore-verification]');
    if(!box || !report)return;
    if(report.epoch!==db().clearEpoch()){if(last===report)last=null;box.remove();return;}
    if(report.checking || report.error || report.stale)return;
    if(await current(report) || report!==last || !box.isConnected)return;
    report.stale=true;updateStatus(box,report);
  }
  function monitor(){
    if(monitoring)return;
    monitoring=true;
    root.addEventListener('quilvori-library-changed',checkVisible);
    root.addEventListener('focus',checkVisible);
    root.addEventListener('pageshow',checkVisible);
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)void checkVisible();});
  }
  async function verify(library,{mode,state=null,scope,snapshots=[],hints=[],expectedToken}){
    const live=ui().state.lib,dbMode=!!db().database();
    const startup=mode==='startup' || mode==='previous';
    const report={mode,time:Date.now(),epoch:db().clearEpoch(),backend:dbMode?'indexedDB':'localStorage',
      auxiliary:state?'all':snapshots.length?'selected':scope?'workScope':mode==='previous'?'previousWorks':'works',stale:false,checking:true};
    checkingImages?.abort();
    const controller=new AbortController();checkingImages=controller;last=report;
    try{
      report.revision=await db().assertCurrent();
      let read,diskSnapshots;
      if(dbMode){
        read=state?await db().workingState(true,false,{includeSessions:!!state.creationSessions}):await db().readCommittedLibrary(hints.length>0);
        if(snapshots.length){const owner=snapshots[0];diskSnapshots=await root.TAHistory.list(owner.kind,owner.id);}
      }else{
        // Store.load() resets this window's optimistic save guard. Verification only reads the saved value.
        const raw=root.localStorage.getItem(root.TAStore.KEY);if(raw===null)throw Error('无法读取原始存档');
        read={library:root.TAStore.parseSaved(raw),revision:report.revision,token:null,boundWorks:[]};
        if(startup && root.crypto?.subtle)report.legacyHash=await root.TAFileSync.digest(new TextEncoder().encode(raw));
      }
      report.token=read.token;
      const unchanged=await current(report);
      if(!unchanged || read.revision!==report.revision || (expectedToken!==undefined && read.token!==expectedToken) ||
          (!startup && ((mode!=='single' && library!==live) || ui().state.lib!==live || ui().state.save!=='saved'))){
        report.stale=true;
      }else{
        const result=await root.TARecoveryVerification.readback(library,read.library,
          {scope,state,diskState:read.state,snapshots:snapshots.length?snapshots:undefined,diskSnapshots,
            hints:dbMode?hints:[],diskHints:read.syncHints,boundWorks:read.boundWorks},undefined,controller.signal);
        if(last!==report || !await current(report) || (!startup && (ui().state.lib!==live || ui().state.save!=='saved')))report.stale=true;
        else report.result=result;
      }
    }catch(error){
      if(error.code==='library-revision')report.stale=true;
      else report.error=String(error.message || error);
    }
    if(checkingImages===controller)checkingImages=null;
    report.checking=false;
    const note=document.getElementById('backup-note');
    if(last===report && note){
      const stage=note.closest('#stage');stage.querySelector('[data-restore-verification]')?.remove();
      mount(stage);
    }
  }
  // One navigation entry carries only report counts, identifiers and field
  // locations. Work bodies, labels, filenames and exception text stay out.
  function stageStartup(){
    const report=last;
    if(!report || (report.backend==='localStorage' && !report.error && !report.stale && !report.legacyHash))return false;
    const {mode,time,backend,revision,token,auxiliary,stale,result,legacyHash}=report;
    try{
      const value=JSON.stringify({mode,time,backend,revision,token,auxiliary,stale,result,legacyHash,error:!!report.error},
        (key,value)=>key==='name' || key==='fileName'?undefined:value);
      // Keep especially large reports in this window and reopen the workbench in place.
      if(value.length>128*1024)return false;
      root.history.replaceState({...root.history.state,[startupKey]:value},'','#/backup');
      return true;
    }catch{return false;}
  }
  function pendingStartup(){return typeof root.history?.state?.[startupKey]==='string';}
  async function resumeStartup(){
    if(!pendingStartup())return;
    const {[startupKey]:value,...rest}=root.history.state;
    try{root.history.replaceState(rest,'');}catch{/* The current document can still display the one-time report. */}
    let report;
    try{report=JSON.parse(value);}catch{return;}
    if(!report || !['startup','previous'].includes(report.mode) || !Number.isFinite(report.time))return;
    if(report.result && ['differences','attention','sharedReaders','relink','caseBooks'].some(key=>!Array.isArray(report.result[key])))return;
    if(!report.result && !report.error && !report.stale)return;
    last=report;report.epoch=db().clearEpoch();report.checking=true;
    try{
      if(report.backend!==(db().database()?'indexedDB':'localStorage'))report.stale=true;
      else if(!report.error && !report.stale){
        if(report.backend==='localStorage'){
          // Legacy revisions count saves in one window only. Match the actual
          // stored text across reload before using the new window's revision.
          const raw=root.localStorage.getItem(root.TAStore.KEY);
          report.stale=raw===null || !report.legacyHash || await root.TAFileSync.digest(new TextEncoder().encode(raw))!==report.legacyHash;
          report.revision=await db().assertCurrent();
        }else report.stale=!await current(report);
      }
    }catch{report.error=true;}
    delete report.legacyHash;report.checking=false;
    const box=document.querySelector('[data-restore-verification]');
    if(box && last===report)updateStatus(box,report);
  }
  async function guard(report){
    if(report===last && !report.checking && !report.error && !report.stale && await current(report) && report===last && !report.stale)return true;
    if(report===last){report.stale=true;const box=document.querySelector('[data-restore-verification]');if(box)updateStatus(box,report);}
    ui().toast(t('outdated'),{kind:'warning'});return false;
  }
  function updateStatus(box,report){
    const line=box.querySelector('[data-verification-status]');
    for(const el of box.querySelectorAll('button[data-verify-action]'))el.disabled=!!(report.checking || report.error || report.stale);
    if(report.checking){line.textContent=t('checking');return;}
    if(report.error){line.setAttribute('role','alert');line.textContent=t('unread')+(report.error===true?'':' '+tr(report.error));return;}
    if(report.stale){line.textContent=t(report.result?'outdated':'interrupted');return;}
    line.textContent=t(report.result.differences.length?'differences':report.result.attention.length?'matchWithLinks':'match',
      {count:report.result.attention.length});
  }
  function rowAction(report,text,action){
    const el=button(text,async()=>{if(await guard(report))await action();});
    el.dataset.verifyAction='';el.disabled=!!(report.checking || report.error || report.stale);return el;
  }
  async function openBookCases(id){
    await root.TASearch.open({kind:'book',id,field:'name',selectOnly:true});
    const details=document.querySelector('details[data-context="trigger"]');
    if(!details || !root.TAStore.sameId(ui().state.sel.book,id))return;
    function test(){
      if(!details.isConnected || !details.open || !root.TAStore.sameId(ui().state.sel.book,id))return;
      const run=details.querySelector('[data-dialogue-run-all]');run?.focus();run?.click();
    }
    if(details.open)test();
    else{details.addEventListener('toggle',test,{once:true});details.open=true;}
  }
  function destination(where){
    const lib=ui().state.lib,row=Array.isArray(lib[where.kind])?root.TAStore.byId(lib[where.kind],where.id):null;
    if(where.kind==='dialogueTests' && row){
      if(row.bookId!=null && root.TAStore.byId(lib.worldBooks,row.bookId))return [tr('dialogue.openBook'),()=>root.TASearch.open({kind:'book',id:row.bookId,field:'name',selectOnly:true})];
      const pick=document.querySelector('[data-detached-case]');
      if(pick)return [t('inspectDetached'),()=>{
        const current=document.querySelector('[data-detached-case]');if(!current)return;
        current.value=String(row.id);current.dispatchEvent(new Event('change',{bubbles:true}));current.focus();}];
    }
    if(row && searchKinds[where.kind])return [tr('workPage.open'),()=>root.TASearch.open({kind:searchKinds[where.kind],id:where.id,
      field:where.kind==='regexScripts'?'scriptName':'name',selectOnly:true})];
    if(row && where.kind==='stickerPacks'){
      for(const kind of ['characters','worldBooks']){
        const owner=lib[kind].find(work=>root.TAStore.sameId(work.stickerPackId,row.id));
        if(owner)return destination({kind,id:owner.id});
      }
    }
    if(row && (where.kind==='assets' || where.kind==='quickReplySets')){
      const page=where.kind==='assets'?'assets':'quick';return [tr('workPage.open'),()=>ui().openAddress(page+'.html#'+encodeURIComponent(where.id))];
    }
    if(where.kind==='drafts' && root.TAStudioDrafts.pending().some(d=>d.plan.id===where.id))
      return [tr('workPage.open'),()=>root.NIJANStudio.openDraft(where.id)];
    return [t('backupAction'),()=>document.getElementById('load-backup')?.focus()];
  }
  function referenceDestination(item){
    const {target:where,relatedId:id}=item,st=ui().state,lib=st.lib;
    if((item.reason==='imageEmpty' || item.reason==='imageUnreadable') && root.TAStore.byId(lib.assets,id)){
      ui().openAddress('assets.html#'+encodeURIComponent(id));return;
    }
    if(where.kind==='groups'){
      const group=root.TAStore.byId(lib.groups,where.id);
      if(!group)return;
      st.sel.group=group.id;ui().go('groups');
      const index=group.members.findIndex(member=>root.TAStore.sameId(member.characterId,id));
      const member=document.querySelector('#members [data-member="'+index+'"]');
      if(member){member.tabIndex=-1;member.focus();}return;
    }
    if(where.kind.startsWith('timeline.')){
      const part=where.kind==='timeline.notes'?'notes':'beats',row=root.TAStore.byId(lib.timeline[part],where.id);
      if(!row)return;
      st.sel.tlKind=part==='notes'?'note':'beat';st.sel.tl=row.id;ui().go('timeline');
      document.querySelector('[data-note-chat]')?.focus();return;
    }
    if(where.kind==='graph.edges'){
      const edge=root.TAStore.byId(lib.graph.edges,where.id);
      if(!edge)return;
      st.sel.edge=edge.id;ui().go('graph');
      const label=document.querySelector('#del-edge')?.previousElementSibling;
      if(label){label.tabIndex=-1;label.focus();}return;
    }
    if(where.kind==='graph.nodes'){
      const graphNode=root.TAStore.byId(lib.graph.nodes,where.id);
      if(!graphNode)return;
      st.sel.node=graphNode.id;ui().go('graph');
      const point=document.querySelector('#graph-svg [data-node="'+CSS.escape(String(graphNode.id))+'"]');
      if(point){point.setAttribute('tabindex','-1');point.focus();}
    }
  }
  function list(box,id,title,items,render){
    if(!items.length)return;
    const details=node('details'),head=node('summary',title+' · '+items.length),rows=node('ul',undefined,'integrity-references');
    details.dataset.verificationList=id;
    const more=button(tr('显示更多'),()=>{const start=rows.childElementCount;append();const li=rows.children[start];li?.querySelector('button')?.focus();});
    let visible=0;
    function append(){
      const page=items.slice(visible,visible+25);
      for(const item of page){const li=node('li');render(li,item);rows.append(li);}
      visible+=page.length;more.hidden=visible>=items.length;
    }
    details.append(head,rows,more);details.ontoggle=()=>{if(details.open && !visible)append();};
    more.hidden=true;box.append(details);
  }
  function mount(stage){
    const report=last;
    if(!report)return;
    if(report.epoch!==db().clearEpoch()){last=null;return;}
    const box=node('section',undefined,'paper stack');box.dataset.restoreVerification='';box.dataset.noTranslate='';
    const heading=node('h3',t('title')),line=node('p');line.dataset.verificationStatus='';line.setAttribute('role','status');
    const when=new Date(report.time).toLocaleString(document.documentElement.lang||undefined);
    box.append(heading,node('small',t(report.mode)+' · '+when,'help'),line);stage.querySelector('#backup-note').after(box);
    const result=report.result;
    if(result){
      // Session restore is opt-in. An explicit empty replacement is distinct
      // from retaining local history, including after the startup handoff.
      if(report.backend==='indexedDB' && ['startup','previous','replace','merge'].includes(report.mode)){
        const total=result.checked.creationSessions;
        const choice=total===undefined?'keep':report.mode==='merge'?'merge':'replace';
        const notice=node('p',t('sessions.'+choice,{count:total}),'help');
        notice.dataset.verificationSessions=choice;box.append(notice);
      }
      const count=node('details'),stats=node('ul');
      for(const [kind,n] of Object.entries(result.checked))if(n || kind==='creationSessions'){
        const row=node('li',typeName(kind)+' · '+n);row.dataset.verificationCount=kind;stats.append(row);
      }
      count.append(node('summary',t('readback')),stats);box.append(count);
      box.append(node('p',t('links',result.links),'help'));
      list(box,'shared',t('readers'),result.sharedReaders,(li,reader)=>{
        const card={kind:'characters',id:reader.id};
        li.append(node('span',label({kind:'worldBooks',id:reader.bookId})+' · '+label(card)),document.createTextNode(' '),
          rowAction(report,tr('workPage.open'),()=>root.TASearch.open({kind:'character',id:reader.id,field:'name',selectOnly:true})));
      });
      const finding=(li,item)=>{
        const parts=[label(item.target)];
        if(item.field)parts.push(item.field);
        const sticker=item.target.kind==='stickerPacks' && /^stickers\[(\d+)\]$/.exec(item.field);
        if(sticker){
          const pack=!report.stale && !report.checking && root.TAStore.byId(ui().state.lib.stickerPacks,item.target.id);
          const fileName=item.fileName ?? pack?.stickers?.[Number(sticker[1])]?.name;
          if(fileName)parts.push(fileName);
        }
        if(item.sourceBook){
          const book=item.sourceBook;
          parts.push(typeName('worldBooks')+' · '+(book.name?book.name+' ':'')+'(#'+book.id+')');
        }else if(item.sourceBook===null)parts.push(t('replyNoBook'));
        parts.push(t(item.reason)+(item.relatedId!=null?' (#'+item.relatedId+')':''));
        li.append(node('span',parts.join(' · ')));
        let [text,action]=destination(item.target);
        if(item.reason==='missingHint' || item.reason==='changedHint'){
          text=t('locate');action=()=>root.TASyncOverviewPanel.open({kind:item.target.kind,id:item.target.id});
        }else if(!sticker && ['memberCharacter','nodeCharacter','edgeNode','journalChat','imageEmpty','imageUnreadable'].includes(item.reason)){
          text=tr('workPage.open');action=()=>referenceDestination(item);
        }else if(['replyCard','replyBook','replyEntry'].includes(item.reason) && root.TAStore.byId(ui().state.lib.quickReplySets,item.target.id)){
          const sourceField={replyCard:'characterId',replyBook:'bookId'}[item.reason];
          text=tr('lore.openReplySource');action=()=>root.TACreationAssist.openEntryReference({set:item.target,sourceField,entryIds:[item.relatedId]});
        }
        li.append(document.createTextNode(' '),rowAction(report,text,action));
      };
      list(box,'differences',t('mismatches'),result.differences,finding);list(box,'attention',t('attention'),result.attention,finding);
      list(box,'relink',t('relink'),result.relink,(li,work)=>{
        li.append(node('span',label(work)),document.createTextNode(' '),rowAction(report,t('locate'),()=>root.TASyncOverviewPanel.open({kind:work.kind,id:work.id})));
      });
      list(box,'cases',tr('dialogue.cases'),result.caseBooks,(li,book)=>{
        li.append(node('span',label({kind:'worldBooks',...book})+' · '+book.count),document.createTextNode(' '),rowAction(report,t('runCases'),()=>openBookCases(book.id)));
      });
      if(!result.relink.length && ((result.checked.characters || 0)+(result.checked.worldBooks || 0))>0){
        const link=rowAction(report,t('locate'),()=>root.TASyncOverviewPanel.open({}));box.append(link);
      }
    }
    box.append(node('small',report.backend==='localStorage'?t('legacy'):t(report.auxiliary),'help'));
    updateStatus(box,report);monitor();void checkVisible();
  }
  root.TARestoreVerificationPanel={verify,mount,stageStartup,pendingStartup,resumeStartup};
})(globalThis);
