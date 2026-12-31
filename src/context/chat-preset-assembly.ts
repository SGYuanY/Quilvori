// Pure ST preset projection shared by preview, single and paired playtests.
// No reference to the optional native preset decoder is evaluated on legacy paths.
namespace TAChatPresetAssembly {
  type Preset=TAChatPresets.ChatPresetDocument;
  type Id=TAChatPresets.Id;
  type Protocol='chat'|'responses'|'anthropic'|'gemini'|'cohere';
  type Model={protocol?:string;providerId?:string;reasoningEffort?:string;maxOutputTokens?:number};
  type Status='applied'|'clamped'|'saved-inactive'|'thinking-override';
  type Parameter={key:string;savedValue:unknown;wireField:string|null;wireValue:number|null;status:Status;reasonKey:string};
  export type Skipped={identifier:Id;reason:'disabled'|'unlisted'|'trigger'|'missing'|'private'|'duplicate'|'unknown-marker'|'empty'};
  type Part={marker:string}|{prompt:TAChatPresets.Prompt;text:string;rule?:string;limited?:boolean};

  // Only top-level placeholders participate. An example in a comment or EJS
  // cannot select the direction of an override or duplicate the other text.
  function originals(source:string){
    if(!source.includes('{{'))return [];
    const tree=TATextSpans.expressions(source);
    if(tree.limited)return [];
    return tree.atoms.filter(node=>node.kind==='macro' && !node.incomplete &&
      node.parts.length===1 && TATextSpans.macroName(node).toLowerCase()==='original');
  }
  function substitute(source:string,slots:TATextSpans.Range[],replacement:string){
    const chunks:string[]=[];
    let cursor=0;
    if(slots.length*replacement.length>4*TATextSpans.inputLimit)return undefined;
    for(const {start,end} of slots){
      chunks.push(source.slice(cursor,start),replacement);cursor=end;
    }
    return chunks.join('')+source.slice(cursor);
  }
  function ruleText(prompt:TAChatPresets.Prompt,card?:LibraryCard|null){
    const text=prompt.content ?? '',slots=originals(text);
    const rule=prompt.identifier==='main'?'system_prompt':
      prompt.identifier==='jailbreak'?'post_history_instructions':undefined;
    const override=rule && card?.[rule];
    const base=substitute(text,slots,'')!;
    if(!override?.trim() || prompt.forbid_overrides)return {text:base};
    const placeholders=originals(override);
    const merged=placeholders.length?substitute(override,placeholders,base):
      slots.length?substitute(text,slots,override):override;
    return merged===undefined?{rule,text:placeholders.length?override:text,limited:true}:{rule,text:merged};
  }
  export function sequence(preset:Preset,scopeId?:Id|null,trigger='normal',card?:LibraryCard|null){
    const core=TAChatPresets;
    if(!core.valid(preset))throw Error('chatPreset.invalid');
    const id=scopeId ?? preset.meta.activeScopeId ?? preset.prompt_order[0]?.character_id;
    const scope=preset.prompt_order.find(row=>core.sameId(row.character_id,id));
    if(!scope)throw Error('chatPreset.scope');
    const definitions=new Map(preset.prompts.map(p=>[String(p.identifier),p]));
    const privateIds=new Set(preset.meta.noSendIdentifiers.map(String));
    const visited=new Set<string>(),parts:Part[]=[],skippedPrompts:Skipped[]=[];
    for(const row of scope.order){
      const key=String(row.identifier),prompt=definitions.get(key);
      const skip=(reason:Skipped['reason'])=>skippedPrompts.push({identifier:row.identifier,reason});
      if(visited.has(key)){skip('duplicate');continue;}
      visited.add(key);
      if(!prompt){skip('missing');continue;}
      if(privateIds.has(key)){skip('private');continue;}
      if(!(row.enabled ?? prompt.enabled ?? true)){skip('disabled');continue;}
      if(prompt.injection_trigger?.length && !prompt.injection_trigger.includes(trigger)){skip('trigger');continue;}
      if(core.SYSTEM_MARKER_IDS.some(marker=>core.sameId(marker,prompt.identifier))){
        parts.push({marker:key});continue;
      }
      if(prompt.marker){skip('unknown-marker');continue;}
      const resolved=ruleText(prompt,card);
      if(!resolved.text.trim()){skip('empty');continue;}
      parts.push({prompt,...resolved});
    }
    for(const {identifier} of preset.prompts)
      if(!visited.has(String(identifier)))skippedPrompts.push({identifier,reason:'unlisted'});
    return {scopeId:scope.character_id,parts,skippedPrompts};
  }

