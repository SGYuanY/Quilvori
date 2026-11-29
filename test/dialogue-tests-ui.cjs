'use strict';
const assert=require('node:assert/strict');
const suite=require('./desktop-fixture.cjs');

suite('dialogue-tests',async({open,run,wait,click,input,download,win})=>{
  await open('lore');
  await run(async()=>{
    TAI18n.save({lang:'en'});
    const lib=TAStore.emptyLibrary();
    lib.worldBooks=[{id:0,name:'North Quay',entries:[
      {id:0,comment:'Harbor rule',keys:['ferry'],content:'Wait at the quay.',order:25,stUid:0},
      {id:'market',comment:'Harbor rule',keys:['market'],content:'Go to the indoor market.',position:'at_depth',depth:2,stUid:1},
      {id:'clock',comment:'Clock tower',keys:['clock tower'],constant:true,content:'The bell rings at midnight.',stUid:2},
    ]},{id:'other',name:'North Quay',entries:[]}];
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);
    TAUI.openAddress('lore.html#0');
  });
  const select=(selector,value)=>run((s,v)=>{
    const el=document.querySelector(s);el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}));
  },selector,value);
  const show=async()=>{
    await run(()=>{document.querySelector('[data-context=trigger]').open=true;});
    await wait(()=>!!document.querySelector('[data-dialogue-case]'),'the dialogue case editor');
  };
  await show();
  await input('[data-dialogue-name]','Boarding after dark');
  await input('#lore-sample','I am waiting for the ferry.');
  await input('[data-dialogue-budget]','320');
  await input('[data-dialogue-depth]','3');
  await click('[data-dialogue-recursion]');
  await click('.dialogue-expect summary');
  await wait(()=>!!document.querySelector('[data-dialogue-expect="0"]'),'entry expectation controls');
  await select('[data-dialogue-expect="0"]','on');
  await select('[data-dialogue-expect="market"]','off');
  await click('[data-dialogue-save]');
  await wait(()=>TAUI.state.lib.dialogueTests.length===1 && !document.querySelector('#app').inert,'case stored');
  const caseId=await run(()=>TAUI.state.lib.dialogueTests[0].id);
  await click('[data-dialogue-run]');
  await wait(()=>!!document.querySelector('[data-verdict=pass]'),'the case passes against the original book');
  const exported=JSON.parse((await download('#export-book')).bytes);
  assert.doesNotMatch(JSON.stringify(exported),/Boarding after dark|I am waiting for the ferry/);
  await run(async()=>{
    const lib=TAUI.state.lib,original=lib.worldBooks[0];
    await TAHistory.save('worldBooks',original,'Before route changes');
    const book=structuredClone(original);
    book.entries[0].keys=['bridge'];book.entries[1].keys=['ferry'];
    await TAUI.commitLibrary({...lib,worldBooks:[book,lib.worldBooks[1]]},[],false,null,{scopes:[['worldBooks',book.id]]});
  });
  await open('lore');await show();await select('[data-dialogue-case]',caseId);
  assert.deepEqual(await run(()=>[document.querySelector('#lore-sample').value,document.querySelector('[data-dialogue-budget]').value,
    document.querySelector('[data-dialogue-depth]').value,document.querySelector('[data-dialogue-recursion]').checked]),['I am waiting for the ferry.','320','3',true]);
  await wait(()=>[...document.querySelector('[data-dialogue-source]').options].some(o=>o.text.includes('Before route changes')),'saved snapshot source');
  const snapshot=await run(()=>[...document.querySelector('[data-dialogue-source]').options].find(o=>o.text.includes('Before route changes')).value);
  await select('[data-dialogue-source]',snapshot);await click('[data-dialogue-run-all]');
  await wait(()=>!!document.querySelector('[data-verdict=fail] [data-dialogue-status=pass]'),'snapshot passes while current fails');
  const report=await run(()=>document.querySelector('[data-dialogue-report]').textContent);
  assert.match(report,/Missed trigger/);assert.match(report,/Unexpected trigger/);
  assert.match(report,/Harbor rule \(#0\)/);assert.match(report,/Harbor rule \(#market\)/);
  assert.match(report,/Estimated change in tokens/);
  // The form can be rebuilt before its asynchronous snapshot menu has read
  // IndexedDB. Even an immediate click must still test the selected snapshot.
  await run(()=>{
    const inventory=TAHistory.inventory,gate=new Promise(res=>{window.releaseSnapshotMenu=res;});
    TAHistory.inventory=async(...args)=>{await gate;return inventory(...args);};
    window.finishMenu=()=>{TAHistory.inventory=inventory;window.releaseSnapshotMenu();};
  });
  await select('#lore-editor [data-field=position]','at_depth');
  await show();
  assert.equal(await run(()=>document.querySelector('[data-dialogue-source]').value),snapshot);
  await click('[data-dialogue-run]');
  await wait(()=>document.querySelectorAll('[data-dialogue-report] [data-dialogue-status]').length===2,'rerender retained the selected snapshot while its menu was loading');
  assert.match(await run(()=>document.querySelector('[data-dialogue-report]').textContent),/Before route changes/);
  await run(()=>window.finishMenu());
  await wait(()=>document.querySelector('[data-dialogue-source]').selectedOptions[0]?.text.includes('Before route changes'),'the restored menu selects the original snapshot');
  await input('#lore-sample','A different unsaved scene.');
  await input('[data-dialogue-name]','An unfinished new name');
  assert.equal(await run(()=>document.querySelector('[data-dialogue-report]').childElementCount),0,'editing invalidates prior results');
  await click('[data-context=health] > summary');
  await wait(()=>[...document.querySelectorAll('[data-context=health] button')].some(el=>el.textContent===TAUI.t('采用所选主关键词')),'keyword suggestion');
  await run(()=>[...document.querySelectorAll('[data-context=health] button')].find(el=>el.textContent===TAUI.t('采用所选主关键词')).click());
  await wait(()=>TAUI.state.lib.worldBooks[0].entries[2].constant===false && !!document.querySelector('[data-dialogue-case]'),'health tool replaced the manuscript');
  assert.deepEqual(await run(()=>[document.querySelector('[data-dialogue-case]').value,document.querySelector('[data-dialogue-name]').value,
    document.querySelector('#lore-sample').value,document.querySelector('[data-dialogue-budget]').value]),[caseId,'An unfinished new name','A different unsaved scene.','320']);
  await select('[data-dialogue-case]','');
  await click('#modal-root [data-act=cancel]');
  assert.equal(await run(()=>document.querySelector('#lore-sample').value),'A different unsaved scene.');
  await select('[data-dialogue-case]','');
  await click('#modal-root [data-act=switch]');
  await wait(()=>document.querySelector('#lore-sample').value==='','cleared new case');
  await input('[data-dialogue-name]','Second scene');await input('#lore-sample','We crossed the bridge.');
  await click('[data-dialogue-save]');await wait(()=>TAUI.state.lib.dialogueTests.length===2,'second case saved');
  await click('[data-dialogue-run-all]');await wait(()=>document.querySelectorAll('[data-dialogue-case-result]').length===2,'all saved cases');
  await run(()=>TAUI.openAddress('lore.html#other'));await show();
  assert.equal(await run(()=>document.querySelector('[data-dialogue-case]').options.length),1,'same-name book has its own cases');
  assert.equal(await run(()=>document.querySelector('[data-dialogue-source]').value),'','same-name book starts with its own comparison choice');
  await run(()=>TAUI.openAddress('lore.html#0'));await show();
  assert.equal(await run(()=>document.querySelector('[data-dialogue-source]').value),snapshot);
  await click('[data-dialogue-run-all]');
  await wait(()=>!!document.querySelector('[data-dialogue-report] [data-verdict]'),'comparison reopened after switching books');
  await run(async()=>{
    const inventory=await TAHistory.inventory('worldBooks',0);
    await TAHistory.clean(TAHistory.cleanupPlan(inventory,inventory.limit,true));
  });
  await wait(()=>document.querySelector('[data-dialogue-report] [role=alert]')?.textContent===TAUI.t('dialogue.sourceGone'),'pruning also invalidates an already displayed comparison');
  await click('[data-dialogue-run]');
  await wait(()=>document.querySelector('[data-dialogue-source]').selectedOptions[0]?.text===TAUI.t('dialogue.sourceGone'),'the missing snapshot remains selected and cannot fall back to the manuscript');
  assert.equal(await run(()=>document.querySelector('[data-dialogue-source]').value),snapshot);
  assert.equal(await run(()=>!!document.querySelector('[data-dialogue-report] [data-verdict]')),false);
  await select('[data-dialogue-source]','');
  win.setContentSize(420,800);
  for(const lang of ['zh','en','ja','ru','ko','th']){
    await run(lang=>{TAI18n.save({lang});TAI18n.apply();TAUI.renderStage();},lang);
    await show();
    assert.equal(await run(()=>{const bar=document.querySelector('.dialogue-case-head');
      return document.querySelector('[data-dialogue-run]').textContent===TAUI.t('dialogue.run') &&
        !document.querySelector('[data-context=trigger]').textContent.includes('dialogue.') && bar.scrollWidth<=bar.clientWidth+2;
    }),true,lang+' localized controls fit at a narrow width');
  }
  await run(async()=>{
    const lib=TAStore.emptyLibrary();lib.worldBooks=[{id:0,name:'Different library',entries:[]}];
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);TAUI.openAddress('lore.html#0');
  });
  await show();
  assert.deepEqual(await run(()=>[document.querySelector('#lore-sample').value,document.querySelector('[data-dialogue-name]').value]),['','']);
  console.log('Saved dialogue cases, restart, expectations, snapshot comparison, batch runs, export privacy, identity and six-language controls passed.');
});
