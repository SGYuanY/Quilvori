import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const events=new EventTarget(),ctx=vm.createContext({
  structuredClone,AbortController,URL,TextDecoder,TextEncoder,
  addEventListener:(...args)=>events.addEventListener(...args),
  removeEventListener:(...args)=>events.removeEventListener(...args),
  fetch:()=>assert.fail('Offline comparison tried to contact a provider'),
});
for(const name of ['prompt-presets','story-rules','story-turn','formats','store','png','st-bundle','st-sync-merge',
  'text-analysis','authoring-preview','personas','context-tools','dialogue-tests','context-assembler','playtest']){
  vm.runInContext(readFileSync(new URL('../js/'+name+'.js',import.meta.url),'utf8'),ctx,{filename:name+'.js'});
}
const {TAAbPlaytest:ab,TAAbPlaytestPanel:panel,TAContextAssembler:assembler}=ctx;
const plain=v=>JSON.parse(JSON.stringify(v));
const ids=rows=>Array.from(rows,row=>row.id);
const base=()=>({...ctx.TAStore.emptyLibrary(),characters:[
  {id:0,name:'Mira',description:'A quiet ferryman.',first_mes:'Quay\nat dawn',embeddedBookId:'0'},
  {id:1,name:'Unrelated',description:'Do not send.'}],
  worldBooks:[{id:0,name:'North',entries:[
    {id:0,comment:'Pier',keys:['Quay'],content:'A ferry waits.',stExtensions:{custom:{tag:'original'}}},
    {id:1,comment:'Market',keys:['Square'],content:'The market is open at the top of the stairs.'},
    {id:2,comment:'Constant',constant:true,content:'Winter sea.'},
    {id:3,comment:'Silent',keys:['Tide'],enabled:false,content:'Disabled.'},
    {id:4,comment:'Boat',keys:['ferry'],content:'The lighthouse.'},
  ]},{id:'south',name:'South',entries:[{id:'0',comment:'Southern harbor',constant:true,content:'High noon.'}]}],
});

test('capture stores only deeply isolated works and honors numeric aliases and source fallback',()=>{
  const lib=base(),card=lib.characters[0],book=lib.worldBooks[0];
  card.source={embeddedBookId:0};delete card.embeddedBookId;
  const a=ab.captureBaseline(lib,'0');
  assert.equal(a.cardId,0);assert.equal(a.bookId,0);
  assert.ok(Object.isFrozen(a));assert.ok(Object.isFrozen(a.book.entries[0].stExtensions.custom));
  card.name='B';book.entries[0].stExtensions.custom.tag='revised';
  assert.equal(a.card.name,'Mira');assert.equal(a.book.entries[0].stExtensions.custom.tag,'original');
  assert.throws(()=>{a.book.entries[0].keys.push('no');},TypeError);
  assert.doesNotMatch(JSON.stringify(a),/Do not send|Southern harbor/);
  assert.throws(()=>ab.captureBaseline(lib,99),/playtest.missing/);
  assert.throws(()=>ab.captureBaseline(lib,0,'gone'),/playtest.missing/);
});

