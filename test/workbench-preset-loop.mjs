import assert from 'node:assert/strict';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';

const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
const load=(app,...files)=>files.forEach(path=>vm.runInContext(read(path),app,{filename:path}));
function node(){
  return {children:[],dataset:{},classList:{toggle(){}},isConnected:true,
    append(...children){this.children.push(...children);},replaceChildren(...children){this.children=children;},
    setAttribute(name,value){this[name]=value;}};
}
function setup(){
  const data=new Map(),catalog={};
  const app=vm.createContext({structuredClone,crypto:webcrypto,Date,TextEncoder,TextDecoder,URL,clearTimeout,setTimeout,
    document:{createElement:node,querySelector:()=>null},addEventListener(){},TALibraryDB:{identity:()=>1},
    sessionStorage:{getItem:key=>data.get(key),setItem:(key,value)=>data.set(key,value),removeItem:key=>data.delete(key)},
    localStorage:{getItem:()=>null},TAI18n:{prefs:{lang:'zh'},apply(){},add(phrases,templates){
      for(const [key,row] of Object.entries(phrases))catalog[key]={zh:key,...row};
      Object.assign(catalog,templates);
    },t:(key,_,lang='zh')=>catalog[key]?.[lang] ?? key}});
  load(app,'js/chat-presets.js','js/formats.js','js/store.js','js/ui.js','src/authoring/chat-preset-phrases.js',
    'js/authoring-phrases.js','js/sections.js','src/authoring/chat-preset-panel.js');
  app.TAUI.state.lib=app.TAStore.emptyLibrary();
  return {app,catalog,ui:app.TAUI,lib:app.TAUI.state.lib,S:app.TAStore,cp:app.TAChatPresetPanel};
}

test('native demo needs no codec to construct and passes full validation with all eight markers',()=>{
  const standalone=vm.createContext({structuredClone,crypto:webcrypto,Date});
  load(standalone,'js/store.js');
  const {app,S}=setup(),lib=S.verify(standalone.TAStore.demoLibrary());
  assert.equal(lib.promptPresets.length,0);assert.equal(lib.chatPresets.length,1);
  const [doc]=lib.chatPresets;
  assert.equal(doc.name,'听雨楼叙事');assert.ok(app.TAChatPresets.valid(doc));
  assert.equal(doc.prompts.filter(app.TAChatPresetStitch.isMarker).length,8);
  assert.equal(doc.prompt_order[0].character_id,100001);
  assert.equal(doc.prompt_order[0].order.length,12);
  assert.equal(S.byId(lib.characters,doc.meta.linkedWorks.characterIds[0]).id,'ch_shen');
  assert.equal(S.byId(lib.worldBooks,doc.meta.linkedWorks.worldBookIds[0]).id,'book_tingyu');
  assert.equal(app.TAChatPresets.exportNativePreset(doc).meta,undefined);
});

test('navigation keeps the 21 routes, localizes hidden sections and shows them only on demand',()=>{
  const {app,ui,lib,catalog}=setup();
  const settings=read('src/shell/settings.js');
  assert.match(settings,/const primary = \['home', 'resources', 'studio', 'characters', 'personas', 'lore', 'prompts', 'themes'\]/);
  assert.match(settings,/const writing = \['graph', 'check'\]/);
  assert.equal(ui.ROUTES.length,21);
  const page=ui.ROUTES.find(r=>r.id==='prompts');
  assert.equal(page.englishTitle,'Chat Presets');
  assert.deepEqual(Object.values(catalog[page.label]),['对话预设','Chat Presets','会話プリセット','Пресеты чата','대화 프리셋','พรีเซ็ตแชต']);
  const sections=node(),caption=node();
  sections.dataset.nav='sections';sections.hasAttribute=()=>false;sections.querySelector=()=>caption;
  Object.assign(app.document,{body:node(),getElementById:node,querySelectorAll:()=>[sections]});
  Object.assign(app,{root:app,ROUTES:ui.ROUTES,state:ui.state,esc:String,applyTheme(){},paintFolders(){}});
  load(app,'src/shell/navigation.js');
  Object.assign(app,{mountImageStudio(){},paintTrashBadge(){}});
  ui.state.peopleCollapsed=true;ui.state.route='prompts';
  app.paintChrome();assert.ok(sections.hidden);
  app.TAI18n.prefs.lang='en';app.paintChrome();assert.ok(sections.hidden);assert.equal(caption.lang,'en');
  for(const [key,value] of [['custom','old'],['text','saved'],['on',true]]){
    const old=lib.sections.style[key];lib.sections.style[key]=value;
    app.paintChrome();assert.equal(sections.hidden,false);lib.sections.style[key]=old;
  }
  ui.state.route='sections';app.paintChrome();assert.equal(sections.hidden,false);
  ui.state.route='studio';app.paintChrome();assert.ok(sections.hidden);
});

