import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';
import api from '../js/chat-presets.js';

const {TAChatPresets:presets,TAChatPresetHistory:history}=api;
const plain=value=>JSON.parse(JSON.stringify(value));
const scripts=['prompt-presets','formats','chat-presets','store','entry-impact','journal','history','work-backup',
  'backup-review','library-db','restore-verification','recovery-phrases'].map(name=>
  new vm.Script(readFileSync(new URL('../js/'+name+'.js',import.meta.url),'utf8'),{filename:name+'.js'}));
function runtime(extra={}){
  const env=vm.createContext({structuredClone,crypto:webcrypto,TextEncoder,Blob,Response,ReadableStream,performance,setTimeout,
    TAI18n:{add(){},t:key=>key},...extra});
  for(const script of scripts)script.runInContext(env);
  return env;
}
const state=extra=>({drafts:[],records:[],versions:[],limits:[],...extra});
const doc=(id=0,name='Harbor')=>({...presets.createDefaultChatPreset(name),id});
const snapshot=(value,time=1)=>history.createSnapshot(value,'edit',value.name,time);
const withHistory=(...snapshots)=>state({chatPresetHistory:{...history.empty(),snapshots}});

function assetFixture(){
  const app=runtime(),assets=app.TAChatPresetAssets;
  const rule={id:0,scriptName:'Rain',findRegex:'/rain/g',replaceString:'snow',placement:[2,5],disabled:true,
    vendor:{array:[null,0,'00'],future:true}};
  const extra={id:'00',scriptName:'Wind',findRegex:'/wind/g',replaceString:'breeze'};
  const consoleData={scripts:[{content:'NEVER_RUN_THIS()'}]};
  const source={prompts:[],extensions:{regex_scripts:[rule,null,{},extra,{findRegex:'a',placement:['bad']}],
    tavern_helper:consoleData,unknown:[3,1]},regex_scripts:[{...rule,id:'0',findRegex:'/(?=abc)/'}]};
  const original=app.TAChatPresets.importNativePreset(source,{id:0}).preset;
  return {app,assets,rule,extra,source,original};
}

test('regex inventory isolates malformed rows and lists helper metadata without decoding scripts',()=>{
  const {app,assets,rule,source,original}=assetFixture(),snapshot=plain(original);
  const {items,scripts}=assets.inventory(original.rawParams);
  assert.deepEqual(plain(items.map(i=>i.key)),[0,1,2,3,4].map(i=>'extensions.regex_scripts:'+i).concat('regex_scripts:0'));
  assert.deepEqual(plain(items.map(i=>i.error ?? null)),[null,'chatPreset.badRegex','chatPreset.noPattern',null,'chatPreset.badRegex',null]);
  assert.equal(app.TAChatPresets.classifyImport(source).regex,6);
  assert.doesNotMatch(JSON.stringify(scripts),/NEVER_RUN_THIS/);
  assert.deepEqual(plain(scripts),[{key:'tavern_helper',path:'extensions.tavern_helper',count:1,
    bytes:Buffer.byteLength(JSON.stringify(source.extensions.tavern_helper))}]);
  const script=items[0].script;
  assert.deepEqual(plain(script.stExtras),{vendor:rule.vendor});
  assert.equal(script.stId,0);assert.equal(items[5].script.stId,'0');
  assert.equal(script.disabled,true);
  assert.equal(items[0].bytes,Buffer.byteLength(JSON.stringify(rule)));
  const [file]=app.TAFormats.regexToFile([script]);
  for(const [key,value] of Object.entries(rule))assert.deepEqual(plain(file[key]),value,key);
  script.stExtras.vendor.array.reverse();
  assert.deepEqual(plain(original),snapshot);
  assert.equal(assets.inventory({regex_scripts:'opaque'}).items[0].error,'chatPreset.badRegexList');
  for(const item of items.filter(i=>i.error))
    assert.throws(()=>assets.planExtraction(original,[],[{key:item.key,action:'new'}]),/chatPreset.badRegex/);
});

test('duplicate choices, selective source removal and one undo preserve unrelated edits and reject drift',()=>{
  const {assets,original,rule,extra}=assetFixture();
  const {items}=assets.inventory(original.rawParams),before=plain(original);
  const existing=[{id:0,stId:'0',scriptName:'Old',findRegex:'rain',replaceString:'old',localFlag:true,stExtras:{old:true}},
    {id:'00',scriptName:'Same body',findRegex:rule.findRegex,replaceString:rule.replaceString},
    {id:'other',scriptName:'Other',stId:'00',findRegex:'a',replaceString:'b'}];
  assert.deepEqual(plain(assets.duplicates(items[0].script,existing).map(s=>s.id)),[0,'00']);
  assert.deepEqual(plain(assets.duplicates(items[3].script,existing).map(s=>s.id)),['other']);
  const choices=[{key:items[0].key,action:'overwrite',target:'0'},
    {key:items[3].key,action:'new'},{key:items[5].key,action:'skip'}];
  assert.throws(()=>assets.planExtraction(original,existing,[choices[0],{key:items[5].key,action:'overwrite',target:0}]),
    /chatPreset.repeatTarget/);
  assert.throws(()=>assets.planExtraction(original,existing,[{...choices[0],target:'other'}]),/chatPreset.stale/);
  assert.throws(()=>assets.planExtraction(original,existing,[choices[2]]),/chatPreset.noExtraction/);
  const kept=assets.planExtraction(original,existing,choices);
  assert.deepEqual(plain(kept.preset),before);
  const restored=assets.undoExtraction(kept.preset,kept.regexScripts,kept.receipt);
  assert.deepEqual(plain(restored.regexScripts),existing);
  const plan=assets.planExtraction(original,existing,[...choices.slice(0,2),{key:items[5].key,action:'new'}],true);
  const {preset,regexScripts,receipt}=plan;
  assert.equal(regexScripts.length,5);
  assert.equal(regexScripts[0].id,0);assert.equal(regexScripts[0].stId,0);assert.equal(regexScripts[0].localFlag,true);
  assert.deepEqual(plain(regexScripts[0].stExtras),{old:true,vendor:rule.vendor});
  assert.equal(regexScripts[3].stId,extra.id);
  assert.equal(regexScripts[4].stId,'0');
  assert.deepEqual(plain(preset.rawParams.extensions.regex_scripts),[null,{},{findRegex:'a',placement:['bad']}]);
  assert.deepEqual(plain(preset.rawParams.regex_scripts),[]);
  assert.deepEqual(plain(preset.rawParams.extensions.unknown),[3,1]);
  assert.deepEqual(plain(original),before);
  assert.deepEqual(plain(assets.planExtraction(original,existing,choices,true).preset.rawParams.regex_scripts),
    before.rawParams.regex_scripts);
  for(const i of [0,3,4]){
    const name=regexScripts[i].scriptName;
    regexScripts[i].scriptName='Changed';
    assert.throws(()=>assets.undoExtraction(preset,regexScripts,receipt),/chatPreset.stale/);
    regexScripts[i].scriptName=name;
  }
  assert.throws(()=>assets.undoExtraction(preset,regexScripts.slice(1),receipt),/chatPreset.stale/);
  preset.rawParams.extensions.unknown.push(2);
  assert.throws(()=>assets.undoExtraction(preset,regexScripts,receipt),/chatPreset.stale/);
  preset.rawParams.extensions.unknown.pop();
  const edited=regexScripts.map(r=>r.id==='other'?{...r,scriptName:'Later'}:r);
  const undo=assets.undoExtraction(preset,edited,receipt);
  assert.deepEqual(plain(undo.preset),before);
  assert.deepEqual(plain(undo.regexScripts),[existing[0],existing[1],{...existing[2],scriptName:'Later'}]);
});

test('duplicate regex actions have six local translations without the image or status editors',()=>{
  const labels={};
  vm.runInNewContext(readFileSync(new URL('../src/authoring/chat-preset-phrases.js',import.meta.url),'utf8'),{
    TAI18n:{add:phrases=>Object.assign(labels,phrases)},
  });
  for(const key of ['跳过','另存新条','覆盖']){
    assert.equal(labels[key]?.zh,key);
    for(const lang of ['en','ja','ru','ko','th']){
      assert.ok(labels[key][lang]?.trim(),key+' '+lang);
      assert.notEqual(labels[key][lang],key,key+' '+lang);
    }
  }
});

test('the conflict label and both readback counts are available in six languages',()=>{
  const catalog={};
  runtime({TAI18n:{add:(phrases,templates)=>Object.assign(catalog,phrases,templates),t:key=>key}});
  for(const key of ['原生对话预设','verifyRestore.chatPresetHistory','verifyRestore.chatPresetHistoryLimits']){
    for(const lang of ['zh','en','ja','ru','ko','th']){
      const phrase=lang==='zh' && key==='原生对话预设'?key:catalog[key]?.[lang];
      assert.ok(phrase?.trim(),key+' '+lang);
    }
  }
});

// A synthetic ST 1.19.1 file, independent of the Quilvori default factory.
// The older global order lacks the persona slot. Three editable blocks omit marker.
const markers=['worldInfoBefore','personaDescription','charDescription','charPersonality','scenario',
  'worldInfoAfter','dialogueExamples','chatHistory'];
const sequence=['main',...markers.slice(0,5),'enhanceDefinitions','nsfw',...markers.slice(5),'jailbreak'];
function native(){
  return {
    openai_max_context:4095,openai_max_tokens:300,max_context_unlocked:false,temperature:0,top_p:1,top_k:0,
    prompts:['main','nsfw','dialogueExamples','jailbreak','chatHistory','worldInfoAfter','worldInfoBefore',
      'enhanceDefinitions','charDescription','charPersonality','scenario','personaDescription'].map(identifier=>({
        name:identifier,identifier,system_prompt:true,...(markers.includes(identifier)?{marker:true}:
          {role:'system',content:identifier==='main'?'Tell a story.':'',...(identifier==='enhanceDefinitions'?{marker:false}:{})}),
      })),
    prompt_order:[100000,100001].map(character_id=>({character_id,order:sequence
      .filter(id=>character_id===100001 || id!=='personaDescription')
      .map(identifier=>({identifier,enabled:identifier!=='enhanceDefinitions'}))})),
  };
}

