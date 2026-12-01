'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {BrowserWindow}=require('electron');
const {poll,waitForWorkbench}=require('./desktop-readiness.cjs');
const suite=require('./desktop-fixture.cjs');

async function legacyData(packet){
  const win=new BrowserWindow({show:false,webPreferences:{partition:'restore-verification-legacy',contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
  const run=(fn,...args)=>win.webContents.executeJavaScript('('+fn.toString()+')(...'+JSON.stringify(args)+')',true);
  try{
    win.webContents.session.webRequest.onBeforeRequest((req,done)=>done({cancel:/^https?:/.test(req.url)}));
    await win.loadURL('about:blank');
    const debug=win.webContents.debugger;debug.attach('1.3');
    try{
      await debug.sendCommand('Page.enable');
      await debug.sendCommand('Page.addScriptToEvaluateOnNewDocument',{source:'Object.defineProperty(window,"indexedDB",{value:undefined});'});
      await win.loadFile(path.join(__dirname,'..','backup.html'));
    }finally{debug.detach();}
    await waitForWorkbench(run,'backup');
    assert.equal(await run(()=>!!TALibraryDB.database()),false);
    await run(doc=>{TAUI.pickFile=async()=>new File([JSON.stringify(doc)],'old-library.json');document.querySelector('#load-backup').click();},packet);
    await poll(()=>run(()=>!!document.querySelector('#modal-root [data-act=replace]')),'legacy backup preview');
    await run(()=>document.querySelector('#modal-root [data-act=replace]').click());
    await poll(()=>run(()=>document.querySelector('[data-verification-status]')?.textContent===TAUI.t('verifyRestore.match')),'real localStorage readback');
    assert.deepEqual(await run(()=>[
      document.querySelector('[data-restore-verification]').textContent.includes(TAUI.t('verifyRestore.legacy')),
      JSON.parse(localStorage.getItem(TAStore.KEY)).worldBooks[0].id
    ]),[true,0]);
  }finally{win.destroy();}
}

suite('restore-verification',async({open,run,wait,click,file,win})=>{
  await open('backup');
  const packet=await run(()=>{
    TAI18n.save({lang:'en'});TAI18n.apply();
    const library=TAStore.verify({
      characters:[{id:0,name:'Keeper',embeddedBookId:0,avatarAssetId:0},{id:7,name:'Keeper',embeddedBookId:0}],
      worldBooks:[{id:0,name:'North harbor',entries:[{id:0,stUid:0,comment:'Ferry',keys:['pier'],content:'The ferry leaves.'}]}],
      assets:[{id:0,name:'Portrait',kind:'avatar',dataUrl:document.createElement('canvas').toDataURL('image/png')}],
      dialogueTests:[{id:0,bookId:0,name:'At the pier',dialogue:'We reached the pier.',scanDepth:1,budget:512,recursion:false,
        expectations:[{id:0,name:'Ferry',active:true}]}],
    });
    const draft=NIJANAI.proposal(library,'create:character',{character:{name:'Unpublished keeper',description:'Draft passage'}},{brief:'Write a fixture'});
    draft.batchId='verification-batch';draft.id='verification-plan';
    const state={drafts:[{plan:draft,time:100}],records:[{id:'receipt',task:'create:world',label:'Review',output:'Synthetic reply',startedAt:'2030-01-01'}],
      versions:[{kind:'worldBooks',id:0,time:100,label:'Harbor at dusk',reason:'Manual snapshot',value:library.worldBooks[0]}],
      limits:[{kind:'worldBooks',id:0,keep:4}]};
    return TAFormats.backupOf(library,state,[{kind:'characters',id:0,name:'Quay.png'},{kind:'worldBooks',id:0,name:'Harbor.json'}]);
  });
  const complete=()=>wait(()=>document.querySelector('[data-verification-status]')?.textContent===TAUI.t('verifyRestore.match'),'committed records match');
  const show=async (doc,mode)=>{
    await file(doc,'verification-fixture.json');await click('#load-backup');
    await wait(()=>!!document.querySelector('#modal-root [data-act=replace]'),'backup preview');
    if(mode)await click('#modal-root [data-act='+mode+']');
  };
  const expand=async name=>{
    await run(name=>{document.querySelector('[data-verification-list="'+name+'"]').open=true;},name);
    await wait(name=>!!document.querySelector('[data-verification-list="'+name+'"] li'),'report details',name);
  };
  const selectSources=()=>run(()=>{
    TAUI.state.replyReference={characterId:0,bookId:0,scope:'selected',entryIds:[0]};
    TAUI.state.scriptCastIds=[0];TAUI.state.journalScope={chatId:0,from:1,to:1};
    TAUI.state.regexExamples={original:'Previous manuscript',expected:'Change',unchanged:'Other',includeInAI:true};
    TATaskActivity.state('create:quick').prompt='Previous project request';
    TAUI.state.loreUndo ||= new Map();TAUI.state.loreUndo.set(0,['previous library']);return TALibraryDB.identity();
  });
  const replaced=prior=>run(prior=>TALibraryDB.identity()!==prior && TAUI.state.replyReference===null && !TAUI.state.loreUndo?.size &&
    !TACreationAssist.context('regex',null,'Test').regexExamples && !TACreationAssist.context('script',null,'Test').availableCharacters.length &&
    !TAUI.state.journalScope && !TATaskActivity.state('create:quick').prompt,prior);
  const beforeReplace=await selectSources();
  await show(packet,'replace');await complete();
  assert.ok(await replaced(beforeReplace),'restoring all work state invalidates transient sources and undo');
  assert.equal(await run(()=>document.querySelector('[data-verification-count=drafts]').textContent.endsWith('1')),true);
  assert.equal(await run(()=>document.querySelector('[data-verification-count=versions]').textContent.endsWith('1')),true);
  assert.equal(await run(()=>document.querySelector('[data-verification-count=records]').textContent.endsWith('1')),true);
  await expand('relink');
  assert.deepEqual(await run(()=>Array.from(document.querySelectorAll('[data-verification-list=relink] li span'),el=>el.textContent)),
    ['Character card · Keeper (#0)','World book · North harbor (#0)']);
  await click('[data-verification-list=relink] li [data-verify-action]');
  await wait(()=>!!document.querySelector('[data-sync-overview] [data-overview-work="0"][data-kind="characters"][aria-pressed="true"]'),'reconnect opens the correct same-name card');
  await click('#modal-root [data-act=close]');
  const revision=await run(()=>TALibraryDB.revision());
  await show(packet,'no');assert.equal(await run(()=>TALibraryDB.revision()),revision);
  await click('[data-nav=home]');await click('[data-nav=backup]');await complete();
  await expand('cases');await click('[data-verification-list=cases] [data-verify-action]');
  try{await wait(()=>!!document.querySelector('[data-dialogue-report] [data-verdict=pass]'),'re-run the restored book’s saved case');}
  catch(error){throw Error(error.message+' '+JSON.stringify(await run(()=>({route:TAUI.state.route,book:TAUI.state.sel.book,
    trigger:document.querySelector('[data-context=trigger]')?.open,run:document.querySelector('[data-dialogue-run-all]')?.disabled,
    report:document.querySelector('[data-dialogue-report],[data-verification-status]')?.textContent,
    toasts:[...document.querySelectorAll('.toast-message')].map(el=>el.textContent).slice(-3)}))));}
  assert.equal(await run(()=>TAUI.state.sel.book),0);assert.equal(await run(()=>TALibraryDB.revision()),revision);
  await click('[data-nav=backup]');await complete();
  win.setContentSize(390,760);
  for(const lang of ['en','zh','ja','ru','ko','th']){
    const fit=await run(lang=>{
      TAI18n.save({lang});TAI18n.apply();TAUI.renderStage();
      const box=document.querySelector('[data-restore-verification]');
      return [box.querySelector('h3').textContent,box.scrollWidth<=box.clientWidth+2];
    },lang);
    assert.doesNotMatch(fit[0],/verifyRestore\./);assert.equal(fit[1],true,lang+' narrow report');
  }
  await run(()=>{TAI18n.save({lang:'en'});TAI18n.apply();TAUI.renderStage();});win.setContentSize(1280,900);
  const peer=new BrowserWindow({show:false,webPreferences:{session:win.webContents.session,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
  const runPeer=fn=>peer.webContents.executeJavaScript('('+fn.toString()+')()',true);
  // This is the same export used when an author explicitly saves the current
  // window's unsaved manuscript together with the device's working records.
  const detachedExport=async()=>{
    const snapshot=await TALibraryDB.workingState(false,true);
    const backup=TAFormats.backupOf(TAUI.state.lib,snapshot.state,snapshot.syncHints);
    return {current:TALibraryDB.revision(),disk:snapshot.revision,files:backup.syncHints?.map(h=>h.name).sort() ?? [],records:backup.workState.records.length};
  };
  try{
    await peer.loadFile(path.join(__dirname,'..','backup.html'));
    await waitForWorkbench(runPeer,'backup');
    assert.deepEqual(await runPeer(detachedExport),{current:revision,disk:revision,files:['Harbor.json','Quay.png'],records:1});
    await runPeer(()=>TAHistory.save('worldBooks',TAUI.state.lib.worldBooks[0],'Snapshot from a second window'));
    await wait(()=>document.querySelector('[data-verification-status]')?.textContent===TAUI.t('verifyRestore.outdated'),'a history-only change in a second window expires the old report');
    assert.equal(await run(()=>TALibraryDB.revision()),revision);
    const retargeted=structuredClone(packet);
    retargeted.syncHints.find(h=>h.kind==='characters').name='Different-file.png';
    await show(retargeted,'replace');await complete();
    const updated=await run(()=>TALibraryDB.revision());
    assert.notEqual(updated,revision);
    assert.deepEqual(await runPeer(detachedExport),{current:revision,disk:updated,files:[],records:1});
    await peer.loadFile(path.join(__dirname,'..','backup.html'));await waitForWorkbench(runPeer,'backup');
    assert.deepEqual(await runPeer(detachedExport),{current:updated,disk:updated,files:['Different-file.png','Harbor.json'],records:1});
    await runPeer(()=>TACreationRecords.save({id:'peer-result',task:'create:world',output:'New synthetic reply',startedAt:'2030-01-02',epoch:TACreationRecords.epoch()}));
    assert.equal((await runPeer(detachedExport)).records,2);
    await wait(()=>document.querySelector('[data-verification-status]')?.textContent===TAUI.t('verifyRestore.outdated'),'an independently saved model response expires the report across windows');
    assert.equal(await run(()=>TALibraryDB.revision()),updated);
    await show(packet,'replace');await complete();
    const draftRevision=await run(()=>TALibraryDB.revision());
    await run(async()=>{
      const draft=NIJANAI.proposal(TAUI.state.lib,'create:character',{character:{name:'Later draft'}},{brief:'Second synthetic draft'});
      draft.batchId='second-verification-batch';await TAStudioDrafts.keep(draft);
    });
    await wait(()=>document.querySelector('[data-verification-status]')?.textContent===TAUI.t('verifyRestore.outdated'),'an independently saved draft expires the report');
    assert.equal(await run(async()=>(await TALibraryDB.workingState()).state.drafts.length),2);
    assert.equal(await run(()=>TALibraryDB.revision()),draftRevision);
  }finally{peer.destroy();}
  // A separate history write after the restore transaction must not be compared
  // to the accepted backup, even if it finishes before readback starts.
  await run(()=>{
    const commit=TAUI.commitLibrary;
    TAUI.commitLibrary=async(...args)=>{
      const saved=await commit(...args);
      if(args[4]?.transfer){
        TAUI.commitLibrary=commit;
        await TAHistory.save('worldBooks',TAUI.state.lib.worldBooks[0],'Snapshot between commit and readback');
      }
      return saved;
    };
  });
  await show(packet,'replace');
  await wait(()=>document.querySelector('[data-verification-status]')?.textContent===TAUI.t('verifyRestore.interrupted'),'a concurrent snapshot is not reported as a restore discrepancy');
  assert.equal(await run(()=>document.querySelector('[data-verification-list=differences]')===null),true);
  const edited=structuredClone(packet);edited.library.worldBooks[0].entries[0].content='Revised by another author.';
  await show(edited);await run(()=>{
    const select=Array.from(document.querySelectorAll('[data-merge-choice]')).find(el=>el.closest('article').querySelector('summary').textContent.includes('North harbor'));
    if(!select)throw Error('Missing world-book conflict');
    select.value='copy';select.dispatchEvent(new Event('change',{bubbles:true}));
  });
  await click('#modal-root [data-act=merge]');await wait(()=>TAUI.state.lib.worldBooks.length===2,'separate backup edition');await complete();
  await expand('cases');assert.equal(await run(()=>document.querySelectorAll('[data-verification-list=cases] li').length),2);
  assert.ok(await run(()=>TAUI.state.lib.dialogueTests.some(c=>c.bookId!==0 && c.id!==0)));
  await run(async()=>{const lib=TAUI.state.lib;await TAUI.commitLibrary({...lib,settings:{...lib.settings,backupNote:'Subsequent save'}});});
  await wait(()=>document.querySelector('[data-verification-status]')?.textContent===TAUI.t('verifyRestore.outdated'),'old report is identified');
  assert.equal(await run(()=>[...document.querySelectorAll('[data-verify-action]')].every(el=>el.disabled)),true);

  const partial={...packet};delete partial.workState;delete partial.backupVersion;delete partial.syncHints;
  const beforePartial=await selectSources();await show(partial,'replace');await complete();
  assert.ok(await replaced(beforePartial),'an older library-only backup also replaces this collection');
  assert.ok(await run(()=>document.querySelector('[data-restore-verification]').textContent.includes(TAUI.t('verifyRestore.works'))));
  assert.ok(!await run(()=>!!document.querySelector('[data-verification-list=relink]')));
  const priorHistory=await run(()=>TAHistory.list('worldBooks',0));assert.ok(priorHistory.length);
  // Change an already committed record in the disposable database, leaving its in-memory
  // counted rows and the restore candidate untouched. The report must see the disk value.
  await run(()=>{
    const commit=TAUI.commitLibrary;
    TAUI.commitLibrary=async(...args)=>{
      const result=await commit(...args);
      if(args[4]?.transfer){
        TAUI.commitLibrary=commit;
        const db=TALibraryDB.database(),tx=db.transaction('libraryRecords','readwrite'),table=tx.objectStore('libraryRecords');
        const request=table.get(JSON.stringify(['worldBooks',0]));
        await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);
          request.onsuccess=()=>{const row=request.result;row.value.entries[0].content='Changed on disk only';table.put(row);};});
      }
      return result;
    };
  });
  await show(packet,'replace');
  await wait(()=>document.querySelector('[data-verification-status]')?.textContent===TAUI.t('verifyRestore.differences'),'disk-only change detected');
  await expand('differences');
  assert.ok(await run(()=>document.querySelector('[data-verification-list=differences]').textContent.includes('entries[0].content')));
  assert.equal(await run(()=>TAUI.state.lib.worldBooks[0].entries[0].content),'The ferry leaves.');
  assert.equal(await run(async()=>(await TALibraryDB.readCommittedLibrary()).library.worldBooks[0].entries[0].content),'Changed on disk only');
  await show(packet,'replace');await complete();

  await run(()=>{
    const original=TALibraryDB.workingState;
    TALibraryDB.workingState=async(...args)=>{
      if(args[0]===true){TALibraryDB.workingState=original;throw Error('Synthetic storage read failed');}
      return original(...args);
    };
  });
  await show(packet,'replace');
  await wait(()=>document.querySelector('[data-verification-status][role=alert]')?.textContent.includes('Synthetic storage read failed'),'failed readback is reported after a successful commit');
  assert.equal(await run(async()=>(await TALibraryDB.readCommittedLibrary()).library.worldBooks.length),1);

  await file(packet,'one-work.json');await click('#restore-work');
  await wait(()=>!!document.querySelector('[data-restore-work-list]'),'single-work preview');
  await run(()=>{
    const el=document.querySelector('[data-restore-work-list]');el.value=JSON.stringify(['worldBooks',0]);el.dispatchEvent(new Event('change'));
    const selected=document.querySelector('[data-restore-dep="dialogueTests"]');if(!selected.checked)selected.click();
    const history=Array.from(document.querySelectorAll('#modal-root details')).find(d=>d.querySelector('summary')?.textContent.includes(TAUI.t('此作品的历史快照')));
    history.open=true;
  });
  await wait(()=>!!document.querySelector('[data-restore-snapshot]'),'history available');await click('[data-restore-snapshot]');
  await click('#modal-root [data-act="restore-work"]');
  await wait(()=>TAUI.state.lib.worldBooks.length===2 && !!document.querySelector('[data-open-restored-work]'),'single work saved');
  await complete();await expand('cases');
  const copy=await run(()=>TAUI.state.lib.worldBooks.find(b=>b.backupCopyOf===0).id);
  assert.ok(await run((copy)=>document.querySelector('[data-verification-list=cases] li').textContent.includes('(#'+copy+')'),copy));
  assert.equal(await run(()=>document.querySelectorAll('[data-verification-list=cases] li').length),1);
  await expand('relink');assert.equal(await run(()=>document.querySelectorAll('[data-verification-list=relink] li').length),1);
  assert.ok(await run(async id=>(await TALibraryDB.syncInventory()).hints.some(h=>h.kind==='worldBooks' && h.id===id && h.name==='Harbor.json'),copy));
  assert.ok(await run(()=>document.querySelector('[data-verification-count=versions]').textContent.endsWith('1')));
  const retained=structuredClone(packet);retained.library.characters[0].description='Change the first card only.';
  await file(retained,'retain-shared-book.json');await click('#restore-work');
  await wait(()=>!!document.querySelector('[data-restore-work-list]'),'choose a card to restore in place');
  await run(()=>{
    const works=document.querySelector('[data-restore-work-list]');works.value=JSON.stringify(['characters',0]);works.dispatchEvent(new Event('change'));
    const mode=document.querySelector('[data-restore-mode]');mode.value='replace';mode.dispatchEvent(new Event('change'));
    const book=document.querySelector('[data-restore-dep="worldBooks"]');if(book.checked)book.click();
  });
  await click('[data-act="restore-work"]');await wait(()=>!!document.querySelector('[data-act="replace-work"]'),'confirm keeping the live book');
  await click('[data-act="replace-work"]');
  await wait(()=>TAUI.state.lib.characters[0].description==='Change the first card only.','updated card');await complete();
  await expand('shared');
  assert.deepEqual(await run(()=>[...document.querySelectorAll('[data-verification-list=shared] li span')].map(el=>el.textContent)),[
    'World book · North harbor (#0) · Character card · Keeper (#0)','World book · North harbor (#0) · Character card · Keeper (#7)',
  ]);
  assert.equal(await run(()=>!!document.querySelector('[data-verification-count=worldBooks]')),false);
  await click('[data-verification-list=shared] li:nth-child(2) [data-verify-action]');
  await wait(()=>TAUI.state.route==='characters' && TAUI.state.sel.character===7,'navigate to the other same-name reader');
  await click('[data-nav=backup]');
  // The candidate's empty-case link uses the same typed search target as the restore report.
  await run(async()=>{
    const lib=TAUI.state.lib;
    await TAUI.commitLibrary({...lib,worldBooks:[...lib.worldBooks,{id:'no-cases',name:'Third book',entries:[]}]});
    TAUI.go('backup');TADialogueTestPanel.mountCandidate(document.querySelector('#backup-note'),'no-cases',()=>null,{open:true});
  });
  await wait(()=>!!document.querySelector('[data-dialogue-proposal="no-cases"] button'),'empty candidate has an editor action');
  await click('[data-dialogue-proposal="no-cases"] button');
  await wait(()=>TAUI.state.route==='lore' && TAUI.state.sel.book==='no-cases' && document.querySelector('[data-context=trigger]')?.open,'open the candidate book to create its first test');
  await click('[data-nav=backup]');
  const broken=structuredClone(partial);
  const diskOnly=structuredClone(partial);diskOnly.library.quickReplySets=[{id:'00',name:'Signals',replies:[],workSource:{characterId:0,bookId:0,entryIds:[0]}}];
  await run(()=>{
    const commit=TAUI.commitLibrary;TAUI.commitLibrary=async(...args)=>{
      TAUI.commitLibrary=commit;const result=await commit(...args);
      const tx=TALibraryDB.database().transaction('libraryRecords','readwrite'),records=tx.objectStore('libraryRecords');
      const row=records.get(JSON.stringify(['quickReplySets','00']));row.onsuccess=()=>{const item=row.result;item.value.workSource.entryIds=['00'];records.put(item);};
      const book=records.get(JSON.stringify(['worldBooks',0]));book.onsuccess=()=>{const item=book.result;item.value.name='Stored harbor';records.put(item);};
      await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});return result;
    };
  });
  await show(diskOnly,'replace');
  await wait(()=>document.querySelector('[data-verification-status]')?.textContent===TAUI.t('verifyRestore.differences'),'persisted Quick Reply differs from accepted backup');
  await expand('attention');assert.equal(await run(()=>document.querySelector('[data-verification-list=attention] li span')?.textContent),
    await run(()=>TAUI.t('快捷回复')+' · Signals (#00) · '+TAUI.t('世界书')+' · Stored harbor (#0) · '+TAUI.t('verifyRestore.replyEntry')+' (#00)'));
  assert.deepEqual(await run(()=>TAUI.state.lib.quickReplySets[0].workSource.entryIds),[0]);
  broken.library.quickReplySets=[{id:0,name:'Dock replies',replies:[],workSource:{characterId:'00',bookId:'gone',bookName:'Former guide',entryIds:['00','00']}},
    {id:'00',name:'Dock replies',replies:[],workSource:{characterId:'0',bookId:0,entryIds:['0']}},
    {id:'unbound',name:'Orphan entry',replies:[],workSource:{entryIds:[0]}}];
  await show(broken,'replace');
  await wait(()=>document.querySelector('[data-verification-status]')?.textContent===TAUI.t('verifyRestore.matchWithLinks',{count:4}),'restored text matches with four broken reply sources');
  for(const lang of ['zh','ja','ru','ko','th','en']){
    await run(lang=>{TAI18n.save({lang});TAI18n.apply();TAUI.renderStage();},lang);await expand('attention');
    assert.deepEqual(await run(()=>Array.from(document.querySelectorAll('[data-verification-list=attention] li span'),el=>el.textContent)),
      await run(()=>{const reply=TAUI.t('快捷回复')+' · Dock replies (#0) · ',entry=TAUI.t('verifyRestore.replyEntry');
        return [reply+TAUI.t('verifyRestore.replyCard')+' (#00)',reply+TAUI.t('verifyRestore.replyBook')+' (#gone)',
          reply+TAUI.t('世界书')+' · Former guide (#gone) · '+entry+' (#00)',
          TAUI.t('快捷回复')+' · Orphan entry (#unbound) · '+TAUI.t('verifyRestore.replyNoBook')+' · '+entry+' (#0)'];}),lang);
  }
  for(const [n,field,word] of [[1,'characterId','00'],[2,'bookId','Former guide']]){
    await click('[data-verification-list=attention] li:nth-child('+n+') [data-verify-action]');
    await wait((field,word)=>TAUI.state.sel.qr===0 && document.activeElement?.dataset.replyMissing===field &&
      document.activeElement.textContent.includes(word),'locate the missing work by stored ID or its former title',field,word);
    await click('[data-nav=backup]');await expand('attention');
  }
  await click('[data-verification-list=attention] li:nth-child(3) [data-verify-action]');
  await wait(()=>TAUI.state.route==='quick' && TAUI.state.sel.qr===0 && document.querySelector('[data-reply-source-entry]')?.value==='00' &&
    document.activeElement?.matches('[data-unlink-reply-entry]'),'broken reply entry opens the exact same-name owner and unlink control');
  await click('[data-nav=backup]');
  const beforeMerge=await selectSources();await show(broken);await click('#modal-root [data-act=no]');
  assert.equal(await run(()=>TALibraryDB.identity()),beforeMerge);
  const revisionBeforeMerge=await run(()=>TALibraryDB.revision());
  await show(broken,'merge');await wait(prior=>TALibraryDB.revision()>prior && !document.querySelector('#modal-root.show') && TAUI.state.save==='saved' &&
    document.querySelector('[data-verification-status]')?.textContent===TAUI.t('verifyRestore.matchWithLinks',{count:4}),'new legacy merge verified',revisionBeforeMerge);
  assert.deepEqual(await run(()=>[TALibraryDB.identity(),TAUI.state.replyReference,TAUI.state.loreUndo.get(0)]),
    [beforeMerge,{characterId:0,bookId:0,scope:'selected',entryIds:[0]},['previous library']],'a merge retains this library and its active choices');
  assert.deepEqual(await run(()=>[TACreationAssist.context('regex',null,'Test').regexExamples.original,
    TACreationAssist.context('script',null,'Test').availableCharacters[0]?.id,TAUI.state.journalScope.chatId,TATaskActivity.state('create:quick').prompt]),
    ['Previous manuscript',0,0,'Previous project request']);
  for(const action of ['#backup-demo','#backup-clear']){
    const prior=await selectSources();await click(action);await click('#modal-root [data-act=yes]');
    await wait(prior=>TALibraryDB.identity()!==prior && TAUI.state.save==='saved','new manuscript collection',prior);
    assert.ok(await replaced(prior),'sample and empty libraries reset transient links and undo');
  }
  await legacyData(partial);
  console.log('Restore readback verified stored content, shared works, remapped cases, recovery actions, old backups, six locales and a disk-only discrepancy.');
});
