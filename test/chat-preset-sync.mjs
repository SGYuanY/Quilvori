import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import native from '../js/chat-presets.js';
import desktop from '../electron/st-sync.js';

const {TAChatPresets:core,TAChatPresetSync:sync}=native;
const raw=()=>({temperature:1,top_p:0.9,retained:{x:1,y:2},prompts:[
  {identifier:0,name:'Opening',content:'original'},{identifier:'00',content:'other'}],
  prompt_order:[{character_id:0,order:[{identifier:'0'},{identifier:'00'}]},
    {character_id:'00',order:[{identifier:'00',enabled:true}]}]});
const original=()=>core.importNativePreset(raw(),{id:0}).preset;
test('parameter, prompt and scope comparisons are three-way, order-aware and ID-compatible',()=>{
  const base=original(),local=structuredClone(base),disk=structuredClone(base);
  disk.prompts[0].identifier='0';disk.prompt_order[0].character_id='0';
  disk.prompt_order[0].order[0].identifier=0;
  disk.rawParams.retained={y:2,x:1};
  assert.deepEqual(sync.plan(local,disk,base).changes,[]);
  local.rawParams.temperature=0.5;disk.rawParams.temperature=0.25;
  delete local.rawParams.top_p;disk.rawParams.min_p=0;
  local.prompts[0].content='local';disk.prompts[0].content='disk';
  disk.prompts[1].content='00 on disk';
  local.prompt_order[0].order.reverse();disk.prompt_order[0].order[0].enabled=false;
  disk.prompt_order.pop();local.meta.noSendIdentifiers=['0'];
  const plan=sync.plan(local,disk,base);
  assert.deepEqual(Object.fromEntries(plan.changes.map(c=>[c.key,c.kind])),{
    'rawParams/temperature':'conflict','rawParams/top_p':'local','rawParams/min_p':'disk',
    'prompts/0':'conflict','prompts/00':'disk','prompt_order/0':'conflict','prompt_order/00':'disk',
  });
  const choices={'prompts/0':'disk','rawParams/temperature':'local'};
  assert.throws(()=>sync.merge(plan,choices),{code:'sync.unresolved'});
  const next=sync.merge(plan,{...choices,'prompt_order/0':'local'});
  assert.ok(core.valid(next));assert.ok(!core.hasSensitiveData(next));
  assert.deepEqual(next.rawParams,{temperature:0.5,min_p:0,retained:{x:1,y:2}});
  assert.deepEqual(next.prompts,disk.prompts);
  assert.deepEqual(next.prompt_order,[local.prompt_order[0]]);
  assert.deepEqual(next.meta.noSendIdentifiers,['0']);
  assert.equal(local.prompts[0].content,'local');
  const other=sync.merge(plan,{'prompts/0':'local','rawParams/temperature':'disk','prompt_order/0':'disk'});
  assert.equal(other.prompts[0].content,'local');
  assert.deepEqual(other.prompt_order,disk.prompt_order);
  local.meta.lockedIdentifiers=[0];
  assert.throws(()=>sync.merge(sync.plan(local,disk,base),{...choices,'prompt_order/0':'local'}),{code:'chatPreset.locked'});
  disk.rawParams.api_key='DEVICE_KEY';
  assert.throws(()=>sync.plan(local,disk,base),{code:'chatPreset.invalid'});
});

function extended(value){
  const doc=original();
  if(value!==undefined)doc.rawParams.extensions=value;
  return doc;
}
test('extension addresses do not collide with literal slashes or empty strings and never split array members',()=>{
  const base=extended({'vendor/ns':[0,'00'],'':0,x:0,v:{a:0,b:1},nested:[{a:1},{b:2}]});
  base.rawParams['extensions/x']=1;base.rawParams['vendor/ns']=true;
  const local=structuredClone(base),disk=structuredClone(base);
  local.rawParams.extensions.x=1;
  local.rawParams.extensions.v={b:1,a:0};
  disk.rawParams['extensions/x']=2;disk.rawParams['vendor/ns']=false;
  disk.rawParams.extensions['vendor/ns'].reverse();disk.rawParams.extensions.nested.reverse();
  delete disk.rawParams.extensions[''];
  const preview=sync.plan(local,disk,base);
  assert.deepEqual(preview.changes.map(c=>c.path),[
    ['rawParams','extensions/x'],['rawParams','vendor/ns'],['rawParams','extensions','vendor/ns'],
    ['rawParams','extensions',''],['rawParams','extensions','x'],['rawParams','extensions','nested'],
  ]);
  assert.equal(new Set(preview.changes.map(c=>c.key)).size,6);
  assert.equal(preview.changes[4].key,'rawParams/extensions/x');
  const expected=structuredClone(disk.rawParams);
  expected.extensions.x=1;
  assert.deepEqual(sync.merge(preview).rawParams,expected);
  const choices=Object.fromEntries(preview.changes.map(c=>[c.key,c.path.length===2?'local':'disk']));
  const next=sync.merge(preview,choices);
  assert.equal(next.rawParams['extensions/x'],1);
  assert.deepEqual(next.rawParams.extensions,disk.rawParams.extensions);
});

