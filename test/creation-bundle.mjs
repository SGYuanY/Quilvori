import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import {webcrypto} from 'node:crypto';

const env=vm.createContext({structuredClone,crypto:webcrypto,TextEncoder,TextDecoder,console});
for(const name of ['formats','store','library-actions','entry-impact','text-analysis','authoring-preview','ai-tasks','creation']){
  vm.runInContext(readFileSync(new URL('../js/'+name+'.js',import.meta.url),'utf8'),env,{filename:name});
}
const {TAStatusAI:design,TAStatusBuilder:builder,NIJANAI:ai,TAStore:store,TACreationBundle:bundle}=env;
const plain=value=>JSON.parse(JSON.stringify(value));
const example=()=>structuredClone(design.example);
test('status tasks require a closed schema before deterministic compilation',()=>{
  for(const task of ['create:status','status:design']){
    assert.match(ai.prompt(task,{}),/accentColor/);
    for(const theme of Object.keys(builder.themes)){
      const spec=example();spec.status.theme=theme;spec.status.title='守夜 🌙';
      const checked=ai.validate(task,spec);
      assert.equal(checked.status.theme,theme);
      assert.match(builder.compileStatusBar(checked.status).sampleRendered,/守夜 🌙/u);
    }
    for(const invalid of [
      s=>s.extra=1,s=>s.status.findRegex='x',s=>s.status.fields[0].replaceString='x',
      s=>s.status.tagName='script',s=>s.status.tagName='bad tag',s=>s.status.theme='toString',
      s=>s.status.motion='moving',s=>s.status.layout='grid',s=>s.status.ornament=false,s=>delete s.status.motion,
      s=>s.status.accentColor='#fff',s=>s.status.accentColor='#000000\n',s=>s.status.accentColor='#123456; padding:0',
      s=>s.status.fields=[],s=>s.status.fields=Array(17).fill(s.status.fields[0]),
      s=>s.status.fields[0].type='html',s=>s.status.fields[0].value='<b>markup</b>',
      s=>s.status.fields[0].max=2,s=>s.status.fields[0].label='x'.repeat(65),s=>s.status.fields[0].value='\ud800',
      s=>s.status.fields[0].value='a\nb',s=>s.status.fields[0].label='\ufffd',s=>s.status.fields[1].min=null,
      s=>s.status.fields[1].value='10',s=>s.status.fields[1].value=101,s=>s.status.fields[1].max=0,
    ]){
      const spec=example();invalid(spec);assert.throws(()=>ai.validate(task,spec),/status|\$/);
    }
  }
});

