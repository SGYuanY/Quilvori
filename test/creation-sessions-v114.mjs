import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
import test from 'node:test';
import vm from 'node:vm';

const source=name=>readFileSync(new URL('../js/'+name+'.js',import.meta.url),'utf8');
const plain=value=>JSON.parse(JSON.stringify(value));
function setup(extra={}){
  // No IndexedDB and no DOM. Exercise the same public surface in the
  // non-persistent fallback and verify that no library storage key is used.
  const ctx=vm.createContext({structuredClone,crypto:webcrypto,TextEncoder,TextDecoder,URL,Date,Response,ReadableStream,Blob,
    performance,setTimeout,clearTimeout,
    localStorage:{getItem:()=>null,setItem:()=>assert.fail('Sessions never enter localStorage')},...extra});
  for(const name of ['prompt-presets','formats','store','writing-references','record-edits','library-db','work-backup'])
    vm.runInContext(source(name),ctx,{filename:name+'.js'});
  const library=ctx.TAStore.emptyLibrary();
  library.characters=[{id:0,name:'林微',description:'沿岸观潮。'},{id:'1',name:'苏岚'}];
  library.worldBooks=[{id:'0',name:'雾港',entries:[{id:0,comment:'渡口',content:'日出启航。'}]}];
  library.regexScripts=[{id:'0',scriptName:'状态'},{id:1,scriptName:'雾港'}];
  ctx.TAUI={state:{lib:library}};
  return {ctx,library,db:ctx.TALibraryDB,api:ctx.TACreationSessions};
}

test('optional last view survives storage, validates the session kind and leaves old backups unchanged',async()=>{
  const {ctx,api}=setup();
  vm.runInContext(source('authoring-preview'),ctx);
  const panel=ctx.TACreationSessionsPanel;
  const firstCard=ctx.TAFirstCard.project(ctx.TAFirstCardSample.ferry(false).brief,{source:'blank'});
  const row=api.create({id:0,firstCard});
  assert.equal(Object.hasOwn(api.normalize(row),'lastView'),false);
  assert.equal(panel.resolveView(row),'first-card');
  assert.equal(panel.resolveView(api.create({kind:'world'})),'create');
  assert.equal(panel.resolveView(api.create({status:'adopted'})),'pair');
  assert.equal(panel.resolveView(api.create({kind:'pair-refine'})),'pair');
  assert.equal(panel.resolveView({lastView:'first-card'}),'create');
  for(const lastView of ['create','first-card','pair']){
    const stored=await api.save(api.create({firstCard,lastView}));
    assert.equal(panel.resolveView((await api.reopen(stored.id)).session),lastView);
    assert.equal(api.normalize(stored).lastView,lastView);
  }
  for(const entry of [{lastView:null},{lastView:'history'},{lastView:1},{lastView:'first-card'},
    {kind:'pair-refine',lastView:'create'}])assert.throws(()=>api.create(entry),{code:'invalid-session'});
});

test('blank reuse filters history summaries, then checks authored content, references and mixed IDs',async()=>{
  const {ctx,api}=setup(),panel=ctx.TACreationSessionsPanel;
  vm.runInContext(source('authoring-preview'),ctx);
  const firstCard=ctx.TAFirstCard.project(ctx.TAFirstCardSample.ferry(false).brief,{source:'blank'});
  firstCard.step='brief';
  const blank=api.create({id:0,firstCard});
  const form={mode:'create',project:blank};
  assert.ok(panel.isBlankStudioSession(form,blank,'character'));
  for(const change of [{writingSelections:[{}]},{creationReferences:{cardId:0}},{creationReferences:{bookId:'0'}},
    {creationMessage:'保留'},{creationHistory:['原文']},{answers:['回答']},{ideas:['想法']},{questions:['问题']},
    {creationCast:['00']},{creationBatchId:0,plans:[{batchId:'0',task:'create:world'}]}])
    assert.equal(panel.isBlankStudioSession({...form,...change},blank,'character'),false);
  for(const change of [{renamed:true},{conflict:true},{pinned:true},{blueprint:{}},{presetIds:[0]},
    {boundWorks:{characterId:0}},{memoryDigest:{lockedFacts:['码头']}},
    {firstCard:{...firstCard,lockedQuotes:[{slot:'description',text:'原句'}]}},
    {firstCard:{...firstCard,budget:{...firstCard.budget,usedRequests:1}}}])
    assert.equal(panel.isBlankStudioSession(form,{...blank,...change},'character'),false);
  await api.save(blank);
  await api.save(api.create({id:'00',kind:'world'}));
  await api.save(api.create({id:'pair',kind:'pair-refine'}));
  await api.save(api.create({id:'protected',kind:'pair-refine',drafts:{instruction:'手改'}}));
  await api.save(api.create({id:'messages',messages:['保留']}));
  await api.save(api.create({id:'pinned',pinned:true}));
  await api.save(api.create({id:'named',title:'标题'}));
  const reads=[],get=api.get;
  api.get=id=>{reads.push(id);return get(id);};
  assert.equal(await panel.findBlankSession('character',0),'00');
  assert.equal(await panel.findBlankSession('character','00'),'0');
  assert.equal(await panel.findBlankSession('pair-refine'),'pair');
  assert.equal(reads.includes('named') || reads.includes('pinned'),false);
});

