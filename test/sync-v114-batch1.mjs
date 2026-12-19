import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import cardFiles from '../electron/card-sync.js';
import worldFiles from '../electron/world-sync.js';
import syncFiles from '../electron/sync-file.js';

const copy=structuredClone;
const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64');
const json=value=>new TextEncoder().encode(JSON.stringify(value));
const keyFor=key=>JSON.stringify(key);

// A minimal IndexedDB scheduler. Keys retain their types, and promise callbacks
// may queue more requests before a transaction commits. Test both v6 layouts.
function database(indexed) {
  const data={library:new Map(),libraryRecords:new Map()};
  const db={name:'quilvori-library',transaction() {
    let aborted=false;
    const pending=[],before=copy(data);
    function request(read) {
      const req={};
      pending.push(()=>{req.result=copy(read());req.onsuccess?.();});
      return req;
    }
    function cursor(rows) {
      const req={};
      function advance(){
        const pair=rows.shift();
        req.result=pair?{key:pair[0],value:copy(pair[1]),continue(){pending.push(advance);}}:null;
        req.onsuccess();
      }
      pending.push(advance);
      return req;
    }
    const tx={abort(){aborted=true;},objectStore(name) {
      const table=data[name];
      const rows=range=>Array.from(table,([key,value])=>[JSON.parse(key),value])
        .filter(([key])=>!range || key[0]===range.prefix);
      return {transaction:tx,indexNames:{contains:()=>indexed},
        index:field=>({getAllKeys:id=>request(()=>rows().filter(([,row])=>row[field]===id).map(([key])=>key))}),
        get:key=>request(()=>table.get(keyFor(key))),getKey:key=>request(()=>table.has(keyFor(key))?key:undefined),
        getAll:range=>request(()=>rows(range).map(([,value])=>value)),
        openKeyCursor:range=>cursor(rows(range)),openCursor:range=>cursor(rows(range)),
        put:(value,key=value.key)=>table.set(keyFor(key),copy(value)),
        clear:()=>table.clear(),delete:key=>table.delete(keyFor(key)),
      };
    }};
    setImmediate(function run(){
      if(aborted){Object.assign(data,before);tx.onabort();return;}
      if(!pending.length){tx.oncomplete?.();return;}
      while(pending.length && !aborted)pending.shift()();
      setImmediate(run);
    });
    return tx;
  }};
  return {data,indexedDB:{open:()=>{const req={result:db};setImmediate(()=>req.onsuccess());return req;}}};
}

async function fixture({indexed=true,shared=false,unnumbered=false}={}) {
  const {data,indexedDB}=database(indexed),storage=new Map(),transfers=[],downloads=[];
  const env=vm.createContext({indexedDB,crypto,TextEncoder,TextDecoder,structuredClone,URL,Blob,Uint8Array,ArrayBuffer,atob,btoa,
    CustomEvent,Event,TAPairReviewPanel:{noteTransfer:(_lib,transfer)=>transfers.push(transfer)},IDBKeyRange:{bound:start=>({prefix:start[0]})},
    createImageBitmap:async()=>({close(){}}),
    localStorage:{getItem:key=>storage.get(key) ?? null,setItem:(key,value)=>storage.set(key,value),removeItem:key=>storage.delete(key)}});
  for(const name of ['resource-source','store','library-db','png','formats','world-sync','card-sync'])
    vm.runInContext(readFileSync(new URL('../js/'+name+'.js',import.meta.url),'utf8'),env,{filename:name});
  const {TAStore:store,TALibraryDB:db,TAFormats:formats,TAFileSync:files}=env;
  const state={},entry={id:0,keys:['quay'],comment:'Pier',content:'Old pier.',locked:true};
  if(!unnumbered)entry.stUid=0;
  const book={id:0,name:'Harbor',entries:[entry]},card={id:0,name:'Pilot',description:'Welcome.',lockedFields:['description'],embeddedBookId:'0'};
  const peer={id:7,name:'Reader',...(shared?{embeddedBookId:0}:{})};
  const initial=store.verify({characters:[card,peer],worldBooks:[book,{id:7,name:'Coast',entries:[]}]});
  const save=async(next,options={})=>{
    const claim=options.fileBinding ?? options.worldSync;
    await store.save(next,null,[],null,options.scopes,null,null,[],claim);
    state.lib=next;
  };
  storage.set(store.KEY,JSON.stringify(initial));
  env.TAUI={state,flush:async()=>true,t:value=>value,safeName:value=>value,
    mount:(_views,loaded)=>{assert.ok(loaded.library,loaded.message);state.lib=loaded.library;},
    commitLibrary:async(next,...args)=>save(next,args.at(-1)),
    downloadBlob:(name,blob)=>downloads.push({name,blob})};
  env.TAHistory={commitWorks:async(next,targets,options)=>save(next,options)};
  await db.start({});
  const cardPng=async(card,book)=>env.TAPng.embedChara(pixel,JSON.stringify(formats.characterToCard(card,book)));
  env.TACharacterEditor={makeCardPng:cardPng};
  env.TAPortraitImage={read:async()=>({png:pixel,mime:'image/png'})};
  env.TACardPortraits.makeAsset=async(id,name)=>({id,name,kind:'avatar',dataUrl:'data:image/png;base64,'+pixel.toString('base64')});
  const seed=(key,value)=>data.library.set(keyFor(key),copy(value));
  return {env,db,state,files,store,formats,save,seed,transfers,downloads,cardPng,
    cards:env.TACardSyncSession,worlds:env.TAWorldSyncSession};
}

