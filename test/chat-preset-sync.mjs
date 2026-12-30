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
