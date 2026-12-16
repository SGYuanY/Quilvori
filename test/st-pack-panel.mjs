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
    'restore-failed','preset-changed','packPending','packRetry','packDownload','conflict'];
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
// object URLs in an isolated Chrome profile. Only serve the four public modules.
test('the real companion dialog reviews selections, handles only pack drops and offers recovery', async () => {
  const require = createRequire(import.meta.url);
  require('../js/formats');
  const pack = require('../js/st-pack').serialize({ presets: ['First', 'Second'].map(name => ({
    name, blocks: [{ id: 'voice-id', content: name, enabled: true }],
  })) });
  const files = new Map();
  for (const name of ['importer.js', 'pack.js', 'pack-panel.js', 'strings.js']) {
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
    assert.equal(await tab.evaluate(exercisePanel, pack), true);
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

async function exercisePanel(content) {
  const { createImporter } = await import('/importer.js');
  const { mountPackPanel } = await import('/pack-panel.js');
  const { label } = await import('/strings.js');
  const ctx = { chatCompletionSettings: { preset_settings_openai: 'Live', prompts: [], prompt_order: [] } };
  const importer = createImporter(() => ctx, () => false);
  const check = (condition, message) => { if (!condition) throw Error(message); };
  const wait = async fn => {
    for (let i = 0; i < 200; i++) {
      if (fn()) return;
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    throw Error('Panel did not settle: ' + document.body.innerText);
  };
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
  return true;
}
