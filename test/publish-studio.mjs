import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {unzipSync} from 'fflate';
import '../js/resource-source.js';
import '../js/formats.js';
import '../js/png.js';
import '../js/context-tools.js';
import '../js/authoring-preview.js';

const {computeCropRect,planOutputs}=globalThis.TAPortraitStudio;
const kit=globalThis.TAPublishKit;
for (const [w,h] of [[2400,1600],[900,1800],[1,1],[1,99],[99,1],[17,43]]) {
  for (const [aspect,ratio] of [['free',w/h],['2:3',2/3],['3:4',3/4],['1:1',1]]) {
    for (const zoom of [-20,1,2.37,4,90,NaN,Infinity]) for (const x of [-30,-0.7,0,0.65,3,NaN]) {
      const input={naturalWidth:w,naturalHeight:h,aspect,zoom,offsetX:x,offsetY:-x,maxSide:700};
      const rect=computeCropRect(input);
      const {sx,sy,sw,sh,width,height}=rect;
      assert.ok(Object.values(rect).every(Number.isFinite));
      assert.ok(sx>=0 && sy>=0 && sw>0 && sh>0 && sx+sw<=w && sy+sh<=h);
      assert.ok(Math.abs(sw/sh-ratio)<1e-9);
      assert.ok(Number.isInteger(width) && Number.isInteger(height) && width>=1 && height>=1 && Math.max(width,height)<=700);
      const clamped=v=>Number.isNaN(v)?0:Math.max(-1,Math.min(1,v));
      assert.deepEqual(rect,computeCropRect({...input,zoom:Number.isNaN(zoom)?1:Math.max(1,Math.min(4,zoom)),offsetX:clamped(x),offsetY:clamped(-x)}));
    }
  }
}
for (const dimension of [0,-50,NaN,Infinity]) {
  const rect=computeCropRect({naturalWidth:dimension,naturalHeight:dimension,zoom:NaN,aspect:'free',maxSide:0});
  assert.ok(Object.values(rect).every(Number.isFinite) && rect.sw>0 && rect.sh>0);
}
const photo={naturalWidth:3500,naturalHeight:2900,aspect:'2:3'};
assert.deepEqual(planOutputs(photo,'original').sizes,[{width:1067,height:1600}]);
for (const [tier,limit] of [['standard',1_000_000],['compact',500_000]]) {
  const plan=planOutputs(photo,tier);
  assert.equal(plan.limit,limit);
  assert.ok(plan.sizes.every((s,i)=>!i || s.height<plan.sizes[i-1].height));
  assert.ok(plan.sizes.at(-1).height<=256);
  assert.deepEqual(planOutputs({...photo,naturalWidth:1,naturalHeight:1},tier).sizes,[{width:1,height:1}]);
}
console.log('ok crop ratios, bounds, tiny images, non-finite inputs and PNG size ladders');

const source={author:{name:'Private contact'},postUrl:'https://example.org/private',license:{status:'personal'}};
const vendor={source:{author:'Vendor protocol'},options:[null,{priority:0}],enabled:false};
const card={id:0,name:'测试馆',creator:'',character_version:'',description:'A🎐',first_mes:'开门。',alternate_greetings:['雪',' '],
  creator_notes:'private-draft-note',tags:['WIP','draft-2','Todo','待改','调试','测试','草稿','debug','test','contest','fantasy'],
  source,stMetadata:{extensions:{quilvori_source:source,custom_mod:vendor},extra:{source,creatorcomment:'private-draft-note'},header:{v3_compat:true}}};
const book={id:'0',name:'静室',source,entries:[{id:0,content:'密码',constant:true},{id:'b',content:'雨',enabled:true},
  {id:'c',enabled:false,constant:true,content:'风'}],stBookFields:{source,custom_book_fields:vendor},stBookExtensions:{quilvori_source:source,vendor}};
const originals=JSON.stringify([card,book]), audit=kit.auditPublish(card,book);
assert.deepEqual(audit.issues,['缺少作者署名','缺少作品版本号','发现草稿标签','含有创作者备注','含有本地来源信息']);
assert.deepEqual(audit.draftTags,card.tags.slice(0,-2));
const stats={chars:0,tokens:0,greetings:2,enabled:2,constant:1};
for (const v of [card.description,card.first_mes,'雪',card.creator_notes,'密码','雨','风']) {
  const n=TAContext.estimate(v);stats.chars+=n.chars;stats.tokens+=n.tokens;
}
assert.deepEqual(audit.stats,stats);
const kept=kit.sanitizeForPublish(card,book,{stripSource:false});
assert.deepEqual(kept,{card,book});
assert.notEqual(kept.card.stMetadata.extensions.custom_mod,card.stMetadata.extensions.custom_mod);
assert.deepEqual(kit.sanitizeForPublish(card,null,{removeDraftTags:['WIP','fantasy']}).card.tags,card.tags.slice(1));
assert.deepEqual(kit.auditPublish({...card,creator:'署名',character_version:0},null).issues.slice(0,1),['发现草稿标签']);
const clean=kit.sanitizeForPublish(card,book,{creator:'Public Artist',version:'1.7',clearNotes:true,removeDraftTags:true});
assert.equal(clean.card.creator,'Public Artist');assert.equal(clean.card.character_version,'1.7');
assert.equal(clean.card.creator_notes,'');assert.deepEqual(clean.card.tags,['contest','fantasy']);
assert.ok(!Object.hasOwn(clean.card,'source') && !Object.hasOwn(clean.book,'source'));
assert.ok(!Object.hasOwn(clean.card.stMetadata.extensions,'quilvori_source') && !Object.hasOwn(clean.book.stBookExtensions,'quilvori_source'));
assert.deepEqual(clean.card.stMetadata.extensions.custom_mod,vendor);assert.deepEqual(clean.book.stBookFields.custom_book_fields,vendor);
assert.equal(kit.auditPublish(clean.card,clean.book).issues.length,0);
assert.equal(JSON.stringify([card,book]),originals);
console.log('ok publication audit, estimates, selective redaction, immutable originals and nested vendor fields');

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=','base64');
TAPng.checkedChunks(png);
const cardBytes=TAPng.embedChara(png,JSON.stringify(TAFormats.characterToCard(clean.card,clean.book)));
const world=TAFormats.bookToWorldInfo(clean.book);
const script=TAFormats.regexToExport([{id:0,scriptName:'字幕',findRegex:'/word/g',replaceString:'echo'}])[0];
const replies=TAFormats.qrToExport({name:'问候',replies:[{label:'开门',message:'请进。'}]});
const entries=[{path:'characters/测试馆.png',bytes:cardBytes},{path:'worlds/静室.json',bytes:Buffer.from(JSON.stringify(world))},
  {path:'regex/字幕.json',bytes:Buffer.from(JSON.stringify(script))},{path:'QuickReplies/问候.json',bytes:Buffer.from(JSON.stringify(replies))},
  {path:'测试馆-poster.png',bytes:png}];
