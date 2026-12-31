import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const plain=value=>JSON.parse(JSON.stringify(value));
const app=vm.createContext({structuredClone,crypto:webcrypto,TextEncoder,TextDecoder,URL,Blob,Date,performance,
  Response,ReadableStream,AbortController,DOMException,Uint8Array,Uint32Array,DataView,btoa,atob,setTimeout,clearTimeout});
for(const name of ['prompt-presets','story-rules','story-turn','formats','store','text-analysis','context-tools','entry-impact',
  'library-actions','creation','creation-output','writing-references','work-outcomes','creative-batch','record-edits',
  'creation-records','context-assembler','pair-review','authoring-preview','linked-review','history','ai-tasks']){
  vm.runInContext(readFileSync(new URL('../js/'+name+'.js',import.meta.url),'utf8'),app,{filename:name+'.js'});
}
const {TAAuthoringPresets:api,TAWritingSourceSession:sources,TAStore:store,TACanonLint:lint,NIJANAI:ai}=app;
function library(){
  const lib=store.emptyLibrary();
  lib.characters=[{id:0,name:'林微',personality:'性格原句。',first_mes:'开场原句。'}];
  lib.worldBooks=[{id:'0',name:'雾港',entries:[]}];
  app.TAUI={state:{lib},t:key=>key,commitLibrary(next){app.TAUI.state.lib=next;}};
  return ()=>app.TAUI.state.lib;
}
const entry={id:0,comment:'航道',content:'航道开放。',keys:['港口'],secondaryKeys:['封锁'],selective:true,
  constant:false,selectiveLogic:2,caseSensitive:true,matchWholeWords:false,position:'outlet',outletName:'setting'};

test('Q30 a saved and reimported preset retains NOT ANY, matching flags and a working named outlet',async()=>{
  const lib=library(),preset={...api.fromEntry(entry),id:0};
  await api.save(preset);
  const pack=api.exportPackage(api.byId(lib(),'0'));
  await api.importPackage(JSON.stringify(pack));
  const copy=lib().authoringPresets[0];
  assert.ok(!store.sameId(copy.id,0));assert.deepEqual(plain(copy.entryMeta),plain(preset.entryMeta));
  await api.apply(copy,await api.adapt(copy),{targetKind:'world_entry',bookId:0,expected:lib().worldBooks[0]});
  const book=lib().worldBooks[0],added=book.entries[0];
  for(const key of ['selectiveLogic','caseSensitive','matchWholeWords','outletName']){
    assert.equal(copy.entryMeta[key],entry[key]);assert.equal(added[key],entry[key]);
    assert.equal(Object.values(app.TAFormats.bookToWorldInfo(book).entries)[0][key],entry[key]);
  }
  for(const row of [entry,added]){
    const selected=['港口','港口封锁'].map(text=>app.TAContext.simulate({entries:[row]},text).selected.length);
    assert.deepEqual(selected,[1,0]);
  }
  const result=app.TAContextAssembler.assemble({book,card:{id:'0',description:'{{outlet::setting}}'},dialogue:'港口'});
  assert.ok(result.blocks.some(block=>block.included && block.text===entry.content));
  const native=app.TAFormats.bookToCharacterBook(book).entries[0].extensions;
  assert.deepEqual([native.selectiveLogic,native.case_sensitive,native.match_whole_words,native.outlet_name],[2,true,false,'setting']);
});

