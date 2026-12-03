// Native SillyTavern + a loopback OpenAI-compatible fixture. Only committed ST
// source, installed npm modules, bundled default data and synthetic chats are used.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { cp, mkdir, mkdtemp, open, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { client, debugPort, until } from './smoke-chromium.mjs';
import { browserDownloads } from './smoke-browser-downloads.mjs';
import { cardSyncFixture } from './smoke-card-sync.mjs';
import { startTestTavern } from './smoke-test-tavern.mjs';
import '../js/story-turn.js';

const checkout = (process.argv[2] === '--st-source' ? process.argv[3] : process.argv[2]) || process.env.QUILVORI_ST_TEST_CHECKOUT;
if (!checkout) throw Error('Pass a SillyTavern checkout with installed dependencies, or set QUILVORI_ST_TEST_CHECKOUT.');
const root = fileURLToPath(new URL('../', import.meta.url));
const chrome = process.env.CHROME_BIN || (process.platform === 'win32'
  ? path.join(process.env.ProgramFiles, 'Google', 'Chrome', 'Application', 'chrome.exe')
  : process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : 'google-chrome');
const world = 'Quilvori story acceptance';
const avatar = 'Quilvori acceptance guide.png', speaker = 'Quilvori harbor guide';
const give = 'Hand over the letter.', burn = 'Burn the letter.', secret = 'The captain is alive on the northern breakwater.';
const nativeEntry = {
  uid: 0, key: [], keysecondary: [], comment: 'Captain', content: secret, constant: true, selective: false,
  disable: true, order: 100, position: 0, probability: 100, useProbability: true,
  extensions: { quilvori_story: { version: 1, id: 'story-fixture', speaker, reveal: give, alternative: burn }, quilvori_story_enabled: true },
};

async function provider() {
  const requests = [], held = new Set();
  let hold = false;
  const http = createServer(async (req, res) => {
    if (req.url === '/v1/models') {
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ data: [{ id: 'fixture-model' }] }));
      return;
    }
    if (req.url !== '/v1/chat/completions' || req.method !== 'POST') { res.writeHead(404).end(); return; }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    requests.push(payload);
    const index = requests.length, answer = 'Synthetic native answer ' + index + '.';
    if (hold) {
      hold = false; held.add(res);
      res.on('close', () => held.delete(res));
      return;
    }
    if (payload.stream) {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
      res.write('data: ' + JSON.stringify({ id: String(index), choices: [{ index: 0, delta: { content: answer }, finish_reason: null }] }) + '\n\n');
      res.end('data: ' + JSON.stringify({ id: String(index), choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }) + '\n\ndata: [DONE]\n\n');
    } else {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ id: String(index), object: 'chat.completion', choices: [
        { index: 0, message: { role: 'assistant', content: answer }, finish_reason: 'stop' },
      ] }));
    }
  });
  http.listen(0, '127.0.0.1'); await once(http, 'listening');
  return { url: 'http://127.0.0.1:' + http.address().port + '/v1', requests, holdNext() { hold = true; },
    release() { for (const response of held) response.destroy(); held.clear(); },
    async close() { this.release(); http.closeAllConnections(); await new Promise(ok => http.close(ok)); } };
}

async function launch(scratch, origin) {
  const port = await debugPort(), downloads = path.join(scratch, 'downloads');
  await mkdir(downloads, { recursive: true });
  const log = await open(path.join(scratch, 'story-browser.log'), 'a');
  const proc = spawn(chrome, ['--headless=new','--no-first-run','--no-default-browser-check','--disable-gpu',
    '--disable-background-networking', '--user-data-dir=' + path.join(scratch, 'story-browser'),
    '--remote-debugging-port=' + port, origin], { stdio: ['ignore', log.fd, log.fd], windowsHide: true });
  let error;
  proc.on('error', err => { error = err; });
  await log.close();
  const exit = new Promise(ok => { proc.once('exit', ok); proc.once('error', ok); });
  let tab;
  async function close() {
    if (tab) { await tab.send('Browser.close').catch(() => {}); tab.socket.close(); }
    if (proc.exitCode === null && proc.signalCode === null) proc.kill();
    await Promise.race([exit, sleep(4000, undefined, { ref: false })]);
    if (proc.exitCode === null && proc.signalCode === null) proc.kill('SIGKILL');
  }
  try {
    const target = await until(async () => {
      if (error) throw error;
      if (proc.exitCode !== null) throw Error('Browser exited with code ' + proc.exitCode);
      const response = await fetch('http://127.0.0.1:' + port + '/json/list').catch(() => null);
      return response?.ok && (await response.json()).find(t => t.type === 'page' && new URL(t.url).origin === origin);
    }, 'isolated Chrome');
    const transfers = browserDownloads(downloads);
    tab = await client(target.webSocketDebuggerUrl, transfers);
    await tab.send('Browser.setDownloadBehavior', { behavior: 'allowAndName', downloadPath: downloads, eventsEnabled: true });
    await until(() => tab.evaluate(() => {
      if (!window.jQuery?._data(document.getElementById('world_editor_select'), 'events')?.change?.length) return false;
      const c = window.SillyTavern?.getContext?.();
      return c?.eventSource?.autoFireLastArgs?.has(c.eventTypes.APP_READY);
    }), 'SillyTavern and its bundled extensions', 75000);
    return { tab, transfers, close };
  } catch (err) { await close(); throw err; }
}

