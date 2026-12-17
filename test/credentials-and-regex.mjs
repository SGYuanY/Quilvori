import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { webcrypto } from 'node:crypto';
import vm from 'node:vm';

const source = name => readFileSync(new URL('../js/'+name+'.js',import.meta.url),'utf8');
const realCodec=vm.createContext({});vm.runInContext(source('model-credentials'),realCodec);
const codec = () => {
  const vault=new Map(),slots=new Map();let head={index:0,revision:null};
  return {
    malformedEnvelope:realCodec.TAModelKeyCodec.malformedEnvelope,
    slots,
    async registryState(legacy){return {...head,raw:head.index?slots.get(head.index):legacy().raw};},
    async publishRegistry(expected,index,data,revision,check,write,_rollback,cancel){
      if(head.revision!==expected.revision || head.index!==expected.index || (head.index && slots.get(head.index)!==expected.raw))throw Error('credential-stale');
      if(cancel?.())return false;
      if(!head.index)check();
      if(index)slots.set(index,data);else write(data);
      head={index,revision};return true;
    },
    async seal(id,key) { const token=webcrypto.randomUUID();vault.set(token,{id,key});return token; },
    async open(id,token) { const row=vault.get(token);if(!row || row.id!==id)throw Error('locked');return row.key; },
  };
};
function store(raw) {
  const map=new Map(raw==null?[]:[['nijan-model',raw]]);
  return {getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k),entries:()=>Array.from(map)};
}
function model(localStorage,provider,extra={}) {
  const ctx=vm.createContext({localStorage,TAModelKeyCodec:provider,crypto:webcrypto,structuredClone,Event,AbortController,setTimeout,clearTimeout,URL,TextEncoder,...extra});
  vm.runInContext(source('model-providers'),ctx);
  vm.runInContext(source('model'),ctx);
  return ctx.NIJANModel;
}
test('both legacy layouts migrate after a verified round trip, with keys still scoped to their original profiles',async()=>{
  const provider=codec(), primary='synthetic-first-key', secondary='synthetic-second-key';
  for(const legacy of [{model:'Old writer',key:primary}, {active:'writer',key:primary,profiles:[
    {id:'writer',name:'Writer',config:{model:'Old writer',key:primary}},
    {id:'review',name:'Reviewer',config:{key:secondary}}]}]){
    const disk=store(JSON.stringify(legacy)), api=model(disk,provider);
    await api.ready;
    assert.equal(api.load().key,primary);
    if(legacy.profiles){api.selectProfile('review');assert.equal(api.load().key,secondary);}
    api.save({temperature:.4});await api.flushCredentials();
    const raw=disk.getItem('nijan-model');
    assert.ok(!raw.includes(primary) && !raw.includes(secondary));
    const reopened=model(disk,provider);await reopened.ready;
    assert.equal(reopened.load().key,legacy.profiles?secondary:primary);
    assert.equal(reopened.load().temperature,.4);
    reopened.save({key:''});await reopened.flushCredentials();
    const cleared=model(disk,provider);await cleared.ready;assert.equal(cleared.load().key,'');
    if(legacy.profiles){cleared.selectProfile('writer');assert.equal(cleared.load().key,primary);}
  }
});
test('a failed unlock or failed verification leaves the original bytes until a successful retry',async()=>{
  const raw=JSON.stringify({baseUrl:'https://example.invalid',model:'Fixture',key:'fixture-only-migration'});
  const disk=store(raw), provider=codec(), read=provider.open;
  provider.open=async()=>{throw Error('temporarily locked');};
  const api=model(disk,provider);await api.ready;
  assert.equal(disk.getItem('nijan-model'),raw);assert.equal(api.credentialStatus().locked,true);assert.equal(api.credentialStatus().recoverable,false);
  await assert.rejects(api.rebuildCredentials(api.credentialStatus().recoveryToken));
  assert.throws(()=>api.save({key:''}));assert.equal(disk.getItem('nijan-model'),raw);
  provider.open=read;await api.retryCredentials();
  assert.equal(api.load().key,'fixture-only-migration');assert.ok(!disk.getItem('nijan-model').includes('fixture-only-migration'));
});
test('only malformed known connection data offers a rebuild and leaves the original untouched until confirmation',async()=>{
  const profile={id:'p',name:'Primary',config:{},models:[]};
  for(const raw of ['', '{bad', 'null','false','[]','"scalar"',JSON.stringify({format:2,profiles:[]}),
    JSON.stringify({profiles:[null]}),JSON.stringify({profiles:[profile,profile]}),JSON.stringify({profiles:[{...profile,config:[]}]}),
    JSON.stringify({format:2,active:'other',profiles:[profile]}),JSON.stringify({profiles:[{...profile,sealedKey:{data:'x'}}]}),
    JSON.stringify({profiles:[{...profile,models:{id:'x'}}]}),JSON.stringify({profiles:[{...profile,models:[{id:'m',efforts:[{}]}]}]}),
    JSON.stringify({profiles:[{...profile,key:'misplaced legacy fixture'}]}),JSON.stringify({model:[]}),
    ...[[],{},true,false,0,-1].map(format=>JSON.stringify({format,model:'test'}))]){
    const disk=store(raw),api=model(disk,codec());await api.ready;
    const status=api.credentialStatus();assert.equal(status.locked,true);assert.equal(status.recoverable,true);
    assert.ok(status.recoveryToken!=null);assert.throws(()=>api.save({model:'overwrite'}));
    await assert.rejects(api.rebuildCredentials(null));assert.deepEqual(disk.entries(),[['nijan-model',raw]]);
  }
  for(const version of [34,'v5.1',1]){
    const future=JSON.stringify({format:version,profiles:[]}),disk=store(future),api=model(disk,codec());await api.ready;
    assert.equal(api.credentialStatus().locked,true);assert.equal(api.credentialStatus().recoverable,false);
    await assert.rejects(api.rebuildCredentials(api.credentialStatus().recoveryToken));assert.deepEqual(disk.entries(),[['nijan-model',future]]);
  }
});
test('an explicitly null legacy format migrates in place just like an absent marker',async()=>{
  const key='test-only-null-format';
  for(const before of [{format:null},{format:null,baseUrl:'https://fixture.invalid',model:'Author',key},
    {format:null,active:'p',profiles:[{id:'p',name:'Author',config:{model:'Author',key}}]}]){
    const disk=store(JSON.stringify(before)),provider=codec(),api=model(disk,provider);await api.ready;
    assert.equal(api.credentialStatus().locked,false);assert.equal(api.credentialStatus().recoverable,false);
    assert.equal(api.load().key,before.key || before.profiles?.[0].config.key || '');
    assert.equal(JSON.parse(disk.getItem('nijan-model')).format,2);assert.equal(disk.getItem('nijan-model.recovery.1'),null);
    assert.ok(!disk.getItem('nijan-model').includes(key));
    const reopened=model(disk,provider);await reopened.ready;assert.equal(reopened.load().key,api.load().key);
  }
});
test('confirmed recovery retains each original in place, protects new keys, and reopens the latest saved profiles',async()=>{
  const oldKey='fixture-only-legacy-material',newKey='fixture-only-new-material',old='{ "key": "'+oldKey+'", broken';
  const disk=store(old),provider=codec();
  disk.setItem('library-sentinel','unchanged library');
  const api=model(disk,provider);await api.ready;
  await api.rebuildCredentials(api.credentialStatus().recoveryToken);
  assert.equal(api.credentialStatus().locked,false);assert.equal(api.load().key,'');assert.equal(api.load().baseUrl,'');
  api.newProfile('Recovered connection');api.save({baseUrl:'https://fixture.invalid',model:'writer',key:newKey});
  await api.flushCredentials();
  assert.equal(JSON.parse(provider.slots.get(1)).format,2);
  assert.equal(disk.getItem('nijan-model'),old);
  assert.deepEqual(disk.entries().filter(([,value])=>value.includes(oldKey)).map(([key])=>key),['nijan-model']);
  assert.ok(disk.entries().every(([,value])=>!value.includes(newKey)));
  assert.ok(!JSON.stringify(api.credentialStatus()).includes(oldKey));
  const next=model(disk,provider);await next.ready;assert.equal(next.load().key,newKey);assert.equal(next.load().model,'writer');
  const damagedAgain='{bad second registry';provider.slots.set(1,damagedAgain);
  const last=model(disk,provider);await last.ready;await last.rebuildCredentials(last.credentialStatus().recoveryToken);
  last.save({model:'third'});await last.flushCredentials();
  assert.equal(disk.getItem('nijan-model'),old);assert.equal(provider.slots.get(1),damagedAgain);
  const third=model(disk,provider);await third.ready;assert.equal(third.load().model,'third');
  assert.equal(disk.getItem('library-sentinel'),'unchanged library');
});
test('a temporarily unreadable sealed registry and unavailable storage offer retry without rebuilding',async()=>{
  const disk=store(),provider=codec(),initial=model(disk,provider);await initial.ready;
  initial.save({model:'Author',key:'synthetic-unlock'});await initial.flushCredentials();
  const raw=disk.getItem('nijan-model'),open=provider.open;
  provider.open=async()=>{throw Error('Private platform error synthetic-unlock');};
  const api=model(disk,provider);await api.ready;
  assert.equal(api.credentialStatus().recoverable,false);assert.ok(!api.credentialStatus().issue.includes('synthetic-unlock'));
  await assert.rejects(api.rebuildCredentials(api.credentialStatus().recoveryToken));assert.deepEqual(disk.entries(),[['nijan-model',raw]]);
  provider.open=open;await api.retryCredentials();assert.equal(api.load().key,'synthetic-unlock');
  const read=disk.getItem;disk.getItem=()=>{throw Error('read denied');};
  const blocked=model(disk,provider);await blocked.ready;assert.equal(blocked.credentialStatus().recoverable,false);
  disk.getItem=read;await blocked.retryCredentials();assert.equal(blocked.load().key,'synthetic-unlock');
});
test('failure and stale recovery confirmations preserve the live slot and concurrent recovery creates a single winner',async()=>{
  const raw='broken A',disk=store(raw),provider=codec(),first=model(disk,provider),other=model(disk,provider);
  await Promise.all([first.ready,other.ready]);
  const oldTicket=first.credentialStatus().recoveryToken,write=disk.setItem;
  disk.setItem=(key,value)=>{if(key.includes('.recovery.'))throw Error('write denied');return write(key,value);};
  await assert.rejects(first.rebuildCredentials(oldTicket));assert.deepEqual(disk.entries(),[['nijan-model',raw]]);
  disk.setItem=write;disk.setItem('nijan-model','broken B');await assert.rejects(first.rebuildCredentials(oldTicket));
  assert.deepEqual(disk.entries(),[['nijan-model','broken B']]);
  await assert.rejects(first.retryCredentials());
  await assert.rejects(first.rebuildCredentials(oldTicket));await assert.rejects(other.retryCredentials());
  const attempts=await Promise.allSettled([first,other].map(api=>api.rebuildCredentials(api.credentialStatus().recoveryToken)));
  assert.deepEqual(attempts.map(x=>x.status).sort(),['fulfilled','rejected']);
  assert.deepEqual(disk.entries().map(([key])=>key),['nijan-model','nijan-model.recovery.1']);
  assert.equal(disk.getItem('nijan-model'),'broken B');
  const loser=attempts[0].status==='rejected'?first:other;await loser.retryCredentials();
  assert.equal(loser.credentialStatus().locked,false);loser.save({model:'after conflict'});await loser.flushCredentials();
  assert.equal(JSON.parse(provider.slots.get(1)).model,'after conflict');
});
test('broken known envelope syntax is recoverable, while well-formed encrypted values and unknown envelopes remain retryable',async()=>{
  const good='web1.AAAAAAAAAAAAAAAA.AAAAAAAAAAAAAAAAAAAAAA==';
  for(const [sealedKey,damaged] of [['web1.incomplete',true],['os1.?',true],[good,false],['os1.YWJj',false],['future.new',false]]){
    const raw=JSON.stringify({format:2,active:'p',profiles:[{id:'p',name:'P',config:{},sealedKey}]}),disk=store(raw),provider=codec();
    let attempts=0;provider.open=async()=>{attempts++;throw Error('temporarily unavailable');};
    const api=model(disk,provider);await api.ready;
    assert.equal(api.credentialStatus().recoverable,damaged);assert.equal(attempts,damaged?0:1);
    assert.equal(disk.getItem('nijan-model'),raw);
  }
});
test('a standalone consumer without the codec cannot overwrite a damaged original or a recovered registry',async()=>{
  const raw=JSON.stringify({profiles:[]}),disk=store(raw);
  const standalone=model(disk);assert.throws(()=>standalone.save({model:'discarded'}));
  assert.deepEqual(disk.entries(),[['nijan-model',raw]]);
  const secured=model(disk,codec());await secured.ready;await secured.rebuildCredentials(secured.credentialStatus().recoveryToken);
  const before=disk.entries(),other=model(disk);
  assert.throws(()=>other.newProfile('Discarded'));assert.deepEqual(disk.entries(),before);
  const legacyCodec=codec();delete legacyCodec.publishRegistry;delete legacyCodec.registryState;
  const mixed=model(disk,legacyCodec);await mixed.ready;
  assert.equal(mixed.credentialStatus().locked,true);assert.equal(mixed.credentialStatus().recoverable,false);
  assert.throws(()=>mixed.save({model:'Discarded'}));assert.deepEqual(disk.entries(),before);
});
test('startup, retry and external changes notify listeners after unlocking completes, including synchronous adapters',async()=>{
  const disk=store('{broken'),provider=codec(),states=[];
  let api,storageEvent;
  const normal=provider.registryState;provider.registryState=legacy=>({...legacy(),revision:null});
  api=model(disk,provider,{addEventListener:(type,fn)=>{if(type==='storage')storageEvent=fn;},
    dispatchEvent:e=>{if(e.type==='quilvori-credential-status')states.push(api.credentialStatus().opening);}});
  await api.ready;assert.deepEqual(states,[false]);
  disk.setItem('nijan-model','{}');await api.retryCredentials();assert.deepEqual(states,[false,false]);
  provider.registryState=normal;storageEvent({key:'nijan-model'});await api.ready;
  assert.deepEqual(states,[false,false,true,false]);
});
test('overlapping writes and a second window cannot publish a stale key',async()=>{
  const disk=store(),provider=codec(),first=model(disk,provider),other=model(disk,provider);
  await Promise.all([first.ready,other.ready]);
  first.save({key:'fixture-discarded'});first.save({key:'fixture-current'});await first.flushCredentials();
  const published=disk.getItem('nijan-model');
  other.save({key:'fixture-stale'});await assert.rejects(other.flushCredentials());assert.equal(disk.getItem('nijan-model'),published);
  await other.retryCredentials();assert.equal(other.load().key,'fixture-current');
  assert.ok(!published.includes('fixture-'));
});
test('a protected primary registry reopens when only its database revision is missing',async()=>{
  const provider=codec(), profiles=[];
  for(const id of ['writer','reviewer'])profiles.push({id,name:id,models:[],config:{model:id},
    sealedKey:await provider.seal(id,'fixture-'+id)});
  const original=JSON.stringify({format:2,storageRevision:webcrypto.randomUUID(),active:'reviewer',profiles});
  const disk=store(original),win=model(disk,provider);
  await win.ready;
  assert.equal(win.credentialStatus().locked,false);
  assert.equal(win.load().key,'fixture-reviewer');
  assert.equal(disk.getItem('nijan-model'),original);
  win.selectProfile('writer');await win.flushCredentials();
  const reopened=model(disk,provider);await reopened.ready;
  assert.equal(reopened.load().key,'fixture-writer');
  assert.equal(reopened.profiles().length,2);
  assert.ok(![...provider.slots.values(),...disk.entries().map(([,value])=>value)].some(value=>value.includes('fixture-')));
});
test('two different saved revisions require a current confirmation to recover the visible copy',async()=>{
  const disk=store(),provider=codec(),writer=model(disk,provider);
  await writer.ready;
  writer.save({model:'First',key:'fixture-saved'});await writer.flushCredentials();
  const previous=disk.getItem('nijan-model');
  writer.save({model:'Second'});await writer.flushCredentials();
  const latest=disk.getItem('nijan-model');
  disk.setItem('nijan-model',previous);
  const blocked=model(disk,provider);await blocked.ready;
  assert.equal(blocked.credentialStatus().recoveryKind,'restore');
  assert.equal(blocked.credentialStatus().locked,true);
  assert.equal(disk.getItem('nijan-model.recovery.1'),null);
  const ticket=blocked.credentialStatus().recoveryToken;
  disk.setItem('nijan-model',latest);
  await assert.rejects(blocked.rebuildCredentials(ticket));
  assert.equal(disk.getItem('nijan-model'),latest);
  assert.equal(disk.getItem('nijan-model.recovery.1'),null);
  await blocked.retryCredentials();
  assert.equal(blocked.load().model,'Second');
  disk.setItem('nijan-model',previous);
  const confirmed=model(disk,provider);await confirmed.ready;
  await confirmed.rebuildCredentials(confirmed.credentialStatus().recoveryToken);
  assert.equal(confirmed.load().key,'fixture-saved');
  assert.equal(confirmed.load().model,'First');
  assert.equal(disk.getItem('nijan-model'),previous);
  assert.equal(JSON.parse(provider.slots.get(1)).profiles[0].sealedKey,JSON.parse(previous).profiles[0].sealedKey);
  const reopened=model(disk,provider);await reopened.ready;
  assert.equal(reopened.load().key,'fixture-saved');
});
test('saving unchanged model settings does not create a revision or invalidate another editor',async()=>{
  const disk=store(),provider=codec(),writer=model(disk,provider);
  await writer.ready;
  writer.save({model:'Writer',key:'fixture-kept'});await writer.flushCredentials();
  const peer=model(disk,provider);await peer.ready;
  const before=disk.getItem('nijan-model');
  writer.save({...writer.load(),temperature:String(writer.load().temperature)});await writer.flushCredentials();
  assert.equal(disk.getItem('nijan-model'),before);
  peer.save({temperature:.3});await peer.flushCredentials();
  assert.equal(JSON.parse(disk.getItem('nijan-model')).temperature,.3);
});
test('desktop key envelopes require a real keystore and the matching profile',async()=>{
  const require=createRequire(import.meta.url);
  const {credentialVault}=require('../electron/model-credentials');
  const mock={isAsyncEncryptionAvailable:async()=>true,encryptStringAsync:async value=>Buffer.from(value),decryptStringAsync:async data=>({result:data.toString()})};
  const vault=credentialVault(mock,'win32'),sealed=await vault.seal('a','fixture');
  assert.equal(await vault.open('a',sealed),'fixture');
  await assert.rejects(vault.open('b',sealed));
  await assert.rejects(credentialVault({...mock,getSelectedStorageBackend:()=> 'basic_text'},'linux').seal('a','fixture'));
  await assert.rejects(credentialVault({...mock,isAsyncEncryptionAvailable:async()=>false},'darwin').seal('a','fixture'));
});
test('switching profiles sharing one endpoint and key keeps a late model list out of the other profile',async()=>{
  let reply,started;
  const requested=new Promise(resolve=>{started=resolve;});
  const api=model(store(),codec(),{fetch:async()=>{started();return new Promise(resolve=>{reply=resolve;});}});
  await api.ready;
  const settings={baseUrl:'https://example.invalid',key:'fixture-private'};
  api.save(settings);api.newProfile('Checking');api.save(settings);
  const other=api.profiles().find(row=>row.active).id;
  api.selectProfile('default');await api.flushCredentials();
  const request=api.listModels();await requested;
  api.selectProfile(other);
  reply({ok:true,json:async()=>({data:[{id:'stale-model'}]})});
  await assert.rejects(request,/配置已变化/);
  assert.deepEqual(Array.from(api.rememberedModels()),[]);
});

