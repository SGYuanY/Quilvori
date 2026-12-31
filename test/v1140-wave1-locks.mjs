import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {setImmediate as settle} from 'node:timers/promises';
import vm from 'node:vm';

const source=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
const load=(env,file)=>vm.runInContext(source(file),env,{filename:file});
const plain=value=>JSON.parse(JSON.stringify(value));
function setup(){
  const commits=[],toasts=[],requests=[],catalog={};
  const state={route:'characters',sel:{character:'0',book:0,entry:'0'}};
  let owner='first';
  const t=(key,vars={})=>key==='sticker.instructions'?'贴纸 '+vars.tags:key;
  const env=vm.createContext({crypto:webcrypto,structuredClone,console,TextEncoder,TextDecoder,AbortController,
    Uint8Array,Uint32Array,URL,atob,btoa,Blob,setTimeout,clearTimeout,Response,ReadableStream,performance,
    fetch:()=>assert.fail('Unexpected network request'),addEventListener(){},
    TAI18n:{t,prefs:{lang:'zh'},add(rows,templates){Object.assign(catalog,rows,templates);}},
    TALibraryDB:{identity:()=>owner,database:()=>({})},
    TAUI:{state,t,esc:value=>String(value ?? ''),toast:message=>toasts.push(message),enhanceSelect(){},
      async commitLibrary(next){state.lib=next;commits.push(next);},renderStage:()=>env.TAEditorCopilotPanel?.sync()},
  });
  for(const file of ['store','formats','text-analysis','context-tools','entry-impact','library-actions','pair-review','authoring-preview',
    'ai-tasks','writing-references','history','prompt-presets','png','st-bundle','st-sync-merge','work-editor-tools'])load(env,'js/'+file+'.js');
  load(env,'src/model/profile-picker.js');
  const lib=state.lib=env.TAStore.emptyLibrary();
  lib.characters=[{id:0,name:'林微',description:'在雾港值守。',first_mes:'潮起。',embeddedBookId:0},
    {id:'1',name:'林微',description:'在山城值守。',embeddedBookId:1}];
  lib.worldBooks=[{id:'0',name:'雾港',entries:[{id:0,comment:'渡口',content:'日出启航。',keys:[]}]},
    {id:1,name:'山城',entries:[{id:'0',comment:'城门',content:'午时开门。',keys:[]}]}];
  env.TAWorkRelations={duplicateNames:()=>new Set(),readers:(data,key)=>data.characters.filter(c=>env.TAStore.sameId(c.embeddedBookId,key))};
  env.TAWorkPage={itemLabel:row=>row.name};
  env.TAUI.charById=id=>env.TAStore.byId(state.lib.characters,id);
  env.NIJANModel={taskLabel:key=>key,editEnvelopeSize:()=>0,listProfiles:()=>['alpha','beta'].map(id=>({id,name:id,ready:true})),
    runTask:async(task,input,options)=>{requests.push({task,input,options});return {summary:'核对完毕。',suggestions:[]};}};
  env.TASystemMessagePanel={clean:value=>value};
  return {env,state,lib,commits,toasts,requests,catalog,replace:next=>{owner='second';state.lib=next;}};
}

// Minimal DOM for running the real panel handlers without an Electron process.
function controls(env){
  const all=[];
  function node(tag){
    const fields=new Map(),el={tag,dataset:{},children:[],classList:{add(){},remove(){}},style:{setProperty(){}},
      addEventListener(key,fn){this['on'+key]=fn;},setAttribute(){},removeAttribute(){},remove(){},focus(){},
      contains:()=>false,closest:()=>null,getAnimations:()=>[],getBoundingClientRect:()=>({top:0}),
      append(...items){for(const child of items){child.parentElement=this;this.children.push(child);}},
      prepend(...items){this.append(...items);},before(item){this.parentElement.append(item);},
      replaceChildren(...items){this.children=[];this.append(...items);},
      querySelectorAll:()=>[],
      querySelector(key){
        if(key==='[data-profile-id]')return this.children.find(child=>Object.hasOwn(child.dataset,'profileId'));
        if(!fields.has(key))fields.set(key,node(key));
        return fields.get(key);
      }};
    all.push(el);return el;
  }
  const main=node('main'),stage=node('stage');
  env.document={createElement:node,querySelector:key=>key==='.main'?main:stage,querySelectorAll:()=>[],
    getElementById:()=>stage,addEventListener(){},removeEventListener(){}};
  env.ResizeObserver=class{observe(){}disconnect(){}};
  env.cancelAnimationFrame=()=>{};
  return {node,stage,find:key=>all.findLast(el=>Object.hasOwn(el.dataset,key))};
}
function copilot(env){
  const {node,find}=controls(env);
  load(env,'src/authoring/editor-copilot-panel.js');
  const open=()=>env.TAEditorCopilotPanel.mount(node('toolbar')).onclick();
  const drawer=()=>find('copilotDrawer');
  const field=key=>drawer().querySelector('[data-copilot-'+key+']');
  const memory=()=>drawer().onchange({target:{checked:true,matches:key=>key==='[data-copilot-memory]'}});
  const click=async key=>{
    const el={dataset:{copilotAction:key==='revise'?key:''},closest:selector=>selector==='button'?el:null,
      matches:selector=>selector==='[data-copilot-'+key+']'};
    drawer().onclick({target:el});await settle();
  };
  return {open,memory,click,field,html:()=>field('body').innerHTML};
}
const digest=toneAndGenre=>({toneAndGenre,lockedFacts:[],rejectedDirections:[],acceptedSummary:[]});

