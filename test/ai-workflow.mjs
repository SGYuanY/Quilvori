import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { webcrypto } from "node:crypto";

const values = new Map();
const context = vm.createContext({
  console,
  JSON,
  TextEncoder,
  TextDecoder,
  Uint8Array,
  Uint32Array,
  DataView,
  btoa,
  atob,
  crypto: webcrypto,
  structuredClone,
  RegExp,
  Error,
  Date,
  Math,
  Map,
  Set,
  AbortController,
  setTimeout,
  clearTimeout,
  localStorage: {
    getItem: (key) => values.get(key) || null,
    setItem: (key, value) => values.set(key, value),
  },
  fetch: () => {
    throw new Error("No real network in workflow tests");
  },
});
context.globalThis = context;
for (const name of ["png", "formats", "store", "entry-impact", "library-actions", "creative-dialogue", "pair-review", "ai-tasks", "creation-output", "model-providers", "model"])
  vm.runInContext(
    fs.readFileSync(new URL(`../js/${name}.js`, import.meta.url), "utf8"),
    context,
    { filename: `${name}.js` },
  );
const A = context.NIJANAI,
  Store = context.TAStore;
const native = (value) => JSON.parse(JSON.stringify(value));
let count = 0;
function test(name, fn) {
  fn();
  count++;
  console.log("ok", name);
}
function setup() {
  const library = Store.demoLibrary();
  const book = library.worldBooks[0],
    card = library.characters[0];
  Object.assign(book.entries[0], {
    constant: true,
    enabled: false,
    position: "at_depth",
    depth: 12,
    order: 501,
    secondaryKeys: ["secondary"],
    extensions: { preserve: true },
  });
  const entry = book.entries[0];
  const ctx = {
    instruction: "只修改选中条目的正文",
    bookId: book.id,
    allowClear: false,
    targets: [
      {
        target: "entry",
        id: entry.id,
        fields: ["content"],
        value: A.copy(entry),
      },
    ],
    reference: { card, book },
  };
  return { library, book, card, entry, ctx };
}
test("a proposal never mutates the library; applying preserves entry identity and all configuration", () => {
  const { library, entry, ctx } = setup(),
    before = JSON.stringify(library),
    snapshot = A.copy(entry);
  const plan = A.proposal(
    library,
    "edit",
    {
      changes: [
        {
          target: "entry",
          id: entry.id,
          fields: { content: "调整后的正文。" },
        },
      ],
    },
    ctx,
  );
  assert.equal(JSON.stringify(library), before);
  const receipt = A.commit(library, plan);
  assert.deepEqual(native(entry), {
    ...native(snapshot),
    content: "调整后的正文。",
  });
  A.undo(library, receipt, plan);
  assert.equal(JSON.stringify(library), before);
});
test("an empty change list does not delete entries", () => {
  const { library, ctx } = setup(),
    before = JSON.stringify(library);
  const plan = A.proposal(library, "edit", { changes: [] }, ctx);
  assert.equal(plan.operations.length, 0);
  assert.equal(JSON.stringify(library), before);
});
test("edit resolves model and selection IDs to the stored entry before applying changes", () => {
  const { library, entry, ctx } = setup();
  entry.id = 0;
  entry.content = "before OLD after";
  Object.assign(ctx.targets[0], { id: entry.id, value: A.copy(entry) });
  ctx.selection = { id: 0, field: "content", start: 7, end: 10, text: "OLD" };
  const change = { target: "entry", id: "0", fields: { content: "before NEW after" } };
  const raw = { changes: [change] };
  assert.equal(A.validate("edit", raw, ctx).changes[0].id, 0);
  assert.equal(change.id, "0");
  ctx.selection.id = "0";
  assert.equal(A.validate("edit", { changes: [{ ...change, id: 0 }] }, ctx).changes[0].id, 0);
  assert.throws(() => A.validate("edit", { changes: [change, { ...change, id: 0 }] }, ctx), /同一个栏位/);
  assert.throws(() => A.validate("edit", { changes: [{ ...change, id: "00" }] }, ctx), /未选中的对象/);
  const plan = A.proposal(library, "edit", raw, ctx);
  assert.equal(plan.operations[0].entryId, 0);
  A.commit(library, plan);
  assert.equal(entry.content, change.fields.content);
});
test("hand-edited previews validate the selection, preserve undo values and keep model input immutable",()=>{
  const {library,entry,ctx}=setup();
  entry.id=0;entry.content="Start OLD end";
  Object.assign(ctx.targets[0],{id:0,value:A.copy(entry)});
  ctx.selection={id:"0",field:"content",start:6,end:9,text:"OLD"};
  const raw={changes:[{target:"entry",id:"0",fields:{content:"Start AI end"}}]};
  const plan={...A.proposal(library,"edit",raw,ctx),result:A.copy(raw)},op=plan.operations[0];
  const original=JSON.stringify(plan);
  for(const value of ["","  ","Moved text",null,1,["Start AI end"]]){
    assert.throws(()=>A.editOperation(plan,op,value));
    assert.equal(JSON.stringify(plan),original);
  }
  A.editOperation(plan,op,"Start hand-written end");
  assert.equal(op.after,plan.result.changes[0].fields.content);
  assert.equal(op.before,"Start OLD end");
  assert.equal(raw.changes[0].fields.content,"Start AI end");
  const receipt=A.commit(library,plan);
  assert.equal(entry.content,"Start hand-written end");
  assert.throws(()=>A.editOperation(plan,op,"Start again end"));
  A.undo(library,receipt,plan);
  assert.equal(entry.content,"Start OLD end");
});
test("pair edits keep array boundaries, entry identity and trigger settings, including after undo",()=>{
  const {library,card,book}=setup();
  card.id=book.id=0;card.alternate_greetings=["Before"];
  const ref=context.TAPairReview.manuscripts(card,book,null);
  const target={target:"character",id:"0",field:"alternate_greetings"};
  const raw={summary:"More greetings",suggestions:[{title:"Arrival",advice:"Use two scenes",
    sources:[{...target,quote:"Before"}],changes:[{...target,value:["Pending"]}],
    addEntries:[{comment:"New",content:"Pending",constant:true,order:22,keys:["east"]}]}]};
  const plan=A.proposal(library,"pair-review",raw,{...ref,intent:"revise"});
  const [set,add]=plan.operations,original=JSON.stringify(plan);
  const extra={comment:"Port",content:"Ship at dawn",keys:["a,b","wharf"],secondaryKeys:[]};
  for(const value of ["text",[null],[""],[],[{}]])assert.throws(()=>A.editOperation(plan,set,value));
  for(const patch of [{comment:" "},{content:null},{keys:"east"},{secondaryKeys:[3]},{id:5},{order:1}])
    assert.throws(()=>A.editOperation(plan,add,{...extra,...patch}));
  assert.equal(JSON.stringify(plan),original);
  const id=add.value.id,prior=JSON.stringify(library),greetings=["First\n\nSecond","Another"];
  A.editOperation(plan,set,greetings);A.editOperation(plan,add,extra);
  greetings[1]="Not part of the saved edit";extra.keys.pop();
  const receipt=A.commit(library,plan,[set.key,add.key]);
  assert.deepEqual(native(card.alternate_greetings),["First\n\nSecond","Another"]);
  assert.deepEqual(native(book.entries.at(-1)),native(add.value));
  assert.deepEqual(native(add.value.keys),["a,b","wharf"]);
  assert.equal(add.value.order,22);assert.equal(add.value.constant,true);
  assert.equal(add.value.id,id);assert.equal(add.label,"Port");
  assert.equal(plan.result.suggestions[0].addEntries[0].comment,"Port");
  A.undo(library,receipt,plan);
  assert.equal(JSON.stringify(library),prior);
});
test("clarification and missing result fields never become an empty world book", () => {
  const { library, ctx } = setup(),
    before = JSON.stringify(library);
  for (const result of [
    { unsure: true, question: "Which entry?" },
    { status: "needs_input", question: "Which field?" },
    { entries: [] },
    {},
  ])
    assert.throws(() => A.proposal(library, "edit", result, ctx));
  assert.equal(JSON.stringify(library), before);
});
test("unselected entries, fields and duplicate updates are rejected", () => {
  const { library, entry, ctx } = setup();
  for (const changes of [
    [{ target: "entry", id: "wrong", fields: { content: "x" } }],
    [{ target: "entry", id: entry.id, fields: { comment: "x" } }],
    [
      { target: "entry", id: entry.id, fields: { content: "x" } },
      { target: "entry", id: entry.id, fields: { content: "y" } },
    ],
  ])
    assert.throws(() => A.proposal(library, "edit", { changes }, ctx));
});
test("missing optional fields are retained and empty fields require explicit permission", () => {
  const { library, card } = setup();
  card.creator_notes = "原备注";
  const ctx = {
    targets: [
      {
        target: "character",
        id: card.id,
        fields: ["personality", "creator_notes"],
        value: A.copy(card),
      },
    ],
    allowClear: false,
  };
  const result = {
    changes: [
      { target: "character", id: card.id, fields: { personality: "新性格" } },
    ],
  };
  A.commit(library, A.proposal(library, "edit", result, ctx));
  assert.equal(card.creator_notes, "原备注");
  const clear = {
    changes: [
      { target: "character", id: card.id, fields: { creator_notes: "" } },
    ],
  };
  assert.throws(() => A.proposal(library, "edit", clear, ctx));
  ctx.allowClear = true;
  A.commit(library, A.proposal(library, "edit", clear, ctx));
  assert.equal(card.creator_notes, "");
});
test("stale previews fail atomically, without overwriting manual edits", () => {
  const { library, book, ctx } = setup();
  const second = book.entries[1];
  ctx.targets.push({
    target: "entry",
    id: second.id,
    fields: ["content"],
    value: A.copy(second),
  });
  const result = {
    changes: ctx.targets.map((target) => ({
      target: "entry",
      id: target.id,
      fields: { content: "新正文" },
    })),
  };
  const plan = A.proposal(library, "edit", result, ctx);
  second.content = "手工改动";
  const before = JSON.stringify(library);
  assert.throws(() => A.commit(library, plan), /变化/);
  assert.equal(JSON.stringify(library), before);
});
test("changes made while a request was in flight invalidate its proposal", () => {
  const { library, entry, ctx } = setup();
  entry.content = "请求期间的改动";
  assert.throws(
    () =>
      A.proposal(
        library,
        "edit",
        {
          changes: [
            { target: "entry", id: entry.id, fields: { content: "新正文" } },
          ],
        },
        ctx,
      ),
    /改变/,
  );
});
test("undo refuses to overwrite subsequent manual changes", () => {
  const { library, entry, ctx } = setup();
  const plan = A.proposal(
    library,
    "edit",
    {
      changes: [
        { target: "entry", id: entry.id, fields: { content: "新正文" } },
      ],
    },
    ctx,
  );
  const receipt = A.commit(library, plan);
  entry.content = "应用后的手改";
  assert.throws(() => A.undo(library, receipt, plan));
  assert.equal(entry.content, "应用后的手改");
});
test("a selection edit must preserve the exact prefix and suffix", () => {
  const { library, entry, ctx } = setup();
  entry.content = "前文。需要修改。后文。";
  ctx.targets[0].value = A.copy(entry);
  ctx.selection = {
    id: entry.id,
    field: "content",
    start: 3,
    end: 8,
    text: "需要修改。",
  };
  assert.doesNotThrow(() =>
    A.proposal(
      library,
      "edit",
      {
        changes: [
          {
            target: "entry",
            id: entry.id,
            fields: { content: "前文。已经修改。后文。" },
          },
        ],
      },
      ctx,
    ),
  );
  assert.throws(() =>
    A.proposal(
      library,
      "edit",
      {
        changes: [
          {
            target: "entry",
            id: entry.id,
            fields: { content: "前文。已经修改。另一个结尾。" },
          },
        ],
      },
      ctx,
    ),
  );
});
test("an explicit first greeting edit replaces that field and leaves alternate greetings alone", () => {
  const { library, card } = setup(),
    greetings = A.copy(card.alternate_greetings);
  const ctx = {
    targets: [
      {
        target: "character",
        id: card.id,
        fields: ["first_mes"],
        value: A.copy(card),
      },
    ],
  };
  A.commit(
    library,
    A.proposal(
      library,
      "edit",
      {
        changes: [
          {
            target: "character",
            id: card.id,
            fields: { first_mes: "新的主开场白" },
          },
        ],
      },
      ctx,
    ),
  );
  assert.equal(card.first_mes, "新的主开场白");
  assert.deepEqual(native(card.alternate_greetings), native(greetings));
});
test("changing appearance cannot silently replace a setting entry", () => {
  const { library, card, book } = setup(),
    before = A.copy(book);
  const ctx = {
    targets: [
      {
        target: "character",
        id: card.id,
        fields: ["description"],
        value: A.copy(card),
      },
    ],
    reference: { book },
  };
  A.commit(
    library,
    A.proposal(
      library,
      "edit",
      {
        changes: [
          {
            target: "character",
            id: card.id,
            fields: { description: "新的外貌" },
          },
        ],
      },
      ctx,
    ),
  );
  assert.deepEqual(native(book), native(before));
});
test("new cards allow optional blanks and never create unrelated module objects", () => {
  const { library } = setup(),
    before = A.copy(library);
  const plan = A.proposal(
    library,
    "create:character",
    { character: { name: "新角色", creator_notes: "" } },
    { brief: "新角色" },
  );
  A.commit(library, plan);
  assert.equal(library.characters.length, before.characters.length + 1);
  assert.equal(library.characters.at(-1).system_prompt, "");
  for (const key of Object.keys(before).filter((key) => key !== "characters"))
    assert.deepEqual(native(library[key]), native(before[key]));
  assert.throws(() =>
    A.proposal(
      library,
      "create:character",
      { character: { name: "x" }, world: { name: "wrong", entries: [] } },
      { brief: "x" },
    ),
  );
});
test("new constant world entries can have no primary or secondary keywords", () => {
  const { library } = setup();
  const plan = A.proposal(
    library,
    "create:world",
    {
      world: {
        name: "新书",
        entries: [
          {
            comment: "规则",
            content: "恒定规则",
            constant: true,
            keys: [],
            secondaryKeys: [],
          },
        ],
      },
    },
    { brief: "x" },
  );
  A.commit(library, plan);
  const entry = library.worldBooks.at(-1).entries[0];
  assert.equal(entry.constant, true);
  assert.equal(entry.secondaryKeys.length, 0);
});
test("review requires evidence present in the actual source; an empty valid report is allowed", () => {
  const { card, book } = setup(),
    ctx = { card, book };
  assert.doesNotThrow(() => A.validate("review", { items: [] }, ctx));
  const item = {
    severity: "warn",
    kind: "logic",
    title: "需要核对",
    entry: book.entries[0].comment,
    place: book.entries[0].id,
    detail: "两个条件需要确认",
    evidence: [book.entries[0].content],
  };
  assert.doesNotThrow(() => A.validate("review", { items: [item] }, ctx));
  assert.throws(() =>
    A.validate(
      "review",
      { items: [{ ...item, evidence: ["这段话根本不存在"] }] },
      ctx,
    ),
  );
  assert.throws(() => A.validate("review", {}, ctx));
});
test("only enabled writing style reaches prose generation while other tasks keep their own constraints", () => {
  const originalUI = context.TAUI, originalI18n = context.TAI18n;
  const guide = task => context.NIJANModel.systemPrompt(A.prompt(task, {}), task);
  try {
    context.TAI18n = { t:key=>key,prefs:{ replyLength:"custom", replyChars:321 } };
    const legacy=Store.emptyLibrary();
    delete legacy.sections;
    context.TAUI = {state:{lib:Store.verify(legacy)}};
    assert.doesNotMatch(guide("create:world"), /创作正文参考文风/);
    const style = context.TAUI.state.lib.sections.style;
    Object.assign(style,{on:false,custom:"Fixture style",text:"Other style",preset:"spare"});
    assert.doesNotMatch(guide("create:character"), /创作正文参考文风|Fixture style|Other style/);
    assert.match(guide("create:character"), /321/);
    style.on=true;
    assert.match(guide("create:character"), /创作正文参考文风：Fixture style/);
    for (const task of ["review","organize","questions","create:regex","create:graph","create:backup"]) {
      assert.doesNotMatch(guide(task), /321|创作正文参考文风|Fixture style/);
    }
  } finally {
    context.TAUI=originalUI;
    context.TAI18n=originalI18n;
  }
});
test("organizing missing fields can only quote existing text and preserves optional blanks", () => {
  const { library, card } = setup();
  card.creator_notes = "";
  const ctx = { card: A.copy(card), fields: ["creator_notes"] };
  assert.throws(() =>
    A.proposal(
      library,
      "organize",
      { fields: { creator_notes: "凭空编的新经历" } },
      ctx,
    ),
  );
  assert.equal(
    A.proposal(library, "organize", { fields: {} }, ctx).operations.length,
    0,
  );
});

