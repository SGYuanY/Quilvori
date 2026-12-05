import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const app=vm.createContext({TextDecoder,TextEncoder});
vm.runInContext(readFileSync(new URL('../js/writing-references.js',import.meta.url),'utf8'),app,{filename:'writing-references.js'});
const core=app.TAWritingReferences,plain=value=>JSON.parse(JSON.stringify(value));
const parse=(name,body)=>core.parse(name,Buffer.from(typeof body==='string'?body:JSON.stringify(body),'utf8'));
const recommended=(doc,brief)=>plain(core.select(doc,core.recommend(doc,brief))).map(part=>part.text);
const fails=code=>error=>error.code===code && error.message===code;

test('TXT keeps exact multi-line paragraphs, section hierarchy, repeated fields and the portable file name',()=>{
  const source='# North quay\r\n## Lanterns\r\nEyes: dark grey.\r\nHair: curly.\r\n\r\n  Keep these  spaces.\r\nAnd this line.\r\n\r\nAnother paragraph.\n\nEyes: light grey.\n# South quay\nA new place.';
  const doc=parse('C:\\private\\North Quay.TXT',source);
  assert.equal(doc.name,'North Quay.TXT');
  assert.equal(doc.encoding,'utf-8');assert.ok(core.valid(doc));
  assert.deepEqual(plain(doc.parts.map(p=>p.text)),['Eyes: dark grey.','Hair: curly.','  Keep these  spaces.\r\nAnd this line.',
    'Another paragraph.','Eyes: light grey.','A new place.']);
  assert.ok(doc.parts[0].label.includes('North quay → Lanterns → Eyes'));
  assert.ok(doc.parts.at(-1).label.includes('South quay'));
  assert.equal(new Set(doc.parts.map(p=>p.key)).size,doc.parts.length);
  assert.deepEqual(plain(core.select(doc,[doc.parts[3].key,doc.parts[0].key,'absent',doc.parts[0].key])),plain([doc.parts[0],doc.parts[3]]));
  assert.deepEqual(plain(core.select(doc,[])),[]);
  assert.deepEqual(plain(parse('North Quay.TXT','Introductory paragraph.\n\n'+source).parts.at(-1)),plain(doc.parts.at(-1)));
});

test('Notepad UTF-8 and UTF-16 BOMs, explicit BOM-less UTF-16 and GBK can be previewed without lossy fallback',()=>{
  const text='眼睛：灰色',utf8=Buffer.from(text),le=Buffer.from(text,'utf16le'),be=Buffer.from(le).swap16();
  for(const [bytes,encoding] of [[Buffer.concat([Buffer.from([0xef,0xbb,0xbf]),utf8]),'utf-8'],
    [Buffer.concat([Buffer.from([0xff,0xfe]),le]),'utf-16le'],[Buffer.concat([Buffer.from([0xfe,0xff]),be]),'utf-16be']]){
    const doc=core.parse('sample.txt',bytes);
    assert.equal(doc.encoding,encoding);assert.equal(doc.parts[0].text,text);
  }
  assert.equal(core.parse('sample.txt',be,'utf-16be').parts[0].text,text);
  const gb=Buffer.from('d1dbbea6a3babbd2c9ab','hex');
  assert.throws(()=>core.parse('sample.txt',gb),fails('writing.encoding'));
  assert.equal(core.parse('sample.txt',gb,'gbk').parts[0].text,text);
  const sub=Buffer.concat([Buffer.of(0xff,0xff),utf8,Buffer.of(0xff,0xff)]);
  assert.equal(core.parse('sample.txt',sub.subarray(2,-2)).parts[0].text,text);
  assert.throws(()=>core.parse('sample.txt',Uint8Array.of(0x41,0,0x42,0)),fails('writing.encoding'));
  assert.throws(()=>core.parse('sample.txt',Buffer.of(0xff,0xfe,1)),fails('writing.encoding'));
  assert.throws(()=>core.parse('sample.txt',utf8,'unlisted'),fails('writing.encoding'));
});