test('Q07 a replacement invalidates an open copilot, even for the same ID and an in-flight response',async()=>{
  const {env,lib,state,replace,requests}=setup(),panel=copilot(env);
  env.TACreationSessions={exportMemoryDigestFor:async()=>digest('旧库共识')};
  panel.open();await panel.memory();
  state.route='home';env.TAEditorCopilotPanel.sync();
  state.route='characters';panel.open();
  assert.match(panel.html(),/data-copilot-memory checked/);
  await panel.click('revise');assert.equal(requests[0].input.sessionMemoryDigest.toneAndGenre,'旧库共识');
  const pending=Promise.withResolvers(),run=env.NIJANModel.runTask;
  let signal;
  env.NIJANModel.runTask=(_task,_input,options)=>{signal=options.signal;return pending.promise;};
  await panel.click('revise');
  const next=structuredClone(lib);Object.assign(next.characters[0],{id:'0',name:'苏岚'});
  replace(next);env.TAEditorCopilotPanel.sync();
  assert.ok(signal.aborted);assert.equal(panel.field('work').textContent,'苏岚');
  pending.resolve({summary:'旧回复',suggestions:[]});await settle();
  assert.doesNotMatch(panel.html(),/data-copilot-memory checked|旧库共识|旧回复/);
  env.NIJANModel.runTask=run;await panel.click('revise');
  assert.equal(requests.at(-1).input.reference.card.name,'苏岚');
  assert.equal(requests.at(-1).input.sessionMemoryDigest,undefined);
});

test('Q07 a late digest cannot transfer into a replacement library before the next render',async()=>{
  const {env,lib,replace,requests}=setup(),panel=copilot(env),pending=Promise.withResolvers();
  env.TACreationSessions={exportMemoryDigestFor:()=>pending.promise};
  panel.open();const read=panel.memory();
  const next=structuredClone(lib);next.characters[0].id='0';replace(next);
  pending.resolve(digest('旧库迟到的共识'));await read;
  assert.doesNotMatch(panel.html(),/data-copilot-memory checked|旧库迟到的共识/);
  await panel.click('revise');
  assert.equal(requests.length,1);assert.equal(requests[0].input.sessionMemoryDigest,undefined);
});

test('Q13 single-suggestion rewrites use the displayed model, including the explicit global default',()=>{
  const {env}=setup(),{node,find}=controls(env);
  const p={profileId:'alpha'},plan={pair:{intent:'revise',cardId:0,bookId:''},operations:[],
    result:{summary:'调整时间。',suggestions:[{title:'启航',advice:'黎明启航。',sources:[]}]}};
  const sent=[],profiles=env.NIJANModel.listProfiles();
  env.TAPairReviewPanel.report(node('review'),plan,(_intent,_plan,_ids,options)=>sent.push(options.profileId),()=>{},false,p);
  find('pairRewrite').onclick();
  const select=find('pairRewriteModel').querySelector('[data-profile-id]'),send=find('pairRewriteSend');
  assert.equal(select.value,'alpha');p.profileId='beta';send.onclick();
  select.value='beta';select.onchange();p.profileId='alpha';send.onclick();
  select.value='';select.onchange();p.profileId='beta';send.onclick();
  assert.deepEqual(sent,['alpha','beta','']);assert.deepEqual(env.NIJANModel.listProfiles(),profiles);
});

