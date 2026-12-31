/* Paginated frosted-glass chat reader with sticky directory, cross-page search and bookmarks. */
(function (root) {
  'use strict';

  const PAGE_SIZES = [20, 30, 50, 100];
  const DEFAULT_PAGE_SIZE = 30;
  const DIR_PAGE_SIZE = 12;

  function normalizePageSize(value) {
    const num = Number(value);
    return PAGE_SIZES.includes(num) ? num : DEFAULT_PAGE_SIZE;
  }

  function pageNumbers(current, total) {
    if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
    const items = [1];
    const start = Math.max(2, current - 1);
    const end = Math.min(total - 1, current + 1);
    if (start > 2) items.push('…');
    for (let p = start; p <= end; p += 1) items.push(p);
    if (end < total - 1) items.push('…');
    items.push(total);
    return items;
  }

  function paginate(total, page, pageSize) {
    const count = Math.max(0, Number.isFinite(total) ? Math.floor(total) : 0);
    const size = normalizePageSize(pageSize);
    const pages = Math.max(1, Math.ceil(count / size));
    const current = Math.min(pages, Math.max(1, Number.isFinite(Number(page)) ? Math.floor(Number(page)) : 1));
    const start = (current - 1) * size;
    const end = Math.min(count, start + size);
    return { total: count, size, pages, page: current, start, end, items: pageNumbers(current, pages) };
  }

  function escapeRegex(text) {
    return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function findGlobalHits(messages, needle) {
    const clean = String(needle || '').trim();
    if (!clean || !Array.isArray(messages) || !messages.length) return [];
    const pattern = new RegExp(escapeRegex(clean), 'gi');
    const hits = [];
    for (let msgIndex = 0; msgIndex < messages.length; msgIndex += 1) {
      const text = String(messages[msgIndex]?.mes ?? '');
      let hitInMsg = 0;
      pattern.lastIndex = 0;
      for (const _match of text.matchAll(pattern)) {
        hits.push({ msgIndex, hitInMsg });
        hitInMsg += 1;
      }
    }
    return hits;
  }

  function chatBackgroundUrl(UI, asset) {
    const url = UI.imageUrl(asset);
    if (!url || /["'\\\u0000-\u001f\u007f-\u009f]/u.test(url)) return '';
    if (url.startsWith('blob:')) return UI.isPreviewBlob(asset, url) ? url : '';
    const header = /^data:image\/[a-z0-9][\w.+-]*(?:;[\w.-]+=[\w.%+-]+)*(;base64)?,/i.exec(url);
    if (!header) return '';
    const payload = url.slice(header[0].length);
    if (!payload || /%(?![\da-f]{2})/i.test(payload)) return '';
    if (header[1]) {
      try { atob(payload.includes('%') ? decodeURIComponent(payload) : payload); }
      catch { return ''; }
    }
    return url;
  }

  function readerState(UI) {
    if (!UI.state.chatReader || typeof UI.state.chatReader !== 'object') {
      UI.state.chatReader = { pageSize: DEFAULT_PAGE_SIZE, pages: {}, dirPage: 1, dirFilter: '' };
    }
    const state = UI.state.chatReader;
    state.pageSize = normalizePageSize(state.pageSize);
    if (!state.pages || typeof state.pages !== 'object') state.pages = {};
    if (!Number.isSafeInteger(state.dirPage) || state.dirPage < 1) state.dirPage = 1;
    if (typeof state.dirFilter !== 'string') state.dirFilter = '';
    return state;
  }

  function speakerGlyph(name) {
    const trimmed = String(name || '').trim();
    if (!trimmed) return '·';
    return [...trimmed][0].toUpperCase();
  }

  function render(stage, deps) {
    const UI = root.TAUI;
    const Store = root.TAStore;
    const F = root.TAFormats;
    const { commitCurrentLibrary, deleteWork, hint } = deps;
    const lib = UI.state.lib;
    const rs = readerState(UI);
    const chats = lib.chats.filter((item) => UI.matchQuery((item.name || '') + (item.characterName || '')));
    const current = chats.find((item) => item.id === UI.state.sel.chat)
      || Store.byId(chats, UI.state.sel.chat)
      || chats[0]
      || null;
    if (current) UI.state.sel.chat = current.id;
    const backgrounds = lib.assets.filter((asset) => asset.kind === 'background' || asset.kind === 'avatar' || Store.sameId(asset.id, lib.settings.chatBackgroundAssetId));

    stage.innerHTML = `<div class="toolbar cr-toolbar">
      <button type="button" class="btn btn-primary" id="import-chat">导入 JSON / JSONL</button>
      <button type="button" class="btn" id="export-chat" ${current ? '' : 'disabled'}>导出阅读稿</button>
      <button type="button" class="btn btn-danger" id="del-chat" ${current ? '' : 'disabled'}>删除</button>
      <label class="dark-muted cr-bg-field">背景<select id="chat-bg"><option value="">无</option>${backgrounds.map((asset) => `<option data-no-translate value="${UI.esc(asset.id)}"${Store.sameId(lib.settings.chatBackgroundAssetId, asset.id) ? ' selected' : ''}>${UI.esc(asset.name)}</option>`).join('')}</select></label>
      ${hint('导入 jsonl 或消息数组，也可拖进来。背景只影响这页。导出的阅读稿不会写回酒馆。')}
    </div><div id="chat-body"></div>`;

    stage.querySelector('#chat-bg').onchange = (event) => {
      lib.settings.chatBackgroundAssetId = Store.byId(backgrounds, event.target.value)?.id ?? null;
      UI.markDirty('settings');
      UI.renderStage();
    };

    const importButton = stage.querySelector('#import-chat');
    const importChat = async (file) => {
      if (!file) return;
      try {
        const text = await UI.readText(file);
        const parsed = F.chatFromText(text, file.name);
        await commitCurrentLibrary((candidate) => {
          if (!(typeof parsed.id === 'string' && parsed.id.trim() || Number.isSafeInteger(parsed.id)) ||
              candidate.chats.some((row) => String(row.id) === String(parsed.id))) parsed.id = Store.uid('chat');
          candidate.chats.unshift(parsed);
        });
        if (importButton.isConnected) {
          UI.state.sel.chat = parsed.id;
          rs.pages[Store.idKey(parsed.id)] = 1;
          rs.dirPage = 1;
        }
        UI.renderStage();
        UI.toast(`已读入 ${parsed.messages.length} 条消息`, { kind: 'success' });
      } catch (error) { UI.toast(UI.t(error.message || '这份聊天认不出'), { kind: 'error' }); }
    };
    importButton.onclick = async () => importChat(await UI.pickFile('.json,.jsonl,.txt,application/json'));
    stage.ondragover = (event) => event.preventDefault();
    stage.ondrop = (event) => { event.preventDefault(); importChat(event.dataTransfer.files && event.dataTransfer.files[0]); };

    const body = stage.querySelector('#chat-body');
    if (!current) {
      body.appendChild(UI.empty('还没有聊天', '导入酒馆的 jsonl 或消息数组。示例库里有一场雨夜。', '', null));
      return;
    }

    stage.querySelector('#export-chat').onclick = () => {
      const filename = `${UI.safeName(current.name)}.json`;
      UI.downloadJson(filename, current);
      UI.showExport(filename, '阅读稿。只供保存查阅，不会写回酒馆的 chats。');
    };
    stage.querySelector('#del-chat').onclick = () => deleteWork('chats', current);

    const chatKey = Store.idKey(current.id);
    const getPage = () => paginate(current.messages.length, rs.pages[chatKey] || 1, rs.pageSize);
    const setPage = (nextPage) => {
      const info = paginate(current.messages.length, nextPage, rs.pageSize);
      rs.pages[chatKey] = info.page;
      return info;
    };

    // Align target page before TAJournal.markChat consumes st.journalJump.
    const pendingJump = UI.state.journalJump;
    if (pendingJump && Store.sameId(pendingJump.chatId, current.id) && root.TAJournal?.resolve) {
      const loc = root.TAJournal.resolve(lib, pendingJump);
      if (loc.state === 'message') setPage(Math.floor(loc.floor / rs.pageSize) + 1);
      if (rs.dirFilter.trim() && !((current.name || '') + ' ' + (current.characterName || '')).toLowerCase().includes(rs.dirFilter.trim().toLowerCase())) {
        rs.dirFilter = '';
      }
    }

    const displayName = (item) => root.TAIntegrityPanel?.displayName ? root.TAIntegrityPanel.displayName(item) : (item.name || item.characterName || UI.t('未命名'));
    const query = UI.state.passageQuery || '';
    const charLabel = current.characterName && current.characterName !== current.name ? current.characterName : '';
    const userLabel = current.userName || '';

    body.innerHTML = `<div class="chat-wrap cr-layout">
      <aside class="paper cr-rail" aria-label="${UI.esc(UI.t('聊天目录'))}">
        <section class="cr-rail-section cr-dir-section">
          <div class="cr-rail-head">
            <strong>聊天目录</strong>
            <span class="cr-pill" id="cr-dir-count">${UI.esc(UI.t('chat.chatCount', { count: chats.length }))}</span>
          </div>
          <input id="chat-dir-filter" class="cr-dir-filter" type="search" placeholder="${UI.esc(UI.t('筛选聊天'))}" value="${UI.esc(rs.dirFilter)}" aria-label="${UI.esc(UI.t('筛选聊天'))}">
          <div class="cr-dir-list" id="chat-dir-list"></div>
          <div class="cr-dir-pager" id="chat-dir-pager" hidden></div>
        </section>
        <section class="cr-rail-section cr-bm-section">
          <div class="cr-rail-head">
            <strong>书签</strong>
            <span class="cr-pill" id="cr-bm-count">${UI.esc(UI.t('chat.bookmarkCount', { count: current.bookmarks.length }))}</span>
          </div>
          <div id="bookmark-list" class="cr-bm-list"></div>
        </section>
      </aside>
      <section class="paper chat-paper cr-desk" id="chat-paper">
        <div class="cr-desk-scrim">
          <header class="cr-head">
            <div class="cr-head-main">
              <h2 data-no-translate>${UI.esc(displayName(current))}</h2>
              <div class="cr-head-meta">
                ${charLabel ? `<span class="cr-meta-chip" data-no-translate>${UI.esc(charLabel)}</span>` : ''}
                ${userLabel ? `<span class="cr-meta-chip is-user" data-no-translate>${UI.esc(userLabel)}</span>` : ''}
              </div>
            </div>
            <div class="cr-head-right">
              <span class="cr-status-pill" id="cr-page-status" data-no-translate></span>
            </div>
          </header>
          <div class="cr-bar">
            <div class="cr-bar-row cr-search-row">
              <div class="cr-search-box">
                <input id="passage" type="text" placeholder="在这场聊天里找句子" value="${UI.esc(query)}">
                <button type="button" class="cr-clear-btn" id="clear-passage" aria-label="${UI.esc(UI.t('清除搜索'))}" title="${UI.esc(UI.t('清除搜索'))}" ${query ? '' : 'hidden'}>×</button>
              </div>
              <span class="cr-count-pill muted" id="hit-count"></span>
              <span class="cr-hit-pos" id="hit-pos" hidden></span>
              <div class="cr-btn-group">
                <button type="button" class="btn btn-small" id="prev-hit">上一处</button>
                <button type="button" class="btn btn-small" id="next-hit">下一处</button>
              </div>
              <div class="cr-btn-group cr-sel-group">
                <button type="button" class="btn btn-small" id="copy-sel">复制选段</button>
                <button type="button" class="btn btn-small" id="mark-sel">选段做成书签</button>
              </div>
            </div>
            <div class="cr-bar-row cr-nav-row">
              <label class="cr-inline-field">
                <span>每页</span>
                <select id="chat-page-size" aria-label="${UI.esc(UI.t('每页'))}">
                  ${PAGE_SIZES.map((n) => `<option value="${n}"${n === rs.pageSize ? ' selected' : ''}>${UI.esc(UI.t('chat.perPage', { count: n }))}</option>`).join('')}
                </select>
              </label>
              <form class="cr-floor-form" id="chat-jump-form">
                <label class="cr-inline-field">
                  <span>跳楼层</span>
                  <input id="chat-jump-floor" type="number" min="1" max="${Math.max(1, current.messages.length)}" step="1" inputmode="numeric" placeholder="#1–${Math.max(1, current.messages.length)}" ${current.messages.length ? '' : 'disabled'}>
                </label>
                <button type="submit" class="btn btn-small" id="chat-jump-go" ${current.messages.length ? '' : 'disabled'}>跳转</button>
              </form>
              <div class="cr-top-pager" id="cr-top-pager"></div>
            </div>
            ${hint('涂选正文后再复制或做成书签。上一处、下一处在搜索命中之间跳。')}
          </div>
          <div id="chat-log" class="cr-log"></div>
          <nav class="cr-pager" id="cr-bottom-pager" aria-label="${UI.esc(UI.t('分页导航'))}"></nav>
        </div>
      </section>
    </div>`;

    const paper = body.querySelector('#chat-paper');
    const url = chatBackgroundUrl(UI, UI.assetById(lib.settings.chatBackgroundAssetId));
    paper.style.backgroundImage = url ? `linear-gradient(rgba(13,10,18,0.78), rgba(13,10,18,0.88)), url("${url}")` : '';
    paper.classList.toggle('has-bg', Boolean(url));
    if (url.startsWith('blob:')) paper.dataset.previewBlob = url;

    const dirList = body.querySelector('#chat-dir-list');
    const dirPager = body.querySelector('#chat-dir-pager');
    const dirCount = body.querySelector('#cr-dir-count');
    const dirFilterInput = body.querySelector('#chat-dir-filter');
    const bmList = body.querySelector('#bookmark-list');
    const bmCount = body.querySelector('#cr-bm-count');
    const log = body.querySelector('#chat-log');
    const statusPill = body.querySelector('#cr-page-status');
    const hitCountEl = body.querySelector('#hit-count');
    const hitPosEl = body.querySelector('#hit-pos');
    const clearPassageBtn = body.querySelector('#clear-passage');
    const topPager = body.querySelector('#cr-top-pager');
    const bottomPager = body.querySelector('#cr-bottom-pager');

    const renderDirectory = (syncCurrent = false) => {
      const term = rs.dirFilter.trim().toLowerCase();
      const filtered = term
        ? chats.filter((item) => ((item.name || '') + ' ' + (item.characterName || '')).toLowerCase().includes(term))
        : chats;
      dirCount.textContent = UI.t('chat.chatCount', { count: filtered.length });
      if (syncCurrent) {
        const idx = filtered.findIndex((item) => Store.sameId(item.id, current.id));
        if (idx >= 0) rs.dirPage = Math.floor(idx / DIR_PAGE_SIZE) + 1;
      }
      const totalDirPages = Math.max(1, Math.ceil(filtered.length / DIR_PAGE_SIZE));
      rs.dirPage = Math.min(totalDirPages, Math.max(1, rs.dirPage));
      const slice = filtered.slice((rs.dirPage - 1) * DIR_PAGE_SIZE, rs.dirPage * DIR_PAGE_SIZE);
      if (!slice.length) {
        dirList.innerHTML = `<p class="muted cr-empty-inline">${UI.esc(UI.t('没有匹配的聊天'))}</p>`;
      } else {
        dirList.innerHTML = slice.map((item) => {
          const active = Store.sameId(item.id, current.id);
          const bmTotal = item.bookmarks?.length || 0;
          const sub = item.characterName && item.characterName !== item.name ? item.characterName : '';
          return `<button type="button" class="pick cr-pick${active ? ' on' : ''}" data-id="${UI.esc(item.id)}"${Number.isSafeInteger(item.id) ? ' data-numeric-id' : ''}>
            <span class="cr-pick-title" data-no-translate>${UI.esc(displayName(item))}</span>
            <span class="cr-pick-sub">
              ${sub ? `<span class="cr-pick-char" data-no-translate>${UI.esc(sub)}</span>` : ''}
              <span class="cr-pick-stats"><small>${item.messages.length} 条</small>${bmTotal ? `<span class="cr-pick-bm" data-no-translate>★ ${bmTotal}</span>` : ''}</span>
            </span>
          </button>`;
        }).join('');
        dirList.querySelectorAll('.pick').forEach((button) => {
          button.onclick = () => {
            const id = button.hasAttribute('data-numeric-id') ? Number(button.dataset.id) : button.dataset.id;
            UI.state.sel.chat = id;
            UI.renderStage();
          };
        });
        if (root.TAI18n) root.TAI18n.localize(dirList);
      }
      if (totalDirPages > 1) {
        dirPager.hidden = false;
        dirPager.innerHTML = `<button type="button" class="btn btn-small" data-dir-nav="prev" aria-label="${UI.esc(UI.t('目录上一页'))}" ${rs.dirPage <= 1 ? 'disabled' : ''}>‹</button>
          <span class="cr-dir-page-label" data-no-translate>${UI.esc(UI.t('chat.dirPage', { page: rs.dirPage, pages: totalDirPages }))}</span>
          <button type="button" class="btn btn-small" data-dir-nav="next" aria-label="${UI.esc(UI.t('目录下一页'))}" ${rs.dirPage >= totalDirPages ? 'disabled' : ''}>›</button>`;
        dirPager.querySelector('[data-dir-nav="prev"]').onclick = () => { rs.dirPage -= 1; renderDirectory(false); };
        dirPager.querySelector('[data-dir-nav="next"]').onclick = () => { rs.dirPage += 1; renderDirectory(false); };
      } else {
        dirPager.hidden = true;
        dirPager.innerHTML = '';
      }
    };

    let globalHits = [];
    let hitIndex = null;
    let flashTimer = null;

    const flashArticle = (floor) => {
      const target = log.querySelector(`article[data-index="${floor}"]`);
      if (!target) return;
      target.scrollIntoView({ block: 'center' });
      target.classList.remove('cr-flash');
      void target.offsetWidth;
      target.classList.add('cr-flash');
      clearTimeout(flashTimer);
      flashTimer = setTimeout(() => target.classList.remove('cr-flash'), 1400);
    };

    const goToPage = (nextPage, { scrollTop = false, keepHit = false } = {}) => {
      setPage(nextPage);
      renderLog({ keepHit });
      if (scrollTop) {
        const reduced = document.documentElement.dataset.motion === 'off' || matchMedia('(prefers-reduced-motion: reduce)').matches;
        paper.scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' });
      }
    };

    const jumpToFloor = (floor) => {
      const index = Number(floor);
      if (!Number.isSafeInteger(index) || index < 0 || index >= current.messages.length) return false;
      const targetPage = Math.floor(index / rs.pageSize) + 1;
      if (getPage().page !== targetPage) {
        setPage(targetPage);
        renderLog({ keepHit: true });
      }
      flashArticle(index);
      return true;
    };

    const renderBookmarks = () => {
      bmCount.textContent = UI.t('chat.bookmarkCount', { count: current.bookmarks.length });
      if (!current.bookmarks.length) {
        bmList.innerHTML = '<p class="muted cr-empty-inline">还没有书签</p>';
        if (root.TAI18n) root.TAI18n.localize(bmList);
        return;
      }
      bmList.innerHTML = current.bookmarks.map((mark) => `<div class="cr-bm-row">
        <button type="button" class="btn btn-small bookmark cr-bm-btn" data-no-translate data-jump="${mark.index}">
          <span class="cr-bm-floor">#${mark.index + 1}</span>
          <span class="cr-bm-text">${UI.esc(mark.excerpt || '')}</span>
        </button>
        <button type="button" class="cr-bm-del" data-del-bookmark="${UI.esc(mark.id)}" aria-label="${UI.esc(UI.t('删除书签'))}" title="${UI.esc(UI.t('删除书签'))}">×</button>
      </div>`).join('');
      bmList.querySelectorAll('[data-jump]').forEach((button) => {
        button.onclick = () => jumpToFloor(Number(button.dataset.jump));
      });
      bmList.querySelectorAll('[data-del-bookmark]').forEach((button) => {
        button.onclick = (event) => {
          event.stopPropagation();
          const idx = current.bookmarks.findIndex((item) => Store.sameId(item.id, button.dataset.delBookmark));
          if (idx < 0) return;
          current.bookmarks.splice(idx, 1);
          UI.markDirty('chats', current.id, 'metadata');
          renderBookmarks();
          renderDirectory(false);
        };
      });
    };

    const renderPagers = (info) => {
      const disabledFirst = info.page <= 1;
      const disabledLast = info.page >= info.pages;
      if (info.total > 0) {
        statusPill.textContent = UI.t('chat.pageStatus', {
          page: info.page,
          pages: info.pages,
          from: info.start + 1,
          to: info.end,
          total: info.total,
        });
      } else {
        statusPill.textContent = UI.t('这场聊天还没有消息');
      }

      topPager.innerHTML = `<button type="button" class="btn btn-small" data-cr-nav="first" ${disabledFirst ? 'disabled' : ''}>首页</button>
        <button type="button" class="btn btn-small" data-cr-nav="prev" ${disabledFirst ? 'disabled' : ''}>上一页</button>
        <span class="cr-page-badge" data-no-translate>${info.page} / ${info.pages}</span>
        <button type="button" class="btn btn-small" data-cr-nav="next" ${disabledLast ? 'disabled' : ''}>下一页</button>
        <button type="button" class="btn btn-small cr-last-btn" data-cr-nav="last" ${disabledLast ? 'disabled' : ''}>末页</button>`;

      bottomPager.innerHTML = `<span class="cr-pager-summary muted" data-no-translate>${UI.esc(statusPill.textContent)}</span>
        <div class="cr-pager-controls">
          <button type="button" class="btn btn-small" data-cr-nav="first" ${disabledFirst ? 'disabled' : ''}>首页</button>
          <button type="button" class="btn btn-small" data-cr-nav="prev" ${disabledFirst ? 'disabled' : ''}>上一页</button>
          <div class="cr-pager-nums">${info.items.map((item) => item === '…'
            ? '<span class="cr-ellipsis" aria-hidden="true">…</span>'
            : `<button type="button" class="btn btn-small cr-page-num${item === info.page ? ' on' : ''}" data-cr-page="${item}" data-no-translate${item === info.page ? ' aria-current="page"' : ''}>${item}</button>`).join('')}</div>
          <button type="button" class="btn btn-small" data-cr-nav="next" ${disabledLast ? 'disabled' : ''}>下一页</button>
          <button type="button" class="btn btn-small cr-last-btn" data-cr-nav="last" ${disabledLast ? 'disabled' : ''}>末页</button>
        </div>`;

      const bindNav = (container, scrollTop) => {
        container.querySelectorAll('[data-cr-nav]').forEach((btn) => {
          btn.onclick = () => {
            const action = btn.dataset.crNav;
            if (action === 'first') goToPage(1, { scrollTop });
            else if (action === 'prev') goToPage(info.page - 1, { scrollTop });
            else if (action === 'next') goToPage(info.page + 1, { scrollTop });
            else if (action === 'last') goToPage(info.pages, { scrollTop });
          };
        });
        container.querySelectorAll('[data-cr-page]').forEach((btn) => {
          btn.onclick = () => goToPage(Number(btn.dataset.crPage), { scrollTop });
        });
        if (root.TAI18n) root.TAI18n.localize(container);
      };
      bindNav(topPager, false);
      bindNav(bottomPager, true);
    };

    const paintActiveMark = () => {
      log.querySelectorAll('mark.is-active-hit').forEach((el) => el.classList.remove('is-active-hit'));
      if (hitIndex === null || !globalHits[hitIndex]) {
        hitPosEl.hidden = true;
        hitPosEl.textContent = '';
        return null;
      }
      const target = globalHits[hitIndex];
      hitPosEl.hidden = false;
      hitPosEl.textContent = UI.t('chat.hitPos', { current: hitIndex + 1, total: globalHits.length });
      const article = log.querySelector(`article[data-index="${target.msgIndex}"]`);
      const mark = article?.querySelectorAll('mark')[target.hitInMsg] || null;
      if (mark) mark.classList.add('is-active-hit');
      return mark;
    };

    function renderLog(options = {}) {
      const { keepHit = false, autoJumpToHit = false } = options;
      const needle = (UI.state.passageQuery || '').trim();
      clearPassageBtn.hidden = !UI.state.passageQuery;
      globalHits = findGlobalHits(current.messages, needle);
      if (!keepHit) hitIndex = null;

      let info = getPage();
      if (autoJumpToHit && needle && globalHits.length) {
        const hasHitOnPage = globalHits.some((h) => h.msgIndex >= info.start && h.msgIndex < info.end);
        if (!hasHitOnPage) info = setPage(Math.floor(globalHits[0].msgIndex / info.size) + 1);
      }

      const pattern = needle ? new RegExp(escapeRegex(needle), 'gi') : null;
      if (!current.messages.length) {
        log.innerHTML = `<p class="muted cr-empty-inline">${UI.esc(UI.t('这场聊天还没有消息'))}</p>`;
      } else {
        const slice = [];
        for (let index = info.start; index < info.end; index += 1) {
          const message = current.messages[index];
          const text = String(message.mes ?? '');
          let html = '';
          let start = 0;
          if (pattern) {
            pattern.lastIndex = 0;
            for (const hit of text.matchAll(pattern)) {
              html += UI.esc(text.slice(start, hit.index)) + `<mark>${UI.esc(hit[0])}</mark>`;
              start = hit.index + hit[0].length;
            }
          }
          html += UI.esc(text.slice(start));
          const roleClass = message.is_user ? 'user' : message.is_system ? 'system' : 'char';
          slice.push(`<article class="msg ${roleClass}" data-index="${index}">
            <header>
              <span class="cr-msg-id">
                <span class="cr-avatar" aria-hidden="true" data-no-translate>${UI.esc(speakerGlyph(message.name))}</span>
                <span class="who" data-no-translate>${UI.esc(message.name)}</span>
                <span class="cr-floor" data-no-translate>#${index + 1}</span>
                ${message.send_date ? `<span class="cr-time" data-no-translate>${UI.esc(message.send_date)}</span>` : ''}
              </span>
            </header>
            <div class="body">${html}</div>
          </article>`);
        }
        log.innerHTML = slice.join('');
        root.TAJournal.markChat(log, current);
      }

      hitCountEl.textContent = needle ? `${globalHits.length} 处` : `${current.messages.length} 条消息`;
      if (root.TAI18n) root.TAI18n.localize(hitCountEl);
      paintActiveMark();
      renderPagers(info);
    }

    renderDirectory(true);
    renderBookmarks();
    renderLog();

    dirFilterInput.addEventListener('input', (event) => {
      rs.dirFilter = event.target.value;
      rs.dirPage = 1;
      renderDirectory(false);
    });

    const passageInput = body.querySelector('#passage');
    passageInput.addEventListener('input', (event) => {
      UI.state.passageQuery = event.target.value;
      renderLog({ autoJumpToHit: true });
    });

    clearPassageBtn.onclick = () => {
      UI.state.passageQuery = '';
      passageInput.value = '';
      renderLog();
      passageInput.focus();
    };

    const jumpHit = (delta) => {
      if (!globalHits.length) return;
      const prior = hitIndex ?? (delta > 0 ? -1 : 0);
      hitIndex = (prior + delta + globalHits.length) % globalHits.length;
      const target = globalHits[hitIndex];
      const targetPage = Math.floor(target.msgIndex / rs.pageSize) + 1;
      if (getPage().page !== targetPage) {
        setPage(targetPage);
        renderLog({ keepHit: true });
      }
      const mark = paintActiveMark();
      if (mark) mark.scrollIntoView({ block: 'center' });
    };
    body.querySelector('#next-hit').onclick = () => jumpHit(1);
    body.querySelector('#prev-hit').onclick = () => jumpHit(-1);

    body.querySelector('#chat-page-size').onchange = (event) => {
      const prev = getPage();
      const firstFloor = prev.start;
      rs.pageSize = normalizePageSize(event.target.value);
      setPage(Math.floor(firstFloor / rs.pageSize) + 1);
      renderLog({ keepHit: true });
    };

    const jumpForm = body.querySelector('#chat-jump-form');
    const jumpInput = body.querySelector('#chat-jump-floor');
    jumpForm.onsubmit = (event) => {
      event.preventDefault();
      const n = Number(jumpInput.value);
      if (!Number.isSafeInteger(n) || n < 1 || n > current.messages.length) {
        UI.toast(UI.t('请输入有效楼层号'), { kind: 'warning' });
        jumpInput.focus();
        return;
      }
      jumpToFloor(n - 1);
    };

    const selectionInLog = () => {
      const selection = window.getSelection();
      if (!selection?.rangeCount || selection.isCollapsed) return null;
      const range = selection.getRangeAt(0);
      if (!log.contains(range.commonAncestorContainer)) return null;
      const parts = [];
      let index = null;
      for (const messageBody of log.querySelectorAll('.msg > .body')) {
        if (!range.intersectsNode(messageBody)) continue;
        const part = document.createRange();
        part.selectNodeContents(messageBody);
        if (range.compareBoundaryPoints(Range.START_TO_START, part) > 0) part.setStart(range.startContainer, range.startOffset);
        if (range.compareBoundaryPoints(Range.END_TO_END, part) < 0) part.setEnd(range.endContainer, range.endOffset);
        const text = part.toString();
        if (index === null && text.trim()) index = Number(messageBody.closest('[data-index]').dataset.index);
        parts.push(text);
      }
      return index === null ? null : { text: parts.join('\n').trim(), index };
    };

    body.querySelector('#copy-sel').onclick = () => {
      const picked = selectionInLog();
      if (!picked || !picked.text) { UI.toast('请先在正文里涂选一段'); return; }
      UI.copyText(picked.text);
    };

    body.querySelector('#mark-sel').onclick = () => {
      const picked = selectionInLog();
      if (!picked || !picked.text) { UI.toast('请先在正文里涂选一段'); return; }
      current.bookmarks.push({ id: Store.uid('bm'), index: picked.index, excerpt: picked.text.slice(0, 80), note: '' });
      UI.markDirty('chats', current.id, 'metadata');
      renderBookmarks();
      renderDirectory(false);
    };
  }

  const api = { render, paginate, findGlobalHits, pageNumbers, PAGE_SIZES, DEFAULT_PAGE_SIZE, DIR_PAGE_SIZE };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TAChatReader = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
