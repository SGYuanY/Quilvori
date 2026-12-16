import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

// IndexedDB serializes overlapping readwrite transactions in creation order.
// Run the real library, delayed UI save, proposal and draft guards on that schedule.
async function fixture() {
  const data={library:new Map(),libraryRecords:new Map(),drafts:new Map()},cache=new Map();
  const db={name:'quilvori-library',transaction(names) {
    const pending=[];
    let aborted=false;
    const request=read=>{
      const req={};
      pending.push(()=>{req.result=structuredClone(read());req.onsuccess?.();});
      return req;
    };
    const tx={abort(){aborted=true;},objectStoreNames:{contains:key=>names.includes(key)},addEventListener(){},
      objectStore(name){
        const table=data[name];
        return {
          get:key=>request(()=>table.get(key)),getKey:key=>request(()=>table.has(key)?key:undefined),
          getAll:()=>request(()=>Array.from(table.values())),openKeyCursor:()=>request(()=>undefined),
          delete:key=>table.delete(key),clear:()=>table.clear(),
          put:(value,key=value.key??value.id)=>table.set(key,structuredClone(value)),
        };
      }};
    setImmediate(()=>{
      const prior=structuredClone(data);
      while(!aborted && pending.length)pending.shift()();
      if(aborted) {
        for(const [name,table] of Object.entries(prior)){
          data[name].clear();for(const [key,value] of table)data[name].set(key,value);
        }
        tx.onabort();
      } else tx.oncomplete?.();
    });
    return tx;
  }};
  const env=vm.createContext({console,crypto,structuredClone,TextEncoder,TextDecoder,Event,dispatchEvent(){},addEventListener(){},
    setTimeout:(fn,ms)=>({fn,ms}),clearTimeout(){},IDBKeyRange:{bound(){}},
    localStorage:{getItem:key=>cache.get(key)??null,setItem:(key,value)=>cache.set(key,value),removeItem:key=>cache.delete(key)},
    indexedDB:{open(){const req={result:db};setImmediate(()=>req.onsuccess());return req;}}});
  for(const name of ['store','library-db','ui','studio-drafts','creative-batch','creation','ai-tasks','library-actions']){
    vm.runInContext(readFileSync(new URL('../js/'+name+'.js',import.meta.url),'utf8'),env,{filename:name});
  }
  const {TAUI:ui,TAStore:store,TALibraryDB:library,TAStudioDrafts:shelf,TACreativeBatch:batch,NIJANCreation:creation}=env;
  cache.set(store.KEY,JSON.stringify(store.emptyLibrary()));
  ui.mount=(_views,loaded)=>{assert.ok(loaded.library,loaded.message);ui.state.lib=loaded.library;};
  await library.start({});
  env.document={getElementById:()=>null};
  const draft=(description,previous)=>batch.plan(
    creation.stageDrafts(ui.state.lib,previous?[previous]:[],['character']).virtual,'character',
    {character:{name:'Mapkeeper',description}},{},{batchId:0,inputs:{},previous});
  ui.ensureTheme();
  const timer=ui.state.timer;
  assert.equal(timer.ms,320);
  const first=draft('An archivist.');
  await shelf.keep(first);
  const second=draft('A moonlit atlas on the west shelf.',first);
  return {data,ui,store,library,shelf,first,second,save:timer.fn};
}

for(const timing of ['overlap','serial','draft first']){
  test('same-window library save and protected second draft both commit, '+timing,async()=>{
    const {data,ui,library,shelf,first,second,save}=await fixture();
    const revision=library.revision();
    let write;
    if(timing==='draft first')write=shelf.keep(second,true);
    const saving=save();
    if(timing==='serial')assert.equal(await saving,true);
    else {
      await Promise.resolve();
      assert.equal(ui.state.save,'saving');
      assert.equal(library.revision(),revision);
    }
    await (write ?? shelf.keep(second,true));
    assert.equal(await saving,true);
    assert.equal(library.revision(),revision+1);
    assert.notEqual(second.draftRevision,first.draftRevision);
    assert.equal(shelf.findSaved('0','character').draftRevision,second.draftRevision);
    assert.equal(data.drafts.size,1);
    const saved=data.drafts.values().next().value;
    assert.equal(saved.revision,second.draftRevision);
    assert.equal(saved.plan.result.character.description,'A moonlit atlas on the west shelf.');
  });
}

for(const conflict of ['head','epoch','draft']){
  test('a stale '+conflict+' still rejects a protected draft',async()=>{
    const {data,shelf,first,second,save}=await fixture();
    assert.equal(await save(),true);
    const row=data.drafts.values().next().value;
    if(conflict==='head')data.library.get('current').seq++;
    if(conflict==='epoch')data.library.set('creationEpoch','replacement');
    if(conflict==='draft')row.revision='newer';
    const before=structuredClone(data);
    await assert.rejects(shelf.keep(second,true),/草稿已在另一窗口更新/);
    assert.deepEqual(data,before);
    assert.equal(first.draftRevision,second.draftRevision);
    assert.equal(shelf.findSaved(0,'character').id,first.id);
  });
}

test('a queued library replacement cannot authorize an older protected draft',async()=>{
  const {data,ui,store,library,shelf,first,second}=await fixture();
  const previous=library.identity();
  const replace=store.save(ui.state.lib,null,[],null,null,null,null,[],null,null,true);
  const guarded=shelf.keep(second,true);
  await replace;
  assert.notEqual(library.identity(),previous);
  await assert.rejects(guarded,/草稿已在另一窗口更新/);
  assert.equal(data.drafts.values().next().value.revision,first.draftRevision);
});

test('a rejected draft cannot block later local writes',async()=>{
  const {save,second,shelf,library}=await fixture();
  const revision=library.revision();
  const stale={...second,draftRevision:'outdated'};
  await assert.rejects(shelf.keep(stale,true),/草稿已在另一窗口更新/);
  assert.equal(await save(),true);
  assert.equal(library.revision(),revision+1);
  await shelf.keep(second,true);
  assert.equal(shelf.findSaved(0,'character').draftRevision,second.draftRevision);
});
