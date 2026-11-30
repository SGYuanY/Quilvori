import assert from 'node:assert/strict';
import {mkdir,readFile,readdir,realpath,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');

// A real browser file selection supplies File objects, relative names and the
// original onChange event to the shipped directory picker.
async function chooseDirectory(page,folder) {
  await page.send('Page.enable');
  await page.send('DOM.enable');
  await page.send('Page.setInterceptFileChooserDialog',{enabled:true});
  let listener,timer;
  const opened=new Promise((resolve,reject)=>{
    timer=setTimeout(()=>reject(Error('The browser did not open the overview directory picker')),10000);
    listener=event=>{
      const packet=JSON.parse(event.data);
      if(packet.method==='Page.fileChooserOpened')resolve(packet.params);
    };
    page.socket.addEventListener('message',listener);
  });
  try{
    const [,picker]=await Promise.all([page.send('Runtime.evaluate',{
      expression:'document.querySelector(\'[data-overview-pick="directory"]\').click()',userGesture:true,
    }),opened]);
    assert.ok(picker.backendNodeId,'native directory input');
    await page.send('DOM.setFileInputFiles',{backendNodeId:picker.backendNodeId,files:[folder]});
  }finally{
    clearTimeout(timer);page.socket.removeEventListener('message',listener);
    await page.send('Page.setInterceptFileChooserDialog',{enabled:false});
  }
}
async function settled({until,read}){
  await until(()=>read(()=>{
    const panel=document.querySelector('[data-sync-overview]');
    const alert=panel?.querySelector('[data-overview-status][role=alert]');
    if(alert)throw Error(alert.textContent);
    return panel && !panel.hasAttribute('aria-busy') && !panel.querySelector('[data-overview-refresh]').disabled &&
      !!panel.querySelector('[data-overview-work]');
  }),'the finished collection sync overview');
}
async function selectWork(ctx,kind,id,term){
  const {read,until}=ctx;
  await read((id,kind,query)=>{
    const input=document.querySelector('[data-overview-search]');input.value=query;input.dispatchEvent(new Event('input'));
    const row=[...document.querySelectorAll('[data-overview-work]')].find(b=>b.dataset.kind===kind&&b.dataset.overviewWork===String(id));
    if(!row)throw Error('Work missing from overview: '+id);
    row.click();
  },id,kind,term);
  return until(()=>read((id,kind)=>{
    const row=[...document.querySelectorAll('[data-overview-work]')].find(b=>b.dataset.kind===kind&&b.dataset.overviewWork===String(id));
    const pane=document.querySelector('.file-overview-detail');
    if(!row || !pane || pane.hidden)return null;
    return {status:row.dataset.status,name:row.querySelector('small')?.textContent || ''};
  },id,kind),'the selected overview work');
}
const savedState=read=>read(async()=>{
  const db=TALibraryDB,saved=await db.workingState(true),inventory=await db.syncInventory();
  const {updatedAt,...meta}=saved.library.meta;
  return {revision:await db.assertCurrent(),updatedAt,content:await TAFileSync.jsonHash([{...saved.library,meta},saved.state]),
    bindings:await TAFileSync.jsonHash(inventory.bindings)};
});

export async function verifySyncOverview(ctx,{scratch,profile,tavern,web,mode,card,world,extraWorld}) {
  const {read,click,until,page}=ctx;
  const layout=tavern?path.dirname(tavern.worlds):scratch;
  const scratchPath=await realpath(scratch),realLayout=await realpath(layout);
  const relative=path.relative(scratchPath,realLayout);
  assert.ok(!relative.startsWith('..')&&!path.isAbsolute(relative),'use a disposable SillyTavern profile');
  const worldName=world.name+'.json',worldSlot=path.join(layout,'worlds',worldName);
  const cards=path.join(layout,'characters'),cardSlot=path.join(cards,card.filename);
  const sibling=(await readdir(cards)).find(n=>n.startsWith(path.parse(card.filename).name+' ')&&n.endsWith('.png'));
  assert.ok(sibling,'the same-name character fixture exists');
  const {cardId,worldId,extra,grants}=await read(async(filename,worldName,extraName)=>{
    const lib=TAUI.state.lib,inventory=await TALibraryDB.syncInventory();
    const card=inventory.bindings.find(row=>row.kind==='characters' && row.record.name===filename);
    const book=inventory.bindings.find(row=>row.kind==='worldBooks' && row.record.name===worldName);
    const extra=lib.worldBooks.find(b=>b.name===extraName);
    return {cardId:card.id,worldId:book.id,extra:{id:extra.id,raw:TAFormats.bookToWorldInfo(extra)},
      grants:[card.record.target ?? null,book.record.target ?? null]};
  },card.filename,worldName,extraWorld);
  const original=await readFile(worldSlot),ours=await readFile(cardSlot),siblingBytes=await readFile(path.join(cards,sibling));
  if(!web)assert.ok(grants.every(value=>typeof value==='string'&&value.length>0),'preselected native grants');
  const receiptFiles=web?[]:[path.join(profile,'card-sync',grants[0]+'.json'),path.join(profile,'world-sync',grants[1]+'.json')];
  const receipts=await Promise.all(receiptFiles.map(file=>readFile(file)));
  const amended=structuredClone(world);amended.entries[0].content='This external tide reading is visible only in the overview test.';
  const external=Buffer.from(JSON.stringify(amended,null,2));
  const copy=path.join(scratch,'overview-user');
  if(mode==='edit'&&web){
    await mkdir(path.join(copy,'worlds'),{recursive:true});await mkdir(path.join(copy,'characters'));
    await writeFile(path.join(copy,'worlds',worldName),external);
    await writeFile(path.join(copy,'worlds',extraWorld+'.json'),JSON.stringify(extra.raw));
    await writeFile(path.join(copy,'characters',card.filename),ours);await writeFile(path.join(copy,'characters',sibling),siblingBytes);
  }
  if(mode==='edit'&&!web)await writeFile(worldSlot,external);
  try{
    const before=await savedState(read);
    await read(()=>TAUI.go('home'));await click('[data-sync-overview-open]');await settled(ctx);
    if(mode==='reopen'&&web){
      const row=await selectWork(ctx,'worldBooks',extra.id,extraWorld);
      assert.equal(row.status,'unchecked','web relinking persisted on the device, while its chosen File objects expired');
      assert.ok(row.name.includes(extraWorld+'.json'));
    }else{
      if(web)await chooseDirectory(page,copy);
      else await click('[data-overview-refresh]');
      await settled(ctx);
      const book=await selectWork(ctx,'worldBooks',worldId,world.name);
      assert.equal(book.status,mode==='reopen'?'matched':web?'first':'disk');
      if(mode==='edit')await until(()=>read(text=>document.querySelector('.file-overview-excerpt')?.textContent===text,amended.entries[0].content),'the current external world-book passage');
      const main=await selectWork(ctx,'characters',cardId,card.name);
      assert.equal(main.status,'matched');assert.ok(main.name.includes(card.filename));
      await until(()=>read(f=>document.querySelector('[data-overview-candidate]')?.selectedOptions[0]?.textContent.startsWith(f+' · '),card.filename),'the verified original character filename');
      if(web){
        assert.ok(await read(name=>{const select=document.querySelector('[data-overview-candidate]');
          const option=[...select.options].find(c=>c.textContent.startsWith(name+' · '));
          if(!option)return false;select.value=option.value;select.dispatchEvent(new Event('change'));return true;
        },sibling),'the same-name sibling is selectable');
        await until(()=>read(()=>document.querySelector('.file-overview-excerpt')?.textContent==='A separate card with the same display name.'),'the sibling manuscript preview');
      }else {
        const peek=await read(async token=>{const slot=await TASyncDirectory.peekBound('characters',token);return {hash:slot.hash,pending:slot.pending};},grants[0]);
        assert.deepEqual(peek,{hash:hash(ours),pending:false});
      }
    }
    assert.deepEqual(await savedState(read),before,'browsing candidates does not write manuscripts or device bindings');
    if(mode==='edit'&&web){
      const candidate=await selectWork(ctx,'worldBooks',extra.id,extraWorld);assert.equal(candidate.status,'first');
      await until(()=>read(()=>!!document.querySelector('[data-overview-link]:not(:disabled)')),'explicitly linking an unbound book');
      await click('[data-overview-link]');
      await until(()=>read(async(id,expected)=>{const r=await TALibraryDB.worldBinding(id);return !!r && r.target===null && r.name===expected;},extra.id,extraWorld+'.json'),'the confirmed Web file link');
      await settled(ctx);
      const after=await savedState(read);
      assert.equal(after.content,before.content,'relinking changes only device metadata');
      assert.deepEqual(await readFile(path.join(copy,'worlds',worldName)),external);
      assert.deepEqual(await readFile(path.join(copy,'worlds',extraWorld+'.json'),'utf8'),JSON.stringify(extra.raw));
      assert.deepEqual(await readFile(path.join(copy,'characters',card.filename)),ours);
      assert.deepEqual(await readFile(path.join(copy,'characters',sibling)),siblingBytes);
    }
    await click('#modal-root [data-act=close]');await until(()=>read(()=>!document.querySelector('[data-sync-overview]') &&
      !!document.querySelector('.collection-home')),'return from the sync overview to the collection');
    assert.deepEqual(await readFile(worldSlot),!web&&mode==='edit'?external:original);
    assert.deepEqual(await readFile(cardSlot),ours);assert.deepEqual(await readFile(path.join(cards,sibling)),siblingBytes);
    assert.deepEqual(await Promise.all(receiptFiles.map(file=>readFile(file))),receipts,'read-only native journal observation');
    console.log('Verified the shipped collection sync overview '+(web?'with the selected browser files':'using real native grants and read-only receipts')+' during '+mode+'.');
  }finally{
    if(mode==='edit'&&!web)await writeFile(worldSlot,original);
  }
}
