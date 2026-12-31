import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const plain=value=>JSON.parse(JSON.stringify(value));
const scripts=['prompt-presets','formats','store','text-analysis','context-tools','entry-impact','library-actions','creation','creation-output',
  'writing-references','work-outcomes','creative-batch','record-edits','creation-records','work-backup','context-assembler',
  'pair-review','authoring-preview','ai-tasks','history','model-providers','model']
  .map(name=>new vm.Script(readFileSync(new URL('../js/'+name+'.js',import.meta.url),'utf8'),{filename:name+'.js'}));
function setup(){
  const stored={baseUrl:'https://example.invalid/v1',providerId:'custom',protocol:'anthropic',model:'fixture',key:'offline-fixture-only'};
  const storage=new Map([['nijan-model',JSON.stringify(stored)]]),commits=[];
  const app=vm.createContext({structuredClone,crypto:webcrypto,URL,AbortController,TextEncoder,TextDecoder,Uint8Array,
    Response,ReadableStream,DOMException,Event,CustomEvent,Blob,atob,btoa,performance,setTimeout,clearTimeout,
    localStorage:{getItem:key=>storage.get(key) ?? null,setItem:(key,value)=>storage.set(key,value),removeItem:key=>storage.delete(key)},
    fetch:()=>assert.fail('unexpected provider request')});
  for(const script of scripts)script.runInContext(app);
  const {TAWorldBlueprint:bp,TAStore:store}=app,lib=store.emptyLibrary();
  lib.characters=[{id:0,name:'苏岚',description:'A pilot.',avatar:'data:image/png;base64,not-for-the-wire'}];
  const first={id:0,category:'气候',comment:'潮汐',constant:true,position:'at_depth',depth:0,order:0,
    content:'  风从东方来。\r\n',keys:['风向'],secondaryKeys:['潮'],locked:true,stExtensions:{vendor:'keep'}};
  lib.worldBooks=[{id:0,name:'港城',entries:[first,...Array.from({length:31},(_,i)=>({
    id:i+1,category:'地点',comment:'泊位 '+(i+1),content:'Existing manuscript '+i,keys:['harbor'],constant:false,
  }))]}];
  app.TALibraryDB={identity:()=>'local',database:()=>({})};
  app.TAUI={state:{lib},async commitLibrary(next,snapshots){
    commits.push({next,snapshots});app.TAUI.state.lib=next;
  }};
  return {app,bp,store,lib,storage,commits,live:()=>app.TAUI.state.lib};
}
const spec=(comment='Harbor',extra={})=>({category:'Ports',comment,keys:['pier'],position:'before_char',
  constant:false,depth:4,order:100,length:'standard',summary:'How ships enter.',...extra});
const ready=(comment,content,extra={})=>({...spec(comment),content,state:'done',...extra});
const aiRows=n=>Array.from({length:n},(_,id)=>({...spec('Slot '+id),id}));
function deferred(){
  let resolve;
  const promise=new Promise(done=>{resolve=done;});
  return {promise,resolve};
}

test('three independent starter outlines and the full grouped structure of book zero preserve @D and order zero',()=>{
  const {bp,lib}=setup(),before=structuredClone(lib);
  const plans=bp.skeletons();
  assert.deepEqual(plain(plans.map(s=>s.name)),['单主角深度精雕','多角色群像大世界','规则与机制扩展包']);
  assert.deepEqual(plain(plans.map(s=>s.rows.length)),[5,5,4]);
  plans[0].rows[0].keys.push('edited');
  assert.deepEqual(plain(bp.skeletons()[0].rows[0].keys),[]);
  const slots=bp.extract(lib,'0');
  assert.equal(slots.length,32);
  const {category,constant,depth,order,position,sourceBookId,sourceEntryId}=slots[0];
  assert.deepEqual({category,constant,depth,order,position,sourceBookId,sourceEntryId},
    {category:'气候',constant:true,depth:0,order:0,position:'at_depth',sourceBookId:0,sourceEntryId:0});
  assert.equal(slots[1].category,'地点');
  slots[0].keys.push('new');
  assert.deepEqual(plain(lib),plain(before));
});

