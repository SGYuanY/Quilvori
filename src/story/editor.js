/* World-book rules, per-entry drafts and local branch rehearsal. */
(function (root) {
  'use strict';
  const sessions = new Map();
  const pending = new Set();
  const ui = () => root.TAUI;
  const t = (key, values) => ui().t('story.' + key, values);
  const sourceRule = entry => entry.stExtensions?.quilvori_story;
  const copy = value => structuredClone(value);
  const same = (a, b) => root.TAStore.sameValue(a, b);

  function node(tag, text, className) {
    const element = document.createElement(tag);
    if (text !== undefined) element.textContent = text;
    if (className) element.className = className;
    return element;
  }
  function action(text, selector, handler, style = 'btn btn-small') {
    const button = node('button', text, style);
    button.type = 'button';
    button.setAttribute('data-story-' + selector, '');
    button.onclick = handler;
    return button;
  }
  function field(label, input, help) {
    const wrap = node('label', undefined, 'story-field');
    wrap.append(node('span', label, 'field-label'), input);
    if (help) wrap.append(node('span', help, 'help'));
    return wrap;
  }
  function fieldsOf(rule) {
    return {speaker:rule?.speaker ?? '', reveal:rule?.reveal ?? '', alternative:rule?.alternative ?? ''};
  }
  function dirty(state) {
    return !!state.draft && !same(state.draft.fields, state.draft.original);
  }
  function firstPending() {
    const state = pending.values().next().value;
    return state ? {bookId:state.bookId, entryId:state.entryId} : null;
  }
  const guardUnload = () => pending.size > 0;
  function notify(wasDirty) {
    if (wasDirty !== guardUnload()) root.dispatchEvent(new Event('quilvori-story-drafts'));
  }
  function trackDraft(state) {
    const wasDirty = guardUnload();
    if (dirty(state)) pending.add(state);
    else pending.delete(state);
    notify(wasDirty);
  }
  function reconcileBooks(previous, next, reset = false) {
    if (!sessions.size || (!reset && previous === next)) return;
    const wasDirty = guardUnload();
    if (reset) { sessions.clear(); pending.clear(); }
    else {
      for (const [key, state] of sessions) {
        const book = root.TAStore.byId(next, state.bookId);
        if (!root.TAStore.byId(book?.entries, state.entryId)) { sessions.delete(key); pending.delete(state); }
      }
    }
    notify(wasDirty);
  }
  function kitButton(suffix = '') {
    const button = action(t('kit'), 'kit' + suffix, async () => {
      button.disabled = true;
      try { await root.TAStoryKit.download(ui()); }
      catch (error) { ui().toast(ui().t(error.message), {kind:'error'}); }
      finally { button.disabled = false; }
    }, 'btn');
    if (!root.nijanDesktop?.stSyncInspect) return button;
    const buttons = document.createDocumentFragment();
    buttons.append(button, action(ui().t('一键安装/更新到本机酒馆'), 'install' + suffix,
      () => root.TAStSyncPanel.open({story:true}), 'btn'));
    return buttons;
  }
  function mount(host, {book, entry, onChange}) {
    const rules = root.TAStoryRules;
    const key = JSON.stringify([String(book.id), String(entry.id)]);
    const state = sessions.get(key) || {bookId:book.id, entryId:entry.id, mode:'closed'};
    const remember = () => sessions.set(key, state);
    const rule = () => rules.rule(entry);
    const replayHost = node('div', undefined, 'story-replay-disclosure');
    replayHost.setAttribute('data-story-replay', '');
    host.className = 'story-rule-panel';
    host.setAttribute('aria-label', t('condition'));
    host.setAttribute('data-no-translate', '');
    const header = node('div', undefined, 'story-rule-heading');
    const heading = node('div', undefined, 'story-rule-label');
    const summary = node('p', undefined, 'help');
    heading.append(node('h4', t('condition')), summary);
    const actions = node('div', undefined, 'story-actions');
    const editButton = action('', 'edit', () => {
      remember();
      if (state.mode === 'edit') { state.mode = 'closed'; render(); return; }
      state.mode = 'edit'; render();
      body.querySelector('[data-story-speaker]')?.focus({preventScroll:true});
    });
    const playButton = action(t('try'), 'preview', () => {
      remember();
      state.mode = state.mode === 'play' ? 'closed' : 'play';
      render();
    });
    const unsaved = node('span', t('unsaved'), 'story-pending');
    unsaved.hidden = true;
    actions.append(unsaved, editButton, playButton);
    header.append(heading, actions);
    const body = node('div', undefined, 'story-rule-body');
    host.replaceChildren(header, body, replayHost);
    if (root.nijanDesktop?.stSyncInspect) {
      const companion = node('div', undefined, 'story-actions');
      companion.append(kitButton('-inline'));
      host.append(companion);
    }
    root.TAStoryReplay.mount(replayHost, {book, entry});

    function makeDraft() {
      const fields = fieldsOf(rule());
      return {base:copy(sourceRule(entry)), original:{...fields}, fields};
    }
    function hideDraft() {
      delete state.draft;
      trackDraft(state);
    }
    function speakerList() {
      const list = node('datalist');
      list.id = 'quilvori-story-speakers';
      const names = new Set(ui().state.lib.characters.map(card => card.name).filter(Boolean));
      for (const name of names) list.append(new Option(name));
      return list;
    }
    function paintForm() {
      if (!state.draft || (!dirty(state) && !same(state.draft.base, sourceRule(entry)))) state.draft = makeDraft();
      const draft = state.draft;
      const form = node('form', undefined, 'story-rule-form');
      const list = speakerList();
      const inputs = {};
      for (const name of ['speaker','reveal','alternative']) {
        const input = node('input');
        input.type = 'text'; input.id = 'quilvori-story-' + name;
        input.setAttribute('data-story-' + name, '');
        input.value = draft.fields[name];
        input.autocomplete = 'off';
        input.placeholder = t(name + 'Placeholder');
        if (name === 'speaker') input.setAttribute('list', list.id);
        if (name === 'reveal') input.required = true;
        inputs[name] = input;
        form.append(field(t(name), input, name === 'speaker' ? t('speakerHelp') : undefined));
      }
      form.append(list);
      const errorLine = node('p', undefined, 'story-error');
      errorLine.setAttribute('role', 'alert');
      const stale = () => !same(draft.base, sourceRule(entry));
      function error(message) {
        errorLine.textContent = message; errorLine.hidden = !message;
      }
      error(stale() ? t('changed') : '');
      const buttons = node('div', undefined, 'story-actions');
      const save = action(t('save'), 'save', null, 'btn btn-small btn-primary');
      save.type = 'submit';
      const cancel = action(t('discard'), 'cancel', () => {
        hideDraft(); state.mode = 'closed'; render(); editButton.focus({preventScroll:true});
      });
      buttons.append(save, cancel);
      if (rules.hasRule(entry)) buttons.append(action(t('remove'), 'remove', async () => {
        const expected = copy(draft.base);
        if (stale()) { error(t('changed')); return; }
        const answer = await ui().ask({title:t('remove'), body:t('removeHelp'),
          actions:[{id:'cancel',label:ui().t('取消')},{id:'remove',label:t('remove'),kind:'btn-danger'}]});
        if (answer !== 'remove' || !host.isConnected) return;
        try {
          onChange(null, expected); hideDraft();
          root.TAStoryReplay.mount(replayHost, {book, entry});
          delete state.rehearsal; state.mode = 'closed'; render(); editButton.focus({preventScroll:true});
        } catch (problem) { error(ui().t(problem.message)); }
      }, 'btn btn-small btn-danger'));
      for (const [name,input] of Object.entries(inputs)) input.oninput = () => {
        draft.fields[name] = input.value;
        unsaved.hidden = !dirty(state);
        error(stale() ? t('changed') : '');
        trackDraft(state);
      };
      form.onsubmit = event => {
        event.preventDefault();
        if (stale()) { error(t('changed')); return; }
        const candidate = {version:1, id:rule()?.id ?? root.TAStore.uid('story'), ...draft.fields};
        const normalized = rules.rule({stExtensions:{quilvori_story:candidate}});
        if (!normalized) {
          error(t('invalidActions'));
          (candidate.reveal.trim() ? inputs.alternative : inputs.reveal).focus(); return;
        }
        try {
          onChange(normalized, draft.base); hideDraft();
          root.TAStoryReplay.mount(replayHost, {book, entry});
          state.mode = 'play'; render(); playButton.focus({preventScroll:true});
        } catch (problem) { error(ui().t(problem.message)); }
      };
      form.append(errorLine, buttons);
      body.append(form);
    }
    function paintPlay(current) {
      const signature = JSON.stringify(current);
      if (state.rehearsal?.signature !== signature) {
        state.rehearsal = {signature, route:'start', messages:{}, speaker:current.speaker};
      }
      const scene = state.rehearsal;
      const panel = node('div', undefined, 'story-rehearsal');
      if (dirty(state)) panel.append(node('p', t('savedOnly'), 'help'));
      const list = speakerList();
      const speaker = node('input');
      speaker.type = 'text'; speaker.value = scene.speaker; speaker.placeholder = t('speakerPlaceholder');
      speaker.id = 'quilvori-story-play-speaker'; speaker.setAttribute('list', list.id);
      speaker.setAttribute('data-story-play-speaker', '');
      const controls = node('div', undefined, 'story-actions');
      const outcomes = node('div', undefined, 'story-outcome');
      outcomes.setAttribute('aria-live','polite');
      const status = node('strong'); status.setAttribute('data-story-status','');
      const evidence = node('p');
      const excerpt = node('blockquote');
      const note = node('p', t('prediction'), 'help');
      outcomes.append(status, evidence, excerpt, note);
      const choices = ['reveal', ...(current.alternative ? ['alternative'] : [])];
      for (const choice of choices) {
        const button = action(current[choice], 'choice', () => {
          const mes = current[choice];
          scene.messages[choice] = {is_user:true, mes, extra:{quilvori_story_event:rules.marker(current,choice,mes)}};
          scene.route = choice; update(); back.focus({preventScroll:true});
        }, choice === 'reveal' ? 'btn btn-small btn-primary' : 'btn btn-small');
        button.dataset.storyChoice = choice;
        controls.append(button);
      }
      const history = node('div', undefined, 'story-play-history');
      const back = action(t('back'), 'back', () => {
        scene.route = 'start'; update(); controls.querySelector('button').focus({preventScroll:true});
      });
      const select = node('select'); select.setAttribute('data-story-branch','');
      const routes = field(t('routes'), select);
      select.onchange = () => { scene.route = select.value; update(); };
      speaker.oninput = () => { scene.speaker = speaker.value; update(); };
      history.append(back, routes);
      function update() {
        const messages = scene.messages[scene.route] ? [scene.messages[scene.route]] : [];
        const result = rules.decision(current, messages, scene.speaker);
        const enabled = rules.authoredEnabled(entry);
        const eligible = enabled && result.status === 'eligible';
        outcomes.dataset.eligible = String(eligible);
        status.textContent = t(!enabled ? 'disabled' : result.status === 'other-speaker' ? 'otherSpeaker' : eligible ? 'eligible' : 'locked');
        evidence.textContent = result.choice ? t('source',{turn:result.turn, action:current[result.choice]})
          : scene.route === 'start' ? t('start') : current[scene.route];
        const text = eligible ? entry.content || '' : '';
        if (excerpt.textContent !== text) excerpt.textContent = text;
        excerpt.hidden = !excerpt.textContent;
        controls.hidden = scene.route !== 'start';
        back.disabled = scene.route === 'start';
        const options = Object.keys(scene.messages);
        routes.hidden = !options.length;
        select.replaceChildren(new Option(t('start'), 'start'), ...options.map(choice => new Option(current[choice],choice)));
        select.value = scene.route;
      }
      panel.append(field(t('trySpeaker'),speaker),list,controls,outcomes,history);
      body.append(panel); update();
    }
    function render() {
      const current = rule();
      const invalid = !current && rules.hasRule(entry);
      summary.textContent = current ? t('ruleSummary',{speaker:current.speaker || t('speakerPlaceholder'), action:current.reveal})
        : t(invalid ? 'invalid' : 'empty');
      editButton.textContent = t(current ? 'edit' : invalid ? 'repair' : 'add');
      playButton.hidden = !current;
      if (!current && state.mode === 'play') state.mode = 'closed';
      editButton.setAttribute('aria-expanded',String(state.mode === 'edit'));
      playButton.setAttribute('aria-expanded',String(state.mode === 'play'));
      unsaved.hidden = !dirty(state);
      body.replaceChildren();
      body.hidden = state.mode === 'closed';
      if (state.mode === 'edit') paintForm();
      if (state.mode === 'play' && current) paintPlay(current);
    }
    render();
  }
  root.TAStoryEditor = {mount, kitButton, firstPending, guardUnload, reconcileBooks};
})(globalThis);