test('Q14 checking a namesake card and another book keeps copilot memory, requests and adoption on the editor',async()=>{
  const {env,state,commits}=setup(),panel=copilot(env);
  let source,examined;
  env.NIJANStudio={cardContent:c=>c,bookContent:b=>b};
  env.TATaskActivity={bindReview:(_host,options)=>{source=options.source;return ()=>{};}};
  env.TAFormats.checkConsistency=(_lib,card,book)=>{examined=[card,book];return [];};
  const stage={querySelector:()=>null,prepend(host){this.host=host;}};
  env.TAWorkEditorTools.mountAiBar(stage,'character');
  const find=key=>stage.host.querySelector(key);
  for(const key of ['[data-logic-card]','[data-logic-book]']){
    const control=find(key);control.value='1';control.onchange();
  }
  assert.deepEqual([source().card.id,source().book.id],['1',1]);
  find('[data-ai="persona"]').onclick();
  assert.deepEqual(examined,['1',1]);assert.deepEqual(state.sel,{character:'0',book:0,entry:'0'});
  env.TACreationSessions={exportMemoryDigestFor:async(page,id)=>digest(page+' #'+id)};
  let sent;
  env.NIJANModel.runTask=async(_task,input)=>{
    sent=input;
    return {summary:'交班时间。',suggestions:[{kind:'set',target:'character',id:'0',field:'description',value:'在雾港守夜。',
      sources:[{target:'character',id:'0',field:'description',quote:'在雾港值守。'}]}]};
  };
  panel.open();assert.equal(panel.field('work').textContent,'林微');
  await panel.memory();await panel.click('revise');
  assert.equal(sent.reference.card.id,0);assert.equal(sent.reference.book.id,'0');
  assert.equal(sent.sessionMemoryDigest.toneAndGenre,'character #0');
  await panel.click('apply-checked');
  assert.equal(commits.length,1);
  assert.deepEqual(state.lib.characters.map(c=>c.description),['在雾港守夜。','在山城值守。']);
});

const locked=(target,field)=>error=>{
  assert.equal(error.code,'work-locked');
  assert.match(error.message,/只读锁/);
  assert.ok(error.lockedSkipped.some(item=>item.target===target && item.field===field));
  return true;
};
test('Q15 undo checks the complete batch first, keeps the receipt and rechecks text after unlocking',async()=>{
  for(const target of ['character','entry']){
    const {env,lib,state}=setup(),ai=env.NIJANAI;
    const card=lib.characters[0],book=lib.worldBooks[0];
    const a={target:'character',id:'0',field:'description',quote:'雾港'},b={target:'entry',id:'0',field:'content',quote:'启航'};
    const context={...env.TAPairReview.manuscripts(card,book,null),intent:'revise',instruction:'核对时间。',language:'zh'};
    const plan=ai.proposal(lib,'pair-review',{summary:'核对时间。',suggestions:[
      {title:'值守时间',advice:'同步修订。',sources:[a,b],changes:[{...a,value:'夜间值守。'},{...b,value:'日落启航。'}]},
    ]},context);
    assert.equal(plan.operations.length,2);
    const receipt=ai.commit(lib,plan),adopted=structuredClone({receipt,plan});
    const set=value=>env.TAWorkLocks.set([target==='character'?{owner:state.lib.characters[0],field:'description'}:
      {owner:state.lib.worldBooks[0],entry:state.lib.worldBooks[0].entries[0]}],value);
    await set(true);const before=structuredClone(state.lib);
    const undo=()=>ai.undo(state.lib,receipt,plan);
    assert.throws(undo,locked(target,target==='character'?'description':'content'));
    assert.deepEqual(plain(state.lib),plain(before));assert.deepEqual(plain({receipt,plan}),plain(adopted));
    await set(false);
    const live=state.lib.characters[0];live.description='手动修订。';
    assert.throws(undo,/后续改动/);assert.equal(state.lib.worldBooks[0].entries[0].content,'日落启航。');
    live.description='夜间值守。';undo();
    assert.equal(live.description,'在雾港值守。');assert.equal(state.lib.worldBooks[0].entries[0].content,'日出启航。');
    assert.ok(plan.operations.every(op=>!op.applied));
  }
});

