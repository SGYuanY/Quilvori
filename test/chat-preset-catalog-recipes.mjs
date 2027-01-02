import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import api from '../js/chat-presets.js';
import store from '../js/store.js';

const {TAChatPresets:core,TAChatPresetRecipes:recipes,TAChatPresetCatalog:catalog,TAChatPresetUIMeta:ui}=api;
const official=recipes.listOfficial();
const custom=(id,extra={})=>({id,category:'prose',name:'  Clear phrasing  ',content:'Keep the verb concrete.',...extra});
const ids=rows=>rows.map(r=>r.id);
const neutral=value=>assert.doesNotMatch(JSON.stringify(value),/破限|越狱|成人向|色情|jailbreak|nsfw|bypass|window\.fetch/i);
const markers=doc=>assert.deepEqual(doc.prompts.filter(p=>p.marker).map(p=>p.identifier),core.SYSTEM_MARKER_IDS);
const order=doc=>doc.prompt_order[0].order.map(row=>row.identifier);

test('all five frozen designs have genuine native markers, D1 rules and usable exclusive modes',()=>{
  assert.deepEqual(ids(catalog.list()),['modern_immersive','epic_fantasy','intimate_emotion','mystery_pacing','lite_fast']);
  assert.equal(catalog.get('other'),undefined);
  assert.throws(()=>catalog.instantiate('other'));
  for(const {id,name,tags,summary} of catalog.list()){
    const doc=catalog.get(id);
    assert.ok(core.valid(doc) && doc.meta.isTemplate && tags.length && summary);
    assert.deepEqual(doc.meta.tags,tags);
    assert.equal(doc.name,name);assert.equal(doc.meta.templateSummary,summary);
    assert.equal(core.hasSensitiveData(doc),false);
    neutral(doc);markers(doc);
    assert.ok(doc.rawParams.temperature>0 && doc.rawParams.openai_max_tokens<doc.rawParams.openai_max_context);
    for(const p of doc.prompts.filter(row=>!row.marker)){
      assert.match(p.name,/\p{Script=Han}/u);
      assert.match(p.content,/^<(\w+)>\n[A-Za-z][\s\S]+\n<\/\1>$/);
    }
    assert.ok(doc.prompts.some(p=>p.injection_position===1 && p.injection_depth===1 && /Chinese/.test(p.content)));
    const controls=ui.controls(doc);
    assert.equal(controls.status,'valid');
    for(const groupId of ['pov_mode','reply_pace']){
      const group=controls.scope.groups.find(g=>g.id===groupId);
      assert.ok(group.exclusive && group.members.length>=2);
      assert.equal(group.members.filter(controls.enabled).length,1);
      const other=group.members.find(key=>!controls.enabled(key));
      const switched=ui.controls(controls.applyPreset('use_'+other));
      assert.deepEqual(group.members.filter(switched.enabled),[other]);
      assert.deepEqual(order(switched.applyPreset('default')),order(doc));
    }
    assert.throws(()=>{doc.prompts[0].content='Changed';},TypeError);
    assert.throws(()=>tags.push('Changed'),TypeError);
    assert.equal(ui.read(core.importNativePreset(core.exportNativePreset(doc)).preset).status,'valid');
  }
});

test('template copies keep privacy and locks, own their data and export only native fields',()=>{
  const id='modern_immersive',original=catalog.get(id);
  const doc=catalog.instantiate(id,{name:'Mine'}),other=catalog.instantiate(id,{asTemplate:true,templateSummary:'Note'});
  assert.equal(new Set([doc.id,other.id,id]).size,3);
  assert.equal(doc.name,'Mine');
  assert.ok(!('isTemplate' in doc.meta) && !('templateSummary' in doc.meta));
  assert.ok(other.meta.isTemplate);assert.equal(other.meta.templateSummary,'Note');
  Object.assign(doc.meta,{derivedFrom:0,linkedWorks:{characterIds:[0,'00']},lockedIdentifiers:['compact'],noSendIdentifiers:['senses']});
  doc.prompts[0].content='Revised.';
  const snapshot=structuredClone(doc),copy=catalog.saveAsTemplate(doc,{name:'New template',summary:'Mine alone'});
  assert.deepEqual(doc,snapshot);
  assert.ok(core.valid(copy) && copy.meta.isTemplate && copy.id!==doc.id);
  assert.equal(copy.meta.derivedFrom,null);
  assert.ok(!('linkedWorks' in copy.meta));
  for(const field of ['lockedIdentifiers','noSendIdentifiers'])assert.deepEqual(copy.meta[field],doc.meta[field]);
  copy.prompts[0].content='New.';
  assert.notEqual(original.prompts[0].content,doc.prompts[0].content);
  assert.equal(doc.prompts[0].content,'Revised.');
  copy.meta.linkedWorks=doc.meta.linkedWorks;
  assert.doesNotMatch(JSON.stringify(core.exportNativePreset(copy)),/isTemplate|templateSummary|linkedWorks|Mine alone/);
  const blank=catalog.createBlankTemplate('Blank','Start here');
  assert.ok(core.valid(blank) && blank.meta.isTemplate);
  markers(blank);assert.equal(blank.prompts.length,8);
  assert.throws(()=>catalog.createBlankTemplate(' '));
  assert.throws(()=>catalog.saveAsTemplate(doc,{summary:'x'.repeat(401)}));
});

