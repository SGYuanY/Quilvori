import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const env=vm.createContext({});
vm.runInContext(readFileSync(new URL('../js/text-analysis.js',import.meta.url),'utf8'),env);
vm.runInContext(readFileSync(new URL('../js/authoring-preview.js',import.meta.url),'utf8'),env);
vm.runInContext(readFileSync(new URL('../js/formats.js',import.meta.url),'utf8'),env);
const {TAStatusBuilder:builder,TAStatusLive:live,TAStatusAI:ai,TAStatusPreview:preview}=env;
const plain=value=>JSON.parse(JSON.stringify(value));
const codes=parsed=>Array.from(parsed.warnings,row=>row.code);
const specOf=(...fields)=>({...structuredClone(ai.example.status),tagName:'tide-log',fields});
const assistant=content=>({role:'assistant',content});
const meter=()=>({type:'meter',label:'Trust',value:0,min:-10,max:10,stepLimit:5,rule:'Keep a promise.',
  stages:[{min:-10,max:0,label:'Strangers',guidance:'Remain polite.'},{min:1,max:10,label:'Friends'}]});
const mood=()=>({type:'enum',label:'Mood',options:['Calm','Happy'],value:'Calm',rule:'React to the weather.'});
const spec=specOf(meter(),mood(),{type:'text',label:'Location',value:'Pier'});
const block=values=>live.renderStatusBlock(spec,values);

test('the twelve original presets and themes keep all four v1.11.1 outputs byte-for-byte',()=>{
  const samples=[];
  for(const name of ['romance','rpg','mystery'])for(const theme of ['starlight','parchment','terminal','minimal']){
    const source={...builder.createPreset(name),theme};
    const {promptRule,regexScript,greetingBlock,sampleRendered,rules,worldEntry}=builder.compileStatusBar(source);
    assert.equal(rules,'');assert.equal(worldEntry.content,promptRule);
    assert.equal(live.renderStatusBlock(source),greetingBlock);
    samples.push([promptRule,regexScript,greetingBlock,sampleRendered]);
  }
  // Recorded from 12a92cb before adding the dynamic fields.
  assert.equal(createHash('sha256').update(JSON.stringify(samples)).digest('hex'),
    '268a626aac4d301d6fde6d58419af4e4a7fab3879b0c80e7222a8d5eb7b79005');
});

test('dynamic presets build independent, AI-valid rules, badges and native constant entries',()=>{
  for(const name of ['romance','rpg']){
    const original=builder.createLivePreset(name),checked=ai.validate({status:original}).status;
    assert.deepEqual(plain(checked),plain(original));
    const compiled=builder.compileStatusBar(checked);
    const {worldEntry,rules,promptRule,greetingBlock}=compiled;
    const gauge=checked.fields.find(f=>f.stepLimit),state=checked.fields.find(f=>f.type==='enum');
    for(const fragment of [gauge.rule,'±'+gauge.stepLimit,state.rule,...state.options,
      ...gauge.stages.flatMap(stage=>['['+stage.min+'..'+stage.max+']',stage.label,stage.guidance])])
      assert.ok(rules.includes(fragment),fragment);
    assert.ok(promptRule.endsWith('\n'+rules+'\n'+greetingBlock));
    assert.match(compiled.sampleRendered,/class="qv-badge"/);
    assert.equal(worldEntry.content,rules);
    assert.equal(worldEntry.constant,true);assert.equal(worldEntry.enabled,true);
    assert.equal(worldEntry.position,'after_char');assert.equal(worldEntry.depth,4);
    assert.deepEqual(worldEntry,live.compileWorldEntry(checked));
    assert.equal(rules,live.compileRules(checked));
    assert.deepEqual(codes(live.parseStatusBlock(greetingBlock,checked)),[]);
    gauge.stages[0].label='changed';state.options.push('extra');
    assert.deepEqual(plain(builder.createLivePreset(name)),plain(original));
  }
  for(const key of ['enum','options','rule','stepLimit','stages','guidance'])assert.ok(ai.prompt().includes(key));
});

test('AI accepts exact length and precision boundaries, singleton stages and every rule-bearing type',()=>{
  const options=Array.from({length:24},(_,i)=>String(i).padStart(64,'x'));
  const stages=Array.from({length:8},(_,i)=>({min:i,max:i,label:'x'.repeat(48),guidance:'y'.repeat(160)}));
  const fields=[
    {...meter(),stepLimit:0.001,stages},
    {...meter(),label:'Signed',min:-1000000,max:1000000,stepLimit:2000000},
    {type:'meter',label:'Ratio',value:0.1,min:0.1,max:0.3,stepLimit:0.2},
    {...mood(),value:options[0],options},
    ...['text','badge','fold','note'].map(type=>({type,label:type,value:'',rule:'z'.repeat(240)})),
  ];
  assert.deepEqual(plain(ai.validate({status:specOf(...fields)}).status.fields),fields);
});

test('manual cards allow legacy literal display text and omitted styles, while both paths reject invalid metadata',()=>{
  const source=plain(builder.createPreset('romance'));
  source.title='<log>';source.fields[0].label='<time>';source.fields[0].value='<b>dawn</b>';
  source.fields[1].value=0;
  source.fields.push(meter(),mood());
  const saved=ai.validateManual(source);
  assert.deepEqual(plain(saved),source);
  assert.throws(()=>ai.validate({status:source}),/status\.title/);
  const rendered=builder.compileStatusBar(saved).sampleRendered;
  assert.doesNotMatch(rendered,/<log>|<time>|<b>dawn/);
  saved.fields.at(-1).options.push('new');
  assert.equal(source.fields.at(-1).options.length,2);
  for(const field of [{...mood(),rule:'<b>unsafe</b>'},{...meter(),stepLimit:-1},{...mood(),options:['Calm','<em>']}])
    assert.throws(()=>ai.validateManual({...source,fields:[field]}),/status\.fields/);
  for(const change of [{motion:'spin'},{layout:null},{ornament:''},{accentColor:undefined},{unknown:1}]){
    assert.throws(()=>ai.validateManual({...source,...change}),/status\./);
  }
});