test('M06 quota retries preserve encrypted profiles, live catalogs, tests and reconnects',async()=>{
  const disk=store(),provider=codec(),write=disk.setItem,formats=vm.createContext({});
  vm.runInContext(source('formats'),formats);
  let quota=16000,rejected=0,calls=0;
  disk.setItem=(key,value)=>{
    if (value.length*2>quota) {rejected++;throw new DOMException('quota','QuotaExceededError');}
    write(key,value);
  };
  const key='private-quota-fixture', data=Array.from({length:10001},(_,i)=>({id:'writer-'+i,context_length:64000}));
  const api=model(disk,provider,{TAJsonRecovery:formats.TAJsonRecovery,TextDecoder,fetch:async(_url,init)=>{
    calls++;
    assert.equal(init.headers.Authorization,'Bearer '+key);
    return Response.json(init.method==='GET' ? {data} : {choices:[{message:{content:'Ready'},finish_reason:'stop'}]});
  }});
  await api.ready;
  for (let i=0;i<3;i++) {
    if (i) api.newProfile('Catalog '+i);
    api.save({providerId:'ollama',model:'writer-10000',key});
    const before=rejected;
    assert.equal((await api.connect()).models.length,data.length);
    assert.ok(rejected>before,'first catalog write hit quota');
    assert.equal(api.configured(),true);
    assert.equal(api.credentialStatus().issue,'');
    assert.equal(api.credentialStatus().pending,false);
    assert.match(api.credentialStatus().catalogWarning,/目录/);
    assert.equal(api.rememberedModels({current:true}).length,10001);
    assert.equal(await api.testMessage('Test'),'Ready');
    assert.equal((await api.connect()).models.length,data.length);
    assert.equal(calls,(i+1)*3);
  }
  const stored=disk.getItem('nijan-model');
  assert.ok(!stored.includes(key));
  for (const row of JSON.parse(stored).profiles) {
    assert.ok(row.sealedKey);
    assert.deepEqual(row.models.map(item=>item.id),['writer-10000']);
  }
  const reopened=model(disk,provider);await reopened.ready;
  assert.equal(reopened.profiles().length,3);assert.equal(reopened.load().key,key);
  assert.equal(reopened.capabilities().context,64000);
  assert.equal(reopened.configured(),true);
  quota=0;api.save({temperature:.5});
  await assert.rejects(api.flushCredentials(),/存储空间不足/);
  assert.equal(disk.getItem('nijan-model'),stored);
  quota=16000;await api.retryCredentials();
  assert.equal(api.credentialStatus().issue,'');assert.equal(api.configured(),true);
  // Even the selected metadata can be disposable when the remaining space is tiny.
  const critical=JSON.parse(disk.getItem('nijan-model'));
  for (const row of critical.profiles) row.models=[];
  quota=JSON.stringify(critical).length*2;
  assert.equal((await api.connect()).models.length,10001);
  assert.ok(JSON.parse(disk.getItem('nijan-model')).profiles.every(row=>!row.models.length));
  assert.equal(api.capabilities().context,64000);
  assert.equal(await api.testMessage('Test'),'Ready');
});
test('M06 aggregate UTF-16 catalog budget favors the active catalog and keeps each selected model',async()=>{
  const disk=store(), provider=codec(), data=Array.from({length:10000},(_,i)=>({
    id:('writer-'+i).padEnd(70,'x'),context_length:48000,max_output_tokens:8192,
  }));
  const api=model(disk,provider,{fetch:async()=>Response.json({data})});
  await api.ready;
  for (let i=0;i<2;i++) {
    if (i)api.newProfile('Second');
    api.save({providerId:'ollama',model:data[i].id});
    await api.connect();
  }
  const {profiles}=JSON.parse(disk.getItem('nijan-model'));
  assert.ok(profiles.reduce((bytes,row)=>bytes+JSON.stringify(row.models).length*2,0)<=4*1024*1024);
  assert.deepEqual(profiles[0].models.map(row=>row.id),[data[0].id]);
  assert.equal(profiles[1].models.length,10000);
  api.selectProfile('default');
  assert.equal(api.rememberedModels({current:true}).length,10000);
  assert.equal(api.capabilities().context,48000);
  await api.flushCredentials();
});

