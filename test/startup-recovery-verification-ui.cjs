'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {BrowserWindow}=require('electron');
const {poll,waitForWorkbench}=require('./desktop-readiness.cjs');
const suite=require('./desktop-fixture.cjs');
const page=name=>path.join(__dirname,'..',name+'.html');

// Use the startup page's file input and confirmation, including the real reload.
// Intercept only the chooser and check what crosses the document boundary.
async function choose(run,packet,scenario='match'){
  await run((data,scenario)=>{
    window.confirm=message=>{
      sessionStorage.setItem('qa-recovery-confirm',message);
      return scenario!=='cancel';
    };
    const replace=history.replaceState.bind(history);
    history.replaceState=(value,...args)=>{
      if(value?.quilvoriRestoreCheck){
        if(scenario==='noHistory')throw new DOMException('Navigation state denied','SecurityError');
        const text=JSON.stringify(value);
        sessionStorage.setItem('qa-recovery-handoff',JSON.stringify({
          body:/fixture-private|data:image|PRIVATE-RESPONSE-ERROR/.test(text),bytes:text.length,
        }));
      }
      return replace(value,...args);
    };
    if(scenario==='unread'){
      const read=TALibraryDB.workingState;
      TALibraryDB.workingState=(...args)=>args[0]===true?Promise.reject(Error('PRIVATE-RESPONSE-ERROR')):read(...args);
    }
    if(scenario==='differences'){
      const recover=TAStore.recover;
      TAStore.recover=async(...args)=>{
        await recover(...args);
        await new Promise((ok,fail)=>{
          const tx=TALibraryDB.database().transaction(['libraryRecords','drafts','creationRecords'],'readwrite');
          function change(table,key,edit){
            const store=tx.objectStore(table),req=store.get(key);
            req.onsuccess=()=>{const row=req.result;edit(row);store.put(row);};
          }
          change('libraryRecords',JSON.stringify(['characters',0]),row=>{row.value.description='Different stored card';});
          change('drafts','qa-restore|create:character',row=>{row.plan.operations[0].value.description='Different stored draft';});
          change('creationRecords','model-reply',row=>{row.output='Different stored response';});
          tx.oncomplete=ok;tx.onabort=()=>fail(tx.error);
        });
      };
    }
    const click=HTMLInputElement.prototype.click;
    HTMLInputElement.prototype.click=function(){
      if(this.type!=='file')return click.call(this);
      HTMLInputElement.prototype.click=click;
      const transfer=new DataTransfer();transfer.items.add(new File([JSON.stringify(data)],'fixture-private-filename.json',{type:'application/json'}));
      this.files=transfer.files;this.dispatchEvent(new Event('change'));
    };
    document.querySelector('.recovery [data-file]').click();
  },packet,scenario);
}
const status=(run,key,vars)=>poll(()=>run((key,vars)=>{
  const line=document.querySelector('[data-verification-status]');
  return TAUI.state.route==='backup' && !!line && line.textContent===TAUI.t('verifyRestore.'+key,vars);
},key,vars || {}),'startup recovery status '+key,400);
async function corrupt(win,run){
  await run(()=>new Promise((ok,fail)=>{
    const tx=TALibraryDB.database().transaction('libraryRecords','readwrite');
    tx.objectStore('libraryRecords').put({key:'layout',value:'unreadable test layout'});
    tx.oncomplete=ok;tx.onabort=()=>fail(tx.error);
  }));
  await win.loadFile(page('index'));
  await poll(()=>run(()=>!!document.querySelector('.recovery [data-file]')),'startup recovery chooser');
}

