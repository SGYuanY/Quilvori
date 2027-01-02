/* v1 stays the default. Only native chat presets require v2. The decoder and
   native merge rules ship in the companion. No library or provider settings. */
// <st-pack>
(function (root) {
  'use strict';
  const commonJS = typeof module !== 'undefined' && module.exports;
  const bundle = commonJS ? require('./st-bundle') : root.TAStBundle;
  const merge = commonJS ? require('./st-sync-merge') : root.TAStSyncMerge;
  const {sameValue,idKey,sameId} = commonJS ? require('./store') : root.TAStore;
  if (commonJS) require('./png');
  const {maxBytes,maxFiles} = bundle;
  const format = 'quilvori.st-pack.v1';
  const nativeFormat = 'quilvori.st-pack.v2', companionVersion = '1.16.5';
  const maxPresetBytes = 16 * 1024 * 1024;
  const lists = ['expressions','worldBooks','regexScripts','quickReplySets','promptPresets'];
  const types = {png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',gif:'image/gif',webp:'image/webp',avif:'image/avif'};
  const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const text = value => typeof value === 'string';
  const strings = value => Array.isArray(value) && value.every(text);
  const fail = (code='invalid-file',file='') => { throw Object.assign(new Error(code),{code,file}); };
  function fields(row,allowed) {
    if (!object(row) || Object.keys(row).some(k=>!allowed.includes(k))) fail();
  }
  function name(value,suffix='') {
    bundle.segment(value);
    if (!value.trim() || /\s$|[\u0080-\u009f]|[\ud800-\udfff]/u.test(value)) fail('invalid-name',value);
    if (suffix) bundle.segment(value+suffix);
    return value;
  }
  const encoder = new TextEncoder(), buffer = new Uint8Array(65536);
  function utf8(source,limit=maxBytes) {
    if (source.length>limit) fail('size');
    let total = 0;
    for (let offset=0;offset<source.length;) {
      const {read,written} = encoder.encodeInto(source.slice(offset),buffer);
      if ((total+=written)>limit) fail('size');
      offset+=read;
    }
    return total;
  }
  function size(source) {
    if (!text(source)) fail();
    if (source.length>maxBytes/3) utf8(source);
  }
  function jsonBytes(value) {
    return utf8(JSON.stringify(value));
  }
  // Measure exactly what ST sends and pretty-prints, without allocating a
  // second, potentially much larger string for the four-space indentation.
  function presetSizes(name,preset) {
    const compact=jsonBytes(preset);
    const request=compact+jsonBytes({apiId:'openai',name,preset:null})-4;
    function padding(value,depth) {
      if (!value || typeof value!=='object') return 0;
      const list=Array.isArray(value), keys=Object.keys(value);
      if (!keys.length) return 0;
      let extra=1+depth*4+keys.length*(1+(depth+1)*4+(list?0:1));
      for (const key of keys) extra+=padding(value[key],depth+1);
      return extra;
    }
    return {compact,request,formatted:compact+padding(preset,0)};
  }
  function checkVersion(version) {
    if (!text(version) || !/^(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}$/.test(version)) fail();
    const supported=companionVersion.split('.').map(Number);
    for (const [i,n] of version.split('.').map(Number).entries()) {
      if (n>supported[i]) fail('upgrade-required');
      if (n<supported[i]) break;
    }
  }
  function checkNativeData(data) {
    const {TAChatPresets:native}=commonJS?require('./chat-presets'):root;
    if (native.hasSensitiveData(data)) fail('invalid-preset');
    utf8(JSON.stringify(data),maxPresetBytes);
    try { native.importNativePreset(data,{id:0}); }
    catch { fail('invalid-preset'); }
    return native;
  }
  // Only the server's original may contribute device data. Compare with the
  // decoder's own public projection so new private fields follow the same rule.
  function restorePresetDeviceFields(original,incoming) {
    const native=checkNativeData(incoming);
    let clean;
    try {
      const {sanitized,stripped}=native.stripSensitiveFields(original);
      if (stripped.some(item=>item.reason==='unsafe_key')) fail('invalid-preset');
      native.importNativePreset(sanitized,{id:0});
      clean=sanitized;
    } catch { fail('invalid-preset'); }
    function restore(prior,visible,next,location) {
      if (text(prior) && prior!==visible) return prior; // masked PEM
      if (!prior || typeof prior!=='object') return next;
      if (Array.isArray(prior)) {
        const id=location==='prompt_order'?'character_id':
          location==='prompts' || location==='order'?'identifier':null;
        const index=id && Array.isArray(next)?new Map(next.map((row,i)=>[idKey(row[id]),i])):null;
        if (!index || index.size!==next.length || new Set(prior.map(row=>idKey(row[id]))).size!==prior.length) {
          // Positional matching is safe only for an unchanged public array.
          if (sameValue(visible,next)) return structuredClone(prior);
          if (!sameValue(prior,visible)) fail(id?'invalid-preset':'unalignable-device-fields');
          return next;
        }
        for (const [i,row] of prior.entries()) {
          const j=index.get(idKey(row[id]));
          if (j===undefined || !sameId(row[id],next[j][id])) {
            if (!sameValue(row,visible[i])) fail('invalid-preset');
            continue;
          }
          restore(row,visible[i],next[j],location==='prompt_order'?'scope':'');
        }
        return next;
      }
      for (const [key,value] of Object.entries(prior)) {
        const child=location==='root' && ['prompts','prompt_order'].includes(key) ||
          location==='scope' && key==='order'?key:'';
        const present=object(next) && Object.hasOwn(next,key);
        const restored=Object.hasOwn(visible,key)
          ?restore(value,visible[key],present?next[key]:undefined,child):structuredClone(value);
        if (restored===undefined) continue;
        if (next===undefined) next={};
        if (!object(next)) fail('invalid-preset');
        next[key]=restored;
      }
      return next;
    }
    const result=restore(original,clean,structuredClone(incoming),'root');
    utf8(JSON.stringify(result),maxPresetBytes);
    return result;
  }
  function checkNative(item,globalBodies) {
    fields(item,['name','data','globalRegexRefs']);
    const {data,globalRegexRefs=[]}=item;
    if (!object(data) || !Array.isArray(globalRegexRefs) ||
        ['__proto__','constructor','prototype'].includes(item.name)) fail('invalid-preset');
    const {TAChatPresetAssets:assets}=commonJS?require('./chat-presets'):root;
    checkNativeData(data);
    const seen=new Set();
    for (const ref of globalRegexRefs) {
      const match=text(ref) && /^(extensions\.)?regex_scripts:(0|[1-9]\d*)$/.exec(ref);
      if (!match) fail('invalid-preset');
      if (seen.has(ref)) fail('duplicate');
      seen.add(ref);
      const list=(match[1]?data.extensions:data)?.regex_scripts;
      const rule=Array.isArray(list) && list[Number(match[2])];
      if (!assets.validRegex(rule)) fail('invalid-preset');
      const label=rule.scriptName || rule.name;
      if (label && !label.trim()) fail('invalid-preset');
      if (globalBodies.get(rule.findRegex)?.has(rule.replaceString ?? '')) fail('duplicate');
    }
  }
  function bytes(image) {
    const value = image.base64;
    if (!text(value) || !value.length || value.length%4 || value.length>maxBytes || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) fail();
    try {
      if (Uint8Array.fromBase64) return Uint8Array.fromBase64(value,{lastChunkHandling:'strict'});
      const raw = atob(value);
      if (btoa(raw)!==value) fail();
      const result = new Uint8Array(raw.length);
      for (let i=0;i<raw.length;i++) result[i]=raw.charCodeAt(i);
      return result;
    } catch { fail(); }
  }
  function checkImage(image,file) {
    const ext = file.slice(file.lastIndexOf('.')+1).toLowerCase();
    if (!Object.hasOwn(types,ext) || image.mime!==types[ext]) fail('invalid-image',file);
    const data = bytes(image);
    bundle.checkImage(file,data);
    return data;
  }
  function cardData(data) {
    const {chara,ccv3} = root.TAPng.cardVariants(data);
    return ccv3 ?? chara;
  }
  function checkCard(image) {
    fields(image,['name','stem','mime','base64']);
    const stem = name(image.stem,'.png');
    if (image.name!==stem) fail('invalid-name',stem);
    const data = checkImage(image,stem+'.png');
    let variants;
    try { variants = root.TAPng.cardVariants(data); } catch { fail(); }
    if (!Object.keys(variants).length) fail();
    for (const [key,card] of Object.entries(variants)) {
      if (card?.spec!==(key==='ccv3'?'chara_card_v3':'chara_card_v2') || card.data?.name!==stem ||
          (card.name!=null && card.name!==stem) || !text(card.data.description)) fail();
    }
    // ST 1.19 only consumes tEXt. Store the normalized bytes on the parsed
    // object so the preview comparison and the upload see the same editions.
    if (root.TAPng.parseChunks(data).some(c=>c.type==='iTXt')) {
      image.base64=base64(root.TAPng.writeCardVariants(data,{}));
    }
  }
  function checkWorld(book) {
    fields(book,['name','data']);
    const {data} = book;
    if (!object(data) || !object(data.entries) || (data.name!=null && !text(data.name))) fail();
    for (const [uid,row] of Object.entries(data.entries)) {
      if (!object(row) || !/^\d+$/.test(uid) || (row.uid!=null && !sameId(row.uid,uid)) ||
          !text(row.content) || ['key','keysecondary'].some(k=>row[k]!=null && !strings(row[k])) ||
          (row.disable!=null && typeof row.disable!=='boolean')) fail();
    }
  }
  function checkReplies(set) {
    if (!object(set) || set.version!==2 || !Array.isArray(set.qrList) ||
        ['disableSend','placeBeforeInput','injectInput','onlyBorderColor'].some(k=>k in set && typeof set[k]!=='boolean') ||
        (set.color!=null && !text(set.color))) fail();
    const replyId = value => {
      const id = text(value) && /^\d+$/.test(value) ? Number(value) : value;
      // ST 1.19 reserves two more IDs for its next addQuickReply.
      if (!Number.isSafeInteger(id) || id<0 || id>Number.MAX_SAFE_INTEGER-2) fail();
      return id;
    };
    let idIndex = set.idIndex===undefined ? 0 : replyId(set.idIndex);
    const qrList = [];
    // Quick Reply restores classes using Object.assign. Never accept keys that
    // can change their prototypes or replace the implementation of a method.
    const ids = new Set();
    const unsafe = row => !object(row) || ['__proto__','constructor','prototype','toJSON','init','save','execute',
      'hookQuickReply','render','renderSettings','rerender','unrender','updateRender','hasContext','dom','settingsDom']
      .some(key=>Object.hasOwn(row,key));
    if (unsafe(set)) fail();
    for (const row of set.qrList) {
      if (unsafe(row) || ['showLabel','preventAutoExecute','isHidden','executeOnStartup','executeOnUser','executeOnAi',
        'executeOnChatChange','executeOnGroupMemberDraft','executeOnNewChat','executeBeforeGeneration']
        .some(k=>k in row && typeof row[k]!=='boolean')) fail();
      if (!text(row.label) || !text(row.message) || (row.title!=null && !text(row.title)) ||
          (row.contextList!=null && (!Array.isArray(row.contextList) || row.contextList.some(link=>
            unsafe(link) || (link.set!=null && !text(link.set)) || (link.isChained!=null && typeof link.isChained!=='boolean'))))) fail();
      const id = replyId(row.id);
      if (ids.has(id)) fail();
      ids.add(id);
      idIndex = Math.max(idIndex,id);
      qrList.push({...row,id});
    }
    return {...set,idIndex,qrList};
  }
  function standalone(preset) {
    // A disable-only section targets existing prompts. In a new preset there
    // is nothing to turn off, so give it the native empty nine-slot layout.
    return merge.preset(null,[preset],'standalone').data ??
      merge.preset(null,[{...preset,disabledIdentifiers:[]}],'standalone').data;
  }
  // v1.10.0 exported authored main as a marker and retained numeric native
  // identifiers. Reconstruct that exact document from the validated blocks.
  // Never trust a preset payload that merely resembles the older layout.
  function checkStandalone(preset, legacy) {
    const current = standalone(preset);
    if (sameValue(preset.data,current)) return;
    if (!legacy) fail('invalid-preset');
    const numbers = new Map();
    for (const {stIdentifier:id} of preset.blocks) if (Number.isSafeInteger(id)) numbers.set(String(id),id);
    const restore = row => numbers.has(row.identifier) ? {...row,identifier:numbers.get(row.identifier)} : row;
    const prior = {...current,
      prompts:current.prompts.map(row=>row.identifier==='main' ? {...row,marker:true} : restore(row)),
      prompt_order:current.prompt_order.map(scope=>({...scope,order:scope.order.map(restore)})),
    };
    if (!sameValue(preset.data,prior)) fail('invalid-preset');
    preset.data = current;
  }
  function validate(pack) {
    const v2=pack?.format===nativeFormat;
    if (v2) {
      checkVersion(pack.minCompanionVersion);
      if (!Array.isArray(pack.chatPresets) || !pack.chatPresets.length) fail();
    } else if (pack?.format!==format) fail();
    fields(pack,['format','character','expressionConfig','quickReplyBindings',...lists,...(v2?['minCompanionVersion','chatPresets']:[])]);
    let count = Object.hasOwn(pack,'character') ? 1 : 0;
    if (v2) count+=pack.chatPresets.length;
    for (const key of lists) {
      if (!Object.hasOwn(pack,key)) continue;
      if (!Array.isArray(pack[key])) fail();
      count+=pack[key].length;
    }
    if (!count) fail();
    if (count>maxFiles) fail('size');
    if (Object.hasOwn(pack,'character')) checkCard(pack.character);
    const targets = new Set();
    function unique(kind,value) {
      const key = kind+'/'+value.normalize('NFC').toLowerCase();
      if (targets.has(key)) fail('duplicate',value);
      targets.add(key);
    }
    for (const image of pack.expressions ?? []) {
      fields(image,['character','name','mime','base64']);
      name(image.character); name(image.name);
      const dot = image.name.lastIndexOf('.');
      if (dot<=0) fail('invalid-image',image.name);
      const label = name(image.name.slice(0,dot));
      // The sprite endpoint replaces an existing label regardless of suffix.
      unique('sprite',image.character+'/'+label);
      checkImage(image,image.name);
    }
    for (const book of pack.worldBooks ?? []) {
      checkWorld(book);
      unique('world',name(book.name,'.json'));
    }
    merge.regex({},pack.regexScripts ?? []);
    const scripts = new Set();
    for (const script of pack.regexScripts ?? []) {
      if (!text(script.replaceString) || !Array.isArray(script.placement)) fail();
      if (scripts.has(script.scriptName)) fail('duplicate',script.scriptName);
      scripts.add(script.scriptName);
    }
    if (pack.quickReplySets) pack.quickReplySets = pack.quickReplySets.map(set=>{
      const normalized = checkReplies(set);
      unique('reply',name(set.name,'.json'));
      return normalized;
    });
    const configured = Object.hasOwn(pack,'expressionConfig') || Object.hasOwn(pack,'quickReplyBindings');
    for (const preset of pack.promptPresets ?? []) {
      fields(preset,['id','name','blocks','stOrderCharacterId','disabledIdentifiers','data']);
      unique('preset',name(preset.name,'.json'));
      if (preset.id!=null && idKey(preset.id)===undefined) fail('invalid-preset');
      checkStandalone(preset,!configured);
    }
    if (v2) {
      const bodies=new Map();
      for (const rule of pack.regexScripts ?? []) {
        if (!bodies.has(rule.findRegex)) bodies.set(rule.findRegex,new Set());
        bodies.get(rule.findRegex).add(rule.replaceString);
      }
      for (const item of pack.chatPresets) {
        unique('preset',name(item?.name,'.json'));
        checkNative(item,bodies);
      }
    }
    if (configured) {
      const patch = pack.character ? {avatar:pack.character.stem+'.png'} : {};
      for (const key of ['expressionConfig','quickReplyBindings']) if (Object.hasOwn(pack,key)) patch[key]=pack[key];
      merge.checkSettingsTargets(patch,pack.expressions ?? [],(pack.quickReplySets ?? []).map(set=>set.name));
    }
    return pack;
  }
  function parse(source) {
    size(source);
    let pack;
    try { pack=JSON.parse(source.replace(/^\uFEFF/,'')); } catch { fail(); }
    return validate(pack);
  }
  async function verifyImage(filename,data) {
    await bundle.checkImage(filename,data,true);
  }
  const api = {format,nativeFormat,companionVersion,maxBytes,maxFiles,maxPresetBytes,jsonBytes,presetSizes,
    bytes,parse,cardData,verifyImage,sameValue,restorePresetDeviceFields,...merge};
  function base64(data) {
    if (data.toBase64) return data.toBase64();
    const parts = [];
    for (let i=0;i<data.length;i+=0x6000) parts.push(btoa(String.fromCharCode(...data.subarray(i,i+0x6000))));
    return parts.join('');
  }
  // </st-pack>

  // A supplied native PNG/JSON can bypass the normal library converters.
  // Remove local guards only on work and entry objects. Preserve extensions
  // (including similarly named third-party options), the source and its pixels.
  function withoutLocks(row) {
    if (!object(row) || !Object.hasOwn(row,'lockedFields') && !Object.hasOwn(row,'locked')) return row;
    const {locked, lockedFields, ...rest}=row;
    return rest;
  }
  function publicBook(book) {
    if (!object(book)) return book;
    let data=withoutLocks(book);
    for (const key of ['entries','originalData']) {
      const value=book[key];
      if (!value || typeof value!=='object') continue;
      if (key==='originalData') {
        const original=publicBook(value);
        if (original!==value) data={...data,originalData:original};
      } else if (Object.values(value).some(entry=>withoutLocks(entry)!==entry)) {
        const entries=Array.isArray(value) ? value.map(withoutLocks)
          : Object.fromEntries(Object.entries(value).map(([id,entry])=>[id,withoutLocks(entry)]));
        data={...data,entries};
      }
    }
    return data;
  }
  function publicCard(card) {
    const clean=row=>{
      if (!object(row)) return row;
      const value=withoutLocks(row),book=publicBook(value.character_book);
      return book===value.character_book ? value : {...value,character_book:book};
    };
    const result=clean(card),data=clean(result.data);
    return data===result.data ? result : {...result,data};
  }
  // Preserve authored metadata and pixels, including when a source PNG
  // already has two distinct native editions. Fill only the missing edition.
  function cardBytes(data) {
    let variants;
    try { variants=root.TAPng.cardVariants(data); } catch { fail(); }
    const updates={};
    for (const [key,original] of Object.entries(variants)) {
      if (!object(original)) fail();
      const clean=publicCard(original);
      if (clean!==original) updates[key]=clean;
    }
    const {chara,ccv3}={...variants,...updates};
    if (!chara && !ccv3) fail();
    if (!ccv3) updates.ccv3={...chara,spec:'chara_card_v3',spec_version:'3.0'};
    if (!chara) updates.chara={...ccv3,spec:'chara_card_v2',spec_version:'2.0'};
    return root.TAPng.writeCardVariants(data,updates);
  }
  function publicBlock(block) {
    if (!object(block) || (block.id!=null && idKey(block.id)===undefined)) fail('invalid-preset');
    const pick=(value,keys)=>Object.fromEntries(keys.filter(key=>Object.hasOwn(value,key)).map(key=>[key,value[key]]));
    const copy=pick(block,['id','stIdentifier','stOrderOmitted','name','role','kind','content','enabled']);
    if (block.stSettings!=null) {
      if (!object(block.stSettings)) fail('invalid-preset');
      copy.stSettings=pick(block.stSettings,['system_prompt','forbid_overrides','injection_position',
        'injection_depth','injection_order','injection_trigger']);
    }
    return copy;
  }
  function assemble({files=[],regex=[],presets=[],worldBooks=[],quickReplySets=[],chatPresets=[],expressionConfig,quickReplyBindings}) {
    const sources=[files,regex,presets,worldBooks,quickReplySets,chatPresets];
    if (!sources.every(Array.isArray)) fail();
    if (sources.reduce((n,list)=>n+list.length,0)>maxFiles) fail('size');
    const pack={format,expressions:[],worldBooks:[],quickReplySets:[],
      regexScripts:regex,promptPresets:[]};
    if (chatPresets.length) Object.assign(pack,{format:nativeFormat,minCompanionVersion:companionVersion,chatPresets});
    if (expressionConfig!==undefined) pack.expressionConfig=expressionConfig;
    if (quickReplyBindings!==undefined) pack.quickReplyBindings=quickReplyBindings;
    let total=0;
    for (const {path,bytes:data} of files) {
      if (!text(path) || !(data instanceof Uint8Array) || !data.length) fail();
      if ((total+=data.length)>maxBytes) fail('size');
      const parts=path.split('/').map(part=>name(part)), [dir,file,sprite]=parts;
      if (dir==='characters' && parts.length===2 && file.endsWith('.png')) {
        if (pack.character) fail('duplicate',file);
        const stem=file.slice(0,-4);
        pack.character={name:stem,stem,mime:'image/png',base64:base64(cardBytes(data))};
      } else if (dir==='characters' && parts.length===3) {
        const mime=types[sprite.split('.').pop().toLowerCase()];
        pack.expressions.push({character:file,name:sprite,mime,base64:base64(data)});
      } else if (parts.length===2 && file.endsWith('.json')) {
        let native;
        try { native=root.TAPng.readJsonBytes(data); } catch { fail(); }
        if (dir==='worlds') pack.worldBooks.push({name:file.slice(0,-5),data:publicBook(native)});
        else if (dir==='QuickReplies' && file===native?.name+'.json') pack.quickReplySets.push(native);
        else fail('invalid-layout',path);
      } else fail('invalid-layout',path);
    }
    pack.worldBooks.push(...worldBooks.map(book=>object(book)?{...book,data:publicBook(book.data)}:book));
    pack.quickReplySets.push(...quickReplySets);
    for (const item of presets) {
      const {id,blocks,stOrderCharacterId,disabledIdentifiers}=item;
      if ((item.name!=null && !text(item.name)) || !Array.isArray(blocks)) fail('invalid-preset');
      const preset={name:bundle.portableStem(item.name,'preset'),blocks:blocks.map(publicBlock)};
      if (id!=null) preset.id=id;
      if (stOrderCharacterId!=null) preset.stOrderCharacterId=stOrderCharacterId;
      if (disabledIdentifiers!=null) preset.disabledIdentifiers=disabledIdentifiers;
      pack.promptPresets.push({...preset,data:standalone(preset)});
    }
    for (const key of lists) if (!pack[key].length) delete pack[key];
    return pack;
  }
  function serialize(assets) {
    const source=JSON.stringify(validate(assemble(assets)));
    size(source);
    return source;
  }
  const create = assets=>JSON.parse(serialize(assets));
  async function download(name,assets,{transaction=root.TASystemMessagePanel?.beginExport(null)}={}) {
    const file=bundle.portableStem(name,'Quilvori')+'.quilvori-st.json';
    const ui=root.TAUI;
    const desktop=!!root.nijanDesktop?.waitForBundleDownload;
    let downloadUrl;
    await ui.downloadBlob(file,new Blob([serialize(assets)],{type:'application/json;charset=utf-8'}),{waitForSave:true,transaction,onUrl:url=>{downloadUrl=url;}});
    ui.showExport(file,ui.t(desktop?'在酒馆中打开叙翎集伴侣扩展，预览并选择要导入的内容。'
      :'已请求下载酒馆资源包，请在浏览器中确认保存结果。'),transaction,{kind:'pack',downloadUrl});
    return file;
  }
  function message(error) {
    const messages={'invalid-name':'文件名不能用于酒馆目录','invalid-image':'无法读取表情图片',
      'download-cancelled':'已取消下载酒馆资源包。','download-unconfirmed':'未能确认酒馆资源包下载完成，请检查下载记录。',
      'invalid-preset':'提示词预设字段格式无效','duplicate':'文件名或条目标识重复，请检查所选项目。',
      'size':'资源包最多支持 4096 个文件、256 MiB'};
    return root.TAUI.t(messages[error?.code] || '文件内容无效')+(error?.file?' · '+error.file:'');
  }
  Object.assign(api,{create,serialize,download,message,checkReplies});
  // <st-pack>
  if (commonJS) module.exports=api;
  else root.TAStPack=api;
})(globalThis);
// </st-pack>