test('outline pages use only pending slots, keep local and locked rows, and validate every page before adoption',async()=>{
  const {app,bp,lib}=setup();
  const p=bp.project({cardId:'0',bookId:'0',profileId:'writer',
    rows:[...aiRows(14),ready('Kept','Private',{locked:true}),{...spec('Pin'),source:'inherit'}]});
  const calls=[];
  app.NIJANModel.runTask=async(task,input,options)=>{
    const {current,reference}=input;
    calls.push({task,current,profile:options.profileId});
    assert.equal(reference.existing.length,32);assert.equal(reference.directory.length,14);
    assert.deepEqual(plain(reference.retained.map(s=>s.comment)),['Kept','Pin']);
    assert.doesNotMatch(JSON.stringify(input),/Existing manuscript|Private|not-for-the-wire/);
    const rows=Array.from({length:current.count},(_,i)=>spec('Generated '+(current.offset+i)));
    if(calls.length===2)rows[0].locked=true;
    return {rows};
  };
  const before=JSON.stringify(p);
  await assert.rejects(bp.outline(p,lib),/蓝图/);
  assert.equal(JSON.stringify(p),before);
  await bp.outline(p,lib);
  assert.deepEqual(calls.map(c=>[c.task,c.current.offset,c.current.count,c.profile]).slice(-2),[
    ['world-blueprint:outline',0,12,'writer'],['world-blueprint:outline',12,2,'writer']]);
  assert.equal(p.rows[13].comment,'Generated 13');assert.equal(p.rows[14].content,'Private');
  assert.equal(p.rows[15].comment,'Pin');
  for(const bad of [{rows:[]},{rows:[spec('')]},{rows:[spec('A',{position:'unknown'})]},
    {rows:[spec('A',{depth:-1})]},{rows:[spec('A',{keys:[1]})]},{rows:[spec('A',{source:'preset'})]}])
    assert.throws(()=>bp.validate('world-blueprint:outline',bad));
  for(const bad of [{content:''},{content:'a',keys:['p']},{content:['a']},{content:' ',reply:'x'}])
    assert.throws(()=>bp.validate('world-blueprint:entry',bad));
  app.NIJANModel.runTask=async(_task,{current})=>{
    p.rows[0].comment='New edit';return {rows:Array.from({length:current.count},()=>spec('Late'))};
  };
  await assert.rejects(bp.outline(p,lib),/变化/);
  assert.equal(p.rows[0].comment,'New edit');
});

test('local rows retain original whitespace, patched text, inherited triggers and literal preset replacements without a model',async()=>{
  const {app,bp,lib}=setup();
  const text='\r\n  First $&.\r\n\r\nLast.\r\n',doc={...app.TAWritingReferences.fromText('Source',text),id:0,edition:'one'};
  lib.writingReferences=[doc];
  const regular=bp.selectDocument(doc),patched={...bp.selectDocument(doc,'verbatim-patch'),id:'patched',
    replacements:[{from:'林微',to:'苏岚'}],patchedText:'苏岚 · Changed.\r\n'};
  const inherited=bp.extract(lib,0)[0];
  Object.assign(inherited,{source:'inherit',replacements:[{from:'风',to:'风$&'},{from:'潮',to:'浪'}]});
  const preset={...app.TAAuthoringPresets.fromEntry({...lib.worldBooks[0].entries[0],comment:'林微の港',
    content:'林微看见小微。',keys:['林微'],secondaryKeys:['小微']},['林微','小微']),id:0};
  lib.authoringPresets=[preset];
  const picked=bp.row();bp.attachPreset(picked,preset,lib.characters[0]);
  picked.replacements[1].to='小岚';
  const p=bp.project({materials:[regular,patched],rows:[{...spec('Original'),source:'verbatim',referenceId:'0'},
    {...spec('Revised'),source:'verbatim',referenceId:'patched'},inherited,picked]});
  let calls=0;
  app.NIJANModel.runTask=()=>{calls++;throw Error('no model');};
  await bp.queue(p,()=>lib).run();
  assert.equal(calls,0);
  assert.deepEqual(plain(p.rows.map(r=>r.content)),[text,'苏岚 · Changed.\r\n','  风$&从东方来。\r\n','苏岚看见小岚。']);
  assert.deepEqual(plain(p.rows.map(r=>r.locked)),[true,true,true,false]);
  assert.deepEqual(plain(p.rows[2].keys),['风$&向']);assert.equal(p.rows[2].comment,'浪汐');
  assert.deepEqual(plain(p.rows[2].secondaryKeys),['浪']);
  assert.deepEqual(plain(p.rows[3].keys),['苏岚']);assert.deepEqual(plain(p.rows[3].secondaryKeys),['小岚']);
  assert.equal(p.rows[3].depth,0);assert.equal(bp.residues(p.rows[3]).length,0);
  assert.equal(lib.worldBooks[0].entries[0].content,'  风从东方来。\r\n');
});

