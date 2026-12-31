import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const plain=value=>JSON.parse(JSON.stringify(value));
const read=name=>readFileSync(new URL('../js/'+name+'.js',import.meta.url),'utf8');
const workState={drafts:[],versions:[],limits:[],records:[]};
const names=['林微','小微'];
const pairs=[{from:'林微',to:'苏岚'},{from:'小微',to:'小岚'}];
const line='  林微和小微是同一人。\r\n  第二行。  \r\n';
const source={id:0,name:'林微',system_prompt:line,post_history_instructions:'小微留意脚步声。'};
const entry={id:0,comment:'林微的规矩',content:line,keys:['林微','夜'],secondaryKeys:['小微'],
  constant:false,enabled:false,selective:false,position:'at_depth',depth:0,order:0,category:'story'};
const app=vm.createContext({structuredClone,crypto:webcrypto,URL,TextEncoder,TextDecoder,Response,ReadableStream,Blob,performance,
  AbortController,DOMException,Uint8Array,Uint32Array,DataView,atob,btoa,setTimeout,clearTimeout,Date});
for(const name of ['prompt-presets','story-rules','story-turn','formats','writing-references','store','entry-impact',
  'pair-review','library-actions','work-backup','backup-review','history','ai-tasks']){
  vm.runInContext(read(name),app,{filename:name+'.js'});
}
const {TAAuthoringPresets:api,TAStore:store,TAFormats:formats,TABackupReview:review}=app;
const cardPreset=()=>({...api.fromCard(source,'system_prompt'),id:0,sourceNames:[...names],notes:'private-editor-note'});
const bookPreset=()=>({...api.fromEntry(entry,names),id:'0'});

test('legacy libraries and both backup versions default to an empty preset library without changing old records',async()=>{
  const current=store.verify({characters:[source],worldBooks:[{id:'0',entries:[entry]}]});
  const legacy=structuredClone(current);delete legacy.authoringPresets;
  const before=JSON.stringify(legacy);
  for(const input of [legacy,formats.readBackup({...formats.backupOf(legacy),backupVersion:1}).library,
    formats.readBackup(formats.backupOf(legacy,workState)).library]){
    const restored=store.verify(input);
    assert.deepEqual(plain(restored.authoringPresets),[]);
    assert.equal(JSON.stringify(restored.characters),JSON.stringify(legacy.characters));
    assert.equal(JSON.stringify(restored.worldBooks),JSON.stringify(legacy.worldBooks));
  }
  assert.equal(JSON.stringify(legacy),before);
  current.authoringPresets=[cardPreset(),{...bookPreset(),id:1}];
  const json=JSON.parse(await (await formats.backupBlob(formats.backupOf(current,workState))).text());
  assert.equal(json.backupVersion,2);
  const backup=formats.readBackup(json);
  for(const library of [store.verify(backup.library),store.merge(store.emptyLibrary(),backup.library)]){
    assert.deepEqual(plain(library.authoringPresets),plain(current.authoringPresets));
    assert.equal(api.byId(library,'0').content,line);
    assert.equal(api.byId(library,'1').entryMeta.order,0);
    assert.equal(api.byId(library,0).id,0);
  }
  assert.throws(()=>store.verify({authoringPresets:[cardPreset(),bookPreset()]}));
  assert.throws(()=>store.verify({authoringPresets:[api.builtins()[0]]}));
  assert.throws(()=>store.verify({authoringPresets:[{...cardPreset(),targetField:'arbitrary'}]}));
});

test('backup conflict choices keep a preset indivisible across a number/string zero collision',()=>{
  for(const [local,incoming] of [[cardPreset(),bookPreset()],[bookPreset(),cardPreset()]]){
    const current=store.emptyLibrary(),other={authoringPresets:[incoming]};
    current.authoringPresets=[local];
    const preview=review.plan(current,other);
    assert.equal(preview.conflicts.length,1);
    const [conflict]=preview.conflicts;
    assert.equal(conflict.path.length,2);assert.equal(conflict.owner.collection,'authoringPresets');
    const choose=choice=>review.apply(preview,new Map([[conflict.key,choice]]),structuredClone(current)).authoringPresets;
    assert.deepEqual(plain(choose('keep')),[plain(local)]);
    const accepted={...plain(incoming),id:local.id};
    assert.deepEqual(plain(choose('backup')),[accepted]);
    assert.deepEqual(plain(store.merge(current,other).authoringPresets),[accepted]);
    const copies=choose('copy');
    assert.equal(copies.length,2);assert.deepEqual(plain(copies[0]),plain(local));
    assert.equal(store.sameId(copies[1].id,local.id),false);
    assert.deepEqual(plain(copies[1]),{...plain(incoming),id:copies[1].id});
    assert.ok(copies.every(api.valid));
    const edited=structuredClone(current);edited.authoringPresets[0].content='Unrelated manual edit';
    assert.throws(()=>review.apply(preview,new Map([[conflict.key,'backup']]),edited));
  }
});

