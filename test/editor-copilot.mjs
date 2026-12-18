import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
const env=vm.createContext({structuredClone,crypto:webcrypto,console});
for(const name of ['formats','store','context-tools','entry-impact','library-actions','pair-review','authoring-preview','ai-tasks','history'])
  vm.runInContext(read('js/'+name+'.js'),env,{filename:name});
const {TAEditorCopilot:core,NIJANAI:ai,TAHistory:history}=env;
const plain=v=>JSON.parse(JSON.stringify(v));
const field=(target,id,field,value,quote)=>({kind:'set',target,id,field,value,sources:[{target,id,field,quote}]});
const charter={target:'book',id:'0',field:'name',quote:'Harbor'};
const add={kind:'add-entry',entry:{comment:'Tide',content:'High at dawn',keys:['tide']},sources:[charter]};
const del={kind:'delete-entry',id:'0',reason:'The new tide table supersedes this entry.',sources:[{target:'entry',id:0,field:'content',quote:'Old table'}]};
const edit=field('entry','1','content','Signal morning arrivals.','Evening arrivals.');
const changeCard=field('character','0','description','Pilots the night ferry.','Pilots the ferry.');
const clarify={understanding:'Align the crossings.',scopeNote:'Harbor notes',assumptions:['Keep the tide.'],questions:[
  {question:'Which time?',options:['Dawn','Dusk']}]};
