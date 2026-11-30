import assert from 'node:assert/strict';
import {createHash,webcrypto} from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import vm from 'node:vm';
import directoryFiles from '../electron/sync-directory.js';
import cardFiles from '../electron/card-sync.js';
import worldFiles from '../electron/world-sync.js';

const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const world=Buffer.from(JSON.stringify({entries:{0:{uid:0,key:['quay'],content:'Original tide table.'}}}));
const card=Buffer.from(JSON.stringify({spec:'chara_card_v2',spec_version:'2.0',data:{name:'Harbor',description:'Fixture'}}));
async function write(root,rel,bytes) {
  const file=path.join(root,rel);
  await fs.mkdir(path.dirname(file),{recursive:true});
  await fs.writeFile(file,bytes);
  return file;
}
async function fixture(t) {
  const parent=await fs.realpath(os.tmpdir()),temp=await fs.mkdtemp(path.join(parent,'quilvori-directory-'));
  t.after(async()=>{
    const checked=await fs.realpath(temp);
    assert.equal(path.dirname(checked),parent);assert.ok(path.basename(checked).startsWith('quilvori-directory-'));
    await fs.rm(checked,{recursive:true,force:true,maxRetries:5,retryDelay:100});
  });
  const profile=path.join(temp,'workbench'),source=path.join(temp,'default-user');
  await fs.mkdir(profile);
  const file=await write(source,'worlds/Tide.json',world);
  await write(source,'characters/Tide.json',card);await write(source,'chats/Tide/chat.jsonl','{}');
  await write(source,'worlds/nested/draft.json',world);await write(source,'settings.json','{}');
  const services={characters:cardFiles.createCardSync(profile),worldBooks:worldFiles.createWorldSync(profile)};
  return {profile,source,file,services,temp,adapter:directoryFiles.createSyncDirectory(services)};
}
const find=(selection,kind)=>selection.files.find(file=>file.kind===kind).key;
test('a prior picker spelling still hands the actual directory entry to the editor',async t=>{
  const {source,file,services,adapter}=await fixture(t),spelling=path.join(path.dirname(file),'TIDE.JSON');
  let alias=true;
  try{await fs.stat(spelling);}catch(error){
    if(error.code!=='ENOENT')throw error;
    alias=false;await fs.writeFile(spelling,world);
  }
  const record=await services.worldBooks.bind(spelling);
  const stored=await services.worldBooks.location(record.target);
  assert.equal(path.basename(stored.file),alias?'Tide.json':'TIDE.JSON');
  const originalPick=await adapter.select('worldBooks',[spelling]);
  assert.equal(await adapter.locate(originalPick.scope,'worldBooks',record.target),find(originalPick,'worldBooks'));
  const single=await adapter.select('worldBooks',[file]);
  assert.equal(await adapter.locate(single.scope,'worldBooks',record.target),alias?find(single,'worldBooks'):null);
  const directory=await adapter.select('directory',[source]);
  const name=alias?'Tide.json':'TIDE.JSON';
  const entry=directory.files.find(row=>row.kind==='worldBooks' && row.name===name);
  assert.equal(await adapter.locate(directory.scope,'worldBooks',record.target),entry.key);
  await adapter.read(directory.scope,entry.key);
  const link=await adapter.confirm(directory.scope,entry.key,digest(world));
  assert.equal(link.name,name);assert.equal(link.target,record.target);
});
test('selected profile candidates expose basenames, read without grants, and confirm only the reviewed file',async t=>{
  const {source,profile,file,services,adapter,temp}=await fixture(t);
  const selected=await adapter.select('directory',[source]),book=find(selected,'worldBooks'),character=find(selected,'characters');
  assert.deepEqual(selected.files.map(f=>[f.kind,f.name]),[['characters','Tide.json'],['worldBooks','Tide.json']]);
  assert.equal(selected.files.every(f=>Object.keys(f).sort().join(',')==='key,kind,name'),true);
  assert.ok(!JSON.stringify(selected).includes(temp));
  await assert.rejects(adapter.confirm(selected.scope,book,digest(world)),{code:'sync.directoryStale'});
  assert.deepEqual(await adapter.read(selected.scope,book),world);
  assert.deepEqual(await adapter.read(selected.scope,character),card);
  assert.deepEqual(await fs.readdir(profile),[]);
  await assert.rejects(adapter.peek('worldBooks','invalid'),{code:'world-sync-unbound'});
  assert.deepEqual(await fs.readdir(profile),[]);
  const link=await adapter.confirm(selected.scope,book,digest(world));
  assert.deepEqual(Object.keys(link).sort(),['hash','name','target']);
  assert.equal(link.hash,digest(world));assert.equal(link.name,'Tide.json');
  assert.equal(await adapter.locate(selected.scope,'worldBooks',link.target),book);
  assert.equal(await adapter.locate(selected.scope,'characters',link.target),null);
  assert.deepEqual(await adapter.peek('worldBooks',link.target),{name:'Tide.json',hash:digest(world),bytes:world,pending:false});
  assert.deepEqual((await services.worldBooks.read(link.target)).document,JSON.parse(world));
  assert.deepEqual(await fs.readFile(file),world);
  const target=path.join(temp,'another-profile');
  await write(target,'worlds/Tide.json',world);
  const other=await adapter.select('directory',[target]);
  assert.equal(await adapter.locate(other.scope,'worldBooks',link.target),null);
  await assert.rejects(adapter.read(selected.scope,book),{code:'sync.directoryStale'});
  adapter.close(selected.scope);
  assert.deepEqual(await adapter.read(other.scope,find(other,'worldBooks')),world);
  adapter.close(other.scope);
  await assert.rejects(adapter.read(other.scope,find(other,'worldBooks')),{code:'sync.directoryStale'});
});
test('a changed selection, replaced file or a stale picker ticket must be reviewed again',async t=>{
  const {source,profile,file,adapter}=await fixture(t);
  const selected=await adapter.select('worldBooks',[file]),book=find(selected,'worldBooks');
  await adapter.read(selected.scope,book);
  const replacement=file+'.replacement';
  await fs.writeFile(replacement,world);await fs.rename(replacement,file);
  await assert.rejects(adapter.confirm(selected.scope,book,digest(world)),{code:'world-sync-changed'});
  assert.deepEqual(await fs.readdir(path.join(profile,'world-sync')),[]);
  await adapter.read(selected.scope,book);
  await fs.writeFile(file,Buffer.from(JSON.stringify({entries:{},name:'Updated'})));
  await assert.rejects(adapter.confirm(selected.scope,book,digest(world)),{code:'world-sync-changed'});
  const oldTicket=adapter.begin(),currentTicket=adapter.begin();
  const direct=await adapter.select('directory',[path.join(source,'characters')],currentTicket);
  assert.equal(direct.files.length,1);assert.equal(direct.files[0].kind,'characters');
  await assert.rejects(adapter.select('directory',[source],oldTicket),{code:'sync.directoryStale'});
  assert.deepEqual(await adapter.read(direct.scope,direct.files[0].key),card);
  adapter.invalidate();
  await assert.rejects(adapter.read(direct.scope,direct.files[0].key),{code:'sync.directoryStale'});
});
test('refresh re-enumerates an authorized native folder, preserving its identity and its file type limits',async t=>{
  const {source,profile,adapter,temp}=await fixture(t);
  const first=await adapter.select('directory',[source]),worldDir=path.join(source,'worlds');
  const late=await write(source,'worlds/Late.json',world);
  const second=await adapter.refresh(first.scope);
  const titles=listing=>listing.files.filter(f=>f.kind==='worldBooks').map(f=>f.name).sort();
  assert.deepEqual(titles(second),['Late.json','Tide.json']);
  await assert.rejects(adapter.read(first.scope,find(first,'worldBooks')),{code:'sync.directoryStale'});
  await fs.rename(late,path.join(worldDir,'Last.json'));
  await fs.unlink(path.join(worldDir,'Tide.json'));
  const third=await adapter.refresh(second.scope);
  assert.deepEqual(titles(third),['Last.json']);
  await fs.unlink(path.join(worldDir,'Last.json'));
  assert.deepEqual(titles(await adapter.refresh(third.scope)),[]);
  const direct=await adapter.select('directory',[worldDir]);
  await write(source,'worlds/Back.json',world);
  const refreshed=await adapter.refresh(direct.scope);
  assert.deepEqual(refreshed.files.map(f=>f.name),['Back.json']);
  await fs.rename(worldDir,path.join(temp,'previous-worlds'));
  await write(source,'worlds/Back.json',card);
  await assert.rejects(adapter.refresh(refreshed.scope),e=>directoryFiles.publicError(e)==='sync.directoryStale');
  const profileSelection=await adapter.select('directory',[source]);
  await fs.rename(worldDir,path.join(temp,'other-worlds'));
  await write(source,'worlds/Back.json',world);
  await assert.rejects(adapter.refresh(profileSelection.scope),e=>directoryFiles.publicError(e)==='sync.directoryStale');
  assert.deepEqual(await fs.readdir(profile),[]);
});
test('opening an overview and confirming a candidate cannot reconcile a pending single-work write',async t=>{
  const {source,profile,file,services,adapter}=await fixture(t);
  const link=await services.worldBooks.bind(file);
  const interrupted=worldFiles.createWorldSync(profile,{...fs,async rename(from,to){
    if(to===file)throw Object.assign(Error('Test write interruption'),{code:'EIO'});
    return fs.rename(from,to);
  }});
  await assert.rejects(interrupted.write(link.target,link.hash,{entries:{}},'fixture-write'));
  const record=path.join(profile,'world-sync',link.target+'.json'),before=await fs.readFile(record);
  assert.ok(JSON.parse(before).pending);
  const choice=await adapter.select('directory',[source]),key=find(choice,'worldBooks');
  await adapter.read(choice.scope,key);
  assert.equal(await adapter.locate(choice.scope,'worldBooks',link.target),key);
  assert.equal((await adapter.peek('worldBooks',link.target)).pending,true);
  await assert.rejects(adapter.confirm(choice.scope,key,digest(world)),{code:'world-sync-recovery'});
  assert.deepEqual(await fs.readFile(record),before);assert.deepEqual(await fs.readFile(file),world);
  await services.worldBooks.read(link.target);
  assert.equal(JSON.parse(await fs.readFile(record)).pending,null);
});
test('checking individually selected native files rereads current bytes and reports only the removed file as missing',async t=>{
  const {source,file,adapter}=await fixture(t),second=await write(source,'worlds/Second.json',world);
  const selected=await adapter.select('worldBooks',[file,second]);
  const names=Object.fromEntries(selected.files.map(f=>[f.name,f.key]));
  await fs.writeFile(file,card);await fs.unlink(second);
  assert.deepEqual(await adapter.read(selected.scope,names['Tide.json']),card);
  await assert.rejects(adapter.read(selected.scope,names['Second.json']),{code:'world-sync-missing'});
});

