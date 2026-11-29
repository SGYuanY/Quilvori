import assert from 'node:assert/strict';

const workName='Harbor cartographer';
const freshText='Draws quiet harbors at high tide.';
const archivedText='An earlier map of the western pier.';

async function showOutcomes({read,click,waitFor}) {
  await click('[data-nav="studio"]');
  await waitFor('.ai-task-log');
  await read(()=>{document.querySelector('.ai-task-log').open=true;});
  await waitFor('[data-work-outcome="character"]');
}

export async function generateAndRestore({read,click,edit,waitFor,until}) {
  await click('[data-nav="studio"]');
  await waitFor('[data-mode="create"]');
  await click('[data-mode="create"]');
  await click('#ai-create-new');
  await edit('#ai-brief','Write a cartographer and a tide table.');
  await read(async(name,description)=>{
    for(const input of document.querySelectorAll('[data-module]')){
      if(input.checked!==['character','world'].includes(input.dataset.module))input.click();
    }
    NIJANModel.save({baseUrl:'https://package-fixture.invalid/v1',protocol:'chat'});
    await NIJANModel.flushCredentials();
    const fetchOriginal=window.fetch;
    window.restorePackageFetch=()=>{window.fetch=fetchOriginal;};
    window.packageModelRequests=0;
    window.fetch=async url=>{
      if(url!=='https://package-fixture.invalid/v1/chat/completions' || ++window.packageModelRequests!==1)throw Error('Unexpected fixture request');
      const content=JSON.stringify([{character:{name,description}},{world:{name:'Tide table',entries:[{comment:'Missing content'}]}}]);
      return Response.json({choices:[{message:{content}}]});
    };
  },workName,freshText);
  try {
    await click('#ai-create');
    await until(()=>read(name=>!NIJANStudio.running() && TAStudioDrafts.pending().some(row=>row.plan.operations[0].value.name===name),workName),'saved partial generation');
    await read(()=>{document.querySelector('.ai-task-log').open=true;});
    await waitFor('[data-outcome-open="character"]');
    assert.deepEqual(await read(()=>[...document.querySelectorAll('[data-work-outcome]')].map(el=>[el.dataset.workOutcome,el.dataset.outcomeState])),
      [['character','draft'],['world','attention']]);
    await click('[data-outcome-open="character"]');
    await read(name=>{
      const plan=[...document.querySelectorAll('[data-plan]')].find(el=>el.textContent.includes(name));
      if(!plan?.querySelector('[data-apply]'))throw Error('The tracked draft could not be opened');
      plan.querySelector('[data-apply]').click();
    },workName);
    await until(()=>read(name=>TAUI.state.lib.characters.some(card=>card.name===name),workName),'adopted tracked work');
    assert.equal(await read(()=>window.packageModelRequests),1);
  } finally {await read(()=>window.restorePackageFetch());}

  await click('[data-nav="backup"]');
  await waitFor('#restore-work');
  await read((name,description)=>{
    const card=TAUI.state.lib.characters.find(item=>item.name===name);
    const source=TAStore.emptyLibrary();
    source.characters=[{...structuredClone(card),description,embeddedBookId:0}];
    source.worldBooks=[{id:0,name:'Archived passage chart',
      entries:[{id:0,stUid:7,comment:'Western pier',keys:['western pier'],content:'The pier closes at dusk.'}]}];
    source.dialogueTests=[{id:0,name:'At the western pier',bookId:0,dialogue:'Wait at the western pier.',scanDepth:2,budget:240,recursion:false,
      expectations:[{id:0,name:'Western pier',active:true}]}];
    const backup=TAFormats.backupOf(source);
    const nativePicker=TAUI.pickFile;
    TAUI.pickFile=async()=>{
      TAUI.pickFile=nativePicker;
      return new File([JSON.stringify(backup)],'sample-archive.json',{type:'application/json'});
    };
  },workName,archivedText);
  await click('#restore-work');
  await waitFor('[data-restore-mode]');
  assert.equal(await read(()=>document.querySelector('[data-restore-mode]').value),'copy');
  assert.equal(await read(()=>document.querySelector('[data-restore-dep="dialogueTests"]')?.checked),true);
  await click('#modal-root [data-act="restore-work"]');
  await waitFor('[data-open-restored-work]');
  await click('[data-open-restored-work]');
  await until(()=>read(text=>TAUI.state.lib.characters.find(card=>card.id===TAUI.state.sel.character)?.description===text,archivedText),'opened archived copy');
  assert.equal(await read(()=>TAUI.flush()),true);
  await click('[data-nav="home"]');
}

