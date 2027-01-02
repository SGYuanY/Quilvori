/// <reference lib="dom" />
namespace TAModelProviders {
  type Dict = Record<string, unknown>;
  const isObject = (value: unknown): value is Dict =>
    value !== null && typeof value === 'object' && !Array.isArray(value);
  const obj = (value: unknown): Dict => isObject(value) ? value : {};
  const list = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
  const str = (value: unknown) => typeof value === 'string' ? value : '';
  // The bridge never exposes a generic IPC channel or Electron event object.
  type Failed = {ok:false; code:string};
  type Chunk = {type:'headers'; status:number; statusText?:string; headers:Record<string,string>} |
    {type:'chunk'; bytes:Uint8Array};
  interface Desktop {
    modelRequest(payload:{requestId:string; url:string; method:string; headers:Record<string,string>; body?:string},
      onEvent:(event:Chunk)=>void): Promise<{ok:true} | Failed>;
    cancelModelRequest(requestId:string): Promise<unknown>;
    vertexAccessToken(input:{requestId:string; serviceAccount:string}):
      Promise<{ok:true; accessToken:string; projectId:string; expiresAt:number} | Failed>;
  }
  const app = globalThis as typeof globalThis & {
    nijanDesktop?: Desktop; TAI18n?: {t(key:string,vars?:Record<string,string>):string;prefs?:{adult?:boolean}};
    TAContext?: {estimate(text:string,profile:string):{tokens:number}};
    TASystemMessages?: {redact(text:string,keys:string[],limit:number):string};
  };
  const tr = (key:string) => app.TAI18n?.t(key) ?? key;
  export function providerLabel(provider:Provider) {
    if (!provider.fields.includes('custom') || !app.TAI18n) return provider.label;
    const protocol=provider.protocol==='gemini'?'Gemini':provider.protocol==='anthropic'?'Claude':'OpenAI';
    return app.TAI18n.t('model.customProvider',{protocol});
  }
  const messages = {
    'invalid-url':'接口地址需要以 http:// 或 https:// 开头。',
    'invalid-header':'请检查额外请求头的名称和值。不能重复或覆盖鉴权和传输请求头。',
    'invalid-provider':'请选择有效的模型提供方。',
    'invalid-key':'请填写有效的接口密钥。',
    'invalid-service-account':'服务账号 JSON 无效。请核对项目 ID、邮箱、私钥和令牌地址。',
    'desktop-required':'Vertex AI 完整模式需要桌面版。网页版请改用 Express 或反向代理。',
    'invalid-deployment':'请填写 Azure 部署名和有效的 API 版本。',
    'invalid-account':'请填写有效的 Cloudflare 账户 ID。',
    'invalid-vertex':'请核对 Vertex AI 的鉴权模式、区域和项目 ID。',
    'auth-failed':'鉴权失败，请检查密钥和访问权限。',
    'model-not-found':'找不到模型或部署，请核对接口地址、部署名和模型 ID。',
    'protocol-error':'接口协议不匹配，请核对提供方、接口地址和协议。',
    'cors':'浏览器无法连接。请检查网络和跨域权限，或启用桌面请求通道。',
    'timeout':'连接超时，请检查网络后重试。',
    'network':'无法连接模型服务，请检查网络和接口地址。',
    'redirect':'为保护凭据，已阻止模型请求重定向。',
    'cancelled':'已停止，原稿已保留。',
    'busy':'当前请求过多，请稍后重试。',
    'no-model':'先选择一个模型。',
  };
  type Diagnostic = keyof typeof messages;
  export function fail(code:Diagnostic, message?:string) {
    return Object.assign(new Error(message || tr(messages[code])), {code});
  }
  function bridgeFailure(code:string) {
    return fail(Object.hasOwn(messages,code) ? code as Diagnostic : 'network');
  }
  const accessTokens = new WeakMap<Config, string>();
  // Include every configured header at output and logging boundaries. A catalog
  // can legitimately use route metadata as an ID, so classify credentials apart.
  export function secrets(config:Config, includeMetadata=true):string[] {
    const sensitive=(header:CustomHeader)=>/auth|token|session|secret|pass|key|signature|credential/i.test(header.name) ||
      /^(?:Bearer\s|Basic\s|sk-|AIza|eyJ[\w-]+\.[\w-]+\.)/i.test(header.value);
    const values=config.customHeaders.filter(header=>includeMetadata || sensitive(header)).map(header=>header.value);
    return [...new Set([config.key,config.key.trim(),config.vertexServiceAccount,config.vertexProxyKey,
      config.vertexProxyKey.trim(),accessTokens.get(config) || '',...values].filter(Boolean))];
  }
  export function cleanError(message:unknown, config:Config) {
    let text = str(message) || tr(messages.network);
    for (const secret of secrets(config)) {
      if (!text.includes(secret)) continue;
      if (secret.length>=8) text=text.split(secret).join('[redacted]');
      else {
        const literal=secret.replace(/[.*+?^$()|[\]{}\\]/g,'\\$&');
        text=text.replace(new RegExp('(?<![\\w.-])'+literal+'(?![\\w.-])','g'),'[redacted]');
      }
    }
    // A gateway may echo an entire header list, not only the current profile's key.
    if (app.TASystemMessages?.redact) text=app.TASystemMessages.redact(text,secrets(config),Number.MAX_SAFE_INTEGER);
    return text.replace(/-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-]*PRIVATE KEY-----|$)/gi,'[redacted]')
      .replace(/\bBearer\s+\S+/gi,'Bearer [redacted]')
      .replace(/(["']?(?:private_key|x-goog-api-key|x-api-key|api-key|access_token|authorization)["']?\s*[:=]\s*)(?:"(?:[^"\\]|\\.)*"|'[^']*'|[^\s,;}]+)/gi,'$1[redacted]')
      .slice(0,500);
  }
  export function diagnose(error:unknown, config:Config, status=0) {
    const raw = obj(error), original = str(raw.code);
    // A catalog request can pass an HTTP diagnostic through this function twice.
    if (!status && typeof raw.httpStatus==='number' && original)
      return Object.assign(new Error(cleanError(raw.message,config)),{code:original,httpStatus:raw.httpStatus});
    if (original && Object.hasOwn(messages,original)) return fail(original as Diagnostic,cleanError(raw.message,config));
    const detail = cleanError(typeof error === 'string' ? error : raw.message,config);
    if (status) {
      const code = status===401 || status===403 ? 'auth-failed' : status===404 ? 'model-not-found' :
        [400,405,415,422,501].includes(status) ? 'protocol-error' : '';
      // Preserve request-failed for a server response. Local cancellation and
      // idle deadlines have separate status codes and retry semantics.
      const hint = code ? tr(messages[code]) : [408,504].includes(status) ? tr(messages.timeout) : '';
      return Object.assign(new Error(['HTTP '+status,detail,hint].filter(Boolean).join(' · ')),
        {code:code || 'request-failed',httpStatus:status});
    }
    if (raw.name==='AbortError') return fail('cancelled');
    if (raw.name==='TimeoutError' || /timed?\s*out/i.test(detail)) return fail('timeout');
    if (raw.name==='SyntaxError') return fail('protocol-error');
    if (raw.name==='TypeError' && /fetch|network|cors|load failed/i.test(detail))
      return fail(usingDesktop(config) ? 'network' : 'cors');
    return Object.assign(new Error(detail), {code:original || 'request-failed'});
  }

  function endpoint(value:string) {
    const url = value.trim();
    if (!/^https?:\/\/[^/\\\s]/i.test(url) || /[\u0000-\u001f\u007f\\]/.test(url)) throw fail('invalid-url');
    let parsed:URL;
    try { parsed=new URL(url); } catch { throw fail('invalid-url'); }
    if (!parsed.hostname || parsed.username || parsed.password || !['https:','http:'].includes(parsed.protocol))
      throw fail('invalid-url');
    return parsed;
  }
  export function isLocalEndpoint(url:string) {
    let host:string;
    try { host=endpoint(url).hostname.toLowerCase().replace(/\.$/,''); } catch { return false; }
    return host==='localhost' || host.endsWith('.localhost') || host==='[::1]' ||
      /^(?:127|10)\.\d+\.\d+\.\d+$|^(?:192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d+\.\d+$/.test(host) ||
      /^\[(?:fc|fd)[a-f0-9]{2}:/.test(host);
  }
  export function keyOptional(config:Config) {
    const item=getProvider(config.providerId);
    return !!item && (item.allowEmptyKey ||
      item.fields.includes('custom') && config.allowEmptyKey===true && isLocalEndpoint(config.baseUrl));
  }
  const blockedHeaders = new Set([
    'authorization','proxy-authorization','www-authenticate','proxy-authenticate','api-key','x-api-key','x-goog-api-key',
    'anthropic-version','anthropic-dangerous-direct-browser-access','host','content-length','content-type','accept',
    'accept-encoding','transfer-encoding','connection','keep-alive','upgrade','te','trailer','expect','cookie','cookie2',
    'set-cookie','origin','referer','forwarded','via','http-referer','x-title','x-http-method-override','x-method-override',
    'constructor','__proto__','prototype',
  ]);
  const validValue = (value:unknown): value is string => typeof value==='string' &&
    value.length<=8192 && !/[^\x20-\x7e]/.test(value);
  export function validateHeaders(input:unknown): CustomHeader[] {
    const rows:unknown[] = Array.isArray(input) ? input :
      isObject(input) ? Object.entries(input).map(([name,value])=>({name,value})) : [];
    if ((!Array.isArray(input) && !isObject(input)) || rows.length>32) throw fail('invalid-header');
    const seen=new Set<string>();
    let bytes=0;
    return Array.from(rows, row=>{
      const {name,value}=obj(row), id=str(name).toLowerCase();
      if (typeof name!=='string' || !/^[!#$%&'*+\-.^_~\x60|0-9A-Za-z]{1,128}$/.test(name) ||
        blockedHeaders.has(id) || blockedHeaders.has(id.replaceAll('_','-')) || /^(?:x-?(?:goog-?)?)?api-?key$/.test(id) ||
        /^(?:sec-|proxy-|x-forwarded-)/.test(id) || seen.has(id) ||
        !validValue(value) || (bytes+=name.length+value.length)>24576) throw fail('invalid-header');
      seen.add(id);
      return {name,value:value.trim()};
    });
  }
  function keyFor(config:Config) {
    return config.providerId!=='vertexai' ? config.key : config.vertexAuthMode==='proxy' ?
      config.vertexProxyKey : config.vertexAuthMode==='full' ? '' : config.key;
  }
  const projectIdPattern=/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,126}$/;
  export function serviceAccount(json:string) {
    let value:Dict;
    try { value=obj(JSON.parse(json)); } catch { throw fail('invalid-service-account'); }
    const {client_email,project_id,private_key,token_uri,private_key_id,type}=value;
    if (json.length>65536 || (type!==undefined && type!=='service_account') ||
        (private_key_id!==undefined && !/^[A-Za-z0-9._-]{1,256}$/.test(str(private_key_id))) ||
        str(client_email).length>320 || !/^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(str(client_email)) ||
        !projectIdPattern.test(str(project_id)) || !/^-----BEGIN (?:RSA )?PRIVATE KEY-----[\s\S]+-----END (?:RSA )?PRIVATE KEY-----$/.test(str(private_key).trim()) ||
        (token_uri!==undefined && token_uri!=='https://oauth2.googleapis.com/token')) throw fail('invalid-service-account');
    return {projectId:str(project_id),email:str(client_email)};
  }
  function vertexEndpoint(config:Config) {
    const mode=config.vertexAuthMode, region=config.vertexRegion;
    if (mode==='proxy') {
      const url=endpoint(config.vertexProxyUrl);
      // A proxy may end at the API version, project location, publisher or models collection.
      // Peel resource components from the right, leaving the gateway's own prefix intact.
      const path=url.pathname.replace(/\/+$/,'').replace(/\/publishers\/google(?:\/models)?$/,'');
      const location=path.match(/\/projects\/[^/]+\/locations\/[^/]+$/)?.[0] || '';
      const prefix=path.slice(0,path.length-location.length);
      const versioned=/\/v1(?:beta1)?$/.test(prefix) ? prefix : prefix+'/v1';
      return {base:url.origin+versioned,location};
    }
    if (!['express','full'].includes(mode) || !vertexRegions.includes(region)) throw fail('invalid-vertex');
    if (mode==='full' && (!app.nijanDesktop?.vertexAccessToken || !app.nijanDesktop.modelRequest)) throw fail('desktop-required');
    const project=mode==='full' ? serviceAccount(config.vertexServiceAccount).projectId : config.vertexProjectId;
    if (project && !projectIdPattern.test(project)) throw fail('invalid-vertex');
    const host=region==='global' || (mode==='express' && project) ? '' : region+'-';
    return {base:'https://'+host+'aiplatform.googleapis.com/v1',
      location:project ? '/projects/'+encodeURIComponent(project)+'/locations/'+region : ''};
  }
  function requireProvider(config:Config) {
    const item=getProvider(config.providerId);
    if (!item) throw fail('invalid-provider');
    return item;
  }
  export function providerRoot(config:Config) {
    const provider=requireProvider(config);
    if (provider.id==='vertexai') {
      const {base,location}=vertexEndpoint(config);
      return base+location+'/publishers/google';
    }
    if (provider.id==='cloudflare') {
      if (!/^[A-Za-z0-9_-]{1,128}$/.test(config.cloudflareAccountId)) throw fail('invalid-account');
      return provider.baseUrl+'/'+encodeURIComponent(config.cloudflareAccountId)+'/ai/v1';
    }
    const url=endpoint(config.baseUrl);
    let path=url.pathname.replace(/\/+$/,'');
    if (provider.id==='azure') {
      if (!/^[\w-][\w.-]{0,127}$/.test(config.azureDeployment) ||
          !/^(?:\d{4}-\d\d-\d\d(?:-preview)?|v1|preview)$/.test(config.azureApiVersion)) throw fail('invalid-deployment');
      return url.origin+path.replace(/\/openai(?:\/.*)?$/i,'')+'/openai';
    }
    if (config.protocol==='gemini') path=path.replace(/(?:\/(?:openai|models|chat\/completions|responses))+$/i,'');
    else if (config.protocol==='anthropic') path=path.replace(/\/(?:messages(?:\/count_tokens)?|models)$/i,'');
    else if (config.protocol==='cohere') path=path.replace(/\/(?:v[12]\/)?(?:chat|models)$/i,'').replace(/\/v[12]$/i,'')+'/v2';
    else path=path.replace(/\/(?:chat\/completions|responses|models)$/i,'');
    return url.origin+path;
  }
  const isFull = (config:Config) => config.providerId==='vertexai' && config.vertexAuthMode==='full';
  export function modelAuth(config:Config) {
    const headers:Record<string,string>={};
    for (const {name,value} of validateHeaders(config.customHeaders)) headers[name]=value;
    if (config.providerId==='openrouter') {
      if (config.openRouterReferer) {
        const ref=endpoint(config.openRouterReferer);
        if (ref.search || ref.hash) throw fail('invalid-header');
        headers['HTTP-Referer']=config.openRouterReferer;
      }
      if (config.openRouterTitle) headers['X-Title']=config.openRouterTitle;
      if (!validValue(config.openRouterTitle) || !validValue(config.openRouterReferer)) throw fail('invalid-header');
    }
    const key=keyFor(config).trim();
    if (!validValue(key) || (!key && !isFull(config) && !keyOptional(config))) throw fail('invalid-key');
    if (config.protocol==='anthropic') {
      headers['anthropic-version']='2023-06-01';
      if (!app.nijanDesktop || config.useDesktopProxy===false) headers['anthropic-dangerous-direct-browser-access']='true';
      if (key) headers['x-api-key']=key;
    } else if (key) {
      if (config.providerId==='azure') headers['api-key']=key;
      else if (config.protocol==='gemini' && !(config.providerId==='vertexai' && config.vertexAuthMode==='proxy'))
        headers['x-goog-api-key']=key;
      else headers.Authorization='Bearer '+key;
    }
    return headers;
  }
  export function validateConnection(config:Config, needsModel=true) {
    const provider=requireProvider(config);
    if (!protocols.includes(config.protocol) ||
        (['cloudflare','vertexai','cohere'].includes(provider.id) && config.protocol!==provider.protocol) ||
        (provider.id==='azure' && catalogProtocol(config.protocol)!=='openai')) throw fail('protocol-error');
    providerRoot(config);
    modelAuth(config);
    if (needsModel && !config.model.trim()) throw fail('no-model');
    return true;
  }
  export function configured(config:Config) {
    try { return validateConnection(config); } catch { return false; }
  }
  export function geminiModelId(id:string) {
    return id.trim().replace(/^(?:projects\/[^/]+\/locations\/[^/]+\/)?(?:publishers\/google\/)?models\//,'');
  }
  export function requestUrl(config:Config, protocol:WireProtocol, action:'generate'|'count'|'models'='generate', cursor='') {
    const root=providerRoot(config), id=config.providerId, encoded=encodeURIComponent(cursor);
    if (id==='azure') {
      if (config.azureApiVersion==='v1')
        return root+'/v1/'+(action==='models' ? 'models' : protocol==='responses' ? 'responses' : 'chat/completions');
      const api='?api-version='+encodeURIComponent(config.azureApiVersion);
      if (action==='models') return root+'/models'+api;
      return root+(protocol==='responses' ? '/responses' : '/deployments/'+encodeURIComponent(config.azureDeployment)+'/chat/completions')+api;
    }
    if (action==='models') {
      if (id==='cloudflare') return root.slice(0,-3)+'/models/search?task=Text+Generation&per_page=1000'+(cursor ? '&page='+encoded : '');
      if (protocol==='cohere') return root.slice(0,-3)+'/v1/models?endpoint=chat'+(cursor ? '&page_token='+encoded : '');
      if (id==='fireworks' && root===getProvider(id)?.baseUrl)
        return 'https://api.fireworks.ai/v1/accounts/fireworks/models?filter=supports_serverless%3Dtrue&pageSize=200'+(cursor?'&pageToken='+encoded:'');
      if (id==='pollinations' && root===getProvider(id)?.baseUrl) return 'https://gen.pollinations.ai/text/models';
      if (id==='siliconflow') return root+'/models?type=text&sub_type=chat';
      // Model Garden lists publisher models outside the project-specific inference route.
      if (id==='vertexai' && config.vertexAuthMode!=='proxy')
        return 'https://aiplatform.googleapis.com/v1beta1/publishers/google/models'+(cursor?'?pageToken='+encoded:'');
      return root+'/models'+(cursor ? (protocol==='anthropic'?'?after_id=':'?pageToken=')+encoded : '');
    }
    if (protocol==='gemini') {
      const model=geminiModelId(config.model);
      if (!model || model==='.' || model==='..') throw fail('no-model');
      return root+'/models/'+encodeURIComponent(model)+(action==='count'?':countTokens':':streamGenerateContent?alt=sse');
    }
    if (protocol==='anthropic') return root+'/messages'+(action==='count'?'/count_tokens':'');
    return root+(protocol==='cohere'?'/chat':protocol==='responses'?'/responses':'/chat/completions');
  }

  export function tokenLimit(...values:unknown[]) {
    for (const value of values) {
      if (typeof value!=='string' && typeof value!=='number') continue;
      const n=Number(value);
      if (Number.isSafeInteger(n) && n>0) return n;
    }
    return 0;
  }
  export function metadata(item:unknown, protocol?:Protocol, providerId?:string) {
    const data=obj(item), top=obj(data.top_provider), reasoning=obj(data.reasoning);
    const native=protocol==='gemini', claude=protocol==='anthropic';
    const id = str(item) || ((native || protocol==='cohere' || providerId==='cloudflare') && str(data.name)) ||
      str(data.id) || str(data.name) || str(data.model);
    const context=tokenLimit(native && data.inputTokenLimit,claude && data.max_input_tokens,data.context_length,
      data.context_window,data.max_context_tokens,data.max_input_tokens,data.inputTokenLimit,
      top.context_length,data.context,data.contextLength);
    const maxOutput=tokenLimit(native && data.outputTokenLimit,claude && data.max_tokens,data.max_completion_tokens,
      data.max_output_tokens,top.max_completion_tokens,top.max_output_tokens,data.outputTokenLimit,data.maxTokens,data.max_tokens);
    const effort=obj(data.effort);
    const offered=data.supported_reasoning_efforts ?? reasoning.supported_efforts ?? effort.supported_levels;
    const recommended=str(data.recommended_reasoning_effort ?? data.default_reasoning_effort ??
      reasoning.default_effort ?? effort.default_level);
    return {id:native ? geminiModelId(id) : id.trim(),context,...(maxOutput ? {maxTokens:maxOutput} : {}),
      ...(claude && typeof data.display_name==='string' ? {displayName:data.display_name} : {}),
      efforts:list(offered).filter((value):value is string=>typeof value==='string' && efforts.includes(value)),
      recommended:efforts.includes(recommended) ? recommended : ''};
  }
  function catalogData(payload:unknown, protocol?:Protocol) {
    const data=obj(payload);
    return protocol==='anthropic' ? data.data :
      Array.isArray(payload) ? payload : data.data ?? data.models ?? data.publisherModels ?? data.result;
  }
  export function modelRows(payload:unknown, protocol?:Protocol, providerId?:string) {
    return list(catalogData(payload,protocol)).filter(item=>{
      const data=obj(item);
      if (protocol==='anthropic') return !!str(data.id).trim();
      if (protocol==='gemini' && data.supportedGenerationMethods!==undefined)
        return list(data.supportedGenerationMethods).includes('generateContent');
      if (protocol==='cohere' && Array.isArray(data.endpoints)) return data.endpoints.includes('chat');
      if (providerId==='fireworks') return data.kind!=='EMBEDDING_MODEL' && data.contextLength!==0;
      return true;
    }).map(item=>metadata(item,protocol,providerId)).filter(row=>row.id);
  }
  export function modelsFromPayload(payload:unknown, protocol?:Protocol, providerId?:string) {
    return [...new Set(modelRows(payload,protocol,providerId).map(row=>row.id))];
  }
  export function catalogPage(payload:unknown, config:Config) {
    const data=obj(payload), {protocol,providerId}=config;
    if (data.error || data.success===false || !Array.isArray(catalogData(payload,protocol))) throw fail('protocol-error');
    let cursor='';
    if (protocol==='anthropic' && data.has_more===true)
      cursor=str(data.last_id) || str(obj(list(data.data).at(-1)).id);
    if (protocol==='gemini' || providerId==='fireworks') cursor=str(data.nextPageToken);
    if (protocol==='cohere') cursor=str(data.next_page_token ?? data.nextPageToken);
    if (providerId==='cloudflare') {
      const info=obj(data.result_info), page=tokenLimit(info.page);
      if (page && page<tokenLimit(info.total_pages)) cursor=String(page+1);
    }
    return {rows:modelRows(payload,protocol,providerId),cursor};
  }

  type Image = {type:'image'; mimeType:string; data:string};
  type Text = {type:'text'; text:string};
  type Message = {role:string; content:string | (Image | Text)[]};
  export interface Config {prefixCache?:boolean;reasoningEffort?:string;contextWindow?:number;profile?:string}
  type Prefix = {staticPart:string; dynamicPart:string};
  type CacheInfo = {scene:string; enabled:boolean; estimatedPrefixTokens:number; breakpoints:number};
  interface Task {task:string; reasoningEffort:string; transportNote?:string; catalogOnly?:boolean; cacheMetadata?:CacheInfo}
  export function isLongTask(task?:string) {
    return !!task && (task.startsWith('create:') || ['edit','pair-review','extract:lore','world-blueprint:entry-continue'].includes(task));
  }
  function piece(value:unknown):string {
    if (typeof value==='string') return value;
    if (Array.isArray(value)) return value.map(piece).join('');
    if (isObject(value)) return piece(value.text || value.content || '');
    return '';
  }
  function openAIInput(messages:Message[], responses:boolean) {
    return messages.map(message=>{
      if (!Array.isArray(message.content)) return message;
      // Text-only OpenAI-compatible proxies (including local engines) frequently
      // reject an array even when all of its blocks are ordinary text.
      if (!message.content.some(part=>part.type==='image')) return {...message,content:piece(message.content)};
      const content=message.content.map(part=>{
        if (part.type==='text') return {type:responses?'input_text':'text',text:part.text};
        const url='data:'+part.mimeType+';base64,'+part.data;
        return responses ? {type:'input_image',image_url:url} : {type:'image_url',image_url:{url}};
      });
      return {...message,content};
    });
  }
  // Native APIs have a single, leading system field. Never hoist an
  // in-history insertion or a post-history instruction past a turn.
  export const protectedTail='为兼容当前协议，已在助手预填后补入一条简短的用户消息。';
  export function geminiInput(messages:Message[],preserveOrder=false,prefix?:Prefix,payloadIndex=1,record?:Task) {
    const instructions:string[]=[], contents:{role:string; parts:Dict[]}[]=[];
    for (const [i,message] of messages.entries()) {
      if (message.role==='system' && (!preserveOrder || !contents.length)) {
        const text=piece(message.content);
        if (text) instructions.push(text);
        continue;
      }
      const parts:Dict[]=i===payloadIndex && prefix ? [prefix.staticPart,prefix.dynamicPart].filter(Boolean).map(text=>({text})) :
        Array.isArray(message.content) ? message.content.map(part=>part.type==='image'
        ? {inlineData:{mimeType:part.mimeType,data:part.data}} : {text:part.text}) : [{text:piece(message.content)}];
      if (!parts.some(part=>part.text || part.inlineData)) continue;
      const role=message.role==='assistant'?'model':'user', previous=contents.at(-1);
      if (previous?.role===role) previous.parts.push(...parts);
      else contents.push({role,parts});
    }
    if(preserveOrder && contents.at(-1)?.role==='model'){
      contents.push({role:'user',parts:[{text:'.'}]});
      if(record)record.transportNote=protectedTail;
    }
    return {...(instructions.length ? {systemInstruction:{parts:[{text:instructions.join('\n\n')}]}} : {}),contents};
  }
  function cachePlan(messages:Message[],protocol:WireProtocol,config:Config,
                     record:Pick<Task,'task'|'cacheMetadata'|'catalogOnly'>,prefix?:Prefix,continuation=false,payloadIndex=1) {
    const scene=continuation ? 'continuation' : record.task;
    const reusable=['playtest','pair-review','pair-review:plan','edit','discuss','continuation','world-blueprint','world-blueprint:entry-continue',
      'first-card:draft','first-card:revise','world-blueprint:entry','persona-revise','preset:adapt'].includes(scene) ||
      record.task.startsWith('create:') || record.task.startsWith('copilot:');
    let anchor=prefix ? payloadIndex : -1, text=prefix?.staticPart || '';
    if (scene==='playtest') {
      let end=messages.length-1;
      while (end>=0 && messages[end]!.role!=='user') end--;
      anchor=end-1;
      // @D can insert a fresh system message immediately before the new
      // player input. Keep that material past the stable history breakpoint.
      while (anchor>0 && messages[anchor]!.role==='system') anchor--;
      text=messages.slice(0,Math.max(0,anchor+1)).map(m=>piece(m.content)).join('\n\n');
    }
    const estimate=(value:string)=>value ? app.TAContext?.estimate(value,'claude').tokens ??
      Math.ceil(value.replace(/[^\x00-\x7f]/gu,'xxxx').length/4) : 0;
    const estimatedPrefixTokens=estimate(text), enabled=config.prefixCache!==false;
    const info:CacheInfo={scene,enabled,estimatedPrefixTokens,breakpoints:0};
    record.cacheMetadata=info;
    if(!enabled || !reusable || protocol!=='anthropic')return;
    if(estimatedPrefixTokens>=1024 && anchor>=0)return {anchor,info,prefix};
    if(scene==='playtest' || record.catalogOnly)return;
    // An undersized manuscript prefix must never borrow tokens from the
    // system. Only the independently reusable leading instructions qualify.
    const system=[];
    for(const message of messages){
      if(message.role!=='system')break;
      const value=piece(message.content);
      if(value.trim())system.push(value);
    }
    const systemTokens=estimate(system.join('\n\n'));
    if(systemTokens<1024)return;
    info.estimatedPrefixTokens=systemTokens;
    return {anchor:-1,info};
  }
  export function anthropicInput(messages:Message[],preserveOrder=false,plan?:{anchor:number;prefix?:Prefix;info?:CacheInfo}) {
    const system:string[]=[], turns:{role:string;content:string|Dict[]}[]=[];
    const blocks=(content:string | Dict[])=>typeof content==='string'?[{type:'text',text:content}]:content;
    const mark=(text:string) => {
      if (!plan?.info) return {type:'text',text};
      plan.info.breakpoints++;
      return {type:'text',text,cache_control:{type:'ephemeral'}};
    };
    for (const [i,message] of messages.entries()) {
      const role=preserveOrder && turns.length && message.role==='system' ? 'user' : message.role;
      const text=piece(message.content);
      const mixed=Array.isArray(message.content) && message.content.some(part=>part.type==='image');
      if (!mixed && !text.trim()) continue;
      if (role==='system') system.push(text);
      else if (role==='user' || role==='assistant') {
        const content=mixed && Array.isArray(message.content) ? message.content.map(part=>part.type==='text' ? part :
          {type:'image',source:{type:'base64',media_type:part.mimeType,data:part.data}}) :
          plan?.anchor!==i ? text : plan.prefix ? [mark(plan.prefix.staticPart),
            ...(plan.prefix.dynamicPart ? [{type:'text',text:plan.prefix.dynamicPart}] : [])] : [mark(text)];
        const previous=turns.at(-1);
        if (previous?.role!==role) turns.push({role,content});
        else if (typeof previous.content==='string' && typeof content==='string') previous.content+='\n\n'+content;
        else previous.content=[...blocks(previous.content),...blocks(content)];
      }
    }
    if (turns[0]?.role!=='user') turns.unshift({role:'user',content:'.'});
    const instruction=system.join('\n\n');
    return {...(instruction ? {system:plan ? [mark(instruction)] : instruction} : {}),messages:turns};
  }
  export function countBody(messages:Message[], config:Config, preserveOrder=false,payloadIndex=1,prefix?:Prefix,
                            task=prefix || payloadIndex>1?'edit':preserveOrder?'playtest':'test') {
    if (config.protocol==='anthropic') {
      // Match generation's text block boundaries without emitting cache_control.
      const catalogOnly=task.startsWith('chat-preset:');
      const plan=cachePlan(messages,'anthropic',config,{task:catalogOnly?'edit':task,catalogOnly},prefix,false,payloadIndex);
      const input=anthropicInput(messages,preserveOrder,plan && {anchor:plan.anchor,prefix:plan.prefix});
      if(preserveOrder && input.messages.at(-1)?.role==='assistant' &&
          claudeThinking(task,config.reasoningEffort ?? 'auto',config.maxOutputTokens || 16384))
        input.messages.push({role:'user',content:'.'});
      return {model:config.model,...input};
    }
    const id=geminiModelId(config.model), input=geminiInput(messages,preserveOrder,prefix,payloadIndex);
    if (!id) throw fail('no-model');
    if (config.providerId==='vertexai') {
      if (!input.contents.length && !input.systemInstruction) return null;
      // Vertex's optional model field accepts a project resource, never a gateway URL.
      const {location}=vertexEndpoint(config);
      return {...input,...(location && {model:location.slice(1)+'/publishers/google/models/'+id})};
    }
    if (input.contents.length) {
      const model='models/'+id;
      return input.systemInstruction ? {generateContentRequest:{model,...input}} : {contents:input.contents};
    }
    if (input.systemInstruction) return {contents:[{role:'user',parts:input.systemInstruction.parts}]};
    return null;
  }
  export const unsupportedEffort='当前模型或接口不支持所选推理强度，请换一个档位或选择跟随模型。';
  export const thinkingFallback='当前模型无法使用扩展思考，已关闭思考继续。';
  export const claudeTemperature=(config:Config)=>Math.max(0,Math.min(1,config.temperature));
  const budgetTable=new Map(Object.entries({minimal:1024,low:1024,medium:2048,high:4096,xhigh:4096,max:4096}));
  export function claudeThinking(task:string,effort:string,cap:number){
    const budget=budgetTable.get(effort) || 0;
    const reserve=cap>=budget+2048 ? 2048 : 1024;
    const room=isLongTask(task) || task.startsWith('chat-preset:') || task==='world-blueprint' || task.startsWith('world-blueprint:') || task==='pair-review:plan'
      ? Math.floor(cap/4) : Math.max(1024,cap-reserve);
    return cap>1024 && room>=1024 ? Math.min(budget,room) : 0;
  }
  export function limitClaudeThinking(body:Dict,cap:number,config:Config,record:Task){
    if(!body.thinking)return;
    const thinking=obj(body.thinking);
    const tokens=Math.min(Number(thinking.budget_tokens),Math.floor(cap/4));
    if(cap>1024 && Number.isSafeInteger(tokens) && tokens>=1024){
      thinking.budget_tokens=tokens;
      return;
    }
    delete body.thinking;
    body.temperature=claudeTemperature(config);
    record.transportNote=thinkingFallback;
  }
  function geminiLiterarySafety(config:Config){
    const threshold=app.TAI18n?.prefs?.adult===true && config.profile!=='strict'?'BLOCK_NONE':'BLOCK_ONLY_HIGH';
    return ['HARM_CATEGORY_HARASSMENT','HARM_CATEGORY_HATE_SPEECH','HARM_CATEGORY_SEXUALLY_EXPLICIT',
      'HARM_CATEGORY_DANGEROUS_CONTENT'].map(category=>({category,threshold}));
  }
  const implicitLimit=(floor:number,windowSize:number)=>
    windowSize ? Math.min(floor,Math.max(1024,Math.floor(windowSize/2))) : floor;
  function structuredFloor(task:string, effort:string, outputLimit:number, windowSize:number, protocol?:WireProtocol):number {
    if (!task || task==='test' || task==='playtest') return 0;
    const long=isLongTask(task);
    if (long && outputLimit>0) return outputLimit;
    if (long && task!=='world-blueprint:entry-continue' && protocol!=='anthropic') {
      // Honor "leave blank to use the API limit" on protocols where max output
      // is optional; only guard small (<32K) known context windows.
      return windowSize>0 && windowSize<32768 ? Math.max(1024,Math.floor(windowSize/2)) : 0;
    }
    const thinking=effort!=='none';
    const floor=task==='create:character' || task==='create:world' || task==='pair-review' || task==='extract:lore'
      ? (thinking ? 16384 : 8192)
      : long || task==='pair-review:plan' || task==='review' || task==='linked-review' || task==='status:design' || task==='copilot:revise' ||
        task.startsWith('organize') || task.startsWith('vision:')
        ? (thinking ? 8192 : 4096)
        : 4096;
    if(outputLimit>0)return Math.min(floor,outputLimit);
    return implicitLimit(floor,windowSize);
  }
  export function outputLimitField(protocol:WireProtocol,config?:Pick<Config,'providerId'>){
    if(protocol==='gemini')return 'maxOutputTokens';
    if(protocol==='responses')return 'max_output_tokens';
    if(protocol==='anthropic' || protocol==='cohere')return 'max_tokens';
    // DeepSeek Chat accepts max_completion_tokens without enforcing it.
    return config?.providerId==='deepseek'?'max_tokens':'max_completion_tokens';
  }
  // Recheck the protocol's wire names here: callers cannot smuggle model,
  // credentials, budgets, requests or other settings through a preset.
  const sampleFields={
    chat:['temperature','top_p','presence_penalty','frequency_penalty','seed'],
    responses:['temperature','top_p'],
    anthropic:['temperature','top_p','top_k'],
    gemini:['temperature','topP','topK','presencePenalty','frequencyPenalty','seed'],
    cohere:['temperature','p','k','presence_penalty','frequency_penalty','seed'],
  };
  function sampleOptions(protocol:WireProtocol,config:Config,record:Task,sampling?:Dict){
    const values:Record<string,number>={};
    if(record.task!=='playtest' || !sampling)return values;
    for(const key of sampleFields[protocol]){
      const value=sampling[key];
      if(!Object.hasOwn(sampling,key) || typeof value!=='number' || !Number.isFinite(value))continue;
      if(['seed','topK','top_k','k'].includes(key) &&
         (!Number.isSafeInteger(value) || value<(key==='seed'?0:1) || value>(key==='k'?500:2147483647)))continue;
      if(config.providerId==='deepseek' && key==='seed')continue;
      if((protocol==='chat' || protocol==='responses') && ['openai','azure','deepseek'].includes(config.providerId) &&
         record.reasoningEffort && !['auto','none','off'].includes(record.reasoningEffort) &&
         (key==='temperature' || key==='top_p'))continue;
      if((key==='top_p' || key==='topP') && (value<0 || value>1) ||
         key==='p' && (value<0.01 || value>0.99) ||
         key==='temperature' && (value<0 || value>(protocol==='anthropic'?1:protocol==='cohere'?5:2)) ||
         /penalty/i.test(key) && (protocol==='cohere'?value<0 || value>1:Math.abs(value)>2))continue;
      values[key]=value;
    }
    return values;
  }
  export function transportBody(protocol:WireProtocol, messages:Message[], config:Config,
                                record:Task, creative=false, outputLimit=0, json=false, prefix?:Prefix, continuation=false,
                                windowSize=config.contextWindow || 0,sampling?:Dict,
                                preserveOrder=record.task==='playtest',payloadIndex=1):Dict {
    const effort=record.reasoningEffort, long=isLongTask(record.task);
    const limit=structuredFloor(record.task,effort,outputLimit,windowSize,protocol);
    const maxField=outputLimitField(protocol,config);
    const sample=sampleOptions(protocol,config,record,sampling);
    const plan=cachePlan(messages,protocol,config,record,prefix,continuation,payloadIndex);
    if (protocol==='gemini') {
      if (effort==='max') throw new Error(tr(unsupportedEffort));
      const thinkingConfig:Dict=effort==='none' ? {thinkingBudget:0} : {includeThoughts:true};
      if (effort!=='auto' && effort!=='none') thinkingConfig.thinkingLevel=effort.toUpperCase();
      return {...geminiInput(messages,preserveOrder,prefix,payloadIndex,record),
        ...(record.task && record.task!=='test' ? {safetySettings:geminiLiterarySafety(config)} : {}),
        generationConfig:{thinkingConfig,...(creative?{temperature:config.temperature}:{}),...sample,
        ...(limit?{[maxField]:limit}:{}),...(json?{responseMimeType:'application/json'}:{})}};
    }
    if (protocol==='anthropic') {
      const budget=budgetTable.get(effort) || 0;
      const target=long ? 16384 : Math.max(creative ? 8192 : 4096,budget ? budget+4096 : 4096);
      const maxTokens=record.task==='pair-review:plan' ? limit :
        Number.isSafeInteger(outputLimit) && outputLimit>0 ? Math.min(long ? 65536 : target,outputLimit) :
        implicitLimit(target,windowSize);
      const input=anthropicInput(messages,preserveOrder,plan);
      const body:Dict={model:config.model,...input,[maxField]:maxTokens,stream:true};
      // Reserve at least 75% of a long Claude completion for the structured response.
      const tokens=claudeThinking(record.task,effort,maxTokens);
      if (tokens) {
        body.thinking={type:'enabled',budget_tokens:tokens};
        if(preserveOrder && input.messages.at(-1)?.role==='assistant'){
          input.messages.push({role:'user',content:'.'});
          record.transportNote=protectedTail;
        }
      } else {
        body.temperature=claudeTemperature(config);
        Object.assign(body,sample);
        if (budget) record.transportNote=thinkingFallback;
      }
      return body;
    }
    if (protocol==='responses') {
      return {model:config.providerId==='azure'?config.azureDeployment:config.model,
        input:openAIInput(messages,true),stream:true,store:false,...sample,
        ...(limit ? {[maxField]:limit} : {}), ...(json ? {text:{format:{type:'json_object'}}} : {}),
        ...(effort!=='auto' ? {reasoning:{effort}} : {})};
    }
    const body:Dict={model:config.model,messages:openAIInput(messages,false),stream:true};
    // Explicit usage trailers are opt-in on OpenAI and DeepSeek. Do not add
    // this field to older gateways, local engines or other protocols.
    if (protocol==='chat' && ['openai','deepseek'].includes(config.providerId) &&
        providerRoot(config)===getProvider(config.providerId)?.baseUrl) body.stream_options={include_usage:true};
    if (config.providerId==='azure') {
      if (config.azureApiVersion==='v1') body.model=config.azureDeployment;
      else delete body.model; // Date-versioned Chat URLs already specify the deployment.
    }
    if (limit) body[maxField]=limit;
    if (json) body.response_format={type:'json_object'};
    if (creative) body.temperature=config.temperature;
    Object.assign(body,sample);
    if (protocol==='cohere') {
      if (effort==='none') body.thinking={type:'disabled'};
      else if (effort!=='auto') throw new Error(tr(unsupportedEffort));
    } else if (effort!=='auto') body.reasoning_effort=effort;
    return body;
  }

  // Retry once per explicitly rejected optional field. Never repeat a generic bad request.
  export function retryWithoutOption(body:Dict, protocol:WireProtocol, config:Config, record:Task,
                                     status:number, detail:string):boolean {
    const native=protocol==='gemini', parameters=native ? obj(body.generationConfig) : body;
    const badOption=[400,422].includes(status);
    const rejected=/unsupported|not[_ -](?:support|allow|permi|available|enabled|accept|recogniz)|only support|supports? only|unknown|unexpected|unrecognized|cannot find field|extra[_ ](?:inputs|forbidden)|不支持|不允许|未知参数/i.test(detail);
    if(record.task==='playtest' && badOption && (rejected || /invalid|not permitted|无效/i.test(detail))){
      for(const key of sampleFields[protocol]){
        if(key==='temperature' || !Object.hasOwn(parameters,key))continue;
        const name=key.replace(/([A-Z])/g,'_$1').split('_').join('[\\s_-]*');
        if(!new RegExp('(?:^|[^\\w])'+name+'(?!\\w)','i').test(detail))continue;
        delete parameters[key];
        record.transportNote=tr('接口拒绝了试聊采样参数，已移除该参数重试。')+' · '+key;
        return true;
      }
    }
    if (native && badOption && Array.isArray(body.safetySettings) &&
        /safety[\s_-]*(?:settings?|threshold)|harm[\s_-]*(?:category|block[\s_-]*threshold)|\bthreshold\b|block[_ -]none/i.test(detail) &&
        (rejected || /invalid|denied|restricted|reject|not configurable|无效|拒绝/i.test(detail))) {
      if (body.safetySettings.some(row=>obj(row).threshold==='BLOCK_NONE')) {
        body.safetySettings=body.safetySettings.map(row=>({...obj(row),threshold:'BLOCK_ONLY_HIGH'}));
        record.transportNote='接口拒绝了所选安全阈值，已改用仅拦截高风险内容的设置重试。';
      } else {
        delete body.safetySettings;
        record.transportNote='接口不支持安全阈值参数，已移除此参数重试。';
      }
      return true;
    }
    if (protocol!=='anthropic' && badOption && rejected) {
      if (body.stream_options && /stream_options|include_usage/i.test(detail)) {
        delete body.stream_options;
        record.transportNote ||= '接口不支持用量统计参数，已移除此参数重试。';
        return true;
      }
      const field=native?'responseMimeType':protocol==='responses'?'text':'response_format';
      const named=native ? /response[\s_-]*mime[\s_-]*type/i :
        protocol==='responses' ? /text[.\s_-]+format|['"]text['"]/i : /response[\s_-]*format/i;
      if (Object.hasOwn(parameters,field) && (named.test(detail) || /json[_ -](object|mode)/i.test(detail))) {
        delete parameters[field];
        record.transportNote='接口不支持 JSON 模式，已移除此参数重试。';
        return true;
      }
      const maxField=outputLimitField(protocol,config);
      if (Object.hasOwn(parameters,maxField) && (detail.includes(maxField) || /max[_-]?(?:output|completion)?[_-]?tokens?/i.test(detail))) {
        delete parameters[maxField];
        record.transportNote ||= '接口不支持输出上限参数，已使用模型默认值。';
        return true;
      }
    }
    if (status!==400) return false;
    if (protocol==='anthropic' && body.thinking && /thinking|budget_tokens/i.test(detail) &&
        /invalid|unsupported|not (?:supported|allowed|permitted|available)|does not support|cannot|must|unknown|unexpected|extra inputs|不支持|无效/i.test(detail)) {
      delete body.thinking;
      body.temperature=claudeTemperature(config);
      record.transportNote=thinkingFallback;
      return true;
    }
    const unsupported=/unsupported|not supported|does not support|only.*default|不支持/i.test(detail) ||
      (native && /not (?:allowed|available|enabled)|unknown (?:name|field|parameter)|cannot find field/i.test(detail));
    if (!unsupported) return false;
    if (Object.hasOwn(parameters,'temperature') && /temperature/i.test(detail)) {
      delete parameters.temperature;
      record.transportNote ||= '接口不支持温度参数，已使用模型默认值。';
      return true;
    }
    if (native && record.reasoningEffort==='auto' && parameters.thinkingConfig &&
        /thinking[\s_-]*config|include[\s_-]*thoughts|\bthinking\b/i.test(detail)) {
      delete parameters.thinkingConfig;
      return true;
    }
    return false;
  }

  interface RequestOptions {
    signal:AbortSignal; method:'GET'|'POST'; body?:string; headers?:Record<string,string>;
    onDispatch?:()=>void;
  }
  export function usingDesktop(config:Config) {
    return !!app.nijanDesktop?.modelRequest && (isFull(config) || config.useDesktopProxy);
  }
  function desktopFetch(bridge:Desktop, requestId:string, url:string, init:RequestOptions, headers:Record<string,string>) {
    const {method,body,signal}=init;
    return new Promise<Response>((resolve,reject)=>{
      let stream:ReadableStreamDefaultController<Uint8Array> | undefined;
      let done=false, receivedHeaders=false;
      function stop(error?:Error) {
        if (done) return;
        done=true;
        signal.removeEventListener('abort',cancel);
        if (!receivedHeaders) reject(error || fail('network'));
        else if (error) stream?.error(error);
        else stream?.close();
      }
      function cancel() {
        if (done) return;
        stop(fail('cancelled'));
        void bridge.cancelModelRequest(requestId).catch(()=>{});
      }
      signal.throwIfAborted();
      signal.addEventListener('abort',cancel,{once:true});
      const pending=bridge.modelRequest({requestId,url,method,headers,...(body===undefined?{}:{body})},event=>{
        if (done) return;
        if (event.type==='headers' && !receivedHeaders) {
          try {
            const empty=[204,205,304].includes(event.status);
            const body=empty?null:new ReadableStream<Uint8Array>({
              start(controller){stream=controller;},
              cancel(){stream=undefined;cancel();},
            });
            const response=new Response(body,{status:event.status,statusText:event.statusText,headers:event.headers});
            receivedHeaders=true;
            resolve(response);
          } catch { cancel(); }
        } else if (event.type==='chunk' && stream) stream.enqueue(new Uint8Array(event.bytes));
        else cancel();
      });
      init.onDispatch?.();
      void pending.then(result=>stop(result.ok?undefined:bridgeFailure(result.code)),()=>stop(fail('network')));
    });
  }
  export async function request(config:Config, url:string, init:RequestOptions):Promise<Response> {
    const {signal}=init;
    signal.throwIfAborted();
    const headers={...modelAuth(config),...init.headers};
    const desktop=app.nijanDesktop;
    if (isFull(config) && !usingDesktop(config)) throw fail('desktop-required');
    try {
      if (!desktop || !usingDesktop(config)){
        const {onDispatch,...options}=init;
        const pending=fetch(url,{...options,headers,redirect:'error'});
        onDispatch?.();
        return await pending;
      }
      const requestId=crypto.randomUUID();
      if (isFull(config)) {
        // Neither the service account nor the short-lived bearer ever goes to a proxy.
        const allowed=init.method==='POST' ? [requestUrl(config,'gemini'),requestUrl(config,'gemini','count')] : [];
        const catalog=requestUrl(config,'gemini','models');
        if (!(init.method==='POST' && allowed.includes(url)) &&
            !(init.method==='GET' && (url===catalog || url.startsWith(catalog+'?pageToken=')))) throw fail('invalid-url');
        const cancel=()=>{void desktop.cancelModelRequest(requestId).catch(()=>{});};
        signal.addEventListener('abort',cancel,{once:true});
        try {
          const token=await desktop.vertexAccessToken({requestId,serviceAccount:config.vertexServiceAccount});
          signal.throwIfAborted();
          if (!token.ok) throw bridgeFailure(token.code);
          if (token.projectId!==serviceAccount(config.vertexServiceAccount).projectId ||
              !token.accessToken || !validValue(token.accessToken)) throw fail('auth-failed');
          accessTokens.set(config,token.accessToken);
          headers.Authorization='Bearer '+token.accessToken;
        } finally { signal.removeEventListener('abort',cancel); }
      }
      return await desktopFetch(desktop,requestId,url,init,headers);
    } catch (error) {
      signal.throwIfAborted();
      throw diagnose(error,config);
    }
  }
  type Activity = {signal:AbortSignal; receive?(size:number):void; progress?():void;
    waitForTrailer?(cancel:()=>void):void; trailerProgress?():void};
  function incomplete(message:string) {
    return Object.assign(new Error(tr(message)),{code:'incomplete-output',interrupted:message===interrupted});
  }
  async function readBody(response:Response, activity:Activity,
    consume:(part:string,eof:boolean,cancel:()=>void)=>boolean, interrupted?:string) {
    const reader=response.body?.getReader();
    if (!reader) return;
    const decoder=new TextDecoder();
    let cancelled=false;
    const cancel=()=>{if(!cancelled){cancelled=true;void reader.cancel().catch(()=>{});}};
    activity.signal.addEventListener('abort',cancel,{once:true});
    try {
      while (true) {
        activity.signal.throwIfAborted();
        let chunk;
        try { chunk=await reader.read(); }
        catch (error) {
          if (interrupted && !activity.signal.aborted) throw incomplete(interrupted);
          throw error;
        }
        activity.signal.throwIfAborted();
        if (chunk.done) { consume(decoder.decode(),true,cancel); break; }
        if (!chunk.value.byteLength) continue;
        activity.receive?.(chunk.value.byteLength);
        const done=consume(decoder.decode(chunk.value,{stream:true}),false,cancel);
        activity.progress?.();
        if (done) { cancel(); break; }
      }
    } catch (error) {
      cancel();
      throw error;
    } finally {
      activity.signal.removeEventListener('abort',cancel);
      reader.releaseLock();
    }
  }
  export async function responseText(response:Response, activity:Activity, limit=Infinity) {
    let text='';
    await readBody(response,activity,part=>{
      text+=part.slice(0,limit-text.length);
      return text.length>=limit;
    });
    return text;
  }
  export async function errorDetail(response:Response, activity:Activity, config:Config) {
    const text=await responseText(response,activity,8192);
    let message='';
    try {
      const data=obj(JSON.parse(text)), error=obj(data.error);
      message=str(data.error) || str(error.message) || str(data.message);
      if (typeof error.param==='string') message=[message,error.param].filter(Boolean).join(' ');
      if (config.protocol==='gemini' && [400,422].includes(response.status)) {
        for (const detail of list(error.details)) {
          for (const row of list(obj(detail).fieldViolations)) {
            const violation=obj(row);
            message=[message,str(violation.field),str(violation.description)].filter(Boolean).join(' ');
          }
        }
      }
      if (error.code) message=message ? message+' ('+String(error.code)+')' : String(error.code);
    } catch { /* Some local servers return a plain-text explanation. */ }
    return cleanError(message || text.trim() || response.statusText,config);
  }

  type TokenUsage = {inputTokens?:number; outputTokens?:number; cachedInputTokens?:number; cacheWriteTokens?:number};
  interface StreamRecord {
    output:string; reasoning:string; phase:string; usage?:unknown; usageStats?:TokenUsage; stopReason?:string;
  }
  function count(...values:unknown[]) {
    return values.find((item):item is number=>typeof item==='number' && Number.isSafeInteger(item) && item>=0);
  }
  // Keep the provider payload for compatibility. Only measured, nonnegative
  // counters enter the portable summary; missing cache data is not a zero hit.
  export function normalizeUsage(value:unknown):TokenUsage {
    const data=obj(value), raw=obj(data.usageMetadata ?? data.usage ?? data);
    const tokens=obj(raw.tokens), billed=obj(raw.billed_units);
    const cachedInputTokens=count(raw.cachedInputTokens,obj(raw.prompt_tokens_details).cached_tokens,
      obj(raw.input_tokens_details).cached_tokens,raw.prompt_cache_hit_tokens,raw.cache_read_input_tokens,raw.cachedContentTokenCount);
    const cacheWriteTokens=count(raw.cacheWriteTokens,raw.cache_creation_input_tokens);
    let inputTokens=count(raw.inputTokens,raw.prompt_tokens,raw.promptTokenCount,raw.input_tokens,tokens.input_tokens,billed.input_tokens);
    let outputTokens=count(raw.outputTokens,raw.completion_tokens,raw.candidatesTokenCount,raw.output_tokens,tokens.output_tokens,billed.output_tokens);
    // Claude's input_tokens excludes reads and cache creation. Other
    // protocols already count the cached subset in the prompt total.
    if (count(raw.input_tokens)!==undefined && raw.inputTokens===undefined &&
        (raw.cache_read_input_tokens!==undefined || raw.cache_creation_input_tokens!==undefined))
      inputTokens=count(inputTokens!+(cachedInputTokens ?? 0)+(cacheWriteTokens ?? 0));
    const misses=count(raw.prompt_cache_miss_tokens);
    if (inputTokens===undefined && cachedInputTokens!==undefined && misses!==undefined) inputTokens=count(cachedInputTokens+misses);
    if (raw.outputTokens===undefined) {
      const thoughts=count(raw.thoughtsTokenCount), total=count(raw.totalTokenCount,raw.total_tokens);
      if (thoughts!==undefined && raw.completion_tokens===undefined && raw.output_tokens===undefined) {
        // Gemini reports thoughts separately, sometimes without any candidates.
        // Some gateways already fold them into the candidate count.
        const candidates=count(raw.candidatesTokenCount);
        const included=candidates!==undefined && inputTokens!==undefined && total===inputTokens+candidates && thoughts>0;
        outputTokens=included ? candidates : count((candidates ?? 0)+thoughts);
      } else {
        // Chat and Responses normally include reasoning. Only add it when
        // the reported output cannot contain it or the total proves a gap.
        const reasoning=count(obj(raw.completion_tokens_details).reasoning_tokens,
          obj(raw.output_tokens_details).reasoning_tokens,raw.reasoning_tokens,thoughts);
        if (outputTokens===undefined) outputTokens=reasoning;
        else if (reasoning!==undefined && reasoning>0 && (outputTokens<reasoning ||
            (inputTokens!==undefined && total===inputTokens+outputTokens+reasoning)))
          outputTokens=count(outputTokens+reasoning);
      }
    }
    return {...(inputTokens!==undefined && {inputTokens}),...(outputTokens!==undefined && {outputTokens}),
      ...(cachedInputTokens!==undefined && {cachedInputTokens}),...(cacheWriteTokens!==undefined && {cacheWriteTokens})};
  }
  // SSE usage is cumulative. Later frames can report only output or more
  // detail on the same counters. Never sum duplicate frames.
  function mergeUsage(record:StreamRecord,value:unknown) {
    if (!isObject(value)) return;
    const prior=obj(record.usage);
    const merged:Dict=record.usage ? {...prior} : value;
    if (record.usage) for (const [key,item] of Object.entries(value)) {
      if (item==null) continue;
      if (key==='__proto__') continue;
      merged[key]=isObject(item) && isObject(prior[key]) ? {...prior[key],...item} : item;
    }
    record.usage=merged;
    const stats=normalizeUsage(merged);
    if (Object.keys(stats).length) record.usageStats=stats;
  }
  const truncated='模型输出被截断或未完成，原稿已保留。请缩小范围后重试。';
  const interrupted='连接在输出完成前中断，原稿已保留。';
  const notFinished='模型输出未完成，原稿已保留。';
  const noOutput='模型没有返回正文，原稿已保留。';
  const safetyBlocked='模型服务商已因安全策略拦截本次请求，原稿已保留。请调整措辞或更换模型后重试。';
  const invalidJson=()=>fail('protocol-error',tr('接口未返回完整的 JSON 响应。'));
  const blocked=(message=safetyBlocked)=>Object.assign(new Error(tr(message)),{code:'safety-blocked'});
  function parseJson(text:string):unknown {
    try { return JSON.parse(text); } catch { throw invalidJson(); }
  }
  function frame(value:unknown):Dict {
    if (!isObject(value)) throw invalidJson();
    if (value.error || value.type==='error' || value.type==='response.failed') {
      throw new Error(str(value.error) || str(obj(value.error).message) || str(value.message) ||
        str(obj(obj(value.response).error).message) || tr(notFinished));
    }
    return value;
  }
  // Capture the terminal metadata before inspecting a message or a refusal.
  // Length checks still run after the payload so a usable prefix survives.
  function captureStop(data:Dict, protocol:WireProtocol, record:StreamRecord) {
    const reason=protocol==='responses' ? str(obj(obj(data.response).incomplete_details).reason) || str(obj(data.incomplete_details).reason)
      : protocol==='chat' ? str(obj(list(data.choices)[0]).finish_reason) : '';
    if (reason) record.stopReason=reason;
  }
  function checkCompletion(data:Dict, protocol:WireProtocol, record:StreamRecord, unfinished=false) {
    if (record.stopReason==='content_filter') throw blocked();
    if (protocol==='responses') {
      if (unfinished || (data.status && data.status!=='completed') ||
          list(data.output).some(item=>['incomplete','failed'].includes(str(obj(item).status)))) throw incomplete(notFinished);
    } else {
      const finish=obj(list(data.choices)[0]).finish_reason;
      if (finish && finish!=='stop') throw incomplete(truncated);
    }
  }
  function chatPart(message:Dict) {
    const content=message.content;
    const refusal=list(content).map(obj).find(part=>part.type==='refusal');
    if (message.refusal || refusal) throw blocked(piece(message.refusal || refusal?.refusal) || safetyBlocked);
    const hidden=list(content).filter(part=>/^(reasoning|thinking)/.test(str(obj(part).type)));
    const visible=hidden.length ? list(content).filter(part=>!hidden.includes(part)) : content;
    return {text:piece(visible),reasoning:piece(message.reasoning_content) || piece(message.reasoning) ||
      piece(hidden.map(part=>obj(part).text || obj(part).thinking))};
  }
  function responseParts(data:Dict) {
    const output=list(data.output).map(obj);
    const messages=output.filter(item=>item.type==='message' && (!item.role || item.role==='assistant'));
    const refusal=messages.flatMap(item=>list(item.content)).map(obj).find(part=>part.type==='refusal');
    if (refusal) throw blocked(str(refusal.refusal) || safetyBlocked);
    return {
      text:piece(data.output_text) || messages.map(item=>piece(list(item.content).filter(part=>
        obj(part).type==='output_text' || obj(part).type==='text'))).join('\n'),
      reasoning:output.filter(item=>item.type==='reasoning').map(item=>piece(item.summary) || piece(item.content)).filter(Boolean).join('\n'),
    };
  }
  function append(record:StreamRecord, text:string, thought=false) {
    if (!text) return;
    if (thought) { record.reasoning+=text; record.phase='reasoning'; }
    else { record.output+=text; record.phase='writing'; }
  }
  function anthropicStop(reason:unknown, record:StreamRecord) {
    record.stopReason=str(reason);
    if (reason==='refusal') throw blocked('Claude 已因内容限制拦截本次请求，原稿已保留。');
    if (reason!=='end_turn' && reason!=='stop_sequence') throw incomplete(truncated);
  }
  function anthropicBlock(block:Dict, record:StreamRecord) {
    if (block.type==='text_delta' || block.type==='text') append(record,str(block.text));
    if (block.type==='thinking_delta' || block.type==='thinking') append(record,str(block.thinking),true);
  }
  const geminiBlocks=new Set(['SAFETY','PROHIBITED_CONTENT','BLOCKLIST','RECITATION','SPII','IMAGE_SAFETY','IMAGE_PROHIBITED_CONTENT','IMAGE_RECITATION']);
  function receiveGemini(data:Dict, record:StreamRecord) {
    const candidate=obj(list(data.candidates)[0]), finish=str(candidate.finishReason);
    if (finish) record.stopReason=finish;
    mergeUsage(record,data.usageMetadata);
    const block=str(obj(data.promptFeedback).blockReason);
    if ((block && block!=='BLOCK_REASON_UNSPECIFIED') || geminiBlocks.has(finish)) {
      if (block && !record.stopReason) record.stopReason=block;
      throw blocked('Gemini 已因内容限制拦截本次请求，原稿已保留。');
    }
    const parts:unknown=obj(candidate.content).parts ?? [];
    if (!Array.isArray(parts)) throw invalidJson();
    for (const part of parts.map(obj)) append(record,str(part.text),part.thought===true);
    if (finish && finish!=='STOP' && finish!=='FINISH_REASON_UNSPECIFIED') throw incomplete(truncated);
    return finish==='STOP';
  }
  function cohereStop(data:Dict, record:StreamRecord) {
    const reason=str(data.finish_reason).toUpperCase();
    record.stopReason=reason;
    mergeUsage(record,data.usage);
    if (['TOXIC','SAFETY','CONTENT_FILTER'].includes(reason)) throw blocked();
    if (reason!=='COMPLETE' && reason!=='STOP_SEQUENCE') throw incomplete(truncated);
  }
  function cohereContent(content:unknown, record:StreamRecord) {
    for (const item of Array.isArray(content) ? content : [content]) {
      const block=obj(item);
      if (block.type==='thinking') append(record,str(block.thinking) || piece(item),true);
      else {
        append(record,str(block.thinking),true);
        append(record,piece(item));
      }
    }
  }
  function receiveCohere(value:Dict, record:StreamRecord) {
    const delta=obj(value.delta);
    if (value.type==='content-delta' || value.type==='content-start')
      cohereContent(obj(delta.message).content,record);
    if (value.type!=='message-end') return false;
    cohereStop({...value,...delta},record);
    return true;
  }
  function receiveJson(payload:unknown, protocol:WireProtocol, record:StreamRecord) {
    if (protocol==='gemini') {
      let stopped=false;
      for (const item of Array.isArray(payload)?payload:[payload]) if (receiveGemini(frame(item),record)) stopped=true;
      if (!stopped) throw incomplete(truncated);
      return;
    }
    const data=frame(payload);
    captureStop(data,protocol,record);
    if (protocol!=='cohere') mergeUsage(record,data.usage);
    if (protocol==='anthropic') {
      if (!Array.isArray(data.content)) throw invalidJson();
      for (const block of data.content) anthropicBlock(obj(block),record);
      anthropicStop(data.stop_reason,record);
    } else if (protocol==='cohere') {
      const message=obj(data.message);
      if (!Array.isArray(message.content) && typeof message.content!=='string') throw fail('protocol-error');
      cohereContent(message.content,record);
      cohereStop(data,record);
    } else {
      if (protocol==='chat' && !Array.isArray(data.choices)) throw fail('protocol-error');
      if (protocol==='responses' && !data.output_text && !data.output && !data.status && !record.stopReason) throw fail('protocol-error');
      const parts=protocol==='responses' ? responseParts(data) : chatPart(obj(obj(list(data.choices)[0]).message));
      record.output=parts.text;
      record.reasoning=parts.reasoning || piece(data.reasoning_content);
      checkCompletion(data,protocol,record);
    }
  }
  // Responses repeats deltas as content, item and final snapshots. Replace only
  // the reported position, including when an item spans several UTF-8 reads.
  function responseStream(record:StreamRecord) {
    const output=new Map<number,Map<number,string>>();
    let unfinished=false;
    function update(row:unknown, column:unknown, text:unknown, append=false) {
      if (typeof text!=='string') return;
      const i=tokenLimit(row), j=tokenLimit(column);
      const parts=output.get(i) ?? new Map<number,string>();
      output.set(i,parts);
      parts.set(j,(append ? parts.get(j) || '' : '')+text);
    }
    const ordered=<T>(parts:Map<number,T>)=>Array.from(parts).sort(([a],[b])=>a-b).map(([,value])=>value);
    return (value:Dict)=>{
      const type=str(value.type), item=obj(value.item);
      if (type==='response.refusal.delta' || type==='response.refusal.done')
        throw blocked(str(value.delta) || str(value.refusal) || safetyBlocked);
      if (type==='response.reasoning_summary_text.delta' || type==='response.reasoning_text.delta')
        append(record,str(value.delta),true);
      if (type==='response.output_text.delta' || type==='response.output_text.done') {
        const delta=type.endsWith('.delta');
        update(value.output_index,value.content_index,delta?value.delta:value.text,delta);
      } else if (type==='response.content_part.done' || type==='response.output_item.done') {
        if (value.item && (item.type!=='message' || (item.role && item.role!=='assistant'))) return false;
        const parts=item.content ? list(item.content) : [value.part];
        parts.map(obj).forEach((part,index)=>{
          if (part.type==='refusal') throw blocked(str(part.refusal) || safetyBlocked);
          if (part.type==='output_text' || part.type==='text')
            update(value.output_index,value.item?index:value.content_index,part.text);
        });
        if (item.status==='incomplete' || item.status==='failed') unfinished=true;
      } else if (type==='response.completed' || type==='response.incomplete') {
        const final=obj(value.response);
        const snapshot=responseParts(final);
        if (snapshot.text) record.output=snapshot.text;
        if (snapshot.reasoning) record.reasoning=snapshot.reasoning;
        mergeUsage(record,final.usage);
        const incompleteEvent=unfinished || type==='response.incomplete';
        checkCompletion(incompleteEvent ? final : frame(value.response),'responses',record,incompleteEvent);
        return true;
      } else return false;
      record.output=ordered(output).map(item=>ordered(item).join('')).join('\n');
      if (record.output) record.phase='writing';
      return false;
    };
  }
  export const isLengthStop=(reason:unknown)=>/^(?:length|max_(?:output_)?tokens)$/i.test(str(reason));
  function chatUsage(value:Dict, record:StreamRecord) {
    if (value.prompt_eval_count!=null || value.eval_count!=null)
      mergeUsage(record,{prompt_tokens:value.prompt_eval_count,completion_tokens:value.eval_count});
    mergeUsage(record,value.usage);
  }
  function chatStream(value:Dict, record:StreamRecord) {
    const choice=obj(list(value.choices)[0]), delta=chatPart(obj(choice.delta));
    append(record,delta.reasoning,true);
    append(record,delta.text);
    // Also support native Ollama NDJSON, where "message" is incremental.
    if (isObject(value.message) || typeof value.response==='string' || value.done===true) {
      append(record,str(obj(value.message).thinking),true);
      append(record,piece(value.message) || str(value.response));
      if (value.done && str(value.done_reason)) record.stopReason=str(value.done_reason);
    }
    if (choice.message) {
      const snapshot=chatPart(obj(choice.message));
      if (snapshot.text) record.output=snapshot.text;
      if (snapshot.reasoning) record.reasoning=snapshot.reasoning;
    }
    chatUsage(value,record);
    if (value.done && value.done_reason && value.done_reason!=='stop') throw incomplete(truncated);
    checkCompletion(value,'chat',record);
    return !!choice.finish_reason || value.done===true;
  }

  export async function streamResult(response:Response, protocol:WireProtocol, record:StreamRecord, activity:Activity) {
    const mime=(response.headers.get('content-type') || '').toLowerCase();
    const ndjson=/\b(?:x-)?(?:ndjson|jsonl)\b/.test(mime);
    if (!ndjson && !mime.includes('text/event-stream')) {
      receiveJson(parseJson(await responseText(response,activity)),protocol,record);
      return {text:record.output,reasoning:record.reasoning};
    }
    const responses=responseStream(record);
    let finished=false, choiceFinished=false, chatStopped=false, trailerExpired=false;
    let refusal:unknown, truncation:unknown;
    function receive(raw:string, type:string) {
      if (type==='error' && (!raw || raw==='[DONE]')) throw new Error(tr(notFinished));
      if (!raw) return;
      if (raw==='[DONE]') {
        if (protocol==='chat' || (protocol==='gemini' && choiceFinished)) finished=true;
        return;
      }
      let data:unknown;
      try { data=parseJson(raw); }
      catch (error) {
        // Only the optional accounting frame may be cut short by our own deadline.
        // Natural EOF, provider errors and partial content still fail closed.
        if (trailerExpired && chatStopped && (!type || type==='message' || type==='usage') &&
            (/"usage"\s*:|"choices"\s*:\s*\[\s*\]/.test(raw) || (type==='usage' && raw.startsWith('{'))) &&
            !/"(?:error|finish_reason|delta|message|type)"\s*:|"choices"\s*:\s*\[\s*\{/.test(raw)) return;
        throw error;
      }
      if (type && isObject(data) && (!data.type || type==='error')) data.type=type;
      const value=frame(data);
      if (truncation) { chatUsage(value,record); return; }
      captureStop(value,protocol,record);
      if (refusal) {
        if (record.stopReason) throw refusal;
        return;
      }
      if (chatStopped && obj(value.usage).error) frame(obj(value.usage));
      if (protocol==='gemini') choiceFinished=receiveGemini(value,record) || choiceFinished;
      else if (protocol==='cohere') finished=receiveCohere(value,record);
      else if (protocol==='anthropic') {
        if (value.type==='content_block_delta') anthropicBlock(obj(value.delta),record);
        if (value.type==='content_block_start') anthropicBlock(obj(value.content_block),record);
        if (value.type==='message_start') mergeUsage(record,obj(value.message).usage);
        mergeUsage(record,value.usage);
        if (value.type==='message_delta') {
          const reason=obj(value.delta).stop_reason;
          if (reason) anthropicStop(reason,record);
        }
        if (value.type==='message_stop') finished=true;
      } else {
        try {
          if (protocol==='chat') {
            choiceFinished=chatStream(value,record) || choiceFinished;
            if (obj(list(value.choices)[0]).finish_reason==='stop' && record.output.trim()) chatStopped=true;
            if (ndjson && value.done===true) finished=true;
          } else finished=responses(value);
        } catch (error) {
          // A length finish still has a billable usage trailer. Freeze the
          // answer and stop reason while the usual trailer deadline runs.
          if (protocol==='chat' && obj(error).code==='incomplete-output' && isLengthStop(record.stopReason)) {
            truncation=error; choiceFinished=true;
            return;
          }
          // A separate refusal delta may precede the reason. Only wait for
          // metadata within the normal trailer timeout, never accept more text.
          if (record.stopReason || obj(error).code!=='safety-blocked') throw error;
          refusal=error;
        }
      }
    }
    let buffer='', skipLF=false, scanned=0, eventName='';
    const eventData:string[]=[];
    function line(value:string) {
      if (ndjson) receive(value.trim(),'');
      else if (value==='') {
        receive(eventData.join('\n').trim(),eventName);
        eventData.length=0;
        eventName='';
      } else if (value.startsWith('data:')) eventData.push(value.slice(5).replace(/^ /,''));
      else if (value.startsWith('event:')) eventName=value.slice(6).trim();
    }
    // A CR/LF pair may straddle reads, and one SSE event can have multiple data lines.
    await readBody(response,activity,(part,eof,endRead)=>{
      if (trailerExpired && !eof) return false;
      const waiting=choiceFinished || !!refusal;
      let payload=false;
      if (skipLF && part) { if (part[0]==='\n') part=part.slice(1); skipLF=false; }
      buffer+=part;
      let start=0;
      for (let i=scanned;i<buffer.length;i++) {
        if (buffer[i]!=='\n' && buffer[i]!=='\r') {
          // Count only new nonblank payload characters, even before the line
          // ends. A split SSE prefix, comments and field headers do not count.
          if (waiting && !payload && (ndjson || (i>=start+5 && buffer.startsWith('data:',start))) &&
              /\S/.test(buffer[i]!)) payload=true;
          continue;
        }
        line(buffer.slice(start,i));
        if (finished) return true;
        if (buffer[i]==='\r') {
          if (buffer[i+1]==='\n') i++;
          else if (i+1===buffer.length) skipLF=true;
        }
        start=i+1;
      }
      buffer=buffer.slice(start);
      scanned=buffer.length;
      if (eof && !finished) { if (buffer) line(buffer); if (!finished) line(''); }
      if (!eof && !finished) {
        if (payload) activity.trailerProgress?.();
        if (!waiting && (choiceFinished || refusal)) activity.waitForTrailer?.(()=>{
          trailerExpired=true;
          endRead();
        });
      }
      return finished;
    },interrupted).catch(error=>{throw !activity.signal.aborted && (refusal || truncation) || error;});
    activity.signal.throwIfAborted();
    if (refusal || truncation) throw refusal || truncation;
    if (!finished && !choiceFinished) throw incomplete(interrupted);
    return {text:record.output,reasoning:record.reasoning};
  }
}
