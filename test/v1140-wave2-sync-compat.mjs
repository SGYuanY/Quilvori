import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const copy=structuredClone;
const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64');
const encode=value=>new TextEncoder().encode(JSON.stringify(value));
const parse=bytes=>JSON.parse(new TextDecoder().decode(bytes));
function scripts(app,...names) {
  for(const name of names)vm.runInContext(readFileSync(new URL('../js/'+name+'.js',import.meta.url),'utf8'),app,{filename:name+'.js'});
}
function runtime() {
  const app=vm.createContext({structuredClone,crypto,TextEncoder,TextDecoder,Uint8Array,ArrayBuffer,Blob,URL,atob,btoa,
    setTimeout,clearTimeout,CustomEvent,Event,addEventListener(){},dispatchEvent(){},TACollectionControls:{},
    createImageBitmap:async()=>({width:1,height:1,close(){}})});
  scripts(app,'resource-source','prompt-presets','store','png','formats','world-sync','card-sync','folder-import');
  return app;
}

test('Q23 logic and organize menus protect work names, translate empty names and distinguish duplicates',()=>{
  const app=runtime();
  const host={querySelectorAll:()=>[],querySelector:()=>({addEventListener(){}})};
  app.document={documentElement:{dataset:{},style:{setProperty(){}}},querySelectorAll:()=>[],createElement:()=>host};
  app.TATaskActivity={bindReview:()=>()=>{}};
  scripts(app,'i18n','ui','integrity-panel','work-page','work-editor-tools');
  const rows=[{id:0,name:'设置'},{id:'1',name:'Settings'},{id:2,name:''},{id:3,name:'雾港'},{id:4,name:'雾港'}];
  Object.assign(app.TAUI.state,{lib:{characters:copy(rows),worldBooks:copy(rows)},sel:{character:'0',book:0}});
  for(const lang of ['en','zh']){
    app.TAI18n.prefs.lang=lang;
    app.TAWorkEditorTools.mountAiBar({querySelector:()=>null,prepend(){}},lang==='en'?'character':'book');
    const menus=[...host.innerHTML.matchAll(/<select (data-logic-(?:card|book)[^>]*)>(.*?)<\/select>/g)];
    assert.equal(menus.length,2);
    for(const [,attrs,html] of menus){
      assert.match(attrs,/\bdata-no-translate\b/);
      const options=[...html.matchAll(/<option ([^>]*)>(.*?)<\/option>/g)];
      assert.equal(options.length,rows.length);
      for(const [,attributes] of options)assert.match(attributes,/\bdata-no-translate\b/);
      assert.match(options[0][1],/value="0" selected/);
      assert.deepEqual(options.slice(0,3).map(row=>row[2]),['设置','Settings',app.TAI18n.t('未命名')]);
      assert.notEqual(options[3][2],options[4][2]);
    }
  }
});

test('Q24 confirmed demo replacement requests an atomic reset of file bindings and hints, ordinary saves and merges do not',async()=>{
  const app=runtime(),calls=[],yes={dataset:{act:'yes'}},no={dataset:{act:'no'}};
  const modal={classList:{add(){},remove(){}},querySelector:()=>null,querySelectorAll:key=>key==='[data-act]'?[yes,no]:[]};
  const nodes={'modal-root':modal,app:{},stage:{append(){}},eyebrow:{},title:{},search:{parentElement:{}}};
  app.document={getElementById:id=>nodes[id],querySelector:()=>null,querySelectorAll:()=>[],createElement:()=>({querySelector:()=>null}),
    documentElement:{style:{setProperty(){}}},body:{classList:{toggle(){},add(){}},dataset:{}}};
  app.TARoomTheme={resolve:()=>({colors:{}})};
  app.TAI18n={prefs:{lang:'en'},localize(){},apply(){},t:key=>key};
  app.TALibraryDB={database:()=>true};
  app.TAStudioDrafts={replace(){},mount(){}};
  app.TACreationRecords={replace(){}};
  app.TAStore.demoLibrary=()=>app.TAStore.verify({characters:[{id:0,name:'林微'}]});
  app.TAStore.save=async(...args)=>calls.push({reset:!!args[8]?.reset,replacement:args[10]});
  scripts(app,'ui');
  const ui=app.TAUI,lib=app.TAStore.verify({characters:[{id:'0',name:'苏岚'}]});
  ui.state.lib=lib;ui.state.missingAttachment=true;
  await ui.commitLibrary(lib);
  await ui.commitLibrary(lib,[],false,null,{transfer:{mode:'merge',data:{drafts:[],records:[]}}});
  let task=ui.confirmLoadDemo();no.onclick();await task;
  assert.equal(calls.length,2);
  task=ui.confirmLoadDemo();yes.onclick();await task;
  assert.equal(ui.state.lib.characters[0].name,'林微');
  assert.deepEqual(calls,[{reset:false,replacement:false},{reset:false,replacement:false},{reset:true,replacement:true}]);
});

