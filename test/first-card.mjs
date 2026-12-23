import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const copy=structuredClone;
const plain=value=>JSON.parse(JSON.stringify(value));
const source=name=>readFileSync(new URL('../js/'+name+'.js',import.meta.url),'utf8');
const modules=['resource-source','prompt-presets','story-rules','story-turn','formats','store','png','library-actions',
  'entry-impact','authoring-preview','writing-references','record-edits','ai-tasks','creation','creation-records',
  'pair-review','studio-drafts','work-backup','backup-review','history','library-db','restore-verification',
  'st-bundle','personas','context-tools','context-assembler','playtest','folder-import','ui','character-editor']
  .map(name=>new vm.Script(source(name),{filename:name+'.js'}));
// Exercise the actual handlers without adding public Studio test hooks.
const studioScript=new vm.Script(source('studio').replace('installStudio(studioSession);',
  'installStudio(studioSession); root.editor={data,persist,schedulePersist,ensureProject,adoptBundle,apply,undo,manualSave,manualKey,current,ctx:studioSession,'+
  'saveSession,sessionState,snapshotSession,matchesEditScope,forkSession};'));
const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64');
const empty=()=>({drafts:[],versions:[],limits:[],records:[]});
function storage(){
  const rows=new Map();
  return {getItem:key=>rows.get(key) ?? null,setItem:(key,value)=>rows.set(key,String(value)),removeItem:key=>rows.delete(key)};
}
function runtime(extra={}){
  const app={},notes=[];
  const env=vm.createContext({structuredClone,crypto,performance,TextEncoder,TextDecoder,Uint8Array,ArrayBuffer,Blob,URL,atob,btoa,
    AbortController,Event,CustomEvent,ReadableStream,Response,setTimeout,clearTimeout,dispatchEvent(){},IDBKeyRange:{bound:key=>({prefix:key[0]})},
    localStorage:storage(),sessionStorage:storage(),TACollectionControls:{},TAWorkEditorTools:{},
    fetch:()=>assert.fail('Unexpected network request'),...extra});
  for(const script of modules)script.runInContext(env);
  env.document={getElementById:key=>key==='app'?app:null,
      querySelector:()=>null,querySelectorAll:()=>[],documentElement:{lang:'zh'},createElement:()=>({
        getContext:()=>({fillRect(){},strokeRect(){},fillText(){}}),toBlob:done=>done(new Blob([pixel])),
      })};
  studioScript.runInContext(env);
  env.notes=notes;
  Object.assign(env.TAUI,{toast:(message,options)=>notes.push({message,...options}),go(){},renderStage(){},
    mount:(_,loaded)=>{assert.ok(loaded.library,loaded.message);env.TAUI.state.lib=loaded.library;}});
  env.TAUI.state.route='studio';
  return env;
}
const fixed={batchId:0,createdAt:'2026-01-01T00:00:00.000Z'};
const items=draft=>draft.plans.map(plan=>plan.operations[0].value);
const targetOf=({firstCard:{openings:[,o]}})=>({openingId:o.id,revision:o.revision});

test('offline sample and one-line ideas survive native PNG import and trigger the intended location in each opening',async()=>{
  const env=runtime(),{TAStore:store,TAFirstCardSample:sample,TACreationBundle:bundle,TAUI:ui}=env;
  for(const idea of ['','雨夜替人送药。','A courier arrives in the rain.']){
    const lib=store.emptyLibrary(),draft=sample.create(lib,idea,fixed);
    assert.deepEqual(plain(draft),plain(sample.create(lib,idea,{...fixed,batchId:'0'})));
    assert.deepEqual(Array.from(draft.plans,p=>p.task),['create:character','create:world']);
    const [card,book]=items(draft);
    if(!idea)assert.equal(book.name,'渡口与药铺');
    else assert.equal(card.scenario,idea);
    assert.deepEqual(Array.from(draft.firstCard.openings,o=>o.slot),['first_mes','alternate_greetings[0]']);
    assert.deepEqual(Array.from(book.entries,e=>e.id),Array.from(draft.firstCard.brief.locations,p=>p.entryId));
    const {next}=await bundle.prepareForAdoption(lib,draft.plans,0,ui.t);
    assert.equal(next.characters.length,1);assert.equal(next.worldBooks.length,1);
    assert.equal(next.characters[0].embeddedBookId,book.id);
    const png=await env.TACharacterEditor.makeCardPng(next.characters[0],book);
    ui.state.lib=store.emptyLibrary();
    ui.readDataUrl=async()=> 'data:image/png;base64,'+Buffer.from(png).toString('base64');
    ui.commitLibrary=async value=>{ui.state.lib=store.verify(value);};
    const imported=await env.TAFolderImport.importDocument('character',Object.assign(new Blob([png]),{name:'card.png'}));
    assert.equal(imported.card.embeddedBookId,imported.book.id);
    assert.equal(imported.card.first_mes,card.first_mes);
    assert.deepEqual(plain(imported.card.alternate_greetings),plain(card.alternate_greetings));
    const entries=b=>Array.from(b.entries,({comment,keys,content})=>({comment,keys:[...keys],content}));
    assert.deepEqual(entries(imported.book),entries(book));
    for(const greetingIndex of [0,1]){
      const session=env.TAPlaytest.createSession({cardId:imported.card.id,bookId:imported.book.id,
        scanDepth:1,budget:500,contextWindow:8192,recursion:false,greetingIndex},imported.card);
      const turn=env.TAPlaytest.buildTurn(session,ui.state.lib);
      assert.deepEqual(Array.from(turn.assembled.simulation.selected,r=>r.entry.id),[imported.book.entries[greetingIndex].id]);
    }
    assert.throws(()=>bundle.prepare(next,draft.plans,'0',ui.t));
    const edited=env.TAFirstCard.revise(draft,targetOf(draft),{text:card.alternate_greetings[0]+' …'});
    edited.plans[1].lockedEntryIds=[book.entries[0].id];edited.plans[1].draftRevision='draftrev_old';
    const saved=env.TAFirstCard.saveAs(next,edited);
    const another=bundle.prepare(next,saved.plans,saved.batchId,ui.t).next;
    assert.equal(another.characters.length,2);assert.equal(another.worldBooks.length,2);
    assert.equal(another.characters[1].name,card.name);assert.notEqual(another.characters[1].id,card.id);
    assert.equal(another.characters[0].alternate_greetings[0],card.alternate_greetings[0]);
    assert.equal(another.characters[1].alternate_greetings[0],card.alternate_greetings[0]+' …');
    assert.notEqual(saved.firstCard.openings[0].id,draft.firstCard.openings[0].id);
    assert.notEqual(saved.plans[1].lockedEntryIds[0],book.entries[0].id);
    assert.equal(saved.plans[1].lockedEntryIds[0],another.worldBooks[1].entries[0].id);
    assert.equal(saved.plans[1].draftRevision,undefined);
    assert.equal(another.characters[1].embeddedBookId,another.worldBooks[1].id);
  }
});

test('a library fork preserves hand edits and lock ownership by ID, not by entry position',()=>{
  const env=runtime(),lib=env.TAStore.emptyLibrary(),draft=env.TAFirstCardSample.create(lib,'',fixed);
  const [card,book]=items(draft),{firstCard}=draft;
  card.id=0;book.id='0';card.embeddedBookId=0;card.source={embeddedBookId:'0',opaque:{value:1}};
  card.stMetadata={extensions:{custom:{keep:true}}};
  card.alternate_greetings=['手改后不再命中原词。','保留第三段'];
  card.lockedFields=['description'];
  firstCard.brief.locations[0].entryId='0';
  const [a,b]=book.entries;
  a.id=0;a.locked=true;
  card.statusBar={version:1,scriptId:0,bookId:book.id,worldEntryId:a.id,spec:{title:'旧状态栏'}};
  firstCard.lockedQuotes=[{slot:'entries[0].content',text:a.content}];
  const extra={...b,id:'extra',comment:'新增条目',locked:true};
  book.entries=[b,extra,a];
  lib.characters.push(card);lib.worldBooks.push(book);
  const boundWorks={characterId:'0',bookId:0,statusId:null,regexIds:[]};
  Object.assign(firstCard.delivery,{adopted:true,exported:true,stVerified:true});
  const s={project:{firstCard,boundWorks,memoryDigest:{}},brief:'初稿',writingSelections:[]},before=plain({s,lib});
  const fork=env.TAFirstCardDelivery.copy(s,lib),[actor,world]=items(fork);
  assert.deepEqual(plain({s,lib}),before);
  assert.deepEqual(plain(fork.firstCard.delivery),{generated:true,adopted:false,exported:false,stVerified:false});
  assert.notEqual(actor.id,card.id);assert.notEqual(world.id,book.id);
  assert.equal(actor.embeddedBookId,undefined);assert.deepEqual(plain(actor.source),{opaque:{value:1}});
  assert.equal(actor.statusBar,undefined);
  assert.deepEqual(plain(actor.stMetadata),plain(card.stMetadata));
  assert.deepEqual(plain(actor.alternate_greetings),plain(card.alternate_greetings));
  assert.deepEqual(plain(actor.lockedFields),['description']);
  assert.deepEqual(plain(world.entries.map(e=>e.comment)),[b.comment,extra.comment,a.comment]);
  assert.ok(world.entries.every(e=>!env.TAStore.byId(book.entries,e.id)));
  assert.deepEqual(plain(fork.plans[1].lockedEntryIds),[world.entries[1].id,world.entries[2].id]);
  assert.deepEqual(plain(fork.firstCard.brief.locations.map(p=>p.entryId)),[world.entries[2].id,world.entries[0].id]);
  const pieces=env.TAFirstCardPanel.passages(fork);
  assert.ok(pieces[2].locked);assert.equal(pieces[2].text,a.content);assert.equal(pieces[3].text,b.content);
  const edit=env.TAFirstCard.revise(fork,targetOf(fork),{text:'再改第二段'});
  const {next}=env.TACreationBundle.prepare(lib,edit.plans,edit.batchId,env.TAUI.t);
  assert.equal(env.TAStore.byId(next.characters,actor.id).embeddedBookId,world.id);
  assert.equal(env.TAStore.byId(next.characters,0).embeddedBookId,0);
  book.entries=[extra,a];
  const fewer=env.TAFirstCardDelivery.copy(s,lib);
  assert.equal(env.TAStore.byId(items(fewer)[1].entries,fewer.firstCard.brief.locations[1].entryId),null);
});

function adoptedSample(env){
  const lib=env.TAStore.emptyLibrary(),draft=env.TAFirstCardSample.create(lib,'',fixed);
  const {next}=env.TACreationBundle.prepare(lib,draft.plans,draft.batchId,env.TAUI.t);
  const [card]=next.characters,[book]=next.worldBooks;
  const boundWorks={characterId:card.id,bookId:book.id,statusId:null,regexIds:[]};
  const firstCard=env.TAFirstCard.bind(draft.firstCard,boundWorks,next,true);
  return {lib:next,card,book,session:{project:{firstCard,boundWorks,memoryDigest:{}},brief:'',writingSelections:[]}};
}

