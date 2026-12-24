/* Import configured folders into the local library without changing source files. */
(function (root) {
  'use strict';
  const sourceKey = (path) => String(path || '').replace(/\\/g, '/');
  const plainObject = (value) => value && typeof value === 'object' && !Array.isArray(value);
  const decode = (bytes) => JSON.parse(new TextDecoder().decode(bytes).replace(/^\uFEFF/, ''));
  const cardFields = ['name', 'description', 'personality', 'scenario', 'first_mes', 'mes_example', 'creator_notes', 'system_prompt', 'post_history_instructions', 'alternate_greetings', 'tags', 'creator', 'character_version', 'talkativeness'];
  const attribution = work => root.TAResourceSource?.clean(work.source) || null;
  const stable = (value) => Array.isArray(value) ? value.map(stable) : plainObject(value) ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, stable(value[key])])) : value;
  const bookId = card => card.embeddedBookId ?? card.source?.embeddedBookId ?? null;
  const normalizedName = name => String(name ?? '').normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();
  const tr = (key,vars) => root.TAUI?.t?.(key,vars) ?? root.TAI18n?.t?.(key,vars) ?? key;
  const textDigest = value => digest(new TextEncoder().encode(value));

  function cardSignature(card,embeddedBookId) {
    const source=attribution(card);
    const fields=Object.fromEntries(cardFields.map(key=>[key,card[key] ??
      (['tags','alternate_greetings'].includes(key) ? [] : key==='talkativeness' ? .5 : '')]));
    return JSON.stringify(stable({...fields,...root.TAFormats.signatureMetadata(card),
      pngAlternate:card.stMetadata?.pngAlternate,...(source && {source}),embeddedBookId}));
  }
  const legacyCardSignature = card => cardSignature(card,bookId(card));
  function signature(card,bookLookup) {
    const linked=bookLookup(bookId(card));
    return cardSignature(card,linked ? bookContentSignature(linked) : null);
  }
  function bookContentSignature(book) {
    return JSON.stringify(stable([attribution(book),book.name,book.description || '',book.stBookFields || {},
      book.stBookExtensions || {},(book.entries || []).map(({id,stUid,...entry})=>entry)]));
  }
  // Our exporters fill optional native defaults. Compare their actual output
  // instead of ignoring any of the incoming author's metadata or extensions.
  function matchesCardExport(card,lookup,key,png=false) {
    const formats=root.TAFormats,book=lookup(bookId(card));
    if(png && card.stMetadata?.pngAlternate?.keyword==='ccv3'){
      // Sync can select V2 and patch the original file without adding defaults.
      // Restore the reader's V3-first order before checking either wire form.
      const {pngAlternate,...v2}=card.stMetadata;
      card={...card,stMetadata:{...pngAlternate,pngAlternate:{keyword:'chara',...v2}}};
      if(signature(card,lookup)===key)return true;
    }
    const primary=formats.characterToCard(card,book),alternate=png && card.stMetadata?.pngAlternate;
    let exported;
    if(alternate){
      // Mirror makeCardPng with the same draft and each edition's own metadata.
      const v2=formats.characterToCard({...card,stMetadata:alternate},book);
      for(const [data,version] of [[v2,'2'],[primary,'3']]){
        const spec='chara_card_v'+version;
        if(data.spec!==spec)Object.assign(data,{spec,spec_version:version+'.0'});
      }
      exported=readCardEditions(primary,formats.cardToCharacter(v2));
    }else exported=formats.cardToCharacter(primary);
    const companion=exported.book && formats.worldInfoToBook(exported.book,'',true);
    const matches=()=>signature(exported,()=>companion)===key;
    if(matches())return true;
    // Desktop quick export removes the generated empty prompt from both
    // blocks. Never discard a prompt supplied by either original edition.
    if(!alternate || Object.hasOwn(card.stMetadata.extensions || {},'depth_prompt') ||
        Object.hasOwn(alternate.extensions || {},'depth_prompt'))return false;
    delete exported.stMetadata.extensions.depth_prompt;
    delete exported.stMetadata.pngAlternate.extensions.depth_prompt;
    return matches();
  }
  function matchesBookExport(local,key,standalone=null) {
    const formats=root.TAFormats;
    const wire=standalone ? formats.bookToWorldInfo(local) : formats.bookToCharacterBook(local);
    const exported=formats.worldInfoToBook(wire,'',!standalone);
    return bookContentSignature(exported)===key && (!standalone || nativeIds(exported)===nativeIds(standalone));
  }
  // Native editions retain their container and entry IDs. An embedded book
  // only needs the manuscript, extensions and attribution to agree.
  function nativeIds(book) {
    return JSON.stringify([!!book.stOriginalData,(book.entries || []).map(entry=>entry.stUid ?? null)]);
  }
  function bookIndex(library,report,copying=false) {
    const seen=new Map(),byName=new Map();
    function index(book,key=bookContentSignature(book)) {
      const editions=seen.get(key) || {byUid:new Map()};
      editions.embedded=book;
      editions.byUid.set(nativeIds(book),book);
      seen.set(key,editions);
      if(!byName.has(book.name))byName.set(book.name,[]);
      byName.get(book.name).push(book);
    }
    for(const book of library.worldBooks)index(book);
    function find(book,standalone=false,key=bookContentSignature(book)) {
      const editions=seen.get(key);
      const exact=standalone ? editions?.byUid.get(nativeIds(book)) : editions?.embedded;
      return exact || byName.get(book.name)?.find(row=>matchesBookExport(row,key,standalone?book:null));
    }
    function adoptBook(book,standalone=false) {
      const key=bookContentSignature(book);
      const existing=find(book,standalone,key);
      if(existing)return existing;
      // Keep the incoming signature in this batch so a renamed standalone
      // copy and cards carrying that same book share a single new edition.
      if(copying)book={...book,name:externalName(library.worldBooks,book.name)};
      library.worldBooks.push(book);index(book,key);report.books++;
      if(root.TAStore.idKey(report.firstBookId)===undefined)report.firstBookId=book.id;
      return book;
    }
    return {find,adoptBook};
  }
  function summary(kind,work) {
    const card=kind==='cards',key=card?'folder.cardSummary':'folder.bookSummary';
    const count=card ? (work.description || '').length : work.entries?.length || 0;
    const label=tr(key,{count});
    return label===key ? String(count) : label;
  }
  function readCardEditions(primary,older) {
    const card=root.TAFormats.cardToCharacter(primary);
    if(older){
      card.stMetadata.pngAlternate={keyword:'chara',...older.stMetadata};
      if(!card.source && older.source)card.source=older.source;
    }
    return card;
  }
  function parseCard(file, bytes, includeOlder=false) {
    const png = /\.png$/i.test(file.name);
    const v3 = png && root.TAPng.readChara(bytes,'ccv3');
    const v2 = png && root.TAPng.readChara(bytes,'chara');
    const text = v3 || v2;
    if (png && !text) throw new Error('这张图片里没有角色卡数据。');
    const value = png ? JSON.parse(text) : decode(bytes);
    const json = root.TAFormats.singleCard(value);
    const wrapped = plainObject(json?.character?.data) ? json.character : json;
    const data = plainObject(wrapped?.data) ? wrapped.data : wrapped;
    if (!plainObject(data) || !['name', 'description', 'personality', 'scenario', 'first_mes', 'mes_example'].some((key) => typeof data[key] === 'string')) throw new Error('这个文件不是角色卡。');
    if (data.entries && !data.character_book && !wrapped.spec?.startsWith?.('chara_card_')) throw new Error('这个文件不是角色卡。');
    const older=v3 && v2 ? root.TAFormats.cardToCharacter(JSON.parse(v2)) : null;
    const card=readCardEditions(wrapped,older);
    card.name = String(card.name || file.name.replace(/\.(png|json)$/i, '')).trim();
    return includeOlder ? {card,png,older} : {card,png};
  }
  async function parseImportCard(file,bytes) {
    const {card,png,older}=parseCard(file,bytes,true);
    if(older){
      // The editor writes the same manuscript into both blocks. A V2-only
      // edit is absent from stMetadata, so fingerprint just the differences
      // without retaining a second manuscript or changing aligned legacy keys.
      const differences={};
      for(const key of [...cardFields,'source']){
        if(!root.TAStore.sameValue(card[key],older[key]))differences[key]=older[key] ?? null;
      }
      if(!root.TAStore.sameValue(card.book,older.book)){
        // Compare companion content with the same ID rules as the primary.
        const content=book=>book && bookContentSignature(root.TAFormats.worldInfoToBook(book,'',true));
        try{
          const other=content(older.book);
          if(other!==content(card.book))differences.book=other;
        }catch{differences.book=older.book;} // A malformed companion must not mask the readable card.
      }
      if(Object.keys(differences).length){
        card.stMetadata.pngAlternate.contentHash=await textDigest(JSON.stringify(stable(differences)));
      }
    }
    return {card,png};
  }
  function makeBook(spec, fallback, fromCharacterBook=false) {
    if (!spec || typeof spec !== 'object') throw new Error('这个文件没有世界书条目。');
    const imported = root.TAFormats.worldInfoToBook(spec, fallback, fromCharacterBook);
    return {
      ...imported, id: root.TAStore.uid('book'),
      entries: imported.entries.map((entry) => Object.assign({ secondaryKeys: [], constant: false, selective: true, order: 100, position: 'before_char', enabled: true, depth: 4, outletName: '' }, entry, { id: root.TAStore.uid('lore') })),
    };
  }
  function line(tag,text,authored=false) {
    const node=document.createElement(tag);
    node.textContent=text;
    if(authored){node.dataset.noTranslate='';node.style.overflowWrap='anywhere';}
    return node;
  }
  function duplicatePrompt(ui,kind,existing,incoming,exact) {
    const title=ui.t(exact?'库中已有相同内容':'库中已有同名作品');
    const local=ui.t('本机作品')+' · '+existing.name+' (#'+existing.id+') · '+summary(kind,existing);
    const disk=ui.t('文件中的作品')+' · '+incoming.name+' · '+summary(kind,incoming);
    let content;
    if(root.document){
      content=document.createElement('div');content.dataset.importDuplicate=exact?'exact':'same-name';
      content.append(line('p',local,true),line('p',disk,true));
    }
    const open={id:'open',label:ui.t(exact?'打开已有作品（推荐）':'打开已有作品')};
    const copy={id:'copy',label:ui.t(exact?'仍另存副本':'导入为新副本')};
    if(exact)open.kind='btn-primary';
    return ui.ask({title,body:content?'':local+'\n'+disk,content,
      actions:[open,copy,{id:'cancel',label:ui.t('取消')}]});
  }
  function newCard(partial) {
    const stamp=new Date().toISOString();
    return {...partial,id:root.TAStore.uid('ch'),createdAt:stamp,updatedAt:stamp,avatarAssetId:null,expressionAssetIds:[]};
  }
  function embeddedFrom(card,library) {
    const book=makeBook(card.book,'',true);
    if(book.name)return book;
    // v1.14 used different generated titles for file and folder imports.
    // Retain a matching title after a language switch, never an author's unrelated title.
    const prefix=card.name+' · ',fallback=prefix+tr('角色书'),i18n=root.TAI18n;
    const names=new Set([fallback,prefix+'角色书',prefix+'世界书',prefix+tr('世界书')]);
    for(const locale of Object.keys(i18n?.languages || {})){
      for(const label of ['角色书','世界书'])names.add(prefix+i18n.t(label,{},locale));
    }
    const key=bookContentSignature(book);
    const known=library.worldBooks.find(row=>names.has(row.name) && bookContentSignature({...row,name:''})===key);
    book.name=known?.name || fallback;
    return book;
  }
  let importing=false;
  async function importDocument(kind,file,options={}) {
    if(importing)return {cancelled:true,busy:true};
    importing=true;
    try{
      const ui=root.TAUI,store=root.TAStore,bytes=new Uint8Array(await file.arrayBuffer());
      let card,book,portraitHash,avatarOmitted=false;
      if(kind==='character'){
        const parsed=await parseImportCard(file,bytes);
        card=newCard(parsed.card);
        if(card.book)book=embeddedFrom(card,ui.state.lib);
        delete card.book;
        if(parsed.png){
          portraitHash=await portraitDigest(bytes);
          if(store.backend!=='indexedDB' && file.size>900000){
            avatarOmitted=true;card.folderPortraitHash=portraitHash;card.folderAvatarPending=true;
          }
        }
      }else book=makeBook(decode(bytes),file.name.replace(/\.json$/i,''));
      const incoming=card || book,collection=card?'characters':'worldBooks',lib=ui.state.lib;
      const lookup=id=>store.byId(lib.worldBooks,id);
      if(typeof ui.ask==='function' && !options.skipDuplicateCheck){
        const key=card?signature(card,()=>book):bookContentSignature(book);
        const name=normalizedName(incoming.name);
        let exact,namesake,thumbnail;
        const thumb=()=>thumbnail ||= makeAvatar(bytes).catch(()=>null);
        const revision=ui.editingRevision?.();
        const assertCurrent=()=>{
          if(ui.state.lib!==lib || ui.editingRevision?.()!==revision)throw Error('资料库已变化，请重新打开。');
        };
        for(const row of lib[collection]){
          if(name && !namesake && name===normalizedName(row.name))namesake=row;
          if(row.name!==incoming.name)continue;
          const matches=card ? signature(row,lookup)===key || matchesCardExport(row,lookup,key,!!portraitHash) :
            bookContentSignature(row)===key || matchesBookExport(row,key,book) || matchesBookExport(row,key);
          if(!matches)continue;
          if(portraitHash && !await matchesPortrait(row,store.byId(lib.assets,row.avatarAssetId),portraitHash,thumb))continue;
          exact=row;break;
        }
        assertCurrent();
        const existing=exact || namesake;
        if(existing){
          const answer=await duplicatePrompt(ui,card?'cards':'worlds',existing,incoming,!!exact);
          if(answer!=='open' && answer!=='copy')return {cancelled:true};
          const current=store.byId(ui.state.lib[collection],existing.id);
          assertCurrent();
          if(!current)throw Error('资料库已变化，请重新打开。');
          if(answer==='open')return {reused:true,card:card?current:undefined,book:card?lookup(bookId(current)):current};
        }
      }
      const next=structuredClone(ui.state.lib);
      let bookReused=false;
      if(card && book){
        const content=bookContentSignature(book);
        const existing=next.worldBooks.find(item=>bookContentSignature(item)===content) ||
          next.worldBooks.find(item=>item.name===book.name && matchesBookExport(item,content));
        if(existing){book=existing;bookReused=true;}
        card.embeddedBookId=book.id;
      }
      if(portraitHash && !avatarOmitted){
        card.avatarAssetId=store.uid('asset');
        next.assets.push({...pngAvatar(bytes),id:card.avatarAssetId,name:card.name+' · '+ui.t('头像'),
          kind:'avatar',createdAt:card.createdAt});
      }
      if(book && !bookReused)next.worldBooks.unshift(book);
      if(card)next.characters.unshift(card);
      await ui.commitLibrary(next);
      root.TASystemMessagePanel?.record({category:'storage',severity:'success',event:'资料导入',
        title:incoming.name,summary:file.name,work:{kind:card?'character':'book',id:incoming.id,name:incoming.name}});
      return {card,book,bookReused,avatarOmitted};
    }finally{importing=false;}
  }
  // webkitRelativePath starts at the directory explicitly chosen by the user.
  function profileFiles(files) {
    const buckets = {cards:[],worlds:[],chats:[]}, byPath = new Map();
    for (const file of files) {
      const full = String(file.webkitRelativePath || '').replace(/\\/g,'/');
      const parts = full.split('/');
      if (parts.some(part=>!part || part === '.' || part === '..')) continue;
      const sub = ['characters','worlds','chats'].includes(parts[0]) ? parts : parts.slice(1);
      const kind = sub[0] === 'characters' && sub.length === 2 && /\.(png|json)$/i.test(file.name) ? 'cards'
        : sub[0] === 'worlds' && sub.length === 2 && /\.json$/i.test(file.name) ? 'worlds'
        : sub[0] === 'chats' && sub.length === 3 && /\.jsonl$/i.test(file.name) ? 'chats' : null;
      if (!kind) continue;
      buckets[kind].push({full,name:file.name,owner:kind==='chats'?sub[1]:''}); byPath.set(full,file);
    }
    for (const list of Object.values(buckets)) list.sort((a,b)=>a.full.localeCompare(b.full));
    return {buckets, paths:{cards:'cards',worlds:'worlds',chats:'chats'},
      list:async kind=>buckets[kind], read:async path=>new Uint8Array(await byPath.get(path).arrayBuffer())};
  }
  const digest = async bytes => [...new Uint8Array(await root.crypto.subtle.digest('SHA-256', bytes))]
    .map(byte => byte.toString(16).padStart(2, '0')).join('');
  function portraitDigest(bytes) {
    // Ignore card text and editor annotations. Keep image, palette, transparency and color-profile data.
    const chunks = root.TAPng.parseChunks(bytes).filter(c => !['tEXt','iTXt','zTXt','tIME'].includes(c.type));
    const image = new Uint8Array(chunks.reduce((size, c) => size + c.raw.length, 0));
    let offset = 0;
    for (const {raw} of chunks) { image.set(raw, offset); offset += raw.length; }
    return digest(image);
  }
  // Keep this encoding compatible with existing unmarked folder-scan JPEGs.
  async function makeAvatar(bytes) {
    const bitmap=await createImageBitmap(new Blob([bytes],{type:'image/png'}));
    try {
      const ratio=Math.min(1,192/bitmap.width,256/bitmap.height);
      const canvas=document.createElement('canvas');
      canvas.width=Math.max(1,Math.round(bitmap.width*ratio));
      canvas.height=Math.max(1,Math.round(bitmap.height*ratio));
      const context=canvas.getContext('2d');
      context.fillStyle='#212420';context.fillRect(0,0,canvas.width,canvas.height);
      context.drawImage(bitmap,0,0,canvas.width,canvas.height);
      const dataUrl=canvas.toDataURL('image/jpeg',.8);
      return {dataUrl,mime:'image/jpeg',bytes:Math.ceil(dataUrl.length*.75)};
    } finally {bitmap.close();}
  }
  function pngAvatar(bytes) {
    let binary = '';
    for (let offset = 0; offset < bytes.length; offset += 32768) binary += String.fromCharCode(...bytes.subarray(offset, offset + 32768));
    return {dataUrl:'data:image/png;base64,' + btoa(binary), mime:'image/png', bytes:bytes.length};
  }
  async function matchesPortrait(card,asset,portraitHash,thumb,cache=new Map()) {
    // A replacement PNG is stronger evidence than a stale scan hash. A
    // generated JPEG thumbnail still represents the original PNG.
    if(card.folderPortraitHash && (!asset?.dataUrl || asset.folderPortraitPreview))return card.folderPortraitHash===portraitHash;
    if(!asset?.dataUrl)return false;
    if(asset.dataUrl.startsWith('data:image/png;base64,')){
      const key=root.TAStore.idKey(asset.id);
      if(!cache.has(key)){
        try{
          const raw=Uint8Array.from(atob(asset.dataUrl.split(',')[1]),c=>c.charCodeAt(0));
          cache.set(key,await portraitDigest(raw));
        }catch{cache.set(key,null);}
      }
      return cache.get(key)===portraitHash;
    }
    // Early desktop scans stored only a JPEG thumbnail and a whole-file hash.
    return (await thumb())?.dataUrl===asset.dataUrl;
  }
  function attachPortrait(library,card,avatar,report) {
    if(!avatar){card.folderAvatarPending=true;report.avatarsOmitted++;return;}
    const id=root.TAStore.uid('asset');
    library.assets.push({...avatar,id,name:card.name+' · '+tr('头像'),kind:'avatar',createdAt:new Date().toISOString()});
    card.avatarAssetId=id;
    delete card.folderAvatarPending;
  }
  function addCard(library,partial,embedded,adoptBook,report) {
    const card=newCard(partial);
    if(embedded)card.embeddedBookId=adoptBook(embedded).id;
    library.characters.push(card);
    report.cards++;
    if(root.TAStore.idKey(report.firstCardId)===undefined)report.firstCardId=card.id;
    return card;
  }
  function queueChange(pending,report,file,existing,changeKind,hasLocalEdits,data) {
    const {card,book,receipt}=data,kind=receipt.kind,incoming=card || book;
    const key=sourceKey(file.full);
    report.pendingChanges.push({key,kind,fileName:file.name,existingId:existing.id,existingName:existing.name,
      incomingName:incoming.name,changeKind,existingSummary:summary(kind,existing),incomingSummary:summary(kind,incoming),
      hasEmbeddedBook:!!(card && book),hasLocalEdits});
    pending.push({key,kind,existingId:existing.id,...data});
  }
  function cardScanner(library,sources,options,report,books,pending,budget) {
    const {idKey,byId,sameId}=root.TAStore;
    const variants=new Map(),origins=new Map(),assets=new Map(library.assets.map(asset=>[idKey(asset.id),asset]));
    const hasAvatar=card=>assets.has(idKey(card.avatarAssetId));
    const lookup=id=>byId(library.worldBooks,id);
    const originalArt=new Map(),jsonCards=new Set(),byName=new Map();
    for(const [path,source] of Object.entries(sources)){
      if(source?.kind==='cards' && /\.json$/i.test(path))jsonCards.add(idKey(source.id));
    }
    function index(card,key) {
      if(!variants.has(key))variants.set(key,[]);
      variants.get(key).push(card);
      if(!byName.has(card.name))byName.set(card.name,[]);
      byName.get(card.name).push(card);
    }
    function rememberOrigin(card,hash) {
      if(!origins.has(hash))origins.set(hash,new Set());
      origins.get(hash).add(card);
      card.folderTextHash ??= hash;
    }
    for(const card of library.characters){
      index(card,signature(card,lookup));
      if(card.folderTextHash)rememberOrigin(card,card.folderTextHash);
    }

    return async function scan(file,bytes,hash,previous,review) {
      const priorCard=byId(library.characters,previous?.id),png=/\.png$/i.test(file.name);
      const sameFile=priorCard && previous.hash===hash;
      if(sameFile && (!png || (previous.portraitHash && previous.portraitHash===priorCard.folderPortraitHash && !priorCard.folderAvatarPending))){
        report.unchanged++;
        return previous;
      }
      const portraitHash=png ? await portraitDigest(bytes) : null;
      let thumbnail;
      const thumb=()=>thumbnail ||= Promise.resolve().then(()=>options.makeAvatar?.(bytes)).catch(()=>null);
      const matches=card=>matchesPortrait(card,assets.get(idKey(card.avatarAssetId)),portraitHash,thumb,originalArt);
      async function prepareAvatar() {
        const small=budget.remaining>0 ? await thumb() : null;
        if(small?.dataUrl && small.bytes<=budget.remaining)return {...small,folderPortraitPreview:true};
        return bytes.length<=Math.min(260000,budget.remaining) ? pngAvatar(bytes) : null;
      }
      async function attach(card) {
        const avatar=await prepareAvatar();
        attachPortrait(library,card,avatar,report);
        if(avatar){
          budget.remaining-=avatar.bytes;
          assets.set(idKey(card.avatarAssetId),library.assets.at(-1));
        }
      }
      // Verify a legacy whole-file receipt against the actual portrait once.
      if(sameFile && await matches(priorCard)){
        priorCard.folderPortraitHash=portraitHash;
        previous.portraitHash=portraitHash;
        if(priorCard.folderAvatarPending){
          if(hasAvatar(priorCard))delete priorCard.folderAvatarPending;
          else await attach(priorCard);
        }
        report.unchanged++;
        return previous;
      }

      const {card:partial}=await parseImportCard(file,bytes);
      let embedded;
      if(partial.book!=null){
        try{embedded=embeddedFrom(partial,library);}
        catch(error){report.failed.push({name:file.name+' · 内嵌世界书',reason:error.message || String(error)});}
      }
      delete partial.book;
      const textKey=signature(partial,()=>embedded),textHash=await textDigest(textKey);
      const hashes=new Set([textHash]);
      // A v1.14 receipt named the local companion. Only accept that old key
      // when the book still matches, never just because the card kept its ID.
      const priorBook=priorCard && lookup(bookId(priorCard));
      if(embedded){
        const known=books.find(embedded);
        const ids=new Set();
        if(known)ids.add(known.id);
        if(priorBook && bookContentSignature(priorBook)===bookContentSignature(embedded)){
          ids.add(bookId(priorCard));ids.add(priorBook.id);
        }
        for(const id of ids)hashes.add(await textDigest(legacyCardSignature({...partial,embeddedBookId:id})));
      }
      const owner=JSON.stringify(attribution(partial));
      const candidates=new Set(variants.get(textKey));
      for(const value of hashes)for(const candidate of origins.get(value) || []){
        if(JSON.stringify(attribution(candidate))===owner)candidates.add(candidate);
      }
      const priorText=priorCard && hashes.has(previous.textHash);
      const exportMatches=new Set();
      for(const candidate of byName.get(partial.name) || []){
        if(!candidates.has(candidate) && matchesCardExport(candidate,lookup,textKey,png)){
          candidates.add(candidate);exportMatches.add(candidate);
        }
      }
      let card;
      if(priorText && (!png || previous.portraitHash===portraitHash)){
        card=priorCard;
      }else if(png){
        if(candidates.has(priorCard) && await matches(priorCard))card=priorCard;
        for(const candidate of candidates){
          if(card)break;
          if(await matches(candidate))card=candidate;
        }
        card ||= [...candidates].find(c=>jsonCards.has(idKey(c.id)) && !c.folderPortraitHash && !hasAvatar(c));
      }else card=candidates.has(priorCard)?priorCard:candidates.values().next().value;

      const receipt={hash,textHash,kind:'cards',...(png && {portraitHash})};
      if(!card && review && priorCard){
        const current=await textDigest(signature(priorCard,lookup));
        const baseline=previous.localHash || previous.textHash || priorCard.folderTextHash;
        // A byte-identical legacy PNG reaches review only if the local portrait no longer matches.
        const edited=sameFile || !!baseline && baseline!==current && baseline!==await textDigest(legacyCardSignature(priorCard));
        const bookChanged=!!embedded!==!!priorBook || !!embedded && bookContentSignature(embedded)!==bookContentSignature(priorBook);
        const changeKind=png && (sameFile || priorText || candidates.has(priorCard))?'portrait':bookChanged?'book':'content';
        queueChange(pending,report,file,priorCard,changeKind,edited,
          {card:partial,book:embedded,receipt,avatar:png?await prepareAvatar():null});
        return null;
      }
      if(!card){
        card=addCard(library,partial,embedded,books.adoptBook,report);
        index(card,textKey);
      }else report.unchanged++;
      if(png){
        if(!hasAvatar(card) && (!card.folderPortraitHash || card.folderAvatarPending))await attach(card);
        else if(hasAvatar(card))delete card.folderAvatarPending;
        card.folderPortraitHash=portraitHash;
      }else jsonCards.add(idKey(card.id));
      rememberOrigin(card,textHash);
      if(priorCard && !sameId(priorCard.id,card.id) && idKey(report.updatedCardId)===undefined)report.updatedCardId=card.id;
      if(exportMatches.has(card))receipt.localHash=await textDigest(signature(card,lookup));
      else if(priorText && card===priorCard && previous.localHash)receipt.localHash=previous.localHash;
      return {...receipt,id:card.id};
    };
  }
  const emptyReport=()=>({cards:0,books:0,chats:0,unchanged:0,failed:[],firstCardId:'',firstBookId:'',avatarsOmitted:0,
    pendingChanges:[],skippedChanges:0,syncTargets:[]});
  const worldHash=book=>textDigest(JSON.stringify([bookContentSignature(book),nativeIds(book)]));

  async function importAll(library, paths, adapter, options = {}) {
    const next = structuredClone(library);
    next.chats ||= []; next.settings ||= {}; next.assets ||= []; next.characters ||= []; next.worldBooks ||= [];
    const sources = next.settings.folderImports ||= {};
    const report=emptyReport(),pending=[],books=bookIndex(next,report);
    const budget={remaining:options.avatarBudget ?? 750000};
    const scanCard=cardScanner(next,sources,options,report,books,pending,budget);
    const seenChats = new Map(next.chats.filter(chat=>chat.stFileHash).map(chat=>[chat.stFileHash,chat]));
    // Previous versions folded case and could join different editions under one ID.
    // Keep local edits on unambiguous receipts, re-identify shared legacy sources.
    const legacy=new Map(), legacyHashes=new Map(), caseVariants=new Map();
    for(const [key,source] of Object.entries(sources)) if(source){
      const folded=key.toLowerCase();
      caseVariants.set(folded,caseVariants.has(folded) ? null : key);
      if(source.identityVersion===2)continue;
      legacy.set(key,source);
      const keyId=JSON.stringify([source.kind,root.TAStore.idKey(source.id)]);
      if(!legacyHashes.has(keyId))legacyHashes.set(keyId,new Set());
      legacyHashes.get(keyId).add(source.hash);
    }
    // Prefer native books when the same manuscript also arrives inside a card.
    for (const kind of ['worlds', 'cards', 'chats']) {
      if (!paths[kind] || (kind !== 'cards' && options.cardsOnly)) continue;
      let files;
      try { files = await adapter.list(paths[kind]); }
      catch (error) { report.failed.push({ name: paths[kind], reason: error.message || String(error) }); continue; }
      const selected=files.filter(file=>kind==='cards' ? /\.(png|json)$/i.test(file.name) : kind==='chats' ? /\.jsonl$/i.test(file.name) : /\.json$/i.test(file.name));
      const counts=new Map();
      for(const file of selected){const folded=sourceKey(file.full).toLowerCase();counts.set(folded,(counts.get(folded)||0)+1);}
      for (const file of selected) {
        try {
          const raw = await adapter.read(file.full);
          const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
          const hash = await digest(bytes), key = sourceKey(file.full), folded=key.toLowerCase();
          const old=legacy.get(folded), collision=counts.get(folded)>1;
          const formerPath=!collision && caseVariants.get(folded);
          const former=formerPath && sources[formerPath];
          let previous=sources[key] || old || (former?.hash===hash && former.kind===kind ? former : undefined);
          if(previous?.kind!==kind)previous=null;
          const collection = kind==='cards' ? next.characters : kind==='chats' ? next.chats : next.worldBooks;
          const tracked=previous && root.TAStore.byId(collection,previous.id);
          let prior=previous?.hash===hash && tracked;
          const repair=tracked && previous.identityVersion!==2 &&
            (collision || legacyHashes.get(JSON.stringify([kind,root.TAStore.idKey(tracked.id)]))?.size>1);
          const review=options.externalChanges==='review' && !repair;
          let book;
          const readBook=()=>book ||= makeBook(decode(bytes),file.name.replace(/\.json$/i, ''));
          if(prior && repair){
            const candidate=kind==='worlds' ? readBook() : kind==='cards' ? parseCard(file,bytes).card : null;
            const identity=work=>kind==='worlds' ? [attribution(work),nativeIds(work)] : attribution(work);
            const differentOwner=kind==='chats' && (prior.stOwner || '')!==(file.owner || '');
            if(differentOwner || candidate && (JSON.stringify(stable(identity(candidate)))!==JSON.stringify(stable(identity(prior))) || collision && candidate.name!==prior.name)){
              previous=null;prior=null;
            }
          }
          let receipt;
          if (kind === 'cards') {
            receipt=await scanCard(file,bytes,hash,previous,review);
          } else if(prior) {
            receipt=previous;report.unchanged++;
          } else if (kind === 'chats') {
            const chatKey = JSON.stringify([file.owner || '',hash]);
            let chat=seenChats.get(chatKey);
            if(chat) report.unchanged++;
            else {
              const parsed=root.TAFormats.chatFromText(new TextDecoder().decode(bytes),file.name);
              chat={...parsed,id:root.TAStore.uid('chat'),stFileHash:chatKey,stOwner:file.owner || ''};
              next.chats.push(chat);seenChats.set(chatKey,chat);report.chats++;
            }
            receipt={hash,id:chat.id,kind};
          } else {
            const incoming=readBook(),textHash=await worldHash(incoming);
            const priorText=tracked && !repair && previous?.textHash===textHash;
            const existing=priorText ? tracked : books.find(incoming,true);
            if(!existing && tracked && review){
              const baseline=previous.localHash || previous.textHash;
              queueChange(pending,report,file,tracked,'world',!!baseline && baseline!==await worldHash(tracked),
                {book:incoming,receipt:{hash,textHash,kind}});
            }else{
              const added=existing || books.adoptBook(incoming,true);
              receipt={hash,textHash,id:added.id,kind};
              if(priorText && previous.localHash)receipt.localHash=previous.localHash;
              if(!priorText && existing)receipt.localHash=await worldHash(existing);
              if(existing)report.unchanged++;
            }
          }
          const formerKey=old && key!==folded && !collision && sources[folded]?.identityVersion!==2 ? folded :
            formerPath && formerPath!==key && previous===former ? formerPath : null;
          if(receipt){
            sources[key]={...receipt,identityVersion:2};
            if(formerKey)delete sources[formerKey];
          }else if(formerKey)pending.at(-1).formerKey=formerKey;
        } catch (error) { report.failed.push({ name: file.owner ? file.owner + '/' + file.name : file.name, reason: error.message || String(error) }); }
        options.onProgress?.(report);
      }
    }
    return {library:next,report,pending,remainingAvatarBudget:budget.remaining};
  }
  function externalName(rows,name) {
    const names=new Set(rows.map(row=>normalizedName(row.name)));
    if(!names.has(normalizedName(name)))return name;
    const base=name+' · '+tr('外部新版');
    let next=base,index=2;
    while(names.has(normalizedName(next)))next=base+' '+index++;
    return next;
  }

  // Operate only on the unpublished scan result. The shell commits all
  // accepted copies and uncontroversial new files in the same transaction.
  async function applyExternalChanges(library,pending,decisions={},options={}) {
    const report=options.report || emptyReport(),sources=library.settings.folderImports;
    const syncTargets=report.syncTargets;
    let books,remaining=options.remainingAvatarBudget ?? options.avatarBudget ?? 750000;
    for(const item of pending){
      const {key,kind,existingId,card,book,avatar,receipt,formerKey}=item;
      const rows=kind==='cards'?library.characters:library.worldBooks;
      const existing=root.TAStore.byId(rows,existingId);
      const prior=sources[formerKey || key];
      if(!existing || !root.TAStore.sameId(prior?.id,existingId) || prior.kind!==kind)throw Error('资料库已变化，请重新打开。');
      const choice=decisions?.[key];
      if(choice==='sync'){
        syncTargets.push({kind,id:existing.id,name:existing.name});
        continue;
      }
      if(choice!=='copy'){report.skippedChanges++;continue;}
      books ||= bookIndex(library,report,true);
      let copy,localHash;
      if(card){
        const name=externalName(rows,card.name);
        copy=addCard(library,{...card,name},book,books.adoptBook,report);
        copy.folderTextHash=receipt.textHash;
        if(receipt.portraitHash){
          copy.folderPortraitHash=receipt.portraitHash;
          const cover=avatar && avatar.bytes<=remaining ? avatar : null;
          attachPortrait(library,copy,cover,report);
          if(cover)remaining-=cover.bytes;
        }
        localHash=await textDigest(signature(copy,id=>root.TAStore.byId(library.worldBooks,id)));
        if(root.TAStore.idKey(report.updatedCardId)===undefined)report.updatedCardId=copy.id;
      }else{
        copy=books.adoptBook(book,true);
        localHash=await worldHash(copy);
      }
      sources[key]={...receipt,id:copy.id,identityVersion:2,localHash};
      if(formerKey)delete sources[formerKey];
    }
    return {library,report,syncTargets};
  }

  async function reviewExternalChanges(changes,ui=root.TAUI) {
    const node=document.createElement('div'),bar=document.createElement('div'),list=document.createElement('div');
    node.className='integrity-content';node.dataset.externalChanges='';
    bar.className='row';list.className='integrity-conflicts';
    const choices=[['skip','跳过并保留本机稿'],['copy','另存外部新版'],['sync','去同步对比']];
    const types={content:'角色卡内容有变化',portrait:'立绘有变化',book:'内嵌世界书有变化',world:'世界书内容有变化'};
    const controls=new Map();
    bar.append(line('span',ui.t('全部选择')));
    for(const [id,label] of choices){
      const button=line('button',ui.t(label));button.type='button';button.className='btn btn-small';
      button.dataset.externalAll=id;
      button.onclick=()=>{for(const control of controls.values())control.value=id;};
      bar.append(button);
    }
    for(const item of changes){
      const row=document.createElement('article'),info=document.createElement('div');
      row.className='integrity-conflict';
      info.append(line('strong',item.fileName,true),line('p',ui.t(types[item.changeKind])));
      if(item.hasLocalEdits)info.append(line('strong',ui.t('本机稿也有修改')));
      info.append(line('p',ui.t('本机作品')+' · '+item.existingName+' (#'+item.existingId+') · '+item.existingSummary,true),
        line('p',ui.t('文件中的作品')+' · '+item.incomingName+' · '+item.incomingSummary,true));
      const control=document.createElement('select');
      control.dataset.externalChoice=item.kind;
      control.setAttribute('aria-label',ui.t('处理方式')+' · '+item.fileName);
      for(const [id,label] of choices)control.add(new Option(ui.t(label),id));
      controls.set(item.key,control);
      row.append(info,control);list.append(row);
    }
    node.append(bar,list);
    const answer=await ui.ask({title:ui.t('folder.changes',{count:changes.length}),
      body:ui.t('默认保留本机稿。关闭时跳过这些变更，其他新文件照常导入。'),content:node,
      actions:[{id:'cancel',label:ui.t('取消')},{id:'apply',label:ui.t('确认选择'),kind:'btn-primary'}]});
    return answer==='apply' ? Object.fromEntries([...controls].map(([key,control])=>[key,control.value])) : {};
  }
  root.TAFolderImport={importAll,importDocument,parseCard,makeBook,makeAvatar,profileFiles,
    applyExternalChanges,reviewExternalChanges,signature,bookContentSignature,normalizedName,summary};
})(globalThis);
