/// <reference lib="dom" />
// Pure request plans and response decoders. The client owns transport, cancellation
// and the final TAPortraitImage.readable pixel check for every returned image.
namespace TAImageAdapters {
  type Config=TAImageProviders.Config;
  type Params=TAImageProviders.Params;
  type Options=Required<Params>;
  type Dict=Record<string,unknown>;
  type Part={name:string;value:string|Uint8Array;filename?:string;type?:string};
  export interface Request {
    url:string; method:'GET'|'POST'; headers:Record<string,string>; body?:string; multipart?:Part[];
  }
  export type Result=({dataUrl:string}|{url:string}) & {seed?:number};
  const providers=TAImageProviders;
  const fail:(code:string)=>never=providers.fail;
  const numbers=JSON as typeof JSON & {rawJSON?(source:string):object;isRawJSON?(value:unknown):boolean};
  const isObject=(v:unknown):v is Dict=>!!v && typeof v==='object' && !Array.isArray(v) && !numbers.isRawJSON?.(v);
  const obj=(v:unknown):Dict=>isObject(v) ? v : {};
  const array=(v:unknown):unknown[]=>Array.isArray(v) ? v : [];
  const str=(v:unknown)=>typeof v==='string' ? v : '';

  function base64(bytes:Uint8Array) {
    const native=bytes as Uint8Array & {toBase64?():string};
    if (native.toBase64) return native.toBase64();
    let binary='';
    for (let i=0;i<bytes.length;i+=32768) binary+=String.fromCharCode(...bytes.subarray(i,i+32768));
    return btoa(binary);
  }
  export function dataUrl(bytes:Uint8Array) {
    if (bytes.byteLength>TAImageZip.maxFileBytes) fail('too-large');
    const mime=TAImageZip.imageType(bytes);
    if (!mime) fail('invalid-image');
    return 'data:'+mime+';base64,'+base64(bytes);
  }
  function unpack(value:string,declared='',code='invalid-image') {
    const header=value.match(/^data:(image\/(?:png|jpeg|webp));base64,/i);
    if (header && declared && declared.toLowerCase()!==header[1]!.toLowerCase()) fail(code);
    const data=value.slice(header?.[0].length ?? 0);
    if (data.length>Math.ceil(TAImageZip.maxFileBytes/3)*4) fail('too-large');
    if (!data || /[^A-Za-z0-9+/=]/.test(data)) fail(code);
    let bytes:Uint8Array;
    try {
      const arrays=Uint8Array as Uint8ArrayConstructor & {fromBase64?(data:string):Uint8Array};
      if (arrays.fromBase64) bytes=arrays.fromBase64(data);
      else {
        const binary=atob(data);
        bytes=new Uint8Array(binary.length);
        for (let i=0;i<binary.length;i++) bytes[i]=binary.charCodeAt(i);
      }
    } catch {fail(code);}
    if (bytes.length>TAImageZip.maxFileBytes) fail('too-large');
    const mimeType=TAImageZip.imageType(bytes);
    if (!mimeType || (declared || header?.[1] || mimeType).toLowerCase()!==mimeType) fail(code);
    return {bytes,mimeType,data};
  }
  const extension=(mime:string)=>mime==='image/jpeg' ? 'jpg' : mime.slice(6);
  function reference(ref:TAImageProviders.Reference) {
    if (!/^data:image\/(png|jpeg|webp);base64,/i.test(ref?.dataUrl)) fail('invalid-reference');
    return unpack(ref.dataUrl,'','invalid-reference');
  }
  type Image=ReturnType<typeof reference>;

