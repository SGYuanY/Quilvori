/* Real desktop picker bridge, disk backups, rehearsal worker and startup restore.
   Only the folder picker is answered by a fixture, in an isolated Electron profile. */
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {app,BrowserWindow,dialog,session}=require('electron');
const {poll,waitForWorkbench}=require('./desktop-readiness.cjs');
const sandbox=process.env.QUILVORI_TEST_PROFILE;
if(!sandbox || path.dirname(sandbox)!==os.tmpdir() || !path.basename(sandbox).startsWith('quilvori-ui-'))throw Error('An isolated test profile is required');
const device=path.join(sandbox,'restore-point-device'),external=path.join(sandbox,'restore-point-drive');
app.setPath('userData',device);app.setPath('sessionData',device);
app.on('browser-window-created',(_event,w)=>w.hide());
app.whenReady().then(()=>session.defaultSession.webRequest.onBeforeRequest((request,done)=>done({cancel:/^https?:/i.test(request.url)})));
require('../electron/main');

app.whenReady().then(async()=>{
  await fs.mkdir(external,{recursive:true});
  const win=BrowserWindow.getAllWindows()[0];
  async function run(fn,...args){
    const packet=await win.webContents.executeJavaScript('(async()=>{try{return {value:await ('+fn.toString()+')(...'+JSON.stringify(args)+')}}catch(e){return {problem:e.message}}})()',true);
    if(packet.problem)throw Error(packet.problem);
    return packet.value;
  }
  await waitForWorkbench(run,'index');
  assert.ok(await run(()=>!!window.nijanDesktop?.restorePoints));
  await run(async()=>{
    TAI18n.save({lang:'en'});
    window.qaBackupPrompts=0;window.confirm=()=>{window.qaBackupPrompts++;return false;};
    const lib=TAStore.emptyLibrary();
    lib.characters=[{id:0,name:'Point keeper',description:'The gates open at six.'}];
    lib.worldBooks=[{id:0,name:'Gate rules',entries:[{id:0,comment:'Old gate',content:'The brass key opens the gate.'}]}];
    lib.writingReferences=[{id:0,edition:'edition-1',...TAWritingReferences.parse('Keeper.json',
      new TextEncoder().encode('{"Keeper":{"eyes":"grey","rule":"Wait at the west gate"}}'))}];
    lib.settings.folderImports={'C:/fixture-private-folder':{}};
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);
    await NIJANModel.ready;
    NIJANModel.save({baseUrl:'https://restore-point-fixture.invalid/v1',model:'fixture',key:'fixture-connection-do-not-export'});
    await NIJANModel.flushCredentials();
    TAUI.go('backup');
  });
  assert.equal(await run(()=>window.qaBackupPrompts),0,'new installations can replace their library without a backup setup prompt');
  const click=key=>run(key=>{const el=document.querySelector('[data-point-action="'+key+'"]');
    if(!el || el.disabled)throw Error('Unavailable restore point action '+key);el.click();},key);
  const status=()=>run(()=>nijanDesktop.restorePoints.status());
  const count=async n=>poll(async()=> (await status()).points.length===n &&
    await run(()=>!document.querySelector('[data-point-action=choose]')?.disabled),'verified files on disk: '+n,650);
  let choose=false;
  dialog.showOpenDialog=async()=>({canceled:!choose,filePaths:choose?[external]:[]});
  await click('choose');
  await poll(()=>run(()=>!document.querySelector('[data-point-action=choose]').disabled),'cancelled folder chooser');
  assert.equal((await status()).enabled,false);
  choose=true;await click('choose');await count(1);
  const first=await status(), file=id=>path.join(first.folder,id,'backup.json');
  let text=await fs.readFile(file(first.latest),'utf8');
  assert.doesNotMatch(text,/fixture-connection-do-not-export|restore-point-fixture\.invalid|fixture-private-folder/);
  assert.equal(JSON.parse(text).library.characters[0].id,0);assert.equal(JSON.parse(text).backupVersion,2);
  assert.equal(JSON.parse(text).library.writingReferences[0].parts.find(row=>row.text==='grey').label.includes('Keeper'),true);
  await run(()=>{
    const original=TAFormats.backupBlob;
    window.qaSerializations=0;
    TAFormats.backupBlob=(...args)=>{window.qaSerializations++;return original(...args);};
  });
  await click('save');
  await poll(()=>run(()=>!document.querySelector('[data-point-action=save]').disabled),'unchanged restore point checked on disk');
  assert.equal(await run(()=>window.qaSerializations),0,'an unchanged revision is checked without serializing the library');
  assert.equal(first.points[0].counts.worldEntries,1);
  const previous=first.latest;
  await click('enable');await poll(async()=>!(await status()).enabled,'paused');
  await run(async()=>{
    const same=structuredClone(TAUI.state.lib);
    await TAUI.commitLibrary(same,[],false,null,{resetWorldEditors:true});
  });
  assert.equal(await run(()=>window.qaBackupPrompts),0,'explicitly pausing a healthy configuration permits replacement');
  await run(async()=>{
    TAUI.state.lib.characters[0].description='Watch the gate at seven.';
    TAUI.markDirty('characters',0);await TAUI.flush();
  });
  assert.equal((await status()).latest,previous);
  await click('enable');await count(2);

  // Advance only the long autosave timer; parsing, restore and on-disk IO are real.
  await run(async()=>{
    const set=window.setTimeout;
    window.qaOriginalTimer=set;
    window.setTimeout=(fn,ms,...args)=>set.call(window,fn,ms>=20000 && ms<=300000?40:ms,...args);
    TAUI.state.lib.worldBooks[0].entries[0].content='The brass key stays here.';
    TAUI.markDirty('worldBooks',0);await TAUI.flush();TAUI.go('home');
  });
  await poll(async()=> (await status()).points.length===3,'idle backup after navigation',650);
  const third=await status();
  assert.equal(JSON.parse(await fs.readFile(file(third.latest),'utf8')).library.worldBooks[0].entries[0].content,'The brass key stays here.');
  await run(()=>{window.setTimeout=window.qaOriginalTimer;TAUI.go('backup');});
  const beforeFailure=(await status()).latest;
  await run(async()=>{
    window.qaRehearse=TABackupRehearsal.run;
    TABackupRehearsal.run=async()=>({verification:{differences:[{}]},counts:{}});
    TAUI.state.lib.characters[0].description='The gates close at eight.';
    TAUI.markDirty('characters',0);await TAUI.flush();
  });
  await click('save');
  await poll(()=>run(()=>document.querySelector('[data-point-status]').textContent===TAUI.t('points.damaged') &&
    !document.querySelector('[data-point-action=save]').disabled),'failed readback');
  assert.equal((await status()).latest,beforeFailure);
  await run(()=>{TABackupRehearsal.run=window.qaRehearse;});
  await click('save');await count(4);
  await run(async()=>{
    // Protect the final stored edit on clear, before the idle backup timer fires.
    TAUI.state.lib.characters[0].description='Last saved watch.';
    TAUI.markDirty('characters',0);await TAUI.flush();
    await TAStore.erase(TAStore.emptyLibrary(),()=>true);
  });
  const protectedPoint=await status();
  assert.equal(JSON.parse(await fs.readFile(file(protectedPoint.latest),'utf8')).library.characters[0].description,'Last saved watch.');
  assert.equal(protectedPoint.points.length,5);
  // Mimic a missing primary database on this device. Preserve the external files.
  await run(async()=>{
    const db=TALibraryDB.database(),name=db.name;
    db.close();
    await new Promise((resolve,reject)=>{const req=indexedDB.deleteDatabase(name);req.onsuccess=resolve;req.onerror=()=>reject(req.error);});
    localStorage.removeItem(TAStore.databaseMarker);localStorage.removeItem(TAStore.KEY);
  });
  const unplugged=external+'-unplugged';
  await fs.rename(external,unplugged);
  win.webContents.reload();
  await poll(()=>run(()=>!!document.querySelector('#app > .recovery [data-restore-points]')),'missing library detected with external drive offline',650);
  const offline=await status();assert.equal(offline.hasSaved,true);assert.equal(offline.unavailable,true);
  await fs.rename(unplugged,external);
  win.webContents.reload();
  await poll(()=>run(()=>!!document.querySelector('#app > .recovery [data-restore-point-list]')),'missing library shows saved copies',650);
  assert.equal((await status()).points.length,5);
  await run(()=>{window.confirm=()=>false;});
  await click(protectedPoint.latest);
  await poll(()=>run(()=>!!document.querySelector('.recovery') && !document.querySelector('[data-point-action=choose]').disabled),'cancelled recovery');
  await run(()=>{window.confirm=()=>true;});await click(protectedPoint.latest);
  await poll(()=>run(()=>!!window.TAUI?.state.lib && !document.querySelector('#app > .recovery')).catch(()=>false),'restored library',650);
  assert.equal(await run(()=>TAUI.state.lib.characters[0].description),'Last saved watch.');
  win.webContents.reload();await waitForWorkbench(run,'reopened library');
  assert.equal(await run(()=>TAUI.state.lib.worldBooks[0].entries[0].content),'The brass key stays here.');
  assert.equal(await run(()=>TAUI.state.lib.writingReferences[0].parts.find(row=>row.text==='grey').label.includes('Keeper')),true);
  for(const lang of ['zh','en','ja','ru','ko','th']){
    assert.ok(await run(lang=>{TAI18n.save({lang});TAI18n.apply();TAUI.go('backup');
      const panel=document.querySelector('[data-restore-points]');return !!panel && !panel.textContent.includes('points.');},lang));
  }
  await run(async()=>{
    const db=TALibraryDB.database(),name=db.name;db.close();
    await new Promise((resolve,reject)=>{const req=indexedDB.deleteDatabase(name);req.onsuccess=resolve;req.onerror=()=>reject(req.error);});
    const legacy=TAStore.emptyLibrary();
    legacy.characters=[{id:'legacy',name:'Earlier keeper',description:'Written before migration.'}];
    localStorage.removeItem(TAStore.databaseMarker);localStorage.setItem(TAStore.KEY,JSON.stringify(legacy));
  });
  win.webContents.reload();await waitForWorkbench(run,'legacy migration');
  const migrated=await status();
  assert.equal(JSON.parse(await fs.readFile(file(migrated.latest),'utf8')).library.characters[0].description,'Written before migration.');
  assert.equal(await run(()=>TAUI.state.lib.characters[0].name),'Earlier keeper');

  // A broken setting cannot be mistaken for an opt-out. Exercise the normal
  // clear/example buttons and the replace operation used by a backup import.
  const cfg=path.join(device,'restore-points-v1.json'),original=await fs.readFile(file(migrated.latest));
  await fs.writeFile(cfg,'{"version":');
  await run(async()=>{
    TAI18n.save({lang:'en'});TAI18n.apply();TAUI.go('backup');
    TAUI.state.lib.characters[0].description='Unarchived notes after changing the settings.';
    TAUI.markDirty('characters','legacy');if(!await TAUI.flush())throw Error('Ordinary edit failed');
    window.qaConfirmation=[];window.confirm=prompt=>{window.qaConfirmation.push(prompt);return false;};
  });
  assert.equal((await status()).configuration,'unreadable');
  for(const action of ['clear','demo','replace']){
    const result=await run(async action=>{
      if(action==='replace'){
        try{await TAUI.commitLibrary(TAStore.emptyLibrary(),[],false,null,{resetWorldEditors:true});}catch(error){
          if(error.message!==TAUI.t('points.cancelled'))throw error;
        }
      }else{
        const question=action==='clear'?TAUI.confirmClear():TAUI.confirmLoadDemo();
        document.querySelector('#modal-root [data-act=yes]').click();await question;
      }
      const disk=await TALibraryDB.workingState(true),prompt=window.qaConfirmation.at(-1) || '';
      return {body:disk.library.characters[0]?.description,prompts:window.qaConfirmation.length,
        explicit:prompt.includes(TAI18n.t('points.configError')) && prompt.includes(TAI18n.t('points.proceed'))};
    },action);
    assert.equal(result.body,'Unarchived notes after changing the settings.');
    assert.equal(result.prompts,['clear','demo','replace'].indexOf(action)+1);
    assert.equal(result.explicit,true);
  }
  assert.deepEqual(await fs.readFile(file(migrated.latest)),original);
  assert.equal(await fs.readFile(cfg,'utf8'),'{"version":','a cancelled operation does not replace the broken settings');
  win.webContents.reload();await waitForWorkbench(run,'reopened after cancelled clear and replacement');
  assert.equal(await run(()=>TAUI.state.lib.characters[0].description),'Unarchived notes after changing the settings.');
  await run(async()=>{
    let count=0;
    window.confirm=msg=>{count++;return msg.includes(TAUI.t('points.configError')) && msg.includes(TAUI.t('points.proceed'));};
    await TAUI.commitLibrary(TAStore.emptyLibrary(),[],true);
    if(count!==1 || (await TALibraryDB.workingState(true)).library.characters.length)throw Error('Explicitly confirmed clear did not run');
  });
  assert.deepEqual(await fs.readFile(file(migrated.latest)),original);
  await run(async()=>{
    const db=TALibraryDB.database(),name=db.name;db.close();
    await new Promise((resolve,reject)=>{const req=indexedDB.deleteDatabase(name);req.onsuccess=resolve;req.onerror=()=>reject(req.error);});
    localStorage.removeItem(TAStore.databaseMarker);localStorage.removeItem(TAStore.KEY);
  });
  win.webContents.reload();
  await poll(()=>run(()=>document.querySelector('.recovery [data-restore-points]')?.textContent.includes(TAUI.t('points.configError'))),'settings damage and missing primary reach recovery',650);
  await click('choose');
  await poll(()=>run(id=>!!document.querySelector('.recovery [data-point-action="'+id+'"]:enabled'),migrated.latest),'original folder reconnected for recovery');
  await run(()=>{window.confirm=()=>true;});await click(migrated.latest);
  await poll(()=>run(()=>!!window.TAUI?.state.lib && !document.querySelector('#app > .recovery')).catch(()=>false),'restore after settings repair',650);
  win.webContents.reload();await waitForWorkbench(run,'restored after settings repair');
  assert.equal(await run(()=>TAUI.state.lib.characters[0].description),'Written before migration.');
  // Cancel a startup migration and repair its destination without losing the
  // original localStorage bytes. Exercise the same policy on a legacy backend.
  const debug=win.webContents.debugger;debug.attach('1.3');
  try{
    await debug.sendCommand('Page.enable');
    await debug.sendCommand('Page.addScriptToEvaluateOnNewDocument',{source:
      'window.confirm=message=>{sessionStorage.setItem("qa-point-migration",message);return false;};'});
    const legacyRaw=await run(async()=>{
      const db=TALibraryDB.database(),name=db.name;db.close();
      await new Promise((resolve,reject)=>{const req=indexedDB.deleteDatabase(name);req.onsuccess=resolve;req.onerror=()=>reject(req.error);});
      localStorage.removeItem(TAStore.databaseMarker);
      const lib=TAStore.emptyLibrary();lib.characters=[{id:'old',name:'Before the move',description:'Wait to migrate this note.'}];
      const raw=JSON.stringify(lib);localStorage.setItem(TAStore.KEY,raw);return raw;
    });
    await fs.writeFile(cfg,'null');
    win.webContents.reload();
    await poll(()=>run(()=>!!document.querySelector('.recovery [role=alert]') &&
      sessionStorage.getItem('qa-point-migration')?.includes(TAI18n.t('points.migrate'))),'cancelled migration enters repair',650);
    assert.equal(await run(()=>localStorage.getItem(TAStore.KEY)),legacyRaw);
    await click('choose');
    await poll(async()=> (await status()).configuration==='enabled' && await run(()=>!document.querySelector('[data-point-action=choose]').disabled),'renewed migration destination');
    win.webContents.reload();await waitForWorkbench(run,'retried migration');
    assert.equal(await run(()=>TAUI.state.lib.characters[0].description),'Wait to migrate this note.');
    const migratedAgain=await status();
    assert.equal(JSON.parse(await fs.readFile(file(migratedAgain.latest),'utf8')).library.characters[0].id,'old');
    await run(raw=>{localStorage.removeItem(TAStore.databaseMarker);localStorage.setItem(TAStore.KEY,raw);},legacyRaw);
    await debug.sendCommand('Page.addScriptToEvaluateOnNewDocument',{source:'Object.defineProperty(window,"indexedDB",{value:undefined});'});
    await fs.writeFile(cfg,'{"enabled":false}');
    win.webContents.reload();await waitForWorkbench(run,'legacy backend with saved work');
    const legacyResult=await run(async()=>{
      const prompts=[];window.confirm=msg=>{prompts.push(msg);return false;};
      for(const act of [()=>TAStore.erase(TAStore.emptyLibrary()),()=>TAStore.save(TAStore.emptyLibrary(),{replacement:true})]){
        try{await act();}catch(error){if(error.message!==TAUI.t('points.cancelled'))throw error;}
      }
      return {attempts:prompts.length,body:localStorage.getItem(TAStore.KEY),
        explained:prompts.every(text=>text.includes(TAI18n.t('points.configError')))};
    });
    assert.deepEqual(legacyResult,{attempts:2,body:legacyRaw,explained:true});
    await run(()=>localStorage.removeItem(TAStore.KEY));
    win.webContents.reload();
    await poll(()=>run(()=>!!document.querySelector('.recovery [data-restore-points]')),'a missing legacy library with unreadable settings never becomes an empty demo',650);
  }finally{if(debug.isAttached())debug.detach();}
  console.log('Desktop restore points verified background backups, cancellable clear/demo/replace, failed and retried migration, and corrupt settings on IndexedDB and legacy storage. Reconnected archives restore and reopen the original works.');
}).then(()=>app.exit(0),e=>{console.error(e.stack||e);app.exit(1);});
