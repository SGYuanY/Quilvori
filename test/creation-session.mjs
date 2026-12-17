import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { webcrypto } from "node:crypto";

const root = vm.createContext({
  console,
  JSON,
  RegExp,
  Error,
  Date,
  Math,
  Set,
  Map,
  Uint8Array,
  Uint32Array,
  DataView,
  TextEncoder,
  TextDecoder,
  structuredClone,
  crypto: webcrypto,
});
for (const name of ["formats", "store", "creative-dialogue", "ai-tasks", "creation-output", "creation", "creative-batch", "work-outcomes", "work-backup"])
  vm.runInContext(
    fs.readFileSync(new URL(`../js/${name}.js`, import.meta.url), "utf8"),
    root,
    { filename: name },
  );
const A = root.NIJANAI,
  C = root.NIJANCreation,
  S = root.TAStore;
const plain = (value) => JSON.parse(JSON.stringify(value));
let total = 0;
function test(name, fn) {
  fn();
  total++;
  console.log("ok", name);
}
test("C04 recovery compares only the character and world drafts actually used, including ID zero and legacy claims",()=>{
  const batch=root.TACreativeBatch,lib=S.emptyLibrary();
  const peer=(kind,id,value)=>{
    const result={[kind]:value},plan={...A.proposal(lib,'create:'+kind,result),result,id,batchId:'0',draftRevision:'rev-'+kind};
    plan.operations[0].value.id=0;
    return plan;
  };
  const card=peer('character',0,{name:'海遥',description:'潮汐魔力'}),
    book=peer('world','b',{name:'海港',entries:[{comment:'渡口',content:'归来。'}]});
  const plans=[card,book],context={created:{...C.draftResult(card),...C.draftResult(book)}};
  const capture=context=>({context,creationInput:{companionDrafts:batch.companionDrafts(plans,context)}});
  const saved=capture(context);
  assert.deepEqual(plain(saved.creationInput.companionDrafts.character),{id:0,workId:0,revision:'rev-character'});
  assert.doesNotMatch(JSON.stringify(context),/draftRevision|workId|rev-character/);
  const typed=structuredClone(card);typed.id='0';typed.operations[0].value.id='0';
  assert.equal(batch.companionsChanged([typed,book],saved),false);
  for(const changed of [
    [card],[book],[card,{...book,id:'new'}],[{...card,draftRevision:'rerun'},book],
    [card,{...book,result:{world:{name:'海港',entries:[{comment:'渡口',content:'手改。'}]}}}],
    [C.editDraft(lib,card,{character:{name:'白鹿'}}),book],
    [card,book,structuredClone(card)],
  ])assert.ok(batch.companionsChanged(changed,saved));
  const otherWork=structuredClone(book);otherWork.operations[0].value.id=100;
  assert.ok(batch.companionsChanged([card,otherWork],saved));
  const partial=capture({previousDrafts:{character:context.created.character}});
  assert.equal(batch.companionsChanged([card,otherWork],partial),false);
  assert.equal(batch.companionsChanged(plans,{context}),false);
  assert.equal(batch.companionsChanged([book],{context}),true);
  assert.equal(batch.companionsChanged([],{context:{created:{character:{id:0,name:'Library reference'}}}}),false);
  // Old cast and reply IDs must not bind to a replacement or prevent a preview
  // if the original character disappeared from the library entirely.
  const linked={...context,availableCharacters:[{id:'0',name:'海遥'}],quickSource:{characterId:'0'}};
  const options={batchId:'new',inputs:saved.creationInput,separate:true};
  for(const [kind,value] of Object.entries({
    group:{name:'同伴',members:[{characterId:'0'}]},
    graph:{nodes:[{label:'海遥',characterId:0}],edges:[]},
    script:{name:'旧稿',beats:[{speaker:'0',line:'潮汐来了。'}]},
    quick:{name:'旧稿',replies:[{label:'潮汐',message:'涨潮了。'}]},
  })){
    const detached=batch.plan(lib,kind,{[kind]:value},linked,options);
    assert.equal(detached.readOnlyContinuation,true);
    assert.deepEqual(plain(detached.result[kind]),value);assert.equal(detached.operations.length,0);
  }
  assert.equal(lib.characters.length,0);assert.equal(lib.quickReplySets.length,0);
});
test("only explicitly adopted full ideas enter the creative request", () => {
  const state = {
    brief: "写一位学院角色",
    ideas: [
      { text: "群像方向，学院各系分工。", accepted: true },
      { text: "封闭生态悬疑。", accepted: false },
      { text: "", accepted: true },
    ],
    creationHistory: [{ role: "user", text: "女主不要认识主角。" }],
  };
  const ctx = C.context(state, {
    instruction: "从借书相识。",
    previousDrafts: { character: { name: "知夏" } },
  });
  assert.deepEqual(plain(ctx.ideas), ["群像方向，学院各系分工。"]);
  assert.equal(ctx.instruction, "从借书相识。");
  assert.equal(ctx.history[0].text, "女主不要认识主角。");
  assert.equal(ctx.previousDrafts.character.name, "知夏");
  state.ideas[0].text = "改过的想法";
  state.creationHistory[0].text = "另一要求";
  assert.equal(ctx.ideas[0], "群像方向，学院各系分工。");
  assert.equal(ctx.history[0].text, "女主不要认识主角。");
});
test("creative prompts explicitly use selected ideas, feedback and current drafts", () => {
  const prompt = A.prompt("create:character", {});
  for (const marker of [
    "ideas",
    "用户已经勾选",
    "落实到正文",
    "history",
    "最新用户要求优先",
    "currentDraft",
    "不重新从零",
  ])
    assert.ok(prompt.includes(marker));
});
test("a discussion produces a response without a write proposal", () => {
  assert.equal(
    A.validate("discuss", { reply: "可以从借书相识展开。" }, {}).reply,
    "可以从借书相识展开。",
  );
  assert.throws(() =>
    A.validate("discuss", { reply: "", character: { name: "不应写入" } }, {}),
  );
  assert.throws(() =>
    A.validate("discuss", { reply: "已经修改", changes: [] }, {}),
  );
  assert.ok(
    A.prompt("discuss", {}).includes("不直接") ||
      A.prompt("discuss", {}).includes("不返回创作模块"),
  );
});
test("omitted optional draft fields remain intact during continued creation", () => {
  const previous = {
    character: {
      name: "知夏",
      description: "旧描述",
      personality: "耐心",
      scenario: "",
      creator_notes: "保留备注",
    },
  };
  const updated = C.mergeResult(previous, {
    character: { name: "知夏", description: "新描述" },
  });
  assert.equal(updated.character.personality, "耐心");
  assert.equal(updated.character.creator_notes, "保留备注");
  assert.equal(previous.character.description, "旧描述");
});
test("continuing a pending card reuses its identity and does not create a duplicate", () => {
  const actual = S.emptyLibrary(),
    virtual = A.copy(actual);
  const first = A.proposal(
    virtual,
    "create:character",
    { character: { name: "知夏", description: "安静。" } },
    { brief: "x" },
  );
  A.commit(virtual, A.copy(first));
  const id = first.operations[0].value.id;
  const next = A.proposal(
    virtual,
    "create:character",
    { character: { name: "知夏", description: "认真，起初不认识主角。" } },
    { brief: "x" },
  );
  C.preserveIds(next, first);
  C.withdraw(virtual, first);
  A.commit(virtual, A.copy(next));
  assert.equal(virtual.characters.length, 1);
  assert.equal(virtual.characters[0].id, id);
  assert.ok(virtual.characters[0].description.includes("不认识"));
  assert.equal(actual.characters.length, 0);
});
test("world revision preserves entry identities and omitted trigger settings", () => {
  const actual = S.emptyLibrary(),
    virtual = A.copy(actual);
  const raw = {
    world: {
      name: "学院",
      entries: [
        {
          comment: "规矩",
          content: "九点关门。",
          constant: true,
          depth: 7,
          keys: [],
        },
      ],
    },
  };
  const first = A.proposal(virtual, "create:world", raw, { brief: "x" });
  A.commit(virtual, A.copy(first));
  const merged = C.mergeResult(raw, {
    world: {
      name: "学院",
      entries: [{ comment: "规矩", content: "十点关门。" }],
    },
  });
  C.withdraw(virtual, first);
  const next = C.preserveIds(
    A.proposal(virtual, "create:world", merged, { brief: "x" }),
    first,
  );
  A.commit(virtual, A.copy(next));
  assert.equal(virtual.worldBooks.length, 1);
  assert.equal(virtual.worldBooks[0].id, first.operations[0].value.id);
  const entry = virtual.worldBooks[0].entries[0];
  assert.equal(entry.id, first.operations[0].value.entries[0].id);
  assert.equal(entry.constant, true);
  assert.equal(entry.depth, 7);
});
test("references from another pending module keep pointing to the revised character", () => {
  const virtual = S.emptyLibrary();
  const first = A.proposal(
    virtual,
    "create:character",
    { character: { name: "知夏" } },
    { brief: "x" },
  );
  A.commit(virtual, A.copy(first));
  const id = first.operations[0].value.id;
  const group = A.proposal(
    virtual,
    "create:group",
    { group: { name: "群像", members: [{ characterId: id }] } },
    { brief: "x", availableCharacters: virtual.characters },
  );
  A.commit(virtual, A.copy(group));
  C.withdraw(virtual, first);
  const next = C.preserveIds(
    A.proposal(
      virtual,
      "create:character",
      { character: { name: "知夏", personality: "认真。" } },
      { brief: "x" },
    ),
    first,
  );
  A.commit(virtual, A.copy(next));
  assert.ok(
    virtual.characters.some(
      (card) => card.id === virtual.groups[0].members[0].characterId,
    ),
  );
});
test("graph revision remaps its edges to the preserved node IDs", () => {
  const virtual = S.emptyLibrary();
  const raw = {
    graph: {
      nodes: [{ label: "甲" }, { label: "乙" }],
      edges: [{ from: "甲", to: "乙", label: "朋友" }],
    },
  };
  const first = A.proposal(virtual, "create:graph", raw, { brief: "x" });
  A.commit(virtual, A.copy(first));
  C.withdraw(virtual, first);
  const next = C.preserveIds(
    A.proposal(virtual, "create:graph", raw, { brief: "x" }),
    first,
  );
  A.commit(virtual, A.copy(next));
  assert.equal(virtual.graph.nodes.length, 2);
  assert.equal(virtual.graph.edges.length, 1);
  assert.ok(
    virtual.graph.nodes.some((node) => node.id === virtual.graph.edges[0].from),
  );
});
test("a targeted pending-world edit changes one field and preserves the rest of the draft", () => {
  const actual = S.emptyLibrary(),
    virtual = A.copy(actual);
  const raw = {
    world: {
      name: "学院",
      entries: [
        { comment: "图书馆", content: "九点关门。", constant: true },
        { comment: "操场", content: "白天开放。", keys: ["操场"] },
      ],
    },
  };
  const plan = A.proposal(virtual, "create:world", raw, { brief: "x" });
  plan.result = raw;
  A.commit(virtual, A.copy(plan));
  const value = plan.operations[0].value,
    entry = value.entries[0];
  const context = {
    instruction: "只改图书馆关门时间",
    bookId: value.id,
    targets: [
      {
        target: "entry",
        id: entry.id,
        fields: ["content"],
        value: A.copy(entry),
      },
    ],
  };
  const original = JSON.stringify(plan),
    second = JSON.stringify(value.entries[1]);
  const revised = C.refinePlan(
    virtual,
    plan,
    {
      changes: [
        { target: "entry", id: entry.id, fields: { content: "十点关门。" } },
      ],
    },
    context,
  );
  assert.equal(revised.count, 1);
  assert.equal(
    revised.plan.operations[0].value.entries[0].content,
    "十点关门。",
  );
  assert.equal(
    JSON.stringify(revised.plan.operations[0].value.entries[1]),
    second,
  );
  assert.equal(revised.plan.operations[0].value.entries[0].constant, true);
  assert.equal(JSON.stringify(plan), original);
  assert.equal(actual.worldBooks.length, 0);
});
test("locked and accepted peers keep their latest drafts and identifiers in a single-module request",()=>{
  const lib=S.emptyLibrary(),before=JSON.stringify(lib);
  const make=(kind,result)=>({...A.proposal(lib,'create:'+kind,result),result,batchId:'batch'});
  const actor=make('character',{character:{name:'Pilot',description:'First draft'}});
  const edited=C.editDraft(lib,actor,{character:{name:'Pilot',description:'Handwritten'}});
  assert.equal(edited.operations[0].value.id,actor.operations[0].value.id);
  edited.locked=true;
  const world=make('world',{world:{name:'Atlas',entries:[{comment:'Pier',content:'A bell.'}]}});
  const backup=make('backup',{backup:{note:'Retain this copy'}});
  const plans=[edited,world,backup];
  assert.deepEqual(plain(C.modulesToRun(['world','backup','character'],plans,'world')),['world']);
  assert.deepEqual(plain(C.modulesToRun(['character'],plans)),[]);
  const {virtual,previousDrafts,created}=C.stageDrafts(lib,plans,['world']);
  const ctx=C.context({brief:'Harbor',modules:['world']},{created,previousDrafts,currentDraft:previousDrafts.world});
  assert.equal(ctx.created.character.description,'Handwritten');assert.equal(ctx.previousDrafts.backup.note,'Retain this copy');
  assert.equal(virtual.characters[0].id,edited.operations[0].value.id);assert.equal(virtual.worldBooks[0].entries.length,1);
  backup.operations[0].applied=true;
  assert.deepEqual(plain(C.modulesToRun(['character','world','backup'],plans)),['world']);
  assert.equal(JSON.stringify(lib),before);assert.equal(actor.operations[0].value.description,'First draft');
});
test("rerunning a renamed world entry retains zero and duplicate row names never reuse the same ID twice",()=>{
  const lib=S.emptyLibrary(),make=names=>A.proposal(lib,'create:world',{world:{name:'Tides',entries:names.map(comment=>({comment,content:'Bell'}))}});
  const old=make(['Pier','One']);old.operations[0].value.entries[0].id=0;
  const renamed=make(['One','Dock']);C.preserveIds(renamed,old);assert.equal(renamed.operations[0].value.entries[1].id,0);
  const duplicate=make(['Pier','Pier','One']);C.preserveIds(duplicate,old);
  const ids=duplicate.operations[0].value.entries.map(e=>e.id);
  assert.equal(new Set(ids.map(String)).size,3);assert.equal(ids[0],0);
});
test("retained character fields override model output in the preview, virtual library and next request",()=>{
  const lib=S.emptyLibrary(),raw={character:{name:'Pilot',first_mes:'  Keep\r\n  this. ',alternate_greetings:['A','B'],personality:'Calm'}};
  const first={...A.proposal(lib,'create:character',raw),result:raw,batchId:'batch',draftRevision:'current'};
  const locked=C.changeDraft(C.changeDraft(first,{field:'first_mes'}),{field:'alternate_greetings'});
  assert.equal(first.lockedFields,undefined);
  assert.throws(()=>C.changeDraft(locked,{field:'createdAt'}));
  const result={character:{name:'Captain',first_mes:'Discarded',alternate_greetings:['Oops'],personality:'Cheerful'}};
  const {virtual}=C.stageDrafts(lib,[locked],['character']);
  const next=root.TACreativeBatch.plan(virtual,'character',result,{},{previous:locked,batchId:'batch'});
  for(const card of [virtual.characters[0],next.result.character,next.operations[0].value,C.draftResult(next).character]){
    assert.equal(card.first_mes,raw.character.first_mes);
    assert.deepEqual(plain(card.alternate_greetings),['A','B']);
    assert.equal(card.personality,'Cheerful');
  }
  assert.equal(next.draftRevision,'current');assert.deepEqual(plain(next.lockedFields),['first_mes','alternate_greetings']);
  assert.throws(()=>C.editDraft(lib,next,result),/解锁/);
  assert.equal(C.isLocked(C.changeDraft(next,{field:'first_mes'}),'first_mes'),false);
  assert.equal(lib.characters.length,0);
});
test("a shortened, reordered world reply cannot drop a locked zero ID, change its body or move it behind another lock",()=>{
  const lib=S.emptyLibrary(),entries=['Quay','Pier','Canal','Bridge'].map(comment=>({comment,content:'Before',keys:[comment]}));
  const raw={world:{name:'Port',entries}},first={...A.proposal(lib,'create:world',raw),result:raw,batchId:'batch'};
  const prior=first.operations[0].value.entries;
  Object.assign(prior[0],{id:0,stExtensions:{untouched:true},enabled:false});
  const locked=C.changeDraft(C.changeDraft(first,{entryId:'0'}),{entryId:prior[2].id});
  assert.deepEqual(plain(locked.lockedEntryIds),[0,prior[2].id]);
  assert.throws(()=>C.changeDraft(locked,{entryId:'0',remove:true}),/解锁/);
  assert.equal(C.isLocked(C.changeDraft(locked,{entryId:'0'}),0),false);
  const {virtual}=C.stageDrafts(lib,[locked],['world']);
  const changed={world:{name:'Updated',entries:[{comment:'Canal',content:'Overwritten'},{comment:'Pier',content:'After'}]}};
  const next=root.TACreativeBatch.plan(virtual,'world',changed,{},{previous:locked,batchId:'batch'});
  const book=next.operations[0].value;
  assert.deepEqual(plain(book.entries.map(e=>e.id)),plain(prior.slice(0,3).map(e=>e.id)));
  assert.deepEqual(plain(virtual.worldBooks[0]),plain(book));
  for(const index of [0,2])assert.deepEqual(plain(book.entries[index]),plain(prior[index]));
  assert.deepEqual(plain(next.result.world.entries.map(e=>e.content)),['Before','After','Before']);
  assert.doesNotMatch(JSON.stringify(next.result),/stExtensions|"id":/);
  assert.throws(()=>C.refinePlan(virtual,next,{changes:[{target:'entry',id:'0',fields:{content:'Overwritten'}}]},
    {bookId:book.id,targets:[{target:'entry',id:0,fields:['content'],value:book.entries[0]}]}),/解锁/);
  assert.throws(()=>C.editDraft(lib,next,{world:{name:book.name,entries:[changed.world.entries[1]]}},[1]),/解锁/);
  const removed=C.changeDraft(next,{entryId:prior[1].id,remove:true});
  assert.deepEqual(plain(removed.operations[0].value.entries),plain([prior[0],prior[2]]));
  assert.deepEqual(plain(removed.result.world.entries.map(e=>e.comment)),['Quay','Canal']);
  assert.equal(next.operations[0].value.entries.length,3);
  const duplicate={world:{name:'Updated',entries:[{comment:' Quay ',content:'Replacement'},{comment:'Canal',content:'Replacement'}]}};
  const retried=root.TACreativeBatch.plan(virtual,'world',duplicate,{},{previous:next,batchId:'batch'});
  assert.deepEqual(plain(retried.operations[0].value.entries),plain([prior[0],prior[2]]));
});
test("worlds past 101 entries still validate after a new batch and a manual edit",()=>{
  const lib=S.emptyLibrary(),result={world:{name:'Atlas',entries:Array.from({length:105},(_,i)=>({comment:'District '+i,content:'Text'}))}};
  const plan={...A.proposal(lib,'create:world',result),result,batchId:'many'};
  const added=C.appendWorld(lib,plan,{world:{name:'Atlas',entries:[{comment:'Last',content:'Tail'}]}});
  const edited=C.draftResult(added);
  edited.world.entries[105].content='Edited tail';
  const rows=C.editDraft(lib,added,edited).operations[0].value.entries;
  assert.equal(rows.length,106);assert.equal(rows[105].content,'Edited tail');
  assert.ok(rows.every(e=>e.order>=0));
  assert.deepEqual(plain(rows.slice(0,-1)),plain(plan.operations[0].value.entries));
});
test("append validates first, ignores duplicate titles, and preserves the same draft, work, rows and creation receipts",()=>{
  const lib=S.emptyLibrary(),value={world:{name:'Atlas',entries:[{comment:'Pier',content:'Original'}]}};
  const plan={...A.proposal(lib,'create:world',value),result:value,batchId:'batch',lockedEntryIds:['0'],draftRevision:'head'};
  const original=plan.operations[0].value;
  Object.assign(original.entries[0],{id:0,stExtensions:{unknown:7}});
  root.TAWorkOutcomes.stamp(original,null,'first','hash1');
  const prior=JSON.stringify(plan);
  const result={world:{name:'Ignore',entries:[
    {comment:' Pier ',content:'Duplicate'},{comment:'Hill',content:'First'},{comment:'Hill',content:'Repeated'},
    {comment:'Signal',content:'Second',order:8},
  ]}};
  const updated=C.appendWorld(lib,plan,result,{recordId:'second',sourceKey:'hash2'}),work=updated.operations[0].value;
  assert.equal(updated.draftRevision,'head');assert.equal(updated.id,plan.id);
  assert.equal(work.id,original.id);assert.equal(work.name,'Atlas');assert.deepEqual(plain(updated.lockedEntryIds),['0']);
  assert.deepEqual(plain(work.entries[0]),plain(original.entries[0]));
  assert.deepEqual(plain(work.entries.map(e=>e.content)),['Original','First','Second']);
  assert.equal(work.entries[2].order,8);
  assert.deepEqual(plain(work.creationRecordKeys),['["first","hash1"]','["second","hash2"]']);
  assert.equal(new Set(work.entries.map(e=>S.idKey(e.id))).size,3);
  assert.throws(()=>C.appendWorld(lib,updated,result),/重复/);
  result.world.entries[1].keys=123;
  assert.throws(()=>C.appendWorld(lib,plan,result));
  assert.equal(JSON.stringify(plan),prior);assert.equal(lib.worldBooks.length,0);
  A.commit(lib,updated);assert.deepEqual(plain(lib.worldBooks[0]),plain(work));
  assert.throws(()=>C.appendWorld(lib,updated,value),/样稿/);
});
test("portable lock lists rehydrate with the recorded ID types, reject stale and duplicate addresses",()=>{
  const lib=S.emptyLibrary(),backup=root.TAWorkBackup;
  const card={...A.proposal(lib,'create:character',{character:{name:'Captain'}}),lockedFields:['first_mes'],batchId:'b'};
  const world={...A.proposal(lib,'create:world',{world:{name:'Atlas',entries:[{comment:'Pier',content:'Text'}]}}),
    locked:true,lockedEntryIds:['0'],batchId:'b'};
  world.operations[0].value.entries[0].id=0;
  const packet={drafts:[{time:1,plan:card},{time:2,plan:world}],records:[],versions:[],limits:[]};
  const saved=backup.normalize(packet),rows=backup.transfer({},saved,'replace').data.drafts;
  assert.deepEqual(plain(rows[0].plan.lockedFields),['first_mes']);
  assert.equal(rows[1].plan.locked,true);assert.deepEqual(plain(rows[1].plan.lockedEntryIds),['0']);
  assert.ok(C.isLocked(rows[1].plan,0));assert.ok(rows.every(row=>row.revision===row.plan.draftRevision));
  for(const ids of [[0,'0'],['missing'],[{}],false]){
    world.lockedEntryIds=ids;assert.throws(()=>backup.normalize(packet),/lockedEntryIds/);
  }
  world.lockedEntryIds=[0];
  for(const fields of [['first_mes','first_mes'],['id'],['__proto__'],false]){
    card.lockedFields=fields;assert.throws(()=>backup.normalize(packet),/lockedFields/);
  }
});
test("manual world edits preserve metadata and entry zero across rename, removal, insertion and adoption",()=>{
  const lib=S.emptyLibrary();
  const result={world:{name:'Ports',entries:[{comment:'Pier',content:'Old',constant:true},{comment:'Gone',content:'Removed'}]}};
  const plan={...A.proposal(lib,'create:world',result),result};
  const work=plan.operations[0].value;work.entries[0].id=0;work.entries[0].stExtensions={future:[1,2]};work.creationRecordKeys=['origin'];
  const body={world:{name:'Edited',entries:[{...result.world.entries[0],comment:'New pier',keys:['bell'],content:'Manual'},
    {comment:'Beacon',content:'New entry'}]}};
  const next=C.editDraft(lib,plan,body,[0,null]),updated=next.operations[0].value;
  assert.equal(updated.id,work.id);assert.deepEqual(plain(updated.creationRecordKeys),['origin']);
  assert.equal(updated.entries[0].id,0);assert.deepEqual(plain(updated.entries[0].stExtensions),{future:[1,2]});
  assert.equal(updated.entries[0].constant,true);assert.notEqual(updated.entries[1].id,work.entries[1].id);
  assert.deepEqual(plain(next.result),body);assert.equal(work.entries[0].comment,'Pier');
  assert.throws(()=>C.editDraft(lib,plan,{world:{name:'Book',entries:[]}},[]));
  assert.throws(()=>C.editDraft(lib,plan,{world:{name:'Book',entries:[{comment:'',content:'x'}]}},[null]));
  assert.equal(lib.worldBooks.length,0);A.commit(lib,next);assert.equal(lib.worldBooks[0].entries[0].content,'Manual');
});
test("old restored world drafts keep opaque metadata on the stored rows through editing and subsequent requests",()=>{
  const lib=S.emptyLibrary(),result={world:{name:'Archive',entries:[{comment:'Key',content:'Old'}]}};
  const plan={...A.proposal(lib,'create:world',result),batchId:'older',locked:true};
  const work=plan.operations[0].value;work.entries[0].id=0;
  Object.assign(work.entries[0],{stExtensions:{future:'private extension'},originalPayload:{opaque:[0,'0']}});
  plan.result={world:{name:work.name,entries:plain(work.entries)}};
  const form=C.draftResult(plan);form.world.entries[0].content='Manual';
  const updated=C.editDraft(lib,plan,form,[0]);
  assert.equal(updated.operations[0].value.entries[0].id,0);
  assert.deepEqual(plain(updated.operations[0].value.entries[0].originalPayload),{opaque:[0,'0']});
  assert.deepEqual(plain(updated.operations[0].value.entries[0].stExtensions),{future:'private extension'});
  const {previousDrafts,created}=C.stageDrafts(lib,[plan],['character']);
  for(const value of [form,previousDrafts,created])assert.doesNotMatch(JSON.stringify(value),/private extension|originalPayload|"id":/);
  const rerun=A.proposal(lib,'create:world',{world:{name:'Revised',entries:[{comment:'Key',content:'New'}]}});
  C.preserveIds(rerun,updated);
  assert.equal(rerun.operations[0].value.entries[0].id,0);
  assert.deepEqual(plain(rerun.operations[0].value.entries[0].stExtensions),{future:'private extension'});
  assert.deepEqual(plain(rerun.operations[0].value.entries[0].originalPayload),{opaque:[0,'0']});
  assert.equal(lib.worldBooks.length,0);
});
test("all other creation modules validate handwritten results and materialize the same text in their operations",()=>{
  const lib=S.emptyLibrary();lib.characters=[{id:0,name:'Pilot'}];
  const cases=[
    ['sections',{style:'Old'},v=>v.style='Manual'],
    ['prompt',{name:'P',blocks:[{name:'A',content:'Old'}]},v=>v.blocks[0].content='Manual'],
    ['group',{name:'Crew',members:[{characterId:'0'}]},v=>v.scenario='Manual'],
    ['chat',{name:'Chat',messages:[{name:'Pilot',mes:'Old',is_user:false}]},v=>v.messages[0].mes='Manual'],
    ['regex',{scriptName:'Bell',findRegex:'/bell/g',replaceString:''},v=>v.replaceString='Manual'],
    ['quick',{name:'Reply',replies:[{label:'Call',message:'Old'}]},v=>v.replies[0].message='Manual'],
    ['timeline',{notes:[{title:'Note',body:'Old'}]},v=>v.notes[0].body='Manual'],
    ['graph',{nodes:['Pilot','Bell'],edges:[{from:'Pilot',to:'Bell',label:'Calls'}]},v=>v.edges[0].note='Manual'],
    ['script',{name:'Scene',beats:[{speaker:'narrator',line:'Old'}]},v=>v.beats[0].line='Manual'],
    ['memory',{html:'<section><h2>Old</h2></section>'},v=>v.html='<section><h2>Manual</h2></section>'],
    ['backup',{note:'Old'},v=>v.note='Manual'],
  ];
  for(const [kind,value,edit] of cases){
    const result={[kind]:value},task='create:'+kind,context={availableCharacters:lib.characters};
    const plan={...A.proposal(lib,task,result,context),result},original=JSON.stringify(plan),nextResult=plain(result);edit(nextResult[kind]);
    const next=C.editDraft(lib,plan,nextResult);
    assert.equal(JSON.stringify(plan),original);assert.deepEqual(plain(next.result),nextResult);
    assert.match(JSON.stringify(next.operations),/Manual/,kind);assert.deepEqual(plain(next.operations.map(op=>op.key)),plain(plan.operations.map(op=>op.key)));
    const target=A.copy(lib);A.commit(target,next);assert.match(JSON.stringify(target),/Manual/,kind);
    if(kind==='graph')assert.equal(target.graph.edges[0].to,target.graph.nodes[1].id);
    if(kind==='memory')assert.throws(()=>C.editDraft(lib,plan,{memory:{html:'<section><h2>A</h2><script></script></section>'}}));
  }
});
console.log(`${total} creation session checks passed`);
