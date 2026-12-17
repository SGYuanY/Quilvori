import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import './regex-workshop.mjs';
import './creation-bundle.mjs';
import './creation-resilience.mjs';
import './review-citations.mjs';
import {webcrypto} from 'node:crypto';

function environment(){
  const env=vm.createContext({console,crypto:webcrypto,structuredClone,TextEncoder,TextDecoder,Uint8Array,Uint32Array,btoa,atob,Event,dispatchEvent(){}});
  for(const file of ['formats','store','pair-review','ai-tasks','studio','creation-assist','studio-drafts','work-backup']){
    vm.runInContext(fs.readFileSync(new URL('../js/'+file+'.js',import.meta.url),'utf8'),env,{filename:file});
  }
  const lib=env.TAStore.emptyLibrary();
  env.TAUI={t:key=>key,state:{lib}};
  return {env,lib,assist:env.TACreationAssist};
}
const plain=value=>JSON.parse(JSON.stringify(value));

test('the standalone workshop selects exactly one sticker at groups 99, 100, 101 and 150',()=>{
  const {env}=environment();
  for(const file of ['prompt-presets','png','st-bundle','st-sync-merge','work-editor-tools'])
    vm.runInContext(fs.readFileSync(new URL('../js/'+file+'.js',import.meta.url),'utf8'),env,{filename:file});
  const dataUrl='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  const {regexTrial,workshopReplacement}=env.TAFormats;
  for(const count of [99,100,101,150]) {
    const images=Array.from({length:count},(_,i)=>({name:'face'+(i+1)+'.png',dataUrl}));
    const rule=env.TAWorkEditorTools.stickerRule('Aster',images);
    const expected='<img class="quilvori-sticker" src="/characters/Aster/face'+count+'.png" alt="face'+count+'">';
    for(const replacement of [rule.replaceString,workshopReplacement(rule.replaceString,rule.trimStrings)]) {
      const trial=regexTrial(rule.findRegex,rule.tags.at(-1),replacement,true);
      assert.equal(trial.ok,true,trial.error);assert.equal(trial.replaced,expected);
      assert.equal(trial.matches[0].groups[count-1].value,'[');
    }
  }
  const pattern='(a)'.repeat(100), input='a'.repeat(100), template='$100|$&|$$|$1|{{if::$1::text}}';
  assert.equal(regexTrial(pattern,input,workshopReplacement(template)).replaced,input.replace(RegExp(pattern),template));
});

test('literal templates preserve regex punctuation, dollars, path separators and unchanged lines',()=>{
  const {env,assist}=environment();
  const find=String.raw`[x] / C:\ a+(v){2}.?^$|*`;
  const prefix=assist.templateRegex('prefix',find),literal=assist.templateRegex('replace',find,'$& / $$');
  const lines=[find+'North','Still '+find,find+'South'].join('\n');
  assert.equal(env.TAFormats.regexTrial(prefix.findRegex,lines,prefix.replaceString).replaced,['North','Still '+find,'South'].join('\n'));
  assert.equal(env.TAFormats.regexTrial(literal.findRegex,lines,literal.replaceString).replaced,lines.split(find).join('$& / $$'));
  assert.throws(()=>assist.templateRegex('replace','','test'));
  env.TAUI.state.regexExamples={original:'Delete me',expected:'',unchanged:'untouched'};
  assert.equal(assist.defaultBrief('quick'),'');
  assert.deepEqual(plain(assist.context('regex',null,assist.defaultBrief('regex'))),{
    brief:'根据示例生成正则',regexExamples:{original:'Delete me',expected:'',unchanged:'untouched'},
  });
  env.TAUI.state.regexExamples.includeInAI=false;
  assert.equal(assist.defaultBrief('regex'),'');
  assert.deepEqual(plain(assist.context('regex',null,'Remove brackets')),{brief:'Remove brackets'});
});

