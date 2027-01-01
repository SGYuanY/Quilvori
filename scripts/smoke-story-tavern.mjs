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
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';
import { client, debugPort, until } from './smoke-chromium.mjs';
import { browserDownloads } from './smoke-browser-downloads.mjs';
import { cardSyncFixture } from './smoke-card-sync.mjs';
import { startTestTavern } from './smoke-test-tavern.mjs';
import { supportsTavern } from './smoke-first-card-tavern.mjs';
import { validateAnonymousReceipt } from '../extensions/quilvori-story/preset-diagnostics.js';
import store from '../js/store.js';
import merge from '../js/st-sync-merge.js';
import pack from '../js/st-pack.js';
import bundle from '../js/st-bundle.js';
import '../js/formats.js';
import '../js/story-turn.js';

const checkout = (process.argv[2] === '--st-source' ? process.argv[3] : process.argv[2]) || process.env.QUILVORI_ST_TEST_CHECKOUT;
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
  let hold = false, nextAnswer;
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
    const index = requests.length, answer = nextAnswer ?? 'Synthetic native answer ' + index + '.';
    nextAnswer = undefined;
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
    answerNext(text) { nextAnswer = text; },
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

// Import a real v1 document through the extension dialog. Use a different
// sprite folder so the native /expression-set command can only succeed if
// expressionOverrides is actually consumed for this character.
const guest = 'Quilvori Sprite Guest', custom = 'harborwave', folder = 'Quilvori Harbor 海';
// Sorting before Default reproduces ST's first-option color picker behavior.
const replySet = '000 Quilvori Harbor Signals', replyLabel = 'Raise the harbor flag';
function seedExpressionSettings(prefs) {
  const ext = prefs.extension_settings;
  ext.expressions = { ...ext.expressions, api: 99, custom: ['priorwave'], filterAvailable: true, fallback_expression: 'neutral' };
  ext.expressionOverrides = [{ name: 'Other guest', path: 'Original' }];
  ext.quickReplyV2 = {
    isEnabled: false, config: { setList: [{ set: 'Default', isVisible: true }] },
    characterConfigs: { [avatar]: { setList: [{ set: 'Default', isVisible: false }] } },
  };
}
async function stickerDocument(server) {
  const image = TAPng.portraitBytes(await readFile(path.join(server.cards, avatar)));
  const dataUrl = 'data:image/png;base64,' + Buffer.from(image).toString('base64');
  const stickers = [{ name: 'joy.png', dataUrl }, { name: custom + '-1.png', dataUrl }];
  const card = TAFormats.characterToCard({ id: 0, name: guest, description: 'A harbor guest.', first_mes: 'At the quay.' });
  const files = [{ path: 'characters/' + guest + '.png', bytes: TAPng.embedChara(image, JSON.stringify(card)) },
    ...stickers.map(({ name }) => ({ path: 'characters/' + folder + '/' + name, bytes: image }))];
  const workshop = { TAUI: {}, TAFormats, TAStore: store, TAStBundle: bundle, TAStSyncMerge: merge };
  runInNewContext(await readFile(path.join(root, 'js/work-editor-tools.js'), 'utf8'), workshop);
  const { tags, ...rule } = workshop.TAWorkEditorTools.stickerRule(folder, stickers);
  assert.equal(tags.length, 2);
  const regex = TAFormats.regexToExport([{ ...rule, id: 'quilvori-sticker-smoke', scriptName: 'Harbor stickers' }]);
  const quickReplySets = [TAFormats.qrToExport({ id: 0, name: replySet,
    replies: [{ id: 0, label: replyLabel, message: 'Raise the flag.' }] })];
  return pack.serialize({ files, regex, quickReplySets,
    expressionConfig: { customLabels: merge.deriveCustomExpressions(stickers.map(row => row.name)),
      folderOverride: folder, fallbackExpression: custom, filterAvailable: false },
    quickReplyBindings: { enableExtension: true, sets: [replySet] } });
}