test('a fork keeps status rules as independent text through adoption, PNG and backup merges with or without the owner',async()=>{
  const env=runtime(),{lib,card,book,session}=adoptedSample(env);
  const binding={statusBar:true,characterId:card.id,bookId:book.id};
  const rule={...book.entries[0],id:0,comment:'状态规则',content:'每轮记录时间。',constant:true,keys:[],
    enabled:true,locked:true,workSource:{...binding,custom:0},stExtensions:{foreign:{keep:true}}};
  card.statusBar={version:1,writeWorldEntry:true,bookId:book.id,worldEntryId:'0'};
  book.entries.push(rule,{...rule,id:'disabled',enabled:false,workSource:{...binding}});
  book.entries[1].workSource={characterId:0,custom:true};
  const before=plain(lib),fork=env.TAFirstCardDelivery.copy(session,lib),[actor,world]=items(fork);
  function check(copy){
    const [,ordinary,active,inactive]=copy.entries;
    assert.deepEqual(plain(ordinary.workSource),{characterId:0,custom:true});
    assert.deepEqual(plain(active.workSource),{custom:0});assert.equal(inactive.workSource,undefined);
    assert.equal(active.enabled,true);assert.equal(inactive.enabled,false);
    assert.equal(active.content,rule.content);assert.equal(active.locked,true);
    assert.deepEqual(plain(active.stExtensions),rule.stExtensions);
  }
  check(world);
  const {next}=env.TACreationBundle.prepare(lib,fork.plans,fork.batchId,env.TAUI.t);
  const saved=env.TAStore.byId(next.worldBooks,world.id),owner=env.TAStore.byId(next.characters,actor.id);
  check(saved);check(env.TAFormats.statusBook(owner,saved));
  const png=await env.TACharacterEditor.makeCardPng(owner,saved);
  const embedded=JSON.parse(env.TAPng.readChara(png)).data.character_book.entries[2];
  assert.equal(embedded.enabled,true);assert.equal(embedded.content,rule.content);
  assert.deepEqual(plain(embedded.extensions.foreign),rule.stExtensions.foreign);
  assert.ok(!Object.hasOwn(embedded,'locked'));
  const report=env.TARecoveryVerification.compare(next,next);
  assert.deepEqual(plain(report.attention.filter(row=>row.target.id===saved.id)),[]);
  for(const withOwner of [true,false]){
    const source=copy(lib);
    if(!withOwner)source.characters=[];
    const {read}=await mergeFile(await device().open(),source,{...empty(),drafts:fork.plans.map(plan=>({plan,time:1}))});
    check(read.state.drafts.find(d=>d.plan.task==='create:world').plan.operations[0].value);
    const library=copy(next);
    if(!withOwner)library.characters=library.characters.filter(c=>!env.TAStore.sameId(c.id,card.id));
    const restored=await mergeFile(await device().open(),library,empty());
    check(env.TAStore.byId(restored.read.library.worldBooks,world.id));
  }
  assert.deepEqual(plain(lib),before);
});

test('library forks discard only quotes missing from their original slots and remain editable and adoptable',()=>{
  const env=runtime(),{lib,card,book,session}=adoptedSample(env),{firstCard}=session.project;
  const [pier,shop]=book.entries;
  pier.id=0;firstCard.brief.locations[0].entryId='0';
  const keep=[{slot:'personality',text:card.personality},{slot:'scenario',text:card.scenario},
    {slot:'alternate_greetings[0]',text:'印泥'},{slot:'entries[0].content',text:pier.content}];
  firstCard.lockedQuotes=[...keep,{slot:'description',text:card.description},{slot:'first_mes',text:card.first_mes},
    {slot:'entries[1].content',text:shop.content}];
  // The deleted quotes still occur elsewhere. A match across slots must not count.
  card.scenario+='\n'+card.first_mes+'\n'+card.description;
  card.first_mes='芦花渡口，夜雨初歇。';card.description='库中重写的背景。';
  book.entries=[{...shop,id:'replacement'},pier];
  const before=plain({session,lib});
  const fork=env.TAFirstCardDelivery.copy(session,lib),[actor]=items(fork);
  assert.deepEqual(plain(fork.firstCard.lockedQuotes),plain(keep));
  assert.equal(actor.first_mes,card.first_mes);assert.equal(actor.description,card.description);
  assert.throws(()=>env.TAFirstCard.revise(fork,targetOf(fork),{text:'删掉仍受保护的词。'}),{code:'locked'});
  const changed=env.TAFirstCard.revise(fork,{field:'description',revision:env.TAFirstCard.revision(actor.description)},
    {text:'可以继续修改的背景。'});
  const {next}=env.TACreationBundle.prepare(lib,changed.plans,changed.batchId,env.TAUI.t);
  assert.equal(env.TAStore.byId(next.characters,actor.id).description,'可以继续修改的背景。');
  assert.deepEqual(plain({session,lib}),before);
  actor.alternate_greetings[0]='绕过编辑器删去原句。';
  assert.throws(()=>env.TAFirstCard.saveAs(lib,fork),{code:'locked'});
});

test('only a fresh iteration from an adopted work renews the request budget',()=>{
  const env=runtime(),{lib,session}=adoptedSample(env),core=env.TAFirstCard;
  for(const [maxRequests,usedRequests,outcomeUnknown] of [[3,3,true],[5,5,false],[4,1,true]]){
    const budget={maxRequests,usedRequests,outcomeUnknown};
    session.project.firstCard.budget={...budget};
    const fork=env.TAFirstCardDelivery.copy(session,lib);
    assert.deepEqual(plain(fork.firstCard.budget),{maxRequests,usedRequests:0,outcomeUnknown:false});
    assert.equal(core.requests().begin(fork.firstCard,'first-card:revise').state.budget.usedRequests,1);
    assert.deepEqual(plain(session.project.firstCard.budget),budget);
    fork.firstCard.budget={...budget};
    const pending=core.saveAs(lib,fork);
    assert.deepEqual(plain(pending.firstCard.budget),budget);
    assert.throws(()=>core.requests().begin(pending.firstCard,'first-card:revise'),{code:outcomeUnknown?'outcome-unknown':'budget'});
  }
});

test('the optional portable state is closed, image-free, versioned and independent of library IDs',async()=>{
  const {TAFirstCardSample:sample,TAStore:store,TACreationSessions:api,TAFormats:formats,TAFirstCard:core}=runtime();
  const lib=store.emptyLibrary(),legacy=api.create({id:0});
  assert.ok(!Object.hasOwn(api.normalize(legacy),'firstCard'));
  const idea='掷骰决定背包库存，变量控制演出。';
  const {firstCard}=sample.create(lib,idea,{lockedQuotes:[{slot:'scenario',text:idea}]});
  assert.deepEqual([...firstCard.brief.limitations].sort(),['dice','inventory','staging','variables']);
  assert.match(core.notice(firstCard),/故事草稿/);
  firstCard.clarifications.push({question:'雨下多久？',recommendation:'一夜',answer:'',skipped:true});
  const row=api.create({id:'first',brief:idea,firstCard:{...firstCard,apiKey:'secret'},messages:['keep']});
  assert.ok(!JSON.stringify(row).includes('secret'));
  assert.ok(!JSON.stringify(row.firstCard).includes('铜铃'));
  const blob=await formats.backupBlob(formats.backupOf(lib,{...empty(),creationSessions:[legacy,row]}));
  const restored=(await formats.readBackupFile(blob)).workState.creationSessions;
  assert.deepEqual(plain(restored),plain([legacy,row]));
  assert.throws(()=>api.normalize({...row,kind:'world'}),{code:'invalid-session'});
  for(const invalid of [
    x=>x.version=2,x=>x.step='other',x=>x.source='other',x=>x.openings[0].revision='draftrev_x',
    x=>x.openings[1].slot='first_mes',x=>x.openings[0].id=x.openings[1].id,
    x=>x.brief.locations[0].keywords=[],x=>x.brief.locations[0].entryId='draftrev_123',
    x=>x.clarifications[0].skipped=1,x=>x.clarifications=Array(4).fill(x.clarifications[0]),
    x=>x.budget.usedRequests=4,x=>x.budget.maxRequests=-1,x=>x.budget.outcomeUnknown=0,
    x=>x.delivery.stVerified=true,x=>x.lockedQuotes[0].slot='script',x=>x.path='local',x=>x.handle={},
    x=>x.brief.player='data:image/png;base64,AA==',x=>x.cardId=0,x=>x.openings[0].body='duplicate',
  ]){
    const bad=copy(row);invalid(bad.firstCard);
    assert.throws(()=>api.normalize(bad),{code:'invalid-session'});
  }
  Object.assign(row.firstCard.delivery,{adopted:true,exported:true,stVerified:true});
  api.detach(row,'next');
  assert.equal(row.firstCard.delivery.generated,true);
  assert.ok(row.firstCard.openings.every(o=>o.revision===null));
  assert.deepEqual(plain(row.firstCard.delivery),{generated:true,adopted:false,exported:false,stVerified:false});
  assert.deepEqual(plain(row.firstCard.clarifications),plain(firstCard.clarifications));
  assert.deepEqual(plain(row.firstCard.lockedQuotes),plain(firstCard.lockedQuotes));
  assert.deepEqual([...row.messages],['keep']);
});

test('three narrow tasks reject protocol errors, extra fields, missing recommendations and changed original quotes',()=>{
  const {NIJANAI:ai,TAFirstCardSample:sample,TAFirstCard:core}=runtime();
  const {brief,candidate}=sample.ferry(false);
  const questions=Array.from({length:3},(_,i)=>({question:'第'+i+'问',recommendation:'雨夜'}));
  const options={...fixed,lockedQuotes:[{slot:'description',text:'听得出每条船的铜铃声'},{slot:'alternate_greetings[0]',text:'印泥'}]};
  for(const kind of ['brief','draft','revise']){
    const task='first-card:'+kind;
    assert.match(ai.prompt(task,{}),/JSON|text/);
    for(const raw of ['','   ','{invalid}','{"text":"x"','null','{"extra":1}'])assert.throws(()=>ai.validate(task,raw));
    assert.throws(()=>ai.validate(task,'{"error":"stop"}'),{code:'model-error'});
    assert.throws(()=>ai.validate(task,{status:'needs_input'}),{code:'needs-input'});
  }
  const firstCard=ai.validate('first-card:brief',JSON.stringify({...brief,clarifications:questions}),options);
  assert.equal(firstCard.clarifications.length,3);
  assert.equal(firstCard.step,'clarify');
  for(const clarifications of [[...questions,questions[0]],[{question:'Q'}],[{...questions[0],skipped:true}]]){
    assert.throws(()=>ai.validate('first-card:brief',{...brief,clarifications}));
  }
  for(const patch of [{id:'bad'},{locations:[brief.locations[0]]},{characters:[{...brief.characters[0],id:0}]}])
    assert.throws(()=>ai.validate('first-card:brief',{...brief,...patch}));
  const generate=value=>ai.validate('first-card:draft',value,{...options,firstCard});
  for(const mutate of [x=>x.extra=1,x=>x.character.id=0,x=>x.character.description='改写',x=>x.world.entries[0].id=0,
    x=>x.world.entries[0].keys=['失效'],x=>x.character.alternate_greetings=[],x=>x.character.first_mes='没有关键词']){
    const bad=copy(candidate);mutate(bad);assert.throws(()=>generate(bad));
  }
  const draft=generate(JSON.stringify(candidate)),target=targetOf(draft);
  draft.plans[0].lockedFields=['description'];
  const initial=JSON.stringify(draft),newText='听雨药铺门前，林秋举起一盒印泥。';
  const revise=(raw,d=draft,t=target)=>ai.validate('first-card:revise',raw,{draft:d,target:t});
  const after=revise({text:newText}),[card,book]=items(after);
  assert.equal(card.alternate_greetings[0],newText);assert.equal(after.plans[0].result.character.alternate_greetings[0],newText);
  assert.equal(card.first_mes,candidate.character.first_mes);assert.equal(card.description,candidate.character.description);
  assert.deepEqual(plain(book),plain(items(draft)[1]));
  assert.deepEqual(plain(after.firstCard.openings[0]),plain(draft.firstCard.openings[0]));
  assert.equal(after.firstCard.openings[1].id,target.openingId);
  assert.equal(after.firstCard.openings[1].revision,core.revision(newText));
  assert.throws(()=>revise({text:'听雨药铺门前。'}),{code:'locked'});
  assert.throws(()=>revise({text:newText,field:'scenario'}));
  assert.throws(()=>revise({text:newText},after),{code:'stale'});
  const manual=copy(draft);items(manual)[0].alternate_greetings[0]+='手改';
  assert.throws(()=>revise({text:newText},manual),{code:'stale'});
  assert.throws(()=>revise({text:'另写'},draft,{field:'description',revision:core.revision(card.description)}),{code:'locked'});
  const entry=book.entries[0],entryTarget={entryId:entry.id,revision:core.revision(entry.content)};
  const changed=revise({text:'晚潮。'},draft,entryTarget);
  assert.equal(items(changed)[1].entries[0].content,'晚潮。');
  assert.deepEqual(plain(items(changed)[1].entries[1]),plain(book.entries[1]));
  assert.equal(JSON.stringify(draft),initial);
});

