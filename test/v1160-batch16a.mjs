import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import test from 'node:test';
import vm from 'node:vm';

const read=name=>readFileSync(new URL(name,import.meta.url),'utf8');
const plain=value=>JSON.parse(JSON.stringify(value));
const config={protocol:'chat',providerId:'custom',baseUrl:'https://example.invalid/v1',model:'writer',key:'sample-credential-only'};
const chat=(data,finish_reason='stop',tokens)=>({choices:[{message:{content:typeof data==='string'?data:JSON.stringify(data)},finish_reason}],
  ...(tokens && {usage:{completion_tokens:tokens}})});
const scripts=['resource-source','prompt-presets','formats','store','png','context-tools','entry-impact','library-actions',
  'authoring-preview','writing-references','record-edits','ai-tasks','creation','creation-output','creative-batch',
  'creation-records','pair-review','studio-drafts','work-outcomes','work-backup','backup-review','restore-verification',
  'folder-import','model-providers','model'].map(name=>new vm.Script(read('../js/'+name+'.js'),{filename:name}));
function fixture(initial=config){
  const storage=new Map([['nijan-model',JSON.stringify(initial)]]),requests=[],answers=[],phrases={};
  const t=(key,vars)=>key==='first.copyName'?vars.name+' copy':key;
  const app=vm.createContext({structuredClone,crypto:webcrypto,TextEncoder,TextDecoder,Uint8Array,ArrayBuffer,
    URL,Blob,AbortController,Response,ReadableStream,DOMException,Event,CustomEvent,atob,btoa,performance,setTimeout,clearTimeout,
    dispatchEvent(){},addEventListener(){},removeEventListener(){},
    TAI18n:{prefs:{lang:'zh'},t,add:(p,m)=>Object.assign(phrases,p,m)},
    localStorage:{getItem:k=>storage.get(k) ?? null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
    fetch:async(_url,{body})=>{
      requests.push(JSON.parse(body));
      assert.ok(answers.length,'unexpected model request');
      return Response.json(answers.shift());
    }});
  for(const script of scripts)script.runInContext(app);
  const lib=app.TAStore.emptyLibrary();
  app.TAUI={state:{lib,save:'saved'},t,editingRevision:()=>0};
  app.TALibraryDB={database:()=>null,identity:()=>'local',revision:()=>1,clearEpoch:()=>0};
  const model=app.NIJANModel,last=()=>model.history().at(-1);
  return {app,lib,model,storage,phrases,requests,answers,last,ai:app.NIJANAI,bp:app.TAWorldBlueprint,
    pair:app.TAPairReview,batch:app.TABatchRunner,providers:app.TAModelProviders,output:app.NIJANCreationOutput};
}
const sample=(app,lib)=>app.TAFirstCardSample.create(lib,'渡口来信',{batchId:0,createdAt:'2026-01-01T00:00:00.000Z'});
const empty=()=>({drafts:[],records:[],versions:[],limits:[]});

test('P2-06 preview and three merges with sessions off never fork the renamed local pair',async()=>{
  const {app,lib}=fixture(),{TAFormats:formats,TAStore:store,TAWorkBackup:backup}=app;
  const {plans,firstCard}=sample(app,lib);
  const session=app.TACreationSessions.create({id:0,title:'Old',firstCard,status:'draft_ready',drafts:{creationBatchId:0,plans:[]}});
  const incoming={...empty(),drafts:plans.map(plan=>({time:1,plan})),creationSessions:[session]};
  const file=await formats.backupBlob(formats.backupOf(lib,incoming));
  let state=backup.normalize(structuredClone(incoming));
  state.creationSessions[0].title='New';
  Object.assign(app.TALibraryDB,{database:()=>({}),previewBaseline:async()=>({library:lib,state,token:'v1'})});
  for(let i=0;i<3;i++){
    const preview=await app.TABackupPreviewClient.open(file,false,new AbortController().signal);
    assert.equal(preview.summary.mergeError,'');
    assert.equal(preview.summary.copiesWithoutSessions.length,0);
    assert.ok(preview.summary.copies.length>=2);
    const included=await preview.resolve('merge',new Map(),true);
    assert.equal(included.expectedState.drafts.length,4);
    assert.equal(included.expectedState.creationSessions.length,2);
    const {expectedState}=await preview.resolve('merge',new Map(),false);
    assert.equal(Object.hasOwn(expectedState,'creationSessions'),false);
    state={...state,...expectedState};
    assert.equal(state.drafts.length,2);
    assert.equal(state.drafts.filter(d=>!state.creationSessions.some(s=>store.sameId(s.drafts.creationBatchId,d.plan.batchId))).length,0);
    assert.equal(state.creationSessions[0].title,'New');
    const replace=await preview.resolve('replace',new Map(),false);
    assert.equal(Object.hasOwn(replace.expectedState,'creationSessions'),false);
    assert.equal((await preview.resolve('replace',new Map(),true)).expectedState.creationSessions[0].title,'Old');
    preview.close();
  }
  const bare={...incoming};delete bare.creationSessions;
  const reserved=backup.merge({...empty(),creationSessions:[session]},bare,lib).state;
  assert.equal(reserved.drafts.length,2);
  assert.ok(reserved.drafts.every(d=>!store.sameId(d.plan.batchId,0)));
  assert.equal(backup.merge(state,bare,lib).state.drafts.length,2);
});

function element(){
  return {dataset:{},children:[],isConnected:true,setAttribute(){},removeAttribute(){},remove(){},
    append(...items){this.children.push(...items);},replaceChildren(...items){this.children=items;},
    find(predicate){return predicate(this)?this:this.children.map(child=>child.find?.(predicate)).find(Boolean);}};
}
async function wizard(adopted){
  const {app,lib}=fixture(),draft=sample(app,lib);
  const {next,receipt}=app.TACreationBundle.prepare(lib,draft.plans,0,app.TAUI.t);
  const library=adopted?next:lib;
  app.TAUI.state.lib=library;
  const boundWorks=adopted?{characterId:next.characters[0].id,bookId:next.worldBooks[0].id}:{};
  const firstCard=adopted?app.TAFirstCard.bind(draft.firstCard,boundWorks,next,true):draft.firstCard;
  const project=app.TACreationSessions.create({title:'source',firstCard,boundWorks,status:adopted?'adopted':'draft_ready'});
  const original={project,mode:'create',creationBatchId:0,plans:draft.plans,brief:'渡口来信',writingSelections:[],profileId:'default',receipt};
  const saved=[structuredClone(project)],shelf=[],stage=element();
  let current=original;
  app.document={createElement:element};
  app.TAProfilePicker={create:element,refresh(){}};
  Object.assign(app.TALibraryDB,{database:()=>({}),assertCurrent:async()=>{},workBinding:async()=>null});
  const host={data:()=>current,sessionGuard:s=>()=>s===current,flushPersist:async()=>true,
    creationPlans:()=>original.plans,lib:()=>library,refresh(){},mountSessionHistory(){},
    open:async id=>{
      const row=app.TAStore.byId(saved,id);
      assert.ok(row && shelf.length===2,'only the already committed pair may be opened');
      current={project:row};return true;
    }};
  app.TAFirstCardPanel.mount(stage,original,host);
  await new Promise(resolve=>setImmediate(resolve));
  return {app,original,stage,saved,shelf,host,click:key=>stage.find(n=>n.dataset.firstAction===key).onclick(),
    notice:()=>stage.find(n=>Object.hasOwn(n.dataset,'firstStatus'))};
}
for(const adopted of [false,true])test('P2-09 copy before/after adoption is atomic and a failure stays visible, adopted='+adopted,async()=>{
  const {app,original,saved,shelf,host,click,notice}=await wizard(adopted);
  const before=plain(original);
  let failure='transaction abort';
  app.TAUI.commitLibrary=async(lib,snapshots,clear,changes,{session})=>{
    assert.equal(lib,host.lib());assert.equal(clear,false);assert.equal(snapshots.length,0);
    assert.equal(host.data(),original);assert.equal(session.expected,null);
    assert.equal(session.row.libraryIdentity,'local');
    assert.equal(session.row.drafts.creationBatchId,session.exclusiveBatch);
    assert.equal(session.guard(),true);
    assert.equal(changes.length,2);
    assert.ok(changes.every(c=>c.expected===null && c.row.plan.batchId===session.exclusiveBatch));
    if(failure)throw Object.assign(Error(failure),failure==='peer'?{code:'session-conflict'}:{});
    saved.push(session.row);shelf.push(...changes.map(c=>c.row.plan));
  };
  for(const error of ['transaction abort','peer']){
    failure=error;
    await click('copy');
    assert.equal(saved.length,1);assert.equal(shelf.length,0);
    assert.equal(host.data(),original);assert.equal(notice().hidden,false);
    assert.match(notice().textContent,error==='peer'?/别处更新/:/transaction abort/);
    assert.deepEqual(plain(original),before);
  }
  failure=null;
  await click('copy');
  assert.equal(saved.length,2);assert.equal(host.data().project,saved[1]);
  assert.equal(saved[1].status,'draft_ready');assert.equal(saved[1].modelProfileId,'default');
  assert.ok(app.TAFirstCard.verifyDraft(saved[1].firstCard,shelf));
  assert.deepEqual(plain(original),before);
});

test('P3-03 scanning the same embedded JSON leaves the pair undoable, with typed cleanup and real edits protected',async()=>{
  const {app,lib,ai}=fixture(),draft=sample(app,lib);
  const {next,receipt}=app.TACreationBundle.prepare(lib,draft.plans,0,app.TAUI.t);
  const bytes=new TextEncoder().encode(JSON.stringify(app.TAFormats.characterToCard(next.characters[0],next.worldBooks[0])));
  const {library,report}=await app.TAFolderImport.importAll(next,{cards:'cards'},{
    list:async()=>[{name:'ferry.json',full:'cards/ferry.json'}],read:async()=>bytes});
  assert.equal(report.failed.length,0);assert.equal(library.characters.length,1);
  const actor=library.characters[0];assert.ok(actor.folderTextHash);
  const path='cards/ferry.json';
  assert.equal(library.settings.folderImports[path].id,actor.id);
  for(const change of [lib=>lib.characters[0].description+='!',lib=>lib.characters[0].avatarAssetId=0,
    lib=>lib.characters[0].cardSync={id:1},lib=>lib.groups.push({id:0,members:[{characterId:actor.id}]})]){
    const edited=structuredClone(library);change(edited);
    const before=plain(edited);
    assert.throws(()=>ai.undo(edited,receipt));assert.deepEqual(plain(edited),before);
  }
  Object.assign(actor,{folderPortraitHash:'hash',folderAvatarPending:true});
  library.settings.folderImports['cards/other.json']={kind:'cards',id:0};
  ai.undo(library,receipt);
  assert.equal(library.characters.length+library.worldBooks.length,0);
  assert.deepEqual(Object.keys(library.settings.folderImports),['cards/other.json']);
  app.TALibraryDB.database=()=>({});
  assert.equal(receipt.bundle.plans.map(p=>app.TAStudioDrafts.onUndo(p)).filter(c=>c?.row.plan).length,2);
  const zero={id:0,name:'Zero'};
  library.characters=[{...zero,folderTextHash:'scan'}];
  library.settings.folderImports['worlds/other.json']={kind:'worlds',id:'0'};
  ai.undo(library,{operations:[{kind:'add',path:['characters'],value:zero}]});
  assert.deepEqual(Object.keys(library.settings.folderImports),['worlds/other.json']);
});
test('P3-03 the first-card action checks the separate device binding before starting undo',async()=>{
  const {app,host,click,notice}=await wizard(true);
  let undos=0;
  host.undo=async()=>{undos++;};
  app.TALibraryDB.workBinding=async(kind,id)=>{
    assert.equal(kind,'characters');assert.equal(id,host.lib().characters[0].id);return {target:'bound'};
  };
  await click('undo');assert.equal(undos,0);assert.match(notice().textContent,/后续引用/);
  app.TALibraryDB.workBinding=async()=>null;
  await click('undo');assert.equal(undos,1);
});

test('P2-T01 OOPIF replacement retries a lost session and reapplies reduced motion without stale styles',async()=>{
  const motions=[];let attached=0,fail=false,missing=false;
  const api={async sendCommand(cmd,params,session){
    switch(cmd){
      case 'DOM.getDocument':
        if(fail && session){fail=false;throw Error('Session closed');}
        return {root:{nodeId:1}};
      case 'DOM.querySelector':return {nodeId:missing?0:2};
      case 'DOM.describeNode':return {node:{frameId:'same-frame'}};
      case 'Target.getTargets':return {targetInfos:[{targetId:'same-frame',type:'iframe'}]};
      case 'Target.attachToTarget':return {sessionId:'session'+(++attached)};
      case 'Emulation.setEmulatedMedia':motions.push([session,params.features[0].value]);break;
      case 'CSS.getComputedStyleForNode':return {computedStyle:[{name:'animation-duration',value:'7s'}]};
      case 'CSS.getMatchedStylesForNode':return {matchedCSSRules:[{rule:{selectorList:{text:'.qv-status'},
        media:[{text:'(prefers-reduced-motion: reduce)'}],style:{cssProperties:[{name:'animation',value:'none'}]}}}]};
      case 'Runtime.evaluate':return {result:{value:{motion:'reduce',devicePixelRatio:1.25,shimmer:true,disabled:true}}};
      case 'DOM.resolveNode':assert.equal(session,'session2');assert.equal(params.nodeId,2);return {object:{objectId:'status'}};
      case 'Runtime.callFunctionOn':assert.equal(params.objectId,'status');return {result:{value:{className:'qv-status',reduced:true}}};
    }
  }};
  const driver=createRequire(import.meta.url)('./status-frame-styles.cjs')(api);
  await driver.media('reduce');
  assert.equal((await driver.styles()).duration,'7s');
  fail=true;
  assert.equal((await driver.styles()).duration,'7s');
  assert.deepEqual(motions,[[undefined,'reduce'],['session1','reduce'],['session2','reduce']]);
  assert.equal(driver.diagnostics().lastError.message,'Session closed');
  assert.equal(driver.diagnostics().frameSession,'session2');
  const info=await driver.inspectFrame();
  assert.equal(info.host.devicePixelRatio,1.25);assert.equal(info.host.disabled,true);
  assert.deepEqual(info.child,{className:'qv-status',reduced:true});
  assert.deepEqual(info.sample.matchedCSSRules,[{selector:'.qv-status',media:['(prefers-reduced-motion: reduce)'],
    animation:[['animation','none']]}]);
  missing=true;assert.deepEqual(await driver.styles(),{});
  assert.equal(driver.diagnostics().sample.duration,'7s');
  assert.equal(driver.diagnostics().frameSession,null);
});
test('P3-T02 a 125% renderer waits past old and oscillating frames, with a diagnostic on timeout',async()=>{
  let frames=0;const samples=[];
  const area={scrollHeight:900,scrollWidth:300,clientWidth:300};
  const box={...area,getAnimations:()=>[{animationName:'slide',playState:'finished'}],
    querySelector:s=>s==='.work-restore'?area:box,
    getBoundingClientRect:()=>{samples.push(frames);return {top:1,left:1,right:200,bottom:20};}};
  const env=vm.createContext({require:()=>()=>{},devicePixelRatio:1.25,document:{querySelector:()=>box},
    requestAnimationFrame:fn=>{
      frames++;
      env.innerWidth=frames<=2?1366:frames===4?391:390;
      env.innerHeight=frames<=2?900:580;
      fn();
    }});
  vm.runInContext(read('./work-restore-ui.cjs'),env);
  const result=await env.sampleReviewLayout([390,580]);
  assert.ok(samples[0]>=8);
  assert.deepEqual(result.initial,result.after);
  assert.equal(result.devicePixelRatio,1.25);
  await assert.rejects(env.sampleReviewLayout([1024,600]),/devicePixelRatio.*1\.25.*width.*390.*slide.*finished/);
});

test('B safe budgets distinguish manual, catalog, conservative and measured caps, with per-protocol reasoning',()=>{
  const {providers:p}=fixture(),task='pair-review';
  const safe=(extra={})=>plain(p.safeOutputBudget({task,protocol:'chat',reasoningEffort:'high',...extra}));
  assert.deepEqual(safe(),{source:'conservative',effectiveMaxOutput:16384,thinkingReserve:4096,safeOutputTokens:7987});
  assert.equal(safe({capabilities:{maxTokens:65536}}).source,'model');
  const cap={config:{maxOutputTokens:32768},capabilities:{maxTokens:65536}};
  assert.equal(safe(cap).source,'manual');
  for(const observedOutputCap of [Infinity,NaN,-1,0,12.5,'1024',65536])assert.equal(safe({...cap,observedOutputCap}).source,'manual');
  assert.deepEqual(safe({...cap,protocol:'anthropic',observedOutputCap:8192}),
    {source:'observed',effectiveMaxOutput:8192,thinkingReserve:2048,safeOutputTokens:3993});
  assert.equal(safe({observedOutputCap:1024}).safeOutputTokens,512);
  assert.equal(safe({observedOutputCap:450}).safeOutputTokens,225);
  for(const maxOutputTokens of [1024,2048])
    assert.equal(safe({config:{maxOutputTokens},reasoningEffort:'none'}).safeOutputTokens,maxOutputTokens);
  const wire=(protocol,task,effort,limit)=>p.transportBody(protocol,[{role:'system',content:'write'},{role:'user',content:'raw'}],
    config,{task,reasoningEffort:effort},false,limit,true,{staticPart:'雾'.repeat(2000),dynamicPart:'tail'});
  for(const [effort,limit] of [['high',8192],['none',4096]]){
    assert.equal(wire('chat','pair-review:plan',effort,65536).max_completion_tokens,limit);
    const claude=wire('anthropic','pair-review:plan',effort,65536);
    assert.equal(claude.max_tokens,limit);assert.ok((claude.thinking?.budget_tokens ?? 0)<=limit/4);
    assert.equal(claude.messages[0].content[0].cache_control.type,'ephemeral');
  }
  const continued=wire('anthropic','world-blueprint:entry-continue','high',90000);
  assert.equal(continued.max_tokens,65536);
  assert.equal(continued.messages[0].content[0].cache_control.type,'ephemeral');
  assert.equal(p.isLongTask('world-blueprint:entry-continue'),true);
  for(const [task,minimum] of [['pair-review:plan',1536],['world-blueprint:entry-continue',4096]]){
    const report=p.checkRequestBudget({task,body:{},protocol:'chat',reasoningEffort:'none'});
    assert.equal(report.reservedTokens,minimum);
    assert.equal(report.fits,false);assert.equal(report.outputCapOmitted,true);
  }
});
test('B only explicit length stops record the observed peak for the current profile, without persistence',async()=>{
  const saved={active:'a',profiles:['a','b'].map(id=>({id,name:id,config:{...config,maxOutputTokens:65536}}))};
  const {model,answers,storage,providers}=fixture(saved);
  const send=async(reason,usage,profileId='a')=>{
    answers.push(chat('{"character":{"name":"雾港',reason,usage));
    await assert.rejects(model.runTask('create:character',{brief:'a harbor'},{profileId}));
  };
  await send('content_filter',8192);
  assert.equal(model.observedOutputLimit('a'),0);
  await send('length',8192);
  assert.equal(model.outputBudget('pair-review','a').source,'observed');
  assert.equal(model.outputBudget('pair-review','a').effectiveMaxOutput,8192);
  assert.equal(model.observedOutputLimit('b'),0);
  await send('length',4096);
  assert.equal(model.observedOutputLimit(),8192);
  await send('length',undefined,'b');
  assert.equal(model.observedOutputLimit('b'),providers.estimatePayload('{"character":{"name":"雾港'));
  assert.equal(storage.get('nijan-model'),JSON.stringify(saved));
  for(const change of [{model:'new'},{baseUrl:'https://other.invalid/v1'},{maxOutputTokens:32768}]){
    model.save(change);assert.equal(model.observedOutputLimit(),0);
    await send('length',3072);
    assert.equal(model.observedOutputLimit(),3072);
    assert.doesNotMatch(storage.get('nijan-model'),/observedOutput/);
  }
});

function reviewFixture(){
  const f=fixture(),{lib,pair}=f;
  const card={id:0,name:'Pilot',description:'East gate. West gate. Wave 🌊. [[QV_PIN:0]]',scenario:'Day',tags:['one'],lockedFields:['name']};
  const book={id:'0',name:'Port',entries:[{id:0,comment:'Dock',content:'High tide.'},{id:1,comment:'Inn',content:'Lamplight.'},
    {id:2,comment:'Bridge',content:'Blue',locked:true},{id:3,comment:'Cove',content:'Deep'}]};
  lib.characters=[card];lib.worldBooks=[book];
  const ctx={...pair.manuscripts(card,book),intent:'revise',instruction:'Revise',language:'en'};
  return {...f,card,book,ctx};
}
const address=(field='description')=>({target:'character',id:'0',field});
const suggestion=(change,quote='East gate.')=>({title:'Tide',advice:'Review',sources:[{...address(),quote}],changes:[change]});
const report=(...changes)=>({summary:'Reviewed.',suggestions:changes.map(c=>suggestion(c))});
test('C local patches normalize to one set per field, coexist with value, apply and undo without touching pins',()=>{
  const {ctx,ai,pair,output,lib,card}=reviewFixture(),original=card.description;
  const patches=[{find:'gate',before:'West ',after:'.',replace:'harbor'},{find:'East',replace:'North'},
    {find:'🌊',replace:'⛵'}];
  const input=report({...address(),patches},{target:'entry',id:'0',field:'content',patches:[{find:'High',replace:'Low'}]},
    {...address('tags'),value:'one, two'});
  const normalized=output.normalizeTask('pair-review',input,ctx).result;
  assert.equal(Object.hasOwn(normalized.suggestions[0].changes[0],'value'),false);
  const plan=ai.proposal(lib,'pair-review',normalized,ctx);
  assert.equal(plan.operations.length,3);
  assert.equal(plan.operations[0].kind,'set');assert.equal(plan.operations[0].before,original);
  assert.equal(plan.operations[0].after,'North gate. West harbor. Wave ⛵. [[QV_PIN:0]]');
  const receipt=ai.commit(lib,plan);
  assert.equal(lib.worldBooks[0].entries[0].content,'Low tide.');
  assert.deepEqual(plain(card.tags),['one','two']);
  ai.undo(lib,receipt,plan);assert.equal(card.description,original);
  assert.equal(lib.worldBooks[0].entries[0].content,'High tide.');
  assert.equal(pair.applyPatches('A “bell” rings',[{find:'"bell"',replace:'horn'}]),'A horn rings');
  assert.equal(pair.applyPatches('🌊 Port',[{find:'🌊',replace:''}]),' Port');
  assert.match(ai.prompt('pair-review',ctx),/1200.*patches/);
});
test('C invalid patches stay isolated with precise paths and never reserve a good field or disclose replacement text',()=>{
  const {ctx,ai,pair}=reviewFixture();
  const bad={find:'gate',replace:'privateReplacement'};
  for(const edit of [{},{patches:[]},{patches:[bad],value:'x'},{patches:[bad]},
    {patches:[{...bad,find:'not present'}]},{patches:[{...bad,find:'East'},{...bad,find:'East gate'}]},
    {patches:[{...bad,find:'gate',before:'Wrong'}]},{patches:[{...bad,find:'East',replace:'\ud800'}]},
    {patches:[{...bad,find:'QV_PIN'}]},{patches:[{...bad,find:'East',replace:'[[QV_PIN:2]]'}]},
    {patches:[{...bad,find:'East',after:7}]},{patches:[{...bad,find:'East'}],field:'tags'}]){
    const result=ai.validate('pair-review',report({...address(),...edit},{...address(),value:'Kept'}),ctx);
    assert.equal(result.suggestions.length,1);
    assert.match(result.omitted[0].reason,/pair\.(badQuote|invalidValue)/);
    assert.match(result.omittedDetails[0].failedDetail,/changes\[0\]/);
    assert.doesNotMatch(JSON.stringify(result.omittedDetails),/privateReplacement/);
  }
  for(const [source,find] of [['e\u0301','e'],['👨‍👩‍👧','👩'],['🌊','\udf0a'],['“bell” "bell"','"bell"'],['abc','abc']])
    assert.throws(()=>pair.applyPatches(source,[{find,replace:''}]));
  const locked=ai.validate('pair-review',report({...address('name'),patches:[{find:'Pilot',replace:'Captain'}]}),ctx);
  assert.equal(locked.suggestions.length,0);assert.equal(locked.lockedSkipped.length,1);
  const scoped=ai.validate('pair-review',report({...address(),patches:[{find:'East',replace:'North'}]}),
    {...ctx,writeScope:{cardFields:[],entryIds:[],allowAddEntries:false}});
  assert.equal(scoped.suggestions.length,0);assert.equal(scoped.scopeSkipped.length,1);
});

const group=(title,cardFields=[],entryIds=[],allowAddEntries=false)=>({title,rationale:'Intent',cardFields,entryIds,allowAddEntries});
const plan=(...groups)=>({summary:'Plan',groups});
function draftBatch(f,input){
  const {entryIds,cardFields}=input.writeScope;
  const changes=[...cardFields.map(field=>({...address(field),value:'new '+field})),
    ...entryIds.map(id=>({target:'entry',id,field:'content',value:'changed '+id}))];
  const result=f.ai.proposal(f.lib,'pair-review',report(...changes),input);
  result.result.summary='Edited '+input.batch.title+'. Remaining discussion.';
  return result;
}
test('C planning uses the actual plan task and enforces locks, write scope, typed ID deduplication and ordered splitting',async()=>{
  const {model,answers,requests,ai,ctx,batch,card,book,pair}=reviewFixture();
  const manuscripts={...ctx,...pair.manuscripts(card,book,null,false,{cardFields:['description','name'],entryIds:[0,1,2],allowAddEntries:false})};
  assert.match(ai.prompt('pair-review:plan'),/【创作语境与编辑身份】[\s\S]*【输出 JSON 契约】/);
  const raw=plan(group('A',['name','description'],['0',2]),group('B',['description','scenario'],[0,'1',3],true));
  answers.push(chat({result:raw,note:'extra'}));
  const normalized=await model.runTask('pair-review:plan',manuscripts);
  assert.equal(requests[0].max_completion_tokens,8192);
  assert.equal(normalized.groups[0].entryIds[0],0);
  const {groups,filtered}=batch.planPairBatches(manuscripts,normalized,{safeOutputTokens:8192});
  assert.deepEqual(plain(groups.map(g=>[g.title,g.cardFields,g.entryIds,g.allowAddEntries])),
    [['A',['description'],[0],false],['B',[],[1],false]]);
  assert.deepEqual(plain(filtered.map(row=>row.reason)),['locked','locked','duplicate','scope','duplicate','scope','scope']);
  for(const bad of [plan(),plan(group('empty')),plan(group('x',['creator'])),plan(group('y',[],['unknown'])),
    plan({...group('z',['name']),content:'body'})])assert.throws(()=>batch.planPairBatches(ctx,bad,1024));
  assert.equal(batch.shouldBatchPair(ctx,8192),false);
  ctx.book.entries[0].content='海'.repeat(8000);
  assert.equal(batch.shouldBatchPair(ctx,{safeOutputTokens:4096}),true);
  const split=batch.planPairBatches(ctx,plan(group('Large',[],[0,1,3])),4096);
  assert.deepEqual(plain(split.groups.map(g=>g.entryIds)),[[0],[1,3]]);
  assert.equal(batch.shouldBatchPair({...ctx,writeScope:{cardFields:[],entryIds:[2],allowAddEntries:false}},1024),false);
});

test('16.5B plan and review normalization accepts only known aliases and unique existing #IDs',()=>{
  const {ctx,output,ai,batch}=reviewFixture();
  const normalize=(obj,context=ctx,task='pair-review')=>output.normalizeTask(task,obj,context).result;
  for(const [target,names] of [['character',['card','CHAR']],['entry',['lore','worldEntry','world_entry']],
    ['book',['world','worldBook','worldbook','LoreBook']]]){
    const row={target,id:0,field:target==='entry'?'content':'name'};
    for(const name of names){
      const alias={...row,id:'#0',target:name};
      const raw={summary:'Fix',suggestions:[{title:'Test',advice:'Fix',sources:[{...alias,quote:target==='entry'?'High tide.':target==='book'?'Port':'Pilot'}],
        changes:[{...alias,value:'Edited'}],deleteEntries:[{id:'#1',reason:'duplicate'}]}]};
      const item=normalize(raw).suggestions[0];
      for(const hit of [...item.sources,...item.changes]){
        assert.equal(hit.target,target);assert.equal(hit.id,target==='book'?'0':0);
      }
      assert.equal(item.deleteEntries[0].id,1);
      assert.equal(raw.suggestions[0].changes[0].id,'#0');
      const validated=ai.validate('pair-review',normalize(raw),ctx);
      assert.equal(validated.suggestions.length,1);assert.equal(validated.suggestions[0].deleteEntries[0].id,1);
      assert.equal(validated.suggestions[0].changes.length,target==='character'?0:1);
    }
  }
  const rawPlan=plan({title:'Zero',rationale:'Intent',entryIds:['#0']});
  const bookOnly={...ctx,card:null};
  const normalized=normalize(rawPlan,bookOnly,'pair-review:plan');
  assert.deepEqual(plain(batch.validatePairPlan(bookOnly,normalized).groups),[group('Zero',[],[0])]);
  const invalid=(bad,detail,input=ctx)=>assert.throws(
    ()=>batch.validatePairPlan(input,normalize(plan(bad),input,'pair-review:plan')),
    e=>e.message==='pair.outside' && e.detail===detail);
  invalid(group('Bad',['description']),'groups[0].cardFields[0] · description',bookOnly);
  invalid(group('Bad',['creator']),'groups[0].cardFields[0] · creator');
  invalid(group('Bad',[],['#fake']),'groups[0].entryIds[0] · #fake');
  invalid(group('Bad',[],[],true),'groups[0].allowAddEntries',{...ctx,book:null});
  for(const id of ['#0','0']){
    const ambiguous=structuredClone(ctx);ambiguous.book.entries.push({id});
    assert.equal(normalize(rawPlan,ambiguous,'pair-review:plan').groups[0].entryIds[0],'#0');
  }
  for(const item of [{target:'novel'},{id:'#forged'},{id:'Dock'},{field:'enabled'},{field:'__proto__'}]){
    const raw=report({target:'world_entry',id:'#0',field:'content',value:'Changed',...item});
    assert.throws(()=>ai.validate('pair-review',normalize(raw),ctx),/pair.outside/);
  }
});

test('16.5B selected sources narrow cost, planning, and the dynamic suffix down to writable destinations',async()=>{
  const f=reviewFixture(),{app,ctx,batch,ai,requests,answers,model}=f;
  const cite=(target,id,field,quote)=>({title:field,advice:'Polish',sources:[{target,id,field,quote}]});
  const entry=cite('entry','0','content','High tide.'),card=cite('character',0,'post_history_instructions','');
  ctx.book.entries[1].content='港'.repeat(15000);
  ctx.selectedAdvice=[entry];
  assert.equal(batch.shouldBatchPair(ctx,4096),false);
  const raw=plan(group('Character',['post_history_instructions']),group('Entry',[],[0,1]));
  const selected=batch.planPairBatches(ctx,raw,4096);
  assert.deepEqual(plain(selected.groups.map(g=>g.entryIds)),[[0]]);
  assert.deepEqual(plain(selected.filtered.map(g=>g.reason)),['scope','scope']);
  const bookOnly={...ctx,selectedAdvice:[cite('book',0,'name','Port'),cite('book',0,'description','')]};
  assert.equal(app.TAPairBatchPanel.wants({batchMode:true},bookOnly),false);
  assert.equal(batch.planPairBatches({...ctx,selectedAdvice:[cite('entry',8,'content','')]},
    plan(group('Add',[],[],true)),4096).groups.length,0);
  ctx.selectedAdvice=[entry,card];
  const {groups}=batch.planPairBatches(ctx,plan(...raw.groups,group('Add',[],[],true)),4096);
  const runner=batch.createPairBatchRunner({manuscripts:ctx,groups,runBatch:async input=>{
    answers.push(chat({summary:'No changes',suggestions:[]}));
    const reply=await model.runTask('pair-review',input);
    return f.pair.proposal(f.lib,input,reply,app.TAStore.uid);
  }});
  f.book.entries[1].content=ctx.book.entries[1].content;
  await runner.confirmAndStart();
  assert.equal(runner.status,'completed');
  const wires=requests.map(r=>r.messages.at(-1).content);
  assert.deepEqual(wires.map(w=>JSON.parse(w).selectedAdvice),[[card],[entry],[entry,card]]);
  assert.equal(new Set(wires.map(w=>w.split('\n\n')[0])).size,1);
  assert.match(requests[0].messages[0].content,/writeScope.*selectedAdvice.*交集.*field/);
  const prompt=ai.prompt('pair-review:plan',ctx);
  assert.match(prompt,/card 为 null.*cardFields.*\[\]/);
  assert.match(prompt,/entryIds.*book\.entries.*selectedAdvice/);
  for(const field of f.pair.fields.character)assert.ok(prompt.includes(field));
});

test('16.5B rejected model responses retain the protocol path in records without response content or credentials',async()=>{
  const {ctx,answers,model,last}=reviewFixture();
  const advice={title:'Tide',advice:'Align',sources:[{target:'entry',id:0,field:'content',quote:'High tide.'}]};
  ctx.selectedAdvice=[advice];
  answers.push(chat(report({...address('post_history_instructions'),value:'secret replacement'})));
  await assert.rejects(model.runTask('pair-review',ctx),{code:'pair-validation',message:'pair.outside'});
  assert.match(last().error,/changes\[0\]\.selectedAdvice · character \/ 0 \/ post_history_instructions/);
  assert.doesNotMatch(last().error,/secret replacement|High tide|East gate/);
  answers.push(chat(plan(group('Private title',[config.key]))));
  await assert.rejects(model.runTask('pair-review:plan',ctx),/pair.outside/);
  assert.match(last().error,/groups\[0\].cardFields\[0\]/);
  assert.doesNotMatch(last().error,/sample-credential-only|Private title/);
});

test('C confirm, reorder, disable, pause and restore keep both verified previews and their atomic undo',async()=>{
  const f=reviewFixture(),{batch,ctx,ai,lib,model,requests,answers}=f;
  const raw=plan(group('Card',['description']),group('Skip',['scenario']),group('Book',[],['0']));
  const {groups}=batch.planPairBatches(ctx,raw,4096),calls=[],snapshots=[];
  let runner;
  const options={manuscripts:ctx,groups,profileId:'default',combine:f.pair.combine,
    onChange:s=>snapshots.push(s),
    runBatch:async(input,{profileId,group,signal})=>{
      assert.equal(profileId,'default');assert.equal(signal.aborted,false);
      calls.push(plain(input));
      const raw=report(group.cardFields.length ? {...address(),value:'Harbor.'} :
        {target:'entry',id:0,field:'content',value:'Low tide.'});
      raw.summary='One sentence。Do not send the rest.';
      answers.push(chat(raw));
      const result=await model.runTask('pair-review',input,{profileId,signal});
      const fresh=f.pair.proposal(lib,input,result,appUid);
      fresh.result.rawReply='data:image/png;base64,secret';fresh.credentials={apiKey:'secret'};
      if(calls.length===1)runner.pause();
      return fresh;
    }};
  const appUid=f.app.TAStore.uid;
  runner=batch.createPairBatchRunner(options);
  assert.equal(runner.status,'awaiting_confirm');
  assert.throws(()=>runner.resume());
  assert.throws(()=>runner.reorderGroups([groups[0].id,groups[0].id,groups[2].id]));
  runner.toggleGroup(groups[1].id,false);
  runner.reorderGroups([groups[2].id,groups[1].id,groups[0].id]);
  assert.equal(requests.length,0);
  const running=runner.confirmAndStart();
  assert.throws(()=>runner.confirmAndStart());
  await running;
  assert.equal(runner.status,'paused');assert.equal(calls.length,1);
  assert.deepEqual(calls[0].writeScope,{cardFields:[],entryIds:[0],allowAddEntries:false});
  assert.equal(runner.reviewed.operations.length,1);
  const saved=plain(runner.serialize());
  assert.doesNotMatch(JSON.stringify(saved),/secret|credentials|data:image|apiKey|rawReply/);
  const old=runner;
  runner=batch.createPairBatchRunner(options);
  runner.restore(saved);
  saved.reviewed.operations[0].after='late corruption';
  assert.equal(requests.length,1);assert.equal(runner.reviewed.operations[0].after,'Low tide.');
  await runner.resume();
  assert.equal(runner.status,'completed');assert.equal(calls.length,2);
  assert.equal(requests[0].messages[1].content.split('\n\n')[0],requests[1].messages[1].content.split('\n\n')[0]);
  assert.deepEqual(calls[1].previousBatches,[{title:'Book',summary:'One sentence'}]);
  assert.deepEqual(calls[1].writeScope,{cardFields:['description'],entryIds:[],allowAddEntries:false});
  assert.equal(old.reviewed.operations.length,1);
  const combined=runner.reviewed;
  assert.deepEqual(plain(combined.operations.map(op=>op.adviceIndex)),[0,1]);
  assert.deepEqual(plain(combined.pair.writeScope),{cardFields:['description'],entryIds:[0],allowAddEntries:false});
  assert.ok(snapshots.some(s=>s.reviewed?.operations.length===1));
  const before=plain(lib),receipt=ai.commit(lib,combined);
  assert.equal(lib.characters[0].description,'Harbor.');
  assert.equal(lib.worldBooks[0].entries[0].content,'Low tide.');
  ai.undo(lib,receipt,combined);assert.deepEqual(plain(lib),before);
  const stale=structuredClone(ctx);stale.card.scenario='Sun';
  assert.throws(()=>batch.createPairBatchRunner({...options,manuscripts:stale}).restore(old.serialize()),/pair.stale/);
});
test('C a failed batch preserves prior evidence, permits a single retry or halved retry, and cannot write a sibling',async()=>{
  const f=reviewFixture(),{ctx,batch}=f;
  const {groups}=batch.planPairBatches(ctx,plan(group('Card',['scenario']),group('Entries',[],[0,1,3])),8192);
  const calls=[];
  const options={manuscripts:ctx,groups,runBatch:async input=>{
    calls.push(plain(input.writeScope));
    if(calls.length===2)throw Object.assign(Error('not portable'),{code:'incomplete-output'});
    if(calls.length===3)return draftBatch(f,{...input,writeScope:calls[0]});
    return draftBatch(f,input);
  }};
  let r=batch.createPairBatchRunner(options);
  await r.confirmAndStart();
  const saved=r.serialize();
  assert.equal(r.status,'failed');assert.equal(saved.groups[1].error,'incomplete-output');
  assert.equal(saved.reviewed.operations.length,1);assert.doesNotMatch(JSON.stringify(saved),/not portable/);
  r=batch.createPairBatchRunner(options);r.restore(saved);
  assert.throws(()=>r.retryGroup(groups[0].id));
  await r.retryGroup(groups[1].id);
  assert.equal(r.status,'failed');assert.deepEqual(plain(r.reviewed),plain(saved.reviewed));
  await r.splitAndRetryGroup(groups[1].id);
  assert.equal(r.status,'completed');
  assert.deepEqual(calls.map(c=>c.entryIds),[[],[0,1,3],[0,1,3],[0,1],[3]]);
  assert.equal(r.reviewed.operations.length,4);
  assert.equal(r.reviewed.operations[0].key,saved.reviewed.operations[0].key);
  assert.throws(()=>r.retryGroup(groups[1].id));
});
test('16.5B local failures continue while credential, quota, revision and session errors pause the queue',async()=>{
  const f=reviewFixture(),{batch,ctx}=f;
  const {groups}=batch.planPairBatches(ctx,plan(group('A',['description']),group('B',['scenario']),group('C',[],[0])),4096);
  const local=['safety-blocked','pair-validation','incomplete-output','invalid-output','empty-output','header-echo',
    'pair.outside','budget-exceeded','request-failed','writing.invalidSelection'];
  const global=['auth-failed','rate-limited','pair.stale','session-save-failed','missing-key','invalid-key','no-model',
    'profile-missing','connection-changed','no-endpoint',401,403,429];
  for(const code of [...local,...global]){
    const calls=[],hard=global.includes(code);
    const runner=batch.createPairBatchRunner({manuscripts:ctx,groups,runBatch:async input=>{
      calls.push(input.batch.title);
      if(input.batch.title==='B')throw Object.assign(Error('sensitive failure text'),
        typeof code==='number'?{httpStatus:code,code:'request-failed'}:{code});
      return draftBatch(f,input);
    }});
    await runner.confirmAndStart();
    assert.equal(runner.status,hard?'paused':'failed',String(code));
    assert.deepEqual(calls,hard?['A','B']:['A','B','C']);
    assert.deepEqual(plain(runner.groups.map(row=>row.status)),['completed','failed',hard?'pending':'completed']);
    assert.equal(runner.reviewed.operations.length,hard?1:2);
    assert.doesNotMatch(JSON.stringify(runner.serialize()),/sensitive failure text/);
  }
});

test('16.5B independent retries keep failed siblings, successful halves, skip state and per-run notes',async()=>{
  const f=reviewFixture(),{batch,ctx}=f,calls=[];
  const {groups}=batch.planPairBatches(ctx,plan(group('A',['description','scenario']),group('B',[],[0]),
    group('C',[],[1]),group('D',[],[3])),8192);
  let fail=true;
  const make=()=>batch.createPairBatchRunner({manuscripts:ctx,groups,runBatch:async input=>{
    calls.push(plain(input));
    if(fail && input.batch.title!=='D' && !(input.writeScope.cardFields.length===1 && input.writeScope.cardFields[0]==='description'))
      throw Object.assign(Error('filtered'),{code:'safety-blocked'});
    return draftBatch(f,input);
  }});
  let runner=make();await runner.confirmAndStart();
  const saved=runner.serialize(),original=plain(saved.reviewed.operations[0]);
  runner=make();runner.restore(saved);
  runner.skipGroup(groups[1].id);
  assert.equal(runner.groups[1].status,'skipped');assert.equal(runner.groups[1].error,'safety-blocked');
  await runner.splitAndRetryGroup(groups[0].id,{note:'Only this group'});
  assert.equal(calls.length,6);assert.equal(runner.status,'failed');
  assert.deepEqual(plain(runner.groups.map(g=>g.status)),['completed','failed','skipped','failed','completed']);
  assert.deepEqual(plain(runner.reviewed.operations[0]),original);
  assert.equal(runner.reviewed.operations[1].field,'description');
  for(const request of calls.slice(4)){
    assert.equal(request.batch.note,'Only this group');assert.equal(request.batch.retryReason,'safety-blocked');
    assert.equal(request.instruction,ctx.instruction);
  }
  await runner.retryFailed();assert.deepEqual(calls.slice(6).map(r=>r.batch.title),['A','C']);
  fail=false;
  await runner.retryGroup(groups[1].id,{note:'Only B'});
  assert.equal(calls.length,9);assert.equal(calls[8].batch.note,'Only B');
  assert.equal(runner.status,'failed');
  await runner.retryFailed();
  assert.deepEqual(calls.slice(9).map(r=>r.batch.title),['A','C']);
  assert.equal(runner.status,'completed');
  assert.equal(runner.reviewed.operations.length,5);
  assert.equal(JSON.stringify(runner.serialize()).includes('Only B'),false);
});

test('16.5B a confirmed stopped plan permits one pending repair and a separate resume',async()=>{
  const f=reviewFixture(),{ctx,batch}=f,calls=[];
  const {groups}=batch.planPairBatches(ctx,plan(group('A',['description']),group('B',['scenario']),group('C',[],[0])),8192);
  const options={manuscripts:ctx,groups,runBatch:async input=>{
    calls.push(input.batch.title);
    if(calls.length===2)runner.stop();
    return draftBatch(f,input);
  }};
  let runner=batch.createPairBatchRunner(options);
  await runner.confirmAndStart();
  assert.equal(runner.status,'stopped');
  const saved=runner.serialize();assert.equal(saved.confirmed,true);
  runner=batch.createPairBatchRunner(options);runner.restore(saved);
  await runner.retryGroup(groups[2].id);
  assert.deepEqual(calls,['A','B','C']);assert.equal(runner.status,'stopped');
  assert.equal(runner.reviewed.operations.length,2);
  await runner.resume();assert.deepEqual(calls,['A','B','C','B']);assert.equal(runner.status,'completed');
  const unapproved=batch.createPairBatchRunner(options);unapproved.stop();
  assert.throws(()=>unapproved.retryGroup(groups[0].id));
  assert.throws(()=>unapproved.skipGroup(groups[0].id));assert.throws(()=>unapproved.resume());
});

test('16.5B empty and scope-only results can release their scope, retry or split after restore',async()=>{
  const f=reviewFixture(),{batch,ctx,ai,lib}=f;
  const {groups}=batch.planPairBatches(ctx,plan(group('A',['description']),group('B',[],[0,1])),8192);
  let redo=false;
  const options={manuscripts:ctx,groups,runBatch:async input=>redo?draftBatch(f,input):
    ai.proposal(lib,'pair-review',input.batch.title==='A'?{summary:'None',suggestions:[]}:
      report({...address(),value:'Outside'}),input)};
  const first=batch.createPairBatchRunner(options);await first.confirmAndStart();
  assert.ok(first.groups.every(g=>g.empty));assert.equal(first.reviewed.result.scopeSkipped.length,1);
  const next=batch.createPairBatchRunner(options);next.restore(first.serialize());redo=true;
  await next.retryGroup(groups[0].id);
  assert.equal(next.reviewed.operations.length,1);assert.throws(()=>next.retryGroup(groups[0].id));
  await next.splitAndRetryGroup(groups[1].id);
  assert.equal(next.status,'completed');assert.equal(next.reviewed.operations.length,3);
  assert.deepEqual(plain(next.reviewed.pair.writeScope.entryIds),[0,1]);
  const only=batch.createPairBatchRunner({...options,groups:groups.slice(0,1)});
  redo=false;await only.confirmAndStart();redo=true;
  await only.retryGroup(groups[0].id);assert.equal(only.reviewed.operations.length,1);
});

test('16.5B restore checks accepted fields, additions and deletions against the original, then sends live text',async()=>{
  const f=reviewFixture(),{batch,ctx,lib,ai,pair,book,card}=f,before=plain(lib);
  const {groups}=batch.planPairBatches(ctx,plan(group('A',['description'],[0,1],true),group('B',['scenario'])),8192);
  const first=batch.createPairBatchRunner({manuscripts:ctx,groups,runBatch:async input=>{
    if(input.batch.title==='B')throw Error('failed');
    const raw=report({...address(),value:'First edit'});
    Object.assign(raw.suggestions[0],{addEntries:[{comment:'New',content:'New text',keys:['Pier']}],
      deleteEntries:[{id:1,reason:'Consolidate'},{id:'0',reason:'Consolidate'}]});
    return ai.proposal(lib,'pair-review',raw,input);
  }});
  await first.confirmAndStart();
  const saved=first.serialize(),preview=saved.reviewed;
  ai.editOperation(preview,preview.operations[0],'Author edit');
  preview.lockedAdvice=[0];
  const receipt=ai.commit(lib,preview);
  const live={...ctx,...pair.manuscripts(card,book),sessionMemoryDigest:{toneAndGenre:'',lockedFacts:[],rejectedDirections:[],
    acceptedSummary:[preview.result.summary],updatedAt:'now'}};
  const restore=manuscripts=>{
    const r=batch.createPairBatchRunner({manuscripts,groups,runBatch:async input=>{
      assert.equal(input.card.description,'Author edit');assert.equal(input.book.entries.at(-1).comment,'New');
      assert.equal(input.book.entries.length,3);assert.deepEqual(plain(input.sessionMemoryDigest.acceptedSummary),[preview.result.summary]);
      const raw=report({...address('scenario'),value:'New setting'});raw.suggestions[0].sources[0].quote='Author edit';
      return ai.proposal(lib,'pair-review',raw,input);
    }});
    r.restore(saved);return r;
  };
  for(const change of [m=>m.card.description='External',m=>m.card.scenario='Tampered',m=>m.book.entries.at(-1).content='Edited',
    m=>m.book.entries.push({id:'0'}),m=>m.sessionMemoryDigest.lockedFacts.push('Change')]){
    const copy=structuredClone(live);change(copy);assert.throws(()=>restore(copy),/pair.stale/);
  }
  const runner=restore(live);
  await runner.retryGroup(groups[1].id);
  assert.equal(runner.status,'completed');
  const result=runner.reviewed;
  assert.deepEqual(plain(result.operations.slice(0,4)),plain(preview.operations));
  assert.deepEqual(plain(result.lockedAdvice),[0]);
  const second=ai.commit(lib,result);assert.equal(card.scenario,'New setting');
  ai.undo(lib,second,result);assert.equal(card.description,'Author edit');
  ai.undo(lib,receipt,result);assert.deepEqual(plain(lib),before);
});

test('16.5B deleting the only selected entry keeps the next batch private and preserves its original address for undo',async()=>{
  const f=reviewFixture(),{ctx,card,book,pair,lib,batch,ai}=f,original=plain(book);
  const input={...ctx,...pair.manuscripts(card,book,['1'])};
  const {groups}=batch.planPairBatches(input,plan(group('Remove',[],[1]),group('Revise',['scenario'])),8192);
  const initial=batch.createPairBatchRunner({manuscripts:input,groups,runBatch:async request=>{
    if(request.batch.title==='Revise')throw Error('failed');
    const raw={summary:'Remove',suggestions:[{title:'Inn',advice:'Duplicate',sources:[
      {target:'entry',id:1,field:'content',quote:'Lamplight.'}],deleteEntries:[{id:'1',reason:'Duplicate'}]}]};
    return ai.proposal(lib,'pair-review',raw,request);
  }});
  await initial.confirmAndStart();
  const saved=initial.serialize(),receipt=ai.commit(lib,saved.reviewed);
  const live={...ctx,...pair.manuscripts(card,book,[],true)};
  let request;
  const next=batch.createPairBatchRunner({manuscripts:live,groups,runBatch:async input=>{
    request=input;return draftBatch(f,input);
  }});
  next.restore(saved);await next.retryFailed();
  assert.equal(next.status,'completed');assert.equal(request.book.entries.length,0);
  assert.equal(request.book.scope.mode,'selected_entries');
  assert.doesNotMatch(JSON.stringify(request),/High tide|Cove/);
  const restored=batch.createPairBatchRunner({manuscripts:live,groups});
  restored.restore(next.serialize());
  ai.undo(lib,receipt,restored.reviewed);assert.deepEqual(plain(book),original);
});

for(const mode of ['selected_entries','full'])test('16.5B R1 restores two accepted deletion batches before repairing the third in '+mode,async()=>{
  const f=reviewFixture(),{card,book,lib,pair,batch,ai}=f;
  book.entries=[0,1,2].map(id=>({id,comment:'Pier '+id,content:'Dock '+id,extra:{id}}));
  const original=plain(book),calls=[];
  const live=()=>({...pair.manuscripts(card,book,mode==='full'?null:book.entries.map(e=>String(e.id)),true),
    intent:'revise',instruction:'Consolidate',language:'en'});
  const {groups}=batch.planPairBatches(live(),plan(group('A',[],['0',1]),group('B',[],[2]),group('C',['scenario'])),8192);
  function create(saved){
    const runner=batch.createPairBatchRunner({manuscripts:live(),groups,runBatch:async input=>{
      const {title}=input.batch;
      calls.push(title);
      if(title!=='A' && !input.batch.retryReason)throw Error('Retry later');
      if(title==='C'){
        assert.equal(input.book.scope.mode,mode);assert.equal(input.book.entries.length,0);
        return draftBatch(f,input);
      }
      const deleteEntries=input.writeScope.entryIds.map(id=>({id:String(id),reason:'Duplicate'}));
      return ai.proposal(lib,'pair-review',{summary:'Remove',suggestions:[{title,advice:'Merge',
        sources:[{...address(),quote:'East gate.'}],deleteEntries}]},input);
    }});
    if(saved)runner.restore(saved);
    return runner;
  }
  const first=create();await first.confirmAndStart();
  assert.deepEqual(plain(first.groups.map(g=>g.status)),['completed','failed','failed']);
  const one=first.serialize(),receiptA=ai.commit(lib,one.reviewed);
  assert.deepEqual(book.entries.map(e=>e.id),[2]);
  const second=create(one);await second.retryGroup(groups[1].id);
  const two=second.serialize(),receiptB=ai.commit(lib,two.reviewed);
  assert.equal(book.entries.length,0);assert.equal(receiptB.operations[0].beforeIndex,0);
  card.scenario='Outside change';assert.throws(()=>create(two),/pair.stale/);card.scenario='Day';
  const third=create(two);await third.retryGroup(groups[2].id);
  assert.equal(third.status,'completed');assert.deepEqual(calls,['A','B','C','B','C']);
  const preview=third.reviewed;
  assert.equal(preview.operations.at(-1).field,'scenario');
  ai.undo(lib,receiptB,preview);assert.deepEqual(plain(book.entries),original.entries.slice(2));
  ai.undo(lib,receiptA,preview);assert.deepEqual(plain(book),original);
});

test('16.5B stopping an empty rerun before dispatch leaves a resumable checkpoint',async()=>{
  const f=reviewFixture(),{batch,ctx,ai,lib}=f;
  const {groups}=batch.planPairBatches(ctx,plan(group('A',['description'])),8192);
  const runner=batch.createPairBatchRunner({manuscripts:ctx,groups,runBatch:async input=>
    ai.proposal(lib,'pair-review',{summary:'Nothing',suggestions:[]},input)});
  await runner.confirmAndStart();
  const job=runner.retryGroup(groups[0].id);runner.stop();await job;
  const next=batch.createPairBatchRunner({manuscripts:ctx,groups,runBatch:async input=>draftBatch(f,input)});
  next.restore(runner.serialize());await next.resume();
  assert.equal(next.reviewed.operations.length,1);
});

test('C an interrupted snapshot restores paused and a late result after stop cannot publish',async()=>{
  const f=reviewFixture(),{ctx,batch}=f;
  const {groups}=batch.planPairBatches(ctx,plan(group('Book',[],[0])),4096);
  let resolve,request;
  const runBatch=(input,{signal})=>new Promise(done=>{request=signal;resolve=()=>done(draftBatch(f,input));});
  const r=batch.createPairBatchRunner({manuscripts:ctx,groups,runBatch});
  const job=r.confirmAndStart();await Promise.resolve();
  const snapshot=r.serialize();
  r.stop();resolve();await job;
  assert.equal(request.aborted,true);assert.equal(r.status,'stopped');assert.equal(r.reviewed,null);
  const restored=batch.createPairBatchRunner({manuscripts:ctx,groups,runBatch:async input=>draftBatch(f,input)});
  restored.restore(snapshot);
  assert.equal(restored.status,'paused');assert.equal(restored.reviewed,null);
  await restored.resume();assert.equal(restored.reviewed.operations.length,1);
});
test('C AIMD halves on length then recovers gradually and character passes append only the requested greetings',()=>{
  const {batch}=fixture();
  const size=(length,previousSize,truncated=false,safeOutputTokens=16384)=>batch.worldBatchSize({length,previousSize,truncated,safeOutputTokens});
  assert.deepEqual([size('short'),size('short',4,true),size('short',2,true),size('short',1),size('short',2)],[4,2,1,2,3]);
  assert.deepEqual([size('standard'),size('standard',2,true),size('deep'),size('short',4,false,800)],[2,1,1,1]);
  const passes=batch.characterPasses({alternateCount:3,includeInstructions:true});
  assert.deepEqual(plain(passes.map(p=>p.pass)),[1,2,3,3,4]);
  assert.deepEqual(plain(batch.characterPasses({alternateCount:2,safeOutputTokens:2048}).map(p=>p.pass)),[1,2,3,3]);
  const merge=batch.mergeCharacterPass;
  const one=merge({},passes[0],{character:{name:'Sam',description:'Pilot'}});
  assert.throws(()=>merge(one,passes[1],{first_mes:'Hello',name:'Overwrite'}));
  const two=merge(one,passes[1],{first_mes:'Hello',mes_example:'Sample'});
  const three=merge(two,passes[2],{alternate_greetings:['A','B']});
  assert.throws(()=>merge(three,passes[2],{alternate_greetings:['A','B']}));
  assert.throws(()=>merge(three,passes[3],{alternate_greetings:[]}));
  const done=merge(merge(three,passes[3],{alternate_greetings:['C']}),passes[4],{system_prompt:'Book'});
  assert.equal(done.name,'Sam');assert.deepEqual(plain(done.alternate_greetings),['A','B','C']);
  assert.equal(two.alternate_greetings,undefined);
});

const outlineTask='world-blueprint:outline',entryTask='world-blueprint:entry',continueTask='world-blueprint:entry-continue';
const spec=comment=>({category:'Bay',comment,constant:false,keys:['bell'],position:'at_depth',depth:0,order:0,length:'standard',summary:'Tide'});
const entryInput={reference:{title:'Bay',directory:[spec('Harbor')]},current:{...spec('Harbor'),slot:1,stage:'draft'}};
test('D harmless slot and source echoes are reported and stripped, privileged fields always fail by row and name',async()=>{
  const {bp,model,answers,last,output,phrases}=fixture();
  const ctx={reference:{directory:[{source:'ai_write'}]},current:{offset:0,count:1}};
  const result={rows:[{...spec('Jetty'),slot:1,source:'ai_write',note:'extra'}]};
  answers.push(chat(result));
  assert.deepEqual(plain(await model.runTask(outlineTask,ctx)),{rows:[spec('Jetty')]});
  assert.deepEqual(Array.from(last().ignored).sort(),['note','slot','source']);
  assert.deepEqual(plain(bp.validate(outlineTask,{rows:[{...spec('A'),slot:1,source:'ai_write'}]})),{rows:[spec('A')]});
  for(const bad of [{slot:0},{slot:1.5},{slot:'1'},{source:'preset'},{source:'inherit'},{source:'verbatim'},
    ...['locked','presetId','sourceBookId','sourceEntryId','referenceId','content','profileId'].map(k=>({[k]:0}))]){
    const value=output.normalizeTask(outlineTask,{rows:[spec('a'),{...spec('b'),...bad}]}).result;
    assert.throws(()=>bp.validate(outlineTask,value),new RegExp('第 2 行.*'+Object.keys(bad)[0]));
  }
  for(const key of ['bp.unsupportedFields','bp.invalidFields','bp.tailAnchor','规划联合精修分组','续写蓝图条目','已保留本段正文，可继续续写。']){
    const texts=Object.values(phrases[key]);assert.equal(texts.length,6);
    for(const text of texts)assert.deepEqual(text.match(/\{\w+\}/g)?.sort(),texts[0].match(/\{\w+\}/g)?.sort());
  }
});
test('D JSON salvage keeps only closed rows and complete sentences or safe scalars, never corrupted syntax',()=>{
  const {app}=fixture(),{inspect}=app.TAJsonRecovery;
  const first=spec('Dock');
  const prefix=inspect(outlineTask,'\x60\x60\x60json\n{"rows":['+JSON.stringify(first)+',{"comment":"bad');
  assert.deepEqual(plain(prefix),{payload:{rows:[first]},closed:false,discarded:1,openFence:true});
  for(const [cut,expected] of [
    ['Hello! Incomplete\\','Hello!'],['风。还未完\\uD8','风。'],['第一段\\n\\n下一','第一段\n\n'],
    ['No end\\uD83C\\uDF0A\\uD8','No end🌊'],['你好\ud83d','你好'],['海\\ud83c\\udf0a\\ud83d','海🌊'],
    ['他说\\"好\\"。还','他说"好"。'],['一行\\n第二行\\','一行\n'],['没有标点\\','没有标点']]){
    assert.deepEqual(plain(inspect(entryTask,'{"content":"'+cut)),
      {payload:{content:expected},discarded:1,closed:false,openFence:false,partialString:true});
  }
  for(const raw of ['{"content":"Hi.\\q','{"content":"Hi.\\uXY','{"content":"x","content":"new',
    '{"content":"\\ud800x','{"content":"bad\nline','{"content":"bad\\udc00','{"locked":true,"content":"x']){
    assert.throws(()=>inspect(entryTask,raw),{name:'SyntaxError'});
  }
  for(const raw of ['{"rows":[null,','{"rows":[{"a":1,"a":2},','{"rows":[{"a":"\\q','{"rows":[{},]}','{"rows":[],"rows":['])
    assert.throws(()=>inspect(outlineTask,raw),{name:'SyntaxError'});
});

test('D outline halves before HTTP and keeps the fixed directory; a one-slot failure sends nothing and mutates nothing',async()=>{
  const {bp,model,lib}=fixture();
  const p=bp.project({rows:Array.from({length:12},(_,i)=>spec('Row '+i))});
  const inspections=[],sent=[],refs=[];
  let limit=3;
  model.inspectRequestBudget=(task,{current,reference})=>{
    assert.equal(task,outlineTask);inspections.push(current.count);refs.push(JSON.stringify(reference));
    return {fits:current.count<=limit,reason:'too large'};
  };
  model.runTask=async(_task,{current})=>{
    sent.push([current.offset,current.count]);
    return {rows:Array.from({length:current.count},(_,i)=>spec('New '+(i+current.offset)))};
  };
  await bp.outline(p,lib);
  assert.deepEqual(inspections.slice(0,3),[12,6,3]);assert.equal(new Set(refs).size,1);
  assert.ok(sent.every(([,n])=>n<=3));assert.equal(p.rows.at(-1).comment,'New 11');
  limit=0;sent.length=inspections.length=0;
  const before=plain(p);
  await assert.rejects(bp.outline(p,lib),/too large/);
  assert.deepEqual(inspections,[12,6,3,1]);assert.equal(sent.length,0);assert.deepEqual(plain(p),before);
});
test('D actual serialized input and reply reservation shrink pages and prior context within the selected window',async()=>{
  const {bp,lib,model,answers,requests,providers}=fixture({...config,contextWindow:7500,reasoningEffort:'none'});
  const project=bp.project({rows:Array.from({length:12},(_,i)=>spec('Row '+i))});
  const inspect=model.inspectRequestBudget;
  model.inspectRequestBudget=(task,input,options)=>{
    const check=inspect(task,input,options);
    if(check.fits)answers.push(chat({rows:Array.from({length:input.current.count},(_,i)=>spec('Row '+(input.current.offset+i)))}));
    return check;
  };
  await bp.outline(project,lib);
  assert.ok(requests.length>1);
  for(const body of requests)assert.equal(providers.checkRequestBudget({task:outlineTask,protocol:'chat',body,
    capabilities:{context:7500},reasoningEffort:'none'}).fits,true);
  model.inspectRequestBudget=inspect;
  requests.length=0;
  project.rows.slice(0,11).forEach(r=>Object.assign(r,{state:'done',content:'Prior '.repeat(1000)}));
  answers.push(chat({content:'The port.'}));
  await bp.queue(project,()=>lib).run();
  assert.equal(project.rows.at(-1).content,'The port.',project.rows.at(-1).error);
  const body=requests[0];
  assert.ok(body.max_completion_tokens>=4096 && body.max_completion_tokens<8192);
  assert.equal(providers.checkRequestBudget({task:entryTask,protocol:'chat',body,capabilities:{context:7500}}).fits,true);
});
test('D two truncated directory responses resume at remaining offsets, never re-send saved rows or inject assistant fragments',async()=>{
  const {model,answers,requests,last,output}=fixture();
  const ctx={current:{stage:'outline',offset:2,count:3},reference:{directory:Array.from({length:5},(_,i)=>spec('Slot '+i))}};
  const cut=label=>chat('{"rows":['+JSON.stringify(spec(label))+',{"comment":"unclosed','length',2048);
  answers.push(cut('First saved'));
  await assert.rejects(model.runTask(outlineTask,ctx),{code:'incomplete-output'});
  const first=last(),before=first.output;
  assert.equal(output.salvage(first).count,1);
  answers.push(cut('Second saved'));
  await assert.rejects(model.continueOutput(first),{code:'incomplete-output'});
  const second=last();assert.equal(output.salvage(second).count,2);
  answers.push(chat({rows:[spec('Last')]}));
  const {result}=await model.continueOutput(second);
  assert.deepEqual(plain(result.rows.map(r=>r.comment)),['First saved','Second saved','Last']);
  assert.equal(first.output,before);
  for(const [i,body] of requests.entries()){
    assert.deepEqual(body.messages.map(m=>m.role),['system','user']);
    const input=JSON.parse(body.messages[1].content);
    assert.equal(input.current.offset,2+i);assert.equal(input.current.count,3-i);
    assert.deepEqual(input.completedSlots ?? [],[3,4].slice(0,i));
    assert.doesNotMatch(JSON.stringify(body),/First saved|Second saved|unclosed/);
  }
  await assert.rejects(model.continueOutput(first));
});
test('D entry continuation sends only 800 trailing code points, deduplicates long or closed seams and preserves retryable progress',async()=>{
  const {model,answers,requests,last,output,bp}=fixture();
  const partial='private beginning '+'文🌊'.repeat(500)+'风吹过。';
  const ctx={...entryInput,priorEntries:[{content:'prior draft'}]};
  answers.push(chat('{"content":"'+partial+'残句\\uD8','length',4096));
  await assert.rejects(model.runTask(entryTask,ctx),{code:'incomplete-output'});
  const first=last();assert.equal(first.recovery.partialContent,partial);
  const before=first.output;
  answers.push(chat({continuation:'风吹过。钟响了。',done:false}));
  await assert.rejects(model.continueOutput(first,{mode:'fragment'}),{code:'incomplete-output'});
  const second=last();assert.equal(second.task,continueTask);
  assert.equal(output.salvage(second).partialContent,partial+'钟响了。');
  const sent=requests[1].messages;
  assert.deepEqual(sent.map(m=>m.role),['system','user']);assert.match(sent[0].content,/entry-continue/);
  assert.doesNotMatch(JSON.stringify(sent),/private beginning|prior draft|残句/);
  assert.equal(JSON.parse(sent[1].content).tailAnchor,Array.from(partial).slice(-800).join(''));
  answers.push(chat('{"continuation":"钟响了。船已到岸。坏尾\\','length',3072));
  await assert.rejects(model.continueOutput(second),{code:'incomplete-output'});
  const third=last(),saved=plain(third.recovery);
  assert.equal(saved.partialContent,partial+'钟响了。船已到岸。');
  answers.push(chat({continuation:'Harbor',done:'false'}));
  await assert.rejects(model.continueOutput(third));
  assert.deepEqual(plain(third.recovery),saved);
  answers.push(chat({continuation:'船已到岸。天亮了。',done:true}));
  const {result}=await model.continueOutput(third);
  assert.equal(result.content,partial+'钟响了。船已到岸。天亮了。');
  assert.equal(first.output,before);assert.equal(first.recovery.partialContent,partial);
  assert.equal(bp.mergeContinuation('Truncated Harbor Road',{continuation:'Harbor Road in rain.',done:true}).content,'Truncated Harbor Road in rain.');
  assert.equal(bp.mergeContinuation('Go!',{continuation:'! Again',done:true}).content,'Go!! Again');
  for(const bad of [{continuation:'x'},{continuation:'x',done:'true'},{continuation:'x',done:true,content:'evil'},
    {continuation:'',done:false},{continuation:'\ud800',done:true}])assert.throws(()=>bp.validate(continueTask,bad));
});

test('D the queue checkpoints partial text separately, keeps it on failure and resumes explicitly after log rotation',async()=>{
  const {bp,lib,model,answers,requests}=fixture();
  const first=bp.project({rows:[{id:0,...spec('Harbor')}]});
  answers.push(chat('{"content":"One sentence. Lost','length',8192));
  await bp.queue(first,()=>lib,()=>bp.save(first)).run();
  const project=bp.load(),row=project.rows[0],queue=bp.queue(project,()=>lib,()=>bp.save(project));
  assert.equal(row.state,'error');assert.equal(row.content,'');
  assert.equal(row.pendingText.partialContent,'One sentence.');
  await queue.run();assert.equal(requests.length,1);
  const prior=plain(row.pendingText);
  answers.push(chat({continuation:'Lost',done:'no'}));
  await queue.continueEntry('0');
  assert.deepEqual(plain(bp.load().rows[0].pendingText),prior);
  answers.push(chat({continuation:' Another.',done:false}));
  await queue.continueEntry(0);
  assert.equal(row.pendingText.partialContent,'One sentence. Another.');
  assert.equal(row.content,'');
  model.clearHistory();
  answers.push(chat({continuation:' Last.',done:true}));
  await queue.continueEntry('0');
  assert.equal(row.content,'One sentence. Another. Last.');
  assert.equal(row.state,'done');assert.equal(row.pendingText,undefined);
  await assert.rejects(queue.continueEntry(0));assert.equal(requests.length,4);
});
test('D a truncated polish never replaces the draft, and a manual or locked version cannot be resumed over',async()=>{
  const {bp,lib,answers,requests}=fixture();
  const p=bp.project({relayEnabled:true,rows:[{id:0,...spec('Harbor')}]});
  const queue=bp.queue(p,()=>lib);
  answers.push(chat({content:'Finished draft.'}),chat('{"content":"Polish. Tail','length',8192));
  await queue.run();
  const r=p.rows[0];
  assert.equal(r.content,'Finished draft.');assert.equal(r.pendingText.stage,'polish');
  r.locked=true;await assert.rejects(queue.continueEntry('0'));r.locked=false;
  assert.equal(requests.length,2);
  answers.push(chat({continuation:' Complete.',done:true}));
  await queue.continueEntry('0');
  assert.equal(r.content,'Polish. Complete.');assert.equal(r.draft,'Finished draft.');assert.equal(r.version,'polished');
  answers.push(chat('{"content":"New draft. End','length',8192));
  await queue.rewrite(0);assert.equal(r.pendingText.stage,'draft');assert.equal(r.content,'Polish. Complete.');
  bp.edit(r,'My manual edit.');
  await assert.rejects(queue.continueEntry(0));assert.equal(r.content,'My manual edit.');
  assert.equal(requests.length,4);
});

test('Release R1 only added independent works require binding checks, including both zero ID types',()=>{
  const {ai}=fixture();
  const add=(kind,id)=>({kind:'add',path:[kind],value:{id}});
  assert.deepEqual(plain(ai.addedWorks({operations:[add('characters',0),add('worldBooks','0'),add('groups',1),
    {kind:'add-entry',path:['worldBooks',0,'entries'],value:{id:'e'}},{kind:'set',path:['characters',0]}]})),
    [{kind:'characters',id:0},{kind:'worldBooks',id:'0'}]);
});

test('Release R1 portable checkpoints validate draft identity, bounds and content and detach with the shelf',()=>{
  const {app,lib}=fixture(),sessions=app.TACreationSessions;
  const plan=sample(app,lib).plans.find(p=>p.task==='create:world');
  const progress={batchId:'0',planId:plan.id,step:1,cursor:1,target:6,rows:['Port'],status:'paused',
    size:4,cut:true,settings:{count:6,length:'short',key:'private'},rawReply:'not portable'};
  plan.adaptive=progress;
  const session=sessions.create({title:'Recovery',drafts:{creationBatchId:0,plans:[plan],
    adaptive:{world:{progress,fromId:'temporary'},character:{fromId:0}}}});
  const packet={...empty(),drafts:[{time:1,plan}],creationSessions:[session]};
  const input=structuredClone(packet);
  const saved=app.TAWorkBackup.normalize(input),draft=saved.drafts[0].plan.adaptive,row=saved.creationSessions[0];
  assert.equal(draft.planId,plan.id);assert.equal(draft.cursor,1);
  assert.doesNotMatch(JSON.stringify(saved),/rawReply|private|fromId/);
  assert.deepEqual(plain(row.drafts.adaptive.world.progress),plain(draft));
  for(const patch of [{batchId:1},{planId:'other'},{cursor:-1},{cursor:2},{target:61},{rows:['A','a']},
    {rows:['data:image/png;base64,AA']},{size:5},{status:'completed'},{step:-1}]){
    const bad=structuredClone(packet);Object.assign(bad.drafts[0].plan.adaptive,patch);
    assert.throws(()=>app.TAWorkBackup.normalize(bad),JSON.stringify(patch));
  }
  sessions.detach(session,'new-library',false);
  assert.deepEqual(plain(session.drafts.adaptive),{world:{},character:{}});
  assert.equal(session.drafts.creationBatchId,undefined);
});

for(const asNew of [true,false])test('Release R2 '+(asNew?'conflict fork':'shared batch separation')+' remaps both cursors before either snapshot',async()=>{
  for(const status of ['paused','failed','completed','outline']){
    const {app,lib}=fixture(),api=app.TACreationSessions,outlineOnly=status==='outline';
    const kind=status==='failed'?'character':'world',done=status==='completed';
    const plan=sample(app,lib).plans.find(p=>p.task==='create:'+kind);
    const progress={batchId:'0',step:outlineOnly?0:1,cursor:outlineOnly?0:done?6:1,target:6,
      rows:kind==='world'?Array.from({length:6},(_,i)=>'Port '+i):[],status:outlineOnly?'paused':status,done,
      settings:kind==='world'?{count:6,length:'short'}:{alternateCount:0,includeInstructions:true}};
    if(!outlineOnly){
      progress.planId=plan.id;
      plan.adaptive={...progress,status:done?'completed':'paused'};
    }
    const original=api.create({kind,id:0}),meta={...original,stamp:original.updatedAt,conflict:asNew};
    const s={project:meta,creationBatchId:0,plans:outlineOnly?[]:[plan],
      adaptive:{[kind]:{enabled:true,progress,fromId:0},[kind==='world'?'character':'world']:{progress:{batchId:1},fromId:1}}};
    const before=structuredClone({plan,adaptive:s.adaptive}),old=s.adaptive;
    let saved,drafts=[];
    app.TALibraryDB.database=()=>({});
    api.get=async()=>original;
    api.save=async row=>saved=structuredClone(row);
    app.TAUI.commitLibrary=async(_lib,_ops,_replace,changes,{session})=>{
      drafts=changes.map(c=>structuredClone(c.row));saved=structuredClone(session.row);
    };
    const snapshot=({creationBatchId,adaptive},project)=>({...project,drafts:{creationBatchId,adaptive,plans:[]}});
    assert.equal(await app.TACreationSessionsPanel.separate({state:s},s,meta,snapshot,asNew),true);
    assert.equal(saved.id!==original.id,asNew);
    assert.deepEqual(structuredClone({plan,adaptive:old}),before);
    assert.notEqual(s.adaptive,old);
    const next=saved.drafts.adaptive[kind].progress;
    assert.notEqual(saved.drafts.creationBatchId,0);assert.equal(next.batchId,saved.drafts.creationBatchId);
    assert.equal(next.cursor,progress.cursor);assert.equal(next.status,progress.status);
    assert.deepEqual(plain(s.adaptive),plain(saved.drafts.adaptive));
    assert.deepEqual(plain(s.adaptive[kind==='world'?'character':'world']),{});
    assert.equal(Object.hasOwn(s.adaptive[kind],'fromId'),false);
    if(outlineOnly){assert.equal(next.planId,undefined);assert.equal(drafts.length,0);}
    else{
      const copy=drafts[0].plan;
      assert.notEqual(copy.id,plan.id);assert.equal(copy.id,next.planId);
      assert.equal(copy.batchId,next.batchId);assert.equal(copy.adaptive.batchId,next.batchId);
      assert.equal(copy.adaptive.planId,copy.id);
    }
    for(const include of [true,false]){
      const packet=app.TAWorkBackup.normalize({...empty(),drafts,...include?{creationSessions:[saved]}:{}});
      assert.equal(packet.drafts.length,drafts.length);
    }
  }
});

const page=(start,count)=>Array.from({length:count},(_,i)=>spec('Saved '+(start+i)));
test('Release R2 confirming close waits for the aborted outline and the resulting checkpoint write',async()=>{
  const {app,bp,model}=fixture(largeProfile);
  const create=tag=>Object.assign(element(),{tag,focus(){},insertBefore(el){this.children.unshift(el);},
    querySelector(name){return this.find(el=>el.tag===name);}});
  app.document={createElement:create,querySelector:()=>null};
  app.TAProfilePicker={create};
  app.TAWorkRelations={duplicateNames:()=>new Set()};
  app.TAUI.renderStage=()=>{};
  const entered=Promise.withResolvers(),write=Promise.withResolvers(),offsets=[];
  model.runTask=async(_task,input,{signal})=>{
    offsets.push(input.current.offset);
    if(!input.current.offset)return {rows:page(0,12)};
    entered.resolve();
    await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}));
    signal.throwIfAborted();
  };
  let saved,closed=false;
  const panel=app.TAWorldBlueprintPanel.open({blueprint:bp.project({rows:page(20,17)}),
    onBlueprint:p=>{saved=p;return write.promise;}});
  panel.remove=()=>{closed=true;};
  const press=key=>panel.find(el=>el.dataset.bp===key).onclick();
  press('restore');
  const pending=press('outline');
  await entered.promise;
  const closing=press('close');press('confirm');
  await pending;
  assert.deepEqual(offsets,[0,12]);assert.equal(closed,false);
  assert.equal(saved.outlinePending.offset,12);assert.equal(saved.rows[0].comment,'Saved 20');
  write.resolve(true);await closing;
  assert.equal(closed,true);
});
const cutPage=(start,count)=>chat('{"rows":['+page(start,count).map(r=>JSON.stringify(r)).join(',')+
  ',{"comment":"unclosed','length',3600);