test('native defaults have eight markers, four editable blocks and distinct global scopes',()=>{
  const input=native(),{preset,stripped,warnings}=presets.importNativePreset(input,{id:0,name:'Sample'});
  assert.deepEqual(stripped,[]);assert.deepEqual(warnings,[]);
  assert.deepEqual(presets.exportNativePreset(preset),input);
  assert.equal(preset.meta.activeScopeId,100001);
  const made=presets.createDefaultChatPreset('New');
  assert.ok(presets.valid(made));assert.equal(made.prompts.length,12);
  assert.deepEqual(made.prompts.map(p=>p.identifier),input.prompts.map(p=>p.identifier));
  assert.deepEqual(made.prompts.filter(p=>p.marker).map(p=>p.identifier).sort(),markers.slice().sort());
  assert.deepEqual(made.prompts.filter(p=>p.marker===false).map(p=>p.identifier).sort(),
    ['enhanceDefinitions','jailbreak','main','nsfw']);
  assert.deepEqual(made.prompt_order,input.prompt_order);
  assert.equal(made.rawParams.openai_max_tokens,300);
  assert.equal(made.rawParams.openai_max_context,4095);
  assert.equal(made.rawParams.max_context_unlocked,false);
  preset.prompts[0].content='Local edit';
  assert.equal(input.prompts[0].content,'Tell a story.');
  const exported=presets.exportNativePreset(preset);
  exported.prompt_order[0].order.length=0;
  assert.equal(preset.prompt_order[0].order.length,11);
  for(const key of ['id','meta','schemaVersion','rawParams'])assert.ok(!Object.hasOwn(exported,key));
});

test('typed zeroes, disabled and omitted entries, empty values and nested native extensions survive without coercion',()=>{
  const input={...native(),name:'',seed:0,extra:{values:[null,false,'',0,[]]}};
  input.prompts.push({identifier:0,content:'',role:'user',enabled:false,system_prompt:false,forbid_overrides:false,
    injection_position:1,injection_depth:0,injection_order:0,injection_trigger:[],extra:{tags:[],rank:0}});
  input.prompt_order.push({character_id:0,custom:false,order:[{identifier:'0',enabled:false,extra:[]}]});
  input.prompt_order.push({character_id:'00',order:[]});
  const {preset}=presets.importNativePreset(input,{id:'0',activeScopeId:'0'});
  assert.deepEqual(presets.exportNativePreset(preset),input);
  assert.equal(preset.meta.activeScopeId,'0');
  assert.throws(()=>presets.importNativePreset({...input,prompts:[...input.prompts,{identifier:'0'}]}));
  assert.throws(()=>presets.importNativePreset({...input,prompt_order:[...input.prompt_order,{character_id:'0',order:[]}]}));
  for(const patch of [{id:''},{schemaVersion:2},{backupCopyOf:0},{rawParams:{prompts:[]}},
    {prompts:[{identifier:0,content:false}]},{meta:{...preset.meta,lockedIdentifiers:['absent']}}]){
    assert.ok(presets.diagnose({...preset,...patch}).length);
    assert.equal(presets.valid({...preset,...patch}),false);
  }
});

const secret='FAKE_LOCAL_ONLY_578b';
function poisoned(){
  const input=native();
  const sensitive=['reverse_proxy','proxy_password','custom_url','api_url','proxy_url','base_url','abc_reverse_proxy',
    'custom_include_headers','custom_exclude_headers','custom_headers','extra_headers','custom_include_body','custom_model_id',
    'openai_model','claude_model','makersuite_model','vertexai_model','openrouter_model','deepseek_model','cohere_model',
    'newProviderModel','api_key','apiKey','apikey','secret','password','private_key','authorization','bearer','cookie',
    'service_account','token','access_token','refresh_token','auth_token','api_token','bearer_token','session_token',
    'id_token','oauth_token','csrf_token','X-Api-Key','accessKeyId','secret_access_key','vertexServiceAccountJson'];
  input.extra=[Object.fromEntries(sensitive.map(key=>[key,secret])),{ok:true}];
  Object.assign(input,{max_tokens:0,max_completion_tokens:128,max_output_tokens:640,token_padding:0,
    token_budget:0,tokenizer:'custom',token_count:0,openai_max_tokens:128,eos_token:'end',apiKey:secret});
  input.prompts[0].content='The password is a word. Talk about the token and PRIVATE KEY.';
  input.prompts[1].content='-----BEGIN RSA PRIVATE KEY-----\n'+secret;
  input.prompts[2].ext={private:'-----BEGIN PRIVATE KEY-----'+secret,tags:[secret+'-----BEGIN EC PRIVATE KEY-----']};
  input.prompt_order[0].order[0].nested={customHeaders:[{name:'key',value:secret}]};
  return {input,sensitive};
}
const clean=value=>assert.equal(JSON.stringify(value).includes(secret),false);
test('recursive removal reports only paths, keys and reasons without removing generation budgets or dialogue',()=>{
  const {input,sensitive}=poisoned(),original=structuredClone(input);
  const {preset,stripped,warnings}=presets.importNativePreset(input);
  assert.deepEqual(input,original);clean({preset,stripped,warnings});
  assert.ok(presets.hasSensitiveData(input));assert.equal(presets.hasSensitiveData(preset),false);
  for(const key of sensitive)assert.ok(stripped.some(item=>item.key===key && item.path==='$.extra[0].'+key),key);
  for(const item of stripped)assert.deepEqual(Object.keys(item).sort(),['key','path','reason']);
  assert.ok(stripped.some(item=>item.path==='$.prompts[1].content' && item.reason==='private_key'));
  assert.equal(preset.prompts[0].content,input.prompts[0].content);assert.equal(preset.prompts[1].content,'');
  const output=presets.exportNativePreset(preset);
  for(const key of ['openai_max_tokens','max_tokens','max_completion_tokens','max_output_tokens','token_padding',
    'token_budget','tokenizer','token_count','eos_token'])assert.equal(output[key],input[key],key);
  assert.deepEqual(output.extra,[{},{ok:true}]);clean(output);
  const pollution=JSON.parse('{"__proto__":{"polluted":true},"constructor":{"prototype":{}},"safe":{"prototype":"bad"}}');
  const filtered=presets.stripSensitiveFields(pollution);
  assert.deepEqual(filtered.sanitized,{safe:{}});assert.equal(filtered.stripped.length,3);
  assert.equal({}.polluted,undefined);
  assert.equal(presets.valid({...preset,rawParams:pollution}),false);
  const circular={};circular.self=circular;
  assert.throws(()=>presets.stripSensitiveFields(circular));
});

test('legacy conversion is a separate copy with marker protection, order omission and author note depth',()=>{
  const {TAStore:store}=runtime();
  const legacy={id:0,name:'Local',stOrderCharacterId:0,blocks:[
    {id:0,stIdentifier:'main',name:'Main',content:'Keep',enabled:true},
    {id:1,stIdentifier:0,name:'Note',kind:'author_note',content:'At depth',enabled:false},
    {id:2,name:'Omitted',enabled:false,stOrderOmitted:true,stSettings:{injection_position:1,injection_depth:0,
      injection_order:0,injection_trigger:[],system_prompt:false,forbid_overrides:true}},
    {id:3,name:'Authored history',stIdentifier:'chatHistory',content:'Stay editable.'},
  ]};
  const lib=store.verify({promptPresets:[legacy]}),before=JSON.stringify(lib.promptPresets);
  const {preset,changes}=presets.convertLegacyPromptPreset(lib.promptPresets[0]);
  lib.chatPresets.push(preset);assert.ok(store.verify(lib));
  assert.equal(JSON.stringify(lib.promptPresets),before);
  assert.notEqual(preset.id,0);assert.deepEqual(changes.addedMarkers,markers);
  assert.equal(changes.renamed.length,1);assert.equal(changes.parameters.openai_max_tokens,300);
  const file=presets.exportNativePreset(preset);
  assert.equal(file.prompts[0].marker,false);assert.equal(file.prompts[0].content,'Keep');
  assert.equal(file.prompts[1].injection_position,1);assert.equal(file.prompts[1].injection_depth,4);
  for(const [k,v] of Object.entries(legacy.blocks[2].stSettings))assert.deepEqual(file.prompts[2][k],v);
  assert.equal(file.prompt_order[0].character_id,0);
  assert.deepEqual(file.prompt_order[0].order[1],{identifier:0,enabled:false});
  assert.ok(!file.prompt_order[0].order.some(row=>row.identifier===2));
  assert.equal(file.prompts.filter(p=>p.marker).length,8);
  assert.equal(file.prompts[3].content,'Stay editable.');
  assert.equal(presets.importNativePreset(file).warnings.length,0);
});

test('forged documents, snapshots and retention records fail at storage and backup boundaries',()=>{
  const {TAStore:store,TAFormats:formats,TAWorkBackup:work}=runtime();
  const source=doc(),valid=snapshot(source),lib=store.verify({chatPresets:[source]});
  const forged=structuredClone(source);forged.prompts[0].ext={serviceAccount:{token:secret}};
  const badLib={...lib,chatPresets:[forged]};
  assert.throws(()=>store.verify(badLib));assert.throws(()=>formats.backupOf(badLib));
  assert.throws(()=>formats.readBackup({atelier:'tavern-atelier',library:badLib}));
  assert.throws(()=>presets.exportNativePreset(forged));assert.throws(()=>snapshot(forged));
  for(const sidecar of [{...history.empty(),version:2},{...history.empty(),extra:{api_key:secret}},
    {...history.empty(),snapshots:[{...valid,value:forged}]},{...history.empty(),snapshots:[{...valid,presetId:1}]},
    {...history.empty(),snapshots:[{...valid,id:0},{...valid,id:'0'}]},
    {...history.empty(),snapshots:[{...valid,label:'-----BEGIN PRIVATE KEY-----'+secret}]},
    {...history.empty(),limits:[{presetId:0,keep:1},{presetId:'0',keep:2}]},
    {...history.empty(),limits:[{presetId:0,keep:1,token:secret}]}]){
    assert.throws(()=>history.normalize(sidecar));
    const packet=state({chatPresetHistory:sidecar});
    assert.throws(()=>work.normalize(packet));assert.throws(()=>formats.backupOf(lib,packet));
    assert.throws(()=>formats.readBackup({atelier:'tavern-atelier',library:lib,backupVersion:2,workState:packet}));
  }
});

