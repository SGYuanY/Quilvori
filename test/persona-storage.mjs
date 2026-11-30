import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const env=vm.createContext({structuredClone,Date,TextEncoder,TextDecoder});
for(const name of ['work-restore','store','entry-impact','library-actions','work-backup','backup-review','formats']){
  vm.runInContext(readFileSync(new URL('../js/'+name+'.js',import.meta.url),'utf8'),env);
}
const {TAStore:store,TALibraryActions:actions,TAWorkBackup:archive,TABackupReview:merge,TAWorkRestore:restore,TAFormats:formats}=env;
const plain=value=>JSON.parse(JSON.stringify(value));
const persona=(id,avatarKey,profile='harbor',detail='')=>({id,avatarKey,profile,name:'Iris',title:'Keeper',description:detail,
  position:4,depth:3,role:1,lorebook:'Tides',worldBookId:0,avatarAssetId:0,nativeExtras:{connections:[{type:'character',id:'guide.png'}],vendor:{edition:1}}});
const asset=(id,label)=>({id,name:label,kind:'avatar',dataUrl:'data:image/png;base64,AA=='});
const book=(id,name)=>({id,name,entries:[]});
const packet=(rows,bindings={})=>store.verify({personas:rows,worldBooks:[book(0,'Tides')],assets:[asset(0,'Portrait')],...bindings});
const versions=(work,body,time=1)=>({drafts:[],records:[],limits:[{kind:'personas',id:work.id,keep:4}],versions:[
  {kind:'personas',id:work.id,time,reason:'Manual',label:'',value:{...work,description:body}}]});

test('old libraries gain an empty persona collection and rich backups retain native fields, default IDs and history',()=>{
  const old={characters:[{id:'old'}]},v=store.verify(old);
  assert.deepEqual(plain([v.personas,v.settings.personaDefaults]),[[],[]]);assert.equal(Object.hasOwn(old,'personas'),false);
  const owner=persona(0,'iris.png'),other=persona(7,'iris.png','other');
  const lib=packet([owner,other],{settings:{personaDefaults:[{profile:'harbor',id:'0'},{profile:'other',id:7}]}});
  assert.equal(lib.settings.personaDefaults[0].id,0);
  const written=formats.backupOf(lib,versions(owner,'Original'));
  assert.equal(written.workState.versions.length,0);assert.equal(written.workState.limits.length,0);
  assert.equal(written.workState.personaHistory.versions[0].row.value.avatarKey,owner.avatarKey);
  const loaded=formats.readBackup(JSON.parse(JSON.stringify(written)));
  assert.deepEqual(plain(store.verify(loaded.library)),plain(lib));
  assert.deepEqual(plain(loaded.workState),plain(versions(owner,'Original')));
  const broken=structuredClone(written);broken.workState.personaHistory.versions[0].index=2;
  assert.throws(()=>formats.readBackup(broken),/personaHistory/);
  assert.throws(()=>packet([owner,{...owner,id:'second'}]),/avatarKey/);
  assert.throws(()=>packet([owner],{settings:{personaDefaults:[{profile:'another',id:0}]}}),/personaDefaults/);
  for(const edit of [{depth:-1},{role:3},{position:5},{avatarKey:'subdir/iris.png'},{profile:' '},{nativeExtras:[]}]){
    assert.throws(()=>packet([{...owner,...edit}]));
  }
});

