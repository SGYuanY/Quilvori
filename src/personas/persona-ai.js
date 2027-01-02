(function (root) {
  'use strict';
  const ui = () => root.TAUI;
  const tr = key => ui().t(key);
  const labels = {name: '名称', title: 'persona.aiFieldTitle', description: '描述'};
  const sameText = (a, b) => Object.keys(labels).every(key => a[key] === b[key]);
  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (className) node.className = className;
    return node;
  }
  function button(key, action, style = 'btn') {
    const node = element('button', tr(key), style);
    node.type = 'button';
    node.dataset.personaAi = action;
    return node;
  }
  function mount(host, original) {
    const activity = root.TATaskActivity;
    const key = JSON.stringify(['persona-revise', original.profile, original.avatarKey, original.id]);
    const session = activity.state(key);
    const live = () => root.TAStore.byId(ui().state.lib.personas, original.id);
    const sameIdentity = row => row && row.profile === original.profile && row.avatarKey === original.avatarKey;
    const heading = element('h3', tr('persona.aiTitle'));
    const label = element('label', null, 'field'), prompt = element('textarea');
    prompt.dataset.personaAiPrompt = ''; prompt.value = session.prompt; prompt.rows = 2;
    prompt.placeholder = tr('persona.aiExample');
    label.append(element('span', tr('persona.aiBrief'), 'field-label'), prompt);
    const start = button('persona.aiRequest', 'request', 'btn btn-primary'), stop = button('停止', 'stop');
    const actions = element('div', null, 'row'); actions.append(start, stop);
    const status = element('p', null, 'help'), preview = element('div', null, 'stack');
    status.setAttribute('role', 'status'); preview.dataset.personaAiPreview = '';
    host.replaceChildren(heading, element('p', tr('persona.aiScope'), 'help'), label, actions, status, preview);
    root.TAAuthoringPresetPanel?.mountCompactBadge?.(heading,{
      task:'persona-revise',busy:()=>!!session.controller || !!session.applying,
    });

    function paint(job) {
      const busy = !!job.controller || !!job.applying;
      heading.refreshAuthoringBadge?.();
      start.disabled = busy || !job.prompt.trim(); stop.hidden = !job.controller;
      prompt.disabled = busy;
      const phase = {running: 'persona.aiRunning', ready: 'persona.aiPreview', stopped: '已停止请求，原稿保持原样。', saved: 'persona.aiSaved'};
      status.textContent = tr(job.error || phase[job.phase] || '');
      preview.replaceChildren();
      if (!job.result || job.phase === 'running') return;
      const plan = job.result;
      for (const [field, after] of Object.entries(plan.changes)) {
        const article = element('article', null, 'ai-change'), choice = element('label', null, 'check');
        const box = element('input'); box.type = 'checkbox'; box.checked = plan.chosen.includes(field); box.disabled = busy;
        box.dataset.personaAiField = field; choice.append(box, element('strong', tr(labels[field])));
        const diff = element('div', null, 'ai-diff');
        for (const [caption, text] of [['修改前', plan.before[field]], ['修改后', after]]) {
          const side = element('div'), manuscript = element('pre', text); manuscript.dataset.noTranslate = '';
          side.append(element('small', tr(caption)), manuscript); diff.append(side);
        }
        box.onchange = () => {
          plan.chosen = Array.from(preview.querySelectorAll('input:checked'), input => input.dataset.personaAiField);
          apply.disabled = !plan.chosen.length;
        };
        article.append(choice, diff); preview.append(article);
      }
      if (!Object.keys(plan.changes).length) {
        status.textContent = tr('无实际修改'); return;
      }
      const apply = button('采用勾选的修改', 'apply', 'btn btn-primary');
      apply.disabled = busy || !plan.chosen.length;
      apply.onclick = async () => {
        if (job.applying || !plan.chosen.length) return;
        job.applying = true; paint(job);
        try {
          const library = ui().state.lib, row = live();
          if (!sameIdentity(row) || !sameText(root.TAPersonas.writing(row), plan.before)) throw Error('persona.formatStale');
          const fields = [...plan.chosen], updated = {...row};
          for (const field of fields) updated[field] = plan.changes[field];
          const candidate = {...library, personas: library.personas.map(item => item === row ? updated : item)};
          await root.TAHistory.commitWorks(candidate, [['personas', row]], {reason: 'AI 改稿前', historyRequired: true,
            recordChanges: true, scopes: [['personas', row.id]]});
          for (const field of fields) delete plan.changes[field];
          plan.before = root.TAPersonas.writing(updated);
          plan.chosen = Object.keys(plan.changes); job.error = '';
          if (!plan.chosen.length) { job.result = null; job.phase = 'saved'; }
          ui().toast(tr('persona.aiSaved'), {kind: 'success'});
          if (ui().state.route === 'personas') ui().renderStage();
        } catch (error) {
          job.error = error.message;
        } finally {
          job.applying = false;
          activity.notify(job);
        }
      };
      preview.append(apply);
    }
    activity.watch(host, () => key, paint);
    prompt.oninput = () => { session.prompt = prompt.value; start.disabled = !prompt.value.trim(); };
    stop.onclick = () => activity.cancel(session);
    start.onclick = async () => {
      if (session.controller || !session.prompt.trim() || !activity.modelReady(session, start)) return;
      const row = live();
      if (!sameIdentity(row)) { ui().toast(tr('persona.formatStale')); return; }
      const before = root.TAPersonas.writing(row);
      const input = {persona: before, instruction: session.prompt.trim()};
      session.result = null;
      await activity.start(session, async signal => {
        const result = await root.NIJANModel.runTask('persona-revise', input, {signal, label: 'persona.aiTitle'});
        const changes = Object.fromEntries(Object.entries(result.changes).filter(([field, value]) => before[field] !== value));
        return {before, changes, chosen: Object.keys(changes)};
      });
      if (session.phase === 'ready' && (ui().state.route !== 'personas' || !root.TAStore.sameId(ui().state.sel.persona, row.id))) {
        ui().toast(row.name, {kind: 'success', title: tr('persona.aiPreview'), action: {
          label: tr('persona.aiOpen'), onClick: () => root.TASearch.open({kind: 'persona', id: row.id, field: 'name', selectOnly: true})
        }});
      }
    };
  }
  root.TAPersonaAI = {mount};
})(globalThis);
