import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createHash,randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
const {createRestorePoints,retained}=createRequire(import.meta.url)('../electron/restore-points');
const hash=value=>createHash('sha256').update(value).digest('hex');
async function fixture(t){
  const home=await fs.mkdtemp(path.join(os.tmpdir(),'quilvori-points-'));
  t.after(()=>fs.rm(home,{force:true,recursive:true}));
  const profile=path.join(home,'device'),chosen=path.join(home,'external');
  await Promise.all([fs.mkdir(profile),fs.mkdir(chosen)]);
  let failRename=false;
  const io=Object.create(fs);
  io.rename=async(from,to)=>{
    if(failRename && path.basename(from).startsWith('.pending-'))throw Object.assign(new Error('simulated disk failure'),{code:'EIO'});
    return fs.rename(from,to);
  };
  const service=createRestorePoints(profile,io);
  const first=await service.select(chosen);
  return {home,profile,chosen,service,first,fault:value=>{failRename=value;}};
}
function packet(info,number){
  const bytes=Buffer.from(JSON.stringify({atelier:'tavern-atelier',library:{characters:[{id:0,name:'Keeper '+number}]}}));
  return {generation:info.generation,latest:info.latest,stamp:hash('revision '+number),sha256:hash(bytes),bytes,
    counts:{characters:1,worldBooks:0,worldEntries:0,versions:number,drafts:0,records:0}};
}
test('publishing checks on-disk bytes, survives restart, and never rotates good copies on failed write or rehearsal digest',async t=>{
  const {profile,service,first,fault}=await fixture(t);
  let info=first;
  for(let i=0;i<retained;i++)info=await service.save(packet(info,i));
  const before=info.points.map(p=>p.id);
  fault(true);
  await assert.rejects(service.save(packet(info,retained)),/simulated/);
  fault(false);
  await assert.rejects(service.save({...packet(info,retained),sha256:hash('different bytes')}),/points.damaged/);
  const reopened=createRestorePoints(profile),old=await reopened.status();
  assert.deepEqual(old.points.map(p=>p.id),before);
  assert.equal((await fs.readdir(info.folder)).some(name=>name.startsWith('.pending-')),false);
  const fresh=await reopened.save(packet(old,retained));
  assert.equal(fresh.points.length,retained);
  const data=await reopened.read(fresh.generation,fresh.points[0].id);
  assert.equal(JSON.parse(data).library.characters[0].name,'Keeper '+retained);
  assert.ok(!fresh.points.find(p=>p.id===before.at(-1)));
});
test('concurrent writers, paused or replaced destinations and damaged bytes cannot install stale work',async t=>{
  const {profile,chosen,service,first}=await fixture(t);
  await assert.rejects(service.select(profile),/points.separate/);
  const outcomes=await Promise.allSettled([service.save(packet(first,1)),service.save(packet(first,2))]);
  assert.deepEqual(outcomes.map(x=>x.status),['fulfilled','rejected']);
  assert.equal(outcomes[1].reason.code,'points.stale');
  let info=outcomes[0].value;
  const old=info;info=await service.enable(info.generation,false);
  await assert.rejects(service.save(packet(old,3)),/points.stale/);
  assert.equal(JSON.parse(await service.read(info.generation,info.latest)).library.characters.length,1);
  const invalid=path.join(info.folder,info.latest,'backup.json');
  const changed=await fs.readFile(invalid);changed[0]=32;await fs.writeFile(invalid,changed);
  await assert.rejects(service.read(info.generation,info.latest),/points.damaged/);
  await assert.rejects(service.read(info.generation,'../file'),/points.damaged/);
  const destination=path.join(chosen,'new-destination');await fs.mkdir(destination);
  const next=await service.select(destination);
  assert.deepEqual(next.points,[]);
  await assert.rejects(service.save(packet(info,4)),/points.stale/);
  await fs.rename(next.folder,next.folder+'-detached');
  await fs.mkdir(next.folder);
  assert.equal((await service.status()).unavailable,true);
  await assert.rejects(service.save(packet(next,5)),/points.folderError/);
});
test('unrelated files, other profiles and user additions survive rotation and selecting a saved folder after losing profile data',async t=>{
  const {home,chosen,service,first}=await fixture(t);
  let info=await service.save(packet(first,0));
  const annotated=info.latest;
  await fs.writeFile(path.join(info.folder,annotated,'authors-note.txt'),'Keep me.');
  const random=path.join(info.folder,randomUUID());await fs.mkdir(random);
  await fs.writeFile(path.join(random,'backup.json'),'Unrelated file');
  for(let i=1;i<=retained;i++)info=await service.save(packet(info,i));
  assert.equal(await fs.readFile(path.join(info.folder,annotated,'authors-note.txt'),'utf8'),'Keep me.');
  assert.equal(await fs.readFile(path.join(random,'backup.json'),'utf8'),'Unrelated file');
  const otherProfile=path.join(home,'other');await fs.mkdir(otherProfile);
  const other=createRestorePoints(otherProfile),picked=await other.select(chosen);
  assert.equal(picked.points.length,retained+1);assert.equal(picked.latest,null);
  assert.deepEqual(await other.read(picked.generation,annotated),packet(first,0).bytes);
  let fresh=picked;
  for(let i=1;i<=retained+1;i++)fresh=await other.save(packet(fresh,i));
  assert.equal((await service.status()).points.filter(p=>info.points.some(prior=>prior.id===p.id)).length,retained+1);
});