  function auth(config:Config,accessToken='') {
    const headers:Record<string,string>={};
    for (const {name,value} of providers.validateHeaders(config.customHeaders ?? [])) headers[name]=value;
    const vertex=config.providerId==='vertexai', proxy=vertex && config.vertexAuthMode==='proxy';
    const full=vertex && config.vertexAuthMode==='full';
    const key=full ? accessToken : proxy ? config.vertexProxyKey : config.key;
    if (full && (typeof accessToken!=='string' || !/^[\x21-\x7e]{1,8185}$/.test(accessToken))) fail('auth-failed');
    if (key) {
      if (config.providerId==='gemini' || vertex && !proxy && !full) headers['x-goog-api-key']=key;
      else headers.Authorization='Bearer '+key;
    }
    return headers;
  }
  function json(url:string,headers:Record<string,string>,body:Dict):Request {
    return {url,method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(body)};
  }
  function get(config:Config,path:string):Request {
    if (config.providerId!=='comfyui') fail('invalid-provider');
    providers.validateConfig(config,false);
    return {url:providers.providerRoot(config)+path,method:'GET',headers:auth(config)};
  }
  function novel(root:string,headers:Record<string,string>,model:string,p:Options,images:Image[]):Request {
    const input=p.prompt+(p.transparent ? ', transparent background' : '');
    const parameters:Dict={width:p.width,height:p.height,steps:p.steps,scale:p.cfg,sampler:p.sampler || 'k_euler_ancestral',
      n_samples:p.count,seed:p.seed,negative_prompt:p.negativePrompt,params_version:3};
    if (/^nai-diffusion-[45]/.test(model)) {
      parameters.v4_prompt={caption:{base_caption:input,char_captions:[]},use_coords:false,use_order:true};
      parameters.v4_negative_prompt={caption:{base_caption:p.negativePrompt,char_captions:[]},legacy_uc:false};
    }
    let action='generate';
    if (images.length) {
      const encoded=images.map(image=>image.data);
      if (p.referenceMode==='img2img') {
        if (images.length!==1) fail('invalid-reference');
        action='img2img';
        Object.assign(parameters,{image:encoded[0],strength:p.strength,noise:p.noise,extra_noise_seed:p.seed});
      } else if (p.referenceMode==='character_reference') {
        // Native Precise Reference uses parallel director arrays. Its secondary
        // strength runs in the opposite direction to the UI fidelity slider.
        Object.assign(parameters,{
          character_reference:{strength:p.strength,fidelity:p.fidelity},
          director_reference_images:encoded,
          director_reference_descriptions:images.map(()=>({caption:{base_caption:'character',char_captions:[]},legacy_uc:false})),
          director_reference_information_extracted:images.map(()=>1),
          director_reference_strength_values:images.map(()=>p.strength),
          director_reference_secondary_strength_values:images.map(()=>1-p.fidelity),
        });
      } else {
        Object.assign(parameters,{reference_image_multiple:encoded,
          reference_information_extracted_multiple:images.map(()=>p.fidelity),
          reference_strength_multiple:images.map(()=>p.strength)});
      }
    }
    return json(root+'/ai/generate-image',{...headers,Accept:'application/zip'},{input,model,action,parameters});
  }
  const promptText=(p:Options)=>p.prompt+(p.negativePrompt ? '\nAvoid: '+p.negativePrompt : '');
  function native(config:Config,headers:Record<string,string>,p:Options,images:Image[]):Request {
    const nativeConfig=providers.nativeConfig(config);
    const id=TAModelProviders.geminiModelId(nativeConfig.model);
    if (!id || id==='.' || id==='..') fail('no-model');
    const url=TAModelProviders.providerRoot(nativeConfig)+'/models/'+encodeURIComponent(id)+':generateContent';
    const text=promptText(p)+(p.transparent ? '\nUse a transparent background.' : '');
    const parts=[...images.map(({mimeType,data})=>({inlineData:{mimeType,data}})),{text}];
    return json(url,headers,{contents:[{role:'user',parts}],generationConfig:{
      responseModalities:['IMAGE','TEXT'],imageConfig:{aspectRatio:p.aspectRatio,imageSize:p.imageSize},
    }});
  }
  function compatible(config:Config,root:string,headers:Record<string,string>,model:string,p:Options,images:Image[]):Request {
    const generations=root+'/images/generations', edits=root+'/images/edits';
    const prompt=promptText(p), dimensions=p.width+'x'+p.height;
    const refs=p.references.map(ref=>ref.dataUrl);
    // These two compatible services return the same image records but take
    // image conditioning directly on their JSON generation endpoint.
    if (config.providerId==='siliconflow') {
      if (images.length>1) fail('invalid-reference');
      return json(generations,headers,{model,prompt:p.prompt,negative_prompt:p.negativePrompt,image_size:dimensions,
        batch_size:p.count,seed:p.seed,num_inference_steps:p.steps,guidance_scale:p.cfg,image:refs[0]});
    }
    if (config.providerId==='ark') {
      return json(generations,headers,{model,prompt,size:dimensions,seed:p.seed,response_format:'b64_json',
        image:refs.length>1 ? refs : refs[0]});
    }
    const dalle=model==='dall-e-3', gpt=/^gpt-image-/.test(model);
    const fields:Record<string,string>={model,prompt};
    if (config.providerId!=='xai') {
      const longEdge=dalle ? '1792' : '1536';
      fields.size=config.providerId==='openai' && (dalle || gpt) ?
        p.width===p.height ? '1024x1024' : p.width>p.height ? longEdge+'x1024' : '1024x'+longEdge : dimensions;
    }
    if (!gpt) fields.response_format='b64_json';
    const n=dalle ? 1 : p.count;
    if (!images.length) return json(generations,headers,{...fields,n});
    const multipart:Part[]=Object.entries({...fields,n:String(n)}).map(([name,value])=>({name,value}));
    images.forEach(({bytes,mimeType},i)=>multipart.push({name:images.length===1 ? 'image' : 'image[]',
      value:bytes,type:mimeType,filename:'reference-'+(i+1)+'.'+extension(mimeType)}));
    return {url:edits,method:'POST',headers,multipart};
  }
  function webUI(root:string,headers:Record<string,string>,model:string,p:Options,images:Image[]):Request {
    const body:Dict={prompt:p.prompt,negative_prompt:p.negativePrompt,seed:p.seed,width:p.width,height:p.height,
      batch_size:p.count,steps:p.steps,cfg_scale:p.cfg};
    if (p.sampler) body.sampler_name=p.sampler;
    if (model) Object.assign(body,{override_settings:{sd_model_checkpoint:model},override_settings_restore_afterwards:true});
    if (images.length) Object.assign(body,{init_images:images.map(image=>image.data),denoising_strength:p.strength});
    return json(root+'/sdapi/v1/'+(images.length ? 'img2img' : 'txt2img'),headers,body);
  }
  export function build(config:Config,params:Params,accessToken='',uploadedImage=''):Request {
    providers.validateConfig(config,false);
    const provider=providers.requireProvider(config), root=providers.providerRoot(config), model=providers.modelId(config);
    const p=providers.validateParams(params), headers=auth(config,accessToken);
    if (p.references.length) providers.requireReference(config);
    if (provider.protocol==='comfyui') return json(root+'/prompt',headers,{prompt:workflow(config,p,uploadedImage)});
    const images=p.references.map(reference);
    switch (provider.protocol) {
      case 'novelai':return novel(root,headers,model,p,images);
      case 'gemini':return native(config,headers,p,images);
      case 'sdwebui':return webUI(root,headers,model,p,images);
      case 'openai':return compatible(config,root,headers,model,p,images);
    }
  }

