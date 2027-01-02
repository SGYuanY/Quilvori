import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const ctx = vm.createContext({structuredClone});
for (const name of ['formats', 'store', 'context-tools', 'pair-review', 'authoring-preview', 'ai-tasks'])
  vm.runInContext(read('js/' + name + '.js'), ctx, {filename:name});
const {TASystemMessages:M, NIJANAI:A} = ctx;
const plain = value => JSON.parse(JSON.stringify(value));
const entry = (id, content, comment = String(id)) => ({id, comment, content, keys:[comment], stExtensions:{unknown:0}});
const book = entries => ({id:0, name:'Archive', description:'原文', entries});
const store = () => {
  const values = new Map();
  const storage = {getItem:k => values.get(k), setItem:(k,v) => values.set(k,v)};
  const key = 'fixture-secret-123';
  return {values, storage, key, history:M.create(storage, () => [key])};
};

test('offline and desktop bundles use the package version and registered script order', () => {
  assert.equal(ctx.QUILVORI_VERSION, JSON.parse(read('package.json')).version);
  const scripts = read('index.html').match(/src="js\/[^"]+"/g);
  assert.ok(scripts.indexOf('src="js/pair-review.js"') >= 0);
  const layer=scripts.indexOf('src="js/model-providers.js"');
  assert.ok(layer>=0 && layer<scripts.indexOf('src="js/model.js"'));
  assert.equal(scripts.filter(script=>script==='src="js/model-providers.js"').length,1);
  for (const caller of ['ai-tasks','studio']) assert.ok(scripts.indexOf('src="js/pair-review.js"') < scripts.indexOf('src="js/' + caller + '.js"'));
});

test('session history filters overlap, read counts and scoped clearing survive refresh, newest 120 retained', () => {
  const {history:h, storage} = store();
  h.put({category:'system',summary:'Notice'});
  const save = h.put({category:'storage',severity:'error',summary:'Save failed',work:{kind:'book',id:0,name:'书'}});
  const ai = h.task({id:'request',status:'running',phase:'waiting'});
  h.put({category:'alerts',severity:'warning'});
  assert.deepEqual(plain(h.counts()), {all:4,alerts:2,ai:1,storage:1,unread:4,hasError:true,running:ai.id});
  h.mark(save.id); assert.equal(h.counts().unread,3); assert.equal(h.counts().hasError,false);
  assert.equal(h.list('storage')[0].work.id,0);
  h.clear('alerts'); assert.deepEqual(plain(h.list().map(r=>r.category)),['ai','system']);
  h.mark(); assert.equal(h.counts().unread,0);
  const restored = M.create(storage);
  assert.equal(restored.list().length,2); assert.ok(!restored.counts().running);
  assert.equal(restored.list('ai')[0].status,'cancelled');
  restored.clear('all');
  for (let i=0;i<130;i++) restored.put({summary:String(i)});
  const recent = M.create(storage).list();
  assert.equal(recent.length,120); assert.equal(recent[0].summary,'129'); assert.equal(recent.at(-1).summary,'10');
});

test('coalesced read autosaves do not inflate unread counts or evict prior logs', () => {
  const {history:h} = store();
  const err = h.put({category:'alerts',severity:'error',event:'界面报错',summary:'Keep me'});
  for (let i=0;i<130;i++) {
    h.put({id:'storage-autosave',category:'storage',severity:'success',event:'资料库已保存',summary:'资料库已保存',read:true});
  }
  assert.equal(h.list('storage').length,1);
  assert.equal(h.list('storage')[0].read,true);
  assert.equal(h.counts().unread,1);
  assert.ok(h.list().some(row=>row.id===err.id));
});