test('revoking a selection while a new private grant is being saved discards the incomplete confirmation',async t=>{
  const {profile,source,file,services}=await fixture(t);
  let started,resume;
  const writing=new Promise(ok=>{started=ok;});
  const release=new Promise(ok=>{resume=ok;});
  const worldBooks=worldFiles.createWorldSync(profile,{...fs,async rename(from,to){
    if(path.dirname(to)===path.join(profile,'world-sync') && to.endsWith('.json')){
      started();await release;
    }
    return fs.rename(from,to);
  }});
  const adapter=directoryFiles.createSyncDirectory({...services,worldBooks});
  const selection=await adapter.select('directory',[source]),key=find(selection,'worldBooks');
  await adapter.read(selection.scope,key);
  const link=adapter.confirm(selection.scope,key,digest(world));await writing;
  adapter.close(selection.scope);resume();
  await assert.rejects(link,{code:'sync.directoryStale'});
  assert.deepEqual(await fs.readdir(path.join(profile,'world-sync')),[]);
  assert.deepEqual(await fs.readFile(file),world);
});

const rendererSource=await fs.readFile(new URL('../src/sync/overview-directory.js',import.meta.url),'utf8');
function browser() {
  let selected=null;
  const controls=[];
  const context={
    document:{createElement(){const input={click(){
      controls.push(input);
      if(selected!==undefined)queueMicrotask(()=>{input.files=selected;selected===null?input.oncancel():input.onchange();});
    }};return input;}},
    TAFileSync:{digest:async bytes=>digest(bytes)},crypto:webcrypto,Uint8Array,
  };
  vm.runInNewContext(rendererSource,context);
  return {api:context.TASyncDirectory,controls,select:files=>{selected=files;}};
}
function browserFile(name,rel,bytes){
  const file=new File([bytes],name);
  Object.defineProperty(file,'webkitRelativePath',{value:rel});
  return file;
}
test('browser use confirms file snapshots, remembers the committed stamp and separates directory and typed file selection',async()=>{
  const {api,controls,select}=browser();
  const book=browserFile('Tide.json','default-user/worlds/Tide.json',world);
  const sibling=browserFile('Tide.json','default-user/characters/Tide.json',card);
  select([book,sibling,browserFile('draft.json','default-user/notes/draft.json',world)]);
  const a=await api.pick('directory');
  assert.ok(controls[0].webkitdirectory);assert.equal(a.files.length,2);
  const key=find(a,'worldBooks'),other=find(a,'characters');
  assert.deepEqual(Buffer.from(await a.read(key)),world);
  assert.equal(await a.isBound(key,'worldBooks',null,'stamp'),false);
  assert.throws(()=>a.remember(key,'stamp'),{code:'sync.directoryStale'});
  await assert.rejects(a.confirm(key,digest(card)),{code:'sync.directoryStale'});
  const verified=await a.confirm(key,digest(world));
  assert.equal(verified.name,'Tide.json');assert.equal(verified.target,null);
  a.remember(key,'stamp');
  assert.equal(await a.locate('worldBooks',null,'stamp'),key);
  assert.equal(await a.isBound(other,'characters',null,'stamp'),false);
  select(null);assert.equal(await api.pick('directory'),null);
  assert.deepEqual(Buffer.from(await a.read(key)),world);
  select([book,browserFile('Tide.json','',world)]);
  const b=await api.pick('worldBooks');assert.equal(controls.at(-1).accept,'.json');
  assert.equal(b.files.length,2);assert.notEqual(b.files[0].key,b.files[1].key);
  assert.equal(await b.locate('worldBooks',null,'stamp'),null);
  await assert.rejects(a.read(key),{code:'sync.directoryStale'});
  await b.close();await assert.rejects(b.read(b.files[0].key),{code:'sync.directoryStale'});
  assert.equal(await api.peekBound('worldBooks',null),null);
});
test('browser rechecks with a new chooser, retains its prior files on cancel and expires slots on reselection',async()=>{
  const {api,controls,select}=browser();
  const tide=browserFile('Tide.json','user/worlds/Tide.json',world),late=browserFile('Late.json','user/worlds/Late.json',world);
  const names=source=>Array.from(source.files,f=>f.name).sort();
  select([tide]);const first=await api.pick('directory'),key=first.files[0].key;
  const slot=(await first.confirm(key,digest(world))).slot;
  assert.match(slot,/^[a-f0-9-]{36}$/);
  select(null);assert.equal(await first.refresh(),null);assert.ok(controls.at(-1).webkitdirectory);
  assert.equal((await first.confirm(key,digest(world))).slot,slot);
  select([tide,late]);const second=await first.refresh();assert.deepEqual(names(second),['Late.json','Tide.json']);
  assert.notEqual((await second.confirm(key,digest(world))).slot,slot);
  await assert.rejects(first.read(key),{code:'sync.directoryStale'});
  select([browserFile('Renamed.json','user/worlds/Renamed.json',world)]);const third=await second.refresh();
  assert.deepEqual(names(third),['Renamed.json']);
  select([]);assert.deepEqual(names(await third.refresh()),[]);
  select([tide]);const individual=await api.pick('worldBooks');
  select([late]);assert.deepEqual(names(await individual.refresh()),['Late.json']);
  assert.equal(controls.at(-1).accept,'.json');assert.equal(controls.at(-1).webkitdirectory,undefined);
});
test('late file-picker results and pending reads cannot outlive a canceled browser source',async()=>{
  const {api,controls,select}=browser();
  let started,resume;
  const opened=new Promise(ok=>{started=ok;});
  const finish=new Promise(ok=>{resume=ok;});
  const slow={name:'Tide.json',size:world.byteLength,async arrayBuffer(){started();await finish;return new Uint8Array(world).buffer;}};
  select([slow]);
  const source=await api.pick('worldBooks'),key=source.files[0].key;
  const reading=source.read(key);await opened;
  select(undefined);
  const picking=api.pick('worldBooks'),input=controls.at(-1);
  await api.cancel();resume();input.files=[slow];input.onchange();
  await assert.rejects(picking,{code:'sync.directoryStale'});
  await assert.rejects(reading,{code:'sync.directoryStale'});
  assert.throws(()=>source.checkCurrent(),{code:'sync.directoryStale'});
});
test('directory selection errors expose public codes without private paths',()=>{
  assert.equal(directoryFiles.publicError(Object.assign(Error('/private/profile'),{code:'ENOENT'})),'sync.directoryRead');
  assert.equal(directoryFiles.publicError(Object.assign(Error('/private/profile'),{reason:'changed'})),'sync.directoryStale');
});