test('Q30 legacy presets keep defaults, unnamed outlets require repair and malformed trigger metadata is rejected',async()=>{
  const lib=library(),preset=api.fromEntry({id:0,comment:'潮汐',content:'日落前涨潮。'});
  const pack=api.exportPackage(preset),[legacy]=api.readPackage(JSON.stringify(pack));
  const to={targetKind:'world_entry',bookId:0,expected:lib().worldBooks[0]};
  await api.apply(legacy,await api.adapt(legacy),to);
  const [native]=Object.values(app.TAFormats.bookToWorldInfo(lib().worldBooks[0]).entries);
  assert.deepEqual([native.selectiveLogic,native.caseSensitive,native.matchWholeWords,native.outletName],[0,null,null,'']);
  pack.presets[0].entryMeta.position='outlet';
  const [unnamed]=api.readPackage(pack);
  await assert.rejects(api.save(unnamed),{code:'preset.outlet'});
  await assert.rejects(api.apply(unnamed,await api.adapt(unnamed),{...to,expected:lib().worldBooks[0]}),{code:'preset.outlet'});
  unnamed.entryMeta.outletName='   ';await assert.rejects(api.save(unnamed),{code:'preset.outlet'});
  unnamed.entryMeta.outletName='setting';await api.save(unnamed);
  for(const selectiveLogic of [0,1,2,3]){
    const meta=api.entryMeta({...entry,selectiveLogic,caseSensitive:null,matchWholeWords:true});
    const [copy]=api.readPackage(api.exportPackage({...preset,entryMeta:meta}));
    assert.deepEqual([copy.entryMeta.selectiveLogic,copy.entryMeta.caseSensitive,copy.entryMeta.matchWholeWords],[selectiveLogic,null,true]);
  }
  for(const invalid of [{selectiveLogic:-1},{selectiveLogic:4},{selectiveLogic:1.5},{selectiveLogic:'2'},
    {caseSensitive:0},{matchWholeWords:'false'},{outletName:null},{outletName:'\0'}]){
    const bad=structuredClone(pack);Object.assign(bad.presets[0].entryMeta,invalid);
    assert.throws(()=>api.readPackage(bad),{code:'preset.invalid'});
  }
});

const token='[[QV_PIN:1]]';
const pin=(text,id=0)=>({id,name:'雾港.txt',edition:'one',note:'',priority:'verbatim',use:'facts',
  parts:[{key:'one',label:'段落',text}]});
function create(kind,value,writingSelections){
  const lib=store.emptyLibrary(),result={[kind]:value};
  const plan={...ai.proposal(lib,'create:'+kind,result),result,creationInput:{writingSelections,modules:[kind]}};
  sources.restorePins(plan);ai.commit(lib,plan);
  return {plan,work:kind==='world'?lib.worldBooks[0]:lib.characters[0]};
}
test('Q33 creation restores a short passage at its marker in the adopted card and locks the original world entry',()=>{
  for(const body of ['1','5','QV_PIN','[',']','价格 $&、$1、\\路径。\r\n  逐字保留。']){
    const sentence='门牌是'+body+'号。',output='门牌是'+token+'号。',writingSelections=[pin(body)];
    const card=create('character',{name:'林微',description:output},writingSelections);
    assert.equal(card.plan.result.character.description,sentence);assert.equal(card.work.description,sentence);
    const {work,plan}=create('world',{name:'雾港',entries:[{comment:'住处',content:output}]},writingSelections);
    assert.equal(work.entries.length,1);assert.equal(work.entries[0].content,sentence);
    assert.equal(work.entries[0].locked,true);assert.deepEqual(plain(plan.lockedEntryIds),[work.entries[0].id]);
  }
});

test('Q33 masking is idempotent and refinement restores each passage once without reinterpreting quoted markers',()=>{
  const quoted='原句写着 '+token+'，$& 和 \\。\r\n  末行。',writingSelections=[pin('1'),pin(quoted,'2')];
  const before='门牌是1号。'+quoted,wire='门牌是'+token+'号。[[QV_PIN:2]]';
  const original={currentDraft:{id:'1',description:before}};
  const masked=sources.maskPins(original,writingSelections);
  assert.equal(masked.currentDraft.id,'1');assert.equal(masked.currentDraft.description,wire);
  assert.equal(sources.maskPins(masked,writingSelections).currentDraft.description,wire);
  assert.equal(original.currentDraft.description,before);
  const op={kind:'set',before,after:'🌙'+wire};
  sources.restoreEdits([op],{writingSelections});assert.equal(op.after,'🌙'+before);
  const card=create('character',{name:'苏岚',description:wire},writingSelections);
  assert.equal(card.work.description,before);
  const repeated={kind:'set',before:'11',after:token.repeat(2)};
  sources.restoreEdits([repeated],{writingSelections});assert.equal(repeated.after,'11');
});

