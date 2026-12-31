import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const plain=value=>JSON.parse(JSON.stringify(value));
const config={baseUrl:'https://example.invalid/v1',model:'fixture',key:'fixture-only-credential',protocol:'chat'};
const storage=new Map([['nijan-model',JSON.stringify(config)]]);
const app=vm.createContext({structuredClone,crypto:webcrypto,TextEncoder,TextDecoder,URL,Blob,Date,performance,
  Response,ReadableStream,AbortController,DOMException,Uint8Array,Uint32Array,DataView,btoa,atob,setTimeout,clearTimeout,
  localStorage:{getItem:k=>storage.get(k) ?? null,setItem:(k,v)=>storage.set(k,v)}});
for(const name of ['prompt-presets','formats','store','text-analysis','context-tools','entry-impact','library-actions','creation','creation-output',
  'writing-references','work-outcomes','creative-batch','record-edits','creation-records','work-backup','context-assembler','pair-review',
  'authoring-preview','linked-review','organize','ai-tasks','world-sync','png','st-bundle','st-sync-merge','st-pack',
  'model-providers','model']){
  vm.runInContext(readFileSync(new URL('../js/'+name+'.js',import.meta.url),'utf8'),app,{filename:name});
}
const {TAWritingReferences:core,TAWritingSourceSession:sources,NIJANAI:ai,TAStore:store,TAFormats:formats}=app;
const original='上官醺披着墨色斗篷，腰间系着银铃。\r\n  '+('风过港口，她的发尾掠过肩头。'.repeat(220))+'\n仅此原稿可见的末行。';
const substitutions=[{from:'上官',to:'缩写'},{from:'上官醺',to:'克拉拉'}];
function selection(priority='verbatim',overrides={}){
  const doc={...core.fromText('外貌',original),id:0,edition:'one'};
  const keys=doc.parts.map(p=>p.key);
  const prior=sources.select(doc,keys,{priority,replacements:substitutions});
  return sources.select(doc,keys,{...prior,...overrides});
}
function materialize(kind,value,selections,modules=[kind],context={}){
  const lib=store.emptyLibrary(),result={[kind]:value};
  const plan={...ai.proposal(lib,'create:'+kind,result),batchId:'work',result,
    creationInput:{writingSelections:sources.snapshot(selections),modules}};
  sources.restorePins(plan,plan.creationInput,context);
  const receipt=ai.commit(lib,plan);
  return {plan,work:receipt.operations[0].value,lib};
}
function library(){
  const lib=store.emptyLibrary(),card={id:0,name:'Clara',description:'The ferry leaves at noon.',scenario:'On board.',
    embeddedBookId:'0',lockedFields:['description']};
  const entry={id:0,stUid:0,comment:'Pier',keys:['ferry'],content:'The ferry arrives at dusk.',locked:true};
  const book={id:0,name:'Harbor',entries:[entry,{id:1,comment:'Market',content:'Closed on Sunday.',keys:[]}]};
  lib.characters=[card];lib.worldBooks=[book];
  return {lib,card,book,entry};
}

test('replacement is literal, longest-first and non-cascading, with exact Unicode residue offsets',()=>{
  assert.equal(core.replaceNames('A B AA A+',[{from:'A',to:'B'},{from:'B',to:'C'},{from:'AA',to:'D'},{from:'A+',to:'$&'}]),'B C D $&');
  const text=core.replaceNames('🌙上官醺，上官。',substitutions);
  assert.equal(text,'🌙克拉拉，缩写。');
  assert.deepEqual(plain(core.scanOldNames('🌙上官醺',substitutions)),[
    {from:'上官醺',start:2,end:5},{from:'上官',start:2,end:4}]);
  const legacy=selection();delete legacy.priority;
  assert.equal(core.priority(legacy),'normal');
  for(const bad of [{priority:'unknown'},{targetSlot:0},{replacements:[{from:'a',to:false}]},{patchedText:17}])
    assert.equal(sources.valid([{...selection(),...bad}]),false);
});

test('complete plain text pins keep surrounding line breaks and never include discarded sections',()=>{
  const raw='\r\n  First $&.  \r\n\r\n\tLast.  \r\n \r\n';
  const selectAll=body=>{
    const doc={...core.fromText('Passages',body),id:0,edition:'0'};
    return sources.select(doc,doc.parts.map(p=>p.key),{priority:'verbatim'});
  };
  const row=selectAll(raw);
  assert.equal(row.parts.length,2);
  assert.equal(core.pinText(sources.snapshot([row])[0]),raw);
  const hero=materialize('character',{name:'Pilot',description:'[[QV_PIN:1]]'},[row]);
  assert.equal(hero.work.description,raw);
  const headed=selectAll('# First\r\nFirst\r\n\r\n# Last\r\nLast');
  assert.equal(core.pinText(headed),'First\n\nLast');
  const doc={...core.fromText('Selection','First.\r\n\r\nDiscarded.\r\n\r\nLast.'),id:'0',edition:'0'};
  const partial=sources.select(doc,[doc.parts[0].key,doc.parts[2].key],{priority:'verbatim'});
  assert.equal(core.pinText(partial),'First.\n\nLast.');
});

test('3000+ characters are restored verbatim after a real mocked request, including CRLF, spacing and punctuation',async()=>{
  const row=selection(),body=original.replace('上官醺','克拉拉'),token='[[QV_PIN:1]]';
  assert.ok(original.length>=3000);
  const input=app.NIJANCreation.context({brief:'New manuscript',modules:['character'],writingSelections:[row]},
    {currentDraft:{name:'Clara',description:body},previousDrafts:{character:{name:'Clara',description:body}},created:{world:{name:'Port'}}});
  const wire=input.writingReferences[0];
  assert.equal(wire.placeholder,token);assert.ok(wire.excerpts[0].text.length<=200);
  assert.doesNotMatch(JSON.stringify(sources.maskPins({pinnedVerbatim:[row]})),/仅此原稿可见/);
  assert.ok(wire.excerpts[0].text.includes('克拉拉'));
  let sends=0;
  app.fetch=async(_url,request)=>{
    sends++;
    const payload=JSON.parse(request.body);
    assert.equal(typeof payload.messages.at(-1).content,'string');
    assert.ok(payload.messages[0].content.includes('禁止重写'));
    assert.ok(payload.messages.at(-1).content.includes(token));
    assert.doesNotMatch(request.body,/仅此原稿可见|上官醺|replacements|patchedText/);
    const content=JSON.stringify({character:{name:'克拉拉',description:'首段。\n'+token+'\n末段。'}});
    return new Response(JSON.stringify({choices:[{message:{content},finish_reason:'stop'}]}),{headers:{'content-type':'application/json'}});
  };
  const draft=await app.NIJANModel.runTask('create:character',input,{writingSelections:[row]});
  assert.equal(sends,1);assert.equal(input.currentDraft.description,body);
  const {work,plan}=materialize('character',draft.character,[row]);
  assert.equal(work.description,'首段。\n'+body+'\n末段。');
  assert.equal(plan.result.character.description,work.description);
  assert.deepEqual(plain(plan.pinWarnings),[]);
  const missing=materialize('character',{name:'克拉拉',description:'上官醺的旧称。'},[row]);
  assert.equal(missing.work.description,'上官醺的旧称。\n\n'+body);
  assert.equal(missing.plan.pinWarnings[0].from,'上官醺');
});

