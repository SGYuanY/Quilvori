import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {test} from 'node:test';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const {regex,preset,presetRegex} = require('../js/st-sync-merge');
require('../js/formats');

const states = result => result.items.map(item => item.state);
const ids = rows => rows.map(item => item.identifier);
const script = (id,scriptName,findRegex) => TAFormats.regexToExport([{id,scriptName,findRegex,placement:[2]}])[0];
const block = (id,content) => ({id,content,name:'B '+id,kind:'system',role:'system',enabled:true});
const source = (...blocks) => ({id:0,name:'Writing',blocks});
const native = identifiers => ({
  temperature:0.15,openai_max_context:32000,custom_model:'fixture',other:{enabled:false},
  prompts:identifiers.map(identifier => ({identifier,marker:true,extra:{keep:true}})),
  prompt_order:[{character_id:100001,order:identifiers.map(identifier => ({identifier,enabled:true}))}],
});

test('global scripts match ID first, preserve foreign fields and apply selected rows only', () => {
  const existing = {theme:'night',extension_settings:{future:[0,false],regex:[
    {...script(0,'Old','/old/'),custom:{keep:1}},
    script('other','Shared','/not-mine/'),
    {...script('previous','Format','/x/'),plugin:'keep'},
    script('same','Unchanged','/z/'),
  ]}};
  const original = structuredClone(existing);
  const input = [script('0','Shared','/new/'),script('sec_format_rx','Format','/new/'),
    script('same','Unchanged','/z/'),script('extra','format','/case-sensitive/')];
  const plan = regex(existing,input);
  assert.deepEqual(states(plan),['update','update','unchanged','create']);
  assert.deepEqual(ids(plan.items),['0','sec_format_rx','same','extra']);
  const selected = new Set([plan.items[0].key,plan.items[3].key]);
  const partial = regex(existing,input,selected).data;
  const expected = structuredClone(original);
  Object.assign(expected.extension_settings.regex[0],input[0],{id:'0'});
  expected.extension_settings.regex.push(input[3]);
  assert.deepEqual(partial,expected);
  assert.deepEqual(plan.data.extension_settings.regex[2],{...input[1],id:'previous',plugin:'keep'});
  assert.deepEqual(states(regex(plan.data,input)),Array(4).fill('unchanged'));
  assert.deepEqual(regex(existing,input,new Set()).data,original);
  assert.deepEqual(existing,original);
});

test('uninitialized regex settings are created on demand and malformed targets fail closed', () => {
  const scripts = [script(0,'First','/a/')];
  for (const settings of [{},{extension_settings:null},{extension_settings:{}},{extension_settings:{regex:null}}]) {
    assert.deepEqual(regex(settings,scripts,new Set()).data,settings);
    assert.deepEqual(regex(settings,scripts).data,{extension_settings:{regex:[{...scripts[0],id:'0'}]}});
  }
  for (const settings of [null,[],{extension_settings:false},{extension_settings:{regex:{}}}]) {
    assert.throws(() => regex(settings,scripts),{code:'invalid-settings'});
  }
  for (const row of [{...scripts[0],id:false},{...scripts[0],injected:true},{...scripts[0],placement:[{}]}]) {
    assert.throws(() => regex({},[row]),{code:'invalid-file'});
  }
  const ambiguous = {extension_settings:{regex:[script(1,'First','/a/'),script(2,'First','/b/')]}};
  assert.throws(() => regex(ambiguous,scripts),{code:'duplicate'});
  assert.throws(() => regex({},[...scripts,script('0','Two','/two/')]),{code:'duplicate'});
});