test('native regex objects, arrays and all supported envelopes import the same script',()=>{
  const {env}=environment(),formats=env.TAFormats;
  const script={scriptName:'Line prefix',findRegex:'/^Note: /gm',replaceString:'',trimStrings:['x'],placement:[2],disabled:true,runOnEdit:true};
  const [native]=formats.regexToExport([script]);
  for(const packet of [native,[native],{scripts:[native]},{regex_scripts:[native]},{data:[native]}]){
    const [row]=formats.regexFromImport(packet);
    assert.deepEqual(plain(formats.regexToExport([row])[0]),plain(native));
  }
  for(const packet of [null,{},'text',{data:{}},[null]])assert.throws(()=>formats.regexFromImport(packet));
  assert.deepEqual(plain(formats.regexFromImport([])),[]);
});

test('bare ST expressions preserve literal whitespace and replace only the first match without g',()=>{
  const {env}=environment(),formats=env.TAFormats;
  const cases=[
    ['^Notes: ','Notes: the quay','','the quay',['Notes: ']],
    [' bell ','bell, bell rang.','X','bell,Xrang.',[' bell ']],
    [' ','a b c','·','a·b c',[' ']],
    ['bell','bell bell','ring','ring bell',['bell']],
    ['/bell/g','bell bell','ring','ring ring',['bell','bell']],
    ['  /^Notes: /gm  ','Notes: A\nNotes: B','','A\nB',['Notes: ','Notes: ']],
  ];
  for(const [expression,original,replacement,expected,matches] of cases){
    const compiled=formats.regexFromString(expression);
    assert.ok(compiled,expression);assert.equal(original.replace(compiled,replacement),expected,expression);
    const preview=formats.regexTrial(expression,original,replacement);
    assert.ok(preview.ok,expression);assert.equal(preview.replaced,expected,expression);
    assert.deepEqual(plain(preview.matches.map(match=>match.text)),matches,expression);
  }
});

test('explicit empty regex placement and empty reply sets survive; unrelated imports are rejected',()=>{
  const {env}=environment(),f=env.TAFormats;
  const script={scriptName:'Fixture',findRegex:'gate',replaceString:'door',disabled:false};
  for(const placement of [[],[3]]){
    const imported=f.regexFromImport({...script,placement});
    assert.deepEqual(plain(f.regexToExport(imported)[0].placement),placement);
  }
  assert.deepEqual(plain(f.regexToExport([script])[0].placement),[2]);
  for(const packet of [[{role:'user',content:'Chat'}],{scripts:[script,{name:'Unrelated'}]}])assert.throws(()=>f.regexFromImport(packet));
  for(const packet of [null,{name:'World',entries:{}},{name:'Bad',qrList:[{}]}])assert.throws(()=>f.qrFromImport(packet));
  assert.deepEqual(plain(f.qrFromImport({name:'New',qrList:[]}).replies),[]);
  assert.equal(f.qrFromImport({name:'Legacy',replies:[{mes:'Older reply'}]}).replies[0].message,'Older reply');
});

test('page assistants send only the source material explicitly selected for that page',()=>{
  const {env,lib,assist}=environment();
  lib.characters=[{id:0,name:'First',description:'Previously viewed card'},{id:1,name:'Other',description:'Other body'}];
  lib.worldBooks=[{id:'b',name:'Book',entries:[{id:0,keys:['gate'],content:'Previously viewed entry'}]}];
  env.TAUI.state.sel={character:0,book:'b'};
  assert.deepEqual(plain(assist.context('backup',null,'Note')),{brief:'Note',library:{characters:2,books:1}});
  assert.deepEqual(plain(assist.context('graph',null,'Graph')),{brief:'Graph',availableCharacters:[]});
  assert.deepEqual(plain(assist.context('memory',null,'Notes')),{brief:'Notes',reference:{card:null,book:null}});
  env.TAUI.state.graphCastIds=[0];
  assert.deepEqual(plain(assist.context('graph',null,'Graph').availableCharacters),[{id:0,name:'First'}]);
  env.TAUI.state.memoryReference={characterId:0,bookId:'b',scope:'selected',entryIds:[0]};
  const memory=assist.context('memory',null,'Notes');
  assert.equal(memory.reference.card.description,'Previously viewed card');
  assert.deepEqual(plain(memory.reference.book.entries.map(e=>e.id)),[0]);
  assert.doesNotMatch(JSON.stringify(memory),/Other/);
  assert.deepEqual(plain(assist.context('quick',null,'Reply').reference),{card:null,book:null});
});