test('offline library covers five categories and resolves the last choice per group deterministically',()=>{
  assert.deepEqual(ids(recipes.categories()),['pov','guardrails','prose','dialogue','layout']);
  assert.deepEqual(recipes.categories().map(c=>official.filter(r=>r.category===c.id).length),[4,5,6,4,5]);
  assert.equal(new Set(ids(official)).size,24);
  neutral(official);assert.equal(core.hasSensitiveData(official),false);
  for(const id of ['player_agency','knowledge','no_echo','scene_end','specific_detail','direct','chinese']){
    const row=official.find(r=>r.id===id);
    assert.equal(row.placement,'at_depth');assert.equal(row.depth,1);
  }
  const customRecipes=[custom(0,{category:'pov',exclusiveGroup:'pov_mode'}),custom('00')];
  const selection=['limited_third','restraint','compact','brisk','second_person','expanded',0,'0','00'];
  assert.equal(recipes.listAll(customRecipes).length,26);
  const {items,replaced}=recipes.resolveSelection(selection,customRecipes);
  assert.deepEqual(ids(items),['brisk','expanded',0,'00']);
  assert.deepEqual(ids(replaced),['restraint','limited_third','compact','second_person']);
  assert.throws(()=>recipes.resolveSelection(['missing']));
  assert.throws(()=>recipes.assemblePreset([],{name:'Empty'}));
});

test('assembly positions main, before/after history and independently ordered depth prompts',()=>{
  const customRecipes=[custom(0,{placement:'at_depth',depth:0,order:77})];
  const doc=recipes.assemblePreset(['open_hook','first_person','knowledge','spoken','0'],
    {name:'Mine',asTemplate:true,templateSummary:'Quick',customRecipes});
  assert.ok(core.valid(doc) && doc.meta.isTemplate);markers(doc);
  const rows=order(doc),history=rows.indexOf('chatHistory');
  assert.equal(rows[0],'first_person');
  assert.deepEqual(rows.slice(history-1),['spoken','chatHistory','open_hook','knowledge',0]);
  assert.equal(ui.read(doc).status,'valid');
  assert.ok(ui.controls(doc).enabled('0'));
  assert.equal(doc.prompts.at(-1).injection_depth,0);assert.equal(doc.prompts.at(-1).injection_order,77);
  assert.equal(doc.prompts.at(-2).injection_depth,1);
});

