/* The fourteen workshop modules, plus the desk overview. */
  // All view files share these bindings inside the generated closure.
  const UI = root.TAUI;
  const F = root.TAFormats;
  const Store = root.TAStore;
  const {hint,commitCurrentLibrary,readImage}=UI;
  const {mountGalleryPager}=root.TACollectionControls;

  async function parseJsonFile(file) {
    const text = await UI.readText(file);
    try {
      return JSON.parse(text);
    } catch (error) {
      throw new Error('这份 JSON 读不通');
    }
  }

  const deleteWork = (collection,item,body) => root.TAIntegrityPanel.remove(collection,item,body);
  const SEED_CARD_IDS = new Set(['ch_shen', 'ch_bai', 'ch_gu', 'ch_shi', 'ch_draft']);
  const SEED_STAMP = '2026-11-22T12:00:00.000Z';
  function hasUserAuthoredCharacter(characters) {
    if (!Array.isArray(characters) || !characters.length) return false;
    return characters.some(card => {
      const id = String(card?.id ?? '');
      if (!SEED_CARD_IDS.has(id)) return true;
      return typeof card?.updatedAt === 'string' && card.updatedAt !== SEED_STAMP;
    });
  }

  function home(stage) {
    if(UI.state.collectionWork)return root.TAWorkPage.render(stage,UI.state.collectionWork);
    const lib = UI.state.lib, icon = root.TAWorkspace.icon, esc = UI.esc, tr = UI.t;
    const prefs = UI.state.collectionView ||= { kind: 'all', query: '' };
    const cards = [...lib.characters].sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')));
    const books = lib.worldBooks;
    const showFirstStart = !hasUserAuthoredCharacter(lib.characters);
    const duplicates={character:root.TAWorkRelations.duplicateNames(cards),book:root.TAWorkRelations.duplicateNames(books)};
    const assetsById = new Map((lib.assets || []).map(asset=>[String(asset.id),asset]));
    // Interleave the two collections without changing their stored order.
    const collection = [];
    for (let i = 0; i < Math.max(cards.length, books.length); i++) {
      if (cards[i]) collection.push({ kind: 'character', item: cards[i] });
      if (books[i]) collection.push({ kind: 'book', item: books[i] });
    }
    const latest = cards.find(card => card.updatedAt);
    const resumeTarget = (() => {
      const candidates = [
        ...cards.map(item => ({ kind: 'character', item, ts: String(item.updatedAt || item.createdAt || '') })),
        ...books.map(item => ({ kind: 'book', item, ts: String(item.updatedAt || item.createdAt || '') })),
        ...(lib.chatPresets || []).map(item=>({kind:'preset',item,ts:String(item.meta?.updatedAt || item.meta?.createdAt || '')})),
      ];
      if (!candidates.length) return null;
      candidates.sort((a, b) => b.ts.localeCompare(a.ts));
      return candidates[0];
    })();
    const resumeMarkup = (() => {
      if (!resumeTarget) return '';
      const { kind, item } = resumeTarget;
      const isChar=kind==='character',isPreset=kind==='preset';
      const rName=esc(isPreset?item.name:root.TAIntegrityPanel.displayName(item));
      const noScope=isPreset && !item.prompt_order.length;
      const imgId = isChar ? item.avatarAssetId : item.coverAssetId;
      const thumb = imgId != null && imgId !== '' && assetsById.get(String(imgId));
      const sub = isPreset ? tr('chatPreset.shelfMeta',root.TAChatPresetPanel.helpers.docStats(item)) : isChar
        ? (item.tags?.length ? item.tags.slice(0, 3).join(' · ') : (item.description || '').trim().slice(0, 64))
        : `${(item.entries || []).length} ${tr('条设定')}`;
      return `<aside class="qv-resume-banner" aria-label="${esc(tr('继续上次创作'))}">
        <div class="qv-resume-inner">
          <span class="qv-resume-thumb" aria-hidden="true">${thumb ? `<img src="${esc(UI.imageUrl(thumb))}" alt="">` : '<img src="img/emblem-small.svg" alt="" class="qv-resume-emblem">'}</span>
          <div class="qv-resume-meta">
            <span class="qv-resume-kicker"><i class="qv-pulse-dot" aria-hidden="true"></i>${tr('继续上次创作')} · ${tr(isPreset?'对话预设':isChar ? '角色卡' : '世界书')}</span>
            <strong data-no-translate>${rName}</strong>
            ${sub ? `<small ${isChar || isPreset ? 'data-no-translate' : ''}>${esc(sub)}</small>` : ''}
          </div>
          <div class="qv-resume-actions">
            <button type="button" class="btn btn-primary btn-small" data-resume-edit="${esc(item.id)}" data-resume-kind="${kind}">${icon('arrow')}<span>${tr('继续编辑')}</span></button>
            <button type="button" class="btn btn-small" ${noScope?'disabled title="'+esc(tr('请先添加作用域。'))+'"':''} data-resume-studio="${esc(item.id)}" data-resume-kind="${kind}">${icon('studio')}<span>${tr(noScope?'请先添加作用域。':'去沙盒试聊')}</span></button>
            ${showFirstStart ? '' : '<span class="qv-first-resume-slot" data-first-resume-slot></span>'}
          </div>
        </div>
      </aside>`;
    })();
    const firstStartMarkup = showFirstStart ? `<nav class="qv-first-start" data-first-start aria-label="${esc(tr('我的第一张角色卡'))}">
        <div><strong>${esc(tr('我的第一张角色卡'))}</strong><small>${esc(tr('从一句话开始，或试试「渡口与药铺」。'))}</small></div>
        <a class="btn" href="studio.html?tool=first-card-sample">${esc(tr('试用样例'))}</a>
        <a class="btn btn-primary" href="studio.html?tool=first-card-idea">${esc(tr('用我的想法开始'))} ${icon('arrow')}</a>
      </nav>` : '';
    const guideLinks = [
      ['studio.html?tool=create-kit','新建一套完整角色卡'],['regex.html?tool=status-builder','搭建花式状态栏'],
      ['characters.html?tool=lore-extractor','长文本一键拆卡'],['characters.html?tool=publish-kit','打包发卡与宣传图'],
      ...(showFirstStart ? [] : [['studio.html?tool=first-card-idea','首卡向导'],['studio.html?tool=first-card-sample','首卡样例']]),
    ];
    const guideMarkup = `<details class="starter-guide" data-starter-guide ${root.TAI18n.prefs.hideStarterGuide?'':'open'}>
        <summary>${esc(tr('创作工具'))}</summary>
        <nav aria-label="${esc(tr('新手上手指南'))}">${guideLinks.map(([url,label])=>`<a href="${url}">${esc(tr(label))} ${icon('arrow')}</a>`).join('')}
          <button type="button" data-collection-image aria-haspopup="dialog">${esc(tr('AI 绘卷与批量表情'))} ${icon('arrow')}</button>
        </nav>
      </details>`;
    const workbandMarkup = resumeMarkup ? `<div class="qv-home-workband">${resumeMarkup}${guideMarkup}</div>` : guideMarkup;
    const tint = id => [...String(id || '')].reduce((sum, char) => sum + char.codePointAt(0), 0) % 4;
    stage.innerHTML = `<section class="collection-home" aria-labelledby="collection-heading">
      <header class="collection-heading">
        <div class="collection-heading-copy">
          <span class="collection-imprint" aria-hidden="true">
            <picture><source media="(prefers-reduced-motion: reduce)" srcset="img/quilvori.png?v=1.0.0"><img class="imprint-logo" src="img/emblem.svg?v=1.0.0" alt="" width="76" height="76"></picture>
            <img class="imprint-wordmark" src="img/wordmark.svg" alt="" width="108" height="55">
          </span>
          <div class="collection-heading-text">
            <div class="collection-title-row"><span class="collection-title-vine" aria-hidden="true"></span><h2 id="collection-heading">${UI.pageTitleMarkup()}</h2><span class="collection-title-vine" aria-hidden="true"></span></div>
            <p>${tr('把喜欢的人物与世界，安放在这里。')} <span class="qv-version" data-app-version data-no-translate>v${esc(root.QUILVORI_VERSION)}</span></p>
          </div>
        </div>
        <div class="collection-create"><button type="button" class="btn" data-collection-create="character">${icon('plus')}<span>${tr('写角色卡')}</span></button><button type="button" class="btn" data-collection-create="book">${icon('plus')}<span>${tr('写世界书')}</span></button></div>
      </header>
      ${firstStartMarkup}
      ${workbandMarkup}
      <div class="collection-toolbar"><div class="collection-filters" role="group" aria-label="${esc(tr('收藏目录'))}">${[['all','全部藏品',collection.length],['character','角色卡',cards.length],['book','世界书',books.length]].map(([kind,label,count]) => `<button type="button" data-collection-kind="${kind}" aria-pressed="${prefs.kind === kind}"><span>${tr(label)}</span><small>${count}</small></button>`).join('')}</div><label class="collection-search">${icon('search')}<input type="search" data-collection-search aria-label="${esc(tr('搜索藏品、作者、标签'))}" placeholder="${esc(tr('搜索藏品、作者、标签'))}" value="${esc(prefs.query)}" autocomplete="off"></label></div>
      <div class="collection-divider" aria-hidden="true"><span class="collection-divider-wing"></span><span class="collection-divider-jewel"></span><span class="collection-divider-wing is-right"></span></div>
      <nav data-shelf-pages hidden></nav><div class="collection-gallery" data-collection-gallery></div>
      <div class="collection-colophon" aria-hidden="true"><span class="collection-divider-wing"></span><span class="collection-colophon-seal"><span class="collection-seal"></span><small>EX LIBRIS · QUILVORI</small></span><span class="collection-divider-wing is-right"></span></div>
      <footer class="collection-foot"><span data-collection-count role="status" aria-live="polite"></span><span class="collection-foot-mark" aria-hidden="true">QUILVORI <i>✦</i> EX LIBRIS</span></footer>
    </section>`;
    const host = stage.querySelector('.collection-home'), grid = host.querySelector('[data-collection-gallery]');
    root.TAFirstCardPanel?.resumeLink(host.querySelector('[data-first-start]') || host.querySelector('[data-first-resume-slot]'));
    const guide=host.querySelector('[data-starter-guide]');
    const images=guide.querySelector('[data-collection-image]');
    images.onclick=()=>root.TAImageStudioPanel.open({mode:'asset',opener:images});
    guide.ontoggle=()=>{if(guide.isConnected && root.TAI18n.prefs.hideStarterGuide===guide.open)root.TAI18n.save({hideStarterGuide:!guide.open});};
    const syncButton=document.createElement('button');syncButton.type='button';syncButton.className='btn';
    syncButton.textContent=tr('overview.title');
    host.querySelector('.collection-create').append(root.TASyncOverviewPanel.mountButton(syncButton));
    const moveFilter = root.TACollectionControls.mountFilters(host.querySelector('.collection-filters'));
    const showPage = mountGalleryPager(host.querySelector('[data-shelf-pages]'),prefs,items => {
      grid.innerHTML = items.map(({kind,item}, index) => {
        const character = kind === 'character', name = root.TAIntegrityPanel.displayName(item);
        const imageId=character ? item.avatarAssetId : item.coverAssetId;
        const avatar=imageId!=null && imageId!=='' && assetsById.get(String(imageId));
        const recent = character && Store.sameId(latest?.id,item.id);
        const author = root.TAResourceSource.clean(item.source)?.author.name ||
          (typeof item.creator === 'string' ? item.creator.trim() : '');
        const title = esc(name), id = esc(item.id);
        const identity=root.TAWorkPage.localId(item,duplicates[kind]);
        const pinned = item.shelfPinned === true, pinAction = esc(tr(pinned ? '取消书架置顶' : '在书架置顶'));
        const stagger = Math.min(index, 11);
        return `<article class="collection-item collection-${kind} collection-tone-${tint(item.id)} qv-stagger-item" style="--qv-i:${stagger};--qv-sheen-delay:${((index % 7) * 0.85).toFixed(2)}s">
          <div class="collection-display"><button type="button" class="collection-open" data-collection-open="${id}" data-collection-type="${kind}" aria-label="${esc(tr('workPage.open'))} · ${esc(root.TAWorkPage.itemLabel(item,duplicates[kind]))}">
            <span class="collection-cover ${avatar ? 'collection-has-portrait' : ''}">
              ${avatar ? `<img class="collection-portrait" src="${esc(UI.imageUrl(avatar))}" alt="" loading="lazy" decoding="async"><span class="collection-portrait-shade"></span><span class="collection-portrait-caption" data-no-translate>${title}</span>` : `<span class="collection-book-frame" aria-hidden="true"></span><span class="collection-cover-top">${tr(character ? '角色卡' : '世界书')}</span><span class="collection-cover-emblem" aria-hidden="true"><img src="img/emblem-small.svg" alt=""></span><span class="collection-cover-title" data-no-translate>${title}</span><span class="collection-cover-flourish" aria-hidden="true">✦</span><span class="collection-cover-bottom" aria-hidden="true">QUILVORI</span>`}
              <span class="collection-spine" aria-hidden="true"></span><span class="collection-cover-ornament" aria-hidden="true"></span>
              ${recent ? `<span class="collection-bookmark" aria-label="${esc(tr('最近编辑'))}">${icon('clock')}</span>` : ''}
            </span><span class="collection-open-hint">${tr('workPage.open')}${icon('arrow')}</span>
          </button><button type="button" class="collection-peek" data-collection-peek="${id}" data-collection-type="${kind}" aria-label="${esc(tr('原文预览'))} · ${title}">${icon('eye')}</button></div>
          <div class="collection-caption"><button type="button" class="collection-pin" data-collection-pin="${id}" data-collection-type="${kind}" aria-pressed="${pinned}" aria-label="${pinAction} · ${title}" title="${pinAction}">${icon('pin')}</button><span class="collection-category">${tr(character ? '角色卡' : '世界书')}${recent ? `<span class="collection-recent">${tr('最近编辑')}</span>` : ''}</span><h3 data-no-translate>${title}</h3>${identity ? `<small class="work-page-id" data-no-translate>${esc(identity)}</small>` : ''}<p>${author ? `<span data-no-translate>${esc(author)}</span>` : character ? tr('未署名') : `${(item.entries || []).length} ${tr('条设定')}`}</p>${character && item.tags?.length ? `<div class="collection-tags" data-no-translate>${item.tags.slice(0,2).map(tag => `<span>${esc(tag)}</span>`).join('')}</div>` : ''}</div>
        </article>`;
      }).join('') || `<div class="collection-empty"><img src="img/emblem-small.svg" alt=""><h3>${tr(collection.length ? '没有找到这件藏品' : '收藏从这里开始')}</h3><p>${tr(collection.length ? '换个关键词，或看看其他分类。' : '导入角色卡或世界书，也可以写下你的第一份作品。')}</p><div class="row">${collection.length ? `<button type="button" class="btn" data-collection-reset>${tr('清除筛选')}</button>` : `<button type="button" class="btn" data-collection-import="card">${tr('导入角色卡')}</button><button type="button" class="btn" data-collection-import="book">${tr('导入世界书')}</button>`}</div></div>`;
      grid.querySelectorAll('.collection-caption').forEach((caption,index)=>{
        const {kind,item}=items[index];
        root.TACreationSessionsPanel.workLink(caption,kind==='character'?'character':'world',item.id);
      });
    });
    const paint = (reset = false,reveal) => {
      const term = prefs.query.trim().toLocaleLowerCase();
      const matches = collection.filter(row => {
        if (prefs.kind !== 'all' && prefs.kind !== row.kind) return false;
        if (!term) return true;
        const item = row.item;
        if (row.search === undefined) {
          const source = root.TAResourceSource.clean(item.source);
          row.search = [item.name,item.creator,source?.author.name,source?.postUrl,item.description,...(item.tags || [])]
            .filter(Boolean).join(' ').toLocaleLowerCase();
        }
        return row.search.includes(term);
      });
      host.querySelectorAll('[data-collection-kind]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.collectionKind === prefs.kind)));
      moveFilter();
      host.querySelector('[data-collection-count]').textContent = `${matches.length} ${tr('件藏品')}`;
      // A stable partition leaves the ordinary shelf order intact when a pin is removed.
      showPage([...matches.filter(row=>row.item.shelfPinned===true), ...matches.filter(row=>row.item.shelfPinned!==true)],reset,reveal);
    };
    host.querySelector('[data-collection-search]').oninput = event => { prefs.query = event.target.value; paint(true); };
    host.onclick = event => {
      const button = event.target.closest('button'); if (!button || !host.contains(button)) return;
      if (button.hasAttribute('data-collection-pin')) {
        const kind = button.dataset.collectionType;
        const group = kind === 'character' ? 'characters' : 'worldBooks';
        const item = Store.byId(lib[group],button.dataset.collectionPin);
        if (!item) return;
        if (item.shelfPinned === true) delete item.shelfPinned;
        else item.shelfPinned = true;
        UI.markDirty(group,item.id);
        paint(false,collection.find(row=>row.item===item));
        grid.querySelector(`[data-collection-pin="${CSS.escape(String(item.id))}"][data-collection-type="${kind}"]`)?.focus();
        return;
      }
      if (button.hasAttribute('data-collection-kind')) { prefs.kind = button.dataset.collectionKind; paint(true); }
      if (button.hasAttribute('data-collection-reset')) { prefs.kind = 'all'; prefs.query = ''; host.querySelector('[data-collection-search]').value = ''; paint(true); }
      if (button.hasAttribute('data-collection-open')) {
        prefs.focused={kind:button.dataset.collectionType,id:button.dataset.collectionOpen};
        UI.openAddress(root.TAWorkPage.href(prefs.focused.kind,prefs.focused.id));
      }
      if (button.hasAttribute('data-collection-peek')) root.TAWorkspace.showPeek({ kind: button.dataset.collectionType, id: button.dataset.collectionPeek }, button, true);
      if (button.hasAttribute('data-collection-import')) document.querySelector(`[data-shell="import-${button.dataset.collectionImport}"]`)?.click();
      if (button.hasAttribute('data-resume-edit')) {
        const kind = button.dataset.resumeKind;
        if(kind==='preset')return root.TAChatPresetPanel.openPreset(button.dataset.resumeEdit);
        const item = Store.byId(kind === 'character' ? lib.characters : lib.worldBooks, button.dataset.resumeEdit);
        if (item) root.TAWorkspace.openEntity({ kind, id: item.id });
        return;
      }
      if (button.hasAttribute('data-resume-studio')) {
        const kind = button.dataset.resumeKind;
        if(kind==='preset'){
          const preset=Store.byId(lib.chatPresets,button.dataset.resumeStudio);
          if(!preset?.prompt_order.length)return;
          const links=preset.meta.linkedWorks;
          const linked=(rows,ids)=>ids?.map(id=>Store.byId(rows,id)).find(Boolean)?.id;
          return root.NIJANStudio.openPlaytest({presetKind:'native',presetId:preset.id,
            scopeId:preset.meta.activeScopeId ?? preset.prompt_order[0].character_id,
            cardId:linked(lib.characters,links?.characterIds),bookId:linked(lib.worldBooks,links?.worldBookIds),
            personaId:linked(lib.personas,links?.personaIds)});
        }
        const item = Store.byId(kind === 'character' ? lib.characters : lib.worldBooks, button.dataset.resumeStudio);
        if (item) root.NIJANStudio.openPlaytest({kind,id:item.id});
        return;
      }
      if (button.hasAttribute('data-collection-create')) {
        const character = button.dataset.collectionCreate === 'character';
        const item = character ? root.TACharacterEditor.create() : { id: Store.uid('book'), name: tr('新世界书'), description: '', entries: [] };
        (character ? lib.characters : lib.worldBooks).unshift(item); UI.markDirty();
        root.TAWorkspace.openEntity({ kind: character ? 'character' : 'book', id: item.id });
      }
    };
    paint();
  }


  function mountTavernSync(stage, type, current, rows) {
    const bar = stage.querySelector('.toolbar');
    const anchor = bar.querySelector('.btn-danger, .note, .authoring-export-help');
    const pack = document.createElement('button');
    pack.type = 'button';
    pack.className = 'btn';
    pack.dataset.stPack = type;
    pack.textContent = UI.t('下载酒馆单文件包');
    pack.disabled = !current;
    pack.onclick = async () => {
      if (pack.disabled) return;
      pack.disabled=true;
      const transaction=root.TASystemMessagePanel?.beginExport(null);
      try {
        const assets = type==='preset' ? {presets:[current]} : type==='regex'
          ? {regex:F.regexToExport([current])} : {quickReplySets:[F.qrToExport(current)]};
        await root.TAStPack.download(type==='regex' ? current.scriptName : current.name,assets,{transaction});
      } catch (error) {
        UI.toast(root.TAStPack.message(error),{kind:error.code==='download-cancelled'?'warning':'error',transaction});
      } finally { pack.disabled=false; }
    };
    bar.insertBefore(pack,anchor);
    if (!root.nijanDesktop?.stSyncInspect) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn';
    button.id = 'st-sync-' + type;
    button.textContent = UI.t('同步到本机酒馆');
    button.disabled = !current;
    button.onclick = () => root.TAStSyncPanel.open(type === 'preset'
      ? {presets:[current], mode:'standalone'}
      : {choices:{type,rows,currentId:current.id}});
    bar.insertBefore(button,anchor);
  }

  function mountPageAssist(stage, kind) {
    if (!stage || stage.querySelector('.ai-assist')) return;
    const box = document.createElement('section');
    box.className = 'paper stack ai-assist';
    const guide=root.TACreationAssist.guide(kind);
    box.innerHTML = `<h3>${UI.esc(UI.t(guide?.title || root.NIJANAI.MODULES[kind] || 'AI 辅助'))}</h3><label class="field"><span class="field-label">写下要求</span><textarea rows="3" data-assist></textarea></label><button type="button" class="btn" data-assist-go>${UI.esc(UI.t(guide?.generate || '生成并预览'))}</button><p class="model-progress" role="status"></p>`;
    const toolbar=guide && stage.querySelector('.toolbar');
    if(toolbar)toolbar.after(box);else stage.append(box);
    root.TATaskActivity.bindAssist(box,kind);
  }
