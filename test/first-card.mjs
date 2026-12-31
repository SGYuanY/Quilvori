import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const copy=structuredClone;
const plain=value=>JSON.parse(JSON.stringify(value));
const source=name=>readFileSync(new URL('../js/'+name+'.js',import.meta.url),'utf8');
const modules=['resource-source','prompt-presets','story-rules','story-turn','formats','store','png','library-actions',
  'entry-impact','text-analysis','authoring-preview','writing-references','record-edits','ai-tasks','creation','creation-records',
  'pair-review','studio-drafts','work-backup','backup-review','history','library-db','restore-verification',
  'st-bundle','personas','context-tools','context-assembler','playtest','folder-import','ui','character-editor']
  .map(name=>new vm.Script(source(name),{filename:name+'.js'}));
// Exercise the actual handlers without adding public Studio test hooks.
const studioScript=new vm.Script(source('studio').replace('installStudio(studioSession);',
  'installStudio(studioSession); root.editor={data,persist,schedulePersist,ensureProject,adoptBundle,apply,undo,manualSave,manualKey,current,ctx:studioSession,'+
  'saveSession,sessionState,snapshotSession,matchesEditScope,forkSession,continueProject};'));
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

function checkLocations(env,lib,card,book){
  for(const greetingIndex of [0,1]){
    const session=env.TAPlaytest.createSession({cardId:card.id,bookId:book.id,
      scanDepth:1,budget:500,contextWindow:8192,recursion:false,greetingIndex},card);
    const turn=env.TAPlaytest.buildTurn(session,lib);
    assert.deepEqual(Array.from(turn.assembled.simulation.selected,r=>r.entry.id),[book.entries[greetingIndex].id]);
  }
}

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
    checkLocations(env,ui.state.lib,imported.card,imported.book);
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

test('P2-05 locked quotes keep their slots while each offline greeting switches to its own unambiguous keyword',()=>{
  const env=runtime(),lib=env.TAStore.emptyLibrary(),sample=env.TAFirstCardSample;
  for(const [idea,first,second,note,keys] of [
    ['送药过河','听雨药铺的信还在。','别回芦花渡口。','这是我留下的药方。',['缆绳','柜台']],
    ['A night crossing','Sent from RAINBELL PHARMACY.','Do not return to reed ferry.','A handwritten note.',['brass bell','counter']],
  ]){
    const lockedQuotes=[{slot:'first_mes',text:first},{slot:'alternate_greetings[0]',text:second},{slot:'entries[1].content',text:note}];
    const saved=copy(lockedQuotes),draft=sample.create(lib,idea,{...fixed,lockedQuotes});
    assert.deepEqual(lockedQuotes,saved);assert.deepEqual(plain(draft.firstCard.lockedQuotes),saved);
    const {next}=env.TACreationBundle.prepare(lib,draft.plans,0,env.TAUI.t);
    const [card]=next.characters,[book]=next.worldBooks;
    assert.ok(card.first_mes.endsWith(first));assert.ok(card.alternate_greetings[0].endsWith(second));
    assert.ok(book.entries[1].content.endsWith(note));
    assert.deepEqual(plain(draft.firstCard.brief.locations.map(p=>p.keywords)),keys.map(key=>[key]));
    assert.deepEqual(plain(book.entries.map(e=>e.keys)),keys.map(key=>[key]));
    checkLocations(env,next,card,book);
  }
  const quote={slot:'first_mes',text:'听雨药铺的柜台上有印泥。'};
  assert.throws(()=>sample.create(lib,'',{...fixed,lockedQuotes:[quote]}),error=>{
    assert.equal(error.code,'offline-keywords');assert.equal(error.from,quote.slot);
    assert.equal(error.to,'alternate_greetings[0]');assert.deepEqual(plain(error.quotes),[quote]);
    return true;
  });
  assert.equal(lib.characters.length+lib.worldBooks.length,0);
});

test('offline fallback preserves answers, recommendations, original quotes, limitations and used requests',()=>{
  const {TAFirstCard:core,TAFirstCardSample:sample,TAStore:store}=runtime();
  const brief={...sample.ferry(false).brief,limitations:['inventory'],clarifications:[
    {question:'何时出发？',recommendation:'黄昏'},{question:'带什么药？',recommendation:'川贝'},
  ]};
  const firstCard=core.project(brief,{...fixed,lockedQuotes:[{slot:'description',text:'狭路相逢。'}]});
  firstCard.clarifications[0].answer='深夜';firstCard.clarifications[1].skipped=true;
  firstCard.budget.usedRequests=2;
  const before=plain(firstCard);
  const draft=sample.create(store.emptyLibrary(),'掷骰过河',{...fixed,firstCard});
  assert.deepEqual(plain(firstCard),before);
  for(const key of ['clarifications','lockedQuotes','budget'])assert.deepEqual(plain(draft.firstCard[key]),before[key]);
  assert.deepEqual([...draft.firstCard.brief.limitations].sort(),['dice','inventory']);
  assert.ok(items(draft)[0].description.endsWith('狭路相逢。'));
  for(const plan of draft.plans)assert.deepEqual(Array.from(plan.creationInput.answers,q=>q.answer),['深夜','川贝']);
});