test('a regular reference selected for local insertion is masked in subsequent AI and preset requests',async()=>{
  const {app,bp,lib}=setup();
  const secret='Local passage '.repeat(90)+'PRIVATE END';
  const doc={...app.TAWritingReferences.fromText('Notes',secret),id:0,edition:'one'};
  lib.writingReferences=[doc];lib.characters[0].description=secret;lib.worldBooks[0].entries[2].content=secret;
  const preset={...app.TAAuthoringPresets.fromEntry({comment:'Old chart',content:'林微 in port'},['林微']),id:0};
  lib.authoringPresets=[preset];
  const p=bp.project({bookId:0,cardId:'0',profileId:'draft',materials:[bp.selectDocument(doc)],rows:[
    {...spec('Pin'),source:'verbatim',referenceId:'0'},spec('AI'),{...spec('Map'),source:'preset',presetId:'0',
      modelMode:'single',profileId:'other',adaptMode:'ai',replacements:[{from:'林微',to:'苏岚'}]}]});
  const calls=[];
  app.NIJANModel.runTask=async(task,input,options)=>{
    calls.push([task,options.profileId]);
    assert.doesNotMatch(JSON.stringify(input),/PRIVATE END|not-for-the-wire/);
    if(task==='preset:adapt'){
      assert.equal(input.book.entries.length,32);
      assert.ok(input.book.entries.every(e=>!e.content));
      assert.doesNotMatch(JSON.stringify(input),/Existing manuscript/);
      return {summary:'ok',adaptedContent:'林微 in port',adaptedKeys:['苏岚'],notes:''};
    }
    assert.equal(input.reference.references.length,0);
    assert.equal(Object.hasOwn(input.reference,'priorEntries'),false);
    assert.equal(input.priorEntries[0].content,undefined);
    assert.ok(input.priorEntries[0].summary.length<201);
    return {content:'Next entry.'};
  };
  await bp.queue(p,()=>lib).run();
  assert.deepEqual(calls,[['world-blueprint:entry','draft'],['preset:adapt','other']]);
  assert.equal(p.rows[0].content,secret);assert.equal(p.rows[1].content,'Next entry.');
  assert.equal(bp.residues(p.rows[2])[0].from,'林微');
  await assert.rejects(bp.commit(p),/旧名/);
});

test('same-hero and expanded names stay clean after repeated blueprint repairs, local checks and commit',async()=>{
  for(const target of ['林微','林微月']){
    const {app,bp,lib,live,commits}=setup();
    lib.characters[0].name=target;
    const preset=app.TAAuthoringPresets.fromEntry({comment:'林微的路标',category:'林微',content:'林微在雾港。',
      keys:['林微'],secondaryKeys:['林微']},['林微']);
    lib.authoringPresets=[preset];
    const slot=bp.row();bp.attachPreset(slot,preset,lib.characters[0]);
    const p=bp.project({title:'雾港',rows:[slot]});
    await bp.queue(p,()=>lib).run();
    const r=p.rows[0];
    assert.equal(r.content,target+'在雾港。');
    assert.deepEqual(plain(bp.residues(r)),[]);assert.deepEqual(plain(bp.health(p,lib).warnings),[]);
    r.content+='林微归来。';
    if(target!=='林微'){
      assert.equal(bp.residues(r)[0].start,7);
      await assert.rejects(bp.commit(p),/旧名/);assert.equal(commits.length,0);
    }
    bp.repair(r);
    const fixed=structuredClone(r);bp.repair(r);
    assert.deepEqual(plain(r),plain(fixed));
    assert.equal(r.content,target+'在雾港。'+target+'归来。');
    assert.equal(r.comment,target+'的路标');assert.deepEqual(plain(r.secondaryKeys),[target]);
    p.rows.push(bp.row(ready('邻近条目',target+'再次归来。')));
    assert.deepEqual(plain(bp.health(p,lib).warnings),[]);
    if(target!=='林微'){
      p.rows[1].content='林微再次归来。';assert.equal(bp.health(p,lib).warnings.length,1);
      p.rows[1].content=target+'再次归来。';
    }
    await bp.commit(p);assert.equal(live().worldBooks.at(-1).entries[0].content,r.content);
  }
});

