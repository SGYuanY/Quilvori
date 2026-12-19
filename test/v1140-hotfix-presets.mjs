import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const scripts=['i18n','ui-phrases','ui','prompt-presets','formats','story-rules','context-tools',
  'store','history','writing-references','sections'].map(name=>new vm.Script(
    readFileSync(new URL('../js/'+name+'.js',import.meta.url),'utf8'),{filename:name+'.js'}));
const single='[data-save-section-preset="style"]',batch='[data-save-all-section-presets]';

// Use the actual section handlers, dialog, history and importers. Only the
// mounted controls and the IndexedDB commit boundary are replaced.
function fixture(){
  const elements=new Map(),history=[],writes=[],notices=[];
  let dialog;
  const element=()=>({dataset:{},value:'',children:[],classList:{toggle(){}},
    setAttribute(k,v){this[k]=v;},removeAttribute(k){delete this[k];},
    append(...items){this.children.push(...items);},replaceChildren(...items){this.children=items;},
    showModal(){this.open=true;dialog=this;},close(){this.open=false;this.onclose();},
    add(){},focus(){},remove(){},scrollIntoView(){},addEventListener(){}});
  const document={body:element(),documentElement:{dataset:{},style:{setProperty(){}}},
    createElement:element,createTextNode:String,querySelectorAll:()=>[]};
  const app=vm.createContext({structuredClone,TextEncoder,TextDecoder,crypto:webcrypto,document,AbortController,
    Option:class {},addEventListener(){},localStorage:{getItem:()=>JSON.stringify({lang:'zh'}),setItem(){}},
    NIJANAI:{CARD_FIELDS:{system_prompt:'系统提示词'}},TAProfilePicker:{create:element},TAWorkLocks:{locked:()=>false},
    TAWorkRelations:{duplicateNames:()=>new Set()},TAWorkPage:{itemLabel:row=>row.name},
    TALibraryDB:{identity:()=>0,database:()=>({})}});
  for(const script of scripts)script.runInContext(app);
  const ui=app.TAUI,lib=()=>ui.state.lib;
  ui.state.lib=app.TAStore.emptyLibrary();ui.state.route='sections';
  lib().characters.push({id:0,name:'林微',system_prompt:'旧底稿'});
  const stage={querySelector(q){
    if(!elements.has(q))elements.set(q,element());
    return elements.get(q);
  },querySelectorAll(q){
    return q==='[data-sec]'?['style','pov'].map(sec=>({dataset:{sec}})):[];
  }};
  ui.renderStage=()=>{elements.clear();app.TASections.render(stage);};
  ui.toast=(value,options)=>notices.push({value,kind:options?.kind});
  ui.commitLibrary=async(next,versions)=>{history.push(...versions);writes.push(next);ui.state.lib=next;};
  const control=(key,value='')=>{
    const find=node=>node?.['data-preset-'+key]===value?node:node?.children?.map(find).find(Boolean);
    const found=find(dialog);
    assert.ok(found,'Missing preset control '+key+' '+value);
    return found;
  };
  const inspect=file=>app.TAAuthoringPresets.inspectImport(JSON.stringify(file),'雾港.json',lib().authoringPresets);
  return {app,ui,lib,history,writes,notices,inspect,control,stage,click:q=>stage.querySelector(q).onclick()};
}

for(const action of [single,batch])test('R01 undo targets the last successful section save '+action,async()=>{
  const {ui,lib,history,writes,notices,control,stage,click}=fixture();
  const render=text=>{Object.assign(lib().sections.style,{on:true,text});ui.renderStage();};
  const open=()=>click('[data-open-section-presets]');
  render('初稿 A');await click(single);open();
  control('apply',lib().authoringPresets[0].id).onclick();
  control('card').value='0';control('card').onchange();
  await control('preview').onclick();await control('commit').onclick();
  control('close').onclick();
  assert.equal(lib().characters[0].system_prompt,'旧底稿\n\n初稿 A');
  assert.equal(history.length,1);
  const before=structuredClone({cards:lib().characters,history,rows:lib().authoringPresets});
  if(action===batch)Object.assign(lib().sections.pov,{on:true,text:'新稿 C'});
  render('新稿 B');await click(action);
  assert.deepEqual(Array.from(lib().authoringPresets,row=>row.content),
    action===batch?['新稿 B','新稿 C','初稿 A']:['新稿 B','初稿 A']);
  await click(action); // duplicate
  stage.querySelector('[data-live="style"]').value=' ';await click(single);
  const commit=ui.commitLibrary;
  ui.commitLibrary=async()=>{throw Error('保存失败');};
  render('未保存的草稿');await click(action);ui.commitLibrary=commit;
  assert.equal(notices.at(-1).kind,'error');assert.equal(writes.length,3);
  open();await control('undo').onclick();
  assert.deepEqual(structuredClone({cards:lib().characters,history,rows:lib().authoringPresets}),before);
  assert.equal(writes.length,4);
});

