/* World book selection, entry editing and export. */
(function (root) {
  const UI = root.TAUI;
  const F = root.TAFormats;
  const Store = root.TAStore;
  const {hint}=UI;
  const worldImportTip='在酒馆「世界书」中导入导出的 JSON。要更新已有世界书，请使用原文件名并确认替换。';
  const embeddedBookTip='要更新卡内嵌的世界书，请在角色卡页选中这本书并重新导出角色卡。';
  const {showReading,mountChips,mountSticker,mountJson,mountAiBar}=root.TAWorkEditorTools;

  function blankEntry() {
    return {
      id: Store.uid('lore'), comment: '新条目', content: '', keys: [], secondaryKeys: [],
      constant: false, selective: true, order: 100, position: 'before_char', enabled: true, depth: 4, outletName: '',
    };
  }

  function lore(stage) {
    const lib = UI.state.lib;
    const book = UI.selected(lib.worldBooks, UI.state.sel.book);
    UI.bindWork('worldBooks',book);
    stage.ondragover = (event) => { event.preventDefault(); stage.querySelector('.dropwell')?.classList.add('hot'); };
    stage.ondragleave = (event) => { if (!stage.contains(event.relatedTarget)) stage.querySelector('.dropwell')?.classList.remove('hot'); };
    stage.ondrop = (event) => {
      event.preventDefault();
      stage.querySelector('.dropwell')?.classList.remove('hot');
      const file = event.dataTransfer.files && event.dataTransfer.files[0];
      if (file) importBook(file);
    };
    const mountExtractor=host=>{
      const button=document.createElement('button');
      button.type='button';button.className='btn';button.dataset.act='lore-extractor';
      button.setAttribute('aria-haspopup','dialog');button.textContent=UI.t('长文本拆卡');
      button.onclick=()=>root.TALoreExtractorPanel.open({route:'lore',book},button);
      host.append(button);
    };
    const mountPresets=host=>{
      const button=document.createElement('button');
      button.type='button';button.className='btn';button.dataset.openPresets='';
      button.setAttribute('aria-haspopup','dialog');button.textContent=UI.t('规则与人设预设库');
      button.onclick=()=>root.TAAuthoringPresetsPanel.open({bookId:book?.id,targetKind:'world_entry'});
      host.append(button);
    };
    const mountLinkImport = () => {
      const button = document.createElement('button'); button.type = 'button'; button.className = 'btn'; button.dataset.linkImport = ''; button.textContent = UI.t('链接导入');
      button.onclick = () => root.TALinkImportPanel.open(); stage.querySelector('#import-book').insertAdjacentElement('afterend', button);
    };
    if (!lib.worldBooks.length) {
      stage.innerHTML = `<div class="dropwell"><div><strong>把世界书拖到这里</strong><span>酒馆世界信息的 JSON。</span></div><button type="button" class="btn btn-primary" id="book-drop-btn">选择文件</button></div><div id="sticker-host"></div><div id="json-host"></div><div class="toolbar"><button type="button" class="btn btn-primary" id="new-book">新建世界书</button><button type="button" class="btn" id="import-book">导入 JSON</button>${hint('新建一本，或导入酒馆导出的世界信息 JSON。')}</div>`;
      stage.appendChild(UI.empty('还没有世界书', '新建一本，或导入酒馆导出的世界信息 JSON。', '', null));
      stage.querySelector('#new-book').onclick = () => addBook();
      stage.querySelector('#import-book').onclick = () => importBook();
      stage.querySelector('#book-drop-btn').onclick = () => importBook();
      mountLinkImport();
      mountExtractor(stage.querySelector('.toolbar'));
      mountPresets(stage.querySelector('.toolbar'));
      stage.querySelector('.toolbar').append(root.TAStoryEditor.kitButton());
      return;
    }
    UI.state.sel.book = book.id;
    const duplicateBooks=root.TAWorkRelations.duplicateNames(lib.worldBooks);
    const entries = UI.state.query ? book.entries.filter(entry=>root.TAContext.matchesEntry(entry,UI.state.query)) : book.entries;
    const entry = Store.byId(entries,UI.state.sel.entry) || entries[0];
    if (entry) UI.state.sel.entry = entry.id;
    UI.state.openFold ||= {};
    if (!UI.state.openFold.lore) UI.state.openFold.lore = 'content';
    UI.state.loreUndo ||= new Map();
    const loreUndo = UI.state.loreUndo.get(book.id) || [];
    UI.state.loreUndo.set(book.id,loreUndo);
    const undo=root.TAEntryUndo;
    const cover=UI.imageUrl(Store.byId(lib.assets,book.coverAssetId));
    stage.innerHTML = `<div class="toolbar">
      <div class="qv-book-medallion" aria-hidden="true" data-no-translate>${cover
        ? `<img data-book-cover alt="" src="${UI.esc(cover)}">`
        : `<span>WORLD</span><b data-medallion-title>${UI.esc((book.name || '书').slice(0, 6))}</b><small>${book.entries.length}</small>`}</div>
      <div class="qc-book-selectors">
        <label><span>当前世界书</span><select id="book-select" data-no-translate>${lib.worldBooks.map((item) => `<option value="${UI.esc(item.id)}"${Store.sameId(item.id,book.id) ? ' selected' : ''}>${UI.esc(root.TAWorkPage.itemLabel(item,duplicateBooks))}</option>`).join('')}</select></label>
        <label><span>目录分组</span><select id="lore-group-by">
          ${[['position','按注入位置'],['category','按内容分类'],['ensemble','按群像大纲']].map(([mode,label])=>
            `<option value="${mode}"${UI.state.loreGroupBy === mode ? ' selected' : ''}>${UI.esc(UI.t(label))}</option>`).join('')}
        </select></label>
      </div>
      <div class="qc-book-actions">
        <button type="button" class="btn btn-primary" id="new-entry">${root.TAWorkspace.icon('plus')}新建条目</button>
        <button type="button" class="btn" data-blueprint-expand aria-haspopup="dialog">${UI.esc(UI.t('按蓝图扩写新条目'))}</button>
        <button type="button" class="btn" id="organize-book" data-qc-for="organize-world">${root.TAWorkspace.icon('sections')}AI 整理条目</button>
        <button type="button" class="btn btn-primary" data-act="image-studio" aria-haspopup="dialog">${UI.esc(UI.t('✦ 生成世界书封面 / 场景壁纸'))}</button>
        <button type="button" class="btn" id="export-book">导出世界书</button>
        <button type="button" class="btn qc-more-trigger" data-qc-more popovertarget="qc-book-more" aria-expanded="false" aria-controls="qc-book-more" aria-label="${UI.esc(UI.t('更多世界书操作'))}" title="${UI.esc(UI.t('更多世界书操作'))}">${root.TAWorkspace.icon('more')}</button>
      </div>
      <div class="qc-more-panel" id="qc-book-more" popover aria-label="${UI.esc(UI.t('更多世界书操作'))}">
        <button type="button" class="btn" id="new-book">新建世界书</button>
        <button type="button" class="btn" id="import-book">导入 JSON</button>
        <button type="button" class="btn" data-qc-compact="organize-world">${root.TAWorkspace.icon('sections')}AI 整理条目</button>
        <button type="button" class="btn" id="lore-undo">撤销</button>
        <button type="button" class="btn btn-danger" id="del-book">删除此书</button>
      </div>
      <p class="note work-export-guide">${UI.esc(UI.t(worldImportTip))} ${UI.esc(UI.t(embeddedBookTip))}</p>
    </div>
    <div class="board-layout">
      <div class="board"><div class="ws-list-header"><span>条目目录</span><small></small></div>
        <label class="ws-directory-search">${root.TAWorkspace.icon('search')}<input type="search" id="lore-filter" placeholder="查找条目或正文…" value="${UI.esc(UI.state.loreFilter || '')}" aria-label="查找条目或正文…"></label>
        <nav class="ctx-directory-pager" hidden aria-label="${UI.esc(UI.t('条目目录'))}"><button type="button" class="btn btn-small" data-prev>${UI.t('上一页')}</button><output></output><button type="button" class="btn btn-small" data-next>${UI.t('下一页')}</button></nav>
        <div class="ctx-directory-rows"></div><div class="ws-filter-empty" hidden>没有找到匹配的内容</div>
      </div>
      <div id="lore-editor"></div>
    </div>
    <section class="qv-aux-dock" id="lore-aux-dock">
      <section id="context-world"></section>
      <details class="ws-assist-details"><summary id="rename-book">书名与简介</summary><div class="paper stack">
        ${UI.field('书名', `<input type="text" data-book-field="name" value="${UI.esc(book.name)}">`)}
        ${UI.field('简介', `<textarea rows="3" data-book-field="description">${UI.esc(book.description || '')}</textarea>`)}
      </div></details>
      <details class="ws-assist-details"><summary>${root.TAWorkspace.icon('check')}${UI.esc(UI.t('逻辑检查与栏位整理'))}</summary><div class="paper lore-try">
        <div id="book-import"></div>
        <div id="lore-ai"></div>
      </div></details>
      <div class="dropwell"><div><strong>把世界书拖到这里</strong><span>酒馆世界信息的 JSON。</span></div><button type="button" class="btn btn-primary" id="book-drop-btn">选择文件</button></div>
      <div id="sticker-host"></div><div id="json-host"></div>
    </section>`;
    root.TAHistoryPanel.mount(stage.querySelector('.toolbar'), 'worldBooks', book);
    const auxDock = stage.querySelector('#lore-aux-dock');
    const loreRevision = stage.querySelector('.revision-panel');
    if (auxDock && loreRevision) auxDock.insertBefore(loreRevision, auxDock.querySelector('.dropwell'));
    const editor = stage.querySelector('#lore-editor');
    let typing;
    editor.addEventListener('focusin',()=>{typing=undefined;});
    const toolbar = stage.querySelector('.toolbar');
    toolbar.querySelector('#qc-book-more').insertBefore(root.TAStoryEditor.kitButton(), toolbar.querySelector('#lore-undo'));
    const bookActions = toolbar.querySelector('.qc-book-actions');
    root.TACreationSessionsPanel.workLink(bookActions,'world',book.id);
    const opener=bookActions.querySelector('[data-act="image-studio"]');
    opener.onclick=()=>root.TAImageStudioPanel.open({mode:'world',targetId:book.id,opener});
    const moreTrigger = bookActions?.querySelector('.qc-more-trigger');
    const expand=bookActions.querySelector('[data-blueprint-expand]');
    root.TAWorldBlueprintPanel.setupEntry(expand);
    expand.onclick=()=>root.TAWorldBlueprintPanel.open({bookId:book.id});
    mountPresets(bookActions);
    mountExtractor(bookActions);
    const copilotTrigger = root.TAEditorCopilotPanel.mount(bookActions);
    if (bookActions && copilotTrigger) bookActions.prepend(copilotTrigger);
    if (bookActions && moreTrigger) bookActions.append(moreTrigger);
    toolbar.classList.add('qc-book-toolbar'); root.TACollectionControls.mountMore(toolbar);
    root.TAWorldSyncPanel.mount(toolbar,book);
    root.TAFileSyncPanel.mountQuickExport(toolbar,book,'worldBooks');
    root.TAWorkPage.editorLinks(toolbar,'book',book);
    stage.querySelector('#lore-group-by').onchange = (event) => { UI.state.loreGroupBy = event.target.value; UI.renderStage(); };
    stage.querySelector('#book-select').onchange = (event) => root.TASearch.open({kind:'book',id:event.target.value,field:'name',selectOnly:true});
    stage.querySelector('#new-book').onclick = () => addBook();
    stage.querySelector('#new-entry').onclick = () => {
      const created = blankEntry();
      book.entries.unshift(created);
      undo.added(loreUndo,created);
      UI.markDirty('worldBooks',book.id);
      root.TASearch.open({kind:'entry',id:created.id,parentId:book.id,field:'content'});
    };
    const bookName = stage.querySelector('[data-book-field="name"]'), bookSelect = stage.querySelector('#book-select');
    bookName.oninput = () => {
      if (!bookName.value.trim()) return;
      book.name = bookName.value;
      const duplicates=root.TAWorkRelations.duplicateNames(lib.worldBooks);
      for(const [i,item] of lib.worldBooks.entries()){
        const label=root.TAWorkPage.itemLabel(item,duplicates);
        if(bookSelect.options[i].text!==label)bookSelect.options[i].text=label;
      }
      const display = bookSelect.closest('.dark-select')?.querySelector('.dark-select-value');
      if (display) display.textContent = bookSelect.selectedOptions[0].text;
      const address = editor.querySelector('.ws-address');
      if (address) address.textContent = book.name;
      const medallion = stage.querySelector('[data-medallion-title]');
      if (medallion) medallion.textContent = (book.name || '书').slice(0, 6);
      UI.markDirty('worldBooks',book.id);
    };
    bookName.onblur = () => { if (!bookName.value.trim()) bookName.value = book.name; };
    stage.querySelector('[data-book-field="description"]').oninput = event => { book.description = event.target.value; UI.markDirty('worldBooks',book.id); };
    stage.querySelector('#export-book').onclick = () => {
      const filename = `${UI.safeName(book.name)}.json`;
      const data = F.bookToWorldInfo(book);
      const pack = Store.byId(lib.stickerPacks,book.stickerPackId);
      if (pack) data.stickerPack = pack.name;
      UI.downloadJson(filename, data);
      UI.toast(UI.t('已请求下载世界书 JSON。'));
      const expressions=pack ? ' '+UI.t('另行导出表情图片。世界书中记录的表情包')+' · '+pack.name : '';
      UI.showExport(filename, UI.t(worldImportTip)+expressions);
    };
    stage.querySelector('#import-book').onclick = () => importBook();
    mountLinkImport();
    const organizeBook = () => root.NIJANOrganizePanel.open({kind:'world',bookId:book.id});
    stage.querySelector('#organize-book').onclick = organizeBook;
    stage.querySelector('[data-qc-compact="organize-world"]').onclick = organizeBook;
    stage.querySelector('#del-book').onclick = () => root.TAIntegrityPanel.remove('worldBooks',book,'书里的条目会一起删除。');
    function enableEntry(item,enabled,before){
      const previous={...item,enabled:before};
      Object.assign(item,root.TALoreOutline.manualEnabled(previous,enabled,book.id,true));
      return undo.edited(loreUndo,item,undo.enabledChanges(previous,item));
    }
    const directory = root.TAContextPanel.mountDirectory(stage,book,id=>{
      UI.state.sel.entry = id; UI.state.openFold.lore = 'content';
      UI.setAddress(root.TASearch.href({kind:'entry',id,parentId:book.id,field:'content'}));
      paintEditor();
    },id=>{
      const item = Store.byId(book.entries,id);
      if (!item || item.locked===true) return;
      enableEntry(item,item.enabled===false,item.enabled);
      UI.markDirty('worldBooks',book.id); directory.edit(item);
      if (Store.sameId(id,UI.state.sel.entry)) paintEditor();
      refreshContext();
    });
    root.TALoreOutlinePanel.mount(stage,book,directory);
    function paintEditor() {
      typing=undefined;
      const current = Store.byId(book.entries,UI.state.sel.entry);
      root.TAEditorCopilotPanel.sync();
      if (!current) {
        editor.innerHTML = '<div class="paper empty"><h3>选一条</h3><p class="muted">左边是按注入位置分的看板。点开一条来改。</p></div>';
        return;
      }
      editor.innerHTML = `<div class="paper stack folds"><header class="ws-editor-heading"><div><p class="ws-address" data-no-translate>${UI.esc(book.name)}</p><h3 data-no-translate>${UI.esc(current.comment || '未命名')}</h3></div><div class="row"><button type="button" class="btn btn-small" id="lore-ai-organize">${root.TAWorkspace.icon('sections')}整理这条</button><button type="button" class="btn btn-small" id="lore-ai-edit">${root.TAWorkspace.icon('studio')}让 AI 帮忙改</button><button type="button" class="btn btn-small" data-act="ai-edit-entry">${UI.t('AI 结合全书改稿')}</button></div></header>
        <section data-story-editor></section>
        ${UI.fold('category', '分类', `<select data-field="category"><option value="">未分类</option>${Object.entries(root.NIJANOrganize.CATEGORIES).map(([value, label]) => `<option value="${value}"${current.category === value ? ' selected' : ''}>${UI.t(label)}</option>`).join('')}</select>`)}
        ${UI.fold('comment', '条目名', UI.text('comment', current.comment))}
        ${UI.fold('content', '内容', UI.area('content', current.content, 8))}
        <div data-entry-macro-preview></div>
        ${UI.fold('keys', '主关键词', '<div id="keys" class="chips"></div>')}
        ${UI.fold('keys2', '次关键词', '<div id="keys2" class="chips"></div>', '选择性开启时，通常还要命中一个次关键词')}
        ${UI.fold('order', '顺序', `<input data-field="order" type="number" value="${Number(current.order) || 0}">`, '原样写入酒馆的顺序。')}
        ${UI.fold('depth', '深度', `<input data-field="depth" type="number" value="${Number(current.depth ?? 4)}">`, '指定深度时使用')}
        ${UI.fold('position', '位置', `<select data-field="position">${F.POSITIONS.map((position) => `<option value="${position.id}"${position.id === current.position ? ' selected' : ''}>${position.label}</option>`).join('')}</select>`)}
        ${UI.fold('outletName', '出口名', UI.text('outletName', current.outletName), '位置为出口时填写')}
        ${UI.fold('flags', '开关', `<label class="check"><input data-field="constant" type="checkbox" ${current.constant ? 'checked' : ''}>恒定注入</label><label class="check"><input data-field="selective" type="checkbox" ${current.selective ? 'checked' : ''}>选择性</label><label class="check"><input data-field="enabled" type="checkbox" ${current.enabled !== false ? 'checked' : ''}>启用</label><p class="help">恒定注入不看关键词。选择性勾上后，通常还要命中一个次关键词。</p>`)}
        <div class="row"><button type="button" class="btn" id="dup-entry">复制条目</button><button type="button" class="btn btn-danger" id="del-entry">删除条目</button></div>
      </div>`;
      const macroPreview=root.TAAuthoringPreview.mountEditor(editor.querySelector('[data-entry-macro-preview]'),{lib,book,entry:current});
      const savePreset=document.createElement('button');
      savePreset.type='button';savePreset.className='btn btn-small';savePreset.dataset.savePreset='entry';
      savePreset.setAttribute('aria-haspopup','dialog');savePreset.textContent=UI.t('存为预设');
      savePreset.onclick=()=>root.TAAuthoringPresetsPanel.saveEntry(book,current);
      editor.querySelector('.ws-editor-heading .row').prepend(savePreset);
      const impact=document.createElement('button');
      impact.type='button';impact.className='btn btn-small';impact.dataset.impactOpen='entry';impact.dataset.currentLibrary='';
      impact.textContent=UI.t('impact.open');impact.onclick=()=>root.TAEntryImpactPanel.open(book.id,current.id);
      editor.querySelector('.ws-editor-heading .row').prepend(impact);
      root.TAEditorCopilotPanel.mount(editor.querySelector('.ws-editor-heading .row'),true);
      root.TALinkedReviewPanel.mount(editor.querySelector('.ws-editor-heading .row'),book,current,loreUndo);
      root.TAStoryEditor.mount(editor.querySelector('[data-story-editor]'), {
        book, entry:current,
        onChange(nextRule,expected) {
          const live = Store.byId(UI.state.lib.worldBooks,book.id);
          if(current.locked===true)throw Error('只读锁已开启');
          if (live !== book || Store.byId(live.entries,current.id) !== current ||
              !Store.sameValue(current.stExtensions?.quilvori_story,expected)) throw new Error('story.changed');
          const before = current.stExtensions, after = {...before};
          if (nextRule) after.quilvori_story = nextRule;
          else delete after.quilvori_story;
          const value = Object.keys(after).length ? after : undefined;
          if (Store.sameValue(before,value)) return;
          undo.edited(loreUndo,current,[{group:'stExtensions',key:'quilvori_story',before:expected,
            after:nextRule ?? undefined,keepEmpty:!!before && !Object.keys(before).length}]);
          if (value) current.stExtensions = value;
          else delete current.stExtensions;
          UI.markDirty('worldBooks',book.id); refreshContext();
        },
      });
      editor.querySelector('[data-act="ai-edit-entry"]').onclick = () =>
        root.NIJANStudio.openFor({kind:'world', bookId:book.id, entryId:current.id, useLinkedCard:true});
      editor.querySelector('#lore-ai-edit').onclick = () => root.NIJANStudio.openFor({ kind: 'world', bookId: book.id, entryId: current.id });
      editor.querySelector('#lore-ai-organize').onclick = () => root.NIJANOrganizePanel.open({ kind: 'world', bookId: book.id, entryId: current.id });
      // Blueprint groups can be authored labels outside the organizer's
      // fixed categories. Keep the current spelling and never translate it.
      if(current.category && !Object.hasOwn(root.NIJANOrganize.CATEGORIES,current.category)){
        const custom=new Option(current.category,current.category,true,true);
        custom.dataset.noTranslate='';
        editor.querySelector('[data-field=category]').add(custom);
      }
      UI.mountFolds(editor, 'lore');
      UI.bindFields(editor, current, (key,after,before,control) => {
        if (key==='content') macroPreview.refresh();
        const group=control.tagName==='TEXTAREA' || ['text','number'].includes(control.type);
        typing=key==='enabled'?enableEntry(current,after,before):undo.edited(loreUndo,current,[{key,before,after}],group?typing:undefined);
        if (key === 'comment') {
          const title = stage.querySelector(`.entry[data-id="${CSS.escape(current.id)}"] b`);
          if (title) title.textContent = current.comment || '未命名';
        }
        if (key === 'position' || key === 'enabled' || key === 'constant' || key === 'category') UI.renderStage();
      },['worldBooks',book.id]);
      const chipChange=key=>before=>{
        undo.edited(loreUndo,current,[{key,before,after:current[key]}]);refreshContext();
      };
      mountChips(editor.querySelector('#keys'), current.keys, '主关键词', chipChange('keys'),['worldBooks',book.id]);
      mountChips(editor.querySelector('#keys2'), current.secondaryKeys, '次关键词', chipChange('secondaryKeys'),['worldBooks',book.id]);
      root.TAWorkLocks.mountEntry(editor,book,current);
      UI.mountLengths(editor);
      if (root.TAI18n) root.TAI18n.localize(editor);
      editor.querySelector('#dup-entry').onclick = () => {
        const copy = structuredClone(current);
        copy.id = Store.uid('lore');
        copy.stUid = F.nextEntryUid(book.entries);
        if (root.TAStoryRules.rule(copy)) copy.stExtensions.quilvori_story.id = Store.uid('story');
        delete copy.graphSource;
        // A duplicate is author-owned. Leave its unrelated provenance and extensions intact.
        if (copy.workSource?.stickerPackId!=null) {
          delete copy.workSource.stickerPackId;
          delete copy.workSource.stickerPaused;
        }
        if (copy.workSource?.statusBar===true) {
          delete copy.workSource.statusBar;
          delete copy.workSource.characterId;
          delete copy.workSource.bookId;
          if (!Object.keys(copy.workSource).length) delete copy.workSource;
        }
        copy.comment = `${current.comment || '条目'} 的副本`;
        book.entries.unshift(copy);
        undo.added(loreUndo,copy);
        UI.state.sel.entry = copy.id;
        UI.markDirty('worldBooks',book.id);
        root.TASearch.open({kind:'entry',id:copy.id,parentId:book.id,field:'content'});
      };
      editor.querySelector('#del-entry').onclick = async () => {
        try{
          const stillSelected=()=>UI.state.route==='lore' && Store.sameId(UI.state.sel.book,book.id) && Store.sameId(UI.state.sel.entry,current.id);
          const removed=await root.TAEntryImpactActions.run(library=>{
            const live=Store.byId(library.worldBooks,book.id), entry=Store.byId(live?.entries,current.id);
            if(!entry || !stillSelected())throw new Error('资料库已变化，请重新打开。');
            const afterBook={...live,entries:live.entries.filter(row=>row!==entry)};
            return {book:live,afterBook,entryIds:[entry.id],kind:'btn-danger',title:UI.t('删除条目'),
              body:UI.t('lore.deleteEntryReview',{entry:entry.comment || UI.t('未命名'),book:live.name || UI.t('未命名')}),
              blockedMessage:'lore.entryInUse',apply:async candidate=>{
                if(!stillSelected())throw new Error('资料库已变化，请重新打开。');
                await UI.commitLibrary(candidate,[],false,null,{scopes:[['worldBooks',live.id]]});
                undo.removed(loreUndo,live.entries,entry);
              }};
          });
          if(removed)UI.openAddress(root.TASearch.href({kind:'book',id:book.id,selectOnly:true}));
        }catch(error){UI.toast(UI.t(error.message),{kind:'warning'});}
      };
    }
    const openEntryField = (id,field) => {
      const target = Store.byId(book.entries,id);
      if (!target) return;
      UI.state.sel.entry = target.id; UI.state.openFold.lore = field;
      const addressField=Object.hasOwn(root.TASearch.types.entry.fields,field)?field:'content';
      UI.setAddress(root.TASearch.href({kind:'entry',id,parentId:book.id,field:addressField}));
      if (!root.TAContext.matchesEntry(target,UI.state.query)) {
        UI.state.loreFilter = ''; UI.show('lore');
        root.TAContextPanel.focusField(stage.querySelector('#lore-editor'),field);
        return;
      }
      directory.reveal(target.id); paintEditor();
      root.TAContextPanel.focusField(editor,field);
    };
    const applyKeywordSuggestion = async (id,keys) => {
      const lib = UI.state.lib, edited = structuredClone(book);
      const entry = Store.byId(edited.entries,id);
      if (!entry?.constant || !keys.length) return;
      if(entry.locked===true){UI.toast(UI.t('已锁定，点击解锁后手改'),{kind:'warning'});return;}
      const oldKeys=entry.keys,oldConstant=entry.constant;
      entry.keys = keys; entry.constant = false;
      const next = {...lib,worldBooks:lib.worldBooks.map(row=>Store.sameId(row.id,book.id) ? edited : row)};
      await root.TAHistory.commitWorks(next,[['worldBooks',book]],{reason:'关键词调整前',scopes:[['worldBooks',book.id]]});
      undo.edited(loreUndo,entry,[{key:'keys',before:oldKeys,after:entry.keys},{key:'constant',before:oldConstant,after:entry.constant}]);
      UI.renderStage();
    };
    const refreshContext = root.TAContextPanel.mountWorld(stage,book,openEntryField,applyKeywordSuggestion,directory);
    stage.querySelectorAll('[data-book-field]').forEach(field => field.addEventListener('input',refreshContext));
    const refreshEntryContext = event => { if (!event.target.closest('[data-story-editor]')) refreshContext(); };
    editor.addEventListener('input',refreshEntryContext);
    editor.addEventListener('change',refreshEntryContext);
    showReading(stage.querySelector('#book-import'), UI.t('import.bookTitle'), Store.sameId(UI.state.bookImportId,book.id) ? F.explainBook(book) : null);
    stage.querySelector('#book-drop-btn').onclick = () => importBook();
    mountAiBar(stage.querySelector('#lore-ai') || stage, 'book');
    stage.querySelector('#lore-undo').onclick = () => root.TAEntryUndoPanel.apply(book.id,loreUndo);
    mountSticker(stage, book);
    mountJson(stage, 'book', book);
    paintEditor();
    root.TAAbPlaytestPanel.mountEditorSplit(stage,{
      toolbar:bookActions,
      getBook:()=>Store.byId(UI.state.lib.worldBooks,book.id),
      getCard:()=>{
        const readers=root.TAWorkRelations.readers(UI.state.lib,book.id);
        return Store.byId(readers,UI.state.sel.character) ?? readers[0] ?? null;
      },
    });
    function addBook() {
      const created = { id: Store.uid('book'), name: '新世界书', description: '', entries: [] };
      lib.worldBooks.unshift(created);
      UI.markDirty();
      root.TASearch.open({kind:'book',id:created.id,field:'name'});
    }
    async function importBook(given) {
      const file = given || await UI.pickFile('.json,application/json');
      if (!file) return;
      try {
        const {book:created} = await root.TAFolderImport.importDocument('world',file);
        UI.state.sel.book = UI.state.bookImportId = created.id;
        UI.toast(UI.t('世界书')+' · '+created.entries.length+' '+UI.t('条'),{kind:'success'});
        UI.renderStage();
      } catch (error) {
        UI.toast(error.message);
      }
    }
  }

  root.TAWorldEditor = {render:lore,createEntry:blankEntry};
})(globalThis);