test('three frozen literary templates can be copied or adapted directly and contain only blank prompts',async()=>{
  const templates=api.builtins();
  assert.ok(Object.isFrozen(templates));assert.equal(templates.length,3);
  assert.deepEqual(plain(templates.map(row=>row.category)),['narrative_law','persona_pattern','style_guide']);
  assert.equal(templates[0].entryMeta.constant,true);assert.equal(templates[2].targetField,'system_prompt');
  assert.throws(()=>templates[0].entryMeta.keys.push('change'));
  for(const row of templates){
    assert.ok(api.valid(row));assert.ok(Object.isFrozen(row));assert.ok(api.isBuiltin(row.id));
    assert.equal(row.content.split('\n').length,3);
    assert.ok(row.content.split('\n').every(fragment=>fragment.endsWith('____')));
    assert.doesNotMatch(row.name+row.content,/越狱|露骨|色情|绕过|jailbreak|nsfw|18\+/i);
    assert.equal((await api.adapt(row)).adaptedContent,row.content);
    assert.equal(api.byId({authoringPresets:[]},row.id).name,row.name);
    const [imported]=api.readPackage(api.exportPackage(row));
    assert.ok(!api.isBuiltin(imported.id));assert.equal(imported.content,row.content);
  }
});

test('preset packs check every field, reject inherited and nested pollution, and reassign colliding IDs',()=>{
  const row=bookPreset(),pack=api.exportPackage(row);
  const card=cardPreset(),batch=api.exportPackage([row,card]);
  const parsed=api.readPackage(JSON.stringify(batch));
  assert.equal(parsed[0].id,'0');assert.equal(store.sameId(parsed[1].id,0),false);
  assert.deepEqual(plain(parsed[0]),plain(row));
  assert.deepEqual(plain(parsed[1]),{...plain(card),id:parsed[1].id});
  const all=api.readPackage(JSON.stringify(batch),[cardPreset()]);
  assert.ok(all.every(item=>!store.sameId(item.id,0)));assert.ok(!store.sameId(all[0].id,all[1].id));
  all[0].entryMeta.keys.push('mutated');
  assert.deepEqual(plain(pack.presets[0].entryMeta.keys),entry.keys);
  for(const change of [{id:null},{id:'__proto__'},{name:'   '},{category:'unknown'},{targetKind:'books'},
    {targetField:'system_prompt'},{sourceNames:['old',null]},{sourceNames:['old','old']},{content:{}},{notes:[]},
    {createdAt:'not-a-date'},{updatedAt:''},{entryMeta:null},{extra:true},
    ...[{enabled:0},{selective:'false'},{constant:1},{depth:-1},{depth:1.5},{order:'4'},{position:'outside'},
      {keys:[{}]},{secondaryKeys:false},{category:null}].map(bad=>({entryMeta:{...row.entryMeta,...bad}}))]){
    assert.throws(()=>api.readPackage({...pack,presets:[cardPreset(),{...row,...change}]}));
  }
  for(const malformed of [null,{},'bad-json',[],{...pack,version:2},{...pack,format:'unrelated'},
      {...pack,presets:[]},{...pack,presets:{}},{...pack,presets:[Object.create(row)]}]){
    assert.throws(()=>api.readPackage(malformed));
  }
  for(const key of ['__proto__','prototype','constructor']){
    for(const path of [[],['presets',0],['presets',0,'entryMeta']]){
      const contaminated=plain(pack),target=path.reduce((value,step)=>value[step],contaminated);
      Object.defineProperty(target,key,{value:{polluted:true},enumerable:true});
      assert.throws(()=>api.readPackage(JSON.stringify(contaminated)));
    }
  }
  assert.equal({}.polluted,undefined);assert.equal(vm.runInContext('({}).polluted',app),undefined);
});