test('presence bits distinguish missing, null, empty containers and removal of the last child',()=>{
  for(const before of [undefined,null,{},[],0,false,'',{key:null}]){
    for(const after of [undefined,null,{},[],0,false,'',{key:null}]){
      const local=extended(before),disk=extended(after);
      const plan=sync.plan(local,disk,local);
      const same=JSON.stringify(before)===JSON.stringify(after);
      assert.equal(plan.changes.length,same?0:1);
      if(!same){
        const [c]=plan.changes;
        const child=[before,after].some(x=>x?.key===null) &&
          [before,after].every(x=>x===undefined || x && typeof x==='object' && !Array.isArray(x));
        assert.deepEqual(c.path,child?['rawParams','extensions','key']:['rawParams','extensions']);
        assert.deepEqual([c.localPresent,c.diskPresent,c.basePresent],
          [before,after,before].map(v=>child?v?.key===null:v!==undefined));
        assert.equal(c.kind,'disk');
        assert.deepEqual(sync.merge(plan,{[c.key]:'local'}),local);
      }
      assert.deepEqual(sync.merge(plan).rawParams,disk.rawParams);
    }
  }
  const base=extended({a:null,b:[]}),local=extended({a:{},b:[]});
  for(const value of [null,[],false,1,'vendor']){
    const plan=sync.plan(local,extended(value),base);
    assert.deepEqual(plan.changes.map(c=>[c.key,c.kind]),[['rawParams/extensions','conflict']]);
    assert.throws(()=>sync.merge(plan),{code:'sync.unresolved'});
    assert.deepEqual(sync.merge(plan,{'rawParams/extensions':'disk'}).rawParams.extensions,value);
  }
  const parent=sync.plan(extended({x:1}),extended({x:2}),extended([]));
  assert.equal(parent.changes[0].key,'rawParams/extensions');
  const empty=sync.plan(extended({}),extended(),base);
  assert.deepEqual(empty.changes.map(c=>c.key),['rawParams/extensions']);
  assert.equal(Object.hasOwn(sync.merge(empty,{'rawParams/extensions':'disk'}).rawParams,'extensions'),false);
});

test('two-way migration never chooses unilateral additions or deletions, even on locked IDs',()=>{
  const local=extended({local:null}),disk=extended({remote:[]});
  delete local.rawParams.top_p;delete disk.rawParams.temperature;
  local.prompts.pop();disk.prompts.shift();local.prompt_order.pop();disk.prompt_order.shift();
  disk.meta.activeScopeId='00';
  local.meta.lockedIdentifiers=[0];
  const preview=sync.plan(local,disk,null);
  assert.equal(preview.changes.length,8);
  for(const change of preview.changes){
    assert.equal(change.kind,'conflict');
    assert.equal(change.basePresent,false);
    assert.notEqual(change.localPresent,change.diskPresent);
    const all=Object.fromEntries(preview.changes.map(c=>[c.key,'local']));
    assert.deepEqual(sync.merge(preview,all),local);
    delete all[change.key];assert.throws(()=>sync.merge(preview,all),{code:'sync.unresolved'});
    if(change.locked)assert.throws(()=>sync.merge(preview,{...all,[change.key]:'disk'}),{code:'chatPreset.locked'});
  }
});

