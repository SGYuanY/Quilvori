import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
import vm from 'node:vm';
import test from 'node:test';

const storage=new Map(),events=new EventTarget();
const ctx=vm.createContext({structuredClone,URL,TextDecoder,TextEncoder,atob,AbortController,CustomEvent,crypto:webcrypto,setTimeout,clearTimeout,
  dispatchEvent:e=>events.dispatchEvent(e),localStorage:{getItem:k=>storage.get(k) ?? null,setItem:(k,v)=>storage.set(k,v)},
  fetch:()=>assert.fail('Online request in playtest unit test')});
for(const script of ['prompt-presets','story-rules','story-turn','formats','store','png','st-bundle','st-sync-merge','text-analysis','authoring-preview','personas','context-tools','dialogue-tests','context-assembler','playtest','model-providers','model'])
  vm.runInContext(readFileSync(new URL('../js/'+script+'.js',import.meta.url),'utf8'),ctx,{filename:script+'.js'});
const P=ctx.TAPlaytest,A=ctx.TAContextAssembler,M=ctx.NIJANModel,plain=x=>JSON.parse(JSON.stringify(x));
function freeze(value){if(value && typeof value==='object'){for(const child of Object.values(value))freeze(child);Object.freeze(value);}return value;}
const gate={version:1,id:'letter',speaker:'Mara',reveal:'Read the letter',alternative:'Burn it'};
const lib=ctx.TAStore.emptyLibrary();
const card={id:0,name:'Mara',description:'{{char}} greets {{user}}.',first_mes:'First line\nsecond line',alternate_greetings:[' ','Alternate greeting']};
const book={id:0,name:'Port',entries:[
  {id:0,comment:'Letter',content:'It is signed.',constant:true,stExtensions:{quilvori_story:gate}},
  {id:1,comment:'Pier',keys:['quay'],content:'The market opens.'},
  {id:2,comment:'Tides',keys:['/tide/i'],content:'Uncertain.'},
]};
Object.assign(lib,{characters:[card],worldBooks:[book],personas:[{...ctx.TAPersonas.create('default-user',()=> 'player'),id:0,name:'Reader',description:'Persona voice'}],
  promptPresets:[{id:0,name:'Style',blocks:[{id:0,name:'Style',content:'Speak softly.'}]}]});
const fixture=freeze(ctx.TAStore.verify(lib));
const selection={cardId:'0',bookId:'0',personaId:'0',presetId:'0',budget:128,scanDepth:2,recursion:false,contextWindow:8192};
const fresh=()=>P.createSession(selection,card);

test('greetings preserve original alternate indices, skip blanks and open an independent assistant-first session',()=>{
  assert.deepEqual(plain(P.greetingsOf(card)),[{index:0,text:card.first_mes},{index:2,text:'Alternate greeting'}]);
  assert.equal(P.createSession({...selection,greetingIndex:2},card).messages[0].content,'Alternate greeting');
  assert.equal(P.createSession({...selection,greetingIndex:99},card).greetingIndex,0);
  assert.equal(P.createSession({}, {...card,first_mes:' '}).greetingIndex,2);
  assert.deepEqual(plain(P.createSession({}).messages),[]);
  const s=fresh();assert.equal(s.cardId,0);assert.deepEqual(plain(s.messages[0]),{role:'assistant',content:card.first_mes,greeting:true});
  assert.throws(()=>P.regenerateState(s),/noReply/);
});

test('preview and playtest both scan a multiline greeting as a single message',()=>{
  const card={id:0,name:'Mira',first_mes:'Pier at dawn.\nWaves roll in.'};
  const book={id:0,entries:[{id:0,keys:['Pier'],content:'High tide.',position:'before_char'}]};
  const options={scanDepth:1,budget:500,recursion:false,contextWindow:8192};
  const session=P.createSession({...options,cardId:0,bookId:0,personaId:null,presetId:null},card);
  const preview=A.assemble({...options,card,book,messages:[{role:'assistant',content:card.first_mes}]});
  const turn=P.buildTurn(session,{...ctx.TAStore.emptyLibrary(),characters:[card],worldBooks:[book]});
  assert.deepEqual(Array.from(preview.simulation.selected,x=>x.entry.id),[0]);
  assert.deepEqual(plain(A.toModelMessages(preview)),plain(turn.modelMessages));
});

test('two turns follow the batch-2 wire order and exclude summaries from the next request',()=>{
  const before=JSON.stringify(fixture);
  const s=P.appendUser(freeze(fresh()),'quay'),built=P.buildTurn(freeze(s),fixture);
  const direct=A.assemble({...selection,card,book,persona:fixture.personas[0],preset:fixture.promptPresets[0],messages:s.messages,storyScene:built.storyScene});
  assert.deepEqual(plain(built.modelMessages),plain(A.toModelMessages(direct)));
  assert.equal(built.contextWindow,8192);assert.equal(built.bookId,0);
  assert.ok(built.modelMessages[0].content.includes('Mara greets Reader.'));
  const next=P.finishTurn(s,built,'A first answer','Summary for the writer');
  assert.equal(next.turns.length,1);assert.equal(next.messages.at(-1).reasoning,'Summary for the writer');
  const second=P.buildTurn(P.appendUser(next,'Again?'),fixture);
  assert.deepEqual(plain(second.modelMessages.slice(-3)),[{role:'user',content:'quay'},{role:'assistant',content:'A first answer'},{role:'user',content:'Again?'}]);
  assert.doesNotMatch(JSON.stringify(second.modelMessages),/Summary for the writer|Tides/);
  assert.equal(fixture.chats.length,0);assert.equal(JSON.stringify(fixture),before);
  assert.equal(P.validSession(plain(next)),true);
});