test('R02 reject probability and story gates before importing independent and embedded world books',()=>{
  const {app,inspect,writes,lib}=fixture();
  const story={quilvori_story:{version:1,id:'bridge-pass',speaker:'值守员',reveal:'清点票根',alternative:'交班'},
    quilvori_story_enabled:true};
  const base={comment:'夜班',content:'今晚第三座桥开放。',constant:true};
  for(const embedded of [false,true]){
    const file=(fields,disabled=false)=>embedded?
      {data:{character_book:{entries:[{id:'0',...base,enabled:!disabled,extensions:fields}]}}}:
      {entries:{0:{uid:0,...base,disable:disabled,...(disabled?{extensions:fields}:fields)}}};
    for(const [fields,disabled,reason] of [[{useProbability:true,probability:0},false,'触发概率'],[story,true,'剧情触发条件']]){
      const input=file(fields,disabled),book=app.TAFormats.worldInfoToBook(input);
      assert.equal(app.TAContext.simulate(book,'海边').selected.length,0);
      assert.throws(()=>inspect(input),new RegExp('第 1 条.*'+reason+'.*取消'));
    }
    for(const probability of ['0',25,99.9])assert.throws(()=>inspect(file({probability})),/触发概率/);
    for(const settings of [{useProbability:false,probability:0},{useProbability:true,probability:100}]){
      const row=inspect(file(settings)).presets[0];
      assert.equal(row.entryMeta.enabled,true);assert.equal(row.content,base.content);
    }
  }
  for(const gate of [{storyRule:story.quilvori_story},{extensions:{quilvori_story_enabled:true}},
    {stExtensions:story},{stSettings:{useProbability:true,probability:0}}]){
    assert.throws(()=>inspect({entries:[base,{...base,...gate}]}),/第 2 条.*取消/);
  }
  assert.throws(()=>inspect({entries:{0:base},originalData:{entries:[{id:0,...base,extensions:story}]}}),/剧情触发条件/);
  const mixed={entries:{0:{...base,useProbability:true,extensions:{useProbability:false,probability:0}}}};
  assert.equal(app.TAContext.simulate(app.TAFormats.worldInfoToBook(mixed),'海边').selected.length,0);
  assert.throws(()=>inspect(mixed),/触发概率/);
  for(const settings of [{useProbability:true,probability:0},story]){
    const messages=new Set();
    for(const lang of ['zh','en','ja','ru','ko','th']){
      app.TAI18n.save({lang});
      assert.throws(()=>inspect({entries:[{...base,extensions:settings}]}),error=>{
        messages.add(error.message);
        return error.message.includes('1') && !error.message.includes('{');
      });
    }
    assert.equal(messages.size,6);
  }
  assert.equal(writes.length,0);assert.equal(lib().authoringPresets.length,0);
});

test('R08 discard empty separators in the names editor but report explicit duplicates',async()=>{
  const {app,control,lib,writes}=fixture();
  app.TAAuthoringPresetsPanel.open();
  const save=async text=>{
    control('new').onclick();control('name').value='风铃';control('content').value='森林有风。';
    const names=control('source-names');
    assert.equal(names.dataset.noTranslate,'');names.value=text;
    await control('save').onclick();
  };
  for(const [text,expected] of [['星河\n',['星河']],['星河\n\n北岸',['星河','北岸']],
    [' 星河，\n北岸, 微风、 ',['星河','北岸','微风']],['星河,北岸,',['星河','北岸']]]){
    await save(text);
    assert.ok(lib().authoringPresets.length,control('status').textContent);
    assert.deepEqual(Array.from(lib().authoringPresets[0].sourceNames),expected);
  }
  await save('林微\n林微');
  assert.equal(control('status').textContent,'原角色名或昵称重复，请删除重复项。');
  assert.equal(writes.length,4);assert.equal(lib().authoringPresets.length,4);
});