test('extracting card text and world settings preserves exact text, zero values and independent keyword arrays',()=>{
  for(const key of ['system_prompt','post_history_instructions']){
    const preset=api.fromCard(source,key);
    assert.equal(preset.targetField,key);assert.equal(preset.targetKind,'character_field');
    assert.equal(preset.content,source[key]);assert.deepEqual(plain(preset.sourceNames),['林微']);assert.ok(api.valid(preset));
  }
  assert.throws(()=>api.fromCard(source,'avatarAssetId'));
  const preset=api.fromEntry(entry,names),{id,comment,content,...meta}=entry;
  assert.deepEqual(plain(preset.entryMeta),meta);assert.equal(preset.content,content);
  assert.equal(preset.name,comment);assert.ok(api.valid(preset));
  preset.entryMeta.keys.push('later');assert.deepEqual(entry.keys,['林微','夜']);
  const old=api.fromEntry({...entry,secondaryKeys:undefined,secondary_keys:['legacy']},names);
  assert.deepEqual(plain(old.entryMeta.secondaryKeys),['legacy']);
});

test('local adaptation is single-pass, preserves dollar signs and line endings, and scans aliases across every written field',async()=>{
  app.NIJANModel={runTask:()=>assert.fail('Local adaptation must not contact a model')};
  const row={...bookPreset(),content:'林微微，林微，A B\r\n',sourceNames:['林微','林微微','A','B','小微']};
  const result=await api.adapt(row,{mode:'local',replacements:[
    {from:'林微',to:'苏岚'},{from:'林微微',to:'$&'},{from:'A',to:'B'},{from:'B',to:'C'},{from:'小微',to:''}]});
  assert.equal(result.adaptedContent,'$&，苏岚，B C\r\n');
  assert.deepEqual(plain(result.adaptedKeys),['苏岚','夜']);
  assert.deepEqual(plain(result.adaptedSecondaryKeys),['小微']);
  assert.equal(result.adaptedName,'苏岚的规矩');
  assert.deepEqual(plain(result.residues),[
    {from:'B',start:6,end:7,field:'content'},{from:'小微',start:0,end:2,field:'secondaryKeys.0'}]);
  const corrected=api.repair(row,result,[{from:'B',to:'D'},{from:'小微',to:'小岚'}]);
  assert.deepEqual(plain(corrected.residues),[]);assert.equal(corrected.adaptedContent,'$&，苏岚，D C\r\n');
  assert.deepEqual(plain(corrected.adaptedSecondaryKeys),['小岚']);
  const partial=await api.adapt(bookPreset(),{mode:'local'});
  assert.deepEqual(plain(partial.residues.map(hit=>hit.field)),['content','content','comment','keys.0','secondaryKeys.0']);
});

test('same-hero and expanded names survive preview, repeated repair and guarded application across every field',async()=>{
  for(const target of ['林微','林微月','月下林微','林微·林微']){
    const {lib}=fixture(),row=api.fromEntry({...entry,content:'林微在雾港。',secondaryKeys:['林微']},['林微']);
    const replacements=[{from:'林微',to:target}],kind='world_entry';
    const copy=await api.adapt(row,{replacements});
    assert.deepEqual(plain(copy.residues),[]);
    assert.equal(copy.adaptedContent,target+'在雾港。');
    assert.equal(copy.adaptedName,target+'的规矩');
    const mixed={...copy,adaptedContent:'🌙'+target+'，林微',adaptedKeys:[target,'林微'],adaptedSecondaryKeys:['林微']};
    const hits=plain(api.scan(row,mixed,kind,replacements));
    if(target==='林微')assert.deepEqual(hits,[]);
    else{
      assert.deepEqual(hits.map(h=>h.field),['content','keys.1','secondaryKeys.0']);
      assert.equal(hits[0].start,3+target.length);
      await assert.rejects(api.apply(row,mixed,{targetKind:kind,bookId:0,expected:lib().worldBooks[0],replacements}),{code:'preset.residue'});
    }
    const corrected=api.repair(row,mixed,replacements,kind);
    assert.equal(corrected.adaptedContent,'🌙'+target+'，'+target);
    assert.deepEqual(plain(corrected.residues),[]);
    assert.deepEqual(plain(api.repair(row,corrected,replacements,kind)),plain(corrected));
    await api.apply(row,corrected,{targetKind:kind,bookId:0,expected:lib().worldBooks[0],replacements});
    assert.deepEqual(plain(lib().worldBooks[0].entries.at(-1).keys),[target,target]);
    const card=api.fromCard(source,'system_prompt'),result=await api.adapt(card,{replacements});
    assert.deepEqual(plain(api.scan(card,result)),[]);
    await api.apply(card,result,{targetKind:'character_field',cardId:'0',expected:lib().characters[0]});
    assert.equal(lib().characters[0].system_prompt,line.replace('林微',target));
  }
  const row=api.fromCard(source,'system_prompt');
  const repeated='林微月'.repeat(200);
  const hit=api.scan(row,{adaptedContent:repeated+'林微'},'character_field',[{from:'林微',to:'林微月'}]);
  assert.deepEqual(plain(hit),[{from:'林微',start:600,end:602,field:'content'}]);
});

