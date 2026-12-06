'use strict';
const assert=require('node:assert/strict');
const suite=require('./desktop-fixture.cjs');
const missing=process.env.QUILVORI_TEST_PHASE==='model-revision-missing';

suite(missing?'model-revision-missing':'model-revision-split',async({open,run,click,wait})=>{
  await open('backup');
  const saved=await run(async()=>{
    await NIJANModel.ready;
    const lib=TAStore.emptyLibrary();
    lib.characters=[{id:'keeper',name:'Keeper',description:'Keep the lighthouse.'}];
    await TAUI.commitLibrary(lib);
    NIJANModel.save({model:'Writer',key:'fixture-writer'});await NIJANModel.flushCredentials();
    NIJANModel.newProfile('Reviewer');
    NIJANModel.save({model:'First reviewer',key:'fixture-reviewer'});await NIJANModel.flushCredentials();
    const earlier=localStorage.getItem('nijan-model');
    NIJANModel.save({model:'Last reviewer'});await NIJANModel.flushCredentials();
    return {earlier,latest:localStorage.getItem('nijan-model')};
  });
  if(missing){
    await run(async()=>{
      const db=await new Promise((ok,fail)=>{
        const req=indexedDB.open('quilvori-credentials',1);req.onsuccess=()=>ok(req.result);req.onerror=()=>fail(req.error);
      });
      try{
        await new Promise((ok,fail)=>{
          const tx=db.transaction('keys','readwrite');tx.objectStore('keys').delete('connections.head');
          tx.oncomplete=ok;tx.onabort=()=>fail(tx.error);
        });
      }finally{db.close();}
      const unlock=TAModelKeyCodec.open;
      TAModelKeyCodec.open=async()=>{throw Error('Locked fixture keystore');};
      window.unlockFixture=()=>{TAModelKeyCodec.open=unlock;};
      window.dispatchEvent(new StorageEvent('storage',{key:'nijan-model'}));await NIJANModel.ready;
    });
    await click('[data-shell=settings]');
    assert.ok(await run(()=>document.querySelector('#set-key').disabled && document.querySelector('#model-key-rebuild').hidden));
    assert.equal(await run(()=>localStorage.getItem('nijan-model.recovery.1')),null);
    await run(()=>window.unlockFixture());
    await click('#model-key-retry');
  }else{
    assert.ok(await run(()=>TAUI.flush()),'saved the fixture library before reopening');
    await run(raw=>localStorage.setItem('nijan-model',raw),saved.earlier);
    await open('backup');await run(()=>NIJANModel.ready);
    await click('[data-shell=settings]');
    const oldGeneration=await run(()=>NIJANModel.credentialStatus().generation);
    await click('#model-key-retry');
    await wait(g=>NIJANModel.credentialStatus().generation>g && !NIJANModel.credentialStatus().opening &&
      document.querySelector('#model-key-rebuild')?.textContent==='Recover saved connections','recoverable revision mismatch',oldGeneration);
    assert.ok(await run(()=>document.querySelector('#set-key').disabled && !document.querySelector('#model-key-rebuild').hidden));
    await click('#model-key-rebuild');
    assert.ok(await run(()=>!document.querySelector('#model-key-rebuild-review').hidden &&
      document.querySelector('#model-key-rebuild-review p').textContent.includes('2')));
    await click('#model-key-rebuild-cancel');
    assert.deepEqual(await run(()=>[localStorage.getItem('nijan-model'),localStorage.getItem('nijan-model.recovery.1')]),[saved.earlier,null]);
    await click('#model-key-rebuild');await click('#model-key-rebuild-confirm');
  }
  const expected=missing?'Last reviewer':'First reviewer';
  await wait(name=>!NIJANModel.credentialStatus().locked && document.querySelector('#set-key')?.disabled===false &&
    document.querySelector('#model-id')?.value===name,'recovered connection can be edited',expected);
  assert.ok(await run(()=>NIJANModel.load().key==='fixture-reviewer' && NIJANModel.profiles().length===2));
  await click('#set-close');
  await wait(()=>!document.querySelector('#modal-root.show'),'settings closed');
  assert.ok(await run(()=>TAUI.flush()),'saved the workbench preferences before reopening');
  await open('backup');await run(()=>NIJANModel.ready);
  assert.equal(await run(()=>NIJANModel.load().model),expected);
  assert.ok(await run(async()=>{
    NIJANModel.selectProfile('default');await NIJANModel.flushCredentials();
    return NIJANModel.load().key==='fixture-writer' && NIJANModel.load().model==='Writer' &&
      TAUI.state.lib.characters[0].description==='Keep the lighthouse.';
  }));
  assert.equal(await run(()=>localStorage.getItem('nijan-model')),missing?saved.latest:saved.earlier);
  console.log('Preserved both protected connections and the manuscript after reopening with a '+(missing?'missing':'conflicting')+' revision.');
});
