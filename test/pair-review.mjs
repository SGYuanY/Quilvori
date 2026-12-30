import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

function fixture(selection=null){
  const env=vm.createContext({console,crypto:webcrypto,structuredClone});
  for(const name of ['formats','store','entry-impact','library-actions','pair-review','ai-tasks','history']){
    vm.runInContext(fs.readFileSync(new URL('../js/'+name+'.js',import.meta.url),'utf8'),env,{filename:name});
  }
  const lib=env.TAStore.emptyLibrary();
  lib.characters=[{id:0,name:'Alder',description:'The ferry sails at noon.',tags:['Harbor'],creator:'Private credit',source:{privateNote:'Hidden source'}}];
  lib.worldBooks=[{id:0,name:'Almanac',description:'Harbor notes.',entries:[
    {id:0,comment:'Ferry',content:'The ferry leaves at dusk.',keys:['ferry'],constant:false,originalPayload:'Private extension'},
    {id:1,comment:'Keeper',content:'The station closes at night.',keys:[]},
  ]}];
  const core=env.TAPairReview,ai=env.NIJANAI;
  const context={...core.manuscripts(lib.characters[0],lib.worldBooks[0],selection),intent:'revise',language:'en',instruction:''};
  return {lib,core,ai,context,history:env.TAHistory};
}
const card={target:'character',id:'0',field:'description',quote:'at noon'};
const entry={target:'entry',id:'0',field:'content',quote:'at dusk'};
const report=()=>({summary:'The ferry is scheduled at two different times.',suggestions:[{
  title:'Align the departure',advice:'Use the evening departure in both texts.',sources:[card,entry],changes:[
    {target:'character',id:0,field:'description',value:'The ferry sails in the evening.'},
    {target:'entry',id:'0',field:'content',value:'The ferry leaves in the evening.'},
    {target:'book',id:'0',field:'description',value:'Evening crossings.'},
  ]}]});
const plain=x=>JSON.parse(JSON.stringify(x));

test('C11 isolated surrogates in replacement text cannot consume another suggestion or reach the manuscript',()=>{
  const {ai,lib,context}=fixture();
  const raw=report(),safe=raw.suggestions[0];
  raw.suggestions.unshift({...safe,changes:[{...safe.changes[0],value:'bad\ud800'}]},
    {...safe,changes:[{...safe.changes[1],field:'keys',value:['\udfff']} ]});
  const result=ai.validate('pair-review',raw,context);
  assert.deepEqual(plain(result.omitted),[{number:1,reason:'pair.invalidValue'},{number:2,reason:'pair.invalidValue'}]);
  assert.equal(result.suggestions.length,1);assert.equal(raw.suggestions[0].changes[0].value,'bad\ud800');
  const plan=ai.proposal(lib,'pair-review',raw,context),op=plan.operations[0],before=structuredClone(lib);
  assert.throws(()=>ai.editOperation(plan,op,'\udfffbroken'),/pair.invalidValue/);
  assert.equal(op.after,safe.changes[0].value);
  op.after='old\ud800';
  assert.throws(()=>ai.commit(lib,plan),/pair.invalidValue/);
  assert.deepEqual(plain(lib),plain(before));
});

test('the request contains selected writing fields and whole entry text with typed, collection-scoped IDs',()=>{
  const {core,lib,context}=fixture(['0']);
  assert.deepEqual(plain(context.book.entries.map(e=>e.id)),[0]);
  assert.equal(context.card.id,0);assert.equal(context.book.scope.totalEntries,2);
  assert.equal(context.book.entries[0].constant,false);
  assert.doesNotMatch(JSON.stringify(context),/Hidden source|Private credit|Private extension|station closes/);
  lib.worldBooks[0].entries.push(...Array.from({length:70},(_,i)=>({id:i+2,content:'Unabridged entry '+i})));
  assert.equal(core.manuscripts(lib.characters[0],lib.worldBooks[0],null).book.entries.at(-1).content,'Unabridged entry 69');
  assert.throws(()=>core.manuscripts(lib.characters[0],lib.worldBooks[0],['absent']),/pair.chooseEntries/);
});

