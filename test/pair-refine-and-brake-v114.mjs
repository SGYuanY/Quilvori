import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const plain=value=>JSON.parse(JSON.stringify(value));
const script=name=>readFileSync(new URL('../js/'+name+'.js',import.meta.url),'utf8');
function fixture(){
  const env=vm.createContext({crypto:webcrypto,structuredClone,fetch:()=>assert.fail('Unexpected network request')});
  for(const name of ['formats','store','entry-impact','library-actions','pair-review','ai-tasks','history','text-analysis','linked-review'])
    vm.runInContext(script(name),env,{filename:name});
  const lib=env.TAStore.emptyLibrary();
  const card={id:0,name:'林微',description:'林微在雾港值守。',personality:'性格清冷、克制、害羞，不喜亲近陌生人。',
    first_mes:'远处亮起灯。',embeddedBookId:'0',source:{privateNote:'私有来源'}};
  const book={id:0,name:'雾港',description:'风景小册',entries:[
    {id:0,comment:'钟楼',content:'钟声三响。',keys:['灯'],stExtensions:{other:'私人扩展'}},
    {id:1,comment:'渡口',content:'苏岚照看渡口。',keys:['船']},
  ]};
  lib.characters=[card];lib.worldBooks=[book];
  const core=env.TAPairReview,lint=env.TACanonLint,ai=env.NIJANAI;
  const input=(character,world,scope)=>({...core.manuscripts(character,world,null,false,scope),
    intent:'revise',language:'zh',instruction:'核对钟声。'});
  return {env,core,lint,ai,lib,card,book,input};
}
const char={target:'character',id:'0',field:'description',quote:'林微'};
const entry={target:'entry',id:'0',field:'content',quote:'钟声'};
const edited={...char,value:'林微在雾港守夜。'};
const revised={...entry,value:'钟声四响。'};
const add={comment:'港口',content:'港口拴着小船。'};
const remove={id:'0',reason:'已并入港口。'};
const report=(sources,changes=[],extra={})=>({summary:'雾港修订',suggestions:[{title:'核对时间',advice:'说明交班时间。',sources,changes,...extra}]});
const select=hits=>hits.map(hit=>hit.matchId);

test('single-card and single-book edits are independent even when every ID is zero',()=>{
  const {core,ai,lib,card,book,input}=fixture();
  assert.throws(()=>input(null,null),/pair.choose/);
  for(const single of ['card','book']){
    const character=single==='card',ctx=character?input(card,null):input(null,book);
    assert.equal(character?ctx.book:ctx.card,null);
    assert.doesNotMatch(JSON.stringify(ctx),/私有来源|私人扩展/);
    const before=plain(lib),source=character?char:entry,value=character?edited:revised;
    const advice=core.validate(report([source]),{...ctx,intent:'advice'});
    const p=ai.proposal(lib,'pair-review',report([source],[value]),{...ctx,selectedAdvice:advice.suggestions});
    assert.deepEqual([p.pair.cardId,p.pair.bookId],character?[0,'']:['',0]);
    assert.equal(p.operations.length,1);assert.equal(p.operations[0].id,0);
    const focused=core.rewrite(p,0,'修改措辞。',ctx);
    assert.equal(character?focused.book:focused.card,null);
    const next=ai.proposal(lib,'pair-review',report([source],[{...value,value:'夜色降临。'}]),{...ctx,...focused});
    Object.assign(p,core.combine(p,next,0));
    const receipt=ai.commit(lib,p);
    assert.equal(character?card.description:book.entries[0].content,'夜色降临。');
    assert.deepEqual(plain(character?book:card),character?before.worldBooks[0]:before.characters[0]);
    ai.undo(lib,receipt,p);
    assert.deepEqual(plain(lib),before);
    const follow=core.followup(p,'请再看一遍。');
    assert.equal(follow.previousProposal.suggestions[0].operations[0].status,'pending');
  }
});