test('public projection protects just the omitted children, including helper scripts and private group references',()=>{
  for(const stripScripts of [true,false]){
    const local=privatePreset();
    local.rawParams.extensions.quilvori_preset_ui={version:1,scopes:[{scopeId:0,toggleableIdentifiers:[0]}]};
    const binding=sync.binding(local,core.exportNativePreset(local,{excludeUnsafeExtensions:true,stripScripts}),{stripScripts});
    const disk=structuredClone(binding.base);
    assert.deepEqual(disk.rawParams.extensions,{keep:1});
    disk.rawParams.extensions={keep:2,copy:'new',tavern_helper:null,quilvori_preset_ui:{}};
    const plan=sync.plan(local,disk,binding.base,binding);
    const protectedRows=plan.changes.filter(c=>c.protection==='omitted');
    assert.deepEqual(protectedRows.map(c=>c.id),['copy','tavern_helper','quilvori_preset_ui']);
    assert.ok(protectedRows.every(c=>c.kind==='conflict' && c.path.length===3 && c.localPresent && !c.basePresent));
    assert.equal(plan.changes.find(c=>c.id==='keep').kind,'disk');
    assert.throws(()=>sync.merge(plan),{code:'sync.unresolved'});
    const choices=Object.fromEntries(protectedRows.map(c=>[c.key,'local']));
    const next=sync.merge(plan,choices);
    assert.deepEqual(next.rawParams.extensions,{...local.rawParams.extensions,keep:2});
    assert.deepEqual(sync.merge(plan,{...choices,'rawParams/extensions/copy':'disk'}).rawParams.extensions,
      {...next.rawParams.extensions,copy:'new'});
  }
  const local=extended({keep:1,tavern_helper:['x']});
  const options={stripScripts:true},base=core.stripExtensionScripts(local).preset;
  const disk=extended({keep:3,tavern_helper:['y']});
  const preview=sync.plan(local,disk,base,options);
  assert.equal(preview.changes.find(c=>c.id==='tavern_helper').protection,'omitted');
  assert.deepEqual(sync.merge(preview,{'rawParams/extensions/tavern_helper':'local'}).rawParams.extensions,
    {keep:3,tavern_helper:['x']});
});

test('20 MiB unchanged extension has no body in the change list and survives migration',t=>{
  const payload='x'.repeat(20*1024*1024),local=extended({payload,changed:1});
  const disk=extended({payload,changed:2});
  const start=performance.now(),rss=process.memoryUsage().rss;
  const preview=sync.plan(local,disk,local);
  const middle=performance.now();
  const next=sync.merge(preview),end=performance.now();
  t.diagnostic('20 MiB plan '+Math.round(middle-start)+' ms, merge '+Math.round(end-middle)+
    ' ms, RSS delta '+Math.round((process.memoryUsage().rss-rss)/1048576)+' MiB');
  assert.deepEqual(preview.changes.map(c=>c.path),[['rawParams','extensions','changed']]);
  assert.ok(JSON.stringify(preview.changes).length<1024);
  assert.equal(next.rawParams.extensions.payload,payload);
  assert.equal(next.rawParams.extensions.changed,2);
  assert.equal(local.rawParams.extensions.changed,1);
});

test('unchanged orders still expose shared impacts, broken references and optional non-destructive cleanup',()=>{
  const config={version:1,vendor:[1],scopes:[
    {scopeId:'0',extra:1,toggleableIdentifiers:[0,'00'],groups:[{id:0,name:'Both',members:['0','00'],unknown:42}],
      presets:[{id:0,name:'Mixed',enable:[0],disable:['00']}]},
    {scopeId:42,toggleableIdentifiers:[],groups:[],presets:[]},
  ]};
  const local=extended({quilvori_preset_ui:config,unknown:[1,0]});
  const disk=structuredClone(local);disk.prompts.pop();
  const preview=sync.plan(local,disk,local);
  assert.deepEqual(preview.changes.map(c=>[c.key,c.affectedScopes]),[['prompts/00',[0,'00']]]);
  const next=sync.merge(preview);
  const issues=sync.auditReferences(next);
  assert.deepEqual(issues.map(r=>r.field),['order','order','toggleableIdentifiers','members','disable','scope']);
  const cleaned=sync.cleanReferences(next),scope=cleaned.rawParams.extensions.quilvori_preset_ui.scopes[0];
  assert.deepEqual(scope.groups,[{id:0,name:'Both',members:['0'],unknown:42}]);
  assert.deepEqual(scope.presets,[{id:0,name:'Mixed',enable:[0],disable:[]}]);
  assert.deepEqual(scope.toggleableIdentifiers,[0]);assert.equal(scope.extra,1);
  assert.deepEqual(cleaned.rawParams.extensions.unknown,[1,0]);
  assert.deepEqual(cleaned.prompt_order.map(s=>s.order),[[{identifier:'0'}],[]]);
  assert.deepEqual(sync.auditReferences(cleaned),[]);
  assert.deepEqual(next.rawParams.extensions.quilvori_preset_ui,config);
  for(const extra of [{marker:true},{content:' ',name:'━━ Divider'}]){
    const retyped=structuredClone(cleaned);Object.assign(retyped.prompts[0],extra);
    assert.deepEqual(sync.auditReferences(retyped).map(r=>r.reason),['fixed','fixed','fixed']);
    const safe=sync.cleanReferences(retyped);
    assert.deepEqual(safe.prompt_order,retyped.prompt_order);
    assert.deepEqual(safe.rawParams.extensions.quilvori_preset_ui.scopes[0],{scopeId:'0',extra:1,groups:[],presets:[],toggleableIdentifiers:[]});
  }
  const future=structuredClone(next);future.rawParams.extensions.quilvori_preset_ui.version=2;
  assert.deepEqual(sync.cleanReferences(future).rawParams,future.rawParams);
});