function plan(lib,kind,result){
  return {...ai.proposal(lib,'create:'+kind,result),batchId:'same',result};
}
function kit(lib){
  const plans=[
    plan(lib,'character',{character:{name:'Mira',description:'Keeper',first_mes:'Hello',post_history_instructions:'Keep watch.'}}),
    plan(lib,'world',{world:{name:'Tides',entries:[{comment:'Pier',content:'At dawn.',keys:['pier']}]}}),
    plan(lib,'status',example()),
    plan(lib,'regex',{regex:{scriptName:example().status.title,findRegex:'/bell/g',replaceString:'ring'}}),
    plan(lib,'quick',{quick:{name:'Buttons',replies:[{label:'Listen',message:'Listen.'}]}}),
  ];
  for(const [i,id] of [0,'0',0,'ordinary',0].entries())plans[i].operations[0].value.id=id;
  Object.assign(plans[0].operations[0].value,{stMetadata:{header:{custom:0},extra:{future:[1]},extensions:{vendor:{x:0},regex_scripts:[{id:'old',extra:'keep'}]}}});
  plans[0].locked=true;
  return plans;
}
test('inline status edits recompile the same script and preserve its identity',()=>{
  const lib=store.emptyLibrary(),original=plan(lib,'status',example()),result=example();
  original.operations[0].value.id=0;
  result.status.theme='gothic';result.status.fields.push({type:'fold',label:'Bag',value:'Map'});
  const updated=env.NIJANCreation.editDraft(lib,original,result);
  assert.equal(updated.operations[0].key,original.operations[0].key);
  assert.equal(updated.operations[0].value.id,0);
  assert.equal(updated.operations[0].value.replaceString,builder.compileStatusBar(result.status).regexScript.replaceString);
  assert.match(updated.operations[0].value.findRegex,/Bag/);
  assert.equal(original.result.status.theme,'aurora');
  result.status.motion='external';assert.throws(()=>env.NIJANCreation.editDraft(lib,original,result));
});
test('a live status kit retains its schema, written text and exact undo for new and previously adopted cards',()=>{
  for(const alreadySaved of [false,true]){
    const lib=store.emptyLibrary(),plans=kit(lib);
    const spec=builder.createLivePreset('romance');
    const meter=spec.fields.find(f=>f.type==='meter'),state=spec.fields.find(f=>f.type==='enum');
    meter.value=0;meter.stepLimit=1.25;meter.rule='Change only after a promise.';
    state.options.push('Waiting');state.value='Waiting';
    plans[2]=env.NIJANCreation.editDraft(lib,plans[2],{status:spec});
    assert.equal(plans[2].operations[0].value.id,0);
    if(alreadySaved)ai.commit(lib,plans[0]);
    const before=plain(lib),drafts=plain(plans),{next,receipt}=bundle.prepare(lib,plans,'same',s=>s);
    const [card]=next.characters,[book]=next.worldBooks,compiled=builder.compileStatusBar(spec);
    assert.deepEqual(plain(card.statusBar),{version:1,spec:plain(spec),scriptId:0,bookId:'0',destination:'post_history_instructions',
      writeWorldEntry:false,written:{first_mes:compiled.greetingBlock,post_history_instructions:compiled.promptRule}});
    assert.equal(card.first_mes,'Hello\n\n'+compiled.greetingBlock);
    assert.equal(card.post_history_instructions,'Keep watch.\n\n'+compiled.promptRule);
    assert.equal(card.post_history_instructions.split(meter.rule).length,2);
    assert.ok(compiled.rules.includes('Waiting') && compiled.rules.includes('±1.25'));
    assert.equal(book.entries.length,1,'the reviewed book stays unchanged when rules are written in the card prompt');
    assert.equal(store.byId(card.stMetadata.extensions.regex_scripts,'0').findRegex,compiled.regexScript.findRegex);
    assert.deepEqual(plain(receipt.bundle.status),plain(spec));
    assert.deepEqual(plain(plans),drafts);
    assert.deepEqual(plain(lib),before);
    const changed=structuredClone(next);
    changed.characters[0].statusBar.spec.fields[0].rule='An author revision';
    assert.throws(()=>ai.undo(changed,receipt));
    ai.undo(next,receipt);
    assert.deepEqual(plain(next),before);
  }
});

test('undoing a status kit checks surviving card references, including legacy aliases of script zero',()=>{
  for(const alreadySaved of [false,true]){
    const lib=store.emptyLibrary(),[card,,status,regex]=kit(lib);
    const live=env.NIJANCreation.editDraft(lib,status,{status:builder.createLivePreset('romance')});
    if(alreadySaved)ai.commit(lib,card);
    const {next,receipt}=bundle.prepare(lib,alreadySaved?[card,live,regex]:[card,live],'same',s=>s);
    assert.equal(next.characters[0].statusBar.scriptId,0);
    const copy=structuredClone(next.characters[0]);copy.id='duplicate';copy.statusBar.scriptId='0';
    next.characters.push(copy);
    const before=plain(next);
    assert.throws(()=>ai.undo(next,receipt),{code:'work-in-use'});
    assert.deepEqual(plain(next),before,'no part of a referenced kit may be removed');
    next.characters.pop();ai.undo(next,receipt);
    assert.deepEqual(plain(next),plain(lib));
  }
});

