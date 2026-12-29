(function(root) {
  'use strict';
  const builder = root.TAStatusBuilder, editor=root.TAStatusLiveEditor;
  const t = (key,vars) => root.TAUI.t(key,vars);
  const text = key => root.TAUI.esc(t(key));
  const sources = {promptRule:'输出格式提示词',greetingBlock:'初始状态块',findRegex:'正则查找式',replaceString:'正则替换式'};
  const identity=()=>root.TALibraryDB?.identity?.();
  let activeDraft,activeJob;
  function clear(){
    activeDraft=undefined;
    activeJob?.abort();activeJob=null;
  }
  function blank(receipt=null){
    return {spec:builder.createPreset('romance',t),preset:'romance',destination:'post_history_instructions',
      rule:false,greeting:false,script:false,embed:false,world:false,kind:'text',receipt,notice:'',identity:identity()};
  }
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
  function openSpec(spec,cardId,scriptId) {
    const status=root.TAStatusAI.validate({status:spec}).status,compiled=builder.compileStatusBar(status,t);
    activeDraft={spec:status,preset:null,kind:'text',destination:'post_history_instructions',
      identity:identity(),baseBar:structuredClone(root.TAStore.byId(root.TAUI.state.lib.characters,cardId)?.statusBar),
      rule:true,greeting:true,script:true,embed:true,world:false,dirty:true,embedId:scriptId,boundCardId:cardId,receipt:null,notice:'',
      written:{post_history_instructions:compiled.promptRule,first_mes:compiled.greetingBlock}};
    root.TAUI.openAddress(address(cardId));
  }

  function tour(panel,get) {
    const steps=[
      ['skins','挑一种皮肤，或输入一句要求让 AI 配一套。'],
      ['fields','调整字段、示例值和顺序，在预览里查看动效。'],
      ['apply','选择角色卡，勾选内置正则、提示词与开场状态块，再点击应用。'],
      ['apply','把成品带到 SillyTavern'],
    ];
    const box=get('tour'), opener=get('tour-open');
    let step=-1;
    function clear(){panel.querySelectorAll('.sb-tour-target').forEach(el=>el.classList.remove('sb-tour-target'));}
    function close(){step=-1;clear();box.hidden=true;opener.setAttribute('aria-expanded','false');opener.focus();}
    function show(index){
      clear();step=index;
      const [name,message]=steps[index], target=panel.querySelector('[data-sb-area="'+name+'"]');
      target.before(box);target.classList.add('sb-tour-target');
      if(index===0)get('ai-area').classList.add('sb-tour-target');
      if(index===1)get('frame').classList.add('sb-tour-target');
      get('tour-step').textContent=t('statusAI.step',{step:index+1});
      get('tour-text').textContent=t(message);
      get('tour-import').hidden=index!==3;get('tour-prev').disabled=index===0;
      get('tour-next').textContent=t(index===3?'完成':'下一步');box.hidden=false;
      opener.setAttribute('aria-expanded','true');box.focus();box.scrollIntoView({block:'nearest'});
    }
    opener.onclick=()=>show(0);get('tour-prev').onclick=()=>show(step-1);
    get('tour-next').onclick=()=>step===3?close():show(step+1);get('tour-skip').onclick=close;
    const escape=event=>{if(step>=0 && event.key==='Escape' && !document.querySelector('dialog[open],#modal-root.show'))close();};
    document.addEventListener('keydown',escape);
    return ()=>document.removeEventListener('keydown',escape);
  }

  function mount(host,{cardId=null}={}) {
    const ui = root.TAUI, store = root.TAStore, esc = ui.esc;
    if(activeDraft && activeDraft.identity!==identity())clear();
    activeDraft ??= blank();
    const selected=store.byId(ui.state.lib.characters,cardId);
    if(!activeDraft.dirty && (!store.sameId(cardId,activeDraft.boundCardId) || !store.sameValue(activeDraft.baseBar,selected?.statusBar))){
      const saved=editor.load(ui.state.lib,selected);
      if(saved)activeDraft={...blank(activeDraft.receipt),...saved,notice:'已载入该卡状态栏配置。'};
      else{
        // A first configuration added elsewhere also conflicts with edits to
        // an initially blank card. Remember which card had no bar on load.
        activeDraft={...blank(activeDraft.receipt),boundCardId:selected?.id,baseBar:structuredClone(selected?.statusBar)};
      }
    }
    // Callbacks from an old mount must never write through to a new draft.
    const draft=activeDraft,current=()=>draft===activeDraft && draft.identity===identity();
    const changed=card=>store.sameId(card?.id,draft.boundCardId) && !store.sameValue(card.statusBar,draft.baseBar);
    const labels = {post_history_instructions:'历史后指令',system_prompt:'系统提示词'};
    host.innerHTML = `<section class="status-builder" data-status-builder>
      <header class="sb-heading"><h2>${text('状态栏工坊')}</h2><div class="row"><button class="btn btn-small" type="button" data-sb-tour-open aria-expanded="false" aria-controls="sb-tour">${text('手把手带我做一遍')}</button><a class="btn btn-small" href="regex.html" data-sb-back>${text('返回正则脚本')}</a></div></header>
      <aside id="sb-tour" class="paper stack sb-tour" data-sb-tour tabindex="-1" hidden><strong data-sb-tour-step></strong><p data-sb-tour-text></p>
        <ol data-sb-tour-import><li>${text('打开已应用的角色卡，点击「导出 PNG」。')}</li><li>${text('在 SillyTavern 的角色管理中选择导入，打开刚保存的 PNG。')}</li></ol>
        <div class="row"><button type="button" class="btn btn-small" data-sb-tour-prev>${text('上一步')}</button><button type="button" class="btn btn-primary btn-small" data-sb-tour-next></button><button type="button" class="btn btn-small" data-sb-tour-skip>${text('跳过')}</button></div></aside>
      <div class="sb-columns"><div class="stack sb-editor">
        <section class="paper stack sb-ai" data-sb-ai-area><h3>${text('AI 一句话做状态栏成品')}</h3>
          ${field('参考角色卡',`<select data-sb-ai-card><option value="">${text('选择目标角色卡')}</option></select>`)}
          ${field('描述想要的状态栏','<textarea rows="2" maxlength="4000" data-no-translate data-sb-brief></textarea>')}
          <div class="row"><button type="button" class="btn btn-primary" data-sb-design>${text('生成状态栏')}</button>
            <button type="button" class="btn" data-sb-auto>${text('根据所选角色卡自动配一套')}</button>
            <button type="button" class="btn" data-sb-stop hidden>${text('停止')}</button>
            <button type="button" class="btn" data-sb-settings hidden>${text('打开模型设置')}</button></div>
          <p class="help" role="status" data-sb-ai-notice></p></section>
        <section class="paper stack" data-sb-area="skins"><h3>${text('情景模板')}</h3><div class="sb-presets">${Object.entries(builder.presetNames).map(([key,label]) =>
          `<button type="button" class="btn btn-small" data-sb-preset="${key}">${text(label)}</button>`).join('')}</div>
          <div class="sb-presets sb-live-presets"><strong>${text('活状态栏情景预设')}</strong>${Object.entries(builder.livePresetNames).map(([key,label]) =>
            `<button type="button" class="btn btn-small" data-sb-live-preset="${key}">${text(label)}</button>`).join('')}</div>
          <div class="sb-inputs">${field('状态栏标题',`<input type="text" data-sb-title data-no-translate maxlength="${builder.limits.title}">`)}
          ${field('包裹标签名','<input type="text" data-sb-tag data-no-translate maxlength="64" spellcheck="false" dir="ltr">')}
          ${field('主题风格',`<select data-sb-theme>${options(builder.themes,draft.spec.theme)}</select>`)}
          ${field('动效',`<select data-sb-motion>${options(builder.motions,draft.spec.motion)}</select>`)}
          ${field('排版',`<select data-sb-layout>${options(builder.layouts,draft.spec.layout)}</select>`)}
          ${field('边角装饰',`<select data-sb-ornament>${options(builder.ornaments,draft.spec.ornament)}</select>`)}
          ${field('主题色（可选）',`<input type="color" data-sb-accent data-no-translate value="${esc(draft.spec.accentColor || '#83d6ca')}">`)}
          <button type="button" class="btn btn-small" data-sb-reset-accent>${text('使用皮肤默认色')}</button></div>
        </section>
        <section class="paper stack" data-sb-area="fields"><header class="sb-heading"><h3>${text('字段积木')}</h3><small data-sb-count></small></header>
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
        <section class="paper stack" data-sb-area="apply"><h3>${text('应用到角色卡')}</h3>
          ${field('角色卡',`<select data-sb-card><option value="">${text('选择目标角色卡')}</option></select>`)}
          <button type="button" class="btn btn-small" data-sb-load hidden>${text('载入该卡状态栏配置')}</button>
          ${check('rule','追加输出格式提示词',draft.rule)}
          ${field('提示词写入位置',`<select data-sb-destination>${options(labels,draft.destination)}</select>`)}
          ${check('greeting','在主开场白末尾追加状态块',draft.greeting)}
          ${check('script','同时保存配套正则脚本',draft.script)}
          <label class="check"><input type="checkbox" data-sb-embed ${draft.embed ? 'checked' : ''}><span>${text('同时写入角色卡内置正则（导出 PNG 自带，导入酒馆即用）')}</span></label>
          <label class="check"><input type="checkbox" data-sb-world ${draft.world ? 'checked' : ''} aria-describedby="sb-world-hint"><span>${text('同时写入关联世界书常驻规则条目')}</span></label>
          <p class="help" id="sb-world-hint" data-sb-world-hint></p>
          <p class="help">${text('原稿将保存在角色卡的版本历史中。')}</p>
          <p class="help sb-field-error" role="status" data-sb-issue hidden>${text('请先修正状态栏中的无效字段。')}</p>
          <button type="button" class="btn btn-primary" data-sb-apply>${text('应用到角色卡')}</button>
        </section>
        <div class="sb-feedback"><span role="status" data-sb-notice></span><div class="row" data-sb-receipt hidden>
          <button type="button" class="btn btn-small" data-sb-open>${text('打开已保存的脚本')}</button>
          <button type="button" class="btn btn-small" data-sb-undo>${text('撤销脚本保存')}</button></div></div>
          <details class="sb-source-fold"><summary>${text('查看底层代码（一般不用看）')}</summary><div class="sb-sources">${Object.entries(sources).map(([key,label]) =>
            `<details><summary>${text(label)}</summary><pre class="snippet" data-no-translate data-sb-source="${key}"></pre>
             <button type="button" class="btn btn-small" data-sb-copy="${key}" aria-label="${text('复制内容')} · ${text(label)}">${text('复制内容')}</button></details>`).join('')}</div></details>
          <details class="sb-sources sb-world-source"><summary>${text('世界书常驻规则条目')}</summary>
            <pre class="snippet" data-no-translate data-sb-source="worldEntry"></pre>
            <button type="button" class="btn btn-small" data-sb-copy="worldEntry" aria-label="${text('复制内容')} · ${text('世界书常驻规则条目')}">${text('复制内容')}</button>
          </details>
      </div></div></section>`;
    const panel = host.querySelector('[data-status-builder]'), get = name => panel.querySelector('[data-sb-'+name+']');
    const cards = ui.state.lib.characters, duplicates = root.TAWorkRelations.duplicateNames(cards);
    const cardPick = get('card'), list = get('fields'), frame = get('frame');
    for (const card of cards) {
      const option = document.createElement('option');
      option.value = String(card.id); option.textContent = root.TAWorkPage.itemLabel(card,duplicates);
      option.dataset.noTranslate = ''; cardPick.add(option);get('ai-card').add(option.cloneNode(true));
    }
    cardPick.value = get('ai-card').value = String(store.byId(cards,cardId)?.id ?? '');
    const closeTour=tour(panel,get), model=root.NIJANModel;
    let request=null, aiMessage='', pending=false, compiled;
    function paintDesign(){
      const configured=model.configured(), hasCard=!!store.byId(ui.state.lib.characters,cardPick.value);
      get('design').disabled=!!request || !configured || !get('brief').value.trim();
      get('auto').disabled=!!request || !configured || !hasCard;
      get('stop').hidden=!request;get('settings').hidden=configured;
      get('ai-notice').textContent=t(configured ? aiMessage : '先在设置里连接，并选一个模型。');
    }
    const cardInput=()=>{
      const card=store.byId(ui.state.lib.characters,cardPick.value);
      if(!card)return null;
      const {name,description,personality,scenario}=card;
      return {name,description,personality,scenario};
    };
    async function design(automatic){
      if(!current() || !panel.isConnected || request || pending || !model.configured())return;
      const brief=get('brief').value.trim(), card=cardInput();
      if(automatic ? !card : !brief)return;
      const input={brief:automatic ? [t('根据所选角色卡自动配一套'),brief].filter(Boolean).join('\n') : brief,
        card,currentDraft:structuredClone(draft.spec)};
      const target=cardPick.value, job=new AbortController();activeJob=request=job;
      aiMessage='正在等待模型…';paintDesign();refreshActions();
      try{
        const result=await model.runTask('status:design',input,{signal:job.signal,label:t('AI 一句话做状态栏成品')});
        if(!current() || !panel.isConnected || job.signal.aborted)return;
        if(cardPick.value!==target || !store.sameValue(input.card,cardInput()) || !store.sameValue(input.currentDraft,draft.spec))
          throw new Error('原稿在预览后发生了变化，请重新生成建议。');
        draft.spec=result.status;draft.preset=null;draft.dirty=true;syncPreset();
        for(const node of panel.querySelectorAll('[data-sb-choice]'))node.checked=draft[node.dataset.sbChoice]=true;
        get('embed').checked=draft.embed=true;refreshActions();
        aiMessage='状态栏已生成，可继续微调或应用到角色卡。';
        if(get('brief').value.trim()===brief)get('brief').value='';
      }catch(error){aiMessage=job.signal.aborted?'已停止，原稿已保留。':error.message;}
      finally{
        if(activeJob===job)activeJob=null;
        request=null;if(current() && panel.isConnected){paintDesign();refreshActions();}
      }
    }
    get('design').onclick=()=>design(false);get('auto').onclick=()=>design(true);
    get('stop').onclick=()=>request?.abort();get('brief').oninput=paintDesign;
    get('settings').onclick=()=>ui.openSettings({returnFocus:()=>{paintDesign();return get('brief');}});
    root.addEventListener('quilvori-credential-status',paintDesign);
    model.ready?.then(()=>{if(panel.isConnected)paintDesign();});
    // Overlapping srcdoc navigations can leave the sandbox on an older
    // document. Keep only the latest edit while the current one loads.
    let previewDoc='',loading=false;
    function showPreview(){
      if(loading || frame.srcdoc===previewDoc)return;
      loading=true;
      frame.srcdoc=previewDoc;
    }
    frame.onload=()=>{
      loading=false;
      if(frame.isConnected)showPreview();
    };
    const environment = () => {
      frame.dataset.viewport = get('viewport').value;
      previewDoc=root.TAStatusPreview.srcdoc(compiled.sampleRendered,{background:get('background').value,motion:document.documentElement.dataset.motion});
      showPreview();
    };
    const source=key=>key==='worldEntry' ? JSON.stringify(compiled.worldEntry,null,2) : compiled[key] ?? compiled.regexScript[key];
    function refreshOutput() {
      compiled = builder.compileStatusBar(draft.spec,t);
      environment();
      for (const node of panel.querySelectorAll('[data-sb-source]')) {
        node.textContent = source(node.dataset.sbSource);
      }
      refreshActions();
    }
    function refreshActions() {
      panel.inert=pending;
      const lib=ui.state.lib, card=store.byId(lib.characters,cardPick.value), book=editor.bookFor(lib,card);
      const invalid=!draft.spec.fields.length || !!list.querySelector('[data-sb-error]:not([hidden])');
      const receipt=draft.receipt, managed=!!receipt?.works.length;
      get('load').hidden=!editor.savedSpec(card);
      get('load').disabled=pending || !!request;
      get('world').disabled=!book;
      if(!book)get('world').checked=draft.world=false;
      const hint=get('world-hint');
      hint.textContent=t(book ? '重复应用会更新同一条状态栏规则。' : '此角色卡未关联世界书。');
      if(book){
        const name=document.createElement('bdi');name.dataset.noTranslate='';
        name.textContent=book.name || String(book.id);hint.prepend(name,' · ');
      }
      get('issue').hidden=!invalid;
      get('destination').disabled = !draft.rule;
      get('apply').disabled = pending || invalid || !!request || !card || !(draft.rule || draft.greeting || draft.embed || draft.world);
      get('save').disabled = pending || invalid || !!request;
      get('open').hidden=!store.byId(lib.regexScripts,receipt?.script?.id);
      get('receipt').hidden=managed ? !store.sameId(card?.id,receipt.cardId) : get('open').hidden;
      get('undo').textContent=t(managed ? '撤销本次状态栏应用' : '撤销脚本保存');
      get('undo').disabled=pending || !!request;
      get('notice').textContent = changed(card) ? t('卡上的状态栏已更改。工坊保留了你的草稿，应用前请核对。') : draft.notice ? t(draft.notice) : '';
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
          ${field('示例值',item.type==='enum' ? '<select data-sb-field="value" data-no-translate></select>' :
            input('value',item.value,item.type === 'meter' ? 'number' : 'text'))}
          ${item.type === 'meter' ? field('下限',input('min',item.min,'number'))+field('上限',input('max',item.max,'number')) : ''}
        </div></li>`).join('');
      fields.forEach((item,i)=>editor.attach(list.children[i],item,edited));
      get('add').disabled = fields.length >= builder.maxFields;
      get('count').textContent = t('statusBuilder.fieldCount',{used:fields.length,limit:builder.maxFields});
    }
    function syncPreset() {
      for (const button of panel.querySelectorAll('[data-sb-preset]')) button.setAttribute('aria-pressed',String(button.dataset.sbPreset === draft.preset));
      for (const button of panel.querySelectorAll('[data-sb-live-preset]')) button.setAttribute('aria-pressed',String('live:'+button.dataset.sbLivePreset === draft.preset));
      get('title').value = draft.spec.title; get('tag').value = draft.spec.tagName; get('theme').value = draft.spec.theme;
      get('motion').value = draft.spec.motion || 'none'; get('layout').value = draft.spec.layout || 'single';
      get('ornament').value = draft.spec.ornament || 'none'; get('accent').value = draft.spec.accentColor || '#83d6ca';
      renderFields(); refreshOutput();
    }
    function edited() {
      draft.preset = null;draft.dirty=true;draft.notice='';
      for (const button of panel.querySelectorAll('[data-sb-preset],[data-sb-live-preset]')) button.setAttribute('aria-pressed','false');
      refreshOutput();
    }
    panel.querySelectorAll('[data-sb-preset],[data-sb-live-preset]').forEach(button => {
      button.onclick = () => {
        const live=button.dataset.sbLivePreset;
        draft.preset=live ? 'live:'+live : button.dataset.sbPreset;
        draft.spec=live ? builder.createLivePreset(live,t) : builder.createPreset(draft.preset,t);
        draft.dirty=true;draft.notice='';syncPreset();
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
      unmount.disconnect();motionObserver.disconnect();request?.abort();closeTour();
      root.removeEventListener('quilvori-credential-status',paintDesign);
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
      editor.setType(item,type);
      draft.spec.fields.push(item); renderFields(); edited();
      list.lastElementChild.querySelector('[data-sb-field=label]').focus();
    };
    list.oninput = event => {
      const input = event.target.closest('[data-sb-field]');
      if (!input) return;
      const host=input.closest('[data-sb-row]'), row=draft.spec.fields[Number(host.dataset.sbRow)];
      row[input.dataset.sbField]=input.type==='number' ? input.valueAsNumber : input.value;
      editor.report(host,row);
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
        return ui.copyText(source(key));
      };
    }
    function chooseCard(value){
      cardPick.value=get('ai-card').value=value;
      draft.notice='';get('world').checked=draft.world=false;
      ui.setAddress(address(value));refreshActions();paintDesign();
    }
    get('load').onclick=()=>{
      if(!current())return;
      const lib=ui.state.lib, saved=editor.load(lib,store.byId(lib.characters,cardPick.value));
      if(!saved || pending || request)return;
      Object.assign(draft,saved,{dirty:false,notice:'已载入该卡状态栏配置。'});
      get('destination').value=draft.destination;
      for(const node of panel.querySelectorAll('[data-sb-choice]'))node.checked=draft[node.dataset.sbChoice];
      get('embed').checked=draft.embed;get('world').checked=draft.world;syncPreset();
    };
    cardPick.onchange=()=>chooseCard(cardPick.value);get('ai-card').onchange=()=>chooseCard(get('ai-card').value);
    get('destination').onchange = event => { draft.destination = event.target.value;draft.dirty=true; };
    for (const node of panel.querySelectorAll('[data-sb-choice]')) node.onchange = () => {
      draft[node.dataset.sbChoice] = node.checked; draft.dirty=true;refreshActions();
    };
    get('embed').onchange = () => { draft.embed = get('embed').checked; draft.dirty=true;refreshActions(); };
    get('world').onchange = () => { draft.world=get('world').checked; draft.dirty=true;refreshActions(); };
    async function save(toCard) {
      const lib=ui.state.lib, card=toCard ? store.byId(lib.characters,cardPick.value) : null;
      if(!current() || !panel.isConnected || pending || request || (toCard ? !card || get('apply').disabled : get('save').disabled))return;
      const snapshot=structuredClone({...draft,receipt:null}), target=cardPick.value, revision=ui.editingRevision?.();
      const unchanged=()=>current() && cardPick.value===target && store.sameValue(snapshot,{...draft,receipt:null});
      async function confirm(message,label){
        if(!unchanged() || !panel.isConnected)return false;
        const answer=await ui.ask({title:t('应用到角色卡'),body:t(message),actions:[
          {id:'no',label:t('取消')},{id:'yes',label:t(label),kind:'btn-primary'},
        ]});
        if(answer!=='yes' || !unchanged() || !panel.isConnected)return false;
        if(ui.state.lib!==lib || revision!==ui.editingRevision?.())throw new Error('资料库已变化，请重新打开。');
        return true;
      }
      pending=true;refreshActions();
      try{
        if(changed(card) && !await confirm('卡上的状态栏已更改。工坊保留了你的草稿，应用前请核对。','应用到角色卡'))return;
        let saved,apply=snapshot;
        const previous=snapshot.destination==='system_prompt'?'post_history_instructions':'system_prompt';
        const last=card?.statusBar?.written ?? (store.sameId(card?.id,snapshot.boundCardId)?snapshot.written:null);
        if(card && snapshot.rule && last?.[previous]){
          let body=t('另一栏已有状态栏提示词。迁移会移除原段落，并更新已核实的开场与显示脚本。');
          if(store.idKey(card.statusBar?.worldEntryId)!==undefined)
            body+=' '+t('若不写入世界书，本卡试玩和导出会跳过已被替换的旧规则，原书不变。');
          const answer=await ui.ask({title:t('迁移状态栏'),body,actions:[
            {id:'cancel',label:t('取消')},{id:'keep',label:t('保留原位置')},{id:'migrate',label:t('迁移状态栏'),kind:'btn-primary'},
          ]});
          if(!['migrate','keep'].includes(answer) || !unchanged() || !panel.isConnected)return;
          if(ui.state.lib!==lib || revision!==ui.editingRevision?.())throw new Error('资料库已变化，请重新打开。');
          if(answer==='keep')apply={...apply,destination:previous};
        }
        try{saved=await editor.save(lib,card,apply,compiled);}
        catch(error){
          const missing=error.code==='status-entry-missing';
          if(!missing && error.code!=='status-shared-book')throw error;
          const readers=editor.otherReaders(lib,card);
          if(readers.length){
            if(!unchanged() || !panel.isConnected)return;
            const body=document.createElement('p');body.dataset.noTranslate='';
            body.textContent=[...(missing?[t(error.message)]:[]),t('此书由多个角色共用。建议只写入本卡提示词，或先关联独立世界书。'),
              ...readers.map(row=>(row.name || '')+' (#'+row.id+')')].join('\n');
            const answer=await ui.ask({title:t('世界书常驻规则条目'),body,actions:[
              {id:'card',label:t('只写本卡提示词'),kind:'btn-primary'},
              {id:'yes',label:t(missing?'新建条目':'写入共享世界书')},{id:'no',label:t('取消')},
            ]});
            if(!['yes','card'].includes(answer) || !unchanged() || !panel.isConnected)return;
            if(ui.state.lib!==lib || revision!==ui.editingRevision?.())throw new Error('资料库已变化，请重新打开。');
            if(answer==='card')apply={...apply,world:false,rule:true};
          }else if(!await confirm(error.message,'新建条目'))return;
          saved=await editor.save(lib,card,apply,compiled,{createWorldEntry:missing,allowSharedBook:!!readers.length});
        }
        if(!unchanged())return;
        const {receipt,written,embedId}=saved;
        draft.receipt=receipt;
        draft.notice=card ? (draft.embed ? '内置正则已写入角色卡。' : '已追加到角色卡') : '已保存新正则脚本';
        if(card){
          draft.baseBar=structuredClone(store.byId(ui.state.lib.characters,card.id)?.statusBar);
          get('destination').value=draft.destination=apply.destination;
          Object.assign(draft,{written,boundCardId:card.id,embedId,dirty:false,rule:false,greeting:false,script:false,embed:false,world:false});
          for(const node of panel.querySelectorAll('[data-sb-choice],[data-sb-embed],[data-sb-world]'))node.checked=false;
        }
        ui.toast(t(draft.notice),{kind:'success'});
      }catch(error){
        if(!current())return;
        if(error.code==='status-text-edited' && panel.isConnected){
          void ui.ask({title:t('迁移状态栏'),body:t(error.message),actions:[{id:'keep',label:t('保留原状态栏')}]});
        }else if(error.code==='status-entry-edited' && panel.isConnected){
          const content=root.TAIntegrityPanel.difference(error.current,error.incoming,['当前条目正文','工坊生成的正文']);
          void ui.ask({title:t('世界书常驻规则条目'),body:t(error.message),content,actions:[{id:'no',label:t('关闭')}]});
        }else ui.toast(t(error.message),{kind:'error'});
      }finally{pending=false;if(current() && panel.isConnected)refreshActions();}
    }
    get('save').onclick=()=>save(false);
    get('apply').onclick=()=>save(true);
    get('open').onclick=()=>{
      if(!current())return;
      const script=store.byId(ui.state.lib.regexScripts,draft.receipt?.script?.id);
      if(script)root.TASearch.open({kind:'regex',id:script.id,field:'findRegex'});
    };
    get('undo').onclick=async()=>{
      if(!current() || !panel.isConnected || pending || request || !draft.receipt || get('receipt').hidden)return;
      const receipt=draft.receipt;
      pending=true;refreshActions();
      try{
        await editor.undo(ui.state.lib,receipt);
        if(!current() || draft.receipt!==receipt)return;
        if(receipt.works.length){
          draft.notice='已撤销上一次应用。';draft.boundCardId=draft.embedId=draft.written=draft.baseBar=null;draft.dirty=true;
        }else draft.notice='已将新脚本移入回收站';
        draft.receipt=null;
        ui.toast(t(draft.notice),{kind:'success'});
      }catch(error){if(current())ui.toast(t(error.message),{kind:'error'});}
      finally{pending=false;if(current() && panel.isConnected)refreshActions();}
    };
    syncPreset(); refreshActions();paintDesign();
  }
  root.TAStatusBuilderPanel = {address,mount,openSpec,clear};
})(globalThis);