test('advice alone permits an empty report and blank-field evidence but cannot carry edits',()=>{
  const {ai,context}=fixture();context.intent='advice';
  assert.equal(ai.validate('pair-review',{summary:'Consistent.',suggestions:[]},context).suggestions.length,0);
  assert.throws(()=>ai.validate('pair-review',report(),context),/pair.adviceOnly/);
  const r=report();r.suggestions[0].changes=[];r.suggestions[0].sources=[{target:'character',id:0,field:'scenario',quote:''}];
  assert.equal(ai.validate('pair-review',r,context).suggestions.length,1);
  r.suggestions[0].sources=[{...card,quote:''}];assert.throws(()=>ai.validate('pair-review',r,context),/pair.badQuote/);
});

test('bad citations, excluded entries, register fields, duplicate changes and unselected follow-up fields are rejected',()=>{
  const {ai,context}=fixture([0]);
  const mutate=(fn,why)=>{const r=report();fn(r.suggestions[0]);assert.throws(()=>ai.validate('pair-review',r,context),why);};
  mutate(s=>s.sources[0]={...card,quote:'at dusk'},/pair.badQuote/);
  mutate(s=>s.sources[0]={...entry,id:1},/pair.outside/);
  mutate(s=>s.changes[0].field='avatarAssetId',/pair.outside/);
  mutate(s=>s.changes[0].field='__proto__',/pair.outside/);
  mutate(s=>s.changes[1].field='constant',/pair.outside/);
  mutate(s=>s.changes[0].value='',/pair.invalidValue/);
  mutate(s=>s.changes[1]={target:'entry',id:0,field:'keys',value:'word'},/pair.invalidValue/);
  mutate(s=>s.changes.push({...s.changes[0],id:'0'}),/pair.duplicate/);
  context.selectedAdvice=[{title:'One choice',advice:'Keep dusk',sources:[entry]}];
  assert.throws(()=>ai.validate('pair-review',report(),context),/pair.outside/);
});

test('16.5B failed selections identify the exact protocol address without quoting the manuscript or replacement',()=>{
  const {core,context}=fixture();
  context.selectedAdvice=[{title:'Selected',advice:'Revise',sources:[entry]}];
  const source={...entry,quote:'The ferry leaves at dusk.'};
  for(const [writes,detail] of [
    [{changes:[{target:'character',id:0,field:'post_history_instructions',value:'private replacement'}]},
      'changes[0].selectedAdvice · character / 0 / post_history_instructions'],
    [{changes:[{target:'entry',id:'0',field:'comment',value:'private replacement'}]},
      'changes[0].selectedAdvice · entry / 0 / comment'],
    [{deleteEntries:[{id:1,reason:'private reason'}]},'deleteEntries[0].selectedAdvice · entry / 1'],
    [{sources:[card],addEntries:[{comment:'New',content:'private body'}]},'addEntries[0].selectedAdvice'],
    [{sources:[{...source,quote:'sk-private-key'}]},'sources[0] · entry / 0 / content'],
  ]){
    const item={title:'Review',advice:'Edit',sources:[source],...writes};
    assert.throws(()=>core.validate({summary:'Plan',suggestions:[item]},context),err=>{
      assert.equal(err.code,'pair-validation');assert.equal(err.detail,detail);
      assert.equal(err.message,detail.startsWith('sources')?'pair.badQuote':'pair.outside');
      assert.doesNotMatch(JSON.stringify(err),/private|ferry leaves/);return true;
    });
  }
  assert.match(core.prompt,/intent=advice.*栏位本身.*sources.*""/);
  assert.match(core.prompt,/enabled.*constant.*selective.*position.*depth.*order.*只读.*addEntries/);
});

test('card, book header and entry zero apply as one ordinary receipt and undo restores all three',()=>{
  const {lib,ai,context}=fixture();const before=JSON.stringify(lib);
  const p=ai.proposal(lib,'pair-review',report(),context);assert.equal(JSON.stringify(lib),before);
  const receipt=ai.commit(lib,p);assert.equal(receipt.operations.length,3);
  assert.equal(lib.worldBooks[0].entries[0].content,'The ferry leaves in the evening.');
  assert.equal(lib.worldBooks[0].description,'Evening crossings.');
  assert.equal(lib.characters[0].description,'The ferry sails in the evening.');
  ai.undo(lib,receipt,p);assert.equal(JSON.stringify(lib),before);
});