test('cancel, out-of-order response, exhausted budget and unknown outcome leave a manual draft available',()=>{
  const {TAFirstCardSample:sample,TAFirstCard:core,TAStore:store}=runtime();
  const draft=sample.create(store.emptyLibrary()),requests=core.requests(),context={draft,target:targetOf(draft)};
  const raw='{"text":"听雨药铺里，纸上有水痕。"}',start=s=>requests.begin(s,'first-card:revise');
  const original=JSON.stringify(draft),first=start(draft.firstCard);
  requests.cancel();
  assert.throws(()=>requests.receive(first.token,first.state,raw,context),{code:'stale'});
  const retry=start(first.state),latest=start(retry.state);
  assert.throws(()=>requests.receive(retry.token,retry.state,raw,context),{code:'stale'});
  assert.throws(()=>requests.receive(latest.token,{...latest.state,step:'delivery'},raw,context),{code:'stale'});
  assert.throws(()=>requests.receive(latest.token,latest.state,raw,context),{code:'stale'});
  assert.throws(()=>start(latest.state),{code:'budget'});
  const interrupted=start(first.state),lost=requests.disconnect(interrupted.token,interrupted.state);
  assert.equal(lost.budget.outcomeUnknown,true);
  assert.throws(()=>start(lost),{code:'outcome-unknown'});
  const live=start(first.state);
  const accepted=requests.receive(live.token,live.state,raw,context);
  assert.equal(accepted.firstCard.budget.usedRequests,2);
  assert.equal(items(accepted)[0].alternate_greetings[0],JSON.parse(raw).text);
  const {brief,candidate}=sample.ferry(true);
  const blank=core.project(brief,{source:'blank',maxRequests:2});
  const reading=requests.begin(blank,'first-card:brief');
  const projected=requests.receive(reading.token,reading.state,JSON.stringify(brief));
  assert.equal(projected.budget.usedRequests,1);
  assert.equal(projected.openings[0].id,blank.openings[0].id);
  const writing=requests.begin(projected,'first-card:draft');
  const result=requests.receive(writing.token,writing.state,JSON.stringify(candidate));
  assert.equal(result.firstCard.budget.usedRequests,2);
  assert.throws(()=>start(result.firstCard),{code:'budget'});
  assert.equal(JSON.stringify(draft),original);
  assert.equal(items(core.revise(draft,context.target,JSON.parse(raw)))[0].alternate_greetings[0],JSON.parse(raw).text);
});

test('numeric zero is a valid local target and a field or entry lock cannot be bypassed by its string spelling',()=>{
  const {TAFirstCardSample:sample,TAFirstCard:core,TAStore:store}=runtime();
  const draft=sample.create(store.emptyLibrary()),[actor,world]=draft.plans,[card,book]=items(draft);
  draft.firstCard.openings[1].id=0;
  const greeting={...targetOf(draft),openingId:'0'};
  const changed=core.revise(draft,greeting,{text:'听雨药铺亮着灯。'});
  assert.equal(items(changed)[0].alternate_greetings[0],'听雨药铺亮着灯。');
  actor.lockedFields=['alternate_greetings'];
  assert.throws(()=>core.revise(draft,greeting,{text:'替换'}),{code:'locked'});
  const field={field:'personality',revision:core.revision(card.personality)};
  const result=core.revise(draft,field,{text:'沉静，寡言。'});
  assert.equal(items(result)[0].personality,'沉静，寡言。');
  assert.equal(result.plans[0].result.character.personality,'沉静，寡言。');
  assert.deepEqual(plain(items(result)[1]),plain(book));
  book.entries[1].id='0';world.lockedEntryIds=[0];
  const target={entryId:0,revision:core.revision(book.entries[1].content)};
  assert.throws(()=>core.revise(draft,target,{text:'替换条目'}),{code:'locked'});
  assert.throws(()=>core.revise(draft,{...target,...greeting},{text:'两个目标'}));
});

// Each window runs its own copy of the production DB, shell and Studio. The
// asynchronous IDB fixture publishes a private set of tables only on complete.
function device(){
  const localStorage=storage(),writes=[];
  const tables=Object.fromEntries(['library','libraryRecords','drafts','versions','versionInfo','versionLimits',
    'creationRecords','creationSessions'].map(name=>[name,new Map()]));
  const db={name:'quilvori-library',objectStoreNames:{contains:name=>Object.hasOwn(tables,name)},transaction(names,mode){
    if(typeof names==='string')names=[names];
    const jobs=[],pending={};
    const request=read=>{
      const req={};
      jobs.push(()=>{req.result=copy(read());req.onsuccess?.();});
      return req;
    };
    let aborted=false;
    const tx={abort(){aborted=true;},addEventListener(){},objectStoreNames:{contains:key=>names.includes(key)},
      objectStore(name){
        assert.ok(names.includes(name),name);
        const rows=()=>pending[name];
        const all=range=>[...rows()].filter(([key])=>!range || Array.isArray(key) && key[0]===range.prefix);
        function put(value,key){
          if(name==='creationSessions' && db.failSession)throw Error('session put failed');
          const saved=copy(value);
          return request(()=>{
            key??=name==='versions'?rows().size+1:name==='versionInfo'?value.seq:value.key ?? value.id;
            rows().set(key,saved);return key;
          });
        }
        function openCursor(range){
          const req={};
          jobs.push(()=>{
            const list=all(range);
            function next(){
              const pair=list.shift();
              req.result=pair?{key:pair[0],value:copy(pair[1]),continue:()=>jobs.push(next)}:null;
              req.onsuccess();
            }
            next();
          });
          return req;
        }
        return {get:key=>request(()=>rows().get(key)),getKey:key=>request(()=>rows().has(key)?key:undefined),
          getAll:range=>request(()=>all(range).map(([,value])=>value)),getAllKeys:range=>request(()=>all(range).map(([key])=>key)),
          add:put,put,clear:()=>request(()=>rows().clear()),delete:key=>request(()=>rows().delete(key)),
          openCursor,openKeyCursor:openCursor,index:()=>({openCursor})};
      }};
    setImmediate(()=>{
      for(const name of names)pending[name]=copy(tables[name]);
      while(!aborted && jobs.length)jobs.shift()();
      if(aborted){tx.onabort();return;}
      if(mode==='readwrite'){writes.push([...names]);Object.assign(tables,pending);}
      tx.oncomplete?.();
    });
    return tx;
  }};
  const indexedDB={open(){const req={result:db};setImmediate(()=>req.onsuccess());return req;}};
  return {db,tables,writes,async open(){
    const env=runtime({indexedDB,localStorage,addEventListener(){}});
    if(!tables.library.has('current'))localStorage.setItem(env.TAStore.KEY,JSON.stringify(env.TAStore.emptyLibrary()));
    await env.TALibraryDB.start({});
    return env;
  }};
}
async function prepareStudio(){
  const disk=device(),env=await disk.open(),{editor,TAUI:ui,TAStudioDrafts:shelf}=env;
  const draft=env.TAFirstCardSample.create(ui.state.lib,'',fixed),s=editor.data();
  const [card,book]=items(draft);
  card.id=0;book.id='0';
  Object.assign(s,{mode:'create',brief:'我要渡口与药铺',plans:draft.plans,creationBatchId:'0',creationHistory:['原句']});
  const meta=editor.ensureProject(s);
  meta.firstCard=draft.firstCard;
  meta.memoryDigest.acceptedSummary=['先前采纳'];
  for(const plan of s.plans)await shelf.keep(plan,true);
  assert.equal(await editor.persist(),true);
  return {disk,env,editor,s,meta};
}
const readAll=env=>env.TALibraryDB.workingState(true,false,{includeSessions:true});

test('bundle adoption drains queued edits, writes once, reopens live work and restores both drafts and prior metadata on Undo',async()=>{
  const {disk,env,editor,s,meta}=await prepareStudio();
  const before=copy(meta),count=disk.writes.length;
  s.brief='最后一次输入';editor.schedulePersist();
  await editor.adoptBundle(0);
  assert.equal(meta.status,'adopted',JSON.stringify(env.notes));
  assert.equal(disk.writes.length-count,2,'one queued save followed by one adoption');
  const tables=disk.writes.at(-1);
  for(const name of ['creationSessions','drafts','versions','libraryRecords'])assert.ok(tables.includes(name));
  const read=await readAll(env),row=read.state.creationSessions[0];
  assert.equal(read.state.drafts.length,0);assert.equal(read.state.versions.length,2);
  assert.equal(read.library.characters[0].embeddedBookId,'0');
  assert.equal(row.boundWorks.characterId,0);assert.equal(row.boundWorks.bookId,'0');
  assert.equal(row.brief,s.brief);assert.equal(row.firstCard.delivery.adopted,true);
  assert.equal(row.updatedAt,meta.stamp);assert.equal(meta.updatedAt,meta.stamp);
  assert.equal(env.localStorage.getItem('quilvori.creation.active.v1'),row.id);
  assert.equal(JSON.parse(env.sessionStorage.getItem('realmweave-studio.v2')).project.stamp,meta.stamp);
  assert.deepEqual(plain(row.drafts),[]);assert.equal(row.memoryDigest.acceptedSummary.length,2);
  await editor.adoptBundle('0');
  assert.equal(disk.writes.length,count+2);
  const latest=copy(read.library);
  latest.characters[0].description='入库后手改';
  const reopened=await env.TACreationSessions.reopen(row.id,latest);
  assert.equal(reopened.card.description,'入库后手改');
  await editor.undo();
  const restored=await readAll(env);
  assert.equal(disk.writes.length,count+3);
  assert.equal(restored.library.characters.length,0);assert.equal(restored.library.worldBooks.length,0);
  assert.equal(restored.state.drafts.length,2);assert.equal(s.receipt,null);
  assert.equal(meta.status,'draft_ready');assert.equal(meta.title,s.brief);assert.equal(meta.renamed,before.renamed);
  for(const field of ['firstCard','boundWorks'])assert.deepEqual(plain(meta[field]),plain(before[field]));
  assert.deepEqual([...meta.memoryDigest.acceptedSummary],['先前采纳']);
  for(const p of s.plans)assert.equal(p.draftRevision,env.TAStudioDrafts.findSaved('0',p.task.slice(7)).draftRevision);
  assert.equal(restored.state.creationSessions[0].updatedAt,meta.stamp);
  const cold=await disk.open();
  assert.equal(cold.editor.data().plans.length,2);
  assert.equal(cold.editor.data().project.firstCard.delivery.adopted,false);
});