test('native regex copies require explicit name decisions, retain disabled state and report unsupported fields',()=>{
  const settings={extension_settings:{
    regex:[script('00','Shared','one'),{...script(0,'Shared','two'),plugin:true},script('fresh','Shared (2)','three')],
    regex_presets:[{global:[{id:0}],scripts:[0,'00'],scoped:[0]}],preset_allowed_regex:{openai:['Rain']},
  }};
  const original=structuredClone(settings);
  const source={...script('in','Shared','replacement'),disabled:true,vendor:{x:true},stExtras:{feature:'private'}};
  const choice={script:source,key:'extensions.regex_scripts:0'};
  const merge=extra=>presetRegex(settings,[{...choice,...extra}],()=>'fresh');
  const pending=merge({});
  assert.equal(pending.data,settings);
  assert.equal(pending.items[0].state,'unresolved');
  assert.deepEqual(pending.items[0].candidates,[0,1]);
  assert.deepEqual(pending.items[0].dropped,['vendor','stExtras','stExtras.feature']);
  assert.doesNotMatch(JSON.stringify(pending.items),/replacement|private/);
  assert.equal(merge({action:'overwrite',target:2}).items[0].state,'unresolved');
  assert.equal(merge({action:'skip'}).data,settings);
  const renamed=merge({action:'rename'});
  assert.deepEqual(renamed,merge({action:'rename'}));
  assert.deepEqual(renamed.data.extension_settings.regex.at(-1),{...script('fresh-2','Shared (3)','replacement'),disabled:true});
  const ext=merge({action:'overwrite',target:1}).data.extension_settings;
  assert.equal(ext.regex.length,3);
  assert.deepEqual(ext.regex[0],original.extension_settings.regex[0]);
  assert.deepEqual(ext.regex[1],{...script('0','Shared','replacement'),disabled:true,plugin:true});
  assert.deepEqual(ext.regex_presets,[{global:[{id:'0'}],scripts:['0','00'],scoped:[0]}]);
  assert.deepEqual(ext.preset_allowed_regex,{openai:['Rain']});
  const exact=merge({script:script('0','Renamed','changed')});
  assert.equal(exact.items[0].match,1);assert.equal(exact.items[0].conflict,false);
  assert.equal(exact.data.extension_settings.regex[1].id,'0');
  assert.equal(merge({script:script('0','Shared','changed')}).items[0].state,'unresolved');
  const both=[choice,{key:'regex_scripts:0',script:script(4,'Shared','four')}];
  assert.equal(presetRegex({},both,()=>'new').items[1].state,'unresolved');
  assert.throws(()=>presetRegex(settings,both.map(row=>({...row,action:'overwrite',target:0})),()=>'new'),{code:'duplicate'});
  assert.throws(()=>merge({script:{...source,disabled:0}}),{code:'invalid-file'});
  assert.deepEqual(settings,original);
});

test('injection respects the chosen zero scope, marker order, opaque fields and unchecked updates', () => {
  const file = native(['main','worldInfoBefore','chatHistory']);
  const custom = {identifier:'foreign',name:'Do not rewrite',enabled:false,extra:[1,2]};
  file.prompts.push(custom,{identifier:0,name:'Old',content:'before',unknown:3});
  file.prompt_order.unshift({character_id:'0',custom:1,order:[
    {identifier:'main',enabled:true},{identifier:'foreign',enabled:false},
    {identifier:0,enabled:false,unknown:1},{identifier:'chatHistory',enabled:true},{identifier:'late',enabled:true},
  ]});
  const original = structuredClone(file);
  const input = [{...source({...block('local','after'),stIdentifier:'0'},
    {...block(2,'two'),enabled:false},block(3,'three')),stOrderCharacterId:0}];
  const result = preset(file,input,'inject');
  assert.deepEqual(states(result),['update','create','create']);
  assert.deepEqual(ids(result.items),['0','2','3']);
  const {prompts,prompt_order,...other} = result.data;
  assert.deepEqual({...other,prompts:file.prompts,prompt_order:file.prompt_order},file);
  assert.deepEqual(prompts.filter(row => row.marker),original.prompts.slice(0,3));
  assert.deepEqual(prompts.find(row => row.identifier==='foreign'),custom);
  assert.equal(prompts.find(row => row.identifier==='0').unknown,3);
  assert.equal(prompts.find(row => row.identifier==='0').content,'after');
  assert.deepEqual(prompt_order[1],original.prompt_order[1]);
  assert.equal(prompt_order[0].custom,1);
  assert.deepEqual(ids(prompt_order[0].order),['main','foreign','0','2','3','chatHistory','late']);
  assert.deepEqual(prompt_order[0].order[2],{identifier:'0',enabled:true,unknown:1});
  assert.equal(prompt_order[0].order[3].enabled,false);
  const selected = new Set(result.items.slice(1).map(row => row.key));
  const partial = preset(file,input,'inject',selected).data;
  assert.deepEqual(partial.prompts.find(row => row.identifier===0),original.prompts.at(-1));
  assert.deepEqual(partial.prompt_order[0].order[2],original.prompt_order[0].order[2]);
  assert.deepEqual(states(preset(result.data,input,'inject')),['unchanged','unchanged','unchanged']);
  assert.deepEqual(file,original);
});