test('a whole-book review keeps independent verified suggestions and excludes every conflicting suggestion',()=>{
  const {lib,core,ai}=fixture();
  const book=lib.worldBooks[0];
  book.entries.push(...Array.from({length:21},(_,i)=>({id:i+2,content:'Signal at pier '+(i+2)})));
  const context={...core.manuscripts(lib.characters[0],book,null),intent:'revise',instruction:'Check the harbor'};
  const suggestion=(id,value)=>({title:'Pier '+id,advice:'Clarify the signal',sources:[{target:'entry',id,field:'content',quote:'Signal'}],
    changes:[{target:'entry',id,field:'content',value}]});
  const invalid=suggestion(2,'Discard me');
  invalid.changes.push({target:'entry',id:99,field:'content',value:'Outside'});
  const input={summary:'Check the signals.',suggestions:[
    invalid,suggestion(2,'New signal'),suggestion(3,'Option A'),suggestion(3,'Option B'),
    {...suggestion(4,'Bad quote'),sources:[{...entry,quote:'not in this book'}]},suggestion(22,'Last signal'),
  ]};
  const plan=ai.proposal(lib,'pair-review',input,context);
  assert.equal(plan.pair.count,23);
  assert.deepEqual(plain(plan.result.suggestions.map(s=>s.title)),['Pier 2','Pier 22']);
  assert.deepEqual(plain(plan.result.omitted),[
    {number:1,reason:'pair.outside'},{number:3,reason:'pair.duplicate'},
    {number:4,reason:'pair.duplicate'},{number:5,reason:'pair.badQuote'},
  ]);
  assert.deepEqual(plain(plan.operations.map(op=>op.entryId)),[2,22]);
  const before=JSON.stringify(lib),receipt=ai.commit(lib,plan);
  assert.equal(book.entries[3].content,'Signal at pier 3');
  ai.undo(lib,receipt,plan);assert.equal(JSON.stringify(lib),before);
  assert.throws(()=>ai.validate('pair-review',{...input,suggestions:input.suggestions.slice(2,4)},context),/pair.duplicate/);
  assert.equal(ai.validate('pair-review',{summary:'Clear',suggestions:[],omitted:[{number:99,reason:'fake'}]},context).omitted?.length||0,0);
});

test('stale sources reject the entire batch, while separately accepting the reviewed changes remains possible',()=>{
  const {core,lib,ai,context}=fixture();
  const plan=ai.proposal(lib,'pair-review',report(),context);
  lib.worldBooks[0].entries[0].content='A later handwritten schedule.';
  assert.throws(()=>ai.commit(lib,plan),/pair.stale/);
  assert.equal(lib.characters[0].description,context.card.description);
  assert.throws(()=>ai.proposal(lib,'pair-review',report(),context),/pair.stale/);
  lib.worldBooks[0].entries[0].content=context.book.entries[0].content;
  ai.commit(lib,plan,[plan.operations[0].key]);
  assert.doesNotThrow(()=>core.checkSources(lib,plan,[0]));
  ai.commit(lib,plan,[plan.operations[1].key]);
  assert.equal(lib.worldBooks[0].description,'Harbor notes.');
  lib.characters=[];assert.throws(()=>ai.commit(lib,plan,[plan.operations[2].key]),/pair.stale/);
});