const samples = {
  sections: { sections: { style: "短句、具体。" } },
  prompt: {
    prompt: { name: "文风", blocks: [{ name: "叙述", content: "具体描写。" }] },
  },
  regex: {
    regex: { scriptName: "引号", findRegex: "/a/g", replaceString: "" },
  },
  quick: {
    quick: { name: "回应", replies: [{ label: "继续", message: "继续。" }] },
  },
  timeline: { timeline: { notes: [{ title: "注", body: "场景规则。" }] } },
  graph: {
    graph: {
      nodes: [{ label: "甲" }, { label: "乙" }],
      edges: [{ from: "甲", to: "乙", label: "朋友" }],
    },
  },
  memory: { memory: { html: "<section><h2>现在</h2><p>雨夜。</p></section>" } },
  backup: { backup: { note: "写作稿备份。" } },
  chat: {
    chat: {
      name: "示例阅读稿",
      messages: [{ name: "旁白", mes: "雨落下来。", is_user: false }],
    },
  },
};
for (const [module, result] of Object.entries(samples))
  test(`${module} output is routed only to its own module and can be undone`, () => {
    const { library } = setup(),
      before = JSON.stringify(library),
      plan = A.proposal(library, `create:${module}`, result, { brief: "x" });
    const receipt = A.commit(library, plan);
    assert.notEqual(JSON.stringify(library), before);
    A.undo(library, receipt, plan);
    assert.equal(JSON.stringify(library), before);
  });
