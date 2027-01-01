import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import sync from '../electron/st-sync.js';
import syncFiles from '../electron/st-sync-files.js';
import themes from '../electron/theme-install.js';
import storyFiles from '../electron/story-files.js';
import bundle from '../js/st-bundle.js';
import merge from '../js/st-sync-merge.js';
import pack from '../js/st-pack.js';
import '../js/formats.js';

const bytes=value=>Buffer.from(JSON.stringify(value));
const json=async file=>JSON.parse((await fs.readFile(file,'utf8')).replace(/^\uFEFF/,''));
const world=(name,content)=>({path:'worlds/'+name+'.json',bytes:bytes({entries:{0:{content}}})});
const quick=name=>({path:'QuickReplies/'+name+'.json',bytes:bytes({version:2,name,qrList:[]})});
const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
const cardPng=card=>TAPng.embedChara(pixel,JSON.stringify(TAFormats.characterToCard(card)));
const avatar=name=>({path:'characters/'+name+'.png',bytes:cardPng({name,description:'Guide'})});
const sprite=(folder,name)=>({path:'characters/'+folder+'/'+name,bytes:pixel});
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

test('one final settings publication binds the real avatar, keeps unrelated settings and rolls back byte-for-byte after reopening',async t=>{
  const {profile,root,file,receipt}=await fixture(t);
  const reopen=()=>sync.createSync(path.join(root,'desktop'));
  const service=reopen();
  const expressions={custom:['existing','Shy'],api:77,fallback_expression:'joy',filterAvailable:true,vendor:{source:0}};
  const overrides=[{name:'Other',path:'Archive'},{name:'Mei 1',path:'old',extra:0}];
  const other={setList:[{set:'Foreign',isVisible:false}]}, global={setList:[{set:'Always',isVisible:true}]};
  const character={setList:[{set:'Keep',isVisible:false},{set:'Crew',isVisible:false,flag:0}],vendor:'intact'};
  const source={opaque:'private value',extension_settings:{
    expressions,expressionOverrides:overrides,regex:[script('kept','Keep','old')],
    quickReplyV2:{isEnabled:false,config:global,characterConfigs:{'Mei.png':other,'Mei 1.png':character}},
  }};
  const before=Buffer.from('\uFEFF'+JSON.stringify(source,null,2).replaceAll('\n','\r\n')+'\r\n');
  await fs.writeFile(file('settings.json'),before);
  const files=[avatar('Mei 1'),sprite('Seaside','Joy.png'),sprite('Seaside','Shy-1.png'),
    sprite('Seaside','sparkle.soft.png'),quick('Crew'),quick('Actions')];
  const payload={files,regex:[script('new','Signal','bell')],
    expressionConfig:{customLabels:[...merge.ST_DEFAULT_EXPRESSIONS,'JOY','shy','sparkle','Sparkle'],folderOverride:'Seaside'},
    quickReplyBindings:{enableExtension:true,sets:['Crew','Actions','Crew']}};
  const preview=expectOK(await service.plan(profile,payload));
  assert.equal(JSON.stringify(preview).includes('private value'),false);
  const changes=preview.items.filter(row=>row.path==='settings.json');
  assert.deepEqual(changes.map(row=>[row.kind,row.name,row.state]),[
    ['regex','Signal','create'],['customLabel','shy','unchanged'],['customLabel','sparkle','create'],
    ['folderOverride','Seaside','update'],['quickReplySet','Crew','update'],['quickReplySet','Actions','create'],
    ['enableExtension','true','update'],
  ]);
  assert.equal(changes.find(row=>row.kind==='folderOverride').identifier,'Mei 1');
  assert.equal(changes.find(row=>row.kind==='quickReplySet').identifier,'Mei 1.png');
  const writes=[];
  const io={...fs,async link(from,to){
    if (from.endsWith('.new')) writes.push(to);
    return fs.link(from,to);
  }};
  const result=expectOK(await service.apply(profile,payload,preview,io));
  assert.equal(result.count,files.length+1);
  assert.deepEqual(writes,[...files.map(row=>file(row.path)),file('settings.json'),receipt]);
  assert.deepEqual((await json(receipt)).files.map(row=>row.file),[...files.map(row=>row.path),'settings.json']);
  const ext=(await json(file('settings.json'))).extension_settings;
  assert.deepEqual(ext.expressions,{...expressions,custom:['existing','Shy','sparkle']});
  assert.deepEqual(ext.expressionOverrides,[overrides[0],{...overrides[1],path:'Seaside'}]);
  assert.deepEqual(ext.quickReplyV2,{isEnabled:true,config:global,characterConfigs:{'Mei.png':other,
    'Mei 1.png':{vendor:'intact',setList:[character.setList[0],{...character.setList[1],isVisible:true},{set:'Actions',isVisible:true}]}}});
  assert.deepEqual(ext.regex,[source.extension_settings.regex[0],payload.regex[0]]);
  const again=expectOK(await reopen().plan(profile,payload));
  assert.ok(again.items.every(row=>row.state==='unchanged'));
  assert.equal(expectOK(await reopen().apply(profile,payload,again)).count,0);
  expectOK(await reopen().rollback(profile,result.last));
  assert.deepEqual(await fs.readFile(file('settings.json')),before);
  for (const {path} of files) assert.equal(await exists(file(path)),false);
});