test('JSON offers individual leaves, lossless numbers and distinct array and object paths',()=>{
  const raw='{"cast":[{"name":"Private sibling name","role":"female lead","visual":{"0":"first","eyes":"  grey\\nblue  "},"secret":"NOT SELECTED"}],'+
    '"a/b":{"~":false},"":null,"x → y":"quoted key","someArray":[0,1e400,987654321012345678909876543210],"__proto__":{"constructor":"literal field"}}';
  const doc=parse('file.json',raw);assert.equal(doc.format,'json');
  assert.ok(core.valid(plain(doc)));
  assert.deepEqual(plain(doc.parts.map(p=>p.text)),['Private sibling name','female lead','first','  grey\nblue  ','NOT SELECTED','false','null',
    'quoted key','0','1e400','987654321012345678909876543210','literal field']);
  const eyes=doc.parts.find(p=>p.text==='  grey\nblue  ');
  assert.match(eyes.label,/Private sibling name/);assert.match(eyes.label,/female lead/);
  const only=plain(core.select({...doc,privateNote:'PRIVATE metadata'},[eyes.key]));
  assert.equal(only[0].label,'cast → [0] → visual → eyes');
  assert.equal(only[0].text,'  grey\nblue  ');
  assert.doesNotMatch(JSON.stringify(only),/Private sibling name|female lead|NOT SELECTED|PRIVATE metadata/);
  assert.equal(doc.parts.find(p=>p.text==='first').label.endsWith('"0"'),true);
  assert.equal(parse('scalar.json','false').parts[0].label,'$');
  assert.equal(parse('scalar.json','"quoted } {"').parts[0].text,'quoted } {');
  assert.equal({}.constructor,Object);
  for(const bad of ['{"x": ', '{"x":1} {"x":2}', '{"eyes":"grey","eyes":"blue"}']){
    assert.throws(()=>parse('broken.json',bad),fails('writing.json'));
  }
});

test('limits reject the whole file and damaged persisted selections cannot address extra fields',()=>{
  assert.throws(()=>parse('wrong.png','text'),fails('writing.fileType'));
  assert.throws(()=>parse('source.txt',' \r\n '),fails('writing.empty'));
  assert.throws(()=>parse('source.json','[]'),fails('writing.empty'));
  assert.throws(()=>core.parse('too-big.txt',new Uint8Array(core.limits.bytes+1)),fails('writing.limit'));
  assert.throws(()=>parse('many.json',Array.from({length:core.limits.parts+1},()=>1)),fails('writing.limit'));
  assert.throws(()=>parse('deep.json','['.repeat(80)+'"x"'+']'.repeat(80)),fails('writing.limit'));
  const doc=plain(parse('two.json',{a:'A',b:'B'}));doc.id=0;doc.edition='test edition';assert.ok(core.valid(doc));
  for(const mutate of [d=>{d.name='../private.txt';},d=>{d.parts.push({...d.parts[0]});},d=>{d.parts[0].key='json:not a path';},
    d=>{d.parts[1].key='txt:[null,1]';},d=>{d.parts[0].text=null;},d=>{d.encoding='other';}]){
    const damaged=structuredClone(doc);mutate(damaged);assert.equal(core.valid(damaged),false);
    assert.deepEqual(plain(core.select(damaged,[doc.parts[0].key])),[]);
  }
});

const femaleCN={姓名:'林晓',角色:'女主',外貌:{眼睛:'青灰色虹膜',发型:'齐肩微卷',衣着:'酒红色大衣'},与男主的关系:'她曾接过一封信。'};
const maleCN={姓名:'陈午',角色:'男主',外貌:{眼睛:'褐色虹膜',发型:'短寸'},与女主的关系:'童年时两人一起撑过渡船。'};
const chinese='写女主角色卡。外貌沿用她档案里的眼睛和发型，衣着自由发挥。男主只参考他和女主的关系。开场写两人在渡口重逢。';
test('one mixed cast JSON or three independent references select the same character facts in Chinese',()=>{
  const combine=parse('人物.json',{人物:[femaleCN,maleCN]});
  assert.deepEqual(recommended(combine,chinese),['青灰色虹膜','齐肩微卷','童年时两人一起撑过渡船。']);
  assert.deepEqual(recommended(parse('女主外貌.txt','【女主】\n外貌：\n眼睛：青灰色虹膜\n发型：齐肩微卷\n衣着：酒红色大衣'),chinese),
    ['眼睛：青灰色虹膜','发型：齐肩微卷']);
  assert.deepEqual(recommended(parse('男主人物档案.json',maleCN),chinese),['童年时两人一起撑过渡船。']);
  assert.deepEqual(recommended(parse('港城设定.txt','【港城】\n渡口：黄昏停航。\n诊所：天亮开门。'),chinese),['渡口：黄昏停航。']);
  assert.deepEqual(recommended(combine,'只用林晓的眼睛，陈午只参考与女主的关系'),['青灰色虹膜','童年时两人一起撑过渡船。']);
  assert.deepEqual(recommended(combine,'用女主的眼睛和发型以及男主与女主的关系'),['青灰色虹膜','齐肩微卷','童年时两人一起撑过渡船。']);
  assert.deepEqual(recommended(combine,'用女主的眼睛不要她的发型'),['青灰色虹膜']);
  assert.deepEqual(recommended(parse('陈午.json',maleCN),'只用林晓的眼睛，男主只参考与女主的关系'),['童年时两人一起撑过渡船。']);
});