test('only an explicit enabled branch unlocks a gated entry, with the recorded speaker and exact message boundaries',()=>{
  const typed=P.appendUser(fresh(),gate.reveal);
  const active=s=>Array.from(P.buildTurn(s,fixture).assembled.simulation.selected,r=>r.entry.id);
  assert.ok(!active(typed).includes(0));
  const chosen=P.chooseStory(freeze(fresh()),book,'0','reveal','Mara');
  assert.ok(active(chosen).includes(0));assert.equal(chosen.storyChoices[0].entryId,0);
  const built=P.buildTurn(chosen,fixture);
  assert.deepEqual(plain(built.storyScene.lengths),[card.first_mes.length,gate.reveal.length]);
  assert.equal(built.storyScene.events[0].index,1);assert.equal(built.storyScene.events[0].marker.text,gate.reveal);
  assert.ok(!active(P.chooseStory(chosen,book,0,'alternative','Mara')).includes(0));
  assert.throws(()=>P.chooseStory(chosen,book,0,'reveal','Someone else'),/stale/);
  assert.throws(()=>P.chooseStory(chosen,{...book,entries:[...book.entries,{...book.entries[0],id:'duplicate'}]},0,'reveal','Mara'),/stale/);
  const otherBook={...book,id:7};
  assert.equal(P.buildTurn({...chosen,bookId:7},{...fixture,worldBooks:[otherBook]}).storyChoices.length,0);
  assert.throws(()=>P.buildTurn({...chosen,presetId:'gone'},fixture),/missing/);
});

test('editing and regeneration trim only affected replies, summaries, story actions and turn snapshots',()=>{
  const s=P.chooseStory(fresh(),book,0,'reveal','Mara'),b=P.buildTurn(s,fixture);
  const once=P.finishTurn(s,b,'First reply','Old summary');
  const next=P.appendUser(once,'Second question'),twice=freeze(P.finishTurn(next,P.buildTurn(next,fixture),'Second reply','Second summary'));
  const retry=P.regenerateState(twice);
  assert.equal(retry.messages.at(-1).content,'Second question');assert.equal(retry.turns.length,1);assert.equal(retry.lastInspection,undefined);
  const edited=P.editMessage(twice,1,'Walk away');
  assert.deepEqual(Array.from(edited.messages,m=>m.content),[card.first_mes,'Walk away']);
  assert.equal(edited.storyChoices.length,0);assert.equal(edited.turns.length,0);assert.equal(edited.lastInspection,undefined);
  assert.equal(P.editMessage(twice,1,gate.reveal),twice);assert.equal(twice.messages.length,5);
  assert.throws(()=>P.editMessage(twice,98,'x'),/empty/);
});

test('swipes preserve the selected raw reply, inspection, saved case and send-time settings across reloads',()=>{
  const sent=P.appendUser(fresh(),'quay'),built=P.buildTurn(sent,fixture);
  const first=freeze(P.finishTurn(sent,built,'First reply','First summary'));
  assert.equal(P.validSession(plain(first)),true);
  const changed={...first,budget:0,scanDepth:1},retry=P.regenerateState(changed),secondTurn=P.buildTurn(retry,fixture);
  const second=freeze(P.addSwipe(freeze(changed),secondTurn,'Second reply','Second summary'));
  assert.equal(second.messages.at(-1).swipeIndex,1);
  assert.deepEqual(Array.from(second.messages.at(-1).swipes,s=>s.content),['First reply','Second reply']);
  assert.equal(second.turns.length,1);assert.equal(second.turns[0].budget,0);
  assert.deepEqual(plain(second.lastInspection),plain(P.inspect(secondTurn)));
  const saved=plain(P.markCaseSaved(second,0));assert.equal(P.validSession(saved),true);
  const previous=freeze(P.selectSwipe(freeze(saved),2,0));
  assert.equal(previous.messages.at(-1).content,'First reply');assert.equal(previous.messages.at(-1).reasoning,'First summary');
  assert.deepEqual(plain(previous.turns),plain(first.turns));assert.deepEqual(plain(previous.lastInspection),plain(first.lastInspection));
  assert.equal(previous.budget,0);assert.equal(P.toDialogueTest(previous,previous.turns[0],book,()=>0).budget,128);
  const restored=freeze(P.selectSwipe(previous,2,1));
  assert.deepEqual(plain(restored),saved);assert.equal(restored.turns[0].savedId,0);
  assert.equal(P.toDialogueTest(restored,restored.turns[0],book,()=>0).budget,0);
  for(const [s,expected] of [[previous,'First reply'],[restored,'Second reply']]){
    const next=P.buildTurn(P.appendUser(s,'Again?'),fixture);
    assert.deepEqual(plain(next.modelMessages.slice(-2)),[{role:'assistant',content:expected},{role:'user',content:'Again?'}]);
    assert.doesNotMatch(JSON.stringify(next.modelMessages),/summary|swipes|inspection/);
  }
  const third=P.addSwipe(previous,secondTurn,'Third reply');
  assert.equal(third.messages.at(-1).swipes.length,3);assert.equal(third.messages.at(-1).swipeIndex,2);
  assert.equal(P.selectSwipe(third,2,2),third);assert.equal(P.validSession(plain(third)),true);
  assert.throws(()=>P.selectSwipe(third,2,3),/stale/);assert.throws(()=>P.selectSwipe(third,0,0),/stale/);
  assert.throws(()=>P.addSwipe(first,secondTurn,' '),/stale/);assert.equal(first.messages.at(-1).swipes,undefined);
});

