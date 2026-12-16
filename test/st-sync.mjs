import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import sync from '../electron/st-sync.js';
import syncFiles from '../electron/st-sync-files.js';
import themes from '../electron/theme-install.js';
import storyFiles from '../electron/story-files.js';
import '../js/formats.js';

const bytes=value=>Buffer.from(JSON.stringify(value));
const json=async file=>JSON.parse((await fs.readFile(file,'utf8')).replace(/^\uFEFF/,''));
const world=(name,content)=>({path:'worlds/'+name+'.json',bytes:bytes({entries:{0:{content}}})});
const quick=name=>({path:'QuickReplies/'+name+'.json',bytes:bytes({version:2,name,qrList:[]})});
const script=(id,scriptName,findRegex)=>TAFormats.regexToExport([{id,scriptName,findRegex}])[0];
const preset={id:0,name:'Writing',blocks:[{name:'Style',id:0,content:'Present tense',enabled:true}]};
const expectOK=result=>{ assert.equal(result.ok,true,JSON.stringify(result)); return result; };
const states=preview=>expectOK(preview).items.map(item=>item.state);
const exists=async file=>fs.lstat(file).then(()=>true,error=>{ if (error.code==='ENOENT') return false; throw error; });

async function fixture(t) {
  const base=await fs.realpath(os.tmpdir());
  const root=await fs.mkdtemp(path.join(base,'quilvori-st-sync-'));
  t.after(async()=>{
    const actual=await fs.realpath(root);
    assert.equal(path.dirname(actual),base);
    assert.match(path.basename(actual),/^quilvori-st-sync-/);
    await fs.rm(actual,{recursive:true,force:true,maxRetries:4,retryDelay:100});
  });
  const data=path.join(root,'data'), profile=path.join(data,'reader');
  const file=name=>path.join(profile,name);
  await fs.mkdir(file('characters'),{recursive:true});
  await fs.writeFile(file('settings.json'),'{"keep":"original"}');
  const plan=async payload=>expectOK(await sync.plan(profile,payload));
  const apply=async(payload,options)=>expectOK(await sync.apply(profile,payload,options || await plan(payload)));
  const vault=file('.quilvori-st-sync');
  return {root,data,profile,file,plan,apply,vault,receipt:path.join(vault,'last-transaction.json')};
}

test('fresh profiles resolve directly and under ST or data, without provisioning any directories on scan',async t=>{
  const {profile,data,root,file}=await fixture(t);
  for (const target of [profile,data,root]) {
    const info=expectOK(await sync.inspect(target));
    assert.equal(info.user,'reader');assert.deepEqual(info.presets,[]);assert.equal(info.last,null);
  }
  const guest=path.join(data,'guest');
  await fs.mkdir(path.join(guest,'themes'),{recursive:true});
  await fs.writeFile(path.join(guest,'settings.json'),'{}');
  await fs.mkdir(path.join(data,'not-ST'));
  await fs.writeFile(path.join(data,'not-ST','settings.json'),'{}');
  for (const dir of [data,root]) {
    assert.deepEqual(await sync.inspect(dir),{ok:false,code:'choose-user',users:['guest','reader']});
    assert.equal((await sync.plan(dir,{story:true})).code,'choose-user');
    assert.equal((await sync.inspect({path:dir,user:'../reader'})).code,'unknown-user');
    expectOK(await sync.plan({path:dir,user:'reader'},{story:true}));
  }
  assert.deepEqual((await fs.readdir(profile)).sort(),['characters','settings.json']);
  assert.equal(await exists(file('.quilvori-st-sync')),false);
});

test('the same fresh profile works in the theme workshop, provisioning only on a confirmed install',async t=>{
  const {root,file}=await fixture(t);
  const target={path:root,user:'reader'};
  assert.deepEqual(expectOK(await themes.inspectTarget(target)).themes,[]);
  assert.equal(await exists(file('themes')),false);
  const theme={name:'Sample',main_text_color:'#faefde'};
  const failure={...fs,link:async()=>{throw Object.assign(new Error(),{code:'EXDEV'});}};
  assert.equal((await themes.installTheme(target,{theme},failure)).code,'unsupported-filesystem');
  assert.equal(await exists(file('themes')),false);
  const result=expectOK(await themes.installTheme(target,{theme}));
  assert.deepEqual(expectOK(await themes.inspectTarget(target)).themes,[result.themeName]);
});

test('only native asset paths and content are admitted, never raw code, settings or API preset files',async t=>{
  const {profile}=await fixture(t);
  for (const target of ['../outside.json','settings.json','worlds/COM1.json','worlds/aux .json',
    'worlds/x:y.json','characters/other/joy.png','extensions/quilvori-story/index.js',
    'OpenAI Settings/x.json','QuickReplies/mismatch.json','characters/portrait.png']) {
    const result=await sync.plan(profile,{files:[{path:target,bytes:world('x','y').bytes}]});
    assert.equal(result.ok,false,target);
  }
  assert.equal((await sync.plan(profile,{files:[world('A','1'),world('a','2')]})).code,'duplicate');
  assert.equal((await sync.plan(profile,{presets:[preset],mode:'inject',presetFile:'../settings.json'})).ok,false);
  assert.equal((await sync.plan(profile,{story:['index.js']})).ok,false);
  assert.equal((await sync.plan(profile,{files:[quick('A')],regex:[{scriptName:'x',findRegex:'x',unrelated:'y'}]})).code,'invalid-file');
});

