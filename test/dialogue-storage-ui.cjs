'use strict';
const assert=require('node:assert/strict');
const suite=require('./desktop-fixture.cjs');

suite('dialogue-storage',async({open,run,wait,click,file,download})=>{
  await open('backup');
  await run(async()=>{
    const lib=TAStore.emptyLibrary();
    lib.worldBooks=[{id:0,name:'Harbor',entries:[{id:0,comment:'Quay',content:'Ferry at dusk'}]}];
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);
    await TAHistory.save('worldBooks',TAUI.state.lib.worldBooks[0],'Old manuscript');
    // A library created in v0.9 has no layout member for dialogue tests.
    await new Promise((resolve,reject)=>{
      const tx=TALibraryDB.database().transaction('libraryRecords','readwrite'),records=tx.objectStore('libraryRecords');
      const req=records.get('layout');
      req.onsuccess=()=>records.put({...req.result,value:req.result.value.filter(([field])=>field!=='dialogueTests')});
      tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);
    });
  });
  await open('backup');
  assert.deepEqual(await run(async()=>[
    TAUI.state.lib.dialogueTests,TAUI.state.lib.worldBooks[0].id,(await TAHistory.list('worldBooks',0))[0].label,
  ]),[[],0,'Old manuscript']);
  await run(async()=>{
    const lib=TAUI.state.lib;
    const test={id:0,bookId:0,name:'Catch the ferry',dialogue:'I wait on the quay.',budget:1024,scanDepth:2,recursion:true,
      expectations:[{id:0,name:'Quay',active:true}]};
    const tests=[test,{...test,id:'another',name:'Storm',dialogue:'A storm closes the quay.',expectations:[]}];
    await TAUI.commitLibrary({...lib,dialogueTests:tests});
    // A v0.9 full write after importing a v0.10 backup retains these unknown
    // records as a single array, without the individually addressable keys.
    await new Promise((resolve,reject)=>{
      const tx=TALibraryDB.database().transaction('libraryRecords','readwrite'),records=tx.objectStore('libraryRecords');
      const req=records.get('layout');
      req.onsuccess=()=>records.put({...req.result,value:req.result.value.map(([field,ids])=>[field,field==='dialogueTests'?null:ids])});
      for(const row of tests)records.delete(JSON.stringify(['dialogueTests',row.id]));
      records.put({key:'["dialogueTests"]',value:tests});
      tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);
    });
  });
  await open('backup');
  const layout=()=>run(async()=>{
    const records=TALibraryDB.database().transaction('libraryRecords').objectStore('libraryRecords');
    const rows=await new Promise((ok,no)=>{const req=records.getAll();req.onsuccess=()=>ok(req.result);req.onerror=()=>no(req.error);});
    const byKey=new Map(rows.map(row=>[row.key,row.value]));
    return [byKey.has('["dialogueTests"]'),byKey.get('layout').find(([field])=>field==='dialogueTests')[1],
      byKey.get('["dialogueTests",0]')?.dialogue ?? null];
  });
  await run(async()=>{
    const book=TAUI.state.lib.worldBooks[0];book.name='Before migration';
    TAUI.markDirty('worldBooks',0);if(!await TAUI.flush())throw Error('World edit failed');
  });
  assert.deepEqual(await layout(),[true,null,null]);
  await run(async()=>{
    const row=TAUI.state.lib.dialogueTests[0];row.dialogue='Late ferry from North Quay.';
    TAUI.markDirty('dialogueTests',0);if(!await TAUI.flush())throw Error('Scoped case edit failed');
  });
  assert.deepEqual(await layout(),[false,[0,'another'],'Late ferry from North Quay.']);
  await open('backup');
  assert.ok(await run(()=>TAUI.state.lib.dialogueTests[1].name==='Storm'));
  const packet=JSON.parse((await download('#save-backup')).bytes);
  assert.equal(packet.library.dialogueTests[0].dialogue,'Late ferry from North Quay.');
  await run(async()=>{await TAUI.commitLibrary(TAStore.emptyLibrary(),[],true);TAUI.renderStage();});
  await file(packet);await click('#load-backup');
  await wait(()=>!!document.querySelector('#modal-root [data-act=replace]'),'confirm whole backup replacement');
  await click('#modal-root [data-act=replace]');
  await wait(()=>TAUI.state.lib.dialogueTests.length===2 && !document.querySelector('#app').inert,'restored cases');
  await run(async()=>{
    const lib=TAUI.state.lib,original=lib.worldBooks[0];
    await TAUI.commitLibrary({...lib,worldBooks:[{...original,entries:[]}]},[],false,null,{scopes:[['worldBooks',original.id]]});
  });
  await open('backup');
  assert.deepEqual(await run(()=>[TAUI.state.lib.worldBooks[0].entries.length,TAUI.state.lib.dialogueTests[0].expectations]),
    [0,[{id:0,name:'Quay',active:true}]]);
  await run(async()=>{
    const old=(await TAHistory.list('worldBooks',0)).find(row=>row.label==='Old manuscript');
    await TAHistory.restore(old,TAUI.state.lib.worldBooks[0]);
  });
  await open('backup');
  assert.deepEqual(await run(()=>TAUI.state.lib.dialogueTests),packet.library.dialogueTests);
  assert.equal(await run(()=>TAUI.state.lib.worldBooks[0].entries[0].content),'Ferry at dusk');
  console.log('Dialogue tests survived legacy IndexedDB promotion, a scoped edit, a downloaded backup, a fresh restore and manuscript rollback.');
});