test('works-only replacement checks the retained shelf in the same transaction before preserving opening revisions',async()=>{
  const {disk,env,meta}=await prepareStudio(),api=env.TACreationSessions;
  const before=await api.get(meta.id),count=disk.writes.length;
  assert.deepEqual(plain(before.drafts.plans),[]);
  await env.TAUI.commitLibrary(env.TAStore.emptyLibrary(),[],false,null,{resetWorldEditors:true});
  assert.equal(disk.writes.length,count+1);
  const row=await api.get(meta.id),{state}=await readAll(env);
  assert.notEqual(row.libraryIdentity,before.libraryIdentity);
  assert.deepEqual(plain(row.firstCard.openings),plain(before.firstCard.openings));
  const draft={batchId:row.drafts.creationBatchId,firstCard:row.firstCard,plans:state.drafts.map(d=>d.plan)};
  const revised=env.TAFirstCard.revise(draft,targetOf(draft),{text:'听雨药铺新稿'});
  assert.equal(items(revised)[0].alternate_greetings[0],'听雨药铺新稿');
  await assert.rejects(api.save(before),{code:'library-revision'});
});

test('detachment trusts only both pending plans of the same batch and exact non-null revisions',()=>{
  const env=runtime(),api=env.TACreationSessions,draft=env.TAFirstCardSample.create(env.TAStore.emptyLibrary(),'',fixed);
  const row=()=>api.create({status:'draft_ready',firstCard:draft.firstCard,presetIds:[0],boundWorks:{bookId:0},
    drafts:{creationBatchId:0,plans:draft.plans}});
  const local=api.detach(row(),'next',true);
  assert.deepEqual(plain(local.firstCard.openings),plain(draft.firstCard.openings));
  assert.equal(local.boundWorks.bookId,null);assert.deepEqual(plain(local.presetIds),[]);
  const kept=copy(draft.plans);
  kept[0].batchId=0;
  assert.deepEqual(plain(api.detach(row(),'next',true,kept).firstCard.openings),plain(draft.firstCard.openings));
  for(const alter of [
    plans=>plans.pop(),plans=>plans.shift(),plans=>plans[1].batchId='other',
    plans=>plans.splice(0),plans=>plans[0].operations.push(null),plans=>plans[1].operations[0].kind='set',
    plans=>plans[0].operations[0].applied=true,plans=>plans[1].operations[0].applied=true,
    plans=>plans[0].operations[0].value.first_mes+='!',
    plans=>plans[0].operations[0].value.alternate_greetings[0]+='!',
    (_,r)=>r.firstCard.openings[0].revision=null,(_,r)=>r.firstCard.delivery.adopted=true,
    (_,r)=>delete r.drafts.creationBatchId,
  ]){
    const session=row(),shelf=copy(draft.plans);
    alter(shelf,session);api.detach(session,'next',true,shelf);
    assert.ok(session.firstCard.openings.every(o=>o.revision===null),String(alter));
    assert.equal(session.firstCard.delivery.adopted,false);
    assert.throws(()=>env.TAFirstCard.revise({...draft,firstCard:session.firstCard},targetOf(draft),{text:'过期'}),{code:'stale'});
  }
  const full=api.detach(row(),'next',false,draft.plans);
  assert.equal(full.drafts.creationBatchId,undefined);
  assert.ok(full.firstCard.delivery.generated && full.firstCard.openings.every(o=>o.revision===null));
});

test('undo after export or playtest restores the step in the single durable write, including legacy receipts',async()=>{
  for(const step of ['delivery','playtest'])for(const receipt of ['current','no-step','no-checkpoint']){
    const {disk,editor,env,s,meta}=await prepareStudio();
    await editor.adoptBundle(0);
    if(receipt==='current')assert.equal(s.receipt.sessionBefore.firstCard.step,'revise');
    if(receipt==='no-step')delete s.receipt.sessionBefore.firstCard.step;
    if(receipt==='no-checkpoint')delete s.receipt.sessionBefore;
    meta.firstCard.step=step;
    if(step==='delivery')meta.firstCard.delivery.exported=true;
    await editor.persist();
    const count=disk.writes.length;
    await editor.undo();
    const row=await env.TACreationSessions.get(meta.id);
    assert.equal(disk.writes.length,count+1);
    assert.ok(['drafts','creationSessions','libraryRecords'].every(table=>disk.writes.at(-1).includes(table)));
    assert.equal(row.firstCard.step,'revise',step+' '+receipt);
    assert.deepEqual(plain(row.firstCard.delivery),{generated:true,adopted:false,exported:false,stVerified:false});
    assert.deepEqual(plain(row.firstCard),plain(meta.firstCard));
  }
});

test('single-work adoption and undo preserve earlier bindings and keep a later manual edit on reopen',async()=>{
  const {disk,editor,env,s,meta}=await prepareStudio();
  const [card,book]=s.plans;
  const count=disk.writes.length;
  await editor.apply(card,undefined,undefined,true);
  assert.equal(meta.status,'draft_ready');
  assert.equal(meta.boundWorks.characterId,0);
  await editor.apply(book,undefined,undefined,true);
  assert.equal(meta.status,'adopted');
  meta.firstCard.budget.usedRequests=1;
  meta.firstCard.clarifications.push({question:'去哪里？',recommendation:'渡口',answer:'药铺',skipped:false});
  meta.memoryDigest=env.TACreationSessions.extractDigestPatch(meta.memoryDigest,{acceptedSummary:{add:['后加的笔记']}});
  await editor.persist();
  await editor.undo();
  assert.equal(disk.writes.length-count,4);
  const prior=await env.TACreationSessions.get(meta.id);
  assert.equal(prior.boundWorks.characterId,0);assert.equal(prior.boundWorks.bookId,null);
  assert.equal(prior.firstCard.delivery.adopted,false);
  assert.equal(prior.firstCard.budget.usedRequests,1);assert.equal(prior.firstCard.clarifications[0].answer,'药铺');
  assert.deepEqual([...prior.memoryDigest.acceptedSummary],['先前采纳','后加的笔记']);
  await editor.apply(book,undefined,undefined,true);
  const updated=copy(env.TAUI.state.lib);updated.characters[0].first_mes='手动修改的正文';
  await env.TAUI.commitLibrary(updated);
  const cold=await disk.open(),reopened=await cold.TACreationSessions.reopen(meta.id);
  assert.equal(reopened.card.first_mes,'手动修改的正文');assert.deepEqual(plain(reopened.session.drafts),[]);
});

test('two windows, failed session put or stale draft roll back adoption and Undo including history and all window flags',async()=>{
  for(const single of [false,true])for(const undo of [false,true])for(const cause of ['session','put','draft']){
    const {disk,env,editor,s,meta}=await prepareStudio(),adopt=()=>single?editor.apply(s.plans[0]):editor.adoptBundle('0');
    const initial=copy(s.plans[0]);
    if(undo){await adopt();assert.ok(s.receipt);}
    const other=await disk.open();
    if(cause==='session'){
      const peer=await other.TACreationSessions.get(meta.id);
      await other.TACreationSessions.save({...peer,title:'另一个窗口'});
    }else if(cause==='put')disk.db.failSession=true;
    else{
      if(undo)delete initial.draftRevision;
      initial.request='另一稿';
      await other.TAStudioDrafts.keep(initial,true);
    }
    const before=copy(disk.tables),local=plain({plans:s.plans,receipt:s.receipt,meta,lib:env.TAUI.state.lib});
    const label=JSON.stringify({single,undo,cause});
    if(undo)await editor.undo();else await adopt();
    assert.deepEqual(disk.tables,before,label);
    if(cause==='session'){
      assert.equal(meta.conflict,true,label);
      assert.equal(env.notes.at(-1).action.label,'另存为新会话');
      local.meta.conflict=true;
    }else assert.match(env.notes.at(-1).message,cause==='put'?/session put failed/:/草稿已在另一窗口更新/);
    assert.deepEqual(plain({plans:s.plans,receipt:s.receipt,meta,lib:env.TAUI.state.lib}),local,label);
  }
});

async function mergeFile(env,library,state,split=false){
  const {TABackupPreview:preview,TAFormats:formats,TAWorkBackup:backup,TALibraryDB:db}=env;
  const blob=await formats.backupBlob(formats.backupOf(library,state));
  const plan=await preview.prepare(blob,{indexed:true,revision:db.revision()});
  assert.equal(plan.summary.mergeError,'');
  const choices=new Map(plan.summary.firstPage.filter(c=>split && c.owner?.collection==='characters').map(c=>[c.key,'copy']));
  const {candidate,expectedState,token}=await plan.resolve('merge',choices);
  const transfer=backup.transfer({token},expectedState,'merge');
  await env.TAUI.commitLibrary(candidate,[],false,null,{transfer});
  const read=await readAll(env);
  const report=env.TARecoveryVerification.compare(candidate,read.library,{
    state:backup.expectedState(expectedState,transfer,db.identity()),diskState:read.state});
  assert.deepEqual(plain(report.differences),[]);
  return {read,summary:plan.summary};
}

test('source membership prevents both zero spellings binding a deleted card or book to a local stranger, even on reimport',async()=>{
  for(const id of [0,'0'])for(const kept of ['neither','book','card']){
    const disk=device(),env=await disk.open(),{TAStore:store,TACreationSessions:api}=env;
    const other=id===0?'0':0,source=store.emptyLibrary(),local=store.emptyLibrary();
    const idea='留住原句。';
    const draft=env.TAFirstCardSample.create(source,idea,{...fixed,lockedQuotes:[{slot:'scenario',text:idea}]});
    const [card,book]=items(draft),{firstCard}=draft;
    card.id=book.id=id;
    if(kept==='card')source.characters.push(card);
    else local.characters.push({id:other,name:'乙库角色'});
    if(kept==='book')source.worldBooks.push(book);
    else local.worldBooks.push({id:other,name:'乙库世界书',entries:[]});
    local.regexScripts.push({id:other,scriptName:'乙库正则'});
    source.regexScripts.push({id:'1',scriptName:'甲库正则'});
    await env.TAUI.commitLibrary(local);
    Object.assign(firstCard.delivery,{adopted:true,exported:true,stVerified:true});
    firstCard.clarifications.push({question:'何时',recommendation:'今晚',answer:'明晚',skipped:false});
    const row=api.create({id:'origin',status:'adopted',brief:idea,firstCard,messages:['甲库正文'],
      boundWorks:{characterId:id,bookId:id,statusId:id,regexIds:[id,1]},memoryDigest:{lockedFacts:['甲库记忆']}});
    const incoming={...empty(),creationSessions:[row]};
    for(let i=0;i<2;i++){
      const {read,summary}=await mergeFile(env,source,incoming);
      assert.equal(read.state.creationSessions.length,1);
      assert.deepEqual([...summary.copies],[]);
      const cold=await disk.open(),history=cold.TACreationSessions;
      const {session,card:live,book:liveBook}=await history.reopen('origin');
      assert.equal(live?.name,kept==='card'?card.name:undefined);
      assert.equal(liveBook?.name,kept==='book'?book.name:undefined);
      assert.deepEqual(plain(session.boundWorks),{characterId:kept==='card'?id:null,bookId:kept==='book'?id:null,statusId:null,regexIds:['1']});
      assert.deepEqual(plain(session.firstCard.delivery),{generated:true,adopted:false,exported:false,stVerified:false});
      assert.deepEqual(plain(session.firstCard.lockedQuotes),plain(firstCard.lockedQuotes));
      assert.deepEqual(plain(session.firstCard.clarifications),plain(firstCard.clarifications));
      assert.deepEqual([...session.messages],['甲库正文']);
      for(const [n,o] of session.firstCard.openings.entries())assert.equal(o.revision,kept==='card'?firstCard.openings[n].revision:null);
      for(const kind of ['character','world']){
        const valid=kind==='character'?kept==='card':kept==='book';
        assert.equal(await history.linkFor(kind,other),valid?'origin':null);
        assert.equal((await history.exportMemoryDigestFor(kind,other))?.lockedFacts[0],valid?'甲库记忆':undefined);
      }
    }
  }
});