test('English subject changes, exclusions and source locations survive a JSON round trip',()=>{
  const doc=parse('cast.json',{cast:[
    {name:'Mira',role:'Female lead',appearance:{eyes:'grey',hair:'wavy',outfit:'canvas jacket'},relationship:'A letter from her brother.'},
    {name:'Silas',role:'Male lead',appearance:{eyes:'hazel',hair:'shaved'},relationship:'He knows Mira from school.'},
  ]});
  const q="Write the heroine's card. Use her eyes and hair, invent the outfit. For the male lead take only his relationship with her.";
  assert.deepEqual(recommended(plain(doc),q),['grey','wavy','He knows Mira from school.']);
  assert.deepEqual(recommended(doc,"Use Mira's eyes, but not her hair. Silas's relationship only."),['grey','He knows Mira from school.']);
  assert.deepEqual(recommended(doc,"Use the heroine's eyes and hair and the hero's relationship to her."),['grey','wavy','He knows Mira from school.']);
  assert.deepEqual(recommended(doc,"Use the heroine's appearance, except her eyes."),['wavy','canvas jacket']);
  assert.deepEqual(recommended(doc,'Write a mysterious card.'),[]);
  assert.deepEqual(recommended(doc,'  '),[]);
  assert.deepEqual(recommended(doc,'女主眼睛不要参考，男主只参考关系'),['He knows Mira from school.']);
});

test('role hints identify only explicitly requested, unambiguous owners using two fixed public values',()=>{
  const doc=parse('people.json',{cast:[maleCN,femaleCN]});
  const eye=doc.parts.find(p=>p.text==='青灰色虹膜'),other=doc.parts.find(p=>p.text==='褐色虹膜');
  const relationship=doc.parts.find(p=>p.text==='童年时两人一起撑过渡船。');
  const keys=[eye.key,relationship.key];
  assert.deepEqual(plain([...core.roleHints(doc,keys,chinese)]),[[relationship.key,'male_lead'],[eye.key,'female_lead']]);
  assert.deepEqual(plain([...core.roleHints(doc,keys,'Only use the heroine.')]),[[eye.key,'female_lead']]);
  assert.deepEqual(plain([...core.roleHints(doc,[eye.key,other.key],'Use 林晓的眼睛。')]),[[eye.key,'female_lead']]);
  assert.deepEqual([...core.roleHints(doc,keys,'写一个港口场景。')],[]);
  assert.deepEqual([...core.roleHints(doc,keys,'不要女主外貌。')],[]);
  assert.deepEqual([...core.roleHints(doc,['unknown'],'Use the heroine.')],[]);
  const both=parse('女主和男主.txt','两人一起吃晚餐。');
  assert.equal(core.roleHints(both,[both.parts[0].key],chinese).size,0);
  const friend=parse('people.json',[{role:"the hero's sister",eyes:'grey'}]);
  assert.equal(core.roleHints(friend,[friend.parts.at(-1).key],'Use the hero.').size,0);
  const duplicated=parse('cast.json',[{name:'Sam',role:'hero',eyes:'hazel'},{name:'Sam',role:'heroine',eyes:'grey'}]);
  assert.equal(core.roleHints(duplicated,duplicated.parts.map(p=>p.key),"Use Sam's eyes.").size,0);
});

test('asking for a whole named source cannot select every other file',()=>{
  const a=parse('港城设定.txt','渡口：日落停航。\n城门：守卫黎明换班。');
  const b=parse('女主外貌.txt','眼睛：灰色。\n发型：短发。');
  const query='采用《港城设定.txt》全文。';
  assert.deepEqual(recommended(a,query),['渡口：日落停航。','城门：守卫黎明换班。']);
  assert.deepEqual(recommended(b,query),[]);
  assert.deepEqual(recommended(b,'写女主。用她的外貌，但忽略《女主外貌.txt》。'),[]);
  assert.deepEqual(recommended(parse('Notes.txt','Unselected.'),'Use the entire "Harbor Notes.txt".'),[]);
  assert.deepEqual(recommended(parse('Harbor Notes.txt','Selected.'),'Use the entire "Harbor Notes.txt".'),['Selected.']);
  assert.deepEqual(recommended(a,'请使用港城设定.txt全文。'),['渡口：日落停航。','城门：守卫黎明换班。']);
});

