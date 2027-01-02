(function(root) {
  'use strict';
  if (!root.document?.createElement || !root.addEventListener) return;
  const ui = () => root.TAUI;
  const tr = (key, vars) => ui().t(key, vars);
  const filters = {all:'全部消息', alerts:'错误与警告', ai:'AI 任务与思考', storage:'保存与导入导出'};
  const severities = {info:'提示', success:'成功', warning:'警告', error:'错误'};
  const statuses = {running:'接收中', received:'正在校验', validated:'已校验', received_raw:'已接收正文',
    partial:'部分内容可用', needs_input:'等待补充', cancelled:'已停止', error:'未完成'};
  const phases = {waiting:'等待接口响应', receiving:'正在接收接口数据', reasoning:'正在接收推理', writing:'正在接收正文'};
  const shell = () => document.querySelector('[data-shell="messages"]');
  let history, dialog, filter = 'all', query = '', expanded = '', frame = 0, pendingExport, original;
  const live = new Map();
  function keys(catalog=false) {
    // Image Studio already includes the active text profile, its service
    // account fields and all input headers. Catalog IDs keep their existing
    // exception for text-only routing metadata.
    const images = root.TAImageClient?.secrets?.(undefined,!catalog) || [];
    const config = root.NIJANModel?.load?.();
    if (!config) return images;
    // Catalog IDs may intentionally equal a routing header. Task text, old
    // replies, copies and diagnostic details must check every header value.
    if (root.TAModelProviders?.secrets) return [...new Set([...images,...root.TAModelProviders.secrets(config,!catalog)])];
    return [...images,config.key, config.vertexProxyKey, config.vertexServiceAccount,
      ...(config.customHeaders || []).map(header => header.value)].filter(Boolean);
  }
  function store() {
    if (!history) {
      let session;
      try { session = root.sessionStorage; } catch { /* File pages may disable storage. */ }
      history = root.TASystemMessages.create(session, keys, changed);
    }
    return history;
  }
  function origin() {
    const state = ui()?.state;
    if (!state) return {};
    const route = state.route;
    const work = state.collectionWork || (route === 'characters' ? {kind:'character', id:state.sel.character} :
      route === 'lore' ? {kind:'book', id:state.sel.book} : null);
    const item = work && root.TAStore.byId(state.lib?.[work.kind === 'character' ? 'characters' : 'worldBooks'], work.id);
    return {route, ...(item && {work:{kind:work.kind, id:item.id, name:item.name}})};
  }
  // Capture before the first await. An explicit null means this download
  // belongs to a tool or a batch, even if a work was open previously.
  function beginExport(work = origin().work) {
    const id = root.crypto?.randomUUID?.() || root.TAStore.uid('export');
    const source = work ? Object.freeze({kind:work.kind, id:work.id, name:work.name}) : null;
    return Object.freeze({id, route:ui()?.state?.route, work:source});
  }
  function record(fields) { return store().put({...origin(), ...fields}); }
  function previousSync(revision) {
    const row=revision && store().list('storage').find(item=>item.syncRevision===revision);
    return row?.syncChanges || row?.detail;
  }
  function toast(message, title, kind, options) {
    const related = options.taskId && store().list('ai').find(row => row.taskId === options.taskId);
    if (related) return store().put({...related, detail:options.detail || message,
      ...(options.event && {event:options.event,summary:message})});
    // The download event, optional export slip and this toast describe a single transfer.
    const transaction = options.transaction;
    const previous = transaction ? store().list().find(row => row.id === transaction.id)
      : options.exportFile && lastExport(options.exportFile);
    if (previous && !transaction) pendingExport = null;
    // A card toast reports just the latest step. Keep the combined slip.
    if (transaction && previous && !options.exportFile) return store().put({...previous,severity:kind});
    const alert = kind === 'error' || kind === 'warning';
    return store().put({...(previous || transaction || origin()),
      category:options.category || (alert ? 'alerts' : 'system'), severity:kind,
      event:options.event || (kind === 'error' ? '界面报错' : kind === 'warning' ? '界面警告' : '界面提示'),
      title:options.exportFile || (options.models || options.syncChanges ? '' : title), summary:message, detail:options.detail || message,
      models:options.models, model:options.model, protocol:options.protocol, syncRevision:options.syncRevision, syncChanges:options.syncChanges,
      ...(!transaction && options.work && {work:options.work}), settings:options.settings});
  }
  function lastExport(filename) {
    return pendingExport?.file === store().clean(filename,240) && pendingExport.route === ui()?.state?.route &&
      Date.now() - pendingExport.time < 5000 && store().list('storage').find(row => row.id === pendingExport.id);
  }
  function exported(filename, summary, receipt = false, transaction) {
    if (!filename) return;
    const source = transaction || origin(), file = store().clean(filename, 240);
    const previous = transaction ? store().list().find(row => row.id === transaction.id)
      : receipt && !pendingExport?.receipt && lastExport(filename);
    const event = source.work?.kind === 'character' ? '角色卡导出' : source.work?.kind === 'book' ? '世界书导出' : '文件导出';
    const row = store().put({...source, ...previous, category:'storage', severity:'info', event,
      title:file, summary:summary || file, detail:[file, summary].filter(Boolean).join('\n')});
    if (!transaction) pendingExport = {id:row.id, file, route:source.route, time:Date.now(), receipt};
  }
  document.addEventListener('tavern-export', e => exported(e.detail?.filename, '', false, e.detail?.transaction));
  root.addEventListener('nijan-task', e => {
    const task = e.detail;
    if (!task?.id) return;
    const previous = live.get(task.id);
    const credentials = previous?.credentials || keys();
    const source = previous?.row || {...origin(), ...(task.route && {route:task.route}), ...(task.work && {work:task.work})};
    if (task.status !== 'running') live.delete(task.id);
    const row = store().task(task, source, credentials);
    if (task.status === 'running') live.set(task.id, {row, credentials});
  });
  function paintBadge() {
    const button = shell();
    if (!button) return;
    const counts = store().counts(), badge = button.querySelector('[data-messages-badge]');
    button.dataset.hasError = String(counts.hasError);
    button.dataset.aiRunning = String(!!counts.running || live.size > 0);
    const label = tr('messages.unread', {count:counts.unread});
    button.setAttribute('aria-label', label);
    button.title = label;
    badge.textContent = String(counts.unread);
    badge.hidden = !counts.unread;
  }
  function changed() {
    paintBadge();
    if (dialog?.open && !frame) frame = requestAnimationFrame(() => { frame = 0; if (dialog?.open) paint(); });
  }
  function node(tag, text, cls) {
    const el = document.createElement(tag);
    if (text != null) el.textContent = text;
    if (cls) el.className = cls;
    return el;
  }
  function action(key, attr) {
    const el = node('button', tr(key), 'btn btn-small');
    el.type = 'button';
    el.setAttribute(attr, '');
    return el;
  }
  function sourceOf(row) {
    const route = ui().ROUTES.find(item => item.id === row.route);
    return [route ? tr(route.label) : row.route, row.work?.name].filter(Boolean).join(' · ');
  }
  const titleOf = row => row.taskId ? tr(row.title) : row.title;
  function taskMeta(row) {
    return [tr(statuses[row.status] || row.status), row.status === 'running' && tr(phases[row.phase] || row.phase),
      row.profileName,row.provider,row.model,row.protocol,
      row.usage && (root.NIJANModel?.usageLabel?.(row.usage) || tr('用量') + ' · ' + row.usage)].filter(Boolean).join(' · ');
  }
  const lists = new WeakMap();
  function modelList(row) {
    if (!row.models) return '';
    if (!lists.has(row)) lists.set(row,row.models.join('\n'));
    return lists.get(row);
  }
  function blocks(row) {
    if (row.models) return [['',row.detail || row.summary],['本次读取的模型 ID',modelList(row)]];
    if (row.catalogOmitted) return [['',row.detail || row.summary],['本次读取的模型 ID',tr('会话存储空间有限，请重新连接以查看模型列表。')]];
    if (row.category !== 'ai' || !row.taskId) return [['', row.detail || row.summary]];
    return [['发送范围', row.scope], ['思考过程', row.reasoning],
      ['结果与报错', [row.output, row.error, row.detail !== row.error ? row.detail : ''].filter(Boolean).join('\n')]];
  }
  function copy(row) {
    const metadata = [row.createdAt, tr(row.event), tr(severities[row.severity]), titleOf(row), sourceOf(row),
      row.taskId ? taskMeta(row) : ''].filter(Boolean).join('\n');
    if (row.models || row.catalogOmitted) {
      const ids = row.models ? store().cleanModels(row.models).join('\n') : blocks(row)[1][1];
      return ui().copyText([store().clean(metadata), store().clean(row.detail || row.summary, 2800, true),
        tr('本次读取的模型 ID'), ids].filter(Boolean).join('\n'));
    }
    const text = [metadata, ...blocks(row).flatMap(([key, body]) => [key && tr(key), body])].filter(Boolean).join('\n');
    return ui().copyText(store().clean(text, row.id===original?.id ? Number.MAX_SAFE_INTEGER : 20000));
  }
  function card(id) {
    const el = node('article', null, 'qv-message-card');
    el.dataset.messageCard = id;
    const head = node('button', null, 'qv-message-head');
    head.type = 'button'; head.dataset.messageToggle = '';
    const meta = node('span', null, 'qv-message-meta'), badge = node('span', null, 'qv-message-type');
    const time = node('time'), source = node('span'), title = node('strong'), summary = node('span', null, 'qv-message-summary');
    for (const raw of [source, time, summary]) raw.dataset.noTranslate = '';
    meta.append(badge, time, source);
    head.append(meta, title, summary);
    const detail = node('div', null, 'qv-message-detail'), inner = node('div');
    detail.dataset.messageDetail = ''; detail.id = 'qv-detail-' + id;
    head.setAttribute('aria-controls', detail.id);
    detail.append(inner); el.append(head, detail);
    head.onclick = () => {
      expanded = expanded === id ? '' : id;
      if (expanded) store().mark(id);
      paint();
    };
    return el;
  }
  function paintCard(el, row) {
    const head = el.firstElementChild, detail = el.lastElementChild, inner = detail.firstElementChild;
    const [meta, title, summary] = head.children, [badge, time, source] = meta.children;
    const set = (el, text) => { if (el.textContent !== text) el.textContent = text; };
    const open = row.id === expanded;
    el.dataset.severity = row.severity; el.dataset.unread = String(!row.read);
    el.dataset.running = String(row.status === 'running'); el.dataset.expanded = String(open);
    head.setAttribute('aria-expanded', String(open)); detail.inert = !open;
    detail.setAttribute('aria-hidden', String(!open));
    set(badge, tr(severities[row.severity]));
    time.dateTime = row.createdAt;
    set(time, new Date(row.createdAt).toLocaleString(root.TAI18n.prefs.lang));
    set(source, sourceOf(row)); set(title, tr(row.event)); set(summary, row.summary);
    if (!open) return;
    if (!inner.childElementCount) {
      const caption = node('p', null, 'qv-message-caption'), metadata = node('p', null, 'help');
      caption.dataset.noTranslate = ''; metadata.dataset.noTranslate = '';
      inner.append(caption, metadata);
      for (const [key] of blocks(row)) {
        if (key) inner.append(node('h4', tr(key)));
        const pre = node('pre'); pre.dataset.noTranslate = ''; pre.dataset.messageText = key;
        if (key === '本次读取的模型 ID') {
          // One text node in the existing scrollable detail pane, independent of catalog size.
          pre.dataset.messageModels = ''; pre.tabIndex = 0;
          pre.setAttribute('role','region'); pre.setAttribute('aria-label',tr(key));
        }
        inner.append(pre);
      }
      const buttons = node('div', null, 'row');
      buttons.append(action('复制详情', 'data-copy-message'), action('定位作品', 'data-message-work'),
        action('打开模型设置', 'data-message-settings'),action('暂停底层预设','data-message-base-pause'),
        action('去检查冲突块','data-message-base-check'));
      inner.append(buttons);
    }
    set(inner.children[0], titleOf(row)); set(inner.children[1], row.taskId ? taskMeta(row) : '');
    const parts = blocks(row);
    inner.querySelectorAll('pre').forEach((pre, i) => set(pre, parts[i][1] || tr('尚无内容')));
    inner.querySelector('[data-copy-message]').onclick = () => copy(row);
    const work = inner.querySelector('[data-message-work]');
    work.hidden = !row.work;
    work.onclick = () => {
      const item = root.TAStore.byId(ui().state.lib[row.work.kind === 'character' ? 'characters' : 'worldBooks'], row.work.id);
      close();
      if (item) ui().openAddress(root.TAWorkPage.href(row.work.kind, item.id));
      else ui().toast(tr('资料库已变化，请重新打开。'), {kind:'warning'});
    };
    const pause=inner.querySelector('[data-message-base-pause]'),inspect=inner.querySelector('[data-message-base-check]');
    const base=row.severity==='error' && ['invalid-output','budget-exceeded','budget-uncertain'].includes(row.errorCode)
      && row.basePreset;
    pause.hidden=inspect.hidden=!base;
    if(base){
      pause.disabled=!root.TAAuthoringPreset?.bindingFor(ui().state.lib,base.profileId)?.enabled;
      pause.onclick=()=>{if(root.TAAuthoringPresetPanel.pauseBinding(base.profileId,base.name))pause.disabled=true;};
      inspect.onclick=()=>{close();root.TAAuthoringPresetPanel.openSettings(base.profileId);};
    }
    const settings = inner.querySelector('[data-message-settings]'); settings.hidden = !row.settings;
    settings.onclick = () => {
      close();
      const reasoning=row.emptyReason==='reasoning';
      const target=reasoning && root.NIJANModel?.history?.().find(task=>task.id===row.taskId);
      ui().openSettings({returnFocus:shell,...(reasoning && {focus:'set-reasoning',profileId:target?.profileId})});
    };
  }
  function paint() {
    const counts = store().counts();
    const temporary=original && !store().list('ai').some(row=>row.id===original.id);
    if (temporary) { counts.all++; counts.ai++; counts.alerts++; }
    for (const tab of dialog.querySelectorAll('[data-message-filter]')) {
      const key = tab.dataset.messageFilter;
      tab.setAttribute('aria-pressed', String(key === filter));
      tab.lastElementChild.textContent = String(counts[key]);
    }
    const list = dialog.querySelector('[data-message-list]');
    const needle = query.trim().toLocaleLowerCase();
    const messages = store().list(filter);
    // A draft may outlive its clipped message. Show its redacted reply for this
    // dialog only, without recreating cleared history or raising storage limits.
    if (original && (filter==='all' || filter==='ai' || filter==='alerts' && ['warning','error'].includes(original.severity))) {
      const index=messages.findIndex(row=>row.id===original.id);
      if (index<0) messages.unshift(original);
      else messages[index]={...messages[index],output:original.output};
    }
    const rows = messages.filter(row => !needle || [tr(row.event), titleOf(row), sourceOf(row),
      row.summary,row.detail,row.scope,row.reasoning,row.output,row.error,row.profileName,row.provider,row.model,row.protocol,
      modelList(row)].join('\n').toLocaleLowerCase().includes(needle));
    const existing = new Map([...list.children].map(el => [el.dataset.messageCard, el]));
    rows.forEach((row, i) => {
      const el = existing.get(row.id) || card(row.id);
      existing.delete(row.id);
      if (el !== list.children[i]) list.insertBefore(el, list.children[i] || null);
      paintCard(el, row);
      if (row.id === expanded && !row.read) store().mark(row.id);
    });
    existing.forEach(el => el.remove());
    dialog.querySelector('[data-messages-empty]').hidden = !!rows.length;
    dialog.querySelector('[data-messages-read]').disabled = !counts.unread;
    dialog.querySelector('[data-messages-clear]').disabled = !counts[filter];
  }
  function close() { if (dialog?.open) dialog.close(); }
  function open(id) {
    original = null;
    if (id && typeof id==='object' && typeof id.output==='string' && id.taskId) {
      const taskId=store().clean(id.taskId,120);
      const row=store().list('ai').find(item=>item.taskId===taskId) ||
        root.TASystemMessages.create(undefined,keys).task({id:taskId,label:'原始结果（排查用）',
          output:id.output,status:id.status==='error'?'error':'partial'});
      original={...row,read:true,output:store().clean(id.output,Number.MAX_SAFE_INTEGER)};
      id=row.id;
    }
    const active = !id && [...live.values()].at(-1)?.row;
    if (active && !store().list('ai').some(row => row.id === active.id)) store().put(active);
    const running = !id && (active?.id || store().counts().running);
    filter = running ? 'ai' : 'all'; query = ''; expanded = id || running || '';
    if (!dialog?.open) {
      // A previous native close event may still be queued when the next task opens the center.
      dialog?.remove();
      const previous = document.activeElement, panel = node('dialog', null, 'qv-message-center');
      dialog = panel; panel.dataset.messageCenter = ''; panel.setAttribute('aria-labelledby', 'qv-messages-title');
      const header = node('header'), heading = node('h2', tr('系统消息中心'));
      heading.id = 'qv-messages-title';
      const dismiss = action('关闭', 'data-messages-close'); dismiss.onclick = close;
      header.append(heading, dismiss);
      const tabs = node('div', null, 'qv-message-filters'); tabs.setAttribute('role','group');
      tabs.setAttribute('aria-label',tr('系统消息中心'));
      for (const [key, label] of Object.entries(filters)) {
        const button = action(label, 'data-message-filter'); button.dataset.messageFilter = key;
        button.append(node('small'));
        button.onclick = () => { filter = key; expanded = ''; paint(); };
        tabs.append(button);
      }
      const toolbar = node('div', null, 'qv-message-toolbar'), search = node('input');
      search.type = 'search'; search.dataset.messageSearch = ''; search.placeholder = tr('搜索消息');
      search.setAttribute('aria-label', tr('搜索消息'));
      search.oninput = () => { query = search.value; paint(); };
      const read = action('全部已读', 'data-messages-read'), clear = action('清空当前分类', 'data-messages-clear');
      read.onclick = () => { store().mark(); paint(); };
      clear.onclick = () => { original=null; store().clear(filter); expanded = ''; paint(); };
      toolbar.append(search, read, clear);
      const list = node('div', null, 'qv-message-list'); list.dataset.messageList = '';
      const empty = node('p', tr('没有符合条件的消息。'), 'help'); empty.dataset.messagesEmpty = '';
      panel.append(header, tabs, toolbar, list, empty); document.body.append(panel);
      panel.onclose = () => {
        panel.remove();
        if (dialog !== panel) return;
        dialog = null; original = null;
        if (!document.querySelector('#modal-root.show') || !document.activeElement?.closest('#modal-root'))
          (previous?.isConnected && !previous.closest('.toast, [inert]') && previous !== document.body ? previous : shell())?.focus();
      };
      panel.showModal();
    }
    dialog.querySelector('[data-message-search]').value = '';
    if (expanded) store().mark(expanded);
    paint();
    const target = [...dialog.querySelectorAll('[data-message-card]')].find(el => el.dataset.messageCard === expanded);
    const output=original && target?.querySelector('[data-message-text="结果与报错"]');
    if (output) {
      output.tabIndex=0;
      output.setAttribute('aria-label',tr('结果与报错'));
      output.focus({preventScroll:true});
      output.scrollIntoView({block:'center'});
    } else if (target) { target.firstElementChild.focus({preventScroll:true}); target.scrollIntoView({block:'nearest'}); }
    else dialog.querySelector('[data-message-search]').focus();
  }
  root.TASystemMessagePanel = {open, toast, beginExport, exported, previousSync, record, paintBadge, clean:value => store().clean(value, Number.MAX_SAFE_INTEGER)};
})(globalThis);
