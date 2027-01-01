import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const read=name=>readFileSync(new URL('../js/'+name+'.js',import.meta.url),'utf8');
const plain=value=>JSON.parse(JSON.stringify(value));
const config={providerId:'openai',protocol:'chat',model:'writer',key:'fictional-primary-key',customHeaders:[{name:'X-Route',value:'fixture-header'}]};
const original={active:'0',profiles:[{id:'0',name:'Main',config,models:[{id:'writer',context:64000,efforts:['none']}]}]};
function setup(initial=original,secure=true){
  const disk=new Map([['nijan-model',JSON.stringify(initial)]]),vault=new Map(),requests=[];
  const localStorage={getItem:key=>disk.get(key) ?? null,setItem:(key,value)=>disk.set(key,value)};
  let revision=null;
  const codec={
    async registryState(read){return {...read(),revision};},
    async publishRegistry(expected,index,data,next,check,write,_rollback,cancel){
      assert.equal(expected.revision,revision);
      if(cancel?.())return false;
      check();write(data);revision=next;
      return true;
    },
    async seal(id,value){
      const token=webcrypto.randomUUID();
      vault.set(token,{id,value});return token;
    },
    async open(id,token){
      const entry=vault.get(token);
      assert.equal(entry.id,id);
      return entry.value;
    },
  };
  async function open(){
    const env=vm.createContext({crypto:webcrypto,localStorage,structuredClone,Event,CustomEvent,URL,Response,AbortController,
      TextEncoder,TextDecoder,setTimeout,clearTimeout,TAModelKeyCodec:secure?codec:undefined,
      NIJANAI:{prompt:()=> 'Task',validate:(_task,value)=>value},
      fetch:async(url,options)=>{
        requests.push({url,body:JSON.parse(options.body),headers:options.headers});
        return Response.json({choices:[{finish_reason:'stop',message:{content:'{"ideas":["A lighthouse."]}'}}]});
      }});
    for(const name of ['formats','creative-dialogue','model-providers','model'])vm.runInContext(read(name),env);
    await env.NIJANModel.ready;
    return env.NIJANModel;
  }
  return {open,vault,requests,stored:()=>JSON.parse(disk.get('nijan-model'))};
}

test('rename, independent credential slots, duplicate names, deletion and locked last profile',async()=>{
  const {open,vault,stored}=setup(),api=await open();
  const before=stored();
  assert.equal(before.format,2);
  assert.equal(Object.hasOwn(before,'fastProfileId'),false);
  assert.throws(()=>api.renameProfile('0','  '));
  assert.throws(()=>api.renameProfile('0','-----BEGIN PRIVATE KEY-----'));
  assert.throws(()=>api.renameProfile('gone','new'),{code:'profile-missing'});
  assert.throws(()=>api.duplicateProfile('gone'),{code:'profile-missing'});
  assert.throws(()=>api.deleteProfile(''),{code:'profile-missing'});
  api.renameProfile('0',' Writer ');
  const connection=api.connectionIdentity();
  const id=api.duplicateProfile('0');
  assert.match(id,/^[a-f0-9-]{36}$/);
  assert.notEqual(api.connectionIdentity(),connection);
  assert.equal(api.load().key,config.key);
  api.setFastProfile(id);
  await api.flushCredentials();
  const raw=stored(),[main,copy]=raw.profiles;
  assert.equal(raw.active,id);assert.equal(raw.fastProfileId,id);
  assert.equal(main.name,'Writer');assert.equal(copy.name,'Writer (副本)');
  assert.deepEqual(copy.models,main.models);
  assert.equal(main.sealedKey,before.profiles[0].sealedKey);
  for(const [key,slot] of [['key','sealedKey'],['customHeaders','sealedCustomHeaders']]){
    assert.notEqual(copy[slot],main[slot]);
    assert.equal(vault.get(copy[slot]).id,key==='key'?id:JSON.stringify([id,key]));
    assert.equal(vault.get(copy[slot]).value,vault.get(main[slot]).value);
  }
  assert.doesNotMatch(JSON.stringify(raw),/fictional-primary-key|fixture-header/);
  const reopened=await open();
  assert.equal(reopened.fastProfileId(),id);
  assert.equal(reopened.load().customHeaders[0].value,'fixture-header');
  assert.deepEqual(Object.keys(reopened.listProfiles()[0]),['id','name','providerId','providerLabel','protocol','model','ready']);
  reopened.save({key:'new-fixture-key',customHeaders:[]},id);
  assert.equal(reopened.load('0').key,config.key);
  assert.equal(reopened.load('0').customHeaders.length,1);
  const other=reopened.duplicateProfile('0');
  assert.equal(reopened.profiles().at(-1).name,'Writer (副本) 2');
  assert.equal(reopened.deleteProfile(other).activeId,'0');
  reopened.selectProfile(id);
  await reopened.flushCredentials();
  const sealed=stored().profiles[1].sealedKey;
  assert.deepEqual(plain(reopened.deleteProfile(id)),{deletedId:id,activeId:'0',clearedFastProfile:true});
  await reopened.flushCredentials();
  assert.equal(reopened.fastProfileId(),'');
  assert.equal(Object.hasOwn(stored(),'fastProfileId'),false);
  for(const item of [id,sealed,copy.sealedKey,copy.sealedCustomHeaders])assert.ok(!JSON.stringify(stored()).includes(item));
  assert.throws(()=>reopened.deleteProfile('0'),/至少保留/);
  assert.equal((await open()).load().key,config.key);
});

