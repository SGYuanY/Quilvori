/// <reference lib="dom" />
// Encode a captured, portable backup in bounded pieces. Native JSON escaping
// and two-space indentation keep the resulting file compatible with older editions.
async function backupBlob(packet: Record<string, unknown>): Promise<Blob> {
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
      yield JSON.stringify(text.slice(start, end)).slice(1, -1);
      start = end;
    }
    yield '"';
  }
  const small = (v: unknown) => v === null || (typeof v !== 'object' && (typeof v !== 'string' || v.length <= 4096));
  function* parts(value: unknown, level: number): Generator<string> {
    if (typeof value === 'string') { yield* quoted(value); return; }
    if (value === null || typeof value !== 'object') { yield JSON.stringify(value) ?? 'null'; return; }
    const array = Array.isArray(value), record = value as Record<string, unknown>;
    const keys = array ? [] : Object.keys(record);
    // Native encoding handles common short records in one pass, as well as legacy
    // structured-clone values with special JSON semantics such as boxed numbers.
    if ((!array && Object.prototype.toString.call(value) !== '[object Object]') ||
        (array ? value.length <= 8 && value.every(small) : keys.length <= 16 && keys.every(k => k.length <= 256 && small(record[k])))) {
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
      yield* parts(missing ? null : child, level + 1);
    }
    if (array) { for (let i = 0; i < value.length; i++) yield* member(String(i), value[i]); }
    else { for (const key of keys) yield* member(key, record[key]); }
    if (count) yield '\n' + indent(level);
    yield array ? ']' : '}';
    ancestors.delete(value);
  }
  const blobs: Blob[] = [];
  let pieces: string[] = [], length = 0, deadline = performance.now() + 8;
  function seal() {
    if (!pieces.length) return;
    blobs.push(new Blob([pieces.join('')]));
    pieces = []; length = 0;
  }
  const host = globalThis as typeof globalThis & { scheduler?: { postTask(fn: () => void, options: {priority: 'background'}): Promise<void> } };
  for (const fragment of parts(packet, 0)) {
    pieces.push(fragment); length += fragment.length;
    if (length >= chunkSize || pieces.length >= 4096) {
      seal();
      if (performance.now() >= deadline) {
        if (host.scheduler?.postTask) await host.scheduler.postTask(() => {}, {priority:'background'});
        else await new Promise<void>(resolve => setTimeout(resolve, 0));
        deadline = performance.now() + 8;
      }
    }
  }
  seal();
  return new Blob(blobs, {type:'application/json;charset=utf-8'});
}