const vertexAccount=JSON.stringify({
  type:'service_account',project_id:'sample-project',client_email:'sample@example.invalid',private_key_id:'fixture-01',
  private_key:'-----BEGIN PRIVATE KEY-----\nfixture-private-signing-material\n-----END PRIVATE KEY-----\n',
});
const protectedConfig={
  providerId:'vertexai',vertexAuthMode:'full',vertexRegion:'us-east5',vertexServiceAccount:vertexAccount,
  vertexProjectId:'express-only',vertexProxyUrl:'https://relay.invalid/v1?key=fixture-query',vertexProxyKey:'fixture-proxy',
  key:'fixture-express',customHeaders:[{name:'X-Route',value:'fixture-route'}],model:'writer',useDesktopProxy:false,
};
const assertProtected=value=>assert.doesNotMatch(value,/PRIVATE KEY|private_key|fixture-(?:query|route|proxy|express|private-signing|secondary|url-key)/);
test('old named profiles and sealedKey bytes survive adding and clearing independently encrypted provider credentials',async()=>{
  const provider=codec(),rows=[];
  for(const [id,name] of [['writer','Author'],['reader','Reviewer']]){
    rows.push({id,name,sealedKey:await provider.seal(id,'old-'+id),models:[{id:'model-'+id,context:4096,efforts:['high']}],
      config:{baseUrl:'https://api.openai.com/v1',model:'model-'+id,protocol:'auto',reasoningEffort:'high',idleMinutes:8,
        temperature:.3,contextWindow:32000,profile:'weak-en'}});
  }
  const original=JSON.stringify({format:2,profiles:rows,active:'reader'});
  const disk=store(original),writer=model(disk,provider);
  await writer.ready;
  assert.equal(disk.getItem('nijan-model'),original);
  assert.equal(writer.load().providerId,'openai');assert.equal(writer.load().key,'old-reader');
  assert.equal(writer.capabilities().context,4096);
  writer.newProfile('Cloud');writer.save(protectedConfig);
  const cloud=writer.profiles().find(row=>row.active).id;
  await writer.flushCredentials();
  const saved=disk.getItem('nijan-model'),loaded=JSON.parse(saved);
  assertProtected(saved);
  assert.deepEqual(loaded.profiles.slice(0,2).map(r=>r.sealedKey),rows.map(r=>r.sealedKey));
  for(const slot of ['sealedKey','sealedVertexServiceAccount','sealedVertexProxyKey','sealedCustomHeaders','sealedVertexProxyUrl'])
    assert.ok(loaded.profiles[2][slot],slot);
  const reopened=model(disk,provider);await reopened.ready;
  const cloudConfig=reopened.load();
  for(const [key,value] of Object.entries(protectedConfig))
    assert.deepEqual(JSON.parse(JSON.stringify(cloudConfig[key])),value,key);
  reopened.save(cloudConfig);await reopened.flushCredentials();
  assert.equal(disk.getItem('nijan-model'),saved,'unchanged header rows must not invalidate a second editor');
  reopened.selectProfile('reader');
  assert.equal(reopened.load().key,'old-reader');assert.equal(reopened.load().vertexServiceAccount,'');
  assert.equal(reopened.load().customHeaders.length,0);
  reopened.save({customHeaders:{'X-Test':'fixture-secondary'},baseUrl:'https://fixture.invalid/?key=fixture-url-key'});
  reopened.selectProfile('writer');
  for(const [key,value] of Object.entries(rows[0].config))assert.equal(reopened.load()[key],value,key);
  assert.deepEqual(Array.from(reopened.rememberedModels()),['model-writer']);
  assert.equal(reopened.load().key,'old-writer');assert.equal(reopened.load().customHeaders.length,0);
  reopened.selectProfile(cloud);
  reopened.save({vertexServiceAccount:'',customHeaders:[],vertexProxyKey:''});
  await reopened.flushCredentials();
  const clearedRaw=disk.getItem('nijan-model');
  assertProtected(clearedRaw);
  const cleared=JSON.parse(clearedRaw).profiles.find(row=>row.id===cloud);
  assert.ok(!cleared.sealedVertexServiceAccount && !cleared.sealedCustomHeaders && !cleared.sealedVertexProxyKey);
  assert.equal(cleared.sealedKey,loaded.profiles[2].sealedKey);
  const again=model(disk,provider);await again.ready;
  assert.equal(again.load().key,'fixture-express');assert.equal(again.load().vertexServiceAccount,'');
  again.selectProfile('reader');
  assert.equal(again.load().baseUrl,'https://fixture.invalid/?key=fixture-url-key');
  assert.equal(again.load().customHeaders[0].value,'fixture-secondary');assert.equal(again.load().key,'old-reader');
  await again.flushCredentials();assertProtected(disk.getItem('nijan-model'));
});

