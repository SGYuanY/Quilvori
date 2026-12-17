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

  // An outline commit has a history snapshot and must also be the next editor undo.
  await open('index');
  await run(async()=>{
    const lib=TAStore.emptyLibrary();
    lib.worldBooks=[{id:0,name:'Harbor',entries:[0,'1',2].map((id,i)=>({
      ...TAWorldEditor.createEntry(),id,stUid:i,comment:'【船长】船员 '+i,content:'Original '+i,
      enabled:true,order:100,category:'character',stExtensions:{vendor:{zero:0}},
    }))}];
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);
    TAUI.state.sel.book=0;TAUI.state.sel.entry=0;TAUI.state.loreGroupBy='ensemble';TAUI.go('lore');
  });
  await wait(()=>!!document.querySelector('#lore-editor [data-field=content]') &&
    !!document.querySelector('[data-outline-select="0"]'),'outline editor for zero');
  const original=await disk();
  await input(field,'Handwritten');await run(()=>TAUI.flush());
  const handwritten=await disk();assert.equal(handwritten[0].content,'Handwritten');
  await click('[data-outline-all]');
  await run(()=>{document.querySelector('#outline-enabled').value='false';});
  await input('#outline-order-base','0');await input('#outline-order-step','7');
  await run(()=>{
    const save=TAStore.save;
    TAStore.save=(...args)=>{TAStore.save=save;throw Error('Failed outline fixture');};
  });
  await click('#outline-apply');
  await wait(()=>document.querySelector('#toasts').textContent.includes('Failed outline fixture'),'outline commit rejected');
  assert.equal(await steps(),1);assert.deepEqual(await disk(),handwritten);
  await click('#outline-apply');
  await wait(()=>TAUI.state.lib.worldBooks[0].entries.every(entry=>!entry.enabled),'batch disabled');await idle();
  assert.deepEqual((await disk()).map(e=>e.order),[0,7,14]);
  await click('[data-qc-more]');await click('#lore-undo');await idle();
  assert.deepEqual(await disk(),handwritten,'first undo restores all outline fields together, keeping handwritten content');
  assert.equal(await steps(),1);
  await click('#lore-undo');await idle();assert.deepEqual(await disk(),original);assert.equal(await steps(),0);
  await click('[data-outline-down="0"]');
  await wait(()=>TAUI.state.lib.worldBooks[0].entries[1].id===0,'button move');await idle();
  assert.equal(await steps(),1);await click('#lore-undo');await idle();assert.deepEqual(await disk(),original);
  await run(()=>{
    const at=id=>document.querySelector('.ctx-directory-rows .entry[data-id="'+id+'"]'),dataTransfer=new DataTransfer();
    for(const [id,type] of [[0,'dragstart'],[2,'dragover'],[2,'drop'],[0,'dragend']])
      at(id).dispatchEvent(new DragEvent(type,{dataTransfer,bubbles:true,cancelable:true}));
  });
  await wait(()=>TAUI.state.lib.worldBooks[0].entries[2].id===0,'outline drag');await idle();
  assert.equal(await steps(),1);await click('#lore-undo');await idle();
  assert.deepEqual(await disk(),original);assert.equal(await steps(),0);
  // A later conflicting update to the last selected entry cannot partially
  // restore the first one or expose the previous typing step.
  await select(0);await input(field,'Keep this draft');await run(()=>TAUI.flush());
  await click('[data-outline-all]');await input('#outline-order-base','4');await click('#outline-apply');
  await wait(()=>TAUI.state.lib.worldBooks[0].entries[2].order===6,'second batch');await idle();
  await reviseEntry(2,{order:888});
  const conflict=await disk();
  await run(async()=>{await document.querySelector('#lore-undo').onclick();});
  assert.equal(await steps(),2);assert.deepEqual(await disk(),conflict);
  assert.ok(await run(()=>document.querySelector('#toasts').textContent.includes(TAUI.t('lore.undoConflict'))));
  await reviseEntry(2,{order:6});await click('#lore-undo');await idle();
  assert.deepEqual((await disk()).map(e=>e.order),[100,100,100]);assert.equal((await disk())[0].content,'Keep this draft');
  await click('#lore-undo');await idle();assert.deepEqual(await disk(),original);
  console.log('A rejected outline edit preserved the stack. Batch, typed text, move and drag each undo as one committed step.');

  await open('index');
  await run(async()=>{
    const lib=TAStore.emptyLibrary();
    lib.characters=[{...TACharacterEditor.create(),id:'0',name:'Navigator',embeddedBookId:0}];
    lib.stickerPacks=[{id:0,name:'Tides',mode:'chat',stickers:[]}];
    lib.worldBooks=[{id:0,name:'Tides',stickerPackId:'0',entries:[0,'1'].map(id=>({
      ...TAWorldEditor.createEntry(),id,comment:'【海港】'+id,content:id===0?'甲':'乙',constant:true,
      ...(id===0?{workSource:{characterId:0,bookId:'0',stickerPackId:0,extra:false}}:{}),
    }))}];
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);
    TAUI.state.sel.book=0;TAUI.state.sel.entry=0;TAUI.state.loreGroupBy='ensemble';TAUI.go('lore');
  });
  await wait(()=>!!document.querySelector('[data-outline-down="0"]'),'unassigned identities in the editor');
  const unassigned=await disk();
  await click('[data-outline-down="0"]');await wait(()=>TAUI.state.lib.worldBooks[0].entries[1].id===0,'first move assigns UIDs');await idle();
  assert.deepEqual((await disk()).map(row=>[row.id,row.stUid]),[['1',1],[0,0]]);
  assert.deepEqual(await run(()=>TAContext.simulate(TAUI.state.lib.worldBooks[0],'',{budget:4}).selected.map(hit=>hit.entry.id)),[0]);
  await click('#lore-undo');await idle();assert.deepEqual(await disk(),unassigned);
  // Reserve the prior standalone, mirror, linked-card and pending file IDs.
  await run(()=>{
    const {worldBinding,workBinding}=TALibraryDB;
    globalThis.restoreOutlineBindings=()=>Object.assign(TALibraryDB,{worldBinding,workBinding});
    TALibraryDB.worldBinding=async id=>id===0?{base:{entries:{0:{}},originalData:{entries:[{id:2}]}},
      pending:{book:{id:0,entries:[{stUid:'1'}]}}}:null;
    TALibraryDB.workBinding=async(kind,id)=>kind==='characters' && id==='0'?{
      base:{data:{character_book:{entries:[{id:3}]}}},pending:{book:{id:'0',entries:[{stUid:4}]}}}:null;
  });
  try{
    await click('[data-outline-down="0"]');
    await wait(()=>TAUI.state.lib.worldBooks[0].entries[1].id===0,'move with reserved IDs');await idle();
    assert.deepEqual((await disk()).map(row=>row.stUid),[6,5]);
    await click('[data-outline-up="0"]');
    await wait(()=>TAUI.state.lib.worldBooks[0].entries[0].id===0,'repeat move');await idle();
    assert.deepEqual((await disk()).map(row=>row.stUid),[5,6]);
    await click('#lore-undo');await idle();assert.deepEqual((await disk()).map(row=>row.stUid),[6,5]);
    await click('#lore-undo');await idle();assert.deepEqual(await disk(),unassigned);
  }finally{await run(()=>{globalThis.restoreOutlineBindings();delete globalThis.restoreOutlineBindings;});}
  const mode=value=>run(async value=>{
    const target=document.querySelector('#pack-mode');target.value=value;
    await target.onchange({target});await TAUI.flush();
  },value);
  await mode('sprites');
  const paused=await disk();
  assert.equal(paused[0].enabled,false);assert.equal(paused[0].workSource.stickerPaused,true);
  for(const control of ['[data-toggle="0"]','#lore-editor [data-field=enabled]']){
    await click(control);await run(()=>TAUI.flush());await idle();
    const enabled=(await disk())[0];assert.equal(enabled.enabled,true);
    assert.ok(!Object.hasOwn(enabled.workSource,'stickerPaused'),control);
    await click('#lore-undo');await idle();assert.deepEqual(await disk(),paused);
  }
  const batch=async value=>{
    await click('[data-outline-select="0"]');
    await run(value=>{document.querySelector('#outline-enabled').value=String(value);},value);
    await click('#outline-apply');await wait(value=>TAUI.state.lib.worldBooks[0].entries[0].enabled===value,'batch enabled '+value,value);await idle();
  };
  await batch(true);await click('#lore-undo');await idle();assert.deepEqual(await disk(),paused);
  await batch(true);await batch(false);await mode('chat');await open('lore');
  const authored=(await disk())[0];
  assert.equal(authored.enabled,false);assert.equal(authored.workSource.extra,false);
  assert.ok(!Object.hasOwn(authored.workSource,'stickerPaused'));
  assert.equal(await run(()=>TAUI.state.lib.stickerPacks[0].mode),'chat');
  console.log('B04/B05: assigned UIDs, budget and move undo preserved. Manual toggles and batch undo protected the sprite pause across a chat-mode reload.');
});
