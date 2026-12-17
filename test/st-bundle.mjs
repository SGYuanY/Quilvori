import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { unzipSync } from 'fflate';
import { deflateSync } from 'node:zlib';
import pack from '../js/st-pack.js';

const require = createRequire(import.meta.url);
require('../js/png');
require('../js/formats');
const bundle = require('../js/st-bundle');
const {installBundle} = require('../electron/st-bundle');
const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
const url = 'data:image/png;base64,' + pixel.toString('base64');
const card = {id:'c',name:'Fixture',description:'Synthetic fixture',expressionAssetIds:['attached'],stickerPackId:'chosen'};
const book = {name:'書架',entries:[{id:'e',keys:['shelf'],comment:'Fixture shelf',content:'A shelf facing the window.'}]};
const library = {assets:[{id:'attached',name:'surprise.png',dataUrl:url}], stickerPacks:[
  {id:'chosen',stickers:[{name:'joy.png',dataUrl:url}]}, {id:'other',stickers:[{name:'anger.png',dataUrl:url}]},
], quickReplySets:[{id:'r',name:'読書',replies:[{label:'Again',message:'Continue.'}]},{id:'unused',name:'Unused',replies:[]}]};
const selection = {name:'雪の司書',worldFile:true,packs:['chosen'],expressions:['attached'],quickReplies:['r']};
const makeCard = async (character,book) => TAPng.embedChara(pixel,JSON.stringify(TAFormats.characterToCard(character,book)));
const decode = bytes => JSON.parse(new TextDecoder().decode(bytes));
const expected = ['characters/雪の司書.png','worlds/書架.json','characters/雪の司書/joy.png','characters/雪の司書/surprise.png','QuickReplies/読書.json'];
const create = async()=>bundle.materialize(bundle.plan(library,card,book,selection),makeCard);

async function fixture(t) {
  const parent = await fs.realpath(os.tmpdir());
  const sandbox = await fs.mkdtemp(path.join(parent,'quilvori-st-bundle-test-'));
  t.after(async()=>{
    const actual = await fs.realpath(sandbox);
    assert.equal(path.dirname(actual),parent); assert.ok(path.basename(actual).startsWith('quilvori-st-bundle-test-'));
    await fs.rm(actual,{recursive:true,force:true});
  });
  const root = path.join(sandbox,'profile');
  await fs.mkdir(path.join(root,'characters'),{recursive:true});
  await fs.mkdir(path.join(root,'worlds'));
  return {sandbox,root};
}
function crc32(data) {
  let sum = -1;
  for (const b of data) {
    sum ^= b;
    for (let bit=0;bit<8;bit++) sum = (sum>>>1) ^ (sum&1 ? 0xedb88320 : 0);
  }
  return (sum^-1)>>>0;
}

test('the reviewed selection becomes native files with the selected world embedded and all originals intact',async()=>{
  const before = structuredClone({library,card,book}), files = await create();
  assert.deepEqual(files.map(row=>row.path),expected);
  const exported = JSON.parse(TAPng.readChara(files[0].bytes));
  assert.equal(exported.data.name,selection.name);
  assert.equal(exported.data.character_book.name,book.name);
  assert.equal(exported.data.extensions.world,book.name);
  assert.equal(exported.data.character_book.entries[0].content,book.entries[0].content);
  assert.equal(decode(files[1].bytes).entries['0'].content,book.entries[0].content);
  for (const row of files.slice(2,4)) assert.deepEqual(Buffer.from(row.bytes),pixel);
  assert.equal(decode(files[4].bytes).qrList[0].message,'Continue.');
  assert.deepEqual({library,card,book},before);
  const onlyCard = {...selection,worldFile:false,expressions:[],packs:[],quickReplies:[]};
  const embeddedOnly = await bundle.materialize(bundle.plan(library,card,book,onlyCard),makeCard);
  assert.equal(embeddedOnly.length,1); assert.equal(JSON.parse(TAPng.readChara(embeddedOnly[0].bytes)).data.character_book.name,book.name);
  const standalone = await bundle.materialize(bundle.plan(library,card,null,onlyCard),makeCard);
  assert.equal(JSON.parse(TAPng.readChara(standalone[0].bytes)).data.character_book,undefined);
});

