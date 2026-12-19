import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const sources=['i18n','ui-phrases','locales-ru-ko-th','ui','store','history','writing-references','sections']
  .map(name=>new vm.Script(readFileSync(new URL('../js/'+name+'.js',import.meta.url),'utf8'),{filename:name+'.js'}));
const all='[data-save-all-section-presets]',single=key=>'[data-save-section-preset="'+key+'"]';
const languages=['zh','en','ja','ru','ko','th'];
// Bind the real section handlers, preset validator and history transaction.
// Only the mounted controls and the final persistence boundary are stand-ins.
function workshop(lang='zh'){
  const nodes=new Map(),notices=[],writes=[];
  const element=()=>({dataset:{},value:'',addEventListener(){},append(){},replaceChildren(){},focus(){document.activeElement=this;}});
  const document={createElement:element,createTextNode:String,querySelectorAll:()=>[],
    documentElement:{dataset:{},style:{setProperty(){}}}};
  const app=vm.createContext({structuredClone,TextEncoder,document,addEventListener(){},
    localStorage:{getItem:()=>JSON.stringify({lang}),setItem(){}}});
  for(const source of sources)source.runInContext(app);
  const {TAUI:ui,TAStore:store}=app;
  const find=selector=>{
    if(!stage.innerHTML.includes(selector.slice(1,-1)))return null;
    if(!nodes.has(selector))nodes.set(selector,element());
    return nodes.get(selector);
  };
  const stage={querySelector:find,querySelectorAll(selector){
    if(!['[data-sec]','[data-live]','[data-custom]'].includes(selector))return [];
    const field=selector.slice(6,-1);
    return Object.keys(ui.state.lib.sections).flatMap(key=>{
      const el=find('[data-'+field+'="'+key+'"]');
      if(!el)return [];
      el.dataset[field]=key;return [el];
    });
  }};
  ui.state.lib=store.emptyLibrary();ui.state.route='sections';
  ui.markDirty=()=>{};
  ui.toast=(value,options)=>notices.push({value,kind:options?.kind});
  ui.commitLibrary=async next=>{writes.push(next);ui.state.lib=next;};
  ui.renderStage=()=>{nodes.clear();stage.scrollTop=0;app.TASections.render(stage);};
  return {app,ui,stage,find,render:ui.renderStage,click:selector=>find(selector).onclick(),
    sections:ui.state.lib.sections,presets:()=>ui.state.lib.authoringPresets,notice:()=>notices.at(-1),writes};
}

