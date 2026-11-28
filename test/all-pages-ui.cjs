'use strict';
const assert = require('node:assert/strict');
const suite = require('./desktop-fixture.cjs');
const {appPages} = require('../electron/navigation');

suite('all-pages', async ({open, run, win, click, wait}) => {
  const routes = appPages.map(file => file === 'index.html' ? 'home' : file.slice(0, -5));
  async function checkSidebarLabels() {
    const labels = await run(() => TAUI.ROUTES.map(({id, label}) => {
      const button = document.querySelector('[data-nav="' + id + '"]');
      return {id, expected: TAI18n.t(label), text: button.querySelector('[data-label]').textContent,
        title: button.title, accessible: button.getAttribute('aria-label')};
    }));
    for (const {id, expected, text, title, accessible} of labels) {
      assert.deepEqual([text, title, accessible], [expected, expected, expected], id + ' navigation labels');
    }
    const expected = labels.find(row => row.id === 'personas').expected;
    assert.notEqual(expected, 'persona.titlePage');
    const debuggerApi = win.webContents.debugger;
    debuggerApi.attach('1.3');
    try {
      const {root} = await debuggerApi.sendCommand('DOM.getDocument');
      const {nodeId} = await debuggerApi.sendCommand('DOM.querySelector', {nodeId: root.nodeId, selector: '[data-nav=personas]'});
      const {nodes} = await debuggerApi.sendCommand('Accessibility.getPartialAXTree', {nodeId, fetchRelatives: false});
      assert.equal(nodes.find(node => node.role?.value === 'button')?.name?.value, expected, 'player persona screen-reader name');
    } finally {
      debuggerApi.detach();
    }
  }
  await open('index');
  await checkSidebarLabels();
  const observed = await run(() => TAUI.ROUTES.map(route => route.id));
  assert.deepEqual([...observed].sort(), [...routes].sort(), 'all sidebar and direct desktop routes are registered');
  for (const file of appPages) {
    await open(file.slice(0, -5));
    const startup = await run(() => [TAUI.state.route, !!document.querySelector('#stage > *'),
      document.querySelector('#stage').innerText.includes('这一页没有画出来')]);
    assert.deepEqual(startup, [file === 'index.html' ? 'home' : file.slice(0, -5), true, false], file);
  }
  await run(() => {
    window.routeErrors = [];
    window.addEventListener('error', event => { if (event.error) routeErrors.push(String(event.error)); });
    window.addEventListener('unhandledrejection', event => routeErrors.push(String(event.reason)));
  });
  for (const lang of ['en', 'zh', 'ja', 'ru', 'ko', 'th']) {
    await click('[data-shell=settings]');
    await wait(() => !!document.querySelector('#set-lang'), 'language selector');
    await run(lang => {
      const select = document.getElementById('set-lang');
      select.value = lang; select.dispatchEvent(new Event('change', {bubbles:true}));
    }, lang);
    await click('#set-close');
    await wait(() => !document.querySelector('#modal-root.show'), 'settings closed');
    await checkSidebarLabels();
    const result = await run(async routes => {
      const problems = [];
      for (const id of routes) {
        document.querySelector('[data-nav="' + id + '"]').click();
        const stage = document.getElementById('stage');
        if (TAUI.state.route !== id || !stage.firstElementChild || stage.innerText.includes('这一页没有画出来')) problems.push(id);
      }
      await new Promise(resolve => requestAnimationFrame(resolve));
      return {problems, errors: window.routeErrors};
    }, routes);
    assert.deepEqual(result, {problems: [], errors: []}, lang);
  }
  await open('personas');
  assert.equal(await run(() => document.documentElement.lang), 'th', 'saved language after reopening');
  await click('[data-workspace=sidebar]');
  assert.equal(await run(() => getComputedStyle(document.querySelector('[data-nav=personas] [data-label]')).display), 'none');
  await checkSidebarLabels();
  await click('[data-workspace=sidebar]');
  // A narrow screen must still expose native actions for the new manager.
  win.setContentSize(420, 800);
  const dimensions = await run(() => {
    TAUI.go('personas');
    const panel = document.querySelector('[data-persona-manager]');
    return {width: panel.clientWidth, content: panel.scrollWidth, actions: !!panel.querySelector('[data-persona-import]')};
  });
  assert.ok(dimensions.actions && dimensions.width > 0 && dimensions.content <= dimensions.width + 2, JSON.stringify(dimensions));
  console.log('Opened all ' + routes.length + ' entry points. Verified sidebar text, tooltips and accessible names in six languages, after reload and with the sidebar collapsed.');
});
