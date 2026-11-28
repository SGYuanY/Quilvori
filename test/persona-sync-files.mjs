import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import files from '../electron/persona-sync.js';

const format=globalThis.TAPersonaSettings;
const key='pilot A.png', twin='pilot B.png', profile='default-user';
const sample={
  username:'Aster',user_avatar:key,extension_settings:{other:{longId:'retain-raw-number',escaped:'} | { \\"'}},
  power_user:{personas:{[key]:'Aster',[twin]:'Aster'},default_persona:twin,
    persona_descriptions:{[key]:{description:'Morning',vendor:{id:7},connections:[{type:'character',id:'Ferry.png'}]},[twin]:{description:'Twin'}},
    persona_description:'Morning',persona_description_lorebook:'',arbitrary:17}
};
const source='\uFEFF'+JSON.stringify(sample,null,2).replace('"retain-raw-number"','90071992547409931527').replaceAll('\n','\r\n')+'\r\n';
const parse=text=>JSON.parse(text.replace(/^\uFEFF/,''));

test('older string-valued injection settings survive unrelated profile edits verbatim', () => {
  const old = JSON.stringify({power_user:{personas:{[key]:'Aster'},persona_descriptions:{
    [key]:{description:'Morning',position:'4',depth:'02',role:'1'}
  }}});
  assert.equal(format.inspect(old,key).values.depth,2);
  const fresh = format.patch(old,key,{description:'Night',depth:2});
  assert.equal(fresh,old.replace('"Morning"','"Night"'));
  assert.throws(()=>format.patch(old,key,{depth:'2'}));
});

async function fixture(t) {
  const parent=await fs.realpath(os.tmpdir()),root=await fs.mkdtemp(path.join(parent,'quilvori-persona-sync-'));
  t.after(async()=>{
    const resolved=await fs.realpath(root);
    assert.equal(path.dirname(resolved),parent);assert.match(path.basename(resolved),/^quilvori-persona-sync-/);
    await fs.rm(resolved,{recursive:true,force:true,maxRetries:5,retryDelay:80});
  });
  const directory=path.join(root,profile),file=path.join(directory,'settings.json');
  await fs.mkdir(directory);await fs.writeFile(file,source);
  return {directory,file,service:files.createPersonaSync()};
}

test('one native avatar is selected even with identical names, preserving extensions, locks, default and untouched JSON tokens',()=>{
  const old=format.inspect(source,key);
  assert.equal(old.active,true);assert.equal(old.isDefault,false);assert.equal(old.values.depth,2);
  const updated=format.patch(source,key,{description:'Night watch: {{user}} "writes" | quietly.\nNext.',depth:5,role:1,lorebook:'Harbor'});
  const after=parse(updated),p=after.power_user;
  assert.ok(updated.includes('90071992547409931527'));assert.ok(updated.startsWith('\uFEFF'));assert.ok(updated.endsWith('\r\n'));
  assert.deepEqual(p.persona_descriptions[twin],sample.power_user.persona_descriptions[twin]);
  assert.equal(p.default_persona,twin);assert.deepEqual(p.persona_descriptions[key].connections,sample.power_user.persona_descriptions[key].connections);
  assert.deepEqual(p.persona_descriptions[key].vendor,{id:7});assert.equal(p.persona_description_depth,5);
  assert.equal(p.persona_description_role,1);assert.equal(p.persona_description_lorebook,'Harbor');
  assert.equal(p.persona_description,p.persona_descriptions[key].description);
  const renamed=parse(format.patch(updated,twin,{name:'Twin Ace',description:'Twin changed'}));
  assert.equal(renamed.username,'Aster');assert.equal(renamed.power_user.persona_description,p.persona_description);
  assert.equal(format.patch(updated,key,{description:p.persona_description}),updated);
  assert.throws(()=>format.patch(source,key,{avatar:'elsewhere.png'}),/invalid/);
  assert.throws(()=>format.patch(source,'missing.png',{description:'x'}),/missing-persona/);
  assert.throws(()=>format.patch(source,key,{role:11}),/invalid/);
});

test('sparse valid existing persona accepts new descriptor fields without editing adjacent JSON',()=>{
  const text='{"username":"Reader","user_avatar":"r.png","power_user":{"personas":{"r.png":"Reader"},"persona_descriptions":{},"ext":[{"code":2.00}]}}';
  const edits={title:'Agent',position:4,role:2},updated=format.patch(text,'r.png',edits);
  assert.ok(updated.includes('"ext":[{"code":2.00}]'));
  assert.deepEqual(parse(updated).power_user.persona_descriptions['r.png'],edits);
  assert.equal(parse(updated).power_user.persona_description_position,4);
});

