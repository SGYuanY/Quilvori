/* Model transport. Task prompts and write permissions live in ai-tasks.js. */
(function (root) {
  "use strict";
  const KEY = "nijan-model";
  const REASONING_EFFORTS = ['auto', 'none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
  const records = [];
  const recordsBySignal = new WeakMap();
  let sequence = 0;
  const DEFAULT_IDLE_MINUTES = 5;
  const defaults = {baseUrl:'', model:'', key:'', profile:'default', temperature:.7, protocol:'auto', reasoningEffort:'auto', contextWindow:0, idleMinutes:DEFAULT_IDLE_MINUTES};
  function configOf(raw = {}) {
    const cfg = Object.fromEntries(Object.entries(defaults).map(([key, value]) => [key,raw[key] ?? value]));
    cfg.protocol = ['auto','responses','chat','gemini','anthropic'].includes(cfg.protocol) ? cfg.protocol : 'auto';
    if (cfg.protocol === 'anthropic' && cfg.reasoningEffort === 'off') cfg.reasoningEffort = 'none';
    cfg.reasoningEffort = REASONING_EFFORTS.includes(cfg.reasoningEffort) ? cfg.reasoningEffort : 'auto';
    cfg.temperature = Number.isFinite(Number(cfg.temperature)) ? Number(cfg.temperature) : .7;
    cfg.contextWindow = Math.max(0,Math.floor(Number(cfg.contextWindow) || 0));
    const minutes = Number(cfg.idleMinutes);
    cfg.idleMinutes = Number.isFinite(minutes) && minutes >= 1 && minutes <= 60 ? Math.round(minutes) : DEFAULT_IDLE_MINUTES;
    return cfg;
  }
  function defaultRegistry(raw={}) {
    const active={id:'default',name:'Default',config:configOf(raw),models:[]};
    return {profiles:[active],active};
  }
  const codec = root.TAModelKeyCodec;
  const credentialError = '密钥存储不可用。请解锁系统凭据或检查浏览器存储后重试。';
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
  function checkConfig(raw) {
    if(!object(raw))throw new Error(damagedConfig);
    for(const [key,value] of Object.entries(defaults)){
      if(raw[key]==null)continue;
      if(typeof raw[key]!==typeof value && !(typeof value==='number' && typeof raw[key]==='string'))throw new Error(damagedConfig);
    }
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
      if(Object.hasOwn(row,'sealedKey') && (typeof row.sealedKey!=='string' || !row.sealedKey || codec?.malformedEnvelope?.(row.sealedKey)))throw new Error(damagedConfig);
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
    return {raw,reg:{profiles,active:active || profiles[0]}};
  }
  let secured=defaultRegistry(),persisted,transient,damage=null,generation=0;
  let unlocking = false, credentialDirty = false, credentialIssue = '', saveQueue = Promise.resolve();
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
  async function encodeRegistry(reg, expected, {cancel, newSlot=false, priorKeys=envelopes}={}) {
    const saved = [], next = new Map();
    for (const row of reg.profiles) {
      const {key,...config} = row.config;
      let sealed;
      if (key) {
        const prior = priorKeys.get(row.id);
        if (prior?.key === key) sealed = prior.sealed;
        else {
          sealed = await codec.seal(row.id,key);
          if (await codec.open(row.id,sealed) !== key) throw new Error(credentialError);
        }
        next.set(row.id,{key,sealed});
      }
      saved.push({id:row.id,name:row.name,config,models:row.models || [],...(sealed ? {sealedKey:sealed} : {})});
    }
    const index=expected.index+(newSlot ? 1 : 0);
    const revision=root.crypto.randomUUID();
    const {key:privateKey,...settings}=reg.active.config;
    const data = JSON.stringify({...settings,format:2,storageRevision:revision,active:reg.active.id,profiles:saved});
    const publish = async () => {
      if (cancel?.()) return;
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
    };
    if (root.navigator?.locks) await root.navigator.locks.request('quilvori-model-settings',publish);
    else await publish();
  }
  async function openConnections(source) {
    const {raw,reg}=readConnections(source.raw),opened=new Map();
    for (const row of reg.profiles) {
      if (!row.sealedKey) continue;
      const key = await codec.open(row.id,row.sealedKey);
      if(row.config.key && row.config.key!==key)throw new Error(damagedConfig);
      opened.set(row.id,{key,sealed:row.sealedKey});
      row.config = {...row.config,key};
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
    const migrate=source.raw!==null && (raw.format!==2 || Object.hasOwn(raw,'key') ||
      (raw.profiles || []).some(row=>Object.hasOwn(row,'key') || Object.hasOwn(row.config,'key')));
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
      persisted=source;envelopes=opened;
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
      credentialIssue = [damagedConfig,revisionMismatch,credentialConflict,unknownFormat].includes(error.message) ? error.message : credentialError;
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
          credentialIssue = error.message === credentialConflict ? credentialConflict : credentialError;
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
      const {key,...config}=row.config, prior=old.profiles.find(p=>p.id===row.id);
      if(prior?.config.key)config.key=prior.config.key;
      return {...row,config};
    });
    const {key,...settings}=reg.active.config;
    localStorage.setItem(KEY,JSON.stringify({...settings,active:reg.active.id,profiles}));
    transient=reg;
    if (typeof Event === 'function') root.dispatchEvent?.(new Event('quilvori-credential-status'));
  }
  async function flushCredentials() {
    if (unlocking) await ready;
    let pending;
    do { pending=saveQueue; await pending; } while(pending!==saveQueue);
    if (credentialIssue) throw new Error(credentialIssue);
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
        credentialIssue=error.message===credentialConflict?credentialConflict:credentialError;
        if(credentialIssue===credentialConflict)damage=null;
        throw new Error(credentialIssue);
      }finally{
        unlocking=false;root.dispatchEvent?.(new Event('quilvori-credential-status'));
      }
    })();
    ready=job.catch(()=>{});
    return job;
  }
  function load() { return configOf(registry().active.config); }
  function save(next) {
    const reg = registry(), prev = reg.active.config;
    if (reg.locked || unlocking) throw new Error(credentialIssue || credentialError);
    const updated=configOf({...prev,...next});
    if ((prev.baseUrl !== updated.baseUrl || prev.model !== updated.model) && !Object.hasOwn(next || {},'contextWindow')) updated.contextWindow=0;
    if (!credentialIssue && Object.keys(defaults).every(key=>updated[key]===prev[key])) return prev;
    if (prev.baseUrl !== updated.baseUrl || prev.key !== updated.key || catalogProtocol(prev.protocol) !== catalogProtocol(updated.protocol)) reg.active.models = [];
    reg.active.config=updated;
    persist(reg);
    return reg.active.config;
  }
  function profiles() {
    const reg = registry();
    return reg.profiles.map(({id,name}) => ({id,name,active:id===reg.active.id}));
  }
  function selectProfile(id) {
    const reg = registry(), row = reg.profiles.find(p=>p.id===id);
    if (reg.locked || unlocking) throw new Error(credentialIssue || credentialError);
    if (!row) throw new Error('请选择模型配置');
    reg.active = row; persist(reg);
  }
  function newProfile(name) {
    if (!name?.trim()) throw new Error('请输入配置名称');
    const reg = registry();
    if (reg.locked || unlocking) throw new Error(credentialIssue || credentialError);
    reg.active = {id:root.crypto.randomUUID(),name:name.trim(),config:configOf(),models:[]};
    reg.profiles.push(reg.active); persist(reg);
  }
  const geminiModelId = id => id.trim().replace(/^models\//,'');
  function catalogProtocol(protocol) {
    return protocol === 'gemini' || protocol === 'anthropic' ? protocol : 'openai';
  }
  function tokenLimit(...values) {
    for (const value of values) {
      if (typeof value !== 'string' && typeof value !== 'number') continue;
      const n = Number(value);
      if (Number.isSafeInteger(n) && n > 0) return n;
    }
    return 0;
  }
  function metadata(item, protocol) {
    const native = protocol === 'gemini';
    const id = typeof item === 'string' ? item : String((native && item?.name) || item?.id || item?.name || item?.model || '');
    const context = tokenLimit(native && item?.inputTokenLimit, protocol === 'anthropic' && item?.max_input_tokens,
      item?.context_length, item?.context_window, item?.max_context_tokens, item?.max_input_tokens,
      item?.inputTokenLimit, item?.top_provider?.context_length, item?.context);
    const maxOutput = tokenLimit(native && item?.outputTokenLimit, protocol === 'anthropic' && item?.max_tokens,
      item?.max_completion_tokens, item?.max_output_tokens, item?.top_provider?.max_completion_tokens,
      item?.top_provider?.max_output_tokens, item?.outputTokenLimit, item?.maxTokens, item?.max_tokens);
    const offered = item?.supported_reasoning_efforts ?? item?.reasoning?.supported_efforts;
    const recommended = item?.recommended_reasoning_effort ?? item?.default_reasoning_effort ?? item?.reasoning?.default_effort;
    return {id:native ? geminiModelId(id) : id.trim(),context,
      ...(maxOutput ? {maxTokens:maxOutput} : {}),
      ...(protocol === 'anthropic' && typeof item?.display_name === 'string' ? {displayName:item.display_name} : {}),
      efforts:Array.isArray(offered) ? offered.filter(value=>REASONING_EFFORTS.includes(value)) : [], recommended:REASONING_EFFORTS.includes(recommended) ? recommended : ''};
  }
  function capabilities() {
    const row = registry().active;
    const id = row.config.protocol === 'gemini' ? geminiModelId(row.config.model) : row.config.model;
    const report = (row.models || []).find(m=>m.id===id) || metadata(id);
    return {...report,manual:row.config.contextWindow || 0};
  }
  function requestLimit(contextTokens = capabilities().context) {
    // Only a reported model capability expands the wire budget. Manual windows are local estimates.
    return root.TAReferenceScope?.effectiveRequestLimit?.(tokenLimit(contextTokens)) ?? 350000;
  }
  function usesStudioBudget(task) {
    return task?.startsWith('create:') || ['edit','pair-review','discuss','questions','ideas'].includes(task);
  }
  function isLongTask(task) {
    return task?.startsWith('create:') || ['edit','pair-review','extract:lore'].includes(task);
  }
  function tooLarge(task) {
    return new Error(tr(task === 'pair-review' ? 'pair.tooLarge' : '本次请求超过字符上限，请减少参考内容或分批处理。'));
  }
  function apiRoot(url) {
    return String(url || "")
      .trim()
      .replace(/\/+$/, "")
      .replace(/\/(?:chat\/completions|responses|models)$/, "");
  }
  const protocolError = '接口地址需要以 http:// 或 https:// 开头。';
  root.TAI18n?.add?.({[protocolError]:{
    en:'The endpoint must start with http:// or https://.', ja:'接続先の URL は http:// または https:// で始めてください。',
    ru:'Адрес должен начинаться с http:// или https://.', ko:'주소는 http:// 또는 https://로 시작해야 합니다.',
    th:'ที่อยู่ต้องขึ้นต้นด้วย http:// หรือ https://',
  }});
  function checkedApiRoot(url) {
    const base = apiRoot(url);
    if (!/^https?:\/\//i.test(base)) throw new Error(tr(protocolError));
    return base;
  }
  function geminiRoot(url) {
    const base = checkedApiRoot(url);
    let endpoint;
    try { endpoint = new URL(base); }
    catch { throw new Error(tr(protocolError)); }
    // Use only the origin and API path, even if a pasted URL includes a query key.
    const path = endpoint.pathname.replace(/\/+$/,'').replace(/(?:\/(?:openai|models|chat\/completions|responses))+$/i,'');
    return endpoint.origin + path;
  }
  function anthropicRoot(url) {
    let endpoint;
    try { endpoint = new URL(checkedApiRoot(url)); }
    catch { throw new Error(tr(protocolError)); }
    const path = endpoint.pathname.replace(/\/+$/,'').replace(/\/(?:messages(?:\/count_tokens)?|models)$/i,'');
    return endpoint.origin + path;
  }
  function providerRoot(config) {
    if (config.protocol === 'anthropic') return anthropicRoot(config.baseUrl);
    if (config.protocol === 'gemini') return geminiRoot(config.baseUrl);
    return checkedApiRoot(config.baseUrl);
  }
  function modelAuth(config) {
    if (config.protocol === 'anthropic') return {
      'x-api-key':config.key, 'anthropic-version':'2023-06-01',
      ...(!root.nijanDesktop ? {'anthropic-dangerous-direct-browser-access':'true'} : {}),
    };
    return config.protocol === 'gemini' ? {'x-goog-api-key':config.key} : {Authorization:`Bearer ${config.key}`};
  }
  function configured() {
    const config = load();
    return !!(apiRoot(config.baseUrl) && config.model && config.key);
  }
  function tokenCountAvailability() {
    const reg = registry(), config = reg.active.config;
    const notReady = () => ({ok:false,code:'not-ready',message:tr('请先在设置里连接模型并解锁密钥。')});
    if (unlocking || reg.locked || credentialIssue) return notReady();
    if (catalogProtocol(config.protocol) === 'openai')
      return {ok:false,code:'unsupported-protocol',message:tr('精准测算需要 Gemini 或 Claude 原生协议。')};
    if (!config.baseUrl.trim() || !config.model.trim() || !config.key.trim() || credentialDirty) return notReady();
    return {ok:true};
  }
  function modelRows(value, protocol) {
    if (protocol === 'anthropic') {
      const list = Array.isArray(value?.data) ? value.data : [];
      return list.filter(item=>typeof item?.id === 'string' && item.id.trim()).map(item=>metadata(item,protocol));
    }
    const list = Array.isArray(value)
      ? value
      : (value && (value.data || value.models)) || [];
    if (!Array.isArray(list)) return [];
    return list.filter(item => protocol !== 'gemini' || item?.supportedGenerationMethods === undefined ||
      (Array.isArray(item.supportedGenerationMethods) && item.supportedGenerationMethods.includes('generateContent')))
      .map(item=>metadata(item,protocol)).filter(row=>row.id);
  }
  function modelsFromPayload(value, protocol) {
    return [...new Set(modelRows(value,protocol).map(row=>row.id))];
  }
  function allowsAdult() {
    return load().profile !== "strict";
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
  function systemPrompt(task, mode) {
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
    text += mode==='pair-review' || mode==='persona-revise' || isCopilot(mode)
      ? `\n用${language}撰写审阅意见，修改后的字段沿用各自原文的语言，除非用户要求翻译。逐字引用原文，保留 JSON 字段名。`
      : `\n默认用${language}填写新正文、沟通答复和检查报告；用户明确指定语言时以用户要求为准。引用原文保持原样，JSON 字段名保持任务规定的格式。`;
    if (mode && mode.startsWith("create:")) {
      const guide = writingGuide();
      if (!["create:regex", "create:status", "create:backup", "create:graph"].includes(mode)) {
        if (guide.style) text += `\n创作正文参考文风：${guide.style}`;
        text += `\n单段正文目标约 ${guide.count} 字，按该栏用途调整。可选栏位不必填满。`;
      }
      const prefs = (root.TAI18n && root.TAI18n.prefs) || {};
      if (!allowsAdult() || !prefs.adult)
        text += "\n不生成色情或露骨的性内容。";
      else text += "\n亲密设定仅涉及成年人和明确同意，尊重用户指定的边界。";
    }
    return text;
  }
  function notify(record) {
    try {
      root.dispatchEvent(new CustomEvent("nijan-task", { detail: record }));
    } catch (_) {}
  }
  function piece(value) {
    if (typeof value === "string") return value;
    if (Array.isArray(value)) return value.map(piece).join("");
    if (value && typeof value === "object")
      return piece(value.text || value.content || "");
    return "";
  }
  const unsupportedEffort = '当前模型或接口不支持所选推理强度，请换一个档位或选择跟随模型。';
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
  function openAIInput(messages, responses) {
    return messages.map(message => {
      if (!Array.isArray(message.content)) return message;
      const content = message.content.map(part => {
        if (part.type === 'text') return {type:responses ? 'input_text' : 'text',text:part.text};
        const url = 'data:'+part.mimeType+';base64,'+part.data;
        return responses ? {type:'input_image',image_url:url} : {type:'image_url',image_url:{url}};
      });
      return {...message,content};
    });
  }
  const asBlocks = content => typeof content === 'string' ? [{type:'text',text:content}] : content;
  function redactImages(value, images) {
    if (!images.length || !value) return value;
    for (const image of images) value=value.split(image.data).join('[redacted]');
    return value.replace(/data:image\/[^,\s]+;base64,[A-Za-z0-9+/=]+/gi,'[redacted]')
      .replace(/[A-Za-z0-9+/]{12,}={0,2}/g, token => {
        if (images.some(image=>image.data.includes(token))) return '[redacted]';
        return token;
      });
  }
  function geminiInput(messages) {
    const instructions = [], contents = [];
    for (const message of messages) {
      if (message.role === 'system') {
        const text = piece(message.content);
        if (text) instructions.push(text);
        continue;
      }
      const parts = Array.isArray(message.content) ? message.content.map(part=>part.type==='image'
        ? {inlineData:{mimeType:part.mimeType,data:part.data}} : {text:part.text}) : [{text:piece(message.content)}];
      if (!parts.some(part=>part.text || part.inlineData)) continue;
      const role = message.role === 'assistant' ? 'model' : 'user';
      const previous = contents.at(-1);
      if (previous?.role === role) previous.parts.push(...parts);
      else contents.push({role,parts});
    }
    return {...(instructions.length ? {systemInstruction:{parts:[{text:instructions.join('\n\n')}]}} : {}), contents};
  }
  function geminiBody(messages, config, effort, creative) {
    const thinkingConfig = effort === 'none' ? {thinkingBudget:0} : {includeThoughts:true};
    if (effort === 'max') throw new Error(tr(unsupportedEffort));
    else if (effort !== 'auto' && effort !== 'none') thinkingConfig.thinkingLevel = effort.toUpperCase();
    return {
      ...geminiInput(messages), generationConfig:{thinkingConfig, ...(creative ? {temperature:config.temperature} : {})},
    };
  }
  function anthropicInput(messages) {
    const system = [], turns = [];
    for (const message of messages) {
      const role = message.role, text = piece(message.content);
      const mixed = Array.isArray(message.content) && message.content.some(part=>part.type==='image');
      if (!mixed && !text.trim()) continue;
      if (role === 'system') system.push(text);
      else if (role === 'user' || role === 'assistant') {
        const content = mixed ? message.content.map(part=>part.type==='text' ? part :
          {type:'image',source:{type:'base64',media_type:part.mimeType,data:part.data}}) : text;
        const previous = turns.at(-1);
        if (previous?.role !== role) turns.push({role,content});
        else if (typeof previous.content==='string' && typeof content==='string') previous.content += '\n\n'+content;
        else previous.content = [...asBlocks(previous.content),...asBlocks(content)];
      }
    }
    // A nonempty user turn is required even for system-only prompts and imported greetings.
    if (turns[0]?.role !== 'user') turns.unshift({role:'user',content:'.'});
    return {...(system.length ? {system:system.join('\n\n')} : {}), messages:turns};
  }
  const claudeBudgets = {minimal:1024, low:1024, medium:2048, high:4096, xhigh:4096, max:4096};
  const thinkingFallback = '当前模型无法使用扩展思考，已关闭思考继续。';
  const claudeTemperature = config => Math.max(0,Math.min(1,config.temperature));
  function anthropicBody(messages, config, record, creative, outputLimit) {
    const budget = claudeBudgets[record.reasoningEffort] || 0;
    const long = isLongTask(record.task);
    const target = long ? 16384 : Math.max(creative ? 8192 : 4096,budget + 1024);
    const maxTokens = Number.isSafeInteger(outputLimit) && outputLimit > 0 ? Math.min(target,outputLimit) : target;
    const body = {model:config.model,...anthropicInput(messages),max_tokens:maxTokens,stream:true};
    // Claude requires at least 1,024 thinking tokens. Keep 75% for long structured replies.
    const thinkingRoom = long ? Math.floor(maxTokens / 4) : Math.max(1024,maxTokens-1024);
    if (budget && maxTokens > 1024 && thinkingRoom >= 1024) {
      body.thinking = {type:'enabled',budget_tokens:Math.min(budget,thinkingRoom)};
    } else {
      body.temperature = claudeTemperature(config);
      if (budget) record.transportNote = thinkingFallback;
    }
    return body;
  }
  function transportBody(protocol, messages, config, record, creative, outputLimit, json) {
    const effort = record.reasoningEffort;
    const limit = isLongTask(record.task) && outputLimit;
    if (protocol === 'gemini') {
      const body = geminiBody(messages, config, effort, creative);
      if (limit) body.generationConfig.maxOutputTokens = limit;
      if (json) body.generationConfig.responseMimeType = 'application/json';
      return body;
    }
    if (protocol === 'anthropic') return anthropicBody(messages, config, record, creative, outputLimit);
    if (protocol === 'responses') {
      const body = {model:config.model,input:openAIInput(messages,true),stream:true,store:false};
      if (limit) body.max_output_tokens = limit;
      if (json) body.text = {format:{type:'json_object'}};
      if (effort !== 'auto') body.reasoning = {effort};
      return body;
    }
    const body = {model:config.model,messages:openAIInput(messages,false),stream:true};
    if (limit) body.max_completion_tokens = limit;
    if (json) body.response_format = {type:'json_object'};
    if (creative) body.temperature = config.temperature;
    if (effort !== 'auto') body.reasoning_effort = effort;
    return body;
  }
  function isCopilot(task) {return task==='copilot:clarify' || task==='copilot:revise';}
  // One placeholder character keeps native protocols from dropping an empty user turn.
  function editEnvelopeSize(context, task='edit') {
    const config = load(), protocols = config.protocol === 'auto' ? ['responses','chat'] : [config.protocol];
    const messages = [{role:'system',content:systemPrompt(root.NIJANAI.prompt(task,context),task)}, {role:'user',content:'0'}];
    // An unsupported Gemini effort is still reported by the actual transport on send.
    const effort = config.protocol === 'gemini' && config.reasoningEffort === 'max' ? 'high' : config.reasoningEffort || 'auto';
    const outputLimit = tokenLimit(capabilities().maxTokens);
    return Math.max(...protocols.map(protocol => JSON.stringify(transportBody(protocol, messages, config,
      {task,reasoningEffort:effort}, task.startsWith('create:'), outputLimit, true)).length)) - 1;
  }
  const geminiBlocks = new Set(['SAFETY','PROHIBITED_CONTENT','BLOCKLIST','RECITATION','SPII','IMAGE_SAFETY','IMAGE_PROHIBITED_CONTENT','IMAGE_RECITATION']);
  const truncatedOutput = '模型输出被截断或未完成，原稿已保留。请缩小范围后重试。';
  function anthropicStop(reason, record) {
    record.stopReason = reason;
    if (reason === 'refusal') throw Object.assign(new Error(tr('Claude 已因内容限制拦截本次请求，原稿已保留。')),{code:'safety-blocked'});
    if (reason !== 'end_turn' && reason !== 'stop_sequence') throw incomplete(tr(truncatedOutput));
  }
  function anthropicBlock(block, record) {
    if ((block?.type === 'text_delta' || block?.type === 'text') && typeof block.text === 'string' && block.text) {
      record.output += block.text;
      record.phase = 'writing';
    } else if ((block?.type === 'thinking_delta' || block?.type === 'thinking') && typeof block.thinking === 'string' && block.thinking) {
      record.reasoning += block.thinking;
      record.phase = 'reasoning';
    }
  }
  function receiveGemini(data, record) {
    if (!object(data) || data.error) checkCompletion(data,'gemini');
    const candidate = data.candidates?.[0], finish = candidate?.finishReason;
    if (object(data.usageMetadata)) record.usage = {...record.usage,...data.usageMetadata};
    const block = data.promptFeedback?.blockReason;
    if ((block && block !== 'BLOCK_REASON_UNSPECIFIED') || geminiBlocks.has(finish)) {
      throw Object.assign(new Error(tr('Gemini 已因内容限制拦截本次请求，原稿已保留。')), {code:'safety-blocked'});
    }
    const parts = candidate?.content?.parts ?? [];
    if (!Array.isArray(parts)) throw new Error(tr('接口未返回完整的 JSON 响应。'));
    for (const part of parts) {
      if (typeof part?.text !== 'string' || !part.text) continue;
      if (part.thought === true) {
        record.reasoning += part.text;
        record.phase = 'reasoning';
      } else {
        record.output += part.text;
        record.phase = 'writing';
      }
    }
    if (finish && finish !== 'STOP' && finish !== 'FINISH_REASON_UNSPECIFIED') throw incomplete(tr(truncatedOutput));
    return finish === 'STOP';
  }
  function extract(data, protocol) {
    if (protocol === "responses") {
      const output = Array.isArray(data.output) ? data.output : [];
      const messages = output.filter(item => item.type === 'message' && (!item.role || item.role === 'assistant'));
      const refusal = messages.flatMap(item => item.content || []).find(part => part.type === 'refusal');
      if (refusal?.refusal) throw new Error(refusal.refusal);
      return {
        text:
          piece(data.output_text) ||
          messages
            .map((item) =>
              piece(
                (item.content || []).filter(
                  (part) => part.type === "output_text" || part.type === "text",
                ),
              ),
            )
            .join("\n"),
        reasoning: output
          .filter((item) => item.type === "reasoning")
          .map((item) => piece(item.summary) || piece(item.content))
          .filter(Boolean)
          .join("\n"),
      };
    }
    const message =
      (data.choices && data.choices[0] && data.choices[0].message) || {};
    const parts = chatPart(message);
    if (!parts.reasoning) parts.reasoning = piece(data.reasoning_content);
    return parts;
  }
  function chatPart(message) {
    const content = message.content;
    const refusal=message.refusal || (Array.isArray(content) && content.find(part=>part?.type==='refusal')?.refusal);
    if (refusal) throw new Error(piece(refusal));
    const hidden = Array.isArray(content) ? content.filter(part => /^(reasoning|thinking)/.test(part?.type || '')) : [];
    const visible = hidden.length ? content.filter(part => !hidden.includes(part)) : content;
    return {
      text: piece(visible),
      reasoning: piece(message.reasoning_content) || piece(message.reasoning) || piece(hidden.map(part => part.text || part.thinking)),
    };
  }
  function cleanError(message, config) {
    let messageText = String(message || '请求失败');
    if (config.key) messageText = messageText.split(config.key).join('[redacted]');
    return messageText.replace(/\bBearer\s+\S+/gi,'Bearer [redacted]').slice(0,500);
  }
  function incomplete(message) {
    return Object.assign(new Error(message),{code:'incomplete-output'});
  }
  function checkCompletion(data, protocol) {
    if (!data || typeof data !== "object" || Array.isArray(data))
      throw new Error("接口返回了无效的响应。");
    if (data.error)
      throw new Error(
        typeof data.error === "string"
          ? data.error
          : data.error.message || "接口未完成请求。",
      );
    if (protocol === "responses") {
      if(data.incomplete_details?.reason==='content_filter') throw Object.assign(incomplete(tr(truncatedOutput)),{code:'safety-blocked'});
      if (
        (data.status && data.status !== "completed") ||
        (data.output || []).some(
          (item) => item.status === "incomplete" || item.status === "failed",
        )
      )
        throw incomplete("模型输出未完成，原稿已保留。");
    } else {
      const finish =
        data.choices && data.choices[0] && data.choices[0].finish_reason;
      if (finish==='content_filter') throw Object.assign(incomplete(tr(truncatedOutput)),{code:'safety-blocked'});
      if (finish && finish !== "stop")
        throw incomplete(truncatedOutput);
    }
  }
  const tr = (text,vars) => root.TAI18n ? root.TAI18n.t(text,vars) : text;

  // Each attempt permits a full wait for its first bytes. Any nonempty body chunk
  // (including an SSE keep-alive) renews the idle window for that attempt.
  function watchActivity(record, idleMs, parentSignal, publishProgress) {
    const controller = new AbortController();
    let timer, progressTimer = null, bytesThisAttempt = 0, timeoutCode = '', notifiedAt = 0, endTrailer = null;
    function clearProgress() {
      if (progressTimer !== null) { clearTimeout(progressTimer); progressTimer = null; }
    }
    function renew() {
      clearTimeout(timer);
      if (controller.signal.aborted) return;
      if (endTrailer) { timer = setTimeout(endTrailer, Math.min(idleMs, 2000)); return; }
      timer = setTimeout(() => {
        timeoutCode = bytesThisAttempt ? 'idle-timeout' : 'first-byte-timeout';
        controller.abort();
      }, idleMs);
    }
    const cancel = () => { clearProgress(); controller.abort(); };
    if (parentSignal?.aborted) cancel();
    else parentSignal?.addEventListener('abort', cancel, {once:true});
    return {
      signal: controller.signal,
      get timeoutCode() { return timeoutCode; },
      begin() {
        controller.signal.throwIfAborted();
        clearProgress();
        bytesThisAttempt = 0;
        record.phase = 'waiting';
        record.httpStatus = null;
        renew();
        notify(record);
      },
      headers(status) { record.httpStatus = status; notify(record); },
      receive(size) {
        if (!bytesThisAttempt) notifiedAt = 0;
        bytesThisAttempt += size;
        record.bytesReceived += size;
        record.lastActivityAt = Date.now();
        renew();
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
        if (endTrailer) return;
        endTrailer = endRead;
        // Allow a trailing usage frame without waiting indefinitely for the socket to close.
        renew();
      },
      close() {
        clearTimeout(timer);
        clearProgress();
        parentSignal?.removeEventListener('abort',cancel);
        controller.abort();
      },
    };
  }

  async function readBody(response, activity, consume, interrupted) {
    const reader = response.body?.getReader();
    if (!reader) return;
    const decoder = new TextDecoder();
    const cancel = () => { reader.cancel().catch(() => {}); };
    activity.signal.addEventListener('abort',cancel,{once:true});
    try {
      while (true) {
        activity.signal.throwIfAborted();
        let chunk;
        try { chunk = await reader.read(); }
        catch (error) {
          if (interrupted && !activity.signal.aborted) throw incomplete(tr(interrupted));
          throw error;
        }
        activity.signal.throwIfAborted();
        if (chunk.done) { consume(decoder.decode(),true); break; }
        if (!chunk.value.byteLength) continue;
        activity.receive?.(chunk.value.byteLength);
        const done = consume(decoder.decode(chunk.value,{stream:true}),false,cancel);
        activity.progress?.();
        if (done) { cancel(); break; }
      }
    } finally {
      activity.signal.removeEventListener('abort',cancel);
      reader.releaseLock();
    }
  }

  async function responseText(response, activity, limit = Infinity) {
    let text = '';
    await readBody(response,activity,part => {
      text += part.slice(0,limit - text.length);
      return text.length >= limit;
    });
    return text;
  }

  async function errorDetail(response, activity, config) {
    const text = await responseText(response,activity,8192);
    let message;
    try {
      const data = JSON.parse(text), error = data?.error;
      message = (typeof error === 'string' ? error : error?.message) || data?.message;
      if (typeof error?.param === 'string') message = [message,error.param].filter(Boolean).join(' ');
      if (config.protocol === 'gemini' && [400,422].includes(response.status) && Array.isArray(error?.details)) {
        // Google may identify the rejected option only in a BadRequest field violation.
        for (const detail of error.details) {
          if (!Array.isArray(detail?.fieldViolations)) continue;
          for (const violation of detail.fieldViolations)
            message = [message,violation?.field,violation?.description].filter(value=>typeof value==='string' && value).join(' ');
        }
      }
      if (error?.code) message = message ? message + ' (' + error.code + ')' : error.code;
    } catch (_) {}
    return cleanError(message || text.trim() || response.statusText,config);
  }

  // Retry a rejected optional field only while it is still present, never on a generic bad request.
  function removeRejectedFormat(parameters, protocol, detail) {
    const field = protocol === 'gemini' ? 'responseMimeType' : protocol === 'responses' ? 'text' : 'response_format';
    if (!Object.hasOwn(parameters,field)) return false;
    const named = protocol === 'gemini' ? /response[\s_-]*mime[\s_-]*type/i :
      protocol === 'responses' ? /text[.\s_-]+format|['"]text['"]/i : /response[\s_-]*format/i;
    if (!named.test(detail) && !/json[_ -](object|mode)/i.test(detail)) return false;
    delete parameters[field];
    return true;
  }

  async function streamResult(response, protocol, record, activity) {
    if (
      !String(response.headers.get("content-type") || "").toLowerCase().includes(
        "text/event-stream",
      )
    ) {
      const text = await responseText(response,activity);
      let data;
      try { data = JSON.parse(text); }
      catch (_) { throw new Error(tr('接口未返回完整的 JSON 响应。')); }
      if (protocol === 'gemini') {
        let stopped = false;
        for (const frame of Array.isArray(data) ? data : [data]) {
          if (receiveGemini(frame,record)) stopped = true;
        }
        if (!stopped) throw incomplete(tr(truncatedOutput));
        return {text:record.output,reasoning:record.reasoning};
      }
      if(!object(data) || data.error)checkCompletion(data,protocol);
      if (protocol === 'anthropic') {
        if (!Array.isArray(data.content)) throw new Error(tr('接口未返回完整的 JSON 响应。'));
        for (const block of data.content) anthropicBlock(block,record);
        record.usage = data.usage;
        anthropicStop(data.stop_reason,record);
        return {text:record.output,reasoning:record.reasoning};
      }
      const parts=extract(data,protocol);
      record.output=parts.text;
      record.reasoning=parts.reasoning;
      record.usage = data.usage;
      checkCompletion(data, protocol);
      return parts;
    }
    let buffer = "",
      skipNextLF = false,
      scanned = 0,
      eventName = "",
      eventData = [],
      finished = false,
      choiceFinished = false;
    // Responses can repeat a delta as a complete part, item and final response.
    // Use the protocol positions so a snapshot replaces only its own text.
    const outputParts=new Map();
    let unfinishedItem=false;
    function updatePart(outputIndex=0,contentIndex=0,part,append=false){
      if(typeof part!=='string')return;
      if(!outputParts.has(outputIndex))outputParts.set(outputIndex,new Map());
      const item=outputParts.get(outputIndex);
      item.set(contentIndex,append?(item.get(contentIndex)||'')+part:part);
    }
    const ordered=parts=>Array.from(parts).sort(([a],[b])=>a-b).map(([,value])=>value);
    function updateResponse(value){
      const {type,output_index,content_index}=value;
      if(type==='response.output_text.delta' || type==='response.output_text.done'){
        updatePart(output_index,content_index,type.endsWith('.delta')?value.delta:value.text,type.endsWith('.delta'));
      }else if(type==='response.content_part.done' || type==='response.output_item.done'){
        const item=value.item;
        if(item && (item.type!=='message' || (item.role && item.role!=='assistant')))return;
        const parts=item?.content || [value.part];
        parts.forEach((part,index)=>{
          if(part?.type==='refusal')throw new Error(part.refusal || tr('模型没有返回正文，原稿已保留。'));
          if(part?.type==='output_text' || part?.type==='text')updatePart(output_index,item?index:content_index,part.text);
        });
      }else return;
      record.output=ordered(outputParts).map(item=>ordered(item).join('')).join('\n');
      // The terminal event carries the reason, including a possible safety refusal.
      if(value.item?.status==='incomplete' || value.item?.status==='failed')unfinishedItem=true;
    }
    const event = () => {
      if (!eventData.length) return;
      const raw = eventData.join("\n").trim(), type = eventName;
      eventData = [];
      eventName = "";
      if (!raw) return;
      if (raw === "[DONE]") {
        if (protocol === "chat" || (protocol === "gemini" && choiceFinished)) finished = true;
        return;
      }
      let value;
      try { value = JSON.parse(raw); }
      catch { throw new Error(tr('接口未返回完整的 JSON 响应。')); }
      if (!object(value)) throw new Error(tr('接口未返回完整的 JSON 响应。'));
      if (type && !value.type) value.type = type;
      if (
        value.error ||
        value.type === "error" ||
        value.type === "response.failed"
      )
        throw new Error(
          (typeof value.error === 'string' ? value.error : value.error?.message) ||
          value.message || value.response?.error?.message || tr('模型输出未完成，原稿已保留。'),
        );
      if (protocol === 'gemini') {
        if (receiveGemini(value,record)) choiceFinished = true;
        return;
      }
      if (protocol === 'anthropic') {
        if (value.type === 'content_block_delta') anthropicBlock(value.delta,record);
        if (value.type === 'content_block_start') anthropicBlock(value.content_block,record);
        if (value.type === 'message_start') record.usage = value.message?.usage;
        if (value.type === 'message_delta') {
          if (value.usage) record.usage = {...record.usage,...value.usage};
          if (value.delta?.stop_reason) anthropicStop(value.delta.stop_reason,record);
        }
        if (value.type === 'message_stop') finished = true;
        return;
      }
      if (protocol === "chat") {
        const choice=value.choices?.[0];
        const delta=chatPart(choice?.delta || {});
        record.output+=delta.text;
        record.reasoning+=delta.reasoning;
        if(choice?.message){
          const snapshot=chatPart(choice.message);
          if(snapshot.text)record.output=snapshot.text;
          if(snapshot.reasoning)record.reasoning=snapshot.reasoning;
        }
        checkCompletion(value,protocol);
        if (choice?.finish_reason) choiceFinished = true;
        if (value.usage) record.usage = value.usage;
      } else {
        if (value.type === 'response.refusal.delta' || value.type === 'response.refusal.done')
          throw new Error(value.delta || value.refusal || tr('模型没有返回正文，原稿已保留。'));
        updateResponse(value);
        if (
          value.type === "response.reasoning_summary_text.delta" ||
          value.type === "response.reasoning_text.delta"
        )
          record.reasoning += value.delta || "";
        if (value.type === "response.completed" || value.type === "response.incomplete") {
          const final=value.response;
          if(object(final)){
            const snapshot=extract(final,protocol);
            if(snapshot.text)record.output=snapshot.text;
            if(snapshot.reasoning)record.reasoning=snapshot.reasoning;
            record.usage=final.usage;
          }
          if(value.type==='response.incomplete' && final?.incomplete_details?.reason==='content_filter')checkCompletion(final,protocol);
          if(unfinishedItem || value.type==='response.incomplete')throw incomplete(tr('模型输出未完成，原稿已保留。'));
          checkCompletion(final,protocol);
          finished = true;
        }
      }
      if (record.output) record.phase = 'writing';
      else if (record.reasoning) record.phase = 'reasoning';
    };
    // A line may span reads, including the CR and LF of a single separator.
    function line(value) {
      if (value === '') { event(); eventName = ''; }
      else if (value.startsWith('data:')) eventData.push(value.slice(5).replace(/^ /,''));
      else if (value.startsWith('event:')) eventName = value.slice(6).trim();
    }
    await readBody(response,activity,(part,eof,endRead) => {
      if (skipNextLF && part) { if (part[0] === '\n') part = part.slice(1); skipNextLF = false; }
      buffer += part;
      let start = 0;
      for (let i = scanned; i < buffer.length; i++) {
        if (buffer[i] !== '\n' && buffer[i] !== '\r') continue;
        line(buffer.slice(start,i));
        if (finished) return true;
        if (buffer[i] === '\r') {
          if (buffer[i + 1] === '\n') i++;
          else if (i + 1 === buffer.length) skipNextLF = true;
        }
        start = i + 1;
      }
      buffer = buffer.slice(start);
      scanned = buffer.length;
      if (eof && !finished) { if (buffer) line(buffer); event(); }
      if (!eof && choiceFinished && !finished) activity.waitForTrailer(endRead);
      return finished;
    },protocol === 'anthropic' ? '连接在输出完成前中断，原稿已保留。' : undefined);
    if (!finished && !choiceFinished) throw incomplete("连接在输出完成前中断，原稿已保留。");
    return {text:record.output,reasoning:record.reasoning};
  }
  // Keep the original system and user turns intact. Only when the whole fragment
  // would exceed the wire limit, send its largest fitting suffix as the anchor.
  // Stitch against the entire local response regardless of the transmitted length.
  function continuationBody(build,messages,limit,record) {
    const body=build(messages), excess=JSON.stringify(body).length-limit;
    if(excess<=0)return body;
    const anchor=messages[2].content, size=text=>JSON.stringify(text).length-2;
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
    return build(messages.map((turn,i)=>i===2?{...turn,content:tail}:turn));
  }

  async function complete(messages, options) {
    const route = root.TAUI?.state?.route;
    if (unlocking) await ready;
    const config = load(),
      opts = options || {};
    messages = checkedMessages(messages);
    const images = messages.flatMap(message=>Array.isArray(message.content) ? message.content.filter(part=>part.type==='image') : []);
    const privateText=isCopilot(opts.task) || isStatusTask(opts.task);
    const redact = value=>privateText && typeof value==='string' ? root.TASystemMessages.redact(value,[config.key],Number.MAX_SAFE_INTEGER) : images.length && typeof value==='string'
      ? redactImages(config.key ? value.split(config.key).join('[redacted]') : value,images) : value;
    const safeMetadata = value=>{
      if (!images.length && !privateText) return value;
      if (Array.isArray(value)) return value.map(safeMetadata);
      if (object(value)) return Object.fromEntries(Object.entries(value).map(([key,item])=>[redact(key),safeMetadata(item)]));
      return redact(value);
    };
    const nativeClaude = config.protocol === 'anthropic';
    const info = capabilities(), outputLimit = tokenLimit(info.maxTokens);
    const wireLimit = usesStudioBudget(opts.task) ? requestLimit(info.context) : Infinity;
    if (codec) await flushCredentials();
    if (!apiRoot(config.baseUrl) || !config.model || !config.key) throw new Error(tr("先在设置里连接，并选一个模型。"));
    const nativeGemini = config.protocol === 'gemini';
    const base = providerRoot(config);
    const record = {
      id: root.crypto?.randomUUID?.() || `task_${++sequence}_${Date.now()}`,
      epoch:root.TACreationRecords?.epoch(),
      route,
      ...safeMetadata(opts.workRecord || {}),
      task: opts.task || "test",
      label: redact(opts.label || "接口测试"),
      status: "running",
      phase: 'waiting',
      bytesReceived: 0,
      httpStatus: null,
      idleMs: Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : config.idleMinutes * 60000,
      model: config.model,
      reasoningEffort: REASONING_EFFORTS.includes(config.reasoningEffort) ? config.reasoningEffort : 'auto',
      reasoning: "",
      output: "",
      scope: redact(opts.scopeSummary || tr(images.length ? "本次请求包含本地图片。" : "连接测试，没有发送角色卡或世界书。")),
      startedAt: new Date().toISOString(),
    };
    records.push(record);
    if(opts.signal)recordsBySignal.set(opts.signal,record);
    if (records.length > 24) records.shift();
    let privateStream;
    const publishProgress=()=>{if(privateStream){
      record.phase=privateStream.phase;
      record.reasoning=redact(privateStream.reasoning);
      record.output=redact(privateStream.output);
    }};
    const activity = watchActivity(record,record.idleMs,opts.signal,privateText?publishProgress:null);
    try {
      const protocols = config.protocol === 'auto' ? ['responses','chat'] : [config.protocol];
      let result;
      for (let index = 0; index < protocols.length; index += 1) {
        const protocol = protocols[index];
        record.protocol = protocol;
        let url;
        if (nativeGemini) {
          const model = geminiModelId(config.model);
          if (!model) throw new Error(tr('先选择一个模型。'));
          url = `${base}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`;
        } else url = base + (nativeClaude ? '/messages' : protocol === 'responses' ? '/responses' : '/chat/completions');
        const build = turns => transportBody(protocol,turns,config,record,opts.creative,outputLimit,opts.json ?? isLongTask(record.task));
        const body = opts.continuation ? continuationBody(build,messages,wireLimit,record) : build(messages);
        const request = async () => {
          const payload = JSON.stringify(body);
          if (isCopilot(opts.task) && payload.length > root.TAReferenceScope.requestLimit)throw new Error(tr('copilot.limit'));
          if (payload.length > wireLimit) throw tooLarge(opts.task);
          activity.begin();
          const response = await fetch(
            url,
            {
              method: "POST",
              signal: activity.signal,
              ...(nativeGemini || nativeClaude ? {redirect:'error'} : {}),
              headers: {
                ...modelAuth(config),
                "Content-Type": "application/json",
                Accept: "text/event-stream, application/json",
              },
              body: payload,
            },
          );
          activity.headers(response.status);
          return response;
        };
        const parameters = nativeGemini ? body.generationConfig : body;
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
          if (!nativeClaude && [400,422].includes(response.status) &&
              /unsupported|not[_ -](?:support|allow|permi|available|enabled|accept|recogniz)|only support|supports? only|unknown|unexpected|unrecognized|cannot find field|extra[_ ](?:inputs|forbidden)|不支持|不允许|未知参数/i.test(detail)) {
            if (removeRejectedFormat(parameters,protocol,detail)) {
              record.transportNote = '接口不支持 JSON 模式，已移除此参数重试。';
              continue;
            }
            const maxField = nativeGemini ? 'maxOutputTokens' : protocol === 'responses' ? 'max_output_tokens' : 'max_completion_tokens';
            if (Object.hasOwn(parameters,maxField) && detail.includes(maxField)) {
              delete parameters[maxField];
              record.transportNote ||= '接口不支持输出上限参数，已使用模型默认值。';
              continue;
            }
          }
          if (response.status !== 400) break;
          if (nativeClaude && body.thinking && /thinking|budget_tokens/i.test(detail) &&
              /invalid|unsupported|not (?:supported|allowed|permitted|available)|does not support|cannot|must|unknown|unexpected|extra inputs|不支持|无效/i.test(detail)) {
            delete body.thinking;
            body.temperature = claudeTemperature(config);
            record.transportNote = thinkingFallback;
            continue;
          }
          const unsupported = /unsupported|not supported|does not support|only.*default|不支持/i.test(detail) ||
            (nativeGemini && /not (?:allowed|available|enabled)|unknown (?:name|field|parameter)|cannot find field/i.test(detail));
          if (!unsupported) break;
          // Each option is removed at most once, and only after its own rejection.
          if (Object.hasOwn(parameters,'temperature') && /temperature/i.test(detail)) {
            delete parameters.temperature;
            record.transportNote ||= "接口不支持温度参数，已使用模型默认值。";
          } else if (nativeGemini && record.reasoningEffort === 'auto' && parameters.thinkingConfig &&
                     /thinking[\s_-]*config|include[\s_-]*thoughts|\bthinking\b/i.test(detail)) {
            delete parameters.thinkingConfig;
          } else break;
        }
        if (!response.ok) {
          if (response.status === 400 && record.reasoningEffort !== 'auto' &&
              (/reasoning|effort/i.test(detail) || (nativeGemini && /thinking|include[\s_-]*thoughts/i.test(detail)))) {
            throw new Error(images.length ? tr(unsupportedEffort) : `${tr(unsupportedEffort)} ${detail}`);
          }
          if (
            index + 1 < protocols.length &&
            ([405,501].includes(response.status) ||
              (response.status === 404 && !/model[_\s-]?not[_\s-]?found|unknown model|model.*(not found|does not exist)|模型.*不存在/i.test(detail)))
          )
            continue;
          if (images.length) throw new Error('HTTP '+response.status+' · '+tr('图片请求失败，请检查模型设置后重试。'));
          if (nativeClaude) throw new Error('HTTP ' + response.status + ' · ' + detail);
          throw new Error(`接口返回 ${response.status}：${detail}`);
        }
        // Providers can echo input in streamed text or errors. Publish image replies only after redaction.
        const streamRecord = privateText ? (privateStream={...record}) : images.length ? {...record} : record;
        result = await streamResult(response, protocol, streamRecord, activity);
        if (images.length || privateText) {
          for (const key of ['usage','stopReason','transportNote']) if (key in streamRecord) record[key]=safeMetadata(streamRecord[key]);
          result = {text:redact(result.text),reasoning:redact(result.reasoning)};
        }
        break;
      }
      result = separateThoughts(result);
      if (opts.continuation && result.text.trim())
        result.text=root.TAJsonRecovery.join(opts.continuation.output,result.text);
      record.output = result.text;
      record.reasoning = result.reasoning;
      if (!result.text.trim()) throw Object.assign(new Error(tr(result.reasoning ? '接口只返回了推理，没有写作正文。' : '模型没有返回正文，原稿已保留。')),{code:'empty-output'});
      record.status = record.task==='test' ? 'received_raw' : 'received';
      record.finishedAt = new Date().toISOString();
      notify(record);
      return { text: result.text, record };
    } catch (error) {
      const timeout = activity.timeoutCode;
      publishProgress();
      record.status = activity.signal.aborted && !timeout ? 'cancelled' : 'error';
      if (timeout === 'first-byte-timeout') record.error = tr('等待接口首个数据包超时。可在模型设置延长空闲等待。');
      else if (timeout === 'idle-timeout') record.error = tr('接收中途超时。接口已停止传输，已收到的内容可在任务记录中查看。');
      else if (record.status === 'cancelled') record.error = tr('已停止，原稿已保留。');
      else record.error = tr(error.message);
      if (timeout && record.httpStatus >= 400) record.error = 'HTTP ' + record.httpStatus + ' · ' + record.error;
      record.error = cleanError(redact(record.error),config);
      record.errorCode = timeout || (record.status === 'cancelled' ? 'cancelled' : error.code || 'request-failed');
      record.finishedAt = new Date().toISOString();
      const partial=separateThoughts({text:record.output,reasoning:record.reasoning});
      record.reasoning=partial.reasoning;
      record.output=partial.text;
      if (opts.continuation && record.output.trim() && record.errorCode==='incomplete-output')
        record.output=root.TAJsonRecovery.join(opts.continuation.output,record.output);
      retainRequest(record,messages,opts,config.key);
      await root.TACreationRecords?.save(record);
      notify(record);
      const wrapped = new Error(record.error);
      wrapped.code = record.errorCode;
      wrapped.name = timeout ? 'TimeoutError' : record.status === 'cancelled' ? 'AbortError' : 'Error';
      throw wrapped;
    } finally {
      activity.close();
    }
  }
  // Persist only the task prompt and data that actually went to the model.
  // Never serialize transport options, connection profiles, headers or image blocks.
  function safeText(text, key) {
    if (typeof text !== 'string') return text;
    // Some local servers use a one-letter placeholder. Do not rewrite every
    // occurrence of that letter in JSON field names and manuscript text.
    const short = key && key.length < 8;
    const literal = short && key.replace(/[.*+?^$()|[\]{}\\]/g,'\\$&');
    const clean = short ? text.replace(new RegExp('(?<![\\w-])'+literal+'(?![\\w-]|"\\s*:)', 'g'),'[redacted]') :
      key ? text.split(key).join('[redacted]') : text;
    return clean.replace(/\bBearer\s+[^\s"',;<>}\]]+/gi,'Bearer [redacted]')
      .replace(/(["']?(?:x[-_]api[-_]key|api[-_ ]?key|access_token|authorization)["']?\s*[:=]\s*["']?)[^\s,;"'}]+/gi,'$1[redacted]');
  }
  function retainRequest(record, messages, options, key) {
    if (!['edit','pair-review'].includes(record.task) && !record.task.startsWith('create:')) return;
    if (!['invalid-output','incomplete-output'].includes(record.errorCode) || !record.output.trim()) return;
    if (messages[0]?.role!=='system' || messages[1]?.role!=='user' ||
        messages.some(message=>typeof message.content!=='string')) return;
    const clean = text=>safeText(text,key);
    const snapshot = value=>JSON.parse(JSON.stringify(value,(name,item)=>
      /^(?:api[_-]?key|authorization|access_token|x-api-key)$/i.test(name) ? '[redacted]' : clean(item)));
    for (const name of ['output','reasoning','workBrief','label','error','scope','model']) record[name]=clean(record[name]);
    try {
      const context = JSON.parse(messages[1].content);
      if (!object(context)) return;
      const request = snapshot({instruction:messages[0].content,context,creationInput:options.creationInput,
        draftId:options.draftId,origin:options.continuation?.recovery.origin || record.id,
        batch:options.workBatch,round:(options.continuation?.recovery.round ?? -1)+1});
      // Invalid business results and ambiguous/malformed documents cannot be fixed by appending text.
      const prefix = root.TAJsonRecovery.inspect(record.task,record.output);
      if (!prefix.closed || prefix.openFence || record.errorCode==='incomplete-output') record.recovery=request;
    } catch { /* Keep the original diagnostics even if this is not a single resumable JSON prefix. */ }
  }
  const resuming = new WeakSet();
  async function continueOutput(source, options={}) {
    const request=source?.recovery;
    if (!request || source.status!=='error' || request.nextId || request.round>=2 || resuming.has(source))
      throw Error(tr('本次输出已无法继续补全。'));
    resuming.add(source);
    const signal=options.signal || new AbortController().signal;
    try {
      const result=await runTask(source.task,request.context,{
        signal,continuation:source, json:false, label:source.label, workBatch:source.workBatch ?? request.batch,
        workKinds:source.workKinds, creationInput:request.creationInput,draftId:request.draftId,
        writingSelections:request.creationInput?.writingSelections,
      });
      return {result,record:recordsBySignal.get(signal)};
    } finally {
      const next=recordsBySignal.get(signal);
      // Only the latest fragment may extend a chain. A connection failure without
      // a reply leaves the original anchor available for a later manual attempt.
      if (next && next!==source && next.output.trim()) {
        request.nextId=next.id;
        await root.TACreationRecords?.save(source);
        notify(source);
      }
      resuming.delete(source);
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
    if (isStatusTask(task) || isCopilot(task) || task==='vision:card' || task==='extract:lore' || task==='regex:revise') return parseStrictJson(raw);
    if (["questions", "ideas", "discuss"].includes(task))
      return root.NIJANCreativeDialogue.decode(task, raw);
    return parseJson(raw);
  }
  function taskLabel(task,label){
    const title=typeof label==='string' && label.trim() ? label : '';
    const module=task?.startsWith('create:') && root.NIJANAI.MODULES[task.slice(7)];
    if(module && (!title || title==='创作'+module))return tr(module);
    const taskNames={
      'vision:card':['立绘反推设定'], 'extract:lore':['长文本拆卡'], 'regex:revise':['让 AI 帮我改这条正则'], 'status:design':['AI 一句话做状态栏成品'],
      'pair-review':['pair.title'], 'persona-revise':['persona.aiTitle'],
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
  function describeScope(task,label,input,images=[]){
    const ai=root.NIJANAI, lines=[taskLabel(task,label)];
    const add=(name,value)=>lines.push(tr(name)+' · '+value);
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
    if(task==='vision:card'){
      lines.push(input.fields.map(key=>tr(ai.CARD_FIELDS[key])).join(' / '));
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
    for(const source of input.writingReferences || [])add('writing.title',source.file+' · '+tr('writing.'+source.use)+' · '+source.excerpts.map(p=>p.location).join(' / '));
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
  async function runTask(task, context, options) {
    const images = options?.images ?? [];
    if (!Array.isArray(images)) throw new Error(tr(invalidImage));
    const blocks = images.map(imageBlock);
    let input = context || {};
    if(isCopilot(task)){
      if(blocks.length)throw new Error(tr('pair.outside'));
      root.TAEditorCopilot.checkInput(input);
    }
    if (task==='vision:card') {
      if (!blocks.length) throw new Error(tr(invalidImage));
      input=root.TAVisionCard.input(input);
    }
    if (task==='extract:lore') input=root.TALoreExtractor.input(input);
    if (
      task === "edit" &&
      (!String(input.instruction || "").trim() || !(input.targets || []).length)
    )
      throw new Error("先选择要修改的对象、栏位，并写下要求。");
    if (task === "review" && !input.card && !input.book)
      throw new Error("先选择要检查的角色卡或世界书。");
    if(task==='pair-review' && (!input.card || !input.book))throw new Error(tr('pair.choose'));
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
      if (limited) throw new Error(tr('ref.limit', {count:limited.scope.fitEntries}));
    }
    const serialized = JSON.stringify(input);
    if(isCopilot(task) && editEnvelopeSize(input,task)+root.TAReferenceScope.escapedLength(serialized)>root.TAReferenceScope.requestLimit)
      throw new Error(tr('copilot.limit'));
    const inputLimit=usesStudioBudget(task) ? requestLimit() : 350000;
    if (serialized.length > inputLimit) {
      if (input.writingReferences?.length) throw new Error(tr('writing.tooMuch'));
      throw tooLarge(task);
    }
    let writingSelections;
    if (['create:character','create:world'].includes(task) && input.writingReferences?.length && options?.writingSelections?.length) {
      const sources=root.TAWritingSourceSession, selected=sources.snapshot(options.writingSelections);
      // Archive only selections that actually appear in this specific outgoing request.
      if (root.NIJANAI.same(sources.request(selected),input.writingReferences)) writingSelections=selected;
    }
    const resume=options?.continuation;
    const instruction = resume?.recovery.instruction ?? systemPrompt(root.NIJANAI.prompt(task, input), task);
    const messages = [
      {role:'system',content:instruction},
      {role:'user',content:blocks.length ? [...blocks,{type:'text',text:serialized}] : serialized},
    ];
    if (resume) messages.push({role:'assistant',content:resume.output},
      {role:'user',content:'上一条 JSON 输出被截断。紧接最后一个字符，只写剩余片段，完成原请求的同一个 JSON。不要重复前文、重新开始或添加说明。'});
    const key=load().key;
    const response = await complete(messages,
      Object.assign({}, options, {
        task,
        ...(['vision:card','extract:lore'].includes(task) || isStatusTask(task) ? {label:taskLabel(task,options?.label)} : {}),
        creative: task.startsWith("create:"),
        json: options?.json ?? true,
        workRecord: ['create:character','create:world'].includes(task) ? {
          workKinds:options?.workKinds || [task.slice(7)],workBatch:options?.workBatch || '',workBrief:input.brief || '',
          ...(options?.workRun ? {workRun:options.workRun,workSelection:options.workSelection} : {}),
        } : isCopilot(task) ? {work:input.page==='world'
          ? {kind:'book',id:input.reference.book.id,name:input.reference.book.name}
          : {kind:'character',id:input.reference.card.id,name:input.reference.card.name}} : task === 'edit' && input.targets?.length ? {work:input.targets[0].target === 'entry'
          ? {kind:'book', id:input.bookId, name:input.reference?.book?.name}
          : {kind:'character', id:input.targets[0].id, name:input.targets[0].name}} : null,
        scopeSummary:describeScope(task,options?.label,input,images),
      }),
    );
    try {
      let result;
      if (response.record.workKinds && root.NIJANCreationOutput) {
        const kind=task.slice(7);
        const report=root.NIJANCreationOutput.collect(resume ? parseJson(response.text) : response.text,response.record.workKinds,input);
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
        response.record.error=[...problems].map(key=>report.errors[key]).filter(Boolean).join(' · ');
        response.record.result=report.results[kind];
        if(recoverable && writingSelections){
          response.record.writingSelections=writingSelections;
          if(inputLimit>350000)response.record.writingLimit=inputLimit;
        }
        if(!recoverable && report.code==='invalid-output'){
          response.record.errorCode=report.code;
          retainRequest(response.record,messages,options || {},key);
        }
        await root.TACreationRecords?.save(response.record);
        notify(response.record);
        if(options?.collectWorks)return {...report,sourceKey:response.record.sourceKey,recordId:response.record.id};
        return report.results[kind];
      }
      result = root.NIJANAI.validate(task, taskOutput(task,response.text), input);
      if (task==='regex:revise') {
        const runner=root.TARegexRunner.createRunner(), signal=options?.signal;
        signal?.throwIfAborted();
        signal?.addEventListener('abort',runner.cancel,{once:true});
        try {
          result.trial=await root.TARegexWorkshop.compareRevision(runner,input.regex,result.regex,input.sample);
          signal?.throwIfAborted();
        } finally { signal?.removeEventListener('abort',runner.cancel); }
      }
      const partial=(task==='pair-review' && result.omitted?.length) || (['linked-review','source-review'].includes(task) && result.omitted>0);
      response.record.status = partial ? "partial" : "validated";
      response.record.result = result;
      if (task === "review" && !blocks.length) response.record.reviewSource = serialized;
      notify(response.record);
      return result;
    } catch (error) {
      response.record.status =
        error.code === "needs-input" ? "needs_input" : "error";
      response.record.error = error.message;
      response.record.errorCode = error.code || 'invalid-output';
      retainRequest(response.record,messages,options || {},key);
      await root.TACreationRecords?.save(response.record);
      notify(response.record);
      throw error;
    }
  }
  async function listModels() {
    if (unlocking) await ready;
    const active=registry().active, profileId=active.id, config=configOf(active.config);
    if (codec) await flushCredentials();
    if (!config.baseUrl || !config.key)
      throw new Error("先填写接口地址和密钥。");
    const catalog = catalogProtocol(config.protocol), native = catalog !== 'openai';
    const base = providerRoot(config);
    const controller = new AbortController(),
      timer = setTimeout(() => controller.abort(), 20000);
    try {
      const rows = [], names = new Set(), seenTokens = new Set();
      let pageToken = '';
      for (let page = 0; page < 5; page++) {
        const cursorName = catalog === 'anthropic' ? 'after_id' : 'pageToken';
        const query = pageToken ? '?' + cursorName + '=' + encodeURIComponent(pageToken) : '';
        const response = await fetch(base + '/models' + query, {
          method:'GET', signal:controller.signal, headers:modelAuth(config), ...(native ? {redirect:'error'} : {}),
        });
        if (!response.ok) {
          if (catalog === 'anthropic') throw new Error('HTTP ' + response.status + ' · ' + await errorDetail(response,controller,config));
          throw new Error(`模型列表返回 ${response.status}`);
        }
        const payload = await response.json();
        for (const row of modelRows(payload,config.protocol)) {
          if (rows.length < 10000 && (!native || !names.has(row.id))) rows.push(row);
          names.add(row.id);
        }
        pageToken = catalog === 'anthropic' ? payload?.has_more === true && (payload.last_id || payload.data?.at(-1)?.id)
          : catalog === 'gemini' && payload?.nextPageToken;
        if (typeof pageToken !== 'string' || !pageToken || seenTokens.has(pageToken)) break;
        seenTokens.add(pageToken);
      }
      const current = registry();
      if (current.active.id !== profileId || current.active.config.baseUrl !== config.baseUrl || current.active.config.key !== config.key ||
          catalogProtocol(current.active.config.protocol) !== catalog) throw new Error('配置已变化，请重新连接');
      current.active.models = rows;
      persist(current);
      return [...names];
    } catch (error) {
      if (native && error.message?.includes(config.key)) throw new Error(cleanError(error.message,config));
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }
  async function countTokens(messages, {signal} = {}) {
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
      let url, body;
      if (config.protocol === 'anthropic') {
        url = anthropicRoot(config.baseUrl) + '/messages/count_tokens';
        body = {model:config.model,...anthropicInput(messages)};
      } else {
        const id = geminiModelId(config.model), input = geminiInput(messages);
        if (!id) throw new Error(tr('先选择一个模型。'));
        url = geminiRoot(config.baseUrl) + '/models/' + encodeURIComponent(id) + ':countTokens';
        if (input.contents.length) {
          // CountTokensRequest accepts systemInstruction inside generateContentRequest only.
          body = input.systemInstruction ? {generateContentRequest:{model:'models/'+id,...input}} : {contents:input.contents};
        } else if (input.systemInstruction) {
          body = {contents:[{role:'user',parts:input.systemInstruction.parts}]};
        } else {
          return {ok:true,tokens:0};
        }
      }
      const response = await fetch(url,{method:'POST',redirect:'error',signal:controller.signal,
        headers:{...modelAuth(config),'Content-Type':'application/json'},body:JSON.stringify(body)});
      if (!response.ok) throw new Error('HTTP ' + response.status + ' · ' + await errorDetail(response,controller,config));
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
  async function askJson(task, user, signal) {
    const response = await complete(
      [
        { role: "system", content: systemPrompt(task) },
        {
          role: "user",
          content: typeof user === "string" ? user : JSON.stringify(user),
        },
      ],
      { signal, task: "utility", json: true, label: "辅助任务" },
    );
    try {
      const result = parseJson(response.text);
      if(result?.unsure || result?.status==='needs_input'){
        throw Object.assign(new Error(result.question || "模型需要补充信息。"),{code:"needs-input"});
      }
      if(result?.error || result?.status==='error')throw new Error(typeof result.error==='string'?result.error:'模型未完成任务。');
      response.record.status="validated";
      return result;
    } catch(error) {
      response.record.status=error.code==='needs-input'?'needs_input':'error';
      response.record.error=error.message;
      throw error;
    } finally {
      notify(response.record);
    }
  }
  async function testMessage(message) {
    return (
      await complete([{ role: "user", content: message || "请只回复：收到" }], {
        label: "连接测试",
      })
    ).text;
  }
  async function chat(messages, options) {
    const reply=await complete(messages,{...options, task:'playtest',creative:true,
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
    credentialStatus: () => ({pending:credentialDirty,opening:unlocking,issue:credentialIssue,locked:!!secured?.locked,
      generation,recoverable:!!damage && !unlocking,recoveryToken:damage?.token ?? null,
      recoveryKind:damage?.kind ?? null,recoveryCount:damage?.count ?? 0}),
    flushCredentials, retryCredentials, rebuildCredentials,
    load,
    save,
    configured,
    allowsAdult,
    jsonMode,
    systemPrompt,
    writingGuide,
    modelsFromPayload,
    listModels,
    countTokens, tokenCountAvailability,
    complete, imageBlock, editEnvelopeSize, requestLimit,
    runTask, taskLabel, continueOutput,
    recordFor:signal=>recordsBySignal.get(signal),
    parseJson,
    askJson,
    testMessage,
    chat,
    semanticFindings,
    profiles, selectProfile, newProfile, capabilities,
    rememberedModels: () => (registry().active.models || []).map(row=>row.id),
    history: () => root.TACreationRecords?.history(records) || records.slice(),
    clearHistory: () => {records.length=0;root.TACreationRecords?.reset(root.TALibraryDB?.clearEpoch());},
    lastReasoning: () =>
      records.length ? records[records.length - 1].reasoning : "",
  };
})(typeof globalThis !== "undefined" ? globalThis : window);