test('live task snapshots merge by ID and scrub credentials, images and long text on ingest, restore and copy', () => {
  const {values, storage, key, history:h} = store();
  const raw64 = 'Y2F0'.repeat(70), token = 'other.private-token';
  const raw = [key, 'bEaReR ' + token, 'data:image/jpeg;base64,YWJjZA==',raw64].join(' ');
  const safe = text => {
    for (const privateText of [key,token,'bearer','data:image','YWJjZA==',raw64]) assert.ok(!text.toLowerCase().includes(privateText.toLowerCase()));
  };
  const first = h.task({id:'r',status:'running',model:'Writer',protocol:'chat',scope:'The Archive',phase:'waiting'},
    {route:'lore',work:{kind:'book',id:'0',name:raw}});
  h.mark(first.id);
  h.task({id:'r',status:'running',phase:'reasoning',reasoning:raw + ' thinking'}, {route:'home'});
  assert.equal(h.list()[0].read,true); assert.equal(h.list()[0].route,'lore');
  assert.ok(h.list()[0].reasoning.includes('thinking')); assert.equal(h.list()[0].event,'模型思考中');
  h.task({id:'r',status:'error',error:raw,output:raw,usage:{total_tokens:12},errorCode:'request-failed'});
  const [row] = h.list('ai');
  const long = h.task({id:'r',status:'error',reasoning:'开头'+'书'.repeat(6100)+'最新片段'});
  assert.ok(long.reasoning.startsWith('开头') && long.reasoning.endsWith('最新片段') && long.reasoning.length<=6000);
  assert.equal(h.list().length,1); assert.equal(row.id,first.id); assert.equal(row.scope,'The Archive');
  assert.equal(row.protocol,'chat'); assert.equal(row.model,'Writer'); assert.ok(row.settings);
  assert.ok(h.counts().hasError); assert.ok(!h.counts().running); assert.equal(row.read,false);
  assert.equal(JSON.parse(row.usage).total_tokens,12); safe(JSON.stringify(row)); safe(values.get(M.key));
  h.put({title:raw,summary:raw,detail:'书'.repeat(2700)+raw+'书'.repeat(800),route:raw});
  safe(values.get(M.key)); assert.ok(h.list()[0].detail.length <= 2800);
  values.set(M.key,JSON.stringify([{id:'legacy',detail:raw}]));
  const reloaded=M.create(storage,()=>[key]);
  safe(reloaded.list()[0].detail); safe(values.get(M.key)); safe(reloaded.clean(raw));
});

test('PEM blocks and private JSON or header credentials are scrubbed before clipping and on session restore',()=>{
  const {values,storage,history}=store();
  const pem='-----BEGIN ENCRYPTED PRIVATE KEY-----\r\nABC-fixture-rsa\r\n-----END ENCRYPTED PRIVATE KEY-----';
  const json=JSON.stringify({private_key:'fixture not PEM, with spaces "or quotes"',token_type:'synthetic'});
  const examples=[
    JSON.stringify([['api-key','fixture-azure'],['x-goog-api-key','fixture-google']]),
    JSON.stringify({name:'X-Goog-Api-Key',value:'fixture-object'}),
    JSON.stringify({value:'fixture-object',key:'api-key'}), 'x-goog-api-key  fixture-google',
    'Headers [{"name":"api-key","value":"fixture-stream', '["API-KEY","fixture-unterminated',
    pem,pem.replaceAll('\r\n','\\n'),json,JSON.stringify({nested:json}),
    '{"private_key":"fixture unfinished',"'PRIVATE_KEY': 'fixture secret'",'x-goog-api-key: fixture-google',
    '"API-Key": "fixture-azure"', 'api-key=fixture-query', '-----BEGIN PRIVATE KEY-----\nfixture-partial'];
  for(const raw of examples){
    assert.doesNotMatch(M.redact(raw),/private[ _]key|fixture|x-goog-api-key|api-key/i);
    assert.doesNotMatch(M.redact(raw),/or quotes/i,'do not reveal the rest of an escaped private JSON field');
    assert.ok(M.redact(raw).includes('•••'));
  }
  for (const raw of ['{"name":"X-Route","value":"public"}','Catalog · api-key-model']) assert.equal(M.redact(raw),raw);
  const message=examples.join('\n');
  assert.doesNotMatch(M.redact(message),/fixture|private[ _]key|or quotes/i,'adjacent incomplete fields stay private');
  history.put({models:examples,detail:'x'.repeat(2780)+pem,summary:message,title:json});
  assert.doesNotMatch(values.get(M.key),/fixture|BEGIN ENCRYPTED/i);
  values.set(M.key,JSON.stringify([{detail:message,models:[pem,json]}]));
  const restored=M.create(storage);
  assert.doesNotMatch(JSON.stringify(restored.list()),/fixture|PRIVATE KEY/i);
  assert.doesNotMatch(values.get(M.key),/fixture|PRIVATE KEY/i);
});