test('a fenced illustration in a creation draft does not suppress a real live greeting or prompt',()=>{
  const lib=store.emptyLibrary(),plans=kit(lib);
  const spec=builder.createLivePreset('rpg');
  plans[2]=env.NIJANCreation.editDraft(lib,plans[2],{status:spec});
  const {greetingBlock,promptRule}=builder.compileStatusBar(spec);
  const card=plans[0].operations[0].value;
  card.first_mes='Example\n~~~\n\n'+greetingBlock+'\n\n~~~';
  card.post_history_instructions='Notes\n~~~txt\n\n'+promptRule+'\n\nAn unfinished example';
  const {next,receipt}=bundle.prepare(lib,plans,'same',s=>s);
  const [saved]=next.characters;
  assert.equal(saved.first_mes,card.first_mes+'\n\n'+greetingBlock);
  assert.equal(saved.post_history_instructions,card.post_history_instructions+'\n\n~~~\n\n'+promptRule);
  const parsed=env.TAStatusLive.parseStatusBlock(saved.first_mes,spec);
  assert.equal(parsed.count,1);assert.equal(parsed.warnings.length,0);
  ai.undo(next,receipt);assert.deepEqual(plain(next),plain(lib));
});

test('A08 adopting the remainder of a kit replaces only verified workshop outputs and undoes the migration as one operation',async()=>{
  const lib=store.emptyLibrary(),[character,world,status,,quick]=kit(lib),t=key=>key;
  const plans=[character,world,env.NIJANCreation.editDraft(lib,status,{status:builder.createLivePreset('rpg')}),quick];
  ai.commit(lib,character);ai.commit(lib,world);
  const card=lib.characters[0];card.embeddedBookId=0;card.system_prompt='Handwritten direction.';
  const state={lib},prior=builder.createLivePreset('romance');
  const compiled=builder.compileStatusBar(prior);
  env.TAUI={state,t};
  env.TAHistory={commitWorks:async next=>{state.lib=next;}};
  try{
    await env.TAStatusLiveEditor.save(lib,card,{spec:prior,rule:true,greeting:true,script:true,embed:true,world:true,
      destination:'system_prompt'},compiled);
    const installed=state.lib,old=installed.characters[0],previous=old.statusBar.scriptId;
    old.stMetadata.extensions.regex_scripts[1].future={flag:false};
    const before=plain(installed),drafts=plain(plans);
    let choice='cancel',offered;
    env.TAUI.ask=async ({actions})=>{offered=actions.map(action=>action.id);return choice;};
    const propose=()=>bundle.prepareForAdoption(state.lib,plans,'same',t);
    assert.equal(await propose(),null);
    assert.deepEqual(plain(offered),['cancel','keep','migrate']);
    choice='migrate';
    const {next,receipt}=await propose(),updated=next.characters[0],bar=updated.statusBar;
    const incoming=builder.compileStatusBar(plans[2].result.status);
    assert.equal(updated.system_prompt,'Handwritten direction.');
    assert.equal(updated.first_mes,'Hello\n\n'+incoming.greetingBlock);
    assert.equal(updated.post_history_instructions,'Keep watch.\n\n'+incoming.promptRule);
    assert.equal(bar.scriptId,0);assert.equal(bar.worldEntryId,old.statusBar.worldEntryId);
    assert.equal(store.byId(next.worldBooks[0].entries,bar.worldEntryId).content,incoming.worldEntry.content);
    assert.equal(store.byId(next.regexScripts,previous).disabled,true);
    assert.equal(store.byId(next.regexScripts,'0').disabled,false);
    assert.deepEqual(plain(updated.stMetadata.extensions.regex_scripts.map(s=>s.id)),['old',0]);
    assert.deepEqual(plain(updated.stMetadata.extensions.regex_scripts[1].future),{flag:false});
    assert.deepEqual(plain(installed),before);assert.deepEqual(plain(plans),drafts);
    ai.undo(next,receipt);assert.deepEqual(plain(next),before);
    for(const edit of [
      lib=>{lib.characters[0].first_mes+=' (hand edit)';},
      lib=>{lib.characters[0].stMetadata.extensions.regex_scripts[1].findRegex='/manual/';},
      lib=>{lib.regexScripts[0].replaceString='Manual script';},
      lib=>{lib.worldBooks[0].entries.at(-1).content='Manual rule';},
    ]){
      state.lib=structuredClone(before);edit(state.lib);
      const hand=plain(state.lib);
      choice='migrate';assert.equal(await propose(),null);
      assert.deepEqual(plain(offered),['cancel','keep']);
      choice='keep';
      const kept=await propose();
      assert.deepEqual(plain(kept.next.characters),hand.characters);
      assert.deepEqual(plain(kept.next.worldBooks),hand.worldBooks);
      assert.equal(store.byId(kept.next.regexScripts,0).disabled,true);
      ai.undo(kept.next,kept.receipt);assert.deepEqual(plain(kept.next),hand);
    }
    state.lib=structuredClone(before);
    env.TAUI.ask=async()=>{state.lib.characters[0].first_mes='Late edit';return 'migrate';};
    await assert.rejects(propose(),/资料库/);
    assert.equal(state.lib.characters[0].first_mes,'Late edit');
  }finally{delete env.TAUI;delete env.TAHistory;}
});

