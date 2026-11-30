/* A real Web-mode editor, IndexedDB, file inputs and downloads in an isolated Electron session. */
'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {BrowserWindow}=require('electron');
const {waitForWorkbench}=require('./desktop-readiness.cjs');
const suite=require('./desktop-fixture.cjs');
suite('sync-overview',async({open,run,wait,click,file,download,win})=>{
  const base={name:'Harbor',entries:{0:{uid:0,comment:'Ferry',content:'Last boat at 21:00.',key:['quay']}}};
  const outer=structuredClone(base);outer.entries[0].key.push('pier');
  const later='Last boat at 22:00.',bookRow='[data-overview-work="0"][data-kind=worldBooks]';
  const cardRow='[data-overview-work="7"][data-kind=characters]',apply='[data-act=sync-apply]';
  const close=()=>click('.file-overview-dialog [data-act=close]');
  const files=(documents)=>run(items=>{
    const original=HTMLInputElement.prototype.click;
    HTMLInputElement.prototype.click=function(){
      if(this.type!=='file')return original.call(this);
      HTMLInputElement.prototype.click=original;
      const payload=new DataTransfer();
      for(const [rel,data] of items){const f=new File([JSON.stringify(data)],rel.split('/').at(-1));
        Object.defineProperty(f,'webkitRelativePath',{value:'default-user/'+rel});payload.items.add(f);}
      this.files=payload.files;this.dispatchEvent(new Event('change',{bubbles:true}));
    };
  },documents);
  const card=description=>({spec:'chara_card_v2',spec_version:'2.0',data:{name:'Iris',description}});
  async function overview(){
    await click('[data-sync-overview-open]');await wait(()=>!!document.querySelector('[data-overview-work]'),'inventory');
  }
  async function choose(docs){
    await files(docs);await click('[data-overview-pick=directory]');
    await wait(()=>!!document.querySelector('[data-overview-work]')&&document.querySelector('[data-sync-overview]')?.getAttribute('aria-busy')!=='true','directory scanned');
  }
  await open('index');
  await run(async doc=>{
    const lib=TAStore.emptyLibrary(),book=TAFolderImport.makeBook(doc,'Harbor');book.id=0;book.entries[0].id=0;
    lib.worldBooks=[book];lib.characters=[{id:0,name:'Iris',description:'At the quay.',embeddedBookId:0},{id:7,name:'Iris',description:'At the lighthouse.',embeddedBookId:0}];
    lib.dialogueTests=[{id:0,bookId:0,name:'Ferry test',dialogue:'Which boat leaves the quay?',budget:500,scanDepth:1,recursion:false,expectations:[{id:0,name:'Ferry',active:true}]}];
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);TAUI.go('lore');
  },base);
  await file(base,'Harbor.json');await click('[data-world-sync] [data-sync-open]');
  await wait(()=>!!document.querySelector('[data-sync-review]'),'original file');await click(apply);
  await wait(async()=>!!(await TALibraryDB.worldBinding(0))?.base,'confirmed common version');
  await run(async text=>{
    const box=document.querySelector('#lore-editor [data-field=content]');box.value=text;box.dispatchEvent(new Event('input',{bubbles:true}));
    if(!await TAUI.flush())throw Error('Could not save local edit');TAUI.go('backup');
  },later);
  const packet=JSON.parse((await download('#save-backup')).bytes);
  assert.equal(packet.syncHints.length,1);assert.equal(packet.syncHints[0].id,0);
  assert.deepEqual(Object.keys(packet.syncHints[0]).sort(),['hash','id','kind','name']);
  assert.match(packet.syncHints[0].hash,/^[a-f0-9]{64}$/);
  const docs=[['worlds/Harbor.json',outer],['characters/Quay.json',card('At the quay.')],['characters/Beacon.json',card('At the lighthouse.')]];
  await click('[data-nav=home]');const before=await run(()=>TALibraryDB.revision());
  await overview();await choose(docs);
  assert.equal(await run(s=>document.querySelector(s).dataset.status,bookRow),'first');
  assert.equal(await run(s=>document.querySelector(s).dataset.status,cardRow),'ambiguous');
  assert.equal(await run(()=>TALibraryDB.revision()),before,'directory scanning and matching do not write to the library');
  await click(bookRow);await wait(()=>!!document.querySelector('[data-overview-same-file]'),'author may identify a file with a previous baseline');
  await click('[data-overview-same-file]');await click('[data-overview-link]');
  await wait(s=>document.querySelector(s)?.dataset.status==='both', 'independent local text and external keyword changes',bookRow);
  assert.deepEqual(await run(async()=>({body:TAUI.state.lib.worldBooks[0].entries[0].content,
    keys:TAUI.state.lib.worldBooks[0].entries[0].keys,base:(await TALibraryDB.worldBinding(0)).base})),
    {body:later,keys:['quay'],base});
  await wait(()=>!!document.querySelector('[data-overview-review]'),'single-work review handoff');
  await click('[data-overview-review]');await wait(()=>!!document.querySelector('[data-sync-kind=local]')&&!!document.querySelector('[data-sync-kind=disk]'),'confirmed handoff to field comparison');
  const merged=JSON.parse((await download(apply)).bytes);assert.equal(merged.entries[0].content,later);assert.deepEqual(merged.entries[0].key,['quay','pier']);
  await wait(async()=>(await TALibraryDB.worldBinding(0))?.needsVerify===true,'the Web download awaits installation verification');
  const pending=await run(()=>TALibraryDB.worldBinding(0));
  await click('[data-nav=home]');await overview();await choose([...docs,['worlds/Different.json',base]]);await click(bookRow);
  await run(()=>{const s=document.querySelector('[data-overview-candidate]');s.value=[...s.options].find(o=>o.textContent.startsWith('Different.json')).value;s.dispatchEvent(new Event('change'));});
  await wait(()=>!!document.querySelector('[data-overview-link]'),'different pending target');await click('[data-overview-link]');
  await wait(()=>document.querySelector('[data-overview-status]')?.getAttribute('role')==='alert','wrong file cannot replace the pending download');
  assert.deepEqual(await run(()=>TALibraryDB.worldBinding(0)),pending);
  await run(()=>{const s=document.querySelector('[data-overview-candidate]');s.value=[...s.options].find(o=>o.textContent.startsWith('Harbor.json')).value;s.dispatchEvent(new Event('change'));});
  await wait(()=>!!document.querySelector('[data-overview-link]'),'previously installed revision');await click('[data-overview-link]');
  await wait(()=>!!document.querySelector('[data-overview-review]'),'location confirmed separately from installation');
  await close();await open('index');const reopened=await run(()=>TALibraryDB.worldBinding(0));
  assert.equal(reopened.needsVerify,true);assert.equal(reopened.downloadHash,pending.downloadHash);assert.deepEqual(reopened.base,pending.base);assert.equal(reopened.hash,pending.hash);
  await run(()=>TAUI.openAddress('lore.html#0'));await file(outer,'Harbor.json');await click('[data-world-sync] [data-sync-open]');
  await wait(()=>!!document.querySelector('[data-sync-review]'),'check old installed copy');await click('[data-sync-all=disk]');
  assert.ok(await run(()=>document.querySelector('[data-act=sync-apply]').disabled));await click('[data-act=no]');
  assert.deepEqual(await run(()=>TALibraryDB.worldBinding(0)),reopened);
  await file(merged,'Harbor.json');await click('[data-world-sync] [data-sync-open]');await wait(()=>!!document.querySelector('[data-sync-review]'),'installed merged copy');
  await click(apply);await wait(async()=>(await TALibraryDB.worldBinding(0))?.needsVerify===false,'only the installed merge clears the receipt');
  await click('[data-nav=backup]');await file(packet);await click('#load-backup');
  await wait(()=>!!document.querySelector('#modal-root [data-act=replace]'),'restore preview');await click('#modal-root [data-act=replace]');
  await wait(async()=>!document.querySelector('#app').inert && !await TALibraryDB.worldBinding(0) && (await TALibraryDB.syncHints()).length===1,'restore carries only the portable locator');
  await open('index');await overview();
  const moved=[['worlds/Renamed.json',base],...docs.slice(1)];
  await choose([...moved,['worlds/Another copy.json',base]]);
  assert.equal(await run(s=>document.querySelector(s).dataset.status,bookRow),'ambiguous','two copies of the same bytes still need a choice');
  await choose(moved);await click(bookRow);
  await wait(()=>!!document.querySelector('[data-overview-link]'),'renamed file suggested by the portable hash');
  assert.equal(await run(()=>document.querySelector('[data-overview-candidate]').selectedOptions[0].textContent.includes('Renamed.json')),true);
  assert.equal(await run(()=>!!document.querySelector('[data-overview-same-file]')),false,'a portable hash never creates a common version');
  await click('[data-overview-link]');await wait(async()=>(await TALibraryDB.worldBinding(0))?.name==='Renamed.json','new device locates renamed file');
  assert.equal(await run(async()=>(await TALibraryDB.worldBinding(0)).base),null);
  await wait(()=>!!document.querySelector('[data-overview-review]'),'first field review is available after locating');
  await close();await open('index');
  assert.deepEqual(await run(async()=>({name:(await TALibraryDB.worldBinding(0)).name,
    siblings:TAUI.state.lib.characters.map(c=>c.embeddedBookId),caseBook:TAUI.state.lib.dialogueTests[0].bookId})),
    {name:'Renamed.json',siblings:[0,0],caseBook:0});
  await overview();await choose(moved);await click(cardRow);
  await run(()=>{const select=document.querySelector('[data-overview-candidate]');
    select.value=[...select.options].find(o=>o.textContent.includes('Beacon.json')).value;select.dispatchEvent(new Event('change',{bubbles:true}));});
  await wait(()=>!!document.querySelector('[data-overview-link]'),'manual candidate ready');
  const writer=new BrowserWindow({show:false,webPreferences:{session:win.webContents.session,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
  try{
    await writer.loadFile(path.join(__dirname,'..','index.html'));
    const write=fn=>writer.webContents.executeJavaScript('('+fn.toString()+')()',true);
    await waitForWorkbench(write,'index');
    await write(async()=>{const lib=TAUI.state.lib;await TAUI.commitLibrary({...lib,characters:lib.characters.map(c=>
      c.id===7?{...c,description:'Revised in a different window.'}:c)},[],false,null,{scopes:[['characters',7]]});});
    await wait(()=>document.querySelector('[data-overview-status]')?.getAttribute('role')==='alert' &&
      !document.querySelector('[data-overview-link]'),'a saved revision invalidates a previously displayed candidate');
    assert.equal(await write(()=>TALibraryDB.workBinding('characters',7)),null,'a stale row did not create a binding');
  }finally{writer.destroy();}
  await close();await open('index');
  win.setContentSize(390,700);
  for(const lang of ['en','zh','ja','ko','ru','th']){
    await run(lang=>{TAI18n.save({lang});TAI18n.apply();TAUI.renderStage();},lang);
    await overview();
    assert.ok(await run(()=>{
      const panel=document.querySelector('[data-sync-overview]');return panel.scrollWidth<=panel.clientWidth+2 &&
        panel.closest('.modal').querySelector('h3').textContent===TAUI.t('overview.title') &&
        ['state.first','refreshDirectory','refreshFiles','keptSelection','edition','chooseEdition','moreEditions'].every(key=>TAUI.t('overview.'+key)!=='overview.'+key);
    }),'translated narrow overview in '+lang);
    await close();
  }
  await require('./sync-overview-refresh.cjs')({run,open,wait,click,win});
  console.log('Read-only folder scans, explicit file identity, field review, download verification, portable locators, duplicate files, restart and six locales passed.');
});
