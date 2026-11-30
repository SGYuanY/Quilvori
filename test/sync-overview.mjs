import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import test from 'node:test';

const require=createRequire(import.meta.url);
for(const name of ['resource-source','png','formats','world-sync','card-sync','sync-overview'])require('../js/'+name+'.js');
const {TASyncOverview:core,TASyncOverviewSession:overview}=globalThis;
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const json=obj=>Buffer.from(JSON.stringify(obj),'utf8');
const world=(name='Harbor')=>({name,entries:{0:{uid:0,comment:'Bell',content:'21:00',key:['quay']}}});
const libraryBook=(doc,id=0)=>{const b=TAFormats.worldInfoToBook(doc,doc.name);b.id=id;b.entries.forEach((e,i)=>e.id=i);return b;};
const nativeCard=(description='Original',name='Pilot')=>({spec:'chara_card_v2',spec_version:'2.0',data:{name,description}});
const libraryCard=(doc,id=0)=>({...TAFormats.cardToCharacter(doc),id});
const item=(kind,key,name,bytes)=>({kind,key,name,bytes});
const byStatus=view=>view.rows.map(row=>row.status);
const error=code=>e=>e?.code===code;
function setup({characters=[],worldBooks=[],assets=[],bindings=[],hints=[]}={}) {
  const state={lib:{characters,worldBooks,assets},save:'saved'};
  const control={revision:3,current:true};
  globalThis.TAUI={state,flush(){throw Error('An overview must never flush an edit');}};
  globalThis.TALibraryDB={
    assertCurrent:async()=>{if(!control.current)throw Object.assign(Error('External commit'),{code:'library-revision'});return control.revision;},
    syncInventory:async()=>({bindings,hints}),
  };
  delete globalThis.nijanDesktop;
  return {state,control};
}
function directory(entries,linked={}) {
  const records=new Map(entries.map(entry=>[entry.key,entry]));
  const counts=new Map();
  const source={
    files:entries.map(({kind,key,name})=>({kind,key,name})),
    async read(key){counts.set(key,(counts.get(key)||0)+1);return records.get(key).bytes;},
    locate:(kind,target,stamp)=>linked[stamp]?.kind===kind ? linked[stamp].key:null,
    isBound:(key,kind,target,stamp)=>linked[stamp]?.key===key && linked[stamp].kind===kind,
  };
  return {source,counts,records};
}

test('directory index retains renamed and duplicate editions, independent kinds, numeric identities and competing filenames',()=>{
  const raw=hash(Buffer.from('original')),changed=hash(Buffer.from('changed'));
  const file=(kind,key,name,title,hash)=>({kind,key,name,title,hash});
  const a=file('characters','a','Quay.png','Pilot',raw),b=file('characters','b','Quay copy.png','Pilot',raw);
  const c=file('worldBooks','c','Quay.json','Pilot',raw),d=file('characters','d','Other.png','Pilot',changed);
  const index=core.index([a,b,c,d]);
  const duplicate=index('characters','Pilot',{name:'Quay.png',hash:raw});
  assert.equal(duplicate.file,null);assert.deepEqual(new Set(duplicate.candidates),new Set([a,b]));
  assert.equal(index('worldBooks','Pilot',{name:'Quay.json',hash:raw}).sameEdition,true);
  assert.deepEqual(index('characters','Pilot',null,d).candidates,[d]);
  assert.equal(index('characters','Pilot').candidates.length,3);
  assert.equal(core.workKey('worldBooks',0),core.workKey('worldBooks','0'));
  assert.notEqual(core.workKey('worldBooks',0),core.workKey('characters',0));
  assert.notEqual(core.workKey('worldBooks',0),core.workKey('worldBooks','00'));
  const renamed=core.index([b])('characters','Edited title',{name:'Quay.png',hash:raw});
  assert.equal(renamed.file,b);assert.equal(renamed.sameEdition,false);
  const occupied=core.index([d,b])('characters','Pilot',{name:'Other.png',hash:raw});
  assert.equal(occupied.file,null);assert.deepEqual(new Set(occupied.candidates),new Set([d,b]));
});

