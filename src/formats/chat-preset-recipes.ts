// Original offline writing rules. No author data or native extension payloads
// are needed to build a preset from the catalog.
namespace TAChatPresetRecipes {
  type Id=TAChatPresets.Id;
  type Document=TAChatPresets.ChatPresetDocument;
  type Prompt=TAChatPresets.Prompt;
  const {isId,sameId,valid,safeLocalText,hasSensitiveData}=TAChatPresets;
  const {isMarker,isSeparator,scopeOf,planStitch}=TAChatPresetStitch;
  const names={pov:'视角与主权',guardrails:'叙事边界',prose:'文风与质感',dialogue:'对白与节奏',layout:'篇幅与排版'};
  type Category=keyof typeof names;
  type Placement='main'|'before_history'|'after_history'|'at_depth';
  type Recipe={id:Id;category:Category;name:string;content:string;role:'system'|'user'|'assistant';
    placement:Placement;depth?:number;order?:number;exclusiveGroup?:string};
  const groups={pov_mode:'pov',prose_flavor:'prose',reply_pace:'layout'};
  function rule(id:string,category:Category,name:string,content:string,placement:Placement='before_history',
      exclusiveGroup?:keyof typeof groups):Recipe{
    return Object.freeze({id,name,category,role:'system',placement,content:'<rule_'+id+'>\n'+content+'\n</rule_'+id+'>',
      ...(exclusiveGroup?{exclusiveGroup}:{}),...(placement==='at_depth'?{depth:1,order:100}:{})});
  }
  const official=Object.freeze([
    rule('limited_third','pov','第三人称限知',
      'Follow {{char}} in third person. Describe a closed room only after the viewpoint character enters it. Let a mistaken inference stand until new evidence arrives.','main','pov_mode'),
    rule('second_person','pov','第二人称沉浸',
      'Address {{user}} as “你”. Show what reaches the player through the senses. Leave interpretations, choices and voluntary movement to the player.','main','pov_mode'),
    rule('first_person','pov','第一人称贴身',
      'Narrate as {{char}} using “我”. Anchor each observation in my location, memory or present concern. Render other minds through words and visible conduct.','main','pov_mode'),
    rule('player_agency','pov','把选择留给玩家',
      'Never supply a new action, thought, reply or agreement for {{user}}. Let the world react to their last confirmed action. Stop before the next player decision.','at_depth'),
    rule('knowledge','guardrails','角色知情边界',
      'Before a speaker uses a fact, identify how they learned it. Keep unseen events and private narration outside their knowledge. Let guesses sound uncertain.','at_depth'),
    rule('physical_space','guardrails','动作与空间连续',
      'Track occupied hands, support, reach, facing and obstacles. Show the necessary release, step or turn before touching an object outside that reach.'),
    rule('no_echo','guardrails','从新反应接续',
      'Start with the first consequence of the latest line. Do not replay that line or paraphrase its stage directions. Add a response that changes the situation.','at_depth'),
    rule('character_anchor','guardrails','人物动机锚点',
      'Choose an immediate want and a cost from established character facts. When conduct breaks a habit, show the pressure that forced this exception.'),
    rule('scene_end','guardrails','停在现场',
      'End on a concrete sound, unfinished action or spoken line. Leave the theme implicit. Omit the closing lesson and any recap of the scene.','at_depth'),
    rule('idiomatic','prose','自然中文语序',
      'Build Chinese sentences around the active verb. Drop recoverable subjects, repeated possessives and literal translations of English filler phrases.'),
    rule('specific_detail','prose','替换惯用套话',
      'Replace a stock gesture with one action tied to this setting and this speaker’s occupation. Remove comparisons that would fit every other scene.','at_depth'),
    rule('senses','prose','感官与微动作',
      'Pick one sensory change the viewpoint character would notice. Let it alter a small physical task, such as folding a damp letter or testing hot porcelain.'),
    rule('restraint','prose','冷峻留白',
      'Keep verbs exact and modifiers scarce. Let a skipped routine or an object left untouched carry the emotional turn. Leave its meaning unstated.','before_history','prose_flavor'),
    rule('classical','prose','古风意境',
      'Use period-appropriate address, distance and material detail. Set a restrained image beside a decisive verb. Keep dialogue intelligible without ornamental archaism.','before_history','prose_flavor'),
    rule('brisk','prose','轻快爽利',
      'Lead with the changing situation. Alternate a quick exchange with a visible consequence. Cut connective explanation when the reader can follow the action.','before_history','prose_flavor'),
    rule('spoken','dialogue','口语与停顿',
      'Give each reply a social purpose. Let a speaker stop, correct a word or talk over a noise when the situation calls for it. Use pauses sparingly.'),
    rule('ensemble','dialogue','群像声线区分',
      'Assign each speaker a distinct rhythm, vocabulary and blind spot. In a group, let only people with a stake in the moment respond.'),
    rule('beats','dialogue','动作穿插对白',
      'Place a physical beat where a speaker changes tactics. Keep the action and the line it qualifies together so attribution stays clear.'),
    rule('open_hook','dialogue','留下互动入口',
      'Offer one actionable opening through an offer, obstacle or contradiction. Stop while {{user}} can still affect its outcome. Avoid a menu of suggested replies.','after_history'),
    rule('mobile','layout','手机短段落',
      'Break at a change of speaker, focus or action. Keep one beat per paragraph. Reserve a one-line paragraph for a turn that deserves extra weight.'),
    rule('compact','layout','紧凑中短回复',
      'Use two to four short paragraphs for a single exchange. Spend the space on a reaction and a changed circumstance. Stop before a second exchange begins.','before_history','reply_pace'),
    rule('expanded','layout','展开细节长回复',
      'Expand one meaningful beat through setting, gesture, dialogue and consequence. Give each paragraph new information while preserving the next player decision.','before_history','reply_pace'),
    rule('direct','layout','直入正文',
      'Open inside the scene. Return only story text and any required in-world display. Omit greetings, planning notes and explanations of writing choices.','at_depth'),
    rule('chinese','layout','中文输出',
      'Write the story and spoken lines in idiomatic Simplified Chinese. Keep required markup, variable names and exact identifiers unchanged.','at_depth'),
  ]);
  export const categories=()=>Object.entries(names).map(([id,name])=>({id,name}));
  export const listOfficial=()=>official;
  function check(ok:unknown,code='chatPreset.badRecipe'):asserts ok{
    if(!ok)throw Object.assign(Error(code),{code});
  }
  const reserved=(id:Id)=>['constructor','prototype','__proto__'].includes(String(id)) ||
    isMarker({identifier:id}) || official.some(row=>sameId(row.id,id));
  const fields=['id','name','category','role','content','placement','depth','order','exclusiveGroup'];
  export function validateCustomRecipe(raw:unknown):Recipe{
    check(raw && typeof raw==='object' && !Array.isArray(raw));
    const proto=Object.getPrototypeOf(raw);
    check((!proto || Object.getPrototypeOf(proto)===null) && Reflect.ownKeys(raw).every(key=>
      typeof key==='string' && fields.includes(key) && 'value' in Object.getOwnPropertyDescriptor(raw,key)!));
    const row=raw as Recipe;
    const {id,name,category,content,role='system',placement='before_history',exclusiveGroup}=row;
    check(isId(id) && !reserved(id) && safeLocalText(String(id)) && String(id).length<=160 &&
      safeLocalText(name) && name.trim() && name.length<=120 && safeLocalText(content) && content.trim() && content.length<=12000 &&
      typeof category==='string' && Object.hasOwn(names,category) && ['system','user','assistant'].includes(role) &&
      ['main','before_history','after_history','at_depth'].includes(placement) && !hasSensitiveData(raw));
    if(exclusiveGroup!==undefined)check(typeof exclusiveGroup==='string' && Object.hasOwn(groups,exclusiveGroup) &&
      groups[exclusiveGroup as keyof typeof groups]===category);
    const item:Recipe={id,name:name.trim(),category,content,role,placement,...(exclusiveGroup?{exclusiveGroup}:{})};
    if(placement==='at_depth'){
      const {depth=1,order=100}=row;
      check(Number.isSafeInteger(depth) && depth>=0 && depth<=16 && Number.isSafeInteger(order) && order>=0 && order<=1000);
      Object.assign(item,{depth,order});
    }else check(!('depth' in row || 'order' in row));
    return item;
  }
  export function fromPromptBlock(prompt:Prompt,options:{doc:Document;id?:Id;name?:string;category?:Category}){
    // Privacy is document metadata, not a property of the native prompt.
    const doc=options?.doc;
    check(options && Object.keys(options).every(key=>['doc','id','name','category'].includes(key)) &&
      (options.id===undefined || isId(options.id)) && (options.name===undefined || safeLocalText(options.name)) &&
      (options.category===undefined || Object.hasOwn(names,options.category)));
    check(doc && valid(doc) && prompt && !hasSensitiveData(prompt) && !isMarker(prompt) && !isSeparator(prompt) &&
      !doc.meta.noSendIdentifiers.some(id=>sameId(id,prompt.identifier)),'chatPreset.private');
    const source=doc.prompts.find(p=>sameId(p.identifier,prompt.identifier));
    check(source && !isMarker(source) && !isSeparator(source) && source.content===prompt.content &&
      Object.keys(prompt).every(key=>Object.hasOwn(source,key)) && source.name===prompt.name && source.role===prompt.role,'chatPreset.private');
    const depth=source.injection_position===1;
    return validateCustomRecipe({id:options.id ?? TAChatPresets.uid('recipe'),name:options.name ?? source.name,
      category:options.category ?? 'prose',content:source.content,role:source.role || 'system',
      placement:depth?'at_depth':'before_history',...(depth?{depth:source.injection_depth ?? 4,order:source.injection_order ?? 100}:{})});
  }
  export function normalizeCustomRecipes(customRecipes:unknown[]){
    check(Array.isArray(customRecipes) && customRecipes.length<=200 && !hasSensitiveData(customRecipes));
    const rows=customRecipes.map(validateCustomRecipe);
    check(new Set(rows.map(row=>String(row.id))).size===rows.length);
    return rows;
  }
  export function listAll(customRecipes:unknown[]=[]){
    return [...official,...normalizeCustomRecipes(customRecipes)];
  }
  export function resolveSelection(selectedIds:Id[],customRecipes:unknown[]=[]){
    const available=new Map(listAll(customRecipes).map(row=>[String(row.id),row]));
    const chosen=new Map<string,Recipe>(),exclusive=new Map<string,string>(),replaced:Recipe[]=[];
    check(Array.isArray(selectedIds));
    for(const id of selectedIds){
      check(isId(id));
      const key=String(id),item=available.get(key);
      check(item);
      if(item.exclusiveGroup){
        const prior=exclusive.get(item.exclusiveGroup);
        if(prior!==undefined && prior!==key){
          replaced.push(chosen.get(prior)!);
          chosen.delete(prior);
        }
        exclusive.set(item.exclusiveGroup,key);
      }
      chosen.set(key,item);
    }
    return {items:[...chosen.values()],replaced};
  }
  export function assemblePreset(selectedIds:Id[],options:{name:string;asTemplate?:boolean;templateSummary?:string;customRecipes?:unknown[]}){
    const {items}=resolveSelection(selectedIds,options.customRecipes);
    check(items.length);
    return PresetLayout.create(items,options);
  }
  export function appendToPreset(doc:Document,scopeId:Id,selectedIds:Id[],
      options:{customRecipes?:unknown[];conflictPolicy?:'rename'|'overwrite'}={}){
    const {items}=resolveSelection(selectedIds,options.customRecipes);
    check(items.length && valid(doc));
    const {conflictPolicy='rename'}=options;
    if(conflictPolicy==='overwrite')for(const row of items){
      check(!doc.meta.noSendIdentifiers.some(id=>sameId(id,row.id)),'chatPreset.private');
    }
    const changes:ReturnType<typeof planStitch>['changes']=[],crossScopeImpacts:ReturnType<typeof planStitch>['crossScopeImpacts']=[];
    let next=doc;
    // Stitch each placement as a group. Never reorder the other scopes.
    for(const placement of PresetLayout.layers){
      const rows=items.filter(row=>row.placement===placement);
      if(!rows.length)continue;
      const blocks=rows.map(item=>({prompt:PresetLayout.prompt(item),source:'',enabled:true,locked:false,noSend:false}));
      const order=scopeOf(next,scopeId).order;
      // An overwritten row cannot also anchor its own insertion. A scope
      // with no remaining rows uses the stitcher's anchor-free end position.
      const anchors=conflictPolicy==='overwrite'?order.filter(row=>!rows.some(item=>sameId(row.identifier,item.id))):order;
      const history=anchors.find(row=>sameId(row.identifier,'chatHistory'));
      const anchorId=placement==='main'?anchors[0]?.identifier:history?.identifier ?? anchors.at(-1)?.identifier;
      const anchor=placement==='at_depth' || anchorId===undefined?'at_depth':
        placement==='main' || (placement==='before_history' && history)?'before':'after';
      const plan=planStitch(next,blocks,{scopeId,anchor,anchorId,conflictPolicy});
      // planStitch uses one depth per call. Restore each recipe's own
      // placement, including ordinary prompts in a previously empty scope.
      if(anchor==='at_depth')plan.changes.forEach(({after},i)=>{
        if(placement==='at_depth'){
          after.injection_depth=rows[i]!.depth;
          after.injection_order=rows[i]!.order;
        }else{
          after.injection_position=0;
          delete after.injection_depth;
          delete after.injection_order;
        }
      });
      next=TAChatPresetStitch.applyStitch(next,plan);
      changes.push(...plan.changes);
      crossScopeImpacts.push(...plan.crossScopeImpacts);
    }
    return {next,changes,crossScopeImpacts};
  }
}