test('opting into a new JSON edition relocates unique role-bound fields after a cast reorder',()=>{
  const first=parse('cast.json',{cast:[femaleCN,maleCN]});
  const keys=core.recommend(first,chinese),hints=core.roleHints(first,keys,chinese);
  const frozen=plain(core.select(first,keys)).map(p=>({...p,subject:hints.get(p.key)}));
  const original=structuredClone(frozen);
  const next=parse('cast.json',{cast:[{...maleCN,与女主的关系:'重新相遇后成为同事。'},
    {...femaleCN,外貌:{眼睛:'墨蓝色虹膜',发型:'长卷发',衣着:'酒红色大衣'}}]});
  const selected=core.select(next,core.reselect(next,frozen,chinese));
  assert.deepEqual(plain(selected.map(p=>p.text)),['重新相遇后成为同事。','墨蓝色虹膜','长卷发']);
  assert.ok(selected[0].label.includes('[0]'));assert.ok(selected[1].label.includes('[1]'));
  assert.deepEqual(frozen,original);
  assert.deepEqual(plain(core.reselect(next,frozen.map(({subject,...p})=>p),chinese)),[]);
  // A current brief cannot assign a changed, unattributed old ordinal to someone new.
  assert.deepEqual(plain(core.reselect(next,frozen.map(({subject,...p})=>p),'Only use male and female leads')),[]);
  const mistaken=parse('cast.json',{cast:[{...femaleCN,角色:'男主',外貌:{眼睛:'青灰色虹膜'}}]});
  assert.deepEqual(plain(core.reselect(mistaken,[frozen[0]],'女主')),[]);
  assert.equal(core.reselect(parse('other.json',{nested:{field:'new text'}}),
    parse('other.json',{nested:{field:'old text'}}).parts,'').length,1);
});

test('unattributed or nested array items and natural paragraphs follow unique original text rather than an old index',()=>{
  const rows=parse('ferries.json',[{route:'Fox'}, {route:'Owl'}]),frozen=core.select(rows,[rows.parts[0].key]);
  const reordered=parse('ferries.json',[{route:'Unknown'}, {route:'Owl'},{route:'Fox'}]);
  assert.equal(core.select(reordered,core.reselect(reordered,frozen,''))[0].label,'[2] → route');
  assert.deepEqual(plain(core.reselect(parse('ferries.json',[{route:'Changed'}]),frozen,'')),[]);
  assert.deepEqual(plain(core.reselect(parse('ferries.json',[{route:'Fox'},{route:'Fox'}]),frozen,'')),[]);
  const nested=parse('cast.json',[{role:'heroine',openings:['First.','Second.']}]);
  const prior=nested.parts.filter(p=>p.text==='Second.').map(p=>({...p,subject:'female_lead'}));
  assert.deepEqual(plain(core.reselect(parse('cast.json',[{role:'heroine',openings:['Replacement.']}]),prior,'heroine')),[]);

  const txt=parse('port.txt','# Port\nBell rang.\n\nRain fell.\n\nEyes: grey.');
  const revised=parse('port.txt','# Port\nMist rose.\n\nRain fell.\n\nBell rang.\n\nEyes: blue.');
  assert.deepEqual(plain(core.select(revised,core.reselect(revised,txt.parts,''))).map(p=>p.text),['Rain fell.','Bell rang.','Eyes: blue.']);
  const doubles=parse('twins.txt','# Family\nEyes: hazel.\nEyes: brown.');
  assert.deepEqual(plain(core.reselect(parse('twins.txt','# Family\nEyes: blue.'),[doubles.parts[0]],'')),[]);
  assert.deepEqual(plain(core.reselect(parse('port.txt','# Port\nBell rang.\n\nBell rang.'),[txt.parts[0]],'')),[]);
});