// Keep the actual format converters, sync sessions, two-phase write and recovery.
function session() {
  const app=runtime(),bindings={},files={};
  const state={lib:app.TAStore.verify({characters:[{id:0,name:'林微',embeddedBookId:'0'}],
    worldBooks:[{id:0,name:'雾港',entries:[{id:0,stUid:0,comment:'港口',keys:['雾'],content:'清晨。'}]}],
    stickerPacks:[{id:0,name:'A',stickers:[]},{id:'1',name:'B',stickers:[]}]})};
  const save=async(next,...args)=>{
    const options=args.at(-1),change=options.fileBinding ?? options.worldSync,kind=change.kind ?? 'worldBooks';
    assert.equal(change.expected,bindings[kind]?.stamp ?? null);
    bindings[kind]=copy(change.next);state.lib=next;
  };
  app.TAUI={state,flush:async()=>true,safeName:value=>value,t:key=>key,commitLibrary:save,
    assetById:id=>app.TAStore.byId(state.lib.assets,id)};
  app.TALibraryDB={database:()=>true,worldBinding:async()=>bindings.worldBooks,workBinding:async kind=>bindings[kind]};
  app.TAHistory={commitWorks:save};
  app.nijanDesktop={};
  for(const [prefix,kind] of [['world','worldBooks'],['card','characters']]){
    const desktop=app.nijanDesktop;
    desktop[prefix+'SyncQuickExport']=async(name,ext,bytes)=>{
      const file={name:name+ext,target:prefix,hash:await app.TAFileSync.digest(bytes)};
      files[kind]={...file,...(prefix==='world'?{document:parse(bytes)}:{bytes})};
      return file;
    };
    desktop[prefix+'SyncPick']=desktop[prefix+'SyncRead']=async()=>copy(files[kind]);
    desktop[prefix+'SyncWrite']=async(target,expected,value,operationId)=>{
      const file=files[kind];assert.equal(target,file.target);assert.equal(expected,file.hash);
      const hash=await app.TAFileSync.digest(prefix==='world'?encode(value):value);
      Object.assign(file,{hash,receipt:{kind:'write',hash,operationId},[prefix==='world'?'document':'bytes']:copy(value)});
      return copy(file);
    };
  }
  scripts(app,'work-editor-tools','character-editor','st-bundle','st-sync-merge','st-pack');
  return {app,state,files,bindings,worlds:app.TAWorldSyncSession,cards:app.TACardSyncSession};
}

test('Q25 pack-only changes appear in dirty state and review, then write the new name and keep an unresolved binding intact',async()=>{
  const {app,state,files,bindings,worlds}=session(),core=app.TAWorldSync;
  const current=()=>state.lib.worldBooks[0];
  current().stickerPackId='0';
  current().stBookFields={stickerPack:'A',vendor:{unknown:true}};
  await worlds.quickExport('0');
  assert.equal(files.worldBooks.document.stickerPack,'A');
  current().stickerPackId=1;
  assert.equal(core.hasLocalChanges(bindings.worldBooks.base,current(),'雾港.json'),true);
  const view=await worlds.inspect(0);
  assert.deepEqual(Array.from(view.plan.rows,r=>[r.field,r.kind,r.local,r.disk]),[['stickerPack','local','B','A']]);
  state.lib.stickerPacks[1].name='改名';
  await assert.rejects(worlds.apply(view,{}),{code:'sync.staleWork'});
  state.lib.stickerPacks[1].name='B';
  assert.equal(await worlds.apply(view,{}),'sync.written');
  assert.equal(files.worldBooks.document.stickerPack,'B');
  assert.equal(current().stickerPackId,1);
  assert.equal(core.hasLocalChanges(bindings.worldBooks.base,current()),false);
  state.lib.stickerPacks=[];
  current().stickerPackId='1';
  current().entries[0].content='入夜。';
  const next=await worlds.inspect('0');
  assert.deepEqual(Array.from(next.plan.rows,r=>r.field),['content']);
  assert.equal(await worlds.apply(next,{}),'sync.written');
  assert.equal(files.worldBooks.document.stickerPack,'B');
  assert.equal((await worlds.inspect(0)).plan.rows.length,0);
  current().stickerPackId=null;
  const removed=await worlds.inspect(0);
  assert.equal(removed.plan.rows[0].localPresent,false);
  await worlds.apply(removed,{});
  assert.equal(Object.hasOwn(files.worldBooks.document,'stickerPack'),false);
  assert.equal((await worlds.inspect('0')).plan.rows.length,0);
  assert.equal(current().stBookFields.vendor.unknown,true);
});

