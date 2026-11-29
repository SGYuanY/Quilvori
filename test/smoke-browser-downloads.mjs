import assert from 'node:assert/strict';
import {appendFile, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {setImmediate} from 'node:timers/promises';
import {browserDownloads} from '../scripts/smoke-browser-downloads.mjs';

const begin = (tracker, guid, suggestedFilename) => tracker.event('Browser.downloadWillBegin',{guid,suggestedFilename});
const progress = (tracker, guid, state) => tracker.event('Browser.downloadProgress',{guid,state});

test('only a completed GUID supplies bytes even when a partial file and a previous export are readable', async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(),'quilvori-qa-download-'));
  t.after(() => rm(directory,{recursive:true,force:true}));
  const tracker = browserDownloads(directory), filename = 'personas.json', guid = 'download-1';
  const output = path.join(directory,guid);
  await writeFile(path.join(directory,filename),'{"old":true}');
  await writeFile(output,'{"new":');
  begin(tracker,guid,filename);
  progress(tracker,guid,'inProgress');
  let observed = false;
  const bytes = tracker.nextPath(filename).then(file => {observed=true;return readFile(file,'utf8');});
  await setImmediate();
  assert.equal(observed,false);
  await appendFile(output,'true}');
  progress(tracker,guid,'completed');
  assert.deepEqual(JSON.parse(await bytes),{new:true});
});

test('repeated names are paired in start order even when their completion order is reversed', async () => {
  const directory = os.tmpdir(), tracker = browserDownloads(directory);
  const first = tracker.nextPath('same.json'), second = tracker.nextPath('same.json');
  begin(tracker,'first','same.json');
  begin(tracker,'other','different.json');
  begin(tracker,'second','same.json');
  progress(tracker,'second','completed');
  progress(tracker,'other','completed');
  assert.equal(await second,path.join(directory,'second'));
  assert.equal(await tracker.nextPath('different.json'),path.join(directory,'other'));
  progress(tracker,'first','completed');
  assert.equal(await first,path.join(directory,'first'));
  begin(tracker,'third','same.json');
  progress(tracker,'third','completed');
  assert.equal(await tracker.nextPath('same.json'),path.join(directory,'third'));
});

test('cancellation is retained for its consumer and does not consume a later successful retry', async () => {
  const directory = os.tmpdir(), tracker = browserDownloads(directory);
  begin(tracker,'canceled','same.json');begin(tracker,'retry','same.json');
  progress(tracker,'canceled','canceled');progress(tracker,'retry','completed');
  await assert.rejects(tracker.nextPath('same.json'),/canceled.*same\.json/);
  assert.equal(await tracker.nextPath('same.json'),path.join(directory,'retry'));
});

test('missing completion or a closed connection fails explicitly', async () => {
  const tracker = browserDownloads(os.tmpdir(),30);
  begin(tracker,'incomplete','partial.json');
  await assert.rejects(tracker.nextPath('partial.json'),/Timed out.*partial\.json/);
  await assert.rejects(tracker.nextPath('missing.json'),/Timed out.*missing\.json/);
  const before = tracker.nextPath('waiting.json'), during = tracker.nextPath('started.json');
  begin(tracker,'started','started.json');
  tracker.close();
  await assert.rejects(before,/disconnected.*waiting\.json/);
  await assert.rejects(during,/disconnected.*started\.json/);
  await assert.rejects(tracker.nextPath('later.json'),/closed.*later\.json/);
});
