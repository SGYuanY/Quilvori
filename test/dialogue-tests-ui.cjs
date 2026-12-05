'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {once}=require('node:events');
const {BrowserWindow,ipcMain}=require('electron');
const {installCaseUnload}=require('../electron/case-unload');
const {isTrustedSender}=require('../electron/navigation');
const {waitForWorkbench,poll}=require('./desktop-readiness.cjs');
const suite=require('./desktop-fixture.cjs');

async function nativeExit(){
  const base=path.join(__dirname,'..');
  const win=new BrowserWindow({show:false,webPreferences:{partition:'case-unload',preload:path.join(base,'electron','preload.js'),
    contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
  let response=0,asked=0;
  // Run the shipped preload and owner validation. Provide deterministic user
  // choices at the native dialog boundary so the automated desktop stays unattended.
  installCaseUnload(ipcMain,{showMessageBoxSync:(owner,options)=>{
    assert.equal(owner,win);assert.equal(options.defaultId,0);assert.equal(options.cancelId,0);asked++;return response;
  }},event=>event.sender===win.webContents && isTrustedSender(event,base)?win:null);
  ipcMain.handle('folders:get',()=>({}));
  ipcMain.handle('restore-points:status',()=>({ok:true,value:{enabled:false,points:[]}}));
  const run=(fn,...args)=>win.webContents.executeJavaScript('('+fn.toString()+')(...'+JSON.stringify(args)+')',true);
  const edit=value=>run(value=>{const el=document.querySelector('#lore-sample');el.value=value;el.dispatchEvent(new Event('input',{bubbles:true}));},value);
  async function event(name,action){
    const seen=once(win.webContents,name,{signal:AbortSignal.timeout(7000)});action();await seen;
  }
  try{
    await win.loadFile(path.join(base,'lore.html'));await waitForWorkbench(run,'lore');
    await run(async()=>{
      const lib=TAStore.emptyLibrary();
      lib.worldBooks=[{id:0,name:'Quay',entries:[]},{id:1,name:'Pier',entries:[]}];
      lib.dialogueTests=[{id:0,bookId:0,name:'Watch',dialogue:'Original scene',budget:100,scanDepth:2,recursion:false,expectations:[]}];
      await TAUI.commitLibrary(TAStore.verify(lib),[],true);await TADialogueTestPanel.openCase(0,0);
    });
    await edit('Unfinished scene');await event('will-prevent-unload',()=>win.webContents.reload());
    assert.equal(asked,1);assert.equal(await run(()=>document.querySelector('#lore-sample').value),'Unfinished scene');
    for(const lang of ['en','zh','ja','ru','ko','th']){
      assert.ok(await run(lang=>{TAI18n.save({lang});TAUI.renderStage();const pill=document.querySelector('#save-pill');
        return pill.textContent===TAUI.t('dialogue.unsavedDraft') && pill.classList.contains('dirty') &&
          !pill.textContent.includes('dialogue.');},lang),'the toolbar identifies an unsaved case in '+lang);
    }
    await run(()=>TAUI.openAddress('lore.html#1'));await event('will-prevent-unload',()=>win.close());
    assert.equal(asked,2);assert.ok(!win.isDestroyed(),'staying keeps the window and a draft from the other book');
    assert.ok(await run(()=>document.querySelector('#save-pill').textContent===TAUI.t('dialogue.unsavedDraft')));
    await run(async()=>{await TADialogueTestPanel.openCase(0,0);const save=TAStore.save;window.restoreSave=()=>{TAStore.save=save;};
      const gate=new Promise((_ok,no)=>{window.failWrite=()=>no(Error('Fixture write failed'));});
      TAStore.save=()=>gate;
      TAUI.state.lib.worldBooks[0].description='Pending text';TAUI.markDirty('worldBooks',0);void TAUI.flush();});
    assert.equal(await run(()=>document.querySelector('#lore-sample').value),'Unfinished scene');
    assert.ok(await run(()=>document.querySelector('#save-pill').textContent===TAUI.t('正在写入…')));
    response=1;await event('will-prevent-unload',()=>win.close());
    assert.equal(asked,2,'a pending manuscript write cannot be bypassed by discarding a case');
    await run(()=>window.failWrite());
    await poll(()=>run(()=>document.querySelector('#save-pill').textContent===TAUI.t('未能写入')),'a real save failure takes precedence over the case notice');
    await run(async()=>{window.restoreSave();if(!await TAUI.flush())throw Error('Fixture retry failed');document.querySelector('[data-dialogue-save]').click();});
    await poll(()=>run(()=>!TAContextPanel.hasUnsavedCases() && TAUI.state.save==='saved'),'case save cleared the dirty state');
    assert.ok(await run(()=>document.querySelector('#save-pill').textContent===TAUI.t('已保存到本机')));
    await event('did-finish-load',()=>win.webContents.reload());await waitForWorkbench(run,'lore');assert.equal(asked,2);
    await run(()=>TADialogueTestPanel.openCase(0,0));await edit('Temporary');await edit('Unfinished scene');
    assert.ok(await run(()=>document.querySelector('#save-pill').textContent===TAUI.t('已保存到本机')));
    await event('did-finish-load',()=>win.webContents.reload());await waitForWorkbench(run,'lore');assert.equal(asked,2,'restoring the original text allows a normal reload');
    await run(()=>TADialogueTestPanel.openCase(0,0));await edit('Discard this edit');
    await event('did-finish-load',()=>win.webContents.reload());await waitForWorkbench(run,'lore');
    assert.equal(asked,3);assert.equal(await run(()=>TAUI.state.lib.dialogueTests[0].dialogue),'Unfinished scene','explicit discard keeps the saved case');
    assert.ok(await run(()=>document.querySelector('#save-pill').textContent===TAUI.t('已保存到本机')));
    await run(()=>TADialogueTestPanel.openCase(0,0));await edit('Discard on close');
    const closed=once(win,'closed',{signal:AbortSignal.timeout(7000)});win.close();await closed;
    assert.equal(asked,4,'explicit discard allows native close');
  }finally{
    if(!win.isDestroyed())win.destroy();
    ipcMain.removeAllListeners('dialogue:confirm-unload');
    ipcMain.removeHandler('folders:get');ipcMain.removeHandler('restore-points:status');
  }
}

suite('dialogue-tests',async({open,run,wait,click,input,download,win})=>{
  await open('lore');
  await run(async()=>{
    TAI18n.save({lang:'en'});
    const lib=TAStore.emptyLibrary();
    lib.worldBooks=[{id:0,name:'North Quay',entries:[
      {id:0,comment:'Harbor rule',keys:['ferry'],content:'Wait at the quay.',order:25,stUid:0},
      {id:'market',comment:'Harbor rule',keys:['market'],content:'Go to the indoor market.',position:'at_depth',depth:2,stUid:1},
      {id:'clock',comment:'Clock tower',keys:['clock tower'],constant:true,content:'The bell rings at midnight.',stUid:2},
    ]},{id:'other',name:'North Quay',entries:[]}];
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);
    TAUI.openAddress('lore.html#0');
  });
  const select=(selector,value)=>run((s,v)=>{
    const el=document.querySelector(s);el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}));
  },selector,value);
  const show=async()=>{
    await run(()=>{document.querySelector('[data-context=trigger]').open=true;});
    await wait(()=>!!document.querySelector('[data-dialogue-case]'),'the dialogue case editor');
  };
  await show();
  await input('[data-dialogue-name]','Boarding after dark');
  await input('#lore-sample','I am waiting for the ferry.');
  await input('[data-dialogue-budget]','320');
  await input('[data-dialogue-depth]','3');
  await click('[data-dialogue-recursion]');
  await click('.dialogue-expect summary');
  await wait(()=>!!document.querySelector('[data-dialogue-expect="0"]'),'entry expectation controls');
  await select('[data-dialogue-expect="0"]','on');
  await select('[data-dialogue-expect="market"]','off');
  await click('[data-dialogue-save]');
  await wait(()=>TAUI.state.lib.dialogueTests.length===1 && !document.querySelector('#app').inert,'case stored');
  const caseId=await run(()=>TAUI.state.lib.dialogueTests[0].id);
  await click('[data-dialogue-run]');
  await wait(()=>!!document.querySelector('[data-verdict=pass]'),'the case passes against the original book');
  const exported=JSON.parse((await download('#export-book')).bytes);
  assert.doesNotMatch(JSON.stringify(exported),/Boarding after dark|I am waiting for the ferry/);
  await run(async()=>{
    const lib=TAUI.state.lib,original=lib.worldBooks[0];
    await TAHistory.save('worldBooks',original,'Before route changes');
    const book=structuredClone(original);
    book.entries[0].keys=['bridge'];book.entries[1].keys=['ferry'];
    await TAUI.commitLibrary({...lib,worldBooks:[book,lib.worldBooks[1]]},[],false,null,{scopes:[['worldBooks',book.id]]});
  });
  await open('lore');await show();await select('[data-dialogue-case]',caseId);
  assert.deepEqual(await run(()=>[document.querySelector('#lore-sample').value,document.querySelector('[data-dialogue-budget]').value,
    document.querySelector('[data-dialogue-depth]').value,document.querySelector('[data-dialogue-recursion]').checked]),['I am waiting for the ferry.','320','3',true]);
  await wait(()=>[...document.querySelector('[data-dialogue-source]').options].some(o=>o.text.includes('Before route changes')),'saved snapshot source');
  const snapshot=await run(()=>[...document.querySelector('[data-dialogue-source]').options].find(o=>o.text.includes('Before route changes')).value);
  await select('[data-dialogue-source]',snapshot);await click('[data-dialogue-run-all]');
  await wait(()=>!!document.querySelector('[data-verdict=fail] [data-dialogue-status=pass]'),'snapshot passes while current fails');
  const report=await run(()=>document.querySelector('[data-dialogue-report]').textContent);
  assert.match(report,/Missed trigger/);assert.match(report,/Unexpected trigger/);
  assert.match(report,/Harbor rule \(#0\)/);assert.match(report,/Harbor rule \(#market\)/);
  assert.match(report,/Estimated change in tokens/);
  // The form can be rebuilt before its asynchronous snapshot menu has read
  // IndexedDB. Even an immediate click must still test the selected snapshot.
  await run(()=>{
    const inventory=TAHistory.inventory,gate=new Promise(res=>{window.releaseSnapshotMenu=res;});
    TAHistory.inventory=async(...args)=>{await gate;return inventory(...args);};
    window.finishMenu=()=>{TAHistory.inventory=inventory;window.releaseSnapshotMenu();};
  });
  await select('#lore-editor [data-field=position]','at_depth');
  await show();
  assert.equal(await run(()=>document.querySelector('[data-dialogue-source]').value),snapshot);
  await click('[data-dialogue-run]');
  await wait(()=>document.querySelectorAll('[data-dialogue-report] [data-dialogue-status]').length===2,'rerender retained the selected snapshot while its menu was loading');
  assert.match(await run(()=>document.querySelector('[data-dialogue-report]').textContent),/Before route changes/);
  await run(()=>window.finishMenu());
  await wait(()=>document.querySelector('[data-dialogue-source]').selectedOptions[0]?.text.includes('Before route changes'),'the restored menu selects the original snapshot');
  await input('#lore-sample','A different unsaved scene.');
  await input('[data-dialogue-name]','An unfinished new name');
  assert.ok(await run(()=>!dispatchEvent(new Event('beforeunload',{cancelable:true}))),'web beforeunload also protects the draft');
  assert.equal(await run(()=>document.querySelector('[data-dialogue-report]').childElementCount),0,'editing invalidates prior results');
  await click('[data-context=health] > summary');
  await wait(()=>[...document.querySelectorAll('[data-context=health] button')].some(el=>el.textContent===TAUI.t('采用所选主关键词')),'keyword suggestion');
  await run(()=>[...document.querySelectorAll('[data-context=health] button')].find(el=>el.textContent===TAUI.t('采用所选主关键词')).click());
  await wait(()=>TAUI.state.lib.worldBooks[0].entries[2].constant===false && !!document.querySelector('[data-dialogue-case]'),'health tool replaced the manuscript');
  assert.deepEqual(await run(()=>[document.querySelector('[data-dialogue-case]').value,document.querySelector('[data-dialogue-name]').value,
    document.querySelector('#lore-sample').value,document.querySelector('[data-dialogue-budget]').value]),[caseId,'An unfinished new name','A different unsaved scene.','320']);
  await select('[data-dialogue-case]','');
  await click('#modal-root [data-act=cancel]');
  assert.equal(await run(()=>document.querySelector('#lore-sample').value),'A different unsaved scene.');
  await select('[data-dialogue-case]','');
  await click('#modal-root [data-act=switch]');
  await wait(()=>document.querySelector('#lore-sample').value==='','cleared new case');
  await input('[data-dialogue-name]','Second scene');await input('#lore-sample','We crossed the bridge.');
  await click('[data-dialogue-save]');await wait(()=>TAUI.state.lib.dialogueTests.length===2,'second case saved');
  await click('[data-dialogue-run-all]');await wait(()=>document.querySelectorAll('[data-dialogue-case-result]').length===2,'all saved cases');
  await run(()=>TAUI.openAddress('lore.html#other'));await show();
  assert.equal(await run(()=>document.querySelector('[data-dialogue-case]').options.length),1,'same-name book has its own cases');
  assert.equal(await run(()=>document.querySelector('[data-dialogue-source]').value),'','same-name book starts with its own comparison choice');
  await run(()=>TAUI.openAddress('lore.html#0'));await show();
  assert.equal(await run(()=>document.querySelector('[data-dialogue-source]').value),snapshot);
  await click('[data-dialogue-run-all]');
  await wait(()=>!!document.querySelector('[data-dialogue-report] [data-verdict]'),'comparison reopened after switching books');
  await run(async()=>{
    const inventory=await TAHistory.inventory('worldBooks',0);
    await TAHistory.clean(TAHistory.cleanupPlan(inventory,inventory.limit,true));
  });
  await wait(()=>document.querySelector('[data-dialogue-report] [role=alert]')?.textContent===TAUI.t('dialogue.sourceGone'),'pruning also invalidates an already displayed comparison');
  await click('[data-dialogue-run]');
  await wait(()=>document.querySelector('[data-dialogue-source]').selectedOptions[0]?.text===TAUI.t('dialogue.sourceGone'),'the missing snapshot remains selected and cannot fall back to the manuscript');
  assert.equal(await run(()=>document.querySelector('[data-dialogue-source]').value),snapshot);
  assert.equal(await run(()=>!!document.querySelector('[data-dialogue-report] [data-verdict]')),false);
  await select('[data-dialogue-source]','');
  win.setContentSize(420,800);
  for(const lang of ['zh','en','ja','ru','ko','th']){
    await run(lang=>{TAI18n.save({lang});TAI18n.apply();TAUI.renderStage();},lang);
    await show();
    assert.equal(await run(()=>{const bar=document.querySelector('.dialogue-case-head');
      return document.querySelector('[data-dialogue-run]').textContent===TAUI.t('dialogue.run') &&
        !document.querySelector('[data-context=trigger]').textContent.includes('dialogue.') && bar.scrollWidth<=bar.clientWidth+2;
    }),true,lang+' localized controls fit at a narrow width');
  }
  await run(async()=>{
    const lib=TAStore.emptyLibrary();lib.worldBooks=[{id:0,name:'Different library',entries:[]}];
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);TAUI.openAddress('lore.html#0');
  });
  await show();
  assert.deepEqual(await run(()=>[document.querySelector('#lore-sample').value,document.querySelector('[data-dialogue-name]').value]),['','']);
  await input('#lore-sample','Temporary book-local case');
  await run(async()=>{
    const lib=TAUI.state.lib,stack=TAUI.state.loreUndo.get(0);stack.push({fixture:true});
    await TAUI.commitLibrary({...lib,worldBooks:[{...lib.worldBooks[0],name:'Renamed'}, {id:'kept',name:'Second book',entries:[]}]});
    if(TAUI.state.loreUndo.get(0)!==stack || !TAContextPanel.hasUnsavedCases())throw Error('Ordinary book revisions must keep their editors');
    const revised=TAUI.state.lib;await TAUI.commitLibrary({...revised,worldBooks:revised.worldBooks.filter(b=>b.id!==0)});
    if(TAUI.state.loreUndo.has(0) || TAContextPanel.hasUnsavedCases())throw Error('Removed book retained a local editor');
    const clean=TAUI.state.lib;await TAUI.commitLibrary({...clean,worldBooks:[...clean.worldBooks,{id:0,name:'New owner of the ID',entries:[]}]});
    TAUI.openAddress('lore.html#0');
  });
  await show();
  assert.equal(await run(()=>document.querySelector('#lore-sample').value),'');
  assert.equal(await run(()=>TAUI.state.loreUndo.get(0).length),0,'a reused book ID does not resurrect another book’s undo stack');
  await nativeExit();
  console.log('Saved dialogue cases, restart, expectations, snapshot comparison, batch runs, export privacy, identity and six-language controls passed.');
});