test('a deleted scope produces one warning and cleanup drops only its configuration',()=>{
  const removed={scopeId:'0',toggleableIdentifiers:[0,'00'],
    groups:[{id:0,name:'Both',members:['0','00']}],
    presets:[{id:0,name:'Switch',enable:[0],disable:['00']}]};
  const live={scopeId:'00',toggleableIdentifiers:['00'],groups:[],presets:[],vendor:[0]};
  const local=extended({quilvori_preset_ui:{version:1,scopes:[removed,live]}});
  const disk=structuredClone(local);
  disk.prompt_order.shift();disk.meta.activeScopeId='00';
  const next=sync.merge(sync.plan(local,disk,local));
  assert.deepEqual(sync.auditReferences(next),[{scopeId:'0',field:'scope',reason:'scope'}]);
  const cleaned=sync.cleanReferences(next);
  assert.deepEqual(cleaned.rawParams.extensions.quilvori_preset_ui.scopes,[live]);
  assert.deepEqual(sync.auditReferences(cleaned),[]);
  assert.deepEqual(next.rawParams,local.rawParams);
  // Block 0 exists but is not listed in the remaining scope.
  cleaned.rawParams.extensions.quilvori_preset_ui.scopes[0].toggleableIdentifiers.push(0);
  assert.deepEqual(sync.auditReferences(cleaned).map(r=>[r.scopeId,r.field,r.identifier,r.reason]),
    [['00','toggleableIdentifiers',0,'unlisted']]);
  assert.deepEqual(sync.cleanReferences(cleaned).rawParams.extensions.quilvori_preset_ui.scopes,[live]);
});

const file='Rain.json';
const ok=result=>{assert.equal(result.ok,true,JSON.stringify(result));return result;};
const clean=result=>{assert.doesNotMatch(JSON.stringify(result),/DEVICE_/);return ok(result);};
async function profile(t,folder=true){
  const parent=await fs.realpath(os.tmpdir()),root=await fs.mkdtemp(path.join(parent,'quilvori-native-'));
  t.after(async()=>{
    const actual=await fs.realpath(root);
    assert.equal(path.dirname(actual),parent);assert.match(path.basename(actual),/^quilvori-native-/);
    await fs.rm(actual,{recursive:true,force:true,maxRetries:4,retryDelay:100});
  });
  const target=path.join(root,'data','reader'),dir=path.join(target,'OpenAI Settings'),name=path.join(dir,file);
  await fs.mkdir(path.join(target,'characters'),{recursive:true});
  await fs.writeFile(path.join(target,'settings.json'),'{"other":"DEVICE_SETTINGS"}');
  if(folder)await fs.mkdir(dir);
  const sync=desktop.createSync(path.join(root,'userData'));
  return {root,dir,target,name,sync,read:()=>sync.readPreset(target,file)};
}
test('readPreset enforces a single .json filename, regular file identity, size and safe parent directories',async t=>{
  const {root,dir,name,sync,target,read}=await profile(t);
  for(const path of ['../settings.json','..\\settings.json','a/b.json','a\\b.json','x.txt','',0,null,'Rain.json:stream.json'])
    assert.equal((await sync.readPreset(target,path)).ok,false,String(path));
  await fs.writeFile(name,'{"api_key":"DEVICE_BAD"}');
  assert.equal((await read()).code,'invalid-preset');
  await fs.truncate(name,16*1024*1024+1);
  assert.equal((await read()).code,'size');
  await fs.writeFile(name,JSON.stringify(raw()));
  await fs.link(name,path.join(dir,'alias.json'));
  assert.equal((await read()).code,'unsafe-path');
  const outside=path.join(root,'elsewhere');
  await fs.rename(dir,outside);
  await fs.symlink(outside,dir,process.platform==='win32'?'junction':'dir');
  assert.equal((await read()).code,'unsafe-path');
});
test('a confirmed create is exclusive and rollback removes only its own new file',async t=>{
  const {sync,target,name,read}=await profile(t,false);
  const payload={mode:'create',presetFile:file,preset:original()};
  const plan=clean(await sync.planNativePreset(target,payload));
  assert.equal(plan.hash,null);await assert.rejects(fs.access(name),{code:'ENOENT'});
  const result=clean(await sync.applyNativePreset(target,payload,plan));
  assert.equal(result.count,1);assert.deepEqual(clean(await read()).preset,raw());
  assert.equal((await sync.planNativePreset(target,payload)).code,'duplicate');
  assert.equal((await sync.applyNativePreset(target,payload,plan)).code,'profile-changed');
  clean(await sync.rollback(target,{revision:result.last.revision}));
  await assert.rejects(fs.access(name),{code:'ENOENT'});
});