test('ZIP-only companions are native exports, never direct-install settings or arbitrary JSON',async t=>{
  const {root}=await fixture(t);
  const regexScripts=[{id:0,scriptName:'Filter: night',findRegex:'/fog/g',replaceString:'mist'}];
  const promptPresets=[{id:'0',name:'Harbor/Night',blocks:[{id:0,name:'Voice',content:'Keep it quiet.'}]}];
  const data={...library,regexScripts,promptPresets}, before=structuredClone(data);
  const rows=bundle.plan(data,card,book,{...selection,regexScripts:['0'],promptPresets:[0]});
  const files=await bundle.materialize(rows,makeCard);
  const regexPath='Regex/Filter night.json', presetPath='OpenAI Settings/HarborNight.json';
  assert.deepEqual(files.map(row=>row.path),[...expected,regexPath,presetPath]);
  const zip=unzipSync(new Uint8Array(await bundle.zip(files).arrayBuffer()));
  assert.deepEqual(decode(zip[regexPath]),TAFormats.regexToExport(regexScripts)[0]);
  const preset=decode(zip[presetPath]);
  assert.equal(preset.format,undefined);
  assert.equal(preset.prompts.find(row=>row.identifier==='0').content,'Keep it quiet.');
  assert.equal(preset.prompts.filter(row=>row.marker).length,9);
  assert.deepEqual(preset.prompt_order[0].order.slice(-2).map(row=>row.identifier),['0','chatHistory']);
  assert.deepEqual(data,before);
  await assert.rejects(installBundle(root,files),{code:'invalid-layout'});
  assert.deepEqual(await fs.readdir(path.join(root,'characters')),[]);
  const spoof=(path,doc)=>({path,bytes:Buffer.from(JSON.stringify(doc))});
  for(const file of [spoof(presetPath,{format:'tavern-atelier.prompt.v1',prompts:[],prompt_order:[]}),
    spoof(regexPath,{version:2,qrList:[]}),spoof('Regex/other.json',decode(zip[regexPath]))]) {
    assert.throws(()=>bundle.zip([files[0],file]),{code:'invalid-file'});
  }
  for(const name of ['settings.json','Regex/../AB.json','Regex/CON .json','OpenAI Settings/COM0.json',
    'Regex/CONOUT$.json','OpenAI Settings/fake.js','OpenAI Settings/sub/invalid.json']) {
    assert.throws(()=>bundle.validatePaths([expected[0],name],{zip:true}));
  }
});

test('section export fills missing active works without applying edits or overwriting disabled text',async()=>{
  const store=require('../js/store'), lib=store.emptyLibrary();
  const context={TAI18n:{add(){}},TAStore:store,TAStBundle:bundle,TAFormats,structuredClone,TextEncoder};
  runInNewContext(await fs.readFile(new URL('../js/sections.js',import.meta.url),'utf8'),context);
  const {syncPackage}=context.TASections;
  for(const key of ['style','format','bond'])Object.assign(lib.sections[key],{on:true,templateLanguage:'en'});
  lib.sections.style.custom='A pending change';
  lib.sections.bond.custom='Fresh world entry';
  lib.sections.pov.sync={sec_pov:{base:{enabled:true}}};
  lib.promptPresets.push({id:'preset_sections',name:'Keep this name',blocks:[
    {id:'sec_style',name:'Style',content:'Edited independently',role:'system',enabled:true},
    {id:'sec_pov',stIdentifier:0,name:'Viewpoint',content:'Do not export',enabled:true},
  ]});
  lib.regexScripts.push({id:'sec_format_rx',scriptName:'Edited format',findRegex:'/custom/g',replaceString:'*'});
  const before=structuredClone(lib), {mode,files,presets,regex}=syncPackage(lib);
  assert.equal(mode,'inject');
  assert.equal(presets[0].blocks.length,1);
  assert.equal(presets[0].blocks[0].content,'Edited independently');
  assert.ok(presets[0].disabledIdentifiers.includes('0'));
  assert.ok(!presets[0].disabledIdentifiers.includes('sec_nsfw'));
  assert.equal(regex[0].findRegex,'/custom/g');
  assert.deepEqual(Array.from(files,file=>file.path),['worlds/Quilvori sections.json','QuickReplies/Output format.json']);
  assert.equal(decode(files[0].bytes).entries['0'].content,'Fresh world entry');
  assert.equal(decode(files[1].bytes).qrList.length,1);
  files.forEach(file=>bundle.checkContent(file));
  assert.deepEqual(lib,before);
  lib.sections.format.on=false;
  const disabled=syncPackage(lib);
  assert.equal(disabled.regex[0].disabled,true);
  assert.ok(!disabled.files.some(file=>file.path.startsWith('QuickReplies/')));
  const removed=store.emptyLibrary();
  removed.sections.format.on=true;
  assert.equal(syncPackage(removed).presets.length,0,'format alone requires no preset selection');
  removed.sections.style.sync={sec_style:{base:{enabled:true}}};
  const [disableOnly]=syncPackage(removed).presets;
  assert.ok(disableOnly.disabledIdentifiers.includes('sec_style'));
  assert.equal(disableOnly.blocks.length,0);
  assert.equal(removed.promptPresets.length,0);

  const fresh=store.emptyLibrary();
  fresh.sections.style.on=true;
  const foreign={identifier:'sec_pov',content:'My text',enabled:true};
  const native={prompts:[foreign],prompt_order:[{character_id:100001,order:[{identifier:'sec_pov',enabled:true}]}]};
  const payload=syncPackage(fresh);
  assert.equal(payload.presets[0].disabledIdentifiers.length,0);
  const merged=require('../js/st-sync-merge').preset(native,payload.presets,'inject').data;
  assert.deepEqual(merged.prompts[0],foreign);
  assert.equal(merged.prompt_order[0].order[0].enabled,true);
  fresh.promptPresets=[{id:'preset_sections',blocks:[
    {id:'sec_style',stIdentifier:'sec_pov',enabled:true,content:'Active'},
    {id:'sec_pov',content:'Imported without provenance'},
  ]}];
  const active=syncPackage(fresh).presets[0];
  assert.equal(active.disabledIdentifiers.length,0);
  assert.equal(active.blocks[0].content,'Active');
  fresh.sections.pov.sync={sec_pov:{base:{enabled:true}}};
  assert.throws(()=>syncPackage(fresh),{code:'duplicate'});
});