test('junctions, linked targets and redirected backup directories cannot escape the profile',async t=>{
  const {root,profile,file,vault}=await fixture(t);
  const outside=path.join(root,'elsewhere');
  await fs.mkdir(outside);
  const linkDir=async dest=>fs.symlink(outside,dest,process.platform==='win32'?'junction':'dir');
  await linkDir(file('worlds'));
  const payload={files:[world('X','test')]};
  assert.match((await sync.plan(profile,payload)).code,/^unsafe-(directory|path)$/);
  await fs.unlink(file('worlds'));
  await fs.mkdir(file('worlds'));
  const external=path.join(outside,'keep.json');
  await fs.writeFile(external,'preserved');
  const target=file('worlds/X.json');
  await fs.link(external,target);
  assert.equal((await sync.plan(profile,payload)).code,'unsafe-path');
  await fs.unlink(target);
  // Windows without Developer Mode disallows file symlinks. Exercise the
  // symlink lstat branch there with a junction in place of the regular file.
  try { await fs.symlink(external,target,'file'); }
  catch (error) {
    if (process.platform!=='win32' || error.code!=='EPERM') throw error;
    await linkDir(target);
  }
  assert.equal((await sync.plan(profile,payload)).code,'unsafe-path');
  await linkDir(vault);
  assert.equal((await sync.inspect(profile)).code,'unsafe-path');
  assert.equal(await fs.readFile(external,'utf8'),'preserved');
  assert.deepEqual(await fs.readdir(outside),['keep.json']);
});

test('three states, per-file and per-script choices, opaque settings and BOM survive a no-op and rollback',async t=>{
  const {profile,file,plan,apply,receipt}=await fixture(t);
  const source={power_user:{theme:'hidden'},extension_settings:{other:{config:[1,2]},regex:[
    {...script(0,'Zero','old'),plugin:['opaque']},script(3,'Foreign','abc'),script(4,'Format','hand edited'),
  ]}};
  const original=Buffer.from('\uFEFF'+JSON.stringify(source)+'\n');
  await fs.writeFile(file('settings.json'),original);
  await fs.mkdir(file('worlds'));
  const kept=world('Handwritten','keep');
  await fs.writeFile(file(kept.path),kept.bytes);
  const qr=quick('Choices');
  const payload={files:[world('Handwritten','replacement'),qr,world('Added','new')],regex:[
    script('0','Zero','updated'),script(3,'Foreign','abc'),script('sec_format_rx','Format','new'),script('add','New','added')]};
  const preview=await plan(payload);
  assert.deepEqual(states(preview),['update','create','create','update','update','update','create']);
  assert.equal(JSON.stringify(preview).includes('hidden'),false);
  const result=await apply(payload,{revision:preview.revision,selected:[1,2,3,6].map(i=>preview.items[i].key)});
  assert.equal(result.count,3);
  assert.deepEqual(await fs.readFile(file(kept.path)),kept.bytes);
  const expected=structuredClone(source);
  expected.extension_settings.regex[0].findRegex='updated';
  expected.extension_settings.regex[0].id='0';
  expected.extension_settings.regex.push(payload.regex.at(-1));
  assert.deepEqual(await json(file('settings.json')),expected);
  assert.equal((await fs.readFile(file('settings.json'),'utf8'))[0],'\uFEFF');
  const history=await fs.readFile(receipt);
  const again=await plan(payload);
  assert.deepEqual(states(again),['update','unchanged','unchanged','unchanged','update','update','unchanged']);
  const stamp=await fs.stat(file('settings.json'),{bigint:true});
  assert.equal((await apply(payload,{revision:again.revision,selected:[]})).count,0);
  assert.deepEqual(await fs.readFile(receipt),history);
  assert.equal((await fs.stat(file('settings.json'),{bigint:true})).mtimeNs,stamp.mtimeNs);
  assert.deepEqual((await sync.inspect(profile)).last,result.last);
  expectOK(await sync.rollback(profile,result.last));
  assert.deepEqual(await fs.readFile(file('settings.json')),original);
  assert.equal(await exists(file(qr.path)),false);
  assert.equal(await exists(file('worlds/Added.json')),false);
  assert.equal(await exists(receipt),false);
});

test('preset injection preserves unrelated slots and settings, independent files keep native parameters on resync',async t=>{
  const {profile,file,plan,apply}=await fixture(t);
  const dir='OpenAI Settings/', old=file(dir+'Native.json');
  await fs.mkdir(file(dir));
  const existing={temperature:0.23,model:'native',opaque:{key:'not public'},prompts:[
    {identifier:'main',marker:true},{identifier:'sec_style',enabled:true,content:'kept'},
    {identifier:'chatHistory',marker:true,custom:'keep'},
  ],prompt_order:[{character_id:100001,order:['main','sec_style','chatHistory'].map(identifier=>({identifier,enabled:true}))}]};
  await fs.writeFile(old,bytes(existing));
  assert.deepEqual((await sync.inspect(profile)).presets,['Native.json']);
  const inject={mode:'inject',presetFile:'Native.json',presets:[{...preset,disabledIdentifiers:['sec_style']}]};
  const preview=await plan(inject);
  assert.deepEqual(states(preview),['create','update']);
  assert.equal(JSON.stringify(preview).includes('not public'),false);
  await apply(inject,preview);
  const data=await json(old);
  assert.deepEqual(data.prompts.filter(p=>p.marker),[existing.prompts[0],existing.prompts[2]]);
  assert.deepEqual(data.prompts[1],{...existing.prompts[1],enabled:false});
  assert.deepEqual(data.prompt_order[0].order.map(row=>row.identifier),['main','sec_style','0','chatHistory']);
  for (const key of ['temperature','model','opaque']) assert.deepEqual(data[key],existing[key]);
  assert.deepEqual(states(await plan(inject)),['unchanged','unchanged']);
  const payload={presets:[structuredClone(preset)]};
  await apply(payload);
  const independent=file(dir+'Writing.json'), native=await json(independent);
  assert.equal(native.format,undefined);
  assert.deepEqual(native.prompts.filter(row=>row.marker).map(row=>row.identifier),[
    'main','worldInfoBefore','personaDescription','charDescription','charPersonality','scenario',
    'worldInfoAfter','dialogueExamples','chatHistory']);
  assert.equal(native.prompt_order[0].order.at(-2).identifier,'0');
  native.temperature=0.073;native.api_options={unknown:0};
  await fs.writeFile(independent,bytes(native));
  payload.presets[0].blocks[0].content='New prose';
  await apply(payload);
  const updated=await json(independent);
  assert.equal(updated.temperature,0.073);assert.deepEqual(updated.api_options,native.api_options);
  assert.equal(updated.prompts.find(row=>row.identifier==='0').content,'New prose');
  assert.deepEqual(states(await plan(payload)),['unchanged']);
});