const report=(...suggestions)=>({summary:'Harbor revisions',suggestions});
function fixture(onlyBook=false){
  const lib=env.TAStore.emptyLibrary();
  lib.characters=onlyBook?[]:[{id:0,name:'Pilot',description:'Pilots the ferry.',embeddedBookId:'0',creator:'Private credit',originalPayload:{x:9}}];
  lib.worldBooks=[{id:0,name:'Harbor',description:'',extensions:{unknown:true},entries:[
    {id:0,comment:'Schedule',content:'Old table, 04:30.',keys:[],stExtensions:{unknown:[0,false,null]},originalPayload:{z:'圓',a:1}},
    {id:1,comment:'Beacon',content:'Evening arrivals.',keys:['tower']},{id:'other',comment:'Pier',content:'All year',keys:[]}]}];
  const select={page:'world',cardId:onlyBook?null:'0',bookId:'0',entryId:'1',cardFields:[],bookRange:'book',mode:'auto',selectedIds:[]};
  const build=(options={},round={},envelope=()=>1000)=>core.build(lib,{...select,...options},{instruction:'Revise',language:'en',...round},envelope);
  const proposal=(r,options={},round={})=>ai.proposal(lib,'copilot:revise',r,build(options,round).input);
  return {lib,build,proposal};
}
test('card only, world only and linked manuscripts use canonical IDs, a single entry copy and exact reference descriptions',()=>{
  const {lib,build}=fixture();
  const card=build({page:'character',bookId:null,cardFields:['description'],bookRange:'none'}).input;
  assert.equal(card.reference.card.id,0);assert.equal(card.reference.book,null);core.checkInput(card);
  assert.deepEqual(plain(core.defaults('greetings')),['alternate_greetings']);assert.deepEqual(plain(core.defaults('creator')),['description','first_mes']);
  const linked=build({mode:'selected',selectedIds:['0']}).input,info=ai.describeReference(linked.reference);
  assert.deepEqual(plain(linked.reference.book.scope.includedEntryIds),[0]);assert.deepEqual(plain(info.book.entries),[{id:0,name:'Schedule'}]);
  assert.equal(info.card.tokens,env.TAContext.estimate(JSON.stringify(linked.reference.card)).tokens);
  assert.deepEqual(plain(linked.targets.map(t=>t.id)),[1]);assert.equal(info.book.targets,1);
  assert.doesNotMatch(JSON.stringify(linked),/Private credit|stExtensions|originalPayload|All year/);
  const world=fixture(true).build().input;assert.equal(world.reference.card,null);core.checkInput(world);
  const linkedPlan=ai.proposal(lib,'copilot:revise',report(changeCard,edit,add),build({page:'character',cardFields:['description']}).input);
  const preview=history.preview(linkedPlan,null,lib);
  assert.deepEqual(plain(preview.works.map(w=>w[0])),['characters','worldBooks']);assert.equal(lib.characters[0].description,'Pilots the ferry.');
});
test('80k relevance selection, 260k full cap, escaped 350k wire budget and oversized card',()=>{
  const {lib,build}=fixture();const b=lib.worldBooks[0];
  b.entries[0].content='港'.repeat(90000);
  assert.deepEqual(plain(build().input.reference.book.scope.includedEntryIds),[]);
  assert.deepEqual(plain(build({mode:'full'}).input.reference.book.scope.includedEntryIds),[0,'other']);
  b.entries[0].content='港'.repeat(261000);
  const full=build({mode:'full'});assert.ok(full.overLimit);assert.equal(full.input.reference.book.scope.fitEntries,0);
  assert.throws(()=>core.checkInput(full.input),/limit|350,000/);
  b.entries[0].content='"'.repeat(92000);
  const escaped=build({mode:'selected',selectedIds:[0]});assert.ok(escaped.overLimit);assert.equal(escaped.input.reference.book.scope.fitEntries,0);
  lib.characters[0].description='界'.repeat(350001);
  assert.ok(build({page:'character',bookId:null,bookRange:'none'}).overLimit);
});
test('clarification is read-only, bounded to four questions, carried as author answers and corrections',()=>{
  const {lib,build}=fixture(true),before=JSON.stringify(lib),ctx=build().input;
  const plan=ai.proposal(lib,'copilot:clarify',clarify,ctx);
  assert.equal(plan.operations.length,0);assert.equal(JSON.stringify(lib),before);
  for(const bad of [{...clarify,suggestions:[add]},{...clarify,questions:Array(5).fill(clarify.questions[0])},{...clarify,questions:[{question:'Q',operations:[]}]}])
    assert.throws(()=>ai.validate('copilot:clarify',bad,ctx),/pair.invalid/);
  const confirmed=env.TAPairReview.confirm(plan.result,['Dusk'],'Keep the bell');
  const next=build({}, {clarifications:confirmed}).input;
  assert.equal(next.clarifications.questions[0].answer,'Dusk');assert.equal(next.clarifications.correction,'Keep the bell');
  assert.ok(ai.validate('copilot:revise',report(edit),next));assert.throws(()=>core.checkInput({...next,clarifications:{...confirmed,changes:[edit]}}));
});
test('set, add and delete support atomic previews, separate adoption and exact undo of order, unknown keys and absent fields',()=>{
  const {lib,proposal}=fixture(true),before=JSON.stringify(lib.worldBooks[0]);
  const p=proposal(report(edit,add,del)),preview=history.preview(p,null,lib);
  assert.equal(preview.works.length,1);assert.equal(JSON.stringify(preview.works[0][1]),before);
  assert.equal(JSON.stringify(lib.worldBooks[0]),before);assert.equal(preview.next.worldBooks[0].entries[0].id,1);
  const def=p.operations[1].value;assert.deepEqual([def.enabled,def.selective,def.constant,def.position,def.depth,def.order],[true,true,false,'before_char',4,100]);
  assert.deepEqual(plain(p.operations[2].before.originalPayload),{z:'圓',a:1});assert.equal(p.operations[2].beforeIndex,0);
  const receipt=ai.commit(lib,p);ai.undo(lib,receipt,p);assert.equal(JSON.stringify(lib.worldBooks[0]),before);
  const receipts=p.operations.map(op=>ai.commit(lib,p,[op.key]));
  for(const r of receipts.reverse())ai.undo(lib,r,p);
  assert.equal(JSON.stringify(lib.worldBooks[0]),before);
});
test('prevent writes outside selected fields, entry and reference scope, conflicting operations, unsigned deletions and private extension changes',()=>{
  const {build}=fixture(),check=(r,options={})=>ai.validate('copilot:revise',r,build(options).input);
  assert.throws(()=>check(report(del),{bookRange:'current'}),/outside/);
  assert.throws(()=>check(report(del),{mode:'selected',selectedIds:[]}),/outside/);
  assert.throws(()=>check(report(changeCard)),/outside/);
  assert.throws(()=>check(report(edit),{page:'character',bookRange:'none'}),/outside/);
  assert.throws(()=>check(report(changeCard),{page:'character',cardFields:['name']}),/outside/);
  for(const item of [{...changeCard,field:'creator'},{...add,entry:{...add.entry,stExtensions:{}}},{...del,reason:' '},
    {...edit,value:''},{...edit,sources:[]},{...edit,sources:[{...charter,quote:'absent'}]}])assert.throws(()=>check(report(item)));
  for(const pair of [[del,del],[del,field('entry',0,'content','Updated','Old')],[field('entry',0,'content','Updated','Old'),del],[edit,edit]])
    assert.throws(()=>check(report(...pair)),/duplicate/);
});
test('empty book accepts first entry with a blank description and rejects stale concurrent work before applying',()=>{
  const {lib,build,proposal}=fixture(true);
  lib.worldBooks[0].entries=[];
  const p=proposal(report({...add,sources:[{...charter,field:'description',quote:''}]}),{entryId:null});
  lib.worldBooks[0].description='Handwritten';
  assert.throws(()=>ai.commit(lib,p),/stale/);assert.equal(lib.worldBooks[0].entries.length,0);
  const current=build({entryId:null}).input;lib.worldBooks[0].name='A new work';
  assert.throws(()=>ai.proposal(lib,'copilot:revise',report(add),current),/stale/);
});
test('multi-round requests carry applied, skipped and pending statuses and preserve every prior adoption',()=>{
  const {lib,build,proposal}=fixture(true),p=proposal(report(edit,add,del));
  ai.commit(lib,p,[p.operations[0].key]);p.operations[1].rejected=true;
  const second=build({},{previousProposal:core.summarize(p),followUpInstruction:'Keep my changes'}).input;
  assert.deepEqual(plain(second.previousProposal.operations.map(o=>o.status)),['applied','rejected','pending']);
  assert.equal(second.targets[0].value.content,edit.value);
  const overwrite={...edit,sources:[{target:'entry',id:1,field:'content',quote:edit.value}]};
  assert.throws(()=>ai.validate('copilot:revise',report(overwrite),second),/已采用/);
  const p2=ai.proposal(lib,'copilot:revise',report(add),second);
  assert.throws(()=>ai.validate('copilot:revise',report(overwrite),build({},{previousProposal:core.summarize(p2)}).input),/已采用/);
  const preview=history.preview(p,null,lib);assert.deepEqual(plain(preview.receipt.operations.map(op=>op.kind)),['delete-entry']);
});
test('six complete dictionaries have identical placeholder names/multiplicities and package, lock and runtime agree',()=>{
  const installed={};
  vm.runInNewContext(read('src/authoring/editor-copilot-phrases.js'),{TAI18n:{add:(phrases,templates)=>Object.assign(installed,phrases,templates)}});
  assert.ok(installed['AI 写作助手'] && installed['copilot.fieldCount']);
  const placeholders=s=>(s.match(/\{[^}]+\}/g)||[]).sort();
  for(const [key,v] of Object.entries(installed)){
    assert.deepEqual(Object.keys(v).sort(),['en','ja','ko','ru','th','zh']);
    for(const line of Object.values(v)){assert.ok(line.trim(),key);assert.deepEqual(placeholders(line),placeholders(v.zh),key);}
  }
  const lock=JSON.parse(read('package-lock.json'));
  assert.deepEqual([JSON.parse(read('package.json')).version,lock.version,lock.packages[''].version,env.QUILVORI_VERSION],Array(4).fill('1.13.1'));
});
