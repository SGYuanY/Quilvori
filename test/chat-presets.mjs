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
  const storage=new Map(),databases=new Map();
  function database(name){
    const tables=Object.fromEntries(['library','libraryRecords','drafts','versions','versionInfo','versionLimits',
      'creationRecords','creationSessions'].map(key=>[key,new Map()]));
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
        function entries(range){
          return [...rows()].map(([k,v])=>[JSON.parse(k),v]).filter(([k])=>!range || Array.isArray(k) && k[0]===range.prefix);
        }
        function put(row,key=row.key ?? row.id){
          const copy=structuredClone(row);return request(()=>rows().set(JSON.stringify(key),copy).size);
        }
        function cursor(range){
          const r={};
          jobs.push(()=>{
            const list=entries(range);
            function advance(){
              const pair=list.shift();
              r.result=pair?{key:pair[0],value:structuredClone(pair[1]),continue:()=>jobs.push(advance)}:null;
              r.onsuccess();
            }
            advance();
          });
          return r;
        }
        return {put,add:put,openKeyCursor:cursor,openCursor:cursor,clear:()=>request(()=>rows().clear()),
          get:key=>request(()=>rows().get(JSON.stringify(key))),getKey:key=>request(()=>rows().has(JSON.stringify(key))?key:undefined),
          getAll:range=>request(()=>entries(range).map(([,v])=>v)),getAllKeys:range=>request(()=>entries(range).map(([k])=>k)),
          delete:key=>request(()=>{
            if(key.prefix)for(const [id] of entries(key))rows().delete(JSON.stringify(id));
            else rows().delete(JSON.stringify(key));
          })};
      }};
      setImmediate(()=>{
        for(const table of names)pending[table]=structuredClone(tables[table]);
        while(!aborted && jobs.length)jobs.shift()();
        if(aborted)return tx.onabort();
        if(mode==='readwrite')Object.assign(tables,pending);
        tx.oncomplete?.();
      });
      return tx;
    }};
  }
  const indexedDB={open(name,version){
    assert.equal(version,7);
    if(!databases.has(name))databases.set(name,database(name));
    const req={result:databases.get(name)};setImmediate(()=>req.onsuccess());return req;
  }};
  return async()=>{
    const localStorage={getItem:k=>storage.get(k) ?? null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
    const env=runtime({indexedDB,localStorage,IDBKeyRange:{bound:([prefix])=>({prefix})}});
    const {TAStore:store,TALibraryDB:db}=env;
    if(!storage.has(store.KEY))storage.set(store.KEY,JSON.stringify(store.emptyLibrary()));
    let loaded;
    env.TAUI={mount:(_,result)=>{loaded=result;}};
    await db.start({});
    assert.ok(loaded.library,loaded.message);
    return {env,store,db,lib:loaded.library,tables:db.database().tables,h:env.TAChatPresetHistory};
  };
}
const saveWithSnapshot=(store,lib,row)=>store.save(lib,null,[],null,null,null,null,[],null,[],false,null,null,null,[row]);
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
  const stored=[...tables.libraryRecords.values()].find(row=>row.value?.schemaVersion===1 && row.value.prompts);
  stored.value=legacyDoc();
  const live=await open();
  clean([live.lib,await live.h.read(),await live.db.workingState(true),await live.db.readChatPresetSync(0)]);
  assert.equal((await live.db.readChatPresetSync(0)).base.rawParams.extensions.keep,42);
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

async function workerRead(name,packet){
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
    await env.onmessage({data:{id:1,method:'prepare',args:[file,{},true]}});
    if(!messages.at(-1).error)await env.onmessage({data:{id:2,method:'work',args:[]}});
  }else{
    const deviceDB=await device()();
    env.TALibraryDB.rehearse=deviceDB.db.rehearse;
    await env.onmessage({data:{file,name:'quilvori-rehearsal-v1-'+'a'.repeat(32)}});
  }
  return messages.at(-1);
}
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