test('changing an earlier answer trims its dependent turns, branches and swipes, including after a manual edit',()=>{
  const sent=P.appendUser(fresh(),'quay'),built=P.buildTurn(sent,fixture);
  const once=freeze(P.addSwipe(P.finishTurn(sent,built,'A'),built,'B','Summary B'));
  const next=P.chooseStory(once,book,'0','reveal','Mara'),again=P.buildTurn(next,fixture);
  const twice=freeze(P.addSwipe(P.finishTurn(next,again,'C'),again,'D'));
  assert.equal(P.validSession(plain(twice)),true);assert.equal(P.selectSwipe(twice,2,1),twice);
  assert.deepEqual(plain(P.selectSwipe(twice,2,0)),plain(P.selectSwipe(once,2,0)));
  const cut=P.editMessage(twice,1,'Replacement question');
  assert.equal(cut.messages.length,2);assert.equal(cut.turns.length,0);assert.equal(cut.storyChoices.length,0);
  assert.equal(cut.messages.some(m=>m.swipes),false);
  const edited=freeze(P.editMessage(twice,4,'Writer revision'));
  assert.equal(edited.messages.at(-1).swipes,undefined);
  const alternatives=freeze(P.addSwipe(edited,again,'New answer','New summary'));
  const manual=freeze(P.selectSwipe(alternatives,4,0));
  assert.equal(manual.messages[4].content,'Writer revision');assert.equal(manual.messages[4].reasoning,undefined);
  assert.deepEqual(plain(manual.turns),plain(once.turns));assert.equal(manual.lastInspection,undefined);
  assert.equal(P.validSession(plain(manual)),true);assert.throws(()=>P.markCaseSaved(manual,0),/stale/);
  assert.deepEqual(plain(P.selectSwipe(manual,4,1)),plain(alternatives));
});

test('invalid cached swipe roles, indices, text and nested snapshots are rejected',()=>{
  const sent=P.appendUser(fresh(),'quay'),turn=P.buildTurn(sent,fixture);
  const complete=freeze(P.addSwipe(P.finishTurn(sent,turn,'A'),turn,'B','Summary'));
  for(const corrupt of [
    m=>m.swipeIndex=-1,m=>m.swipeIndex=2,m=>m.swipeIndex='1',m=>m.swipes=null,m=>delete m.swipes,
    m=>m.swipes[0]=null,m=>m.role='user',m=>m.greeting=true,m=>m.content='different',m=>m.reasoning='different',
    m=>m.swipes[0].reasoning={},m=>m.swipes[0].turn.inputCount=1,m=>m.swipes[1].turn.expectations=null,
    m=>m.swipes[1].inspection.modelMessages=[null],m=>delete m.swipes[1].inspection,
  ]){
    const cached=plain(complete);corrupt(cached.messages.at(-1));assert.equal(P.validSession(cached),false,String(corrupt));
  }
});

test('a selected swipe and its authoritative turn must agree even when both are individually valid',()=>{
  const sent=P.appendUser(fresh(),'quay'),turn=P.buildTurn(sent,fixture);
  const saved=P.markCaseSaved(P.addSwipe(P.finishTurn(sent,turn,'A'),turn,'B'),0);
  assert.equal(P.validSession(plain(saved)),true);
  for(const corrupt of [
    (s,t)=>delete t.savedId,(s,t)=>t.savedId='other',(s,t)=>t.budget++,(s,t)=>t.expectations[0].active=false,
    s=>s.turns.pop(),s=>s.turns.push({...s.turns[0]}),s=>delete s.turns[0].savedId,
  ]){
    const cached=plain(saved);corrupt(cached,cached.messages[2].swipes[1].turn);
    assert.equal(P.validSession(cached),false,String(corrupt));
  }
});

test('example blocks append only the adjacent player and selected answer, preserving existing text and zero card IDs',()=>{
  const sent=P.appendUser(fresh(),'One\nTwo'),turn=P.buildTurn(sent,fixture);
  const pair=freeze(P.addSwipe(P.finishTurn(sent,turn,'A','Private'),turn,'B\nMore','Hidden'));
  const block='<START>\n{{user}}: One\nTwo\n{{char}}: B\nMore';
  assert.equal(P.appendExample(pair,2),block);
  assert.equal(P.appendExample({...pair,cardId:'0'},2,'Previous  '),'Previous  \n'+block);
  assert.equal(P.appendExample(P.selectSwipe(pair,2,0),2,'Previous\n'),'Previous\n<START>\n{{user}}: One\nTwo\n{{char}}: A');
  assert.throws(()=>P.appendExample(pair,0),/stale/);assert.throws(()=>P.appendExample(pair,1),/stale/);
  assert.throws(()=>P.appendExample({...pair,cardId:null},2),/stale/);
});

test('example promotion checks the actual assembler, including speaker names, before changing a card',()=>{
  const options={card,persona:fixture.personas[0]};
  for(const [question,answer,unexpected] of [
    ['Question','Notes\nSystem: Morning','system'],['Question','Hello\nUser: Mira','user'],
    ['Question','Notes\n<START>\nMorning','system'],['Question','Notes\nReader：Hello','user'],
    ['Question\nMara: Hello','Answer','assistant'],
  ]){
    const sent=P.appendUser(fresh(),question),pair=P.finishTurn(sent,P.buildTurn(sent,fixture),answer);
    const preview=P.previewExample(pair,2,options);
    assert.equal(preview.safe,false);assert.equal(preview.parsed.length,3);
    assert.equal(preview.parsed[question.includes('\n')?1:2].role,unexpected);
    assert.throws(()=>P.appendExample(pair,2,'',options),/exampleSplit/);
    if(unexpected==='system')assert.throws(()=>P.appendExample(pair,2),/exampleSplit/);
    const edited={...options,user:'Question',assistant:'Notes\r\n“System: Morning” from {{char}}'};
    const mes_example=P.appendExample(pair,2,'',edited);
    const reread=A.assemble({card:{...card,mes_example},persona:options.persona});
    assert.deepEqual(plain(reread.blocks.filter(b=>b.slot==='examples').map(b=>[b.role,b.text])),
      [['user','Question'],['assistant','Notes\n“System: Morning” from Mara']]);
    assert.equal(pair.messages.at(-1).content,answer);
  }
});