test('injection falls back to global order, appends without history and creates only selected scopes', () => {
  const input = [{...source(block(0,'zero')),stOrderCharacterId:2},source(block('other','two'))];
  const global = native(['main']);
  const {data} = preset(global,input,'inject');
  assert.equal(data.prompt_order.length,1);
  assert.deepEqual(ids(data.prompt_order[0].order),['main','0','other']);
  const unrelated = native(['main']);
  unrelated.prompt_order[0].character_id = 6;
  const plan = preset(unrelated,input,'inject');
  const partial = preset(unrelated,input,'inject',new Set([plan.items[1].key])).data;
  assert.deepEqual(partial.prompt_order[0],unrelated.prompt_order[0]);
  assert.deepEqual(partial.prompt_order.map(scope => scope.character_id),[6,100001]);
  assert.deepEqual(ids(partial.prompt_order[1].order),['main','other']);
});

test('closed sections only switch off matching blocks and never create missing inactive content', () => {
  const file = native(['main','chatHistory']);
  const old = {identifier:'sec_style',content:'hand-edited',enabled:true,other:{retain:1}};
  file.prompts.push(old);
  file.prompt_order[0].order.push({identifier:'sec_style',enabled:true,place:123});
  const input = [{...source(),disabledIdentifiers:['sec_style','sec_pov']}];
  const plan = preset(file,input,'inject');
  assert.deepEqual(states(plan),['update']);
  assert.deepEqual(plan.data.prompts,[...file.prompts.slice(0,2),{...old,enabled:false}]);
  assert.deepEqual(plan.data.prompt_order[0].order.at(-1),{identifier:'sec_style',enabled:false,place:123});
  assert.deepEqual(states(preset(plan.data,input,'inject')),['unchanged']);
  assert.deepEqual(preset(file,input,'inject',new Set()).data,file);
  assert.deepEqual(preset(null,input,'standalone'),{data:null,items:[]});
});

test('standalone files provide all nine enabled slots and resync without resetting API settings', () => {
  const markers = ['main','worldInfoBefore','personaDescription','charDescription','charPersonality',
    'scenario','worldInfoAfter','dialogueExamples','chatHistory'];
  const first = {...block('local','note'),kind:'author_note',stIdentifier:0,stSettings:{injection_order:72}};
  const second = {...block('two','second'),enabled:false};
  const input = [source(first,second)];
  const result = preset(null,input,'standalone');
  assert.deepEqual(states(result),['create']);
  const file = result.data;
  assert.equal(file.format,undefined);
  assert.equal(file.note,undefined);
  assert.equal(typeof file.temperature,'number');
  assert.ok(file.openai_max_context > file.openai_max_tokens);
  assert.deepEqual(ids(file.prompts.filter(row => row.marker)),markers);
  const expected = [...markers.slice(0,-1),'0','two','chatHistory'];
  assert.deepEqual(ids(file.prompts),expected);
  assert.deepEqual(file.prompt_order,[{character_id:100001,
    order:expected.map(identifier => ({identifier,enabled:identifier!=='two'}))}]);
  assert.equal(file.prompts.at(-3).injection_depth,4);
  assert.equal(file.prompts.at(-3).injection_order,72);
  assert.deepEqual(states(preset(file,input,'standalone')),['unchanged']);
  file.temperature = 0.45;
  file.future = {enabled:true};
  file.prompts.push({identifier:'unrelated',custom:true});
  file.prompt_order.push({character_id:0,order:[]});
  const changes = [source(second,{...first,content:'revised'})];
  const updated = preset(file,changes,'standalone');
  assert.deepEqual(states(updated),['update']);
  assert.equal(updated.data.temperature,0.45);
  assert.deepEqual(updated.data.future,file.future);
  assert.deepEqual(updated.data.prompts.at(-1),file.prompts.at(-1));
  assert.equal(updated.data.prompts.at(-3).content,'revised');
  assert.deepEqual(updated.data.prompt_order[1],file.prompt_order[1]);
  assert.deepEqual(ids(updated.data.prompt_order[0].order).slice(-3),['two','0','chatHistory']);
  assert.deepEqual(preset(file,changes,'standalone',new Set()).data,file);
  assert.deepEqual(states(preset(updated.data,changes,'standalone')),['unchanged']);
});