test('both prompts use actual assembler messages, one greeting turn and the same verbatim user message',()=>{
  const lib=base(),snapshot=ab.captureBaseline(lib,0,'0'),content='What happened?\n  Tell me.';
  const settings={cardId:'0',bookId:'0',scanDepth:2,budget:400,recursion:false};
  const assemble=card=>assembler.assemble({...settings,card,book:lib.worldBooks[0],
    messages:[{role:'assistant',content:card.first_mes},{role:'user',content}]});
  const expectedA=assemble(lib.characters[0]);
  lib.characters[0].first_mes='Square';lib.characters[0].description='A 🌙 pilot.';
  lib.worldBooks[0].entries[2].id='2';
  const expectedB=assemble(lib.characters[0]),before=JSON.stringify(lib);
  const result=ab.compareAssembly(snapshot,lib,settings,content);
  assert.deepEqual(plain(result.a.modelMessages),plain(assembler.toModelMessages(expectedA)));
  assert.deepEqual(plain(result.b.modelMessages),plain(assembler.toModelMessages(expectedB)));
  for(const side of [result.a,result.b]){
    assert.equal(side.modelMessages.at(-1).content,content);
    assert.doesNotMatch(JSON.stringify(side.modelMessages),/Do not send|Disabled|High noon/);
  }
  assert.ok(result.context.changed);
  assert.equal(result.tokenDelta,expectedB.totalTokens-expectedA.totalTokens);
  assert.notEqual(result.tokenDelta,0);
  assert.deepEqual(ids(result.lore.removed),[0]);assert.deepEqual(ids(result.lore.added),[1]);
  assert.deepEqual(ids(result.lore.kept),['2']);
  assert.deepEqual(ids(result.lore.skippedA),[1,3,4]);assert.deepEqual(ids(result.lore.skippedB),[0,3,4]);
  assert.equal(result.lore.skippedA.find(row=>row.id===3).reason,'已停用');
  assert.equal(JSON.stringify(lib),before);
});

test('comparison tracks changes to attachments, including a cleared binding and reused entry numbers',()=>{
  const lib=base(),snapshot=ab.captureBaseline(lib,'0');
  lib.characters[0].embeddedBookId='south';
  let diff=ab.compareAssembly(snapshot,lib,{},'Hello').lore;
  assert.deepEqual(ids(diff.removed),[0,2]);assert.deepEqual(ids(diff.added),['0']);assert.deepEqual(ids(diff.kept),[]);
  diff=ab.compareAssembly(snapshot,lib,{bookId:null},'Hello').lore;
  assert.deepEqual(ids(diff.removed),[0,2]);assert.deepEqual(ids(diff.added),[]);
  lib.characters[0].embeddedBookId='';
  assert.equal(ab.compareAssembly(snapshot,lib,{},'Hello').b.selected.length,0);
  lib.characters.length=0;
  assert.throws(()=>ab.compareAssembly(snapshot,lib,{},'Hello'),/playtest.missing/);
});

test('books without a character work offline and re-evaluate changed entries, recursion, depth and zero budget',()=>{
  const lib=base();lib.characters=[];
  const snapshot=ab.captureBaseline(lib,null,0),settings={cardId:null,bookId:'0'};
  lib.worldBooks[0].entries[0].keys=['Harbor'];
  lib.worldBooks[0].entries[1].keys=['Quay'];
  const compare=options=>ab.compareAssembly(snapshot,lib,{...settings,...options},'Quay');
  assert.deepEqual(ids(compare({}).lore.added),[1]);assert.deepEqual(ids(compare({}).lore.removed),[0]);
  assert.deepEqual(ids(compare({recursion:true}).lore.removed),[0,4]);
  assert.deepEqual(ids(compare({scanDepth:0}).lore.kept),[2]);
  assert.deepEqual(ids(compare({budget:0}).a.selected),[]);
  assert.equal(compare({budget:0}).b.skipped.find(row=>row.id===1).reason,'超出预算');
  assert.throws(()=>ab.captureBaseline(lib,null,null),/playtest.missing/);
});

test('the editor shares greeting selection, token estimates and speaker rules with the existing sandbox',()=>{
  const lib=base(),card=lib.characters[0],book=lib.worldBooks[0];
  card.first_mes=' ';card.alternate_greetings=['','Quay\nline','Square'];
  book.entries.push({id:'gate',comment:'Secret',content:'Do not unlock.',constant:true,
    stExtensions:{quilvori_story:{version:1,id:'gate',speaker:'Mira',reveal:'Read',alternative:'Burn'}}});
  const a=ab.captureBaseline(lib,'0');
  for(const greetingIndex of [0,2,3]){
    const selection={cardId:0,bookId:'0',greetingIndex,budget:2048,scanDepth:2,recursion:false};
    const session=ctx.TAPlaytest.appendUser(ctx.TAPlaytest.createSession(selection,card),'Read');
    const expected=ctx.TAPlaytest.buildTurn(session,lib);
    const result=ab.compareAssembly(a,lib,selection,'Read');
    assert.deepEqual(plain(result.a.modelMessages),plain(expected.modelMessages));
    assert.equal(result.a.totalTokens,expected.assembled.totalTokens);assert.equal(result.tokenDelta,0);
    assert.ok(!result.context.changed);assert.doesNotMatch(result.context.prefix,/Do not unlock/);
  }
});