test('Q15 an insertion initially locked by its author differs from a new lock added after adoption',()=>{
  for(const initial of [true,false]){
    const {env,lib}=setup(),ai=env.NIJANAI,book=lib.worldBooks[0];
    const value={id:'1',comment:'灯塔',content:'日落亮灯。',...(initial?{locked:true}:{})};
    const plan={id:'plan',task:'edit',operations:[{key:'add',kind:'add-entry',path:['worldBooks'],id:0,value}]};
    const receipt=ai.commit(lib,plan),entry=book.entries.at(-1),undo=()=>ai.undo(lib,receipt,plan);
    if(!initial){
      entry.locked=true;assert.throws(undo,locked('entry','content'));assert.equal(book.entries.length,2);
      entry.locked=false;
    }
    entry.content='日出熄灯。';assert.throws(undo,/后续改动/);
    entry.content=value.content;undo();assert.equal(book.entries.length,1);
  }
});

test('Q15 temporary locks do not invalidate an unlocked copilot receipt or hide unrelated changes',()=>{
  const {env,lib}=setup(),ai=env.NIJANAI,core=env.TAEditorCopilot;
  const input=core.build(lib,{page:'character',cardId:'0',bookId:0,cardFields:['description'],mode:'auto',
    bookRange:'book',selectedIds:[]},{instruction:'校正时间。',language:'zh'},()=>0).input;
  const set=(target,field,quote,value)=>({kind:'set',target,id:'0',field,value,sources:[{target,id:'0',field,quote}]});
  const plan=ai.proposal(lib,'copilot:revise',{summary:'值守。',suggestions:[
    set('character','description','雾港','夜间值守。'),set('entry','content','启航','日落启航。')]},input);
  const receipt=ai.commit(lib,plan),card=lib.characters[0],entry=lib.worldBooks[0].entries[0];
  card.lockedFields=['description'];entry.locked=true;
  const undo=()=>ai.undo(lib,receipt,plan);
  assert.throws(undo,error=>error.lockedSkipped?.length===2 && /描述.*世界书.*条目/.test(error.message));
  card.lockedFields=[];entry.locked=false;
  card.first_mes='手改开场。';assert.throws(undo,/pair.stale/);
  card.first_mes='潮起。';undo();
  assert.equal(card.description,'在雾港值守。');assert.equal(entry.content,'日出启航。');
});

function workshop(){
  const fixture=setup(),{env,state}=fixture;
  const spec=env.TAStatusBuilder.createLivePreset('rpg');
  const save=(override={},model=spec)=>env.TAStatusLiveEditor.save(state.lib,state.lib.characters[0],
    {spec:model,rule:true,greeting:true,world:true,embed:true,script:true,destination:'post_history_instructions',...override},
    env.TAStatusBuilder.compileStatusBar(model));
  return {...fixture,spec,save};
}
test('Q16 a locked greeting or either prompt cancels the transaction, including migration out of a locked field',async()=>{
  for(const field of ['first_mes','system_prompt','post_history_instructions']){
    const {lib,state,commits,save}=workshop();
    const settings=field==='system_prompt'?{destination:field}:{};
    lib.characters[0].lockedFields=[field];const before=plain(lib);
    await assert.rejects(save(settings),locked('character',field));
    assert.equal(commits.length,0);assert.deepEqual(plain(state.lib),before);
    lib.characters[0].lockedFields=[];await save(settings);
    assert.equal(commits.length,1);assert.equal(state.lib.worldBooks[0].entries.length,2);
    if(field==='first_mes')continue;
    state.lib.characters[0].lockedFields=[field];const applied=plain(state.lib);
    await assert.rejects(save({destination:field==='system_prompt'?'post_history_instructions':'system_prompt'}),locked('character',field));
    assert.deepEqual(plain(state.lib),applied);assert.equal(commits.length,1);
  }
});
test('Q16 the managed rule stays locked across palette changes and updates only after unlocking',async()=>{
  const {lib,state,commits,save,spec}=workshop();
  lib.worldBooks[0].entries=[];
  await save();
  const card=state.lib.characters[0],entry=state.lib.worldBooks[0].entries[0];
  entry.id=0;card.statusBar.worldEntryId='0';entry.locked=true;
  card.lockedFields=['first_mes','system_prompt','post_history_instructions'];
  const skin={...structuredClone(spec),theme:'minimal'};
  await save({},skin);
  assert.equal(commits.length,2);assert.equal(state.lib.worldBooks[0].entries[0],entry);
  assert.equal(state.lib.characters[0].statusBar.spec.theme,'minimal');
  state.lib.characters[0].lockedFields=[];
  const revised=structuredClone(skin);revised.fields.find(row=>row.type==='meter').rule='日落后恢复。';
  const applied=plain(state.lib);
  await assert.rejects(save({},revised),locked('entry','content'));
  assert.equal(commits.length,2);assert.deepEqual(plain(state.lib),applied);
  entry.locked=false;await save({},revised);
  assert.equal(commits.length,3);assert.match(state.lib.worldBooks[0].entries[0].content,/日落后恢复/);
});