async function comparison(options) {
  const ctx=await fixture(options),{env,state,formats,files,seed,cards,cardPng}=ctx;
  const card=state.lib.characters[0],book=state.lib.worldBooks[0];
  card.stMetadata=formats.cardToCharacter(formats.characterToCard(card,book)).stMetadata;
  const disk=copy(book);
  disk.entries[0].content='New pier.';
  const base=formats.characterToCard(card,book),bytes=await cardPng(card,disk);
  if(options?.write)card.scenario='Local revision.';
  const file={target:'card-grant',name:'Pilot.png',bytes,hash:await files.digest(bytes)};
  env.nijanDesktop={cardSyncPick:async()=>file,cardSyncRead:async()=>file};
  const binding={name:'Harbor.json',target:'world-grant',stamp:'original',base:formats.bookToWorldInfo(book),hash:'world-hash'};
  if(!options?.unbound)seed(['worldSync','0'],binding);
  seed(['cardSync',0],{base,target:file.target,stamp:'card',name:file.name});
  const view=await cards.prepare(await cards.inspect('0'));
  assert.ok(view.rows.some(row=>row.field==='character_book.content'));
  return {...ctx,view,binding,file};
}

for(const unbound of [false,true])test('PNG updates an existing '+(unbound?'unowned':'file-linked')+' book in place and preserves local locks',async()=>{
  const {env,cards,view,state,db,binding}=await comparison({unbound});
  assert.equal(view.bookMode,'update');
  assert.equal(await cards.apply(view,{}),'sync.matched');
  const [book]=state.lib.worldBooks,card=state.lib.characters[0];
  assert.equal(state.lib.worldBooks.length,2);
  assert.equal(card.embeddedBookId,'0');
  assert.equal(book.id,0);
  assert.equal(book.entries[0].content,'New pier.');
  assert.equal(book.entries[0].locked,true);
  assert.deepEqual(copy(card.lockedFields),['description']);
  assert.deepEqual(await db.worldBinding(0),unbound?null:copy(binding));
  if(!unbound)assert.equal(env.TAWorldSync.hasLocalChanges(binding.base,book,binding.name),true);
  assert.equal(await cards.dirty(await cards.binding('0'),card),false);
});

for(const [shared,choice] of [[false,'copy'],[true,null],[true,'update']]){
  test('book handling with shared='+shared+' and selection '+(choice ?? 'default'),async()=>{
    const {cards,state,view,db,binding,store}=await comparison({shared});
    assert.equal(view.bookMode,shared?'copy':'update');
    await cards.apply(view,choice?{bookMode:choice}:{});
    const selected=state.lib.characters[0].embeddedBookId,book=store.byId(state.lib.worldBooks,selected);
    assert.equal(book.entries[0].content,'New pier.');
    assert.equal(book.entries[0].locked,true);
    if(shared)assert.equal(state.lib.characters[1].embeddedBookId,0);
    if(choice==='update'){
      assert.equal(selected,'0');assert.equal(state.lib.worldBooks.length,2);
    }else{
      assert.ok(!store.sameId(selected,0));assert.equal(state.lib.worldBooks.length,3);
      assert.equal(store.byId(state.lib.worldBooks,'0').entries[0].content,'Old pier.');
    }
    assert.deepEqual(await db.worldBinding(0),copy(binding));
  });
}