test('first-card messages and the shared-batch warning register all six locales with matching placeholders',()=>{
  const phrases={},templates={};
  runtime({TAI18n:{add(extra,other){Object.assign(phrases,extra);Object.assign(templates,other);},t:key=>key}});
  const locales=['en','ja','ko','ru','th','zh'];
  function check(row,slots){
    assert.deepEqual(Object.keys(row).sort(),locales);
    for(const locale of locales){
      assert.ok(row[locale].trim());
      assert.deepEqual((row[locale].match(/\{\w+\}/g) ?? []).sort(),slots);
    }
  }
  check(templates['first.keywordConflict'],['{slot}','{words}']);
  for(const key of ['目前只能生成故事草稿，变量、库存、掷骰和演出不会自动运行。','本轮请求次数已用完，可以继续手动编辑。',
    '上次请求结果未知，已暂停自动重试。','另一个会话也在使用这批草稿。请先分离，避免覆盖对方的内容。'])check(phrases[key],[]);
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
  const unsafe=copy(firstCard);
  unsafe.apiKey=unsafe.clarifications[0].authorization=unsafe.brief.locations[1].accessToken='secret';
  const row=api.create({id:'first',brief:idea,firstCard:unsafe,messages:['keep']});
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
    x=>x.lockedQuotes[0].text='data:image/jpeg;base64,AA==',x=>x.clarifications[0].answer='data:image/png;base64,AA==',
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
  const wrap=value=>'<think>检查字段</think>\n```json\n'+JSON.stringify(value)+'\n```';
  for(const kind of ['brief','draft','revise']){
    const task='first-card:'+kind,prompt=ai.prompt(task,{});
    assert.ok(ai.CREATIVE_CORE && prompt.startsWith(ai.CREATIVE_CORE+'\n【本次任务：'));
    assert.ok(prompt.includes(task));
    assert.match(prompt,/【本次任务：[^】]+】[\s\S]+【写作与边界要求】[\s\S]+【输出 JSON 契约】/);
    assert.match(prompt,/沿用作者语言/);assert.match(prompt,/不分配 ID/);
    assert.match(prompt,/lockedQuotes/);
    if(kind==='revise')assert.deepEqual(Object.keys(JSON.parse(prompt.split('\n').at(-1))),['text']);
    for(const raw of ['','   ','{invalid}','{"text":"x"','null','{"extra":1}'])assert.throws(()=>ai.validate(task,raw));
    assert.throws(()=>ai.validate(task,'{"error":"stop"}'),{code:'model-error'});
    assert.throws(()=>ai.validate(task,{status:'needs_input'}),{code:'needs-input'});
  }
  const firstCard=ai.validate('first-card:brief',wrap({...brief,clarifications:questions}),options);
  assert.equal(firstCard.clarifications.length,3);
  assert.equal(firstCard.step,'clarify');
  for(const clarifications of [[...questions,questions[0]],[{question:'Q'}],[{...questions[0],skipped:true}]]){
    assert.throws(()=>ai.validate('first-card:brief',{...brief,clarifications}));
  }
  const overlap=brief.locations.map((p,i)=>({...p,keywords:[...p.keywords,i?' Bell ':'bell']}));
  for(const patch of [{id:'bad'},{locations:[brief.locations[0]]},{characters:[{...brief.characters[0],id:0}]},
    {locations:overlap},{limitations:['script']},{limitations:['dice','dice']}])
    assert.throws(()=>ai.validate('first-card:brief',{...brief,...patch}));
  const generate=value=>ai.validate('first-card:draft',value,{...options,firstCard});
  for(const mutate of [x=>x.extra=1,x=>x.character.id=0,x=>x.character.description='改写',x=>x.world.entries[0].id=0,
    x=>x.world.entries[0].keys=['失效'],x=>x.character.alternate_greetings=[],x=>x.character.first_mes='没有关键词']){
    const bad=copy(candidate);mutate(bad);assert.throws(()=>generate(bad));
  }
  const draft=generate(wrap(candidate)),target=targetOf(draft);
  draft.plans[0].lockedFields=['description'];
  const initial=JSON.stringify(draft),newText='听雨药铺门前，林秋举起一盒印泥。';
  const revise=(raw,d=draft,t=target)=>ai.validate('first-card:revise',raw,{draft:d,target:t});
  const after=revise(wrap({text:newText})),[card,book]=items(after);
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

test('only exhausted, unadopted first cards can extend a round without clearing the unknown outcome',()=>{
  const env=runtime(),api=env.TAFirstCard;
  const state=env.TAFirstCardSample.create(env.TAStore.emptyLibrary(),'',fixed).firstCard;
  assert.throws(()=>api.extendBudget(state));
  Object.assign(state.budget,{usedRequests:3,outcomeUnknown:true});
  const before=plain(state),extended=api.extendBudget(state);
  assert.deepEqual(plain(extended),{...before,budget:{usedRequests:3,maxRequests:6,outcomeUnknown:true}});
  assert.deepEqual(plain(state),before);
  assert.throws(()=>api.extendBudget(extended));
  assert.throws(()=>api.requests().begin(extended,'first-card:revise'),{code:'outcome-unknown'});
  for(const extra of [0,-1,1.1,11,'3',NaN,Infinity])assert.throws(()=>api.extendBudget(state,extra));
  assert.equal(api.extendBudget(state,10).budget.maxRequests,13);
  state.delivery.adopted=true;assert.throws(()=>api.extendBudget(state));
  state.delivery.adopted=false;state.budget.maxRequests=state.budget.usedRequests=Number.MAX_SAFE_INTEGER;
  assert.throws(()=>api.extendBudget(state));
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

async function acceptedPair(){
  const f=await prepareStudio(),{s,editor,env}=f;
  const [actor,world]=items(s);
  actor.lockedFields=['description'];world.entries[0].locked=true;
  await editor.adoptBundle(0);
  const lib=env.TAUI.state.lib;
  const {card,book}=env.TACreationSessions.currentWorks({...s.project,writingSelections:s.writingSelections},lib);
  assert.equal(s.project.firstCard.delivery.adopted,true);
  assert.ok(card.lockedFields.includes('description') && book.entries[0].locked);
  return {...f,lib,card,book,delivery:env.TAFirstCardDelivery};
}

for(const portrait of [true,false])test('E4: exported first card round trips through both importers with '+
  (portrait?'a custom portrait':'the default seal'),async()=>{
  const {env,lib,card,book}=await acceptedPair();
  const {TAUI:ui,TAFormats:formats,TAFolderImport:importer}=env;
  if(portrait){
    card.avatarAssetId='0';
    lib.assets.push({id:0,kind:'avatar',name:'Sample',dataUrl:'data:image/png;base64,'+pixel.toString('base64')});
    env.TAPortraitImage={read:async url=>({png:Uint8Array.from(Buffer.from(url.split(',')[1],'base64'))})};
  }
  const png=await env.TACharacterEditor.makeCardPng(card,book),json=formats.characterToCard(card,book);
  const world=formats.bookToWorldInfo(book),embedded=JSON.parse(env.TAPng.readChara(png));
  for(const doc of [json,embedded,world])assert.doesNotMatch(JSON.stringify(doc),
    /"(?:lockedFields|locked|lockedQuotes|lockedEntryIds|firstCard|openings|delivery|boundWorks|creationBatchId|draftRevision)"\s*:/);
  const texts=book.entries.map(e=>e.content);
  for(const {data} of [json,embedded]){
    assert.deepEqual(plain([data.first_mes,...data.alternate_greetings]),[card.first_mes,card.alternate_greetings[0]]);
    assert.deepEqual(plain(data.character_book.entries.map(e=>e.content)),plain(texts));
  }
  assert.deepEqual(Object.values(world.entries).map(e=>e.content),plain(texts));
  const prompts=[],saves=[];
  env.document.createElement=()=>({dataset:{},style:{},append(){}});
  ui.ask=async prompt=>{prompts.push(prompt);return 'open';};
  ui.commitLibrary=async next=>{saves.push(next);ui.state.lib=next;};
  const file=(doc,name)=>Object.assign(new Blob([doc===png?png:JSON.stringify(doc)]),{name});
  const image=file(png,card.name+'.png');
  for(const [kind,input] of [['character',file(json,card.name+'.json')],['world',file(world,book.name+'.json')],
    ...(portrait?[['character',image]]:[])]){
    const folder=kind==='world'?'worlds':'cards',full=folder+'/'+input.name;
    const {library,report}=await importer.importAll(lib,{cards:'cards',worlds:'worlds'},{
      list:async key=>key===folder?[{full,name:input.name}]:[],
      read:async key=>{assert.equal(key,full);return new Uint8Array(await input.arrayBuffer());},
    },{externalChanges:'review'});
    assert.deepEqual(plain(report.failed),[]);
    assert.deepEqual([report.unchanged,report.cards,report.books,report.pendingChanges.length],[1,0,0,0]);
    // A first folder scan records the source hashes on the existing card.
    const receipt=library.settings.folderImports[full];
    assert.equal(receipt.id,kind==='character'?card.id:book.id);
    const expected=plain(lib.characters);
    if(kind==='character')expected[0].folderTextHash=receipt.textHash;
    if(input===image)expected[0].folderPortraitHash=receipt.portraitHash;
    assert.deepEqual(plain(library.characters),expected);
    assert.deepEqual(plain(library.worldBooks),plain(lib.worldBooks));
    const reopened=await importer.importDocument(kind,input);
    assert.equal(prompts.at(-1)?.title,'库中已有相同内容');
    assert.equal(prompts.at(-1).content.dataset.importDuplicate,'exact');
    assert.equal(reopened.reused,true);assert.equal(reopened.book.id,book.id);
    if(kind==='character')assert.equal(reopened.card.id,card.id);
    assert.equal(saves.length,0);
  }
  if(!portrait){
    const reopened=await importer.importDocument('character',image);
    assert.equal(prompts.at(-1).title,'库中已有同名作品');
    assert.ok(reopened.reused);assert.equal(reopened.card.id,card.id);assert.equal(saves.length,0);
    ui.ask=async()=>'copy';
    const duplicate=await importer.importDocument('character',image);
    assert.equal(duplicate.bookReused,true);assert.equal(duplicate.card.embeddedBookId,book.id);
    assert.notEqual(duplicate.card.id,card.id);
    assert.deepEqual([saves.length,ui.state.lib.characters.length,ui.state.lib.worldBooks.length],[1,2,1]);
  }
});

test('P2-08: rescanning the original PNG and JSON cannot bind an edited, adopted copy through inherited folder hashes',async()=>{
  const {env,lib,card,book,s,delivery}=await acceptedPair();
  env.TAUI.t=(key,vars)=>key==='first.copyName'?vars.name+' (copy)':key;
  card.alternate_greetings.push('原稿第三段。');
  card.avatarAssetId='0';
  card.source={author:{name:'Ferry'},postUrl:'https://example.org/ferry',license:{status:'unknown'}};
  card.stMetadata={extensions:{realmweave_category:'渡口',quilvori_story:{v:1},quilvori_source:copy(card.source),vendor:{keep:[0,'00']}}};
  lib.assets.push({id:0,kind:'avatar',name:'Sample',dataUrl:'data:image/png;base64,'+pixel.toString('base64')});
  env.TAPortraitImage={read:async()=>({png:Uint8Array.from(pixel)})};
  const files={'card.png':await env.TACharacterEditor.makeCardPng(card,book),
    'card.json':new TextEncoder().encode(JSON.stringify(env.TAFormats.characterToCard(card,book)))};
  const scan=async(library,path)=>{
    const {library:next,report}=await env.TAFolderImport.importAll(library,{cards:path},{
      list:async()=>Object.keys(files).map(name=>({name,full:path+'/'+name})),
      read:async full=>files[full.slice(path.length+1)],
    },{externalChanges:'review'});
    assert.deepEqual(plain(report.failed),[]);assert.equal(report.pendingChanges.length,0);
    return next;
  };
  const scanned=await scan(lib,'old'),original=env.TAStore.byId(scanned.characters,card.id);
  assert.equal(scanned.characters.length,1);
  assert.ok(original.folderTextHash && original.folderPortraitHash);
  for(const file in files)assert.equal(scanned.settings.folderImports['old/'+file].id,card.id);
  original.folderAvatarPending=true;
  const draft=delivery.copy(s,scanned),third=draft.firstCard.openings[2];
  const revised=env.TAFirstCard.revise(draft,{openingId:third.id,revision:third.revision},{text:'副本的第三段。'});
  const {next}=await env.TACreationBundle.prepareForAdoption(scanned,revised.plans,revised.batchId,env.TAUI.t);
  const actor=env.TAStore.byId(next.characters,items(revised)[0].id);
  for(const field of ['avatarAssetId','source','stMetadata'])assert.deepEqual(plain(actor[field]),plain(card[field]));
  assert.deepEqual(Object.keys(actor).filter(k=>k.startsWith('folder')),[]);
  assert.ok(original.folderTextHash && original.folderPortraitHash && original.folderAvatarPending);
  assert.equal(actor.alternate_greetings[1],'副本的第三段。');
  next.characters=next.characters.filter(item=>!env.TAStore.sameId(item.id,card.id));
  const restored=await scan(next,'new');
  assert.equal(restored.characters.length,2);
  assert.deepEqual(plain(env.TAStore.byId(restored.characters,actor.id)),plain(actor));
  for(const file in files){
    const id=restored.settings.folderImports['new/'+file].id;
    assert.ok(!env.TAStore.sameId(id,actor.id));
    assert.equal(env.TAStore.byId(restored.characters,id).alternate_greetings[1],'原稿第三段。');
  }
});

test('P2-07: a missing original location, missing work, incomplete greeting or pending pair cannot create a copy',async()=>{
  const {env,lib,card,book,s,delivery,disk}=await acceptedPair();
  const before=await readAll(env),count=disk.writes.length;
  const reject=pattern=>assert.throws(()=>delivery.copy(s,lib),pattern);
  const [location]=book.entries.splice(0,1);
  book.entries.push({...location,id:'another'});
  reject(/原地点条目/);
  book.entries.pop();book.entries.unshift(location);
  const alt=card.alternate_greetings;
  for(const values of [[],['  '],[...alt,'']]){
    card.alternate_greetings=values;reject(/开场为空/);
  }
  card.alternate_greetings=alt;
  lib.worldBooks.pop();reject(/目标已不存在/);lib.worldBooks.push(book);
  lib.characters.pop();reject(/目标已不存在/);lib.characters.push(card);
  s.project.firstCard.delivery.adopted=false;reject(/目标已不存在/);
  assert.equal(disk.writes.length,count);
  assert.deepEqual(plain(await readAll(env)),plain(before));
});

test('a live copy rekeys extra openings and reordered locations, retains only valid locks and detaches status ownership',async()=>{
  const {env,lib,card,book,s,delivery,disk}=await acceptedPair();
  env.TAUI.t=(key,vars)=>key==='first.copyName'?vars.name+' (copy)':key==='first.extraOpening'?'Greeting '+vars.number:key;
  const state=s.project.firstCard,[first,second]=book.entries;
  Object.assign(state.budget,{maxRequests:6,usedRequests:6,outcomeUnknown:true});
  Object.assign(state.delivery,{exported:true,stVerified:true});
  state.brief.locations[0].entryId='0';first.id=0;
  state.lockedQuotes=[{slot:'first_mes',text:card.first_mes},{slot:'alternate_greetings[0]',text:card.alternate_greetings[0]},
    {slot:'entries[0].content',text:first.content},{slot:'entries[1].content',text:second.content}];
  second.content='New text';card.alternate_greetings=['Rewritten','Third','Fourth'];
  card.statusBar={worldEntryId:first.id};card.source={embeddedBookId:book.id,author:{name:'Original'}};
  card.stMetadata={extensions:{vendor:{v:9}}};
  first.workSource={statusBar:true,bookId:book.id,characterId:card.id,other:7};
  second.workSource={statusBar:true,bookId:book.id,characterId:card.id};
  const manual={...copy(first),id:7,comment:'New',content:'Handwritten',workSource:{manual:true},stExtensions:{vendor:'Keep'}};
  book.entries=[manual,second,first];
  for(const rows of [lib.characters,lib.worldBooks])rows.push({id:'older',name:rows[0].name+' (copy)'});
  const baseline=plain({lib,state}),writes=disk.writes.length;
  const draft=delivery.copy(s,lib),[actor,world]=items(draft),next=draft.firstCard;
  assert.ok(env.TAFirstCard.verifyDraft(next,draft.plans));
  assert.equal(disk.writes.length,writes);assert.deepEqual(plain({lib,state}),baseline);
  assert.equal(actor.name,card.name+' (copy) 2');assert.equal(world.name,book.name+' (copy) 2');
  assert.deepEqual(plain(actor.source),{author:{name:'Original'}});
  assert.deepEqual(plain(actor.stMetadata),plain(card.stMetadata));
  assert.equal(actor.embeddedBookId,undefined);assert.equal(actor.statusBar,undefined);
  assert.deepEqual(plain(actor.lockedFields),['description']);assert.deepEqual(plain(draft.plans[0].lockedFields),['description']);
  assert.deepEqual(plain(world.entries.map(e=>e.workSource ?? null)),[{manual:true},null,{other:7}]);
  assert.deepEqual(plain(world.entries[0].stExtensions),{vendor:'Keep'});
  assert.deepEqual(plain(world.entries.map(e=>e.content)),plain(book.entries.map(e=>e.content)));
  assert.deepEqual(plain(draft.plans[1].lockedEntryIds),[world.entries[0].id,world.entries[2].id]);
  assert.equal(next.brief.locations[0].entryId,world.entries[2].id);
  assert.deepEqual(plain(next.lockedQuotes),plain([state.lockedQuotes[0],state.lockedQuotes[2]]));
  assert.deepEqual(plain(next.budget),{maxRequests:3,usedRequests:0,outcomeUnknown:false});
  assert.deepEqual(plain(next.delivery),{generated:true,adopted:false,exported:false,stVerified:false});
  assert.deepEqual(plain(actor.alternate_greetings),['Rewritten','Third','Fourth']);
  assert.equal(delivery.openingsChanged(next,actor),false);
  assert.equal(env.TAFirstCardPanel.passages(draft)[2].label,'Greeting 3');
  const third=next.openings[2];
  const revised=env.TAFirstCard.revise(draft,{openingId:third.id,revision:third.revision},{text:'Changed third'});
  assert.deepEqual(plain(items(revised)[0].alternate_greetings),['Rewritten','Changed third','Fourth']);
  assert.deepEqual(plain({lib,state}),baseline);
});

test('PNG export forwards the real save promise, including cancellation, without changing ordinary exports',async()=>{
  const {env,card,book}=await acceptedPair();
  const pending=Promise.withResolvers(),calls=[];
  env.TAUI.downloadBlob=(name,blob,options)=>{
    calls.push([name,blob.type,options.waitForSave]);
    if(options.waitForSave)return pending.promise;
  };
  const {filename}=await env.TACharacterEditor.exportPng(card,book);
  const saved=env.TACharacterEditor.exportPng(card,book,{waitForSave:true});
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(calls,[[filename,'image/png',false],[filename,'image/png',true]]);
  pending.reject(Object.assign(Error('cancelled'),{code:'download-cancelled'}));
  await assert.rejects(saved,{code:'download-cancelled'});
});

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

for(const mode of ['bundle','single','partial-bundle']){
  test('F3 atomic '+mode+' adoption excludes skipped sections before binding and undo restores the pending manuscript',async()=>{
    const {disk,env,editor,s,meta}=await prepareStudio(),ui=env.TAUI;
    const lib=copy(ui.state.lib);
    Object.assign(lib.sections.style,{custom:'旧文风',on:true,extra:{legacy:0}});
    await ui.commitLibrary(lib);
    const result={sections:{style:'新文风',pov:'第二人称'}};
    const section={...env.NIJANAI.proposal(ui.state.lib,'create:sections',result),batchId:0,result};
    s.plans.push(section);assert.ok(await editor.persist());
    if(mode!=='bundle'){
      for(const plan of s.plans.slice(0,mode==='single'?2:1))await editor.apply(plan,undefined,undefined,true);
      assert.equal(meta.status,'draft_ready');
      assert.equal(meta.boundWorks.characterId,0);assert.equal(meta.boundWorks.bookId,mode==='single'?'0':null);
    }
    env.document.createElement=tag=>({tag,children:[],dataset:{},append(...children){this.children.push(...children);},setAttribute(){}});
    let dialogs=0;
    ui.ask=async({content})=>{
      assert.equal(content.children.length,1);
      const select=content.children[0].children.at(-1);
      assert.equal(select.dataset.sectionConflictChoice,'style');assert.equal(select.value,'keep');
      select.value='skip';dialogs++;return 'confirm';
    };
    const adopt=()=>mode==='single'?editor.apply(section):editor.adoptBundle('0');
    const before=await readAll(env),tables=copy(disk.tables),count=disk.writes.length;
    const prior=plain({plans:s.plans,meta,receipt:s.receipt});
    disk.db.failSession=true;
    await adopt();
    assert.match(env.notes.at(-1).message,/session put failed/);
    assert.deepEqual(disk.tables,tables);
    assert.deepEqual(plain({plans:s.plans,meta,receipt:s.receipt}),prior);
    disk.db.failSession=false;
    await adopt();
    assert.equal(dialogs,2);assert.equal(disk.writes.length,count+1);
    const {library,state}=await readAll(env),row=state.creationSessions[0];
    assert.equal(library.characters.length,1);assert.equal(library.worldBooks.length,1);
    assert.deepEqual(plain(library.sections.style),plain(lib.sections.style));assert.equal(library.sections.pov.text,'第二人称');
    assert.equal(row.status,'adopted');assert.equal(meta.status,row.status);assert.equal(row.firstCard.delivery.adopted,true);
    assert.equal(row.boundWorks.characterId,0);assert.equal(row.boundWorks.bookId,'0');
    assert.deepEqual(plain(row.drafts),[]);assert.equal(state.drafts.length,0);
    const op=field=>s.plans.find(p=>p.task==='create:sections').operations.find(o=>o.field===field);
    assert.ok(op('style').rejected && !op('style').applied);assert.ok(op('pov').applied);
    await editor.undo();
    assert.equal(disk.writes.length,count+2);
    const restored=await readAll(env),session=restored.state.creationSessions[0];
    for(const field of ['characters','worldBooks','sections'])assert.deepEqual(plain(restored.library[field]),plain(before.library[field]));
    for(const field of ['status','boundWorks','firstCard'])
      assert.deepEqual(plain(session[field]),plain(before.state.creationSessions[0][field]));
    assert.equal(restored.state.drafts.length,before.state.drafts.length);
    assert.ok(op('style').rejected && !op('style').applied);assert.ok(!op('pov').rejected && !op('pov').applied);
    if(mode==='bundle')assert.ok(env.TAFirstCard.verifyDraft(session.firstCard,restored.state.drafts.map(d=>d.plan)));
  });
}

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
    plans=>plans[0].operations[0].rejected=true,plans=>plans[1].operations[0].value.entries.pop(),
    plans=>plans[0].operations[0].value.alternate_greetings.push('未登记的第三段'),
    (_,r)=>r.firstCard.lockedQuotes.push({slot:'scenario',text:'缺失的原句'}),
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

test('a cold restart of an expert first card restores its view without serializing the private flag',async()=>{
  const {disk,env,editor,s,meta}=await prepareStudio();
  Object.defineProperty(s,'firstCardExpert',{value:true,writable:true,configurable:true});
  await editor.adoptBundle('0');
  const row=await env.TACreationSessions.get(meta.id);
  assert.equal(row.lastView,'create');
  assert.equal(JSON.stringify(row).includes('firstCardExpert'),false);
  const cold=await disk.open(),current=cold.editor.data();
  assert.equal(current.mode,'create');
  assert.equal(current.project.lastView,'create');
  assert.equal(cold.TAFirstCardPanel.mount({},current,{sessionGuard:()=>()=>true}),false);
  assert.equal(current.firstCardExpert,true);
  assert.equal(JSON.stringify(current).includes('firstCardExpert'),false);
  await cold.editor.persist();
  assert.equal((await cold.TACreationSessions.get(meta.id)).lastView,'create');
});

test('a manual edit commits the text, opening revision and input cleanup once, or leaves all three untouched',async()=>{
  for(const fail of [true,false]){
    const {disk,env,editor,meta}=await prepareStudio();
    await editor.adoptBundle(0);
    assert.equal(await env.TACreationSessionsPanel.open(meta.id),true);
    const s=editor.data(),value='芦花渡口，雨停了。';
    assert.equal(s.mode,'create');assert.equal(s.continuing,false);
    editor.continueProject(s);
    await env.NIJANStudio.flushPersist();
    assert.equal(s.mode,'pair');assert.equal(s.continuing,true);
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

test('P3-02 a sessionless backup reserves the empty local first-card batch and replays without duplicating its drafts',async()=>{
  for(const localId of [0,'0']){
    const env=await device().open(),{TACreationSessions:api,TAStore:store,TALibraryDB:db}=env;
    const source=store.emptyLibrary(),local=store.emptyLibrary(),incomingId=localId===0?'0':0;
    const preset=name=>({...env.TAAuthoringPresets.fromEntry({comment:name,content:name,keys:[name]}),id:name});
    local.authoringPresets.push(preset('本机预设'));source.authoringPresets.push(preset('导入预设'));
    local.characters.push({id:0,name:'本机角色'});
    const receipt={kind:'cards',id:'0',hash:'abc',identityVersion:2};
    local.settings.folderImports={'cards/old.json':receipt};
    await env.TAUI.commitLibrary(local);
    const firstCard=env.TAFirstCard.project(env.TAFirstCardSample.ferry(false).brief,{batchId:localId});
    await api.save(api.create({id:'local',firstCard,drafts:{creationBatchId:localId,plans:[]}}));
    const original=plain(await api.get('local'));
    const {plans}=env.TAFirstCardSample.create(source,'船上的信',fixed);
    for(const p of plans)p.batchId=incomingId;
    const incoming={...empty(),drafts:plans.map(plan=>({time:1,plan})),
      records:[{id:'reply',task:'create:character',startedAt:fixed.createdAt,workBatch:incomingId,output:'{}'}]};
    const baseline=db.previewBaseline,reads=[];
    db.previewBaseline=(...args)=>{reads.push([args[2],args[3].includeSessions]);return baseline(...args);};
    const file=await env.TAFormats.backupBlob(env.TAFormats.backupOf(source));
    await env.TABackupPreview.prepare(file,{indexed:true,revision:db.revision()});
    assert.deepEqual(reads,[[false,false]]);
    for(let i=0;i<2;i++){
      const {read:{library,state},summary}=await mergeFile(env,source,incoming);
      assert.deepEqual(reads.at(-1),[true,true]);assert.ok(!Object.hasOwn(summary,'sessionCount'));
      if(i)assert.deepEqual(plain(summary.copies),[]);
      assert.deepEqual(plain(state.creationSessions),[original]);
      assert.equal(state.records.length,1);assert.equal(state.records[0].workBatch,'0~backup');
      assert.equal(state.drafts.length,2);
      for(const {plan} of state.drafts){
        const prior=plans.find(p=>p.task===plan.task);
        assert.equal(plan.batchId,'0~backup');assert.equal(plan.scope,'create:0~backup:'+plan.task.slice(7));
        assert.ok(!store.sameId(plan.id,prior.id));assert.notEqual(plan.operations[0].key,prior.operations[0].key);
        assert.ok(!store.sameId(plan.operations[0].value.id,prior.operations[0].value.id));
        assert.ok(!env.TAStudioDrafts.findSaved(localId,plan.task.slice(7)));
      }
      assert.deepEqual(plain(library.settings.folderImports),local.settings.folderImports);
      assert.deepEqual(plain(library.authoringPresets),plain([...local.authoringPresets,...source.authoringPresets]));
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
  checkLocations(env,next,card,book);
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

test('an F3 conflict copy keeps the extra section preview and the isolated first-card pair together',async()=>{
  const {disk,env,editor,s,meta}=await prepareStudio();
  const result={sections:{pov:'第二人称'}},section={...env.NIJANAI.proposal(env.TAUI.state.lib,'create:sections',result),batchId:0,result};
  s.plans.unshift(section);s.annotations={[section.id]:'保留这一栏'};
  assert.ok(await editor.persist());
  const original=await changeFromPeer(disk,meta.id);
  await editor.adoptBundle(0);
  assert.equal(meta.conflict,true);
  assert.equal(await env.notes.at(-1).action.onClick(),true);
  const batch=s.creationBatchId,row=await env.TACreationSessions.get(meta.id);
  const [saved]=row.drafts.plans;
  assert.equal(saved.task,'create:sections');assert.equal(saved.batchId,batch);
  assert.ok(!env.TAStore.sameId(saved.id,section.id));assert.equal(row.drafts.annotations[saved.id],'保留这一栏');
  assert.equal(disk.tables.drafts.size,4);
  await editor.adoptBundle(batch);
  assert.equal(meta.firstCard.delivery.adopted,true);assert.equal(env.TAUI.state.lib.sections.pov.text,'第二人称');
  assert.equal(disk.tables.drafts.size,2);
  assert.deepEqual(plain(await env.TACreationSessions.get(original.id)),plain(original));
});

async function partialStudio(remaining,asNew){
  const fixture=await prepareStudio(),{disk,env,editor,s,meta}=fixture,api=env.TACreationSessions;
  const [card,book]=s.plans;
  meta.firstCard.lockedQuotes=[{slot:'description',text:'林秋'},{slot:'entries[0].content',text:'红线'}];
  book.lockedEntryIds=[meta.firstCard.brief.locations[0].entryId];
  await env.TAStudioDrafts.keep(book,true);
  if(remaining==='sections'){
    const result={sections:{pov:'第二人称'}};
    s.plans.push({...env.NIJANAI.proposal(env.TAUI.state.lib,'create:sections',result),batchId:0,result});
  }
  for(const plan of [card,book])if(plan.task!=='create:'+remaining)await editor.apply(plan,undefined,undefined,true);
  assert.equal(meta.status,'draft_ready');assert.equal(meta.firstCard.delivery.adopted,false);
  assert.equal(meta.boundWorks.characterId,remaining==='character'?null:0);
  assert.equal(meta.boundWorks.bookId,remaining==='world'?null:'0');
  const pending=s.plans.find(p=>p.task==='create:'+remaining);
  if(asNew){
    await changeFromPeer(disk,meta.id);
    await assert.rejects(editor.apply(pending,undefined,undefined,true),{code:'session-conflict'});
    const {action}=env.notes.at(-1);
    assert.equal(action.label,'另存为新会话');
    return {...fixture,pending,peer:meta.id,separate:action.onClick};
  }
  const current=await api.get(meta.id);
  await api.save({...current,id:'peer',drafts:{...current.drafts,creationBatchId:0}},null);
  assert.ok(await api.sharedBatch('0',meta.id));
  return {...fixture,pending,peer:'peer',separate:()=>env.TACreationSessionsPanel.separate(editor.ctx,s,meta,editor.snapshotSession)};
}

for(const [remaining,asNew] of [['world',true],['character',true],['sections',true],['world',false]]){
  test('partial first card '+(asNew?'conflict fork':'shared batch separation')+' keeps bindings and can adopt and undo '+remaining,async()=>{
    const {disk,env,s,meta,pending,peer,separate}=await partialStudio(remaining,asNew);
    const original=plain(meta),before=copy(disk.tables),count=disk.writes.length,work=remaining!=='sections';
    const intact=()=>{
      assert.deepEqual(disk.tables.creationSessions.get(peer),before.creationSessions.get(peer));
      for(const [key,row] of before.drafts)assert.deepEqual(disk.tables.drafts.get(key),row);
    };
    assert.equal(await separate(),true,env.notes.at(-1)?.message);
    assert.equal(disk.writes.length,count+1);assert.ok(disk.writes.at(-1).includes('creationSessions'));
    assert.equal(disk.writes.at(-1).includes('drafts'),work);
    assert.equal(disk.tables.creationSessions.size,2);assert.equal(disk.tables.drafts.size,work?2:0);
    assert.equal(env.TAStore.sameId(meta.id,original.id),!asNew);
    assert.equal(meta.conflict,false);assert.equal(s.receipt,null);
    const batch=s.creationBatchId;
    assert.ok(batch && !env.TAStore.sameId(batch,0));
    assert.deepEqual(plain(meta.firstCard),original.firstCard);assert.deepEqual(plain(meta.boundWorks),original.boundWorks);
    intact();

    // A fresh window must reconstruct the applied half and only its own pending preview.
    const cold=await disk.open(),next=cold.editor.data(),row=await cold.TACreationSessions.get(meta.id);
    assert.equal(next.project.id,meta.id);assert.equal(row.drafts.creationBatchId,batch);
    assert.equal(row.status,'draft_ready');assert.deepEqual(plain(row.firstCard),original.firstCard);
    assert.deepEqual(plain(row.boundWorks),original.boundWorks);
    assert.ok(next.plans.every(p=>p.batchId===batch));
    const waiting=next.plans.filter(cold.TACreationBundle.pending);
    assert.equal(waiting.length,1);
    const [plan]=waiting;
    assert.equal(plan.task,pending.task);assert.notEqual(plan.id,pending.id);
    if(work){
      assert.ok(!cold.TAStore.sameId(plan.operations[0].value.id,pending.operations[0].value.id));
      assert.notEqual(plan.operations[0].key,pending.operations[0].key);
      assert.equal(plan.draftRevision,cold.TAStudioDrafts.findSaved(batch,remaining).draftRevision);
    }
    if(remaining==='world'){
      assert.deepEqual(plain(plan.operations[0].value.entries),plain(pending.operations[0].value.entries));
      assert.deepEqual([...plan.lockedEntryIds],[row.firstCard.brief.locations[0].entryId]);
    }
    const lib=plain(cold.TAUI.state.lib);
    await cold.editor.apply(plan,undefined,undefined,true);
    const adopted=await cold.TACreationSessions.get(meta.id);
    assert.equal(adopted.status,'adopted');assert.equal(adopted.firstCard.delivery.adopted,true);
    const {characters,worldBooks,sections}=cold.TAUI.state.lib;
    assert.equal(characters.length,1);assert.equal(worldBooks.length,1);
    assert.equal(adopted.boundWorks.characterId,characters[0].id);assert.equal(adopted.boundWorks.bookId,worldBooks[0].id);
    if(!work)assert.equal(sections.pov.text,'第二人称');
    assert.deepEqual(disk.tables.drafts,before.drafts);intact();
    await cold.editor.undo();
    const restored=await cold.TACreationSessions.get(meta.id);
    for(const k of ['characters','worldBooks','sections'])assert.deepEqual(plain(cold.TAUI.state.lib[k]),lib[k]);
    for(const k of ['status','firstCard','boundWorks'])assert.deepEqual(plain(restored[k]),plain(row[k]));
    assert.ok(cold.TACreationBundle.pending(plan));assert.equal(next.receipt,null);
    assert.equal(disk.tables.drafts.size,work?2:0);intact();
    if(work)assert.equal(cold.TAStudioDrafts.findSaved(batch,remaining).draftRevision,plan.draftRevision);
    else assert.deepEqual(plain(restored.drafts.plans.find(p=>p.task===plan.task).result),plain(pending.result));
  });
}

test('failed partial first card copies roll back the new session and shelf and allow a retry',async()=>{
  for(const [remaining,asNew] of [['world',true],['sections',true],['world',false]]){
    const {disk,env,s,separate}=await partialStudio(remaining,asNew);
    const before=copy(disk.tables),prior=plain(s),count=disk.writes.length;
    disk.db.failSession=true;
    if(asNew){
      assert.equal(await separate(),false);
      assert.match(env.notes.at(-1).message,/session put failed/);
    }else await assert.rejects(separate(),/session put failed/);
    assert.deepEqual(plain(s),prior);assert.deepEqual(disk.tables,before);assert.equal(disk.writes.length,count);
    disk.db.failSession=false;
    assert.equal(await separate(),true);assert.equal(disk.writes.length,count+1);
  }
});

test('partial first card refuses damaged live bindings without clearing the remaining manuscript or writing a session',async()=>{
  for(const asNew of [true,false])for(const damage of ['deleted','opening','quote','entry','missing-plan','wrong-id','lost-flag','pending-entry']){
    const {disk,env,s,meta,separate}=await partialStudio(damage==='entry'?'character':'world',asNew);
    const lib=copy(env.TAUI.state.lib);
    if(damage==='deleted')lib.characters=[];
    if(damage==='opening')lib.characters[0].first_mes+='！';
    if(damage==='quote')lib.characters[0].description='锁定原句已丢失';
    if(damage==='entry')lib.worldBooks[0].entries.pop();
    if(damage==='missing-plan')s.plans.shift();
    if(damage==='wrong-id')meta.boundWorks.characterId='another';
    if(damage==='lost-flag')s.plans[0].operations[0].applied=false;
    if(damage==='pending-entry')s.plans[1].operations[0].value.entries.pop();
    await env.TAUI.commitLibrary(lib);
    const before=copy(disk.tables),prior=plain(s),count=disk.writes.length;
    if(asNew){
      assert.equal(await separate(),false,damage);
      assert.equal(env.notes.at(-1).kind,'error');
    }else await assert.rejects(separate(),/资料库已变化|原稿在预览后发生了变化|只读锁已开启/,damage);
    assert.deepEqual(disk.tables,before,damage);assert.equal(disk.writes.length,count);
    assert.deepEqual(plain(s),prior,damage);
  }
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
    assert.equal(panel.readOnly(s),true);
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

test('a new batch owner between preparation and the write cannot lose drafts to adoption or acquire them on undo',async()=>{
  for(const undo of [false,true]){
    const {disk,env,s,editor,meta}=await prepareStudio();
    if(undo)await editor.adoptBundle(0);
    const peer=(await disk.open()).TACreationSessions;
    const save=env.TAStore.save,local=plain({plans:s.plans,meta,receipt:s.receipt});
    let before;
    env.TAStore.save=async(...args)=>{
      await peer.save(peer.create({id:'later',drafts:{creationBatchId:0,plans:[]}}));
      before=copy(disk.tables);
      return save(...args);
    };
    if(undo)await editor.undo();else await editor.apply(s.plans[0]);
    assert.ok(before);assert.deepEqual(disk.tables,before);
    assert.deepEqual(plain({plans:s.plans,meta,receipt:s.receipt}),local);
    assert.match(env.notes.at(-1).message,/另一个会话/);
  }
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
