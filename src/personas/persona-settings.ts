/* A profile settings file can carry extension data and credentials. Expose only
   the selected identity and splice the approved scalar fields into the original. */
(() => {
  type Scalar = string | number;
  type JsonObject = Record<string, unknown>;
  const fields = ['name', 'title', 'description', 'position', 'depth', 'role', 'lorebook'] as const;
  type Field = typeof fields[number];
  type Values = Record<Field, Scalar>;
  type Changes = Partial<Values>;
  type Projection = { values: Values; active: boolean; isDefault: boolean };
  const fallback = {title:'', description:'', position:0, depth:2, role:0, lorebook:''};
  const mirrors = {description:'persona_description', position:'persona_description_position',
    depth:'persona_description_depth', role:'persona_description_role', lorebook:'persona_description_lorebook'};
  const object = (v: unknown): v is JsonObject => v !== null && typeof v === 'object' && !Array.isArray(v);
  function requireValue(v: unknown, reason = 'invalid'): asserts v {
    if (!v) throw new Error('persona-sync-'+reason);
  }
  function validKey(key: unknown): asserts key is string {
    requireValue(typeof key === 'string' && !!key.trim() && !/[\\/\x00-\x1f]/.test(key) && key !== '.' && key !== '..');
  }
  function check(field: Field, value: unknown): asserts value is Scalar {
    if (field === 'position') requireValue(typeof value === 'number' && [0,1,2,3,4,9].includes(value));
    else if (field === 'role') requireValue(typeof value === 'number' && [0,1,2].includes(value));
    else if (field === 'depth') requireValue(typeof value === 'number' && Number.isSafeInteger(value) && value >= 0);
    else requireValue(typeof value === 'string' && (field !== 'name' || !!value.trim()));
  }
  function values(name: unknown, descriptor: unknown): Values {
    requireValue(object(descriptor));
    check('name',name);
    const result: Values = {name, ...fallback};
    for (const field of fields) {
      if (field === 'name' || !Object.hasOwn(descriptor,field) || descriptor[field] == null) continue;
      const raw = descriptor[field];
      // Older backups can spell a numeric setting as text. Compare its value
      // without rewriting the original spelling when another field changes.
      const numeric = field === 'depth' || field === 'role' || field === 'position';
      const v = numeric && typeof raw === 'string' && /^\d+$/.test(raw) ? Number(raw) : raw;
      check(field,v);
      result[field] = v;
    }
    return result;
  }
  function parse(source: string): JsonObject {
    const settings: unknown = JSON.parse(source.replace(/^\uFEFF/,''));
    requireValue(object(settings) && object(settings.power_user));
    return settings;
  }
  function project(settings: JsonObject, key: string): Projection {
    validKey(key);
    const power = settings.power_user;
    requireValue(object(power) && object(power.personas) && object(power.persona_descriptions));
    requireValue(Object.hasOwn(power.personas,key),'missing-persona');
    const descriptor = Object.hasOwn(power.persona_descriptions,key) ? power.persona_descriptions[key] : {};
    return {values:values(power.personas[key],descriptor),active:settings.user_avatar === key,isDefault:power.default_persona === key};
  }
  function checkedChanges(raw: unknown): Changes {
    requireValue(object(raw) && Object.keys(raw).length > 0);
    const result: Changes = {};
    for (const [key,value] of Object.entries(raw)) {
      requireValue(fields.some(field => field === key));
      const field = key as Field;
      check(field,value);
      result[field] = value;
    }
    return result;
  }
  type Tree = Map<string, Scalar | Tree>;
  // JSON.parse has validated the complete syntax. Index members only in objects
  // we edit; every other value, including non-IEEE-754 numeric literals, stays verbatim.
  function spliceFields(source: string, edits: Tree): string {
    type Span = {from:number; to:number; text:string};
    const spans: Span[] = [];
    const space = (p:number) => { while (/^[\t\n\r ]$/.test(source.charAt(p))) p++; return p; };
    function stringEnd(start: number) {
      let i = start+1;
      while (i < source.length) {
        const c = source[i++];
        if (c === '\\') i++;
        else if (c === '"') return i;
      }
      throw new Error('persona-sync-invalid');
    }
    function valueEnd(at: number) {
      const first = source[at];
      if (first === '"') return stringEnd(at);
      if (first === '{' || first === '[') {
        let open = 1, i = at+1;
        while (i < source.length) {
          const c = source[i++];
          if (c === '"') i = stringEnd(i-1);
          else if (c === '{' || c === '[') open++;
          else if ((c === '}' || c === ']') && --open === 0) return i;
        }
        throw new Error('persona-sync-invalid');
      }
      let i = at;
      while (i < source.length && !/[,}\]\s]/.test(source.charAt(i))) i++;
      return i;
    }
    function asDocument(value: Scalar | Tree): unknown {
      return value instanceof Map ? Object.fromEntries([...value].map(([k,v])=>[k,asDocument(v)])) : value;
    }
    function writeObject(at: number, wanted: Tree) {
      requireValue(source[at] === '{');
      const found = new Set<string>();
      let i = space(at+1), lastEnd = at+1, afterColon = '';
      const memberIndent = source.slice(at+1,i);
      let hadMembers = false;
      while (source[i] !== '}') {
        requireValue(source[i] === '"');
        const afterName = stringEnd(i), key: string = JSON.parse(source.slice(i,afterName));
        i = space(afterName);
        const start = space(i+1), end = valueEnd(start), edit = wanted.get(key);
        if (!hadMembers) afterColon = source.slice(i+1,start);
        hadMembers = true;
        lastEnd = end;
        if (edit !== undefined) {
          requireValue(!found.has(key)); // Ambiguous duplicate target names cannot safely be edited.
          found.add(key);
          if (edit instanceof Map) writeObject(start,edit);
          else if (JSON.parse(source.slice(start,end)) !== edit) spans.push({from:start,to:end,text:JSON.stringify(edit)});
        }
        i = space(end);
        if (source[i] === ',') i = space(i+1);
      }
      const missing = [...wanted].filter(([key])=>!found.has(key));
      if (missing.length) {
        const additions = missing.map(([k,v])=>JSON.stringify(k)+':'+afterColon+JSON.stringify(asDocument(v)));
        spans.push({from:lastEnd,to:lastEnd,text:(hadMembers?',':'')+memberIndent+additions.join(','+memberIndent)});
      }
    }
    writeObject(space(source.charCodeAt(0) === 0xfeff ? 1 : 0),edits);
    let end = 0;
    const parts: string[] = [];
    for (const span of spans.sort((a,b)=>a.from-b.from)) {
      parts.push(source.slice(end,span.from),span.text);
      end = span.to;
    }
    return parts.join('')+source.slice(end);
  }
  function patch(source: string, key: string, raw: unknown): string {
    const selected = project(parse(source),key), changes = checkedChanges(raw);
    const power: Tree = new Map(), outer: Tree = new Map([['power_user',power]]);
    const descriptor: Tree = new Map();
    for (const field of fields) {
      const value = changes[field];
      if (value === undefined || selected.values[field] === value) continue;
      if (field === 'name') {
        power.set('personas',new Map([[key,value]]));
        if (selected.active) outer.set('username',value);
      } else {
        descriptor.set(field,value);
        if (selected.active && field !== 'title') power.set(mirrors[field],value);
      }
    }
    if (descriptor.size) power.set('persona_descriptions',new Map([[key,descriptor]]));
    return power.size ? spliceFields(source,outer) : source;
  }
  function matches(current: Projection, raw: unknown) {
    return Object.entries(checkedChanges(raw)).every(([key,value])=>current.values[key as Field] === value);
  }
  Object.assign(globalThis,{TAPersonaSettings:{fields,values,checkedChanges,matches,
    inspect:(source:string,key:string)=>project(parse(source),key),patch}});
})();