test('independent history trims per preset, merges equal snapshots, preserves conflicting IDs and isolates legacy libraries',async()=>{
  const one=doc(0),two=doc(2),old=snapshot(one,3),recent=snapshot({...one,name:'Edited'},10);
  one.name='Later';
  assert.equal(old.value.name,'Harbor');
  const local={version:1,snapshots:[recent,old,snapshot(two,2)],limits:[{presetId:'0',keep:1}]};
  assert.deepEqual(history.trim(local).snapshots.map(row=>row.time),[2,10]);
  const incoming={version:1,snapshots:[{...old,id:'another'}, {...snapshot(one,20),id:recent.id}],limits:[{presetId:0,keep:4}]};
  const merged=history.merge(local,incoming);
  assert.deepEqual(merged.snapshots.map(row=>row.time),[2,3,10,20]);
  assert.equal(merged.limits[0].keep,4);assert.ok(history.normalize(merged));
  assert.deepEqual(history.merge(merged,incoming),merged);
  const env=runtime(),mem=env.TAChatPresetHistory;
  let identity='first';
  env.TAStore.legacyIdentity=()=>identity;
  await mem.append(old);await mem.append(recent);await mem.setLimit('0',1);
  assert.equal((await mem.read()).snapshots[0].time,10);
  identity='other';assert.deepEqual(plain(await mem.read()),history.empty());
});

test('snapshot and extension byte counts match compact UTF-8 JSON including escapes and unmatched surrogates',()=>{
  for(const value of [{},[],true,false,null,0,33.3,1e-9,'plain text','ภาษาไทยと汉字','\ud800orphan\udc00',
    {['"一😀']:[1,false,[],{},'x\\y"z\n',String.fromCharCode(...Array.from({length:128},(_,i)=>i))]}])
    assert.equal(history.jsonBytes(value),Buffer.byteLength(JSON.stringify(value)));
});
test('new preimages outrank a future timestamp and memory history tracks commit order independently',async()=>{
  const doc0=doc(),future=snapshot({...doc0,name:'Future'},Date.now()+86400000),fresh=snapshot(doc0,1);
  const prior={...history.empty(),snapshots:[future],limits:[{presetId:'0',keep:1}]};
  assert.deepEqual(history.apply(prior,{snapshots:[fresh]}).snapshots,[fresh]);
  const {TAChatPresetHistory:h,TAStore:store}=runtime();
  let owner='first';store.legacyIdentity=()=>owner;
  await h.append(future);await h.append(fresh);
  assert.throws(()=>h.checkAppend([fresh]));
  assert.throws(()=>h.checkAppend([snapshot(doc(2)),{...snapshot(doc(2)),value:{}}]));
  const other=snapshot(doc(2));
  assert.throws(()=>h.checkAppend([other,other]));
  assert.doesNotThrow(()=>h.checkAppend([other]));
  assert.equal((await h.page(2)).rows.length,0);
  const first=await h.page('0',{size:1});
  assert.equal(first.rows[0].id,future.id);
  assert.ok(!('value' in first.rows[0]));
  assert.equal((await h.load(first.rows[0],first.revision)).value.name,'Future');
  const next=await h.page(0,{before:first.next,revision:first.revision,size:1});
  assert.equal(next.rows[0].id,fresh.id);assert.equal(next.next,null);
  assert.equal((await h.latest(0)).id,fresh.id);
  await h.setLimit('0',1);
  assert.equal((await h.read()).snapshots[0].id,fresh.id);
  await assert.rejects(h.load(first.rows[0],first.revision));
  const now=await h.page(0);
  store.legacyRevision=()=>1;
  await assert.rejects(h.load(now.rows[0],now.revision),{code:'library-revision'});
  store.legacyRevision=()=>0;
  owner='different';await assert.rejects(h.load(now.rows[0],now.revision));
  assert.equal(await h.latest(0),null);
});

test('legacy work-state lists stay readable and new clients default missing collections to empty',async()=>{
  const {TAStore:store,TAFormats:formats,TAWorkBackup:work}=runtime();
  for(const legacy of [{characters:[],promptPresets:[]},{characters:[],authoringPresets:[],promptPresets:[]}]){
    for(const file of [legacy,{atelier:'tavern-atelier',library:legacy},{atelier:'tavern-atelier',backupVersion:2,library:legacy,workState:state()}]){
      const packet=formats.readBackup(file);
      assert.deepEqual(plain(store.verify(packet.library).chatPresets),[]);
      assert.equal(packet.workState?.chatPresetHistory,undefined);
    }
  }
  const preset=doc(),lib=store.verify({chatPresets:[preset]});
  const packet=formats.backupOf(lib,withHistory(snapshot(preset)));
  assert.equal(packet.backupVersion,2);
  const {chatPresetHistory,...legacy}=packet.workState;
  assert.equal(chatPresetHistory.version,1);
  assert.deepEqual(plain(work.normalize(legacy)),state());
  assert.equal(formats.readBackup(plain(packet)).workState.chatPresetHistory.snapshots[0].presetId,0);
  assert.ok(!Object.hasOwn(formats.backupOf(lib,state({chatPresetHistory:history.empty()})).workState,'chatPresetHistory'));
});

test('keep, take and copy resolve one whole preset and retarget both snapshot owners and limits',()=>{
  const {TAStore:store,TABackupReview:review,TAWorkBackup:work}=runtime();
  const a=doc(),b=doc('0','Incoming');a.rawParams.localOnly=true;b.rawParams.newOnly=true;
  b.prompts[0].content='Entire incoming version';
  const local=store.verify({chatPresets:[a]}),incoming=store.verify({chatPresets:[b]});
  const preview=review.plan(local,incoming);
  assert.equal(preview.conflicts.length,1);
  const [conflict]=preview.conflicts;assert.equal(conflict.owner.collection,'chatPresets');
  for(const choice of ['keep','backup','copy']){
    const copies=new Map(),lib=review.apply(preview,new Map([[conflict.key,choice]]),preview.current,copies);
    const id=copies.get('chatPresets')?.get('0') ?? 0;
    assert.equal(lib.chatPresets.length,choice==='copy'?2:1);
    assert.equal(lib.chatPresets[0].id,0);
    assert.deepEqual(plain(lib.chatPresets[0]),choice==='backup'?{...b,id:0}:a);
    if(choice==='copy'){
      assert.notEqual(id,0);assert.deepEqual(plain(lib.chatPresets[1]),{...b,id});
      assert.ok(presets.valid(lib.chatPresets[1]));
    }
    const data=withHistory(snapshot(b,2));data.chatPresetHistory.limits=[{presetId:'0',keep:5}];
    const {state:merged}=work.merge(withHistory(snapshot(a)),data,lib,copies);
    const saved=work.transfer({token:null},merged,'merge').data.chatPresetHistory;
    assert.deepEqual(saved.snapshots.map(row=>row.presetId),[0,id]);
    assert.equal(saved.snapshots[1].value.id,id);assert.equal(saved.limits[0].presetId,id);
    assert.equal(data.chatPresetHistory.snapshots[0].value.id,'0');
  }
});

