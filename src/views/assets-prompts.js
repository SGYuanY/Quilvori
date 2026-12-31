  // Prompt assembly, media assets and section presets.
  function prompts(stage) {
    const fragment=location.hash.startsWith('#/prompts')?new URLSearchParams(location.hash.split('?')[1]):null;
    const params=fragment?new URLSearchParams(fragment.get('fields') || ''):new URLSearchParams(location.search);
    const tabs={native:'原生对话预设',legacy:'旧提示词块兼容',authoring:'常用创作片段'};
    // Search results and section outputs link directly to legacy preset IDs.
    // Mount their editor before TASearch.focus runs, including for ID "0".
    const entity=fragment?fragment.get('entity'):location.hash.slice(1);
    const current=Object.hasOwn(tabs,params.get('tab'))?params.get('tab'):entity?'legacy':'native';
    const counts={
      native:UI.state.lib.chatPresets?.length ?? 0,
      legacy:UI.state.lib.promptPresets?.length ?? 0,
      authoring:(UI.state.lib.authoringPresets?.length ?? 0)+(root.TAAuthoringPresets?.builtins?.().length ?? 0),
    };
    const navigation=document.createElement('nav'),pane=document.createElement('div');
    navigation.className='cp-tabs';navigation.setAttribute('aria-label',UI.t('预设'));
    for(const [tab,title] of Object.entries(tabs)){
      const button=document.createElement('button'),label=document.createElement('span'),badge=document.createElement('small');
      button.type='button';button.className='btn';button.dataset.promptsTab=tab;
      label.textContent=UI.t(title);badge.className='cp-tab-count';badge.dataset.noTranslate='';badge.textContent=String(counts[tab]);
      button.append(label,badge);
      if(tab===current)button.setAttribute('aria-current','page');
      button.onclick=()=>{if(tab!==current)UI.openAddress('prompts.html?tab='+tab);};
      navigation.append(button);
    }
    pane.dataset.promptsPane=current;
    stage.append(navigation,pane);
    if(current==='legacy')return legacyPrompts(pane);
    if(current==='authoring')return root.TAAuthoringPresetsPanel.renderInline(pane,{
      onSendToStitch:preset=>root.TAChatPresetPanel.fromFragment(preset),
    });
    root.TAChatPresetPanel.render(pane);
  }
  function legacyPrompts(stage) {
    const lib = UI.state.lib;
    const presets = lib.promptPresets.filter(item => UI.matchQuery([item.name,...item.blocks.map(block=>block.name)].join(' ')));
    const current = UI.selected(presets, UI.state.sel.preset);
    if (current) UI.state.sel.preset = current.id;
    stage.innerHTML = `<div class="toolbar">
      <button type="button" class="btn btn-primary" id="new-preset">新建预设</button>
      <button type="button" class="btn" id="import-preset">导入 JSON</button>
      <button type="button" class="btn btn-primary" id="export-preset" ${current ? '' : 'disabled'}>导出预设</button>
      ${hint('添加一块后，拖左侧「序」排列。关掉的块仍会导出，只是未启用。')}
    </div>`;
    mountTavernSync(stage,'preset',current);
    stage.insertAdjacentHTML('beforeend', UI.picker(presets, current && current.id, (item) => `${item.blocks.length} 块`));
    UI.bindPicker(stage, (id) => { UI.state.sel.preset = id; UI.renderStage(); });
    stage.querySelector('#new-preset').onclick = () => {
      const created = { id: Store.uid('preset'), name: '新预设', blocks: [{ id: Store.uid('blk'), name: '系统', kind: 'system', role: 'system', enabled: true, content: '' }] };
      lib.promptPresets.unshift(created);
      UI.state.sel.preset = created.id;
      UI.markDirty();
      if (UI.matchQuery(created.name+' '+created.blocks[0].name)) UI.renderStage();
      else UI.show('prompts');
    };
    const importPreset = stage.querySelector('#import-preset');
    importPreset.onclick = async () => {
      try {
        const file = await UI.pickFile('.json,application/json');
        if (!file) return;
        const json = await parseJsonFile(file);
        const scopes = F.presetOrderScopes(json);
        let scopeIndex;
        if (scopes.length > 1) {
          const content = document.createElement('div'), label = document.createElement('label'), select = document.createElement('select');
          label.className = 'field';
          label.append(UI.t('提示块执行范围'),select);
          scopes.forEach((scope,index) => {
            const option = new Option('character_id: '+String(scope.character_id ?? '—')+' · '+UI.t('prompt.scopeCount',{count:scope.order.length}),String(index));
            select.add(option);
          });
          select.selectedIndex = Math.max(0,scopes.findIndex(scope=>String(scope.character_id)==='100001'));
          content.append(label);
          const decision = await UI.ask({title:'提示块执行范围',body:'选择要编辑和导出的执行顺序。',content,
            actions:[{id:'cancel',label:'取消'},{id:'import',label:'导入',kind:'btn-primary'}]});
          if (decision !== 'import') return;
          scopeIndex = select.selectedIndex;
        }
        const imported = F.presetFromImport(json, scopeIndex);
        imported.id = Store.uid('preset');
        imported.blocks.forEach((block) => { block.id = Store.uid('blk'); });
        await commitCurrentLibrary(candidate => candidate.promptPresets.unshift(imported));
        if (importPreset.isConnected) {
          UI.state.sel.preset = imported.id;
          if (!UI.matchQuery([imported.name,...imported.blocks.map(block=>block.name)].join(' '))) {
            UI.show('prompts');
            return;
          }
        }
        UI.renderStage();
      } catch (error) {
        const field = error.presetField ? ' · ' + error.presetField : '';
        UI.toast(UI.t(error.message) + field,{kind:'error'});
      }
    };
    if (!current) {
      stage.appendChild(UI.empty('还没有预设', '加一组有顺序的提示词块。', '', null));
      return;
    }
    stage.querySelector('#export-preset').onclick = () => {
      const filename = `${UI.safeName(current.name)}.json`;
      const transaction=root.TASystemMessagePanel?.beginExport(null);
      UI.downloadJson(filename, F.presetToExport(current),{transaction});
      UI.toast('已导出。请把块抄进酒馆预设，不要整份覆盖。');
      UI.showExport(filename, UI.t('提示词块。对照抄进酒馆预设，不要整份覆盖模型参数。'),transaction);
    };
    const host = document.createElement('div');
    host.className = 'work';
    stage.appendChild(host);
    const paint = () => {
      host.innerHTML = `<div><div class="paper stack" style="margin-bottom:12px">${UI.field('预设名', UI.text('name', current.name))}${current.stOrderCharacterId != null ? `<p class="help" data-no-translate>${UI.esc(UI.t('提示块执行范围'))} · character_id: ${UI.esc(current.stOrderCharacterId)}</p>` : ''}</div>
        <div id="blocks">${current.blocks.map((block) => `<article class="paper block${block.enabled ? '' : ' off'}" data-id="${UI.esc(block.id)}">
          <div class="handle" draggable="true" data-drag="${UI.esc(block.id)}" title="${UI.esc(UI.t('拖动排序'))}" aria-label="${UI.esc(UI.t('拖动排序'))}"><svg viewBox="0 0 12 18" width="12" height="18" aria-hidden="true"><circle cx="3.5" cy="3.5" r="1.35" fill="currentColor"/><circle cx="8.5" cy="3.5" r="1.35" fill="currentColor"/><circle cx="3.5" cy="9" r="1.35" fill="currentColor"/><circle cx="8.5" cy="9" r="1.35" fill="currentColor"/><circle cx="3.5" cy="14.5" r="1.35" fill="currentColor"/><circle cx="8.5" cy="14.5" r="1.35" fill="currentColor"/></svg></div>
          <div class="stack">
            <div class="qv-block-head">
              <input data-block="${UI.esc(block.id)}" data-key="name" value="${UI.esc(block.name)}">
              <select data-block="${UI.esc(block.id)}" data-key="kind">${[['system', '系统'], ['author_note', '作者注'], ['style', '文风'], ['jailbreak', '文风锁'], ['custom', '自定义']].map(([value, label]) => `<option value="${value}"${block.kind === value ? ' selected' : ''}>${label}</option>`).join('')}</select>
              <select data-block="${UI.esc(block.id)}" data-key="role">${['system', 'user', 'assistant'].map((role) => `<option ${block.role === role ? 'selected' : ''}>${role}</option>`).join('')}</select>
              <label class="check"><input type="checkbox" data-block="${UI.esc(block.id)}" data-key="enabled" ${block.enabled ? 'checked' : ''}>启用</label>
              <button type="button" class="btn btn-small btn-danger" data-del="${UI.esc(block.id)}">删除</button>
            </div>
            <textarea data-block="${UI.esc(block.id)}" data-key="content" rows="4">${UI.esc(block.content)}</textarea>
          </div>
        </article>`).join('')}</div>
        <button type="button" class="btn" id="add-block">添加一块</button></div>
        <aside class="paper"><p class="eyebrow">顺序</p><ol id="order-preview"></ol><p class="help">拖左侧的「序」重新排列。导出的 JSON 带 prompts 和 prompt_order，方便对照酒馆预设，它不是完整的模型参数包。</p><div id="prompt-lesson"></div></aside>`;
      UI.bindFields(host.querySelector('.paper'), current, () => paintOrder(),['promptPresets',current.id]);
      const paintOrder = () => {
        host.querySelector('#order-preview').innerHTML = current.blocks.map((block) => `<li>${block.enabled ? '' : `${UI.t('（关）')}`}${UI.esc(block.name)} · ${UI.esc(block.kind)}</li>`).join('');
        const exported = F.presetToExport(current);
        const kindLabel = { system: '系统', author_note: '作者注', style: '文风', jailbreak: '文风锁', custom: '自定义' };
        UI.fillLesson(host.querySelector('#prompt-lesson'), [
          UI.t('prompt.lead', { name: exported.name, count: exported.prompts.length }),
          ...exported.prompts.map((prompt, index) => {
            const where = prompt.injection_position === 1
              ? UI.t('prompt.absoluteDepth',{depth:prompt.injection_depth})
              : UI.t('普通插入位置');
            const bodyText = String(prompt.content || '').replace(/\s+/g, ' ').trim();
            return UI.t('prompt.block', {
              n: index + 1,
              name: prompt.name,
              role: prompt.role,
              kind: UI.t(kindLabel[prompt.atelier_kind] || prompt.atelier_kind),
              where,
              state: prompt.enabled ? UI.t('prompt.on') : UI.t('prompt.off'),
              text: bodyText ? bodyText.slice(0, 36) : UI.t('空'),
            });
          }),
        ]);
      };
      paintOrder();
      host.querySelectorAll('[data-block]').forEach((node) => {
        const eventName = node.tagName === 'SELECT' || node.type === 'checkbox' ? 'change' : 'input';
        node.addEventListener(eventName, () => {
          const block = Store.byId(current.blocks,node.dataset.block);
          block[node.dataset.key] = node.type === 'checkbox' ? node.checked : node.value;
          if (node.dataset.key === 'enabled') {
            delete block.stOrderOmitted;
            node.closest('.block').classList.toggle('off', !block.enabled);
          }
          paintOrder();
          UI.markDirty('promptPresets',current.id);
        });
      });
      host.querySelectorAll('[data-del]').forEach((button) => {
        button.onclick = () => {
          const removed = Store.byId(current.blocks,button.dataset.del);
          current.blocks = current.blocks.filter(block=>block!==removed);
          UI.markDirty('promptPresets',current.id);
          paint();
        };
      });
      host.querySelector('#add-block').onclick = () => {
        current.blocks.push({ id: Store.uid('blk'), name: '新块', kind: 'custom', role: 'system', enabled: true, content: '' });
        UI.markDirty('promptPresets',current.id);
        paint();
      };
      let fromId = null;
      const clearDragState = () => {
        host.querySelectorAll('.block.is-dragging,.block.is-drop-target').forEach((el) => el.classList.remove('is-dragging', 'is-drop-target'));
      };
      host.querySelectorAll('[data-drag]').forEach((handle) => {
        handle.addEventListener('dragstart', (event) => {
          fromId = handle.dataset.drag;
          event.dataTransfer.effectAllowed = 'move';
          handle.closest('.block')?.classList.add('is-dragging');
        });
        handle.addEventListener('dragend', () => {
          fromId = null;
          clearDragState();
        });
      });
      host.querySelectorAll('.block').forEach((blockEl) => {
        blockEl.addEventListener('dragover', (event) => {
          event.preventDefault();
          if (fromId && blockEl.dataset.id !== fromId) blockEl.classList.add('is-drop-target');
        });
        blockEl.addEventListener('dragleave', (event) => {
          if (!blockEl.contains(event.relatedTarget)) blockEl.classList.remove('is-drop-target');
        });
        blockEl.addEventListener('drop', (event) => {
          event.preventDefault();
          clearDragState();
          const toId = blockEl.dataset.id;
          if (!fromId || fromId === toId) return;
          const from = current.blocks.indexOf(Store.byId(current.blocks,fromId));
          const to = current.blocks.indexOf(Store.byId(current.blocks,toId));
          if (from < 0 || to < 0) return;
          const [moved] = current.blocks.splice(from, 1);
          current.blocks.splice(to, 0, moved);
          UI.markDirty('promptPresets',current.id);
          paint();
        });
      });
      UI.mountLengths(host);
    };
    paint();
  }

  async function ingestImages(files, kind) {
    if (!files?.length) return;
    const staged = [];
    try {
      for (const file of files) {
        if (!file.type.startsWith('image/')) throw new Error(file.name + ' · ' + UI.t('不是图片'));
        if (Store.backend !== 'indexedDB' && file.size > 1.6 * 1024 * 1024) throw new Error(`${file.name} 超过 1.6MB，请先压过再传`);
        if (Store.backend !== 'indexedDB' && file.size > 400 * 1024) {
          const answer = await UI.ask({
            title: '这张图不小',
            body: `${file.name} 大约 ${Math.round(file.size / 1024)}KB。素材以文本形式存在浏览器里，太大容易把库写满。`,
            actions: [{ id: 'yes', label: '仍然收进库', kind: 'btn-primary' }, { id: 'no', label: '取消' }],
          });
          if (answer !== 'yes') return;
        }
        const dataUrl = await readImage(file);
        if (!await root.TAPortraitImage.readable(dataUrl)) throw new Error(file.name+' · '+UI.t('图片无法解码，请重新选择完整的图片文件。'));
        staged.push({ id: Store.uid('asset'), name: file.name, kind, dataUrl, mime: file.type, bytes: file.size, createdAt: new Date().toISOString() });
      }
      await commitCurrentLibrary(candidate => {
        candidate.assets = staged.reverse().concat(candidate.assets);
        if (Store.backend !== 'indexedDB' && Store.bytes(candidate) > 4.2 * 1024 * 1024) throw new Error('库快满了，这张放不下');
      });
      UI.renderStage();
    } catch (error) { UI.toast(UI.t(error.message),{kind:'error'}); }
  }

  function assets(stage) {
    const lib = UI.state.lib;
    const kind = UI.state.assetKind || 'all';
    const list = lib.assets.filter((asset) => (kind === 'all' || asset.kind === kind) && UI.matchQuery(asset.name));
    const asset = Store.byId(list,UI.state.sel.asset);
    UI.state.sel.asset = asset?.id ?? null;
    const kindLabels = { all: '全部', avatar: '头像', expression: '表情', background: '背景' };
    stage.innerHTML = `<div class="toolbar qv-assets-toolbar">
      <div class="qv-toolbar-group">
        <button type="button" class="btn btn-primary" data-kind="avatar">上传头像</button>
        <button type="button" class="btn" data-kind="expression">上传表情</button>
        <button type="button" class="btn" data-kind="background">上传背景</button>
        <button type="button" class="btn" data-act="image-studio" aria-haspopup="dialog">${UI.esc(UI.t('AI 绘卷工坊'))}</button>
      </div>
      <div class="qv-asset-filters" role="group">
        ${['all', 'avatar', 'expression', 'background'].map((value) => `<button type="button" class="btn btn-small${kind === value ? ' btn-primary' : ''}" data-filter="${value}">${kindLabels[value]}</button>`).join('')}
      </div>
      <span class="spacer"></span>
      <span class="dark-muted qv-asset-quota">库约 ${Math.round(Store.bytes(lib) / 1024)} KB</span>
      ${hint(Store.backend === 'indexedDB' ? '图片保存在本机。拖入的图片会作为头像。' : '按种类上传。超过约 400KB 会先问你，超过 1.6MB 不收。拖进来的图先当头像。')}
    </div>
    <div class="work"><div class="asset-grid" id="asset-grid">${list.map((item) => `<button type="button" class="paper asset-card${item.id === asset?.id ? ' on' : ''}" data-id="${UI.esc(item.id)}"><span class="qv-asset-thumb"><img alt=""${/^data:/i.test(item.dataUrl) ? ` src="${UI.esc(item.dataUrl)}"` : ''}><span class="qv-asset-badge">${UI.esc(kindLabels[item.kind] || item.kind)}</span></span><span class="qv-asset-meta"><b data-no-translate>${UI.esc(item.name)}</b><small class="muted" data-no-translate>${Math.max(1, Math.round((item.bytes || 0) / 1024))} KB</small></span></button>`).join('')}</div><div id="asset-side"></div></div>`;
    if (!list.length) stage.querySelector('#asset-grid').appendChild(UI.empty('素材库是空的', '上传头像、表情或聊天背景。大图会先提醒你。', '', null));
    const opener=stage.querySelector('[data-act="image-studio"]');
    opener.onclick=()=>root.TAImageStudioPanel.open({mode:'asset',opener});
    stage.querySelectorAll('[data-kind]').forEach((button) => { button.onclick = () => ingestImagesFrom(button.dataset.kind); });
    stage.querySelectorAll('[data-filter]').forEach((button) => { button.onclick = () => { UI.state.assetKind = button.dataset.filter; UI.renderStage(); }; });
    stage.querySelectorAll('.asset-card').forEach((card) => { card.onclick = () => { UI.state.sel.asset = Store.byId(list,card.dataset.id)?.id; paintSide(); stage.querySelectorAll('.asset-card').forEach((item) => item.classList.toggle('on', item.dataset.id === card.dataset.id)); }; });
    stage.ondragover = (event) => event.preventDefault();
    stage.ondrop = (event) => { event.preventDefault(); return ingestImages([...event.dataTransfer.files], 'avatar'); };
    async function ingestImagesFrom(nextKind) {
      const files = await UI.pickFile('image/*', true);
      return ingestImages(files, nextKind);
    }
    function paintSide() {
      const current = Store.byId(list,UI.state.sel.asset);
      const side = stage.querySelector('#asset-side');
      if (!current) { side.innerHTML = '<div class="paper empty"><h3>点一张图</h3><p class="muted">然后指定给角色，或设成聊天背景。</p></div>'; return; }
      side.innerHTML = `<div class="paper stack">
        ${UI.field('名称', UI.text('name', current.name))}
        ${UI.field('种类', `<select data-field="kind">${[['avatar', '头像'], ['expression', '表情'], ['background', '背景']].map(([value, label]) => `<option value="${value}"${current.kind === value ? ' selected' : ''}>${label}</option>`).join('')}</select>`)}
        ${UI.field('给角色当头像', `<select id="as-avatar"><option value="">选择角色</option>${lib.characters.map((character) => `<option data-no-translate value="${UI.esc(character.id)}">${UI.esc(character.name)}</option>`).join('')}</select>`)}
        <button type="button" class="btn" id="set-avatar">设为头像</button>
        ${UI.field('加入角色表情', `<select id="as-exp"><option value="">选择角色</option>${lib.characters.map((character) => `<option data-no-translate value="${UI.esc(character.id)}">${UI.esc(character.name)}</option>`).join('')}</select>`)}
        <button type="button" class="btn" id="set-exp">加入表情</button>
        <button type="button" class="btn" id="set-bg">设为聊天背景</button>
        <button type="button" class="btn btn-danger" id="del-asset">删除素材</button>
      </div>`;
      UI.bindFields(side,current,(field,value)=>{
        if(field==='name')stage.querySelector(`.asset-card[data-id="${CSS.escape(String(current.id))}"] b`).textContent=value;
      },['assets',current.id,'metadata']);
      side.querySelector('[data-field=kind]').addEventListener('change',()=>UI.renderStage());
      side.querySelector('[data-field=name]').addEventListener('change',()=>{
        if(!UI.matchQuery(current.name))UI.renderStage();
      });
      function setKind(nextKind) {
        if(current.kind===nextKind)return;
        current.kind=nextKind;
        UI.markDirty('assets',current.id,'metadata');
        UI.renderStage();
      }
      side.querySelector('#set-avatar').onclick = () => {
        const character = UI.charById(side.querySelector('#as-avatar').value);
        if (!character) { UI.toast('先选角色'); return; }
        character.avatarAssetId = current.id;
        UI.markDirty('characters',character.id);
        setKind('avatar');
        UI.toast(`已设为「${character.name}」的头像`);
      };
      side.querySelector('#set-exp').onclick = () => {
        const character = UI.charById(side.querySelector('#as-exp').value);
        if (!character) { UI.toast('先选角色'); return; }
        const ids = character.expressionAssetIds || [];
        const first = ids.findIndex(id=>Store.sameId(id,current.id));
        character.expressionAssetIds = first < 0 ? [...ids,current.id] :
          ids.filter((id,index)=>index===first || !Store.sameId(id,current.id));
        UI.markDirty('characters',character.id);
        setKind('expression');
        UI.toast(`已加入「${character.name}」的表情`);
      };
      side.querySelector('#set-bg').onclick = () => {
        lib.settings.chatBackgroundAssetId = current.id;
        UI.markDirty('settings');
        setKind('background');
        UI.toast('聊天背景已换上');
      };
      side.querySelector('#del-asset').onclick = () => deleteWork('assets',current,'删除图片会解除使用它的引用。删除后可在提示中撤销。');
    }
    paintSide();
  }

  function sections(stage) {root.TASections.render(stage);}
