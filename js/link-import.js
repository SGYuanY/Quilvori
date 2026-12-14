/* Public-link normalization, bounded downloads and additive card/book imports. */
(function (root) {
  'use strict';
  const MAX_BYTES = 12 * 1024 * 1024, TIMEOUT = 30000;
  const CARD_FIELDS = ['name','description','personality','scenario','first_mes','mes_example','creator_notes','system_prompt','post_history_instructions','alternate_greetings','tags','creator','character_version','talkativeness'];
  const object = (value) => value && typeof value === 'object' && !Array.isArray(value);
  const clone = (value) => JSON.parse(JSON.stringify(value));
  const resourceSource = value => root.TAResourceSource?.clean(value) || null;
  const linkSource = (prepared, importedAt) => Object.assign({
    kind: 'link', url: prepared.url, fingerprint: prepared.fingerprint, importedAt,
    ...(prepared.portraitHash ? { portraitHash: prepared.portraitHash } : {}),
  }, resourceSource(prepared.attribution) || resourceSource(prepared.character?.source) || resourceSource(prepared.book?.source) || {});
  function error(code) { const err = new Error(code); err.code = code; return err; }
  function normalizeUrl(input) {
    let value = String(input || '').trim();
    if (value.startsWith('<') && value.endsWith('>')) value = value.slice(1, -1);
    let url; try { url = new URL(value); } catch (_) { throw error('invalid-url'); }
    if (url.protocol !== 'https:') throw error('https-required');
    if (url.username || url.password || url.port && url.port !== '443') throw error('invalid-url');
    const host = url.hostname.toLowerCase().replace(/\.$/, '');
    if (host === 'localhost' || !host.includes('.') && !host.includes(':') || /\.(localhost|local|internal|lan)$/.test(host) || /^(0|10|127)\./.test(host) || /^169\.254\./.test(host) || /^192\.168\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host) || host.startsWith('[') && !/^\[[23]/i.test(host)) throw error('private-url');
    if (/^(?:(?:www|canary|ptb)\.)?discord(?:app)?\.com$/.test(host) && url.pathname.startsWith('/channels/')) throw error('discord-message');
    if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
      const [a,b,c] = host.split('.').map(Number);
      if (a === 0 || a === 10 || a === 127 || a >= 224 || a === 100 && b >= 64 && b <= 127 || a === 169 && b === 254 || a === 172 && b >= 16 && b <= 31 || a === 192 && (b === 168 || b === 0 && (c === 0 || c === 2)) || a === 198 && (b === 18 || b === 19 || b === 51 && c === 100) || a === 203 && b === 0 && c === 113) throw error('private-url');
    }
    if (host === 'github.com' || host === 'www.github.com') {
      const match = url.pathname.match(/^\/([^/]+)\/([^/]+)\/(blob|raw)\/(.+)$/);
      if (!match) throw error('github-file');
      url = new URL(`https://raw.githubusercontent.com/${match[1]}/${match[2]}/${match[4]}`);
    }
    url.hash = '';
    return url.href;
  }
  function safeUrl(value) { const url = new URL(normalizeUrl(value)); url.search = ''; url.hash = ''; return url.href; }
  function filename(value) {
    try { return decodeURIComponent(new URL(value).pathname.split('/').pop() || '').replace(/[\u0000-\u001f]/g, '').slice(0, 200); }
    catch (_) { return ''; }
  }
  async function readResponse(response, signal) {
    const length = Number(response.headers.get('content-length'));
    if (length > MAX_BYTES) { response.body?.cancel().catch(() => {}); throw error('too-large'); }
    if (!response.body?.getReader) { const bytes = new Uint8Array(await response.arrayBuffer()); if (bytes.length > MAX_BYTES) throw error('too-large'); return bytes; }
    const reader = response.body.getReader(), chunks = []; let size = 0;
    try {
      while (true) {
        if (signal?.aborted) throw error('cancelled');
        const { value, done } = await reader.read(); if (done) break;
        size += value.length; if (size > MAX_BYTES) { await reader.cancel(); throw error('too-large'); } chunks.push(value);
      }
    } finally { reader.releaseLock(); }
    const output = new Uint8Array(size); let offset = 0;
    for (const chunk of chunks) { output.set(chunk, offset); offset += chunk.length; }
    return output;
  }
  async function downloadBrowser(input, { signal, redirect = 'follow' } = {}) {
    const url = normalizeUrl(input), controller = new AbortController(); let timedOut = false;
    const cancel = () => controller.abort();
    if (signal?.aborted) throw error('cancelled');
    signal?.addEventListener('abort', cancel, { once: true });
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, TIMEOUT);
    try {
      const response = await root.fetch(url, { signal: controller.signal, credentials: 'omit', referrerPolicy: 'no-referrer', redirect, headers: { Accept: 'application/json,image/png,application/octet-stream;q=0.9' } });
      if (!response.ok) throw error(`http-${response.status}`);
      const finalUrl = normalizeUrl(response.url || url), bytes = await readResponse(response, controller.signal);
      return { bytes, url: safeUrl(finalUrl), contentType: response.headers.get('content-type') || '', filename: filename(finalUrl) };
    } catch (err) {
      if (controller.signal.aborted) throw error(timedOut ? 'timeout' : 'cancelled');
      throw err.code ? err : error('browser-network');
    } finally { clearTimeout(timer); signal?.removeEventListener('abort', cancel); }
  }
  async function download(input, { signal } = {}) {
    const url = normalizeUrl(input);
    if (!root.nijanDesktop?.downloadLink) return downloadBrowser(url, { signal });
    // These public CDNs support CORS. Chromium respects desktop system proxies.
    // Do not follow redirects here; arbitrary hosts keep the pinned downloader.
    if (['raw.githubusercontent.com','cdn.discordapp.com','media.discordapp.net'].includes(new URL(url).hostname)) {
      try { return await downloadBrowser(url,{signal,redirect:'error'}); }
      catch (err) { if(!['browser-network','timeout'].includes(err.code))throw err; }
    }
    const id = root.TAStore.uid('link'), cancel = () => root.nijanDesktop.cancelLink(id);
    if (signal?.aborted) throw error('cancelled');
    signal?.addEventListener('abort', cancel, { once: true });
    try {
      const result = await root.nijanDesktop.downloadLink({ id, url });
      if (signal?.aborted) throw error('cancelled');
      if (!result.ok) throw error(result.code || 'network');
      return Object.assign({}, result, { bytes: new Uint8Array(result.bytes) });
    } finally { signal?.removeEventListener('abort', cancel); }
  }
  const stable = (value) => Array.isArray(value) ? value.map(stable) : object(value) ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, stable(value[key])])) : value;
  const signature = (book) => JSON.stringify(stable({ description: book.description || '', settings:book.stBookFields || {},extensions:book.stBookExtensions || {}, entries: (book.entries || []).map(({ id, stUid, ...entry }) => entry) }));
  const nativeIds = book => JSON.stringify((book.entries || []).map(entry => entry.stUid ?? null));
  const cardSignature = (card) => JSON.stringify(stable({ ...Object.fromEntries(CARD_FIELDS.map((field) => [field,card[field] ?? (['tags','alternate_greetings'].includes(field)?[]:field==='talkativeness'?.5:'')])), ...root.TAFormats.signatureMetadata(card) }));
  async function digest(value) { return [...new Uint8Array(await root.crypto.subtle.digest('SHA-256', typeof value === 'string' ? new TextEncoder().encode(value) : value))].map((byte) => byte.toString(16).padStart(2, '0')).join(''); }
  function pngAsset(bytes) {
    let binary = '';
    for (let i = 0; i < bytes.length; i += 32768) binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
    return {dataUrl:'data:image/png;base64,' + btoa(binary), mime:'image/png', bytes:bytes.length};
  }
  function legacyPreview(card, asset) {
    const source = card?.source;
    return source?.kind === 'link' && !!source.importedAt && !source.portraitHash &&
      asset?.createdAt === source.importedAt && asset.kind === 'avatar' && asset.mime === 'image/jpeg' &&
      String(asset.name || '').endsWith(' · 头像');
  }
  async function readPortrait(bytes, options) {
    let original = null, portraitHash;
    try {
      original = root.TAPng.portraitBytes(bytes);
      portraitHash = await root.TAPng.portraitFingerprint(bytes);
    } catch (_) {
      // Older imports accepted cards whose metadata was readable despite a damaged image.
      portraitHash = await digest(bytes);
    }
    const header = bytes.length >= 24 && new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    const width=header && header.getUint32(16), height=header && header.getUint32(20);
    let thumbnail = null, avatar = null;
    if (width > 0 && height > 0 && width <= 8192 && height <= 8192 && width * height <= 40000000) {
      if (options.makeAvatar) {
        try { thumbnail = await options.makeAvatar(bytes); } catch (_) {}
        if (!thumbnail) return {avatar:null,thumbnail:null,original:null,portraitHash,avatarOmitted:true};
      }
      const eligible = thumbnail && /^data:image\/(?:png|jpeg|webp);base64,/.test(thumbnail.dataUrl || '') &&
        Number.isFinite(thumbnail.bytes) && thumbnail.bytes > 0 && thumbnail.bytes <= 300000;
      if (options.keepOriginalPortrait && original) avatar = pngAsset(original);
      else if (!thumbnail && bytes.length <= 260000) avatar = pngAsset(original || bytes);
      thumbnail = eligible ? {...thumbnail, linkPortraitPreview:true} : null;
      avatar ||= thumbnail;
    }
    return {avatar, thumbnail, original, portraitHash, avatarOmitted:!avatar};
  }
  async function prepare(file, options = {}) {
    const explicitSource = resourceSource(options.attribution);
    const bytes = file.bytes instanceof Uint8Array ? file.bytes : new Uint8Array(file.bytes);
    if (!bytes.length) throw error('empty-file');
    if (bytes.length > MAX_BYTES) throw error('too-large');
    const png = [137,80,78,71,13,10,26,10].every((value, index) => bytes[index] === value);
    let json;
    try {
      if (png) { const raw = root.TAPng.readChara(bytes); if (!raw) throw error('no-card-data'); json = JSON.parse(raw); }
      else {
        const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\uFEFF/, '');
        if (/^\s*(?:<!doctype\s+html|<html|<head|<body)/i.test(text)) throw error('html-page');
        json = JSON.parse(text);
      }
    } catch (err) { throw err.code ? err : error(png ? 'invalid-card' : 'invalid-json'); }
    const candidate = options.kind === 'character' ? root.TAFormats.singleCard(json) : Array.isArray(json) && json.length === 1 ? json[0] : json;
    const card = object(candidate?.character?.data) ? candidate.character : candidate;
    const data = object(card?.data) ? card.data : card;
    const isCard = png || /^chara_card_v[23]$/.test(card?.spec || '') || object(data) && ['description','personality','first_mes','scenario'].some((key) => typeof data[key] === 'string') && !data.entries;
    if (options.kind === 'character') {
      if (!isCard || !object(data) || !['name','description','personality','scenario','first_mes','mes_example'].some((field)=>typeof data[field]==='string')) throw error('not-character-card');
      let character;
      if (data.alternate_greetings != null && (!Array.isArray(data.alternate_greetings) || !data.alternate_greetings.every((value) => typeof value === 'string'))) throw error('invalid-card');
      try { character = root.TAFormats.cardToCharacter(card); } catch (_) { throw error('invalid-card'); }
      const attribution = explicitSource || resourceSource(character.source);
      if (attribution) character.source = attribution;
      else delete character.source;
      const talk=Number(data.extensions?.talkativeness??card.talkativeness??.5);if(Number.isFinite(talk))character.talkativeness=talk;
      delete character.book;
      if (CARD_FIELDS.some(field => {
        const value = character[field];
        if (field === 'tags' || field === 'alternate_greetings') return !Array.isArray(value) || !value.every(item => typeof item === 'string');
        if (field === 'character_version' && Number.isFinite(value)) return false;
        return field !== 'talkativeness' && typeof value !== 'string';
      })) throw error('invalid-card');
      character.name = character.name.trim() || filename(file.url).replace(/\.(json|png)$/i,'') || '角色卡';
      let embedded = null, embeddedError = false;
      if (data?.character_book) {
        // A companion book may credit a different author from its enclosing card.
        const bookSource = resourceSource(options.embeddedAttribution) || resourceSource(data.character_book.extensions?.quilvori_source);
        try { embedded = await prepare(file, { attribution: bookSource }); } catch (_) { embeddedError = true; }
      }
      const art=png ? await readPortrait(bytes,options) : {avatar:null,avatarOmitted:false};
      const legacyFingerprint=await digest(cardSignature(character));
      const fingerprint=png ? await digest(legacyFingerprint + '/' + art.portraitHash) : legacyFingerprint;
      return { target:'character',kind:'character',character,embedded,embeddedError,...art,url:safeUrl(file.url),bytes:bytes.length,fingerprint,legacyFingerprint,...(attribution?{attribution}:{}) };
    }
    let spec = json, kind = 'world';
    if (isCard) { spec = data?.character_book; kind = 'embedded'; if (!spec?.entries) throw error('no-embedded-book'); }
    let parsedBook, entries;
    try { parsedBook = root.TAFormats.worldInfoToBook(spec,'',kind==='embedded'); entries = parsedBook.entries; }
    catch (failure) { if (failure.code === 'invalid-entries') throw failure; throw error('not-world-book'); }
    const declaredEntries = spec?.entries ?? spec?.data?.entries;
    if (!entries.length && (!declaredEntries || typeof declaredEntries !== 'object')) throw error('empty-book');
    const base = String(spec?.name || spec?.data?.name || file.filename || filename(file.url) || '').replace(/\.(json|png)$/i, '').trim();
    const name = base || (kind === 'embedded' ? `${data.name || ''} · 世界书` : '世界书');
    const attribution = explicitSource || resourceSource(parsedBook.source);
    const book = { ...parsedBook, name, entries, ...(attribution ? { source: attribution } : {}) };
    const legacyFingerprint = await digest(signature(book)), ids = nativeIds(book);
    const fingerprint = await digest(legacyFingerprint + '/' + ids);
    return { target:'world',book, fingerprint, legacyFingerprint, ids, kind, url: safeUrl(file.url), bytes: bytes.length, total: entries.length, constant: entries.filter((entry) => entry.constant).length, unnamed: entries.filter((entry) => !String(entry.comment || '').trim()).length, ...(attribution ? { attribution } : {}) };
  }
  function matchesPortrait(library, item, prepared) {
    if (!prepared.portraitHash) return true;
    const recorded = item.source?.portraitHash || item.folderPortraitHash;
    if (recorded) return recorded === prepared.portraitHash;
    let asset = root.TAStore.byId(library.assets,item.avatarAssetId);
    if (item.source?.kind==='link' && !legacyPreview(item,asset)) {
      const originals = (library.assets || []).filter(candidate => legacyPreview(item,candidate));
      if (originals.length===1) asset = originals[0];
    }
    if (!asset?.dataUrl) return false;
    if (asset.dataUrl === prepared.thumbnail?.dataUrl || asset.dataUrl === prepared.avatar?.dataUrl) return true;
    if (prepared.original && asset.dataUrl.startsWith('data:image/png;base64,')) {
      try {
        const raw = Uint8Array.from(atob(asset.dataUrl.split(',')[1]), c => c.charCodeAt(0));
        const image = root.TAPng.portraitBytes(raw);
        return image.length === prepared.original.length && image.every((byte,i) => byte === prepared.original[i]);
      } catch (_) {}
    }
    return false;
  }
  function attributionDiffers(item, prepared) {
    const incoming = prepared?.attribution;
    if (!item || !incoming) return false;
    const saved = resourceSource(item.source);
    if (!saved || saved.postUrl !== incoming.postUrl || saved.author.name !== incoming.author.name) return true;
    return !!(saved.author.profileUrl && incoming.author.profileUrl && saved.author.profileUrl !== incoming.author.profileUrl);
  }
  function findExisting(library, prepared) {
    const character=prepared.target==='character',collection=character?library.characters||[]:library.worldBooks||[];
    const sameIdentity = item => character ? matchesPortrait(library,item,prepared) : nativeIds(item) === prepared.ids;
    function recordedMatch(rows) {
      return rows.find(item => item.source?.fingerprint === prepared.fingerprint) ||
        rows.find(item => item.source?.fingerprint === prepared.legacyFingerprint && sameIdentity(item));
    }
    let incoming;
    function match(rows) {
      if (!rows.length) return;
      const sameUrl = rows.filter(item => item.source?.kind === 'link' && item.source.url === prepared.url);
      let original;
      if (!prepared.attribution && sameUrl.length > 1) original = recordedMatch(sameUrl.filter(item => !resourceSource(item.source)));
      original ||= recordedMatch(sameUrl);
      if (original) return original;
      // A mirror or refreshed attachment URL can still be the same source text, even after a local edit.
      if (prepared.attribution) {
        const recorded = recordedMatch(rows.filter(item => item.source?.kind === 'link'));
        if (recorded) return recorded;
      }
      incoming ??= character ? cardSignature(prepared.character) : signature(prepared.book);
      return rows.find(item => (character ? cardSignature(item) : signature(item)) === incoming && sameIdentity(item));
    }
    if (prepared.attribution) {
      const credited = match(collection.filter(item => !attributionDiffers(item,prepared)));
      if (credited) return credited;
    }
    return match(collection);
  }
  function canUpgradePortrait(library, card, prepared) {
    const asset = root.TAStore.byId(library.assets,card?.avatarAssetId);
    return !!prepared.original && prepared.avatar?.mime==='image/png' && !prepared.avatar.linkPortraitPreview &&
      card?.source?.url===prepared.url && card.source.fingerprint===prepared.legacyFingerprint &&
      legacyPreview(card,asset) && asset.dataUrl===prepared.thumbnail?.dataUrl;
  }
  function companionCreditConflict(library, card, prepared, matchedBook) {
    if (!prepared?.attribution) return null;
    if (attributionDiffers(matchedBook,prepared)) return matchedBook;
    const bound = root.TAStore.byId(library.worldBooks,card?.embeddedBookId ?? card?.source?.embeddedBookId);
    if (attributionDiffers(bound,prepared) && findExisting({...library,worldBooks:[bound]},prepared)) return bound;
    return null;
  }
  function plan(library, prepared, requestedName, { includeBook = true, keepSourceEdition = false } = {}) {
    const match = findExisting(library,prepared);
    const differentCredit = attributionDiffers(match,prepared);
    const existing = keepSourceEdition && differentCredit ? null : match;
    if(prepared.target==='character') {
      const operations=[],stamp=new Date().toISOString();
      // Opening a differently credited card must leave its own attachments and manuscript together.
      if (existing && differentCredit) return {existingId:existing.id,cardId:existing.id,operations};
      if (existing && includeBook && prepared.embedded) {
        const book = prepared.embedded;
        if (companionCreditConflict(library,existing,book,findExisting(library,book))) {
          if (keepSourceEdition) return {...plan(library,book,book.book.name,{keepSourceEdition:true}),openKind:'world'};
          return {existingId:existing.id,cardId:existing.id,operations};
        }
      }
      let cardId=existing?.id,bookId='';
      function addAvatar(name) {
        const asset=Object.assign({id:root.TAStore.uid('asset'),name:name+' · 头像',kind:'avatar',createdAt:stamp},clone(prepared.avatar));
        operations.push({key:root.TAStore.uid('op'),kind:'add',path:['assets'],value:asset,label:name});
        return asset.id;
      }
      if(!existing) {
        const name=String(requestedName||'').trim();if(!name)throw error('name-required');
        const character=Object.assign({id:root.TAStore.uid('ch'),createdAt:stamp,updatedAt:stamp,avatarAssetId:null,expressionAssetIds:[]},clone(prepared.character),{name,source:linkSource(prepared,stamp)});
        if(prepared.avatar)character.avatarAssetId=addAvatar(name);
        cardId=character.id;operations.push({key:root.TAStore.uid('op'),kind:'add',path:['characters'],value:character,label:name});
      }
      if(includeBook&&prepared.embedded) {
        const bookPlan=plan(library,prepared.embedded,prepared.embedded.book.name,{keepSourceEdition});
        bookId=bookPlan.existingId ?? bookPlan.bookId ?? '';
        operations.push(...(bookPlan.operations||[]));
      }
      const addedCard=operations.find((op)=>op.path[0]==='characters');if(addedCard&&bookId!=='')addedCard.value.source.embeddedBookId=bookId;
      else if(existing) {
        const updated={...existing.source};
        if(prepared.original && prepared.avatar && !prepared.avatar.linkPortraitPreview && existing.source?.kind==='link' && existing.source.url===prepared.url &&
            !existing.source.portraitHash && existing.source.fingerprint===prepared.legacyFingerprint) {
          updated.fingerprint=prepared.fingerprint;
          updated.portraitHash=prepared.portraitHash;
          // Upgrade an identified automatic thumbnail on this card alone. Other works may still use it.
          if(canUpgradePortrait(library,existing,prepared)) {
            const avatarId=addAvatar(existing.name);
            operations.push({key:root.TAStore.uid('op'),kind:'set',path:['characters'],id:existing.id,field:'avatarAssetId',
              before:existing.avatarAssetId,after:avatarId,label:existing.name});
          }
        }
        if(bookId!=='')updated.embeddedBookId=bookId;
        if(JSON.stringify(updated)!==JSON.stringify(existing.source || {}))operations.push({key:root.TAStore.uid('op'),kind:'set',
          path:['characters'],id:existing.id,field:'source',before:existing.source?clone(existing.source):undefined,after:updated,label:existing.name});
      }
      return {id:root.TAStore.uid('proposal'),task:'import:link',createdAt:stamp,operations,cardId,bookId,existingId:existing?.id};
    }
    if (existing) return { existingId: existing.id };
    const name = String(requestedName || '').trim(); if (!name) throw error('name-required');
    const book = Object.assign({}, clone(prepared.book), { id: root.TAStore.uid('book'), name, source: linkSource(prepared,new Date().toISOString()) });
    book.entries.forEach((entry) => { entry.id = root.TAStore.uid('lore'); });
    return { id: root.TAStore.uid('proposal'), task: 'import:link', bookId:book.id,createdAt: new Date().toISOString(), operations: [{ key: root.TAStore.uid('op'), kind: 'add', path: ['worldBooks'], value: book, label: name }] };
  }
  function undo(library,receipt) {
    try {root.NIJANAI.undo(library,receipt);}
    catch(cause) {
      if(cause.code==='work-in-use')throw Object.assign(error('import-in-use'),{references:cause.references});
      throw cause;
    }
  }
  const api = { MAX_BYTES, TIMEOUT, error, normalizeUrl, safeUrl, filename, download, downloadBrowser, readResponse, prepare, findExisting, attributionDiffers, companionCreditConflict, plan, signature, cardSignature, legacyPreview, canUpgradePortrait, undo };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TALinkImport = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
