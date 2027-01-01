import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const ctx = vm.createContext({ structuredClone, Date });
for (const file of ['store', 'formats']) vm.runInContext(fs.readFileSync(new URL(`../js/${file}.js`, import.meta.url),'utf8'), ctx);
const store = ctx.TAStore;
const base = store.emptyLibrary();
base.characters = [{id:'c', name:'Local', scenario:'Local scene', tags:['old']}];
base.worldBooks = [{id:'w', name:'Local book', description:'Notes', entries:[
  {id:'one',comment:'One',content:'First',enabled:true,keys:['key']},
  {id:'two',comment:'Two',content:'Second'},
  {id:'new-local',comment:'Local only',content:'Keep me'},
]}];
base.promptPresets = [{id:'p',name:'Prompt',blocks:[{id:'b',name:'Keep',content:'Original'},{id:'b-local',name:'Addition'}]}];
base.quickReplySets = [{id:'q',name:'Replies',replies:[{id:'r',label:'Old',message:'Original'},{id:'r-local',message:'Local only'}]}];
base.groups = [{id:'g',members:[{characterId:'c',talkativeness:.8},{characterId:'c-new',talkativeness:.4}]}];
base.scripts = [{id:'s',beats:[{id:'beat',line:'Local'},{id:'local-beat',line:'New line'}]}];
base.chats = [{id:'thread',messages:[{id:'m1',mes:'Old text'},{mes:'Local tail'}],bookmarks:[{id:'mark',index:0}]}];
base.assets = [{id:'a',name:'Image',dataUrl:'data:text/plain,a'}];
base.sections.style.custom = 'Keep writing style';
base.settings.folderImports = { 'previous-key':{id:'a',hash:'hash-a'} };
base.memoryHtml = '<p>My current note</p>';
const incoming = {
  characters:[{id:'c',name:'From backup',tags:[]},{id:'new',name:'Imported'}],
  worldBooks:[{id:'w',name:'Renamed',entries:[{id:'two',comment:'First in backup'},{id:'one',content:'Edited',enabled:false},{id:'three',content:'Imported'}]}],
  promptPresets:[{id:'p',blocks:[{id:'b',content:'Updated'}]}],
  quickReplySets:[{id:'q',replies:[{id:'r',label:'Updated'}]}],
  groups:[{id:'g',members:[{characterId:'c',talkativeness:0}]}],
  scripts:[{id:'s',beats:[{id:'beat',line:'Restored'}]}],
  chats:[{id:'thread',messages:[{id:'m1',mes:'Restored'}],bookmarks:[]}],
  settings:{folderImports:{'restored-key':{id:'w',hash:'hash-w'}}},
  memoryHtml:'<p>Other note</p>',
};
const original = JSON.stringify(base), exported = JSON.stringify(ctx.TAFormats.backupOf(incoming));
const raw = ctx.TAFormats.backupLibrary(JSON.parse(exported));
store.verify(raw);
const merged = store.merge(base,raw);
assert.deepEqual(Array.from(merged.characters,c=>c.id),['c','new']);
assert.equal(merged.characters[0].name,'From backup');
assert.equal(merged.characters[0].scenario,'Local scene');
assert.equal(merged.characters[0].tags.length,0);
const world = merged.worldBooks[0];
assert.deepEqual(Array.from(world.entries,e=>e.id),['two','one','three','new-local']);
assert.equal(world.entries[0].content,'Second');
assert.equal(world.entries[1].content,'Edited');
assert.equal(world.entries[1].enabled,false);
assert.equal(world.entries[1].keys[0],'key');
assert.equal(world.description,'Notes');
assert.deepEqual(Array.from(merged.promptPresets[0].blocks,b=>b.id),['b','b-local']);
assert.equal(merged.promptPresets[0].blocks[0].name,'Keep');
assert.equal(merged.quickReplySets[0].replies[0].message,'Original');
assert.equal(merged.quickReplySets[0].replies.length,2);
assert.equal(merged.groups[0].members[0].talkativeness,0);
assert.equal(merged.groups[0].members[1].characterId,'c-new');
assert.equal(merged.scripts[0].beats[1].id,'local-beat');
assert.equal(merged.chats[0].bookmarks[0].id,'mark');
assert.equal(merged.chats[0].messages[0].mes,'Restored');
assert.equal(merged.chats[0].messages[1].mes,'Local tail');
assert.equal(merged.assets[0].dataUrl,'data:text/plain,a');
assert.equal(merged.sections.style.custom,'Keep writing style');
assert.deepEqual(Object.keys(merged.settings.folderImports),['previous-key','restored-key']);
assert.equal(merged.memoryHtml,base.memoryHtml);
assert.equal(store.merge({...base,memoryHtml:'  '},raw).memoryHtml,incoming.memoryHtml);
assert.equal(JSON.stringify(store.merge(merged,raw)),JSON.stringify(merged));
assert.equal(JSON.stringify(base),original);
assert.deepEqual(raw,incoming);
for (const entries of [[{id:'one'},{id:'one'}],[{comment:'Missing ID'}]]) {
  assert.throws(()=>store.merge(base,{worldBooks:[{id:'w',entries}]}),/编号/);
  assert.equal(JSON.stringify(base),original);
}