test('AI rejects illegal options, invalid intervals, numeric overflows and wrong-kind metadata',()=>{
  const reject=field=>assert.throws(()=>ai.validate({status:specOf(field)}),/status\.fields/);
  for(const type of ['text','badge','note','fold','enum'])for(const key of ['min','max','stepLimit','stages']){
    reject({...(type==='enum'?mood():{type,label:'X',value:'Y'}),[key]:key==='stages'?meter().stages:0});
  }
  for(const type of ['text','badge','note','fold','meter'])reject({...meter(),type,options:['Calm']});
  for(const options of [undefined,null,'Calm',[],['Calm','Calm'],['Calm',' Calm '],['Calm',' '],['Calm',3],
    ['Calm','x'.repeat(65)],['Calm','<b>tag</b>'],['Calm','A\nB'],Array.from({length:25},(_,i)=>i?'x'+i:'Calm')])
    reject({...mood(),options});
  for(const value of [1,'Unknown','calm',null])reject({...mood(),value});
  for(const stepLimit of [0,-1,21,0.0001,NaN,Infinity,'1',null,undefined])reject({...meter(),stepLimit});
  const s={min:0,max:1,label:'Low'};
  for(const stages of [[],null,{},[null],Array.from({length:9},(_,i)=>({...s,min:i,max:i})),
    [s,{...s,min:1,max:2}],[s,{...s,min:-8,max:-7}],...[
      {min:-11},{max:11},{min:2},{min:'0'},{max:Infinity},{min:0.0001},{label:' '},{label:'x'.repeat(49)},
      {label:'A\u0000B'},{label:'<em>A</em>'},{guidance:0},{guidance:'x'.repeat(161)},{guidance:'bad\u2028line'},
      {guidance:'<script>x</script>'},{unexpected:1},
    ].map(change=>[{...s,...change}])])reject({...meter(),stages});
  for(const rule of [false,null,'x'.repeat(241),'a\rb','\u0085','<script>x</script>','\ud800'])reject({...mood(),rule});
});