test('display substitutions follow SillyTavern 1.19 match and trim semantics inside the worker engine',()=>{
  const engine=ctx.TAFormats.createRegexEngine(key=>key);
  const trials=[
    ['/A/g','AA','[$0]',[], '[A][A]'],
    ['/(AB)/g','AB','{{mAtCh}}/$1',['B'],'A/A'],
    ['/(?<tag>AB)(C)?/g','AB','B$<tag>$2$99',['B'],'BA'],
    ['/(XY)/g','XY','text $1 + {{match}}',['X','Y'],'text  + '],
    ['/A/g','A','$$ $& $0',[],'$$ $& A'],
  ];
  for(const [pattern,input,replaceString,trimStrings,expected] of trials){
    const trial=engine.regexTrial(pattern,input,{playtest:true,replaceString,trimStrings});
    assert.equal(trial.ok,true,trial.error);
    assert.equal(trial.replaced,expected,replaceString);
  }
  assert.equal(engine.regexTrial('/A/g','A','[$0]').replaced,'[$0]','workshop trials still use native replacement strings');
});

test('case export verifies and replays the sent input, excluding the answer, draft and runtime-only expectations',()=>{
  const before=JSON.stringify(fixture);
  const sent=P.appendUser(P.chooseStory(fresh(),book,0,'reveal','Mara'),'quay');
  const turn=P.buildTurn(sent,fixture);
  const complete=P.finishTurn(sent,turn,'Do not export my reply','Or this summary');
  const later=P.appendUser({...complete,budget:0,scanDepth:0,recursion:true},'Never sent to the model');
  for(const snapshot of [turn,complete.turns[0]]){
    const row=P.toDialogueTest(freeze(later),snapshot,book,()=> 'case-0');
    assert.deepEqual(Array.from(row.expectations,e=>e.id),[0,1]);assert.equal(row.bookId,0);
    assert.equal(row.dialogue,[card.first_mes,gate.reveal,'quay'].join('\n'));assert.equal(row.budget,128);assert.equal(row.scanDepth,2);
    const copy=ctx.TAStore.verify({...fixture,dialogueTests:[row]});assert.equal(ctx.TADialogueTests.run(book,copy.dialogueTests[0]).status,'pass');
    assert.doesNotMatch(JSON.stringify(row),/Never sent|Or this summary|Do not export/);
  }
  const quiet=P.appendUser(fresh(),'Nothing yet'),quietCase=P.toDialogueTest(quiet,P.buildTurn(quiet,fixture),book,()=>0);
  assert.equal(ctx.TADialogueTests.run(book,quietCase).status,'pass');
  assert.throws(()=>P.toDialogueTest(sent,turn,{...book,id:'00'},()=>0),/stale/);
  assert.equal(JSON.stringify(fixture),before);assert.deepEqual(plain(fixture.chats),[]);
});

test('chat streams through native Gemini, Chat Completions and Responses with fresh task identity and reasoning',async()=>{
  for(const protocol of ['gemini','chat','responses']){
    M.save({baseUrl:'https://mock.invalid/v1',key:'offline-fixture',model:'writer',protocol,temperature:0.55});
    const run=new AbortController(),seen=[];
    const observe=e=>{if(M.recordFor(run.signal)===e.detail)seen.push({task:e.detail.task,text:e.detail.output,reason:e.detail.reasoning});};
    events.addEventListener('nijan-task',observe);
    let writer,closedByReader=false;
    const body=new ReadableStream({start(c){writer=c;},cancel(){closedByReader=true;}});
    ctx.fetch=async(url,config)=>{
      const envelope=JSON.parse(config.body);
      const suffix={gemini:'/models/writer:streamGenerateContent?alt=sse',chat:'/chat/completions',responses:'/responses'}[protocol];
      assert.equal(url,'https://mock.invalid/v1'+suffix);
      if(protocol==='gemini'){assert.equal(envelope.generationConfig.temperature,0.55);assert.equal(config.headers['x-goog-api-key'],'offline-fixture');}
      if(protocol==='chat')assert.equal(envelope.temperature,0.55);
      return new Response(body,{headers:{'content-type':'text/event-stream'}});
    };
    const pending=M.chat([{role:'user',content:'quay'}],{signal:run.signal,creative:false,task:'wrong',label:'Playtest fixture'});
    const frames=protocol==='gemini'?[{candidates:[{content:{parts:[{thought:true,text:'Summary'}]}}]},
      {candidates:[{content:{parts:[{text:'Answer'}]},finishReason:'STOP'}]}]:protocol==='chat'?[
        {choices:[{delta:{reasoning_content:'Summary'}}]},{choices:[{delta:{content:'Answer'},finish_reason:'stop'}]}]:[
        {type:'response.reasoning_summary_text.delta',delta:'Summary'},{type:'response.output_text.delta',delta:'Answer'},
        {type:'response.completed',response:{status:'completed',output_text:'Answer'}}];
    try{
      for(const frame of frames){writer.enqueue(new TextEncoder().encode('data: '+JSON.stringify(frame)+'\n\n'));await new Promise(ok=>setImmediate(ok));}
      if(!closedByReader)writer.close();const result=await pending;
      assert.equal(result.text,'Answer');assert.equal(result.record.reasoning,'Summary');assert.equal(result.record.task,'playtest');
      assert.equal(result.record.label,'Playtest fixture');assert.ok(seen.some(e=>e.reason==='Summary' && !e.text));
      assert.equal(result.record.status,'received_raw');
      assert.equal(result.record.protocol,protocol);
    }finally{events.removeEventListener('nijan-task',observe);}
  }
});