test('an actual mocked Claude request keeps a byte-identical stable block and grows only the dynamic tail',async()=>{
  const {app,bp,lib,storage}=setup();
  const old=storage.get('nijan-model'),p=bp.project({title:'Harbor',overview:'海'.repeat(1600),cast:'苏岚',cardId:'0',
    rows:[ready('Earlier','Finished original.'),{...spec('Arrival'),instruction:'Show the gulls.'},spec('Departure')]});
  const requests=[];
  app.fetch=async(_url,init)=>{
    requests.push(JSON.parse(init.body));
    return Response.json({content:[{type:'text',text:JSON.stringify({content:'Manuscript '+requests.length})}],stop_reason:'end_turn'});
  };
  await bp.queue(p,()=>lib).run();
  assert.deepEqual(plain(p.rows.map(r=>r.content)),['Finished original.','Manuscript 1','Manuscript 2']);
  assert.equal(requests.length,2);
  const [req0Stable,req1Stable]=requests.map(request=>request.messages[0].content[0].text);
  assert.equal(req0Stable,req1Stable);
  for(const [i,request] of requests.entries()){
    const [stable,dynamic]=request.messages[0].content;
    assert.deepEqual(stable.cache_control,{type:'ephemeral'});
    assert.equal(dynamic.cache_control,undefined);
    const {card,reference}=JSON.parse(stable.text);
    assert.equal(card.id,0);assert.equal(reference.directory.length,3);
    assert.doesNotMatch(stable.text,/priorEntries|Finished original|Manuscript 1|Show the gulls|not-for-the-wire|profileId/);
    const tail=JSON.parse(dynamic.text);
    assert.deepEqual(Object.keys(tail),['priorEntries','current']);assert.equal(tail.current.slot,i+2);
    assert.equal(tail.priorEntries.length,i+1);
    assert.equal(tail.priorEntries[0].content,'Finished original.');
    if(i)assert.equal(tail.priorEntries[1].content,'Manuscript 1');
    assert.equal(tail.current.instruction,i?'':'Show the gulls.');
  }
  assert.equal(storage.get('nijan-model'),old);
  assert.equal(app.NIJANModel.history().at(-1).cacheMetadata.scene,'world-blueprint');
});

test('a card preset becomes a world entry without changing the serial prefix when local names change',async()=>{
  const {app,bp,lib}=setup(),calls=[];
  const preset=app.TAAuthoringPresets.fromCard({id:1,name:'林微',description:'林微在雾港。'},'description');
  lib.authoringPresets=[preset];
  const r=bp.row({comment:'林微的路标',adaptMode:'ai'});bp.attachPreset(r,preset,lib.characters[0]);
  const p=bp.project({cardId:0,rows:[spec('甲'),r,spec('乙')]});
  app.NIJANModel.runTask=async(task,input)=>{
    calls.push([task,plain(input)]);
    if(task==='preset:adapt')return {summary:'改配完成',adaptedKeys:['苏岚'],adaptedContent:'苏岚在雾港。',notes:''};
    return {content:input.current.comment};
  };
  await bp.queue(p,()=>lib).run();
  assert.deepEqual(calls.map(([name])=>name),['world-blueprint:entry','preset:adapt','world-blueprint:entry']);
  assert.equal(calls[1][1].preset.targetKind,'world_entry');
  assert.equal(Object.hasOwn(calls[1][1].preset,'targetField'),false);
  assert.equal(p.rows[1].comment,'苏岚的路标');assert.equal(calls[2][1].priorEntries[1].comment,'苏岚的路标');
  assert.deepEqual(calls[0][1].reference,calls[2][1].reference);
});

test('a short preamble before fenced JSON is recoverable but invalid entry fields cannot pass validation',async()=>{
  const {app,bp,lib}=setup(),p=bp.project({rows:[spec('雾港'),spec('渡口')]});
  const replies=[{content:'雾港起风。'},{content:'格式无效。',keys:['不允许']}];
  app.fetch=async()=>Response.json({content:[{type:'text',text:'已经写好。\n\x60\x60\x60json\n'+
    JSON.stringify(replies.shift())+'\n\x60\x60\x60'}],stop_reason:'end_turn'});
  await bp.queue(p,()=>lib).run();
  assert.deepEqual(plain(p.rows.map(row=>[row.state,row.content])),[['done','雾港起风。'],['error','']]);
});

test('missing credentials and preflight authorization failures stop a long queue after the first request',async()=>{
  for(const code of ['missing-key','auth-failed']){
    const {app,bp,lib}=setup(),p=bp.project({rows:aiRows(30)});
    let calls=0;
    app.NIJANModel.runTask=async()=>{calls++;throw Object.assign(Error(code),{code});};
    const q=bp.queue(p,()=>lib);await q.run();
    assert.equal(calls,1);assert.equal(q.running,false);assert.equal(p.rows[0].state,'error');
    assert.ok(p.rows.slice(1).every(r=>r.state==='idle'));
  }
});

