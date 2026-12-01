'use strict';
const assert=require('node:assert/strict');
const {BrowserWindow}=require('electron');
const path=require('node:path');
const {waitForWorkbench}=require('./desktop-readiness.cjs');
const suite=require('./desktop-fixture.cjs');

suite('backup-rehearsal-storage',async({open,run,win})=>{
  await open('backup');
  await run(async()=>{
    const live=TAStore.emptyLibrary();
    live.characters=[{id:0,name:'Personal keeper',description:'Live text'}];
    live.worldBooks=[{id:'00',name:'Local book',entries:[]}];
    await TAUI.commitLibrary(TAStore.verify(live),[],true);
    await TAHistory.save('characters',TAUI.state.lib.characters[0],'Local revision');
    const book=(id,content)=>({id,name:'Atlas',entries:[{id:0,stUid:0,comment:'Ferry',keys:['ferry'],content,enabled:true}]});
    const scene=(id,bookId,name,dialogue)=>({id,bookId,name,dialogue,budget:512,scanDepth:1,recursion:false,
      expectations:[{id:0,name:'Ferry',active:true}]});
    const image=color=>{const canvas=document.createElement('canvas');canvas.width=canvas.height=2;
      const ctx=canvas.getContext('2d');ctx.fillStyle=color;ctx.fillRect(0,0,2,2);return canvas.toDataURL('image/png');};
    const library=TAStore.verify({characters:[{id:0,name:'Keeper',avatarAssetId:'a',embeddedBookId:'0'},
      {id:'00',name:'Keeper',avatarAssetId:'b',embeddedBookId:0}],
      worldBooks:[book(0,'Private manuscript at the ferry.'),book('00','Second bank.')],
      assets:[{id:'a',name:'A',kind:'avatar',dataUrl:image('navy')},{id:'b',name:'B',kind:'avatar',dataUrl:image('red')}],
      chats:[{id:0,name:'Correspondence',messages:[{name:'Keeper',mes:'Private message.'}]}],
      dialogueTests:[scene('pass',0,'Dock','Waiting for the ferry'),scene('fail','00','Mountain','Walking home'),
        scene('detached','gone','Other','Waiting outside')],
      quickReplySets:[{id:0,name:'Radio',workSource:{bookId:0,entryIds:['00']},replies:[]}]});
    const plan=NIJANAI.proposal(library,'create:character',{character:{name:'Draft keeper',description:'Private draft.'}},{brief:'Make a character'});
    plan.batchId='rehearsal-batch';plan.id='draft';
    const state={drafts:[{time:100,plan}],limits:[{kind:'characters',id:0,keep:5}],
      versions:[{kind:'worldBooks',id:0,reason:'Manual snapshot',label:'Harbor',time:100,value:library.worldBooks[0]}],
      records:[{id:'model-result',task:'create:world',label:'A response',output:'Private model response.',startedAt:'2026-01-01'}]};
    const packet=TAFormats.backupOf(library,state,[{kind:'characters',id:0,name:'Keeper.png',hash:'5'.repeat(64)}]);
    window.rehearsalFixture=new File(['\uFEFF',JSON.stringify(packet)],'fixture.json');
    window.rehearsalSnapshot=async()=>{
      const read=await TALibraryDB.workingState(true);
      return {identity:TALibraryDB.identity(),revision:TALibraryDB.revision(),epoch:TALibraryDB.clearEpoch(),read,
        session:Object.fromEntries(Object.entries(sessionStorage)),local:Object.fromEntries(Object.entries(localStorage))};
    };
    window.rehearsalWorker=(before,after='')=>{
      const original=window.Worker;
      const bundle=new URL('js/rehearsal-worker.js',document.baseURI).href;
      const script='const bundle='+JSON.stringify(bundle)+';const load=self.importScripts.bind(self);'+
        'self.importScripts=(...paths)=>load(...paths.map(p=>new URL(p,bundle).href));'+before+';load(bundle);'+after;
      const url=URL.createObjectURL(new Blob([script],{type:'text/javascript'}));
      window.Worker=class extends original{constructor(){super(url);}};
      return ()=>{window.Worker=original;URL.revokeObjectURL(url);};
    };
  });
  const before=await run(()=>window.rehearsalSnapshot());
  const complete=await run(()=>TABackupRehearsal.run(window.rehearsalFixture));
  assert.equal(complete.format,'complete');assert.equal(complete.counts.syncHints,1);
  for(const k of ['drafts','versions','limits','records','chats'])assert.equal(complete.counts[k],1,k);
  assert.equal(complete.counts.worldEntries,2);assert.deepEqual(complete.verification.differences,[]);
  assert.equal(complete.verification.links.sharedBooks,1);
  assert.deepEqual(complete.verification.sharedReaders.map(r=>[r.id,r.name,r.bookId,r.bookName]),[[0,'Keeper',0,'Atlas'],['00','Keeper',0,'Atlas']]);
  assert.ok(complete.verification.attention.some(x=>x.reason==='replyEntry' && x.relatedId==='00'));
  assert.deepEqual(complete.cases.map(c=>[c.id,c.bookId,c.status]),[['pass',0,'pass'],['fail','00','fail'],['detached','gone','detached']]);
  assert.doesNotMatch(JSON.stringify(complete),/Private (?:manuscript|message|draft|model response)|data:image|Waiting for the ferry/);
  const altered=await run(async()=>{
    const restore=window.rehearsalWorker(`
      const put=IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put=function(row,...args){
        if(this.name==='libraryRecords' && row?.key===JSON.stringify(['worldBooks',0])){
          row={...row,value:{...row.value,name:'Disk only',entries:row.value.entries.map(e=>({...e,enabled:false}))}};
        }
        return put.call(this,row,...args);
      };`);
    try{return await TABackupRehearsal.run(window.rehearsalFixture);}finally{restore();}
  });
  assert.ok(altered.verification.differences.some(d=>d.target.kind==='worldBooks' && d.target.id===0));
  assert.ok(altered.verification.sharedReaders.every(row=>row.bookName==='Disk only'));
  assert.equal(altered.cases[0].status,'fail','simulation reads the committed entry');
  assert.equal(await run(async()=>{
    const restore=window.rehearsalWorker(`
      const put=IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put=function(row,...args){
        if(this.name==='libraryRecords' && row?.key===JSON.stringify(['worldBooks',0]))throw new DOMException('Synthetic quota','QuotaExceededError');
        return put.call(this,row,...args);
      };`);
    try{await TABackupRehearsal.run(window.rehearsalFixture);return 'unexpected success';}catch(e){return e.code;}finally{restore();}
  }),'quota');
  assert.equal(await run(async()=>{
    const restore=window.rehearsalWorker(`
      const all=IDBObjectStore.prototype.getAll;
      IDBObjectStore.prototype.getAll=function(...args){
        if(this.name==='libraryRecords' && this.transaction.mode==='readonly')throw Error('Synthetic readback failure');
        return all.apply(this,args);
      };`);
    try{await TABackupRehearsal.run(window.rehearsalFixture);return 'unexpected success';}catch(e){return e.code;}finally{restore();}
  }),'readback');
  assert.equal(await run(async()=>{try{await TABackupRehearsal.run(new File(['{oops'],'bad.json'));}catch(e){return e.code;}}),'invalid');
  assert.equal(await run(async()=>{try{await TABackupRehearsal.run(new File(['{"characters":[{"id":0},{"id":"0"}]}'],'bad-ids.json'));}catch(e){return e.code;}}),'invalid');
  const old=await run(()=>TABackupRehearsal.run(new File(['{"characters":[{"id":0,"name":"Old author"}]}'],'old.json')));
  assert.equal(old.format,'works');assert.ok(old.omitted.includes('dialogueTests') && old.omitted.includes('drafts'));
  assert.ok(!Object.hasOwn(old.counts,'versions'));assert.deepEqual(old.verification.differences,[]);
  assert.deepEqual(await run(async()=>{
    const result=[];
    for(const stage of ['read','restore','readback','verify','cases','cleanup']){
      const controller=new AbortController();
      try {await TABackupRehearsal.run(window.rehearsalFixture,{signal:controller.signal,onProgress:({phase})=>{if(phase===stage)controller.abort();}});}
      catch(e){result.push([stage,e.name]);}
    }
    return result;
  }),['read','restore','readback','verify','cases','cleanup'].map(s=>[s,'AbortError']));
  const leftovers=()=>run(async()=>(await indexedDB.databases()).filter(item=>TALibraryDB.rehearsalName(item.name)).map(item=>item.name));
  assert.deepEqual(await leftovers(),[]);
  assert.equal(await run(async()=>{
    const factory=indexedDB;
    Object.defineProperty(factory,'deleteDatabase',{value:()=>{throw Error('Synthetic cleanup failure');},configurable:true});
    try{await TABackupRehearsal.run(window.rehearsalFixture);return 'unexpected success';}
    catch(error){return error.code;}finally{delete factory.deleteDatabase;}
  }),'cleanup');
  assert.equal((await leftovers()).length,1,'failed cleanup leaves a disposable scratch database');
  await run(()=>TABackupRehearsal.cleanupAbandoned());
  assert.deepEqual(await leftovers(),[],'a subsequent collection cleans the previous run');
  // Simulate a crash artifact and a concurrent rehearsal. Startup in the second
  // window cleans the orphan while respecting the other window's exclusive lock.
  const names=await run(async()=>{
    const orphan='quilvori-rehearsal-v1-'+'1'.repeat(32),held='quilvori-rehearsal-v1-'+'2'.repeat(32);
    const create=name=>new Promise((ok,no)=>{const r=indexedDB.open(name);r.onsuccess=()=>{r.result.close();ok();};r.onerror=()=>no(r.error);});
    await create(orphan);
    await new Promise(ok=>{window.rehearsalLock=navigator.locks.request(held,async()=>{
      await create(held);await new Promise(done=>{window.releaseRehearsal=done;ok();});
    });});
    return {orphan,held};
  });
  const peer=new BrowserWindow({show:false,webPreferences:{session:win.webContents.session,contextIsolation:true,nodeIntegration:false}});
  try{
    const read=(f,...args)=>peer.webContents.executeJavaScript('('+f.toString()+')(...'+JSON.stringify(args)+')',true);
    await peer.loadFile(path.join(__dirname,'..','backup.html'));await waitForWorkbench(read,'backup');
    await read(()=>TABackupRehearsal.cleanupAbandoned());
    assert.deepEqual(await leftovers(),[names.held]);
    await run(async()=>{window.releaseRehearsal();await window.rehearsalLock;});
    await read(()=>TABackupRehearsal.cleanupAbandoned());
    assert.deepEqual(await leftovers(),[]);
    // Without Web Locks, IndexedDB keeps requests to delete an open rehearsal
    // queued until that connection closes. Its owner can still commit and read.
    const held=await run(async()=>{
      const name='quilvori-rehearsal-v1-'+'3'.repeat(32);
      const req=indexedDB.open(name);req.onupgradeneeded=()=>req.result.createObjectStore('check');
      const db=await new Promise((ok,no)=>{req.onsuccess=()=>ok(req.result);req.onerror=()=>no(req.error);});
      window.heldRehearsal=db;db.onversionchange=()=>{window.rehearsalCleanupSeen=true;};
      return name;
    });
    await read(async()=>{
      Object.defineProperty(navigator,'locks',{value:undefined,configurable:true});
      await TABackupRehearsal.cleanupAbandoned();
    });
    assert.equal(await run(async()=>{
      const db=window.heldRehearsal;
      const tx=db.transaction('check','readwrite');tx.objectStore('check').put('retained',0);
      await new Promise((ok,no)=>{tx.oncomplete=ok;tx.onabort=()=>no(tx.error);});
      const req=db.transaction('check').objectStore('check').get(0);
      const value=await new Promise((ok,no)=>{req.onsuccess=()=>ok(req.result);req.onerror=()=>no(req.error);});
      db.close();return window.rehearsalCleanupSeen && value;
    }),'retained');
    await read(()=>TABackupRehearsal.cleanupAbandoned());
    assert.ok(!(await leftovers()).includes(held));
    assert.equal(await read(async()=>{const report=await TABackupRehearsal.run(new File(['{"characters":[]}'],'old.json'));return report.format;}),'works');
  }finally{peer.destroy();}
  assert.deepEqual(await run(()=>window.rehearsalSnapshot()),before,'all success, error and cancellation paths leave the live library and markers intact');
  console.log('Isolated backup rehearsal verified full/old files, stored-only differences and case results, quota, cancellation, two windows and crash cleanup.');
});