test('pin placement is deterministic for combined and single works, with no nested marker expansion',()=>{
  const row=selection(),other={...selection('verbatim',{targetSlot:'world:new-entry'}),id:'b',name:'服饰',
    parts:[{key:'other',label:'衣着',text:'克拉拉的外套上绣着 [[QV_PIN:1]] 与 $&。'}]};
  const both=['character','world'],items=[row,other],body=core.pinText(row),text=core.pinText(other);
  const {work:card}=materialize('character',{name:'克拉拉',description:'[[QV_PIN:1]][[QV_PIN:1]][[QV_PIN:2]]'},items,both);
  assert.equal(card.description,body);
  const base={name:'Harbor',entries:[{comment:'Market',content:'Closed on Sunday.'}]};
  const {work:book,plan}=materialize('world',base,items,both,{created:{character:card}});
  assert.equal(book.entries.length,2);const inserted=book.entries[1];
  assert.equal(inserted.content,text);assert.equal(inserted.locked,true);assert.ok(inserted.keys.includes('克拉拉'));
  assert.deepEqual(plain(plan.lockedEntryIds),[inserted.id]);
  const existing=materialize('world',{name:'Only',entries:[{comment:'C',keys:['old'],content:'[[QV_PIN:1]]'}]},[row]);
  assert.equal(existing.work.entries.length,1);assert.equal(existing.work.entries[0].content,body);
  assert.equal(existing.work.entries[0].locked,true);assert.ok(existing.work.entries[0].keys.includes('克拉拉'));
  const onlyCard=materialize('character',{name:'克拉拉'},[other]);
  assert.equal(onlyCard.work.description,text);
});

test('editing a masked field restores only its own passages and leaves other placements and quoted markers untouched',()=>{
  const a=selection(),b={...selection(),id:1,parts:[{key:'coat',label:'Coat',text:'The $& coat says [[QV_PIN:1]].'}]};
  const inputs={modules:['character'],writingSelections:[a,b]},virtual=store.emptyLibrary();
  const batch=app.TACreativeBatch,c=app.NIJANCreation,first=batch.plan(virtual,'character',
    {character:{name:'Clara',description:'Port [[QV_PIN:1]]',personality:'Coat [[QV_PIN:2]]'}},
    {},{inputs,batchId:'b'});
  const revised=batch.plan(virtual,'character',{character:{name:'Clara',description:'Dusk [[QV_PIN:1]]'}},
    {},{inputs,batchId:'b',previous:first});
  const work=revised.operations[0].value,body=core.pinText(a),coat=core.pinText(b);
  assert.equal(work.description,'Dusk '+body);
  assert.equal(work.personality,'Coat '+coat);
  const edit=after=>{
    const view=structuredClone(virtual),context={instruction:'Change setting',
      targets:[{target:'character',id:work.id,fields:['personality'],value:work}]};
    return c.refinePlan(view,revised,{changes:[{target:'character',id:work.id,fields:{personality:after}}]},context).plan;
  };
  for(const [answer,expected] of [['Keep [[QV_PIN:2]]','Keep '+coat],['Keep','Keep\n\n'+coat]]){
    const next=edit(answer);
    assert.equal(next.operations[0].value.description,work.description);
    assert.equal(next.operations[0].value.personality,expected);
    assert.equal(next.draftDiff[0].after,expected);
    assert.equal(next.result.character.personality,expected);
  }
  assert.equal(work.personality,'Coat '+coat);
});

test('oversize local pins do not consume the model budget or overwrite zero IDs in the masked projection',()=>{
  const huge='长文'.repeat(180000)+' 尾声仅在本机';
  const row={...selection(),parts:[{key:'a',label:'Long',text:huge}]};
  const specimen={id:'0',name:'Pilot',description:huge};
  const source={id:0,name:'Tide',entries:[{id:'0',comment:'Harbor',content:huge}]};
  const context={reference:{book:null,card:specimen},currentDraft:specimen,
    targets:[{id:'0',fields:['description'],value:specimen}],writingReferences:sources.request([row])};
  const preview=app.TAReferenceScope.requestBook(source,'',[],{mode:'full'},'create:character',context,'',[row]);
  assert.equal(preview.scope.overLimit,false);
  assert.deepEqual(plain(preview.scope.includedEntryIds),['0']);
  const projected=sources.maskPins({...context,reference:{...context.reference,book:preview}},[row]);
  assert.doesNotMatch(JSON.stringify(projected),/尾声仅在本机/);
  assert.equal(projected.reference.book.entries[0].content,'[[QV_PIN:1]]');
  assert.equal(source.entries[0].content,huge);
  assert.equal(context.targets[0].value.description,huge);
  const zero={...row,parts:[{key:'b',label:'Digit',text:'0'}]};
  const wire=sources.maskPins({writingSelections:[zero],currentDraft:{id:'0',description:'0'},
    targets:[{id:'0',target:'character',fields:['description']}],reference:{book:{id:0,entries:[{id:'0',content:'0'}]}}});
  assert.equal(wire.currentDraft.id,'0');assert.equal(wire.reference.book.entries[0].id,'0');
  assert.equal(wire.targets[0].id,'0');assert.equal(wire.currentDraft.description,'[[QV_PIN:1]]');
  assert.equal(wire.writingReferences[0].placeholder,'[[QV_PIN:1]]');
  assert.ok(!('writingSelections' in wire));
});

