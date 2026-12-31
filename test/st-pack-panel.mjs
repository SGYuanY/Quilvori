import assert from 'node:assert/strict';
import test from 'node:test';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { client, debugPort, until } from '../scripts/smoke-chromium.mjs';
import { label, messages } from '../extensions/quilvori-story/strings.js';

test('all six companion locales cover pack review, conflicts and partial imports', t => {
  const languages = ['en', 'ja', 'ko', 'ru', 'th', 'zh'];
  assert.deepEqual(Object.keys(messages).sort(), languages);
  const original = globalThis.SillyTavern;
  t.after(() => {
    if (original === undefined) delete globalThis.SillyTavern;
    else globalThis.SillyTavern = original;
  });
  const required = ['packImport','packBrowse','packClose','packApply','packDrop','packBusy','packReading','packWriting',
    'packSelected','packApplied','packTrust','packMode','packMerge','packSave','packTarget','packMergeHint','packSaveHint',
    'character','expression','world','regex','quick','preset','create','update','unchanged','size','packInvalid','stale',
    'unavailable','quick-unavailable','quick-disabled','invalid-preset','duplicate','request-failed','refresh-failed',
    'save-failed','busy-skipped','saved-as','sprite-skipped','invalid-image','sprite-restored','sprite-changed',
    'restore-failed','preset-changed','packPending','packRetry','packDownload','conflict',
    'chatPreset','packCopyOnly','packSizes','packReferences','packRefreshed','upgrade-required',
    'packCopy','packOverwrite','packOverwriteHint','packNoOriginal','packUntrusted','packOverwriteSize',
    'unalignable-device-fields','packActivate','packActivating','packActivated','packHooks','connection-transition',
    'preset-dirty','custom-provider-conflict','activate-unavailable','activate-unverified',
    'payload-too-large','request-timeout','save-unconfirmed',
    'packReplace','packExisting','packIncoming','packScoped','packManual','packMigrate','packConflict',
    'invalid-card','replacement-required','folder-skipped','fallback-skipped','scope-skipped'];
  const keys = Object.keys(messages.en).sort();
  const placeholders = text => text.match(/\{[^{}]+\}/g)?.sort() ?? [];
  for (const key of required) assert.ok(keys.includes(key),key);
  for (const locale of languages) {
    globalThis.SillyTavern = { getContext: () => ({ getCurrentLocale: () => locale.toUpperCase() + '-test' }) };
    assert.deepEqual(Object.keys(messages[locale]).sort(), keys);
    for (const key of keys) {
      const translated = messages[locale][key];
      assert.ok(translated.trim(), locale + '.' + key);
      assert.equal(label(key), translated);
      assert.deepEqual(placeholders(translated), placeholders(messages.en[key]));
    }
    assert.match(label('packDrop'), /\.quilvori-st\.json/);
  }
});

