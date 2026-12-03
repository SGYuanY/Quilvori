'use strict';
const assert = require('node:assert/strict');
const suite = require('./desktop-fixture.cjs');

suite('tutorial-navigation', async ({open, run, wait, click, input, key, download}) => {
  await open('index');
  await run(async () => {
    await TAUI.commitLibrary(TAStore.emptyLibrary(), [], true);
    TAUI.renderStage();
  });
  async function switchLanguage(lang) {
    await click('[data-workspace="settings"]');
    await wait(() => !!document.querySelector('#set-lang'), 'language settings');
    await run(value => {
      const select = document.querySelector('#set-lang');
      select.value = value;
      select.dispatchEvent(new Event('change', {bubbles:true}));
    }, lang);
    await click('#set-close');
    await wait(() => !document.querySelector('#modal-root.show'), 'settings closed');
  }
  async function openCommand() {
    key('K', ['control']);
    await wait(() => document.activeElement.id === 'workspace-command-input', 'command input focused');
    const labels = await run(() => {
      const panel = document.querySelector('#workspace-command');
      return [
        [panel.querySelector('[role="dialog"]').ariaLabel, TAUI.t('搜索或跳转')],
        [panel.querySelector('input').placeholder, TAUI.t('搜索页面、角色、条目或正文…')],
        [panel.querySelector('.ws-command-label').textContent, TAUI.t('页面与资料')],
        [panel.querySelector('footer > span:last-child').textContent, 'Esc ' + TAUI.t('关闭')],
      ];
    });
    for (const [actual, expected] of labels) assert.equal(actual, expected);
  }

  await openCommand();
  key('Escape');
  await wait(() => document.querySelector('#workspace-command').hidden, 'command closed');
  for (const lang of ['zh','en']) {
    await switchLanguage(lang);
    await run(() => { document.querySelector('.nav-tools').open = false; });
    await openCommand();
    await input('#workspace-command-input', 'tutorial');
    key('Return');
    await wait(() => TAUI.state.route === 'tutorial' && document.querySelector('[data-nav=tutorial]').checkVisibility(), 'secondary destination revealed');
    await click('#walk-demo');
    const sample = await run(() => document.querySelector('#walk-out').innerText);
    assert.match(sample, /Mira/);
    if (lang === 'zh') assert.match(sample, /灯塔日志/);
    else {
      assert.match(sample, /Lighthouse Log/);
      assert.match(sample, /Character Management/);
      assert.match(sample, /World Info/);
      assert.doesNotMatch(sample, /\p{Script=Han}/u);
    }
    await click('[data-nav=home]');
  }
  assert.deepEqual(await run(() => [TAUI.state.lib.characters.length, TAUI.state.lib.worldBooks.length]), [0,0]);

  for (const route of ['groups','assets','quick','script']) {
    await click('[data-nav='+route+']');
    const message = await run(() => document.querySelector('#stage .empty').innerText);
    assert.match(message, /[A-Za-z]/, route);
    assert.doesNotMatch(message, /\p{Script=Han}/u, route);
  }
  await run(async () => {
    const lib = TAStore.emptyLibrary();
    lib.characters.push({id:'owner', name:'User manuscript', description:'Unpublished card'});
    lib.worldBooks.push({id:'notes', name:'Private notebook', entries:[]});
    await TAUI.commitLibrary(TAStore.verify(lib), [], true);
  });
  await open('tutorial');
  const before = await run(() => JSON.stringify(TAUI.state.lib));
  await click('#walk-demo');
  const guide = await run(() => document.querySelector('#stage').innerText);
  assert.match(guide, /Import character JSON through Character Management/);
  assert.doesNotMatch(guide, /User manuscript|Private notebook/);
  const card = await download('[data-sample-card]');
  const book = await download('[data-sample-book]');
  assert.equal(card.filename, 'Mira.json');
  assert.equal(book.filename, 'Lighthouse Log.json');
  const decoded = await run((cardBytes, bookBytes) => {
    const c = TAFormats.cardToCharacter(JSON.parse(cardBytes));
    const b = TAFormats.worldInfoToBook(JSON.parse(bookBytes));
    return [c.name, c.description, b.name, b.entries.length, b.entries[0].keys];
  }, card.bytes.toString('utf8'), book.bytes.toString('utf8'));
  assert.deepEqual(decoded, ['Mira', 'Mira tends the harbor lighthouse.', 'Lighthouse Log', 1, ['Harbor beacon']]);
  await open('tutorial');
  assert.equal(await run(() => JSON.stringify(TAUI.state.lib)), before, 'tutorial left the saved library intact');
  console.log('Language switch, command navigation, English empty states and independent, importable tutorial files passed.');
});