test('status counts distinguish a shared field conflict, independently mergeable edits and first comparison',()=>{
  const counts=(...kinds)=>kinds.map(kind=>({kind}));
  assert.deepEqual(core.classify(true,[]),{status:'matched',counts:{disk:0,local:0,conflict:0}});
  assert.equal(core.classify(true,counts('local')).status,'local');
  assert.equal(core.classify(true,counts('disk')).status,'disk');
  assert.deepEqual(core.classify(true,counts('local','disk')),{status:'both',counts:{disk:1,local:1,conflict:0}});
  assert.equal(core.classify(true,counts('local','conflict')).status,'conflict');
  assert.equal(core.classify(false,counts('conflict','disk')).status,'first');
});

test('confirmed book compares two independent edits; the same file in another directory starts a first review',async()=>{
  const base=world(),book=libraryBook(base),disk=structuredClone(base);book.entries[0].content='22:00';disk.entries[0].key.push('pier');
  const record={name:'Harbor.json',stamp:'a-confirmation',hash:hash(json(base)),base,nativeFields:true,checkedAt:101};
  const library=setup({worldBooks:[book],bindings:[{kind:'worldBooks',id:0,record}]});
  const before=structuredClone(library.state.lib),snapshot=structuredClone(record);
  const input=[item('worldBooks','w','Harbor.json',json(disk))];
  const related=directory(input,{'a-confirmation':{kind:'worldBooks',key:'w'}});
  const report=await overview.scan(related.source);
  assert.equal(report.rows[0].lastCheckedAt,101);assert.equal(report.rows[0].bound,true);
  assert.equal(report.rows[0].status,'both');
  const detail=await report.inspect('worldBooks','0','w');
  assert.equal(detail.status,'both');
  assert.deepEqual(detail.differences.map(d=>[d.field,d.kind,d.basePresent]),[['content','local',true],['key','disk',true]]);
  assert.deepEqual(library.state.lib,before);assert.deepEqual(record,snapshot);
  const fresh=await overview.scan(directory(input).source);
  assert.equal(fresh.rows[0].status,'first');assert.equal(fresh.rows[0].bound,false);
  assert.equal(fresh.rows[0].counts.conflict,2);
  await assert.rejects(report.checkCurrent(),e=>e.name==='AbortError');
  const identical=await overview.scan(directory([item('worldBooks','w','Harbor.json',json(base))]).source);
  assert.equal(identical.rows[0].sameEdition,true);assert.equal(identical.rows[0].status,'local');assert.equal(identical.rows[0].bound,false);
  const lost=await overview.scan({...related.source,isBound:()=>false});
  assert.equal(lost.rows[0].status,'first');assert.equal(lost.rows[0].bound,false);
});

test('same-name works cannot claim the same file; corrupt files remain actionable and reads stay linear',async()=>{
  const raw=nativeCard(),a=libraryCard(raw,0),b=libraryCard(raw,7);
  const good=item('characters','shared','pilot.json',json(raw)),bad=item('characters','bad','bad.json',Buffer.from('broken'));
  const doc=world('Broken'),book=libraryBook(doc,'0');
  setup({characters:[a,b],worldBooks:[book],hints:[{kind:'worldBooks',id:0,name:'bad.json'}]});
  const brokenWorld=item('worldBooks','broken-world','bad.json',Buffer.from('{'));
  const alternate=item('worldBooks','manual','other.json',json(doc));
  const {source,counts}=directory([good,bad,brokenWorld,alternate]);
  const report=await overview.scan(source);
  assert.deepEqual(byStatus(report),['ambiguous','ambiguous','unreadable']);
  assert.equal(report.rows[0].candidates[0].key,'shared');
  assert.equal(report.issues.length,2);
  for(const count of counts.values())assert.equal(count,1);
  assert.equal((await report.inspect('characters',0,'shared')).status,'first');
  const repaired=await report.inspect('worldBooks','0','manual');assert.equal(repaired.status,'first');assert.equal(repaired.error,null);
  await assert.rejects(report.inspect('characters',0,'broken-world'),error('sync.staleWork'));
  assert.equal(counts.get('shared'),2);
  // The portable locator on just one of the two manuscripts changes which
  // candidate can be offered, without granting write authority or a baseline.
  setup({characters:[a,b],hints:[{kind:'characters',id:'7',name:'pilot.json',hash:hash(good.bytes)}]});
  const picked=await overview.scan(source);
  assert.deepEqual(byStatus(picked),['ambiguous','first']);assert.equal(picked.rows[1].bound,false);
  const many=Array.from({length:100},(_,i)=>libraryCard(raw,i));
  setup({characters:many});
  const duplicates=directory(Array.from({length:100},(_,i)=>item('characters','f'+i,'copy'+i+'.json',json(raw))));
  assert.ok((await overview.scan(duplicates.source)).rows.every(r=>r.status==='ambiguous'));
  assert.deepEqual([...duplicates.counts.values()],Array(100).fill(1));
});