export async function verifyPairRevision({read,click,waitFor,until},fixture) {
  const ids=await read(({card,book})=>{
    const c=TAUI.state.lib.characters.find(row=>row.name===card),b=TAUI.state.lib.worldBooks.find(row=>row.name===book);
    TAUI.openAddress(TAWorkPage.href('character',c.id));return {card:c.id,book:b.id,entry:b.entries[0].id};
  },fixture);
  await click('[data-work-pair-review]');await waitFor('[data-pair-book]');
  await read((ids,{text,entry})=>{
    const pick=document.querySelector('[data-pair-book]');pick.value=String(ids.book);pick.dispatchEvent(new Event('change',{bubbles:true}));
    const original=window.fetch;window.restorePairFetch=()=>{window.fetch=original;};
    window.fetch=async(url,init)=>{
      if(url!=='https://package-fixture.invalid/v1/chat/completions')throw Error('Unexpected joint review endpoint');
      const ctx=JSON.parse(JSON.parse(init.body).messages.at(-1).content);
      if(ctx.card.id!==ids.card || ctx.card.description!==text || ctx.book.id!==ids.book || ctx.book.entries[0].content!==entry)throw Error('Wrong paired manuscripts');
      const result={summary:'Align the departure with sunrise.',suggestions:[{title:'Morning sailing',advice:'Use the same time in both manuscripts.',
        sources:[{target:'character',id:ids.card,field:'description',quote:text},{target:'entry',id:ids.entry,field:'content',quote:entry}],
        changes:[{target:'character',id:ids.card,field:'description',value:'The courier departs at sunrise.'},
          {target:'entry',id:ids.entry,field:'content',value:'The eastern channel opens at sunrise.'}]}]};
      return Response.json({choices:[{message:{content:JSON.stringify(result)},finish_reason:'stop'}]});
    };
  },ids,fixture);
  const values=()=>read(({card,book,entry})=>[TAStore.byId(TAUI.state.lib.characters,card).description,
    TAStore.byId(TAStore.byId(TAUI.state.lib.worldBooks,book).entries,entry).content],ids);
  try{
    await click('[data-pair-action=revise]');await waitFor('[data-pair-report]');
    assert.deepEqual(await values(),[fixture.text,fixture.entry]);
    await click('[data-plan] [data-apply]:not([hidden])');
    await until(async()=>(await values())[1]==='The eastern channel opens at sunrise.','committed paired review');
    assert.deepEqual(await values(),['The courier departs at sunrise.','The eastern channel opens at sunrise.']);
    await click('#ai-undo');
    await until(async()=>(await values())[1]===fixture.entry,'undid paired review');
    assert.deepEqual(await values(),[fixture.text,fixture.entry]);
    console.log('The shipped work page sends both originals, previews changes and can apply and undo both works.');
  }finally{await read(()=>window.restorePairFetch());}
}

export async function verifyWorkDestinations({read,click,waitFor,until}) {
  await showOutcomes({read,click,waitFor});
  assert.deepEqual(await read(()=>[...document.querySelectorAll('[data-work-outcome]')].map(el=>[el.dataset.workOutcome,el.dataset.outcomeState])),
    [['character','adopted'],['world','attention']]);
  await click('[data-outcome-open="character"]');
  await until(()=>read(()=>TAUI.state.route==='characters'),'reopened the adopted character');
  const result=await read(name=>{
    const cards=TAUI.state.lib.characters.filter(card=>card.name===name);
    const copy=cards.find(card=>card.backupCopyOf===TAUI.state.sel.character);
    const book=TAStore.byId(TAUI.state.lib.worldBooks,copy?.embeddedBookId);
    const cases=TAUI.state.lib.dialogueTests.filter(c=>TAStore.sameId(c.bookId,book?.id));
    return {count:cards.length,opened:cards.find(card=>card.id===TAUI.state.sel.character)?.description,
      archivedBook:book?.name,cases:cases.map(c=>[c.name,TADialogueTests.run(book,c).status])};
  },workName);
  assert.deepEqual(result,{count:2,opened:freshText,archivedBook:'Archived passage chart',cases:[['At the western pier','pass']]});
  console.log('The selected test case reopened on its restored companion book and passed after restart.');
}