async function capturePack(tab, name) {
  const directory = process.env.QUILVORI_STORY_SAMPLE_DIR;
  if (!directory) return;
  await mkdir(directory, { recursive: true });
  await tab.evaluate(async () => {
    await document.fonts.ready;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  const { data } = await tab.send('Page.captureScreenshot', { format: 'png' });
  await writeFile(path.join(directory, name + '.png'), Buffer.from(data, 'base64'));
}

async function importStickerPack(server, { tab }) {
  const source = await stickerDocument(server);
  const review = async () => {
    assert.ok(await tab.evaluate(text => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([text], 'Harbor.quilvori-st.json', { type: 'application/json' }));
      return !document.body.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }));
    }, source));
    return until(() => tab.evaluate(() => {
      const dialog = document.querySelector('#quilvori-pack[open]');
      if (!dialog || dialog.querySelector('footer button:last-child').hidden) return false;
      return Array.from(dialog.querySelectorAll('.qs-pack-row'), row => ({
        name: row.textContent, kind: row.dataset.kind, state: row.querySelector('[data-state]')?.dataset.state,
        selected: row.querySelector('input').checked,
      }));
    }), 'native expression pack preview');
  };
  await tab.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 980, deviceScaleFactor: 1, mobile: false });
  const selectedEditor = () => tab.evaluate(() => window.quickReplyApi.settingsUi.currentSet.value);
  const priorEditor = await selectedEditor();
  assert.ok(priorEditor && priorEditor !== replySet);
  const rows = await review();
  await capturePack(tab, 'companion-preview');
  assert.deepEqual(rows.map(row => row.kind).sort(), ['character', 'expression', 'expression', 'quick', 'regex',
    'customLabel', 'folderOverride', 'filterAvailable', 'fallbackExpression', 'quickReplySet', 'enableExtension'].sort());
  assert.ok(rows.some(row => row.name.includes(folder)) && rows.some(row => row.name.includes(custom)));
  assert.ok(rows.filter(row => row.name.includes(replySet)).length >= 2, JSON.stringify(rows));
  assert.ok(rows.every(row => row.state && (row.selected || row.state === 'unchanged')), JSON.stringify(rows));
  await tab.evaluate(() => document.querySelector('#quilvori-pack footer button:last-child').click());
  const status = await until(() => tab.evaluate(() => {
    const el = document.querySelector('#quilvori-pack');
    if (!el.querySelector('footer button:last-child').hidden || el.querySelector('footer button').disabled) return false;
    const receipt = el.querySelector('[role=status]');
    return { text: receipt.textContent, errors: [...receipt.querySelectorAll('.qs-pack-issue')].map(n => n.textContent) };
  }), 'native expression pack receipt');
  await capturePack(tab, 'companion-receipt');
  assert.deepEqual(status.errors, [], status.text);
  assert.equal(await selectedEditor(), priorEditor, 'must not reselect or implicitly save the first set');
  assert.equal(await tab.evaluate(name => window.quickReplyApi.getSetByName(name).color, replySet), 'transparent');
  const applied = await tab.evaluate(() => document.querySelectorAll('#quilvori-pack [data-state="packApplied"]').length);
  assert.equal(applied, rows.filter(row => row.selected).length, status.text);
  await tab.evaluate(() => document.querySelector('#quilvori-pack footer button').click());
  await until(() => tab.evaluate(() => !document.querySelector('#quilvori-pack')), 'close expression pack receipt');
  const again = await review();
  assert.ok(again.every(row => row.state === 'unchanged' && !row.selected), JSON.stringify(again));
  await tab.evaluate(() => document.querySelector('#quilvori-pack footer button').click());
  console.log('Native companion imported the card, two sprites, display regex, quick replies and settings. Repeat preview was unchanged.');
}

