/* A SillyTavern user-directory package. Its individual files use ST's native formats. */
(function (root) {
  'use strict';
  const store=typeof module!=='undefined' && module.exports ? require('./store') : root.TAStore;
  const syncMerge = () => typeof module !== 'undefined' && module.exports ? require('./st-sync-merge') : root.TAStSyncMerge;
  // <st-pack>
  const encoder = new TextEncoder();
  const imageExtensions = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/avif': 'avif' };
  const maxFiles = 4096, maxBytes = 256 * 1024 * 1024;
  const error = (code, file = '') => Object.assign(new Error(code), { code, file });
  const reserved = /^(?:con|prn|aux|nul|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³]) *(?:\.|$)/i;
  function validFilename(name) {
    return typeof name === 'string' && name.length > 0 && !/[<>:"/\\|?*\u0000-\u001f\u007f]|[. ]$/.test(name)
      && !reserved.test(name);
  }
  function segment(name) {
    if (!validFilename(name) || name.startsWith('.') || encoder.encode(name).length > 255) {
      throw error('invalid-name', String(name || ''));
    }
    return name;
  }
  // </st-pack>
  // Used by both the standalone browser downloads and the desktop transaction.
  function expressionFiles(character, files) {
    const windows = /^win/i.test(root.process?.platform || root.navigator?.platform || '');
    function filename(value) {
      if (!validFilename(value) || /\s$/.test(value) || (windows ? value.length : encoder.encode(value).length) > 255) {
        throw error('invalid-expression-name',typeof value === 'string' ? value : '');
      }
      return value;
    }
    filename(character);
    if (!Array.isArray(files) || !files.length) throw error('invalid-expression-export');
    const names = new Set();
    return files.map(file => {
      const name = filename(file?.name), key = name.normalize('NFC').toLowerCase();
      if (names.has(key)) throw error('duplicate-expression-name',name);
      names.add(key);
      const url = file.dataUrl;
      if (typeof url !== 'string') throw error('invalid-expression-image',name);
      const comma = url.indexOf(','), data = url.slice(comma + 1);
      if (comma < 0 || !/^data:image\/[a-z0-9.+-]+;base64$/i.test(url.slice(0,comma)) ||
          !data.length || data.length % 4 || !/^[a-z0-9+/]+={0,2}$/i.test(data)) throw error('invalid-expression-image',name);
      return {name,dataUrl:url};
    });
  }
  function portableStem(value, fallback) {
    let name = String(value || '').normalize('NFC').replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g,'').trim().replace(/^\.+|[. ]+$/g,'');
    if (!name) name = fallback;
    if (reserved.test(name)) name = '_' + name;
    let result = '', length = 0;
    for (const ch of name) {
      length += encoder.encode(ch).length;
      if (length > 230) break;
      result += ch;
    }
    return result.replace(/[. ]+$/,'') || fallback;
  }
  function quickReplyFilename(name) {
    // SillyTavern appends the extension before sanitizing. A dot or space
    // immediately before ".json" is part of the set's native file identity.
    if (typeof name !== 'string' || !name) throw error('invalid-name', name);
    const filename = (name + '.json').replace(/[<>:"/\\|?*\u0000-\u001f\u0080-\u009f]/g,'');
    return segment(filename);
  }
  // Extra JSON exports are for ZIP downloads only. Desktop installation may
  // update settings and presets exclusively through the main-process merger.
  function validatePaths(paths, {zip=false}={}) {
    if (!Array.isArray(paths) || !paths.length || paths.length > maxFiles) throw error('size');
    const seen = new Set(), spriteFolders = [];
    let cardName = '', worlds = 0;
    for (const relative of paths) {
      if (typeof relative !== 'string' || relative.length > 1024) throw error('invalid-layout');
      const parts = relative.split('/').map(segment);
      const canonical = relative.normalize('NFC').toLowerCase();
      if (seen.has(canonical)) throw error('duplicate', relative);
      seen.add(canonical);
      if (parts.length === 2 && parts[0] === 'characters' && parts[1].endsWith('.png')) {
        if (cardName) throw error('invalid-layout',relative);
        cardName = segment(parts[1].slice(0,-4));
      } else if (parts.length === 2 && parts[0] === 'worlds' && parts[1].endsWith('.json')) {
        if (++worlds > 1) throw error('invalid-layout',relative);
      } else if (zip && parts.length === 2 && ['OpenAI Settings','Regex'].includes(parts[0]) && parts[1].endsWith('.json')) {
        segment(parts[1].slice(0,-5));
      } else if (parts.length === 2 && parts[0] === 'QuickReplies' && parts[1].endsWith('.json')) {
        continue;
      } else if (parts.length === 3 && parts[0] === 'characters' && /\.(png|jpe?g|gif|webp|avif)$/i.test(parts[2])) {
        spriteFolders.push(parts[1]);
      } else throw error('invalid-layout',relative);
    }
    if (!cardName || spriteFolders.some(folder=>folder !== cardName)) throw error('invalid-layout');
  }
  function validateFiles(files, options) {
    if (!Array.isArray(files)) throw error('invalid-layout');
    if (files.length > maxFiles) throw error('size');
    validatePaths(files.map(file=>file?.path), options);
    let total = 0;
    for (const file of files) {
      const bytes = file.bytes;
      if (!ArrayBuffer.isView(bytes) || Object.prototype.toString.call(bytes) !== '[object Uint8Array]' || !bytes.byteLength) {
        throw error('invalid-file',file.path);
      }
      total += bytes.byteLength;
      if (total > maxBytes) throw error('size');
    }
  }
  function checkContent(file, {zip=false}={}) {
    const {path,bytes} = file;
    if (path.endsWith('.json')) {
      try {
        const doc = JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
        if (path.startsWith('worlds/') && doc?.entries && typeof doc.entries === 'object' && !Array.isArray(doc.entries)) return;
        if (doc?.version===2 && Array.isArray(doc.qrList) && path === 'QuickReplies/' + quickReplyFilename(doc.name)) return;
        if (zip && path.startsWith('Regex/') && typeof doc?.scriptName === 'string' && typeof doc.findRegex === 'string' &&
            typeof doc.replaceString === 'string' && Array.isArray(doc.placement) &&
            path === 'Regex/' + portableStem(doc.scriptName,'regex') + '.json') return;
        if (zip && path.startsWith('OpenAI Settings/') && !doc?.format && typeof doc?.temperature === 'number' &&
            Array.isArray(doc.prompts) && Array.isArray(doc.prompt_order) && syncMerge().markerIds.every(id=>
              doc.prompts.some(row=>row?.identifier===id && row.marker===true) &&
              doc.prompt_order.some(scope=>scope?.order?.some(row=>row?.identifier===id)))) return;
      } catch (_) { /* Report the affected file by its previewed name. */ }
      throw error('invalid-file',path);
    }
    checkImage(path,bytes);
  }
  // <st-pack>
  function checkImage(path,bytes) {
    const ext = path.slice(path.lastIndexOf('.')+1).toLowerCase();
    const ascii = (a,b) => String.fromCharCode(...bytes.subarray(a,b));
    const magic = (...expected) => expected.every((byte,i)=>bytes[i]===byte);
    const valid = ext === 'png' ? magic(137,80,78,71,13,10,26,10)
      : ext === 'jpg' || ext === 'jpeg' ? magic(255,216,255)
      : ext === 'gif' ? ['GIF87a','GIF89a'].includes(ascii(0,6))
      : ext === 'webp' ? ascii(0,4)==='RIFF' && ascii(8,12)==='WEBP'
      : ext === 'avif' && ascii(4,8)==='ftyp' && /avif|avis/.test(ascii(8,64));
    if (!valid) throw error('invalid-file',path);
  }
  // </st-pack>
  function imageType(dataUrl) {
    const match = typeof dataUrl === 'string' && /^data:(image\/[a-z0-9.+-]+)(?:;[^,]*)?,/i.exec(dataUrl);
    if (!match) throw error('invalid-image');
    return match[1].toLowerCase();
  }
  function imageRecord(stem, image) {
    const mime = imageType(image.dataUrl);
    const ext = imageExtensions[mime] || 'png'; // Rasterize SVG and other browser-readable sources.
    const label = portableStem(String(image.name || '').replace(/\.(png|jpe?g|gif|webp|avif|svg|bmp|apng)$/i,''),'expression');
    return {path:'characters/' + stem + '/' + label + '.' + ext, image, mime};
  }
  function plan(library, character, book, selection) {
    const stem = segment(selection.name);
    segment(stem + '.png');
    const exportCard = {...character, name:stem};
    const exportBook = book && selection.worldFile ? {...book, name:portableStem(book.name,'world')} : book;
    const records = [{path:'characters/' + stem + '.png', card:exportCard, book:exportBook}];
    if (exportBook && selection.worldFile) {
      records.push({path:'worlds/' + exportBook.name + '.json', world:exportBook});
    }
    const packs=new Set(selection.packs.map(store.idKey)), replies=new Set(selection.quickReplies.map(store.idKey));
    for (const pack of library.stickerPacks || []) {
      if (packs.has(store.idKey(pack.id))) for (const sticker of pack.stickers || []) records.push(imageRecord(stem,sticker));
    }
    const attached=new Set((character.expressionAssetIds || []).map(store.idKey));
    for (const id of selection.expressions) {
      const image=store.byId(library.assets,id);
      if (!image || !attached.has(store.idKey(image.id))) throw error('invalid-image');
      records.push(imageRecord(stem,image));
    }
    for (const set of library.quickReplySets || []) {
      if (replies.has(store.idKey(set.id))) {
        const quickReply = set.name ? set : {...set, name:'quick-reply'};
        records.push({path:'QuickReplies/' + quickReplyFilename(quickReply.name), quickReply});
      }
    }
    const regex = new Set((selection.regexScripts || []).map(store.idKey));
    for (const script of library.regexScripts || []) {
      if (regex.has(store.idKey(script.id))) records.push({path:'Regex/' + portableStem(script.scriptName,'regex') + '.json', script});
    }
    const presets = new Set((selection.promptPresets || []).map(store.idKey));
    for (const preset of library.promptPresets || []) {
      if (presets.has(store.idKey(preset.id))) records.push({path:'OpenAI Settings/' + portableStem(preset.name,'preset') + '.json', preset});
    }
    validatePaths(records.map(row=>row.path),{zip:true});
    return records;
  }
  async function rasterize(dataUrl) {
    const image = new Image();
    image.src = dataUrl;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
    canvas.getContext('2d').drawImage(image,0,0);
    const blob = await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
    if (!blob) throw error('invalid-image');
    return new Uint8Array(await blob.arrayBuffer());
  }
  async function imageBytes(row) {
    const dataUrl = row.image.dataUrl;
    try {
      if (!imageExtensions[row.mime] || !/;base64,/i.test(dataUrl.slice(0,dataUrl.indexOf(',') + 1))) return await rasterize(dataUrl);
      const binary = atob(dataUrl.slice(dataUrl.indexOf(',')+1));
      return Uint8Array.from(binary, char=>char.charCodeAt(0));
    } catch (_) { throw error('invalid-image',row.path); }
  }
  async function materialize(records, makeCardPng) {
    const files = [];
    let total = 0;
    for (const row of records) {
      let bytes;
      if (row.card) bytes = await makeCardPng(row.card,row.book);
      else if (row.image) bytes = await imageBytes(row);
      else {
        const value = row.world ? root.TAFormats.bookToWorldInfo(row.world)
          : row.script ? root.TAFormats.regexToExport([row.script])[0]
          : row.preset ? syncMerge().preset(null,[row.preset],'standalone').data
          : root.TAFormats.qrToExport(row.quickReply);
        bytes = encoder.encode(JSON.stringify(value,null,2));
      }
      total += bytes.byteLength;
      if (total > maxBytes) throw error('size');
      const file = {path:row.path,bytes};
      checkContent(file,{zip:true});
      files.push(file);
    }
    validateFiles(files,{zip:true});
    return files;
  }

  // PKZIP STORE records. UTF-8 names, CRC32, offsets and sizes are in both headers.
  function zip(files, date = new Date()) {
    validateFiles(files,{zip:true});
    for (const file of files) checkContent(file,{zip:true});
    const local = [], central = [];
    const time = (date.getHours()<<11) | (date.getMinutes()<<5) | (date.getSeconds()>>1);
    const day = ((Math.max(1980,Math.min(2107,date.getFullYear()))-1980)<<9) | ((date.getMonth()+1)<<5) | date.getDate();
    let offset = 0, centralSize = 0;
    for (const {path,bytes} of files) {
      const name = encoder.encode(path), crc = root.TAPng.crc32(bytes);
      const header = new Uint8Array(30 + name.length), directory = new Uint8Array(46 + name.length);
      const h = new DataView(header.buffer), d = new DataView(directory.buffer);
      h.setUint32(0,0x04034b50,true); d.setUint32(0,0x02014b50,true); d.setUint16(4,20,true);
      for (const [view,base] of [[h,4],[d,6]]) {
        view.setUint16(base,20,true); view.setUint16(base+2,0x800,true);
        view.setUint16(base+6,time,true); view.setUint16(base+8,day,true);
        view.setUint32(base+10,crc,true);
        view.setUint32(base+14,bytes.length,true); view.setUint32(base+18,bytes.length,true);
        view.setUint16(base+22,name.length,true);
      }
      d.setUint32(42,offset,true); header.set(name,30); directory.set(name,46);
      local.push(header,bytes); central.push(directory);
      offset += header.length + bytes.length; centralSize += directory.length;
    }
    const end = new Uint8Array(22), footer = new DataView(end.buffer);
    footer.setUint32(0,0x06054b50,true); footer.setUint16(8,files.length,true); footer.setUint16(10,files.length,true);
    footer.setUint32(12,centralSize,true); footer.setUint32(16,offset,true);
    return new Blob([...local,...central,end],{type:'application/zip'});
  }

  const messages = {
    'invalid-name':'文件名不能用于酒馆目录', 'invalid-layout':'资源包的目录结构无效',
    'duplicate':'两项资源使用同一个文件名', 'invalid-file':'文件内容无效', 'size':'资源包最多支持 4096 个文件、256 MiB',
    'invalid-image':'无法读取表情图片', 'invalid-profile':'请选择包含 characters 和 worlds 的酒馆用户目录',
    'unsafe-directory':'目标目录包含链接或已经变更', 'conflict':'目标文件已存在',
    'write-failed':'写入失败，请检查磁盘空间和权限', 'unsupported-filesystem':'该磁盘不支持安全安装，请下载 ZIP',
    'cleanup-failed':'清理未完成，请检查列出的路径', 'invalid-preset':'提示词预设字段格式无效',
  };
  function mount(stage, character, bookOf, makeCardPng, recoverPortrait) {
    const ui = root.TAUI, lib = ui.state.lib, t = ui.t, esc = ui.esc;
    const details = document.createElement('details');
    details.className = 'ws-assist-details'; details.id = 'st-bundle';
    const assets = [...new Set((character.expressionAssetIds || []).map(id=>root.TAStore.byId(lib.assets,id)).filter(Boolean))];
    const embedded = character.stMetadata?.extensions?.regex_scripts, bookId = bookOf()?.id;
    const linked = row => store.sameId(row.workSource?.characterId,character.id) || store.sameId(row.workSource?.bookId,bookId);
    function group(key,label,rows,match) {
      if (!rows?.length) return '';
      const boxes = rows.map(row=>'<label class="check"><input type="checkbox" data-'+key+' value="'+esc(row.id)+'" '+
        (match(row)?'checked':'')+'><span data-no-translate>'+esc(row.scriptName ?? row.name ?? row.id)+'</span></label>');
      return '<fieldset><legend>'+esc(t(label))+'</legend>'+boxes.join('')+'</fieldset>';
    }
    details.innerHTML = '<summary>'+esc(t('酒馆资源包'))+'</summary><div class="paper stack">'
      +'<label class="field"><span class="field-label">'+esc(t('包内角色名'))+'</span><input data-bundle-name data-no-translate value="'+esc(portableStem(character.name,'character'))+'"></label>'
      +'<p data-embedded data-no-translate class="help"></p><label class="check"><input data-world-file type="checkbox" checked>'+esc(t('另附独立世界书 JSON'))+'</label>'
      +group('pack','表情包',lib.stickerPacks,row=>store.sameId(row.id,character.stickerPackId))
      +group('expression','角色关联表情',assets,()=>true)
      +group('qr','快捷回复',lib.quickReplySets,set=>store.sameId(set.workSource?.characterId,character.id))
      +group('bundle-regex','关联全局正则',lib.regexScripts,row=>linked(row) ||
        (Array.isArray(embedded) && embedded.some(script=>store.sameId(script?.id,row.id))))
      +group('bundle-preset','关联提示词预设',lib.promptPresets,linked)
      +(lib.quickReplySets?.length || assets.length || lib.stickerPacks?.length ? '<p class="help">'+esc(t('表情图的文件名对应酒馆表情标签。快捷回复集可在酒馆的快捷回复设置中启用。'))+'</p>' : '')
      +'<h4>'+esc(t('包内文件'))+'</h4><ul data-files data-no-translate></ul><p class="help" data-zip-help></p>'
      +'<div class="row"><button type="button" class="btn btn-primary" data-zip>'+esc(t('下载 ZIP'))+'</button>'
      +'<button type="button" class="btn" data-st-pack>'+esc(t('下载酒馆单文件包'))+'</button>'
      +(root.nijanDesktop?.stSyncInspect ? '<button type="button" class="btn" data-install>'+esc(t('同步到本机酒馆'))+'</button>' : '')
      +'</div><p role="status" aria-live="polite" data-bundle-status data-no-translate></p></div>';
    stage.querySelector('.toolbar').after(details);
    const field = key=>details.querySelector('[data-'+key+']');
    const selected = (key,rows)=>[...details.querySelectorAll('[data-'+key+']:checked')]
      .map(node=>root.TAStore.byId(rows,node.value)?.id).filter(id=>id!=null);
    const status = field('bundle-status');
    let busy = false;
    function message(err) {
      return t(messages[err.code] || err.message || '写入失败，请检查磁盘空间和权限') + (err.file ? ' · '+err.file : '');
    }
    function currentPlan() {
      return plan(lib,character,bookOf(),{name:field('bundle-name').value,worldFile:field('world-file').checked,
        packs:selected('pack',lib.stickerPacks), expressions:selected('expression',assets), quickReplies:selected('qr',lib.quickReplySets),
        regexScripts:selected('bundle-regex',lib.regexScripts), promptPresets:selected('bundle-preset',lib.promptPresets)});
    }
    function preview(keepStatus = false) {
      if (busy || !details.isConnected) return;
      const book = bookOf();
      field('world-file').disabled = !book;
      field('embedded').textContent = t('内嵌世界书')+' · '+(book?.name || t('不附带世界书'));
      const list = field('files'); list.replaceChildren(); field('zip-help').textContent = '';
      if (keepStatus !== true) status.textContent = '';
      let valid = false;
      try {
        const records = currentPlan();
        field('zip-help').textContent = t(records.some(row=>row.script || row.preset)
          ? '请在酒馆单独导入 ZIP 中的正则和预设，避免覆盖同名预设。'
          : '解压到酒馆用户目录，再刷新酒馆。也可以在相应的酒馆工具中分别导入。');
        for (const row of records) {
          const item = document.createElement('li'); item.textContent = row.path; list.append(item);
        }
        valid = true;
      } catch (err) { status.textContent = message(err); }
      for (const button of details.querySelectorAll('button')) button.disabled = !valid;
    }
    async function run(action) {
      if (busy) return;
      busy = true;
      const inputs = [...details.querySelectorAll('input,button')];
      try {
        // Capture the reviewed selection before awaiting image conversion or the picker.
        const records = structuredClone(currentPlan()), filename = records[0].card.name + '.zip';
        for (const node of inputs) node.disabled = true;
        status.textContent = t('正在准备资源包…');
        if (action!=='zip') {
          const files = await materialize(records.filter(row=>!row.script && !row.preset),makeCardPng);
          const regex = root.TAFormats.regexToExport(records.filter(row=>row.script).map(row=>row.script));
          const presets = records.filter(row=>row.preset).map(row=>row.preset);
          status.textContent = '';
          if (action==='install') await root.TAStSyncPanel.open({files,regex,presets,mode:'standalone'});
          else status.textContent = t('已导出')+' '+root.TAStPack.download(records[0].card.name,{files,regex,presets});
        } else {
          const files = await materialize(records,makeCardPng);
          ui.downloadBlob(filename,zip(files));
          status.textContent = t('已导出')+' '+filename;
        }
      } catch (err) { status.textContent = message(err); recoverPortrait?.(err); }
      finally {
        busy = false;
        for (const node of inputs) node.disabled = false;
        preview(true);
      }
    }
    details.addEventListener('toggle',()=>{ if (details.open) preview(); });
    details.addEventListener('change',preview); field('bundle-name').oninput = preview;
    stage.querySelector('#attach-book').addEventListener('change',preview);
    field('zip').onclick = ()=>run('zip');
    field('st-pack').onclick = ()=>run('pack');
    if (field('install')) field('install').onclick = ()=>run('install');
    queueMicrotask(preview);
  }
  const api = {maxFiles,maxBytes,segment,checkImage,expressionFiles,portableStem,quickReplyFilename,validatePaths,validateFiles,checkContent,plan,materialize,zip,mount};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TAStBundle = api;
})(globalThis);