const spec={title:'Bridge',tagName:'status',theme:'minimal',fields:[
  {type:'meter',label:'Trust',min:0,max:100,value:10,stages:[{min:0,max:30,label:'New'},{min:31,max:100,label:'Known'}]},
  {type:'enum',label:'Mood',options:['Calm','Stormy'],value:'Calm'},
]};
const withBar={statusBar:{version:1,spec}};
const reply=(trust,mood)=>'<status>\nTrust: '+trust+'/100\nMood: '+mood+'\n</status>';
const codes=warnings=>Array.from(warnings,w=>w.code);
test('B07 compares sent inputs on related edits, ignoring untouched readers, dormant entries and book metadata',()=>{
  const lib=base(),card=lib.characters[0],book=lib.worldBooks[0],selection={cardId:'0',bookId:0},message='Can we sail?';
  const baseline=ab.captureBaseline(lib,0,0);
  const sent=ab.compareAssembly(baseline,lib,selection,message).b;
  const matches=()=>ab.currentInput(sent,lib,selection,message);
  assert.equal(matches(),true);
  lib.characters[1].description='Changed elsewhere.';book.entries[3].content='Still disabled.';book.name='New title';
  assert.equal(matches(),true);
  const gate={version:1,id:'gate',speaker:'Mira',reveal:'Board',alternative:'Stay'};
  book.entries[2].stExtensions={quilvori_story:gate};
  assert.equal(matches(),false,'saving a story gate changes the outgoing system message');
  const gated=ab.compareAssembly(baseline,lib,selection,message).b;
  delete book.entries[2].stExtensions;
  assert.equal(ab.currentInput(gated,lib,selection,message),false,'removing a gate also changes the request');
  assert.equal(matches(),true);
  card.description='Different speaker instructions.';
  assert.equal(matches(),false,'the selected card was revised');
  card.description=baseline.card.description;card.statusBar={version:1,spec};
  assert.equal(matches(),false,'a new reply protocol changes the comparison even if the messages are identical');
});