test('semantic adaptation reads only the explicitly requested target memory and never falls back to a source card',async()=>{
  const row=cardPreset(),reads=[],requests=[],target={id:'0',name:'苏岚'};
  const memory={toneAndGenre:'雾港',lockedFacts:['港口关闭'],rejectedDirections:[],acceptedSummary:[]};
  app.TACreationSessions={async exportMemoryDigestFor(kind,id){
    reads.push([kind,id]);return store.sameId(id,0)?memory:null;
  }};
  app.NIJANModel={async runTask(_task,input){
    requests.push(input);
    return {summary:'改配完成',adaptedContent:'苏岚沿岸前行。',adaptedKeys:[],notes:''};
  }};
  await api.adapt(row,{mode:'local',card:target,followMemory:true});
  await api.adapt(row,{mode:'ai',card:target});
  assert.deepEqual(reads,[]);assert.equal(Object.hasOwn(requests[0],'sessionMemoryDigest'),false);
  await api.adapt(row,{mode:'ai',card:target,followMemory:true});
  await api.adapt(row,{mode:'ai',card:{id:7,name:'苏岚'},followMemory:true});
  assert.deepEqual(reads,[['character','0'],['character',7]]);
  assert.deepEqual(plain(requests[1].sessionMemoryDigest),memory);
  assert.equal(Object.hasOwn(requests[2],'sessionMemoryDigest'),false);
});