test('serial queue isolates invalid output, timeouts, network and safety failures, stops on auth, and never overlaps rewrites',async()=>{
  for(const httpStatus of [401,403]){
    const {app,bp,lib}=setup(),p=bp.project({rows:aiRows(8),profileId:'default'});
    let active=0,maximum=0;
    const calls=[],errors=[new Error('timeout'),new Error('network'),null,Object.assign(Error('safety'),{code:'safety-blocked'})];
    app.NIJANModel.runTask=async(task,{current},opts)=>{
      const n=calls.length;
      calls.push({task,slot:current.slot,id:opts.profileId,note:current.instruction});
      maximum=Math.max(maximum,++active);
      try{
        await new Promise(resolve=>setImmediate(resolve));
        if(n===2)return {content:' '};
        if(errors[n])throw errors[n];
        if(n===6)throw Object.assign(Error('access'),{httpStatus});
        return {content:'Entry '+n};
      }finally{active--;}
    };
    const q=bp.queue(p,()=>lib);
    const first=q.run();
    await assert.rejects(q.run(),/运行/);await first;
    assert.equal(maximum,1);assert.equal(calls.length,7);
    assert.deepEqual(calls.map(c=>c.slot),[1,2,3,4,5,6,7]);
    assert.deepEqual(plain(p.rows.map(r=>r.state)),['error','error','error','error','done','done','error','idle']);
    assert.equal(p.rows[0].error,'timeout');assert.equal(p.rows[3].error,'safety');
    p.rows[4].locked=true;
    await assert.rejects(q.rewrite('4'),/锁/);
    assert.throws(()=>bp.edit(p.rows[4],'replaced'),/锁/);
    const rest=JSON.stringify(p.rows.slice(1));
    await q.rewrite('0',{profileId:'alternate',instruction:'add mist'});
    assert.deepEqual(calls.at(-1),{task:'world-blueprint:entry',slot:1,id:'alternate',note:'add mist'});
    assert.equal(JSON.stringify(p.rows.slice(1)),rest);
    await q.run();assert.equal(calls.length,9);assert.equal(p.rows[7].state,'done');
  }
});

test('pause, resume, abort, delayed responses and single-row reruns preserve the current text and serial order',async()=>{
  const {app,bp,lib}=setup(),p=bp.project({rows:aiRows(4)});
  const starts=[],gates=Array.from({length:4},deferred),seen=Array.from({length:4},deferred);
  app.NIJANModel.runTask=async(_task,{current},{signal})=>{
    const n=starts.length;
    starts.push({slot:current.slot,signal});seen[n].resolve();
    await gates[n].promise;
    return {content:'Answer '+n};
  };
  const q=bp.queue(p,()=>lib),run=q.run();
  await seen[0].promise;
  q.pause();gates[0].resolve();await new Promise(done=>setImmediate(done));
  assert.equal(q.paused,true);assert.equal(starts.length,1);assert.equal(p.rows[0].state,'done');
  q.resume();await seen[1].promise;
  bp.edit(p.rows[0],'Edited');
  await q.rewrite('0',{profileId:'retry'});
  assert.equal(q.pending(p.rows[0]),true);
  gates[1].resolve();await seen[2].promise;
  assert.deepEqual(starts.map(s=>s.slot),[1,2,1]);
  p.rows[0].content='A later edit'; // Simulate an editor outside this panel.
  gates[2].resolve();await seen[3].promise;
  assert.equal(p.rows[0].content,'A later edit');
  q.stop();assert.equal(starts[3].signal.aborted,true);
  gates[3].resolve();await run;
  assert.equal(p.rows[2].state,'idle');assert.equal(p.rows[2].content,'');
  assert.equal(p.rows[3].state,'idle');assert.equal(q.running,false);
  app.NIJANModel.runTask=async()=>({content:'Resumed'});
  await q.run();
  assert.deepEqual(plain(p.rows.map(r=>r.content)),['A later edit','Answer 1','Resumed','Resumed']);
});

