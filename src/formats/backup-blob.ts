/// <reference lib="dom" />
// Encode a captured, portable backup in bounded pieces. Native JSON escaping
// and two-space indentation keep the resulting file compatible with older editions.
async function backupBlob(packet: Record<string, unknown>): Promise<Blob> {
  // Inspect session text while streaming. Assets elsewhere in the backup
  // retain their original images without an extra stringify of the snapshot.
  const sessions=(packet.workState as Record<string,unknown> | undefined)?.creationSessions;
  const chunkSize = 128 * 1024;
  const indents = [''], ancestors = new Set<object>();
  function indent(level: number): string {
    while (indents.length <= level) indents.push(indents.at(-1)! + '  ');
    return indents[level]!;
  }
  function* quoted(text: string): Generator<string> {
    if (text.length <= chunkSize) { yield JSON.stringify(text); return; }
    yield '"';
    for (let start = 0; start < text.length;) {
      let end = Math.min(start + chunkSize, text.length);
      const last = text.charCodeAt(end - 1);
      // Splitting between a surrogate pair would encode the two halves separately.
      if (end < text.length && last >= 0xd800 && last <= 0xdbff) end--;
      const slice = text.slice(start, end);
      // Image data URLs consist entirely of JSON-safe characters.
      yield /["\\\x00-\x1f\ud800-\udfff]/.test(slice) ? JSON.stringify(slice).slice(1, -1) : slice;
      start = end;
    }
    yield '"';
  }
  const small = (v: unknown) => v === null || (typeof v !== 'object' && (typeof v !== 'string' || v.length <= 4096));
  function* parts(value: unknown, level: number, inSession = false): Generator<string> {
    if (typeof value === 'string') {
      if (inSession && /data:image\/[^,\s]*;base64,/i.test(value)) throw new TypeError('工作状态备份内容无效');
      yield* quoted(value); return;
    }
    if (value === null || typeof value !== 'object') { yield JSON.stringify(value) ?? 'null'; return; }
    inSession ||= value === sessions;
    const array = Array.isArray(value), record = value as Record<string, unknown>;
    const keys = array ? [] : Object.keys(record);
    // Native encoding handles common short records in one pass, as well as legacy
    // structured-clone values with special JSON semantics such as boxed numbers.
    if (!inSession && ((!array && Object.prototype.toString.call(value) !== '[object Object]') ||
        (array ? value.length <= 8 && value.every(small) : keys.length <= 16 && keys.every(k => k.length <= 256 && small(record[k]))))) {
      yield JSON.stringify(value, null, 2).replaceAll('\n', '\n' + indent(level));
      return;
    }
    if (ancestors.has(value)) throw new TypeError('Circular backup data');
    ancestors.add(value);
    const padding = '\n' + indent(level + 1);
    yield array ? '[' : '{';
    let count = 0;
    function* member(key: string, child: unknown): Generator<string> {
      if (child && typeof child === 'object' && 'toJSON' in child && typeof child.toJSON === 'function') child = child.toJSON(key);
      const missing = child === undefined || typeof child === 'function' || typeof child === 'symbol';
      if (missing && !array) return;
      yield (count++ ? ',' : '') + padding;
      if (!array) { yield* quoted(key); yield ': '; }
      yield* parts(missing ? null : child, level + 1, inSession);
    }
    if (array) { for (let i = 0; i < value.length; i++) yield* member(String(i), value[i]); }
    else { for (const key of keys) yield* member(key, record[key]); }
    if (count) yield '\n' + indent(level);
    yield array ? ']' : '}';
    ancestors.delete(value);
  }
  const fragments = parts(packet, 0);
  const encoder = new TextEncoder();
  let deadline = performance.now() + 8;
  const host = globalThis as typeof globalThis & { scheduler?: { postTask(fn: () => void, options: {priority: 'background'}): Promise<void> } };
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (performance.now() >= deadline) {
        if (host.scheduler?.postTask) await host.scheduler.postTask(() => {}, {priority:'background'});
        else await new Promise<void>(resolve => setTimeout(resolve, 0));
        deadline = performance.now() + 8;
      }
      const pieces: string[] = [];
      let length = 0;
      while (length < chunkSize && pieces.length < 4096) {
        const next = fragments.next();
        if (next.done) {
          if (pieces.length) controller.enqueue(encoder.encode(pieces.join('')));
          controller.close();
          return;
        }
        pieces.push(next.value);
        length += next.value.length;
      }
      controller.enqueue(encoder.encode(pieces.join('')));
    },
  });
  return new Response(stream, {headers:{'Content-Type':'application/json;charset=utf-8'}}).blob();
}
