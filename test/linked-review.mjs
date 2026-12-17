import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

function fixture(){
  const env=vm.createContext({crypto:webcrypto,structuredClone,console});
  for(const name of ['store','entry-impact','library-actions','linked-review','ai-tasks','backup-review']){
    vm.runInContext(readFileSync(new URL('../js/'+name+'.js',import.meta.url),'utf8'),env,{filename:name});
  }
  const lib=env.TAStore.emptyLibrary();
  const book={id:0,name:'Almanac',description:'PRIVATE book notes',entries:[
    {id:0,comment:'Pier',content:'The ferry leaves at midnight.',keys:['ferry']},
    {id:1,content:'PRIVATE unrelated entry'},
  ]};
  lib.worldBooks.push(book);
  lib.characters.push({id:0,name:'Pilot',embeddedBookId:'0',description:'The ferry sails at noon. PRIVATE adjoining sentence.',
    alternate_greetings:['The ferry sails at noon. The bell rings at noon.','PRIVATE alternate']},
    {id:'other',name:'Pilot',source:{embeddedBookId:0},description:'At noon the last ship leaves.'},
    {id:'excluded',name:'Secret keeper',embeddedBookId:'elsewhere',source:{embeddedBookId:0},description:'Unrelated ferry.'});
  const core=env.TALinkedReview,ai=env.NIJANAI;
  const change=core.source(book,book.entries[0],'The ferry leaves at noon.');
  return {core,ai,lib,book,change,store:env.TAStore,backups:env.TABackupReview};
}
const json=v=>JSON.parse(JSON.stringify(v));
const finding=(passage,quote,replacement)=>({passage,source:'current',entryQuote:'at midnight',quote,advice:'Update the crossing.',replacement});

test('C11 rejects malformed, partial and ambiguous graphemes without discarding a safe sibling edit',()=>{
  const {core,ai,lib,book}=fixture(),card=lib.characters[0];
  const phrase='听见潮声🏖️绝美',line='前    文：'+phrase+' e\u0301 👩🏽‍✈️。';
  card.description=line+'独立正文。';
  book.entries[0].content='at midnight '+phrase;
  const change=core.source(book,book.entries[0],null);
  const selected=core.passages(lib,change,[0]).filter(row=>row.field==='description');
  const input=core.request(change,selected,'zh'),good=finding(2,'独立正文','有效建议');
  for(const bad of [
    ...['听见潮声\ud83c','\udfd6️绝美','听见潮声🏖','️绝美','前 文:听见潮声🏖','e','\u0301','👩🏽','✈️'].map(q=>finding(1,q,'改写')),
    ...['\ud800后文','前文\udfff'].map(v=>finding(1,phrase,v)),
    {...finding(1,phrase,'改写'),entryQuote:'听见潮声\ud83c'},
  ]){
    const accepted=ai.validate('linked-review',{items:[bad,good]},input);
    assert.equal(accepted.omitted,1,JSON.stringify(bad));assert.deepEqual(Array.from(accepted.items,p=>p.passage),[2]);
    assert.throws(()=>core.plan(lib,change,selected,[bad]),/linked.invalid/);
  }
  const valid=finding(1,'前 文:'+phrase,'看见天空🌙'),accepted=core.validate({items:[valid,good]},input);
  const proposal=core.plan(lib,change,selected,accepted.items),receipt=ai.commit(lib,proposal);
  assert.equal(card.description,'看见天空🌙 e\u0301 👩🏽‍✈️。有效建议。');assert.ok(card.description.isWellFormed());
  ai.undo(lib,receipt,proposal);assert.equal(card.description,line+'独立正文。');
  assert.equal(ai.matchQuote('A：🏖️ A:🏖️','A:🏖️',true),null);
  const clipped={...selected[0],text:line.slice(0,line.indexOf('️'))};
  assert.throws(()=>core.plan(lib,change,[clipped],[finding(1,'听见潮声🏖','剪切')]),/linked.invalid/);
  card.description='x'.repeat(1198)+'🏖️'+'y'.repeat(500);
  const chunks=core.passages(lib,change,[0]).filter(row=>row.field==='description');
  assert.equal(chunks[0].text.length,1198);assert.ok(chunks[1].text.startsWith('🏖️'));
  assert.equal(chunks.map(p=>p.text).join(''),card.description);
});

