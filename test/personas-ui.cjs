'use strict';
const assert = require('node:assert/strict');
const suite = require('./desktop-fixture.cjs');

suite('personas',async ({open,run,wait,click,input,file,download,win}) => {
  await open('index');
  await run(async () => {
    TAI18n.save({lang:'en'});
    const lib = TAStore.emptyLibrary();
    lib.worldBooks = [{id:0,name:'Port Atlas',entries:[]},{id:'second',name:'Port Atlas',entries:[]}];
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);
    TAUI.go('personas');
  });
  await wait(() => !!document.querySelector('[data-persona-new]'),'empty persona manager');
  assert.equal(await run(() => document.querySelector('[data-persona-export]').disabled),true);
  await click('[data-persona-new]');
  await wait(() => TAUI.state.lib.personas.length === 1 && !!document.querySelector('#persona-form'),'new local persona');
  const rowId = await run(() => TAUI.state.sel.persona);
  const avatar = await run(() => TAUI.state.lib.personas[0].avatarKey);
  const field = name => '#persona-form [data-field="'+name+'"]';
  const select = (selector,value) => run((selector,value) => {
    const control = document.querySelector(selector);
    control.value = String(value);
    control.dispatchEvent(new Event('change',{bubbles:true}));
  },selector,value);
  await input(field('name'),'Iris');
  await input(field('title'),'Pilot');
  await input(field('description'),'{{user}} keeps <logs> & maps.');
  assert.match(await run(() => document.querySelector('[data-persona-preview]').textContent),/Iris keeps <logs> & maps\./);
  await select(field('position'),4);
  await input(field('depth'),'7');
  await select(field('role'),1);
  await select(field('worldBookId'),0);
  assert.equal(await run(() => document.querySelector('[data-field=lorebook]').readOnly),true);
  assert.match(await run(() => document.querySelector('[data-field=worldBookId]').selectedOptions[0].textContent),/0/);
  await click('[data-persona-default]');
  await wait(() => TAPersonas.defaultId(TAUI.state.lib,'default-user') === TAUI.state.sel.persona && TAUI.state.save === 'saved','default and concurrent text edits saved');

  await run(() => {
    const original = TAUI.pickFile;
    TAUI.pickFile = async () => {
      TAUI.pickFile = original;
      const c = document.createElement('canvas');
      c.width=6;c.height=4;const ctx=c.getContext('2d');ctx.fillStyle='#407489';ctx.fillRect(0,0,6,4);
      return new File([await new Promise(ok => c.toBlob(ok,'image/png'))],'iris.png',{type:'image/png'});
    };
  });
  await click('[data-persona-portrait-import]');
  await wait(() => !!document.querySelector('[data-persona-preview] img') && !document.querySelector('[data-persona-portrait-export]').disabled,'actual portrait preview and PNG command');
  const picture = await download('[data-persona-portrait-export]');
  assert.deepEqual([...picture.bytes.subarray(0,8)],[137,80,78,71,13,10,26,10]);
  assert.deepEqual([picture.bytes.readUInt32BE(16),picture.bytes.readUInt32BE(20)],[6,4]);
  assert.equal(picture.filename,avatar);

  let exported = JSON.parse((await download('[data-persona-export]')).bytes.toString('utf8'));
  assert.equal(exported.personas[avatar],'Iris');
  assert.equal(exported.default_persona,avatar);
  const first = exported.persona_descriptions[avatar];
  assert.deepEqual([first.title,first.description,first.position,first.depth,first.role,first.lorebook],
    ['Pilot','{{user}} keeps <logs> & maps.',4,7,1,'Port Atlas']);
  assert.doesNotMatch(JSON.stringify(exported),/data:image|avatarAssetId|worldBookId/);
  await win.webContents.reload();
  await wait(() => document.querySelector('#persona-form [data-field=name]')?.value === 'Iris' &&
    !!document.querySelector('[data-persona-preview] img'),'reopen the chosen identity with its portrait');
  assert.deepEqual(await run(() => [TAUI.state.sel.persona,TAUI.state.lib.personas[0].worldBookId]),[rowId,0]);

  const backup = structuredClone(exported);
  backup.personas['twin.png'] = 'Iris';
  backup.persona_descriptions['twin.png'] = {...first,title:'Cartographer',lorebook:'Foreign atlas',connections:[{type:'character',id:'synthetic.png'}]};
  backup.persona_descriptions[avatar].description = 'From the second edition.';
  backup.default_persona='twin.png';
  await file(backup,'personas_profile.json');await click('[data-persona-import]');
  await wait(() => document.querySelectorAll('[data-persona-choice]').length === 2,'native backup change preview');
  const review = await run(key => {
    const original = [...document.querySelectorAll('[data-persona-choice]')].find(el => el.dataset.personaChoice === key);
    const row = original.closest('article');
    row.querySelector('summary').click();
    return [original.checked,document.querySelector('[data-persona-choice="twin.png"]').checked,row.querySelector('details').textContent,
      document.querySelector('[data-persona-import-default]').checked];
  },avatar);
  assert.deepEqual([review[0],review[1],review[3]],[false,true,false]);
  assert.match(review[2],/keeps <logs>/);assert.match(review[2],/second edition/);
  await click('[data-act=import]');
  await wait(() => TAUI.state.lib.personas.length === 2 && TAUI.state.lib.personas.find(p => p.id === TAUI.state.sel.persona)?.avatarKey === 'twin.png','selected addition saved');
  assert.equal(await run(id => TAStore.byId(TAUI.state.lib.personas,id).description,rowId),first.description);
  await file(backup);await click('[data-persona-import]');
  await wait(() => document.querySelector('[data-persona-choice="twin.png"]')?.disabled === true,'identical avatar distinguished from its namesake');
  await click('[data-persona-choice="'+avatar+'"]');await click('[data-persona-import-default]');await click('[data-act=import]');
  await wait(() => TAUI.state.lib.personas.find(p => p.id === TAUI.state.sel.persona)?.description === 'From the second edition.','confirmed conflict saved');
  exported = JSON.parse((await download('[data-persona-export]')).bytes.toString('utf8'));
  assert.equal(exported.default_persona,'twin.png');
  assert.equal(exported.persona_descriptions['twin.png'].lorebook,'Foreign atlas');
  assert.deepEqual(exported.persona_descriptions['twin.png'].connections,backup.persona_descriptions['twin.png'].connections);
  const before = await run(async id => (await TAHistory.list('personas',id)).map(row => row.value.description),rowId);
  assert.ok(before.includes(first.description));

  // A backup can carry only a default change. The author must still choose it.
  const noDefault = {...exported,default_persona:null};
  await file(noDefault);await click('[data-persona-import]');
  await wait(() => !!document.querySelector('[data-persona-import-default]'),'default-only import preview');
  assert.ok(await run(() => document.querySelector('[data-act=import]').disabled &&
    [...document.querySelectorAll('[data-persona-choice]')].every(input => input.disabled)));
  await click('[data-persona-import-default]');await click('[data-act=import]');
  await wait(() => TAPersonas.defaultId(TAUI.state.lib,'default-user') === null &&
    [...document.querySelectorAll('.toast-message')].some(el => el.textContent === TAUI.t('persona.defaultUpdated')),'default-only update reported');

  await run(() => document.querySelector('.revision-panel').open = true);
  await wait(() => !!document.querySelector('.revision-panel [data-snapshot]'),'manual persona snapshot control');
  await click('.revision-panel [data-snapshot]');
  await wait(() => document.querySelector('.revision-panel [role=status]').textContent === TAUI.t('快照已保存'),'manual persona snapshot saved');
  await input('[data-persona-search]','Cartographer');
  assert.deepEqual(await run(() => [...document.querySelectorAll('[data-persona-open]')].map(el => el.querySelector('small').textContent)),['twin.png']);
  await input('[data-persona-search]','');
  await select(field('worldBookId'),'');
  await input(field('lorebook'),'Outside this library');
  await run(async () => { await TAUI.flush(); });
  assert.equal((await run(() => TAPersonas.native(TAUI.state.lib.personas[0],TAUI.state.lib))).descriptor.lorebook,'Outside this library');

  await click('[data-persona-other-profile]');await input('[data-persona-profile-name]','table-two');await click('[data-act=use]');
  await wait(() => document.querySelector('[data-persona-profile]')?.value==='table-two' && !document.querySelector('#persona-form'),'new profile with no identities');
  await file(backup);await click('[data-persona-import]');
  await wait(() => [...document.querySelectorAll('[data-persona-choice]')].filter(el => el.checked).length===2,'same avatar keys are new in a second profile');
  await click('[data-act=import]');
  await wait(() => TAUI.state.lib.personas.length === 4 && !!document.querySelector('#persona-form'),'second profile saved');
  assert.equal(await run(() => document.querySelectorAll('[data-persona-open]').length),2);
  const other = JSON.parse((await download('[data-persona-export]')).bytes.toString('utf8'));
  assert.deepEqual(Object.keys(other.personas).sort(),Object.keys(backup.personas).sort());
  assert.equal(other.default_persona,'twin.png');

  const twinId = await run(() => TAUI.state.lib.personas.find(p => p.profile==='table-two' && p.avatarKey==='twin.png').id);
  await run(id => TAUI.openAddress('personas.html#'+encodeURIComponent(id)),twinId);
  const deleted = await run(() => TAUI.state.sel.persona);
  await click('[data-persona-delete]');await wait(() => !!document.querySelector('#modal-root [data-act=no]'),'delete confirmation');
  await click('#modal-root [data-act=no]');
  assert.equal(await run(() => TAUI.state.lib.personas.length),4);
  await click('[data-persona-delete]');await wait(() => !!document.querySelector('#modal-root [data-act=yes]'),'confirm intentional removal');
  await click('#modal-root [data-act=yes]');
  await wait(() => TAUI.state.lib.personas.length === 3 && !!document.querySelector('[data-toast-id^="removed-personas-"] .toast-action'),'deletion can be undone');
  assert.equal(await run(() => TAPersonas.defaultId(TAUI.state.lib,'table-two')),null);
  await click('[data-toast-id^="removed-personas-"] .toast-action');
  await wait(id => !!TAStore.byId(TAUI.state.lib.personas,id),'deleted identity restored',deleted);
  assert.equal(await run(() => TAPersonas.defaultId(TAUI.state.lib,'table-two')),twinId);
  await select('[data-persona-profile]','default-user');
  await run(id => TAUI.openAddress('personas.html?field=description&from=0&to=4#'+encodeURIComponent(id)),rowId);
  assert.deepEqual(await run(() => [document.activeElement.dataset.field,document.activeElement.selectionStart,document.activeElement.selectionEnd]),
    ['description',0,4],'global search navigation focuses the chosen persona field');
  await file({characters:[]});await click('[data-persona-import]');
  await wait(() => [...document.querySelectorAll('.toast-error .toast-message')].some(e =>
    e.textContent === TAUI.t('persona.formatBackup')),'invalid persona input reported');
  assert.equal(await run(() => TAUI.state.lib.personas.length),4);

  const changed = JSON.parse((await download('[data-persona-export]')).bytes.toString('utf8'));
  changed.persona_descriptions[avatar].description='Proposed by the older backup.';
  await file(changed);await click('[data-persona-import]');
  await wait(() => !!document.querySelector('[data-persona-choice]'),'preview before a newer local edit');
  await click('[data-persona-choice="'+avatar+'"]');
  await run(async id => {
    TAStore.byId(TAUI.state.lib.personas,id).description='More recent than the preview.';
    TAUI.markDirty('personas',id);await TAUI.flush();
  },rowId);
  await click('[data-act=import]');
  await wait(() => [...document.querySelectorAll('.toast-error .toast-message')].some(e =>
    e.textContent === TAUI.t('persona.formatStale')),'stale import rejected');
  assert.equal(await run(id => TAStore.byId(TAUI.state.lib.personas,id).description,rowId),'More recent than the preview.');

  const large = {personas:{},persona_descriptions:{},default_persona:'reader-24.png'};
  for (let i=0; i<27; i++) {
    const key='reader-'+i+'.png';large.personas[key]='Long shelf '+i;large.persona_descriptions[key]={};
  }
  await file(large);await click('[data-persona-import]');
  await wait(() => document.querySelectorAll('[data-persona-choice]').length===24,'paged native import review');
  await click('[data-persona-choice="reader-0.png"]');
  await click('#modal-root [data-next]');
  assert.equal(await run(() => document.querySelectorAll('[data-persona-choice]').length),3);
  await click('[data-persona-choice="reader-24.png"]');
  assert.equal(await run(() => document.querySelector('[data-persona-import-default]').disabled),true);
  await click('#modal-root [data-prev]');
  assert.equal(await run(() => document.querySelector('[data-persona-choice="reader-0.png"]').checked),false);
  await click('#modal-root [data-act=cancel]');
  assert.equal(await run(() => TAUI.state.lib.personas.length),4);

  win.setContentSize(420,800);
  for (const lang of ['en','zh','ja','ko','ru','th']) {
    const sizes = await run(lang => {
      TAI18n.save({lang});TAI18n.apply();TAUI.renderStage();
      const panel=document.querySelector('[data-persona-manager]');
      return {newLabel:panel.querySelector('[data-persona-new]').textContent===TAUI.t('persona.new'),
        raw:/\bpersona\.[A-Za-z]/.test(panel.textContent), widths:[panel,...panel.querySelectorAll('.persona-shelf,.persona-form,.persona-preview')].map(n => [n.clientWidth,n.scrollWidth])};
    },lang);
    assert.ok(sizes.newLabel && !sizes.raw && sizes.widths.every(([visible,scroll]) => visible && scroll <= visible+2),lang+' '+JSON.stringify(sizes));
  }
  console.log('Persona editing, native backup conflicts, profile-specific defaults, portrait PNG, duplicate names, snapshots, field navigation, deletion, restart and six-language narrow layouts passed.');
});