test("groups cannot be applied before their referenced character card", () => {
  const { library } = setup(),
    virtual = A.copy(library);
  const cardPlan = A.proposal(
    virtual,
    "create:character",
    { character: { name: "新成员" } },
    { brief: "x" },
  );
  A.commit(virtual, A.copy(cardPlan));
  const added = virtual.characters.at(-1);
  const groupPlan = A.proposal(
    virtual,
    "create:group",
    { group: { name: "新群", members: [{ characterId: added.id }] } },
    { brief: "x", availableCharacters: virtual.characters },
  );
  assert.throws(() => A.commit(library, groupPlan), /先应用/);
  A.commit(library, cardPlan);
  A.commit(library, groupPlan);
  assert.equal(library.groups.at(-1).members[0].characterId, added.id);
});

test("graph node bindings use explicit IDs first, unique names only, and respect an explicit empty binding",()=>{
  const library=Store.emptyLibrary();
  library.characters=[{id:"first",name:"Rowan"},{id:"second",name:"Rowan"},{id:0,name:"Zero"},{id:7,name:"Seven"},{id:"00",name:"Double"}];
  const context={availableCharacters:library.characters};
  const plan=(node,ctx=context)=>A.proposal(library,"create:graph",{graph:{nodes:[node],edges:[]}},ctx);
  const bound=node=>plan(node).operations[0].value.characterId;
  assert.equal(bound({label:"Rowan",characterId:"second"}),"second");
  assert.equal(bound({label:"Rowan"}),null);
  assert.equal(bound("Zero"),0);
  for(const id of [0,"0",7,"7","00"])assert.equal(bound({label:"Rowan",characterId:id}),id==="00"?id:Number(id));
  for(const id of ["",null])assert.equal(bound({label:"Zero",characterId:id}),null);
  assert.throws(()=>bound({label:"Zero",characterId:"missing"}),/不存在/);
  const oldContext={availableCharacters:library.characters.map(row=>({...row}))};
  const pending=plan("Zero");library.characters=library.characters.filter(row=>row.id!==0);
  assert.throws(()=>plan({label:"Double",characterId:"0"},oldContext),/不存在/);
  assert.throws(()=>A.commit(library,pending),/先应用/);
  assert.equal(library.graph.nodes.length,0);assert.ok(!pending.operations[0].applied);
});

