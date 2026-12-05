'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path');
const {ipcMain}=require('electron');
const suite=require('./desktop-fixture.cjs');

suite('sync-bulk-choices',async({open,run,wait,click,input,file,download,win})=>{
  const confirm='[data-act=sync-apply]',cancel='[data-act=no]';
  const local='[data-sync-all=local]',disk='[data-sync-all=disk]';
  const modal=()=>wait(()=>!!document.querySelector('[data-sync-review]'),'file comparison');
  const done=()=>wait(()=>!document.querySelector('#modal-root.show') && !!document.querySelector('[data-sync-open]:enabled'),'sync finished');
  const counts=()=>run(()=>{const status=document.querySelector('[data-sync-summary]'),d=status.dataset;
    const local=Number(d.local),disk=Number(d.disk),remaining=Number(d.remaining);
    if(status.textContent!==TAUI.t('sync.counts',{total:local+disk+remaining,local,disk,remaining}))throw Error('Visible counts do not match the decisions');
    return [local,disk,remaining,document.querySelector('[data-act=sync-apply]').disabled];});
  const pages=()=>run(()=>{
    const previous=document.querySelector('[data-sync-page=previous]'),next=document.querySelector('[data-sync-page=next]');
    while(!previous.disabled)previous.click();
    const results=[];
    for(let page=0;page<10;page++){
      results.push(Array.from(document.querySelectorAll('[data-sync-choice]'),el=>({key:el.dataset.syncChoice,value:el.value,kind:el.closest('section').dataset.syncKind})));
      if(next.disabled)return results;next.click();
    }
    throw Error('Comparison pager did not reach the final page');
  });
  const choose=(key,side)=>run((key,side)=>{
    const previous=document.querySelector('[data-sync-page=previous]'),next=document.querySelector('[data-sync-page=next]');
    while(!previous.disabled)previous.click();
    for(let page=0;page<10;page++){
      const select=Array.from(document.querySelectorAll('[data-sync-choice]')).find(el=>el.dataset.syncChoice===key);
      if(select){select.value=side;if(select.value!==side)throw Error('Side unavailable for '+key);
        select.dispatchEvent(new Event('change',{bubbles:true}));return;}
      if(next.disabled)break;next.click();
    }
    throw Error('Missing sync row '+key);
  },key,side);
  const snapshot=kind=>run(async kind=>{
    const read=await TALibraryDB.readCommittedLibrary(),work=TAStore.byId(read.library[kind],0);
    const binding=await TALibraryDB.workBinding(kind,0),history=await TAHistory.list(kind,0);
    return {revision:read.revision,work,book:kind==='characters'?TAStore.byId(read.library.worldBooks,work.embeddedBookId):null,
      bindingStamp:binding?.stamp,history:history.map(row=>row.seq)};
  },kind);
  function ids(values){return values.map(row=>Number(row.id ?? row.uid));}
  const profile=process.env.QUILVORI_TEST_PROFILE;
  const cardName='Lantern.json',cardPath=path.join(profile,cardName);
  const entries=Array.from({length:41},(_,id)=>({id,keys:['gate'+id],content:'Base '+id,enabled:true}));
  const baseCard={spec:'chara_card_v2',spec_version:'2.0',data:{name:'Lantern',description:'Base description',scenario:'Base scene',
    character_book:{name:'Harbor',entries},extensions:{preserved:'local test edition'}}};
  await open('characters');await run(async raw=>{
    TAI18n.save({lang:'en'});const lib=TAStore.emptyLibrary(),{book,...draft}=TAFormats.cardToCharacter(raw);
    const guide=TAFolderImport.makeBook(book,'Harbor',true);guide.id=0;
    lib.characters=[{...draft,id:0,embeddedBookId:0,expressionAssetIds:[]}];lib.worldBooks=[guide];
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);TAUI.openAddress('characters.html#0');
  },baseCard);
  async function compareCard(){await file(JSON.parse(await fs.readFile(cardPath,'utf8')),cardName);await click('[data-card-sync] [data-sync-open]');await modal();}
  await fs.writeFile(cardPath,JSON.stringify(baseCard));await compareCard();await click(confirm);await done();
  const changedCard=structuredClone(baseCard);changedCard.data.description='File description';changedCard.data.scenario='File scene';
  for(const spec of changedCard.data.character_book.entries)spec.content='File '+spec.id;
  const originalBytes=Buffer.from(JSON.stringify(changedCard,null,2)+'\n');await fs.writeFile(cardPath,originalBytes);
  const beforeCard=await snapshot('characters');await compareCard();
  assert.deepEqual(await counts(),[0,43,0,false],'one-sided changes have defaults and both bulk actions');
  const cardPages=await pages();assert.deepEqual(cardPages.map(group=>group.length),[16,16,11]);
  assert.ok(cardPages.flat().every(row=>row.kind==='disk' && row.value==='disk'));
  await click('[data-sync-kind] summary');
  const expanded=await run(()=>document.querySelector('[data-sync-kind] details[open] summary').textContent);
  await click(local);assert.deepEqual(await counts(),[43,0,0,false]);
  assert.equal(await run(()=>document.querySelector('[data-sync-kind] details[open] summary')?.textContent),expanded,'bulk choice retains the open field on page three');
  assert.ok((await pages()).flat().every(row=>row.value==='local'),'the last page changes outer card fields and every embedded entry');
  await click(disk);assert.deepEqual(await counts(),[0,43,0,false]);
  const downloads=[];const track=(_event,item)=>downloads.push(item.getFilename());win.webContents.session.on('will-download',track);
  try{await click(cancel);await done();assert.deepEqual(downloads,[]);}finally{win.webContents.session.removeListener('will-download',track);}
  assert.deepEqual(await snapshot('characters'),beforeCard);assert.deepEqual(await fs.readFile(cardPath),originalBytes);

  await compareCard();await click(local);
  const embeddedKey=cardPages.at(-1).find(row=>JSON.parse(row.key)[0]==='character_book').key;
  const entryId=Number(JSON.parse(embeddedKey)[2]);
  await choose(JSON.stringify(['scenario']),'disk');await choose(embeddedKey,'disk');
  assert.deepEqual(await counts(),[41,2,0,false]);
  const merged=await download(confirm);await done();assert.equal(merged.filename,cardName);
  const output=JSON.parse(merged.bytes).data,expectedBodies=entries.map(row=>(row.id===entryId?'File ':'Base ')+row.id);
  assert.equal(output.description,'Base description');assert.equal(output.scenario,'File scene');
  assert.deepEqual(output.extensions,baseCard.data.extensions);assert.deepEqual(ids(output.character_book.entries),ids(entries));
  assert.deepEqual(output.character_book.entries.map(row=>row.content),expectedBodies);
  const localCard=await snapshot('characters');assert.equal(localCard.work.description,output.description);assert.equal(localCard.work.scenario,output.scenario);
  assert.deepEqual(localCard.book.entries.map(row=>row.content),expectedBodies);
  assert.deepEqual(await fs.readFile(cardPath),originalBytes,'Web exports a separate merged file');

  // Use the production preload and native World Info file journal; replace just the operating-system picker.
  const worldPath=path.join(profile,'Harbor.json'),baseWorld={name:'Harbor',entries:{},extensions:{edition:1}};
  for(let uid=0;uid<43;uid++)baseWorld.entries[uid]={uid,comment:'Quay '+uid,content:'Base '+uid,key:['quay'+uid]};
  await fs.writeFile(worldPath,JSON.stringify(baseWorld));
  const {createWorldSync}=require('../electron/world-sync'),{createCardSync}=require('../electron/card-sync'),{targetAliases}=require('../electron/sync-file');
  const services={worldBooks:createWorldSync(profile),characters:createCardSync(profile)};
  let writes=0;
  const handlers={
    'restore-points:status':()=>({enabled:false,points:[]}),
    'world-sync:pick':()=>services.worldBooks.bind(worldPath),
    'world-sync:read':target=>services.worldBooks.read(target),
    'world-sync:write':(...args)=>{writes++;return services.worldBooks.write(...args);},
    'sync-directory:aliases':(kind,target)=>targetAliases(services,kind,target),
  };
  for(const [channel,handle] of Object.entries(handlers))ipcMain.handle(channel,async(event,...args)=>{
    assert.equal(event.sender,win.webContents);return {ok:true,value:await handle(...args)};
  });
  ipcMain.handle('folders:get',()=>({}));
  const preload=win.webContents.session.registerPreloadScript({type:'frame',filePath:path.join(__dirname,'..','electron','preload.js')});
  try{
    await open('lore');assert.ok(await run(()=>!!window.nijanDesktop?.worldSyncWrite));
    await run(async raw=>{
      const book=TAFolderImport.makeBook(raw,'Harbor');book.id=0;
      const lib=TAStore.emptyLibrary();lib.worldBooks=[book];await TAUI.commitLibrary(TAStore.verify(lib),[],true);TAUI.openAddress('lore.html#0');
    },baseWorld);
    const compareWorld=async()=>{await click('[data-world-sync] [data-sync-open]');await modal();};
    await compareWorld();await click(confirm);await done();assert.equal(writes,0);
    const startingBytes=await fs.readFile(worldPath);
    for(const uid of [0,3,6,9]){
      await run(uid=>{const book=TAUI.state.lib.worldBooks[0],entry=book.entries.find(row=>row.stUid===uid);
        TAUI.openAddress(TASearch.href({kind:'entry',id:entry.id,parentId:book.id,field:'content'}));},uid);
      await input('#lore-editor [data-field=content]','Local '+uid);
    }
    assert.ok(await run(()=>TAUI.flush()));const fourLocal=await snapshot('worldBooks');
    await compareWorld();assert.deepEqual(await counts(),[4,0,0,false]);await click(disk);assert.deepEqual(await counts(),[0,4,0,false]);
    assert.ok((await pages()).flat().every(row=>row.kind==='local' && row.value==='disk'));
    await click(cancel);await done();assert.equal(writes,0);
    assert.deepEqual(await snapshot('worldBooks'),fourLocal);assert.deepEqual(await fs.readFile(worldPath),startingBytes);
    await run(async()=>{
      const book=TAUI.state.lib.worldBooks[0];for(const row of book.entries)if(row.stUid%3!==1)row.content='Local '+row.stUid;
      TAUI.markDirty('worldBooks',0);if(!await TAUI.flush())throw Error('Could not save local edition');TAUI.renderStage();
    });
    const incoming=structuredClone(baseWorld);for(const row of Object.values(incoming.entries))if(row.uid%3!==0)row.content='File '+row.uid;
    const worldBytes=Buffer.from(JSON.stringify(incoming,null,2)+'\n');await fs.writeFile(worldPath,worldBytes);
    const beforeWorld=await snapshot('worldBooks');await compareWorld();assert.deepEqual(await counts(),[15,14,14,true]);
    const initial=await pages();assert.deepEqual(initial.map(group=>group.length),[16,16,11]);
    const scope=mode=>run(mode=>{const el=document.querySelector('[data-sync-bulk-scope]');el.value=mode;
      if(el.value!==mode)throw Error('Unavailable scope '+mode);el.dispatchEvent(new Event('change',{bubbles:true}));},mode);
    await scope('conflicts');await click(disk);assert.deepEqual(await counts(),[15,28,0,false]);
    assert.ok((await pages()).flat().every(row=>row.value===(row.kind==='local'?'local':'disk')));
    await scope('all');await click(local);assert.deepEqual(await counts(),[43,0,0,false]);
    assert.ok((await pages()).flat().every(row=>row.value==='local'));await click(cancel);await done();
    assert.equal(writes,0);assert.deepEqual(await snapshot('worldBooks'),beforeWorld);assert.deepEqual(await fs.readFile(worldPath),worldBytes);

    await compareWorld();await click(disk);
    const worldKey=id=>JSON.stringify(['entries',String(id),'content']);await choose(worldKey(2),'local');await choose(worldKey(42),'local');
    assert.deepEqual(await counts(),[2,41,0,false]);await click(confirm);await done();assert.equal(writes,1);
    const expectedWorld=structuredClone(incoming);for(const id of [2,42])expectedWorld.entries[id].content='Local '+id;
    assert.deepEqual(JSON.parse(await fs.readFile(worldPath,'utf8')),expectedWorld);
    await open('lore');const stored=await snapshot('worldBooks');assert.deepEqual(stored.work.entries.map(row=>row.content),Object.values(expectedWorld.entries).map(row=>row.content));
    assert.notEqual(stored.bindingStamp,beforeWorld.bindingStamp);assert.ok(stored.history.length>beforeWorld.history.length);
  }finally{
    win.webContents.session.unregisterPreloadScript(preload);
    for(const channel of [...Object.keys(handlers),'folders:get'])ipcMain.removeHandler(channel);
  }
  console.log('Bulk sync choices cover all three pages, one-sided defaults, conflicts, field overrides, cancel, Web card exports and native book write-back.');
});
