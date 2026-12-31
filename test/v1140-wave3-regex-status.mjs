import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const env=vm.createContext({structuredClone,TextEncoder});
for(const name of ['formats','store','library-actions','entry-impact','text-analysis','authoring-preview','ai-tasks']){
  vm.runInContext(readFileSync(new URL('../js/'+name+'.js',import.meta.url),'utf8'),env,{filename:name});
}
const {TAStatusBuilder:builder,TAStatusPreview:preview,TAFormats:formats,NIJANAI:ai}=env;
const {regexTrial}=formats.createRegexEngine(key=>key);
const spec={title:'雾港',tagName:'harbor-log',theme:'minimal',fields:[
  {type:'text',label:'地点 (A+B)?',value:'北码头'},
  {type:'meter',label:'能量',value:35,max:100},
  {type:'badge',label:'天气',value:'晴'},
  {type:'note',label:'备注',value:''},
]};
const compiled=builder.compileStatusBar(spec);
const {greetingBlock,regexScript,sampleRendered}=compiled;
const ticks=String.fromCharCode(96).repeat(3);
function trial(text,output=compiled) {
  const script=output.regexScript;
  const result=regexTrial(script.findRegex,text,script.replaceString);
  assert.equal(result.ok,true,result.error);
  return result;
}

test('status scripts accept padded rows, blank lines, both colons and bare meter readings',()=>{
  assert.equal(builder.formatBlock(spec),greetingBlock);
  assert.equal(greetingBlock,'<harbor-log>\n地点 (A+B)?: 北码头\n能量 [0..100]: 35/100\n天气: 晴\n备注: \n</harbor-log>');
  assert.equal(compiled.promptRule.endsWith(greetingBlock),true);
  const exported=formats.regexToExport([{...regexScript,id:0}])[0];
  assert.deepEqual([exported.id,exported.runOnEdit,exported.markdownOnly,exported.promptOnly],[0,true,true,false]);
  const anchored=new RegExp('^'+builder.renderPattern(spec)+'$');
  const padded=['<harbor-log>','地点 (A+B)? \t：北码头','能量\t[0..100] \t：\t35/100','天气:晴','备注：   ','</harbor-log>']
    .join(' \t\r\n\t \r\n\r\n  \t');
  for(const sample of [greetingBlock,padded,padded.replace('35/100','35')]){
    assert.ok(anchored.test(sample));
    const result=trial('前文 \n  '+sample+' \t\n后文');
    assert.equal(result.matches.length,1);
    assert.equal(result.matches[0].index,'前文 \n  '.length);
    assert.equal(result.matches[0].text,sample);
    assert.equal(result.replaced,'前文 \n  '+sampleRendered+' \t\n后文');
  }
  for(const bad of ['能量：35','能量 [0..99]：35','能量 [0..100]：35/0']){
    assert.equal(trial(greetingBlock.replace('能量 [0..100]: 35/100',bad)).matches.length,0);
  }
});

test('only immediately adjacent pairs of standalone matching fences are consumed',()=>{
  const first=ticks+'xml\n'+greetingBlock+'\n'+ticks;
  const second='  ~~~ html \r\n\t'+greetingBlock.replaceAll('\n','\r\n')+' \t\r\n  ~~~  ';
  const text='港口\n'+first+'\n天气\n'+second+'\n返航';
  const result=trial(text);
  assert.deepEqual(Array.from(result.matches,m=>m.text),[first,second]);
  assert.equal(result.replaced,'港口\n'+sampleRendered+'\n天气\n'+sampleRendered+'\n返航');
  assert.ok(new RegExp('^'+builder.renderPattern(spec)+'$').test(first));
  for(const [before,after] of [
    [ticks+'\n',''],['','\n'+ticks],[ticks+'\n','\n~~~'],['前文 '+ticks+'\n','\n'+ticks],
    [ticks+'xml\n','\n'+ticks+' 后文'],[ticks+'\n\n','\n'+ticks],[ticks+'\n','\n\n'+ticks],
    [ticks+'\n前文\n','\n'+ticks],[ticks+'\n','\n后文\n'+ticks],
  ]){
    const single=trial(before+greetingBlock+after);
    assert.deepEqual(Array.from(single.matches,m=>m.text),[greetingBlock]);
    assert.equal(single.replaced,before+sampleRendered+after);
  }
  // The first closing fence cannot double as the next opening fence.
  assert.equal(trial(first+'\n'+greetingBlock+'\n'+ticks).replaced,sampleRendered+'\n'+sampleRendered+'\n'+ticks);
});

