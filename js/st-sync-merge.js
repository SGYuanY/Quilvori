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

  // A card update is a two-way overlay. Native book entries and embedded
  // scripts have stable identities. Other arrays replace their targets.
  function overlay(before,after) {
    if (!object(after)) return after;
    const result=object(before) ? {...before} : {};
    for (const [key,value] of Object.entries(after)) {
      if (['__proto__','constructor','prototype'].includes(key)) fail('invalid-card');
      result[key]=overlay(result[key],value);
    }
    return result;
  }
  // Some v1 producers emit null for absent containers. Only the schema
  // containers are optional here. Preserve explicit nulls inside vendor data.
  function withExtensions(row) {
    if (!object(row)) fail('invalid-card');
    if (row.extensions===null) {
      const {extensions,...rest}=row;
      return rest;
    }
    if (row.extensions!==undefined && !object(row.extensions)) fail('invalid-card');
    return row;
  }
  function indexedEntries(book) {
    if (!object(book) || !Array.isArray(book.entries)) fail('invalid-card');
    const entries=new Map();
    for (const row of book.entries) {
      const key=idKey(row?.id ?? row?.uid);
      if (!object(row) || key===undefined || entries.has(key) ||
          (row.uid!=null && !sameId(row.uid,key))) fail('invalid-card');
      entries.set(key,row);
    }
    return entries;
  }
  function mergeCard(before,after,options={}) {
    const fields={...withExtensions(after?.data)};
    if (fields.character_book===null) delete fields.character_book;
    if (fields.character_book!==undefined) fields.character_book=withExtensions(fields.character_book);
    after={...after,data:fields};
    const next=overlay(before,after), data=next.data, old=before?.data ?? {};
    const ext=old.extensions ?? {}, incoming=after.data.extensions;
    if (after.data.character_book!=null) {
      const entries=indexedEntries(after.data.character_book);
      const prior=old.character_book==null ? new Map() : indexedEntries(old.character_book);
      data.character_book.entries=Array.from(entries,([id,row])=>overlay(prior.get(id),withExtensions(row)));
    }
    // Empty wire defaults are emitted for a card without a linked book or
    // depth note. Empty ordinary authored fields, including arrays, are edits.
    if (object(data.extensions)) {
      if (Object.hasOwn(ext,'fav')) data.extensions.fav=ext.fav;
      if (!after.data.character_book && ext.world && !incoming?.world) data.extensions.world=ext.world;
      if (options?.clearDepthPrompt!==true && object(ext.depth_prompt) && !incoming?.depth_prompt?.prompt) {
        // Ignore only the empty native defaults. Both sides can still carry
        // fields belonging to another extension inside the same object.
        const additions=object(incoming?.depth_prompt) ? {...incoming.depth_prompt} : {};
        for (const key of ['prompt','depth','role']) delete additions[key];
        data.extensions.depth_prompt=overlay(ext.depth_prompt,additions);
      }
      if (incoming && Object.hasOwn(incoming,'regex_scripts')) {
        data.extensions.regex_scripts=mergeStickerScripts(ext.regex_scripts,incoming.regex_scripts,{cardUpdate:true});
      }
    }
    return next;
  }

  // An ID prefix alone cannot authorize scripts on a card. Recognize only
  // the workshop's literal alternatives and numbered, display-only images.
  function stickerParts(script) {
    if (!text(script?.id) || !script.id.startsWith('quilvori-sticker-') || !text(script.replaceString) ||
        !text(script.scriptName) || !script.scriptName.trim() ||
        script.markdownOnly!==true || script.promptOnly!==false || script.substituteRegex!==0 ||
        script.runOnEdit!==true || !sameValue(script.placement,[2]) || !sameValue(script.trimStrings,[])) return;
    const image=/<img class="quilvori-sticker" src="(\/characters\/([^"/<>]+)\/([^"/<>]+))" alt="([^"<>]*)">/g;
    const paths=[], patterns=[], markup=[], tags=[];
    for (const [html,url,folder,file,alt] of script.replaceString.matchAll(image)) {
      try {
        if ([folder,file].some(part=>encodeURIComponent(assets().segment(decodeURIComponent(part)))!==part)) return;
      } catch { return; }
      if (!alt || /[${}\r\n]/.test(alt)) return;
      const tag=alt.replace(/&#36;/g,'$').replace(/&#39;/g,"'").replace(/&#123;/g,'{').replace(/&#125;/g,'}')
        .replace(/&quot;/g,'"').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&');
      const literal=tag.replace(/[.*+?^${}()|[\]\\/]/g,'\\$&');
      paths.push(url);
      tags.push(tag);
      patterns.push('(\\[)(?:表情|sticker):'+literal+'\\]');
      markup.push(html);
    }
    if (!paths.length || script.findRegex!=='/'+patterns.join('|')+'/gi') return;
    const expected=markup.length===1 ? markup[0] : markup.map((html,i)=>'{{if::$'+(i+1)+'::'+html+'}}').join('');
    if (expected===script.replaceString) return {paths,tags};
  }
  function mergeStickerScripts(current=[],incoming,{cardUpdate=false}={}) {
    if (!Array.isArray(current) || !Array.isArray(incoming)) fail('invalid-card');
    const byId=lookup(current,script=>idKey(script?.id)), seen=new Set(), result=current.slice();
    // A full card update can clear a list or edit any of its members. Require
    // replacement consent for deletion or ambiguous IDs on either side.
    // Appending a verified sticker to a legacy export keeps its old semantics.
    if (cardUpdate && current.length && (!incoming.length ||
        current.some(row=>byId(idKey(row?.id))===undefined))) fail('invalid-card');
    for (const script of incoming) {
      const id=idKey(script?.id);
      if (cardUpdate && id===undefined) fail('invalid-card');
      if (id!==undefined && seen.has(id)) fail('duplicate');
      seen.add(id);
      const index=byId(id);
      if (index===undefined) {
        if (id!==undefined || !current.some(row=>sameValue(row,script))) result.push(script);
      } else {
        if (stickerParts(script) && !stickerParts(current[index])) fail('invalid-card');
        result[index]=overlay(current[index],script);
      }
    }
    return result;
  }
  // Legacy v1 packs carry the rule beside the card. Move only rules whose
  // complete image set belongs to the reviewed pack into both PNG editions.
  function scopeStickers(bytes,scripts=[],images=[]) {
    const paths=new Set(images.map(({character,name})=>'/characters/'+encodeURIComponent(character)+'/'+encodeURIComponent(name)));
    const verified=script=>stickerParts(script)?.paths.every(url=>paths.has(url));
    const regex=[], embedded=[];
    for (const script of scripts) (verified(script)?embedded:regex).push(script);
    if (!paths.size) return {bytes,regex};
    const variants=root.TAPng.cardVariants(bytes);
    if (embedded.length) {
      if (!Object.keys(variants).length) fail('invalid-card');
      for (const card of Object.values(variants)) {
        const ext=card.data.extensions ??= {};
        ext.regex_scripts=mergeStickerScripts(ext.regex_scripts,embedded);
      }
      bytes=root.TAPng.writeCardVariants(bytes,variants);
    }
    const list=(variants.ccv3 ?? variants.chara)?.data?.extensions?.regex_scripts;
    if (!Array.isArray(list)) return {bytes,regex};
    const rules=list.filter(verified);
    if (!rules.length) return {bytes,regex};
    const scope={scripts:rules,manual:list.length!==rules.length};
    for (const card of Object.values(variants)) checkStickerScope(scope,card);
    return {bytes,regex,scope};
  }
  // Native consent applies to the entire card. Leave that choice to ST
  // whenever a merged card contains another, unreviewed embedded script.
  function checkStickerScope(scope,card) {
    if (!scope) return;
    const list=card?.data?.extensions?.regex_scripts;
    const expected=new Map(scope.scripts.map(row=>[idKey(row.id),row]));
    if (!Array.isArray(list) || list.length!==scope.scripts.length || list.length!==expected.size) {
      scope.manual=true;
      return;
    }
    for (const row of list) {
      const id=idKey(row?.id), script=expected.get(id);
      if (!script || !stickerParts(row) || row.findRegex!==script.findRegex || row.replaceString!==script.replaceString) {
        scope.manual=true;
        return;
      }
      expected.delete(id);
    }
  }
  // SillyTavern's existing grant covers every script on this avatar, including
  // replacements. Permit unchanged local scripts and reviewed workshop rules
  // only. Return the exact images needed before publishing an active change.
  function activeStickerPaths(before,after,scope) {
    const old=before?.data?.extensions?.regex_scripts ?? [];
    const next=after?.data?.extensions?.regex_scripts ?? [];
    if (sameValue(old,next)) return [];
    if (scope?.manual || !Array.isArray(old) || !Array.isArray(next)) fail('active-scripts');
    const prior=lookup(old,row=>idKey(row?.id)), seen=new Set(), paths=new Set();
    const approved=new Map(scope?.scripts.map(row=>[idKey(row.id),row]));
    for (const [index,row] of next.entries()) {
      const id=idKey(row?.id);
      if (id!==undefined && seen.has(id)) fail('active-scripts');
      seen.add(id);
      const saved=old[id===undefined ? index : prior(id)];
      if (saved && sameValue(saved,row)) continue;
      const reviewed=approved.get(id), parts=stickerParts(row);
      if (!reviewed || !parts || reviewed.findRegex!==row.findRegex ||
          reviewed.replaceString!==row.replaceString) fail('active-scripts');
      for (const url of parts.paths) paths.add(url);
    }
    return [...paths];
  }
  function stickerSettings(original,avatar,scope,selected) {
    avatarStem(avatar);
    const ext=extensionsOf(original,selected);
    const allowed=section(ext,'character_allowed_regex',[]), current=section(ext,'regex',[]);
    if (!allowed.every(text)) fail('invalid-settings');
    const ids=new Set(scope.scripts.map(script=>idKey(script.id)));
    const labels=new Set(scope.scripts.flatMap(script=>stickerParts(script).tags.map(stickerKey)));
    const conflicts=[], migrations=[];
    const regex=current.map(script=>{
      if (script?.disabled) return script;
      const parts=stickerParts(script);
      if (!parts) return script;
      if (ids.has(idKey(script.id))) migrations.push(script.scriptName);
      else if (parts.tags.some(tag=>labels.has(stickerKey(tag)))) conflicts.push(script.scriptName);
      else return script;
      // Retain native IDs, preset links and unknown settings for reversal.
      return {...script,disabled:true};
    });
    const enable=!scope.manual && !allowed.includes(avatar) && scope.scripts.some(row=>!row.disabled);
    const migrate=migrations.length || conflicts.length;
    const item={key:'scope',kind:'regex',scoped:true,identifier:avatar,manual:scope.manual,migrations,conflicts,
      name:scope.scripts.map(row=>row.scriptName).join(' · '),state:migrate?'update':enable?'create':'unchanged'};
    let data=original;
    if ((enable || migrate) && included(selected,item.key) && (!conflicts.length || selected!==undefined)) {
      const next={...ext};
      if (migrate) next.regex=regex;
      if (enable) next.character_allowed_regex=[...allowed,avatar];
      data={...original,extension_settings:next};
    }
    return {items:[item],data};
  }
  // ECMAScript Canonicalize for the workshop's /i (without /u) rule.
  function stickerKey(tag) {
    return tag.normalize('NFC').replace(/[\s\S]/g,char=>{
      const upper=char.toUpperCase();
      return upper.length!==1 || (char.charCodeAt(0)>=128 && upper.charCodeAt(0)<128) ? char : upper;
    });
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
      const index = byId(id) ?? (id?.startsWith('quilvori-sticker-') ? undefined : byName(script.scriptName));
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
    return finishRegex(settings,extensions,current,output,written,items);
  }

  // A native preset is an independent source. A shared name is never
  // permission to replace a global rule. Target indices refer to the
  // immutable settings snapshot, not to rows appended by this proposal.
  function presetRegex(settings, selections, makeId) {
    const extensions=settings?.extension_settings ?? {}, current=extensions.regex ?? [];
    if (!object(settings) || !object(extensions) || !Array.isArray(current)) fail('invalid-settings');
    const byId=lookup(current,row=>idKey(row?.id)), byName=new Map();
    current.forEach((row,i)=>{
      if (!text(row?.scriptName)) return;
      if (!byName.has(row.scriptName)) byName.set(row.scriptName,[]);
      byName.get(row.scriptName).push(i);
    });
    const names=new Set(byName.keys()), ids=new Set(current.map(row=>idKey(row?.id)));
    for (const {script} of selections) {
      names.add(script.scriptName);
      ids.add(idKey(script.id));
    }
    const output=current.slice(), written=new Set(), targets=new Set(), added=new Set(), items=[];
    for (const {key,script,action,target} of selections) {
      const fields={}, dropped=[];
      for (const [field,value] of Object.entries(script)) {
        if (!Object.hasOwn(regexFields,field)) {
          dropped.push(field);
          if (field==='stExtras' && object(value)) for (const k of Object.keys(value)) dropped.push('stExtras.'+k);
        } else if (regexFields[field](value)) fields[field]=value;
        else fail('invalid-file');
      }
      if (!fields.scriptName?.trim() || !fields.findRegex?.trim()) fail('invalid-file');
      const id=idKey(fields.id), match=byId(id), name=fields.scriptName;
      const collisions=(byName.get(name) ?? []).filter(i=>i!==match);
      const conflict=collisions.length>0 || added.has(name);
      const candidates=conflict && match!==undefined ? [match,...collisions] : collisions;
      const item={key,name,dropped,disabled:fields.disabled===true,match,conflict,candidates};
      items.push(item);
      let index=match;
      if (conflict) {
        if (action==='skip') { item.state='skip'; continue; }
        if (action==='rename') {
          let n=2;
          while (names.has(name+' ('+n+')')) n++;
          fields.scriptName=name+' ('+n+')';
          names.add(fields.scriptName);
          item.renamed=fields.scriptName;
          index=undefined;
        } else if (action==='overwrite' && candidates.includes(target)) index=target;
        else { item.state='unresolved'; continue; }
      } else if (action!==undefined) fail('profile-changed');
      const before=current[index];
      let nativeId=idKey(before?.id) ?? (match===undefined ? id : undefined);
      if (action==='rename' || nativeId===undefined) {
        const base=makeId(key);
        nativeId=base;
        for (let n=2;ids.has(nativeId);n++) nativeId=base+'-'+n;
        ids.add(nativeId);
      }
      // Preserve target-only compatibility fields and native references.
      // Imported extras never enter the global settings.
      if (written.has(nativeId) || (index!==undefined && targets.has(index))) fail('duplicate');
      if (idKey(before?.id)!==undefined) byId(nativeId); // Reject duplicate native IDs even on explicit name matches.
      const next={...before,...fields,id:nativeId};
      written.add(nativeId);
      if (index!==undefined) targets.add(index);
      added.add(next.scriptName);
      if (index===undefined) output.push(next);
      else output[index]=next;
      item.state=state(before,next);
      item.target=index;
    }
    return finishRegex(settings,extensions,current,output,written,items);
  }

  function finishRegex(settings,extensions,current,output,written,items) {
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

  // /api/sprites/get lowercases the stem and groups joy-1 and joy.soft under joy.
  const ST_DEFAULT_EXPRESSIONS = Object.freeze([
    'admiration','amusement','anger','annoyance','approval','caring','confusion','curiosity',
    'desire','disappointment','disapproval','disgust','embarrassment','excitement','fear','gratitude',
    'grief','joy','love','nervousness','optimism','pride','realization','relief','remorse','sadness','surprise','neutral',
  ]);
  const own = (row,key) => Object.hasOwn(row,key);
  const fold = name => name.normalize('NFC').toLowerCase();
  const reserved = new Set([...Object.getOwnPropertyNames(Object.prototype),'prototype'].map(fold));
  const assets = () => commonJS ? require('./st-bundle') : root.TAStBundle;
  function record(value, code = 'invalid-settings') {
    if (!object(value)) fail(code);
    const proto = Object.getPrototypeOf(value);
    if ((proto && (Object.getPrototypeOf(proto) !== null || proto.constructor?.prototype !== proto ||
         proto.constructor?.name !== 'Object')) ||
        ['__proto__','prototype','constructor'].some(key => own(value,key))) fail(code);
    return value;
  }
  function fields(row, keys) {
    record(row,'invalid-file');
    for (const key of Reflect.ownKeys(row)) {
      const property = Object.getOwnPropertyDescriptor(row,key);
      if (!keys.includes(key) || !property.enumerable || !own(property,'value')) fail('invalid-file');
    }
  }
  function safeName(value,suffix='') {
    if (!text(value) || !value || value.length>255 || value.trim()!==value ||
        /[\u0080-\u009f\ud800-\udfff]/u.test(value) || reserved.has(fold(value))) fail('invalid-name');
    const {segment} = assets();
    segment(value);
    if (suffix) segment(value+suffix);
    return value;
  }
  function avatarStem(avatar) {
    if (!/\.png$/i.test(safeName(avatar))) fail('invalid-name');
    return safeName(avatar.slice(0,-4));
  }
  function expressionLabel(filename) {
    if (!/\.(png|jpe?g|webp|avif|gif)$/i.test(safeName(filename))) fail('invalid-name');
    const stem = safeName(filename.slice(0,filename.lastIndexOf('.'))).normalize('NFC').toLowerCase();
    return safeName(stem.match(/^(.+?)(?:[-.].*?)?$/u)?.[1] ?? stem);
  }
  function names(values, convert, defaults=[]) {
    if (!Array.isArray(values)) fail('invalid-file');
    if (values.length>assets().maxFiles) fail('size');
    // IPC and JSON contain dense arrays of plain strings. Do not accept sparse
    // entries, custom iterators or toJSON hooks on direct JavaScript exports.
    if (Reflect.ownKeys(values).length!==values.length+1 || !Array.isArray(Object.getPrototypeOf(values))) fail('invalid-file');
    const seen = new Set(defaults), result = [];
    for (let i=0;i<values.length;i++) {
      const property = Object.getOwnPropertyDescriptor(values,i);
      if (!property?.enumerable || !own(property,'value')) fail('invalid-file');
      const name = convert(property.value), id = fold(name);
      if (!seen.has(id)) result.push(name);
      seen.add(id);
    }
    return result;
  }
  function deriveCustomExpressions(filenames) {
    return names(filenames,expressionLabel,ST_DEFAULT_EXPRESSIONS);
  }

  function extensionsOf(original, selected) {
    if (selected !== undefined) {
      try { Set.prototype.has.call(selected,''); } catch { fail('invalid-file'); }
    }
    return record(record(original).extension_settings ?? {});
  }
  function section(parent, key, fallback) {
    if (!own(parent,key)) return fallback;
    const value = parent[key];
    if (!Array.isArray(fallback)) return record(value);
    if (!Array.isArray(value)) fail('invalid-settings');
    return value;
  }
  function changeList(original, extensions, selected) {
    const items = [], updates = {};
    function add(key,kind,identifier,name,before,after) {
      const change = state(before,after);
      items.push({key,kind,identifier,name,state:change});
      return change!=='unchanged' && included(selected,key);
    }
    function result() {
      const data = Object.keys(updates).length ? {...original,extension_settings:{...extensions,...updates}} : original;
      return {data,items};
    }
    return {add,updates,result};
  }

  const expressionFields = ['customLabels','folderOverride','fallbackExpression','filterAvailable'];
  const bindingFields = ['enableExtension','sets'];
  function expressions(original, config, selected) {
    fields(config,['avatar',...expressionFields]);
    const ext = extensionsOf(original,selected), {add,updates,result} = changeList(original,ext,selected);
    const existing = section(ext,'expressions',{}), next = {};
    if (own(config,'avatar')) avatarStem(config.avatar);
    if (own(config,'customLabels')) {
      const labels = names(config.customLabels,value=>safeName(value).normalize('NFC'),ST_DEFAULT_EXPRESSIONS);
      const current = section(existing,'custom',[]);
      if (!current.every(text)) fail('invalid-settings');
      const positions=new Map(), removed=new Set();
      current.forEach((value,index)=>{
        const key=fold(value);
        if (!positions.has(key)) positions.set(key,[]);
        positions.get(key).push(index);
      });
      for (const [index,label] of labels.entries()) {
        const matches=positions.get(fold(label)), before=matches?.map(i=>current[i]);
        // ST groups by literal spelling. Repair a selected decomposed family
        // in its original position, leaving all other user labels untouched.
        const after=before?.every(value=>value===value.normalize('NFC')) ? before : [label];
        if (add('e'+index,'customLabel',label,label,before,after)) {
          const list=next.custom ??= current.slice();
          list[matches?.[0] ?? list.length]=label;
          for (const duplicate of matches?.slice(1) ?? []) removed.add(duplicate);
        }
      }
      if (removed.size) next.custom=next.custom.filter((_,index)=>!removed.has(index));
    }
    if (own(config,'folderOverride')) {
      const name = avatarStem(config.avatar), path = safeName(config.folderOverride);
      const overrides = section(ext,'expressionOverrides',[]);
      for (const row of overrides) {
        if (!text(record(row).name) || !text(row.path)) fail('invalid-settings');
      }
      const index = lookup(overrides,row=>row.name)(name);
      const before = overrides[index], after = {...before,name,path};
      if (add('folderOverride','folderOverride',name,path,before,after)) {
        const rows = updates.expressionOverrides = overrides.slice();
        rows[index ?? rows.length] = after;
      }
    }
    if (own(config,'fallbackExpression')) {
      const fallback = safeName(config.fallbackExpression).normalize('NFC'), before = existing.fallback_expression;
      if (before!=null && !text(before)) fail('invalid-settings');
      if (add('fallbackExpression','fallbackExpression','fallback_expression',fallback,before,fallback)) next.fallback_expression=fallback;
    }
    if (own(config,'filterAvailable')) {
      const value = config.filterAvailable, before = existing.filterAvailable;
      if (!flag(value)) fail('invalid-file');
      if (before!==undefined && !flag(before)) fail('invalid-settings');
      if (add('filterAvailable','filterAvailable','filterAvailable',String(value),before,value)) next.filterAvailable=value;
    }
    if (Object.keys(next).length) updates.expressions = {...existing,...next};
    return result();
  }

  function quickReplyBindings(original, bindings, selected) {
    fields(bindings,['avatar',...bindingFields]);
    const avatar = bindings.avatar;
    avatarStem(avatar);
    const sets = names(bindings.sets,value=>safeName(value,'.json'));
    if (!sets.length || (own(bindings,'enableExtension') && !flag(bindings.enableExtension))) fail('invalid-file');
    const ext = extensionsOf(original,selected), {add,updates,result} = changeList(original,ext,selected);
    const inactive = section(ext,'disabledExtensions',[]).includes('quick-reply');
    const quick = section(ext,'quickReplyV2',{}), configs = section(quick,'characterConfigs',{});
    const character = section(configs,avatar,{}), list = section(character,'setList',[]);
    if (own(quick,'isEnabled') && !flag(quick.isEnabled)) fail('invalid-settings');
    for (const row of list) {
      if (!text(record(row).set) || (own(row,'isVisible') && !flag(row.isVisible))) fail('invalid-settings');
    }
    const next = {};
    if (!inactive && bindings.enableExtension && add('enableExtension','enableExtension','isEnabled','true',quick.isEnabled,true)) {
      next.isEnabled = true;
    }
    const find = lookup(list,row=>row.set);
    let rows;
    for (const [i,set] of sets.entries()) {
      const index = find(set), before = list[index], after = {...before,set,isVisible:true};
      if (!add('q'+i,'quickReplySet',avatar,set,before,after)) continue;
      rows ??= list.slice();
      rows[index ?? rows.length] = after;
    }
    if (rows) next.characterConfigs = {...configs,[avatar]:{...character,setList:rows}};
    if (Object.keys(next).length) {
      // ST 1.19 falls back to its defaults (losing characterConfigs) if config
      // is absent. Match its first-load migration without touching a live config.
      if (!own(quick,'config')) {
        const legacy = ext.quickReply;
        const set = legacy?.selectedPreset ?? legacy?.name ?? 'Default';
        if (!text(set)) fail('invalid-settings');
        next.config = {setList:[{set,isVisible:true}]};
        if (!inactive && !own(ext,'quickReplyV2') && !own(next,'isEnabled') && flag(legacy?.quickReplyEnabled)) {
          next.isEnabled = legacy.quickReplyEnabled;
        }
      } else {
        section(record(quick.config),'setList',[]);
      }
      updates.quickReplyV2 = {...quick,...next};
    }
    const merged=result();
    if (inactive) for (const item of merged.items) item.quickDisabled=true;
    return merged;
  }

  // The caller supplies the verified avatar at the point of application.
  // It is never an author-controlled field of a portable settings object.
  function settings(original, patch, selected, scope) {
    fields(patch,['avatar','regex','expressionConfig','quickReplyBindings']);
    extensionsOf(original,selected);
    const target = own(patch,'avatar') ? {avatar:patch.avatar} : {};
    if (own(target,'avatar')) avatarStem(target.avatar);
    const items = [];
    let data = original;
    function append(result) {
      data = result.data;
      items.push(...result.items);
    }
    if (own(patch,'regex')) {
      const result = regex(data,patch.regex,selected);
      append({data:result.data,items:result.items.map(item=>({...item,kind:'regex'}))});
    }
    if (scope) append(stickerSettings(data,target.avatar,scope,selected));
    if (own(patch,'expressionConfig')) {
      fields(patch.expressionConfig,expressionFields);
      append(expressions(data,{...patch.expressionConfig,...target},selected));
    }
    if (own(patch,'quickReplyBindings')) {
      fields(patch.quickReplyBindings,bindingFields);
      append(quickReplyBindings(data,{...patch.quickReplyBindings,...target},selected));
    }
    return {data,items};
  }

  // Reject references to resources outside the reviewed selection. Reuse this
  // check in the desktop main process and both v1 pack decoders.
  function checkSettingsTargets(patch, sprites, replyNames) {
    settings({},patch);
    const folder = patch.expressionConfig?.folderOverride;
    if (folder!==undefined && !sprites.some(image=>image.character===folder)) fail('invalid-layout');
    if (patch.quickReplyBindings) {
      const available = new Set(replyNames);
      if (patch.quickReplyBindings.sets.some(set=>!available.has(set))) fail('invalid-layout');
    }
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

  const api = {portraitBytes:bytes=>root.TAPng.portraitBytes(bytes),mergeCard,mergeStickerScripts,stickerParts,scopeStickers,checkStickerScope,activeStickerPaths,stickerKey,
    regex,presetRegex,preset,markerIds,ST_DEFAULT_EXPRESSIONS,expressionLabel,deriveCustomExpressions,
    expressions,quickReplyBindings,settings,checkSettingsTargets};
  if (commonJS) module.exports = api;
  else root.TAStSyncMerge = api;
})(globalThis);