test('advanced ST quick reply metadata, IDs and context links survive editing and packaging',async()=>{
  const source = {version:2,name:'Evening: set',disableSend:true,placeBeforeInput:true,injectInput:false,color:'#70a058',onlyBorderColor:true,idIndex:81,customSet:{extension:'sample'},qrList:[
    {id:42,icon:'book',showLabel:false,label:'Read',title:'Open a book',message:'Original text',contextList:[{set:'Evening: set',isChained:true}],preventAutoExecute:false,isHidden:true,executeOnUser:true,executeOnChatChange:true,executeBeforeGeneration:true,automationId:'reading',extraFlag:{nested:[2]}},
    {id:3,label:'',title:'No label',message:'',executeOnStartup:true,atelierColor:'#3b5770'},
  ]};
  const before = structuredClone(source), imported = TAFormats.qrFromImport(source);
  assert.deepEqual(TAFormats.qrToExport(imported),source);
  imported.id = 'set'; imported.replies.forEach((reply,i)=>{ reply.id='local_'+i; });
  imported.replies[0].message = 'Updated text'; imported.replies.reverse();
  imported.replies.unshift({id:'new',label:'Note',title:'',message:'Add a note.',color:'#c6a15a'});
  const standalone = TAFormats.qrToExport(imported), data = {...library,quickReplySets:[imported]};
  const records = bundle.plan(data,card,book,{...selection,quickReplies:['set']});
  const files = await bundle.materialize(records,makeCard), exported = decode(files.find(item=>item.path==='QuickReplies/Evening set.json').bytes);
  assert.deepEqual(exported,standalone);
  assert.deepEqual(exported.qrList.map(row=>row.id),[82,3,42]); assert.equal(exported.idIndex,82);
  assert.deepEqual(exported.qrList[2],{...source.qrList[0],message:'Updated text'});
  assert.equal(exported.qrList[0].preventAutoExecute,true);
  assert.equal(exported.qrList[0].executeOnStartup,false);
  assert.deepEqual(source,before);
});

test('quick reply package filenames round-trip through native save and delete without changing set identity',async()=>{
  const names = ['Audit choices...', 'Audit choices', 'Evening: set', 'Spaces  ', 'Cafe\u0301'];
  const quickReplySets = names.map((name,id)=>({id,name,replies:[]}));
  const rows = bundle.plan({quickReplySets}, {...card,expressionAssetIds:[]}, null,
    {name:'Fixture',packs:[],expressions:[],quickReplies:quickReplySets.map(s=>s.id)});
  const files = await bundle.materialize(rows,makeCard);
  const qrFiles = files.filter(row=>row.path.startsWith('QuickReplies/'));
  assert.deepEqual(qrFiles.map(f=>f.path),[
    'QuickReplies/Audit choices....json','QuickReplies/Audit choices.json',
    'QuickReplies/Evening set.json','QuickReplies/Spaces  .json','QuickReplies/Cafe\u0301.json',
  ]);
  assert.deepEqual(qrFiles.map(f=>decode(f.bytes).name),names);
  assert.throws(()=>bundle.checkContent({...qrFiles[0],path:'QuickReplies/Audit choices.json'}),{code:'invalid-file'});
});