test('partial selections enforce sprite, avatar, reply and generated regex dependencies without forcing unrelated options',async t=>{
  const {file,profile,plan,apply,vault}=await fixture(t);
  const name='Mara', files=[avatar(name),sprite(name,'glow-1.png'),sprite(name,'glow-2.png'),quick('Night')];
  const sticker={...script('quilvori-sticker-0','Sticker','glow'),
    replaceString:'<img class="quilvori-sticker" src="/characters/Mara/glow-1.png" alt="glow">'};
  const payload={files,regex:[sticker],expressionConfig:{customLabels:['glow'],folderOverride:name,
    fallbackExpression:'glow',filterAvailable:false},quickReplyBindings:{sets:['Night'],enableExtension:true}};
  const preview=await plan(payload), {revision,items}=preview;
  const id=kind=>items.find(row=>row.kind===kind).key;
  const [card,first,second,reply]=items.map(row=>row.key);
  for (const selected of [[card,id('folderOverride')],[first,id('folderOverride')],[card,id('quickReplySet')],
    [reply,id('quickReplySet')],[id('enableExtension')],[id('customLabel')],[id('filterAvailable')],
    [second,id('fallbackExpression')],[second,id('regex')]]) {
    assert.equal((await sync.apply(profile,payload,{revision,selected})).code,'invalid-layout');
    assert.equal(await exists(vault),false);
  }
  const changed={...payload,expressionConfig:{...payload.expressionConfig,filterAvailable:true}};
  assert.equal((await sync.apply(profile,changed,preview)).code,'profile-changed');
  const selected=[card,second,reply,id('folderOverride'),id('customLabel'),id('fallbackExpression'),id('filterAvailable')];
  await apply(payload,{revision,selected});
  const installed=(await json(file('settings.json'))).extension_settings;
  assert.deepEqual(installed,{expressionOverrides:[{name,path:name}],expressions:{custom:['glow'],fallback_expression:'glow',filterAvailable:false}});
  assert.equal(await exists(file(files[1].path)),false);
  // Previously installed files remain valid dependencies on a fresh scan.
  const next=await plan(payload);
  const bind=next.items.filter(row=>['enableExtension','quickReplySet'].includes(row.kind)).map(row=>row.key);
  assert.equal((await apply(payload,{revision:next.revision,selected:bind})).count,1);
  const updated=(await json(file('settings.json'))).extension_settings;
  assert.deepEqual(updated.quickReplyV2.characterConfigs['Mara.png'].setList,[{set:'Night',isVisible:true}]);
  assert.equal(updated.quickReplyV2.isEnabled,true);
  assert.deepEqual(updated.expressions,installed.expressions);
  assert.equal(updated.regex,undefined);
});

test('malformed settings patches and unavailable references are rejected before creating any files',async t=>{
  const {profile,file}=await fixture(t), files=[avatar('Mara'),sprite('Mara','glow.png'),quick('Night')];
  for (const patch of [
    {expressionConfig:null},{expressionConfig:undefined},{expressionConfig:[]},{expressionConfig:{api:1}},
    {expressionConfig:{filterAvailable:1}},{expressionConfig:{customLabels:'a'}},{expressionConfig:{customLabels:[null]}},
    {expressionConfig:{customLabels:['constructor']}},{expressionConfig:{customLabels:['__proto__']}},
    {expressionConfig:{customLabels:['  ']}},{expressionConfig:{customLabels:['bad/name']}},
    {expressionConfig:{fallbackExpression:'..'}},{expressionConfig:{folderOverride:'../folder'}},
    {expressionConfig:{folderOverride:'Other'}},{expressionConfig:{customLabels:['x'.repeat(256)]}},
    {expressionConfig:JSON.parse('{"__proto__":{"test":true}}')},{expressionConfig:{avatar:'Other.png'}},
    {quickReplyBindings:{sets:[]}},{quickReplyBindings:{sets:['Night'],enableExtension:'true'}},
    {quickReplyBindings:{sets:['prototype']}},{quickReplyBindings:{sets:['Missing']}},
    {quickReplyBindings:{sets:['Other\\Night']}},{quickReplyBindings:{sets:[0]}},
    {quickReplyBindings:JSON.parse('{"sets":["Night"],"constructor":{}}')},
    {quickReplyBindings:{sets:['Night'],avatar:'Mara.png'}},{avatar:'Mara.png'},
    {files:[quick('Night')],quickReplyBindings:{sets:['Night']}},
    ...[JSON.parse('{"__proto__":{}}'),{qrList:[{id:0,label:'X',message:'X',constructor:{}}]},
      {qrList:[{id:0,label:'X',message:'X',contextList:[{prototype:1}]}]},
      {qrList:[{id:0,label:'X',message:'X',executeOnStartup:'true'}]}].map(extra=>({
      files:[avatar('Mara'),{path:'QuickReplies/Night.json',bytes:bytes({version:2,name:'Night',qrList:[],...extra})}],
      quickReplyBindings:{sets:['Night'],enableExtension:true},
    })),
    {files:[avatar('Mara'),{path:'QuickReplies/Night.json',bytes:quick('Ni:ght').bytes}],quickReplyBindings:{sets:['Night']}},
    JSON.parse('{"__proto__":{"test":true}}'),
  ]) {
    const payload={files,...patch}, result=await sync.plan(profile,payload);
    assert.match(result.code,/^invalid-(?:file|name|layout)$/);
    assert.equal((await sync.apply(profile,payload,{revision:'invalid'})).code,result.code);
  }
  assert.equal(Object.hasOwn(Object.prototype,'test'),false);
  assert.deepEqual(await fs.readdir(file('characters')),[]);
  assert.deepEqual((await fs.readdir(profile)).sort(),['characters','settings.json']);
  assert.equal(await fs.readFile(file('settings.json'),'utf8'),'{"keep":"original"}');
});