const asChat = (messages,bookmarks=[]) => ({characters:[],chats:[{id:'thread',messages,bookmarks}]});
const line = (mes,extra={}) => ({name:'Keeper',is_user:false,mes,...extra});
const opening = line('East gate',{swipes:['East gate','West gate'],stExtra:{publisher:'Folio'}});
const shortChat = asChat([line('East gate',{swipes:['East gate']})]);
const fullChat = asChat([opening,line('Second arrival')],[{index:1,excerpt:'Second'}]);
for (const [local,backup] of [[shortChat,fullChat],[fullChat,shortChat]]) {
  const joined = store.merge(local,backup).chats[0];
  assert.deepEqual(Array.from(joined.messages,item=>item.mes),['East gate','Second arrival']);
  assert.deepEqual(Array.from(joined.messages[0].swipes),['East gate','West gate']);
  assert.deepEqual(Array.from(joined.bookmarks,item=>item.excerpt),['Second']);
  assert.equal(joined.messages[0].stExtra.publisher,'Folio');
}
const histories = JSON.stringify(fullChat);
for (const split of [asChat([line('A different gate')]),asChat([line('East gate',{swipes:['East gate','North gate']})])]) {
  const raw = JSON.stringify(split);
  assert.throws(()=>store.merge(fullChat,split),/聊天记录/);
  assert.equal(JSON.stringify(fullChat),histories);
  assert.equal(JSON.stringify(split),raw);
}
const repeatedIds=asChat([line('One',{id:'native'}),line('Two',{id:'native'})]);
assert.throws(()=>store.merge(repeatedIds,asChat([line('Changed',{id:'native'})])),/聊天记录/);

const withPack = stickers => ({characters:[],stickerPacks:[{id:'pack',stickers}]});
const smile={name:'smile.png',dataUrl:'data:image/png;base64,AA=='},frown={name:'frown.png',dataUrl:'data:image/png;base64,AQ=='};
const oldPack=withPack([{...smile,author:'Folio'}]), newPack=withPack([frown,smile]);
const expressions=store.merge(oldPack,newPack).stickerPacks[0].stickers;
assert.deepEqual(Array.from(expressions,image=>image.name),['frown.png','smile.png']);
assert.equal(expressions[1].author,'Folio');
assert.deepEqual(Array.from(store.merge(newPack,withPack([])).stickerPacks[0].stickers,image=>image.name),['frown.png','smile.png']);
assert.throws(()=>store.merge(oldPack,withPack([{...smile,dataUrl:frown.dataUrl}])),/同名/);
assert.deepEqual(oldPack.stickerPacks[0].stickers,[{...smile,author:'Folio'}]);

const marker = JSON.parse('{"__proto__":{"edition":"personal"},"constructor":{"credit":"bookbinder"},"prototype":{"ink":"gold"}}');
const metadata = JSON.parse('{"characters":[{"id":"c","stMetadata":{}}],"settings":{},"sections":{"style":{}}}');
metadata.characters[0].stMetadata.extensions=marker;
Object.defineProperty(metadata.settings,'__proto__',{enumerable:true,value:{edition:'paper'}});
Object.defineProperty(metadata.sections.style,'__proto__',{enumerable:true,value:{edition:'oak'}});
Object.defineProperty(metadata,'__proto__',{enumerable:true,value:{edition:'first'}});
metadata['graph.nodes']=['custom extension data'];
const safe=store.merge(base,metadata);
for (const branch of [safe,safe.settings,safe.sections.style,safe.characters[0].stMetadata.extensions]) {
  assert.ok(Object.hasOwn(branch,'__proto__'));
  assert.equal(Object.getPrototypeOf(branch).edition,undefined);
  assert.equal(branch.edition,undefined);
}
assert.deepEqual(JSON.parse(JSON.stringify(safe.characters[0].stMetadata.extensions)),marker);
assert.deepEqual(Array.from(safe['graph.nodes']),['custom extension data']);
const inherited=Object.create({edition:'not stored'});inherited.print='linen';
const copied=store.merge(base,{characters:[{id:'c',stMetadata:inherited}]}).characters[0].stMetadata;
assert.equal(Object.hasOwn(copied,'edition'),false);assert.equal(copied.print,'linen');
const legacyKeys=store.merge(base,{worldBooks:[{id:'w',entries:[{id:'one',secondary_keys:['new key']}]}]}).worldBooks[0].entries[0];
assert.deepEqual(Array.from(legacyKeys.secondaryKeys),['new key']);

console.log('Backup merge preserves nested drafts, author metadata, chat history, bookmarks, expression files and local HTML notes.');

for (const file of ['creation-records','work-backup']) {
  vm.runInContext(fs.readFileSync(new URL(`../js/${file}.js`,import.meta.url),'utf8'),ctx);
}
const response={id:'ok',task:'create:character',startedAt:'2026-01-01T00:00:00Z',status:'validated',output:'A short draft.'};
const empty={...response,id:'empty',status:'error',output:'',emptyReason:'reasoning',errorCode:'empty-output'};
const state=ctx.TAWorkBackup.normalize({drafts:[],versions:[],limits:[],records:[empty,response,{...empty,id:'other'}]});
const packet=ctx.TAFormats.backupOf(base,state);
assert.deepEqual(Array.from(packet.workState.records,row=>row.id),['ok'],'older v2 readers receive responses with text');
assert.deepEqual(Array.from(packet.workState.requestsWithoutOutput,row=>row.index),[0,2]);
assert.deepEqual(Array.from(ctx.TAFormats.readBackup(packet).workState.records,row=>row.id),['empty','ok','other']);
const legacyPacket=structuredClone(packet);
delete legacyPacket.workState.requestsWithoutOutput;
assert.deepEqual(Array.from(ctx.TAFormats.readBackup(legacyPacket).workState.records,row=>row.id),['ok']);
for (const badIndex of [-1,0,3,'2']) {
  const invalid=structuredClone(packet);
  invalid.workState.requestsWithoutOutput[1].index=badIndex;
  assert.throws(()=>ctx.TAFormats.readBackup(invalid),/requestsWithoutOutput/);
}
console.log('Backups keep legacy v2 response rows readable and restore terminal notices in order.');