test('append respects scope, mixed IDs, shared definitions, locks, privacy and markers',()=>{
  const doc=catalog.createBlankTemplate('Two scopes');
  doc.meta.activeScopeId=doc.prompt_order[0].character_id=0;
  doc.prompts.push({identifier:0,name:'Shared',content:'Original.'},{identifier:'00',name:'Other',content:'Keep.'});
  doc.prompt_order[0].order.unshift({identifier:'0'},{identifier:'00'});
  doc.prompt_order.push({character_id:'00',order:[{identifier:0,enabled:false}]});
  const customRecipes=[custom('0',{placement:'main'}),custom('00',{placement:'at_depth',depth:0,order:50})];
  const overwrite={customRecipes,conflictPolicy:'overwrite'};
  const snapshot=structuredClone(doc);
  const {next,changes,crossScopeImpacts}=recipes.appendToPreset(doc,'0',[0,'00','spoken','knowledge','open_hook'],overwrite);
  assert.deepEqual(doc,snapshot);
  assert.ok(core.valid(next));markers(next);
  assert.deepEqual(next.prompt_order[1],doc.prompt_order[1]);
  assert.deepEqual(crossScopeImpacts,[{id:0,name:'Shared',scopeIds:['00']}]);
  assert.deepEqual(ids(changes),[0,'spoken','open_hook','00','knowledge']);
  assert.equal(order(next)[0],0);
  assert.deepEqual(order(next).slice(-5),['spoken','chatHistory','open_hook','00','knowledge']);
  assert.equal(next.prompts.find(p=>p.identifier==='00').injection_depth,0);
  assert.equal(next.prompts.at(-1).injection_depth,1);
  for(const [field,reason] of [['lockedIdentifiers','locked'],['noSendIdentifiers','private']]){
    const locked=structuredClone(doc);
    locked.meta[field]=['0'];
    assert.throws(()=>recipes.appendToPreset(locked,0,[0],overwrite),{code:'chatPreset.'+reason});
    const renamed=recipes.appendToPreset(locked,'0',[0],{customRecipes});
    assert.equal(renamed.changes[0].id,'0_2');
    assert.deepEqual(renamed.next.prompts.find(p=>p.identifier===0),doc.prompts.find(p=>p.identifier===0));
    assert.deepEqual(renamed.next.meta[field],['0']);
  }
  doc.prompts.find(p=>p.identifier===0).marker=true;
  assert.throws(()=>recipes.appendToPreset(doc,0,[0],overwrite),{code:'chatPreset.marker'});
});

test('empty scope and replacement of the sole anchor never turn ordinary rules into depth injections',()=>{
  const doc=catalog.createBlankTemplate('Empty order');
  doc.prompt_order[0].order=[];
  const {next}=recipes.appendToPreset(doc,100001,['spoken']);
  const retry=recipes.appendToPreset(next,100001,['spoken'],{conflictPolicy:'overwrite'});
  assert.deepEqual(order(retry.next),['spoken']);
  assert.equal(retry.changes[0].after.injection_position,0);
  assert.equal(Object.hasOwn(retry.changes[0].after,'injection_depth'),false);
});

test('custom blocks require verifiable public sources and reject unsafe or malformed recipe data',()=>{
  const doc=recipes.assemblePreset(['chinese','spoken'],{name:'Example'});
  const p=doc.prompts.at(-1);
  const item=recipes.fromPromptBlock(p,{doc,id:0,category:'layout'});
  assert.deepEqual(item,{id:0,name:p.name,content:p.content,category:'layout',role:'system',placement:'at_depth',depth:1,order:100});
  for(const target of [doc.prompts[0],{...p,content:'forged'},{...p,api_key:'forbidden'}])
    assert.throws(()=>recipes.fromPromptBlock(target,{doc}));
  assert.throws(()=>recipes.fromPromptBlock(p,{}));
  doc.meta.noSendIdentifiers=[p.identifier];
  assert.throws(()=>recipes.fromPromptBlock(p,{doc}),{code:'chatPreset.private'});
  const bad=[{id:'constructor'},{id:'prototype'},{id:'__proto__'},{id:'chatHistory'},{id:'knowledge'},{id:''},
    {category:'other'},{name:' '},{content:' '},{content:'-----BEGIN RSA PRIVATE KEY-----'},{content:'Bearer SECRET'},
    {content:'api_key="unsafe"'},{content:'x'.repeat(12001)},{depth:0},{order:'1'},{placement:'at_depth',depth:-1},
    {placement:'outside'},{role:'root'},{exclusiveGroup:'pov_mode'},{unknown:'extra'},{['__proto__']:{}},{apiKey:'x'}];
  for(const row of [...bad.map(extra=>custom(0,extra)),Object.create(custom(0))])
    assert.throws(()=>recipes.validateCustomRecipe(row),{code:'chatPreset.badRecipe'});
});

test('custom recipes are normalized only when configured and retain zero IDs across storage',()=>{
  const normalize=rows=>store.normalize({settings:{customPresetRecipes:rows}}).settings.customPresetRecipes;
  assert.equal(Object.hasOwn(store.normalize({}).settings,'customPresetRecipes'),false);
  const rows=[custom(0),custom('00')],before=structuredClone(rows);
  const saved=normalize(rows);
  assert.deepEqual(rows,before);
  assert.deepEqual(ids(saved),[0,'00']);assert.equal(saved[0].name,'Clear phrasing');
  assert.equal(saved[0].role,'system');assert.equal(saved[0].placement,'before_history');
  assert.deepEqual(normalize(JSON.parse(JSON.stringify(saved))),saved);
  const max=Array.from({length:200},(_,i)=>custom(i));
  assert.equal(normalize(max).length,200);
  for(const bad of [null,{},[...max,custom(200)],[custom(0),custom('0')],[custom(0,{token:'secret'})],
    [custom(0,{content:'-----BEGIN PRIVATE KEY-----'})],[custom(0,{['__proto__']:{}})]])
    assert.throws(()=>normalize(bad));
});

