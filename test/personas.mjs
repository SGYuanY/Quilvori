import assert from 'node:assert/strict';
import test from 'node:test';
import '../js/personas.js';

const P = globalThis.TAPersonas;
const uid = prefix => prefix + '-unused-slot';
const library = () => ({personas: [], worldBooks: [{id: 0, name: 'East Harbor'}], settings: {}});
const original = () => ({
  personas: {'pilot.png': 'Iris', 'twin.png': 'Iris'},
  persona_descriptions: {
    'pilot.png': {title: 'Pilot', description: 'I chart the tide.', position: 4, depth: 3, role: 1, lorebook: 'East Harbor',
      connections: [{type: 'character', id: 'Harbor guide.png'}], vendor: {flags: [false, null]}},
    'twin.png': {description: 'An unrelated persona.', position: 0, depth: 2, role: 0, lorebook: ''},
  },
  default_persona: 'pilot.png',
});
function importAll(lib, data, profile = 'default-user') {
  const plan = P.planImport(lib, data, profile);
  return P.applyImport(lib, plan, plan.rows.map(row => row.key), true, uid).library;
}

test('profiles and avatar keys distinguish same-name players, round-trip native descriptors, and isolate the default', () => {
  const one = importAll(library(), original());
  const lib = importAll(one, original(), 'second-profile');
  assert.equal(lib.personas.length, 4);
  assert.equal(new Set(lib.personas.map(persona => persona.id)).size, 4);
  assert.equal(lib.personas[0].worldBookId, 0);
  lib.personas[0].avatarAssetId = 'workbench-image-only';
  P.setDefault(lib, 'second-profile', lib.personas[3].id);
  assert.deepEqual(P.backup(lib, 'default-user'), original());
  assert.equal(P.backup(lib, 'second-profile').default_persona, 'twin.png');
  lib.worldBooks[0].name = 'New Harbor';
  assert.equal(P.native(lib.personas[0], lib).descriptor.lorebook, 'New Harbor');
});

test('previews show field differences, retain local images and separate checked conflicts from new identities', () => {
  const lib = importAll(library(), original());
  lib.personas[0].avatarAssetId = 0;
  const incoming = original();
  incoming.persona_descriptions['pilot.png'].description = 'Follow the night tide.';
  incoming.personas['new.png'] = 'Iris'; incoming.default_persona = 'new.png';
  const plan = P.planImport(lib, incoming, 'default-user');
  assert.deepEqual(plan.rows.map(row => row.kind), ['conflict', 'same', 'new']);
  assert.deepEqual(plan.rows[0].differences, [{field: 'description', before: 'I chart the tide.', after: 'Follow the night tide.'}]);
  assert.throws(() => P.applyImport(lib, plan, ['pilot.png'], true, uid), /formatDefault/);
  const applied = P.applyImport(lib, plan, ['pilot.png'], false, uid);
  assert.deepEqual(applied.changed.map(row => row.id), [lib.personas[0].id]);
  assert.equal(applied.library.personas.length, 2);
  assert.equal(applied.library.personas[0].avatarAssetId, 0);
  assert.equal(lib.personas[0].description, 'I chart the tide.');
  assert.equal(applied.library.personas[0].description, 'Follow the night tide.');
});

test('rejects stale chosen manuscripts, identity creation, book changes and intervening default changes without writes', () => {
  const lib = importAll(library(), original()), incoming = original();
  incoming.personas['third.png'] = 'Iris'; incoming.persona_descriptions['pilot.png'].title = 'Captain';
  const plan = P.planImport(lib, incoming, 'default-user');
  for (const change of [
    other => { other.personas[0].description += ' New local text.'; },
    other => { other.personas.push({...other.personas[1], avatarKey: 'third.png', id: 'third-local'}); },
    other => { other.worldBooks[0].name = 'Different'; },
    other => { P.setDefault(other, 'default-user', other.personas[1].id); },
  ]) {
    const live = structuredClone(lib); change(live); const before = structuredClone(live);
    assert.throws(() => P.applyImport(live, plan, ['pilot.png', 'third.png'], true, uid), /formatStale/);
    assert.deepEqual(before, live);
  }
});

test('ambiguous or missing lorebook names stay literal, an explicit zero-ID binding survives, and absence of default is distinct from clearing', () => {
  const lib = library();
  lib.worldBooks.push({id: 'another', name: 'East Harbor'});
  const first = importAll(lib, original());
  assert.equal(first.personas[0].worldBookId, null);
  assert.equal(P.native(first.personas[0], first).descriptor.lorebook, 'East Harbor');
  first.personas[0].worldBookId = 0;
  const raw = original(); delete raw.default_persona;
  const plan = P.planImport(first, raw, 'default-user');
  assert.equal(plan.rows[0].kind, 'same');
  assert.equal(plan.rows[0].after.worldBookId, 0);
  assert.equal(P.applyImport(first, plan, [], true, uid).library.settings.personaDefaults[0].id, first.personas[0].id);
  const cleared = importAll(first, {...raw, default_persona: null});
  assert.equal(P.defaultId(cleared, 'default-user'), null);
  assert.ok(P.defaultId(first, 'default-user'));
});

test('rejects unusable native records and only exposes authored fields in an AI revision', () => {
  for (const change of [
    backup => { backup.persona_descriptions['missing.png'] = {}; },
    backup => { backup.personas['pilot.png'] = ''; },
    backup => { backup.persona_descriptions['pilot.png'].depth = -1; },
    backup => { backup.persona_descriptions['pilot.png'].role = 7; },
    backup => { backup.default_persona = 'absent.png'; },
  ]) {
    const raw = original(); change(raw); assert.throws(() => P.planImport(library(), raw, 'first'));
  }
  const lib = importAll(library(), original());
  assert.deepEqual(P.writing(lib.personas[0]), {name: 'Iris', title: 'Pilot', description: 'I chart the tide.'});
  for (const changes of [{role: 0}, {description: []}, {description: ' '}, {nativeExtras: {}}]) {
    assert.throws(() => P.revise({changes}), /persona.aiInvalid/);
  }
  assert.deepEqual(P.revise({changes: {description: 'I write {{user}} literally.'}}), {changes: {description: 'I write {{user}} literally.'}});
  assert.deepEqual(P.revise({changes: {}}), {changes: {}});
});
