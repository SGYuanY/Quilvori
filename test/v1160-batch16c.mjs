import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
const scripts=['resource-source','prompt-presets','formats','store','png','context-tools','entry-impact','library-actions',
  'authoring-preview','writing-references','record-edits','ai-tasks','creation','creation-output','creative-batch',
  'creation-records','pair-review','studio-drafts','work-outcomes','model-providers','model']
  .map(name=>new vm.Script(read('js/'+name+'.js'),{filename:name}));
const copy=value=>JSON.parse(JSON.stringify(value));
const range=count=>Array.from({length:count},(_,i)=>i);
const config={protocol:'chat',providerId:'custom',baseUrl:'https://atlas.invalid/v1',model:'atlas',key:'offline-atlas-key',
  contextWindow:128000,maxOutputTokens:65536,reasoningEffort:'none'};
const reply=(value,reason='stop',tokens)=>Response.json({choices:[{message:{
  content:typeof value==='string'?value:JSON.stringify(value)},finish_reason:reason}],...(tokens && {usage:{completion_tokens:tokens}})});
const outline='world-blueprint:outline',entry='world-blueprint:entry';
const slot=i=>({id:i,category:'A',comment:'P'+i,constant:false,keys:['K'+i],position:'before_char',
  depth:4,order:i,length:'deep',summary:'S'+i});
const secrets=/data:image\/|offline-atlas-key|private-credential|authorization|apiKey/i;

