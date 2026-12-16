/* A SillyTavern user-directory package. Its individual files use ST's native formats. */
(function (root) {
  'use strict';
  if (typeof module !== 'undefined' && module.exports) require('./png');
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
              doc.prompts.some(row=>row?.identifier===id && (row.marker===true ||
                (id==='main' && row.marker===false && typeof row.atelier_kind==='string'))) &&
              doc.prompt_order.some(scope=>scope?.order?.some(row=>row?.identifier===id)))) return;
      } catch (_) { /* Report the affected file by its previewed name. */ }
      throw error('invalid-file',path);
    }
    checkImage(path,bytes);
  }
  // <st-pack>
  // These checks run in the browser, the desktop main process and the
  // companion. Synchronous callers check containers and size before a decode.
  // Browser writes also await the streaming check, Node checks IDAT inline.
  function checkImage(path,bytes,decode=false) {
    const invalid = () => { throw error('invalid-file',path); };
    if (!ArrayBuffer.isView(bytes) || bytes.BYTES_PER_ELEMENT!==1 || !bytes.length) invalid();
    const view = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    const u16 = (p,le=false)=>view.getUint16(p,le);
    const u32 = (p,le=false)=>view.getUint32(p,le);
    const ascii = (p,n=4)=>String.fromCharCode(...bytes.subarray(p,p+n));
    const end = bytes.length;

    function dimensions(width,height) {
      if (!width || !height || width>65535 || height>65535 || width*height>maxBytes/4) invalid();
    }

    function checkRows(parts,compressed) {
      const width=u32(16), height=u32(20), bits=bytes[24]*[1,0,3,1,2,0,4][bytes[25]];
      // Every nonempty Adam7 pass has its own byte-aligned, filtered rows.
      const passes=bytes[28] ? [[0,0,8,8],[4,0,8,8],[0,4,4,8],[2,0,4,4],
        [0,2,2,4],[1,0,2,2],[0,1,1,2]] : [[0,0,1,1]];
      const rows=[];
      let expected=0;
      for (const [x,y,dx,dy] of passes) {
        if (width<=x || height<=y) continue;
        const stride=1+Math.ceil(Math.ceil((width-x)/dx)*bits/8);
        expected+=stride*Math.ceil((height-y)/dy);
        rows.push({stride,end:expected});
      }
      if (expected>maxBytes) invalid();
      let position=0,filter=0,pass=0;
      function accept(chunk) {
        if (position+chunk.length>expected) invalid();
        while (filter<position+chunk.length) {
          if (chunk[filter-position]>4) invalid();
          filter+=rows[pass].stride;
          if (filter===rows[pass].end) pass++;
        }
        position+=chunk.length;
      }
      if (typeof process!=='undefined' && process.getBuiltinModule) {
        const input=new Uint8Array(compressed);
        let offset=0;
        for (const part of parts) { input.set(part,offset); offset+=part.length; }
        const {buffer,engine}=process.getBuiltinModule('node:zlib').inflateSync(input,{maxOutputLength:expected,info:true});
        if (engine.bytesWritten!==compressed || buffer.length!==expected) invalid();
        accept(buffer);
      } else if (decode && typeof DecompressionStream==='function') {
        return (async()=>{
          const reader=new Blob(parts).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
          try {
            for (;;) {
              const {value,done}=await reader.read();
              if (done) break;
              accept(value);
            }
            if (position!==expected) invalid();
          } catch {
            await reader.cancel().catch(()=>{});
            invalid();
          } finally { reader.releaseLock(); }
        })();
      }
    }

    function png() {
      if (u32(0)!==0x89504e47 || u32(4)!==0x0d0a1a0a) invalid();
      let color, palette=false, closed=false, compressed=0;
      const zlib=[], parts=[];
      for (let p=8; p+12<=end;) {
        const length=u32(p), type=ascii(p+4), start=p+8, stop=start+length;
        if (stop+4>end || globalThis.TAPng.crc32(bytes.subarray(p+4,stop))!==u32(stop)) invalid();
        if (p===8) {
          if (type!=='IHDR' || length!==13 || !u32(start) || !u32(start+4) ||
              u32(start)>0x7fffffff || u32(start+4)>0x7fffffff) invalid();
          dimensions(u32(start),u32(start+4));
          const depths={0:[1,2,4,8,16],2:[8,16],3:[1,2,4,8],4:[8,16],6:[8,16]};
          color=bytes[start+9];
          if (!depths[color]?.includes(bytes[start+8]) || bytes[start+10] || bytes[start+11] || bytes[start+12]>1) invalid();
        } else if (type==='PLTE') {
          if (palette || compressed || color===0 || color===4 || !length || length>768 || length%3) invalid();
          palette=true;
        } else if (type==='IDAT') {
          if (closed || (color===3 && !palette)) invalid();
          for (let i=start;i<stop && zlib.length<2;i++) zlib.push(bytes[i]);
          if (length) parts.push(bytes.subarray(start,stop));
          compressed+=length;
        } else if (type==='IEND') {
          if (length || compressed<8 || (zlib[0]&15)!==8 || zlib[0]>120 || (zlib[1]&32) ||
              (zlib[0]*256+zlib[1])%31) invalid();
          return checkRows(parts,compressed);
        } else {
          if (!/^[a-z][a-zA-Z][A-Z][a-zA-Z]$/.test(type)) invalid();
          if (compressed) closed=true;
        }
        p=stop+4;
      }
      invalid();
    }

    function jpeg() {
      if (u16(0)!==0xffd8) invalid();
      let frame=false, scan=false, p=2;
      while (p<end) {
        if (bytes[p++]!==255) invalid();
        while (bytes[p]===255) p++;
        const kind=bytes[p++];
        if (kind===0xd9 && scan) return;
        if (!kind || (kind>=0xd0 && kind<=0xd9)) invalid();
        const length=u16(p);
        if (length<2 || p+length>end) invalid();
        if (kind>=0xc0 && kind<=0xcf && ![0xc4,0xc8,0xcc].includes(kind)) {
          if (length<11 || !u16(p+3) || !u16(p+5) || length!==8+3*bytes[p+7]) invalid();
          dimensions(u16(p+5),u16(p+3));
          frame=true;
        }
        if (kind===0xda) {
          if (!frame || length<8 || length!==6+2*bytes[p+2]) invalid();
          const start=p+length;
          p=start;
          // Entropy-coded data can contain escaped FF and restart markers.
          while (p<end) {
            if (bytes[p]!==255) { p++; continue; }
            const next=bytes[p+1];
            if (next!==0 && !(next>=0xd0 && next<=0xd7)) break;
            p+=2;
          }
          if (p===start) invalid();
          scan=true;
        } else p+=length;
      }
      invalid();
    }

    function gif() {
      if (!['GIF87a','GIF89a'].includes(ascii(0,6)) || !u16(6,true) || !u16(8,true)) invalid();
      dimensions(u16(6,true),u16(8,true));
      const table=flags=>(flags&128) ? 6<<(flags&7) : 0;
      let p=13+table(bytes[10]), frame=false;
      while (p<end) {
        const kind=bytes[p++];
        if (kind===0x3b && frame) return;
        if (kind===0x21) p++;
        else if (kind===0x2c) {
          const width=u16(p+4,true), height=u16(p+6,true);
          if (!width || !height || u16(p,true)+width>u16(6,true) || u16(p+2,true)+height>u16(8,true)) invalid();
          p+=9+table(bytes[p+8]);
          if (bytes[p]<2 || bytes[p]>8 || !bytes[p+1]) invalid();
          p++;
          frame=true;
        } else invalid();
        while (bytes[p]) p+=1+bytes[p];
        p++;
      }
      invalid();
    }

    function webp(start,stop,nested=false) {
      let frame=false,canvas;
      const u24=p=>u16(p,true)+65536*bytes[p+2];
      function raster(width,height) {
        dimensions(width,height);
        if (canvas && (canvas[0]!==width || canvas[1]!==height)) invalid();
        frame=[width,height];
      }
      for (let p=start;p<stop;) {
        const kind=ascii(p), size=u32(p+4,true), body=p+8;
        p=body+size+(size%2);
        if (p>stop) invalid();
        if (kind==='VP8 ') {
          if (size<=10 || (bytes[body]&1) || u16(body+3)!==0x9d01 || bytes[body+5]!==0x2a ||
              !(u16(body+6,true)&0x3fff) || !(u16(body+8,true)&0x3fff)) invalid();
          raster(u16(body+6,true)&0x3fff,u16(body+8,true)&0x3fff);
        } else if (kind==='VP8L') {
          // The packed width and height are both stored minus one.
          if (size<=5 || bytes[body]!==0x2f || bytes[body+4]>>5) invalid();
          const packed=u32(body+1,true);
          raster((packed&0x3fff)+1,((packed>>>14)&0x3fff)+1);
        } else if (kind==='VP8X') {
          if (nested || canvas || size!==10 || p-size-8!==start) invalid();
          canvas=[u24(body+4)+1,u24(body+7)+1];
          dimensions(...canvas);
        } else if (kind==='ANMF') {
          if (nested || !canvas || size<=16) invalid();
          const [width,height]=webp(body+16,body+size,true);
          if (width!==u24(body+6)+1 || height!==u24(body+9)+1 ||
              2*u24(body)+width>canvas[0] || 2*u24(body+3)+height>canvas[1]) invalid();
          frame=canvas;
        }
      }
      if (!frame) invalid();
      if (nested) return frame;
    }

    function avif() {
      let brand=false, sized=false, codec=false, media=false;
      function boxes(start,stop,parent) {
        for (let p=start;p<stop;) {
          const type=ascii(p+4);
          let size=u32(p) || stop-p, body=p+8;
          if (size===1) {
            if (u32(body)) invalid();
            size=u32(body+4); body+=8;
          }
          if (p+size<body || p+size>stop || (!p && type!=='ftyp')) invalid();
          p+=size;
          if (type==='ftyp' && !parent) {
            if (size<16 || size%4) invalid();
            for (let q=body;q<p;q+=4) if (q!==body+4 && ['avif','avis'].includes(ascii(q))) brand=true;
          } else if (type==='meta' && !parent) boxes(body+4,p,type);
          else if ((parent==='meta' && type==='iprp') || (parent==='iprp' && type==='ipco')) boxes(body,p,type);
          else if (parent==='ipco' && type==='ispe') {
            if (p-body!==12 || !u32(body+4) || !u32(body+8)) invalid();
            dimensions(u32(body+4),u32(body+8));
            sized=true;
          } else if (parent==='ipco' && type==='av1C' && p-body>=4 && bytes[body]===0x81) codec=true;
          else if ((type==='mdat' && !parent || type==='idat' && parent==='meta') && p-body>2) media=true;
        }
      }
      boxes(0,end,'');
      if (!brand || !sized || !codec || !media) invalid();
    }

    try {
      switch (path.slice(path.lastIndexOf('.')+1).toLowerCase()) {
        case 'png': return png();
        case 'jpg': case 'jpeg': return jpeg();
        case 'gif': return gif();
        case 'webp':
          if (ascii(0)!=='RIFF' || u32(4,true)!==end-8 || ascii(8)!=='WEBP') invalid();
          return webp(12,end);
        case 'avif': return avif();
        default: invalid();
      }
    } catch { invalid(); }
  }
  // </st-pack>
  // A package has no three-way base. Only compatible native cards with one
  // unambiguous identity can be updated without asking to replace the file.
  function mergeCardPng(existingBytes,incomingBytes) {
    const png=root.TAPng;
    const record=value=>value!==null && typeof value==='object' && !Array.isArray(value);
    const fail=reason=>{ throw error(reason); };
    const runtime=['chat','fav','avatar','avatar_url','filename','file_name','create_date','date_last_chat','last_chat','source'];
    const fields=['name','description','personality','scenario','first_mes','mes_example','creator_notes','system_prompt',
      'post_history_instructions','alternate_greetings','tags','creator','character_version','character_book'];
    const spec={chara:'chara_card_v2',ccv3:'chara_card_v3'};
    let identity;
    function read(bytes) {
      checkImage('card.png',bytes);
      const variants=png.cardVariants(bytes);
      if (!Object.keys(variants).length) fail('invalid-card');
      for (const [key,card] of Object.entries(variants)) {
        const data=card?.data;
        if (card?.spec!==spec[key] || !record(data) || typeof data.name!=='string' || !data.name.trim() ||
            typeof data.description!=='string' || (data.extensions!=null && !record(data.extensions)) ||
            (card.name!=null && card.name!==data.name)) fail('invalid-card');
        if (identity!==undefined && data.name!==identity) fail('card-identity');
        identity=data.name;
      }
      return variants;
    }
    // Retain target-only fields inside third-party objects, including in
    // entries whose order changed. Never join array records by position.
    function overlay(before,after) {
      if (!record(after)) return after;
      const result=record(before) ? {...before} : {};
      for (const [key,value] of Object.entries(after)) {
        if (['__proto__','constructor','prototype'].includes(key)) fail('invalid-card');
        result[key]=overlay(result[key],value);
      }
      return result;
    }
    function indexed(rows) {
      const byId=new Map();
      if (!Array.isArray(rows)) fail('invalid-card');
      for (const row of rows) {
        // Array offsets are not stable across a reorder or insertion.
        const id=store.idKey(row?.id ?? row?.uid);
        if (!record(row) || id===undefined || byId.has(id) ||
            (row.uid!=null && !store.sameId(row.uid,id))) fail('invalid-card');
        byId.set(id,row);
      }
      return byId;
    }
    function edition(before,after,cross) {
      const next=overlay(before,after);
      for (const field of [...runtime,'spec','spec_version']) {
        if (Object.hasOwn(before,field)) next[field]=before[field];
        else delete next[field];
      }
      if (cross) {
        // Only shared authored fields travel to the other edition. Its own
        // V2/V3 extras and third-party extensions remain edition-specific.
        next.data={...before.data};
        for (const field of fields) if (Object.hasOwn(after.data,field)) next.data[field]=after.data[field];
        const common={};
        for (const key of ['talkativeness','world','regex_scripts','quilvori_source','depth_prompt']) {
          if (Object.hasOwn(after.data.extensions ?? {},key)) common[key]=after.data.extensions[key];
        }
        next.data.extensions=overlay(before.data.extensions,common);
      }
      for (const field of fields) if (Object.hasOwn(before,field) && Object.hasOwn(next.data,field)) next[field]=next.data[field];
      if (Object.hasOwn(before,'creatorcomment') && next.data.creator_notes!=null) next.creatorcomment=next.data.creator_notes;
      const ext=before.data.extensions ?? {};
      if (Object.hasOwn(ext,'fav')) next.data.extensions.fav=ext.fav;
      if (!after.data.character_book && ext.world && !after.data.extensions?.world) next.data.extensions.world=ext.world;
      if (ext.depth_prompt?.prompt && !after.data.extensions?.depth_prompt?.prompt) next.data.extensions.depth_prompt=ext.depth_prompt;
      if (after.data.character_book && before.data.character_book) {
        const old=before.data.character_book, incoming=after.data.character_book;
        const prior=indexed(old.entries), entries=indexed(incoming.entries);
        next.data.character_book={...overlay(old,incoming),
          entries:Array.from(entries,([id,row])=>overlay(prior.get(id),row))};
      }
      return next;
    }
    try {
      const existing=read(existingBytes), incoming=read(incomingBytes), updates={};
      for (const key of Object.keys(spec)) {
        if (!existing[key] && !incoming[key]) continue;
        const raw=existing[key] ?? existing.ccv3 ?? existing.chara;
        const source=incoming[key] ?? incoming.ccv3 ?? incoming.chara;
        const base=existing[key] ?? {...raw,spec:source.spec,spec_version:source.spec_version};
        updates[key]=edition(base,source,!incoming[key]);
      }
      const bytes=png.writeCardVariants(existingBytes,updates,incomingBytes);
      return {ok:true,bytes};
    } catch (err) {
      return {ok:false,reason:err.code==='card-identity'?'card-identity':'invalid-card'};
    }
  }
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
      if (row.card || row.image) await checkImage(row.path,bytes,true);
      else checkContent(file,{zip:true});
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
    const embedded = character.stMetadata?.extensions?.regex_scripts;
    const linked = row => store.sameId(row.workSource?.characterId,character.id) || store.sameId(row.workSource?.bookId,bookOf()?.id);
    const linkedRegex = row => linked(row) || (Array.isArray(embedded) &&
      embedded.some(script=>store.sameId(script?.id,row.stId ?? row.id)));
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
      +group('bundle-regex','关联全局正则',lib.regexScripts,linkedRegex)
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
    const manual = new WeakSet();
    details.addEventListener('change',event=>{ manual.add(event.target); preview(); });
    field('bundle-name').oninput = preview;
    stage.querySelector('#attach-book').addEventListener('change',()=>{
      for (const [key,rows,match] of [['bundle-regex',lib.regexScripts,linkedRegex],['bundle-preset',lib.promptPresets,linked]]) {
        for (const box of details.querySelectorAll('[data-'+key+']')) {
          if (manual.has(box)) continue;
          const row=store.byId(rows,box.value);
          box.checked=!!row && match(row);
        }
      }
      preview();
    });
    field('zip').onclick = ()=>run('zip');
    field('st-pack').onclick = ()=>run('pack');
    if (field('install')) field('install').onclick = ()=>run('install');
    queueMicrotask(preview);
  }
  const api = {maxFiles,maxBytes,segment,checkImage,mergeCardPng,expressionFiles,portableStem,quickReplyFilename,validatePaths,validateFiles,checkContent,plan,materialize,zip,mount};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TAStBundle = api;
})(globalThis);