test('a damaged destination setting can be reselected and cannot block an ordinary local edit',async t=>{
  const {profile,chosen,service,first}=await fixture(t);
  const saved=await service.save(packet(first,1));
  await fs.writeFile(path.join(profile,'restore-points-v1.json'),'broken settings');
  const state=await service.status();
  assert.equal(state.enabled,false);assert.equal(state.unavailable,true);
  assert.equal(state.configuration,'unreadable');assert.equal(state.folderHint,saved.folder);
  const repaired=await service.select(chosen);
  assert.equal(repaired.enabled,true);
  assert.equal(JSON.parse(await service.read(repaired.generation,saved.latest)).library.characters[0].name,'Keeper 1');
});

test('setup evidence distinguishes a fresh profile, a paused policy, a missing configuration and an unplugged disk after restart',async t=>{
  const {home,profile,service,first}=await fixture(t);
  const other=path.join(home,'fresh-device');await fs.mkdir(other);
  const fresh=await createRestorePoints(other).status();
  assert.equal(fresh.configuration,'unconfigured');assert.equal(fresh.enabled,false);
  assert.deepEqual(await fs.readdir(other),[],'checking a fresh device creates no files');
  const saved=await service.save(packet(first,1));
  await service.enable(saved.generation,false);
  const paused=await createRestorePoints(profile).status();
  assert.equal(paused.configuration,'paused');assert.equal(paused.hasSaved,true);assert.equal(paused.points.length,1);
  await service.enable(paused.generation,true);
  await fs.rename(saved.folder,saved.folder+'-detached');
  const offline=await createRestorePoints(profile).status();
  assert.equal(offline.configuration,'enabled');assert.equal(offline.enabled,true);assert.equal(offline.unavailable,true);
  await fs.rename(saved.folder+'-detached',saved.folder);
  const file=await fs.realpath(path.join(profile,'restore-points-v1.json'));
  const deniedIO=Object.create(fs);
  let deniedReads=0;
  deniedIO.open=async(name,...args)=>{
    if(name===file){
      deniedReads++;
      throw Object.assign(new Error('Simulated unreadable file'),{code:'EACCES'});
    }
    return fs.open(name,...args);
  };
  assert.equal((await createRestorePoints(profile,deniedIO).status()).configuration,'unreadable');
  assert.equal(deniedReads,1,'the simulated denial reaches the saved configuration');
  const backupFile=path.join(saved.folder,saved.latest,'backup.json'),original=await fs.readFile(backupFile);
  for(const value of ['null','{"enabled":false}',null]){
    if(value===null)await fs.unlink(file);else await fs.writeFile(file,value);
    const restart=createRestorePoints(profile),missing=await restart.status();
    assert.equal(missing.configuration,'unreadable');assert.equal(missing.folderHint,saved.folder);
    assert.deepEqual(missing.points,[],'a remembered path does not authorize file reads or writes');
    await assert.rejects(restart.read(saved.generation,saved.latest));
    assert.deepEqual(await fs.readFile(backupFile),original);
  }
  const repaired=await createRestorePoints(profile).select(saved.folder);
  assert.equal(repaired.configuration,'enabled');assert.equal(repaired.points[0].id,saved.latest);
});

test('restart ignores unpublished data and reclaims only old owned staging after a successful save',async t=>{
  const {service,profile,first}=await fixture(t);
  const saved=await service.save(packet(first,1));
  const {owner}=JSON.parse(await fs.readFile(path.join(profile,'restore-points-v1.json'),'utf8'));
  const own=path.join(saved.folder,'.pending-'+owner+'-'+randomUUID());
  const other=path.join(saved.folder,'.pending-'+randomUUID()+'-'+randomUUID());
  const old=new Date(Date.now()-2*86400000);
  for(const directory of [own,other]){
    await fs.mkdir(directory);await fs.writeFile(path.join(directory,'backup.json'),'incomplete');
    await fs.utimes(directory,old,old);
  }
  const restart=createRestorePoints(profile),status=await restart.status();
  assert.equal(status.points.length,1);assert.equal(status.latest,saved.latest);
  await restart.save(packet(status,2));
  await assert.rejects(fs.stat(own),{code:'ENOENT'});
  assert.equal(await fs.readFile(path.join(other,'backup.json'),'utf8'),'incomplete');
});