test('one kit receipt binds zero IDs, preserves opaque data and undoes only that batch',()=>{
  const lib=store.emptyLibrary(),plans=kit(lib),unrelated=plan(lib,'regex',{regex:{scriptName:'Other',findRegex:'x',replaceString:'y'}});
  unrelated.batchId='other';plans.push(unrelated);
  const before=plain(plans),{next,receipt,draftWorks}=bundle.prepare(lib,plans,'same',s=>s);
  const [card]=next.characters,[book]=next.worldBooks,[quick]=next.quickReplySets;
  const compiled=builder.compileStatusBar(plans[2].result.status);
  assert.equal(card.embeddedBookId,'0');assert.equal(book.id,'0');assert.equal(card.id,0);
  assert.equal(card.first_mes,'Hello\n\n'+compiled.greetingBlock);assert.equal(card.post_history_instructions,'Keep watch.\n\n'+compiled.promptRule);
  assert.deepEqual(plain(card.stMetadata.extensions.regex_scripts.map(s=>s.id)),['old',0,'ordinary']);
  assert.deepEqual(plain(next.regexScripts.map(s=>s.id)),[0,'ordinary']);
  assert.deepEqual(plain(card.stMetadata.extensions.vendor),{x:0});
  assert.deepEqual(plain(card.stMetadata.extra),{future:[1]});
  assert.deepEqual(plain(card.stMetadata.header),{custom:0});
  assert.equal(quick.workSource.characterId,0);assert.equal(quick.workSource.bookId,'0');
  assert.equal(draftWorks.length,4);assert.equal(draftWorks[0][1].first_mes,'Hello');
  assert.deepEqual(plain(plans),before);assert.deepEqual(plain(receipt.bundle.plans),before.slice(0,5));
  assert.equal(lib.characters.length,0);
  const changed=structuredClone(next);changed.characters[0].name='Later edit';assert.throws(()=>ai.undo(changed,receipt));
  ai.undo(next,receipt);assert.deepEqual(plain(next),plain(lib));
});
test('binding a previously adopted card snapshots it and excludes skipped and foreign drafts',()=>{
  const lib=store.emptyLibrary(),plans=kit(lib),card=plans[0].operations[0];
  ai.commit(lib,plans[0]);plans[3].operations[0].rejected=true;
  const {next,receipt,targets}=bundle.prepare(lib,plans,'same',s=>s);
  assert.equal(next.regexScripts.length,1);assert.equal(next.characters.length,1);
  assert.equal(targets[0][1].id,card.value.id);
  ai.undo(next,receipt);assert.deepEqual(plain(next),plain(lib));
});
test('older regex drafts expose their editable fields and retain opaque script options',()=>{
  const lib=store.emptyLibrary(),draft=plan(lib,'regex',{regex:{scriptName:'Bell',findRegex:'bell',replaceString:'ring'}});
  const saved=draft.operations[0].value;saved.id=0;saved.extensions={vendor:[0]};delete draft.result;
  const result=env.NIJANCreation.draftResult(draft);
  assert.deepEqual(Object.keys(result.regex),['scriptName','findRegex','replaceString']);
  result.regex.replaceString='chime';
  const updated=env.NIJANCreation.editDraft(lib,draft,result).operations[0].value;
  assert.equal(updated.id,0);assert.equal(updated.replaceString,'chime');assert.deepEqual(plain(updated.extensions),{vendor:[0]});
});
test('a changed standalone status script cannot silently bind an incompatible greeting',()=>{
  const lib=store.emptyLibrary(),plans=kit(lib);
  ai.commit(lib,plans[2]);lib.regexScripts[0].findRegex='/manual/g';
  const before=plain(lib);assert.throws(()=>bundle.prepare(lib,plans,'same',s=>s));assert.deepEqual(plain(lib),before);
});
test('numeric and string batch zero group only their own pending modules',()=>{
  const lib=store.emptyLibrary(),plans=kit(lib);
  plans.forEach((plan,i)=>{plan.batchId=i%2 ? '0' : 0;});
  const other=plan(lib,'backup',{backup:{note:'Other batch'}});
  for(const id of [0,'0']){
    const all=[...plans,other],result=bundle.prepare(lib,all,id,s=>s);
    assert.equal(result.members.length,5);
    assert.deepEqual(plain(env.NIJANCreation.modulesForDraft(plans[0],all)),plain(bundle.modules));
    assert.equal(result.next.settings.backupNote,lib.settings.backupNote);
  }
});