test('protected slots, ambiguous identifiers and malformed native files cannot be overwritten', () => {
  const file = native(['main','chatHistory','pluginSlot']);
  for (const input of [source(block('main','change')),source(block('chatHistory','change')),
    source(block('pluginSlot','change')),source({id:false}),source({...block(1,'bad'),stSettings:{injection_trigger:1}})]) {
    assert.throws(() => preset(file,[input],'inject'),{code:'invalid-preset'});
  }
  assert.throws(() => preset(file,[source(block(0,'a'),block('0','b'))],'inject'),{code:'duplicate'});
  for (const target of [null,{},[],{prompts:[],prompt_order:{}},{prompts:[],prompt_order:[{character_id:100001,order:false}]}]) {
    assert.throws(() => preset(target,[source()],'inject'),{code:'invalid-preset'});
  }
  const incoming = [source({...block('local','Main instructions'),stIdentifier:'main'})];
  const standalone = preset(null,incoming,'standalone').data;
  assert.equal(standalone.prompts.filter(row => row.identifier==='main').length,1);
  assert.equal(standalone.prompts[0].content,'Main instructions');
  assert.equal(standalone.prompts[0].marker,false);
  assert.equal(standalone.prompts[0].atelier_kind,'system');
  assert.deepEqual(states(preset(standalone,incoming,'standalone')),['unchanged']);
});

test('existing slots survive independent updates and imported main cannot replace a protected marker', () => {
  const file = native(['main','chatHistory']);
  file.prompts[0].content = 'Local main';
  file.prompt_order[0].order[0].enabled = false;
  const existing = structuredClone(file);
  const result = preset(file,[source(block(1,'new'))],'standalone');
  assert.deepEqual(result.data.prompts[0],existing.prompts[0]);
  assert.deepEqual(result.data.prompts.at(-1),existing.prompts[1]);
  assert.deepEqual(result.data.prompt_order[0].order[0],existing.prompt_order[0].order[0]);
  const incoming = [source({...block('a','Author main'),stIdentifier:'main'})];
  assert.throws(() => preset(file,incoming,'standalone'),{code:'invalid-preset'});
  assert.deepEqual(file,existing);
  delete file.prompts[0].marker;
  const legacy = preset(file,[source(block(1,'new'))],'standalone');
  assert.deepEqual(legacy.data.prompts[0],{...existing.prompts[0],marker:false,atelier_kind:'system'});
  assert.equal(file.prompts[0].marker,undefined);
  const authored = preset(null,incoming,'standalone').data;
  incoming[0].blocks[0].content = 'Revised instructions';
  const updated = preset(authored,incoming,'standalone').data;
  assert.equal(updated.prompts[0].content,'Revised instructions');
  assert.equal(updated.prompts[0].marker,false);
  assert.equal(updated.prompts[0].atelier_kind,'system');
});

test('lossless JSON numeric tokens stay scalar and survive unrelated updates and rescans', () => {
  const raw = JSON.rawJSON('9007199254740993');
  const input = [script(0,'Sample','/a/')];
  assert.throws(() => regex({extension_settings:raw},input),{code:'invalid-settings'});
  assert.throws(() => preset(raw,[source(block(1,'new'))],'standalone'),{code:'invalid-preset'});
  const settings = {extension_settings:{regex:[{...input[0],findRegex:'/old/',opaque:raw}]}};
  const updated = regex(settings,input).data;
  assert.match(JSON.stringify(updated),/"opaque":9007199254740993/);
  assert.deepEqual(states(regex(updated,input)),['unchanged']);
  const file = {...native(['main','chatHistory']),external:JSON.rawJSON('1e400')};
  const blocks = [source(block('a','new'))];
  const merged = preset(file,blocks,'standalone').data;
  assert.match(JSON.stringify(merged),/"external":1e400/);
  assert.deepEqual(states(preset(merged,blocks,'standalone')),['unchanged']);
});

