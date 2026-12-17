'use strict';
const assert = require('node:assert/strict');
const suite = require('./desktop-fixture.cjs');

suite('world-export', async ({run,open,wait,click,input,file,download}) => {
  await open('lore');
  await run(async () => {
    const lib = TAStore.emptyLibrary();
    lib.characters = [{id:'c',name:'Keeper'}];
    await TAUI.commitLibrary(lib); TAUI.renderStage();
  });
  await file({name:'Ledger',description:'Original introduction',entries:{
    37:{uid:37,comment:'Original',content:'Original entry',key:['clock']},
  }},'Ledger.json');
  await click('#import-book');
  await wait(() => document.querySelector('[data-book-field=name]')?.value==='Ledger','import native world');
  const source = await run(() => TAUI.state.lib.worldBooks[0].entries[0].id);
  await click('#new-entry');
  await input('#lore-editor [data-field=comment]','Implicit');
  for (const title of ['Copy one','Copy two']) {
    await click('.entry[data-id="'+source+'"]'); await click('#dup-entry');
    await input('#lore-editor [data-field=comment]',title);
    await input('#lore-editor [data-field=content]',title+' text');
  }
  await run(()=>TAUI.flush()); await open('lore');
  const world = JSON.parse((await download('#export-book')).bytes);
  const ids = entries => Object.fromEntries(entries.map(row=>[row.comment,row.uid ?? row.id]));
  const expected = ids(Object.values(world.entries));
  assert.equal(expected.Original,37); assert.equal(expected.Implicit,0);
  assert.equal(new Set(Object.values(expected)).size,4);

  await click('.entry[data-id="'+source+'"]');
  const section = '[data-context=edition]';
  await click(section+' summary');
  await wait(()=>!!document.querySelector('[data-context=edition] .row .btn-primary'),'edition controls');
  const preview = section+' .row button:first-child', save = section+' .row .btn-primary';
  for (const [control,value] of [
    ['[data-book-field=name]','Harbor Almanac'],['[data-book-field=description]','Revised introduction'],
    ['#lore-editor [data-field=content]','Revised entry  \n\n\n\nNotes.  '],
  ]) {
    await click(preview);
    const disabled = await run((selector,text) => {
      const field = document.querySelector(selector); field.value = text;
      field.dispatchEvent(new Event('input',{bubbles:true}));
      return document.querySelector('[data-context=edition] .row .btn-primary').disabled;
    },control,value);
    assert.equal(disabled,true,'previous preview invalidated synchronously after '+control);
  }
  await click(preview);
  await click(section+' .check:nth-of-type(2) input');
  assert.ok(await run(q=>document.querySelector(q).disabled,save),'option invalidates preview');
  await click(preview);
  const light = await download(save), data = JSON.parse(light.bytes);
  assert.equal(light.filename,'Harbor Almanac-light.json');
  assert.equal(data.name,'Harbor Almanac'); assert.equal(data.description,'Revised introduction');
  assert.equal(data.entries['37'].content,'Revised entry\n\nNotes.');
  const full = JSON.parse((await download('#export-book')).bytes);
  assert.equal(full.entries['37'].content,'Revised entry  \n\n\n\nNotes.  ');
  await run(()=>TAUI.flush()); await open('characters');
  await run(() => {
    const sel = document.querySelector('#attach-book'); sel.value = TAUI.state.lib.worldBooks[0].id;
    sel.dispatchEvent(new Event('change',{bubbles:true}));
  });
  const png = await download('[data-act=png]');
  const embedded = await run(base64=>JSON.parse(TAPng.readChara(Uint8Array.from(atob(base64),c=>c.charCodeAt(0)))).data.character_book,png.bytes.toString('base64'));
  assert.deepEqual(ids(embedded.entries),expected);
  assert.equal(embedded.description,full.description);
  // A06. Native JSON intentionally omits local status ownership. Reattach
  // only the unique local entry, including after changing a different UID.
  const rule = await run(async () => {
    await TAUI.flush();
    const lib=TAStore.emptyLibrary(),spec=TAStatusBuilder.createLivePreset('rpg',TAUI.t);
    lib.characters=[{...TACharacterEditor.create(),id:'0',name:'Keeper',embeddedBookId:'0'}];
    lib.worldBooks=[{id:0,name:'Ledger',entries:[{...TAWorldEditor.createEntry(),id:0,
      stUid:37,comment:'Tides',content:'Low tide.'}]}];
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);
    const current=TAUI.state.lib;
    await TAStatusLiveEditor.save(current,current.characters[0],{spec,world:true},TAStatusBuilder.compileStatusBar(spec,TAUI.t));
    TAI18n.save({jsonMode:true});
    return TAUI.state.lib.worldBooks[0].entries.find(entry=>entry.workSource?.statusBar);
  });
  assert.equal(rule.workSource.characterId,'0');assert.equal(rule.workSource.bookId,0);
  await open('lore');
  for(const edit of [false,true]){
    const raw=await run(()=>JSON.parse(document.querySelector('#json-box').value));
    assert.ok(!JSON.stringify(raw).includes('workSource'));
    if(edit){
      raw.entries[37].content='High tide.';
      raw.entries[37].workSource=rule.workSource; // not a trusted ownership claim
      await input('#json-box',JSON.stringify(raw));
    }
    const rows=await run(async()=>{
      await document.querySelector('#json-back').onclick();
      const lib=(await TALibraryDB.workingState(true)).library;
      return lib.worldBooks[0].entries;
    });
    assert.deepEqual(rows.find(row=>row.id===rule.id)?.workSource,rule.workSource,'A06: keep trusted source after JSON conversion');
    assert.equal(rows.find(row=>row.id===0).content,edit?'High tide.':'Low tide.');
    assert.equal(rows.filter(row=>row.workSource?.statusBar).length,1);
  }
  assert.deepEqual(await run(async()=>{
    const lib=TAUI.state.lib,card=lib.characters[0],draft=TAStatusLiveEditor.load(lib,card);
    await TAStatusLiveEditor.save(lib,card,draft,TAStatusBuilder.compileStatusBar(draft.spec,TAUI.t));
    return (await TALibraryDB.workingState(true)).library.worldBooks[0].entries.filter(row=>row.workSource?.statusBar).map(row=>row.id);
  }),[rule.id],'A06: reapplying still manages exactly the original rule');
  console.log('World export: native UIDs in JSON and embedded PNG, synchronous light-edition invalidation, optional edits and source preservation passed.');
});
