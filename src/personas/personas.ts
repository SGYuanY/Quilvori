// SillyTavern identifies a player by the avatar filename within a user profile.
// The public backup contains the descriptor and the default key, but no image bytes.
(() => {
  type Id = string | number;
  type ObjectValue = Record<string, unknown>;
  type Persona = {
    id: Id; profile: string; avatarKey: string; name: string; title: string; description: string;
    position: number; depth: number; role: number; lorebook: string; nativeExtras: ObjectValue;
    worldBookId: Id | null; avatarAssetId: Id | null;
  };
  type Library = {
    personas: Persona[];
    worldBooks: {id: Id; name: string}[];
    settings: {personaDefaults?: {profile: string; id: Id}[]; [key: string]: unknown};
  };
  type Uid = (prefix: string) => string;
  type Difference = {field: string; before: unknown; after: unknown};
  type ImportRow = {key: string; kind: 'new' | 'same' | 'conflict'; before: Persona | null; after: Persona; differences: Difference[]};
  type ImportPlan = {profile: string; rows: ImportRow[]; hasDefault: boolean; defaultKey: string | null; previousDefault: Id | null};
  const descriptorFields = new Set(['title', 'description', 'position', 'depth', 'role', 'lorebook']);
  const positions = [0, 1, 2, 3, 4, 9];
  const record = (value: unknown): value is ObjectValue => value !== null && typeof value === 'object' && !Array.isArray(value);
  const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
  const sameId = (left: Id | null | undefined, right: Id | null | undefined) =>
    left != null && right != null && String(left) === String(right);
  function requireValue(condition: unknown, message: string): asserts condition {
    if (!condition) throw new Error(message);
  }
  function sorted(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(sorted);
    if (!record(value)) return value;
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, sorted(value[key])]));
  }
  const equal = (left: unknown, right: unknown) => JSON.stringify(sorted(left)) === JSON.stringify(sorted(right));
  function profileName(value: unknown): string {
    requireValue(typeof value === 'string' && value.trim(), 'persona.formatProfile');
    return value.trim();
  }
  function validKey(value: unknown): value is string {
    return typeof value === 'string' && !!value.trim() && !/[\\/\u0000-\u001f]/u.test(value)
      && value !== '.' && value !== '..' && !Object.hasOwn(Object.prototype, value);
  }
  function integer(value: unknown, fallback: number, allowed?: number[]) {
    if (value == null) return fallback;
    const n = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
    requireValue(typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 && (!allowed || allowed.includes(n)), 'persona.formatDescriptor');
    return n;
  }
  function stringField(value: unknown) {
    requireValue(value == null || typeof value === 'string', 'persona.formatDescriptor');
    return value ?? '';
  }
  function base(profile: string, key: string, id: Id): Persona {
    return {id, profile, avatarKey: key, name: '', title: '', description: '', position: 0, depth: 2, role: 0,
      lorebook: '', worldBookId: null, avatarAssetId: null, nativeExtras: {}};
  }
  function create(profile: string, uid: Uid): Persona {
    const id = uid('persona');
    return base(profileName(profile), id + '.png', id);
  }
  function defaultId(lib: Library, profile: string) {
    return lib.settings.personaDefaults?.find(row => row.profile === profile)?.id ?? null;
  }
  function setDefault(lib: Library, profile: string, id: Id | null) {
    const other = (lib.settings.personaDefaults ?? []).filter(row => row.profile !== profile);
    if (id != null) {
      const row = lib.personas.find(row => row.profile === profile && sameId(row.id, id));
      requireValue(row, 'persona.formatDefault');
      other.push({profile, id: row.id});
    }
    lib.settings = {...lib.settings, personaDefaults: other};
  }
  function native(row: Persona, lib: Library) {
    const book = row.worldBookId == null ? undefined : lib.worldBooks.find(book => sameId(book.id, row.worldBookId));
    const descriptor: ObjectValue = {...(row.nativeExtras || {}), description: row.description, position: row.position,
      depth: row.depth, role: row.role, lorebook: book?.name ?? row.lorebook};
    if (row.title) descriptor.title = row.title;
    return {name: row.name, descriptor};
  }
  function profileIndex(lib: Library, profile: string) {
    const result = new Map<string, Persona>();
    for (const row of lib.personas.filter(row => row.profile === profile)) {
      requireValue(!result.has(row.avatarKey), 'persona.formatAmbiguous');
      result.set(row.avatarKey, row);
    }
    return result;
  }
  function asRow(profile: string, key: string, name: unknown, descriptor: unknown, lib: Library, existing?: Persona): Persona {
    requireValue(validKey(key) && typeof name === 'string' && !!name.trim(), 'persona.formatIdentity');
    requireValue(record(descriptor), 'persona.formatDescriptor');
    const lorebook = stringField(descriptor.lorebook);
    const books = lorebook ? lib.worldBooks.filter(book => book.name === lorebook) : [];
    const book = books.find(book => sameId(book.id, existing?.worldBookId)) ?? (books.length === 1 ? books[0] : undefined);
    const initial = existing ?? base(profile, key, 'persona:' + JSON.stringify([profile, key]));
    return {...initial, name, title: stringField(descriptor.title), description: stringField(descriptor.description),
      position: integer(descriptor.position, 0, positions), depth: integer(descriptor.depth, 2), role: integer(descriptor.role, 0, [0, 1, 2]),
      lorebook, worldBookId: book?.id ?? null,
      nativeExtras: clone(Object.fromEntries(Object.entries(descriptor).filter(([field]) => !descriptorFields.has(field))))};
  }
  function comparable(row: Persona, lib: Library): ObjectValue {
    const edition = native(row, lib);
    return {name: edition.name, ...Object.fromEntries([...descriptorFields].map(field => [field, edition.descriptor[field] ?? ''])),
      nativeExtras: row.nativeExtras ?? {}};
  }
  function planImport(lib: Library, raw: unknown, sourceProfile: string): ImportPlan {
    const profile = profileName(sourceProfile);
    requireValue(record(raw) && record(raw.personas) && record(raw.persona_descriptions), 'persona.formatBackup');
    const names = raw.personas, descriptors = raw.persona_descriptions, local = profileIndex(lib, profile);
    requireValue(Object.keys(descriptors).every(key => Object.hasOwn(names, key)), 'persona.formatIdentity');
    const rows = Object.entries(names).map(([key, name]): ImportRow => {
      const old = local.get(key);
      const after = asRow(profile, key, name, Object.hasOwn(descriptors, key) ? descriptors[key] : {}, lib, old);
      if (!old) return {key, kind: 'new', before: null, after, differences: []};
      const before = comparable(old, lib), incoming = comparable(after, lib);
      const differences = Object.keys(incoming).filter(field => !equal(before[field], incoming[field]))
        .map(field => ({field, before: before[field], after: incoming[field]}));
      return {key, kind: differences.length ? 'conflict' : 'same', before: clone(old), after, differences};
    });
    const hasDefault = Object.hasOwn(raw, 'default_persona');
    const key = raw.default_persona;
    requireValue(!hasDefault || key == null || key === '' || (validKey(key) && Object.hasOwn(names, key)), 'persona.formatDefault');
    return {profile, rows, hasDefault, defaultKey: hasDefault && typeof key === 'string' && key ? key : null,
      previousDefault: defaultId(lib, profile)};
  }
  function applyImport(lib: Library, plan: ImportPlan, chosenKeys: Iterable<string>, applyDefault: boolean, uid: Uid) {
    const chosen = new Set(chosenKeys), local = profileIndex(lib, plan.profile);
    const allKeys = new Set(plan.rows.map(row => row.key));
    requireValue([...chosen].every(key => allKeys.has(key)), 'persona.formatStale');
    const items = [...lib.personas], indices = new Map(items.map((row, index) => [String(row.id), index]));
    const changed: Persona[] = [];
    for (const proposed of plan.rows) {
      if (!chosen.has(proposed.key)) continue;
      const current = local.get(proposed.key);
      requireValue(equal(current ?? null, proposed.before), 'persona.formatStale');
      if (proposed.kind === 'same') continue;
      const next = clone(proposed.after);
      // A book may have been renamed, removed, or added between preview and approval.
      if (next.worldBookId != null) {
        requireValue(lib.worldBooks.some(book => sameId(book.id, next.worldBookId) && book.name === next.lorebook), 'persona.formatStale');
      }
      if (current) {
        changed.push(current);
        items[indices.get(String(current.id))!] = next;
      } else {
        if (indices.has(String(next.id))) next.id = uid('persona');
        requireValue(!indices.has(String(next.id)), 'persona.formatStale');
        indices.set(String(next.id), items.length); items.push(next);
      }
      local.set(proposed.key, next);
    }
    const library = {...lib, personas: items};
    if (applyDefault && plan.hasDefault) {
      requireValue(defaultId(lib, plan.profile) === plan.previousDefault, 'persona.formatStale');
      const target = plan.defaultKey === null ? null : local.get(plan.defaultKey);
      requireValue(target !== undefined, 'persona.formatDefault');
      setDefault(library, plan.profile, target?.id ?? null);
    }
    return {library, changed};
  }
  function backup(lib: Library, sourceProfile: string) {
    const profile = profileName(sourceProfile), rows = [...profileIndex(lib, profile).values()];
    requireValue(rows.every(row => validKey(row.avatarKey) && row.name.trim()), 'persona.formatIdentity');
    const output = rows.map(row => ({key: row.avatarKey, ...native(row, lib)}));
    const selected = rows.find(row => sameId(row.id, defaultId(lib, profile)));
    return {personas: Object.fromEntries(output.map(row => [row.key, row.name])),
      persona_descriptions: Object.fromEntries(output.map(row => [row.key, row.descriptor])), default_persona: selected?.avatarKey ?? null};
  }
  const editFields = ['name', 'title', 'description'] as const;
  type Editable = typeof editFields[number];
  function writing(row: Persona): Record<Editable, string> {
    return {name: row.name, title: row.title, description: row.description};
  }
  function revise(result: unknown) {
    requireValue(record(result) && record(result.changes), 'persona.aiInvalid');
    const changes = result.changes;
    requireValue(Object.entries(changes).every(([key, value]) => editFields.some(field => field === key)
      && typeof value === 'string' && !!value.trim()), 'persona.aiInvalid');
    return {changes: Object.fromEntries(Object.entries(changes)) as Partial<Record<Editable, string>>};
  }
  Object.assign(globalThis, {TAPersonas: {create, defaultId, setDefault, native, asRow, planImport, applyImport, backup, writing, revise}});
})();