for(const kind of ['worldBooks','characters'])test('Q26 '+kind+' delete ignores only hidden automatic selections and protects saved or manual references',async()=>{
  const {app,state,files,worlds,cards}=session();
  const world=kind==='worldBooks',sync=world?worlds:cards;
  await sync.quickExport(0,{extension:'.json'});
  const file=files[kind],doc=world?file.document:parse(file.bytes);
  if(world)delete doc.entries[0];else doc.data.character_book.entries=[];
  if(!world)file.bytes=encode(doc);
  file.hash=await app.TAFileSync.digest(encode(doc));
  const selected={bookId:'0',entryIds:['0'],scope:'selected'};
  state.replyReference=selected;
  const initial=await sync.inspect('0'),view=world?initial:await cards.prepare(initial);
  await assert.rejects(sync.apply(view,{}),{code:'sync.referenced'});
  selected.scope='relevant';
  state.lib.quickReplySets=[{id:0,name:'雾港',replies:[],workSource:copy(selected)}];
  await assert.rejects(sync.apply(view,{}),{code:'sync.referenced'});
  assert.equal(state.lib.worldBooks[0].entries.length,1);
  state.lib.quickReplySets=[];
  assert.equal(await sync.apply(view,{}),'sync.matched');
  assert.equal(state.lib.worldBooks[0].entries.length,0);
});

function nativeCards() {
  const card=version=>({spec:'chara_card_v'+version,spec_version:version+'.0',lockedFields:['description'],
    data:{name:'林微',description:'清晨。',locked:true,extensions:{['vendor'+version]:{values:[0,false,'雾港'],locked:true},
      shared:{version}},['extra'+version]:{enabled:false}}});
  const chara=card(2),ccv3=card(3);
  ccv3.data.nickname='苏岚';
  return {chara,ccv3};
}
function assertEditions(app,bytes,description) {
  const editions=app.TAPng.cardVariants(bytes);
  assert.deepEqual(Object.keys(editions).sort(),['ccv3','chara']);
  for(const [key,version] of [['chara',2],['ccv3',3]]){
    const {data,...header}=editions[key];
    assert.equal(header.spec,'chara_card_v'+version);
    assert.equal(data.description,description);
    assert.equal(header.description,description);
    assert.equal(header.lockedFields,undefined);
    assert.equal(data.locked,undefined);
    assert.equal(data.character_book.entries[0].locked,undefined);
    assert.equal(data.character_book.entries[0].content,'清晨。');
    assert.deepEqual(copy(data.extensions['vendor'+version]),{values:[0,false,'雾港'],locked:true});
    assert.equal(data.extensions.shared.version,version);
    assert.equal(data.extensions['vendor'+(5-version)],undefined);
    assert.equal(data.extensions.foreign,undefined);
    assert.equal(data['extra'+version].enabled,false);
    assert.equal(data.nickname,version===3?'苏岚':undefined);
    assert.equal(JSON.stringify(editions[key]).includes('pngAlternate'),false);
  }
}

