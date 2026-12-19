import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const plain=value=>JSON.parse(JSON.stringify(value));
const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
const app=vm.createContext({structuredClone,crypto:webcrypto,TextEncoder,TextDecoder,URL,Date,Blob,
  localStorage:{getItem:()=>JSON.stringify({lang:'zh'}),setItem(){}},
  document:{documentElement:{style:{setProperty(){}},dataset:{}},querySelectorAll:()=>[]}});
for(const name of ['i18n','prompt-presets','formats','writing-references','store']){
  vm.runInContext(read('js/'+name+'.js'),app,{filename:name+'.js'});
}
const {TAAuthoringPresets:api,TAStore:store,TAI18n:i18n}=app;
const source='  林微在雾港。\r\n  $&、{{char}} 和 {{user}}。 \r\n';
const row=(id=0)=>({...api.fresh(),id,name:'雾港',content:source,sourceNames:[],category:'style_guide',
  targetKind:'character_field',targetField:'system_prompt'});
const inspect=value=>api.inspectImport(JSON.stringify(value),'雾港.json',[]);
function fixture(existing=[]){
  const commits=[];
  app.TAUI={state:{lib:{...store.emptyLibrary(),authoringPresets:existing}},t:i18n.t};
  app.TAHistory={async commitWorks(next,works){commits.push(works);app.TAUI.state.lib=next;}};
  return {commits,rows:()=>app.TAUI.state.lib.authoringPresets};
}

test('preset diagnostics identify the actual field without writing or weakening legacy reads',async()=>{
  const {commits}=fixture();
  assert.equal(api.diagnosePreset(row()),'');
  for(const [change,problem] of [
    [{name:' \t'},/名称/],[{content:' '},/正文/],[{category:'bad'},/分类/],
    [{targetKind:'bad'},/默认写入位置/],[{targetField:'avatarAssetId'},/角色卡栏位/],
    [{sourceNames:['苏岚','']},/空项/],[{sourceNames:['苏岚','苏岚']},/重复/],
    [{notes:0},/备注/],[{id:'constructor'},/编号/],[{updatedAt:'yesterday'},/时间/],
  ]){
    const bad={...row(),...change};
    assert.match(api.diagnosePreset(bad),problem);
    await assert.rejects(api.save(bad),problem);
    assert.throws(()=>api.readPackage({...api.exportPackage(row()),presets:[row(1),bad]}),
      error=>error.code==='preset.invalid' && error.message.includes('第 2 条') && problem.test(error.message));
  }
  const old={...row(),sourceNames:['苏岚',' 苏岚']};
  assert.ok(store.verify({authoringPresets:[old]}));
  await assert.rejects(api.save(old),/重复/);
  await assert.rejects(api.adapt(row(),{mode:'unknown'}),/改配/);
  await assert.rejects(api.adapt(row(),{replacements:[{from:'林微',to:'雾'.repeat(257)}]}),/姓名替换表/);
  await assert.rejects(api.apply(row(),{adaptedContent:'雾'.repeat(api.limits.content+1)},{}),/正文过长/);
  const unnamed=api.fromEntry({id:0,comment:'潮汐',content:source,position:'outlet'});
  assert.ok(api.valid(api.readPackage(api.exportPackage(unnamed))[0]));
  assert.match(api.diagnosePreset(unnamed),/出口名/);
  await assert.rejects(api.save(unnamed),{code:'preset.outlet'});
  unnamed.entryMeta.depth=-1;
  await assert.rejects(api.save(unnamed),/世界书触发设置/);
  assert.equal(commits.length,0);
});

test('saveBatch validates all rows and IDs before one ordered, reversible commit',async()=>{
  const original=row('8'),{commits,rows}=fixture([original]);
  const unnamed=api.fromEntry({id:0,comment:'潮汐',content:source,position:'outlet'});
  for(const [input,code] of [
    [[], 'empty'],[[row(),{...row(1),content:' '}],'invalid'],[[row(),unnamed],'outlet'],
    [[row(),row('0')],'stale'],[[row(),row(8)],'stale'],[[row(),api.builtins()[0]],'invalid'],
  ])await assert.rejects(api.saveBatch(input),{code:'preset.'+code});
  assert.equal(commits.length,0);assert.deepEqual(rows(),[original]);
  const a=row(),b=row('2'),receipt=await api.saveBatch([a,b]);
  assert.equal(commits.length,1);assert.equal(commits[0].length,0);
  assert.deepEqual(plain(rows()),[a,b,original]);
  a.content='已修改';b.sourceNames.push('苏岚');
  assert.equal(rows()[0].content,source);assert.equal(rows()[1].sourceNames.length,0);
  await api.undo(receipt);assert.equal(commits.length,2);assert.deepEqual(plain(rows()),[original]);
  const next=await api.saveBatch([row()]);rows()[0].name='新标题';
  await assert.rejects(api.undo(next),{code:'preset.stale'});
  assert.equal(commits.length,3);assert.equal(rows()[0].name,'新标题');
});