test('B08 measures each latest reply from its own sent greeting, including expanded alternative openings and different specs',()=>{
  const lib=base(),card=lib.characters[0];
  const protocol=(tagName,value,stepLimit)=>({version:1,spec:{title:'Bridge',theme:'minimal',tagName,
    fields:[{type:'meter',label:'Trust',min:0,max:100,value,stepLimit}]}});
  const block=(tag,value)=>'<'+tag+'>\nTrust [0..100]: '+value+'/100\n</'+tag+'>';
  const selection={cardId:0,bookId:'0',greetingIndex:1};
  card.mes_example='{{char}}: '+block('status',99);
  card.first_mes=block('status',85);
  card.alternate_greetings=['{{char}}: '+block('status',10)];
  card.statusBar=protocol('status',60,2);
  const baseline=ab.captureBaseline(lib,'0');
  card.alternate_greetings=[block('next',30)];card.statusBar=protocol('next',1,4);
  const {a,b}=ab.compareAssembly(baseline,lib,selection,'Ready?');
  assert.equal(a.statusInput.greeting,'Mira: '+block('status',10));
  assert.equal(b.statusInput.greeting,block('next',30));
  for(const side of [a,b])assert.ok(side.modelMessages.some(m=>m.role==='assistant' && m.content===side.statusInput.greeting));
  card.statusBar.spec.fields[0].stepLimit=100;card.alternate_greetings[0]=block('next',35);
  const compare=(x,y)=>ab.compareTurns(a.statusInput,b.statusInput,block('status',x),block('next',y)).status;
  const first=compare(11,35);
  assert.deepEqual(codes(first.a.warnings),[]);assert.deepEqual(codes(first.b.warnings),['step_exceeded']);
  assert.equal(first.a.changes[0].delta,1);assert.equal(first.b.changes[0].delta,5);
  const second=compare(10,34);
  assert.deepEqual(codes(second.a.warnings),['no_change']);assert.equal(second.a.warnings[0].level,'info');
  assert.deepEqual(codes(second.b.warnings),[],'the other reply must not be used as the previous turn');
  const nonrendering=ab.compareTurns(a.statusInput,b.statusInput,block('status',11).replace(' [0..100]',''),block('next',31));
  assert.deepEqual(codes(nonrendering.status.a.warnings),['render_mismatch']);
  const empty={statusBar:protocol('status',1,2)};
  assert.deepEqual(codes(ab.compareReplies(empty,empty,block('status',45),block('status',1)).status.a.warnings),[],
    'without an opening there is no earlier turn to compare');
  card.first_mes='';delete card.statusBar;card.alternate_greetings=['',block('status',15)];
  const fallback=ab.compareAssembly(ab.captureBaseline(lib,0),lib,{},'Hello');
  assert.deepEqual(codes(ab.compareTurns(fallback.a.statusInput,fallback.b.statusInput,'Hello','Hi').status.b.warnings),['missing_block']);
  assert.deepEqual(codes(ab.compareReplies(card,card,'Hello','Hi').status.a.warnings),['missing_block']);
  const both={first_mes:block('status',10),statusBar:protocol('status',10,2)};
  assert.deepEqual(codes(ab.compareReplies(both,both,block('status',11),block('status',30)).status.b.warnings),['step_exceeded']);
});

test('saved protocols yield exact field values, stage transitions and warning additions and removals',()=>{
  const {status}=ab.compareReplies(withBar,withBar,reply(10,'Invalid'),reply(42,'Calm'));
  assert.deepEqual(plain(status.fields[0]),{key:'Trust',a:10,b:42,changed:true,stageA:'New',stageB:'Known'});
  assert.deepEqual(codes(status.warnings.removed),['invalid_enum']);assert.deepEqual(codes(status.warnings.added),[]);
  const errors=ab.compareReplies(withBar,withBar,reply(10,'Calm'),reply(111,'Invalid')).status;
  assert.deepEqual(codes(errors.warnings.added),['out_of_range','invalid_enum']);
  const stale=ab.compareReplies(withBar,withBar,reply(10,'Invalid'),reply(10,'Invalid')).status;
  assert.deepEqual(codes(stale.warnings.added),[]);assert.ok(stale.fields.every(row=>!row.changed));
  const changedSpec=structuredClone(withBar);changedSpec.statusBar.spec.tagName='next';
  const other=ab.compareReplies(withBar,changedSpec,reply(10,'Calm'),reply(42,'Stormy').replaceAll('status','next'));
  assert.equal(other.status.fields[0].b,42);assert.deepEqual(codes(other.status.b.warnings),[]);
});

test('a status inferred on just one side still catches a missing or unclosed block on the other',()=>{
  const original=reply(0,'Calm');
  const inferred=ab.compareReplies(null,null,original,reply(8,'Stormy'));
  assert.equal(inferred.status.fields[0].a,0);assert.equal(inferred.status.fields[0].b,8);
  assert.deepEqual(codes(ab.compareReplies(null,null,original,'No status').status.warnings.added),['missing_block']);
  assert.deepEqual(codes(ab.compareReplies(null,null,original,'<status>Trust: 2').status.warnings.added),['unclosed_block']);
  const fenced=String.fromCharCode(96).repeat(3)+'\n'+original+'\n'+String.fromCharCode(96).repeat(3);
  assert.equal(ab.compareReplies(null,null,fenced,'No protocol').status,null);
  assert.equal(ab.compareReplies({first_mes:original},null,'A','B').status.a.warnings[0].code,'missing_block');
});