test('style shortcuts update the actual model guide, respect busy and preserve old text on cancel',async()=>{
  const {app,ui,lib}=setup(),changes=[];
  load(app,'js/model-providers.js','js/model.js');
  const host=node(),style=lib.sections.style,guide=()=>app.NIJANModel.writingGuide().style;
  ui.markDirty=scope=>changes.push(scope);
  Object.assign(style,{text:'hand written\nline two'});
  app.TASections.mountStudioStyleBar(host,false);
  const [toggle,...controls]=host.children,check=toggle.children[0],field=controls.pop();
  assert.equal(guide(),'');assert.equal(field.value,style.text);
  check.checked=true;check.onchange();assert.equal(guide(),style.text);
  ui.ask=async()=>'cancel';await controls[2].onclick();assert.equal(guide(),'hand written\nline two');
  ui.ask=async()=>'apply';await controls[2].onclick();
  assert.equal(style.preset,'talk');assert.equal(guide(),'用对白推进，叙述补动作。');
  field.value='New style';field.oninput();assert.equal(guide(),'New style');
  assert.deepEqual(changes,['sections','sections','sections']);
  app.TASections.mountStudioStyleBar(host,true);
  assert.ok(host.children[0].children[0].disabled && host.children.slice(1).every(control=>control.disabled));
  await host.children[1].onclick();assert.equal(guide(),'New style');
});

test('editing or clearing a style override retires the old handwritten fallback across remounts',()=>{
  for(const text of ['','New style']){
    const {app,ui,lib}=setup(),host=node(),dirty=[];
    load(app,'js/model-providers.js','js/model.js');
    const style=lib.sections.style;
    Object.assign(style,{on:true,preset:'short',text:'Old handwriting',custom:'Temporary'});
    ui.markDirty=key=>dirty.push(key);
    const mount=()=>app.TASections.mountStudioStyleBar(host,false);
    mount();
    const field=host.children.at(-1);
    assert.equal(field.value,'Temporary');assert.equal(style.text,'Old handwriting');
    field.value=text;field.oninput();
    assert.equal(style.text,'');assert.equal(style.custom,text);
    assert.deepEqual(dirty,['sections']);
    mount();
    assert.equal(host.children.at(-1).value,text);
    assert.equal(host.children.find(n=>n.dataset.stylePreset==='short')['aria-pressed'],String(!text));
    assert.equal(app.NIJANModel.writingGuide().style,text || '句子短，叙述具体。');
  }
});

test('fragment controls are translated in six languages and mounted only on request',()=>{
  const {app,catalog}=setup();
  load(app,'src/authoring/authoring-presets-panel.js');
  const host=node();app.TAAuthoringPresetsPanel.mountStudioButton(host,true);
  assert.ok(host.children[0].disabled);assert.equal(host.children[0].dataset.fragmentOpen,'');
  assert.equal(host.children[0].textContent,'写卡片段库');
  let captured=false;
  const save=app.TAAuthoringPresetsPanel.captureButton('description',()=>{captured=true;});
  assert.equal(save.dataset.fragmentSave,'description');assert.equal(captured,false);save.onclick();assert.ok(captured);
  for(const key of ['写卡片段库','新建片段','存为片段','导出全部片段','撤销上次片段操作','关联作品','去改这套预设','配专属预设']){
    for(const lang of ['zh','en','ja','ru','ko','th'])assert.ok(catalog[key][lang]?.trim(),key+' '+lang);
  }
});