test('relay keeps both switchable texts, a failed polish keeps the draft, and compact context respects the window',async()=>{
  const {app,bp,lib}=setup(),p=bp.project({relayEnabled:true,profileId:'base',polishProfileId:'finisher',
    rows:[ready('Long','Text'.repeat(6000)),spec('A'),{...spec('B'),modelMode:'relay',profileId:'solo',polishProfileId:'copy'},spec('C')]});
  const calls=[];
  app.NIJANModel.capabilities=()=>({context:7000});
  app.NIJANModel.runTask=async(_task,input,options)=>{
    const {current,priorEntries}=input;
    assert.equal(priorEntries[0].content,undefined);assert.equal(priorEntries[0].summary,'How ships enter.');
    calls.push([options.profileId,current.stage]);
    if(current.stage==='polish'){
      assert.equal(current.draft,current.comment+' draft');
      const saved=bp.load();assert.equal(saved.rows[current.slot-1].content,current.draft);
      if(current.comment==='B')throw Error('polish unavailable');
      return {content:current.comment+' final'};
    }
    return {content:current.comment+' draft'};
  };
  await bp.queue(p,()=>lib,()=>bp.save(p)).run();
  assert.deepEqual(calls,[['base','draft'],['finisher','polish'],['solo','draft'],['copy','polish'],['base','draft'],['finisher','polish']]);
  assert.equal(p.rows[1].content,'A final');bp.version(p.rows[1],'draft');assert.equal(p.rows[1].content,'A draft');
  bp.version(p.rows[1],'polished');assert.equal(p.rows[1].content,'A final');
  assert.equal(p.rows[2].content,'B draft');assert.equal(p.rows[2].state,'done');assert.equal(p.rows[2].warning,'polish unavailable');
  assert.equal(p.rows[3].content,'C final');
});

test('checkpoints survive restart, exclude credentials and images, reject stale windows, and isolate replacement libraries',async()=>{
  const {app,bp,storage,lib}=setup();
  const p=bp.project({cardId:0,bookId:'0',step:3,profileId:'writer',rows:[
    ready('Private','exact\r\n',{locked:true,id:0}),{...spec('Interrupted'),state:'running',id:'1'},
    {...spec('Blocked'),state:'error',error:'blocked',profileId:'other',id:'2'}]});
  p.card=lib.characters[0];p.apiKey='discard';p.rows[0].image='data:image/png;base64,abc';
  bp.save(p);
  assert.doesNotMatch(storage.get(bp.key),/apiKey|discard|data:image|not-for-the-wire|offline-fixture-only/);
  assert.equal(storage.has('tavern-atelier.library.v1'),false);
  const restored=bp.load(),other=bp.load();
  assert.equal(restored.bookId,'0');assert.equal(restored.cardId,0);assert.equal(restored.profileId,'writer');
  assert.equal(restored.step,3);assert.equal(restored.rows[0].locked,true);assert.equal(restored.rows[0].content,'exact\r\n');
  assert.equal(restored.rows[1].state,'idle');assert.equal(restored.rows[2].error,'blocked');
  assert.equal(restored.rows[2].profileId,'other');
  const seen=[];
  app.NIJANModel.runTask=async(_task,{current})=>{seen.push(current.comment);return {content:'Resumed'};};
  await bp.queue(restored,()=>lib,()=>bp.save(restored)).run();
  assert.deepEqual(seen,['Interrupted']);assert.equal(bp.load().rows[1].content,'Resumed');
  assert.throws(()=>bp.save(other),/窗口/);assert.throws(()=>bp.clear(other),/窗口/);
  for(const r of other.rows)r.selected=r.state==='done';
  await assert.rejects(bp.commit(other),/窗口/);
  assert.equal(app.TAUI.state.lib.worldBooks[0].entries.length,32);
  restored.overview='data:image/png;base64,abc';
  assert.throws(()=>bp.save(restored),/图片/);
  assert.doesNotMatch(storage.get(bp.key),/data:image/);
  app.TALibraryDB.identity=()=>'replacement';
  assert.equal(bp.load(),null);
  assert.throws(()=>bp.save(restored),/变化/);
  await assert.rejects(bp.commit(restored),/变化/);
  app.TALibraryDB.identity=()=>'local';
  const invalid=JSON.parse(storage.get(bp.key));
  invalid.project.rows[0].source='unknown';storage.set(bp.key,JSON.stringify(invalid));
  assert.throws(()=>bp.load(),/断点/);bp.clear();assert.equal(bp.load(),null);
});

test('local check reports dead entries, normalized keyword collisions, permanent costs and cross-row old names',()=>{
  const {bp,app,lib}=setup();
  const p=bp.project({rows:[
    ready('No trigger','Words',{keys:['   ']}),ready('A','日🌙',{constant:true,keys:['Pier','pier'],sourceNames:['林微']}),
    ready('B','林微 at dawn',{keys:[' pier ']}),ready('C','ignored',{selected:false,constant:true,keys:['PIER']})]});
  const result=bp.health(p,lib);
  assert.deepEqual(plain(result.orphans),['No trigger']);
  assert.deepEqual(plain(result.collisions),[{key:'pier',comments:['A','B']}]);
  assert.equal(result.chars,2);assert.equal(result.tokens,app.TAContext.estimate('日🌙').tokens);
  assert.equal(result.constants,1);assert.equal(result.warnings[0].comment,'B');
  assert.equal(result.warnings[0].from,'林微');assert.equal(result.warnings[0].start,0);
  p.bookId='0';p.rows[0].keys=['风向'];
  assert.ok(bp.health(p,lib).collisions.some(c=>c.key==='风向'));
});