vm.runInContext(fs.readFileSync(new URL('../js/backup-review.js',import.meta.url),'utf8'),ctx);
const plain=value=>JSON.parse(JSON.stringify(value));
const emptyState=()=>({drafts:[],versions:[],limits:[],records:[]});
for(const [localId,backupId] of [[7,'7'],['0',0]]){
  const local=store.verify({
    characters:[{id:localId,name:'Pilot',description:'Local draft',embeddedBookId:localId}],
    worldBooks:[{id:localId,name:'Register',entries:[{id:localId,content:'Local entry'},{id:'tail',content:'Local only'}]}],
    chats:[{id:'log',messages:[{id:localId,mes:'Local text'}],bookmarks:[{id:localId,index:0,note:'Local bookmark'}]}],
    groups:[{id:0,members:[{characterId:localId,talkativeness:0.5}]}],
    settings:{vendorRows:[{id:0,text:'Numeric vendor ID'}]},
  });
  const incoming={
    characters:[{id:backupId,name:'Pilot',description:'Backup draft',embeddedBookId:backupId},{id:'07',name:'Distinct spelling'}],
    worldBooks:[{id:backupId,name:'Register',entries:[{id:backupId,content:'Backup entry'}]}],
    groups:[{id:'0',members:[{characterId:backupId,talkativeness:1}]},{id:'imported-group',members:[{characterId:backupId}]}],
    chats:[{id:'log',messages:[{id:backupId,mes:'Backup text'}],bookmarks:[{id:backupId,index:0,note:'Backup bookmark'}]}],
    quickReplySets:[{id:'new-set',workSource:{characterId:backupId,bookId:backupId,entryIds:[backupId]}}],
    settings:{vendorRows:[{id:'0',text:'String vendor ID'}]},
  };
  const serialized=[local,incoming].map(v=>JSON.stringify(v));
  const preview=ctx.TABackupReview.plan(local,incoming);
  assert.ok(preview.conflicts.every(c=>c.path.at(-1)!=='id' && c.path.at(-1)!=='characterId' && c.path.at(-1)!=='embeddedBookId'),
    'equivalent workshop IDs have no field conflict');
  assert.ok(preview.conflicts.some(c=>c.path.at(-1)==='note') && preview.conflicts.some(c=>c.path.at(-1)==='mes'));
  assert.ok(preview.conflicts.every(c=>c.kind!=='chat'),'a uniquely identified message remains on its branch');
  const accepted=ctx.TABackupReview.apply(preview,new Map(preview.conflicts.map(c=>[c.key,'backup'])));
  assert.deepEqual(plain(accepted.characters.map(c=>c.id)),[localId,'07']);
  assert.equal(accepted.characters[0].description,'Backup draft');
  assert.equal(accepted.characters[0].embeddedBookId,localId);
  assert.equal(accepted.worldBooks[0].entries[0].id,localId);
  assert.equal(accepted.groups[0].members[0].characterId,localId);
  assert.equal(accepted.chats[0].messages[0].id,localId);assert.equal(accepted.chats[0].bookmarks[0].id,localId);
  assert.equal(accepted.chats[0].bookmarks[0].note,'Backup bookmark');
  assert.deepEqual(new Set(plain(accepted.settings.vendorRows.map(row=>row.id))),new Set([0,'0']),'vendor ID types remain independent');
  assert.equal(ctx.TABackupReview.apply(preview,new Map()).characters[0].description,'Local draft');

  const copies=new Map();
  const split=ctx.TABackupReview.apply(preview,new Map(preview.conflicts.map(c=>[c.key,
    ['description','content'].includes(c.path.at(-1))?'copy':'keep'])),local,copies);
  const copiedCard=split.characters.find(row=>row.backupCopyOf===localId),copiedBook=split.worldBooks.find(row=>row.backupCopyOf===localId);
  assert.equal(copiedCard.embeddedBookId,copiedBook.id);assert.equal(copiedCard.description,'Backup draft');
  assert.equal(split.groups[0].members[0].characterId,localId);assert.equal(split.groups[1].members[0].characterId,copiedCard.id);
  assert.equal(split.quickReplySets[0].workSource.bookId,copiedBook.id);
  assert.deepEqual(plain(split.quickReplySets[0].workSource.entryIds),[backupId]);
  assert.deepEqual(plain(split.worldBooks[0].entries.map(e=>e.id)),[localId,'tail']);
  assert.deepEqual(plain(copiedBook.entries.map(e=>e.id)),[backupId]);

  const working=(id,tag)=>({...emptyState(),versions:[
    {kind:'characters',id,time:1,reason:'snapshot',label:tag,value:{id,name:tag,embeddedBookId:id}},
    {kind:'worldBooks',id,time:2,reason:'snapshot',label:tag,value:{id,name:tag,entries:[{id,content:tag}]}}],
    limits:[{kind:'characters',id,keep:3}]});
  const original=working(localId,'Local'),imported=working(backupId,'Backup');
  const merged=ctx.TAWorkBackup.merge(original,imported,accepted).state;
  assert.ok(merged.versions.every(row=>row.id===localId && row.value.id===localId));
  assert.ok(merged.versions.filter(row=>row.kind==='worldBooks').every(row=>row.value.entries[0].id===localId));
  assert.deepEqual(plain(merged.limits),[{kind:'characters',id:localId,keep:3}]);
  assert.equal(ctx.TAWorkBackup.merge(merged,imported,accepted).state.versions.length,4,'same backup is idempotent');
  const branched=ctx.TAWorkBackup.merge(original,imported,split,copies).state;
  assert.equal(branched.versions.find(v=>v.kind==='characters' && v.label==='Local').value.embeddedBookId,localId);
  const importedCard=branched.versions.find(v=>v.kind==='characters' && v.label==='Backup');
  assert.equal(importedCard.id,copiedCard.id);assert.equal(importedCard.value.embeddedBookId,copiedBook.id);
  assert.equal(branched.versions.find(v=>v.kind==='worldBooks' && v.label==='Backup').value.entries[0].id,backupId);
  assert.deepEqual(plain(branched.limits.map(v=>v.id)),[localId,copiedCard.id]);
  assert.deepEqual([local,incoming].map(v=>JSON.stringify(v)),serialized);
  assert.throws(()=>ctx.TABackupReview.plan(local,{characters:[{id:localId},{id:backupId}]}),/编号/);
  assert.throws(()=>ctx.TABackupReview.plan(local,{worldBooks:[{id:backupId,entries:[{id:localId},{id:backupId}]}]}),/编号/);
  assert.throws(()=>ctx.TAWorkBackup.normalize({...emptyState(),limits:[{kind:'characters',id:localId,keep:1},{kind:'characters',id:backupId,keep:2}]}),/limits/);
}
console.log('Mixed ID representations preserve the local work, nested records, copy links, snapshot ownership and retention.');

