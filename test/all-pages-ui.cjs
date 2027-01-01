'use strict';
const assert = require('node:assert/strict');
const suite = require('./desktop-fixture.cjs');
const {appPages} = require('../electron/navigation');

suite('all-pages', async ({open, run, win, click, input, wait}) => {
  const routes = appPages.map(file => file === 'index.html' ? 'home' : file.slice(0, -5));
  const sidebarArt = {'.brand .mark': 'emblem-small.svg', '.brand .brand-wordmark': 'wordmark-small.svg'};
  async function checkBrandArt(assets) {
    const actual = await run(async selectors => Promise.all(selectors.map(async selector => {
      const image = document.querySelector(selector);
      if (!image) throw Error('Missing brand artwork: ' + selector);
      await image.decode();
      let grayed = false;
      for (let node = image; node; node = node.parentElement) {
        const filters = getComputedStyle(node).filter.matchAll(/grayscale\(([^)]+)\)/g);
        if (Array.from(filters).some(match => parseFloat(match[1]) > 0)) grayed = true;
      }
      return [new URL(image.src).pathname.split('/').pop(), image.checkVisibility(), grayed];
    })), Object.keys(assets));
    assert.deepEqual(actual, Object.values(assets).map(file => [file, true, false]), 'visible, full-color brand artwork');
  }
  async function withDebugger(check) {
    const api = win.webContents.debugger;
    api.attach('1.3');
    try { await check(api); } finally { api.detach(); }
  }
  async function checkScriptFace(lang) {
    await run(() => document.fonts.ready.then(() => true));
    await withDebugger(async api => {
      await api.sendCommand('DOM.enable');
      await api.sendCommand('CSS.enable');
      const {root} = await api.sendCommand('DOM.getDocument');
      const tag = lang === 'zh' ? 'small' : 'span';
      const containers = ['#title .qc-title-pair', '[data-nav=personas] .nav-caption', '.nav-tools > summary .nav-caption'];
      if (lang === 'en') containers.push('.workspace-folders > summary .nav-caption');
      for (const container of containers) {
        const selector = container + ' > ' + tag + '[lang=en]';
        const {nodeId} = await api.sendCommand('DOM.querySelector', {nodeId:root.nodeId, selector});
        assert.ok(nodeId, selector);
        const {fonts} = await api.sendCommand('CSS.getPlatformFontsForNode', {nodeId});
        assert.ok(fonts.some(f => f.familyName === 'Yellowtail' && f.isCustomFont && f.glyphCount > 0),
          lang + ' renders English lettering with the bundled Yellowtail face on ' + container);
      }
      if (lang === 'zh') {
        const {nodeId: folderSubId} = await api.sendCommand('DOM.querySelector', {nodeId:root.nodeId, selector:'.workspace-folders > summary .nav-caption > small'});
        assert.equal(folderSubId, 0, 'zh omits English subtitle on Local folders');
        const {nodeId} = await api.sendCommand('DOM.querySelector', {nodeId:root.nodeId, selector:'#title .qc-title-pair > span:lang(zh)'});
        assert.ok(nodeId, 'Chinese page title node');
        const {fonts} = await api.sendCommand('CSS.getPlatformFontsForNode', {nodeId});
        assert.ok(fonts.some(f => /ZCOOL XiaoWei/i.test(f.familyName) && f.isCustomFont && f.glyphCount > 0),
          'zh renders page headings with the bundled ZCOOL XiaoWei face: ' + JSON.stringify(fonts));
      }
    });
  }
  async function checkSidebarLabels(collapsed = false) {
    const labels = await run(() => {
      const controls = TAUI.ROUTES.map(({id,label}) => [id,label,'[data-nav="'+id+'"]']);
      controls.push(['more','更多工具','.nav-tools > summary'],['folders','本地文件夹','.workspace-folders > summary']);
      return controls.map(([id,label,selector]) => {
        const button = document.querySelector(selector);
        return {id, expected: TAI18n.t(label), text: button.querySelector('[data-label]').textContent,
          title: button.title, accessible: button.getAttribute('aria-label')};
      });
    });
    for (const {id, expected, text, title, accessible} of labels) {
      assert.deepEqual([text, title, accessible], [expected, expected, expected], id + ' navigation labels');
    }
    const expected = labels.find(row => row.id === 'personas').expected;
    assert.notEqual(expected, 'persona.titlePage');
    await withDebugger(async debuggerApi => {
      const {root} = await debuggerApi.sendCommand('DOM.getDocument');
      async function accessibleName(selector, role) {
        const {nodeId} = await debuggerApi.sendCommand('DOM.querySelector', {nodeId: root.nodeId, selector});
        const {nodes} = await debuggerApi.sendCommand('Accessibility.getPartialAXTree', {nodeId, fetchRelatives: false});
        return nodes.find(node => !node.ignored && node.role?.value === role)?.name?.value;
      }
      assert.equal(await accessibleName('[data-nav=personas]', 'button'), expected, 'player persona screen-reader name');
      if (collapsed) assert.equal(await accessibleName('[data-nav=regex]', 'button'),
        labels.find(row => row.id === 'regex').expected, 'collapsed More tools item screen-reader name');
      const brand = await accessibleName('.brand', 'image');
      assert.match(brand, /Quilvori/, 'English brand name in the accessibility tree');
      assert.match(brand, /叙翎集/, 'Chinese brand name in the accessibility tree');
    });
  }
  await open('index');
  await checkSidebarLabels();
  await withDebugger(async api => {
    for (const [motion, file] of [['reduce', 'quilvori.png'], ['no-preference', 'emblem.svg']]) {
      await api.sendCommand('Emulation.setEmulatedMedia', {features: [{name: 'prefers-reduced-motion', value: motion}]});
      await wait(file => [['.brand .mark','emblem-small.svg'],['.imprint-logo',file]].every(([selector,asset]) => {
        const img = document.querySelector(selector);
        return img?.complete && img.naturalWidth > 0 && new URL(img.currentSrc).pathname.endsWith('/' + asset);
      }), 'loaded brand artwork for ' + motion, file);
    }
    await api.sendCommand('Emulation.setEmulatedMedia', {features: []});
  });
  await input('[data-collection-search]', 'brand regression – no matching works');
  await wait(() => !!document.querySelector('.collection-empty img'), 'collection fallback artwork');
  await checkBrandArt({...sidebarArt, '.imprint-logo': 'emblem.svg', '.imprint-wordmark': 'wordmark.svg',
    '.collection-empty img': 'emblem-small.svg'});
  await input('[data-collection-search]', '');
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
  const english = new Map();
  for (const lang of ['en', 'zh', 'en', 'ja', 'ru', 'ko', 'th']) {
    await click('[data-shell=settings]');
    await wait(() => !!document.querySelector('#set-lang'), 'language selector');
    if (lang === 'zh') {
      const settingsLayout = await run(() => ({
        cards: document.querySelectorAll('.ws-settings .qv-settings-card').length,
        headingHidden: !!document.querySelector('[data-model-heading]')?.hidden,
        appearanceCard: ['#set-motion', '#set-boot-animation', '#set-teach'].every(
          sel => !!document.querySelector('#settings-appearance-panel .qv-settings-card ' + sel)
        ),
      }));
      assert.ok(settingsLayout.cards >= 6 && settingsLayout.headingHidden && settingsLayout.appearanceCard, JSON.stringify(settingsLayout));
    }
    await run(lang => {
      const select = document.getElementById('set-lang');
      select.value = lang; select.dispatchEvent(new Event('change', {bubbles:true}));
    }, lang);
    await click('#set-close');
    await wait(() => !document.querySelector('#modal-root.show'), 'settings closed');
    await checkSidebarLabels();
    const result = await run(async routes => {
      const problems = [], captions = [], layoutChecks = {};
      function capture(key, host, selector, expected) {
        const caption = host.querySelector(selector);
        if (!caption) throw Error('Missing caption on ' + key);
        const lines = [...caption.children].map(node => [node.localName, node.lang.split('-')[0], node.textContent.trim(),
          getComputedStyle(node).fontFamily.split(',')[0].trim().replace(/^["']|["']$/g,'')]);
        captions.push({key,expected,lines,words:host.textContent.replace(/\s/g,'')});
      }
      for (const {id,label} of TAUI.ROUTES) {
        capture('nav/'+id,document.querySelector('[data-nav="'+id+'"]'),'.nav-caption',TAI18n.t(label));
      }
      capture('more',document.querySelector('.nav-tools > summary'),'.nav-caption',TAI18n.t('更多工具'));
      capture('folders',document.querySelector('.workspace-folders > summary'),'.nav-caption',TAI18n.t('本地文件夹'));
      for (const id of routes) {
        document.querySelector('[data-nav="' + id + '"]').click();
        const stage = document.getElementById('stage');
        if (TAUI.state.route !== id || !stage.firstElementChild || stage.innerText.includes('这一页没有画出来')) problems.push(id);
        const meta = TAUI.ROUTES.find(route => route.id === id);
        const expected = (TAI18n.prefs.lang === 'en' && meta.englishTitle) || TAI18n.t(meta.title);
        capture('header/'+id,document.querySelector('#title'),'.qc-title-pair',expected);
        if (id === 'home') {
          capture('gallery',stage.querySelector('#collection-heading'),'.qc-title-pair',expected);
          const navList = document.querySelector('.nav-list');
          const foldersSummary = document.querySelector('.workspace-folders > summary');
          const savePill = document.getElementById('save-pill');
          layoutChecks.homeOverflow = [stage.scrollWidth - stage.clientWidth, navList.scrollWidth - navList.clientWidth];
          layoutChecks.topbarPills = {
            foldersH: foldersSummary ? Math.round(foldersSummary.getBoundingClientRect().height) : 0,
            savePillH: savePill ? Math.round(savePill.getBoundingClientRect().height) : 0,
            savePad: savePill ? parseFloat(getComputedStyle(savePill).paddingRight) : 0,
            fxLayer: !!document.querySelector('#qv-fx-layer .qv-cursor-halo'),
          };
        }
        if (id === 'lore') {
          const board = stage.querySelector('.board-layout'), aux = stage.querySelector('#lore-aux-dock');
          layoutChecks.loreBoardFirst = !!(board && aux && (board.compareDocumentPosition(aux) & Node.DOCUMENT_POSITION_FOLLOWING));
        }
        if (id === 'characters') {
          const body = stage.querySelector('#char-body'), aux = stage.querySelector('#char-aux-dock');
          layoutChecks.charBodyFirst = !!(body && aux && (body.compareDocumentPosition(aux) & Node.DOCUMENT_POSITION_FOLLOWING));
        }
        if (id === 'graph') {
          const work = stage.querySelector('.work'), assist = stage.querySelector('.ai-assist');
          const edgeText = stage.querySelector('#graph-svg [data-edge] text');
          layoutChecks.graphCanvasFirst = !!(work && assist && (work.compareDocumentPosition(assist) & Node.DOCUMENT_POSITION_FOLLOWING));
          layoutChecks.graphEdgeText = !edgeText || (edgeText.hasAttribute('data-no-translate') && getComputedStyle(edgeText).paintOrder.includes('stroke'));
        }
        if (id === 'timeline') {
          const items = [...stage.querySelectorAll('#tl .tl-item')].map(el => el.getBoundingClientRect());
          layoutChecks.timelineStacked = items.length < 2 || items[1].top >= items[0].bottom - 1;
          layoutChecks.timelineSummaryLocalized = TAI18n.load().lang !== 'en' || TAUI.t('摘要') === 'Summary';
        }
        if (id === 'memory') {
          const frame = stage.querySelector('.qv-memory-grid #memory-preview.memory-frame');
          layoutChecks.memoryDarkFrame = !!(frame && getComputedStyle(frame).backgroundColor !== 'rgb(255, 255, 255)');
        }
        if (id === 'prompts') {
          layoutChecks.nativeShelf=!!stage.querySelector('[data-prompts-pane=native]') && !stage.querySelector('[data-prompts-tab]');
          const lib=TAUI.state.lib,original=lib.promptPresets,selected=TAUI.state.sel.preset;
          try{
            lib.promptPresets=[{id:0,name:'Legacy',blocks:[{id:0,name:'Rule',role:'system',kind:'system',enabled:true,content:'Test'}]}];
            TAUI.openAddress('prompts.html?tab=legacy');
            const handle = stage.querySelector('#blocks .block .handle');
            layoutChecks.promptHead = !!stage.querySelector('#blocks .block .qv-block-head');
            layoutChecks.promptGrip = !!(handle && handle.querySelector('svg') && getComputedStyle(handle).writingMode === 'horizontal-tb');
          }finally{
            lib.promptPresets=original;TAUI.state.sel.preset=selected;TAUI.openAddress('prompts.html');
          }
        }
        if (id === 'assets') {
          const card = stage.querySelector('.asset-card');
          layoutChecks.assetCard = card ? {
            badge: card.querySelector('.qv-asset-badge')?.textContent?.trim() || '',
            title: card.querySelector('.qv-asset-meta b')?.textContent?.trim() || '',
            size: card.querySelector('.qv-asset-meta small')?.textContent?.trim() || '',
          } : null;
        }
      }
      await new Promise(resolve => requestAnimationFrame(resolve));
      return {problems, errors: window.routeErrors, captions, layoutChecks};
    }, routes);
    assert.deepEqual(result.problems, [], lang);
    assert.deepEqual(result.errors, [], lang);
    assert.ok(result.layoutChecks.homeOverflow[0] <= 0 && result.layoutChecks.homeOverflow[1] <= 0, lang + ' no horizontal overflow ' + JSON.stringify(result.layoutChecks.homeOverflow));
    assert.ok(result.layoutChecks.topbarPills.foldersH > 0 && result.layoutChecks.topbarPills.foldersH <= 42 && result.layoutChecks.topbarPills.savePillH > 0 && result.layoutChecks.topbarPills.savePillH <= 42 && result.layoutChecks.topbarPills.savePad >= 10 && result.layoutChecks.topbarPills.fxLayer, lang + ' compact topbar pills and stardust cursor layer ' + JSON.stringify(result.layoutChecks.topbarPills));
    assert.equal(result.layoutChecks.loreBoardFirst, true, lang + ' world-book board appears above auxiliary dock');
    assert.equal(result.layoutChecks.charBodyFirst, true, lang + ' character editor appears above auxiliary dock');
    assert.equal(result.layoutChecks.graphCanvasFirst, true, lang + ' graph canvas appears above AI assist');
    assert.equal(result.layoutChecks.graphEdgeText, true, lang + ' graph edge labels stay untranslated with legible stroke halo');
    assert.equal(result.layoutChecks.timelineStacked, true, lang + ' story journal entries stack vertically along the timeline rail');
    assert.equal(result.layoutChecks.timelineSummaryLocalized, true, lang + ' story journal beat summary label is localized');
    assert.equal(result.layoutChecks.memoryDarkFrame, true, lang + ' HTML memory uses dark-aware glass preview frame');
    assert.equal(result.layoutChecks.promptHead, true, lang + ' prompt block renders single-row header');
    assert.equal(result.layoutChecks.nativeShelf,true,lang+' opens the native preset workspace without tabs');
    assert.equal(result.layoutChecks.promptGrip, true, lang + ' prompt block drag handle uses horizontal SVG grip across all locales');
    if (lang === 'zh' && result.layoutChecks.assetCard) {
      assert.ok(['头像', '表情', '背景'].includes(result.layoutChecks.assetCard.badge), 'localized asset badge ' + JSON.stringify(result.layoutChecks.assetCard));
      assert.ok(result.layoutChecks.assetCard.title.length > 0 && /KB$/.test(result.layoutChecks.assetCard.size), 'separated asset title and size');
    }
    for (const {key,expected,lines,words} of result.captions) {
      const where=lang+' '+key;
      const expectSub = lang === 'zh' && key !== 'folders';
      assert.deepEqual(lines.map(([tag,language]) => [tag,language]),
        expectSub ? [['span','zh'],['small','en']] : [['span',lang]], where);
      assert.equal(words,lines.map(line => line[2]).join('').replace(/\s/g,''), where+' has only the requested text');
      assert.equal(lines[0][2],expected,where+' uses its localized title');
      for (const [,language,,face] of lines) if (language === 'en') assert.equal(face,'Yellowtail',where+' script lettering');
      if (lang === 'en') {
        const text=lines[0][2];
        assert.match(text,/[A-Za-z]/,where);
        assert.doesNotMatch(text,/\p{Script=Han}|\w+\.\w+/u,where);
        english.set(key,text);
      } else if (expectSub) assert.equal(lines[1][2],english.get(key),where+' uses the English interface title');
    }
    if (lang === 'en' || lang === 'zh') await checkScriptFace(lang);
  }
  await open('personas');
  assert.equal(await run(() => document.documentElement.lang), 'th', 'saved language after reopening');
  await checkBrandArt(sidebarArt);
  await click('[data-workspace=sidebar]');
  assert.equal(await run(() => document.querySelector('[data-nav=personas] .nav-caption').checkVisibility()), false);
  await checkSidebarLabels(true);
  await click('[data-workspace=sidebar]');
  // A narrow screen must still expose native actions for the new manager.
  win.setContentSize(420, 800);
  const dimensions = await run(() => {
    TAUI.go('personas');
    const panel = document.querySelector('[data-persona-manager]');
    return {width: panel.clientWidth, content: panel.scrollWidth, actions: !!panel.querySelector('[data-persona-import]')};
  });
  assert.ok(dimensions.actions && dimensions.width > 0 && dimensions.content <= dimensions.width + 2, JSON.stringify(dimensions));
  win.setContentSize(1280, 860);
  await wait(() => window.innerWidth >= 1200, 'desktop viewport restored');
  let imageMotion;
  await withDebugger(async api => {
    const prev = await run(() => TAI18n.load().motion || 'full');
    try {
      await api.sendCommand('Emulation.setEmulatedMedia', {features: [{name: 'prefers-reduced-motion', value: 'no-preference'}]});
      const tiers = await run(async () => {
        TAUI.go('assets');
        TAI18n.save({motion: 'full'}); TAI18n.apply();
        await TAImageStudioPanel.open({mode: 'asset'});
        const dialog = document.querySelector('dialog.image-studio[open]');
        const fullCss = getComputedStyle(dialog);
        const full = {name: fullCss.animationName, dur: parseFloat(fullCss.animationDuration)};
        TAI18n.save({motion: 'gentle'}); TAI18n.apply();
        const gentleDur = parseFloat(getComputedStyle(dialog).animationDuration);
        TAI18n.save({motion: 'off'}); TAI18n.apply();
        const offName = getComputedStyle(dialog).animationName;
        TAI18n.save({motion: 'full'}); TAI18n.apply();
        return {full, gentleDur, offName};
      });
      await api.sendCommand('Emulation.setEmulatedMedia', {features: [{name: 'prefers-reduced-motion', value: 'reduce'}]});
      const reducedName = await run(() => getComputedStyle(document.querySelector('dialog.image-studio[open]')).animationName);
      imageMotion = {...tiers, reducedName};
    } finally {
      await api.sendCommand('Emulation.setEmulatedMedia', {features: []});
      await run(saved => { TAImageStudioPanel.close(); TAI18n.save({motion: saved}); TAI18n.apply(); }, prev);
    }
  });
  assert.equal(imageMotion.full.name, 'qv-is-dialog-in', 'image studio uses restrained glass entrance in full motion');
  assert.ok(imageMotion.full.dur > 0 && imageMotion.gentleDur > imageMotion.full.dur, 'gentle motion slows image studio entrance: ' + JSON.stringify(imageMotion));
  assert.equal(imageMotion.offName, 'none', 'off motion disables image studio entrance animation');
  assert.equal(imageMotion.reducedName, 'none', 'OS reduced motion disables image studio entrance animation');
  // Verify T1 framed topbar (A1 no #search), S1 matte sidebar + trash/GitHub footer, organic backplates, F1 glass & L1 home auto-hide live in Electron.
  const frontendCheck = await run(async () => {
    const prevLang = TAI18n.load().lang;
    TAI18n.save({lang: 'zh'});
    TAI18n.apply();
    TAUI.go('studio');
    await new Promise(resolve => requestAnimationFrame(resolve));
    const topEl = document.querySelector('.top');
    const topCss = getComputedStyle(topEl);
    const topRadius = parseFloat(topCss.borderTopLeftRadius);
    const topOverflow = topCss.overflow;
    const topHeight = Math.round(topEl.getBoundingClientRect().height);
    const pairDir = getComputedStyle(document.querySelector('.top h1.qc-page-title .qc-title-pair')).flexDirection;
    const zhBox = document.querySelector('.top h1.qc-page-title .qc-title-pair > span').getBoundingClientRect();
    const enBox = document.querySelector('.top h1.qc-page-title .qc-title-pair > small').getBoundingClientRect();
    const toggleBox = document.querySelector('.top [data-workspace=sidebar]').getBoundingClientRect();
    const cmdBox = document.querySelector('.top [data-workspace=command]').getBoundingClientRect();
    const hasTopSearch = !!document.querySelector('.top #search');
    const studioH2 = document.querySelector('.ws-studio-heading h2');
    const studioFont = studioH2 ? getComputedStyle(studioH2).fontFamily : '';
    const navTrash = document.querySelector('.nav-foot [data-trash-open]');
    const navGithub = document.querySelector('.nav-foot .qv-github-badge');
    const navOcto = navGithub?.querySelector('svg.qv-octo');
    const navTrashVisible = !!navTrash?.checkVisibility?.();
    const navGithubVisible = !!(navGithub?.checkVisibility?.() && navOcto);
    document.body.classList.add('st-imported-theme');
    const stImportedOctoWidth = Math.round(navOcto?.getBoundingClientRect().width || 999);
    document.body.classList.remove('st-imported-theme');
    const theme = TAUI.ensureTheme();
    const prevUseRooms = theme.useRoomPalette;
    const prevVars = {...theme.vars};
    const noir = TARoomTheme.presets.find(p => p.id === 'noir-couture');
    theme.useRoomPalette = false;
    Object.assign(theme.vars, noir.vars);
    TAUI.applyTheme();
    const noirPresetAttr = document.body.dataset.themePreset;
    const noirMainBg = getComputedStyle(document.querySelector('.main')).backgroundImage;
    const noirNavBg = getComputedStyle(document.querySelector('.nav')).backgroundImage;
    const noirEdgeMid = getComputedStyle(document.body).getPropertyValue('--qv-edge-mid').trim();
    const noirAfterBg = getComputedStyle(topEl, '::after').backgroundImage;
    const studioPanelCss = getComputedStyle(document.querySelector('#stage .ai-create, #stage .paper'));
    const hasFrostFilter = /blur\(/.test(studioPanelCss.backdropFilter || studioPanelCss.webkitBackdropFilter || '');
    // Verify L1 Collection home auto-hides [data-first-start] once user has authored or edited a card, and shows it for untouched demo/empty libraries.
    TAUI.go('home');
    await new Promise(resolve => requestAnimationFrame(resolve));
    const freshFirstStart = !!document.querySelector('[data-first-start]');
    const heroZh = document.querySelector('.collection-heading h2 .qc-title-pair > span')?.getBoundingClientRect();
    const heroEn = document.querySelector('.collection-heading h2 .qc-title-pair > small')?.getBoundingClientRect();
    const heroSingleLine = !!(heroZh && heroEn && heroZh.height <= 44 && heroEn.left >= heroZh.right - 2);
    const firstBookTop = document.querySelector('.collection-gallery .collection-item')?.getBoundingClientRect().top ?? 9999;
    const prevChars = TAUI.state.lib.characters;
    TAUI.state.lib.characters = [...prevChars, {...TACharacterEditor.create(), id: 'user_custom_1', name: '自制角色'}];
    TAUI.renderStage();
    const authoredFirstStart = !!document.querySelector('[data-first-start]');
    const authoredWorkband = !!document.querySelector('.qv-home-workband');
    const authoredFirstBookBottom = document.querySelector('.collection-gallery .collection-item')?.getBoundingClientRect().bottom ?? 9999;
    TAUI.state.lib.characters = prevChars.map((c, i) => i === 0 ? {...c, updatedAt: '2026-12-26T00:00:00.000Z'} : c);
    TAUI.renderStage();
    const editedSeedFirstStart = !!document.querySelector('[data-first-start]');
    TAUI.state.lib.characters = [];
    TAUI.renderStage();
    const emptyFirstStart = !!document.querySelector('[data-first-start]');
    TAUI.state.lib.characters = prevChars;
    theme.useRoomPalette = prevUseRooms;
    theme.vars = prevVars;
    TAUI.applyTheme();
    TAI18n.save({lang: prevLang});
    TAI18n.apply();
    TAUI.renderStage();
    return {
      hasTopSearch,
      topRadius,
      topOverflow,
      topHeight,
      pairDir,
      enRightOfZh: enBox.left >= zhBox.right - 2,
      centerDeltaToggle: Math.abs((zhBox.top + zhBox.bottom) / 2 - (toggleBox.top + toggleBox.bottom) / 2),
      centerDeltaCmd: Math.abs((zhBox.top + zhBox.bottom) / 2 - (cmdBox.top + cmdBox.bottom) / 2),
      studioFont,
      navTrashVisible,
      navGithubVisible,
      stImportedOctoWidth,
      noirPresetAttr,
      noirMainOrganic: noirMainBg.includes('feTurbulence') && noirMainBg.includes('feDiffuseLighting'),
      noirNavDecoupled: noirNavBg.includes('feTurbulence') && !noirNavBg.includes('feDiffuseLighting'),
      hasFrostFilter,
      noirEdgeMid,
      noirAfterHasConic: noirAfterBg.includes('conic-gradient'),
      freshFirstStart,
      heroSingleLine,
      authoredFirstStart,
      authoredWorkband,
      editedSeedFirstStart,
      emptyFirstStart,
      firstBookTop,
      authoredFirstBookBottom,
      viewportH: window.innerHeight,
    };
  });
  assert.equal(frontendCheck.hasTopSearch, false, 'A1 removes redundant topbar search input');
  assert.ok(frontendCheck.topRadius >= 8 && frontendCheck.topOverflow === 'visible' && frontendCheck.topHeight <= 68, 'T1 framed topbar bounds: ' + JSON.stringify(frontendCheck));
  assert.equal(frontendCheck.pairDir, 'row', 'topbar title pair lays out horizontally');
  assert.ok(frontendCheck.enRightOfZh && frontendCheck.centerDeltaToggle <= 8 && frontendCheck.centerDeltaCmd <= 8, 'topbar title aligns with collapse button and command trigger: ' + JSON.stringify(frontendCheck));
  assert.match(frontendCheck.studioFont, /Mono|Consolas|monospace/i, 'studio heading uses monospace stack: ' + frontendCheck.studioFont);
  assert.ok(frontendCheck.navTrashVisible && frontendCheck.navGithubVisible && frontendCheck.stImportedOctoWidth <= 16, 'sidebar footer shows Recycle Bin and GitHub Octocat badge safely across themes: ' + JSON.stringify(frontendCheck));
  assert.equal(frontendCheck.noirPresetAttr, 'noir-couture');
  assert.ok(frontendCheck.noirMainOrganic && frontendCheck.noirNavDecoupled && frontendCheck.hasFrostFilter && frontendCheck.noirAfterHasConic, 'organic relief main canvas, decoupled S1 sidebar, F1 frosted glass and T1 shimmer: ' + JSON.stringify(frontendCheck));
  assert.equal(frontendCheck.noirEdgeMid, '#b98eff');
  assert.deepEqual(
    [frontendCheck.freshFirstStart, frontendCheck.authoredFirstStart, frontendCheck.editedSeedFirstStart, frontendCheck.emptyFirstStart, frontendCheck.authoredWorkband],
    [true, false, false, true, true],
    'first-card banner auto-hides for returning authors and stays visible for fresh/empty libraries: ' + JSON.stringify(frontendCheck),
  );
  assert.equal(frontendCheck.heroSingleLine, true, 'L1 collection heading title + English subtitle stay on one line without mid-word wrapping: ' + JSON.stringify(frontendCheck));
  assert.ok(frontendCheck.authoredFirstBookBottom <= frontendCheck.viewportH + 40, 'L1 returning home shows first row of books above the fold: ' + JSON.stringify(frontendCheck));

  await withDebugger(async api => {
    async function viewport(width, height) {
      await api.sendCommand('Emulation.setDeviceMetricsOverride', {width, height, deviceScaleFactor:1, mobile:false});
      await wait((w,h) => Math.abs(innerWidth-w) <= 1 && Math.abs(innerHeight-h) <= 1, 'viewport ' + width + 'x' + height, width, height);
    }
    const themes = ['noir-couture','ivory-frost','imported'];
    async function appearance(id, lang) {
      await run((id,lang) => {
        TAI18n.save({lang, motion:'off'}); TAI18n.apply();
        const theme = TAUI.ensureTheme(), imported = id === 'imported';
        if (imported) theme.kind = 'sillytavern';
        else delete theme.kind;
        theme.useRoomPalette = false;
        Object.assign(theme.vars, TARoomTheme.presets.find(p => p.id === (imported ? 'ivory-frost' : id)).vars);
        TAUI.applyTheme();
      }, id, lang);
    }
    for (const [width,height] of [[568,320],[640,360],[667,375],[320,568],[390,844]]) {
      await viewport(width,height);
      for (const theme of themes) {
        await appearance(theme,'zh');
        for (const [route,selector] of [['home','[data-first-start] a'],['studio','#ai-brief']]) {
          await run(route => {
            window.scrollTo({top:0,behavior:'instant'});
            TAUI.go(route);
            if (route === 'studio') document.querySelector('[data-mode=create][aria-selected=false]')?.click();
          }, route);
          await wait(q => !!document.querySelector(q), theme + ' ' + route + ' ' + selector, selector);
          const layout = await run(async selector => {
            const foot = document.querySelector('.nav-foot'), stage = document.querySelector('#stage');
            await document.fonts.ready;
            const target = stage.querySelector(selector);
            const stageTop = stage.getBoundingClientRect().top;
            target.scrollIntoView({block:'center',behavior:'instant'});
            const box = target.getBoundingClientRect(), bar = document.querySelector('.top');
            const rect = q => document.querySelector(q).getBoundingClientRect();
            const trash = rect('.nav-trash-btn'), github = rect('.qv-github-badge');
            const title = rect('#title'), command = rect('[data-workspace=command]');
            const hidden = [...foot.querySelectorAll('[data-shell=settings],.nav-library,.nav-local')]
              .filter(el => getComputedStyle(el).display === 'none').length;
            return {
              hidden, compact:foot.offsetHeight <= 48 && trash.height > 0 && github.height > 0 &&
                trash.bottom > github.top && github.bottom > trash.top && trash.right <= github.left &&
                getComputedStyle(foot).boxShadow === 'none' && getComputedStyle(foot).backgroundImage === 'none',
              visible:stageTop < innerHeight && stage.offsetHeight > 0,
              hit:target.contains(document.elementFromPoint(box.left + box.width/2, box.top + box.height/2)),
              fits:document.documentElement.scrollWidth <= innerWidth && bar.scrollWidth <= bar.clientWidth + 1,
              sameRow:title.bottom > command.top && command.bottom > title.top,
              overflow:getComputedStyle(stage).overflowY,
            };
          },selector);
          const where = [width,height,theme,route,JSON.stringify(layout)].join(' ');
          assert.ok(layout.hidden === 3 && layout.compact && layout.visible && layout.hit && layout.fits, where);
          assert.equal(layout.overflow, height <= 540 ? 'visible' : 'auto', where);
          if (width >= 568) assert.ok(layout.sameRow, where);
        }
      }
    }
    for (const width of [320,390]) {
      await viewport(width,844);
      for (const theme of themes) {
        for (const [lang,route] of [['ru','backup'],['ru','groups'],['ru','check'],['th','check']]) {
          await appearance(theme,lang);
          const bounds = await run(async route => {
            TAUI.go(route);
            const bar = document.querySelector('.top'), range = document.createRange();
            range.selectNodeContents(bar.querySelector('.qc-title-pair > span'));
            await document.fonts.ready;
            const text = range.getBoundingClientRect(), box = bar.getBoundingClientRect();
            return [text.left, text.right, box.left, Math.min(innerWidth,box.right), bar.scrollWidth-bar.clientWidth];
          },route);
          const [left,right,start,end,overflow] = bounds;
          assert.ok(left >= start && right > left && right <= end && overflow <= 1, [theme,width,lang,route,bounds].join(' '));
        }
      }
    }
    await api.sendCommand('Emulation.clearDeviceMetricsOverride');
  });

  await open('index');
  const before = await run(() => {
    TAUI.state.sel.character = 'ch_shen';
    TAUI.state.cardView = 'edit';
    TAUI.go('characters');
    const card = TAStore.byId(TAUI.state.lib.characters,'ch_shen');
    return {stamp:card.updatedAt, greetings:card.alternate_greetings, preview:document.querySelector('#card-lesson').textContent};
  });
  assert.ok(before.greetings.length > 1);
  await click('[data-drop-greet="0"]');
  assert.notEqual(await run(() => document.querySelector('#card-lesson').textContent), before.preview, 'deletion refreshes greeting summary');
  await run(() => TAUI.flush());
  await open('index');
  const after = await run(() => {
    const card = TAStore.byId(TAUI.state.lib.characters,'ch_shen');
    return {stamp:card.updatedAt, greetings:card.alternate_greetings, start:!!document.querySelector('[data-first-start]')};
  });
  assert.deepEqual(after.greetings, before.greetings.slice(1));
  assert.notEqual(after.stamp, before.stamp);
  assert.equal(after.start, false, 'deleting one demo greeting is an author edit');
  console.log('Opened all ' + routes.length + ' entry points. Verified localized titles and navigation, Chinese subtitles, English Yellowtail lettering, brand artwork and collapsed navigation accessibility in six languages.');
});