test('each card and the toolbar expose translated actions, preserve author text and open the library from the button',()=>{
  const {app,stage,find,click,render,writes}=workshop();
  let opened;
  app.TAAuthoringPresetsPanel.open=options=>{opened=options.opener;};
  const labels=new Set(),catalog=app.TAI18n.catalog().templates;
  for(const lang of languages){
    app.TAI18n.save({lang});render();
    const caption=app.TAI18n.t('sections.saveAllPresets');
    labels.add(caption);
    assert.ok(stage.innerHTML.includes(caption));
    assert.equal(stage.innerHTML.match(/data-save-section-preset="/g).length,7);
    assert.match(stage.innerHTML,/data-live="style" data-no-translate/);
    assert.match(stage.innerHTML,/data-custom="style" data-no-translate/);
    for(const key of ['savePreset','saveAllPresets','openPresets','emptyPreset','noEnabled','emptyEnabled',
      'presetExists','allExist','presetSaved','presetsSaved']){
      const text=catalog['sections.'+key][lang];
      assert.ok(text.trim(),lang+' '+key);
      assert.deepEqual((text.match(/\{[^{}]+\}/g)||[]).sort(),key==='presetsSaved'?['{saved}','{skipped}']:[]);
    }
    click('[data-open-section-presets]');assert.equal(opened,find('[data-open-section-presets]'));
  }
  assert.equal(labels.size,6);assert.equal(writes.length,0);
});

test('single saves retain exact custom text, prefer it to text, and keep earlier versions as independent presets',async()=>{
  const {app,sections,render,find,click,notice,presets,writes,stage}=workshop();
  const original='  雾港 <灯塔> $&\r\n  风停了。  ';
  Object.assign(sections.style,{text:'后备正文',custom:original});
  render();stage.scrollTop=184;assert.ok(stage.innerHTML.includes('&lt;灯塔&gt;'));
  await click(single('style'));
  assert.equal(notice().value,'已保存到预设库。');
  assert.equal(presets()[0].content,original);
  assert.equal(sections.style.on,false);
  assert.equal(stage.scrollTop,184);assert.equal(app.document.activeElement,find(single('style')));
  const editor=find('[data-live="style"]');
  editor.focus();editor.value=original.trim();editor.oninput();
  assert.equal(sections.style.custom,original.trim(),'the very next edit must reach the current library');
  await click(single('style'));
  assert.equal(notice().value,'预设库中已有相同内容。');assert.equal(writes.length,1);
  sections.style.custom=' \t ';render();await click(single('style'));
  const [newer,earlier]=presets();
  assert.equal(newer.content,'后备正文');assert.equal(earlier.content,original);
  assert.ok(!app.TAStore.sameId(newer.id,earlier.id));assert.notEqual(newer.name,earlier.name);
  assert.ok(presets().every(app.TAAuthoringPresets.valid));
});

test('all seven mappings are saved atomically using the shown manuscript and the native localized world triggers',async()=>{
  const {app,sections,render,find,click,presets,notice,writes}=workshop('en');
  for(const group of Object.values(sections))Object.assign(group,{on:true,templateLanguage:'zh'});
  sections.safe.word='  雾灯  ';sections.nsfw.preset='after';
  const before=structuredClone(sections);
  render();
  const text=Object.fromEntries(Object.keys(sections).map(key=>[key,find('[data-live="'+key+'"]').value]));
  await click(all);
  assert.equal(writes.length,1,notice().value);assert.equal(presets().length,7);
  assert.equal(notice().value,app.TAI18n.t('sections.presetsSaved',{saved:7,skipped:0}));
  assert.deepEqual(structuredClone(sections),before);
  assert.ok(presets().every(app.TAAuthoringPresets.valid));
  const row=key=>presets().find(preset=>preset.content===text[key]);
  for(const key of ['style','pov','format','r18']){
    const {category,targetKind,targetField}=row(key);
    assert.deepEqual([category,targetKind,targetField],[key==='r18'?'narrative_law':'style_guide','character_field','system_prompt']);
  }
  for(const [key,keys,position,order] of [['bond',['称呼','你'],'before_char',20],['safe',['雾灯'],'before_char',1],
    ['nsfw',['事后','毯子','水'],'after_char',30]]){
    const {category,targetKind,entryMeta:meta}=row(key);
    assert.deepEqual([category,targetKind],[key==='safe'?'world_axiom':'narrative_law','world_entry']);
    assert.deepEqual([meta.constant,[...meta.keys],meta.position,meta.order],[key==='safe',keys,position,order]);
  }
  render();await click(all);
  assert.equal(notice().value,app.TAI18n.t('sections.allExist'));assert.equal(writes.length,1);
});

test('batch ignores disabled and blank sections, deduplicates same destinations, and preserves zero IDs',async()=>{
  const {app,sections,render,click,find,notice,presets,writes}=workshop();
  const existing={...app.TAAuthoringPresets.fresh(),id:0,name:'雾港',content:'  旧稿\n',sourceNames:[],
    targetKind:'character_field',targetField:'description',category:'other'};
  presets().push(existing);
  for(const [key,content] of Object.entries({style:'旧稿',bond:'旧稿',format:'新稿',pov:' 新稿 ',safe:'清除'})){
    Object.assign(sections[key],{on:true,text:content});
  }
  sections.r18.custom='未启用';
  render();
  const field=find('[data-live="safe"]');app.document.activeElement=field;field.value=' ';field.oninput();
  await click(all);
  assert.equal(notice().value,'已保存 2 条（跳过 2 条已有内容）');
  assert.equal(writes.length,1);assert.equal(presets().length,3);
  assert.equal(app.TAStore.byId(presets(),'0'),existing);
  assert.ok(presets().some(row=>row.content==='旧稿' && row.targetKind==='world_entry'));
  assert.ok(presets().some(row=>row.content.trim()==='新稿' && row.targetKind==='character_field'));
});

test('empty controls do not write, failed writes can be retried, and repeated clicks submit once',async()=>{
  const {app,ui,sections,render,find,click,notice,writes}=workshop();
  render();await click(all);assert.equal(notice().value,'请先启用要保存的段落。');
  sections.style.on=true;render();
  const field=find('[data-live="style"]');app.document.activeElement=field;field.value='';field.oninput();
  await click(single('style'));assert.equal(notice().value,'请先填写段落正文。');
  await click(all);assert.equal(notice().value,'已启用的段落没有正文。');assert.equal(writes.length,0);
  field.value='灯亮了。';field.oninput();
  const commit=ui.commitLibrary;
  ui.commitLibrary=async()=>{throw Error('资料库已变化，请重新打开。');};
  await click(single('style'));assert.equal(notice().kind,'error');assert.equal(writes.length,0);
  ui.commitLibrary=commit;
  await Promise.all([click(single('style')),click(all)]);
  assert.equal(writes.length,1);assert.equal(writes[0].authoringPresets[0].content,'灯亮了。');
});
