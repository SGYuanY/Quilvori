import assert from 'node:assert/strict';
import test from 'node:test';
import '../js/store.js';
import '../js/text-analysis.js';
import '../js/context-tools.js';
import '../js/formats.js';
import '../js/context-assembler.js';
import '../js/history.js';
import '../js/record-edits.js';

const {TALoreOutline:core,TAStore:store,TAContext:context,TAFormats:formats}=globalThis;
const entries=()=>[
  {id:0,comment:'【江南】渡口',keys:['河岸'],content:'旧渡口 🌕',enabled:true,constant:true,position:'before_char',category:'location'},
  {id:1,comment:'江南·旧船',keys:['船'],content:'old ship',enabled:false,constant:true,position:'after_char',category:'item'},
  {id:'00',comment:'雨幕',keys:['江南'],content:'墨色山水',position:'before_char',category:'location'},
  {id:'a',comment:'双桨',keys:['舟客'],content:'两个少年',position:'at_depth',category:'character'},
  {id:'b',comment:'问路',keys:['舟客'],content:'A pair of travellers',position:'at_depth',category:'character'},
  {id:'c',comment:'孤岛',keys:['无归处'],content:'Лодка',position:'unknown',category:'custom'},
  {id:'d',comment:'记事',keys:[],content:'โน้ต'},
  {id:'e',comment:'【山城】序',content:'日本語'},
];
const ids=group=>group.entries.map(entry=>entry.id);

test('B04 moves fix implicit native identities before ordering and preserve equal-priority budget choices',()=>{
  const book={id:0,name:'渡口',entries:['甲','乙','丙'].map((content,id)=>({
    id,content,constant:true,enabled:true,order:100,position:'before_char',stExtensions:{vendor:{custom:[0,false]}},
    ...(id===2?{stUid:'1'}:{}),
  }))};
  const original=structuredClone(book),winner=b=>context.simulate(b,'',{budget:4}).selected.map(hit=>hit.entry.content);
  assert.deepEqual(winner(book),['甲']);
  const {nextBook:moved}=core.reorderBook(book,'0',1);
  assert.deepEqual(moved.entries.map(e=>[e.content,e.stUid,e.order]),[['乙',2,100],['甲',0,100],['丙','1',100]]);
  assert.deepEqual(winner(moved),winner(book));
  const world=formats.bookToWorldInfo(moved),embedded=formats.bookToCharacterBook(moved);
  assert.deepEqual([world.entries[0].content,world.entries[0].displayIndex],['甲',1]);
  assert.deepEqual(embedded.entries.map(e=>[e.id,e.extensions.display_index]),[[2,0],[0,1],[1,2]]);
  for(const reloaded of [formats.worldInfoToBook(world),formats.worldInfoToBook(embedded,'',true)]){
    assert.deepEqual(reloaded.entries.map(e=>e.content),['乙','甲','丙']);
    assert.deepEqual(winner(reloaded),['甲']);assert.deepEqual(reloaded.entries[0].stExtensions.vendor,{custom:[0,false]});
  }
  const reserved=core.reorderBook(book,0,1,['0',2]).nextBook;
  assert.deepEqual(reserved.entries.map(e=>e.stUid),[4,3,'1'],'do not reuse numbers held in the previous sync baseline');
  assert.deepEqual(original,book);
  const undo=globalThis.TAEntryUndo,stack=[];
  undo.prepareOutline(stack,book.entries,moved.entries,'0')();
  assert.deepEqual(undo.undo(moved.entries,stack[0]),book.entries);
  const conflict=structuredClone(moved.entries);conflict[0].stUid=9;
  assert.throws(()=>undo.undo(conflict,stack[0]),/lore.undoConflict/);
  const history=[];
  undo.prepareOutline(history,book.entries,reserved.entries,0)();
  const second=core.reorderBook(reserved,'2',0,['0',2]).nextBook;
  undo.prepareOutline(history,reserved.entries,second.entries,'2')();
  assert.deepEqual(second.entries.map(row=>row.stUid),['1',4,3]);
  const once=undo.undo(structuredClone(second.entries),history.pop());
  assert.deepEqual(once,reserved.entries);
  assert.deepEqual(undo.undo(once,history.pop()),book.entries);
});