test('quoted braces and delimiters inside echoed credentials cannot expose a value or its tail',()=>{
  const {history,values,storage}=store();
  const examples=[
    {name:'API-Key',value:'fixture-{part}-fixture'},
    {value:'fixture-{part}-fixture',key:'x-goog-api-key'},
    ['x-goog-api-key','a]fixture'], {name:'api-key',value:['fixture',{value:'fixture'}]},
    {nested:JSON.stringify({name:'api-key',value:'a}fixture'})},
    {private_key:{inner:'fixture'}},
  ].map(v=>JSON.stringify(v));
  for (const field of ['api-key','X-Goog-Api-Key','private_key']) {
    let nested=JSON.stringify({[field]:'fixture-{part}]tail-fixture'},null,2);
    for(let depth=0;depth<4;depth++) {
      examples.push(nested);
      nested=JSON.stringify({error:nested});
    }
  }
  examples.push('Headers {"name":"api-key","value":"abc}fixture',
    'x-goog-api-key: first,fixture', 'api-key=first]fixture', 'api-key: first}fixture');
  for(const value of examples) {
    assert.doesNotMatch(M.redact(value),/fixture|api-key|private_key/i);
    history.put({detail:value,models:[value]});
  }
  assert.doesNotMatch(values.get(M.key),/fixture|api-key|private_key/i);
  values.set(M.key,JSON.stringify([{models:examples}]));
  assert.doesNotMatch(JSON.stringify(M.create(storage).list()),/fixture|api-key|private_key/i);
});

test('a full catalog survives refresh with long model paths, short placeholder credentials and no inline HTML',()=>{
  const {storage,values}=store(), history=M.create(storage,()=>['a','1','true','fixture-private-value']);
  const models=Array.from({length:2500},(_,i)=>'catalog/team-1/alpha-'+i);
  models.push('模型/设置/<tag>','repo/'+'long-model-name-'.repeat(12));
  const entry=history.put({category:'ai',severity:'success',event:'模型连接成功',models,model:models[0],protocol:'chat'});
  assert.deepEqual(plain(entry.models),models);
  history.mark(entry.id);
  const saved=JSON.parse(values.get(M.key))[0];
  assert.ok(saved.read);
  assert.deepEqual(saved.models,models);
  const row=M.create(storage).list('ai')[0];
  assert.deepEqual(plain(row.models),models);
  assert.equal(row.protocol,'chat');
  assert.equal(row.model,models[0]);
  const selected=models.at(-1);
  history.put({category:'ai',models,model:selected,detail:'Model · '+selected});
  const latest=M.create(storage).list('ai')[0];
  assert.equal(latest.model,selected);
  assert.ok(latest.detail.endsWith(selected));
});

test('catalog budget and storage pressure retain full in-memory lists and the most recent session summaries',()=>{
  const {storage,values,history}=store(),names=Array.from({length:6000},(_,i)=>'model-'+i+'x'.repeat(70));
  history.put({summary:'older',models:names});
  history.put({summary:'recent',models:names});
  assert.equal(history.list()[1].models.length,names.length);
  const restored=M.create(storage).list();
  assert.equal(restored[0].models.length,names.length);
  assert.ok(restored[1].catalogOmitted && !restored[1].models);
  assert.equal(restored[1].summary,'older');
  const small=M.create({getItem:()=>null,setItem:(k,v)=>{if(v.length>8000)throw Error('quota');values.set(k,v);}});
  small.put({summary:'current',models:names});
  assert.equal(small.list()[0].models.length,names.length);
  assert.equal(JSON.parse(values.get(M.key))[0].catalogOmitted,true);
  assert.equal(JSON.parse(values.get(M.key))[0].summary,'current');
});

test('N03: catalog persistence counts the exact UTF-8 bytes of serialized rows, including astral characters',()=>{
  const budget=768*1024;
  for (const glyph of ['x','云','🌧']) {
    const {history,values}=store(), fixture={id:'catalog',createdAt:'2026-12-17T00:00:00.000Z'};
    const base=history.put({...fixture,models:['']});
    const overhead=Buffer.byteLength(JSON.stringify(base)), width=Buffer.byteLength(glyph);
    for (const delta of [-1,0,1]) {
      const size=budget+delta-overhead;
      const name=glyph.repeat(Math.floor(size/width))+'x'.repeat(size%width);
      const live=history.put({...fixture,models:[name]});
      assert.equal(Buffer.byteLength(JSON.stringify(live)),budget+delta);
      const [disk]=JSON.parse(values.get(M.key));
      if (delta>0) {
        assert.equal(disk.catalogOmitted,true);assert.equal(disk.models,undefined);
        // "true" is one byte shorter than "false" in the serialized read field.
        history.mark(live.id);
        assert.equal(JSON.parse(values.get(M.key))[0].models[0],name);
      } else assert.equal(disk.models[0],name);
    }
  }
});