async function configure(tab, url) {
  await tab.evaluate(async (avatar, url, world) => {
    const c = window.SillyTavern.getContext();
    const ix = c.characters.findIndex(ch => ch.avatar === avatar);
    if (ix < 0) throw Error('The synthetic character is missing');
    c.powerUserSettings.world_import_dialog = false;
    await c.selectCharacterById(ix);
    const wi = await import('/scripts/world-info.js');
    wi.updateWorldInfoSettings({ world_info_depth: 4, world_info_min_activations: 0, world_info_budget: 100, world_info_budget_cap: 2048 }, [world]);
    await c.eventSource.emit(c.eventTypes.WORLDINFO_SETTINGS_UPDATED);
    const app = await import('/script.js'), { oai_settings: settings } = await import('/scripts/openai.js');
    app.changeMainAPI('openai');
    Object.assign(settings, { chat_completion_source: 'custom', custom_url: url, custom_model: 'fixture-model',
      stream_openai: false, send_if_empty: '', n: 1, custom_include_body: '', custom_include_headers: '' });
    app.setOnlineStatus('fixture-model');
  }, avatar, url, world);
}

const choose = (tab, choice) => tab.evaluate(value => {
  const button = document.querySelector('#quilvori-story-actions [data-qs-choice="' + value + '"]');
  if (!button || button.disabled) throw Error('Story choice is unavailable: ' + value);
  button.click();
}, choice);
const talk = (tab, type) => tab.evaluate(type => window.SillyTavern.getContext().generate(type, { automatic_trigger: true }), type);
const data = tab => tab.evaluate(() => {
  const c = window.SillyTavern.getContext(); return { name: c.getCurrentChatId(), chat: c.chat };
});
async function completed(tab, number) {
  return until(async () => {
    const state = await data(tab), last = state.chat.at(-1);
    if (last?.mes !== 'Synthetic native answer ' + number + '.' || !last.extra?.quilvori_story_trace) return;
    const available = await tab.evaluate(async index => {
      const app = await import('/script.js');
      const button = document.querySelector('#chat .mes[mesid="' + index + '"] [data-qs-replay]');
      return button && !button.disabled && !app.is_send_press && !app.isChatSaving;
    }, state.chat.length - 1);
    if (available) return state;
  }, 'captured native answer ' + number);
}
async function readDownload(browser, index) {
  const { tab, transfers } = browser;
  await tab.evaluate(index => {
    const button = document.querySelector('#chat .mes[mesid="' + index + '"] [data-qs-trace]');
    if (!button) throw Error('No receipt action');
    button.click();
  }, index);
  return TAStoryTurn.read(JSON.parse(await readFile(await transfers.nextPath('quilvori-story-turn-' + (index + 1) + '.json'), 'utf8')));
}
const selected = trace => trace.entries.find(row => row.ruleId === nativeEntry.extensions.quilvori_story.id);
const payloadHasSecret = data => data.messages.some(row => typeof row.content === 'string' && row.content.includes(secret));
async function cycle(server, browser, mock) {
  const { tab } = browser;
  await configure(tab, mock.url);
  await until(() => tab.evaluate(() => !!document.querySelector('#quilvori-story-actions [data-qs-choice="reveal"]')), 'story choices');
  const firstIndex = (await data(tab)).chat.length - 1;
  const old = await readDownload(browser, firstIndex);
  assert.equal(old.origin, 'reconstructed');
  assert.equal(selected(old).injection, 'unverified');
  await tab.evaluate(async () => { const c = window.SillyTavern.getContext(); await c.generate('normal', {}, true); });
  assert.equal(mock.requests.length, 0, 'A dry run must not call the model');
  await choose(tab, 'reveal');
  const first = await completed(tab, 1), replyIndex = first.chat.length - 1;
  assert.equal(first.chat[replyIndex - 1].extra.quilvori_story_event.choice, 'reveal');
  const originalTrace = await readDownload(browser, replyIndex);
  assert.equal(originalTrace.origin, 'captured'); assert.equal(originalTrace.historyStatus, 'captured');
  assert.equal(selected(originalTrace).injection, 'confirmed'); assert.equal(selected(originalTrace).evidence, secret);
  assert.equal(payloadHasSecret(mock.requests[0]), true);
  console.log('Captured the actual outgoing body and attached the receipt to the native response.');

  // A plain text look-alike is insufficient. Replay a real branch from the same
  // greeting, before the author-approved player choice entered the history.
  const forkBeforeChoice = () => tab.evaluate(async (name, index) => {
    const c = window.SillyTavern.getContext(); await c.openCharacterChat(name);
    return (await import('/scripts/bookmarks.js')).branchChat(index);
  }, first.name, replyIndex - 2);
  await forkBeforeChoice();
  await tab.evaluate(async value => {
    await (await import('/script.js')).sendMessageAsUser(value);
  }, give);
  await talk(tab, 'normal');
  const typed = await completed(tab, 2);
  assert.equal(selected(await readDownload(browser, typed.chat.length - 1)).status, 'locked');
  assert.equal(payloadHasSecret(mock.requests[1]), false);
  await forkBeforeChoice();
  await choose(tab, 'alternative');
  const alternate = await completed(tab, 3);
  assert.equal(alternate.chat.at(-2).extra.quilvori_story_event.choice, 'alternative');
  assert.equal(selected(await readDownload(browser, alternate.chat.length - 1)).injection, 'not-injected');
  assert.equal(payloadHasSecret(mock.requests[2]), false);
  assert.notEqual(alternate.name, first.name);

  await tab.evaluate(name => window.SillyTavern.getContext().openCharacterChat(name), first.name);
  await tab.evaluate(index => document.querySelector('#chat .mes[mesid="' + index + '"] [data-qs-replay]').click(), replyIndex);
  const replay = await completed(tab, 4);
  assert.notEqual(replay.name, first.name); assert.equal(replay.chat.length, first.chat.length);
  assert.equal(selected(await readDownload(browser, replyIndex)).injection, 'confirmed');
  assert.equal((await server.readChat(avatar, first.name)).at(-1).mes, first.chat.at(-1).mes);
  assert.equal(payloadHasSecret(mock.requests[3]), true);
  console.log('Player text, explicit choices and independent replay branches produce the expected context.');

  // Test real edit/commit controls, saving and native regenerate; an old
  // marker survives in extra, but may not authorize edited message text.
  await tab.evaluate(index => document.querySelector('#chat .mes[mesid="' + index + '"] .mes_edit').click(), replyIndex - 1);
  await until(() => tab.evaluate(() => !!document.getElementById('curEditTextarea')), 'SillyTavern message editor');
  await tab.evaluate(index => {
    const text = document.getElementById('curEditTextarea'); text.value = 'I leave the letter unopened.';
    text.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('#chat .mes[mesid="' + index + '"] .mes_edit_done').click();
  }, replyIndex - 1);
  await until(() => tab.evaluate(() => !document.getElementById('curEditTextarea')), 'message edit to finish');
  const stale = await readDownload(browser, replyIndex);
  assert.equal(stale.origin, 'captured'); assert.equal(stale.historyStatus, 'changed');
  await talk(tab, 'regenerate');
  assert.equal(selected(await readDownload(browser, (await completed(tab, 5)).chat.length - 1)).status, 'locked');
  assert.equal(payloadHasSecret(mock.requests[4]), false);
  await tab.evaluate(async (name, index) => {
    const c = window.SillyTavern.getContext(); await c.openCharacterChat(name);
    await (await import('/scripts/bookmarks.js')).branchChat(index);
    await c.deleteMessage(index - 1);
  }, first.name, replyIndex);
  await talk(tab, 'regenerate'); const deleted = await completed(tab, 6);
  assert.equal(selected(await readDownload(browser, deleted.chat.length - 1)).status, 'locked');
  assert.equal(payloadHasSecret(mock.requests[5]), false);

  await tab.evaluate(name => window.SillyTavern.getContext().openCharacterChat(name), first.name);
  await tab.evaluate(async () => {
    const wi = await import('/scripts/world-info.js'); wi.updateWorldInfoSettings({ world_info_budget_cap: 1 });
    const { oai_settings } = await import('/scripts/openai.js'); oai_settings.stream_openai = true;
    const c = window.SillyTavern.getContext();
    await c.swipe.to(null, 'right', { source: 'slash_command', forceDuration: 0 });
  });
  const swiped = await completed(tab, 7);
  assert.equal(swiped.chat[replyIndex].swipe_id, 1);
  const budget = await readDownload(browser, replyIndex);
  assert.equal(selected(budget).status, 'eligible'); assert.equal(selected(budget).injection, 'not-injected');
  assert.equal(selected(budget).reason, 'budget');
  assert.equal(payloadHasSecret(mock.requests[6]), false);
  await tab.evaluate(async () => {
    await window.SillyTavern.getContext().swipe.to(null, 'left', { source: 'slash_command', forceDuration: 0 });
  });
  const previous = await readDownload(browser, replyIndex);
  assert.equal(previous.swipe, 0); assert.equal(selected(previous).injection, 'confirmed');
  // ST debounces saving selected swipes. Reopening a chat explicitly cancels
  // the pending save, so wait for the native file before exercising navigation.
  await until(async () => (await server.readChat(avatar, first.name)).at(-1).swipe_id === 0, 'original swipe selection to reach disk');
  console.log('Editing, deleting, regeneration, a budget-limited streaming swipe and returning to the original all passed.');

  mock.holdNext();
  // Abort while the provider has the native request in hand, then retry in a
  // fresh branch. The canceled generation must never inherit a completed receipt.
  await tab.evaluate(async (name, index) => {
    const c = window.SillyTavern.getContext(); await c.openCharacterChat(name);
    await (await import('/scripts/bookmarks.js')).branchChat(index - 1);
    (await import('/scripts/world-info.js')).updateWorldInfoSettings({ world_info_budget_cap: 2048 });
    (await import('/scripts/openai.js')).oai_settings.stream_openai = false;
    window.storyTestCancel = c.generate('normal', { automatic_trigger: true }).catch(() => {});
  }, first.name, replyIndex);
  await until(() => mock.requests.length === 8, 'provider to receive the generation being canceled');
  await tab.evaluate(async () => { const c = window.SillyTavern.getContext(); c.stopGeneration(); await window.storyTestCancel; });
  mock.release();
  const canceled = await data(tab);
  assert.ok(!canceled.chat.some(row => row.extra?.quilvori_story_trace), 'Canceled attempt wrote a receipt');
  await talk(tab, 'normal'); const retried = await completed(tab, 9);
  assert.equal(selected(await readDownload(browser, retried.chat.length - 1)).injection, 'confirmed');
  return { original: first.name, alternate: alternate.name, replyIndex, originalReply: first.chat.at(-1).mes };
}

