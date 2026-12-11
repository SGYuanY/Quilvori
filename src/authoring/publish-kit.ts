// Publication works on copies of library records. Opaque vendor payloads are never traversed.
(() => {
  type Card = LibraryCard & Fields;
  type Book = LibraryBook & Fields;
  type Options = {creator?: string; version?: string; removeDraftTags?: boolean | readonly string[];
    clearNotes?: boolean; stripSource?: boolean};
  type Translate = (key: string, variables?: Record<string,string | number>) => string;
  type Entry = {path:string; bytes:Uint8Array};
  const runtime = globalThis as unknown as {
    TAContext:{estimate(text:string):{chars:number; tokens:number}};
    TAPng:{crc32(bytes:Uint8Array):number};
  };
  const maxFiles = 256, maxBytes = 64 * 1024 * 1024;
  const draft = /(?:^|[^\p{L}\p{N}])(?:draft|wip|test|debug|todo)(?=$|[^\p{L}\p{N}])|草稿|测试|调试|待改/iu;
  const present = (v:unknown) => String(v ?? '').trim().length > 0;
  const record = (value:unknown): value is Fields => !!value && typeof value === 'object' && !Array.isArray(value);

  function sourceSlots(card:Card, book?:Book | null) {
    const slots: [Fields,string][] = [];
    function slot(container:unknown, key:string) {
      if (record(container) && Object.hasOwn(container,key)) slots.push([container,key]);
    }
    const metadata = card.stMetadata;
    for (const level of [card,metadata?.header,metadata?.extra,book,book?.stBookFields]) {
      if (!level) continue;
      slot(level,'source'); slot(level,'quilvori_source'); slot(level.extensions,'quilvori_source');
    }
    slot(metadata?.extensions,'quilvori_source'); slot(book?.stBookExtensions,'quilvori_source');
    for (const entry of book?.entries || []) {
      slot(entry.stExtensions,'quilvori_source');
      for (const level of [entry.stSettings,entry.stEmbedded]) {
        slot(level,'quilvori_source');slot(level?.extensions,'quilvori_source');
      }
    }
    return slots;
  }
  function statistics(card:Card, book?:Book | null) {
    const greetings = [card.first_mes,...(card.alternate_greetings || [])].filter(present);
    const entries = book?.entries || [];
    const text = [card.description,card.personality,card.scenario,...greetings,card.mes_example,
      card.system_prompt,card.post_history_instructions,card.creator_notes,book?.description,...entries.map(entry=>entry.content)];
    let chars = 0, tokens = 0;
    for (const value of text) {
      if (!present(value)) continue;
      const size = runtime.TAContext.estimate(value!);
      chars += size.chars; tokens += size.tokens;
    }
    const enabled = entries.filter(entry=>entry.enabled !== false);
    return {chars,tokens,greetings:greetings.length,enabled:enabled.length,constant:enabled.filter(entry=>entry.constant).length};
  }
  function auditPublish(card:Card, book?:Book | null) {
    const issues: string[] = [];
    const draftTags = [...new Set((card.tags || []).filter(tag=>draft.test(tag)))];
    if (!present(card.creator)) issues.push('缺少作者署名');
    if (!present(card.character_version)) issues.push('缺少作品版本号');
    if (draftTags.length) issues.push('发现草稿标签');
    if (present(card.creator_notes)) issues.push('含有创作者备注');
    if (sourceSlots(card,book).some(([owner,key])=>owner[key]!=null && owner[key]!=='')) issues.push('含有本地来源信息');
    return {issues,draftTags,stats:statistics(card,book)};
  }
  function sanitizeForPublish(original:Card, companion?:Book | null, options:Options = {}) {
    const card = structuredClone(original), book = companion ? structuredClone(companion) : null;
    if (options.creator !== undefined) card.creator = options.creator;
    if (options.version !== undefined) card.character_version = options.version;
    const remove = options.removeDraftTags;
    if (remove && Array.isArray(card.tags)) {
      card.tags = card.tags.filter(tag=>!draft.test(tag) || (remove !== true && !remove.includes(tag)));
    }
    if (options.clearNotes) {
      card.creator_notes = '';
      // Some v2 imports also carry the legacy note inside data.
      if (card.stMetadata?.extra && Object.hasOwn(card.stMetadata.extra,'creatorcomment')) card.stMetadata.extra.creatorcomment = '';
    }
    if (options.stripSource !== false) for (const [container,key] of sourceSlots(card,book)) delete container[key];
    return {card,book};
  }
  function buildReadme(card:Card, stats:ReturnType<typeof statistics>, paths:readonly string[], t:Translate) {
    const line = (value:unknown) => String(value ?? '').replace(/[\r\n\t]+/g,' ').trim();
    const lines = [line(card.name), t('publish.byline',{author:line(card.creator) || '—',version:line(card.character_version) || '—'}),
      t('publish.size',stats),t('publish.counts',stats),'',t('安装说明'),t('在酒馆的角色管理中导入 characters 下的 PNG。')];
    if (paths.some(path=>path.startsWith('worlds/'))) lines.push(t('在世界书面板中导入 worlds 下的 JSON。'));
    if (paths.some(path=>path.startsWith('regex/'))) lines.push(t('在正则扩展中导入 regex 下的脚本。'));
    if (paths.some(path=>path.startsWith('QuickReplies/'))) lines.push(t('在快捷回复设置中导入并启用 QuickReplies 下的回复集。'));
    return [...lines,'',t('包内文件'),...paths,''].join('\r\n');
  }

  function validatePublishPaths(paths:readonly string[]) {
    if (!paths.length || paths.length > maxFiles) throw new Error('publish.zipLimit');
    const files = new Set<string>(), directories = new Set<string>(), encoder = new TextEncoder();
    const device = /^(?:con|prn|aux|nul|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³]) *(?:\.|$)/i;
    for (const path of paths) {
      if (typeof path !== 'string' || path.length > 1024) throw new Error('publish.zipPath');
      const parts = path.split('/');
      if (parts.some(part=>!part || /[<>:"\\|?*\u0000-\u001f\u007f]|[. ]$/.test(part) || device.test(part) ||
          /[\uD800-\uDFFF]/u.test(part) || encoder.encode(part).length > 255)) throw new Error('publish.zipPath');
      const normalized = parts.map(part=>part.normalize('NFC').toLowerCase());
      const key = normalized.join('/');
      if (files.has(key) || directories.has(key)) throw new Error('publish.zipDuplicate');
      let parent = '';
      for (const part of normalized.slice(0,-1)) {
        parent = parent ? parent+'/'+part : part;
        if (files.has(parent)) throw new Error('publish.zipDuplicate');
        directories.add(parent);
      }
      files.add(key);
    }
  }
  function buildPublishZip(entries:readonly Entry[]) {
    if (!Array.isArray(entries) || entries.length > maxFiles) throw new Error('publish.zipLimit');
    validatePublishPaths(entries.map(entry=>entry?.path));
    const encoder = new TextEncoder();
    const names = entries.map(entry=>encoder.encode(entry.path));
    let size = 22;
    entries.forEach(({bytes},i)=>{
      if (!ArrayBuffer.isView(bytes) || Object.prototype.toString.call(bytes) !== '[object Uint8Array]') throw new Error('publish.zipData');
      size += 76 + 2*names[i]!.length + bytes.byteLength;
      if (size > maxBytes) throw new Error('publish.zipLimit');
    });
    const output = new Uint8Array(size), view = new DataView(output.buffer);
    let offset = 0;
    const u16 = (n:number) => { view.setUint16(offset,n,true); offset+=2; };
    const u32 = (n:number) => { view.setUint32(offset,n,true); offset+=4; };
    const append = (bytes:Uint8Array) => { output.set(bytes,offset); offset+=bytes.length; };
    const records = entries.map(({bytes},i)=>({bytes,name:names[i]!,crc:runtime.TAPng.crc32(bytes),start:0}));
    function common(row:typeof records[number]) {
      u16(20); u16(0x0800); u16(0); // ZIP 2.0, UTF-8, STORE
      u16(0); u16(33); // Fixed DOS date, 1980-01-01
      u32(row.crc); u32(row.bytes.length); u32(row.bytes.length); u16(row.name.length); u16(0);
    }
    for (const row of records) {
      row.start = offset;
      u32(0x04034b50); common(row); append(row.name); append(row.bytes);
    }
    const directory = offset;
    for (const row of records) {
      u32(0x02014b50); u16(20); common(row); u16(0); u16(0); u16(0); u32(0); u32(row.start); append(row.name);
    }
    const directorySize = offset-directory;
    u32(0x06054b50); u16(0); u16(0); u16(records.length); u16(records.length); u32(directorySize); u32(directory); u16(0);
    return output;
  }
  Object.assign(globalThis,{TAPublishKit:{auditPublish,sanitizeForPublish,statistics,buildReadme,validatePublishPaths,buildPublishZip,maxFiles,maxBytes}});
})();
