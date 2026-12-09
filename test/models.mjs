import assert from 'node:assert/strict';
import fs from 'fs';
import vm from 'vm';
import path from 'path';
import { fileURLToPath } from 'url';

const context = { console, JSON, Object, Array, String, Number, Error, RegExp, fetch: () => { throw new Error('no network'); } };
context.globalThis = context;
context.window = context;
vm.createContext(context);
vm.runInContext(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '../js/model.js'), 'utf8'), context, { filename: 'model.js' });
const names = context.NIJANModel.modelsFromPayload({ data: [{ id: 'alpha' }, { id: 'beta' }] });
const alt = context.NIJANModel.modelsFromPayload({ models: [{ name: 'local' }] });
if (names.join(',') !== 'alpha,beta' || alt.join(',') !== 'local') {
  console.error('FAILED', names, alt);
  process.exit(1);
}
console.log('models payload ok');

const catalog = {models:[
  {name:'models/writer', supportedGenerationMethods:['countTokens','generateContent']},
  {name:'models/embed', supportedGenerationMethods:['embedContent']},
  {name:'models/disabled', supportedGenerationMethods:[]},
  {name:'models/writer'}, {name:'models/legacy'},
]};
assert.deepEqual(Array.from(context.NIJANModel.modelsFromPayload(catalog,'gemini')), ['writer','legacy']);
assert.deepEqual(Array.from(context.NIJANModel.modelsFromPayload({data:[{id:'models/writer'}]},'chat')), ['models/writer']);
console.log('Gemini model names and generation methods ok');