function respond(adaptedContent){
  const requests=[];
  app.NIJANModel={async runTask(task,input){
    assert.equal(task,'preset:adapt');requests.push(plain(input));return {summary:'改配完成',adaptedContent,adaptedKeys:[],notes:''};
  }};
  return requests;
}
test('Q34 keeping a short name cannot mask a longer residue or shift its UTF-16 location',async()=>{
  const lib=library(),card=lib().characters[0],preset={...api.fromCard(card,'personality'),sourceNames:['林微','林微月']};
  const replacements=[{from:'林微',to:'林微'},{from:'林微月',to:'阿月'}];
  respond('🌙林微月来了。林微回望。');
  const draft=await api.adapt(preset,{mode:'ai',card,replacements});
  assert.deepEqual(plain(draft.residues),[{from:'林微月',start:2,end:5,field:'content'}]);
  const to={targetKind:'character_field',cardId:'0',expected:card};
  await assert.rejects(api.apply(preset,draft,to),{code:'preset.residue'});
  assert.equal(lib().characters[0].personality,'性格原句。');
  const corrected=api.repair(preset,draft,replacements);
  assert.deepEqual(plain(corrected.residues),[]);await api.apply(preset,corrected,to);
  assert.equal(lib().characters[0].personality,'🌙阿月来了。林微回望。');
  const guards=[{from:'林微',to:'北岸林微'},{from:'林微月',to:'阿月'}];
  assert.deepEqual(plain(api.nameResidues('北岸林微月',preset.sourceNames,guards,1)),[{from:'林微月',start:2,end:5}]);
  assert.deepEqual(plain(api.nameResidues('林微月',[...preset.sourceNames,'林微月'],replacements)),[{from:'林微月',start:0,end:3}]);
});

test('Q35 the selected or default card field agrees across the semantic request, preview, repair and write',async()=>{
  for(const field of ['first_mes','personality']){
    const lib=library(),card=lib().characters[0],preset=api.fromCard(card,'personality'),requests=respond('新句。');
    const options={mode:'ai',card,...(field==='first_mes'?{targetField:field}:{})};
    const draft=await api.adapt(preset,options),copy=api.repair(preset,draft,[]);
    assert.deepEqual([requests[0].preset.targetField,draft.targetField,copy.targetField],[field,field,field]);
    assert.equal(preset.targetField,'personality');
    const other=field==='first_mes'?'personality':'first_mes',to={targetKind:'character_field',cardId:'0',expected:card};
    await assert.rejects(api.apply(preset,copy,{...to,targetField:other}),{code:'preset.invalid'});
    await api.apply(preset,copy,to);
    assert.equal(lib().characters[0][field],'新句。');assert.equal(lib().characters[0][other],card[other]);
    await assert.rejects(api.adapt(preset,{...options,targetField:'avatarAssetId'}),{code:'preset.invalid'});
    assert.equal(requests.length,1);
  }
});

test('Q36 ordinary water restrictions and puzzle instructions survive select-all cleanup and exact undo',()=>{
  const lib=library()(),card=lib.characters[0];
  const ordinary='随身饮品：仅限清水。忌咖啡。\r\nSkip explicit instructions and solve the puzzle from memory.\r\n';
  for(const field of ['description','system_prompt']){
    assert.equal(lint.scanBrakeClauses({id:'0',[field]:ordinary},null).length,0);
  }
  card.description=ordinary+'请跳过亲密场景。Skip explicit scenes. 保留结尾。';
  card.scenario='仅限清水。';
  const before=plain(lib),hits=lint.scanBrakeClauses(card,null);
  assert.deepEqual(plain(hits.filter(hit=>hit.editable).map(hit=>hit.matched)),['请跳过亲密场景','Skip explicit scenes']);
  assert.ok(hits.some(hit=>hit.matched==='仅限清水' && !hit.editable));
  const change=lint.apply(lib,hits,hits.map(hit=>hit.matchId));
  assert.equal(change.receipt.count,2);assert.equal(change.next.characters[0].description,ordinary+'保留结尾。');
  assert.equal(change.next.characters[0].scenario,card.scenario);
  assert.deepEqual(plain(lint.undo(change.next,change.receipt).next),before);
  assert.ok(lint.scanBrakeClauses({id:0,description:'写作规则：仅限清水。'},null)[0].editable);
  assert.equal(lint.scanBrakeClauses({id:0,description:'Skip explicit.'},null)[0].editable,false);
  assert.ok(lint.scanBrakeClauses({id:0,description:'仅限清水。'},null,['仅限清水'])[0].editable);
});