test('deletions show persona dependencies, preserve other profiles and undo the same default, book and portrait',()=>{
  const a=persona(0,'keeper.png'),b={...persona(7,'guest.png'),worldBookId:null,avatarAssetId:null};
  const lib=packet([a,b],{settings:{personaDefaults:[{profile:'harbor',id:0}]}});
  for(const [collection,id,type] of [['worldBooks','0','personaBook'],['assets',0,'avatar'],['personas','0','defaultPersona']]){
    const plan=actions.plan(lib,collection,id);assert.ok(plan.refs.some(ref=>ref.type===type));
    const {library,receipt}=actions.remove(lib,plan);
    if(collection==='worldBooks')assert.deepEqual([library.personas[0].worldBookId,library.personas[0].lorebook],[null,'']);
    if(collection==='assets')assert.equal(library.personas[0].avatarAssetId,null);
    if(collection==='personas'){
      assert.equal(library.settings.personaDefaults.length,0);
      const changed=structuredClone(library);changed.settings.personaDefaults.push({profile:'harbor',id:7});
      assert.throws(()=>actions.undo(changed,receipt));
      const reused=structuredClone(library);reused.personas.push({...a,id:9});assert.throws(()=>actions.undo(reused,receipt));
      const detached=structuredClone(library);detached.worldBooks=[];assert.throws(()=>actions.undo(detached,receipt));
    }
    assert.deepEqual(plain(actions.undo(library,receipt)),plain(lib));
  }
  const refs=actions.undoReferences(lib,[{kind:'add',path:['worldBooks'],value:lib.worldBooks[0]}]);
  assert.ok(refs.some(ref=>ref.type==='personaBook'));
  const outdated=actions.plan(lib,'personas',0);lib.settings.personaDefaults=[];
  assert.throws(()=>actions.remove(lib,outdated));
});

test('merging two devices reconciles native identities, including same-name users, crossed local IDs and profile defaults',()=>{
  const keeper=persona(0,'keeper.png'),guest=persona(7,'guest.png');
  const local=packet([keeper,guest],{settings:{personaDefaults:[{profile:'harbor',id:0}]}});
  const newKeeper={...keeper,id:'7',description:'Arrives after midnight.'};
  const other=persona('0','keeper.png','upland');
  const source=packet([newKeeper,other],{settings:{personaDefaults:[{profile:'harbor',id:'7'},{profile:'upland',id:'0'}]}});
  const before=JSON.stringify([local,source]),preview=merge.plan(local,source);
  const map=new Map(),accept=new Map(preview.conflicts.map(change=>[change.key,'backup']));
  const combined=merge.apply(preview,accept,local,map),upland=combined.personas.find(row=>row.profile==='upland');
  assert.equal(combined.personas.length,3);assert.equal(combined.personas[0].id,0);assert.equal(combined.personas[0].description,newKeeper.description);
  assert.equal(combined.personas[1].avatarKey,'guest.png');assert.notEqual(String(upland.id),'0');assert.notEqual(String(upland.id),'7');
  assert.deepEqual(plain(combined.settings.personaDefaults),[{profile:'harbor',id:0},{profile:'upland',id:upland.id}]);
  const archives=versions(newKeeper,'From the other device');
  archives.versions.push(...versions(other,'Upland edition',2).versions);archives.limits.push(...versions(other,'').limits);
  const state=archive.merge(versions(keeper,'Local edition'),archives,combined,map).state;
  assert.deepEqual(plain(state.versions.map(row=>[row.id,row.value.id,row.value.avatarKey,row.value.description])),[
    [0,0,'keeper.png','Local edition'],[0,0,'keeper.png','From the other device'],[upland.id,upland.id,'keeper.png','Upland edition']]);
  const again=merge.plan(combined,source),repeat=new Map(),remerged=merge.apply(again,new Map(),combined,repeat);
  assert.equal(remerged.personas.length,3);
  assert.equal(archive.merge(state,archives,remerged,repeat).state.versions.length,3);
  assert.equal(JSON.stringify([local,source]),before);
});