// Exercise native FileList, DataTransfer, dialog focus, checkbox events and
// object URLs and the real, same-origin worker in an isolated Chrome profile.
test('the real companion dialog reviews selections, handles only pack drops and offers recovery', async () => {
  const require = createRequire(import.meta.url);
  require('../js/formats');
  const pack = require('../js/st-pack').serialize({ presets: ['First', 'Second'].map(name => ({
    name, blocks: [{ id: 'voice-id', content: name, enabled: true }],
  })) });
  const files = new Map();
  for (const name of ['importer.js', 'pack.js', 'pack-worker.js', 'pack-panel.js', 'strings.js']) {
    files.set('/' + name, await readFile(new URL('../extensions/quilvori-story/' + name, import.meta.url)));
  }
  const server = createServer((req, res) => {
    if (req.url === '/') res.end('<!doctype html><html lang="en"><body><div id="extensions_settings"></div></body></html>');
    else if (files.has(req.url)) res.writeHead(200, { 'Content-Type': 'text/javascript' }).end(files.get(req.url));
    else res.writeHead(404).end();
  });
  const profile = await mkdtemp(path.join(tmpdir(), 'quilvori-panel-'));
  let browser, tab;
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const origin = 'http://127.0.0.1:' + server.address().port + '/';
    const chrome = process.env.CHROME_BIN || (process.platform === 'win32'
      ? path.join(process.env.ProgramFiles, 'Google', 'Chrome', 'Application', 'chrome.exe')
      : process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : 'google-chrome');
    const port = await debugPort();
    browser = spawn(chrome, ['--headless=new', '--no-first-run', '--disable-gpu', '--no-default-browser-check',
      '--disable-background-networking', '--remote-debugging-port=' + port, '--user-data-dir=' + profile, origin],
    { windowsHide: true, stdio: 'ignore' });
    let error;
    browser.on('error', cause => { error = cause; });
    const page = await until(async () => {
      if (error) throw error;
      if (browser.exitCode !== null) throw Error('Chrome exited with ' + browser.exitCode);
      const response = await fetch('http://127.0.0.1:' + port + '/json/list').catch(() => null);
      return response?.ok && (await response.json()).find(target => target.url === origin);
    }, 'isolated pack dialog');
    tab = await client(page.webSocketDebuggerUrl);
    await until(() => tab.evaluate(() => !!document.getElementById('extensions_settings')), 'extension settings');
    const native = require('../js/st-pack').serialize({chatPresets:['Copy','Limit','Timeout','Unknown','Refresh','Skip','Retry'].map(name=>({
      name, data:{prompts:[{identifier:0,content:'PRIVATE_BODY_'+name}],prompt_order:[],
        regex_scripts:[{scriptName:'Wind',findRegex:'/wind/',disabled:true}]},globalRegexRefs:['regex_scripts:0'],
    }))});
    assert.equal(await tab.evaluate(exercisePanel, pack, characterFixtures(require('../js/st-pack')), native), true);
    assert.deepEqual(tab.exceptions, []);
  } finally {
    if (tab) {
      await tab.send('Browser.close').catch(() => {});
      tab.socket.close();
    }
    if (browser?.pid && browser.exitCode === null && browser.signalCode === null) {
      browser.kill();
      await new Promise(resolve => browser.once('exit', resolve));
    }
    server.closeAllConnections();
    server.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

function characterFixtures(pack) {
  const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
  const card = (name, data = {}) => ({ path: 'characters/' + name + '.png', bytes: TAPng.embedChara(pixel,
    JSON.stringify({ spec: 'chara_card_v2', spec_version: '2.0', data: { name, description: 'Role', ...data } })) });
  const rule = {
    id: 'quilvori-sticker-rain', scriptName: 'Rain stickers', findRegex: '/(\\[)(?:表情|sticker):mist\\]/gi',
    replaceString: '<img class="quilvori-sticker" src="/characters/Rain1/mist-2.png" alt="mist">',
    trimStrings: [], placement: [2], runOnEdit: true, markdownOnly: true, promptOnly: false, substituteRegex: 0,
  };
  const assets = (extra = {}) => pack.serialize({ regex: [rule],
    files: [card('Rain1', extra), ...[1, 2].map(n => ({ path: 'characters/Rain1/mist-' + n + '.png', bytes: pixel }))],
    expressionConfig: { folderOverride: 'Rain1', customLabels: ['mist'], fallbackExpression: 'mist', filterAvailable: true },
  });
  return {
    old: pack.create({ files: [card('Rain', { extensions: { vendor: { keep: true } } })] }).character,
    incoming: assets(),
    manual: assets({ extensions: { regex_scripts: [{ id: 'author', scriptName: 'Unknown script' }] } }),
    globals: [{ ...rule, scriptName: 'Old Rain' }, { ...rule, id: 'quilvori-sticker-other', scriptName: 'Other <em>rule</em>' }],
  };
}

async function exercisePanel(content, fixtures, native) {
  const { createImporter } = await import('/importer.js');
  const { mountPackPanel } = await import('/pack-panel.js');
  const { label } = await import('/strings.js');
  const ctx = { chatCompletionSettings: { preset_settings_openai: 'Live', prompts: [], prompt_order: [] } };
  const adapters = {};
  const importer = createImporter(() => ctx, () => false, adapters);
  const check = (condition, message) => { if (!condition) throw Error(message); };
  const wait = async fn => {
    for (let i = 0; i < 200; i++) {
      if (fn()) return;
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    throw Error('Panel did not settle: ' + document.body.innerText);
  };
  const apply = importer.apply;
  let finish;
  importer.apply = async (_plan, selected, report) => {
    check(selected.size === 1, 'expected one selected preset');
    report({ applied: 1, pending: 2, name: 'Tone' });
    await new Promise(resolve => { finish = resolve; });
    return { applied: 3, errors: [
      { name: 'Tone', code: 'save-failed' }, { name: 'Rain', code: 'refresh-failed' },
      { name: 'Later', code: 'busy-skipped' }, { name: 'Rain/joy.png', code: 'restore-failed',
        backup: { filename: 'joy.jpg', bytes: new Uint8Array([9, 7]) } },
    ] };
  };
  mountPackPanel(importer, () => false);
  const picker = document.querySelector('#quilvori-pack-file');
  const transfer = names => {
    const data = new DataTransfer();
    for (const name of names) data.items.add(new File([content], name, { type: 'application/json' }));
    return data;
  };
  const drop = names => !document.body.dispatchEvent(new DragEvent('drop', {
    bubbles: true, cancelable: true, dataTransfer: transfer(names),
  }));
  const filename = 'Demo.QUILVORI-ST.JSON';
  for (const names of [[], ['file.json'], [filename, 'file.png']]) check(!drop(names), 'unexpected drop interception');
  picker.files = transfer([filename]).files;
  picker.dispatchEvent(new Event('change'));
  const submit = () => document.querySelector('dialog footer button:last-child');
  const status = () => document.querySelector('dialog [role=status]').textContent;
  await wait(() => submit() && !submit().hidden);
  check(!picker.files.length && document.querySelector('dialog').open, 'file picker or modal');
  check(submit().disabled && status().includes('voice-id'), 'missing conflict identifier');
  check(document.querySelectorAll('[data-state=conflict]').length === 2, 'not all affected rows were marked');
  check(document.querySelector('dialog [data-no-translate]').textContent === filename, 'author boundary');
  const boxes = document.querySelectorAll('dialog input[type=checkbox]');
  boxes[1].click();
  check(!submit().disabled && !status().includes('voice-id'), 'selection did not clear conflict');
  boxes[1].click();
  check(submit().disabled && status().includes('voice-id'), 'reselect did not restore conflict');
  boxes[0].click();
  submit().click();
  check(status().includes(label('packPending')) && status().includes('Tone') && submit().disabled, 'pending save');
  finish();
  await wait(() => submit().hidden);
  for (const code of ['packApplied', 'save-failed', 'refresh-failed', 'busy-skipped', 'restore-failed']) {
    check(status().includes(label(code)), 'missing outcome: ' + code);
  }
  check(status().includes('3'), 'saved count');
  let download;
  HTMLAnchorElement.prototype.click = function () { download = this; };
  document.querySelector('.qs-pack-backups button').click();
  check(download.download === 'joy.jpg', 'original file name');
  const bytes = new Uint8Array(await (await fetch(download.href)).arrayBuffer());
  check(String(bytes) === '9,7', 'original bytes');
  document.querySelector('dialog [role=status] button').click();
  await wait(() => !submit().hidden);
  check(!submit().disabled && !!document.querySelector('.qs-pack-backups button'), 'retry lost selection or backup');
  document.querySelector('dialog footer button').click();
  check(drop([filename]), 'single pack drop missed');
  await wait(() => submit() && !submit().hidden);
  check(status().includes('voice-id'), 'dropped pack not reviewed');
  const close = () => document.querySelector('dialog footer button').click();
  close();
  importer.apply = apply;
  const avatar = 'Rain1.png', previous = TAStPack.bytes(fixtures.old);
  let current = { ...TAStPack.cardData(previous), avatar, name: 'Rain', chat: 'Chapter 5', fav: true, create_date: 'stamp' };
  Object.assign(ctx, {
    characters: [current], getRequestHeaders: () => ({}), extensionSettings: { regex: [] }, saveSettings() {},
    getCharacters() { ctx.characters = [current]; },
  });
  let writes = 0;
  const original = window.fetch;
  window.fetch = async (url, options) => {
    if (url === '/api/characters/all') return Response.json(ctx.characters);
    if (url === '/api/characters/get') return Response.json(current);
    if (url === '/api/characters/export') return new Response(previous);
    if (url === '/api/sprites/get?name=Rain1') return Response.json([]);
    writes++;
    check(url === '/api/characters/edit', 'unexpected dependent write');
    const form = options.body;
    check(form.get('avatar_url') === avatar && form.get('chat') === current.chat && form.get('fav') === 'true', 'lost private fields');
    const { data } = JSON.parse(form.get('json_data'));
    current = { ...current, name: data.name, data };
    return new Response('OK');
  };
  const review = async text => {
    content = text;
    check(drop([filename]), 'missing character drop');
    await wait(() => submit() && !submit().hidden);
  };
  const rows = () => [...document.querySelectorAll('.qs-pack-row')];
  const row = kind => rows().find(item => item.dataset.kind === kind);
  const input = kind => row(kind).querySelector('input');
  const names = kind => [...row(kind).querySelectorAll('bdi[data-no-translate]')].map(n => n.textContent);
  await review(fixtures.incoming);
  check(submit().disabled && rows().every(item => !item.querySelector('input').checked), 'D01 default replacement');
  check(names('character').join('|') === 'Rain1.png|Rain|Rain1', 'D01 missing file or character names');
  check(row('character').textContent.includes(label('packReplace')) && input('expression').disabled, 'D01 missing warning');
  input('character').click();
  check(!submit().disabled && !input('expression').disabled && !input('expression').checked, 'D01 selection consent');
  input('expression').click();
  input('character').click();
  check(submit().disabled && !input('expression').checked && input('expression').disabled, 'D01 revocation');
  close();
  await review(fixtures.incoming);
  check(submit().disabled && !input('character').checked && writes === 0, 'D01 retained consent');
  input('character').click();
  submit().click();
  await wait(() => submit().hidden);
  check(writes === 1 && row('character').querySelector('[data-state=packApplied]') &&
    current.name === 'Rain1' && current.data.extensions.vendor.keep, 'D01 confirmed in-place edit');
  close();

  ctx.characters = [];
  await review(fixtures.incoming);
  check(rows().every(item => item.querySelector('input').checked), 'S01 default scoped activation');
  const images = rows().filter(item => item.dataset.kind === 'expression').map(item => item.querySelector('input'));
  images[1].click();
  check(input('folderOverride').checked && input('fallbackExpression').checked, 'S06 valid partial selection');
  check(input('regex').disabled && !input('regex').checked && row('regex').textContent.includes(label('scope-skipped')),
    'S01 every referenced sticker is required');
  images[0].click();
  for (const [type, message] of [['folderOverride', 'folder-skipped'], ['fallbackExpression', 'fallback-skipped']]) {
    check(input(type).disabled && !input(type).checked && row(type).textContent.includes(label(message)), 'S06 ' + type);
  }
  images[1].click();
  check(input('folderOverride').checked && input('fallbackExpression').checked && input('regex').checked, 'S06 restore selection');
  input('folderOverride').click();
  check(input('fallbackExpression').disabled && !input('fallbackExpression').checked, 'S06 skipped folder');
  close();

  ctx.extensionSettings.regex = fixtures.globals;
  await review(fixtures.incoming);
  const detail = row('regex');
  check(!input('regex').checked && !input('regex').disabled && detail.textContent.includes(label('packScoped')) &&
    detail.textContent.includes(label('packMigrate')) && detail.textContent.includes(label('packConflict')), 'S01 migration review');
  check(fixtures.globals.every(rule => names('regex').includes(rule.scriptName)) && !detail.querySelector('em'), 'S01 authored names');
  input('regex').click();
  check(input('regex').checked, 'S01 explicit conflict consent');
  close();
  ctx.extensionSettings.regex = [];
  await review(fixtures.manual);
  check(row('regex').textContent.includes(label('packManual')) && input('regex').disabled && !input('regex').checked,
    'S01 leave other scripts to native manual authorization');
  close();
  window.fetch = original;

  // The UI must reject oversize files before the worker (or even a byte
  // reader) is created. Instrument a real same-origin worker for the rest.
  let started = 0, terminated = 0, reads = 0;
  adapters.requestTimeout = 30;
  adapters.createWorker = () => {
    started++;
    const worker = new Worker('/pack-worker.js'), terminate = worker.terminate.bind(worker);
    worker.terminate = () => { terminated++; terminate(); };
    return worker;
  };
  const fake = transfer([filename]);
  Object.defineProperty(fake.files[0], 'size', { value: 256 * 1024 * 1024 + 1 });
  fake.files[0].arrayBuffer = () => { reads++; throw Error('read oversize'); };
  document.body.dispatchEvent(new DragEvent('drop', { bubbles:true, cancelable:true, dataTransfer:fake }));
  await wait(() => status().includes(label('size')));
  check(!reads && !started, 'oversize input reached reader');
  close();
  content = native.replace('1.16.5', '2.0.0');
  check(drop([filename]), 'future pack');
  await wait(() => status().includes(label('upgrade-required')));
  check(terminated === 1, 'validation failure leaked worker');
  close();
  const saved = new Map(), registry = {presets:[{prompts:[]}],preset_names:{Live:0}};
  const manager = {getPresetList:()=>registry,getSelectedPresetName:()=>'Live',findPreset:name=>registry.preset_names[name]};
  ctx.getPresetManager = () => manager;
  let posting = '', ticket, lastPlan, retryApproved = false;
  const attempts = [];
  const v2 = JSON.parse(native);
  v2.chatPresets[0].data.vendor = 'x'.repeat(2 * 1024 * 1024);
  native = JSON.stringify(v2);
  window.fetch = async (url, options) => {
    if (url === '/api/settings/get') {
      if (posting === 'Unknown') {posting = '';return new Response(null,{status:500});}
      posting = '';
      return Response.json({openai_setting_names:[...saved.keys()],openai_settings:[...saved.values()]});
    }
    check(url === '/api/presets/save', 'unexpected v2 write');
    const {name, preset, apiId} = JSON.parse(options.body);
    posting = name.split(' ')[0];
    attempts.push(posting);
    check(apiId==='openai' && preset.prompts[0].content==='PRIVATE_BODY_'+posting,'altered original');
    if (posting==='Copy') check(preset.vendor.length===2 * 1024 * 1024,'lost vendor payload');
    if (posting==='Limit') return new Response(null,{status:413});
    if (posting==='Timeout' && retryApproved) {
      saved.set(name,preset);
      return Response.json({name});
    }
    if (posting!=='Timeout') saved.set(name,preset);
    if (['Copy','Timeout','Unknown','Refresh'].includes(posting))
      return new Promise((_,reject)=>options.signal.addEventListener('abort',()=>reject(new DOMException('timeout','AbortError'))));
    return Response.json({name});
  };
  manager.findPreset = name => {
    if(name.startsWith('Refresh ')){ctx.isGenerating=true;return null;}
    return registry.preset_names[name];
  };
  const originalPreview = importer.preview;
  importer.preview = async (handle, options) => {
    ticket = handle;
    check(JSON.stringify(handle).length<4096 && !JSON.stringify(handle).includes('PRIVATE_BODY_') && !handle.handle,'leaked source or token');
    handle.summary.chatPresets[0].name = 'Tampered';
    handle.summary.chatPresets[0].key = 'chatPresets:1';
    const plan = lastPlan = await originalPreview(handle, options);
    check(JSON.stringify(plan).length<4096 && !JSON.stringify(plan).includes('PRIVATE_BODY_') &&
      plan.items[0].name.startsWith('Copy '),'preview used public data');
    plan.items[0].name = 'Mutated row';
    plan.items[0].data = {prompts:[]};
    return plan;
  };
  const stale = async fn => {
    try {await fn();}catch (error) {check(error.code==='stale','expected stale');return;}
    throw Error('accepted forged or disposed ticket');
  };
  await review(native);
  check(rows().length===7 && row('chatPreset').innerText.includes('regex_scripts:0'),'missing native metadata');
  check(!document.body.innerText.includes('PRIVATE_BODY_'),'preview exposed body');
  await stale(()=>originalPreview(structuredClone(ticket)));
  close();
  check(terminated===2,'close leaked worker');
  await stale(()=>originalPreview(ticket));
  await stale(()=>apply(lastPlan,new Set(lastPlan.items.map(r=>r.key))));
  await review(native);
  rows()[5].querySelector('input').click();
  submit().click();
  await wait(()=>submit().hidden);
  const outcomes=rows().map(r=>r.querySelector('[data-state]')?.dataset.state);
  check(outcomes.join(',')==='packApplied,payload-too-large,request-timeout,save-unconfirmed,refresh-failed,packSkipped,packSkipped',
    'wrong per-item outcomes '+outcomes+' '+status());
  check(rows().every((r,i)=>!!r.querySelector('button')===(i===0)),'activation offered without a verified save');
  check(attempts.join(',')==='Copy,Limit,Timeout,Unknown,Refresh','duplicate or redirected save');
  check(status().includes('.quilvori-st.json') && status().includes(label('request-timeout')) &&
    status().includes(label('save-unconfirmed')) && status().includes(label('refresh-failed')),'missing recovery guidance');
  check(ctx.chatCompletionSettings.preset_settings_openai==='Live' && registry.presets[0].prompts.length===0,'active preset changed');
  check(terminated===3 && started===3,'completed import retained worker');
  await stale(()=>originalPreview(ticket));
  ctx.isGenerating=false;
  document.querySelector('dialog [role=status] button').click();
  await wait(()=>!submit().hidden);
  check(rows().map(r=>Number(r.querySelector('input').checked)).join('')==='0010001','retry reselected saved or uncertain rows');
  check(attempts.length===5,'retry sent a new write without approval');
  close();
  content = native;
  check(drop([filename]), 'early close');
  close();
  await wait(()=>terminated===5);
  await review(native);
  window.dispatchEvent(new PageTransitionEvent('pagehide'));
  await wait(()=>terminated===6);
  await stale(()=>apply(lastPlan,new Set(lastPlan.items.map(r=>r.key))));
  close();
  // Exercise a single native preset without a busy sibling supplying a retry
  // button. The second POST needs a new preview and a separate confirmation.
  importer.preview = originalPreview;
  const retryButton = () => document.querySelector('dialog [role=status] button');
  const single = async (name, outcome) => {
    ctx.isGenerating = false;
    const item = v2.chatPresets.find(entry => entry.name===name), count = attempts.length;
    await review(JSON.stringify({...v2,chatPresets:[item]}));
    check(rows().length===1 && input('chatPreset').checked,'single preset not selected');
    submit().click();
    await wait(()=>submit().hidden);
    check(attempts.length===count+1 && attempts.at(-1)===name,'single preset write count');
    check(row('chatPreset').querySelector('[data-state]').dataset.state===outcome &&
      status().includes(label(outcome)) && !status().includes(label('busy-skipped')),'unexpected single outcome '+status());
    check(!row('chatPreset').querySelector('button'),'failed save offered activation');
    check(started===terminated,'single import retained worker');
  };
  await single('Timeout','request-timeout');
  check(retryButton()?.textContent===label('packRetry'),'timeout alone must offer a fresh preview');
  const priorWorkers=started, priorAttempts=attempts.length;
  retryButton().click();
  await wait(()=>!submit().hidden);
  check(started===priorWorkers+1 && terminated===priorWorkers,'retry did not open a fresh worker');
  check(input('chatPreset').checked && !submit().disabled,'confirmed missing preset not selected');
  check(attempts.length===priorAttempts,'retry preview sent a write');
  retryApproved=true;
  submit().click();
  await wait(()=>submit().hidden);
  check(attempts.length===priorAttempts+1 && started===terminated,'retry did not write once and release');
  check(row('chatPreset').querySelector('[data-state=packApplied]') && !retryButton() &&
    [...saved.keys()].filter(name=>name.startsWith('Timeout ')).length===1,'retry did not save and refresh');
  close();
  for(const [name,outcome] of [['Unknown','save-unconfirmed'],['Limit','payload-too-large'],['Refresh','refresh-failed']]){
    await single(name,outcome);
    check(!retryButton(),'unsafe retry offered for '+outcome);
    close();
  }

  ctx.isGenerating = false;
  const live = ctx.chatCompletionSettings;
  const originalPreset = {prompts:[],prompt_order:[],api_key:'LOCAL_SECRET',additional_parameters:{body:'LOCAL_SECRET'}};
  const nativeItem = structuredClone(v2.chatPresets[1]);
  nativeItem.name = 'Native';
  nativeItem.data.prompts[0].content = 'PRIVATE_BODY_Native';
  nativeItem.data.custom_prompt_post_processing = 'merge';
  nativeItem.data.extensions = {vendor:{mode:'test'}};
  const file = JSON.stringify({...v2,chatPresets:[nativeItem]});
  const nativeRow = () => row('chatPreset');
  const choice = () => nativeRow().querySelector('select');
  const activate = () => nativeRow().querySelector('button');
  const select = document.createElement('select');
  select.append(new Option('Native','0'),new Option('Live','1',true,true));
  manager.select = select;
  manager.getSelectedPresetName = () => select.selectedOptions[0].text;
  manager.findPreset = name => registry.preset_names[name];
  registry.preset_names = {Native:0,Live:1};
  registry.presets = [structuredClone(originalPreset),{prompts:[],prompt_order:[]}];
  saved.set('Native', {...originalPreset, vendor:[{headers:['LOCAL_SECRET']}]});
  importer.preview = async (...args) => lastPlan = await originalPreview(...args);
  const privateState = () => check(!/LOCAL_SECRET|PRIVATE_BODY/.test(JSON.stringify(lastPlan)+document.body.innerHTML),
    'disk or incoming content leaked');
  const writeCount = attempts.length;
  await review(file);
  check(choice().value==='copy' && choice().disabled && choice().options[1].disabled &&
    nativeRow().textContent.includes(label('unalignable-device-fields')), 'untrusted overwrite offered');
  privateState();
  close();
  saved.set('Native',originalPreset);
  await review(file);
  check(choice().value==='copy' && !choice().disabled && lastPlan.items[0].mode==='copy' &&
    names('chatPreset')[0].startsWith('Native (') && nativeRow().textContent.includes(label('packCopyOnly')), 'unsafe default');
  privateState();
  for(const mode of ['overwrite','copy','overwrite']){
    choice().value=mode;
    choice().dispatchEvent(new Event('change',{bubbles:true}));
    check(lastPlan.items[0].mode===mode && nativeRow().querySelector(mode==='copy'?'[data-state=create]':'[data-state=update]'),
      'mode did not follow explicit choice');
  }
  check(names('chatPreset')[0]==='Native' && input('chatPreset').checked &&
    nativeRow().textContent.includes(label('packOverwriteHint')) && !activate(), 'premature activation');
  privateState();
  const selected = [];
  let finishActivation;
  manager.selectPreset = async value => {
    selected.push(value);
    select.value=String(value);
  };
  adapters.openai = {getPresetApplicationPromise:()=>new Promise(resolve=>{
    finishActivation = () => {
      const {prompts,prompt_order,extensions}=structuredClone(registry.presets[0]);
      Object.assign(live,{preset_settings_openai:'Native',prompts,prompt_order,extensions});
      resolve();
    };
  })};
  submit().click();
  await wait(()=>submit().hidden);
  check(activate()?.textContent===label('packActivate') && !activate().matches(':disabled') &&
    nativeRow().textContent.includes(label('packHooks')) && live.preset_settings_openai==='Live' && select.value==='1' &&
    !selected.length && attempts.length===writeCount+1 && saved.get('Native').api_key==='LOCAL_SECRET','save did not stay separate');
  privateState();
  live.prompts.push({identifier:0});
  activate().click();
  await wait(()=>nativeRow().textContent.includes(label('preset-dirty')));
  live.prompts=[];
  Object.assign(live,{bind_preset_to_connection:true,chat_completion_source:'custom',
    custom_provider_state:{active:{provider:{id:'local'}}},custom_prompt_post_processing:'strict'});
  activate().click();
  await wait(()=>nativeRow().textContent.includes(label('custom-provider-conflict')));
  check(!selected.length && attempts.length===writeCount+1 && nativeRow().querySelector('[data-state=packApplied]'),
    'guard lost the saved result or changed presets');
  live.bind_preset_to_connection=false;
  activate().click();
  await wait(()=>finishActivation);
  activate().click();
  check(selected.length===1 && selected[0]===0 && activate().matches(':disabled') &&
    nativeRow().querySelector('[data-state=packApplied]'), 'did not wait for the application promise');
  finishActivation();
  await wait(()=>nativeRow().querySelector('[data-state=packActivated]'));
  activate().click();
  check(activate().disabled && selected.length===1 && attempts.length===writeCount+1 &&
    nativeRow().textContent.includes(label('packActivated')) && nativeRow().textContent.includes(label('packHooks')) &&
    live.prompts[0].content==='PRIVATE_BODY_Native' && started===terminated,'activation missing or repeated');
  privateState();
  close();
  // The default copy must add one real option without selecting it. It has
  // its own receipt and must not inherit the overwritten file's credentials.
  await review(file);
  const copyName = lastPlan.items[0].name;
  check(choice().value==='copy' && copyName!=='Native','overwrite consent carried into a new preview');
  submit().click();
  await wait(()=>submit().hidden);
  check(select.options.length===3 && select.options[2].text===copyName && select.value==='0' &&
    live.preset_settings_openai==='Native' && !saved.get(copyName).api_key &&
    !saved.get(copyName).additional_parameters && selected.length===1,'default copy changed the selection or copied local fields');
  adapters.openai.getPresetApplicationPromise = async () => { live.preset_settings_openai=select.selectedOptions[0].text; };
  activate().click();
  await wait(()=>nativeRow().querySelector('[data-state=packActivated]'));
  check(selected.join(',')==='0,2' && live.preset_settings_openai===copyName && attempts.length===writeCount+2,
    'copy activation used the wrong receipt or repeated the POST');
  privateState();
  close();
  window.fetch = original;
  return true;
}