test('the bundled kit installs ten trusted inputs, prunes an older snapshot and restores an update',async t=>{
  const {profile,file,plan,apply,vault,receipt}=await fixture(t);
  const payload={story:true};
  const installed=await apply(payload);
  assert.equal(storyFiles.length,10);
  assert.equal(installed.count,10);
  const old=await json(receipt);
  const dest=name=>file('extensions/quilvori-story/'+path.basename(name));
  for (const name of storyFiles) {
    const expected=(await fs.readFile(new URL('../'+name,import.meta.url),'utf8')).replaceAll('\r\n','\n');
    assert.equal(await fs.readFile(dest(name),'utf8'),expected);
  }
  assert.deepEqual(states(await plan(payload)),Array(10).fill('unchanged'));
  await fs.writeFile(dest('index.js'),'old edition');
  const second=await apply(payload);
  assert.equal(second.count,1);
  assert.equal(await exists(path.join(vault,old.id)),false);
  assert.equal((await sync.rollback(profile,installed.last)).code,'profile-changed');
  expectOK(await sync.rollback(profile,second.last));
  assert.equal(await fs.readFile(dest('index.js'),'utf8'),'old edition');
  assert.deepEqual(await fs.readdir(vault),[]);
});

test('unknown numeric fields preserve native JSON precision when rewriting a document',async t=>{
  const {file,apply}=await fixture(t);
  const opaque='"external":[9007199254740993,0.123456789123456789,1e400]';
  await fs.writeFile(file('settings.json'),'{'+opaque+'}');
  await fs.mkdir(file('OpenAI Settings'));
  await fs.writeFile(file('OpenAI Settings/P.json'),'{'+opaque+',"prompts":[]}');
  await apply({presets:[preset],mode:'inject',presetFile:'P.json',regex:[script(0,'Test','x')]});
  for (const name of ['settings.json','OpenAI Settings/P.json']) {
    assert.ok((await fs.readFile(file(name),'utf8')).replace(/\s/g,'').includes(opaque));
  }
});

test('preview covers settings, preset, other targets, submitted bytes and parent directory identity',async t=>{
  const {file,plan,profile,vault}=await fixture(t);
  const pathA='OpenAI Settings/A.json';
  await fs.mkdir(file('OpenAI Settings'));
  await fs.writeFile(file(pathA),'{"prompts":[]}');
  const payload={files:[quick('Q'),world('A','alpha')],mode:'inject',presetFile:'A.json',presets:[preset]};
  for (const name of ['settings.json',pathA,'worlds/A.json']) {
    const snapshot=await plan(payload);
    await fs.mkdir(path.dirname(file(name)),{recursive:true});
    await fs.writeFile(file(name),'external edit');
    assert.equal((await sync.apply(profile,payload,snapshot)).code,'profile-changed');
    assert.equal(await fs.readFile(file(name),'utf8'),'external edit');
    await fs.writeFile(file(name),'{"prompts":[]}');
  }
  const snapshot=await plan(payload);
  const modified={...payload,files:[quick('Q'),world('A','bravo')]};
  assert.equal((await sync.apply(profile,modified,snapshot)).code,'profile-changed');
  await fs.rename(file('worlds'),file('former'));
  await fs.mkdir(file('worlds'));
  await fs.rename(file('former/A.json'),file('worlds/A.json'));
  assert.equal((await sync.apply(profile,payload,snapshot)).code,'profile-changed');
  assert.equal(await exists(file('QuickReplies')),false);
  assert.equal(await exists(vault),false);
});

test('a failed replacement reverts prior changes, removes staging and preserves the earlier rollback point',async t=>{
  const {file,plan,profile,apply,vault,receipt}=await fixture(t);
  const prior=await apply({files:[world('A','first')]});
  const first=await fs.readFile(receipt), old=await fs.readFile(file('worlds/A.json'));
  const payload={files:[world('A','second'),quick('New')],regex:[script(1,'RX','a')]};
  const io={...fs,async link(from,to) {
    if (to===file('settings.json') && from.endsWith('.new')) throw Object.assign(new Error('unsupported'),{code:'EXDEV'});
    return fs.link(from,to);
  }};
  const result=await sync.apply(profile,payload,await plan(payload),io);
  assert.equal(result.code,'unsupported-filesystem');
  assert.deepEqual(await fs.readFile(receipt),first);
  assert.deepEqual(await fs.readFile(file('worlds/A.json')),old);
  assert.equal(await exists(file('QuickReplies')),false);
  assert.deepEqual((await fs.readdir(vault)).sort(),[JSON.parse(first).id,'last-transaction.json'].sort());
  expectOK(await sync.rollback(profile,prior.last));
});