test('temporary credentials are never written through address fields, even with long legacy profile ids',async()=>{
  const id='p'.repeat(512),baseUrl='https://fixture.invalid/path/fixture-url-key';
  const old=JSON.stringify({active:id,profiles:[{id,name:'Writer',config:{baseUrl,key:'fixture-url-key',model:'legacy'}}]});
  const provider=codec(),seal=provider.seal;
  provider.seal=async (profile,value)=>{assert.ok(profile.length<=512);return seal(profile,value);};
  const disk=store(old),client=model(disk,provider);await client.ready;
  assertProtected(disk.getItem('nijan-model'));
  client.save({vertexServiceAccount:vertexAccount});await client.flushCredentials();
  assertProtected(disk.getItem('nijan-model'));
  const reopened=model(disk,provider);await reopened.ready;
  assert.equal(reopened.load().baseUrl,baseUrl);assert.equal(reopened.load().key,'fixture-url-key');
  assert.equal(reopened.load().vertexServiceAccount,vertexAccount);
  const preset=model(store(JSON.stringify({providerId:'ollama',model:'demo'})),codec());await preset.ready;
  assert.equal(preset.load().baseUrl,'http://localhost:11434/v1');assert.equal(preset.load().protocol,'chat');
  assert.equal(preset.configured(),true);
});