for(const cold of [false,true])test('Release R1 outline resumes only the missing rows '+(cold?'after reload':'from live history'),async()=>{
  let f=fixture(largeProfile);
  let p=f.bp.project({rows:page(10,5).map((r,id)=>({...r,id}))});
  const before=plain(p.rows);
  f.answers.push(cutPage(0,2));
  await assert.rejects(f.bp.outline(p,f.lib),{code:'incomplete-output'});
  assert.deepEqual(plain(p.rows),before);assert.deepEqual(plain(p.outlinePending.rows),page(0,2));
  assert.equal(p.outlinePending.total,5);assert.equal(p.outlinePending.offset,2);
  f.bp.save(p);
  if(cold){
    const raw=f.storage.get(f.bp.key);f=fixture(largeProfile);
    const bad=JSON.parse(raw);bad.project.outlinePending.offset=1;
    f.storage.set(f.bp.key,JSON.stringify(bad));assert.throws(()=>f.bp.load());
    f.storage.set(f.bp.key,raw);p=f.bp.load();assert.equal(f.requests.length,0);
  }
  const resume=project=>f.bp.outline(project,f.lib,undefined,{resume:true});
  for(const change of [r=>r.rows[0].locked=true,r=>r.rows[3].comment+='!',r=>r.bookId=0,r=>r.rows.reverse()]){
    const edited=structuredClone(p);change(edited);
    await assert.rejects(resume(edited));
  }
  assert.equal(f.requests.length,cold?0:1);assert.ok(f.bp.outlineCurrent(p,f.lib));
  f.answers.push(chat({rows:page(2,3)}));await resume(p);
  const input=JSON.parse(f.requests.at(-1).messages.at(-1).content);
  assert.equal(input.current.offset,2);assert.equal(input.current.count,3);
  if(!cold)assert.deepEqual(input.completedSlots,[1,2]);
  assert.deepEqual(plain(p.rows.map(r=>r.comment)),page(0,5).map(r=>r.comment));
  assert.equal(p.outlinePending,undefined);f.bp.save(p);assert.equal(f.bp.load().outlinePending,undefined);
});
test('Release R1 a later preflight failure keeps finished pages, and an in-flight target replacement rejects the result',async()=>{
  const {app,lib,bp,model,requests,answers}=fixture(largeProfile);
  lib.characters=[{id:0,name:'Pilot',description:'Original'}];
  const p=bp.project({rows:page(20,13),cardId:'0'}),before=plain(p.rows);
  const inspect=model.inspectRequestBudget;
  model.inspectRequestBudget=(task,input,options)=>input.current.offset?{fits:false,reason:'No room'}:inspect(task,input,options);
  answers.push(chat({rows:page(0,12)}));
  await assert.rejects(bp.outline(p,lib),{code:'blueprint-budget'});
  assert.deepEqual(plain(p.rows),before);assert.equal(p.outlinePending.offset,12);
  model.inspectRequestBudget=inspect;
  answers.push(chat({rows:page(12,1)}));
  const job=bp.outline(p,lib,undefined,{resume:true});
  app.TAUI.state.lib={...lib,characters:[{...lib.characters[0],description:'Revised elsewhere'}]};
  await assert.rejects(job,/变化/);
  assert.deepEqual(plain(p.rows),before);assert.equal(requests.length,2);
  assert.equal(bp.outlineCurrent(p,app.TAUI.state.lib),false);
});
test('Release R1 a second-page continuation can be cut again without replay or duplicate application',async()=>{
  const f=fixture(largeProfile),p=f.bp.project({rows:page(20,17)}),before=plain(p.rows);
  f.answers.push(chat({rows:page(0,12)}),cutPage(12,2),cutPage(14,1),chat({rows:page(15,2)}));
  const run=resume=>f.bp.outline(p,f.lib,undefined,{resume});
  for(const offset of [14,15]){
    await assert.rejects(run(offset===15),{code:'incomplete-output'});
    assert.deepEqual(plain(p.rows),before);assert.deepEqual(plain(p.outlinePending.rows),page(0,offset));
    f.bp.save(p);
  }
  await run(true);
  assert.deepEqual(f.requests.map(w=>JSON.parse(w.messages.at(-1).content).current.offset),[0,12,14,15]);
  assert.deepEqual(plain(p.rows.map(r=>r.comment)),page(0,17).map(r=>r.comment));
  assert.equal(p.outlinePending,undefined);
});

