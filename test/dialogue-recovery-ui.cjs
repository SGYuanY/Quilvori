'use strict';
const assert=require('node:assert/strict');
const suite=require('./desktop-fixture.cjs');

suite('dialogue-recovery',async({open,run,wait,click,file,download,key})=>{
  const book=(id,comment)=>({id,name:'Twin harbor',entries:[{id:0,comment,content:'A synthetic crossing.',keys:['quay']}]});
  const testCase=(id,bookId,dialogue)=>({id,bookId,name:'Morning watch',dialogue,budget:240,scanDepth:2,recursion:false,
    expectations:[{id:'0',name:'North pier',active:true},{id:'tide',name:'Tides',active:false}]});
  const original={worldBooks:[book(0,'North pier'),book(7,'South pier')],dialogueTests:[testCase(0,0,'The dawn ferry.'),testCase(75,7,'The dusk ferry.')],
    chats:[{id:0,name:'Independent chat',messages:[{name:'Reader',mes:'Keep the chat.'}]}]};
  const choose=(s,v)=>run((s,v)=>{const el=document.querySelector(s);el.value=String(v);el.dispatchEvent(new Event('change',{bubbles:true}));},s,v);
  const restore=async(data,mode)=>{
    await file(data);await click('#load-backup');
    await wait(m=>!!document.querySelector('#modal-root [data-act='+m+']'),'a backup opens normally',mode);
    const revision=await run(()=>TALibraryDB.revision());
    await click('#modal-root [data-act='+mode+']');
    await wait(before=>TALibraryDB.revision()>before && TAUI.state.save==='saved' &&
      !document.querySelector('#app').inert && !!document.querySelector('[data-verification-count]'),'backup committed and read back',revision);
  };
  await open('backup');
  const legacy=await run(async lib=>{
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);
    const orphanFile=TAFormats.backupOf({...lib,worldBooks:lib.worldBooks.slice(1)});
    // The v0.9 deletion removed its book and saved the unrecognized cases as one array.
    await new Promise((ok,no)=>{
      const tx=TALibraryDB.database().transaction('libraryRecords','readwrite'),records=tx.objectStore('libraryRecords');
      const req=records.get('layout');
      req.onsuccess=()=>records.put({...req.result,value:req.result.value.map(([field,ids])=>
        [field,field==='worldBooks'?[7]:field==='dialogueTests'?null:ids])});
      records.delete(JSON.stringify(['worldBooks',0]));
      for(const test of lib.dialogueTests)records.delete(JSON.stringify(['dialogueTests',test.id]));
      records.put({key:'["dialogueTests"]',value:lib.dialogueTests});
      tx.oncomplete=ok;tx.onabort=()=>no(tx.error);
    });
    return orphanFile;
  },original);
  await open('lore');
  await click('[data-detached-open]');
  await wait(()=>document.activeElement.matches('[data-detached-case]'),'backup recovery shortcut is keyboard accessible');
  const readCase=()=>run(()=>TAStore.byId(TAUI.state.lib.dialogueTests,0));
  assert.deepEqual(await readCase(),{...original.dialogueTests[0],bookId:null,detachedBookId:0});
  assert.deepEqual(await run(()=>[TAUI.state.lib.worldBooks.map(b=>b.id),TAUI.state.lib.chats[0].messages[0].mes]),[[7],'Keep the chat.']);
  const portable=JSON.parse((await download('#save-backup')).bytes);
  assert.deepEqual(portable.library.dialogueTests[0],await readCase());
  await run(async()=>{await TAUI.commitLibrary(TAStore.emptyLibrary(),[],true);TAUI.renderStage();});
  await file(legacy);await click('#restore-work');
  await wait(()=>!!document.querySelector('[data-restore-work-list]'),'single-work picker opens for an old orphaned backup');
  assert.match(await run(()=>document.querySelector('[data-restore-work-list]').textContent),/Twin harbor/);
  key('Escape');await wait(()=>!document.querySelector('#modal-root.show'),'single-work picker closed');
  await restore(legacy,'replace');
  await open('backup');
  const initial=await readCase();
  assert.equal(initial.detachedBookId,0);
  await click('[data-detached-delete]');await click('#modal-root [data-act=yes]');
  await wait(()=>!TAStore.byId(TAUI.state.lib.dialogueTests,0),'removed unlinked case');
  await click('[data-toast-id="removed-dialogueTests-0"] .toast-action');
  await wait(()=>!!document.querySelector('[data-detached-case]'),'undo restored unlinked case');
  assert.deepEqual(await readCase(),initial);
  await choose('[data-detached-target]',7);
  const text=await run(()=>document.querySelector('[data-detached-cases] .integrity-content').textContent);
  assert.match(text,/North pier \(#0\).*South pier \(#0\)/);
  assert.ok(text.includes('Tides (#tide)') && text.includes(await run(()=>TAUI.t('dialogue.missing'))));
  await click('[data-detached-attach]');
  await wait(()=>TAStore.byId(TAUI.state.lib.dialogueTests,0)?.bookId===7 && !document.querySelector('#app').inert,'relink to the explicitly selected book');
  await open('backup');
  assert.deepEqual(await readCase(),{...original.dialogueTests[0],bookId:7,
    expectations:[{...original.dialogueTests[0].expectations[0],id:0},original.dialogueTests[0].expectations[1]]});
  assert.equal(await run(()=>!!document.querySelector('[data-detached-cases]')),false);
  const emptyBookFile=structuredClone(legacy);emptyBookFile.library.worldBooks=[];
  await restore(emptyBookFile,'replace');
  await open('lore');await click('[data-detached-open]');
  await wait(()=>!!document.querySelector('[data-detached-target]'),'cases are accessible with no books');
  assert.deepEqual(await run(()=>[document.querySelector('[data-detached-target]').disabled,
    document.querySelector('[data-detached-attach]').disabled,document.querySelector('[data-detached-delete]').disabled]),[true,true,false]);
  for(const lang of ['en','zh','ja','ko','ru','th']){
    assert.ok(await run(lang=>{TAI18n.save({lang});TAUI.renderStage();const panel=document.querySelector('[data-detached-cases]');
      return panel.textContent.includes(TAUI.t('backup.noTargetBooks')) && !panel.textContent.includes('backup.');},lang));
  }
  await run(async()=>{
    const lib=TAUI.state.lib;await TAUI.commitLibrary({...lib,worldBooks:[{id:0,name:'Empty new book',entries:[]}]});TAUI.renderStage();
  });
  await open('backup');
  assert.equal((await readCase()).bookId,null,'restoring an unrelated book with the old ID does not relink the case');
  await choose('[data-detached-target]',0);
  assert.equal(await run(()=>[...document.querySelectorAll('[data-detached-cases] li')].filter(li=>li.textContent.includes(TAUI.t('dialogue.missing'))).length),2);
  await click('[data-detached-attach]');await wait(()=>TAStore.byId(TAUI.state.lib.dialogueTests,0).bookId===0,'explicit link to empty book');
  assert.deepEqual((await readCase()).expectations,original.dialogueTests[0].expectations,'missing entry expectations retained');
  await run(async lib=>{TAI18n.save({lang:'en'});await TAUI.commitLibrary(TAStore.verify(lib),[],true);TAUI.renderStage();},original);
  const update=await run(()=>{
    const lib=structuredClone(TAUI.state.lib);for(const test of lib.dialogueTests)test.budget=555;
    return TAFormats.backupOf(lib);
  });
  await file(update);await click('#load-backup');await wait(()=>document.querySelectorAll('[data-merge-choice]').length===2,'two named budget conflicts');
  const labels=await run(()=>[...document.querySelectorAll('.integrity-conflict')].map(row=>
    [row.querySelector('summary').textContent,row.querySelector('select').getAttribute('aria-label')]));
  assert.match(labels[0][0],/Twin harbor \(#0\).*Morning watch \(#0\)/);
  assert.match(labels[1][0],/Twin harbor \(#7\).*Morning watch \(#75\)/);
  for(const [visible,accessible] of labels)assert.equal(visible,accessible);
  await run(()=>document.querySelectorAll('.integrity-conflict summary')[1].focus());
  key('Tab');await wait(()=>document.activeElement===document.querySelectorAll('[data-merge-choice]')[1],'reach the selected conflict using Tab');
  key('Down');await wait(()=>document.activeElement.value==='backup','choose the backed-up setting using the keyboard');
  await click('#modal-root [data-act=merge]');await wait(()=>TAUI.state.lib.dialogueTests[1].budget===555,'distinct conflict choices committed');
  await open('backup');
  assert.deepEqual(await run(()=>TAUI.state.lib.dialogueTests.map(t=>[t.id,t.bookId,t.budget])),[[0,0,240],[75,7,555]]);
  const moved=await run(()=>{
    const lib=structuredClone(TAUI.state.lib);lib.dialogueTests[0].bookId=7;return TAFormats.backupOf(lib);
  });
  await file(moved);await click('#load-backup');await wait(()=>!!document.querySelector('[data-merge-choice]'),'incoming case changed owners');
  const changedOwner=await run(()=>document.querySelector('[data-merge-choice]').getAttribute('aria-label'));
  assert.match(changedOwner,/Twin harbor \(#0\).*Morning watch \(#0\).*→.*Twin harbor \(#7\).*Morning watch \(#0\)/);
  key('Escape');
  console.log('Recovered detached dialogue cases on startup and through both backup readers; verified their expectations, explicit relinking, undo and keyboard choices for same-name conflicts.');
});