test('N04: compacted connection receipts preserve the selected model and detail across refresh and quota fallback',()=>{
  const model='team/'+'precise-model-name-'.repeat(8)+'z', detail='选用模型 · '+model;
  const models=Array.from({length:6000},(_,i)=>'local/'+i+'-'+'x'.repeat(70));
  models[0]=model;
  for (const quota of [Infinity,8000]) {
    let saved='';
    const storage={getItem:()=>saved,setItem:(_key,value)=>{if(value.length>quota) throw Error('quota');saved=value;}};
    const history=M.create(storage);
    history.put({model,models,detail});history.put({models});
    const row=M.create(storage).list()[1];
    assert.equal(row.catalogOmitted,true);assert.equal(row.models,undefined);
    assert.equal(row.model,model);assert.equal(row.detail,detail);
  }
});

test('N05: cleaning a catalog for copy validates each ID again without treating consecutive paths as a PEM block',()=>{
  const models=Array.from({length:10},(_,i)=>'service/'+i+'/'+'localmodel'.repeat(5));
  const multiline=models.join('\n');
  const keys=[], history=M.create(undefined,()=>keys);
  const row=history.put({models:[...models,'internal-fixture-value','api-key: placeholder']});
  keys.push('internal-fixture-value');
  const copied=history.cleanModels(row.models);
  assert.equal(copied.slice(0,10).join('\n'),multiline);
  assert.deepEqual(plain(copied.slice(10)),['•••','•••']);
  assert.equal(history.clean(multiline),'•••','plain multiline payloads are still masked');
});

test('N08: short local placeholders respect Unicode letters, numbers and combining marks but not secret fields',()=>{
  const keys=['1','a'], history=M.create(undefined,()=>keys);
  const models=['团队/模型1版','模型a版','catalog/team-1/alpha-a','a\u0301','١a','1𠮷'];
  const summary='同步了1张图片。';
  const row=history.put({summary,models,model:models[0]});
  assert.equal(row.summary,summary);assert.equal(row.model,models[0]);
  assert.deepEqual(plain(row.models),models);
  assert.equal(history.clean('1 a'),'••• •••');
  for (const raw of ['api-key: 1','authorization=a','{"access_token":"a"}','Bearer 1'])
    assert.equal(history.clean(raw),'•••');
});

test('N02/N07: same-name transfers stay independent when slips and expression results finish out of order',()=>{
  const {values,storage}=store(), events={};
  const state={route:'characters',sel:{character:'0'},lib:{characters:[{id:0,name:'Aster'},{id:1,name:'River'}]}};
  const env=vm.createContext({TASystemMessages:M,TAStore:ctx.TAStore,TAUI:{state},sessionStorage:storage,
    addEventListener(){},document:{addEventListener:(name,fn)=>{events[name]=fn;},createElement(){},querySelector:()=>null}});
  vm.runInContext(read('src/authoring/system-messages-panel.js'),env);
  const panel=env.TASystemMessagePanel, first=panel.beginExport(), filename='Aster.json';
  assert.ok(Object.isFrozen(first) && Object.isFrozen(first.work));
  state.lib.characters[0].name='Renamed';state.sel.character=1;
  const second=panel.beginExport(), tool=panel.beginExport(null);
  state.route='home';
  for (const transaction of [first,second,tool]) {
    events['tavern-export']({detail:{filename,transaction}});
    panel.exported(filename,'JSON requested',true,transaction);
  }
  panel.toast('saved','Done','success',{category:'storage',event:'酒馆单文件包已导出',transaction:second,exportFile:filename});
  panel.exported(filename,'JSON requested. Expressions cancelled.',true,first);
  panel.toast('Expressions cancelled.','Notice','info',{transaction:first});
  const rows=JSON.parse(values.get(M.key));
  assert.deepEqual(rows.map(row=>row.id),[tool.id,second.id,first.id]);
  assert.equal(rows[0].work,undefined);
  assert.deepEqual(rows[1].work,{kind:'character',id:1,name:'River'});
  assert.equal(rows[1].event,'酒馆单文件包已导出');
  assert.deepEqual(rows[2].work,{kind:'character',id:0,name:'Aster'});
  assert.equal(rows[2].route,'characters');assert.equal(rows[2].event,'角色卡导出');
  assert.equal(rows[2].detail,filename+'\nJSON requested. Expressions cancelled.');
});