  // Connection probes are read-only. They never spend generation credits.
  type Catalog='models'|'samplers';
  export function test(config:Config,kind:Catalog='models',accessToken=''):Request {
    providers.validateConfig(config,false);
    const provider=providers.requireProvider(config), root=providers.providerRoot(config);
    let url=root+'/models';
    if (provider.protocol==='gemini') url=TAModelProviders.requestUrl(providers.nativeConfig(config),'gemini','models');
    if (provider.protocol==='novelai') url=(root==='https://image.novelai.net' ? 'https://api.novelai.net' : root)+'/user/subscription';
    if (provider.protocol==='sdwebui') url=root+'/sdapi/v1/'+(kind==='samplers' ? 'samplers' : 'sd-models');
    if (provider.protocol==='comfyui') url=root+'/system_stats';
    return {url,method:'GET',headers:auth(config,accessToken)};
  }
  export function catalog(bytes:Uint8Array,kind:Catalog='models') {
    const payload=parse(bytes), data=obj(payload);
    const rows=Array.isArray(payload) ? payload : Array.isArray(data.data) ? data.data : data.models;
    if (!Array.isArray(rows)) fail('protocol-error');
    const names=new Set<string>();
    for (const row of rows) {
      const item=obj(row);
      const name=str(row) || str(kind==='samplers' ? item.name : item.title ?? item.model_name ?? item.id ?? item.name);
      if (name.length<=512 && name.trim() && !/[\u0000-\u001f\u007f]/.test(name)) names.add(name);
      if (names.size>=4096) break;
    }
    if (rows.length && !names.size) fail('protocol-error');
    return [...names];
  }
  // Subscription and system-stats endpoints do not return model catalogs.
  export function checkService(bytes:Uint8Array,providerId:'novelai'|'comfyui') {
    const data=obj(parse(bytes));
    const valid=providerId==='novelai' ? typeof data.active==='boolean' ||
      typeof data.tier==='number' && Number.isSafeInteger(data.tier) && data.tier>=0 :
      Array.isArray(data.devices) || !!str(obj(data.system).os);
    if (!valid) fail('protocol-error');
  }

