import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import sync from '../electron/st-sync.js';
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
  assert.deepEqual(states(preview),['update','create','create','update','unchanged','update','create']);
  assert.equal(JSON.stringify(preview).includes('hidden'),false);
  const result=await apply(payload,{revision:preview.revision,selected:[1,2,3,6].map(i=>preview.items[i].key)});
  assert.equal(result.count,3);
  assert.deepEqual(await fs.readFile(file(kept.path)),kept.bytes);
  const expected=structuredClone(source);
  expected.extension_settings.regex[0].findRegex='updated';
  expected.extension_settings.regex.push(payload.regex.at(-1));
  assert.deepEqual(await json(file('settings.json')),expected);
  assert.equal((await fs.readFile(file('settings.json'),'utf8'))[0],'\uFEFF');
  const history=await fs.readFile(receipt);
  const again=await plan(payload);
  assert.deepEqual(states(again),['update','unchanged','unchanged','unchanged','unchanged','update','unchanged']);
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
  const io={...fs,async rename(from,to){
    if (to===file('settings.json')) throw Object.assign(new Error('unsupported'),{code:'EXDEV'});
    return fs.rename(from,to);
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
  const io={...fs,async rename(from,to) {
    if (to===file('settings.json')) throw Object.assign(new Error('full'),{code:'ENOSPC'});
    return fs.rename(from,to);
  }};
  assert.equal((await sync.rollback(profile,journal,io)).code,'write-failed');
  assert.deepEqual(await fs.readFile(receipt),snapshot);
  for (const row of payload.files) assert.deepEqual(await fs.readFile(file(row.path)),row.bytes);
  expectOK(await sync.rollback(profile,journal));
  assert.deepEqual(await json(file('settings.json')),{keep:'original'});
  assert.equal(await exists(receipt),false);
});

test('a transient staging-alias cleanup failure still unwinds an exclusive publication',async t=>{
  const {file,plan,profile,vault}=await fixture(t);
  const payload={files:[world('A','new')]};
  let interrupted=false;
  const io={...fs,async unlink(name){
    if (!interrupted && name.endsWith('.new')) {
      interrupted=true;
      throw Object.assign(new Error('busy'),{code:'EBUSY'});
    }
    return fs.unlink(name);
  }};
  assert.equal((await sync.apply(profile,payload,await plan(payload),io)).code,'write-failed');
  assert.ok(interrupted);
  assert.equal(await exists(file('worlds/A.json')),false);
  assert.equal(await exists(vault),false);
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