test('a task response and a pack export each merge with their toast, and rollback resolves the exact sync revision',()=>{
  const {values,storage}=store(), listeners={};
  const listen=(name,fn)=>{listeners[name]=fn;};
  const env=vm.createContext({TASystemMessages:M,TAUI:{state:{route:'home'}},sessionStorage:storage,
    addEventListener:listen,document:{addEventListener:listen,createElement(){},querySelector:()=>null}});
  vm.runInContext(read('src/authoring/system-messages-panel.js'),env);
  const panel=env.TASystemMessagePanel;
  listeners['nijan-task']({detail:{id:'ping',status:'received_raw',model:'local',protocol:'chat',output:'reply'}});
  panel.toast('ok','Test','success',{taskId:'ping',event:'模型测试成功',detail:'Tested local'});
  const filename='设置.quilvori-st.json';
  listeners['tavern-export']({detail:{filename}});
  panel.exported(filename,'Export slip',true);
  panel.toast('saved','Done','success',{event:'酒馆单文件包已导出',exportFile:filename,category:'storage',detail:'3 files'});
  const rows=JSON.parse(values.get(M.key));
  assert.deepEqual(rows.map(r=>[r.event,r.severity]),[['酒馆单文件包已导出','success'],['模型测试成功','success']]);
  assert.equal(rows[0].title,filename);assert.equal(rows[0].detail,'3 files');
  assert.equal(rows[1].output,'reply');assert.equal(rows[1].detail,'Tested local');
  for(const key of ['b','c']) panel.toast(key,'Sync','success',{category:'storage',detail:'reader '+key,syncRevision:key.repeat(64)});
  assert.equal(panel.previousSync('b'.repeat(64)),'reader b');
  assert.equal(panel.previousSync('c'.repeat(64)),'reader c');
  assert.equal(panel.previousSync('d'.repeat(64)),undefined);
  panel.toast('sync','Done','success',{category:'storage',detail:'user name and changes',
    syncRevision:'e'.repeat(64),syncChanges:'changes only'});
  assert.equal(panel.previousSync('e'.repeat(64)),'changes only');
});

test('D03 keeps ordinary catalog IDs separate from task text, including profile changes and escaped echoes',()=>{
  const {values,storage}=store(),listeners={};
  const listen=(name,fn)=>{listeners[name]=fn;};
  const route='regional-writer',token='synthetic-token-private';
  let current={route,token};
  const env=vm.createContext({TASystemMessages:M,TAUI:{state:{route:'home'}},sessionStorage:storage,
    NIJANModel:{load:()=>current},TAModelProviders:{secrets:(config,all)=>all ? [config.route,config.token] : [config.token]},
    addEventListener:listen,document:{addEventListener:listen,createElement(){},querySelector:()=>null}});
  vm.runInContext(read('src/authoring/system-messages-panel.js'),env);
  const panel=env.TASystemMessagePanel;
  const catalog=panel.record({category:'ai',models:[route,token],model:route});
  assert.deepEqual(plain(catalog.models),[route,'•••']);
  assert.equal(catalog.model,route);
  assert.doesNotMatch(panel.clean(route+' '+token),/regional-writer|synthetic-token-private/);
  assert.equal(M.redact('{"name":"\\u0072egional-writer"}',[route]),'•••');
  assert.equal(M.redact('从East7发出，密钥K5t3。',['East7','K5t3']),'从•••发出，密钥•••。');
  assert.equal(M.redact('Header K5t3. Next.',['K5t3']),'Header •••. Next.');
  assert.equal(M.authored('{"name":"Harper","number":1}', ['name','1','a']),'{"name":"Harper","number":1}');
  assert.equal(M.authored('{"apiKey":"a second unconfigured credential"}',[]),'[redacted]');
  assert.equal(M.authored('{"field":"abc\\"def-private"}',['abc"def-private']),'[redacted]');
  listeners['nijan-task']({detail:{id:'live',status:'running',output:'Beginning'}});
  current={route:'changed-route',token:'changed-token'};
  const raw=[route,token,current.route,current.token].join(' ');
  listeners['nijan-task']({detail:{id:'live',status:'validated',output:raw,reasoning:raw,usage:{name:raw}}});
  const row=JSON.parse(values.get(M.key)).find(row=>row.taskId==='live');
  assert.doesNotMatch(JSON.stringify(row),/regional-writer|synthetic-token-private|changed-route|changed-token/);
  assert.match(row.output,/•••/);
});