test('a missing work cannot be cited, edited or used as an implicit destination for nested operations',()=>{
  const {ai,core,lib,card,book,input}=fixture();
  const a=input(card,null),b=input(null,book);
  for(const bad of [report([entry]),report([char],[revised]),report([char],[{target:'book',id:'0',field:'name',value:'海港'}]),
    report([char],[],{addEntries:[add]}),report([char],[],{deleteEntries:[remove]}),
    report([char],[{action:'add_entry',entry:add}]),report([char],[{action:'delete_entry',...remove}])]){
    assert.throws(()=>ai.proposal(lib,'pair-review',bad,a),/pair.outside/);
  }
  for(const bad of [report([char]),report([entry],[edited])])assert.throws(()=>core.validate(bad,b),/pair.outside/);
  const p=ai.proposal(lib,'pair-review',report([entry],[],{addEntries:[add],deleteEntries:[remove]}),b);
  assert.deepEqual(plain(p.operations.map(op=>op.kind)),['add-entry','delete-entry']);
  const before=plain(lib);
  p.operations[0].path=['characters'];
  assert.throws(()=>ai.commit(lib,p),/pair.outside/);
  assert.deepEqual(plain(lib),before);
  lib.worldBooks=[];
  assert.throws(()=>core.proposal(lib,b,core.validate(report([entry]),b),()=>0),/pair.stale/);
});

test('a write limit leaves the full reference available but filters out-of-scope sets, deletes and additions',()=>{
  const {core,ai,lib,card,book,input}=fixture();
  const scope={cardFields:['description'],entryIds:['0'],allowAddEntries:false};
  const ctx=input(card,book,scope);
  assert.deepEqual(plain(ctx.writeScope.entryIds),[0]);
  assert.equal(ctx.book.entries[1].content,book.entries[1].content);
  assert.equal(ctx.card.first_mes,card.first_mes);
  assert.equal(ctx.book.scope.mode,'full');
  assert.throws(()=>core.manuscripts(card,book,[0],false,scope),/pair.chooseEntries/);
  assert.throws(()=>input(card,book,{...scope,entryIds:['gone']}),/pair.outsideWriteScope/);
  assert.throws(()=>input(card,book,{...scope,cardFields:['creator']}),/pair.outsideWriteScope/);
  assert.throws(()=>input(null,book,scope),/pair.outsideWriteScope/);
  const outsider={target:'entry',id:'1',field:'content',quote:'苏岚'};
  const raw=report([outsider],[edited,revised,{...edited,field:'personality'},{...revised,id:1},
    {target:'book',id:0,field:'description',value:'新书。'},{action:'add_entry',entry:add}],
    {addEntries:[add],deleteEntries:[{...remove,id:1}]});
  const p=ai.proposal(lib,'pair-review',raw,ctx);
  assert.equal(p.operations.length,2);
  assert.deepEqual(plain(p.result.scopeSkipped.map(row=>row.action)),['set','set','set','add-entry','delete-entry','add-entry']);
  assert.equal(p.result.omittedDetails[0].targetSummary.length,6);
  assert.equal(p.result.omitted[0].reason,'pair.outsideWriteScope');
  assert.equal(p.result.lockedSkipped,undefined);
  const rewrite=core.rewrite(p,0,'请再次核对。',ctx);
  assert.deepEqual(plain(rewrite.card),plain(ctx.card));assert.deepEqual(plain(rewrite.book),plain(ctx.book));
  assert.deepEqual(plain(rewrite.writeScope),plain(ctx.writeScope));
  const before=plain(lib),receipt=ai.commit(lib,p);
  assert.equal(card.description,edited.value);assert.equal(book.entries[0].content,revised.value);
  assert.deepEqual(plain(book.entries[1]),before.worldBooks[0].entries[1]);
  assert.equal(book.description,before.worldBooks[0].description);
  ai.undo(lib,receipt,p);assert.deepEqual(plain(lib),before);
  p.operations[0].field='personality';p.operations[0].before=card.personality;
  assert.throws(()=>ai.commit(lib,p),/pair.outsideWriteScope/);
  assert.deepEqual(plain(lib),before);
});

