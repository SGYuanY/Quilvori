'use strict';
const assert=require('node:assert/strict');
const suite=require('./desktop-fixture.cjs');

suite('writing-record-recovery',async({open,run,wait,click,input,download,file})=>{
  await open('studio');
  await run(async()=>{
    const library=TAStore.emptyLibrary(), raw={heroine:{eyes:'Frost blue',coat:'UNSELECTED_COAT'}};
    const source=TAWritingReferences.parse('Cast.json',new TextEncoder().encode(JSON.stringify(raw)));
    library.writingReferences=[{id:'cast',edition:'original',...source}];
    await TAUI.commitLibrary(library,[],true);await NIJANModel.ready;
    NIJANModel.save({baseUrl:'https://record.example.invalid/v1',key:'test-credential',model:'fixture',protocol:'chat'});
    await NIJANModel.flushCredentials();
    window.sentScopes=[];
    window.fetch=async(url,options)=>{
      if(url!=='https://record.example.invalid/v1/chat/completions')throw Error('Unexpected provider');
      sentScopes.push(JSON.parse(JSON.parse(options.body).messages.at(-1).content));
      const choice=window.fixtureChoice;
      if(!choice)throw Error('Unexpected request');
      delete window.fixtureChoice;
      return new Response(JSON.stringify({choices:[choice]}),{headers:{'content-type':'application/json'}});
    };
  });
  await click('[data-mode=create]');await click('#ai-create-new');
  await input('#ai-brief','Use the heroine’s eyes for this card and its world.');
  await run(()=>{
    const panel=document.querySelector('[data-writing-references]');panel.open=true;
  });
  await wait(()=>!!document.querySelector('[data-writing-document="cast"]'),'source picker');
  await run(()=>{document.querySelector('[data-writing-document="cast"]').open=true;});
  await wait(()=>!!document.querySelector('[data-writing-part]'),'selectable excerpts');
  await run(()=>{
    const eye=[...document.querySelectorAll('[data-writing-part]')].find(p=>p.parentElement.textContent.includes('Frost blue'));
    eye.click();
    const note=document.querySelector('[data-writing-note]');
    note.value='Only her eye colour.';note.dispatchEvent(new Event('input',{bubbles:true}));
    for(const box of document.querySelectorAll('[data-module]'))if(box.checked!==['character','world'].includes(box.dataset.module))box.click();
    window.fixtureChoice={finish_reason:'stop',message:{content:JSON.stringify({
      character:{name:'Fixture pilot',description:'Keeps the harbour records.'},world:{name:'Invalid companion',entries:[{comment:'Missing body'}]},
    })}};
    const keep=TAStudioDrafts.keep;
    TAStudioDrafts.keep=async(...args)=>{
      if(args[0].task!=='create:character')return keep(...args);
      TAStudioDrafts.keep=keep;throw Error('Synthetic interrupted draft write');
    };
  });
  await click('#ai-create');
  await wait(()=>!NIJANStudio.running() && NIJANModel.history().some(r=>r.failedDraftKinds?.includes('character')),'archived response after draft failure');
  const capture=await run(async()=>{
    const record=(await TALibraryDB.workingState()).state.records[0];
    return {id:record.id,status:record.status,selected:record.writingSelections,request:sentScopes[0].writingReferences};
  });
  assert.equal(capture.status,'partial');
  assert.equal(capture.selected[0].edition,'original');
  assert.equal(capture.selected[0].note,'Only her eye colour.');
  assert.deepEqual(capture.selected[0].parts.map(part=>part.text),['Frost blue']);
  assert.deepEqual(capture.request[0].excerpts.map(part=>part.text),['Frost blue']);

  const excluded=await run(async selections=>{
    const reference=TAWritingSourceSession.request(selections);
    const data={brief:'Negative fixtures',modules:['character'],writingReferences:reference};
    const good=JSON.stringify({character:{name:'Different pilot',description:'A fixture.'}});
    const cases=[
      {message:{content:'',reasoning_content:'PRIVATE_REASONING'}},
      {finish_reason:'length',message:{content:good}},
      {message:{content:'{"status":"needs_input","question":"Which harbour?"}'}},
      {message:{content:good},mismatch:true},
    ];
    for(const row of cases){
      window.fixtureChoice={finish_reason:row.finish_reason || 'stop',message:row.message};
      const options=structuredClone(selections);
      if(row.mismatch)options[0].parts[0].text='DIFFERENT_UNSENT_EXCERPT';
      try{
        await NIJANModel.runTask('create:character',data,{collectWorks:true,workKinds:['character'],writingSelections:options});
      }catch(error){if(row.mismatch)throw error;}
    }
    const records=(await TALibraryDB.workingState()).state.records.filter(r=>!r.failedDraftKinds);
    return records.map(r=>({status:r.status,code:r.errorCode,body:r.output,hasSources:Object.hasOwn(r,'writingSelections')}));
  },capture.selected);
  assert.equal(excluded.length,4);
  assert.ok(excluded.every(r=>!r.hasSources));
  assert.ok(excluded.some(r=>r.code==='empty-output' && !r.body));
  assert.ok(excluded.some(r=>r.code==='incomplete-output' && r.body));
  assert.ok(excluded.some(r=>r.status==='needs_input'));
  assert.ok(excluded.some(r=>r.status==='validated'));
  const extra=await run(async selected=>{
    window.fixtureChoice={finish_reason:'stop',message:{content:JSON.stringify({
      world:{name:'Additional chart',entries:[{comment:'Pier',content:'The pier extends to the west.'}]},
    })}};
    const result=await NIJANModel.runTask('create:character',{
      brief:'A single card',modules:['character'],writingReferences:TAWritingSourceSession.request(selected),
    },{collectWorks:true,workKinds:['character'],writingSelections:selected});
    const record=(await TALibraryDB.workingState()).state.records.find(r=>r.id===result.recordId);
    return {automaticallyCreated:Object.keys(result.results),status:record.status,selection:record.writingSelections};
  },capture.selected);
  assert.deepEqual(extra,{automaticallyCreated:[],status:'partial',selection:capture.selected});

  // Remove the reusable file and the transient editor first. Only the archived reply can supply the evidence.
  await run(async()=>{
    await TAUI.commitLibrary({...TAUI.state.lib,writingReferences:[]});
    NIJANStudio.resetAfterClear();
  });
  await open('backup');
  const {bytes}=await download('#save-backup'), raw=bytes.toString('utf8'), packet=JSON.parse(raw);
  assert.equal(packet.workState.drafts.length,0);
  assert.doesNotMatch(raw,/UNSELECTED_COAT|DIFFERENT_UNSENT_EXCERPT|PRIVATE_REASONING|test-credential/);
  assert.deepEqual(packet.workState.records.find(r=>r.id===capture.id).writingSelections,capture.selected);

  async function recover(){
    await open('studio');
    await run(()=>{document.querySelector('.ai-task-log').open=true;});
    await wait(()=>!!document.querySelector('#ai-task-select'),'model history');
    await run(id=>{
      const select=document.querySelector('#ai-task-select');select.value=id;select.dispatchEvent(new Event('change'));
    },capture.id);
    await wait(()=>!!document.querySelector('[data-outcome-recover="character"]'),'recover archivable card');
    await click('[data-outcome-recover="character"]');
    await wait(()=>TAStudioDrafts.pending().length===1,'durable recovered card');
    await open('studio');
    const restored=await run(async()=>{
      const plan=TAStudioDrafts.pending()[0].plan;
      await NIJANStudio.openDraft(plan.id);
      return {name:plan.operations[0].value.name,selected:plan.creationInput.writingSelections,review:!!document.querySelector('[data-writing-review]')};
    });
    assert.deepEqual(restored,{name:'Fixture pilot',selected:capture.selected,review:true});
  }
  await recover();
  await open('backup');
  await run(()=>TAUI.commitLibrary(TAStore.emptyLibrary(),[],true));
  await file(packet,'reference-workspace.json');await click('#load-backup');
  await wait(()=>!!document.querySelector('#modal-root [data-act=replace]'),'restore downloaded file');
  await click('#modal-root [data-act=replace]');
  await wait(id=>!document.querySelector('#app').inert && NIJANModel.history().some(record=>record.id===id) && !TAStudioDrafts.pending().length,
    'complete archive restored',capture.id);
  await recover();
  console.log('Recovered the exact selected excerpts from IndexedDB and a downloaded backup. Empty, interrupted and mismatched sources stayed out of the records.');
});