  type Options={scopeId?:Id|null;trigger?:string;card?:LibraryCard|null;tokenProfile?:string;
    actualUsage?:number|{inputTokens?:number;totalTokens?:number}};
  type Size={chars:number;tokens:number};
  type ProjectedBlock=Size & {source:{field:string;itemId?:Id};included:boolean};
  type Reason=Exclude<Skipped['reason'],'unlisted'>|'omitted';
  // Percentages are apportioned and added as integer tenths, including the
  // collapsed segment. Never round the individual ratios independently.
  function apportion(items:{tokens:number;units:number;share:number}[]){
    const total=items.reduce((n,item)=>n+item.tokens,0);
    if(!total)return 0;
    let left=1000;
    const ranked=items.map((item,index)=>{
      item.units=Math.floor(item.tokens*1000/total);
      left-=item.units;
      return {item,index,remainder:item.tokens*1000%total};
    });
    ranked.sort((a,b)=>b.remainder-a.remainder || b.item.tokens-a.item.tokens || a.index-b.index);
    for(let i=0;i<left;i++)ranked[i]!.item.units++;
    for(const item of items)item.share=item.units/10;
    return total;
  }
  export function analyzeEffectiveStructure(preset:Preset,options:Options={}){
    const {trigger='normal',card,tokenProfile,actualUsage}=options;
    const {scopeId,parts,skippedPrompts}=sequence(preset,options.scopeId,trigger,card);
    const {scopeOf,isMarker,isSeparator}=TAChatPresetStitch;
    const app=globalThis as typeof globalThis & {
      TAContext?:{estimate(value:string,profile?:string):Size};
      TAContextAssembler?:{assemble(input:Options & {chatPreset:Preset}):{blocks:ProjectedBlock[]}};
      TAFormats?:{statusBook:unknown};
    };
    const sizes=new Map<string,Size>();
    // sequence has already resolved card overrides. Use the real assembler
    // for late name/outlet expansion, counting only attributable prompt text.
    if(app.TAContextAssembler && app.TAFormats?.statusBook && app.TAContext?.estimate &&
      parts.some(part=>'text' in part && part.text.includes('{{'))){
      const assembled=app.TAContextAssembler.assemble({chatPreset:{...preset,rawParams:{}},scopeId,trigger,card,tokenProfile});
      for(const {source,chars,tokens,included} of assembled.blocks){
        const id=source.field==='prompt'?source.itemId:source.field==='system_prompt'?'main':
          source.field==='post_history_instructions'?'jailbreak':undefined;
        if(id!==undefined)sizes.set(String(id),included?{chars,tokens}:{chars:0,tokens:0});
      }
    }
    function measure(text:string){
      if(app.TAContext?.estimate)return app.TAContext.estimate(text,tokenProfile);
      const chars=Array.from(text).length;
      return {chars,tokens:Math.ceil(chars/3)};
    }
    const definitions=new Map(preset.prompts.map(p=>[String(p.identifier),p]));
    const first=new Map<string,number>(),duplicates:number[]=[];
    for(const [index,row] of scopeOf(preset,scopeId).order.entries()){
      const key=String(row.identifier);
      if(!first.has(key))first.set(key,index);
      else duplicates.push(index);
    }
    function describe(id:Id,index:number,reason?:Reason){
      const p=definitions.get(String(id)) ?? {identifier:id};
      const marked=(list:Id[])=>list.some(other=>TAChatPresets.sameId(other,id));
      return {identifier:p.identifier,name:p.name || String(id),index,marker:isMarker(p),triggers:p.injection_trigger ?? [],
        position:p.injection_position ?? 0,depth:p.injection_depth!=null && p.injection_depth>=0?p.injection_depth:4,
        order:p.injection_order ?? 100,role:p.role ?? 'system',locked:marked(preset.meta.lockedIdentifiers),
        noSend:marked(preset.meta.noSendIdentifiers),reasons:reason?[reason]:[],chars:0,tokens:0,units:0,share:0};
    }
    type Item=ReturnType<typeof describe>;
    const leading:Item[]=[],lanes:{marker:Item;blocks:Item[]}[]=[],depth:Item[]=[],effective:Item[]=[];
    const bypass:Item[]=[],separators:Item[]=[];
    let lane=leading;
    for(const part of parts){
      const id='marker' in part?part.marker:part.prompt.identifier;
      const item=describe(id,first.get(String(id))!);
      if('marker' in part){lane=[];lanes.push({marker:item,blocks:lane});continue;}
      const size=sizes.get(String(id)) ?? measure(part.text);
      if(!size.chars){item.reasons.push('empty');bypass.push(item);continue;}
      Object.assign(item,size);
      effective.push(item);
      if(item.position===1)depth.push(item);
      else lane.push(item);
    }
    let duplicate=0;
    for(const {identifier,reason} of skippedPrompts){
      const key=String(identifier),p=definitions.get(key);
      const divider=(reason==='empty' || reason==='disabled' || reason==='trigger') && p && isSeparator(p);
      const index=reason==='duplicate'?duplicates[duplicate++]!:first.get(key) ?? -1;
      const item=describe(identifier,index,divider?undefined:reason==='unlisted'?'omitted':reason);
      (divider?separators:bypass).push(item);
    }
    const role=(p:Item)=>p.role==='assistant'?0:p.role==='user'?1:2;
    depth.sort((a,b)=>b.depth-a.depth || a.order-b.order || role(a)-role(b));
    const totalTokens=apportion(effective);
    const small:Item[]=[],segments:{items:Item[];small:boolean;units:number;share:number}[]=[];
    if(totalTokens)for(const item of [...leading,...lanes.flatMap(l=>l.blocks),...depth]){
      if(item.units<20)small.push(item);
      else segments.push({items:[item],small:false,units:item.units,share:item.share});
    }
    if(small.length){
      const units=small.reduce((sum,b)=>sum+b.units,0);
      segments.push({items:small,small:true,units,share:units/10});
    }
    return {scopeId,trigger,leading,lanes,depth,bypass,separators,effective,segments,
      totalTokens,totalShare:totalTokens?100:0,actualUsage};
  }

