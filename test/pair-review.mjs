import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

function fixture(selection=null){
  const env=vm.createContext({console,crypto:webcrypto,structuredClone});
  for(const name of ['store','entry-impact','library-actions','pair-review','ai-tasks']){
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
  return {lib,core,ai,context};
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