test('user-supplied text is inert across the rules, sample, regex engine and replacement path',()=>{
  const hostile='<img src=x onerror=1> {{char}} ` $1 $& .+? [*] &lt; "';
  const unsafe=specOf({...mood(),label:'Mood: $1 {{match}} [.*]',value:hostile,options:[hostile,'A&B'],rule:hostile},
    {...meter(),stages:[{min:0,max:1,label:'<style>x</style>',guidance:hostile}]});
  unsafe.title=hostile;
  const output=builder.compileStatusBar(unsafe);
  const {greetingBlock,worldEntry,regexScript:r,sampleRendered,rules}=output;
  for(const text of [greetingBlock,worldEntry.comment,worldEntry.content,sampleRendered,rules])
    assert.doesNotMatch(text,/<img\b|<style>x|{{(?:char|match)}}|`/);
  assert.match(rules,/&lt;img/);assert.match(rules,/&#123;&#123;char&#125;&#125;/);
  const trial=env.TAFormats.createRegexEngine(k=>k).regexTrial(r.findRegex,greetingBlock,r.replaceString);
  assert.equal(trial.matches.length,1);assert.equal(trial.replaced,sampleRendered);
  assert.doesNotMatch(preview.sanitize(trial.replaced),/<img\b|<[^>]+ onerror=/i);
  const parsed=live.parseStatusBlock(greetingBlock,unsafe);
  assert.equal(parsed.values[unsafe.fields[0].label],hostile);
  assert.equal(live.renderStatusBlock(unsafe,parsed.values),greetingBlock);
  assert.deepEqual(codes(parsed),[]);
});

test('timeline starts at the greeting, skips non-assistant messages and reports stage, enum and text transitions',()=>{
  const next=block({Trust:7,Mood:'Happy',Location:'Dock'}),last=block({Trust:2,Mood:'Happy',Location:'Dock'});
  const messages=[{...assistant(block()),greeting:true},{role:'user',content:block({Trust:10})},
    assistant(next),{role:'system',content:'system'},assistant(last),assistant(last)];
  const before=structuredClone(messages),timeline=live.analyzeTimeline(messages,spec);
  assert.deepEqual(plain(timeline.map(t=>[t.index,t.turn])),[[0,0],[2,1],[4,2],[5,3]]);
  assert.deepEqual(codes(timeline[0]),[]);assert.equal(timeline[0].stages.Trust.label,'Strangers');
  assert.equal(timeline[1].stages.Trust.label,'Friends');
  assert.deepEqual(plain(timeline[1].changes),[
    {label:'Trust',key:'Trust',from:0,to:7,delta:7,stageFrom:'Strangers',stageTo:'Friends'},
    {label:'Mood',key:'Mood',from:'Calm',to:'Happy'},{label:'Location',key:'Location',from:'Pier',to:'Dock'},
  ]);
  assert.deepEqual(codes(timeline[1]),['step_exceeded']);assert.equal(timeline[1].warnings[0].label,'Trust');
  assert.deepEqual(codes(timeline[2]),[]);assert.equal(timeline[2].changes[0].delta,-5);
  assert.deepEqual(plain(timeline[3].warnings),[{code:'no_change',level:'info'}]);
  assert.deepEqual(messages,before);
});

test('missing, broken, malformed and out-of-range readings are distinct and never become false no-change events',()=>{
  for(const [text,code] of [['Prose only','missing_block'],['<tide-log>\nTrust: 1','unclosed_block'],
    ['</tide-log>','unclosed_block'],[block().replace('Mood: Calm\n',''),'missing_field'],
    [block().replace('0/10','oops'),'invalid_number'],[block().replace('0/10','11/10'),'out_of_range'],
    [block().replace('Calm','Quiet'),'invalid_enum']]){
    const [first,second]=live.analyzeTimeline([assistant(text),assistant(text)],spec);
    assert.deepEqual(codes(first),[code]);assert.deepEqual(codes(second),[code]);
  }
  for(const value of ['','NaN','Infinity','2e1','-','1/0.1/3','0x2','2.1234','1/xx','1/-10'])
    assert.deepEqual(codes(live.parseStatusBlock(block().replace('0/10',value),spec)),['invalid_number']);
  const next=block().replace('0/10','-12/10').replace('Calm','Quiet');
  const [,{warnings,values}]=live.analyzeTimeline([assistant(block()),assistant(next)],spec);
  assert.deepEqual(Array.from(warnings,w=>w.code),['out_of_range','invalid_enum','step_exceeded']);
  assert.equal(values.Trust,-12);assert.equal(values.Mood,'Quiet');
  const afterGap=live.analyzeTimeline([assistant(block()),assistant('missing'),assistant(block({Trust:10}))],spec);
  assert.deepEqual(codes(afterGap[2]),[]);
});

test('closed stage ranges, negative ceilings and decimal step arithmetic preserve zero',()=>{
  const f=meter();
  for(const value of [-10,0,'0'])assert.equal(live.resolveStage(f,value),f.stages[0]);
  for(const value of [1,10])assert.equal(live.resolveStage(f,value),f.stages[1]);
  for(const value of [false,'',null,'bad',NaN,Infinity,-11,0.5,11])assert.equal(live.resolveStage(f,value),null);
  assert.equal(live.resolveStage(mood(),0),null);
  const signed=specOf({...meter(),max:0,stepLimit:0.1});
  const texts=[-0.3,-0.2,-0.1,0].map(Trust=>assistant(live.renderStatusBlock(signed,{Trust})));
  assert.match(texts.at(-1).content,/Trust \[-10\.\.0\]: 0\/0/);
  const timeline=live.analyzeTimeline(texts,signed);
  assert.deepEqual(plain(timeline.flatMap(t=>t.warnings)),[]);
  assert.deepEqual(plain(timeline.flatMap(t=>t.changes.map(change=>change.delta))),[0.1,0.1,0.1]);
  const debt=specOf({...meter(),max:-1,value:-2});
  assert.equal(live.parseStatusBlock(live.renderStatusBlock(debt),debt).values.Trust,-2);
  const precise=specOf({type:'meter',label:'Count',value:999999.5,min:999999.25,max:999999.5,stepLimit:0.25});
  const source=builder.compileStatusBar(precise).greetingBlock;
  assert.match(source,/Count \[999999\.25\.\.999999\.5\]: 999999\.5\/999999\.5/);
  assert.deepEqual(codes(live.parseStatusBlock(source,precise)),[]);
});

test('Markdown examples are inert; CRLF, NUL, earlier blocks and trailing prose remain byte-identical',()=>{
  const fake=block({Trust:9}),real=block({Trust:4}),written=block({Trust:0,Mood:'Happy'});
  const code='`'+fake+'`\n```md\n'+fake+'\n```\n~~~\n'+fake+'\n~~~';
  assert.deepEqual(codes(live.parseStatusBlock(code,spec)),['missing_block']);
  assert.equal(live.inferSpecFromText(code),null);
  const head=('🪶\u0000\n'+fake+'\n'+code+'\nBefore\n').replaceAll('\n','\r\n');
  const tail=('\nAfter\n'+code+'\n  ').replaceAll('\n','\r\n');
  const text=head+real.replaceAll('\n','\r\n')+tail;
  const parsed=live.parseStatusBlock(text,spec);
  assert.deepEqual(codes(parsed),['multiple_blocks']);assert.equal(parsed.count,2);assert.equal(parsed.values.Trust,4);
  assert.equal(live.applyStatusOverride(text,spec,{Trust:0,Mood:'Happy'}),head+written+tail);
});

test('overrides append rather than crossing code or consuming an unfinished message',()=>{
  const replacement=block({Trust:7});
  assert.equal(live.applyStatusOverride('',spec,{Trust:7}),replacement);
  for(const text of ['Ordinary prose.','<tide-log>\nBody survives.',block()+'\n<tide-log>\nMore prose.',
    '<tide-log>\n`literal`\n</tide-log>','`'+block()+'`']){
    const result=live.applyStatusOverride(text,spec,{Trust:7});
    assert.equal(result,text+'\n\n'+replacement);
    assert.equal(live.parseStatusBlock(result,spec).values.Trust,7);
  }
  const raw='$& ` {{user}} <b>\n</tide-log>';
  const result=live.applyStatusOverride('Intro\n'+block()+'\nTail',spec,{Location:raw});
  assert.equal(result,'Intro\n'+block({Location:raw})+'\nTail');
  assert.equal(live.parseStatusBlock(result,spec).values.Location,raw.replace('\n',' '));
});

test('manual repair only appends a closing delimiter when the original Markdown fence was unfinished',()=>{
  for(const fence of ['```','~~~~']){
    for(const text of [fence,'Intro\r\n  '+fence+'md\r\n'+block(),fence+'\nText\n'+fence.slice(1)+'\n']){
      const written=live.applyStatusOverride(text,spec,{Trust:7});
      assert.equal(written,text+'\n\n'+fence+'\n\n'+block({Trust:7}));
      assert.equal(live.parseStatusBlock(written,spec).values.Trust,7);
    }
    const closed=fence+'\nText\n'+fence;
    assert.equal(live.applyStatusOverride(closed,spec,{}),closed+'\n\n'+block());
  }
});

test('partial overrides retain valid observations and fall back only for absent or invalid values',()=>{
  const old=block({Trust:9,Mood:'Happy',Location:'Ship'});
  const next=live.applyStatusOverride(old,spec,{Trust:0});
  assert.equal(next,block({Trust:0,Mood:'Happy',Location:'Ship'}));
  const invalid=old.replace('Happy','bad').replace('9/10','20/10');
  assert.equal(live.applyStatusOverride(invalid,spec,{Location:'Sea'}),block({Location:'Sea'}));
  assert.deepEqual(codes(live.parseStatusBlock(old.replace('</tide-log>','</broken>'),spec)),['unclosed_block']);
});

test('inference recovers old custom tags, signed meter bounds, shorthand readings and escaped text',()=>{
  const old='<old-v2>\nDebt [-10..0]: -2.5/0\nHP: 0/80\nMood: A &amp; B\n</old-v2>';
  const inferred=live.inferSpecFromText('Prose\n'+old+'\n`'+block()+'`');
  assert.equal(inferred.tagName,'old-v2');
  assert.deepEqual(plain(inferred.fields),[
    {type:'meter',label:'Debt',value:-2.5,min:-10,max:0},{type:'meter',label:'HP',value:0,min:0,max:80},
    {type:'text',label:'Mood',value:'A & B'},
  ]);
  assert.deepEqual(codes(live.parseStatusBlock(old,inferred)),[]);
  assert.equal(live.inferSpecFromText(old+'\n'+block(),'old-v2').tagName,'old-v2');
  assert.equal(live.inferSpecFromText('<old-v2>UTC:offset: +8</old-v2>').fields[0].label,'UTC:offset');
  for(const input of ['plain text','<aside>Time: 5</aside>','<script>Time: 5</script>','<foo>not a row</foo>','<bar>HP: 0'])
    assert.equal(live.inferSpecFromText(input),null);
});

test('duplicate labels, literal punctuation and prototype names use separate lossless keys',()=>{
  const labels=['Time','Time: UTC','__proto__','constructor','A & B',' A:B ','Time','Time #2'];
  const source=specOf(...labels.map((label,i)=>({type:'text',label,value:i===0?0:' '+i+' &amp; '})));
  const keys=live.fieldKeys(source),greeting=builder.compileStatusBar(source).greetingBlock;
  const parsed=live.parseStatusBlock(greeting,source);
  assert.equal(new Set(keys).size,labels.length);assert.deepEqual(codes(parsed),[]);
  assert.equal(parsed.values.Time,'0');assert.equal(parsed.values.__proto__,' 2 &amp; ');
  assert.equal(Object.getPrototypeOf(parsed.values),null);
  assert.equal(live.renderStatusBlock(source,parsed.values),greeting);
  const override=live.renderStatusBlock(source,{[keys[6]]:'new'});
  assert.equal(override,greeting.replace('Time:  6 &amp;amp; ','Time: new'));
});

test('ambiguous colon prefixes use complete schema order, then longest-key matching when a row is absent',()=>{
  const source=specOf({type:'text',label:'A',value:'B: x'},{type:'text',label:'A: B',value:'z'},
    {type:'text',label:'A: B: z',value:''});
  const text=live.renderStatusBlock(source);
  const parsed=live.parseStatusBlock(text,source);
  assert.deepEqual(plain(parsed.values),{A:'B: x','A: B':'z','A: B: z':''});
  assert.equal(live.renderStatusBlock(source,parsed.values),text);
  const partial=live.parseStatusBlock(text.replace('A: B: x\n',''),source);
  assert.deepEqual(plain(partial.values),{'A: B':'z','A: B: z':''});
  assert.deepEqual(Array.from(partial.warnings,w=>w.label),['A']);
});

function workshopFixture(){
  const ctx=vm.createContext({structuredClone,TextEncoder,crypto,TAUI:{t:key=>key}});
  for(const name of ['store','formats','library-actions','entry-impact','text-analysis','authoring-preview'])
    vm.runInContext(readFileSync(new URL('../js/'+name+'.js',import.meta.url),'utf8'),ctx,{filename:name});
  const {TAStore:store,TAStatusLiveEditor:editor}=ctx;
  const manual={id:0,scriptName:spec.title,findRegex:'/manual/g',replaceString:'Keep',extra:{value:false}};
  const state={lib:store.verify({characters:[{id:0,name:'Keeper',embeddedBookId:'0',first_mes:'Narrative.',
    stMetadata:{extensions:{vendor:[0],regex_scripts:[manual]}}}],
    worldBooks:[{id:0,name:'Port',entries:[{id:'0',content:'Keep me.',comment:spec.title}]}],regexScripts:[manual]})};
  ctx.TAUI.state=state;
  const commits=[];
  ctx.TAHistory={list:async()=>[],commitWorks:async(next,targets,options)=>{
    for(const [kind,work] of targets)assert.ok(store.sameValue(work,store.byId(state.lib[kind],work.id)));
    commits.push({targets,options});state.lib=next;
  }};
  function save(source=spec,flags={}){
    return editor.save(state.lib,state.lib.characters[0],{spec:source,embed:true,script:true,world:true,rule:true,greeting:true,
      destination:'post_history_instructions',...flags},builder.compileStatusBar(source));
  }
  return {ctx,editor,state,commits,save};
}

test('one application owns only its new entry and script and can roll both back without touching a namesake',async()=>{
  const {state,commits,save,editor}=workshopFixture();
  const before=plain(state.lib),{receipt}=await save();
  const {worldBooks:[book],characters:[card],regexScripts:scripts}=state.lib;
  assert.equal(commits.length,1);
  assert.deepEqual(plain(commits[0].targets.map(([kind])=>kind).sort()),['characters','worldBooks']);
  assert.equal(commits[0].options.draftWorks[0][1].id,card.statusBar.scriptId);
  assert.equal(book.entries.length,2);assert.equal(scripts.length,2);
  assert.deepEqual(plain(book.entries[0]),before.worldBooks[0].entries[0]);
  assert.deepEqual(plain(scripts[1]),before.regexScripts[0]);
  assert.deepEqual(plain(card.stMetadata.extensions.regex_scripts[0]),before.characters[0].stMetadata.extensions.regex_scripts[0]);
  const after=plain(state.lib);
  for(const change of [
    lib=>{lib.worldBooks[0].entries[1].content='Edited by hand';},
    lib=>{lib.regexScripts[0].replaceString='Different template';},
    lib=>{lib.characters.push({id:'peer',statusBar:{version:1,scriptId:card.statusBar.scriptId}});},
    lib=>{lib.characters.push({id:'peer',statusBar:{version:1,bookId:'0',worldEntryId:card.statusBar.worldEntryId}});},
    lib=>{lib.quickReplySets.push({id:'set',replies:[],workSource:{bookId:'0',entryIds:[card.statusBar.worldEntryId]}});},
  ]){
    state.lib=structuredClone(after);change(state.lib);
    const protectedData=plain(state.lib);
    await assert.rejects(editor.undo(state.lib,receipt));
    assert.deepEqual(plain(state.lib),protectedData);assert.equal(commits.length,1);
  }
  state.lib=structuredClone(after);
  await editor.undo(state.lib,receipt);
  assert.deepEqual(plain(state.lib),before);assert.equal(commits.length,2);
  assert.ok(commits[1].options.trash.add);
});

test('A02 shared global status scripts reject rewrites, deletion and undo across numeric/string IDs',async()=>{
  const {ctx,editor,state,save}=workshopFixture(),ops=ctx.TALibraryActions;
  state.lib.regexScripts=[];
  state.lib.characters[0].stMetadata.extensions.regex_scripts=[];
  await save();
  const script=state.lib.regexScripts[0],card=state.lib.characters[0];
  script.id=0;card.statusBar.scriptId='0';card.stMetadata.extensions.regex_scripts[0].id=0;
  const peer={id:'peer',name:'Another card',statusBar:{version:1,scriptId:'0'}};
  state.lib.characters.push(peer);
  const before=plain(state.lib),revised={...spec,title:'My revision'};
  await assert.rejects(save(revised),/脚本/);
  assert.deepEqual(plain(state.lib),before);
  const plan=ops.plan(state.lib,'regexScripts','0');
  assert.equal(plan.refs.length,2);
  assert.throws(()=>ops.remove(state.lib,plan),/脚本/);
  state.lib.characters.pop();
  const {receipt}=await save(revised);
  state.lib.characters.push(peer);
  const shared=plain(state.lib);
  await assert.rejects(editor.undo(state.lib,receipt),/脚本/);
  assert.deepEqual(plain(state.lib),shared);
});

test('A02 undo of a newly published private script returns the card to its embedded-only state',async()=>{
  const {editor,state,save}=workshopFixture();
  await save(spec,{script:false});
  const before=plain(state.lib);
  const {receipt}=await save();
  assert.equal(state.lib.regexScripts.length,before.regexScripts.length+1);
  await editor.undo(state.lib,receipt);
  assert.deepEqual(plain(state.lib),before);
});

test('A03 hand-edited rule text blocks the entire application, other edits survive a rule update',async()=>{
  const {state,commits,save}=workshopFixture();
  await save();
  const entry=state.lib.worldBooks[0].entries[1],original=entry.content;
  const manual={enabled:false,order:888,depth:5,keys:['night'],stExtensions:{vendor:false}};
  Object.assign(entry,manual,{content:'Handwritten rule.'});
  const before=plain(state.lib),revised={...structuredClone(spec),title:'A new skin'};
  await assert.rejects(save(revised),{code:'status-entry-edited',current:entry.content,incoming:original});
  assert.equal(commits.length,1);
  assert.deepEqual(plain(state.lib),before);
  entry.content=original;
  revised.fields[0].rule='Only after sunset.';
  await save(revised);
  const updated=state.lib.worldBooks[0].entries[1];
  assert.equal(updated.id,entry.id);
  assert.ok(updated.content.includes(revised.fields[0].rule));
  for(const [key,value] of Object.entries(manual))assert.deepEqual(plain(updated[key]),value,key);
  const book=state.lib.worldBooks[0];
  await save({...revised,theme:'minimal'});
  assert.equal(state.lib.worldBooks[0],book,'no world-book write for a skin-only change');
});

test('A03 a missing entry cannot fall back to a copy with the same legacy source marker',async()=>{
  const {editor,state,save}=workshopFixture();
  await save();
  const book=state.lib.worldBooks[0],copy=book.entries[1];
  copy.id='duplicate';copy.content='Written on the duplicate.';
  const before=plain(state.lib);
  await assert.rejects(save(),{code:'status-entry-missing'});
  assert.deepEqual(plain(state.lib),before);
  await save(spec,{world:false});
  await assert.rejects(save(),{code:'status-entry-missing'});
  const lib=state.lib,card=lib.characters[0];
  await editor.save(lib,card,{...editor.load(lib,card),world:true},builder.compileStatusBar(spec),{createWorldEntry:true});
  const [updated]=state.lib.worldBooks;
  assert.deepEqual(plain(updated.entries[1]),plain(copy));
  assert.equal(updated.entries.length,3);
  assert.equal(state.lib.characters[0].statusBar.worldEntryId,updated.entries[2].id);
});

test('D01 the same card and payload under a new library identity cannot accept an old undo or draft',async()=>{
  const {ctx,state,commits,save,editor}=workshopFixture();
  let identity='first';
  ctx.TALibraryDB={identity:()=>identity};
  const {receipt}=await save(),saved=editor.load(state.lib,state.lib.characters[0]);
  const before=plain(state.lib);
  identity='second';state.lib=structuredClone(state.lib);
  await assert.rejects(editor.undo(state.lib,receipt),/资料库/);
  await assert.rejects(editor.save(state.lib,state.lib.characters[0],saved,builder.compileStatusBar(spec)),/资料库/);
  assert.equal(commits.length,1);
  assert.deepEqual(plain(state.lib),before);
});

test('workshop appends outside unclosed fences and only rewrites the owned paragraph on reapply',async()=>{
  const {state,save}=workshopFixture();
  const opening='Keep these notes.\r\n  ~~~~xml\r\n\r\n'+block()+'\n\nNot a complete example.';
  state.lib.characters[0].first_mes=opening;
  await save();
  const first=state.lib.characters[0].first_mes;
  assert.equal(first,opening+'\n\n~~~~\n\n'+block());
  assert.deepEqual(codes(live.parseStatusBlock(first,spec)),[]);
  const revised=structuredClone(spec);revised.fields[0].value=3;
  await save(revised);
  assert.equal(state.lib.characters[0].first_mes,opening+'\n\n~~~~\n\n'+block({Trust:3}));
  assert.equal(live.parseStatusBlock(state.lib.characters[0].first_mes,spec).values.Trust,3);
});

test('resync preserves fenced copies and CRLF, an edited script stops the whole transaction',async()=>{
  const {state,commits,save}=workshopFixture();
  await save();
  const card=state.lib.characters[0],old=card.statusBar.written;
  const crlf=value=>value.replaceAll('\n','\r\n');
  const fenced='~~~xml\r\n\r\n'+crlf(old.first_mes)+'\r\n\r\n~~~\r\n\r\nTail';
  card.first_mes=crlf(card.first_mes)+'\r\n\r\n'+fenced;
  card.post_history_instructions='Intro\r\n\r\n'+crlf(old.post_history_instructions)+'\r\n\r\nNotes';
  const next=builder.createLivePreset('rpg'),compiled=builder.compileStatusBar(next);
  await save(next);
  assert.equal(state.lib.characters[0].first_mes,'Narrative.\r\n\r\n'+crlf(compiled.greetingBlock)+'\r\n\r\n'+fenced);
  assert.equal(state.lib.characters[0].post_history_instructions,'Intro\r\n\r\n'+crlf(compiled.promptRule)+'\r\n\r\nNotes');
  for(const where of ['library','embedded']){
    const original=structuredClone(state.lib);
    const script=where==='library'?state.lib.regexScripts[0]:state.lib.characters[0].stMetadata.extensions.regex_scripts[1];
    script.findRegex='/personal/g';
    const before=plain(state.lib);
    await assert.rejects(save(),/脚本/);
    assert.deepEqual(plain(state.lib),before);assert.equal(commits.length,2);state.lib=original;
  }
});

test('long unclosed input has bounded scans and code crossing the preview limit stays untouched',()=>{
  const incomplete='<tide-log>\nTrust [-10..10]: 0/10\n'.repeat(16000)+'x'.repeat(250000);
  const start=performance.now();
  assert.deepEqual(codes(live.parseStatusBlock(incomplete,spec)),['unclosed_block']);
  assert.equal(live.inferSpecFromText(incomplete),null);
  assert.ok(performance.now()-start<2000,'incomplete tags must not trigger repeated suffix scans');
  const head='```\n'+'x'.repeat(preview.inputLimit)+'\n'+block()+'\n```\n';
  const tail='\n`'+block()+'`';
  const text=head+block({Trust:3})+tail,parsed=live.parseStatusBlock(text,spec);
  assert.equal(parsed.values.Trust,3);assert.deepEqual(codes(parsed),[]);
  assert.equal(live.applyStatusOverride(text,spec,{Trust:4}),head+block({Trust:4})+tail);
});

test('shared offsets keep long indented CRLF fences and inline examples out of status replacement',()=>{
  const crlf=value=>value.replaceAll('\n','\r\n');
  const fake=crlf(block({Trust:2})),real=crlf(block({Trust:5}));
  for(const fence of ['~~~','\x60\x60\x60']){
    const head='🌔\r\n   '+fence+'yaml\r\n'+'x'.repeat(preview.inputLimit)+'\r\n'+fake+
      '\r\n  '+fence+fence[0]+'\r\n\x60\x60'+fake+'\x60\x60\r\n';
    const raw=head+real+'\r\nAfter';
    assert.deepEqual(plain(live.blockRanges(raw,'tide-log')),[{start:head.length,end:head.length+real.length}]);
    assert.equal(live.parseStatusBlock(raw,spec).values.Trust,5);
    // The renderer generates a new LF block. The surrounding CRLF stays literal.
    assert.equal(live.applyStatusOverride(raw,spec,{Trust:6}),head+block({Trust:6})+'\r\nAfter');
  }
});

test('A08 destination migration moves only the receipted paragraph, rejects drift and restores the exact old edition',async()=>{
  const {ctx,state,editor,save,commits}=workshopFixture();
  await save();
  const card=state.lib.characters[0],receipt=card.statusBar.written;
  card.system_prompt='Other instructions.';
  card.post_history_instructions='Before.\r\n\r\n'+receipt.post_history_instructions.replaceAll('\n','\r\n')+'\r\n\r\nAfter.';
  const before=plain(state.lib),revision=builder.createLivePreset('rpg');
  const switched=await save(revision,{destination:'system_prompt'});
  const moved=state.lib.characters[0],compiled=builder.compileStatusBar(revision);
  assert.equal(moved.post_history_instructions,'Before.\r\n\r\nAfter.');
  assert.equal(moved.system_prompt,'Other instructions.\n\n'+compiled.promptRule);
  assert.equal(moved.first_mes,'Narrative.\n\n'+compiled.greetingBlock);
  assert.deepEqual(plain(moved.statusBar.written),{system_prompt:compiled.promptRule,first_mes:compiled.greetingBlock});
  for(const script of ['context-tools','context-assembler'])
    vm.runInContext(readFileSync(new URL('../js/'+script+'.js',import.meta.url),'utf8'),ctx);
  const assembled=ctx.TAContextAssembler.assemble({card:moved,book:state.lib.worldBooks[0],greetingIndex:0,budget:4096});
  const messages=ctx.TAContextAssembler.toModelMessages(assembled).map(row=>row.content).join('\n');
  assert.ok(messages.includes(compiled.promptRule) && !messages.includes('Keep a promise.'));
  assert.equal(state.lib.regexScripts.length,2);
  assert.equal(moved.stMetadata.extensions.regex_scripts[1].id,card.statusBar.scriptId);
  await editor.undo(state.lib,switched.receipt);
  assert.deepEqual(plain(state.lib),before);
  for(const drift of [
    text=>text.replace('Keep a promise.','Handwritten.'),
    text=>text+'\n\n'+receipt.post_history_instructions,
    text=>text+'\n\n'+receipt.first_mes,
  ]){
    state.lib=structuredClone(before);
    state.lib.characters[0].post_history_instructions=drift(card.post_history_instructions);
    const preserved=plain(state.lib);
    await assert.rejects(save(revision,{destination:'system_prompt'}),{code:'status-text-edited'});
    assert.deepEqual(plain(state.lib),preserved);assert.equal(commits.length,3);
  }
});

test('A08 moving only the prompt leaves a shared book intact and retires its verified old rule for this card',async()=>{
  for(const initial of [spec,builder.createPreset('romance')]){
    const {ctx,state,editor,save}=workshopFixture();
    await save(initial);
    state.lib.characters.push({id:'reader',name:'Peer',embeddedBookId:0});
    const before=plain(state.lib),revision=builder.createLivePreset('rpg');
    const old=builder.compileStatusBar(initial),current=builder.compileStatusBar(revision);
    const flags={destination:'system_prompt',world:false,greeting:false,embed:false,script:false};
    const changed=await save(revision,flags);
    const {characters:[card],worldBooks:[book]}=state.lib;
    assert.deepEqual(plain(book),before.worldBooks[0]);
    assert.equal(book.entries[1].enabled,true);
    for(const script of ['context-tools','context-assembler'])
      vm.runInContext(readFileSync(new URL('../js/'+script+'.js',import.meta.url),'utf8'),ctx);
    const assembled=ctx.TAContextAssembler.assemble({card,book,greetingIndex:0,budget:4096});
    const wire=ctx.TAContextAssembler.toModelMessages(assembled).map(row=>row.content).join('\n');
    assert.ok(wire.includes(current.promptRule));
    assert.ok(!wire.includes(old.worldEntry.content),'no old protocol in the world context');
    assert.equal(ctx.TAFormats.characterToCard(card,book).data.character_book.entries[1].enabled,false);
    const manual=structuredClone(book);
    manual.entries[1].content='Edited after migration.';
    assert.equal(ctx.TAFormats.statusBook(card,manual).entries[1].enabled,true,'never suppress a subsequent hand edit');
    await editor.undo(state.lib,changed.receipt);
    assert.deepEqual(plain(state.lib),before);
    state.lib.worldBooks[0].entries[1].content='Edited before migration.';
    const protectedData=plain(state.lib);
    await assert.rejects(save(revision,flags),{code:'status-text-edited'});
    assert.deepEqual(plain(state.lib),protectedData);
  }
});

test('A09 tolerant readings report actual regex compatibility and preserve unconsumed lines during overrides',()=>{
  const status=specOf({type:'meter',label:'HP',value:30,min:0,max:100},mood());
  const {greetingBlock:good,regexScript:script}=builder.compileStatusBar(status);
  const engine=env.TAFormats.createRegexEngine(key=>key),meterRow='HP [0..100]: 30/100';
  const extra=good.replace('Mood: Calm','Mood: Calm\n  Weather: Rain  \nMood: Also written.');
  for(const [text,expected] of [[good,[]],[good.replace('30/100','30'),[]],[extra,['render_mismatch']],
    [good.replace(meterRow+'\nMood: Calm','Mood: Calm\n'+meterRow),['render_mismatch']],
    [good.replace('Mood:','Mood：'),[]],[good.replace(meterRow,'HP: 30'),['render_mismatch']],
    [good.replace('30/100','30/200'),['ceiling_mismatch']]]){
    const parsed=live.parseStatusBlock(text,status);
    const native=engine.regexTrial(script.findRegex,text,script.replaceString);
    assert.equal(parsed.renderable,native.matches.length===1,text);
    assert.equal(parsed.values.HP,30);assert.equal(parsed.values.Mood,'Calm');
    assert.deepEqual(codes(parsed),expected,text);
  }
  for(const original of [extra,extra.replaceAll('\n','\r\n'),extra.replace('Mood: Calm','\n\nMood: Calm')]){
    const after=live.applyStatusOverride(original,status,{HP:35});
    assert.equal(after,original.replace('30/100','35/100'));
    assert.equal(live.parseStatusBlock(after,status).values.HP,35);
  }
});

test('A06 JSON round trip retains the local rule only for a unique native UID, including an unnumbered row',async()=>{
  const {ctx,editor,state,save}=workshopFixture();
  await save();
  const rule=state.lib.worldBooks[0].entries[1],owner=plain(rule.workSource);
  const initial=state.lib.worldBooks[0].entries[0];
  initial.stUid='1';
  const controls={'#json-back':{},'#json-box':{}};
  const host={querySelector:key=>controls[key]},stage={querySelector:()=>host};
  Object.assign(ctx.TAUI,{renderStage(){},esc:value=>value,toast:message=>assert.fail(message)});
  ctx.TAI18n={prefs:{jsonMode:true}};
  vm.runInContext(readFileSync(new URL('../js/work-editor-tools.js',import.meta.url),'utf8'),ctx);
  async function roundTrip(edit){
    const book=state.lib.worldBooks[0],native=ctx.TAFormats.bookToWorldInfo(book);
    ctx.TAWorkEditorTools.mountJson(stage,'book',book);
    assert.equal(native.entries['0'].content,rule.content);
    edit(native);controls['#json-box'].value=JSON.stringify(native);
    await controls['#json-back'].onclick();
  }
  for(const edit of [()=>{},native=>{native.entries[1].content='Only the sibling changed.';}]){
    await roundTrip(edit);
    const {lib}=state,card=lib.characters[0],entry=ctx.TAStore.byId(lib.worldBooks[0].entries,rule.id);
    assert.deepEqual(plain(entry.workSource),owner);
    await editor.save(lib,card,editor.load(lib,card),builder.compileStatusBar(spec));
    assert.equal(state.lib.worldBooks[0].entries.length,2);
    assert.equal(state.lib.characters[0].statusBar.worldEntryId,rule.id);
  }
  await roundTrip(native=>{native.entries[1].uid='0';native.entries[1].workSource=owner;});
  assert.equal(state.lib.worldBooks[0].entries.some(entry=>entry.workSource?.statusBar),false);
});

test('A07 a shared-book write requires confirmation and each model turn receives only its own generated rules',async()=>{
  const {ctx,editor,state,save,commits}=workshopFixture();
  const lib=state.lib,card=lib.characters[0];
  lib.characters.push({id:'peer',name:'Reader',source:{embeddedBookId:0}});
  const original=plain(lib);
  assert.deepEqual(Array.from(editor.otherReaders(lib,card),row=>row.name),['Reader']);
  await assert.rejects(save(),{code:'status-shared-book'});
  assert.deepEqual(plain(state.lib),original);assert.equal(commits.length,0);
  await editor.save(lib,card,{spec,world:true},builder.compileStatusBar(spec),{allowSharedBook:true});
  const library=state.lib,book=library.worldBooks[0];
  book.entries[0].constant=true;book.entries[1].content='Score UP';
  book.entries.push({...book.entries[1],id:2,workSource:{statusBar:true,bookId:'0',characterId:'peer'},content:'Score DOWN'});
  const before=plain(library);
  for(const script of ['prompt-presets','story-rules','story-turn','png','st-bundle','context-tools','context-assembler','playtest'])
    vm.runInContext(readFileSync(new URL('../js/'+script+'.js',import.meta.url),'utf8'),ctx);
  for(const reader of library.characters){
    const session=ctx.TAPlaytest.createSession({cardId:reader.id,bookId:'0',budget:4096},reader);
    const expected=reader.id===0?'Score UP':'Score DOWN',other=reader.id===0?'Score DOWN':'Score UP';
    const turn=ctx.TAPlaytest.buildTurn(session,library);
    const assembled=ctx.TAContextAssembler.assemble({card:reader,book,budget:4096});
    for(const messages of [turn.modelMessages,ctx.TAContextAssembler.toModelMessages(assembled)]){
      const sent=messages.map(message=>message.content).join('\n');
      assert.ok(sent.includes(expected) && sent.includes('Keep me.') && !sent.includes(other),sent);
    }
  }
  assert.deepEqual(plain(library),before);
});