test('independent studio checkpoints preserve editor recovery and never replace another session',()=>{
  const {bp}=setup();
  const editor=bp.project({title:'雾港'});bp.save(editor);
  const a=bp.project({title:'林微',rows:[{...spec('未完成'),state:'running'}]});
  let saved;
  const releaseA=bp.sessionCheckpoint(null,value=>{saved=value;});
  assert.equal(bp.load(),null);bp.save(a);
  assert.equal(bp.load().title,'林微');a.title='稍后手改';assert.equal(saved.title,'林微');releaseA();
  const releaseB=bp.sessionCheckpoint(null,()=>{});
  assert.equal(bp.load(),null);bp.save(bp.project({title:'苏岚'}));assert.equal(bp.load().title,'苏岚');releaseB();
  const reopenA=bp.sessionCheckpoint(saved,value=>{saved=value;});
  const restored=bp.load();
  assert.equal(restored.title,'林微');assert.equal(restored.rows[0].state,'idle');
  bp.clear(restored);assert.equal(saved,null);assert.equal(bp.load(),null);
  reopenA();assert.equal(bp.load().title,'雾港');
});

test('save and bind use a single history commit, preserve binding zero on demand and safely undo the exact change',async()=>{
  const {bp,store,lib,commits,live}=setup();
  const p=bp.project({title:'New',cardId:'0',overview:'A harbor',rows:[
    ready('New entry','  Original\r\n',{locked:true}),ready('Dropped','not selected',{selected:false})]});
  lib.characters[0].embeddedBookId=0;
  await assert.rejects(bp.commit(p),/绑定/);
  assert.equal(commits.length,0);
  const keep=await bp.commit(p,{bind:'keep'});assert.equal(live().characters[0].embeddedBookId,0);
  await bp.undo(keep);
  assert.equal(live().worldBooks.length,1);
  const receipt=await bp.commit(p,{bind:'replace',expectedBinding:'0'});
  assert.equal(commits.length,3);assert.equal(commits[2].snapshots[0].id,0);
  assert.equal(commits[2].snapshots[0].value.embeddedBookId,0);
  const book=store.byId(live().worldBooks,receipt.bookId);
  assert.equal(live().characters[0].embeddedBookId,book.id);assert.equal(book.entries.length,1);
  assert.equal(book.entries[0].content,'  Original\r\n');assert.equal(book.entries[0].locked,true);
  live().characters.push({id:'peer',name:'Peer',embeddedBookId:book.id});
  await assert.rejects(bp.undo(receipt),e=>e.code==='work-in-use');
  live().characters.pop();
  book.entries[0].content='Later edit';await assert.rejects(bp.undo(receipt),/改动/);
  book.entries[0].content='  Original\r\n';
  live().characters[0].name='Later name';
  await bp.undo(receipt);assert.equal(live().worldBooks.length,1);
  assert.equal(live().characters[0].name,'Later name');assert.equal(live().characters[0].embeddedBookId,0);
  delete live().characters[0].embeddedBookId;
  const first=await bp.commit(p);await bp.undo(first);
  assert.equal(Object.hasOwn(live().characters[0],'embeddedBookId'),false);
});

test('expansion appends only, protects existing locks and unknown fields, and undo rejects later references',async()=>{
  const {bp,app,lib,live,commits}=setup(),original=plain(lib.worldBooks[0]);
  const p=bp.project({bookId:'0',cardId:'0',rows:[ready('New','after',{locked:true})]});
  const receipt=await bp.commit(p);
  const book=live().worldBooks[0],added=book.entries.at(-1);
  assert.equal(added.locked,true);assert.equal(added.content,'after');assert.equal(book.entries.length,33);
  assert.deepEqual(plain(book.entries.slice(0,-1)),original.entries);
  assert.equal(commits.length,1);assert.deepEqual(plain(commits[0].snapshots[0].value),original);
  app.TAUI.state.replyReference={bookId:'0',entryIds:[added.id],scope:'selected'};
  await assert.rejects(bp.undo(receipt),/引用/);app.TAUI.state.replyReference=null;
  live().dialogueTests.push({id:'case',bookId:'0',expectations:[{id:added.id}]});
  await assert.rejects(bp.undo(receipt),/引用/);live().dialogueTests=[];
  book.entries[1].content='Independent edit';await bp.undo(receipt);
  assert.equal(live().worldBooks[0].entries.length,32);
  assert.equal(live().worldBooks[0].entries[1].content,'Independent edit');
  assert.deepEqual(plain(live().worldBooks[0].entries[0]),original.entries[0]);
  const current=live();app.TAUI.commitLibrary=async()=>{throw Error('write failed');};
  await assert.rejects(bp.commit(p),/write failed/);assert.equal(live(),current);
  assert.equal(live().worldBooks[0].entries.length,32);
});