const review=(...items)=>({summary:'Harbor review',suggestions:items});
const suggestion=(title,ops={})=>({title,advice:'Coordinate the ferry.',sources:[entry],...ops});
const add={comment:'Bell',content:'Ring at dusk.',keys:['bell'],secondaryKeys:[],position:'at_depth',depth:0,order:0,enabled:false,constant:true,selective:false};
const del={id:'0',reason:'Already covered by the card.'};
test('understanding is read-only, validates all four question slots and passes only answered questions to revision',()=>{
  const {core,ai,lib,context}=fixture();
  const raw={understanding:'Check the departure.',scopeNote:'One card and two entries.',assumptions:['A single crossing.'],
    questions:[{question:'When?',hint:'Sets the schedule.',options:['Noon','Dusk']},{question:'Where?'}]};
  const ask={...context,intent:'clarify'},before=JSON.stringify(lib);
  assert.equal(ai.proposal(lib,'pair-review',raw,ask).operations.length,0);
  for(const extra of [{changes:[{}]},{addEntries:[add]},{deleteEntries:[del]},{suggestions:[]},
    {questions:Array(5).fill(raw.questions[0])},{questions:[{question:'?',changes:[{}]}]},{assumptions:[false]}]){
    assert.throws(()=>core.validate({...raw,...extra},ask),/pair.invalid/);
  }
  assert.equal(core.validate({...raw,questions:Array(4).fill({question:'?'})},ask).questions.length,4);
  const clarifications=core.confirm(core.validate(raw,ask),[' Dusk ',' '],' Calendar time ');
  assert.deepEqual(plain(clarifications),{understanding:raw.understanding,assumptions:raw.assumptions,
    questions:[{question:'When?',answer:'Dusk'}],correction:'Calendar time'});
  for(const intent of ['advice','revise']){
    assert.deepEqual(plain(ai.proposal(lib,'pair-review',review(suggestion('Check time')),{...context,intent,clarifications}).pair.clarifications),plain(clarifications));
  }
  assert.equal(JSON.stringify(lib),before);
});

test('entry inputs are allowlisted, cite real text and stay inside the selected scope even with ID zero',()=>{
  const {core,ai,lib,context}=fixture(['0']);
  const r=review(suggestion('Bell',{changes:[{action:'add_entry',...add},{action:'delete_entry',entryId:0,reason:del.reason}]}));
  const plan=ai.proposal(lib,'pair-review',r,context);
  assert.deepEqual(plain(plan.operations.map(op=>op.kind)),['add-entry','delete-entry']);
  assert.deepEqual(plain(plan.operations[0].path),['worldBooks']);assert.equal(plan.operations[0].id,0);
  assert.ok(plan.operations[0].value.id);assert.equal(plan.operations[1].entryId,0);assert.equal(plan.operations[1].beforeIndex,0);
  for(const patch of [{comment:' '},{content:''},{id:0},{stExtensions:{}},{keys:'bell'},{secondaryKeys:[12]},
    {constant:0},{enabled:1},{selective:'yes'},{position:'anywhere'},{depth:-1},{order:NaN}]){
    assert.throws(()=>core.validate(review(suggestion('Bad',{addEntries:[{...add,...patch}]})),context),/pair.invalidValue/);
  }
  assert.throws(()=>core.validate(review(suggestion('Outside',{deleteEntries:[{...del,id:1}]})),context),/pair.outside/);
  assert.throws(()=>core.validate(review(suggestion('Empty reason',{deleteEntries:[{...del,reason:' '}]})),context),/pair.invalidValue/);
  for(const ops of [{changes:r.suggestions[0].changes},{addEntries:[add]},{deleteEntries:[del]}]){
    assert.throws(()=>core.validate(review(suggestion('OK'),suggestion('No edits',ops)),{...context,intent:'advice'}),/pair.adviceOnly/);
    assert.throws(()=>core.validate(review({...suggestion('Bad citation',ops),sources:[{...entry,quote:'absent'}]}),context),/pair.badQuote/);
  }
  const differentTypes={...context,card:{...context.card,id:'0'},book:{...context.book,id:'0',entries:context.book.entries.map(e=>({...e,id:String(e.id)}))}};
  assert.equal(ai.proposal(lib,'pair-review',r,differentTypes).operations[1].entryId,0);
});

test('no conflicting suggestion wins a set vs delete or repeated delete, including within a suggestion',()=>{
  const {core,context}=fixture();
  const edit={target:'entry',id:0,field:'keys',value:['bell']};
  const input=review(suggestion('set',{changes:[edit]}),suggestion('delete',{deleteEntries:[del]}),
    suggestion('delete again',{deleteEntries:[{...del,id:0}]}),suggestion('independent',{addEntries:[add]}));
  const result=core.validate(input,context);
  assert.deepEqual(plain(result.omitted),[1,2,3].map(number=>({number,reason:'pair.duplicate'})));
  assert.deepEqual(plain(result.suggestions.map(s=>s.title)),['independent']);
  for(const bad of [{changes:[edit],deleteEntries:[del]},{deleteEntries:[del,{...del,id:0}]}]){
    assert.throws(()=>core.validate(review(suggestion('same suggestion',bad)),context),/pair.duplicate/);
  }
});