test('library-only reports distinguish old checks, unbound works and interrupted or unverified sync',async()=>{
  const books=[0,1,2,3].map(i=>libraryBook(world('Book '+i),i));
  const bindings=[{kind:'worldBooks',id:0,record:{name:'A.json',base:world(),stamp:'a',checkedAt:100}},
    {kind:'worldBooks',id:2,record:{name:'C.json',base:world(),pending:{kind:'write'},stamp:'c'}},
    {kind:'worldBooks',id:3,record:{name:'D.json',needsVerify:true,stamp:'d'}}];
  setup({worldBooks:books,bindings});const report=await overview.scan(null);
  assert.deepEqual(byStatus(report),['unchecked','unbound','pending','verify']);
  assert.equal(report.rows[0].lastCheckedAt,100);assert.equal(report.rows[0].checkedAt,null);
  assert.equal(report.checkedAt,null);
  const hinted=await overview.scan(null,{hints:[{kind:'worldBooks',id:1,name:'old.json'}]});
  assert.equal(hinted.rows[1].status,'missing');assert.equal(hinted.rows[1].sourceName,'old.json');
});

test('an edited input, foreign write, local replacement, closed source and cancelled scan invalidate earlier results',async()=>{
  const doc=world(),book=libraryBook(doc);
  const {state,control}=setup({worldBooks:[book]});
  const {source,records}=directory([item('worldBooks','w','Harbor.json',json(doc))]);
  let report=await overview.scan(source);
  records.get('w').bytes=json({...doc,description:'Changed after scan'});
  await assert.rejects(report.inspect('worldBooks',0,'w'),error('world-sync-changed'));
  state.save='dirty';await assert.rejects(report.checkCurrent(),error('sync.staleWork'));
  state.save='saved';control.current=false;await assert.rejects(report.checkCurrent(),error('library-revision'));
  control.current=true;control.revision++;await assert.rejects(report.checkCurrent(),error('sync.staleWork'));
  report=await overview.scan(source);state.lib=structuredClone(state.lib);
  await assert.rejects(report.inspect('worldBooks',0,'w'),error('sync.staleWork'));
  await assert.rejects(overview.scan({...source,read(){throw Object.assign(Error('Closed'),{code:'sync.directoryStale'});}}),error('sync.directoryStale'));
  const stop=new AbortController();const reader=source.read;let reads=0;
  await assert.rejects(overview.scan({...source,async read(key){reads++;stop.abort();return reader(key);}},{signal:stop.signal}),e=>e.name==='AbortError');
  assert.equal(reads,1);
});

test('pending native work is reported by a read-only peek; scanning or showing details does not recover a receipt',async()=>{
  const doc=world(),book=libraryBook(doc),buffer=json(doc);
  const binding={kind:'worldBooks',id:0,record:{target:'token',name:'Harbor.json',base:doc,hash:hash(buffer),stamp:'link',nativeFields:true}};
  setup({worldBooks:[book],bindings:[binding]});
  globalThis.nijanDesktop={};
  let pending=true,peeks=0;
  const old=globalThis.TASyncDirectory;
  globalThis.TASyncDirectory={async peekBound(kind,target){peeks++;assert.equal(kind,'worldBooks');assert.equal(target,'token');return {name:'Harbor.json',bytes:buffer,hash:hash(buffer),pending};}};
  try{
    const report=await overview.scan(null,{readBound:true});
    assert.equal(report.rows[0].status,'pending');assert.equal(report.rows[0].bound,true);assert.ok(report.rows[0].file.key);
    assert.equal((await report.inspect('worldBooks',0,report.rows[0].file.key)).status,'pending');
    pending=false;const current=await overview.scan(null,{readBound:true});
    assert.equal(current.rows[0].status,'matched');assert.ok(current.rows[0].checkedAt);
    const source=directory([item('worldBooks','w','Harbor.json',buffer)],{link:{kind:'worldBooks',key:'w'}}).source;
    pending=true;assert.equal((await overview.scan(source)).rows[0].status,'pending');
    assert.ok(peeks>=4);assert.ok(!binding.record.pending);
  }finally{globalThis.TASyncDirectory=old;delete globalThis.nijanDesktop;}
});