test('Release R2 repeated pins are masked in user and batch fields without rewriting IDs, keys or local input',async()=>{
  for(const priority of ['verbatim','verbatim-patch']){
    const row=selection(priority,priority==='verbatim-patch'?{patchedText:'A long passage after the local patch, only for the manuscript.'}:{});
    const pin=core.pinText(row),marker='[[QV_PIN:1]]',writingSelections=[row];
    if(priority==='verbatim-patch'){
      assert.equal(row.patchedText,'A long passage after the local patch, only for the manuscript.');
      assert.equal(pin,row.patchedText);
      assert.equal(new Set([original,core.pinSource(row),pin]).size,3);
    }
    const context={brief:pin,instruction:'Keep '+pin,followUpInstruction:original.replace(/\r\n/g,'\n'),
      clarifications:{questions:[{answer:pin}],correction:pin},
      answers:[{question:pin,answer:pin}],ideas:[pin],sessionMemoryDigest:{lockedFacts:[pin]},authoringPresets:[{content:pin}],
      previousBatches:[{summary:pin}],batch:{note:pin},rewrite:{advice:pin},selectedAdvice:[{text:pin}],
      reference:{card:{id:0,description:pin}},writingReferences:sources.request(writingSelections),modules:['character']};
    const before=structuredClone(context),projected=sources.maskPins(context,writingSelections);
    for(const key of Object.keys(context).filter(k=>!['modules','writingReferences'].includes(k))){
      assert.ok(JSON.stringify(projected[key]).includes(marker),key);
      assert.ok(!JSON.stringify(projected[key]).includes(JSON.stringify(pin).slice(1,-1)),key);
    }
    const preview=app.NIJANModel.inspectRequestBudget('create:character',context,{writingSelections});
    assert.equal(preview.input.brief,marker);assert.ok(!preview.scope.includes(pin));
    let payload;
    app.fetch=async(_,req)=>{
      payload=JSON.parse(req.body);
      return Response.json({choices:[{message:{content:JSON.stringify({character:{name:'Pilot',description:marker}})},finish_reason:'stop'}]});
    };
    await app.NIJANModel.runTask('create:character',context,{writingSelections});
    const sent=JSON.parse(payload.messages.at(-1).content);
    assert.equal(sent.followUpInstruction,marker);assert.equal(sent.instruction,'Keep '+marker);
    assert.equal(sent.clarifications.questions[0].answer,marker);assert.equal(sent.reference.card.id,0);
    assert.doesNotMatch(JSON.stringify(payload),/仅此原稿可见|only for the manuscript/);
    const record=app.NIJANModel.history().at(-1);
    assert.equal(record.workBrief,marker);assert.ok(!record.scope.includes(pin));
    assert.deepEqual(plain(record.writingSelections),plain(sources.snapshot(writingSelections)));
    assert.deepEqual(structuredClone(context),before);assert.equal(core.pinText(row),pin);
  }
  const pins=['0','set'].map((text,i)=>({...selection(),id:i,parts:[{key:'line',label:'Text',text}]}));
  const route={id:'0',entryId:0,entryIds:['0',0],cardId:'0',kind:'set',mode:'set',position:'0',
    updatedAt:'2026-01-01',createdAt:'2026-01-01',field:'set',cardFields:['set']};
  assert.deepEqual(plain(sources.maskPins({batch:route,answers:['0','set']},pins)),
    {batch:route,answers:['[[QV_PIN:1]]','[[QV_PIN:2]]']});
});

test('Release R3 original, renamed and patched text share masking and restore the exact per-field spelling in order',()=>{
  const marker='[[QV_PIN:1]]';
  for(const [left,right] of [['',''],['  ',''],['',' '],['','\r\n'],[' \t','\n ']]){
    const source=left+'Old dock\nNight ferry.'+right;
    const doc={...core.fromText('Local',source),id:0,edition:'v1'},keys=doc.parts.map(p=>p.key);
    const first=sources.select(doc,keys,{priority:'verbatim-patch',replacements:[{from:'Old',to:'New'}]});
    const row=sources.select(doc,keys,{...first,patchedText:source.replace('Old','New').replace('Night','Day')});
    const versions=[core.pinSource({parts:row.parts}),core.pinSource(row),core.pinText(row)];
    assert.deepEqual(versions,[source,source.replace('Old','New'),row.patchedText]);
    assert.equal(new Set(versions).size,3);
    const writingSelections=sources.snapshot([row]),before=structuredClone(writingSelections);
    const values=versions.flatMap(body=>{
      const lf=body.replace(/\r\n/g,'\n');
      return [lf,lf.replace(/\n/g,'\r\n')].flatMap(s=>[s,s.trimStart(),s.trimEnd(),s.trim()]);
    });
    const context={instruction:values.join('|'),brief:values.join('|'),card:{id:'0',description:values.join('|')}};
    const masked=values.map(()=>marker).join('|');
    for(const task of ['pair-review:plan','pair-review','create:character','create:world']){
      const {input,scope}=app.NIJANModel.inspectRequestBudget(task,context,{writingSelections});
      assert.equal(input.instruction,masked);assert.equal(input.brief,masked);
      assert.deepEqual(plain(input.card),{id:'0',description:masked});
      for(const body of values)assert.ok(!scope.includes(body.trim()));
    }
    const op={kind:'set',before:context.brief,after:'edited '+masked};
    sources.restoreEdits([op],{writingSelections});
    assert.equal(op.after,'edited '+context.brief);
    const trimmed=source.trim(),single={kind:'set',before:trimmed,after:'changed'};
    sources.restoreEdits([single],{writingSelections});
    assert.equal(single.after,'changed\n\n'+trimmed);
    assert.throws(()=>sources.restoreEdits([{kind:'set',before:'Other',after:marker}],{writingSelections}),/invalidSelection/);
    assert.deepEqual(plain(writingSelections),plain(before));
    assert.equal(core.pinText(writingSelections[0]),row.patchedText);
  }
});