test('a complete session round-trips selected passages, pins, model, presets and the full conversation',async()=>{
  const {ctx,api,db,library}=setup();
  const document={...ctx.TAWritingReferences.fromText('雾港档案','雾港灯塔。'),'id':0,edition:'one'};
  const pin=ctx.TAWorldBlueprint.selectDocument(document,'verbatim');
  const messages=Array.from({length:80},(_,i)=>({role:i%2?'assistant':'user',kind:'create',scope:'雾港',text:'第 '+i+' 次'}));
  const blueprint=ctx.TAWorldBlueprint.project({title:'雾港',materials:[pin],cardId:0});
  const row=api.create({id:0,kind:'world',brief:'写一座雾中的港城。',title:'雾港',pinned:true,writingSelections:[pin],
    presetIds:[0,'1'],modelProfileId:'writer',blueprint,drafts:{plans:[{name:'雾港'}]},messages});
  const saved=await api.save(row);
  assert.equal(saved.id,'0');assert.equal(saved.messages.length,80);assert.equal(saved.boundWorks.characterId,null);
  assert.equal(saved.blueprint.owner,db.identity());assert.ok(saved.updatedAt>row.updatedAt);
  assert.deepEqual(plain(await api.get(0)),plain(saved));assert.deepEqual(plain(await api.list()),[plain(saved)]);
  assert.deepEqual(plain(saved.writingSelections),[plain(pin)]);assert.deepEqual(plain(saved.messages),messages);
  saved.messages[0].text='未写回';saved.writingSelections[0].parts[0].text='未写回';row.drafts.plans.length=0;
  const restored=await api.reopen('0',library);
  assert.equal(restored.session.messages[0].text,'第 0 次');assert.equal(restored.writingSelections[0].parts[0].text,'雾港灯塔。');
  assert.equal(restored.session.drafts.plans.length,1);
  assert.equal(restored.session.modelProfileId,'writer');assert.deepEqual(plain(restored.session.presetIds),[0,'1']);
  assert.equal((await api.summaries())[0].messages,undefined);
});

test('session snapshots reject image URLs at any depth and discard credentials and unknown top-level fields',async()=>{
  const {api,db}=setup(),saved=await api.save(api.create({messages:[{role:'user',text:'雾港'}]}));
  const image='data:image/png;base64,AA==';
  for(const attack of [{brief:image},{title:'前缀 DATA:IMAGE/WebP;BASE64,AA=='},
    {messages:[{source:{data:'data:image/svg+xml;charset=utf8;base64,AA=='}}]},
    {drafts:[{cover:image}]},{blueprint:{row:[{content:image}]}},{memoryDigest:{...saved.memoryDigest,lockedFacts:[image]}},
    {drafts:{[image]:true}}]){
    await assert.rejects(api.save({...saved,...attack}),/图片/);
    await assert.rejects(db.saveCreationSession({...saved,...attack}),/图片/);
    assert.deepEqual(plain(await api.get(saved.id)),plain(saved));
  }
  const clean=await api.save({...saved,unrelated:'unnecessary',credentials:{key:'sample'},drafts:{avatarAssetId:0,apiKey:'sample'}});
  assert.deepEqual(plain(clean.drafts),{avatarAssetId:0});
  assert.doesNotMatch(JSON.stringify(clean),/sample|unnecessary/);
  for(const invalid of [{id:''},{status:'loaded'},{kind:'pair'},{title:false},{brief:1},{modelProfileId:0},
    {writingSelections:[{}]},{boundWorks:{characterId:null,bookId:null,statusId:null,regexIds:[0,'0']}},
    {presetIds:[0,'0']},{messages:[null]},{memoryDigest:{...clean.memoryDigest,acceptedSummary:[4]}}])
    assert.throws(()=>api.normalize({...clean,...invalid}),/会话/);
});