test('later unrelated modules never replay prior card, script or reply bindings',()=>{
  const lib=store.emptyLibrary(),plans=kit(lib),{next}=bundle.prepare(lib,plans,'same',s=>s);
  for(const p of plans)p.operations[0].applied=true;
  const card=next.characters[0];
  card.embeddedBookId='';card.first_mes='Edited greeting';card.post_history_instructions='Edited rule';
  card.stMetadata.extensions.regex_scripts[2].replaceString='Edited embedded script';
  next.quickReplySets[0].workSource.entryIds=[];
  next.quickReplySets[0].workSource.bookId='';
  plans.push(plan(next,'backup',{backup:{note:'New note'}}),
    plan(next,'memory',{memory:{html:'<section><h2>New memory</h2></section>'}}));
  for(const changedStatus of [false,true]){
    if(changedStatus)next.regexScripts[0].findRegex='/edited/g';
    const before=plain(next),later=bundle.prepare(next,plans,'same',s=>s);
    assert.deepEqual(plain(later.receipt.operations.map(o=>o.field)),['backupNote','memoryHtml']);
    assert.equal(later.targets.length,0);
    assert.equal(later.receipt.bundle.cardId,undefined);
    assert.equal(later.receipt.bundle.status,undefined);
    assert.deepEqual(plain(later.next.characters),before.characters);
    assert.deepEqual(plain(later.next.quickReplySets),before.quickReplySets);
    ai.undo(later.next,later.receipt);
    assert.deepEqual(plain(later.next),before);
  }
});

test('new book binds to a previously adopted card without overriding an explicit selection',()=>{
  for(const choice of [undefined,'','other']){
    const lib=store.emptyLibrary(),plans=kit(lib);
    lib.worldBooks.push({id:'other',name:'Other',entries:[]});
    ai.commit(lib,plans[0]);
    if(choice!==undefined)lib.characters[0].embeddedBookId=choice;
    const {next,receipt}=bundle.prepare(lib,plans,'same',s=>s);
    assert.equal(next.characters[0].embeddedBookId,choice ?? '0');
    assert.equal(next.characters[0].stMetadata.extensions.regex_scripts.length,3);
    ai.undo(next,receipt);assert.deepEqual(plain(next),plain(lib));
  }
});