test('B04 imported display hints follow the move and undo only restores the prior native fields',()=>{
  const book=formats.worldInfoToBook({entries:{
    0:{uid:0,displayIndex:20,order:8,content:'Late',vendor:{zero:0},extensions:{display_index:20,mark:'kept'}},
    7:{uid:7,displayIndex:10,order:8,content:'Early',extensions:{display_index:10}},
  }});
  book.id='0';book.entries.forEach(row=>row.id=row.stUid);
  assert.deepEqual(ids(book),[7,0]);
  const moved=core.reorderBook(book,'0',0).nextBook;
  const world=formats.bookToWorldInfo(moved),embedded=formats.bookToCharacterBook(moved);
  assert.deepEqual([world.entries[0].displayIndex,world.entries[7].displayIndex],[0,1]);
  assert.deepEqual(embedded.entries.map(e=>[e.id,e.extensions.display_index,e.insertion_order]),[[0,0,8],[7,1,8]]);
  assert.deepEqual(world.entries[0].vendor,{zero:0});assert.equal(embedded.entries[0].extensions.mark,'kept');
  assert.deepEqual(formats.worldInfoToBook(world).entries.map(e=>e.stUid),[0,7]);
  const undo=globalThis.TAEntryUndo,stack=[];undo.prepareOutline(stack,book.entries,moved.entries,0)();
  const latest=structuredClone(moved.entries);latest[0].stExtensions.mark='new';
  const expected=structuredClone(book.entries);expected[1].stExtensions.mark='new';
  assert.deepEqual(undo.undo(latest,stack[0]),expected);
  latest[0].stSettings.displayIndex=9;
  assert.throws(()=>undo.undo(latest,stack[0]),/lore.undoConflict/);
});

test('B05 manual enable choices end automatic sticker pauses and single-step undo restores the exact former marker',()=>{
  const undo=globalThis.TAEntryUndo;
  for(const owner of [{characterId:0,bookId:'0'},{}]){
    const paused={id:0,enabled:false,workSource:{...owner,stickerPackId:'0',stickerPaused:true,custom:{n:7}}};
    const book={id:0,entries:[paused,{id:1,enabled:false,workSource:{stickerPaused:true}}]};
    const old=structuredClone(book);
    for(const enabled of [true,...(owner.bookId!=null?[false]:[])]){
      const {nextBook,changedCount}=core.applyBatch(book,['0'],{enabled});
      assert.equal(changedCount,1);assert.equal(nextBook.entries[0].enabled,enabled);
      assert.ok(!Object.hasOwn(nextBook.entries[0].workSource,'stickerPaused'));
      const stack=[];undo.prepareOutline(stack,book.entries,nextBook.entries)();
      assert.deepEqual(undo.undo(nextBook.entries,stack[0]),old.entries);assert.deepEqual(book,old);
      const edited=structuredClone(nextBook.entries);edited[0].workSource.custom.n=8;
      assert.equal(undo.undo(edited,stack[0])[0].workSource.custom.n,8);
      edited[0].workSource.stickerPackId=5;
      assert.throws(()=>undo.undo(edited,stack[0]),/lore.undoConflict/);
    }
    const on=core.applyBatch(book,[0,1],{enabled:true}).nextBook;
    assert.equal(core.manualEnabled({...paused,enabled:true},false,book.id,true).workSource.stickerPaused,undefined);
    const off=core.applyBatch(on,[0],{enabled:false}).nextBook;
    assert.equal(off.entries[0].enabled,false);assert.equal(off.entries[0].workSource.stickerPaused,undefined);
    assert.equal(on.entries[1].workSource.stickerPaused,true,'unrelated source data is not managed by the sticker workshop');
    const stack=[];undo.edited(stack,on.entries[0],undo.enabledChanges(paused,on.entries[0]));
    assert.deepEqual(undo.undo(on.entries,stack[0])[0],paused);
  }
});