test('browser AES-GCM keys remain non-extractable, and swapping encrypted fields never unlocks them',async()=>{
  // Only the tiny get/add key store is simulated. Encryption, binding and
  // decryption below run the actual browser codec against Web Crypto.
  let key;
  const indexedDB={open(){
    const request={result:{close(){},transaction(){
      const tx={objectStore:()=>({
        get(){const read={result:key};queueMicrotask(()=>{read.onsuccess();tx.oncomplete?.();});return read;},
        add(value,name){assert.equal(name,'model');key=value;},
      })};
      return tx;
    }}};
    queueMicrotask(()=>request.onsuccess());return request;
  }};
  const web=vm.createContext({indexedDB,crypto:webcrypto,TextEncoder,TextDecoder,btoa,atob});
  vm.runInContext(source('model-credentials'),web);
  const {seal,open}=web.TAModelKeyCodec;
  const provider={...codec(),seal,open},disk=store(),client=model(disk,provider);
  await client.ready;client.save(protectedConfig);await client.flushCredentials();
  assert.equal(key.extractable,false);await assert.rejects(webcrypto.subtle.exportKey('raw',key));
  const raw=disk.getItem('nijan-model'),saved=JSON.parse(raw),row=saved.profiles[0];
  assertProtected(raw);
  for(const field of ['sealedKey','sealedVertexServiceAccount','sealedVertexProxyKey','sealedCustomHeaders'])
    assert.match(row[field],/^web1\./);
  const reloaded=model(disk,provider);await reloaded.ready;
  assert.equal(reloaded.load().vertexServiceAccount,vertexAccount);
  [row.sealedKey,row.sealedVertexServiceAccount]=[row.sealedVertexServiceAccount,row.sealedKey];
  const tampered=JSON.stringify(saved);
  disk.setItem('nijan-model',tampered);
  const locked=model(disk,provider);await locked.ready;
  assert.equal(locked.credentialStatus().locked,true);assert.equal(locked.credentialStatus().recoverable,false);
  assert.equal(locked.load().vertexServiceAccount,'');assert.equal(locked.load().key,'');
  assert.throws(()=>locked.save({model:'lost'}));assert.equal(disk.getItem('nijan-model'),tampered);
  disk.setItem('nijan-model',raw);await locked.retryCredentials();
  assert.equal(locked.load().vertexServiceAccount,vertexAccount);
});

