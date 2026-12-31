import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { webcrypto } from "node:crypto";
import http from "node:http";
import { once } from "node:events";

const storage = new Map([
  [
    "nijan-model",
    JSON.stringify({
      baseUrl: "https://example.invalid/v1",
      model: "test-model",
      key: "test-secret",
      protocol: "auto",
    }),
  ],
]);
const ctx = vm.createContext({
  console,
  JSON,
  RegExp,
  Error,
  AbortController,
  URL,
  ReadableStream, Response,
  DOMException,
  TextDecoder,
  TextEncoder,
  atob, btoa,
  Uint8Array,
  Uint32Array,
  DataView,
  crypto: webcrypto,
  structuredClone,
  Date,
  Math,
  Map,
  Set,
  setTimeout,
  clearTimeout,
  localStorage: {
    getItem: (key) => storage.get(key) || null,
    setItem: (key, val) => storage.set(key, val),
  },
});
ctx.globalThis = ctx;
for (const file of ["formats", "store", "context-tools", "authoring-preview", "creative-dialogue", "organize", "pair-review", "ai-tasks", "creation-output", "model-providers", "model"])
  vm.runInContext(
    fs.readFileSync(new URL(`../js/${file}.js`, import.meta.url), "utf8"),
    ctx,
    { filename: file },
  );
const model = ctx.NIJANModel;
const json = (payload, status = 200) =>
  new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" },
  });
