import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {readFileSync,readdirSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
const plain=x=>JSON.parse(JSON.stringify(x));
const cardEdit=(fields,id=0)=>({target:'character',id,fields});
const entryEdit=(fields,id=0)=>({target:'entry',id,fields});
const card={target:'character',id:'0',field:'description'};
const entry={target:'entry',id:'0',field:'content'};
const quote={...entry,quote:'Low tide'};
const suggestion=(title,ops={})=>({title,advice:'Clarify the tide.',sources:[quote],...ops});
const report=(...suggestions)=>({summary:'Harbor',suggestions});
const good=suggestion('Keep the shift',{sources:[{...card,quote:'day shift'}],changes:[{...card,value:'Evening shift.'}]});
const bad=suggestion('Repair the dock',{sources:[{...entry,quote:'missing passage'}],changes:[{...entry,value:'REJECTED BODY'}]});
const fixed=suggestion('Dock',{changes:[{...entry,value:'Low tide at dusk.'}]});
const scope={cardFields:['description','scenario'],entryIds:['0'],allowAddEntries:true};
function setup(){
  const calls=[],replies=[],labels={};
  const values=new Map([['nijan-model',JSON.stringify({protocol:'chat',model:'writer',baseUrl:'https://example.invalid/v1',key:'fixture-key-only'})]]);
  const env=vm.createContext({console,structuredClone,crypto:webcrypto,URL,AbortController,setTimeout,clearTimeout,
    TextEncoder,TextDecoder,Response,ReadableStream,atob,btoa,
    localStorage:{getItem:key=>values.get(key) ?? null,setItem:(k,v)=>values.set(k,v)},
    TAI18n:{prefs:{lang:'zh'},t:k=>k,add:(phrases,templates)=>Object.assign(labels,phrases,templates)},
    fetch:async(url,{body})=>{
      calls.push(JSON.parse(body));assert.ok(replies.length,'unexpected model call');
      return Response.json({choices:[{message:{content:JSON.stringify(replies.shift())},finish_reason:'stop'}]});
    }});
  for(const name of ['formats','store','context-tools','entry-impact','library-actions','creation','creative-batch',
    'writing-references','pair-review','authoring-preview','work-outcomes','ai-tasks','creation-output','creation-records',
    'history','model-providers','model'])vm.runInContext(read('js/'+name+'.js'),env,{filename:name});
  const lib=env.TAStore.emptyLibrary(),core=env.TAPairReview,ai=env.NIJANAI;
  const actor={id:0,name:'Pilot',description:'A day shift.',scenario:'Fog',personality:'Calm',tags:['ship']};
  const dock={id:0,comment:'Dock',content:'Low tide.',keys:['pier'],stExtensions:{vendor:{note:'Private'}}};
  const book={id:'0',name:'Bay',entries:[dock,{id:'00',comment:'Other',content:'Unrelated.'}]};
  lib.characters=[actor];lib.worldBooks=[book];
  const manuscripts=(writeScope,ids=null)=>({...core.manuscripts(actor,book,ids,true,writeScope),
    intent:'revise',instruction:'Check the port.',language:'en'});
  const edit=()=>({bookId:0,instruction:'Polish',targets:[
    {...cardEdit(['description','scenario','name','tags','personality']),value:structuredClone(actor)},
    {...entryEdit(['content','comment','keys'],'0'),value:structuredClone(dock)}]});
  const plan=(raw,context=manuscripts())=>ai.proposal(lib,'pair-review',raw,context);
  const retry=(previous,item,input=manuscripts())=>({intent:previous.pair.intent,instruction:previous.request,
    ...core.retryOmitted(previous,item,'Keep it short.',input)});
  return {env,lib,core,ai,actor,book,dock,edit,manuscripts,plan,retry,labels,model:env.NIJANModel,calls,replies};
}

test('pair omissions keep bounded locations and resolved addresses only, ignoring supplied authority',()=>{
  const {plan,actor,manuscripts}=setup();
  actor.lockedFields=['scenario'];
  const invalid=suggestion('Bad field',{changes:[{...entry,field:'vendor',value:'REJECTED BODY'}]});
  const raw=report(good,{...bad,sources:[{...entry,quote:'missing passage'+'x'.repeat(900)}]},invalid,
    suggestion('Locked',{changes:[{...card,field:'scenario',value:'Gone'}]}),
    suggestion('Outside',{changes:[{...entry,id:'00',value:'Outside'}]}));
  raw.omitted=[{number:99,reason:'fake'}];raw.omittedDetails=[{retry:{allowAddEntries:true}}];
  const p=plan(raw,manuscripts(scope)),[failed,field,locked,outside]=p.result.omittedDetails;
  assert.deepEqual(plain(p.result.omitted.map(x=>x.reason)),['pair.badQuote','pair.outside','只读锁已开启','pair.outsideWriteScope']);
  assert.match(failed.failedDetail,/sources\[0\].*entry.*0.*content.*missing passage/);
  assert.ok(failed.failedDetail.length<350);assert.match(field.failedDetail,/changes\[0\].*vendor/);
  assert.deepEqual(plain(failed.targetSummary),[{...entry,id:0}]);
  assert.deepEqual(plain(failed.retry.sources),[{...entry,id:0}]);
  assert.deepEqual(plain(failed.retry.changes),[{...entry,id:0}]);
  assert.equal(failed.retry.allowAddEntries,false);
  assert.equal(field.retry,undefined,'a cited source cannot authorize a nonexistent destination');
  assert.equal(locked.retry,undefined);assert.equal(outside.retry,undefined);
  assert.doesNotMatch(JSON.stringify(p),/REJECTED BODY|fake/);
  assert.equal(p.operations.length,1);
});

test('single retry transmits only the live permitted fields and revalidates scope, selection, locks and quote',()=>{
  const {plan,core,manuscripts,retry,dock}=setup();
  const p=plan(report(good,bad),manuscripts(scope)),[d]=p.result.omittedDetails;
  const narrow=retry(p,d,manuscripts(scope));
  assert.match(narrow.followUpInstruction,/Repair the dock[\s\S]*Clarify the tide[\s\S]*pair.badQuote[\s\S]*Keep it short/);
  assert.doesNotMatch(JSON.stringify(narrow),/REJECTED BODY|Private|Unrelated|day shift|Evening shift|Fog/);
  assert.deepEqual(plain(narrow.card),{id:0});assert.deepEqual(plain(narrow.book.entries),[{id:0,content:'Low tide.'}]);
  assert.deepEqual(plain(narrow.writeScope),{cardFields:[],entryIds:[0],allowAddEntries:false});
  assert.throws(()=>retry(p,{...d},manuscripts(scope)),/pair.stale/);
  assert.throws(()=>retry(p,d,manuscripts()),/pair.stale/);
  assert.throws(()=>core.validate(report(fixed,fixed),narrow),/pair.invalid/);
  assert.throws(()=>core.validate(report(bad),narrow),/pair.badQuote/);
  assert.throws(()=>core.validate(report(suggestion('Other',{changes:[{...entry,id:'00',value:'Changed'}]})),narrow),/pair.outside/);
  const skipped=plan(report(suggestion('Other',{changes:[{...card,value:'New'}]})),narrow);
  const next=core.mergeOmitted(p,skipped,d);
  assert.equal(next.result.scopeSkipped.length,1);assert.equal(next.result.omittedDetails[0],d);
  assert.equal(next.operations,p.operations);assert.equal(p.result.scopeSkipped,undefined);
  assert.notEqual(next.pair.revision,p.pair.revision);
  dock.locked=true;
  assert.throws(()=>retry(p,d,manuscripts(scope)),/pair.outside/);
  const locked=core.mergeOmitted(p,plan(report(fixed),narrow),d);
  assert.equal(locked.lockedSkipped[0].id,0);assert.equal(locked.result.omittedDetails[0],d);
  delete dock.locked;
  const selected=plan(report(good,bad),manuscripts(null,[0]));
  assert.throws(()=>retry(selected,selected.result.omittedDetails[0],manuscripts(null,['00'])),/pair.stale/);
});

test('add-only retry sends the cited entry without granting edits or deletions to it',async()=>{
  const {core,ai,lib,plan,retry,manuscripts,model,calls,replies,book}=setup();
  const onlyAdd={cardFields:[],entryIds:[],allowAddEntries:true};
  const draft=suggestion('New bell',{addEntries:[{comment:'Bell',content:''}]});
  const p=plan(report(suggestion('Keep'),draft),manuscripts(onlyAdd)),[d]=p.result.omittedDetails;
  assert.equal(d.reason,'pair.invalidValue');assert.equal(d.retry?.allowAddEntries,true);
  assert.deepEqual(plain(d.retry.sources),[{...entry,id:0}]);
  const narrow=retry(p,d,manuscripts(onlyAdd));
  const corrected={...draft,addEntries:[{comment:'Bell',content:'Ring at low tide.'}]};
  replies.push(report(corrected));
  const result=await model.runTask('pair-review',narrow);
  const sent=JSON.parse(calls[0].messages.at(-1).content);
  assert.deepEqual(sent.writeScope,onlyAdd);assert.deepEqual(sent.card,{id:0});
  assert.deepEqual(sent.book.entries,[{id:0,content:'Low tide.'}]);
  assert.deepEqual(sent.rewrite.changes,[]);assert.deepEqual(sent.rewrite.deleteEntries,[]);
  assert.doesNotMatch(JSON.stringify(sent),/Private|Unrelated|day shift/);
  const forbidden={...corrected,changes:fixed.changes,deleteEntries:[{id:'0',reason:'Remove'}]};
  const skipped=core.mergeOmitted(p,plan(report(forbidden),narrow),d);
  assert.deepEqual(plain(skipped.result.scopeSkipped.map(hit=>hit.action)),['set','delete-entry']);
  assert.equal(skipped.operations.length,0);assert.equal(skipped.result.omittedDetails[0],d);
  const merged=core.mergeOmitted(p,plan(result,narrow),d);
  assert.equal(merged.result.omitted.length,0);assert.equal(merged.operations.length,1);
  assert.equal(merged.operations[0].kind,'add-entry');
  const before=plain(book),receipt=ai.commit(lib,merged);
  assert.equal(book.entries.at(-1).comment,'Bell');ai.undo(lib,receipt,merged);assert.deepEqual(plain(book),before);
});

test('a card-only retry preserves read-only book and entry evidence and detects stale sources',()=>{
  const {core,plan,retry,manuscripts,book,dock,lib,ai}=setup();
  book.description='Harbor rules.';
  const onlyCard={cardFields:['description'],entryIds:[],allowAddEntries:false};
  const header={target:'book',id:0,field:'description',quote:'Harbor rules'};
  const corrected={...good,sources:[quote,header]};
  const p=plan(report(suggestion('Keep'),{...good,sources:[...bad.sources,header]}),manuscripts(onlyCard));
  const [d]=p.result.omittedDetails,narrow=retry(p,d,manuscripts(onlyCard));
  assert.deepEqual(plain(d.retry.sources),[{...entry,id:0},{target:'book',id:'0',field:'description'}]);
  assert.deepEqual(plain(narrow.writeScope),onlyCard);
  assert.deepEqual(plain(narrow.book.entries),[{id:0,content:dock.content}]);
  assert.equal(narrow.book.description,book.description);assert.equal(narrow.book.name,undefined);
  assert.deepEqual(plain(narrow.rewrite.changes.map(c=>c.target)),['character']);
  const blocked=plan(report({...corrected,changes:[...fixed.changes,{...header,value:'Other'}]}),narrow);
  assert.equal(blocked.operations.length,0);assert.equal(blocked.result.scopeSkipped.length,2);
  const merged=core.mergeOmitted(p,plan(report(corrected),narrow),d);
  assert.equal(merged.result.omitted.length,0);assert.equal(merged.operations[0].after,'Evening shift.');
  book.description='Handwritten';
  assert.throws(()=>plan(report(corrected),narrow),/pair.stale/);
  assert.throws(()=>ai.commit(lib,merged),/pair.stale/);
  book.description=narrow.book.description;book.entries.shift();
  assert.throws(()=>plan(report(corrected),narrow),/pair.stale/);
  assert.equal(p.operations.length,0);
});

test('locked sources remain citable for advice and revisions, including locks added after review',()=>{
  const {actor,dock,core,plan,manuscripts,retry}=setup();
  actor.lockedFields=['description','tags'];dock.locked=true;
  const sources=[...good.sources,quote],broken=[{...card,quote:'Missing'},quote];
  const p=plan(report(suggestion('Keep'),suggestion('Check',{sources:broken})),{...manuscripts(),intent:'advice'});
  const [d]=p.result.omittedDetails;
  assert.ok(d.retry);
  const narrow=retry(p,d);
  assert.deepEqual(plain(narrow.lockedCardFields),['description']);assert.deepEqual(plain(narrow.lockedEntryIds),[0]);
  assert.deepEqual(plain(narrow.card),{id:0,description:actor.description});
  assert.deepEqual(plain(narrow.book.entries),[{id:0,content:dock.content}]);
  const merged=core.mergeOmitted(p,plan(report(suggestion('Cited',{sources})),narrow),d);
  assert.equal(merged.result.omitted.length,0);assert.equal(merged.operations.length,0);
  assert.throws(()=>plan(report(good),narrow),/pair.adviceOnly/);

  delete actor.lockedFields;delete dock.locked;
  const onlyEntry={cardFields:[],entryIds:['0'],allowAddEntries:false};
  const revision=plan(report(suggestion('Keep'),{...fixed,sources:broken}),manuscripts(onlyEntry));
  const [failure]=revision.result.omittedDetails;
  actor.lockedFields=['description'];
  const request=retry(revision,failure,manuscripts(onlyEntry));
  assert.deepEqual(plain(request.lockedCardFields),['description']);
  assert.deepEqual(plain(request.writeScope),{...onlyEntry,entryIds:[0]});
  assert.equal(request.card.description,actor.description);
  const next=core.mergeOmitted(revision,plan(report({...fixed,sources}),request),failure);
  assert.equal(next.operations[0].entryId,0);assert.equal(next.result.omitted.length,0);
  actor.description='Later edit';
  assert.throws(()=>plan(report({...fixed,sources}),request),/pair.stale/);
});

test('read-only citations stay inside the selected advice, reviewed entries and rewrite sources',()=>{
  const {plan,core,manuscripts,retry,actor}=setup();
  actor.lockedFields=['description'];
  const change={...card,field:'scenario',value:'Rain'};
  const item=suggestion('Weather',{sources:[{...card,quote:'Missing'},quote,{...quote,id:'00'}],changes:[change]});
  const context={...manuscripts(null,[0]),selectedAdvice:[{sources:[...good.sources,change]}]};
  const p=plan(report(suggestion('Keep'),item),context),[d]=p.result.omittedDetails;
  assert.deepEqual(plain(d.retry.sources),[{...card,id:0}]);
  const narrow=retry(p,d);
  assert.deepEqual(plain(narrow.book.entries),[]);
  const blocked=plan(report({...good,sources:good.sources}),narrow);
  assert.equal(blocked.result.lockedSkipped[0].field,'description');
  assert.equal(core.mergeOmitted(p,blocked,d).operations.length,0);
  assert.throws(()=>plan(report({...item,sources:[quote]}),narrow),/pair.outside/);
  const allowed=plan(report({...item,sources:good.sources}),narrow);
  assert.equal(core.mergeOmitted(p,allowed,d).operations[0].field,'scenario');
});

test('a locked suggestion permits citing its field to revise another field or add an entry',()=>{
  const {plan,core,retry}=setup();
  const change={...card,field:'scenario',value:'Rain'};
  for(const ops of [{changes:[change]},{addEntries:[{comment:'Signal',content:'Change at dusk.'}]}]){
    const item=suggestion('Next',{sources:[{...card,quote:'Wrong shift'}],...ops});
    const p=plan(report(good,item)),[d]=p.result.omittedDetails;
    p.lockedAdvice=[0];
    const narrow=retry(p,d);
    assert.equal(narrow.card.description,'A day shift.');
    assert.deepEqual(plain(narrow.rewrite.changes.map(c=>c.field)),ops.changes?['scenario']:[]);
    assert.throws(()=>plan(report(good),narrow),/pair.outside/);
    const fresh=plan(report({...item,sources:good.sources}),narrow);
    const merged=core.mergeOmitted(p,fresh,d);
    assert.equal(merged.result.omitted.length,0);assert.equal(merged.operations[0],p.operations[0]);
    assert.equal(merged.lockedAdvice,p.lockedAdvice);assert.equal(merged.operations[1].adviceIndex,1);
    assert.equal(merged.operations[1].kind,ops.changes?'set':'add-entry');
  }
});

test('locked advice still excludes a competing topic or a direct write to the reserved field',()=>{
  const {plan,manuscripts,retry}=setup();
  for(const intent of ['advice','revise']){
    const changes=intent==='advice'?[]:good.changes;
    const p=plan(report({...good,changes},{...good,changes,sources:[{...card,quote:'Missing'}]}),{...manuscripts(),intent});
    p.lockedAdvice=[0];
    assert.throws(()=>retry(p,p.result.omittedDetails[0]),/锁定的建议受到保护/);
  }
});

test('pair merge appends operations and citations, preserves earlier keys, choices and both undo receipts',()=>{
  const {lib,ai,core,plan,retry,actor,dock,manuscripts}=setup();
  const p=plan(report(good,bad,suggestion('Bad name',{changes:[{...card,field:'name',value:3}]})),manuscripts(null,['0']));
  p.lockedAdvice=[0];p.pickedAdvice=[0];p.result.recordId='source';p.result.rawReply='redacted';
  const first=p.operations[0],receipt=ai.commit(lib,p),[d,other]=p.result.omittedDetails;
  first.selected=false;
  const before=plain(p),narrow=retry(p,d);
  const fresh=plan(report(fixed),narrow);
  const next=core.mergeOmitted(p,fresh,d);
  assert.deepEqual(plain(p),before);assert.equal(next.id,p.id);assert.ok(next.pair.revision);
  assert.equal(next.operations[0],first);assert.equal(next.operations[0].applied,true);assert.equal(next.operations[0].selected,false);
  assert.equal(next.lockedAdvice,p.lockedAdvice);assert.equal(next.pickedAdvice,p.pickedAdvice);
  assert.equal(next.operations[1].adviceIndex,1);assert.equal(next.result.suggestions[0],p.result.suggestions[0]);
  assert.equal(next.pair.sources[0],p.pair.sources[0]);assert.deepEqual(plain(next.pair.checks),[[0],[1]]);
  assert.deepEqual(plain(next.result.omittedDetails),[plain(other)]);
  assert.deepEqual(plain(next.result.omitted),[{number:3,reason:'pair.invalidValue'}]);
  assert.equal(next.result.recordId,'source');assert.equal(next.result.rawReply,'redacted');
  assert.throws(()=>core.mergeOmitted(next,fresh,d),/pair.stale/);
  assert.equal(dock.content,'Low tide.');
  const second=ai.commit(lib,next);assert.equal(dock.content,'Low tide at dusk.');
  ai.undo(lib,second,next);ai.undo(lib,receipt,next);
  assert.equal(dock.content,'Low tide.');assert.equal(actor.description,'A day shift.');
});

test('pair retries reject changed or removed manuscripts and collisions without mutating a preview',()=>{
  const {lib,ai,core,plan,retry,book,dock}=setup();
  const p=plan(report(good,bad)),[d]=p.result.omittedDetails,narrow=retry(p,d);
  const before=plain(p);
  dock.content='Manual change';assert.throws(()=>plan(report(fixed),narrow),/pair.stale/);
  dock.content='Low tide.';book.entries.shift();assert.throws(()=>plan(report(fixed),narrow),/pair.stale/);
  book.entries.unshift(dock);
  assert.throws(()=>core.mergeOmitted(p,plan(report(good)),d),/pair.duplicate/);
  assert.throws(()=>core.mergeOmitted(p,plan(report(fixed,good)),d),/pair.invalid/);
  assert.throws(()=>core.mergeOmitted(p,plan(report(suggestion('Fog',{changes:[{...card,field:'scenario',value:'Sun'}]}))),d),/pair.outside/);
  assert.deepEqual(plain(p),before);
  const collision=plan(report(fixed,bad)),[item]=collision.result.omittedDetails;
  assert.throws(()=>retry(collision,item),/pair.outside/);
  collision.lockedAdvice=[0];
  assert.throws(()=>retry(collision,item),/锁定的建议受到保护/);
  assert.throws(()=>core.mergeOmitted(collision,plan(report(fixed)),item),/锁定的建议受到保护/);
  collision.lockedAdvice=[];ai.commit(lib,collision);
  assert.throws(()=>retry(collision,item),/pair.outside/);
});

test('entry additions and deletions retry only their authorized slots and preserve unrelated entries',()=>{
  const {ai,lib,core,plan,retry,book,manuscripts}=setup();
  const p=plan(report(good,suggestion('Add',{addEntries:[{comment:'Bell',content:'',note:'REJECTED'}]}),
    suggestion('Delete',{deleteEntries:[{entryId:'0',reason:''}]})),manuscripts(scope));
  const [a,b]=p.result.omittedDetails;
  assert.match(a.failedDetail,/addEntries\[0\]/);assert.match(b.failedDetail,/deleteEntries\[0\]/);
  assert.equal(a.retry.allowAddEntries,true);assert.deepEqual(plain(b.retry.deleteEntryIds),[0]);
  const add=retry(p,a,manuscripts(scope)),remove=retry(p,b,manuscripts(scope));
  assert.doesNotMatch(JSON.stringify([add,remove]),/REJECTED|Private|Unrelated/);
  const bell={comment:'Bell',content:'At dusk.'};
  assert.throws(()=>plan(report(suggestion('Too many',{addEntries:[bell,bell]})),add),/pair.outside/);
  assert.throws(()=>plan(report(fixed),remove),/pair.outside/);
  const appended=core.mergeOmitted(p,plan(report(suggestion('Bell',{addEntries:[bell]})),add),a);
  const next=core.mergeOmitted(appended,plan(report(suggestion('Log',{deleteEntries:[{id:'0',reason:'Moved.'}]})),remove),b);
  assert.deepEqual(plain(next.operations.map(op=>op.kind)),['set','add-entry','delete-entry']);
  const before=plain(book),receipt=ai.commit(lib,next);
  assert.deepEqual(book.entries.map(e=>e.comment),['Other','Bell']);
  ai.undo(lib,receipt,next);assert.deepEqual(plain(book),before);
});

test('conflicting suggestions can be repaired once, never twice, and operation destinations must match the checked reply',()=>{
  const {core,plan,retry}=setup();
  const p=plan(report(good,fixed,{...fixed,title:'Alternative'}));
  const [a,b]=p.result.omittedDetails;
  assert.match(a.failedDetail,/entry.*0.*content/);
  const request=retry(p,a),fresh=plan(report(fixed),request);
  const forged=structuredClone(fresh);forged.operations[0].entryId='00';
  assert.throws(()=>core.mergeOmitted(p,forged,a),/pair.outside/);
  assert.throws(()=>core.mergeOmitted(p,plan(report(suggestion('No work')),request),a),/pair.invalidValue/);
  const next=core.mergeOmitted(p,fresh,a);
  assert.deepEqual(plain(next.result.omitted),[{number:3,reason:'pair.duplicate'}]);
  assert.throws(()=>retry(next,b),/pair.outside/);
  assert.throws(()=>core.mergeOmitted(next,fresh,b),/pair.duplicate/);
  assert.equal(next.operations.length,2);
});

test('a concurrent card lock is diagnostic only and a changed array is stale even when the caller mutates its input',()=>{
  const {core,plan,retry,actor,manuscripts}=setup();
  const tags={...card,field:'tags'},update=suggestion('Tags',{sources:[{...tags,quote:'ship'}],changes:[{...tags,value:['boat']}]});
  const p=plan(report(good,{...update,changes:[{...tags,value:false}]})),[item]=p.result.omittedDetails;
  const input=manuscripts(),narrow=retry(p,item,input);
  actor.lockedFields=['tags'];
  const skipped=core.mergeOmitted(p,plan(report(update),narrow),item);
  assert.equal(skipped.lockedSkipped[0].field,'tags');assert.equal(skipped.result.omittedDetails[0],item);
  delete actor.lockedFields;
  input.card.tags.push('late');actor.tags.push('late');
  assert.throws(()=>plan(report(update),narrow),/pair.stale/);
  assert.equal(p.operations.length,1);
});

test('advice-only retries cannot introduce writes and selected advice does not grant other fields',()=>{
  const {plan,core,retry,manuscripts}=setup();
  const context={...manuscripts(),intent:'advice'};
  const p=plan(report(suggestion('Advice'),{...bad,changes:[]}),context);
  const narrow=retry(p,p.result.omittedDetails[0]);
  assert.throws(()=>core.validate(report(fixed),narrow),/pair.adviceOnly/);
  const merged=core.mergeOmitted(p,plan(report(suggestion('Corrected')),narrow),p.result.omittedDetails[0]);
  assert.equal(merged.operations.length,0);assert.equal(merged.result.suggestions.length,2);
  const selected={...manuscripts(),selectedAdvice:[{sources:[quote]}]};
  const limited=plan(report(suggestion('Good'),{...bad,changes:[...bad.changes,...good.changes]}),selected);
  assert.deepEqual(plain(limited.result.omittedDetails[0].retry.changes),[{...entry,id:0}]);
  assert.throws(()=>plan(report({...good,sources:[quote]}),retry(limited,limited.result.omittedDetails[0])),/pair.outside/);
});

test('invalid report sections identify their location without echoing rejected contents',()=>{
  const {plan}=setup();
  const invalid=report(good,suggestion('Missing sources',{sources:[]}),suggestion('Bad list',{changes:'Rejected'}),
    suggestion('Bad action',{changes:[{...entry,action:'Rejected'}]}),suggestion('Bad slot',{addEntries:[null]}));
  const p=plan(invalid),details=p.result.omittedDetails;
  assert.deepEqual(plain(details.map(d=>d.failedDetail)),['sources','changes','changes[0].action','addEntries[0]']);
  assert.equal(details.at(-1).retry.allowAddEntries,true);
  assert.doesNotMatch(JSON.stringify(details),/Rejected/);
});

test('after adopting all good operations, a resumed review still offers the unfilled edit and pair suggestion',()=>{
  const {env,ai,lib,actor,book,edit,plan,retry}=setup();
  env.addEventListener=()=>{};
  vm.runInContext(read('js/record-edits.js'),env);
  const studio=['state','create','edit','review','render','index'].map(n=>read('src/studio/'+n+'.js')).join('\n');
  const {keepPendingReview,restorePendingReview}=vm.runInContext('(function(root){'+studio+
    '\nreturn {keepPendingReview,restorePendingReview};})(globalThis)',env);
  const pair=plan(report(good,bad)),target=ai.proposal(lib,'edit',{changes:[cardEdit({name:'New pilot',scenario:42})]},edit());
  for(const p of [pair,target]){
    p.result.rawReply='local diagnostic';
    ai.commit(lib,p);
  }
  const messages=[],state={pairSelection:{cardId:'0',bookId:0,entries:null,note:''},plans:[pair,target],kind:'character'};
  keepPendingReview(state,messages);
  assert.doesNotMatch(JSON.stringify(messages),/local diagnostic/);
  const restored={...state,plans:[]};
  restorePendingReview(restored,structuredClone({messages}),actor,book);
  const [oldPair,oldEdit]=restored.plans;
  assert.equal(oldPair.operations[0].applied,true);assert.equal(oldEdit.operations[0].applied,true);
  assert.equal(retry(oldPair,oldPair.result.omittedDetails[0]).rewrite.changes[0].field,'content');
  assert.equal(ai.retryEditOmission(lib,oldEdit,oldEdit.omitted[0]).targets[0].fields[0],'scenario');
});

test('edit isolates malformed items, unknown fields, invalid types, clears, damaged text and locks',()=>{
  const {ai,lib,edit,actor}=setup();
  actor.lockedFields=['name'];
  const context=edit(),raw={changes:[false,entryEdit(null),entryEdit({content:'Other'},'00'),{...entryEdit({}),action:'delete'},
    cardEdit({name:'Locked',description:'Dusk',scenario:' ',tags:[42],personality:'Bad\ud800',first_mes:'Unselected',
      unknown:'No',alternate_greetings:'Invalid'},'0'),entryEdit({content:'Dock',keys:['ok','\udfff']},0)],
    omitted:[{reason:'fake'}],rawReply:'fake',recordId:'fake',lockedSkipped:[{id:'00'}]};
  const result=ai.validate('edit',raw,context);
  assert.deepEqual(plain(result.changes),[cardEdit({description:'Dusk'}),entryEdit({content:'Dock'},'0')]);
  assert.deepEqual(plain(result.lockedSkipped.map(x=>x.field)),['name']);
  assert.deepEqual(plain(result.omitted.map(x=>x.field)),['','','','','scenario','tags','personality','first_mes','unknown','alternate_greetings','keys']);
  assert.equal(result.omitted[2].id,'00');assert.equal(result.omitted[4].name,'Pilot');
  assert.equal(result.omitted.at(-1).name,'Dock');assert.equal(result.omitted.at(-1).id,'0');
  assert.match(result.omitted[4].reason,/清空/);assert.match(result.omitted[5].reason,/格式/);
  assert.equal(result.omitted[6].reason,'pair.invalidValue');assert.match(result.omitted[7].reason,/未选中/);
  assert.doesNotMatch(JSON.stringify(result),/fake|Unselected/);
  const snapshot=plain(result.omitted);
  result.omitted[0].reason='forged';result.omitted.push({reason:'forged'});
  const plan=ai.proposal(lib,'edit',result,context);
  assert.deepEqual(plain(plan.omitted),snapshot);assert.equal(plan.operations.length,2);
  assert.deepEqual(plain(plan.editTargets),context.targets.map(({target,id,fields})=>({target,id,fields})));
  assert.doesNotMatch(JSON.stringify(plan.editBefore),/Private|Unselected/);
  assert.throws(()=>ai.retryEditOmission(lib,plan,plan.omitted[7]),/pair.outside/);
  assert.throws(()=>ai.retryEditOmission(lib,plan,plan.omitted[8]),/pair.outside/);
});

test('edit normalization preserves an unsupported property for validation instead of dropping it',()=>{
  const {env,ai,edit}=setup();
  const raw={changes:[cardEdit({description:'Dusk',['__proto__']:{ignored:true}})]};
  const {result}=env.NIJANCreationOutput.normalizeTask('edit',raw);
  const checked=ai.validate('edit',result,edit());
  assert.deepEqual(plain(checked.changes),[cardEdit({description:'Dusk'})]);
  assert.equal(checked.omitted[0].field,'__proto__');
});

test('duplicate edit targets drop all contenders across mixed IDs, leaving independent fields intact',()=>{
  const {ai,edit,dock}=setup();
  const context=edit();
  context.targets.push({...entryEdit(['content'],'00'),value:{...dock,id:'00'}});
  for(const first of ['A',null]){
    const result=ai.validate('edit',{changes:[cardEdit({scenario:first,description:'Revised'}),
      cardEdit({scenario:'B'},'0'),cardEdit({scenario:'C'}),entryEdit({content:'Zero'}),entryEdit({content:'Other'},'00')]},context);
    assert.deepEqual(plain(result.changes),[cardEdit({description:'Revised'}),entryEdit({content:'Zero'},'0'),entryEdit({content:'Other'},'00')]);
    assert.deepEqual(plain(result.omitted.map(x=>x.reason)),['同一个栏位出现了多份修改。']);
  }
});

test('invalid-only and control replies still fail, while read-only skips remain separate',()=>{
  const {ai,edit,dock}=setup(),validate=raw=>ai.validate('edit',raw,edit());
  for(const [raw,why] of [[null,/结果对象/],[{changes:{}},/修改清单/],[{changes:[null]},/修改项格式/],
    [{changes:[cardEdit({tags:2})]},/格式不正确/],[{changes:[cardEdit({scenario:''})]},/清空/],
    [{changes:[cardEdit({scenario:'A'}),cardEdit({scenario:'B'},'0')]},/多份修改/],
    [{changes:[entryEdit({content:'\ud800'})]},/pair.invalidValue/],[{changes:[],status:'error'},/未完成/],
    [{status:'needs_input',question:'Which?',changes:[cardEdit({name:'X'})]},/Which/]])assert.throws(()=>validate(raw),why);
  dock.locked=true;
  const result=validate({changes:[{...entryEdit({}),action:'delete_entry'},entryEdit({content:2}),cardEdit({scenario:0})]});
  assert.equal(result.changes.length,0);assert.deepEqual(plain(result.lockedSkipped.map(x=>x.action)),['delete-entry','set']);
  assert.equal(result.omitted.length,1);assert.equal(result.omitted[0].field,'scenario');
});

test('a narrow edit appends to the same preview without replacing applied or skipped operations and undo',()=>{
  const {ai,lib,edit,actor,dock}=setup();
  const original=plain(lib),p=ai.proposal(lib,'edit',{changes:[cardEdit({description:'Evening',scenario:'Storm'}),
    entryEdit({content:2,comment:' '})]},edit());
  const first=p.operations[0],second=p.operations[1],receipt=ai.commit(lib,p,[first.key]);
  second.selected=false;second.rejected=true;
  const [item,other]=p.omitted,before=plain(p);
  const narrow=ai.retryEditOmission(lib,p,item);
  assert.deepEqual(plain(narrow.targets),[{...entryEdit(['content']),value:{id:0,content:'Low tide.'}}]);
  assert.doesNotMatch(JSON.stringify(narrow),/Private|Storm|Evening|Unrelated/);
  for(const change of [entryEdit({content:''}),entryEdit({comment:'x'}),entryEdit({content:'x'},'00'),cardEdit({description:'x'}),
    entryEdit({content:'x',keys:[]}),entryEdit({content:'Low tide.'})]){
    assert.throws(()=>ai.mergeEditOmission(lib,p,item,{changes:[change]}));
  }
  const result=ai.validate('edit',{changes:[entryEdit({content:'High tide.'},'0')]},narrow);
  const merged=ai.mergeEditOmission(lib,p,item,result);
  assert.deepEqual(plain(p),before);assert.equal(merged.id,p.id);assert.equal(merged.operations.length,3);
  assert.equal(merged.operations[0],first);assert.equal(first.applied,true);assert.equal(merged.operations[1],second);
  assert.ok(second.rejected && !second.selected);assert.equal(merged.omitted[0],other);assert.equal(merged.omitted.length,1);
  assert.equal(dock.content,'Low tide.');assert.throws(()=>ai.retryEditOmission(lib,merged,item),/pair.stale/);
  const later=ai.commit(lib,merged,[merged.operations[2].key]);
  assert.equal(dock.content,'High tide.');assert.equal(actor.scenario,'Fog');
  ai.undo(lib,later,merged);ai.undo(lib,receipt,merged);assert.deepEqual(plain(lib),original);
});

test('edit retry checks current text, deletion, lock, selection and explicit clearing permission on both sides of the request',()=>{
  const {lib,ai,edit,actor,dock,book}=setup();
  actor.lockedFields=['name'];
  const selection={id:'0',field:'description',start:2,end:5,text:'day'};
  const p=ai.proposal(lib,'edit',{changes:[cardEdit({description:'Outside',name:'Locked',scenario:'Changed'})]},{...edit(),selection});
  const [item,other]=p.omitted;
  assert.match(item.reason,/选区外/);assert.match(other.reason,/以外的栏位/);
  assert.throws(()=>ai.retryEditOmission(lib,p,other),/以外的栏位/);
  assert.deepEqual(plain(ai.retryEditOmission(lib,p,item).selection),selection);
  assert.throws(()=>ai.mergeEditOmission(lib,p,item,{changes:[cardEdit({description:'Outside'})]}),/选区外/);
  const next=ai.mergeEditOmission(lib,p,item,{changes:[cardEdit({description:'A dusk shift.'},'0')]});
  assert.equal(next.operations[0].after,'A dusk shift.');
  const plan=ai.proposal(lib,'edit',{changes:[entryEdit({content:false}),cardEdit({name:'X'})]},{...edit(),allowClear:true});
  const [d]=plan.omitted,raw={changes:[entryEdit({content:''})]},before=plain(plan);
  assert.equal(ai.retryEditOmission(lib,plan,d).allowClear,true);
  assert.equal(ai.mergeEditOmission(lib,plan,d,raw).operations[0].after,'');
  const reject=why=>{
    assert.throws(()=>ai.retryEditOmission(lib,plan,d),why);
    assert.throws(()=>ai.mergeEditOmission(lib,plan,d,raw),why);
    assert.deepEqual(plain(plan),before);
  };
  dock.locked=true;reject(/只读锁/);delete dock.locked;
  dock.content='Manual';reject(/原稿已改变/);dock.content='Low tide.';
  book.entries.shift();reject(/原稿已改变/);
});

test('edit omissions show the selection error once and keep new lock or stale warnings separate',()=>{
  const {env,ai,lib,actor,edit}=setup();
  env.TAUI={state:{lib},t:key=>key};
  env.document={createElement:tag=>({tag,dataset:{},children:[],append(...items){this.children.push(...items);}})};
  const selection={id:'0',field:'description',start:2,end:5,text:'day'};
  const p=ai.proposal(lib,'edit',{changes:[cardEdit({description:'A dusk shift.',scenario:'Rain'})]},{...edit(),selection});
  const messages=plan=>{
    const host=env.document.createElement('section');host.querySelector=()=>null;
    env.TAPairReviewPanel.editOmissions(host,plan,{retry(){}});
    const row=host.children[0].children.find(el=>el.tag==='ul').children[0];
    return row.children.filter(el=>el.tag!=='strong').map(el=>[el.tag,el.textContent]);
  };
  assert.deepEqual(messages(p),[['p','模型修改了选中文字以外的栏位。']]);
  const partial=ai.proposal(lib,'edit',{changes:[cardEdit({description:'A dusk shift.',scenario:''})]},edit());
  const original=['p',partial.omitted[0].reason];
  actor.lockedFields=['scenario'];
  assert.deepEqual(messages(partial),[original,['small','只读锁已开启']]);
  delete actor.lockedFields;actor.scenario='Handwritten';
  assert.deepEqual(messages(partial),[original,['small','请求期间原稿已改变，请重新生成建议。']]);
});

test('semantic continuation still rejects bad edit deltas and draft refinement reports excluded fields',()=>{
  const {env,ai,edit,lib}=setup(),base={changes:[cardEdit({description:'Saved'})]};
  for(const delta of [[entryEdit({keys:[2]})],[cardEdit({first_mes:'bad'})],[entryEdit({content:'X'}),entryEdit({content:'Y'},'0')]]){
    assert.throws(()=>env.NIJANCreationOutput.mergeContinued('edit',base,{changes:delta},edit()));
    assert.deepEqual(base,{changes:[cardEdit({description:'Saved'})]});
  }
  const raw={character:{name:'Guard',description:'Draft',scenario:'Fog'}},virtual=ai.copy(lib);
  const p=ai.proposal(virtual,'create:character',raw,{brief:'Port'});p.result=raw;ai.commit(virtual,ai.copy(p));
  const value=p.operations[0].value;
  const refined=env.NIJANCreation.refinePlan(virtual,p,{changes:[cardEdit({description:'Updated',scenario:4},value.id)]},
    {targets:[{...cardEdit(['description','scenario'],value.id),value}],instruction:'Polish'});
  assert.equal(refined.count,1);assert.equal(refined.omitted[0].field,'scenario');
  assert.equal(refined.plan.result.character.description,'Updated');assert.equal(refined.plan.result.character.scenario,'Fog');
  assert.equal(value.description,'Draft');assert.equal(lib.characters.length,1);
});

test('model records partial edits, never replays rejected values, and blocks a custom header echo',async()=>{
  const {model,calls,edit,replies,lib,ai}=setup(),context=edit();
  model.save({customHeaders:{'X-Route':'synthetic-route-only'}});
  replies.push({changes:[cardEdit({description:'First',scenario:{bad:'REJECTED BODY',note:'Bearer synthetic-only'}})],omitted:[{reason:'fake'}]});
  const result=await model.runTask('edit',context),record=model.history().at(-1);
  assert.equal(record.status,'partial');assert.equal(result.recordId,record.id);
  assert.match(result.rawReply,/REJECTED BODY/);assert.equal(result.omitted.length,1);
  assert.doesNotMatch(result.rawReply,/synthetic-only/);assert.match(result.rawReply,/•••/);
  const p=ai.proposal(lib,'edit',result,context);assert.equal(p.result.rawReply,result.rawReply);
  replies.push({changes:[cardEdit({scenario:'Night'})]});
  const valid=await model.runTask('edit',{...context,previousProposal:result});
  assert.equal(valid.rawReply,undefined);assert.equal(valid.recordId,undefined);assert.equal(model.history().at(-1).status,'validated');
  assert.doesNotMatch(JSON.stringify(calls.at(-1).messages),/REJECTED BODY|rawReply|fake/);
  replies.push({changes:[cardEdit({scenario:'synthetic-route-only',description:42})]});
  await assert.rejects(model.runTask('edit',ai.retryEditOmission(lib,p,p.omitted[0])),{code:'header-echo'});
  assert.equal(model.history().at(-1).output,'');
});

test('every new phrase and template has six matching translations',()=>{
  const {labels}=setup();
  for(const key of ['只重拟这条','只补写这一项','修改项格式不正确。','模型返回的字段必须是对象。','模型返回了不支持的栏位。',
    'pair.editOmitted','pair.draftPartial']){
    const row=labels[key],tokens=s=>(s.match(/\{[^{}]+\}/g) || []).sort();
    for(const lang of ['zh','en','ja','ru','ko','th']){
      assert.ok(row?.[lang]?.trim(),key+' '+lang);
      assert.deepEqual(tokens(row[lang]),tokens(row.zh),key+' '+lang);
    }
  }
});

test('Studio stays within the six-file limit and preserves the shell and Studio public signatures',()=>{
  const files=readdirSync(new URL('../src/studio/',import.meta.url)).filter(f=>f.endsWith('.js'));
  assert.equal(files.length,6);
  for(const file of files)assert.ok(read('src/studio/'+file).trimEnd().split(/\r?\n/).length<=700,file);
  const context=vm.createContext({TACollectionControls:{},addEventListener(){}});
  for(const name of ['ui','studio'])vm.runInContext(read('js/'+name+'.js'),context);
  const signature=api=>Reflect.ownKeys(api).map(k=>k+'/'+(typeof api[k]==='function'?api[k].length:typeof api[k])).join(' ');
  assert.equal(signature(context.TAUI),[
    'hint/1 readImage/1 commitCurrentLibrary/1 bindWork/2 editingRevision/0 ROUTES/object state/object esc/1 pageTitleMarkup/0',
    'toast/1 ask/1 dialogTabStops/1 downloadBlob/2 downloadText/3 downloadJson/2 pickFile/2 readText/1 readDataUrl/1 copyText/1',
    'safeName/1 assetById/1 imageUrl/1 isPreviewBlob/2 charById/1 selected/2 matchQuery/1 markDirty/3 flush/0 commitLibrary/1',
    'applyTheme/0 ensureTheme/0 go/1 openAddress/1 setAddress/1 renderStage/0 show/1 flyPlane/1 openSettings/0 field/3 fold/4',
    'mountFolds/2 area/3 text/3 bindFields/3 picker/3 bindPicker/2 empty/4 confirmLoadDemo/0 confirmClear/0 mount/1 t/2',
    'estimateLength/1 mountLengths/1 showExport/2 fillLesson/2 enhanceSelect/1 readFolders/1'].join(' '));
  assert.equal(signature(context.NIJANStudio),[
    'openPlaytest/0 render/1 openFor/1 openPair/2 openDraft/1 recoverWork/5 recoverOutput/2 migrateSessionDrafts/1',
    'refreshSavedDrafts/0 flushPersist/0 paintConnection/0 selectKit/0 worldTestPlans/1 resetAfterClear/0 running/0 entryTitle/1',
    'cardContent/1 bookContent/1 reference/0 modelReference/1 openSource/2 editContext/1 formatValue/1 applyExternal/1'].join(' '));
});