test('SillyTavern receipts count distinct files, selected settings and bindings without unchecked rows',()=>{
  const env=vm.createContext({});
  vm.runInContext(read('js/st-sync-panel.js'),env);
  const items=[
    {key:'0/file',path:'characters/Original.png',state:'create',name:'Original'},
    {key:'1/file',path:'worlds/Excluded.json',state:'update',name:'Excluded'},
    {key:'2/file',path:'QuickReplies/Already.json',state:'unchanged',name:'Already'},
    {key:'3/b0',path:'OpenAI Settings/Target.json',state:'create',name:'Intro'},
    {key:'3/b1',path:'OpenAI Settings/Target.json',state:'update',name:'Directions'},
    {key:'4/q0',path:'settings.json',state:'create',kind:'quickReplySet',name:'Crew'},
    {key:'4/c0',path:'settings.json',state:'create',kind:'customLabel',name:'joy'},
    {key:'4/r0',path:'settings.json',state:'update',kind:'regex',name:'Signal'},
  ];
  const result=env.TAStSyncPanel.receipt(items,items.filter(i=>i.name!=='Excluded').map(i=>i.key),
    (_kind,name)=>name,(key,vars)=>vars?JSON.stringify(vars):key);
  assert.doesNotMatch(result,/Excluded|Already/);
  assert.match(result,/Original\.png/);assert.match(result,/Crew/);assert.match(result,/joy/);
  assert.deepEqual(JSON.parse(result.split('\n')[0]),{filesAdded:1,filesUpdated:2,settingsAdded:3,settingsUpdated:2});
  assert.deepEqual(JSON.parse(result.split('\n')[1]),{expressions:1,replies:1});
});

test('reference selection preserves order and full entries, excludes actual targets, and describes the outgoing projection', () => {
  const small = book([entry(0,'zero'),entry(2,'正文','Beacon'),entry('3','other')]), before = JSON.stringify(small);
  const all = A.referenceBook(small,'',['0','0','missing']);
  assert.deepEqual(plain(all.entries),small.entries.slice(1));
  assert.deepEqual(plain(all.scope.targetEntryIds),[0]); assert.equal(all.scope.omittedEntries,0);
  const manual = A.referenceBook(small,'',['2'],{mode:'selected',selectedIds:['3','0',0,2]});
  assert.deepEqual(plain(manual.entries),[small.entries[0],small.entries[2]]);
  const reverse = A.referenceBook(book([entry('0','zero')]),'',[],80000,{mode:'selected',selectedIds:[0]});
  assert.equal(reverse.entries[0].id,'0');
  const big = book([entry(0,'Target'),entry('ignored','无'.repeat(52000)),entry(2,'灯'.repeat(34000),'Beacon')]);
  const auto = A.referenceBook(big,'Please use Beacon',['0']);
  assert.deepEqual(plain(auto.entries),[big.entries[2]]); assert.equal(auto.scope.omittedEntries,1);
  const full = A.referenceBook(big,'',[0],{mode:'full',fullBudget:260000});
  assert.equal(full.scope.overLimit,false); assert.deepEqual(plain(full.entries),big.entries.slice(1));
  const card = {id:'0',name:'馆主',description:'本地文本'};
  const summary = A.describeReference({card,book:full});
  assert.equal(summary.card.selected,true); assert.equal(summary.card.name,'馆主');
  assert.deepEqual(plain(summary.book.entries),[{id:'ignored',name:'ignored'},{id:2,name:'Beacon'}]);
  assert.equal(summary.book.chars,ctx.TAContext.estimate(JSON.stringify(full)).chars);
  assert.equal(summary.book.tokens,ctx.TAContext.estimate(JSON.stringify(full)).tokens);
  assert.equal(summary.card.tokens,ctx.TAContext.estimate(JSON.stringify(card)).tokens);
  assert.deepEqual([summary.book.mode,summary.book.total,summary.book.included,summary.book.omitted],['full',3,2,0]);
  assert.equal(A.describeReference({card:null,book:null}).card.selected,false);
  assert.deepEqual(plain(A.referenceBook(small,'',[0],{mode:'selected',selectedIds:[]}).entries),[]);
  const manualLarge=A.referenceBook(book([entry(0,'书'.repeat(275000))]),'',[],{mode:'selected',selectedIds:['0']});
  assert.equal(manualLarge.entries.length,1); assert.equal(manualLarge.scope.overLimit,false);
  assert.equal(JSON.stringify(small),before); assert.equal(A.referenceBook(null),null);
});