test('R09 world-book diagnostics keep original positions across blank entries and display order',()=>{
  const {inspect,writes}=fixture();
  const entries=[{content:''},{content:'正常'},{content:'提示',selectiveLogic:4}];
  assert.throws(()=>inspect({entries}),/第 3 条.*世界书触发设置/);
  assert.throws(()=>inspect({entries:[entries[0],entries[2]]}),/第 2 条.*世界书触发设置/);
  assert.throws(()=>inspect({entries:[...entries.slice(0,2),{content:'提示',depth:'未知'}]}),/第 3 条/);
  assert.throws(()=>inspect({entries:{0:{content:'正常'}},originalData:{
    entries:[...entries.slice(0,2),{content:'提示',enabled:'未知'}]}}),/第 3 条.*世界书触发设置/);
  assert.throws(()=>inspect({entries:{0:entries[0],1:entries[1],2:{...entries[2],displayIndex:0}}}),/第 3 条/);
  assert.throws(()=>inspect({character_book:{entries:[entries[0],entries[1],{...entries[2],
    extensions:{display_index:'0'}}]}}),/第 3 条/);
  assert.equal(writes.length,0);
});

test('R09 map diagnostics follow the literal UID order without changing native ordering or author text',()=>{
  const {app,writes}=fixture();
  const inspect=text=>app.TAAuthoringPresets.inspectImport(text,'雾港.json');
  const content='保留 "1": {"entries":{"9":{}}} 和 \\"9":0。\r\n第二行。';
  const good=JSON.stringify({content,extensions:{entries:{1:{},9:{}}}});
  const bad='{"content":"错误","selectiveLogic":4}';
  const file=body=>'{"entries":{'+body+'}}';
  assert.throws(()=>inspect(file('"9":'+good+',"1":'+bad)),/第 2 条.*世界书触发设置/);
  assert.throws(()=>inspect(file('"9":'+bad+',"1":'+good)),/第 1 条.*世界书触发设置/);
  const nested=file('"01":'+good+',"0":'+good+',"\\u0031":'+bad);
  const outer='{"entries":{"1":{},"9":{}},"character":{"data":{"entries":{},"character_book":'+nested+'}}}';
  assert.throws(()=>inspect('\uFEFF'+outer),/第 3 条.*世界书触发设置/);
  assert.throws(()=>inspect(file('"9":'+good+',"1":{"content":"门控","probability":0}')),/第 2 条.*触发概率/);
  assert.throws(()=>inspect(file('"9":'+good+',"1":{"content":"深度","depth":"未知"}')),/第 2 条/);
  assert.throws(()=>inspect(file('"9":'+good+',"1":{"content":"提示","\\u005f_proto__":{}}')),{code:'preset.unsafe'});
  const rows=inspect(file('"9":'+good+',"\\u0031":{"content":"航标"}')).presets;
  assert.deepEqual(Array.from(rows,p=>p.content),['航标',content]);
  assert.equal(writes.length,0);
});

test('R09 prompt diagnostics keep original positions across markers, empty blocks and prompt_order',()=>{
  const {inspect,writes}=fixture();
  for(const field of ['prompts','blocks']){
    const rows=[{identifier:'history',marker:true},{identifier:0,content:'正常'},{identifier:'bad',content:'无效\0正文'}];
    const order=[{character_id:100001,order:[{identifier:'bad'},{identifier:'0'}]}];
    for(const prompt_order of [undefined,order])assert.throws(()=>inspect({[field]:rows,prompt_order}),/第 3 条.*正文/);
    assert.throws(()=>inspect({[field]:[null,{content:' '},{content:'无效\0正文'}]}),/第 3 条/);
    assert.throws(()=>inspect({[field]:[rows[0],rows[1],{content:{}}]}),/第 3 条.*\[2\]\.content/);
    rows[2].content='先显示';
    assert.deepEqual(Array.from(inspect({[field]:rows,prompt_order:order}).presets,p=>[p.name,p.content]),
      [['bad','先显示'],['0','正常']]);
  }
  assert.equal(writes.length,0);
});
