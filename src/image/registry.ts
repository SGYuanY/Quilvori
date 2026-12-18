/// <reference lib="dom" />
// Provider capability and wire validation are independent of the text model's saved profiles.
namespace TAImageProviders {
  export type Group = 'anime' | 'native' | 'compatible' | 'local';
  export type Protocol = 'novelai' | 'gemini' | 'openai' | 'sdwebui' | 'comfyui';
  export type Provider = Readonly<{
    group:Group; id:string; label:string; baseUrl:string; models:readonly string[];
    protocol:Protocol; allowEmptyKey:boolean;
  }>;
  export type Binding = 'prompt' | 'negative' | 'seed' | 'width' | 'height' | 'image' | 'count' | 'steps' | 'cfg';
  export interface Config {
    providerId:string; baseUrl?:string; model?:string; key?:string;
    customHeaders?:readonly TAModelProviders.CustomHeader[];
    vertexAuthMode?:TAModelProviders.VertexMode; vertexProxyUrl?:string; vertexProxyKey?:string;
    vertexServiceAccount?:string; vertexProjectId?:string; vertexRegion?:string;
    workflow?:string; bindings?:Partial<Record<Binding,string>>;
  }
  export interface Reference {dataUrl:string; name?:string}
  export interface Params {
    prompt:string; negativePrompt?:string; references?:readonly Reference[];
    width?:number; height?:number; steps?:number; cfg?:number; count?:number; seed?:number;
    sampler?:string; aspectRatio?:string; imageSize?:string; transparent?:boolean;
    referenceMode?:'character_reference'|'img2img'|'vibe_transfer';
    strength?:number; fidelity?:number; noise?:number;
  }

  export const groups:readonly {id:Group; label:string}[]=Object.freeze([
    {id:'anime',label:'二次元与角色主力'},
    {id:'native',label:'多模态原生生图'},
    {id:'compatible',label:'OpenAI Images 及兼容云端'},
    {id:'local',label:'本地免密钥后端'},
  ] as const);
  function provider(group:Group,id:string,label:string,baseUrl:string,models:readonly string[],protocol:Protocol='openai'):Provider {
    return Object.freeze({group,id,label,baseUrl,models:Object.freeze(models),protocol,allowEmptyKey:group==='local'});
  }
  const banana=['gemini-nano-banana-2.1','gemini-3.1-flash-image','gemini-3.1-flash-lite-image',
    'gemini-3-pro-image','gemini-2.5-flash-image'];
  export const providers:readonly Provider[]=Object.freeze([
    provider('anime','novelai','NovelAI','https://image.novelai.net/ai/generate-image',
      ['nai-diffusion-4-5-full','nai-diffusion-4-5-curated','nai-diffusion-5-full','nai-diffusion-5-curated'],'novelai'),
    provider('native','gemini','Google Gemini (Nano Banana)','https://generativelanguage.googleapis.com/v1beta',banana,'gemini'),
    provider('native','vertexai','Google Vertex AI (Nano Banana)','https://aiplatform.googleapis.com/v1',banana,'gemini'),
    provider('compatible','openai','OpenAI','https://api.openai.com/v1',['gpt-image-1','gpt-image-1.5','dall-e-3']),
    provider('compatible','ark','火山方舟 Seedream','https://ark.cn-beijing.volces.com/api/v3',
      ['doubao-seedream-4-5-251128','doubao-seedream-4-0-250828','doubao-seedream-3-0-t2i-250415']),
    provider('compatible','siliconflow','硅基流动 SiliconFlow','https://api.siliconflow.cn/v1',
      ['black-forest-labs/FLUX.1-schnell','black-forest-labs/FLUX.1-dev','Qwen/Qwen-Image','Kwai-Kolors/Kolors']),
    provider('compatible','xai','xAI','https://api.x.ai/v1',['grok-2-image']),
    provider('compatible','custom','自定义 OpenAI Images 兼容服务','',[]),
    provider('local','sdwebui','Stable Diffusion WebUI (A1111 / Forge)','http://127.0.0.1:7860',[],'sdwebui'),
    provider('local','comfyui','ComfyUI','http://127.0.0.1:8188',[],'comfyui'),
  ]);
  const byId=new Map(providers.map(p=>[p.id,p]));
  export function getProvider(id:string) {return byId.get(id);}
  // Only codes cross the client boundary. Never embed a URL, key or server message.
  export function fail(code:string):never {throw Object.assign(new Error(code),{code});}
  export function requireProvider(config:Config) {
    return getProvider(config?.providerId) ?? fail('invalid-provider');
  }