test('classic browser scripts produce the same independent preset as the main process', () => {
  const ctx = vm.createContext({});
  for (const file of ['prompt-presets','store','st-sync-merge']) {
    vm.runInContext(readFileSync(new URL('../js/'+file+'.js',import.meta.url),'utf8'),ctx,{filename:file});
  }
  const input = [source(block(0,'Same file'))];
  const browser = ctx.TAStSyncMerge.preset(null,input,'standalone');
  assert.deepEqual(JSON.parse(JSON.stringify(browser)),preset(null,input,'standalone'));
});

test('native regex references survive local ID assignment, a rename and a unique name match',()=>{
  for (const id of [0,'original-id']) {
    const original={...script(id,'Old','/one/'),vendor:{keep:true}};
    const settings={extension_settings:{regex:[original],regex_presets:[{scripts:[id],global:[{id,opaque:true}],scoped:[{id}]}]}};
    const [imported]=TAFormats.regexFromImport(original);
    Object.assign(imported,{id:'local',scriptName:'Renamed',findRegex:'/two/'});
    const [exported]=TAFormats.regexToExport([imported]);
    assert.equal(exported.id,id);
    for (const candidate of [exported,script('unrelated','Old','/two/')]) {
      const result=regex(settings,[candidate]);
      assert.deepEqual(states(result),['update']);
      const {regex:rows,regex_presets:[reference]}=result.data.extension_settings;
      assert.equal(rows.length,1);
      assert.equal(rows[0].id,String(id));
      assert.equal(rows[0].id,reference.scripts[0]);
      assert.deepEqual(reference.global,[{id:String(id),opaque:true}]);
      assert.deepEqual(reference.scoped,[{id}]);
      assert.equal(rows[0].scriptName,candidate.scriptName);
      assert.equal(rows[0].findRegex,'/two/');
      assert.deepEqual(rows[0].vendor,{keep:true});
    }
  }
});

test('an enabled prompt is never silently discarded by a disable alias',()=>{
  for (const mode of ['standalone','inject']) {
    const input={...source({...block('style','Keep me'),stIdentifier:0}),disabledIdentifiers:['0']};
    assert.throws(()=>preset(native(['main']),[input],mode),{code:'duplicate'});
  }
});

test('dragging prompt identifiers as DOM strings preserves every scope and rejects ambiguous orders',()=>{
  const input=[source({...block('local','Edited'),stIdentifier:0})];
  for (const mode of ['standalone','inject']) {
    const file=native(['main','chatHistory']);
    file.prompts.push({identifier:0,content:'Before'});
    file.prompt_order.push({character_id:0,order:[{identifier:0,enabled:false,extra:1}]});
    const result=preset(file,input,mode).data;
    const prompts=new Map(result.prompts.map(row=>[row.identifier,row]));
    for (const scope of result.prompt_order) {
      const moved=scope.order.map(row=>String(row.identifier)).reverse().map(id=>prompts.get(id));
      assert.ok(moved.every(Boolean));
      assert.ok(scope.order.some(row=>row.identifier==='0'));
    }
    assert.deepEqual(result.prompt_order[1].order,[{identifier:'0',enabled:false,extra:1}]);
    assert.deepEqual(file.prompt_order[1].order,[{identifier:0,enabled:false,extra:1}]);
    file.prompt_order[1].order.push({identifier:'0',enabled:true});
    assert.throws(()=>preset(file,input,mode),{code:'duplicate'});
  }
});

