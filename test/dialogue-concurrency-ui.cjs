'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {BrowserWindow}=require('electron');
const suite=require('./desktop-fixture.cjs');
const {poll,waitForWorkbench}=require('./desktop-readiness.cjs');

function renderer(window){
  return async(fn,...args)=>{
    const code='(async()=>{try{return {value:await ('+fn.toString()+')(...'+JSON.stringify(args)+')}}catch(error){return {error:error.stack}}})()';
    const reply=await window.webContents.executeJavaScript(code,true);
    if(reply.error)throw Error(reply.error);
    return reply.value;
  };
}
async function loadRestricted(window,page,disabled){
  await window.loadURL('about:blank');
  const debug=window.webContents.debugger;debug.attach('1.3');
  try{
    await debug.sendCommand('Page.enable');
    await debug.sendCommand('Page.addScriptToEvaluateOnNewDocument',{
      source:'for(const key of '+JSON.stringify(disabled)+')Object.defineProperty(window,key,{value:undefined,configurable:true});',
    });
    await window.loadFile(path.join(__dirname,'..',page+'.html'));
  }finally{debug.detach();}
  await waitForWorkbench(renderer(window),page);
}
async function legacyReports(){
  const options={show:false,webPreferences:{partition:'qa-dialogue-legacy',contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}};
  const reader=new BrowserWindow(options),writer=new BrowserWindow(options),read=renderer(reader),write=renderer(writer);
  try{
    await loadRestricted(reader,'lore',['indexedDB']);
    await read(async()=>{
      const lib=TAStore.emptyLibrary();
      lib.worldBooks=[{id:0,name:'Harbor',entries:[{id:0,comment:'Lamp',keys:['lamp'],content:'The lamp is lit.'}]}];
      lib.dialogueTests=[{id:0,bookId:0,name:'At the lamp',dialogue:'Find the lamp.',scanDepth:1,budget:120,recursion:false,expectations:[{id:0,name:'Lamp',active:true}]}];
      await TAUI.commitLibrary(TAStore.verify(lib));TAUI.openAddress('lore.html#0');
      document.querySelector('[data-context=trigger]').open=true;
    });
    await poll(()=>read(()=>!!document.querySelector('[data-dialogue-case]')),'legacy test editor');
    await read(()=>{const pick=document.querySelector('[data-dialogue-case]');pick.value='0';pick.dispatchEvent(new Event('change'));document.querySelector('[data-dialogue-run]').click();});
    await poll(()=>read(()=>!!document.querySelector('[data-dialogue-published=current] [data-verdict=pass]')),'legacy saved case');
    await read(async()=>{
      const lib=TAUI.state.lib;await TAUI.commitLibrary({...lib,settings:{...lib.settings,backupNote:'Local legacy write'}});
    });
    await poll(()=>read(()=>!!document.querySelector('[data-dialogue-published=earlier] [data-verdict=pass]')),'legacy writes label the local historical result');
    await loadRestricted(writer,'lore',['indexedDB','BroadcastChannel']);
    await write(async()=>{
      const lib=TAUI.state.lib,book=structuredClone(lib.worldBooks[0]);book.entries[0].keys=['bell'];
      await TAUI.commitLibrary({...lib,worldBooks:[book]});
    });
    await poll(()=>read(()=>document.querySelector('[data-dialogue-report] [role=alert]')?.textContent===TAUI.t('dialogue.reportStale')),
      'separate legacy windows detect actual localStorage changes');
    assert.equal(await read(async()=>{
      const get=Storage.prototype.getItem;
      Storage.prototype.getItem=function(key){if(key===TAStore.KEY)throw new DOMException('Denied','SecurityError');return get.call(this,key);};
      try{await TALibraryDB.assertCurrent();}catch(error){return error.message;}finally{Storage.prototype.getItem=get;}
    }),'无法读取原始存档','an inaccessible legacy save yields an actionable error');
  }finally{reader.destroy();writer.destroy();}
}