test('splitting a persona and its book moves only incoming snapshots and links to the new native avatar',()=>{
  const livePersona=persona(0,'keeper.png'),remotePersona={...livePersona,id:'foreign',description:'Revised',nativeExtras:{connections:[{type:'group',id:'guide.png'}],vendor:{edition:2}}};
  const local=packet([livePersona],{settings:{personaDefaults:[{profile:'harbor',id:0}]}});
  const source=packet([remotePersona],{worldBooks:[book('0','Harbor rules')],assets:[asset('0','New image')],settings:{personaDefaults:[{profile:'harbor',id:'foreign'}]}});
  const plan=merge.plan(local,source),copies=new Map(),keepCopies=new Map();
  for(const conflict of plan.conflicts){
    if(['personas','worldBooks','assets'].includes(conflict.owner?.collection))keepCopies.set(conflict.key,'copy');
  }
  const split=merge.apply(plan,keepCopies,local,copies),p=split.personas.find(row=>row.id!==0);
  assert.ok(p);assert.notEqual(p.avatarKey,livePersona.avatarKey);assert.equal(p.profile,livePersona.profile);
  assert.equal(split.settings.personaDefaults[0].id,0);
  assert.deepEqual([split.personas[0].worldBookId,split.personas[0].avatarAssetId],[0,0]);
  assert.deepEqual([p.worldBookId,p.avatarAssetId],[copies.get('worldBooks').get('0'),copies.get('assets').get('0')]);
  assert.deepEqual(plain(p.nativeExtras),{vendor:{edition:2}});
  assert.deepEqual(plain(split.personas[0].nativeExtras),plain(livePersona.nativeExtras));
  const result=archive.merge(versions(livePersona,'Local history'),versions(remotePersona,'Remote history'),split,copies).state;
  const remote=result.versions.find(s=>s.value.description==='Remote history');
  assert.deepEqual([remote.id,remote.value.avatarKey,remote.value.worldBookId,remote.value.avatarAssetId],[p.id,p.avatarKey,p.worldBookId,p.avatarAssetId]);
  assert.deepEqual(plain(remote.value.nativeExtras),{vendor:{edition:2}});
  assert.deepEqual(plain(result.limits.map(limit=>limit.id)),[0,p.id]);
  const unrelated=persona('foreign','lost.png');
  const orphan=archive.merge(result,versions(unrelated,'Orphaned'),split,copies).state.versions.find(s=>s.value.description==='Orphaned');
  assert.notEqual(orphan.id,p.id);assert.equal(orphan.value.avatarKey,'lost.png');
});

test('single-persona restore selects its history, world book and portrait and resolves missing links explicitly',()=>{
  const p=persona('remote','iris.png'),local=packet([{...p,id:0,description:'Current'},persona(7,'guest.png')]);
  const file=packet([p],{worldBooks:[book(0,'Original tides')],assets:[asset(0,'Imported image')]});
  const history=versions(p,'Earlier'),plan=restore.review(local,file,history,'personas','remote');
  assert.equal(plan.current.id,0);assert.equal(plan.blocked,'');
  assert.equal(restore.search(file,'harbor iris.png')[0].kind,'personas');
  let nextId=0;
  const build=mode=>restore.materialize(local,plan,{mode,snapshots:new Set([0]),
    dependencies:new Set(restore.dependencies(plan,new Set([0])).map(dep=>dep.key))},kind=>kind+'-'+(++nextId));
  const fork=build('copy'),replaced=build('replace');
  assert.notEqual(fork.work.avatarKey,p.avatarKey);assert.equal(fork.work.profile,p.profile);
  assert.equal(fork.importSnapshots[0].value.avatarKey,fork.work.avatarKey);
  assert.equal(Object.hasOwn(fork.work.nativeExtras,'connections'),false);
  assert.equal(Object.hasOwn(fork.importSnapshots[0].value.nativeExtras,'connections'),false);
  assert.deepEqual(plain(replaced.work.nativeExtras),plain(p.nativeExtras));
  assert.equal(replaced.work.id,0);assert.equal(replaced.work.avatarKey,p.avatarKey);
  assert.equal(replaced.importSnapshots[0].id,0);
  assert.equal(store.byId(replaced.candidate.worldBooks,replaced.work.worldBookId).name,'Original tides');
  assert.equal(store.byId(fork.candidate.assets,fork.work.avatarAssetId).name,'Imported image');
  const existing=local.personas[0],missing={...existing,worldBookId:'missing',avatarAssetId:'missing'};
  const review=restore.snapshotReview(local,'personas',missing,existing);
  assert.deepEqual(plain(review.missing.map(link=>link.field)),['avatarAssetId','worldBookId']);
  assert.throws(()=>restore.restoreSnapshot(local,'personas',missing,existing),/history.reviewLinks/);
  const choices=new Map(review.missing.map(link=>[link.key,link.field==='worldBookId'?{mode:'unlink'}:{mode:'replace',id:'0'}]));
  const resolved=restore.restoreSnapshot(local,'personas',missing,existing,choices);
  assert.deepEqual([resolved.avatarAssetId,resolved.worldBookId,resolved.lorebook],[0,null,'']);
  assert.throws(()=>restore.restoreSnapshot(local,'personas',{...existing,avatarKey:'other.png'},existing),/restore.personaIdentity/);
  local.personas[0].description='Newer edition';assert.throws(()=>build('replace'));
});