// Shared by the two offline builders, private to the formats bundle.
namespace PresetLayout {
  type Id=TAChatPresets.Id;
  type Rule=ReturnType<typeof TAChatPresetRecipes.validateCustomRecipe>;
  export const layers=['main','before_history','after_history','at_depth'] as const;
  const labels:Record<string,string>={pov_mode:'叙事视角',reply_pace:'回复篇幅',prose_flavor:'文风偏好'};
  const tr=(key:string)=>(globalThis as typeof globalThis & {TAI18n?:{t(key:string):string}}).TAI18n?.t(key) ?? key;
  export function prompt(item:Rule):TAChatPresets.Prompt{
    return {identifier:item.id,name:item.name,role:item.role,content:item.content,marker:false,
      injection_position:item.placement==='at_depth'?1:0,
      ...(item.placement==='at_depth'?{injection_depth:item.depth,injection_order:item.order}:{})};
  }
  export function create(items:Rule[],options:{name:string;asTemplate?:boolean;templateSummary?:string},off=new Set<string>()){
    if(!TAChatPresets.safeLocalText(options.name) || !options.name.trim())throw Error('chatPreset.invalid');
    const doc=TAChatPresets.createDefaultChatPreset(options.name.trim()),scopeId=100001;
    const markers=TAChatPresets.SYSTEM_MARKER_IDS.map(id=>doc.prompts.find(p=>p.identifier===id)!);
    const layer=(key:string)=>items.filter(item=>item.placement===key).map(prompt);
    doc.prompts=[...layer('main'),...markers.slice(0,-1),...layer('before_history'),markers.at(-1)!,
      ...layer('after_history'),...layer('at_depth')];
    doc.prompt_order=[{character_id:scopeId,order:doc.prompts.map(({identifier})=>({identifier,enabled:!off.has(String(identifier))}))}];
    doc.meta.activeScopeId=scopeId;
    if(options.asTemplate){
      doc.meta.isTemplate=true;
      if(options.templateSummary!==undefined)doc.meta.templateSummary=options.templateSummary;
    }
    if(!TAChatPresets.valid(doc))throw Error('chatPreset.invalid');
    if(!items.length)return doc;
    const categories=new Map(TAChatPresetRecipes.categories().map(c=>[c.id,c.name]));
    const groups=new Map<string,TAChatPresetUIMeta.Scope['groups'][number]>();
    for(const item of items){
      const id=item.exclusiveGroup ?? item.category;
      if(!groups.has(id))groups.set(id,{id,name:tr(labels[id] ?? categories.get(id)!),exclusive:!!item.exclusiveGroup,members:[]});
      groups.get(id)!.members.push(item.id);
    }
    const enable:Id[]=[],disable:Id[]=[];
    for(const row of items)(off.has(String(row.id))?disable:enable).push(row.id);
    const presets=[{id:'default',name:tr('恢复推荐组合'),enable,disable}];
    for(const group of groups.values())if(group.exclusive && group.members.length>1){
      for(const id of group.members)presets.push({id:'use_'+id,name:items.find(row=>row.id===id)!.name,
        enable:[id],disable:group.members.filter(value=>value!==id)});
    }
    return TAChatPresetUIMeta.configure(doc,scopeId,{scopeId,groups:[...groups.values()],presets,
      toggleableIdentifiers:items.map(row=>row.id)});
  }
}