test('a draft backup preserves its explicit cast and follows the chosen copies during a merge',()=>{
  const {env,lib}=environment(),backup=env.TAWorkBackup;
  lib.characters=[{id:'restored-zero',name:'Copy'},{id:'unrelated',name:'Unselected'}];
  const empty={drafts:[],versions:[],limits:[],records:[]};
  const input={modules:['character','group'],castIds:[0]};
  const plan={id:'p',task:'create:character',batchId:'b',creationInput:input,result:{character:{name:'Draft'}},
    operations:[{key:'op',kind:'add',path:['characters'],value:{id:'draft-work',name:'Draft'}}]};
  const packet={...empty,drafts:[{time:1,plan}]};
  const saved=backup.normalize(packet);assert.deepEqual(plain(saved.drafts[0].plan.creationInput.castIds),[0]);
  const choices=new Map([['characters',new Map([['0','restored-zero']])]]);
  assert.deepEqual(plain(backup.merge(empty,saved,lib,choices).state.drafts[0].plan.creationInput.castIds),['restored-zero']);
  for(const ids of [[0,'0'],[{}],false]){input.castIds=ids;assert.throws(()=>backup.normalize(packet),/castIds/);}
});

test('quick replies use only the chosen works and selected or actually relevant enabled entries',()=>{
  const {env,lib,assist}=environment();
  lib.characters=[{id:'c',name:'Pilot',description:'Chosen biography',source:{localNote:'excluded-card-private'}},{id:'other',name:'excluded-card-name'}];
  lib.worldBooks=[{id:'b',name:'Atlas',description:'Navigator notes',entries:[
    {id:'route',keys:['route'],content:'Selected route'},{id:'base',constant:true,content:'Base setting'},
    {id:'unused',keys:['unused'],content:'excluded-entry-private'},{id:'off',constant:true,enabled:false,keys:['route'],content:'excluded-disabled'},
  ]},{id:'outside',name:'excluded-book-name',entries:[]}];
  const options={characterId:'c',bookId:'b',scope:'selected',entryIds:['route','missing']};
  const context=assist.quickContext(lib,options,'Plan a route');
  assert.deepEqual(plain(context.reference.book.entries.map(e=>e.id)),['route']);
  assert.doesNotMatch(JSON.stringify(context),/excluded|Base setting/);
  const relevant=assist.quickContext(lib,{...options,scope:'relevant'},'Plan a route');
  assert.deepEqual(plain(relevant.reference.book.entries.map(e=>e.id)),['route','base']);
  assert.doesNotMatch(JSON.stringify(relevant),/excluded/);
  const empty=assist.quickContext(lib,{...options,entryIds:[]},'Ask a question');
  assert.equal(empty.reference.book.name,'Atlas');assert.equal(empty.reference.book.entries.length,0);
  const generic=assist.quickContext(lib,{},'Prompt');
  assert.deepEqual(plain(generic.reference),{card:null,book:null});
  const result={quick:{name:'Commands',replies:[{label:'Travel',message:'Set a route'}]}};
  const plan=env.NIJANAI.proposal(lib,'create:quick',result,context);
  env.NIJANAI.commit(lib,plan);
  assert.deepEqual(plain(lib.quickReplySets[0].workSource),plain(context.quickSource));
  const reopened=env.TAStore.verify(plain(lib));
  assert.equal(reopened.quickReplySets[0].workSource.bookId,'b');
  const native=env.TAFormats.qrToExport(reopened.quickReplySets[0]);
  assert.equal(native.qrList[0].message,'Set a route');
  assert.doesNotMatch(JSON.stringify(native),/workSource|Navigator notes|Selected route/);
});