test('80,000 character boundary, full hard limit and request-specific remaining budget', () => {
  const a=entry('x','','First'), b=entry('y','end','Last');
  a.content='甲'.repeat(80000-JSON.stringify([a,b]).length);
  const input=book([a,b]);
  assert.equal(JSON.stringify(input.entries).length,80000);
  assert.equal(A.referenceBook(input).entries.length,2);
  a.content+='甲'; assert.equal(A.referenceBook(input,'Last').entries.length,1);
  const huge=book(Array.from({length:8},(_,i)=>entry(i,'书'.repeat(48000))));
  const full=A.referenceBook(huge,'',[],{mode:'full',fullBudget:999999});
  assert.equal(full.scope.overLimit,true); assert.equal(full.scope.fitEntries,5);
  assert.equal(JSON.stringify(full).length <= 260000,true);
  assert.deepEqual(plain(full.entries),huge.entries.slice(0,5));
  const smaller=A.referenceBook(huge,'',[],{mode:'full',fullBudget:60000});
  assert.equal(smaller.scope.fitEntries,1); assert.equal(smaller.scope.omittedEntries,7);
  const desc=A.describeReference({book:smaller,card:null}); assert.ok(desc.book.overLimit);
});

test('every new phrase and template supplies six texts with matching placeholders', () => {
  const catalog={};
  vm.runInNewContext(read('src/authoring/system-messages-phrases.js'), {TAI18n:{add:(phrases,templates)=>Object.assign(catalog,phrases,templates)}});
  vm.runInNewContext(read('src/model/phrases.js'), {TAI18n:{add:(phrases,templates)=>Object.assign(catalog,phrases,templates)}});
  vm.runInNewContext(read('src/authoring/chat-preset-phrases.js'), {TAI18n:{add:(phrases,templates)=>Object.assign(catalog,phrases,templates)}});
  assert.ok(catalog['模型提供方']);assert.ok(catalog['model.connected']);assert.ok(catalog['model.tested']);
  assert.ok(catalog['系统消息中心']); assert.ok(catalog['ref.count']);
  for(const key of ['写卡底层母版','底层创作预设使用中','一键仅选纯写作兼容块','规划与头脑风暴（默认关）',
    '暂停底层预设','去检查冲突块','model.baseBlock','model.baseOpening','model.baseEnding','model.baseWindow',
    'model.baseFormatError','model.baseBudgetError'])assert.ok(catalog[key],key);
  const vars=text=>[...text.matchAll(/\{(\w+)\}/g)].map(m=>m[1]).sort();
  for (const [key,row] of Object.entries(catalog)) {
    assert.deepEqual(Object.keys(row).sort(),['en','ja','ko','ru','th','zh'],key);
    for(const value of Object.values(row)) { assert.ok(value.trim(),key); assert.deepEqual(vars(value),vars(row.zh),key); }
  }
});

test('only the redacted preset receipt survives task updates and session reload',()=>{
  const {history,storage,key}=store();
  const basePreset={name:'Book '+key,count:3,tokens:500,profileId:'p-'+key,content:'PRIVATE_RULE'};
  history.task({id:'task',status:'running',basePreset});
  history.task({id:'task',status:'error',errorCode:'budget-uncertain',error:'Window unknown'});
  const row=M.create(storage).list('ai')[0];
  assert.equal(row.errorCode,'budget-uncertain');
  assert.deepEqual(Object.keys(row.basePreset).sort(),['count','name','profileId','tokens']);
  assert.doesNotMatch(JSON.stringify(row),/fixture-secret|PRIVATE_RULE/);
  assert.equal(row.basePreset.tokens,500);
  const bad=history.task({id:'bad',status:'error',errorCode:key,basePreset:{...basePreset,tokens:-1}});
  assert.ok(!bad.basePreset && !bad.errorCode.includes(key));
});