test('a bad provider envelope or failed verification preserves the prior registry through retry and explicit recovery',async()=>{
  const provider=codec(),disk=store(),client=model(disk,provider);await client.ready;
  client.save({model:'before',key:'fixture-express'});await client.flushCredentials();
  const before=disk.getItem('nijan-model'),read=provider.open;
  provider.open=async(id,value)=>{
    const plain=await read(id,value);
    if(plain===vertexAccount)throw Error('platform error '+vertexAccount);
    return plain;
  };
  client.save(protectedConfig);await assert.rejects(client.flushCredentials());
  assertProtected(JSON.stringify(client.credentialStatus()));assert.equal(disk.getItem('nijan-model'),before);
  provider.open=read;await client.retryCredentials();
  const after=JSON.parse(disk.getItem('nijan-model'));
  assert.ok(after.profiles[0].sealedVertexServiceAccount);
  after.profiles[0].sealedVertexServiceAccount='web1.invalid';
  const damaged=JSON.stringify(after);disk.setItem('nijan-model',damaged);
  const blocked=model(disk,provider);await blocked.ready;
  assert.equal(blocked.credentialStatus().recoverable,true);
  assert.equal(disk.getItem('nijan-model'),damaged);
  await blocked.rebuildCredentials(blocked.credentialStatus().recoveryToken);
  blocked.save(protectedConfig);await blocked.flushCredentials();
  assert.equal(disk.getItem('nijan-model'),damaged);assertProtected(provider.slots.get(1));
  const reopened=model(disk,provider);await reopened.ready;
  assert.equal(reopened.load().vertexServiceAccount,vertexAccount);
});