test('portable names, selected references and case-insensitive duplicate targets are enforced before writing',async()=>{
  assert.equal(bundle.portableStem('../A:B','fallback'),'AB');
  assert.equal(bundle.portableStem('CON','fallback'),'_CON');
  for (const name of ['../x','C:\\root','/root','file:stream','aux','hidden.','x\u0000y']) assert.throws(()=>bundle.segment(name),{code:'invalid-name'});
  for (const extra of ['outside.json','worlds/../x.json','characters/unrelated/x.png','QuickReplies/x.exe']) {
    assert.throws(()=>bundle.validatePaths([expected[0],extra]));
  }
  assert.throws(()=>bundle.validatePaths([expected[0],expected[2],expected[2].replace('joy','JOY')]),{code:'duplicate'});
  assert.throws(()=>bundle.plan(library,card,book,{...selection,expressions:['unknown']}),{code:'invalid-image'});
  const overlong = Array.from({length:4100},(_,i)=>'QuickReplies/'+i+'.json');
  assert.throws(()=>bundle.validatePaths([expected[0],...overlong]),{code:'size'});
});

test('stored ZIP records resolve through the central directory with correct UTF-8 names, sizes and CRCs',async()=>{
  const files = await create(), blob = bundle.zip(files,new Date(2026,0,1)), raw = Buffer.from(await blob.arrayBuffer());
  const end = raw.length-22; assert.equal(raw.readUInt32LE(end),0x06054b50); assert.equal(raw.readUInt16LE(end+10),files.length);
  const directory = raw.readUInt32LE(end+16); assert.equal(directory+raw.readUInt32LE(end+12),end);
  let p = directory;
  for (const file of files) {
    assert.equal(raw.readUInt32LE(p),0x02014b50);
    const size = raw.readUInt32LE(p+20), length = raw.readUInt16LE(p+28), member = raw.readUInt32LE(p+42);
    assert.equal(raw.toString('utf8',p+46,p+46+length),file.path); assert.equal(raw.readUInt16LE(p+8),0x800);
    assert.equal(raw.readUInt32LE(member),0x04034b50); assert.equal(raw.readUInt16LE(member+6),0x800);
    assert.equal(raw.readUInt16LE(member+8),0); assert.equal(raw.readUInt32LE(member+18),size); assert.equal(size,file.bytes.length);
    assert.equal(raw.readUInt16LE(member+26),length);
    assert.equal(raw.toString('utf8',member+30,member+30+length),file.path);
    const content = raw.subarray(member+30+length,member+30+length+size);
    assert.deepEqual(content,Buffer.from(file.bytes)); assert.equal(raw.readUInt32LE(member+14),crc32(content)); assert.equal(raw.readUInt32LE(p+16),crc32(content));
    p += 46+length;
  }
  assert.equal(p,end);
});

test('direct export publishes only the previewed native paths and refuses an existing destination',async t=>{
  const {root} = await fixture(t), files = await create();
  assert.equal((await installBundle(root,files)).count,files.length);
  for (const file of files) assert.deepEqual(await fs.readFile(path.join(root,file.path)),Buffer.from(file.bytes));
  assert.ok(!(await fs.readdir(root)).some(name=>name.startsWith('.quilvori-')));
  await fs.writeFile(path.join(root,expected[0]),'kept');
  await assert.rejects(installBundle(root,files),{code:'conflict'});
  assert.equal(await fs.readFile(path.join(root,expected[0]),'utf8'),'kept');
});

test('profile validation and a redirected expression directory leave outside files untouched',async t=>{
  const {root,sandbox} = await fixture(t), files = await create();
  await assert.rejects(installBundle(sandbox,files),{code:'invalid-profile'});
  const outside = path.join(sandbox,'outside');
  await fs.mkdir(outside);
  await fs.symlink(outside,path.join(root,'characters',selection.name),process.platform==='win32'?'junction':'dir');
  await assert.rejects(installBundle(root,files),{code:'unsafe-directory'});
  assert.deepEqual(await fs.readdir(outside),[]);
  assert.deepEqual(await fs.readdir(path.join(root,'worlds')),[]);
});

test('a mid-publication collision rolls back the new files and preserves the file created by another writer',async t=>{
  const {root} = await fixture(t), files = await create();
  const occupied = path.join(root,expected[0]);
  const io = {...fs, async link(from,to) {
    if (to===occupied) await fs.writeFile(occupied,'other writer',{flag:'wx'});
    return fs.link(from,to);
  }};
  await assert.rejects(installBundle(root,files,io),{code:'conflict'});
  assert.equal(await fs.readFile(occupied,'utf8'),'other writer');
  assert.deepEqual((await fs.readdir(root)).sort(),['characters','worlds']);
  assert.deepEqual(await fs.readdir(path.join(root,'characters')),[selection.name+'.png']);
  assert.deepEqual(await fs.readdir(path.join(root,'worlds')),[]);
});