const largeProfile={...config,contextWindow:128000,maxOutputTokens:65536,reasoningEffort:'medium'};
const deepseek={...largeProfile,baseUrl:'https://api.deepseek.com/v1',providerId:'deepseek',model:'deepseek-flash'};
test('Release R5 explicit and inferred DeepSeek Chat use only max_tokens for ordinary and task-specific caps',async()=>{
  const tasks=[
    ['create:world',{brief:'Harbor'},65536],['pair-review',reviewFixture().ctx,65536],
    [outlineTask,{reference:{directory:[spec('Pier')]},current:{offset:0,count:1}},1152],
    [entryTask,entryInput,8192],['first-card:draft',{idea:'Harbor'},6144],['preset:adapt',{preset:{}},16384],
  ];
  for(const providerId of ['deepseek',undefined])for(const [task,input,cap] of tasks){
    const {model,answers,requests,providers}=fixture({...deepseek,providerId});
    assert.equal(model.load().providerId,'deepseek');
    assert.equal(model.inspectRequestBudget(task,input).outputCap,cap,task);
    answers.push(chat('{"partial":"cut','length',cap));
    await assert.rejects(model.runTask(task,input),{code:'incomplete-output'});
    assert.equal(requests.length,1);
    const [body]=requests;
    assert.equal(body.max_tokens,cap,task);
    assert.ok(!Object.hasOwn(body,'max_completion_tokens'),task);
    assert.equal(providers.checkRequestBudget({body,task,protocol:'chat'}).outputCap,cap);
    assert.equal(model.observedOutputLimit(),cap===deepseek.maxOutputTokens?cap:0,task);
  }
});
test('Release R5 DeepSeek measures early stops and removes only an explicitly rejected max_tokens on retry',async()=>{
  const {model,answers,requests,app}=fixture(deepseek);
  answers.push(chat('{"content":"Cut','length',450));
  await assert.rejects(model.runTask(entryTask,entryInput),{code:'incomplete-output'});
  assert.equal(requests[0].max_tokens,8192);
  assert.equal(model.observedOutputLimit(),450);
  assert.equal(model.outputBudget('pair-review').safeOutputTokens,225);
  const fetch=app.fetch;
  app.fetch=async(_url,{body})=>{
    requests.push(JSON.parse(body));app.fetch=fetch;
    return Response.json({error:{message:'unsupported max_tokens'}},{status:400});
  };
  answers.push(chat({content:'High tide.'}));
  assert.equal((await model.runTask(entryTask,entryInput)).content,'High tide.');
  assert.equal(requests.length,3);
  const {max_tokens,...rest}=requests[1];
  assert.equal(max_tokens,8192);
  assert.ok(!Object.hasOwn(rest,'max_completion_tokens'));
  assert.deepEqual(requests[2],rest);
});
test('Release R5 other Chat providers and DeepSeek Responses keep their own output fields',async()=>{
  for(const [providerId,protocol,field] of [['openai','chat','max_completion_tokens'],['custom','chat','max_completion_tokens'],
    ['deepseek','responses','max_output_tokens']]){
    const {model,answers,requests}=fixture({...largeProfile,providerId,protocol,maxOutputTokens:1024});
    const output=JSON.stringify({content:'High tide.'});
    answers.push(protocol==='responses'?{status:'completed',output_text:output}:chat(output));
    await model.runTask(entryTask,entryInput);
    assert.equal(requests.length,1);
    assert.deepEqual(Object.keys(requests[0]).filter(key=>key.startsWith('max_')),[field]);
    assert.equal(requests[0][field],1024);
  }
});
test('Release R5 catalog effort levels are filtered and yield to established model metadata',()=>{
  const {providers}=fixture(deepseek),effort={supported_levels:['low','high','max','bogus'],default_level:'high'};
  const parse=extra=>plain(providers.catalogPage({data:[{id:deepseek.model,effort,...extra}]},deepseek).rows[0]);
  assert.deepEqual(parse({}),{id:deepseek.model,context:0,efforts:['low','high','max'],recommended:'high'});
  assert.equal(parse({effort:{...effort,default_level:'bogus'}}).recommended,'');
  const reasoning={supported_efforts:['low'],default_effort:'low'};
  assert.deepEqual(parse({reasoning}).efforts,['low']);
  assert.equal(parse({reasoning}).recommended,'low');
  const direct=parse({reasoning,supported_reasoning_efforts:['medium'],recommended_reasoning_effort:'medium'});
  assert.deepEqual(direct.efforts,['medium']);assert.equal(direct.recommended,'medium');
});
test('16A R1-1 local completion caps cannot lower a profile or block its next outline',async()=>{
  const {model,answers,requests,lib,bp,storage}=fixture(largeProfile);
  const short={...entryInput,current:{...entryInput.current,length:'short'}};
  for(const [task,input,cap,usage] of [
    ['first-card:brief',{idea:'Ferry'},2048,2048],[entryTask,short,4096,4096],
    [entryTask,short,4096,Math.floor(4096*.9)],[entryTask,entryInput,8192,undefined],
  ]){
    answers.push(chat('{"content":"Cut','length',usage));
    await assert.rejects(model.runTask(task,input),{code:'incomplete-output'});
    assert.equal(requests.at(-1).max_completion_tokens,cap);
    assert.equal(model.observedOutputLimit(),0);
    assert.equal(model.outputBudget('pair-review').source,'manual');
    assert.equal(model.outputBudget('pair-review').effectiveMaxOutput,65536);
  }
  const p=bp.project({rows:[spec('One')]});
  answers.push(chat({rows:[spec('New')]}));
  await bp.outline(p,lib);
  assert.equal(p.rows[0].comment,'New');
  assert.equal(storage.get('nijan-model'),JSON.stringify(largeProfile));
});
test('16A R1-1 distinguish local caps from catalog, default and Claude long-task ceilings',async()=>{
  const catalog={active:'main',profiles:[{id:'main',name:'Main',config,models:[{id:config.model,maxTokens:65536}]}]};
  for(const [profile,source] of [[catalog,'model'],[config,'conservative']]){
    const {model,answers}=fixture(profile);
    answers.push(chat('{"content":"Cut','length',8192));
    await assert.rejects(model.runTask(entryTask,entryInput),{code:'incomplete-output'});
    assert.equal(model.observedOutputLimit(),0);
    assert.equal(model.outputBudget('pair-review').source,source);
  }
  const {model,requests,answers}=fixture({...largeProfile,protocol:'anthropic',maxOutputTokens:100000});
  answers.push({content:[{type:'text',text:'{"character":{"name":"Cut'}],stop_reason:'max_tokens',usage:{output_tokens:65536}});
  await assert.rejects(model.runTask('create:character',{brief:'Harbor'}),{code:'incomplete-output'});
  assert.equal(requests[0].max_tokens,65536);
  assert.equal(model.observedOutputLimit(),65536);
  assert.equal(model.outputBudget('pair-review').source,'observed');
});
test('16A R1-1 a full-cap stream without usage counts both visible output and reasoning',async()=>{
  const {app,model,providers,requests}=fixture(largeProfile);
  const content='{"character":{"name":"雾港',reasoning_content='思考'.repeat(5000);
  app.fetch=async(_url,{body})=>{
    requests.push(JSON.parse(body));
    const frames=[{choices:[{delta:{reasoning_content}}]},{choices:[{delta:{content},finish_reason:'length'}]}];
    return new Response(frames.map(f=>'data: '+JSON.stringify(f)+'\n\n').join('')+'data: [DONE]\n\n',
      {headers:{'Content-Type':'text/event-stream'}});
  };
  await assert.rejects(model.runTask('create:character',{brief:'Harbor'}),{code:'incomplete-output'});
  assert.equal(requests[0].max_completion_tokens,65536);
  assert.equal(model.observedOutputLimit(),providers.estimatePayload(content+'\n'+reasoning_content));
});
test('16A R1-1 use the last wire cap after a compatibility retry, and keep genuine early stops',async()=>{
  const {app,model,answers,requests}=fixture(largeProfile);
  answers.push(chat('{"content":"Cut','length',4096));
  await assert.rejects(model.runTask(entryTask,entryInput,{blueprintOutputLimit:6500}),{code:'incomplete-output'});
  assert.equal(requests[0].max_completion_tokens,6500);
  assert.equal(model.observedOutputLimit(),4096);
  answers.push(chat('{"content":"Cut','length',8192));
  await assert.rejects(model.runTask(entryTask,entryInput),{code:'incomplete-output'});
  assert.equal(model.observedOutputLimit(),4096,'a later local stop must not displace the measured gateway cap');
  const fetch=app.fetch;
  app.fetch=async(_url,{body})=>{
    requests.push(JSON.parse(body));app.fetch=fetch;
    return Response.json({error:{message:'unsupported max_completion_tokens'}},{status:400});
  };
  answers.push(chat('{"content":"Cut','length',8192));
  await assert.rejects(model.runTask(entryTask,entryInput),{code:'incomplete-output'});
  assert.equal(requests.at(-2).max_completion_tokens,8192);
  assert.equal(Object.hasOwn(requests.at(-1),'max_completion_tokens'),false);
  assert.equal(model.observedOutputLimit(),8192);
});
test('16A R1-2 outline compares total completion and text budgets separately, down to one slot',async()=>{
  for(const [cap,count,perPage] of [[2048,1,1],[2048,12,1],[3072,2,2],[1024,1,1]]){
    const {bp,lib,requests,answers}=fixture({...largeProfile,maxOutputTokens:cap});
    const rows=Array.from({length:count},(_,i)=>spec('Old '+i)),p=bp.project({rows});
    const updated=rows.map((_,i)=>spec('New '+i));
    for(let offset=0;offset<count;offset+=perPage)answers.push(chat({rows:updated.slice(offset,offset+perPage)}));
    await bp.outline(p,lib);
    assert.equal(requests.length,count/perPage);
    for(const [i,req] of requests.entries()){
      const {current}=JSON.parse(req.messages[1].content);
      assert.deepEqual([current.offset,current.count],[i*perPage,perPage]);
      assert.equal(req.max_completion_tokens,Math.min(cap,512+640*perPage));
    }
    assert.deepEqual(plain(p.rows.map(r=>r.comment)),updated.map(r=>r.comment));
  }
  const {bp,lib,requests}=fixture({...largeProfile,maxOutputTokens:2048,contextWindow:2048});
  const p=bp.project({overview:'海'.repeat(2000),rows:[spec('Kept')]}),before=plain(p);
  await assert.rejects(bp.outline(p,lib),{code:'blueprint-budget'});
  assert.equal(requests.length,0);assert.deepEqual(plain(p),before);
});
test('16A R1-2 a measured ceiling below the one-slot minimum blocks even a roomy outline',async()=>{
  const {bp,lib,model,answers,requests}=fixture(largeProfile);
  answers.push(chat('{"content":"Cut','length',1023));
  await assert.rejects(model.runTask(entryTask,entryInput),{code:'incomplete-output'});
  assert.equal(model.observedOutputLimit(),1023);
  const p=bp.project({rows:[spec('Kept')]}),before=plain(p);
  await assert.rejects(bp.outline(p,lib),{code:'blueprint-budget'});
  assert.equal(requests.length,1);assert.deepEqual(plain(p),before);
});
test('16A R1-3 resumed polish carries the masked full draft across repeated cuts and history eviction',async()=>{
  const {app,bp,lib,requests,answers,model,last}=fixture(largeProfile);
  const secret='PINNED LOCAL ONLY',draft='FIRST_HALF. '+secret+' SECOND_HALF.';
  const doc={...app.TAWritingReferences.fromText('Pinned',secret),id:0,edition:'test'};
  const p=bp.project({relayEnabled:true,materials:[bp.selectDocument(doc,'verbatim')],rows:[{...spec('Pier'),id:0}]});
  const q=bp.queue(p,()=>lib,()=>bp.save(p));
  answers.push(chat({content:draft}),chat('{"content":"Polished. Cut','length',8192));
  await q.run();
  const masked='FIRST_HALF. [[QV_PIN:1]] SECOND_HALF.';
  assert.equal(last().recovery.context.current.draft,masked);
  assert.equal(p.rows[0].draft,draft);
  answers.push(chat({continuation:' More.',done:false}));
  await q.continueEntry('0');
  assert.equal(p.rows[0].pendingText.partialContent,'Polished. More.');
  assert.equal(last().recovery.context.current.draft,masked);
  model.clearHistory();
  const restored=bp.load();
  answers.push(chat({continuation:' End.',done:true}));
  await bp.queue(restored,()=>lib).continueEntry(0);
  assert.equal(restored.rows[0].content,'Polished. More. End.');
  assert.equal(restored.rows[0].draft,draft);
  assert.equal(requests.length,4);
  for(const [i,anchor] of ['Polished.','Polished. More.'].entries()){
    const {messages}=requests[i+2],sent=JSON.parse(messages[1].content);
    assert.equal(sent.current.stage,'polish');assert.equal(sent.current.draft,masked);
    assert.equal(sent.tailAnchor,anchor);assert.doesNotMatch(messages[1].content,/PINNED LOCAL ONLY/);
    assert.match(messages[0].content,/current\.draft/);
  }
  assert.equal(bp.continuationInput({current:{stage:'draft',draft:'unused'}},'Tail.').current.draft,undefined);
});
test('16A R1-4 pausing the last enabled in-flight batch publishes completion without another resume',async()=>{
  const f=reviewFixture(),{batch,ctx}=f,states=[];
  const {groups}=batch.planPairBatches(ctx,plan(group('Last',['description']),group('Skipped',['scenario'])),4096);
  let finish;
  const runner=batch.createPairBatchRunner({manuscripts:ctx,groups,onChange:s=>states.push(s),
    runBatch:input=>new Promise(resolve=>{finish=()=>resolve(draftBatch(f,input));})});
  runner.toggleGroup(groups[1].id,false);
  const job=runner.confirmAndStart();await Promise.resolve();
  assert.equal(runner.groups[0].status,'running');
  runner.pause();assert.equal(runner.status,'paused');
  finish();await job;
  assert.equal(runner.status,'completed');assert.equal(states.at(-1).status,'completed');
  assert.equal(states.filter(s=>s.status==='completed').length,1);
  assert.equal(states.at(-1).reviewed.operations.length,1);assert.equal(runner.groups[1].status,'pending');
});
test('16A R1-5 a standalone world binding prevents first-card bundle undo even when the character is unbound',async()=>{
  const {app,host,click,notice}=await wizard(true);
  const checked=[];let undos=0;
  host.undo=async()=>{undos++;};
  app.TALibraryDB.workBinding=async(kind,id)=>{
    checked.push([kind,id]);
    return kind==='worldBooks'?{target:'worldSync'}:null;
  };
  await click('undo');
  assert.equal(undos,0);assert.match(notice().textContent,/后续引用/);
  assert.ok(checked.some(([kind,id])=>kind==='worldBooks' && app.TAStore.sameId(id,host.lib().worldBooks[0].id)));
  app.TALibraryDB.workBinding=async()=>null;
  await click('undo');assert.equal(undos,1);
});

