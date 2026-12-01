import assert from 'node:assert/strict';
import test from 'node:test';
import '../js/formats.js';

const encode=globalThis.TAFormats.backupBlob;
async function check(packet){
  const blob=await encode(packet);
  assert.equal(blob.type,'application/json;charset=utf-8');
  assert.deepEqual(Buffer.from(await blob.arrayBuffer()),Buffer.from(JSON.stringify(packet,null,2)));
}

test('the chunked backup matches native pretty JSON byte for byte',async()=>{
  const extras=Object.assign(Object.create(null),{omit:undefined,empty:[],object:{},number:-0,infinite:Infinity});
  Object.defineProperty(extras,'__proto__',{value:'Authored field',enumerable:true});
  const nested={tags:['one','two'],extras,optional:undefined,calendar:new Date('2026-01-01T01:02:03Z')};
  const sparse=[];sparse[17]=nested;
  await check({atelier:'tavern-atelier',library:{'反斜线\\引号"\t':sparse,another:nested,bytes:new Uint8Array([9,8,7])},
    workState:{versions:[],drafts:[{plan:{operations:[{path:['characters'],value:{id:0,description:'Line 1\nLine 2'}}]}}]}});
});

test('large image strings, long keys and escaped text preserve Unicode at chunk boundaries',async()=>{
  const width=128*1024;
  const pair='q'.repeat(width-1)+'\ud83d\udc26';
  const lone='x'.repeat(width-1)+'\ud83d/\\\u0000"\n\udc26';
  const signed=pair+lone;
  await check({library:{assets:[{id:0,dataUrl:'data:image/png;base64,'+'A'.repeat(width*7)}],
    chats:[{id:'00',messages:[{mes:signed},{mes:lone}]}],extra:{[signed]:[pair,lone]}}});
});

test('circular metadata fails before a download can be offered',async()=>{
  const loop={};loop.self=loop;
  await assert.rejects(encode({library:{metadata:loop}}),TypeError);
});