test('malformed native content and staging failures leave the profile intact',async t=>{
  const {root} = await fixture(t), files = await create();
  for (const index of [0,1,2,4]) {
    const invalid = files.map((row,i)=>i===index?{...row,bytes:new TextEncoder().encode('oops')}:row);
    await assert.rejects(installBundle(root,invalid),{code:'invalid-file'});
  }
  let opened=0;
  const io = {...fs, async open(...args) { if (++opened===2) throw Object.assign(new Error('mock disk full'),{code:'ENOSPC'}); return fs.open(...args); }};
  await assert.rejects(installBundle(root,files,io),{code:'ENOSPC'});
  assert.deepEqual((await fs.readdir(root)).sort(),['characters','worlds']);
  assert.deepEqual(await fs.readdir(path.join(root,'characters')),[]);
});

test('same-name card updates retain each native edition and its own runtime fields',async()=>{
  const old=TAFormats.characterToCard({...card,description:'Prior'});
  Object.assign(old,{chat:'chapter-3',fav:true,avatar:'target.png',last_chat:0});
  Object.assign(old.data.extensions,{fav:true,plugin:{targetOnly:0},world:'My world'});
  const v3={...old,spec:'chara_card_v3',spec_version:'3.0',chat:'v3-chat',
    data:{...old.data,notes:'V3 only',group_only_greetings:['Special']}};
  old.data.edition='V2 only';
  const before=TAPng.writeCardVariants(pixel,{chara:old,ccv3:v3});
  const incoming=await makeCard({...card,stMetadata:{extensions:{plugin:{added:false}}}});
  const saved=before.slice(), source=incoming.slice();
  const result=bundle.mergeCardPng(before,incoming);
  assert.equal(result.ok,true);
  const {chara,ccv3}=TAPng.cardVariants(result.bytes);
  for (const edition of [chara,ccv3]) {
    assert.equal(edition.data.description,card.description);
    assert.equal(edition.description,card.description);
    assert.equal(edition.data.extensions.fav,true);
    assert.equal(edition.fav,true);
    assert.equal(edition.avatar,'target.png');
    assert.equal(edition.last_chat,0);
    assert.equal(edition.data.extensions.plugin.targetOnly,0);
    assert.equal(edition.data.extensions.world,'My world');
  }
  assert.equal(chara.data.extensions.plugin.added,false);
  assert.equal(chara.chat,'chapter-3');
  assert.equal(chara.data.edition,'V2 only');
  assert.equal(chara.data.notes,undefined);
  assert.equal(ccv3.chat,'v3-chat');
  assert.equal(ccv3.data.notes,'V3 only');
  assert.deepEqual(ccv3.data.group_only_greetings,['Special']);
  assert.equal(ccv3.data.edition,undefined);
  assert.deepEqual(bundle.mergeCardPng(result.bytes,incoming),result);
  assert.deepEqual(before,saved);
  assert.deepEqual(incoming,source);
  for (const unsafe of [pixel,before.subarray(0,8),await makeCard({...card,name:'Somebody else'})]) {
    const rejected=bundle.mergeCardPng(unsafe,incoming);
    assert.equal(rejected.ok,false);
    assert.ok(rejected.reason);
    assert.equal(rejected.bytes,undefined);
  }
});

test('structural checks require complete frames, dimensions and intact PNG chunks',async t=>{
  // One-pixel raster samples encoded from a solid color with Pillow.
  const samples={
    jpg:'/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAAB//EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AK4AzIT/2Q==',
    gif:'R0lGODdhAQABAIEAAP+AAQAAAAAAAAAAACwAAAAAAQABAAAIBAABBAQAOw==',
    webp:'UklGRjwAAABXRUJQVlA4IDAAAAAQAgCdASoBAAEAAUAmJaACdLoB+AH4AAPIAP7qKv/9581gOq/uNf+2hnVCX++YAAA=',
    avif:'AAAAIGZ0eXBhdmlmAAAAAGF2aWZtaWYxbWlhZk1BMUIAAADrbWV0YQAAAAAAAAAhaGRscgAAAAAAAAAAcGljdAAAAAAAAAAAAAAAAAAAAAAOcGl0bQAAAAAAAQAAAB5pbG9jAAAAAEQAAAEAAQAAAAEAAAETAAAAKgAAAChpaW5mAAAAAAABAAAAGmluZmUCAAAAAAEAAGF2MDFDb2xvcgAAAABqaXBycAAAAEtpcGNvAAAAFGlzcGUAAAAAAAAAAQAAAAEAAAAQcGl4aQAAAAADCAgIAAAADGF2MUOBAAwAAAAAE2NvbHJuY2x4AAEADQAGgAAAABdpcG1hAAAAAAAAAAEAAQQBAoMEAAAAMm1kYXQSAAoIGAAGiAhoNCAyHBTHh4ZlAgggnlAAAABIWtlc1eXXXUye0T/NXIA=',
    png:pixel.toString('base64'),
  };
  for (const [ext,base64] of Object.entries(samples)) {
    const image=Buffer.from(base64,'base64'), file='sprite.'+ext;
    bundle.checkImage(file,image);
    for (const length of [8,image.length-1]) assert.throws(()=>bundle.checkImage(file,image.subarray(0,length)),{code:'invalid-file'});
    const at={jpg:image.indexOf(Buffer.from([255,192]))+5,gif:6,webp:26,avif:image.indexOf('ispe')+8,png:16}[ext];
    image.fill(0,at,at+(ext==='avif'||ext==='png'?4:2));
    if (ext==='png') image.writeUInt32BE(crc32(image.subarray(12,29)),29);
    assert.throws(()=>bundle.checkImage(file,image),{code:'invalid-file'});
  }
  const bad=Buffer.from(pixel);
  bad[45]^=1;
  for (const bytes of [bad,Buffer.concat([pixel.subarray(0,33),pixel.subarray(-12)])]) {
    assert.throws(()=>bundle.checkContent({path:expected[2],bytes}),{code:'invalid-file'});
  }
  const {root}=await fixture(t), files=await create();
  await fs.mkdir(path.dirname(path.join(root,expected[2])));
  await fs.writeFile(path.join(root,expected[2]),pixel);
  files[2].bytes=pixel.subarray(0,8);
  await assert.rejects(installBundle(root,files),{code:'invalid-file'});
  assert.deepEqual(await fs.readFile(path.join(root,expected[2])),pixel);
});