test('semantic adaptation sends only selected text through the requested Claude profile and caches its stable segment',async()=>{
  const auth={protocol:'chat',model:'global-chat',key:'sample-fixture',baseUrl:'https://example.invalid/v1'};
  const config=JSON.stringify({active:'global',profiles:[{id:'global',name:'Default',config:auth},
    {id:'other',name:'Writer',config:{...auth,protocol:'anthropic',model:'writer-claude'}}]});
  const sends=[],writes=[];
  const response={summary:'保留条款。',adaptedContent:'🌙小微喜欢夜色。',adaptedKeys:['苏岚'],notes:'复核昵称。'};
  const env=vm.createContext({structuredClone,crypto:webcrypto,TextEncoder,TextDecoder,URL,Response,ReadableStream,Blob,Date,
    AbortController,DOMException,Uint8Array,atob,btoa,setTimeout,clearTimeout,
    localStorage:{getItem:key=>key==='nijan-model'?config:null,setItem:key=>writes.push(key)},
    fetch:async(_url,options)=>{
      sends.push(JSON.parse(options.body));
      return Response.json({content:[{type:'text',text:JSON.stringify(response)}],stop_reason:'end_turn'});
    }});
  for(const name of ['prompt-presets','formats','writing-references','store','entry-impact','context-tools','library-actions',
    'pair-review','text-analysis','authoring-preview','context-assembler','work-outcomes','ai-tasks','creation-output','creation-records',
    'model-providers','model'])vm.runInContext(read(name),env,{filename:name+'.js'});
  await env.NIJANModel.ready;
  const preset=cardPreset(),controller=new AbortController();
  const result=await env.TAAuthoringPresets.adapt(preset,{mode:'ai',profileId:'other',signal:controller.signal,
    card:{id:'0',name:'苏岚',description:'舟'.repeat(1200),avatarAssetId:'image-private',stMetadata:{extra:'not-for-model'}},
    book:{id:0,name:'港口',entries:[{id:0,comment:'渡船',content:'黄昏开船。',stSettings:{extra:'private-settings'}}]},
    references:[{name:'衣装',parts:[{label:'颜色',text:'青色'}],body:'private-remainder'}],replacements:pairs,instruction:'沿用段落顺序。'});
  assert.equal(sends.length,1);assert.equal(sends[0].model,'writer-claude');
  assert.deepEqual(sends[0].system[0].cache_control,{type:'ephemeral'});
  const [stable,dynamic]=sends[0].messages[0].content;
  assert.deepEqual(stable.cache_control,{type:'ephemeral'});assert.equal(dynamic.cache_control,undefined);
  const prefix=JSON.parse(stable.text),tail=JSON.parse(dynamic.text);
  assert.equal(prefix.card.name,'苏岚');assert.equal(prefix.book.entries[0].content,'黄昏开船。');
  assert.equal(prefix.preset.content,line);assert.equal(prefix.references[0].parts[0].text,'青色');
  assert.equal(tail.instruction,'沿用段落顺序。');assert.deepEqual(tail.replacements,pairs);
  assert.doesNotMatch(JSON.stringify(sends),/image-private|not-for-model|private-settings|private-remainder|private-editor-note/);
  assert.equal(env.NIJANModel.history().at(-1).task,'preset:adapt');
  assert.equal(env.NIJANModel.load().model,'global-chat');assert.deepEqual(writes,[]);
  assert.equal(result.adaptedContent,response.adaptedContent);
  assert.deepEqual(plain(result.residues),[{from:'小微',start:2,end:4,field:'content'}]);
  assert.equal(api.repair(preset,result,pairs).adaptedContent,'🌙小岚喜欢夜色。');
  for(const bad of [{adaptedContent:' '},{summary:null},{notes:undefined},{adaptedKeys:[1]},{unexpected:true}])
    assert.throws(()=>env.NIJANAI.validate('preset:adapt',{...response,...bad}));
  const fenced=value=>async()=>Response.json({content:[{type:'text',text:'已按要求整理。\n'+
    '\x60\x60\x60json\n'+JSON.stringify(value)+'\n\x60\x60\x60'}],stop_reason:'end_turn'});
  const adapt=()=>env.TAAuthoringPresets.adapt(preset,{mode:'ai',profileId:'other',card:{id:0,name:'苏岚'},replacements:pairs});
  env.fetch=fenced(response);
  assert.equal((await adapt()).adaptedContent,response.adaptedContent);
  env.fetch=fenced({...response,adaptedKeys:[1]});await assert.rejects(adapt());
  await assert.rejects(api.adapt(preset,{mode:'ai'}),{code:'preset.card'});
  controller.abort();
  await assert.rejects(api.adapt(preset,{mode:'ai',signal:controller.signal}),{name:'AbortError'});
});

function fixture(){
  const transactions=[],library={...store.emptyLibrary(),authoringPresets:[]};
  library.characters=[{id:0,name:'苏岚',system_prompt:'原有段落',lockedFields:[]}];
  library.worldBooks=[{id:'0',name:'渡口',entries:[{id:0,comment:'旧条目',keys:[],content:'旧文',locked:true}]}];
  let identity='test-owner';
  app.TALibraryDB={database:()=>({}),identity:()=>identity};
  app.TAUI={state:{lib:library},t:key=>key,commitLibrary(next,snapshots,clear,draft,options){
    transactions.push({snapshots,options});app.TAUI.state.lib=next;
  }};
  return {transactions,lib:()=>app.TAUI.state.lib,replace:()=>{identity='replaced';}};
}

test('preset creation, edits, deletion and a whole pack import are atomic with guarded undo',async()=>{
  const {lib,transactions,replace}=fixture(),item=cardPreset();
  const first=await api.save(item);
  assert.equal(transactions.length,1);assert.deepEqual(plain(lib().authoringPresets),[plain(item)]);
  await assert.rejects(api.save(item),{code:'preset.stale'});
  await assert.rejects(api.save(api.builtins()[0]),{code:'preset.invalid'});
  await api.undo(first);assert.equal(lib().authoringPresets.length,0);
  await api.save(item);
  const edit=await api.save({...item,id:'0',content:'new'},{...item,id:'0'});
  assert.equal(lib().authoringPresets[0].id,0);assert.equal(lib().authoringPresets[0].content,'new');
  await assert.rejects(api.remove(item),{code:'preset.stale'});
  await api.undo(edit);assert.equal(lib().authoringPresets[0].content,line);
  const removed=await api.remove({...item,id:'0'});assert.equal(lib().authoringPresets.length,0);
  await api.undo(removed);assert.equal(lib().authoringPresets[0].id,0);
  const count=transactions.length,pack=api.exportPackage([item,bookPreset()]);
  const receipt=await api.importPackage(JSON.stringify(pack));assert.equal(transactions.length,count+1);
  assert.equal(lib().authoringPresets.length,3);
  await api.undo(receipt);assert.deepEqual(plain(lib().authoringPresets),[plain(item)]);
  pack.presets[1].entryMeta.depth=-1;
  await assert.rejects(api.importPackage(pack));
  assert.equal(transactions.length,count+2);assert.equal(lib().authoringPresets.length,1);
  lib().authoringPresets[0].name='Edited later';
  await assert.rejects(api.undo(first),{code:'preset.stale'});
  replace();await assert.rejects(api.undo(first),{code:'preset.stale'});
});