async function stickerLibrary(){
  const fixture=setup(),{env,lib,state}=fixture;
  const pack={id:0,mode:'both',name:'雾港',stickers:[
    {name:'joy.png',label:'amusement',dataUrl:'data:image/png;base64,AA=='}]};
  lib.stickerPacks=[pack];lib.characters[0].stickerPackId='0';lib.worldBooks[0].entries=[];
  env.TAWorldEditor={createEntry:()=>({id:0})};
  await env.TAWorkEditorTools.linkStickers(pack,lib.characters[0],lib.worldBooks[0]);
  const card=state.lib.characters[0],book=state.lib.worldBooks[0],entry=book.entries[0];
  entry.locked=true;
  return {...fixture,card,book,entry,pack,tools:env.TAWorkEditorTools};
}
test('Q17 a sticker relink blocks both the rule and the script while allowing a no-op',async()=>{
  const {state,commits,card,book,entry,pack,tools}=await stickerLibrary();
  Object.assign(entry.workSource,{characterId:'0',stickerPackId:'0',bookId:0});
  Object.assign(state.lib.regexScripts[0].workSource,{...entry.workSource,entryIds:['0']});
  const update=()=>tools.linkStickers(pack,card,book);
  await update();assert.equal(commits.length,1);
  pack.stickers[0].label='joy';const before=plain(state.lib);
  await assert.rejects(update(),locked('entry','content'));
  assert.equal(commits.length,1);assert.deepEqual(plain(state.lib),before);
  entry.locked=false;await update();
  assert.equal(commits.length,2);assert.match(state.lib.worldBooks[0].entries[0].content,/joy/);
  assert.deepEqual(plain(state.lib.regexScripts[0].workSource.entryIds),[0]);
  assert.equal(state.lib.regexScripts[0].workSource.bookId,book.id);
  assert.match(state.lib.regexScripts[0].replaceString,/joy\.png/);
});