test('a stopped chat rejects as cancelled and cache validation rejects corrupt transcripts without accessing the library',async()=>{
  const run=new AbortController();ctx.fetch=async()=>new Response(new ReadableStream({}),{headers:{'content-type':'text/event-stream'}});
  const pending=M.chat([{role:'user',content:'Stop'}],{signal:run.signal});await new Promise(ok=>setImmediate(ok));run.abort();
  await assert.rejects(pending,e=>e.code==='cancelled');
  assert.equal(M.recordFor(run.signal).status,'cancelled');assert.equal(P.validSession({...fresh(),messages:[null]}),false);
  assert.equal(P.validSession({...fresh(),storyChoices:[{index:0}]}),false);
  assert.equal(storage.has('tavern-atelier.library.v1'),false);
});

test('cached turns follow assistant order and the latest inspection belongs to the selected reply',()=>{
  function send(s,text){
    const input=P.appendUser(s,text),turn=P.buildTurn(input,fixture);
    return P.addSwipe(P.finishTurn(input,turn,text+' A'),turn,text+' B');
  }
  const twice=send(send(fresh(),'quay'),'tide');
  for(const corrupt of [
    s=>s.turns.reverse(),
    s=>s.messages[4].swipes[1].inspection.modelMessages[0].content='Wrong request',
    s=>s.messages[1].role=['user'],
    s=>s.turns.splice(1,0,{...s.turns[0],inputCount:3}),
    s=>s.turns.unshift({...s.turns[0],inputCount:0}),
  ]){
    const cached=plain(twice);corrupt(cached);
    assert.equal(P.validSession(cached),false,String(corrupt));
  }
  assert.equal(P.validSession(plain({...fresh(),lastInspection:twice.lastInspection})),false);
  for(const s of [twice,P.editMessage(twice,4,'manual'),P.selectSwipe(twice,2,0),P.appendUser(twice,'later')]){
    assert.equal(P.validSession(plain(s)),true);
  }
  const saved=P.markCaseSaved(plain(twice),0);
  assert.equal(saved.turns[0].savedId,undefined);
  assert.equal(saved.messages[4].swipes[1].turn.savedId,0);
  assert.deepEqual(plain(P.selectSwipe(P.selectSwipe(saved,4,0),4,1)),plain(saved));
});

const dot='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const animation='data:image/gif;base64,R0lGODdhAQABAIEAAP+AAQAAAAAAAAAAACwAAAAAAQABAAAIBAABBAQAOw==';
const artCard={...card,name:"雪 & 'Rain",stickerPackId:'0',expressionAssetIds:['0',0,91]};
const art=freeze({stickerPacks:[
  {id:0,fallbackExpression:'joy',mode:'both',stickers:[
    {name:'happy-2.png',label:'joy',dataUrl:dot},{name:'猫.gif',label:"猫+$1&'(a)",dataUrl:animation},
    {name:'joy.soft.png',dataUrl:dot},{name:'only.svg',dataUrl:'data:image/svg+xml;base64,PHN2Zy8+'},
  ]},
  {id:'other',stickers:[{name:'forbidden.png',dataUrl:dot}]},
],assets:[{id:0,name:'Nervousness',dataUrl:dot},{id:'hidden',name:'sadness.png',dataUrl:dot}]});
const workshop=()=>{
  ctx.TAUI ??= {};
  vm.runInContext(readFileSync(new URL('../js/work-editor-tools.js',import.meta.url),'utf8'),ctx);
  return ctx.TAWorkEditorTools;
};

test('only the active pack and attached assets enter the preview, including mixed zero IDs and variants',()=>{
  const rows=P.expressionRows(art,artCard);
  assert.deepEqual(Array.from(rows,r=>r.file),['joy-2.png',"猫+$1&'(a).gif",'joy.soft.png','Nervousness.png']);
  assert.equal(rows[0].fallback,true);
  assert.equal(P.expressionRows(art,null).length,0);
  assert.equal(P.expressionRows(art,{...card,stickerPackId:0},{stickerPackId:'0'}).length,3);
  assert.deepEqual(Array.from(P.expressionRows(art,{...card},{stickerPackId:'other'}),r=>r.label),['forbidden']);
  const match=P.expressionMatcher(rows);
  for(const [token,file] of [['[表情:joy]','joy-2.png'],['[sticker:JOY.soft]','joy.soft.png'],
    ["[表情:猫+$1&'(a)]","猫+$1&'(a).gif"],['[emotion：nervousness]','Nervousness.png'],
    ['[JOY] [unavailable] [情绪:joy.soft]','joy.soft.png'],[':JOY:','joy-2.png'],
    ['<emotion>joy</emotion>','joy-2.png'],['<mood:joy.soft>','joy.soft.png'],['nervousness','Nervousness.png']])
    assert.equal(match(token)?.file,file,token);
  for(const text of ['[表情:forbidden]','[sticker:sadness]','[表情:jo','joyful','Bring joy to the world.','[表情:unknown]'])
    assert.equal(match(text),undefined,text);
});