async function legacy(packet){
  const win=new BrowserWindow({show:false,webPreferences:{partition:'startup-check-legacy',contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
  // Keep the Web legacy backend enabled across every document, including reload.
  const exec=(fn,...args)=>win.webContents.executeJavaScript('('+fn.toString()+')(...'+JSON.stringify(args)+')',true);
  try{
    win.webContents.session.webRequest.onBeforeRequest((req,done)=>done({cancel:/^https?:/.test(req.url)}));
    await win.loadURL('about:blank');
    const debug=win.webContents.debugger;debug.attach('1.3');
    try{
      await debug.sendCommand('Page.enable');
      await debug.sendCommand('Page.addScriptToEvaluateOnNewDocument',{source:'Object.defineProperty(window,"indexedDB",{value:undefined});'});
      await win.loadFile(page('backup'));await waitForWorkbench(exec,'backup');
      await exec(()=>{localStorage.removeItem(TAStore.KEY+'.previous');localStorage.setItem(TAStore.KEY,'broken legacy store');});
      await win.loadFile(page('index'));await poll(()=>exec(()=>!!document.querySelector('.recovery [data-file]')),'damaged localStorage');
      const incomplete=structuredClone(packet);
      delete incomplete.library.timeline;delete incomplete.library.graph.nodes;delete incomplete.library.memoryHtml;
      await choose(exec,incomplete,'cancel');
      const cancelled=()=>poll(()=>exec(()=>!document.querySelector('.recovery [data-file]').disabled),'cancel startup restore');
      await cancelled();
      assert.ok(await exec(()=>{
        const message=sessionStorage.getItem('qa-recovery-confirm');
        return message.includes(TAUI.t('rehearse.memoryHtml')) && message.includes(TAUI.t('rehearse.graph.nodes')) &&
          !message.includes(TAUI.t('rehearse.graph.edges')) && !message.includes(' × ');
      }),'unreadable library lists supplied and missing categories without inventing counts');
      await exec(()=>{
        const prior=TAStore.verify({characters:[],timeline:{notes:[{id:0,body:'private old note'}]},
          graph:{nodes:[{id:0},{id:7}]},memoryHtml:'<p>private saved memory</p>'});
        localStorage.setItem(TAStore.KEY+'.previous',JSON.stringify(prior));
      });
      await win.loadFile(page('index'));
      await poll(()=>exec(()=>!!document.querySelector('.recovery [data-previous]')),'readable previous save');
      await choose(exec,incomplete,'cancel');await cancelled();
      assert.ok(await exec(()=>{
        const message=sessionStorage.getItem('qa-recovery-confirm');
        return message.includes(TAUI.t('rehearse.timeline.notes')+' × 1') && message.includes(TAUI.t('rehearse.graph.nodes')+' × 2') &&
          message.includes(TAUI.t('rehearse.memoryHtml')+' × 1') && !message.includes('private old note') && !message.includes('private saved memory');
      }),'startup identifies counts from the last readable save');
      await choose(exec,packet,'cancel');
      await poll(()=>exec(()=>!document.querySelector('.recovery [data-file]').disabled),'cancelled works-only recovery');
      assert.equal(await exec(()=>sessionStorage.getItem('qa-recovery-confirm')===[TAUI.t('verifyRestore.confirmWorksOnly'),TAUI.t('trash.recoveryWarning')].join('\n\n')),true);
      assert.equal(await exec(()=>localStorage.getItem(TAStore.KEY)),'broken legacy store');
      await choose(exec,packet);await status(exec,'matchWithLinks',{count:2});
      assert.deepEqual(await exec(()=>[
        !!TALibraryDB.database(),JSON.parse(localStorage.getItem(TAStore.KEY)).characters[0].description,
        document.querySelector('[data-restore-verification]').textContent.includes(TAUI.t('verifyRestore.legacy')),
        !!document.querySelector('[data-verification-count=drafts]'),performance.getEntriesByType('navigation')[0].type,
      ]),[false,'fixture-private-card',true,false,'reload']);
    }finally{debug.detach();}
  }finally{win.destroy();}
}

suite('startup-recovery-verification',async({open,run,win,file,click})=>{
  await open('backup');
  const packet=await run(()=>{
    const canvas=document.createElement('canvas');canvas.width=canvas.height=2;
    const ctx=canvas.getContext('2d');ctx.fillRect(0,0,2,2);
    const library=TAStore.verify({
      characters:[{id:0,name:'fixture-private-title',description:'fixture-private-card',embeddedBookId:0,stickerPackId:0},{id:7,name:'Same book',embeddedBookId:0}],
      worldBooks:[{id:0,name:'Harbor',entries:[{id:0,stUid:0,keys:['pier'],content:'fixture-private-entry'}],stickerPackId:0}],
      assets:[{id:0,name:'Portrait',kind:'avatar',dataUrl:canvas.toDataURL('image/png')}],
    });
    const draft=NIJANAI.proposal(library,'create:character',{character:{name:'fixture-private-draft',description:'fixture-private-draft-body'}},{brief:'fixture-private-brief'});
    draft.batchId='qa-restore';draft.id='pending-draft';
    return TAFormats.backupOf(library,{
      drafts:[{plan:draft,time:100}],records:[{id:'model-reply',task:'create:world',label:'fixture-private-label',output:'fixture-private-reply',startedAt:'2030-01-01'}],
      versions:[{kind:'worldBooks',id:0,time:50,label:'fixture-private-history-label',reason:'manual',value:library.worldBooks[0]}],
      limits:[{kind:'worldBooks',id:0,keep:4}],
    },[{kind:'characters',id:0,name:'fixture-private-source.png'}]);
  });
  await corrupt(win,run);
  await file(packet,'archive-for-recovery.json');await click('#verify-backup');
  await poll(()=>run(()=>document.querySelector('[data-backup-rehearsal]')?.dataset.rehearsalState==='complete'),
    'rehearse a backup while the daily library is unreadable');
  assert.equal(await run(()=>document.querySelector('[data-rehearsal-count=characters]').textContent),'2');
  await run(()=>{window.confirm=()=>{window.qaDeclinedRecovery=true;return false;};});
  await click('[data-rehearsal-restore]');
  await poll(()=>run(()=>window.qaDeclinedRecovery && !document.querySelector('.recovery [data-file]').disabled),'cancel actual startup recovery');
  assert.equal(await run(()=>new Promise((resolve,reject)=>{
    const get=TALibraryDB.database().transaction('libraryRecords').objectStore('libraryRecords').get('layout');
    get.onsuccess=()=>resolve(get.result.value);get.onerror=()=>reject(get.error);
  })),'unreadable test layout');
  await click('[data-rehearsal-dismiss]');
  await choose(run,packet);await status(run,'matchWithLinks',{count:2});
  assert.deepEqual(await run(()=>[
    performance.getEntriesByType('navigation')[0].type,document.querySelectorAll('[data-restore-verification]').length,
    ...['drafts','records','limits','versions'].map(kind=>document.querySelector('[data-verification-count='+kind+']')?.textContent.endsWith('1')),
    history.state?.quilvoriRestoreCheck===undefined,
  ]),['reload',1,true,true,true,true,true]);
  const first=await run(()=>JSON.parse(sessionStorage.getItem('qa-recovery-handoff')));
  assert.equal(first.body,false);assert.ok(first.bytes<5000);
  await run(()=>{document.querySelector('[data-verification-list=attention]').open=true;document.querySelector('[data-verification-list=shared]').open=true;});
  await poll(()=>run(()=>document.querySelectorAll('[data-verification-list=attention] li').length===2),'both missing sticker references');
  assert.deepEqual(await run(()=>[...document.querySelectorAll('[data-verification-list=attention] li')].map(item=>item.textContent.includes('stickerPackId') && item.textContent.includes('(#0)'))),[true,true]);
  assert.ok(await run(()=>document.querySelector('[data-verification-list=shared]').textContent.includes('(#7)')));
  await corrupt(win,run);await choose(run,packet,'differences');await status(run,'differences');
  await run(()=>{document.querySelector('[data-verification-list=differences]').open=true;});
  await poll(()=>run(()=>document.querySelectorAll('[data-verification-list=differences] li').length===3),'disk differences in the card, draft and response');
  const fields=await run(()=>document.querySelector('[data-verification-list=differences]').textContent);
  assert.match(fields,/description/);assert.match(fields,/operations\[0\]\.value\.description/);assert.match(fields,/output/);
  assert.equal(await run(async()=>(await TALibraryDB.readCommittedLibrary()).library.characters[0].description),'Different stored card');
  await corrupt(win,run);await choose(run,packet,'unread');await status(run,'unread');
  assert.deepEqual(await run(()=>[document.querySelector('[data-verification-status]').getAttribute('role'),JSON.parse(sessionStorage.getItem('qa-recovery-handoff')).body]),['alert',false]);
  const old={...packet};delete old.workState;delete old.backupVersion;delete old.syncHints;
  await corrupt(win,run);await choose(run,old,'noHistory');await status(run,'matchWithLinks',{count:2});
  assert.deepEqual(await run(()=>[!!document.querySelector('[data-verification-count=drafts]'),document.querySelector('[data-restore-verification]').textContent.includes(TAUI.t('verifyRestore.works'))]),[false,true]);
  await run(async()=>{
    const lib=TAUI.state.lib;
    await TAUI.commitLibrary({...lib,characters:lib.characters.map(c=>({...c,description:'Before damage'}))});
  });
  await corrupt(win,run);
  await run(()=>{window.confirm=()=>true;document.querySelector('.recovery [data-previous]').click();});
  await status(run,'matchWithLinks',{count:2});
  assert.ok(await run(()=>document.querySelector('[data-restore-verification]').textContent.includes(TAUI.t('verifyRestore.previous'))));
  assert.equal(await run(()=>TAUI.state.lib.characters[0].description),'fixture-private-card');
  await legacy(packet);
  console.log('Startup recovery verified the chosen backup against stored works and working records, reported disk differences and read errors across reload, and covered legacy storage and previous saves.');
});
