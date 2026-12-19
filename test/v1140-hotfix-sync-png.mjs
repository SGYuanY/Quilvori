import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64');
const editions=[['chara',2],['ccv3',3]];

// Only the native file and library writes are in memory. Run the real converters,
// PNG codec, editor, sync sessions, binding checks and pack serialization.
function session() {
  const state={},disk={writes:0};
  const save=async(next,...args)=>{
    const options=args.at(-1),change=options.fileBinding ?? options.worldSync;
    assert.equal(change.expected,state.link?.stamp ?? null);
    state.link=structuredClone(change.next);state.lib=next;
  };
  const app=vm.createContext({structuredClone,crypto,TextEncoder,TextDecoder,Uint8Array,ArrayBuffer,Blob,URL,atob,btoa,
    setTimeout,clearTimeout,CustomEvent,Event,addEventListener(){},dispatchEvent(){},TACollectionControls:{},
    createImageBitmap:async()=>({width:1,height:1,close(){}}),
    TAUI:{state,flush:async()=>true,safeName:name=>name,commitLibrary:save,assetById:id=>app.TAStore.byId(state.lib.assets,id)},
    TALibraryDB:{database:()=>true,worldBinding:async()=>state.link,workBinding:async()=>state.link},
    TAHistory:{commitWorks:save},nijanDesktop:{}});
  for(const name of ['resource-source','prompt-presets','store','png','formats','world-sync','card-sync','folder-import',
    'authoring-preview','work-editor-tools','character-editor','st-bundle','st-sync-merge','st-pack']){
    vm.runInContext(readFileSync(new URL('../js/'+name+'.js',import.meta.url),'utf8'),app,{filename:name+'.js'});
  }
  state.lib=app.TAStore.verify({assets:[{id:0,kind:'avatar',name:'雾港',mime:'image/png',dataUrl:'data:image/png;base64,'+pixel.toString('base64')}],
    stickerPacks:[{id:0,name:'A',stickers:[]},{id:'1',name:'B',stickers:[]}]});
  const read=async()=>structuredClone(disk);
  for(const kind of ['card','world']){
    app.nijanDesktop[kind+'SyncQuickExport']=async(name,extension,bytes)=>{
      const file={name:name+extension,target:kind,hash:await app.TAFileSync.digest(bytes)};
      Object.assign(disk,file,kind==='card'?{bytes}:{document:JSON.parse(new TextDecoder().decode(bytes))});
      return file;
    };
    app.nijanDesktop[kind+'SyncPick']=app.nijanDesktop[kind+'SyncRead']=read;
    app.nijanDesktop[kind+'SyncWrite']=async(target,expected,bytes,operationId)=>{
      assert.equal(target,'card','accepted file-side changes must not rewrite the book');
      assert.equal(expected,disk.hash);
      const hash=await app.TAFileSync.digest(bytes);
      Object.assign(disk,{bytes,hash,receipt:{kind:'write',hash,operationId}});disk.writes++;
      return read();
    };
  }
  function importCard(fields) {
    const cards=Object.fromEntries(editions.map(([key,v])=>[key,{spec:'chara_card_v'+v,spec_version:v+'.0',
      data:{name:'林微',description:'清晨。',...fields(v)}}]));
    const png=app.TAPng.writeCardVariants(pixel,cards);
    const {card}=app.TAFolderImport.parseCard({name:'林微.png'},png);
    return state.lib.characters[0]={...card,id:0,avatarAssetId:'0'};
  }
  return {app,state,disk,importCard,cards:app.TACardSyncSession,worlds:app.TAWorldSyncSession};
}

const lake={id:0,scriptName:'Lake',findRegex:'/cold/g',replaceString:'clear',placement:[2],runOnEdit:false};
test('R05 embedding updates or adds only the selected script in each edition, JSON, pack and quick export',async()=>{
  for(const initial of ['same','missing','distinct']){
    const {app,state,disk,importCard,cards}=session();
    const separate=v=>({id:'other-'+v,scriptName:'雾港'+v,findRegex:'/mist/g',vendor:[v,false]});
    const original=importCard(v=>({extensions:{vendor:{version:v},...(initial==='missing'?{}:{
      regex_scripts:initial==='same'?[lake]:[separate(v),{...lake,id:v===2?'0':0,custom:v}]})}}));
    const before=structuredClone(original);
    state.lib.characters[0]=app.TARegexWorkshop.embedInCard(original,{...lake,id:'new',runOnEdit:true});
    state.lib=app.TAStore.verify(structuredClone(state.lib));
    const card=state.lib.characters[0];
    assert.deepEqual(structuredClone(original),before);
    function verify(extensions,v) {
      const list=extensions.regex_scripts;
      assert.equal(extensions.vendor.version,v);
      assert.equal(list?.length,initial==='distinct'?2:1);
      if(initial==='distinct')assert.deepEqual(structuredClone(list[0]),separate(v));
      const id=initial==='missing'?'new':initial==='distinct' && v===2?'0':0;
      assert.deepEqual(structuredClone(list.at(-1)),{...lake,id,runOnEdit:true,...(initial==='distinct'?{custom:v}:{})});
    }
    verify(card.stMetadata.extensions,3);verify(card.stMetadata.pngAlternate.extensions,2);
    verify(app.TAFormats.characterToCard(card).data.extensions,3);
    const png=await app.TACharacterEditor.makeCardPng(card);
    const pack=app.TAStPack.create({files:[{path:'characters/林微.png',bytes:png}]});
    await cards.quickExport('0');
    for(const bytes of [png,app.TAStPack.bytes(pack.character),disk.bytes]){
      const variants=app.TAPng.cardVariants(bytes);
      for(const [key,v] of editions)verify(variants[key].data.extensions,v);
    }
    const clean=await cards.prepare(await cards.inspect(0));
    assert.equal(clean.rows.length,0);
    assert.equal(await cards.apply(clean,{}),'sync.matched');
    assert.equal(disk.writes,0);
  }
});

