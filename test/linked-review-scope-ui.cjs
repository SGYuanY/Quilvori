'use strict';
const assert=require('node:assert/strict');
const suite=require('./desktop-fixture.cjs');
suite('linked-review-scope',async({open,click,input,run,wait,file})=>{
  await open('lore');
  const hidden='Harbor withheld detail.',extra='A deliberately selected weather detail.',publicLine='Harbor public note.',later='Harbor ledger number 27.';
  await run(async(first,withheld,chosen)=>{
    const lib=TAStore.emptyLibrary();
    lib.worldBooks=[{id:0,name:'Harbor book',entries:[{id:0,stUid:0,comment:'Harbor',content:'The harbor closes.',keys:['Harbor']}]}];
    const lines=Array.from({length:28},(_,i)=>'Harbor ledger number '+i+'.');
    lib.characters=[{id:0,name:'Pilot',embeddedBookId:'0',description:[first,withheld,chosen,...lines].join('\n')},
      {id:'second',name:'Guide',embeddedBookId:0,scenario:'Harbor companion note.'}];
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);
    await NIJANModel.ready;
    NIJANModel.save({baseUrl:'https://linked-scope.example.invalid/v1',model:'mock',key:'fixture',protocol:'chat'});
    await NIJANModel.flushCredentials();
    window.reviewInputs=[];
    window.fetch=async(url,options)=>{
      if(url!=='https://linked-scope.example.invalid/v1/chat/completions')throw Error('Unexpected provider');
      reviewInputs.push(JSON.parse(JSON.parse(options.body).messages.at(-1).content));
      return Response.json({choices:[{finish_reason:'stop',message:{content:'{"items":[]}'}}]});
    };
  },publicLine,hidden,extra);
  const entry=book=>run(book=>TAUI.openAddress(TASearch.href({kind:'entry',id:0,parentId:book,field:'content'})),book);
  const ready=()=>wait(()=>!!document.querySelector('[data-linked-baseline]:not(:disabled)'),'interactive linked review');
  const review=async()=>{await click('[data-linked-open]');await ready();};
  const close=()=>click('#modal-root [data-act=close]');
  const all=()=>run(()=>{
    const select=document.querySelector('[data-linked-scope]');select.value='all';select.dispatchEvent(new Event('change'));
  });
  const box=(text,action)=>run((text,action)=>{
    const row=[...document.querySelectorAll('[data-linked-review] article')].find(r=>r.querySelector('blockquote')?.textContent===text);
    if(!row)throw Error('Missing visible passage '+text);
    const check=row.querySelector('[data-linked-passage]');
    if(action==='toggle')check.click();
    if(action==='keep')row.querySelector('[data-linked-keep]').click();
    return {checked:check.checked,kept:check.disabled};
  },text,action);
  const filter=async phrase=>{await input('[data-linked-query]',phrase);await click('[data-linked-scan]');await ready();};
  const send=async()=>{
    const n=await run(()=>reviewInputs.length);await click('[data-linked-run]');
    await wait(n=>reviewInputs.length>n && !!document.querySelector('[data-linked-baseline]:not(:disabled)'),'sent selected passages',n);
    return run(()=>reviewInputs.at(-1).passages.map(p=>p.text));
  };
  await entry(0);await review();await all();
  await box(hidden,'toggle');await box(extra,'toggle');
  await click('[data-linked-more]');await box(later,'toggle');
  await click('[data-linked-card=second]');await ready();
  await click('[data-linked-card=second]');await ready();
  await filter('Harbor');await click('[data-linked-more]');
  assert.equal((await box(hidden)).checked,false);
  assert.equal((await box(later)).checked,false);
  assert.equal((await box(extra)).checked,true);
  let sent=await send();
  assert.ok(sent.includes(extra) && sent.includes('Harbor companion note.'));
  assert.ok(!sent.includes(hidden) && !sent.includes(later));
  await filter('public note');
  await run(()=>{
    const select=document.querySelector('[data-linked-scope]');select.value='matches';select.dispatchEvent(new Event('change'));
  });
  assert.equal((await box(extra)).checked,true,'explicit non-match stays visible in the sending scope');
  assert.deepEqual(await send(),[publicLine,extra]);

  // Reopening keeps a uniquely identifiable passage even when it moved. Changed text and
  // a newly linked card cannot silently take the place of a deliberate selection.
  await close();
  await run(async old=>{
    const lib=structuredClone(TAUI.state.lib);
    lib.characters[0].description='New heading.\n'+lib.characters[0].description.replace(old,'Harbor unapproved weather text.');
    lib.characters.push({id:'new',name:'Newly linked',embeddedBookId:0,scenario:'Harbor newly linked note.'});
    await TAUI.commitLibrary(TAStore.verify(lib));
  },extra);
  await entry(0);await review();assert.equal(await run(()=>document.querySelector('[data-linked-card=new]').checked),false);
  await filter('Harbor');await all();
  assert.equal((await box(hidden)).checked,false);
  assert.equal((await box('Harbor unapproved weather text.')).checked,false);
  sent=await send();
  assert.ok(!sent.includes(hidden) && !sent.includes('Harbor unapproved weather text.') && !sent.includes('Harbor newly linked note.'));

  await box(hidden,'keep');await ready();assert.equal((await box(hidden)).kept,true);
  await close();
  const original=await run(()=>TAUI.state.lib.characters[0].description);
  async function revise(description,content='The harbor closes.'){
    await run(async(description,content)=>{
      const lib=structuredClone(TAUI.state.lib);lib.characters[0].description=description;lib.worldBooks[0].entries[0].content=content;
      await TAUI.commitLibrary(lib);
    },description,content);
    await entry(0);await review();await all();
  }
  const shifted='Inserted text before the old marker.\n'+original;
  await revise(shifted);
  assert.equal((await box(hidden)).kept,true,'a unique unchanged intentional passage can move');
  await close();await revise(shifted,'An entirely different setting.');
  assert.equal((await box(hidden)).kept,false,'a changed entry requires a new intentional decision');
  await close();await revise('Another insertion.\n'+shifted+'\n'+hidden);
  await click('[data-linked-more]');
  const duplicates=await run(text=>[...document.querySelectorAll('[data-linked-passage]')].filter(b=>
    b.closest('article').querySelector('blockquote').textContent===text).map(b=>[b.checked,b.disabled,
    b.closest('article').textContent.includes(TAUI.t('linked.ambiguousIntentional'))]),hidden);
  assert.deepEqual(duplicates,[[false,false,true],[false,false,true]]);
  assert.ok(!(await send()).includes(hidden));
  await close();await revise(shifted);
  assert.equal((await box(hidden)).kept,true);
  const packet=await run(async()=>{const dump=await TALibraryDB.workingState(true);return TAFormats.backupOf(dump.library,dump.state);});
  await box(hidden,'keep');await ready();await box(publicLine,'keep');await ready();await close();
  await run(async()=>{
    const lib=structuredClone(TAUI.state.lib);lib.worldBooks[0].name='Local book';lib.characters[0].name='Local pilot';
    await TAUI.commitLibrary(lib);await TAUI.go('backup');
  });
  await file(packet);await click('#load-backup');
  await wait(()=>!!document.querySelector('[data-merge-choice]'),'backup merge choices');
  const chosen=await run(()=>{
    const paths=[];
    for(const el of document.querySelectorAll('[data-merge-choice]')){
      const [,address]=JSON.parse(el.dataset.mergeChoice);
      if(address.at(-1)!=='name' || !['worldBooks','characters'].includes(address[0]))continue;
      el.value='copy';el.dispatchEvent(new Event('change'));paths.push(address[0]);
    }
    return paths.sort();
  });
  assert.deepEqual(chosen,['characters','worldBooks']);await click('#modal-root [data-act=merge]');
  await wait(()=>TAUI.state.lib.worldBooks.some(b=>b.backupCopyOf===0),'two independent editions');
  const copy=await run(()=>TAUI.state.lib.worldBooks.find(b=>b.backupCopyOf===0).id);
  for(const [book,withheld,local] of [[copy,true,false],[0,false,true]]){
    await entry(book);await review();await all();
    assert.equal((await box(hidden)).kept,withheld,'backup mark follows its actual book and card');
    assert.equal((await box(publicLine)).kept,local,'original work owns its independent mark');
    await close();
  }
  console.log('Verified checked and withheld passages across filters, paging, card toggles, edits and real model requests; copied works kept independent intentional marks after a full backup merge.');
});