// Minimal v7 transaction fixture. Keys are compared by value (including
// compound keys) and a failed transaction never publishes pending writes.
function device(){
  const storage=new Map(),databases=new Map(),reads=[],writes=[],scans=[];
  const compare=(a,b)=>{
    const type=v=>Array.isArray(v)?2:typeof v==='string'?1:0;
    if(type(a)!==type(b))return type(a)-type(b);
    if(!Array.isArray(a))return a===b?0:a<b?-1:1;
    for(let i=0;i<Math.min(a.length,b.length);i++){
      const d=compare(a[i],b[i]);if(d)return d;
    }
    return a.length-b.length;
  };
  const bound=(lo,hi,fromOpen=false,toOpen=false)=>({lower:lo,includes:key=>
    compare(key,lo)>=(fromOpen?1:0) && compare(key,hi)<=(toOpen?-1:0)});
  function database(name){
    const tables=Object.fromEntries(['library','libraryRecords','drafts','versions','versionInfo','versionLimits',
      'creationRecords','creationSessions'].map(key=>[key,new Map()]));
    let chain=Promise.resolve();
    return {name,tables,close(){},objectStoreNames:{contains:key=>Object.hasOwn(tables,key)},transaction(names,mode){
      if(typeof names==='string')names=[names];
      const jobs=[],pending={};
      let aborted=false;
      function request(read){
        const r={};jobs.push(()=>{r.result=structuredClone(read());r.onsuccess?.();});return r;
      }
      const tx={abort(){aborted=true;},addEventListener(){},objectStoreNames:{contains:key=>names.includes(key)},objectStore(table){
        assert.ok(names.includes(table));
        const rows=()=>pending[table];
        function entries(range,countOnly=false){
          if(table==='library' && !countOnly && (!range || range.lower?.length===1))scans.push(range?.lower[0]);
          return [...rows()].map(([k,v])=>[JSON.parse(k),v]).filter(([k])=>!range || range.includes(k))
            .sort(([a],[b])=>compare(a,b));
        }
        const read=(key,value)=>{if(table==='library')reads.push(key);return structuredClone(value);};
        function put(row,key=row.key ?? row.id){
          assert.equal(mode,'readwrite');
          if(table==='library')writes.push(key);
          const copy=structuredClone(row);return request(()=>rows().set(JSON.stringify(key),copy).size);
        }
        function cursor(range,direction,keysOnly=false){
          const r={};
          jobs.push(()=>{
            const list=entries(range);
            if(direction==='prev')list.reverse();
            function advance(){
              const pair=list.shift();
              r.result=pair?{key:pair[0],value:keysOnly?undefined:read(...pair),continue:()=>jobs.push(advance)}:null;
              r.onsuccess();
            }
            advance();
          });
          return r;
        }
        return {put,add:put,openKeyCursor:(range,d)=>cursor(range,d,true),openCursor:cursor,clear:()=>request(()=>rows().clear()),
          get:key=>request(()=>read(key,rows().get(JSON.stringify(key)))),getKey:key=>request(()=>rows().has(JSON.stringify(key))?key:undefined),
          getAll:range=>request(()=>entries(range).map(pair=>read(...pair))),getAllKeys:range=>request(()=>entries(range).map(([k])=>k)),
          count:range=>request(()=>entries(range,true).length),
          delete:key=>request(()=>{
            assert.equal(mode,'readwrite');
            if(table==='library')writes.push(key);
            if(key?.includes && !Array.isArray(key) && typeof key==='object')for(const [id] of entries(key))rows().delete(JSON.stringify(id));
            else rows().delete(JSON.stringify(key));
          })};
      }};
      chain=chain.then(async()=>{
        for(const table of names)pending[table]=structuredClone(tables[table]);
        // IDB keeps a transaction active through microtasks from each request.
        while(!aborted && jobs.length){
          jobs.shift()();
          await new Promise(resolve=>setImmediate(resolve));
        }
        if(aborted)return tx.onabort();
        if(mode==='readwrite')Object.assign(tables,pending);
        tx.oncomplete?.();
      });
      return tx;
    }};
  }
  const indexedDB={open(name,version){
    if(version===undefined)assert.ok(databases.has(name),'read-only preview cannot create a database');
    else assert.equal(version,7);
    if(!databases.has(name))databases.set(name,database(name));
    const req={result:databases.get(name)};setImmediate(()=>req.onsuccess());return req;
  }};
  return async()=>{
    const localStorage={getItem:k=>storage.get(k) ?? null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
    const env=runtime({indexedDB,localStorage,IDBKeyRange:{bound}});
    const {TAStore:store,TALibraryDB:db}=env;
    if(!storage.has(store.KEY))storage.set(store.KEY,JSON.stringify(store.emptyLibrary()));
    let loaded;
    env.TAUI={mount:(_,result)=>{loaded=result;}};
    await db.start({});
    assert.ok(loaded.library,loaded.message);
    return {env,store,db,lib:loaded.library,tables:db.database().tables,h:env.TAChatPresetHistory,reads,writes,scans,databases};
  };
}
const saveWithSnapshot=(store,lib,row)=>store.save(lib,null,[],null,null,null,null,[],null,[],false,null,null,null,[row]);
const key=(...parts)=>JSON.stringify(parts);
const bodies=reads=>reads.filter(k=>k[0]==='chatPresetHistory');
const storedRow=(owner,id,time=7)=>({...snapshot(doc(owner,'Version '+id),time),id});
for(const keep of [1,2])test('v7 undo uses the latest commit with future imported snapshots, keep='+keep,async()=>{
  const open=device(),{store,db,lib,h,env,reads}=await open();
  lib.chatPresets=[doc()];
  const future=storedRow(0,'future',Date.now()+86400000),backup=withHistory(future);
  backup.chatPresetHistory.limits.push({presetId:'0',keep});
  await store.save(lib,null,[],null,null,null,env.TAWorkBackup.transfer(await db.workingState(),backup,'replace'));
  assert.equal((await h.latest(0)).id,'future');
  const fresh={...snapshot(lib.chatPresets[0],1),id:0};
  lib.chatPresets[0].name='Edited';reads.length=0;
  await saveWithSnapshot(store,lib,fresh);
  const first=await h.page('0');
  assert.deepEqual(plain(first.rows.map(r=>r.id)),keep===1?[0]:['future',0]);
  assert.equal(first.keep,keep);assert.equal(bodies(reads).length,0);
  const undo=await h.latest('0');assert.deepEqual(plain(undo),fresh);
  assert.deepEqual(plain(bodies(reads)),[['chatPresetHistory','0',0]]);
  const live=await open();
  assert.deepEqual(plain(await live.h.latest(0)),fresh);
  await live.h.setLimit(0,1);
  assert.equal((await live.h.latest(0)).id,0);
  await live.h.clear('0');assert.equal(await live.h.latest(0),null);
  await live.h.append(storedRow('00','0'));
  assert.equal((await live.h.latest('00')).id,'0');
});

test('v7 pages use open composite boundaries and reject stale reads and duplicate snapshot IDs',async()=>{
  const open=device(),{db,lib,store,h,reads,tables}=await open();
  const ids=[0,'00','9','a','b','z'];
  for(const id of ids)await h.append(storedRow(0,id));
  await h.append(storedRow('00','other'));
  const peer=await open();
  reads.length=0;
  const first=await h.page('0',{size:2}),all=[];
  let p=first;
  for(let i=0;i<4;i++){
    all.push(...p.rows);
    if(!p.next)break;
    assert.deepEqual(plain(p.next),['chatPresetHistoryMeta','0',7,String(p.rows.at(-1).id)]);
    p=await h.page(0,{size:2,before:p.next,revision:p.revision});
  }
  assert.equal(p.next,null);assert.deepEqual(all.map(r=>r.id),ids.slice().reverse());
  assert.equal(bodies(reads).length,0);
  assert.ok(all.every(r=>!('value' in r) && r.bytes>0));
  assert.deepEqual(plain(all.at(-1).bodyKey),['chatPresetHistory','0',0]);
  assert.equal((await h.load(all.at(-1),first.revision)).id,0);assert.equal(bodies(reads).length,1);
  await assert.rejects(h.load({...all[0],bodyKey:['chatPresetHistory','00','other']},first.revision));
  const revision=db.revision(),token=tables.library.get('"workRevision"');
  await assert.rejects(saveWithSnapshot(store,{...lib,chatPresets:[doc()]},storedRow('00','0')));
  assert.equal(db.revision(),revision);assert.equal(tables.library.get('"workRevision"'),token);
  assert.equal((await db.workingState(true)).library.chatPresets.length,0);
  await peer.h.append(storedRow(0,'backwards',1));
  const stale={code:'library-revision'};
  await assert.rejects(h.page(0,{before:first.next,revision:first.revision}),stale);
  await assert.rejects(h.load(first.rows[0],first.revision),stale);
  await assert.rejects(h.setLimit(0,1,first.revision),stale);
  const fresh=await h.page(0);
  assert.equal((await h.latest(0)).id,'backwards');
  await store.save(lib);
  await assert.rejects(h.load(fresh.rows[0],fresh.revision),stale);
  await assert.rejects(peer.h.page(0),stale);
  const before=await h.page(0);
  await store.save(lib,null,[],null,null,null,null,[],null,[],true);
  await assert.rejects(h.page(0,{before:before.next,revision:before.revision}),stale);
  assert.equal((await h.latest(0)).id,'backwards','works-only restore retains working state');
});

test('v7 repairs missing and orphan keys by owner without touching indexed bodies or writing on preview',async()=>{
  const {h,db,tables,reads,writes}=await device()();
  const put=(row)=>tables.library.set(key('chatPresetHistory',String(row.presetId),row.id),row);
  const a=storedRow(0,0),b=storedRow(0,'00'),c=storedRow('00','other');
  a.value=legacyDoc();put(a);put(b);put(c);reads.length=writes.length=0;
  const preview=await db.previewBaseline(db.revision(),true,true);
  assert.equal(preview.state.chatPresetHistory.snapshots.length,3);
  assert.equal(writes.length,0);clean(preview.state);
  reads.length=0;
  const page=await h.page('0');assert.deepEqual(plain(page.rows.map(r=>r.id)),['00',0]);
  assert.deepEqual(plain(bodies(reads).map(k=>k[1])),['0','0']);
  assert.ok(!tables.library.has(key('chatPresetHistoryMeta','00',7,'other')));
  clean(await h.load(page.rows[1],page.revision));
  await assert.rejects(h.append(storedRow(0,'other')));
  // An older v7 client can prune one row and add another without changing
  // the total number of bodies. Its replacement ID is still globally owned.
  tables.library.delete(key('chatPresetHistory','00','other'));
  put(storedRow('00','legacy-replacement'));
  await assert.rejects(h.append(storedRow(0,'legacy-replacement')));
  tables.library.delete(key('chatPresetHistory','00','legacy-replacement'));put(c);
  tables.library.delete(key('chatPresetHistoryMeta','0',7,'00'));
  tables.library.delete(key('chatPresetHistoryId','00'));
  tables.library.set(key('chatPresetHistoryMeta','0',10,'orphan'),{});
  reads.length=0;
  const fixed=await h.page(0);assert.deepEqual(plain(fixed.rows),plain(page.rows));
  assert.deepEqual(plain(bodies(reads)),[['chatPresetHistory','0','00']]);
  assert.ok(!tables.library.has(key('chatPresetHistoryMeta','0',10,'orphan')));
  reads.length=0;
  await h.append(storedRow(0,'later'));await h.setLimit(0,2);await h.page(0);
  assert.equal(bodies(reads).length,0);
  assert.equal((await h.page('00')).rows[0].id,'other');
  const {state:work}=await db.workingState();
  assert.deepEqual(Object.keys(work.chatPresetHistory).sort(),['limits','snapshots','version']);
  assert.doesNotMatch(JSON.stringify(work),/HistoryMeta|HistoryLatest|HistoryId|bodyKey/);
});

// Legacy v7 only updates bodies. Do not call another repairing API before
// verifying that the operation under test reconciled all derived indexes.
function legacySwap(tables,prior,next){
  const address=row=>key('chatPresetHistory',String(row.presetId),row.id);
  assert.ok(tables.library.delete(address(prior)));
  tables.library.set(address(next),next);
}
async function verifyHistory({env,db},snapshots,limits=[]){
  const disk=await db.workingState(true);
  const expected=snapshots.length || limits.length?state({chatPresetHistory:{version:1,snapshots,limits}}):state();
  const result=env.TARecoveryVerification.compare(disk.library,disk.library,{state:expected,diskState:disk.state});
  assert.deepEqual(plain(result.differences),[]);
}
for(const action of ['page','latest','setLimit','works-only','clear'])
  test('v7 '+action+' reconciles a legacy replacement with unchanged body and ID counts',async()=>{
    const live=await device()(),{store,lib,tables,h,reads,writes,scans}=live;
    const old=storedRow(0,'old'),next=storedRow(0,'new',10);
    await h.setLimit(0,1);await h.append(old);
    legacySwap(tables,old,next);
    reads.length=0;
    if(action==='page')assert.deepEqual(plain((await h.page('0')).rows),[history.summary(next)]);
    if(action==='latest')assert.deepEqual(plain(await h.latest(0)),next);
    if(action==='setLimit')await h.setLimit(0,2);
    if(action==='works-only')await store.save(lib,null,[],null,null,null,null,[],null,[],true);
    if(action==='clear')await h.clear(0);
    assert.equal(tables.library.has(key('chatPresetHistoryId','old')),false);
    assert.equal(tables.library.has(key('chatPresetHistoryMeta','0',7,'old')),false);
    if(action==='clear'){
      assert.equal(bodies(reads).length,0);
      assert.ok(![...tables.library.keys()].some(k=>k.startsWith('["chatPresetHistory')));
      await verifyHistory(live,[]);
      return;
    }
    assert.deepEqual(tables.library.get(key('chatPresetHistoryId','new')),['chatPresetHistory','0','new']);
    await verifyHistory(live,[next],[{presetId:0,keep:action==='setLimit'?2:1}]);
    reads.length=writes.length=scans.length=0;
    assert.deepEqual(plain((await h.page(0)).rows),[history.summary(next)]);
    assert.equal(bodies(reads).length,0);
    assert.deepEqual(scans,[]);assert.deepEqual(writes,[]);
  });

test('v7 opening an already rebuilt header also reconciles a stale ID registry',async()=>{
  const live=await device()(),{tables,h,reads}=live;
  const old=storedRow(0,'old'),next=storedRow(0,'new');
  await h.append(old);
  legacySwap(tables,old,next);
  // An earlier repair rebuilt the header and removed the invalid pointer,
  // but skipped the ID registry because its count did not change.
  tables.library.delete(key('chatPresetHistoryLatest','0'));
  tables.library.delete(key('chatPresetHistoryMeta','0',7,'old'));
  tables.library.set(key('chatPresetHistoryMeta','0',7,'new'),history.summary(next));
  reads.length=0;
  assert.deepEqual(plain((await h.page(0)).rows),[history.summary(next)]);
  assert.equal(bodies(reads).length,0);
  await verifyHistory(live,[next]);
});

test('v7 latest repairs a wrong native ID in the registry even with a valid undo pointer',async()=>{
  const live=await device()(),{tables,h,reads}=live;
  const row=storedRow(0,'0');
  await h.append(row);
  tables.library.set(key('chatPresetHistoryId','0'),['chatPresetHistory','0',0]);
  reads.length=0;
  assert.deepEqual(plain(await h.latest(0)),row);
  assert.deepEqual(plain(bodies(reads)),[['chatPresetHistory','0','0']]);
  await verifyHistory(live,[row]);
});

for(const action of ['page','latest'])test('v7 '+action+' rebuilds only the malformed header',async()=>{
  const live=await device()(),{tables,h,reads}=live;
  const sibling=storedRow(0,'00',11),row=storedRow(0,0,10);
  await h.append(sibling);await h.append(row);
  for(const patch of [{bytes:-1},{time:9},{bodyKey:['chatPresetHistory','0','0']}]){
    tables.library.set(key('chatPresetHistoryMeta','0',10,'0'),{...history.summary(row),...patch});
    reads.length=0;
    if(action==='page')assert.deepEqual(plain((await h.page(0)).rows),[history.summary(sibling),history.summary(row)]);
    else assert.deepEqual(plain(await h.latest('0')),row);
    assert.deepEqual(plain(bodies(reads)),[['chatPresetHistory','0',0]]);
    await verifyHistory(live,[row,sibling]);
  }
});

for(const [from,to] of [[0,'0'],['0',0]])for(const action of ['page','latest','append'])
  test('v7 '+action+' repairs a '+typeof from+' snapshot ID replaced by its '+typeof to+' spelling',async()=>{
    const live=await device()(),{tables,h,reads}=live;
    const old=storedRow(0,from,10),next=storedRow('0',to,10),sibling=storedRow(0,'00',9),extra=storedRow(0,'new',8);
    await h.append(sibling);await h.append(old);
    legacySwap(tables,old,next);
    reads.length=0;
    if(action==='latest')assert.deepEqual(plain(await h.latest(0)),next);
    if(action==='append')await h.append(extra);
    const page=action==='page'?await h.page('0'):null;
    assert.deepEqual(tables.library.get(key('chatPresetHistoryId','0')),['chatPresetHistory','0',to]);
    assert.deepEqual(plain(bodies(reads)),[['chatPresetHistory','0',to]]);
    await verifyHistory(live,action==='append'?[extra,sibling,next]:[sibling,next]);
    const {rows,revision}=page ?? await h.page(0);
    assert.deepEqual(plain(rows[0]),history.summary(next));
    reads.length=0;
    assert.deepEqual(plain(await h.load(rows[0],revision)),next);
    assert.deepEqual(plain(bodies(reads)),[['chatPresetHistory','0',to]]);
    assert.deepEqual(plain(await h.latest(0)),action==='append'?extra:next);
  });

for(const first of [0,'00'])test('v7 reconciles both owners of a moved ID when opening '+key(first),async()=>{
  const live=await device()(),{tables,h,reads}=live;
  const old=storedRow(0,0),moved=storedRow('00','0'),other=storedRow('00','00',1);
  await h.append(old);await h.append(other);
  legacySwap(tables,old,moved);
  reads.length=0;
  await h.page(first);
  assert.deepEqual(tables.library.get(key('chatPresetHistoryId','0')),['chatPresetHistory','00','0']);
  assert.deepEqual(plain(bodies(reads)),[['chatPresetHistory','00','0']]);
  assert.ok(!tables.library.has(key('chatPresetHistoryLatest','0')));
  await verifyHistory(live,[other,moved]);
  assert.equal(await h.latest(0),null);
  assert.deepEqual(plain(await h.latest('00')),other,'a valid local commit pointer wins over a newer imported row');
  const {rows,revision}=await h.page('00');
  assert.deepEqual(plain(await h.load(rows[0],revision)),moved);
  await assert.rejects(h.append(storedRow(0,0)));
  await h.clear(0);await verifyHistory(live,[other,moved]);
});

test('v7 append reconciles a moved ID before its previous owner is reopened',async()=>{
  const live=await device()(),{tables,h,reads}=live;
  const old=storedRow(0,0),moved=storedRow('00',0),extra=storedRow('00','next',1);
  await h.append(old);
  legacySwap(tables,old,moved);
  reads.length=0;
  await h.append(extra);
  assert.deepEqual(plain(bodies(reads)),[['chatPresetHistory','00',0]]);
  await verifyHistory(live,[extra,moved]);
  assert.equal(await h.latest(0),null);
  assert.deepEqual(plain(await h.latest('00')),extra);
});

test('v7 replacement cannot share a commit with local preimages',async()=>{
  const {db,store,lib,tables,h}=await device()();
  await h.append(storedRow(0,0));
  const before=structuredClone(tables),identity=db.identity(),revision=db.revision();
  await assert.rejects(store.save({...lib,chatPresets:[doc()]},null,[],null,null,null,null,[],null,[],true,
    null,null,null,[storedRow(0,'new')]),/资料库已变化/);
  assert.deepEqual(tables,before);assert.equal(db.identity(),identity);assert.equal(db.revision(),revision);
});

test('v7 failed history checks still reject if the transaction completes before abort',async()=>{
  const {db}=await device()(),database=db.database(),transaction=database.transaction.bind(database);
  let aborts=0;
  database.transaction=(name,mode)=>{
    assert.equal(mode,'readonly');
    const tx=transaction(name,mode);
    tx.abort=()=>{aborts++;throw Error('Transaction already finished');};
    return tx;
  };
  await assert.rejects(db.checkChatPresetRevision({seq:-1}),{code:'library-revision'});
  assert.equal(aborts,1);
});

test('history transactions without a live database report storage unavailable',async()=>{
  const {TALibraryDB:db}=runtime(),summary=history.summary(storedRow(0,0));
  for(const action of [()=>db.readChatPresetPage(0),()=>db.latestChatPresetSnapshot(0),
    ()=>db.readChatPresetSnapshot(summary,{}),()=>db.checkChatPresetRevision({}),
    ()=>db.updateChatPresetHistory({snapshots:[],clear:0})])
    await assert.rejects(async()=>action(),{name:'Error',message:'无法打开本机资料库'});
});

test('v7 replacement and merge rebuild local indexes, rehearsal detects lost or corrupt metadata independently',async()=>{
  const {db,h,env,store,tables,databases}=await device()();
  const lib=store.verify({chatPresets:[doc(),doc('00')]}),incoming=withHistory(...Array.from({length:8},(_,i)=>storedRow(0,i)));
  const transfer=async(data,mode)=>store.save(lib,null,[],null,null,null,
    env.TAWorkBackup.transfer(await db.workingState(),data,mode));
  await h.append(storedRow('old','discarded'));
  await transfer(incoming,'replace');
  assert.equal((await h.page('old')).rows.length,0);
  assert.equal((await h.latest(0)).id,7);
  const updated=storedRow(0,'fresh',1);await h.append(updated);
  const merged=env.TAWorkBackup.merge((await db.workingState()).state,incoming,lib,
    new Map([['chatPresets',new Map([['0','00']])]])).state;
  await transfer(merged,'merge');
  assert.equal((await h.latest(0)).id,'fresh');
  const page=await h.page('00');
  assert.equal(page.rows.length,5);
  const copy=await h.load(page.rows[0],page.revision);
  assert.equal(copy.value.id,'00');assert.equal(copy.presetId,'00');
  assert.equal((await db.workingState()).state.chatPresetHistory.snapshots.length,17);
  const verify=env.TARecoveryVerification;
  for(const [i,corrupt] of [null,'chatPresetHistoryMeta','chatPresetHistoryId','chatPresetHistoryLatest'].entries()){
    const rehearsal='quilvori-rehearsal-v1-'+String(i).repeat(32);
    const result=await db.rehearse(rehearsal,lib,incoming,[],()=>{
      if(!corrupt)return;
      const rows=databases.get(rehearsal).tables.library;
      const k=[...rows.keys()].find(name=>JSON.parse(name)[0]===corrupt);
      assert.ok(k);
      if(corrupt==='chatPresetHistoryLatest')rows.set(k,['chatPresetHistoryMeta','0',7,'missing']);
      else rows.delete(k);
    });
    assert.deepEqual(plain(result.state.chatPresetHistory),plain(incoming.chatPresetHistory));
    const report=verify.compare(lib,result.library,{state:incoming,diskState:result.state});
    assert.deepEqual(plain(report.differences.map(d=>d.field)),corrupt?['chatPresetHistoryMeta']:[]);
    assert.equal(JSON.stringify(report).includes('Version 0'),false);
  }
  assert.ok(tables.library.has(key('chatPresetHistoryId','fresh')));
});

test('v7 stores sanitized rows and work state atomically, prunes per-owner limits, and never exports local sync',async()=>{
  const open=device(),{env,store,db,lib,tables,h}=await open();
  const {preset,stripped}=presets.importNativePreset(poisoned().input,{id:0,name:'Sample'});
  lib.chatPresets.push(preset);
  const row=snapshot(preset);
  await saveWithSnapshot(store,lib,row);
  const keys=()=>[...tables.library.keys()].map(k=>JSON.parse(k));
  assert.ok(keys().some(k=>k[0]==='chatPresetHistory' && k[1]==='0' && k[2]===row.id));
  const token=(await db.workingState()).token;
  await h.setLimit('0',1);await h.append(snapshot({...preset,name:'Next'},2));
  assert.notEqual((await db.workingState()).token,token);
  assert.deepEqual((await h.read()).snapshots.map(s=>s.time),[2]);
  assert.ok(keys().some(k=>k[0]==='chatPresetHistoryLimit' && k[1]==='0'));
  const bad=snapshot(preset);bad.value.rawParams.api_key=secret;
  const revision=db.revision();
  await assert.rejects(saveWithSnapshot(store,{...lib,chatPresets:[]},bad));
  assert.equal(db.revision(),revision);
  await assert.rejects(h.append(bad));
  await assert.rejects(db.saveChatPresetSync(0,{nested:{api_key:secret}}));
  await db.saveChatPresetSync(0,{file:'device-only',base:preset});
  assert.equal((await db.readChatPresetSync('0')).file,'device-only');
  const fresh=await open(),disk=await fresh.db.workingState(true);
  assert.equal(disk.library.chatPresets.length,1);
  const packet=env.TAFormats.backupOf(disk.library,disk.state);
  const blob=await env.TAFormats.backupBlob(packet);
  const serialized=await blob.text();
  clean([stripped,serialized,disk.state,disk.library,Object.values(tables).map(t=>[...t])]);
  assert.ok(!serialized.includes('device-only'));
  const restored=await env.TAFormats.readBackupFile(blob);
  assert.deepEqual(plain(restored.workState),plain(disk.state));
  const target='quilvori-rehearsal-v1-'+'0'.repeat(32);
  const readback=await db.rehearse(target,restored.library,restored.workState,[],()=>{});
  const report=await env.TARehearsalReport.report(restored,readback,[],()=>{});
  assert.deepEqual(plain(report.verification.differences),[]);
  assert.equal(report.counts.chatPresets,1);assert.equal(report.counts.chatPresetHistory,1);
  assert.equal(report.counts.chatPresetHistoryLimits,1);
  assert.ok(!JSON.stringify(report).includes(preset.prompts[0].content));
  readback.state.chatPresetHistory.snapshots[0].value.prompts[0].content='Changed';
  readback.state.chatPresetHistory.limits=[];
  const changed=env.TARecoveryVerification.compare(restored.library,readback.library,{state:restored.workState,diskState:readback.state});
  assert.deepEqual(plain(changed.differences.map(d=>d.target.kind)),['chatPresetHistory','chatPresetHistoryLimits']);

  await store.save({...lib,chatPresets:[]});
  assert.equal(await db.readChatPresetSync(0),null);
  await assert.rejects(fresh.h.append(snapshot(preset)),{code:'library-revision'});
  await h.clear(0);
  assert.equal((await db.workingState()).state.chatPresetHistory,undefined);
  await store.save(lib);
  await db.saveChatPresetSync('0',{file:'local'});
  const restore=env.TAWorkBackup.transfer(await db.workingState(),restored.workState,'replace');
  await store.save(lib,null,[],null,null,null,restore);
  assert.equal(await db.readChatPresetSync(0),null);
  assert.deepEqual(plain(await h.read()),plain(restored.workState.chatPresetHistory));
  await db.saveChatPresetSync(0,{file:'local'});
  await store.erase(store.emptyLibrary());
  assert.equal(keys().some(k=>Array.isArray(k) && k[0].startsWith('chatPreset')),false);
  assert.deepEqual(plain((await db.workingState()).state),state());
});

const cloudKeys=['vertexai_region','vertexai_express_project_id','azure_deployment_name','workers_ai_account_id'];
test('ST 1.20.2 request overrides never travel with presets, while the token limit selector round-trips',()=>{
  const {TAStore:store,TAFormats:formats}=runtime();
  for(const mode of ['auto','max_tokens','max_completion_tokens']){
    const raw={prompts:[],openai_token_limit_parameter:mode,additional_parameters:{
      openai:{include_body:secret,exclude_body:[secret],include_headers:{Authorization:secret}}},
      custom_provider_state:{vendor:secret},extensions:{customProviderState:secret,additionalParameters:{x:secret},keep:0}};
    const {preset,stripped}=presets.importNativePreset(raw);
    assert.deepEqual(stripped.map(r=>r.path),['$.additional_parameters','$.custom_provider_state',
      '$.extensions.customProviderState','$.extensions.additionalParameters']);
    assert.deepEqual(presets.exportNativePreset(preset),{prompts:[],prompt_order:[],openai_token_limit_parameter:mode,extensions:{keep:0}});
    clean([preset,stripped]);
  }
  for(const key of ['additional_parameters','custom_provider_state']){
    const old=doc();
    old.rawParams[key]={providers:[{include_body:secret,exclude_body:[secret]}]};
    const packet={atelier:'tavern-atelier',backupVersion:2,library:{chatPresets:[old]},
      workState:withHistory({...snapshot(doc()),value:old})};
    assert.ok(presets.hasSensitiveData(old));
    assert.throws(()=>store.verify(packet.library));
    assert.throws(()=>presets.exportNativePreset(old));
    assert.throws(()=>snapshot(old));
    assert.ok(!Object.hasOwn(presets.stripLegacyCloudFields(old).rawParams,key));
    clean([store.parseSaved(JSON.stringify(packet.library)),formats.readBackup(packet)]);
    for(const poison of [{api_key:secret},{include_headers:secret},{reverse_proxy:secret},'-----BEGIN PRIVATE KEY-----'+secret]){
      old.rawParams[key]={custom_provider_state:[{body:poison}]};
      assert.throws(()=>presets.stripLegacyCloudFields(old));
      assert.throws(()=>store.parseSaved(JSON.stringify(packet.library)));
      assert.throws(()=>formats.readBackup(packet));
    }
  }
});

test('nested request body overrides are private on import and invalid in new writes',()=>{
  const {TAStore:store}=runtime(),stable={u:0,body:'Story',bodyText:'Keep',include_body_text:false};
  for(const [include,exclude] of [['include_body','exclude_body'],['includeBody','excludeBody'],
    ['vendor_include_body','vendor_exclude_body'],['vendorIncludeBody','vendorExcludeBody']]){
    const openai={[include]:'api_key: '+secret,[exclude]:[secret]};
    const raw={prompts:[],extensions:{stable,vendor:{openai}}};
    const {preset,stripped}=presets.importNativePreset(raw);
    assert.deepEqual(stripped,[include,exclude].map(key=>({key,path:'$.extensions.vendor.openai.'+key,reason:'request_body'})));
    assert.equal(presets.hasSensitiveData(raw),true);
    const file=presets.exportNativePreset(preset,{excludeUnsafeExtensions:true});
    assert.equal(presets.hasSensitiveData(file),false);
    assert.deepEqual(file.extensions,{stable,vendor:{openai:{}}});
    clean([preset,stripped,file]);
    const dirty=doc();dirty.rawParams.extensions=raw.extensions;
    assert.deepEqual(presets.diagnose(dirty),['private']);
    assert.throws(()=>store.verify({chatPresets:[dirty]}));
    assert.throws(()=>presets.exportNativePreset(dirty));
    assert.throws(()=>snapshot(dirty));
  }
});

test('old vendor overrides migrate without masking previously forbidden data in a library or snapshot',()=>{
  const {TAStore:store,TAFormats:formats}=runtime(),old=doc(),stable={u:0,body:'Public'};
  const overrides={include_body:'api_key: '+secret,excludeBody:[secret],provider_include_body:secret};
  old.rawParams.extensions={stable,vendor:[overrides]};
  const library={chatPresets:[old]},workState=withHistory({...snapshot(doc()),value:old});
  const packet={atelier:'tavern-atelier',backupVersion:2,library,workState};
  const restored=formats.readBackup(packet);
  for(const value of [store.parseSaved(JSON.stringify(library)).chatPresets[0],restored.library.chatPresets[0],
    restored.workState.chatPresetHistory.snapshots[0].value]){
    assert.deepEqual(plain(value.rawParams.extensions),{stable,vendor:[{}]});
    clean(value);
  }
  for(const poison of [{api_key:secret},{headers:secret},{reverse_proxy:secret},{custom_include_body:secret},
    {customExcludeBody:secret},'-----BEGIN PRIVATE KEY-----'+secret]){
    overrides.include_body=[{nested:poison}];
    assert.throws(()=>presets.stripLegacyCloudFields(old));
    assert.throws(()=>store.parseSaved(JSON.stringify(library)));
    assert.throws(()=>formats.readBackup({...packet,library:{chatPresets:[doc()]}}));
  }
});

function legacyDoc(){
  const value=doc();
  value.rawParams.vertexai_region=secret;
  value.rawParams.extensions={keep:42,rows:[{vertexai_express_project_id:secret}]};
  value.prompts[0].azure_deployment_name=secret;
  value.prompt_order[0].order[0].workers_ai_account_id=secret;
  return value;
}
test('the four device fields migrate only on legacy reads, including embedded snapshots',()=>{
  const {TAStore:store,TAFormats:formats}=runtime(),old=legacyDoc(),before=structuredClone(old);
  const input={...old.rawParams,prompts:old.prompts,prompt_order:old.prompt_order};
  const {preset,stripped}=presets.importNativePreset(input);
  assert.deepEqual(stripped.map(r=>r.key).sort(),[...cloudKeys].sort());
  assert.ok(stripped.every(r=>r.reason==='cloud_config'));
  clean([preset,stripped]);
  assert.ok(presets.hasSensitiveData(old));assert.deepEqual(presets.diagnose(old),['private']);
  assert.throws(()=>store.verify({chatPresets:[old]}));
  assert.throws(()=>formats.backupOf({chatPresets:[old]}));
  assert.throws(()=>snapshot(old));
  const row={...snapshot(doc()),value:old};
  assert.throws(()=>history.normalize(withHistory(row).chatPresetHistory));
  const packet={atelier:'tavern-atelier',backupVersion:2,library:{chatPresets:[old]},workState:withHistory(row)};
  for(const saved of [packet,packet.library,{atelier:packet.atelier,library:packet.library}]){
    const data=formats.readBackup(saved);
    clean(data);
    assert.equal(data.library.chatPresets[0].rawParams.extensions.keep,42);
    if(saved===packet)assert.equal(data.workState.chatPresetHistory.snapshots[0].value.id,0);
  }
  const restored=store.parseSaved(JSON.stringify(packet.library));
  clean(restored);assert.deepEqual(old,before);
  const leaked=[{api_key:secret},{reverse_proxy:secret},{headers:{x:secret}},'-----BEGIN PRIVATE KEY-----'+secret];
  for(const poison of leaked){
    const forged=legacyDoc();forged.rawParams.vertexai_region=poison;
    assert.throws(()=>store.parseSaved(JSON.stringify({chatPresets:[forged]})));
    assert.throws(()=>formats.readBackup({...packet,library:{chatPresets:[forged]}}));
    assert.throws(()=>formats.readBackup({...packet,workState:withHistory({...row,value:forged})}));
  }
});

test('v7 reads old library, history and device-only baseline without allowing a new unclean write',async()=>{
  const open=device(),{store,db,lib,tables}=await open(),value=doc();
  lib.chatPresets=[value];await saveWithSnapshot(store,lib,snapshot(value));
  await db.saveChatPresetSync('0',{file:'local.json',base:value});
  const control=prefix=>[...tables.library].find(([key])=>JSON.parse(key)[0]===prefix)[1];
  control('chatPresetHistory').value=legacyDoc();
  control('chatPresetSync').value.base=legacyDoc();
  control('chatPresetHistory').value.rawParams.additional_parameters={include_body:secret};
  control('chatPresetSync').value.base.rawParams.custom_provider_state={vendor:secret};
  control('chatPresetSync').value.base.rawParams.extensions.vendor={openai:{includeBody:secret,exclude_body:[secret],body:0}};
  const stored=[...tables.libraryRecords.values()].find(row=>row.value?.schemaVersion===1 && row.value.prompts);
  stored.value=legacyDoc();
  const live=await open();
  clean([live.lib,await live.h.read(),await live.db.workingState(true),await live.db.readChatPresetSync(0)]);
  assert.equal((await live.db.readChatPresetSync(0)).base.rawParams.extensions.keep,42);
  assert.deepEqual(plain((await live.db.readChatPresetSync(0)).base.rawParams.extensions.vendor),{openai:{body:0}});
  await live.h.append(snapshot(doc(),4));
  clean(await live.h.read());
  assert.throws(()=>live.store.save({...live.lib,chatPresets:[legacyDoc()]}));
  await assert.rejects(live.h.append({...snapshot(value),value:legacyDoc()}));
  await assert.rejects(live.db.saveChatPresetSync(0,{base:legacyDoc()}));
  control('chatPresetSync').value.base.rawParams.api_key=secret;
  await assert.rejects(live.db.readChatPresetSync('0'));
  control('chatPresetHistory').value.rawParams.headers={};
  await assert.rejects(live.h.read());await assert.rejects(live.db.workingState());
});

async function workerRead(name,packet,live){
  const messages=[];
  const env=vm.createContext({structuredClone,crypto:webcrypto,URL,TextEncoder,TextDecoder,Blob,Response,ReadableStream,
    performance,setTimeout,clearTimeout,postMessage:data=>messages.push(data)});
  env.self=env;
  env.importScripts=(...files)=>{
    for(const file of files)new vm.Script(readFileSync(new URL('../js/'+file,import.meta.url),'utf8'),{filename:file}).runInContext(env);
  };
  env.importScripts(name+'.js');
  const file=new Blob(['\uFEFF',JSON.stringify(packet)]);
  if(name==='backup-preview-worker'){
    if(live){
      env.indexedDB=live.env.indexedDB;env.IDBKeyRange=live.env.IDBKeyRange;
      await env.onmessage({data:{id:1,method:'prepare',args:[file,{indexed:true,revision:live.db.revision()},false]}});
      return messages.at(-1);
    }
    await env.onmessage({data:{id:1,method:'prepare',args:[file,{},true]}});
    if(!messages.at(-1).error)await env.onmessage({data:{id:2,method:'work',args:[]}});
  }else{
    const deviceDB=await device()();
    env.TALibraryDB.rehearse=deviceDB.db.rehearse;
    await env.onmessage({data:{file,name:'quilvori-rehearsal-v1-'+'a'.repeat(32)}});
  }
  return messages.at(-1);
}
test('backup preview worker inspects an existing unindexed v7 profile entirely read-only',async()=>{
  const live=await device()(),{lib,env,tables,reads,writes}=live;
  const stored=storedRow(0,'legacy');stored.value=legacyDoc();
  tables.library.set(key('chatPresetHistory','0','legacy'),stored);
  const packet=env.TAFormats.backupOf(lib,withHistory(storedRow(0,'incoming')));
  reads.length=writes.length=0;
  const result=await workerRead('backup-preview-worker',packet,live);
  assert.equal(result.error,undefined);assert.equal(result.value.mergeError,'');
  assert.ok(result.value.localCounts);
  assert.equal(bodies(reads).length,1);
  assert.equal(writes.length,0);
  assert.ok(!tables.library.has(key('chatPresetHistoryMeta','0',7,'legacy')));
  clean(result);
});
for(const name of ['backup-preview-worker','rehearsal-worker'])test(name+' migrates library and history but rejects forged values',async()=>{
  const packet={atelier:'tavern-atelier',backupVersion:2,library:{chatPresets:[legacyDoc()]},
    workState:withHistory({...snapshot(doc()),value:legacyDoc()})};
  const message=await workerRead(name,packet);
  assert.equal(message.error,undefined);
  clean(message);
  if(message.report){
    assert.equal(message.report.counts.chatPresetHistory,1);
    assert.deepEqual(plain(message.report.verification.differences),[]);
  }else{
    assert.equal(message.value.library.chatPresets[0].id,0);
    assert.equal(message.value.workState.chatPresetHistory.snapshots[0].value.rawParams.extensions.keep,42);
  }
  for(const item of [packet.library.chatPresets[0],packet.workState.chatPresetHistory.snapshots[0].value]){
    item.rawParams.reverse_proxy=secret;
    const failed=await workerRead(name,packet);
    assert.ok(failed.error);clean(failed);
    delete item.rawParams.reverse_proxy;
  }
});

test('native sharing hides private IDs in all scopes and flags copied, grouped and opaque assets without touching the manuscript',()=>{
  const input={temperature:0,other:{copy:'text '+secret},extensions:{
    groups:{vendor:{nested:secret}},opaque:'x'.repeat(270000),safe:{custom:42},
    quilvori_preset_ui:{version:1,groups:[{identifiers:[0,'00']}]}},
    prompts:[{identifier:0,content:secret},{identifier:'00',content:'visible',vendor:[{copy:secret}]}],
    prompt_order:[{character_id:0,extra:secret,order:[{identifier:'0'},{identifier:'00',vendor:secret},{identifier:0}]},
      {character_id:'00',order:[{identifier:0}]}]};
  const {preset}=presets.importNativePreset(input,{id:0});
  assert.deepEqual(presets.exportNativePreset(preset),input);
  preset.meta.noSendIdentifiers=['0'];preset.meta.notes=secret;
  const before=structuredClone(preset),out=presets.exportNativePreset(preset);
  assert.deepEqual(out.prompts.map(p=>p.identifier),['00']);
  assert.deepEqual(out.prompt_order.map(s=>s.order.map(r=>r.identifier)),[['00'],[]]);
  const report=presets.inspectExportPrivacy(preset);
  assert.equal(report.privateCount,1);
  assert.deepEqual(report.removed.map(r=>r.path).sort(),['$.extensions.groups','$.extensions.opaque',
    '$.extensions.quilvori_preset_ui','$.other','$.prompts[0].vendor','$.prompt_order[0].extra',
    '$.prompt_order[0].order[0].vendor'].sort());
  const safe=presets.exportNativePreset(preset,{excludeUnsafeExtensions:true});
  clean([report,safe]);assert.deepEqual(safe.extensions,{safe:{custom:42}});
  assert.deepEqual(presets.exportNativePreset(preset,{includePrivate:'false'}),out);
  assert.equal(safe.temperature,0);assert.equal(safe.prompts[0].content,'visible');
  assert.deepEqual(presets.exportNativePreset(preset,{includePrivate:true}),input);
  assert.deepEqual(preset,before);
  const {TAFormats:formats}=runtime();
  const packet=formats.backupOf({chatPresets:[preset]},withHistory(snapshot(preset)));
  assert.equal(packet.backupVersion,2);assert.equal(packet.workState.chatPresetHistory.version,1);
  const restored=formats.readBackup(packet);
  assert.deepEqual(plain(restored.library.chatPresets[0]),preset);
  assert.deepEqual(plain(restored.workState.chatPresetHistory.snapshots[0].value),preset);
});

for(const body of ['0','1','a','normal','TODO','1234567','12345678','短秘密','四字私密','private\r\n"paragraph"'])
  test('safe sharing distinguishes private copies from public fields and array indices for '+JSON.stringify(body),()=>{
    const prompt={identifier:'00',name:body,role:'system',content:'Public',marker:false,enabled:true,
      system_prompt:true,forbid_overrides:false,injection_position:0,injection_depth:1,injection_order:10,
      injection_trigger:['normal']};
    const kept={regex_scripts:[{name:'normal mode',findRegex:'a{0,1}'},{name:'TODO item'}],
      baibaiToolkit:{regexGroups:[[0,1],['00']]},unrelated:[{normalCase:true}]};
    const embedded='prefix '+body+' suffix',escaped=JSON.stringify({body});
    const {preset}=presets.importNativePreset({wi_format:'{0}',new_chat_prompt:'Start a normal chat. TODO 1',
      extensions:{...kept,exact:['  '+body+'  '],keyCopy:{[body]:true},embedded,escaped,embeddedKey:{[embedded]:1},
        quilvori_preset_ui:{version:1,groups:[{members:[0]}]}},
      prompts:[{identifier:'0',content:body},prompt],prompt_order:[{character_id:0,order:[{identifier:0},{identifier:'00'}]}]});
    preset.meta.noSendIdentifiers=[0];
    const safe=presets.exportNativePreset(preset,{excludeUnsafeExtensions:true});
    assert.equal(safe.wi_format,'{0}');
    assert.equal(safe.new_chat_prompt,'Start a normal chat. TODO 1');
    assert.deepEqual(safe.prompts,[prompt]);
    assert.deepEqual(safe.extensions,Buffer.byteLength(body)>=8?kept:{...kept,embedded,escaped,embeddedKey:{[embedded]:1}});
    const removed=presets.inspectExportPrivacy(preset).removed;
    assert.equal(removed.find(r=>r.key==='quilvori_preset_ui').reason,'private_reference');
    assert.ok(removed.filter(r=>r.key!=='quilvori_preset_ui').every(r=>r.reason==='private_copy'));
  });

test('every grouped shortcut ID list participates in safe export, including an otherwise unused allowlist',()=>{
  for(const field of ['toggleableIdentifiers','members','enable','disable','identifiers','identifier','promptIds']){
    const section={scopeId:'00',groups:[],presets:[],toggleableIdentifiers:[]};
    if(field==='toggleableIdentifiers')section[field]=['0'];
    else if(field==='enable' || field==='disable')
      section.presets.push({id:'00',name:'Mode',enable:[],disable:[],[field]:['0']});
    else section.groups.push({id:'00',name:'Group',[field]:field==='identifier'?'0':['0']});
    const raw={extensions:{other:{version:1},quilvori_preset_ui:{version:1,scopes:[section]}},
      prompts:[{identifier:0,content:'private body'},{identifier:'00',content:'visible'}],
      prompt_order:[{character_id:'00',order:[{identifier:0},{identifier:'00'}]}]};
    const {preset}=presets.importNativePreset(raw);
    preset.meta.noSendIdentifiers=[0];
    assert.deepEqual(presets.inspectExportPrivacy(preset).removed,
      [{key:'quilvori_preset_ui',path:'$.extensions.quilvori_preset_ui',reason:'private_reference'}],field);
    const exported=presets.exportNativePreset(preset,{excludeUnsafeExtensions:true});
    assert.deepEqual(exported.extensions,{other:{version:1}});
    assert.deepEqual(exported.prompts,[raw.prompts[1]]);
    assert.deepEqual(presets.exportNativePreset(preset,{includePrivate:true}),raw);
  }
});

test('private inspection recognizes embedded JSON copies and keeps unrelated group and version numbers',()=>{
  const body='private\n"paragraph"',group={version:1,groups:[{id:0,identifiers:['00']}]};
  const {preset}=presets.importNativePreset({extensions:{quilvori_preset_ui:group,copy:JSON.stringify({body})},
    prompts:[{identifier:0,content:body},{identifier:'00',content:'public'}]});
  preset.meta.noSendIdentifiers=['0'];
  assert.deepEqual(presets.exportNativePreset(preset,{excludeUnsafeExtensions:true}).extensions,{quilvori_preset_ui:group});
});

test('detects standalone scripts without exposing code and offers lossless or script-free native assets',()=>{
  const code='throw Error("must stay text")',script={type:'script',id:0,name:'星',content:code,button:{buttons:[]}};
  const info=presets.classifyImport(script);
  assert.deepEqual(info,{kind:'script',name:'星',type:'script',bytes:Buffer.byteLength(JSON.stringify(script))});
  assert.throws(()=>presets.importNativePreset({...script,prompts:[]}));
  for(const item of [null,{},false,[],{prompts:[{}]}])assert.equal(presets.classifyImport(item).kind,'invalid');
  const kept={regex_scripts:[{name:'keep'}],baibaiToolkit:{regexGroups:[0]},other:{nested:[0,null,'']}},
    scripts=[script,{...script,content:'x'.repeat(3*1024*1024)}];
  const input={temperature:0.2,prompts:[{identifier:0,content:'visible'},{identifier:'00',content:'hidden'},
    {identifier:'chatHistory',marker:true},{identifier:'conditional',content:'later',injection_trigger:['swipe']}],
    prompt_order:[{character_id:0,order:[{identifier:'0'},{identifier:'00',enabled:false},
      {identifier:'chatHistory'},{identifier:'conditional'}]}],extensions:{...kept,tavern_helper:{scripts,variables:{}},
      TavernHelper_scripts:[script],transam_console:{settings:{a:1}}}};
  const full=presets.classifyImport(input);
  assert.equal(full.kind,'preset');assert.equal(full.active,1);assert.equal(full.regex,1);
  assert.equal(full.scripts[0].count,2);assert.ok(full.scripts[0].bytes>3*1024*1024);
  assert.equal(full.scripts[1].count,1);assert.equal(full.scripts.length,3);
  const copy=presets.stripExtensionScripts(full.preset);
  assert.deepEqual(copy.removed,full.scripts);assert.ok(presets.valid(copy.preset));
  for(const output of [presets.exportNativePreset(copy.preset),presets.exportNativePreset(full.preset,{stripScripts:true})])
    assert.deepEqual(output,{...input,extensions:kept});
  assert.deepEqual(presets.exportNativePreset(full.preset),input);
});

test('legacy presets stay sparse and local template links never enter native JSON',()=>{
  const source=doc(),app=runtime();
  const vendor={realmweave_category:'coast',quilvori_source:{id:0},quilvori_story:{unknown:['00',false]}};
  source.rawParams.extensions=vendor;
  assert.equal(presets.valid(source),true);
  const legacy=app.TAStore.normalize({chatPresets:[plain(source)]}).chatPresets[0];
  assert.deepEqual(plain(legacy),source);
  for(const key of ['isTemplate','templateSummary','linkedWorks'])assert.ok(!Object.hasOwn(legacy.meta,key));
  const linkedWorks={characterIds:[0,'00'],worldBookIds:['0','00'],personaIds:Array.from({length:32},(_,i)=>i)};
  Object.assign(source.meta,{isTemplate:false,templateSummary:'月'.repeat(398)+'🌙',linkedWorks});
  assert.deepEqual(presets.diagnose(source),[]);
  assert.deepEqual(plain(app.TAStore.normalize({chatPresets:[source]}).chatPresets[0].meta.linkedWorks),linkedWorks);
  const raw=presets.exportNativePreset(source);
  assert.deepEqual(raw,presets.exportNativePreset(legacy));
  assert.deepEqual(raw.extensions,vendor);
  assert.deepEqual(presets.exportNativePreset(presets.importNativePreset(raw).preset).extensions,vendor);
});

test('template metadata rejects malformed text, credentials, reserved IDs, duplicates and unknown keys',()=>{
  const source=doc(),app=runtime();
  const broken=[{isTemplate:1},{isTemplate:'true'},{isTemplate:null},
    ...[{},null,'x'.repeat(401),'a\ud800','\udfff','-----BEGIN PRIVATE KEY-----','apiKey = secret','Bearer secret']
      .map(templateSummary=>({templateSummary})),
    ...[null,[],{cards:[]},{constructor:[]},{characterIds:0},{worldBookIds:[0,'0']},{personaIds:[0,0]},
      {personaIds:Array.from({length:33},(_,i)=>i)},...['prototype','__proto__','constructor',' ',null,1.2,{},false]
        .map(id=>({characterIds:[id]}))].map(linkedWorks=>({linkedWorks}))];
  for(const patch of broken){
    const value={...source,meta:{...source.meta,...patch}};
    assert.equal(presets.valid(value),false,JSON.stringify(patch));
    assert.throws(()=>app.TAStore.normalize({chatPresets:[value]}));
    assert.throws(()=>presets.exportNativePreset(value));
  }
});

test('narrative headings and token counts are text, while credential assignments and structured secret keys stay private',()=>{
  const source=doc();
  for(const value of ['Secret: She forged the seal.','Password: open sesame','Token: silver coin',
    'max token: 800','建议 token: 500 以内','Authorization: the council approved the trip.']){
    assert.equal(presets.safeLocalText(value),true,value);
    source.meta.templateSummary=value;
    assert.ok(presets.valid(source),value);
  }
  for(const value of ['-----BEGIN PRIVATE KEY-----','Bearer fixture','sk-abcdefghijk','ghp_abcdefghijk','AIzaabcdefghijk',
    'apiKey = fixture','api_key="fixture"','access_token=fixture','refresh-token: fixture','auth_token=fixture',
    'private_key=fixture','secret_key=fixture','"client_secret": "fixture"','passwd: fixture','x\u0001','x\udfff']){
    assert.equal(presets.safeLocalText(value),false,value);
    source.meta.templateSummary=value;
    assert.equal(presets.valid(source),false,value);
  }
  for(const key of ['secret','password','token','authorization','apiKey','access_token','auth_token','client_secret'])
    assert.equal(presets.hasSensitiveData({nested:{[key]:'fixture'}}),true,key);
});