test('quick reply import reserves numeric strings including zero before allocating absent or invalid IDs',()=>{
  const source={name:'Replies',version:2,idIndex:'5',qrList:['0',2,'02',undefined,'bad'].map(id=>({id,label:'L',message:'M'}))};
  const work=TAFormats.qrFromImport(source);
  const output=TAFormats.qrToExport(work);
  assert.deepEqual(work.replies.map(row=>row.stSettings.id),[0,2,6,7,8]);
  assert.deepEqual(output.qrList.map(row=>row.id),[0,2,6,7,8]);
  assert.equal(output.idIndex,8);
  assert.equal(source.qrList[0].id,'0');
  const single=TAFormats.qrToExport(TAFormats.qrFromImport({...source,qrList:source.qrList.slice(0,1)}));
  assert.equal(single.qrList[0].id,0);
  assert.equal(single.idIndex,5);
});

test('embedded metadata follows explicit entry IDs in both editions, never the array position',()=>{
  const entries=[{id:0,content:'A',extensions:{private:'A'}},{id:1,content:'B',extensions:{private:'B'}}];
  const native=rows=>({spec:'chara_card_v2',spec_version:'2.0',data:{name:'Rain',description:'',character_book:{entries:rows}}});
  const input=rows=>TAPng.writeCardVariants(pixel,{chara:native(rows)});
  const source=TAPng.writeCardVariants(pixel,{chara:native(entries),ccv3:{...native(entries),spec:'chara_card_v3',spec_version:'3.0'}});
  const next=[{id:'1',content:'new B'},{uid:'0',content:'new A'}];
  const result=bundle.mergeCardPng(source,input(next));
  assert.ok(result.ok);
  for (const version of Object.values(TAPng.cardVariants(result.bytes))) {
    assert.deepEqual(version.data.character_book.entries.map(e=>e.extensions.private),['B','A']);
  }
  const missing=input(next.map(({content})=>({content})));
  for (const [a,b] of [[source,missing],[missing,input(next)],[source,input([{id:0},{uid:'0'}])]]) {
    assert.deepEqual(bundle.mergeCardPng(a,b),{ok:false,reason:'invalid-card'});
  }
});

test('PNG data must decode to exact scanlines, including all nonempty Adam7 passes',async()=>{
  const chunk=(type,data)=>{
    const result=Buffer.alloc(data.length+12);
    result.writeUInt32BE(data.length);result.write(type,4);result.set(data,8);
    result.writeUInt32BE(crc32(result.subarray(4,-4)),result.length-4);
    return result;
  };
  const image=(body,width=1,height=1,interlace=0)=>{
    const header=Buffer.from(pixel.subarray(16,29));
    header.writeUInt32BE(width,0);header.writeUInt32BE(height,4);header[12]=interlace;
    return Buffer.concat([pixel.subarray(0,8),chunk('IHDR',header),chunk('IDAT',body.subarray(0,1)),
      chunk('IDAT',body.subarray(1)),pixel.subarray(-12)]);
  };
  const valid=deflateSync(Buffer.from([1,0,255]));
  const badStream=Buffer.from(valid);badStream[2]=7;
  const interlaced=image(deflateSync(Buffer.alloc(11)),2,2,1); // 3 Adam7 rows with 2, 2 and 4 payload bytes.
  const browser={Blob,DecompressionStream,TextEncoder,TAPng};
  runInNewContext(await fs.readFile(new URL('../js/st-bundle.js',import.meta.url),'utf8'),browser);
  for (const bytes of [image(valid),interlaced]) {
    await pack.verifyImage('ok.png',bytes);
    await browser.TAStBundle.checkImage('ok.png',bytes,true);
  }
  const invalid=[image(badStream),image(valid,2048),image(valid,1,2,1),image(valid,65535,65535),
    image(deflateSync(Buffer.from([5,0,1]))),image(deflateSync(Buffer.alloc(4))),image(Buffer.concat([valid,valid]))];
  for (const bytes of invalid) {
    assert.throws(()=>bundle.checkImage('bad.png',bytes),{code:'invalid-file'});
    assert.throws(()=>pack.serialize({files:[{path:'characters/Rain/bad.png',bytes}]}),{code:'invalid-file'});
    await assert.rejects(pack.verifyImage('bad.png',bytes),{code:'invalid-file'});
    await assert.rejects(async()=>browser.TAStBundle.checkImage('bad.png',bytes,true),{code:'invalid-file'});
  }
});