test('create distinguishes a case-only duplicate from a file that appeared after planning',async t=>{
  const {sync,target,dir,name}=await profile(t);
  const payload={mode:'create',presetFile:'rain.json',preset:original()};
  const plan=clean(await sync.planNativePreset(target,payload));
  const bytes=Buffer.from(JSON.stringify({...raw(),api_key:'DEVICE_ORIGINAL'}));
  await fs.writeFile(name,bytes);
  const alias=path.join(dir,payload.presetFile);
  const sameFile=await fs.stat(alias).then(()=>true,error=>{
    if(error.code!=='ENOENT')throw error;
    return false;
  });
  const preview=await sync.planNativePreset(target,payload);
  if(sameFile){
    assert.equal(preview.code,'duplicate');
    assert.equal((await sync.applyNativePreset(target,payload,plan)).code,'profile-changed');
  }else{
    clean(preview); // Case-sensitive volumes allow the two distinct names.
  }
  assert.deepEqual(await fs.readFile(name),bytes);
  assert.deepEqual(await fs.readdir(dir),[file]);
});

const device={reverse_proxy:'DEVICE_PROXY',proxy_password:'DEVICE_PASSWORD',api_key:'DEVICE_KEY',
  vertexai_region:'DEVICE_REGION',vertexai_express_project_id:'DEVICE_PROJECT',azure_deployment_name:'DEVICE_DEPLOYMENT',
  workers_ai_account_id:'DEVICE_ACCOUNT',
  custom_include_headers:'DEVICE_HEADERS',custom_include_body:'DEVICE_BODY',chat_completion_source:'DEVICE_SOURCE',
  openai_model:'DEVICE_MODEL',vendor:{url_hint:'visible',custom_url:'DEVICE_URL',headers:{Authorization:'DEVICE_AUTH'}}};
const overwrite=read=>({mode:'overwrite',presetFile:file,preset:structuredClone(read.preset),
  readRevision:read.revision,expectedHash:read.hash});
test('device-only values never cross IPC and survive overwrite by identifier. Rollback preserves bytes including BOM',async t=>{
  const {sync,target,name,read}=await profile(t);
  const data={...raw(),...device,large:JSON.rawJSON('9007199254740993'),
    vendorList:['-----BEGIN PRIVATE KEY-----DEVICE_PEM'],custom:{order:[{token:'DEVICE_FIRST'},{token:'DEVICE_SECOND'}]}};
  data.prompts[0].nested={headers:{auth:'DEVICE_NESTED'}};
  data.prompt_order[0].order[1].secret='DEVICE_ORDER';
  const bytes=Buffer.from('\uFEFF'+JSON.stringify(data,null,2).replaceAll('\n','\r\n')+'\r\n');
  await fs.writeFile(name,bytes);
  const first=clean(await read());
  assert.equal(first.hash.length,64);assert.equal(first.revision.length,64);
  assert.ok(first.stripped.some(entry=>entry.path==='$.vendor.headers'));
  assert.deepEqual(first.preset.vendor,{url_hint:'visible'});
  assert.equal(core.hasSensitiveData(first.preset),false);
  const payload=overwrite(first);
  const removed=structuredClone(payload);
  removed.preset.prompts.shift();
  assert.equal((await sync.planNativePreset(target,removed)).code,'invalid-preset','never lose nested device settings');
  payload.preset.prompts.reverse();payload.preset.prompts[1].content='Changed';
  payload.preset.prompt_order[0].order.reverse();payload.preset.prompt_order.reverse();
  payload.preset.temperature=0.4;
  const plan=clean(await sync.planNativePreset(target,payload));
  const result=clean(await sync.applyNativePreset(target,payload,{revision:plan.revision}));
  assert.equal(result.count,1);
  const written=await fs.readFile(name,'utf8');
  assert.match(written,/9007199254740993/);
  const disk=JSON.parse(written.slice(1));
  for(const [key,value] of Object.entries(device))assert.deepEqual(disk[key],value);
  assert.deepEqual(disk.vendorList,data.vendorList);assert.deepEqual(disk.custom,data.custom);
  assert.equal(disk.prompts[1].content,'Changed');assert.equal(disk.temperature,0.4);
  assert.deepEqual(disk.prompts[1].nested,data.prompts[0].nested);
  assert.equal(disk.prompt_order[1].order[0].secret,'DEVICE_ORDER');
  assert.equal(disk.prompts[0].nested,undefined);
  assert.deepEqual(clean(await read()).preset,payload.preset);
  clean(await sync.rollback(target,{revision:result.last.revision}));
  assert.deepEqual(await fs.readFile(name),bytes);
});