// Exercise the built modules down to the serialized transport. Only the
// network and browser persistence are replaced in this Node fixture.
function fixture(settings={},storage=new Map()){
  const calls=[],alerts=[],catalog={};
  if(!storage.has('nijan-model'))storage.set('nijan-model',JSON.stringify({...config,...settings}));
  const t=key=>key;
  const f={calls,alerts,storage,catalog};
  const app=vm.createContext({structuredClone,crypto:webcrypto,TextEncoder,TextDecoder,Uint8Array,ArrayBuffer,URL,Blob,
    AbortController,Response,ReadableStream,DOMException,Event,CustomEvent,atob,btoa,performance,setTimeout,clearTimeout,
    dispatchEvent(){},addEventListener(){},removeEventListener(){},
    TAI18n:{prefs:{lang:'en'},t,add:(a,b)=>Object.assign(catalog,a,b)},
    localStorage:{getItem:key=>storage.get(key)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
    fetch:async(_url,{body,signal})=>{
      const wire=JSON.parse(body),content=wire.messages.at(-1).content;
      const input=Array.isArray(content)?Object.assign({},...content.map(b=>JSON.parse(b.text))):JSON.parse(content);
      calls.push({wire,input});
      return f.respond(input,wire,signal);
    }});
  for(const script of scripts)script.runInContext(app);
  const lib=app.TAStore.emptyLibrary();
  app.TAUI={state:{lib,route:'studio',save:'saved'},editingRevision:()=>0,t,toast:text=>alerts.push(text)};
  app.TALibraryDB={database:()=>null,identity:()=>'local',revision:()=>1,clearEpoch:()=>0};
  return Object.assign(f,{app,lib,bp:app.TAWorldBlueprint,model:app.NIJANModel,batch:app.TABatchRunner});
}
function outlineReply({current,reference}){
  return reply({rows:reference.directory.slice(current.offset,current.offset+current.count)
    .map(s=>({...s,comment:'Dock '+s.slot}))});
}
function fits(f,wire,task,context){
  const report=f.app.TAModelProviders.checkRequestBudget({body:wire,protocol:'chat',task,
    capabilities:{manual:context},reasoningEffort:'none'});
  assert.ok(report.fits && report.totalTokens<=context,JSON.stringify(report));
  assert.equal(report.reservedTokens,wire.max_completion_tokens);
  return report;
}
for(const count of [177,300]){
  test('Blueprint '+count+' slots keep the full directory while preflight halves pages down to one',async()=>{
    const f=fixture(),{bp,lib,model,calls}=f;
    const p=bp.project({title:'Atlas',rows:range(count).map(slot)});
    f.respond=outlineReply;
    await bp.outline(p,lib);
    assert.equal(calls.length,Math.ceil(count/12));
    const directory=calls[0].input.reference.directory;
    assert.equal(directory.length,count);
    for(const [i,{input,wire}] of calls.entries()){
      assert.deepEqual(input.reference.directory,directory);
      assert.equal(input.current.offset,i*12);
      assert.equal(input.current.count,Math.min(12,count-i*12));
      fits(f,wire,outline,128000);
    }
    assert.deepEqual(copy(p.rows.map(r=>[r.id,r.comment])),range(count).map(i=>[i,'Dock '+(i+1)]));
    const before=copy(p),seen=[],inspect=model.inspectRequestBudget;
    model.inspectRequestBudget=(task,input,opts)=>{
      seen.push(input.current.count);return inspect(task,input,opts);
    };
    // A hard 1024-token cap allows just one slot. Every page must advance
    // exactly once, even as the unplanned tail falls below the page size.
    model.save({maxOutputTokens:1024});
    calls.length=0;
    const small=bp.project({title:'Atlas',rows:range(count).map(slot)});
    await bp.outline(small,lib);
    assert.deepEqual(seen.slice(0,4),[12,6,3,1]);assert.equal(calls.length,count);
    for(const [offset,{input,wire}] of calls.entries()){
      assert.equal(input.current.offset,offset);assert.equal(input.current.count,1);
      assert.equal(wire.max_completion_tokens,1024);assert.equal(input.reference.directory.length,count);
      fits(f,wire,outline,128000);
    }
    assert.deepEqual(copy(small.rows.map(r=>[r.id,r.comment])),range(count).map(i=>[i,'Dock '+(i+1)]));
    // A cancelled re-plan must leave the old outline intact.
    const controller=new AbortController();
    f.respond=()=>{controller.abort();return reply({rows:[{...slot(0),comment:'Discard'}]});};
    calls.length=seen.length=0;
    await assert.rejects(bp.outline(p,lib,controller.signal),{name:'AbortError'});
    assert.deepEqual(seen,[12,6,3,1]);assert.equal(calls.length,1);
    assert.equal(calls[0].input.current.count,1);assert.equal(calls[0].wire.max_completion_tokens,1024);
    assert.equal(calls[0].input.reference.directory.length,count);
    assert.deepEqual(copy(p),before);
    model.save({maxOutputTokens:65536,contextWindow:4096});
    seen.length=calls.length=0;
    await assert.rejects(bp.outline(p,lib),{code:'blueprint-budget'});
    assert.deepEqual(seen,[12,6,3,1]);assert.equal(calls.length,0);assert.deepEqual(copy(p),before);
  });
  test('Blueprint '+count+' slots reserve a full entry and trim prior context at 32K and 128K',async()=>{
    const cases=[[32768,false],[128000,false]];
    if(count===300)cases.push([32768,true]);
    for(const [window,compact] of cases){
      const f=fixture({contextWindow:window}),{bp,lib,calls,model}=f;
      const rows=range(count).map(i=>({...slot(i),state:'done',content:'航'.repeat(2400),
        ...compact?{constant:true,keys:[],comment:String(i+1),category:'',summary:'',position:'at_depth',order:0}:{}}));
      rows[count-1]=slot(count-1);
      const p=bp.project({title:'Atlas',rows});
      const initial=copy(p.rows),inspect=model.inspectRequestBudget,checks=[];
      model.inspectRequestBudget=(task,input,options)=>{
        const report=inspect(task,input,options);
        checks.push({count:input.priorEntries.length,slots:input.reference.directory.length,report});
        return report;
      };
      f.respond=()=>reply({content:'Completed.'});
      await bp.queue(p,()=>lib).run();
      const last=p.rows.at(-1);
      assert.ok(checks.every(c=>c.slots===count));
      assert.deepEqual(copy(p.rows.slice(0,-1)),initial.slice(0,-1));
      // Even the directory alone can leave less than 4096 tokens. Dropping
      // slot metadata to force a send would change the author's manuscript.
      if(count===300 && window===32768 && !compact){
        assert.equal(checks.at(-1).count,0);assert.equal(calls.length,0);
        const {report}=checks.at(-1);
        assert.ok(report.reservedTokens+report.remainingTokens<4096);
        assert.equal(last.state,'error');assert.equal(last.error,report.reason);
        assert.equal(last.content,'');continue;
      }
      assert.equal(last.content,'Completed.',last.error);
      assert.equal(calls.length,1);
      const [{wire,input}]=calls,report=fits(f,wire,entry,window);
      assert.equal(input.current.slot,count);
      assert.deepEqual(input.reference.directory.map(d=>[d.slot,d.comment]),rows.map((r,i)=>[i+1,r.comment]));
      assert.ok(report.outputTokens>=4096);
      assert.ok(input.current.safeOutputTokens<=report.outputTokens);
      assert.ok(input.priorEntries.length<count-1 || input.priorEntries.some(e=>e.summary));
      if(compact)assert.ok(checks[0].count>input.priorEntries.length);
      else assert.equal(input.priorEntries.at(-1).slot,count-1);
      assert.ok(input.priorEntries.every(e=>e.summary===rows[e.slot-1].summary || e.content===rows[e.slot-1].content));
      assert.equal(checks.at(-1).report.fits,true);
      if(window===128000){
        assert.equal(report.reservedTokens,16384);
        assert.deepEqual(input.priorEntries.map(e=>e.slot),range(count-1).map(i=>i+1));
      }else{
        const empty=checks.find(c=>!c.count && !c.report.fits);
        assert.ok(empty,'only shrink the cap after checking the directory alone');
        const preceding=checks.findLast(c=>c.count===input.priorEntries.length && !c.report.fits);
        assert.equal(report.reservedTokens,f.app.TAModelProviders.smallerEntryLimit(preceding.report));
        assert.ok(report.reservedTokens<16384);
      }
    }
  });
}

for(const [count,chars,length] of [[177,1000,150],[300,3000,100]]){
  test('Release R1 high reasoning with '+count+' slots preserves the full deep tier and every previous slot',async()=>{
    const f=fixture({reasoningEffort:'high'}),{bp,lib,calls}=f;
    const rows=range(count-1).map(i=>({...slot(i),state:'done',content:'航'.repeat(chars),summary:'摘'.repeat(length)}));
    const p=bp.project({title:'Atlas',rows:[...rows,slot(count-1)]});
    f.respond=()=>reply({content:'The end.'});
    await bp.queue(p,()=>lib).run();
    assert.equal(calls.length,1,p.rows.at(-1).error);
    const [{wire,input}]=calls;
    const report=f.app.TAModelProviders.checkRequestBudget({body:wire,protocol:'chat',task:entry,
      capabilities:{manual:128000},reasoningEffort:'high'});
    assert.ok(report.fits);assert.equal(report.reservedTokens,16384);assert.ok(report.thinkingTokens>0);
    assert.equal(wire.max_completion_tokens,16384);
    assert.deepEqual(input.priorEntries.map(e=>e.slot),range(count-1).map(i=>i+1));
    assert.ok(input.priorEntries.some(e=>!e.content));
    for(const item of input.priorEntries){
      const row=rows[item.slot-1];
      if(item.content)assert.equal(item.content,row.content);
      else assert.equal(item.summary ?? input.reference.directory[item.slot-1].summary,row.summary);
    }
  });
}

test('Release R1 an unexpectedly large request demotes the oldest full entry before dropping any slot or reply tokens',async()=>{
  const f=fixture(),{bp,lib,calls,model}=f;
  const p=bp.project({rows:[...range(3).map(i=>({...slot(i),state:'done',content:'Draft '+i})),slot(3)]});
  const inspect=model.inspectRequestBudget,checks=[];
  model.inspectRequestBudget=(task,input,options)=>{
    const report=inspect(task,input,options);
    checks.push(copy(input.priorEntries));
    return checks.length===1?{...report,fits:false,remainingTokens:-1}:report;
  };
  f.respond=()=>reply({content:'Saved'});
  await bp.queue(p,()=>lib).run();
  assert.ok(checks[0].every(e=>e.content));assert.equal(checks[1][0].summary,'S0');
  assert.deepEqual(checks[1].slice(1),checks[0].slice(1));
  assert.equal(calls[0].wire.max_completion_tokens,16384);
  const shrink=f.app.TAModelProviders.smallerEntryLimit;
  assert.equal(shrink({fits:false,reservedTokens:8192,remainingTokens:-4096,thinkingTokens:2049}),undefined);
  assert.equal(shrink({fits:false,reservedTokens:8192,remainingTokens:-4096,thinkingTokens:2048}),4096);
});

test('Release R1 preset notes, card and message log use pins, while local annotations keep their original text',async()=>{
  const f=fixture(),{app,bp,lib,model}=f;
  const pin='Only the author sees this exact local sentence.';
  const doc={...app.TAWritingReferences.fromText('Ledger',pin,'world'),id:0,edition:'1'};
  lib.characters=[{id:0,name:'Pilot',description:pin,avatarAssetId:'private-credential'}];
  const preset={...app.TAAuthoringPresets.fromEntry({comment:'Old chart',content:'An inn at the port.',keys:['Inn']},[]),id:0};
  lib.authoringPresets=[preset];
  const r=bp.row({adaptMode:'ai',instruction:'Apply '+pin});bp.attachPreset(r,preset,lib.characters[0]);
  const p=bp.project({title:'Ledger',cardId:0,materials:[bp.selectDocument(doc,'verbatim')],rows:[r]});
  f.respond=()=>reply({summary:'Done',adaptedContent:'Inn at the port.',adaptedKeys:['Inn'],notes:''});
  await bp.queue(p,()=>lib).run();
  assert.equal(p.rows[0].state,'done',p.rows[0].error);assert.equal(p.rows[0].instruction,'Apply '+pin);
  assert.equal(f.calls[0].input.instruction,'Apply [[QV_PIN:1]]');assert.equal(f.calls[0].input.card.description,'[[QV_PIN:1]]');
  const log=app.TASystemMessages.create(),record=model.history().at(-1);
  assert.equal(record.task,'preset:adapt');assert.ok(record.scope.includes('Apply [[QV_PIN:1]]'));
  assert.equal(log.task(record).scope,record.scope);
  const captured=JSON.stringify([f.calls,model.history(),log.list(),app.TACreationRecords.portable(record)]);
  assert.ok(!captured.includes(pin));assert.doesNotMatch(captured,secrets);
  bp.save(p);assert.equal(bp.load().rows[0].instruction,'Apply '+pin);
});

test('Release R1 outline recovery and the system log retain only masked references across a length stop',async()=>{
  const f=fixture(),{app,bp,lib,model}=f,pin='This entire original sentence stays in the manuscript.';
  const doc={...app.TAWritingReferences.fromText('Ledger',pin,'world'),id:0,edition:'1'};
  lib.characters=[{id:0,name:'Pilot',description:pin,avatarAssetId:'private-credential'}];
  const p=bp.project({overview:pin,cardId:'0',materials:[bp.selectDocument(doc,'verbatim')],rows:range(5).map(slot)});
  f.respond=input=>reply('{"rows":['+JSON.stringify(input.reference.directory[0])+',{"comment":"cut','length');
  await assert.rejects(bp.outline(p,lib),{code:'incomplete-output'});
  const record=model.history().at(-1);
  assert.equal(p.outlinePending.offset,1);assert.equal(record.recovery.context.card.description,'[[QV_PIN:1]]');
  assert.equal(record.recovery.context.reference.overview,'[[QV_PIN:1]]');
  const captured=JSON.stringify([f.calls,p.outlinePending,record,app.TACreationRecords.portable(record),
    app.TASystemMessages.create().task(record)]);
  assert.ok(!captured.includes(pin));assert.doesNotMatch(captured,secrets);
  bp.save(p);assert.equal(bp.load().materials[0].parts[0].text,pin);
});

test('12-slot blueprint protects local and locked rows from outline edits, application and undo',async()=>{
  const f=fixture(),{bp,app,lib,calls}=f;
  const text='  Ferry toll.\r\n\r\n  Silver token only.  \r\n';
  const doc={...app.TAWritingReferences.fromText('Ferry',text,'world'),id:0,edition:'1'};
  lib.characters=[{id:0,name:'Pilot'}];lib.writingReferences=[doc];
  const p=bp.project({title:'Ledger',cardId:'0',rows:range(12).map(slot),materials:[bp.selectDocument(doc,'verbatim')]});
  Object.assign(p.rows[0],{source:'verbatim',referenceId:'0'});
  Object.assign(p.rows[1],{locked:true,state:'done',content:'Manual.'});
  const original=copy(p);
  f.respond=input=>reply({rows:input.reference.directory.map((row,i)=>i?row:{...row,source:'preset'})});
  await assert.rejects(bp.outline(p,lib),/source/);
  assert.deepEqual(copy(p),original);
  f.respond=outlineReply;await bp.outline(p,lib);
  assert.deepEqual(copy(p.rows.slice(0,2)),original.rows.slice(0,2));
  f.respond=({current})=>reply({content:'Body '+current.slot});
  await bp.queue(p,()=>lib).run();
  assert.deepEqual(calls.slice(2).map(c=>c.input.current.slot),range(10).map(i=>i+3));
  assert.ok(!JSON.stringify(calls).includes('Silver token only'));
  assert.equal(p.rows[0].content,text);assert.ok(p.rows[0].locked);
  const changes=[];
  app.TAHistory={commitWorks:async(next,works,options)=>{
    assert.ok(options.recordChanges);
    changes.push(works.map(([kind,row])=>[kind,row.id]));
    Object.assign(lib,next);
  }};
  const receipt=await bp.commit(p,{bind:'replace'});
  assert.equal(lib.worldBooks.length,1);assert.equal(lib.characters[0].embeddedBookId,receipt.bookId);
  const added=lib.worldBooks[0].entries;
  assert.equal(added.length,12);assert.equal(new Set(added.map(e=>e.id)).size,12);
  assert.deepEqual(copy(added.slice(0,2).map(e=>[e.content,e.locked])),[[text,true],['Manual.',true]]);
  await bp.undo(receipt);
  assert.equal(changes.length,2);
  assert.deepEqual(copy(changes[0]),[['characters',0]]);
  assert.deepEqual(copy(changes[1]),[['worldBooks',receipt.bookId],['characters',0]]);
  assert.equal(lib.worldBooks.length,0);assert.equal(lib.characters[0].embeddedBookId,undefined);
});

test('60-slot blueprint resumes from its own serialized checkpoint and keeps pins masked across two history rotations',async()=>{
  const first=fixture(),{app,bp,lib,model,storage}=first;
  const pin='Only the author sees this exact local sentence.';
  const doc={...app.TAWritingReferences.fromText('Ledger',pin,'world'),id:0,edition:'1'};
  lib.characters=[{id:0,name:'Pilot',description:pin,avatarAssetId:'private-credential'}];
  const p=bp.project({title:'Ledger',cardId:0,materials:[bp.selectDocument(doc,'verbatim')],rows:range(60).map(slot)});
  p.config={apiKey:'private-credential'};p.rows[0].image='data:image/png;base64,AAAA';
  p.rows[1].instruction=pin;
  first.respond=outlineReply;await bp.outline(p,lib);
  assert.deepEqual(first.calls.map(c=>c.input.current.offset),[0,12,24,36,48]);
  const q=bp.queue(p,()=>lib,()=>bp.save(p));
  first.respond=({current},_wire,signal)=>{
    if(current.slot===1)return reply('{"content":"The light is on. Cut','length',8192);
    if(current.slot===27){q.stop();signal.throwIfAborted();}
    return reply({content:'Body '+current.slot});
  };
  await q.run();
  assert.equal(p.rows[0].pendingText.partialContent,'The light is on.');
  assert.equal(p.rows[26].state,'idle');assert.equal(p.rows.filter(r=>r.state==='done').length,25);
  assert.ok(!model.history().some(r=>r.id===p.rows[0].pendingText.recordId));
  for(const i of [1,8])bp.edit(p.rows[i],'Handwritten '+i);
  for(const i of [2,9])p.rows[i].locked=true;
  bp.save(p);
  const before=copy(p.rows.slice(1,26)),serialized=storage.get(bp.key);
  assert.doesNotMatch(serialized,secrets);
  const fresh=fixture({},new Map([[bp.key,serialized]]));
  fresh.lib.characters=copy(lib.characters);
  const restored=fresh.bp.load(),queue=fresh.bp.queue(restored,()=>fresh.lib,()=>fresh.bp.save(restored));
  assert.deepEqual(copy(restored.rows.slice(1,26)),before);assert.equal(fresh.calls.length,0);
  fresh.respond=()=>reply('{"continuation":"The light is on. Fog rolls in. Cut','length',4096);
  await queue.continueEntry('0');
  const pending=restored.rows[0].pendingText;
  assert.equal(pending.partialContent,'The light is on. Fog rolls in.');
  fresh.respond=({current})=>reply({content:'Body '+current.slot});
  await queue.run();
  assert.deepEqual(fresh.calls.slice(1).map(c=>c.input.current.slot),range(34).map(i=>27+i));
  assert.ok(!fresh.model.history().some(r=>r.id===pending.recordId));
  assert.deepEqual(copy(restored.rows.slice(1,26)),before);
  fresh.respond=()=>reply({continuation:'Fog rolls in. Dawn.',done:true});
  await queue.continueEntry(0);
  assert.equal(restored.rows[0].content,'The light is on. Fog rolls in. Dawn.',restored.rows[0].error);
  assert.ok(!restored.rows[0].pendingText);
  assert.equal(fresh.bp.health(fresh.bp.load(),fresh.lib).unfinished,0);
  assert.deepEqual(fresh.calls.filter(c=>c.input.tailAnchor).map(c=>c.input.tailAnchor),
    ['The light is on.','The light is on. Fog rolls in.']);
  assert.equal(first.calls[6].input.current.instruction,'[[QV_PIN:1]]');
  for(const {input,wire} of [...first.calls,...fresh.calls]){
    assert.equal(input.card.description,'[[QV_PIN:1]]');
    assert.equal(input.reference.directory.length,60);
    assert.ok(!JSON.stringify(wire).includes(pin));
    assert.doesNotMatch(JSON.stringify(wire),secrets);
  }
  const final=fresh.storage.get(bp.key);
  assert.doesNotMatch(final,secrets);
  restored.rows[0].content='data:image/png;base64,AAAA';
  assert.throws(()=>fresh.bp.save(restored),/图片/);
  assert.equal(fresh.storage.get(bp.key),final);
});

test('177-entry paired review confirms once, restores, switches writer and splits only the failed group',async()=>{
  const profiles=['A','B'].map((id,i)=>({id,name:id,config:{...config,model:'writer-'+id,maxOutputTokens:i?16384:8192}}));
  const f=fixture({active:'A',profiles}),{app,lib,model,batch,calls}=f;
  const card={id:0,name:'Pilot',description:'Old pier.',lockedFields:['name']};
  const book={id:'0',name:'Atlas',entries:range(177).map(id=>({id,locked:id===1,comment:'Pier '+id,
    content:'Dock '+id+'. '+(id?'Water. '.repeat(152):'Blue stripe. '+'Tide. '.repeat(1800))}))};
  lib.characters=[card];lib.worldBooks=[book];
  const original=copy(book);
  const selection={cardId:'0',bookId:0,entries:null,profileId:'A',note:'Reconcile the docks',
    writeScope:{cardFields:['description','name'],entryIds:range(176).map(String),allowAddEntries:false}};
  const manuscripts=app.TAPairReview.manuscripts(card,book,null,false,selection.writeScope);
  const input={...manuscripts,intent:'revise',instruction:selection.note,language:'en'};
  const api=app.TAPairBatchPanel,budget=model.outputBudget('pair-review','A');
  assert.equal(batch.shouldBatchPair(input,budget),true);
  assert.equal(api.wants(selection,input),true);
  const group=(title,entryIds,cardFields=[])=>({title,rationale:'Check',cardFields,entryIds,allowAddEntries:false});
  const raw={summary:'Tide',groups:[group('Focus',['0'],['name','description']),
    group('Docks',[...range(175),176]),group('Optional',[175])]};
  const {filtered,groups}=batch.planPairBatches(input,raw,budget);
  assert.deepEqual(copy(filtered.map(v=>v.reason)),['locked','duplicate','locked','scope']);
  assert.ok(groups.length>3 && groups[1].entryIds.length>1);
  assert.ok(groups.every(g=>g.estimatedTokens<=g.safeOutputTokens));
  const approved=range(175).filter(i=>i!==1);
  assert.deepEqual(copy(groups.flatMap(g=>g.entryIds)),[...approved,175]);
  let s={libraryIdentity:'local',writingSelections:[],pairSelection:selection,plans:[]};
  const host=()=>({s,persist:()=>true,refresh(){},sessionGuidance:()=>({}),
    execute:async(_,op)=>op(new AbortController().signal,()=>true)});
  const act=(key,value)=>api.act(s.pairSelection,host(),key,value);
  f.respond=()=>reply(raw);
  await api.plan(selection,input,'A',[],host().execute,()=>true,host().persist,s);
  assert.equal(selection.batch.snapshot.status,'awaiting_confirm');
  assert.equal(calls.length,1);assert.match(calls[0].wire.messages[0].content,/pair-review:plan/);
  await act('toggle',{id:groups.at(-1).id,enabled:false});
  assert.equal(calls.length,1);assert.equal(s.plans.length,0);
  const success=({writeScope})=>reply({summary:'Tide.',suggestions:[{title:'Align',advice:'Review',
    sources:[{target:'character',id:'0',field:'description',quote:'Old pier.'}],
    changes:[...writeScope.cardFields.map(field=>({target:'character',id:0,field,value:'New pier.'})),
      ...writeScope.entryIds.map(id=>({target:'entry',id:String(id),field:'content',
        ...id===0?{patches:[{find:'Blue stripe.',replace:'White stripe.'}]}:{value:'Revised '+id}}))]}]});
  f.respond=data=>data.writeScope.entryIds.includes(0)?success(data):reply('{"suggestions":[','length',4096);
  await act('confirm');
  assert.equal(selection.batch.snapshot.status,'failed',JSON.stringify(f.alerts));
  // Every enabled group now runs even after a truncated reply. Only the
  // first succeeds, so all remaining groups must be independently recoverable.
  const initial=groups.length; // planning + all except the disabled last group
  assert.equal(calls.length,initial);
  assert.deepEqual(calls.slice(1).flatMap(c=>c.input.writeScope.entryIds),approved);
  assert.deepEqual(copy(selection.batch.snapshot.groups.slice(1,-1).map(g=>g.status)),Array(initial-2).fill('failed'));
  const first=copy(s.plans[0].operations),failed=selection.batch.snapshot.groups[1];
  assert.equal(failed.status,'failed');assert.equal(first.length,2);
  assert.equal(first[0].after,'New pier.');
  assert.equal(first[1].after,original.entries[0].content.replace('Blue stripe.','White stripe.'));
  assert.doesNotMatch(JSON.stringify(selection.batch),secrets);
  s=copy(s);s.pairSelection.profileId='B';
  await act('retry',failed.id);
  assert.equal(calls.length,initial+1);assert.equal(calls.at(-1).wire.model,'writer-B');
  assert.deepEqual(calls[initial].input.writeScope,calls[2].input.writeScope);
  assert.deepEqual(copy(s.plans[0].operations),first);
  f.respond=success;await act('split',failed.id);
  assert.equal(calls.length,initial+3);
  assert.equal(s.pairSelection.batch.snapshot.status,'failed');
  await act('retryFailed');
  const {snapshot}=s.pairSelection.batch;
  assert.equal(snapshot.status,'completed',JSON.stringify([s.pairSelection.batch.error,f.alerts]));
  assert.equal(snapshot.groups.at(-1).enabled,false);
  const repairs=calls.slice(initial+1),halves=repairs.slice(0,2).map(c=>c.input.writeScope.entryIds);
  assert.deepEqual(halves.flat(),copy(failed.entryIds));assert.ok(Math.abs(halves[0].length-halves[1].length)<=1);
  assert.ok(repairs.every(c=>c.wire.model==='writer-B' && c.wire.max_completion_tokens===16384 &&
    c.input.batch.safeOutputTokens===model.outputBudget('pair-review','B').safeOutputTokens));
  for(const c of calls)assert.deepEqual(c.input.book,calls[0].input.book);
  assert.deepEqual([calls[1],...repairs].flatMap(c=>c.input.writeScope.entryIds),approved);
  const [preview]=s.plans;
  assert.equal(s.plans.length,1);assert.deepEqual(copy(preview.operations.slice(0,2)),first);
  assert.deepEqual(copy(preview.operations.slice(1).map(op=>op.entryId)),approved);
  assert.deepEqual(copy(preview.operations.slice(2).map(op=>op.after)),approved.slice(1).map(id=>'Revised '+id));
  assert.deepEqual(book,original);assert.equal(card.description,'Old pier.');
  const receipt=app.NIJANAI.commit(lib,preview);
  assert.equal(card.description,'New pier.');assert.equal(book.entries[0].content,first[1].after);
  for(const id of [1,175,176])assert.deepEqual(book.entries[id],original.entries[id]);
  app.NIJANAI.undo(lib,receipt,preview);
  assert.deepEqual(book,original);assert.equal(card.description,'Old pier.');assert.deepEqual(f.alerts,[]);
});

function creation(f,kind,settings,initial){
  const {app,lib}=f,batchId='stage';
  const s=initial??{creationBatchId:batchId,plans:[],adaptive:{[kind]:{enabled:true,...settings}}};
  const controller=new AbortController(),writes=[],checkpoints=[];
  const inputs={brief:'Atlas',modules:[kind]};
  app.TAStudioDrafts.keep=async(plan,update,guard)=>{
    assert.ok(guard.active());
    plan.draftRevision='revision-'+plan.adaptive.step;
    writes.push(copy(plan));
  };
  const run=()=>{
    const staged=app.NIJANCreation.stageDrafts(lib,s.plans,[kind]);
    const host={s,inputs,batchId,...staged,enabled:true,signal:controller.signal,lib:()=>lib,
      draftGuard:active=>({active}),refresh(){},persist(){checkpoints.push(copy(s));return true;}};
    return app.TACreationAdaptive.run({modules:[kind],active:()=>!controller.signal.aborted,settle(){},
      contextFor:()=>({...inputs,previousDrafts:staged.previousDrafts,created:staged.created,
        reference:{card:{name:'Guide',description:'海'.repeat(1500)}}})},host);
  };
  return {s,run,controller,writes,checkpoints};
}
test('60-entry adaptive creation salvages a prefix, halves 4/2/1, then grows again without replacing local edits',async()=>{
  const f=fixture(),a=creation(f,'world',{count:60,length:'short'});
  const titles=range(60).map(i=>'Bay '+i);
  const passage=comment=>({comment,keys:[comment],content:'Near '+comment});
  const full=({worldBatch})=>reply({world:{name:'Atlas',entries:worldBatch.titles.map(passage)}});
  f.respond=({worldOutline,worldBatch})=>{
    if(worldOutline){
      const {offset,count}=worldOutline;
      return reply({name:'Atlas',rows:titles.slice(offset,offset+count)});
    }
    const rows=worldBatch.count===4?worldBatch.titles.slice(0,2).map(t=>JSON.stringify(passage(t))+',').join(''):'';
    return reply('{"world":{"name":"Atlas","entries":['+rows+'{"comment":"Cut','length',8192);
  };
  assert.equal((await a.run()).paused,true);
  assert.deepEqual(f.calls.slice(0,5).map(({input:{worldOutline:o}})=>[o.offset,o.count,o.existing.length]),
    range(5).map(i=>[i*12,12,i*12]));
  assert.deepEqual(f.calls.slice(5).map(c=>c.input.worldBatch.count),[4,2,1]);
  assert.equal(a.writes.length,1);assert.equal(a.writes[0].adaptive.cursor,2);
  const state=a.checkpoints.at(-1),old=state.plans[0],result=copy(old.result);
  result.world.entries[0].content='Handwritten shore.';
  const edited=f.app.NIJANCreation.editDraft(f.lib,old,result),prior=edited.operations[0].value.entries;
  edited.lockedEntryIds=[prior[1].id];state.plans=[edited];
  const fresh=fixture(),b=creation(fresh,'world',{},copy(state));
  assert.equal(fresh.calls.length,0);
  fresh.respond=full;
  const outcome=await b.run();
  assert.deepEqual(copy(outcome.issues),[]);
  const batches=fresh.calls.map(c=>c.input.worldBatch);
  assert.deepEqual(batches.slice(0,4).map(r=>r.count),[1,2,3,4]);
  assert.deepEqual(batches.flatMap(r=>r.titles),titles.slice(2));
  assert.deepEqual(fresh.calls.map(c=>c.input.append.existing.length),batches.map(r=>r.offset));
  assert.doesNotMatch(JSON.stringify(fresh.calls),/Handwritten shore|Near Bay/);
  assert.equal(b.writes.length,batches.length);
  for(const [i,plan] of b.writes.entries()){
    assert.deepEqual(plan.operations[0].value.entries.slice(0,2),copy(prior));
    assert.equal(plan.adaptive.cursor,batches[i].offset+batches[i].count);
  }
  const last=b.writes.at(-1);
  assert.deepEqual(last.result.world.entries.map(r=>r.comment),titles);
  assert.deepEqual(last.lockedEntryIds,copy(edited.lockedEntryIds));
  assert.equal(last.adaptive.done,true);assert.doesNotMatch(JSON.stringify(b.checkpoints.at(-1)),secrets);
});

for(const [maxOutputTokens,perPass] of [[32768,2],[4096,1]]){
  test('12 alternate greetings in '+(12/perPass)+' batches preserve staged drafts, locks and static cache blocks after restart',async()=>{
    const settings={protocol:'anthropic',maxOutputTokens};
    const f=fixture(settings),a=creation(f,'character',{alternateCount:12,includeInstructions:true});
    const greetings=range(12).map(n=>'Arrival '+n);
    const respond=({characterPass:{pass,offset,count}})=>{
      const character=pass===1?{name:'Pilot',description:'East gate.',scenario:'Old pier.'}:
        pass===2?{first_mes:'Welcome.',mes_example:'The bell.'}:
        pass===3?{alternate_greetings:greetings.slice(offset,offset+count)}:
          {system_prompt:'Guide.',post_history_instructions:'Keep watch.'};
      return Response.json({content:[{type:'text',text:JSON.stringify({character})}],stop_reason:'end_turn'});
    };
    f.respond=input=>{
      if(input.characterPass.pass===3 && input.characterPass.offset===0)a.s.adaptive.character.progress.status='paused';
      return respond(input);
    };
    const outcome=await a.run();
    assert.equal(outcome.paused,true,JSON.stringify(outcome));
    const state=a.checkpoints.at(-1),previous=state.plans[0],edited=copy(previous.result);
    edited.character.description='Author revision.';edited.character.alternate_greetings[0]='Personal greeting.';
    state.plans=[f.app.NIJANCreation.editDraft(f.lib,previous,edited)];
    state.plans[0].lockedFields=['first_mes','description'];
    const fresh=fixture(settings),b=creation(fresh,'character',{},copy(state));
    assert.equal(fresh.calls.length,0);
    fresh.respond=respond;
    const completed=await b.run();
    assert.deepEqual(copy(completed.issues),[]);
    const calls=f.calls.concat(fresh.calls),writes=a.writes.concat(b.writes);
    assert.equal(writes.length,calls.length);
    const passes=calls.map(c=>c.input.characterPass);
    assert.deepEqual(passes.map(p=>p.pass),[1,2,...Array(12/perPass).fill(3),4]);
    assert.deepEqual(passes.filter(p=>p.pass===3).map(p=>[p.offset,p.count]),
      range(12/perPass).map(i=>[i*perPass,perPass]));
    for(const [i,{wire}] of calls.entries()){
      const [stable,dynamic]=wire.messages[0].content;
      assert.equal(stable.cache_control.type,'ephemeral');assert.equal(dynamic.cache_control,undefined);
      const fixed=JSON.parse(stable.text),tail=JSON.parse(dynamic.text);
      assert.equal(fixed.characterPass,undefined);assert.equal(tail.currentDraft,undefined);
      assert.deepEqual(tail.characterPass,passes[i]);
      if(i){
        // Only written fields and the materialized version belong in the
        // prefix. The editor's empty placeholders must stay out of the pass.
        const expected={name:'Pilot',description:i>=3?'Author revision.':'East gate.',
          scenario:'Old pier.',character_version:'1.0.0'};
        if(i>=2)Object.assign(expected,{first_mes:'Welcome.',mes_example:'The bell.'});
        if(i>=3)expected.alternate_greetings=['Personal greeting.',...greetings.slice(1,(i-2)*perPass)];
        assert.deepEqual(fixed.currentDraft,expected);
      }
      assert.equal(writes[i].adaptive.cursor,i+1);
    }
    greetings[0]='Personal greeting.';
    const last=writes.at(-1);
    assert.deepEqual(last.result.character.alternate_greetings,greetings);
    assert.equal(last.result.character.description,'Author revision.');
    assert.equal(last.result.character.first_mes,'Welcome.');
    assert.deepEqual(last.lockedFields,['first_mes','description']);
    assert.equal(last.result.character.system_prompt,'Guide.');
    assert.equal(last.result.character.post_history_instructions,'Keep watch.');
    assert.equal(last.adaptive.done,true);
    assert.equal(new Set(writes.map(p=>p.operations[0].value.id)).size,1);
  });
}

test('16A–16C blueprint, drafting, review and budget captions retain every placeholder in six languages',()=>{
  const {catalog}=fixture();
  const keys=[
    '蓝图模式建新世界书','按蓝图扩写新条目','暂未开放（重构中）','蓝图模式正在重构，将在后续版本重新开放。',
    '简洁视图','高级视图','触发、注入与写法','回到蓝图工作台','在系统消息中心查看','继续续写','续写蓝图条目',
    '已保留本段正文，可继续续写。','bp.options','bp.bytes','bp.cache','bp.partial','bp.tailAnchor',
    'bp.unsupportedFields','bp.invalidFields','bp.progress','bp.saved','bp.expand','bp.totals','bp.unfinished',
    '分批创作世界书','分阶段创作角色卡','启用分批写作','目标条目数（6–60）','备用开场数（0–12）',
    '生成系统和历史后指令','先列目录，再分批写入草稿。截断时自动缩小批次。',
    '依次写骨架、主开场和对话、备用开场及可选指令。','每批单独请求并保存。已分批的模块不再额外接力润色。',
    '重试本阶段','继续剩余批次','跳过本批并继续','单条仍被截断，请降低密度或重试。','转为 AIMD 分批续写',
    '分批规划精修','等待确认分组','确认并分批执行','放弃本次规划','等待执行','执行中','已暂停','已停止',
    '本批失败','重试本批','折半拆批重试','允许新增条目','规划联合精修分组','pair.batchHint','pair.batchOffHint','pair.batchFilter','pair.batchCost',
    '本批已跳过','跳过本批','重新执行本批','本批补充说明（可留空）','按以上设置重试','按以上设置折半重试',
    '继续未完成批次','重试全部失败批','pair.batchCounts','调整模型重试','减半批量重试',
    '可先采纳其他批次的修改。请保留下方预览，直到补救结束。放弃规划会移除分组，已生成的预览仍会保留。',
    '接口拒绝了所选安全阈值，已改用仅拦截高风险内容的设置重试。',
    '手动设置','接口目录上报','本会话实测上限','保守默认值','创作长卡时，优先选择上下文窗口充足、单次输出较长且支持分批续写的模型。',
    'model.batchBudget','model.observedPeak','model.estimatedPeak','本会话截断估算（无用量）','继续生成剩余目录','bp.outlinePending',
    '蓝图或目标已变化，请重新生成目录。',
    '本次规划的修改要求','修改要求已变化，请放弃本次规划后重新规划。','清除分批断点','部分条目未写入，请检查重复标题后继续。',
    '草稿缺少分批断点，无法安全续写。请另起一稿、定向改稿或清除断点。'
  ];
  const placeholders=text=>text.match(/\{\{[^{}]+\}\}|\{[A-Za-z_]\w*\}/g)?.sort() || [];
  assert.deepEqual(placeholders(catalog['pair.batchOffHint'].zh),['{count}']);
  for(const key of keys){
    const row=catalog[key];
    assert.ok(row,key);
    for(const locale of ['zh','en','ja','ru','ko','th']){
      assert.ok(row[locale]?.trim(),key+' / '+locale);
      assert.deepEqual(placeholders(row[locale]),placeholders(row.zh),key+' / '+locale);
    }
  }
});
