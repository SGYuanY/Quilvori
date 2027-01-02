  // Route captions, sidebar, search and navigation within the current document.

  function routeMeta() {
    return ROUTES.find((route) => route.id === state.route) || ROUTES[0];
  }

  function localizedCaption(key, englishTitle, plain = false) {
    const i18n = root.TAI18n;
    const locale = i18n?.prefs.lang || 'zh';
    const name = locale === 'en' && englishTitle ? englishTitle : (i18n?.t(key) || key);
    const subtitle = !plain && locale === 'zh' ? (englishTitle || i18n?.t(key, undefined, 'en')) : '';
    return { name, lang: locale === 'zh' ? 'zh-CN' : locale, subtitle: subtitle === name ? '' : subtitle };
  }

  function captionLines(caption, navigation = false) {
    const primary = `<span${navigation ? ' data-label' : ''} lang="${caption.lang}">${esc(caption.name)}</span>`;
    return caption.subtitle ? primary + `<small lang="en">${esc(caption.subtitle)}</small>` : primary;
  }

  function pageTitleMarkup(meta = routeMeta()) {
    return `<span class="qc-title-pair" data-no-translate>${captionLines(localizedCaption(meta.title,meta.englishTitle))}</span>`;
  }

  let lastRail;
  function paintRail() {
    const host = document.getElementById('rail-cast');
    if (!host || !state.lib) return;
    const cards = state.lib.characters || [], size = 18;
    const selectedPage = Math.max(0,Math.floor(cards.findIndex(row=>row.id===state.sel.character)/size));
    if (state.railSelected !== state.sel.character) state.railPage = selectedPage;
    state.railSelected = state.sel.character;
    const pages = Math.max(1,Math.ceil(cards.length/size)), page = Math.min(pages-1,state.railPage || 0);
    const visible = cards.slice(page*size,(page+1)*size);
    const labels=visible.map(card=>[card.id,card.name,assetById(card.avatarAssetId)?.dataUrl]);
    const lang=root.TAI18n?.prefs.lang,selected=state.sel.character;
    if(lastRail && lastRail.host===host && lastRail.page===page && lastRail.pages===pages && lastRail.lang===lang &&
        lastRail.selected===selected && lastRail.rows.length===labels.length &&
        labels.every((row,i)=>row.every((value,j)=>value===lastRail.rows[i][j])))return;
    lastRail={host,page,pages,lang,selected,rows:labels};
    host.innerHTML = visible.map((character) => {
      const avatar = assetById(character.avatarAssetId);
      const face = avatar ? `<img alt="" loading="lazy" decoding="async" src="${esc(imageUrl(avatar))}">` : `<span>${esc((character.name || '名').slice(0, 1))}</span>`;
      const on = state.sel.character === character.id ? ' on' : '';
      return `<button type="button" class="rail-char${on}" data-char="${esc(character.id)}">${face}<b data-no-translate>${esc(character.name || '未命名')}</b></button>`;
    }).join('') + (pages>1 ? `<div class="row"><button class="btn btn-small" data-prev aria-label="${esc(root.TAI18n.t('上一页'))}" ${page?'':'disabled'}>‹</button><small>${page+1}/${pages}</small><button class="btn btn-small" data-next aria-label="${esc(root.TAI18n.t('下一页'))}" ${page+1<pages?'':'disabled'}>›</button></div>` : '');
    host.querySelector('[data-prev]')?.addEventListener('click',()=>{state.railPage=page-1;paintRail();});
    host.querySelector('[data-next]')?.addEventListener('click',()=>{state.railPage=page+1;paintRail();});
    host.querySelectorAll('[data-char]').forEach((button) => {
      button.onclick = () => root.TASearch.open({kind:'character',id:button.dataset.char,field:'name'});
    });
  }

  // The studio opens over the current work. It deliberately has no page URL.
  function mountImageStudio() {
    const themes=document.querySelector('.nav-list > [data-nav="themes"]');
    if (!themes || document.querySelector('[data-shell="image-studio"]')) return;
    const trigger=document.createElement('button');
    trigger.type='button'; trigger.className='nav-btn nav-image-studio';
    trigger.dataset.shell='image-studio'; trigger.dataset.shellCaption='✦ AI 绘卷工坊';
    trigger.dataset.noTranslate=''; trigger.setAttribute('aria-haspopup','dialog');
    trigger.innerHTML='<svg aria-hidden="true" class="ws-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">'+
      '<path d="M8.5 14.5c2.4-4.6 5.7-8.5 11.7-12a.9.9 0 0 1 1.2 1.2c-3.4 6-7.4 9.4-12 11.8M9.4 15.5c1 1.1.6 3.6-1 4.6-1.6 1-4.1 1.3-6 1 1.6-1.6.9-4.1 2.2-5.6 1.3-1.5 3.4-1.5 4.8 0ZM13 9l2 2"/>'+
      '</svg><span class="nav-caption"></span>';
    trigger.onclick=()=>root.TAImageStudioPanel.open({mode:'asset',opener:trigger});
    themes.after(trigger);
  }

  let trashBadgeSeq = 0;
  async function paintTrashBadge(knownCount) {
    const badge = document.querySelector('.nav-foot [data-trash-badge]');
    if (!badge) return;
    const apply = (count) => {
      const n = Math.max(0, Number(count) || 0);
      badge.hidden = n === 0;
      badge.textContent = n > 0 ? String(n) : '';
    };
    if (typeof knownCount === 'number') { apply(knownCount); return; }
    const token = ++trashBadgeSeq;
    try {
      const rows = await TAStore.listTrash();
      if (token === trashBadgeSeq && badge.isConnected) apply(rows.length);
    } catch {
      if (token === trashBadgeSeq && badge.isConnected) apply(0);
    }
  }

  function paintSectionsLink(control){
    if(!control)return;
    const showSections=state.route==='sections' || Object.values(state.lib?.sections || {}).some(group=>
      group?.on===true || String(group?.custom ?? '').trim() || String(group?.text ?? '').trim());
    control.hidden = !showSections;
  }
  function paintChrome() {
    document.body.classList.toggle('collection-page', state.route === 'home');
    applyTheme();
    const meta = routeMeta();
    const tr = (text) => (root.TAI18n ? root.TAI18n.t(text) : text);
    document.getElementById('eyebrow').textContent = meta.eyebrow;
    const title = document.getElementById('title');
    title.innerHTML = pageTitleMarkup(meta);
    const blurb = document.getElementById('blurb');
    if (blurb) blurb.textContent = tr(meta.blurb || '');
    mountImageStudio();

    document.querySelectorAll('[data-nav], [data-shell-caption]').forEach((control) => {
      const route = ROUTES.find((item) => item.id === control.dataset.nav);
      if (route) control.classList.toggle('on', route.id === state.route);
      if(route?.id==='sections')paintSectionsLink(control);
      const caption = localizedCaption(route ? route.label : control.dataset.shellCaption, undefined, control.hasAttribute('data-caption-plain'));
      const host = control.querySelector('.nav-caption');
      if (host.lang === caption.lang) return;
      host.lang = caption.lang;
      host.innerHTML = captionLines(caption,true);
      control.title = caption.name;
      control.setAttribute('aria-label',caption.name);
    });
    const peopleCount = document.querySelector('[data-people-count]');
    if (peopleCount) peopleCount.textContent = state.lib.characters.length;
    const rail = document.getElementById('rail-cast');
    if (rail) rail.hidden = !!state.peopleCollapsed;
    if (!state.peopleCollapsed) paintRail();
    const importCard = document.querySelector('[data-shell="import-card"]');
    const importBook = document.querySelector('[data-shell="import-book"]');
    const trashButton = document.querySelector('.nav-foot [data-trash-open]');
    const trashLabel = document.querySelector('.nav-foot [data-trash-label]');
    const settingsButton = document.querySelector('[data-shell="settings"]');
    const demoButton = document.querySelector('[data-shell="demo"]');
    const clearButton = document.querySelector('[data-shell="clear"]');
    const footNote = document.querySelector('.nav-foot .note');
    const localPill = document.querySelector('.nav-foot .nav-local');
    const localLabel = document.querySelector('.nav-foot [data-local-label]');
    if (importCard) importCard.textContent = tr('导入角色卡');
    if (importBook) importBook.textContent = tr('导入世界书');
    if (trashLabel) trashLabel.textContent = tr('trash.title');
    if (trashButton) trashButton.title = tr('trash.title');
    if (settingsButton) settingsButton.textContent = tr('设置');
    root.TASystemMessagePanel?.paintBadge();
    if (demoButton) demoButton.textContent = tr('载入示例');
    if (clearButton) clearButton.textContent = tr('清空库');
    if (footNote) footNote.textContent = tr('示例会替换当前库。清空只删这台浏览器里的稿。');
    if (localLabel) localLabel.textContent = tr('存放在本机');
    if (localPill) localPill.title = tr('存放在本机');
    void paintTrashBadge();
    paintFolders();
    if (root.TAI18n) root.TAI18n.apply();
  }

  function renderStage() {
    boundWork = {library:state.lib};
    const stage = document.getElementById('stage');
    paintChrome();
    paintSave();
    const view = views[state.route] || views.home;
    stage.ondragover = null;
    stage.ondrop = null;
    try {
      closeSelect();
      if(root.TAWorldBlueprintPanel?.mountActive?.(stage,state.route)){
        root.TAEditorCopilotPanel?.sync();sweepPreviews();return;
      }
      stage.innerHTML = '';
      if (activeAddress?.route === state.route) {
        const wasMissing = state.missingAttachment;
        state.missingAttachment = !addressAvailable(activeAddress);
        if (wasMissing && !state.missingAttachment) selectAddress(activeAddress);
      }
      if(state.missingAttachment){
        stage.append(empty(root.TAI18n.t('workPage.missing'),'',root.TAI18n.t(routeMeta().label),()=>go(state.route)));
      }else view(stage);
      if(state.route==='home' && state.collectionWork){
        stage.refreshDraftShelf=()=>stage.querySelector('[data-work-page]')?.refreshDrafts?.();
      } else if (['home','characters','lore'].includes(state.route) && root.TAStudioDrafts) {
        stage.refreshDraftShelf=root.TAStudioDrafts.mount(stage,{characters:'character',lore:'world'}[state.route]);
      } else stage.refreshDraftShelf=null;
      if (root.TAWorkspace) root.TAWorkspace.enhance(stage);
      if (root.TAI18n) {
        root.TAI18n.localize(document.getElementById('app'));
        root.TAI18n.localize(document.getElementById('modal-root'));
      }
      root.TASearch?.focus(stage, state.route);
      root.TAEditorCopilotPanel?.sync();
      root.TAWorldBlueprintPanel?.syncStage?.(stage,state.route);
      sweepPreviews();
    } catch (error) {
      console.error(error);
      stage.innerHTML = `<div class="paper empty"><h3>这一页没有画出来</h3><p>${esc(error.message)}</p></div>`;
    }
  }

  function pageHref(id) {
    return id === 'home' ? 'index.html' : `${id}.html`;
  }

  let choosingPresetExit=false;
  async function confirmPresetExit(url,push){
    const panel=root.TAChatPresetPanel,identity=root.TALibraryDB?.identity?.(),t=root.TAUI.t;
    choosingPresetExit=true;
    try{
      const choice=await ask({title:t('chatPreset.unsaved'),body:t('草稿只在当前窗口保留。离开前要保存所有预设修改吗？'),actions:[
        {id:'save',label:t('保存并离开'),kind:'btn-primary'},
        {id:'keep',label:t('保留草稿并离开')},
        {id:'discard',label:t('放弃修改并离开'),kind:'btn-danger'},
        {id:'stay',label:t('留在当前页')},
      ]});
      if(state.route!=='prompts' || root.TALibraryDB?.identity?.()!==identity)return;
      if(choice==='save')await panel.saveUnsaved();
      else if(choice==='discard')panel.discardUnsaved();
      else if(choice!=='keep')return;
      if(state.route==='prompts' && root.TALibraryDB?.identity?.()===identity)navigateNow(url,push);
    }catch(error){toast(t(error.message || 'chatPreset.invalid'),{kind:'error'});}
    finally{choosingPresetExit=false;}
  }
  function openAddress(value, push = true) {
    if(choosingPresetExit)return false;
    if(state.route==='prompts' && root.TAChatPresetPanel?.unsaved?.()){
      const url=new URL(value,location.href),file=url.pathname.split('/').pop() || 'index.html';
      const target=ROUTES.find(row=>pageHref(row.id)===file);
      if(target && target.id!=='prompts' && new URL('.',url).href===new URL('.',location.href).href){
        void confirmPresetExit(url,push);
        return false;
      }
    }
    return navigateNow(value,push);
  }
  function navigateNow(value,push){
    const address=setAddress(value,push);
    if(!address)return false;
    visitAddress(address.route,address.url);
    return true;
  }
  function attachmentAt(route,url) {
    let id;
    try { id=decodeURIComponent(url.hash.slice(1)); } catch { return null; }
    return TAStore.byId(state.lib[route==='assets'?'assets':'quickReplySets'],id);
  }
  function addressAvailable({route,url}) {
    if(!url?.hash)return true;
    if(route==='assets' || route==='quick')return !!attachmentAt(route,url);
    return root.TASearch?.hasAddress?.(route,url)!==false;
  }
  function selectAddress({route,url}) {
    if (!url?.hash) return;
    if (route==='assets' || route==='quick') {
      const item=attachmentAt(route,url);
      if (item) { state.sel[route==='assets'?'asset':'qr']=item.id; if(route==='assets')state.assetKind='all'; }
    } else root.TASearch?.restoreAddress(route,url);
  }
  function visitAddress(route,url) {
    activeAddress={route,url};
    selectAddress(activeAddress);
    const work=root.TAWorkPage?.readAddress(route,url);
    const tool=url?.searchParams.get('tool');
    if(route==='studio' && tool==='create-kit')root.NIJANStudio.selectKit();
    if(route==='studio' && ['first-card-sample','first-card-idea','first-card-resume'].includes(tool)){
      root.TAFirstCardPanel?.queueEntry(tool,url.searchParams.get('session'));
      // The entry is a one-shot action. Reload the active session from now on.
      history.replaceState(history.state,'','#/studio');
      lastAddress=location.href;
    }
    const cardTool=route==='characters' && ['lore-extractor','publish-kit'].includes(tool);
    if(cardTool)state.cardView='edit';
    show(route,work);
    if(route==='prompts' && url?.searchParams.get('tab')==='authoring'){
      // The old fragment library link opens a dialog once, even across stage refreshes.
      history.replaceState(history.state,'','#/prompts');
      lastAddress=location.href;
    }
    if(cardTool)document.querySelector('#stage [data-act="'+tool+'"]')?.click();
    const part=url?.searchParams.get('part');
    if(part)root.TAWorkPage?.focusPart(document.getElementById('stage'),part);
  }
  function followLocation() {
    if (lastAddress === location.href && lastAddress) return;
    const raw = (location.hash || '').slice(1), modern = raw.startsWith('/');
    const fragment = modern ? raw.slice(1) : raw;
    const separator = fragment.indexOf('?');
    const route = separator < 0 ? fragment : fragment.slice(0,separator);
    const params = separator < 0 ? null : new URLSearchParams(fragment.slice(separator+1));
    const entry = document.body.dataset.page;
    const address = typeof location.href === 'string' ? new URL(location.href) : null;
    const isRoute = ROUTES.some(row => row.id === route);
    // Standalone pages historically put an entity ID in the hash. A leading
    // slash distinguishes navigation fragments from those saved links.
    if (isRoute && (modern || !entry)) {
      const target = address && new URL(pageHref(route),address);
      if(target){target.search = params?.get('fields') || ''; target.hash = params?.get('entity') || '';}
      lastAddress=location.href || ''; visitAddress(route,target); return;
    }
    lastAddress=location.href || '';
    visitAddress(entry || (isRoute ? route : 'home'),address);
  }
  function go(id) {
    const next = ROUTES.some(route=>route.id===id) ? id : 'home';
    return openAddress(pageHref(next));
  }

  function show(id,work=null) {
    saveShelfPosition();
    if (state.route === 'studio' && id !== 'studio') root.NIJANStudio?.flushPersist?.();
    if (state.route !== id) {
      root.NIJANOrganizePanel?.hideForNavigation();
      root.TABgTaskTray?.hideForNavigation();
    }
    state.route = ROUTES.some((route) => route.id === id) ? id : 'home';
    const tools = document.querySelector('.nav-tools');
    if (tools?.querySelector(`[data-nav="${state.route}"]`)) tools.open = true;
    state.missingAttachment=false;
    state.collectionWork=state.route==='home'?work:null;
    if(work && root.history?.state?.originShelf)state.collectionView={...root.history.state.originShelf};
    if(state.route==='home' && !work && root.history?.state?.shelf)state.collectionView={...root.history.state.shelf};
    state.query = '';
    const slip = document.getElementById('export-slip');
    if (slip) slip.innerHTML = '';
    const stage = document.getElementById('stage');
    if (stage) stage.scrollTop = 0;
    renderStage();
    const shelf=state.collectionView;
    if(state.route==='home' && !work && shelf && stage){
      if(shelf.focused)stage.querySelector('[data-collection-type="'+CSS.escape(shelf.focused.kind)+'"][data-collection-open="'+CSS.escape(String(shelf.focused.id))+'"]')?.focus({preventScroll:true});
      stage.scrollTop=shelf.scroll || 0;
    }
  }