test('one ST display rule selects an exact local PNG or GIF, with literal regex and HTML characters and unchanged wire messages',()=>{
  const rows=P.expressionRows(art,artCard),editor=workshop();
  const stickers=art.stickerPacks[0].stickers.slice(0,3);
  const rule=editor.stickerRule(artCard.name,stickers);
  assert.deepEqual(plain(rule.placement),[2]);assert.equal(rule.markdownOnly,true);assert.equal(rule.promptOnly,false);
  assert.deepEqual(plain(rule.tags),['[表情:joy]',"[表情:猫+$1&'(a)]",'[表情:joy.soft]']);
  const render=(rule,raw)=>{
    const trial=ctx.TAFormats.createRegexEngine(k=>k).regexTrial(rule.findRegex,raw,{...rule,playtest:true});
    assert.equal(trial.ok,true);return P.stickerBranches(trial.replaced);
  };
  const raw="Before [sticker:猫+$1&'(a)]\n[表情:joy.soft] after [表情:joyXsoft]";
  const html=render(rule,raw);
  assert.equal(html,`Before <img class="quilvori-sticker" src="${rows[1].src}" alt="猫+&#36;1&amp;&#39;(a)">\n<img class="quilvori-sticker" src="${rows[2].src}" alt="joy.soft"> after [表情:joyXsoft]`);
  assert.equal(render(editor.stickerRule(artCard.name,[stickers[0]]),'[表情:joy]'),`<img class="quilvori-sticker" src="${rows[0].src}" alt="joy">`);
  assert.ok(!/\/characters\/|{{if/.test(P.stickerDocument(html,rows)));
  const doc=P.stickerDocument(html,rows);
  assert.ok(doc.indexOf(animation)>0 && doc.indexOf(dot)>doc.indexOf(animation) && doc.includes('after [表情:joyXsoft]'));
  const input=P.appendUser(fresh(),'quay'),built=P.buildTurn(input,fixture);
  const finished=P.finishTurn(input,built,raw);
  assert.equal(P.buildTurn(P.appendUser(finished,'continue'),fixture).modelMessages.at(-2).content,raw);
  assert.ok(!JSON.stringify(finished).includes('data:image'));
  for(const name of ['../x.png','JOY-2.PNG','con.png','bad?.png','{{user}}.png'])
    assert.throws(()=>editor.stickerRule(artCard.name,[stickers[0],{name,dataUrl:dot}]),undefined,name);
  assert.throws(()=>editor.stickerRule('../outside',stickers));
});

test('sandbox substitutes only exact, unambiguous paths and rejects SVG, fake raster, traversal, active markup and external requests',()=>{
  const rows=P.expressionRows(art,artCard),src=rows[0].src;
  const forged='data:image/png;base64,'+Buffer.from('<svg onload="leak()"></svg>').toString('base64');
  for(const dataUrl of [forged,'data:image/svg+xml;base64,PHN2Zy8+','https://bad.invalid/image','blob:unverified',
    dot.replace('image/png','image/jpeg'),'data:image/png;base64,AQID',dot+'" onerror="leak()'])
    assert.equal(P.safeExpression({dataUrl}),false,dataUrl);
  const mutable={dataUrl:dot};assert.ok(P.safeExpression(mutable));mutable.dataUrl=forged;assert.equal(P.safeExpression(mutable),false);
  const host=src.slice(0,src.lastIndexOf('/')+1);
  const bad=[forged,'https://bad.invalid/x','file:///etc/passwd','/characters/else/joy-2.png',
    host+'../joy-2.png',host+'%2e%2e%2fjoy-2.png',host+'joy-2.png?param',host+'joy-2.png#out',host+'x.svg',
    host+'%252e%252e%252fjoy-2.png',host+'..\\joy-2.png',host+'forbidden.png'];
  const blocked=P.stickerDocument(bad.map(path=>'<img src="'+path+'" onerror="leak()">').join('')+
    '<svg><script>leak()</script></svg><img srcset="https://bad.invalid/x">',rows);
  assert.doesNotMatch(blocked,/ src=|srcset|leak\(|onerror|bad\.invalid|<script|<svg[^>]*onload/);
  assert.match(blocked,/script-src 'none'/);assert.match(blocked,/connect-src 'none'/);
  assert.doesNotMatch(P.stickerDocument('<img src="'+src+'">',[rows[0],{...rows[0],dataUrl:animation}]),/ src=/);
  assert.doesNotMatch(P.stickerDocument('<img src="'+forged+'">',[]),/ src=/);
  assert.doesNotMatch(P.stickerDocument('<img src="'+src+'">',[{...rows[0],dataUrl:forged}]),/ src=/);
  assert.ok(P.stickerDocument('literal src="'+src+'"',rows).includes(src),'plain prose is not an image');
  const doc=P.stickerDocument("<img alt='Joy' SRC = '"+rows[0].src.replaceAll("'","%27")+"'>"+
    '<img src="'+src+'" onerror="leak()" srcset="https://bad.invalid/x"><script>leak()</script>',rows);
  assert.equal(doc.split(dot).length,2);assert.doesNotMatch(doc,/leak\(|onerror|srcset|bad\.invalid/);
});

test('workshop multi-image rules support two-digit capture numbers without accidental macro evaluation',()=>{
  const images=Array.from({length:14},(_,i)=>({name:'face'+i+'.png',dataUrl:dot}));
  const rule=workshop().stickerRule('Mara',images);
  const trial=ctx.TAFormats.createRegexEngine(k=>k).regexTrial(rule.findRegex,'[表情:face13] + [sticker:face1]',{...rule,playtest:true});
  assert.equal(P.stickerBranches(trial.replaced),'<img class="quilvori-sticker" src="/characters/Mara/face13.png" alt="face13"> + <img class="quilvori-sticker" src="/characters/Mara/face1.png" alt="face1">');
  assert.equal(P.stickerBranches('{{if::[::{{getvar::secret}}}}'), '{{if::[::{{getvar::secret}}}}');
});

function displaySticker(script,text){
  const trial=ctx.TAFormats.createRegexEngine(k=>k).regexTrial(script.findRegex,text,{...script,playtest:true});
  assert.equal(trial.ok,true,trial.error);
  return P.stickerBranches(trial.replaced);
}

test('workshop labels round-trip as one exact image, even with brackets and Unicode /i equivalents',()=>{
  for(const names of [['joy.png','joy]2.png','joy[2.png','joy_2.png'],['σ-1.png','ς-2.png','Σ-3.png']]){
    const stickers=names.map(name=>({name,dataUrl:dot}));
    const rule=workshop().stickerRule('Mara',stickers);
    const rows=P.expressionRows({stickerPacks:[{id:0,stickers}]},{...card,stickerPackId:'0'});
    const match=P.expressionMatcher(rows);
    for(const [i,tag] of rule.tags.entries()){
      assert.match(tag,/^\[表情:[^\[\]]+\]$/u);
      assert.equal(match(tag)?.file,names[i]);
      assert.equal(displaySticker(rule,tag),'<img class="quilvori-sticker" src="/characters/Mara/'+
        encodeURIComponent(names[i])+'" alt="'+tag.slice(4,-1)+'">');
    }
  }
});

test('exact workshop tags take precedence over filename aliases for matching PNG and GIF stems',()=>{
  const stickers=[{name:'joy-2.png',dataUrl:dot},{name:'joy-2.gif',dataUrl:animation}];
  const rule=workshop().stickerRule('Mara',stickers);
  const rows=P.expressionRows({stickerPacks:[{id:'0',stickers}]},{...card,stickerPackId:0});
  assert.deepEqual(plain(rule.tags),['[表情:joy]','[表情:joy-2]']);
  const match=P.expressionMatcher(rows);
  for(const [i,token] of rule.tags.entries()){
    assert.equal(rows[i].tag,token.slice(4,-1));
    assert.equal(match(token),rows[i]);
    assert.equal(match(rows[i].file),rows[i]);
    assert.ok(P.stickerDocument(displaySticker(rule,token),rows).includes(stickers[i].dataUrl));
  }
});

test('the same workshop tag is scoped to the exported character in either order, even after updating only Bob',()=>{
  const cards=[{id:0,name:'Alice',stickerPackId:'0'},{id:'1',name:'Bob',stickerPackId:1}];
  const shared={id:0,name:'Atlas',entries:[]};
  const library={...ctx.TAStore.emptyLibrary(),characters:cards,worldBooks:[shared]};
  function assign(i,file){
    const owner=cards[i],source={characterId:String(i),bookId:'0',stickerPackId:i};
    const stickers=[{name:file,dataUrl:dot}],id='quilvori-sticker-'+i;
    const {tags,...rule}=workshop().stickerRule(owner.name,stickers);
    shared.entries[i]={id:i,content:tags[0],constant:true,enabled:true,workSource:source};
    library.stickerPacks[i]={id:i,mode:'both',stickers};
    library.regexScripts[i]={...rule,id,stId:id,scriptName:'Display',workSource:{...source,entryIds:[String(i)]}};
  }
  function exported(i){
    const owner=cards[i],records=ctx.TAStBundle.plan(library,owner,shared,{name:owner.name,packs:[0,'1'],
      expressions:[],quickReplies:[],regexScripts:library.regexScripts.map(s=>s.id)});
    assert.equal(records.some(row=>row.script),false);
    const wire=ctx.TAFormats.characterToCard(records[0].card,records[0].book);
    assert.equal(wire.data.extensions.regex_scripts.length,1);
    return wire;
  }
  for(const order of [[0,1],[1,0]]){
    assign(0,'joy.png');assign(1,'joy-1.png');
    const installed=[];
    for(const i of order)installed[i]=exported(i);
    const render=i=>displaySticker(installed[i].data.extensions.regex_scripts[0],'[表情:joy]');
    assert.match(render(0),/\/characters\/Alice\/joy\.png/);
    assert.match(render(1),/\/characters\/Bob\/joy-1\.png/);
    assign(1,'joy-2.png');
    installed[1]=ctx.TAStSyncMerge.mergeCard(installed[1],exported(1));
    assert.equal(installed[1].data.extensions.regex_scripts.length,1);
    assert.match(render(1),/\/characters\/Bob\/joy-2\.png/);
    assert.match(render(0),/\/characters\/Alice\/joy\.png/);
  }
});

test('playtest skips only confirmed generated instructions in sprite mode and for other characters in a shared book',()=>{
  const source={characterId:'0',bookId:0,stickerPackId:'0'};
  const sample={...fixture,characters:[{...card,stickerPackId:0},{id:1,name:'Else',stickerPackId:0}],
    worldBooks:[{id:'0',name:'Port',entries:[
      {id:0,constant:true,enabled:true,content:'[表情:joy]',workSource:source},
      {id:1,constant:true,enabled:true,content:'Handwritten copy',workSource:{...source}},
      {id:2,constant:true,enabled:true,content:'Other owner',workSource:{...source,characterId:'1'}},
      {id:3,constant:true,enabled:true,content:'Unrelated prose'},
    ]}],regexScripts:[{id:'rule',workSource:{...source,entryIds:['0']}}]};
  const build=(mode,index=0)=>{
    const library=freeze({...sample,stickerPacks:[{id:0,mode,stickers:[{name:'joy.png',dataUrl:dot}]}]});
    const input=P.appendUser(P.createSession(selection,library.characters[index]),'Hello');
    return P.buildTurn(input,library).modelMessages.map(row=>row.content).join('\n');
  };
  for(const mode of ['both','sprites','chat','both']){
    const text=build(mode);
    assert.equal(text.includes('[表情:joy]'),mode!=='sprites');
    assert.match(text,/Handwritten copy/);assert.match(text,/Unrelated prose/);
    assert.doesNotMatch(text,/Other owner/);
  }
  assert.match(build('both',1),/Other owner/);
  assert.doesNotMatch(build('both',1),/表情:joy/);
  assert.equal(sample.worldBooks[0].entries[0].enabled,true);
});

test('renaming a character rewrites only temporary verified workshop paths, and stale image names require regeneration',()=>{
  const stickers=[{name:'joy.png',dataUrl:dot},{name:'idle.gif',dataUrl:animation}],old=workshop().stickerRule('Aster',stickers);
  const script=freeze({...old,id:'quilvori-sticker-test',workSource:{characterId:'0',stickerPackId:'0',bookId:0,entryIds:['0']}});
  const sample=freeze({stickerPacks:[{id:0,mode:'both',stickers}]}),renamed={...card,name:'River',stickerPackId:0};
  const rows=P.expressionRows(sample,renamed,book),copy=P.stickerScript(sample,renamed,book,script);
  assert.notEqual(copy,script);assert.match(copy.replaceString,/\/characters\/River\/joy\.png/);
  assert.match(script.replaceString,/\/characters\/Aster\/joy\.png/);
  assert.ok(P.stickerDocument(displaySticker(copy,old.tags[0]),rows).includes(dot));
  assert.equal(P.stickerScript(sample,{...renamed,id:1},book,script),undefined);
  assert.equal(P.stickerScript(sample,renamed,{...book,id:1},script),undefined);
  const stale={stickerPacks:[{id:0,mode:'both',stickers:[{name:'love.png',dataUrl:dot}]}]};
  assert.throws(()=>P.stickerScript(stale,renamed,book,script),/stale-sticker-script/);
  const manual='<img src="/characters/Aster/joy.png">';
  const untouched=P.stickerScript(sample,renamed,book,{...script,replaceString:manual});
  assert.equal(untouched.replaceString,manual);
  assert.doesNotMatch(P.stickerDocument(manual,rows),/ src=/);
});

test('inline code and fenced examples keep the authored token and literal image path across repeated renders',()=>{
  const stickers=[{name:'joy.png',dataUrl:dot},{name:'idle.gif',dataUrl:animation}];
  const rows=P.expressionRows({stickerPacks:[{id:0,stickers}]},{...card,stickerPackId:'0'});
  const rule=workshop().stickerRule('Mara',stickers),sample='<img src="'+rows[0].src+'" alt="joy">';
  const input='`[表情:joy]` `'+sample+'`\n```html\n[表情:joy]\n'+sample+'\n```\n[表情:idle]';
  const parts=ctx.TAStatusPreview.markdownParts(input);
  assert.equal(parts.join(''),input);
  const shown=parts.map((part,i)=>i%2?part:displaySticker(rule,part)).join('');
  const doc=P.stickerDocument(shown,rows);
  assert.equal(P.stickerDocument(shown,rows),doc);
  assert.ok(doc.includes('<code>[表情:joy]</code>'));
  assert.ok(doc.includes('<pre><code>[表情:joy]\n&lt;img src=&quot;'+rows[0].src+'&quot;'));
  assert.equal(doc.split(rows[0].src).length,3);
  assert.equal(doc.split('<img ').length,2);
  assert.ok(doc.includes(animation));assert.ok(!doc.includes('data:image/png;base64,'));
  assert.equal(P.expressionMatcher(rows)('[表情:idle] `[表情:joy]`'),rows[1]);
  const direct='`'+sample+'` '+sample;
  assert.ok(P.stickerDocument(direct,rows).includes(rows[0].src));
  assert.equal(P.stickerDocument(direct,rows).split(dot).length,2);
});

test('tilde fences and exact-length inline backticks protect only code, leaving ordinary tildes alone',()=>{
  const {markdownParts,srcdoc}=ctx.TAStatusPreview;
  const inline='``a ` tag [表情:joy] ` more``',fence='~~~~md\n[表情:joy]\n~~~\n~~~~';
  const text='Before '+inline+' and ~~~ [表情:joy] ~~~\n'+fence+'\nAfter';
  assert.deepEqual(plain(markdownParts(text)),['Before ',inline,' and ~~~ [表情:joy] ~~~\n',fence,'\nAfter']);
  assert.ok(srcdoc(text).includes('<code>a ` tag [表情:joy] ` more</code> and ~~~ [表情:joy] ~~~'));
  assert.ok(srcdoc(text).includes('<pre><code>[表情:joy]\n~~~\n</code></pre>'));
  assert.deepEqual(plain(markdownParts('~~~ [表情:joy] ~~~')),['~~~ [表情:joy] ~~~']);
  const rows=P.expressionRows(art,artCard);
  assert.equal(P.expressionMatcher(rows)('[表情:joy.soft]\n~~~\n[表情:joy]\n~~~'),rows[2]);
});