test('adoption releases draft manuscripts and continuation resolves current live works across numeric and string zero',async()=>{
  const {api,library}=setup();
  const raw=api.create({status:'draft_ready',drafts:{body:'雾港'.repeat(30000)},memoryDigest:{toneAndGenre:'航海日记'}});
  const draft=await api.save(raw);
  const saved=await api.save({...draft,status:'adopted',boundWorks:{characterId:'0',bookId:0,statusId:0,regexIds:['1']}});
  assert.deepEqual(plain(saved.drafts),[]);assert.ok(JSON.stringify(saved).length<2000);
  library.characters[0].description='手改后的设定。';library.worldBooks[0].entries[0].content='手改后的渡口。';
  const reopened=await api.reopen(saved.id);
  assert.equal(reopened.card.description,'手改后的设定。');assert.equal(reopened.book.entries[0].content,'手改后的渡口。');
  assert.equal(reopened.status.scriptName,'状态');assert.equal(reopened.regex[0].id,1);
  assert.equal(reopened.memoryDigest.toneAndGenre,'航海日记');
  library.characters.shift();
  assert.equal(api.currentWorks(saved).card,null);
  assert.equal((await api.reopen(saved.id)).card,null);
});

test('memory is explicitly editable and resolved by work kind and ID without falling back to another work',async()=>{
  const {api,db}=setup();
  const initial=api.create().memoryDigest;
  const first=api.extractDigestPatch(initial,{toneAndGenre:'航海日记',lockedFacts:['林微掌舵','从雾港出发'],
    rejectedDirections:['改乘火车'],acceptedSummary:['第一天']});
  const second=api.extractDigestPatch(first,{toneAndGenre:'',lockedFacts:{remove:['林微掌舵'],add:['苏岚掌舵','从雾港出发']},
    rejectedDirections:[],acceptedSummary:['第二天']});
  assert.deepEqual(plain(initial.lockedFacts),[]);assert.equal(second.toneAndGenre,'');
  assert.deepEqual(plain(second.lockedFacts),['从雾港出发','苏岚掌舵']);
  assert.deepEqual(plain(second.rejectedDirections),[]);assert.deepEqual(plain(second.acceptedSummary),['第二天']);
  assert.ok(second.updatedAt>first.updatedAt);
  const origin=await api.save(api.create({status:'adopted',boundWorks:{characterId:'0'},memoryDigest:first}));
  await api.save(api.create({kind:'world',status:'adopted',boundWorks:{characterId:0,bookId:0},memoryDigest:second}));
  await api.save(api.create({kind:'pair-refine',boundWorks:{characterId:'0'},memoryDigest:{toneAndGenre:'临时精修'}}));
  const list=db.listCreationSessions;
  let queries=0;db.listCreationSessions=async(...args)=>{queries++;return list(...args);};
  const links=await Promise.all([api.linkFor('characters',0),api.linkFor('character','0'),api.linkFor('worldBooks','0')]);
  assert.equal(queries,1);assert.equal(links[0],origin.id);assert.equal(links[1],origin.id);assert.notEqual(links[2],origin.id);
  assert.deepEqual(plain(await api.exportMemoryDigestFor('characters',0)),plain(first));
  assert.deepEqual(plain(await api.exportMemoryDigestFor('world','0')),plain(second));
  for(const [kind,id] of [['character',1],['world',1],['unknown',0],['character',''],['character',null]])
    assert.equal(await api.exportMemoryDigestFor(kind,id),null);
  const exported=await api.exportMemoryDigestFor('character',0);exported.lockedFacts.length=0;
  assert.equal((await api.exportMemoryDigestFor('character',0)).lockedFacts.length,2);
});

