'use strict';
const assert=require('node:assert/strict');
const {once}=require('node:events');
const suite=require('./desktop-fixture.cjs');

suite('backup-preview',async({open,run,wait,click,file,win})=>{
  await open('backup');
  const packet=await run(async()=>{
    TAI18n.save({lang:'en'});TAI18n.apply();
    const lib=TAStore.emptyLibrary();
    lib.characters=Array.from({length:66},(_,i)=>({id:i,name:'Pilot '+i,description:'Local '+i,personality:'Retained '+i}));
    lib.themes=[{id:'base',name:'Base',vars:{}}];lib.activeThemeId='base';
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);TAUI.renderStage();
    window.previewCalls=[];
    const Native=window.Worker;
    window.Worker=class extends Native{
      postMessage(message,...rest){
        if(message.method){
          window.previewCalls.push(message.method);
          if(message.method==='prepare')window.sentDailyManuscript=Object.hasOwn(message.args[1] || {},'local');
          if(window.holdPreview===message.method){
            window.resumePreview=()=>super.postMessage(message,...rest);
            return;
          }
        }
        return super.postMessage(message,...rest);
      }
    };
    window.PreviewWorker=window.Worker;
    return {characters:lib.characters.map(row=>({id:row.id,description:'Incoming '+row.id}))};
  });
  const select=(index,value)=>run((index,value)=>{
    const entry=document.querySelectorAll('[data-merge-choice]')[index];
    if(!entry)throw Error('Missing choice row '+index);entry.value=value;entry.dispatchEvent(new Event('change',{bubbles:true}));
  },index,value);
  const show=async()=>{await file(packet,'conflicting-rows.json');await click('#load-backup');};
  const modal=()=>wait(()=>!!document.querySelector('[data-act=merge]'),'merge review');
  const done=()=>wait(()=>!document.querySelector('#app').inert && !document.querySelector('#modal-root.show') &&
    !!document.querySelector('[data-verification-status]'),'restore verified');
  const navigate=(direction)=>run(direction=>{
    const label=TAUI.t(direction==='next'?'下一页':'上一页');
    const button=[...document.querySelectorAll('#modal-root button')].find(b=>b.textContent===label);
    if(!button||button.disabled)throw Error('Missing '+direction+' page');button.click();
  },direction);

  const original=await run(()=>TALibraryDB.revision());
  await run(()=>{window.holdPreview='prepare';});await show();
  await wait(()=>typeof window.resumePreview==='function','worker started its cancellable preparation');
  await click('[data-restore-preparing] button');
  await wait(()=>!document.querySelector('[data-restore-preparing]'),'cancel before the review opens');
  assert.ok(await run(()=>!document.querySelector('#modal-root.show')));
  assert.equal(await run(()=>window.sentDailyManuscript),false,'saved daily data stays out of postMessage');
  assert.equal(await run(()=>TALibraryDB.revision()),original);

  await run(()=>{window.holdPreview=null;delete window.resumePreview;});await show();await modal();
  assert.equal(await run(()=>document.querySelectorAll('[data-merge-choice]').length),30);
  await select(2,'backup');await navigate('next');
  await wait(()=>document.querySelector('.integrity-conflicts summary')?.textContent.includes('Pilot 30'),'second conflict page');
  await run(()=>{document.querySelector('.integrity-conflicts details').open=true;});
  await wait(()=>document.querySelector('.integrity-diff')?.textContent.includes('Incoming 30'),'load the complete values of one conflict');
  await select(0,'backup');await navigate('next');
  await wait(()=>document.querySelectorAll('[data-merge-choice]').length===6,'third conflict page');
  await navigate('prev');await wait(()=>document.querySelector('[data-merge-choice]')?.value==='backup','preserve page two choice');
  await run(()=>{window.holdPreview='resolve';});await click('[data-act=merge]');
  await wait(()=>typeof window.resumePreview==='function','confirmed merge is waiting for its worker');
  const blocked=once(win.webContents,'will-prevent-unload',{signal:AbortSignal.timeout(7000)});
  win.webContents.reload();await blocked;
  await run(()=>{window.holdPreview=null;window.resumePreview();delete window.resumePreview;});
  await done();
  assert.deepEqual(await run(async()=>{
    const {library}=await TALibraryDB.readCommittedLibrary();
    return [2,30,31].map(i=>[library.characters[i].id,library.characters[i].description,library.characters[i].personality]);
  }),[[2,'Incoming 2','Retained 2'],[30,'Incoming 30','Retained 30'],[31,'Local 31','Retained 31']]);
  const calls=await run(()=>window.previewCalls);
  assert.ok(['prepare','page','values','resolve'].every(call=>calls.includes(call)));

  await run(()=>{window.holdPreview='resolve';});await show();await modal();await click('[data-act=replace]');
  await wait(()=>typeof window.resumePreview==='function','accepted change is still being calculated');
  await run(async()=>{
    const card=TAUI.state.lib.characters[0];card.description='Later edit after accepting';
    TAUI.markDirty('characters',0);if(!await TAUI.flush())throw Error('Save failed');
    window.holdPreview=null;window.resumePreview();delete window.resumePreview;
  });
  await wait(()=>[...document.querySelectorAll('.toast-message')].some(el=>/changed|变化/i.test(el.textContent)),'intervening edit cancelled the stale result');
  assert.equal(await run(async()=>(await TALibraryDB.readCommittedLibrary()).library.characters[0].description),'Later edit after accepting');
  assert.ok(await run(()=>window.dispatchEvent(new Event('beforeunload',{cancelable:true}))),'failed restore released the unload guard');

  await run(()=>{window.Worker=undefined;});
  await show();await modal();await select(0,'backup');await click('[data-act=merge]');
  await wait(()=>TAUI.state.lib.characters[0].description==='Incoming 0','Worker-free compatibility merge');
  assert.equal(await run(async()=>(await TALibraryDB.readCommittedLibrary()).library.characters[0].personality),'Retained 0');
  await run(()=>{window.Worker=window.PreviewWorker;});
  await file({atelier:'tavern-atelier',libraryVersion:1,backupVersion:2,library:{characters:[]},
    workState:{drafts:[{}],versions:[],records:[],limits:[]}},'broken-work.json');
  await click('#load-backup');await wait(()=>[...document.querySelectorAll('.toast-message')].some(row=>
    row.textContent.includes(TAUI.t('工作状态备份内容无效')+' (drafts)')),'worker validation errors retain their localized label and field address');
  console.log('Restore preview verified cancellable preparation, 66 lazy conflict rows, preserved choices and partial fields, a concurrent save during resolution, and the fallback without Workers.');
  // An older, complete backup predates the script and rule IDs. The default
  // merge must keep them on disk as well as in the conflict preview.
  await open('index');
  const result=await run(async()=>{
    const lib=TAStore.emptyLibrary();
    lib.characters=[{...TACharacterEditor.create(),id:0,name:'Keeper',embeddedBookId:'0'}];
    lib.worldBooks=[{id:0,name:'Harbor',entries:[]}];
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);
    async function apply(full){
      const spec=TAStatusBuilder.createLivePreset('romance',TAUI.t),live=TAUI.state.lib;
      await TAStatusLiveEditor.save(live,live.characters[0],{spec,world:full,script:full,embed:full,
        rule:true,greeting:true,destination:'post_history_instructions'},TAStatusBuilder.compileStatusBar(spec,TAUI.t));
    }
    await apply(false);
    const initial=await TALibraryDB.workingState(true);
    const blob=await TAFormats.backupBlob(TAFormats.backupOf(initial.library,initial.state,initial.syncHints));
    await apply(true);
    const before=structuredClone(TAUI.state.lib.characters[0].statusBar);
    const preview=await TABackupPreviewClient.open(blob,false,new AbortController().signal);
    try{
      const paths=preview.summary.firstPage.filter(row=>row.path.includes('statusBar')).map(row=>row.path.at(-1));
      const {candidate,expectedState,hints,token}=await preview.resolve('merge',new Map());
      const transfer=TAWorkBackup.transfer({token},expectedState,'merge');
      await TAUI.commitLibrary(candidate,[],false,null,{transfer,syncHints:hints});
      const kept=(await TALibraryDB.workingState(true)).library.characters[0].statusBar;
      await apply(true);
      const {library}=await TALibraryDB.workingState(true);
      return {paths,before,kept,ids:[library.regexScripts,library.characters[0].stMetadata.extensions.regex_scripts,
        library.worldBooks[0].entries].map(list=>list.map(row=>row.id))};
    }finally{preview.close();}
  });
  assert.deepEqual(result.paths,['statusBar']);assert.deepEqual(result.kept,result.before);
  assert.deepEqual(result.ids,[[result.before.scriptId],[result.before.scriptId],[result.before.worldEntryId]]);
  // A05. Follow real v2 backup bytes through the preview Worker, IndexedDB
  // transfer, two independent history restores and a new workshop application.
  const copied=await run(async()=>{
    const {state}=TAUI,store=TAStore,tag='Wave 2 copy history';
    const kinds=['characters','worldBooks','regexScripts'];
    for(const kind of kinds.slice(0,2))await TAHistory.save(kind,state.lib[kind][0],tag);
    const source=await TALibraryDB.workingState(true);
    const blob=await TAFormats.backupBlob(TAFormats.backupOf(source.library,source.state,source.syncHints));
    const local=structuredClone(state.lib);
    local.characters[0].name='Retained local card';
    local.worldBooks[0].name='Retained local book';
    local.regexScripts[0].scriptName='Retained local script';
    await TAUI.commitLibrary(local);
    const before=await TALibraryDB.workingState(true);
    const preview=await TABackupPreviewClient.open(blob,false,new AbortController().signal);
    try{
      const choices=new Map(preview.summary.firstPage.filter(row=>kinds.includes(row.owner?.collection)).map(row=>[row.key,'copy']));
      const {candidate,expectedState,hints,token}=await preview.resolve('merge',choices);
      await TAUI.commitLibrary(candidate,[],false,null,{transfer:TAWorkBackup.transfer({token},expectedState,'merge'),syncHints:hints});
    }finally{preview.close();}
    const [card,book,script]=kinds.map(kind=>state.lib[kind].find(row=>store.sameId(row.backupCopyOf,local[kind][0].id)));
    if(!card || !book || !script)throw Error('Missing a conflict copy');
    const ids=[card.id,book.id,script.id],entry=book.entries[0].id;
    for(const [kind,work] of [['worldBooks',book],['characters',card]]){
      const version=(await TAHistory.list(kind,work.id)).find(row=>row.label===tag);
      if(!version)throw Error('Missing copied '+kind+' history');
      await TAHistory.restore(version,store.byId(state.lib[kind],work.id));
    }
    const current=store.byId(state.lib.characters,card.id),draft=TAStatusLiveEditor.load(state.lib,current);
    await TAStatusLiveEditor.save(state.lib,current,draft,TAStatusBuilder.compileStatusBar(draft.spec,TAUI.t));
    const {library}=await TALibraryDB.workingState(true);
    const saved=store.byId(library.characters,card.id),rules=store.byId(library.worldBooks,book.id).entries;
    return {ids,entry,selected:[draft.world,draft.script,draft.embed],binding:[saved.statusBar.bookId,
      saved.statusBar.worldEntryId,saved.statusBar.scriptId,saved.stMetadata.extensions.regex_scripts.map(s=>s.id)],
      rules:rules.map(row=>[row.id,row.workSource?.characterId,row.workSource?.bookId]),
      retained:kinds.map(kind=>store.sameValue(store.byId(library[kind],local[kind][0].id),before.library[kind][0])),
      counts:kinds.map(kind=>library[kind].length)};
  });
  const [cardId,bookId,scriptId]=copied.ids;
  assert.deepEqual(copied.selected,[true,true,true]);
  assert.deepEqual(copied.binding,[bookId,copied.entry,scriptId,[scriptId]]);
  assert.deepEqual(copied.rules,[[copied.entry,cardId,bookId]]);
  assert.deepEqual(copied.counts,[2,2,2]);assert.deepEqual(copied.retained,[true,true,true]);
  console.log('A05: v2 Worker merge, history rollback, and reapplication kept the copied ownership graph isolated.');
});