function stream(events, chunkSize = 5) {
  const bytes = new TextEncoder().encode(
    events
      .map(
        (event) =>
          `data: ${typeof event === "string" ? event : JSON.stringify(event)}\r\n\r\n`,
      )
      .join(""),
  );
  return byteStream(bytes,chunkSize);
}
function byteStream(bytes, chunkSize) {
  let offset = 0;
  return new Response(
    new ReadableStream({
      pull(controller) {
        if (offset >= bytes.length) {
          controller.close();
          return;
        }
        controller.enqueue(bytes.slice(offset, offset + chunkSize));
        offset += chunkSize;
      },
    }),
    { headers: { "content-type": "text/event-stream" } },
  );
}
let count = 0;
async function test(name, fn) {
  await fn();
  count++;
  console.log("ok", name);
}
await test("Responses SSE decodes split Unicode and keeps reasoning with its own task", async () => {
  ctx.fetch = async (url, options) => {
    assert.equal(url, "https://example.invalid/v1/responses");
    const request = JSON.parse(options.body);
    assert.equal(request.store, false);
    assert.equal(request.stream, true);
    assert.ok(!Object.hasOwn(request, "temperature"));
    return stream([
      {
        type: "response.reasoning_summary_text.delta",
        delta: "正在核对必要信息。",
      },
      {
        type: "response.output_text.delta",
        delta: '{"questions":["希望是什么世界？"]}',
      },
      {
        type: "response.completed",
        response: { status: "completed", output: [] },
      },
    ]);
  };
  const result = await model.runTask(
    "questions",
    { brief: "新角色" },
    { label: "追问" },
  );
  assert.equal(result.questions[0], "希望是什么世界？");
  assert.equal(model.history().at(-1).status, "validated");
  assert.equal(model.history().at(-1).reasoning, "正在核对必要信息。");
});
await test("automatic selection falls back only for an unsupported endpoint", async () => {
  const calls = [];
  ctx.fetch = async (url) => {
    calls.push(url);
    return url.endsWith("/responses")
      ? json({ error: { message: "Not found" } }, 404)
      : stream([
          { choices: [{ delta: { reasoning_content: "分类任务独立记录。" } }] },
          {
            choices: [
              { delta: { content: '{"ideas":["雨城","海港","山间"]}' } },
            ],
          },
          { choices: [{ delta: {}, finish_reason: "stop" }] },
          "[DONE]",
        ]);
  };
  const result = await model.runTask("ideas", { brief: "背景" });
  assert.equal(result.ideas.length, 3);
  assert.equal(calls.length, 2);
  assert.equal(model.history().at(-1).protocol, "chat");
  assert.equal(model.history().at(-2).reasoning, "正在核对必要信息。");
});
await test("authentication failures do not retry another protocol or expose the key", async () => {
  let calls = 0;
  ctx.fetch = async () => {
    calls++;
    return json({ error: { message: "Denied: test-secret" } }, 401);
  };
  await assert.rejects(() => model.runTask("questions", { brief: "x" }), /401/);
  assert.equal(calls, 1);
  assert.ok(!model.history().at(-1).error.includes("test-secret"));
});
await test("manual Chat Completions selection and JSON responses work", async () => {
  model.save({
    protocol: "chat",
    baseUrl: "https://example.invalid/v1/chat/completions",
  });
  ctx.fetch = async (url) => {
    assert.equal(url, "https://example.invalid/v1/chat/completions");
    return json({
      choices: [{ message: { content: '```json\n{"questions":[]}\n```' } }],
    });
  };
  assert.equal(
    (await model.runTask("questions", { brief: "x" })).questions.length,
    0,
  );
});
await test('read-only brainstorms accept completed plain questions or numbered choices',async()=>{
  ctx.fetch=async()=>json({choices:[{message:{content:'Which shelf?'},finish_reason:'stop'}]});
  assert.equal((await model.runTask('questions',{brief:'A library'})).questions[0],'Which shelf?');
  ctx.fetch=async()=>json({choices:[{message:{content:'1. An atlas\n2. A map'},finish_reason:'stop'}]});
  assert.equal((await model.runTask('ideas',{brief:'A library'})).ideas.join('|'),'An atlas|A map');
  await assert.rejects(()=>model.runTask('create:character',{brief:'A library'}));
});
await test("a clarification is a needs-input task, never a validated edit", async () => {
  ctx.fetch = async () =>
    json({
      choices: [
        {
          message: {
            content: '{"status":"needs_input","question":"请指出要改的条目"}',
          },
        },
      ],
    });
  await assert.rejects(
    () => model.runTask("questions", { brief: "x" }),
    (error) => error.code === "needs-input",
  );
  assert.equal(model.history().at(-1).status, "needs_input");
});
await test("empty or invalid reports cannot be interpreted as a successful check", async () => {
  ctx.fetch = async () => json({ choices: [{ message: { content: "{}" } }] });
  await assert.rejects(() =>
    model.runTask("review", { card: { name: "test" } }),
  );
  assert.equal(model.history().at(-1).status, "error");
});
await test("stream truncation is an error even if a partial JSON object can be parsed", async () => {
  ctx.fetch = async () =>
    stream([
      {
        choices: [
          { delta: { content: '{"questions":[]}' }, finish_reason: "length" },
        ],
      },
      "[DONE]",
    ]);
  await assert.rejects(
    () => model.runTask("questions", { brief: "x" }),
    /截断/,
  );
});
await test("a disconnected stream cannot be marked complete", async () => {
  ctx.fetch = async () =>
    stream([{ choices: [{ delta: { content: '{"questions":[]}' } }] }]);
  await assert.rejects(
    () => model.runTask("questions", { brief: "x" }),
    /中断/,
  );
});
await test("cancellation and timeouts leave separate, accurate task statuses", async () => {
  ctx.fetch = async (_url, { signal }) =>
    new Promise((_resolve, reject) => {
      if (signal.aborted) reject(new DOMException("aborted", "AbortError"));
      else
        signal.addEventListener(
          "abort",
          () => reject(new DOMException("aborted", "AbortError")),
          { once: true },
        );
    });
  const controller = new AbortController();
  const pending = model.runTask(
    "questions",
    { brief: "x" },
    { signal: controller.signal },
  );
  controller.abort();
  await assert.rejects(() => pending, /已停止/);
  assert.equal(model.history().at(-1).status, "cancelled");
  await assert.rejects(
    () => model.runTask("questions", { brief: "x" }, { timeoutMs: 5 }),
    /超时/,
  );
  assert.equal(model.history().at(-1).status, "error");
});
await test("oversized context is rejected before sending", async () => {
  ctx.fetch = async () => {
    throw new Error("must not send");
  };
  await assert.rejects(
    () => model.runTask("questions", { brief: "x".repeat(350001) }),
    /分批/,
  );
});
await test("nonstream Chat truncation cannot be accepted as a successful result", async () => {
  model.save({ protocol: "chat" });
  ctx.fetch = async () =>
    json({
      choices: [
        { message: { content: '{"questions":[]}' }, finish_reason: "length" },
      ],
    });
  await assert.rejects(
    () => model.runTask("questions", { brief: "x" }),
    /截断/,
  );
  assert.equal(model.history().at(-1).status, "error");
});
await test("Responses needs an actual completed state, even if a relay sends DONE", async () => {
  model.save({ protocol: "responses" });
  ctx.fetch = async () =>
    stream([
      { type: "response.output_text.delta", delta: '{"questions":[]}' },
      "[DONE]",
    ]);
  await assert.rejects(
    () => model.runTask("questions", { brief: "x" }),
    /中断/,
  );
  ctx.fetch = async () =>
    stream([
      { type: "response.output_text.delta", delta: '{"questions":[]}' },
      {
        type: "response.completed",
        response: { status: "incomplete", output: [] },
      },
    ]);
  await assert.rejects(
    () => model.runTask("questions", { brief: "x" }),
    /未完成/,
  );
});
await test("Chat can retry a specifically unsupported temperature without changing the task", async () => {
  model.save({ protocol: "chat" });
  let calls = 0;
  ctx.fetch = async (_url, options) => {
    calls++;
    const body = JSON.parse(options.body);
    if (calls === 1) {
      assert.equal(body.temperature, 0.7);
      return json({ error: { message: "temperature is not supported" } }, 400);
    }
    assert.ok(!Object.hasOwn(body, "temperature"));
    return json({
      choices: [
        {
          message: { content: '{"character":{"name":"测试角色"}}' },
          finish_reason: "stop",
        },
      ],
    });
  };
  assert.equal(
    (await model.runTask("create:character", { brief: "x" })).character.name,
    "测试角色",
  );
  assert.equal(calls, 2);
  assert.equal(model.history().at(-1).status, "validated");
});
await test('reasoning preferences persist and invalid values return to model defaults', async () => {
  assert.equal(model.load().reasoningEffort, 'auto');
  model.save({ reasoningEffort: 'max' });
  assert.equal(model.load().reasoningEffort, 'max');
  assert.equal(JSON.parse(storage.get('nijan-model')).reasoningEffort, 'max');
  model.save({ reasoningEffort: 'unknown' });
  assert.equal(model.load().reasoningEffort, 'auto');
});
await test('default reasoning sends no extra parameter in either protocol', async () => {
  for (const protocol of ['responses', 'chat']) {
    model.save({ protocol, reasoningEffort: 'auto' });
    ctx.fetch = async (_url, options) => {
      const body = JSON.parse(options.body);
      assert.ok(!Object.hasOwn(body, 'reasoning'));
      assert.ok(!Object.hasOwn(body, 'reasoning_effort'));
      return protocol === 'responses'
        ? json({ status: 'completed', output_text: '{"questions":[]}', output: [] })
        : json({ choices: [{ message: { content: '{"questions":[]}' }, finish_reason: 'stop' }] });
    };
    await model.runTask('questions', { brief: 'x' });
  }
});
await test('explicit reasoning uses each protocol format, including off and highest effort', async () => {
  for (const [protocol, effort] of [['responses', 'max'], ['chat', 'xhigh'], ['responses', 'none'], ['chat', 'minimal']]) {
    model.save({ protocol, reasoningEffort: effort });
    ctx.fetch = async (_url, options) => {
      const body = JSON.parse(options.body);
      if (protocol === 'responses') {
        assert.equal(body.reasoning.effort, effort);
        assert.ok(!Object.hasOwn(body, 'reasoning_effort'));
        return json({ status: 'completed', output_text: '收到', output: [] });
      }
      assert.equal(body.reasoning_effort, effort);
      assert.ok(!Object.hasOwn(body, 'reasoning'));
      return json({ choices: [{ message: { content: '收到' }, finish_reason: 'stop' }] });
    };
    assert.equal(await model.testMessage('测试'), '收到');
    assert.equal(model.history().at(-1).reasoningEffort, effort);
  }
});
await test('endpoint fallback preserves explicit reasoning rather than silently dropping it', async () => {
  model.save({ protocol: 'auto', reasoningEffort: 'high' });
  const bodies = [];
  ctx.fetch = async (url, options) => {
    bodies.push(JSON.parse(options.body));
    return url.endsWith('/responses') ? json({ error: { message: 'Not found' } }, 404)
      : json({ choices: [{ message: { content: '{"questions":[]}' }, finish_reason: 'stop' }] });
  };
  await model.runTask('questions', { brief: 'x' });
  assert.equal(bodies[0].reasoning.effort, 'high');
  assert.equal(bodies[1].reasoning_effort, 'high');
});
await test('an unsupported reasoning setting reports an error without silently retrying defaults', async () => {
  model.save({ protocol: 'auto', reasoningEffort: 'max' });
  let calls = 0;
  ctx.fetch = async () => { calls++; return json({ error: { message: 'reasoning_effort max is not supported for this model test-secret' } }, 400); };
  await assert.rejects(() => model.runTask('questions', { brief: 'x' }), (error) => /推理强度/.test(error.message) && !error.message.includes('test-secret'));
  assert.equal(calls, 1);
  assert.equal(model.history().at(-1).status, 'error');
  model.save({ reasoningEffort: 'auto' });
});
// Drive virtual idle intervals while exercising real Web Response/ReadableStream readers.
async function withClock(run) {
  let now = 0, id = 0;
  const timers = new Map();
  ctx.setTimeout = (fn,delay) => { const key = ++id; timers.set(key,{at:now+delay,fn}); return key; };
  ctx.clearTimeout = key => timers.delete(key);
  ctx.Date = class extends Date { static now() { return 1780000000000+now; } };
  const settle = () => new Promise(resolve=>setImmediate(resolve));
  async function advance(ms) {
    await settle();
    const end = now+ms;
    for (;;) {
      const next = [...timers].sort((a,b)=>a[1].at-b[1].at)[0];
      if (!next || next[1].at>end) break;
      now=next[1].at;timers.delete(next[0]);next[1].fn();
      await settle();
    }
    now=end;await settle();
  }
  try { await run({advance,settle,pendingTimers:()=>timers.size}); }
  finally {ctx.setTimeout=setTimeout;ctx.clearTimeout=clearTimeout;ctx.Date=Date;}
}
function heldResponse(type = 'text/event-stream', status = 200, onCancel) {
  let writer, cancelled = false;
  const reader = new ReadableStream({start(controller) { writer = controller; },cancel() { cancelled=true;onCancel?.(); }});
  return {
    response:new Response(reader,{headers:{'content-type':type},status}),
    send:text=>writer.enqueue(new TextEncoder().encode(text)),
    close:()=>writer.close(),
    get cancelled() {return cancelled;},
  };
}
const chatData=(delta,finish=null) => 'data: '+JSON.stringify({choices:[{delta,finish_reason:finish}]})+'\n\n';
const last=()=>model.history().at(-1);
await test('model discovery rejects non-HTTP endpoints before requesting a model list',async()=>{
  const original=model.load();let calls=0;
  ctx.fetch=async()=>{calls++;return json({data:[{id:'fixture'}]});};
  try {
    for(const baseUrl of ['file:///fixtures/model','ftp://example.invalid','example.invalid/v1']){
      model.save({baseUrl});
      await assert.rejects(model.listModels(),/https?:\/\//i);
    }
    assert.equal(calls,0);
    model.save({baseUrl:'HTTPS://example.invalid/v1/models'});
    assert.deepEqual(Array.from(await model.listModels()),['fixture']);
    assert.equal(calls,1);
  } finally {model.save(original);}
});
await test('Chat ignores empty SSE frames and records trailing usage through DONE or EOF',async()=>{
  const original=model.load();model.save({protocol:'chat'});
  try{
    for(const done of [true,false]){
      const wire=heldResponse(),usage={prompt_tokens:12,completion_tokens:3,total_tokens:15};
      ctx.fetch=async()=>wire.response;
      const pending=model.testMessage('Usage fixture');
      wire.send('data:\n\ndata:  \t \r\n\r\n'+chatData({content:'Received.'},'stop'));
      await new Promise(resolve=>setImmediate(resolve));
      assert.equal(wire.cancelled,false,'the finish reason leaves the reader available for accounting');
      wire.send('data: '+JSON.stringify({choices:[],usage})+'\n\n');
      if(done)wire.send('data: [DONE]\n\n');else wire.close();
      assert.equal(await pending,'Received.');
      assert.deepEqual(last().usage,usage);
      assert.equal(wire.cancelled,done);
    }
  }finally{model.save(original);}
});
await test('a malformed SSE data frame reports the translated JSON error and keeps prior text',async()=>{
  const original=model.load(),i18n=ctx.TAI18n;
  ctx.TAI18n={t:key=>key==='接口未返回完整的 JSON 响应。'?'Invalid or incomplete JSON.':key};
  try{
    model.save({protocol:'chat'});
    ctx.fetch=async()=>stream([{choices:[{delta:{content:'Partial text'}}]},'{unfinished']);
    await assert.rejects(model.testMessage('Malformed fixture'),{message:'Invalid or incomplete JSON.'});
    assert.equal(last().output,'Partial text');assert.equal(last().status,'error');
  }finally{ctx.TAI18n=i18n;model.save(original);}
});
await test('a split usage trailer keeps its reader while data is still arriving',async()=>{
  const original=model.load();model.save({protocol:'chat'});
  try{
    await withClock(async({advance,settle})=>{
      const wire=heldResponse();ctx.fetch=async()=>wire.response;
      const pending=model.testMessage('Split usage fixture');
      await settle();
      wire.send(chatData({content:'Received.'},'stop'));
      await advance(1500);wire.send('data: {"choices":[],"usage":');
      await advance(1500);wire.send('{"total_tokens":15}}\n\ndata: [DONE]\n\n');
      assert.equal(await pending,'Received.');assert.equal(last().usage.total_tokens,15);
    });
  }finally{model.save(original);}
});
await test('M05 only the Chat accounting deadline can discard an unfinished usage frame after stop',async()=>{
  const original=model.load();model.save({protocol:'chat'});
  const stopped=chatData({content:'Complete answer.'},'stop'), partial='data: {"choices":[],"usage":';
  try {
    await withClock(async({advance,settle})=>{
      for(const [tail,code] of [[partial,null],[partial+'{"total_tokens":',null],
        ['event: usage\ndata: {',null],['event: usage\ndata: {"error":','protocol-error'],
        ['event: usage\ndata: {"choices":[{"delta":','protocol-error'],
        ['data: {"choices":[{"delta":{"content":','protocol-error'],
        ['event: error\ndata: {"usage":','protocol-error'],
        ['event: error\ndata: {"type":"usage","choices":[]}\n\n','request-failed'],
        ['data: {"choices":[],"usage":{"error":{"message":"failed"}}}','request-failed'],
        ['data: {"choices":[],"usage":{},"error":','protocol-error'],
        ['data: {"error":{"message":"failed"}}','request-failed'],
        ['event: error\ndata: {"message":"failed"}\n\n','request-failed'],
        [chatData({},'length'),'incomplete-output']]) {
        const wire=heldResponse();ctx.fetch=async()=>wire.response;
        const job=model.testMessage('Slow usage');
        const checked=code ? assert.rejects(job,{code}) : job;
        await settle();
        wire.send(stopped+tail);await advance(2350);
        if(code) { await checked; assert.equal(last().status,'error'); }
        else {
          assert.equal(await checked,'Complete answer.');
          assert.equal(last().status,'received_raw');assert.equal(last().usage,undefined);
        }
        assert.ok(wire.cancelled);
      }
      const wire=heldResponse();ctx.fetch=async()=>wire.response;
      const job=model.testMessage('Natural EOF');
      wire.send(stopped+partial);wire.close();
      await assert.rejects(job,{code:'protocol-error'});
      const unfinished=heldResponse();ctx.fetch=async()=>unfinished.response;
      const rejected=assert.rejects(model.testMessage('No stop'),{code:'idle-timeout'});
      unfinished.send(chatData({content:'Incomplete'})+partial);
      await advance(2350);assert.equal(last().status,'running');
      await advance(last().idleMs);await rejected;
    });
  } finally { model.save(original); }
});
await test('Chat SSE and NDJSON trailer clocks ignore heartbeats and cap payload progress at five seconds',async()=>{
  const original=model.load();model.save({protocol:'chat'});
  try {
    await withClock(async({advance,settle,pendingTimers})=>{
      for(const ndjson of [false,true]){
        const frame=value=>ndjson?JSON.stringify(value)+'\n':'data: '+JSON.stringify(value)+'\n\n';
        const prefix=ndjson?'':'data: ';
        const usage=frame({choices:[],usage:{completion_tokens:7}});
        for(const end of ['stop','refusal','length']){
          const stopped=frame({choices:[end==='refusal'?{delta:{refusal:'Refused'}}:
            {delta:{content:'Original'},finish_reason:end}]});
          const extra=end==='stop'?'':frame({choices:[{delta:{content:'Must not be appended'}}]});
          const heartbeats=ndjson?['\r\n',' \t\n']:[': keep-alive\n\n','\n',' \t\r\n','data:\n\n','data:  \t \n\n',
            'event: ping\n\n','id: 9\nretry: 1500\n\n'];
          for(const mode of [...heartbeats,'drip','abort']){
            const wire=heldResponse(ndjson?'application/x-ndjson':'text/event-stream');
            const user=new AbortController();let calls=0;
            ctx.fetch=async()=>{calls++;return wire.response;};
            const job=model.testMessage('Trailer',{signal:user.signal});
            const code=mode==='abort'?'cancelled':end==='refusal'?'safety-blocked':end==='length'?'incomplete-output':'';
            const result=code?assert.rejects(job,{code}):job;
            await settle();
            wire.send(stopped+extra+usage);
            if(mode==='drip'){
              for(const part of [prefix+'{"choices":[],"usage":','{"total_tokens":','1']){
                await advance(1500);wire.send(part);
              }
              await advance(499);
            }else{
              await advance(1000);
              const bytes=last().bytesReceived;
              wire.send(mode==='abort'?prefix+'{"usage":':mode);
              await settle();
              assert.ok(last().bytesReceived>bytes);
              assert.equal(last().lastActivityAt,ctx.Date.now());
              await advance(999);
            }
            assert.equal(wire.cancelled,false,end+' '+mode);
            if(mode==='abort')user.abort();else await advance(1);
            assert.equal(wire.cancelled,true,end+' '+mode);
            if(code)await result;else assert.equal(await result,'Original');
            assert.equal(last().status,mode==='abort'?'cancelled':code?'error':'received_raw');
            assert.equal(last().output,end==='refusal'?'':'Original');
            if(end!=='refusal')assert.equal(last().usage.completion_tokens,7);
            assert.equal(calls,1);assert.equal(pendingTimers(),0);
          }
        }
      }
    });
  } finally {model.save(original);}
});
await test('only newly arrived payload bytes renew split trailers and natural EOF still validates JSON',async()=>{
  const original=model.load();model.save({protocol:'chat'});
  try {
    await withClock(async({advance,settle,pendingTimers})=>{
      for(const ndjson of [false,true]){
        const prefix=ndjson?'':'data: ',stopped=ndjson?chatData({content:'OK'},'stop').slice(6):chatData({content:'OK'},'stop');
        for(const mode of ['complete','malformed','whitespace','partial']){
          const wire=heldResponse(ndjson?'application/x-ndjson':'text/event-stream');
          ctx.fetch=async()=>wire.response;
          const job=model.testMessage('Trailer EOF');
          const checked=mode==='malformed'?assert.rejects(job,{code:'protocol-error'}):job;
          await settle();wire.send(stopped);
          await advance(1500);wire.send(prefix+'{"choices":[],"usage":');
          await advance(1500);assert.equal(wire.cancelled,false);
          if(mode==='complete')wire.send('{"total_tokens":9}}');
          if(mode==='partial')wire.send('{"total_tokens":');
          if(mode==='whitespace')wire.send('   ');
          if(mode==='complete' || mode==='malformed')wire.close();
          else{
            await advance(mode==='partial'?1999:499);
            assert.equal(wire.cancelled,false);
            await advance(1);assert.equal(wire.cancelled,true);
          }
          if(mode==='malformed')await checked;else assert.equal(await checked,'OK');
          assert.equal(last().usage?.total_tokens,mode==='complete'?9:undefined);
          assert.equal(pendingTimers(),0);
        }
      }
      // A split data: prefix is not a payload. The JSON fragment after it is.
      for(const progress of [false,true]){
        const wire=heldResponse();ctx.fetch=async()=>wire.response;
        const job=model.testMessage('SSE split');
        await settle();wire.send(chatData({content:'OK'},'stop')+'da');
        await advance(1500);wire.send(progress?'ta: {"usage":':'ta:   ');
        await advance(500);assert.equal(wire.cancelled,!progress);
        if(progress){await advance(1000);wire.send('{"total_tokens":6}}\r\n\r\n');wire.close();}
        assert.equal(await job,'OK');assert.equal(last().usage?.total_tokens,progress?6:undefined);
      }
    });
  } finally {model.save(original);}
});
await test('user cancellation wins even when it arrives during trailer expiry',async()=>{
  const original=model.load();model.save({protocol:'chat'});
  try{
    await withClock(async({advance,pendingTimers})=>{
      for(const terminal of [chatData({content:'OK'},'stop'),chatData({refusal:'No'}),chatData({content:'Cut'},'length')]){
        const user=new AbortController();let stops=0;
        const wire=heldResponse('text/event-stream',200,()=>{stops++;user.abort();});
        ctx.fetch=async()=>wire.response;
        const checked=assert.rejects(model.testMessage('Cancel',{signal:user.signal}),{name:'AbortError',code:'cancelled'});
        wire.send(terminal);
        await advance(2000);await checked;
        assert.equal(last().status,'cancelled');assert.equal(stops,1);assert.equal(pendingTimers(),0);
      }
    });
  }finally{model.save(original);}
});
await test('a protocol fallback clears the old trailer and a short request budget caps both timers',async()=>{
  await withClock(async({advance,settle,pendingTimers})=>{
    const wire=heldResponse(),providers=ctx.TAModelProviders;
    let stale=0,calls=0;
    const host=vm.createContext({...ctx,localStorage:{getItem:key=>key==='nijan-model'?
      JSON.stringify({...model.load(),protocol:'auto'}):null},TAModelProviders:{...providers,
      request:async()=>++calls===1?json({error:{message:'Not found'}},404):wire.response,
      async errorDetail(response,activity,config){
        const detail=await providers.errorDetail(response,activity,config);
        // Simulate an adapter that armed an optional read before falling back.
        activity.waitForTrailer(()=>stale++);
        return detail;
      },
    }});
    host.globalThis=host;
    vm.runInContext(fs.readFileSync(new URL('../js/model.js',import.meta.url),'utf8'),host);
    const pending=host.NIJANModel.complete([{role:'user',content:'Retry'}],{timeoutMs:800});
    await settle();assert.equal(calls,2);
    await advance(600);wire.send(chatData({content:'OK'},'stop'));
    await advance(600);wire.send('data: {"usage":');
    await advance(199);assert.equal(wire.cancelled,false);
    await advance(1);assert.equal(wire.cancelled,true);
    assert.equal((await pending).text,'OK');
    assert.equal(stale,0);assert.equal(pendingTimers(),0);
  });
});
await test('long reasoning exceeds the old three-minute deadline and completes at the protocol boundary',async()=>{
  model.save({protocol:'responses'});
  await withClock(async({advance,settle})=>{
    const wire=heldResponse();let calls=0,phases=[];
    ctx.CustomEvent=class {constructor(name,init){this.type=name;this.detail=init.detail;}};
    ctx.dispatchEvent=event=>{phases.push(event.detail.phase);};
    ctx.fetch=async()=>{calls++;return wire.response;};
    try {
      const result=model.runTask('questions',{brief:'Draft'},{timeoutMs:90000});
      await settle();assert.equal(last().phase,'waiting');assert.equal(last().httpStatus,200);
      for(let n=0;n<3;n++){
        await advance(65000);
        wire.send('event: response.reasoning_summary_text.delta\r\ndata: {"delta":"想"}\r\n\r\n');
      }
      await advance(65000);
      assert.equal(last().phase,'reasoning');
      wire.send('data: '+JSON.stringify({type:'response.output_text.delta',delta:'{"questions":["Map?"]}'})+'\r\r');
      await settle();assert.equal(last().phase,'writing');
      wire.send('data: {"type":"response.completed","response":{"status":"completed","output":[]}}\r\r');
      assert.deepEqual(Array.from((await result).questions),['Map?']);
      assert.ok(wire.cancelled);assert.equal(calls,1);assert.ok(last().bytesReceived>0);
      assert.equal(last().reasoning,'想想想');assert.ok(phases.includes('reasoning'));
    } finally {delete ctx.CustomEvent;delete ctx.dispatchEvent;}
  });
});
await test('a silent first body packet times out distinctly even after successful headers',async()=>{
  model.save({protocol:'auto'});
  await withClock(async({advance,settle})=>{
    const wire=heldResponse();let calls=0;
    ctx.fetch=async()=>{calls++;return wire.response;};
    const rejected=assert.rejects(model.runTask('ideas',{brief:'x'},{timeoutMs:5000}),e=>e.name==='TimeoutError' && e.code==='first-byte-timeout' && /首个/.test(e.message));
    await settle();assert.equal(last().httpStatus,200);
    await advance(5001);await rejected;
    assert.equal(last().status,'error');assert.equal(last().bytesReceived,0);assert.equal(calls,1);assert.ok(wire.cancelled);
  });
});
await test('silent gaps after body data preserve the preview and differ from cancellation',async()=>{
  model.save({protocol:'chat'});
  await withClock(async({advance,settle})=>{
    for(const cancelManually of [false,true]){
      const source=heldResponse();const user=new AbortController();
      ctx.fetch=async()=>source.response;
      const rejected=assert.rejects(model.runTask('questions',{brief:'x'},{signal:user.signal,timeoutMs:6000}),e=>e.code===(cancelManually?'cancelled':'idle-timeout'));
      await settle();source.send(chatData({reasoning_content:'Part of a thought'}));source.send(chatData({content:'{"questions":'}));
      await settle();await advance(5500);
      source.send(': heartbeat\n\n');await settle();await advance(5500);assert.equal(last().status,'running');
      if(cancelManually) user.abort();else await advance(600);
      await rejected;
      assert.equal(last().output,'{"questions":');assert.equal(last().reasoning,'Part of a thought');
      assert.equal(last().status,cancelManually?'cancelled':'error');assert.ok(source.cancelled);
    }
  });
});
await test('chunked nonstream JSON also renews the idle window and parses only complete data',async()=>{
  await withClock(async({advance,settle})=>{
    const source=heldResponse('application/json');ctx.fetch=async()=>source.response;
    const pending=model.runTask('ideas',{brief:'x'},{timeoutMs:3000});
    await settle();source.send('{"choices":[');await advance(2300);
    source.send('{"message":{"content":"{\\"ideas\\":[\\"Atlas\\"]}"},');await advance(2300);
    source.send('"finish_reason":"stop"}]}');source.close();
    assert.deepEqual(Array.from((await pending).ideas),['Atlas']);
    const broken=heldResponse('application/json');ctx.fetch=async()=>broken.response;
    const rejected=assert.rejects(model.runTask('ideas',{brief:'x'}),/JSON/);
    await settle();broken.send('{"choices":[');broken.close();await rejected;
  });
});
await test('terminal Chat events resolve without EOF and explicit truncation still fails',async()=>{
  for(const mode of ['finish','done','truncated']){
    const stream=heldResponse();
    ctx.fetch=async()=>stream.response;
    const pending=model.runTask('questions',{brief:'x'});
    const checked=mode==='truncated'?assert.rejects(pending,/截断/):pending;
    stream.send(chatData({content:'{"questions":[]}'},mode==='truncated'?'length':mode==='finish'?'stop':null));
    if(mode==='done')stream.send('data: [DONE]\n\n');
    await checked;assert.ok(stream.cancelled || mode==='truncated');
  }
});
await test('provider errors and invalid models do not repeat generation or disclose the key',async()=>{
  model.save({protocol:'auto'});
  for(const [status,detail] of [[404,'unknown model'],[429,'quota exceeded'],[503,'upstream offline']]){
    let count=0;
    ctx.fetch=async()=>{count++;return json({error:{message:detail+' test-secret',code:'invalid'}},status);};
    await assert.rejects(model.runTask('questions',{brief:'x'}),e=>e.message.includes(detail) && e.message.includes(String(status)) && !e.message.includes('test-secret'));
    assert.equal(count,1);
  }
  const abort=new AbortController();abort.abort();
  let count=0;ctx.fetch=async()=>{count++;throw Error('should not be called');};
  await assert.rejects(model.runTask('questions',{brief:'x'},{signal:abort.signal}),e=>e.code==='cancelled');assert.equal(count,0);
});
await test('idle minutes are profile specific with defaults for existing or malformed settings',()=>{
  model.selectProfile('default');
  assert.equal(model.load().idleMinutes,5);
  model.save({idleMinutes:12});model.newProfile('Long writing');
  assert.equal(model.load().idleMinutes,5);
  model.save({idleMinutes:20});model.selectProfile('default');assert.equal(model.load().idleMinutes,12);
  for(const invalid of [0,-1,61,NaN,'']) assert.equal(model.save({idleMinutes:invalid}).idleMinutes,5);
});
await test('a provider returning only reasoning keeps the diagnostic output out of the draft',async()=>{
  model.save({protocol:'chat'});
  ctx.fetch=async()=>json({choices:[{message:{content:[{type:'thinking',thinking:'thinking only'}]},finish_reason:'stop'}]});
  await assert.rejects(model.runTask('ideas',{brief:'x'}),/只返回了推理/);
  assert.equal(last().output,'');assert.equal(last().reasoning,'thinking only');assert.equal(last().status,'error');
});

await test('real fetch releases persistent SSE connections, distinguishes silent peers, and preserves gateway errors',async()=>{
  const server=http.createServer();
  const queue=[],seen=new Map();
  server.on('request',(req,res)=>{
    const item=queue.shift();
    if (!item) {res.writeHead(500);res.end();return;}
    seen.set(item.name,(seen.get(item.name)||0)+1);
    req.resume();
    res.writeHead(item.name==='gateway'?504:200,{'Content-Type':item.name==='gateway'?'application/json':'text/event-stream'});
    res.flushHeaders();
    if (item.name==='complete') res.write(chatData({content:'{"questions":["Ready?"]}'},'stop'));
    if (item.name==='stall'||item.name==='cancel') res.write(chatData({reasoning_content:'Fixture thought'}));
    if (item.name==='gateway') res.end('{"error":{"message":"upstream timeout"}}');
    item.started();
  });
  const original=model.load();
  server.listen(0,'127.0.0.1'); await once(server,'listening');
  try {
    model.save({baseUrl:'http://127.0.0.1:'+server.address().port+'/v1',model:'fixture',key:'local-test-only',protocol:'chat'});
    ctx.fetch=globalThis.fetch;
    for (const name of ['complete','silent','stall','cancel','gateway']) {
      let started;
      const called=new Promise(resolve=>{started=resolve;});
      queue.push({name,started});
      const user=new AbortController(), pending=model.runTask('questions',{brief:'Local test'},{signal:user.signal,timeoutMs:800});
      const expected={silent:'first-byte-timeout',stall:'idle-timeout',cancel:'cancelled',gateway:'request-failed'};
      const checked=name==='complete'?pending:assert.rejects(pending,e=>e.code===expected[name] && (name!=='gateway'||/504.*upstream timeout/.test(e.message)));
      await called;
      if (name==='cancel') user.abort();
      const value=await checked;
      if (name==='complete') assert.equal(value.questions[0],'Ready?');
      if (name==='stall') assert.equal(last().reasoning,'Fixture thought');
    }
    assert.deepEqual([...seen.values()],[1,1,1,1,1]);
  } finally {
    model.save(original);
    const closed=once(server,'close');
    server.close(); server.closeAllConnections(); await closed;
  }
});
await test('paired review, edits, organization, logic checks and utilities accept a single complete wrapped JSON result',async()=>{
  model.save({protocol:'chat'});
  const card={id:0,name:'Pilot',description:'Noon ferry'};
  const book={id:7,name:'Harbor',entries:Array.from({length:23},(_,id)=>({id,content:'Pier '+id}))};
  const pair={...ctx.TAPairReview.manuscripts(card,book,null),intent:'advice',instruction:'Check the schedule'};
  const cases=[
    ['pair-review',pair,{summary:'A clear crossing',suggestions:[]}],
    ['edit',{instruction:'Check the name',targets:[{target:'character',id:0,fields:['name'],value:card}]},{changes:[]}],
    ['review',{card},{items:[]}],
    ['organize:character',{card,fields:['description','scenario']},{moves:[]}],
    ['ideas',{brief:'A harbor story'},{ideas:['A ferry at dusk']}],
    ['questions',{brief:'A harbor story'},{questions:['Which pier?']}],
    ['discuss',{instruction:'Discuss the crossing'},{reply:'Use the evening ferry.'}],
    ['utility',{}, {answer:'Usable'}],
  ];
  let calls=0;
  for(const [task,input,answer] of cases){
    const fence=String.fromCharCode(96).repeat(3);
    const content='Here is the result.\n'+fence+'JSON\n'+JSON.stringify(answer)+'\n'+fence+'\nEnd of report.';
    ctx.fetch=async()=>{calls++;return json({choices:[{message:{content},finish_reason:'stop'}]});};
    const result=task==='utility'?await model.askJson('Read this',input):await model.runTask(task,input);
    assert.deepEqual(JSON.parse(JSON.stringify(result)),answer);
    assert.equal(last().status,'validated');
  }
  assert.equal(calls,cases.length);
  assert.equal(model.parseJson('Review follows:\n{"summary":"Braces { and } are part of the title."}').summary,'Braces { and } are part of the title.');
  const fence=String.fromCharCode(96).repeat(3),block=fence+'json\n{}\n'+fence;
  for(const value of [block+'\n'+block,'{}\n'+block,'{"x":true} {"x":false}',block+'\n{"x":',fence+'json\n{}','<think>'+block+'</think>','Only ordinary prose.']){
    assert.throws(()=>model.parseJson(value),/JSON/);
  }
});
await test('final-only Chat and Responses messages survive without duplicating deltas or accepting uncompleted snapshots',async()=>{
  const answer='{"questions":["Which pier?"]}';
  for(const protocol of ['chat','responses']){
    model.save({protocol});
    for(const snapshotOnly of [true,false]){
      const events=protocol==='chat'?[
        ...(snapshotOnly?[]:[{choices:[{delta:{content:answer,reasoning_content:'Thinking'}}]}]),
        {choices:[{message:{role:'assistant',content:answer,reasoning_content:'Thinking'},finish_reason:'stop'}]},
      ]:[
        ...(snapshotOnly?[]:[{type:'response.output_text.delta',output_index:1,content_index:0,delta:answer.slice(0,13)}]),
        {type:'response.output_text.done',output_index:1,content_index:0,text:answer.slice(0,13)},
        {type:'response.output_item.done',output_index:1,item:{type:'message',role:'assistant',content:[
          {type:'output_text',text:answer.slice(0,13)},{type:'output_text',text:answer.slice(13)}]}},
        {type:'response.completed',response:{status:'completed',output:[]}},
      ];
      ctx.fetch=async()=>stream(events);
      assert.equal((await model.runTask('questions',{brief:'Harbor'})).questions[0],'Which pier?');
      assert.equal(last().output,answer);
    }
  }
  const done={type:'response.output_text.done',output_index:0,content_index:0,text:answer};
  ctx.fetch=async()=>stream([done,{type:'response.completed',response:{status:'completed',output:[]}}]);
  assert.equal((await model.runTask('questions',{brief:'Harbor'})).questions.length,1);
  ctx.fetch=async()=>stream([done,'[DONE]']);
  await assert.rejects(model.runTask('questions',{brief:'Harbor'}),/中断/);
  ctx.fetch=async()=>stream([done,{type:'response.refusal.done',refusal:'Cannot complete this request'}]);
  await assert.rejects(model.runTask('questions',{brief:'Harbor'}),/Cannot complete/);
});
await test('inline reasoning from compatible providers stays out of plain replies and structured results',async()=>{
  model.save({protocol:'chat'});
  for(const [content,visible] of [['<think>Read the chart</think>\nThe pier is clear.','The pier is clear.'],
    ['<think>First</think><analysis>Second</analysis>{"questions":["Where?"]}','{"questions":["Where?"]}']]){
    ctx.fetch=async()=>json({choices:[{message:{content},finish_reason:'stop'}]});
    assert.equal(await model.testMessage('Inspect the chart'),visible);
    assert.equal(last().status,'received_raw');
    assert.ok(last().reasoning.length);
  }
  ctx.fetch=async()=>json({choices:[{message:{content:'<think>{"character":{"name":"Imagined"}}'},finish_reason:'stop'}]});
  await assert.rejects(model.runTask('create:character',{brief:'A pilot'}),/只返回了推理/);
  assert.equal(last().output,'');
});
await test('truncated output remains diagnostic and a failed utility records its actual outcome',async()=>{
  model.save({protocol:'chat'});
  const text='{"character":{"name":"Pilot"}}';
  for(const wire of [()=>stream([{choices:[{delta:{content:text},finish_reason:'length'}]}]),
    ()=>json({choices:[{message:{content:text},finish_reason:'length'}]})]){
    ctx.fetch=async()=>wire();
    await assert.rejects(model.runTask('create:character',{brief:'The pier'}),/截断/);
    assert.equal(last().output,text);
    assert.equal(last().errorCode,'incomplete-output');
    assert.equal(last().result,undefined);
  }
  for(const [content,status] of [['Plain text','error'],['{"unsure":true,"question":"Which pier?"}','needs_input']]){
    ctx.fetch=async()=>json({choices:[{message:{content},finish_reason:'stop'}]});
    await assert.rejects(model.askJson('Read a chart',{}));
    assert.equal(last().status,status);
    assert.ok(last().error);
  }
});
await test('an unreadable card reply is recorded once and supplies no draft to the batch',async()=>{
  model.save({protocol:'chat'});
  let calls=0;
  ctx.fetch=async()=>{calls++;return json({choices:[{message:{content:'Just a normal sentence.'},finish_reason:'stop'}]});};
  const report=await model.runTask('create:character',{brief:'Write a harbor pilot and book'},
    {workKinds:['character','world'],collectWorks:true});
  assert.equal(report.code,'invalid-output');
  assert.deepEqual(Object.keys(report.results),[]);
  assert.equal(calls,1);
  assert.equal(last().status,'error');
});
const geminiBase = 'https://generativelanguage.googleapis.com/v1beta';
const geminiConfig = {protocol:'gemini',baseUrl:geminiBase,model:'models/gemini-writer',key:'fixture-gemini-key',reasoningEffort:'auto',temperature:0.4};
const geminiReply = (text,finishReason='STOP') => ({candidates:[{content:{parts:[{text}]},finishReason}]});
const geminiEvent = value => 'data: ' + JSON.stringify(value) + '\n\n';

await test('Gemini discovery uses header authentication, follows encoded page tokens and caches official input limits', async () => {
  const token = 'next /+=&';
  for (const suffix of ['', '/', '/models/', '/openai', '/openai/chat/completions/', '/responses', '/models?key=fixture-gemini-key#models']) {
    model.save({...geminiConfig,baseUrl:geminiBase+suffix});
    let calls = 0;
    ctx.fetch = async (url,init) => {
      const parsed = new URL(url);
      assert.equal(init.method || 'GET','GET');
      assert.equal(parsed.origin+parsed.pathname,geminiBase+'/models');
      assert.equal(url.includes(geminiConfig.key),false);
      assert.deepEqual([...parsed.searchParams],calls ? [['pageToken',token]] : []);
      assert.deepEqual(Object.entries(init.headers),[['x-goog-api-key',geminiConfig.key]]);
      assert.equal(init.redirect,'error');
      calls++;
      return calls === 1 ? json({models:[
        {name:'models/gemini-writer',id:'provider-alias',inputTokenLimit:1048576,context_window:4096,outputTokenLimit:8192,supportedGenerationMethods:['generateContent']},
        {name:'models/embed',supportedGenerationMethods:['embedContent']},
      ],nextPageToken:token}) : json({models:[{name:'models/other'},{name:'models/gemini-writer'}]});
    };
    assert.deepEqual(Array.from(await model.listModels()),['gemini-writer','other']);
    assert.equal(calls,2);
    assert.deepEqual(Array.from(model.rememberedModels()),['gemini-writer','other']);
    assert.equal(model.capabilities().context,1048576);
    model.save({model:'gemini-writer'});
    assert.equal(model.capabilities().context,1048576);
  }
});

await test('Gemini discovery stops at five pages or a repeated token and never publishes a partial or stale catalog',async()=>{
  model.save(geminiConfig);
  for (const repeat of [false,true]) {
    let pages=0;
    ctx.fetch=async()=>json({models:[{name:'models/m'+(++pages)}],nextPageToken:repeat?'same':String(pages)});
    const names=await model.listModels();
    assert.equal(pages,repeat?2:5);
    assert.equal(names.length,pages);
  }
  ctx.fetch=async url=>url.includes('pageToken') ? json({},403) : json({models:[{name:'models/unconfirmed'}],nextPageToken:'two'});
  await assert.rejects(model.listModels(),/403/);
  assert.deepEqual(Array.from(model.rememberedModels()),['m1','m2']);
  ctx.fetch=async()=>{model.save({protocol:'chat'});return json({models:[{name:'models/stale'}]});};
  await assert.rejects(model.listModels(),/配置已变化/);
  assert.deepEqual(Array.from(model.rememberedModels()),[]);
});

await test('native Gemini assembles system instructions and conversation turns, streams summaries, and keeps trailing usage after STOP', async () => {
  model.save({...geminiConfig,baseUrl:geminiBase+'/openai/',model:'models/gemini writer'});
  await withClock(async ({settle,advance}) => {
    const wire=heldResponse();
    ctx.fetch=async (url,init)=>{
      assert.equal(url,geminiBase+'/models/gemini%20writer:streamGenerateContent?alt=sse');
      assert.equal(init.method,'POST');
      assert.equal(init.headers['x-goog-api-key'],geminiConfig.key);
      assert.ok(!('Authorization' in init.headers));
      assert.equal(init.redirect,'error');
      assert.deepEqual(JSON.parse(init.body),{
        systemInstruction:{parts:[{text:'Style\n\nSetting'}]},
        contents:[{role:'user',parts:[{text:'One'},{text:'Two'}]},
          {role:'model',parts:[{text:'Three'},{text:'Four'}]}, {role:'user',parts:[{text:'Five'}]}],
        generationConfig:{thinkingConfig:{includeThoughts:true},temperature:0.4},
      });
      return wire.response;
    };
    const pending=model.complete([
      {role:'system',content:'Style'},{role:'user',content:'One'},{role:'system',content:'Setting'},
      {role:'user',content:'Two'},{role:'assistant',content:'Three'},{role:'assistant',content:'Four'},{role:'user',content:'Five'},
    ],{creative:true});
    await settle();
    wire.send(geminiEvent({candidates:[{content:{parts:[{thought:true,text:'摘要'},{thoughtSignature:'opaque'}]}}]}));
    await settle();
    assert.equal(last().phase,'reasoning');assert.equal(last().reasoning,'摘要');assert.equal(last().output,'');
    wire.send(geminiEvent({candidates:[{content:{parts:[{thought:true,text:'。'},{text:'正'},{text:'文'}]},finishReason:'STOP'}],
      usageMetadata:{promptTokenCount:9}}));
    await advance(900);
    assert.equal(last().phase,'writing');
    wire.send(geminiEvent({usageMetadata:{candidatesTokenCount:2,totalTokenCount:15,thoughtsTokenCount:4}}));
    wire.close();
    assert.equal((await pending).text,'正文');
    assert.equal(last().reasoning,'摘要。');assert.equal(last().protocol,'gemini');
    assert.deepEqual({...last().usage},{promptTokenCount:9,candidatesTokenCount:2,totalTokenCount:15,thoughtsTokenCount:4});
  });
});

await test('Gemini auto removes only explicitly rejected thinking or temperature settings once in either order',async()=>{
  model.save({...geminiConfig,model:'gemini-writer'});
  for(const order of [['thinkingConfig','temperature'],['temperature','thinkingConfig']]){
    const attempts=[];
    ctx.fetch=async(url,init)=>{
      assert.equal(url,geminiBase+'/models/gemini-writer:streamGenerateContent?alt=sse');
      const body=JSON.parse(init.body);
      attempts.push(body.generationConfig);
      if(attempts.length<=2){
        const feature=order[attempts.length-1];
        if (feature==='temperature') return json({error:{message:'Temperature is not supported'}},400);
        return json({error:{message:'Invalid argument',details:[{fieldViolations:[{
          field:'generation_config.thinking_config',description:'Unknown name "includeThoughts"',
        }]}]}},400);
      }
      return json({candidates:[{content:{parts:[{thought:true,text:'A public summary'},{text:'A reply'}]},finishReason:'STOP'}],usageMetadata:{totalTokenCount:6}});
    };
    const result=await model.complete([{role:'user',content:'Write'}],{creative:true});
    assert.equal(result.text,'A reply');assert.equal(result.record.reasoning,'A public summary');assert.equal(result.record.usage.totalTokenCount,6);
    assert.deepEqual(attempts[0],{thinkingConfig:{includeThoughts:true},temperature:0.4});
    assert.deepEqual(Object.keys(attempts[1]),[order[1]]);assert.deepEqual(attempts.slice(2),[{}]);
  }
  let calls=0;
  ctx.fetch=async()=>{calls++;return json({error:{message:'thinkingConfig is not supported'}},400);};
  await assert.rejects(model.testMessage('Hello'),/400/);assert.equal(calls,2);
  calls=0;
  ctx.fetch=async()=>{calls++;return json({error:{message:'Invalid model '+geminiConfig.key}},400);};
  await assert.rejects(model.testMessage('Hello'),error=>error.message.includes('[redacted]') && !error.message.includes(geminiConfig.key));
  assert.equal(calls,1);assert.ok(!last().error.includes(geminiConfig.key));
});

await test('Gemini sends explicit thinking levels and budgets and reports unsupported choices without changing them',async()=>{
  for (const effort of ['none','minimal','low','medium','high','xhigh']) {
    model.save({...geminiConfig,reasoningEffort:effort});
    ctx.fetch=async (_url,init)=>{
      const config=JSON.parse(init.body).generationConfig;
      const expected = effort==='none' ? {thinkingBudget:0} : {includeThoughts:true,thinkingLevel:effort.toUpperCase()};
      assert.deepEqual(config,{thinkingConfig:expected});
      return json(geminiReply('OK'));
    };
    assert.equal(await model.testMessage('Test'),'OK');
  }
  for(const [effort,field] of [['none','thinkingBudget'],['high','thinkingLevel'],['low','reasoning']]){
    model.save({reasoningEffort:effort});
    let calls=0;
    ctx.fetch=async()=>{calls++;return json({error:{message:field+' not supported'}},400);};
    await assert.rejects(model.testMessage('Test'),/不支持所选推理强度/);
    assert.equal(calls,1);assert.equal(last().status,'error');assert.equal(model.load().reasoningEffort,effort);
  }
  model.save({reasoningEffort:'max'});
  ctx.fetch=()=>assert.fail('Unsupported Gemini max must not be sent');
  await assert.rejects(model.testMessage('Test'),/不支持所选推理强度/);
});

await test('Gemini also reads chunked JSON arrays and never accepts malformed parts or a late provider error',async()=>{
  model.save(geminiConfig);
  const fragments=[
    {candidates:[{content:{parts:[{thought:true,text:'Brief summary.'}]}}]},
    geminiReply('Visible reply.'),{usageMetadata:{totalTokenCount:8}},
  ];
  ctx.fetch=async()=>json(fragments);
  assert.equal(await model.testMessage('Hello'),'Visible reply.');
  assert.equal(last().reasoning,'Brief summary.');assert.equal(last().usage.totalTokenCount,8);
  ctx.fetch=async()=>json([...fragments,{error:{message:'Stream failed: '+geminiConfig.key}}]);
  await assert.rejects(model.testMessage('Hello'),/Stream failed: \[redacted\]/);
  assert.equal(last().status,'error');
  for (const streaming of [true,false]) {
    const invalid={candidates:[{content:{parts:{}},finishReason:'STOP'}]};
    ctx.fetch=async()=>streaming?stream([invalid]):json(invalid);
    await assert.rejects(model.testMessage('Hello'),/JSON/);
    assert.equal(last().status,'error');
  }
});

await test('blocked, truncated and unfinished Gemini candidates never become a draft in JSON or SSE',async()=>{
  model.save(geminiConfig);
  const source={brief:'Keep the original story'};
  for (const streaming of [false,true]) {
    for (const reason of ['MAX_TOKENS','SAFETY','PROHIBITED_CONTENT','BLOCKLIST','RECITATION','SPII','prompt','missing','OTHER']) {
      const frame=reason==='prompt' ? {promptFeedback:{blockReason:'SAFETY'}} : geminiReply('{"character":{"name":"Partial"}}',reason);
      if(reason==='missing')delete frame.candidates[0].finishReason;
      ctx.fetch=async()=>streaming?stream([frame,'[DONE]']):json(frame);
      const blocked=!['MAX_TOKENS','missing','OTHER'].includes(reason);
      await assert.rejects(model.runTask('create:character',source),error=>error.code===(blocked?'safety-blocked':'incomplete-output') &&
        (blocked ? /拦截/ : /截断|中断/).test(error.message));
      assert.equal(last().status,'error');assert.equal(last().result,undefined);
      if(reason==='MAX_TOKENS')assert.match(last().output,/Partial/);
    }
  }
  assert.deepEqual(source,{brief:'Keep the original story'});
});
await test('throttled streaming progress flushes after 150ms and cancels cleanly on completion',async()=>{
  model.save(geminiConfig);
  const previousEvent=ctx.CustomEvent,previousDispatch=ctx.dispatchEvent;
  const updates=[];
  ctx.CustomEvent=class{constructor(type,init){this.type=type;this.detail=init?.detail;}};
  ctx.dispatchEvent=event=>{if(event.type==='nijan-task')updates.push({status:event.detail.status,output:event.detail.output,reasoning:event.detail.reasoning});};
  try{
    await withClock(async({advance,settle})=>{
      const wire=heldResponse();
      ctx.fetch=async()=>wire.response;
      const pending=model.testMessage('Trailing progress');
      await settle();
      wire.send(geminiEvent({candidates:[{content:{parts:[{thought:true,text:'Summary'}]}}]}));
      await settle();
      assert.deepEqual(updates.at(-1),{status:'running',output:'',reasoning:'Summary'});
      await advance(40);
      wire.send(geminiEvent({candidates:[{content:{parts:[{text:'First '}]}}]}));
      await settle();
      assert.equal(updates.at(-1).output,'','within 150ms throttle window');
      await advance(110);
      assert.deepEqual(updates.at(-1),{status:'running',output:'First ',reasoning:'Summary'},'trailing flush emits stalled chunk');
      await advance(20);
      wire.send(geminiEvent({candidates:[{content:{parts:[{text:'answer.'}]},finishReason:'STOP'}]}));
      wire.close();
      assert.equal(await pending,'First answer.');
      const countAfterFinish=updates.length;
      await advance(200);
      assert.equal(updates.length,countAfterFinish,'no stale running event after close');
    });
  }finally{
    if(previousEvent===undefined)delete ctx.CustomEvent;else ctx.CustomEvent=previousEvent;
    if(previousDispatch===undefined)delete ctx.dispatchEvent;else ctx.dispatchEvent=previousDispatch;
  }
});
const claudeBase='https://api.anthropic.com/v1';
const claudeConfig={baseUrl:claudeBase,protocol:'anthropic',key:'fixture-claude-key',model:'claude-fixture',reasoningEffort:'auto',temperature:.6};
const claudeReply=(reason='end_turn')=>({type:'message',content:[{type:'text',text:'OK'}],stop_reason:reason});
const turns=[
  {role:'system',content:'First instruction'},{role:'assistant',content:'Greeting'},
  {role:'system',content:'Second instruction'},{role:'assistant',content:'Continued'},
  {role:'user',content:'One'},{role:'user',content:'Two'},
];
const claudeTurns=[{role:'user',content:'.'},{role:'assistant',content:'Greeting\n\nContinued'},{role:'user',content:'One\n\nTwo'}];
function checkClaudeHeaders(init,desktop=false) {
  assert.equal(init.redirect,'error');
  assert.equal(init.headers['x-api-key'],claudeConfig.key);
  assert.equal(init.headers['anthropic-version'],'2023-06-01');
  assert.equal(init.headers['anthropic-dangerous-direct-browser-access'],desktop?undefined:'true');
  assert.ok(!Object.hasOwn(init.headers,'Authorization'));
}
await test('Claude uses header authentication and the same root for pasted messages, token-count and catalog URLs',async()=>{
  for(const suffix of ['/','/messages','/messages/count_tokens/','/models?key='+claudeConfig.key+'#ignored']) {
    model.save({...claudeConfig,baseUrl:claudeBase+suffix});
    ctx.fetch=async(url,init)=>{
      assert.equal(url,claudeBase+'/messages');checkClaudeHeaders(init);
      assert.deepEqual(JSON.parse(init.body),{model:claudeConfig.model,system:'First instruction\n\nSecond instruction',
        messages:claudeTurns,max_tokens:4096,stream:true,temperature:.6});
      return json(claudeReply());
    };
    assert.equal((await model.complete([...turns,{role:'tool',content:'omit'}])).text,'OK');
  }
  ctx.nijanDesktop={};
  try{
    ctx.fetch=async(_url,init)=>{
      checkClaudeHeaders(init,true);
      assert.deepEqual(JSON.parse(init.body).messages,[claudeTurns[0]]);
      return json(claudeReply());
    };
    for(const input of [[],[{role:'system',content:'Only instructions'}],[{role:'user',content:'  '}]]) await model.complete(input);
  }finally{delete ctx.nijanDesktop;}
  model.save({...claudeConfig,baseUrl:'file:///fixtures'});
  ctx.fetch=()=>assert.fail('Invalid root contacted a provider');
  await assert.rejects(model.testMessage('x'),/http/);
  await assert.rejects(model.listModels(),/http/);
  assert.equal((await model.countTokens(turns)).code,'request-failed');
});

await test('Claude discovers paginated display, input and output limits and invalidates stale catalogs on protocol changes',async()=>{
  model.save(claudeConfig);
  const cursor='cursor /?+&';
  let pages=0;
  ctx.fetch=async(url,init)=>{
    checkClaudeHeaders(init);assert.equal(init.method,'GET');
    assert.equal(url,claudeBase+'/models'+(pages?'?after_id='+encodeURIComponent(cursor):''));
    return ++pages===1 ? json({data:[{name:'no-id'},null,{id:claudeConfig.model,display_name:'Fixture Writer',max_input_tokens:14000,max_tokens:2100}],
      has_more:true,last_id:cursor}) : json({data:[{id:claudeConfig.model},{id:'another'}],has_more:true,last_id:cursor});
  };
  assert.deepEqual(Array.from(await model.listModels()),[claudeConfig.model,'another']);
  assert.equal(pages,2);assert.equal(model.capabilities().context,14000);
  assert.equal(model.capabilities().maxTokens,2100);assert.equal(model.capabilities().displayName,'Fixture Writer');
  for(const effort of ['off','auto','low','medium','high']){
    model.save({reasoningEffort:effort});
    ctx.fetch=async(_url,init)=>{
      const body=JSON.parse(init.body);assert.equal(body.max_tokens,2100);
      if(['off','auto'].includes(effort)){assert.equal(body.temperature,.6);assert.ok(!body.thinking);}
      else{assert.equal(body.thinking.type,'enabled');assert.ok(body.thinking.budget_tokens>=1024 && body.thinking.budget_tokens<body.max_tokens);
        assert.ok(!Object.hasOwn(body,'temperature'));}
      return json(claudeReply());
    };
    await model.chat(turns);
  }
  for(const next of ['gemini','chat','responses','auto']){
    model.save({protocol:'anthropic'});pages=0;
    ctx.fetch=async()=>json({data:[{id:'m'+(++pages)}],has_more:true});
    assert.equal((await model.listModels()).length,5);
    model.save({protocol:next});assert.deepEqual(Array.from(model.rememberedModels()),[]);
  }
  model.save(claudeConfig);
  ctx.fetch=async()=>{model.save({protocol:'chat'});return json({data:[{id:'stale'}]});};
  await assert.rejects(model.listModels(),/配置已变化/);
  assert.deepEqual(Array.from(model.rememberedModels()),[]);
});

await test('a low Claude output limit still permits a valid request with exactly the reported cap',async()=>{
  model.save({...claudeConfig,reasoningEffort:'high'});
  for(const limit of [768,1024,1025]){
    ctx.fetch=async()=>json({data:[{id:claudeConfig.model,max_tokens:limit}]});await model.listModels();
    ctx.fetch=async(_url,init)=>{
      const body=JSON.parse(init.body);assert.equal(body.max_tokens,limit);
      if(limit===1025){assert.equal(body.thinking.budget_tokens,1024);assert.ok(!Object.hasOwn(body,'temperature'));}
      else{assert.ok(!body.thinking);assert.equal(body.temperature,.6);}
      return json(claudeReply());
    };
    await model.chat(turns);
  }
  model.save({protocol:'chat'});
});

await test('Claude maps thinking budgets, leaves auto and off compatible, and retries only a rejected thinking parameter once',async()=>{
  for(const [effort,budget] of [['auto',0],['none',0],['off',0],['low',1024],['medium',2048],['high',4096]]){
    model.save({...claudeConfig,reasoningEffort:effort});
    ctx.fetch=async(_url,init)=>{
      const body=JSON.parse(init.body);
      if(budget){assert.deepEqual(body.thinking,{type:'enabled',budget_tokens:budget});assert.ok(body.max_tokens>budget);
        assert.ok(!Object.hasOwn(body,'temperature'));}
      else{assert.equal(body.temperature,.6);assert.ok(!Object.hasOwn(body,'thinking'));}
      return json(claudeReply());
    };await model.testMessage('x');
  }
  for(const [message,retry] of [['thinking: extra inputs are not permitted',true],['Invalid model ID',false]]){
    let calls=0;
    ctx.fetch=async(_url,init)=>{
      const body=JSON.parse(init.body);
      if(++calls===1){assert.ok(body.thinking);return json({error:{message}},400);}
      assert.ok(!body.thinking);assert.equal(body.temperature,.6);return json(claudeReply());
    };
    if(retry){assert.equal(await model.testMessage('x'),'OK');assert.ok(last().transportNote);}
    else await assert.rejects(model.testMessage('x'),/Invalid model/);
    assert.equal(calls,retry?2:1);
  }
  let attempts=0;
  ctx.fetch=async()=>{attempts++;return json({error:{message:'thinking is not supported'}},400);};
  await assert.rejects(model.testMessage('x'),/thinking/);assert.equal(attempts,2);
});

const anthropicEvent=(type,data={})=>'event: '+type+'\r\ndata: '+JSON.stringify(data)+'\r\n\r\n';
const claudeText=anthropicEvent('content_block_delta',{delta:{type:'text_delta',text:'正文⚓'}});
const claudeStop=anthropicEvent('message_stop');
const claudeReason=reason=>anthropicEvent('message_delta',{delta:{stop_reason:reason},usage:{output_tokens:8}});
const splitClaude=wire=>byteStream(new TextEncoder().encode(wire),1);
await test('Claude decodes UTF-8 and split SSE lines, preserves thoughts separately and waits for message_stop',async()=>{
  model.save(claudeConfig);
  const thought=anthropicEvent('content_block_delta',{delta:{type:'thinking_delta',thinking:'思考🙂'}});
  for(const reason of ['end_turn','stop_sequence']){
    ctx.fetch=async()=>splitClaude(anthropicEvent('message_start',{message:{usage:{input_tokens:7}}})+thought+claudeText+
      claudeReason(reason)+claudeStop.trimEnd());
    assert.equal(await model.testMessage('x'),'正文⚓');
    assert.equal(last().reasoning,'思考🙂');assert.equal(last().stopReason,reason);
    assert.deepEqual({...last().usage},{input_tokens:7,output_tokens:8});
  }
  for(const [tail,code] of [[claudeReason('refusal')+claudeStop,'safety-blocked'],[claudeReason('max_tokens')+claudeStop,'incomplete-output'],
    [claudeReason('end_turn')+'data: [DONE]\n\n','incomplete-output'],['','incomplete-output']]){
    ctx.fetch=async()=>splitClaude(claudeText+tail);
    await assert.rejects(model.testMessage('x'),e=>e.code===code && /原稿/.test(e.message));
    assert.equal(last().output,'正文⚓');assert.equal(last().status,'error');
  }
  const wire=heldResponse();
  ctx.fetch=async()=>wire.response;
  const call=model.testMessage('x');
  wire.send(claudeText+claudeReason('end_turn')+claudeStop);
  assert.equal(await call,'正文⚓');assert.ok(wire.cancelled);
  for(const [reason,code] of [['refusal','safety-blocked'],['max_tokens','incomplete-output']]){
    ctx.fetch=async()=>json(claudeReply(reason));
    await assert.rejects(model.testMessage('x'),e=>e.code===code);
  }
  let socket;
  const broken=new ReadableStream({start(writer){socket=writer;}});
  ctx.fetch=async()=>new Response(broken,{headers:{'content-type':'text/event-stream'}});
  const interrupted=model.testMessage('broken socket');
  socket.enqueue(new TextEncoder().encode(claudeText+claudeReason('end_turn')));
  await new Promise(resolve=>setImmediate(resolve));
  socket.error(new TypeError('terminated'));
  await assert.rejects(interrupted,e=>e.code==='incomplete-output');assert.equal(last().output,'正文⚓');
});

await test('provider error frames, HTTP errors and token-count responses redact the Claude key',async()=>{
  model.save(claudeConfig);
  const message='Fixture detail '+claudeConfig.key;
  const safe=text=>text.includes('Fixture detail') && text.includes('[redacted]') && !text.includes(claudeConfig.key);
  for(const response of [()=>splitClaude(anthropicEvent('error',{error:{message}})),()=>json({error:{message}},403)]){
    ctx.fetch=async()=>response();
    await assert.rejects(model.testMessage('x'),e=>safe(e.message));assert.ok(safe(last().error));
  }
  ctx.fetch=async()=>json({error:{message}},403);
  await assert.rejects(model.listModels(),e=>safe(e.message));
  const result=await model.countTokens(turns);assert.equal(result.code,'request-failed');assert.ok(safe(result.message));
});

await test('manual native counts send only the matching generation input and never create a generation record',async()=>{
  const historySize=model.history().length;
  model.save({...claudeConfig,baseUrl:claudeBase+'/messages/count_tokens?key='+claudeConfig.key});
  ctx.fetch=async(url,init)=>{
    assert.equal(url,claudeBase+'/messages/count_tokens');assert.equal(init.method,'POST');checkClaudeHeaders(init);
    assert.deepEqual(JSON.parse(init.body),{model:claudeConfig.model,system:'First instruction\n\nSecond instruction',messages:claudeTurns});
    return json({input_tokens:77});
  };
  assert.deepEqual({...await model.countTokens(turns)},{ok:true,tokens:77});
  model.save({...geminiConfig,model:'models/gemini writer'});
  const contents=[{role:'model',parts:[{text:'Greeting'},{text:'Continued'}]},{role:'user',parts:[{text:'One'},{text:'Two'}]}];
  for(const withSystem of [true,false]){
    ctx.fetch=async(url,init)=>{
      assert.equal(url,geminiBase+'/models/gemini%20writer:countTokens');assert.equal(init.method,'POST');assert.equal(init.redirect,'error');
      assert.equal(init.headers['x-goog-api-key'],geminiConfig.key);assert.ok(!init.headers.Authorization);
      const expected={model:'models/gemini writer',contents,systemInstruction:{parts:[{text:'First instruction\n\nSecond instruction'}]}};
      assert.deepEqual(JSON.parse(init.body),withSystem?{generateContentRequest:expected}:{contents});return json({totalTokens:0});
    };
    assert.deepEqual({...await model.countTokens(withSystem?turns:turns.filter(x=>x.role!=='system'))},{ok:true,tokens:0});
  }
  ctx.fetch=async(_url,init)=>{
    assert.deepEqual(JSON.parse(init.body),{contents:[{role:'user',parts:[{text:'System only card'}]}]});
    return json({totalTokens:14});
  };
  assert.deepEqual({...await model.countTokens([{role:'system',content:'System only card'}])},{ok:true,tokens:14});
  ctx.fetch=()=>assert.fail('Empty Gemini countTokens must not send empty contents');
  assert.deepEqual({...await model.countTokens([])},{ok:true,tokens:0});
  assert.equal(model.history().length,historySize);
});

await test('standalone save without a credential codec notifies credential-status listeners',()=>{
  const previousEvent=ctx.Event,previousDispatch=ctx.dispatchEvent,events=[];
  ctx.Event=Event;ctx.dispatchEvent=event=>events.push(event.type);
  try{
    model.save({...claudeConfig,protocol:'chat'});
    model.save({protocol:'anthropic'});
    assert.deepEqual(events,['quilvori-credential-status','quilvori-credential-status']);
  }finally{
    if(previousEvent===undefined)delete ctx.Event;else ctx.Event=previousEvent;
    if(previousDispatch===undefined)delete ctx.dispatchEvent;else ctx.dispatchEvent=previousDispatch;
  }
});

await test('unsupported, incomplete and locked connections never fetch a token count',async()=>{
  let calls=0;
  ctx.fetch=async()=>{calls++;return json({totalTokens:1});};
  for(const protocol of ['auto','responses','chat']){
    model.save({...geminiConfig,protocol});
    assert.equal((await model.countTokens(turns)).code,'unsupported-protocol');
  }
  for(const key of ['baseUrl','model','key']){
    model.save({...claudeConfig,[key]:''});assert.equal((await model.countTokens(turns)).code,'not-ready');
  }
  const locked=vm.createContext({localStorage:{getItem:()=>null},TAModelKeyCodec:{},fetch:ctx.fetch});
  vm.runInContext(fs.readFileSync(new URL('../js/model-providers.js',import.meta.url),'utf8'),locked);
  vm.runInContext(fs.readFileSync(new URL('../js/model.js',import.meta.url),'utf8'),locked);
  await locked.NIJANModel.ready;assert.ok(locked.NIJANModel.credentialStatus().locked);
  assert.equal((await locked.NIJANModel.countTokens(turns)).code,'not-ready');assert.equal(calls,0);
});

await test('manual counts distinguish abort, timeout, invalid counts and malformed provider JSON',async()=>{
  model.save({...geminiConfig,idleMinutes:1});
  const early=new AbortController();early.abort();ctx.fetch=()=>assert.fail('pre-aborted count fetched');
  assert.equal((await model.countTokens(turns,{signal:early.signal})).code,'cancelled');
  for(const mode of ['cancel','timeout']){
    await withClock(async({advance,settle})=>{
      const wire=heldResponse('application/json'),stop=new AbortController();let signal;
      ctx.fetch=async(_url,init)=>{signal=init.signal;return wire.response;};
      const job=model.countTokens(turns,{signal:stop.signal});await settle();
      wire.send('{"totalTokens":');await settle();
      if(mode==='cancel')stop.abort();else await advance(60000);
      assert.equal((await job).code,mode==='cancel'?'cancelled':'timeout');assert.ok(signal.aborted && wire.cancelled);
    });
  }
  for(const payload of [{},{totalTokens:-1},{totalTokens:'12'},null]){
    ctx.fetch=async()=>json(payload);assert.equal((await model.countTokens(turns)).code,'request-failed');
  }
  ctx.fetch=async()=>new Response('broken');
  assert.match((await model.countTokens(turns)).message,/JSON/);
  ctx.fetch=async()=>json({error:{message:'Key '+geminiConfig.key+' rejected'}},401);
  const error=await model.countTokens(turns);assert.match(error.message,/401.*\[redacted\]/);assert.ok(!error.message.includes(geminiConfig.key));
});

const rasterData='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aA/gAAAAASUVORK5CYII=';
const raster={type:'image',mimeType:'image/png',data:rasterData};
const note={type:'text',text:'View this portrait'};
const dataUrl='data:image/png;base64,'+rasterData;
const okReply=protocol=>protocol==='gemini'?{candidates:[{content:{parts:[{text:'OK'}]},finishReason:'STOP'}]}:
  protocol==='anthropic'?{content:[{type:'text',text:'OK'}],stop_reason:'end_turn'}:
  protocol==='responses'?{status:'completed',output_text:'OK'}:{choices:[{message:{content:'OK'},finish_reason:'stop'}]};

await test('raster blocks map exactly on all four transports, including adjacent Anthropic roles and auto retry',async()=>{
  const mixed=[{role:'system',content:'Guide'},{role:'user',content:'Earlier'},
    {role:'user',content:[raster,note]},{role:'user',content:'Later'},{role:'assistant',content:'Plain reply'}];
  for (const protocol of ['gemini','anthropic','responses','chat','auto']) {
    model.save({protocol,baseUrl:'http://127.0.0.1:3131/v1',model:'fixture',key:'fixture-secret',reasoningEffort:'auto'});
    const calls=[];
    ctx.fetch=async(url,init)=>{
      const body=JSON.parse(init.body), wire=protocol==='auto'?(url.endsWith('/responses')?'responses':'chat'):protocol;
      calls.push(wire);
      if (wire==='gemini') {
        assert.deepEqual(body.systemInstruction,{parts:[{text:'Guide'}]});
        assert.deepEqual(body.contents,[{role:'user',parts:[{text:'Earlier'},{inlineData:{mimeType:'image/png',data:rasterData}},
          {text:note.text},{text:'Later'}]},{role:'model',parts:[{text:'Plain reply'}]}]);
      } else if (wire==='anthropic') {
        assert.equal(body.system,'Guide');
        assert.deepEqual(body.messages,[{role:'user',content:[{type:'text',text:'Earlier'},
          {type:'image',source:{type:'base64',media_type:'image/png',data:rasterData}},note,{type:'text',text:'Later'}]},mixed[4]]);
      } else {
        const content=wire==='responses'?[{type:'input_image',image_url:dataUrl},{type:'input_text',text:note.text}]
          :[{type:'image_url',image_url:{url:dataUrl}},note];
        assert.deepEqual(body.input || body.messages,[mixed[0],mixed[1],{role:'user',content},mixed[3],mixed[4]]);
      }
      if (protocol==='auto' && wire==='responses') return json({error:{message:'Endpoint not found'}},404);
      return json(okReply(wire));
    };
    assert.equal((await model.complete(mixed)).text,'OK');
    assert.deepEqual(calls,protocol==='auto'?['responses','chat']:[protocol]);
  }
  // Supplying images must not mutate or convert subsequent string-only turns.
  assert.deepEqual(mixed[2].content,[raster,note]);model.save({protocol:'chat'});
  ctx.fetch=async(_url,init)=>{assert.deepEqual(JSON.parse(init.body).messages,[mixed[0],mixed[1]]);return json(okReply('chat'));};
  await model.complete(mixed.slice(0,2));
});

await test('invalid local image data, SVG and URL-shaped blocks fail before making any request',async()=>{
  ctx.fetch=()=>assert.fail('invalid image was sent');
  for (const part of [{...raster,mimeType:'image/svg+xml'},{...raster,data:'https://example.invalid/p.png'},
    {...raster,data:dataUrl},{...raster,data:rasterData+'%'},{...raster,data:Buffer.from('<svg></svg>').toString('base64')},
    {type:'image_url',image_url:{url:'https://example.invalid/a.png'}},{type:'text',text:123}]) {
    await assert.rejects(model.complete([{role:'user',content:[part]}]),/PNG/);
  }
  for (const content of [null,{},[],{type:'image',url:'https://example.invalid/portrait'}])
    await assert.rejects(model.complete([{role:'user',content}]),/PNG/);
  await assert.rejects(model.complete([{role:'system',content:[raster]}]),/系统指令/);
  for (const options of [{images:{}},{images:[{...raster,mimeType:'image/svg+xml'}]},{images:[]}])
    await assert.rejects(model.runTask('vision:card',{fields:['description']},options),/PNG/);
  for (const [mimeType,data] of [['image/jpeg','/9j/4AAQ'],['image/gif','R0lGODlhAQAB'],
    ['image/webp',Buffer.from('RIFF1234WEBPVP8 ').toString('base64')]]) assert.equal(model.imageBlock({mimeType,data}).mimeType,mimeType);
});

await test('image task summaries, streamed output, archived errors and review sources exclude image bytes and credentials',async()=>{
  const key='image-test-secret', captured=[], events=[];
  const oldRecords=ctx.TACreationRecords, oldEvent=ctx.CustomEvent, oldDispatch=ctx.dispatchEvent;
  ctx.TACreationRecords={epoch:()=>0,save:async r=>captured.push(JSON.stringify(r)),history:r=>r.slice()};
  ctx.CustomEvent=class {constructor(_,init){this.detail=init.detail;}};
  ctx.dispatchEvent=e=>{if (e.detail) events.push(JSON.stringify(e.detail));};
  model.save({protocol:'chat',key});
  try {
    ctx.fetch=async(_url,init)=>{
      const {messages}=JSON.parse(init.body);
      assert.deepEqual(messages[1].content[0],{type:'image_url',image_url:{url:dataUrl}});
      assert.deepEqual(JSON.parse(messages[1].content[1].text),{fields:['description']});
      return stream([{choices:[{delta:{content:'{"description":"A cloak '+rasterData.slice(0,30)}}]},
        {choices:[{delta:{content:rasterData.slice(30)+' '+key+'"}'},finish_reason:'stop'}]},'[DONE]']);
    };
    const result=await model.runTask('vision:card',{fields:['description'],creator_notes:'DO NOT SEND'},
      {images:[{...raster,width:1,height:1}]});
    assert.equal(result.description,'A cloak [redacted] [redacted]');assert.equal(last().reviewSource,undefined);
    assert.ok(last().scope.includes('描述与外貌'));assert.equal(last().label,'立绘反推设定');
    ctx.fetch=async()=>json({choices:[{message:{content:'{"items":[]}'},finish_reason:'stop'}]});
    await model.runTask('review',{card:{id:0,name:'Original'}},{images:[raster]});
    assert.equal(last().reviewSource,undefined);
    ctx.fetch=async()=>json({choices:[{message:{content:'Here is the answer: {"description":"outside JSON"}'},finish_reason:'stop'}]});
    await assert.rejects(model.runTask('vision:card',{fields:['description']},{images:[raster]}),/JSON/);
    for (const status of [400,422]) {
      ctx.fetch=async()=>json({error:{message:'This model does not support vision inlineData '+rasterData+' '+key}},status);
      await assert.rejects(model.complete([{role:'user',content:[raster]}]),/切换到视觉模型/);
    }
    ctx.fetch=async()=>stream([{choices:[{delta:{content:rasterData.slice(0,45)}}]},
      {error:{message:'Rejected '+rasterData+' '+key}}]);
    await assert.rejects(model.complete([{role:'user',content:[raster]}]),e=>!e.message.includes(rasterData.slice(0,32)) && !e.message.includes(key));
    assert.ok(captured.length>=3);
    for (const text of [...events,...captured,JSON.stringify(model.history())]) {
      assert.ok(!text.includes(rasterData.slice(0,30)));assert.ok(!text.includes(key));
    }
  } finally {ctx.TACreationRecords=oldRecords;ctx.CustomEvent=oldEvent;ctx.dispatchEvent=oldDispatch;}
});

await test('vision:card and extract:lore accept standalone fenced JSON and reject surrounding prose or multiple blocks',async()=>{
  model.save({protocol:'chat',key:'fence-secret'});
  ctx.fetch=async()=>json({choices:[{message:{content:'```json\n{"description":"Fenced cloak"}\n```'},finish_reason:'stop'}]});
  const fencedVision=await model.runTask('vision:card',{fields:['description']},{images:[raster]});
  assert.equal(fencedVision.description,'Fenced cloak');
  ctx.fetch=async()=>json({choices:[{message:{content:'~~~json\r\n{"entries":[{"comment":"Dock","content":"Open at dawn.","keys":["dock"]}]}\r\n~~~'},finish_reason:'stop'}]});
  const fencedLore=await model.runTask('extract:lore',{sourceText:'The dock opens at dawn.',character:false,world:true});
  assert.equal(fencedLore.entries[0].comment,'Dock');
  for (const bad of [
    'Here:\n```json\n{"description":"prose outside"}\n```',
    '```json\n{"description":"a"}\n```\n```json\n{"description":"b"}\n```',
    '```json\n{"description":"ok"}\n``` trailing',
  ]) {
    ctx.fetch=async()=>json({choices:[{message:{content:bad},finish_reason:'stop'}]});
    await assert.rejects(model.runTask('vision:card',{fields:['description']},{images:[raster]}),/JSON/);
  }
});

const taskReply = (protocol, result) => {
  const content = JSON.stringify(result);
  if (protocol === 'gemini') return json(geminiReply(content));
  if (protocol === 'responses') return json({status:'completed',output_text:content});
  if (protocol === 'anthropic') return json({content:[{type:'text',text:content}],stop_reason:'end_turn'});
  return json({choices:[{message:{content},finish_reason:'stop'}]});
};
await test('reported context and output limits drive the actual structured request and its exact envelope estimate',async()=>{
  for (const [protocol,fields] of [
    ['chat',{context_length:'1048576',max_completion_tokens:'32768'}],
    ['responses',{context_window:1048576,max_output_tokens:32768}],
    ['gemini',{inputTokenLimit:1048576,outputTokenLimit:32768,context_window:1024,max_tokens:512}],
    ['anthropic',{max_input_tokens:1048576,max_tokens:32768}],
    ['chat',{context_length:0,top_provider:{context_length:1048576,max_completion_tokens:32768}}],
  ]) {
    model.save({protocol,model:'writer',reasoningEffort:'auto',contextWindow:512});
    ctx.fetch=async()=>json({data:[{id:'writer',...fields}]});
    await model.listModels();
    assert.equal(model.capabilities().context,1048576);
    assert.equal(model.capabilities().maxTokens,32768);
    assert.equal(model.requestLimit(),1200000);
    const input={brief:'Draft "Pilot".\n'+ 'A'.repeat(360000)};
    ctx.fetch=async(_url,{body})=>{
      assert.equal(body.length,model.editEnvelopeSize(input,'create:character')+ctx.TAReferenceScope.escapedLength(JSON.stringify(input)));
      const payload=JSON.parse(body);
      if (protocol==='gemini') assert.equal(payload.generationConfig.maxOutputTokens,32768);
      if (protocol==='responses') assert.equal(payload.max_output_tokens,32768);
      if (protocol==='chat') assert.equal(payload.max_completion_tokens,32768);
      if (protocol==='anthropic') assert.equal(payload.max_tokens,32768);
      return taskReply(protocol,{character:{name:'Pilot'}});
    };
    assert.equal((await model.runTask('create:character',input)).character.name,'Pilot');
    model.save({model:'unreported',contextWindow:1048576});
    assert.equal(model.requestLimit(),350000);
    ctx.fetch=()=>assert.fail('unreported context cannot unlock a larger request');
    await assert.rejects(model.runTask('create:character',input),/分批/);
  }
});

await test('edit, paired review and creation check the wire length after escaping and block over-limit projections',async()=>{
  model.save({protocol:'chat',model:'large'});
  ctx.fetch=async()=>json({data:[{id:'large',context_length:1048576}]});
  await model.listModels();
  const card={id:0,name:'Pilot'}, book={id:0,name:'Draft',entries:[]};
  const sourceBook={id:7,name:'Archive',entries:[{id:0,comment:'Port'}],scope:{totalEntries:52}};
  const edit={targets:[{target:'character',id:0,fields:['name'],value:card}],reference:{book,sourceBook}};
  for(const [task,context,result] of [
    ['edit',edit,{changes:[]}],
    ['pair-review',{...ctx.TAPairReview.manuscripts(card,book,null),intent:'advice'},{summary:'OK',suggestions:[]}],
    ['create:character',{}, {character:{name:'Pilot'}}],
  ]){
    const input={...context,instruction:'A'.repeat(360000)};
    let calls=0;
    ctx.fetch=async(_url,{body})=>{
      calls++;
      assert.equal(body.length,model.editEnvelopeSize(input,task)+ctx.TAReferenceScope.escapedLength(JSON.stringify(input)));
      return taskReply('chat',result);
    };
    await model.runTask(task,input);
    if(task==='edit'){
      assert.match(last().scope,/Draft · 0 \/ 0/);
      assert.match(last().scope,/Archive · 1 \/ 52/);
    }
    input.instruction='"'.repeat(350000);
    assert.ok(JSON.stringify(input).length<model.requestLimit());
    await assert.rejects(model.runTask(task,input),/分批|pair.tooLarge/);
    assert.equal(calls,1);
  }
  const limited={scope:{overLimit:true,fitEntries:3}};
  ctx.fetch=()=>assert.fail('partial projections must not be sent');
  await assert.rejects(model.runTask('edit',{...edit,instruction:'Revise',reference:{book,sourceBook:limited}}),/ref.limit/);
  await assert.rejects(model.runTask('create:status',{brief:'Panel',created:{world:limited}}),/ref.limit/);
  await assert.rejects(model.runTask('create:quick',{brief:'Replies',reference:{book:limited}}),/ref.limit/);
});

await test('long Claude tasks reserve at least three quarters of their capped output for content',async()=>{
  model.save({...claudeConfig,reasoningEffort:'high'});
  for(const limit of [undefined,32768,8192,2100]){
    ctx.fetch=async()=>json({data:[{id:claudeConfig.model,max_output_tokens:limit}]});
    await model.listModels();
    for(const task of ['create:world','edit','pair-review','extract:lore']){
      ctx.fetch=async(_url,{body})=>{
        const payload=JSON.parse(body), expected=Math.min(limit || 16384,65536);
        assert.equal(payload.max_tokens,expected);
        if(expected<4096) assert.ok(!payload.thinking);
        else assert.equal(payload.thinking.budget_tokens,Math.min(4096,expected/4));
        return json(claudeReply());
      };
      await model.complete(turns,{task});
    }
  }
});

await test('Chat, Responses and Gemini retry only the rejected JSON field on 400 or 422',async()=>{
  for (const [protocol,error] of [
    ['chat',{message:'Unsupported parameter',param:'response_format'}],
    ['responses',{message:'text.format is not supported'}],
    ['gemini',{message:'Invalid argument',details:[{fieldViolations:[{
      field:'generation_config.response_mime_type',description:'Unknown field',
    }]}]}],
  ]) {
    model.save({protocol,model:'writer',reasoningEffort:'auto'});
    for (const status of [400,422]){
      const attempts=[];
      ctx.fetch=async(_url,{body})=>{
        attempts.push(JSON.parse(body));
        if(attempts.length===1) return json({error},status);
        return taskReply(protocol,{character:{name:'Pilot'}});
      };
      await model.runTask('create:character',{brief:'A ferry pilot'});
      assert.equal(attempts.length,2);
      const [first,second]=attempts;
      if(protocol==='gemini'){
        assert.equal(first.generationConfig.responseMimeType,'application/json');
        delete first.generationConfig.responseMimeType;
      }else if(protocol==='responses'){
        assert.deepEqual(first.text,{format:{type:'json_object'}});
        delete first.text;
      }else{
        assert.deepEqual(first.response_format,{type:'json_object'});
        delete first.response_format;
      }
      assert.deepEqual(first,second);
      assert.match(last().transportNote,/JSON/);
    }
    ctx.fetch=async(_url,{body})=>{
      const payload=JSON.parse(body);
      assert.ok(!payload.response_format && !payload.text && !payload.generationConfig?.responseMimeType);
      return json(okReply(protocol));
    };
    await model.testMessage('Test');
    await model.chat(turns);
    await model.complete(turns,{task:'create:world',json:false});
  }
});

await test('JSON fallback composes with other optional fields and never retries unrelated failures',async()=>{
  model.save({protocol:'chat',model:'relay'});
  ctx.fetch=async()=>json({data:[{id:'relay',max_completion_tokens:32768}]});
  await model.listModels();
  const fields=['response_format','max_completion_tokens','temperature'];
  let count=0;
  ctx.fetch=async(_url,{body})=>{
    const payload=JSON.parse(body), field=fields[count++];
    assert.deepEqual(fields.filter(key=>Object.hasOwn(payload,key)),fields.slice(count-1));
    return field ? json({error:{message:field+' unsupported'}},400) : taskReply('chat',{character:{name:'Pilot'}});
  };
  await model.runTask('create:character',{brief:'A ferry pilot'});
  assert.equal(count,4);assert.match(last().transportNote,/JSON/);
  for (const [status,message,attempts] of [[401,'response_format unsupported',1],[429,'response_format unsupported',1],
    [400,'Unsupported model',1],[422,'Invalid input',1],[422,'response_format unsupported',2]]){
    let calls=0;
    ctx.fetch=async()=>{calls++;return json({error:{message}},status);};
    await assert.rejects(model.runTask('questions',{brief:'Port'}),new RegExp(String(status)));
    assert.equal(calls,attempts);
  }
});

const plainValue=value=>JSON.parse(JSON.stringify(value));
const fixtureChat=text=>({choices:[{message:{content:text},finish_reason:'stop'}]});
const providerPreset=(providerId,fields={})=>{
  const provider=ctx.TAModelProviders.getProvider(providerId);
  return model.save({...ctx.TAModelProviders.defaults,providerId,baseUrl:provider.baseUrl,protocol:provider.protocol,
    key:'fixture-provider-secret',model:'writer',reasoningEffort:'auto',...fields});
};
await test('local presets connect, list and generate without an Authorization placeholder; custom keyless endpoints must be local',async()=>{
  for(const providerId of ['ollama','lmstudio','koboldcpp','llamacpp','vllm','tabbyapi']){
    model.save({providerId,key:'',model:'local-writer'});
    const provider=ctx.TAModelProviders.getProvider(providerId),calls=[];
    assert.equal(model.configured(),true);
    assert.equal(model.load().baseUrl,provider.baseUrl);
    ctx.fetch=async(url,init)=>{
      calls.push(url);
      assert.equal(Object.keys(init.headers).some(name=>/^(?:authorization|api-key|x-goog-api-key|x-api-key)$/i.test(name)),false);
      return init.method==='GET'?json({data:[{id:'local-writer'},{id:'second'},{id:'local-writer'}]}):json(fixtureChat('Local reply'));
    };
    const receipt=await model.connect();
    assert.deepEqual(plainValue(receipt),{providerId,provider:provider.label,protocol:'chat',models:['local-writer','second'],selectedModel:'local-writer'});
    const signal=new AbortController().signal;
    assert.equal(await model.testMessage('hello',{signal}),'Local reply');
    assert.equal(model.recordFor(signal).status,'received_raw');
    assert.deepEqual(calls,[provider.baseUrl+'/models',provider.baseUrl+'/chat/completions']);
  }
  let requests=0;
  ctx.fetch=async(_url,{headers})=>{
    requests++;assert.ok(!headers.Authorization);
    return json({data:[{id:'third'}]});
  };
  providerPreset('custom',{protocol:'chat',baseUrl:'http://127.0.0.1:11434/v1',key:''});
  assert.equal(model.configured(),false);await assert.rejects(model.listModels(),{code:'invalid-key'});
  model.save({allowEmptyKey:true});
  for(const baseUrl of ['http://127.0.0.1:11434/v1','http://[::1]:1234','http://192.168.1.2:5000/v1']){
    model.save({baseUrl});assert.ok(model.configured());
    assert.deepEqual(Array.from((await model.fetchModels()).models),['third']);
  }
  for(const baseUrl of ['http://localhost.remote.invalid/v1','https://127.0.0.1.invalid/v1','https://example.invalid']){
    model.save({baseUrl});assert.equal(model.configured(),false);
    await assert.rejects(model.listModels(),{code:'invalid-key'});
    await assert.rejects(model.testMessage('test'),{code:'invalid-key'});
  }
  assert.equal(requests,3);
});

await test('newline-delimited local output decodes split UTF-8 and requires a successful finish',async()=>{
  providerPreset('ollama',{key:''});
  const local=(tail)=>{
    const text=[{message:{thinking:'plan'},done:false},{message:{content:'本地⚓'},done:false},...tail]
      .map(item=>JSON.stringify(item)).join('\r\n');
    const bytes=new TextEncoder().encode(text);
    return new Response(new ReadableStream({start(controller){
      for(const byte of bytes)controller.enqueue(Uint8Array.of(byte));
      controller.close();
    }}),{headers:{'content-type':'application/x-ndjson; charset=utf-8'}});
  };
  ctx.fetch=async()=>local([{done:true,done_reason:'stop',prompt_eval_count:1,eval_count:3}]);
  assert.equal(await model.testMessage('test'),'本地⚓');
  assert.equal(last().reasoning,'plan');assert.equal(last().usage.completion_tokens,3);
  for(const tail of [[],[{done:true,done_reason:'length'}]]){
    ctx.fetch=async()=>local(tail);
    await assert.rejects(model.testMessage('test'),{code:'incomplete-output'});
    assert.equal(last().output,'本地⚓');
  }
});

await test('OpenRouter attribution, validated custom headers, stale discovery and sensitive error details are isolated',async()=>{
  const secret='private-route-header';
  providerPreset('openrouter',{openRouterReferer:'https://example.invalid/app',openRouterTitle:'Fixture App',
    customHeaders:{'X-Route':secret}});
  const modified=model.load();modified.customHeaders[0].value='ignored-mutation';
  assert.equal(model.load().customHeaders[0].value,secret);
  ctx.fetch=async(url,{headers,method})=>{
    assert.equal(headers.Authorization,'Bearer fixture-provider-secret');
    assert.equal(headers['HTTP-Referer'],'https://example.invalid/app');
    assert.equal(headers['X-Title'],'Fixture App');assert.equal(headers['X-Route'],secret);
    assert.ok(!url.includes(secret));
    return method==='GET'?json({data:[{id:'writer',context_length:5000}]}):json(fixtureChat('OK'));
  };
  assert.deepEqual(Array.from(await model.listModels()),['writer']);
  assert.equal(model.capabilities().context,5000);
  assert.equal(await model.testMessage('Hello'),'OK');
  assert.throws(()=>model.save({customHeaders:[{name:'AuThOrIzAtIoN',value:'bad'}]}),{code:'invalid-header'});
  assert.throws(()=>model.save({customHeaders:{'X-Route':'bad\r\nAuthorization: leaked'}}),{code:'invalid-header'});
  assert.equal(model.load().customHeaders[0].value,secret);
  ctx.fetch=async()=>json({error:{message:'denied '+secret+' fixture-provider-secret'}},403);
  const safe=e=>e.code==='auth-failed' && e.message.includes('403') && !/private-route-header|fixture-provider-secret/.test(e.message);
  await assert.rejects(model.testMessage('hello'),safe);
  await assert.rejects(model.listModels(),safe);
  assert.ok(!JSON.stringify(last()).includes(secret));
  model.save({customHeaders:{'X-Route':'regional-writer','X-Token':secret}});
  ctx.fetch=async()=>json({data:[{id:'regional-writer'}]});
  assert.deepEqual(Array.from(await model.listModels()),['regional-writer']);
  ctx.fetch=async()=>json(fixtureChat('regional-writer '+secret));
  assert.equal(await model.testMessage('echo'),'regional-writer [redacted]');
  assert.doesNotMatch(last().output,/private-route-header/);
  ctx.fetch=async()=>json({data:[{id:secret}]});
  await assert.rejects(model.connect(),{code:'protocol-error'});
  assert.deepEqual(Array.from(model.rememberedModels()),['regional-writer']);
  ctx.fetch=async()=>{model.save({customHeaders:{'X-Route':'different'}});return json({data:[{id:'stale'}]});};
  await assert.rejects(model.listModels(),/配置已变化/);
  assert.deepEqual(Array.from(model.rememberedModels()),[]);
  model.save({openRouterTitle:'a\r\nX-Title: b'});
  await assert.rejects(model.listModels(),{code:'invalid-header'});
});

await test('HTTP error bodies with echoed header tuples and objects cannot leak into model records',async()=>{
  providerPreset('openai',{protocol:'chat'});
  for (const detail of [JSON.stringify([['api-key','fixture-echo']]),JSON.stringify({name:'x-goog-api-key',value:'fixture-echo'})]) {
    ctx.fetch=async()=>json({error:{message:'Rejected '+detail}},403);
    await assert.rejects(model.testMessage('hello'),error=>error.code==='auth-failed' && !error.message.includes('fixture-echo'));
    assert.doesNotMatch(last().error,/fixture-echo|api-key/i);
  }
});

await test('Azure maps Chat to a deployment and Responses to the API version plus deployment model',async()=>{
  const endpoint='https://fixture.openai.azure.invalid',version='2025-04-01-preview';
  providerPreset('azure',{baseUrl:endpoint+'/openai/',azureDeployment:'writer-prod',azureApiVersion:version});
  const calls=[];
  ctx.fetch=async(url,{headers,method,body})=>{
    assert.equal(headers['api-key'],'fixture-provider-secret');assert.equal(headers.Authorization,undefined);
    calls.push(url);
    if(method==='GET')return json({data:[{id:'writer'}]});
    const value=JSON.parse(body);
    if(url.includes('/responses?')){
      assert.equal(value.model,'writer-prod');assert.equal(value.input[0].content,'Hello');
      return json({status:'completed',output_text:'Responses reply'});
    }
    assert.equal(value.model,undefined);assert.equal(value.messages[0].content,'Hello');
    return json(fixtureChat('Chat reply'));
  };
  assert.deepEqual(Array.from(await model.listModels()),['writer']);
  assert.equal(await model.testMessage('Hello'),'Chat reply');
  model.save({protocol:'responses'});
  assert.equal(await model.testMessage('Hello'),'Responses reply');
  assert.deepEqual(calls,['/models','/deployments/writer-prod/chat/completions','/responses']
    .map(path=>endpoint+'/openai'+path+'?api-version='+version));
  ctx.fetch=()=>assert.fail('invalid Azure settings must not send');
  for(const [azureDeployment,azureApiVersion] of [['',version],['../escape',version],['writer','bad&extra=1']]){
    model.save({azureDeployment,azureApiVersion});assert.equal(model.configured(),false);
    await assert.rejects(model.listModels(),{code:'invalid-deployment'});
  }
});

await test('M03 Azure v1 uses the selected deployment in Chat and Responses bodies, date versions keep deployment paths',async()=>{
  const base='https://resource.openai.azure.invalid/gateway/openai';
  providerPreset('azure',{baseUrl:base+'/v1/',azureDeployment:'writer.eu_1',azureApiVersion:'v1',model:'writer'});
  const calls=[];
  ctx.fetch=async(url,{method,body,headers})=>{
    assert.equal(headers['api-key'],'fixture-provider-secret');
    calls.push(url);
    if(method==='GET')return json({data:[{id:'writer'}]});
    const sent=JSON.parse(body);
    if(url.includes('/deployments/'))assert.equal(sent.model,undefined);
    else assert.equal(sent.model,'writer.eu_1');
    return json(sent.input ? {status:'completed',output_text:'OK'} : fixtureChat('OK'));
  };
  await model.listModels();
  for(const protocol of ['chat','responses']){
    model.save({protocol});
    assert.equal(await model.testMessage('Hello'),'OK');
  }
  model.save({protocol:'chat',azureApiVersion:'2024-10-21'});
  assert.equal(await model.testMessage('Hello'),'OK');
  assert.deepEqual(calls,['/v1/models','/v1/chat/completions','/v1/responses',
    '/deployments/writer.eu_1/chat/completions?api-version=2024-10-21'].map(s=>base+s));
});

await test('Workers AI uses the account-scoped catalog, name IDs and OpenAI endpoint with Bearer auth',async()=>{
  const root='https://api.cloudflare.com/client/v4/accounts/test-account/ai';
  providerPreset('cloudflare',{cloudflareAccountId:'test-account',model:'@cf/fixture'});
  let page=0;
  ctx.fetch=async(url,{headers,method,body})=>{
    assert.equal(headers.Authorization,'Bearer fixture-provider-secret');
    if(method==='GET'){
      page++;
      assert.equal(url,root+'/models/search?task=Text+Generation&per_page=1000'+(page===1?'':'&page=2'));
      return json({success:true,result:[{id:'internal-id',name:page===1?'@cf/fixture':'@cf/other'}],result_info:{page,total_pages:2}});
    }
    assert.equal(url,root+'/v1/chat/completions');assert.equal(JSON.parse(body).model,'@cf/fixture');
    return json(fixtureChat('Worker reply'));
  };
  assert.deepEqual(Array.from(await model.listModels()),['@cf/fixture','@cf/other']);
  assert.equal(await model.testMessage('Hello'),'Worker reply');
  model.save({cloudflareAccountId:'bad/../id'});
  assert.equal(model.configured(),false);assert.deepEqual(Array.from(model.rememberedModels()),[]);
  await assert.rejects(model.connect(),{code:'invalid-account'});
});

await test('Cohere v2 catalog, JSON, typed SSE and truncated message-end are handled natively',async()=>{
  providerPreset('cohere',{model:'command-a'});
  let page=0;
  ctx.fetch=async(url,{method,body,headers})=>{
    assert.equal(headers.Authorization,'Bearer fixture-provider-secret');
    if(method==='GET'){
      assert.equal(url,'https://api.cohere.ai/v1/models?endpoint=chat'+(page?'&page_token=next%20%2B':''));
      return ++page===1 ? json({models:[{name:'command-a',endpoints:['chat']},{name:'embed',endpoints:['embed']}],next_page_token:'next +'}) :
        json({models:[{name:'command-r',endpoints:['chat','embed']}]});
    }
    assert.equal(url,'https://api.cohere.ai/v2/chat');
    assert.deepEqual(JSON.parse(body),{stream:true,model:'command-a',messages:[{role:'user',content:'Hello'}]});
    return json({message:{role:'assistant',content:[{type:'text',text:'First '},{type:'text',text:'answer'}]},
      finish_reason:'COMPLETE',usage:{tokens:{input_tokens:1,output_tokens:2}}});
  };
  assert.deepEqual(Array.from(await model.listModels()),['command-a','command-r']);
  assert.equal(await model.testMessage('Hello'),'First answer');assert.equal(last().usage.tokens.output_tokens,2);
  const delta='event: content-delta\r\ndata: {"delta":{"message":{"content":{"text":"流🌊"}}}}\r\n\r\n';
  for(const finish of ['COMPLETE','MAX_TOKENS','']){
    const end=finish?'event: message-end\ndata: '+JSON.stringify({delta:{finish_reason:finish,usage:{billed_units:{output_tokens:1}}}})+'\n\n':'';
    ctx.fetch=async()=>byteStream(new TextEncoder().encode(delta+end),1);
    if(finish==='COMPLETE'){
      assert.equal(await model.testMessage('SSE'),'流🌊');assert.equal(last().usage.billed_units.output_tokens,1);
    } else await assert.rejects(model.testMessage('SSE'),{code:'incomplete-output'});
  }
  ctx.fetch=async()=>json({message:{content:[{type:'text',text:'Partial'}]},finish_reason:'MAX_TOKENS'});
  await assert.rejects(model.testMessage('incomplete'),{code:'incomplete-output'});
});

await test('M04 and M07 Cohere sends the explicit off switch and separates identical JSON and SSE thought blocks',async()=>{
  providerPreset('cohere',{model:'command-a-reasoning-08-2025',reasoningEffort:'none'});
  const blocks=[{type:'thinking',thinking:'First '},{type:'thinking',text:'thought.'},{type:'text',text:'Public answer'}];
  for(const sse of [false,true]){
    ctx.fetch=async(_url,{body})=>{
      const data=JSON.parse(body);
      assert.deepEqual(data.thinking,{type:'disabled'});
      assert.equal(data.reasoning_effort,undefined);
      if (!sse) return json({message:{role:'assistant',content:blocks},finish_reason:'COMPLETE'});
      return stream([...blocks.map(content=>({type:'content-delta',delta:{message:{content}}})),
        {type:'message-end',delta:{finish_reason:'COMPLETE'}}]);
    };
    assert.equal(await model.testMessage('Test'),'Public answer');
    assert.equal(last().reasoning,'First thought.');
    assert.equal(last().reasoningEffort,'none');
  }
  const oldContext={instruction:'Review',targets:[],reference:{book:null,card:null},history:[]};
  model.save({reasoningEffort:'auto'});
  const sizes=['edit','create:character','create:world'].map(task=>[task,model.editEnvelopeSize(oldContext,task)]);
  for (const effort of ['medium','max','high']) {
    model.save({reasoningEffort:effort});
    for(const [task,size] of sizes) assert.equal(model.editEnvelopeSize(oldContext,task),size);
    assert.equal(model.load().reasoningEffort,effort);
  }
  ctx.fetch=()=>assert.fail('unsupported Cohere effort must not be sent silently');
  await assert.rejects(model.testMessage('Test'),/推理强度/);
});

await test('M01 and M02 Vertex composes proxy paths once and counts top-level user and system input',async()=>{
  const prefix='https://relay.invalid/prefix', location='/projects/sample-p/locations/global';
  const publisher='/publishers/google', resource=location.slice(1)+publisher+'/models/gemini-writer';
  const system={role:'system',content:'Instructions'}, user={role:'user',content:'Hello'};
  const instructions={parts:[{text:'Instructions'}]},contents=[{role:'user',parts:[{text:'Hello'}]}];
  for (const version of ['/v1','/v1beta1','']) {
    for (const suffix of ['',publisher,location,location+publisher,location+publisher+'/models']) {
      providerPreset('vertexai',{vertexAuthMode:'proxy',vertexProxyKey:'fixture-relay',
        vertexProxyUrl:prefix+version+suffix+'/',model:resource});
      const scoped=suffix.startsWith(location);
      const base=prefix+(version||'/v1')+(scoped?location:'')+publisher+'/models/gemini-writer';
      let sent;
      ctx.fetch=async(url,{body})=>{
        sent=JSON.parse(body);
        if (url.endsWith(':countTokens')) {
          assert.equal(url,base+':countTokens');
          return json({totalTokens:13});
        }
        assert.equal(url,base+':streamGenerateContent?alt=sse');
        return json(geminiReply('Answer'));
      };
      assert.equal(await model.testMessage('Hello'),'Answer');
      for (const [messages,expected] of [
        [[system,user],{contents,systemInstruction:instructions}],
        [[user],{contents}], [[system],{contents:[],systemInstruction:instructions}],
      ]) {
        assert.equal((await model.countTokens(messages)).tokens,13);
        assert.deepEqual(sent,{...expected,...(scoped && {model:resource})});
      }
    }
  }
  for (const vertexProjectId of ['','sample-p']) {
    const config=providerPreset('vertexai',{model:'gemini-writer',vertexProjectId});
    assert.deepEqual(plainValue(ctx.TAModelProviders.countBody([system,user],config)),
      {contents,systemInstruction:instructions,...(vertexProjectId && {model:resource})});
    assert.equal(ctx.TAModelProviders.countBody([],config),null);
  }
});

const vertexFixture=JSON.stringify({
  type:'service_account',client_email:'fixture@example.invalid',project_id:'project-fixture',private_key_id:'fixture-key-id',
  token_uri:'https://oauth2.googleapis.com/token',
  private_key:'-----BEGIN PRIVATE KEY-----\nsynthetic-test-only\n-----END PRIVATE KEY-----\n',
});
await test('Vertex Express and proxy use separate credentials, model roots and Gemini thinking configuration',async()=>{
  providerPreset('vertexai',{model:'models/gemini-writer',reasoningEffort:'low',vertexServiceAccount:vertexFixture,
    vertexProxyUrl:'https://relay.invalid/prefix/v1/',vertexProxyKey:'private-relay-secret'});
  assert.equal(model.configured(),true);
  const calls=[];
  ctx.fetch=async(url,init)=>{
    calls.push(url);
    const proxy=url.startsWith('https://relay.invalid/');
    assert.equal(init.headers['x-goog-api-key'],proxy?undefined:'fixture-provider-secret');
    assert.equal(init.headers.Authorization,proxy?'Bearer private-relay-secret':undefined);
    assert.ok(!url.includes('secret') && !JSON.stringify(init).includes('PRIVATE KEY'));
    if(init.method==='GET')return json({publisherModels:[{name:'publishers/google/models/gemini-writer'}]});
    if(url.endsWith(':countTokens'))return json({totalTokens:32});
    assert.deepEqual(JSON.parse(init.body).generationConfig.thinkingConfig,{includeThoughts:true,thinkingLevel:'LOW'});
    return json(geminiReply('OK'));
  };
  const catalog=await model.connect();
  assert.equal(catalog.selectedModel,'gemini-writer');
  assert.deepEqual(Array.from(catalog.models),['gemini-writer']);
  assert.equal(await model.testMessage('Hello'),'OK');
  model.save({vertexRegion:'us-central1'});
  assert.equal((await model.countTokens([{role:'user',content:'test'}])).tokens,32);
  model.save({vertexProjectId:'express-project'});
  assert.equal(await model.testMessage('Hello'),'OK');
  model.save({vertexAuthMode:'proxy'});
  assert.deepEqual(Array.from(await model.listModels()),['gemini-writer']);
  assert.equal(await model.testMessage('Hello'),'OK');
  const suffix='/publishers/google/models/gemini-writer:streamGenerateContent?alt=sse';
  assert.deepEqual(calls,[
    'https://aiplatform.googleapis.com/v1beta1/publishers/google/models',
    'https://aiplatform.googleapis.com/v1'+suffix,
    'https://us-central1-aiplatform.googleapis.com/v1/publishers/google/models/gemini-writer:countTokens',
    'https://aiplatform.googleapis.com/v1/projects/express-project/locations/us-central1'+suffix,
    'https://relay.invalid/prefix/v1/publishers/google/models','https://relay.invalid/prefix/v1'+suffix,
  ]);
  model.save({vertexProxyKey:''});assert.equal(model.configured(),false);
  await assert.rejects(model.testMessage('missing proxy key'),{code:'invalid-key'});
  model.save({vertexAuthMode:'full'});assert.equal(model.configured(),false);
  assert.equal(model.tokenCountAvailability().code,'desktop-required');
  await assert.rejects(model.connect(),{code:'desktop-required'});
  await assert.rejects(model.testMessage('Full in a browser'),{code:'desktop-required'});
});

const desktopFixture=(send,value,type='application/json',status=200)=>{
  send({type:'headers',status,headers:{'content-type':type}});
  const bytes=new TextEncoder().encode(typeof value==='string'?value:JSON.stringify(value));
  for(let start=0;start<bytes.length;start+=3)send({type:'chunk',bytes:bytes.slice(start,start+3)});
  return {ok:true};
};
await test('Vertex Full signs only in the desktop bridge, forces Google routing and redacts every generated token',async()=>{
  providerPreset('vertexai',{model:'',vertexRegion:'europe-west4',vertexAuthMode:'full',vertexProjectId:'unused-express-field',
    baseUrl:'https://must-not-use.invalid',key:'',vertexServiceAccount:vertexFixture,useDesktopProxy:false});
  const calls=[],requests=[],sessionToken='synthetic-ephemeral-token';
  ctx.fetch=()=>assert.fail('Full must not use browser fetch');
  ctx.nijanDesktop={
    async vertexAccessToken({requestId,serviceAccount}){
      assert.equal(serviceAccount,vertexFixture);requests.push(requestId);
      return {ok:true,accessToken:sessionToken,projectId:'project-fixture',expiresAt:Date.now()+3500000};
    },
    async modelRequest(request,send){
      assert.equal(request.requestId,requests.at(-1));assert.equal(request.headers.Authorization,'Bearer '+sessionToken);
      assert.ok(!JSON.stringify(request).includes('PRIVATE KEY'));calls.push(request.url);
      if(request.method==='GET')return desktopFixture(send,{publisherModels:[{name:'publishers/google/models/gemini-x'}]});
      if(request.url.endsWith(':countTokens'))return desktopFixture(send,{totalTokens:10});
      if(calls.length===4)return desktopFixture(send,{error:{message:'Access denied '+sessionToken}},'application/json',401);
      return desktopFixture(send,geminiEvent(geminiReply('OK ⚓ '+sessionToken)),'text/event-stream');
    },
    async cancelModelRequest(){},
  };
  try {
    assert.deepEqual(Array.from(await model.listModels()),['gemini-x']);
    model.save({model:'gemini-x'});assert.ok(model.configured());
    assert.equal(await model.testMessage('Hello'),'OK ⚓ [redacted]');
    assert.equal((await model.countTokens([{role:'user',content:'test'}])).tokens,10);
    await assert.rejects(model.testMessage('invalid'),e=>e.code==='auth-failed' && !e.message.includes(sessionToken));
    assert.doesNotMatch(JSON.stringify(model.history()),/synthetic-ephemeral-token|synthetic-test-only/);
    assert.equal(new Set(requests).size,4);
    const root='https://europe-west4-aiplatform.googleapis.com/v1/projects/project-fixture/locations/europe-west4/publishers/google/models/gemini-x';
    assert.deepEqual(calls,['https://aiplatform.googleapis.com/v1beta1/publishers/google/models',root+':streamGenerateContent?alt=sse',
      root+':countTokens',root+':streamGenerateContent?alt=sse']);
    for(const vertexServiceAccount of ['bad JSON','{}',JSON.stringify({...JSON.parse(vertexFixture),token_uri:'https://elsewhere.invalid'})]){
      model.save({vertexServiceAccount});assert.equal(model.configured(),false);
      assert.equal(model.tokenCountAvailability().code,'invalid-service-account');
      await assert.rejects(model.connect(),{code:'invalid-service-account'});
    }
    assert.equal(requests.length,4);
  } finally {delete ctx.nijanDesktop;}
});

await test('desktop proxy forwards cancellation by request id, preserves error bodies and respects opt-out',async()=>{
  providerPreset('openai',{protocol:'chat'});
  const cancelled=[];let id;
  let started,done;
  const pending=new Promise(resolve=>{started=resolve;});
  ctx.nijanDesktop={
    async modelRequest(request,send) {
      if (!id) {
        id=request.requestId;started();
        send({type:'headers',status:200,headers:{'content-type':'text/event-stream'}});
        return new Promise(resolve=>{done=resolve;});
      }
      return desktopFixture(send,{error:{message:'deployment missing fixture-provider-secret'}},'application/json',404);
    },
    async cancelModelRequest(requestId){cancelled.push(requestId);done?.({ok:false,code:'cancelled'});},
  };
  try{
    ctx.fetch=()=>assert.fail('desktop proxy unexpectedly fell back to a browser request');
    const run=new AbortController(), reply=model.testMessage('cancel',{signal:run.signal});
    await pending;run.abort();await assert.rejects(reply,{code:'cancelled'});
    assert.deepEqual(cancelled,[id]);assert.equal(model.recordFor(run.signal).status,'cancelled');
    await assert.rejects(model.testMessage('missing'),e=>e.code==='model-not-found' && /404.*deployment missing/.test(e.message) &&
      !e.message.includes('fixture-provider-secret'));
    model.save({useDesktopProxy:false});
    ctx.fetch=async()=>json(fixtureChat('fetched'));
    assert.equal(await model.testMessage('opt out'),'fetched');
  }finally{delete ctx.nijanDesktop;}
});

await test('server and gateway timeouts retain HTTP status and legacy errors with a localized timeout hint',async()=>{
  providerPreset('openai',{protocol:'chat'});
  for (const status of [408,504]) {
    ctx.fetch=async()=>json({error:{message:'gateway busy'}},status);
    await assert.rejects(model.connect(),error=>error.httpStatus===status && error.code==='request-failed' &&
      error.message.includes('HTTP '+status) && /gateway busy.*超时/.test(error.message));
    await assert.rejects(model.testMessage('hello'),error=>error.code==='request-failed' &&
      error.message.includes('HTTP '+status) && /gateway busy.*超时/.test(error.message));
    assert.equal(last().httpStatus,status);
  }
});

await test('M08 selection beyond row 10000 stays in the full live index and bounded metadata cache',async()=>{
  providerPreset('ollama',{key:'',model:'writer-0'});
  const ids=Array.from({length:10001},(_,i)=>'writer-'+i);
  ctx.fetch=async()=>json({data:ids.map(id=>({id,context_length:64000,max_output_tokens:4096}))});
  await model.connect();
  for(const id of ['writer-10000','writer-9999','writer-10000']){
    model.save({model:id});
    assert.deepEqual(Array.from(model.rememberedModels({current:true})),ids);
    assert.equal(model.rememberedModels().length,10000);
    assert.ok(model.rememberedModels().includes(id));
    assert.equal(model.capabilities().context,64000);
    assert.equal(model.capabilities().maxTokens,4096);
    const disk=JSON.parse(storage.get('nijan-model'));
    const rows=disk.profiles.find(row=>row.id===disk.active).models;
    assert.equal(rows.length,10000);
    assert.equal(rows.find(row=>row.id===id).context,64000);
  }
  model.save({providerId:'lmstudio'});
  assert.equal(model.capabilities().context,0);
  assert.deepEqual(Array.from(model.rememberedModels({current:true})),[]);
});

await test('catalog summaries retain every unique ID; old, aborted and failed reads never replace the latest catalog',async()=>{
  providerPreset('openai');
  const ids=Array.from({length:10021},(_,i)=>'fixture-'+i);
  ctx.fetch=async()=>json({data:[...ids.map(id=>({id})),{id:ids[0]}]});
  const summary=await model.fetchModels();
  assert.deepEqual(Array.from(summary.models),ids);assert.equal(summary.selectedModel,'writer');
  assert.equal(model.rememberedModels().length,10000);
  let reply;
  ctx.fetch=()=>new Promise(resolve=>{reply=resolve;});
  const stale=model.connect();
  ctx.fetch=async()=>json({data:[{id:'latest'}]});
  await model.listModels();reply(json({data:[{id:'stale'}]}));await assert.rejects(stale,/配置已变化/);
  const cancel=new AbortController();
  ctx.fetch=async()=>{cancel.abort();return json({data:[{id:'cancelled'}]});};
  await assert.rejects(model.connect({signal:cancel.signal}),{code:'cancelled'});
  ctx.fetch=async()=>{throw new TypeError('Failed to fetch');};
  await assert.rejects(model.connect(),{code:'cors'});
  for(const [status,code] of [[401,'auth-failed'],[403,'auth-failed'],[404,'model-not-found'],[405,'protocol-error']]){
    ctx.fetch=async()=>json({error:{message:'denied'}},status);
    await assert.rejects(model.connect(),{code});
  }
  for(const value of [{bad:'shape'},null,{error:'invalid',data:[]}]){
    ctx.fetch=async()=>json(value);
    await assert.rejects(model.connect(),{code:'protocol-error'});
  }
  await withClock(async({advance})=>{
    ctx.fetch=async(_url,{signal})=>new Promise((_ok,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));
    const timed=assert.rejects(model.connect(),{code:'timeout'});
    await advance(20001);await timed;
  });
  assert.deepEqual(Array.from(model.rememberedModels()),['latest']);
});

await test('C10: Chat and Responses capture the arrived stop reason before classifying a refusal',async()=>{
  const chat={choices:[{message:{refusal:'Cannot complete'},finish_reason:'content_filter'}]};
  const responses={status:'incomplete',incomplete_details:{reason:'content_filter'},
    output:[{type:'message',content:[{type:'refusal',refusal:'Cannot complete'}]}]};
  for(const [protocol,snapshot,refusal,terminal] of [
    ['chat',chat,{choices:[{delta:{refusal:'Cannot complete'}}]},{choices:[{finish_reason:'content_filter'}]}],
    ['responses',responses,{type:'response.refusal.delta',delta:'Cannot complete'},
      {type:'response.incomplete',response:{status:'incomplete',incomplete_details:{reason:'content_filter'}}}],
  ]){
    model.save({protocol});
    const together=protocol==='chat'?chat:{type:'response.incomplete',response:responses};
    for(const response of [json(snapshot),stream([together]),stream([refusal,terminal]),stream([terminal])]){
      ctx.fetch=async()=>response;
      await assert.rejects(model.runTask('create:memory',{brief:'test'}),{code:'safety-blocked'});
      assert.equal(last().stopReason,'content_filter');
      assert.equal(last().errorCode,'safety-blocked');
      assert.equal(last().recovery,undefined);
    }
    ctx.fetch=async()=>stream([refusal]);
    await assert.rejects(model.runTask('create:memory',{brief:'test'}),{code:'safety-blocked'});
    assert.equal(last().stopReason,undefined,'a missing terminal frame cannot supply a reason');
    ctx.fetch=async()=>{throw new TypeError('Failed to fetch');};
    await assert.rejects(model.runTask('create:memory',{brief:'test'}),e=>e.code!=='safety-blocked');
    assert.equal(last().stopReason,undefined);
  }
});
console.log(`${count} model transport checks passed`);
