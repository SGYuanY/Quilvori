// Protocol-independent JSON handling. Never infer a missing quote, delimiter or field.
(() => {
  const invalid = () => { throw new SyntaxError('JSON'); };
  function thoughts(raw: string) {
    let text = raw, reasoning = '', match;
    while ((match = /^\s*<(think|thinking|thought|reasoning|analysis)>([\s\S]*?)(?:<\/\1>|$)\s*/i.exec(text))) {
      reasoning = [reasoning, match[2]!.trim()].filter(Boolean).join('\n');
      text = text.slice(match[0].length);
    }
    return {text, reasoning};
  }

  function repair(source: string) {
    let quoted = false, start = 0, output = '', previous = '';
    for (let i = 0; i < source.length; i++) {
      const ch = source[i]!;
      if (quoted && ch === '\\') { i++; continue; }
      if (ch === '"') quoted = !quoted;
      if (quoted && /[\r\n\t]/.test(ch)) {
        output += source.slice(start,i) + (ch === '\n' ? '\\n' : ch === '\r' ? '\\r' : '\\t');
        start = i + 1;
      } else if (!quoted && ch === ',' && /["}\]0-9el]/.test(previous)) {
        let next = i + 1;
        while (next < source.length && /[ \r\n\t]/.test(source[next]!)) next++;
        if (source[next] === '}' || source[next] === ']') {
          output += source.slice(start,i);
          start = i + 1;
        }
      }
      if (!quoted && !/[ \r\n\t]/.test(ch)) previous = ch;
    }
    return output + source.slice(start);
  }

  function decode(body: string): unknown {
    try { return JSON.parse(body); }
    catch { return JSON.parse(repair(body)); }
  }
  // Keep offsets intact when finding the document edges. Decode only the
  // original text, including any literal "[note]" in a quoted JSON string.
  function maskNotes(text: string) {
    return text.replace(/\[([^\[\]{}"]+)\]/g, (group:string, note:string) =>
      /^[\p{L}]/u.test(note.trim()) && !/^(?:true|false|null)\b/.test(note.trim()) ? ' '.repeat(group.length) : group);
  }
  function prose(text: string) {
    if (/<\/?(?:think|thinking|thought|reasoning|analysis)\b|\x60{3}|~{3}/i.test(text)) return false;
    const rest=maskNotes(text).trim();
    return !/[{}\[\]]/.test(rest) && !/^(?:true|false|null|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|".*"|[,;:\\]+)$/.test(rest);
  }
  function envelope(text: string, strict: boolean, partial: boolean): string {
    const markers = [...text.matchAll(/\x60{3}|~{3}/g)];
    if (markers.length) {
      const [first, last] = markers;
      if (!first || markers.length > 2 || (!last && !partial) || (last && first[0] !== last[0])) return invalid();
      const prefix = text.slice(0,first.index), suffix = last ? text.slice(last.index! + 3) : '';
      if (strict ? prefix.trim() || suffix.trim() : !prose(prefix) || !prose(suffix)) return invalid();
      return text.slice(first.index! + 3,last?.index).trim().replace(/^json(?=\s|[{\[])/i,'').trim();
    }
    if (strict) return invalid();
    const edges = maskNotes(text), start = edges.search(/[{\[]/);
    if (start < 0) return invalid();
    const before = text.slice(0,start);
    const end = partial ? text.length : Math.max(edges.lastIndexOf('}'),edges.lastIndexOf(']')) + 1;
    if (end <= start || !prose(before) || !prose(text.slice(end))) return invalid();
    // Still require a recognizable separator. A bare inline prefix can be
    // part of a malformed response, even when a valid object follows it.
    if (before.trim() && !/(?:[:：\n]|[。.!！][ \t]+)[^\S\n]*$|\[|<\/?\p{L}[^<>]*>/u.test(before)) return invalid();
    return text.slice(start,end);
  }
  function parse(raw: string, strict = false) {
    const text = thoughts(raw).text.trim();
    try { return decode(text); }
    catch { return decode(envelope(text,strict,false)); }
  }

  // Walk one JSON prefix. Only the document, module wrapper and designated list
  // may remain open. A list member / card field is committed only after its own
  // entire value has parsed. A malformed token is different from end of input.
  type Row = Record<string, unknown>;
  function inspect(task: string, raw: string) {
    const world = task === 'create:world', card = task === 'create:character', pair = task === 'pair-review';
    const draft = /^create:(?:status|regex|sections|memory|quick|prompt)$/.test(task);
    const module = world ? 'world' : card ? 'character' : '';
    const list = world ? 'entries' : pair ? 'suggestions' : '';
    const body = thoughts(raw).text.trim();
    const bare = body.startsWith('{');
    const openFence = !bare && [...body.matchAll(/\x60{3}|~{3}/g)].length === 1;
    const text = repair(bare ? body : envelope(body,false,true));
    const eof = Symbol(), top: Row = Object.create(null), fields: Row = Object.create(null), items: unknown[] = [];
    let pos = 0, discarded = 0, wrapped = false, closed = false, foundList = false;
    function peek(): string {
      while (pos < text.length && /[ \r\n\t]/.test(text[pos]!)) pos++;
      if (pos === text.length) throw eof;
      return text[pos]!;
    }
    function string(): string {
      if (peek() !== '"') return invalid();
      const start = pos++;
      while (pos < text.length) {
        const ch = text[pos++];
        if (ch === '\\') {
          if (pos === text.length) throw eof;
          const escaped = text[pos++]!;
          if (!/["\\\/bfnrtu]/.test(escaped)) return invalid();
          if (escaped === 'u') {
            for (let digit=0; digit<4; digit++) {
              if (pos === text.length) throw eof;
              if (!/[a-f0-9]/i.test(text[pos++]!)) return invalid();
            }
          }
        } else if (ch!.charCodeAt(0) < 32) return invalid();
        else if (ch === '"') return JSON.parse(text.slice(start,pos));
      }
      throw eof;
    }
    function value(depth: number, level = ''): unknown {
      if (depth > 128) return invalid();
      const token = peek(), start = pos;
      if (token === '"') return string();
      if (token !== '{' && token !== '[') {
        while (pos < text.length && !/[\s,\]}]/.test(text[pos]!)) pos++;
        const word = text.slice(start,pos);
        if (pos === text.length && (/^-?(?:\d+\.?|\d+(?:\.\d+)?[eE][+-]?\d*)?$/.test(word) ||
          ['true','false','null'].some(v=>v.startsWith(word)))) throw eof;
        return JSON.parse(word);
      }
      const array = token === '[', end = array ? ']' : '}';
      const seen = new Set<string>();
      pos++;
      if (peek() !== end) {
        for (;;) {
          const capture = level === 'module' || (level === 'root' && !wrapped);
          if ((card && capture) || level === 'list') discarded = 1;
          const key = array ? '' : string();
          if (!array) {
            if (seen.has(key) || peek() !== ':') return invalid();
            seen.add(key);
            pos++;
          }
          let child = '';
          if (module && level === 'root' && key === module) {
            if (peek() !== '{') return invalid();
            wrapped = true;
            discarded = 0;
            child = 'module';
          } else if (list && capture && key === list) {
            if (foundList || peek() !== '[') return invalid();
            foundList = true;
            child = 'list';
          }
          const member = value(depth+1,child);
          if (level === 'list') items.push(member);
          else if (level === 'root') top[key] = member;
          else if (level === 'module') fields[key] = member;
          if ((card && capture) || level === 'list') discarded = 0;
          if (peek() === end) break;
          if (text[pos++] !== ',') return invalid();
          peek();
        }
      }
      pos++;
      return level ? undefined : JSON.parse(text.slice(start,pos));
    }
    if (peek() !== '{') return invalid();
    try {
      value(0,'root');
      const tail = text.slice(pos).trim();
      if (tail && !(draft && /^[<\[\p{L}]/u.test(tail) && prose(tail))) return invalid();
      closed = true;
    } catch (error) {
      if (error !== eof) throw error;
    }
    const source = wrapped ? fields : top;
    // A status draft has an object named "status". A control reply has a
    // string there instead. Never make a draft from a partial module.
    const unsafe = top.error || top.unsure || (typeof top.status === 'string' && ['needs_input','needs-input','error'].includes(top.status)) ||
      (wrapped && Object.keys(top).some(k=>k!==module));
    if (unsafe) return invalid();
    const payload = world && foundList ? {world:{...source,entries:items}} :
      pair && foundList ? {...top,suggestions:items} : card ? {character:{...source}} : null;
    return {payload, discarded, closed, openFence};
  }

  // Longest exact suffix/prefix match in linear time, counted in code points.
  // The UTF-16 bound only limits how much of each fragment we have to inspect.
  function join(prefix: string, tail: string) {
    const n = Math.min(prefix.length,tail.length);
    if (!n) return prefix + tail;
    const pattern = Array.from(tail.slice(0,n)), failure = new Uint32Array(pattern.length);
    let matched = 0;
    for (let i = 1; i < pattern.length; i++) {
      while (matched && pattern[matched] !== pattern[i]) matched = failure[matched-1]!;
      if (pattern[matched] === pattern[i]) matched++;
      failure[i] = matched;
    }
    matched = 0;
    for (const ch of prefix.slice(-n)) {
      while (matched && pattern[matched] !== ch) matched = failure[matched-1]!;
      if (pattern[matched] === ch) matched++;
    }
    let joined = prefix + tail;
    const fenced=/\x60{3}|~{3}/.test(prefix) && !prefix.trimStart().startsWith('{');
    function completed(value:string) {
      // An omitted final fence is safe to unwrap only if everything after the
      // single opener parses, including when a punctuation seam is repaired.
      if (fenced && [...value.matchAll(/\x60{3}|~{3}/g)].length === 1) {
        const body=envelope(value,false,true);
        decode(body);
        return body;
      }
      parse(value);
      return value;
    }
    const echo = pattern.slice(0,matched).join('');
    if (/[^\s}\]]/.test(echo) && (matched >= 2 || /[",:]/.test(echo))) {
      const alternate = prefix + tail.slice(echo.length);
      // Short repetitions can be authored text, including two adjacent emoji
      // or the pair of quotes around an empty value. Only repair an unambiguous
      // seam. Longer repeated anchors retain the provider-echo behavior.
      if (matched >= 5) joined = alternate;
      else {
        try { return completed(joined); }
        catch {
          try { return completed(alternate); } catch { return joined; }
        }
      }
    }
    if (fenced) {
      try { return completed(joined); } catch { /* Keep the fragment for the next attempt. */ }
    }
    return joined;
  }
  Object.assign(globalThis,{TAJsonRecovery:{parse,thoughts,inspect,join}});
})();