test('locked, stale or uncorrected card previews cannot commit, and an approved append or replacement is reversible',async()=>{
  const {lib,transactions}=fixture(),row=cardPreset(),card=()=>lib().characters[0];
  const result=await api.adapt(row,{replacements:pairs});
  const to={targetKind:'character_field',cardId:'0',expected:structuredClone(card())};
  card().lockedFields=['system_prompt'];
  await assert.rejects(api.apply(row,result,to),{code:'preset.locked'});
  card().lockedFields=[];
  const residue={...result,adaptedContent:'林微',residues:[]};
  await assert.rejects(api.apply(row,residue,to),{code:'preset.residue'});
  await assert.rejects(api.apply(row,result,{...to,targetField:'name'}),{code:'preset.invalid'});
  card().system_prompt='Later edit';
  await assert.rejects(api.apply(row,result,to),{code:'preset.stale'});
  assert.equal(transactions.length,0);
  card().system_prompt='原有段落';
  for(const append of [true,false]){
    const receipt=await api.apply(row,result,{...to,append});
    const work=transactions.at(-1);
    assert.equal(work.snapshots.length,1);assert.equal(work.snapshots[0].value.system_prompt,'原有段落');
    assert.equal(work.snapshots[0].operationChanges[0].path,'system_prompt');
    assert.deepEqual(plain(work.options.scopes),[['characters',0]]);
    assert.equal(card().system_prompt,(append?'原有段落\n\n':'')+'  苏岚和小岚是同一人。\r\n  第二行。  \r\n');
    await api.undo(receipt);assert.deepEqual(plain(card()),plain(to.expected));
  }
  const receipt=await api.apply(row,result,to);
  card().description='later';await assert.rejects(api.undo(receipt),{code:'preset.stale'});
  assert.equal(card().description,'later');
});

test('an appended locked entry retains metadata and can be undone unless a new reference depends on it',async()=>{
  const {lib,transactions}=fixture(),row=bookPreset(),book=()=>lib().worldBooks[0];
  const expected=structuredClone(book()),to={targetKind:'world_entry',bookId:0,expected,locked:true};
  const result=await api.adapt(row,{replacements:pairs});
  await assert.rejects(api.apply(row,{...result,adaptedSecondaryKeys:['小微']},to),{code:'preset.residue'});
  const receipt=await api.apply(row,result,to);
  assert.equal(transactions.length,1);
  assert.deepEqual(plain(transactions[0].options.scopes),[['worldBooks','0']]);
  assert.deepEqual(plain(transactions[0].snapshots[0].value),expected);
  assert.deepEqual(plain(book().entries[0]),expected.entries[0]);
  const added=book().entries[1];
  assert.deepEqual(plain(added),{...plain(row.entryMeta),id:receipt.entryId,locked:true,comment:'苏岚的规矩',
    content:result.adaptedContent,keys:['苏岚','夜'],secondaryKeys:['小岚']});
  assert.equal(store.byId(book().entries,receipt.entryId),added);
  lib().characters[0].statusBar={version:1,bookId:0,worldEntryId:added.id};
  await assert.rejects(api.undo(receipt),{code:'preset.referenced'});
  delete lib().characters[0].statusBar;
  lib().dialogueTests=[{id:0,bookId:0,expectations:[{id:added.id}]}];
  await assert.rejects(api.undo(receipt),{code:'preset.referenced'});
  lib().dialogueTests=[];
  assert.equal(transactions.length,1);
  await api.undo(receipt);
  assert.equal(transactions.length,2);assert.deepEqual(plain(book()),expected);
});