test('official templates cache frozen controls per language and instantiate in the current locale',()=>{
  const app=vm.createContext({structuredClone,localStorage:{getItem:()=>null,setItem(){}},
    document:{documentElement:{dataset:{},style:{setProperty(){}}},querySelectorAll:()=>[]}});
  for(const script of ['i18n','chat-presets','chat-preset-ui'])
    vm.runInContext(readFileSync(new URL('../js/'+script+'.js',import.meta.url),'utf8'),app);
  const {TAI18n:i18n,TAChatPresetCatalog:templates,TAChatPresetUIMeta:meta}=app;
  const id='modern_immersive',first=templates.get(id),original=i18n.prefs.lang;
  for(const lang of ['zh','en','ja','ru','ko','th']){
    i18n.save({lang});
    assert.equal(i18n.prefs.lang,lang);
    const doc=templates.get(id);
    assert.equal(templates.get(id),doc);
    assert.ok(Object.isFrozen(doc));
    for(const value of [doc,templates.instantiate(id)]){
      const {scope}=meta.read(value);
      assert.equal(scope.groups.find(group=>group.id==='pov_mode').name,i18n.t('叙事视角'));
      assert.equal(scope.presets.find(mode=>mode.id==='default').name,i18n.t('恢复推荐组合'));
      assert.equal(value.prompts[0].content,first.prompts[0].content);
    }
  }
  i18n.save({lang:original});
  assert.equal(templates.get(id),first);
});

test('saving a public rule preserves ordinary token limits while credential assignments stay blocked',()=>{
  const doc=core.createDefaultChatPreset('Limits'),prompt=doc.prompts.find(p=>p.identifier==='main');
  prompt.content='Length limit — token: 600 words max.';
  const recipe=recipes.fromPromptBlock(prompt,{doc,id:0,category:'layout'});
  assert.equal(recipe.content,prompt.content);
  assert.equal(recipes.validateCustomRecipe(recipe).content,prompt.content);
  for(const content of ['auth_token=fixture','secret_key=fixture','client_secret=fixture']){
    prompt.content=content;
    assert.throws(()=>recipes.fromPromptBlock(prompt,{doc}),{code:'chatPreset.badRecipe'});
  }
});

test('standalone authoring designs use only compact, macro-free system rules and export independent copies',()=>{
  const env=vm.createContext({structuredClone});
  vm.runInContext(readFileSync(new URL('../js/model-providers.js',import.meta.url),'utf8'),env);
  const engine=env.TAAuthoringPreset;
  assert.deepEqual(ids(catalog.listAuthoring()),['authoring_clean_craft','authoring_literary_restraint']);
  assert.equal(catalog.getAuthoring('missing'),undefined);
  assert.throws(()=>catalog.instantiateAuthoring('missing'));
  for(const {id,name,summary} of catalog.listAuthoring()){
    const doc=catalog.getAuthoring(id);
    assert.ok(Object.isFrozen(doc) && core.valid(doc) && !core.hasSensitiveData(doc));
    assert.equal(doc.name,name);assert.equal(doc.meta.templateSummary,summary);
    const blocks=engine.blocks(doc);
    assert.equal(blocks.length,doc.prompts.length);
    let tokens=0;
    for(const block of blocks){
      assert.ok(block.enabled && block.role==='system' && !block.afterHistory);
      const inspected=engine.inspectBlock(block);
      assert.equal(inspected.risks.length,0);
      tokens+=inspected.tokens;
    }
    assert.ok(tokens>=500 && tokens<=800,id+' '+tokens);
    const first=catalog.instantiateAuthoring(id),second=catalog.instantiateAuthoring(id,{asTemplate:true});
    assert.ok(core.valid(first) && core.valid(second) && second.meta.isTemplate);
    assert.equal(new Set([id,first.id,second.id]).size,3);
    first.prompts[0].content='My edit';
    assert.equal(second.prompts[0].content,doc.prompts[0].content);
    const exported=core.exportNativePreset(second);
    assert.doesNotMatch(JSON.stringify(exported),/isTemplate|templateSummary|derivedFrom|\{\{|<ta_/i);
    assert.ok(core.valid(core.importNativePreset(exported).preset));
  }
});