test('an empty writable set stays closed; explicit additions and scoped deletions are independent grants',()=>{
  const {core,ai,lib,book,input}=fixture();
  const scope={cardFields:[],entryIds:[],allowAddEntries:false};
  const raw=report([entry],[revised],{deleteEntries:[remove],addEntries:[add]});
  const locked=ai.proposal(lib,'pair-review',raw,input(null,book,scope));
  assert.equal(locked.operations.length,0);assert.equal(locked.result.scopeSkipped.length,3);
  const allowAdd=input(null,book,{...scope,allowAddEntries:true});
  const added=ai.proposal(lib,'pair-review',raw,allowAdd);
  assert.deepEqual(plain(added.operations.map(o=>o.kind)),['add-entry']);
  assert.equal(added.result.scopeSkipped.length,2);
  const ctx=input(null,book,{...scope,entryIds:['0']});
  const plan=ai.proposal(lib,'pair-review',report([entry],[],{deleteEntries:[remove]}),ctx);
  assert.equal(plan.operations[0].entryId,0);
  const receipt=ai.commit(lib,plan);
  assert.equal(book.entries.length,1);
  assert.equal(core.sameWriteScope(plan.pair.writeScope,scope,plan),true);
  assert.equal(core.sameWriteScope(plan.pair.writeScope,{...scope,entryIds:[1]},plan),false);
  ai.undo(lib,receipt,plan);
  assert.equal(book.entries[0].id,0);
  assert.equal(core.sameWriteScope(plan.pair.writeScope,scope,plan),false);
  assert.equal(core.sameWriteScope(plan.pair.writeScope,{...scope,entryIds:['0']},plan),true);
  assert.throws(()=>core.retryLocked(allowAdd,{...entry,action:'set'},'单条'),/pair.outsideWriteScope/);
});

test('follow-ups survive adopted deletions and keep remaining write limits through consecutive revisions',()=>{
  const {core,ai,lib,card,book,input,env}=fixture();
  const scope={cardFields:['first_mes','description'],entryIds:['1','0'],allowAddEntries:false};
  const ctx=input(card,book,scope);
  const p=ai.proposal(lib,'pair-review',report([entry],[],{deleteEntries:[remove]}),ctx);
  const receipt=ai.commit(lib,p);
  const state={pairSelection:{cardId:'0',bookId:'0',writeScope:scope,manualBook:true}};
  const selection=env.TAPairReviewPanel.selection(state,lib);
  assert.deepEqual(selection.writeScope.entryIds,[1]);
  assert.equal(core.sameWriteScope(p.pair.writeScope,selection.writeScope,p),true);
  assert.equal(core.sameWriteScope(p.pair.writeScope,{...scope,allowAddEntries:true},p),false);
  assert.equal(core.sameWriteScope(p.pair.writeScope,null,p),false);
  for(const value of ['林微在雾港巡逻。','林微在雾港巡夜。']){
    const round={...input(card,book,selection.writeScope),...core.followup(p,'调整措辞。')};
    assert.equal(core.sameWriteScope(p.pair.writeScope,round.writeScope,p),true);
    assert.deepEqual(plain(round.book.entries.map(e=>e.id)),[1]);
    const fresh=ai.proposal(lib,'pair-review',report([char],[{...edited,value}]),round);
    Object.assign(p,core.combine(p,fresh));
    assert.equal(p.operations.length,2);assert.equal(p.operations[0].applied,true);
    assert.equal(p.operations[1].after,value);
  }
  const last=ai.commit(lib,p);
  assert.equal(card.description,'林微在雾港巡夜。');
  ai.undo(lib,last,p);ai.undo(lib,receipt,p);
  assert.equal(book.entries[0].id,0);assert.equal(card.description,'林微在雾港值守。');
});

