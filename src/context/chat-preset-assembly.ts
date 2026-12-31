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
  type Part={marker:string}|{prompt:TAChatPresets.Prompt;text:string;rule?:string};

  function ruleText(prompt:TAChatPresets.Prompt,card?:LibraryCard|null){
    const text=prompt.content ?? '';
    const rule=prompt.identifier==='main'?'system_prompt':
      prompt.identifier==='jailbreak'?'post_history_instructions':undefined;
    const override=rule && card?.[rule];
    if(!override?.trim() || prompt.forbid_overrides)return {text:text.replace(/\{\{original\}\}/gi,'')};
    // The card can incorporate the preset's default. Also allow the
    // reverse placeholder in an authored preset, without recursive expansion.
    const original=/\{\{original\}\}/gi;
    return {rule,text:/\{\{original\}\}/i.test(override)
      ? override.replace(original,()=>text.replace(original,''))
      : /\{\{original\}\}/i.test(text)?text.replace(original,()=>override):override};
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
