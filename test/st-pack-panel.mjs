import assert from 'node:assert/strict';
import test from 'node:test';
import { label, messages } from '../extensions/quilvori-story/strings.js';

test('all six companion locales cover pack review, conflicts and partial imports', t => {
  const languages = ['en', 'ja', 'ko', 'ru', 'th', 'zh'];
  assert.deepEqual(Object.keys(messages).sort(), languages);
  const original = globalThis.SillyTavern;
  t.after(() => {
    if (original === undefined) delete globalThis.SillyTavern;
    else globalThis.SillyTavern = original;
  });
  const required = ['packImport','packBrowse','packClose','packApply','packDrop','packBusy','packReading','packWriting',
    'packSelected','packApplied','packTrust','packMode','packMerge','packSave','packTarget','packMergeHint','packSaveHint',
    'character','expression','world','regex','quick','preset','create','update','unchanged','size','packInvalid','stale',
    'unavailable','quick-unavailable','quick-disabled','invalid-preset','duplicate','request-failed','refresh-failed'];
  const keys = Object.keys(messages.en).sort();
  const placeholders = text => text.match(/\{[^{}]+\}/g)?.sort() ?? [];
  for (const key of required) assert.ok(keys.includes(key),key);
  for (const locale of languages) {
    globalThis.SillyTavern = { getContext: () => ({ getCurrentLocale: () => locale.toUpperCase() + '-test' }) };
    assert.deepEqual(Object.keys(messages[locale]).sort(), keys);
    for (const key of keys) {
      const translated = messages[locale][key];
      assert.ok(translated.trim(), locale + '.' + key);
      assert.equal(label(key), translated);
      assert.deepEqual(placeholders(translated), placeholders(messages.en[key]));
    }
    assert.match(label('packDrop'), /\.quilvori-st\.json/);
  }
});
