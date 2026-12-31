import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {readFileSync,promises as fs} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import desktop from '../electron/st-sync.js';
import bundle from '../js/st-bundle.js';
import merge from '../js/st-sync-merge.js';

const plain=value=>JSON.parse(JSON.stringify(value));
const config={protocol:'chat',providerId:'custom',baseUrl:'https://fixture.invalid/v1',model:'writer',
  key:'offline',contextWindow:128000,maxOutputTokens:8000,reasoningEffort:'auto',temperature:0.8};
const storage=new Map([['nijan-model',JSON.stringify(config)]]),events=new EventTarget(),requests=[],answers=[],languages={};
const app=vm.createContext({structuredClone,crypto:webcrypto,TextEncoder,TextDecoder,Uint8Array,ArrayBuffer,URL,Blob,
  AbortController,Response,ReadableStream,DOMException,Event,CustomEvent,atob,btoa,performance,setTimeout,clearTimeout,
  dispatchEvent:e=>events.dispatchEvent(e),addEventListener:(...args)=>events.addEventListener(...args),
  removeEventListener:(...args)=>events.removeEventListener(...args),
  TAI18n:{prefs:{lang:'en'},t:key=>languages[key]?.en || key,add:(a,b)=>Object.assign(languages,a,b)},
  localStorage:{getItem:k=>storage.get(k) ?? null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
  fetch:async(_url,{body})=>{
    requests.push(JSON.parse(body));
    assert.ok(answers.length,'unexpected request');
    return answers.shift();
  }});
for(const name of ['resource-source','prompt-presets','chat-presets','story-rules','story-turn','formats','store',
  'png','st-bundle','st-sync-merge','world-sync','card-sync','text-analysis','authoring-preview','personas','context-tools',
  'dialogue-tests','context-assembler','playtest','ai-tasks','creation-output','creation-records','model-providers','model','chat-preset-ui'])
  vm.runInContext(readFileSync(new URL('../js/'+name+'.js',import.meta.url),'utf8'),app,{filename:name+'.js'});
const {TAChatPresets:core,TAFormats:F,TAPng:png,TAStore:store,TACardSync:sync,TAAbPlaytest:ab,
  TAChatPresetAssembly:{assembleChatPreset:assemble,resolveSamplingSupport:support},TAPlaytest:single}=app;
const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
const note=(prompt,edition)=>({prompt,depth:0,role:'assistant',...(edition && {vendor:{edition}})});
const actor=dp=>({id:0,name:'Pilot',description:'Harbor',stMetadata:{extensions:{depth_prompt:dp}}});
const edition=(version,dp)=>({...F.characterToCard(actor(dp)),spec:'chara_card_v'+version,spec_version:version+'.0'});
const dual=(prompt,extras=false)=>png.writeCardVariants(pixel,{
  chara:edition(2,note(prompt,extras && 'chara')),ccv3:edition(3,note(prompt,extras && 'ccv3'))});
function assertDual(bytes,prompt){
  const versions=png.cardVariants(bytes);
  for(const key of ['chara','ccv3']){
    assert.deepEqual(plain(versions[key].data.extensions.depth_prompt),note(prompt,key));
    assert.doesNotMatch(JSON.stringify(versions[key]),/depthPromptState/);
  }
}

test('local depth intent is optional, validated and never serialized as ST card data',()=>{
  const lib=store.emptyLibrary(),card=actor(note(''));
  lib.characters.push(card);
  assert.ok(!Object.hasOwn(store.verify(lib).characters[0],'depthPromptState'));
  for(const value of ['unedited','',true,null,0,{}]){
    card.depthPromptState=value;
    assert.throws(()=>store.verify(lib),/depthPromptState/);
  }
  for(const state of ['set','cleared']){
    card.depthPromptState=state;card.stMetadata.extensions.depth_prompt=note(state==='set'?'set':'','v3');
    assert.equal(store.verify(lib).characters[0].depthPromptState,state);
    const doc=F.characterToCard(card);
    assert.doesNotMatch(JSON.stringify(doc),/depthPromptState/);
    assert.ok(!Object.hasOwn(F.cardToCharacter(doc),'depthPromptState'));
    assert.deepEqual(plain(doc.data.extensions.depth_prompt),card.stMetadata.extensions.depth_prompt);
  }
});
test('D03 protects absent edits, explicit clears and depth zero reach both PNG editions without mixing vendor values',()=>{
  const old=edition(3,note('Keep','ccv3')),incoming=edition(3,note('')),before=dual('Keep',true);
  for(const clearDepthPrompt of [undefined,false,1,'true',true]){
    const expected=clearDepthPrompt===true?'':'Keep';
    assert.deepEqual(plain(merge.mergeCard(old,incoming,{clearDepthPrompt}).data.extensions.depth_prompt),note(expected,'ccv3'));
    assertDual(bundle.mergeCardPng(before,dual(''),{clearDepthPrompt}).bytes,expected);
  }
  assertDual(bundle.mergeCardPng(before,dual('Now')).bytes,'Now');
  const one=png.writeCardVariants(pixel,{ccv3:edition(3,note('Single','ccv3'))});
  assertDual(bundle.mergeCardPng(before,one).bytes,'Single');
  assertDual(before,'Keep');
});
test('a three-way pull supersedes cleared intent, keeps variant data, and a later local clear wins on both editions',()=>{
  const base=edition(3,note('','ccv3')),disk=edition(3,note('Disk','ccv3'));
  const card={...actor(note('','ccv3')),depthPromptState:'cleared'};
  card.stMetadata.pngAlternate={keyword:'chara',extensions:{depth_prompt:note('','chara')}};
  const result=sync.resolve(sync.review(base,card,null,disk));
  assert.equal(result.card.depthPromptState,'set');
  assert.deepEqual(plain(result.card.stMetadata.pngAlternate.extensions.depth_prompt),note('Disk','chara'));
  const file=sync.decode(dual('Disk',true));
  assert.equal(file.needsVariant,false);
  const local=sync.resolve(sync.review(disk,card,null,disk));
  assert.equal(local.card.depthPromptState,'cleared');
  assertDual(sync.encode(file,local.document),'');
  const remote=sync.resolve(sync.review(disk,result.card,null,base));
  assert.equal(remote.card.depthPromptState,'cleared');
  assert.deepEqual(plain(remote.card.stMetadata.pngAlternate.extensions.depth_prompt),note('','chara'));
  const divergent=sync.decode(png.writeCardVariants(pixel,{ccv3:base,chara:edition(2,note('old','chara'))}));
  assert.equal(divergent.needsVariant,true);
  assertDual(sync.encode(divergent,base,null,'ccv3'),'');
});
test('desktop plan binds a strict clear flag to revision, writes a dual PNG, and rolls back byte for byte',async t=>{
  const parent=await fs.realpath(os.tmpdir()),root=await fs.mkdtemp(path.join(parent,'quilvori-depth-'));
  t.after(async()=>{
    const dir=await fs.realpath(root);
    assert.equal(path.dirname(dir),parent);assert.match(path.basename(dir),/^quilvori-depth-/);
    await fs.rm(dir,{recursive:true,force:true,maxRetries:4});
  });
  const profile=path.join(root,'data','reader'),name='characters/Pilot.png',file=path.join(profile,name);
  await fs.mkdir(path.dirname(file),{recursive:true});await fs.writeFile(path.join(profile,'settings.json'),'{}');
  const before=Buffer.from(dual('Keep',true));await fs.writeFile(file,before);
  const payload={files:[{path:name,bytes:dual('')}]};
  for(const clearDepthPrompt of ['true',1,{},null])
    assert.equal((await desktop.plan(profile,{...payload,clearDepthPrompt})).code,'invalid-file');
  const implicit=await desktop.plan(profile,payload);assert.equal(implicit.ok,true);
  const clear={...payload,clearDepthPrompt:true},preview=await desktop.plan(profile,clear);
  assert.equal(preview.ok,true);assert.notEqual(preview.revision,implicit.revision);
  assert.equal((await desktop.apply(profile,clear,implicit)).code,'profile-changed');
  assert.deepEqual(await fs.readFile(file),before);
  const result=await desktop.apply(profile,clear,preview);assert.equal(result.ok,true,JSON.stringify(result));
  assertDual(await fs.readFile(file),'');
  assert.equal((await desktop.rollback(profile,result.last)).ok,true);
  assert.deepEqual(await fs.readFile(file),before);
});

const prompt=(identifier,content,options={})=>({identifier,content,role:'system',...options});
const marker=identifier=>({identifier,marker:true});
const rows=ids=>ids.map(identifier=>({identifier,enabled:true}));
function preset(prompts,ids=prompts.map(p=>p.identifier),raw={},id=0){
  const doc=core.importNativePreset({...raw,prompts,prompt_order:[
    {character_id:0,order:rows(ids)},{character_id:'00',order:rows(['chatHistory'])}]},{id,name:'Preset '+id}).preset;
  doc.meta.activeScopeId=0;
  return doc;
}
const texts=result=>Array.from(result.blocks,b=>b.text);
test('145 definitions share the real trigger sequence, eight lanes, depth order and a single balanced flow',()=>{
  const markers=[...core.SYSTEM_MARKER_IDS].reverse(),body=[
    prompt(0,'x'.repeat(1000)),prompt('00','Second'),prompt('private','do not send'),
    prompt('off','off'),prompt('blank','  '),prompt('omitted','missing from scope'),
    prompt('future','',{marker:true}),prompt('line',' ',{name:'━━ Plot ━━'}),prompt('line2','',{name:'══ Rules'}),
    prompt('real','ordinary',{name:'━━ Real'}),prompt('normal','A',{injection_trigger:['normal']}),
    prompt('again','B',{injection_trigger:['continue','quiet']}),prompt('silent','C',{injection_trigger:['quiet']}),
    ...['system','user','assistant','user','system'].map((role,i)=>prompt('deep'+i,'D',
      {injection_position:1,injection_depth:i===4?6:0,injection_order:i===3?0:1,role})),
  ];
  while(body.length<137)body.push(prompt('item'+body.length,'abc'));
  const ids=['0',...markers.flatMap((key,i)=>[key,'item'+(18+i)]),
    ...body.slice(1).filter((p,i)=>p.identifier!=='omitted' && (i+1<18 || i+1>=26)).map(p=>p.identifier),0,'missing','off'];
  const doc=preset([...body,...markers.map(marker)],ids);
  doc.meta.noSendIdentifiers=['private'];
  doc.prompt_order[0].order.find(r=>r.identifier==='off').enabled=false;
  doc.prompt_order[0].order.find(r=>r.identifier==='line2').enabled=false;
  const before=structuredClone(doc),{sequence,analyzeEffectiveStructure:analyze}=app.TAChatPresetAssembly;
  assert.equal(doc.prompts.length,145);
  const keys=list=>Array.from(list,r=>r.identifier);
  for(const trigger of ['normal','continue','quiet','regenerate','impersonate']){
    const usage={inputTokens:99999},options={scopeId:'0',trigger,tokenProfile:'openai',actualUsage:usage};
    const view=analyze(doc,options),seq=sequence(doc,0,trigger),wire=assemble({chatPreset:doc,...options});
    assert.equal(view.scopeId,0);
    assert.deepEqual(keys(view.effective),Array.from(seq.parts.filter(p=>p.prompt),p=>p.prompt.identifier));
    assert.deepEqual(keys(view.leading),[0]);
    assert.deepEqual(Array.from(view.lanes,l=>l.marker.identifier),markers);
    assert.deepEqual(Array.from(view.lanes,l=>l.blocks[0].identifier),markers.map((_,i)=>'item'+(18+i)));
    assert.deepEqual(keys(view.depth),['deep4','deep3','deep2','deep1','deep0']);
    assert.deepEqual(keys(view.separators),['line','line2']);
    assert.ok(!view.bypass.some(p=>keys(view.separators).includes(p.identifier)));
    assert.deepEqual(Array.from(view.bypass,p=>[String(p.identifier),p.reasons[0]]),
      Array.from(seq.skippedPrompts.filter(p=>!keys(view.separators).includes(p.identifier)),
        p=>[String(p.identifier),p.reason==='unlisted'?'omitted':p.reason]));
    assert.deepEqual(new Set(view.bypass.map(b=>b.reasons[0])),
      new Set(['private','disabled','empty','trigger','unknown-marker','duplicate','missing','omitted']));
    assert.ok(keys(view.effective).includes('real'));
    assert.ok(!JSON.stringify(view).includes('do not send'));
    assert.equal(view.totalTokens,wire.byCategory.preset.tokens);
    assert.equal(view.actualUsage,usage);assert.notEqual(view.totalTokens,usage.inputTokens);
    for(const rows of [view.effective,view.segments]){
      assert.equal(rows.reduce((sum,r)=>sum+Math.round(r.share*10),0),1000);
      assert.ok(rows.every(r=>r.share===r.units/10));
    }
    assert.equal(view.totalShare,100);
    assert.equal(view.segments.filter(s=>s.small).length,1);
    assert.deepEqual(keys(view.segments[0].items),[0]);
    assert.ok(view.segments.at(-1).items.every(b=>b.share<2));
    assert.equal(view.segments.at(-1).items.length,view.effective.length-1);
    assert.ok(view.bypass.every(b=>b.share===0 && b.tokens===0));
  }
  const empty=analyze(doc,{scopeId:'00'});
  assert.equal(empty.totalTokens,0);assert.equal(empty.totalShare,0);
  assert.equal(empty.effective.length+empty.segments.length,0);
  assert.ok(empty.bypass.every(b=>b.share===0));assert.deepEqual(structuredClone(doc),before);
});
test('only first listed public dividers are visual separators, with all other skip reasons retained',()=>{
  const analyze=app.TAChatPresetAssembly.analyzeEffectiveStructure;
  const divider=(id,options)=>prompt(id,'  ',{name:'━━ Section ━━',...options});
  const doc=preset([divider(0),divider('00'),divider('off'),divider('conditional',{injection_trigger:['quiet']}),
    divider('absent')],['0','off',0,'00','conditional']);
  doc.prompt_order[0].order[1].enabled=false;
  doc.prompt_order[1].order=[];
  doc.meta.noSendIdentifiers=['00'];
  const view=analyze(doc,{scopeId:'0'});
  assert.deepEqual(Array.from(view.separators,b=>[b.identifier,b.index]),[[0,0],['off',1],['conditional',4]]);
  assert.deepEqual(Array.from(view.bypass,b=>[b.identifier,b.index,b.reasons[0]]),
    [[0,2,'duplicate'],['00',3,'private'],['absent',-1,'omitted']]);
  const empty=analyze(doc,{scopeId:'00'});
  assert.equal(empty.separators.length,0);
  assert.deepEqual(Array.from(empty.bypass,b=>b.identifier),[0,'00','off','conditional','absent']);
  assert.ok(empty.bypass.every(b=>b.index===-1 && b.reasons[0]==='omitted'));
});

test('effective weights use assembled overrides and names, deterministic tenths, exact 2% and an offline fallback',()=>{
  const analyze=app.TAChatPresetAssembly.analyzeEffectiveStructure;
  const card={id:0,name:'Sky',system_prompt:'Guide {{original}}'};
  const doc=preset([prompt('main','{{char}}'),prompt('other','{{user}}'),prompt('empty','{{outlet::absent}}')]);
  const view=analyze(doc,{card,tokenProfile:'claude',actualUsage:0});
  const expected=['Guide Sky','User'].map(text=>app.TAContext.estimate(text,'claude'));
  assert.deepEqual(Array.from(view.effective,p=>[p.chars,p.tokens]),expected.map(p=>[p.chars,p.tokens]));
  assert.equal(view.actualUsage,0);assert.equal(view.bypass[0].reasons[0],'empty');
  const equal=preset([prompt(2,'abc'),prompt(1,'xyz'),prompt(0,'ABC')]);
  assert.deepEqual(Array.from(analyze(equal).effective,p=>p.share),[33.4,33.3,33.3]);
  const limit=analyze(preset([prompt(0,'x'.repeat(196)),prompt(1,'a')]));
  assert.deepEqual(Array.from(limit.segments,s=>[s.small,s.share]),[[false,98],[false,2]]);
  const prior=app.TAContext;
  try{
    delete app.TAContext;
    assert.deepEqual(Array.from(analyze(equal).effective,p=>p.tokens),[1,1,1]);
  }finally{app.TAContext=prior;}
});
const entry=(id,position,content,extra={})=>({id,position,comment:content,constant:true,content,...extra});
test('ST 1.20.2 original resolves outside comments only and generation type defaults to normal',()=>{
  for(const [id,key] of [['main','system_prompt'],['jailbreak','post_history_instructions']]){
    function rendered(base,override,trigger){
      const chatPreset=preset([prompt(id,base)]);
      return texts(assemble({chatPreset,card:{[key]:override},trigger}));
    }
    const comment='{{// {{original}} {{user}} }}';
    assert.deepEqual(rendered('Base',comment+'Override'),['Override']);
    assert.deepEqual(rendered('Base'+comment,'Override'),['Override']);
    assert.deepEqual(rendered('Base'+comment+'{{original}}','New $&'),['BaseNew $&']);
    assert.deepEqual(rendered('','A{{original}}B'),['AB']);
    assert.deepEqual(rendered('{{original}}'),[]);
    assert.deepEqual(rendered('A{{ORIGINAL}}B'+comment),['AB']);
    assert.deepEqual(rendered('Base{{original}}','{{original}} $& {{lastGenerationType}}'),['Base $& normal']);
    assert.deepEqual(rendered('{{lastGenerationType}}',undefined,'regenerate'),['regenerate']);
    const many='{{original}}'.repeat(1024);
    const large=assemble({chatPreset:preset([prompt(id,'x'.repeat(2048))]),card:{[key]:many}});
    assert.deepEqual(texts(large),[many]);assert.equal(large.uncertainties[0].reason,'limited');
  }
});

test('selected native scope honors all eight ST markers, overrides, triggers, omissions and protected content',()=>{
  const sequence=['scenario','worldInfoAfter','charPersonality','personaDescription','charDescription',
    'dialogueExamples','worldInfoBefore','chatHistory'];
  const chatPreset=preset([prompt('main','DEFAULT'),...sequence.map(marker),prompt('jailbreak','End {{original}}'),
    prompt('extra','Other',{injection_trigger:['continue']}),prompt('off','Off'),prompt(0,'SECRET'),prompt('none','Absent')],
    ['main',...sequence,'extra','jailbreak','0','off']);
  chatPreset.meta.noSendIdentifiers=[0];
  chatPreset.prompt_order[0].order.at(-1).enabled=false;
  const input={card:{id:0,name:'Mira',system_prompt:'Card {{original}}',post_history_instructions:'PHI',
    personality:'Trait',scenario:'Scene',description:'About',mes_example:'<START>\n{{user}}: Test\n{{char}}: Answer'},
    persona:{id:0,name:'Jo',description:'Persona'},book:{id:0,entries:[entry(0,'before_char','Before'),entry(1,'after_char','After')]},
    chatPreset,messages:[{role:'user',content:'Turn'}]};
  const result=assemble(input);
  assert.deepEqual(texts(result),['Card DEFAULT','Scene','After','Trait','Persona','About','Test','Answer','Before','Turn','End PHI']);
  assert.deepEqual(plain(result.skippedPrompts).map(p=>[String(p.identifier),p.reason]),
    [['extra','trigger'],['0','private'],['off','disabled'],['none','unlisted']]);
  assert.doesNotMatch(JSON.stringify(result),/SECRET/);
  assert.deepEqual(texts(assemble({...input,scopeId:'00'})),['Turn']);
  assert.throws(()=>assemble({...input,scopeId:9}),/chatPreset.scope/);
  chatPreset.prompt_order[0].order.find(row=>row.identifier==='chatHistory').enabled=false;
  chatPreset.prompts[0].forbid_overrides=true;
  const next=assemble({...input,scopeId:'0',trigger:'continue'});
  assert.equal(next.scopeId,0);assert.equal(texts(next)[0],'DEFAULT');
  assert.ok(texts(next).includes('Other') && !texts(next).includes('Turn'));
  assert.ok(next.skippedPrompts.some(p=>p.identifier==='chatHistory' && p.reason==='disabled'));
});
test('bare card rules expose depth intent, macro expansion and outlet references without leaking a cleared note',()=>{
  const card={...actor(note('{{char}} → {{user}} {{outlet::fog}}')),system_prompt:'Main',post_history_instructions:'Last'};
  const input={card,persona:{id:0,name:'Jo'},book:{id:0,entries:[entry(0,'outlet','At dawn',{outletName:'fog'})]}};
  const result=assemble(input);
  assert.deepEqual(plain(result.bareCardRules),['system_prompt','post_history_instructions','depth_prompt']);
  const block=result.blocks.find(b=>b.source.field==='depth_prompt');
  assert.deepEqual([block.category,block.slot,block.depth,block.role,block.source.id,block.text],
    ['card','at_depth',0,'assistant',0,'Pilot → Jo At dawn']);
  card.depthPromptState='cleared';
  assert.deepEqual(plain(assemble(input).bareCardRules),['system_prompt','post_history_instructions']);
  delete card.depthPromptState;card.stMetadata.extensions.depth_prompt.prompt='  ';
  assert.ok(!texts(assemble(input)).includes('Pilot → Jo At dawn'));
});
for(const size of [0,1,3])test('depth zero follows '+size+' messages, with stable role, order and depth ties',()=>{
  const at=(id,depth,role,order=100)=>prompt(id,id,{injection_position:1,injection_depth:depth,injection_order:order,role});
  const chatPreset=preset([marker('personaDescription'),marker('chatHistory'),at('tail',0,'system'),
    at('deep',9,'assistant'),at('P1',1,'assistant'),at('P2',1,'assistant'),at('P3',1,'user'),at('P4',1,'system',1)]);
  const messages=Array.from({length:size},(_,i)=>({role:'user',content:'M'+i}));
  const input={chatPreset,card:actor(note('card')),messages,persona:{id:0,name:'Jo',description:'persona',position:4,depth:1,role:'system'},
    book:{id:0,entries:[entry(0,'at_depth','world',{order:20,depth:1,stSettings:{role:'system'}})]}};
  const turns=messages.map(m=>m.content);
  assert.deepEqual(texts(assemble(input)),['deep',...turns.slice(0,-1),'P4','world','P1','P2','P3','persona',...turns.slice(-1),'card','tail']);
});
test('independent immutable A/B snapshots compare two presets, two scopes, legacy and bare modes',()=>{
  const card={...actor(note('Note')),first_mes:'First',alternate_greetings:['Next'],embeddedBookId:'0'};
  const doc=(id,text,p)=>preset([prompt(0,text),marker('worldInfoBefore'),marker('charDescription'),marker('chatHistory')],
    ['0','worldInfoBefore','charDescription','chatHistory'],{top_p:p},id);
  const lib={...store.emptyLibrary(),characters:[card],worldBooks:[{id:0,entries:[entry(0,'before_char','World')]}],
    chatPresets:[doc(0,'Left',0.6),doc('00','Right',0.9)],promptPresets:[{id:0,name:'Old',blocks:[
      {id:0,name:'Style',enabled:true,content:'Legacy'}]}]};
  const selection={cardId:'0',presetKind:'native',presetId:'0',scopeId:'0',greetingIndex:1,
    budget:512,scanDepth:2,contextWindow:2048,recursion:true,tokenProfile:'balanced',modelConfig:config};
  const a=ab.captureSideSnapshot(lib,selection);
  assert.ok(Object.isFrozen(a.card.stMetadata.extensions.depth_prompt) && Object.isFrozen(a.chatPreset.prompts[0]) &&
    Object.isFrozen(a.book.entries) && Object.isFrozen(a.sampling));
  assert.doesNotMatch(JSON.stringify(a),/fixture.invalid|offline/);
  const other=options=>ab.captureSideSnapshot(lib,{...selection,...options});
  const b=other({presetId:'00'}),msg='Your turn';
  const result=ab.compareSides(a,b,msg);
  assert.deepEqual([result.a.sampling.top_p,result.b.sampling.top_p],[0.6,0.9]);
  assert.equal(result.samplingDiff.find(r=>r.key==='top_p').changed,true);
  assert.equal(result.context.removed,'Lef');assert.equal(result.context.added,'Righ');
  assert.ok(result.context.suffix.startsWith('t'));
  assert.equal(result.lore.kept[0].id,0);assert.equal(result.tokenDelta,result.b.totalTokens-result.a.totalTokens);
  const scope=ab.compareSides(a,other({scopeId:'00'}),msg);
  assert.deepEqual(plain(scope.b.modelMessages),[{role:'assistant',content:'Next'},{role:'user',content:msg},
    {role:'assistant',content:'Note'}]);
  assert.deepEqual(plain(ab.compareSides(a,other({presetKind:'none'}),msg).b.bareCardRules),['depth_prompt']);
  assert.match(JSON.stringify(ab.compareSides(a,other({presetKind:'legacy'}),msg).b.modelMessages),/Legacy/);
  const session=single.appendUser(single.createSession({...selection,bookId:0},card),msg);
  assert.equal(single.validSession(session),true);assert.ok(!single.validSession({...session,presetKind:['native']}));
  const one=single.buildTurn(session,lib,config);
  assert.deepEqual(plain(one.modelMessages),plain(result.a.modelMessages));
  assert.deepEqual(plain(one.sampling),plain(result.a.sampling));
  const old=single.createSession({presetId:0},card);
  assert.ok(!('presetKind' in old) && single.validSession(old));
  assert.match(JSON.stringify(single.buildTurn(old,lib).modelMessages),/Legacy/);
  selection.presetId='00';card.description='Changed';lib.worldBooks[0].entries[0].content='Updated';
  lib.chatPresets[0].prompts[0].content='New';lib.chatPresets[1].rawParams.top_p=0.1;
  assert.deepEqual(plain(ab.compareSides(a,b,msg)),plain(result));
  assert.equal(ab.currentInput(result.b,lib,selection,msg),false);
  assert.match(JSON.stringify(ab.compareSides(a,other({presetId:0}),msg).b.modelMessages),/Changed/);
});

test('explicit same-ID snapshots survive later saves and deletion without reading a large extension',()=>{
  const doc=preset([prompt(0,'Original voice'),marker('chatHistory')]);
  const raw={top_p:0.55,extensions:{script:'z'.repeat(Math.ceil(3.16*1024**2))}};
  doc.rawParams=new Proxy(raw,{
    ownKeys(){throw Error('enumerated parameters');},
    get(o,k){assert.equal(k,'top_p');return o[k];},
  });
  const before=ab.freezePresetSnapshot(doc);
  doc.prompts[0].content='Revised voice';raw.top_p=0.85;
  const after=ab.freezePresetSnapshot(doc);
  assert.ok(Object.isFrozen(before) && Object.isFrozen(before.prompts[0]) &&
    Object.isFrozen(after.meta.lockedIdentifiers) && Object.isFrozen(after.prompt_order[0].order));
  assert.deepEqual(plain(before.rawParams),{top_p:0.55});
  assert.throws(()=>ab.freezePresetSnapshot({...doc,prompts:[doc.prompts[0],doc.prompts[0]]}),/chatPreset.invalid/);
  const lib={characters:[actor(note('same'))],worldBooks:[],chatPresets:[doc]};
  const side=chatPreset=>ab.captureSideSnapshot(lib,{cardId:'0',presetKind:'native',presetId:'0',scopeId:'0',chatPreset});
  const a=side(before),b=side(after);
  doc.prompts[0].content='Third version';raw.top_p=0.1;lib.chatPresets=[];
  for(const comparison of [ab.compareSides(a,b,'Hello'),ab.compareSides(side(before),side(after),'Hello')]){
    assert.match(JSON.stringify(comparison.a.modelMessages),/Original voice/);
    assert.match(JSON.stringify(comparison.b.modelMessages),/Revised voice/);
    assert.doesNotMatch(JSON.stringify(comparison),/Third version/);
    assert.deepEqual([comparison.a.sampling.top_p,comparison.b.sampling.top_p],[0.55,0.85]);
    assert.equal(comparison.samplingDiff.find(r=>r.key==='top_p').changed,true);
  }
  assert.throws(()=>side(null),/playtest.missing/);
});

test('native sampling only probes its own allowed scalars and keeps frozen A/B inputs small',()=>{
  const doc=preset([prompt(0,'Before'),marker('chatHistory')]);
  const huge='z'.repeat(3*1024**2);
  const params={temperature:1.5,top_p:0.5,top_a:0,min_p:0.2,repetition_penalty:1.1,seed:0,top_k:10,
    openai_max_context:8096,openai_max_tokens:800,stream_openai:true,frequency_penalty:0,presence_penalty:0};
  const raw={...params,extensions:{script:huge},new_chat_prompt:huge,api_key:'sensitive'};
  doc.rawParams=new Proxy(raw,{
    ownKeys(){throw Error('enumerated rawParams');},
    get(o,k){assert.ok(Object.hasOwn(params,k),'unexpected read '+String(k));return o[k];},
  });
  const rows=support(doc,'chat','deepseek').rows;
  assert.deepEqual(plain(rows.map(r=>r.key)).sort(),Object.keys(params).sort());
  for(const key of ['top_a','min_p','repetition_penalty','seed','stream_openai'])
    assert.equal(rows.find(r=>r.key===key).status,'saved-inactive');
  const lib={characters:[actor(note('Note'))],worldBooks:[],chatPresets:[doc]};
  const selection={cardId:'0',presetKind:'native',presetId:0,scopeId:'0',protocol:'chat'};
  const a=ab.captureSideSnapshot(lib,selection);
  assert.deepEqual(plain(a.chatPreset.rawParams),params);
  assert.ok(core.valid(a.chatPreset) && Object.isFrozen(a.chatPreset.rawParams) && Object.isFrozen(a.chatPreset.prompt_order[0].order));
  assert.equal(support(a.chatPreset,'anthropic').wireSampling.temperature,1);
  assert.equal(support(a.chatPreset,'gemini').wireSampling.topK,10);
  raw.top_p=0.9;doc.prompts[0].content='After';
  const b=ab.captureSideSnapshot(lib,selection);
  const compared=ab.compareSides(a,b,'Hello');
  assert.equal(compared.a.sampling.top_p,0.5);assert.equal(compared.b.sampling.top_p,0.9);
  assert.match(JSON.stringify(compared.a.modelMessages),/Before/);assert.match(JSON.stringify(compared.b.modelMessages),/After/);
  assert.ok(JSON.stringify([a,b,compared.samplingDiff]).length<50000);
  const invalid=Object.assign(Object.create({seed:42}),{top_p:[],top_k:{},temperature:NaN,
    presence_penalty:Infinity,min_p:'-----BEGIN PRIVATE KEY-----',openai_max_tokens:huge});
  assert.deepEqual(plain(support({rawParams:invalid},'chat').rows),[]);
});

const messages=[{role:'user',content:'Hello'}],provider=app.TAModelProviders;
const params={rawParams:{temperature:1.5,top_p:0.8,top_k:43,seed:0,presence_penalty:0.5,frequency_penalty:-1,
  min_p:0.2,openai_max_tokens:9999,api_key:'sensitive',headers:{token:'sensitive'}}};
const expected={
  chat:{temperature:1.5,top_p:0.8,seed:0,presence_penalty:0.5,frequency_penalty:-1},
  responses:{temperature:1.5,top_p:0.8},
  anthropic:{temperature:1,top_p:0.8,top_k:43},
  gemini:{temperature:1.5,topP:0.8,topK:43,seed:0,presencePenalty:0.5,frequencyPenalty:-1},
  cohere:{temperature:1.5,p:0.8,k:43,seed:0,presence_penalty:0.5,frequency_penalty:0},
};
for(const [protocol,wire] of Object.entries(expected))test(protocol+' reports actual wire fields, clamps or keeps inactive, and strips only the named rejected option',()=>{
  const {rows,wireSampling}=support(params,protocol,'custom',config);
  assert.deepEqual(plain(wireSampling),wire);
  assert.doesNotMatch(JSON.stringify(rows),/api_key|sensitive|headers/);
  assert.equal(rows.find(x=>x.key==='min_p').status,'saved-inactive');
  assert.equal(rows.find(x=>x.key==='temperature').status,protocol==='anthropic'?'clamped':'applied');
  assert.equal(rows.find(x=>x.key==='top_p').status,'applied');
  const record={task:'playtest',reasoningEffort:'auto'};
  const body=(record,sample)=>provider.transportBody(protocol,messages,config,record,true,8000,false,undefined,false,128000,sample);
  const sample={...wireSampling,model:'Hijack',api_key:'secret',top_secret:1,max_tokens:1};
  const request=body(record,sample),values=request.generationConfig ?? request;
  assert.doesNotMatch(JSON.stringify(request),/Hijack|secret|api_key/);
  for(const [key,value] of Object.entries(wire)){
    assert.equal(values[key],value);
    if(key==='temperature')continue;
    for(const status of [400,422]){
      const copy=plain(request),expected=plain(request);
      delete (expected.generationConfig ?? expected)[key];
      assert.ok(provider.retryWithoutOption(copy,protocol,config,record,status,'unsupported parameter: '+key));
      assert.deepEqual(copy,expected);assert.ok(record.transportNote.includes(key));
      assert.equal(provider.retryWithoutOption(copy,protocol,config,record,status,'unsupported parameter: '+key),false);
    }
  }
  assert.equal(provider.retryWithoutOption(request,protocol,config,record,400,'invalid request'),false);
  assert.equal(provider.retryWithoutOption(request,protocol,config,record,500,'unsupported top_p'),false);
  for(const task of ['create:character','pair-review','world-blueprint','chat-preset:revise']){
    const other={task,reasoningEffort:'auto'};
    assert.deepEqual(plain(body(other,sample)),plain(body(other)));
  }
});
test('reasoning override, inactive sentinels and six-language status explanations',()=>{
  const direct=provider.transportBody('chat',messages,config,{task:'playtest',reasoningEffort:'auto'},
    true,8000,false,undefined,false,128000,{top_p:-1,seed:2.5,presence_penalty:5,temperature:99});
  assert.equal(direct.temperature,config.temperature);
  for(const key of ['top_p','seed','presence_penalty'])assert.ok(!Object.hasOwn(direct,key));
  const thinking=support(params,'anthropic','anthropic',{...config,reasoningEffort:'high'});
  assert.deepEqual(plain(thinking.wireSampling),{});
  assert.equal(thinking.rows.find(row=>row.key==='top_k').status,'thinking-override');
  const small=support(params,'anthropic','anthropic',{reasoningEffort:'high',maxOutputTokens:1024});
  assert.equal(small.wireSampling.top_k,43);
  assert.deepEqual(plain(support({rawParams:{top_k:0,seed:-1,top_p:'0.5'}},'gemini').wireSampling),{});
  for(const id of ['sampling.thinking','sampling.unsupported','sampling.applied','sampling.inactive','sampling.clamped',
    '接口拒绝了试聊采样参数，已移除该参数重试。','角色深度注','清空角色深度注','不选用（裸连）','冻结快照','解冻快照'])
    for(const lang of ['zh','en','ja','ru','ko','th'])assert.ok(languages[id]?.[lang],id+' '+lang);
});
test('NIJANModel.chat strips only rejected sampling options, reports real usage and never infers a cache hit',async()=>{
  const ok=usage=>Response.json({choices:[{message:{content:'Welcome'},finish_reason:'stop'}],usage});
  answers.push(Response.json({error:{message:'Unsupported parameter: top_p'}},{status:400}),
    Response.json({error:{message:'Invalid field: seed'}},{status:422}),ok({prompt_tokens:18,completion_tokens:4}));
  const {text,record}=await app.NIJANModel.chat(messages,{sampling:{...expected.chat,api_key:'SECRET',model:'Hijack'}});
  assert.equal(text,'Welcome');assert.equal(requests.length,3);
  assert.deepEqual(requests.map(r=>[r.temperature,r.top_p,r.seed,r.presence_penalty]),
    [[1.5,0.8,0,0.5],[1.5,undefined,0,0.5],[1.5,undefined,undefined,0.5]]);
  assert.doesNotMatch(JSON.stringify(requests),/SECRET|Hijack/);
  assert.match(record.transportNote,/seed/);
  assert.equal(record.usageStats.inputTokens,18);assert.equal(record.usageStats.outputTokens,4);
  assert.equal(record.usageStats.cachedInputTokens,undefined);assert.equal(record.usageStats.cacheWriteTokens,undefined);
  answers.push(ok({prompt_tokens:7,prompt_tokens_details:{cached_tokens:3}}));
  const next=await app.NIJANModel.chat(messages);
  assert.equal(next.record.usageStats.cachedInputTokens,3);
  assert.ok(!('seed' in requests.at(-1)) && !('top_p' in requests.at(-1)));
});