test('all 64 meter captures retain their indices in both native and Tavern replacements',()=>{
  const fields=Array.from({length:16},(_,i)=>({type:'meter',label:'项目 '+i,value:i+1,max:100}));
  const output=builder.compileStatusBar({...spec,fields});
  const block=output.greetingBlock.replaceAll(': ','：').replace('16/100','16');
  const fenced=ticks+'\n'+block+'\n'+ticks;
  const result=trial(fenced,output),groups=result.matches[0].groups;
  assert.equal(groups.length,64);
  assert.equal(groups[0].value,'1');
  assert.equal(groups[63].value,'16');
  assert.equal(result.replaced,output.sampleRendered);
  const script=output.regexScript;
  const tavern=regexTrial(script.findRegex,fenced,{playtest:true,replaceString:script.replaceString,trimStrings:[]});
  assert.equal(tavern.replaced,output.sampleRendered);
  assert.match(output.sampleRendered,/<progress value="16" max="100"/);
});

test('a tolerant match still keeps raw markup out of captures and authored text out of CSS and attributes',()=>{
  const hostile='<script>1</script><img onerror="x"> url(https://example.invalid/a) $1';
  const output=builder.compileStatusBar({...spec,title:hostile,accentColor:'url(https://example.invalid/a)',
    fields:[{type:'text',label:'提示',value:hostile}]});
  const fenced=ticks+'xml\n'+output.greetingBlock.replace('提示: ','提示 ：\t')+'\n'+ticks;
  const html=trial(fenced,output).replaced;
  assert.equal(html,output.sampleRendered);
  const safe=preview.sanitize(html);
  assert.match(safe,/&lt;script&gt;1&lt;\/script&gt;&lt;img onerror=&quot;x&quot;&gt; url\(https:\/\/example\.invalid\/a\) \$1/);
  assert.doesNotMatch(safe,/<(?:script|img)\b|<[^>]*\sonerror=/i);
  assert.doesNotMatch(safe.match(/<style>(.*?)<\/style>/s)[1],/url\s*\(|https?:/i);
  for(const value of ['<script>1</script>','<','>','<img onerror="x">']){
    assert.equal(trial(greetingBlock.replace('北码头',value)).matches.length,0);
  }
  assert.equal(trial(greetingBlock.replace('35/100','35" onclick="x')).matches.length,0);
});

test('long padding and incomplete blocks cannot multiply the number of whitespace splits',()=>{
  const spaces=' \t'.repeat(90000),bad=greetingBlock.replace('</harbor-log>','');
  const samples=[spaces+ticks+'xml\n'+bad,bad.repeat(2000),bad.replace('北码头',spaces),
    bad.replace('北码头','码头'+spaces),bad.replace('晴',spaces+'晴'+spaces),
    bad.replace('35/100',spaces+'35/100'),bad.replace('\n','\n \t'.repeat(50000))];
  // Apply a hard budget even if a future change reintroduces runaway backtracking.
  const matches=vm.runInNewContext('samples.some(text => pattern.test(text))',
    {samples,pattern:new RegExp(builder.renderPattern(spec))},{timeout:1500});
  assert.equal(matches,false);
});

function adopt(replaceString,options={}) {
  const lib=env.TAStore.emptyLibrary();
  lib.regexScripts.push({id:0,scriptName:'原稿'});
  const regex={id:'0',scriptName:'雾港抬头',findRegex:'/(雾港)/g',replaceString,...options};
  const plan=ai.proposal(lib,'create:regex',{regex});
  ai.commit(lib,plan);
  assert.equal(lib.regexScripts.length,2);
  const saved=lib.regexScripts[1];
  assert.equal(env.TAStore.sameId(saved.id,0),false);
  assert.equal(saved.replaceString,replaceString);
  return [saved.markdownOnly,saved.promptOnly,saved.runOnEdit];
}

test('AI adoption defaults display markup to Markdown and honors each explicit switch',()=>{
  for(const tag of ['style','div','SECTION','span','details','table','article','header','h2']){
    assert.deepEqual(adopt('<'+tag+' class="sample">$1</'+tag+'>'),[true,false,true]);
  }
  for(const text of ['','$1','<status>','<diversion>','<table-data>','&lt;div&gt;']){
    assert.deepEqual(adopt(text),[false,false,true]);
  }
  const html='<div>$1</div>';
  assert.deepEqual(adopt(html,{runOnEdit:false}),[true,false,false]);
  assert.deepEqual(adopt(html,{markdownOnly:false}),[false,false,true]);
  assert.deepEqual(adopt(html,{promptOnly:false}),[false,false,true]);
  assert.deepEqual(adopt(html,{promptOnly:true,runOnEdit:false}),[false,true,false]);
  assert.deepEqual(adopt('$1',{markdownOnly:true,runOnEdit:false}),[true,false,false]);
  for(const key of ['markdownOnly','promptOnly','runOnEdit'])assert.throws(()=>adopt(html,{[key]:'false'}));
});

test('regex creation instructs the model about display flags and flexible matching',()=>{
  const prompt=ai.prompt('create:regex',{});
  for(const text of ['regexExamples','markdownOnly: true','runOnEdit: true','HTML/CSS','中英文冒号','可选空白']){
    assert.ok(prompt.includes(text),text);
  }
  assert.ok(!ai.prompt('regex:revise',{}).includes('runOnEdit: true'));
});

test('the workshop registers both new labels in all six languages',()=>{
  const phrases={};
  vm.runInNewContext(readFileSync(new URL('../src/views/tools.js',import.meta.url),'utf8'),{
    root:{TAI18n:{add:rows=>Object.assign(phrases,rows)}},
  });
  const help=Object.keys(phrases).find(key=>key.includes('全局正则') && key.includes('局部正则'));
  assert.ok(help);
  for(const key of ['编辑消息时也运行',help]){
    assert.equal(phrases[key].zh,key);
    const rows=['zh','en','ja','ru','ko','th'].map(lang=>phrases[key][lang]);
    assert.equal(new Set(rows).size,6);
    for(const text of rows)assert.ok(text.trim() && !/[{}]/.test(text));
  }
});

function legacyScript(source){
  return {...builder.compileStatusBar(source).regexScript,findRegex:builder.legacyFindRegex(source),runOnEdit:false};
}

test('reconstructed scripts and the other three outputs reproduce the original pre-upgrade digest',()=>{
  const samples=[];
  for(const name of ['romance','rpg','mystery'])for(const theme of ['starlight','parchment','terminal','minimal']){
    const source={...builder.createPreset(name),theme};
    const {promptRule,greetingBlock,sampleRendered}=builder.compileStatusBar(source);
    samples.push([promptRule,legacyScript(source),greetingBlock,sampleRendered]);
  }
  assert.equal(createHash('sha256').update(JSON.stringify(samples)).digest('hex'),
    'da0ada04ea2ccd6cfed8e5e30559cfe7dd1dd32bfc7235dae4b390312ff1911a');
});

function previousEdition({global=true,embedded=true}={}){
  const {TAStore:store,TAStatusLiveEditor:editor}=env;
  const source=builder.createLivePreset('rpg'),old=legacyScript(source);
  const lib=store.emptyLibrary(),card={id:0,name:'林微',statusBar:{version:1,spec:source,scriptId:'0',written:{}},
    stMetadata:{extensions:{vendor:{keep:true},regex_scripts:embedded?[{...old,id:'0',extra:'local'}]:[]}}};
  lib.characters.push(card);
  if(global)lib.regexScripts.push({...old,id:0,extra:'global'});
  const state={lib},history=[],commits=[];
  env.TAUI={state,t:key=>key};
  env.TAHistory={list:async()=>history,commitWorks:async next=>{state.lib=next;commits.push(next);}};
  const save=()=>editor.save(lib,card,editor.load(lib,card),builder.compileStatusBar(card.statusBar.spec));
  const migrate=()=>{
    const next=builder.createLivePreset('romance'),output=builder.compileStatusBar(next);
    return editor.migrate(lib,card,{...output.regexScript,id:'next'},output,{spec:next,scriptId:'next'},key=>key);
  };
  return {state,card,save,migrate,history,commits,editor};
}

test('an intact old script upgrades in place with its IDs and extension data and can be undone',async()=>{
  for(const [global,embedded] of [[true,true],[true,false],[false,true]]){
    const {state,card,save,commits,editor}=previousEdition({global,embedded});
    const before=structuredClone(state.lib),{receipt}=await save();
    assert.equal(commits.length,1);
    const current=builder.compileStatusBar(card.statusBar.spec).regexScript;
    const attached=state.lib.characters[0].stMetadata.extensions;
    assert.deepEqual(structuredClone(attached.vendor),{keep:true});
    assert.deepEqual(structuredClone(attached.regex_scripts),embedded?[{...structuredClone(current),id:'0',extra:'local'}]:[]);
    assert.deepEqual(structuredClone(state.lib.regexScripts),global?[{...structuredClone(current),id:0,extra:'global'}]:[]);
    await editor.undo(state.lib,receipt);
    assert.deepEqual(structuredClone(state.lib),before);
  }
});

test('old scripts require an exact match on every generated field and shared ownership still blocks updates',async()=>{
  const changes={scriptName:'手写',findRegex:'/手写/g',replaceString:'手写',trimStrings:['x'],placement:[1],disabled:true,
    markdownOnly:false,promptOnly:true,runOnEdit:true,substituteRegex:1,minDepth:1,maxDepth:1};
  for(const embedded of [true,false])for(const [key,value] of Object.entries(changes)){
    const {state,card,save,migrate,commits}=previousEdition();
    const script=embedded?card.stMetadata.extensions.regex_scripts[0]:state.lib.regexScripts[0];
    script[key]=value;
    const before=structuredClone(state.lib);
    await assert.rejects(save(),/脚本/,key);
    if(!embedded && key==='disabled')assert.equal(migrate().retire,undefined,'leave a disabled global script intact');
    else assert.throws(migrate,{code:'status-migration'},key);
    assert.equal(commits.length,0);assert.deepEqual(structuredClone(state.lib),before);
  }
  const {state,save,migrate,commits}=previousEdition();
  const move=migrate();
  assert.equal(move.retire.id,0);
  assert.equal(move.embedded.stMetadata.extensions.regex_scripts[0].runOnEdit,true);
  state.lib.characters.push({id:1,name:'苏岚',statusBar:{version:1,scriptId:0}});
  const before=structuredClone(state.lib);
  await assert.rejects(save(),/脚本/);
  assert.throws(migrate,{code:'status-migration'});
  assert.equal(commits.length,0);assert.deepEqual(structuredClone(state.lib),before);
});

test('a partial prior update only accepts matching historical scripts from the same card and binding',async()=>{
  const {state,card,history,save,commits}=previousEdition();
  const prior=structuredClone(card);
  card.statusBar.spec=builder.createLivePreset('romance');
  history.push({value:{...prior,id:1}},{value:{...prior,statusBar:{...prior.statusBar,scriptId:1}}});
  await assert.rejects(save(),/脚本/);assert.equal(commits.length,0);
  history.push({value:prior});await save();
  const latest=builder.compileStatusBar(card.statusBar.spec).regexScript;
  assert.equal(state.lib.regexScripts[0].findRegex,latest.findRegex);
  assert.equal(state.lib.characters[0].stMetadata.extensions.regex_scripts[0].findRegex,latest.findRegex);
  assert.equal(commits.length,1);
});