test('appearance excludes a named field in Chinese, and a shared field reaches both Chinese and English leads',()=>{
  const doc=parse('cast.json',{女主:{眼睛:'grey',发型:'short',衣着:'white'},男主:{眼睛:'amber',发型:'long',衣着:'blue'}});
  for(const prompt of ['女主外貌参考档案，衣着除外。','女主外貌参考档案，除了衣着。','女主外貌参考档案（衣着除外）。'])
    assert.deepEqual(recommended(doc,prompt),['grey','short'],prompt);
  for(const prompt of ['女主和男主都只参考瞳色。','男主与女主的瞳色。','男女主的眼睛。',"Use only the eye colors of the heroine and the hero.",
    "Use the heroine and hero's eyes.",'Use the eyes of both the female lead and the male lead.']){
    assert.deepEqual(recommended(doc,prompt),['grey','amber'],prompt);
    const keys=core.recommend(doc,prompt),role=core.roleHints(doc,keys,prompt);
    assert.deepEqual(keys.map(k=>role.get(k)).join('|'),'female_lead|male_lead',prompt);
  }
  for(const prompt of ['女主和男主的外貌，衣着除外。','Use the appearance of the female lead and the male lead, except clothing.']){
    assert.deepEqual(recommended(doc,prompt),['grey','short','amber','long'],prompt);
  }
  assert.deepEqual(recommended(doc,'用男主的眼睛和女主的发型。'),['short','amber']);
  assert.deepEqual(recommended(doc,'用女主的外貌，男主的眼睛除外。'),['grey','short','white']);
  assert.deepEqual(recommended(doc,'Use the heroine’s eyes and the hero’s hair.'),['grey','long']);
  const relation=parse('cast.json',{女主:{关系:'her perspective'},男主:{与女主的关系:'his perspective'}});
  assert.deepEqual(recommended(relation,'男主只参考他和女主的关系。'),['his perspective']);
});

test('backup merge keeps a writing reference edition indivisible, including colliding edition identifiers',()=>{
  const env=vm.createContext({structuredClone,TextDecoder,TextEncoder});
  for(const module of ['writing-references','store','backup-review'])
    vm.runInContext(readFileSync(new URL('../js/'+module+'.js',import.meta.url),'utf8'),env);
  const {TAStore:store,TABackupReview:merger}=env;
  const ref=(name,body,edition)=>({id:0,edition,...plain(parse(name,{eyes:body}))});
  const current=store.emptyLibrary();current.writingReferences=[{...ref('original.json','Indigo.','shared'),localOnly:'local edition metadata'}];
  for(const edition of ['new-edition','shared']){
    const other={...ref('incoming.json','Emerald.',edition),id:'0',backupOnly:'backup edition metadata'};
    const incoming={writingReferences:[other]};
    const preview=merger.plan(current,incoming);
    assert.equal(preview.conflicts.length,1);
    const [conflict]=preview.conflicts;
    assert.equal(conflict.path.length,2);
    assert.equal(conflict.owner.collection,'writingReferences');
    const keep=merger.apply(preview,new Map());
    assert.deepEqual(plain(keep.writingReferences),plain(current.writingReferences));
    const picked=merger.apply(preview,new Map([[conflict.key,'backup']]),structuredClone(current));
    const row=picked.writingReferences[0];
    assert.equal(row.id,0);assert.equal(row.parts[0].text,'Emerald.');assert.equal(row.name,other.name);
    assert.equal(row.backupOnly,other.backupOnly);assert.equal(Object.hasOwn(row,'localOnly'),false);
    if(edition==='shared')assert.notEqual(row.edition,current.writingReferences[0].edition);else assert.equal(row.edition,edition);
    assert.equal(merger.plan(picked,incoming).conflicts.length,0,'the identical backup can be imported again');
    const changed=structuredClone(current);changed.writingReferences[0].parts[0].text='A manual change.';
    assert.throws(()=>merger.apply(preview,new Map([[conflict.key,'backup']]),changed));
    const copies=new Map(),split=merger.apply(preview,new Map([[conflict.key,'copy']]),current,copies).writingReferences;
    assert.deepEqual(plain(split[0]),plain(current.writingReferences[0]));assert.equal(split[1].parts[0].text,'Emerald.');
    assert.notEqual(split[1].id,0);assert.equal(split[1].id,copies.get('writingReferences').get('0'));
    assert.equal(Object.hasOwn(split[1],'localOnly'),false);
    const direct=store.merge(current,incoming).writingReferences[0];
    assert.equal(Object.hasOwn(direct,'localOnly'),false);assert.notEqual(direct.edition,'shared');
  }
  assert.deepEqual(plain(merger.apply(merger.plan(current,{characters:[]}),new Map()).writingReferences),plain(current.writingReferences));
});