  // Key, lower and upper bounds, integral value. Only explicitly supported
  // fields are projected. A protocol's required connection options never
  // originate from the preset.
  type Rule=[string,number,number,boolean?];
  const topP:Rule=['top_p',0,1],topK:Rule=['top_k',1,2147483647,true];
  const temperature:Rule=['temperature',0,2],seed:Rule=['seed',0,2147483647,true];
  const matrix:Record<Protocol,Record<string,Rule>>={
    chat:{temperature,top_p:topP,frequency_penalty:['frequency_penalty',-2,2],presence_penalty:['presence_penalty',-2,2],seed},
    responses:{temperature,top_p:topP},
    anthropic:{temperature:['temperature',0,1],top_p:topP,top_k:topK},
    gemini:{temperature,top_p:['topP',0,1],top_k:['topK',1,2147483647,true],seed,
      frequency_penalty:['frequencyPenalty',-2,2],presence_penalty:['presencePenalty',-2,2]},
    cohere:{temperature:['temperature',0,5],top_p:['p',0.01,0.99],top_k:['k',1,500,true],seed,
      frequency_penalty:['frequency_penalty',0,1],presence_penalty:['presence_penalty',0,1]},
  };
  function thinking(protocol:string,provider:string,model:Model){
    const effort=model.reasoningEffort;
    if(!effort || ['auto','none','off'].includes(effort))return false;
    if(protocol==='anthropic')return !model.maxOutputTokens || model.maxOutputTokens>1024;
    return ['chat','responses'].includes(protocol) && ['openai','azure','deepseek'].includes(provider);
  }
  // Never enumerate a native preset's raw settings. Unknown keys may hold
  // multi-megabyte scripts or device configuration.
  const samplingKeys=['temperature','top_p','top_k','top_a','min_p','presence_penalty','frequency_penalty',
    'repetition_penalty','openai_max_context','openai_max_tokens','seed','stream_openai'];
  export function samplingParams(raw:Preset['rawParams']){
    const params:Record<string,number|boolean|string|null>={};
    for(const key of samplingKeys){
      if(!Object.hasOwn(raw,key))continue;
      const value=raw[key];
      if(value===null || typeof value==='boolean' || typeof value==='number' && Number.isFinite(value) ||
          typeof value==='string' && value.length<=128 && !TAChatPresets.hasSensitiveData(value))params[key]=value;
    }
    return params;
  }
  export function resolveSamplingSupport(preset:Pick<Preset,'rawParams'>|null|undefined,
      protocol?:string,providerId?:string,modelConfig:Model={}){
    const requested=protocol ?? modelConfig.protocol ?? 'chat';
    const wire=requested==='auto'?'responses':requested;
    const provider=providerId ?? modelConfig.providerId ?? '';
    const rules:Record<string,Rule>=Object.hasOwn(matrix,wire)?matrix[wire as Protocol]:{};
    const rows:Parameter[]=[],wireSampling:Record<string,number>={};
    for(const [key,savedValue] of Object.entries(samplingParams(preset?.rawParams ?? {}))){
      const rule=Object.hasOwn(rules,key)?rules[key]:undefined;
      const row:Parameter={key,savedValue,wireField:rule?.[0] ?? null,wireValue:null,
        status:'saved-inactive',reasonKey:'sampling.unsupported'};
      rows.push(row);
      if(!rule || (wire==='chat' && provider==='deepseek' && key==='seed'))continue;
      if(typeof savedValue!=='number' || !Number.isFinite(savedValue) ||
        (key==='seed' && savedValue<0) || (key==='top_k' && savedValue<=0)){
        row.reasonKey='sampling.inactive';continue;
      }
      if(thinking(wire,provider,modelConfig) && ['temperature','top_p','top_k'].includes(key)){
        row.status='thinking-override';row.reasonKey='sampling.thinking';continue;
      }
      const [field,min,max,integer]=rule;
      const value=Math.max(min,Math.min(max,integer?Math.trunc(savedValue):savedValue));
      row.status=value===savedValue?'applied':'clamped';
      row.reasonKey=value===savedValue?'sampling.applied':'sampling.clamped';
      row.wireValue=wireSampling[field]=value;
    }
    return {protocol:wire,rows,wireSampling};
  }
}