// Two devices duplicated the same entry before either side saw the other's addition.
for(const file of ['world-sync','card-sync']){
  vm.runInContext(fs.readFileSync(new URL(`../js/${file}.js`,import.meta.url),'utf8'),ctx);
}
{
  const local={worldBooks:[{id:0,entries:[{id:'local',content:'Local copy',stUid:1},{id:0,content:'Shared',stUid:0}]}]};
  const backup={worldBooks:[{id:'0',entries:[
    {id:'remote',content:'Other copy',stUid:'1',stExtensions:{vendor:{color:'blue'}}},
    {id:'0',content:'Shared',stUid:'0'},{id:'later',content:'Already numbered',stUid:2},
  ]}]};
  const preview=ctx.TABackupReview.plan(local,backup);
  const merged=ctx.TABackupReview.apply(preview,new Map());
  const book=merged.worldBooks[0], remote=store.byId(book.entries,'remote');
  assert.equal(store.byId(book.entries,'0').stUid,0);
  assert.equal(store.byId(book.entries,'local').stUid,1);
  assert.equal(store.byId(book.entries,'later').stUid,2);
  assert.equal(remote.stUid,3,'the backup addition avoids both local and later incoming UIDs');
  assert.deepEqual(plain(remote.stExtensions),{vendor:{color:'blue'}});
  const standalone=ctx.TAFormats.bookToWorldInfo(book);
  assert.equal(standalone.entries[1].content,'Local copy');
  assert.equal(standalone.entries[3].content,'Other copy');
  assert.doesNotThrow(()=>ctx.TAWorldSync.review(standalone,book,standalone));
  const card={spec:'chara_card_v2',data:{name:'Pilot',character_book:ctx.TAFormats.bookToCharacterBook(book)}};
  assert.doesNotThrow(()=>ctx.TACardSync.review(card,{id:0,name:'Pilot'},book,card));
  const retry=ctx.TABackupReview.plan(merged,backup);
  assert.ok(retry.conflicts.every(row=>row.path.at(-1)!=='stUid'));
  const accepted=ctx.TABackupReview.apply(retry,new Map(retry.conflicts.map(c=>[c.key,'backup'])));
  assert.equal(store.byId(accepted.worldBooks[0].entries,'remote').stUid,3);
  assert.equal(backup.worldBooks[0].entries[0].stUid,'1');
}

// A linked sticker rule and its display script must follow the same independent
// copy as the character and book, including when the backup used a string "0".
for (const [localId,backupId] of [[0,'0'],['0',0]]) {
  const source={characterId:backupId,bookId:backupId,stickerPackId:backupId};
  const pack={id:backupId,name:'Night',mode:'both',fallbackExpression:'smile',filterAvailable:false,tagPrefix:'表情',
    future:{vendor:[0,'0']},stickers:[{...smile,label:'smile',vendor:{mark:false}}]};
  const snapshot={stickerPacks:[pack],characters:[{id:backupId,name:'Guest',embeddedBookId:backupId,stickerPackId:backupId}],
    worldBooks:[{id:backupId,name:'Pier',stickerPackId:backupId,entries:[{id:backupId,content:'[表情:smile]',workSource:{...source}}]}],
    regexScripts:[{id:0,scriptName:'Stickers',workSource:{...source,entryIds:[backupId]}}]};
  const backup=ctx.TAFormats.backupLibrary(JSON.parse(JSON.stringify(ctx.TAFormats.backupOf(snapshot))));
  for (const restored of [store.normalize(snapshot),store.verify(snapshot),store.merge(store.emptyLibrary(),backup)]) {
    assert.deepEqual(plain(store.byId(restored.stickerPacks,localId)),pack);
  }
  const local={stickerPacks:[{id:localId,name:'Local',stickers:[{...smile,author:'Keep'}]}]};
  const preview=ctx.TABackupReview.plan(local,backup);
  const copies=ctx.TABackupReview.apply(preview,new Map(preview.conflicts.map(c=>[c.key,'copy'])),local);
  const copied=copies.stickerPacks.find(row=>store.sameId(row.backupCopyOf,localId));
  assert.ok(copied && !store.sameId(copied.id,backupId));
  assert.deepEqual(plain(store.byId(copies.stickerPacks,backupId)),local.stickerPacks[0]);
  for (const key of ['mode','fallbackExpression','filterAvailable','tagPrefix','stickers','future']) {
    assert.deepEqual(plain(copied[key]),pack[key]);
  }
  const book=store.byId(copies.worldBooks,localId), entry=store.byId(book.entries,localId);
  for (const row of [store.byId(copies.characters,localId),book,entry.workSource,copies.regexScripts[0].workSource]) {
    assert.equal(row.stickerPackId,copied.id);
  }
  assert.deepEqual(plain(backup),snapshot);
}
for (const bad of [{mode:'other'},{filterAvailable:'false'},{tagPrefix:3},{fallbackExpression:[]},{stickers:[{...smile,label:42}]}]) {
  assert.throws(()=>store.verify({stickerPacks:[{id:0,...bad}]}),/stickerPacks/);
}
assert.deepEqual(plain(store.verify(oldPack).stickerPacks),oldPack.stickerPacks);
console.log('Sticker modes, false values, labels and opaque fields survive restore with consistent copy IDs.');