async function verifyExpressions(server, { tab }) {
  const file = guest + '.png';
  await tab.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 940, deviceScaleFactor: 1, mobile: false });
  const disk = JSON.parse(await readFile(path.join(path.dirname(server.worlds), 'settings.json'), 'utf8')).extension_settings;
  assert.equal(disk.expressions.api, 99);
  assert.deepEqual(disk.expressions.custom.slice().sort(), [custom, 'priorwave'].sort());
  assert.equal(disk.expressions.filterAvailable, false);
  assert.equal(disk.expressions.fallback_expression, custom);
  assert.deepEqual(disk.expressionOverrides, [{ name: 'Other guest', path: 'Original' }, { name: guest, path: folder }]);
  assert.equal(disk.quickReplyV2.isEnabled, true);
  assert.deepEqual(disk.quickReplyV2.config.setList, [{ set: 'Default', isVisible: true }]);
  assert.deepEqual(disk.quickReplyV2.characterConfigs[avatar].setList, [{ set: 'Default', isVisible: false }]);
  assert.deepEqual(disk.quickReplyV2.characterConfigs[file].setList, [{ set: replySet, isVisible: true }]);
  assert.ok(!Object.hasOwn(disk.quickReplyV2.characterConfigs, guest));
  const native = await tab.evaluate(async (file, label, folder) => {
    const ctx = window.SillyTavern.getContext();
    const index = ctx.characters.findIndex(row => row.avatar === file);
    if (index < 0) throw Error('Imported expression card not found');
    await ctx.selectCharacterById(index);
    const { getExpressionsList } = await import('/scripts/extensions/expressions/index.js');
    const { getRegexedString } = await import('/scripts/extensions/regex/engine.js');
    const labels = await getExpressionsList();
    const sprites = await (await fetch('/api/sprites/get?name=' + encodeURIComponent(folder))).json();
    const text = '[表情:joy] / [sticker:' + label + ']';
    const markdown = getRegexedString(text, 2, { isMarkdown: true });
    const prompt = getRegexedString(text, 2, { isPrompt: true });
    return { registered: labels.includes(label), sprites: sprites.map(row => row.label).sort(), text, markdown, prompt };
  }, file, custom, folder);
  assert.ok(native.registered);
  assert.deepEqual(native.sprites, [custom, 'joy'].sort());
  assert.equal(native.prompt, native.text);
  const prefix = '/characters/' + encodeURIComponent(folder) + '/';
  assert.ok(native.markdown.includes('src="' + prefix + 'joy.png"') &&
    native.markdown.includes('src="' + prefix + encodeURIComponent(custom + '-1.png') + '"'), native.markdown);
  for (const [label, filename] of [['joy', 'joy.png'], [custom, custom + '-1.png']]) {
    await until(() => tab.evaluate(() => !document.querySelector('.expression-animating')), 'previous sprite transition');
    await tab.evaluate(async label => {
      const command = await window.SillyTavern.getContext().executeSlashCommandsWithOptions('/expression-set ' + label);
      if (command?.isError) throw Error('Native expression selection failed');
    }, label);
    const real = await until(() => tab.evaluate((label, name) => {
      const image = document.querySelector('#expression-image');
      const button = [...document.querySelectorAll('#qr--bar .qr--button-label')].find(node => node.textContent === name);
      const visible = el => el?.getClientRects().length && el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
      if (!image?.naturalWidth || image.dataset.expression !== label || !visible(image) || !visible(button)) return false;
      const qr = window.quickReplyApi.settings;
      return { path: new URL(image.src).pathname, active: qr.isEnabled,
        sets: qr.charConfig.setList.map(link => [link.set.name, link.isVisible]) };
    }, label, replyLabel), 'visible native sprite ' + label + ' and character Quick Reply button');
    assert.deepEqual(real, { path: prefix + encodeURIComponent(filename), active: true, sets: [[replySet, true]] });
  }
  await capturePack(tab, 'native-character');
  console.log('Verified actual /expression-set image, visible character Quick Reply, display-only sticker regex and preserved global settings.');
}