test('nested mutations are preflighted atomically, snapshotted on the owning book and undone without losing opaque data or order',()=>{
  const {lib,ai,context,history}=fixture(),book=lib.worldBooks[0];
  Object.assign(book.entries[0],{stExtensions:{vendor:{future:[false,0,{raw:' a\n b '}]}},originalPayload:{z:1,a:[{},null]}});
  book.entries.push({id:2,comment:'Third',content:'Keep it.'});
  const ctx={...context,book:{...context.book,entries:[...context.book.entries,book.entries[2]]}};
  const before=JSON.stringify(lib);
  const raw=review(suggestion('Add',{addEntries:[add]}),suggestion('Remove',{deleteEntries:[del,{id:1,reason:'Also repeated.'}]}));
  const p=ai.proposal(lib,'pair-review',raw,ctx);
  const [added,removed]=p.operations;assert.notEqual(removed.before.stExtensions,book.entries[0].stExtensions);
  const shadow=history.preview(p,null,lib);
  assert.equal(shadow.scoped,true);assert.deepEqual(plain(shadow.works.map(([k,v])=>[k,v.id])),[['worldBooks',0]]);
  assert.ok(history.diff(book,shadow.next.worldBooks[0]).some(c=>c.before?.id===0 && !c.after));
  assert.equal(JSON.stringify(lib),before);
  book.entries[0].originalPayload.z=9;
  assert.throws(()=>ai.commit(lib,p));assert.equal(book.entries.length,3);assert.ok(p.operations.every(op=>!op.applied));
  book.entries[0].originalPayload.z=1;
  const receipt=ai.commit(lib,p);
  assert.deepEqual(book.entries.map(e=>e.id),[2,added.value.id]);book.entries.at(-1).content='Later handwriting';
  assert.throws(()=>ai.undo(lib,receipt,p));assert.equal(book.entries.length,2);
  book.entries.at(-1).content=add.content;
  lib.dialogueTests.push({id:'later',bookId:'0',expectations:[{id:added.value.id}]});
  assert.throws(()=>ai.undo(lib,receipt,p),/已有后续引用/);assert.equal(book.entries.length,2);lib.dialogueTests.pop();
  book.entries.push({id:'0',content:'A new owner'});assert.throws(()=>ai.undo(lib,receipt,p));
  book.entries.pop();ai.undo(lib,receipt,p);assert.equal(JSON.stringify(lib),before);
  added.value.id='0';assert.throws(()=>ai.commit(lib,p));assert.equal(JSON.stringify(lib),before);
});

test('stepwise adoption tolerates its own entry removals and additions; successive feedback protects previously accepted work',()=>{
  const {core,ai,lib,context}=fixture();
  const raw=review(suggestion('Remove',{deleteEntries:[del]}),suggestion('Add',{addEntries:[add]}),
    suggestion('Describe',{changes:[{target:'character',id:'0',field:'description',value:'Sails at dusk.'}]}),
    suggestion('Skip',{changes:[{target:'book',id:'0',field:'description',value:'Evening harbor.'}]}));
  const p=ai.proposal(lib,'pair-review',raw,context);
  ai.commit(lib,p,[p.operations[0].key]);core.checkSources(lib,p,[1,2]);
  ai.commit(lib,p,[p.operations[1].key]);core.checkSources(lib,p,[2]);p.operations[3].rejected=true;
  const extras=core.followup(p,' Keep the bell. ');
  assert.equal(extras.followUpInstruction,'Keep the bell.');
  assert.deepEqual(plain(extras.previousProposal.suggestions.map(s=>s.operations[0].status)),['applied','applied','pending','rejected']);
  assert.doesNotMatch(JSON.stringify(extras),/Private extension|originalPayload|Ring at dusk/);
  const ctx={...core.manuscripts(lib.characters[0],lib.worldBooks[0],null),intent:'revise',...extras};
  const kept=core.validate(review({...suggestion('Repeat addition',{addEntries:[add]}),sources:[card]},
    {...suggestion('About the tide'),sources:[card]}),ctx);
  assert.deepEqual(plain(kept.omitted),[{number:1,reason:'已采用的修改受到保护'}]);
  const next=core.proposal(lib,ctx,kept,prefix=>prefix+'-next');
  assert.equal(core.followup(next,'Third round').previousProposal.kept.length,2);
  lib.worldBooks[0].entries.push({id:'0',content:entry.quote});assert.throws(()=>core.checkSources(lib,p,[2]),/pair.stale/);
});