  function jsonValue(bytes:Uint8Array) {
    if (bytes.byteLength>TAImageZip.maxBytes) fail('too-large');
    try {return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)) as unknown;}
    catch {return null;}
  }
  const authCodes=new Set(['401','403','UNAUTHENTICATED','PERMISSION_DENIED','UNAUTHORIZED','FORBIDDEN','INVALID_API_KEY']);
  function responseCodes(data:Dict) {
    const error=obj(data.error);
    return [data.code,data.status,data.statusCode,error.code,error.status].map(value=>
      typeof value==='number' ? String(value) : str(value).slice(0,64).trim().toUpperCase());
  }
  function diagnostic(data:Dict,status:number,codes=responseCodes(data)):never {
    const error=obj(data.error);
    if (status===401 || status===403) fail('auth-failed');
    if (status===429) fail('quota');
    if (codes.some(code=>authCodes.has(code))) fail('auth-failed');
    const info=[error.code,error.status,error.message,data.error,data.message,data.status].map(v=>str(v).slice(0,512)).join(' ');
    if (codes.includes('429') || codes.includes('RESOURCE_EXHAUSTED') || /resource_exhausted|quota|rate.limit|too many requests/i.test(info))
      fail('quota');
    if (/safety|blocked|content_filter|content.policy|moderation|prohibited_content/i.test(info)) fail('safety-blocked');
    if (/unauthenticated|permission_denied|invalid.api.key/i.test(info)) fail('auth-failed');
    if (status===408 || status===504) fail('timeout');
    fail('request-failed');
  }
  export function checkStatus(status:number,bytes:Uint8Array) {
    if (status>=300 && status<400) fail('redirect');
    if (!Number.isInteger(status) || status<200 || status>=300) diagnostic(obj(jsonValue(bytes)),status);
  }
  function parse(bytes:Uint8Array) {
    const payload=jsonValue(bytes), data=obj(payload);
    if (!isObject(payload) && !Array.isArray(payload)) fail('protocol-error');
    const codes=responseCodes(data);
    if (data.error || data.success===false ||
        codes.some(code=>authCodes.has(code) || /^(?:[45]\d\d|ERROR|FAILED|RESOURCE_EXHAUSTED)$/.test(code)))
      diagnostic(data,200,codes);
    return payload;
  }
  function blockedRating(data:Dict) {
    return [data.safetyRatings,data.safety_ratings].some(ratings=>array(ratings).some(r=>obj(r).blocked===true));
  }
  function nativeImages(data:Dict):Result[] {
    const results:Result[]=[];
    for (const feedback of [obj(data.promptFeedback),obj(data.prompt_feedback)]) {
      if (blockedRating(feedback) || [feedback.blockReason,feedback.block_reason].some(
        block=>block && block!=='BLOCK_REASON_UNSPECIFIED')) fail('safety-blocked');
    }
    const blocked=['SAFETY','PROHIBITED_CONTENT','BLOCKLIST','RECITATION','SPII',
      'IMAGE_SAFETY','IMAGE_PROHIBITED_CONTENT','IMAGE_RECITATION'];
    for (const item of array(data.candidates)) {
      const candidate=obj(item);
      if (blocked.includes(str(candidate.finishReason ?? candidate.finish_reason)) || blockedRating(candidate)) fail('safety-blocked');
      for (const value of array(obj(candidate.content).parts)) {
        const part=obj(value), inline=obj(part.inlineData ?? part.inline_data);
        if (!inline.data || part.thought===true) continue;
        if (results.length>=4) fail('too-large');
        const {bytes}=unpack(str(inline.data),str(inline.mimeType ?? inline.mime_type));
        results.push({dataUrl:dataUrl(bytes)});
      }
    }
    return results;
  }
  export function validSeed(value:unknown):value is number {
    return typeof value==='number' && Number.isSafeInteger(value) && value>=0 && value<=0xffffffff;
  }
  // A1111 usually serializes info as JSON. An incomplete list or an offset
  // (e.g. a grid image) must not shift another image's seed into this slot.
  function webUISeeds(value:unknown,count:number):number[] {
    if (typeof value==='string') {
      try {value=JSON.parse(value);} catch {return [];}
    }
    const {all_seeds,seed,index_of_first_image:offset=0}=obj(value);
    if (typeof offset!=='number' || !Number.isSafeInteger(offset) || offset<0 || offset>=count) return [];
    const seeds=Array.isArray(all_seeds) && all_seeds.length===count-offset && all_seeds.every(validSeed) ?
      all_seeds : validSeed(seed) ? [seed] : [];
    return new Array<number>(offset).concat(seeds);
  }
  export async function decode(config:Config,bytes:Uint8Array,status=200):Promise<Result[]> {
    checkStatus(status,bytes);
    const provider=providers.requireProvider(config);
    let results:Result[]=[];
    if (provider.protocol==='novelai') {
      if (bytes[0]===123) parse(bytes);
      const files=await TAImageZip.extract(bytes);
      if (files.length>4) fail('too-large');
      results=files.map(file=>({dataUrl:dataUrl(file)}));
    } else {
      const data=obj(parse(bytes));
      if (provider.protocol==='gemini') results=nativeImages(data);
      else {
        const rows=array(data.data ?? data.images);
        if (rows.length>4) fail('too-large');
        const seeds=provider.protocol==='sdwebui' ? webUISeeds(data.info,rows.length) : [];
        for (const [index,row] of rows.entries()) {
          const image=obj(row), encoded=str(row) || str(image.b64_json);
          const seed=seeds[index] ?? image.seed ?? (rows.length===1 ? data.seed : undefined);
          const source=validSeed(seed) ? {seed} : {};
          if (encoded) results.push({dataUrl:dataUrl(unpack(encoded).bytes),...source});
          else if (provider.protocol==='openai' && image.url) results.push({url:providers.remoteUrl(str(image.url)),...source});
          else fail('invalid-image');
        }
      }
    }
    if (!results.length) fail('invalid-image');
    return results;
  }

  // Only existing scalar inputs are writable. Never evaluate expressions or
  // construct nested properties from an imported mapping.
  const protectedKeys=new Set(['__proto__','constructor','prototype']);
  const bindings:readonly TAImageProviders.Binding[]=['prompt','negative','seed','width','height','image','count','steps','cfg'];
  type Inspect=(text:string,structural:boolean)=>void;
  // ComfyUI accepts uint64 seeds. Preserve the source token, including
  // decimal precision, exponents and -0, whenever JSON.stringify would change it.
  function workflowNumber(_key:string,value:unknown,context?:{source?:string}) {
    if (typeof value!=='number') return value;
    if (!Number.isFinite(value)) fail('invalid-workflow');
    const source=context?.source;
    if (source && source!==String(value) || Number.isInteger(value) && !Number.isSafeInteger(value)) {
      if (!source || !numbers.rawJSON || !numbers.isRawJSON) fail('invalid-workflow');
      return numbers.rawJSON(source);
    }
    return value;
  }
  function checkTree(root:unknown,inspect?:Inspect) {
    // Some plugin inputs are themselves serialized workflows. Count decoded
    // JSON bytes across the entire graph, not independently for every branch.
    let remaining=2*1024*1024;
    function visit(value:unknown,depth:number,nested:number,structural=false) {
      if(depth>32 || typeof value==='number' && !Number.isFinite(value))fail('invalid-workflow');
      if(typeof value==='string'){
        if(providers.credentialText(value))fail('unsafe-input');
        const text=value.trim();
        if(/^(?:\{|\[|")/.test(text) && /[}\]"]$/.test(text)){
          remaining-=new TextEncoder().encode(text).length;
          if(remaining<0 || nested>=4)fail('invalid-workflow');
          let decoded:unknown;
          try{decoded=JSON.parse(text);}catch{/* A literal brace in a prompt need not be JSON. */}
          if(decoded!==undefined){visit(decoded,depth+1,nested+1);return;}
        }
        inspect?.(value,structural);
      }else if(Array.isArray(value)){
        if(value.length===2 && providers.credentialField(value[0]))fail('unsafe-input');
        const link=value.length===2 && typeof value[0]==='string' && Number.isSafeInteger(value[1]);
        for(const [index,item] of value.entries())visit(item,depth+1,nested,link && index===0);
      }else if(isObject(value)){
        for(const [key,field] of Object.entries(value)){
          if(protectedKeys.has(key))fail('invalid-workflow');
          if(providers.credentialField(key) || providers.credentialText(key) ||
             /^(?:key|name)$/i.test(key) && providers.credentialField(field) && Object.hasOwn(value,'value'))
            fail('unsafe-input');
          inspect?.(key,true);
          visit(field,depth+1,nested,key==='key' && typeof field==='string' && field.length===1);
        }
      }
    }
    visit(root,0,0);
  }
  export function checkWorkflow(source:string|undefined,inspect?:Inspect) {
    if (typeof source!=='string' || !source || source.length>1024*1024) fail('invalid-workflow');
    let graph:unknown;
    try {graph=JSON.parse(source,workflowNumber);} catch {fail('invalid-workflow');}
    if (!isObject(graph) || !Object.keys(graph).length || Object.keys(graph).length>1024) fail('invalid-workflow');
    checkTree(graph,inspect);
    for (const [id,value] of Object.entries(graph)) {
      const node=obj(value);
      if (!/^[\w:-]{1,128}$/.test(id) || !str(node.class_type).trim() || !isObject(node.inputs)) fail('invalid-workflow');
    }
    return graph;
  }
  export function workflow(config:Config,p?:Options,uploadedImage='') {
    const graph=checkWorkflow(config.workflow), map=config.bindings;
    if (!isObject(map) || !Object.hasOwn(map,'prompt') || !str(map.prompt).trim() ||
        Object.keys(map).some(k=>!bindings.includes(k as TAImageProviders.Binding)))
      fail('invalid-workflow');
    if (p && (p.references.length>1 || !!p.references.length!==!!uploadedImage)) fail('invalid-reference');
    if (uploadedImage && (!str(map.image).trim() || !validPath(uploadedImage))) fail('invalid-reference');
    const values=p && {prompt:p.prompt,negative:p.negativePrompt,seed:p.seed,width:p.width,height:p.height,
      image:uploadedImage,count:p.count,steps:p.steps,cfg:p.cfg};
    const seen=new Set<string>();
    for (const key of bindings) {
      if (!Object.hasOwn(map,key)) continue;
      const path=map[key];
      if (path===undefined || path==='') continue;
      if (typeof path!=='string' || path.length>512) fail('invalid-workflow');
      const segments=path.split('.');
      const id=segments.shift()!;
      if (segments.length===1) segments.unshift('inputs');
      if (segments[0]!=='inputs' || segments.length<2 || segments.length>16 ||
          !Object.hasOwn(graph,id) || segments.some(s=>!s || protectedKeys.has(s))) fail('invalid-workflow');
      const canonical=[id,...segments].join('.');
      if (seen.has(canonical)) fail('invalid-workflow');
      seen.add(canonical);
      let parent:unknown=graph[id];
      const field=segments.pop()!;
      for (const part of segments) {
        if (!isObject(parent) || !Object.hasOwn(parent,part)) fail('invalid-workflow');
        parent=parent[part];
      }
      if (!isObject(parent) || !Object.hasOwn(parent,field)) fail('invalid-workflow');
      const original=parent[field],text=key==='prompt' || key==='negative' || key==='image';
      if (text ? typeof original!=='string' : typeof original!=='number' && !numbers.isRawJSON?.(original))
        fail('invalid-workflow');
      if (values && (key!=='image' || uploadedImage)) parent[field]=values[key];
    }
    if(values)checkTree(graph);
    return graph;
  }
  function validName(name:string) {
    return !!name && name.length<=255 && name!=='.' && name!=='..' &&
      !/[\/\\:\u0000-\u001f\u007f]|%(?:2e|2f|5c)|[ .]$/i.test(name);
  }
  function validPath(path:string) {
    return path.length<=2048 && path.split('/').every(validName);
  }
  export function upload(config:Config,ref:TAImageProviders.Reference):Request {
    if (config.providerId!=='comfyui') fail('invalid-provider');
    providers.validateConfig(config);
    providers.requireReference(config);
    const {bytes,mimeType}=reference(ref);
    const nonce=Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
    const filename='quilvori-'+nonce+'.'+extension(mimeType);
    return {url:providers.providerRoot(config)+'/upload/image',method:'POST',headers:auth(config),multipart:[
      {name:'image',value:bytes,filename,type:mimeType},{name:'type',value:'input'},{name:'overwrite',value:'false'},
    ]};
  }
  export function uploaded(bytes:Uint8Array) {
    const data=obj(parse(bytes));
    const name=str(data.name), folder=str(data.subfolder);
    if (!validName(name) || data.subfolder!==undefined && typeof data.subfolder!=='string' ||
        folder && !validPath(folder) || data.type && data.type!=='input') fail('invalid-reference');
    return folder ? folder+'/'+name : name;
  }
  function checkedId(id:string) {
    if (typeof id!=='string' || !/^[a-z0-9_-]{1,128}$/i.test(id) || protectedKeys.has(id)) fail('protocol-error');
    return id;
  }
  export function promptId(bytes:Uint8Array) {
    const data=obj(parse(bytes));
    if (Object.keys(obj(data.node_errors)).length) fail('invalid-workflow');
    return checkedId(str(data.prompt_id));
  }
  export function history(config:Config,id:string):Request {
    return get(config,'/history/'+checkedId(id));
  }
  type View=Request & {seed?:number};
  export function views(config:Config,id:string,bytes:Uint8Array):View[] {
    const payload=obj(parse(bytes));
    if (!Object.hasOwn(payload,checkedId(id))) return [];
    const record=obj(payload[id]), status=obj(record.status);
    if (['error','failed','cancelled'].includes(str(status.status_str)) || array(status.messages).some(message=>
      ['execution_error','execution_interrupted'].includes(str(array(message)[0])))) fail('request-failed');
    if (status.completed===false) return [];
    // A graph can contain both PreviewImage and SaveImage nodes. Prefer final
    // outputs, and use previews only for graphs that do not save images.
    const outputs:View[]=[], previews:View[]=[];
    for (const output of Object.values(obj(record.outputs))) {
      for (const value of array(obj(output).images)) {
        const image=obj(value), filename=str(image.filename), subfolder=str(image.subfolder);
        const type=str(image.type) || 'output';
        if (!validName(filename) || image.subfolder!==undefined && typeof image.subfolder!=='string' ||
            subfolder && !validPath(subfolder) || !['output','temp'].includes(type))
          fail('invalid-image');
        const selected=type==='temp' ? previews : outputs;
        if (selected.length<4) {
          const view:View=get(config,'/view?'+new URLSearchParams({filename,subfolder,type}));
          if (validSeed(image.seed)) view.seed=image.seed;
          selected.push(view);
        }
        if (outputs.length===4) return outputs;
      }
    }
    if (!outputs.length && !previews.length && (status.completed===true || status.status_str==='success')) fail('invalid-image');
    return outputs.length ? outputs : previews;
  }
}