test('C literal quote locks survive editing the same field and selected-entry batches never read siblings',()=>{
  const {lib,pair,ai,batch,ctx,card,book}=reviewFixture();
  const locked={...ctx,lockedQuotes:[{slot:'description',text:'West gate.'},{slot:'entries[0].content',text:'High tide.'}]};
  const patch=(find,replace)=>({patches:[{find,replace}]});
  assert.throws(()=>ai.validate('pair-review',report({...address(),...patch('West','North')}),locked),/pair.invalidValue/);
  assert.throws(()=>ai.validate('pair-review',report({target:'entry',id:'0',field:'content',...patch('High','Low')}),locked),/pair.invalidValue/);
  assert.match(ai.proposal(lib,'pair-review',report({...address(),...patch('East','North')}),locked).operations[0].after,/West gate/);
  const selected={...ctx,...pair.manuscripts(card,book,[0])};
  assert.throws(()=>batch.planPairBatches(selected,plan(group('Outside',[],[1])),4096),/pair.outside/);
  const result=ai.proposal(lib,'pair-review',report({target:'entry',id:'0',field:'content',...patch('High','Low')}),
    {...selected,writeScope:{cardFields:[],entryIds:['0'],allowAddEntries:false}});
  assert.deepEqual(plain(result.pair.entryIds),[0]);assert.equal(result.operations.length,1);
});
test('C a restored stop cannot bypass confirmation, and a malformed retry result never replaces the prior preview',async()=>{
  const f=reviewFixture(),{ctx,batch}=f;
  const {groups}=batch.planPairBatches(ctx,plan(group('A',['description']),group('B',[],[0])),4096);
  let calls=0;
  const create=()=>batch.createPairBatchRunner({manuscripts:ctx,groups,runBatch:async input=>{
    const fresh=draftBatch(f,input);if(++calls===2)delete fresh.result.summary;return fresh;
  }});
  const stopped=create();stopped.stop();
  const restored=create();restored.restore(stopped.serialize());
  assert.throws(()=>restored.resume());assert.equal(calls,0);
  const active=create();await active.confirmAndStart();
  assert.equal(active.status,'failed');assert.equal(active.reviewed.operations.length,1);
  const first=active.reviewed.operations[0];
  await active.retryGroup(groups[1].id);
  assert.equal(active.status,'completed');assert.equal(active.reviewed.operations.length,2);
  assert.deepEqual(active.reviewed.operations[0],first);
  const passes=batch.characterPasses({alternateCount:3,includeInstructions:true});
  assert.throws(()=>batch.mergeCharacterPass({name:'Sam',first_mes:'Opening'},passes.at(-1),{system_prompt:'Skip remaining greetings'}));
});
test('D continuation in a small window reserves a smaller reply and returns the completed entry',async()=>{
  const {bp,model,requests,answers,lib}=fixture({...config,contextWindow:7500,reasoningEffort:'none'});
  const p=bp.project({rows:[{id:0,...spec('Jetty')}]}),q=bp.queue(p,()=>lib);
  answers.push(chat('{"content":"A fog bank. Vanish','length',4096));
  await q.run();
  assert.equal(p.rows[0].pendingText.partialContent,'A fog bank.');
  assert.ok(model.outputBudget(entryTask).safeOutputTokens<4096);
  answers.push(chat({continuation:' Bells.',done:true}));
  await q.continueEntry(0);
  assert.equal(p.rows[0].content,'A fog bank. Bells.',p.rows[0].error);
  assert.equal(requests.length,2);
  for(const req of requests)assert.ok(req.max_completion_tokens<7500);
});

