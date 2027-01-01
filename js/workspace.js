/* Local workspace navigation and interaction. No model calls or library writes. */
(function (root) {
  'use strict';
  const KEY = 'realmweave.workspace.v1';
  const UI = () => root.TAUI;
  const tr = (s) => UI().t(s);
  const esc = (s) => UI().esc(s);
  const paths = {
    home: '<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',
    studio: '<path d="M21 11a8 8 0 0 1-8 8H6l-4 3V10a8 8 0 0 1 13-6"/><path d="m17 3 4 4m-9 5 7-9 3 3-8 8-3 1Z"/>',
    characters: '<rect x="4" y="3" width="16" height="18" rx="3"/><circle cx="12" cy="9" r="3"/><path d="M7 18c0-5 10-5 10 0"/>',
    lore: '<path d="M12 6c-3-3-7-3-10-2v15c4-1 7-1 10 2 3-3 6-3 10-2V4c-3-1-7-1-10 2Zm0 0v15"/>',
    sections: '<path d="M5 4h14M5 10h14M5 16h8M5 22h8"/>',
    prompts: '<path d="m8 7-5 5 5 5m8-10 5 5-5 5m-3-13-2 20"/>',
    groups: '<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2m2-15a3 3 0 0 1 0 6m3 9v-2a6 6 0 0 0-3-5"/>',
    chat: '<path d="M21 11a8 8 0 0 1-8 8H6l-4 3V11a9 9 0 0 1 19 0Z"/><path d="M7 10h10m-10 4h6"/>',
    themes: '<path d="M13 3a9 9 0 1 0 0 18c2 0 2-2 1-3s-1-3 1-3h2c5 0 6-9-4-12Z"/><circle cx="8" cy="11" r="1"/><circle cx="11" cy="7" r="1"/><circle cx="16" cy="8" r="1"/>',
    assets: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8" cy="8" r="1"/><path d="m3 17 5-5 4 4 4-6 5 7"/>',
    regex: '<path d="m5 4-2 8 2 8m14-16 2 8-2 8M12 6v12m-5-9 10 6m-10 0 10-6"/>',
    quick: '<path d="m13 2-9 12h7l-1 8 10-12h-7Z"/>',
    timeline: '<path d="M6 3v18m4-15h11M10 12h7m-7 6h11"/><circle cx="6" cy="6" r="2"/><circle cx="6" cy="12" r="2"/><circle cx="6" cy="18" r="2"/>',
    graph: '<circle cx="5" cy="12" r="3"/><circle cx="18" cy="5" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8 11 7-5m-7 7 7 5"/>',
    check: '<path d="m12 2 9 4v6c0 5-9 10-9 10S3 17 3 12V6Z"/><path d="m8 12 3 3 5-6"/>',
    script: '<path d="M6 3h12v18H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3Zm0 0v18m4-12h5m-5 4h5"/>',
    backup: '<path d="M3 8h18v13H3Zm-1-5h20v5H2Zm7 9h6"/>',
    memory: '<path d="M9 3a4 4 0 0 0-5 5 5 5 0 0 0 0 8 4 4 0 0 0 5 5m6-18a4 4 0 0 1 5 5 5 5 0 0 1 0 8 4 4 0 0 1-5 5M9 3v18m6-18v18M5 8h4m6 8h4"/>',
    tutorial: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-1 .5-1 1-1 2.7m0 3h.01"/>',
    search: '<circle cx="10.5" cy="10.5" r="7"/><path d="m16 16 5 5"/>',
    sidebar: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16m-3-11v6"/>',
    focus: '<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/>',
    close: '<path d="m6 6 12 12M6 18 18 6"/>',
    arrow: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
    plus: '<path d="M12 4v16M4 12h16"/>',
    pin: '<path d="M7 3h10l-2 3v4l3 3v2H6v-2l3-3V6Zm5 12v6"/>',
    eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
    settings: '<path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="3"/><circle cx="16" cy="17" r="3"/>',
    chevron: '<path d="m9 5 7 7-7 7"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    checkmark: '<path d="m5 12 4 4L19 6"/>',
    more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
    trash: '<path d="M3 6h18M8 6V4h8v2m-9 0 1 14h8l1-14M10 11v6m4-6v6"/>',
  };
  paths.resources = paths.assets;
  paths.personas = '<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2M17 5h4m-4 4h4m-3 4h3"/>';
  function icon(name) {
    return `<svg class="ws-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || paths.sections}</svg>`;
  }
  function readPrefs() {
    try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (_) { return {}; }
  }
  const prefs = readPrefs();
  function savePrefs() { try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch (_) {} }
  let mounted = false, focusMode = false, returnFocus = null, commandItems = [], commandIndex = 0, peekTimer = null;
  let commandOffset = 0, commandHasMore = false;
  const commandPageSize = 24;
  const BOOT_SESSION_KEY = 'quilvori.boot.v1';
  let bootHoldTimer = null, bootRemoveTimer = null, bootCleanup = null;

  function dismissBootSplash(immediate = false) {
    clearTimeout(bootHoldTimer); bootHoldTimer = null;
    clearTimeout(bootRemoveTimer); bootRemoveTimer = null;
    if (bootCleanup) { bootCleanup(); bootCleanup = null; }
    const el = document.getElementById('qv-boot-splash');
    if (!el) return;
    if (immediate) { el.remove(); return; }
    el.classList.add('is-leaving');
    bootRemoveTimer = setTimeout(() => { el.remove(); bootRemoveTimer = null; }, 390);
  }

  function playBootSplash(options = {}) {
    const force = !!options.force;
    const i18nPrefs = root.TAI18n?.prefs || { motion: 'full', bootAnimation: 'full' };
    const mode = i18nPrefs.bootAnimation || 'full';
    const motion = i18nPrefs.motion || 'full';
    const reduced = !!root.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (!force) {
      if (mode === 'off' || motion === 'off' || reduced) return false;
      try {
        if (root.sessionStorage?.getItem(BOOT_SESSION_KEY) === '1') return false;
        root.sessionStorage?.setItem(BOOT_SESSION_KEY, '1');
      } catch (_) {}
    }
    dismissBootSplash(true);
    const fast = mode === 'fast';
    const holdMs = fast ? 920 : 1780;
    const hues = ['#ffd479', '#ff9ec4', '#c79cff', '#70e0d2'];
    const sparks = Array.from({ length: 18 }, (_, i) => {
      const angle = i * 2.3999632;
      const radius = 108 + (i % 5) * 24;
      const tx = Math.round(Math.cos(angle) * radius);
      const ty = Math.round(Math.sin(angle) * radius);
      const sz = 4 + (i % 3) * 2;
      const delay = (i * 22) % 360;
      const clr = hues[i % hues.length];
      return `<span class="qv-boot-spark" style="--tx:${tx}px;--ty:${ty}px;--sz:${sz}px;--delay:${delay}ms;--clr:${clr}" aria-hidden="true"></span>`;
    }).join('');
    const splash = document.createElement('div');
    splash.id = 'qv-boot-splash';
    splash.className = `qv-boot-splash${fast ? ' is-fast' : ''}${force ? ' is-preview' : ''}`;
    splash.setAttribute('role', 'status');
    splash.setAttribute('aria-live', 'polite');
    splash.setAttribute('aria-label', tr('星翎启卷'));
    splash.innerHTML = `<div class="qv-boot-aurora" aria-hidden="true"></div>
      <div class="qv-boot-ring r1" aria-hidden="true"></div>
      <div class="qv-boot-ring r2" aria-hidden="true"></div>
      <div class="qv-boot-stage">
        <div class="qv-boot-emblem-wrap">
          <div class="qv-boot-halo" aria-hidden="true"></div>
          <svg class="qv-boot-orbit" viewBox="0 0 184 184" aria-hidden="true">
            <defs><linearGradient id="qv-boot-comet-grad" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#ffd479"/><stop offset="40%" stop-color="#ff9ec4"/><stop offset="72%" stop-color="#c79cff"/><stop offset="100%" stop-color="#70e0d2"/></linearGradient></defs>
            <circle cx="92" cy="92" r="84"/>
          </svg>
          ${sparks}
          <img class="qv-boot-emblem" src="img/emblem.svg" alt="" width="118" height="118">
        </div>
        <div class="qv-boot-wordmark-wrap">
          <img class="qv-boot-wordmark" src="img/wordmark.svg" alt="叙翎集 · Quilvori">
        </div>
        <p class="qv-boot-tagline">${esc(tr('从一个念头，写出人物与世界。'))}</p>
        <div class="qv-boot-progress" aria-hidden="true"><div class="qv-boot-progress-fill"></div></div>
      </div>
      <button type="button" class="qv-boot-skip" data-boot-skip>${esc(tr('跳过动画'))} <kbd>Esc</kbd></button>`;
    document.body.appendChild(splash);
    const skipBtn = splash.querySelector('[data-boot-skip]');
    skipBtn.onclick = (event) => { event.stopPropagation(); dismissBootSplash(); };
    if (force) splash.onclick = () => dismissBootSplash();
    const onKey = (event) => {
      if (event.key !== 'Escape') return;
      const modalOpen = document.querySelector('#modal-root.show, .workspace-sheet') || !document.getElementById('workspace-command')?.hidden;
      if (modalOpen) return;
      event.preventDefault();
      dismissBootSplash();
    };
    const onRoute = () => dismissBootSplash();
    document.addEventListener('keydown', onKey);
    root.addEventListener('hashchange', onRoute);
    root.addEventListener('popstate', onRoute);
    bootCleanup = () => {
      document.removeEventListener('keydown', onKey);
      root.removeEventListener('hashchange', onRoute);
      root.removeEventListener('popstate', onRoute);
    };
    bootHoldTimer = setTimeout(() => dismissBootSplash(), holdMs);
    return true;
  }
  function openEntity(ref) {
    closeCommand(); closePeek();
    return root.TASearch.open({ kind: ref.kind, id: ref.id, parentId: ref.bookId, field: ref.kind === 'entry' ? 'content' : 'name', selectOnly: ref.kind !== 'entry' });
  }
  function editWithAI(ref) {
    closeCommand(); closePeek();
    const lib=UI().state.lib;
    if (ref.kind === 'character') {
      const card=root.TAStore.byId(lib.characters,ref.id);
      if(card)root.NIJANStudio.openFor({kind:'character',cardId:card.id});
    } else {
      const book=root.TAStore.byId(lib.worldBooks,ref.bookId ?? ref.id);
      const entry=ref.kind==='entry' && root.TAStore.byId(book?.entries,ref.id);
      if(book)root.NIJANStudio.openFor({kind:'world',bookId:book.id,entryId:entry?.id ?? ''});
    }
  }
  function lookup(ref) {
    const library = UI().state.lib;
    if (ref.kind === 'character') {
      const card = root.TAStore.byId(library.characters,ref.id);
      return card && { name: card.name, address: tr('角色卡'), text: card.description || card.personality || '', meta: (card.tags || []).join(' · ') };
    }
    const book = root.TAStore.byId(library.worldBooks,ref.bookId ?? ref.id);
    if (!book) return null;
    if (ref.kind === 'entry') {
      const entry = root.TAStore.byId(book.entries,ref.id);
      return entry && { name: entry.comment || tr('未命名'), address: book.name, text: entry.content || '', meta: (entry.keys || []).join(' · ') };
    }
    return { name: book.name, address: tr('世界书'), text: book.description || book.entries.slice(0, 8).map((item) => item.comment).join('\n'), meta: `${book.entries.length} ${tr('条')}` };
  }
  function showPeek(ref, anchor, sheet = false) {
    const value = lookup(ref);
    if (!value) return;
    closePeek();
    const host = document.getElementById('workspace-peek');
    host.className = sheet ? 'workspace-sheet-backdrop' : 'workspace-peek-host';
    host.hidden = false;
    host.innerHTML = `<section class="workspace-peek ${sheet ? 'workspace-sheet' : ''}" role="dialog" ${sheet ? 'aria-modal="true"' : ''} aria-label="${esc(tr('原文预览'))}"><header><span class="ws-kicker">${tr('原文预览')}</span><button class="ws-icon-button" type="button" data-peek-close aria-label="${esc(tr('关闭'))}">${icon('close')}</button></header><p class="ws-address" data-no-translate>${esc(value.address)}</p><h3 data-no-translate>${esc(value.name)}</h3>${value.meta ? `<p class="ws-peek-meta" data-no-translate>${esc(value.meta)}</p>` : ''}<div class="ws-peek-content" data-no-translate>${esc(sheet ? value.text : value.text.slice(0, 420)) || esc(tr('内容尚未填写'))}${!sheet && value.text.length > 420 ? '…' : ''}</div><footer><button class="btn btn-small" type="button" data-peek-open>${tr('打开原文')}${icon('arrow')}</button><button class="btn btn-small btn-primary" type="button" data-peek-ai>${icon('studio')}${tr('交给 AI 修改')}</button></footer></section>`;
    const panel = host.firstElementChild;
    if (!sheet) {
      const box = anchor.getBoundingClientRect();
      panel.style.left = `${Math.max(12, Math.min(innerWidth - 380, box.right + 12))}px`;
      panel.style.top = `${Math.max(12, Math.min(innerHeight - Math.min(460, panel.scrollHeight) - 12, box.top))}px`;
    } else { returnFocus = document.activeElement; panel.querySelector('[data-peek-close]').focus(); }
    host.querySelector('[data-peek-close]').onclick = closePeek;
    host.querySelector('[data-peek-open]').onclick = () => openEntity(ref);
    host.querySelector('[data-peek-ai]').onclick = () => editWithAI(ref);
    host.onclick = (event) => { if (event.target === host) closePeek(); };
  }
  function closePeek() {
    clearTimeout(peekTimer);
    const host = document.getElementById('workspace-peek');
    if (host) { const modal = host.classList.contains('workspace-sheet-backdrop'); host.hidden = true; host.replaceChildren(); if (modal) returnFocus?.focus?.(); }
    const menu = document.getElementById('workspace-context');
    if (menu) { menu.hidden = true; menu.replaceChildren(); }
  }
  function rowRef(node) {
    if (node.dataset.peekCard) return { kind: 'character', id: node.dataset.peekCard };
    if (node.dataset.peekEntry) return { kind: 'entry', id: node.dataset.peekEntry, bookId: node.dataset.book || UI().state.sel.book };
    if (node.matches('.entry[data-id]')) return { kind: 'entry', id: node.dataset.id, bookId: UI().state.sel.book };
    if (node.matches('.pick[data-id]') && UI().state.route === 'characters') return { kind: 'character', id: node.dataset.id };
    return null;
  }
  function setFocus(on) {
    focusMode = on;
    document.querySelector('.shell')?.classList.toggle('is-focused', on);
    const button = document.querySelector('[data-workspace="focus"]');
    if (button) { button.setAttribute('aria-pressed', String(on)); button.title = tr(on ? '退出专注模式' : '专注模式'); }
    if (on) UI().toast(tr('已进入专注模式，按 Esc 返回'), { id: 'focus', kind: 'info', title: tr('专注模式'), action: { label: tr('退出专注模式'), onClick: () => setFocus(false) } });
  }
  function performTargetAction(kind, id, action) {
    const lib = UI().state.lib, card = kind === 'character';
    const target = root.TAStore.byId(card ? lib.characters : lib.worldBooks, id);
    if (!target) { UI().toast(tr('搜索目标已不存在')); return; }
    if (action === 'organize') {
      root.NIJANOrganizePanel.open(card ? { kind: 'character', cardId: target.id } : { kind: 'world', bookId: target.id });
      return;
    }
    const bookId = target.embeddedBookId ?? target.source?.embeddedBookId;
    const payload = card ? root.TAFormats.characterToCard(target, root.TAStore.byId(lib.worldBooks, bookId)) : root.TAFormats.bookToWorldInfo(target);
    UI().downloadJson(UI().safeName(target.name) + '.json', payload);
  }
  function *commandActions(query) {
    const { state, ROUTES } = UI(), search = root.TASearch;
    const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const includes = text => terms.every(term => text.toLowerCase().includes(term));
    const actionKinds = [
      ['character', 'organize', '整理角色卡'], ['book', 'organize', '整理世界书'],
      ['character', 'export', '导出角色卡 JSON'], ['book', 'export', '导出世界书 JSON'],
    ];
    for (const [kind, action, phrase] of actionKinds) {
      const type = search.types[kind], prefix = tr(phrase);
      const commandText = [prefix, phrase, action].join(' ').toLowerCase();
      if (terms.length && !terms.some(term => commandText.includes(term) || term.includes(action === 'export' ? '导出' : '整理'))) continue;
      for (const item of state.lib[type.collection]) {
        if (!terms.length && !root.TAStore.sameId(state.sel[type.selection], item.id)) continue;
        const title = item.name || tr('未命名');
        if (includes(commandText + ' ' + title)) yield { label: prefix + ' · ' + title, detail: tr(type.label), icon: type.route, raw: true, run: () => performTargetAction(kind, item.id, action) };
      }
    }
    for (const route of ROUTES) {
      const label = tr(route.label), detail = tr('跳转页面');
      if (includes([label, detail, route.id, route.label].join(' '))) yield { label, detail, icon: route.id, run: () => UI().go(route.id) };
    }
    if (terms.length) {
      for (const hit of search.matches(state.lib, query)) yield { label: hit.title || tr('未命名'), detail: search.describe(hit), icon: search.types[hit.target.kind].route, raw: true, run: () => search.open(hit.target) };
    } else {
      for (const [kind, type] of Object.entries(search.types)) {
        if (type.parent) continue;
        for (const item of state.lib[type.collection]) yield { label: item[type.title] || tr('未命名'), detail: tr(type.label), icon: type.route, raw: true, run: () => search.open({kind, id:item.id, field:type.title}) };
      }
    }
  }
  function paintCommand(query, offset = 0) {
    const page = root.TASearch.page(commandActions(query), offset, commandPageSize);
    commandItems = page.items; commandOffset = offset; commandHasMore = page.more; commandIndex = 0;
    const list = document.getElementById('workspace-command-results');
    list.innerHTML = commandItems.map((item, index) => `<button type="button" class="ws-command-result${index === 0 ? ' active' : ''}" role="option" aria-selected="${index === 0}" id="ws-result-${index}" data-command-index="${index}">${icon(item.icon)}<span><b ${item.raw ? 'data-no-translate' : ''}>${esc(item.label)}</b><small data-no-translate>${esc(item.detail)}</small></span>${icon('arrow')}</button>`).join('') || `<p class="ws-command-empty">${tr('没有找到匹配的内容')}</p>`;
    list.querySelectorAll('[data-command-index]').forEach((button) => { button.onclick = () => runCommand(Number(button.dataset.commandIndex)); });
    const footer = document.querySelector('#workspace-command footer');
    let pages = footer.querySelector('.search-pages');
    if (!pages) { pages = document.createElement('div'); pages.className = 'search-pages'; footer.prepend(pages); }
    pages.replaceChildren();
    if (offset || page.more) {
      for (const [step, label, available] of [[-1,'上一页',offset > 0],[1,'下一页',page.more]]) {
        const button = document.createElement('button'); button.type = 'button'; button.className = 'btn btn-small';
        button.disabled = !available; button.textContent = tr(label);
        button.onclick = () => { paintCommand(query, offset + step * commandPageSize); document.getElementById('workspace-command-input').focus(); };
        pages.append(button);
      }
    }
    syncCommandIndex();
  }
  function syncCommandIndex() {
    document.querySelectorAll('[data-command-index]').forEach((button, index) => { button.classList.toggle('active', index === commandIndex); button.setAttribute('aria-selected', String(index === commandIndex)); if (index === commandIndex) button.scrollIntoView({ block: 'nearest' }); });
    const input = document.getElementById('workspace-command-input');
    if (commandItems.length) input.setAttribute('aria-activedescendant', `ws-result-${commandIndex}`); else input.removeAttribute('aria-activedescendant');
  }
  function runCommand(index) { const action = commandItems[index]; if (!action) return; closeCommand(); action.run(); }
  function openCommand() {
    const host = document.getElementById('workspace-command');
    if (!host || !host.hidden) return;
    if ([...document.querySelectorAll('dialog[open], [aria-modal="true"]')].some(el => el.getClientRects().length)) return;
    closePeek();
    host.innerHTML = `<section class="ws-command" role="dialog" aria-modal="true" aria-label="${esc(tr('搜索或跳转'))}">
      <header>${icon('search')}<input id="workspace-command-input" type="search" placeholder="${esc(tr('搜索页面、角色、条目或正文…'))}" role="combobox" aria-label="${esc(tr('搜索或跳转'))}" aria-expanded="true" aria-controls="workspace-command-results" autocomplete="off"><button type="button" class="ws-key" data-workspace="close-command">Esc</button></header>
      <div class="ws-command-label">${tr('页面与资料')}</div><div id="workspace-command-results" role="listbox"></div>
      <footer><span>↑ ↓ ${tr('选择')}</span><span>↵ ${tr('打开')}</span><span>Esc ${tr('关闭')}</span></footer></section>`;
    returnFocus = document.activeElement; host.hidden = false;
    const input = host.querySelector('input');
    input.oninput = () => paintCommand(input.value);
    paintCommand('');
    input.focus();
  }
  function closeCommand() {
    const host = document.getElementById('workspace-command');
    if (host && !host.hidden) { host.hidden = true; returnFocus?.focus?.(); }
  }
  function resizeHandle(grid, panel, name, label, direction = 1) {
    if (!panel || grid.querySelector(`[data-resize="${name}"]`)) return;
    const variable = `--${name}-width`, defaultWidth = name === 'directory' ? 290 : name === 'target' ? 220 : 310;
    if (Number.isFinite(prefs[name])) grid.style.setProperty(variable, `${prefs[name]}px`);
    const handle = document.createElement('button');
    handle.type = 'button'; handle.className = `ws-resize ws-resize-${direction < 0 ? 'left' : 'right'}`; handle.dataset.resize = name;
    handle.setAttribute('role', 'separator'); handle.setAttribute('aria-orientation', 'vertical'); handle.setAttribute('aria-label', tr(label));
    const set = (width, persist = false) => {
      const minimum = name === 'chat' ? 260 : name === 'directory' ? 230 : 185;
      const max = Math.max(minimum, Math.min(name === 'chat' ? 460 : 380, grid.clientWidth * .42));
      const next = Math.round(Math.max(minimum, Math.min(max, width)));
      grid.style.setProperty(variable, `${next}px`); handle.setAttribute('aria-valuemin', String(minimum)); handle.setAttribute('aria-valuemax', String(Math.round(max))); handle.setAttribute('aria-valuenow', String(next));
      if (persist) { prefs[name] = next; savePrefs(); }
    };
    set(prefs[name] || defaultWidth);
    handle.onpointerdown = (event) => {
      if (event.button !== 0) return;
      event.preventDefault(); const startX = event.clientX, startWidth = panel.getBoundingClientRect().width;
      handle.setPointerCapture(event.pointerId); document.body.classList.add('ws-resizing');
      handle.onpointermove = (next) => set(startWidth + (next.clientX - startX) * direction);
      const finish = () => { handle.onpointermove = null; document.body.classList.remove('ws-resizing'); set(parseFloat(grid.style.getPropertyValue(variable)) || startWidth, true); };
      handle.onpointerup = finish; handle.onpointercancel = finish; handle.onlostpointercapture = finish;
    };
    handle.onkeydown = (event) => {
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); set(panel.getBoundingClientRect().width + (event.key === 'ArrowRight' ? 16 : -16) * direction, true); }
      if (event.key === 'Home') { event.preventDefault(); set(defaultWidth, true); }
    };
    handle.ondblclick = () => set(defaultWidth, true);
    if (name === 'directory') {
      grid.style.position = 'relative';
      handle.classList.add('ws-resize-directory');
      grid.appendChild(handle);
    } else panel.appendChild(handle);
  }
  let attributionObserver = null;
  function sourceDetails(source, ownerId) {
    const value = root.TAResourceSource?.clean(source);
    if (!value) return null;
    const details = document.createElement('details');
    details.className = 'ws-resource-source'; details.dataset.sourceOwner = String(ownerId);
    const licenseLabel = { unknown:'请查看原帖说明', personal:'仅限个人使用', redistributable:'允许转载' }[value.license.status] || '请查看原帖说明';
    details.innerHTML = `<summary>${icon('lore')}<span>${tr('作者')}</span><strong data-no-translate>${esc(value.author.name)}</strong>${icon('chevron')}</summary><div class="ws-resource-source-body"><div class="ws-resource-source-links">${value.author.profileUrl ? `<a href="${esc(value.author.profileUrl)}" target="_blank" rel="noopener noreferrer">${tr('作者主页')}${icon('arrow')}</a>` : ''}<a href="${esc(value.postUrl)}" target="_blank" rel="noopener noreferrer">${tr('打开原帖')}${icon('arrow')}</a></div><p class="ws-resource-license">${tr(licenseLabel)}</p>${value.license.note ? `<p data-no-translate>${esc(value.license.note)}</p>` : ''}<p class="ws-resource-support">${tr('请尽量支持原作者。喜欢这份作品的话，请到原帖评论区，毫不吝啬地留下您的赞赏。您的赞赏，才是他们最大的动力。')}</p></div>`;
    return details;
  }
  function enhanceAttribution(stage) {
    attributionObserver?.disconnect(); attributionObserver = null;
    const lib = UI().state.lib, route = UI().state.route;
    if (route === 'characters') {
      const form = stage.querySelector('#char-form'), card = lib.characters.find(item => item.id === UI().state.sel.character);
      const details = form && card && sourceDetails(card.source, card.id);
      if (details && !form.querySelector('.ws-resource-source')) {
        const heading = form.querySelector('.ws-form-heading');
        if (heading) heading.insertAdjacentElement('afterend', details); else form.prepend(details);
      }
    } else if (route === 'lore') {
      const board = stage.querySelector('.board-layout'), book = lib.worldBooks.find(item => item.id === UI().state.sel.book);
      const details = board && book && sourceDetails(book.source, book.id);
      if (details && !stage.querySelector('.ws-resource-source')) board.before(details);
    } else if (route === 'assets') {
      const side = stage.querySelector('#asset-side'); if (!side) return;
      const paintSource = () => {
        const asset = lib.assets.find(item => item.id === UI().state.sel.asset), panel = side.querySelector('.paper');
        if (!panel) return;
        const old = panel.querySelector('.ws-resource-source');
        if (old?.dataset.sourceOwner === asset?.id) return;
        old?.remove();
        const details = asset && sourceDetails(asset.source, asset.id);
        if (details) panel.prepend(details);
      };
      paintSource();
      // The asset editor replaces this direct child when another thumbnail is chosen.
      attributionObserver = new MutationObserver(paintSource);
      attributionObserver.observe(side, { childList: true });
    }
  }
  function syncNavPill() {
    const list = document.querySelector('.nav-list');
    if (!list) return;
    let pill = list.querySelector('.qv-nav-pill');
    if (!pill) {
      pill = document.createElement('span');
      pill.className = 'qv-nav-pill';
      pill.setAttribute('aria-hidden', 'true');
      list.prepend(pill);
    }
    const active = list.querySelector('.nav-btn.on');
    if (!active || active.offsetHeight <= 0 || active.offsetWidth <= 0) {
      pill.classList.remove('is-visible');
      return;
    }
    const listRect0 = list.getBoundingClientRect();
    const itemRect0 = active.getBoundingClientRect();
    if (itemRect0.top < listRect0.top || itemRect0.bottom > listRect0.bottom) {
      active.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
    const listRect = list.getBoundingClientRect();
    const itemRect = active.getBoundingClientRect();
    const left = Math.max(0, Math.round(itemRect.left - listRect.left + list.scrollLeft));
    const top = Math.max(0, Math.round(itemRect.top - listRect.top + list.scrollTop));
    const width = Math.max(0, Math.min(Math.round(itemRect.width), Math.max(0, list.clientWidth - left)));
    pill.style.transform = `translate3d(${left}px, ${top}px, 0)`;
    pill.style.width = `${width}px`;
    pill.style.height = `${Math.round(itemRect.height)}px`;
    pill.classList.add('is-visible');
  }

  function bindCoverTilt(stage) {
    if (!stage || stage.dataset.qvTiltBound) return;
    stage.dataset.qvTiltBound = '1';
    const motionOff = () => document.documentElement.dataset.motion === 'off' || !!root.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const targetSelector = '.collection-cover, .resource-card, .gallery-card, .asset-card';
    let activeCard = null;
    const reset = (card) => {
      if (!card) return;
      card.style.removeProperty('--qv-rx');
      card.style.removeProperty('--qv-ry');
      card.style.removeProperty('--qx');
      card.style.removeProperty('--qy');
      card.classList.remove('is-tilting');
    };
    stage.addEventListener('pointermove', (event) => {
      if (event.pointerType !== 'mouse' || motionOff()) { reset(activeCard); activeCard = null; return; }
      const card = event.target.closest(targetSelector);
      if (activeCard && activeCard !== card) reset(activeCard);
      activeCard = card;
      if (!card) return;
      const rect = card.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const px = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
      const py = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));
      const isBook = card.classList.contains('collection-cover');
      const gentle = document.documentElement.dataset.motion === 'gentle';
      const factor = isBook ? (gentle ? 4.2 : 8.2) : (gentle ? 2.4 : 4.6);
      const ry = ((px - 0.5) * factor * 2).toFixed(2);
      const rx = ((0.5 - py) * factor * 2).toFixed(2);
      card.style.setProperty('--qv-rx', `${rx}deg`);
      card.style.setProperty('--qv-ry', `${ry}deg`);
      card.style.setProperty('--qx', `${(px * 100).toFixed(1)}%`);
      card.style.setProperty('--qy', `${(py * 100).toFixed(1)}%`);
      card.classList.add('is-tilting');
    });
    stage.addEventListener('pointerleave', () => { reset(activeCard); activeCard = null; });
  }

  let lastAnimatedRoute = '';
  function isMotionDisabled() {
    return document.documentElement.dataset.motion === 'off' || !!root.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  }

  function animateStageEntrance(stage, route) {
    if (!stage || isMotionDisabled() || route === lastAnimatedRoute) return;
    lastAnimatedRoute = route;
    stage.classList.remove('qv-stage-enter');
    void stage.offsetWidth;
    stage.classList.add('qv-stage-enter');
    const clearStage = () => stage.classList.remove('qv-stage-enter');
    stage.addEventListener('animationend', clearStage, { once: true });
    setTimeout(clearStage, 420);
    const items = stage.querySelectorAll(
      ':scope > .toolbar, :scope > .paper, :scope > .work > *, .collection-item, .resource-card, .asset-card, .finding, .stat, .section-group, .block'
    );
    const cap = Math.min(items.length, 8);
    for (let i = 0; i < cap; i++) {
      const el = items[i];
      el.style.setProperty('--qv-reveal-i', String(i));
      el.classList.add('qv-reveal');
      const done = () => el.classList.remove('qv-reveal');
      el.addEventListener('animationend', done, { once: true });
      setTimeout(done, 520 + i * 40);
    }
  }

  function bindGlobalShimmer() {
    const main = document.querySelector('.main');
    if (main && !main.querySelector('.qv-pointer-aura')) {
      const aura = document.createElement('div');
      aura.className = 'qv-pointer-aura';
      aura.setAttribute('aria-hidden', 'true');
      main.prepend(aura);
      let raf = 0, mx = 0, my = 0;
      main.addEventListener('pointermove', (event) => {
        if (event.pointerType !== 'mouse' || isMotionDisabled()) { aura.classList.remove('is-live'); return; }
        const rect = main.getBoundingClientRect();
        mx = event.clientX - rect.left;
        my = event.clientY - rect.top;
        if (!raf) {
          raf = requestAnimationFrame(() => {
            raf = 0;
            aura.style.setProperty('--qv-mx', `${mx.toFixed(0)}px`);
            aura.style.setProperty('--qv-my', `${my.toFixed(0)}px`);
            aura.classList.add('is-live');
          });
        }
      }, { passive: true });
      main.addEventListener('pointerleave', () => aura.classList.remove('is-live'));
    }

    let fxLayer = document.getElementById('qv-fx-layer');
    if (!fxLayer) {
      fxLayer = document.createElement('div');
      fxLayer.id = 'qv-fx-layer';
      fxLayer.className = 'qv-fx-layer';
      fxLayer.setAttribute('aria-hidden', 'true');
      document.body.appendChild(fxLayer);
    }

    let cursorHalo = fxLayer.querySelector('.qv-cursor-halo');
    if (!cursorHalo) {
      cursorHalo = document.createElement('span');
      cursorHalo.className = 'qv-cursor-halo';
      fxLayer.appendChild(cursorHalo);
    }

    const textInputSel = 'input:not([type="button"]):not([type="submit"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]), textarea, select, [contenteditable=""], [contenteditable="true"]';
    const interactiveSel = '.btn:not(:disabled), .nav-btn, .ws-icon-button, .ws-command-trigger, .qc-current-card, .pick, .entry, .persona-item, .persona-pick, .theme-card, .collection-open, .gallery-open, .toast-action, .ws-settings-tabs > button, .work-page-item, .trash-inspect, .file-overview-work, summary';
    const spotlightSel = '.btn:not(:disabled), .paper, .toolbar, .qc-current-card, .pick, .entry, .persona-item, .persona-pick, .theme-card, .qv-settings-card, .check-tabs button, .ws-settings-tabs > button, .work-page-item, .trash-inspect, .file-overview-work, .ws-quick-instructions button, .qv-palette-card';
    const rippleSel = '.btn:not(:disabled), .nav-btn, .pick, .entry, .persona-pick, .theme-card, .toast-action, .check-tabs button, .ws-settings-tabs > button, .fold-name, .qv-palette-card, .rail-char, .collection-filters button, .work-page-item, .ws-quick-instructions button, .ws-icon-button';
    const palette = ['#ffd479', '#ff9ec4', '#c79cff', '#70e0d2'];

    let tx = -200, ty = -200, cx = -200, cy = -200, cursorRaf = 0, cursorSeen = false, lastMote = 0;
    let spotEl = null, spotX = 0, spotY = 0, spotRaf = 0;
    const isGentle = () => document.documentElement.dataset.motion === 'gentle';

    const tickCursor = () => {
      cursorRaf = 0;
      if (isMotionDisabled()) { cursorHalo.classList.remove('is-visible'); return; }
      cx += (tx - cx) * 0.3;
      cy += (ty - cy) * 0.3;
      cursorHalo.style.transform = `translate3d(${cx.toFixed(1)}px, ${cy.toFixed(1)}px, 0)`;
      if (Math.abs(tx - cx) > 0.35 || Math.abs(ty - cy) > 0.35) {
        cursorRaf = requestAnimationFrame(tickCursor);
      }
    };

    const flushSpot = () => {
      spotRaf = 0;
      if (!spotEl || !spotEl.isConnected || isMotionDisabled()) return;
      const r = spotEl.getBoundingClientRect();
      if (r.width && r.height) {
        spotEl.style.setProperty('--qv-bx', `${(spotX - r.left).toFixed(0)}px`);
        spotEl.style.setProperty('--qv-by', `${(spotY - r.top).toFixed(0)}px`);
      }
    };

    document.addEventListener('pointermove', (event) => {
      if (event.pointerType !== 'mouse' || isMotionDisabled()) {
        cursorHalo.classList.remove('is-visible');
        return;
      }
      tx = event.clientX;
      ty = event.clientY;
      if (!cursorSeen) { cursorSeen = true; cx = tx; cy = ty; }

      const overText = !!event.target?.closest?.(textInputSel);
      const overInteractive = !overText && !!event.target?.closest?.(interactiveSel);
      cursorHalo.classList.toggle('is-visible', !overText);
      cursorHalo.classList.toggle('is-hover', overInteractive);
      if (!cursorRaf) cursorRaf = requestAnimationFrame(tickCursor);

      const spot = event.target?.closest?.(spotlightSel);
      if (spot) {
        spotEl = spot;
        spotX = event.clientX;
        spotY = event.clientY;
        if (!spotRaf) spotRaf = requestAnimationFrame(flushSpot);
      }

      if (!overText && !isGentle() && fxLayer.childElementCount < 28) {
        const now = performance.now();
        if (now - lastMote > 54) {
          lastMote = now;
          const mote = document.createElement('span');
          const color = palette[(Math.random() * palette.length) | 0];
          mote.className = 'qv-stardust-mote';
          mote.style.left = `${tx}px`;
          mote.style.top = `${ty}px`;
          mote.style.setProperty('--qv-mote-color', color);
          fxLayer.appendChild(mote);
          const drop = () => mote.remove();
          mote.addEventListener('animationend', drop, { once: true });
          setTimeout(drop, 560);
        }
      }
    }, { passive: true });

    document.addEventListener('pointerleave', () => { cursorHalo.classList.remove('is-visible'); spotEl = null; });

    document.addEventListener('pointerdown', (event) => {
      if (!event.isTrusted || event.button !== 0 || isMotionDisabled()) return;
      const overText = !!event.target?.closest?.(textInputSel);
      if (!overText && fxLayer.childElementCount < 36) {
        const ring = document.createElement('span');
        ring.className = 'qv-click-ring';
        ring.style.left = `${event.clientX}px`;
        ring.style.top = `${event.clientY}px`;
        fxLayer.appendChild(ring);
        const dropRing = () => ring.remove();
        ring.addEventListener('animationend', dropRing, { once: true });
        setTimeout(dropRing, 600);

        if (!isGentle()) {
          for (let i = 0; i < 6; i++) {
            const angle = (Math.PI * 2 * i) / 6 + (Math.random() - 0.5) * 0.45;
            const dist = 18 + Math.random() * 20;
            const spark = document.createElement('span');
            spark.className = 'qv-click-spark';
            spark.style.left = `${event.clientX}px`;
            spark.style.top = `${event.clientY}px`;
            spark.style.setProperty('--qv-dx', `${(Math.cos(angle) * dist).toFixed(1)}px`);
            spark.style.setProperty('--qv-dy', `${(Math.sin(angle) * dist).toFixed(1)}px`);
            spark.style.setProperty('--qv-mote-color', palette[i % palette.length]);
            fxLayer.appendChild(spark);
            const dropSpark = () => spark.remove();
            spark.addEventListener('animationend', dropSpark, { once: true });
            setTimeout(dropSpark, 620);
          }
        }
      }

      const target = event.target?.closest?.(rippleSel);
      if (!target || target.disabled) return;
      const rect = target.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      target.style.setProperty('--qv-bx', `${(event.clientX - rect.left).toFixed(0)}px`);
      target.style.setProperty('--qv-by', `${(event.clientY - rect.top).toFixed(0)}px`);
      const size = Math.max(rect.width, rect.height) * 1.45;
      const ripple = document.createElement('span');
      ripple.className = 'qv-ripple';
      ripple.setAttribute('aria-hidden', 'true');
      ripple.style.width = `${size}px`;
      ripple.style.height = `${size}px`;
      ripple.style.left = `${event.clientX - rect.left - size / 2}px`;
      ripple.style.top = `${event.clientY - rect.top - size / 2}px`;
      target.appendChild(ripple);
      const cleanup = () => ripple.remove();
      ripple.addEventListener('animationend', cleanup, { once: true });
      setTimeout(cleanup, 620);
      if (!isGentle() && target.matches('.btn-primary, .qv-copilot-trigger')) {
        target.classList.remove('qv-btn-echo');
        void target.offsetWidth;
        target.classList.add('qv-btn-echo');
        const clearEcho = () => target.classList.remove('qv-btn-echo');
        target.addEventListener('animationend', clearEcho, { once: true });
        setTimeout(clearEcho, 520);
      }
    }, { passive: true });
  }

  function syncRangeTrack(input) {
    if (!input || input.type !== 'range') return;
    const min = Number(input.min === '' ? 0 : input.min);
    const max = Number(input.max === '' ? 100 : input.max);
    const val = Number(input.value === '' ? min : input.value);
    const pct = max > min ? Math.max(0, Math.min(100, ((val - min) / (max - min)) * 100)) : 0;
    input.style.setProperty('--qv-range-pct', `${pct.toFixed(2)}%`);
  }

  function syncRanges(scope = document) {
    scope?.querySelectorAll?.('input[type="range"]')?.forEach(syncRangeTrack);
  }

  function enhance(stage) {
    stage.dataset.route = UI().state.route;
    syncRanges(stage);
    const resources = stage.querySelector('#sticker-host');
    if (resources?.childElementCount && !resources.closest('.ws-resource-details')) {
      const details = document.createElement('details'); details.className = 'ws-assist-details ws-resource-details';
      details.innerHTML = `<summary>${icon('assets')}${tr('表情包与文件工具')}</summary>`;
      stage.appendChild(details); details.appendChild(resources);
      const json = stage.querySelector('#json-host'); if (json) details.appendChild(json);
    }
    const ai = stage.querySelector('.ai-editor-grid');
    if (ai) {
      resizeHandle(ai, ai.querySelector('.ai-target-panel'), 'target', '调整目录宽度');
      resizeHandle(ai, ai.querySelector('.ai-chat-panel'), 'chat', '调整 AI 面板宽度', -1);
      const source = ai.querySelector('.ai-source-panel');
      if (source && !source.querySelector('[data-source-focus]')) {
        const button = document.createElement('button'); button.type = 'button'; button.className = 'ws-icon-button'; button.dataset.sourceFocus = ''; button.title = tr('专注编辑'); button.setAttribute('aria-label', tr('专注编辑')); button.setAttribute('aria-pressed', 'false'); button.innerHTML = icon('focus');
        source.querySelector('.ai-panel-heading')?.appendChild(button);
        button.onclick = () => { const on = ai.classList.toggle('source-focused'); button.setAttribute('aria-pressed', String(on)); };
      }
      const targets = ai.querySelectorAll('.ai-target-row');
      targets.forEach((row) => { row.classList.toggle('is-selected', !!row.querySelector('input:checked')); });
    }
    const directory = stage.querySelector('.board-layout');
    if (directory) resizeHandle(directory, directory.querySelector('.board'), 'directory', '调整目录宽度');
    const form = stage.querySelector('#char-form');
    if (form && !form.querySelector('.ws-form-heading')) {
      const heading = document.createElement('header'); heading.className = 'ws-form-heading'; heading.innerHTML = `<div><span class="ws-kicker">${tr('角色卡')}</span><h3>${tr('人物设定')}</h3></div><div class="row"><button type="button" class="btn btn-small" data-card-organize>${icon('sections')}${tr('整理分栏')}</button><button type="button" class="btn btn-small" data-card-collaborate>${icon('studio')}${tr('让 AI 帮忙改')}</button></div>`;
      heading.querySelector('[data-card-collaborate]').onclick = () => editWithAI({ kind: 'character', id: UI().state.sel.character });
      heading.querySelector('[data-card-organize]').onclick = () => root.NIJANOrganizePanel.open({ kind: 'character', cardId: UI().state.sel.character });
      form.prepend(heading);
    }
    stage.querySelectorAll('[data-quick-instruction]').forEach((button) => {
      button.onclick = () => { const area = stage.querySelector('#ai-instruction'); if (!area) return; area.value = area.value.trim() ? `${area.value.trim()}\n${button.dataset.quickInstruction}` : button.dataset.quickInstruction; area.dispatchEvent(new Event('input', { bubbles: true })); area.focus(); };
    });
    stage.querySelectorAll('[data-context-remove]').forEach((button) => {
      button.onclick = () => { const target = [...stage.querySelectorAll('[data-target]')].find((input) => input.dataset.target === button.dataset.contextRemove); if (target) { target.checked = false; target.dispatchEvent(new Event('change', { bubbles: true })); } };
    });
    enhanceAttribution(stage);
    bindCoverTilt(stage);
    animateStageEntrance(stage, UI().state.route);
    requestAnimationFrame(syncNavPill);
  }
  function mount() {
    if (mounted) return; mounted = true;
    document.querySelector('.shell')?.classList.toggle('nav-collapsed', !!prefs.collapsed);
    document.querySelector('[data-workspace="sidebar"]')?.setAttribute('aria-expanded', String(!prefs.collapsed));
    if (prefs.collapsed) document.querySelector('.nav-tools')?.setAttribute('open', '');
    const entry = new URLSearchParams(location.search).get('entry'); if (entry) UI().state.sel.entry = entry;
    document.body.insertAdjacentHTML('beforeend', '<div id="workspace-command" class="workspace-overlay" hidden></div><div id="workspace-peek" hidden></div><div id="workspace-context" class="workspace-context" role="menu" hidden></div>');
    document.getElementById('workspace-command').onclick = (event) => { if (event.target.id === 'workspace-command') closeCommand(); };
    document.addEventListener('click', (event) => {
      const action = event.target.closest('[data-workspace]');
      if (action) {
        const name = action.dataset.workspace;
        if (name === 'command') openCommand();
        if (name === 'settings') document.querySelector('[data-shell="settings"]')?.click();
        if (name === 'close-command') closeCommand();
        if (name === 'sidebar') { prefs.collapsed = !prefs.collapsed; savePrefs(); const shell = document.querySelector('.shell'); shell.classList.toggle('nav-collapsed', prefs.collapsed); action.setAttribute('aria-expanded', String(!prefs.collapsed)); const tools = document.querySelector('.nav-tools'); if (tools && prefs.collapsed) tools.open = true; const pill = document.querySelector('.qv-nav-pill'); if (pill) pill.style.transition = 'none'; requestAnimationFrame(() => requestAnimationFrame(() => { syncNavPill(); if (pill) pill.style.removeProperty('transition'); })); setTimeout(() => { if (pill) pill.style.transition = 'none'; syncNavPill(); requestAnimationFrame(() => pill?.style.removeProperty('transition')); }, 230); }
        if (name === 'focus') setFocus(!focusMode);
      }
      const peek = event.target.closest('[data-peek-entry],[data-peek-card]');
      if (peek) { event.stopPropagation(); showPeek(rowRef(peek), peek, true); }
      if (!event.target.closest('#workspace-context')) { const menu = document.getElementById('workspace-context'); if (menu) menu.hidden = true; }
    }, true);
    document.addEventListener('pointerover', (event) => {
      const target = event.target.closest('[data-peek-entry],[data-peek-card]');
      if (!target || target.contains(event.relatedTarget)) return;
      clearTimeout(peekTimer); peekTimer = setTimeout(() => { if (document.getElementById('workspace-peek').hidden) showPeek(rowRef(target), target); }, 500);
    });
    document.addEventListener('pointerout', (event) => { const target = event.target.closest('[data-peek-entry],[data-peek-card]'); if (target && !target.contains(event.relatedTarget)) clearTimeout(peekTimer); });
    document.addEventListener('contextmenu', (event) => {
      const row = event.target.closest('.entry[data-id],.pick[data-id]'); const ref = row && rowRef(row); if (!ref) return;
      event.preventDefault(); closePeek();
      const menu = document.getElementById('workspace-context'); menu.hidden = false;
      menu.innerHTML = `<button type="button" role="menuitem" data-menu="preview">${icon('eye')}${tr('原文预览')}</button><button type="button" role="menuitem" data-menu="ai">${icon('studio')}${tr('交给 AI 修改')}</button><button type="button" role="menuitem" data-menu="copy">${icon('sections')}${tr('复制名称')}</button>`;
      menu.style.left = `${Math.max(8, Math.min(event.clientX || row.getBoundingClientRect().left, innerWidth - 220))}px`;
      menu.style.top = `${Math.max(8, Math.min(event.clientY || row.getBoundingClientRect().top, innerHeight - 160))}px`;
      menu.querySelector('[data-menu="preview"]').onclick = () => showPeek(ref, row, true);
      menu.querySelector('[data-menu="ai"]').onclick = () => editWithAI(ref);
      menu.querySelector('[data-menu="copy"]').onclick = () => { UI().copyText(lookup(ref)?.name || ''); menu.hidden = true; };
      menu.querySelector('button')?.focus({preventScroll:true});
    });
    document.addEventListener('keydown', (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); openCommand(); return; }
      const command = document.getElementById('workspace-command');
      if (!command.hidden) {
        if (event.key === 'PageUp' || event.key === 'PageDown') {
          event.preventDefault();
          const next = event.key === 'PageDown';
          if (next ? commandHasMore : commandOffset > 0) paintCommand(document.getElementById('workspace-command-input').value, commandOffset + (next ? 1 : -1) * commandPageSize);
        }
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); commandIndex = commandItems.length ? (commandIndex + (event.key === 'ArrowDown' ? 1 : -1) + commandItems.length) % commandItems.length : 0; syncCommandIndex(); }
        if (event.key === 'Enter' && !event.isComposing && document.activeElement.id === 'workspace-command-input') { event.preventDefault(); runCommand(commandIndex); }
      }
      if (event.key === 'Escape') {
        if (!command.hidden) { event.preventDefault(); closeCommand(); return; }
        const peek = document.getElementById('workspace-peek'), menu = document.getElementById('workspace-context');
        if (!peek.hidden || !menu.hidden) { event.preventDefault(); closePeek(); return; }
        const settingsClose = document.querySelector('#modal-root.show #set-close');
        if (settingsClose) { event.preventDefault(); settingsClose.click(); return; }
        const focused = document.querySelector('.source-focused'); if (focused) { focused.classList.remove('source-focused'); focused.querySelector('[data-source-focus]')?.setAttribute('aria-pressed', 'false'); return; }
        if (focusMode) setFocus(false);
      }
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && !event.isComposing) {
        const id = document.activeElement.id;
        const button = { 'ai-instruction': 'ai-revise', 'ai-creation-message': 'ai-discuss' }[id];
        if (button) { event.preventDefault(); document.getElementById(button)?.click(); }
      }
      const context = document.getElementById('workspace-context');
      if (!context.hidden && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) { event.preventDefault(); const items = [...context.querySelectorAll('button')], index = items.indexOf(document.activeElement); items[(index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus({preventScroll:true}); }
      const modal = !command.hidden ? command.querySelector('[role="dialog"]') : document.querySelector('.workspace-sheet') || document.querySelector('#modal-root.show [role="dialog"]');
      if (modal && event.key === 'Tab') {
        const items = UI().dialogTabStops(modal);
        const first = items[0], last = items[items.length - 1];
        const active = document.activeElement;
        if (!modal.contains(active) || (event.shiftKey ? active === first : active === last)) {
          event.preventDefault();
          (event.shiftKey ? last : first)?.focus();
        }
      }
    });
    addEventListener('resize', () => { closePeek(); syncNavPill(); });
    document.querySelector('.nav-tools')?.addEventListener('toggle', () => requestAnimationFrame(syncNavPill));
    document.querySelector('.shell')?.addEventListener('transitionend', (event) => {
      if (event.target === event.currentTarget && event.propertyName === 'grid-template-columns') syncNavPill();
    });
    const navListEl = document.querySelector('.nav-list');
    if (navListEl && typeof ResizeObserver === 'function') {
      new ResizeObserver(() => requestAnimationFrame(syncNavPill)).observe(navListEl);
    }
    requestAnimationFrame(syncNavPill);
    document.addEventListener('input', (event) => { if (event.target?.matches?.('input[type="range"]')) syncRangeTrack(event.target); });
    document.addEventListener('change', (event) => { if (event.target?.matches?.('input[type="range"]')) syncRangeTrack(event.target); });
    syncRanges(document);
    bindGlobalShimmer();
    playBootSplash({ force: false });
  }
  function prepareSettings(host) {
    const modal = host.querySelector('.modal'); if (!modal) return;
    const children = [...modal.children], heading = modal.querySelector('h3'), footer = modal.querySelector('#set-close').parentElement;
    const head = document.createElement('header'); head.className = 'ws-settings-head';
    const topClose = document.createElement('button'); topClose.type = 'button'; topClose.className = 'ws-icon-button'; topClose.setAttribute('aria-label', tr('关闭')); topClose.innerHTML = icon('close'); topClose.onclick = () => host.querySelector('#set-close')?.click();
    head.append(heading, topClose);
    const tabs = document.createElement('nav'); tabs.className = 'ws-settings-tabs'; tabs.setAttribute('role', 'tablist'); tabs.setAttribute('aria-label', tr('设置分类'));
    const content = document.createElement('div'); content.className = 'ws-settings-content';
    const panels = {};
    [['model', '模型接入'], ['writing', '创作偏好'], ['appearance', '外观与语言']].forEach(([id, label]) => {
      const button = document.createElement('button'); button.type = 'button'; button.id = `settings-${id}-tab`; button.dataset.settingsTab = id; button.setAttribute('role', 'tab'); button.setAttribute('aria-controls', `settings-${id}-panel`); button.textContent = tr(label); tabs.append(button);
      const panel = document.createElement('section'); panel.id = `settings-${id}-panel`; panel.setAttribute('role', 'tabpanel'); panel.setAttribute('aria-labelledby', button.id); panel.tabIndex = 0; panels[id] = panel; content.append(panel);
    });
    let group = 'appearance';
    children.forEach((child) => {
      if (child === heading || child === footer) return;
      if (child.querySelector('#set-json')) group = 'writing';
      if (child.hasAttribute('data-model-heading')) { group = 'model'; child.hidden = true; }
      if (child.querySelector('#set-profile')) group = 'writing';
      if (child.matches('p.field-label') && child.textContent.trim() === '主题') group = 'appearance';
      panels[group].append(child);
    });
    const wrapCard = (panel, nodes, cls = '') => {
      const live = nodes.filter((node) => node && panel.contains(node));
      if (!live.length) return null;
      const card = document.createElement('div');
      card.className = `qv-settings-card${cls ? ' ' + cls : ''}`;
      live[0].before(card);
      card.append(...live);
      return card;
    };
    const fieldOf = (panel, sel) => panel.querySelector(sel)?.closest('.field, .row, .check') || panel.querySelector(sel);
    // Group Model panel into clean cards
    {
      const p = panels.model;
      const profileRow = fieldOf(p, '#profile-name');
      if (profileRow) profileRow.classList.add('qv-inline-grow');
      wrapCard(p, [fieldOf(p, '#connection-profiles'), profileRow, fieldOf(p, '#rename-profile'),
        fieldOf(p, '#model-fast-profile'), p.querySelector('#model-fast-profile-help')]);
      const prov = p.querySelector('#model-provider-label')?.closest('.field');
      if (prov) prov.classList.add('qv-provider-group');
      wrapCard(p, [
        prov,
        fieldOf(p, '#set-base'),
        fieldOf(p, '#set-protocol'),
        fieldOf(p, '#set-key'),
        fieldOf(p, '#model-key-status'),
        p.querySelector('#model-key-rebuild-review'),
        fieldOf(p, '#set-connect'),
        fieldOf(p, '#set-connect')?.nextElementSibling?.matches?.('p.help') ? fieldOf(p, '#set-connect').nextElementSibling : null,
      ]);
      const winField = fieldOf(p, '#model-window'), outField = fieldOf(p, '#model-max-output'), idleField = fieldOf(p, '#model-idle-minutes');
      if (winField && outField) {
        const pair = document.createElement('div'); pair.className = 'qv-settings-grid';
        winField.before(pair); pair.append(winField, outField);
      }
      wrapCard(p, [
        fieldOf(p, '#set-model'),
        fieldOf(p, '#model-id'),
        p.querySelector('#model-target-profile-note'),
        p.querySelector('.qv-settings-grid'),
        p.querySelector('#model-max-output-presets'),
        p.querySelector('#model-max-output-help'),
        p.querySelector('#model-info'),
        fieldOf(p, '#set-reasoning'),
        p.querySelector('#model-reasoning-help'),
        idleField,
        p.querySelector('#model-idle-help'),
      ]);
      wrapCard(p, [fieldOf(p, '#set-ping'), fieldOf(p, '#set-test'), p.querySelector('#set-reply')]);
    }
    // Group Writing panel into clean cards
    {
      const p = panels.writing;
      const basePreset = p.querySelector('#authoring-base-preset-panel');
      if (basePreset) p.prepend(basePreset);
      const lenField = fieldOf(p, '#set-length'), charsField = fieldOf(p, '#set-chars');
      if (lenField && charsField) {
        const pair = document.createElement('div'); pair.className = 'qv-settings-grid';
        lenField.before(pair); pair.append(lenField, charsField);
      }
      wrapCard(p, [fieldOf(p, '#set-profile'), fieldOf(p, '#set-temp'), p.querySelector('.qv-settings-grid'), ...p.querySelectorAll(':scope > p.help')]);
      wrapCard(p, [fieldOf(p, '#set-adult'), fieldOf(p, '#set-json'), fieldOf(p, '#set-teach')]);
    }
    // Group Appearance panel into clean cards with 4-col color swatches & 2-col sliders
    {
      const p = panels.appearance;
      const motionField = fieldOf(p, '#set-motion'), bootField = fieldOf(p, '#set-boot-animation');
      const replayRow = fieldOf(p, '#set-boot-replay');
      const bootHelp = replayRow?.nextElementSibling?.matches?.('p.help') ? replayRow.nextElementSibling : null;
      const motionPair = document.createElement('div'); motionPair.className = 'qv-settings-grid';
      if (motionField && bootField) { motionField.before(motionPair); motionPair.append(motionField, bootField); }
      const langCard = wrapCard(p, [fieldOf(p, '#set-lang'), motionPair.childElementCount ? motionPair : null, replayRow, bootHelp, fieldOf(p, '#set-teach')]);
      if (langCard) p.prepend(langCard);
      const colors = ['#set-bg', '#set-paper', '#set-ink', '#set-accent'].map((id) => fieldOf(p, id)).filter(Boolean);
      let colorGrid = null;
      if (colors.length) {
        colorGrid = document.createElement('div'); colorGrid.className = 'qv-color-grid';
        colors[0].before(colorGrid); colorGrid.append(...colors);
      }
      const themeTitle = [...p.children].find((el) => el.matches('p.field-label'));
      const paletteSection = p.querySelector('#theme-palette-section');
      const roomCheck = fieldOf(p, '#set-room-palette');
      const roomHelp = roomCheck?.nextElementSibling?.matches?.('p.help') ? roomCheck.nextElementSibling : null;
      wrapCard(p, [themeTitle, p.querySelector('#theme-import-panel'), paletteSection, roomCheck, roomHelp, colorGrid]);
      const metrics = ['#set-radius', '#set-scale', '#set-cursor', '#set-density'].map((id) => fieldOf(p, id)).filter(Boolean);
      if (metrics.length) {
        const grid = document.createElement('div'); grid.className = 'qv-settings-grid';
        metrics[0].before(grid); grid.append(...metrics);
        wrapCard(p, [grid]);
      }
      syncRanges(modal);
    }
    footer.className = 'ws-settings-footer';
    const note = document.createElement('small'); note.textContent = tr('设置自动保存在本机'); footer.prepend(note);
    modal.replaceChildren(head, tabs, content, footer); modal.classList.add('ws-settings');
    const activate = (id, focus = false) => {
      tabs.querySelectorAll('button').forEach((button) => { const on = button.dataset.settingsTab === id; button.setAttribute('aria-selected', String(on)); button.tabIndex = on ? 0 : -1; if (on && focus) button.focus(); });
      Object.entries(panels).forEach(([key, panel]) => { panel.hidden = key !== id; }); content.scrollTop = 0;
    };
    tabs.querySelectorAll('button').forEach((button, index) => {
      button.onclick = () => activate(button.dataset.settingsTab);
      button.onkeydown = (event) => { const buttons = [...tabs.querySelectorAll('button')]; if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') { event.preventDefault(); activate(buttons[(index + (event.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length].dataset.settingsTab, true); } };
    });
    activate('model'); topClose.focus();
  }
  root.TAWorkspace = { icon, mount, enhance, openEntity, editWithAI, showPeek, sourceDetails, prepareSettings, playBootSplash, dismissBootSplash };
})(globalThis);
