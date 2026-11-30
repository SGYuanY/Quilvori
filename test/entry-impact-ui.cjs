'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {BrowserWindow}=require('electron');
const suite=require('./desktop-fixture.cjs');
const {poll,waitForWorkbench}=require('./desktop-readiness.cjs');

async function legacyReplyHandoff(){
  const windows=[];
  async function start(){
    const win=new BrowserWindow({show:false,webPreferences:{partition:'entry-impact-legacy',contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
    windows.push(win);win.webContents.session.webRequest.onBeforeRequest((req,done)=>done({cancel:/^https?:/.test(req.url)}));
    const run=(fn,...args)=>win.webContents.executeJavaScript('('+fn.toString()+')(...'+JSON.stringify(args)+')',true);
    await win.loadURL('about:blank');const debug=win.webContents.debugger;debug.attach('1.3');await debug.sendCommand('Page.enable');
    await debug.sendCommand('Page.addScriptToEvaluateOnNewDocument',{source:'Object.defineProperty(window,"indexedDB",{value:undefined});'});
    await win.loadFile(path.join(__dirname,'..','lore.html'));await waitForWorkbench(run,'lore');
    assert.equal(await run(()=>TALibraryDB.database()==null),true);return {run,win};
  }
  try{
    const author=await start();await author.run(async()=>{
      const lib=TAStore.emptyLibrary();lib.worldBooks=[{id:0,name:'Legacy original',entries:[{id:0,comment:'Pier',content:'Local'}]}];
      await TAUI.commitLibrary(TAStore.verify(lib),[],true);TAUI.openAddress('lore.html#0');
      TAUI.state.replyReference={characterId:'',bookId:0,scope:'selected',entryIds:['0']};
      document.querySelector('[data-impact-open=entry]').click();
    });
    const writer=await start();
    for(const replace of [false,true]){
      await writer.run(async replace=>{const lib=TAUI.state.lib,book={...lib.worldBooks[0],name:replace?'Replacement':'Updated'};
        await TAUI.commitLibrary({...lib,worldBooks:[book]},[],false,null,{resetWorldEditors:replace});},replace);
      await poll(()=>author.run(()=>document.querySelector('[data-impact-refresh]')?.textContent===TAUI.t('impact.reload')),'foreign legacy edit');
      const loaded=new Promise(resolve=>author.win.webContents.once('did-finish-load',resolve));await author.run(()=>document.querySelector('[data-impact-refresh]').click());
      await loaded;await waitForWorkbench(author.run,'reloaded legacy library');
      if(replace)assert.deepEqual(await author.run(()=>[TAUI.state.route,location.hash,!!TAUI.state.replyReference,!!document.querySelector('[data-entry-impact]')]),['home','#/home',false,false]);
      else{
        await poll(()=>author.run(()=>!!document.querySelector('[data-entry-impact]')),'reopened legacy impact');
        assert.deepEqual(await author.run(()=>TAUI.state.replyReference),{characterId:'',bookId:0,scope:'selected',entryIds:[0]});
      }
    }
  }finally{for(const win of windows){if(win.webContents.debugger.isAttached())win.webContents.debugger.detach();win.destroy();}}
}

suite('entry-impact',async({open,run,wait,click,input,win})=>{
  await open('lore');
  await run(async()=>{
    TAI18n.save({lang:'en'});
    const lib=TAStore.emptyLibrary();
    const lamp={id:0,comment:'Lamp <A> & quay',keys:['lamp'],content:'The lamp is lit.',stUid:0};
    lib.worldBooks=[{id:0,name:'Quay',entries:[lamp,{id:7,comment:'Shoal',keys:['shoal'],content:'Avoid the shoal.',stUid:1},
      {id:9,comment:'Fog',keys:['fog'],content:'Visibility is reduced.',stUid:2}]},
      {id:'00',name:'Quay',entries:[{...lamp,comment:'Lamp B'}]}];
    lib.characters=[{id:0,name:'Same pilot',embeddedBookId:'0'},{id:'twin#%',name:'Same pilot',source:{embeddedBookId:0}},
      {id:'other',name:'Same pilot',embeddedBookId:'00',source:{embeddedBookId:0}}];
    lib.personas=[{id:0,name:'Visitor',profile:'guest',avatarKey:'visitor.png',worldBookId:'0',lorebook:'Quay'}];
    const reply=(id,bookId,entryIds)=>({id,name:'Harbor signals',workSource:{bookId,entryIds},replies:[]});
    lib.quickReplySets=[reply(0,'0',['0',7]),reply(1,0,[]),reply(2,'00',[0])];
    const scene=(id,bookId,expected)=>({id,bookId,name:'Night watch',dialogue:'The lamp is ready.',
      budget:160,scanDepth:2,recursion:false,expectations:expected?[{id:'0',name:'Lamp',active:true}]:[]});
    lib.dialogueTests=[scene(0,0,true),scene(1,'00',true),scene(2,0,false)];
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);
    TAUI.openAddress('lore.html#0');
  });
  const entry='[data-impact-open=entry]',bookButton='[data-impact-open=book]',close='[data-act=close]';
  const rows=scope=>run(key=>[...document.querySelectorAll('[data-impact-group="'+key+'"] [data-impact-target]')]
    .map(el=>[el.dataset.impactTarget,el.dataset.impactId]),scope);
  const target=(kind,id)=>'[data-impact-target="'+kind+'"][data-impact-id="'+id+'"]';
  const version=()=>run(()=>TALibraryDB.assertCurrent());
  const initialRevision=await version();

  await run(s=>document.querySelector(s).focus(),entry);await click(entry);
  assert.deepEqual(await rows('direct'),[['quickReplies','0'],['cases','0']]);
  assert.deepEqual(await rows('shared'),[['characters','0'],['characters','twin#%'],['personas','0']]);
  assert.ok(await run(()=>document.querySelector('.impact-scope small').textContent.includes('Lamp <A> & quay')));
  assert.deepEqual(await run(()=>[...document.querySelectorAll('[data-impact-target=characters]')].map(b=>b.textContent)),
    ['Same pilotLibrary ID 0','Same pilotLibrary ID twin#%']);
  await click('[data-dialogue-run-affected]');
  await wait(()=>document.querySelector('[data-dialogue-impact-report] [data-dialogue-case-result="0"]')?.dataset.verdict==='pass',
    'only the saved case with an explicit expectation runs');
  assert.equal(await run(()=>document.querySelectorAll('[data-dialogue-impact-report] [data-dialogue-case-result]').length),1);

  await run(()=>{
    const last=document.querySelector('[data-act=close]');last.focus();
    last.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true}));
  });
  assert.ok(await run(()=>document.activeElement.matches('[data-impact-target=quickReplies]')));
  await run(()=>document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true})));
  assert.ok(await run(s=>document.activeElement.matches(s) && !document.querySelector('[data-entry-impact]'),entry));
  assert.equal(await version(),initialRevision,'closing or running the preview writes no records');

  await click(entry);await click(target('characters','twin#%'));
  await wait(()=>document.querySelector('[data-work-page]')?.dataset.workId==='twin#%','exact same-name character work');
  await run(()=>TAUI.openAddress('lore.html#0'));await click(entry);await click(target('personas','0'));
  await wait(()=>TAUI.state.route==='personas' && TAUI.state.sel.persona===0 && !!document.querySelector('#persona-form'),'numeric player persona');
  await run(()=>TAUI.openAddress('lore.html#0'));await click(entry);await click(target('quickReplies','0'));
  await wait(()=>TAUI.state.sel.qr===0 && document.querySelector('[data-reply-source-entry]')?.value==='0' &&
    document.activeElement.matches('[data-unlink-reply-entry]'),'referenced reply and exact source selection');
  await run(()=>TAUI.openAddress(TAWorkPage.href('book',0)));await click(bookButton);
  assert.deepEqual(await rows('shared'),[['characters','0'],['characters','twin#%'],['personas','0'],['quickReplies','1'],['cases','2']]);
  await click('[data-impact-group=direct] details summary');
  await wait(()=>!!document.querySelector('[data-impact-entry="7"]'),'expanded referenced entry links');
  await click('[data-impact-entry="7"]');
  await wait(()=>TAUI.state.route==='lore' && TAUI.state.sel.book===0 && TAUI.state.sel.entry===7 &&
    document.activeElement.matches('#lore-editor [data-field=content]'),'specific entry in the specific book');
  await run(()=>TAUI.openAddress('lore.html#00'));await click(entry);
  assert.deepEqual(await rows('direct'),[['quickReplies','2'],['cases','1']]);
  assert.deepEqual(await rows('shared'),[['characters','other']]);await click(close);
  await run(()=>TAUI.openAddress(TAWorkPage.href('book',0)));await click(bookButton);await click(target('cases','0'));
  await wait(()=>document.querySelector('[data-dialogue-case]')?.value==='0' && document.querySelector('#lore-sample')?.value==='The lamp is ready.',
    'named case with ID zero opens its saved dialogue');
  await input('#lore-sample','Unsaved changes to the current case.');
  await click(bookButton);await click(target('cases','2'));await wait(()=>!!document.querySelector('[data-act=cancel]'),'case switch confirmation');
  await click('[data-act=cancel]');
  assert.equal(await run(()=>document.querySelector('#lore-sample').value),'Unsaved changes to the current case.');
  assert.equal(await run(()=>document.querySelector('[data-dialogue-case]').value),'0');
  await click(bookButton);await click(target('cases','2'));await wait(()=>!!document.querySelector('[data-act=switch]'),'request the switch again');
  await click('[data-act=switch]');
  await wait(()=>document.querySelector('[data-dialogue-case]')?.value==='2' && document.querySelector('#lore-sample')?.value==='The lamp is ready.',
    'explicitly accepting the switch selects the other case with the same title');
  assert.equal(await version(),initialRevision);

  win.setContentSize(420,760);
  for(const lang of ['zh','en','ja','ru','ko','th']){
    await run(lang=>{TAI18n.save({lang});TAUI.openAddress('lore.html#0');},lang);await click(entry);
    assert.ok(await run(()=>{
      const modal=document.querySelector('.impact-dialog'),panel=modal.querySelector('[data-entry-impact]');
      return modal.scrollWidth<=modal.clientWidth+2 && panel.scrollWidth<=panel.clientWidth+2 &&
        !/impact\.|dialogue\.|workPage\./.test(modal.textContent) && modal.querySelector('h3').textContent===TAUI.t('impact.open');
    }),'narrow localized panel in '+lang);await click(close);
  }
  win.setContentSize(1280,900);await run(()=>{TAI18n.save({lang:'en'});TAUI.openAddress('lore.html#0');});
  await click(entry);
  await run(async()=>{
    const lib=TAUI.state.lib,card={...lib.characters[1],embeddedBookId:'00'};
    await TAUI.commitLibrary({...lib,characters:lib.characters.map(row=>row.id===card.id?card:row)},[],false,null,{scopes:[['characters',card.id]]});
  });
  await wait(()=>!!document.querySelector('[data-impact-state=stale]'),'a same-window rebind marks the inspection stale');
  await click('[data-impact-refresh]');
  assert.deepEqual(await rows('shared'),[['characters','0'],['personas','0']]);await click(close);

  const writer=new BrowserWindow({show:false,webPreferences:{session:win.webContents.session,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
  const write=(fn)=>writer.webContents.executeJavaScript('('+fn.toString()+')()',true);
  try{
    await writer.loadFile(path.join(__dirname,'..','lore.html'));await waitForWorkbench(write,'lore');
    await run(()=>{
      TAUI.go('quick');
      for(const [attr,value] of [['ref-card','0'],['ref-world','0'],['ref-scope','selected']]){
        const el=document.querySelector('[data-'+attr+']');el.value=value;el.dispatchEvent(new Event('change',{bubbles:true}));
      }
    });
    await click('.reply-entry-choices input[value="0"]');await click('.reply-entry-choices input[value="9"]');
    await run(()=>TADialogueTestPanel.openCase(0,0));await input('#lore-sample','An unsaved test dialogue');
    assert.ok(await run(()=>TAContextPanel.hasUnsavedCases()));await click(entry);
    await write(async()=>{
      const lib=TAUI.state.lib,card={...lib.characters[0],embeddedBookId:'00'};
      const book={...lib.worldBooks[0],entries:lib.worldBooks[0].entries.filter(row=>row.id!==9)};
      await TAUI.commitLibrary({...lib,characters:lib.characters.map(row=>row.id===card.id?card:row),
        worldBooks:lib.worldBooks.map(row=>row.id===book.id?book:row)},[],false,null,{scopes:[['characters',card.id],['worldBooks',book.id]]});
    });
    await wait(()=>document.querySelector('[data-impact-refresh]')?.textContent===TAUI.t('impact.reload'),'a foreign rebind requires a new library read');
    await run(()=>{window.confirm=text=>{window.impactQuestion=text;return false;};});
    await click('[data-impact-refresh]');
    assert.ok(await run(()=>window.impactQuestion===TAUI.t('impact.discardCases') && !history.state?.quilvoriEntryImpact &&
      !!document.querySelector('[data-impact-state=stale]')),'canceling the reload keeps the stale preview');
    await click(close);
    assert.equal(await run(()=>document.querySelector('#lore-sample').value),'An unsaved test dialogue');
    await input('#lore-sample','The lamp is ready.');
    assert.equal(await run(()=>TAContextPanel.hasUnsavedCases()),false);
    await click(entry);await wait(()=>!!document.querySelector('[data-impact-state=stale]'),'reopened form still sees the foreign commit');
    const loaded=new Promise(resolve=>win.webContents.once('did-finish-load',resolve));await click('[data-impact-refresh]');await loaded;
    await wait(()=>!!document.querySelector('[data-entry-impact][data-impact-state=current]'),'reload automatically recalculates the original entry');
    assert.deepEqual(await rows('direct'),[['quickReplies','0'],['cases','0']]);
    assert.deepEqual(await rows('shared'),[['personas','0']]);
    assert.equal(await run(()=>history.state?.quilvoriEntryImpact),undefined);
    assert.deepEqual(await run(()=>TAUI.state.replyReference),{characterId:0,bookId:0,scope:'selected',entryIds:[0]},
      'currently selected Quick Reply sources survive the review reload and drop only entries removed in the other window');
    assert.equal(await version(),initialRevision+2,'only the two explicit rebindings wrote to the library');
    await write(async()=>{
      const incoming=structuredClone(TAUI.state.lib);incoming.worldBooks[0].name='Other library using ID zero';
      await TAUI.commitLibrary(incoming,[],false,null,{resetWorldEditors:true});
    });
    await wait(()=>document.querySelector('[data-impact-refresh]')?.textContent===TAUI.t('impact.reload'),'replacement marks the old preview stale');
    const reloaded=new Promise(resolve=>win.webContents.once('did-finish-load',resolve));await click('[data-impact-refresh]');await reloaded;
    await wait(()=>!!window.TAUI?.state.lib && TAUI.state.route==='home','a replacement opens its collection');
    assert.ok(await run(()=>!document.querySelector('[data-entry-impact]') && !TAUI.state.replyReference && !history.state?.quilvoriEntryImpact));
    assert.equal(await run(()=>TAStore.byId(TAUI.state.lib.worldBooks,0).name),'Other library using ID zero');
  }finally{writer.destroy();}
  await legacyReplyHandoff();
  console.log('Entry impact passed across exact book, entry and work IDs, linked destinations, local dialogue replay, six layouts, keyboard focus, reload cancellation and two-window changes.');
});