async function verifyInjectionSources(browser, mock) {
  const {tab}=browser;
  const outlet='QuilvoriUnusedAcceptanceOutlet', persona='Persona-only quotation: '+secret;
  async function configureSource(position,content,personaText,format='{0}',squash=false) {
    await tab.evaluate(async (world,position,content,outlet,personaText,format,squash)=>{
      const wi=await import('/scripts/world-info.js'),book=await wi.loadWorldInfo(world);
      Object.assign(book.entries[0],{position,content,outletName:outlet});
      await wi.saveWorldInfo(world,book,true);
      const ctx=window.SillyTavern.getContext(),{persona_description_positions}=await import('/scripts/power-user.js');
      Object.assign(ctx.powerUserSettings,{persona_description:personaText,persona_description_position:persona_description_positions.IN_PROMPT});
      Object.assign(ctx.chatCompletionSettings,{wi_format:format,squash_system_messages:squash});
    },world,position,content,outlet,personaText,format,squash);
  }
  async function check(needle,occurrences,verdict){
    const number=mock.requests.length+1;
    await talk(tab,'normal');
    const reply=await completed(tab,number),row=selected(await readDownload(browser,reply.chat.length-1));
    const parts=mock.requests.at(-1).messages.flatMap(m=>typeof m.content==='string'?[m.content]:[]);
    assert.equal(parts.reduce((sum,s)=>sum+s.split(needle).length-1,0),occurrences);
    assert.deepEqual([row.status,row.activation,row.injection,row.evidence],['eligible','activated',verdict,verdict==='confirmed'?needle:'']);
    return parts;
  }
  await configureSource(7,secret,'');
  await check(secret,0,'unverified');
  await configureSource(7,secret,persona);
  assert.ok((await check(secret,1,'unverified')).some(s=>s.includes(persona)));
  await configureSource(0,secret,persona);
  await check(secret,2,'confirmed');
  const earlierProof=await tab.evaluate(async()=>{
    const ctx=window.SillyTavern.getContext(),chat=ctx.chat.slice(),index=chat.length-1;
    chat[index]=structuredClone(chat[index]);
    const companion=await import('/scripts/extensions/third-party/quilvori-story/trace.js');
    delete chat[index].extra[companion.TRACE].evidenceSource;
    return companion.exportTurn({chat},index,[],'').entries[0];
  });
  assert.deepEqual([earlierProof.injection,earlierProof.evidence,earlierProof.legacyExcerpt],['unverified','',secret]);
  await tab.evaluate(needle=>{
    const ctx=window.SillyTavern.getContext();
    ctx.eventSource.once(ctx.eventTypes.CHAT_COMPLETION_SETTINGS_READY,request=>{
      const direct=request.messages.find(m=>m.content===needle);
      if (!direct) throw Error('Missing direct WI slot in the fixture');
      request.messages=request.messages.filter(m=>m!==direct);
    });
  },secret);
  assert.ok((await check(secret,1,'unverified')).some(s=>s.includes(persona)));
  await configureSource(0,secret,'',secret);
  await check(secret,1,'unverified'); // A fixed WI template can replace the actual entry with identical text.
  const expanded='Navigator '+speaker+' signed the charter.';
  await configureSource(1,'Navigator {{char}} signed the charter.','');
  await check(expanded,1,'confirmed');
  await configureSource(1,'Navigator {{char}} signed the charter.','','{0}',true);
  await check(expanded,1,'unverified');
  await configureSource(0,secret,persona);
  await tab.evaluate(async()=>{
    const ctx=window.SillyTavern.getContext(),{regex_placement}=await import('/scripts/extensions/regex/engine.js');
    (ctx.extensionSettings.regex ||= []).push({id:'synthetic-wi-edit',scriptName:'Southern route',findRegex:'/northern/g',
      replaceString:'southern',placement:[regex_placement.WORLD_INFO],promptOnly:true,substituteRegex:0,trimStrings:[]});
  });
  const regexText=await check(secret,1,'unverified');
  assert.ok(regexText.some(s=>s.includes(secret.replace('northern','southern'))));
  await tab.evaluate(()=>{const s=window.SillyTavern.getContext().extensionSettings;s.regex=s.regex.filter(r=>r.id!=='synthetic-wi-edit');});
  await configureSource(0,secret,'');
  console.log('Native unused outlets, persona duplicates, direct WI slots, late removal, fixed templates, expanded macros, WI regex and squashed messages retained their correct provenance.');
}