test('races during publication preserve competing writes and revert this transaction only',async t=>{
  const {file,plan,profile,vault}=await fixture(t);
  const payload={files:[world('A','new'),quick('B')]};
  for (const name of ['QuickReplies/B.json','settings.json']) {
    const io={...fs,async link(from,to){
      if (to===file('QuickReplies/B.json')) await fs.writeFile(file(name),'{"external":true}');
      return fs.link(from,to);
    }};
    const result=await sync.apply(profile,payload,await plan(payload),io);
    assert.equal(result.code,'profile-changed');
    assert.deepEqual(await json(file(name)),{external:true});
    assert.equal(await exists(file('worlds/A.json')),false);
    assert.equal(await exists(vault),false);
    if (name!=='settings.json') await fs.unlink(file(name));
  }
});

test('rollback preflights all hashes, names the conflicting file and can recover from a partial rollback',async t=>{
  const {file,apply,profile,receipt}=await fixture(t);
  const payload={files:[world('A','new'),quick('New')],regex:[script(0,'Zero','x')]};
  const journal=(await apply(payload)).last;
  const snapshot=await fs.readFile(receipt);
  const settings=await fs.readFile(file('settings.json'));
  await fs.writeFile(file('settings.json'),'manual edit');
  assert.deepEqual(await sync.rollback(profile,journal),{ok:false,code:'rollback-conflict',file:'settings.json'});
  assert.equal(await fs.readFile(file('settings.json'),'utf8'),'manual edit');
  await fs.writeFile(file('settings.json'),settings);
  const io={...fs,async link(from,to) {
    if (to===file('settings.json') && from.endsWith('.new')) throw Object.assign(new Error('full'),{code:'ENOSPC'});
    return fs.link(from,to);
  }};
  assert.equal((await sync.rollback(profile,journal,io)).code,'write-failed');
  assert.deepEqual(await fs.readFile(receipt),snapshot);
  for (const row of payload.files) assert.deepEqual(await fs.readFile(file(row.path)),row.bytes);
  expectOK(await sync.rollback(profile,journal));
  assert.deepEqual(await json(file('settings.json')),{keep:'original'});
  assert.equal(await exists(receipt),false);
});

test('bounded retry clears transient EBUSY and EPERM without abandoning a published file',async t=>{
  const {file,plan,profile,vault}=await fixture(t);
  const payload={files:[world('A','new')]};
  let attempts=0;
  const io={...fs,async unlink(name){
    if (name.endsWith('0.new') && ++attempts<3) {
      throw Object.assign(new Error('busy'),{code:attempts===1?'EBUSY':'EPERM'});
    }
    return fs.unlink(name);
  }};
  const result=expectOK(await sync.apply(profile,payload,await plan(payload),io));
  assert.equal(attempts,3);
  assert.equal((await fs.stat(file('worlds/A.json'))).nlink,1);
  assert.deepEqual(await fs.readFile(file('worlds/A.json')),payload.files[0].bytes);
  expectOK(await sync.rollback(profile,result.last));
  assert.equal(await exists(file('worlds/A.json')),false);
  assert.deepEqual(await fs.readdir(vault),[]);
});

test('corrupt backups and paths supplied via edited receipts fail closed',async t=>{
  const {file,profile,apply,receipt,vault}=await fixture(t);
  const result=await apply({regex:[script(0,'Zero','x')]});
  const manifest=await json(receipt), settings=await fs.readFile(file('settings.json'));
  await fs.writeFile(path.join(vault,manifest.id,'0.bak'),'tamper');
  assert.equal((await sync.rollback(profile,result.last)).code,'invalid-backup');
  manifest.files[0].file='../unrelated';
  await fs.writeFile(receipt,bytes(manifest));
  assert.equal((await sync.inspect(profile)).code,'invalid-backup');
  assert.deepEqual(await fs.readFile(file('settings.json')),settings);
});

test('the actual displaced inode is checked for updates, undo updates and undo creations',async t=>{
  for (const operation of ['update','undo-update','undo-create','same-bytes','in-place']) {
    const {profile,file,plan,apply}=await fixture(t);
    const original=world('A','old'), payload={files:[world('A','next')]};
    await fs.mkdir(file('worlds'));
    const target=file(original.path);
    if (operation!=='undo-create') await fs.writeFile(target,original.bytes);
    const preview=await plan(payload);
    const undo=operation.startsWith('undo') && (await apply(payload,preview)).last;
    const other=operation==='same-bytes' ? original.bytes : world('A','external').bytes;
    let external;
    const io={...fs,async rename(from,to) {
      if (from===target && !external) {
        if (operation==='in-place') await fs.writeFile(target,other);
        else {
          await fs.writeFile(file('external.tmp'),other);
          await fs.rename(file('external.tmp'),target);
        }
        external=await fs.stat(target,{bigint:true});
      }
      return fs.rename(from,to);
    }};
    const result=undo ? await sync.rollback(profile,undo,io) : await sync.apply(profile,payload,preview,io);
    assert.equal(result.code,'profile-changed',operation);
    assert.equal((await fs.stat(target,{bigint:true})).ino,external.ino);
    assert.deepEqual(await fs.readFile(target),other);
    assert.deepEqual(expectOK(await sync.inspect(profile)).last,undo || null);
  }
});