test('desktop writes only confirmed fields to the matching profile and undo after restart restores the original bytes',async t=>{
  const {directory,file,service}=await fixture(t);
  await assert.rejects(service.bind(file,'other-user',key),{code:'persona-sync-profile'});
  const bound=await service.bind(file,profile,key);
  assert.equal(bound.persona.values.name,'Aster');assert.equal(bound.canRestore,false);
  assert.doesNotMatch(JSON.stringify(bound),/extension_settings|9007199254740993|Ferry\.png|default-user/);
  const receipt=await service.write(bound.target,bound.hash,{name:'Skipper',description:'Day two'},'ui-1');
  assert.equal(receipt.canRestore,true);assert.equal(receipt.persona.values.name,'Skipper');
  assert.equal(parse(await fs.readFile(file,'utf8')).username,'Skipper');
  const retry=await service.write(bound.target,bound.hash,{name:'Skipper',description:'Day two'},'ui-1');
  assert.equal(retry.hash,receipt.hash);
  assert.deepEqual((await fs.readdir(directory)).sort(),['.quilvori-persona-sync','settings.json']);
  const reopened=files.createPersonaSync(),sibling=await reopened.bind(file,profile,twin);
  assert.equal(sibling.canRestore,false);await assert.rejects(reopened.restore(sibling.target,sibling.hash,'wrong-persona'),{code:'persona-sync-no-backup'});
  const selected=await reopened.bind(file,profile,key);assert.equal(selected.canRestore,true);
  await reopened.restore(selected.target,selected.hash,'undo-1');
  assert.deepEqual(await fs.readFile(file),Buffer.from(source));
});

test('an external edit after preview blocks the write or restore and a mismatched profile cannot grant it',async t=>{
  const {file,service}=await fixture(t),bound=await service.bind(file,profile,key);
  const other=source.replace('Morning','Outside');await fs.writeFile(file,other);
  await assert.rejects(service.write(bound.target,bound.hash,{name:'New'},'stale'),{code:'persona-sync-changed'});
  assert.equal(await fs.readFile(file,'utf8'),other);
  const current=await service.bind(file,profile,key),saved=await service.write(current.target,current.hash,{name:'New'},'new');
  await fs.writeFile(file,source);
  await assert.rejects(service.restore(saved.target,saved.hash,'undo-stale'),{code:'persona-sync-changed'});
  assert.deepEqual(await fs.readFile(file),Buffer.from(source));
});

const onWindows={skip:process.platform!=='win32'};
function withSharingFailures(file,onAttempt) {
  let attempts=0;
  const service=files.createPersonaSync({...fs,async rename(from,to) {
    if(to===file){
      const code=await onAttempt(from,++attempts);
      if(code)throw Object.assign(new Error('Test Windows file contention'),{code,syscall:'rename',path:from,dest:to});
    }
    return fs.rename(from,to);
  }});
  return {service,count:()=>attempts};
}
test('Windows retries a transient publication lock and retains the original for restore',onWindows,async t=>{
  const {file}=await fixture(t),writer=withSharingFailures(file,(_stage,attempt)=>attempt===1?'EPERM':null);
  const bound=await writer.service.bind(file,profile,key);
  const result=await writer.service.write(bound.target,bound.hash,{title:'Pilot'},'retry-write');
  assert.equal(writer.count(),2);assert.equal(result.persona.values.title,'Pilot');assert.equal(result.canRestore,true);
  await writer.service.restore(bound.target,result.hash,'retry-restore');assert.equal(await fs.readFile(file,'utf8'),source);
});
test('Windows rejects edits to either the source or the staged revision between publication attempts',onWindows,async t=>{
  for(const edit of ['destination','stage']){
    const {file}=await fixture(t),external=source.replace('Morning','Outside');
    const writer=withSharingFailures(file,async(stage,attempt)=>{
      if(attempt===1){await fs.writeFile(edit==='destination'?file:stage,external);return 'EBUSY';}
    });
    const bound=await writer.service.bind(file,profile,key);
    await assert.rejects(writer.service.write(bound.target,bound.hash,{title:'Pilot'},'contended'),{code:'persona-sync-changed'});
    assert.equal(writer.count(),1);assert.equal(await fs.readFile(file,'utf8'),edit==='destination'?external:source);
  }
});
test('Windows stops on persistent contention and propagates unrelated publication errors immediately',onWindows,async t=>{
  for(const [code,expected] of [['EACCES',4],['EIO',1]]){
    const {file}=await fixture(t),writer=withSharingFailures(file,()=>code);
    const bound=await writer.service.bind(file,profile,key);
    await assert.rejects(writer.service.write(bound.target,bound.hash,{title:'Pilot'},'busy'),{code});
    assert.equal(writer.count(),expected);assert.equal(await fs.readFile(file,'utf8'),source);
  }
});