test('diff preserves exact authored text without severing shared high or low surrogates',()=>{
  const prefix='<img src="local">',suffix='💫';
  for(const [left,right] of [['😄','😅'],['\u{10000}','\u{10400}'],['','✨'],['same','same'],['abc','']]){
    const a=prefix+left+suffix,b=prefix+right+suffix;
    const {text}=ab.compareReplies(null,null,a,b);
    assert.equal(text.prefix+text.removed+text.suffix,a);assert.equal(text.prefix+text.added+text.suffix,b);
    for(const part of [text.prefix,text.removed,text.added,text.suffix])assert.ok(part.isWellFormed());
  }
});

const messages={a:{modelMessages:[{role:'user',content:'A'}]},b:{modelMessages:[{role:'user',content:'B'}]}};
ctx.TAUI={t:key=>key};
test('a missing, locked, opening or unconfigured provider never starts even one request',async()=>{
  const runner=panel.createRunner();
  for(const api of [undefined,{configured:()=>false},
    {configured:()=>true,credentialStatus:()=>({locked:true})},{configured:()=>true,credentialStatus:()=>({opening:true})}]){
    ctx.NIJANModel=api && {...api,chat:()=>assert.fail('Attempted a model call')};
    assert.equal(runner.ready(),false);
    assert.equal((await runner.run(messages,assert.fail,()=>true)).state,'unavailable');
  }
});
function harness(){
  const tasks=[],records=new WeakMap();
  ctx.NIJANModel={configured:()=>true,recordFor:signal=>records.get(signal),
    chat(messages,{signal}){
      const record={};records.set(signal,record);
      return new Promise((resolve,reject)=>tasks.push({signal,messages,record,resolve:text=>resolve({text}),reject,
        stream(output){record.output=output;events.dispatchEvent(new CustomEvent('nijan-task',{detail:record}));}}));
    }};
  const writes=[],runner=panel.createRunner();
  const start=(attached=()=>true)=>runner.run(messages,(key,text)=>writes.push([key,text]),attached);
  return {tasks,writes,start,runner};
}
test('two separately identified streams cannot publish across stop, restart or unmount',async()=>{
  const {tasks,writes,start,runner}=harness();
  const old=start();
  assert.equal(tasks.length,2);assert.notEqual(tasks[0].signal,tasks[1].signal);
  assert.equal(tasks[0].messages,messages.a.modelMessages);assert.equal(tasks[1].messages,messages.b.modelMessages);
  tasks[1].stream('B first');tasks[0].stream('A first');
  assert.deepEqual(writes,[['b','B first'],['a','A first']]);
  runner.stop();
  assert.ok(tasks.every(job=>job.signal.aborted));
  const current=start();
  tasks[0].stream('stale stream');tasks[1].resolve('stale B');tasks[0].resolve('stale A');
  assert.equal((await old).state,'cancelled');
  tasks[3].stream('B second');tasks[2].resolve('A final');tasks[3].resolve('B final');
  assert.deepEqual(plain(await current),{state:'complete',a:'A final',b:'B final'});
  tasks[2].stream('after completion');
  assert.deepEqual(writes.slice(2),[['b','B second'],['a','A final'],['b','B final']]);
  let mounted=true;const disconnected=start(()=>mounted);mounted=false;
  tasks[4].stream('offscreen');tasks[4].resolve('gone');tasks[5].resolve('gone');
  assert.equal((await disconnected).state,'cancelled');assert.equal(writes.length,5);
});
test('an unavailable side does not spoil a successful reply or publish raw provider exceptions',async()=>{
  const {tasks,writes,start}=harness();
  const pending=start();
  tasks[0].reject(Error('untrusted provider details'));tasks[1].resolve('B remains');
  const result=await pending;
  assert.equal(result.state,'failed');assert.deepEqual(writes,[['b','B remains']]);
  assert.doesNotMatch(JSON.stringify(result.errors),/untrusted/);
});