test('B/D Claude and Gemini keep the same static references across planning and continuation, never cache the tail',async()=>{
  for(const protocol of ['anthropic','gemini']){
    const {model,requests,answers,app}=fixture({...config,protocol,maxOutputTokens:100000,contextWindow:128000,reasoningEffort:'high'});
    const respond=value=>protocol==='anthropic' ? {content:[{type:'text',text:JSON.stringify(value)}],stop_reason:'end_turn'} :
      {candidates:[{content:{parts:[{text:JSON.stringify(value)}]},finishReason:'STOP'}]};
    const manuscript=app.TAPairReview.manuscripts({id:0,name:'S',description:'海'.repeat(1800)},null);
    if(protocol==='anthropic')assert.equal(model.outputBudget('pair-review').effectiveMaxOutput,65536);
    for(const task of ['pair-review:plan',continueTask]){
      requests.length=0;
      for(const tail of ['dynamic one','dynamic two']){
        const planning=task==='pair-review:plan';
        answers.push(respond(planning?plan(group('A',['description'])):{continuation:'More.',done:true}));
        await model.runTask(task,planning?{...manuscript,instruction:tail,updatedAt:tail}:
          {...entryInput,reference:{overview:'海'.repeat(1800)},tailAnchor:tail});
      }
      const blocks=requests.map(body=>protocol==='anthropic'?body.messages[0].content:body.contents[0].parts);
      assert.equal(blocks[0][0].text,blocks[1][0].text);
      assert.doesNotMatch(blocks[0][0].text,/dynamic|tailAnchor/);
      assert.match(blocks[0][1].text,/dynamic one/);assert.match(blocks[1][1].text,/dynamic two/);
      if(protocol==='anthropic'){
        assert.equal(blocks[0][0].cache_control.type,'ephemeral');
        assert.equal(blocks[0][1].cache_control,undefined);
        assert.ok(requests.every(r=>r.thinking.budget_tokens<=r.max_tokens/4));
      }else assert.deepEqual(requests[0].systemInstruction,requests[1].systemInstruction);
    }
  }
});
test('D invalid continuation controls and malformed syntax do not consume or replace a good partial snapshot',async()=>{
  const {model,answers,last,requests}=fixture();
  answers.push(chat('{"content":"A safe paragraph. Tail','length',4096));
  await assert.rejects(model.runTask(entryTask,entryInput));
  const source=last(),saved=plain(source.recovery);
  for(const text of ['{"continuation":"Oops. Lost\\x','{"continuation":"Text","done":true,"done":false}',
    '{"continuation":"Text","done":"invalid"}']){
    answers.push(chat(text,'length',4096));
    await assert.rejects(model.continueOutput(source));
    assert.deepEqual(plain(source.recovery),saved);
    assert.equal(last().recovery,undefined);
  }
  assert.equal(requests.length,4);
});
