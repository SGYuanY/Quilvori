import assert from 'node:assert/strict';
import {createHash,webcrypto} from 'node:crypto';
import {readFileSync,readdirSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
const plain=x=>JSON.parse(JSON.stringify(x));
const json=(value,space=0)=>new TextEncoder().encode(JSON.stringify(value,null,space));
const file=(value,name='input.json')=>{
  const bytes=value instanceof Uint8Array?value:json(value);
  return {name,size:bytes.length,arrayBuffer:async()=>bytes.slice().buffer};
};
const source=name=>({author:{name},postUrl:'https://example.com/posts/'+name});
const world=(content='Low tide',author='A',uid=0)=>({name:'Pier',description:'Maps',
  extensions:{quilvori_source:source(author),vendor:{opaque:9}},entries:[{id:uid,comment:'Clock',keys:['fog'],content,
    extensions:{realmweave_category:'Other',vendor:{flag:false}}}]});
const card=(description='One',book=world(),name='Pilot')=>({spec:'chara_card_v2',data:{name,description,
  ...(book && {character_book:book}),extensions:{vendor:{title:'archive'}}}});
const cardKey='cards/pilot.json',worldKey='worlds/pier.json';
const reviewed={externalChanges:'review'};
function fixture(){
  const labels={},env=vm.createContext({URL,TextEncoder,TextDecoder,Uint8Array,Uint32Array,DataView,console,
    crypto:webcrypto,structuredClone,btoa,atob,TAI18n:{add:(p,t)=>Object.assign(labels,p,t)}});
  for(const script of ['resource-source','png','formats','store','entry-impact','library-actions','folder-import',
    'workspace-phrases','integrity-phrases','integrity-panel'])vm.runInContext(read('js/'+script+'.js'),env,{filename:script});
  const {TAFolderImport:api,TAStore:store,TAFormats:formats,TAIntegrityPanel:integrity,TALibraryActions:ops}=env;
  const saves=[],prompts=[],reads=[];
  const ui=env.TAUI={state:{lib:store.emptyLibrary()},t:(key,vars)=>labels[key]?.zh?.replace('{count}',vars?.count) || key,
    ask:async prompt=>{prompts.push(prompt);return 'open';},
    readDataUrl:async f=>'data:image/png;base64,'+Buffer.from(await f.arrayBuffer()).toString('base64'),
    commitLibrary:async lib=>{saves.push(lib);ui.state.lib=lib;}};
  const scan=(lib,files,options=reviewed)=>api.importAll(lib,{cards:'cards',worlds:'worlds'},{
    list:async folder=>Object.keys(files).filter(key=>key.startsWith(folder+'/')).map(full=>({full,name:full.split('/').at(-1)})),
    read:async key=>{reads.push(key);const data=files[key];return data instanceof Uint8Array?data:json(data);},
  },options);
  const apply=(result,decisions)=>api.applyExternalChanges(result.library,result.pending,decisions,
    {report:result.report,remainingAvatarBudget:result.remainingAvatarBudget});
  const png=(value,other=false)=>env.TAPng.embedChara(Uint8Array.from(Buffer.from(other?
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=':
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZlsAAAAASUVORK5CYII=','base64')),JSON.stringify(value));
  return {env,api,store,formats,integrity,ops,scan,apply,png,ui,saves,reads,prompts,labels};
}

test('random local IDs never split an embedded manuscript or clone a matching card',async()=>{
  const {scan,store,api}=fixture();
  const {library}=await scan(store.emptyLibrary(),{[cardKey]:card()});
  const [actor]=library.characters,[linked]=library.worldBooks;
  linked.id=0;linked.entries[0].id='other';actor.embeddedBookId='0';
  const {library:next,report}=await scan(library,{'cards/other.json':card('One',world('Low tide','A',44))});
  assert.equal(report.unchanged,1);assert.equal(next.characters.length,1);assert.equal(next.worldBooks.length,1);
  assert.equal(next.settings.folderImports['cards/other.json'].id,actor.id);
  assert.equal(api.bookContentSignature(linked),api.bookContentSignature({...linked,stOriginalData:true,id:'00'}));
  const distinct=await scan(next,{'cards/new.json':card('One',world('Low tide','B'))});
  assert.equal(distinct.report.cards,1);assert.equal(distinct.report.books,1);
});

test('standalone editions keep native IDs and container identity while embedded copies can reuse either',async()=>{
  const {scan,store}=fixture();
  const standalone={...world(),originalData:world()};
  const first=await scan(store.emptyLibrary(),{[cardKey]:card(),[worldKey]:standalone});
  assert.equal(first.report.books,1);assert.equal(first.library.worldBooks[0].stOriginalData,true);
  assert.equal(first.library.characters[0].embeddedBookId,first.library.worldBooks[0].id);
  const {library}=await scan(first.library,{'worlds/no-original.json':world(),'worlds/other-uid.json':world('Low tide','A',7)});
  assert.deepEqual(plain(library.worldBooks.map(row=>[!!row.stOriginalData,row.entries[0].stUid])),[[true,0],[false,0],[false,7]]);
});

test('v1.14 hashes still match reformatting after local card edits, but never authorize a changed book',async()=>{
  const {scan,store,formats}=fixture();
  const {library}=await scan(store.emptyLibrary(),{[cardKey]:card()});
  const [actor]=library.characters,receipt=library.settings.folderImports[cardKey];
  const fields=['name','description','personality','scenario','first_mes','mes_example','creator_notes','system_prompt',
    'post_history_instructions','alternate_greetings','tags','creator','character_version','talkativeness'];
  const stable=value=>Array.isArray(value)?value.map(stable):value && typeof value==='object'?
    Object.fromEntries(Object.keys(value).sort().map(k=>[k,stable(value[k])])):value;
  const legacy={...Object.fromEntries(fields.map(k=>[k,actor[k]])),...formats.signatureMetadata(actor),embeddedBookId:actor.embeddedBookId};
  actor.folderTextHash=receipt.textHash=createHash('sha256').update(JSON.stringify(stable(legacy))).digest('hex');
  actor.description='Local edit';
  const next=await scan(library,{[cardKey]:json(card(),2),'cards/moved.json':card()});
  assert.equal(next.report.pendingChanges.length,0);assert.equal(next.report.unchanged,2);
  assert.equal(next.library.characters.length,1);assert.equal(next.library.characters[0].description,'Local edit');
  const split=await scan(library,{[cardKey]:card('One',world('High tide'))});
  assert.equal(split.report.pendingChanges[0].changeKind,'book');assert.equal(split.library.worldBooks.length,1);
});

test('formatting and library exports update receipts without overwriting local drafts or leaving orphan books',async()=>{
  const {scan,store,formats}=fixture();
  const {library}=await scan(store.emptyLibrary(),{[cardKey]:card(),[worldKey]:world()});
  const actor=library.characters[0],book=library.worldBooks[0];
  actor.description='Edited';book.entries[0].content='High tide';
  const spaced=await scan(library,{[cardKey]:json(card(),2),[worldKey]:json(world(),2)});
  assert.equal(spaced.report.pendingChanges.length,0);assert.equal(spaced.library.worldBooks.length,1);
  const files={[cardKey]:formats.characterToCard(actor,book),[worldKey]:formats.bookToWorldInfo(book)};
  const saved=await scan(spaced.library,files);
  assert.equal(saved.report.failed.length,0);assert.equal(saved.report.pendingChanges.length,0);
  assert.equal(saved.report.unchanged,2);assert.equal(saved.library.worldBooks.length,1);
  assert.equal(saved.library.settings.folderImports[cardKey].id,actor.id);
  assert.equal(saved.library.settings.folderImports[worldKey].id,book.id);
  assert.equal(saved.library.worldBooks[0].entries[0].stExtensions.vendor.flag,false);
});

test('native exports scanned at new paths match local works without ignoring metadata or original IDs',async()=>{
  const {store,api,formats,scan,ui}=fixture(),lib=store.emptyLibrary();
  const actor={id:0,name:'Pilot',description:'Original',embeddedBookId:'0',stMetadata:{extra:{vendor:'kept'}}};
  const book=api.makeBook(world(),'Pier');book.id=0;
  lib.characters.push(actor);lib.worldBooks.push(book);
  const diskCard=formats.characterToCard(actor,book),diskWorld=formats.bookToWorldInfo(book);
  const result=await scan(lib,{[cardKey]:diskCard,[worldKey]:diskWorld});
  assert.deepEqual([result.report.cards,result.report.books,result.report.unchanged],[0,0,2]);
  assert.equal(result.library.settings.folderImports[cardKey].id,0);
  assert.equal(result.library.settings.folderImports[worldKey].id,0);
  assert.equal(result.library.characters[0].stMetadata.extra.vendor,'kept');
  ui.state.lib=lib;
  assert.equal((await api.importDocument('character',file(diskCard))).reused,true);
  const friend=await api.importDocument('character',file({...diskCard,data:{...diskCard.data,name:'Friend'}}));
  assert.equal(friend.bookReused,true);assert.equal(friend.card.embeddedBookId,0);
  diskCard.data.vendor='different';
  diskWorld.entries[0].uid=7;
  const split=await scan(result.library,{[cardKey]:diskCard,[worldKey]:diskWorld});
  assert.equal(split.report.pendingChanges.length,2);
  assert.ok(split.report.pendingChanges.every(entry=>!entry.hasLocalEdits));
  assert.equal(split.library.worldBooks.length,1);
});

function loadEditor({env,ui,store}){
  ui.assetById=id=>store.byId(ui.state.lib.assets,id);
  env.TAWorkEditorTools={};env.TACollectionControls={};
  env.TAPortraitImage={read:async url=>({png:Uint8Array.from(Buffer.from(url.split(',')[1],'base64'))})};
  vm.runInContext(read('js/character-editor.js'),env,{filename:'character-editor'});
}

async function dualPng(keyword='chara'){
  const f=fixture(),{env,scan,store,ui,png}=f,key='cards/pilot.png';
  const versions={chara:card(),ccv3:{...card(),spec:'chara_card_v3'}};
  versions.chara.data.extensions.quilvori_source=source('Pilot');
  versions.chara.data.extensions.vendor.title='V2';
  versions.ccv3.data.extensions.vendor.title='V3';
  const original=env.TAPng.writeCardVariants(png(card(),true),versions);
  const {library}=await scan(store.emptyLibrary(),{[key]:original});
  const [actor]=library.characters,[book]=library.worldBooks;
  if(keyword==='ccv3'){
    // Selecting V2 in sync makes the V3 block the alternate edition.
    const {pngAlternate, ...v3}=actor.stMetadata;
    const {keyword:ignored, ...v2}=pngAlternate;
    actor.stMetadata={...v2,pngAlternate:{keyword,...v3}};
    delete actor.stMetadata.pngAlternate.header.spec;
  }
  actor.description='Edited locally';
  book.entries[0].content='Changed harbor';
  ui.state.lib=library;
  loadEditor(f);
  const exported=await env.TACharacterEditor.makeCardPng(actor,book);
  return {...f,key,library,actor,book,exported};
}

for(const keyword of ['chara','ccv3'])test('editor dual PNG with '+keyword+' alternate matches both import paths after local edits',async()=>{
  const {api,env,scan,library,key,exported,actor,book,formats,prompts,saves}=await dualPng(keyword);
  const versions=env.TAPng.cardVariants(exported);
  assert.equal(versions.chara.data.extensions.vendor.title,'V2');
  assert.equal(versions.ccv3.data.extensions.vendor.title,'V3');
  assert.equal(versions.ccv3.data.character_book.entries[0].content,'Changed harbor');
  assert.equal(actor.source.author.name,'Pilot');
  const before=plain(library);
  for(const options of [reviewed,{}]){
    const {report,library:next}=await scan(library,{[key]:exported},options);
    assert.deepEqual([report.unchanged,report.pendingChanges.length,report.cards,report.books,report.failed.length],[1,0,0,0,0]);
    const receipt=next.settings.folderImports[key];
    assert.equal(receipt.id,actor.id);assert.equal(receipt.hash,createHash('sha256').update(exported).digest('hex'));
    assert.deepEqual(plain(next.characters),before.characters);assert.deepEqual(plain(next.worldBooks),before.worldBooks);
  }
  const existing=await api.importDocument('character',file(exported,'pilot.png'));
  assert.equal(existing.reused,true);assert.equal(existing.card.id,actor.id);
  assert.equal(prompts.at(-1).title,'库中已有相同内容');
  await api.importDocument('character',file(formats.characterToCard(actor,book)));
  assert.equal(prompts.at(-1).title,'库中已有相同内容');
  assert.equal(saves.length,0);assert.deepEqual(plain(library),before);
});

test('in-place V2 sync matches a sparse dual PNG without adding editor export defaults',async()=>{
  const {api,env,store,scan,png,ui,prompts,formats}=fixture(),key='cards/pilot.png';
  for(const name of ['world-sync','card-sync'])vm.runInContext(read('js/'+name+'.js'),env,{filename:name});
  const chara=card('Original',null),ccv3={...card('Original',null),spec:'chara_card_v3'};
  ccv3.data.nickname='V3 only';
  const original=env.TAPng.writeCardVariants(png(card(),true),{chara,ccv3});
  const {library}=await scan(store.emptyLibrary(),{[key]:original});
  const [actor]=library.characters;
  actor.description='Synced';
  const disk=env.TACardSync.decode(original,'pilot.png');
  const updated=env.TAPng.cardVariants(original).chara;
  updated.data.description=actor.description;
  const bytes=env.TACardSync.encode(disk,updated,null,'chara');
  const versions=env.TAPng.cardVariants(bytes);
  assert.equal(versions.ccv3.data.description,'Synced');
  assert.equal(versions.ccv3.data.extensions.depth_prompt,undefined);
  actor.stMetadata=formats.cardToCharacter(versions.chara).stMetadata;
  actor.stMetadata.pngAlternate={keyword:'ccv3',...formats.cardToCharacter(versions.ccv3).stMetadata};
  const {report}=await scan(library,{[key]:bytes});
  assert.deepEqual([report.unchanged,report.pendingChanges.length,report.failed.length],[1,0,0]);
  ui.state.lib=library;
  await api.importDocument('character',file(bytes,'pilot.png'));
  assert.equal(prompts.at(-1).title,'库中已有相同内容');
});

async function desktopExport({env,ui},actor,extension='.png'){
  for(const name of ['world-sync','card-sync'])vm.runInContext(read('js/'+name+'.js'),env,{filename:name});
  ui.flush=async()=>true;ui.safeName=name=>name;
  env.TALibraryDB={database:()=>true,workBinding:async()=>null,worldBinding:async()=>null};
  let output;
  env.nijanDesktop={cardSyncQuickExport:async(name,ext,bytes)=>{
    assert.equal(ext,extension);
    output=bytes;
    return {name:name+ext,target:'fixture',hash:await env.TAFileSync.digest(bytes)};
  }};
  await env.TACardSyncSession.quickExport(actor.id,extension==='.png'?undefined:{extension});
  return output;
}

async function checkQuickExport(f,actor,extension){
  const {api,env,ui,scan,prompts,saves}=f,key='cards/pilot'+extension;
  const output=await desktopExport(f,actor,extension);
  const document=env.TACardSync.decode(output,key).document;
  assert.equal(document.data.description,actor.description);
  assert.equal(Object.hasOwn(document.data.extensions,'depth_prompt'),false);
  const lib=ui.state.lib,writes=saves.length;
  for(const options of [reviewed,{}]){
    const {library,report}=await scan(lib,{[key]:output},options);
    assert.deepEqual([report.unchanged,report.cards,report.books,report.pendingChanges.length,report.failed.length],[1,0,0,0,0]);
    assert.equal(library.characters.length,1);
    assert.equal(library.settings.folderImports[key].id,actor.id);
    assert.equal(library.settings.folderImports[key].hash,createHash('sha256').update(output).digest('hex'));
  }
  const result=await api.importDocument('character',file(output,'pilot'+extension));
  assert.equal(prompts.at(-1).title,'库中已有相同内容');
  assert.equal(result.reused,true);assert.equal(result.card.id,actor.id);
  assert.equal(saves.length,writes);
}

test('desktop quick export of a new card with a portrait and no metadata never creates a second card',async()=>{
  const f=fixture(),{env,ui,png}=f;
  loadEditor(f);
  const actor=env.TACharacterEditor.create();
  Object.assign(actor,{name:'Pilot',description:'New local draft',avatarAssetId:'0'});
  assert.equal(actor.stMetadata,undefined);
  const bytes=env.TAPng.portraitBytes(png(card(),true));
  ui.state.lib.assets.push({id:0,kind:'avatar',mime:'image/png',dataUrl:'data:image/png;base64,'+Buffer.from(bytes).toString('base64')});
  ui.state.lib.characters.push(actor);
  await checkQuickExport(f,actor,'.png');
});

for(const extension of ['.png','.json'])for(const version of [2,3]){
  test('desktop quick export of a sparse V'+version+' '+extension+' after editing matches both import paths',async()=>{
    const f=fixture(),{ui,scan,png}=f,key='cards/pilot'+extension;
    loadEditor(f);
    const input={...card(),spec:'chara_card_v'+version};
    const {library}=await scan(ui.state.lib,{[key]:extension==='.png'?png(input,true):input});
    ui.state.lib=library;
    const [actor]=library.characters;
    actor.description='Local revision';
    await checkQuickExport(f,actor,extension);
  });
}

test('desktop quick export of either primary edition of a dual PNG to JSON matches its source card',async()=>{
  for(const keyword of ['chara','ccv3']){
    const f=await dualPng(keyword);
    await checkQuickExport(f,f.actor,'.json');
  }
});

test('desktop quick export still detects removing an explicit depth prompt or adding a nonempty one',async()=>{
  for(const extension of ['.png','.json'])for(const prompt of ['','Authored',undefined]){
    const f=fixture(),{env,api,ui,scan,prompts}=f,input=card('Original',null);
    const key='cards/pilot'+extension;
    loadEditor(f);
    if(prompt!==undefined)input.data.extensions.depth_prompt={depth:4,prompt,role:'system'};
    const {library}=await scan(ui.state.lib,{[key]:extension==='.png'?f.png(input,true):input});
    ui.state.lib=library;
    const [actor]=library.characters;
    actor.description='Edited locally';
    const output=await desktopExport(f,actor,extension);
    const saved=await scan(library,{[key]:output});
    assert.equal(saved.report.unchanged,1);
    const changed=env.TACardSync.decode(output,key).document;
    assert.equal(changed.data.extensions.depth_prompt?.prompt,prompt);
    if(prompt===undefined)changed.data.extensions.depth_prompt={depth:4,prompt:'External',role:'system'};
    else delete changed.data.extensions.depth_prompt;
    const bytes=extension==='.png'?env.TAPng.embedChara(output,JSON.stringify(changed)):json(changed);
    const staged=await scan(saved.library,{[key]:bytes});
    assert.equal(staged.report.pendingChanges.length,1);
    assert.deepEqual(plain(staged.library),plain(saved.library));
    await api.importDocument('character',file(bytes,'pilot'+extension));
    assert.equal(prompts.at(-1).title,'库中已有同名作品');
  }
});

test('desktop dual PNG quick export omits only an implicit depth prompt and still matches the local draft',async()=>{
  for(const keyword of ['chara','ccv3']){
    const f=await dualPng(keyword),{api,env,ui,scan,actor,key,prompts}=f;
    const output=await desktopExport(f,actor);
    const variants=env.TAPng.cardVariants(output);
    for(const version of Object.values(variants))assert.equal(version.data.extensions.depth_prompt,undefined);
    const {report}=await scan(ui.state.lib,{[key]:output});
    assert.deepEqual([report.unchanged,report.pendingChanges.length,report.failed.length],[1,0,0]);
    await api.importDocument('character',file(output,'pilot.png'));
    assert.equal(prompts.at(-1).title,'库中已有相同内容');
    variants.chara.data.extensions.depth_prompt={depth:4,prompt:'New prompt',role:'system'};
    const changed=env.TAPng.writeCardVariants(output,variants);
    assert.equal((await scan(ui.state.lib,{[key]:changed})).report.pendingChanges.length,1);
  }
});

test('dual PNG comparison ignores embedded entry numbering but detects differing V2 book data',async()=>{
  const {api,env,scan,library,key,exported,prompts}=await dualPng();
  const {chara}=env.TAPng.cardVariants(exported);
  const entry=chara.data.character_book.entries[0];
  entry.id=71;
  const renumbered=env.TAPng.writeCardVariants(exported,{chara});
  const saved=await scan(library,{[key]:renumbered});
  assert.equal(saved.report.unchanged,1);
  await api.importDocument('character',file(renumbered,'pilot.png'));
  assert.equal(prompts.at(-1).title,'库中已有相同内容');
  entry.extensions.vendor.flag=true;
  const changed=env.TAPng.writeCardVariants(exported,{chara});
  const staged=await scan(saved.library,{[key]:changed});
  assert.equal(staged.report.pendingChanges.length,1);
  assert.equal(staged.library.worldBooks.length,1);
});

test('a real edit to either PNG block still needs review even when the other block matches a local export',async()=>{
  const {api,env,scan,library,key,exported,prompts,saves}=await dualPng();
  const saved=await scan(library,{[key]:exported});
  for(const keyword of ['chara','ccv3'])for(const field of ['vendor','description','book']){
    const version=env.TAPng.cardVariants(exported)[keyword];
    if(field==='vendor')version.data.extensions.vendor.title='External';
    if(field==='description')version.data.description='External';
    if(field==='book')version.data.character_book.entries[0].content='External';
    const changed=env.TAPng.writeCardVariants(exported,{[keyword]:version});
    const staged=await scan(saved.library,{[key]:changed});
    assert.equal(staged.report.pendingChanges.length,1,keyword+' '+field);
    assert.deepEqual(plain(staged.library),plain(saved.library));
    await api.importDocument('character',file(changed,'pilot.png'));
    assert.equal(prompts.at(-1).title,'库中已有同名作品',keyword+' '+field);
  }
  assert.equal(saves.length,0);
});

test('review stages external versions without library payloads, receipt writes or orphan books',async()=>{
  const {scan,store,apply}=fixture();
  const initial=await scan(store.emptyLibrary(),{[cardKey]:card(),[worldKey]:world()});
  const lib=initial.library,actor=lib.characters[0],book=lib.worldBooks[0],receipts=lib.settings.folderImports;
  actor.id=0;actor.embeddedBookId='0';book.id=0;receipts[cardKey].id=receipts[worldKey].id='0';
  lib.characters.unshift({id:'00',name:'Other'});lib.worldBooks.unshift({id:'00',name:'Different',entries:[]});
  actor.description='Hand edit';book.entries[0].content='Revised';
  const before=plain(lib),files={[cardKey]:card('Incoming',world('Different book')),[worldKey]:world('External')};
  const staged=await scan(lib,files);
  assert.deepEqual(plain(lib),before);assert.deepEqual(plain(staged.library),before);
  assert.equal(staged.pending.length,2);assert.equal(staged.report.pendingChanges.length,2);
  const p=staged.report.pendingChanges.find(r=>r.key===cardKey);
  assert.equal(p.kind,'cards');assert.equal(p.existingId,0);assert.equal(p.existingName,'Pilot');assert.equal(p.fileName,'pilot.json');
  assert.equal(p.hasLocalEdits,true);assert.equal(p.hasEmbeddedBook,true);assert.match(p.existingSummary,/9/);
  assert.ok(staged.report.pendingChanges.every(r=>r.hasLocalEdits && r.existingId===0));
  const skipped=await apply(staged,{[worldKey]:'skip'});
  assert.equal(skipped.report.skippedChanges,2);assert.deepEqual(plain(skipped.library),before);
  const sync=await apply(await scan(lib,files),{[cardKey]:'sync',[worldKey]:'sync'});
  assert.deepEqual(plain(sync.syncTargets).sort((a,b)=>a.kind.localeCompare(b.kind)),
    [{kind:'cards',id:0,name:'Pilot'},{kind:'worlds',id:0,name:'Pier'}]);
  assert.deepEqual(plain(sync.library),before);
  const direct=await scan(lib,files,{});
  assert.equal(direct.report.cards,1);assert.equal(direct.report.books,2);
  assert.deepEqual(plain(lib),before);
});

test('explicit copies consume cached data, reuse matching books, label conflicts and advance only chosen paths',async()=>{
  const {scan,store,apply,reads}=fixture();
  const first=await scan(store.emptyLibrary(),{[cardKey]:card(),[worldKey]:world()});
  const original=plain(first.library);
  const files={[cardKey]:card('Second'),[worldKey]:world('High tide')};
  const staged=await scan(first.library,files);
  assert.equal(staged.report.pendingChanges.find(r=>r.kind==='cards').changeKind,'content');
  const count=reads.length;
  files[cardKey]=card('Third');
  const {library,report}=await apply(staged,{[cardKey]:'copy',[worldKey]:'copy'});
  assert.equal(reads.length,count);assert.equal(report.cards,1);assert.equal(report.books,1);
  const [old,copy]=library.characters;
  assert.equal(old.name,'Pilot');assert.equal(copy.description,'Second');assert.match(copy.name,/外部新版/);
  assert.equal(copy.embeddedBookId,old.embeddedBookId);assert.equal(report.updatedCardId,copy.id);
  assert.equal(library.settings.folderImports[cardKey].id,copy.id);
  assert.match(library.worldBooks[1].name,/外部新版/);
  assert.equal(library.settings.folderImports[worldKey].id,library.worldBooks[1].id);
  assert.deepEqual(plain(first.library),original);
  const again=await scan(library,{[cardKey]:json(card('Second'),2),[worldKey]:json(world('High tide'),4)});
  assert.equal(again.report.pendingChanges.length,0);assert.equal(again.report.unchanged,2);
  const third=await scan(library,files);
  assert.equal(third.report.pendingChanges.length,1);assert.equal(third.report.pendingChanges[0].hasLocalEdits,false);
  await apply(third,{[cardKey]:'copy'});
  assert.equal(new Set(third.library.characters.map(row=>row.name)).size,3);
});

test('portrait changes require a choice, whereas a missing thumbnail retries without another copy',async()=>{
  const {scan,store,png,apply}=fixture(),key='cards/avatar.png';
  const first=await scan(store.emptyLibrary(),{[key]:png(card())});
  const revised=png(card(),true);
  const staged=await scan(first.library,{[key]:revised},{...reviewed,avatarBudget:0});
  assert.equal(staged.report.pendingChanges[0].changeKind,'portrait');
  assert.equal(staged.library.assets.length,1);assert.equal(staged.library.worldBooks.length,1);
  const {library,report}=await apply(staged,{[key]:'copy'});
  assert.equal(report.avatarsOmitted,1);assert.equal(library.characters[1].folderAvatarPending,true);
  const retry=await scan(library,{[key]:revised});
  assert.equal(retry.report.cards,0);assert.equal(retry.report.pendingChanges.length,0);
  assert.ok(retry.library.characters[1].avatarAssetId);assert.equal(retry.library.assets.length,2);
  const same=await scan(store.emptyLibrary(),{[cardKey]:card(),[key]:png(card())});
  assert.equal(same.library.characters.length,1);assert.equal(same.library.assets.length,1);
});

test('a legacy whole-file receipt and a replaced local portrait require review even with identical disk bytes',async()=>{
  const {scan,store,png,apply}=fixture(),key='cards/legacy.png',disk=png(card());
  const {library}=await scan(store.emptyLibrary(),{[key]:disk});
  const [actor]=library.characters,imports=library.settings.folderImports;
  actor.id=0;delete actor.folderPortraitHash;delete actor.folderTextHash;
  imports[key]={id:'0',kind:'cards',hash:imports[key].hash};
  library.assets[0].dataUrl='data:image/png;base64,'+Buffer.from(png(card(),true)).toString('base64');
  const before=plain(library);
  const staged=await scan(library,{[key]:disk});
  assert.deepEqual([staged.report.cards,staged.report.books,staged.pending.length],[0,0,1]);
  const [change]=staged.report.pendingChanges;
  assert.equal(change.existingId,0);assert.equal(change.changeKind,'portrait');assert.equal(change.hasLocalEdits,true);
  assert.deepEqual(plain(staged.library),before);
  const skipped=await apply(staged,{});
  assert.equal(skipped.report.skippedChanges,1);assert.deepEqual(plain(skipped.library),before);
  const copied=await apply(await scan(library,{[key]:disk}),{[key]:'copy'});
  assert.equal(copied.report.cards,1);assert.equal(copied.library.assets.length,2);
  assert.equal(copied.library.settings.folderImports[key].id,copied.report.updatedCardId);
  assert.equal(copied.library.assets[0].dataUrl,before.assets[0].dataUrl);
  assert.equal((await scan(library,{[key]:disk},{})).report.cards,1);
});

test('copying a revised book and its cards together shares one renamed companion, including after a rescan',async()=>{
  const {scan,store,apply}=fixture();
  const pair=value=>({[worldKey]:world(value),[cardKey]:card('One',world(value)),
    'cards/friend.json':card('Two',world(value),'Friend')});
  const {library}=await scan(store.emptyLibrary(),pair('First'));
  assert.equal(library.worldBooks.length,1);
  const staged=await scan(library,pair('Second'));
  assert.equal(staged.pending.length,3);assert.equal(staged.library.worldBooks.length,1);
  const copies=await apply(staged,Object.fromEntries(staged.pending.map(item=>[item.key,'copy'])));
  assert.equal(copies.report.books,1);assert.equal(copies.report.cards,2);
  const [old,book]=copies.library.worldBooks;
  assert.match(book.name,/外部新版/);assert.equal(old.entries[0].content,'First');
  assert.ok(copies.library.characters.slice(2).every(c=>c.embeddedBookId===book.id));
  const next=await scan(copies.library,pair('Second'));
  assert.equal(next.report.unchanged,3);assert.equal(next.library.worldBooks.length,2);
});

test('a selected external card version names and reuses a changed companion without altering the original',async()=>{
  const {scan,store,apply}=fixture();
  const {library}=await scan(store.emptyLibrary(),{[cardKey]:card()});
  const staged=await scan(library,{[cardKey]:card('One',world('Revised'))});
  const result=await apply(staged,{[cardKey]:'copy'});
  const [old,book]=result.library.worldBooks;
  assert.equal(old.name,'Pier');assert.match(book.name,/外部新版/);
  assert.equal(result.library.characters[1].embeddedBookId,book.id);
  assert.equal(result.library.characters[0].embeddedBookId,old.id);
});

test('a PNG preflight checks the current portrait even after a manual replacement of a scanned cover',async()=>{
  const {scan,store,png,api,ui,prompts}=fixture(),original=png(card()),other=png(card(),true);
  const {library}=await scan(store.emptyLibrary(),{'cards/p.png':original});
  library.assets[0].dataUrl='data:image/png;base64,'+Buffer.from(other).toString('base64');
  ui.state.lib=library;
  await api.importDocument('character',file(original,'same.png'));
  assert.match(prompts.at(-1).title,/同名/);
  await api.importDocument('character',file(other,'same.png'));
  assert.match(prompts.at(-1).title,/相同/);
});

test('single-file exact and same-name checks open existing works, cancel or save without copying their book',async()=>{
  const {ui,api,prompts,saves}=fixture();
  const first=await api.importDocument('character',file(card()));
  const local=ui.state.lib;
  first.card.id=0;first.book.id=0;first.card.embeddedBookId='0';
  const existing=await api.importDocument('character',file(card()));
  assert.equal(existing.reused,true);assert.equal(existing.card.id,0);assert.equal(existing.book.id,0);
  assert.equal(prompts[0].actions[0].id,'open');assert.equal(prompts[0].actions[0].kind,'btn-primary');
  assert.match(prompts[0].body,/#0/);assert.equal(saves.length,1);
  const different=file(card('Revised',world(),'  PILOT  '));
  const namesake=await api.importDocument('character',different);
  assert.equal(namesake.card.id,0);assert.match(prompts.at(-1).title,/同名/);
  ui.ask=async()=>null;
  assert.equal((await api.importDocument('character',different)).cancelled,true);
  assert.equal(ui.state.lib,local);assert.equal(saves.length,1);
  ui.ask=async()=>'copy';
  const copied=await api.importDocument('character',file(card()));
  assert.ok(copied.bookReused);assert.equal(copied.card.embeddedBookId,0);
  const revised=await api.importDocument('character',different);
  assert.ok(revised.bookReused);assert.equal(revised.card.description,'Revised');
  assert.equal(ui.state.lib.worldBooks.length,1);assert.equal(ui.state.lib.characters.length,3);
  assert.equal(local.characters.length,1);
});

test('untitled companions reuse both historic fallback names across languages without renaming authored books',async()=>{
  const {api,env,ui,scan,store,prompts}=fixture();
  const unnamed={...world(),name:''},input=card('One',unnamed);
  const labels={en:{'角色书':'Character book','世界书':'World book'},ja:{'角色书':'キャラブック','世界书':'ワールドブック'}};
  env.TAI18n.languages={zh:'中文',en:'English',ja:'日本語'};
  env.TAI18n.t=(key,vars,lang)=>labels[lang]?.[key] || key;
  ui.t=key=>labels.ja[key] || key;
  for(const name of ['Pilot · World book','Pilot · 角色书']){
    ui.state.lib=store.emptyLibrary();
    const original=await api.importDocument('character',file(card('One',{...unnamed,name})));
    const duplicate=await api.importDocument('character',file(input));
    assert.equal(duplicate.reused,true);assert.equal(duplicate.book.id,original.book.id);
    assert.match(prompts.at(-1).title,/相同/);
    const result=await scan(ui.state.lib,{[cardKey]:input});
    assert.equal(result.report.cards,0);assert.equal(result.report.books,0);
    assert.equal(result.library.worldBooks[0].name,name);
  }
  const fresh=await api.importDocument('character',file(card('New',unnamed,'Artist')));
  assert.equal(fresh.book.name,'Artist · キャラブック');
  const authored=await api.importDocument('character',file(card('New',{...unnamed,name:'My title'},'Artist')),{skipDuplicateCheck:true});
  assert.equal(authored.book.name,'My title');assert.notEqual(authored.book.id,fresh.book.id);
});

test('standalone and embedded imports require the same attribution and retain unknown extensions',async()=>{
  const {api,ui,saves,formats}=fixture();
  const stand=await api.importDocument('world',file({...world(),originalData:world()}));
  const duplicate=await api.importDocument('world',file(world()));
  assert.equal(duplicate.reused,true);assert.equal(duplicate.book.id,stand.book.id);assert.equal(saves.length,1);
  const second=await api.importDocument('world',file(world('Other')));
  assert.equal(second.reused,true);assert.equal(second.book.id,stand.book.id);
  ui.ask=async()=>{throw Error('an unrelated title must not open a prompt');};
  const linked=await api.importDocument('character',file(card()));
  assert.equal(linked.bookReused,true);assert.equal(linked.card.embeddedBookId,stand.book.id);
  assert.equal(formats.characterToCard(linked.card,linked.book).data.character_book.extensions.vendor.opaque,9);
  const other=await api.importDocument('character',file(card('Friend',world('Low tide','B'),'Friend')));
  assert.equal(other.bookReused,false);assert.notEqual(other.book.id,stand.book.id);
  assert.equal(other.book.source.author.name,'B');
  const forced=await api.importDocument('character',file(card()),{skipDuplicateCheck:true});
  assert.equal(forced.bookReused,true);assert.equal(ui.state.lib.worldBooks.length,2);
  delete ui.ask;
  await api.importDocument('world',file(world()));
  assert.equal(ui.state.lib.worldBooks.length,3);
});

test('PNG preflight compares image data and never saves another asset on open or cancellation',async()=>{
  const {api,ui,png,prompts}=fixture(),a=file(png(card()),'file.png'),b=file(png(card(),true),'file.png');
  await api.importDocument('character',a);
  assert.equal((await api.importDocument('character',a)).reused,true);
  assert.match(prompts.at(-1).title,/相同/);
  ui.ask=async p=>{assert.match(p.title,/同名/);return 'cancel';};
  assert.equal((await api.importDocument('character',b)).cancelled,true);
  assert.equal(ui.state.lib.assets.length,1);assert.equal(ui.state.lib.worldBooks.length,1);
});

test('a second drop is rejected during reads and prompts and the lock releases on errors or cancellation',async()=>{
  const {api,ui,saves}=fixture();
  const read=Promise.withResolvers(),f=file(card());
  const running=api.importDocument('character',{...f,arrayBuffer:()=>read.promise});
  assert.deepEqual(plain(await api.importDocument('character',f)),{cancelled:true,busy:true});
  read.resolve(await f.arrayBuffer());await running;
  const opened=Promise.withResolvers(),done=Promise.withResolvers();
  ui.ask=async()=>{opened.resolve();return done.promise;};
  const duplicate=api.importDocument('character',f);await opened.promise;
  assert.equal((await api.importDocument('world',file(world()))).busy,true);
  done.resolve('cancel');assert.equal((await duplicate).cancelled,true);
  await assert.rejects(api.importDocument('world',file({entries:[null]})));
  ui.ask=async()=>'open';
  assert.equal((await api.importDocument('character',f)).reused,true);
  assert.equal(saves.length,1);
});

test('a library replacement or deleted work during confirmation cannot create a dangling reference',async()=>{
  for(const answer of ['copy','open']){
    const {api,ui,store,saves}=fixture();
    await api.importDocument('character',file(card()));
    ui.ask=async()=>{
      if(answer==='copy')ui.state.lib=store.emptyLibrary();
      else ui.state.lib.characters.length=0;
      return answer;
    };
    await assert.rejects(api.importDocument('character',file(card())),/资料库已变化/);
    assert.equal(ui.state.lib.characters.length,0);assert.equal(saves.length,1);
  }
});

test('clean libraries have no panel and duplicate groups distinguish exact copies from normalized names and portraits',()=>{
  const {integrity,store}=fixture(),lib=store.emptyLibrary();
  assert.deepEqual(plain(integrity.findDuplicateWorks(lib)),[]);
  integrity.duplicateWorks(null,lib);
  assert.equal(integrity.findDuplicateWorks(store.demoLibrary()).length,0);
  lib.characters=[{id:0,name:'Pilot',description:'Same',embeddedBookId:'0'},{id:'00',name:'Pilot',description:'Same',embeddedBookId:'00'},
    {id:'red',name:'Painter',folderPortraitHash:'red'},{id:'blue',name:'Painter',folderPortraitHash:'blue'}];
  lib.worldBooks=[{id:0,name:'Pier',entries:[]},{id:'00',name:'Pier',entries:[]},
    {id:'a',name:'Old  town',entries:[]},{id:'b',name:' ＯLD TOWN ',entries:[{id:0,content:'Other'}]}];
  lib.groups=[{id:'crew',members:[{characterId:'0'}]}];
  const groups=integrity.findDuplicateWorks(lib);
  assert.equal(groups.length,4);
  assert.deepEqual(plain(groups.map(g=>[g.kind,g.type,g.linkedCount,g.orphanCount])),[
    ['character','exact',1,1],['character','same-name',0,2],['book','exact',2,0],['book','same-name',0,2]]);
  assert.deepEqual(plain(groups[2].items.map(row=>row.readers)),[1,1]);
});

test('duplicate removal and trash restoration preserve mixed ID links, file receipts and unknown data',()=>{
  const {integrity,store,ops}=fixture(),lib=store.emptyLibrary();
  lib.worldBooks=[{id:0,name:'Pier',entries:[{id:0,content:'Tide',stExtensions:{opaque:1}}]},
    {id:'00',name:'Pier',entries:[{id:9,content:'Tide',stExtensions:{opaque:1}}]}];
  lib.characters=[{id:0,name:'Pilot',embeddedBookId:'0'}];
  lib.settings.folderImports={[worldKey]:{kind:'worlds',id:'0',hash:'old'}};
  const before=plain(lib),[group]=integrity.findDuplicateWorks(lib);
  assert.equal(group.type,'exact');assert.equal(group.orphanCount,1);
  assert.equal(group.items[0].referenceCount,2);
  const removed=ops.remove(lib,ops.plan(lib,group.collection,'0'));
  assert.equal(removed.library.worldBooks[0].id,'00');assert.equal(removed.library.characters[0].embeddedBookId,null);
  assert.equal(removed.library.settings.folderImports[worldKey],undefined);
  assert.deepEqual(plain(ops.restoreTrash(removed.library,removed.trash)),before);assert.deepEqual(plain(lib),before);
});

test('folder and duplicate-review copy is present in six languages with matching template tokens',()=>{
  const {labels}=fixture();
  const keys=["库中已有相同内容","库中已有同名作品","本机作品","文件中的作品","打开已有作品（推荐）","打开已有作品","仍另存副本","导入为新副本","已打开库中已有作品","外部新版","跳过并保留本机稿","另存外部新版","去同步对比","角色卡内容有变化","立绘有变化","内嵌世界书有变化","世界书内容有变化","全部选择","本机稿也有修改","处理方式","默认保留本机稿。关闭时跳过这些变更，其他新文件照常导入。","确认选择","已绑定同步文件","重复作品排查","请先核对内容和关联。移入回收站后可以撤销。","内容完全相同","同名异文","无引用副本","打开查看","移入回收站","folder.cardSummary","folder.bookSummary","folder.changes","folder.skipped","backup.duplicateLinks"];
  const tokens=value=>(value.match(/\{[^{}]+\}|%[sd]/g)||[]).sort();
  for(const key of keys){
    const row=labels[key],zh=key.includes('.')?row?.zh:key;
    assert.ok(zh,key);
    for(const lang of ['en','ja','ru','ko','th']){
      assert.ok(row?.[lang]?.trim(),key+' '+lang);
      assert.deepEqual(tokens(row[lang]),tokens(zh),key+' '+lang);
    }
  }
});

test('shell, views and Studio line budgets and public API signatures remain unchanged',()=>{
  for(const [dir,limit] of [['shell',600],['studio',700],['views',550]]){
    for(const file of readdirSync(new URL('../src/'+dir+'/',import.meta.url)).filter(f=>f.endsWith('.js'))){
      const count=read('src/'+dir+'/'+file).replace(/\r?\n$/,'').split(/\r?\n/).length;
      assert.ok(count<=(dir==='shell' && file==='io.js'?580:limit),file+' '+count);
    }
  }
  const context=vm.createContext({TACollectionControls:{},addEventListener(){}});
  for(const name of ['ui','studio'])vm.runInContext(read('js/'+name+'.js'),context);
  const signature=api=>Reflect.ownKeys(api).map(k=>k+'/'+(typeof api[k]==='function'?api[k].length:typeof api[k])).join(' ');
  assert.equal(context.TAUI.readFolders.length,1);
  assert.equal(signature(context.TAUI),[
    'hint/1 readImage/1 commitCurrentLibrary/1 bindWork/2 editingRevision/0 ROUTES/object state/object esc/1 pageTitleMarkup/0',
    'toast/1 ask/1 dialogTabStops/1 downloadBlob/2 downloadText/3 downloadJson/2 pickFile/2 readText/1 readDataUrl/1 copyText/1',
    'safeName/1 assetById/1 imageUrl/1 isPreviewBlob/2 charById/1 selected/2 matchQuery/1 markDirty/3 flush/0 commitLibrary/1',
    'applyTheme/0 ensureTheme/0 go/1 openAddress/1 setAddress/1 renderStage/0 show/1 flyPlane/1 openSettings/0 field/3 fold/4',
    'mountFolds/2 area/3 text/3 bindFields/3 picker/3 bindPicker/2 empty/4 confirmLoadDemo/0 confirmClear/0 mount/1 t/2',
    'estimateLength/1 mountLengths/1 showExport/2 fillLesson/2 enhanceSelect/1 readFolders/1'].join(' '));
  assert.equal(signature(context.NIJANStudio),[
    'openPlaytest/0 render/1 openFor/1 openPair/2 openDraft/1 recoverWork/5 recoverOutput/2 migrateSessionDrafts/1',
    'refreshSavedDrafts/0 flushPersist/0 paintConnection/0 selectKit/0 worldTestPlans/1 resetAfterClear/0 running/0 entryTitle/1',
    'cardContent/1 bookContent/1 reference/0 modelReference/1 openSource/2 editContext/1 formatValue/1 applyExternal/1'].join(' '));
});