test('S01 workshop regex scripts travel on the reviewed character only, independently of export order',async()=>{
  const both=[{id:0,name:'Alice',description:'A'},{id:'1',name:'Bob',description:'B'}];
  const script=({id,name})=>({id,stId:'quilvori-sticker-'+id,scriptName:'Stickers '+name,
    workSource:{characterId:String(id),bookId:'0',stickerPackId:0,entryIds:[id]},
    findRegex:'/(\\[)(?:表情|sticker):joy\\]/gi',placement:[2],markdownOnly:true,runOnEdit:true,
    replaceString:'<img class="quilvori-sticker" src="/characters/Previous/joy.png" alt="joy">'});
  const data={stickerPacks:[{id:'0',mode:'both',stickers:[{name:'joy.png',dataUrl:url}]}],
    regexScripts:[...both.map(script),{id:'custom',scriptName:'Written by hand',findRegex:'/a/',replaceString:'b'}]};
  const original=structuredClone(data);
  for (const order of [both,[...both].reverse()]) {
    for (const character of order) {
      const records=bundle.plan(data,character,{id:0,entries:[]},{name:character.name,packs:[0],expressions:[],
        quickReplies:[],regexScripts:['0',1,'custom']});
      assert.deepEqual(records.filter(row=>row.script).map(row=>row.script.id),['custom']);
      const files=await bundle.materialize(records,makeCard);
      const {chara}=TAPng.cardVariants(files[0].bytes);
      const scripts=chara.data.extensions.regex_scripts;
      assert.equal(scripts.length,1);
      assert.equal(scripts[0].id,'quilvori-sticker-'+character.id);
      assert.equal(scripts[0].replaceString,'<img class="quilvori-sticker" src="/characters/'+character.name+'/joy.png" alt="joy">');
      assert.equal(Object.hasOwn(scripts[0],'workSource'),false);
      assert.deepEqual(records[0].scopedScripts,[scripts[0].scriptName]);
    }
  }
  assert.deepEqual(data,original);
});

test('S04 sprite-only export suppresses only verified workshop instructions and leaves author copies intact',async()=>{
  const source={characterId:'0',stickerPackId:0,bookId:'0'};
  const rule={id:0,comment:'Sticker',constant:true,content:'[表情:joy]',enabled:true,workSource:source};
  const copy={...rule,id:'draft',content:'Handwritten draft'};
  const other={...rule,id:1,workSource:{...source,characterId:'1',stickerPackId:'other'}};
  const world={id:0,name:'Shared',entries:[copy,rule,other,{id:2,content:'Manual',enabled:true}]};
  const linked={id:0,name:'Alice',description:'A',stickerPackId:'0'};
  const data={regexScripts:[{id:0,workSource:{...source,entryIds:['0']}}],
    stickerPacks:[{id:'0',mode:'both',stickers:[{name:'joy.png',dataUrl:url}]},{id:'other',mode:'chat'}]};
  const before=structuredClone(world);
  assert.deepEqual([...bundle.stickerEntries(data,world)],[rule,other]);
  for (const mode of ['both','sprites','chat','both']) {
    data.stickerPacks[0].mode=mode;
    const records=bundle.plan(data,linked,world,{name:'Alice',worldFile:true,packs:[0],expressions:[],quickReplies:[]});
    const files=await bundle.materialize(records,makeCard);
    const embedded=TAPng.cardVariants(files[0].bytes).chara.data.character_book.entries;
    const separate=Object.values(decode(files[1].bytes).entries);
    const expected=[true,mode!=='sprites',false,true];
    assert.deepEqual(embedded.map(row=>row.enabled),expected);
    assert.deepEqual(separate.map(row=>!row.disable),expected);
    assert.deepEqual(embedded.map(row=>row.content),world.entries.map(row=>row.content));
    assert.deepEqual(world,before);
    assert.equal(bundle.stickerBook(data,{id:1,stickerPackId:'other'},world).entries[2].enabled,true);
  }
  // A copied legacy marker without an exact link cannot identify either row.
  for (const scripts of [[],[{workSource:{...source,entryIds:['missing']}}]]) {
    assert.deepEqual([...bundle.stickerEntries({...data,regexScripts:scripts},world)],[other]);
  }
  rule.enabled=false;
  assert.equal(bundle.stickerBook(data,linked,world).entries[1].enabled,false);
});