test('Q17 switching to sprites restores the mode control and writes no book if one rule is locked',async()=>{
  const {env,state,commits,toasts,card,entry,pack,tools}=await stickerLibrary();
  state.lib.worldBooks[1].entries.push({...structuredClone(entry),id:'1',locked:false,workSource:{...entry.workSource,bookId:'1'}});
  const {node}=controls(env),stage=node('stage'),host=stage.querySelector('#sticker-host');
  tools.mountSticker(stage,card);
  const mode=host.querySelector('#pack-mode'),change=async()=>{mode.value='sprites';await mode.onchange({target:mode});};
  const before=plain(state.lib);
  await change();assert.equal(mode.value,'both');assert.match(toasts.at(-1),/只读锁.*条目 #0/);
  assert.deepEqual(plain(state.lib),before);assert.equal(commits.length,1);
  entry.locked=false;await change();
  assert.equal(state.lib.stickerPacks[0].mode,'sprites');assert.equal(state.lib.worldBooks[0].entries[0].enabled,false);
  assert.equal(state.lib.worldBooks[1].entries[1].enabled,false);
  const paused=state.lib.worldBooks[0].entries[0];paused.locked=true;
  await assert.rejects(tools.linkStickers({...pack,mode:'both'},null,null,{library:state.lib,changeMode:true}),locked('entry','enabled'));
  assert.equal(paused.enabled,false);
});

test('Q17 replacement rechecks locks and commits exactly the previewed content, image and script after unlocking',async()=>{
  const {env,state,entry,pack,commits}=await stickerLibrary();
  load(env,'js/image-studio.js');
  const engine=env.TAImageExpressions,plan=engine.plan(['joy'],pack,'replace');
  const inspect=()=>engine.packImpact(state.lib,pack,plan);
  const before=plain(state.lib),blocked=inspect();
  assert.equal(blocked.blocked,true);assert.equal(blocked.updates.length,0);
  assert.deepEqual(plain(blocked.lockedSkipped.map(item=>[item.bookId,item.id])),[['0',0]]);
  assert.throws(()=>engine.applyRules(state.lib,blocked),locked('entry','content'));
  assert.deepEqual(plain(state.lib),before);
  entry.locked=false;const impact=inspect();
  assert.equal(impact.blocked,false);assert.equal(impact.updates.length,1);
  const [update]=impact.updates;
  assert.match(update.content,/joy/);assert.match(update.replaceString,/joy\.png/);
  entry.locked=true;
  assert.throws(()=>engine.applyRules(state.lib,impact),locked('entry','content'));
  assert.deepEqual(plain(state.lib),before);assert.equal(commits.length,1);
  entry.locked=false;
  const image={dataUrl:'data:image/png;base64,AQ=='},stickers=engine.stickersFor(pack,plan,[image]);
  const next=engine.applyRules({...state.lib,stickerPacks:[{...pack,stickers}]},impact);
  await env.TAHistory.commitWorks(next,[['worldBooks',state.lib.worldBooks[0]],['regexScripts',state.lib.regexScripts[0]]],
    {reason:'采纳所选表情',recordChanges:true,historyRequired:true});
  assert.equal(commits.length,2);
  assert.deepEqual(plain(state.lib.stickerPacks[0].stickers),[{...image,name:'joy.png',label:'joy'}]);
  assert.deepEqual(plain(state.lib.worldBooks[0].entries),[{...plain(entry),content:update.content}]);
  assert.deepEqual(plain(state.lib.regexScripts),[{...before.regexScripts[0],findRegex:update.findRegex,replaceString:update.replaceString}]);
});

test('Q18 repeated verbatim text is counted per field and per greeting including literals and missing copies',()=>{
  const {env,lib}=setup(),sources=env.TAWritingSourceSession,ai=env.NIJANAI;
  const body='从不回头。',token='[[QV_PIN:1]]',card=lib.characters[0];
  const writingSelections=[{id:0,name:'雾港.txt',edition:'a',note:'',priority:'verbatim',use:'facts',
    parts:[{key:'one',label:'段落',text:body}]}];
  card.description='离开时'+body+'朝前走，'+body;
  const context={targets:[{target:'character',id:'0',fields:['description'],value:card}]};
  const masked=sources.maskPins(context,writingSelections).targets[0].value.description;
  assert.equal(masked,'离开时'+token+'朝前走，'+token);
  const propose=description=>{
    const plan=ai.proposal(lib,'edit',{changes:[{target:'character',id:0,fields:{description}}]},context);
    sources.restoreEdits(plan.operations,{writingSelections});return plan;
  };
  for(const output of [token,'完全省略。',token.repeat(3),body.repeat(3),token+body+token])
    assert.throws(()=>propose(output),/writing.invalidSelection/);
  assert.equal(propose(token+body).operations[0].after,body.repeat(2));
  const proposal=propose(masked.replace('离开','启航'));
  ai.commit(lib,proposal);assert.equal(card.description,'启航时'+body+'朝前走，'+body);
  const restore=(before,after)=>{
    const op={kind:'set',before,after};sources.restoreEdits([op],{writingSelections});return op.after;
  };
  assert.equal(restore(body,'单处'+token),'单处'+body);
  assert.equal(restore(body,'原文'),'原文\n\n'+body);
  assert.deepEqual(plain(restore([body,body],[token,token])),[body,body]);
  assert.deepEqual(plain(restore(['原序',body.repeat(2),'尾声'],['新序',token.repeat(2),'尾声'])),['新序',body.repeat(2),'尾声']);
  assert.throws(()=>restore([body,body],[token+token,'无']),/writing.invalidSelection/);
  assert.throws(()=>restore([body,body],[token]),/writing.invalidSelection/);
  for(const value of [false,0,null]){
    assert.equal(restore(true,value),value);
    assert.throws(()=>restore(body.repeat(2),value),/writing.invalidSelection/);
  }
  writingSelections[0].parts[0].text='1';
  assert.equal(restore('11',token.repeat(2)),'11');
  writingSelections[0].parts[0].text='字面 '+token+' 和 $&。';
  const literal=writingSelections[0].parts[0].text;
  assert.equal(restore(literal.repeat(2),literal+token),literal.repeat(2));
});

test('Q15–Q17 the transaction warning ships in all six locales',()=>{
  const {catalog}=setup(),phrase=catalog['只读锁已开启，本次未作改动。请先解锁。'];
  assert.ok(phrase);
  assert.deepEqual(Object.keys(phrase).sort(),['en','ja','ko','ru','th','zh']);
  for(const text of Object.values(phrase)){assert.ok(text.trim());assert.doesNotMatch(text,/\{\w+\}/);}
});
