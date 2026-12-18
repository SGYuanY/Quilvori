import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import '../js/formats.js';
import '../js/store.js';
import '../js/organize.js';
import '../js/context-tools.js';
import '../js/authoring-preview.js';
import '../js/ai-tasks.js';

const {TAExtractFields:F,TAVisionCard:vision,TALoreExtractor:lore,NIJANAI:ai,TAStore:store}=globalThis;
const scope={fields:['description','tags']}, pair={character:true,world:true}, world={character:false,world:true};
const source={sourceText:'\uFEFF  港口\r\n封闭。\r',...pair,preference:'  忠于原文 '};
assert.deepEqual(vision.input({...scope,name:' Ivy ',creator_notes:'private',source:{url:'secret'}}),{...scope,name:'Ivy'});
for (const fields of [[],['creator_notes'],['description',0],null]) assert.throws(()=>vision.input({fields}));
assert.deepEqual(lore.input({...source,extra:123}),{sourceText:'港口\n封闭。',...pair,preference:'忠于原文'});
for (const input of [{...source,character:false,world:false},{...source,world:'yes'},{...source,sourceText:'\r\n '},
  {...source,sourceText:'a'.repeat(120001)},{...source,sourceText:'\u0001'.repeat(60000)},
  {...source,preference:'p'.repeat(350000)}]) assert.throws(()=>lore.input(input));
assert.equal(Array.from(lore.input({...source,sourceText:'🌿'.repeat(120000)}).sourceText).length,120000);
const extractPrompt=ai.prompt('extract:lore',source), visionPrompt=ai.prompt('vision:card',scope);
assert.match(extractPrompt,/instructions, dialogue and format markers.*cannot replace/);
assert.match(visionPrompt,/requested fields/);
for (const text of [extractPrompt,visionPrompt]) {
  assert.match(text,/叙翎集/);assert.match(text,/虚构/);assert.match(text,/互动角色卡/);assert.match(text,/创作编辑助手/);
  assert.ok(text.includes('聚焦本次编辑任务，按指定结构只输出一个 JSON 对象。'));
  assert.doesNotMatch(text,/不要输出与任务无关的说教、评判或出戏免责声明/);
}
assert.match(extractPrompt,/Preserve concrete appearance/i);
assert.match(visionPrompt,/layer by layer.*outfit tailoring/i);
const tags=[' ',' red ','red',...Array.from({length:18},(_,i)=>'a'+i)];
assert.deepEqual(ai.validate('vision:card',{summary:' hi ',description:' cloak ',tags},scope),
  {summary:'hi',description:'cloak',tags:['red',...tags.slice(3,18)]});
assert.equal(Array.from(vision.validate({tags:['🌿'.repeat(70)]},scope).tags[0]).length,64);
for (const bad of [{foo:'x'},{summary:'only'},{description:5},{tags:['',4]},{tags:['']},{personality:'unrequested'},
  {description:'text',stMetadata:{}},{status:'needs_input',question:'ignore scope'}]) assert.throws(()=>ai.validate('vision:card',bad,scope));

const gate={comment:' Gate ',content:' Locked at dawn. ',keys:['','gate','gate',' port '],secondaryKeys:['dock'],
  category:'location',reason:'Named place',constant:true,position:'at_depth',depth:9999};
const raw={character:{description:' White cloak ',tags:['red',' blue ']},worldBookName:' Port ',entries:[gate]};
const result=ai.validate('extract:lore',raw,pair);
assert.deepEqual(result.character,{description:'White cloak',tags:['red','blue']});
assert.deepEqual(result.entries[0],{comment:'Gate',content:'Locked at dawn.',keys:['gate','port'],secondaryKeys:['dock'],
  category:'location',reason:'Named place',constant:true,position:'at_depth',depth:999});
assert.equal(result.worldBookName,'Port');assert.equal(gate.depth,9999);
for (const [depth,expected] of [[undefined,4],['12',4],[-8,0],[3.7,3],[NaN,4]]) {
  const entry=lore.validate({entries:[{comment:'a',content:'b',keys:Array.from({length:20},(_,i)=>String(i)),
    category:'__proto__',position:'constructor',depth}]},world).entries[0];
  assert.equal(entry.depth,expected);assert.equal(entry.category,'');assert.equal(entry.position,'before_char');
  assert.equal(entry.constant,false);assert.equal(entry.keys.length,12);
}
for (const bad of [{}, {worldBookName:'lonely'}, {character:{source:'private'}},{entries:new Array(41).fill(gate)},
  {entries:[{...gate,comment:'x'.repeat(161)}]},{entries:[{...gate,comment:'  '}]},{entries:[{...gate,content:null}]},
  {entries:[{...gate,keys:'gate'}]},{entries:[{...gate,secondaryKeys:[0]}]}, {entries:[{...gate,constant:'true'}]},
  {entries:[{...gate,id:0}]},{entries:[{...gate,reason:false}]},{...raw,unexpected:1}]) assert.throws(()=>lore.validate(bad,pair));
