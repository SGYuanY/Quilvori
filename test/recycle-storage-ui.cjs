'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {BrowserWindow}=require('electron');
const suite=require('./desktop-fixture.cjs');
const {poll,waitForWorkbench}=require('./desktop-readiness.cjs');

function renderer(win){
  return (fn,...args)=>win.webContents.executeJavaScript('('+fn.toString()+')(...'+JSON.stringify(args)+')',true);
}
async function openWindow(win,legacy,noLocks=false,recovery=false){
  await win.loadURL('about:blank');
  const debug=win.webContents.debugger;
  if(legacy){
    debug.attach('1.3');await debug.sendCommand('Page.enable');
    await debug.sendCommand('Page.addScriptToEvaluateOnNewDocument',{source:'Object.defineProperty(window,"indexedDB",{value:undefined});'+
      (noLocks==='denied'?'Object.defineProperty(navigator,"locks",{value:{request(){return Promise.reject(new DOMException("Blocked by this origin","SecurityError"));}}});':
        noLocks?'Object.defineProperty(navigator,"locks",{value:undefined});':'')});
  }
  try{await win.loadFile(path.join(__dirname,'..','index.html'));}finally{if(legacy)debug.detach();}
  if(recovery)await poll(()=>renderer(win)(()=>!!document.querySelector('[data-rescue]')),'original damaged-library recovery');
  else await waitForWorkbench(renderer(win),'index');
}
async function seed(){
  const lib=TAStore.verify({characters:[{id:0,name:'First',description:'Saved deleted text'},
    {id:'next',name:'Second',description:'Another deleted text'}],groups:[{id:'cast',members:[{characterId:'0'}]}],
    settings:{folderImports:{'fixture/private-files/hidden.png':{kind:'cards',id:0,hash:'abc'}}}});
  await TAUI.commitLibrary(lib,[],true);
}
async function discard(id){
  const lib=TAUI.state.lib,a=TALibraryActions;
  const operation=a.remove(lib,a.plan(lib,'characters',id));
  await TAUI.commitLibrary(operation.library,[],false,null,{trash:{add:operation.trash}});
  return operation.trash.summary.id;
}
async function stageRestore(id){
  const record=await TAStore.getTrash(id);
  window.trashRestoreCandidate=TALibraryActions.restoreTrash(TAUI.state.lib,record);
}
async function restore(id){
  try{
    await TAUI.commitLibrary(window.trashRestoreCandidate,[],false,null,{trash:{remove:id}});
    return true;
  }catch{return false;}
}
async function damage(id,mode){
  const db=TALibraryDB.database();
  if(db){
    const tx=db.transaction('library','readwrite'),record=['trashReceipt',id],table=tx.objectStore('library');
    if(mode==='missing')table.delete(record);else table.put({receipt:'invalid'},record);
    await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});
  }else{
    const stamp=JSON.parse(localStorage.getItem(TAStore.KEY)).__quilvoriLocalStorage;
    const key=TAStore.KEY+'.trash.'+stamp.trash.find(row=>row.summary.id===id).slot;
    if(mode==='missing')localStorage.removeItem(key);else localStorage.setItem(key,'incomplete receipt');
  }
}
async function missingPayload(id){
  try{await TAStore.getTrash(id);return false;}catch(error){return error.message==='trash.damaged';}
}
async function checkMetadataReads(id){
  const db=TALibraryDB.database(),prototype=db?IDBObjectStore.prototype:Storage.prototype;
  const methods=db?['get','getAll']:['getItem'],original=new Map();
  for(const method of methods){
    const before=prototype[method];original.set(method,before);
    prototype[method]=function(key,...args){
      const touchesBody=db ? this.name==='library' &&
        (method==='get' ? Array.isArray(key) && key[0]==='trashReceipt' : !key || key.includes(['trashReceipt',id])) :
        key.startsWith(TAStore.KEY+'.trash.');
      if(touchesBody)throw Error('A summary read or a field edit loaded a deleted work');
      return before.call(this,key,...args);
    };
  }
  try{
    const summaries=await TAStore.listTrash(),survivor=TAUI.state.lib.characters[0];
    survivor.personality='Independent scoped edit';TAUI.markDirty('characters',survivor.id);
    return summaries.some(row=>row.id===id) && await TAUI.flush();
  }finally{for(const [method,before] of original)prototype[method]=before;}
}
async function quota(action,id){
  const legacy=!TALibraryDB.database(),prototype=legacy?Storage.prototype:IDBObjectStore.prototype;
  const method=legacy?'setItem':'put',original=prototype[method];
  prototype[method]=function(...args){
    if(legacy ? args[0]===TAStore.KEY : this.name==='library' && args[1]==='current')
      throw new DOMException('Synthetic capacity failure','QuotaExceededError');
    return original.apply(this,args);
  };
  try{
    let next,options;
    if(action==='add'){
      const lib=TAUI.state.lib,op=TALibraryActions.remove(lib,TALibraryActions.plan(lib,'characters',0));
      next=op.library;options={trash:{add:op.trash}};
    }else if(action==='restore'){
      next=TALibraryActions.restoreTrash(TAUI.state.lib,await TAStore.getTrash(id));options={trash:{remove:id}};
    }else{next=TAStore.emptyLibrary();options={resetWorldEditors:true};}
    await TAUI.commitLibrary(next,[],false,null,options);return false;
  }catch(error){return error.code==='quota';}finally{prototype[method]=original;}
}
const list=async()=> (await TAStore.listTrash()).map(row=>row.id);
const read=async()=>TAUI.state.lib.characters.map(row=>row.id);