test('credentials supplied by the renderer, stale previews and external edits fail closed before publish',async t=>{
  const {sync,target,name,read}=await profile(t);
  const first=JSON.stringify({...raw(),...device});
  await fs.writeFile(name,first);
  const payload=overwrite(clean(await read()));
  payload.preset.temperature=0;
  const tainted=structuredClone(payload);tainted.preset.model='INJECTED';
  assert.equal((await sync.planNativePreset(target,tainted)).code,'invalid-preset');
  const plan=clean(await sync.planNativePreset(target,payload));
  assert.equal((await sync.applyNativePreset(target,payload,{})).code,'profile-changed');
  const changed=first.replace('DEVICE_KEY','DEVICE_OTHER');
  await fs.writeFile(name,changed);
  assert.equal((await sync.planNativePreset(target,payload)).code,'profile-changed');
  assert.equal((await sync.applyNativePreset(target,payload,plan)).code,'profile-changed');
  assert.equal(await fs.readFile(name,'utf8'),changed);
});

function privatePreset(){
  const doc=original();
  doc.meta.noSendIdentifiers=['0','p'];doc.meta.notes='LOCAL_PRIVATE';
  doc.prompts[0].content='LOCAL_PRIVATE';
  doc.prompts.push({identifier:'p',content:'PRIVATE_NEIGHBOR'},{identifier:'end',content:'last'});
  doc.prompt_order[0].order.unshift({identifier:'p',enabled:false,custom:12});
  doc.prompt_order[1].order.push({identifier:0,enabled:false,extra:'field'},{identifier:'p'},{identifier:'end'});
  doc.rawParams.extensions={copy:'LOCAL_PRIVATE',keep:1,tavern_helper:{scripts:[{content:'another'}]}};
  return doc;
}
const safe=local=>core.exportNativePreset(local,{excludeUnsafeExtensions:true});
test('a safe write and pull preserves adjacent private entries and anchors in every scope, including zero and 00',async t=>{
  const {sync:bridge,target,name,read}=await profile(t);
  const local=privatePreset(),original=structuredClone(local),preset=safe(local);
  const payload={mode:'create',presetFile:file,preset};
  const write=ok(await bridge.applyNativePreset(target,payload,ok(await bridge.planNativePreset(target,payload))));
  const saved=clean(await read());assert.equal(write.hash,saved.hash);
  const binding=sync.binding(local,saved.preset);
  assert.equal(binding.projectionVersion,1);assert.deepEqual(binding.excluded.identifiers,['0','p']);
  assert.deepEqual(binding.excluded.anchors.map(r=>[r.scopeId,r.identifier,r.before,r.after]),[
    [0,'p',null,'00'],[0,'0',null,'00'],['00',0,'00','end'],['00','p','00','end']]);
  assert.deepEqual(core.exportNativePreset(binding.base),preset);
  assert.doesNotMatch(JSON.stringify([binding,saved]),/LOCAL_PRIVATE|PRIVATE_NEIGHBOR/);
  for(const base of [binding.base,local,null]){
    const plan=sync.plan(local,binding.base,base);
    assert.deepEqual(plan.changes.filter(c=>c.section!=='rawParams'),[]);
    assert.deepEqual(sync.merge(plan),local);
  }
  const disk=structuredClone(saved.preset);
  disk.temperature=0.5;disk.extensions.keep=2;
  disk.prompts[0].content='revised on disk';
  disk.prompts.push({identifier:'new',content:'inserted'});
  disk.prompt_order[0].order.push({identifier:'new'});
  disk.prompt_order[1].order.unshift({identifier:'new'});
  await fs.writeFile(name,JSON.stringify(disk));
  const plan=sync.plan(local,core.importNativePreset(clean(await read()).preset).preset,binding.base,binding);
  assert.ok(plan.changes.every(item=>item.kind==='disk'));
  const merged=sync.merge(plan);
  assert.equal(merged.rawParams.temperature,0.5);assert.deepEqual(merged.rawParams.extensions,{...local.rawParams.extensions,keep:2});
  assert.deepEqual(merged.prompts[0],local.prompts[0]);assert.equal(merged.prompts[1].content,'revised on disk');
  assert.deepEqual(merged.prompts[2],local.prompts[2]);
  assert.deepEqual(merged.meta.noSendIdentifiers,['0','p']);
  assert.deepEqual(merged.prompt_order[0].order,[...local.prompt_order[0].order,{identifier:'new'}]);
  assert.deepEqual(merged.prompt_order[1].order,[{identifier:'new'},...local.prompt_order[1].order]);
  assert.deepEqual(safe(merged),disk);
  assert.deepEqual(local,original);
});