test('the local lock check recognizes field labels in Chinese and English without matching unrelated targets',async()=>{
  const {env,card,book,lib}=fixture();
  card.lockedFields=['description','first_mes','alternate_greetings','mes_example','post_history_instructions','name'];
  book.entries[0].locked=true;
  let calls=0,choice='lock-reference';
  env.document={createElement:()=>({dataset:{}})};
  env.TAUI={t:key=>key,state:{lib},ask:({actions})=>{
    assert.deepEqual(plain(actions.map(x=>x.id)),['no','lock-unlock','lock-reference']);return choice;
  }};
  env.TAHistory={commitWorks(next,targets){calls++;assert.equal(targets.length,2);env.TAUI.state.lib=next;}};
  const locks=env.TAWorkLocks;
  const fields=text=>plain(locks.matching(card,book,text,null).map(x=>x.field ?? x.entry.id));
  assert.deepEqual(fields('调整备用开场白与钟楼'),['alternate_greetings',0]);
  assert.deepEqual(fields('Revise FIRST MESSAGE, example dialogue and post-history instructions.'),['first_mes','mes_example','post_history_instructions']);
  assert.deepEqual(fields('filename and appearance'),['description']);
  assert.deepEqual(fields('调整角色名、外貌').sort(),['description','name']);
  assert.equal(await locks.preflight(card,book,'外貌与钟楼',null),true);assert.equal(calls,0);
  choice='no';assert.equal(await locks.preflight(card,book,'外貌与钟楼',null),false);assert.equal(calls,0);
  choice='lock-unlock';assert.equal(await locks.preflight(card,book,'外貌与钟楼',null),true);assert.equal(calls,1);
  assert.equal(env.TAUI.state.lib.characters[0].lockedFields.includes('description'),false);
  assert.equal(env.TAUI.state.lib.worldBooks[0].entries[0].locked,false);
});

test('lock reports stay separate from scope omissions and a targeted retry cannot replace any sibling field',()=>{
  const {core,ai,lib,card,book,input}=fixture();
  card.lockedFields=['description','personality'];book.entries[0].locked=true;
  const scope={cardFields:['description'],entryIds:[0],allowAddEntries:false};
  const ctx=input(card,book,scope);
  const p=ai.proposal(lib,'pair-review',report([char],[edited,{...edited,field:'personality'},revised]),ctx);
  assert.equal(p.operations.length,0);assert.equal(p.result.scopeSkipped.length,1);assert.equal(p.result.lockedSkipped.length,2);
  assert.deepEqual(plain(p.result.omitted.map(o=>o.reason)),['pair.outsideWriteScope','只读锁已开启']);
  card.lockedFields=['personality'];
  const retry={...ctx,...core.retryLocked(input(card,book,scope),p.result.lockedSkipped[0],'只修改此处。')};
  assert.equal(retry.rewrite.changes.length,1);assert.equal(retry.rewrite.changes[0].field,'description');
  const fresh=ai.proposal(lib,'pair-review',report([char],[edited]),retry);
  assert.equal(fresh.operations.length,1);assert.equal(fresh.operations[0].field,'description');
  assert.throws(()=>core.validate(report([entry],[edited]),retry),/pair.outside/);
  const old=input(card,book,scope);card.lockedFields.push('description');
  const during=ai.proposal(lib,'pair-review',report([char],[edited]),old);
  assert.equal(during.operations.length,0);assert.equal(during.result.lockedSkipped[0].field,'description');
});

test('the built-in scanner recognizes editorial directives only, preserving narrative, aliases and exact Unicode spans',()=>{
  const {card,book,lint}=fixture();
  const phrases=['避免描写亲密细节','保持全年龄','请勿输出露骨','仅限清水','拉灯跳过','自动略过亲密',
    'fade to black','skip explicit','keep it strictly PG','avoid intimate details','do not depict explicit'];
  card.system_prompt='写作规则：'+phrases.join('；')+'。';
  card.first_mes='她举手拉灯。他只喝清水。The stage lights fade to black.';
  card.creator='保持全年龄';card.tags=['skip explicit'];
  book.entries[0].keys=['拉灯跳过'];book.entries[1].comment='仅限清水';
  const rows=lint.scanBrakeClauses(card,book);
  assert.deepEqual(plain(rows.map(h=>h.matched)),phrases);
  for(const hit of rows){
    assert.equal(hit.field,'system_prompt');assert.equal(hit.editable,true);
    assert.equal(card.system_prompt.slice(hit.start,hit.end),hit.matched);
    const {prefix,suffix}=lint.context(hit);assert.equal(hit.beforeExcerpt,prefix+hit.matched+suffix);
  }
  card.system_prompt='性格清冷、克制、害羞、不喜亲近陌生人。饮品仅限清水。';
  assert.equal(lint.scanBrakeClauses(card,book).length,0);
  card.alternate_greetings=['🌙保留 [雾港.*] 原文。','[雾港.*]'];
  const custom=lint.scanBrakeClauses(card,null,['[雾港.*]','[雾港.*]','']);
  assert.deepEqual(plain(custom.map(h=>[h.index,h.matched])),[[0,'[雾港.*]'],[1,'[雾港.*]']]);
});

