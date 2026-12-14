import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
import vm from 'node:vm';
import test from 'node:test';

const storage=new Map(),events=new EventTarget();
const ctx=vm.createContext({structuredClone,URL,TextDecoder,AbortController,CustomEvent,crypto:webcrypto,setTimeout,clearTimeout,
  dispatchEvent:e=>events.dispatchEvent(e),localStorage:{getItem:k=>storage.get(k) ?? null,setItem:(k,v)=>storage.set(k,v)},
  fetch:()=>assert.fail('Online request in playtest unit test')});
for(const script of ['prompt-presets','story-rules','story-turn','formats','store','personas','context-tools','dialogue-tests','context-assembler','playtest','model'])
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
