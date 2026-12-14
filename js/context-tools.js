/* Local estimates and deterministic world-info analysis. Never calls a provider. */
(function (root) {
  'use strict';
  const words = /[\p{L}\p{N}_]/u;
  const wide = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}]/u;
  // Family-level approximations. Keep the original per-code-point arithmetic for balanced.
  const tokenProfiles = Object.freeze({
    balanced: Object.freeze({wide:1.4, latin:.25, otherWord:.55, space:.23, symbol:.65, emoji:2}),
    openai:   Object.freeze({wide:.95, latin:.25, otherWord:.45, space:.16, symbol:.56, emoji:1.8}),
    claude:   Object.freeze({wide:1.25, latin:.28, otherWord:.52, space:.20, symbol:.70, emoji:2.2}),
    gemini:   Object.freeze({wide:1.05, latin:.24, otherWord:.47, space:.18, symbol:.60, emoji:1.7}),
    deepseek: Object.freeze({wide:.75, latin:.29, otherWord:.50, space:.17, symbol:.62, emoji:2}),
  });
  const weightsFor = profile => Object.hasOwn(tokenProfiles,profile) ? tokenProfiles[profile] : tokenProfiles.balanced;
  function tokenWeight(ch, weights = tokenProfiles.balanced) {
    if (wide.test(ch)) return weights.wide;
    if (/\p{Extended_Pictographic}/u.test(ch)) return weights.emoji;
    if (words.test(ch)) return ch.charCodeAt(0) > 127 ? weights.otherWord : weights.latin;
    return /\s/u.test(ch) ? weights.space : weights.symbol;
  }
  function estimate(value, profile = 'balanced') {
    const weights = weightsFor(profile);
    let chars = 0, units = 0;
    for (const ch of String(value ?? '')) { chars++; units += tokenWeight(ch,weights); }
    return { chars, tokens: Math.ceil(units) };
  }
  const sizes = new WeakMap();
  function entrySize(entry, profile = 'balanced') {
    const content = entry.content ?? '', weights = weightsFor(profile);
    let cached = sizes.get(entry);
    if (!cached || cached.content !== content) {
      cached = {content, profiles:new Map()};
      sizes.set(entry,cached);
    }
    if (!cached.profiles.has(weights)) cached.profiles.set(weights,estimate(content,profile));
    return cached.profiles.get(weights);
  }
  function totals(book, profile) {
    const stats = {tokens:0, chars:0, enabled:0, constants:0, constantTokens:0, constantChars:0};
    for (const entry of book.entries) {
      const size = entrySize(entry,profile);
      stats.tokens += size.tokens; stats.chars += size.chars;
      if (entry.enabled === false) continue;
      stats.enabled++;
      if (entry.constant) {
        stats.constants++; stats.constantTokens += size.tokens; stats.constantChars += size.chars;
      }
    }
    return stats;
  }
  const keysOf = list => (Array.isArray(list) ? list : []).map(key=>String(key).trim()).filter(Boolean);
  const unsupportedKey = key => /^\/.+\/[dgimsuvy]*$/s.test(key) || key.includes('{{');
  const externalTextFields=['matchPersonaDescription','matchCharacterDescription','matchCharacterPersonality',
    'matchCharacterDepthPrompt','matchScenario','matchCreatorNotes'];
  function match(text, key, entry) {
    if (!key || unsupportedKey(key)) return false;
    const source = entry.caseSensitive ? text : text.toLowerCase();
    const needle = entry.caseSensitive ? key : key.toLowerCase();
    if (!entry.matchWholeWords || /\s/.test(needle)) return source.includes(needle);
    const literal = needle.replace(/[.*+?^\x24\x7b\x7d()|[\]\\]/g, '\\$&');
    return new RegExp('(?:^|\\W)(' + literal + ')(?:$|\\W)', 'u').test(source);
  }
  // A regex or macro can still match at runtime. Only make a definitive
  // decision if the known literal hits and misses settle this secondary rule.
  function secondaryPass(logic, hits, unknown, count) {
    const misses = count - hits - unknown;
    switch (logic) {
      case 1: return misses > 0 || (unknown ? null : false); // NOT ALL
      case 2: return hits ? false : unknown ? null : true;     // NOT ANY
      case 3: return misses ? false : unknown ? null : true;   // AND ALL
      default: return hits > 0 || (unknown ? null : false);   // AND ANY
    }
  }
  function activationText(content) {
    let activation = '';
    if (content.startsWith('@@')) {
      // Native world info consumes consecutive directive lines. A triple-@
      // fallback is considered only after an unknown directive.
      const lines=content.split('\n');
      let fallback=false;
      for (let i=0;i<lines.length;i++) {
        const line=lines[i];
        if (!line.startsWith('@@')) return {text:lines.slice(i).join('\n'),activation};
        if (line.startsWith('@@@') && !fallback) continue;
        const directive=line.startsWith('@@@') ? line.slice(1) : line;
        fallback=!directive.startsWith('@@activate') && !directive.startsWith('@@dont_activate');
        if (directive==='@@activate' || (directive==='@@dont_activate' && !activation)) activation=directive;
      }
    }
    // The native parser retains the original text when every line is a directive.
    return {text:content,activation};
  }
  function trigger({entry,text,activation,storyStatus}, sources, round, delay, recursion, probe) {
    const settings = entry.stSettings || {};
    const possibleSticky=probe && Number(settings.sticky)>0;
    if (entry.enabled === false) return {reason:'已停用'};
    if (storyStatus && storyStatus!=='eligible' && !(probe && storyStatus==='noEvents')) return {reason:'storyTurn.'+storyStatus};
    if (!text.trim() && !activation) return {reason:'空正文'};
    if (entry.position === 'outlet' && !entry.outletName) return {reason:'缺少出口名'};
    if (!possibleSticky && settings.useProbability !== false && Number(settings.probability ?? 100) === 0) return {reason:'概率为零'};
    if (!possibleSticky && round && recursion && settings.excludeRecursion) return {reason:'跳过递归'};
    const requiredDelay = Number(settings.delayUntilRecursion || 0);
    if (!possibleSticky && requiredDelay > 0 && (!round || requiredDelay > delay)) return {reason:'等待递归'};
    if (activation==='@@dont_activate') return {reason:'由 @@dont_activate 抑制'};
    if (entry.constant || activation==='@@activate') return {reason:'',hits:[],secondary:[],lines:[],parents:[]};
    if (possibleSticky || (probe && settings.vectorized)) return {reason:'',conditional:true,hits:[],secondary:[],lines:[],parents:[]};
    const keys = keysOf(entry.keys), secondary = keysOf(entry.secondaryKeys);
    const hits = keys.filter(key=>sources.some(row=>match(row.text,key,entry)));
    const unknownPrimary = keys.some(unsupportedKey);
    const mayExpand = probe && sources.some(row=>row.mayExpand);
    if (!hits.length && !(probe && (unknownPrimary || (mayExpand && keys.length))))
      return {reason:unknownPrimary ? '正则或宏需在酒馆验证' : '主关键词未命中'};
    const second = secondary.filter(key=>sources.some(row=>match(row.text,key,entry)));
    const matchedSources = sources.filter(row=>[...hits,...second].some(key=>match(row.text,key,entry)));
    const evidence = {hits, secondary:second, lines:matchedSources.filter(row=>row.line).map(row=>row.line), parents:matchedSources.filter(row=>row.id!=null).map(row=>row.id)};
    const certainSources = probe ? sources.filter(row=>!row.conditional) : sources;
    if (probe) evidence.conditional = !hits.some(key=>certainSources.some(row=>match(row.text,key,entry)));
    if (entry.selective && secondary.length) {
      const known = probe ? second.filter(key=>certainSources.some(row=>match(row.text,key,entry))).length : second.length;
      const unknown = mayExpand ? secondary.length-known : secondary.filter(unsupportedKey).length+second.length-known;
      const pass = secondaryPass(Number(entry.selectiveLogic ?? 0),known,unknown,secondary.length);
      if (pass === false || (pass === null && !probe)) return {...evidence,reason:pass === false ? '次关键词条件未满足' : '正则或宏需在酒馆验证'};
      if (pass === null) evidence.conditional = true;
    }
    return {...evidence,reason:''};
  }
  function runtimeChecks({entry,text,activation},reason) {
    const settings = entry.stSettings || {}, checks = [];
    if(reason==='storyTurn.noEvents')return ['storyTurn.noEvents'];
    if(reason?.startsWith('storyTurn.'))return [];
    if (entry.enabled === false || activation==='@@dont_activate' || (!text.trim() && !activation) ||
        (reason==='概率为零' && !(Number(settings.sticky)>0))) return [];
    if (reason === '正则或宏需在酒馆验证') checks.push('正则或宏关键词');
    if (text.includes('{{')) checks.push('正文宏展开');
    const probability = Number(settings.probability ?? 100);
    if (settings.useProbability !== false && probability > 0 && probability < 100) checks.push('概率抽取');
    if (settings.group) checks.push('分组抽选');
    if ([settings.sticky,settings.cooldown,settings.delay].some(n=>Number(n)>0)) checks.push('跨轮计时');
    if (settings.vectorized) checks.push('向量检索');
    if (settings.automationId || settings.triggers?.length || settings.characterFilter?.names?.length ||
      settings.characterFilter?.tags?.length || externalTextFields.some(key=>settings[key]===true)) checks.push('运行环境与外部上下文');
    return checks;
  }
  function simulate(book, dialogue, options = {}) {
    const scene=options.storyScene ? root.TAStoryTurn?.restoreScene(options.storyScene,dialogue) : null;
    // A structured message may span several lines. Only free-form samples use one line per turn.
    const transcript=scene ? scene.messages.map(msg=>msg.mes) : options.messageTexts ?? String(dialogue || '').split(/\r?\n/);
    const lines = transcript.map((text,i)=>({text,line:i+1})).filter(row=>row.text.trim());
    const limit = Math.max(0, Math.floor(Number(options.budget ?? 2048) || 0));
    const uids=root.TAFormats.entryNumbers(book.entries);
    const rules=root.TAStoryRules;
    const seen=new Set(),duplicates=new Set();
    for(const entry of book.entries){
      const rule=rules?.rule(entry);
      if(rule){if(seen.has(rule.id))duplicates.add(rule.id);seen.add(rule.id);}
    }
    const evaluate=scene && seen.size ? rules.evaluator(scene.messages,scene.speaker) : null;
    const candidates=book.entries.map((entry,index)=>{
      const parsed=activationText(String(entry.content ?? ''));
      // Object.keys(native.entries) enumerates array-index UIDs numerically,
      // followed by larger (non-index) UIDs in original insertion order.
      const nativeRank=uids[index]<0xffffffff ? uids[index] : 0xffffffff+index;
      const size=parsed.text===entry.content ? entrySize(entry,options.tokenProfile) : estimate(parsed.text,options.tokenProfile);
      let storyStatus='';
      if(rules?.hasRule(entry)){
        const rule=rules.rule(entry);
        if(!rule || duplicates.has(rule.id))storyStatus='invalidRule';
        else if(!rules.authoredEnabled(entry))storyStatus='disabled';
        else storyStatus=evaluate?evaluate(rule).status:'noEvents';
      }
      return {entry,index,nativeRank,...parsed,size,storyStatus};
    });
    candidates.sort((a,b)=>(b.entry.order ?? 100)-(a.entry.order ?? 100) || a.nativeRank-b.nativeRank);
    const scan=probe=>scanCandidates(candidates,lines,limit,options,probe);
    if (options.probeRecursion) return scan(true);
    const result=scan(false);
    if (result.verifyInST.length) {
      const probe=scan(true);
      const uncertain=new Set(result.verifyInST.map(row=>row.entry));
      const possible=new Set(probe.selected.map(row=>row.entry));
      const dependent=probe.selected.filter(row=>row.conditional).concat(result.selected.filter(row=>!possible.has(row.entry)));
      for (const row of dependent) if (!uncertain.has(row.entry)) {
        uncertain.add(row.entry);
        const reason=row.budgetConditional ? '可用预算取决于其他条目的运行结果' : '递归触发取决于酒馆运行时';
        result.verifyInST.push({entry:row.entry,reasons:[reason]});
      }
    }
    return result;
  }
  function scanCandidates(candidates, lines, limit, options, probe) {
    const selected = [], groups = new Map(), diagnostics = new Map(), processed = new Set();
    const delayed = [...new Set(candidates.map(row=>Number(row.entry.stSettings?.delayUntilRecursion || 0)).filter(value=>value > 0))].sort((a,b)=>a-b);
    let budgetUsed = 0, overflow = false, round = 0, delay = delayed.shift() || 0;
    // The second scan tracks optional sources and budget bounds. Its lower
    // bound is the spend on paths where ordinary allocations can still fit.
    let possibleBudget = 0, possibleOverflow = false, conditionalRound = false;
    const recursionText = [];
    while (true) {
      const additions = [], eligibleSources = [];
      for (const candidate of candidates) {
        const {entry,index,text,activation,size}=candidate;
        if (processed.has(index)) continue;
        const settings = entry.stSettings || {};
        const depth = Math.min(1000,Math.max(0, Math.floor(Number(settings.scanDepth ?? options.scanDepth ?? 2) || 0)));
        const sources = depth ? [...lines.slice(-depth),...recursionText] : [];
        if(probe && depth && externalTextFields.some(key=>settings[key]===true))sources.push({text:'',conditional:true,mayExpand:true});
        const result = trigger(candidate,sources,round,delay,options.recursion,probe);
        if (!result.reason) {
          // Count separators in the budget. An over-budget candidate stops later
          // ordinary allocations. Entries exempt from the cap still occupy space.
          const cost = estimate(text + '\n',options.tokenProfile).tokens;
          const mayExpand = probe && text.includes('{{');
          const conditional = probe && (conditionalRound || result.conditional || candidate.storyStatus==='noEvents' || runtimeChecks(candidate,result.reason).length>0);
          const maxCost=mayExpand ? Infinity : cost, minCost=mayExpand ? 0 : cost;
          if (probe && !settings.ignoreBudget && possibleBudget+maxCost>=limit) possibleOverflow=true;
          const budgetConditional=probe && !settings.ignoreBudget && possibleOverflow;
          const contribution={text,id:entry.id,conditional:!!(conditional || budgetConditional),mayExpand};
          if (!settings.preventRecursion) eligibleSources.push(contribution);
          if (!settings.ignoreBudget && (overflow || budgetUsed + minCost >= limit)) {
            if (!conditional) overflow = true;
            result.reason = '超出预算';
          } else {
            const position = entry.position || 'before_char';
            const slot = position === 'at_depth' ? [position,entry.depth ?? 4,settings.role ?? 0].join(' · ') :
              position === 'outlet' ? [position,entry.outletName].join(' · ') : position;
            const row = {...result,entry,index,round,slot,text,activation,cost:size.tokens,chars:size.chars};
            if (probe) {
              row.conditional = contribution.conditional;
              row.budgetConditional = budgetConditional;
              possibleBudget += maxCost;
            }
            selected.push(row);
            if (!conditional) budgetUsed += minCost;
            if (text) {
              if (!groups.has(slot)) groups.set(slot,[]);
              groups.get(slot).push(row);
            }
            if (!settings.preventRecursion) additions.push(contribution);
          }
          processed.add(index);
        }
        // A later exclusion from recursive scans does not resolve a regex from the first round.
        if (result.reason!=='跳过递归' || diagnostics.get(index)?.reason!=='正则或宏需在酒馆验证') diagnostics.set(index,result);
      }
      // A pending delay level can start a scan even with ordinary recursion
      // switched off. ST feeds eligible text into every scheduled next pass.
      if (options.recursion && !overflow && additions.length) {
        conditionalRound=probe && !delayed.length &&
          (conditionalRound || possibleOverflow || additions.every(row=>row.conditional));
        recursionText.push(...additions);
      } else if (delayed.length) {
        delay = delayed.shift();
        conditionalRound=false;
        recursionText.push(...eligibleSources);
      } else break;
      round++;
    }
    let chars = 0, spent = 0, outletTokens = 0;
    for (const rows of groups.values()) {
      const outlet = rows[0].entry.position === 'outlet';
      // ST prepends all regular slots and appends outlets after sorting by order.
      rows.sort((a,b)=>(b.entry.order ?? 100)-(a.entry.order ?? 100));
      if (!outlet) rows.reverse();
      const size = estimate(rows.map(row=>row.text).join('\n'),options.tokenProfile);
      if (outlet) outletTokens += size.tokens;
      else { chars += size.chars; spent += size.tokens; }
    }
    const included = new Set(selected.map(row=>row.index));
    const skipped = candidates.filter(row=>!included.has(row.index)).map(({entry,index,text,activation,size})=>({entry,text,activation,...diagnostics.get(index),cost:size.tokens}));
    const verifyInST = [];
    for (const row of [...selected,...skipped]) {
      const reasons=runtimeChecks(row,row.reason);
      if (reasons.length) verifyInST.push({entry:row.entry,reasons});
    }
    return {groups,skipped,selected,verifyInST,chars,spent,outletTokens,budgetUsed,limit};
  }
  function suggestions(entry) {
    const keys = keysOf(entry.keys).filter(key => !unsupportedKey(key) && [...key].length > 1);
    if (keys.length) return keys;
    const title = String(entry.comment || '').trim();
    if (!title || /核心|总纲|全局|基本规则|通则|常驻|未命名|untitled|global|general rules?|core rules?|always/i.test(title)) return [];
    const terms = title.split(/[,，。·、|:：()（）/—]+/).map(key=>key.trim()).filter(key=>[...key].length >= 2 && [...key].length <= 36);
    return [...new Set(terms)].slice(0,4);
  }
  function relations(book, source) {
    const rows = [], content = String(source?.content || '');
    if (!content || source.enabled === false) return rows;
    const names = new Set([...content.matchAll(/\{\{outlet::([^}]+)\}\}/gi)].map(m=>m[1].trim()));
    for (const target of book.entries) {
      if (target.enabled === false) continue;
      if (target.position === 'outlet' && names.has(target.outletName)) rows.push({from:source,to:target,key:target.outletName,explicit:true});
      if (source === target || source.stSettings?.preventRecursion || target.constant || target.stSettings?.excludeRecursion) continue;
      const keys = keysOf(target.keys).filter(key=>match(content,key,target));
      if (keys.length) rows.push({from:source,to:target,key:keys.join(', '),explicit:false});
    }
    return rows;
  }
  function analyze(book) {
    const findings = [], stats = totals(book), owners = new Map();
    const add = (entry, reason, field, detail = '') => findings.push({entry,reason,field,detail});
    for (const entry of book.entries) {
      if (entry.enabled === false) continue;
      const keys = keysOf(entry.keys);
      if (entrySize(entry).tokens > 500) add(entry,'正文较长，可拆分','content');
      if (entry.position === 'at_depth' && Number(entry.depth) > 8) add(entry,'注入深度超过 8','depth');
      if (entry.constant && suggestions(entry).length) add(entry,'考虑改为关键词触发','keys');
      if (!entry.constant && !keys.length) add(entry,'缺少主关键词','keys');
      if (entry.constant) continue;
      for (const key of new Set(keys.filter(key=>!unsupportedKey(key)))) {
        const folded = key.toLowerCase();
        if (!owners.has(folded)) owners.set(folded,[]);
        owners.get(folded).push({entry,key});
        if ([...key].length === 1 || /^(the|is|a|it|you|他|她|大家|这里|这个|一个)$/i.test(key)) add(entry,'关键词过宽','keys',key);
      }
    }
    const firstPair = new Map();
    for (const [folded,uses] of owners) {
      for (const use of uses) {
        if (uses.some(other=>other.entry !== use.entry && (!other.entry.caseSensitive || !use.entry.caseSensitive || other.key === use.key)))
          add(use.entry,'共用关键词，可细化或合并','keys',use.key);
      }
      if (folded.length < 2) continue;
      const prefix = folded.slice(0,2);
      if (!firstPair.has(prefix)) firstPair.set(prefix,[]);
      firstPair.get(prefix).push(folded);
    }
    for (const [longer,longUses] of owners) {
      const pairs = new Set();
      for (let i=0; i<longer.length-1; i++) pairs.add(longer.slice(i,i+2));
      for (const pair of pairs) for (const shorter of firstPair.get(pair) || []) {
        if (shorter.length >= longer.length || !longer.includes(shorter)) continue;
        for (const use of owners.get(shorter)) {
          const overlap = longUses.find(other=>other.entry !== use.entry && match(other.key,use.key,{
            matchWholeWords:use.entry.matchWholeWords,caseSensitive:use.entry.caseSensitive && other.entry.caseSensitive
          }));
          if (overlap) add(use.entry,'短关键词也会匹配较长的触发词','keys',use.key+' ⊂ '+overlap.key);
        }
      }
    }
    return {stats,findings};
  }
  function matchesEntry(entry,query) {
    const term = String(query || '').trim().toLowerCase();
    if (!term) return true;
    return [entry.comment,entry.content,entry.outletName,...(entry.keys || []),...(entry.secondaryKeys || [])]
      .some(value=>String(value || '').toLowerCase().includes(term));
  }
  function directoryPage(entries,definitions,options={}) {
    const buckets = new Map(definitions.map(def=>[def.id,[]]));
    const field = options.byCategory ? 'category' : 'position';
    const fallback = options.byCategory ? '' : 'before_char';
    for (const item of entries) {
      if (!matchesEntry(item,options.query) || !matchesEntry(item,options.outer)) continue;
      const bucket = buckets.get(item[field]) || buckets.get(fallback);
      if (bucket) bucket.push(item);
    }
    const size = 50;
    let count = 0, selectedIndex = -1;
    for (const items of buckets.values()) {
      if (options.reveal!=null) {
        const i = items.findIndex(item=>item.id===options.reveal);
        if (i >= 0) selectedIndex = count+i;
      }
      count += items.length;
    }
    const pages = Math.max(1,Math.ceil(count/size));
    const page = selectedIndex >= 0 ? Math.floor(selectedIndex/size) : Math.min(pages-1,Math.max(0,options.page || 0));
    const start=page*size, end=Math.min(count,start+size), groups=[];
    let offset=0;
    for (const def of definitions) {
      const items = buckets.get(def.id);
      if (offset < end && offset+items.length > start) {
        groups.push({...def,count:items.length,entries:items.slice(Math.max(0,start-offset),end-offset)});
      }
      offset += items.length;
    }
    return {page,pages,start,end,count,groups};
  }
  const proseFields = ['description','personality','scenario'];
  function characterChecks(card) {
    const seen = new Map(), results = [];
    for (const field of proseFields) {
      const text = String(card[field] || '');
      if (estimate(text).tokens > 500) results.push({field, reason:'可移入世界书', excerpt:text.slice(0,85)});
      for (const match of text.matchAll(/[^.!?。！？\n]+(?:[.!?。！？]+|$|\n)/gu)) {
        const passage = match[0].trim(), normalized = passage.toLowerCase().replace(/[\p{P}\s]+/gu,'');
        if ([...normalized].length < 8) continue;
        if (seen.has(normalized) && seen.get(normalized) !== field) results.push({field, other:seen.get(normalized), reason:'跨栏重复，可合并', excerpt:passage});
        else seen.set(normalized,field);
      }
    }
    return results;
  }
  // Keep fenced code verbatim when cleaning prose. Its indentation, whitespace and
  // repeated lines can carry meaning even when the surrounding prose is compacted.
  function proseOnly(text, transform) {
    const output = []; let prose = '', fence = '';
    for (const line of String(text || '').match(/[^\n]*\n|[^\n]+$/g) || []) {
      const marker = line.match(/^\s{0,3}(\x60{3,}|~{3,})/);
      if (!fence && marker) { output.push(transform(prose)); prose = ''; fence = marker[1]; output.push(line); }
      else if (fence) {
        output.push(line);
        if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && !line.slice(marker[0].length).trim()) fence = '';
      } else prose += line;
    }
    output.push(transform(prose));
    return output.join('');
  }
  function compact(text) {
    return proseOnly(text,part=>part.replace(/[ \t]+(?=\r?$)/gm,'').replace(/(\r?\n)(?:[ \t]*\r?\n){2,}/g,'$1$1'));
  }
  function cleanParagraphs(text) {
    return proseOnly(text,part=>{
      const seen = new Set(), pieces = part.split(/(\r?\n(?:[ \t]*\r?\n)+)/);
      let output = '';
      for (let i=0; i<pieces.length; i+=2) {
        const key = pieces[i].trim();
        if (key && seen.has(key)) continue;
        if (key) seen.add(key);
        output += (i ? pieces[i-1] : '') + pieces[i];
      }
      return output;
    });
  }
  function splitContent(text, limit) {
    if (estimate(text).tokens <= limit) return [text];
    // Paired block macros and markup can depend on an enclosing scope across
    // multiple paragraphs. One entry lets ST evaluate them in that scope.
    if (/\{\{\s*(?:#|\/)[\w-]+|<\/[a-z][\w-]*\s*>/i.test(text)) return [text];
    const chunks = []; let value = '', used = 0;
    function flush() { if (value) chunks.push(value); value = ''; used = 0; }
    function append(token,atomic) {
      let cost = 0;
      for (const ch of token) cost += tokenWeight(ch);
      if (value && used+cost>limit) flush();
      if (atomic || cost<=limit) { value+=token; used+=cost; return; }
      for (const ch of token) {
        const weight=tokenWeight(ch);
        if (value && used+weight>limit) flush();
        value+=ch; used+=weight;
      }
    }
    function prose(part) {
      for (const sentence of part.match(/[^。！？.!?\n]+[。！？.!?\n]*|[。！？.!?\n]+/gu) || []) append(sentence,false);
    }
    // Fence delimiters and balanced {{macros}} are indivisible. Oversized
    // literals can exceed the target instead of producing invalid fragments.
    const markers = /^ {0,3}(\x60{3,}|~{3,})[^\n]*(?:\n|$)|\{\{|\}\}/gm;
    let start=0, nesting=0, fence='';
    for (const marker of text.matchAll(markers)) {
      const end=marker.index+marker[0].length;
      if (marker[1]) {
        if (nesting) continue;
        if (!fence) { prose(text.slice(start,marker.index)); start=marker.index; fence=marker[1]; }
        else if (marker[1][0]===fence[0] && marker[1].length>=fence.length && marker[0].trim()===marker[1]) {
          append(text.slice(start,end),true); fence=''; start=end;
        }
      } else if (!fence && marker[0]==='{{') {
        if (!nesting) { prose(text.slice(start,marker.index)); start=marker.index; }
        nesting++;
      } else if (!fence && nesting && --nesting===0) { append(text.slice(start,end),true); start=end; }
    }
    if (nesting || fence) append(text.slice(start),true); else prose(text.slice(start));
    flush();
    return chunks;
  }
  function buildEdition(book, options = {}) {
    const result = structuredClone(book), selected = new Set(options.core || []), changes = [];
    const reserved = new Set(book.entries.map(entry=>entry.stUid).filter(Number.isSafeInteger));
    let nextUid = book.entries.length;
    function freshUid() { while (reserved.has(nextUid)) nextUid++; reserved.add(nextUid); return nextUid++; }
    result.entries = result.entries.flatMap((entry,index) => {
      if ((options.skipDisabled && entry.enabled === false) || (options.core && !selected.has(entry.id))) {
        changes.push({before:book.entries[index],after:[]}); return [];
      }
      let text = entry.content || '';
      if (options.compact) text = compact(text);
      if (options.dedup) text = cleanParagraphs(text);
      const pieces = options.split && !root.TAStoryRules?.hasRule(entry) ? splitContent(text,300) : [text];
      // Native world-info entries are enumerated by numeric uid. ST prepends
      // equal-order regular entries and appends outlets. Allocate the new IDs
      // accordingly so a split sentence is read in its original sequence.
      const ids = [];
      if (pieces.length > 1) {
        if (Number.isSafeInteger(entry.stUid) && entry.stUid >= 0) ids.push(entry.stUid);
        while (ids.length < pieces.length) ids.push(freshUid());
        ids.sort((a,b)=>entry.position === 'outlet' ? a-b : b-a);
      }
      const parts = pieces.map((content,i) => {
        const part = {...entry,content};
        if (pieces.length > 1) {
          part.comment = (entry.comment || '') + ' (' + (i+1) + '/' + pieces.length + ')';
          part.stUid = ids[i];
          if (i) part.id = root.TAStore.uid('lore');
        }
        return part;
      });
      if (parts.length !== 1 || text !== entry.content) changes.push({before:book.entries[index],after:parts});
      return parts;
    });
    return {book:result,changes};
  }
  root.TAContextTools = root.TAContext = {tokenProfiles, estimate, entrySize, totals, simulate, suggestions, analyze, relations, matchesEntry, directoryPage, characterChecks, buildEdition, edition:(book,options)=>buildEdition(book,options).book};
})(globalThis);