test('a manual edit commits the text, opening revision and input cleanup once, or leaves all three untouched',async()=>{
  for(const fail of [true,false]){
    const {disk,env,editor,meta}=await prepareStudio();
    await editor.adoptBundle(0);
    assert.equal(await env.TACreationSessionsPanel.open(meta.id),true);
    const s=editor.data(),value='芦花渡口，雨停了。';
    Object.assign(s,{kind:'character',focusField:'first_mes',cardFields:['first_mes'],instruction:'手改开场'});
    const key=editor.manualKey(s,editor.current());
    s.manualEdits[key]=value;
    const original=env.TAUI.state.lib.characters[0].first_mes;
    const count=disk.writes.length,commit=env.TAUI.commitLibrary;
    env.TAUI.commitLibrary=(...args)=>{disk.db.failSession=fail;return commit(...args);};
    await editor.manualSave({querySelector:()=>({value})});
    await env.NIJANStudio.flushPersist();
    const {session,card}=await env.TACreationSessions.reopen(meta.id);
    assert.equal(card.first_mes,fail?original:value,JSON.stringify(env.notes));
    assert.equal(disk.writes.length-count,fail?1:2,'pending hand edit and at most one adoption');
    assert.equal(session.firstCard.openings[0].revision,env.TAFirstCard.revision(card.first_mes));
    const pending=session.messages.find(m=>m.kind==='pending');
    assert.equal(pending.manualEdits[key],fail?value:undefined);
    assert.equal(s.manualEdits[key],fail?value:undefined);
    if(!fail){
      await editor.undo();
      const restored=await env.TACreationSessions.reopen(meta.id);
      assert.equal(restored.card.first_mes,original);
      assert.equal(restored.session.firstCard.openings[0].revision,env.TAFirstCard.revision(original));
    }
  }
});

test('wrong library identity, moved head and a superseded Studio operation cannot commit a prepared session',async()=>{
  for(const cause of ['identity','head','guard']){
    const {disk,env,editor,s,meta}=await prepareStudio();
    const save=env.TAStore.save;
    if(cause==='head'){
      const peer=await disk.open();
      const other=copy(peer.TAUI.state.lib);other.characters.push({id:'peer',name:'另一窗口'});
      await peer.TAUI.commitLibrary(other);
    }else env.TAStore.save=(...args)=>{
      if(cause==='identity')args.at(-1).libraryIdentity='another-library';
      else editor.ctx.revision++;
      return save(...args);
    };
    const before=copy(disk.tables),plans=plain(s.plans);
    await editor.adoptBundle('0');
    assert.deepEqual(disk.tables,before,cause);assert.deepEqual(plain(s.plans),plans);
    assert.equal(s.receipt,null);assert.equal(meta.status,'draft_ready');assert.equal(meta.boundWorks.characterId,null);
    assert.match(env.notes.at(-1).message,/资料库已变化/);
  }
});

test('preview, commit and replay preserve missing excerpts and builtins, disable stale reviews and project pending peers',async()=>{
  const disk=device(),env=await disk.open(),{TAStore:store,TACreationSessions:api,TAWorldBlueprint:bp}=env;
  const local=store.emptyLibrary(),source=store.emptyLibrary(),draft=env.TAFirstCardSample.create(source,'',fixed);
  const [card,book]=items(draft);
  card.id=0;book.id='0';
  local.characters.push({id:'0',name:'乙库卡'});local.worldBooks.push({id:0,name:'乙库书',entries:[]});
  const document={...env.TAWritingReferences.fromText('甲.txt','保留这句原文。'),id:0,edition:'one'};
  const pin=bp.selectDocument(document,'verbatim');
  for(const id of ['0','snapshot:missing:0'])local.writingReferences.push({...env.TAWritingReferences.fromText('乙.txt','无关文档。'),id,edition:'one'});
  local.authoringPresets.push({...env.TAAuthoringPresets.fromEntry({comment:'乙',content:'乙',keys:['乙']}),id:'0'});
  await env.TAUI.commitLibrary(local);
  const builtins=Array.from(env.TAAuthoringPresets.builtins(),p=>p.id);
  const blueprint=bp.project({cardId:0,bookId:'0',materials:[pin],rows:[
    {comment:'继承',source:'inherit',sourceBookId:'0',sourceEntryId:0,content:'已写好的正文',state:'done'},
    {comment:'文档',source:'verbatim',referenceId:0},{comment:'预设',source:'preset',presetId:0},
    {comment:'内置',source:'preset',presetId:builtins[0]},
  ]});
  const refs={cardId:0,bookId:'0'},creationRefOptions={bookId:0,mode:'selected',selectedIds:['0']};
  for(const plan of draft.plans)plan.creationInput={...refs,modules:['character','world'],castIds:['0'],creationRefOptions,writingSelections:[pin]};
  const quick={...env.NIJANAI.proposal(source,'create:quick',{quick:{name:'出发',replies:[{label:'启程',message:'走吧'}]}}),
    batchId:'0',result:{quick:{name:'出发'}}};
  quick.operations[0].value.workSource={characterId:0,bookId:'0',entryIds:[]};
  const edit={task:'edit',scope:JSON.stringify(['character','0',0]),operations:[{kind:'set',path:['characters'],id:0}]};
  const pair={task:'pair-review',pair:{...refs},operations:[{kind:'set',path:['worldBooks'],id:0,entryId:0}]};
  const row=api.create({status:'draft_ready',id:'draft-session',presetIds:[0,...builtins],writingSelections:[pin],blueprint,
    messages:[{kind:'pending',plans:[edit,pair],text:'保留消息'},{scope:edit.scope,text:'保留正文'}],
    drafts:{creationReferences:refs,creationRefOptions,creationCast:[0],pairSelection:refs,creationBatchId:0,
      plans:[...draft.plans,quick,edit,pair],creationMessage:'保留草稿'}});
  const incoming={...empty(),creationSessions:[row],drafts:draft.plans.map(plan=>({time:1,plan}))};
  for(let attempt=0;attempt<2;attempt++){
    const {read}=await mergeFile(env,source,incoming),{state}=read,restored=state.creationSessions[0];
    assert.equal(state.creationSessions.length,1);assert.equal(state.drafts.length,2);
    assert.deepEqual([...restored.presetIds],builtins);
    const form=restored.drafts,p=restored.blueprint;
    assert.equal(p.cardId,null);assert.equal(p.bookId,null);
    assert.equal(p.rows[0].sourceBookId,null);assert.equal(p.rows[0].sourceEntryId,null);
    assert.equal(p.rows[0].content,'已写好的正文');assert.equal(p.rows[0].state,'done');
    assert.equal(p.rows[1].referenceId,null);assert.equal(p.rows[2].presetId,null);assert.equal(p.rows[3].presetId,builtins[0]);
    assert.deepEqual(plain(form.creationReferences),{cardId:'',bookId:''});
    assert.deepEqual(plain(form.creationRefOptions),{bookId:'',mode:'auto',selectedIds:[]});
    assert.equal(form.pairSelection.cardId,'');assert.equal(form.pairSelection.bookId,'');assert.equal(form.detachedTarget,true);
    assert.deepEqual([...form.detachedReferences].sort(),['book','card','cast','preset']);
    assert.equal(form.creationMessage,'保留草稿');assert.equal(restored.messages[0].text,'保留消息');
    assert.equal(restored.messages[1].scope,'detached');assert.equal(restored.messages[1].text,'保留正文');
    for(const plan of [...form.plans.slice(3),...restored.messages[0].plans]){
      assert.equal(plan.detached,true);assert.equal(plan.scope,'detached');assert.equal(plan.operations.length,0);
    }
    const sources=[restored.writingSelections,p.materials];
    for(const plan of [...state.drafts.map(d=>d.plan),...form.plans.slice(0,2)]){
      const input=plan.creationInput;
      assert.equal(input.cardId,'');assert.equal(input.bookId,'');assert.deepEqual([...input.castIds],[]);
      assert.deepEqual([...input.creationRefOptions.selectedIds],[]);
      assert.ok(!store.sameId(plan.operations[0].value.id,0));
      sources.push(input.writingSelections);
    }
    for(const [item] of sources){
      assert.match(item.id,/^snapshot:missing:/);assert.equal(store.byId(local.writingReferences,item.id),null);
      assert.equal(item.parts[0].text,'保留这句原文。');
    }
    const link=form.plans[2].operations[0].value.workSource;
    assert.equal(link.characterId,state.drafts[0].plan.operations[0].value.id);
    assert.equal(link.bookId,state.drafts[1].plan.operations[0].value.id);
  }
});

test('an explicit backup copy binds only the copy, and omitting incoming session history retains the receiving library history',async()=>{
  const disk=device(),env=await disk.open(),{TAStore:store,TACreationSessions:api}=env;
  const source=store.emptyLibrary(),local=store.emptyLibrary();
  source.characters.push({id:0,name:'源角色'});local.characters.push({id:'0',name:'本机角色'});
  await env.TAUI.commitLibrary(local);
  await api.save(api.create({id:'local',boundWorks:{characterId:0},status:'adopted'}));
  const {read}=await mergeFile(env,source,{...empty(),creationSessions:[
    api.create({id:'source',status:'adopted',boundWorks:{characterId:0},memoryDigest:{lockedFacts:['甲库记忆']}})]},true);
  assert.equal(read.library.characters.length,2);
  const {session,card}=await api.reopen('source');
  assert.equal(card.name,'源角色');assert.ok(!store.sameId(card.id,0));assert.equal(session.boundWorks.characterId,card.id);
  assert.equal(await api.linkFor('character',0),'local');
  assert.equal(await api.exportMemoryDigestFor('character','0'),null);
  const before=plain(await api.list());
  await mergeFile(env,store.emptyLibrary(),empty());
  assert.deepEqual(plain(await api.list()),before);
});

test('a pending embedded book follows its projected draft in either order and a deleted explicit source cannot capture it',async()=>{
  for(const reverse of [false,true]){
    const disk=device(),env=await disk.open(),lib=env.TAStore.emptyLibrary();
    lib.worldBooks.push({id:'0',name:'无关书',entries:[]});
    lib.assets.push({id:'0',name:'无关头像',dataUrl:''});
    await env.TAUI.commitLibrary(lib);
    const draft=env.TAFirstCardSample.create(lib,'',fixed);
    const [card,book]=items(draft);
    book.id=0;card.embeddedBookId=0;card.avatarAssetId=0;card.expressionAssetIds=[0];
    const drafts=draft.plans.map(plan=>({plan,time:1}));
    if(reverse)drafts.reverse();
    for(let i=0;i<2;i++){
      const {read}=await mergeFile(env,env.TAStore.emptyLibrary(),{...empty(),drafts});
      assert.equal(read.state.drafts.length,2);
      const work=task=>read.state.drafts.find(d=>d.plan.task===task).plan.operations[0].value;
      const actor=work('create:character'),world=work('create:world');
      assert.ok(!env.TAStore.sameId(world.id,0));
      assert.equal(actor.embeddedBookId,world.id);
      assert.equal(actor.avatarAssetId,null);
      assert.equal(actor.expressionAssetIds.length,0);
    }
  }
});