// Work, entry and script IDs have independent namespaces, including zero.
// Editor receipts refer to the compiled edition, never to an unrelated local work.
for(const [localId,incomingId] of [[0,'0'],['0',0]]){
  function liveLibrary(id,name){
    const spec={title:name,tagName:'lantern',theme:'minimal',fields:[
      {type:'enum',label:'Mode',options:['Off','Lit'],value:'Off',rule:'Light the lamp at dusk.'},
      {type:'meter',label:'Fuel',value:0,min:-1,max:5,stepLimit:0.5,stages:[{min:-1,max:0,label:'Dry',guidance:'Refill.'}]},
    ]};
    const statusBar={version:1,spec,scriptId:id,bookId:id,worldEntryId:id,destination:'system_prompt',writeWorldEntry:true,
      written:{first_mes:'Opening '+name,system_prompt:'Rules '+name}};
    return {characters:[{id,name,embeddedBookId:id,statusBar,stMetadata:{extensions:{regex_scripts:[{id,scriptName:name,vendor:[0]}]}}}],
      worldBooks:[{id,name,entries:[{id,content:name,constant:true,workSource:{statusBar:true,bookId:id,characterId:id}},
        {id:'manual',content:'Keep',workSource:{bookId:id,characterId:id}}]}],
      regexScripts:[{id,scriptName:name,findRegex:'/lantern/g',replaceString:name}]};
  }
  const local=liveLibrary(localId,'Local'), incoming=liveLibrary(incomingId,'Backup');
  const backup=ctx.TAFormats.backupLibrary(plain(ctx.TAFormats.backupOf(incoming)));
  const saved=incoming.characters[0].statusBar;
  assert.deepEqual(plain(store.verify(backup).characters[0].statusBar),saved);
  const merged=store.merge({worldBooks:[{id:localId,entries:[{id:localId}]}],regexScripts:[{id:localId}]},backup);
  assert.deepEqual(plain(merged.characters[0].statusBar),{...saved,scriptId:localId,bookId:localId,worldEntryId:localId});
  assert.equal(merged.worldBooks[0].entries[0].workSource.bookId,localId);
  const preview=ctx.TABackupReview.plan(local,backup);
  assert.ok(!preview.conflicts.some(c=>c.path.includes('statusBar') && c.path.at(-1).endsWith('Id')));
  const split=ctx.TABackupReview.apply(preview,new Map(preview.conflicts.map(c=>[c.key,'copy'])),local);
  const [card,book,script]=['characters','worldBooks','regexScripts'].map(kind=>split[kind].find(row=>row.backupCopyOf===localId));
  const entry=store.byId(book.entries,localId);
  assert.deepEqual(plain(card.statusBar),{...saved,scriptId:script.id,bookId:book.id,worldEntryId:entry.id});
  assert.deepEqual(plain(card.stMetadata.extensions.regex_scripts),[{id:script.id,scriptName:'Backup',vendor:[0]}]);
  assert.deepEqual(plain(entry.workSource),{statusBar:true,bookId:book.id,characterId:card.id});
  assert.deepEqual(plain(book.entries[1].workSource),incoming.worldBooks[0].entries[1].workSource);
  assert.deepEqual(plain(store.byId(split.characters,incomingId).statusBar),local.characters[0].statusBar);
  const reloaded=store.verify(ctx.TAFormats.backupLibrary(plain(ctx.TAFormats.backupOf(split))));
  assert.deepEqual(plain(store.byId(reloaded.characters,card.id).statusBar),plain(card.statusBar));
  const reduced={version:1,spec:saved.spec};
  assert.deepEqual(plain(store.merge(local,{characters:[{id:incomingId,statusBar:reduced}]}).characters[0].statusBar),reduced);
  assert.deepEqual(plain(backup),incoming);
}
console.log('Live status backups keep typed links to the right book, rule entry and script across copies and restores.');