test('PNG edition choice is explicit and a changed portrait stays visible next to text changes',async()=>{
  const image=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGOYJq70HwAD5QHPU17lfAAAAABJRU5ErkJggg==','base64');
  const base=nativeCard(),v3={...nativeCard('V3 text','V3 Pilot'),spec:'chara_card_v3',spec_version:'3.0'};
  const dual=TAPng.writeCardVariants(image,{chara:base,ccv3:v3});
  const card=libraryCard(base),source=directory([item('characters','dual','Captain.png',dual)]).source;
  const oldBitmap=globalThis.createImageBitmap;
  globalThis.createImageBitmap=async()=>({width:1,height:1,close(){}});
  try{
    setup({characters:[card]});
    const variant=await overview.scan(source);
    assert.equal(variant.rows[0].status,'variant');assert.ok(variant.rows[0].file.aliases.includes('Pilot'));
    const editions=await variant.inspect('characters',0,'dual');
    assert.ok(editions.requiresEdition);
    assert.ok(editions.editionDifferences.some(d=>d.field==='description' && d.disk==='Original' && d.local==='V3 text'));
    const selected=await variant.inspect('characters',0,'dual','chara');
    assert.equal(selected.status,'first');assert.equal(selected.edition,'chara');assert.equal(selected.excerpt,'Original');
    assert.ok(selected.differences.some(d=>d.field==='portrait'));
    const third=await variant.inspect('characters',0,'dual','ccv3');
    assert.equal(third.edition,'ccv3');assert.equal(third.excerpt,'V3 text');assert.ok(third.differences.some(d=>d.field==='description'));
    const opening='📖'.repeat(500);
    const long=TAPng.writeCardVariants(image,{chara:nativeCard(opening+'Paper ending'),ccv3:{...v3,data:{...v3.data,description:opening+'Digital ending'}}});
    const longBook=await overview.scan(directory([item('characters','long','Captain.png',long)]).source);
    const ending=(await longBook.inspect('characters',0,'long')).editionDifferences.find(d=>d.field==='description');
    assert.ok(ending.disk.endsWith('Paper ending') && ending.local.endsWith('Digital ending'));
    assert.ok(ending.disk.isWellFormed() && ending.disk.length<245);
    setup({characters:[card],bindings:[{kind:'characters',id:0,record:{name:'Captain.png',stamp:'await',needsVerify:true}}]});
    const waiting=await overview.scan(source),pending=await waiting.inspect('characters',0,'dual');
    assert.equal(waiting.rows[0].status,'verify');assert.equal(pending.status,'verify');assert.ok(pending.requiresEdition);
    assert.equal((await waiting.inspect('characters',0,'dual','ccv3')).status,'verify');
    const single=TAPng.writeCardVariants(image,{chara:base}), local=structuredClone(card);
    const art=await TAPng.portraitFingerprint(image);
    // Two valid single-pixel RGBA portraits with different colors.
    const other=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGPQWJ38HwAEawI2R8+33gAAAABJRU5ErkJggg==','base64');
    const oldArt=await TAPng.portraitFingerprint(other);
    assert.notEqual(oldArt,art);
    local.avatarAssetId=0;local.description='Revised at the desk';
    const record={name:'Captain.png',stamp:'link',base,baseArt:oldArt,baseLocalArt:oldArt,variant:'chara'};
    setup({characters:[local],assets:[{id:0,dataUrl:'data:image/png;base64,'+other.toString('base64')}],bindings:[{kind:'characters',id:0,record}]});
    const bound=directory([item('characters','p','Captain.png',single)],{link:{kind:'characters',key:'p'}}).source;
    const report=await overview.scan(bound);assert.equal(report.rows[0].status,'both');
    const detail=await report.inspect('characters',0,'p');
    assert.deepEqual(detail.differences.map(d=>[d.field,d.kind]),[['portrait','disk'],['description','local']]);
    assert.ok(detail.portrait.disk instanceof Blob && detail.portrait.local instanceof Blob);
  }finally{if(oldBitmap)globalThis.createImageBitmap=oldBitmap;else delete globalThis.createImageBitmap;}
});
