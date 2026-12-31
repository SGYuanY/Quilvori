// Offline assembly. Keep activation and budget allocation in the same engine as the world editor.
(() => {
  type Role = 'system' | 'user' | 'assistant';
  type Message = {role: Role; content: string; name?: string};
  const categories = ['preset','card','persona','worldConstant','worldTriggered','dialogue'] as const;
  type Category = typeof categories[number];
  type Size = {chars: number; tokens: number};
  type Source = {id?: WorkId; itemId?: WorkId; field: string; name?: string};
  type Block = Size & {id: string; category: Category; slot: string; source: Source; label: string; labelKey?: string;
    role: Role; included: boolean; omittedReason: string; depth?: number; order?: number} & Expansion;
  type Hit = {entry: LibraryEntry; text: string; cost: number; reason?: string; activation?: string; hits?: string[];
    secondary?: string[]; lines?: number[]; parents?: WorkId[]; round?: number};
  type Simulation = {selected: Hit[]; skipped: Hit[]; verifyInST: {entry: LibraryEntry; reasons: string[]}[]; budgetUsed: number; limit: number};
  type Persona = {id?: WorkId; name?: string; description?: string; title?: string; position?: number; depth?: number; role?: number};
  type Preset = Parameters<typeof TAPromptPresets.presetToExport>[0] & {id?: WorkId};
  type Input = {card?: LibraryCard | null; book?: (LibraryBook & {entries: LibraryEntry[]}) | null; persona?: Persona | null;
    chatPreset?:TAChatPresets.ChatPresetDocument|null; scopeId?:WorkId|null; trigger?:string;
    preset?: Preset | null; messages?: readonly Message[]; dialogue?: string; contextWindow?: number; budget?: number;
    scanDepth?: number; recursion?: boolean; storyScene?: unknown; greetingIndex?: number; tokenProfile?: string};
  const app = globalThis as typeof globalThis & {
    TAFormats:{statusBook(card:Input['card'],book:Input['book']):Input['book']};
    TAContext: {estimate(text: string, profile?: string): Size; simulate(book: NonNullable<Input['book']>, text: string,
      options: Pick<Input,'budget'|'scanDepth'|'recursion'|'storyScene'|'tokenProfile'> & {messageTexts?: string[]}): Simulation & {groups: Map<string, Hit[]>}};
    TAPersonas: {writing(persona: Persona): Pick<Persona,'name'|'description'|'title'>};
    TAStoryTurn: {restoreScene(scene: unknown,dialogue: string): {messages:{mes:string}[]}|null};
  };
  const roleOf = (value: unknown): Role => value === 'user' || value === 1 ? 'user' :
    value === 'assistant' || value === 2 ? 'assistant' : 'system';
  const nonnegative = (value: unknown, fallback: number) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : fallback;
  const worldCategory = (entry: LibraryEntry): Category => entry.constant ? 'worldConstant' : 'worldTriggered';
  function greeting(card: Input['card'], index: number) {
    return (index === 0 ? card?.first_mes : card?.alternate_greetings?.[index-1]) ?? '';
  }
  function speakerLine(line: string, character: string, player: string): Message | null {
    const prefix = /^\s*([^:：\n]+?)\s*[:：]\s*(.*)$/su.exec(line);
    if (!prefix) return null;
    const name = prefix[1]!, speaker = name.toLowerCase();
    let role: Role;
    if (speaker === '{{char}}' || speaker === 'assistant' || speaker === character.toLowerCase()) role = 'assistant';
    else if (speaker === '{{user}}' || speaker === 'user' || speaker === player.toLowerCase()) role = 'user';
    else if (speaker === 'system') role = 'system';
    else return null;
    return {role, content:prefix[2] ?? ''};
  }
  // A line break within one macro or template cannot start a new speaker.
  // The world simulator still receives the untouched transcript as evidence.
  function messageLines(text:string){
    if(!text.includes('\n') || !text.includes('{{') && !text.includes('<%'))return text.split(/\r?\n/);
    const {atoms}=TATextSpans.expressions(text,true);
    const lines:string[]=[];
    let start=0,index=0;
    for(const newline of text.matchAll(/\r?\n/g)){
      const at=newline.index!;
      while(index<atoms.length && atoms[index]!.end<=at)index++;
      if(index<atoms.length && atoms[index]!.start<=at)continue;
      lines.push(text.slice(start,at));start=at+newline[0].length;
    }
    lines.push(text.slice(start));
    return lines;
  }
  function exampleTurns(text: string, character: string, player: string) {
    const turns: Message[] = [];
    let last: Message | undefined;
    for (const line of messageLines(text)) {
      if (line.trim().toUpperCase() === '<START>') { last = undefined; continue; }
      const turn = speakerLine(line,character,player);
      if (turn) { turns.push(turn); last = turn; }
      else if (last) last.content += '\n'+line;
      else if (line.trim()) { last = {role:'system',content:line}; turns.push(last); }
    }
    return turns;
  }

  type Reason='dynamic'|'incomplete'|'missing-context'|'limited';
  type Uncertainty=TATextSpans.Range & {reason:Reason};
  type Expansion={text:string;uncertainties:Uncertainty[];outletRefs:string[]};
  type Outlet={name:string;entries:(Expansion & {id?:WorkId;label:string})[];text:string;references:string[];
    reasons:Reason[]};
  type Environment={character:string;player:string;trigger?:string;
    resolve:(name:string)=>Pick<Outlet,'text'|'reasons'>|'dynamic'|'limited'|undefined};

  // Only a complete, outermost macro can be substituted. Diagnostics locate
  // the source before expansion; inserted names and outlets are never reparsed.
  function preprocess(source:string,env:Environment):Expansion{
    const unchanged={text:source,uncertainties:[],outletRefs:[]};
    if(!source.includes('{{') && !source.includes('}}') && !source.includes('<%'))return unchanged;
    const tree=TATextSpans.expressions(source);
    const limited=():Expansion=>({...unchanged,uncertainties:[{start:0,end:source.length,reason:'limited'}]});
    if(tree.limited)return limited();
    const chunks:string[]=[],uncertainties:Uncertainty[]=[],refs=new Set<string>();
    let cursor=0,trimNext=false,used=0;
    function write(value:string){
      if(trimNext)value=value.trimStart();
      if(value){chunks.push(value);trimNext=false;used+=value.length;}
    }
    for(const atom of tree.atoms){
      const {start,end}=atom;
      write(source.slice(cursor,start));cursor=end;
      function preserve(reason:Reason){
        write(source.slice(start,end));uncertainties.push({start,end,reason});
      }
      if(atom.incomplete){preserve('incomplete');continue;}
      if(atom.kind==='comment')continue;
      if(atom.kind!=='macro'){preserve('dynamic');continue;}
      const name=TATextSpans.macroName(atom).toLowerCase();
      const outlet=TATextSpans.outletName(atom);
      if(outlet!==undefined){
        if(outlet)refs.add(outlet);
        const value=env.resolve(outlet);
        if(typeof value==='string')preserve(value);
        else if(value){
          write(value.text);
          for(const reason of value.reasons)uncertainties.push({start,end,reason});
        }
      }else if(atom.parts.length!==1)preserve('dynamic');
      else if(name==='trim'){
        while(chunks.length){
          const last=chunks.pop()!.trimEnd();
          if(last){chunks.push(last);break;}
        }
        trimNext=true;
      }else if(name==='char')write(env.character);
      else if(name==='user')write(env.player);
      else if(name==='lastgenerationtype'){
        if(env.trigger)write(env.trigger);else preserve('missing-context');
      }else preserve('dynamic');
      if(used>4*TATextSpans.inputLimit)return limited();
    }
    write(source.slice(cursor));
    return {text:chunks.join(''),outletRefs:[...refs],uncertainties};
  }

  function assemble(input: Input = {}) {
    const {card,preset,persona,chatPreset} = input;
    const trigger=input.trigger ?? (chatPreset?'normal':undefined);
    const native=chatPreset && TAChatPresetAssembly.sequence(chatPreset,input.scopeId,trigger,card);
    const book=app.TAFormats.statusBook(card,input.book);
    const profile = persona && app.TAPersonas.writing(persona);
    const character = card?.name || 'Character', player = profile?.name || 'User';
    let history: readonly Message[], scanText: string, messageTexts: string[] | undefined;
    if (input.messages !== undefined) {
      history = input.messages;
      messageTexts = history.map(message=>message.content);
      scanText = messageTexts.join('\n');
    } else if (input.dialogue || input.greetingIndex === undefined) {
      // Pass the original transcript to the simulator: blank lines and scene offsets carry evidence.
      scanText = input.dialogue ?? '';
      const scene = input.storyScene ? app.TAStoryTurn.restoreScene(input.storyScene,scanText) : null;
      const lines = scene ? scene.messages.map(row=>row.mes) : messageLines(scanText);
      history = lines.filter(line=>line.trim()).map(line=>speakerLine(line,character,player) ?? {role:'user',content:line});
    } else {
      scanText = greeting(card,input.greetingIndex);
      history = [{role:'assistant',content:scanText}];
      messageTexts = [scanText];
    }
    const settings = {messageTexts,budget:input.budget ?? Number(book?.stBookFields?.token_budget ?? 2048),
      scanDepth:input.scanDepth ?? Number(book?.stBookFields?.scan_depth ?? 2),
      recursion:input.recursion ?? Boolean(book?.stBookFields?.recursive_scanning), storyScene:input.storyScene, tokenProfile:input.tokenProfile};
    const run = book && app.TAContext.simulate(book,scanText,settings);
    const simulation: Simulation = {selected:run?.selected ?? [],skipped:run?.skipped ?? [],verifyInST:run?.verifyInST ?? [],
      budgetUsed:run?.budgetUsed ?? 0,limit:run?.limit ?? nonnegative(settings.budget,2048)};
    const outlets = new Map<string,Outlet>();
    const slots = new Map<string,Block[]>();
    function add(category: Category, slot: string, source: Source, label: string, text: string | undefined,
      role: Role = 'system', labelKey?: string, depth?: number, order?: number, limited=false) {
      if (!text?.trim()) return;
      const id = JSON.stringify([category,source.id ?? null,source.field,source.itemId ?? null]);
      const block: Block = {id,category,slot,source,label,labelKey,role,text,chars:0,tokens:0,
        included:true,omittedReason:'',depth,order,outletRefs:[],
        uncertainties:limited?[{start:0,end:text.length,reason:'limited'}]:[]};
      const bucket = slots.get(slot);
      if (bucket) bucket.push(block); else slots.set(slot,[block]);
    }
    // Groups preserve the editor's rendered order; selected is in budget-allocation order.
    for (const rows of run?.groups.values() ?? []) {
      for (const {entry,text} of rows) {
        const slot = entry.position || 'before_char', label = entry.comment || String(entry.id ?? '');
        if (slot === 'outlet' && entry.outletName) {
          let outlet = outlets.get(entry.outletName);
          if (!outlet) { outlet={name:entry.outletName,entries:[],text:'',references:[],reasons:[]}; outlets.set(outlet.name,outlet); }
          outlet.entries.push({id:entry.id,label,text,uncertainties:[],outletRefs:[]});
        } else {
          const depth = slot === 'at_depth' ? nonnegative(entry.depth,4) : undefined;
          add(worldCategory(entry),slot,{id:book?.id,itemId:entry.id,field:'entry',name:book?.name},label,text,
            depth === undefined ? 'system' : roleOf(entry.stSettings?.role),undefined,depth,
            native && depth!==undefined?entry.order:undefined);
        }
      }
    }
    // Resolve forward references once. Keep cycles and excessively deep
    // chains literal instead of synthesizing or recursively executing text.
    const ready=new Set<string>(),resolving=new Set<string>();
    const env:Environment={character,player,trigger,resolve};
    function resolve(name:string):ReturnType<Environment['resolve']>{
      const outlet=outlets.get(name);
      if(!outlet || ready.has(name))return outlet;
      if(resolving.has(name))return 'dynamic';
      if(resolving.size>=24)return 'limited';
      resolving.add(name);
      const reasons=new Set<Reason>();
      for(const row of outlet.entries){
        Object.assign(row,preprocess(row.text,env));
        for(const issue of row.uncertainties)reasons.add(issue.reason);
      }
      outlet.reasons=[...reasons];
      outlet.text=outlet.entries.map(entry=>entry.text).join('\n');
      resolving.delete(name);ready.add(name);
      return outlet;
    }
    for(const name of outlets.keys())resolve(name);
    if (preset && !native) {
      const prompts = TAPromptPresets.presetToExport(preset).prompts;
      for (const [i, prompt] of prompts.entries()) {
        if (!prompt.enabled) continue;
        const block = preset.blocks![i]!;
        const kinds = [prompt.atelier_kind, String(prompt.identifier)].map(key=>key.toLowerCase().replace(/[\s_-]/g,''));
        const depth = block.stSettings?.injection_position === 1 ? nonnegative(prompt.injection_depth,4) : undefined;
        let slot = 'preset_before';
        if (depth !== undefined) slot = 'at_depth';
        else if (kinds.some(key=>['posthistory','posthistoryinstructions','jailbreak'].includes(key))) slot = 'post_history';
        else if (kinds.some(key=>['authornote','authorsnote'].includes(key))) slot = 'author_note';
        add('preset',slot,{id:preset.id,itemId:block.id ?? prompt.identifier,field:'prompt',name:preset.name},
          prompt.name,prompt.content,roleOf(prompt.role),undefined,depth,prompt.injection_order);
      }
    }
    const cardField = (field: 'system_prompt'|'description'|'personality'|'scenario'|'post_history_instructions', slot: string) =>
      add('card',slot,{id:card?.id,field,name:card?.name},field,card?.[field],'system','assembler.'+field);
    const bareCardRules:string[]=[];
    if(!native){
      for (const field of ['system_prompt','description','personality','scenario'] as const) cardField(field,'card');
      cardField('post_history_instructions','card_post');
      if(!preset)for(const field of ['system_prompt','post_history_instructions'] as const)
        if(card?.[field]?.trim())bareCardRules.push(field);
    }else{
      for(const field of ['description','personality','scenario'] as const)cardField(field,field);
    }
    const note=card?.stMetadata?.extensions?.depth_prompt;
    if(card && card.depthPromptState!=='cleared' && note && typeof note==='object'){
      const dp=note as Fields;
      if(typeof dp.prompt==='string' && dp.prompt.trim()){
        add('card','at_depth',{id:card.id,field:'depth_prompt',name:card.name},'depth_prompt',dp.prompt,
          roleOf(dp.role),'assembler.depth_prompt',nonnegative(dp.depth,4));
        if(!native && !preset)bareCardRules.push('depth_prompt');
      }
    }
    if (persona && profile?.description && (!native || native.parts.some(p=>'marker' in p && p.marker==='personaDescription'))) {
      const position = persona.position ?? 0;
      const depth = position===4 || position===9 ? nonnegative(persona.depth,2) : undefined;
      const slot = depth!==undefined ? 'at_depth' : ({1:'persona_after',2:'persona_above_note',3:'persona_below_note'}[position] ?? 'persona_before');
      add('persona',slot,{id:persona.id,field:'description',name:profile.name},profile.name || player,profile.description,
        depth===undefined?'system':roleOf(persona.role),undefined,depth);
    }
    for (const [index,message] of exampleTurns(card?.mes_example ?? '',character,player).entries())
      add('card','examples',{id:card?.id,itemId:index,field:'mes_example',name:card?.name},'mes_example',message.content,message.role,'assembler.examples');
    for (const [index,message] of history.entries())
      add('dialogue','history',{itemId:index,field:'message',name:message.name},message.name || '',message.content,
        roleOf(message.role),message.name ? undefined : 'assembler.history');

    const blocks: Block[] = [];
    const append=(...names:string[])=>{
      for(const name of names)for(const block of slots.get(name) ?? [])blocks.push(block);
    };
    function insertHistory(show:boolean){
      const turns=show?slots.get('history') ?? []:[],injections=slots.get('at_depth') ?? [];
      const roleOrder={assistant:0,user:1,system:2};
      injections.sort((a,b)=>b.depth!-a.depth! || (a.order??100)-(b.order??100) || roleOrder[a.role]-roleOrder[b.role] ||
        (native?0:Number(b.category==='preset')-Number(a.category==='preset')));
      // Iterate the chronological history once. Depth zero follows the last real message.
      let next=0;
      for(let i=0;i<=turns.length;i++){
        while(injections[next] && injections[next]!.depth!>=turns.length-i)blocks.push(injections[next++]!);
        const turn=turns[i];if(turn)blocks.push(turn);
      }
    }
    if(native && chatPreset){
      const markers:Record<string,string[]>={
        worldInfoBefore:['before_char'],worldInfoAfter:['after_char'],personaDescription:['persona_before','persona_after',
          'persona_above_note','persona_below_note'],charDescription:['description'],charPersonality:['personality'],
        scenario:['scenario'],dialogueExamples:['before_em','examples','after_em'],chatHistory:['before_an','after_an'],
      };
      // Collect every depth injection before expanding history. A depth
      // prompt can itself be listed after the history marker.
      for(const [i,part] of native.parts.entries()){
        if('marker' in part)continue;
        const {prompt:p,text,rule}=part;
        const depth=p.injection_position===1?nonnegative(p.injection_depth,4):undefined;
        const source=rule?{id:card?.id,field:rule,name:card?.name}:
          {id:chatPreset.id,itemId:p.identifier,field:'prompt',name:chatPreset.name};
        add(rule?'card':'preset',depth===undefined?'native'+i:'at_depth',source,p.name || String(p.identifier),text,
          roleOf(p.role),rule?'assembler.'+rule:undefined,depth,p.injection_order,part.limited);
      }
      let historySeen=false;
      for(const [i,part] of native.parts.entries()){
        if('marker' in part){
          append(...markers[part.marker]!);
          if(part.marker==='chatHistory'){historySeen=true;insertHistory(true);}
        }else append('native'+i);
      }
      if(!historySeen)insertHistory(false);
      for(const block of blocks){
        if(block.slot.startsWith('native'))block.slot='native';
        if(['description','personality','scenario'].includes(block.slot))block.slot='card';
      }
    }else{
      append('preset_before','before_char','persona_before','card','persona_after','after_char','before_em','examples',
        'after_em','before_an','persona_above_note','author_note','persona_below_note','after_an');
      insertHistory(true);
      for(const slot of ['card_post','post_history'])for(const block of slots.get(slot) ?? []){
        block.slot='post_history';blocks.push(block);
      }
    }
    const byCategory = Object.fromEntries(categories.map(key=>[key,{chars:0,tokens:0,share:0}])) as Record<Category,Size & {share:number}>;
    let totalChars=0, totalTokens=0;
    const uncertainties:(Uncertainty & {blockId:string})[]=[];
    for (const block of blocks) {
      if(!block.uncertainties.length)Object.assign(block,preprocess(block.text,env));
      for(const issue of block.uncertainties)uncertainties.push({...issue,blockId:block.id});
      // A nested outlet also contributes to this block. Record it once even
      // when several direct references share it, without traversing cycles.
      const used=new Set(block.outletRefs);
      for(const name of used){
        const outlet=outlets.get(name);
        if(!outlet)continue;
        outlet.references.push(block.id);
        for(const entry of outlet.entries)for(const dependency of entry.outletRefs)used.add(dependency);
      }
      if (!block.text.trim()) { block.included=false; block.omittedReason='assembler.emptyBlock'; continue; }
      Object.assign(block,app.TAContext.estimate(block.text,input.tokenProfile));
      totalChars+=block.chars; totalTokens+=block.tokens;
      byCategory[block.category].chars+=block.chars; byCategory[block.category].tokens+=block.tokens;
    }
    for (const stat of Object.values(byCategory)) stat.share=totalTokens ? stat.tokens/totalTokens : 0;
    const contextWindow=nonnegative(input.contextWindow,8192) || 8192;
    return {blocks,outlets:Array.from(outlets.values()),uncertainties,simulation,totalChars,totalTokens,byCategory,contextWindow,
      bareCardRules,skippedPrompts:native?.skippedPrompts ?? [],scopeId:native?.scopeId,
      utilization:totalTokens/contextWindow,overLimit:totalTokens>contextWindow};
  }
  function toModelMessages(assembled: Pick<ReturnType<typeof assemble>,'blocks'>): {role: Role; content: string}[] {
    const result: {role: Role; content: string}[] = [];
    for (const block of assembled.blocks) {
      if (!block.included || !block.text.trim()) continue;
      const previous=result.at(-1);
      const role=roleOf(block.role);
      if (role==='system' && previous?.role==='system') previous.content+='\n\n'+block.text;
      else result.push({role,content:block.text});
    }
    return result;
  }
  Object.assign(globalThis,{TAContextAssembler:{assemble,toModelMessages,greeting},
    TAChatPresetAssembly:{...TAChatPresetAssembly,assembleChatPreset:assemble}});
})();