const scratch = await mkdtemp(path.join(os.tmpdir(), 'quilvori-story-native-'));
let server, browser, mock, passed = false;
try {
  mock = await provider(); server = await startTestTavern(checkout, scratch);
  await cardSyncFixture({ scratch, profile: path.join(scratch, 'workshop-profile'), web: true, tavern: server });
  const directory = path.dirname(server.worlds), settings = path.join(directory, 'settings.json');
  const prefs = JSON.parse(await readFile(settings, 'utf8')); prefs.firstRun = false;
  await writeFile(settings, JSON.stringify(prefs));
  await cp(path.join(root, 'extensions', 'quilvori-story'), path.join(directory, 'extensions', 'quilvori-story'), { recursive: true });
  await server.write(world, { name: world, entries: {0: nativeEntry} });
  browser = await launch(scratch, server.origin);
  const expected = await cycle(server, browser, mock);
  await verifyInjectionSources(browser,mock);
  const completedRequests=mock.requests.length;
  await browser.close(); browser = null; await server.close(); server = null;
  server = await startTestTavern(checkout, scratch, { reuse: true });
  browser = await launch(scratch, server.origin); await configure(browser.tab, mock.url);
  await browser.tab.evaluate(name => window.SillyTavern.getContext().openCharacterChat(name), expected.original);
  const restored = await readDownload(browser, expected.replyIndex);
  assert.equal(restored.reply, expected.originalReply); assert.equal(selected(restored).injection, 'confirmed');
  await browser.tab.evaluate(name => window.SillyTavern.getContext().openCharacterChat(name), expected.alternate);
  assert.equal(selected(await readDownload(browser, expected.replyIndex)).injection, 'not-injected');
  assert.equal(mock.requests.length, completedRequests);
  passed = true;
  console.log('Verified cold server/browser restart, per-branch storage, canceled retry and Quilvori receipt import.');
} finally {
  if (browser) await browser.close();
  if (server) await server.close();
  if (mock) await mock.close();
  if (passed) {
    const target = await realpath(scratch);
    assert.equal(path.dirname(target), await realpath(os.tmpdir()));
    assert.ok(path.basename(target).startsWith('quilvori-story-native-'));
    await rm(target, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 });
  } else console.error('Synthetic fixture and diagnostics: ' + scratch);
}