test('two consecutive external saves retain both competing versions and a manual recovery location',async t=>{
  const {file,profile,plan}=await fixture(t);
  const target=file('worlds/A.json'), payload={files:[world('A','our draft')]};
  await fs.mkdir(file('worlds'));
  await fs.writeFile(target,'old');
  const io={...fs,async rename(from,to) {
    if (from!==target) return fs.rename(from,to);
    await fs.writeFile(file('save.tmp'),'first save');
    await fs.rename(file('save.tmp'),target);
    await fs.rename(from,to);
    await fs.writeFile(target,'second save');
  }};
  const result=await sync.apply(profile,payload,await plan(payload),io);
  assert.equal(result.code,'profile-changed');
  assert.match(result.file,/^\.quilvori-st-sync\/[\da-f-]+\/0\.bak$/);
  assert.equal(await fs.readFile(file(result.file),'utf8'),'first save');
  assert.equal(await fs.readFile(target,'utf8'),'second save');
  const next=await sync.inspect(profile);
  assert.equal(next.code,'recovery-needed');
  assert.equal((await sync.rollback(profile,{recover:next.recovery.revision})).code,'recovery-needed');
  assert.equal(await fs.readFile(file(result.file),'utf8'),'first save');
  assert.equal(await fs.readFile(target,'utf8'),'second save');
});

// Freeze every subsequent profile operation, including attempts to compensate
// in catch. Reopen with a fresh service and the same private userData directory.
function interruptAfter(method,match) {
  let stopped=false;
  return new Proxy(fs,{get(target,key) {
    if (typeof target[key]!=='function') return target[key];
    return async(...args)=>{
      if (stopped) throw new Error('simulated process interruption');
      const result=await target[key](...args);
      if (method===key && match(...args)) {
        stopped=true;
        throw new Error('simulated process interruption');
      }
      return result;
    };
  }});
}

test('interruption at each publication boundary blocks retries and requires a verified recovery',async t=>{
  for (const step of ['first asset','missing settings','receipt']) {
    const {root,file,profile,receipt,vault}=await fixture(t);
    const userData=path.join(root,'private'), api=sync.createSync(userData);
    const first={files:[world('A','first'),world('B','first')]};
    const prior=expectOK(await api.apply(profile,first,expectOK(await api.plan(profile,first))));
    const priorBytes=await fs.readFile(receipt);
    const payload={files:[world('A','next'),world('B','next')],regex:[script(1,'RX','ok')]};
    const preview=expectOK(await api.plan(profile,payload));
    const io=step==='first asset' ? interruptAfter('unlink',name=>name.endsWith('0.new')) :
      step==='missing settings' ? interruptAfter('rename',from=>from===file('settings.json')) :
      interruptAfter('link',(_,to)=>to===receipt);
    assert.equal((await api.apply(profile,payload,preview,io)).code,'recovery-needed');
    const reopened=sync.createSync(userData);
    const check=await reopened.inspect(profile);
    assert.equal(check.code,'recovery-needed');
    assert.equal(check.last,undefined);
    assert.equal(check.recovery.committed,false);
    assert.equal(check.recovery.count,3);
    const marker=file(check.file), journal=await json(marker);
    assert.equal(journal.files.length,3);
    assert.match(journal.files[0].before.hash,/^[\da-f]{64}$/);
    assert.match(journal.files[0].after.hash,/^[\da-f]{64}$/);
    assert.deepEqual(await fs.readFile(file('worlds/A.json')),payload.files[0].bytes);
    if (step==='first asset') {
      assert.deepEqual(await fs.readFile(file('worlds/B.json')),first.files[1].bytes);
      assert.deepEqual(await fs.readFile(receipt),priorBytes);
    } else assert.equal(journal.files[0].state,'wrote');
    if (step==='missing settings') assert.equal(await exists(file('settings.json')),false);
    assert.equal((await reopened.plan(profile,payload)).code,'recovery-needed');
    assert.equal((await reopened.apply(profile,payload,preview)).code,'recovery-needed');
    assert.equal((await reopened.rollback(profile,prior.last)).code,'recovery-needed');
    assert.deepEqual(await fs.readFile(path.join(vault,journal.id,'0.bak')),first.files[0].bytes);
    const recover={recover:check.recovery.revision};
    assert.equal((await reopened.rollback(profile,{recover:'stale'})).code,'profile-changed');
    const markerBytes=await fs.readFile(marker);
    journal.files[0].file='../foreign';
    await fs.writeFile(marker,bytes(journal));
    assert.equal((await reopened.inspect(profile)).recovery,undefined);
    assert.equal((await reopened.rollback(profile,recover)).code,'recovery-needed');
    await fs.writeFile(marker,markerBytes);
    expectOK(await reopened.rollback(profile,recover));
    assert.equal(await exists(marker),false);
    assert.deepEqual(await fs.readFile(receipt),priorBytes);
    for (const row of first.files) assert.deepEqual(await fs.readFile(file(row.path)),row.bytes);
    assert.deepEqual(await json(file('settings.json')),{keep:'original'});
    assert.deepEqual(expectOK(await reopened.inspect(profile)).last,prior.last);
    const retry=expectOK(await reopened.apply(profile,payload,expectOK(await reopened.plan(profile,payload))));
    expectOK(await reopened.rollback(profile,retry.last));
    for (const row of first.files) assert.deepEqual(await fs.readFile(file(row.path)),row.bytes);
  }
});

test('an interrupted undo preserves the original transaction and is itself reversible',async t=>{
  const {profile,file,apply}=await fixture(t);
  const payload={files:[world('A','new'),world('B','new')]}, result=await apply(payload);
  const io=interruptAfter('rename',from=>from===file('worlds/A.json'));
  assert.equal((await sync.rollback(profile,result.last,io)).code,'recovery-needed');
  assert.equal(await exists(file('worlds/A.json')),false);
  const check=await sync.inspect(profile);
  assert.equal(check.code,'recovery-needed');
  expectOK(await sync.rollback(profile,{recover:check.recovery.revision}));
  assert.deepEqual(expectOK(await sync.inspect(profile)).last,result.last);
  for (const row of payload.files) assert.deepEqual(await fs.readFile(file(row.path)),row.bytes);
  expectOK(await sync.rollback(profile,result.last));
});