test('numeric and string zero batches share one alias across drafts, scope, session and model records, even on replay',async()=>{
  for(const [localId,sourceId] of [[0,0],['0',0],[0,'0']]){
    const disk=device(),env=await disk.open(),lib=env.TAStore.emptyLibrary();
    const local=env.TAFirstCardSample.create(lib,'本机手稿',fixed).plans[0];
    local.batchId=localId;
    const {plans}=env.TAFirstCardSample.create(lib,'导入的手稿',fixed);
    plans[0].batchId=sourceId;plans[1].batchId=sourceId===0?'0':0;
    for(const plan of plans)delete plan.creationInput.modules;
    const session=env.TACreationSessions.create({id:'incoming',status:'draft_ready',
      drafts:{creationBatchId:sourceId,plans,writingDraftId:plans[0].id}});
    const incoming={...empty(),drafts:plans.map(plan=>({plan,time:1})),creationSessions:[session],
      records:[{id:'reply',task:'create:character',startedAt:fixed.createdAt,output:'{}',workBatch:sourceId}]};
    const alias='0~backup';
    const merged=env.TAWorkBackup.merge({...empty(),drafts:[{plan:local,time:1}]},incoming,lib).state;
    assert.equal(merged.creationSessions[0].drafts.creationBatchId,alias);
    assert.equal(merged.records[0].workBatch,alias);
    await env.TAStudioDrafts.keep(local,true);
    for(let pass=0;pass<2;pass++){
      const {read,summary}=await mergeFile(env,lib,incoming),state=read.state;
      if(pass)assert.deepEqual([...summary.copies],[]);
      assert.equal(state.drafts.length,3);
      assert.equal(state.creationSessions.length,1);assert.equal(state.records.length,1);
      assert.equal(state.records[0].workBatch,alias);
      const form=state.creationSessions[0].drafts;
      assert.equal(form.creationBatchId,alias);
      const imported=state.drafts.map(d=>d.plan).filter(p=>p.batchId===alias);
      assert.equal(imported.length,2);
      for(const p of imported){
        assert.deepEqual([...p.creationInput.modules],['character','world']);
        const preview=form.plans.find(item=>item.task===p.task);
        assert.equal(preview.batchId,alias);assert.equal(preview.id,p.id);
        assert.equal(p.scope,'create:'+alias+':'+p.task.slice(7));assert.equal(preview.scope,p.scope);
      }
      assert.equal(env.TAStudioDrafts.findSaved(0,'character').operations[0].value.scenario,'本机手稿');
      assert.equal(env.TAStudioDrafts.findSaved(form.creationBatchId,'character').operations[0].value.scenario,'导入的手稿');
    }
  }
});

test('a deleted script speaker stays blank and blocks adoption even if the receiving library has a literal null ID',async()=>{
  const disk=device(),env=await disk.open(),lib=env.TAStore.emptyLibrary();
  lib.characters.push({id:'0',name:'本机角色'},{id:'null',name:'也不能绑定'});
  await env.TAUI.commitLibrary(lib);
  const result={script:{name:'旧剧本',beats:[{speaker:'0',line:'等一等。'},{speaker:'narrator',line:'雨停了。'}]}};
  const plan={...env.NIJANAI.proposal(lib,'create:script',result),batchId:0,result};
  plan.operations[0].value.beats[0].speaker=0;
  const row=env.TACreationSessions.create({status:'draft_ready',drafts:{creationBatchId:'0',plans:[plan]}});
  const {read}=await mergeFile(env,env.TAStore.emptyLibrary(),{...empty(),creationSessions:[row]});
  const pending=read.state.creationSessions[0].drafts.plans[0];
  assert.deepEqual(Array.from(pending.operations[0].value.beats,b=>b.speaker),['','narrator']);
  assert.throws(()=>env.NIJANAI.commit(read.library,pending),/请先应用剧本引用/);
  assert.equal(read.library.scripts.length,0);
});

test('English first-card keys match both the brief and the intended greeting case-insensitively',()=>{
  const env=runtime(),lib=env.TAStore.emptyLibrary(),{brief,candidate}=env.TAFirstCardSample.ferry(true);
  brief.locations[0].keywords=['reed ferry'];
  candidate.world.entries[0].keys=['reed ferry'];
  candidate.world.entries[1].keys=['rainbell pharmacy'];
  const firstCard=env.NIJANAI.validate('first-card:brief',brief,fixed);
  const {batchId,plans}=env.NIJANAI.validate('first-card:draft',candidate,{...fixed,firstCard,library:lib});
  const {next}=env.TACreationBundle.prepare(lib,plans,batchId,env.TAUI.t);
  const [card]=next.characters,[book]=next.worldBooks;
  for(const greetingIndex of [0,1]){
    const session=env.TAPlaytest.createSession({cardId:card.id,bookId:book.id,greetingIndex,
      scanDepth:1,budget:500,contextWindow:8192,recursion:false},card);
    const {assembled}=env.TAPlaytest.buildTurn(session,next);
    assert.deepEqual(Array.from(assembled.simulation.selected,r=>r.entry.id),[book.entries[greetingIndex].id]);
  }
  candidate.character.first_mes+=' RAINBELL PHARMACY';
  assert.throws(()=>env.NIJANAI.validate('first-card:draft',candidate,{firstCard}),{code:'invalid-result'});
});

test('a stale two-opening snapshot cannot drop a third opening when revising the second',()=>{
  const env=runtime(),draft=env.TAFirstCardSample.create(env.TAStore.emptyLibrary());
  const firstCard=copy(draft.firstCard),target=targetOf(draft),third='桥头的灯亮了。';
  draft.firstCard.openings.push({id:0,slot:'alternate_greetings[1]',label:'桥头',revision:env.TAFirstCard.revision(third)});
  items(draft)[0].alternate_greetings.push(third);
  draft.plans[0].result.character.alternate_greetings.push(third);
  const original=plain(draft),revise=state=>env.NIJANAI.validate('first-card:revise',{text:'听雨药铺亮着灯。'},{draft,firstCard:state,target});
  assert.throws(()=>revise(firstCard),{code:'stale'});
  assert.deepEqual(plain(draft),original);
  const updated=revise(draft.firstCard);
  assert.equal(items(updated)[0].alternate_greetings[1],third);
  assert.deepEqual(plain(updated.firstCard.openings[2]),original.firstCard.openings[2]);
});

async function changeFromPeer(disk,id){
  const peer=(await disk.open()).TACreationSessions;
  return peer.save({...await peer.get(id),title:'来自另一窗口'});
}

test('external adoption and undo never read or write the unrelated create or pair session revision',async()=>{
  for(const mode of ['create','pair'])for(const stale of [true,false]){
    const {disk,env,editor,s}=await prepareStudio();
    s.mode=mode;
    if(mode==='pair')s.pairSelection={cardId:'',bookId:'',entries:null,note:'单独的精修'};
    const meta=editor.ensureProject(s);
    await editor.persist();
    if(stale)await changeFromPeer(disk,meta.id);
    const before=copy(disk.tables.creationSessions),original=plain(meta),count=disk.writes.length;
    env.TAUI.state.route='regex';
    const plan=env.NIJANAI.proposal(env.TAUI.state.lib,'create:regex',{
      regex:{scriptName:'独立页面正则',findRegex:'/river/g',replaceString:'ferry'}});
    const receipt=await env.NIJANStudio.applyExternal(plan);
    await env.NIJANStudio.flushPersist();
    assert.equal(receipt.external,true);assert.equal(receipt.sessionBefore,undefined);
    assert.equal((await readAll(env)).library.regexScripts[0].scriptName,'独立页面正则');
    assert.deepEqual(disk.tables.creationSessions,before);assert.deepEqual(plain(meta),original);
    await editor.undo();await env.NIJANStudio.flushPersist();
    assert.equal((await readAll(env)).library.regexScripts.length,0);assert.equal(s.receipt,null);
    assert.deepEqual(disk.tables.creationSessions,before);assert.deepEqual(plain(meta),original);
    assert.equal(disk.writes.length-count,2);
    assert.ok(disk.writes.slice(count).every(tables=>!tables.includes('creationSessions')));
    assert.ok(!env.notes.some(note=>note.id==='session-save'));
  }
});

test('both a debounced and an existing conflict produce exactly one recovery action on apply, bundle adoption and undo',async()=>{
  for(const single of [true,false])for(const undo of [false,true]){
    const {env,disk,editor,s,meta}=await prepareStudio();
    const adopt=()=>single?editor.apply(s.plans[0],undefined,undefined,true):editor.adoptBundle(0);
    if(undo){await adopt();assert.ok(s.receipt);}
    await changeFromPeer(disk,meta.id);
    const before=copy(disk.tables),receipt=s.receipt,plans=plain(s.plans);
    s.brief='防抖保存还没完成';editor.schedulePersist();
    for(let click=0;click<2;click++){
      env.notes.length=0;
      if(undo)await editor.undo();
      else if(single)await assert.rejects(adopt(),{code:'session-conflict'});
      else await adopt();
      assert.equal(meta.conflict,true);assert.equal(s.receipt,receipt);assert.deepEqual(plain(s.plans),plans);
      assert.deepEqual(disk.tables,before);
      assert.deepEqual(env.notes.map(n=>n.message),['创作会话已在别处更新，请重新打开。']);
      assert.equal(env.notes[0].kind,'warning');assert.equal(env.notes[0].action.label,'另存为新会话');
    }
  }
});

test('forking after an adoption conflict allows a fresh adoption and undo without changing the original session',async()=>{
  const {disk,env,editor,s,meta}=await prepareStudio();
  const original=await changeFromPeer(disk,meta.id);
  const prior=plain((await readAll(env)).state.drafts);
  await editor.adoptBundle(0);
  assert.equal(meta.conflict,true);
  assert.equal(await env.notes.at(-1).action.onClick(),true);
  assert.notEqual(meta.id,original.id);
  const batch=s.creationBatchId;
  assert.ok(!env.TAStore.sameId(batch,0));
  assert.equal((await readAll(env)).state.drafts.length,4);
  await editor.adoptBundle(batch);
  assert.equal(s.receipt.sessionBefore.id,meta.id);assert.equal(meta.status,'adopted');
  assert.deepEqual(plain((await readAll(env)).state.drafts),prior);
  await editor.undo();
  assert.equal(s.receipt,null);assert.equal(meta.status,'draft_ready');
  const {state,library}=await readAll(env);
  assert.equal(state.drafts.length,4);
  assert.deepEqual(plain(state.drafts.filter(d=>env.TAStore.sameId(d.plan.batchId,0))),prior);
  assert.equal(state.drafts.filter(d=>d.plan.batchId===batch).length,2);
  assert.equal(library.characters.length,0);assert.equal(library.worldBooks.length,0);
  assert.deepEqual(plain(await env.TACreationSessions.get(original.id)),plain(original));
});

test('forking after an undo conflict clears only the old session receipt chain, including the window cache',async()=>{
  for(const chain of ['direct','previous','unrelated']){
    const {disk,env,editor,s,meta}=await prepareStudio();
    await editor.adoptBundle(0);
    const prior=await changeFromPeer(disk,meta.id);
    await editor.undo();
    assert.equal(meta.conflict,true);assert.equal(s.receipt.sessionBefore.id,prior.id);
    if(chain==='previous')s.receipt={proposalId:'later',previous:s.receipt};
    if(chain==='unrelated')s.receipt={proposalId:'external',external:true};
    const retained=chain==='unrelated'?s.receipt:null;
    assert.equal(await env.notes.at(-1).action.onClick(),true);
    assert.notEqual(meta.id,prior.id);assert.equal(s.receipt,retained);
    const cached=JSON.parse(env.sessionStorage.getItem('realmweave-studio.v2'));
    assert.equal(cached.project.id,meta.id);assert.deepEqual(cached.receipt,plain(retained));
    const current=await env.TACreationSessions.get(meta.id);
    assert.equal(current.status,'adopted');assert.deepEqual(plain(current.boundWorks),plain(prior.boundWorks));
    assert.deepEqual(plain(await env.TACreationSessions.get(prior.id)),plain(prior));
    if(!retained)await editor.undo();
    assert.equal((await readAll(env)).library.characters.length,1);
  }
});