// Run the same shipped UI and disk assertions against ST and the isolated
// Chrome fixture. Only the generation driver differs between the two.
async function verifyCompanion({ tab, transfers }, driver) {
  const identifier = 'quilvori-diag-block-canary', name = 'Quilvori diagnostic preset canary';
  const prompt = 'Private instruction canary', response = 'Private response canary 心头一紧。';
  const user = 'Private user canary 瞳孔骤缩。';
  const click = selector => tab.evaluate(selector => {
    const el = document.querySelector(selector);
    if (!el || el.matches(':disabled') || el.hidden) throw Error('Unavailable control ' + selector);
    el.click();
  }, selector);
  const waitFor = selector => until(() => tab.evaluate(selector => !!document.querySelector(selector), selector), selector);
  const toggle = async (key, id) => {
    const selector = '#quilvori-module-settings [data-qs-module="' + key + '"]';
    await waitFor(selector + ':checked');
    await click(selector);
    assert.equal(await tab.evaluate(id => !!document.querySelector(id + '-settings,' + id + '-wand,' + id), id), false);
    await click(selector);
    await waitFor(id + '-wand');
    await waitFor(id + '-settings');
  };
  const diag = '#quilvori-preset-diag', drawer = '#quilvori-preset-drawer', radar = '#quilvori-cliche-radar';
  for (const [key, id] of [['presetDrawer', drawer], ['clicheRadar', radar], ['presetDiagnostics', diag]]) {
    await toggle(key, id);
  }
  const selection = () => tab.evaluate(() => {
    const c = SillyTavern.getContext(), live = c.chatCompletionSettings;
    return { name: c.getPresetManager('openai').getSelectedPresetName(), prompts: live.prompts, order: live.prompt_order };
  });
  const disk = name => tab.evaluate(async name => {
    const ctx = SillyTavern.getContext();
    const res = await fetch('/api/settings/get', { method: 'POST', headers: ctx.getRequestHeaders(), body: '{}' });
    if (!res.ok) throw Error('Cannot verify saved preset');
    const { openai_setting_names: names, openai_settings: presets } = await res.json();
    const item = presets[names.indexOf(name)];
    return typeof item === 'string' ? JSON.parse(item) : item;
  }, name);
  const original = await selection();
  const prompts = original.prompts.concat({ identifier, name: 'Diagnostic tone canary', role: 'system',
    system_prompt: false, content: prompt, injection_position: 0, injection_depth: 4 });
  const order = original.order.find(row => String(row.character_id) === '100001').order;
  const preset = {
    prompts, prompt_order: [{ character_id: 100001, order: [{ identifier, enabled: true }, ...order] }],
    extensions: { quilvori_preset_ui: { version: 1, scopes: [{ scopeId: '100001', toggleableIdentifiers: [identifier],
      groups: [{ id: 0, name: 'Diagnostic group', members: [identifier] }], presets: [] }] } },
    squash_system_messages: false, stream_openai: false,
  };
  const source = pack.serialize({ chatPresets: [{ name, data: preset }] });
  assert.equal(JSON.parse(source).format, 'quilvori.st-pack.v2');
  assert.ok(await tab.evaluate(text => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([text], 'Diagnostic.quilvori-st.json', { type: 'application/json' }));
    return !document.body.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }));
  }, source));
  const row = '#quilvori-pack [data-kind="chatPreset"]';
  await waitFor(row + ' select');
  assert.equal(await tab.evaluate(row => document.querySelector(row + ' select').value, row), 'copy');
  await click('#quilvori-pack footer button:last-child');
  await waitFor(row + ' [data-state="packApplied"]');
  assert.deepEqual(await selection(), original);
  const copy = await tab.evaluate(name => {
    const { preset_names } = SillyTavern.getContext().getPresetManager('openai').getPresetList();
    return Object.keys(preset_names).find(key => key.startsWith(name + ' ('));
  }, name);
  assert.ok(copy);
  const before = await disk(copy);
  assert.deepEqual(before, preset);
  await click(row + ' button');
  await waitFor(row + ' [data-state="packActivated"]');
  assert.deepEqual(await selection(), { name: copy, prompts, order: preset.prompt_order });
  await click('#quilvori-pack footer button');
  const control = action => drawer + ' [data-action="' + action + '"]';
  await click(drawer + '-wand');
  await waitFor(drawer + ' [data-group="0"]');
  await click(drawer + ' [data-block="' + identifier + '"]');
  assert.deepEqual(await disk(copy), before);
  assert.deepEqual((await selection()).order, before.prompt_order);
  await click(control('review'));
  await click(control('confirm'));
  await waitFor(drawer + ' [data-state="drawerSaved"]');
  const updated = structuredClone(before);
  updated.prompt_order[0].order[0].enabled = false;
  assert.deepEqual(await disk(copy), updated);
  assert.deepEqual((await selection()).order, updated.prompt_order);
  await click(control('undo'));
  await waitFor(drawer + ' [data-state="drawerUndone"]');
  assert.deepEqual(await disk(copy), before);
  assert.deepEqual((await selection()).order, before.prompt_order);
  await click(control('close'));

  const inspect = async (expected, download = false) => {
    await click(diag + '-settings');
    assert.equal(await tab.evaluate(id => document.querySelectorAll(id + ' option').length, diag), expected);
    let receipt;
    if (download) {
      await click(diag + ' [data-action="download"]');
      const json = await readFile(await transfers.nextPath('quilvori-preset-diagnostic.json'), 'utf8');
      receipt = JSON.parse(json);
      assert.ok(validateAnonymousReceipt(receipt));
      for (const secretValue of [identifier, name, copy, avatar, speaker, secret, 'canary', 'fixture-model', '127.0.0.1',
        'PRIVATE', 'customProviderId', 'api_key', 'Authorization']) assert.ok(!json.includes(secretValue), secretValue);
      assert.equal(receipt.observedStage, 'chat_completion_settings_ready');
      assert.equal(receipt.evidenceClaim, 'pre_network_client_observation');
    }
    await click(diag + ' [data-action="close"]');
    return receipt;
  };
  await driver.dryRun();
  await inspect(0);
  await driver.generate(false, user, response);
  const first = await inspect(1, true);
  assert.equal(first.confidence, 'verified', JSON.stringify(first.reasons));
  assert.ok(first.items.some(item => item.kind === 'preset_prompt' && item.charLength === prompt.length));
  const chat = () => tab.evaluate(() => JSON.stringify(SillyTavern.getContext().chat));
  const unchanged = await chat();
  await click(radar + '-wand');
  const hasTerm = term => tab.evaluate((id, term) =>
    !!document.querySelector(id + ' [data-term="' + term + '"]'), radar, term);
  assert.ok(await hasTerm('zh.heart'));
  assert.ok(!await hasTerm('zh.pupils'), 'user text must not count');
  const radarAction = key => radar + ' [data-action="' + key + '"]';
  await click(radar + ' [data-term="zh.heart"] [data-action="allow"]');
  assert.ok(!await hasTerm('zh.heart'));
  await click(radarAction('restore'));
  assert.ok(await hasTerm('zh.heart'));
  await click(radarAction('draft'));
  assert.ok(await tab.evaluate(id => document.querySelector(id + ' pre').textContent.includes('心头一紧'), radar));
  await click(radarAction('close'));
  assert.equal(await chat(), unchanged);
  await driver.cancel(async () => {
    await click(radar + '-wand');
    assert.ok(!await hasTerm('zh.heart'), 'streaming continuation is incomplete');
    await click(radarAction('close'));
  });
  await inspect(1);
  await driver.generate(true, user, response);
  const second = await inspect(2, true);
  assert.equal(second.confidence, 'unverified');
  assert.ok(second.reasons.includes('squashed_system_messages'));
  assert.equal(second.preset.alias, first.preset.alias);
  assert.ok(await tab.evaluate(() => SillyTavern.getContext().chat.every(message =>
    !Object.keys(message.extra ?? {}).some(key => /diagnostic|preset_diag/i.test(key)))));
  console.log('Verified v2 copy and activation, grouped save and undo, radar, cancellation and two pre-network receipts.');
}