test('inspection preserves native pack validation, zero collisions, legacy outlet repair and one-step undo',async()=>{
  const existing=row('0'),{commits,rows}=fixture([existing]);
  const unnamed=api.fromEntry({id:0,comment:'旧出口',content:source,position:'outlet'});
  const input=api.exportPackage([row(),row('0'),unnamed]);
  const {kind,...pack}=api.inspectImport('\uFEFF'+JSON.stringify(input),'雾港.JSON',rows());
  assert.equal(kind,'package');assert.equal(commits.length,0);
  assert.equal(new Set([...pack.presets,...rows()].map(item=>String(item.id))).size,4);
  const receipt=await api.importPackage(pack);
  assert.equal(commits.length,1);assert.deepEqual(plain(rows()),plain([...pack.presets,existing]));
  await api.undo(receipt);assert.deepEqual(plain(rows()),[existing]);
  assert.throws(()=>inspect({...input,version:2}),{code:'preset.version'});
  assert.throws(()=>inspect({...input,version:2,prompts:[{content:source}]}));
  assert.throws(()=>inspect({...input,presets:[{...row(),extra:true}]}),{code:'preset.invalid'});
});

test('prompt and block imports omit empty slots but retain authored main prompts, exact text and native order',()=>{
  const {commits}=fixture();
  const result=inspect({prompts:[
    {identifier:'main',name:'文风',marker:true,content:source},
    {identifier:0,name:'显示',content:'<span>原文</span>',enabled:false},
    {identifier:'chatHistory',name:'历史',marker:true,content:'{{chatHistory}}'},
    {identifier:'empty',name:'空段',content:' \n'},
  ],prompt_order:[{character_id:100001,order:[{identifier:'0'},{identifier:'main'}]}]});
  assert.equal(result.kind,'prompts');
  assert.deepEqual(plain(result.presets.map(item=>[item.name,item.content])),[['显示','<span>原文</span>'],['文风',source]]);
  for(const item of result.presets){
    assert.ok(api.valid(item));
    assert.deepEqual([item.category,item.targetKind,item.targetField],['style_guide','character_field','system_prompt']);
    assert.ok(!('entryMeta' in item));
  }
  const blocks=inspect({blocks:[{id:0,system_prompt:source},{system_prompt:true},{content:' \t'}]});
  assert.equal(blocks.presets[0].name,'0');assert.equal(blocks.presets[0].content,source);
  assert.equal(blocks.presets.length,1);assert.equal(commits.length,0);
  for(const key of ['prompts','blocks']){
    assert.throws(()=>inspect({[key]:[{content:{body:source}}]}),error=>
      error.message.includes('提示词预设') && error.message.includes(key+'[0].content'));
  }
});

test('world map and embedded array imports retain triggers, null flags, named outlets, zeroes and JSON-like text',async()=>{
  const {rows,commits}=fixture();
  const body='{"comment":"原文","content":"不要拆开"}';
  const native={uid:0,comment:'潮汐',content:body,key:['港口'],keysecondary:['封锁'],constant:false,
    disable:true,selective:true,selectiveLogic:2,caseSensitive:false,matchWholeWords:null,position:7,
    depth:0,order:0,outletName:'harbor',category:'story'};
  const embedded={id:'0',comment:'潮汐',content:body,keys:['港口'],secondary_keys:['封锁'],constant:false,
    enabled:false,selective:true,insertion_order:0,extensions:{position:7,depth:0,selectiveLogic:2,
      case_sensitive:false,match_whole_words:null,outlet_name:'harbor',realmweave_category:'story'}};
  for(const data of [{entries:{0:native,1:{content:'\t'}}},{entries:[native]},[native],
    {data:{entries:[embedded]}},{data:{character_book:{entries:[embedded]}}},{character_book:{entries:[embedded]}}]){
    const result=inspect(data);
    assert.equal(result.kind,'world');assert.equal(result.presets.length,1);
    const [preset]=result.presets;
    assert.equal(preset.targetKind,'world_entry');assert.equal(preset.content,body);
    assert.equal(preset.name,'潮汐');assert.ok(!('targetField' in preset));
    assert.deepEqual(plain(preset.entryMeta),{constant:false,enabled:false,selective:true,keys:['港口'],
      secondaryKeys:['封锁'],selectiveLogic:2,caseSensitive:false,matchWholeWords:null,position:'outlet',
      depth:0,order:0,outletName:'harbor',category:'story'});
  }
  assert.equal(commits.length,0);
  const candidates=inspect({entries:[native,{constant:true,comment:'日出',content:source}]}).presets;
  const receipt=await api.saveBatch(candidates.slice(1));
  assert.equal(rows().length,1);assert.equal(rows()[0].entryMeta.constant,true);
  await api.undo(receipt);assert.equal(rows().length,0);
  for(const change of [{selectiveLogic:4},{key:[{}]},{position:'invalid'}])
    assert.throws(()=>inspect({entries:[{...native,...change}]}),/世界书触发设置/);
});