test('a userData parent alias supports a fresh sync and rollback after reopening',async t=>{
  const {root,profile,file}=await fixture(t);
  const parent=path.join(root,'Long User Name'), alias=path.join(root,'alias');
  await fs.mkdir(parent);
  await fs.symlink(parent,alias,process.platform==='win32'?'junction':'dir');
  const userData=path.join(alias,'app'), api=sync.createSync(userData);
  const asset=world('Port','open'), payload={files:[asset]};
  assert.equal(expectOK(await api.inspect(profile)).last,null);
  const preview=expectOK(await api.plan(profile,payload));
  assert.equal(await exists(userData),false);
  const result=expectOK(await api.apply(profile,payload,preview));
  assert.deepEqual(await fs.readFile(file(asset.path)),asset.bytes);
  const reopened=sync.createSync(userData);
  assert.deepEqual(expectOK(await reopened.inspect(profile)).last,result.last);
  expectOK(await reopened.rollback(profile,result.last));
  assert.equal(await exists(file(asset.path)),false);
  assert.equal(expectOK(await sync.createSync(path.join(parent,'app')).inspect(profile)).last,null);
});

test('private trust store reads and writes reject links below userData',async t=>{
  const {root}=await fixture(t);
  const userData=path.join(root,'app'), dir=path.join(userData,'st-sync'), outside=path.join(root,'outside');
  const id='a'.repeat(64), name=id+'.json', target=path.join(dir,name), kept=path.join(outside,name);
  const store=syncFiles.trustStore(userData);
  const linkDir=dest=>fs.symlink(outside,dest,process.platform==='win32'?'junction':'dir');
  async function blocked(code) {
    await assert.rejects(store.read(id),{code});
    await assert.rejects(store.write(id,{last:null}),{code});
    assert.deepEqual(await fs.readdir(outside),[name]);
    assert.deepEqual(await json(kept),{keep:true});
  }
  await fs.mkdir(userData);
  await fs.mkdir(outside);
  await fs.writeFile(kept,bytes({keep:true}));
  await linkDir(dir);
  await blocked('unsafe-path');
  await fs.unlink(dir);
  await fs.mkdir(dir);
  await fs.link(kept,target);
  await blocked('invalid-backup');
  assert.equal((await fs.stat(kept)).nlink,2);
  await fs.unlink(target);
  try { await fs.symlink(kept,target,'file'); }
  catch (error) {
    if (process.platform!=='win32' || error.code!=='EPERM') throw error;
    await linkDir(target);
  }
  await blocked('unsafe-path');
  assert.equal((await fs.lstat(target)).isSymbolicLink(),true);
  assert.deepEqual(await fs.readdir(dir),[name]);
});

test('a receipt belongs to one profile and one private trust store, and cannot remove a new inode',async t=>{
  const {root,profile,file,receipt,vault}=await fixture(t);
  const payload={files:[world('A','same')]}, userData=path.join(root,'app');
  const api=sync.createSync(userData);
  const result=expectOK(await api.apply(profile,payload,expectOK(await api.plan(profile,payload))));
  const reopened=sync.createSync(userData), current=file('worlds/A.json');
  assert.deepEqual(expectOK(await reopened.inspect(profile)).last,result.last);
  assert.equal((await sync.createSync(path.join(root,'other')).rollback(profile,result.last)).code,'invalid-backup');
  const second=await fixture(t);
  await fs.mkdir(second.file('worlds'));
  await fs.writeFile(second.file('worlds/A.json'),payload.files[0].bytes);
  await fs.cp(vault,second.vault,{recursive:true});
  assert.equal((await reopened.inspect(second.profile)).code,'invalid-backup');
  assert.equal((await reopened.rollback(second.profile,result.last)).code,'invalid-backup');
  assert.deepEqual(await fs.readFile(second.file('worlds/A.json')),payload.files[0].bytes);
  const trusted=await fs.readFile(receipt), original=JSON.parse(trusted);
  assert.equal(original.profile,process.platform==='win32'?profile.toLowerCase():profile);
  const old=await fs.stat(current,{bigint:true});
  assert.equal(original.files[0].ino,String(old.ino));
  assert.equal(original.files[0].dev,String(old.dev));
  await fs.writeFile(file('other.tmp'),payload.files[0].bytes);
  await fs.rename(file('other.tmp'),current);
  const changed=await fs.stat(current,{bigint:true});
  assert.notEqual(old.ino,changed.ino);
  assert.equal((await reopened.rollback(profile,result.last)).code,'rollback-conflict');
  original.files[0].ino=String(changed.ino);
  await fs.writeFile(receipt,bytes(original));
  assert.equal((await reopened.inspect(profile)).code,'invalid-backup');
  assert.deepEqual(await fs.readFile(current),payload.files[0].bytes);
});

