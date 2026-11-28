'use strict';
const assert = require('node:assert/strict');
const suite = require('./desktop-fixture.cjs');
const {appPages} = require('../electron/navigation');

suite('all-pages', async ({open, run, win}) => {
  const routes = appPages.map(file => file === 'index.html' ? 'home' : file.slice(0, -5));
  await open('index');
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
    const result = await run(async (lang, routes) => {
      TAI18n.save({lang}); TAI18n.apply();
      const problems = [];
      for (const id of routes) {
        document.querySelector('[data-nav="' + id + '"]').click();
        const stage = document.getElementById('stage');
        if (TAUI.state.route !== id || !stage.firstElementChild || stage.innerText.includes('这一页没有画出来')) problems.push(id);
      }
      await new Promise(resolve => requestAnimationFrame(resolve));
      return {problems, errors: window.routeErrors};
    }, lang, routes);
    assert.deepEqual(result, {problems: [], errors: []}, lang);
  }
  // A narrow screen must still expose native actions for the new manager.
  win.setContentSize(420, 800);
  const dimensions = await run(() => {
    TAUI.go('personas');
    const panel = document.querySelector('[data-persona-manager]');
    return {width: panel.clientWidth, content: panel.scrollWidth, actions: !!panel.querySelector('[data-persona-import]')};
  });
  assert.ok(dimensions.actions && dimensions.width > 0 && dimensions.content <= dimensions.width + 2, JSON.stringify(dimensions));
  console.log('Opened all ' + routes.length + ' HTML entry points directly and exercised sidebar navigation in all six languages.');
});