test('unprotected consumers retain new credentials only in memory and reject invalid provider settings before saving',async()=>{
  const disk=store(),client=model(disk);
  client.save(protectedConfig);
  assertProtected(JSON.stringify(disk.entries()));
  assert.equal(client.load().vertexServiceAccount,vertexAccount);
  assert.equal(client.load().customHeaders[0].value,'fixture-route');
  const before=disk.getItem('nijan-model');
  for(const patch of [{providerId:'unknown'},{vertexAuthMode:'bad'},{vertexRegion:'../../bad'},{vertexServiceAccount:{}},
    {customHeaders:'X-Test: bad'},{customHeaders:{'Host':'other.invalid'}},{allowEmptyKey:1},{useDesktopProxy:'yes'},
    {azureDeployment:123},{azureApiVersion:{}},{cloudflareAccountId:[]},{model:vertexAccount},
    {vertexServiceAccount:'x'.repeat(65537)},{openRouterTitle:vertexAccount}]){
    assert.throws(()=>client.save(patch));
    assert.equal(disk.getItem('nijan-model'),before);
  }
  assert.throws(()=>client.newProfile(vertexAccount),{code:'invalid-service-account'});
  const fresh=model(disk);assert.equal(fresh.load().key,'');assert.equal(fresh.load().vertexServiceAccount,'');
  assert.equal(fresh.load().vertexProxyKey,'');assert.equal(fresh.load().customHeaders.length,0);
});
test('single, zero-length and capped global previews correspond to the replacement result',()=>{
  const ctx=vm.createContext({});vm.runInContext(source('formats'),ctx);
  const check=ctx.TAFormats.regexTrial;
  const one=check('/a/','aba','X');assert.equal(one.matches.length,1);assert.equal(one.replaced,'Xba');
  const zero=check('/^/gm','day','*');assert.deepEqual(Array.from(zero.unmatched),['day']);
  const many=check('/a/g','aaaaaaaaaa','X');
  assert.equal(many.matches.length,8);assert.equal(many.moreMatches,true);assert.equal(many.replaced,'XXXXXXXXXX');
});