test('persistent staging or alias failures retain a bounded, guarded recovery path',async t=>{
  for (const blocked of ['alias','cleanup']) {
    const {profile,file,plan}=await fixture(t);
    const payload={files:[world('A','next')]};
    const target=file(payload.files[0].path);
    let calls=0;
    const io={...fs,async unlink(name) {
      if (name.endsWith('0.new')) {
        calls++;
        throw Object.assign(new Error('busy'),{code:'EBUSY'});
      }
      return fs.unlink(name);
    },async link(from,to) {
      if (blocked==='cleanup' && to===target) throw Object.assign(new Error('full'),{code:'ENOSPC'});
      return fs.link(from,to);
    }};
    assert.equal((await sync.apply(profile,payload,await plan(payload),io)).code,'recovery-needed');
    assert.ok(calls>=4 && calls<=8);
    const status=await sync.inspect(profile);
    assert.equal(status.code,'recovery-needed');
    assert.equal((await sync.plan(profile,payload)).code,'recovery-needed');
    assert.equal(await exists(file(status.file)),true);
    const recovery={recover:status.recovery.revision};
    if (blocked==='alias') {
      assert.equal((await fs.stat(target)).nlink,2);
      await fs.link(target,file('unknown'));
      assert.equal((await sync.rollback(profile,recovery)).code,'recovery-needed');
      assert.equal((await fs.stat(target)).nlink,3);
      await fs.unlink(file('unknown'));
    } else assert.equal(await exists(target),false);
    expectOK(await sync.rollback(profile,recovery));
    assert.equal(await exists(target),false);
    assert.equal(await exists(file(status.file)),false);
    const next=expectOK(await sync.apply(profile,payload,await plan(payload)));
    expectOK(await sync.rollback(profile,next.last));
  }
});

test('post-commit cleanup resumes without undoing the completed publication',async t=>{
  const {profile,file,apply,plan}=await fixture(t);
  await apply({files:[world('A','first')]});
  await apply({files:[world('A','second')]});
  const payload={files:[world('A','third')]};
  const io={...fs,async unlink(name) {
    if (name.endsWith('0.bak')) throw Object.assign(new Error('access'),{code:'EPERM'});
    return fs.unlink(name);
  }};
  assert.equal((await sync.apply(profile,payload,await plan(payload),io)).code,'recovery-needed');
  const pending=await sync.inspect(profile);
  assert.equal(pending.code,'recovery-needed');
  assert.equal(pending.recovery.committed,true);
  expectOK(await sync.rollback(profile,{recover:pending.recovery.revision}));
  assert.deepEqual(await fs.readFile(file('worlds/A.json')),payload.files[0].bytes);
  const completed=expectOK(await sync.inspect(profile));
  expectOK(await sync.rollback(profile,completed.last));
  assert.deepEqual(await fs.readFile(file('worlds/A.json')),world('A','second').bytes);
});

test('story dependencies form one selectable unit including the companion parser',async t=>{
  const {profile,plan,apply,file}=await fixture(t);
  const payload={story:true,files:[world('A','ok')]}, preview=await plan(payload);
  const group=preview.items.filter(row=>row.group==='story');
  assert.equal(group.length,storyFiles.length);
  const partial=preview.items.filter(row=>row.name!=='pack.js').map(row=>row.key);
  assert.equal((await sync.apply(profile,payload,{revision:preview.revision,selected:partial})).code,'invalid-layout');
  assert.equal(await exists(file('extensions')),false);
  assert.equal(await exists(file('worlds/A.json')),false);
  const onlyAsset=await apply(payload,{revision:preview.revision,selected:[preview.items[0].key]});
  assert.equal(onlyAsset.count,1);
  assert.equal(await exists(file('extensions')),false);
  await apply({story:true});
  const parser=file('extensions/quilvori-story/pack.js'), original=await fs.readFile(parser);
  await fs.unlink(parser);
  const repair=await plan({story:true});
  const selected=repair.items.filter(row=>row.state!=='unchanged').map(row=>row.key);
  assert.equal(selected.length,1);
  assert.equal((await apply({story:true},{revision:repair.revision,selected})).count,1);
  assert.deepEqual(await fs.readFile(parser),original);
});

test('4096 expanded choices can be submitted together or selectively, 4097 fail at preview',async t=>{
  const {profile,plan,apply}=await fixture(t);
  const regex=Array.from({length:4096-storyFiles.length},(_,id)=>({id,scriptName:'R'+id,findRegex:'test'}));
  const payload={regex,story:true};
  const tooMany={...payload,regex:[...regex,{id:9001,scriptName:'extra',findRegex:'test'}]};
  assert.equal((await sync.plan(profile,tooMany)).code,'size');
  assert.equal((await sync.plan(profile,{presets:[{name:'P',blocks:Array.from({length:4096},(_,id)=>({id,content:'c'}))}]})).code,'size');
  const preview=await plan(payload);
  assert.equal(preview.items.length,4096);
  const partial=await apply(payload,{revision:preview.revision,selected:[preview.items.at(-1).key]});
  assert.equal(partial.count,1);
  const again=await plan(payload);
  const all=await apply(payload,{revision:again.revision,selected:again.items.map(row=>row.key)});
  assert.equal(all.count,storyFiles.length+1);
});

test('an external writer reoccupying a successfully claimed name keeps both versions',async t=>{
  const {file,plan,profile}=await fixture(t);
  await fs.mkdir(file('worlds'));
  const target=file('worlds/A.json'), payload={files:[world('A','next')]};
  await fs.writeFile(target,'original');
  const io={...fs,async link(from,to) {
    if (to===target && from.endsWith('.new')) await fs.writeFile(target,'late external save');
    return fs.link(from,to);
  }};
  const result=await sync.apply(profile,payload,await plan(payload),io);
  assert.equal(result.code,'profile-changed');
  assert.equal(await fs.readFile(target,'utf8'),'late external save');
  assert.equal(await fs.readFile(file(result.file),'utf8'),'original');
  assert.equal((await sync.inspect(profile)).code,'recovery-needed');
});

