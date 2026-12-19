/* File comparison and sync controls in the world-book editor. */
(function(root) {
  'use strict';
  const ui=()=>root.TAUI;
  const t=(key,vars)=>ui().t(key,vars);
  const fields={name:'书名',description:'简介',comment:'条目名',content:'内容',key:'主关键词',
    keysecondary:'次关键词',order:'顺序',depth:'深度',position:'位置',constant:'恒定注入',
    disable:'sync.disabled',displayIndex:'条目顺序',extensions:'sync.extensions',entry:'sync.wholeEntry'};
  const renderValue=(present,value)=>!present ? t('sync.absent') : typeof value==='string' ? value : JSON.stringify(value,null,2);
  function el(tag,text,style) {
    const node=document.createElement(tag);
    if(text!=null)node.textContent=text;
    if(style)node.className=style;
    return node;
  }
  function authored(tag,value,style) {
    const node=el(tag,value,style);node.dataset.noTranslate='';return node;
  }
  function button(key,attr) {
    const node=el('button',t(key),'btn btn-small');node.type='button';
    if(attr)node.setAttribute(attr,'');
    return node;
  }
  function describeError(error) {
    const wire=String(error?.message || '').match(/(?:world|card)-sync-[a-z-]+/);
    let key=wire?.[0] || error?.code || error?.message;
    if(/^card-sync-(?:changed|unbound|missing|no-backup|recovery|io)$/.test(key))key=key.replace('card-sync-','world-sync-');
    if(key==='card.uid')key='sync.uid';
    if(key==='card.unresolved')key='sync.choose';
    const translated=t(key || 'world-sync-io');
    const details=error?.owners?.length ? error.owners.map(root.TAFileSync.ownerLabel).join(', ') : error?.detail;
    return translated+(details?' · '+details:'');
  }
  function versions(row) {
    const grid=el('div',null,'world-sync-versions');
    for(const [side,caption] of [['base','sync.base'],['local','sync.local'],['disk','sync.file']]){
      const cell=el('div');cell.append(el('strong',t(caption)),authored('pre',renderValue(row[side+'Present'],row[side])));
      grid.append(cell);
    }
    return grid;
  }
  function differenceTitle(row) {
    const field=fields[row.field]?t(fields[row.field]):row.field;
    if(row.uid==null)return t('世界书')+' · '+field;
    const name=row.label || t('未命名');
    return name+' (#'+row.uid+') · '+field;
  }
  async function compareDialog(view,adapter) {
    const rows=view.rows || view.plan.rows, decisions=Object.create(null), conflicts=rows.filter(row=>row.kind==='conflict');
    const host=el('div',null,'work-restore world-sync-review');host.dataset.syncReview='';
    host.append(authored('p',(view.before.name || t('未命名'))+' ↔ '+view.file.name,'world-sync-pair'));
    const instruction=view.instruction || (view.base ? 'sync.compareHelp' : 'sync.firstHelp');
    host.append(el('p',t(instruction),'help'));
    if(adapter.introduction)adapter.introduction(host,view,decisions);
    if(view.message)host.append(el('p',t(view.message),'banner'));
    const summary=el('p'),list=el('div',null,'world-sync-rows');
    summary.dataset.syncSummary='';summary.setAttribute('role','status');host.append(summary);
    const allows=(row,side)=>!row.allowedSides || row.allowedSides.includes(side);
    const defaultSide=row=>row.kind!=='conflict' && allows(row,row.kind)?row.kind:'';
    const selectedSide=row=>decisions[row.key] || defaultSide(row);
    let visible=[];
    if(rows.length){
      const bulk=el('div',null,'world-sync-bulk'),actions=el('div',null,'row'),scope=el('select');
      const mixed=conflicts.length>0 && conflicts.length<rows.length;
      if(mixed){
        const field=el('label',null,'field');
        scope.dataset.syncBulkScope='';
        scope.add(new Option(t('sync.allDifferences'),'all'));scope.add(new Option(t('sync.onlyConflicts'),'conflicts'));
        field.append(el('span',t('sync.bulkScope'),'field-label'),scope);bulk.append(field);
      }
      function targets(){return scope.value==='conflicts'?conflicts:rows;}
      function updateButtons(){
        const active=targets(),conflictsOnly=scope.value==='conflicts';
        for(const btn of actions.children){
          const local=btn.dataset.syncAll==='local';
          btn.textContent=t(conflictsOnly?(local?'sync.allLocal':'sync.allFile'):(local?'sync.differencesLocal':'sync.differencesFile'));
          btn.disabled=!active.some(row=>allows(row,btn.dataset.syncAll));
        }
      }
      for(const side of ['local','disk']){
        const btn=button(side==='local'?'sync.differencesLocal':'sync.differencesFile');btn.dataset.syncAll=side;
        btn.onclick=()=>{
          for(const row of targets())if(allows(row,side))decisions[row.key]=side;
          refreshSelections();
        };
        actions.append(btn);
      }
      scope.onchange=updateButtons;updateButtons();
      bulk.append(actions,el('p',t('sync.bulkHelp'),'help'));
      if(rows.some(row=>row.allowedSides && row.allowedSides.length<2))bulk.append(el('p',t('sync.restrictedSide'),'help'));
      host.append(bulk);
    }
    const previous=button('上一页'),next=button('下一页'),pageLabel=el('span');
    const navigation=el('div',null,'row');navigation.append(previous,pageLabel,next);
    const pageSize=16;let page=0,submit;
    previous.dataset.syncPage='previous';next.dataset.syncPage='next';
    previous.onclick=()=>{page--;draw();};next.onclick=()=>{page++;draw();};
    navigation.hidden=rows.length<=pageSize;
    host.append(navigation,list,el('p',t(view.file.target?(adapter.desktopHelp || 'sync.desktopHelp'):(adapter.webHelp || 'sync.webHelp')),'help'));
    function count() {
      let local=0,disk=0;
      for(const row of rows){
        const side=selectedSide(row);
        if(side==='local')local++;
        if(side==='disk')disk++;
      }
      const remaining=rows.length-local-disk;
      Object.assign(summary.dataset,{local,disk,remaining});
      summary.textContent=rows.length?t('sync.counts',{total:rows.length,local,disk,remaining}):t('sync.noChanges');
      if(submit)submit.disabled=remaining>0 || !!view.verificationMismatch;
    }
    function refreshSelections(){
      for(const {row,choice,badge} of visible){
        const side=selectedSide(row);choice.value=side;
        badge.textContent=t(row.kind==='conflict' && side?'sync.chosen':'sync.from.'+row.kind);
      }
      count();
    }
    function draw() {
      const start=page*pageSize, end=Math.min(start+pageSize,rows.length);
      previous.disabled=!page;next.disabled=end===rows.length;pageLabel.textContent=(start+1)+'–'+end+' / '+rows.length;
      list.replaceChildren();visible=[];
      for(const row of rows.slice(start,end)){
        const line=el('section',null,'world-sync-row');line.dataset.syncKind=row.kind;
        const title=adapter.rowTitle?adapter.rowTitle(row):differenceTitle(row);
        const info=el('div'),detail=el('details'),heading=authored('summary',title);
        detail.append(heading);
        detail.ontoggle=()=>{if(detail.open && detail.childElementCount===1)detail.append(adapter.rowView?.(row,view) || versions(row));};
        const badge=el('small',null,'world-sync-kind');
        info.append(badge,detail);
        const choice=el('select');choice.dataset.syncChoice=row.key;
        choice.setAttribute('aria-label',t('sync.choose')+' · '+title);
        if(!defaultSide(row))choice.add(new Option(t('sync.choose'),''));
        if(allows(row,'local'))choice.add(new Option(t('sync.useLocal'),'local'));
        if(allows(row,'disk'))choice.add(new Option(t('sync.useFile'),'disk'));
        choice.onchange=()=>{
          if(choice.value)decisions[row.key]=choice.value;else delete decisions[row.key];
          refreshSelections();
        };
        visible.push({row,choice,badge});
        line.append(info,choice);list.append(line);
      }
      refreshSelections();
    }
    draw();
    const action=view.file.target?'sync.applyDesktop':'sync.applyWeb';
    const choice=ui().ask({title:t('sync.compare'),body:'',content:host,actions:[
      {id:'sync-apply',label:t(action),kind:'btn-primary'},{id:'no',label:t('取消')},
    ]});
    const dialog=host.closest('.modal');dialog.classList.add('work-restore-dialog','world-sync-dialog');
    submit=dialog.querySelector('[data-act="sync-apply"]');count();
    return await choice==='sync-apply'?decisions:null;
  }

  async function confirmTransfer({kind,id,name,owners,busy},active) {
    if(!active())return false;
    const content=el('div',null,'world-sync-review'),list=el('ul');
    content.dataset.syncOwners='';
    for(const owner of owners)list.append(authored('li',root.TAFileSync.ownerLabel(owner),'world-sync-pair'));
    const intro=t('sync.transferPreview',{file:name,work:root.TAFileSync.ownerLabel({kind,id})});
    content.append(authored('p',busy?name:intro,'world-sync-pair'),list);
    if(busy)content.append(el('p',t('sync.ownerBusy'),'banner'));
    const actions=[{id:'no',label:t('取消')}];
    if(!busy)actions.push({id:'sync-transfer',label:t('sync.transferHere'),kind:'btn-primary'});
    const answer=await ui().ask({title:t('sync.transferLink'),body:'',content,actions});
    return answer==='sync-transfer' && active() && active;
  }
  function mountQuickExport(toolbar,work,kind) {
    const host=toolbar.querySelector(kind==='characters'?'[data-card-sync]':'[data-world-sync]');
    host?.installQuickExport(work);
  }
  function mount(toolbar,work,adapter) {
    const session=adapter.session, host=el('section',null,'world-sync-toolbar');
    host.setAttribute(adapter.host,'');if(adapter.host==='data-card-sync')host.classList.add('card-sync-toolbar');
    const info=el('div'),title=el('strong',t(adapter.title));
    const status=authored('p','');status.setAttribute('role','status');status.dataset.syncStatus='';
    const actions=el('div',null,'row');
    const check=button('sync.compare','data-sync-open'),undo=button('sync.undo','data-sync-undo'),unlink=button('sync.unlink','data-sync-unlink');
    undo.hidden=unlink.hidden=true;actions.append(check,undo,unlink);info.append(title,status);host.append(info,actions);
    toolbar.querySelector('.work-export-guide').before(host);
    let current=null, disk=null, busy=false, generation=0;
    const visible=()=>host.isConnected && root.TAStore.sameId(ui().state.sel[adapter.selection],work.id);
    let updateQuick;
    const selected=()=>root.TAStore.byId(ui().state.lib[adapter.collection],work.id);
    function controls() {
      check.disabled=busy;undo.disabled=busy;unlink.disabled=busy;
      updateQuick?.();
      check.textContent=t(current?.pending?'sync.resume':current?'sync.compare':adapter.choose);
      unlink.hidden=!current;undo.hidden=!session.canRestore(current,disk);
    }
    function report(key,extra='') {
      if(!visible())return;
      status.textContent=[t(key),extra].filter(Boolean).join(' · ');
    }
    async function refresh() {
      const ticket=++generation;
      try{
        const record=await session.binding(work.id);
        if(!visible() || ticket!==generation)return;
        current=record;disk=null;controls();
        if(!record){report('sync.unbound');return;}
        if(record.pending){report('sync.pending',record.name);return;}
        const dirty=()=>record.base && adapter.dirty(record,selected());
        if(record.target && root.nijanDesktop?.[adapter.reader]){
          report('sync.checking',record.name);
          const file=await root.nijanDesktop[adapter.reader](record.target);
          if(!visible() || ticket!==generation)return;
          disk=file;controls();
          const outer=record.base && file.hash!==record.hash, inner=await dirty();
          if(!visible() || ticket!==generation)return;
          const time=new Date().toLocaleTimeString(document.documentElement.lang,{hour:'2-digit',minute:'2-digit'});
          report(!record.base?'sync.notChecked':outer&&inner?'sync.bothChanged':outer?'sync.diskChanged':inner?'sync.localChanged':'sync.verified',record.name+' · '+t('sync.checkedAt',{time}));
        }else{
          const changed=await dirty();
          if(visible() && ticket===generation)report(record.needsVerify?(adapter.exported || 'sync.exported'):!record.base?'sync.notChecked':changed?'sync.localChanged':'sync.lastMatch',record.name);
        }
      }catch(error){if(ticket===generation && visible())status.textContent=describeError(error);}
    }
    async function act(task) {
      if(busy)return;
      busy=true;++generation;controls();
      try{
        const message=await task();
        if(message){
          if(visible())ui().renderStage();
          ui().toast(t(message),{kind:'success'});
        }else if(visible())await refresh();
      }catch(error){
        if(visible()){await refresh();if(visible())status.textContent=describeError(error);}
        if(error.exported)exportNotice(error.exported,error);
        else if(!visible() || !adapter.recover?.(error))ui().toast(describeError(error),{kind:'error'});
      }finally{busy=false;if(visible())controls();}
    }
    const card=adapter.collection==='characters',prefix=card?'cardSync':'worldSync';
    async function reveal(target) {
      try {await root.nijanDesktop[prefix+'Reveal'](target);}
      catch(error){ui().toast(describeError(error),{kind:'error'});}
    }
    function exportNotice(file,error) {
      const label=t(error?'sync.exportUnlinked':file.target?'sync.exportLinked':'sync.quickDownloaded');
      const location=[file.folderLabel,file.name].filter(Boolean).join(' / ');
      const reason=error?.cause?describeError(error.cause):'';
      ui().toast([label,location,reason].filter(Boolean).join(' · '),{
        kind:error?'warning':file.target?'success':'info',category:'storage',showDetails:true,
        action:file.target?{label:t('sync.reveal'),onClick:()=>reveal(file.target)}:undefined,
      });
    }
    host.installQuickExport=target=>{
      if(updateQuick || !root.TAStore.sameId(target?.id,work.id))return;
      const desktop=!!root.nijanDesktop?.[prefix+'QuickExport'];
      const quick=button(desktop?'sync.quickExport':'sync.quickDownload','data-sync-quick-export');
      const format=el('select'),change=button('sync.changeFolder','data-sync-change-folder');
      const open=button('sync.reveal','data-sync-reveal');
      if(card){
        format.dataset.syncExportFormat='';format.dataset.noTranslate='';
        format.setAttribute('aria-label',t('sync.exportFormat'));
        format.add(new Option('PNG','.png'));format.add(new Option('JSON','.json'));
        format.style.width='auto';actions.append(format);
      }
      actions.append(quick);
      if(desktop)actions.append(change,open);
      const confirmRelink=async name=>{
        if(!visible())return false;
        const result=await ui().ask({title:t('sync.quickExport'),
          body:authored('p',t('sync.exportRelink',{file:name}),'world-sync-pair'),
          actions:[{id:'no',label:t('取消')},{id:'sync-export-relink',label:t('sync.exportReplace'),kind:'btn-primary'}]});
        return result==='sync-export-relink' && visible();
      };
      const run=changeFolder=>act(async()=>{
        const file=await session.quickExport(work.id,{extension:format.value,changeFolder,confirmRelink,active:visible});
        if(!file)return;
        if(visible() && file.target)ui().renderStage();
        exportNotice(file);
      });
      quick.onclick=()=>run(false);change.onclick=()=>run(true);open.onclick=()=>reveal(current.target);
      updateQuick=()=>{
        quick.disabled=change.disabled=format.disabled=open.disabled=busy;
        open.hidden=!current?.target;
      };
      updateQuick();
    };
    host.reviewFile=(selectedFile,reviewedEdition)=>act(async()=>{
      report('sync.checking');
      let view=await session.inspect(work.id,selectedFile,request=>confirmTransfer(request,visible));
      if(!view || !visible())return;
      if(view.recovered)return view.recovered;
      if(adapter.prepare)view=await adapter.prepare(view,reviewedEdition);
      if(!view || !visible())return;
      let choices;
      try{choices=await compareDialog(view,adapter);}finally{adapter.cleanup?.(view);}
      if(choices && visible())return session.apply(view,choices);
    });
    check.onclick=()=>host.reviewFile();
    unlink.onclick=()=>act(async()=>{
      const record=current;
      const answer=await ui().ask({title:t('sync.unlink'),body:t(adapter.unlinkHelp || 'sync.unlinkHelp')+' '+record.name,
        actions:[{id:'no',label:t('取消')},{id:'unlink',label:t('sync.unlink'),kind:'btn-danger'}]});
      if(answer==='unlink' && visible()){await session.unlink(work.id,record);return 'sync.unlinked';}
    });
    undo.onclick=()=>act(async()=>{
      const record=current, before=structuredClone(selected()), file=disk;
      const answer=await ui().ask({title:t('sync.undo'),body:t('sync.undoHelp')+' '+record.name,
        actions:[{id:'no',label:t('取消')},{id:'undo-file',label:t('sync.undo'),kind:'btn-danger'}]});
      if(answer==='undo-file' && visible())return session.restore(before,record,file);
    });
    host.addEventListener('world-edited',event=>{
      if(!root.TAStore.sameId(event.detail,work.id) || !current || current.pending)return;
      report(disk && disk.hash!==current.hash?'sync.bothChanged':'sync.localChanged',current.name);
    });
    host.addEventListener('world-recheck',()=>{if(!busy && current?.target)refresh();});
    refresh();
  }
  // Only the mounted work receives these events. Folder reads and comparisons run on
  // explicit review or window focus, outside the typing and chip-editing paths.
  root.addEventListener?.('quilvori-world-edited',event=>{
    document.querySelector('[data-world-sync]')?.dispatchEvent(new CustomEvent('world-edited',{detail:event.detail}));
  });
  root.addEventListener?.('focus',()=>{
    document.querySelector('[data-world-sync],[data-card-sync]')?.dispatchEvent(new Event('world-recheck'));
  });
  root.addEventListener?.('quilvori-card-edited',event=>{
    document.querySelector('[data-card-sync]')?.dispatchEvent(new CustomEvent('world-edited',{detail:event.detail}));
  });
  root.TAFileSyncPanel={mount,mountQuickExport,fieldTitle:differenceTitle};
  root.TAWorldSyncPanel={mount:(toolbar,book)=>mount(toolbar,book,{
    host:'data-world-sync',collection:'worldBooks',selection:'book',session:root.TAWorldSyncSession,
    title:'sync.title',choose:'sync.chooseFile',reader:'worldSyncRead',
    dirty:(record,work)=>root.TAWorldSync.hasLocalChanges(record.base,work,record.name,record.stickerPackId),
  })};
})(globalThis);
