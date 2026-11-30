/* Exclusive file claims, including v6 duplicate grants and unverified browser downloads. */
'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {BrowserWindow}=require('electron');
const {waitForWorkbench}=require('./desktop-readiness.cjs');
const suite=require('./desktop-fixture.cjs');
const legacy=process.env.QUILVORI_TEST_PHASE==='sync-ownership-legacy';

suite(legacy?'sync-ownership-legacy':'sync-ownership',async({open,run,wait,click,win})=>{
  const linkButton='[data-overview-link]',close='.file-overview-dialog [data-act=close]';
  const original={spec:'chara_card_v2',spec_version:'2.0',data:{name:'Rin',description:'Edition A'}};
  const work=id=>'[data-overview-work="'+id+'"][data-kind=characters]';
  async function ready(){await wait(()=>document.querySelector('[data-sync-overview]')?.getAttribute('aria-busy')!=='true' && !!document.querySelector('[data-overview-work]'),'read-only results');}
  async function overview(){await click('[data-sync-overview-open]');await ready();}
  async function pick(){
    await run(raw=>{const click=HTMLInputElement.prototype.click;HTMLInputElement.prototype.click=function(){
      if(this.type!=='file')return click.call(this);HTMLInputElement.prototype.click=click;
      const f=new File([JSON.stringify(raw)],'Quay.json');Object.defineProperty(f,'webkitRelativePath',{value:'default-user/characters/Quay.json'});
      const dt=new DataTransfer();dt.items.add(f);this.files=dt.files;this.dispatchEvent(new Event('change'));
    };},original);
    await click('[data-overview-pick=directory]');await ready();
  }
  async function select(id){await click(work(id));await wait(()=>!!document.querySelector('[data-overview-candidate]'),'file selector');
    await run(()=>{const s=document.querySelector('[data-overview-candidate]');s.selectedIndex=1;s.dispatchEvent(new Event('change'));});
    await wait(()=>!!document.querySelector('[data-overview-link],[data-overview-review]'),'file preview');}
  const binding=id=>run(id=>TALibraryDB.workBinding('characters',id),id);
  if(legacy){
    await win.loadFile(path.join(__dirname,'..','LICENSE'));
    await run(()=>new Promise((resolve,reject)=>{
      const db=indexedDB.open('quilvori-library',6);
      db.onupgradeneeded=()=>{
        const old=db.result;old.createObjectStore('library');old.createObjectStore('libraryRecords',{keyPath:'key'});
        old.createObjectStore('creationRecords',{keyPath:'id'}).createIndex('startedAt','startedAt');old.createObjectStore('drafts',{keyPath:'id'});
        old.createObjectStore('versions',{keyPath:'seq',autoIncrement:true}).createIndex('entity','entity');old.createObjectStore('versionLimits');
        old.createObjectStore('versionInfo',{keyPath:'seq'}).createIndex('entity','entity');
      };
      db.onsuccess=()=>{db.result.close();resolve();};db.onerror=()=>reject(db.error);
    }));
  }
  await open('index');
  assert.deepEqual(await run(()=>{const db=TALibraryDB.database();return [db.version,db.transaction('library').objectStore('library').indexNames.contains('target')];}),[6,!legacy]);
  await run(async raw=>{
    TAI18n.save({lang:'en'});const lib=TAStore.emptyLibrary();
    lib.characters=[0,7,12].map(id=>({...TAFormats.cardToCharacter(raw),id,name:'Rin',description:id===0?'Edition A':'Edition '+id}));
    const doc={name:'Ferry',entries:{0:{uid:0,comment:'Pier',content:'Night',key:['pier']}}};
    lib.worldBooks=[{...TAFolderImport.makeBook(doc,doc.name),id:0}];
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);TAUI.go('home');
  },original);
  await overview();await pick();await select(0);await click(linkButton);
  await wait(async()=>!!(await TALibraryDB.workBinding('characters',0))?.slot,'browser file granted');await ready();
  const first=await binding(0);assert.match(first.slot,/^web-/);
  await select(7);await click(linkButton);
  await wait(()=>!!document.querySelector('[data-overview-transfer]'),'transfer preview');
  assert.match(await run(()=>document.querySelector('[data-overview-transfer]').innerText),/Rin \(#0\)/);
  assert.match(await run(()=>document.querySelector('[data-overview-transfer]').innerText),/Rin \(#7\)/);
  await click('[data-transfer-cancel]');assert.deepEqual(await binding(0),first);assert.equal(await binding(7),null);
  await click(linkButton);await wait(()=>!!document.querySelector('[data-transfer-confirm]'),'confirmed transfer');await click('[data-transfer-confirm]');
  await wait(async()=>!(await TALibraryDB.workBinding('characters',0)) && !!(await TALibraryDB.workBinding('characters',7)),'both sides committed');
  assert.equal((await binding(7)).slot,first.slot);await ready();await click(close);
  await open('index');await overview();await pick();await select(12);await click(linkButton);
  await wait(async()=>!!(await TALibraryDB.workBinding('characters',12)),'independent directory selection');
  assert.notEqual((await binding(12)).slot,first.slot,'a basename and digest cannot identify the same Web directory');
  await ready();await click(close);

  // A device can have two old UUID grants for a single slot. The DB also indexes legacy records without a slot property.
  const bridge=()=>{
    const raw={spec:'chara_card_v2',spec_version:'2.0',data:{name:'Rin',description:'Edition A'}};
    const bytes=new TextEncoder().encode(JSON.stringify(raw));const pathless=['grant-a','grant-b','world-grant'];
    window.qaWrites=0;
    window.nijanDesktop={syncTargetAliases:async(_kind,target)=>({slot:'native-test-file',targets:pathless.includes(target)?pathless:[target]}),
      cardSyncPick:async()=>({target:'grant-b',name:'Quay.json',bytes,hash:await TAFileSync.digest(bytes)}),
      cardSyncRead:async target=>({target,name:'Quay.json',bytes,hash:await TAFileSync.digest(bytes)}),
      cardSyncWrite:async()=>{qaWrites++;throw Error('Unexpected write');}};
  };
  await run(bridge);
  await run(async()=>{const t=TALibraryDB.database().transaction('library','readwrite'),s=t.objectStore('library');
    s.put({target:'grant-a',name:'Quay.json',stamp:'legacy-a',base:null},['cardSync',0]);
    s.put({target:'grant-b',name:'Quay.json',stamp:'legacy-b',base:null},['cardSync',7]);
    s.put({target:'world-grant',name:'Quay.json',stamp:'legacy-w',base:null},['worldSync',0]);
    await new Promise((ok,no)=>{t.oncomplete=ok;t.onabort=()=>no(t.error);});});
  assert.deepEqual(await run(async()=>{try{await TACardSyncSession.inspect(0);}catch(e){return [e.code,e.owners.map(o=>[o.kind,o.id]).sort(),qaWrites];}}),
    ['sync.otherOwner',[['characters',7],['worldBooks',0]],0]);
  assert.equal(await run(async()=>{try{await TAWorldSyncSession.inspect(0);}catch(e){return e.code;}}),'sync.otherOwner');
  const compare=async()=>run(async raw=>{
    const bytes=new TextEncoder().encode(JSON.stringify(raw)),hash=await TAFileSync.digest(bytes);
    const file={key:'q',name:'Quay.json',kind:'characters'};
    const source={files:[file],read:async()=>bytes,confirm:async()=>({name:file.name,hash,target:'grant-b'}),
      isBound:(_k,kind,target)=>kind==='characters' && ['grant-a','grant-b'].includes(target),
      locate:(kind,target)=>kind==='characters' && ['grant-a','grant-b'].includes(target)?'q':null};
    const report=await TASyncOverviewSession.scan(source),view=await report.inspect('characters',7,'q');
    if(!view.ownershipConflict)throw Error('No repair available');
    window.qaRepair=(accept)=>TASyncOverviewLink.confirm(report,view,source,()=>true,false,accept);
    return true;
  },original);
  await compare();
  assert.equal(await run(async()=>{try{await qaRepair(async owners=>{const other=await TALibraryDB.workBinding('characters',0);
    await TAUI.commitLibrary(TAUI.state.lib,[],false,null,{scopes:[['meta']],fileBinding:{kind:'characters',id:0,expected:other.stamp,next:null}});return true;});}
    catch(e){return e.code || e.message;}}),'sync.staleWork');
  assert.equal((await binding(7)).stamp,'legacy-b','a changed preview cannot retire a second owner');
  await compare();await run(async()=>{await qaRepair(async({owners})=>owners.length===1 && owners[0].kind==='worldBooks' && owners[0].id===0);});
  assert.equal(await run(()=>TALibraryDB.worldBinding(0)),null);assert.equal((await binding(7)).slot,'native-test-file');
  assert.equal(await run(()=>qaWrites),0);
  await open('index');await run(bridge);
  assert.deepEqual(await run(async()=>{try{await TACardSyncSession.inspect(0);}catch(e){return [e.code,e.owners[0].id,qaWrites];}}),['sync.otherOwner',7,0]);
  const owner=await binding(7);await run(async r=>TAUI.commitLibrary(TAUI.state.lib,[],false,null,{scopes:[['meta']],fileBinding:{kind:'characters',id:7,expected:r.stamp,next:null}}),owner);

  const second=new BrowserWindow({show:false,webPreferences:{session:win.webContents.session,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
  try{
    await second.loadFile(path.join(__dirname,'..','index.html'));
    const inSecond=(fn,...args)=>second.webContents.executeJavaScript('('+fn.toString()+')(...'+JSON.stringify(args)+')',true);
    await waitForWorkbench(inSecond,'index');await inSecond(bridge);
    const claim=async(id,target)=>{try{await TAUI.commitLibrary(TAUI.state.lib,[],false,null,{scopes:[['meta']],fileBinding:{kind:'characters',id,expected:null,
      next:{target,stamp:'race-'+id,name:'Quay.json'}}});return 'saved';}catch(e){return e.code || e.message;}};
    const outcomes=await Promise.all([run(claim,0,'grant-a'),inSecond(claim,7,'grant-b')]);
    assert.equal(outcomes.filter(x=>x==='saved').length,1);assert.ok(outcomes.includes('library-revision') || outcomes.includes('sync.otherOwner'));
  }finally{second.destroy();}
  await open('index');assert.equal([await binding(0),await binding(7)].filter(Boolean).length,1);
  console.log('File owner transfer, cancellation, v6 alias collisions across collections, stale decisions, isolated Web slots and two-window atomic claims passed.');
});