test('citations fold whitespace only within one value, never joining array items or skipping punctuation',()=>{
  const {core,context}=fixture();
  context.card.description='Noon,\r\n\t  dusk\u00a0\u00a0or midnight.';
  context.card.tags=['A small\r\n  ferry','night watch'];
  const check=(quote,field='description')=>core.validate(review(suggestion('Time',{sources:[{...card,field,quote}]})),context);
  for(const quote of ['Noon,\r\n\t  dusk','Noon, dusk or midnight.','Noon,\t\tdusk\r\nor midnight.'])
    assert.equal(check(quote).suggestions[0].sources[0].quote,quote);
  assert.equal(check('small ferry','tags').suggestions.length,1);
  for(const quote of ['Noon dusk','Noon,dusk','Noon, the dusk','Noon, dusk and midnight.','Noon,\u200bdusk',' ','\r\n',''])
    assert.throws(()=>check(quote),/pair.badQuote/);
  assert.throws(()=>check('ferry night','tags'),/pair.badQuote/);
});

test('targeted rewrite sends only the cited and editable fields and cannot alter neighboring decisions',()=>{
  const {lib,core,ai,context}=fixture();
  const prior=ai.proposal(lib,'pair-review',review(
    suggestion('Card',{sources:[card],changes:[{...card,value:'Dawn.'}]}),
    suggestion('Ferry',{changes:[{...entry,value:'Locked handwritten edit.'}]}),
    suggestion('Book',{changes:[{target:'book',id:'0',field:'description',value:'More details.'}]})),context);
  const [first,locked,third]=prior.operations;
  const receipt=ai.commit(lib,prior,[first.key]);locked.selected=false;prior.lockedAdvice=[1];
  const current=core.manuscripts(lib.characters[0],lib.worldBooks[0],null);
  assert.throws(()=>core.rewrite(prior,1,'',current),/pair.outside/);
  const focused={...context,...core.rewrite(prior,2,'  More specific.  ',current)};
  assert.equal(focused.followUpInstruction,'More specific.');
  assert.deepEqual(plain(focused.card),{id:0});
  assert.deepEqual(plain(focused.book.entries),[{id:0,content:context.book.entries[0].content}]);
  assert.doesNotMatch(JSON.stringify(focused),/Keeper|Dawn|Locked handwritten edit|originalPayload/);
  const valid=suggestion('Book, revised',{changes:[{target:'book',id:0,field:'description',value:'Harbor schedule.'}]});
  for(const bad of [review(),review(valid,valid),review({...valid,sources:[{...card,quote:''}]}),
    review({...valid,changes:[{...entry,value:'Overwrite the lock.'}]}),
    review({...valid,addEntries:[add]}),review({...valid,deleteEntries:[del]})])
    assert.throws(()=>core.validate(bad,focused),/pair.invalid|pair.outside/);
  const next=ai.proposal(lib,'pair-review',review(valid),focused);
  Object.assign(prior,core.combine(prior,next,2));
  assert.deepEqual(plain(prior.result.suggestions.map(s=>s.title)),['Card','Ferry','Book, revised']);
  assert.deepEqual(plain(prior.lockedAdvice),[1]);
  assert.equal(prior.operations[0],first);assert.equal(first.applied,true);
  assert.equal(prior.operations[1],locked);assert.equal(locked.selected,false);
  assert.notEqual(prior.operations[2].key,third.key);assert.equal(prior.operations[2].adviceIndex,2);
  const r2=ai.commit(lib,prior,[prior.operations[2].key]);
  assert.equal(lib.worldBooks[0].description,'Harbor schedule.');
  ai.undo(lib,r2,prior);ai.undo(lib,receipt,prior);
  assert.equal(lib.characters[0].description,context.card.description);
  assert.equal(lib.worldBooks[0].description,context.book.description);
});