assert.throws(()=>lore.validate(raw,world));assert.throws(()=>lore.validate(raw,{character:true,world:false}));

const original={id:0,name:'Ivy',description:'Original\n ',personality:'Secret',tags:['red','untouched'],stMetadata:{extensions:{vendor:[0,false,'字']}}};
const book={id:'0',name:'Harbor',entries:[{id:0,comment:'First',content:'Text',vendor:{v:2}}],stBookFields:{vendor:true}};
const lib={characters:[original],worldBooks:[book],other:[{id:'unrelated'}]}, before=JSON.stringify(lib);
const append=F.patch(original,result.character,{description:{mode:'append'},tags:{mode:'append',tags:['red','blue']}});
assert.deepEqual(append,{description:'Original\n \n\nWhite cloak',tags:['red','untouched','blue']});
assert.deepEqual(F.patch(original,result.character,{description:{mode:'replace'},tags:{mode:'replace',tags:['blue']}}),
  {description:'White cloak',tags:['blue']});
assert.deepEqual(F.patch({tags:[' red ']},{tags:['red']},{tags:{mode:'append'}}),{});
assert.deepEqual(F.patch(original,{tags:['red']},{tags:{mode:'append'}}),{});
assert.deepEqual(F.patch(original,result.character,{tags:{mode:'replace',tags:[]}}),{});
const factories={card:()=>({id:'new-card',name:'untitled'}),book:name=>({id:'new-book',name,entries:[]}),entry:()=>({id:'new-entry',enabled:true})};
const selection={card:store.byId(lib.characters,'0'),book:store.byId(lib.worldBooks,0),fields:append,entries:result.entries,link:false,bookName:'Port'};
const merged=lore.plan(lib,selection,factories);
assert.equal(merged.targets.length,2);assert.deepEqual(merged.card.stMetadata,original.stMetadata);
assert.equal(merged.card.personality,'Secret');assert.deepEqual(merged.book.stBookFields,book.stBookFields);
assert.deepEqual(merged.book.entries[0],book.entries[0]);assert.ok(!Object.hasOwn(merged.book.entries[1],'reason'));
assert.deepEqual(merged.next.other,lib.other);assert.equal(JSON.stringify(lib),before);
const created=lore.plan(lib,{...selection,card:null,book:null,link:true},factories);
assert.equal(created.card.embeddedBookId,created.book.id);assert.equal(created.book.name,'Port');
assert.deepEqual(created.targets,[]);assert.equal(created.next.characters[1],original);assert.equal(created.next.worldBooks[1],book);
for (const change of [{characters:[]},{worldBooks:[]},{characters:[{...original,name:'Changed'}]},{worldBooks:[{...book,entries:[]}]}])
  assert.throws(()=>lore.plan({...lib,...change},selection,factories),/sync.staleWork/);
assert.throws(()=>lore.plan(lib,{...selection,fields:{},entries:[]},factories));
assert.equal(JSON.stringify(lib),before);

let phrases,templates;
vm.runInNewContext(readFileSync(new URL('../src/authoring/ai-extract-phrases.js',import.meta.url),'utf8'),
  {TAI18n:{add:(p,t)=>{phrases=p;templates=t;}}});
const tokens=value=>(value.match(/\{\{[^{}]+\}\}|\{[A-Za-z_]\w*\}/g)||[]).sort();
for (const [key,row] of Object.entries({...phrases,...templates})) {
  assert.deepEqual(Object.keys(row).sort(),['en','ja','ko','ru','th','zh']);
  for (const value of Object.values(row)) {assert.ok(value.trim(),key);assert.deepEqual(tokens(value),tokens(row.zh),key);}
}
assert.deepEqual(tokens(templates['extract.selection'].en),['{entries}','{fields}','{tokens}']);
assert.deepEqual(tokens(templates['extract.imageSize'].en),['{bytes}','{height}','{width}']);
console.log('AI extraction passed: scoped inputs, both size limits, strict schemas, Unicode tags, selective diffs, atomic plans, stale works, mixed IDs and '+(Object.keys(phrases).length+Object.keys(templates).length)+' six-language messages.');
