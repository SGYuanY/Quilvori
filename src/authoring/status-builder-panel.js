(function(root) {
  'use strict';
  const builder = root.TAStatusBuilder;
  const t = (key,vars) => root.TAUI.t(key,vars);
  const text = key => root.TAUI.esc(t(key));
  const sources = {promptRule:'输出格式提示词',greetingBlock:'初始状态块',findRegex:'正则查找式',replaceString:'正则替换式'};
  let draft;
  function address(cardId) {
    return 'regex.html?tool=status-builder'+(cardId == null || cardId === '' ? '' : '&card='+encodeURIComponent(cardId));
  }
  function options(choices,selected) {
    return Object.entries(choices).map(([key,label]) => `<option value="${key}" ${key === selected ? 'selected' : ''}>${text(label)}</option>`).join('');
  }
  function field(label,control) {
    return `<label class="field"><span class="field-label">${text(label)}</span>${control}</label>`;
  }
  function check(key,label,checked) {
    return `<label class="check"><input type="checkbox" data-sb-choice="${key}" ${checked ? 'checked' : ''}><span>${text(label)}</span></label>`;
  }
  function append(original,addition) {
    return original ? original+'\n\n'+addition : addition;
  }

  function mount(host,{cardId=null}={}) {
    const ui = root.TAUI, store = root.TAStore, esc = ui.esc;
    draft ??= {spec:builder.createPreset('romance',t),preset:'romance',destination:'post_history_instructions',
      rule:false,greeting:false,script:false,embed:false,kind:'text',receipt:null,notice:''};
    const labels = {post_history_instructions:'历史后指令',system_prompt:'系统提示词'};
    host.innerHTML = `<section class="status-builder" data-status-builder>
      <header class="sb-heading"><h2>${text('状态栏工坊')}</h2><a class="btn btn-small" href="regex.html" data-sb-back>${text('返回正则脚本')}</a></header>
      <div class="sb-columns"><div class="stack sb-editor">
        <section class="paper stack"><h3>${text('情景模板')}</h3><div class="sb-presets">${Object.entries(builder.presetNames).map(([key,label]) =>
          `<button type="button" class="btn btn-small" data-sb-preset="${key}">${text(label)}</button>`).join('')}</div>
          <div class="sb-inputs">${field('状态栏标题',`<input type="text" data-sb-title data-no-translate maxlength="${builder.limits.title}">`)}
          ${field('包裹标签名','<input type="text" data-sb-tag data-no-translate maxlength="64" spellcheck="false" dir="ltr">')}
          ${field('主题风格',`<select data-sb-theme>${options(builder.themes,draft.spec.theme)}</select>`)}
          ${field('动效',`<select data-sb-motion>${options(builder.motions,draft.spec.motion)}</select>`)}
          ${field('排版',`<select data-sb-layout>${options(builder.layouts,draft.spec.layout)}</select>`)}
          ${field('边角装饰',`<select data-sb-ornament>${options(builder.ornaments,draft.spec.ornament)}</select>`)}
          ${field('主题色（可选）',`<input type="color" data-sb-accent data-no-translate value="${esc(draft.spec.accentColor || '#83d6ca')}">`)}
          <button type="button" class="btn btn-small" data-sb-reset-accent>${text('使用皮肤默认色')}</button></div>
        </section>
        <section class="paper stack"><header class="sb-heading"><h3>${text('字段积木')}</h3><small data-sb-count></small></header>
          <ol class="sb-fields" data-sb-fields></ol><div class="sb-add">
          ${field('字段类型',`<select data-sb-kind>${options(builder.kinds,draft.kind)}</select>`)}
          <button type="button" class="btn" data-sb-add>${text('添加字段')}</button></div>
        </section>
      </div><div class="stack sb-output">
        <section class="paper stack"><h3>${text('状态栏渲染预览')}</h3>
          <div class="sb-preview-controls"><strong>${text('预览环境')}</strong>
            ${field('预览宽度',`<select data-sb-viewport><option value="desktop">${text('电脑宽')}</option><option value="phone">${text('手机宽')}</option></select>`)}
            ${field('酒馆背景',`<select data-sb-background><option value="dark">${text('深色酒馆背景')}</option><option value="light">${text('浅色酒馆背景')}</option></select>`)}</div>
          <iframe class="status-preview-frame" data-sb-frame data-no-translate title="${text('状态栏渲染预览')}" sandbox="" referrerpolicy="no-referrer"></iframe>
          <div class="row"><button type="button" class="btn" data-sb-save>${text('保存到正则脚本')}</button></div>
        </section>
        <section class="paper stack"><h3>${text('应用到角色卡')}</h3>
          ${field('角色卡',`<select data-sb-card><option value="">${text('选择目标角色卡')}</option></select>`)}
          ${check('rule','追加输出格式提示词',draft.rule)}
          ${field('提示词写入位置',`<select data-sb-destination>${options(labels,draft.destination)}</select>`)}
          ${check('greeting','在主开场白末尾追加状态块',draft.greeting)}
          ${check('script','同时保存配套正则脚本',draft.script)}
          <label class="check"><input type="checkbox" data-sb-embed ${draft.embed ? 'checked' : ''}><span>${text('同时写入角色卡内置正则（导出 PNG 自带，导入酒馆即用）')}</span></label>
          <p class="help">${text('原稿将保存在角色卡的版本历史中。')}</p>
          <button type="button" class="btn btn-primary" data-sb-apply>${text('应用到角色卡')}</button>
        </section>
        <div class="sb-feedback"><span role="status" data-sb-notice></span><div class="row" data-sb-receipt hidden>
          <button type="button" class="btn btn-small" data-sb-open>${text('打开已保存的脚本')}</button>
          <button type="button" class="btn btn-small" data-sb-undo>${text('撤销脚本保存')}</button></div></div>
          <details class="sb-source-fold"><summary>${text('查看底层代码（一般不用看）')}</summary><div class="sb-sources">${Object.entries(sources).map(([key,label]) =>
            `<details><summary>${text(label)}</summary><pre class="snippet" data-no-translate data-sb-source="${key}"></pre>
             <button type="button" class="btn btn-small" data-sb-copy="${key}" aria-label="${text('复制内容')} · ${text(label)}">${text('复制内容')}</button></details>`).join('')}</div></details>
      </div></div></section>`;
    const panel = host.querySelector('[data-status-builder]'), get = name => panel.querySelector('[data-sb-'+name+']');
    const cards = ui.state.lib.characters, duplicates = root.TAWorkRelations.duplicateNames(cards);
    const cardPick = get('card'), list = get('fields'), frame = get('frame');
    for (const card of cards) {
      const option = document.createElement('option');
      option.value = String(card.id); option.textContent = root.TAWorkPage.itemLabel(card,duplicates);
      option.dataset.noTranslate = ''; cardPick.add(option);
    }
    cardPick.value = String(store.byId(cards,cardId)?.id ?? '');
    let compiled, pending = false;
    const environment = () => {
      frame.dataset.viewport = get('viewport').value;
      const doc = root.TAStatusPreview.srcdoc(compiled.sampleRendered,{background:get('background').value,motion:document.documentElement.dataset.motion});
      if (frame.srcdoc !== doc) frame.srcdoc = doc;
    };
    function refreshOutput() {
      compiled = builder.compileStatusBar(draft.spec,t);
      environment();
      for (const node of panel.querySelectorAll('[data-sb-source]')) {
        const key = node.dataset.sbSource;
        node.textContent = compiled[key] ?? compiled.regexScript[key];
      }
    }
    function refreshActions() {
      get('destination').disabled = !draft.rule;
      get('apply').disabled = pending || !store.byId(ui.state.lib.characters,cardPick.value) || !(draft.rule || draft.greeting || draft.embed);
      get('save').disabled = pending;
      get('receipt').hidden = !draft.receipt || !store.byId(ui.state.lib.regexScripts,draft.receipt.id);
      get('notice').textContent = draft.notice ? t(draft.notice) : '';
    }
    function renderFields() {
      const fields = draft.spec.fields;
      const input = (key,value,type='text') => {
        const bounds = type === 'number' ? 'step="any"' : 'maxlength="'+builder.limits[key]+'"';
        return `<input data-sb-field="${key}" data-no-translate type="${type}" ${bounds} value="${esc(value)}">`;
      };
      list.innerHTML = fields.map((item,i) => `<li class="sb-field" data-sb-row="${i}">
        <div class="sb-heading"><strong>${text(builder.kinds[item.type])}</strong><div class="sb-order">
          ${[['up','上移',i === 0],['down','下移',i === fields.length-1],['remove','删除',false]].map(([action,label,disabled]) =>
            `<button type="button" class="btn btn-small" data-sb-move="${action}" ${disabled ? 'disabled' : ''}>${text(label)}</button>`).join('')}
        </div></div><div class="sb-inputs">${field('字段标签',input('label',item.label))}
          ${field('示例值',input('value',item.value,item.type === 'meter' ? 'number' : 'text'))}
          ${item.type === 'meter' ? field('下限',input('min',item.min,'number'))+field('上限',input('max',item.max,'number')) : ''}
        </div></li>`).join('');
      get('add').disabled = fields.length >= builder.maxFields;
      get('count').textContent = t('statusBuilder.fieldCount',{used:fields.length,limit:builder.maxFields});
    }
    function syncPreset() {
      for (const button of panel.querySelectorAll('[data-sb-preset]')) button.setAttribute('aria-pressed',String(button.dataset.sbPreset === draft.preset));
      get('title').value = draft.spec.title; get('tag').value = draft.spec.tagName; get('theme').value = draft.spec.theme;
      get('motion').value = draft.spec.motion || 'none'; get('layout').value = draft.spec.layout || 'single';
      get('ornament').value = draft.spec.ornament || 'none'; get('accent').value = draft.spec.accentColor || '#83d6ca';
      renderFields(); refreshOutput();
    }
    function edited() {
      draft.preset = null;
      for (const button of panel.querySelectorAll('[data-sb-preset]')) button.setAttribute('aria-pressed','false');
      refreshOutput();
    }
    panel.querySelectorAll('[data-sb-preset]').forEach(button => {
      button.onclick = () => {
        draft.preset = button.dataset.sbPreset; draft.spec = builder.createPreset(draft.preset,t); draft.embedId=null; syncPreset();
      };
    });
    get('theme').onchange = event => {
      draft.spec.theme = event.target.value;
      if (draft.spec.theme === 'bento' && !draft.spec.layout) get('layout').value = draft.spec.layout = 'double';
      edited();
    };
    get('motion').onchange = event => { draft.spec.motion = event.target.value; edited(); };
    get('layout').onchange = event => { draft.spec.layout = event.target.value; edited(); };
    get('ornament').onchange = event => { draft.spec.ornament = event.target.value; edited(); };
    get('accent').oninput = event => { draft.spec.accentColor = event.target.value; edited(); };
    get('viewport').onchange = environment;
    get('background').onchange = environment;
    const motionObserver=new MutationObserver(()=>{
      if(frame.isConnected)environment();else motionObserver.disconnect();
    });
    motionObserver.observe(document.documentElement,{attributes:true,attributeFilter:['data-motion']});
    const unmount=new MutationObserver(()=>{
      if(panel.isConnected)return;
      unmount.disconnect();motionObserver.disconnect();
    });
    unmount.observe(host,{childList:true});
    get('reset-accent').onclick = () => { delete draft.spec.accentColor; get('accent').value='#83d6ca'; edited(); };
    get('title').oninput = event => { draft.spec.title = event.target.value; edited(); };
    get('tag').oninput = event => { draft.spec.tagName = event.target.value; edited(); };
    get('tag').onblur = () => { get('tag').value = draft.spec.tagName = builder.normalizeTagName(draft.spec.tagName); };
    get('kind').onchange = event => { draft.kind = event.target.value; };
    get('add').onclick = () => {
      const type = draft.kind;
      if (draft.spec.fields.length >= builder.maxFields) return;
      const item = {type,label:t(builder.kinds[type]),value:''};
      if (type === 'meter') Object.assign(item,{min:0,max:100,value:50});
      draft.spec.fields.push(item); renderFields(); edited();
      list.lastElementChild.querySelector('[data-sb-field=label]').focus();
    };
    list.oninput = event => {
      const input = event.target.closest('[data-sb-field]');
      if (!input) return;
      draft.spec.fields[Number(input.closest('li').dataset.sbRow)][input.dataset.sbField] = input.value;
      edited();
    };
    list.onclick = event => {
      const button = event.target.closest('[data-sb-move]');
      if (!button) return;
      const fields = draft.spec.fields, i = Number(button.closest('li').dataset.sbRow), move = button.dataset.sbMove;
      const to = move === 'up' ? i-1 : move === 'down' ? i+1 : i;
      if (to < 0 || to >= fields.length) return;
      const [item] = fields.splice(i,1);
      if (move !== 'remove') fields.splice(to,0,item);
      renderFields(); edited();
      (list.children[Math.min(to,fields.length-1)]?.querySelector('[data-sb-field=label]') ?? get('add')).focus();
    };
    for (const button of panel.querySelectorAll('[data-sb-copy]')) {
      button.onclick = () => {
        const key = button.dataset.sbCopy;
        return ui.copyText(compiled[key] ?? compiled.regexScript[key]);
      };
    }
    cardPick.onchange = () => { ui.setAddress(address(cardPick.value)); refreshActions(); };
    get('destination').onchange = event => { draft.destination = event.target.value; };
    for (const node of panel.querySelectorAll('[data-sb-choice]')) node.onchange = () => {
      draft[node.dataset.sbChoice] = node.checked; refreshActions();
    };
    get('embed').onchange = () => { draft.embed = get('embed').checked; refreshActions(); };
    async function save(toCard) {
      const lib = ui.state.lib, card = toCard && store.byId(lib.characters,cardPick.value);
      if (pending || (toCard && (!card || !(draft.rule || draft.greeting || draft.embed)))) return;
      pending = true; refreshActions();
      try {
        const embedded = !!card && draft.embed;
        const script = {...compiled.regexScript,id:embedded ? (draft.embedId ?? store.uid('rx')) : store.uid('rx')};
        const saveScript = !toCard || draft.script;
        const next = {...lib}, targets = [];
        if (card) {
          const changed = {...(embedded ? root.TARegexWorkshop.embedInCard(card,script) : card),updatedAt:new Date().toISOString()};
          if (draft.rule) changed[draft.destination] = append(card[draft.destination],compiled.promptRule);
          if (draft.greeting) changed.first_mes = append(card.first_mes,compiled.greetingBlock);

          next.characters = lib.characters.map(row => store.sameId(row.id,card.id) ? changed : row);
          targets.push(['characters',card]);
        }
        if (saveScript) next.regexScripts = [script,...lib.regexScripts];
        await root.TAHistory.commitWorks(next,targets,{reason:'应用状态栏前',historyRequired:!!card,recordChanges:!!card,
          scopes:saveScript ? undefined : [['characters',card.id]]});
        if (saveScript) draft.receipt = structuredClone(script);
        if (embedded) {
          const attached=store.byId(next.characters,card.id).stMetadata.extensions.regex_scripts;
          draft.embedId=attached.find(row=>row?.scriptName===script.scriptName)?.id ?? script.id;
        }
        if (card) {
          draft.rule = draft.greeting = draft.script = draft.embed = false;
          for (const node of panel.querySelectorAll('[data-sb-choice]')) node.checked = false;
          get('embed').checked = false;
        }
        draft.notice = card ? (embedded ? '内置正则已写入角色卡。' : '已追加到角色卡') : '已保存新正则脚本';
        ui.toast(t(draft.notice),{kind:'success'});
      } catch (error) { ui.toast(t(error.message),{kind:'error'}); }
      finally { pending = false; refreshActions(); }
    }
    get('save').onclick = () => save(false);
    get('apply').onclick = () => save(true);
    get('open').onclick = () => {
      const script = store.byId(ui.state.lib.regexScripts,draft.receipt?.id);
      if (script) root.TASearch.open({kind:'regex',id:script.id,field:'findRegex'});
    };
    get('undo').onclick = async () => {
      if (pending || !draft.receipt) return;
      pending = true;
      try {
        const lib = ui.state.lib, live = store.byId(lib.regexScripts,draft.receipt.id);
        if (!store.sameValue(live,draft.receipt)) throw new Error('脚本或其引用已变化，请在正则列表中检查。');
        const ops = root.TALibraryActions, plan = ops.plan(lib,'regexScripts',live.id);
        if (plan.refs.length) throw new Error('脚本或其引用已变化，请在正则列表中检查。');
        const result = ops.remove(lib,plan);
        await ui.commitLibrary(result.library,[],false,null,{trash:{add:result.trash}});
        draft.receipt = null; draft.notice = '已将新脚本移入回收站';
        ui.toast(t(draft.notice),{kind:'success'});
      } catch (error) { ui.toast(t(error.message),{kind:'error'}); }
      finally { pending = false; refreshActions(); }
    };
    syncPreset(); refreshActions();
  }
  root.TAStatusBuilderPanel = {address,mount};
})(globalThis);
