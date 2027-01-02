// Native Chat Completion documents. The same decoder runs before the store
// loads, in backup workers and in the desktop process without a renderer.
namespace TAChatPresets {
  export type Id = string | number;
  type Fields = Record<string, unknown>;
  export type Prompt = Fields & {
    identifier:Id; name?:string; role?:string; content?:string; marker?:boolean;
    enabled?:boolean; system_prompt?:boolean; forbid_overrides?:boolean;
    injection_position?:number; injection_depth?:number; injection_order?:number; injection_trigger?:string[];
  };
  export type Scope = Fields & {character_id:Id; order:(Fields & {identifier:Id; enabled?:boolean})[]};
  export interface ChatPresetDocument {
    id:Id; name:string; schemaVersion:1; rawParams:Fields; prompts:Prompt[]; prompt_order:Scope[];
    meta:{
      tags:string[]; group:string; notes:string; lockedIdentifiers:Id[]; noSendIdentifiers:Id[];
      derivedFrom:Id|null; activeScopeId:Id|null; createdAt:string; updatedAt:string;
      isTemplate?:boolean; templateSummary?:string;
      linkedWorks?:{characterIds?:Id[];worldBookIds?:Id[];personaIds?:Id[]};
    };
  }
  type Options = {id?:Id; name?:string; activeScopeId?:Id};
  type Removal = {path:string; key:string; reason:string};
  const app=globalThis as typeof globalThis & {
    TAStore?:{uid(prefix:string):string; sameId(a:unknown,b:unknown):boolean};
    TAI18n?:{t(key:string):string};
  };
  export const SYSTEM_MARKER_IDS=Object.freeze(['worldInfoBefore','personaDescription','charDescription',
    'charPersonality','scenario','worldInfoAfter','dialogueExamples','chatHistory'] as const);
  export const BUILTIN_EDITABLE_IDS=Object.freeze(['main','nsfw','jailbreak','enhanceDefinitions'] as const);
  const reserved=new Set(['id','schemaVersion','meta','rawParams','prompts','prompt_order']);
  const text=(v:unknown):v is string=>typeof v==='string';
  const strings=(v:unknown):v is string[]=>Array.isArray(v) && v.every(text);
  const object=(v:unknown):v is Fields=>v!==null && typeof v==='object' &&
    !Array.isArray(v) && Object.prototype.toString.call(v)==='[object Object]';
  export const isId=(v:unknown):v is Id=>text(v)?!!v.trim():Number.isSafeInteger(v);
  export const sameId=(a:unknown,b:unknown)=>app.TAStore?.sameId(a,b) ??
    (isId(a) && isId(b) && String(a)===String(b));
  export function uid(prefix:string){
    return app.TAStore?.uid(prefix) ?? prefix+'_'+(app.crypto?.randomUUID?.() ??
      Date.now().toString(36)+'_'+Math.random().toString(36).slice(2));
  }
  function invalid(field:string):never {
    const key='提示词预设字段格式无效';
    throw Object.assign(Error(app.TAI18n?.t(key) ?? key),{presetField:field});
  }