test('Release R3 direct summaries count visible code points and the final wire masks references across documents',()=>{
  const short='Q3-LOCAL-8892',passage='The night ferry waits for the last call. '.repeat(2).trim();
  for(const count of [0,12,13,30]){
    const padded=short+' '.repeat(count);
    assert.equal(core.pinSummary(padded),short.slice(0,6));
    assert.equal(core.pinSummary(padded,'Keep '+short),short.slice(0,6));
  }
  assert.equal(core.pinSummary(' 🛶   ','🛶'),'');
  assert.equal(core.pinSummary('🛶岸'),'🛶');
  assert.equal(core.pinSummary('A   \tB   C  ','A B C'),'A');
  const item=(id,body,note,priority='verbatim')=>({id,name:'file'+id,edition:'v1',use:'facts',priority,note,
    parts:[{key:'p',label:'Text',text:body}]});
  const list=[item(0,passage,'Keep '+passage+' with '+short),item(1,short+' '.repeat(13),passage),
    item(2,short+' / '+passage,'Note '+short,'normal')],before=structuredClone(list);
  const refs=sources.request(list);
  assert.doesNotMatch(JSON.stringify(refs),/Q3-LOCAL-8892/);
  assert.ok(!JSON.stringify(refs).includes(passage));
  assert.ok(refs[0].excerpts[0].text.includes('Keep [[QV_PIN:1]] with [[QV_PIN:2]]'));
  assert.ok(refs[1].excerpts[0].text.includes('[[QV_PIN:1]]'));
  assert.equal(refs[2].note,'Note [[QV_PIN:2]]');
  assert.equal(refs[2].excerpts[0].text,'[[QV_PIN:2]] / [[QV_PIN:1]]');
  const review=app.TAWritingSourceReview.context({description:passage},list);
  assert.deepEqual(plain(review.writingReferences),plain(refs));assert.equal(review.fields.description,'[[QV_PIN:1]]');
  assert.deepEqual(plain(sources.maskPins({writingSelections:list}).writingReferences),plain(refs));
  assert.deepEqual(list,before);
  const overlapping=[item(0,'0 is the next stop. '.repeat(300),''),item(1,'0','')];
  const summary=sources.request(overlapping)[0].excerpts[0].text;
  assert.ok(summary.length<=200 && summary.includes('[[QV_PIN:2]]'));
  assert.doesNotMatch(summary.replaceAll('[[QV_PIN:2]]',''),/0|\[/);
});

test('Release R3 older recovery summaries and repeated ordinary excerpts cannot bypass the outgoing projection',async()=>{
  const secret='Old note. Keep the last page on this device.',marker='[[QV_PIN:1]]';
  const pin={...selection(),note:secret,parts:[{key:'p',label:'Local',text:secret}]};
  const other={...pin,id:1,priority:'normal',note:secret.replaceAll(' ','\t'),
    parts:[{key:'q',label:'Text',text:'Keep '+secret.replaceAll(' ','  ')}]};
  const writingSelections=[pin,other],refs=sources.request(writingSelections);
  assert.equal(refs[1].note,marker);assert.equal(refs[1].excerpts[0].text,'Keep '+marker);
  // Old continuations already carry a serialized reference list alongside
  // the local selections. A new disclosure must not change the stored one.
  const context={brief:'New',writingReferences:structuredClone(refs)};
  context.writingReferences[0].excerpts[0].text=secret+' · Old summary';
  context.writingReferences[1].note=secret;
  const before=structuredClone(context);
  let sent;
  app.fetch=async(_,req)=>{
    sent=JSON.parse(JSON.parse(req.body).messages.at(-1).content);
    return Response.json({choices:[{message:{content:'{"character":{"name":"Pilot"}}'},finish_reason:'stop'}]});
  };
  await app.NIJANModel.runTask('create:character',context,{writingSelections});
  assert.equal(sent.writingReferences[0].excerpts[0].text,marker+' · Old summary');
  assert.equal(sent.writingReferences[1].note,marker);
  assert.deepEqual(context,before);
  assert.deepEqual(plain(sources.maskPins({writingReferences:refs},writingSelections).writingReferences),plain(refs));
});

test('Release R4 section format is manuscript text in every draft copy and ordinary pins still expand locally',async()=>{
  const text='Only the last ferryman knows where to ring the bell.',token='[[QV_PIN:1]]';
  const doc={...core.fromText('Local',text),id:0,edition:'A'};
  const row=sources.select(doc,[doc.parts[0].key],{priority:'verbatim',targetSlot:'card:description'});
  const sections={style:text,format:text},sent=[];
  app.fetch=async(_,req)=>{
    const input=JSON.parse(JSON.parse(req.body).messages.at(-1).content);
    sent.push(input);
    const value=input.modules[0]==='sections'?{sections:{style:'Calm'}}:{character:{name:'Pilot',description:token}};
    return Response.json({choices:[{message:{content:JSON.stringify(value)},finish_reason:'stop'}]});
  };
  for(const kind of ['sections','character']){
    const input=app.NIJANCreation.context({brief:'Ferry',modules:[kind],writingSelections:[row]},
      {previousDrafts:{sections},...(kind==='sections'?{currentDraft:sections}:{created:{sections}})});
    const draft=await app.NIJANModel.runTask('create:'+kind,input,{writingSelections:[row]});
    assert.equal(input.previousDrafts.sections.format,text);
    if(kind==='character')assert.equal(materialize(kind,draft.character,[row]).work.description,text);
  }
  for(const copy of [sent[0].currentDraft,sent[0].previousDrafts.sections,sent[1].previousDrafts.sections,sent[1].created.sections])
    assert.deepEqual(copy,{style:token,format:token});
  assert.ok(!JSON.stringify(sent).includes(text));
});

test('Release R4 only selected script speaker IDs and narrator aliases survive short pins inside beats',()=>{
  const words=['0','narrator','旁白','Pilot','slot-7'];
  const pins=words.map((text,id)=>({...selection(),id,parts:[{key:'p',label:'Text',text}]}));
  const token=i=>'[[QV_PIN:'+(i+1)+']]';
  const beats=words.map(speaker=>({speaker,line:speaker,trigger:speaker}));
  beats.push({speaker:0,line:'0',trigger:'0'});
  const script={beats},availableCharacters=[{id:0,name:'Pilot'},{id:'slot-7',name:'Other'}];
  const input={availableCharacters,currentDraft:script,previousDrafts:{script},created:{script},speaker:'0',extra:{beats:{speaker:'旁白'}}};
  const out=sources.maskPins(input,pins);
  for(const copy of [out.currentDraft,out.previousDrafts.script,out.created.script]){
    assert.deepEqual(plain(copy.beats.map(b=>b.speaker)),['0','narrator','旁白',token(3),'slot-7',0]);
    for(const [i,beat] of copy.beats.entries()){
      assert.equal(beat.line,token(i%words.length));assert.equal(beat.trigger,beat.line);
    }
  }
  assert.equal(out.speaker,token(0));assert.equal(out.extra.beats.speaker,token(2));
  assert.equal(sources.maskPins({currentDraft:script},pins).currentDraft.beats[0].speaker,token(0));
  assert.equal(beats[0].line,'0');
  const result={script:{name:'Trip',beats:out.currentDraft.beats.slice(0,3)}};
  const plan=ai.proposal(library().lib,'create:script',result,{selectedCast:true,availableCharacters});
  assert.deepEqual(plain(plan.operations[0].value.beats.map(b=>b.speaker)),['0','narrator','narrator']);
});

test('Release R4 the first summary cut preserves whole pin markers and Unicode characters',()=>{
  const text='Keep this passage local.',token='[[QV_PIN:1]]';
  for(let n=188;n<=200;n++){
    const prefix='x'.repeat(n),pin={...selection(),note:prefix+text,parts:[{key:'p',label:'Text',text}]};
    const summary=sources.request([pin])[0].excerpts[0].text;
    assert.equal(summary,n===188?prefix+token:prefix);
    assert.ok(summary.length<=200 && !summary.includes(text));
  }
  assert.equal(core.pinSummary(text,'a'.repeat(187)+'[[QV_PIN:12]]'),'a'.repeat(187)+'[[QV_PIN:12]]');
  assert.equal(core.pinSummary(text,'a'.repeat(188)+'[[QV_PIN:12]]'),'a'.repeat(188));
  assert.equal(core.pinSummary(text,'a'.repeat(198)+'🛶'),'a'.repeat(198)+'🛶');
  assert.equal(core.pinSummary(text,'a'.repeat(199)+'🛶'),'a'.repeat(199));
});

test('Release R3 new author text containers default to masked, while protocol keys and numeric and string IDs survive',()=>{
  const values=['0','set','short','draft'];
  const pins=values.map((text,id)=>({...selection(),id,parts:[{key:'p',label:'Text',text}]}));
  const route={id:'0',entryId:0,bookId:'0',cardId:0,characterId:'0',entryIds:[0,'0'],field:'set',cardFields:['set'],
    length:'short',stage:'draft',source:'draft',status:'draft',position:'0',action:'set',count:4,offset:0,locked:true};
  const text=values.join(' '),masked=values.map((_,i)=> '[[QV_PIN:'+(i+1)+']]').join(' ');
  const protocol={intent:'set',language:'0',modules:['draft'],writeScope:{cardFields:['set']},characterPass:{fields:['set']}};
  const data=value=>({...protocol,append:{name:value,existing:[{comment:value}]},worldBatch:{...route,titles:[value]},
    worldOutline:{...route,existing:[value]},lockedEntries:[{id:0,comment:value}],availableCharacters:[{id:'0',name:value}],
    current:{...route,category:value},priorEntries:[{summary:value}],tailAnchor:value,futureContext:{title:value}});
  const input=data(text),out=sources.maskPins(input,pins);
  assert.deepEqual(plain(out),data(masked));assert.deepEqual(plain(sources.maskPins(out,pins)),data(masked));
  assert.deepEqual(input,data(text));
});

test('verbatim-patch accepts only unique, non-overlapping local edits and applies checked positions to the in-memory manuscript',()=>{
  const row=selection('verbatim-patch'),source=core.pinSource(row);
  const first={quote:'墨色斗篷',replace:'飞行服',reason:'New era'},second={quote:'银铃',replace:'徽章',reason:'New role'};
  const raw={summary:'Two changes',patches:[first,second,{...first,quote:'风过港口'}, {...first,quote:'不存在的引文'},
    {...first,quote:source,replace:'Rewrite'}, {...first,quote:'肩头',replace:'\udfff'}]};
  const report=core.validatePatches(source,raw);
  assert.equal(report.omitted,4);assert.equal(report.patches.length,2);
  const patchedText=core.applyPatches(source,report.patches,[1]);
  assert.equal(patchedText,source.replace('银铃','徽章'));
  assert.ok((source.length-second.quote.length)/source.length>.95);
  assert.equal(core.applyPatches(source,report.patches,[]),source);
  assert.throws(()=>core.applyPatches('!'+source,report.patches,[0]),/badPatches/);
  assert.equal(core.validatePatches(source,{summary:'Overlap',patches:[first,{...first,quote:'斗篷'}]}).omitted,2);
  assert.throws(()=>core.validatePatches(source,{...raw,fullText:'Rewrite'}),/badPatches/);
  const selected=sources.snapshot([{...row,patchedText}]);
  assert.doesNotMatch(JSON.stringify(sources.request(selected)),/原稿可见的末行|patchedText/);
  assert.equal(materialize('character',{name:'克拉拉'},selected).work.description,patchedText);
  assert.equal(sources.withParts(selected[0],[]).patchedText,undefined);
});

test('joint review and copilot retain read-only citations, report protected edits and deletes, and allow a safe sibling',()=>{
  const {lib,card,book}=library(),pair=app.TAPairReview;
  const ctx={...pair.manuscripts(card,book,null),intent:'revise',instruction:'Reconcile',language:'en'};
  assert.deepEqual(plain(ctx.lockedCardFields),['description']);assert.deepEqual(plain(ctx.lockedEntryIds),[0]);
  const source={target:'character',id:'0',field:'description',quote:'ferry'};
  const changes=[{target:'character',id:'0',field:'description',value:'Other'},
    {target:'entry',id:'0',field:'content',value:'Other'}];
  const locked={title:'Blocked',advice:'Fix the ferry',sources:[source],changes};
  const remove={...locked,changes:[],deleteEntries:[{id:'0',reason:'duplicate'}]};
  const allowed={...locked,title:'Allowed',changes:[{target:'character',id:'0',field:'scenario',value:'At sea.'}]};
  const report={summary:'Read-only',suggestions:[locked,remove,allowed]};
  const plan=ai.proposal(lib,'pair-review',report,ctx);
  assert.equal(plan.operations.length,1);assert.equal(plan.operations[0].field,'scenario');
  assert.equal(plan.result.lockedSkipped.length,3);assert.equal(plan.result.omittedDetails[1].targetSummary[0].id,0);
  assert.equal(pair.validate({...report,suggestions:[locked]},ctx).lockedSkipped.length,2);
  const checked=ai.validate('pair-review',report,ctx);
  assert.equal(ai.proposal(lib,'pair-review',checked,ctx).result.lockedSkipped.length,3);
  const settings={page:'character',cardId:'0',bookId:'0',entryId:0,cardFields:['description'],bookRange:'book',mode:'full',selectedIds:[]};
  const copilot=app.TAEditorCopilot,input=copilot.build(lib,settings,{instruction:'Reconcile',language:'en'},()=>0).input;
  assert.deepEqual(plain(input.lockedEntryIds),[0]);
  const result=ai.validate('copilot:revise',{summary:'Edit',suggestions:[{...changes[0],kind:'set',sources:[source]},
    {kind:'delete-entry',id:'0',reason:'duplicate',sources:[source]}]},input);
  assert.equal(result.lockedSkipped.length,2);assert.equal(result.suggestions.length,0);
  const proposal=ai.proposal(lib,'copilot:revise',result,input);
  assert.equal(proposal.operations.length,0);assert.equal(proposal.result.lockedSkipped.length,2);
  card.lockedFields.push('scenario');
  assert.throws(()=>ai.commit(lib,plan),e=>e.lockedSkipped?.[0].field==='scenario');
  assert.equal(card.scenario,'On board.');assert.equal(book.entries.length,2);
});

test('review follow-ups replace the prior lock notice and never offer to unlock a stale target',()=>{
  const {lib,card,book}=library(),pair=app.TAPairReview;
  const context={...pair.manuscripts(card,book,null),intent:'revise',instruction:'Align times',language:'en'};
  const citation={target:'character',id:'0',field:'description',quote:'ferry'};
  const suggest=(target,field)=>({summary:'Times',suggestions:[{title:field,advice:'Change the time.',sources:[citation],
    changes:[{target,id:'0',field,value:'At sunset.'}]}]});
  const first=ai.proposal(lib,'pair-review',suggest('character','description'),context);
  assert.equal(first.lockedSkipped[0].target,'character');
  const fresh=(target,field)=>ai.proposal(lib,'pair-review',suggest(target,field),
    {...context,...pair.followup(first,'Review the other time.')});
  Object.assign(first,pair.combine(first,fresh('entry','content')));
  assert.equal(first.result.lockedSkipped[0].target,'entry');
  assert.equal(first.lockedSkipped[0].target,'entry');
  assert.equal(first.lockedSkipped[0].id,0);
  Object.assign(first,pair.combine(first,fresh('character','scenario')));
  assert.equal(first.lockedSkipped?.length || 0,0);
  assert.equal(first.result.lockedSkipped?.length || 0,0);
  assert.equal(first.operations.length,1);
  assert.equal(first.operations[0].field,'scenario');
  const current=pair.manuscripts(card,book,null);
  const rewrite={...context,...pair.rewrite(first,0,'Refine this one.',current)};
  card.lockedFields.push('scenario');
  const blocked=ai.proposal(lib,'pair-review',suggest('character','scenario'),rewrite);
  assert.equal(blocked.operations.length,0);
  assert.equal(blocked.result.lockedSkipped[0].field,'scenario');
  Object.assign(first,pair.combine(first,blocked,0));
  assert.equal(first.lockedSkipped[0].field,'scenario');
  assert.equal(first.result.omittedDetails[0].targetSummary[0].field,'scenario');
  assert.throws(()=>ai.commit(lib,first),e=>e.lockedSkipped?.[0].field==='scenario');
});

test('edit and organization reject locked fields on either end of a move, even after preview',()=>{
  const {lib,card,book,entry}=library(),organize=app.NIJANOrganize;
  const context={targets:[{target:'character',id:0,fields:['description','scenario'],value:card},
    {target:'entry',id:0,fields:['content'],value:entry}],bookId:'0'};
  const raw={changes:[{target:'character',id:'0',fields:{description:'Change',scenario:'At sea.'}},
    {target:'entry',id:'0',fields:{content:'Change'}}]};
  const result=ai.validate('edit',raw,context);
  assert.equal(result.lockedSkipped.length,2);
  assert.deepEqual(plain(result.changes[0].fields),{scenario:'At sea.'});
  const plan=ai.proposal(lib,'edit',result,context);
  assert.equal(plan.operations.length,1);assert.equal(plan.lockedSkipped.length,2);
  const cc={card:organize.cardInput(card),fields:organize.FIELDS};
  for(const [from,to,quote] of [['description','scenario','The ferry'],['scenario','description','On board.']]){
    const move=ai.proposal(lib,'organize:character',{moves:[{from,to,quote,reason:'Move'}]},cc);
    assert.equal(move.operations.length,0);assert.equal(move.lockedSkipped[0].field,'description');
  }
  const wc={book:{id:'0',entries:[organize.entryInput(entry)]}};
  const changes=ai.proposal(lib,'organize:world',{entries:[{id:'0',category:'location',comment:'Pier',activation:'keep',
    evidence:'ferry',reason:'Location'}]},wc);
  assert.equal(changes.operations.length,0);assert.equal(changes.lockedSkipped[0].id,0);
  card.lockedFields.push('scenario');assert.throws(()=>ai.commit(lib,plan),e=>e.lockedSkipped?.length===1);
  assert.equal(book.entries[0].content,'The ferry arrives at dusk.');assert.equal(card.scenario,'On board.');
});

test('canon lint, linked-review and bulk outline locks honor string/number zero and original library state',()=>{
  const {lib,book,entry}=library(),lint=app.TACanonLint,linked=app.TALinkedReview;
  const rows=lint.scan(lib,{cardId:'0'},[{id:1,kind:'rename',find:'ferry',replace:'boat'}]);
  assert.equal(rows.length,3);assert.ok(rows.every(hit=>!hit.editable && hit.protection==='locked'));
  const result=lint.apply(lib,rows,rows.map(hit=>hit.matchId));
  assert.equal(result.receipt.count,0);assert.equal(result.lockedSkipped.length,3);
  assert.deepEqual(plain(result.next),plain(lib));
  const change=linked.source(book,entry,null),selected=linked.passages(lib,change,['0']).filter(p=>p.field==='description');
  const context=linked.request(change,selected,'en');
  assert.deepEqual(plain(context.lockedEntryIds),[0]);
  const finding={passage:1,source:'current',entryQuote:'ferry',quote:'noon',replacement:'dusk',advice:'Time'};
  const report=linked.validate({items:[finding]},context);
  assert.equal(report.lockedSkipped.length,1);assert.equal(report.items[0].replacement,undefined);
  assert.equal(linked.plan(lib,change,selected,[finding]).operations.length,0);
  const locks=app.TALoreOutlinePanel.setLocks(book,['0','1'],true);
  assert.equal(locks.changedCount,1);assert.equal(book.entries[1].locked,undefined);
  assert.ok(locks.nextBook.entries.every(e=>e.locked));
  const unlocked=app.TALoreOutlinePanel.setLocks(locks.nextBook,[0],false);
  assert.equal(unlocked.nextBook.entries[0].locked,false);assert.equal(unlocked.nextBook.entries[1].locked,true);
});

test('native V2/V3 PNG, card JSON, World Info and ST packs strip local locks while backup and sync retain them',async()=>{
  const {lib,book,entry,card}=library(),png=app.TAPng,pack=app.TAStPack;
  assert.deepEqual(plain(formats.lockedFields(['description','creator','description','tags','evil'])),['description','tags']);
  Object.assign(entry,{stEmbedded:{locked:true},stSettings:{locked:true},stExtensions:{vendor:{custom:1}}});
  card.stMetadata={header:{lockedFields:['name']},extra:{lockedFields:['tags']},extensions:{vendor:{custom:true}}};
  const native=formats.characterToCard(card,book),world=formats.bookToWorldInfo(book);
  const clean=value=>assert.doesNotMatch(JSON.stringify(value),/"(?:locked|lockedFields)"\s*:/);
  clean(native);clean(world);assert.equal(native.data.extensions.vendor.custom,true);
  assert.equal(native.data.character_book.entries[0].extensions.vendor.custom,1);
  const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64');
  const v3={...native,spec:'chara_card_v3',spec_version:'3.0'};
  clean(png.cardVariants(png.writeCardVariants(pixel,{chara:native,ccv3:v3})));
  native.data.lockedFields=['name'];native.data.character_book.entries[0].locked=true;
  world.entries[0].locked=true;
  const packet=pack.create({files:[{path:'characters/Clara.png',bytes:png.writeCardVariants(pixel,{chara:native,ccv3:v3})}],
    worldBooks:[{name:'Harbor',data:world}]});
  clean(packet);clean(png.cardVariants(pack.bytes(packet.character)));assert.equal(world.entries[0].locked,true);
  const backup=JSON.parse(await (await formats.backupBlob({backupVersion:2,library:lib})).text());
  const restored=store.verify(backup.library);
  assert.deepEqual(plain(restored.characters[0].lockedFields),['description']);assert.equal(restored.worldBooks[0].entries[0].locked,true);
  const base={name:'Harbor',entries:{0:{uid:0,content:'Before',comment:'Pier',key:['ferry']}}};
  const current={id:'0',...formats.worldInfoToBook(base,'Harbor')};
  Object.assign(current.entries[0],{id:0,locked:true});
  const disk=structuredClone(base);disk.entries[0].content='After';
  const updated=app.TAWorldSync.resolve(app.TAWorldSync.review(base,current,disk,'Harbor.json'));
  assert.equal(updated.book.entries[0].locked,true);assert.equal(updated.book.entries[0].content,'After');clean(updated.document);
});

test('creation delivery restores a pin before committing virtual peers and keeps both relay drafts across backup and adoption',()=>{
  const appLib=store.emptyLibrary(),virtual=structuredClone(appLib),batch=app.TACreativeBatch;
  const row=selection(),inputs={brief:'Harbor',modules:['character'],writingSelections:[row]};
  const context={brief:inputs.brief,writingReferences:sources.request([row])};
  const draft=batch.plan(virtual,'character',{character:{name:'Clara',description:'First [[QV_PIN:1]]'}},
    context,{inputs,batchId:'batch',recordId:'d',sourceKey:'a'.repeat(64)});
  const text=core.pinText(row);
  assert.equal(virtual.characters[0].description,'First '+text);
  const polished=batch.plan(virtual,'character',{character:{name:'Clara',description:'Final [[QV_PIN:1]]'}},
    {...context,currentDraft:draft.result.character},{previous:draft,inputs,batchId:'batch',recordId:'p',sourceKey:'b'.repeat(64)});
  const c=app.NIJANCreation;
  c.keepDraft(draft,polished);
  assert.equal(polished.id,draft.id);
  const backup=app.TAWorkBackup.normalize({drafts:[{plan:polished,time:1}],versions:[],limits:[],records:[]});
  const displaced={...appLib,characters:[{id:draft.operations[0].value.id,name:'Already published'}]};
  const empty={drafts:[],versions:[],limits:[],records:[]};
  for(const merge of [[empty,backup],[backup,empty]]){
    const normalized=app.TAWorkBackup.normalize(app.TAWorkBackup.merge(...merge,displaced).state);
    const fork=normalized.drafts[0].plan;
    assert.notEqual(fork.operations[0].value.id,draft.operations[0].value.id);
    assert.equal(fork.relay.other.operations[0].value.id,fork.operations[0].value.id);
  }
  const stored=backup.drafts[0].plan,first=c.changeDraft(stored,{version:'draft'});
  assert.equal(first.result.character.description,'First '+text);
  assert.equal(first.operations[0].value.id,polished.operations[0].value.id);
  assert.deepEqual(plain(first.operations[0].value.creationRecordKeys),plain(polished.operations[0].value.creationRecordKeys));
  const edited=c.editDraft(appLib,first,{character:{...first.result.character,personality:'A manual edit.'}});
  const final=c.changeDraft(edited,{version:'polished'});
  assert.equal(final.result.character.description,'Final '+text);
  assert.equal(c.changeDraft(final,{version:'draft'}).result.character.personality,'A manual edit.');
  const receipt=ai.commit(appLib,final);
  assert.equal(appLib.characters[0].description,'Final '+text);
  assert.throws(()=>c.changeDraft(final,{version:'draft'}));
  ai.undo(appLib,receipt,final);
  assert.equal(appLib.characters.length,0);
  assert.equal(c.changeDraft(final,{version:'draft'}).operations[0].value.description,'First '+text);
  const forged=structuredClone(backup);forged.drafts[0].plan.relay.other.operations[0].path=['worldBooks'];
  assert.throws(()=>app.TAWorkBackup.normalize(forged));
});

test('joint review follows the live book, preserves manual choices, and limits an unlocked retry to one checked target',()=>{
  const {card,book,lib}=library(),p=app.TAPairReviewPanel,review=app.TAPairReview;
  const state={cardId:'0'},other={id:'other',name:'Island',entries:[{id:0,comment:'Dock',content:'Island'}]};
  lib.worldBooks.push(other);
  const pair=p.selection(state,lib);assert.equal(pair.bookId,0);
  p.noteTransfer(lib,{kind:'worldBooks',id:'0',owners:[{kind:'worldBooks',id:'other'}]});
  assert.ok(p.selection(state,lib).alignment);delete pair.alignment;
  assert.ok(!p.selection(state,lib).alignment);
  const legacy={pairSelection:{cardId:'0',bookId:0,manualBook:false}};
  const loose={...card};delete loose.embeddedBookId;
  const looseLib={...lib,characters:[loose]};
  assert.equal(p.selection(legacy,looseLib).bookId,0);
  loose.embeddedBookId='';assert.equal(p.selection(legacy,looseLib).bookId,'');
  loose.embeddedBookId=0;assert.equal(p.selection(legacy,looseLib).bookId,0);
  delete loose.embeddedBookId;assert.equal(p.selection(legacy,looseLib).bookId,'');
  pair.entries=[0];card.embeddedBookId=other.id;
  assert.equal(p.selection(state,lib).bookId,other.id);assert.equal(pair.entries,null);
  assert.ok(pair.alignment);
  pair.manualBook=true;card.embeddedBookId='0';
  assert.equal(p.selection(state,lib).bookId,other.id);
  pair.manualBook=false;assert.equal(p.selection(state,lib).bookId,0);
  app.TAUI={state:{lib},t:key=>key};
  const matches=app.TAWorkLocks.matching(card,book,'调整描述和 Pier',null);
  assert.equal(matches.length,2);
  assert.equal(app.TAWorkLocks.matching(card,book,'调整描述和 Pier',['1']).length,1);
  assert.equal(app.TAWorkLocks.matching(card,book,'调整引言',null).length,0);
  let commits=0;
  app.TAHistory={commitWorks(next,works,options){
    commits++;assert.equal(works.length,2);assert.equal(options.scopes.length,2);app.TAUI.state.lib=next;
  }};
  return app.TAWorkLocks.set(matches,false).then(async()=>{
    const current=app.TAUI.state.lib;
    assert.equal(commits,1);assert.deepEqual(plain(current.characters[0].lockedFields),[]);
    assert.equal(current.worldBooks[0].entries[0].locked,false);
    assert.equal(current.worldBooks[1].entries[0].locked,undefined);
    await assert.rejects(app.TAWorkLocks.set(matches,true),/pair.stale/);
    const input=review.manuscripts(current.characters[0],current.worldBooks[0],null);
    const hit={target:'character',field:'description',id:'0',action:'set'};
    const focused=review.retryLocked(input,hit,'One item');
    assert.deepEqual(Object.keys(focused.card),['id','description']);assert.equal(focused.book.entries.length,0);
    const ctx={...focused,intent:'revise',instruction:'New time',language:'en'};
    const report={summary:'One edit',suggestions:[{title:'New time',advice:'Align the time',
      sources:[{...hit,quote:'at noon'}],changes:[{...hit,value:'At dusk.'}]}]};
    const valid=review.validate(report,ctx);
    assert.equal(review.proposal(current,ctx,valid,store.uid).operations.length,1);
    report.suggestions[0].changes.push({...hit,field:'scenario',value:'Unasked.'});
    assert.throws(()=>review.validate(report,ctx),/pair.outside/);
    delete app.TAUI;delete app.TAHistory;
  });
});

test('world append and relay restore new passages once, leaving older locked originals byte-identical',()=>{
  const first=selection('verbatim',{targetSlot:'world:new-entry'});
  const other={...first,id:1,name:'Wardrobe',parts:[{key:'2',label:'Sleeve',text:'A new linen sleeve.'}]};
  const initial={modules:['world'],writingSelections:[first]},inputs={...initial,writingSelections:[first,other]};
  const batch=app.TACreativeBatch,c=app.NIJANCreation,virtual=store.emptyLibrary();
  const plan=batch.plan(virtual,'world',{world:{name:'Pier',entries:[{comment:'Ferry',content:'At noon.'}]}},
    {},{batchId:'batch',inputs:initial});
  const prior=structuredClone(plan.operations[0].value.entries);
  const context={created:{character:{name:'Clara'}}};
  const next=c.appendWorld(virtual,plan,{world:{name:'Pier',entries:[
    {comment:'Repeat',content:'[[QV_PIN:1]]'},{comment:'Sleeve',content:'[[QV_PIN:2]]'}]}},{inputs,context});
  assert.deepEqual(plain(next.operations[0].value.entries.slice(0,2)),plain(prior));
  const inserted=next.operations[0].value.entries.at(-1);
  assert.equal(next.result.world.entries.length,3);
  assert.equal(inserted.content,'A new linen sleeve.');
  assert.equal(inserted.locked,true);
  assert.ok(inserted.keys.includes('Clara'));
  assert.ok(next.lockedEntryIds.includes(inserted.id));
  assert.throws(()=>c.appendWorld(virtual,plan,{world:{name:'Pier',entries:[
    {comment:'Repeat',content:'[[QV_PIN:1]]'}]}},{inputs:initial,context}),/重复/);
  assert.deepEqual(plain(plan.operations[0].value.entries),plain(prior));
  const polished=batch.plan(virtual,'world',{world:{name:'After',entries:[
    {comment:'Ferry',content:'At dusk.'},{comment:'Duplicate',content:'[[QV_PIN:1]]'}]}},context,
    {batchId:'batch',inputs:initial,previous:plan});
  assert.deepEqual(plain(polished.operations[0].value.entries.at(-1)),plain(prior.at(-1)));
  assert.equal(polished.result.world.entries.length,2);
  assert.equal(polished.result.world.entries[0].content,'At dusk.');
  assert.doesNotMatch(JSON.stringify(polished.result),/QV_PIN/);
});

test('draft entry unlock survives a subsequent revision and group lock undo handles zero safely',()=>{
  const row=selection('verbatim',{targetSlot:'world:new-entry'}),batch=app.TACreativeBatch;
  const input={modules:['world'],writingSelections:[row]},virtual=store.emptyLibrary();
  const plan=batch.plan(virtual,'world',{world:{name:'World',entries:[{comment:'Pier',content:'Harbor.',keys:[]}]}},
    {brief:'Write'},{batchId:'world',inputs:input});
  const work=plan.operations[0].value,pin=work.entries.at(-1);
  assert.equal(pin.locked,true);assert.ok(plan.lockedEntryIds.includes(pin.id));
  const changed=app.NIJANCreation.changeDraft(plan,{entryId:pin.id});
  assert.equal(changed.operations[0].value.entries.at(-1).locked,false);
  assert.equal(plan.operations[0].value.entries.at(-1).locked,true);
  const {book}=library(),before=structuredClone(book.entries),stack=[];
  const updated=app.TALoreOutlinePanel.setLocks(book,['0'],false).nextBook;
  app.TAEntryUndo.prepareOutline(stack,book.entries,updated.entries)();
  assert.deepEqual(plain(app.TAEntryUndo.undo(updated.entries,stack.pop())),plain(before));
});

test('normalization keeps only local lock types and measured numeric counters without changing legacy records',()=>{
  const {lib,card,entry}=library();
  card.lockedFields.push('description','creator','unknown','tags',null);
  entry.locked='false';
  const normalized=store.verify(lib);
  assert.deepEqual(plain(normalized.characters[0].lockedFields),['description','tags']);
  assert.equal(normalized.worldBooks[0].entries[0].locked,false);
  assert.ok(!normalized.worldBooks[0].entries[1].locked);
  const portable=app.TACreationRecords.portable({id:'p',task:'create:character',model:'writer',status:'validated',
    output:'{}',profileName:'Portable',provider:'Demo',usageStats:{inputTokens:880,outputTokens:12,cacheWriteTokens:0,invalid:'ignored'},
    usage:{other:'private'},key:'private'});
  assert.deepEqual(plain(portable.usageStats),{inputTokens:880,outputTokens:12,cacheWriteTokens:0});
  assert.equal(portable.profileName,'Portable');assert.equal(portable.provider,'Demo');
  assert.doesNotMatch(JSON.stringify(portable),/ignored|private|cachedInputTokens/);
});