test("legacy graph and group references use portable IDs at adoption, while duplicate members are rejected",()=>{
  const library=Store.emptyLibrary();library.characters=[{id:0,name:"Zero"},{id:"00",name:"Double"}];
  const context={availableCharacters:library.characters},make=members=>A.proposal(library,"create:group",{group:{name:"Party",members:members.map(characterId=>({characterId}))}},context);
  assert.throws(()=>make([0,"0"]),/重复/);
  assert.throws(()=>make(["missing"]),/不存在/);
  const pending=make(["0","00"]);assert.deepEqual(native(pending.operations[0].value.members.map(row=>row.characterId)),[0,"00"]);
  pending.operations[0].value.members[0].characterId="0";
  A.commit(library,pending);assert.equal(library.groups.length,1);
  const group=make(["00"]);group.operations[0].value.members.push({characterId:"00"});
  assert.throws(()=>A.commit(library,group),/重复/);
  library.graph.nodes=[{id:0,label:"A"},{id:"00",label:"B"}];
  const add={id:"pending",operations:[{key:"edge",kind:"add",path:["graph","edges"],value:{id:0,from:"0",to:"00",label:"Old pair"}}]};
  A.commit(library,add);assert.equal(library.graph.edges.length,1);
  const collision={id:"pending",operations:[{key:"again",kind:"add",path:["graph","nodes"],value:{id:"0",label:"Other",characterId:null}}]};
  assert.throws(()=>A.commit(library,collision),/变化/);assert.equal(library.graph.nodes.length,2);
  const duplicate={id:"pending",operations:[8,"8"].map((id,i)=>({key:"n"+i,kind:"add",path:["graph","nodes"],value:{id,label:"New"}}))};
  assert.throws(()=>A.commit(library,duplicate),/变化/);assert.equal(library.graph.nodes.length,2);
});
test("script speakers retain narrator and use portable IDs before unique names",()=>{
  const library=Store.emptyLibrary();
  library.characters=[{id:0,name:"North"},{id:7,name:"Rowan"},{id:"00",name:"Rowan"},{id:"narrator-card",name:"旁白"}];
  const build=speakers=>A.proposal(library,"create:script",{script:{name:"Cast",beats:speakers.map(speaker=>({speaker,line:"Fixture"}))}});
  const plan=build([0,"7","00","North","narrator","旁白"]);
  A.commit(library,plan);
  assert.deepEqual(native(library.scripts[0].beats.map(b=>b.speaker)),["0","7","00","0","narrator","narrator"]);
  assert.throws(()=>build(["Rowan"]),/引用/);
});
test("whitespace-only outputs cannot bypass the clearing permission", () => {
  const { library, entry, ctx } = setup();
  assert.throws(
    () =>
      A.proposal(
        library,
        "edit",
        {
          changes: [
            { target: "entry", id: entry.id, fields: { content: "  \n " } },
          ],
        },
        ctx,
      ),
    /清空/,
  );
});
test("invalid nested graph, timeline, and group values are rejected before proposal creation", () => {
  const { library, card } = setup();
  const invalid = [
    ["graph", { graph: { nodes: [null], edges: [] } }],
    [
      "graph",
      {
        graph: { nodes: [{ label: "甲", characterId: "unknown" }], edges: [] },
      },
    ],
    [
      "graph",
      {
        graph: {
          nodes: ["甲", "乙"],
          edges: [
            { from: "甲", to: "乙", label: "朋友", note: { invalid: true } },
          ],
        },
      },
    ],
    [
      "timeline",
      { timeline: { notes: [{ title: "注", body: "内容", floor: "0" }] } },
    ],
    [
      "group",
      {
        group: {
          name: "群聊",
          members: [{ characterId: card.id, talkativeness: "0.5" }],
        },
      },
    ],
  ];
  const before = JSON.stringify(library);
  invalid.forEach(([module, result]) =>
    assert.throws(() =>
      A.proposal(library, `create:${module}`, result, {
        brief: "x",
        availableCharacters: library.characters,
      }),
    ),
  );
  assert.equal(JSON.stringify(library), before);
});
test("graph edges cannot be applied without their endpoints", () => {
  const { library } = setup();
  const plan = A.proposal(
    library,
    "create:graph",
    {
      graph: {
        nodes: ["甲", "乙"],
        edges: [{ from: "甲", to: "乙", label: "朋友" }],
      },
    },
    { brief: "x" },
  );
  const edge = plan.operations.find(
    (operation) => operation.path[1] === "edges",
  );
  const before = JSON.stringify(library);
  assert.throws(() => A.commit(library, plan, [edge.key]), /人物/);
  assert.equal(JSON.stringify(library), before);
});
test("local checks treat optional blanks as notes", () => {
  const library = Store.emptyLibrary();
  library.characters.push({ id: "optional", name: "只填名字", tags: [] });
  assert.equal(
    context.TAFormats.checkConsistency(library, "optional").filter(
      (item) => item.severity === "error",
    ).length,
    0,
  );
});
test("local checks resolve numeric character and book IDs and keep leading zeros distinct", () => {
  const library = Store.emptyLibrary();
  library.characters.push({ id: 0, name: "守门人", first_mes: "他喝了一杯酒。" });
  library.worldBooks.push(
    { id: 0, entries: [{ id: 1, constant: true, content: "禁止饮酒。" }] },
    { id: "00", entries: [] },
  );
  const errors = (cardId, bookId) => native(context.TAFormats.checkConsistency(library, cardId, bookId))
    .filter(item => item.severity === "error").map(item => item.title);
  assert.deepEqual(errors("0", 0), ["规矩不许饮酒，正文却在喝酒"]);
  assert.deepEqual(errors(0, "0"), errors("0", 0));
  assert.deepEqual(errors("0", "00"), []);
});
test("undoing a new character refuses to break subsequent references", () => {
  const { library } = setup();
  const plan = A.proposal(
    library,
    "create:character",
    { character: { name: "新增人物" } },
    { brief: "x" },
  );
  const receipt = A.commit(library, plan),
    added = library.characters.at(-1);
  library.groups.push({
    id: "later-group",
    members: [{ characterId: added.id }],
  });
  const before = JSON.stringify(library);
  assert.throws(() => A.undo(library, receipt, plan), /后续引用/);
  assert.equal(JSON.stringify(library), before);
});
test("undo checks only the surviving links and keeps both receipt and proposal intact on failure", () => {
  const library=Store.emptyLibrary();
  const card={id:0,name:"Linked pilot",source:{embeddedBookId:"old"}};
  library.characters.push(card);
  const book={id:7,name:"Light register",entries:[]};
  const plan={id:"batch",operations:[
    {key:"new-book",kind:"add",path:["worldBooks"],value:book},
    {key:"attach",kind:"set",path:["characters"],id:0,field:"source",before:{embeddedBookId:"old"},after:{embeddedBookId:"7"}},
    {key:"new-set",kind:"add",path:["quickReplySets"],value:{id:"companion",workSource:{bookId:"7"},replies:[]}},
  ]};
  const receipt=A.commit(library,plan);
  library.quickReplySets.push({id:"later",name:"Lantern replies",workSource:{bookId:"7"},replies:[]});
  const before=JSON.stringify([library,receipt,plan]);
  assert.throws(()=>A.undo(library,receipt,plan),error=>error.code==="work-in-use" &&
    error.references.length===1 && error.references[0].type==="replyBook" && error.message.includes("Lantern replies"));
  assert.equal(JSON.stringify([library,receipt,plan]),before);
  library.quickReplySets.pop();
  A.undo(library,receipt,plan);
  assert.deepEqual(native(card.source),{embeddedBookId:"old"});
  assert.equal(library.worldBooks.length,0);assert.equal(library.quickReplySets.length,0);
});
test("restoring a receipt field cannot resurrect a link to another work removed in the same undo", () => {
  const library=Store.emptyLibrary();
  const card={id:0,name:"Referenced pilot",embeddedBookId:"w"},book={id:"w",name:"Harbor",entries:[]};
  library.characters.push(card);
  const plan={id:"batch",operations:[
    {key:"add",kind:"add",path:["worldBooks"],value:book},
    {key:"unlink",kind:"set",path:["characters"],id:0,field:"embeddedBookId",before:"w",after:""},
  ]};
  const receipt=A.commit(library,plan);
  assert.throws(()=>A.undo(library,receipt,plan),error=>error.code==="work-in-use" && error.references[0].type==="embedded");
  assert.equal(card.embeddedBookId,"");assert.equal(library.worldBooks.length,1);
});
test("undo protects later graph edges and journal links to numeric zero", () => {
  const library=Store.emptyLibrary(),node={id:0,label:"Dock"},chat={id:0,name:"Harbor log",messages:[]};
  const plan={id:"batch",operations:[
    {key:"node",kind:"add",path:["graph","nodes"],value:node},
    {key:"chat",kind:"add",path:["chats"],value:chat},
  ]};
  const receipt=A.commit(library,plan);
  library.graph.edges.push({id:"later",label:"Later edge",from:"0",to:"0"});
  library.timeline.notes.push({id:0,title:"Later note",chatId:"0"});
  assert.throws(()=>A.undo(library,receipt,plan),error=>error.code==="work-in-use" &&
    error.message.includes("Later edge") && error.message.includes("Later note"));
  assert.equal(library.graph.nodes.length,1);assert.equal(library.chats.length,1);
});
test("large-book references preserve complete relevant entries and state the omitted scope", () => {
  const book = {
    id: "large",
    name: "大书",
    entries: Array.from({ length: 100 }, (_, i) => ({
      id: `entry-${i}`,
      comment: i === 90 ? "林舟" : "其他条目" + i,
      content: (i === 90 ? "林舟相关设定。" : "其他设定。").repeat(120),
      keys: i === 90 ? ["林舟"] : [],
      depth: 7,
      extensions: { keep: true },
    })),
  };
  const before = JSON.stringify(book);
  const selected = A.referenceBook(book, "请修改林舟", ["entry-0"], 5000);
  assert.equal(selected.scope.totalEntries, 100);
  assert.ok(selected.scope.omittedEntries > 0);
  assert.ok(!selected.entries.some((entry) => entry.id === "entry-0"));
  assert.deepEqual(
    native(selected.entries.find((entry) => entry.id === "entry-90")),
    native(book.entries[90]),
  );
  assert.equal(JSON.stringify(book), before);
  const review = A.reviewBook(book, ["entry-0", "entry-90"]);
  assert.deepEqual(native(review.entries.map((entry) => entry.id)), [
    "entry-0",
    "entry-90",
  ]);
  assert.equal(review.scope.mode, "selected_entries");
});
test('selected review rows resolve mixed IDs and report only the entries actually sent',()=>{
  for (const id of [0,'0']) {
    const book={id:0,entries:[{id,content:'selected'},{id:1,content:'unselected'}]};
    const requested=id===0?'0':0, result=A.reviewBook(book,[requested,'missing',id]);
    assert.deepEqual(native(result.entries),[book.entries[0]]);
    assert.deepEqual(native(result.scope.entryIds),[id]);
    result.entries[0].content='mutated copy';
    assert.equal(book.entries[0].content,'selected');
    assert.deepEqual(native(A.reviewBook(book,['missing']).scope.entryIds),[]);
  }
});
console.log(`${count} AI workflow checks passed`);
