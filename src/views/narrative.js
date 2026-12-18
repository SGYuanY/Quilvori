  // Group cast, chat reader, timeline, relationship graph and script.
  function groups(stage) {
    const lib = UI.state.lib;
    const groups = lib.groups.filter((group) => UI.matchQuery(group.name + group.scenario));
    const group = Store.byId(groups,UI.state.sel.group) || groups[0] || null;
    if (group) UI.state.sel.group = group.id;
    stage.innerHTML = `<div class="toolbar">
      <button type="button" class="btn btn-primary" id="new-group">新建群</button>
      <button type="button" class="btn btn-primary" id="export-group" ${group ? '' : 'disabled'}>导出群 JSON</button>
      <button type="button" class="btn btn-danger" id="del-group" ${group ? '' : 'disabled'}>删除</button>
      ${hint('从下面选角色加入。取消「上场」则先不让这个角色开口。导出只是名单，回酒馆后按名单建群。')}
    </div>${UI.picker(groups, group && group.id, (item) => `${item.members.length} 人`)}<div id="group-body"></div>`;
    UI.bindPicker(stage, (id) => { UI.state.sel.group = id; UI.renderStage(); });
    stage.querySelector('#new-group').onclick = () => {
      const created = { id: Store.uid('grp'), name: '新群聊', scenario: '', activation: 'natural', members: [] };
      lib.groups.unshift(created);
      UI.state.sel.group = created.id;
      UI.markDirty();
      UI.renderStage();
    };
    if (!group) { stage.querySelector('#group-body').appendChild(UI.empty('还没有群', '把库里的角色排成一场夜话。', '', null)); return; }
    stage.querySelector('#export-group').onclick = () => {
      const filename = `${UI.safeName(group.name)}.json`;
      UI.downloadJson(filename, F.groupToExport(group, lib));
      UI.toast('已导出群名单。酒馆需先有角色卡，再按名单建群。');
      UI.showExport(filename, '群名单。先导入角色卡，再按这份名单在酒馆里建群。');
    };
    stage.querySelector('#del-group').onclick = () => deleteWork('groups',group);
    const body = stage.querySelector('#group-body');
    const memberIds=new Set(group.members.map(member=>Store.idKey(member.characterId)));
    const missing = lib.characters.filter(character=>!memberIds.has(Store.idKey(character.id)));
    body.innerHTML = `<div class="work"><div class="paper stack">
      ${UI.field('群名', UI.text('name', group.name))}
      ${UI.field('情景', UI.area('scenario', group.scenario, 4))}
      ${UI.field('激活', `<select data-field="activation">${F.ACTIVATION.map((item) => `<option value="${item.id}"${group.activation === item.id ? ' selected' : ''}>${item.label}</option>`).join('')}</select>`, '自然轮转、名单顺序、手动点名或池中随机。')}
      <div id="members">${group.members.map((member, index) => {
        const character = UI.charById(member.characterId);
        const talk = F.talkativeness(member.talkativeness);
        return `<div class="paper" data-member="${index}" style="padding:10px;margin-bottom:8px">
          <div class="row"><strong data-no-translate>${UI.esc(character ? character.name : UI.t('已删除的角色'))}</strong><label class="check"><input type="checkbox" data-m="enabled" ${member.enabled !== false ? 'checked' : ''}>上场</label><button type="button" class="btn btn-small btn-danger" data-m-del>移除</button></div>
          <label class="field"><span class="field-label">话多 ${talk.toFixed(2)}</span><input type="range" min="0" max="1" step="0.05" data-m="talk" value="${talk}"></label>
        </div>`;
      }).join('')}</div>
      <div class="row"><select id="add-member"><option value="">添加角色</option>${missing.map((character) => `<option data-no-translate value="${UI.esc(character.id)}">${UI.esc(character.name)}</option>`).join('')}</select><button type="button" class="btn" id="add-member-btn">加入</button></div>
    </div><aside class="paper" id="group-preview"></aside></div>`;
    const paintPreview = () => {
      body.querySelector('#group-preview').innerHTML = `<p class="eyebrow">CAST</p><h2 data-no-translate></h2><p class="muted"></p><ol></ol>`;
      const aside = body.querySelector('#group-preview');
      aside.querySelector('h2').textContent = group.name || UI.t('未命名群');
      aside.querySelector('p.muted').textContent = UI.t((F.ACTIVATION.find((item) => item.id === group.activation) || {}).label || '');
      aside.querySelector('ol').innerHTML = group.members.map((member) => `<li>${member.enabled === false ? UI.esc(UI.t('（未上场）')) : ''}<span data-no-translate>${UI.esc(UI.charById(member.characterId)?.name || UI.t('缺失'))}</span> · ${F.talkativeness(member.talkativeness).toFixed(2)}</li>`).join('');
    };
    paintPreview();
    UI.bindFields(body, group, paintPreview,['groups',group.id]);
    body.querySelectorAll('[data-member]').forEach((row) => {
      const member = group.members[Number(row.dataset.member)];
      row.querySelector('[data-m="enabled"]').onchange = (event) => { member.enabled = event.target.checked; paintPreview(); UI.markDirty('groups',group.id); };
      row.querySelector('[data-m="talk"]').oninput = (event) => {
        member.talkativeness = Number(event.target.value);
        row.querySelector('.field-label').textContent = `话多 ${member.talkativeness.toFixed(2)}`;
        if (root.TAI18n) root.TAI18n.localize(row.querySelector('.field-label'));
        paintPreview();
        UI.markDirty('groups',group.id);
      };
      row.querySelector('[data-m-del]').onclick = () => { group.members.splice(Number(row.dataset.member), 1); UI.markDirty('groups',group.id); UI.renderStage(); };
    });
    body.querySelector('#add-member-btn').onclick = () => {
      const character=UI.charById(body.querySelector('#add-member').value);
      if (!character || group.members.some(member=>Store.sameId(member.characterId,character.id))) return;
      group.members.push({characterId:character.id,talkativeness:F.talkativeness(character.talkativeness),enabled:true});
      UI.markDirty('groups',group.id);
      UI.renderStage();
    };
  }

  function chatBackgroundUrl(asset) {
    const url = UI.imageUrl(asset);
    if (!url || /["'\\\u0000-\u001f\u007f-\u009f]/u.test(url)) return '';
    if (url.startsWith('blob:')) return UI.isPreviewBlob(asset,url) ? url : '';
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

  function chat(stage) {
    const lib = UI.state.lib;
    const chats = lib.chats.filter((item) => UI.matchQuery(item.name + item.characterName));
    const current = chats.find((item) => item.id === UI.state.sel.chat) || chats[0] || null;
    if (current) UI.state.sel.chat = current.id;
    const backgrounds = lib.assets.filter((asset) => asset.kind === 'background' || asset.kind === 'avatar' || Store.sameId(asset.id,lib.settings.chatBackgroundAssetId));
    stage.innerHTML = `<div class="toolbar">
      <button type="button" class="btn btn-primary" id="import-chat">导入 JSON / JSONL</button>
      <button type="button" class="btn" id="export-chat" ${current ? '' : 'disabled'}>导出阅读稿</button>
      <button type="button" class="btn btn-danger" id="del-chat" ${current ? '' : 'disabled'}>删除</button>
      <label class="dark-muted">背景<select id="chat-bg"><option value="">无</option>${backgrounds.map((asset) => `<option data-no-translate value="${UI.esc(asset.id)}"${Store.sameId(lib.settings.chatBackgroundAssetId,asset.id) ? ' selected' : ''}>${UI.esc(asset.name)}</option>`).join('')}</select></label>
      ${hint('导入 jsonl 或消息数组，也可拖进来。背景只影响这页。导出的阅读稿不会写回酒馆。')}
    </div>${UI.picker(chats, current && current.id, (item) => `${item.messages.length} 条`)}<div id="chat-body"></div>`;
    UI.bindPicker(stage, (id) => { UI.state.sel.chat = id; UI.renderStage(); });
    stage.querySelector('#chat-bg').onchange = (event) => {
      lib.settings.chatBackgroundAssetId = Store.byId(backgrounds,event.target.value)?.id ?? null;
      UI.markDirty('settings');
      UI.renderStage();
    };
    const importButton = stage.querySelector('#import-chat');
    const importChat = async (file) => {
      if (!file) return;
      try {
        const text = await UI.readText(file);
        const parsed = F.chatFromText(text, file.name);
        await commitCurrentLibrary(candidate => {
          if (!(typeof parsed.id === 'string' && parsed.id.trim() || Number.isSafeInteger(parsed.id)) ||
              candidate.chats.some(row => String(row.id) === String(parsed.id))) parsed.id = Store.uid('chat');
          candidate.chats.unshift(parsed);
        });
        if (importButton.isConnected) UI.state.sel.chat = parsed.id;
        UI.renderStage();
        UI.toast(`已读入 ${parsed.messages.length} 条消息`,{kind:'success'});
      } catch (error) { UI.toast(UI.t(error.message || '这份聊天认不出'),{kind:'error'}); }
    };
    importButton.onclick = async () => importChat(await UI.pickFile('.json,.jsonl,.txt,application/json'));
    stage.ondragover = (event) => event.preventDefault();
    stage.ondrop = (event) => { event.preventDefault(); importChat(event.dataTransfer.files && event.dataTransfer.files[0]); };
    if (!current) {
      const empty = UI.empty('还没有聊天', '导入酒馆的 jsonl 或消息数组。示例库里有一场雨夜。', '', null);
      stage.querySelector('#chat-body').appendChild(empty);
      return;
    }
    stage.querySelector('#export-chat').onclick = () => {
      const filename = `${UI.safeName(current.name)}.json`;
      UI.downloadJson(filename, current);
      UI.showExport(filename, '阅读稿。只供保存查阅，不会写回酒馆的 chats。');
    };
    stage.querySelector('#del-chat').onclick = () => deleteWork('chats',current);
    const body = stage.querySelector('#chat-body');
    const query = UI.state.passageQuery || '';
    body.innerHTML = `<div class="chat-wrap"><div class="paper stack">
      <strong>书签</strong>
      <div id="bookmark-list">${current.bookmarks.map((mark) => `<button type="button" class="btn btn-small bookmark" data-no-translate data-jump="${mark.index}">#${mark.index} ${UI.esc(mark.excerpt)}</button>`).join('') || '<p class="muted">还没有书签</p>'}</div>
    </div><div class="paper chat-paper" id="chat-paper">
      <div class="row"><input id="passage" type="text" placeholder="在这场聊天里找句子" value="${UI.esc(query)}"><button type="button" class="btn btn-small" id="prev-hit">上一处</button><button type="button" class="btn btn-small" id="next-hit">下一处</button><button type="button" class="btn btn-small" id="copy-sel">复制选段</button><button type="button" class="btn btn-small" id="mark-sel">选段做成书签</button></div>
      ${hint('涂选正文后再复制或做成书签。上一处、下一处在搜索命中之间跳。')}
      <p class="muted" id="hit-count"></p>
      <div id="chat-log"></div>
    </div></div>`;
    const paper = body.querySelector('#chat-paper');
    const url = chatBackgroundUrl(UI.assetById(lib.settings.chatBackgroundAssetId));
    paper.style.backgroundImage = url ? `linear-gradient(rgba(7,9,13,0.82), rgba(7,9,13,0.9)), url("${url}")` : '';
    if (url.startsWith('blob:')) paper.dataset.previewBlob = url;
    const log = body.querySelector('#chat-log');
    let marks = [], hitIndex = null;
    const renderLog = () => {
      const needle = (UI.state.passageQuery || '').trim();
      const pattern = needle ? new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi') : null;
      log.innerHTML = current.messages.map((message, index) => {
        const text = String(message.mes ?? '');
        let html = '', start = 0;
        if (pattern) {
          for (const hit of text.matchAll(pattern)) {
            html += UI.esc(text.slice(start, hit.index)) + `<mark>${UI.esc(hit[0])}</mark>`;
            start = hit.index + hit[0].length;
          }
        }
        html += UI.esc(text.slice(start));
        return `<article class="msg ${message.is_user ? 'user' : ''}" data-index="${index}"><header><span class="who" data-no-translate>${UI.esc(message.name)}</span><span data-no-translate>${UI.esc(message.send_date || '')}</span></header><div class="body">${html}</div></article>`;
      }).join('');
      root.TAJournal.markChat(log,current);
      marks = [...log.querySelectorAll('mark')];
      hitIndex = null;
      body.querySelector('#hit-count').textContent = needle ? `${marks.length} 处` : `${current.messages.length} 条消息`;
      if (root.TAI18n) root.TAI18n.localize(body.querySelector('#hit-count'));
    };
    renderLog();
    body.querySelector('#passage').addEventListener('input', (event) => {
      UI.state.passageQuery = event.target.value;
      renderLog();
    });
    const jump = (delta) => {
      if (!marks.length) return;
      const prior = hitIndex ?? (delta > 0 ? -1 : 0);
      hitIndex = (prior + delta + marks.length) % marks.length;
      marks[hitIndex].scrollIntoView({ block: 'center' });
    };
    body.querySelector('#next-hit').onclick = () => jump(1);
    body.querySelector('#prev-hit').onclick = () => jump(-1);
    body.querySelectorAll('[data-jump]').forEach((button) => {
      button.onclick = () => log.querySelector(`[data-index="${button.dataset.jump}"]`)?.scrollIntoView({ block: 'center' });
    });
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
        if (range.compareBoundaryPoints(Range.START_TO_START,part)>0) part.setStart(range.startContainer,range.startOffset);
        if (range.compareBoundaryPoints(Range.END_TO_END,part)<0) part.setEnd(range.endContainer,range.endOffset);
        const text = part.toString();
        if (index === null && text.trim()) index = Number(messageBody.closest('[data-index]').dataset.index);
        parts.push(text);
      }
      return index === null ? null : {text:parts.join('\n').trim(),index};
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
      UI.markDirty('chats',current.id,'metadata');
      UI.renderStage();
    };
  }

  function timeline(stage) {
    root.TAJournal.render(stage,mountPageAssist);
  }

  function nodeLabel(node) {
    return (node.characterId != null && UI.charById(node.characterId)?.name) || node.label || '未命名';
  }

  function graph(stage) {
    let lib = UI.state.lib, graphData = lib.graph;
    stage.innerHTML = `<div class="toolbar">
      <button type="button" class="btn" id="sync-nodes">从角色同步</button>
      <button type="button" class="btn btn-primary" id="export-graph">导出为世界书</button>
      ${hint('先从角色同步人物，再拖圆点。右侧选起点终点并写上关系。')}
    </div><div class="work"><div class="graph-wrap"><svg id="graph-svg" viewBox="0 0 800 560"></svg></div><div class="graph-side paper" id="graph-side"></div></div>`;
    mountPageAssist(stage, 'graph');
    const svg = stage.querySelector('#graph-svg');
    const indexNodes=()=>new Map(graphData.nodes.map(node=>[Store.idKey(node.id),node]));
    let nodesById, drag;
    const paint = () => {
      nodesById=indexNodes();
      const edges = graphData.edges.map((edge) => {
        const from=nodesById.get(Store.idKey(edge.from)),to=nodesById.get(Store.idKey(edge.to));
        if (!from || !to) return '';
        const midX = (from.x + to.x) / 2;
        const midY = (from.y + to.y) / 2;
        const dx = to.x - from.x;
        const dy = to.y - from.y;
        const length = Math.hypot(dx, dy) || 1;
        const labelX = midX + (-dy / length) * 16;
        const labelY = midY + (dx / length) * 16;
        const selectedEdge = UI.state.sel.edge != null && Store.sameId(edge.id, UI.state.sel.edge);
        return `<g data-edge="${UI.esc(edge.id)}"${selectedEdge ? ' data-selected="true"' : ''}><line x1="${from.x}" y1="${from.y}" x2="${to.x}" y2="${to.y}" stroke="transparent" stroke-width="16"/><line x1="${from.x}" y1="${from.y}" x2="${to.x}" y2="${to.y}" stroke="#ff2bd6" stroke-width="1.6"/><text data-no-translate x="${labelX}" y="${labelY}" fill="#3dffe8" font-size="13" text-anchor="middle">${UI.esc(edge.label || '')}</text></g>`;
      }).join('');
      const nodes = graphData.nodes.map((node) => {
        const selectedNode = UI.state.sel.node != null && Store.sameId(node.id, UI.state.sel.node);
        return `<g data-node="${UI.esc(node.id)}"${selectedNode ? ' data-selected="true"' : ''} transform="translate(${node.x} ${node.y})" style="cursor:grab"><circle r="36" fill="#101820" stroke="#3dffe8"/><text data-no-translate text-anchor="middle" y="5" font-size="14" fill="#d6ff3f">${UI.esc(nodeLabel(node).slice(0, 4))}</text></g>`;
      }).join('');
      svg.innerHTML = edges + nodes;
      svg.querySelectorAll('[data-node]').forEach((nodeEl) => {
        nodeEl.onpointerdown = (event) => {
          const node = nodesById.get(nodeEl.dataset.node);
          if (!node || drag) return;
          const start = point(event);
          if (!start) return;
          event.preventDefault();
          UI.state.sel.node = node.id;
          drag = new AbortController();
          const options = {signal:drag.signal};
          const dx = start.x - node.x;
          const dy = start.y - node.y;
          const move = (ev) => {
            if (ev.pointerId !== event.pointerId) return;
            if (!nodeEl.isConnected) { finish(ev); return; }
            const next = point(ev);
            if (!next) return;
            node.x = Math.max(48, Math.min(752, next.x - dx));
            node.y = Math.max(48, Math.min(512, next.y - dy));
            nodeEl.setAttribute('transform', `translate(${node.x} ${node.y})`);
            paintEdgesOnly();
          };
          const finish = (ev) => {
            if (ev.type !== 'blur' && ev.pointerId !== event.pointerId) return;
            drag.abort();
            drag = null;
            if (UI.state.lib.graph === graphData) UI.markDirty('graph');
            if (svg.isConnected) paintSide();
          };
          window.addEventListener('pointermove', move, options);
          window.addEventListener('pointerup', finish, options);
          window.addEventListener('pointercancel', finish, options);
          window.addEventListener('blur', finish, options);
        };
      });
      svg.querySelectorAll('[data-edge]').forEach((edgeEl) => {
        edgeEl.onclick = () => {
          UI.state.sel.edge = Store.byId(graphData.edges,edgeEl.dataset.edge)?.id;
          svg.querySelectorAll('[data-edge]').forEach((el) => el.toggleAttribute('data-selected', el === edgeEl));
          paintSide();
        };
      });
    };
    function paintEdgesOnly() {
      graphData.edges.forEach((edge) => {
        const from=nodesById.get(Store.idKey(edge.from)),to=nodesById.get(Store.idKey(edge.to));
        const group = svg.querySelector(`[data-edge="${CSS.escape(edge.id)}"]`);
        if (!from || !to || !group) return;
        group.querySelectorAll('line').forEach((line) => { line.setAttribute('x1', from.x); line.setAttribute('y1', from.y); line.setAttribute('x2', to.x); line.setAttribute('y2', to.y); });
        const text = group.querySelector('text');
        const dx = to.x - from.x;
        const dy = to.y - from.y;
        const length = Math.hypot(dx, dy) || 1;
        text.setAttribute('x', (from.x + to.x) / 2 + (-dy / length) * 16);
        text.setAttribute('y', (from.y + to.y) / 2 + (dx / length) * 16);
      });
    }
    function point(event) {
      const matrix = svg.getScreenCTM();
      if (!matrix) return null;
      const svgPoint = svg.createSVGPoint();
      svgPoint.x = event.clientX;
      svgPoint.y = event.clientY;
      const local = svgPoint.matrixTransform(matrix.inverse());
      return Number.isFinite(local.x) && Number.isFinite(local.y) ? local : null;
    }
    function paintSide() {
      const side = stage.querySelector('#graph-side');
      const form = Object.fromEntries([...side.querySelectorAll('select,input')].map(el => [el.id,el.value]));
      const edge = Store.byId(graphData.edges,UI.state.sel.edge);
      side.innerHTML = `<h3>连一条线</h3>
        <label class="field"><span class="field-label">起点</span><select id="edge-from"></select></label>
        <label class="field"><span class="field-label">终点</span><select id="edge-to"></select></label>
        <label class="field"><span class="field-label">关系</span><input id="edge-label" type="text" placeholder="旧识、对手、主雇"></label>
        <label class="field"><span class="field-label">短注</span><input id="edge-note" type="text"></label>
        <button type="button" class="btn btn-primary" id="add-edge">添加关系</button>
        <label class="field"><span class="field-label">自定义人物</span><input id="node-label" type="text" placeholder="不在角色库里的名字"></label>
        <button type="button" class="btn" id="add-node">添加人物</button>
        ${edge ? `<hr><p>选中：${UI.esc(edge.label)}</p><button type="button" class="btn btn-danger" id="del-edge">删除这条线</button>` : ''}
        <p class="help">拖动圆点。导出时每条线变成一条选择性世界书条目。</p>
        <div id="graph-lesson"></div>`;
      const from = side.querySelector('#edge-from'), to = side.querySelector('#edge-to');
      for (const select of [from,to]) {
        for (const node of graphData.nodes) {
          const option = new Option(nodeLabel(node),String(node.id));
          option.dataset.noTranslate = ''; select.add(option);
        }
        if (nodesById.has(form[select.id])) select.value = form[select.id];
        else if (select === to && select.options.length > 1) select.value = [...select.options].find(o=>o.value!==from.value).value;
      }
      for (const input of side.querySelectorAll('input')) input.value = form[input.id] || '';
      const built = F.graphToBook(graphData, lib);
      const steps = [UI.t('graph.lead')];
      if (!built.entries.length) steps.push(UI.t('还没有线。写上关系之后，这里会逐条说它会变成怎样的条目。'));
      built.entries.forEach((entry, index) => {
        steps.push(UI.t('graph.item', { n: index + 1, title: entry.comment, keys: entry.keys.join('、') || UI.t('没有'), secondary: (entry.secondaryKeys || []).join('、') || UI.t('没有'), order: entry.order, text: entry.content }));
      });
      UI.fillLesson(side.querySelector('#graph-lesson'), steps);
      side.querySelector('#add-edge').onclick = () => {
        const from=nodesById.get(side.querySelector('#edge-from').value);
        const to=nodesById.get(side.querySelector('#edge-to').value);
        const label = side.querySelector('#edge-label').value.trim();
        if (!from || !to || from === to) { UI.toast('请选两个不同的人'); return; }
        if (!label) { UI.toast('写上关系'); return; }
        graphData.edges.push({ id: Store.uid('edge'), from:from.id,to:to.id,label,note:side.querySelector('#edge-note').value.trim() });
        side.querySelector('#edge-label').value = ''; side.querySelector('#edge-note').value = '';
        UI.markDirty('graph');
        paint();
        paintSide();
      };
      side.querySelector('#add-node').onclick = () => {
        const label = side.querySelector('#node-label').value.trim();
        if (!label) return;
        graphData.nodes.push({ id: Store.uid('node'), characterId: null, label, x: 400, y: 280 });
        side.querySelector('#node-label').value = '';
        UI.markDirty('graph');
        paint();
        paintSide();
      };
      if (edge) side.querySelector('#del-edge').onclick = () => {
        graphData.edges = graphData.edges.filter((item) => item.id !== edge.id);
        UI.state.sel.edge = null;
        UI.markDirty('graph');
        paint();
        paintSide();
      };
    }
    stage.querySelector('#sync-nodes').onclick = () => {
      let changed = false;
      const synced = new Map(graphData.nodes.filter(node=>node.characterId != null).map(node=>[String(node.characterId),node]));
      lib.characters.forEach((character, index) => {
        const existing = synced.get(String(character.id));
        if (existing) {
          if (existing.label !== (character.name || '')) { existing.label = character.name || ''; changed = true; }
          return;
        }
        const angle = (index / Math.max(1, lib.characters.length)) * Math.PI * 2;
        graphData.nodes.push({ id: Store.uid('node'), characterId: character.id, label: character.name, x: 400 + Math.cos(angle) * 200, y: 280 + Math.sin(angle) * 150 });
        changed = true;
      });
      if (changed) UI.markDirty('graph');
      paint();
      paintSide();
      UI.toast('已把缺席的角色放到图上');
    };
    stage.querySelector('#export-graph').onclick = async () => {
      try {
        const result = F.syncGraphBook(UI.state.lib,UI.state.replyReference);
        if (!result.previous || JSON.stringify(result.previous)!==JSON.stringify(result.book)) {
          const changed = result.previous && JSON.stringify(result.previous) !== JSON.stringify(result.book);
          await root.TAHistory.commitWorks(result.library,result.previous ? [['worldBooks',result.previous]] : [],{
            reason:changed ? '关系图同步前' : undefined, scopes:result.previous ? [['worldBooks',result.book.id],['graph']] : undefined,
          });
        } else if (!await UI.flush()) throw new Error('正在保存，请稍后重试。');
        lib = UI.state.lib; graphData = lib.graph; nodesById=indexNodes();
        const filename = UI.safeName(result.book.name)+'.json';
        UI.downloadJson(filename,F.bookToWorldInfo(result.book));
        const message = UI.t('graph.exportSaved',{name:result.book.name}) +
          (result.retained ? ' '+UI.t('graph.exportRetained',{count:result.retained}) : '');
        UI.toast(message); UI.showExport(filename,message);
      } catch (error) {
        UI.toast(UI.t(error.message),{kind:'error'});
      }
    };
    paint();
    paintSide();
  }

  function script(stage) {
    const lib = UI.state.lib;
    const scripts = lib.scripts.filter((item) => UI.matchQuery(item.name + item.beats.map((beat) => beat.line).join('\n')));
    const current = scripts.find((item) => item.id === UI.state.sel.script) || scripts[0] || null;
    if (current) UI.state.sel.script = current.id;
    stage.innerHTML = `<div class="toolbar">
      <button type="button" class="btn btn-primary" id="new-script">手动新建剧本</button>
      <button type="button" class="btn btn-primary" id="export-script" ${current ? '' : 'disabled'}>导出 JSON</button>
      <button type="button" class="btn btn-danger" id="del-script" ${current ? '' : 'disabled'}>删除</button>
      <span class="help authoring-export-help" data-export-guide>${UI.esc(UI.t(root.TACreationAssist.guide('script').destination))}</span>
    </div>${UI.picker(scripts, current && current.id, (item) => `${item.beats.length} 拍`)}<div id="script-body"></div>`;
    mountPageAssist(stage, 'script');
    UI.bindPicker(stage, (id) => { UI.state.sel.script = id; UI.renderStage(); });
    stage.querySelector('#new-script').onclick = () => {
      const created = { id: Store.uid('script'), name: UI.t('新剧本'), beats: [{ id: Store.uid('sb'), speaker: 'narrator', line: '', trigger: '' }] };
      lib.scripts.unshift(created);
      UI.state.sel.script = created.id;
      UI.markDirty();
      UI.go('script');stage.querySelector('#script-body [data-field=name]')?.focus();
    };
    if (!current) { stage.querySelector('#script-body').appendChild(UI.empty('还没有剧本', '按顺序写旁白和角色的句子。', '', null)); return; }
    stage.querySelector('#export-script').onclick = () => {
      const filename = `${UI.safeName(current.name)}.json`;
      UI.downloadJson(filename, F.scriptToExport(current, lib));
      UI.toast(UI.t('已导出剧本'),{kind:'success'});
      UI.showExport(filename, UI.t(root.TACreationAssist.guide('script').destination));
    };
    stage.querySelector('#del-script').onclick = () => deleteWork('scripts',current);
    const speakers = [['narrator', UI.t('旁白')], ...lib.characters.map((character) => [character.id, character.name])];
    const body = stage.querySelector('#script-body');
    const paint = () => {
      body.innerHTML = `<div class="work"><div class="stack" id="beats">${UI.field('', '') && ''}<div class="paper" style="margin-bottom:10px">${UI.field('剧本名', UI.text('name', current.name))}</div>
        ${current.beats.map((beat, index) => `<article class="paper stack" data-i="${index}" style="margin-bottom:8px">
          <div class="row"><select data-k="speaker" data-no-translate>${!speakers.some(([value])=>String(value)===String(beat.speaker))?`<option value="" selected>${UI.esc(beat.speakerName || UI.t('未指定发言人'))}</option>`:''}${speakers.map(([value,label])=>`<option value="${UI.esc(value)}"${String(beat.speaker)===String(value)?' selected':''}>${UI.esc(label)}</option>`).join('')}</select><button type="button" class="btn btn-small" data-up>上移</button><button type="button" class="btn btn-small" data-down>下移</button><button type="button" class="btn btn-small btn-danger" data-del>删除</button></div>
          <textarea data-k="line" rows="3">${UI.esc(beat.line)}</textarea>
          <input data-k="trigger" type="text" value="${UI.esc(beat.trigger || '')}" placeholder="可选触发词">
        </article>`).join('')}
        <button type="button" class="btn" id="add-beat">加一拍</button></div>
        <aside class="paper script-page" id="script-preview" data-no-translate></aside></div>`;
      const preview = () => {
        const exported = F.scriptToExport(current, lib);
        body.querySelector('#script-preview').innerHTML = `<h2>${UI.esc(current.name)}</h2>${current.beats.map((beat) => {
          const who = beat.speaker === 'narrator' ? UI.t('旁白') : F.scriptSpeaker(beat,lib);
          return `<div class="script-line"><div class="who">${UI.esc(who)}</div>${beat.trigger ? `<div class="trigger">${UI.esc(UI.t('script.trigger', { word: beat.trigger }))}</div>` : ''}<p>${UI.esc(beat.line || '……')}</p></div>`;
        }).join('')}<div id="script-lesson"></div>`;
        UI.fillLesson(body.querySelector('#script-lesson'), [
          UI.t('script.lead', { name: exported.name, count: exported.beats.length }),
          ...exported.beats.map((beat) => UI.t('script.beat', {
            n: beat.order,
            who: beat.speaker === '旁白' || beat.speaker === 'narrator' ? UI.t('旁白') : beat.speaker,
            text: String(beat.line || '').replace(/\s+/g, ' ').trim().slice(0, 40) || UI.t('空'),
            tail: beat.trigger ? UI.t('script.tailOn', { word: beat.trigger }) : UI.t('script.tailOff'),
          })),
        ]);
      };
      UI.bindFields(body, current, preview,['scripts',current.id]);
      preview();
      body.querySelectorAll('[data-i]').forEach((row) => {
        const index = Number(row.dataset.i);
        const beat = current.beats[index];
        row.querySelectorAll('[data-k]').forEach((node) => {
          const eventName = node.tagName === 'SELECT' ? 'change' : 'input';
          node.addEventListener(eventName, () => {
            if(node.dataset.k==='speaker'){
              beat.speaker=node.value;
              delete beat.speakerName;
            }else beat[node.dataset.k]=node.value;
            preview();UI.markDirty('scripts',current.id);
          });
        });
        row.querySelector('[data-del]').onclick = () => { current.beats.splice(index, 1); UI.markDirty('scripts',current.id); paint(); };
        row.querySelector('[data-up]').onclick = () => { if (index === 0) return; const [item] = current.beats.splice(index, 1); current.beats.splice(index - 1, 0, item); UI.markDirty('scripts',current.id); paint(); };
        row.querySelector('[data-down]').onclick = () => { if (index >= current.beats.length - 1) return; const [item] = current.beats.splice(index, 1); current.beats.splice(index + 1, 0, item); UI.markDirty('scripts',current.id); paint(); };
      });
      body.querySelector('#add-beat').onclick = () => { current.beats.push({ id: Store.uid('sb'), speaker: 'narrator', line: '', trigger: '' }); UI.markDirty('scripts',current.id); paint(); };
      UI.mountLengths(body);
    };
    paint();
  }