test('A10 standalone regex JSON preserves opaque data without extending the native sync or pack schema',()=>{
  const ctx=vm.createContext({});vm.runInContext(source('formats'),ctx);
  const {regexFromImport,regexToFile,regexToExport}=ctx.TAFormats;
  for(const id of [0,'0']){
    const extras={extensions:{vendor:{flag:false,nested:[0,'0','',[false,{k:0}]]}},data:{opaque:0},custom:'',hidden:false};
    const incoming={id,...structuredClone(extras),scriptName:'Example',findRegex:'x',replaceString:'y',workSource:{bookId:0}};
    const [local]=regexFromImport(incoming);
    incoming.extensions.vendor.nested.length=0;
    Object.assign(local,{id:'new-local',scriptName:'Edited',findRegex:'/y/g',workSource:{characterId:0}});
    local.stExtras.findRegex='stale';
    const [wire]=regexToExport([local]),[file]=regexToFile([local]);
    assert.equal(file.id,id);assert.equal(file.scriptName,'Edited');assert.equal(file.findRegex,'/y/g');
    assert.deepEqual(JSON.parse(JSON.stringify(file)),{...extras,...JSON.parse(JSON.stringify(wire))});
    assert.ok(!Object.hasOwn(wire,'extensions') && !Object.hasOwn(wire,'data'));
    assert.doesNotMatch(JSON.stringify([wire,file]),/workSource|stExtras|new-local/);
    file.extensions.vendor.flag=true;
    assert.equal(regexToFile([local])[0].extensions.vendor.flag,false);
  }
});

test('both cancellation and a deadline terminate the Worker; an old reply cannot settle a subsequent run',async()=>{
  const workers=[],alarms=new Map();
  class PendingWorker {
    constructor(){workers.push(this);}
    postMessage(message){this.message=message;}
    terminate(){this.terminated=true;}
  }
  let next=0;
  const ctx=vm.createContext({Blob,URL,Worker:PendingWorker,setTimeout:fn=>{alarms.set(++next,fn);return next;},clearTimeout:id=>alarms.delete(id)});
  vm.runInContext(source('formats'),ctx);vm.runInContext(source('regex-runner'),ctx);
  const runner=ctx.TARegexRunner.createRunner(), run=()=>runner.run('hello',['hello'],'world');
  const initial=run();assert.deepEqual(Array.from(workers[0].message.samples),['hello']);
  runner.cancel();await assert.rejects(initial,/取消/);assert.equal(workers[0].terminated,true);
  const slow=run();[...alarms.values()][0]();await assert.rejects(slow,/超时/);assert.equal(workers[1].terminated,true);
  const final=run();workers[0].onmessage({data:['stale']});workers[2].onmessage({data:['current']});
  assert.deepEqual(await final,['current']);assert.equal(workers[2].terminated,true);assert.equal(alarms.size,0);
});