test('follow-up merges applied and locked rows with fresh evidence, and unlocking removes only the lock',()=>{
  const {lib,core,ai,context}=fixture();
  const current=()=>core.manuscripts(lib.characters[0],lib.worldBooks[0],null);
  const p=ai.proposal(lib,'pair-review',review(
    suggestion('Card',{sources:[card],changes:[{...card,value:'New departure.'}]}),
    suggestion('Replace me',{changes:[{target:'book',id:0,field:'description',value:'Pending.'}]}),
    suggestion('Retain',{sources:[card],changes:[{...entry,value:'A second departure.'}]})),context);
  const [applied,,locked]=p.operations;
  const saved=p.result.suggestions[2];locked.selected=false;locked.rejected=true;p.lockedAdvice=[2];
  ai.commit(lib,p,[applied.key]);
  const ctx={...context,...current(),...core.followup(p,'Change only the book description.')};
  assert.equal(ctx.previousProposal.suggestions[2].locked,true);
  const fresh=ai.proposal(lib,'pair-review',review(
    suggestion('Already applied',{changes:[{...card,value:'Overwrite earlier work.'}]}),
    suggestion('Same entry',{changes:[{...entry,field:'keys',value:['unexpected']}]}),
    suggestion('Remove',{deleteEntries:[del]}),
    suggestion('Book',{sources:[{...card,quote:'New departure.'}],changes:[{target:'book',id:0,field:'description',value:'New harbor.'}]})),ctx);
  assert.deepEqual(plain(fresh.result.omitted.map(o=>o.reason)),['已采用的修改受到保护','锁定的建议受到保护','锁定的建议受到保护']);
  Object.assign(p,core.combine(p,fresh));
  assert.deepEqual(plain(p.lockedAdvice),[1]);assert.equal(p.result.suggestions[1],saved);
  assert.deepEqual(plain(p.operations[1]),{...plain(locked),adviceIndex:1});
  assert.equal(p.operations[0].applied,true);assert.equal(p.operations[2].before,'Harbor notes.');
  core.checkSources(lib,p,[0,1,2]);
  p.lockedAdvice=[];
  const again={...context,...current(),...core.followup(p,'Unlock the ferry.')};
  assert.equal(core.validate(review(suggestion('Remove',{deleteEntries:[del]})),again).suggestions.length,1);
  assert.throws(()=>core.validate(review(suggestion('Overwrite',{changes:[{...card,value:'Too late.'}]})),again),/已采用/);
  lib.characters[0].description='A later manuscript.';
  assert.throws(()=>core.checkSources(lib,p,[1]),/pair.stale/);
  assert.throws(()=>core.checkSources(lib,p,[2]),/pair.stale/);
});

test('advice-only locks reserve cited fields across feedback and retain unchecked selections',()=>{
  const {lib,core,ai,context}=fixture();context.intent='advice';
  const p=ai.proposal(lib,'pair-review',review(suggestion('Book'),suggestion('Card',{sources:[card]})),context);
  p.pickedAdvice=[1];p.lockedAdvice=[0];
  const local={...context,...core.rewrite(p,1,'Check the voice.',context)};
  const fresh=ai.proposal(lib,'pair-review',review(suggestion('Voice',{sources:[card]})),local);
  Object.assign(p,core.combine(p,fresh,1));
  assert.deepEqual(plain(p.pickedAdvice),[1]);assert.equal(p.result.suggestions[0].title,'Book');
  const next=ai.proposal(lib,'pair-review',review(suggestion('Repeat'),suggestion('Tone',{sources:[card]})),
    {...context,...core.followup(p,'Keep the book advice.')});
  Object.assign(p,core.combine(p,next));
  assert.equal(p.operations.length,0);assert.deepEqual(plain(p.lockedAdvice),[0]);
  assert.deepEqual(plain(p.result.suggestions.map(s=>s.title)),['Book','Tone']);
  assert.deepEqual(plain(p.pickedAdvice),[1]);
});