test('A07 card PNG, standalone card JSON and its bundled world disable only the other reader’s status rule',async()=>{
  const shared={id:0,name:'Shared',entries:[
    {id:'first',constant:true,content:'Score UP',workSource:{statusBar:true,characterId:'0',bookId:'0'}},
    {id:'second',constant:true,content:'Score DOWN',workSource:{statusBar:true,characterId:1,bookId:0}},
    {id:'story',constant:true,content:'Shared story',workSource:{characterId:1,bookId:'0'}},
  ]};
  const before=structuredClone(shared);
  for(const id of [0,'1']){
    const reader={id,name:'Reader'},expected=[id===0,id!==0,true];
    const files=await bundle.materialize(bundle.plan({},reader,shared,
      {name:'Reader',worldFile:true,packs:[],expressions:[],quickReplies:[]}),makeCard);
    const embedded=TAPng.cardVariants(files[0].bytes).chara.data.character_book.entries;
    const direct=TAFormats.characterToCard(reader,shared).data.character_book.entries;
    const world=Object.values(decode(files[1].bytes).entries);
    assert.deepEqual(embedded.map(e=>e.enabled),expected);
    assert.deepEqual(direct.map(e=>e.enabled),expected);
    assert.deepEqual(world.map(e=>!e.disable),expected);
    assert.doesNotMatch(JSON.stringify([embedded,direct,world]),/workSource|statusBar/);
    assert.deepEqual(shared,before);
  }
});

test('S09 explicit NFC and NFD labels generate one family with two native variants and one matching fallback',async()=>{
  const library={stickerPacks:[{id:0,mode:'both',stickers:[
    {name:'smile-1.png',label:'é',dataUrl:url},{name:'smile-2.png',label:'e\u0301',dataUrl:url},
  ]}]};
  const records=bundle.plan(library,card,null,{name:'Rain',packs:['0'],expressions:[],quickReplies:[]});
  const patch=bundle.settingsFor(records,{syncExpressions:true,fallbackExpression:'e\u0301'});
  const files=await bundle.materialize(records,makeCard,patch);
  const parsed=pack.parse(pack.serialize({files,...patch}));
  assert.deepEqual(parsed.expressionConfig,{customLabels:['é'],folderOverride:'Rain',fallbackExpression:'é'});
  const visible=parsed.expressions.filter(row=>row.name.toLowerCase().split(/[-.]/)[0]===parsed.expressionConfig.fallbackExpression);
  assert.deepEqual(visible.map(row=>row.name),['é-1.png','é-2.png']);
  assert.equal(library.stickerPacks[0].stickers[1].label,'e\u0301');
});

test('S01 a workshop rule with an edited display option stays on the card without granting permission',async()=>{
  const data={stickerPacks:[{id:0,mode:'both',stickers:[{name:'joy.png',dataUrl:url}]}],
    regexScripts:[{id:'quilvori-sticker-local',scriptName:'Edited',runOnEdit:false,placement:[2],markdownOnly:true,
      workSource:{characterId:'0',bookId:0,stickerPackId:0,entryIds:[0]},findRegex:'/(\\[)(?:表情|sticker):joy\\]/gi',
      replaceString:'<img class="quilvori-sticker" src="/characters/Rain/joy.png" alt="joy">'}]};
  const rows=bundle.plan(data,{id:0,name:'Rain'}, {id:'0',name:'Harbor',entries:[{id:0,content:'Rule'}]},
    {name:'Rain',packs:['0'],expressions:[],quickReplies:[],regexScripts:[data.regexScripts[0].id]});
  assert.equal(rows.some(row=>row.script),false);
  const [file]=await bundle.materialize(rows,makeCard);
  const rule=pack.cardData(file.bytes).data.extensions.regex_scripts[0];
  assert.equal(rule.runOnEdit,false);
  const old={data:{extensions:{regex_scripts:[{id:'author',vendor:7}]}}};
  const next=pack.mergeCard(old,pack.cardData(file.bytes));
  assert.deepEqual(next.data.extensions.regex_scripts,[...old.data.extensions.regex_scripts,rule]);
  assert.equal(pack.scopeStickers(file.bytes,[],[{character:'Rain',name:'joy.png'}]).scope,undefined);
});
