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
  crypto: webcrypto,
});
for (const name of ["formats", "store", "creative-dialogue", "ai-tasks", "creation-output", "creation"])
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