// Independent script copies need a stable native identity, even with identical display names.
{
  Object.assign(ctx,{TextEncoder,TextDecoder,TAUI:{}});
  for(const script of ['prompt-presets','st-sync-merge','st-bundle','work-editor-tools'])
    vm.runInContext(fs.readFileSync(new URL('../js/'+script+'.js',import.meta.url),'utf8'),ctx);
  const make=(name,file)=>{
    const id='quilvori-sticker-original',workSource={characterId:'0',bookId:0,stickerPackId:'0'};
    const stickers=[{name:file,dataUrl:'data:image/png;base64,AA=='}];
    const {tags,...rule}=ctx.TAWorkEditorTools.stickerRule(name,stickers);
    return store.verify({characters:[{id:0,name,embeddedBookId:'0',stickerPackId:0}],
      worldBooks:[{id:0,name,entries:[{id:0,content:tags[0],workSource}]}],
      stickerPacks:[{id:0,name,mode:'both',stickers}],
      regexScripts:[{...rule,id,stId:id,scriptName:'Display',workSource:{...workSource,entryIds:['0']}},
        {id:'manual',stId:'handwritten',scriptName:'Manual',findRegex:name,workSource:{characterId:0,bookId:0}}]});
  };
  const original=make('Rain','joy.png'),other=make('Snow','surprise.png');
  const preview=ctx.TABackupReview.plan(original,ctx.TAFormats.backupLibrary(plain(ctx.TAFormats.backupOf(other))));
  const split=ctx.TABackupReview.apply(preview,new Map(preview.conflicts.map(c=>[c.key,'copy'])));
  const [a,b]=split.regexScripts.filter(row=>row.workSource?.stickerPackId!=null);
  assert.equal(a.stId,original.regexScripts[0].stId);assert.notEqual(a.stId,b.stId);
  assert.match(b.stId,/^quilvori-sticker-/);
  assert.equal(b.workSource.characterId,split.characters[1].id);
  assert.equal(b.workSource.bookId,split.worldBooks[1].id);
  assert.equal(b.workSource.stickerPackId,split.stickerPacks[1].id);
  assert.deepEqual(Array.from(split.regexScripts.filter(row=>row.scriptName==='Manual'),row=>row.stId),['handwritten','handwritten']);
  const native=ctx.TAFormats.regexToExport([a,b]),sync=ctx.TAStSyncMerge;
  assert.ok(native.every(script=>sync.stickerParts(script)));
  const first=sync.regex({},[native[0]]),second=sync.regex(first.data,[native[1]]);
  assert.equal(second.items[0].state,'create');
  const reloaded=store.verify(ctx.TAFormats.backupLibrary(plain(ctx.TAFormats.backupOf(split))));
  const revised=store.byId(reloaded.regexScripts,b.id);
  assert.equal(revised.stId,b.stId);
  revised.scriptName='Edited copy';
  const final=sync.regex(second.data,ctx.TAFormats.regexToExport([revised]));
  assert.equal(final.items[0].state,'update');
  assert.deepEqual(Array.from(final.data.extension_settings.regex,row=>[row.id,row.scriptName]),
    [[a.stId,'Display'],[b.stId,'Edited copy']]);
}
console.log('Independent workshop copies retain their own native IDs and keep handwritten ST IDs intact.');

// A01. An older v2 backup has the same spec, but predates creation of both scripts and the book entry.
{
  for(const name of ['library-actions','entry-impact','text-analysis','authoring-preview'])
    vm.runInContext(fs.readFileSync(new URL('../js/'+name+'.js',import.meta.url),'utf8'),ctx,{filename:name});
  const {TAFormats:formats,TAStatusBuilder:builder,TAStatusLiveEditor:editor,TABackupReview:review}=ctx;
  const state=ctx.TAUI.state={lib:store.verify({characters:[{id:0,name:'Keeper',embeddedBookId:'0'}],
    worldBooks:[{id:0,name:'Harbor',entries:[]}]})};
  ctx.TAUI.t=key=>key;
  ctx.TAHistory={commitWorks:async next=>{state.lib=next;}};
  const spec=builder.createLivePreset('romance');
  const apply=full=>editor.save(state.lib,state.lib.characters[0],{spec,rule:true,greeting:true,
    script:full,embed:full,world:full,destination:'post_history_instructions'},builder.compileStatusBar(spec));
  await apply(false);
  const earlier=formats.readBackup(plain(formats.backupOf(state.lib,emptyState()))).library;
  await apply(true);
  const bindings=plain(state.lib.characters[0].statusBar);
  assert.ok(bindings.scriptId && bindings.worldEntryId);
  const preview=review.plan(state.lib,earlier);
  const conflicts=preview.conflicts.filter(row=>row.path.includes('statusBar'));
  const kept=review.apply(preview,new Map());
  assert.deepEqual(plain(kept.characters[0].statusBar),bindings);
  assert.deepEqual(Array.from(conflicts,row=>row.path.at(-1)),['statusBar']);
  const backup=review.apply(preview,new Map([[conflicts[0].key,'backup']]));
  assert.deepEqual(plain(backup.characters[0].statusBar),plain(earlier.characters[0].statusBar));
  const split=review.apply(preview,new Map([[conflicts[0].key,'copy']]));
  assert.deepEqual(plain(split.characters.map(card=>card.statusBar)),[bindings,plain(earlier.characters[0].statusBar)]);
  state.lib=store.verify(plain(kept));
  await apply(true);
  assert.deepEqual(Array.from(state.lib.regexScripts,row=>row.id),[bindings.scriptId]);
  assert.deepEqual(Array.from(state.lib.characters[0].stMetadata.extensions.regex_scripts,row=>row.id),[bindings.scriptId]);
  assert.deepEqual(Array.from(state.lib.worldBooks[0].entries,row=>row.id),[bindings.worldEntryId]);
}
console.log('A01 keeping a local status bar preserves every write receipt and reuses its scripts and rule on reapply.');