const nativeMerge=require('../js/st-sync-merge');
test('ST labels use the native lowercase sprite family, preserving first-seen order and excluding all defaults',()=>{
  const standard='admiration amusement anger annoyance approval caring confusion curiosity desire disappointment disapproval disgust embarrassment excitement fear gratitude grief joy love nervousness optimism pride realization relief remorse sadness surprise neutral'.split(' ');
  assert.deepEqual(nativeMerge.ST_DEFAULT_EXPRESSIONS,standard);
  const files=[...standard.map(name=>name.toUpperCase()+'.png'),'joy-2.png','Love.smile.JPG','Wistful-1.webp',
    'wistful.soft.png','豆豆.gif','quiet_day.avif','豆豆-2.png','É.png','e\u0301.png'];
  assert.deepEqual(nativeMerge.deriveCustomExpressions(files),['wistful','豆豆','quiet_day','é']);
  for (const file of ['joy','/joy.png','bad\\path.jpg','...png','constructor.png','x.svg','f\0.png',null,1]) {
    assert.throws(()=>nativeMerge.deriveCustomExpressions([file]),{code:'invalid-name'});
  }
});

test('one settings pass has independent, stable, selectable rows for scripts, labels, overrides and visible character sets',()=>{
  const current={unrelated:{opaque:1},extension_settings:{
    expressions:{api:3,custom:['Former','former'],fallback_expression:'love',filterAvailable:true,plugin:0},
    expressionOverrides:[{name:'Mara',path:'Keep'},{name:'Mara 1',path:'Old',vendor:1}],
    quickReplyV2:{isEnabled:false,isPopout:true,config:{setList:[{set:'Global',isVisible:false}]},
      characterConfigs:{'Mara.png':{setList:[{set:'Other',isVisible:true}]},
        'Mara 1.png':{opaque:true,setList:[{set:'Manual',isVisible:false},{set:'Choir',isVisible:false,extra:3}]}}},
    regex:[script(0,'Verse','/old/')],regex_presets:[{global:[{id:0}]}],
  }};
  const patch={avatar:'Mara 1.png',regex:[script('0','Verse','/new/')],
    expressionConfig:{customLabels:['Former','joy','JOY','wave','wave','笑'],folderOverride:'Harbor',filterAvailable:false,fallbackExpression:'wave'},
    quickReplyBindings:{enableExtension:true,sets:['Choir','Cast','Cast']}};
  const saved=structuredClone([current,patch]);
  const {items,data}=nativeMerge.settings(current,patch);
  assert.deepEqual(items.map(({kind,state})=>[kind,state]),[
    ['regex','update'],['customLabel','unchanged'],['customLabel','create'],['customLabel','create'],
    ['folderOverride','update'],['fallbackExpression','update'],['filterAvailable','update'],['enableExtension','update'],
    ['quickReplySet','update'],['quickReplySet','create'],
  ]);
  assert.equal(new Set(items.map(row=>row.key)).size,items.length);
  const ext=data.extension_settings;
  assert.deepEqual(ext.expressions,{api:3,custom:['Former','former','wave','笑'],fallback_expression:'wave',filterAvailable:false,plugin:0});
  assert.deepEqual(ext.expressionOverrides,[{name:'Mara',path:'Keep'},{name:'Mara 1',path:'Harbor',vendor:1}]);
  assert.deepEqual(ext.quickReplyV2,{...current.extension_settings.quickReplyV2,isEnabled:true,characterConfigs:{
    'Mara.png':{setList:[{set:'Other',isVisible:true}]},
    'Mara 1.png':{opaque:true,setList:[{set:'Manual',isVisible:false},{set:'Choir',isVisible:true,extra:3},{set:'Cast',isVisible:true}]},
  }});
  assert.equal(ext.regex_presets[0].global[0].id,'0');
  assert.deepEqual(states(nativeMerge.settings(data,patch)),Array(items.length).fill('unchanged'));
  assert.equal(nativeMerge.settings(current,patch,new Set()).data,current);
  const partial=nativeMerge.settings(current,patch,new Set(items.filter(i=>i.name==='wave' && i.kind==='customLabel' || i.name==='Choir').map(i=>i.key)));
  assert.deepEqual(partial.items,items);
  const expected=structuredClone(current);
  expected.extension_settings.expressions.custom.push('wave');
  expected.extension_settings.quickReplyV2.characterConfigs['Mara 1.png'].setList[1].isVisible=true;
  assert.deepEqual(partial.data,expected);
  assert.deepEqual([current,patch],saved);
});