test('partial adoption inside one suggestion retains its receipt and limits additions and removals',()=>{
  const {lib,core,ai,context}=fixture();
  const p=ai.proposal(lib,'pair-review',review(suggestion('Timing',{changes:[{...card,value:'New timing.'}],addEntries:[add],deleteEntries:[del]})),context);
  const [accepted]=p.operations,receipt=ai.commit(lib,p,[accepted.key]);
  const focused={...context,...core.rewrite(p,0,'Keep the timing.',core.manuscripts(lib.characters[0],lib.worldBooks[0],null))};
  assert.deepEqual(plain(focused.rewrite.changes),[]);
  assert.doesNotMatch(JSON.stringify(focused),/Private extension|New timing/);
  for(const invalid of [{changes:[{...card,value:'Overwrite.'}]},{addEntries:[add,add]},{deleteEntries:[{...del,id:1}]}])
    assert.throws(()=>core.validate(review(suggestion('Outside',invalid)),focused),/pair.outside/);
  const next=ai.proposal(lib,'pair-review',review(suggestion('Revised',{addEntries:[{...add,comment:'Lantern'}],deleteEntries:[del]})),focused);
  Object.assign(p,core.combine(p,next,0));assert.equal(p.operations[0],accepted);
  const r=ai.commit(lib,p);assert.deepEqual(lib.worldBooks[0].entries.map(e=>e.comment),['Keeper','Lantern']);
  ai.undo(lib,r,p);ai.undo(lib,receipt,p);
  assert.equal(lib.worldBooks[0].entries[0].originalPayload,'Private extension');
  assert.equal(lib.characters[0].description,context.card.description);
});

test('mixed adoption keeps manual edits aligned with the retained operations after single and general revisions',()=>{
  for(const single of [false,true]){
    const {lib,core,ai,context}=fixture();
    const bell={...add,comment:'Bell'},horn={...add,comment:'Horn'},keeper={id:1,reason:'Moved.'};
    const p=ai.proposal(lib,'pair-review',review(suggestion('Group',{
      changes:[{...card,value:'Today.'}],addEntries:[bell,horn],deleteEntries:[del,keeper],
    })),context);
    const [edit,first,second,,remove]=p.operations;
    const receipt=ai.commit(lib,p,[edit.key,(single?first:second).key,remove.key]);
    const live=core.manuscripts(lib.characters[0],lib.worldBooks[0],null);
    const ctx={...context,...live,...(single?core.rewrite(p,0,'One more.',live):core.followup(p,'Finish.'))};
    const revised=single?review(suggestion('New',{addEntries:[{...add,comment:'Beacon'}],deleteEntries:[del]})):review();
    Object.assign(p,core.combine(p,ai.proposal(lib,'pair-review',revised,ctx),single?0:undefined));
    const item=p.result.suggestions[0];
    assert.deepEqual(plain(item.addEntries.map(e=>e.comment)),single?['Bell','Beacon']:['Horn']);
    assert.deepEqual(plain(item.deleteEntries.map(e=>e.id)),single?[1,0]:[1]);
    if(single)ai.editOperation(p,p.operations.find(op=>op.kind==='add-entry' && !op.applied),
      {comment:'Pier',content:'New pier.',keys:[],secondaryKeys:[]});
    ai.undo(lib,receipt,p);
    ai.editOperation(p,edit,'Tomorrow.');
    ai.editOperation(p,single?first:second,{comment:'Horn again',content:'Ring.',keys:['horn'],secondaryKeys:[]});
    assert.equal(item.changes[0].value,'Tomorrow.');
    assert.deepEqual(plain(item.addEntries.map(e=>e.comment)),single?['Horn again','Pier']:['Horn again']);
  }
});

test('a single rewrite cannot use a different field of an entry reserved by a sibling lock',()=>{
  const {lib,core,ai,context}=fixture();
  const p=ai.proposal(lib,'pair-review',review(
    suggestion('Ferry',{changes:[{...entry,value:'Handwritten.'}]}),
    suggestion('Keys',{changes:[{...entry,field:'keys',value:['tide']}]})),context);
  p.lockedAdvice=[0];
  const current={...context,...core.rewrite(p,1,'Change keys.',context)};
  const fresh=ai.proposal(lib,'pair-review',review(suggestion('New keys',{changes:[{...entry,field:'keys',value:['seal']}]})),current);
  assert.throws(()=>core.combine(p,fresh,1),/锁定的建议受到保护/);
  assert.deepEqual(plain(p.operations.map(op=>op.after)),['Handwritten.',['tide']]);
});