const paths=[...entries.map(e=>e.path),'README.txt'];
const translate=(key,vars)=>vars?key+' '+Object.values(vars).join(' '):key;
const readme=kit.buildReadme(clean.card,kit.statistics(clean.card,clean.book),paths,translate);
entries.push({path:'README.txt',bytes:Buffer.from(readme)});
const archive=kit.buildPublishZip(entries), unpacked=unzipSync(archive);
assert.deepEqual(Object.keys(unpacked),paths);
let cursor=0;
for (const entry of entries) {
  const head=new DataView(archive.buffer,cursor);
  assert.equal(head.getUint32(0,true),0x04034b50);assert.equal(head.getUint16(6,true),0x800);assert.equal(head.getUint16(8,true),0);
  assert.equal(head.getUint32(14,true),TAPng.crc32(entry.bytes));
  cursor+=30+head.getUint16(26,true)+head.getUint16(28,true)+entry.bytes.length;
  assert.deepEqual(Buffer.from(unpacked[entry.path]),Buffer.from(entry.bytes));
}
const utf8=key=>new TextDecoder('utf-8',{fatal:true}).decode(unpacked[key]);
const native=JSON.parse(TAPng.readChara(unpacked[paths[0]]));
assert.deepEqual(native.data.tags,['contest','fantasy']);assert.equal(native.data.creator_notes,'');assert.equal(native.creatorcomment,'');
assert.equal(native.data.creator,'Public Artist');assert.equal(native.data.character_version,'1.7');
assert.deepEqual(native.data.extensions.custom_mod,vendor);assert.deepEqual(native.data.character_book.extensions.vendor,vendor);
assert.doesNotMatch(JSON.stringify(native)+utf8(paths[1])+readme,/private-draft-note|quilvori_source|Private contact/);
assert.deepEqual(JSON.parse(utf8(paths[1])),world);assert.deepEqual(JSON.parse(utf8(paths[2])),script);
assert.deepEqual(JSON.parse(utf8(paths[3])),replies);assert.ok(TAPng.hasSignature(unpacked[paths[4]]));
assert.ok(paths.every(p=>utf8('README.txt').includes(p)));assert.match(readme,/Public Artist/);assert.match(readme,/1\.7/);
assert.equal(JSON.stringify([card,book]),originals);
for (const name of ['../evil','/evil','a/../evil','a/./b','a//b','C:/boot','a\\b','worlds/NUL.json','COM¹.txt','aux .json','a:stream','file.','file ','x/\u0001','a/\ud834']) {
  assert.throws(()=>kit.buildPublishZip([{path:name,bytes:png}]),/publish.zipPath/,name);
}
for (const pair of [['a/ReadMe','A/README'],['é','e\u0301'],['foo','Foo/bar'],['Foo/bar','foo']]) {
  assert.throws(()=>kit.buildPublishZip(pair.map(path=>({path,bytes:png}))),/publish.zipDuplicate/);
}
assert.throws(()=>kit.buildPublishZip([]),/publish.zipLimit/);
assert.throws(()=>kit.buildPublishZip(Array.from({length:kit.maxFiles+1},(_,i)=>({path:String(i),bytes:png}))),/publish.zipLimit/);
const block=new Uint8Array(1024*1024);
assert.throws(()=>kit.buildPublishZip(Array.from({length:64},(_,i)=>({path:String(i),bytes:block}))),/publish.zipLimit/);
assert.throws(()=>kit.buildPublishZip([{path:'bad',bytes:new Uint16Array(2)}]),/publish.zipData/);
console.log('ok UTF-8 STORE ZIP, CRCs, chara/world/regex/Quick Replies/poster/guide round trip and path/size limits');

let catalog;
vm.runInNewContext(readFileSync(new URL('../js/authoring-preview.js',import.meta.url),'utf8'),{TAI18n:{add(phrases,templates) {
  if (templates?.['portrait.source']) catalog={...phrases,...templates};
}}});
assert.ok(catalog['裁剪与头像预览'] && catalog['发卡打包与宣传图'] && catalog['publish.counts']);
const placeholders=s=>(s.match(/\{[A-Za-z_]\w*\}/g) || []).sort();
for (const [key,row] of Object.entries(catalog)) {
  for (const lang of ['zh','en','ja','ru','ko','th']) {
    assert.ok(row[lang]?.trim(),key+' '+lang);
    assert.deepEqual(placeholders(row[lang]),placeholders(row.zh),key+' '+lang);
  }
}
console.log('ok publication catalog: '+Object.keys(catalog).length+' phrases and templates across six languages');