test('a fresh Quick Reply profile retains the native global defaults and never disables a running extension',()=>{
  const patch={avatar:'0.png',sets:['Zero'],enableExtension:false};
  const initial=nativeMerge.quickReplyBindings({},patch).data;
  assert.deepEqual(initial,{extension_settings:{quickReplyV2:{config:{setList:[{set:'Default',isVisible:true}]},
    characterConfigs:{'0.png':{setList:[{set:'Zero',isVisible:true}]}}}}});
  const legacy={quickReplyEnabled:true,selectedPreset:'Custom'};
  const result=nativeMerge.quickReplyBindings({extension_settings:{quickReply:legacy}},patch).data.extension_settings;
  assert.deepEqual(result.quickReply,legacy);
  assert.equal(result.quickReplyV2.config.setList[0].set,'Custom');
  assert.equal(result.quickReplyV2.isEnabled,true);
  assert.equal(nativeMerge.quickReplyBindings({extension_settings:result},patch).data.extension_settings.quickReplyV2.isEnabled,true);
  assert.deepEqual(nativeMerge.expressions({},{customLabels:['neutral']}).data,{});
  assert.deepEqual(nativeMerge.expressions({},{avatar:'0.png',folderOverride:'Mapped'}).data,
    {extension_settings:{expressionOverrides:[{name:'0',path:'Mapped'}]}});
});

test('invalid native trees, ambiguous targets and untrusted settings fields cannot replace local settings',()=>{
  const patch={avatar:'0.png',expressionConfig:{customLabels:['test'],folderOverride:'Target'},quickReplyBindings:{sets:['Set']}};
  for (const extension_settings of [{expressions:false},{expressions:{custom:[false]}},{expressionOverrides:{}},
    {expressionOverrides:[{name:0,path:'Other'}]},{quickReplyV2:{isEnabled:0}},{quickReplyV2:{config:[]}},
    {quickReplyV2:{characterConfigs:[]}}, {quickReplyV2:{characterConfigs:{'0.png':{setList:[{set:0}]}}}},
    {quickReplyV2:JSON.parse('{"characterConfigs":{"__proto__":{}}}')},
  ]) assert.throws(()=>nativeMerge.settings({extension_settings},patch),{code:'invalid-settings'});
  assert.throws(()=>nativeMerge.settings({extension_settings:{expressionOverrides:[{name:'0',path:'One'},{name:'0',path:'Two'}]}},patch),{code:'duplicate'});
  for (const unsafe of [null,[],Object.create({customLabels:['foreign']}),JSON.parse('{"__proto__":{"field":true}}'),
    {api:2},{customLabels:'bad'},{filterAvailable:'true'},{avatar:'Other.png'}]) {
    assert.throws(()=>nativeMerge.settings({},{...patch,expressionConfig:unsafe}),{code:'invalid-file'});
  }
  for (const avatar of ['','0','constructor.png','../0.png','X/Y.png','__proto__.png',1]) {
    assert.throws(()=>nativeMerge.settings({},{...patch,avatar}),{code:'invalid-name'});
  }
  for (const invalid of [[],{[Symbol.toStringTag]:'Set'},null]) {
    assert.throws(()=>nativeMerge.settings({},patch,invalid),{code:'invalid-file'});
  }
  for (const values of [new Array(1),Object.assign(['valid'],{toJSON:()=>['different']}),
    Object.defineProperty(['valid'],0,{get(){throw Error('unexpected getter');}}),
    Object.assign(['valid'],JSON.parse('{"prototype":{}}'))]) {
    assert.throws(()=>nativeMerge.settings({},{expressionConfig:{customLabels:values}}),{code:'invalid-file'});
    assert.throws(()=>nativeMerge.quickReplyBindings({},{avatar:'0.png',sets:values}),{code:'invalid-file'});
  }
  assert.equal(Object.hasOwn(Object.prototype,'field'),false);
});