test('Q27 imported dual card keeps separate metadata through editing, replacement portrait, ST pack, quick export and sync',async()=>{
  const {app,state,files,cards,bindings}=session(),png=app.TAPng;
  const source=png.writeCardVariants(pixel,nativeCards());
  const imported=app.TAFolderImport.parseCard({name:'林微.png'},source).card;
  const foreign=png.embedChara(pixel,JSON.stringify({spec:'chara_card_v2',data:{name:'苏岚',extensions:{foreign:1}}}));
  const card={...imported,id:0,description:'入夜。',avatarAssetId:'0',embeddedBookId:0,lockedFields:['description']};
  state.lib.characters=[card];
  state.lib.assets=[{id:0,kind:'avatar',name:'雾港',mime:'image/png',dataUrl:'data:image/png;base64,'+Buffer.from(foreign).toString('base64')}];
  state.lib.worldBooks[0].entries[0].locked=true;
  state.lib=app.TAStore.verify(copy(state.lib));
  const edited=await app.TACharacterEditor.makeCardPng(state.lib.characters[0],state.lib.worldBooks[0]);
  assertEditions(app,edited,'入夜。');
  const pack=app.TAStPack.create({files:[{path:'characters/林微.png',bytes:edited}]});
  assertEditions(app,app.TAStPack.bytes(pack.character),'入夜。');
  await cards.quickExport('0');
  assertEditions(app,files.characters.bytes,'入夜。');
  assert.equal(await cards.dirty(bindings.characters,state.lib.characters[0]),false);
  const clean=await cards.prepare(await cards.inspect(0));
  assert.equal(clean.rows.length,0);
  const before=copy(state.lib.characters[0]);
  assert.equal(await cards.apply(clean,{}),'sync.matched');
  assert.deepEqual(copy(state.lib.characters[0]),before,'reviewing the export leaves the manuscript unchanged');
  state.lib.characters[0].description='薄暮。';
  const view=await cards.prepare(await cards.inspect('0'));
  assert.deepEqual(Array.from(view.rows,row=>row.field),['description']);
  assert.equal(await cards.apply(view,{}),'card.written');
  assertEditions(app,files.characters.bytes,'薄暮。');
  assert.deepEqual(copy(state.lib.characters[0].lockedFields),['description']);
  assert.equal((await cards.prepare(await cards.inspect(0))).rows.length,0);
  const versions=png.cardVariants(files.characters.bytes);
  versions.chara.data.extensions.shared.version=4;
  files.characters.bytes=png.writeCardVariants(pixel,versions);
  files.characters.hash=await app.TAFileSync.digest(files.characters.bytes);
  assert.equal((await cards.inspect(0)).decoded.needsVariant,true,'a new external conflict still requires review');
});

test('Q27 single editions round-trip independently, folder scans keep distinct V2-only metadata even without original images',async()=>{
  const {app,state}=session(),png=app.TAPng,editions=nativeCards();
  const avatar=png.writeCardVariants(pixel,editions);
  state.lib.assets=[{id:0,dataUrl:'data:image/png;base64,'+Buffer.from(avatar).toString('base64')}];
  for(const [key,native] of Object.entries(editions)){
    const bytes=png.writeCardVariants(pixel,{[key]:native});
    const {card}=app.TAFolderImport.parseCard({name:'林微.png'},bytes);
    const result=png.cardVariants(await app.TACharacterEditor.makeCardPng({...card,avatarAssetId:'0',description:'薄暮。'}));
    assert.deepEqual(Object.keys(result),[key]);
    assert.equal(result[key].data.description,'薄暮。');
    assert.deepEqual(copy(result[key].data.extensions.shared),native.data.extensions.shared);
  }
  editions.chara.data.extensions.vendor2.values[0]=1;
  const images=[avatar,png.writeCardVariants(pixel,editions)];
  const adapter={list:async()=>images.map((_,i)=>({full:'cards/'+i+'.png',name:i+'.png'})),read:async path=>images[Number(path[6])]};
  const {library,report}=await app.TAFolderImport.importAll(app.TAStore.emptyLibrary(),{cards:'cards'},adapter,{avatarBudget:0});
  assert.equal(report.cards,2);assert.equal(report.avatarsOmitted,2);
  const values=[];
  for(const card of library.characters){
    const output=await app.TACharacterEditor.makeCardPng({...card,avatarAssetId:0});
    values.push(png.cardVariants(output).chara.data.extensions.vendor2.values[0]);
  }
  assert.deepEqual(values,[0,1]);
});
