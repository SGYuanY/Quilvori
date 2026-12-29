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
  // Normalize only for classification. All retained keys keep their spelling.
  function privateField(key:string){
    if(unsafe.has(key))return 'unsafe_key';
    if(pem.test(key))return 'private_key';
    const k=key.replace(/([a-z0-9])([A-Z])/g,'$1_$2').toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_|_$/g,'');
    if(/(?:^|_)tokens$/.test(k) || /^(?:token_padding|token_budget|tokenizer|token_count|(?:bos|eos|pad|stop)_token)$/.test(k))return;
    if(/(?:^|_)(?:reverse_proxy|proxy|proxy_url|custom_url|api_url|base_url|api_base|endpoint)$/.test(k))return 'proxy';
    if(/(?:^|_)headers?$/.test(k))return 'headers';
    if(/(?:^|_)model(?:_?id)?$/.test(k) || k==='chat_completion_source')return 'model';
    if(/^custom_(?:include|exclude)_body$/.test(k))return 'request_body';
    if(/(?:^|_)(?:api_?key|secret|password|passwd|private_?key|access_key|secret_key|authorization|bearer|cookies?|service_?account|credentials?|token)$/.test(k) ||
       /(?:^|_)(?:api_?key|access_key|private_?key|service_?account|access_token|refresh_token)_(?:json|file|path|id|key|pem)$/.test(k))
      return 'credential';
  }
  // A rejected subtree is never visited for diagnostics. The report contains
  // field addresses only, even when a header value is itself a nested object.
  function scan(input:unknown,report?:Removal[]):unknown {
    const stack=new Set<object>();
    function visit(value:unknown,path:string,depth:number):unknown {
      if(depth>256)invalid('depth');
      if(value===null || typeof value==='boolean' || Number.isFinite(value))return value;
      if(text(value)){
        if(!pem.test(value))return value;
        if(!report)invalid('private_key');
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
          if(report)list.push(item);
        }
        result=list;
      }else{
        const out:Fields={};
        for(const [key,child] of Object.entries(value)){
          const reason=privateField(key) ?? (text(child) && pem.test(child)?'private_key':undefined);
          const field=report && pem.test(key)?'[redacted]':key;
          const address=report?path+'.'+field:'';
          if(reason){
            if(!report)invalid('private');
            report.push({path:address,key:field,reason});
            if(key==='content' && reason==='private_key')out[key]='';
            continue;
          }
          const item=visit(child,address,depth+1);
          if(report)out[key]=item;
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
        'derivedFrom','activeScopeId','createdAt','updatedAt']) || !strings(m.tags) || !text(m.group) || !text(m.notes) ||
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
    if(!object(sanitized))invalid('document');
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
  export function exportNativePreset(doc:ChatPresetDocument){
    const [problem]=diagnose(doc);
    if(problem)invalid(problem);
    return structuredClone({...doc.rawParams,prompts:doc.prompts,prompt_order:doc.prompt_order});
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