test('R05 a malformed alternate script list rejects the entire edit without touching the primary',()=>{
  const {app,importCard}=session();
  const card=importCard(v=>({extensions:{regex_scripts:v===2?{opaque:true}:[lake]}})),before=structuredClone(card);
  assert.throws(()=>app.TARegexWorkshop.embedInCard(card,{...lake,id:'0',runOnEdit:true}),/卡内正则列表格式异常/);
  assert.deepEqual(structuredClone(card),before);
});

test('R06 choosing the file updates the pack ID or clears it, then a default review has zero changes and writes',async()=>{
  for(const [oldId,oldName,name,expected] of [['0','A','B','1'],[1,'B','A',0],[0,'A',undefined,null],[0,'A','外港',null]]){
    const {app,state,disk,worlds}=session(),book=()=>state.lib.worldBooks[0];
    state.lib.worldBooks=[{id:0,name:'雾港',entries:[],stickerPackId:oldId,stOriginalData:name===undefined,
      ...(oldId==='0'?{}:{stBookFields:{stickerPack:oldName,vendor:42}})}];
    await worlds.quickExport('0');
    assert.equal(disk.document.stickerPack,oldName);
    if(name===undefined)delete disk.document.stickerPack;else disk.document.stickerPack=name;
    disk.hash=await app.TAFileSync.jsonHash(disk.document);
    const view=await worlds.inspect(0),[row]=view.plan.rows;
    assert.deepEqual(Array.from(view.plan.rows,r=>[r.field,r.kind]),[['stickerPack','disk']]);
    assert.equal(app.TAWorldSync.resolve(view.plan,{[row.key]:'local'}).book.stickerPackId,oldId);
    assert.equal(await worlds.apply(view,{[row.key]:'disk'}),'sync.matched');
    assert.equal(book().stickerPackId,expected);
    assert.equal(book().stBookFields.stickerPack,name);
    if(oldId!=='0')assert.equal(book().stBookFields.vendor,42);
    assert.equal(state.link.stickerPackId,app.TAStore.idKey(expected) ?? null);
    assert.equal(state.link.base.stickerPack,name);
    const clean=await worlds.inspect('0');
    assert.equal(clean.plan.rows.length,0);
    assert.equal(await worlds.apply(clean,{}),'sync.matched');
    assert.equal(disk.document.stickerPack,name);assert.equal(disk.writes,0);
  }
});

test('R05/R07 existing disagreements in shared scripts, depth notes and greetings still need review',async()=>{
  for(const fields of [v=>({extensions:{regex_scripts:[{...lake,runOnEdit:v===3}]}}),
    v=>({extensions:{depth_prompt:{prompt:String(v)}}}),v=>({group_only_greetings:[String(v)]})]){
    const {importCard,cards,disk}=session();
    importCard(fields);
    await assert.rejects(cards.quickExport('0'),{code:'card.variant'});
    assert.equal(disk.bytes,undefined);
  }
});

test('R07 unchanged third-party data fields survive quick export and sync, new or authored conflicts still require a choice',async()=>{
  const {app,state,disk,importCard,cards}=session();
  const card=importCard(v=>({x_plugin:{value:v,keep:[false,null]},extensions:{x_plugin:{version:v}}}));
  const verify=()=>{
    const variants=app.TAPng.cardVariants(disk.bytes);
    for(const [key,v] of editions){
      assert.deepEqual(structuredClone(variants[key].data.x_plugin),{value:v,keep:[false,null]});
      assert.equal(variants[key].data.extensions.x_plugin.version,v);
      assert.equal(variants[key].data.description,card.description);
    }
  };
  await cards.quickExport(0);verify();
  assert.equal((await cards.prepare(await cards.inspect('0'))).rows.length,0);
  card.description='薄暮。';
  const changed=await cards.prepare(await cards.inspect(0));
  assert.deepEqual(Array.from(changed.rows,r=>r.field),['description']);
  assert.equal(await cards.apply(changed,{}),'card.written');verify();
  assert.equal(await cards.dirty(state.link,state.lib.characters[0]),false);
  const installed=disk.bytes;
  for(const edit of [data=>data.x_plugin.value=4,data=>data.description='夜晚。',data=>data.extensions.x_plugin.version=5]){
    const variants=app.TAPng.cardVariants(installed);edit(variants.chara.data);
    disk.bytes=app.TAPng.writeCardVariants(pixel,variants);disk.hash=await app.TAFileSync.digest(disk.bytes);
    const view=await cards.inspect('0');
    assert.equal(view.decoded.needsVariant,true);
    await assert.rejects(cards.prepare(view),{code:'card.variant'});
  }
});
