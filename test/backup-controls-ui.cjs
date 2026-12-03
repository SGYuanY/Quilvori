'use strict';
const assert = require('node:assert/strict');
const suite = require('./desktop-fixture.cjs');

suite('backup-controls', async ({run, wait, open, click, file, key, download, win}) => {
  await open('backup');
  const packet = await run(async () => {
    const lib = TAStore.emptyLibrary();
    lib.characters.push({id:'clock',name:'Harbor clock',description:'Quiet day'});
    await TAUI.commitLibrary(lib, [], true);
    await TAHistory.save('characters', lib.characters[0], 'First');
    await TAHistory.save('characters', lib.characters[0], 'Second');
    await TAHistory.clean(TAHistory.cleanupPlan(await TAHistory.inventory('characters','clock'), 3));
    const snapshot = await TALibraryDB.workingState(true);
    return TAFormats.backupOf(snapshot.library, snapshot.state);
  });
  const empty = structuredClone(packet);
  empty.workState = {versions:[], drafts:[], records:[], limits:[]};
  for (const language of ['en','zh','ja','ru','ko','th']) {
    await run(lang => {TAI18n.save({lang}); TAUI.renderStage();}, language);
    for (const incoming of [empty, packet]) {
      await file(incoming);
      await run(() => document.querySelector('#load-backup').focus());
      await click('#load-backup');
      await wait(() => !!document.querySelector('#modal-root [data-act=merge]'), 'restore comparison');
      const counts = await run(() => [...document.querySelectorAll('#modal-root .integrity-content section.stack > p')].slice(0,2)
        .map(p => (p.textContent.match(/\d+/g) || []).map(Number)));
      assert.deepEqual(counts, [incoming===empty ? [0,0,0,0] : [0,2,1,0], [0,2,1,0]], language+' working-record counts');
      for (const modifiers of [['control'],['meta']]) {
        key('K', modifiers);
        await new Promise(resolve => setTimeout(resolve, 40));
        assert.ok(await run(() => document.querySelector('#workspace-command').hidden && TAUI.state.route==='backup'));
      }
      key('Escape');
      await wait(() => document.activeElement.id==='load-backup','restore button regains focus');
    }
  }
  key('K',['control']);
  await wait(() => document.activeElement.id==='workspace-command-input', 'command shortcut after cancellation');
  key('Escape');
  await wait(() => document.querySelector('#workspace-command').hidden,'command closed');

  win.webContents.debugger.attach('1.3');
  try {
    const labels = {en:'Quilvori-backup',zh:'叙翎集-备份',ja:'Quilvori-バックアップ',ko:'Quilvori-백업',ru:'Quilvori-резервная-копия',th:'Quilvori-สำรองข้อมูล'};
    for (const [zone, instant, day] of [
      ['Asia/Taipei','2026-12-31T17:15:00Z','2027-01-01'],
      ['America/Los_Angeles','2026-03-01T02:00:00Z','2026-02-28'],
    ]) {
      await win.webContents.debugger.sendCommand('Emulation.setTimezoneOverride',{timezoneId:zone});
      await run(iso => {
        const Clock = window.QARealDate ||= Date, ts = Clock.parse(iso);
        window.Date = class extends Clock {
          constructor(...args) {super(...(args.length ? args : [ts]));}
          static now() {return ts;}
        };
      }, instant);
      for (const [lang, label] of Object.entries(labels)) {
        await run(code => {TAI18n.save({lang:code});TAUI.renderStage();}, lang);
        // Chromium rate-limits bursts of automatic downloads from a single tab.
        await new Promise(resolve=>setTimeout(resolve,180));
        const saved = await download('#save-backup');
        assert.equal(saved.filename, label+'-'+day+'.json');
        const bytes = JSON.parse(saved.bytes);
        assert.equal(bytes.workState.versions.length,2);
        if (lang==='en') {
          await file(bytes, saved.filename);await click('#load-backup');
          await wait(() => !!document.querySelector('#modal-root [data-act=merge]'),'open downloaded backup');
          await click('#modal-root [data-act=merge]');
          await wait(() => TAUI.state.save==='saved' && !document.querySelector('#app').inert,'restored backup');
        }
      }
    }
  } finally {
    await run(() => {if(window.QARealDate)window.Date=window.QARealDate;});
    win.webContents.debugger.detach();
  }
  // Pause encoding after the storage snapshot is captured. A subsequent edit
  // must not appear in the file together with records from the older revision.
  await run(async()=>{
    const lib=TAStore.emptyLibrary();lib.characters=[{id:0,name:'Pilot',description:'Before export'}];
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);
    await TAHistory.save('characters',TAUI.state.lib.characters[0],'First draft');
    TAUI.go('backup');
  });
  for(const detached of [false,true]){
    const before=await run(detached=>{
      const row=TAUI.state.lib.characters[0];
      if(detached){
        row.description='Work in this window';
        const flush=TAUI.flush;TAUI.flush=async()=>{TAUI.flush=flush;return false;};
      }
      const encode=TAFormats.backupBlob;
      TAFormats.backupBlob=async packet=>{
        TAFormats.backupBlob=encode;
        await new Promise(done=>{window.continueBackupEncoding=done;});
        return encode(packet);
      };
      return row.description;
    },detached);
    const downloading=download('#save-backup');
    if(detached){await wait(()=>!!document.querySelector('[data-act=export]'),'detached export choice');await click('[data-act=export]');}
    await wait(()=>typeof window.continueBackupEncoding==='function','captured export snapshot');
    await run(()=>{TAUI.go('home');TAUI.go('backup');});
    assert.ok(await run(()=>{
      const button=document.querySelector('#save-backup');
      return button.disabled && button.getAttribute('aria-busy')==='true' && button.textContent===TAUI.t('正在导出整库…');
    }), 'the active export stays visible when returning to Backup');
    await run(async()=>{
      const card=TAUI.state.lib.characters[0];card.description='Later revision';
      TAUI.markDirty('characters',card.id);if(!await TAUI.flush())throw Error('Could not save later revision');
      await TAHistory.save('characters',card,'Later draft');
      const resume=window.continueBackupEncoding;delete window.continueBackupEncoding;resume();
    });
    const packet=JSON.parse((await downloading).bytes);
    await wait(()=>!document.querySelector('#save-backup').disabled,'export available again');
    assert.equal(packet.library.characters[0].description,before);
    assert.equal(packet.workState.versions.length,detached?2:1);
  }
  await open('backup');
  assert.deepEqual(await run(async()=>[TAUI.state.lib.characters[0].description,(await TALibraryDB.workingState()).state.versions.length]),
    ['Later revision',3]);
  console.log('Backup controls verified six languages, local-date downloads, round trips and independent committed and unsaved-window export snapshots.');
});
