'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {BrowserWindow}=require('electron');
const {waitForWorkbench}=require('./desktop-readiness.cjs');
const suite=require('./desktop-fixture.cjs');

suite('entry-impact-actions',async({open,run,wait,click,win})=>{
  await open('lore');
  await run(async()=>{
    TAI18n.save({lang:'en'});
    const lib=TAStore.emptyLibrary();lib.themes=[{id:'base',name:'Base',vars:{}}];lib.activeThemeId='base';
    const entry=id=>({id,comment:'Gate '+id,content:'The harbor opens.',keys:['harbor'],enabled:true,stUid:id});
    lib.worldBooks=[{id:0,name:'Harbor',entries:[entry(0),entry(1)]},{id:'other',name:'Harbor',entries:[entry(0)]}];
    lib.characters=[{id:0,name:'Pilot',embeddedBookId:'0'},{id:1,name:'Pilot',source:{embeddedBookId:0}},
      {id:2,name:'Pilot',embeddedBookId:'other',source:{embeddedBookId:0}}];
    lib.personas=[{id:0,name:'Reader',worldBookId:'0',profile:'demo',avatarKey:'reader.png'}];
    const reply=(id,bookId,entryIds)=>({id,name:'Reply '+id,replies:[],workSource:{bookId,entryIds,scope:'selected'}});
    lib.quickReplySets=[reply(0,'0',['0']),reply('other','other',[0]),reply('old',0,['already-missing'])];
    const test=(id,bookId,ids)=>({id,bookId,name:'Case '+id,dialogue:'Walk to the harbor.',budget:350,scanDepth:4,recursion:false,
      expectations:ids.map(id=>({id,name:'Gate '+id,active:true}))});
    lib.dialogueTests=[test(0,'0',['0']),test('keep',0,[1]),test('all',0,[]),test('other','other',[0])];
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);
    TAUI.state.loreUndo?.clear();TAUI.openAddress('lore.html?entry=0&field=content#0');
  });
  const yes='#modal-root [data-act=yes]',no='#modal-root [data-act=no]';
  const del=async()=>{
    await run(()=>TAUI.openAddress('lore.html#0'));await click('.entry[data-id="0"]');await click('#del-entry');
    await wait(()=>!!document.querySelector('#modal-root [data-entry-impact]'),'delete impact');
  };
  const restore=async()=>{
    await run(()=>{TAUI.openAddress('lore.html#0');document.querySelector('.revision-panel').open=true;});
    await wait(()=>!!document.querySelector('[data-restore]:enabled'),'available snapshot');await click('[data-restore]');
    await wait(()=>!!document.querySelector('#modal-root [data-entry-impact]'),'snapshot impact');
  };
  const contents=()=>run(async()=>{
    const {library}=await TALibraryDB.readCommittedLibrary();return library.worldBooks.map(book=>book.entries.map(e=>e.id));
  });
  const steps=()=>run(()=>TAUI.state.loreUndo.get(0)?.length || 0);
  const targets=()=>run(()=>Object.fromEntries(['quickReplies','cases','characters','personas'].map(kind=>[kind,
    Array.from(document.querySelectorAll('#modal-root [data-impact-target="'+kind+'"]'),el=>el.dataset.impactId)])));
  const rerun=async statuses=>{
    await click('[data-dialogue-run-affected]');
    await wait(()=>!!document.querySelector('[data-dialogue-impact-report] [data-dialogue-case-result]'),'affected cases ran');
    assert.deepEqual(await run(()=>Array.from(document.querySelectorAll('[data-dialogue-impact-report] [data-dialogue-case-result]'),
      el=>[el.dataset.dialogueCaseResult,el.dataset.verdict])),statuses);
  };
  const unlink=()=>run(async()=>{
    const set=TAStore.byId(TAUI.state.lib.quickReplySets,0);set.workSource.entryIds=[];
    TAUI.markDirty('quickReplySets',set.id);if(!await TAUI.flush())throw Error('Could not unlink fixture');
  });
  const changed=async()=>wait(()=>document.querySelector('#modal-root [data-act=yes]')?.disabled &&
    !!document.querySelector('[data-impact-state=stale] [data-impact-refresh]'),'stale action is locked');

  await del();assert.deepEqual(await targets(),{quickReplies:['0'],cases:['0'],characters:['0','1'],personas:['0']});
  assert.ok(await run(()=>document.querySelector('#modal-root [data-act=yes]').disabled));
  await rerun([['0','review']]);await click(no);
  assert.deepEqual(await contents(),[[0,1],[0]]);assert.equal(await steps(),0);
  await unlink();
  await run(()=>{TAUI.state.replyReference={bookId:'0',entryIds:['0'],scope:'selected'};});
  await del();assert.ok(await run(()=>document.querySelector('#modal-root [data-act=yes]').disabled));
  await click('[data-impact-current-reply]');
  await wait(()=>TAUI.state.route==='quick' && document.activeElement?.value==='0','open the current unsaved source selection');
  await click('.reply-entry-choices input[value="0"]');assert.equal(await steps(),0);
  await del();await run(()=>TAUI.openAddress('lore.html?entry=1&field=content#0'));
  await click(yes);await changed();await click(no);
  assert.deepEqual(await contents(),[[0,1],[0]]);assert.equal(await steps(),0,'a different active entry cannot submit the old action');
  await del();await rerun([['0','review']]);
  // Cancel while the final durable-revision read is still in flight.
  await run(()=>{
    const check=TALibraryDB.assertCurrent;
    TALibraryDB.assertCurrent=(...args)=>{
      TALibraryDB.assertCurrent=check;
      return new Promise(resolve=>{window.finishImpactRead=()=>resolve(check(...args));});
    };
    document.querySelector('#modal-root [data-act=yes]').click();
  });
  await click(no);await run(()=>{window.finishImpactRead();delete window.finishImpactRead;});
  assert.deepEqual(await contents(),[[0,1],[0]]);assert.equal(await steps(),0);
  await del();await click(yes);
  await wait(()=>TAUI.state.lib.worldBooks[0].entries.length===1 && !document.querySelector('#modal-root.show'),'delete committed');
  assert.deepEqual(await contents(),[[1],[0]]);assert.equal(await steps(),1);
  await click('#lore-undo');await wait(()=>TAUI.state.lib.worldBooks[0].entries.length===2 && !document.getElementById('app').inert,'entry undo committed');
  assert.deepEqual(await contents(),[[0,1],[0]]);

  // Save a book with only entry 1; restoring it later would remove the linked entry 0.
  await run(async()=>{
    const full=structuredClone(TAStore.byId(TAUI.state.lib.worldBooks,0));
    async function replace(book){const lib=TAUI.state.lib;
      await TAUI.commitLibrary({...lib,worldBooks:[book,lib.worldBooks[1]]},[],false,null,{scopes:[['worldBooks',0]]});}
    const old={...full,entries:full.entries.slice(1)};await replace(old);await TAHistory.save('worldBooks',old,'Single entry');
    await replace(full);const owner=TAStore.byId(TAUI.state.lib.quickReplySets,0);owner.workSource.entryIds=[0];
    TAUI.markDirty('quickReplySets',owner.id);if(!await TAUI.flush())throw Error('Could not save source');
  });
  await restore();assert.ok(await run(()=>document.querySelector('#modal-root [data-act=yes]').disabled));
  await rerun([['0','review']]);
  await click('[data-impact-target=quickReplies][data-impact-id="0"]');
  await wait(()=>TAUI.state.route==='quick' && document.activeElement?.matches('[data-unlink-reply-entry]'),'open source before restoration');
  assert.deepEqual(await contents(),[[0,1],[0]]);await click('[data-unlink-reply-entry]');assert.ok(await run(()=>TAUI.flush()));
  await restore();await click(no);assert.equal(await run(async()=>(await TAHistory.list('worldBooks',0)).length),1);
  await restore();
  await run(async()=>{const lib=TAUI.state.lib,book=lib.worldBooks[0];
    await TAUI.commitLibrary({...lib,worldBooks:[{...book,description:'New local text to review'},lib.worldBooks[1]]},[],false,null,{scopes:[['worldBooks',0]]});});
  await changed();await click('[data-impact-refresh]');
  await wait(()=>document.querySelector('#modal-root [data-impact-revision-diff]')?.textContent.includes('New local text to review'),
    'recalculating a changed manuscript shows the updated text differences');await click(no);
  assert.equal(await run(async()=>(await TAHistory.list('worldBooks',0)).length),1);
  await restore();
  await run(async()=>{
    const lib=TAUI.state.lib;
    await TAUI.commitLibrary({...lib,characters:lib.characters.map(card=>card.id===1?{...card,embeddedBookId:'other'}:card)},[],false,null,
      {scopes:[['characters',1]]});
  });
  await changed();await click('[data-impact-refresh]');
  await wait(()=>!!document.querySelector('#modal-root [data-act=yes]:enabled') &&
    document.querySelectorAll('[data-impact-target=characters]').length===1,'same-window recheck rebuilt the candidate');
  await click(yes);await wait(()=>TAUI.state.lib.worldBooks[0].entries.length===1 && !document.querySelector('#modal-root.show'),'approved snapshot restoration');
  await open('lore');assert.deepEqual(await contents(),[[1],[0]]);
  assert.deepEqual(await run(async()=>{const rows=await TAHistory.list('worldBooks',0);return rows.map(row=>[row.reason,row.value.entries.map(e=>e.id)]);}),
    [['回滚前',[0,1]],['手动快照',[1]]]);

  // The saved case settings stay fixed, but a rollback of native book-wide settings makes every case on this book reviewable.
  await run(async()=>{const lib=TAUI.state.lib,book=lib.worldBooks[0];await TAHistory.save('worldBooks',book,'Before default budget');
    await TAUI.commitLibrary({...lib,worldBooks:[{...book,stBookFields:{token_budget:80}},lib.worldBooks[1]]},[],false,null,{scopes:[['worldBooks',0]]});});
  await restore();assert.deepEqual((await targets()).cases.sort(),['0','all','keep']);
  await rerun([['0','review'],['keep','pass'],['all','unasserted']]);
  await run(async()=>{const inventory=await TAHistory.inventory('worldBooks',0);await TAHistory.clean(TAHistory.cleanupPlan(inventory,null,true));});
  await changed();await click('[data-impact-refresh]');
  await wait(()=>!document.querySelector('#modal-root.show') && document.querySelector('.revision-panel [role=status]')?.textContent===TAUI.t('dialogue.sourceGone'),
    'pruned snapshot cannot be selected by refreshing the old impact');
  assert.equal(await run(()=>TAUI.state.lib.worldBooks[0].stBookFields.token_budget),80);
  assert.equal(await run(async()=>(await TAHistory.list('worldBooks',0)).length),0);

  // Pause between confirmation and the write to force another window to commit first.
  await run(async()=>{const lib=TAUI.state.lib,book=lib.worldBooks[0],entry={id:0,stUid:0,comment:'Gate 0',keys:['harbor'],secondaryKeys:[],content:'Open.'};
    await TAUI.commitLibrary({...lib,worldBooks:[{...book,entries:[entry,...book.entries]},lib.worldBooks[1]]},[],false,null,{scopes:[['worldBooks',0]]});
    TAUI.renderStage();});
  const other=new BrowserWindow({show:false,webPreferences:{session:win.webContents.session,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
  const remote=(fn,...args)=>other.webContents.executeJavaScript('('+fn.toString()+')(...'+JSON.stringify(args)+')',true);
  try{
    await other.loadFile(path.join(__dirname,'..','index.html'));await waitForWorkbench(remote,'index');
    await del();await run(()=>{
      const save=TAUI.commitLibrary;
      TAUI.commitLibrary=(...args)=>{TAUI.commitLibrary=save;return new Promise((resolve,reject)=>{
        window.finishImpactWrite=()=>save(...args).then(resolve,reject);
      });};
      document.querySelector('#modal-root [data-act=yes]').click();
    });
    await wait(()=>typeof window.finishImpactWrite==='function' && document.getElementById('modal-root').inert,'confirmed transaction started');
    await remote(async()=>{const set=TAStore.byId(TAUI.state.lib.quickReplySets,0);set.workSource.entryIds=['0'];
      TAUI.markDirty('quickReplySets',set.id);if(!await TAUI.flush())throw Error('Second window failed to save');});
    await run(()=>{void window.finishImpactWrite();delete window.finishImpactWrite;});await changed();
    await wait(()=>!document.getElementById('modal-root').inert,'conflicting transaction released the dialog');
    assert.deepEqual(await remote(()=>TAUI.state.lib.worldBooks[0].entries.map(e=>e.id)),[0,1]);
    assert.equal(await steps(),0,'rejected write kept the undo stack untouched');
    await click('[data-impact-refresh]');
    await wait(()=>!!document.querySelector('#modal-root [data-act=close]') && !!document.querySelector('[data-impact-target=quickReplies][data-impact-id="0"]'),
      'reload reopens a read-only review with the new source');
    await click('#modal-root [data-act=close]');await del();
    assert.ok(await run(()=>document.querySelector('#modal-root [data-act=yes]').disabled));
    await click(no);assert.deepEqual(await contents(),[[0,1],[0]]);
  }finally{other.destroy();}
  console.log('Deletion and rollback impact, scoped test reruns, cancellation, undo, stale review recovery and transactional safeguards passed.');
});
