import fs from 'fs';
import assert from 'node:assert/strict';
import vm from 'vm';
import path from 'path';
import { fileURLToPath } from 'url';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../js');
const context = { console, JSON, Object, Array, String, Number, Error, RegExp, Map, Set };
context.globalThis = context;
context.window = context;
vm.createContext(context);
vm.runInContext(fs.readFileSync(path.join(dir, 'formats.js'), 'utf8'), context, { filename: 'formats.js' });
const F = context.TAFormats;
const failures = [];
const check = (name, ok, detail) => {
  if (!ok) failures.push(`${name}${detail ? `: ${detail}` : ''}`);
  else console.log('ok', name);
};

const st = F.worldInfoToEntries({
  entries: { 0: { comment: '听雨楼', key: ['雨', '楼'], content: '楼还在。', constant: true, position: 0 } },
});
check('sillytavern name', st[0].comment === '听雨楼', st[0].comment);
check('sillytavern keys', st[0].keys.join(',') === '雨,楼', st[0].keys.join(','));
check('sillytavern body', st[0].content === '楼还在。' && !st[0].content.includes('条目名'));

const user = F.worldInfoToEntries([
  { 条目名: '酒与茶', 触发关键词: ['酒', '茶'], 正文: '夜里不劝酒。' },
]);
check('user name', user[0].comment === '酒与茶');
check('user keys', user[0].keys.join(',') === '酒,茶');
check('user body', user[0].content === '夜里不劝酒。');

const blob = F.worldInfoToEntries({
  entries: [{
    comment: '',
    key: [],
    content: JSON.stringify({ 条目名: '江雾城', 触发关键词: ['江雾城', '西市'], 正文: '雨多过晴。' }),
  }],
});
check('blob name', blob[0].comment === '江雾城', blob[0].comment);
check('blob keys', blob[0].keys.join(',') === '江雾城,西市', blob[0].keys.join(','));
check('blob body', blob[0].content === '雨多过晴。' && !blob[0].content.includes('未命名') && !blob[0].content.includes('条目名'));

const bodyKey = F.worldInfoToEntries({ 条目名: '白衡', 触发关键词: ['白衡'], body: '剑寄在一楼。' });
check('body key', bodyKey[0].comment === '白衡' && bodyKey[0].content === '剑寄在一楼。' && bodyKey[0].keys[0] === '白衡');

const legacySwitches=F.worldInfoToEntries({entries:[{content:'Lamp',constant:'false',disable:0,depth:'0',order:'37'}]})[0];
assert.equal(legacySwitches.constant,false);
assert.equal(legacySwitches.enabled,true);
assert.equal(legacySwitches.depth,0);
assert.equal(legacySwitches.order,37);
for (const row of [{depth:'later'}, {constant:'sometimes'}, {selectiveLogic:{}}, {order:'Infinity'}]) {
  assert.throws(()=>F.worldInfoToEntries({entries:[{content:'Good'},{content:'Malformed',...row}]}),e=>e.code==='invalid-entries');
}
assert.throws(()=>F.cardToCharacter({data:{name:'Broken',alternate_greetings:'Unexpected string'}}));
assert.equal(F.characterToCard(F.cardToCharacter({data:{name:'Legacy',character_version:0}})).data.character_version,0);

// B04: sort only on valid display slots. Ties preserve file order, invalid
// hints fall back to their own positions and never rewrite vendor metadata.
const displayed={entries:[{id:8,content:'A',extensions:{display_index:2,opaque:0}},
  {id:0,content:'B',extensions:{display_index:'0'}},{id:5,content:'C',extensions:{display_index:2}},
  {id:3,content:'D',extensions:{display_index:'bad'}},{id:4,content:'E',extensions:{display_index:-9}}]};
const before=structuredClone(displayed),loaded=F.worldInfoToEntries(displayed,true);
assert.deepEqual(Array.from(loaded,row=>row.stUid),[0,8,5,3,4]);
assert.equal(loaded[1].stExtensions.opaque,0);assert.deepEqual(displayed,before);
const implicit=F.worldInfoToBook({entries:[{content:'A',extensions:{display_index:1}},{content:'B',extensions:{display_index:0}}]},'',true);
assert.deepEqual(Array.from(implicit.entries,row=>row.stUid),[1,0]);
for(const [explicit,expected] of [[7,1],[1,0]]){
  const mixed=F.worldInfoToBook({entries:[
    {id:explicit,content:'Numbered',extensions:{display_index:1}},
    {content:'Positional',extensions:{display_index:0}},
  ]},'',true);
  assert.deepEqual(Array.from(mixed.entries,row=>row.stUid),[expected,explicit]);
  assert.deepEqual(Array.from(F.bookToCharacterBook(mixed).entries,row=>row.id),[expected,explicit]);
}
console.log('ok B04 stable display order, zero UID, embedded and invalid hints');

if (failures.length) {
  console.error('FAILED\n' + failures.join('\n'));
  process.exit(1);
}
console.log('world import ok');