test('an in-place approval does not authorize a changed binding, a new co-owner or a pending write',async()=>{
  for(const scenario of ['relinked','shared','writing']){
    const {view,state,seed,binding,cards}=await comparison();
    if(scenario==='shared')state.lib.characters[1].embeddedBookId='0';
    else seed(['worldSync','0'],scenario==='writing'?{...binding,pending:{}}:{...binding,target:'another',stamp:'new'});
    await assert.rejects(cards.apply(view,{}),{code:'sync.staleWork'});
    assert.equal(state.lib.worldBooks[0].entries[0].content,'Old pier.');
  }
});

test('a two-phase card write retains explicit approval across its durable journal and readback',async()=>{
  const {env,db,view,binding,files,cards,state}=await comparison({write:true});
  let writes=0;
  env.nijanDesktop.cardSyncWrite=async(target,prior,bytes,operationId)=>{
    const staged=await cards.binding('0');
    assert.equal(staged.pending.allowBoundBookUpdate,true);
    assert.equal(staged.pending.bookGuard.stamp,binding.stamp);
    assert.equal(prior,view.file.hash);assert.equal(target,view.file.target);writes++;
    const hash=await files.digest(bytes);
    return {...view.file,hash,bytes,receipt:{kind:'write',operationId,hash}};
  };
  assert.equal(await cards.apply(view,{}),'card.written');
  assert.equal(writes,1);
  const record=await cards.binding(0);
  assert.equal(record.pending,undefined);
  assert.equal(record.base.data.scenario,'Local revision.');
  assert.equal(state.lib.worldBooks[0].entries[0].content,'New pier.');
  assert.equal(state.lib.characters[0].embeddedBookId,'0');
  assert.deepEqual(await db.worldBinding('0'),copy(binding));
});

test('a binding change after the last preview check aborts the joint save transaction',async()=>{
  const {env,cards,view,seed,binding,state}=await comparison();
  const commit=env.TAHistory.commitWorks;
  env.TAHistory.commitWorks=async(...args)=>{
    seed(['worldSync','0'],{...binding,stamp:'intervening'});
    return commit(...args);
  };
  await assert.rejects(cards.apply(view,{}),{code:'sync.staleWork'});
  assert.equal(state.lib.worldBooks[0].entries[0].content,'Old pier.');
  assert.equal((await cards.binding(0)).stamp,'card');
});

test('standalone disk edits preserve local entry locks matched by UID',async()=>{
  const {env,state,formats}=await fixture(),book=state.lib.worldBooks[0];
  const base=formats.bookToWorldInfo(book),disk=copy(base);
  disk.entries[0].content='Changed';
  const result=env.TAWorldSync.resolve(env.TAWorldSync.review(base,book,disk,'Book.json'));
  assert.equal(result.book.entries[0].locked,true);
  assert.equal(result.book.entries[0].content,'Changed');
  assert.ok(!Object.hasOwn(result.document.entries[0],'locked'));
});

for(const indexed of [true,false]){
  test('v6 ownership and full saves preserve numeric aliases and ignore deleted works, indexes='+indexed,async()=>{
    const {db,state,save,seed}=await fixture({indexed});
    const claim={stamp:'real',target:'grant-a',slot:'native-a'},deleted={...claim,stamp:'orphan',pending:{}};
    seed(['worldSync','0'],claim);
    seed(['worldSync',22],deleted);seed(['cardSync','33'],deleted);
    assert.deepEqual(copy(await db.fileOwners('worldBooks',0,claim)),[]);
    assert.deepEqual(copy(await db.fileOwners('characters',0,claim)),
      [{kind:'worldBooks',id:'0',stamp:'real',busy:false}]);
    await save(state.lib);
    assert.deepEqual(await db.worldBinding(0),claim);
    assert.deepEqual(await db.worldBinding('0'),claim);
    assert.equal(await db.worldBinding(22),null);
    assert.equal(await db.workBinding('characters',33),null);
    const next={...claim,stamp:'committed'};
    await save(state.lib,{scopes:[['meta']],worldSync:{id:0,expected:'real',next}});
    assert.deepEqual(await db.worldBinding('0'),next);
    assert.equal((await db.syncInventory()).bindings.length,1);
    const changed=copy(state.lib);changed.worldBooks[0].id='0';
    await save(changed);
    assert.deepEqual(await db.worldBinding('0'),next);
  });
}