suite('recycle-storage',async()=>{
  for(const legacy of [false,true]){
    const options={show:false,webPreferences:{partition:'qa-recycle-'+legacy,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}};
    const primary=new BrowserWindow(options),other=new BrowserWindow(options),a=renderer(primary),b=renderer(other);
    try{
      await openWindow(primary,legacy);await a(seed);
      assert.ok(await a(quota,'add'));assert.deepEqual(await a(list),[]);assert.deepEqual(await a(read),[0,'next']);
      await openWindow(other,legacy);
      const race=await Promise.allSettled([a(discard,0),b(discard,0)]),winners=race.filter(r=>r.status==='fulfilled');
      assert.equal(winners.length,1,'only one concurrent deletion can commit its receipt');
      const first=winners[0].value;
      await openWindow(primary,legacy);await openWindow(other,legacy);
      assert.deepEqual(await a(list),[first]);assert.deepEqual(await b(read),['next']);
      const record=await b(id=>TAStore.getTrash(id),first);
      assert.ok(JSON.stringify(record.receipt).includes('fixture/private-files/hidden.png'));
      assert.ok(JSON.stringify(record.receipt).includes('Saved deleted text'));
      assert.deepEqual(Object.keys(record.summary).sort(),['collection','deletedAt','id','name','workId']);
      assert.equal(record.summary.workId,0);
      assert.ok(await a(quota,'restore',first));assert.deepEqual(await a(read),['next']);assert.deepEqual(await a(list),[first]);
      assert.ok(await a(checkMetadataReads,first),'summary and normal field-save paths do not load archived bodies');
      assert.doesNotMatch(await a(async()=>{const lib=TAUI.state.lib;
        const packet=TALibraryDB.database()?await TALibraryDB.workingState(true):null;
        return JSON.stringify([TAFormats.backupOf(lib,packet?.state),TAFormats.characterToCard(lib.characters[0])]);
      }),/Saved deleted text|fixture\/private-files|trashReceipt/);

      const second=await a(discard,'next');await openWindow(other,legacy);await b(stageRestore,first);
      assert.equal(await a(async id=>{try{await TAStore.purgeTrash([id,'already-gone']);return false;}catch{return true;}},first),true);
      assert.deepEqual((await a(list)).sort(),[first,second].sort());
      const revision=await a(()=>TALibraryDB.database()?TALibraryDB.revision():TAStore.legacyRevision());
      const timestamp=await a(()=>TAUI.state.lib.meta.updatedAt);
      await a(async id=>{TAUI.state.lib.memoryHtml='Unsaved local text';await TAStore.purgeTrash([id]);},first);
      assert.equal(await a(()=>TALibraryDB.database()?TALibraryDB.revision():TAStore.legacyRevision()),revision);
      assert.equal(await a(()=>TAUI.state.lib.meta.updatedAt),timestamp);
      assert.equal(await b(restore,first),false,'a concurrent purge cannot revive the staged work');
      await openWindow(primary,legacy);assert.deepEqual(await a(read),[]);assert.deepEqual(await a(list),[second]);
      assert.equal(await a(()=>TAUI.state.lib.memoryHtml),'');
      await a(stageRestore,second);assert.equal(await a(restore,second),true);
      await openWindow(primary,legacy);assert.deepEqual(await a(read),['next']);assert.deepEqual(await a(list),[]);

      for(const problem of ['missing','malformed']){
        await a(seed);const id=await a(discard,0);await a(stageRestore,id);await a(damage,id,problem);
        assert.ok((await a(list)).includes(id));assert.ok(await a(missingPayload,id));
        assert.equal(await a(restore,id),false);assert.deepEqual(await a(read),['next']);
        await a(target=>TAStore.purgeTrash([target]),id);assert.deepEqual(await a(list),[]);
      }
      await a(seed);
      const retained=await a(discard,'next');
      await a(async()=>{const next=structuredClone(TAUI.state.lib);next.groups.push({id:'merged',members:[]});await TAUI.commitLibrary(next);});
      assert.deepEqual(await a(list),[retained]);
      if(legacy){
        const damaged=await a(discard,0);await a(damage,damaged,'malformed');
        await openWindow(primary,false);
        assert.deepEqual((await a(list)).sort(),[retained,damaged].sort(),'legacy trash migrated beside the library');
        assert.ok(await a(missingPayload,damaged));await a(id=>TAStore.purgeTrash([id]),damaged);
        assert.ok(await a(id=>TAStore.getTrash(id),retained));
        const archive=await a(()=>TAStore.migrationBackup());
        assert.doesNotMatch(archive,/Another deleted text|Saved deleted text|fixture\/private-files|trashReceipt/);
        assert.ok(!archive.includes(retained));
        assert.equal(await a(()=>Object.keys(localStorage).some(k=>k.startsWith(TAStore.KEY+'.trash.'))),false);
      }
      assert.ok(await a(quota,'replace'),'replacement was refused on quota failure');
      assert.deepEqual(await a(list),[retained]);
      await a(async()=>{await TAUI.commitLibrary(TAStore.emptyLibrary(),[],false,null,{resetWorldEditors:true});});
      assert.deepEqual(await a(list),[]);
      assert.equal(await b(async()=>{try{await TAStore.listTrash();return false;}catch{return true;}}),true,'the old window cannot see another library');
      console.log((legacy?'localStorage and migration':'IndexedDB')+' preserved receipt atomicity, purge races, reopen, privacy and collection ownership.');
    }finally{primary.destroy();other.destroy();}
  }
  const limited={show:false,webPreferences:{partition:'qa-recycle-no-locks',contextIsolation:true,nodeIntegration:false}};
  const left=new BrowserWindow(limited),right=new BrowserWindow(limited),a=renderer(left),b=renderer(right);
  try{
    await openWindow(left,true,true);await a(seed);await openWindow(right,true,'denied');
    const race=await Promise.allSettled([a(discard,0),b(discard,0)]);
    assert.ok(race.every(r=>r.status==='rejected' && r.reason.message.includes('trash.lockUnavailable')));
    await openWindow(left,true,true);assert.deepEqual(await a(read),[0,'next']);assert.deepEqual(await a(list),[]);
    await openWindow(left,true);const id=await a(discard,0);
    await openWindow(right,true,true);
    assert.ok(await b(target=>TAStore.getTrash(target),id));
    await assert.rejects(b(target=>TAStore.purgeTrash([target]),id),/trash.lockUnavailable/);
    assert.deepEqual(await b(read),['next']);

    const raw=await a(()=>{
      const key=TAStore.KEY,good=localStorage.getItem(key),value=JSON.parse(good);
      localStorage.setItem(key+'.previous',good);
      value.characters={malformed:true};const broken=JSON.stringify(value);localStorage.setItem(key,broken);
      return broken;
    });
    await openWindow(left,false,false,true);
    assert.ok(raw.includes(id));
    await a(async raw=>{
      try{await TAStore.recover(raw+' ',TAStore.emptyLibrary());return false;}catch{return true;}
    },raw).then(rejected=>assert.ok(rejected,'the original bytes remain the recovery guard'));
    await a(raw=>TAStore.recover(raw,TAStore.emptyLibrary()),raw);
    const archive=await a(()=>TAStore.migrationBackup());
    assert.ok(archive.includes('malformed'));assert.ok(!archive.includes(id));
    assert.doesNotMatch(archive,/fixture\/private-files|Saved deleted text/);
    assert.deepEqual(await a(()=>[localStorage.getItem(TAStore.KEY),localStorage.getItem(TAStore.KEY+'.previous'),
      Object.keys(localStorage).some(k=>k.startsWith(TAStore.KEY+'.trash.'))]),['quilvori-library:IndexedDB',null,false]);
    await openWindow(left,false);assert.deepEqual(await a(list),[]);assert.deepEqual(await a(read),[]);
    console.log('Uncoordinated legacy writes were refused and damaged-library recovery archived only its original manuscript.');
  }finally{left.destroy();right.destroy();}
});
