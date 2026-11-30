'use strict';
const assert=require('node:assert/strict');
const suite=require('./desktop-fixture.cjs');

suite('world-entry-undo',async({open,run,wait,click,input,file})=>{
  const source={name:'Harbor',entries:{
    0:{uid:0,comment:'Alpha',content:'Alpha original',key:['alpha'],extensions:{vendor:{port:1}}},
    1:{uid:1,comment:'Beta',content:'Beta original',key:['beta']},
  }};
  await open('lore');
  await run(async doc=>{
    const lib=TAStore.emptyLibrary(),book=TAFolderImport.makeBook(doc,'Harbor');
    book.id=0;book.entries.forEach(entry=>entry.id=entry.stUid);
    lib.worldBooks=[book];lib.themes=[{id:'base',name:'Base',vars:{}}];lib.activeThemeId='base';
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);TAUI.openAddress('lore.html#0');
  },source);
  async function sync(doc){
    await file(doc,'Harbor.json');await click('[data-sync-open]');
    await wait(()=>!!document.querySelector('[data-sync-review]'),'world-book sync review');await click('[data-act=sync-apply]');
    await wait(()=>!document.querySelector('[data-sync-review]') && !document.querySelector('[data-sync-open]').disabled,'sync committed');
  }
  const select=id=>run(id=>TAUI.openAddress(TASearch.href({kind:'entry',id,parentId:0,field:'content'})),id);
  const steps=()=>run(()=>TAUI.state.loreUndo.get(0).length);
  const idle=()=>wait(()=>!document.getElementById('app').inert && TAUI.state.save==='saved','save complete');
  const disk=()=>run(async()=>(await TALibraryDB.readCommittedLibrary()).library.worldBooks[0].entries);
  async function reviseEntry(id,fields){
    await run(async(id,fields)=>{
      const lib=TAUI.state.lib,book=lib.worldBooks[0],next={...book,entries:book.entries.map(e=>TAStore.sameId(e.id,id)?{...e,...fields}:e)};
      await TAHistory.commitWorks({...lib,worldBooks:[next]},[['worldBooks',book]],{reason:'Audit revision',scopes:[['worldBooks',book.id]]});
      TAUI.renderStage();
    },id,fields);
  }
  const field='#lore-editor [data-field=content]';
  await sync(source);await select(0);await click('#del-entry');
  await wait(()=>!!document.querySelector('#modal-root [data-act=yes]:enabled'),'delete Alpha');await click('#modal-root [data-act=yes]');
  await wait(()=>!document.querySelector('#modal-root.show') && TAUI.state.lib.worldBooks[0].entries.length===1,'Alpha deleted');
  const incoming=structuredClone(source);delete incoming.entries[0];incoming.entries[1].content='Beta from Tavern';
  incoming.entries[2]={uid:2,comment:'Gamma',content:'Gamma from Tavern',key:['gamma']};
  await sync(incoming);assert.equal(await steps(),1);
  await click('#lore-undo');await idle();
  const expected=[[0,'Alpha original'],[1,'Beta from Tavern'],[2,'Gamma from Tavern']];
  const contents=rows=>rows.map(row=>[row.stUid,row.content]);
  assert.deepEqual(contents(await disk()),expected);await open('lore');
  assert.deepEqual(contents(await disk()),expected);
  assert.equal((await disk())[0].stExtensions.vendor.port,1);

  await select(1);await input(field,'Beta typed');await input(field,'Beta typed again');await run(()=>TAUI.flush());
  assert.equal(await steps(),1,'typing in a single field is one step');
  await reviseEntry(1,{order:97});
  await run(()=>{const save=TAStore.save;TAStore.save=(...args)=>{TAStore.save=save;throw new Error('Synthetic persistence failure');};});
  await click('#lore-undo');await wait(()=>document.querySelector('#toasts')?.textContent.includes('Synthetic persistence failure'),'visible storage failure');
  assert.equal(await steps(),1);assert.equal((await disk())[1].content,'Beta typed again');
  await click('#lore-undo');await idle();
  assert.equal((await disk())[1].content,'Beta from Tavern');assert.equal((await disk())[1].order,97);

  await select(1);await input(field,'Manual edit');await run(()=>TAUI.flush());
  await reviseEntry(1,{content:'Incoming edit',order:88});await click('#lore-undo');
  await wait(()=>!!document.querySelector('[data-entry-undo-conflict]'),'overlap review');
  assert.ok(await run(()=>document.querySelector('[data-entry-undo-conflict]').textContent.includes('Incoming edit')));
  await click('#modal-root [data-act=cancel]');assert.equal((await disk())[1].content,'Incoming edit');assert.equal(await steps(),1);
  await click('#lore-undo');await wait(()=>!!document.querySelector('[data-entry-undo-conflict]'),'reopened overlap');
  await reviseEntry(1,{content:'Changed while reviewing'});
  await click('#modal-root [data-act=restore-fields]');
  await wait(()=>!document.querySelector('#modal-root.show') && TAUI.state.lib.worldBooks[0].entries[1].content==='Changed while reviewing','stale review kept latest value');
  assert.equal(await steps(),1);assert.equal((await disk())[1].content,'Changed while reviewing');
  await click('#lore-undo');await wait(()=>!!document.querySelector('[data-entry-undo-conflict]'),'fresh field review');
  await click('#modal-root [data-act=restore-fields]');await wait(()=>TAUI.state.loreUndo.get(0).length===0,'reviewed undo finished');
  assert.equal((await disk())[1].content,'Beta from Tavern');assert.equal((await disk())[1].order,88);

  await select(1);await click('#dup-entry');await idle();const copy=await run(()=>TAUI.state.sel.entry);
  await reviseEntry(copy,{content:'A newer copy'});await click('#lore-undo');await wait(()=>!!document.querySelector('[data-entry-undo-conflict]'),'modified new entry protected');
  assert.equal(await run(()=>!!document.querySelector('[data-act=restore-fields]')),false);
  await click('#modal-root [data-act=skip]');await wait(()=>TAUI.state.loreUndo.get(0).length===0,'skip preserves the newer copy');
  assert.equal((await disk()).find(row=>row.id===copy).content,'A newer copy');
  console.log('World-book undo preserved synced entries, rebased independent fields, reviewed overlapping edits, survived a rejected save and retained confirmed values after reopening.');
});