test('ensemble grouping prioritizes named headings and shared first keys, retaining an explicit solo group and collecting orphans',()=>{
  const list=entries(), before=structuredClone(list);
  const groups=core.buildGroups(list,'ensemble');
  assert.deepEqual(groups.map(group=>group.label),['江南','舟客','山城','其他']);
  assert.deepEqual(ids(groups[0]),[0,1,'00']);assert.deepEqual(ids(groups[1]),['a','b']);
  assert.deepEqual(ids(groups[2]),['e']);assert.deepEqual(ids(groups[3]),['c','d']);
  assert.deepEqual(groups.map(group=>[group.count,group.enabledCount,group.constantCount]),[[3,2,1],[2,2,0],[1,1,0],[2,2,0]]);
  for(const group of groups){
    assert.equal(group.totalTokens,group.entries.reduce((sum,row)=>sum+context.entrySize(row).tokens,0));
  }
  assert.deepEqual(list,before);
  assert.equal(groups[0].entries[1],list[1]);
  const result=core.buildGroups(list,'ensemble',[],{outer:'舟客',query:'TRAVELLERS'});
  assert.equal(result[0].label,'舟客');assert.deepEqual(ids(result[0]),['b']);
  assert.equal(core.buildGroups(list,'ensemble',[],row=>row.id===0)[0].label,'江南');
  assert.equal(core.buildGroups(list,'ensemble',[],'not present').length,0);
});

test('position and category keep definition order, unknown fallback, search and correct costs for disabled entries',()=>{
  const list=entries(), position=core.buildGroups(list,'position',formats.POSITIONS);
  assert.deepEqual(position.map(group=>[group.id,ids(group)]),[
    ['before_char',[0,'00','c','d','e']],['after_char',[1]],['at_depth',['a','b']],
  ]);
  const defs=[{id:'item',label:'物品'},{id:'character',label:'人物'},{id:'location',label:'地点'},{id:'',label:'未分类'}];
  const category=core.buildGroups(list,'category',defs);
  assert.deepEqual(category.map(ids),[[1],['a','b'],[0,'00'],['c','d','e']]);
  assert.equal(category[0].enabledCount,0);
  assert.equal(category[0].totalTokens,context.estimate('old ship').tokens);
  list[1].content+=' 河岸'.repeat(20);
  const filtered=core.buildGroups(list,'category',Object.fromEntries(defs.map(row=>[row.id,row.label])),'河岸');
  assert.equal(filtered[0].totalTokens,context.entrySize(list[1]).tokens);
  assert.deepEqual(filtered.map(ids),[[1],[0]]);
});

test('without definitions the first fallback group never swallows subsequent positions or categories',()=>{
  const list=[{id:0,comment:'No category'},...entries().slice(1,4)];
  assert.deepEqual(core.buildGroups(list,'position').map(g=>[g.id,ids(g)]),
    [['before_char',[0,'00']],['after_char',[1]],['at_depth',['a']]]);
  assert.deepEqual(core.buildGroups(list,'category',{}).map(g=>[g.id,ids(g)]),
    [['',[0]],['item',[1]],['location',['00']],['character',['a']]]);
});

test('large directories page by 50, reveal the stored numeric or string zero and retain full group totals',()=>{
  const list=Array.from({length:1025},(_,index)=>({
    id:index===1010?'0':index+1,comment:(index<24?'【首章】':'【尾声】')+index,content:'🦉'.repeat(index%9),
  }));
  const groups=core.buildGroups(list,'ensemble');
  const first=core.page(groups), deep=core.page(groups,0,0), last=core.page(groups,9999);
  assert.equal(first.pages,21);assert.equal(first.count,1025);assert.equal(first.end,50);
  assert.equal(first.groups[1].group.count,1001);assert.equal(first.groups[1].to,26);
  assert.equal(deep.page,20);assert.equal(deep.end,1025);assert.equal(last.page,deep.page);
  assert.equal(deep.groups[0].group.totalTokens,context.totals({entries:list.slice(24)}).tokens);
  assert.equal(core.page([],1).pages,1);
  list[1010].id=0;
  assert.equal(core.page(groups,1,'0').page,20);
});

test('reorder is nonmutating, preserves native entry data and uses the final index in both directions',()=>{
  for(const zero of [0,'0']){
    const list=entries();list[0].id=zero;
    const original=structuredClone(list);
    const moved=core.reorderEntry(list,zero===0?'0':0,3);
    assert.deepEqual(moved.map(e=>e.id),[1,'00','a',zero,'b','c','d','e']);
    assert.equal(moved[3],list[0]);
    assert.deepEqual(core.reorderEntry(moved,zero,-3),list);
    assert.equal(core.reorderEntry(list,zero,999).at(-1).id,zero);
    assert.deepEqual(core.reorderEntry(list,'missing',1),list);
    assert.throws(()=>core.reorderEntry(list,0,1.5),/outline.invalid/);
    assert.deepEqual(list,original);
  }
});

