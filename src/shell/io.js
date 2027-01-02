  // Downloads, file and folder reads, clipboard and form controls.

  function downloadBlob(filename, blob, {waitForSave=false,transaction,onUrl}={}) {
    if(waitForSave)document.getElementById('export-slip')?.replaceChildren();
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    root.TAExportSlip?.track?.(url, filename);
    onUrl?.(url);
    const completion = waitForSave && root.nijanDesktop?.waitForBundleDownload?.(url);
    const exported = () => document.dispatchEvent(new CustomEvent('tavern-export', {detail:{filename,blob,transaction}}));
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    if (!completion) {
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      exported();
      return;
    }
    const isBundle = /\.(?:zip|quilvori-st\.json)$/i.test(filename);
    return Promise.resolve(completion).catch(()=>'unconfirmed').then(state=>{
      if (state==='completed') { exported(); return; }
      const cancelled=state==='cancelled';
      const message=isBundle ? (cancelled?'已取消下载酒馆资源包。':'未能确认酒馆资源包下载完成，请检查下载记录。')
        : (cancelled?'已取消保存文件。':'未能确认文件保存完成，请检查下载记录。');
      throw Object.assign(new Error(message),
        {code:cancelled?'download-cancelled':'download-unconfirmed',file:filename});
    }).finally(()=>URL.revokeObjectURL(url));
  }

  function downloadText(filename, text, mime, options = {}) {
    return downloadBlob(filename, new Blob([text], { type: mime || 'application/json;charset=utf-8' }),options);
  }

  function downloadJson(filename, data, options = {}) {
    return downloadText(filename, JSON.stringify(data, null, 2),undefined,options);
  }

  function estimateLength(text) {
    return root.TAContext.estimate(text);
  }

  function mountLengths(rootNode) {
    if (!rootNode) return;
    rootNode.querySelectorAll('textarea, input[type="text"][data-field]').forEach(node => {
      if (node.hasAttribute('data-nolen') || node.nextElementSibling?.classList.contains('len')) return;
      if (!node.closest('#char-form,#lore-editor') && (node.tagName === 'INPUT' || (node.hasAttribute('rows') && node.rows < 3))) return;
      const meter = document.createElement('div');
      meter.className = 'len ctx-length'; meter.dataset.noTranslate = '';
      meter.title = root.TAContextPanel.basis();
      node.insertAdjacentElement('afterend',meter);
      const paint = () => { meter.textContent = root.TAContextPanel.sizeText(estimateLength(node.value)); };
      paint(); node.addEventListener('input',paint);
    });
  }

  function fillLesson(node, steps) {
    if (!node) return;
    node.replaceChildren();
    if (!steps || !steps.length) return;
    const list = document.createElement('ol');
    list.className = 'lesson';
    steps.forEach((step) => {
      const item = document.createElement('li');
      item.textContent = String(step);
      list.appendChild(item);
    });
    node.appendChild(list);
  }

  function showExport(file, summary, transaction = undefined, options = undefined) {
    if(!transaction)summary=root.TAUI.t(summary);
    root.TASystemMessagePanel?.exported(file, summary, true, transaction);
    const host = document.getElementById('export-slip');
    if (!host) return;
    if (root.TAExportSlip?.show) return root.TAExportSlip.show(host, { file, summary, options });
    host.innerHTML = `<div class="export-slip" role="status"><b data-no-translate>${esc(file)}</b><span data-no-translate>${esc(summary)}</span><button type="button" class="btn btn-small" data-close>${esc(root.TAUI.t('知道了'))}</button></div>`;
    host.querySelector('[data-close]').onclick = () => { host.innerHTML = ''; };
  }

  function pickFile(accept, multiple) {
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = accept || '';
      input.multiple = !!multiple;
      input.onchange = () => resolve(multiple ? [...(input.files || [])] : (input.files && input.files[0]) || null);
      input.oncancel = () => resolve(multiple ? [] : null);
      input.click();
    });
  }

  function readText(file) {
    return file.text();
  }

  function readDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      toast(root.TAUI.t('已复制'), {kind:'success'});
    } catch (error) {
      const area = document.createElement('textarea');
      area.value = text;
      document.body.appendChild(area);
      area.select();
      document.execCommand('copy');
      area.remove();
      toast(root.TAUI.t('已复制'), {kind:'success'});
    }
  }

  function safeName(name) {
    return String(name || '未命名').replace(/[\\/:*?"<>|]/g, '_').slice(0, 80);
  }

  let folderPaths = null, folderReadPromise = null, triedAutoRead = false;
  const folderSizeError = '文件超过 32 MiB，无法导入。';
  root.TAI18n?.add?.({[folderSizeError]:{
    en:'This file exceeds the 32 MiB import limit.', ja:'ファイルがインポート上限の 32 MiB を超えています。',
    ru:'Размер файла превышает предел импорта в 32 МиБ.', ko:'파일이 가져오기 한도인 32 MiB를 초과합니다.',
    th:'ไฟล์มีขนาดเกินขีดจำกัดการนำเข้า 32 MiB',
  }});
  let folderChoice = Promise.resolve();
  const folderRevisions = { cards: 0, worlds: 0 };

  function paintFolders() {
    const host = document.getElementById('folders');
    if (!host) return;
    const tr = (text) => (root.TAI18n ? root.TAI18n.t(text) : text);
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem('nijan-folders') || '{}') || {}; } catch (_) {}
    const draw = (paths) => {
      folderPaths = paths || {};
      host.innerHTML = `<span><span data-zh="人物卡文件夹">${tr('人物卡文件夹')}</span>：${esc(paths.cards || tr('尚未设置'))}</span><span><span data-zh="世界书文件夹">${tr('世界书文件夹')}</span>：${esc(paths.worlds || tr('尚未设置'))}</span><button type="button" class="btn btn-small" id="pick-cards">${tr('选人物卡文件夹')}</button><button type="button" class="btn btn-small" id="pick-worlds">${tr('选世界书文件夹')}</button><button type="button" class="btn btn-small" id="read-folders">${tr('读取已有文件')}</button><button type="button" class="btn btn-small" id="scan-profile">${tr('扫描酒馆用户目录')}</button>`;
      host.querySelector('#scan-profile').onclick = () => {
        const picker = document.createElement('input'); picker.type='file'; picker.webkitdirectory=true;
        picker.onchange = async () => {
          const source = root.TAFolderImport.profileFiles(picker.files);
          const count = Object.values(source.buckets).reduce((sum,rows)=>sum+rows.length,0);
          if (!count) { toast(tr('请选择包含 characters、worlds 或 chats 的用户目录')); return; }
          const detail = Object.entries(source.buckets).map(([kind,rows])=>({cards:'characters',worlds:'worlds',chats:'chats'}[kind])+' · '+rows.length).join(' / ');
          const ok = await ask({title:tr('扫描酒馆用户目录'),body:detail,actions:[{id:'yes',label:tr('导入')},{id:'no',label:tr('取消')}]});
          if (ok==='yes') await readFolders(source.paths,{adapter:source});
        };
        picker.click();
      };
      host.querySelector('#pick-cards').onclick = () => pickFolder('cards');
      host.querySelector('#pick-worlds').onclick = () => pickFolder('worlds');
      host.querySelector('#read-folders').onclick = () => readFolders(paths);
      host.querySelector('#read-folders').disabled = !!folderReadPromise;
      if (root.nijanDesktop && paths.cards && !state.lib.characters.length && !triedAutoRead && !folderReadPromise) {
        triedAutoRead = true;
        readFolders(paths, { cardsOnly: true });
      }
    };
    if (folderPaths) { draw(folderPaths); return; }
    if (root.nijanDesktop) root.nijanDesktop.getPaths().then(paths => draw(folderPaths || paths));
    else draw(saved);
  }

  async function pickFolder(kind) {
    if (root.nijanDesktop) {
      const choice = folderChoice.then(async () => {
        const paths = await root.nijanDesktop.pick(kind);
        if (folderPaths) {
          for (const key of ['cards', 'worlds']) {
            if ((folderPaths[key] || '') !== (paths[key] || '')) folderRevisions[key]++;
          }
        }
        folderPaths = paths;
        // The desktop picker has already persisted these paths in the private profile.
        try { localStorage.setItem('nijan-folders', JSON.stringify(paths)); } catch (_) {}
        paintFolders();
      });
      folderChoice = choice.catch(() => {});
      try { await choice; } catch (error) { toast(error.message, { kind: 'error' }); }
      return;
    }
    toast('文件夹读写在桌面版里。运行 npm start。');
  }

  async function readFolders(paths, options = {}) {
    if (folderReadPromise) return folderReadPromise;
    if (!options.adapter && !root.nijanDesktop) { toast('请用桌面版读取已设置的文件夹，或点击“导入角色卡”选择文件。'); return; }
    const sourcePaths = { ...(paths || folderPaths || await root.nijanDesktop.getPaths()) };
    if (folderReadPromise) return folderReadPromise;
    if (!sourcePaths.cards && !sourcePaths.worlds && !sourcePaths.chats) { toast('先设置角色卡或世界书的文件夹。'); return; }
    const button = document.querySelector('#read-folders');
    if (button) button.disabled = true;
    const task = (async () => {
      toast('正在读取文件夹，读完就会出现在列表里。', { id: 'folder-import', kind: 'info', duration: 15000 });
      const original = state.lib, started = { ...folderRevisions };
      let expectedVersion = editVersion;
      const watched = options.adapter ? [] : ['cards', 'worlds'].filter(kind => sourcePaths[kind] && (kind === 'cards' || !options.cardsOnly));
      function checkSelection(current) {
        if (watched.some(kind => started[kind] !== folderRevisions[kind] || (current && current[kind] !== sourcePaths[kind]))) {
          throw new Error('读取期间更改了文件夹。请重新读取所选文件夹。');
        }
      }
      const scanOptions = { externalChanges:'review', makeAvatar: root.TAFolderImport.makeAvatar, avatarBudget: TAStore.backend === 'indexedDB' ? Infinity : 750000, ...options };
      if (watched.length) scanOptions.onProgress = report => { checkSelection(); options.onProgress?.(report); };
      const result = await root.TAFolderImport.importAll(original, sourcePaths, options.adapter || root.nijanDesktop, scanOptions);
      // Keep the last version check and the synchronous claim in commitLibrary
      // in one turn, even after a dialog or an avatar-free quota retry.
      const withCurrent = async action => {
        if (watched.length) {
          let choice, current;
          do {
            choice = folderChoice;
            await choice;
            current = await root.nijanDesktop.getPaths();
          } while (choice !== folderChoice);
          checkSelection(current);
        }
        if (state.lib !== original || editVersion !== expectedVersion || replacing) {
          throw new Error('读取期间稿子有变化。请再点一次读取，当前改动已保留。');
        }
        return action();
      };
      const report=result.report;
      if(report.pendingChanges?.length){
        const decisions=await withCurrent(()=>root.TAFolderImport.reviewExternalChanges(report.pendingChanges,root.TAUI));
        await withCurrent(()=>root.TAFolderImport.applyExternalChanges(result.library,result.pending,decisions,{
          report,remainingAvatarBudget:result.remainingAvatarBudget}));
      }
      const commit = () => withCurrent(() => {
        if(report.pendingChanges?.length && !(report.cards || report.books || report.chats) &&
            TAStore.sameValue(original,result.library))return;
        const saving = commitLibrary(result.library);
        // The commit claims its version synchronously, including when a quota error requires an avatar-free retry.
        expectedVersion = editVersion;
        return saving;
      });
      try { await commit(); }
      catch (error) {
        if (error.name !== 'QuotaExceededError' && error.code !== 22 && error.code !== 'quota') throw error;
        const key = TAStore.idKey;
        const oldAssets = new Set(state.lib.assets.map((item) => key(item.id)));
        const importedAvatars = new Set(result.library.assets.map(item=>key(item.id)).filter(id=>!oldAssets.has(id)));
        result.library.assets = result.library.assets.filter((item) => !importedAvatars.has(key(item.id)));
        result.library.characters.forEach((card) => {
          if (importedAvatars.has(key(card.avatarAssetId))) {
            card.avatarAssetId = null;
            card.folderAvatarPending = true;
            result.report.avatarsOmitted++;
          }
        });
        await commit();
      }
      const tChat = () => root.TAI18n?.t('聊天') || '聊天';
      for (const [key,id] of [['character',report.firstCardId],['checkChar',report.firstCardId],['book',report.firstBookId]]) {
        if (TAStore.idKey(state.sel[key])===undefined && TAStore.idKey(id)!==undefined) state.sel[key]=id;
      }
      const message = (root.TAI18n ? root.TAI18n.t('folder.readResult', report) : `已导入 ${report.cards} 张角色卡、${report.books} 本世界书；${report.unchanged} 个文件已读过。`);
      const skipped=report.skippedChanges?' · '+root.TAUI.t('folder.skipped',{count:report.skippedChanges}):'';
      const targets=report.syncTargets || [];
      const open=target=>root.TASearch.open({kind:target.kind==='cards'?'character':'book',id:target.id,field:'name',selectOnly:true});
      toast(message + (sourcePaths.chats ? ' · '+report.chats+' '+tChat() : '') + skipped, {
        id:'folder-import', category:'storage', event:'资料导入', kind:report.failed.length ? 'warning' : 'success', duration:10000,
        action:targets.length ? {label:root.TAUI.t('去同步对比'),onClick:()=>open(targets[0])} :
          TAStore.idKey(report.updatedCardId)!==undefined && {label:root.TAUI.t('查看新版角色卡'), onClick:()=>
          root.TASearch.open({kind:'character',id:report.updatedCardId,field:'name',selectOnly:true})},
      });
      renderStage();
      if (report.failed.length || report.avatarsOmitted || targets.length) {
        const info = document.createElement('details'); info.className = 'paper folder-import-report';
        const summary = document.createElement('summary'); summary.textContent = root.TAUI.t(targets.length || state.lib.characters.length ? '文件夹读取详情' : '有些文件没能读进来'); info.append(summary);
        if (report.avatarsOmitted) { const note = document.createElement('p'); note.textContent = '为节省空间，较大的头像没有收进来，角色卡文字已保留。'; info.append(note); }
        for(const target of targets){
          const link=document.createElement('button');
          link.type='button';link.className='btn btn-small';link.dataset.noTranslate='';
          link.textContent=root.TAUI.t('去同步对比')+' · '+target.name+' (#'+target.id+')';
          link.onclick=()=>open(target);info.append(link);
        }
        report.failed.forEach((failure) => {
          const reason = failure.reason.endsWith(folderSizeError) ? folderSizeError : failure.reason;
          const line = document.createElement('p'); line.dataset.noTranslate = '';
          line.textContent = `${failure.name}：${root.TAI18n ? root.TAI18n.t(reason) : reason}`; info.append(line);
        });
        document.getElementById('stage').prepend(info); root.TAI18n?.localize(info);
      }
      return report;
    })();
    folderReadPromise = task;
    try { return await task; }
    catch (error) { toast(root.TAI18n ? root.TAI18n.t('folder.readFailed', { error: root.TAI18n.t(error.message) }) : `文件夹读取失败：${error.message}`, { id: 'folder-import', kind: 'error', duration: 12000 }); return null; }
    finally { folderReadPromise = null; const current = document.querySelector('#read-folders'); if (current) current.disabled = false; }
  }

  // Save the active address and shelf position in browser history.
  let lastAddress = '';
  let activeAddress;
  function saveShelfPosition() {
    const stage=document.getElementById('stage');
    if(!state.collectionView || !stage?.querySelector('.collection-home'))return;
    state.collectionView.scroll=stage.scrollTop;
  }
  function rememberShelf() {
    if (!state.collectionView || state.collectionWork || state.route !== 'home' || !root.history) return;
    if(lastAddress!==location.href || !document.getElementById('stage')?.querySelector('.collection-home'))return;
    saveShelfPosition();
    root.history.replaceState({shelf:{...state.collectionView}},'',location.href);
  }
  function setAddress(value, push = true) {
    const url = new URL(value, location.href);
    const here = new URL(location.href);
    const file = url.pathname.split('/').pop() || 'index.html';
    const route = ROUTES.find(item => pageHref(item.id) === file)?.id;
    if (url.origin !== here.origin || new URL('.',url).href !== new URL('.',here).href || !route) return false;
    const stateParams = new URLSearchParams();
    const id = url.hash.slice(1);
    if (id) stateParams.set('entity', id);
    if (url.search) stateParams.set('fields', url.search.slice(1));
    // A hash works for both a local file and an HTTP-served application. Changing
    // the path of a file: URL with pushState is forbidden in several browsers.
    const fragment = '/' + route + (stateParams.size ? '?' + stateParams : '');
    if (push && here.hash.slice(1) !== fragment) {
      rememberShelf();
      const shelf = route === 'home' && state.collectionView;
      const entry = shelf ? {[url.searchParams.has('work') ? 'originShelf' : 'shelf']:{...shelf}} : null;
      history.pushState(entry,'','#' + fragment);
    }
    lastAddress = location.href;
    activeAddress={url,route};
    return activeAddress;
  }

  function field(label, inner, help) {
    return `<label class="field"><span class="field-label">${label}</span>${inner}${help ? `<span class="help">${help}</span>` : ''}</label>`;
  }

  function fold(id, label, inner, help) {
    return `<div class="fold" data-fold="${esc(id)}"><button type="button" class="fold-name" aria-expanded="false"><span class="fold-dot" aria-hidden="true"></span><span class="field-label">${esc(label)}</span><span class="fold-preview" data-no-translate></span><span class="fold-state">展开</span></button><div class="fold-body" hidden>${inner}${help ? `<span class="help">${esc(help)}</span>` : ''}</div></div>`;
  }

  function summarizeFold(item) {
    const body = item.querySelector(':scope > .fold-body');
    if (!body) return '';
    const chips = [...body.querySelectorAll('.chip')].map((chip) => chip.textContent.replace(/\s*×\s*$/, '').trim()).filter(Boolean);
    if (chips.length) {
      const shown = chips.slice(0, 3).join(' · ');
      return chips.length > 3 ? `${shown} +${chips.length - 3}` : shown;
    }
    const checks = [...body.querySelectorAll('input[type="checkbox"]')];
    if (checks.length) {
      return checks.filter((box) => box.checked).map((box) => box.closest('label')?.textContent?.trim() || '').filter(Boolean).join(' · ');
    }
    const select = body.querySelector('select');
    if (select) {
      const opt = select.selectedOptions?.[0];
      return select.value ? (opt?.textContent?.trim() || select.value) : '';
    }
    const field = body.querySelector('textarea, input:not([type="file"]):not([type="checkbox"]):not([type="radio"])');
    if (!field) return '';
    const raw = String(field.value ?? '').replace(/\s+/g, ' ').trim();
    if (!raw) return '';
    return raw.length > 42 ? `${raw.slice(0, 42)}…` : raw;
  }

  function mountFolds(rootNode, slot) {
    if (!rootNode) return;
    if (!state.openFold) state.openFold = {};
    rootNode.querySelectorAll('.fold').forEach((item) => { item.dataset.slot = slot; });
    const paintPreview = (item) => {
      const preview = item.querySelector(':scope > .fold-name .fold-preview');
      const summary = summarizeFold(item);
      if (preview) preview.textContent = summary;
      item.classList.toggle('has-value', !!summary);
    };
    const apply = () => {
      const open = state.openFold[slot] || '';
      document.querySelectorAll(`.fold[data-slot="${slot}"]`).forEach((item) => {
        const on = item.dataset.fold === open;
        const body = item.querySelector(':scope > .fold-body');
        if (body) body.hidden = !on;
        item.classList.toggle('on', on);
        const trigger = item.querySelector(':scope > .fold-name');
        if (trigger) trigger.setAttribute('aria-expanded', String(on));
        const mark = item.querySelector(':scope > .fold-name .fold-state');
        if (mark) {
          mark.textContent = on ? '收起' : '展开';
          if (root.TAI18n) root.TAI18n.localize(mark);
        }
        paintPreview(item);
      });
    };
    apply();
    rootNode.querySelectorAll('.fold').forEach((item) => {
      const refresh = () => queueMicrotask(() => paintPreview(item));
      item.addEventListener('input', refresh);
      item.addEventListener('change', refresh);
      item.querySelector('.chips')?.addEventListener('click', refresh);
      item.querySelector('.chips')?.addEventListener('keydown', refresh);
    });
    rootNode.querySelectorAll('.fold-name').forEach((button) => {
      button.onclick = (event) => {
        event.preventDefault();
        const id = button.closest('.fold').dataset.fold;
        state.openFold[slot] = state.openFold[slot] === id ? '' : id;
        apply();
      };
    });
  }

  function area(name, value, rows) {
    return `<textarea data-field="${name}" rows="${rows || 5}">${esc(value || '')}</textarea>`;
  }

  function text(name, value, placeholder) {
    return `<input data-field="${name}" type="text" value="${esc(value || '')}" placeholder="${esc(placeholder || '')}">`;
  }

  function bindFields(rootNode, obj, onChange, scope = []) {
    rootNode.querySelectorAll('[data-field]').forEach((node) => {
      const eventName = node.tagName === 'SELECT' || node.type === 'checkbox' ? 'change' : 'input';
      node.addEventListener(eventName, () => {
        let value = node.value;
        if (node.type === 'checkbox') value = node.checked;
        else if (node.type === 'number' || node.type === 'range') value = node.value === '' ? '' : Number(node.value);
        const key=node.dataset.field,previous=obj[key];
        obj[key] = value;
        if (onChange) onChange(key,value,previous,node);
        markDirty(...scope);
      });
    });
  }

  function picker(items, currentId, subtitle) {
    if (!items.length) return '';
    return `<div class="picker">${items.map((item) => `<button type="button" class="pick${item.id === currentId ? ' on' : ''}" data-id="${esc(item.id)}"${Number.isSafeInteger(item.id) ? ' data-numeric-id' : ''}><b data-no-translate>${esc(root.TAIntegrityPanel.displayName(item))}</b><small>${esc(subtitle ? subtitle(item) : '')}</small></button>`).join('')}</div>`;
  }

  function bindPicker(rootNode, assign) {
    rootNode.querySelectorAll('.pick').forEach((button) => {
      button.onclick = () => assign(button.hasAttribute('data-numeric-id') ? Number(button.dataset.id) : button.dataset.id);
    });
  }

  function empty(title, body, actionLabel, action) {
    const wrap = document.createElement('div');
    wrap.className = 'paper empty';
    wrap.innerHTML = `<h3>${esc(title)}</h3><p class="muted">${esc(body)}</p>${actionLabel ? `<button type="button" class="btn btn-primary" data-empty>${esc(actionLabel)}</button>` : ''}`;
    const button = wrap.querySelector('[data-empty]');
    if (button) button.onclick = action;
    return wrap;
  }

  let openSelect = null;
  let selectEventsReady = false;
  function closeSelect() {
    if (!openSelect) return;
    const { menu, button } = openSelect;
    if (menu.hidePopover && menu.matches(':popover-open')) menu.hidePopover();
    menu.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    openSelect = null;
  }
  function enhanceSelect(select) {
    if (!select || select.dataset.enhanced) return;
    select.dataset.enhanced = '1';
    const wrap = document.createElement('div');
    wrap.className = 'dark-select';
    select.parentNode.insertBefore(wrap, select);
    wrap.appendChild(select);
    select.tabIndex = -1;
    select.setAttribute('aria-hidden', 'true');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'dark-select-value';
    button.setAttribute('role', 'combobox');
    button.setAttribute('aria-haspopup', 'listbox');
    button.setAttribute('aria-expanded', 'false');
    const label = wrap.closest('label')?.querySelector('.field-label');
    if (label) button.setAttribute('aria-label', label.textContent);
    const menu = document.createElement('div');
    menu.className = 'dark-select-menu';
    menu.id = `select-menu-${TAStore.uid()}`;
    menu.setAttribute('role', 'listbox');
    button.setAttribute('aria-controls', menu.id);
    if (menu.showPopover) menu.setAttribute('popover', 'auto');
    menu.hidden = true;
    const paint = () => {
      const current = select.options[select.selectedIndex];
      button.textContent = current ? current.text : '';
      button.disabled = select.disabled;
      if(select.hasAttribute('data-no-translate') || current?.hasAttribute('data-no-translate'))button.dataset.noTranslate='';
      else delete button.dataset.noTranslate;
    };
    if(select.hasAttribute('data-no-translate')){button.dataset.noTranslate='';menu.dataset.noTranslate='';}
    const paintOptions = () => {
      menu.replaceChildren(...[...select.options].map((opt, index) => {
        const item = document.createElement('button');
        item.type = 'button';
        item.className = 'dark-select-opt';
        if (index === select.selectedIndex) item.classList.add('on');
        item.textContent = opt.text;
        if(opt.hasAttribute('data-no-translate'))item.dataset.noTranslate='';
        item.disabled = opt.disabled;
        item.setAttribute('role', 'option');
        item.setAttribute('aria-selected', String(index === select.selectedIndex));
        item.onclick = () => {
          closeSelect();
          select.selectedIndex = index;
          select.dispatchEvent(new Event('change', { bubbles: true }));
          paint();
        };
        return item;
      }));
    };
    paint();
    const open = () => {
      if (select.disabled) return;
      closeSelect();
      paint();
      paintOptions();
      menu.hidden = false;
      const rect = button.getBoundingClientRect();
      const below = window.innerHeight - rect.bottom - 8;
      const above = rect.top - 8;
      const upward = below < 150 && above > below;
      const height = Math.max(40, Math.min(240, upward ? above : below));
      menu.style.width = `${Math.min(rect.width, window.innerWidth - 16)}px`;
      menu.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - rect.width - 8))}px`;
      menu.style.top = upward ? 'auto' : `${rect.bottom + 4}px`;
      menu.style.bottom = upward ? `${window.innerHeight - rect.top + 4}px` : 'auto';
      menu.style.maxHeight = `${height}px`;
      openSelect = { wrap, menu, button };
      button.setAttribute('aria-expanded', 'true');
      if (menu.showPopover) menu.showPopover();
    };
    button.onclick = () => { if (openSelect?.button === button) closeSelect(); else open(); };
    button.onkeydown = (event) => {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault(); open();
        (menu.querySelector('.on:not(:disabled)') || menu.querySelector('button:not(:disabled)'))?.focus();
      }
    };
    menu.onkeydown = (event) => {
      const items = [...menu.querySelectorAll('button:not(:disabled)')];
      const index = items.indexOf(document.activeElement);
      if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
        event.preventDefault();
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
        items[next]?.focus();
      }
      if (event.key === 'Escape') { event.preventDefault(); closeSelect(); button.focus(); }
    };
    menu.addEventListener('toggle', () => { if (menu.matches(':popover-open') === false && openSelect?.menu === menu) closeSelect(); });
    if (!selectEventsReady) {
      document.addEventListener('pointerdown', (event) => { if (openSelect && !openSelect.wrap.contains(event.target) && !openSelect.menu.contains(event.target)) closeSelect(); });
      document.addEventListener('scroll', (event) => { if (openSelect && !openSelect.menu.contains(event.target)) closeSelect(); }, true);
      window.addEventListener('resize', closeSelect);
      selectEventsReady = true;
    }
    select.addEventListener('change', paint);
    wrap.append(button, menu);
  }

  function hint(text) {
    return `<p class="note">${esc(text)}</p>`;
  }

  async function readImage(file) {
    try { return await root.TAUI.readDataUrl(file); }
    catch (error) { throw new Error(file.name + ' · ' + root.TAUI.t(error.message)); }
  }