test('D02 native card overlay follows authored order, preserves nested metadata and rejects ambiguous IDs',()=>{
  const card=entries=>({data:{name:'Rain',character_book:{entries}}});
  const source=card([
    {id:0,content:'Before',extensions:{realmweave_category:'existing',vendor:{author:'local',flag:1}}},
    {uid:'1',content:'Other',extensions:{vendor:{author:'other'}}},
    {id:2,content:'Removed'},
  ]);
  const incoming=card([{id:1,content:''},{uid:'0',content:'Edited',extensions:{vendor:{flag:0}}}]);
  const originals=structuredClone([source,incoming]);
  const result=nativeMerge.mergeCard(source,incoming);
  assert.deepEqual(result.data.character_book.entries,[
    {uid:'1',id:1,content:'',extensions:{vendor:{author:'other'}}},
    {id:0,uid:'0',content:'Edited',extensions:{realmweave_category:'existing',vendor:{author:'local',flag:0}}},
  ]);
  assert.deepEqual(nativeMerge.mergeCard(source,card([])).data.character_book.entries,[]);
  assert.deepEqual([source,incoming],originals);
  for (const invalid of [[{id:0},{uid:'0'}],[{id:0,uid:1}],[{uid:''}],[{}],[null]]) {
    assert.throws(()=>nativeMerge.mergeCard(source,card(invalid)),{code:'invalid-card'});
    assert.throws(()=>nativeMerge.mergeCard(card(invalid),incoming),{code:'invalid-card'});
  }
});

test('S07 globally disabled Quick Reply keeps its switch and reports saved bindings separately',()=>{
  const patch={avatar:'rain.png',quickReplyBindings:{enableExtension:true,sets:['Crew']}};
  for (const isEnabled of [true,false]) {
    const original={extension_settings:{disabledExtensions:['other','quick-reply'],
      quickReplyV2:{isEnabled,config:{setList:[]},unknown:0}}};
    const before=structuredClone(original);
    const {data,items}=nativeMerge.settings(original,patch);
    assert.deepEqual(items.map(row=>[row.kind,row.quickDisabled,row.state]),[['quickReplySet',true,'create']]);
    assert.deepEqual(data.extension_settings,{...before.extension_settings,
      quickReplyV2:{...before.extension_settings.quickReplyV2,
        characterConfigs:{'rain.png':{setList:[{set:'Crew',isVisible:true}]}}}});
    assert.deepEqual(nativeMerge.settings(original,patch,new Set(['enableExtension'])).data,before);
    const again=nativeMerge.settings(data,patch);
    assert.deepEqual(again.items.map(row=>[row.state,row.quickDisabled]),[['unchanged',true]]);
    assert.deepEqual(original,before);
  }
});

test('S09 a selected NFD family becomes a single NFC label even if both spellings were already registered',()=>{
  const decomposed='e\u0301', other='u\u0308';
  for (const labels of [[decomposed],[decomposed,'é'],['é',decomposed],[decomposed,decomposed]]) {
    const original={extension_settings:{expressions:{custom:['old',...labels,other,'Other'],fallback_expression:decomposed}}};
    const config={customLabels:[decomposed,'é',other],fallbackExpression:decomposed};
    const selected=new Set(['e0','fallbackExpression']);
    const {items,data}=nativeMerge.expressions(original,config,selected);
    assert.deepEqual(items.map(row=>[row.name,row.state]),[['é','update'],['ü','update'],['é','update']]);
    assert.deepEqual(data.extension_settings.expressions,{custom:['old','é',other,'Other'],fallback_expression:'é'});
    assert.deepEqual(nativeMerge.expressions(original,config,new Set()).data,original);
    assert.deepEqual(states(nativeMerge.expressions(data,config,selected)),['unchanged','update','unchanged']);
    assert.deepEqual(original.extension_settings.expressions.custom,['old',...labels,other,'Other']);
  }
});

test('D03 exporter defaults preserve native depth fields and merge unknown nested options',()=>{
  const card=depth_prompt=>({data:{extensions:{depth_prompt}}});
  const old=card({prompt:'Keep',depth:12,role:'user',vendor:{a:0,b:1}});
  const incoming=card({prompt:'',depth:4,role:'system',vendor:{b:2,c:false}});
  assert.deepEqual(nativeMerge.mergeCard(old,incoming),card({prompt:'Keep',depth:12,role:'user',vendor:{a:0,b:2,c:false}}));
  assert.deepEqual(old.data.extensions.depth_prompt.vendor,{a:0,b:1});
});