test('archive cleanup and confirmed deletion affect only sessions, reject stale writers and never resurrect deleted records',async()=>{
  const {api,library}=setup(),before=plain(library);
  const draft=await api.save(api.create({kind:'world',status:'draft_ready'}));
  const a=await api.save(api.create({id:'0',status:'adopted',boundWorks:{characterId:0}}));
  const b=await api.save(api.create({kind:'pair-refine',status:'adopted',boundWorks:{bookId:0}}));
  const first=await api.save({...a,title:'新标题'});
  await assert.rejects(api.save({...a,title:'旧窗口'}),{code:'session-conflict'});
  await assert.rejects(api.remove(a.id,a.updatedAt),{code:'session-conflict'});
  const ids=await api.clearArchived();
  assert.deepEqual([...ids].sort(),[a.id,b.id].sort());
  assert.equal(await api.get(0),null);assert.equal(await api.reopen(0),null);
  await assert.rejects(api.save(first),{code:'session-conflict'});
  assert.deepEqual(plain(await api.list()),[plain(draft)]);assert.deepEqual(plain(library),before);
  assert.equal(await api.remove(draft.id),true);assert.equal(await api.remove(draft.id),false);
  assert.deepEqual(plain(await api.list()),[]);assert.deepEqual(plain(library),before);
});

test('session labels register all six languages and retain template placeholders in every locale',()=>{
  const phrases={},templates={};
  setup({TAI18n:{add:(p,t)=>{Object.assign(phrases,p);Object.assign(templates,t);}}});
  for(const key of ['创作历史','+ 新建创作','创作共识记忆卡','回到原创作会话','遵循目标新卡的创作共识记忆','同时备份创作会话和记忆'])
    assert.ok(phrases[key],key);
  const sessionKeys=[];
  const isolated=vm.createContext({TAI18n:{add:(p,t)=>sessionKeys.push(...Object.entries({...p,...t}))}});
  vm.runInContext(source('record-edits'),isolated);
  const tokens=text=>text.match(/\{\{[^{}]+\}\}|\{[A-Za-z_]\w*\}/g)?.sort() || [];
  for(const [key,row] of sessionKeys){
    assert.deepEqual(Object.keys(row).sort(),['en','ja','ko','ru','th','zh'],key);
    for(const value of Object.values(row)){
      assert.ok(typeof value==='string' && value.trim(),key);
      assert.deepEqual(tokens(value),tokens(row.zh),key);
    }
  }
});

test('version-two backups include sessions only on request, validate imports and remap work links without replacing local sessions',async()=>{
  const {ctx,api,library}=setup(),backup=ctx.TAWorkBackup,formats=ctx.TAFormats;
  const base={drafts:[],versions:[],limits:[],records:[]};
  const card=api.create({id:'original',title:'雾港',status:'adopted',boundWorks:{characterId:0,bookId:0,statusId:'0',regexIds:[1]},
    memoryDigest:{lockedFacts:['苏岚掌舵']},messages:[{role:'user',text:'列出航路。'}]});
  const old=formats.backupOf(library,base);
  assert.equal(old.backupVersion,2);assert.equal(Object.hasOwn(formats.readBackup(old).workState,'creationSessions'),false);
  const state={...base,creationSessions:[card]};
  const packet=formats.backupOf(library,state),encoded=await formats.backupBlob(packet);
  const restored=formats.readBackup(JSON.parse(await encoded.text())).workState;
  assert.deepEqual(plain(restored),plain(state));
  assert.deepEqual(plain(backup.transfer({token:'current'},restored,'replace').data.creationSessions),[plain(card)]);
  assert.throws(()=>backup.normalize({...base,creationSessions:[card,{...card,title:'重复'}]}),/creationSessions/);
  const image={...card,messages:[{role:'user',text:'data:image/png;base64,AA=='}]};
  assert.throws(()=>backup.normalize({...base,creationSessions:[image]}),/creationSessions/);
  await assert.rejects(formats.backupBlob(formats.backupOf(library,{...base,creationSessions:[image]})));
  const local={...base,creationSessions:[{...card,title:'本机保留'}]};
  const copied=new Map([['characters',new Map([['0','card-copy']])],['worldBooks',new Map([['0','book-copy']])],
    ['regexScripts',new Map([['0','status-copy'],['1','regex-copy']])]]);
  const merged=backup.merge(local,restored,library,copied).state;
  assert.equal(merged.creationSessions.length,2);assert.equal(merged.creationSessions[0].title,'本机保留');
  assert.notEqual(merged.creationSessions[1].id,card.id);
  assert.deepEqual(plain(merged.creationSessions[1].boundWorks),{characterId:'card-copy',bookId:'book-copy',statusId:'status-copy',regexIds:['regex-copy']});
  assert.equal(backup.merge(merged,restored,library,copied).state.creationSessions.length,2);
  assert.equal(Object.hasOwn(backup.merge(local,base,library).state,'creationSessions'),false);
});