test('local scanning keeps exact offsets, searches old terms, and sends only individually chosen passages',()=>{
  const {core,lib,book,change}=fixture();
  const rows=core.passages(lib,change,[0,'other']);
  assert.ok(rows.find(row=>row.cardId==='other').match,'old-only word noon');
  const selected=rows.filter(row=>row.field==='alternate_greetings' && row.match);
  assert.equal(selected.length,2);
  for(const p of selected)assert.equal(lib.characters[0][p.field][p.index].slice(p.start,p.start+p.text.length),p.text);
  const input=core.request(change,selected,'en');
  assert.deepEqual(json(input.passages.map(p=>p.number)),[1,2]);
  assert.doesNotMatch(JSON.stringify(input),/PRIVATE|Secret keeper|book notes/);
  assert.throws(()=>core.passages(lib,change,['excluded']),/linked.stale/);
  const edit={kind:'edit',id:'0',changes:[{key:'content',before:'Older.',after:change.current}]};
  assert.equal(core.lastEdit(book.entries[0],[edit]),'Older.');
  assert.equal(core.lastEdit(book.entries[0],[edit,{kind:'remove',entry:{id:0}}]),null);
  assert.equal(core.lastEdit({...book.entries[0],content:'Replaced elsewhere.'},[edit]),null);
});

test('semantic suggestions require exact evidence on both sides and discard conflicting or out-of-scope proposals',()=>{
  const {core,ai,lib,change}=fixture();
  const selected=core.passages(lib,change,[0]).filter(p=>p.match);
  const input=core.request(change,selected,'en');
  const valid=finding(1,'at noon','at midnight');
  for(const invalid of [{...valid,passage:0},{...valid,passage:5},{...valid,quote:'wrong'},{...valid,entryQuote:'noon'},{...valid,replacement:''}]){
    assert.throws(()=>ai.validate('linked-review',{items:[invalid]},input),/linked.invalid/);
    const result=ai.validate('linked-review',{items:[invalid,valid]},input);
    assert.equal(result.omitted,1);assert.equal(result.items.length,1);
  }
  const duplicates=core.validate({items:[valid,{...valid,replacement:'elsewhere'},finding(2,'at noon','at midnight')]},input);
  assert.equal(duplicates.omitted,2);assert.deepEqual(json(duplicates.items.map(i=>i.passage)),[2]);
  assert.equal(core.validate({items:[]},input).items.length,0);
  assert.equal(core.validate({items:[{...valid,source:'previous',entryQuote:'at noon'}]},input).items.length,1);
  assert.ok(ai.prompt('linked-review',input).includes('replacement'));
});

test('literal searches preserve Unicode offsets, escaped punctuation and unselected private clauses',()=>{
  const {core,lib,change}=fixture();
  lib.characters[0].description='🌙 乘客在黄昏到港。回家途中看到 [A+]。另有一段日记。';
  const rows=core.passages(lib,change,[0],'[a+]');
  const p=rows.find(row=>row.match);
  assert.equal(p.match,'[A+]');assert.equal(p.text,'回家途中看到 [A+]。');
  assert.equal(lib.characters[0].description.slice(p.start,p.start+p.text.length),p.text);
  assert.doesNotMatch(JSON.stringify(core.request(change,[p],'zh')),/黄昏|日记/);
  const many='x'.repeat(1199)+'🌒'+'y'.repeat(900);
  lib.characters[0].description=many;
  const chunks=core.passages(lib,change,[0]).filter(row=>row.field==='description');
  assert.equal(chunks.map(row=>row.text).join(''),many);
  for(const row of chunks)assert.equal(Array.from(row.text).includes('\uD83C'),false);
});

test('scoped replacements preserve adjoining text and greeting indexes; change, link and target guards reject stale output',()=>{
  const {core,ai,lib,book,change}=fixture();
  const selected=core.passages(lib,change,[0,'other']).filter(p=>p.match);
  const finds=selected.map((p,i)=>finding(i+1,p.text.match(/noon/i)[0],'midnight'));
  const proposal=core.plan(lib,change,selected,finds);
  assert.equal(proposal.operations.length,3);
  const before=structuredClone(lib);
  lib.characters[1].source.embeddedBookId='lost';
  assert.throws(()=>ai.commit(lib,structuredClone(proposal)),/linked.stale/);
  lib.characters[1].source.embeddedBookId=0;
  book.entries[0].content+=' Another fact.';
  assert.throws(()=>ai.commit(lib,structuredClone(proposal)),/linked.stale/);
  book.entries[0].content=change.current;
  const receipt=ai.commit(lib,proposal);
  assert.deepEqual(json(lib.characters[0].alternate_greetings),['The ferry sails at midnight. The bell rings at midnight.','PRIVATE alternate']);
  assert.equal(lib.characters[0].description,'The ferry sails at midnight. PRIVATE adjoining sentence.');
  assert.equal(lib.characters[2].description,'Unrelated ferry.');
  ai.undo(lib,receipt,proposal);assert.deepEqual(json(lib),json(before));
  lib.characters[0].description='Edited manually.';
  assert.throws(()=>core.plan(lib,change,selected,finds),/linked.stale/);
});