test('a quick-reply preview retains only live references and a chosen cast resolves duplicate names by ID',()=>{
  const {env,lib,assist}=environment();
  lib.characters=[{id:0,name:'Pilot',description:'West coast'},{id:'b',name:'Pilot',description:'East coast'}];
  lib.worldBooks=[{id:0,name:'Harbor',entries:[{id:0,comment:'Bell',content:'Two tones'}]}];
  const ref={characterId:0,bookId:0,entryIds:[0]};
  const plan={operations:[{path:['quickReplySets'],value:{workSource:ref}}]};
  assert.equal(assist.quickSourcesAvailable(plan),true);
  assert.ok(env.TAStore.hasReplySources(lib,{characterId:'0',bookId:'0',entryIds:['0']}));
  assert.equal(env.TAStore.hasReplySources(lib,{entryIds:[0]}),false);
  assert.equal(env.TAStore.hasReplySources(lib,{bookId:0,entryIds:'0'}),false);
  lib.worldBooks[0].entries=[];assert.equal(assist.quickSourcesAvailable(plan),false);
  env.TAUI.state.scriptCastIds=[0,'b'];
  const ctx=assist.context('script',null,'A foggy harbor'),A=env.NIJANAI;
  const script=speaker=>({script:{name:'Crossing',beats:[{speaker,line:'Wait.'}]}});
  assert.throws(()=>A.proposal(lib,'create:script',script('Pilot'),ctx),/编号/);
  assert.throws(()=>A.proposal(lib,'create:script',script('Outsider'),ctx));
  const proposal=A.proposal(lib,'create:script',script(0),ctx);
  const receipt=A.commit(lib,proposal);
  assert.equal(receipt.operations[0].value.beats[0].speaker,'0');
  assert.equal(env.TAFormats.scriptToExport(env.TAStore.verify(lib).scripts[0],lib).beats[0].speaker,'Pilot');
  const legacy=A.proposal(lib,'create:script',script('0'),ctx);legacy.operations[0].value.beats[0].speaker=0;
  assert.equal(A.commit(lib,legacy).operations[0].value.beats[0].speaker,'0');
  const later=A.proposal(lib,'create:script',script('0'),ctx);
  lib.characters.shift();assert.throws(()=>A.commit(lib,later),/剧本引用/);
  env.TAUI.state.scriptCastIds=[];
  const independent=assist.context('script',null,'Fog');
  assert.deepEqual(plain(independent.availableCharacters),[]);
  assert.doesNotThrow(()=>A.proposal(lib,'create:script',script('narrator'),independent));
});

// Two windows can share a generation key while holding different previews.
test('draft compare-and-swap rejects stale review or undo and restores the original work ID',()=>{
  const {env,lib}=environment(),D=env.TAStudioDrafts,records=new Map();
  env.TALibraryDB={database:()=>({})};
  const plan={id:'p',batchId:'draft',task:'create:world',operations:[{key:'operation',kind:'add',path:['worldBooks'],value:{id:'world',name:'Atlas',entries:[]}}]};
  const store={
    get(key){return {result:records.get(key),set onsuccess(callback){callback();}};},
    put(row){records.set(row.id,structuredClone(row));},delete(key){records.delete(key);},
  };
  function write(change){D.writeTo(store,change,error=>{throw error;});D.committed(change);}
  const first=D.onUndo(plan);
  write(first);
  assert.deepEqual(plain(D.pending().map(row=>row.plan.operations[0].value.id)),['world']);
  const live=D.rehydrate([])[0],receipt={operations:live.operations};
  const stale=structuredClone(live);
  const adopt=D.onAdopt(live,receipt);
  write(adopt);lib.worldBooks.push(live.operations[0].value);assert.equal(D.pending().length,0);
  lib.worldBooks=[];assert.equal(D.pending().length,0);
  // An explicit undo restores the draft. A stale window cannot consume the new version.
  const restored=D.onUndo(live);write(restored);
  assert.notEqual(restored.row.revision,first.row.revision);
  assert.throws(()=>write(D.onAdopt(stale,receipt)),/另一窗口/);
  assert.throws(()=>write(D.onUndo(live)),/另一窗口/);
  assert.equal(records.size,1);assert.equal(D.pending()[0].plan.operations[0].value.id,'world');
  write(D.onAdopt(restored.row.plan,receipt));
  assert.deepEqual(plain(D.rehydrate([live])),[]);
});