  const pem=/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/;
  const unsafe=new Set(['__proto__','constructor','prototype']);
  // ST 1.20 stores request overrides as a single per-provider object. Never
  // export any of its body, header or provider-specific children separately.
  const cloudFields=new Set(['vertexai_region','vertexai_express_project_id','azure_deployment_name','workers_ai_account_id',
    'additional_parameters','custom_provider_state']);
  // Normalize only for classification. All retained keys keep their spelling.
  function privateField(key:string,legacy:boolean){
    if(unsafe.has(key))return 'unsafe_key';
    if(pem.test(key))return 'private_key';
    const k=key.replace(/([a-z0-9])([A-Z])/g,'$1_$2').toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_|_$/g,'');
    if(cloudFields.has(k))return 'cloud_config';
    if(/(?:^|_)tokens$/.test(k) || /^(?:token_padding|token_budget|tokenizer|token_count|(?:bos|eos|pad|stop)_token)$/.test(k))return;
    if(/(?:^|_)(?:reverse_proxy|proxy|proxy_url|custom_url|api_url|base_url|api_base|endpoint)$/.test(k))return 'proxy';
    if(/(?:^|_)headers?$/.test(k))return 'headers';
    if(/(?:^|_)model(?:_?id)?$/.test(k) || k==='chat_completion_source')return 'model';
    if(/^custom_(?:include|exclude)_body$/.test(k))return 'request_body';
    // Only the newly recognized vendor keys can be migrated. The original
    // custom_* fields above remain forbidden even inside legacy subtrees.
    if(/(?:^|_)(?:include|exclude)_body$/.test(k))return legacy?'cloud_config':'request_body';
    if(/(?:^|_)(?:api_?key|secret|password|passwd|private_?key|access_key|secret_key|authorization|bearer|cookies?|service_?account|credentials?|token)$/.test(k) ||
       /(?:^|_)(?:api_?key|access_key|private_?key|service_?account|access_token|refresh_token)_(?:json|file|path|id|key|pem)$/.test(k))
      return 'credential';
  }
  // A rejected subtree is never visited for diagnostics. The report contains
  // field addresses only, even when a header value is itself a nested object.
  function scan(input:unknown,report?:Removal[],legacy=false):unknown {
    const stack=new Set<object>();
    function visit(value:unknown,path:string,depth:number):unknown {
      if(depth>256)invalid('depth');
      if(value===null || typeof value==='boolean' || Number.isFinite(value))return value;
      if(text(value)){
        if(!pem.test(value))return value;
        if(!report || legacy)invalid('private_key');
        report.push({key:'',path,reason:'private_key'});
        return '';
      }
      if(!Array.isArray(value) && !object(value) || stack.has(value))invalid('json');
      stack.add(value);
      let result:unknown;
      if(Array.isArray(value)){
        const list:unknown[]=[];
        if(Object.keys(value).length!==value.length)invalid('array');
        for(let i=0;i<value.length;i++){
          const item=visit(value[i],report?path+'['+i+']':'',depth+1);
          if(report || legacy)list.push(item);
        }
        result=list;
      }else{
        const out:Fields={};
        for(const [key,child] of Object.entries(value)){
          const reason=privateField(key,legacy) ?? (text(child) && pem.test(child)?'private_key':undefined);
          const field=report && pem.test(key)?'[redacted]':key;
          const address=report?path+'.'+field:'';
          if(reason){
            if(legacy && reason==='cloud_config'){
              // A new device field must not hide a previously forbidden subtree.
              visit(child,'',depth+1);
              continue;
            }
            if(!report)invalid('private');
            report.push({path:address,key:field,reason});
            if(key==='content' && reason==='private_key')out[key]='';
            continue;
          }
          const item=visit(child,address,depth+1);
          if(report || legacy)out[key]=item;
        }
        result=out;
      }
      stack.delete(value);
      return result;
    }
    return visit(input,'$',0);
  }
  export function stripSensitiveFields(raw:unknown){
    const stripped:Removal[]=[];
    return {sanitized:scan(raw,stripped),stripped};
  }
  // Only for stored documents, never for validating a new write or an ST import.
  export function stripLegacyCloudFields(doc:unknown){
    return scan(doc,undefined,true);
  }
  export function hasSensitiveData(value:unknown):boolean {
    try{scan(value);return false;}catch{return true;}
  }

  const ownKeys=(row:Fields,allowed:string[])=>Object.keys(row).every(key=>allowed.includes(key));
  const flag=(v:unknown)=>typeof v==='boolean';
  const timestamp=(v:unknown)=>text(v) && Number.isFinite(Date.parse(v));
  function prompt(row:unknown):row is Prompt {
    return object(row) && isId(row.identifier) &&
      ['name','role','content'].every(k=>!Object.hasOwn(row,k) || text(row[k])) &&
      ['marker','enabled','system_prompt','forbid_overrides'].every(k=>!Object.hasOwn(row,k) || flag(row[k])) &&
      ['injection_position','injection_depth','injection_order'].every(k=>!Object.hasOwn(row,k) || Number.isSafeInteger(row[k])) &&
      (!Object.hasOwn(row,'injection_trigger') || strings(row.injection_trigger));
  }
  function scope(row:unknown):row is Scope {
    return object(row) && isId(row.character_id) && Array.isArray(row.order) &&
      row.order.every(item=>object(item) && isId(item.identifier) && (!Object.hasOwn(item,'enabled') || flag(item.enabled)));
  }
  const unique=(values:Id[])=>new Set(values.map(String)).size===values.length;
  // In prose, "Secret:" and "Token:" can introduce story facts or length
  // limits. Keep the stricter structured-key checks in privateField.
  const credentialAssignment=/\b(?:api[_ -]?key|(?:access|refresh|auth)[_ -]?token|(?:private|secret)[_ -]?key|client[_ -]?secret|passwd)["']?\s*[:=]\s*["']?\S+/i;
  export function safeLocalText(value:unknown):value is string{
    return text(value) && !/[\ud800-\udfff\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value) &&
      !/-----BEGIN [\w ]+-----|\bBearer\s+[\w./+=~-]+|\b(?:sk-|ghp_|AIza)[\w-]{8,}/i.test(value) &&
      !credentialAssignment.test(value);
  }
  function linkedWorks(value:unknown){
    return object(value) && ownKeys(value,['characterIds','worldBookIds','personaIds']) &&
      Object.values(value).every(ids=>Array.isArray(ids) && ids.length<=32 && ids.every(id=>
        isId(id) && !unsafe.has(String(id)) && safeLocalText(String(id))) && unique(ids));
  }
  export function diagnose(value:unknown):string[] {
    if(!object(value) || !ownKeys(value,['id','name','schemaVersion','rawParams','prompts','prompt_order','meta']) ||
        value.schemaVersion!==1 || !isId(value.id) || !text(value.name) || !value.name.trim())return ['document'];
    if(hasSensitiveData(value))return ['private'];
    if(!object(value.rawParams) || Object.keys(value.rawParams).some(k=>reserved.has(k)))return ['rawParams'];
    if(!Array.isArray(value.prompts) || !value.prompts.every(prompt))return ['prompts'];
    const ids=new Set(value.prompts.map(p=>String(p.identifier)));
    if(ids.size!==value.prompts.length)return ['prompts.identifier'];
    if(!Array.isArray(value.prompt_order) || !value.prompt_order.every(scope))return ['prompt_order'];
    const scopes=value.prompt_order.map(s=>s.character_id);
    if(!unique(scopes))return ['prompt_order.character_id'];
    const m=value.meta;
    const refs=(list:unknown)=>Array.isArray(list) && list.every(id=>isId(id) && ids.has(String(id))) && unique(list);
    if(!object(m) || !ownKeys(m,['tags','group','notes','lockedIdentifiers','noSendIdentifiers',
        'isTemplate','templateSummary','linkedWorks','derivedFrom','activeScopeId','createdAt','updatedAt']) || !strings(m.tags) || !text(m.group) || !text(m.notes) ||
        (Object.hasOwn(m,'isTemplate') && !flag(m.isTemplate)) ||
        (Object.hasOwn(m,'templateSummary') && (!safeLocalText(m.templateSummary) || m.templateSummary.length>400)) ||
        (Object.hasOwn(m,'linkedWorks') && !linkedWorks(m.linkedWorks)) ||
        !refs(m.lockedIdentifiers) || !refs(m.noSendIdentifiers) || !(m.derivedFrom===null || isId(m.derivedFrom)) ||
        !(m.activeScopeId===null || scopes.some(id=>sameId(id,m.activeScopeId))) ||
        !timestamp(m.createdAt) || !timestamp(m.updatedAt))return ['meta'];
    return [];
  }
  export function valid(value:unknown):value is ChatPresetDocument {
    return !diagnose(value).length;
  }
  export function importNativePreset(raw:unknown,options:Options={}){
    const {sanitized,stripped}=stripSensitiveFields(raw);
    if(!object(sanitized) || sanitized.type==='script')invalid('document');
    const {prompts,prompt_order=[],...rawParams}=sanitized;
    const warnings:string[]=[];
    for(const key of reserved)if(Object.hasOwn(rawParams,key)){
      delete rawParams[key];warnings.push('reserved.'+key);
    }
    if(!Array.isArray(prompts) || !prompts.every(prompt))invalid('prompts');
    if(!Array.isArray(prompt_order) || !prompt_order.every(scope))invalid('prompt_order');
    const ids=new Set(prompts.map(row=>String(row.identifier)));
    for(const [i,group] of prompt_order.entries()){
      for(const [j,item] of group.order.entries())if(!ids.has(String(item.identifier)))
        warnings.push('prompt_order['+i+'].order['+j+'].identifier');
    }
    const activeScopeId=options.activeScopeId ?? prompt_order.find(s=>sameId(s.character_id,100001))?.character_id ??
      prompt_order[0]?.character_id ?? null;
    const now=new Date().toISOString();
    const preset:ChatPresetDocument={
      id:options.id ?? uid('chat'), name:options.name ?? (text(rawParams.name) && rawParams.name.trim()?rawParams.name:'Chat'),
      schemaVersion:1,rawParams,prompts,prompt_order,
      meta:{tags:[],group:'',notes:'',lockedIdentifiers:[],noSendIdentifiers:[],derivedFrom:null,
        activeScopeId,createdAt:now,updatedAt:now},
    };
    const [problem]=diagnose(preset);
    if(problem)invalid(problem);
    return {preset,stripped,warnings};
  }
  // </st-pack> The companion only needs the native decoder above.
  const helperKeys=new Set(['tavern_helper','tavernhelper','tavernhelper_scripts','tavern_helper_scripts',
    'tavern_helper_console','tavernhelper_console','transam_console']);
  const scriptKey=(key:string)=>helperKeys.has(key.toLowerCase());
  const byteCount=(value:unknown)=>TAChatPresetHistory.jsonBytes(value);
  export function scriptAssets(raw:Fields){
    const ext=object(raw.extensions)?raw.extensions:{};
    return [raw,ext].flatMap((owner,i)=>Object.entries(owner).filter(([key])=>scriptKey(key)).map(([key,value])=>{
      const scripts=Array.isArray(value)?value:object(value) && Array.isArray(value.scripts)?value.scripts:[];
      return {key,path:(i?'extensions.':'')+key,bytes:byteCount(value),count:scripts.length};
    }));
  }
  export function classifyImport(raw:unknown,options:Options={}){
    if(!object(raw))return {kind:'invalid'} as const;
    try{
      if(raw.type==='script'){
        const name=text(raw.name) && !pem.test(raw.name)?raw.name:'';
        return {kind:'script',name,type:'script',bytes:byteCount(raw)} as const;
      }
      const decoded=importNativePreset(raw,options),{preset}=decoded;
      const ext=preset.rawParams.extensions;
      const rules=new Map(preset.prompts.map(p=>[String(p.identifier),p]));
      const scope=preset.prompt_order.find(s=>sameId(s.character_id,preset.meta.activeScopeId));
      const seen=new Set<string>();
      let active=0;
      for(const row of scope?.order ?? []){
        const id=String(row.identifier),p=rules.get(id);
        if(!p || seen.has(id))continue;
        seen.add(id);
        if((row.enabled ?? p.enabled ?? true) && !p.marker && !SYSTEM_MARKER_IDS.some(key=>sameId(key,id)) &&
          p.content?.trim() && (!p.injection_trigger?.length || p.injection_trigger.includes('normal')))active++;
      }
      const regex=(object(ext) && Array.isArray(ext.regex_scripts)?ext.regex_scripts.length:0)+
        (Array.isArray(preset.rawParams.regex_scripts)?preset.rawParams.regex_scripts.length:0);
      return {kind:'preset',...decoded,active,regex,scripts:scriptAssets(preset.rawParams)} as const;
    }catch{return {kind:'invalid'} as const;}
  }
  function removeScripts(raw:Fields){
    for(const owner of [raw,raw.extensions])if(object(owner))
      for(const key of Object.keys(owner))if(scriptKey(key))delete owner[key];
  }
  export function stripExtensionScripts(doc:ChatPresetDocument){
    if(!valid(doc))invalid('document');
    const preset=structuredClone(doc),removed=scriptAssets(doc.rawParams);
    removeScripts(preset.rawParams);
    return {preset,removed};
  }

  export type ExportOptions={includePrivate?:boolean;stripScripts?:boolean;excludeUnsafeExtensions?:boolean};
  // Inspect each vendor field as a unit. Leave public authored prose untouched.
  // Never put a copied private value (even as a property name) in the report.
  function project(doc:ChatPresetDocument,options:ExportOptions){
    const [problem]=diagnose(doc);
    if(problem)invalid(problem);
    const {includePrivate=false,stripScripts=false,excludeUnsafeExtensions=false}=options;
    const raw:Fields & Pick<ChatPresetDocument,'prompts'|'prompt_order'>=
      structuredClone({...doc.rawParams,prompts:doc.prompts,prompt_order:doc.prompt_order});
    if(stripScripts)removeScripts(raw);
    const removed:Removal[]=[];
    const hidden=new Set(doc.meta.noSendIdentifiers.map(String));
    if(includePrivate===true || !hidden.size)return {raw,removed};
    const privateRow=(row:{identifier:Id})=>hidden.has(String(row.identifier));
    const secrets=raw.prompts.filter(privateRow).map(p=>p.content?.trim()).filter(text).filter(Boolean);
    raw.prompts=raw.prompts.filter(p=>!privateRow(p));
    for(const scope of raw.prompt_order)scope.order=scope.order.filter(row=>!privateRow(row));
    if(!excludeUnsafeExtensions)return {raw,removed};

    // Count the original text, not the JSON escape sequences. Short placeholders
    // like "0" and "normal" only identify a copy when they fill the entire field.
    const exact=new Set<string>(),embedded=new Set<string>();
    const normalize=(s:string)=>s.replace(/\r\n?/g,'\n');
    const escaped=(s:string)=>JSON.stringify(s).slice(1,-1);
    for(const secret of secrets){
      const body=normalize(secret),long=body.length>=8 || new TextEncoder().encode(body).length>=8;
      const variants=[body,escaped(body)];
      if(body!==secret)variants.push(escaped(secret));
      for(const variant of variants){
        exact.add(variant);
        if(long)embedded.add(variant);
      }
    }
    const copies=(value:string)=>{
      const normalized=normalize(value).trim();
      if(exact.has(normalized))return true;
      for(const body of embedded)if(normalized.includes(body))return true;
      return false;
    };
    // Bound inspection per vendor field. Opaque data is never decoded or run.
    function risk(value:unknown,group:boolean,budget:{nodes:number;chars:number},depth=0,reference=false):string|undefined{
      if(--budget.nodes<0 || depth>32)return 'opaque';
      if(reference && isId(value) && hidden.has(String(value)))return 'private_reference';
      if(text(value)){
        if((budget.chars-=value.length)<0 || /^data:|^[A-Za-z\d+/]{512}/i.test(value))return 'opaque';
        if(copies(value))return 'private_copy';
      }else if(value && typeof value==='object'){
        const array=Array.isArray(value);
        for(const [key,item] of Object.entries(value)){
          if(!array && copies(key))return 'private_copy';
          const linked=group && (array?reference:
            ['identifiers','identifier','members','enable','disable','promptIds','toggleableIdentifiers'].includes(key));
          const reason=risk(item,group || key==='quilvori_preset_ui',budget,depth+1,linked);
          if(reason)return reason;
        }
      }
    }
    function inspect(owner:Fields,path:string,except:string[]){
      for(const [key,value] of Object.entries(owner)){
        if(except.includes(key))continue;
        const copied=copies(key);
        const reason=copied?'private_copy':scriptKey(key)?'opaque':
          risk(value,key==='quilvori_preset_ui',{nodes:8192,chars:262144});
        if(!reason)continue;
        const label=copied?'[redacted]':key;
        removed.push({path:path+'.'+label,key:label,reason});
        delete owner[key];
      }
    }
    if(object(raw.extensions)){
      inspect(raw.extensions,'$.extensions',[]);
      inspect(raw,'$',['prompts','prompt_order','extensions']);
    }else inspect(raw,'$',['prompts','prompt_order']);
    raw.prompts.forEach((p,i)=>inspect(p,'$.prompts['+i+']',['identifier','name','role','content','marker','enabled',
      'system_prompt','forbid_overrides','injection_position','injection_depth','injection_order','injection_trigger']));
    raw.prompt_order.forEach((s,i)=>{
      const path='$.prompt_order['+i+']';
      inspect(s,path,['character_id','order']);
      s.order.forEach((row,j)=>inspect(row,path+'.order['+j+']',['identifier','enabled']));
    });
    return {raw,removed};
  }
  export function inspectExportPrivacy(doc:ChatPresetDocument){
    return {privateCount:doc.meta.noSendIdentifiers.length,scripts:scriptAssets(doc.rawParams),
      removed:project(doc,{excludeUnsafeExtensions:true}).removed};
  }
  export function exportNativePreset(doc:ChatPresetDocument,options:ExportOptions={}){
    return project(doc,options).raw;
  }
  const params={
    temperature:1,frequency_penalty:0,presence_penalty:0,top_p:1,top_k:0,top_a:0,min_p:0,repetition_penalty:1,
    max_context_unlocked:false,openai_max_context:4095,openai_max_tokens:300,stream_openai:true,seed:-1,n:1,
    names_behavior:0,send_if_empty:'',assistant_prefill:'',assistant_impersonation:'',use_sysprompt:false,
    squash_system_messages:false,media_inlining:true,continue_prefill:false,
  };
  const names={
    main:'Main Prompt',nsfw:'Auxiliary Prompt',jailbreak:'Post-History Instructions',enhanceDefinitions:'Enhance Definitions',
    worldInfoBefore:'World Info (before)',personaDescription:'Persona Description',charDescription:'Char Description',
    charPersonality:'Char Personality',scenario:'Scenario',worldInfoAfter:'World Info (after)',
    dialogueExamples:'Chat Examples',chatHistory:'Chat History',
  };
  function marker(identifier:typeof SYSTEM_MARKER_IDS[number]):Prompt {
    return {identifier,name:names[identifier],system_prompt:true,marker:true};
  }
  export function createDefaultChatPreset(name:string){
    // Keep the native prompt list independent of both injection sequences.
    const editable=(identifier:typeof BUILTIN_EDITABLE_IDS[number],content=''):Prompt=>({
      identifier,name:names[identifier],system_prompt:true,role:'system',marker:false,content,
    });
    const prompts=[
      editable('main',"Write {{char}}'s next reply in a fictional chat between {{char}} and {{user}}."),
      editable('nsfw'),marker('dialogueExamples'),editable('jailbreak'),marker('chatHistory'),
      marker('worldInfoAfter'),marker('worldInfoBefore'),
      editable('enhanceDefinitions','Add details consistent with the description of {{char}}.'),
      marker('charDescription'),marker('charPersonality'),marker('scenario'),marker('personaDescription'),
    ];
    const sequence=['main','worldInfoBefore','personaDescription','charDescription','charPersonality','scenario',
      'enhanceDefinitions','nsfw','worldInfoAfter','dialogueExamples','chatHistory','jailbreak'];
    const prompt_order=[100000,100001].map(character_id=>({character_id,order:sequence
      .filter(id=>character_id===100001 || id!=='personaDescription')
      .map(identifier=>({identifier,enabled:identifier!=='enhanceDefinitions'}))}));
    return importNativePreset({...params,prompts,prompt_order},{name}).preset;
  }

  export function convertLegacyPromptPreset(legacy:unknown,options:Options={}){
    const {sanitized:source,stripped}=stripSensitiveFields(legacy);
    if(!object(source) || !Array.isArray(source.blocks))invalid('blocks');
    const character_id=source.stOrderCharacterId ?? 100001;
    if(!isId(character_id))invalid('stOrderCharacterId');
    const prompts:Prompt[]=[],order:Scope['order']=[],renamed:{index:number;identifier:Id}[]=[];
    const taken=new Set<string>(SYSTEM_MARKER_IDS);
    const originalIds=new Set(source.blocks.map(b=>String(b?.stIdentifier ?? b?.id)));
    for(const [index,block] of source.blocks.entries()){
      if(!object(block))invalid('blocks');
      const native=block.stSettings ?? {};
      if(!object(native))invalid('stSettings');
      let identifier=block.stIdentifier ?? block.id;
      if(!isId(identifier) || taken.has(String(identifier))){
        let replacement='atelier_'+index;
        while(taken.has(replacement) || originalIds.has(replacement))replacement+='~';
        identifier=replacement;renamed.push({index,identifier:replacement});
      }
      taken.add(String(identifier));
      const author=block.kind==='author_note',enabled=block.enabled!==false,role=block.role || 'system';
      const row={system_prompt:role==='system',forbid_overrides:false,injection_position:author?1:0,
        injection_depth:author?4:0,...native,identifier,role,name:block.name ?? '',content:block.content ?? '',
        enabled,marker:false,atelier_kind:block.kind ?? 'custom'};
      if(!prompt(row))invalid('blocks');
      prompts.push(row);
      if(!block.stOrderOmitted || enabled)order.push({identifier:row.identifier,enabled});
    }
    for(const id of SYSTEM_MARKER_IDS){
      prompts.push(marker(id));order.push({identifier:id,enabled:true});
    }
    const name=options.name ?? (text(source.name) && source.name.trim()?source.name:'Chat');
    const {preset}=importNativePreset({...params,prompts,prompt_order:[{character_id,order}]},{...options,name});
    return {preset,changes:{addedMarkers:[...SYSTEM_MARKER_IDS],parameters:{...params},renamed,stripped}};
  }
}
