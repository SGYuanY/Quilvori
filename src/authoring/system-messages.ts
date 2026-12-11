(() => {
  type Category = 'alerts' | 'ai' | 'storage' | 'system';
  type Severity = 'error' | 'warning' | 'info' | 'success';
  type Filter = 'all' | 'alerts' | 'ai' | 'storage';
  type Work = {kind: 'character' | 'book'; id: string | number; name: string};
  type Storage = {getItem(key: string): string | null; setItem(key: string, value: string): void};
  type Message = {
    id: string; createdAt: string; category: Category; severity: Severity; event: string;
    title: string; summary: string; detail: string; route: string; work?: Work; taskId: string;
    status: string; phase: string; model: string; protocol: string; scope: string; reasoning: string;
    output: string; error: string; usage: string; settings: boolean; read: boolean;
  };
  type Input = Partial<Record<keyof Message, unknown>>;
  type Task = Input & {startedAt?: string; label?: string; errorCode?: string; httpStatus?: number};
  const LIMIT = 120, KEY = 'quilvori.system-messages.v1';
  const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
  const app = globalThis as unknown as {crypto?: {randomUUID(): string}; TASystemMessages: unknown};
  let sequence = 0;

  function redact(value: unknown, keys: string[] = [], limit = 6000, keepTail = false): string {
    let text = typeof value === 'string' ? value : value == null ? '' : JSON.stringify(value) || '';
    // Scrub the complete input before clipping, including a data URI split over several lines.
    text = text.replace(/data:image\/[\w.+-]+(?:;[\w=.+-]+)*;base64\s*,(?:[A-Za-z0-9+/_=-]|[\r\n])*/gi, '•••')
      .replace(/\bBearer\b(?:[ \t]+[^\s"',;<>)\]}]+)?/gi, '•••')
      .replace(/(["']?(?:x[-_]api[-_]key|api[-_ ]?key|access_token|authorization)["']?\s*[:=]\s*["']?)[^\s,;"'}]+/gi, '$1•••')
      .replace(/\b(?:sk-[\w-]{8,}|AIza[\w-]{20,})/g, '•••')
      .replace(/^(?:[A-Za-z0-9+/]{60,76}\r?\n){2,}[A-Za-z0-9+/=]*/gm, '•••')
      .replace(/[A-Za-z0-9+/_-]{100,}={0,2}/g, '•••');
    for (const key of keys) if (key) text = text.split(key).join('•••');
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
  function create(storage?: Storage, credentials: () => string[] = () => [], changed: () => void = () => {}) {
    let rows: Message[] = [];
    const clean = (value: unknown, limit?: number) => redact(value, credentials(), limit);
    function normalize(raw: Input, extraKeys: string[] = []): Message {
      const keys = [...credentials(), ...extraKeys];
      const text = (value: unknown, limit: number, keepTail = false) => redact(value, keys, limit, keepTail);
      const work = raw.work;
      const category = raw.category === 'alerts' || raw.category === 'ai' || raw.category === 'storage' ? raw.category : 'system';
      const severity = raw.severity === 'error' || raw.severity === 'warning' || raw.severity === 'success' ? raw.severity : 'info';
      return {
        id: text(raw.id, 120) || app.crypto?.randomUUID() || 'msg-' + Date.now() + '-' + (++sequence),
        createdAt: text(raw.createdAt, 48) || new Date().toISOString(), category, severity,
        event: text(raw.event, 120) || '界面提示', title: text(raw.title, 180), summary: text(raw.summary, 420),
        detail: text(raw.detail, 2800), route: text(raw.route, 80),
        ...(object(work) && (work.kind === 'character' || work.kind === 'book') &&
          (typeof work.id === 'string' && work.id !== '' || typeof work.id === 'number' && Number.isSafeInteger(work.id))
          ? {work: {kind: work.kind, id: typeof work.id === 'number' ? work.id : text(work.id, 180), name: text(work.name, 240)}} : {}),
        taskId: text(raw.taskId, 120), status: text(raw.status, 60), phase: text(raw.phase, 60),
        model: text(raw.model, 160), protocol: text(raw.protocol, 60), scope: text(raw.scope, 3200),
        reasoning: text(raw.reasoning, 6000, true), output: text(raw.output, 4000, true), error: text(raw.error, 1600, true),
        usage: text(raw.usage, 360), settings: raw.settings === true, read: raw.read === true,
      };
    }
    function save() {
      try { storage?.setItem(KEY, JSON.stringify(rows)); } catch { /* In-memory history remains accessible. */ }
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
      if (rows.length) storage?.setItem(KEY, JSON.stringify(rows));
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
        status, phase, model: record.model ?? old?.model, protocol: record.protocol ?? old?.protocol,
        scope: record.scope ?? old?.scope, reasoning: record.reasoning ?? old?.reasoning, output: record.output ?? old?.output,
        error: record.error ?? old?.error, usage: record.usage ?? old?.usage,
        settings: failed && (!record.errorCode || /request|http|network|timeout|protocol|config|connect|auth/i.test(record.errorCode) ||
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
    return {put, task, mark, clear, list, counts, clean};
  }
  app.TASystemMessages = {create, redact, key: KEY, limit: LIMIT};
})();
