'use strict';
const assert=require('node:assert/strict');
const suite=require('./desktop-fixture.cjs');

suite('linked-review',async({open,run,wait,click,input,win})=>{
  await open('lore');
  await run(async()=>{
    TAI18n.save({lang:'en'});
    const lib=TAStore.emptyLibrary();
    lib.worldBooks=[{id:0,name:'Harbor',description:'PRIVATE book notes',entries:[
      {id:0,stUid:0,comment:'Crossings',content:'The ferry sails at noon.',keys:['ferry']},
      {id:9,comment:'PRIVATE entry',content:'PRIVATE different setting',keys:[]},
    ]}];
    lib.characters=[{id:0,name:'Captain',embeddedBookId:'0',description:'The ferry sails at noon. PRIVATE afterword.',
        alternate_greetings:['Stay ashore.','Private introduction.\r\nThe ferry leaves at noon.']},
      {id:'mate',name:'Captain',source:{embeddedBookId:0},scenario:'She arrives at noon.'},
      {id:'guest',name:'PRIVATE disconnected card',embeddedBookId:'different',source:{embeddedBookId:0},scenario:'PRIVATE ferry scene.'}];
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);
    await TAHistory.save('worldBooks',TAUI.state.lib.worldBooks[0],'Before the timetable change');
    await NIJANModel.ready;
    NIJANModel.save({baseUrl:'https://linked.example.invalid/v1',model:'fixture',key:'fixture-only',protocol:'chat'});
    await NIJANModel.flushCredentials();
    window.requests=[];
    window.fetch=async(url,options)=>{
      if(url!=='https://linked.example.invalid/v1/chat/completions')throw Error('Unexpected endpoint');
      const context=JSON.parse(JSON.parse(options.body).messages.at(-1).content);
      requests.push(context);
      if(window.hold)await new Promise(resolve=>{window.release=resolve;});
      const result={items:context.passages.map(p=>({passage:p.number,source:'current',entryQuote:'at midnight',
        quote:'at noon',replacement:'at midnight',advice:'Align the crossing time.'})).concat([
          {passage:99,source:'current',entryQuote:'at midnight',quote:'Wrong',advice:'Unverified suggestion'},
        ])};
      return new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content:JSON.stringify(result)}}]}),{headers:{'content-type':'application/json'}});
    };
    TAUI.openAddress(TASearch.href({kind:'entry',id:0,parentId:0,field:'content'}));
  });
  await input('#lore-editor [data-field=content]','The ferry sails at midnight.');
  const openReview=async()=>{await click('[data-linked-open]');await wait(()=>!!document.querySelector('[data-linked-run]'),'linked review mounted');};
  const close=()=>click('#modal-root [data-act=close]');
  const select=(selector,value)=>run((selector,value)=>{const el=document.querySelector(selector);el.value=value;el.dispatchEvent(new Event('change',{bubbles:true}));},selector,value);
  await openReview();
  assert.equal(await run(()=>document.querySelector('[data-linked-baseline]').value),'last');
  assert.deepEqual(await run(()=>[...document.querySelectorAll('[data-linked-card]')].map(i=>i.dataset.linkedCard)),['0','mate']);
  assert.equal(await run(()=>document.querySelectorAll('[data-linked-passage]:checked').length),3);
  const seq=await run(()=>[...document.querySelector('[data-linked-baseline]').options].find(o=>o.text.includes('Before the timetable change')).value);
  await select('[data-linked-baseline]',seq);
  await wait(seq=>document.querySelector('[data-linked-baseline]')?.value===String(seq) && !document.querySelector('[data-linked-run]').disabled,'snapshot selected',seq);
  await click('[data-linked-card="mate"]');
  await wait(()=>document.querySelectorAll('[data-linked-passage]:checked').length===2,'card scope changed');
  await click('[data-linked-keep]');
  await wait(()=>document.querySelector('[data-linked-passage]')?.disabled && document.querySelectorAll('[data-linked-passage]:checked').length===1,'intentional passage excluded');
  await close();await openReview();
  assert.ok(await run(()=>document.querySelector('[data-linked-passage]').disabled));
  await click('[data-linked-keep]');
  await wait(()=>!document.querySelector('[data-linked-passage]').disabled,'decision reversible');
  await click('[data-linked-passage]');
  await run(()=>{window.hold=true;});
  await click('[data-linked-run]');await wait(()=>typeof window.release==='function','scoped HTTP request');
  await close();await click('[data-nav=quick]');
  await run(()=>{
    // Hold the final IndexedDB check so the panel is reopened after the model responds but before its edits are safe to offer.
    const assertCurrent=TALibraryDB.assertCurrent;
    TALibraryDB.assertCurrent=async snapshot=>{
      TALibraryDB.assertCurrent=assertCurrent;
      await new Promise(resolve=>{window.finishSourceCheck=resolve;});
      return assertCurrent(snapshot);
    };
    window.hold=false;window.release();
  });
  await wait(()=>typeof window.finishSourceCheck==='function' && NIJANModel.history().at(-1)?.result?.items?.length===2,'model receipt before source verification');
  await run(()=>TAUI.openAddress(TASearch.href({kind:'entry',id:0,parentId:0,field:'content'})));
  await openReview();
  assert.ok(await run(()=>!!document.querySelector('[data-linked-stop]') && !document.querySelector('[data-linked-edit]')),'edits stay unavailable while the saved source is being checked');
  await run(()=>window.finishSourceCheck());
  await wait(()=>!document.querySelector('[data-linked-stop]'),'review finished checking the saved source');
  assert.equal(await run(()=>requests.length),1);
  assert.deepEqual(await run(()=>requests[0].passages.map(p=>p.text)),['The ferry sails at noon.','The ferry leaves at noon.']);
  assert.doesNotMatch(await run(()=>JSON.stringify(requests)),/PRIVATE|Private introduction|She arrives|Stay ashore|fixture-only/);
  assert.equal(await run(()=>document.querySelectorAll('[data-linked-edit]').length),2);
  assert.ok(await run(()=>document.querySelector('[data-linked-results]').textContent.includes(TAUI.t('linked.omitted',{count:1}))));
  await click('[data-linked-edit="1"]');await click('[data-linked-apply]');
  await wait(()=>TAUI.state.lib.characters[0].description==='The ferry sails at midnight. PRIVATE afterword.','selective adoption');
  assert.equal(await run(()=>TAUI.state.lib.characters[0].alternate_greetings[1]),'Private introduction.\r\nThe ferry leaves at noon.');
  assert.equal(await run(async()=>(await TAHistory.list('characters',0)).length),1);
  await click('[data-linked-edit="2"]');await click('[data-linked-apply]');
  await wait(()=>TAUI.state.lib.characters[0].alternate_greetings[1]==='Private introduction.\r\nThe ferry leaves at midnight.','independent remaining adoption');
  await click('[data-linked-undo]');
  await wait(()=>TAUI.state.lib.characters[0].alternate_greetings[1]==='Private introduction.\r\nThe ferry leaves at noon.','undo last accepted change');
  assert.equal(await run(()=>TAUI.state.lib.characters[0].description),'The ferry sails at midnight. PRIVATE afterword.');
  await run(()=>{
    const row=[...document.querySelectorAll('[data-linked-review] article')].find(el=>el.querySelector('blockquote')?.textContent==='The ferry leaves at noon.');
    row.querySelector('[data-linked-locate]').click();
  });
  await wait(()=>TAUI.state.route==='characters' && document.activeElement?.dataset.greet==='1','deep-linked greeting and selected range');
  assert.equal(await run(()=>document.activeElement.value.slice(document.activeElement.selectionStart,document.activeElement.selectionEnd).toLowerCase()),'ferry');

  await run(()=>TAUI.openAddress(TASearch.href({kind:'entry',id:0,parentId:0,field:'content'})));
  await openReview();await select('[data-linked-scope]','all');
  assert.ok(await run(()=>document.querySelector('[data-linked-review]').textContent.includes('PRIVATE afterword.')));
  const retained=await run(()=>Object.keys(TAUI.state.lib.settings.linkedReviewExceptions || {}).length);
  assert.equal(retained,0);
  await click('[data-linked-keep]');
  await wait(()=>Object.keys(TAUI.state.lib.settings.linkedReviewExceptions || {}).length===1,'intentional decision saved in the library');
  assert.doesNotMatch(await run(()=>JSON.stringify(TAUI.state.lib.settings.linkedReviewExceptions)),/ferry|midnight|PRIVATE/);
  await close();await win.webContents.reload();
  await wait(()=>!!document.querySelector('[data-linked-open]'),'reopen the same entry');
  await openReview();await select('[data-linked-scope]','all');
  assert.ok(await run(()=>document.querySelector('[data-linked-passage]').disabled));
  await close();
  win.setContentSize(420,800);
  for(const lang of ['zh','en','ja','ru','ko','th']){
    await run(lang=>{TAI18n.save({lang});TAI18n.apply();TAUI.renderStage();},lang);
    await openReview();
    assert.ok(await run(()=>{const panel=document.querySelector('[data-linked-review]');return !panel.textContent.includes('linked.') && panel.scrollWidth<=panel.clientWidth+2;}),lang);
    await close();
  }
  await openReview();
  await run(()=>{
    window.fetch=async(_url,options)=>{
      const input=JSON.parse(JSON.parse(options.body).messages.at(-1).content);
      await new Promise(resolve=>{window.finishLateReview=resolve;});
      const p=input.passages[0],result={items:[{passage:p.number,source:'current',entryQuote:'midnight',quote:p.text,
        replacement:'Outdated proposal',advice:'Update this passage'}]};
      return new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content:JSON.stringify(result)}}]}),{headers:{'content-type':'application/json'}});
    };
  });
  await click('[data-linked-run]');await wait(()=>!!window.finishLateReview,'late review request');
  await close();
  await input('#lore-editor [data-field=content]','A new draft with no scheduled ferries.');
  await run(async()=>{await TAUI.flush();window.finishLateReview();});
  await wait(()=>[...document.querySelectorAll('.toast-message')].some(el=>el.textContent===TAUI.t('linked.stale')),'stale background report explains why it cannot be adopted');
  await openReview();
  assert.equal(await run(()=>document.querySelectorAll('[data-linked-edit]').length),0);
  assert.equal(await run(()=>TAUI.state.lib.characters[0].description),'The ferry sails at midnight. PRIVATE afterword.');
  await close();

  // Both navigation paths must agree on the original UTF-16 offsets, even
  // when the textarea has fewer code units than the imported character.
  await run(async()=>{
    const lib=TAStore.emptyLibrary();
    lib.worldBooks=[{id:0,name:'Quay',entries:[{id:0,comment:'Crossing',content:'Sailing.',keys:['ferry']}]}];
    lib.characters=[0,'00','two'].map((id,i)=>{
      const prefix='🌊 Harbor\r\n'.repeat(i);
      return {id,name:'Pilot '+i,embeddedBookId:'0',description:prefix+'A ferry trip '+i+'.',
        alternate_greetings:['Hello',prefix+'A ferry ride '+i+'.']};
    });
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);
  });
  const selection=()=>run(()=>{
    const node=document.activeElement;
    return [node.dataset.field ?? node.dataset.greet,node.selectionStart,node.value.slice(node.selectionStart,node.selectionEnd)];
  });
  for(const [i,id] of [0,'00','two'].entries())for(const field of ['description','alternate_greetings']){
    const greeting=field==='alternate_greetings';
    const expected=[greeting?'1':field,'🌊 Harbor\n'.repeat(i).length+2,'ferry'];
    const hit=await run((id,field)=>[...TASearch.matches(TAUI.state.lib,'ferry')].find(({target})=>
      target.id===id && target.field===field).target,id,field);
    assert.equal(hit.from,'🌊 Harbor\r\n'.repeat(i).length+2);
    await run(target=>TASearch.open(target),hit);
    assert.deepEqual(await selection(),expected,'search '+field+' '+i);
    await run(()=>TASearch.open({kind:'entry',id:0,parentId:'0',field:'content'}));
    await openReview();
    await run(text=>{
      const row=[...document.querySelectorAll('[data-linked-review] article')].find(el=>el.querySelector('blockquote')?.textContent===text);
      row.querySelector('[data-linked-locate]').click();
    },'A ferry '+(greeting?'ride ':'trip ')+i+'.');
    await wait(()=>TAUI.state.route==='characters','linked passage navigation');
    assert.deepEqual(await selection(),expected,'linked review '+field+' '+i);
  }
  console.log('Linked cards: last edit and saved snapshot, local scope, intentional wording, one counted request, background result, selective edits, snapshots, undo and exact source navigation.');
});