test('a failed session fork restores metadata and leaves its undo receipt available for another try',async()=>{
  const {disk,env,editor,s,meta}=await prepareStudio();
  await editor.adoptBundle(0);await changeFromPeer(disk,meta.id);await editor.undo();
  const before=plain(meta),receipt=s.receipt,fork=env.notes.at(-1).action.onClick;
  disk.db.failSession=true;
  assert.equal(await fork(),false);
  assert.deepEqual(plain(meta),before);assert.equal(s.receipt,receipt);
  const cached=JSON.parse(env.sessionStorage.getItem('realmweave-studio.v2'));
  assert.deepEqual(cached.project,before);assert.deepEqual(cached.receipt,plain(receipt));
  assert.equal(disk.tables.creationSessions.size,1);
  disk.db.failSession=false;
  assert.equal(await fork(),true);assert.equal(s.receipt,null);
});

test('a rejected fork restores the conflicted owner before reporting the error',async()=>{
  const {disk,env,editor,s,meta}=await prepareStudio();
  await editor.adoptBundle(0);await changeFromPeer(disk,meta.id);await editor.undo();
  const before=plain(meta),receipt=s.receipt;
  let rendered;
  const attempt=()=>env.TACreationSessionsPanel.fork(editor.ctx,s,meta,
    async()=>{throw Error('snapshot failed');},()=>{rendered=plain(meta);});
  await assert.rejects(attempt(),/snapshot failed/);
  assert.deepEqual(plain(meta),before);assert.deepEqual(rendered,before);assert.equal(s.receipt,receipt);
  assert.equal(disk.tables.creationSessions.size,1);
});

test('non-overlapping zero batches keep the first ID type and replay either single-work backup without copies',()=>{
  const env=runtime(),lib=env.TAStore.emptyLibrary(),backup=env.TAWorkBackup;
  for(const [first,other] of [[0,'0'],['0',0]]){
    const parts=env.TAFirstCardSample.create(lib,'',fixed).plans.map((plan,i)=>{
      plan.batchId=i?other:first;
      return backup.normalize({...empty(),drafts:[{time:1,plan}]});
    });
    let state=parts[0];
    for(const input of [parts[1],...parts]){
      const result=backup.merge(state,input,lib);
      assert.deepEqual([...result.copies],[]);
      state=result.state;
      assert.deepEqual(Array.from(state.drafts,d=>d.plan.batchId),[first,first]);
    }
  }
});

test('an unsplit numeric batch keeps its ID, and equivalent spellings neither duplicate nor bypass draft validation',()=>{
  const env=runtime(),lib=env.TAStore.emptyLibrary(),backup=env.TAWorkBackup;
  const [card]=env.TAFirstCardSample.create(lib,'',fixed).plans;
  card.batchId=0;
  const state=backup.normalize({...empty(),drafts:[{time:1,plan:card}]});
  const merged=backup.merge(empty(),state,lib).state;
  assert.equal(merged.drafts[0].plan.batchId,0);
  const replay=copy(state);
  replay.drafts[0].plan.batchId='0';
  const again=backup.merge(merged,replay,lib);
  assert.equal(again.state.drafts.length,1);assert.deepEqual([...again.copies],[]);
  assert.throws(()=>backup.normalize({...empty(),drafts:[...state.drafts,...replay.drafts]}),/draft.batch/);
  for(const batchId of [null,'',false,1.5,{}]){
    assert.throws(()=>backup.normalize({...empty(),drafts:[{time:1,plan:{...card,batchId}}]}),/draft.plan/);
  }
});

test('detached history metadata keeps pending instructions, scoped messages and the draft status across saves',async()=>{
  for(const adopted of [false,true])for(const count of [1,3]){
    const disk=device(),env=await disk.open(),{TACreationSessions:api,TACreationSessionsPanel:panel}=env;
    const ctx=env.editor.ctx,first=env.TAFirstCardSample.create(env.TAStore.emptyLibrary(),'',fixed).firstCard;
    const messages=[{kind:'pending',role:'user',instruction:'下次补上船夫的来信。',text:'',plans:[]}];
    if(count===3)messages.unshift(...['user','assistant'].map(role=>({role,text:'精修消息',scope:'["character",0,"0"]'})));
    const row=api.create({id:0,title:'历史',firstCard:first,status:adopted?'adopted':'draft_ready',
      drafts:{creationBatchId:0},messages,boundWorks:{characterId:0,bookId:'0'}});
    await api.save(api.detach(row,env.TALibraryDB.identity()),null);
    const prior=await api.get(0),s=ctx.state=env.editor.sessionState(await api.reopen('0')),meta=s.project;
    assert.equal(env.TAFirstCardPanel.readOnly(s),true);
    const pointer='quilvori.creation.active.v1';
    for(const patch of [{title:'改名',messages:[],status:'drafting'},{pinned:true}]){
      assert.ok(await panel.patchHistory(ctx,s,meta,patch,pointer,env.editor.saveSession));
      await env.editor.persist();
      const saved=await api.get('0');
      assert.equal(meta.stamp,saved.updatedAt);assert.equal(meta.updatedAt,saved.updatedAt);
      assert.equal(meta.renamed,true);assert.equal(saved.title,'改名');
      assert.equal(JSON.parse(env.sessionStorage.getItem('realmweave-studio.v2')).project.stamp,saved.updatedAt);
      assert.equal(JSON.parse(env.sessionStorage.getItem(pointer)).project.stamp,saved.updatedAt);
      assert.equal(env.localStorage.getItem(pointer),'0');
      assert.deepEqual(plain(saved),plain({...prior,title:'改名',updatedAt:saved.updatedAt,pinned:!!patch.pinned}));
    }
    const {library,state}=await readAll(env);
    const file=await env.TAFormats.backupBlob(env.TAFormats.backupOf(library,state));
    const restored=(await env.TAFormats.readBackupFile(file)).workState.creationSessions[0];
    for(const field of ['messages','firstCard','status','boundWorks','drafts'])assert.deepEqual(plain(restored[field]),plain(prior[field]));
    const peer=await changeFromPeer(disk,'0');
    await assert.rejects(panel.patchHistory(ctx,s,meta,{title:'过期'},pointer,env.editor.saveSession),{code:'session-conflict'});
    assert.deepEqual(plain(await api.get(0)),plain(peer));
  }
});

test('ordinary detached reviews keep messages without a live target, never with ID zero',async()=>{
  const disk=device(),env=await disk.open(),{editor,TACreationSessions:api}=env;
  const messages=[{role:'user',scope:'detached',text:'改稿'},{role:'assistant',scope:'detached',text:'留存'},
    {kind:'pending',role:'user',text:'',instruction:'未发送'}];
  const saved=await api.save(api.create({status:'adopted',messages}));
  const s=editor.ctx.state=editor.sessionState(await api.reopen(saved.id));
  assert.equal(s.instruction,'未发送');await editor.persist();
  const row=await api.get(saved.id);
  assert.deepEqual(Array.from(row.messages,m=>m.text),['改稿','留存','']);
  assert.equal(row.messages[2].instruction,'未发送');
  for(const id of [0,'0'])for(const field of ['cardId','bookId'])
    assert.equal(editor.matchesEditScope(messages[0],{[field]:id}),false);
});

test('session merge reserves empty batches, splits matching manuscripts and replays the same import exactly once',async()=>{
  for(const localDraft of [false,true])for(const incomingDraft of [false,true])for(const id of ['0',0]){
    const disk=device(),env=await disk.open(),lib=env.TAStore.emptyLibrary(),api=env.TACreationSessions;
    const incomingId=id===0?'0':0;
    const draft=env.TAFirstCardSample.create(lib,'渡口来信',fixed);
    const [actor,book]=items(draft),[cardPlan,bookPlan]=draft.plans;
    actor.embeddedBookId=book.id;book.entries[0].workSource={statusBar:true,bookId:book.id,characterId:actor.id};
    cardPlan.draftDiff=[{id:actor.id,kind:'set',field:'name'}];
    cardPlan.relay={selected:'draft',other:{operations:copy(cardPlan.operations),result:copy(cardPlan.result)}};
    bookPlan.lockedEntryIds=[book.entries[1].id];
    const seed=(ready,batch,title)=>{
      const firstCard=ready?copy(draft.firstCard):env.TAFirstCard.project(env.TAFirstCardSample.ferry(false).brief,{batchId:batch});
      firstCard.budget={maxRequests:3,usedRequests:2,outcomeUnknown:true};
      firstCard.lockedQuotes=[{slot:'first_mes',text:'铜铃'}];
      firstCard.clarifications=[{question:'何时',recommendation:'夜',answer:'黎明',skipped:false}];
      const plans=ready?copy(draft.plans):[];
      for(const p of plans)p.batchId=batch;
      return api.create({id:0,title,status:ready?'draft_ready':'drafting',firstCard,
        drafts:{creationBatchId:batch,plans,writingDraftId:plans[0]?.id,annotations:{[cardPlan.id]:'批注'},draftRequests:{[cardPlan.id]:'改稿'}}});
    };
    if(localDraft)for(const plan of copy(draft.plans)){plan.batchId=id;await env.TAStudioDrafts.keep(plan,true);}
    const local=seed(localDraft,id,'本机');
    await api.save(local);
    const source=seed(incomingDraft,incomingId,'备份');
    const {state:before}=await readAll(env);
    const drafts=incomingDraft?(localDraft?copy(before.drafts):draft.plans.map(plan=>({time:5,plan:copy(plan)}))):[];
    for(const d of drafts)d.plan.batchId=incomingId;
    const incoming={...empty(),drafts,creationSessions:[source],
      records:[{id:'reply',task:'create:character',startedAt:fixed.createdAt,workBatch:incomingId,output:'{}'}]};
    for(let i=0;i<3;i++){
      const {read:{state},summary}=await mergeFile(env,lib,incoming);
      const label=JSON.stringify({i,localDraft,incomingDraft,id});
      if(i)assert.deepEqual([...summary.copies],[],label);
      assert.equal(state.creationSessions.length,2,label);
      assert.equal(state.drafts.length,(Number(localDraft)+Number(incomingDraft))*2,label);
      assert.equal(state.records.length,1,label);assert.equal(state.records[0].workBatch,'0~backup',label);
      const one=env.TAStore.byId(state.creationSessions,0),two=env.TAStore.byId(state.creationSessions,'0~backup');
      assert.equal(one.drafts.creationBatchId,id);assert.equal(two.drafts.creationBatchId,'0~backup');
      assert.deepEqual(plain(two.firstCard),plain(source.firstCard));
      const group=batch=>state.drafts.filter(d=>env.TAStore.sameId(d.plan.batchId,batch));
      assert.deepEqual(plain(group(id)),plain(before.drafts));
      if(!incomingDraft)continue;
      const plans=group('0~backup').map(d=>d.plan),form=two.drafts;
      assert.ok(env.TAFirstCard.verifyDraft(two.firstCard,plans));
      const [a,b]=plans.map(p=>p.operations[0].value);
      assert.equal(a.embeddedBookId,b.id);assert.equal(b.entries[0].workSource.characterId,a.id);
      assert.equal(b.entries[0].workSource.bookId,b.id);
      assert.equal(plans[0].draftDiff[0].id,a.id);assert.equal(plans[0].relay.other.operations[0].value.id,a.id);
      assert.equal(form.writingDraftId,plans[0].id);assert.equal(form.annotations[plans[0].id],'批注');
      assert.equal(form.draftRequests[plans[0].id],'改稿');
      for(const [n,plan] of plans.entries()){
        assert.equal(form.plans[n].id,plan.id);assert.equal(form.plans[n].scope,'create:0~backup:'+plan.task.slice(7));
        assert.equal(form.plans[n].operations[0].key,plan.operations[0].key);
        // Even a local idea without drafts will need these deterministic IDs.
        assert.notEqual(plan.id,draft.plans[n].id);
        assert.notEqual(plan.operations[0].key,draft.plans[n].operations[0].key);
        assert.notEqual(plan.operations[0].value.id,items(draft)[n].id);
      }
    }
    if(!localDraft && incomingDraft){
      for(const plan of draft.plans)await env.TAStudioDrafts.keep(plan,true);
      assert.equal((await readAll(env)).state.drafts.length,4);
    }
  }
});

