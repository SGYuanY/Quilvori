import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
const t=key=>key;
function fixture(...extra){
  const env=vm.createContext({structuredClone,crypto,TextEncoder,TextDecoder,Uint8Array,Blob,atob,btoa});
  for(const name of ['formats','store','library-actions','entry-impact','text-analysis','authoring-preview','ai-tasks',...extra])
    vm.runInContext(source('js/'+name+'.js'),env,{filename:name});
  const state={lib:env.TAStore.emptyLibrary()};
  env.TAUI={state,t,toast:message=>assert.fail(message)};
  env.TAHistory={commitWorks:async next=>{state.lib=next;}};
  return env;
}
function legacy(builder,spec){
  return {...builder.compileStatusBar(spec).regexScript,findRegex:builder.legacyFindRegex(spec),runOnEdit:false,id:0};
}

async function reopen(withBook,previous=true){
  const env=fixture('record-edits','library-db','prompt-presets','png','st-sync-merge','st-bundle','st-pack');
  const {TAStatusBuilder:builder,NIJANAI:ai,TACreationSessions:sessions,TAUI:{state:{lib}}}=env;
  const plan=(kind,result)=>({...ai.proposal(lib,'create:'+kind,result),batchId:0,result});
  const spec=builder.createLivePreset('rpg'),status=plan('status',{status:spec});
  if(previous)status.operations[0].value=legacy(builder,spec);
  else status.operations[0].value.id=0;
  ai.commit(lib,status);
  const plans=[plan('character',{character:{name:'林微',first_mes:'抵达雾港。'}}),status];
  plans[0].operations[0].value.id='0';
  if(withBook)plans.push(plan('world',{world:{name:'雾港',entries:[{comment:'码头',content:'日出启航。',keys:['海岸']}]}}));
  const saved=await sessions.save(sessions.create({status:'draft_ready',boundWorks:{statusId:'0'},
    drafts:{plans,creationBatchId:'0'}}));
  const opened=await sessions.reopen(saved.id,lib);
  assert.equal(opened.status,lib.regexScripts[0]);
  env.project={...opened.session.drafts,project:opened.session};
  return env;
}

test('R03 a reopened legacy status remains bound through export, local sync and adoption',async()=>{
  for(const withBook of [false,true]){
    const env=await reopen(withBook),{TAUI:ui,TAStPack:pack,project:s}=env;
    const before=structuredClone(ui.state.lib),old=before.regexScripts[0];
    const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64');
    env.TACharacterEditor={makeCardPng:(card,book)=>env.TAPng.embedChara(pixel,JSON.stringify(env.TAFormats.characterToCard(card,book)))};
    let exported,synced;
    ui.downloadBlob=async(name,blob)=>{exported=pack.parse(await blob.text());};
    ui.showExport=()=>{};
    env.TAStSyncPanel={open:assets=>{synced=pack.create(assets);}};
    env.TAStudioDrafts={onAdopt(){},isWork:()=>false};
    // Use the same handlers as the two transfer buttons and the adoption button.
    const studio=vm.runInContext('(function(root){const studioSession={},data=()=>root.project,UI=()=>root.TAUI,'+
      'lib=()=>UI().state.lib,AI=()=>root.NIJANAI,lockDraftForm=()=>()=>{},trackSelection=()=>{},'+
      'status=()=>{},persist=()=>{},refresh=()=>{};\n'+source('src/studio/create.js')+
      '\nreturn {transferBundle,adoptBundle};})(globalThis)',env);
    await studio.transferBundle({dataset:{stPack:'0'},hasAttribute:()=>false});
    await studio.transferBundle({dataset:{bundleSync:'0'},hasAttribute:key=>key==='data-bundle-sync'});
    for(const result of [exported,synced]){
      const card=pack.cardData(pack.bytes(result.character)).data;
      assert.equal(result.worldBooks?.length ?? 0,Number(withBook));
      assert.equal(result.regexScripts.length,1);
      assert.equal(card.extensions.regex_scripts.length,1);
      for(const script of [result.regexScripts[0],card.extensions.regex_scripts[0]])
        assert.deepEqual([script.id,script.findRegex,script.runOnEdit],[0,old.findRegex,false]);
    }
    assert.deepEqual(structuredClone(ui.state.lib),before);
    if(withBook){
      await studio.adoptBundle('0');
      const {characters:[card],regexScripts}=ui.state.lib;
      assert.equal(s.project.status,'adopted');
      assert.equal(s.project.boundWorks.characterId,'0');
      assert.equal(s.project.boundWorks.statusId,0);
      assert.equal(card.statusBar.scriptId,0);
      assert.equal(card.stMetadata.extensions.regex_scripts[0].findRegex,old.findRegex);
      assert.deepEqual(structuredClone(regexScripts),[old]);
    }
  }
});