// D04: both the current split and the incoming history must agree on all
// identities. A snapshot does not get to borrow a native ID from a local copy.
for(const [localId,remoteId] of [[0,'0'],['0',0]]){
  function stickerLibrary(id,name,labels){
    const workSource={bookId:id,characterId:id,stickerPackId:id};
    const stickers=labels.map(label=>({name:label+'.png',label,dataUrl:'data:image/png;base64,AA=='}));
    const {tags,...rule}=ctx.TAWorkEditorTools.stickerRule(name,stickers);
    return store.verify({
      characters:[{id,name,embeddedBookId:id,stickerPackId:id}],
      stickerPacks:[{id,name,mode:'both',stickers}],
      worldBooks:[{id,name,stickerPackId:id,entries:[{id,content:tags.join(' '),enabled:true,workSource:{...workSource}},
        {id:'note',content:'Unmanaged',workSource:{characterId:id,bookId:id}}]}],
      regexScripts:[{...rule,id,stId:'quilvori-sticker-original',scriptName:'Display '+name,workSource:{...workSource,entryIds:[id]}}],
    });
  }
  const original=stickerLibrary(localId,'Rain',['joy']),incoming=stickerLibrary(remoteId,'Snow',['joy','anger']);
  const past=stickerLibrary(remoteId,'Snow',['joy']);
  const snapshot=(lib,kind)=>({kind,id:lib[kind][0].id,time:100,reason:'Manual',label:'First',value:plain(lib[kind][0])});
  const kinds=['characters','worldBooks','regexScripts'];
  const state=lib=>({...emptyState(),versions:kinds.map(kind=>snapshot(lib,kind))});
  const sources=JSON.stringify([original,incoming,past]);
  function splitWithHistory(backup,history){
    const preview=ctx.TABackupReview.plan(original,backup),copies=new Map();
    const lib=ctx.TABackupReview.apply(preview,new Map(preview.conflicts.map(c=>[c.key,'copy'])),preview.current,copies);
    const merged=ctx.TAWorkBackup.merge(state(original),state(history),lib,copies).state;
    const copy=kind=>lib[kind].find(row=>store.sameId(row.backupCopyOf,localId));
    const prior=kind=>merged.versions.find(row=>row.kind===kind && row.id===copy(kind).id).value;
    return {lib,copy,prior,merged};
  }
  const {lib,copy,prior,merged}=splitWithHistory(incoming,past);
  const [card,book,pack,script]=['characters','worldBooks','stickerPacks','regexScripts'].map(copy);
  assert.ok([card,book,pack,script].every(Boolean));
  const source={bookId:book.id,characterId:card.id,stickerPackId:pack.id};
  assert.deepEqual(plain(prior('regexScripts').workSource),{...source,entryIds:[book.entries[0].id]});
  assert.deepEqual(plain(prior('worldBooks').entries[0].workSource),source);
  assert.deepEqual(plain(prior('worldBooks').entries[1].workSource),past.worldBooks[0].entries[1].workSource);
  assert.equal(prior('characters').stickerPackId,pack.id);assert.equal(prior('characters').embeddedBookId,book.id);
  assert.equal(prior('regexScripts').stId,script.stId);
  assert.notEqual(script.stId,original.regexScripts[0].stId);
  assert.equal(merged.versions.length,6);
  for(const kind of kinds){
    const local=merged.versions.find(row=>row.kind===kind && row.id===localId);
    assert.deepEqual(plain(local.value),plain(original[kind][0]));
  }
  for(const kind of ['regexScripts','worldBooks']){
    lib[kind]=lib[kind].map(row=>row.id===copy(kind).id?prior(kind):row);
    for(const table of [...kinds,'stickerPacks'])assert.deepEqual(plain(store.byId(lib[table],remoteId)),plain(original[table][0]));
    const currentBook=store.byId(lib.worldBooks,book.id),currentScript=store.byId(lib.regexScripts,script.id);
    assert.equal(ctx.TAStBundle.stickerEntries(lib,lib.worldBooks[0]).size,1);
    assert.equal(ctx.TAStBundle.stickerEntries(lib,currentBook).size,1);
    const [plan]=ctx.TAStBundle.plan(lib,card,currentBook,{name:card.name,packs:[pack.id],expressions:[],quickReplies:[],regexScripts:[script.id]});
    assert.equal(plan.scopedScripts.length,1);
    const [native]=plan.card.stMetadata.extensions.regex_scripts;
    assert.equal(native.id,script.stId);assert.ok(ctx.TAStSyncMerge.stickerParts(native));
    const saved=ctx.TAStSyncMerge.regex({},ctx.TAFormats.regexToExport([original.regexScripts[0],script]));
    const sync=ctx.TAStSyncMerge.regex(saved.data,ctx.TAFormats.regexToExport([{...currentScript,scriptName:'Restored'}]));
    assert.equal(sync.items[0].state,'update');
    assert.deepEqual(plain(sync.data.extension_settings.regex.map(row=>[row.id,row.scriptName])),
      [[original.regexScripts[0].stId,original.regexScripts[0].scriptName],[script.stId,'Restored']]);
  }
  const legacy=plain(past);
  delete legacy.regexScripts[0].stId;
  const unmanaged=splitWithHistory(legacy,legacy);
  for(const row of [unmanaged.copy('regexScripts'),unmanaged.prior('regexScripts')]){
    assert.ok(!ctx.TAStSyncMerge.stickerParts(ctx.TAFormats.regexToExport([row])[0]),'an unproven source cannot borrow a native sticker identity');
  }
  const ambiguous=plain(past);ambiguous.regexScripts[0].stId='manual-native-id';
  const {prior:legacyHistory}=splitWithHistory(incoming,ambiguous);
  assert.ok(!ctx.TAStSyncMerge.stickerParts(ctx.TAFormats.regexToExport([legacyHistory('regexScripts')])[0]));
  const foreign=plain(past);foreign.regexScripts[0].workSource.entryIds=['note'];
  const detached=splitWithHistory(incoming,foreign).prior('regexScripts');
  assert.ok(!ctx.TAStSyncMerge.stickerParts(ctx.TAFormats.regexToExport([detached])[0]));
  assert.equal(JSON.stringify([original,incoming,past]),sources);
}
console.log('D04 copied sticker snapshots isolate both books, card-scoped scripts, native sync IDs and unowned legacy rules.');