for(const kind of ['worldBooks','characters']){
  test('editor claim transfer for '+kind+' is atomic, guarded, and leaves manuscripts intact',async()=>{
    const {env,state,seed,db,cards,worlds,formats,files,transfers}=await fixture();
    const card=kind==='characters',key=card?'cardSync':'worldSync',session=card?cards:worlds;
    const other={name:'Link.json',target:'other',stamp:'original'};
    const document=card?formats.characterToCard(state.lib.characters[0],state.lib.worldBooks[0]):
      formats.bookToWorldInfo(state.lib.worldBooks[0]);
    const bytes=json(document),file={name:other.name,target:other.target,bytes,document,hash:await files.digest(bytes)};
    env.nijanDesktop={[key+'Read']:async()=>file,[key+'Pick']:async()=>file};
    seed([key,'0'],other);
    await assert.rejects(session.inspect(7),{code:'sync.otherOwner'});
    assert.equal(await session.inspect('7',null,()=>false),null);
    assert.deepEqual(await session.binding(0),other);
    seed([key,'0'],{...other,needsVerify:true});
    assert.equal(await session.inspect(7,null,({busy})=>{assert.equal(busy,true);return true;}),null);
    assert.equal(await session.binding(7),null);
    seed([key,'0'],other);
    const before=copy(state.lib);
    await assert.rejects(session.inspect(7,null,({owners})=>{
      assert.equal(owners[0].id,'0');seed([key,'0'],{...other,stamp:'changed'});return true;
    }),{code:'sync.otherOwner'});
    assert.equal((await db.workBinding(kind,'0')).stamp,'changed');
    assert.equal(await session.binding(7),null);
    const result=await session.inspect(7,null,({owners,busy})=>{
      assert.equal(busy,false);assert.match(files.ownerLabel(owners[0]),/\(#0\)/);return true;
    });
    assert.equal(await session.binding(0),null);
    assert.equal((await session.binding('7')).target,other.target);
    assert.equal(result.record.base,null);
    assert.deepEqual(copy(state.lib),before);
    assert.equal(transfers.length,1);
    assert.deepEqual(copy(transfers[0]),{kind,id:7,owners:[{kind,id:'0',stamp:'changed',busy:false}]});
  });
}

test('an existing duplicate link cannot recover another owner’s pending write',async()=>{
  const {env,seed,worlds}=await fixture();
  const grant={name:'Book.json',target:'same-grant'};
  seed(['worldSync',0],{...grant,stamp:'source',pending:{kind:'write'}});
  seed(['worldSync',7],{...grant,stamp:'destination'});
  env.nijanDesktop={worldSyncPick:()=>assert.fail(),worldSyncRead:()=>assert.fail('busy journal must not be opened')};
  let offered=false;
  const result=await worlds.inspect(7,null,({busy})=>{offered=true;assert.equal(busy,true);return true;});
  assert.equal(result,null);assert.equal(offered,true);
  assert.equal((await worlds.binding(0)).pending.kind,'write');
  assert.equal((await worlds.binding(7)).stamp,'destination');
});

test('numeric and string aliases share the same per-work synchronization queue',async()=>{
  const {files}=await fixture();
  const events=[];
  let start,finish;
  const started=new Promise(resolve=>start=resolve),done=new Promise(resolve=>finish=resolve);
  const a=files.withWork('world',0,async()=>{events.push('a');start();await done;events.push('complete');});
  await started;
  const b=files.withWork('world','0',()=>events.push('b'));
  await new Promise(resolve=>setImmediate(resolve));
  finish();await Promise.all([a,b]);
  assert.deepEqual(events,['a','complete','b']);
});

test('web fallback uses distinct names and makes no unverified desktop claim',async()=>{
  const {cards,worlds,downloads}=await fixture();
  await cards.quickExport('0');await cards.quickExport(0);
  await worlds.quickExport(0);await worlds.quickExport('0');
  assert.equal(new Set(downloads.map(row=>row.name)).size,4);
  assert.match(downloads[0].name,/^Pilot .+\.png$/);assert.match(downloads[2].name,/^Harbor .+\.json$/);
  assert.equal(await cards.binding(0),null);assert.equal(await worlds.binding(0),null);
});

test('quick export binds the actual hash and UID baseline, while failed or cancelled relinks retain the old grant',async()=>{
  const {env,state,cards,worlds,files}=await fixture({unnumbered:true});
  const written=[];
  async function create(name,extension,bytes,change){
    const file={name:name+extension,target:'new-'+written.length,hash:await files.digest(bytes),folderLabel:'sample'};
    written.push({bytes,change});return file;
  }
  env.nijanDesktop={cardSyncQuickExport:create,worldSyncQuickExport:create};
  // Match the normal editor export even with a numeric-zero sticker pack.
  state.lib.stickerPacks=[{id:0,name:'Harbor stickers',stickers:[]}];
  state.lib.worldBooks[0].stickerPackId='0';
  const bookFile=await worlds.quickExport('0',{changeFolder:true});
  const bookRecord=await worlds.binding(0);
  assert.equal(bookRecord.target,bookFile.target);assert.equal(bookRecord.hash,bookFile.hash);
  assert.deepEqual(copy(bookRecord.base),JSON.parse(new TextDecoder().decode(written[0].bytes)));
  assert.equal(written[0].change,true);
  assert.equal(bookRecord.base.stickerPack,'Harbor stickers');
  assert.equal(state.lib.worldBooks[0].stBookFields?.stickerPack,undefined);
  assert.equal(env.TAWorldSync.review(bookRecord.base,state.lib.worldBooks[0],bookRecord.base,bookFile.name).rows.length,0);
  assert.equal(env.TAWorldSync.hasLocalChanges(bookRecord.base,state.lib.worldBooks[0],bookFile.name),false);
  assert.equal(state.lib.worldBooks[0].entries[0].stUid,0);
  assert.equal(state.lib.worldBooks[0].entries[0].locked,true);
  const png=await cards.quickExport('0'),record=await cards.binding(0);
  assert.equal(record.target,png.target);assert.equal(record.hash,png.hash);
  assert.equal(await cards.dirty(record,state.lib.characters[0]),false);
  env.nijanDesktop.cardSyncPick=()=>assert.fail('A bound card must use its grant');
  env.nijanDesktop.cardSyncRead=async()=>({...png,bytes:written[1].bytes});
  const matched=await cards.prepare(await cards.inspect('0'));
  assert.equal(matched.rows.length,0);
  assert.equal(await cards.quickExport(0,{confirmRelink:()=>false}),null);
  assert.equal(written.length,2);
  const nextFile=await cards.quickExport('0',{extension:'.json',confirmRelink:()=>true});
  const replaced=await cards.binding(0);
  assert.equal(replaced.target,nextFile.target);assert.equal(replaced.name,'Pilot.json');
  assert.notEqual(replaced.target,record.target);
  assert.equal(await cards.dirty(replaced,state.lib.characters[0]),false);
  env.nijanDesktop.worldSyncQuickExport=async(...args)=>{
    state.lib.worldBooks[0].name='Edited elsewhere';return create(...args);
  };
  await assert.rejects(worlds.quickExport(0,{confirmRelink:()=>true}),{code:'sync.exportUnlinked'});
  assert.deepEqual(await worlds.binding(0),bookRecord);
});

async function directoryFixture(t) {
  const parent=await fs.realpath(os.tmpdir()),root=await fs.mkdtemp(path.join(parent,'quilvori-quick-export-'));
  t.after(async()=>{
    const dir=await fs.realpath(root);
    assert.equal(dir,root);
    assert.equal(path.dirname(dir),parent);
    assert.ok(path.basename(dir).startsWith('quilvori-quick-export-'));
    await fs.rm(dir,{recursive:true,force:true,maxRetries:4,retryDelay:80});
  });
  const profile=path.join(root,'profile'),st=path.join(root,'st'),user=path.join(st,'data','reader');
  const books=path.join(user,'worlds'),cards=path.join(user,'characters'),custom=path.join(root,'Custom');
  for(const dir of [profile,books,cards,custom])await fs.mkdir(dir,{recursive:true});
  await fs.writeFile(path.join(user,'settings.json'),'{}');
  return {root,profile,st,user,books,cards,custom};
}

test('desktop disk grants create names exclusively, survive a restart, and reveal only a valid file',async t=>{
  const {profile,books,cards,custom,st}=await directoryFixture(t);
  const target={path:st,user:'reader'};
  assert.equal(await syncFiles.exportFolder('cards','',target,custom),cards);
  assert.equal(await syncFiles.exportFolder('worlds','',target,custom),books);
  assert.equal(await syncFiles.exportFolder('worlds',custom,target,books),custom);
  assert.equal(await syncFiles.exportFolder('cards','',null,custom),custom);
  assert.equal(await syncFiles.exportFolder('cards','',null,''),null);
  const world=worldFiles.createWorldSync(profile),card=cardFiles.createCardSync(profile);
  const ctx=await fixture(),{formats,state,cardPng}=ctx;
  const info=json(formats.bookToWorldInfo(state.lib.worldBooks[0]));
  const png=await cardPng(state.lib.characters[0],state.lib.worldBooks[0]);
  const character=json(formats.characterToCard(state.lib.characters[0],state.lib.worldBooks[0]));
  for(const [service,dir,ext,bytes] of [[world,books,'.json',info],[card,cards,'.png',png],[card,cards,'.json',character]]){
    const first=path.join(dir,'Harbor'+ext);
    await fs.writeFile(first,'Do not replace');
    const stable=copy(bytes);
    const creating=service.quickExport(dir,'Harbor',ext,stable);
    stable.fill(0);
    const result=await creating;
    assert.deepEqual(Object.keys(result).sort(),['folderLabel','hash','name','target']);
    assert.equal(result.name,'Harbor (2)'+ext);assert.equal(result.folderLabel,path.basename(dir));
    assert.equal(await fs.readFile(first,'utf8'),'Do not replace');
    assert.deepEqual(await fs.readFile(path.join(dir,result.name)),Buffer.from(bytes));
    const restart=dir===books?worldFiles.createWorldSync(profile):cardFiles.createCardSync(profile);
    assert.equal((await restart.read(result.target)).hash,result.hash);
    let revealed;
    await restart.reveal(result.target,file=>{revealed=file;});
    assert.equal(revealed,path.join(dir,result.name));
    await assert.rejects(restart.reveal(first,()=>assert.fail('A path is not a private grant')));
    const concurrent=await Promise.all([service.quickExport(dir,'Harbor',ext,bytes),restart.quickExport(dir,'Harbor',ext,bytes)]);
    assert.deepEqual(concurrent.map(item=>item.name).sort(),['Harbor (3)'+ext,'Harbor (4)'+ext]);
  }
  ctx.env.nijanDesktop={
    worldSyncQuickExport:(...args)=>world.quickExport(books,...args.slice(0,3)),
    cardSyncQuickExport:(...args)=>card.quickExport(cards,...args.slice(0,3)),
  };
  const worldGrant=await ctx.worlds.quickExport('0'),cardGrant=await ctx.cards.quickExport(0);
  const worldRecord=await ctx.worlds.binding(0),cardRecord=await ctx.cards.binding('0');
  assert.equal(worldRecord.target,worldGrant.target);assert.equal(cardRecord.target,cardGrant.target);
  assert.deepEqual((await world.read(worldRecord.target)).document,copy(worldRecord.base));
  assert.equal((await card.read(cardRecord.target)).hash,cardRecord.hash);
  const installed=await fs.readdir(books);
  for(const name of ['../out','..\\out','x:stream','a/../b','NUL','a.','bad\0name'])
    await assert.rejects(world.quickExport(books,name,'.json',info),{code:'world-sync-invalid'});
  await assert.rejects(world.quickExport(books,'Book','.png',png),{code:'world-sync-invalid'});
  await assert.rejects(card.quickExport(cards,'Book','.png',character),{code:'card-sync-invalid'});
  await assert.rejects(world.quickExport(books,'Book','.json',json({})),{code:'world-sync-invalid'});
  const alias=path.join(custom,'alias');
  await fs.symlink(books,alias,process.platform==='win32'?'junction':'dir');
  await assert.rejects(world.quickExport(alias,'Book','.json',info),{code:'world-sync-unsafe'});
  assert.deepEqual(await fs.readdir(books),installed);
});