test('bad fast slots lock storage, stale references clear, and fallback persistence omits empty slots',async()=>{
  for(const bad of [12,{},'-----BEGIN PRIVATE KEY-----']){
    const {open,stored}=setup({...original,fastProfileId:bad}),api=await open();
    assert.ok(api.credentialStatus().locked);
    for(const fn of [()=>api.setFastProfile(null),()=>api.deleteProfile('0'),()=>api.renameProfile('0','A'),()=>api.duplicateProfile('0')])
      assert.throws(fn);
    assert.deepEqual(stored().fastProfileId,bad);
  }
  for(const secure of [true,false]){
    const {open,stored}=setup({...original,fastProfileId:'unknown'},secure),api=await open();
    assert.equal(api.fastProfileId(),'');
    assert.throws(()=>api.setFastProfile('gone'),{code:'profile-missing'});
    api.setFastProfile('0');await api.flushCredentials();
    assert.equal(stored().fastProfileId,'0');
    assert.equal((await open()).fastProfileId(),'0');
    api.setFastProfile(null);await api.flushCredentials();
    assert.equal(Object.hasOwn(stored(),'fastProfileId'),false);
  }
});

test('fast routing honors an explicit recipient, connection fences and the closed light-task list',async()=>{
  const {open,requests}=setup(),api=await open();
  const id=api.duplicateProfile('0','Quick');
  api.save({model:'small',key:'quick-fixture-key'});
  api.selectProfile('0');api.setFastProfile(id);
  await api.flushCredentials();
  for(const task of ['chat-preset:diagnose','chat-preset:explain','chat-preset:explain_block','organize',
    'organize:character','organize:world','copilot:clarify','questions','ideas']){
    assert.equal(api.effectiveProfileId(task),id);
    assert.equal(api.effectiveProfileId(task,{profileId:'0'}),'0');
    assert.equal(api.effectiveProfileId(task,{profileId:'gone',expectedConnection:null}),'gone');
    assert.equal(api.effectiveProfileId(task,{expectedConnection:null}),'0');
    assert.equal(api.effectiveProfileId(task,{useFastProfile:false}),'0');
  }
  assert.ok(api.isFastTask('chat-preset:reconcile','organize_ui'));
  assert.ok(!api.isFastTask('chat-preset:reconcile','stitch_advisor'));
  for(const task of ['create:world','first-card:brief','world-blueprint:outline','edit','review','pair-review','playtest',
    'vision:card','extract:lore','test','chat-preset:architect','chat-preset:prescribe','chat-preset:revise','organize:other'])
    assert.equal(api.effectiveProfileId(task),'0');
  assert.equal(api.inspectRequestBudget('ideas',{}).model,'small');
  await api.runTask('ideas',{});
  await api.runTask('ideas',{},{expectedConnection:api.connectionIdentity()});
  assert.deepEqual(requests.map(r=>r.body.model),['small','writer']);
  assert.equal(api.load().model,'writer');
  api.save({key:''},id);
  await assert.rejects(api.runTask('ideas',{}),{code:'invalid-key'});
  api.save({model:''},id);
  await assert.rejects(api.runTask('ideas',{}),{code:'no-model'});
  assert.equal(requests.length,2);
  api.save({model:'quick',key:'quick-fixture-key'},id);
  await assert.rejects(api.runTask('ideas',{},{onAttempt:()=>api.deleteProfile(id)}),{code:'profile-missing'});
  assert.equal(requests.length,2);
  assert.equal(api.effectiveProfileId('ideas'),'0');
  await api.flushCredentials();
});