test('a deleted anchor needs explicit confirmation after the private row moves to a surviving anchor',()=>{
  const {preset:local}=core.importNativePreset({prompts:[{identifier:'P',content:'private text'},{identifier:'A'},{identifier:'B'}],
    prompt_order:[{character_id:100001,order:[{identifier:'P',enabled:false,vendor:42},{identifier:'A'},{identifier:'B'}]}]});
  local.meta.noSendIdentifiers=['P'];
  const binding=sync.binding(local,safe(local)),disk=structuredClone(binding.base);
  disk.prompts.shift();disk.prompt_order[0].order.shift();
  const compare=()=>sync.plan(local,disk,binding.base,binding);
  const keep={'prompts/A':'local','prompt_order/100001':'local'},accept={'prompts/A':'disk','prompt_order/100001':'disk'};
  const blocked=compare();
  assert.deepEqual(blocked.changes.map(c=>[c.key,c.kind,c.protection]),Object.keys(keep).map(k=>[k,'conflict','anchor']));
  for(const key of Object.keys(keep))
    assert.throws(()=>sync.merge(blocked,{...keep,[key]:'disk'}),{code:'sync.unresolved'});
  const order=local.prompt_order[0].order;
  order.push(order.shift());
  const before=structuredClone({local,disk,binding}),moved=compare();
  assert.deepEqual(moved.changes.map(c=>[c.key,c.kind]),Object.keys(keep).map(k=>[k,'conflict']));
  assert.ok(moved.changes.every(c=>c.protection==='relocated' && sync.canUseDisk(c)));
  for(const choices of [{},{'prompts/A':'disk'},{'prompt_order/100001':'disk'}])
    assert.throws(()=>sync.merge(moved,choices),{code:'sync.unresolved'});
  assert.deepEqual(sync.merge(moved,keep),local);
  const merged=sync.merge(moved,accept);
  assert.deepEqual(merged.prompts,[local.prompts[0],local.prompts[2]]);
  assert.deepEqual(merged.prompt_order[0].order,[order[1],order[2]]);
  assert.deepEqual(merged.meta.noSendIdentifiers,['P']);
  assert.deepEqual(safe(merged),core.exportNativePreset(disk));
  assert.deepEqual({local,disk,binding},before);
  local.meta.lockedIdentifiers=['A'];
  assert.throws(()=>sync.merge(compare(),accept),{code:'chatPreset.locked'});
  local.meta.lockedIdentifiers=[];
  for(const damage of [doc=>doc.prompts.pop(),doc=>doc.prompt_order[0].order.push({identifier:'B'})]){
    const copy=structuredClone(disk);
    damage(copy);
    const unsafe=sync.plan(local,copy,binding.base,binding);
    assert.equal(unsafe.changes.find(c=>c.section==='prompt_order').protection,'anchor');
    assert.throws(()=>sync.merge(unsafe,accept),{code:'sync.unresolved'});
  }
});

test('a shared definition stays protected until the last dependent scope has a safe anchor',()=>{
  const local=original();
  local.prompts.push({identifier:'P',content:'private'});
  local.meta.noSendIdentifiers=['P'];
  for(const scope of local.prompt_order)scope.order=[{identifier:'P'},{identifier:0},{identifier:'00'}];
  const binding=sync.binding(local,safe(local)),disk=structuredClone(binding.base);
  disk.prompts.shift();
  for(const scope of disk.prompt_order)scope.order.shift();
  const choices={'prompts/0':'disk','prompt_order/0':'local','prompt_order/00':'disk'};
  for(const scope of [...local.prompt_order].reverse()){
    scope.order.push(scope.order.shift());
    const preview=sync.plan(local,disk,binding.base,binding);
    if(scope.character_id==='00'){
      assert.equal(preview.changes.find(c=>c.key==='prompts/0').protection,'anchor');
      assert.throws(()=>sync.merge(preview,choices),{code:'sync.unresolved'});
    }else{
      const merged=sync.merge(preview,{...choices,'prompt_order/0':'disk'});
      for(const item of merged.prompt_order)assert.deepEqual(item.order.map(r=>r.identifier),['00','P']);
    }
  }
});