test('intentional wording follows its own book, entry and card through mixed-ID and partial copies',()=>{
  const {store,backups}=fixture(), key=(book,entry,card,field)=>JSON.stringify([book,entry,card,field,null,0]);
  const stampA='a'.repeat(64),stampB='b'.repeat(64),stampC='c'.repeat(64);
  function library(side,book,entry,card){
    const lib=store.emptyLibrary();
    lib.worldBooks=[{id:book,name:side+' almanac',entries:[{id:entry,comment:'Pier',content:side+' tide'}]}];
    lib.characters=[{id:card,name:side+' pilot',source:{embeddedBookId:book},description:'Pier closes.',scenario:'Tide turns.'}];
    return lib;
  }
  const local=library('Local',0,7,0),incoming=library('Backup','0','7','0');
  local.settings.linkedReviewExceptions={
    [key(0,7,0,'description')]:stampA,
    [key(0,7,0,'scenario')]:stampC,
  };
  incoming.settings.linkedReviewExceptions={
    [key('0','7','0','description')]:stampB,
    [key('0','7','0','first_mes')]:stampC,
    [key('0','7','new','scenario')]:stampC,
    [key('00','7','new','scenario')]:stampB,
    [key('0','07','new','scenario')]:stampB,
    [key('0','7','not-linked','description')]:stampB,
  };
  incoming.characters.push({id:'new',name:'Incoming reader',embeddedBookId:'0',scenario:'Tide turns.'},
    {id:'not-linked',name:'Unrelated reader',embeddedBookId:'elsewhere',source:{embeddedBookId:'0'}});
  const localKey=field=>key('0','7','0',field);
  for(const split of [[],['characters'],['worldBooks'],['characters','worldBooks']]){
    const plan=backups.plan(local,incoming),maps=new Map(),decisions=new Map();
    for(const c of plan.conflicts)if(split.includes(c.owner?.collection))decisions.set(c.key,'copy');
    const result=backups.apply(plan,decisions,local,maps);
    const book=maps.get('worldBooks')?.get('0')??'0',card=maps.get('characters')?.get('0')??'0';
    const marks=result.settings.linkedReviewExceptions;
    assert.equal(marks[localKey('description')],stampA);
    assert.equal(marks[localKey('scenario')],stampC);
    assert.equal(marks[key(book,'7','new','scenario')],stampC,'new reader follows the actual book');
    assert.ok(!Object.keys(marks).some(k=>JSON.parse(k).includes('00') || JSON.parse(k).includes('07') || JSON.parse(k).includes('not-linked')));
    if(split.includes('characters')){
      assert.equal(marks[key(book,'7',card,'description')],stampB);
      assert.equal(marks[key(book,'7',card,'first_mes')],stampC);
      assert.equal(marks[key(book,'7',card,'scenario')],undefined,'the local-only stamp was not cloned');
      assert.equal(marks[localKey('first_mes')],undefined,'incoming-only stamp was removed from the original');
    }else if(split.includes('worldBooks')){
      assert.equal(marks[key(book,'7','0','description')],undefined,'shared card is still linked to the local book');
      assert.equal(marks[localKey('first_mes')],undefined);
    }else{
      assert.equal(marks[localKey('first_mes')],stampC);
      const marker=plan.conflicts.find(c=>c.path[1]==='linkedReviewExceptions' && c.path.at(-1)===localKey('description'));
      assert.ok(marker);
      const adopted=backups.apply(plan,new Map([[marker.key,'backup']]));
      assert.equal(adopted.settings.linkedReviewExceptions[localKey('description')],stampB);
    }
  }
  assert.equal(incoming.settings.linkedReviewExceptions[key('0','7','0','description')],stampB);
  assert.equal(local.settings.linkedReviewExceptions[key(0,7,0,'description')],stampA);
});