suite('dialogue-concurrency',async({open,run,wait,click,win})=>{
  await open('lore');
  await run(async()=>{
    const lib=TAStore.emptyLibrary();
    const card={id:0,name:'Ferryman'},book={id:0,name:'Quay',entries:[{id:0,comment:'Crossing',keys:['ferry'],content:'Ferries depart.'}]};
    lib.characters=[card];lib.worldBooks=[book];
    lib.dialogueTests=[{id:0,name:'Ferry scene',bookId:0,dialogue:'Which ferry?',budget:512,scanDepth:3,recursion:false,
      expectations:[{id:0,name:'Crossing',active:true}]}];
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);
    const request={...TAPairReview.manuscripts(card,book,null),intent:'revise',instruction:'Clarify this line.',language:'en'};
    const result=TAPairReview.validate({summary:'Clarify the ferry schedule.',suggestions:[{title:'Name the pier',advice:'Give the starting point.',
      sources:[{target:'entry',id:0,field:'content',quote:'Ferries depart'}],
      changes:[{target:'entry',id:0,field:'content',value:'Ferries depart from North Pier.'}]}]},request);
    const plan=TAPairReview.proposal(lib,request,result,TAStore.uid);
    sessionStorage.setItem('realmweave-studio.v2',JSON.stringify({mode:'pair',cardId:0,bookId:0,
      pairSelection:{cardId:0,bookId:0,entries:null,note:'',manualBook:false},plans:[plan]}));
  });
  await open('lore');
  async function selectCase(){
    await run(()=>{document.querySelector('[data-context=trigger]').open=true;});
    await wait(()=>!!document.querySelector('[data-dialogue-case]'),'case editor');
    await run(()=>{const select=document.querySelector('[data-dialogue-case]');select.value='0';select.dispatchEvent(new Event('change',{bubbles:true}));});
  }
  await selectCase();
  await run(()=>{
    const original=TAStore.save,gate=new Promise(resolve=>{window.releaseImpactSave=resolve;});
    TAStore.save=async(...args)=>{await gate;TAStore.save=original;return original(...args);};
    TAUI.state.lib.worldBooks[0].entries[0].keys=['bridge'];TAUI.markDirty('worldBooks',0);
    document.querySelector('[data-impact-open=entry]').click();
  });
  await wait(()=>!!document.querySelector('[data-impact-state=saving]') && TAUI.state.save==='saving','opening waits for the debounce and outstanding write');
  assert.deepEqual(await run(async()=>(await TALibraryDB.readCommittedLibrary()).library.worldBooks[0].entries[0].keys),['ferry']);
  await click('[data-dialogue-run-affected]');
  assert.equal(await run(()=>document.querySelector('[data-dialogue-impact-report] [data-verdict]')),null);
  await run(()=>window.releaseImpactSave());
  await wait(()=>!!document.querySelector('[data-impact-state=current] [data-dialogue-run-affected]'),'impact ready on the saved manuscript');
  await wait(()=>!!document.querySelector('[data-dialogue-impact-report][data-dialogue-published=current] [data-verdict=fail]'),'immediate impact run uses the committed trigger');
  assert.ok(await run(async()=>{const read=await TALibraryDB.readCommittedLibrary();
    return read.library.worldBooks[0].entries[0].keys[0]==='bridge' && document.querySelector('[data-dialogue-impact-report]').textContent.includes(TAUI.t('dialogue.libraryVersion',{revision:read.revision}));}));
  await run(()=>{
    const original=TAStore.save,gate=new Promise(resolve=>{window.releaseRecalculation=resolve;});
    TAStore.save=async(...args)=>{await gate;TAStore.save=original;return original(...args);};
    TAUI.state.lib.worldBooks[0].entries[0].keys=['ferry'];TAUI.markDirty('worldBooks',0);window.dispatchEvent(new Event('focus'));
  });
  await wait(()=>!!document.querySelector('[data-impact-state=stale]'),'an in-memory edit invalidates the previous impact preview');
  await click('[data-impact-refresh]');await wait(()=>!!document.querySelector('[data-impact-state=saving]'),'recalculation waits for its own pending write');
  await run(()=>window.releaseRecalculation());
  await wait(()=>!!document.querySelector('[data-impact-state=current] [data-dialogue-run-affected]'),'recalculation stays current after saving');
  await click('[data-dialogue-run-affected]');await wait(()=>!!document.querySelector('[data-dialogue-impact-report] [data-verdict=pass]'),'recalculation uses the new revision');
  await click('[data-act=close]');
  await run(()=>{
    const original=TAStore.save;window.restoreCaseSave=()=>{TAStore.save=original;};
    TAStore.save=async()=>{throw new Error('Fixture save failure');};
    TAUI.state.lib.worldBooks[0].description='Pending local description';TAUI.markDirty('worldBooks',0);
    document.querySelector('[data-dialogue-run]').click();
  });
  await wait(()=>document.querySelector('[data-dialogue-report] [role=alert]')?.textContent===TAUI.t('dialogue.saveFirst') &&
    !document.querySelector('[data-dialogue-report] [data-verdict]'),'ordinary case reports cannot publish a failed save');
  await click('[data-impact-open=entry]');
  await wait(()=>document.querySelector('[data-impact-state=stale] [role=alert]')?.textContent===TAUI.t('dialogue.saveFirst') &&
    !document.querySelector('[data-dialogue-run-affected]'),'impact exposes a retry after a failed save');
  await click('[data-act=close]');await click('[data-nav=studio]');
  await click('[data-dialogue-proposal="0"] summary');
  await wait(()=>document.querySelector('[data-dialogue-proposal] [role=alert]')?.textContent===TAUI.t('dialogue.saveFirst') &&
    !document.querySelector('[data-dialogue-proposal] [data-verdict]'),'proposal comparisons cannot publish a failed save');
  assert.ok(await run(async()=>{const read=await TALibraryDB.readCommittedLibrary();return read.library.worldBooks[0].description!=='Pending local description';}));
  await run(async()=>{window.restoreCaseSave();if(!await TAUI.flush())throw Error('Fixture retry failed');TAUI.openAddress('lore.html#0');});
  await selectCase();
  assert.equal(await run(async()=>{
    const item=TAUI.state.lib.worldBooks[0];
    item.description='This tab has a queued save.';TAUI.markDirty('worldBooks',0);
    const saving=TAUI.flush();
    await TALibraryDB.assertCurrent();
    return saving;
  }),true,'a check waits for this window’s own save');
  await wait(()=>[...document.querySelector('[data-dialogue-source]').options].some(option=>option.value.startsWith('plan:')),'pending AI comparison choice');
  const planId=await run(()=>{
    const select=document.querySelector('[data-dialogue-source]');
    select.value=[...select.options].find(option=>option.value.startsWith('plan:')).value;
    select.dispatchEvent(new Event('change',{bubbles:true}));TAUI.renderStage();
    return select.value;
  });
  await wait(id=>document.querySelector('[data-dialogue-source]')?.value===id,'AI comparison selection survives a stage rebuild',planId);
  await click('[data-dialogue-run]');
  await wait(()=>document.querySelectorAll('[data-dialogue-report] [data-dialogue-status=pass]').length===2,'AI comparison still tests both manuscript versions');
  await run(()=>{
    const pick=document.querySelector('[data-dialogue-source]');pick.value='';pick.dispatchEvent(new Event('change',{bubbles:true}));
  });
  await click('[data-dialogue-run]');
  await wait(()=>!!document.querySelector('[data-dialogue-report] [data-verdict=pass]'),'original case passes');
  await run(async()=>{
    const lib=TAUI.state.lib;
    await TAUI.commitLibrary({...lib,settings:{...lib.settings,backupNote:'Another local edit'}},[],false,null,{scopes:[['settings']]});
  });
  await wait(()=>!!document.querySelector('[data-dialogue-published=earlier] [data-verdict=pass]'),'a local save labels earlier results and keeps them readable');
  await click('[data-dialogue-run]');
  await wait(()=>!!document.querySelector('[data-dialogue-published=current] [data-verdict=pass]'),'a report can run immediately on this window’s current revision');
  await run(()=>{
    const guard=TALibraryDB.assertCurrent;let calls=0;
    TALibraryDB.assertCurrent=async(...args)=>{
      if(++calls===2){
        TALibraryDB.assertCurrent=guard;
        await new Promise(resolve=>{window.releaseLocalRun=resolve;});
      }
      return guard(...args);
    };
  });
  const replaceLocalBook=keys=>run(async keys=>{
    const lib=TAUI.state.lib,book=structuredClone(lib.worldBooks[0]);
    book.entries[0].keys=keys;
    await TAUI.commitLibrary({...lib,worldBooks:[book]},[],false,null,{scopes:[['worldBooks',book.id]]});
  },keys);
  await click('[data-dialogue-run]');
  await wait(()=>typeof window.releaseLocalRun==='function','local revision comparison just before publication');
  await replaceLocalBook(['bridge']);await run(()=>window.releaseLocalRun());
  await wait(()=>document.querySelector('[data-dialogue-report] [role=alert]')?.textContent===TAUI.t('dialogue.changedDuringTest') &&
    !document.querySelector('[data-dialogue-report] [data-verdict]'),'old results cannot be stamped with a newer revision saved in the same window');
  async function retryAfterRebinding(){
    // A background replacement leaves the old field handlers mounted until
    // the next interaction. Exercise the editor's real click-to-refresh guard.
    await run(()=>{window.priorTestButton=document.querySelector('[data-dialogue-run]');});
    await click('[data-dialogue-run]');
    await wait(()=>!window.priorTestButton.isConnected && !!document.querySelector('[data-dialogue-run]'),'the old editor refreshed on the first click');
    await click('[data-dialogue-run]');
  }
  await retryAfterRebinding();
  await wait(()=>!!document.querySelector('[data-dialogue-published=current] [data-verdict=fail]'),'the revised book is used on retry');
  await replaceLocalBook(['ferry']);await retryAfterRebinding();
  await wait(()=>!!document.querySelector('[data-dialogue-published=current] [data-verdict=pass]'),'the original keyword matches again');

  const writer=new BrowserWindow({show:false,webPreferences:{session:win.webContents.session,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
  const other=renderer(writer);
  try{
    // Different entry pages share the same IndexedDB and revision notifications.
    await loadRestricted(writer,'backup',['BroadcastChannel']);
    assert.equal(await other(()=>typeof BroadcastChannel),'undefined');
    const updateKeys=keys=>other(async keys=>{
      const book=TAUI.state.lib.worldBooks[0];
      book.entries[0].keys=keys;TAUI.markDirty('worldBooks',book.id);
      return TAUI.flush();
    },keys);
    await other(()=>TAHistory.save('worldBooks',TAUI.state.lib.worldBooks[0],'Another snapshot'));
    assert.equal(await run(()=>document.querySelector('[data-dialogue-report] [data-verdict]')?.dataset.verdict),'pass','adding history leaves the current manuscript report valid');
    assert.equal(await updateKeys(['bridge']),true);
    await wait(()=>document.querySelector('[data-dialogue-report] [role=alert]')?.textContent===TAUI.t('dialogue.reportStale') &&
      !document.querySelector('[data-dialogue-report] [data-verdict]'),'a completed world report expires without rerunning or refocusing the reader');
    await open('studio');
    await click('[data-dialogue-proposal="0"] summary');
    await wait(()=>!!document.querySelector('[data-dialogue-proposal] [data-verdict=fail]'),'current proposal tested in the new library revision');
    // A client that predates change notifications may still write to this
    // library. A resumed page compares the stored revision with IndexedDB.
    await other(()=>{const set=Storage.prototype.setItem;
      Storage.prototype.setItem=function(key,value){if(key!=='quilvori-library-changed')return set.call(this,key,value);};
      window.restoreNotifications=()=>{Storage.prototype.setItem=set;};
    });
    assert.equal(await other(async()=>{
      const previous=TAUI.state.lib;
      const book=structuredClone(previous.worldBooks[0]);book.entries[0].keys=['ferry'];
      await TAUI.commitLibrary({...previous,worldBooks:[book]});
      return TAUI.state.save==='saved';
    }),true);
    await run(()=>window.dispatchEvent(new Event('focus')));
    await wait(()=>document.querySelector('[data-dialogue-proposal] [role=alert]')?.textContent===TAUI.t('dialogue.reportStale') &&
      !document.querySelector('[data-dialogue-proposal] [data-verdict]'),'a completed AI report detects a missed notification on focus');
    await other(()=>window.restoreNotifications());
    await open('lore');await selectCase();
    // Give the other window a turn after evaluation but before publication.
    // Both revision checks still read the actual shared IndexedDB.
    await run(()=>{
      const check=TALibraryDB.assertCurrent;
      let calls=0;
      TALibraryDB.assertCurrent=async(...args)=>{
        if(++calls===2){
          const revision=await check(...args);
          TALibraryDB.assertCurrent=check;
          await new Promise(resolve=>{window.resumeReport=resolve;});
          return revision;
        }
        return check(...args);
      };
    });
    await click('[data-dialogue-run]');
    await wait(()=>typeof window.resumeReport==='function','publication guard after the calculation');
    assert.equal(await updateKeys(['bridge']),true);
    await wait(()=>!!document.querySelector('[data-dialogue-report] [role=alert]'),'a notification during the last read invalidates the pending result');
    await run(()=>window.resumeReport());
    await wait(()=>!!document.querySelector('[data-dialogue-report]:not([aria-busy]) [role=alert]') && !document.querySelector('[data-dialogue-report] [data-verdict]'),
      'an outdated run cannot publish its old pass');
    assert.equal(await run(async()=>{try{await TALibraryDB.assertCurrent();return null;}catch(error){return error.code;}}),'library-revision');
    await click('[data-dialogue-run]');
    await wait(()=>!!document.querySelector('[data-dialogue-report] [role=alert]') && !document.querySelector('[data-dialogue-report] [data-verdict]'),
      're-running a stale world editor does not show a pass');
    await click('[data-nav=studio]');
    await wait(()=>!!document.querySelector('[data-dialogue-proposal="0"] summary'),'original joint proposal still available');
    await click('[data-dialogue-proposal="0"] summary');
    await wait(()=>!!document.querySelector('[data-dialogue-proposal] [role=alert]') && !document.querySelector('[data-dialogue-proposal] [data-verdict]'),
      'the pre-adoption report also rejects the stale manuscript');
    await open('lore');await selectCase();
    await other(()=>{TAUI.openAddress('lore.html#0');document.querySelector('[data-context=trigger]').open=true;});
    await poll(()=>other(()=>!!document.querySelector('[data-dialogue-case]')),'the storage-only reader');
    await other(()=>{const pick=document.querySelector('[data-dialogue-case]');pick.value='0';pick.dispatchEvent(new Event('change'));document.querySelector('[data-dialogue-run]').click();});
    await poll(()=>other(()=>!!document.querySelector('[data-dialogue-published=current] [data-verdict=fail]')),'completed result in the storage-only reader');
    await run(async()=>{
      const lib=TAUI.state.lib,book=structuredClone(lib.worldBooks[0]);
      book.entries[0].content='A different passage at the pier.';
      await TAUI.commitLibrary({...lib,worldBooks:[book]},[],false,null,{scopes:[['worldBooks',0]]});
    });
    await poll(()=>other(()=>document.querySelector('[data-dialogue-report] [role=alert]')?.textContent===TAUI.t('dialogue.reportStale')),
      'a BroadcastChannel-capable writer notifies a storage-only reader');
  }finally{writer.destroy();}
  await open('lore');await selectCase();
  await click('[data-dialogue-run]');
  await wait(()=>!!document.querySelector('[data-dialogue-report] [data-verdict=fail]'),'the reopened book shows the actual missed trigger');
  await wait(id=>[...document.querySelector('[data-dialogue-source]').options].some(o=>o.value===id),'AI target still available for selection',planId);
  await run(id=>{
    const pick=document.querySelector('[data-dialogue-source]');pick.value=id;pick.dispatchEvent(new Event('change',{bubbles:true}));
  },planId);
  await click('[data-nav=studio]');await click('[data-discard]');
  await wait(()=>!document.querySelector('[data-plan]'),'author discarded the AI revision');
  await click('[data-nav=lore]');
  await wait(id=>document.querySelector('[data-dialogue-source]')?.value===id,'the discarded AI target remains identifiable',planId);
  await click('[data-dialogue-run]');
  await wait(()=>document.querySelector('[data-dialogue-report] [role=alert]')?.textContent===TAUI.t('dialogue.sourceGone'),
    'the discarded proposal cannot silently run the current manuscript');
  await legacyReports();
  console.log('World and AI reports preserve comparison versions and detect writes before, during and after testing in IndexedDB and legacy storage.');
});