test('an excluded order row field colliding on disk needs a choice in that scope, even after reordering',()=>{
  const local=original(),secret='SECRET_PRIVATE_BLOCK_XYZ_12345';
  local.prompts.push({identifier:'P',content:secret});
  local.meta.noSendIdentifiers=['P'];
  local.prompt_order[0].order[0].vendor=secret;
  const binding=sync.binding(local,safe(local)),disk=structuredClone(binding.base);
  assert.ok(!Object.hasOwn(disk.prompt_order[0].order[0],'vendor'));
  const scope=disk.prompt_order[0],key='prompt_order/0';
  scope.character_id='0';
  scope.order.reverse();
  scope.order[1].identifier=0;
  scope.order[0].vendor='different ID';
  disk.prompt_order[1].order.push({identifier:0,vendor:'different scope'});
  const compare=()=>sync.plan(local,disk,binding.base,binding);
  assert.ok(compare().changes.every(c=>c.kind==='disk'));
  assert.deepEqual(sync.merge(compare()).prompt_order[0].order,[scope.order[0],{identifier:0,vendor:secret}]);
  for(const value of ['EXTERNAL_VENDOR_VALUE',null]){
    scope.order[1].vendor=value;
    const preview=compare(),change=preview.changes.find(c=>c.key===key);
    assert.equal(change.kind,'conflict');assert.equal(change.protection,'omitted');
    assert.throws(()=>sync.merge(preview),{code:'sync.unresolved'});
    assert.deepEqual(sync.merge(preview,{[key]:'local'}).prompt_order,[local.prompt_order[0],disk.prompt_order[1]]);
    assert.deepEqual(sync.merge(preview,{[key]:'disk'}).prompt_order,disk.prompt_order);
  }
  for(const rows of [[],[{identifier:0},{identifier:'0'}]]){
    scope.order=[{identifier:'00'},...rows];
    const preview=compare();
    assert.equal(preview.changes.find(c=>c.key===key).protection,'omitted');
    assert.deepEqual(sync.merge(preview,{[key]:'local'}).prompt_order[0],local.prompt_order[0]);
    assert.deepEqual(sync.merge(preview,{[key]:'disk'}).prompt_order[0],scope);
  }
});

test('duplicate public IDs do not copy a private extension to a sibling row when keeping local order',()=>{
  const local=original(),secret='PRIVATE_ROW_VALUE';
  local.prompts.push({identifier:'P',content:secret});
  local.meta.noSendIdentifiers=['P'];
  const scope=local.prompt_order[0];
  scope.order[0].vendor=secret;
  scope.order.push({identifier:0,enabled:false});
  const binding=sync.binding(local,safe(local)),disk=structuredClone(binding.base);
  assert.deepEqual(sync.merge(sync.plan(local,disk,binding.base,binding)),local);
  disk.prompt_order[0].order.pop();
  const preview=sync.plan(local,disk,binding.base,binding);
  assert.equal(preview.changes[0].protection,'omitted');
  assert.deepEqual(sync.merge(preview,{'prompt_order/0':'local'}),local);
  assert.deepEqual(sync.merge(preview,{'prompt_order/0':'disk'}).prompt_order,disk.prompt_order);
});

test('missing anchors, removed scopes, disk re-use and visibility changes require explicit resolution',()=>{
  const local=privatePreset(),binding=sync.binding(local,safe(local));
  for(const [key,mutate] of [
    ['prompt_order/0',(_doc,disk)=>disk.prompt_order[0].order.shift()],
    ['prompt_order/00',(_doc,disk)=>disk.prompt_order.pop()],
    ['prompt_order/00',(_doc,disk)=>disk.prompt_order[1].order.reverse()],
    ['prompts/00',(_doc,disk)=>disk.prompts.shift()],
    ['prompts/0',(_doc,disk)=>disk.prompts.push({identifier:'0',content:'other'})],
    ['rawParams/extensions/copy',(_doc,disk)=>disk.rawParams.extensions.copy='external replacement'],
    ['prompt_order/00',(doc,disk)=>{
      doc.prompt_order[1].order.push(doc.prompt_order[1].order.shift());
      disk.prompt_order[1].order.shift();
    }],
    ['prompts/0',doc=>doc.meta.noSendIdentifiers.shift()],
    ['prompts/00',doc=>doc.meta.noSendIdentifiers.push('00')],
  ]){
    const doc=structuredClone(local),disk=structuredClone(binding.base);
    mutate(doc,disk);
    const preview=sync.plan(doc,disk,binding.base,binding);
    const problem=preview.changes.find(c=>c.key===key);
    assert.equal(problem?.kind,'conflict',key);
    assert.ok(problem.protection);
    assert.throws(()=>sync.merge(preview),{code:'sync.unresolved'});
    const choices=Object.fromEntries(preview.changes.map(c=>[c.key,'local']));
    assert.deepEqual(sync.merge(preview,choices),doc);
    if(problem.protection==='anchor')
      assert.throws(()=>sync.merge(preview,{...choices,[key]:'disk'}),{code:'sync.unresolved'});
  }
  const old=original(),converted=structuredClone(old);
  converted.meta.noSendIdentifiers=['0'];
  assert.equal(sync.plan(converted,old,old).changes.find(c=>c.key==='prompts/0')?.kind,'conflict');
});
