'use strict';
const assert=require('node:assert/strict');

const deletedCardText='Only the deleted character knows about the green lamp.';
const deletedEntryText='Only the deleted world records the harbor at midnight.';
const liveCardText='The other reader keeps this manuscript.';
const liveEntryText='The other ledger opens at dawn.';
const routes={
  characters:['characters','character','[data-act=del]'],worldBooks:['lore','book','#del-book'],
  assets:['assets','asset','#del-asset'],quickReplySets:['quick','qr','#del-qr'],
};
const selector=(collection,id)=>'[data-trash-row][data-collection="'+collection+'"][data-work-id="'+id+'"]';

async function exercise({open,run,wait,click,key,download,win,peerRemove},phase) {
  async function seed() {
    await open('index');
    await run(async(cardText,entryText,siblingText,siblingEntry)=>{
      TAI18n.save({lang:'en'});
      const art=(id,color)=>{
        const canvas=document.createElement('canvas');canvas.width=5;canvas.height=4;
        const ctx=canvas.getContext('2d');ctx.fillStyle=color;ctx.fillRect(0,0,4,3);
        return {id,name:'Reading room '+String(id),kind:'avatar',mime:'image/png',dataUrl:canvas.toDataURL('image/png')};
      };
      const entry=(content)=>({id:0,stUid:0,comment:'Quay',content,keys:['harbor'],enabled:true});
      const extraEntries=Array.from({length:52},(_,i)=>({...entry('Manuscript '+i),id:i+1,stUid:i+1,comment:'Appendix '+(i+1)}));
      const lib=TAStore.verify({
        characters:[{id:0,name:'Reader',description:cardText,avatarAssetId:0,embeddedBookId:0,expressionAssetIds:[0]},
          {id:'00',name:'Reader',description:siblingText,expressionAssetIds:[]}],
        worldBooks:[{id:0,name:'Ledger',coverAssetId:0,entries:[entry(entryText),...extraEntries]},{id:'00',name:'Ledger',entries:[entry(siblingEntry)]}],
        assets:[art(0,'#915330'),art('other','#317dae')],
        quickReplySets:[{id:0,name:'Read aloud',workSource:{characterId:0,characterName:'Reader',bookId:0,bookName:'Ledger',entryIds:[0]},
          replies:[{id:0,label:'Read',message:'Please read the current page.'}]}],
        chats:[{id:'parallel',name:'Another window',messages:[{name:'Reader',mes:'A separate conversation.'}]}],
        dialogueTests:[{id:'at-quay',name:'At the quay',bookId:0,dialogue:'We reached the harbor.',budget:512,scanDepth:2,
          recursion:false,expectations:[{id:0,name:'Quay',active:true}]}],
      });
      await TAUI.commitLibrary(lib,[],true);TAUI.renderStage();
    },deletedCardText,deletedEntryText,liveCardText,liveEntryText);
  }
  async function work(collection,id) {
    const [route,field]=routes[collection];
    await run((route,field,id)=>{
      TAUI.state.query='';TAUI.state.sel[field]=id;TAUI.state.cardView='edit';TAUI.go(route);TAUI.renderStage();
    },route,field,id);
    await wait((key,id)=>TAUI.state.sel[key]===id,'open '+collection+' #'+id,field,id);
  }
  async function remove(collection,id,confirm=true) {
    await work(collection,id);await click(routes[collection][2]);
    await wait(()=>!!document.querySelector('#modal-root [data-act=yes]'),'deletion confirmation');
    await click(confirm?'#modal-root [data-act=yes]':'#modal-root [data-act=no]');
    await wait((c,id,keep)=>Boolean(TAStore.byId(TAUI.state.lib[c],id))===keep &&
      !document.querySelector('#modal-root [data-act=yes]'),'finish deleting '+collection+' #'+id,collection,id,!confirm);
  }
  async function bin(route='backup') {
    await run(route=>TAUI.go(route),route);
    await wait(()=>!!document.querySelector('[data-trash-open]'),'recycle bin entry on '+route);
    await run(()=>document.querySelector('[data-trash-open]').focus());
    await click('[data-trash-open]');
    await wait(()=>!!document.querySelector('[data-trash-list],[data-trash-empty]'),'recycle bin list');
  }
  async function close() {
    await click('[data-trash-close]');
    await wait(()=>!document.querySelector('[data-trash-panel]'),'dismiss recycle bin');
  }
  const rowCount=()=>run(()=>document.querySelectorAll('[data-trash-row]').length);
  async function details(collection,id) {
    const sel=selector(collection,id);
    await wait(s=>!!document.querySelector(s+' [data-trash-inspect]'),'listed '+collection+' #'+id,sel);
    const recordId=await run(s=>document.querySelector(s).dataset.trashRow,sel);
    await click(sel+' [data-trash-inspect]');
    await wait(id=>document.querySelector('[data-trash-detail]')?.dataset.trashDetail===id &&
      !!document.querySelector('[data-trash-restore]'),'inspect '+collection+' #'+id,recordId);
  }
  async function back() {
    await click('[data-trash-back]');await wait(()=>!!document.querySelector('[data-trash-list]'),'return to list');
  }
  async function restore(collection,id) {
    await details(collection,id);await click('[data-trash-restore]');
    await wait((c,id,s)=>!!TAStore.byId(TAUI.state.lib[c],id) && !!document.querySelector('[data-trash-list],[data-trash-empty]') &&
      !document.querySelector(s),'restore '+collection+' #'+id,collection,id,selector(collection,id));
  }
  async function blocked() {
    await wait(()=>document.querySelector('[data-trash-restore]')?.disabled &&
      !!document.querySelector('[data-trash-error]')?.textContent.trim(),'visible reason for blocked restore');
  }
  const references=()=>run(()=>{
    const lib=TAUI.state.lib,card=TAStore.byId(lib.characters,0),book=TAStore.byId(lib.worldBooks,0),reply=TAStore.byId(lib.quickReplySets,0);
    return {cardText:card?.description,bookText:book?.entries[0].content,portrait:card?.avatarAssetId,expressions:card?.expressionAssetIds,
      book:card?.embeddedBookId,cover:book?.coverAssetId,reply:reply?.workSource,caseBook:lib.dialogueTests[0]?.bookId,
      siblingCard:TAStore.byId(lib.characters,'00')?.description,siblingBook:TAStore.byId(lib.worldBooks,'00')?.entries[0].content};
  });
  async function originals() {
    assert.deepEqual(await references(),{cardText:deletedCardText,bookText:deletedEntryText,portrait:0,expressions:[0],
      book:0,cover:0,reply:{characterId:0,characterName:'Reader',bookId:0,bookName:'Ledger',entryIds:[0]},
      caseBook:0,siblingCard:liveCardText,siblingBook:liveEntryText});
  }
  async function checkExports() {
    await work('characters','00');const card=JSON.parse((await download('[data-act=json]')).bytes);
    await work('worldBooks','00');const book=JSON.parse((await download('#export-book')).bytes);
    await run(()=>TAUI.go('backup'));const backup=JSON.parse((await download('#save-backup')).bytes);
    assert.equal(card.data.description,liveCardText);assert.equal(book.entries['0'].content,liveEntryText);
    assert.ok(backup.library.characters.some(c=>c.id==='00'&&c.description===liveCardText));
    for(const data of [card,book,backup]){
      const text=JSON.stringify(data);
      for(const deleted of [deletedCardText,deletedEntryText])assert.ok(!text.includes(deleted),'deleted manuscript was exported');
    }
  }
  if(phase==='recycle-bin-delete'){
    await seed();await originals();
    await remove('characters',0,false);await originals();await bin('home');
    assert.equal(await rowCount(),0);
    assert.equal(await run(()=>document.querySelector('.nav-foot [data-trash-badge]')?.hidden),true,'sidebar trash badge hidden when empty');
    await close();
    await remove('characters',0);
    await wait(()=>document.querySelector('.nav-foot [data-trash-badge]')?.textContent==='1','sidebar trash badge updates to 1');
    await bin('home');assert.equal(await rowCount(),1);
    assert.ok(await run(s=>!!document.querySelector(s),selector('characters',0)));await close();
    await click('.toast:not(.toast-leaving)[data-toast-id="removed-characters-0"] .toast-action');
    await wait(()=>TAUI.state.lib.characters.some(c=>c.id===0),'toast restored the deleted character');
    await originals();await bin();assert.equal(await rowCount(),0);await close();
    await remove('characters',0);await remove('worldBooks',0);await remove('assets',0);
    await wait(()=>document.querySelector('.nav-foot [data-trash-badge]')?.textContent==='3','sidebar trash badge updates to 3');
    await checkExports();await bin('home');assert.equal(await rowCount(),3);
    for(const c of ['characters','worldBooks','assets'])assert.ok(await run(s=>!!document.querySelector(s),selector(c,0)));
    await close();console.log('Verified editor deletions, toast undo, same-name manuscripts and portable exports before process exit.');
    return;
  }
  assert.equal(phase,'recycle-bin-restart');
  await open('backup');await bin();assert.equal(await rowCount(),3);
  await details('characters',0);await blocked();await click('[data-trash-retry]');await blocked();await back();
  await details('worldBooks',0);await blocked();
  assert.ok(await run(()=>document.querySelector('[data-trash-related]').innerText.includes('Quay')));
  await click('[data-trash-more=entries]');
  assert.ok(await run(()=>document.querySelector('[data-trash-related]').innerText.includes('Appendix 52')));
  await back();await details('assets',0);
  await wait(()=>document.querySelector('[data-trash-detail] img')?.naturalWidth===5,'deleted portrait preview');
  await back();
  await restore('assets',0);await restore('worldBooks',0);await restore('characters',0);
  await originals();assert.equal(await rowCount(),0);await close();

  await remove('assets',0);
  await work('assets','other');
  await run(()=>{const target=document.querySelector('#as-avatar');target.value='0';target.dispatchEvent(new Event('change',{bubbles:true}));});
  await click('#set-avatar');assert.ok(await run(()=>TAUI.flush()));
  await bin();await details('assets',0);await blocked();
  assert.deepEqual(await run(()=>{const l=TAUI.state.lib;return [l.assets.some(a=>a.id===0),
    TAStore.byId(l.characters,0).avatarAssetId,TAStore.byId(l.worldBooks,0).coverAssetId];}),[false,'other',null]);
  await close();
  await work('characters',0);
  await run(()=>{const input=document.querySelector('#char-form [data-field=avatarAssetId]');input.value='';input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));});
  assert.ok(await run(()=>TAUI.flush()));
  await bin();await restore('assets',0);await originals();await close();

  await remove('quickReplySets',0);await remove('characters','00');await remove('characters',0);await bin('home');
  assert.equal(await rowCount(),3);
  const twinLabels=await run(()=>[...document.querySelectorAll('[data-trash-row][data-collection=characters]')].map(el=>el.innerText));
  assert.ok(twinLabels.every(text=>text.includes('Reader')));assert.notEqual(twinLabels[0],twinLabels[1]);
  await restore('characters',0);
  assert.equal(await rowCount(),2);await win.setContentSize(390,720);
  await details('quickReplySets',0);await click('[data-trash-purge]');
  await wait(()=>!!document.querySelector('[data-trash-confirm]'),'permanent deletion confirmation');
  assert.ok(await run(()=>{const p=document.querySelector('[data-trash-panel]'),r=p.getBoundingClientRect();
    return r.left>=-1 && r.right<=innerWidth+1 && document.activeElement?.matches('[data-trash-cancel]');}));
  await click('[data-trash-cancel]');
  await wait(()=>!!document.querySelector('[data-trash-purge]'),'cancel permanent deletion');
  await click('[data-trash-purge]');await click('[data-trash-confirm]');
  await wait(s=>!!document.querySelector('[data-trash-list]')&&!document.querySelector(s),'one permanently deleted entry',selector('quickReplySets',0));
  assert.equal(await rowCount(),1);
  await close();
  // Populate more than one page through the same durable deletion transaction.
  await run(async()=>{
    const extra=Array.from({length:51},(_,i)=>({id:'archive-'+i,name:'Archive '+i,messages:[]}));
    await TAUI.commitLibrary({...TAUI.state.lib,chats:[...TAUI.state.lib.chats,...extra]});
    for(const chat of extra){
      const lib=TAUI.state.lib,plan=TALibraryActions.plan(lib,'chats',chat.id),result=TALibraryActions.remove(lib,plan);
      await TAUI.commitLibrary(result.library,[],false,null,{trash:{add:result.trash}});
    }
  });
  await bin('home');assert.equal(await rowCount(),50);
  await click('[data-trash-more=summaries]');assert.equal(await rowCount(),52);
  await close();await bin();assert.equal(await rowCount(),50);
  await click('[data-trash-clear]');await click('[data-trash-cancel]');await wait(()=>!!document.querySelector('[data-trash-list]'),'cancel clear');
  assert.equal(await rowCount(),50);await click('[data-trash-clear]');
  assert.ok(await run(()=>document.querySelector('[data-trash-confirmation]').innerText.includes('52')));
  await click('[data-trash-more=confirmation]');
  assert.equal(await run(()=>document.querySelectorAll('[data-trash-confirmation] li').length),52);
  if(peerRemove)await peerRemove();
  await click('[data-trash-confirm]');
  if(peerRemove){
    await wait(s=>!!document.querySelector(s) && document.querySelectorAll('[data-trash-row]').length===1,
      'a concurrent deletion survives an earlier clear confirmation',selector('chats','parallel'));
    await click('[data-trash-clear]');await click('[data-trash-confirm]');
  }
  await wait(()=>!!document.querySelector('[data-trash-empty]'),'empty after confirmed clear');
  assert.deepEqual(await run(()=>{const l=TAUI.state.lib;return [l.characters.map(c=>c.id),l.worldBooks.map(b=>b.id),l.assets.map(a=>a.id),l.quickReplySets.length];}),[[0],[0,'00'],[0,'other'],0]);
  await key('Escape');await wait(()=>!document.querySelector('[data-trash-panel]'),'keyboard dismissal');
  await wait(()=>document.activeElement?.matches('[data-trash-open]'),'return keyboard focus to recycle bin entry');

  if(peerRemove){
    await open('backup');
    assert.equal(await run(()=>TAUI.state.lib.chats.length),0,'reopening loads the deletion committed in the other window');
  }
  await remove('assets','other');await remove('worldBooks','00');
  await run(async()=>{
    const summary=(await TAStore.listTrash()).find(r=>r.collection==='assets'&&r.workId==='other');
    const tx=TALibraryDB.database().transaction('library','readwrite');
    const finished=new Promise((ok,no)=>{tx.oncomplete=ok;tx.onabort=()=>no(tx.error);});
    tx.objectStore('library').delete(['trashReceipt',summary.id]);await finished;
  });
  await bin();await click(selector('assets','other')+' [data-trash-inspect]');
  await wait(()=>!!document.querySelector('[data-trash-error]')?.textContent.trim() &&
    !!document.querySelector('[data-trash-purge]'),'readable error and single-item removal for a damaged record');
  assert.ok(await run(()=>!document.querySelector('[data-trash-restore]') || document.querySelector('[data-trash-restore]').disabled));
  await click('[data-trash-purge]');await click('[data-trash-confirm]');
  await wait(s=>!!document.querySelector(s) && document.querySelectorAll('[data-trash-row]').length===1,
    'removing the damaged receipt keeps healthy entries',selector('worldBooks','00'));
  await restore('worldBooks','00');await close();
  await run(async()=>{
    const lib=TAUI.state.lib;
    await TAUI.commitLibrary({...lib,quickReplySets:[...lib.quickReplySets,{id:'saved-reply',name:'From the backup',
      replies:[{id:0,label:'Read',message:'A saved line from the downloaded archive.'}]}]});
    TAUI.go('backup');
  });
  const portable=(await download('#save-backup')).bytes.toString('utf8');
  assert.equal(JSON.parse(portable).backupVersion,2);
  await remove('quickReplySets','saved-reply');
  const deletedId=await run(async()=>(await TAStore.listTrash()).find(row=>row.collection==='quickReplySets'&&row.workId==='saved-reply').id);
  await run(async()=>{
    const lib=TAUI.state.lib;await TAUI.commitLibrary({...lib,chats:[...lib.chats,{id:'after-backup',name:'Local only',messages:[]}]});
    TAUI.go('backup');
  });
  async function reviewDownloaded(){
    await run(text=>{
      const original=TAUI.pickFile;
      TAUI.pickFile=async()=>{TAUI.pickFile=original;return new File([text],'downloaded-library.json',{type:'application/json'});};
    },portable);
    await click('#load-backup');await wait(()=>!!document.querySelector('#modal-root [data-act=replace]'),'restore preview for the downloaded whole library');
    assert.ok(await run(()=>{const d=document.querySelector('#modal-root [role=dialog]');return d.innerText.includes(TAUI.t('trash.resetWarning')) &&
      !!d.querySelector('[data-act=merge]') && !!d.querySelector('[data-act=no]');}));
  }
  async function backupState(){
    return run(async()=>({bin:(await TAStore.listTrash()).map(r=>r.id),hasReply:!!TAStore.byId(TAUI.state.lib.quickReplySets,'saved-reply'),
      localChat:!!TAStore.byId(TAUI.state.lib.chats,'after-backup')}));
  }
  await reviewDownloaded();await click('#modal-root [data-act=no]');
  assert.deepEqual(await backupState(),{bin:[deletedId],hasReply:false,localChat:true});
  await reviewDownloaded();await click('#modal-root [data-act=merge]');
  await wait(()=>!!TAStore.byId(TAUI.state.lib.quickReplySets,'saved-reply')&&!!document.querySelector('[data-restore-verification]'),'confirmed whole-library merge');
  assert.deepEqual(await backupState(),{bin:[deletedId],hasReply:true,localChat:true});
  await bin();await details('quickReplySets','saved-reply');await blocked();await close();
  await reviewDownloaded();await click('#modal-root [data-act=no]');
  assert.deepEqual(await backupState(),{bin:[deletedId],hasReply:true,localChat:true});
  await reviewDownloaded();await click('#modal-root [data-act=replace]');
  await wait(()=>!TAStore.byId(TAUI.state.lib.chats,'after-backup')&&!!document.querySelector('[data-restore-verification]'),'confirmed whole-library replacement');
  await open('backup');assert.deepEqual(await backupState(),{bin:[],hasReply:true,localChat:false});
  console.log('Verified recovery after process restart, references, conflict retry, pagination, keyboard use, damaged records and real backup merge, cancel and replace.');
}

module.exports=exercise;
if(process.versions.electron)require('./desktop-fixture.cjs')('recycle-bin',async context=>{
  async function peerRemove(){
    const path=require('node:path'),{BrowserWindow}=require('electron'),{poll,waitForWorkbench}=require('./desktop-readiness.cjs');
    const peer=new BrowserWindow({show:false,webPreferences:{session:context.win.webContents.session,contextIsolation:true,nodeIntegration:false}});
    const run=(fn,...args)=>peer.webContents.executeJavaScript('('+fn.toString()+')(...'+JSON.stringify(args)+')',true);
    try{
      await peer.loadFile(path.join(__dirname,'..','chat.html'));await waitForWorkbench(run,'chat');
      await run(()=>document.querySelector('#del-chat').click());
      await poll(()=>run(()=>!!document.querySelector('#modal-root [data-act=yes]')),'confirmation in the second window');
      await run(()=>document.querySelector('#modal-root [data-act=yes]').click());
      await poll(()=>run(()=>TAUI.state.lib.chats.length===0),'deletion in the second window');
    }finally{peer.destroy();}
  }
  return exercise({...context,peerRemove},process.env.QUILVORI_TEST_PHASE);
});