test('a persistent lock during failed preparation leaves a discoverable staging manifest',async t=>{
  const {profile,file,plan,vault}=await fixture(t);
  const payload={files:[world('A','new'),world('B','new')]};
  const io={...fs,async open(name,...args) {
    if (name.endsWith('1.new')) throw Object.assign(new Error('full'),{code:'ENOSPC'});
    return fs.open(name,...args);
  },async unlink(name) {
    if (name.endsWith('0.new')) throw Object.assign(new Error('busy'),{code:'EBUSY'});
    return fs.unlink(name);
  }};
  const result=await sync.apply(profile,payload,await plan(payload),io);
  assert.equal(result.code,'recovery-needed');
  const status=await sync.inspect(profile);
  assert.equal(status.code,'recovery-needed');
  assert.equal(status.recovery,undefined);
  const marker=await json(file(status.file));
  assert.equal(marker.phase,'staging');
  assert.deepEqual(await fs.readFile(path.join(vault,marker.id,'0.new')),payload.files[0].bytes);
  assert.equal(await exists(file('worlds/A.json')),false);
  assert.equal((await sync.plan(profile,payload)).code,'recovery-needed');
});

test('a second interruption between taking back a published update and relinking the backup is resumable',async t=>{
  const {profile,file,plan,apply}=await fixture(t);
  const first={files:[world('A','original')]};
  const prior=await apply(first);
  const payload={files:[world('A','new')]}, preview=await plan(payload);
  const io=interruptAfter('unlink',name=>name.endsWith('0.new'));
  assert.equal((await sync.apply(profile,payload,preview,io)).code,'recovery-needed');
  const state=await sync.inspect(profile);
  const second=interruptAfter('rename',from=>from===file('worlds/A.json'));
  assert.equal((await sync.rollback(profile,{recover:state.recovery.revision},second)).code,'recovery-needed');
  assert.equal(await exists(file('worlds/A.json')),false);
  const retry=await sync.inspect(profile);
  expectOK(await sync.rollback(profile,{recover:retry.recovery.revision}));
  assert.deepEqual(await fs.readFile(file('worlds/A.json')),first.files[0].bytes);
  expectOK(await sync.rollback(profile,prior.last));
});

test('an unbound legacy backup requires manual review without being pruned on retry',async t=>{
  const {vault,receipt,profile}=await fixture(t);
  const original=bytes({version:1,date:new Date().toISOString(),id:'00000000-0000-0000-0000-000000000000',files:[]});
  await fs.mkdir(vault);
  await fs.writeFile(receipt,original);
  assert.deepEqual(await sync.inspect(profile),{ok:false,code:'invalid-backup',file:'.quilvori-st-sync/last-transaction.json'});
  assert.equal((await sync.plan(profile,{story:true})).code,'invalid-backup');
  assert.deepEqual(await fs.readFile(receipt),original);
});

for (const damage of ['receipt','active backup','restored target','recreated receipt']) {
  test('committed cleanup retains every remaining copy after damage to the '+damage,async t=>{
    const {profile,file,apply,plan,receipt,vault}=await fixture(t);
    const payload=version=>({files:[world('A',version)]});
    await apply(payload('first'));
    const second=await apply(payload('second'));
    const prior=path.join(vault,(await json(receipt)).id,'0.bak');
    const locked={...fs,async unlink(name) {
      if (name===prior) throw Object.assign(new Error('busy'),{code:'EPERM'});
      return fs.unlink(name);
    }};
    const undo=damage==='restored target' || damage==='recreated receipt';
    const result=undo ? await sync.rollback(profile,second.last,locked)
      : await sync.apply(profile,payload('third'),await plan(payload('third')),locked);
    assert.equal(result.code,'recovery-needed');
    const pending=await sync.inspect(profile);
    assert.equal(pending.recovery.committed,true);
    const marker=file(pending.file), journal=await json(marker);
    const backup='.quilvori-st-sync/'+journal.id+'/0.bak';
    const changed=damage==='active backup' ? backup : damage==='restored target'
      ? 'worlds/A.json' : '.quilvori-st-sync/last-transaction.json';
    if (damage==='restored target') await fs.unlink(file(changed));
    else await fs.writeFile(file(changed),'external');
    const retry=await sync.rollback(profile,{recover:pending.recovery.revision});
    assert.equal(retry.code,'recovery-needed');
    assert.equal(retry.file,changed);
    assert.deepEqual(await fs.readFile(prior),world('A','first').bytes);
    assert.deepEqual(await fs.readFile(file(backup)),damage==='active backup' ? Buffer.from('external') : world('A','second').bytes);
    assert.deepEqual(await json(marker),journal);
    assert.equal(await exists(path.join(vault,journal.id,'1.bak')),true);
  });
}

test('committed cleanup can continue after an earlier verified backup was already retired',async t=>{
  const {profile,apply,plan,receipt,vault}=await fixture(t);
  const payload=version=>({files:[world('A',version),world('B',version)]});
  await apply(payload('first'));
  await apply(payload('second'));
  const dir=path.join(vault,(await json(receipt)).id);
  const io=interruptAfter('unlink',name=>name===path.join(dir,'0.bak'));
  const data=payload('third');
  assert.equal((await sync.apply(profile,data,await plan(data),io)).code,'recovery-needed');
  assert.equal(await exists(path.join(dir,'0.bak')),false);
  assert.equal(await exists(path.join(dir,'1.bak')),true);
  const pending=await sync.inspect(profile);
  assert.equal(pending.recovery.committed,true);
  expectOK(await sync.rollback(profile,{recover:pending.recovery.revision}));
  assert.equal(await exists(dir),false);
  expectOK(await sync.rollback(profile,(await sync.inspect(profile)).last));
});
