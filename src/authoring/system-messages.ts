(() => {
  type Category = 'alerts' | 'ai' | 'storage' | 'system';
  type Severity = 'error' | 'warning' | 'info' | 'success';
  type Filter = 'all' | 'alerts' | 'ai' | 'storage';
  type Work = {kind: 'character' | 'book'; id: string | number; name: string};
  type Storage = {getItem(key: string): string | null; setItem(key: string, value: string): void};
  type Message = {
    id: string; createdAt: string; category: Category; severity: Severity; event: string;
    title: string; summary: string; detail: string; route: string; work?: Work; taskId: string;
    status: string; phase: string; profileName:string; provider:string; model: string; protocol: string; scope: string; reasoning: string;
    output: string; error: string; usage: string; settings: boolean; read: boolean; emptyReason?:'reasoning';
    errorCode?:string; basePreset?:{name:string;count:number;tokens:number;profileId:string};
    models?: string[]; catalogOmitted?: boolean; syncRevision?: string; syncChanges?: string;
  };
  type Input = Partial<Record<keyof Message, unknown>>;
  type Task = Input & {startedAt?: string; label?: string; errorCode?: string; httpStatus?: number; usageStats?:unknown};
  const LIMIT = 120, KEY = 'quilvori.system-messages.v1';
  const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
  const app = globalThis as unknown as {crypto?: {randomUUID(): string}; TASystemMessages: unknown;
    NIJANAI?:{MODULES:object; CARD_FIELDS:object; ENTRY_FIELDS:object}};
  let sequence = 0;

  // Header echoes can arrive as name/value objects in either order, nested
  // JSON strings or unfinished tuples. Punctuation inside a quoted secret is
  // not a reliable closing delimiter. Suppress the entire affected field.
  const protectedEntry = /(?:["'](?:name|key)["']\s*:\s*|\[\s*)["'](?:private_key|(?:x[-_](?:goog[-_])?)?api[-_]?key|access_token|authorization)["']/i;
  function scrubHeaders(text: string): string {
    if (!/key|token|authorization/i.test(text)) return text;
    // Inspect serialized JSON at arbitrary nesting depth without parsing a
    // partial stream or using a delimiter that could be part of the key value.
    const flat = text.includes('\\') ? text.replace(/\\[nrt]/g,' ').replaceAll('\\','') : text;
    if (protectedEntry.test(flat) ||
        /(?:private_key|(?:x[-_](?:goog[-_])?)?api[-_]?key|access_token|authorization)(?:["']\s*[:=]|\s*[:=]\s*[\[{])/i.test(flat)) return '•••';
    return text.replace(/\b(?:x[-_](?:goog[-_])?)?api[-_]key(?:[ \t]*[:=]|[ \t]+)[^\r\n]*/gi,'•••');
  }
  // Exact request values belong at both boundaries. Heuristics for logs (for
  // example a long base64-looking word) must never rewrite authored text.
  function maskValues(value:string, keys:string[], content=false, modelId=false):string {
    if (!value || !keys.length) return value;
    const replacement=content ? '[redacted]' : '•••';
    const ordered=keys.filter(Boolean).sort((a,b)=>b.length-a.length);
    function mask(text:string) {
      for (const key of ordered) {
        if (!text.includes(key)) continue;
        const ai=app.NIJANAI;
        const protocol=content && [ai?.MODULES,ai?.CARD_FIELDS,ai?.ENTRY_FIELDS].some(fields=>fields && Object.hasOwn(fields,key));
        if (key.length>=8 && !protocol) text=text.split(key).join(replacement);
        else {
          // Short local placeholders must not change unrelated words, JSON
          // property names or numeric/boolean fields in a structured result.
          const literal=key.replace(/[.*+?^$()|[\]{}\\]/g,'\\$&');
          // Spaces need not surround an ASCII header in Chinese or Japanese.
          // Keep Latin words intact and reserve path punctuation for model IDs.
          const scalar=/^(?:true|false|null|-?\d+(?:\.\d+)?)$/.test(key);
          const ascii=!modelId && !scalar && key.length>1 && /^[\x20-\x7e]+$/.test(key);
          const word='['+(ascii?'\\p{Script=Latin}':'\\p{L}')+'\\p{N}\\p{M}_'+(modelId?'./':'')+'-]';
          const syntax=content && scalar ? '|\\s*[,}\\]]' : '';
          const pattern=key.length>=8 ? literal : '(?<!'+word+')'+literal+'(?!'+word+syntax+')';
          text=text.replace(new RegExp(pattern,'gu'),(match,offset:number)=>{
            // Header text that coincides with a protocol property is not
            // present in the authored value. Unknown property names stay guarded.
            if(protocol && text[offset-1]==='"' && /^"\s*:/.test(text.slice(offset+match.length)))return match;
            return replacement;
          });
        }
      }
      return text;
    }
    const text=mask(value);
    // A key with quotes or backslashes, or an escaped JSON code point, can
    // survive a literal search. Never reserialize or partly edit the document.
    let probe=text;
    for(let depth=0;depth<4 && probe.includes('\\');depth++){
      const decoded=probe.replace(/\\(?:u[0-9a-fA-F]{4}|["\\/bfnrt])/g,escape=>JSON.parse('"'+escape+'"'));
      if (decoded===probe) break;
      if (mask(decoded)!==decoded) return replacement;
      probe=decoded;
    }
    return text;
  }
  function authored(text:string, keys:string[]):string {
    const masked=maskValues(text,keys,true);
    // Clearly labelled credential fields and PEMs are unsafe even when the
    // gateway echoed a value other than the currently selected credential.
    if (scrubHeaders(masked)!==masked ||
        /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----|\b(?:api[_ -]?key|authorization|access_token|private_key)\s*[:=]/i.test(masked))
      return '[redacted]';
    return masked;
  }
  function redact(value: unknown, keys: string[] = [], limit = 6000, keepTail = false, modelId = false): string {
    let text = typeof value === 'string' ? value : value == null ? '' : JSON.stringify(value) || '';
    // Scrub the complete input before clipping, including a data URI split over several lines.
    text = maskValues(text,keys,false,modelId);
    text = text.replace(/-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----[\s\S]*?(?:-----END (?:[A-Z0-9]+ )*PRIVATE KEY-----|$)/gi, '•••')
      .replace(/data:image\/[\w.+-]+(?:;[\w=.+-]+)*;base64\s*,(?:[A-Za-z0-9+/_=-]|[\r\n])*/gi, '•••')
      .replace(/\bBearer\b(?:[ \t]+[^\s"',;<>)\]}]+)?/gi, '•••');
    text = scrubHeaders(text)
      // Also match a key inside a serialized JSON string and an unfinished value arriving over SSE.
      .replace(/\\?["']?(?:private_key|(?:x[-_](?:goog[-_])?)?api[-_ ]?key|access_token|authorization)\\?["']?\s*[:=]\s*(?:\\"[^\r\n]*|"(?:[^"\\]|\\.)*(?:"|$)|'(?:[^'\\]|\\.)*(?:'|$)|[^\r\n,;}\]]*)/gi, '•••')
      .replace(/\b(?:sk-[\w-]{8,}|AIza[\w-]{20,})/g, '•••')
      .replace(/^(?:[A-Za-z0-9+/]{60,76}\r?\n){2,}[A-Za-z0-9+/=]*/gm, '•••');
    // A long repository path is a valid model ID, even when it resembles base64.
    if (!modelId) text = text.replace(/[A-Za-z0-9+/_-]{100,}={0,2}/g, '•••');
    if (text.length <= limit) return text;
    if (!keepTail) return text.slice(0, limit - 1) + '…';
    const head = Math.floor((limit - 1) / 2);
    return text.slice(0, head) + '…' + text.slice(-(limit - head - 1));
  }
  function matches(row: Message, filter: Filter) {
    if (filter === 'all') return true;
    if (filter === 'alerts') return row.severity === 'error' || row.severity === 'warning';
    return row.category === filter;
  }
  function create(storage?: Storage, credentials: (catalog?:boolean) => string[] = () => [], changed: () => void = () => {}) {
    let rows: Message[] = [];
    const clean = (value: unknown, limit?: number, modelIds = false) => redact(value, credentials(modelIds), limit, false, modelIds);
    // Validate each identifier before joining the list. Multiple legitimate
    // model paths on adjacent lines can otherwise resemble one PEM payload.
    const cleanModels = (models: unknown[], keys = credentials(true)) => models
      .filter((id): id is string => typeof id === 'string')
      .map(id => redact(id, keys, Number.MAX_SAFE_INTEGER, false, true));
    function normalize(raw: Input, extraKeys: string[] = []): Message {
      const catalog = Array.isArray(raw.models) || raw.catalogOmitted === true;
      const keys = [...credentials(catalog), ...extraKeys];
      const text = (value: unknown, limit: number, keepTail = false) => redact(value, keys, limit, keepTail);
      const work = raw.work, base=raw.basePreset;
      const hasBase=object(base) && typeof base.name==='string' && typeof base.profileId==='string' &&
        typeof base.count==='number' && Number.isSafeInteger(base.count) && base.count>0 &&
        typeof base.tokens==='number' && Number.isSafeInteger(base.tokens) && base.tokens>=0;
      const category = raw.category === 'alerts' || raw.category === 'ai' || raw.category === 'storage' ? raw.category : 'system';
      const severity = raw.severity === 'error' || raw.severity === 'warning' || raw.severity === 'success' ? raw.severity : 'info';
      return {
        id: text(raw.id, 120) || app.crypto?.randomUUID() || 'msg-' + Date.now() + '-' + (++sequence),
        createdAt: text(raw.createdAt, 48) || new Date().toISOString(), category, severity,
        event: text(raw.event, 120) || '界面提示', title: text(raw.title, 180), summary: text(raw.summary, 420),
        detail: redact(raw.detail, keys, 2800, false, catalog), route: text(raw.route, 80),
        ...(object(work) && (work.kind === 'character' || work.kind === 'book') &&
          (typeof work.id === 'string' && work.id !== '' || typeof work.id === 'number' && Number.isSafeInteger(work.id))
          ? {work: {kind: work.kind, id: typeof work.id === 'number' ? work.id : text(work.id, 180), name: text(work.name, 240)}} : {}),
        taskId: text(raw.taskId, 120), status: text(raw.status, 60), phase: text(raw.phase, 60),
        profileName:text(raw.profileName,180), provider:text(raw.provider,160),
        model: catalog ? redact(raw.model, keys, 2048, false, true) : text(raw.model, 160),
        protocol: text(raw.protocol, 60), scope: text(raw.scope, 3200),
        reasoning: text(raw.reasoning, 6000, true), output: text(raw.output, 4000, true), error: text(raw.error, 1600, true),
        usage: text(raw.usage, 360), settings: raw.settings === true, read: raw.read === true,
        ...(typeof raw.errorCode==='string' && {errorCode:text(raw.errorCode,80)}),
        ...(hasBase && {basePreset:{name:text(base.name,180),profileId:text(base.profileId,180),
          count:base.count as number,tokens:base.tokens as number}}),
        ...(raw.emptyReason==='reasoning' && {emptyReason:'reasoning' as const}),
        ...(Array.isArray(raw.models) ? {models:cleanModels(raw.models, keys)} :
          raw.catalogOmitted === true ? {catalogOmitted:true} : {}),
        ...(typeof raw.syncRevision === 'string' && /^[a-f0-9]{64}$/i.test(raw.syncRevision)
          ? {syncRevision:raw.syncRevision, syncChanges:text(raw.syncChanges,2800)} : {}),
      };
    }
    // Stream updates should not serialize thousands of unchanged model IDs each time.
    // Only the persisted history has a catalog budget, newest first. The current page
    // always retains the full arrays, including if the browser rejects a storage write.
    const catalogBudget = 768 * 1024;
    const snapshots = new WeakMap<Message, {read:boolean; full:string; bytes:number; compact:string}>();
    function utf8Bytes(text: string) {
      let bytes = 0;
      for (const character of text) {
        const code = character.codePointAt(0)!;
        bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
      }
      return bytes;
    }
    function persist() {
      if (!storage) return;
      let remaining=catalogBudget;
      const serialized=rows.map(row=>{
        if (!row.models?.length) return JSON.stringify(row);
        let cached=snapshots.get(row);
        if (!cached || cached.read!==row.read) {
          const compact=JSON.stringify({...row,models:undefined,catalogOmitted:true});
          const full=JSON.stringify(row);
          const bytes=utf8Bytes(full);
          cached={read:row.read,full:bytes<=catalogBudget ? full : '',bytes,compact};
          snapshots.set(row,cached);
        }
        if (cached.bytes>remaining) return cached.compact;
        remaining-=cached.bytes;
        return cached.full;
      });
      try { storage.setItem(KEY,'['+serialized.join(',')+']'); }
      catch {
        const compact=rows.map((row,i)=>snapshots.get(row)?.compact ?? serialized[i]);
        try { storage.setItem(KEY,'['+compact.join(',')+']'); } catch { /* In-memory only. */ }
      }
    }
    function save() {
      persist();
      changed();
    }
    try {
      const saved: unknown = JSON.parse(storage?.getItem(KEY) || '[]');
      if (Array.isArray(saved)) rows = saved.slice(0, LIMIT).filter(object).map(value => {
        const row = normalize(value);
        // A fresh document cannot own a stream from the previous document.
        if (row.taskId && row.status === 'running') {
          Object.assign(row, {status: 'cancelled', event: '模型任务已中断', severity: 'warning', read: false});
        }
        return row;
      });
      if (rows.length) persist();
    } catch { /* Invalid or unavailable session storage starts a new in-memory history. */ }
    function put(raw: Input, extraKeys: string[] = []) {
      const row = normalize(raw, extraKeys);
      const index = rows.findIndex(item => item.id === row.id);
      if (index < 0) rows.unshift(row);
      else rows[index] = row;
      if (rows.length > LIMIT) rows.length = LIMIT;
      save();
      return row;
    }
    function task(record: Task, origin: Input = {}, extraKeys: string[] = []) {
      if (!record.id) return;
      const taskId = redact(record.id, [...credentials(), ...extraKeys], 120);
      const old = rows.find(item => item.taskId === taskId);
      const status = record.status || old?.status || 'running';
      const phase = record.phase || old?.phase || 'waiting';
      const failed = status === 'error', interrupted = status === 'cancelled';
      const warning = interrupted || status === 'partial' || status === 'needs_input';
      const event = failed ? '模型请求失败' : interrupted ? '模型任务已中断' : warning ? '模型任务需要处理' :
        status !== 'running' ? '模型已返回结果' : phase === 'reasoning' ? '模型思考中' :
        phase === 'writing' ? '模型正在回复' : '模型请求中';
      return put({...origin, ...old, taskId, createdAt: old?.createdAt || record.startedAt, category: 'ai',
        severity: failed ? 'error' : warning ? 'warning' : status === 'running' ? 'info' : 'success', event,
        title: record.label ?? old?.title, summary: record.error || record.output || record.reasoning || record.label || old?.summary,
        status, phase, profileName:record.profileName ?? old?.profileName, provider:record.provider ?? old?.provider,
        model: record.model ?? old?.model, protocol: record.protocol ?? old?.protocol,
        scope: record.scope ?? old?.scope, reasoning: record.reasoning ?? old?.reasoning, output: record.output ?? old?.output,
        error: record.error ?? old?.error, usage: record.usageStats ?? record.usage ?? old?.usage,
        emptyReason:record.emptyReason,errorCode:record.errorCode,basePreset:record.basePreset ?? old?.basePreset,
        settings: failed && (record.emptyReason==='reasoning' || !record.errorCode || /request|http|network|timeout|protocol|config|connect|auth|budget/i.test(record.errorCode) ||
          Number(record.httpStatus) >= 400), read: old?.status === status && old.read}, extraKeys);
    }
    function mark(id?: string) {
      let dirty = false;
      for (const row of rows) if (!row.read && (id === undefined || row.id === id)) { row.read = true; dirty = true; }
      if (dirty) save();
    }
    function list(filter: Filter = 'all') { return rows.filter(row => matches(row, filter)); }
    function clear(filter: Filter) { rows = rows.filter(row => !matches(row, filter)); save(); }
    function counts() {
      return {all: rows.length, alerts: list('alerts').length, ai: list('ai').length, storage: list('storage').length,
        unread: rows.filter(row => !row.read).length, hasError: rows.some(row => !row.read && row.severity === 'error'),
        running: rows.find(row => row.category === 'ai' && row.status === 'running')?.id};
    }
    return {put, task, mark, clear, list, counts, clean, cleanModels};
  }
  app.TASystemMessages = {create, redact, maskValues, authored, key: KEY, limit: LIMIT};
})();