export async function verifyNativeCompanion(browser, mock) {
  const { tab } = browser;
  // Reapply the bundled preset after the preceding world-info tests changed
  // its formatting options. Keep the isolated loopback connection unbound.
  await tab.evaluate(async () => {
    const ctx = SillyTavern.getContext(), manager = ctx.getPresetManager('openai');
    const openai = await import('/scripts/openai.js');
    ctx.chatCompletionSettings.bind_preset_to_connection = false;
    await manager.selectPreset(manager.findPreset(manager.getSelectedPresetName()));
    await openai.getPresetApplicationPromise();
  });
  const idle = () => until(() => tab.evaluate(async () => {
    const app = await import('/script.js');
    return !app.is_send_press && !app.isChatSaving && !document.body.hasAttribute('data-generating');
  }), 'idle companion');
  await idle();
  await verifyCompanion(browser, {
    async dryRun() {
      const count = mock.requests.length;
      await tab.evaluate(() => SillyTavern.getContext().generate('normal', {}, true));
      assert.equal(mock.requests.length, count);
    },
    async generate(squash, user, response) {
      mock.answerNext(response);
      await tab.evaluate(async (squash, text) => {
        const ctx = SillyTavern.getContext(), app = await import('/script.js');
        Object.assign(ctx.chatCompletionSettings, { squash_system_messages: squash, stream_openai: false });
        await app.sendMessageAsUser(text);
      }, squash, user);
      await talk(tab, 'normal');
      await idle();
      assert.equal((await data(tab)).chat.at(-1).mes, response);
    },
    async cancel(inspect) {
      const count = mock.requests.length;
      mock.holdNext();
      try {
        await tab.evaluate(() => {
          const ctx = SillyTavern.getContext();
          ctx.chatCompletionSettings.stream_openai = true;
          window.storyTestCancel = ctx.generate('continue', { automatic_trigger: true }).catch(() => {});
        });
        await until(() => mock.requests.length > count, 'pending continuation');
        await inspect();
      } finally {
        await tab.evaluate(async () => { SillyTavern.getContext().stopGeneration(); await window.storyTestCancel; });
        mock.release();
      }
      await idle();
    },
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!checkout) throw Error('Pass a SillyTavern checkout with installed dependencies, or set QUILVORI_ST_TEST_CHECKOUT.');
  const scratch = await mkdtemp(path.join(os.tmpdir(), 'quilvori-story-native-'));
  let server, browser, mock, passed = false;
  try {
    mock = await provider(); server = await startTestTavern(checkout, scratch);
    const { version } = JSON.parse(await readFile(path.join(scratch, 'test-tavern', 'package.json'), 'utf8'));
    assert.ok(supportsTavern(version), 'Expected SillyTavern >= 1.20.2, found ' + version);
    await cardSyncFixture({ scratch, profile: path.join(scratch, 'workshop-profile'), web: true, tavern: server });
    const directory = path.dirname(server.worlds), settings = path.join(directory, 'settings.json');
    const prefs = JSON.parse(await readFile(settings, 'utf8')); prefs.firstRun = false;
    seedExpressionSettings(prefs);
    await writeFile(settings, JSON.stringify(prefs));
    await cp(path.join(root, 'extensions', 'quilvori-story'), path.join(directory, 'extensions', 'quilvori-story'), { recursive: true });
    await server.write(world, { name: world, entries: {0: nativeEntry} });
    browser = await launch(scratch, server.origin);
    const expected = await cycle(server, browser, mock);
    await verifyInjectionSources(browser,mock);
    await verifyNativeCompanion(browser, mock);
    await importStickerPack(server, browser);
    await verifyExpressions(server, browser);
    const completedRequests=mock.requests.length;
    await browser.close(); browser = null; await server.close(); server = null;
    server = await startTestTavern(checkout, scratch, { reuse: true });
    browser = await launch(scratch, server.origin); await configure(browser.tab, mock.url);
    await browser.tab.evaluate(name => window.SillyTavern.getContext().openCharacterChat(name), expected.original);
    const restored = await readDownload(browser, expected.replyIndex);
    assert.equal(restored.reply, expected.originalReply); assert.equal(selected(restored).injection, 'confirmed');
    await browser.tab.evaluate(name => window.SillyTavern.getContext().openCharacterChat(name), expected.alternate);
    assert.equal(selected(await readDownload(browser, expected.replyIndex)).injection, 'not-injected');
    await verifyExpressions(server, browser);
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
}
