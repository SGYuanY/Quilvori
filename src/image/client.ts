/// <reference lib="dom" />
// This namespace stays private to the image-studio bundle. No configuration or
// image request passes through the text-model registry or its task archive.
namespace ImagePrivate {
  type Failure = {ok:false;code:string};
  type Event = {type:'headers';status:number;headers?:Record<string,string>}|{type:'chunk';bytes:Uint8Array};
  export interface Desktop {
    sealModelKey(id:string,value:string):Promise<string>;
    openModelKey(id:string,value:string):Promise<string>;
    modelRequest(payload:Record<string,unknown>,event:(e:Event)=>void):Promise<{ok:true}|Failure>;
    cancelModelRequest(id:string):Promise<unknown>;
    vertexAccessToken(payload:{requestId:string;serviceAccount:string}):Promise<{
      ok:true;accessToken:string;projectId:string
    }|Failure>;
  }
  export const host=globalThis as typeof globalThis & {
    nijanDesktop?:Desktop;
    TALibraryDB?:{identity():string;assertCurrent?():Promise<unknown>;database?():IDBDatabase|undefined};
    TAStore?:{KEY:string;databaseMarker:string};
    TAImageStudioPanel?:{close():void};
    TAImageExpressionPanel?:{close():void};
    TAThemeWorkshop?:{reset():void};
    NIJANModel?:{load?():Partial<TAImageProviders.Config>;ready?:Promise<unknown>};
    TAI18n?:{t(key:string,variables?:Record<string,unknown>):string};
    TASystemMessages?:{authored(text:string,keys:string[]):string};
    TAPortraitImage?:{
      readable(source:string,fallback?:undefined,signal?:AbortSignal):Promise<boolean>;
      read(source:string):Promise<{png:Uint8Array}>;
    };
  };
  export type Config=TAImageProviders.Config;
  export type Params=TAImageProviders.Params;
  export type Output={dataUrl:string;name:string;bytes:number;width:number;height:number;
    model:string;providerId:string;seed?:number;seedSource:'actual'|'requested'|'unknown';params:Omit<Params,'references'>};
  export const owners=new WeakMap<object,string>();
  export const decoded=new WeakMap<object,Awaited<ReturnType<typeof raster>>>();
  export const tasks=new Set<AbortController>();
  export const galleryTasks=new Set<AbortController>();
  let libraryEpoch=0,galleryEpoch=0;
  export const identity=()=>host.TALibraryDB?.identity() ?? '';
  export const scope=()=>JSON.stringify([identity(),libraryEpoch]);
  export const galleryScope=()=>JSON.stringify([scope(),galleryEpoch]);
  export function invalidate(library:boolean,reason='cancelled') {
    if(library)++libraryEpoch;
    ++galleryEpoch;
    for(const task of library?tasks:galleryTasks)task.abort(failure(reason));
  }
  // The JavaScript identity in another window does not move when the durable
  // head is replaced. A normal edit changes its sequence but keeps its owner.
  async function committedOwner(owner:string) {
    const db=host.TALibraryDB?.database?.();
    if(db)return new Promise<string|null>((resolve,reject)=>{
      const tx=db.transaction('library'),req=tx.objectStore('library').get('current');
      tx.oncomplete=()=>resolve(req.result?.identity ?? (req.result?'prior-'+req.result.seq:null));
      tx.onabort=()=>reject(tx.error);
    });
    if(host.TAStore?.KEY && host.localStorage && String(owner).startsWith('legacy-')){
      if(localStorage.getItem(host.TAStore.databaseMarker)==='1')return null;
      const raw=localStorage.getItem(host.TAStore.KEY);
      if(raw===null)return owner;
      const mark=JSON.parse(raw)?.__quilvoriLocalStorage;
      return mark?.format==='quilvori-local-v1'?mark.id:'legacy-prior';
    }
    await host.TALibraryDB?.assertCurrent?.();
    return identity();
  }
  export async function assertLibrary(owner:string) {
    if(owner!==identity())throw failure('library-changed');
    let latest:string|null;
    try{latest=await committedOwner(owner);}
    catch{throw failure('library-revision');}
    if(owner!==identity())throw failure('library-changed');
    if(latest!==owner){
      invalidate(true,'library-changed');
      host.TAImageStudioPanel?.close();
      host.TAImageExpressionPanel?.close();
      host.document?.querySelector<HTMLDialogElement>('dialog[data-image-crop][open]')?.close();
      host.TAThemeWorkshop?.reset();
      throw failure('library-changed');
    }
  }
  export async function current(owner:string) {
    if(owner!==identity())throw failure('library-changed');
    try{await host.TALibraryDB?.assertCurrent?.();}
    catch{
      if(!host.TALibraryDB?.database?.() && !host.TAStore?.KEY)throw failure('library-changed');
      await assertLibrary(owner);
      throw failure('library-revision');
    }
    if(owner!==identity())throw failure('library-changed');
  }
  // Web Locks and IndexedDB may outlive a task. Always observe their eventual
  // completion, but never let a late resolution resume a stopped request.
  export function wait<T>(promise:Promise<T>,signal?:AbortSignal):Promise<T> {
    if(!signal)return promise;
    return new Promise<T>((resolve,reject)=>{
      const stop=()=>reject(signal.reason);
      if(signal.aborted)stop();else signal.addEventListener('abort',stop,{once:true});
      promise.then(resolve,reject).finally(()=>signal.removeEventListener('abort',stop));
    });
  }
  export const failure=(code:string)=>Object.assign(new Error(code),{code});
  const known=new Set(['invalid-url','invalid-header','invalid-provider','invalid-key','invalid-service-account',
    'desktop-required','invalid-vertex','no-model','invalid-params','invalid-reference','unsupported-reference','invalid-workflow',
    'invalid-image','unsafe-url','invalid-zip','too-large','safety-blocked','quota','auth-failed',
    'protocol-error','request-failed','timeout','redirect','network','cancelled','response-limit',
    'browser-url','library-changed','profile-invalid','profile-changed','credential-unavailable',
    'gallery-storage','gallery-limit','gallery-changed','prompt-empty','prompt-failed',
    'unsafe-input','connection-changed','library-revision']);
  // Exceptions may contain an echoed authorization header or service account.
  // Forward only application-defined diagnostics and bounded delays.
  export function safeError(error:unknown,fallback='network'):ReturnType<typeof failure> & {retryAfterMs?:number} {
    const {code,retryAfterMs}=(error ?? {}) as {code?:string;retryAfterMs?:number};
    const diagnostic=failure(code && known.has(code)?code:fallback);
    if(code===diagnostic.code && typeof retryAfterMs==='number' && Number.isSafeInteger(retryAfterMs) &&
        retryAfterMs>=0 && retryAfterMs<=60000)
      Object.assign(diagnostic,{retryAfterMs});
    return diagnostic;
  }
  export function id() {
    if(host.crypto?.randomUUID)return host.crypto.randomUUID();
    if(!host.crypto?.getRandomValues)throw failure('credential-unavailable');
    return Array.from(host.crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
  }
  export function bytes(value:string) {
    const arrays=Uint8Array as Uint8ArrayConstructor & {fromBase64?(s:string):Uint8Array<ArrayBuffer>};
    if(arrays.fromBase64)return arrays.fromBase64(value);
    const bin=atob(value),data=new Uint8Array(bin.length);
    for(let i=0;i<bin.length;i++)data[i]=bin.charCodeAt(i);
    return data;
  }
  export function safeText(value:unknown,keys=TAImageClient.secrets()):string {
    if(typeof value!=='string')return '';
    if(TAImageProviders.credentialText(value))return '[redacted]';
    const long=keys.filter(key=>key.length>=8);
    let text=host.TASystemMessages?.authored?.(value,long) ??
      long.reduce((out,key)=>out.split(key).join('[redacted]'),value);
    for(const key of keys){
      if(!key || key.length>=8 || !text.includes(key))continue;
      const literal=key.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
      // Multi-character ASCII headers can touch CJK text without a space.
      // Preserve other words, decimals, model slugs and endpoint segments.
      const letters=key.length>1 && /^[\x20-\x7e]+$/.test(key)?'\\p{Script=Latin}':'\\p{L}';
      const word='['+letters+'\\p{N}\\p{M}_/-]';
      text=text.replace(new RegExp('(?<!'+word+'|\\.)(?:'+literal+')(?!'+word+'|\\.'+word+')','gu'),'[redacted]');
    }
    return text;
  }
  // A placeholder credential such as "a" or "key" is also a common URL
  // segment, model path or workflow property. Do not rewrite those structures.
  export function publicText(value:unknown,keys:string[]) {
    if(typeof value!=='string')return '';
    if(keys.some(key=>value===key || key.length>=8 && value.includes(key)) ||
      /-----BEGIN [^-]*PRIVATE KEY-----|["'](?:private_key|api[-_]?key|access_token|authorization)["']\s*:/i.test(value))
      return '[redacted]';
    return value;
  }
  export function parameters(p:Params,keys:string[]) {
    const {width,height,steps,cfg,count,seed,transparent,strength,fidelity,noise,referenceMode}=p;
    return {prompt:safeText(p.prompt,keys),negativePrompt:safeText(p.negativePrompt,keys),width,height,steps,cfg,count,
      ...(seed===undefined?{}:{seed}),
      transparent,strength,fidelity,noise,referenceMode,sampler:publicText(p.sampler,keys),
      aspectRatio:p.aspectRatio,imageSize:p.imageSize};
  }
  export const imageLimit=TAImageZip.maxFileBytes;
  function dimensions(width:number,height:number) {
    if(!width || !height || width>8192 || height>8192 || width*height>32*1024*1024)throw failure('invalid-image');
  }
  // Reject implausible pixel allocations before invoking the browser decoder.
  function bounds(data:Uint8Array,type:string) {
    const view=new DataView(data.buffer,data.byteOffset,data.byteLength);
    if(type==='image/webp'){
      if(view.getUint32(4,true)+8!==data.length)throw failure('invalid-image');
      const chunk=String.fromCharCode(...data.subarray(12,16));
      if(chunk==='VP8 ')return dimensions(view.getUint16(26,true)&16383,view.getUint16(28,true)&16383);
      if(chunk==='VP8L'){
        const sizes=view.getUint32(21,true);
        return dimensions((sizes&16383)+1,((sizes>>>14)&16383)+1);
      }
      if(chunk==='VP8X' && !(view.getUint8(20)&2))
        return dimensions((view.getUint32(24,true)&0xffffff)+1,(view.getUint32(26,true)>>>8)+1);
    }else if(type==='image/jpeg' && view.getUint16(data.length-2)===0xffd9){
      for(let pos=2;pos<data.length && data[pos]===255;){
        while(data[pos]===255)pos++;
        const marker=view.getUint8(pos++),size=view.getUint16(pos);
        if(size<2 || pos+size>data.length || marker===0xda)break;
        if(marker>=0xc0 && marker<=0xcf && ![0xc4,0xc8,0xcc].includes(marker))
          return dimensions(view.getUint16(pos+5),view.getUint16(pos+3));
        pos+=size;
      }
    }
    throw failure('invalid-image');
  }
  // Reuse the portrait decoder, then retain only raster chunks. PNG metadata
  // can contain full character cards, Comfy workflows and provider responses.
  function cleanPng(png:Uint8Array,source='') {
    if(png.length>imageLimit)throw failure('too-large');
    const view=new DataView(png.buffer,png.byteOffset,png.byteLength),width=view.getUint32(16),height=view.getUint32(20);
    dimensions(width,height);
    const depth=view.getUint8(24),color=view.getUint8(25),chunks=[png.subarray(0,8)];
    const depths=color===0?[1,2,4,8,16]:color===3?[1,2,4,8]:[2,4,6].includes(color)?[8,16]:[];
    if(!depths.includes(depth))throw failure('invalid-image');
    let used=8,count=0,palette=0,transparent=false,pixels=false,ended=false;
    for(let offset=8;offset+12<=png.length;){
      const size=view.getUint32(offset),end=offset+size+12;
      if(end>png.length || ++count>8192)break;
      const type=String.fromCharCode(...png.subarray(offset+4,offset+8));
      if((count===1)!==(type==='IHDR') || type==='IHDR' && size!==13)break;
      if(type==='PLTE'){
        if(palette || transparent || pixels || color===0 || color===4 || !size || size%3 || size>768)break;
        palette=size/3;
        if(color===3 && palette>2**depth)break;
      }else if(type==='tRNS'){
        if(transparent || pixels || color===4 || color===6)break;
        if(color===3){
          if(!size || size>palette)break;
        }else{
          if(size!==(color===0?2:6))break;
          for(let i=0;i<size;i+=2)if(view.getUint16(offset+8+i)>=2**depth)throw failure('invalid-image');
        }
        transparent=true;
      }else if(type==='IDAT'){
        if(ended || color===3 && !palette)break;
        pixels=true;
      }else if(pixels)ended=true;
      // An optional suggested palette for truecolor images is not pixel data.
      if(['IHDR','IDAT','tRNS','IEND'].includes(type) || type==='PLTE' && color===3){
        chunks.push(png.subarray(offset,end));used+=end-offset;
      }
      if(type==='IEND'){
        if(!pixels || size || end!==png.length)break;
        if(used===png.length && source)return {dataUrl:source,width,height,bytes:used};
        const cleaned=new Uint8Array(used);
        let position=0;
        for(const chunk of chunks){cleaned.set(chunk,position);position+=chunk.length;}
        return {dataUrl:TAImageAdapters.dataUrl(cleaned),width,height,bytes:used};
      }
      offset=end;
    }
    throw failure('invalid-image');
  }
  export async function raster(source:string,signal?:AbortSignal) {
    const decoder=host.TAPortraitImage;
    try{
      if(!decoder || !/^data:image\/(?:png|webp|jpeg);base64,/.test(source))throw failure('invalid-image');
      if(source.length>Math.ceil(imageLimit/3)*4+32)throw failure('too-large');
      const raw=bytes(source.slice(source.indexOf(',')+1)),type=TAImageZip.imageType(raw);
      if(raw.length>imageLimit)throw failure('too-large');
      if(!type || !source.startsWith('data:'+type+';'))throw failure('invalid-image');
      const clean=type==='image/png'?cleanPng(raw,source):null;
      if(!clean)bounds(raw,type);
      if(!await decoder.readable(source,undefined,signal))throw failure('invalid-image');
      const result=clean || cleanPng((await decoder.read(source)).png);
      if(result.dataUrl!==source && !await decoder.readable(result.dataUrl,undefined,signal))throw failure('invalid-image');
      return result;
    }catch(error){throw safeError(error,'invalid-image');}
  }
}

const TAImageClient=(()=>{
  type Config=ImagePrivate.Config;
  type Params=ImagePrivate.Params;
  type Request=TAImageAdapters.Request;
  type Profile={id:string;name:string;config:Config};
  type Credentials=Partial<Config>;
  type Options={profileId?:string;revision?:string;credentials?:Credentials;batch?:boolean;
    clearSecrets?:boolean;signal?:AbortSignal;timeoutMs?:number};
  type Stored={id:string;revision:string;parts:string[];iv?:string};
  type Stamp={owner:string;profile?:Stored;gallery?:string};
  type Check=()=>Promise<void>;
  const {host,failure,safeError,id,safeText,wait,assertLibrary}=ImagePrivate;
  const key='nijan-image-model';
  const storage=host.nijanDesktop?'desktop':'web';
  const encoder=()=>new TextEncoder();
  let rows:Profile[]=[],stored:Stored[]=[],selected='',source:string|null=null,locked=false;
  const running=new Map<AbortController,{keys:string[];stamp:Stamp}>();
  const stamps=new WeakMap<object,Stamp>();
  function secretValues(config:Credentials={}) {
    const values=[config.key,config.vertexProxyKey,config.vertexServiceAccount,
      ...(Array.isArray(config.customHeaders)?config.customHeaders.map(row=>row?.value):[])];
    if(config.vertexServiceAccount)try{
      const account=JSON.parse(config.vertexServiceAccount);
      values.push(account.private_key,account.private_key_id,account.client_email);
    }catch{/* Malformed credentials still need masking as a whole. */}
    return values.flatMap(value=>typeof value==='string' && value.trim()?[value,value.trim()]:[]);
  }
  function secrets(credentials?:Credentials,includeTextHeaders=true):string[]{
    const text=host.NIJANModel?.load?.();
    return [...new Set([...rows.flatMap(row=>secretValues(row.config)),...[...running.values()].flatMap(job=>job.keys),
      ...secretValues(credentials),...secretValues(includeTextHeaders?text:{...text,customHeaders:[]})])]
      .sort((a,b)=>b.length-a.length);
  }
  function assertSafe(text:string,credentials?:Credentials) {
    if(safeText(text,secrets(credentials))!==text)throw failure('unsafe-input');
  }
  function checkWorkflow(source:string,credentials?:Credentials) {
    const keys=secrets(credentials),long=keys.filter(key=>key.length>=8);
    TAImageAdapters.checkWorkflow(source,(value,structural)=>{
      // A node ID or a one-letter widget key can coincide with a local
      // placeholder. Free text must still reject the same value on its own.
      if(safeText(value,structural?long:keys)!==value)throw failure('unsafe-input');
    });
  }
  function view({id,name,config}:Profile,keys=secrets()) {
    const visible:Config={providerId:config.providerId,vertexAuthMode:config.vertexAuthMode};
    for(const field of ['model','baseUrl','vertexProxyUrl','vertexRegion','vertexProjectId','workflow'] as const)
      if(config[field]!==undefined)visible[field]=ImagePrivate.publicText(config[field],keys);
    if(config.bindings){
      visible.bindings={};
      for(const field of ['prompt','negative','seed','width','height','steps','cfg','count','image'] as const)
        if(config.bindings[field])visible.bindings[field]=ImagePrivate.publicText(config.bindings[field],keys);
    }
    return {id,revision:stored.find(row=>row.id===id)?.revision,name:ImagePrivate.publicText(name,keys),
      config:visible,hasKey:!!config.key,hasProxyKey:!!config.vertexProxyKey,
      hasAccount:!!config.vertexServiceAccount,hasHeaders:!!config.customHeaders?.length};
  }
  function profiles(){
    const keys=secrets();
    return rows.map(row=>view(row,keys));
  }
  function active(){
    const row=rows.find(p=>p.id===selected);
    return row?view(row):null;
  }

  // A dedicated origin-scoped key is created atomically. It can be used by
  // WebCrypto but its bytes are never exported or stored in localStorage.
  async function browserKey(create:boolean) {
    if(!host.crypto?.subtle || !host.indexedDB)throw failure('credential-unavailable');
    const generated=create?await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']):null;
    const db=await new Promise<IDBDatabase>((resolve,reject)=>{
      const req=indexedDB.open(key,1);
      req.onupgradeneeded=()=>req.result.createObjectStore('keys');
      req.onsuccess=()=>resolve(req.result);
      req.onerror=()=>reject(req.error);
    });
    try{
      return await new Promise<CryptoKey>((resolve,reject)=>{
        const tx=db.transaction('keys',create?'readwrite':'readonly'),store=tx.objectStore('keys');
        const req=store.get(key);
        let value:CryptoKey|undefined;
        req.onsuccess=()=>{
          value=req.result || generated;
          if(!req.result && generated)store.add(generated,key);
        };
        tx.oncomplete=()=>value && !value.extractable && value.algorithm.name==='AES-GCM'
          ? resolve(value):reject(failure('credential-unavailable'));
        tx.onabort=()=>reject(tx.error);
      });
    }finally{db.close();}
  }
  function base64(bytes:Uint8Array) {
    let bin='';
    for(let i=0;i<bytes.length;i+=32768)bin+=String.fromCharCode(...bytes.subarray(i,i+32768));
    return btoa(bin);
  }
  const binding=(row:Stored)=>[key,row.id,row.revision].join('/');
  // Encrypt the endpoint and workflow alongside the credentials. Editing the
  // storage record cannot silently redirect a previously saved bearer token.
  async function seal(profile:Profile):Promise<Stored> {
    const row:Stored={id:profile.id,revision:id(),parts:[]},plain=JSON.stringify(profile);
    if(plain.length>2*1024*1024)throw failure('profile-invalid');
    if(host.nijanDesktop){
      // Native sealModelKey accepts up to 65,536 UTF-16 code units per call.
      const count=Math.ceil(plain.length/60000);
      for(let i=0;i<count;i++)row.parts.push(await host.nijanDesktop.sealModelKey(
        binding(row)+'/'+count+'/'+i,plain.slice(i*60000,(i+1)*60000)));
    }else{
      const iv=crypto.getRandomValues(new Uint8Array(12)),enc=encoder(),aes=await browserKey(!stored.length);
      const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(binding(row))},aes,enc.encode(plain));
      row.iv=base64(iv);row.parts=[base64(new Uint8Array(cipher))];
    }
    return row;
  }
  async function open(row:Stored):Promise<Profile> {
    if(!/^[a-f0-9-]{32,36}$/.test(row.id) || !/^[a-f0-9-]{32,36}$/.test(row.revision) ||
      !Array.isArray(row.parts) || !row.parts.length || row.parts.length>36 || row.parts.some(p=>typeof p!=='string'))
      throw failure('credential-unavailable');
    let plain='';
    if(host.nijanDesktop && !row.iv){
      for(const [i,part] of row.parts.entries())
        plain+=await host.nijanDesktop.openModelKey(binding(row)+'/'+row.parts.length+'/'+i,part);
    }else if(!host.nijanDesktop && row.iv && row.parts.length===1){
      const aes=await browserKey(false);
      plain=new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:ImagePrivate.bytes(row.iv),
        additionalData:encoder().encode(binding(row))},aes,ImagePrivate.bytes(row.parts[0]!)));
    }
    const profile:Profile=JSON.parse(plain);
    if(profile.id!==row.id || !profile.config)throw failure('credential-unavailable');
    return profile;
  }
  async function reload() {
    try{
      for(let attempt=0;attempt<2;attempt++){
        const raw=host.localStorage?.getItem(key) ?? null;
        if(!locked && raw===source)return;
        const saved=raw===null?{version:1,profiles:[],active:''}:JSON.parse(raw);
        if(saved.version!==1 || !Array.isArray(saved.profiles) || saved.profiles.length>64)throw failure('profile-invalid');
        const opened:Profile[]=[];
        for(const row of saved.profiles){
          const profile=await open(row);
          if(typeof profile.name!=='string' || !TAImageProviders.getProvider(profile.config.providerId))
            throw failure('profile-invalid');
          TAImageProviders.validateHeaders(profile.config.customHeaders || []);
          opened.push(profile);
        }
        if(raw!==null && (new Set(opened.map(p=>p.id)).size!==opened.length || !opened.some(p=>p.id===saved.active)))
          throw failure('profile-invalid');
        if((host.localStorage?.getItem(key) ?? null)!==raw)continue;
        source=raw;stored=saved.profiles;selected=saved.active;rows=opened;locked=false;
        return;
      }
    }catch{/* Never expose partially opened profiles or replace damaged data. */}
    locked=true;source=null;stored=[];rows=[];selected='';
  }
  const ready=reload();
  let pending:Promise<unknown>=ready;
  function refresh() {
    const job=pending.then(reload);
    pending=job.catch(()=>{});
    return job;
  }
  function change<T>(action:()=>Promise<T>):Promise<T> {
    const job=pending.then(async()=>{
      if(locked)throw failure('credential-unavailable');
      try{return await (host.navigator?.locks?host.navigator.locks.request(key,action):action());}
      catch(error){throw safeError(error,'credential-unavailable');}
    });
    pending=job.catch(()=>{});
    return job;
  }
  function publish(next:Profile[],encrypted:Stored[],activeId:string) {
    if(localStorage.getItem(key)!==source)throw failure('profile-changed');
    const raw=next.length?JSON.stringify({version:1,active:activeId,profiles:encrypted}):null;
    if(raw===null)localStorage.removeItem(key);else localStorage.setItem(key,raw);
    source=raw;rows=next;stored=encrypted;selected=activeId;
    recheckProfiles();
  }
  function existing(profileId:string,revision?:string) {
    const row=rows.find(p=>p.id===profileId);
    if(!row || localStorage.getItem(key)!==source ||
        revision!==undefined && !stored.some(item=>item.id===profileId && item.revision===revision))
      throw failure('profile-changed');
    return row;
  }
  function resolve(input:Config,{profileId,clearSecrets,revision}:Options,generating=true):Config {
    const before=profileId?existing(profileId,revision).config:undefined;
    const config=structuredClone(input);
    config.customHeaders=TAImageProviders.validateHeaders(config.customHeaders ?? []);
    if(before && !clearSecrets && TAImageProviders.sameCredentialScope(before,config)){
      config.key ||= before.key;
      config.vertexProxyKey ||= before.vertexProxyKey;
      config.vertexServiceAccount ||= before.vertexServiceAccount;
      if(!config.customHeaders?.length)config.customHeaders=before.customHeaders;
    }
    TAImageProviders.validateConfig(config,generating);
    if(config.providerId==='comfyui' && config.workflow)checkWorkflow(config.workflow,config);
    const keys=secrets(config);
    for(const field of [config.baseUrl,config.vertexProxyUrl,config.model,config.workflow]){
      if(field!==undefined && ImagePrivate.publicText(field,keys)!==field)throw failure('profile-invalid');
    }
    return config;
  }
  function save(input:{id?:string;revision?:string;name:string;config:Config;clearSecrets?:boolean}) {
    return change(async()=>{
      const name=input.name?.trim();
      if(!name || name.length>128 || (!input.id && rows.length>=64))throw failure('profile-invalid');
      const config=resolve(input.config,{profileId:input.id,revision:input.revision,clearSecrets:input.clearSecrets});
      if(ImagePrivate.publicText(name,secrets(config))!==name)throw failure('profile-invalid');
      const row={id:input.id || id(),name,config},sealed=await seal(row);
      const replace=<T extends {id:string}>(all:T[],item:T)=>input.id?all.map(v=>v.id===item.id?item:v):[...all,item];
      publish(replace(rows,row),replace(stored,sealed),row.id);
      return view(row);
    });
  }
  const select=(profileId:string,revision?:string)=>change(async()=>{
    const row=existing(profileId,revision);
    publish(rows,stored,row.id);return view(row);
  });
  const remove=(profileId:string,revision?:string)=>change(async()=>{
    existing(profileId,revision);
    const next=rows.filter(p=>p.id!==profileId);
    publish(next,stored.filter(p=>p.id!==profileId),profileId===selected?next[0]?.id || '':selected);
    return active();
  });

  function assertProfile({profile}:Stamp) {
    if(!profile)return;
    try{
      const raw=localStorage.getItem(key);
      if(raw===source && stored.includes(profile))return;
      const saved=raw && JSON.parse(raw);
      if(saved?.version===1 && Array.isArray(saved.profiles) && saved.profiles.length<=64){
        const matching=saved.profiles.filter((row:Stored)=>row?.id===profile.id);
        if(matching.length===1 && matching[0].revision===profile.revision &&
            JSON.stringify(matching[0])===JSON.stringify(profile))return;
      }
    }catch{/* An unreadable grant cannot authorize another request. */}
    throw failure('profile-changed');
  }
  function assertResults(images:readonly object[]) {
    for(const image of images){
      const stamp=stamps.get(image),owner=ImagePrivate.owners.get(image);
      if(owner!==undefined && owner!==ImagePrivate.scope() ||
          stamp?.gallery!==undefined && stamp.gallery!==ImagePrivate.galleryScope())
        throw failure('library-changed');
      if(stamp)assertProfile(stamp);
    }
  }
  function recheckProfiles() {
    for(const [controller,job] of running){
      try{assertProfile(job.stamp);}catch(error){controller.abort(error);}
    }
  }
  function recheckLibrary() {
    const owner=ImagePrivate.identity();
    for(const [controller,{stamp}] of running)
      if(owner!==stamp.owner)controller.abort(failure('library-changed'));
    void assertLibrary(owner).catch(error=>{
      if(owner===ImagePrivate.identity())for(const controller of running.keys())controller.abort(error);
    });
  }
  host.addEventListener?.('quilvori-library-changed',recheckLibrary);
  host.addEventListener?.('storage',event=>{
    if(event.key===null || event.key===key)recheckProfiles();
    if(event.key===null || event.key==='quilvori-library-changed' || event.key===host.TAStore?.KEY)recheckLibrary();
  });

  const maxBytes=TAImageZip.maxBytes;
  function multipart(fields:NonNullable<Request['multipart']>,headers:Record<string,string>) {
    const boundary='quilvori-'+id(),enc=encoder();
    headers['Content-Type']='multipart/form-data; boundary='+boundary;
    const segments:Uint8Array[]=[];
    let length=0;
    function add(value:string|Uint8Array) {
      const bytes=typeof value==='string'?enc.encode(value):value;
      if((length+=bytes.byteLength)>maxBytes)throw failure('too-large');
      segments.push(bytes);
    }
    for(const field of fields){
      if(!/^[\w.[\]-]+$/.test(field.name))throw failure('invalid-params');
      let disposition='Content-Disposition: form-data; name="'+field.name+'"';
      if(field.filename!==undefined){
        const filename=field.filename.replace(/[^a-z0-9_.-]/gi,'_').slice(0,120);
        if(!filename || !/^image\/(?:png|webp|jpeg)$/.test(field.type || ''))throw failure('invalid-reference');
        disposition+='; filename="'+filename+'"\r\nContent-Type: '+field.type;
      }
      add('--'+boundary+'\r\n'+disposition+'\r\n\r\n');add(field.value);add('\r\n');
    }
    add('--'+boundary+'--\r\n');
    const out=new Uint8Array(length);
    let offset=0;
    for(const segment of segments){out.set(segment,offset);offset+=segment.length;}
    return out;
  }
  // Grow by bytes, not chunk count. A service may send millions of tiny chunks.
  function responseBuffer(limit:number) {
    let data=new Uint8Array(0),used=0;
    function append(chunk:Uint8Array) {
      if(used+chunk.byteLength>limit)throw failure('response-limit');
      if(used+chunk.byteLength>data.length){
        const next=new Uint8Array(Math.min(limit,Math.max(65536,used+chunk.byteLength,data.length*2)));
        next.set(data);data=next;
      }
      data.set(chunk,used);used+=chunk.byteLength;
    }
    return {append,bytes:()=>data.subarray(0,used)};
  }
  // Abort the underlying IPC operation even if its reply has not arrived yet.
  async function native<T>(desktop:ImagePrivate.Desktop,signal:AbortSignal,
      run:(requestId:string,reject:(reason:unknown)=>void)=>Promise<T>) {
    signal.throwIfAborted();
    const requestId=id();
    let cancel=()=>{};
    try{
      return await new Promise<T>((resolve,reject)=>{
        const stop=(error:unknown)=>{
          reject(error);
          void Promise.resolve(desktop.cancelModelRequest?.(requestId)).catch(()=>{});
        };
        cancel=()=>stop(failure('cancelled'));
        signal.addEventListener('abort',cancel,{once:true});
        run(requestId,stop).then(resolve,reject);
      });
    }finally{signal.removeEventListener('abort',cancel);}
  }
  function bridgeError(code:string) {
    if(code==='private-url' || code==='https-required')return failure('unsafe-url');
    return safeError({code});
  }
  async function token(config:Config,signal:AbortSignal) {
    if(config.providerId!=='vertexai' || config.vertexAuthMode!=='full')return '';
    const desktop=host.nijanDesktop,serviceAccount=config.vertexServiceAccount || '';
    if(!desktop?.vertexAccessToken || !desktop.modelRequest)throw failure('desktop-required');
    const result=await native(desktop,signal,requestId=>desktop.vertexAccessToken({requestId,serviceAccount}));
    if(!result.ok)throw bridgeError(result.code);
    if(result.projectId!==JSON.parse(serviceAccount).project_id || !/^[\x21-\x7e]{1,8192}$/.test(result.accessToken))
      throw failure('auth-failed');
    return result.accessToken;
  }
  function retryDelay(value:unknown) {
    if(typeof value!=='string' || !value || value.length>64)return;
    if(/^\d+$/.test(value))return Math.min(60000,Number(value)*1000);
    if(value.length!==29)return;
    const date=new Date(value);
    if(Number.isFinite(date.getTime()) && date.toUTCString()===value)
      return Math.max(0,Math.min(60000,date.getTime()-Date.now()));
  }
  async function request(build:()=>Request,signal:AbortSignal,check:Check,download=false,binary=false) {
    await check();
    signal.throwIfAborted();
    const plan=build();
    const {method}=plan,url=download?TAImageProviders.remoteUrl(plan.url):plan.url;
    const headers:Record<string,string>=download?{}:{...plan.headers};
    const body=download?undefined:plan.multipart?multipart(plan.multipart,headers):plan.body;
    const desktop=host.nijanDesktop,limit=binary || download?ImagePrivate.imageLimit:maxBytes;
    const buffer=responseBuffer(limit);
    let status=0,retryAfter:string|null|undefined;
    if(desktop?.modelRequest){
      let failed=false;
      const result=await native(desktop,signal,(requestId,stop)=>desktop.modelRequest({
        requestId,url,method,headers,body,imageRequest:true,imageDownload:download,
      },event=>{
        if(failed || signal.aborted)return;
        try{
          if(event.type==='headers' && !status){
            status=event.status;
            retryAfter=event.headers?.['retry-after'];
          }else if(event.type==='chunk' && status && ArrayBuffer.isView(event.bytes))buffer.append(event.bytes);
          else throw failure('protocol-error');
        }catch(error){failed=true;stop(error);}
      }));
      if(!result.ok)throw bridgeError(result.code);
    }else{
      // Browsers cannot pin DNS resolution. A model-supplied hostname could
      // resolve to a private address after the URL was checked.
      if(download && !/^(?:\d+\.\d+\.\d+\.\d+|\[[a-f0-9:]+\])$/i.test(new URL(url).hostname))
        throw failure('browser-url');
      const response=await fetch(url,{method,body,headers,signal,credentials:'omit',redirect:'manual',
        cache:'no-store',referrerPolicy:'no-referrer'});
      status=response.status;
      retryAfter=response.headers.get('retry-after');
      if(response.redirected || response.type==='opaqueredirect' || (status>=300 && status<400)){
        void response.body?.cancel().catch(()=>{});
        throw failure('redirect');
      }
      if(Number(response.headers.get('content-length'))>limit){
        void response.body?.cancel().catch(()=>{});
        throw failure('response-limit');
      }
      const reader=response.body?.getReader();
      if(reader){
        const stop=()=>{void reader.cancel().catch(()=>{});};
        signal.addEventListener('abort',stop,{once:true});
        try{
          while(true){
            signal.throwIfAborted();
            const {done,value}=await reader.read();
            if(done)break;
            buffer.append(value);
          }
        }catch(error){stop();throw error;}
        finally{signal.removeEventListener('abort',stop);reader.releaseLock();}
      }
    }
    signal.throwIfAborted();
    if(!Number.isInteger(status) || status<100 || status>599)throw failure('protocol-error');
    if(status>=300 && status<400)throw failure('redirect');
    const bytes=buffer.bytes();
    if(status<200 || status>=300){
      try{TAImageAdapters.checkStatus(status,bytes);}
      catch(error){
        const delay=status===429 || status===503?retryDelay(retryAfter):undefined;
        if(delay===undefined)throw error;
        throw Object.assign(safeError(error),{retryAfterMs:delay});
      }
    }
    return bytes;
  }
  async function run<T>(input:Config,options:Options,generating:boolean,
      action:(config:Config,signal:AbortSignal,bearer:string,check:Check,stamp:Stamp)=>Promise<T>):Promise<T> {
    const controller=new AbortController(),{signal}=controller;
    const owner=ImagePrivate.identity(),scope=ImagePrivate.scope();
    const stamp:Stamp={owner,gallery:generating && !options.batch?ImagePrivate.galleryScope():undefined,
      profile:stored.find(row=>row.id===options.profileId)};
    const deadline=generating?300000:20000;
    const timeout=Number.isFinite(options.timeoutMs)?Math.min(deadline,Math.max(100,options.timeoutMs!)):deadline;
    const cancel=()=>controller.abort(failure('cancelled'));
    const timer=setTimeout(()=>controller.abort(failure('timeout')),timeout);
    if(options.signal?.aborted)cancel();else options.signal?.addEventListener('abort',cancel,{once:true});
    ImagePrivate.tasks.add(controller);
    if(stamp.gallery!==undefined)ImagePrivate.galleryTasks.add(controller);
    const keys=[...secretValues(input),...secretValues(options.credentials)];
    running.set(controller,{keys,stamp});
    const check=async()=>{
      signal.throwIfAborted();
      assertProfile(stamp);
      await wait(ImagePrivate.current(owner),signal);
      signal.throwIfAborted();
      if(scope!==ImagePrivate.scope())throw failure('library-changed');
      assertProfile(stamp);
    };
    try{
      await wait(Promise.all([pending,host.NIJANModel?.ready]),signal);
      signal.throwIfAborted();
      // No network call runs under the profile lock. A queued reader should
      // be removable even when a writer is waiting for the operating system.
      const read=()=>{signal.throwIfAborted();return resolve(input,options,generating);};
      const locks=host.navigator?.locks;
      const config=options.profileId && locks?.request ?
        await wait(locks.request(key,{mode:'shared',signal},read),signal):read();
      stamp.profile ??= stored.find(row=>row.id===options.profileId);
      keys.push(...secretValues(config));
      await check();
      const bearer=await token(config,signal);
      if(bearer)keys.push(bearer);
      signal.throwIfAborted();
      const result=await wait(action(config,signal,bearer,check,stamp),signal);
      signal.throwIfAborted();
      return result;
    }catch(error){
      if(signal.aborted)throw safeError(signal.reason,'cancelled');
      throw safeError(error);
    }finally{
      clearTimeout(timer);
      options.signal?.removeEventListener('abort',cancel);
      running.delete(controller);ImagePrivate.tasks.delete(controller);
      ImagePrivate.galleryTasks.delete(controller);
    }
  }
  function connect(input:Config,options:Options={}) {
    return run(input,options,false,async(config,signal,bearer,check)=>{
      const list=async(kind:'models'|'samplers')=>{
        const data=await request(()=>TAImageAdapters.test(config,kind,bearer),signal,check);
        await check();
        if(config.providerId==='novelai' || config.providerId==='comfyui'){
          TAImageAdapters.checkService(data,config.providerId);
          return [];
        }
        const keys=secrets();
        return TAImageAdapters.catalog(data,kind).filter(item=>safeText(item,keys)===item);
      };
      const models=await list('models');
      const samplers=config.providerId==='sdwebui'?await list('samplers'):[];
      return {models,samplers};
    });
  }
  function pause(signal:AbortSignal) {
    signal.throwIfAborted();
    return new Promise<void>((resolve,reject)=>{
      const stop=()=>{clearTimeout(timer);reject(failure('cancelled'));};
      const timer=setTimeout(()=>{signal.removeEventListener('abort',stop);resolve();},750);
      signal.addEventListener('abort',stop,{once:true});
    });
  }
  async function comfy(config:Config,signal:AbortSignal,bytes:Uint8Array,count:number,check:Check) {
    const promptId=TAImageAdapters.promptId(bytes);
    for(;;){
      const history=await request(()=>TAImageAdapters.history(config,promptId),signal,check);
      const views=TAImageAdapters.views(config,promptId,history);
      if(!views.length){await pause(signal);continue;}
      const results=[];
      for(const plan of views.slice(0,count))
        results.push({seed:plan.seed,dataUrl:TAImageAdapters.dataUrl(await request(()=>plan,signal,check,false,true))});
      return results;
    }
  }
  function notify(task:string,status:'running'|'validated'|'cancelled'|'error') {
    if(!host.dispatchEvent || !host.CustomEvent)return;
    const label=host.TAI18n?.t('AI 绘卷工坊');
    host.dispatchEvent(new CustomEvent('nijan-task',{detail:{id:task,label,status,phase:'waiting',errorCode:'image'}}));
  }
  function outputSeed(providerId:string,initial:number,sent:number|undefined,index:number,actual?:number):
      Pick<ImagePrivate.Output,'seedSource'|'seed'> {
    if(TAImageAdapters.validSeed(actual))return {seedSource:'actual',seed:actual};
    if(sent!==undefined && index===0)return {seedSource:'requested',seed:sent};
    // Preserve the old serial/resume value for these clients. It never came
    // from the service and must not be presented or locked as a known seed.
    if(['gemini','vertexai','novelai'].includes(providerId))return {seedSource:'unknown',seed:(initial+index)>>>0};
    return {seedSource:'unknown'};
  }
  async function generate(input:Config,params:Params,options:Options={}) {
    const task='image-'+id(),owner=ImagePrivate.identity(),scope=ImagePrivate.scope();
    const out:ImagePrivate.Output[]=[];
    notify(task,'running');
    try{
      const result=await run(input,options,true,async(config,signal,bearer,check,stamp)=>{
        const {providerId}=config,p=TAImageProviders.validateParams(params),model=TAImageProviders.modelId(config);
        if(p.references.length)TAImageProviders.requireReference(config);
        if(providerId==='comfyui' && p.references.length>1)throw failure('invalid-reference');
        // Older direct clients accept sanitized authored prompts. Other
        // connections' credentials and structural fields must fail closed.
        const own=secretValues(config);
        if(bearer)own.push(bearer);
        for(const key of ['prompt','negativePrompt'] as const)p[key]=safeText(p[key],own);
        const adapter=TAImageAdapters,refs:TAImageProviders.Reference[]=[];
        function inspect() {
          const keys=secrets();
          for(const text of [p.prompt,p.negativePrompt])
            if(safeText(text,keys)!==text)throw failure('unsafe-input');
          for(const text of [p.sampler,model])
            if(ImagePrivate.publicText(text,keys)!==text)throw failure('unsafe-input');
          if(providerId==='comfyui')checkWorkflow(config.workflow!);
        }
        inspect();
        for(const ref of p.references){
          const {dataUrl}=await ImagePrivate.raster(ref.dataUrl,signal);
          refs.push({dataUrl,name:'reference-'+(refs.length+1)+'.png'});
        }
        let uploaded='';
        if(providerId==='comfyui' && refs[0]){
          uploaded=adapter.uploaded(await request(()=>{
            inspect();
            adapter.workflow(config,p,'reference.png');
            return adapter.upload(config,refs[0]!);
          },signal,check));
        }
        const single=['gemini','vertexai','ark'].includes(providerId) || model==='dall-e-3' ||
          (providerId==='comfyui' && !config.bindings?.count);
        for(let i=0;i<(single?p.count:1);i++){
          const args={...p,seed:(p.seed+i)>>>0,references:refs,count:single?1:p.count};
          const bytes=await request(()=>{
            inspect();
            return adapter.build(config,args,bearer,uploaded);
          },signal,check);
          const decoded:TAImageAdapters.Result[]=providerId==='comfyui'?
            await comfy(config,signal,bytes,args.count,check):await adapter.decode(config,bytes);
          const usesSeed=['sdwebui','novelai','siliconflow','ark'].includes(providerId) ||
            providerId==='comfyui' && !!config.bindings?.seed;
          const sent=usesSeed?args.seed:undefined;
          if(!decoded.length)throw failure('invalid-image');
          for(const [index,item] of decoded.slice(0,args.count).entries()){
            signal.throwIfAborted();
            const url='dataUrl' in item?item.dataUrl:
              adapter.dataUrl(await request(()=>({method:'GET',headers:{},url:item.url}),signal,check,true));
            const image=await ImagePrivate.raster(url,signal);
            await check();
            const keys=secrets();
            const output={...image,name:'image-'+(out.length+1)+'.png',providerId,model:ImagePrivate.publicText(model,keys),
              ...outputSeed(providerId,args.seed,sent,index,item.seed),params:ImagePrivate.parameters({...p,seed:sent},keys)};
            stamps.set(output,stamp);
            ImagePrivate.owners.set(output,scope);ImagePrivate.decoded.set(output,image);out.push(output);
          }
        }
        assertResults(out);
        return out;
      });
      notify(task,'validated');
      return result;
    }catch(error){
      const diagnostic=safeError(error);
      if(out.length && !['profile-changed','library-changed','library-revision','auth-failed','unsafe-input'].includes(diagnostic.code)){
        // A timeout or stop must also settle while a library transaction is
        // stuck. Only release paid results whose current owner can be proved.
        const deadline=new AbortController(),timer=setTimeout(()=>deadline.abort(),100);
        try{
          await wait(assertLibrary(owner),deadline.signal);
          assertResults(out);
          Object.assign(diagnostic,{partial:out.slice()});
        }catch{/* Never attach images after the grant or library changed. */}
        finally{clearTimeout(timer);}
      }
      notify(task,diagnostic.code==='cancelled'?'cancelled':'error');
      throw diagnostic;
    }
  }
  async function reference(dataUrl:string,signal?:AbortSignal) {
    if(signal?.aborted)throw failure('cancelled');
    try{return (await ImagePrivate.raster(dataUrl,signal)).dataUrl;}
    finally{if(signal?.aborted)throw failure('cancelled');}
  }
  return {storage,ready,refresh,locked:()=>locked,profiles,active,save,select,remove,secrets,
    assertSafe,checkWorkflow,assertLibrary,assertResults,generate,connect,reference};
})();