test('plain text and Markdown become editable unsaved drafts with the exact file body',async()=>{
  const {commits,rows}=fixture();
  for(const filename of ['雾港.夜.txt','雾港.夜.MD']){
    const result=api.inspectImport(source,filename,rows());
    assert.equal(result.kind,'text');assert.equal(result.preset.name,'雾港.夜');
    assert.equal(result.preset.content,source);assert.equal(commits.length,0);
  }
  const draft=api.inspectImport('# 第一段\r\n \n'+source,'雾港.md').preset;
  await api.save(draft);assert.equal(rows()[0].content,'# 第一段\r\n \n'+source);
});

test('syntax, unsupported files, empty files and unsafe keys produce distinct failures before conversion',()=>{
  const {commits}=fixture();
  assert.throws(()=>api.inspectImport('{','雾港.json'),{code:'preset.json',message:/JSON 语法/});
  assert.throws(()=>inspect({unknown:true}),{code:'preset.format',message:/叙翎集.*SillyTavern.*世界书.*\.txt.*\.md/});
  assert.throws(()=>api.inspectImport('雾港','雾港.csv'),{code:'preset.format'});
  for(const document of [{entries:{}},{entries:[{content:'  '}]},{prompts:[{marker:true}]},{blocks:[]}]){
    assert.throws(()=>inspect(document),{code:'preset.empty'});
  }
  assert.throws(()=>api.inspectImport(' \n','雾港.md'),{code:'preset.empty'});
  for(const key of ['__proto__','constructor','prototype']){
    const poison={[key]:{polluted:true}};
    for(const file of [{...poison,prompts:[{content:source}]},{blocks:[{content:source,other:[poison]}]},
      {entries:{0:{content:source,extensions:poison}}},{entries:[{content:source}],ignored:{deep:poison}}]){
      assert.throws(()=>inspect(file),{code:'preset.unsafe'});
    }
    const pack=api.exportPackage(row());
    Object.defineProperty(pack.presets[0].sourceNames,key,{value:poison});
    assert.throws(()=>api.readPackage(pack),{code:'preset.invalid'});
  }
  assert.equal({}.polluted,undefined);assert.equal(vm.runInContext('({}).polluted',app),undefined);
  assert.equal(commits.length,0);
});

test('raw rows, companion books, UTF-8 bytes, per-body length and total batch bytes have independent limits',async()=>{
  const {commits}=fixture(),large=Array(api.limits.rows+1).fill({content:' '});
  for(const file of [{prompts:large},{blocks:large},{entries:large},{entries:{...large}},
    {data:{entries:large}},{character_book:{entries:large}},{entries:[{content:source}],originalData:{entries:large}}]){
    assert.throws(()=>inspect(file),{code:'preset.limit'});
  }
  assert.throws(()=>api.inspectImport('a'.repeat(api.limits.content+1),'雾港.txt'),{code:'preset.limit'});
  assert.throws(()=>api.inspectImport('雾'.repeat(Math.floor(api.limits.bytes/3)+1),'雾港.json'),{code:'preset.limit'});
  const content='雾'.repeat(api.limits.content),batch=Array.from({length:6},(_,i)=>({...row(i),content}));
  await assert.rejects(api.saveBatch(batch),{code:'preset.limit'});
  assert.throws(()=>api.readPackage({...api.exportPackage(row()),presets:batch}),{code:'preset.limit'});
  assert.equal(commits.length,0);
});

test('preset phrases and templates register six complete translations with identical placeholders',()=>{
  const languages=['zh','en','ja','ru','ko','th'];
  const tokens=str=>str.match(/\{\{[^{}]+\}\}|\{[A-Za-z_]\w*\}/g)?.sort() ?? [];
  let registrations=0;
  vm.runInNewContext(read('src/authoring/authoring-presets-phrases.js'),{TAI18n:{add(phrases,templates){
    registrations++;
    assert.ok(templates['preset.invalidRow'] && templates['preset.importSelection']);
    for(const [key,row] of Object.entries({...phrases,...templates})){
      assert.deepEqual(Object.keys(row).sort(),languages.slice().sort(),key);
      for(const lang of languages){
        assert.ok(row[lang]?.trim(),key+' '+lang);
        assert.deepEqual(tokens(row[lang]),tokens(row.zh),key+' '+lang);
      }
    }
  }}});
  assert.equal(registrations,1);
});