test('batch changes are selective, deterministic in source order, and preserve ST and project extensions through export',()=>{
  for(const zero of [0,'0']){
    const book={id:zero,name:'Harbor',entries:entries(),stBookExtensions:{extra:true}};
    Object.assign(book.entries[0],{id:zero,stUid:0,order:100,depth:4,stSettings:{group:'cadets',probability:31},
      stExtensions:{quilvori_story:{id:'rule',when:{op:'and'}},native:{future:[1,2]}},
      workSource:{stickerPackId:0,stickerPaused:true},quilvori_story:{extra:'value'},unknown:[{custom:true}]});
    const original=structuredClone(book);
    const patch={enabled:false,constant:false,category:'rule',position:'at_depth',depth:0,orderBase:0,orderStep:7};
    const {nextBook,changedCount}=core.applyBatch(book,['1',0,'0','a'],patch);
    assert.equal(changedCount,3);
    assert.deepEqual(book,original);
    for(const [i,row] of nextBook.entries.entries()){
      if(![0,1,3].includes(i)){assert.equal(row,book.entries[i]);continue;}
      const order=[0,7,,14][i];
      assert.deepEqual(row,{...original.entries[i],enabled:false,constant:false,category:'rule',position:'at_depth',depth:0,order});
    }
    const exported=formats.bookToWorldInfo(nextBook).entries[0];
    assert.equal(exported.order,0);assert.equal(exported.depth,0);assert.equal(exported.position,4);
    assert.equal(exported.disable,true);assert.equal(exported.constant,false);
    assert.equal(exported.group,'cadets');assert.equal(exported.probability,31);
    assert.deepEqual(exported.extensions.native,{future:[1,2]});
    assert.deepEqual(exported.extensions.quilvori_story,original.entries[0].stExtensions.quilvori_story);
    assert.equal(core.applyBatch(nextBook,[0,1,'a'],patch).changedCount,0);
    assert.equal(core.applyBatch(book,[],patch).changedCount,0);
    assert.equal(core.applyBatch(book,['1'],{enabled:true,constant:false,category:''}).nextBook.entries[1].category,'');
    assert.equal(core.applyBatch(book,[0,'1'],{orderBase:5}).nextBook.entries[1].order,6);
    assert.equal(core.applyBatch(book,['0',1],{orderStep:5}).nextBook.entries[1].order,105);
  }
});

test('stale selection and malformed batch values fail atomically, and history commits capture the complete book only once',async()=>{
  const book={id:0,entries:entries()}, before=structuredClone(book);
  assert.throws(()=>core.applyBatch(book,[0,'gone'],{enabled:false}),/outline.stale/);
  for(const patch of [{depth:-1},{depth:1.5},{orderStep:0},{orderStep:-5},{orderBase:NaN},{orderBase:Number.MAX_SAFE_INTEGER,orderStep:1},
    {enabled:'false'},{constant:null},{category:4},{position:'unrecognized'}]){
    assert.throws(()=>core.applyBatch(book,[0,'1'],patch),/outline.invalid/);
  }
  assert.deepEqual(book,before);
  const lib=store.emptyLibrary();lib.worldBooks=[book];
  const writes=[];
  globalThis.TALibraryDB={database:()=>({})};
  globalThis.TAUI={state:{lib},commitLibrary:async(next,rows)=>{writes.push({next,rows});}};
  const change=core.applyBatch(book,['0',1],{enabled:false,constant:false,position:'at_depth',depth:0});
  await TAHistory.commitWorks({...lib,worldBooks:[change.nextBook]},[['worldBooks',book]],{reason:'batch',recordChanges:true});
  assert.equal(writes.length,1);assert.equal(writes[0].rows.length,1);
  assert.deepEqual(writes[0].rows[0].value,before);assert.equal(writes[0].next.worldBooks[0].entries[0].depth,0);
  lib.worldBooks=[{...book,name:'other writer'}];
  assert.throws(()=>TAHistory.commitWorks(change,[['worldBooks',book]],{reason:'batch'}),/资料库已变化/);
  assert.equal(writes.length,1);
});