test('conflict copies save a new batch and its pending drafts in one write or leave the old view untouched',async()=>{
  for(const first of [true,false])for(const generated of [true,false]){
    const {env,disk,editor,s,meta}=await prepareStudio();
    if(!first)delete meta.firstCard;
    else{
      meta.firstCard.budget={usedRequests:3,maxRequests:3,outcomeUnknown:true};
      meta.firstCard.lockedQuotes=[{slot:'first_mes',text:'铜铃'}];
      meta.firstCard.clarifications=[{question:'几点？',recommendation:'清晨',answer:'午后',skipped:false}];
    }
    if(!generated){
      for(const p of s.plans)await env.TAStudioDrafts.discard(p);
      s.plans=[];
      if(first){
        meta.firstCard=env.TAFirstCard.detach(meta.firstCard);
        meta.firstCard.step='clarify';meta.firstCard.delivery.generated=false;
      }
    }else{
      const [actor,book]=items(s);
      actor.embeddedBookId=book.id;
      book.entries[0].workSource={characterId:actor.id,bookId:book.id,statusBar:true};
      s.plans[1].lockedEntryIds=[book.entries[0].id];
      s.plans[0].lockedFields=['description'];
      s.annotations={[s.plans[0].id]:'批注'};
      s.writingDraftId=s.plans[0].id;
      for(const p of s.plans)await env.TAStudioDrafts.keep(p,true);
    }
    await editor.persist();const original=await changeFromPeer(disk,meta.id);
    s.receipt={sessionBefore:{id:meta.id}};meta.conflict=true;
    const prior=plain(s),before=copy(disk.tables),count=disk.writes.length;
    disk.db.failSession=true;
    assert.equal(await editor.forkSession(s,meta),false);
    assert.deepEqual(plain(s),prior);assert.deepEqual(disk.tables,before);
    disk.db.failSession=false;
    assert.equal(await editor.forkSession(s,meta),true,JSON.stringify(env.notes));
    assert.equal(disk.writes.length,count+1);
    assert.equal(disk.writes.at(-1).includes('drafts'),generated);assert.ok(disk.writes.at(-1).includes('creationSessions'));
    const cold=await disk.open(),{state}=await readAll(cold);
    assert.equal(state.creationSessions.length,2);
    assert.equal(state.drafts.length,generated?4:0);
    assert.deepEqual(plain(await cold.TACreationSessions.get(original.id)),plain(original));
    const row=await cold.TACreationSessions.get(meta.id),batch=row.drafts.creationBatchId;
    assert.ok(batch && !env.TAStore.sameId(batch,original.drafts.creationBatchId));assert.equal(batch,s.creationBatchId);
    assert.equal(s.receipt,null);assert.equal(meta.stamp,row.updatedAt);
    if(first)for(const key of ['budget','lockedQuotes','clarifications'])
      assert.deepEqual(plain(row.firstCard[key]),prior.project.firstCard[key]);
    if(!generated)continue;
    const pair=state.drafts.filter(d=>d.plan.batchId===batch).map(d=>d.plan);
    assert.equal(pair.length,2);
    assert.equal(row.drafts.writingDraftId,pair[0].id);assert.equal(row.drafts.annotations[pair[0].id],'批注');
    assert.deepEqual([...pair[0].lockedFields],['description']);
    const [actor,book]=items({plans:pair});
    assert.equal(actor.embeddedBookId,book.id);assert.equal(book.entries[0].workSource.characterId,actor.id);
    assert.equal(book.entries[0].workSource.bookId,book.id);
    assert.deepEqual([...pair[1].lockedEntryIds],[book.entries[0].id]);
    if(first){
      assert.ok(env.TAFirstCard.verifyDraft(row.firstCard,pair));
      assert.notEqual(row.firstCard.openings[0].id,original.firstCard.openings[0].id);
      assert.notEqual(book.entries[0].id,original.firstCard.brief.locations[0].entryId);
    }
    for(const [n,p] of pair.entries()){
      const old=prior.plans[n];assert.notEqual(p.id,old.id);
      assert.notEqual(p.operations[0].value.id,old.operations[0].value.id);
      assert.notEqual(p.operations[0].key,old.operations[0].key);
    }
  }
});

test('verifyDraft fails closed on mismatched openings, missing locations, missing quotes or a non-pair',async()=>{
  const {env,s,meta}=await prepareStudio();
  const verify=plans=>env.TAFirstCard.verifyDraft(meta.firstCard,plans);
  assert.ok(verify([...s.plans].reverse()));assert.throws(()=>verify([s.plans[0],s.plans[0]]));
  for(const mutate of [
    ([a])=>{a.operations[0].applied=true;},([,b])=>{b.batchId='another';},
    ([a])=>{a.operations[0].value.first_mes+='！';},([,b])=>{b.operations[0].value.entries.pop();},
  ]){
    const plans=copy(s.plans);mutate(plans);assert.throws(()=>verify(plans),{code:'stale'});
  }
  meta.firstCard.lockedQuotes=[{slot:'scenario',text:'未在原文的字句'}];
  assert.throws(()=>verify(s.plans),{code:'locked'});
  meta.firstCard.openings[1].revision=null;
  assert.throws(()=>verify(s.plans),{code:'stale'});
});

test('legacy shared and mismatched pairs cannot be adopted, isolation clones only verified drafts and never changes the peer',async()=>{
  for(const cause of ['shared','fingerprint','quote','entry','empty']){
    const {env,disk,editor,s,meta}=await prepareStudio(),api=env.TACreationSessions;
    meta.firstCard.budget={usedRequests:3,maxRequests:3,outcomeUnknown:true};
    meta.firstCard.lockedQuotes=[{slot:'description',text:cause==='quote'?'不属于这份稿':'林秋'}];
    if(cause==='fingerprint')meta.firstCard.openings[0].revision=env.TAFirstCard.revision('旧稿');
    if(cause==='entry')meta.firstCard.brief.locations[0].entryId='missing';
    if(cause==='empty'){meta.firstCard.delivery.generated=false;meta.firstCard.step='brief';}
    await editor.persist();
    const peer=await api.get(meta.id);
    if(['shared','empty'].includes(cause))await api.save({...peer,id:'peer',drafts:{...peer.drafts,creationBatchId:0}},null);
    const before=copy(disk.tables),prior=plain(s);
    assert.equal(await api.sharedBatch('0',meta.id),['shared','empty'].includes(cause));
    await editor.adoptBundle(0);
    assert.deepEqual(disk.tables,before,cause);assert.deepEqual(plain(s),prior,cause);
    assert.ok(env.notes.length,cause);
    const isolate=()=>env.TACreationSessionsPanel.separate(editor.ctx,s,meta,editor.snapshotSession);
    disk.db.failSession=true;
    await assert.rejects(isolate(),/session put failed/);
    assert.deepEqual(disk.tables,before);assert.deepEqual(plain(s),prior);
    disk.db.failSession=false;assert.equal(await isolate(),true);
    for(const [key,value] of before.drafts)assert.deepEqual(disk.tables.drafts.get(key),value);
    assert.deepEqual(disk.tables.creationSessions.get('peer'),before.creationSessions.get('peer'));
    const cold=await disk.open(),row=await cold.TACreationSessions.get(meta.id);
    assert.ok(row.drafts.creationBatchId && !env.TAStore.sameId(row.drafts.creationBatchId,0));
    assert.deepEqual(plain(row.firstCard.budget),prior.project.firstCard.budget);
    assert.deepEqual(plain(row.firstCard.lockedQuotes),prior.project.firstCard.lockedQuotes);
    assert.equal(row.firstCard.delivery.generated,cause==='shared');
    assert.equal(disk.tables.drafts.size,cause==='shared'?4:2);
    if(cause==='shared'){
      assert.ok(env.TAFirstCard.verifyDraft(row.firstCard,s.plans));
      await editor.adoptBundle(s.creationBatchId);
      assert.equal(disk.tables.drafts.size,2);
      assert.equal(meta.firstCard.delivery.adopted,true);
    }else{
      assert.equal(row.status,'drafting');assert.equal(row.firstCard.step,'brief');
      assert.equal(s.plans.length,0);
    }
  }
});

test('a second batch owner appearing during proposal preparation aborts the entire adoption',async()=>{
  const {disk,env,s,editor,meta}=await prepareStudio();
  const assemble=env.TACreationBundle.prepareForAdoption;
  let atDecision;
  env.TACreationBundle.prepareForAdoption=async(...args)=>{
    const proposal=await assemble(...args);
    const peer=(await disk.open()).TACreationSessions;
    const current=await peer.get(meta.id);
    await peer.save({...current,id:'other',drafts:{...current.drafts,creationBatchId:0}},null);
    atDecision=copy(disk.tables);
    return proposal;
  };
  await editor.adoptBundle('0');
  assert.ok(atDecision);assert.deepEqual(disk.tables,atDecision);
  assert.match(env.notes.at(-1).message,/另一个会话/);
  assert.equal(meta.firstCard.delivery.adopted,false);assert.equal(s.receipt,null);
});

test('merging a legacy shared batch repeatedly preserves both owners and its original request history',()=>{
  const env=runtime(),lib=env.TAStore.emptyLibrary(),api=env.TACreationSessions,backup=env.TAWorkBackup;
  const {plans,firstCard}=env.TAFirstCardSample.create(lib,'',fixed);
  const source=backup.normalize({...empty(),drafts:plans.map(plan=>({time:1,plan})),
    records:[{id:'record',task:'create:character',startedAt:fixed.createdAt,workBatch:0,output:'{}'}],
    creationSessions:['old','copy'].map((id,i)=>api.create({id,status:'draft_ready',firstCard,
      drafts:{creationBatchId:i?'0':0,plans,writingDraftId:plans[0].id}}))});
  const first=backup.merge(empty(),source,lib).state;
  assert.equal(first.creationSessions.length,2);assert.equal(first.drafts.length,4);
  assert.equal(first.records.length,1);assert.ok(env.TAStore.sameId(first.records[0].workBatch,0));
  for(const row of first.creationSessions){
    const own=first.drafts.filter(d=>env.TAStore.sameId(d.plan.batchId,row.drafts.creationBatchId));
    assert.equal(own.length,2);
    assert.equal(row.drafts.writingDraftId,own[0].plan.id);
    assert.ok(env.TAFirstCard.verifyDraft(row.firstCard,own.map(d=>d.plan)));
  }
  for(const order of [source, {...source,creationSessions:source.creationSessions.slice().reverse()}]){
    const replay=backup.merge(first,order,lib);
    assert.deepEqual([...replay.copies],[]);
    assert.deepEqual(plain(replay.state),plain(first));
  }
});
