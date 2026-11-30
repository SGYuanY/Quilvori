import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import test from 'node:test';
const require=createRequire(import.meta.url);
for(const file of ['store','formats','work-backup'])require('../js/'+file+'.js');
const hints=globalThis.TAFileHints,fmt=globalThis.TAFormats;
const hash='a'.repeat(64),state={drafts:[],versions:[],records:[],limits:[]};
const library={characters:[{id:0},{id:'00'}],worldBooks:[{id:0},{id:'separate'}]};
const source={kind:'worldBooks',id:'0',name:'Harbor.json',hash,base:{private:'body'},target:'device-grant',folder:'C:/private'};
test('portable locators contain only identities, basenames and the observed file digests',()=>{
  const packet=fmt.backupOf(library,state,[source,{kind:'characters',id:0,name:'Pilot.PNG',hash:'not-a-hash'},
    {...source,id:'missing'}, {...source,name:'C:/private/book.json'}, {...source,name:'../book.json'},
    {...source,kind:'personas'}, {...source,name:'x\\book.json'}]);
  assert.deepEqual(packet.syncHints,[{kind:'worldBooks',id:0,name:'Harbor.json',hash},{kind:'characters',id:0,name:'Pilot.PNG'}]);
  assert.deepEqual(fmt.readBackup(JSON.parse(JSON.stringify(packet))).syncHints,packet.syncHints);
  assert.ok(!JSON.stringify(packet.syncHints).includes('device-grant'));
  assert.ok(!Object.hasOwn(fmt.backupOf(library,state,[]),'syncHints'));
  assert.ok(!Object.hasOwn(fmt.readBackup(fmt.backupOf(library)),'syncHints'));
});
test('duplicate conflicting origins stay undecided and backup copies follow the mapped owner',()=>{
  assert.deepEqual(hints.forRestore([source,{...source,name:'Twin.json'}],library),[]);
  assert.deepEqual(hints.forRestore([source,source],library,new Map([['worldBooks',new Map([['0','separate']])]])),
    [{kind:'worldBooks',id:'separate',name:'Harbor.json',hash}]);
  assert.deepEqual(hints.forRestore([{kind:'characters',id:'00',name:'Zero.png'}],library),[{kind:'characters',id:'00',name:'Zero.png'}]);
  const prior={worldBooks:[{id:0}]};
  assert.deepEqual(hints.forRestore([source],library,new Map(),prior),[],'a different pre-existing work cannot inherit a colliding locator');
  assert.equal(hints.forRestore([source],library,new Map([['worldBooks',new Map([['0','separate']])]]),prior)[0].id,'separate');
});
