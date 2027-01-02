/* Model profiles, task orchestration and recovery. Protocols live in src/model/. */
(function (root) {
  "use strict";
  const KEY = "nijan-model";
  const providers = root.TAModelProviders;
  const {efforts:REASONING_EFFORTS, geminiModelId, catalogProtocol, tokenLimit, metadata, modelsFromPayload,
    isLongTask, transportBody, unsupportedEffort, responseText, errorDetail, streamResult, cleanError} = providers;
  const records = [];
  const recordsBySignal = new WeakMap();
  // Measured completions are session-local planning hints, never connection settings.
  const observedOutputCaps=new Map();
  const outputIdentity=(id,cfg)=>JSON.stringify([id,cfg.providerId,cfg.baseUrl,cfg.model,cfg.protocol,cfg.azureDeployment,cfg.maxOutputTokens,cfg.reasoningEffort]);
  let sequence = 0;
  const DEFAULT_IDLE_MINUTES = 5;
  const MAX_CONTINUATION_ROUNDS = 6;
  const MAX_COMPAT_RETRIES = 8;
  const defaults = {...providers.defaults, baseUrl:'', model:'', key:'', profile:'default', temperature:.7,
    protocol:'auto', reasoningEffort:'auto', contextWindow:0, maxOutputTokens:0, idleMinutes:DEFAULT_IDLE_MINUTES, prefixCache:true};
  const privateMaterial = /-----BEGIN [^-]*PRIVATE KEY-----|["']private_key["']\s*:/i;
  function configOf(raw = {}) {
    const cfg = Object.fromEntries(Object.entries(defaults).map(([key, value]) => [key,raw[key] ?? value]));
    for (const [key,value] of Object.entries(providers.defaults)) {
      if (Object.hasOwn(raw,key) && (raw[key]==null || typeof raw[key]!==typeof value)) throw providers.fail('invalid-provider');
    }
    if (['key','baseUrl','model','profile'].some(key=>typeof cfg[key]!=='string')) throw providers.fail('invalid-provider');
    if (cfg.vertexServiceAccount.length>65536 || ['model','profile','azureDeployment','azureApiVersion','cloudflareAccountId',
      'vertexProjectId','openRouterTitle'].some(key=>privateMaterial.test(cfg[key]))) throw providers.fail('invalid-service-account');
    cfg.protocol = providers.protocols.includes(cfg.protocol) ? cfg.protocol : 'auto';
    cfg.prefixCache = cfg.prefixCache!==false;
    const provider=providers.getProvider(raw.providerId ?? providers.inferProvider(cfg.baseUrl,cfg.protocol));
    if (!provider) throw providers.fail('invalid-provider');
    cfg.providerId=provider.id;
    if (raw.providerId && raw.baseUrl==null) cfg.baseUrl=provider.baseUrl;
    if (raw.providerId && raw.protocol==null) cfg.protocol=provider.protocol;
    if (!['express','full','proxy'].includes(cfg.vertexAuthMode) || !providers.vertexRegions.includes(cfg.vertexRegion))
      throw providers.fail('invalid-vertex');
    cfg.customHeaders=providers.validateHeaders(cfg.customHeaders);
    if (cfg.protocol === 'anthropic' && cfg.reasoningEffort === 'off') cfg.reasoningEffort = 'none';
    cfg.reasoningEffort = REASONING_EFFORTS.includes(cfg.reasoningEffort) ? cfg.reasoningEffort : 'auto';
    cfg.temperature = Number.isFinite(Number(cfg.temperature)) ? Number(cfg.temperature) : .7;
    cfg.contextWindow = Math.max(0,Math.floor(Number(cfg.contextWindow) || 0));
    const output=Number(cfg.maxOutputTokens);
    cfg.maxOutputTokens=Number.isFinite(output) && output>0 ? Math.max(1024,Math.min(131072,Math.floor(output))) : 0;
    const minutes = Number(cfg.idleMinutes);
    cfg.idleMinutes = Number.isFinite(minutes) && minutes >= 1 && minutes <= 60 ? Math.round(minutes) : DEFAULT_IDLE_MINUTES;
    return cfg;
  }
  function defaultRegistry(raw={}) {
    const active={id:'default',name:'Default',config:configOf(raw),models:[]};
    return {profiles:[active],active,fastProfileId:''};
  }
  const codec = root.TAModelKeyCodec;
  const credentialError = '密钥存储不可用。请解锁系统凭据或检查浏览器存储后重试。';
  const storageFull = '存储空间不足，模型配置未保存。请释放空间后重试。';
  const limitedCatalog = '模型目录缓存空间有限。重新打开后，请连接以查看完整列表。';
  const quotaExceeded = error => error?.name==='QuotaExceededError' || error?.code===22;
  const saveIssue = error => quotaExceeded(error) ? storageFull :
    error.message===credentialConflict ? credentialConflict : credentialError;
  const credentialConflict = '另一窗口已修改模型配置。请重新打开工作台再编辑。';
  const revisionMismatch = '本机保存的模型连接与版本记录不一致。可以恢复已保存的连接。';
  const damagedConfig = '模型连接配置已损坏。你可以保留本机原配置并重新建立连接。';
  const unknownFormat = '模型配置格式暂不受支持。请使用兼容版本打开。';
  const recoveryMarker = KEY+'.recovery.1';
  const object = value => value!==null && typeof value==='object' && !Array.isArray(value);
  function diskRegistry() {
    // Rebuilt registries live in IndexedDB. Only their first commit's witness (later
    // refreshed as a notification) is needed to distinguish loss from a fresh profile.
    const marker=localStorage.getItem(recoveryMarker);
    return marker===null ? {index:0,raw:localStorage.getItem(KEY)} : {index:1,raw:marker};
  }
  function assertCurrent(expected) {
    const current=diskRegistry();
    if(current.index!==expected.index || current.raw!==expected.raw)throw new Error(credentialConflict);
  }
  const readSource=()=>{
    if(!codec?.registryState || !codec.publishRegistry)throw new Error(credentialError);
    return codec.registryState(diskRegistry);
  };
  // Keep the original sealedKey envelope and profile binding unchanged. Other
  // protected values are independently bound to BOTH a profile and a field.
  const slots = {
    key:'sealedKey', vertexServiceAccount:'sealedVertexServiceAccount', vertexProxyKey:'sealedVertexProxyKey',
    customHeaders:'sealedCustomHeaders', baseUrl:'sealedBaseUrl', vertexProxyUrl:'sealedVertexProxyUrl',
    openRouterReferer:'sealedOpenRouterReferer',
  };
  const addresses = new Set(['baseUrl','vertexProxyUrl','openRouterReferer']);
  const sensitiveUrl = (value,source) => /[?#@]/.test(value) || privateMaterial.test(value) ||
    [source.key,source.vertexProxyKey].some(key=>key?.length>=8 && value.includes(key));
  function splitConfig(source) {
    const config={...source}, secrets={};
    for (const field of Object.keys(slots)) {
      const value=config[field];
      if (addresses.has(field) && !sensitiveUrl(value,source)) continue;
      delete config[field];
      if (field==='customHeaders' ? value.length : value)
        secrets[field]=field==='customHeaders' ? JSON.stringify(value) : value;
    }
    return {config,secrets};
  }
  async function credentialId(id,field) {
    if (field==='key') return id;
    const binding=JSON.stringify([id,field]);
    if (binding.length<=512) return binding;
    // A legacy profile id may already be at the desktop vault's length limit.
    const hash=await root.crypto.subtle.digest('SHA-256',new TextEncoder().encode(binding));
    return 'field:'+Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
  }
  function checkConfig(raw) {
    if(!object(raw))throw new Error(damagedConfig);
    for(const [key,value] of Object.entries(defaults)){
      if(raw[key]==null)continue;
      if(typeof raw[key]!==typeof value && !(typeof value==='number' && typeof raw[key]==='string'))throw new Error(damagedConfig);
    }
    try { configOf(raw); } catch { throw new Error(damagedConfig); }
  }
  function readConnections(original) {
    if(original===null)return {raw:{},reg:defaultRegistry()};
    let raw;
    try{raw=JSON.parse(original);}catch(_){throw new Error(damagedConfig);}
    if(!object(raw))throw new Error(damagedConfig);
    if(raw.format!=null && raw.format!==2){
      const version=raw.format;
      const recognizable=Number.isSafeInteger(version) && version>0 ||
        typeof version==='string' && /^v?[1-9]\d*(?:\.\d+)*$/i.test(version);
      throw new Error(recognizable?unknownFormat:damagedConfig);
    }
    if(raw.format===2 && raw.storageRevision!=null && (typeof raw.storageRevision!=='string' || !raw.storageRevision.trim()))throw new Error(damagedConfig);
    if(raw.fastProfileId!=null && (typeof raw.fastProfileId!=='string' || privateMaterial.test(raw.fastProfileId)))throw new Error(damagedConfig);
    checkConfig(raw);
    if(!Object.hasOwn(raw,'profiles')){
      if(raw.format===2 || (Object.keys(raw).some(k=>k!=='format') && !Object.keys(defaults).some(k=>Object.hasOwn(raw,k))))throw new Error(damagedConfig);
      return {raw,reg:defaultRegistry(raw)};
    }
    if(!Array.isArray(raw.profiles) || !raw.profiles.length)throw new Error(damagedConfig);
    const ids=new Set();
    const profiles=raw.profiles.map(row=>{
      if(!object(row) || typeof row.id!=='string' || !row.id.trim() || ids.has(row.id) || typeof row.name!=='string')throw new Error(damagedConfig);
      ids.add(row.id);
      checkConfig(row.config);
      if(row.key && row.key!==row.config.key)throw new Error(damagedConfig);
      for (const slot of Object.values(slots)) {
        if (Object.hasOwn(row,slot) && (typeof row[slot]!=='string' || !row[slot] || codec?.malformedEnvelope?.(row[slot])))
          throw new Error(damagedConfig);
      }
      if(row.models!=null && !Array.isArray(row.models))throw new Error(damagedConfig);
      const models=(row.models || []).map(value=>{
        if(typeof value==='string')return metadata(value);
        if(!object(value) || typeof value.id!=='string' ||
          (value.efforts!=null && (!Array.isArray(value.efforts) || !value.efforts.every(e=>typeof e==='string'))) ||
          (value.context!=null && !['number','string'].includes(typeof value.context)) ||
          (value.recommended!=null && typeof value.recommended!=='string'))throw new Error(damagedConfig);
        return {...value,efforts:value.efforts || []};
      });
      return {...row,config:configOf(row.config),models};
    });
    const active=profiles.find(row=>row.id===raw.active);
    if((raw.format===2 || raw.active!=null) && !active)throw new Error(damagedConfig);
    return {raw,reg:{profiles,active:active || profiles[0],fastProfileId:ids.has(raw.fastProfileId)?raw.fastProfileId:''}};
  }
  let secured=defaultRegistry(),persisted,transient,damage=null,generation=0;
  let unlocking = false, credentialDirty = false, credentialIssue = '', catalogWarning = '', saveQueue = Promise.resolve();
  let envelopes = new Map();
  function registry() {
    if (codec) return secured;
    if (transient) return transient;
    try{
      const src=diskRegistry(),{raw,reg}=readConnections(src.raw);
      if(!src.index && raw.format!==2)return reg;
    }catch(_){}
    // A consumer loaded without the codec cannot safely update a protected or damaged registry.
    return {...defaultRegistry(),locked:true};
  }
  // The complete, deduplicated index belongs to this profile instance only. Never
  // copy it into a credential transaction or reuse it after changing the endpoint.
  const catalogs=new WeakMap();
  const modelId=config=>config.protocol==='gemini' ? geminiModelId(config.model) : config.model;
  function cacheSelection(row) {
    const selected=catalogs.get(row)?.get(modelId(row.config));
    if (!selected || row.models.includes(selected)) return;
    if (row.models.length>=10000) row.models.pop();
    row.models.push(selected);
  }
  // Budget serialized UTF-16 bytes across all profiles. Reserve the selected
  // models first, then favor the active catalog. Quota is shared with unrelated
  // data, so progressively retry with only selections and finally no catalog.
  function* registryWrites(profiles,active) {
    let budget=4*1024*1024;
    const order=[profiles.find(row=>row.id===active),...profiles.filter(row=>row.id!==active)];
    const chosen=new Map();
    for (const row of order) {
      const id=modelId(row.config), selected=row.models.find(item=>item.id===id);
      if (!selected) continue;
      const size=JSON.stringify([selected]).length*2;
      if (size<=budget) { budget-=size; chosen.set(row,[selected]); }
    }
    const full=new Set();
    for (const row of order) {
      if (!row.models.length) continue;
      const size=(JSON.stringify(row.models).length-JSON.stringify(chosen.get(row)||[]).length)*2;
      if (size<=budget) { budget-=size; full.add(row); }
    }
    const snapshot=()=>profiles.map(row=>full.has(row) ? row : {...row,models:chosen.get(row)||[]});
    if (full.size) {
      const rows=snapshot();
      yield {rows,warning:rows.some((row,i)=>row.models.length<profiles[i].models.length) ? limitedCatalog : ''};
      if (![...full].some(row=>row.models.length>(chosen.get(row)?.length || 0))) chosen.clear();
      full.clear();
    }
    if (chosen.size) { yield {rows:snapshot(),warning:limitedCatalog}; chosen.clear(); }
    yield {rows:snapshot(),warning:profiles.some(row=>row.models.length) ? limitedCatalog : ''};
  }
  async function encodeRegistry(reg, expected, {cancel, newSlot=false, priorKeys=envelopes}={}) {
    const saved = [], next = new Map();
    for (const row of reg.profiles) {
      const {config,secrets}=splitConfig(row.config), protectedFields={};
      for (const [field,value] of Object.entries(secrets)) {
        const id=await credentialId(row.id,field), prior=priorKeys.get(id);
        let sealed=prior?.value===value && prior.sealed;
        if (!sealed) {
          sealed=await codec.seal(id,value);
          if (await codec.open(id,sealed)!==value) throw new Error(credentialError);
        }
        next.set(id,{value,sealed});
        protectedFields[slots[field]]=sealed;
      }
      saved.push({id:row.id,name:row.name,config,models:row.models || [],...protectedFields});
    }
    const index=expected.index+(newSlot ? 1 : 0);
    const {config:settings}=splitConfig(reg.active.config);
    const publish = async ({rows,warning}) => {
      if (cancel?.()) return;
      const revision=root.crypto.randomUUID();
      const data=JSON.stringify({...settings,format:2,storageRevision:revision,active:reg.active.id,profiles:rows,
        fastProfileId:reg.fastProfileId || undefined});
      const validateLegacy=()=>{
        assertCurrent(expected);
        if(newSlot){
          // Reserve a secret-free witness before the first append. A full localStorage
          // therefore cannot make a recovered database indistinguishable from a fresh one.
          localStorage.setItem(recoveryMarker,revision);
        }
      };
      const rollbackLegacy=()=>{
        if(newSlot){
          if(localStorage.getItem(recoveryMarker)===revision)localStorage.removeItem(recoveryMarker);
        }else if(localStorage.getItem(KEY)===data){
          if(expected.raw===null)localStorage.removeItem(KEY);else localStorage.setItem(KEY,expected.raw);
        }
      };
      try{
        const saved=await codec.publishRegistry(expected,index,data,revision,validateLegacy,
          value=>localStorage.setItem(KEY,value),rollbackLegacy,cancel);
        if(!saved)return;
      }catch(error){
        if(error.message==='credential-stale')throw new Error(credentialConflict);
        throw error;
      }
      if(index){
        // This notification carries no connection settings. It also detects lost IndexedDB data.
        try{localStorage.setItem(recoveryMarker,revision);}catch(_){}
      }
      persisted = {index,raw:data,revision};
      envelopes = next;
      catalogWarning=warning;
    };
    for (const candidate of registryWrites(saved,reg.active.id)) {
      try {
        if (root.navigator?.locks) await root.navigator.locks.request('quilvori-model-settings',()=>publish(candidate));
        else await publish(candidate);
        return;
      } catch (error) {
        // Retry the entire publication with a fresh revision and the same
        // expected head. The codec has already rolled back the first attempt.
        if (!quotaExceeded(error) || !candidate.rows.some(row=>row.models.length)) throw error;
      }
    }
  }
  async function openConnections(source) {
    const {raw,reg}=readConnections(source.raw),opened=new Map();
    for (const row of reg.profiles) {
      for (const [field,slot] of Object.entries(slots)) {
        const sealed=row[slot];
        if (!sealed) continue;
        const id=await credentialId(row.id,field);
        const value=await codec.open(id,sealed);
        if (typeof value!=='string' || !value) throw new Error(damagedConfig);
        const plain=splitConfig(row.config).secrets[field];
        if (plain && plain!==value) throw new Error(damagedConfig);
        try {
          row.config[field]=field==='customHeaders' ? providers.validateHeaders(JSON.parse(value)) : value;
        } catch { throw new Error(damagedConfig); }
        opened.set(id,{value,sealed});
      }
    }
    if(raw.key && !reg.profiles.some(row=>row.config.key===raw.key)){
      if(reg.active.config.key)throw new Error(damagedConfig);
      reg.active.config.key=raw.key;
    }
    return {raw,reg,opened};
  }
  async function assertStoredSource(source) {
    const latest=await readSource();
    if(latest.index!==source.index || latest.raw!==source.raw || latest.revision!==source.revision)throw new Error(credentialConflict);
  }
  async function loadConnections(source) {
    const {raw,reg,opened}=await openConnections(source);
    const unprotected=data=>Object.keys(slots).some(field=>Object.hasOwn(data,field) &&
      (!addresses.has(field) || sensitiveUrl(data[field] || '',data)));
    const migrate=source.raw!==null && (raw.format!==2 || unprotected(raw) ||
      (raw.profiles || []).some(row=>Object.hasOwn(row,'key') || unprotected(row.config)));
    const split=!source.index && !!raw.storageRevision && raw.storageRevision!==source.revision;
    if(split && (source.revision!==null || migrate)){
      await assertStoredSource(source);
      damage={source,token:generation,kind:'restore',count:reg.profiles.length};
      throw new Error(revisionMismatch);
    }
    if(split || migrate){
      // With no committed revision, the verified primary is the only saved copy.
      // Appending it in IndexedDB retains the original bytes and fences concurrent writers.
      await encodeRegistry(reg,source,{newSlot:split,priorKeys:opened});
    }else{
      await assertStoredSource(source);
      persisted=source;envelopes=opened;catalogWarning='';
    }
    return reg;
  }
  async function initializeCredentials() {
    if (!codec) return;
    unlocking = true;
    let source;
    generation++;damage=null;
    try {
      source=await readSource();
      try{secured=await loadConnections(source);}
      catch(error){
        if(error.message!==credentialConflict)throw error;
        // A winner may have published while we were opening the keystore. Read
        // its committed settings once; a stale write from an editor still fails.
        source=await readSource();secured=await loadConnections(source);
      }
      credentialDirty = false;
      credentialIssue = '';
    } catch (error) {
      if(error.message===damagedConfig && source)damage={source,token:generation,kind:'rebuild'};
      credentialIssue = quotaExceeded(error) ? storageFull :
        [damagedConfig,revisionMismatch,credentialConflict,unknownFormat].includes(error.message) ? error.message : credentialError;
      // A partly unlocked registry would expose a mix of old and unreadable profiles.
      secured = {...defaultRegistry(),locked:true};envelopes=new Map();
    } finally { unlocking=false;root.dispatchEvent?.(new Event('quilvori-credential-status')); }
  }
  let writeRevision = 0;
  function persist(reg) {
    if (codec) {
      if (unlocking || reg.locked) throw new Error(credentialIssue || credentialError);
      credentialDirty = true;
      const revision = ++writeRevision;
      saveQueue = saveQueue.then(async () => {
        if (revision !== writeRevision) return;
        // Freeze the settings before awaiting the OS. Edits made in the meantime
        // belong to the next queued write and do not inherit the previous key.
        try {
          const snapshot = structuredClone(reg);
          await encodeRegistry(snapshot,persisted,{cancel:() => revision !== writeRevision});
          if (revision === writeRevision) { credentialDirty = false; credentialIssue = ''; }
        } catch (error) {
          credentialIssue=saveIssue(error);
          if (credentialIssue===credentialConflict) reg.locked=true;
        }
        root.dispatchEvent?.(new Event('quilvori-credential-status'));
      });
      return;
    }
    // Standalone consumers may load this module without the desktop/web codec.
    // Keep their existing key material intact and store new keys in memory only.
    const src=diskRegistry(),{raw,reg:old}=readConnections(src.raw);
    if(src.index || raw.format===2)throw new Error(credentialError);
    const profiles=reg.profiles.map(row=>{
      const {config}=splitConfig(row.config), prior=old.profiles.find(p=>p.id===row.id);
      if (prior?.config.key && !privateMaterial.test(prior.config.key)) config.key=prior.config.key;
      return {id:row.id,name:row.name,config,models:row.models};
    });
    const {config:settings}=splitConfig(reg.active.config);
    for (const {rows,warning} of registryWrites(profiles,reg.active.id)) {
      try {
        localStorage.setItem(KEY,JSON.stringify({...settings,active:reg.active.id,profiles:rows,fastProfileId:reg.fastProfileId || undefined}));
        catalogWarning=warning;
        break;
      } catch (error) {
        if (!quotaExceeded(error)) throw error;
        if (!rows.some(row=>row.models.length)) throw new Error(tr(storageFull));
      }
    }
    transient=reg;
    if (typeof Event === 'function') root.dispatchEvent?.(new Event('quilvori-credential-status'));
  }
  async function flushCredentials() {
    if (unlocking) await ready;
    let pending;
    do { pending=saveQueue; await pending; } while(pending!==saveQueue);
    if (credentialIssue) throw new Error(tr(credentialIssue));
  }
  let ready=initializeCredentials();
  root.addEventListener?.('storage',event=>{
    if (codec && (event.key===KEY || event.key===null || event.key===recoveryMarker) && !credentialDirty && !unlocking) {
      ready=initializeCredentials();
      root.dispatchEvent?.(new Event('quilvori-credential-status'));
    }
  });
  async function retryCredentials() {
    if (!codec) throw new Error(credentialError);
    if (!unlocking) {
      if (secured?.locked) ready=initializeCredentials();
      else if (credentialDirty) persist(secured);
    }
    await ready;
    await flushCredentials();
  }
  function rebuildCredentials(token) {
    if(!codec || unlocking || !damage || damage.token!==token)return Promise.reject(new Error(credentialConflict));
    const {source,kind}=damage;
    unlocking=true;
    const job=(async()=>{
      try{
        await assertStoredSource(source);
        const {reg,opened}=kind==='restore' ? await openConnections(source) : {reg:defaultRegistry(),opened:new Map()};
        await encodeRegistry(reg,source,{newSlot:true,priorKeys:opened});
        secured=reg;damage=null;credentialIssue='';credentialDirty=false;generation++;
      }catch(error){
        credentialIssue=saveIssue(error);
        if(credentialIssue===credentialConflict)damage=null;
        throw new Error(credentialIssue);
      }finally{
        unlocking=false;root.dispatchEvent?.(new Event('quilvori-credential-status'));
      }
    })();
    ready=job.catch(()=>{});
    return job;
  }
  function load(profileId='') {
    return configOf(requireProfile(registry(),profileId).config);
  }
  const connectionFields = [...Object.keys(providers.defaults),'baseUrl','key'];
  const sameField=(a,b,key)=>key==='customHeaders' ? JSON.stringify(a[key])===JSON.stringify(b[key]) : a[key]===b[key];
  const sameCatalog=(a,b)=>catalogProtocol(a.protocol)===catalogProtocol(b.protocol) &&
    connectionFields.every(key=>sameField(a,b,key));
  let catalogRevision=0;
  // This token contains no endpoint, model name, header, or secret. Generation
  // changes on vault reload. Same-window saves and selections have their own
  // monotonic revision, including a switch away and back before an await ends.
  let connectionRevision=0;
  function connectionIdentity() {
    return configured()?JSON.stringify([registry().active.id,generation,connectionRevision]):null;
  }
  const changedConnection=()=>Object.assign(new Error(tr('文本模型连接已变化，请重新确认提炼范围。')),
    {code:'connection-changed'});
  function checkConnection(expected,checkStorage=false) {
    if(expected===undefined)return;
    if(expected===null || expected!==connectionIdentity())throw changedConnection();
    if(checkStorage && codec){
      // A storage notification can still be queued behind the next microtask.
      const disk=diskRegistry();
      if(!persisted || (persisted.index ? !disk.index || disk.raw!==persisted.revision :
          disk.index || disk.raw!==persisted.raw))throw changedConnection();
    }
  }
  function save(next={}, profileId) {
    const reg = registry();
    if (reg.locked || unlocking) throw new Error(credentialIssue || credentialError);
    const row = requireProfile(reg,profileId);
    const prev = row.config;
    const provider=providers.getProvider(next.providerId), selecting=provider && provider.id!==prev.providerId;
    const updated=configOf({...prev,...(selecting ? {baseUrl:provider.baseUrl,protocol:provider.protocol} : {}),...next});
    if (selecting || prev.baseUrl!==updated.baseUrl || prev.model!==updated.model) {
      if (!Object.hasOwn(next,'contextWindow')) updated.contextWindow=0;
      if (!Object.hasOwn(next,'maxOutputTokens')) updated.maxOutputTokens=0;
    }
    if (!credentialIssue && Object.keys(defaults).every(key=>sameField(updated,prev,key))) return configOf(prev);
    if(row===reg.active && (!sameCatalog(prev,updated) || prev.protocol!==updated.protocol || prev.model!==updated.model))connectionRevision++;
    if (!sameCatalog(prev,updated)) { catalogs.delete(row); row.models=[]; catalogRevision++; }
    if(outputIdentity(row.id,prev)!==outputIdentity(row.id,updated))observedOutputCaps.delete(row.id);
    row.config=updated;
    cacheSelection(row);
    persist(reg);
    return configOf(updated);
  }
  function profiles() {
    const reg = registry();
    return reg.profiles.map(({id,name}) => ({id,name,active:id===reg.active.id}));
  }
  // Every sealed field was opened against this profile's own slot in
  // openConnections. A one-off request only reads that row; it never calls
  // selectProfile, save or persist and cannot borrow the active credentials.
  const followsActive = profileId => profileId==null || profileId==='';
  function profileRow(reg,profileId) {
    return followsActive(profileId) ? reg.active : reg.profiles.find(row=>row.id===profileId);
  }
  const missingProfile=()=>Object.assign(new Error(tr('本次选择的模型配置已不存在，请重新选择。')),{code:'profile-missing'});
  function requireProfile(reg,profileId) {
    const row=profileRow(reg,profileId);
    if (!row) throw missingProfile();
    return row;
  }
  function requestProfile(profileId) {
    const reg=registry();
    if (reg.locked || unlocking) throw new Error(tr(credentialIssue || credentialError));
    const row=requireProfile(reg,profileId);
    if (!followsActive(profileId) && !row.config.model.trim()) throw providers.fail('no-model');
    return row;
  }
  function listProfiles() {
    const reg=registry(), keys=[...new Set(reg.profiles.flatMap(row=>providers.secrets(row.config)))];
    const clean=value=>root.TASystemMessages?.redact?.(value,keys,Number.MAX_SAFE_INTEGER,false,true) ?? safeText(value,keys);
    const items=[];
    for (const {id,name,config} of reg.profiles) {
      // Never substitute a redacted ID for the real routing key.
      if (clean(id)!==id || privateMaterial.test(id)) continue;
      const {providerId,protocol,model}=config;
      items.push({id,name:clean(name),providerId,providerLabel:providers.providerLabel(providers.getProvider(providerId)),
        protocol,model:clean(model),ready:!unlocking && !reg.locked && !credentialIssue && providers.configured(config)});
    }
    return items;
  }
  function selectProfile(id) {
    const reg = registry(), row = reg.profiles.find(p=>p.id===id);
    if (reg.locked || unlocking) throw new Error(credentialIssue || credentialError);
    if (!row) throw new Error('请选择模型配置');
    if(reg.active.id!==row.id)connectionRevision++;
    catalogRevision++;
    reg.active = row; persist(reg);
  }
  function profileName(name) {
    if (typeof name!=='string' || !name.trim()) throw new Error(tr('请输入配置名称'));
    if (privateMaterial.test(name)) throw providers.fail('invalid-service-account');
    return name.trim();
  }
  function editableProfiles() {
    const reg=registry();
    if(reg.locked || unlocking)throw new Error(tr(credentialIssue || credentialError));
    return reg;
  }
  function addProfile(reg,name,config,models) {
    const row={id:root.crypto.randomUUID(),name:profileName(name),config,models};
    if(reg.profiles.some(p=>p.id===row.id))throw new Error(tr(credentialConflict));
    catalogRevision++;
    connectionRevision++;
    reg.profiles.push(row);
    reg.active=row;
    persist(reg);
    return row.id;
  }
  function newProfile(name) {
    addProfile(editableProfiles(),name,configOf(),[]);
  }
  function editableRow(reg,id){
    if(followsActive(id))throw missingProfile();
    return requireProfile(reg,id);
  }
  function renameProfile(id,name) {
    const reg=editableProfiles(),row=editableRow(reg,id);
    row.name=profileName(name);
    persist(reg);
  }
  function duplicateProfile(id,name) {
    const reg=editableProfiles(),row=editableRow(reg,id);
    if(name==null || (typeof name==='string' && !name.trim())){
      const base=row.name+' ('+tr('副本')+')';
      let suffix=2;
      name=base;
      while(reg.profiles.some(p=>p.name===name))name=base+' '+suffix++;
    }
    // Never copy sealed fields. The new UUID binds every secret to a new slot.
    return addProfile(reg,name,configOf(row.config),structuredClone(row.models || []));
  }
  function deleteProfile(id) {
    const reg=editableProfiles(),row=editableRow(reg,id);
    if(reg.profiles.length<=1)throw new Error(tr('至少保留一个模型配置，无法删除最后一个配置。'));
    const clearedFastProfile=reg.fastProfileId===id;
    reg.profiles=reg.profiles.filter(p=>p!==row);
    if(clearedFastProfile)reg.fastProfileId='';
    if(reg.active===row){
      reg.active=reg.profiles[0];
      catalogRevision++;
      connectionRevision++;
    }
    observedOutputCaps.delete(id);
    catalogs.delete(row);
    persist(reg);
    return {deletedId:id,activeId:reg.active.id,clearedFastProfile};
  }
  const fastProfileId=()=>registry().fastProfileId;
  function setFastProfile(id){
    const reg=editableProfiles();
    if(!followsActive(id) && (typeof id!=='string' || privateMaterial.test(id)))throw missingProfile();
    reg.fastProfileId=followsActive(id)?'':requireProfile(reg,id).id;
    persist(reg);
  }
  const lightTasks=new Set(['chat-preset:diagnose','chat-preset:explain','chat-preset:explain_block',
    'organize','organize:character','organize:world','copilot:clarify','questions','ideas']);
  function isFastTask(task,mode){
    return lightTasks.has(task) || (task==='chat-preset:reconcile' && mode==='organize_ui');
  }
  function effectiveProfileId(task,options={}){
    if(!followsActive(options.profileId))return options.profileId;
    const reg=registry();
    if(options.expectedConnection===undefined && options.useFastProfile!==false && isFastTask(task,options.mode) && reg.fastProfileId)
      return reg.fastProfileId;
    return reg.active.id;
  }
  function capabilities(profileId) {
    const row=profileRow(registry(),profileId);
    if (!row) return {...metadata(''),manual:0};
    const id=modelId(row.config);
    const report = catalogs.get(row)?.get(id) || row.models.find(m=>m.id===id) || metadata(id);
    return {...report,manual:row.config.contextWindow || 0};
  }
  function nextReasoningEffort(profileId) {
    // Old portable records have no routing ID. Never infer their recipient.
    if(followsActive(profileId))throw missingProfile();
    const {reasoningEffort,protocol}=requireProfile(registry(),profileId).config;
    return providers.nextLowerEffort(reasoningEffort,protocol,capabilities(profileId).efforts);
  }
  function lowerReasoningEffort(profileId,expected) {
    const level=nextReasoningEffort(profileId);
    if(!level || (expected!==undefined && expected!==level))return null;
    save({reasoningEffort:level},profileId);
    root.NIJANStudio?.paintConnection?.();
    return level;
  }
  function reasoningAdvice(reason) {
    return providers.isLengthStop(reason)
      ? tr('推理已用尽本次输出上限，没有生成正文。请降低推理强度或提高单次最大输出后手动重试。')
      : tr('接口只返回了推理，没有写作正文。')+' '+tr('建议在模型设置中降低推理强度（如改为“低”或“关闭”）后重试。');
  }
  function effectiveOutputLimit(profileId) {
    const row=profileRow(registry(),profileId);
    return tokenLimit(row?.config.maxOutputTokens) || tokenLimit(capabilities(profileId).maxTokens);
  }
  function observedOutput(profileId){
    const row=profileRow(registry(),profileId),seen=row && observedOutputCaps.get(row.id);
    if(seen && seen.identity!==outputIdentity(row.id,row.config))observedOutputCaps.delete(row.id);
    const {measured=0,estimated=0}=observedOutputCaps.get(row?.id) ?? {};
    return {tokens:measured || estimated,measured,estimated,kind:measured?'measured':estimated?'estimated':'none'};
  }
  const observedOutputLimit=profileId=>observedOutput(profileId).tokens;
  function clearObservedOutput(profileId){
    const row=profileRow(registry(),profileId);
    return !!row && observedOutputCaps.delete(row.id);
  }
  function profileOutputBudget(task,config,info,observedOutputCap){
    const protocol=config.protocol==='auto'?'responses':config.protocol;
    // A larger gateway setting cannot lift the long Claude wire ceiling.
    const ceiling=protocol==='anthropic' && isLongTask(task) ? 65536 : Infinity;
    return providers.safeOutputBudget({task,protocol,config:{...config,maxOutputTokens:Math.min(ceiling,config.maxOutputTokens)},
      capabilities:{...info,maxTokens:Math.min(ceiling,info.maxTokens || 0)},observedOutputCap});
  }
  function outputBudget(task,profileId,{measuredOnly=false}={}){
    const row=profileRow(registry(),profileId);
    const {measured,estimated}=observedOutput(profileId);
    const config=row?.config ?? defaults,info=capabilities(profileId);
    const base=profileOutputBudget(task,config,info);
    const wireMaxOutput=base.effectiveMaxOutput;
    if(measured)return {...profileOutputBudget(task,config,info,measured),
      source:'observed',wireMaxOutput:Math.min(wireMaxOutput,measured)};
    // An unmetered fragment may be only the visible end of a long answer.
    // It can reduce planning targets, never a provider's completion limit.
    const hint=Math.max(providers.planningFloor,estimated);
    if(!measuredOnly && estimated && hint<wireMaxOutput)
      return {...profileOutputBudget(task,config,info,hint),source:'estimated',wireMaxOutput};
    return {...base,wireMaxOutput};
  }
  const estimateOutput=stream=>providers.estimatePayload([stream.output,stream.reasoning].filter(Boolean).join('\n').trim());
  function localOutputCap(task,config,info,requestedCap){
    return requestedCap>0 && requestedCap<profileOutputBudget(task,config,info).effectiveMaxOutput;
  }
  function observeTruncation(id,config,info,stream,requestedCap){
    const row=profileRow(registry(),id),identity=outputIdentity(id,config);
    if(!row || identity!==outputIdentity(id,row.config))return;
    const measured=tokenLimit(stream.usageStats?.outputTokens);
    // A proxy can report visible tokens alone even when the reasoning
    // stream or the provider's total accounts for a much larger completion.
    const rawUsage=object(stream.usage)?stream.usage:null;
    const rawTotal=tokenLimit(rawUsage?.totalTokenCount,rawUsage?.total_tokens);
    const inputTokens=tokenLimit(stream.usageStats?.inputTokens);
    const totalDelta=inputTokens && rawTotal>inputTokens ? rawTotal-inputTokens : 0;
    const payloadEstimate=estimateOutput(stream);
    const reportedReasoning=tokenLimit(rawUsage?.thoughtsTokenCount,rawUsage?.reasoning_tokens,
      rawUsage?.completion_tokens_details?.reasoning_tokens,rawUsage?.output_tokens_details?.reasoning_tokens);
    const totalGap=totalDelta>0 && measured<Math.floor(totalDelta*.9);
    // Anthropic includes thinking in output_tokens. For other protocols
    // without a breakdown, allow for CJK estimates up to ~2.8x actual usage.
    const reasoningGap=!reportedReasoning && stream.protocol!=='anthropic' && !!stream.reasoning.trim() &&
      payloadEstimate>measured*3;
    const underReported=measured>0 && (totalGap || reasoningGap);
    const effectiveMeasured=underReported?0:measured;
    // A local cap only reveals a lower gateway ceiling when usage confirms
    // the response stopped well short of the requested token count.
    if(localOutputCap(stream.task,config,info,requestedCap) && (!effectiveMeasured || effectiveMeasured>=Math.floor(requestedCap*.9)))return;
    const estimated=effectiveMeasured ? 0 : Math.max(measured,payloadEstimate,totalDelta);
    if(!effectiveMeasured && !estimated)return;
    const prior=observedOutput(id);
    observedOutputCaps.set(id,{identity,measured:Math.max(effectiveMeasured,prior.measured),estimated:Math.max(estimated,prior.estimated)});
  }
  function observeCompletion(id,config,info,stream,requestedCap){
    const prior=observedOutputCaps.get(id);
    if(!prior)return;
    const row=profileRow(registry(),id),identity=outputIdentity(id,config);
    if(!row || prior.identity!==identity || identity!==outputIdentity(id,row.config))return;
    // Only measured usage can disprove a measured ceiling.
    const measured=tokenLimit(stream.usageStats?.outputTokens);
    if(prior.measured && measured>prior.measured)prior.measured=0;
    if(prior.estimated){
      // A short, locally capped plan without usage can exceed a tiny
      // fragment while still fitting the same batch planning allowance.
      const threshold=localOutputCap(stream.task,config,info,requestedCap)
        ? Math.max(providers.planningFloor,prior.estimated) : prior.estimated;
      if(measured>prior.estimated || estimateOutput(stream)>threshold)prior.estimated=0;
    }
    if(!prior.measured && !prior.estimated)observedOutputCaps.delete(id);
  }
  function requestLimit(contextTokens,profileId) {
    if (contextTokens===undefined) contextTokens=capabilities(profileId).context;
    // Only a reported model capability expands the wire budget. Manual windows are local estimates.
    return root.TAReferenceScope?.effectiveRequestLimit?.(tokenLimit(contextTokens)) ?? 350000;
  }
  const visionTask=task=>['vision:card','vision:prompt','vision:appearance','vision:consistency'].includes(task);
  const blueprintTask=task=>['world-blueprint:outline','world-blueprint:entry','world-blueprint:entry-continue'].includes(task);
  const firstCardTask=task=>['first-card:brief','first-card:draft','first-card:revise'].includes(task);
  const creativeTask=task=>task.startsWith('create:') || ['first-card:draft','first-card:revise','world-blueprint:entry','world-blueprint:entry-continue'].includes(task);
  const chatPresetTask=task=>root.TAChatPresetAI?.hasTask(task)===true;
  // Projections intentionally omit their local document ID. Remember it at
  // creation time without changing the projection or its validation receipt.
  const projectionOwners=new WeakMap();
  for(const name of ['projectLegacy','projectExplainBlock','projectDiagnose','projectOrganizeUI','projectRevise','projectPrescribe','projectStitchAdvisor']){
    const ai=root.TAChatPresetAI,project=ai?.[name];
    if(typeof project!=='function' || Object.isFrozen(ai))continue;
    ai[name]=function(doc,...args){
      const input=project(doc,...args);
      projectionOwners.set(input,doc.id);
      return input;
    };
  }
  const baseMissing='底层创作预设或作用域已失效，请到创作偏好重新选择或关闭。';
  function resolveBase(task,input,profileId){
    return root.TAAuthoringPreset.resolve(root.TAUI?.state?.lib,task,{profileId,presetId:projectionOwners.get(input)});
  }
  function routing(task,input,options={}){
    return effectiveProfileId(task,{...options,mode:chatPresetTask(task)?input?.mode:options.mode});
  }
  function checkedPreset(task,input,options){
    if(!task?.startsWith('chat-preset:'))return false;
    if(!chatPresetTask(task) || options?.images?.length ||
        options?.continuation || options?.semantic || options?.writingSelections?.length)
      throw Object.assign(Error(tr('chatPreset.private')),{code:'chatPreset.private'});
    root.TAChatPresetAI.checkInput(task,input,options?.mode);
    return true;
  }
  const authoringTask=task=>chatPresetTask(task) || task==='preset:adapt' || blueprintTask(task);
  function usesStudioBudget(task) {
    return firstCardTask(task) || authoringTask(task) || task?.startsWith('create:') || ['edit','pair-review','pair-review:plan','discuss','questions','ideas'].includes(task);
  }
  function tooLarge(task, message = tr(task === 'pair-review' ? 'pair.tooLarge' : '本次请求超过字符上限，请减少参考内容或分批处理。')) {
    // A local projection may be too large for just one module. No HTTP
    // request was sent, and peers can have much smaller reference scopes.
    const error=new Error(message);
    if (task?.startsWith('create:')) error.code='input-too-large';
    return error;
  }
  function configured(profileId) {
    const reg=registry(), row=profileRow(reg,profileId);
    return !!row && !unlocking && !reg.locked && !credentialIssue && providers.configured(row.config);
  }
  function tokenCountAvailability() {
    const reg = registry(), config = reg.active.config;
    const notReady = () => ({ok:false,code:'not-ready',message:tr('请先在设置里连接模型并解锁密钥。')});
    if (unlocking || reg.locked || credentialIssue) return notReady();
    if (!['anthropic','gemini'].includes(config.protocol))
      return {ok:false,code:'unsupported-protocol',message:tr('精准测算需要 Gemini 或 Claude 原生协议。')};
    if (credentialDirty || !config.model.trim() || (!config.baseUrl.trim() && config.providerId!=='vertexai')) return notReady();
    if (config.providerId==='vertexai') {
      try { providers.validateConnection(config); } catch(error) {return {ok:false,code:error.code,message:error.message};}
    }
    try { providers.modelAuth(config); } catch { return notReady(); }
    return {ok:true};
  }
  function allowsAdult(profileId) {
    const row=profileRow(registry(),profileId);
    return !!row && row.config.profile !== "strict";
  }
  function jsonMode() {
    return !!(root.TAI18n && root.TAI18n.prefs.jsonMode);
  }
  function writingGuide() {
    const prefs = (root.TAI18n && root.TAI18n.prefs) || {};
    const group = root.TAUI?.state?.lib?.sections?.style || {};
    const styles = {
      short: "句子短，叙述具体。",
      long: "允许展开环境、动作和细节。",
      talk: "用对白推进，叙述补动作。",
      spare: "保留余地，不把情绪说满。",
    };
    const count =
      prefs.replyLength === "short"
        ? 200
        : prefs.replyLength === "long"
          ? 1500
          : prefs.replyLength === "custom"
            ? Math.max(50, Math.min(8000, Number(prefs.replyChars) || 600))
            : 600;
    return {
      mode: prefs.replyLength || "medium",
      count,
      style: group.on === true
        ? String(group.custom || '').trim() || String(group.text || '').trim() || styles[group.preset] || styles.short
        : '',
    };
  }
  // Keep the cacheable system turn stable. A fragment is only requested when
  // the client supplies an assistant prefix, never by manuscript content.
  const fragmentRule='仅当上一条 assistant 消息是截断的 JSON 且用户明确要求续接时，只写剩余片段，完整对象格式约束拼合结果。没有该前缀时始终返回独立完整的 JSON 对象。';
  const adultToneMarker='本稿件为成年人向虚构文学与互动叙事手稿';
  function systemPrompt(task, mode, profileId) {
    let text = String(task || "");
    const language =
      {
        zh: "中文",
        en: "英语",
        ja: "日语",
        ru: "俄语",
        ko: "韩语",
        th: "泰语",
      }[root.TAI18n?.prefs?.lang || "zh"] || "中文";
    text += chatPresetTask(mode)
      ? `\n用${language}撰写解说、诊断、摘要、理由与目录标题。规则正文语言严格遵循本次任务指令与 ruleLanguage 约定（未指定改写语言时沿用各块原文语言）。逐字引用原文，保留 JSON 字段名，严禁新增本次契约未列出的 JSON 键。`
      : mode==='pair-review' || mode==='pair-review:plan' || mode==='persona-revise' || mode==='preset:adapt' || isCopilot(mode)
      ? `\n用${language}撰写审阅意见，修改后的字段沿用各自原文的语言，除非用户要求翻译。逐字引用原文，保留 JSON 字段名。`
      : `\n默认用${language}填写新正文、沟通答复和检查报告；用户明确指定语言时以用户要求为准。引用原文保持原样，JSON 字段名保持任务规定的格式。`;
    if (mode && mode.startsWith("create:")) {
      const guide = writingGuide();
      if (!["create:regex", "create:status", "create:backup", "create:graph"].includes(mode)) {
        if (guide.style) text += `\n创作正文参考文风：${guide.style}`;
        text += `\n单段正文目标约 ${guide.count} 字，按该栏用途调整。可选栏位不必填满。`;
      }
      const prefs = (root.TAI18n && root.TAI18n.prefs) || {};
      if (!allowsAdult(profileId) || !prefs.adult)
        text += "\n【内容基调】本稿件定位为常规出版级虚构文学与互动故事，请聚焦人物塑造、世界观质感、情感张力与剧情冲突，保持克制优雅的文学表达。";
      else
        text += "\n【内容基调】本稿件为成年人向虚构文学与互动叙事手稿；所有登场人物均设定为虚构成年角色。请以成熟文学编辑视角忠实呈现作者指定的情感张力、亲密氛围与创作边界，不回避合法的成人向文艺描写，也不进行说教。";
    } else if (mode && !mode.startsWith("organize") && mode !== "test") {
      const prefs = (root.TAI18n && root.TAI18n.prefs) || {};
      if (allowsAdult(profileId) && prefs.adult)
        text += "\n【内容基调】本稿件为成年人向虚构文学与互动叙事手稿；所有登场人物均设定为虚构成年角色。请以成熟文学编辑视角忠实呈现作者指定的情感张力、亲密氛围与创作边界，不回避合法的成人向文艺描写，也不进行说教。";
    }
    if(mode?.startsWith('create:') || mode==='edit' || mode==='pair-review')text+='\n'+fragmentRule;
    return text;
  }
  function notify(record) {
    try {
      root.dispatchEvent(new CustomEvent("nijan-task", { detail: record }));
    } catch (_) {}
  }
  const rasterTypes = new Set(['image/png','image/jpeg','image/webp','image/gif']);
  const invalidImage = '请选择有效的本地 PNG、JPEG、WebP 或 GIF 图片。';
  function imageBlock(image) {
    const {mimeType,data} = image || {};
    if (!rasterTypes.has(mimeType) || typeof data !== 'string' || !data.length ||
        data.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) throw new Error(tr(invalidImage));
    // Check pad bits and the raster signature before any request, including auto fallback.
    const header = atob(data.slice(0,24));
    const tail = data.slice(-4);
    const matches = mimeType === 'image/png' ? header.startsWith('\x89PNG\r\n\x1a\n') :
      mimeType === 'image/jpeg' ? header.startsWith('\xff\xd8\xff') :
      mimeType === 'image/gif' ? /^GIF8[79]a/.test(header) :
      header.startsWith('RIFF') && header.slice(8,12) === 'WEBP';
    if (!matches || btoa(atob(tail)) !== tail) throw new Error(tr(invalidImage));
    return {type:'image',mimeType,data};
  }
  function checkedMessages(messages) {
    if (!Array.isArray(messages)) throw new Error(tr(invalidImage));
    return Array.from(messages,message => {
      if (typeof message?.content==='string') return message;
      if (!Array.isArray(message?.content) || !message.content.length) throw new Error(tr(invalidImage));
      const content = Array.from(message.content,part => {
        if (part?.type === 'text' && typeof part.text === 'string') return {type:'text',text:part.text};
        if (part?.type === 'image') {
          if (message.role==='system') throw new Error(tr('请将图片放入对话消息中，系统指令仅支持文字。'));
          return imageBlock(part);
        }
        throw new Error(tr(invalidImage));
      });
      return {...message,content};
    });
  }
  function redactImages(value, images) {
    if (!images.length || !value) return value;
    for (const image of images) value=value.split(image.data).join('[redacted]');
    return value.replace(/data:image\/[^,\s]+;base64,[A-Za-z0-9+/=]+/gi,'[redacted]')
      .replace(/[A-Za-z0-9+/]{12,}={0,2}/g, token => {
        if (images.some(image=>image.data.includes(token))) return '[redacted]';
        return token;
      });
  }
  function isCopilot(task) {return task==='copilot:clarify' || task==='copilot:revise';}
  const volatileKeys=new Set(['timestamp','timeStamp','createdAt','updatedAt','startedAt','finishedAt',
    'created_at','updated_at','requestId','requestID','request_id','traceId','trace_id']);
  // Sort even numeric-looking object keys lexically, without changing the
  // order of arrays (entries, messages, tags) or touching the source objects.
  function canonicalJson(value) {
    if (!value || typeof value!=='object' || typeof value.toJSON==='function') return JSON.stringify(value);
    if (Array.isArray(value)) return '['+Array.from(value,item=>canonicalJson(item) ?? 'null').join(',')+']';
    const fields=[];
    for (const key of Object.keys(value).sort()) {
      if (volatileKeys.has(key)) continue;
      const encoded=canonicalJson(value[key]);
      if (encoded!==undefined) fields.push(JSON.stringify(key)+':'+encoded);
    }
    return '{'+fields.join(',')+'}';
  }
  const prefixKeys=new Set(['card','book','reference','writingReferences','pinnedVerbatim','lockedTargets',
    'lockedFields','lockedEntries','lockedCardFields','lockedEntryIds','sessionMemoryDigest','persona','availableCharacters',
    'targets','journalSource','sourceBook','authoringPresets']);
  function taskSegments(input,task) {
    if (!object(input) || visionTask(task)) return {content:JSON.stringify(input)};
    const presetKeys=chatPresetTask(task) && root.TAChatPresetAI.stableKeys(task,input.mode,input);
    const stable=Object.create(null), dynamic=Object.create(null);
    for (const [key,value] of Object.entries(input)) {
      if (volatileKeys.has(key)) continue;
      // The preset registry owns the complete split. Its selected target
      // bodies are dynamic even though ordinary editing caches targets.
      const source=presetKeys?presetKeys.includes(key):prefixKeys.has(key) ||
        task==='preset:adapt' && (key==='preset' || key==='references');
      const manuscript=task==='pair-review:plan' && key==='manuscripts';
      const world=task==='world-blueprint:entry-continue' && key==='world';
      const priorPass=task==='create:character' && input.characterPass && key==='currentDraft';
      (source || manuscript || world || priorPass ? stable : dynamic)[key]=value;
    }
    const staticPart=canonicalJson(stable), dynamicPart=JSON.stringify(dynamic);
    if (staticPart==='{}') return {content:dynamicPart};
    // Keep one parseable JSON object on legacy string-only endpoints. Its
    // stable and dynamic fragments share the outer braces. Native adapters
    // receive both complete JSON documents as separate text blocks.
    const content=dynamicPart==='{}' ? staticPart : staticPart.slice(0,-1)+',\n\n'+dynamicPart.slice(1);
    return {content,prefix:{staticPart,dynamicPart:dynamicPart==='{}' ? '' : dynamicPart}};
  }
  // Local diagnostics and the raw reply belong only to the original preview.
  function editHistory(task,input){
    return task==='edit' && input.previousProposal?.changes
      ? {...input,previousProposal:{changes:input.previousProposal.changes}} : input;
  }
  // Project again at the transport boundary. A caller cannot accidentally
  // include a manuscript, library, validation target or an unrelated quote.
  function firstCardInput(task,input){
    const literal=value=>typeof value==='string'?value:'';
    const list=value=>Array.isArray(value)?value:[];
    const allowed=slot=>['description','personality','scenario','first_mes','entries[0].content','entries[1].content'].includes(slot) ||
      typeof slot==='string' && /^alternate_greetings\[\d+\]$/.test(slot);
    const lockedQuotes=list(input.lockedQuotes).filter(q=>allowed(q?.slot)).map(q=>({slot:q.slot,text:literal(q.text)}));
    if(task==='first-card:revise'){
      const slot=literal(input.slot);
      if(!allowed(slot))throw new Error(tr('pair.outside'));
      return {name:literal(input.name),tone:literal(input.tone),slot,text:literal(input.text),
        lockedQuotes:lockedQuotes.filter(q=>q.slot===slot),instruction:literal(input.instruction)};
    }
    const source={idea:literal(input.idea),references:list(input.references).map(r=>({name:literal(r?.name),text:literal(r?.text)}))};
    if(task==='first-card:brief')return source;
    const {genre,tone,player,characters,locations}=input.brief || {};
    return {...source,brief:{genre:literal(genre),tone:literal(tone),player:literal(player),
      characters:list(characters).map(p=>({name:literal(p?.name),role:literal(p?.role)})),
      locations:list(locations).map(p=>({name:literal(p?.name),keywords:list(p?.keywords).map(literal)}))},
      answers:list(input.answers).map(q=>({question:literal(q?.question),answer:literal(q?.answer)})),lockedQuotes};
  }
  function outgoingInput(task,input,options) {
    if(checkedPreset(task,input,options))return input;
    if(firstCardTask(task))return firstCardInput(task,input);
    if((task==='world-blueprint:entry' || task==='world-blueprint:entry-continue') && object(input.current)){
      const budget=outputBudget(task,options?.profileId);
      const cap=Math.min(budget.wireMaxOutput,authoringBudget(task,input,options));
      const safeOutputTokens=Math.min(budget.safeOutputTokens,providers.textTarget(cap,budget.thinkingReserve));
      input={...input,current:{...input.current,safeOutputTokens}};
    }
    if (task==='edit' || task==='organize' || task.startsWith('organize:')) {
      const locks=root.NIJANAI.lockContext?.(input.card ?? input.reference?.card,input.book ?? input.reference?.book,input);
      if (locks && Object.keys(locks).length) input={...input,...locks};
    }
    // The ordinary Edit path applies a literal field patch and has no pin
    // restoration step. Only draft edits may replace text with placeholders.
    if(task==='edit' && options?.draftId==null)return input;
    if (task.startsWith('create:') || options?.writingSelections?.length || input.writingReferences?.length || input.pinnedVerbatim?.length){
      const mask=root.TAWritingSourceSession?.maskPins, selected=options?.writingSelections;
      return mask?.(input,selected) ?? input;
    }
    return input;
  }
  // Keep the typed task in history and validation. Reuse the existing editing
  // and world-book cache scenes only on the wire, including for size estimates.
  function authoringBudget(task,input,options) {
    if(task==='create:world' && input.worldOutline)return 512+input.worldOutline.count*96;
    if(task==='create:world' && input.worldBatch)return input.worldBatch.outputCap;
    if(task==='create:character' && input.characterPass)return input.characterPass.outputCap;
    if(task==='first-card:draft')return 6144;
    if(firstCardTask(task))return 2048;
    if(task==='world-blueprint:outline')return providers.outlineAllowance(input.current?.count || 12);
    if(task==='world-blueprint:entry' || task==='world-blueprint:entry-continue'){
      const tier=input.current?.length==='deep'?16384:input.current?.length==='short'?4096:8192;
      return Math.min(tier,tokenLimit(options?.blueprintOutputLimit) || tier);
    }
    if(chatPresetTask(task))return root.TAChatPresetAI.outputBudget(task,input);
    if(task==='preset:adapt')return 16384;
  }
  function requestBody(protocol,turns,config,record,creative,limit,json,prefix,continuation,budget,windowSize,sampling,order={}) {
    const {preserveOrder,payloadIndex}=order;
    if(!budget)
      return transportBody(protocol,turns,config,record,creative,limit,json,prefix,continuation,windowSize,
        record.task==='playtest'?sampling:undefined,preserveOrder,payloadIndex);
    if(record.task.startsWith('create:'))
      return transportBody(protocol,turns,config,record,creative,Math.min(limit || budget,budget),json,prefix,continuation,windowSize,
        undefined,preserveOrder,payloadIndex);
    // The preset assistant shares the edit output budget. Its dynamic task
    // instructions may change with each projection; only the catalog is reusable.
    const catalogOnly=chatPresetTask(record.task);
    if(catalogOnly && preserveOrder)turns=root.TAAuthoringPreset.literalPresetTurns(turns);
    const scene={task:record.task==='world-blueprint:entry-continue'?record.task:blueprintTask(record.task)?'world-blueprint':'edit',
      catalogOnly,reasoningEffort:record.reasoningEffort};
    const cap=Math.min(limit || budget,budget);
    const body=transportBody(protocol,turns,config,scene,creative,cap,json,prefix,continuation,undefined,undefined,preserveOrder,payloadIndex);
    record.cacheMetadata=scene.cacheMetadata;
    if(scene.transportNote)record.transportNote=scene.transportNote;
    // The generic provider treats world-blueprint as a short task. Set the
    // selected tier explicitly, bounded by the model's reported output limit.
    const parameters=protocol==='gemini'?body.generationConfig:body;
    parameters[providers.outputLimitField(protocol,config)]=cap;
    if(protocol==='anthropic')providers.limitClaudeThinking(body,cap,config,record);
    return body;
  }
  function editEnvelopeSize(context, task='edit', profileId,options={}) {
    profileId=routing(task,context,{...options,profileId});
    const config=profileRow(registry(),profileId)?.config ?? defaults;
    const protocols=config.protocol==='auto' ? ['responses','chat'] : [config.protocol];
    const input=outgoingInput(task,editHistory(task,context),{profileId}), {content,prefix}=taskSegments(input,task);
    const order=root.TAAuthoringPreset.assemble(resolveBase(task,input,profileId),
      [{role:'system',content:systemPrompt(root.NIJANAI.prompt(task,input),task,profileId)}, {role:'user',content}]);
    // Legacy choices must not interrupt rendering. Only estimate with a supported
    // effort here. Sending still validates the original setting and reports it.
    let effort = config.reasoningEffort || 'auto';
    if (config.protocol === 'gemini' && effort === 'max') effort='high';
    if (config.protocol === 'cohere' && !['auto','none'].includes(effort)) effort='auto';
    const info=budgetInfo(profileId,task);
    // Callers add the escaped length of their unsegmented source. Include the
    // exact protocol overhead of native blocks and optional cache breakpoints.
    return Math.max(...protocols.map(protocol => JSON.stringify(requestBody(protocol, order.messages, config,
      {task,reasoningEffort:effort},creativeTask(task),
      info.maxTokens,true,prefix,false,authoringBudget(task,input),info.manual || info.context,undefined,order)).length))
      - (JSON.stringify(JSON.stringify(context)).length-2);
  }
  const tr = (text,vars) => root.TAI18n ? root.TAI18n.t(text,vars) : text;

  // Use the same limits for the preview, reference sizing and every wire attempt.
  function budgetInfo(profileId,task){
    // Use the same profile view as the blueprint's prior-entry projection.
    const info={...root.NIJANModel.capabilities(profileId)};
    // A catalog window remains authoritative for legacy long-form creation.
    if(task?.startsWith('create:') && info.context)info.manual=0;
    if(chatPresetTask(task))info.maxTokens=Math.min(info.maxTokens || Infinity,outputBudget(task,profileId).wireMaxOutput);
    else info.maxTokens=task==='world-blueprint:outline'?outputBudget(task,profileId).wireMaxOutput:effectiveOutputLimit(profileId);
    return info;
  }
  function wireBudget(body,payload,protocol,config,record,info,measuredInputTokens,previousOutputCap,presetMode){
    return providers.checkRequestBudget({body,payload,protocol,config,capabilities:info,task:record.task,
      reasoningEffort:record.reasoningEffort,measuredInputTokens,previousOutputCap,presetMode});
  }
  function inspectRequestBudget(task,context,options={}){
    const profileId=routing(task,context,options);
    options=checkedPreset(task,context,options)?{profileId}:{...options,profileId};
    const row=profileRow(registry(),profileId);
    if(!row)return; // Missing profiles are rejected by requestProfile before dispatch.
    const config=configOf(row.config),info=budgetInfo(row.id,task);
    const input=outgoingInput(task,editHistory(task,context),options),{content,prefix}=taskSegments(input,task);
    const base=resolveBase(task,input,row.id);
    const order=root.TAAuthoringPreset.assemble(base,
      [{role:'system',content:systemPrompt(root.NIJANAI.prompt(task,input),task,row.id)},{role:'user',content}],options);
    const protocol=config.protocol==='auto'?'responses':config.protocol;
    const record={task,reasoningEffort:config.reasoningEffort || 'auto'};
    const taskCap=authoringBudget(task,input,options);
    const body=requestBody(protocol,order.messages,config,record,creativeTask(task),info.maxTokens,
      options.json ?? true,prefix,false,taskCap,info.manual || info.context,undefined,order);
    const payload=JSON.stringify(body);
    const report=wireBudget(body,payload,protocol,config,record,info,base.active?undefined:options.measuredInputTokens,undefined,input?.mode);
    if(usesStudioBudget(task) && payload.length>requestLimit(info.context))
      Object.assign(report,{fits:false,status:'pause',reason:'本次请求超过字符上限，请减少参考内容或分批处理。'});
    if(base.missing)Object.assign(report,{fits:false,status:'pause',reason:tr(baseMissing),code:'authoring-preset-missing'});
    let observedOutputCap=0;
    if(chatPresetTask(task) || task==='world-blueprint:outline'){
      const measured=observedOutput(row.id).measured;
      if(measured && measured===report.outputCap){
        const catalog=capabilities(row.id);
        const baseCap=profileOutputBudget(task,config,catalog).effectiveMaxOutput;
        // Presets respect the catalog even when the manual limit is higher.
        const catalogCap=chatPresetTask(task) && catalog.maxTokens || Infinity;
        if(measured<Math.min(baseCap,taskCap || Infinity,catalogCap))observedOutputCap=measured;
      }
    }
    return {...report,observedOutputCap,model:listProfiles().find(p=>p.id===row.id)?.model,
      scope:describeScope(task,options.label,input,[],order.basePresetMeta,config),input};
  }

  function usageLabel(value) {
    if (typeof value==='string') {
      try { value=JSON.parse(value); } catch { return ''; }
    }
    const stats=providers.normalizeUsage(value);
    const fmt=new Intl.NumberFormat(root.TAI18n?.prefs?.lang || 'zh');
    const label=(key,count)=>count===undefined ? '' : tr('model.'+key,{count:fmt.format(count)});
    return [label('inputTokens',stats.inputTokens),label('cachedInputTokens',stats.cachedInputTokens),
      label('cacheWriteTokens',stats.cacheWriteTokens),label('outputTokens',stats.outputTokens)].filter(Boolean).join(' · ');
  }
  // Keep-alives count during generation. After the terminal choice only
  // accounting payloads can extend the short wait, up to a fixed deadline.
  function watchActivity(record, idleMs, parentSignal, publishProgress) {
    const controller = new AbortController();
    let timer, progressTimer = null, bytesThisAttempt = 0, timeoutCode = '', notifiedAt = 0, endTrailer = null;
    let trailerDeadline = 0, trailerDue = 0;
    const trailerIdleMs = Math.min(idleMs, 2000);
    function clearProgress() {
      if (progressTimer !== null) { clearTimeout(progressTimer); progressTimer = null; }
    }
    function resetTimers() {
      clearTimeout(timer);
      clearProgress();
      endTrailer = null;
      trailerDeadline = trailerDue = 0;
    }
    function renew() {
      if (controller.signal.aborted || trailerDeadline) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        timeoutCode = bytesThisAttempt ? 'idle-timeout' : 'first-byte-timeout';
        controller.abort();
      }, idleMs);
    }
    function expireTrailer() {
      const finish = endTrailer;
      endTrailer = null;
      clearTimeout(timer);
      if (!controller.signal.aborted) finish?.();
    }
    function trailerProgress() {
      if (!endTrailer || controller.signal.aborted) return;
      clearTimeout(timer);
      const now = Date.now();
      trailerDue = Math.min(now + trailerIdleMs, trailerDeadline);
      if (trailerDue <= now) expireTrailer();
      else timer = setTimeout(expireTrailer, trailerDue - now);
    }
    const cancel = () => { resetTimers(); controller.abort(); };
    if (parentSignal?.aborted) cancel();
    else parentSignal?.addEventListener('abort', cancel, {once:true});
    return {
      signal: controller.signal,
      get timeoutCode() { return timeoutCode; },
      begin(deferred=false) {
        controller.signal.throwIfAborted();
        resetTimers();
        bytesThisAttempt = 0;
        record.phase = 'waiting';
        record.httpStatus = null;
        if(!deferred)renew();
        notify(record);
      },
      startTimer:renew,
      headers(status) { record.httpStatus = status; notify(record); },
      receive(size) {
        if (!bytesThisAttempt) notifiedAt = 0;
        bytesThisAttempt += size;
        record.bytesReceived += size;
        record.lastActivityAt = Date.now();
        if (!trailerDeadline) renew();
        // A busy stream may deliver another read before the timer gets a turn.
        else if (endTrailer && record.lastActivityAt >= trailerDue) expireTrailer();
        if (record.phase === 'waiting') record.phase = 'receiving';
      },
      progress() {
        const elapsed = Date.now() - notifiedAt;
        if (elapsed >= 150) {
          clearProgress();
          notifiedAt = Date.now();
          publishProgress?.();
          notify(record);
        } else if (progressTimer === null && !controller.signal.aborted) {
          progressTimer = setTimeout(() => {
            progressTimer = null;
            if (!controller.signal.aborted && record.status === 'running') {
              notifiedAt = Date.now();
              publishProgress?.();
              notify(record);
            }
          }, 150 - elapsed);
        }
      },
      waitForTrailer(endRead) {
        if (trailerDeadline || controller.signal.aborted) return;
        endTrailer = endRead;
        trailerDeadline = Date.now() + Math.min(idleMs, 5000);
        trailerProgress();
      },
      trailerProgress,
      close() {
        parentSignal?.removeEventListener('abort',cancel);
        cancel();
      },
    };
  }

  // Keep the original system and user turns intact. Only when the whole fragment
  // would exceed the wire limit, send its largest fitting suffix as the anchor.
  // Stitch against the entire local response regardless of the transmitted length.
  function continuationBody(build,messages,limit,record,anchorIndex=2) {
    const body=build(messages), excess=JSON.stringify(body).length-limit;
    if(excess<=0)return body;
    const anchor=messages[anchorIndex].content, size=text=>JSON.stringify(text).length-2;
    const room=size(anchor)-excess;
    if(room<128)throw tooLarge(record.task);
    let lo=Math.max(0,anchor.length-room), hi=anchor.length;
    while(lo<hi){
      const mid=(lo+hi)>>>1;
      if(size(anchor.slice(mid))>room)lo=mid+1;
      else hi=mid;
    }
    if(/[\uDC00-\uDFFF]/.test(anchor[lo]))lo++;
    const tail=anchor.slice(lo);
    if(tail.length<128)throw tooLarge(record.task);
    record.transportNote='为保留原请求，本轮仅重发已有正文的末段。';
    return build(messages.map((turn,i)=>i===anchorIndex?{...turn,content:tail}:turn));
  }

  const headerEcho='回复包含自定义请求头的值，已隔离本次回复。请核对连接设置后重试。';
  function omitSnapshot(record){
    record.archiveWarning=record.snapshotOmitted='输入中包含连接信息，已省略相关快照。请核对连接设置。';
  }
  // Keep the request's own profile in this call. In particular, a profile
  // switch must not remove protection, and Vertex can acquire a token mid-call.
  function outputProtection(config) {
    const messages=root.TASystemMessages;
    const credentials=providers.secrets(config,false);
    const ordinary=providers.secrets(config).filter(value=>!credentials.includes(value));
    function authored(text,diagnostic=false) {
      if(typeof text!=='string')return text;
      const keys=providers.secrets(config,!diagnostic);
      return messages?.authored ? messages.authored(text,keys) : removeSecrets(text,keys);
    }
    function echoed(text) {
      if(!ordinary.length || typeof text!=='string')return false;
      return (messages?.maskValues ? messages.maskValues(text,ordinary,true) : removeSecrets(text,ordinary))!==text;
    }
    function strict(text) {
      if(typeof text!=='string')return text;
      const keys=providers.secrets(config);
      return messages?.redact ? messages.redact(text,keys,Number.MAX_SAFE_INTEGER) : safeText(text,keys);
    }
    return {authored,echoed,strict};
  }
  async function complete(messages, options) {
    const {text,record}=await requestResult(messages,options);
    return {text,record};
  }
  function basePresetHint(record){
    const base=record.basePreset;
    if(!base)return '';
    if(record.errorCode==='invalid-output')return tr('model.baseFormatError',base);
    if(['budget-exceeded','budget-uncertain'].includes(record.errorCode))return tr('model.baseBudgetError',base);
    return '';
  }
  async function requestResult(messages, options, presetInput) {
    const route = root.TAUI?.state?.route;
    if (unlocking) await ready;
    const opts=options || {},expected=opts.expectedConnection;
    const preset=checkedPreset(opts.task,presetInput,opts);
    checkConnection(expected);
    const profile=requestProfile(opts.profileId), config=configOf(profile.config);
    if (expected!==undefined && profile.id!==registry().active.id) throw changedConnection();
    messages = checkedMessages(messages);
    const images = messages.flatMap(message=>Array.isArray(message.content) ? message.content.filter(part=>part.type==='image') : []);
    const filter=outputProtection(config);
    const redact = value => {
      if (typeof value!=='string') return value;
      return redactImages(filter.authored(value),images);
    };
    const safeMetadata = value=>{
      if (Array.isArray(value)) return value.map(safeMetadata);
      if (object(value)) {
        const entries=Object.entries(value);
        const cleaned=entries.map(([key,item])=>[redact(key),safeMetadata(item)]);
        return cleaned.every(([key,item],i)=>entries[i][0]===key && entries[i][1]===item) ? value : Object.fromEntries(cleaned);
      }
      return redact(value);
    };
    // Module identifiers are local control data. A route named "character"
    // must not change which work is validated, while its text stays guarded.
    const workRecord={};
    for(const [key,item] of Object.entries(opts.workRecord || {})){
      const kinds=['workKinds','workSelection'].includes(key) && Array.isArray(item) &&
        item.every(kind=>kind==='character' || kind==='world');
      workRecord[key]=kinds ? [...item] : safeMetadata(item);
    }
    const info=budgetInfo(profile.id,opts.task),windowSize=info.manual || info.context;
    let outputLimit=info.maxTokens;
    if(config.protocol==='anthropic' && (opts.task || 'test')==='test' && windowSize)
      outputLimit=Math.min(outputLimit || Infinity,Math.max(1,Math.floor(windowSize/2)));
    const wireLimit = usesStudioBudget(opts.task) ? requestLimit(info.context) : Infinity;
    if (codec) await flushCredentials();
    checkConnection(expected,true);
    // Distinguish a local configuration failure from the same diagnostic on
    // an individual response (for example, malformed JSON in a blueprint).
    try { providers.validateConnection(config); }
    catch (error) { throw Object.assign(error,{connectionPreflight:true}); }
    const nativeGemini = config.protocol === 'gemini';
    const record = {
      id: root.crypto?.randomUUID?.() || `task_${++sequence}_${Date.now()}`,
      epoch:root.TACreationRecords?.epoch(),
      route,
      ...workRecord,
      task: opts.task || "test",
      label: redact(opts.label || "接口测试"),
      status: "running",
      phase: 'waiting',
      bytesReceived: 0,
      httpStatus: null,
      idleMs: Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : config.idleMinutes * 60000,
      profileId: profile.id, profileName: filter.strict(profile.name), provider: providers.providerLabel(providers.getProvider(config.providerId)),
      ...(opts.basePresetMeta?.active && {basePreset:{
        name:filter.strict(opts.basePresetMeta.name),count:opts.basePresetMeta.count,
        tokens:opts.basePresetMeta.tokens,profileId:filter.strict(profile.id),
      }}),
      model: redact(config.model),
      reasoningEffort: REASONING_EFFORTS.includes(config.reasoningEffort) ? config.reasoningEffort : 'auto',
      reasoning: "",
      output: "",
      scope: redact(opts.scopeSummary || tr(images.length ? "本次请求包含本地图片。" :
        !opts.task || opts.task==='test' ? "连接测试，没有发送角色卡或世界书。" : '发送范围未记录。')),
      startedAt: new Date().toISOString(),
    };
    records.push(record);
    if(opts.signal)recordsBySignal.set(opts.signal,record);
    if (records.length > 24) records.shift();
    // An upstream can echo a token in text, thoughts or usage. Only publish
    // sanitized snapshots, keeping the raw decoder state local to this call.
    let streamRecord,lastRequestedCap=0;
    function publishProgress(final=false,join=false){
      if (!streamRecord) return {};
      record.phase=streamRecord.phase;
      let {text,reasoning}=final ? separateThoughts({text:streamRecord.output,reasoning:streamRecord.reasoning}) :
        {text:streamRecord.output,reasoning:streamRecord.reasoning};
      let echo=filter.echoed(text) && record.task!=='test';
      if(join && opts.continuation && text.trim()){
        if(opts.semantic){
          // A gateway may ignore the independent JSON request and echo the
          // rest of a header value across the seam. Never use this as output.
          if(!text.trimStart().startsWith('{'))echo ||= filter.echoed(opts.continuation.output+text);
        }else{
          text=root.TAJsonRecovery.join(opts.continuation.output,text);
          echo ||= filter.echoed(text);
        }
      }
      // A preset response can contain untrusted suggestions or hidden text.
      // Publish only counters until validation has produced a safe result.
      if(preset){
        if(streamRecord.usageStats)record.usageStats=providers.normalizeUsage(streamRecord.usageStats);
        const stop=streamRecord.stopReason;
        if(/^(?:stop|end_turn|complete|stop_sequence|length|max_(?:output_)?tokens|refusal|content_filter|safety|toxic)$/i.test(stop))
          record.stopReason=stop;
        return {text:echo?'':redact(text),echo,reasoningOnly:!!reasoning.trim() && !text.trim()};
      }
      record.reasoning=filter.strict(redactImages(reasoning,images));
      record.output=echo ? '' : redact(text);
      for (const key of ['usage','usageStats','stopReason','transportNote'])
        if (key in streamRecord) record[key]=safeMetadata(streamRecord[key]);
      // A connection test can return a model ID equal to a route. Only its
      // short-lived return value has that exemption, never the saved record.
      return {text:record.task==='test' ? redactImages(filter.authored(text,true),images) : record.output,echo};
    }
    const activity = watchActivity(record,record.idleMs,opts.signal,images.length || preset ? null : publishProgress);
    // A desktop Vertex request can be awaiting OAuth inside the transport.
    // Abort its signal immediately on a recipient change, before its POST.
    let changed=false,dispatched=false,attempts=0,compatRetries=0;
    const onConnection=()=>{
      try{checkConnection(expected,true);}
      catch{changed=true;activity.close();}
    };
    if(expected!==undefined)root.addEventListener?.('quilvori-credential-status',onConnection);
    try {
      const protocols = config.protocol === 'auto' ? ['responses','chat'] : [config.protocol];
      let result;
      for (let index = 0; index < protocols.length; index += 1) {
        const protocol = protocols[index];
        record.protocol = protocol;
        const url = providers.requestUrl(config,protocol);
        const build = turns => requestBody(protocol,turns,config,record,opts.creative,outputLimit,
          opts.json ?? isLongTask(record.task),images.length ? undefined : opts.prefix,!!opts.continuation,opts.authoringBudget,windowSize,opts.sampling,opts);
        const body = opts.continuation && !opts.semantic ? continuationBody(build,messages,wireLimit,record,opts.anchorIndex) : build(messages);
        let previousOutputCap;
        const request = async () => {
          // A rejected option or endpoint can change the wire budget, but
          // negotiation is still part of the same reserved user request.
          const compatRetry=compatRetries>0;
          const payload = JSON.stringify(body);
          if (isCopilot(opts.task) && payload.length > root.TAReferenceScope.requestLimit)throw new Error(tr('copilot.limit'));
          if (payload.length > wireLimit) throw tooLarge(opts.task);
          const budget=wireBudget(body,payload,protocol,config,record,info,
            attempts===0 ? opts.measuredInputTokens : undefined,previousOutputCap,presetInput?.mode);
          previousOutputCap ||= budget.outputCap;
          if(!budget.fits)throw Object.assign(Error(tr(budget.reason)),{
            code:budget.outputCapOmitted || budget.uncertainWindow?'budget-uncertain':'budget-exceeded'});
          if(!compatRetry && opts.maxAttempts!=null && attempts>=opts.maxAttempts)throw Object.assign(Error(tr('本轮请求次数已用完，可以继续手动编辑。')),{code:'budget'});
          // A revision-checked local reservation may wait for IndexedDB.
          // Start the provider's first-byte clock only after that write.
          activity.begin(!compatRetry && !!opts.onAttempt);
          if(expected!==undefined)opts.beforeSend?.();
          checkConnection(expected,true);
          activity.signal.throwIfAborted();
          if(!compatRetry)attempts++;
          if(!compatRetry && opts.onAttempt){
            await opts.onAttempt(attempts,budget);
            activity.signal.throwIfAborted();
            checkConnection(expected,true);
            activity.startTimer();
          }
          // A compatibility retry may remove the cap from the final payload.
          lastRequestedCap=budget.outputCap;
          if(preset)root.TAChatPresetAI.checkInput(record.task,presetInput);
          if(!profileRow(registry(),profile.id))throw missingProfile();
          opts.checkBasePreset?.();
          const response=await providers.request(config,url,{
            method:'POST',signal:activity.signal,body:payload,
            headers:{'Content-Type':'application/json', Accept:'text/event-stream, application/json'},
            // A desktop request can still be cancelled during local authorization.
            onDispatch(){dispatched=true;opts.onDispatch?.();},
          });
          if(!response.ok)dispatched=false;
          activity.headers(response.status);
          return response;
        };
        let response, detail;
        for (;;) {
          response = await request();
          if (response.ok) break;
          detail = await errorDetail(response,activity,config);
          if (images.length && [400,422].includes(response.status) &&
              /image|vision|multimodal|inline[\s_]*data|图片|视觉|多模态/i.test(detail) &&
              /unsupported|not (?:support|allow|accept|enable|permi)|does(?:n.t| not) (?:support|accept)|only|unknown|unexpected|invalid.*(?:type|field)|不支持|不接受/i.test(detail)) {
            throw new Error(tr('当前模型不支持图片输入，请在设置中切换到视觉模型后重试。'));
          }
          if (compatRetries>=MAX_COMPAT_RETRIES || !providers.retryWithoutOption(body,protocol,config,record,response.status,detail)) break;
          compatRetries++;
        }
        if (!response.ok) {
          if (response.status === 400 && record.reasoningEffort !== 'auto' &&
              (/reasoning|effort/i.test(detail) || (nativeGemini && /thinking|include[\s_-]*thoughts/i.test(detail)))) {
            throw new Error(images.length ? tr(unsupportedEffort) : `${tr(unsupportedEffort)} ${detail}`);
          }
          if (
            compatRetries < MAX_COMPAT_RETRIES && index + 1 < protocols.length &&
            ([405,501].includes(response.status) ||
              (response.status === 404 && !/model[_\s-]?not[_\s-]?found|unknown model|model.*(not found|does not exist)|模型.*不存在/i.test(detail)))
          ){
            compatRetries++;
            continue;
          }
          if (images.length) throw new Error('HTTP '+response.status+' · '+tr('图片请求失败，请检查模型设置后重试。'));
          throw providers.diagnose(detail,config,response.status);
        }
        streamRecord={...record};
        await streamResult(response,protocol,streamRecord,activity);
        dispatched=false;
        result=publishProgress(true,true);
        break;
      }
      if(result.echo)throw Object.assign(Error(tr(headerEcho)),{code:'header-echo'});
      if (!result.text.trim()) {
        const reasoningOnly = result.reasoningOnly || !!record.reasoning.trim();
        record.emptyReason = reasoningOnly ? 'reasoning' : 'empty';
        const message = reasoningOnly
          ? reasoningAdvice(record.stopReason)
          : tr('模型没有返回正文，原稿已保留。');
        throw Object.assign(new Error(message), {
          code: 'empty-output',
          emptyReason: record.emptyReason,
          ...(reasoningOnly ? {suggestLowerEffort: true} : {}),
        });
      }
      if(streamRecord)observeCompletion(profile.id,config,info,streamRecord,lastRequestedCap);
      record.status = record.task==='test' ? 'received_raw' : 'received';
      record.finishedAt = new Date().toISOString();
      // The final work receipt must hash the merged document, never the delta.
      if(!opts.semantic)notify(record);
      return {text:result.text,record,filter};
    } catch (error) {
      const timeout = activity.timeoutCode;
      const partial=publishProgress(true,error.code==='incomplete-output' || error.code==='header-echo');
      if(partial.echo && !activity.signal.aborted && error.code!=='safety-blocked')
        error=Object.assign(Error(tr(headerEcho)),{code:'header-echo'});
      if(changed)error=changedConnection();
      record.status = activity.signal.aborted && !timeout && !changed ? 'cancelled' : 'error';
      if (timeout === 'first-byte-timeout') record.error = tr('等待接口首个数据包超时。可在模型设置延长空闲等待。');
      else if (timeout === 'idle-timeout') record.error = tr('接收中途超时。接口已停止传输，已收到的内容可在任务记录中查看。');
      else if (record.status === 'cancelled') record.error = tr('已停止，原稿已保留。');
      else if(preset && error.code==='safety-blocked')record.error=tr('模型服务商已因安全策略拦截本次请求，原稿已保留。请调整措辞或更换模型后重试。');
      else if(preset && (streamRecord || record.httpStatus>=400) &&
          !['empty-output','budget-uncertain','budget-exceeded','chatPreset.private'].includes(error.code))
        record.error=tr(error.code==='incomplete-output'?'预设回复不完整，请缩小范围后手动重试。':'模型未完成任务。');
      else record.error = tr(error.message);
      if (timeout && record.httpStatus >= 400) record.error = 'HTTP ' + record.httpStatus + ' · ' + record.error;
      record.error = cleanError(redactImages(record.error,images),config);
      record.errorCode = timeout || (record.status === 'cancelled' ? 'cancelled' : error.code || 'request-failed');
      record.finishedAt = new Date().toISOString();
      const lengthStop=record.errorCode==='incomplete-output' && providers.isLengthStop(record.stopReason);
      if(streamRecord && lengthStop)
        observeTruncation(profile.id,config,info,streamRecord,lastRequestedCap);
      retainRequest(record,messages,{...opts,interrupted:!!error.interrupted},filter);
      // A lost stream, a provider refusal and a full completion budget need
      // different remedies. Only a provider length signal identifies the last.
      if (lengthStop && (partial.reasoningOnly || !record.output.trim() && record.reasoning.trim())) {
        record.emptyReason='reasoning';
        record.error=reasoningAdvice(record.stopReason);
      } else if (lengthStop && !preset) {
        const limit=tr('回复达到模型单次输出上限（含思考 Token），已被截断。上下文窗口超限则指输入和预留输出合计超过窗口大小。');
        const action=record.recovery?.round<MAX_CONTINUATION_ROUNDS ? tr('可一键续写，或查看本次原稿。') :
          record.output.trim() ? tr('可在任务记录中查看本次原稿。') : tr('本次没有生成正文，请缩小范围后重试。');
        record.error=limit+' '+action;
      }
      const hint=basePresetHint(record);
      if(hint)record.error+=' '+filter.strict(hint);
      if(!opts.continuation)await root.TACreationRecords?.save(record);
      notify(record);
      const wrapped = new Error(record.error);
      wrapped.code = record.errorCode;
      wrapped.recordId = record.id;
      if(record.httpStatus>=400)wrapped.httpStatus=record.httpStatus;
      if(error.interrupted)wrapped.interrupted=true;
      if(dispatched && !changed && record.status!=='cancelled' && (timeout || error.interrupted ||
        ['network','cors','timeout','request-failed','ECONNRESET','ENETDOWN'].includes(error.code) ||
        error.name==='TypeError'))wrapped.outcomeUnknown=true;
      if(record.emptyReason)wrapped.emptyReason=record.emptyReason;
      if(error.suggestLowerEffort || (lengthStop && record.emptyReason==='reasoning'))wrapped.suggestLowerEffort=true;
      wrapped.name = timeout ? 'TimeoutError' : record.status === 'cancelled' ? 'AbortError' : 'Error';
      throw wrapped;
    } finally {
      if(expected!==undefined)root.removeEventListener?.('quilvori-credential-status',onConnection);
      activity.close();
    }
  }
  // Recovery keeps the local task input and an opaque recipient ID. The
  // next send repeats the same pin masking and stable/dynamic projection.
  // Never serialize connection settings, credentials, headers or image blocks.
  function removeSecrets(text, secrets) {
    if (typeof text!=='string') return text;
    // A local server may use a one-letter key or a numeric header. Preserve
    // property names, authored words and numbers when filtering model output.
    for (const secret of secrets) {
      if (secret.length>=8 || text===secret) text=text.split(secret).join('[redacted]');
    }
    return text.replace(/-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-]*PRIVATE KEY-----|$)/gi,'[redacted]');
  }
  function safeText(text, secrets) {
    if (typeof text!=='string') return text;
    text=removeSecrets(text,secrets);
    for (const secret of secrets) if (secret.length<8) {
      const literal=secret.replace(/[.*+?^$()|[\]{}\\]/g,'\\$&');
      text=text.replace(new RegExp('(?<![\\w-])'+literal+'(?![\\w-]|"\\s*:)', 'g'),'[redacted]');
    }
    return text.replace(/\bBearer\s+[^\s"',;<>}\]]+/gi,'Bearer [redacted]')
      .replace(/(["']?(?:private_key|x-goog-api-key|x[-_]api[-_]key|api[-_ ]?key|access_token|authorization)["']?\s*[:=]\s*["']?)[^\s,;"'}]+/gi,'$1[redacted]');
  }
  function continuedOutput(task,result,filter) {
    // Only persist protocol fields. Validator diagnostics are local, not model input.
    const document=task==='edit' ? {changes:result.changes} :
      task==='pair-review' ? {summary:result.summary,suggestions:result.suggestions} : result;
    const text=JSON.stringify(document);
    if(filter.echoed(text) || filter.authored(text)!==text)throw Object.assign(Error(tr(headerEcho)),{code:'header-echo'});
    return text;
  }
  // Standalone model consumers may not load TAStore. Compare only parsed JSON.
  function sameJsonValue(a,b) {
    if (a===b) return true;
    if (Array.isArray(a)) return Array.isArray(b) && a.length===b.length && a.every((v,i)=>sameJsonValue(v,b[i]));
    if (!object(a) || !object(b)) return false;
    const keys=Object.keys(a);
    return keys.length===Object.keys(b).length && keys.every(k=>Object.hasOwn(b,k) && sameJsonValue(a[k],b[k]));
  }
  function continuationContent(task,text) {
    const doc=JSON.parse(text);
    if(task!=='edit')return doc;
    // Validation permits separate changes to different fields of one target.
    // Compare both sides in the same groups without altering the saved response.
    const groups=Object.create(null),idKey=root.TAStore?.idKey ?? String;
    for(const {target,id,fields} of doc.changes){
      const key=JSON.stringify([target,idKey(id)]);
      Object.assign(groups[key] ??= Object.create(null),fields);
    }
    return groups;
  }
  function retainRequest(record, messages, options, filter) {
    if (!['edit','pair-review'].includes(record.task) && !record.task.startsWith('create:') && !blueprintTask(record.task)) return;
    if (!['invalid-output','incomplete-output'].includes(record.errorCode) || !record.output.trim()) return;
    const sysIdx=options.coreInstructionIndex ?? 0,userIdx=options.payloadIndex ?? 1;
    if (messages[sysIdx]?.role!=='system' || messages[userIdx]?.role!=='user' ||
        messages.some(message=>typeof message.content!=='string')) return;
    try {
      const context=JSON.parse(options.localContext ?? messages[userIdx].content);
      if (!object(context)) return;
      // A partial pass cannot be delivered as a standalone card or book.
      if(context.characterPass || context.worldOutline)return;
      const data={instruction:messages[sysIdx].content,context,creationInput:options.creationInput,profileId:options.profileId,
        // A direct caller may not have attached the Studio's creationInput.
        // Preserve its local selections so resumed requests mask the same text.
        ...(!options.creationInput?.writingSelections && options.writingSelections?.some(item=>
          item.priority==='verbatim' || item.priority==='verbatim-patch') && {writingSelections:options.writingSelections}),
        draftId:options.draftId,preview:options.continuation?.recovery.preview,
        origin:options.continuation?.recovery.origin || record.id,
        batch:record.workBatch ?? options.workBatch,round:(options.continuation?.recovery.round ?? -1)+1};
      if(filter.echoed(JSON.stringify(data))){omitSnapshot(record);return;}
      if(blueprintTask(record.task) && /data\s*:\s*image\/[^,]*;\s*base64\s*,/i.test(JSON.stringify(data))){
        omitSnapshot(record);return;
      }
      const request=JSON.parse(JSON.stringify(data,(name,item)=>
        /^(?:private_key|x-goog-api-key|api[_-]?key|authorization|access_token|x-api-key)$/i.test(name) ? '[redacted]' : filter.authored(item)));
      // Invalid business results and ambiguous/malformed documents cannot be fixed by appending text.
      const prefix = root.TAJsonRecovery.inspect(record.task,record.output);
      if (prefix.closed && !prefix.openFence && record.errorCode!=='incomplete-output')return;
      if(blueprintTask(record.task)){
        // Never replay a half JSON document. Only advance the recovery
        // claim if we have new, validated text or a complete directory row.
        if(!prefix.payload)return;
        request.discarded=prefix.discarded;
        if(record.task==='world-blueprint:entry-continue'){
          if(!options.semantic || !prefix.payload.continuation)return;
          if(Object.hasOwn(prefix.payload,'done') && typeof prefix.payload.done!=='boolean')return;
          const delta={continuation:prefix.payload.continuation,done:false};
          const merged=root.NIJANCreationOutput.mergeContinued(record.task,options.semantic.base,delta);
          continuedOutput(record.task,merged,filter);
          request.partialContent=merged.content;
        }else if(record.task==='world-blueprint:entry'){
          request.partialContent=root.NIJANAI.validate(record.task,prefix.payload).content;
        }else{
          if(!prefix.payload.rows.length)return;
          const base=options.semantic?.base ?? {rows:[]};
          const merged=root.NIJANCreationOutput.mergeContinued(record.task,base,prefix.payload,request.context,true);
          if(options.semantic)record.output=continuedOutput(record.task,merged,filter);
        }
        record.recovery=request;
        return;
      }
      if(options.semantic){
        const {base}=options.semantic;
        // A delta may lack required fields (e.g. the card name) already in
        // the base. Validate the union before handing off the recovery claim.
        const merged=prefix.payload ? root.NIJANCreationOutput.mergeContinued(record.task,base,prefix.payload,
          outgoingInput(record.task,context,options)) : base;
        const nextText=continuedOutput(record.task,merged,filter);
        // An interrupted stream with no newly validated content must not consume a continuation round.
        if(options.interrupted){
          const baseText=continuedOutput(record.task,base,filter);
          const same=root.TAStore?.sameValue ?? sameJsonValue;
          if(!prefix.payload || same(continuationContent(record.task,nextText),continuationContent(record.task,baseText)))return;
        }
        record.output=nextText;
        record.errorCode='incomplete-output';
        request.discarded=prefix.discarded;
        if(Object.hasOwn(root.NIJANAI.CARD_FIELDS,prefix.incompleteField))request.incompleteField=prefix.incompleteField;
      } else if (options.interrupted && options.continuation && record.output===options.continuation.output) {
        return;
      }
      record.recovery=request;
    } catch { /* Keep the original diagnostics even if this is not a single resumable JSON prefix. */ }
  }
  const resuming = new WeakSet();
  async function continueOutput(source, options={}) {
    const request=source?.recovery;
    if (!request || source.status!=='error' || request.nextId || request.delivered ||
        !Number.isInteger(request.round) || request.round<0 || request.round>=MAX_CONTINUATION_ROUNDS || resuming.has(source))
      throw Error(tr('本次输出已无法继续补全。'));
    resuming.add(source);
    const signal=options.signal || new AbortController().signal;
    const previous=recordsBySignal.get(signal);
    let settle,finished=false;
    async function finishContinuation(delivered){
      if(finished)return;
      finished=true;
      const next=recordsBySignal.get(signal);
      const retry=next?.status==='error' && next.recovery?.origin===request.origin &&
        next.recovery?.round===request.round+1 && ['incomplete-output','invalid-output'].includes(next.errorCode);
      const handoff=next && next!==previous && next!==source && next.output.trim() &&
        !signal.aborted && (delivered || retry);
      try{
        if(settle)await settle(handoff ? next : undefined);
        else if(handoff)request.nextId=next.id;
        if(handoff)notify(source);
      }finally{resuming.delete(source);}
    }
    try {
      signal.throwIfAborted();
      settle=await root.TACreationRecords?.reserve(source);
      signal.throwIfAborted();
      const semantic=options.mode==='fragment' && !blueprintTask(source.task) ? null :
        root.NIJANCreationOutput?.semanticContinuation?.(source.task,source,request.context);
      if(blueprintTask(source.task) && !semantic)throw Error(tr('本次输出已无法继续补全。'));
      const result=await runTask(semantic?.task ?? source.task,semantic?.input ?? request.context,{
        signal,continuation:source,profileId:options.profileId ?? request.profileId,timeoutMs:options.timeoutMs,
        semantic,json:!!semantic,label:semantic?.task && semantic.task!==source.task ? undefined : source.label,
        workBatch:source.workBatch ?? request.batch,
        workKinds:source.workKinds, creationInput:request.creationInput,draftId:request.draftId,
        writingSelections:request.creationInput?.writingSelections ?? request.writingSelections,
      });
      signal.throwIfAborted();
      const response={result,record:recordsBySignal.get(signal)};
      // The workbench acknowledges only after it has actually kept a preview.
      if(options.deferDelivery)return {...response,finishContinuation};
      await finishContinuation(true);
      return response;
    } catch(error) {
      await finishContinuation(false);
      throw error;
    }
  }
  function separateThoughts({text,reasoning}) {
    const separated = root.TAJsonRecovery.thoughts(text);
    return {text:separated.text,reasoning:[reasoning,separated.reasoning].filter(Boolean).join('\n')};
  }

  function parseJson(raw, strict=false) {
    try {return root.TAJsonRecovery.parse(String(raw || ''),strict);}
    catch {throw Object.assign(new Error(tr('模型返回的内容不是完整 JSON，原稿已保留。请重试或缩小范围。')),{code:'invalid-output'});}
  }
  function parseStrictJson(raw) { return parseJson(raw,true); }
  function taskOutput(task, raw) {
    if(chatPresetTask(task)){
      try{return root.TAJsonRecovery.parseUniqueObject(raw);}
      catch{throw Object.assign(Error(tr('chatPreset.response')),{code:'invalid-output'});}
    }
    if (firstCardTask(task) || visionTask(task) || task==='extract:lore') return parseStrictJson(raw);
    if (["questions", "ideas", "discuss"].includes(task))
      return root.NIJANCreativeDialogue.decode(task, raw);
    return parseJson(raw);
  }
  function recordIgnored(record, keys, filter) {
    if(!keys?.length)return;
    record.ignored=keys.map(filter.strict);
    record.scope+='\n'+tr('已忽略的附带字段')+' · '+record.ignored.join(' / ');
  }
  function taskLabel(task,label,mode){
    const title=typeof label==='string' && label.trim() ? label : '';
    const module=task?.startsWith('create:') && root.NIJANAI.MODULES[task.slice(7)];
    if(module && (!title || title==='创作'+module))return tr(module);
    if(chatPresetTask(task))return tr(root.TAChatPresetAI.taskLabel(task,mode));
    const taskNames={
      'first-card:brief':['整理首卡想法'],'first-card:draft':['写首卡草稿'],'first-card:revise':['局部修改首卡'],
      'vision:prompt':['看图反推生图提示词'], 'vision:appearance':['精准外貌与穿搭档案拆解'], 'vision:consistency':['图文一致性核对'],
      'vision:card':['立绘反推设定'], 'extract:lore':['长文本拆卡'], 'regex:revise':['让 AI 帮我改这条正则'], 'status:design':['AI 一句话做状态栏成品'],
      'pair-review':['pair.title'], 'pair-review:plan':['规划联合精修分组'], 'persona-revise':['persona.aiTitle'],
      'world-blueprint:entry-continue':['续写蓝图条目'],
      'preset:adapt':['预设改配'], 'world-blueprint:outline':['生成目录蓝图'], 'world-blueprint:entry':['按蓝图精写单条'],
      'copilot:clarify':['先核对理解'], 'copilot:revise':['请 AI 改稿'],
      'linked-review':['linked.title'],'source-review':['writing.review'],
      edit:['定向改稿','样稿定向调整'], review:['逻辑与人设检查','人设与设定检查'],
      discuss:['创作沟通'], questions:['创作追问'], ideas:['创作灵感'], utility:['辅助任务'],
      'organize:character':['角色卡整理分栏'], 'organize:world':['世界书条目整理'], test:['连接测试','接口测试'],
    };
    const labels=Object.hasOwn(taskNames,task) ? taskNames[task] : [];
    return !title || labels.includes(title) ? tr(title || labels[0] || '模型请求') : title;
  }
  function isStatusTask(task){return task==='status:design' || task==='create:status';}
  function describeScope(task,label,input,images,base,config){
    const summary=inputScope(task,label,input,images);
    if(base.selfReference)return summary+'\n'+tr('已跳过底层创作预设，避免引用正在编辑的预设。');
    if(!base.active)return summary;
    const name=outputProtection(config).strict(base.name);
    const note=root.TAI18n?.t('model.baseSummary',{name,count:base.count,tokens:base.tokens}) ??
      `底层创作预设 · ${name}（已挂载 ${base.count} 块 · 约 ${base.tokens} Token）`;
    return summary+'\n'+note;
  }
  function inputScope(task,label,input,images=[]){
    const ai=root.NIJANAI, lines=[taskLabel(task,label,input?.mode)];
    if(chatPresetTask(task))return lines[0]+' · '+root.TAChatPresetAI.describeScope(task,input,tr);
    const add=(name,value)=>lines.push(tr(name)+' · '+value);
    if(firstCardTask(task)){
      lines.push(tr(task==='first-card:revise'?'只发送角色名、基调、选中段落、相关原句和修改要求。':
        task==='first-card:brief'?'只发送想法和选中的参考片段。':'只发送想法、参考片段、简报、回答和锁定原句。'));
      return lines.join('\n');
    }
    for(const source of input.writingReferences || [])add('writing.title',source.file+' · '+tr('writing.'+source.use)+' · '+source.excerpts.map(p=>p.location).join(' / '));
    if(authoringTask(task)){
      if(input.card)add('参考角色卡',input.card.name);
      if(task==='preset:adapt'){
        add('预设名称',input.preset.name);
        if(input.book)add('参考世界书',input.book.name+' · '+input.book.entries.length);
        if(input.instruction)add('改配批注（可选）',input.instruction);
      }else{
        const {reference={},current={}}=input;
        if(reference.title)add('世界书',reference.title);
        if(reference.directory)add('条目目录',reference.directory.length+(reference.retained?.length ?? 0));
        if(task==='world-blueprint:entry-continue' && input.tailAnchor)
          lines.push(tr('bp.tailAnchor',{count:Array.from(input.tailAnchor).length}));
        if(reference.existing?.length)add('提供的条目',reference.existing.length);
        const prior=input.priorEntries ?? reference.priorEntries;
        if(prior?.length)add('前序成稿或摘要',prior.length);
        if(current.comment)add('条目名',current.comment);
        if(current.instruction)add('单条批注',current.instruction);
        if(current.stage==='polish')lines.push(tr('润色终稿'));
      }
      for(const source of input.references || input.reference?.references || [])add('writing.title',source.name);
      return lines.join('\n');
    }
    if(isStatusTask(task)){
      const card=input.card || input.created?.character, book=input.created?.world;
      if(card)add('参考角色卡',card.name);
      if(book)add('世界书',book.name);
      if(input.currentDraft)add('花式状态栏',input.currentDraft.title || tr('未命名'));
      return lines.join('\n');
    }
    if(task==='regex:revise'){
      add('当前脚本',input.regex.scriptName);
      lines.push(tr('regexWorkshop.sampleSize',{count:input.sample.length}));
      return lines.join('\n');
    }
    if(visionTask(task)){
      if(task==='vision:card')lines.push(input.fields.map(key=>tr(ai.CARD_FIELDS[key])).join(' / '));
      for (const image of images) {
        const bytes=image.data.length/4*3-(image.data.endsWith('==')?2:image.data.endsWith('=')?1:0);
        lines.push(Number.isSafeInteger(image.width) && Number.isSafeInteger(image.height)
          ? tr('extract.imageSize',{width:image.width,height:image.height,bytes}) : tr('extract.imageBytes',{bytes}));
      }
      return lines.join('\n');
    }
    if(task==='extract:lore'){
      const {chars,tokens}=root.TAContext.estimate(input.sourceText);
      lines.push(tr('publish.size',{chars,tokens}));
      if(input.character)lines.push(tr('角色卡'));
      if(input.world)lines.push(tr('世界书'));
      return lines.join('\n');
    }
    if(task==='linked-review'){
      add('世界书条目',input.change.title);
      for(const part of input.passages)add('角色卡',part.character+' / '+tr(ai.CARD_FIELDS[part.field] || part.field));
      return lines.join('\n');
    }
    if(task==='source-review')return lines.join('\n');
    if(task==='persona-revise') {
      add('persona.titlePage',input.persona.name);
      add('可修改栏位',['名称','persona.aiFieldTitle','描述'].map(tr).join(', '));
      return lines.join('\n');
    }
    if(task.startsWith('create:') && Array.isArray(input.modules) && input.modules.length)
      lines.push(input.modules.map(key=>ai.MODULES[key]).filter(Boolean).map(tr).join(' / '));
    if(input.ideas?.length)add('已采用灵感',input.ideas.map((idea,index)=>(index+1)+'. '+idea).join('\n'));
    if(input.instruction)add('本轮补充',input.instruction);
    if(input.availableCharacters?.length)add('可供模型引用的角色',input.availableCharacters.map(row=>row.name+' (#'+row.id+')').join(', '));
    for(const target of input.targets || []){
      const fields=target.fields.map(key=>tr(ai.CARD_FIELDS[key] || ai.ENTRY_FIELDS[key] || key));
      add('可修改栏位',(target.name ?? target.id)+' · '+fields.join(', '));
    }
    add('参考角色卡',(input.card || input.reference?.card)?.name || tr('未选用'));
    function addBook(title,book) {
      if (!book) return add(title,tr('未选用'));
      const included=book.entries.length, total=book.scope?.totalEntries ?? included;
      const scope=book.scope?.targetEntryIds?.length ? '参考条目（选中原文另外完整发送）' : book.scope?.mode==='selected_entries' ? '选中条目' : '条目';
      add(title,book.name+' · '+included+' / '+total+' · '+tr(scope));
      add('提供的条目',book.entries.map(entry=>entry.comment || entry.id).join(', ') || tr('无'));
    }
    addBook('世界书',input.book || input.reference?.book);
    if(input.reference?.sourceBook) addBook('参考世界书',input.reference.sourceBook);
    return lines.join('\n');
  }
  async function runTask(task, context, options={}) {
    if(checkedPreset(task,context,options)){
      // Only a fresh projection is eligible. In particular, a continuation
      // or an image must never become an unreviewed second input channel.
      options={signal:options.signal,profileId:options.profileId,expectedConnection:options.expectedConnection,
        useFastProfile:options.useFastProfile};
    }
    const images = options?.images ?? [];
    if (!Array.isArray(images)) throw new Error(tr(invalidImage));
    const blocks = images.map(imageBlock);
    if(firstCardTask(task) && (blocks.length || options?.continuation || options?.semantic))throw new Error(tr('pair.outside'));
    let input = context || {};
    if(isCopilot(task)){
      if(blocks.length)throw new Error(tr('pair.outside'));
      root.TAEditorCopilot.checkInput(input);
    }
    if (visionTask(task)) {
      if (!blocks.length) throw new Error(tr(invalidImage));
      input=task==='vision:card' ? root.TAVisionCard.input(input) : root.TAVisionCard.toolInput(task,input);
    }
    if (task==='extract:lore') input=root.TALoreExtractor.input(input);
    if (
      task === "edit" &&
      (!String(input.instruction || "").trim() || !(input.targets || []).length)
    )
      throw new Error("先选择要修改的对象、栏位，并写下要求。");
    if (task === "review" && !input.card && !input.book)
      throw new Error("先选择要检查的角色卡或世界书。");
    if((task==='pair-review' || task==='pair-review:plan') && !input.card && !input.book)throw new Error(tr('pair.choose'));
    if (task === "discuss" && !String(input.instruction || "").trim())
      throw new Error("先写下要和 AI 沟通的内容。");
    if (
      task.startsWith("create:") &&
      !String(input.brief || input.instruction || "").trim()
    )
      throw new Error("先写下创作要求。");
    if (usesStudioBudget(task)) {
      const books = [input.reference?.book, input.reference?.sourceBook];
      if (task === 'create:status') books.push(input.created?.world);
      const limited = books.find(book => book?.scope?.overLimit);
      if (limited) throw tooLarge(task,tr('ref.limit', {count:limited.scope.fitEntries}));
    }
    if (unlocking) await ready;
    const profileId=routing(task,input,options),base=resolveBase(task,input,profileId);
    if(base.missing)throw Object.assign(Error(tr(baseMissing)),{code:'authoring-preset-missing'});
    const selectedProfile=requestProfile(profileId);
    options={...options,profileId};
    if(task==='world-blueprint:entry-continue'){
      const report=inspectRequestBudget(task,input,options);
      const limit=report && providers.smallerEntryLimit(report);
      if(limit)options={...options,blueprintOutputLimit:limit};
    }
    const original=editHistory(task,input);
    input=outgoingInput(task,original,options);
    const serialized=JSON.stringify(input);
    // Snapshot before awaiting the network, even if the editor mutates its
    // original draft while the response is streaming.
    const localContext=original===input || firstCardTask(task) ? serialized : JSON.stringify(original);
    if(isCopilot(task) && editEnvelopeSize(input,task,selectedProfile.id)+root.TAReferenceScope.escapedLength(serialized)>root.TAReferenceScope.requestLimit)
      throw new Error(tr('copilot.limit'));
    const inputLimit=usesStudioBudget(task) ? requestLimit(undefined,selectedProfile.id) : 350000;
    if (serialized.length > inputLimit) {
      if (input.writingReferences?.length) throw tooLarge(task,tr('writing.tooMuch'));
      throw tooLarge(task);
    }
    let writingSelections;
    if (['create:character','create:world'].includes(task) && input.writingReferences?.length && options?.writingSelections?.length) {
      const sources=root.TAWritingSourceSession, selected=sources.snapshot(options.writingSelections);
      // Archive only selections that actually appear in this specific outgoing request.
      if (root.NIJANAI.same(sources.request(selected),input.writingReferences)) writingSelections=selected;
    }
    const resume=options?.continuation,semantic=options?.semantic;
    const currentAdultTone=allowsAdult(selectedProfile.id) && !!root.TAI18n?.prefs?.adult;
    const cachedAdultTone=typeof resume?.recovery?.instruction==='string' && resume.recovery.instruction.includes(adultToneMarker);
    const sameResumeProfile=resume && resume.task===task &&
      (!resume.recovery.profileId || selectedProfile.id===resume.recovery.profileId) &&
      currentAdultTone===cachedAdultTone;
    let instruction=sameResumeProfile ? resume.recovery.instruction :
      systemPrompt(root.NIJANAI.prompt(task,input),task,selectedProfile.id);
    if(resume && !semantic && !instruction.includes(fragmentRule))instruction+='\n'+fragmentRule;
    const {content,prefix}=blocks.length ? {content:[...blocks,{type:'text',text:serialized}]} : taskSegments(input,task);
    options={...options,profileId:selectedProfile.id,localContext:semantic?.original ? JSON.stringify(semantic.original) : localContext,
      prefix,authoringBudget:authoringBudget(task,input,options)};
    const core=[{role:'system',content:instruction},{role:'user',content}];
    if (semantic?.prompt) core.push({role:'user',content:semantic.prompt});
    else if (resume && !semantic) core.push({role:'assistant',content:resume.output},
      {role:'user',content:'【虚构故事手稿续写】上一条虚构文学与互动角色卡编辑任务的 JSON 输出被截断。请继续完成同一手稿编辑任务，紧接最后一个字符，只写剩余片段，完成原请求的同一个 JSON。不要重复前文、重新开始或添加说明。'});
    const {messages,basePresetMeta,...order}=root.TAAuthoringPreset.assemble(base,core,{json:options.json,fragment:!!resume && !semantic});
    options={...options,...order,measuredInputTokens:base.active?undefined:options.measuredInputTokens};
    // A credential flush or quota reservation can yield to edits before POST.
    if(base.active)options.checkBasePreset=()=>{
      const live=resolveBase(task,input,profileId);
      if(!live.active || !sameJsonValue(base.pre,live.pre) || !sameJsonValue(base.post,live.post))
        throw Object.assign(Error(tr('底层创作预设已变化，请重新确认后再发送。')),{code:'authoring-preset-changed'});
    };
    const partialTask=task==='create:character' && input.characterPass || task==='create:world' && input.worldOutline;
    const response = await requestResult(messages,
      Object.assign({}, options, {
        task,basePresetMeta,
        ...(firstCardTask(task) || visionTask(task) || task==='extract:lore' || task==='pair-review:plan' || isStatusTask(task) || authoringTask(task) ? {label:taskLabel(task,options?.label,input?.mode)} : {}),
        creative: creativeTask(task),
        json: options?.json ?? true,
        workRecord: partialTask ? null : ['create:character','create:world'].includes(task) ? {
          workKinds:options?.workKinds || [task.slice(7)],workBatch:String(options?.workBatch ?? ''),workBrief:input.brief || '',
          ...(options?.workRun ? {workRun:options.workRun,workSelection:options.workSelection} : {}),
        } : task.startsWith('create:') && options?.workBatch!=null ? {workBatch:options.workBatch} :
          isCopilot(task) ? {work:input.page==='world'
          ? {kind:'book',id:input.reference.book.id,name:input.reference.book.name}
          : {kind:'character',id:input.reference.card.id,name:input.reference.card.name}} : task === 'edit' && input.targets?.length ? {work:input.targets[0].target === 'entry'
          ? {kind:'book', id:input.bookId, name:input.reference?.book?.name}
          : {kind:'character', id:input.targets[0].id, name:input.targets[0].name}} : null,
        scopeSummary:describeScope(task,options?.label,input,images,basePresetMeta,selectedProfile.config),
      }),
      chatPresetTask(task)?input:undefined,
    );
    const {filter}=response;
    try {
      let result;
      if(semantic){
        const delta=blueprintTask(task) ? root.TAJsonRecovery.inspect(task,response.text) : null;
        if(delta && (!delta.closed || delta.openFence))throw Object.assign(Error(tr('本次输出已无法继续补全。')),{code:'incomplete-output'});
        result=root.NIJANCreationOutput.mergeContinued(task,semantic.base,delta?.payload ?? parseJson(response.text),semantic.original ?? input);
        if(task==='world-blueprint:entry-continue'){
          // One explicit continuation performs one request. A complete
          // intermediate JSON object becomes a new, independently resumable draft.
          if(!result.done)throw Object.assign(Error(tr('已保留本段正文，可继续续写。')),{code:'incomplete-output'});
          result={content:result.content};
        }
        response.record.output=continuedOutput(task,result,filter);
      }
      if (response.record.workKinds && root.NIJANCreationOutput) {
        const kind=task.slice(7);
        const report=root.NIJANCreationOutput.collect(result ?? (resume ? parseJson(response.text) : response.text),response.record.workKinds,input);
        recordIgnored(response.record,report.ignored,filter);
        const results=Object.keys(report.results);
        const invalid=report.present.filter(item=>report.errors[item]);
        const terminal=report.code==='needs-input' || report.code==='model-error';
        if(terminal || (!options?.collectWorks && !report.results[kind])){
          throw Object.assign(new Error(report.errors[kind] || report.errors[invalid[0]] || '模型没有返回正文，原稿已保留。'),{code:report.code || 'invalid-work'});
        }
        const problems=new Set(invalid);
        if(!report.results[kind])problems.add(kind);
        // A completed reply can contain only the other work. The archive already offers it for manual recovery.
        let recoverable=results.length>0;
        if(!recoverable && report.ignored.length){
          const extras=root.NIJANCreationOutput.collect(response.text,report.ignored,input);
          recoverable=Object.keys(extras.results).length>0;
        }
        response.record.status=!recoverable ? 'error' : problems.size ? 'partial' : 'validated';
        response.record.error=filter.strict([...problems].map(key=>report.errors[key]).filter(Boolean).join(' · '));
        response.record.result=report.results[kind];
        if(recoverable && writingSelections){
          const snapshot=JSON.stringify(writingSelections);
          if(filter.authored(snapshot)!==snapshot)omitSnapshot(response.record);
          else {
            response.record.writingSelections=writingSelections;
            if(inputLimit>350000)response.record.writingLimit=inputLimit;
          }
        }
        if(!recoverable && report.code==='invalid-output'){
          response.record.errorCode=report.code;
          retainRequest(response.record,messages,options || {},filter);
          const hint=basePresetHint(response.record);
          if(hint){
            const suffix=' '+filter.strict(hint);
            response.record.error+=suffix;
            for(const key of Object.keys(report.errors))report.errors[key]=filter.strict(report.errors[key])+suffix;
          }
        }
        if(!resume)await root.TACreationRecords?.save(response.record);
        notify(response.record);
        if(options?.collectWorks)return {...report,sourceKey:response.record.sourceKey,recordId:response.record.id};
        return report.results[kind];
      }
      if(partialTask){
        result=root.TACreationAdaptive.decode(input,parseStrictJson(response.text));
      }else if(!semantic){
        let parsed=taskOutput(task,response.text);
        if (!firstCardTask(task) && !options?.collectWorks && root.NIJANCreationOutput) {
          const normalize=root.NIJANCreationOutput.normalizeTask ||
            ((task.startsWith('create:') || task==='status:design' || task==='regex:revise') ? root.NIJANCreationOutput.normalizeModule : null);
          if (normalize) {
            const normalized=normalize(task,parsed,input);
            parsed=normalized.result;
            recordIgnored(response.record,normalized.ignored,filter);
          }
        }
        result = root.NIJANAI.validate(task,parsed,firstCardTask(task) ? options.validateContext ?? input : input);
      }
      if (task==='regex:revise') {
        const runner=root.TARegexRunner.createRunner(), signal=options?.signal;
        signal?.throwIfAborted();
        signal?.addEventListener('abort',runner.cancel,{once:true});
        try {
          result.trial=await root.TARegexWorkshop.compareRevision(runner,input.regex,result.regex,input.sample);
          signal?.throwIfAborted();
        } finally { signal?.removeEventListener('abort',runner.cancel); }
      }
      const incompleteReview=(task==='pair-review' || task==='edit') && result.omitted?.length;
      if(incompleteReview){
        result.recordId=response.record.id;
        result.rawReply=filter.strict(response.text);
      }
      const partial=result.lockedSkipped?.length || incompleteReview || (chatPresetTask(task) && result.omitted?.length) ||
        (['linked-review','source-review'].includes(task) && result.omitted>0);
      response.record.status = partial ? "partial" : "validated";
      if(chatPresetTask(task)){
        // History must not own the live proposal's authority or keep its
        // private source document alive through the validation WeakMap.
        response.record.output=JSON.stringify(result);
        response.record.result=JSON.parse(response.record.output);
      }else response.record.result=result;
      if (task === "review" && !blocks.length) {
        if(filter.authored(serialized)!==serialized)omitSnapshot(response.record);
        else response.record.reviewSource=serialized;
      }
      notify(response.record);
      return result;
    } catch (error) {
      if(error.code==='header-echo')response.record.output='';
      response.record.status =
        error.code === "needs-input" ? "needs_input" : "error";
      const detail=typeof error.detail==='string' && error.detail.trim() ? filter.strict(error.detail.trim()) : '';
      if(detail)error.detail=detail;
      response.record.error = filter.strict([tr(error.message),detail].filter(Boolean).join(' · '));
      error.message = filter.strict(error.message);
      response.record.errorCode = error.code || 'invalid-output';
      retainRequest(response.record,messages,options || {},filter);
      const hint=basePresetHint(response.record);
      if(hint){
        response.record.error+=' '+filter.strict(hint);
        error.message+=' '+filter.strict(hint);
      }
      if(!resume)await root.TACreationRecords?.save(response.record);
      notify(response.record);
      error.code ||= response.record.errorCode;
      error.recordId = response.record.id;
      throw error;
    }
  }
  async function listModels({signal, profileId}={}) {
    if (unlocking) await ready;
    const active=requireProfile(registry(),profileId);
    const config=configOf(active.config), revision=++catalogRevision, epoch=generation;
    if (codec) await flushCredentials();
    providers.validateConnection(config,false);
    const controller=new AbortController(), cancel=()=>controller.abort();
    const timer=setTimeout(cancel,20000);
    if (signal?.aborted) cancel();
    else signal?.addEventListener('abort',cancel,{once:true});
    try {
      const rows=new Map(), seenTokens=new Set();
      let cursor='';
      for (let page=0;page<5;page++) {
        const url=providers.requestUrl(config,config.protocol,'models',cursor);
        const response=await providers.request(config,url,{method:'GET',signal:controller.signal});
        if (!response.ok) throw providers.diagnose(await errorDetail(response,controller,config),config,response.status);
        const result=providers.catalogPage(await response.json(),config);
        controller.signal.throwIfAborted();
        const secrets=providers.secrets(config,false);
        for (const row of result.rows) {
          if (rows.has(row.id)) continue;
          // A broken gateway must not turn echoed authentication into a saved model ID.
          if ([row.id,row.displayName].some(text=>privateMaterial.test(text) || removeSecrets(text,secrets)!==text))
            throw providers.fail('protocol-error');
          rows.set(row.id,row);
        }
        cursor=result.cursor;
        if (!cursor || seenTokens.has(cursor)) break;
        seenTokens.add(cursor);
      }
      const current=registry(), currentRow=current.profiles.find(p=>p.id===active.id);
      function checkTarget() {
        controller.signal.throwIfAborted();
        if (epoch!==generation || revision!==catalogRevision || !currentRow || (followsActive(profileId) && current.active.id!==active.id) || !sameCatalog(currentRow.config,config))
          throw new Error(tr('配置已变化，请重新连接'));
      }
      checkTarget();
      catalogs.set(currentRow,rows);
      currentRow.models=Array.from(rows.values()).slice(0,10000);
      cacheSelection(currentRow);
      persist(current);
      if (codec) { await flushCredentials(); checkTarget(); }
      return [...rows.keys()];
    } catch (error) {
      if (controller.signal.aborted) throw providers.fail(signal?.aborted?'cancelled':'timeout');
      throw providers.diagnose(error,config);
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort',cancel);
    }
  }
  async function connect(options) {
    const models=await root.NIJANModel.listModels(options);
    const {providerId,protocol,model}=load(options?.profileId);
    return {providerId,provider:providers.providerLabel(providers.getProvider(providerId)),protocol,models,
      selectedModel:protocol==='gemini'?geminiModelId(model):model};
  }
  async function countTokens(messages, {signal,preserveOrder=false,payloadIndex=1,prefix,task} = {}) {
    const available = tokenCountAvailability();
    if (!available.ok) return available;
    const config = load(), controller = new AbortController();
    let timedOut = false, images=[];
    const cancel = () => controller.abort();
    if (signal?.aborted) cancel();
    else signal?.addEventListener('abort',cancel,{once:true});
    const timer = setTimeout(()=>{timedOut=true;cancel();},config.idleMinutes * 60000);
    try {
      controller.signal.throwIfAborted();
      messages=checkedMessages(messages);
      images=messages.flatMap(message=>Array.isArray(message.content)?message.content.filter(part=>part.type==='image'):[]);
      providers.validateConnection(config);
      const url=providers.requestUrl(config,config.protocol,'count'), body=providers.countBody(messages,config,preserveOrder,payloadIndex,prefix,task);
      if (!body) return {ok:true,tokens:0};
      const response=await providers.request(config,url,{method:'POST',signal:controller.signal,
        headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
      if (!response.ok) throw providers.diagnose(await errorDetail(response,controller,config),config,response.status);
      const raw = await responseText(response,controller,65536);
      let data;
      try { data = JSON.parse(raw); }
      catch { throw new Error(tr('接口未返回完整的 JSON 响应。')); }
      if (data?.error) throw new Error(data.error.message || tr('接口未返回有效的 Token 数。'));
      const tokens = config.protocol === 'anthropic' ? data?.input_tokens : data?.totalTokens;
      if (!Number.isSafeInteger(tokens) || tokens < 0) throw new Error(tr('接口未返回有效的 Token 数。'));
      return {ok:true,tokens};
    } catch (error) {
      if (timedOut) return {ok:false,code:'timeout',message:tr('精准测算超时，请重试。')};
      if (controller.signal.aborted) return {ok:false,code:'cancelled',message:tr('已取消精准测算。')};
      return {ok:false,code:'request-failed',message:cleanError(redactImages(error.message,images),config)};
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort',cancel);
      controller.abort();
    }
  }
  async function askJson(task, user, signal, options={}) {
    const staticPart=typeof options.staticPrefix==='string' ? options.staticPrefix :
      options.staticPrefix==null ? '' : canonicalJson(options.staticPrefix);
    const dynamicPart=typeof user==='string' ? user : JSON.stringify(user);
    const prefix=staticPart ? {staticPart,dynamicPart} : undefined;
    const response = await requestResult(
      [{role:'system',content:systemPrompt(task)},
        {role:'user',content:prefix ? staticPart+'\n\n'+dynamicPart : dynamicPart}],
      {signal,profileId:options.profileId,prefix,task:options.task || 'utility',json:true,label:options.label || '辅助任务',
        scopeSummary:options.scopeSummary,expectedConnection:options.expectedConnection,beforeSend:options.beforeSend},
    );
    try {
      let result = parseJson(response.text);
      if (root.NIJANCreationOutput?.unwrapEnvelope) {
        const unwrapped = root.NIJANCreationOutput.unwrapEnvelope(result);
        result = unwrapped.result;
        recordIgnored(response.record, unwrapped.ignored, response.filter);
      }
      if(result?.unsure || result?.status==='needs_input'){
        throw Object.assign(new Error(result.question || "模型需要补充信息。"),{code:"needs-input"});
      }
      if(result?.error || result?.status==='error')throw new Error(typeof result.error==='string'?result.error:'模型未完成任务。');
      response.record.status="validated";
      return result;
    } catch(error) {
      response.record.status=error.code==='needs-input'?'needs_input':'error';
      response.record.error=error.message=response.filter.strict(error.message);
      throw error;
    } finally {
      notify(response.record);
    }
  }
  async function testMessage(message, {signal, profileId}={}) {
    return (
      await complete([{ role: "user", content: message || "请只回复：收到" }], {
        label: "连接测试", signal, profileId,
      })
    ).text;
  }
  async function chat(messages, options) {
    const reply=await complete(messages,{...options,sampling:options?.sampling && {...options.sampling},task:'playtest',creative:true,
      label:options?.label || tr('沙盒试聊'),scopeSummary:options?.scopeSummary || tr('playtest.scope')});
    reply.record.status='received_raw';
    notify(reply.record);
    return reply;
  }
  async function semanticFindings(character, book) {
    const result = await runTask(
      "review",
      { card: character, book: book || null },
      { label: "人设与设定检查" },
    );
    return result.items;
  }
  root.NIJANModel = {
    get ready() { return ready; },
    credentialStatus: () => ({pending:credentialDirty,opening:unlocking,issue:credentialIssue,catalogWarning,locked:!!secured?.locked,
      generation,recoverable:!!damage && !unlocking,recoveryToken:damage?.token ?? null,
      recoveryKind:damage?.kind ?? null,recoveryCount:damage?.count ?? 0}),
    flushCredentials, retryCredentials, rebuildCredentials, connectionIdentity,
    load,
    save,
    configured,
    allowsAdult,
    jsonMode,
    systemPrompt,
    writingGuide,
    modelsFromPayload,
    listModels, connect, fetchModels:connect,
    countTokens, tokenCountAvailability,
    complete, imageBlock, editEnvelopeSize, requestLimit, canonicalJson, usageLabel,
    runTask, taskLabel, continueOutput, MAX_CONTINUATION_ROUNDS, effectiveOutputLimit, observedOutput, observedOutputLimit, clearObservedOutput, outputBudget, inspectRequestBudget,
    recordFor:signal=>recordsBySignal.get(signal),
    parseJson,
    askJson,
    testMessage,
    chat,
    semanticFindings,
    profiles, listProfiles, selectProfile, newProfile, capabilities, nextReasoningEffort, lowerReasoningEffort, reasoningAdvice,
    renameProfile, duplicateProfile, deleteProfile, fastProfileId, setFastProfile, isFastTask, effectiveProfileId,
    rememberedModels: ({current=false, profileId}={}) => {
      const row=profileRow(registry(),profileId);
      if (!row) return [];
      return current && catalogs.has(row) ? [...catalogs.get(row).keys()] : row.models.map(item=>item.id);
    },
    history: () => root.TACreationRecords?.history(records) || records.slice(),
    clearHistory: () => {records.length=0;root.TACreationRecords?.reset(root.TALibraryDB?.clearEpoch());},
    lastReasoning: () =>
      records.length ? records[records.length - 1].reasoning : "",
  };
})(typeof globalThis !== "undefined" ? globalThis : window);