test('R03 both compiler generations reject hand edits, mixed flags and scripts owned by another card',async()=>{
  for(const previous of [false,true]){
    const env=await reopen(true,previous),{TACreationBundle:bundle,TAUI:{state:{lib}},project:{plans,project}}=env;
    const blocked=async pattern=>{
      const before=structuredClone(lib);
      await assert.rejects(bundle.prepareForAdoption(lib,plans,0,t,project.boundWorks),pattern);
      await assert.rejects(bundle.transfer(lib,plans,0,t),pattern);
      assert.deepEqual(structuredClone(lib),before);
    };
    const original=lib.regexScripts[0];
    const {next}=await bundle.prepareForAdoption(lib,plans,0,t,project.boundWorks);
    assert.equal(next.characters[0].statusBar.scriptId,0);
    const changes={scriptName:'手改',findRegex:'/手改/g',replaceString:'手改',trimStrings:['x'],placement:[1],
      disabled:true,markdownOnly:false,promptOnly:true,runOnEdit:!original.runOnEdit,substituteRegex:1,minDepth:1,maxDepth:1};
    for(const [key,value] of Object.entries(changes)){
      lib.regexScripts[0]={...original,[key]:value};
      await blocked(/原稿/);
    }
    lib.regexScripts[0]=original;
    lib.characters.push({id:1,name:'苏岚',statusBar:{version:1,scriptId:'0'}});
    await blocked(/脚本/);
  }
});

async function upgrade(world=false){
  const env=fixture('pair-review'),{TAStatusBuilder:builder,TAStatusLiveEditor:editor,TAWorkLocks:locks,TAUI:{state}}=env;
  const {lib}=state,spec=builder.createLivePreset('rpg'),script=legacy(builder,spec);
  const card={id:0,name:'林微',first_mes:'抵达雾港。',statusBar:{version:1,spec,scriptId:'0',written:{}},
    stMetadata:{extensions:{regex_scripts:[{...script,id:'0'}]}}};
  if(world){
    card.embeddedBookId='0';
    lib.worldBooks.push({id:0,name:'雾港',entries:[]});
  }
  lib.characters.push(card);
  lib.regexScripts.push(script);
  const before=structuredClone(lib);
  const {receipt}=await editor.save(lib,card,{...editor.load(lib,card),world},builder.compileStatusBar(spec));
  assert.equal(state.lib.regexScripts[0].runOnEdit,true);
  assert.notEqual(state.lib.regexScripts[0].findRegex,script.findRegex);
  const lock=(on,entry=false)=>locks.set([entry?{owner:state.lib.worldBooks[0],entry:state.lib.worldBooks[0].entries[0]}
    :{owner:state.lib.characters[0],field:'first_mes'}],on);
  return {state,before,lock,undo:()=>editor.undo(state.lib,receipt)};
}

test('R04 locking and unlocking a field or entry does not invalidate the original upgrade receipt',async()=>{
  for(const world of [false,true]){
    const {state,before,lock,undo}=await upgrade(world);
    assert.equal(Object.hasOwn(before.characters[0],'lockedFields'),false);
    await lock(true);await lock(false);
    assert.equal(state.lib.characters[0].lockedFields.length,0);
    if(world){
      await lock(true,true);await lock(false,true);
      assert.equal(state.lib.worldBooks[0].entries[0].locked,false);
    }
    await undo();
    assert.deepEqual(structuredClone(state.lib),before);
  }
});

test('R04 live locks, edited text, edited scripts and new references prevent undo atomically',async()=>{
  for(const change of [
    ({lock})=>lock(true),({lock})=>lock(true,true),
    ({state})=>{state.lib.characters[0].first_mes+='手改';},
    ({state})=>{state.lib.worldBooks[0].entries[0].content+='手改';},
    ({state})=>{state.lib.regexScripts[0].runOnEdit=false;},
    ({state})=>{state.lib.characters.push({id:'1',name:'苏岚',statusBar:{scriptId:'0'}});},
  ]){
    const context=await upgrade(true);
    await change(context);
    const edited=structuredClone(context.state.lib);
    await assert.rejects(context.undo(),/改动|脚本/);
    assert.deepEqual(structuredClone(context.state.lib),edited);
  }
});

