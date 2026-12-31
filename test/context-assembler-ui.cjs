'use strict';
const assert=require('node:assert/strict');
const suite=require('./desktop-fixture.cjs');

suite('context-assembler',async({open,run,click,input,wait,win})=>{
  await open('index');
  await run(async()=>{
    const lib=TAStore.emptyLibrary();
    lib.characters=[{id:0,name:'设置',description:'{{char}} greets {{user}}. {{outlet::news}}',
      first_mes:'quay',alternate_greetings:['A quiet morning.','quay at dawn.\nWaves roll in.'],embeddedBookId:'7'},
      {id:'spare',name:'Visitor',description:'Spare.',embeddedBookId:8}];
    lib.worldBooks=[{id:7,name:'Harbor',stBookFields:{token_budget:320,scan_depth:2},entries:[
      {id:0,comment:'Dispatch',position:'outlet',outletName:'news',constant:true,content:'<em>Local news</em>'},
      {id:1,comment:'Pier pilot',position:'after_char',keys:['quay'],content:'Found the beacon.'},
      {id:2,comment:'Second light',position:'before_char',keys:['beacon'],content:'The second light is on.'},
      {id:3,comment:'Runtime item',position:'before_char',keys:['/tide/i'],content:'Tidal range.'},
    ]},{id:8,name:'Spare book',entries:[]}];
    const persona=TAPersonas.create('default-user',()=> 'persona-test');
    lib.personas=[{...persona,id:0,name:'Reader',description:'Persona line.',position:9,depth:0,role:1}];
    lib.promptPresets=[{id:0,name:'Rules',blocks:[{id:0,name:'Read literally',content:'Preset line.',role:'system',enabled:true}]}];
    lib.dialogueTests=[{id:0,bookId:'7',name:'Ferry case',dialogue:'quay',budget:400,scanDepth:2,recursion:true,expectations:[]}];
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);
    TAUI.go('studio');await NIJANModel.ready;
    NIJANModel.capabilities=()=>({context:12345,efforts:[]});
    window.assemblerCopy=null;TAUI.copyText=text=>{window.assemblerCopy=text;};
    window.assemblerWrites=[];window.assemblerRequests=0;
    window.assemblerReadback=async()=>{
      const db=TALibraryDB.database(),stores=Array.from(db.objectStoreNames);
      const tx=db.transaction(stores,'readonly');
      return JSON.stringify(await Promise.all(stores.map(name=>new Promise((resolve,reject)=>{
        const request=tx.objectStore(name).getAll();
        request.onsuccess=()=>resolve([name,request.result]);request.onerror=()=>reject(request.error);
      }))));
    };
    window.assemblerBefore={library:JSON.stringify(TAUI.state.lib),db:await assemblerReadback()};
    for(const [object,key] of [[TAUI,'markDirty'],[TAUI,'commitLibrary'],[TARestorePoints,'beforeChange']]){
      const original=object[key];object[key]=function(...args){assemblerWrites.push(key);return original.apply(this,args);};
    }
    window.fetch=()=>{assemblerRequests++;throw Error('Offline preview attempted a request');};
  });
  const sel='[data-assembler-pick=';
  const choose=(selector,value)=>run((s,v)=>{const el=document.querySelector(s);el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}));},selector,value);
  const report=()=>document.querySelector('.assembler-report')?.textContent;
  const root='[data-assembler-panel]';
  await click('[data-mode=context]');
  await wait(()=>!!document.querySelector('[data-assembler-panel] .assembler-bar'),'offline mode');
  assert.ok(await run(()=>document.querySelector('[data-assembler-count]').disabled &&
    document.querySelector('.assembler-metrics').textContent.includes(TAUI.t('精准测算需要 Gemini 或 Claude 原生协议。'))));
  await choose(sel+'card]','0');
  assert.deepEqual(await run(()=>[document.querySelector('[data-assembler-pick=book]').value,
    document.querySelector('[data-assembler-input=window]').value,document.querySelector('[data-assembler-input=budget]').value,
    document.querySelector('.assembler-bar').children.length,document.querySelector('.assembler-legend').children.length,
    !!document.querySelector('#ai-connection,#ai-undo')]),['7','12345','320',6,6,false]);
  assert.equal(await run(()=>document.querySelector('[data-assembler-pick=card]').selectedOptions[0].textContent),'设置');
  await choose(sel+'preset]','0');await choose(sel+'persona]','0');
  await click('[data-assembler-fill]');
  assert.ok((await run(report)).includes('Pier pilot'));
  assert.ok(await run(()=>!document.querySelector('.assembler-metrics > .help').hidden));
  await click('[data-assembler-input=recursion]');
  await wait(()=>document.querySelector('.assembler-group[open] li') && [...document.querySelectorAll('.assembler-group[open] li')].some(el=>el.textContent.includes('Second light')),'recursive result');
  await input('[data-assembler-input=window]','1');
  await wait(()=>!document.querySelector('.assembler-warning').hidden,'window warning');
  await choose('[data-assembler-window-preset]','32768');
  assert.equal(await run(()=>document.querySelector('.assembler-warning').hidden),true);
  await click('[data-assembler-copy]');
  const copied=await run(()=>window.assemblerCopy);
  assert.match(copied,/\[system\]\nPreset line\./);assert.match(copied,/设置 greets Reader\. <em>Local news<\/em>/);
  assert.match(copied,/\[assistant\]\nquay/);assert.match(copied,/\[user\]\nPersona line\./);
  assert.equal(copied.match(/Local news/g).length,1);
  assert.equal(await run(()=>!!document.querySelector('.assembler-panel em')),false);
  assert.match(await run(report),/Runtime item/);assert.match(await run(report),/Dispatch/);
  await choose('[data-assembler-greeting]','1');await click('[data-assembler-fill]');
  assert.equal(await run(()=>document.querySelector('[data-assembler-dialogue]').value),'A quiet morning.');
  await input('[data-assembler-input=scanDepth]','1');
  await choose('[data-assembler-greeting]','2');await click('[data-assembler-fill]');
  await click('[data-assembler-copy]');
  const multiline=await run(()=>assemblerCopy);
  assert.match(multiline,/\[assistant\]\nquay at dawn\.\nWaves roll in\./);
  assert.match(multiline,/Found the beacon\./);
  await choose('[data-assembler-case]','0');
  assert.equal(await run(()=>document.querySelector('[data-assembler-input=budget]').value),'400');
  await input('[data-assembler-input=budget]','0');
  await wait(()=>document.querySelector('.assembler-group summary')?.textContent.endsWith('· 0'),'budget refresh');
  await input('[data-assembler-dialogue]','assistant: A{{// hidden {{user}} {{outlet::news}}}} {{trim}} B {{getvar::hp}} {{lastGenerationType}}');
  await wait(()=>['dynamic','missing-context'].every(reason=>document.querySelector('.assembler-blocks').textContent
    .includes(TAUI.t('assembler.uncertain.'+reason))),'macro uncertainty shown on source block');
  await click('[data-assembler-copy]');
  assert.match(await run(()=>assemblerCopy),/\[assistant\]\nAB \{\{getvar::hp\}\} \{\{lastGenerationType\}\}/);
  assert.doesNotMatch(await run(()=>assemblerCopy),/hidden/);
  await input('[data-assembler-dialogue]','assistant: An edited line');
  await click('[data-assembler-copy]');
  assert.match(await run(()=>assemblerCopy),/\[assistant\]\nAn edited line/);
  await choose(sel+'book]','8');await choose(sel+'card]','spare');await choose(sel+'card]','0');
  assert.equal(await run(()=>document.querySelector('[data-assembler-pick=book]').value),'8');
  await click('[data-assembler-follow]');
  assert.equal(await run(()=>document.querySelector('[data-assembler-pick=book]').value),'7');
  await choose(sel+'book]','');await choose(sel+'card]','spare');assert.equal(await run(()=>document.querySelector('[data-assembler-pick=book]').value),'');
  await choose(sel+'card]','0');await click('[data-assembler-follow]');
  await click('[data-mode=pair]');await click('[data-mode=context]');
  assert.equal(await run(()=>document.querySelector('[data-assembler-dialogue]').value),'assistant: An edited line');
  win.setSize(720,760);
  assert.ok(await run(s=>{const panel=document.querySelector(s);return panel.scrollWidth<=panel.clientWidth+1;},root));
  const after=await run(async()=>({sameLibrary:JSON.stringify(TAUI.state.lib)===assemblerBefore.library,
    sameStorage:await assemblerReadback()===assemblerBefore.db,writes:assemblerWrites,requests:assemblerRequests}));
  assert.deepEqual(after,{sameLibrary:true,sameStorage:true,writes:[],requests:0});
  console.log('Context Assembler: live token shares, world trigger diagnostics, depth, greetings, copy, selection and navigation passed. Library and IndexedDB unchanged; zero model requests or restore points.');
});