test('a final settings failure rolls back new sprites and replies, and a changed dependency blocks activation',async t=>{
  for (const race of [false,true]) {
    const {file,plan,profile,vault}=await fixture(t);
    const files=[avatar('Mara'),sprite('Mara','glow.png'),quick('Night')];
    const payload={files,expressionConfig:{customLabels:['glow'],folderOverride:'Mara'},
      quickReplyBindings:{sets:['Night'],enableExtension:true}};
    const settings=file('settings.json'), before=await fs.readFile(settings), image=file(files[1].path);
    if (race) {
      await fs.mkdir(path.dirname(image));
      await fs.writeFile(image,pixel);
    }
    let publishing=false;
    const io={...fs,async link(from,to){
      if (race && to===file(files[2].path)) await fs.writeFile(image,'external edit');
      if (to===settings && from.endsWith('.new')) { publishing=true; throw Object.assign(new Error(),{code:'ENOSPC'}); }
      return fs.link(from,to);
    }};
    const result=await sync.apply(profile,payload,await plan(payload),io);
    assert.equal(result.code,race?'profile-changed':'write-failed');
    assert.equal(publishing,!race);
    assert.deepEqual(await fs.readFile(settings),before);
    assert.equal(await exists(file(files[0].path)),false);
    assert.equal(await exists(file('QuickReplies')),false);
    assert.equal(await exists(vault),false);
    if (race) assert.equal(await fs.readFile(image,'utf8'),'external edit');
    else assert.equal(await exists(path.dirname(image)),false);
  }
});

test('bundle settings follow selected sticker modes, variant filenames, attached images and the exported card name',async t=>{
  const {plan,apply,file}=await fixture(t), dataUrl='data:image/png;base64,'+pixel.toString('base64');
  const character={name:'Original',id:0,description:'Guide',stickerPackId:'0',expressionAssetIds:['0']};
  const library={
    stickerPacks:[
      {id:0,mode:'both',stickers:[{name:'sky-1.png',label:'glow',dataUrl},{name:'sky.soft.png',label:'glow',dataUrl}]},
      {id:'chat',mode:'chat',stickers:[{name:'wave.jpg',label:'wave',dataUrl}]},
      {id:'legacy',stickers:[{name:'Joy.png',dataUrl}]},
    ],
    assets:[{id:0,name:'Calm.png',dataUrl}],
    quickReplySets:[{id:0,name:'Crew',replies:[]},{id:1,name:'Hidden',replies:[]}],
    regexScripts:[{id:0,stId:'quilvori-sticker-0',scriptName:'Sticker',workSource:{stickerPackId:'0'},
      findRegex:'glow',replaceString:'<img class="quilvori-sticker" src="/characters/Original/glow-1.png" alt="glow">',placement:[2],markdownOnly:true}],
  };
  const saved=structuredClone(library), name='Mei 1 #海';
  const selection={name,packs:['0','chat','legacy'],expressions:[0],quickReplies:['0'],regexScripts:['0']};
  const rows=bundle.plan(library,character,null,selection);
  const settings={syncExpressions:true,bindQuickReplies:true,fallbackExpression:'glow',filterAvailable:false};
  const patch=bundle.settingsFor(rows,settings);
  assert.deepEqual(patch,{expressionConfig:{customLabels:['glow','calm'],folderOverride:name,
    fallbackExpression:'glow',filterAvailable:false},quickReplyBindings:{enableExtension:true,sets:['Crew']}});
  assert.deepEqual(bundle.settingsFor(rows,{}),{});
  const files=await bundle.materialize(rows.filter(row=>!row.script),cardPng);
  const regex=TAFormats.regexToExport(rows.filter(row=>row.script).map(row=>row.script));
  const payload={files,regex,...patch}, portable=pack.create(payload);
  assert.deepEqual(portable.expressions.map(row=>row.name),['glow-1.png','glow.soft.png','wave.png','Joy.png','Calm.png']);
  assert.deepEqual(portable.expressionConfig,patch.expressionConfig);
  assert.deepEqual(portable.quickReplyBindings,patch.quickReplyBindings);
  assert.equal(portable.regexScripts[0].replaceString,
    '<img class="quilvori-sticker" src="/characters/'+encodeURIComponent(name)+'/glow-1.png" alt="glow">');
  const preview=await plan(payload);
  assert.equal(preview.items.filter(row=>row.kind==='customLabel').length,2);
  await apply(payload,preview);
  const ext=(await json(file('settings.json'))).extension_settings;
  assert.deepEqual(ext.expressions,{custom:['glow','calm'],fallback_expression:'glow',filterAvailable:false});
  assert.deepEqual(ext.quickReplyV2.characterConfigs[name+'.png'].setList,[{set:'Crew',isVisible:true}]);
  const chat=bundle.plan(library,character,null,{...selection,packs:['chat'],expressions:[],quickReplies:[]});
  assert.deepEqual(bundle.settingsFor(chat,settings),{});
  assert.equal(chat.some(row=>row.script),false);
  assert.equal(chat[1].path,'characters/'+name+'/wave.png');
  assert.deepEqual(library,saved);
  library.stickerPacks[0].stickers[0].label='changed';
  assert.throws(()=>bundle.plan(library,character,null,selection),{code:'stale-sticker-script'});
  assert.throws(()=>bundle.expressionFilename({name:'foo.png',label:'../glow',dataUrl}),{code:'invalid-name'});
});