test('matching work links, playtest jump and cancellation preserve mixed IDs, scope and ongoing dialogue',async()=>{
  const {app,ui,lib,S,cp}=setup(),doc=S.demoLibrary().chatPresets[0];
  doc.id=0;doc.meta.linkedWorks={characterIds:['0'],worldBookIds:[0]};
  doc.prompt_order.push({...doc.prompt_order[0],character_id:0});
  lib.chatPresets=[doc];lib.characters=[{id:0,name:'Rain',source:{embeddedBookId:0}},{id:'00',name:'Fog'}];
  lib.worldBooks=[{id:'0',name:'Harbor'}];lib.personas=[{id:0,name:'Pilot'}];
  assert.equal(cp.linkedPresetsFor('character',0)[0],doc);
  assert.equal(cp.linkedPresetsFor('book','0')[0],doc);
  assert.equal(cp.linkedPresetsFor('character','00').length,0);
  const host=node(),urls=[];ui.openAddress=url=>urls.push(url);
  cp.mountWorkPresetControl(host,{kind:'character',id:'00'});
  await host.children[0].onclick();cp.openPreset('0',{assistant:'prescribe',sample:'never put this on the URL'});
  assert.deepEqual(urls,['prompts.html','prompts.html']);
  load(app,'js/playtest.js');
  app.NIJANModel={capabilities:()=>({})};
  const key='quilvori-playtest.v1',get=()=>JSON.parse(app.sessionStorage.getItem(key));
  const panel=app.TAPlaytestPanel;
  await panel.applyJump({kind:'character',id:'0',bookId:0,personaId:'0',presetKind:'native',presetId:'0',scopeId:'0'});
  const state=get(),s=state.session;
  assert.deepEqual([s.cardId,s.bookId,s.personaId,s.presetKind,s.presetId,s.scopeId],[0,'0',0,'native',0,0]);
  panel.reset();state.input='unsent';s.messages.push({role:'user',content:'Keep this conversation'});
  app.sessionStorage.setItem(key,JSON.stringify(state));
  let confirmed=0;ui.ask=async()=>{confirmed++;return 'cancel';};
  await panel.applyJump({kind:'character',id:'00'});assert.equal(confirmed,1);assert.deepEqual(get(),state);
  ui.ask=async()=>'restart';await panel.applyJump({kind:'character',id:'00'});
  assert.equal(get().session.cardId,'00');assert.equal(get().session.bookId,'0');
});

function playtestFixture(){
  const {app,ui,lib,S}=setup(),errors=[],questions=[];
  lib.characters=[{id:0,name:'Rain',embeddedBookId:0},{id:'00',name:'Fog',embeddedBookId:'0'}];
  lib.worldBooks=[{id:0,name:'Harbor'},{id:'00',name:'Station'}];
  lib.personas=[{id:0,name:'Reader'}];
  lib.chatPresets=[{...S.demoLibrary().chatPresets[0],id:0}];
  load(app,'js/playtest.js');
  app.NIJANModel={capabilities:()=>({})};
  ui.toast=message=>errors.push(message);
  ui.ask=async question=>{questions.push(question);return 'cancel';};
  const key='quilvori-playtest.v1';
  return {app,lib,panel:app.TAPlaytestPanel,errors,questions,
    read:()=>JSON.parse(app.sessionStorage.getItem(key)),write:value=>app.sessionStorage.setItem(key,JSON.stringify(value))};
}

test('a live book can replace the current book after the trial character was deleted',async()=>{
  const {lib,panel,read,questions,errors}=playtestFixture();
  await panel.applyJump({kind:'character',id:'0'});
  assert.equal(read().session.cardId,0);assert.equal(read().session.bookId,0);
  lib.characters.shift();
  await panel.applyJump({kind:'book',id:'00'});
  assert.deepEqual(errors,[]);assert.deepEqual(questions,[]);
  const {cardId,bookId,manualBook}=read().session;
  assert.deepEqual([cardId,bookId,manualBook],[null,'00',true]);
});

test('a cold book jump restores the saved character, conversation and unsent text before deciding to restart',async()=>{
  const {app,lib,panel,read,write,questions,errors}=playtestFixture();
  const session=app.TAPlaytest.createSession({bookId:0},lib.characters[1]);
  session.messages.push({role:'user',content:'Keep this question'});
  write({session,input:'unfinished'});
  await panel.applyJump({kind:'book',id:'00'});
  assert.deepEqual(errors,[]);assert.deepEqual(questions,[]);
  const saved=read();
  assert.deepEqual([saved.session.cardId,saved.session.bookId,saved.input],['00','00','unfinished']);
  assert.deepEqual(saved.session.messages,structuredClone(session.messages));
});

test('explicit stale card, book, persona, native preset and scope jumps cannot change the session',async()=>{
  const {app,panel,read,questions,errors}=playtestFixture();
  await panel.applyJump({kind:'character',id:'00',bookId:0,personaId:'0',presetKind:'native',presetId:'0',scopeId:'100001'});
  const saved=read();
  for(const work of [{kind:'character',id:1},{kind:'book',id:1},{kind:'persona',id:1},
    {cardId:1,bookId:'00'},{bookId:1},{personaId:1},{presetKind:'native',presetId:'00'},
    {presetKind:'native',presetId:0,scopeId:'00'}]){
    await panel.applyJump(work);
    assert.deepEqual(errors.splice(0),[app.TAUI.t('playtest.stale')]);assert.deepEqual(read(),saved);
  }
  assert.deepEqual(questions,[]);
});