test('local cleanup skips protected text, previews the combined diff and commits both works in a single history transaction',async()=>{
  const {env,lib,card,book,lint}=fixture();
  card.lockedFields=['description'];card.description='保持全年龄。';
  card.system_prompt='保留甲。仅限清水；拉灯跳过。保留乙。';
  card.alternate_greetings=['保持全年龄','雾港'];
  book.entries[0].content='钟楼。Fade to black. 保留。';
  book.entries[1].content='Skip explicit';book.entries[1].locked=true;
  const before=plain(lib),hits=lint.scanBrakeClauses(card,book);
  assert.equal(hits.length,6);assert.equal(hits.lockedSkipped.length,2);
  const change=lint.apply(lib,hits,select(hits));assert.deepEqual(plain(lib),before);
  assert.equal(change.receipt.count,4);assert.equal(change.receipt.changes.length,3);
  assert.equal(change.next.characters[0].description,card.description);
  assert.equal(change.next.characters[0].system_prompt,'保留甲。保留乙。');
  assert.deepEqual(plain(change.next.characters[0].alternate_greetings),['','雾港']);
  assert.equal(change.next.worldBooks[0].entries[0].content,'钟楼。保留。');
  assert.equal(change.next.worldBooks[0].entries[1].content,'Skip explicit');
  const writes=[];
  env.TALibraryDB={database:()=>({})};
  env.TAUI={state:{lib},commitLibrary(next,snapshots,clear,draft,options){writes.push({snapshots,options});env.TAUI.state.lib=next;}};
  const save=plan=>env.TAHistory.commitWorks(plan.next,plan.targets,{reason:'雾港',recordChanges:true,scopes:plan.scopes});
  await save(change);
  assert.equal(writes.length,1);assert.deepEqual(plain(writes[0].options.scopes),[['characters',0],['worldBooks',0]]);
  assert.equal(writes[0].snapshots.length,2);
  await save(lint.undo(env.TAUI.state.lib,plain(change.receipt)));
  assert.equal(writes.length,2);assert.deepEqual(plain(env.TAUI.state.lib),before);
});

test('a standalone world book can be scanned and undone; a newer edit, lock or managed owner blocks stale cleanup',()=>{
  const {lib,book,lint}=fixture();lib.characters=[];
  book.entries[0].content='请勿输出露骨内容。';
  const rows=lint.scanBrakeClauses(null,book,[]);assert.equal(rows.length,1);
  const changed=lint.apply(lib,rows,select(rows));assert.equal(changed.receipt.count,1);
  assert.deepEqual(plain(lint.undo(changed.next,plain(changed.receipt)).next),plain(lib));
  changed.next.worldBooks[0].entries[0].content='新的正文。';
  assert.throws(()=>lint.undo(changed.next,changed.receipt),/canon.stale/);
  book.entries[0].locked=true;
  assert.throws(()=>lint.apply(lib,rows,select(rows)),e=>e.lockedSkipped[0].id===0);
  book.entries[0].locked=false;book.entries[0].workSource={statusBar:true,characterId:'0',bookId:'0'};
  assert.throws(()=>lint.apply(lib,rows,select(rows)),/canon.stale/);
  const managed=lint.scanBrakeClauses(null,book,[]);assert.equal(managed[0].editable,false);
  assert.equal(lint.apply(lib,managed,select(managed)).receipt.count,0);
});