// The Studio reference panel and every module use the same escaped wire budget.
test('large windows expand full and manual references without changing the 80k relevance boundary',()=>{
  const {env}=environment(),scope=env.TAReferenceScope;
  const {effectiveRequestLimit:limit,requestBook}=scope;
  for(const value of [undefined,0,-1,NaN,Infinity,127999])assert.equal(limit(value),350000);
  assert.ok(limit(128000)>350000);
  assert.ok(limit(256000)>limit(128000));
  assert.equal(limit(1048576),1200000);
  let contextTokens;
  env.NIJANModel={requestLimit:()=>limit(contextTokens),editEnvelopeSize:()=>2100};
  const entries=Array.from({length:52},(_,id)=>({id,comment:'Archive '+id,content:'文'.repeat(7300),constant:id===0}));
  const book={id:'0',name:'A',entries};
  const select=(mode,task='create:character',targets=[])=>requestBook(book,'',targets,
    {mode,selectedIds:entries.map(e=>String(e.id))},task,{reference:{book:null}});
  assert.equal(select('full').scope.overLimit,true);
  assert.equal(select('selected').scope.overLimit,true);
  contextTokens=1048576;
  assert.deepEqual(plain(select('auto').scope.includedEntryIds),[0]);
  for(const mode of ['full','selected']){
    const projection=select(mode);
    assert.equal(projection.scope.overLimit,false);
    assert.deepEqual(plain(projection.entries),entries);
    const edit=select(mode,'edit',['0']);
    assert.equal(edit.scope.fitEntries,51);
    assert.deepEqual(plain(edit.scope.targetEntryIds),[0]);
  }
  contextTokens=undefined;
  assert.equal(select('full').scope.overLimit,true);
});

test('quick replies count repeated escaped source IDs and send only the selected source entries',()=>{
  const {env,lib,assist}=environment(),scope=env.TAReferenceScope;
  let budget=350000;
  const envelope=1500;
  env.NIJANModel={requestLimit:()=>budget,editEnvelopeSize:(_,task)=>{assert.equal(task,'create:quick');return envelope;}};
  lib.worldBooks=[{id:0,name:'Archive',entries:[{id:0,content:'A'},{id:1,content:'excluded'},{id:'end"\\',content:'B\nC'}]}];
  const selected={bookId:'0',mode:'selected',selectedIds:['0','end"\\']};
  const request=(created)=>assist.quickContext(lib,{bookId:'0',creationRefOptions:selected},'Quick',{brief:'Quick',created});
  const result=request({}), ids=[0,'end"\\'];
  assert.deepEqual(plain(result.quickSource.entryIds),ids);
  assert.deepEqual(plain(result.reference.book.scope.includedEntryIds),ids);
  assert.doesNotMatch(JSON.stringify(result),/excluded/);
  assert.equal(result.quickSource.scope,'selected');
  budget=envelope+scope.escapedLength(JSON.stringify(result));
  assert.equal(request({}).reference.book.scope.overLimit,false);
  budget--;
  assert.equal(request({}).reference.book.scope.fitEntries,1);
  assert.equal(request({character:{name:'x'.repeat(100)}}).reference.book.scope.fitEntries,0);
});

test('portable draft reference scopes preserve book-local IDs, follow merged copies and reject mixed scopes',()=>{
  const {env,lib}=environment(),backup=env.TAWorkBackup;
  const empty={drafts:[],versions:[],limits:[],records:[]};
  const options={bookId:'0',mode:'selected',selectedIds:['0','end']};
  const input={modules:['character'],bookId:0,creationRefOptions:options};
  const plan={id:'p',task:'create:character',batchId:'b',creationInput:input,result:{character:{name:'Draft'}},
    operations:[{key:'op',kind:'add',path:['characters'],value:{id:'draft-work',name:'Draft'}}]};
  const packet={...empty,drafts:[{time:1,plan}]};
  const saved=backup.normalize(packet);
  assert.deepEqual(plain(saved.drafts[0].plan.creationInput.creationRefOptions),options);
  lib.worldBooks=[{id:'copy',entries:[{id:0},{id:'end'}]}];
  const maps=new Map([['worldBooks',new Map([['0','copy']])]]);
  const merged=backup.merge(empty,saved,lib,maps).state.drafts[0].plan.creationInput;
  assert.equal(merged.bookId,'copy');
  assert.deepEqual(plain(merged.creationRefOptions),{bookId:'copy',mode:'selected',selectedIds:[0,'end']});
  for(const invalid of [{bookId:1},{selectedIds:[0,'0']},{mode:'invalid'}]){
    input.creationRefOptions={...options,...invalid};
    assert.throws(()=>backup.normalize(packet),/creationRefOptions/);
  }
});