  function parseUrl(value:string,code:string) {
    if (typeof value!=='string' || value.length>8192 || !/^https?:\/\/[^/\\\s]/i.test(value) ||
      /[\u0000-\u0020\u007f\\]/.test(value) || /^https?:\/\/[^/?#]*@/i.test(value)) fail(code);
    let url:URL;
    try {url=new URL(value);} catch {fail(code);}
    if (!url.hostname || url.username || url.password || value.includes('#')) fail(code);
    return url;
  }
  function loopback(host:string) {
    return host==='localhost' || host==='[::1]' || /^127(?:\.\d+){3}$/.test(host);
  }
  export function isLoopback(value:string) {
    try {return loopback(parseUrl(value,'invalid-url').hostname);} catch {return false;}
  }
  // An endpoint is authored by the user. Only exact loopback endpoints may use HTTP.
  function endpoint(value:string) {
    const url=parseUrl(value,'invalid-url');
    if (value.includes('?') || url.protocol!=='https:' && !loopback(url.hostname)) fail('invalid-url');
    return url.href.replace(/\/+$/,'');
  }
  // The hint and the request must agree even while the endpoint is being
  // edited. Never offer credential reuse for an incomplete or invalid URL.
  export function sameCredentialScope(before:Config|undefined,after:Config) {
    if(!before || before.providerId!==after.providerId)return false;
    try{
      const provider=requireProvider(before);
      if(provider.id!=='vertexai')
        return endpoint(before.baseUrl ?? provider.baseUrl)===endpoint(after.baseUrl ?? provider.baseUrl);
      const mode=before.vertexAuthMode ?? 'express';
      return mode===(after.vertexAuthMode ?? 'express') &&
        (mode!=='proxy' || endpoint(before.vertexProxyUrl ?? '')===endpoint(after.vertexProxyUrl ?? ''));
    }catch{return false;}
  }
  // Inspect each decoded path segment independently. A plain ComfyUI input
  // named "key" is an ordinary parameter, not a credential declaration.
  export function credentialField(field:unknown) {
    return typeof field==='string' &&
      /^(?:(?:x(?:goog)?)?apikey|(?:access|auth|bearer|refresh|id|session)?token|(?:proxy)?authorization|privatekey(?:id)?|clientsecret|password)$/i
        .test(field.replace(/[\s_-]/g,''));
  }
  export function credentialText(text:string) {
    return /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----|\bBearer[ \t]+[a-z0-9_.+/=-]{8,}/i.test(text) ||
      /(?:^|[^\w])(?:(?:x[-_ ]?(?:goog[-_ ]?)?)?api[-_ ]?key|(?:(?:access|auth|bearer|refresh|id|session)[-_ ]?)?token|(?:proxy[-_ ]?)?authorization|private[-_ ]?key(?:[-_ ]?id)?|client[-_ ]?secret|pass[-_ ]?word)["']?\s*(?:[:=：]|[—–])/i.test(text);
  }
  // An output URL is untrusted server data. Check the canonical URL (including
  // packed IPv4 and IPv6), and never attach the provider's credentials to it.
  function publicHost(host:string) {
    if (host.startsWith('[')) {
      const [first=0,second=0]=host.slice(1,-1).split(':').map(n=>parseInt(n || '0',16));
      return /^[23][a-f0-9]{3}:/.test(host.slice(1)) && first!==0x2002 &&
        !(first===0x2001 && (second<0x200 || second===0xdb8)) && !(first===0x3fff && second<0x1000);
    }
    if (/^\d+(?:\.\d+){3}$/.test(host)) {
      const [a=0,b=0,c=0]=host.split('.').map(Number);
      return !(a===0 || a===10 || a===127 || a>=224 || a===100 && b>=64 && b<=127 ||
        a===169 && b===254 || a===172 && b>=16 && b<=31 ||
        a===192 && (b===168 || b===0 && (c===0 || c===2) || b===88 && c===99) ||
        a===198 && (b===18 || b===19 || b===51 && c===100) || a===203 && b===0 && c===113);
    }
    return host.length<=253 && host.includes('.') && host.split('.').every(part=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part)) &&
      !/(?:^|\.)(?:localhost|local|localdomain|internal|lan|home|home\.arpa|nip\.io|sslip\.io|localtest\.me|lvh\.me)$/.test(host);
  }
  export function remoteUrl(value:string) {
    const url=parseUrl(value,'unsafe-url');
    if (url.protocol!=='https:' || url.port || !publicHost(url.hostname.replace(/\.$/,''))) fail('unsafe-url');
    return url.href;
  }
  export function validateHeaders(input:unknown) {
    // Keep the text and image transports' protections against auth, forwarding,
    // browser and framing overrides aligned, even for underscore spellings.
    const headers=TAModelProviders.validateHeaders(input);
    const names=new Set<string>();
    for (const {name} of headers) {
      const id=name.toLowerCase().replaceAll('_','-');
      if (names.has(id) || /^(?:x-?(?:goog-?)?)?api-?key$/.test(id) ||
          /^(?:proxy-|sec-|x-forwarded-|content-|x-original-|x-rewrite-)/.test(id)) fail('invalid-header');
      names.add(id);
    }
    return headers;
  }
  export function modelId(config:Config) {
    const provider=requireProvider(config), model=config.model ?? provider.models[0] ?? '';
    if (typeof model!=='string' || model.length>512 || /[\u0000-\u001f\u007f]/.test(model) ||
      !model.trim() && provider.group!=='local') fail('no-model');
    return model.trim();
  }
  // Both studio panels and the sender use this plan. A selected image must
  // never silently become a text-only request or reach a model without edits.
  export function referencePlan(config:Config) {
    const unsupported=(code='unsupported-reference')=>({supported:false,mode:'',code});
    try {
      const {id,protocol}=requireProvider(config),model=modelId(config);
      if (/^dall-e-3$/i.test(model) || id==='xai' && /^(?:xai\/)?grok-2-image/i.test(model) ||
          id==='ark' && /-t2i/i.test(model)) return unsupported();
      if (protocol==='comfyui') {
        const path=config.bindings?.image;
        if (typeof path!=='string' || !path.trim()) return unsupported();
        TAImageAdapters.workflow(config);
      }
      const mode=protocol==='novelai'?'character_reference':protocol==='gemini'?'inlineData':
        protocol==='sdwebui'?'img2img':protocol==='comfyui'?'bindings.image':
          id==='ark' || id==='siliconflow'?'image':'edits';
      return {supported:true,mode,code:''};
    } catch (error) {
      const code=(error as {code?:string})?.code;
      return unsupported(code && ['no-model','invalid-workflow','unsafe-input'].includes(code)?code:'invalid-provider');
    }
  }
  export function requireReference(config:Config) {
    const route=referencePlan(config);
    if (!route.supported) fail(route.code);
  }
  export function nativeConfig(config:Config):TAModelProviders.Config {
    const provider=requireProvider(config), mode=config.vertexAuthMode ?? 'express';
    return {...TAModelProviders.defaults,protocol:'gemini',temperature:0,providerId:provider.id,
      baseUrl:provider.id==='vertexai' ? provider.baseUrl : endpoint(config.baseUrl ?? provider.baseUrl),
      key:config.key ?? '',model:config.model==='' ? '' : modelId(config),
      vertexAuthMode:mode,vertexRegion:config.vertexRegion ?? 'global',
      vertexProjectId:config.vertexProjectId ?? '',vertexServiceAccount:config.vertexServiceAccount ?? '',
      vertexProxyKey:config.vertexProxyKey ?? '',customHeaders:validateHeaders(config.customHeaders ?? []),
      vertexProxyUrl:provider.id==='vertexai' && mode==='proxy' ? endpoint(config.vertexProxyUrl ?? '') : ''};
  }
  export function providerRoot(config:Config) {
    const provider=requireProvider(config);
    if (provider.protocol==='gemini') return TAModelProviders.providerRoot(nativeConfig(config));
    // Normalize only the path. A single-label gateway hostname can itself be
    // "prompt" or "images" and must never be stripped from an authenticated URL.
    const url=new URL(endpoint(config.baseUrl ?? provider.baseUrl));
    const path=url.pathname.replace(/\/+$/,'');
    if (provider.protocol==='novelai') return url.origin+path.replace(/\/ai(?:\/generate-image)?$/i,'');
    if (provider.protocol==='sdwebui') return url.origin+path.replace(/\/sdapi\/v1(?:\/(?:txt2img|img2img|sd-models|samplers))?$/i,'');
    if (provider.protocol==='comfyui') return url.origin+path.replace(/\/prompt$/i,'');
    return url.origin+path.replace(/\/images(?:\/(?:edits|generations))?$/i,'');
  }
  export function keyOptional(config:Config) {
    const provider=getProvider(config?.providerId);
    return !!provider?.allowEmptyKey && isLoopback(config.baseUrl ?? provider.baseUrl);
  }
  export function validateConfig(config:Config,needsGeneration=true) {
    const provider=requireProvider(config);
    if (needsGeneration) modelId(config);
    providerRoot(config);
    validateHeaders(config.customHeaders ?? []);
    const vertex=provider.id==='vertexai', mode=config.vertexAuthMode;
    const key=(vertex && mode==='proxy' ? config.vertexProxyKey : config.key) ?? '';
    if (!(vertex && mode==='full') && (typeof key!=='string' || key.length>8000 ||
      /[^\x21-\x7e]/.test(key) || !key && !keyOptional(config))) fail('invalid-key');
    if (needsGeneration && provider.protocol==='comfyui') TAImageAdapters.workflow(config);
  }

  export const ratios=Object.freeze(['1:1','2:3','3:2','3:4','4:3','4:5','5:4','9:16','16:9','21:9']);
  function nearest(width:number,height:number) {
    function delta(ratio:string) {
      const [a=1,b=1]=ratio.split(':').map(Number);
      return Math.abs(Math.log(width/height*b/a));
    }
    return ratios.reduce((best,next)=>delta(next)<delta(best) ? next : best);
  }
  function bounded(value:number,min:number,max:number,integer=true) {
    if (!Number.isFinite(value) || value<min || value>max || integer && !Number.isSafeInteger(value)) fail('invalid-params');
    return value;
  }
  export function validateParams(params:Params):Required<Params> {
    const {prompt,negativePrompt='',width=768,height=1152,steps=28,cfg=5,count=1,seed=-1,sampler='',
      references=[],referenceMode='character_reference',strength=0.6,fidelity=1,noise=0,
      aspectRatio='custom',imageSize='1K',transparent=false}=params;
    if (typeof prompt!=='string' || !prompt.trim() || prompt.length>65536 ||
      typeof negativePrompt!=='string' || negativePrompt.length>65536 || typeof transparent!=='boolean' ||
      typeof sampler!=='string' || sampler.length>256 || /[\u0000-\u001f\u007f]/.test(sampler) ||
      !['1K','2K','4K'].includes(imageSize) || aspectRatio!=='custom' && !ratios.includes(aspectRatio)) fail('invalid-params');
    if (!Array.isArray(references) || references.length>4 ||
      !['character_reference','vibe_transfer','img2img'].includes(referenceMode)) fail('invalid-reference');
    // Reject mixed reference mechanisms even when an imported profile supplies
    // additional raw API switches outside the studio's single-select field.
    const raw=params as Params & {character_reference?:unknown; vibe_transfer?:unknown};
    if (raw.character_reference && referenceMode!=='character_reference' ||
        raw.vibe_transfer && referenceMode!=='vibe_transfer') fail('invalid-reference');
    let total=0;
    for (const ref of references) {
      if (typeof ref?.dataUrl!=='string' || !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]/i.test(ref.dataUrl))
        fail('invalid-reference');
      const encoded=ref.dataUrl.slice(ref.dataUrl.indexOf(',')+1);
      const bytes=Math.floor(encoded.length*3/4)-(encoded.endsWith('==') ? 2 : encoded.endsWith('=') ? 1 : 0);
      if (bytes>16*1024*1024 || (total+=bytes)>32*1024*1024) fail('too-large');
    }
    return {prompt:prompt.trim(),negativePrompt:negativePrompt.trim(),references,sampler:sampler.trim(),transparent,
      width:bounded(width,64,4096),height:bounded(height,64,4096),steps:bounded(steps,1,150),
      cfg:bounded(cfg,0,30,false),count:bounded(count,1,4),
      seed:seed===-1 ? crypto.getRandomValues(new Uint32Array(1))[0]! : bounded(seed,0,0xffffffff),
      aspectRatio:aspectRatio==='custom' ? nearest(width,height) : aspectRatio,imageSize,referenceMode,
      strength:bounded(strength,0,1,false),fidelity:bounded(fidelity,0,1,false),noise:bounded(noise,0,1,false)};
  }
}