test('R10 inline HTML defaults to display on the latest assistant message unless the model specifies flags',()=>{
  const env=fixture(),{NIJANAI:ai,TAFormats:formats}=env;
  // Exercise the playtest's actual private filter without adding a production API.
  const applies=vm.runInContext(source('src/creation/playtest-panel.js').replace('})(globalThis);','return applies;})(globalThis);'),env);
  function adopt(replaceString,options={}){
    const lib=env.TAStore.emptyLibrary();
    const regex={scriptName:'港口',findRegex:'/(港口)/g',replaceString,...options};
    ai.commit(lib,ai.proposal(lib,'create:regex',{regex}));
    const [saved]=lib.regexScripts;
    return [saved.markdownOnly,saved.promptOnly,saved.runOnEdit,applies(saved,'assistant',0)];
  }
  const html='<strong style="color:blue">$1</strong>';
  assert.equal(formats.createRegexEngine(t).regexTrial('/(港口)/g','港口',html).replaced,html.replace('$1','港口'));
  assert.deepEqual(adopt(html),[true,false,true,true]);
  for(const tag of 'strong em b i u s code pre blockquote ul ol li hr br mark small sub sup kbd font center ruby rt rp img svg'.split(' '))
    assert.deepEqual(adopt('<'+tag+' class="title">$1</'+tag+'>'),[true,false,true,true],tag);
  assert.deepEqual(adopt('<BR/>',{runOnEdit:false}),[true,false,false,true]);
  assert.deepEqual(adopt(html,{markdownOnly:false}),[false,false,true,false]);
  assert.deepEqual(adopt(html,{promptOnly:true}),[false,true,true,false]);
  for(const text of ['<stronger>','<b-note>','<status>','&lt;em&gt;','$1'])
    assert.deepEqual(adopt(text),[false,false,true,false],text);
});

test('R11 the live editor consumes padded meter and text rows once, preserving a single renderable reading',()=>{
  const {TAStatusBuilder:builder,TAStatusLive:live,TAFormats:formats}=fixture();
  const spec=builder.createLivePreset('rpg');
  spec.fields=[spec.fields[1],spec.fields[3]];
  const {findRegex,replaceString}=builder.compileStatusBar(spec).regexScript;
  const trial=text=>formats.createRegexEngine(t).regexTrial(findRegex,text,replaceString);
  for(const rows of [
    ['生命 [0..100] ： 40/100','当前状态: 探索中'],
    ['生命\t[0..100] \t:\t40','当前状态 \t：\t探索中  '],
    ['生命[0..100]：40/100','当前状态 :探索中'],
  ]){
    const text=['雾港。','<status>',...rows,'</status>','继续。'].join('\n');
    assert.equal(trial(text).matches.length,1);
    const parsed=live.parseStatusBlock(text,spec);
    assert.deepEqual([parsed.values.生命,parsed.values.当前状态,parsed.warnings.length],[40,'探索中',0]);
    const next=live.applyStatusOverride(text,spec,{生命:41});
    assert.equal(next,'雾港。\n<status>\n生命 [0..100]: 41/100\n当前状态: 探索中\n</status>\n继续。');
    assert.equal(trial(next).matches.length,1);
    assert.equal(live.parseStatusBlock(next,spec).values.生命,41);
  }
});

test('R11 padding does not merge prefix labels, discard authored spaces or consume unknown lines',()=>{
  const {TAStatusBuilder:builder,TAStatusLive:live}=fixture();
  const spec=builder.createLivePreset('rpg');
  spec.fields=[{type:'text',label:'地点',value:'  北岸  '},{type:'text',label:'地点: 区域',value:'南岸'},spec.fields[1]];
  const text='<status>\n地点 ：   北岸  \n地点: 区域\t:\t雾港\n生命 \t[0..100] ： 40/100\n</status>';
  const parsed=live.parseStatusBlock(text,spec);
  assert.deepEqual({...parsed.values},{地点:'  北岸  ','地点: 区域':'雾港',生命:40});
  assert.equal(parsed.warnings.length,0);
  const partial=text.replace('地点 ：   北岸  ','地点名称 ：  云岸  ');
  const read=live.parseStatusBlock(partial,spec);
  assert.deepEqual(Array.from(read.warnings,w=>[w.code,w.key]),[['missing_field','地点']]);
  const updated=live.applyStatusOverride(partial,spec,{生命:41});
  assert.ok(updated.includes('地点名称 ：  云岸  \n地点: 区域\t:\t雾港\n生命 [0..100]: 41/100\n'));
  assert.equal(live.parseStatusBlock(text.replace('0..100','0..99'),spec).warnings[0].code,'invalid_number');
});
