/* Native SillyTavern JSON transformations shared by the desktop planner and ZIP export.
   Never expose an entire settings file or provider preset to the renderer. */
(function (root) {
  'use strict';
  const commonJS = typeof module !== 'undefined' && module.exports;
  const {idKey, sameId, sameValue} = commonJS ? require('./store') : root.TAStore;
  const {presetToExport} = commonJS ? require('./prompt-presets') : root.TAPromptPresets;
  const object = value => value !== null && typeof value === 'object' && !Array.isArray(value) && !JSON.isRawJSON?.(value);
  const text = value => typeof value === 'string';
  const flag = value => typeof value === 'boolean';
  const fail = code => { throw Object.assign(new Error(code), {code}); };
  const state = (before, after) => before == null ? 'create' : sameValue(before, after) ? 'unchanged' : 'update';
  const included = (selected, key) => selected === undefined || selected.has(key);

  // Duplicates already present on disk are harmless unless a write would be ambiguous.
  function lookup(rows, keyOf) {
    const indices = new Map();
    rows.forEach((row, i) => {
      const key = keyOf(row);
      if (key !== undefined) indices.set(key, indices.has(key) ? null : i);
    });
    return key => {
      const index = indices.get(key);
      if (index === null) fail('duplicate');
      return index;
    };
  }

  const depth = value => value === null || Number.isFinite(value) ||
    (text(value) && value.trim() && Number.isFinite(Number(value)));
  const regexFields = {
    id:value => value == null || value === '' || idKey(value) !== undefined, scriptName:text, findRegex:text, replaceString:text,
    trimStrings:value => Array.isArray(value) && value.every(text),
    placement:value => Array.isArray(value) && value.every(Number.isSafeInteger),
    disabled:flag, markdownOnly:flag, promptOnly:flag, runOnEdit:flag,
    substituteRegex:Number.isFinite, minDepth:depth, maxDepth:depth,
  };

  function regex(settings, scripts, selected) {
    const extensions = settings?.extension_settings ?? {}, current = extensions.regex ?? [];
    if (!object(settings) || !object(extensions) || !Array.isArray(current)) fail('invalid-settings');
    if (!Array.isArray(scripts)) fail('invalid-file');
    const byId = lookup(current, row => idKey(row?.id)), byName = lookup(current, row => row?.scriptName);
    const output = current.slice(), ids = new Set(), targets = new Set(), items = [];
    const written = new Set();
    for (const script of scripts) {
      if (!object(script) || !text(script.scriptName) || !script.scriptName.trim() || !text(script.findRegex) ||
          !Object.keys(script).every(field => Object.hasOwn(regexFields,field) && regexFields[field](script[field]))) {
        fail('invalid-file');
      }
      const id = idKey(script.id);
      const index = byId(id) ?? byName(script.scriptName);
      if ((id !== undefined && ids.has(id)) || (index !== undefined && targets.has(index))) fail('duplicate');
      ids.add(id);
      targets.add(index);
      const before = current[index], next = {...before, ...script};
      // Regex presets refer to the target's native ID even on a name match.
      // ST assigns UUIDs to falsy IDs at startup. Canonicalize the selected
      // native targets at the persistence boundary, including numeric zero.
      const nativeId = idKey(before?.id) ?? id;
      if (nativeId === undefined) delete next.id;
      else next.id = nativeId;
      const key = 'r' + items.length;
      items.push({key, identifier:id ?? '', name:script.scriptName, state:state(before, next)});
      if (!included(selected,key)) continue;
      if (nativeId !== undefined) written.add(nativeId);
      if (index === undefined) output.push(next);
      else output[index] = next;
    }
    if (sameValue(current,output)) return {data:settings,items};
    const updated = {...extensions,regex:output};
    // ST applies preset.global with strict equality. Change only references to
    // selected global scripts, never scoped or provider-specific script IDs.
    if (Array.isArray(extensions.regex_presets)) {
      const normalize = id => Number.isSafeInteger(id) && written.has(String(id)) ? String(id) : id;
      updated.regex_presets = extensions.regex_presets.map(preset => {
        if (!object(preset)) return preset;
        const next = {...preset};
        if (Array.isArray(preset.global)) next.global = preset.global.map(row =>
          object(row) && normalize(row.id) !== row.id ? {...row,id:normalize(row.id)} : row);
        if (Array.isArray(preset.scripts)) next.scripts = preset.scripts.map(normalize);
        return next;
      });
    }
    return {data:{...settings,extension_settings:updated},items};
  }

  // These are native file fields, independent of the workshop's display language.
  // Leave provider, credentials and model selection to SillyTavern.
  const defaults = {
    temperature:1, frequency_penalty:0, presence_penalty:0, top_p:1, top_k:0, top_a:0, min_p:0,
    repetition_penalty:1, openai_max_context:4095, openai_max_tokens:300, seed:-1, n:1, stream_openai:true,
    wi_format:'{0}', scenario_format:'{{scenario}}', personality_format:'{{personality}}',
  };
  const markerNames = {
    main:'Main Prompt', worldInfoBefore:'World Info (before)', personaDescription:'Persona Description',
    charDescription:'Char Description', charPersonality:'Char Personality', scenario:'Scenario',
    worldInfoAfter:'World Info (after)', dialogueExamples:'Chat Examples', chatHistory:'Chat History',
  };
  const markerIds = Object.freeze(Object.keys(markerNames));
  const globalScope = 100001;
  const keyOf = row => idKey(row?.identifier);

  function insert(rows, entries, before = 'chatHistory') {
    if (!entries.length) return;
    const index = rows.findIndex(item => sameId(item?.identifier,before));
    rows.splice(index < 0 ? rows.length : index, 0, ...entries);
  }

  function completeMarkers(rows, order) {
    for (const [i, identifier] of markerIds.entries()) {
      const position = rows.findIndex(row => sameId(row?.identifier,identifier));
      if (position >= 0) {
        // Earlier ST presets may represent main as a regular system prompt.
        // Preserve its content, flags and any third-party metadata.
        if (!order) {
          const row = rows[position];
          if (identifier === 'main' && (text(row.atelier_kind) || (row.marker !== true && text(row.content) && row.content.trim()))) {
            rows[position] = {...row,marker:false,atelier_kind:row.atelier_kind || 'system'};
          } else if (row.marker !== true) rows[position] = {...row,marker:true};
        }
        continue;
      }
      const next = markerIds.slice(i+1).find(id => rows.some(row => sameId(row?.identifier,id)));
      const main = identifier === 'main' ? {content:"Write {{char}}'s next reply in a fictional chat between {{char}} and {{user}}."} : {};
      const row = order ? {identifier,enabled:true} :
        {identifier, name:markerNames[identifier], system_prompt:true, role:'system', marker:true, ...main};
      insert(rows,[row],next);
    }
  }

  function nativeBlocks(source) {
    if (!object(source) || !Array.isArray(source.blocks) || (source.name != null && !text(source.name)) ||
        idKey(source.stOrderCharacterId ?? globalScope) === undefined ||
        (source.disabledIdentifiers != null && !Array.isArray(source.disabledIdentifiers))) fail('invalid-preset');
    for (const block of source.blocks) {
      if (!object(block) || idKey(block.stIdentifier ?? block.id) === undefined ||
          ['name','content','kind','role'].some(k => block[k] != null && !text(block[k])) ||
          ['enabled','stOrderOmitted'].some(k => block[k] != null && !flag(block[k]))) fail('invalid-preset');
      const settings = block.stSettings ?? {}, triggers = settings.injection_trigger ?? [];
      if (!object(settings) || !Array.isArray(triggers) || !triggers.every(text) ||
          ['system_prompt','forbid_overrides'].some(k => settings[k] != null && !flag(settings[k])) ||
          ['injection_order','injection_depth','injection_position'].some(k =>
            settings[k] != null && !Number.isSafeInteger(settings[k]))) fail('invalid-preset');
    }
    const {prompts} = presetToExport(source);
    const blocks = new Map();
    prompts.forEach((prompt,i) => {
      const id = keyOf(prompt);
      if (blocks.has(id)) fail('duplicate');
      blocks.set(id,{prompt, omit:source.blocks[i].stOrderOmitted && !prompt.enabled});
    });
    // An inactive section only owns the enabled flag, never the target's prose.
    for (const identifier of source.disabledIdentifiers ?? []) {
      const id = idKey(identifier);
      if (id === undefined || markerIds.includes(id)) fail('invalid-preset');
      if (blocks.has(id)) fail('duplicate');
      blocks.set(id,{disable:true});
    }
    return blocks;
  }

  function scopeFor(data, requested, standalone) {
    const scopes = data.prompt_order;
    const find = lookup(scopes, row => idKey(row?.character_id));
    const index = find(idKey(requested)) ?? find(idKey(globalScope));
    if (index !== undefined) {
      if (!Array.isArray(scopes[index]?.order)) fail('invalid-preset');
      return scopes[index];
    }
    // Never repurpose an unrelated character's order. If no order exists at all,
    // retain the preset's existing prompts when constructing its first scope.
    const order = standalone ? [] : data.prompts
      .filter(row => keyOf(row) !== undefined && (!scopes.length || row.marker || row.identifier === 'main'))
      .map(row => ({identifier:row.identifier,enabled:row.enabled !== false}));
    return {character_id:requested, order};
  }

  // Reordering an independent preset should leave other authors' slots in place.
  function arrange(rows, ranks) {
    const ordered = rows.filter(row => ranks.has(keyOf(row)))
      .sort((a,b) => ranks.get(keyOf(a)) - ranks.get(keyOf(b)));
    let index = 0;
    return rows.map(row => ranks.has(keyOf(row)) ? ordered[index++] : row);
  }

  // PromptManager reads DOM IDs as strings. A prompt may occur in multiple
  // character orders. Rewrite every reference to a selected prompt together,
  // but leave unchecked and unrelated injection targets byte-for-byte intact.
  function normalizeIdentifiers(rows, selected) {
    const seen = new Set();
    return rows.map(row => {
      const id = keyOf(row);
      if (id === undefined || (selected && !selected.has(id))) return row;
      if (seen.has(id)) fail('duplicate');
      seen.add(id);
      return row.identifier === id ? row : {...row,identifier:id};
    });
  }

  function preset(existing, presets, mode, selected) {
    const standalone = mode === 'standalone';
    if ((!standalone && mode !== 'inject') || !Array.isArray(presets) || !presets.length ||
        (standalone && presets.length !== 1)) fail('invalid-preset');
    if (existing !== null && !object(existing)) fail('invalid-preset');
    if (!standalone && !Array.isArray(existing?.prompts)) fail('invalid-preset');
    const {prompts = [], prompt_order:scopes = []} = existing ?? {};
    if (!Array.isArray(prompts) || !Array.isArray(scopes)) fail('invalid-preset');
    const originalMain = prompts.find(row => row?.identifier === 'main');
    const protectedMain = originalMain?.marker && !text(originalMain.atelier_kind);
    const data = {...(existing ?? defaults), prompts:prompts.slice(),
      prompt_order:scopes.map(scope => Array.isArray(scope?.order) ? {...scope,order:scope.order.slice()} : scope)};
    const items = [], seen = new Set(), ranks = new Map(), chosen = new Set();
    const numericRefs = new Set();
    for (const scope of scopes) if (Array.isArray(scope?.order)) {
      for (const row of scope.order) if (Number.isSafeInteger(row?.identifier)) numericRefs.add(keyOf(row));
    }
    for (const source of presets) {
      const blocks = nativeBlocks(source);
      const requested = standalone ? globalScope : source.stOrderCharacterId ?? globalScope;
      const scope = scopeFor(data,requested,standalone);
      const newScope = !data.prompt_order.includes(scope);
      let applied = false;
      if (standalone) {
        completeMarkers(data.prompts,false);
        completeMarkers(scope.order,true);
      }
      const findPrompt = lookup(data.prompts,keyOf), findOrder = lookup(scope.order,keyOf);
      const newPrompts = [], newOrder = [];
      for (const [id,{prompt,disable,omit}] of blocks) {
        if (seen.has(id)) fail('duplicate');
        seen.add(id);
        const i = findPrompt(id), j = findOrder(id), before = data.prompts[i], entry = scope.order[j];
        if (disable && !before) continue;
        // ST also exports a configurable main prompt. Independent presets keep
        // its authored text on the main slot, never as a duplicate identifier.
        const main = id === 'main';
        const authoredMain = main && standalone && !protectedMain;
        if ((before?.marker && !authoredMain) || (markerIds.includes(id) && !main)) fail('invalid-preset');
        const identifier = id;
        const next = disable ? {...before,identifier,enabled:false} : {...before,...prompt,identifier};
        if (main && standalone) next.marker = false;
        const ordered = omit && !entry ? undefined : {...entry,identifier,enabled:next.enabled};
        const key = 'b' + items.length;
        const change = !before ? 'create' : newScope || numericRefs.has(id) ? 'update' : state([before,entry],[next,ordered]);
        items.push({key,identifier:id,name:text(next.name) ? next.name : id,state:change});
        if (!standalone && !included(selected,key)) continue;
        applied = true;
        chosen.add(id);
        if (!disable && !main) ranks.set(id,ranks.size);
        if (before) data.prompts[i] = next;
        else newPrompts.push(next);
        if (entry) scope.order[j] = ordered;
        else if (ordered) newOrder.push(ordered);
      }
      insert(data.prompts,newPrompts);
      insert(scope.order,newOrder);
      if (newScope && (standalone || applied)) data.prompt_order.push(scope);
      if (standalone) {
        if (!items.length && source.disabledIdentifiers?.length) return {data:existing,items:[]};
        data.prompts = arrange(normalizeIdentifiers(data.prompts),ranks);
        for (const owner of data.prompt_order) {
          if (Array.isArray(owner?.order)) owner.order = normalizeIdentifiers(owner.order);
        }
        scope.order = arrange(scope.order,ranks);
        const key = 'preset';
        return {data:included(selected,key) ? data : existing,
          items:[{key,name:source.name ?? '',state:state(existing,data)}]};
      }
    }
    if (chosen.size) for (const scope of data.prompt_order) {
      if (Array.isArray(scope?.order)) scope.order = normalizeIdentifiers(scope.order,chosen);
    }
    return {data:chosen.size ? data : existing,items};
  }

  const api = {regex,preset,markerIds};
  if (commonJS) module.exports = api;
  else root.TAStSyncMerge = api;
})(globalThis);