test('a small window keeps the full directory and the most recent summaries within its remaining budget',async()=>{
  const {app,bp,lib}=setup();
  const p=bp.project({rows:[...Array.from({length:36},(_,i)=>
    ready('History '+i,'全'.repeat(5000),{summary:'史'.repeat(220)})),spec('Next')]});
  let observed;
  app.NIJANModel.capabilities=()=>({context:25000});
  app.NIJANModel.requestLimit=()=>21000;
  app.NIJANModel.runTask=async(_task,input)=>{
    observed=input;
    return {content:'Final entry.'};
  };
  await bp.queue(p,()=>lib).run();
  assert.equal(observed.reference.directory.length,37);
  const previous=observed.priorEntries;
  assert.ok(previous.length>0 && previous.length<36);
  assert.equal(previous.at(-1).comment,'History 35');
  assert.ok(previous.every((e,i)=>!e.content && e.summary==='史'.repeat(220) && (!i || previous[i-1].slot<e.slot)));
  assert.ok(JSON.stringify(observed).length<=21000);
  assert.equal(p.rows.at(-1).content,'Final entry.');
});

test('stopping a single rerun releases queued editors, skips their requests and keeps both prior versions',async()=>{
  const {app,bp,lib}=setup(),p=bp.project({rows:[ready('A','First',{id:0}),ready('B','Second',{id:1})]});
  const started=deferred(),calls=[],pending=new Map();
  app.NIJANModel.runTask=async(_task,{current},{signal})=>{
    calls.push(current.slot);
    return new Promise((_resolve,reject)=>{
      signal.addEventListener('abort',()=>reject(signal.reason),{once:true});started.resolve();
    });
  };
  const q=bp.queue(p,()=>lib,r=>{if(r)pending.set(r.id,q.pending(r));});
  const active=q.rewrite('0');await started.promise;
  await q.rewrite('1');assert.equal(pending.get(1),true);
  q.stop();await active;
  assert.equal(pending.get(1),false);assert.equal(q.running,false);
  assert.deepEqual(calls,[1]);assert.deepEqual(plain(p.rows.map(r=>r.content)),['First','Second']);
});

test('Gemini and Chat keep the current slot separate and scope output budgets to the selected profile',async()=>{
  for(const protocol of ['chat','gemini']){
    const {app,bp,lib}=setup(),requests=[];
    app.NIJANModel.save({protocol,model:'test-writer'});
    app.fetch=async(_url,init)=>{
      requests.push(JSON.parse(init.body));
      const text=JSON.stringify({content:'Written entry '+requests.length});
      return Response.json(protocol==='gemini'
        ?{candidates:[{content:{parts:[{text}]},finishReason:'STOP'}]}:{choices:[{message:{content:text},finish_reason:'stop'}]});
    };
    const p=bp.project({cardId:'0',rows:['short','standard','deep'].map(length=>spec('One '+length,{length,instruction:'current only'}))});
    await bp.queue(p,()=>lib).run();
    assert.deepEqual(plain(p.rows.map(r=>r.state)),['done','done','done']);
    assert.deepEqual(requests.map(b=>b.generationConfig?.maxOutputTokens ?? b.max_completion_tokens),[4096,8192,16384]);
    let first;
    for(const [i,body] of requests.entries()){
      const user=body.messages?.[1].content;
      const blocks=body.contents?.[0].parts;
      const prefix=user?.split('\n\n')[0] ?? blocks[0].text;
      const tail=JSON.parse(user ?? blocks[1].text);
      assert.doesNotMatch(prefix,/current only|cache_control/);
      assert.match(prefix,/"directory"/);
      first??=prefix;assert.equal(prefix,first);
      assert.doesNotMatch(prefix,/"priorEntries"/);
      assert.equal(tail.priorEntries.length,i);
      assert.equal(tail.current.instruction,'current only');assert.equal(tail.current.slot,i+1);
      if(blocks)assert.deepEqual(Object.keys(tail),['priorEntries','current']);
    }
  }
});
