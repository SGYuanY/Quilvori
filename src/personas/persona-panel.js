/* SillyTavern identifies the player by the avatar key within a user profile. */
(function (root) {
  'use strict';

  const ui = () => root.TAUI;
  const core = () => root.TAPersonas;
  const store = () => root.TAStore;
  const tr = (key, values) => ui().t(key, values);
  const state = {profile:'default-user', query:'', page:0, lastId:null};
  const positionKeys = {0:'persona.inPrompt', 1:'persona.legacyPosition', 2:'persona.aboveNote',
    3:'persona.belowNote', 4:'persona.atDepth', 9:'persona.disabled'};
  const roleKeys = {0:'persona.systemRole', 1:'persona.userRole', 2:'persona.assistantRole'};
  const fieldKeys = {name:'persona.name', title:'persona.title', description:'persona.description', position:'persona.position',
    depth:'persona.depth', role:'persona.role', lorebook:'persona.lorebook', nativeExtras:'persona.extraFields'};
  const stale = '资料库已变化，请重新打开。';

  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (className) node.className = className;
    return node;
  }
  function authored(tag, text, className) {
    const node = element(tag,text,className);
    node.dataset.noTranslate = '';
    return node;
  }
  function label(key, control) {
    const field = element('label',null,'field');
    field.append(element('span',tr(key),'field-label'),control);
    return field;
  }
  function action(key, data, handler, primary = false) {
    const button = element('button',tr(key),'btn' + (primary ? ' btn-primary' : ''));
    button.type = 'button';
    button.dataset[data] = '';
    button.onclick = async () => {
      button.disabled = true;
      try { await handler(); }
      catch (error) { ui().toast(tr(error.code || error.message),{kind:'error'}); }
      finally { if (button.isConnected) button.disabled = false; }
    };
    return button;
  }
  function option(text, value, original = false) {
    const item = new Option(text, String(value));
    if (original) item.dataset.noTranslate = '';
    return item;
  }
  function reset() { Object.assign(state,{profile:'default-user',query:'',page:0,lastId:null}); }
  function matches(row, needle) {
    return [row.name,row.title,row.avatarKey,row.description,row.lorebook]
      .some(value => String(value || '').toLocaleLowerCase().includes(needle));
  }
  function openRow(persona) {
    ui().openAddress('personas.html#' + encodeURIComponent(persona.id));
  }
  function openProfile(profile) {
    Object.assign(state,{profile,query:'',page:0,lastId:null});
    ui().state.sel.persona = null;
    ui().openAddress('personas.html');
  }
  async function useProfile() {
    const input = element('input');
    input.type = 'text';
    input.placeholder = 'default-user';
    input.autocomplete = 'off';
    input.dataset.personaProfileName = '';
    const content = element('div');
    content.append(label('persona.profile',input));
    const answer = ui().ask({title:tr('persona.otherProfile'),body:tr('persona.profileHelp'),content,
      actions:[{id:'cancel',label:tr('取消')},{id:'use',label:tr('persona.useProfile'),kind:'btn-primary'}]});
    const use = document.querySelector('#modal-root [data-act=use]');
    use.disabled = true;
    input.oninput = () => { use.disabled = !input.value.trim(); };
    input.onkeydown = event => { if (event.key === 'Enter' && !event.isComposing && !use.disabled) use.click(); };
    if (await answer === 'use') openProfile(input.value.trim());
  }
  function showImportDiff(host, differences) {
    const format = value => value == null || value === '' ? '—' : typeof value === 'string' ? value : JSON.stringify(value,null,2);
    for (const difference of differences) {
      const block = element('div',null,'persona-difference');
      block.append(element('span',tr(fieldKeys[difference.field] || difference.field),'field-label'));
      const pair = element('div',null,'persona-diff-values');
      for (const [key,value] of [['修改前',difference.before],['修改后',difference.after]]) {
        const side = element('div');
        side.append(element('small',tr(key)),authored('pre',format(value)));
        pair.append(side);
      }
      block.append(pair);
      host.append(block);
    }
  }
  async function reviewImport(plan, library) {
    const chosen = new Set(plan.rows.filter(item => item.kind === 'new').map(item => item.key));
    const content = element('div',null,'integrity-content persona-import-review');
    const list = element('div',null,'stack');
    const pager = element('nav');
    content.append(list,pager);
    const defaultRow = store().byId(library.personas,core().defaultId(library,plan.profile));
    const canChangeDefault = plan.hasDefault && (defaultRow?.avatarKey ?? null) !== plan.defaultKey;
    const acceptDefault = element('input');
    acceptDefault.type = 'checkbox';
    acceptDefault.dataset.personaImportDefault = '';
    if (canChangeDefault) {
      const check = element('label',null,'check');
      const next = plan.rows.find(item => item.key === plan.defaultKey);
      const currentName = defaultRow ? defaultRow.name + ' · ' + defaultRow.avatarKey : tr('无');
      const nextName = next ? next.after.name + ' · ' + next.key : plan.defaultKey || tr('无');
      check.append(acceptDefault,authored('span',tr('persona.changeDefault',{from:currentName,to:nextName})));
      content.append(check);
      acceptDefault.checked = !defaultRow && chosen.has(plan.defaultKey);
    }
    let confirm;
    function update() {
      const target = plan.rows.find(item => item.key === plan.defaultKey);
      acceptDefault.disabled = !!target && target.kind === 'new' && !chosen.has(target.key);
      if (acceptDefault.disabled) acceptDefault.checked = false;
      if (confirm) confirm.disabled = !chosen.size && !(canChangeDefault && acceptDefault.checked);
    }
    acceptDefault.onchange = update;
    const page = root.TACollectionControls.mountGalleryPager(pager,{},rows => {
      list.replaceChildren();
      for (const item of rows) {
        const line = element('article',null,'persona-import-row');
        const check = element('input');
        check.type = 'checkbox';
        check.dataset.personaChoice = item.key;
        check.checked = chosen.has(item.key);
        check.disabled = item.kind === 'same';
        const name = element('label',null,'check');
        name.append(check,authored('strong',item.after.name + ' · ' + item.key));
        line.append(name,element('small',tr('persona.import.' + item.kind),'help'));
        check.onchange = () => {
          if (check.checked) chosen.add(item.key);
          else chosen.delete(item.key);
          update();
        };
        if (item.kind === 'conflict') {
          const details = element('details');
          details.append(element('summary',tr('persona.compare')));
          showImportDiff(details,item.differences);
          line.append(details);
        }
        list.append(line);
      }
    });
    page(plan.rows);
    if (!plan.rows.length) list.append(element('p',tr('persona.emptyBackup'),'help'));
    const answer = ui().ask({title:tr('persona.importReview'),body:tr('persona.intoProfile',{profile:plan.profile}),content,
      actions:[{id:'cancel',label:tr('取消')},{id:'import',label:tr('persona.importSelected'),kind:'btn-primary'}]});
    confirm = document.querySelector('#modal-root [data-act=import]');
    update();
    if (await answer !== 'import') return null;
    return {keys:[...chosen],applyDefault:canChangeDefault && acceptDefault.checked};
  }
  async function importBackup(pane, profile) {
    const file = await ui().pickFile('.json,application/json');
    if (!file || !pane.isConnected) return;
    let native;
    try { native = JSON.parse((await file.text()).replace(/^\uFEFF/,'')); }
    catch { throw new Error('persona.invalidFile'); }
    if (!pane.isConnected) return;
    const plan = core().planImport(ui().state.lib,native,profile);
    const choice = await reviewImport(plan,ui().state.lib);
    if (!choice) return;
    if (!pane.isConnected || state.profile !== profile) throw new Error(stale);
    const current = ui().state.lib;
    const result = core().applyImport(current,plan,choice.keys,choice.applyDefault,store().uid);
    await root.TAHistory.commitWorks(result.library,result.changed.map(row => ['personas',row]),
      {reason:'persona.beforeImport',recordChanges:true});
    const keys = new Set(choice.keys);
    const imported = result.library.personas.find(row => row.profile === profile && keys.has(row.avatarKey));
    if (ui().state.route === 'personas' && state.profile === profile) {
      if (imported) openRow(imported);
      else ui().renderStage();
    }
    ui().toast(keys.size ? tr('persona.imported',{count:keys.size}) : tr('persona.defaultUpdated'),{kind:'success'});
  }
  function exportBackup(profile) {
    const data = core().backup(ui().state.lib,profile);
    const filename = 'personas_' + ui().safeName(profile) + '.json';
    ui().downloadJson(filename,data);
    ui().showExport(filename,tr('persona.restoreHelp'));
  }

  async function createPersona(profile) {
    const lib = ui().state.lib;
    const row = core().create(profile,store().uid);
    row.name = tr('persona.untitled');
    await ui().commitLibrary({...lib,personas:[...lib.personas,row]});
    if (ui().state.route === 'personas' && state.profile === profile) {
      state.query = '';
      openRow(row);
      const field = document.querySelector('#persona-form [data-field=name]');
      field?.focus();field?.select();
    }
  }

  function mountLibrary(pane, header, shelf, profile, rows, selected) {
    const title = element('div',null,'persona-intro');
    title.append(element('p',tr('persona.intro')));
    const profiles = element('select');
    profiles.dataset.personaProfile = '';
    profiles.dataset.noTranslate = '';
    const names = new Set(['default-user',...ui().state.lib.personas.map(row => row.profile),profile]);
    for (const name of [...names].sort((a,b) => a.localeCompare(b))) profiles.add(option(name,name,true));
    profiles.value = profile;
    profiles.onchange = () => openProfile(profiles.value);
    const tools = element('div',null,'row persona-toolbar');
    tools.append(label('persona.profile',profiles),action('persona.otherProfile','personaOtherProfile',useProfile),
      action('persona.import','personaImport',() => importBackup(pane,profile)));
    const download = action('persona.export','personaExport',() => exportBackup(profile));
    download.disabled = !rows.length;
    tools.append(download);
    header.append(title,tools);

    const shelfHead = element('div',null,'persona-shelf-heading');
    const add = action('persona.new','personaNew',() => createPersona(profile),true);
    shelfHead.append(element('h2',tr('persona.identities')),add);
    const search = element('input');
    search.type = 'search';search.autocomplete = 'off';
    search.value = state.query;search.dataset.personaSearch = '';
    const list = element('div',null,'persona-list');
    list.dataset.personaList = '';
    const pager = element('nav');
    shelf.append(shelfHead,label('persona.search',search),list,pager);
    const page = root.TACollectionControls.mountGalleryPager(pager,state,visible => {
      list.replaceChildren();
      if (!visible.length) list.append(element('p',tr(rows.length ? '没有找到匹配的内容' : 'persona.empty'),'help'));
      for (const row of visible) {
        const pick = element('button',null,'persona-pick');
        pick.type = 'button'; pick.dataset.personaOpen = String(row.id);
        pick.setAttribute('aria-current',row === selected ? 'true' : 'false');
        pick.append(authored('strong',row.name || tr('未命名')),authored('small',row.avatarKey));
        if (store().sameId(row.id,core().defaultId(ui().state.lib,profile))) pick.append(element('small',tr('persona.default')));
        pick.onclick = () => openRow(row);
        list.append(pick);
      }
    });
    function filter(reset, reveal) {
      const needle = search.value.trim().toLocaleLowerCase();
      state.query = search.value;
      const visible = needle ? rows.filter(row => matches(row,needle)) : rows;
      page(visible,reset,reveal ? selected : undefined);
    }
    search.oninput = () => filter(true);
    filter(false,true);
    return () => filter(false);
  }

  function textField(row, key, multiline = false) {
    const input = element(multiline ? 'textarea' : 'input');
    if (multiline) input.rows = 6;
    else input.type = 'text';
    input.dataset.field = key;input.dataset.noTranslate = '';
    input.value = row[key] || '';
    return input;
  }
  function enumField(key, value, choices) {
    const select = element('select');
    select.dataset.field = key;
    for (const [number,title] of Object.entries(choices)) {
      if (key === 'position' && number === '1' && Number(value) !== 1) continue;
      select.add(option(tr(title),number));
    }
    select.value = String(value);
    return select;
  }
  function mountPortrait(controls, row, live, repaint) {
    const upload = action('persona.importPortrait','personaPortraitImport',async () => {
      const avatarId = live().avatarAssetId;
      const file = await ui().pickFile('image/*');
      if (!file) return;
      const {png} = await root.TAPortraitImage.read(file);
      const asset = await root.TACardPortraits.makeAsset(store().uid('asset'),file.name,png);
      if (!controls.isConnected || live().avatarAssetId !== avatarId) throw new Error(stale);
      const lib = ui().state.lib, current = live();
      const revised = {...current,avatarAssetId:asset.id};
      await root.TAHistory.commitWorks({...lib,assets:[...lib.assets,asset],
        personas:lib.personas.map(persona => persona === current ? revised : persona)},[['personas',current]],
        {reason:'更换头像前',recordChanges:true});
      if (ui().state.route === 'personas') ui().renderStage();
    });
    const save = action('persona.exportPortrait','personaPortraitExport',async () => {
      const current = live();
      const image = ui().assetById(current.avatarAssetId);
      const {png} = await root.TAPortraitImage.read(image?.dataUrl || '');
      const suffix = current.avatarKey.lastIndexOf('.');
      const filename = (suffix > 0 ? current.avatarKey.slice(0,suffix) : current.avatarKey) + '.png';
      ui().downloadBlob(filename,new Blob([png],{type:'image/png'}));
      ui().showExport(filename,tr('persona.portraitHelp'));
    });
    const remove = action('persona.detachPortrait','personaPortraitDetach',() => {
      const current = live();
      current.avatarAssetId = null;
      ui().markDirty('personas',current.id);
      ui().renderStage();
    });
    save.disabled = remove.disabled = !ui().assetById(row.avatarAssetId)?.dataUrl;
    controls.append(upload,save);
    if (!remove.disabled) controls.append(remove);
    repaint();
  }

  function mountEditor(host, row, refreshList) {
    const lib = ui().state.lib;
    const live = () => {
      const current = store().byId(ui().state.lib.personas,row.id);
      if (!current || current.profile !== row.profile || current.avatarKey !== row.avatarKey ||
          !store().sameId(ui().state.sel.persona,row.id)) throw new Error(stale);
      return current;
    };
    const preview = element('section',null,'paper persona-preview');
    preview.dataset.personaPreview = '';
    const face = element('div',null,'persona-portrait');
    const reading = element('div',null,'persona-reading');
    const title = authored('h2'),subtitle = authored('p'),description = authored('p',null,'persona-preview-description');
    const identity = authored('small',row.profile + ' / ' + row.avatarKey);
    reading.append(element('small',tr('persona.asPlayer'),'field-label'),title,subtitle,description,identity);
    preview.append(face,reading);
    const settings = element('section',null,'paper stack persona-form');
    settings.id = 'persona-form';

    const basics = element('div',null,'persona-fields');
    const name = textField(row,'name'), designation = textField(row,'title');
    name.required = true;
    basics.append(label('persona.name',name),label('persona.title',designation));
    const bio = textField(row,'description',true);
    const book = element('select');
    book.dataset.field = 'worldBookId';book.dataset.noTranslate = '';
    book.add(option(tr('persona.byBookName'),''));
    const duplicates = root.TAWorkRelations.duplicateNames(lib.worldBooks);
    for (const item of lib.worldBooks) book.add(option(root.TAWorkPage.itemLabel(item,duplicates),item.id,true));
    book.value = row.worldBookId == null ? '' : String(row.worldBookId);
    const external = textField(row,'lorebook');
    external.value = core().native(row,lib).descriptor.lorebook || '';
    external.readOnly = !!store().byId(lib.worldBooks,row.worldBookId);
    const bindings = element('div',null,'persona-fields');
    bindings.append(label('关联世界书',book),label('persona.lorebook',external));
    const insertion = element('div',null,'persona-fields persona-insertion');
    const position = enumField('position',row.position,positionKeys);
    const depth = element('input');
    depth.type = 'number';depth.min = '0';depth.max = '9999';depth.step = '1';
    depth.dataset.field = 'depth';depth.value = String(row.depth);
    const role = enumField('role',row.role,roleKeys);
    const depthGroup = label('persona.depth',depth),roleGroup = label('persona.role',role);
    insertion.append(label('persona.position',position),depthGroup,roleGroup);
    const footer = element('div',null,'row persona-editor-actions');
    const asDefault = element('input');asDefault.type='checkbox';asDefault.dataset.personaDefault='';
    asDefault.checked = store().sameId(core().defaultId(lib,row.profile),row.id);
    asDefault.onchange = async () => {
      const next = {...ui().state.lib,settings:structuredClone(ui().state.lib.settings)};
      const selected = asDefault.checked;
      asDefault.disabled = true;
      try {
        core().setDefault(next,row.profile,selected ? row.id : null);
        await ui().commitLibrary(next,[],false,null,{scopes:[['settings']]});
        if (ui().state.route === 'personas') ui().renderStage();
        ui().toast(tr(selected ? 'persona.defaultExported' : 'persona.defaultCleared'),{kind:'success'});
      } catch (error) {
        asDefault.checked = store().sameId(core().defaultId(ui().state.lib,row.profile),row.id);
        ui().toast(tr(error.message),{kind:'error'});
      } finally { asDefault.disabled=false; }
    };
    const defaultLabel = element('label',null,'check');defaultLabel.append(asDefault,element('span',tr('persona.default')));
    const del = action('删除','personaDelete',async () => {
      await root.TAIntegrityPanel.remove('personas',live(),'persona.deleteHelp');
      if (ui().state.route === 'personas' && !store().byId(ui().state.lib.personas,row.id)) openProfile(row.profile);
    });
    footer.append(defaultLabel,del);
    const portraitTools = element('div',null,'row persona-toolbar');
    settings.append(basics,label('persona.description',bio),bindings,insertion,portraitTools,footer);
    host.append(preview,settings);

    let shownPortrait;
    function paint() {
      const current = live();
      title.textContent = current.name || tr('未命名');
      subtitle.textContent = current.title;subtitle.hidden = !current.title;
      description.textContent = String(current.description || '').replace(/\{\{user\}\}/gi,() => current.name);
      description.hidden = !description.textContent;
      const asset = ui().assetById(current.avatarAssetId);
      const url = asset?.dataUrl ? ui().imageUrl(asset) : '';
      const portrait = url || [...String(current.name || '·').trim()][0] || '·';
      if (shownPortrait !== portrait) {
        shownPortrait = portrait;
        if (url) {
          const img = element('img');img.src=url;img.alt='';
          face.replaceChildren(img);
        } else face.replaceChildren(authored('span',portrait));
      }
      depthGroup.hidden = roleGroup.hidden = current.position !== 4;
    }
    function edit(field, value) {
      const current = live();
      if (current[field] === value) return;
      current[field] = value;
      ui().markDirty('personas',current.id);
      paint();
      if (state.query || field === 'name') refreshList();
    }
    for (const input of [name,designation,bio,external]) {
      input.oninput = () => {
        if (input === name && !input.value.trim()) {
          name.setCustomValidity(tr('persona.nameRequired'));
          return;
        }
        input.setCustomValidity('');
        edit(input.dataset.field,input.value);
      };
    }
    name.onblur = () => {
      if (!name.value.trim()) { name.value=live().name;name.setCustomValidity(''); }
    };
    book.onchange = () => {
      const current = live();
      const item = store().byId(ui().state.lib.worldBooks,book.value);
      const nativeName = item?.name ?? core().native(current,ui().state.lib).descriptor.lorebook ?? '';
      if (current.lorebook !== nativeName || current.worldBookId !== (item?.id ?? null)) {
        current.lorebook = nativeName;
        current.worldBookId = item?.id ?? null;
        ui().markDirty('personas',current.id);
        if (state.query) refreshList();
      }
      external.value = nativeName;
      external.readOnly = !!item;
    };
    position.onchange = () => edit('position',Number(position.value));
    role.onchange = () => edit('role',Number(role.value));
    depth.oninput = () => { if (depth.value && depth.validity.valid) edit('depth',depth.valueAsNumber); };
    depth.onblur = () => { if (!depth.value || !depth.validity.valid) depth.value = String(live().depth); };
    mountPortrait(portraitTools,row,live,paint);
    const ai = element('div'),sync = element('div');
    ai.dataset.personaAiHost = '';sync.dataset.personaSyncHost = '';
    host.append(ai,sync);
    root.TAPersonaAI.mount(ai,row);
    root.TAPersonaSync.mount(sync,row);
    if (root.TALibraryDB.database()) root.TAHistoryPanel.mount(sync,'personas',row);
  }

  function render(stage) {
    const lib = ui().state.lib;
    const selected = store().byId(lib.personas,ui().state.sel.persona);
    if (selected && state.profile !== selected.profile) Object.assign(state,{profile:selected.profile,query:'',page:0});
    const profile = state.profile,rows = lib.personas.filter(row => row.profile === profile);
    const row = selected || store().byId(rows,core().defaultId(lib,profile)) || rows[0];
    if (row && row.id !== state.lastId && state.query && !matches(row,state.query.trim().toLocaleLowerCase())) {
      state.query = '';state.page = 0;
    }
    state.lastId = row?.id ?? null;
    ui().state.sel.persona = row?.id ?? null;
    ui().bindWork('personas',row);
    const pane = element('div',null,'persona-manager');
    pane.dataset.personaManager = '';
    const heading = element('section',null,'paper persona-heading');
    const desk = element('div',null,'persona-desk');
    const shelf = element('aside',null,'paper stack persona-shelf');
    const editor = element('div',null,'stack persona-editor');
    desk.append(shelf,editor);pane.append(heading,desk);stage.replaceChildren(pane);
    const refresh = mountLibrary(pane,heading,shelf,profile,rows,row);
    if (row) mountEditor(editor,row,refresh);
    else {
      pane.dataset.personaEmpty = 'true';
      desk.classList.add('is-empty');
      const empty = element('section',null,'paper persona-start');
      const crest = element('div',null,'persona-crest');
      crest.append(authored('span','✦ EX LIBRIS · PERSONA ✦'),authored('span',profile,'persona-profile-badge'));
      const features = element('div',null,'row persona-features');
      for (const key of ['persona.avatarCard','persona.linkBook','persona.jsonExchange']) {
        features.append(element('span',tr(key)));
      }
      const actions = element('div',null,'row persona-start-actions');
      actions.append(action('persona.new','personaStartNew',() => createPersona(profile),true),
        action('persona.import','personaStartImport',() => importBackup(pane,profile)));
      empty.append(crest,element('h2',tr('persona.start')),element('p',tr('persona.startHelp'),'help'),features,actions);
      editor.append(empty);
    }
  }
  root.TAPersonaPanel = {render,reset};
})(globalThis);
