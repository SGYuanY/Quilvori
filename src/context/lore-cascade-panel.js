(function (root) {
  'use strict';
  const tr = (key, vars) => root.TAUI.t(key, vars);
  const flags = {
    hub: ['枢纽条目', '', '此条目连接多个条目，或经递归可达至少三个下游条目。'],
    cycle: ['循环环路', '↻', '沿触发连线可以回到此条目。'],
    budgetHot: ['预算热点', '!', '此条目及其下游的估算用量超过本书预算。'],
    collision: ['关键词碰撞', '≈', '主关键词与其他条目相同，或短词也会命中较长的关键词。'],
    island: ['孤岛条目', '○', '此条目非常驻，缺少主关键词，也没有出口引用指向它。'],
  };
  const titleOf = n => n.title || tr('未命名');
  const edgeType = e => tr(e.explicit ? '显式出口引用' : '可能的关键词触发');
  function el(tag, className, text) {
    const item = document.createElement(tag);
    if (className) item.className = className;
    if (text !== undefined) item.textContent = text;
    return item;
  }
  function authored(tag, text, cls) {
    const item = el(tag, cls, text);
    item.dataset.noTranslate = '';
    return item;
  }
  function svg(tag, attrs = {}) {
    const item = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [key, value] of Object.entries(attrs)) item.setAttribute(key, value);
    return item;
  }
  function button(label, click, cls = 'btn btn-small') {
    const item = el('button', cls, label);
    item.type = 'button';
    item.onclick = click;
    return item;
  }
  function branchPath(a, b, edge, {nodeWidth: w, nodeHeight: h, gapX}) {
    const offset = edge.explicit ? 5 : -4;
    if (a.index === b.index) {
      const x = a.x + w, y = a.y + h / 2;
      return `M ${x} ${y} C ${x+35} ${y}, ${x+26} ${a.y-19}, ${x-19} ${a.y-19} Q ${x-28} ${a.y-19}, ${x-28} ${a.y-2}`;
    }
    if (a.x === b.x) {
      const side = a.y < b.y ? 1 : -1, x = a.x + (side > 0 ? w : 0);
      const lane = x + side * (16 + offset), y1 = a.y + h / 2 + 7, y2 = b.y + h / 2 - 7;
      return `M ${x} ${y1} Q ${lane} ${y1}, ${lane} ${y1+side*9} V ${y2-side*9} Q ${lane} ${y2}, ${x+side*2} ${y2}`;
    }
    const dir = a.x < b.x ? 1 : -1;
    const x1 = a.x + (dir > 0 ? w : 0), x2 = b.x + (dir > 0 ? 0 : w);
    const y1 = a.y + h / 2 + dir * 5 + offset, y2 = b.y + h / 2 + dir * 5 + offset;
    if (Math.abs(a.x-b.x) === w+gapX && a.y === b.y) return `M ${x1} ${y1} L ${x2-dir*2} ${y2}`;
    // Route long connections in the gutters so intervening labels remain legible.
    const lane = a.y - 14 + offset;
    return `M ${x1} ${y1} H ${x1+dir*13} V ${lane} H ${x2-dir*16} V ${y2} H ${x2-dir*2}`;
  }
  function graphNode(n, geometry, select) {
    const title = titleOf(n), tokens = tr('cascade.tokens', {tokens: n.tokens});
    const group = svg('g', {class: 'cascade-node', transform: `translate(${n.x} ${n.y})`,
      tabindex: 0, role: 'button', 'aria-label': [title, tokens, ...n.flags.map(f => tr(flags[f][0]))].join(' · '),
      'data-cascade-node': n.id, 'data-heat': Math.min(3, Math.floor(n.heat * 4))});
    const tooltip = svg('title', {'data-no-translate': ''});
    tooltip.textContent = title;
    const bounds = {width: geometry.nodeWidth, height: geometry.nodeHeight};
    const box = svg('foreignObject', bounds), body = el('div', 'cascade-node-body');
    const caption = authored('strong', title, 'cascade-node-title'), meta = el('div', 'cascade-node-meta');
    meta.append(el('small', 'cascade-token', tokens));
    for (const flag of n.flags) {
      const [label, symbol] = flags[flag];
      if (!symbol) continue;
      const badge = el('span', 'cascade-badge', symbol);
      badge.dataset.flag = flag;
      badge.title = tr(label);
      meta.append(badge);
    }
    body.append(caption, meta);
    box.append(body);
    group.append(tooltip, svg('rect', {...bounds, rx: 9}), box);
    group.addEventListener('click', () => select(n));
    group.addEventListener('keydown', event => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      select(n);
    });
    return group;
  }

  function addList(host, key, items, render, kind) {
    const section = el('section', 'cascade-relations');
    section.dataset.cascadeList = kind;
    section.append(el('h5', '', tr('cascade.count', {label: tr(key), count: items.length})));
    host.append(section);
    if (!items.length) return;
    const list = el('ul'), more = button(tr('显示更多'), append);
    let offset = 0;
    function append() {
      for (const item of items.slice(offset, offset+12)) list.append(render(item));
      offset += 12;
      more.hidden = offset >= items.length;
    }
    section.append(list, more);
    append();
  }
  function mount(host, openEntry, state) {
    host.className = 'lore-cascade';
    const counts = el('p', 'cascade-summary'), chips = el('div', 'cascade-filters');
    const top = el('div', 'cascade-top'), legend = el('ul', 'cascade-legend');
    const status = el('p', 'help'), viewport = el('div', 'cascade-viewport');
    const pager = el('div', 'cascade-pager'), detail = el('article', 'cascade-detail');
    host.append(el('h3', '', tr('世界书递归触发热力图')), counts, chips, top, legend, status, viewport, pager, detail);
    for (const [kind, label] of [['heat','热力从低到高'], ['key','可能的关键词触发'], ['outlet','显式出口引用'], ['cycle','环内连线']]) {
      const item = el('li'), swatch = el('i');
      swatch.dataset.legend = kind;
      item.append(swatch, document.createTextNode(tr(label)));
      legend.append(item);
    }
    let model, view;
    const groups = new Map(), paths = new Map(), chipButtons = new Map();
    const engine = root.TALoreCascade;
    for (const filter of ['all', ...Object.keys(flags)]) {
      const chip = button('', () => {
        state.filter = filter;
        state.page = 0;
        draw();
      }, 'btn btn-small cascade-chip');
      chip.dataset.cascadeFilter = filter;
      chips.append(chip);
      chipButtons.set(filter, chip);
    }
    function select(n) {
      state.selectedId = n.id;
      paintSelection();
    }
    function paintSelection() {
      const selected = root.TAStore.byId(view.nodes, state.selectedId);
      const incoming = selected ? model.edges.filter(e => e.toIndex === selected.index) : [];
      const outgoing = selected ? model.edges.filter(e => e.fromIndex === selected.index) : [];
      const descendants = selected ? selected.reachableIds.map(id => root.TAStore.byId(model.nodes, id)) : [];
      const downstream = new Set(descendants.map(n => n.index));
      if (selected) downstream.add(selected.index);
      const related = new Set([...downstream, ...incoming.map(e => e.fromIndex)]);
      for (const [index, group] of groups) {
        group.setAttribute('aria-pressed', String(index === selected?.index));
        group.classList.toggle('is-dim', !!selected && !related.has(index));
        group.classList.toggle('is-related', !!selected && related.has(index));
      }
      for (const [edge, path] of paths) {
        const active = !!selected && (edge.toIndex === selected.index || downstream.has(edge.fromIndex) && downstream.has(edge.toIndex));
        path.classList.toggle('is-dim', !!selected && !active);
        path.classList.toggle('is-related', active);
      }
      detail.replaceChildren();
      detail.hidden = !view.nodes.length;
      if (!selected) {
        delete detail.dataset.cascadeSelected;
        detail.append(el('p','help',tr('选择节点查看触发关系和用量。')));
        return;
      }
      detail.dataset.cascadeSelected = selected.id;
      const head = el('div','cascade-detail-head'), jump = button(tr('跳转到此条目'), () => openEntry(selected.id, 'content'));
      jump.dataset.cascadeJump = '';
      head.append(authored('h4', titleOf(selected)), jump);
      const metrics = el('div','cascade-detail-metrics');
      const percent = model.budget ? new Intl.NumberFormat(document.documentElement.lang, {maximumFractionDigits: 1})
        .format(selected.cascadeTokens * 100 / model.budget) : '';
      metrics.append(el('span','',tr('cascade.own',{tokens: selected.tokens})),
        el('strong','cascade-chain',tr('cascade.chain',{tokens: selected.cascadeTokens})),
        el('span','',model.budget ? tr('cascade.budget',{percent, budget: model.budget}) : tr('预算为 0，跳过占比计算。')));
      detail.append(head, metrics);
      if (selected.flags.length) {
        const notes = el('ul','cascade-notes');
        for (const flag of selected.flags) {
          const item = el('li');
          item.dataset.flag = flag;
          item.append(el('strong','',tr(flags[flag][0])), document.createTextNode(' · '+tr(flags[flag][2])));
          notes.append(item);
        }
        detail.append(notes);
      }
      const lists = el('div','cascade-detail-lists');
      detail.append(lists);
      const edgeItem = (e, peer) => {
        const item = el('li');
        item.append(authored('b',titleOf(peer)), document.createTextNode(' · '+edgeType(e)+' · '), authored('span',e.key));
        return item;
      };
      const nameItem = n => authored('li',titleOf(n));
      addList(lists, '直接上游', incoming, e => edgeItem(e, model.nodes[e.fromIndex]), 'incoming');
      addList(lists, '直接触发的条目', outgoing, e => edgeItem(e, model.nodes[e.toIndex]), 'outgoing');
      addList(lists, '全部递归下游', descendants, nameItem, 'downstream');
      if (selected.cycleIndex !== null) addList(lists, '同一环路',
        model.cycles[selected.cycleIndex].map(id => root.TAStore.byId(model.nodes, id)), nameItem, 'cycle');
    }
    function draw() {
      const filter = state.filter || 'all';
      view = filter === 'all' && !state.page ? model.graph : engine.project(model, filter, state.page);
      state.page = view.page;
      if (!root.TAStore.byId(view.nodes, state.selectedId)) state.selectedId = null;
      for (const [key, chip] of chipButtons) chip.setAttribute('aria-pressed', String(filter === key));
      const empty = !model.nodes.length ? '启用条目后即可查看热力图。' : !view.total ? '没有符合此筛选的条目。'
        : !model.edges.length ? '启用条目之间没有触发连线。仍可选择节点查看用量。' : '';
      status.textContent = empty ? tr(empty) : '';
      status.hidden = !empty;
      viewport.hidden = !view.nodes.length;
      viewport.replaceChildren();
      groups.clear();
      paths.clear();
      if (view.nodes.length) {
        const graph = svg('svg', {width: view.width, height: view.height, viewBox: `0 0 ${view.width} ${view.height}`,
          role: 'group', 'aria-label': tr('世界书递归触发热力图')});
        const defs = svg('defs'), marker = svg('marker', {id: 'cascade-arrow', viewBox: '0 0 8 8',
          markerWidth: 6, markerHeight: 6, refX: 7, refY: 4, orient: 'auto'});
        marker.append(svg('path', {d: 'M0 0 L8 4 L0 8 Z', fill: 'context-stroke'}));
        defs.append(marker);
        graph.append(defs);
        const placed = new Map(view.nodes.map(n => [n.index, n]));
        for (const edge of view.edges) {
          const path = svg('path', {class: 'cascade-edge', 'data-explicit': edge.explicit, 'data-cycle': edge.inCycle,
            'marker-end': 'url(#cascade-arrow)', d: branchPath(placed.get(edge.fromIndex), placed.get(edge.toIndex), edge, engine.geometry)});
          graph.append(path);
          paths.set(edge, path);
        }
        for (const n of view.nodes) {
          const group = graphNode(n, engine.geometry, select);
          graph.append(group);
          groups.set(n.index, group);
        }
        viewport.append(graph);
      }
      pager.hidden = !view.truncated;
      previous.disabled = view.page === 0;
      next.disabled = view.page + 1 >= view.pages;
      if (view.truncated) range.textContent = tr('cascade.range', {start: view.start+1, end: view.start+view.nodes.length, total: view.total});
      paintSelection();
    }
    const range = el('output'), previous = button(tr('上一页'), () => turn(-1)), next = button(tr('下一页'), () => turn(1));
    pager.append(previous, range, next);
    function turn(step) {
      state.page = view.page + step;
      draw();
      if (step > 0 && next.disabled) previous.focus();
      if (step < 0 && previous.disabled) next.focus();
    }
    return book => {
      model = engine.analyze(book);
      const s = model.summary;
      counts.textContent = tr('cascade.overview', {nodes: s.enabled, edges: s.edges, cycles: s.cycles});
      const totals = {all: s.enabled, hub: s.hubs, cycle: s.cycleNodes, budgetHot: s.budgetHot, collision: s.collisions, island: s.islands};
      for (const [filter, chip] of chipButtons) {
        const label = tr(filter === 'all' ? '全部' : flags[filter][0]);
        chip.textContent = tr('cascade.count', {label, count: totals[filter]});
      }
      top.replaceChildren(el('span', '', tr('热度最高')));
      for (const n of s.top) {
        const link = button(titleOf(n), () => {
          state.filter = 'all';
          state.page = 0;
          state.selectedId = n.id;
          draw();
          groups.get(n.index)?.focus();
        }, 'cascade-top-entry');
        link.dataset.noTranslate = '';
        top.append(link);
      }
      top.hidden = legend.hidden = !s.enabled;
      draw();
    };
  }
  root.TALoreCascadePanel = {mount};
})(globalThis);