// Work bindings are local preset metadata. Only the imported references
// follow independently copied works, even across a native persona ID alias.
vm.runInContext(fs.readFileSync(new URL('../js/chat-presets.js',import.meta.url),'utf8'),ctx);
function boundPreset(id,linkedId){
  const doc=ctx.TAChatPresets.createDefaultChatPreset('Linked '+id);
  doc.id=id;
  doc.meta.isTemplate=true;
  doc.meta.linkedWorks={characterIds:[linkedId,'00'],worldBookIds:[linkedId,'00'],personaIds:[linkedId,'00']};
  return doc;
}
function boundLibrary(id,name){
  return {characters:[{id,name},{id:'00',name:'Separate'}],
    worldBooks:[{id,name,entries:[]},{id:'00',name:'Separate',entries:[]}],
    personas:[{id,profile:'local',avatarKey:'one.png',name},{id:'00',profile:'local',avatarKey:'two.png',name:'Separate'}],
    chatPresets:[boundPreset(name,id)]};
}
for(const [localId,incomingId] of [[0,'0'],['0',0]]){
  const local=boundLibrary(localId,'Local'),incoming=boundLibrary(incomingId,'Incoming');
  const before=plain([local,incoming]);
  const preview=ctx.TABackupReview.plan(local,incoming);
  const restored=ctx.TABackupReview.apply(preview,new Map(preview.conflicts.map(c=>[c.key,'copy'])),local);
  const links=id=>store.byId(restored.chatPresets,id).meta.linkedWorks;
  for(const [bucket,key] of [['characters','characterIds'],['worldBooks','worldBookIds'],['personas','personaIds']]){
    const copy=restored[bucket].find(row=>row.name==='Incoming');
    assert.ok(copy && !store.sameId(copy.id,localId),bucket);
    assert.deepEqual(plain(links('Incoming')[key]),[copy.id,'00']);
    assert.deepEqual(plain(links('Local')[key]),[localId,'00']);
  }
  assert.deepEqual(plain([local,incoming]),before);
}
{
  const local=boundLibrary(0,'Original'),incoming=boundLibrary('other','Imported');
  incoming.chatPresets[0].meta.linkedWorks.personaIds=['other','0','00'];
  const merged=store.merge(local,incoming);
  assert.deepEqual(plain(store.byId(merged.chatPresets,'Imported').meta.linkedWorks.personaIds),[0,'00']);
  const recipe={id:0,category:'layout',name:'Shape',content:'Separate dialogue turns.'};
  const backup={settings:{customPresetRecipes:[recipe,{...recipe,id:'00'}]}};
  const restored=store.merge(local,ctx.TAFormats.backupLibrary(plain(ctx.TAFormats.backupOf(backup))));
  assert.deepEqual(Array.from(restored.settings.customPresetRecipes,r=>r.id),[0,'00']);
  for(const row of [{...recipe,id:'0'},{...recipe,id:'00',api_key:'secret'},{...recipe,id:'00',unknown:true}])
    assert.throws(()=>store.merge(local,{settings:{customPresetRecipes:[recipe,row]}}));
}
console.log('Local template links survive backup copy and persona alias remapping. Custom recipes remain validated.');

// Placement, depth and exclusivity describe one choice. Mixing fields from
// two revisions can produce a recipe that neither library could have saved.
{
  const library=(...rows)=>({characters:[],settings:{customPresetRecipes:rows}});
  const recipes=lib=>plain(store.verify(lib).settings.customPresetRecipes);
  const ordinary={id:'r1',name:'Voice',category:'prose',content:'Use one detail.',role:'system',placement:'before_history'};
  const depth={...ordinary,name:'Focus',content:'Stay in the scene.',placement:'at_depth',depth:0,order:100};
  const viewpoint={...ordinary,category:'pov'};
  const pov={...viewpoint,exclusiveGroup:'pov_mode'};
  const review=ctx.TABackupReview;

  for(const [localId,backupId] of [[0,'0'],['0',0]]){
    const local=library({...ordinary,id:localId},{...ordinary,id:'00'});
    const same=library({...ordinary,id:backupId});
    assert.deepEqual(recipes(store.merge(local,same)),recipes(local));
    assert.equal(review.plan(local,same).conflicts.length,0);
    const updated=library({...depth,id:backupId});
    const expected=[{...depth,id:localId},{...ordinary,id:'00'}];
    assert.deepEqual(recipes(store.merge(local,updated)),expected);
    const preview=review.plan(local,updated);
    assert.equal(preview.conflicts.length,1);
    assert.deepEqual(recipes(review.apply(preview,new Map([[preview.conflicts[0].key,'backup']]),local)),expected);
  }

  for(const [before,after] of [[ordinary,depth],[depth,ordinary],[ordinary,pov],[pov,ordinary],
    [depth,pov],[pov,depth],[viewpoint,pov],[pov,viewpoint]]){
    const local=library(before),backup=library(after),snapshot=plain([local,backup]);
    assert.deepEqual(recipes(store.merge(local,backup)),[after]);
    const preview=review.plan(local,backup);
    assert.equal(preview.conflicts.length,1);
    const [conflict]=preview.conflicts;
    assert.deepEqual(plain(conflict.before),before);
    assert.deepEqual(plain(conflict.after),after);
    assert.deepEqual(recipes(review.apply(preview,new Map(),local)),[before]);
    for(const choice of ['keep','backup','copy']){
      const result=review.apply(preview,new Map([[conflict.key,choice]]),local);
      assert.deepEqual(recipes(result),[choice==='backup'?after:before]);
      assert.deepEqual(plain((result.backupAlternatives ?? []).map(row=>row.value)),choice==='copy'?[after]:[]);
    }
    assert.deepEqual(plain([local,backup]),snapshot);
  }
}
console.log('Custom recipes preserve local ID types and restore optional fields as one reviewed choice.');