test('legacy image names are still exportable when a derived label is unsuitable for settings',async t=>{
  const {plan,apply,file}=await fixture(t), dataUrl='data:image/png;base64,'+pixel.toString('base64');
  const names=['微 笑.png','.常用.png','问:号?.png','NUL.png','constructor.png','心情 -1.png'];
  const library={stickerPacks:[{id:0,stickers:names.map(name=>({name,dataUrl}))}],quickReplySets:[{id:0,name:'Wave'}]};
  const rows=bundle.plan(library,{name:'Mei',description:'Guide'},null,{name:'Mei',packs:['0'],expressions:[],quickReplies:['0']});
  const preview=bundle.expressionPreview(rows);
  assert.deepEqual(preview.invalid,['constructor.png','心情 -1.png']);
  assert.deepEqual(preview.customLabels,['微 笑','常用','问号','_nul']);
  const patch=bundle.settingsFor(rows,{bindQuickReplies:true});
  assert.deepEqual(patch,{quickReplyBindings:{enableExtension:true,sets:['Wave']}});
  assert.throws(()=>bundle.settingsFor(rows,{syncExpressions:true}),{code:'invalid-name'});
  const files=await bundle.materialize(rows,cardPng);
  const payload={files,...patch}, portable=pack.create(payload);
  assert.deepEqual(portable.expressions.map(row=>row.name),['微 笑.png','常用.png','问号.png','_NUL.png','constructor.png','心情 -1.png']);
  assert.equal(Object.hasOwn(portable,'expressionConfig'),false);
  const actual=await plan(payload);
  assert.equal(actual.items.some(row=>row.kind==='customLabel'),false);
  await apply(payload,actual);
  assert.deepEqual(await fs.readFile(file('characters/Mei/constructor.png')),pixel);
  assert.equal((await json(file('settings.json'))).extension_settings.expressions,undefined);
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

test('the bundled kit installs seventeen trusted inputs, prunes an older snapshot and restores an update',async t=>{
  const {profile,file,plan,apply,vault,receipt}=await fixture(t);
  const payload={story:true};
  const installed=await apply(payload);
  assert.equal(storyFiles.length,17);
  assert.ok(storyFiles.includes('extensions/quilvori-story/preset-diagnostics.js'));
  assert.ok(storyFiles.includes('extensions/quilvori-story/cliche-radar.js'));
  assert.ok(storyFiles.includes('extensions/quilvori-story/preset-drawer.js'));
  assert.ok(storyFiles.includes('extensions/quilvori-story/runtime.js'));
  assert.ok(storyFiles.includes('extensions/quilvori-story/story-module.js'));
  assert.ok(storyFiles.includes('extensions/quilvori-story/pack-worker.js'));
  assert.ok(storyFiles.includes('extensions/quilvori-story/text-analysis.js'));
  assert.equal(installed.count,17);
  const old=await json(receipt);
  const dest=name=>file('extensions/quilvori-story/'+path.basename(name));
  for (const name of storyFiles) {
    const expected=(await fs.readFile(new URL('../'+name,import.meta.url),'utf8')).replaceAll('\r\n','\n');
    assert.equal(await fs.readFile(dest(name),'utf8'),expected);
  }
  assert.deepEqual(states(await plan(payload)),Array(17).fill('unchanged'));
  await fs.writeFile(dest('index.js'),'old edition');
  const second=await apply(payload);
  assert.equal(second.count,1);
  assert.equal(await exists(path.join(vault,old.id)),false);
  assert.equal((await sync.rollback(profile,installed.last)).code,'profile-changed');
  expectOK(await sync.rollback(profile,second.last));
  assert.equal(await fs.readFile(dest('index.js'),'utf8'),'old edition');
  assert.deepEqual(await fs.readdir(vault),[]);
});

test('story deployment refuses .git markers during scan and immediately before publication, without revoking rollback',async t=>{
  const payload={story:true};
  for(const type of ['file','dir','link','parent']){
    const {root,profile,file,plan,apply}=await fixture(t);
    const dir=file('extensions/quilvori-story'),entry=path.join(dir,'index.js');
    await fs.mkdir(dir,{recursive:true});
    await fs.writeFile(entry,'prior');
    const installed=await apply(payload);
    const marker=path.join(type==='parent'?path.dirname(dir):dir,'.git');
    const create=async()=>{
      if(type==='file')return fs.writeFile(marker,'gitdir: elsewhere');
      if(type==='link')return fs.symlink(file('characters'),marker,process.platform==='win32'?'junction':'dir');
      await fs.mkdir(marker);
    };
    await create();
    assert.equal((await sync.plan(profile,payload)).code,'unsafe-path',type);
    expectOK(await sync.rollback(profile,installed.last));
    assert.equal(await fs.readFile(entry,'utf8'),'prior');
    if(type==='dir' || type==='parent')await fs.rmdir(marker);
    else await fs.unlink(marker);
    const preview=await plan(payload);
    let inserted=false;
    const io={...fs,async open(name,...args){
      const handle=await fs.open(name,...args);
      if(!inserted && name.endsWith('0.new')){await create();inserted=true;}
      return handle;
    }};
    assert.equal((await sync.apply(profile,payload,preview,io)).code,'unsafe-path',type);
    assert.ok(inserted);assert.equal(await fs.readFile(entry,'utf8'),'prior');
    assert.equal(await exists(path.join(dir,'manifest.json')),false);
  }
});

test('a .git file appearing after the existing story file is moved prevents installing its replacement',async t=>{
  const {profile,file,plan,apply}=await fixture(t),payload={story:true};
  await apply(payload);
  const entry=file('extensions/quilvori-story/index.js'),marker=file('extensions/quilvori-story/.git');
  await fs.writeFile(entry,'old');
  const preview=await plan(payload);
  const io={...fs,async rename(from,to){
    await fs.rename(from,to);
    if(from===entry)await fs.writeFile(marker,'gitdir: elsewhere');
  }};
  assert.equal((await sync.apply(profile,payload,preview,io)).code,'unsafe-path');
  assert.equal(await fs.readFile(entry,'utf8'),'old');
  assert.equal(await fs.readFile(marker,'utf8'),'gitdir: elsewhere');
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

test('uncolored workshop replies use the native transparent default without rewriting explicit or imported colors',async()=>{
  const sets=[{name:'港口问候',replies:[{label:'挥手',message:'你好'}]},
    {name:'Color',replies:[{label:'Go',message:'Now',color:'#c6A15A'}]},
    {name:'Native',stSettings:{color:'',opaque:4},replies:[]}];
  const input=structuredClone(sets);
  const records=[{path:'characters/Rain.png',card:{name:'Rain',description:'Harbor'}},
    ...sets.map(quickReply=>({path:'QuickReplies/'+quickReply.name+'.json',quickReply}))];
  const quickReplyBindings={enableExtension:true,sets:sets.map(row=>row.name)};
  const files=await bundle.materialize(records,cardPng,{quickReplyBindings});
  const exported=files.slice(1).map(row=>JSON.parse(new TextDecoder().decode(row.bytes)));
  assert.deepEqual(exported.map(set=>set.color),['transparent','#c6A15A','']);
  assert.equal(exported[2].opaque,4);
  assert.deepEqual(sets,input);
});

test('without an explicit binding, earlier Quick Reply files remain byte-identical and scan as unchanged',async t=>{
  const {file,plan}=await fixture(t);
  const set={id:0,name:'Crew',replies:[{id:0,label:'Signal',message:'Ring the bell.'}]};
  const prior=Buffer.from(JSON.stringify(TAFormats.qrToExport(set),null,2));
  await fs.mkdir(file('QuickReplies'));
  await fs.writeFile(file('QuickReplies/Crew.json'),prior);
  const rows=[{path:'characters/Mara.png',card:{name:'Mara',description:'Guide'}},
    {path:'QuickReplies/Crew.json',quickReply:set}];
  for (const options of [undefined,{}, {quickReplyBindings:{sets:['Another']}}]) {
    const files=await bundle.materialize(rows,cardPng,options);
    assert.deepEqual(Buffer.from(files[1].bytes),prior);
    const preview=await plan({files});
    assert.equal(preview.items.find(row=>row.path==='QuickReplies/Crew.json').state,'unchanged');
    assert.deepEqual(await fs.readFile(file('QuickReplies/Crew.json')),prior);
  }
});

test('S05 exact on-disk avatar spelling survives unchanged cards, updates, failed publication and reopened undo',async t=>{
  for (const identical of [true,false]) {
    const {profile,root,file,receipt}=await fixture(t);
    const reopen=()=>sync.createSync(path.join(root,'private'));
    const original={extension_settings:{expressionOverrides:[{name:'rain',path:'Harbor',extra:true}],
      quickReplyV2:{isEnabled:true,config:{setList:[]},
        characterConfigs:{'rain.png':{setList:[{set:'Existing',isVisible:true}]}}}}};
    const incoming=avatar('Rain'), old=identical ? incoming.bytes : cardPng({name:'Rain',description:'Earlier draft'});
    await fs.writeFile(file('characters/rain.png'),old);
    await fs.mkdir(file('characters/rain'));
    await fs.writeFile(file('settings.json'),bytes(original));
    // Do not fold two distinct files on case-sensitive filesystems.
    const same=await exists(file('characters/Rain.png')), stem=same ? 'rain' : 'Rain';
    const target=stem+'.png';
    const names=async()=>(await fs.readdir(file('characters'))).filter(name=>/\.png$/i.test(name)).sort();
    const payload={files:[incoming,sprite('Rain','mist-1.png'),quick('Crew')],
      expressionConfig:{customLabels:['mist'],folderOverride:'Rain'},
      quickReplyBindings:{sets:['Crew'],enableExtension:true}};
    const service=reopen(), preview=expectOK(await service.plan(profile,payload));
    assert.equal(preview.items[0].path,'characters/'+target);
    assert.equal(preview.items[0].state,same ? identical ? 'unchanged' : 'update' : 'create');
    assert.equal(preview.items.find(item=>item.kind==='quickReplySet').identifier,target);
    assert.equal(preview.items.find(item=>item.kind==='folderOverride').identifier,stem);
    assert.equal(preview.items.find(item=>item.kind==='folderOverride').name,stem);
    if (!identical) {
      const io={...fs,async link(from,to){
        if (from.endsWith('.new') && to===file('settings.json')) throw Object.assign(Error('unavailable'),{code:'EXDEV'});
        return fs.link(from,to);
      }};
      assert.equal((await service.apply(profile,payload,preview,io)).code,'unsupported-filesystem');
      assert.deepEqual(await names(),['rain.png']);
      assert.deepEqual(await fs.readFile(file('characters/rain.png')),Buffer.from(old));
      assert.deepEqual(await fs.readFile(file('settings.json')),bytes(original));
    }
    const applied=expectOK(await service.apply(profile,payload,await service.plan(profile,payload)));
    assert.deepEqual(await names(),same ? ['rain.png'] : ['Rain.png','rain.png']);
    const settings=(await json(file('settings.json'))).extension_settings;
    assert.equal(settings.expressionOverrides.find(row=>row.name===stem).path,stem);
    assert.deepEqual(settings.quickReplyV2.characterConfigs[target].setList.map(row=>row.set),
      same ? ['Existing','Crew'] : ['Crew']);
    if (same) {
      assert.deepEqual(Object.keys(settings.quickReplyV2.characterConfigs),['rain.png']);
      assert.deepEqual(settings.expressionOverrides,[{name:'rain',path:'rain',extra:true}]);
    }
    if (!identical) assert.ok((await json(receipt)).files.some(row=>row.file==='characters/'+target));
    assert.ok(expectOK(await reopen().plan(profile,payload)).items.every(item=>item.state==='unchanged'));
    expectOK(await reopen().rollback(profile,applied.last));
    assert.deepEqual(await names(),['rain.png']);
    assert.deepEqual(await fs.readFile(file('characters/rain.png')),Buffer.from(old));
    assert.deepEqual(await fs.readFile(file('settings.json')),bytes(original));
    assert.equal((await json(file('settings.json'))).extension_settings.quickReplyV2
      .characterConfigs[(await names())[0]].setList[0].set,'Existing');
  }
});

test('S06 one unchanged variant satisfies the folder, and skipping the folder also blocks a new fallback',async t=>{
  const {file,profile,plan,apply,vault}=await fixture(t);
  const files=[avatar('Rain'),sprite('Rain','mist-1.png'),sprite('Rain','mist-2.png')];
  const payload={files,expressionConfig:{folderOverride:'Rain',fallbackExpression:'mist',customLabels:['mist']}};
  await fs.writeFile(file(files[0].path),files[0].bytes);
  await fs.mkdir(file('characters/Rain'));
  await fs.writeFile(file(files[1].path),pixel);
  await fs.writeFile(file('settings.json'),bytes({extension_settings:{expressionOverrides:[{name:'Rain',path:'Previous'}]}}));
  const {revision,items}=await plan(payload);
  const id=kind=>items.find(item=>item.kind===kind).key;
  const fallback=items.find(item=>item.kind==='fallbackExpression');
  assert.ok(fallback.requires.some(group=>group.length===1 && group[0]===id('folderOverride')));
  const selected=[id('customLabel'),fallback.key];
  assert.equal((await sync.apply(profile,payload,{revision,selected})).code,'invalid-layout');
  assert.equal(await exists(vault),false);
  await apply(payload,{revision,selected:[...selected,id('folderOverride')]});
  assert.deepEqual((await json(file('settings.json'))).extension_settings,
    {expressionOverrides:[{name:'Rain',path:'Rain'}],expressions:{custom:['mist'],fallback_expression:'mist'}});
  assert.equal(await exists(file(files[2].path)),false);
});

test('S07 disabled Quick Reply saves its set and selected character binding without claiming activation on rescan',async t=>{
  const {file,profile,plan,apply}=await fixture(t);
  const original={extension_settings:{disabledExtensions:['quick-reply'],quickReplyV2:{isEnabled:false,config:{setList:[]}}}};
  await fs.writeFile(file('settings.json'),bytes(original));
  const payload={files:[avatar('Rain'),quick('Crew')],quickReplyBindings:{sets:['Crew'],enableExtension:true}};
  const check=preview=>{
    assert.equal(preview.items.some(item=>item.kind==='enableExtension'),false);
    assert.deepEqual(preview.items.filter(row=>row.quickDisabled).map(row=>row.name),['Crew.json','Crew']);
  };
  const preview=await plan(payload);
  check(preview);
  const result=await apply(payload,preview);
  assert.deepEqual(await fs.readFile(file('QuickReplies/Crew.json')),quick('Crew').bytes);
  const ext=(await json(file('settings.json'))).extension_settings;
  assert.deepEqual(ext.disabledExtensions,['quick-reply']);
  assert.equal(ext.quickReplyV2.isEnabled,false);
  assert.deepEqual(ext.quickReplyV2.characterConfigs['Rain.png'].setList,[{set:'Crew',isVisible:true}]);
  const again=await plan(payload);
  check(again);
  assert.ok(again.items.every(item=>item.state==='unchanged'));
  expectOK(await sync.rollback(profile,result.last));
  assert.deepEqual(await json(file('settings.json')),original);
});

const workshopRule=(actor,image='joy.png')=>TAFormats.regexToExport([{
  id:'quilvori-sticker-'+actor,scriptName:'Stickers '+actor,
  findRegex:'/(\\[)(?:表情|sticker):joy\\]/gi',placement:[2],markdownOnly:true,runOnEdit:true,
  replaceString:'<img class="quilvori-sticker" src="/characters/'+actor+'/'+image+'" alt="joy">',
}])[0];

test('A04 ordinary embedded scripts merge by native ID in both PNG editions, with authorization and undo intact',async t=>{
  const {file,profile,root}=await fixture(t);
  const service=sync.createSync(path.join(root,'private'));
  const name='Rain',target='characters/Rain.png',png=file(target);
  const local=script('local-only','Status','/private/'),sticker=workshopRule(name);
  const old=edition=>({...script(0,'Status','/old/'),extensions:{vendor:{edition,flag:true}},notes:[0,false]});
  const chara=TAFormats.characterToCard({name,description:'Earlier',stMetadata:{extensions:{regex_scripts:[local,old('v2')]}}});
  const ccv3={...structuredClone(chara),spec:'chara_card_v3',spec_version:'3.0'};
  ccv3.data.extensions.regex_scripts=[sticker,old('v3')];
  const before=Buffer.from(TAPng.writeCardVariants(pixel,{chara,ccv3}));
  await fs.writeFile(png,before);
  const update={...script('0','Status','/new/'),extensions:{vendor:{flag:false}}};
  const payload={files:[{path:target,bytes:cardPng({name,description:'Updated',stMetadata:{extensions:{regex_scripts:[update]}}})}]};
  const preview=expectOK(await service.plan(profile,payload));
  assert.deepEqual(preview.items.map(row=>[row.state,!!row.replaceCard]),[['update',false]]);
  const applied=expectOK(await service.apply(profile,payload,preview));
  assert.equal(applied.count,1);
  const actual=TAPng.cardVariants(await fs.readFile(png));
  for(const [key,edition,other] of [['chara','v2',local],['ccv3','v3',sticker]]){
    assert.deepEqual(actual[key].data.extensions.regex_scripts,[other,
      {...update,notes:[0,false],extensions:{vendor:{edition,flag:false}}}]);
  }
  assert.deepEqual(states(await service.plan(profile,payload)),['unchanged']);
  expectOK(await service.rollback(profile,applied.last));
  assert.deepEqual(await fs.readFile(png),before);
  await fs.writeFile(file('settings.json'),bytes({extension_settings:{character_allowed_regex:['Rain.png']}}));
  assert.equal((await service.plan(profile,payload)).code,'active-scripts');
  assert.deepEqual(await fs.readFile(png),before);
});

test('A04 ambiguous or explicitly cleared script lists require selecting whole-card replacement',async t=>{
  const {file,plan,apply,profile}=await fixture(t);
  const target='characters/Rain.png',encode=regex_scripts=>cardPng({name:'Rain',description:'Guide',stMetadata:{extensions:{regex_scripts}}});
  const saved=script(0,'Old','/old/'),edited=script('0','Updated','/new/'),anonymous=script(undefined,'Other','/extra/');
  for(const [prior,next] of [[[saved],[anonymous]],[[anonymous],[edited]],[[saved],[saved,edited]],[[saved,edited],[edited]],[[saved],[]]]){
    const before=Buffer.from(encode(prior)),incoming=Buffer.from(encode(next)),payload={files:[{path:target,bytes:incoming}]};
    await fs.writeFile(file(target),before);
    const preview=await plan(payload);
    assert.equal(preview.items[0].replaceCard,true);
    assert.equal((await apply(payload,preview)).count,0);
    assert.deepEqual(await fs.readFile(file(target)),before);
    const accepted=await apply(payload,{revision:preview.revision,selected:[preview.items[0].key]});
    assert.deepEqual(await fs.readFile(file(target)),incoming);
    expectOK(await sync.rollback(profile,accepted.last));
    assert.deepEqual(await fs.readFile(file(target)),before);
  }
});

test('S01 legacy rules migrate only after explicit conflict consent and verified card and image dependencies',async t=>{
  const {file,plan,profile,apply,vault}=await fixture(t);
  const previous={...workshopRule('Bob','joy-1.png'),scriptName:'Legacy Bob',vendor:{keep:true}};
  const conflict=workshopRule('Alice');
  const manual={...workshopRule('Manual'),replaceString:'Author text'};
  const original={extension_settings:{regex:[previous,conflict,manual],regex_presets:[{scripts:[previous.id]}]}};
  await fs.writeFile(file('settings.json'),bytes(original));
  const payload={files:[avatar('Bob'),sprite('Bob','joy-2.png')],regex:[workshopRule('Bob','joy-2.png')]};
  assert.equal((await sync.plan(profile,{...payload,scope:{manual:false}})).code,'invalid-file');
  const preview=await plan(payload), [card,image,scope]=preview.items;
  assert.equal(scope.scoped,true);
  assert.equal(scope.identifier,'Bob.png');
  assert.equal(scope.name,'Stickers Bob');
  assert.deepEqual(scope.migrations,['Legacy Bob']);
  assert.deepEqual(scope.conflicts,['Stickers Alice']);
  assert.deepEqual(scope.requires,[[card.key],[image.key]]);
  assert.equal(JSON.stringify(preview).includes('Author text'),false);
  for (const missing of [card,image]) {
    const selected=preview.items.filter(item=>item!==missing).map(item=>item.key);
    assert.equal((await sync.apply(profile,payload,{revision:preview.revision,selected})).code,'invalid-layout');
    assert.equal(await exists(vault),false);
  }
  // Applying defaults never authorizes an unrelated global rule change.
  await apply(payload,preview);
  assert.deepEqual(await json(file('settings.json')),original);
  const reviewed=await plan(payload);
  assert.deepEqual(states(reviewed),['unchanged','unchanged','update']);
  await apply(payload,{revision:reviewed.revision,selected:[reviewed.items[2].key]});
  const ext=(await json(file('settings.json'))).extension_settings;
  assert.deepEqual(ext.character_allowed_regex,['Bob.png']);
  assert.deepEqual(ext.regex,[{...previous,disabled:true},{...conflict,disabled:true},manual]);
  assert.deepEqual(ext.regex_presets,original.extension_settings.regex_presets);
  assert.deepEqual(pack.cardData(await fs.readFile(file('characters/Bob.png'))).data.extensions.regex_scripts,payload.regex);
  assert.ok((await plan(payload)).items.every(row=>row.state==='unchanged'));
});

test('S01 both import orders stay scoped and updating one avatar leaves the other script untouched',async t=>{
  for (const order of [['Alice','Bob'],['Bob','Alice']]) {
    const {file,apply}=await fixture(t);
    const update=async(actor,image)=>{
      const rule=workshopRule(actor,image);
      const card={name:actor,description:'Guide',stMetadata:{extensions:{regex_scripts:[rule]}}};
      const payload={files:[{path:'characters/'+actor+'.png',bytes:cardPng(card)},sprite(actor,image)]};
      await apply(payload);
    };
    for (const actor of order) await update(actor,'joy.png');
    await update('Bob','joy-2.png');
    const ext=(await json(file('settings.json'))).extension_settings;
    assert.equal(ext.regex,undefined);
    assert.deepEqual(ext.character_allowed_regex,order.map(name=>name+'.png'));
    for (const actor of order) {
      const card=pack.cardData(await fs.readFile(file('characters/'+actor+'.png')));
      const rules=card.data.extensions.regex_scripts;
      assert.equal(rules.length,1);
      const [rule]=rules, pattern=new RegExp(rule.findRegex.slice(1,-3),'gi');
      const rendered='[表情:joy]'.replace(pattern,rule.replaceString);
      assert.equal(rendered,workshopRule(actor,actor==='Bob' ? 'joy-2.png' : 'joy.png').replaceString);
    }
  }
});

test('S01 an unrelated script retained in either merged PNG edition prevents automatic authorization',async t=>{
  for (const edition of ['chara','ccv3']) {
    const {file,apply,plan}=await fixture(t);
    const chara=TAFormats.characterToCard({name:'Bob',description:'Old'});
    const variants={chara,ccv3:{...structuredClone(chara),spec:'chara_card_v3',spec_version:'3.0'}};
    const handwritten=script('unrelated','Private script','/x/');
    variants[edition].data.extensions.regex_scripts=[handwritten];
    await fs.writeFile(file('characters/Bob.png'),TAPng.writeCardVariants(pixel,variants));
    const payload={files:[avatar('Bob'),sprite('Bob','joy.png')],regex:[workshopRule('Bob')]};
    const preview=await plan(payload), scope=preview.items.find(item=>item.scoped);
    assert.equal(scope.manual,true);
    assert.equal(scope.state,'unchanged');
    await apply(payload,preview);
    assert.deepEqual(await json(file('settings.json')),{keep:'original'});
    const after=TAPng.cardVariants(await fs.readFile(file('characters/Bob.png')));
    assert.deepEqual(after[edition].data.extensions.regex_scripts,[handwritten,...payload.regex]);
  }
});

test('S01/S06 active avatars require all changed sticker assets before the card and block new unreviewed scripts',async t=>{
  const {file,profile,apply,plan}=await fixture(t);
  const payload=(image,more=[])=>({files:[{path:'characters/Rain.png',bytes:cardPng({
    name:'Rain',description:'Guide',stMetadata:{extensions:{regex_scripts:[workshopRule('Rain',image),...more]}},
  })},sprite('Rain',image)]});
  await apply(payload('joy.png'));
  const png=file('characters/Rain.png'),before=await fs.readFile(png),settings=await fs.readFile(file('settings.json'));
  const next=payload('joy-2.png'),preview=await plan(next);
  const card=preview.items.find(item=>item.path==='characters/Rain.png');
  const image=preview.items.find(item=>item.path==='characters/Rain/joy-2.png');
  assert.deepEqual(card.requires,[[image.key]]);
  assert.ok(preview.items.indexOf(image)<preview.items.indexOf(card));
  assert.equal((await sync.apply(profile,next,{revision:preview.revision,selected:[card.key]})).code,'invalid-layout');
  const mixed=payload('joy-2.png',[script('hand','Handwritten','/x/')]);
  assert.equal((await sync.plan(profile,mixed)).code,'active-scripts');
  assert.deepEqual(await fs.readFile(png),before);
  assert.deepEqual(await fs.readFile(file('settings.json')),settings);
  await apply(next,preview);
  assert.ok(await exists(file('characters/Rain/joy-2.png')));
  assert.match(pack.cardData(await fs.readFile(png)).data.extensions.regex_scripts[0].replaceString,/joy-2\.png/);
  const after=await plan(next);
  expectOK(await sync.rollback(profile,{revision:after.last.revision}));
  assert.deepEqual(await fs.readFile(png),before);
  assert.equal(await exists(file('characters/Rain/joy-2.png')),false);
  assert.deepEqual(await fs.readFile(file('settings.json')),settings);
});

test('D02/D03 native PNG updates preserve null extension containers and explicit vendor child values',()=>{
  const png=data=>TAPng.embedChara(pixel,JSON.stringify({spec:'chara_card_v2',spec_version:'2.0',data:{name:'Rain',description:'Old',...data}}));
  const ext={world:'Linked',vendor:{keep:1,clear:2}},entry={id:0,extensions:{vendor:3,realmweave_category:'original'}};
  const before=png({extensions:ext,character_book:{extensions:{keep:7},entries:[entry]}});
  for(const extensions of [null,{vendor:{clear:null}}]){
    const merged=bundle.mergeCardPng(before,png({description:'Edited',extensions,
      character_book:{extensions:null,entries:[{id:'0',extensions:null,content:'Changed'}]}}));
    const data=pack.cardData(merged.bytes).data;
    assert.deepEqual(data.extensions,extensions?{world:'Linked',vendor:{keep:1,clear:null}}:ext);
    assert.deepEqual(data.character_book.extensions,{keep:7});
    assert.deepEqual(data.character_book.entries[0].extensions,entry.extensions);
    assert.equal(data.character_book.entries[0].content,'Changed');
  }
});

test('S01 each reviewed script must match a distinct embedded script in every edition',()=>{
  const reviewed=workshopRule('Rain'), manual=script('manual','Handwritten','/x/');
  const card=scripts=>({data:{extensions:{regex_scripts:scripts}}});
  for (const [scripts,actual] of [
    [[reviewed,reviewed],[reviewed,manual]],
    [[reviewed,workshopRule('Mara')],[reviewed,reviewed]],
    [[reviewed],[{...reviewed,scriptName:{private:'not a name'}}]],
  ]) {
    const scope={scripts,manual:false};
    merge.checkStickerScope(scope,card(actual));
    assert.equal(scope.manual,true);
  }
});

test('S05 case-only external renames invalidate the preview and protect the current filename on undo',async t=>{
  const {profile,file,plan,apply}=await fixture(t);
  const original='characters/rain.png', renamed='characters/RAIN.png';
  await fs.writeFile(file(original),cardPng({name:'Rain',description:'Earlier draft'}));
  const payload={files:[{...avatar('Rain'),path:original}]};
  const preview=await plan(payload);
  await fs.rename(file(original),file(renamed));
  assert.equal((await sync.apply(profile,payload,preview)).code,'profile-changed');
  assert.deepEqual(await fs.readdir(file('characters')),['RAIN.png']);
  await fs.rename(file(renamed),file(original));
  const applied=await apply(payload);
  await fs.rename(file(original),file(renamed));
  assert.equal((await sync.rollback(profile,applied.last)).code,'rollback-conflict');
  assert.deepEqual(await fs.readdir(file('characters')),['RAIN.png']);
  await fs.rename(file(renamed),file(original));
  expectOK(await sync.rollback(profile,applied.last));
});