test('quick replies only retain available sources and entries after skipping batch members',()=>{
  for(const [skipCard,skipWorld] of [[false,true],[true,false],[true,true],[false,false]]){
    const lib=store.emptyLibrary(),plans=kit(lib),[card,world,,,quick]=plans;
    card.operations[0].rejected=skipCard;world.operations[0].rejected=skipWorld;
    world.operations[0].value.entries[0].id=0;
    const draft=quick.operations[0].value;
    draft.workSource={characterId:'0',characterName:'Mira',bookId:0,bookName:'Tides',entryIds:['0','gone'],scope:'selected'};
    const {next,receipt}=bundle.prepare(lib,plans,'same',s=>s);
    const ref=store.verify(next).quickReplySets[0].workSource;
    assert.ok(store.hasReplySources(next,ref));
    assert.equal(ref.characterId,skipCard?'':0);
    assert.equal(ref.bookId,skipWorld?'':'0');
    assert.deepEqual(plain(ref.entryIds),skipWorld?[]:['0']);
    assert.equal(ref.scope,'selected');
    assert.deepEqual(draft.workSource.entryIds,['0','gone']);
    ai.undo(next,receipt);assert.deepEqual(plain(next),plain(lib));
  }
});

test('a valid external quick reply reference survives adoption alongside new works',()=>{
  const lib=store.emptyLibrary(),plans=kit(lib);
  lib.characters.push({id:1,name:'External'});
  lib.worldBooks.push({id:1,name:'External book',entries:[{id:0}]});
  plans[4].operations[0].value.workSource={characterId:'1',bookId:'1',entryIds:['0','removed'],vendor:{flag:true}};
  const {next}=bundle.prepare(lib,plans,'same',s=>s);
  const ref=next.quickReplySets[0].workSource;
  assert.ok(store.hasReplySources(next,ref));
  assert.deepEqual(plain(ref),{characterId:1,characterName:'External',bookId:1,bookName:'External book',entryIds:['0'],vendor:{flag:true}});
});

test('reject and restore survive a new session and stale revisions cannot change the saved choice',async()=>{
  const lib=store.emptyLibrary(),records=new Map();
  const db={transaction(){
    const tx={
      objectStore(kind){return {
        get(key){
          const req={result:kind==='drafts'?records.get(key):undefined};
          queueMicrotask(()=>req.onsuccess?.());return req;
        },
        put(row){records.set(row.id,structuredClone(row));queueMicrotask(()=>tx.oncomplete());},
      };},
      abort(){tx.onabort();},
    };
    return tx;
  }};
  const ctx=vm.createContext({structuredClone,Event,dispatchEvent(){},TAUI:{state:{lib}},TAStore:store,
    TALibraryDB:{database:()=>db,revision:()=>0,touchWork(){}}});
  for(const name of ['studio-drafts','work-backup'])
    vm.runInContext(readFileSync(new URL('../js/'+name+'.js',import.meta.url),'utf8'),ctx,{filename:name});
  const drafts=ctx.TAStudioDrafts;
  for(const draft of kit(lib).slice(0,2)){
    await drafts.keep(draft);
    const stale=structuredClone(draft);
    await drafts.setRejected(draft,draft.operations[0],true);
    assert.notEqual(draft.draftRevision,stale.draftRevision);
    drafts.replace(structuredClone([...records.values()]));
    const reopened=drafts.rehydrate([]).find(row=>row.id===draft.id);
    assert.equal(bundle.pending(reopened),false);
    const backup=ctx.TAWorkBackup.normalize({drafts:[{time:1,plan:reopened}],versions:[],limits:[],records:[]});
    assert.equal(bundle.pending(backup.drafts[0].plan),false);
    await assert.rejects(drafts.setRejected(stale,stale.operations[0],true),/另一窗口/);
    assert.equal(stale.operations[0].rejected,undefined);
    await drafts.setRejected(reopened,reopened.operations[0],false);
    drafts.replace(structuredClone([...records.values()]));
    assert.equal(bundle.pending(drafts.rehydrate([draft]).find(row=>row.id===draft.id)),true);
  }
});
