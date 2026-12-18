import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import test from 'node:test';
import {deflateSync} from 'node:zlib';

const require=createRequire(import.meta.url);
const phrases={};
globalThis.TAI18n={
  t:key=>key,
  add(rows){for(const [key,row] of Object.entries(rows))Object.assign(phrases[key] ??= {},row);},
};
require('../js/ui-phrases.js');
require('../js/locales-ru-ko-th.js');
// The CommonJS entry point must supply the same ST rules as an application page.
const {TAImageExpressions:E,TAImageAdapters:A,TAImageClient:client,TAImageGallery:gallery}=require('../js/image-studio.js');
const {TAStBundle:bundle,TAStSyncMerge:merge}=globalThis;
require('../js/authoring-preview.js');
globalThis.TAUI={};
globalThis.TAStore=require('../js/store.js');
require('../js/work-editor-tools.js');
const {inspectStickers,stickerRule}=TAWorkEditorTools;
globalThis.TALibraryDB={identity:()=>'library-one'};
globalThis.TAPortraitImage={readable:async source=>!!TAPng.checkedChunks(bytes(source))};
const bytes=url=>Buffer.from(url.split(',')[1],'base64');
const dataUrl='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const sticker=(name,label)=>({name,label,dataUrl});
const sd={providerId:'sdwebui'};
const config=(providerId,extra)=>({providerId,key:'synthetic-key',...extra});
const batch=options=>E.createBatch({config:sd,mode:'sprites',items:[{label:'neutral'},{label:'joy'}],...options});
const statuses=job=>job.items.map(row=>row.status);
const reply=()=>Response.json({images:[dataUrl]});
const diagnostic=code=>Object.assign(new Error('private gateway text'),{code});

test('one ST vocabulary, complete six-language labels and editable expression templates',t=>{
  assert.equal(E.standard,require('../js/st-sync-merge.js').ST_DEFAULT_EXPRESSIONS);
  assert.equal(E.presets.all,E.standard);
  assert.equal(E.standard.length,28);
  assert.deepEqual(E.presets.common,['neutral','joy','anger','sadness','embarrassment','surprise']);
  assert.equal(new Set(E.presets.extended).size,12);
  for(const group of Object.values(E.presets))assert.ok(group.every(label=>E.standard.includes(label)));
  const keys=E.standard.map(label=>E.labelKey(label));
  assert.equal(new Set(keys).size,28);
  assert.equal(E.labelKey('joy'),'喜悦');
  assert.equal(E.labelKey('輕聲'),'輕聲');
  const sprites=E.template('sprites'),plain=E.template('chibi'),transparent=E.template('chibi',true);
  assert.match(sprites,/发型.*服装.*构图.*微表情.*眼神/);
  assert.match(plain,/二头身.*夸张表情.*纯色背景/);
  assert.match(transparent,/二头身.*透明背景/);
  for(const key of [...keys,sprites,plain,transparent]){
    assert.match(key,/\p{Script=Han}/u);
    for(const lang of ['en','ja','ru','ko','th'])assert.ok(phrases[key]?.[lang]?.trim(),key+' / '+lang);
  }
  t.mock.method(TAI18n,'t',key=>phrases[key].en);
  assert.match(E.template('chibi'),/chibi/i);
  assert.match(E.template('chibi',true),/transparent/i);
});

test('label boundaries agree with ST, reject macro delimiters, and fold case only after NFC',()=>{
  for(const label of [...E.standard,'0','⭐','同意','Café','a'.repeat(251),'图'.repeat(83)]){
    const valid=E.validateLabel(label);
    assert.equal(valid,label);
    const image=sticker(valid+'.png',valid);
    assert.equal(merge.expressionLabel(bundle.expressionFilename(image)),valid.toLowerCase());
    assert.equal(inspectStickers([image])[0].error,undefined);
  }
  for(const raw of ['',null,0,'a/b','a\\b','..','NUL','COM0','LPT¹','com9','conin$','conout$','PRN','CON',
    'constructor','__proto__','Prototype','toString','x-y','x.y','{{x','x}}','x:y','a?','<x>','x|','*','"',' x','x ',
    '\t','\u0081','\ud800','图'.repeat(84),'a'.repeat(252)]){
    assert.throws(()=>E.validateLabel(raw),{code:'invalid-label'},String(raw));
  }
  assert.equal(E.validateLabel('Cafe\u0301'),'Café');
  assert.throws(()=>E.validateLabel('JoY',E.standard),{code:'duplicate-label'});
  for(const labels of [['JOy','joy'],['Cafe\u0301','CAFÉ']]){
    assert.throws(()=>E.plan(labels),{code:'duplicate-label'});
    assert.throws(()=>batch({items:labels.map(label=>({label}))}),{code:'duplicate-label'});
  }
});

test('original and exported aliases share a collision budget, with no writes during planning',async()=>{
  const pack={id:0,mode:'both',stickers:[
    sticker('JOY.PNG','amusement'),sticker('ink-2.png','joy'),sticker('JOY-3.PNG','surprise'),sticker('Cafe\u0301.png'),
  ]};
  const before=structuredClone(pack),labels=['joy','CAFÉ','love'];
  for(const [strategy,names,statuses,indices] of [
    ['variant',['joy-4.png','CAFÉ-2.png','love.png'],['variant','variant','add'],[-1,-1,-1]],
    ['skip',['joy.png','CAFÉ.png','love.png'],['skip','skip','add'],[-1,-1,-1]],
    ['replace',['joy.png','CAFÉ.png','love.png'],['replace','replace','add'],[0,3,-1]],
  ]){
    const plan=E.plan(labels,pack,strategy);
    assert.deepEqual(plan.map(row=>row.label),labels);
    assert.deepEqual(plan.map(row=>row.name),names);
    assert.deepEqual(plan.map(row=>row.file),names);
    assert.deepEqual(plan.map(row=>row.status),statuses);
    assert.deepEqual(plan.map(row=>row.index),indices);
    const stickers=pack.stickers.slice();
    for(const row of plan){
      if(row.status==='skip')continue;
      const image=sticker(row.name,row.label);
      assert.equal(bundle.expressionFilename(image),row.file);
      if(row.status==='replace')stickers[row.index]=image;else stickers.push(image);
    }
    assert.ok(inspectStickers(stickers).every(row=>!row.error));
    assert.equal(new Set(stickerRule('Author',stickers).tags).size,stickers.length);
    const records=bundle.plan({stickerPacks:[{...pack,stickers}]},{id:'0',stickerPackId:0},null,
      {name:'Author',packs:['0'],quickReplies:[],expressions:[]});
    assert.deepEqual(bundle.expressionPreview(records).invalid,[]);
    const files=await bundle.materialize(records,async()=>bytes(dataUrl));
    assert.equal(files.length,stickers.length+1);
    bundle.validateFiles(files);
    assert.deepEqual(pack,before);
  }
  assert.equal(E.plan(['amusement'],pack,'replace')[0].index,0,'the exported alias also claims this slot');
  assert.throws(()=>E.plan(['joy','amusement'],pack,'replace'),{code:'ambiguous-conflict'});
  const aliases={stickers:[sticker('joy.png','anger'),sticker('neutral.png','joy')]};
  assert.throws(()=>E.plan(['joy'],aliases,'replace'),{code:'ambiguous-conflict'});
  assert.equal(E.plan(['joy'],aliases)[0].name,'joy-2.png');
  const long='x'.repeat(251);
  assert.throws(()=>E.plan([long],{stickers:[sticker(long+'.png')]}),{code:'invalid-label'});
  assert.throws(()=>E.plan(['joy'],pack,'overwrite'),{code:'invalid-params'});
  assert.throws(()=>E.plan(['joy'],{stickers:[null]}),{code:'invalid-pack'});
  assert.throws(()=>E.plan(['joy'],{stickers:[sticker('../portrait.png')]}),{code:'invalid-pack'});
});

test('D08 original, alias and extensionless ST collisions round-trip with skip, replace and variant',()=>{
  const st=require('../js/st-pack.js');
  const webp='data:image/webp;base64,UklGRjwAAABXRUJQVlA4IDAAAAAQAgCdASoBAAEAAUAmJaACdLoB+AH4AAPIAP7qKv/9581gOq/uNf+2hnVCX++YAAA=';
  const jpeg='data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAAB//EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AK4AzIT/2Q==';
  const old={name:'joy.webp',dataUrl:webp};
  const files=images=>images.map(image=>({path:'characters/Actor/'+bundle.expressionFilename(image),bytes:bytes(image.dataUrl)}));
  assert.throws(()=>st.serialize({files:files([old,sticker('joy.png')])}),{code:'duplicate'});
  assert.throws(()=>stickerRule('Actor',[old,sticker('joy.png')],true),/重复/);
  assert.equal(stickerRule('Actor',[old,sticker('joy.png')]).tags.length,2,'legacy local playback uses full filenames');
  for(const [image,label] of [[old,'joy'],[{name:'JOY.jpeg',dataUrl:jpeg},'joy'],[sticker('JOY.PNG'),'joy'],
    [{name:'smile.webp',label:'Joy',dataUrl:webp},'joy'],[{name:'Cafe\u0301.webp',dataUrl:webp},'CAFÉ']]){
    const pack={stickers:[image]};
    assert.ok(inspectStickers([image,sticker(label+'.png')]).every(row=>row.error));
    for(const strategy of ['skip','replace','variant']){
      const [step]=E.plan([label],pack,strategy),images=pack.stickers.slice();
      assert.equal(step.status,strategy);
      assert.equal(step.previous,bundle.expressionFilename(image));
      if(strategy==='replace'){assert.equal(step.index,0);images[step.index]=sticker(step.file,label);}
      if(strategy==='variant'){assert.equal(step.file,label+'-2.png');images.push(sticker(step.file,label));}
      assert.ok(inspectStickers(images).every(row=>!row.error));
      const source=st.serialize({files:files(images)});
      assert.deepEqual(st.parse(source).expressions.map(row=>row.name),images.map(bundle.expressionFilename));
    }
  }
  assert.equal(E.plan(['joy'],{stickers:[old,{name:'joy-2.jpg',dataUrl:jpeg}]})[0].file,'joy-3.png');
  assert.throws(()=>E.plan(['joy'],{stickers:[old,sticker('joy.png','smile')]},'replace'),{code:'ambiguous-conflict'});
});

test('D09 shared alias preview honors indirect readers, native identity, language and manual changes',t=>{
  require('../js/entry-impact.js');
  const decoder=globalThis.TAPortraitImage;
  t.after(()=>{globalThis.TAPortraitImage=decoder;});
  require('../js/formats.js');
  const pack={id:0,name:'Cloud',mode:'both',stickers:[sticker('joy.png','amusement')]};
  const plan=E.plan(['joy'],pack,'replace');
  const cards=[{id:0,name:'First',stickerPackId:'0',embeddedBookId:0},{id:'00',name:'Reader',embeddedBookId:'0'},
    {id:2,name:'Unrelated',stickerPackId:'other'}];
  const source={stickerPackId:0,characterId:'00',bookId:'0'};
  const {tags,...rule}=stickerRule('Reader',pack.stickers);
  const translate=(key,fields={},locale='en')=>locale+'-'+key+(fields.tags ?? '');
  t.mock.method(TAI18n,'t',translate);
  const entry={id:0,workSource:{...source},enabled:false,constant:true,selective:false,
    content:translate('sticker.instructions',{tags:tags.join(' ')},'ja'),comment:'ja-贴纸规则 · Cloud'};
  const script={...rule,id:'0',stId:'quilvori-sticker-stable',scriptName:'ja-贴纸显示 · Reader · Cloud',
    disabled:true,workSource:{...source,entryIds:['0']}};
  const lib={characters:cards,worldBooks:[{id:0,name:'Shared book',stickerPackId:0,entries:[entry]}],
    stickerPacks:[pack],regexScripts:[script]};
  const before=structuredClone(lib),impact=E.packImpact(lib,pack,plan);
  assert.deepEqual(impact.cards.map(row=>row.id),[0,'00']);
  assert.deepEqual(impact.books.map(row=>row.id),[0]);
  assert.deepEqual(impact.renames,[{from:'amusement.png',to:'joy.png'}]);
  assert.equal(impact.blocked,false);assert.equal(impact.updates.length,1);
  const edit=impact.updates[0];
  assert.deepEqual([edit.characterId,edit.bookId,edit.entryId,edit.scriptId],['00',0,0,'0']);
  assert.equal(edit.content,'ja-sticker.instructions[表情:joy]');
  assert.match(edit.replaceString,/Reader\/joy\.png/);
  assert.equal(E.packImpact(lib,pack,E.plan(['joy'],pack,'variant')),null);
  assert.equal(E.packImpact(lib,pack,E.plan(['joy'],pack,'skip')),null);
  assert.deepEqual(lib,before);
  for(const mutate of [
    (e,s)=>{e.content+=' manual';},(e,s)=>{e.comment='author';},(e,s)=>{s.replaceString+=' manual';},
    (e,s)=>{s.workSource.entryIds=[];},(e,s)=>{s.stId='custom';},(e,s)=>{s.placement=[1];},
    (e,s,l)=>{l.regexScripts.push({...s,id:4,workSource:{}});},
    (e,s,l)=>{l.worldBooks[0].entries.push({...e,id:5});},
  ]){
    const changed=structuredClone(lib);mutate(changed.worldBooks[0].entries[0],changed.regexScripts[0],changed);
    assert.equal(E.packImpact(changed,pack,plan).blocked,true);
  }
});

test('a full native pack reserves the required card file and still permits precise replacements',()=>{
  const pack={stickers:Array.from({length:bundle.maxFiles-1},(_,i)=>sticker('frame'+i+'.png'))};
  const [row]=E.plan(['frame0'],pack,'replace');
  assert.equal(row.index,0);
  assert.equal(E.plan(['frame0'],pack,'skip')[0].status,'skip');
  assert.throws(()=>E.plan(['frame0'],pack,'variant'),{code:'too-large'});
  assert.throws(()=>E.plan(['joy'],pack),{code:'too-large'});
});

test('provider recommendations result in actual reference-bearing request plans for a single picture',async t=>{
  const comfy=config('comfyui',{key:'',workflow:JSON.stringify({
    6:{class_type:'CLIPTextEncode',inputs:{text:''}},8:{class_type:'LoadImage',inputs:{image:'old.png'}},
  }),bindings:{prompt:'6.inputs.text',image:'8.inputs.image'}});
  const plans=[];
  t.mock.method(client,'generate',async (cfg,params,opts)=>{
    plans.push({params,opts,request:A.build(cfg,params,'',cfg.providerId==='comfyui'?'portrait.png':'')});
    return [{dataUrl,seed:params.seed}];
  });
  for(const [cfg,mode] of [
    [config('novelai'),'character_reference'],[config('gemini'),'inlineData'],[config('vertexai'),'inlineData'],
    [config('openai'),'edits'],[config('custom',{baseUrl:'http://127.0.0.1:9090/v1',model:'fixture'}),'edits'],
    [config('ark'),'image'],[config('siliconflow'),'image'],[sd,'img2img'],[comfy,'bindings.image'],
  ]){
    assert.deepEqual(E.referencePlan(cfg),{mode,supported:true,code:''});
    const job=batch({config:cfg,reference:dataUrl,profileId:'saved-profile',items:[{label:'joy',seed:0}]});
    await job.run();
    assert.deepEqual(statuses(job),['done'],cfg.providerId);
    const {params,opts,request}=plans.at(-1);
    assert.equal(opts.profileId,'saved-profile');assert.ok(opts.signal instanceof AbortSignal);
    assert.equal(params.count,1);assert.equal(params.seed,0);assert.equal(params.aspectRatio,'2:3');
    assert.deepEqual(params.references,[{dataUrl}]);
    const body=request.body && JSON.parse(request.body);
    if(mode==='character_reference'){
      assert.equal(params.referenceMode,mode);
      assert.deepEqual(body.parameters.director_reference_images,[dataUrl.split(',')[1]]);
    }else if(mode==='inlineData')assert.equal(body.contents[0].parts[0].inlineData.data,dataUrl.split(',')[1]);
    else if(mode==='edits'){
      assert.match(request.url,/\/images\/edits$/);
      assert.deepEqual(Buffer.from(request.multipart.find(row=>row.name==='image').value),bytes(dataUrl));
    }else if(mode==='img2img'){
      assert.match(request.url,/\/img2img$/);
      assert.deepEqual(body.init_images,[dataUrl.split(',')[1]]);
    }else if(mode==='bindings.image')assert.equal(body.prompt[8].inputs.image,'portrait.png');
    else assert.equal(body.image,dataUrl);
  }
  const count=plans.length;
  for(const [cfg,code] of [
    [config('openai',{model:'dall-e-3'}),'unsupported-reference'],[config('xai'),'unsupported-reference'],
    [config('ark',{model:'doubao-seedream-3-0-t2i-250415'}),'unsupported-reference'],
    [{...comfy,bindings:{prompt:'6.inputs.text'}},'unsupported-reference'],
    [{...comfy,bindings:{...comfy.bindings,image:'9.inputs.image'}},'invalid-workflow'],
    [config('unknown'),'invalid-provider'],
  ]){
    assert.equal(E.referencePlan(cfg).code,code);
    assert.throws(()=>batch({config:cfg,reference:dataUrl}),{code});
  }
  assert.equal(plans.length,count,'a selected reference must never become an unconditioned request');
});

test('serial execution isolates failures and retries with author edits, seed zero or a fresh seed',async t=>{
  const calls=[],changes=[];
  let active=0,peak=0;
  t.mock.method(client,'generate',async (_cfg,p)=>{
    peak=Math.max(peak,++active);calls.push(p);
    await new Promise(resolve=>setImmediate(resolve));
    active--;
    if(calls.length===2 || calls.length===8)throw diagnostic('safety-blocked');
    if(calls.length===3)throw diagnostic('timeout');
    if(calls.length===4)throw diagnostic('secret-echo');
    return [{dataUrl,seed:p.seed}];
  });
  const items=['joy','fear','anger','surprise','wink'].map((label,i)=>({label,seed:i,prompt:'tune-'+i}));
  const job=batch({mode:'chibi',transparent:true,items,base:'indigo hair',template:'custom sticker',
    negativePrompt:'no lettering',onChange:row=>changes.push([row.label,row.status])});
  assert.deepEqual(statuses(job),items.map(()=>'pending'));
  items[0].prompt='external edit';
  const running=job.run();
  await assert.rejects(job.run(),{code:'invalid-params'});
  await assert.rejects(job.retry('joy'),{code:'invalid-params'});
  await running;
  assert.equal(peak,1);
  assert.deepEqual(statuses(job),['done','failed','failed','failed','done']);
  assert.deepEqual(job.items.map(row=>row.code),[undefined,'safety-blocked','timeout','network',undefined]);
  assert.ok(calls.every(p=>p.count===1 && p.transparent && p.aspectRatio==='1:1' && p.negativePrompt==='no lettering'));
  assert.equal(calls[0].prompt,'indigo hair\ncustom sticker\njoy\ntune-0');
  assert.deepEqual(changes,job.items.flatMap(row=>[[row.label,'running'],[row.label,row.status]]));
  assert.doesNotMatch(JSON.stringify(job.items),/private gateway|secret-echo/);
  const first=job.items[0].output;
  await job.retry('fear',{prompt:'wide eyes',seed:0});
  assert.equal(calls.length,6);assert.equal(calls[5].seed,0);
  assert.match(calls[5].prompt,/fear\nwide eyes$/);
  await job.retry('fear');
  assert.notEqual(calls[6].seed,0);
  const previous=job.items[1].output;
  await job.retry('fear');
  assert.equal(job.items[1].status,'failed');
  assert.equal(job.items[1].output,previous);
  assert.equal(job.items[0].output,first);
  await job.run();
  assert.equal(calls.length,8,'run never repeats a paid result');
  await assert.rejects(job.retry('missing'),{code:'invalid-params'});
  await assert.rejects(job.retry('fear',{seed:2**32}),{code:'invalid-params'});
});

test('P06 global 401, 429 and 503 halt a 28-item batch, preserve paid images and allow explicit retries',async t=>{
  const items=E.standard.map(label=>({label}));
  for(const [status,code,delay] of [[401,'auth-failed',undefined],[429,'quota',60000],[503,'request-failed',60000]]){
    for(const at of [1,2]){
      let calls=0;
      const transport=t.mock.method(globalThis,'fetch',async()=>++calls!==at?reply():
        Response.json({message:'DO-NOT-SHOW'},{status,headers:{'Retry-After':'120'}}));
      const job=batch({items});await job.run();
      assert.equal(calls,at);assert.equal(job.halt.code,code);assert.equal(job.halt.retryAfterMs,delay);
      assert.equal(job.items[at-1].code,code);assert.equal(job.items[at-1].status,'failed');
      assert.ok(job.items.slice(at).every(item=>item.status==='skipped' && !item.output));
      assert.doesNotMatch(JSON.stringify(job),/DO-NOT-SHOW/);
      const completed=job.items[0].output;
      if(at===2)assert.equal(completed.dataUrl,dataUrl);
      job.stop();await job.run();assert.equal(calls,at);
      await job.retry(items[at-1].label);await job.retry(items.at(-1).label);
      assert.equal(calls,at+2);assert.equal(job.halt,undefined);
      assert.equal(job.items[at-1].status,'done');assert.equal(job.items.at(-1).status,'done');
      if(at===2)assert.equal(job.items[0].output,completed);
      transport.mock.restore();
    }
  }
  let calls=0;
  t.mock.method(globalThis,'fetch',async()=>++calls===1?Response.json({error:{message:'content_filter'}},{status:400}):reply());
  const allowed=batch({});await allowed.run();
  assert.deepEqual(statuses(allowed),['failed','done']);assert.equal(allowed.halt,undefined);
});

test('batch limits, unsafe authored prompts and source validation run before the request leaves the client',async t=>{
  const calls=t.mock.method(globalThis,'fetch',async()=>reply());
  assert.throws(()=>batch({items:[]}),{code:'invalid-params'});
  const items=Array.from({length:E.maxItems+1},(_,index)=>({label:'frame'+index}));
  assert.throws(()=>batch({items}),{code:'invalid-params'});
  assert.throws(()=>batch({items:[{label:'joy',seed:1.5}]}),{code:'invalid-params'});
  const unsafe=batch({config:config('openai'),items:[
    {label:'joy',prompt:'Authorization: Bearer top-secret'},
    {label:'fear',prompt:'a hat with synthetic-key'},
  ]});
  await unsafe.run();
  assert.deepEqual(unsafe.items.map(row=>row.code),['unsafe-input','unsafe-input']);
  const invalid=batch({reference:'data:image/png;base64,AAAA'});
  await invalid.run();
  assert.deepEqual(invalid.items.map(row=>row.code),['invalid-image','invalid-image']);
  assert.equal(calls.mock.callCount(),0);
});

test('stop cancels the live transport, skips pending work and keeps completed PNGs available',async t=>{
  const began=Promise.withResolvers(),signals=[];
  t.mock.method(globalThis,'fetch',async (_url,{signal})=>{
    signals.push(signal);
    if(signals.length!==2)return reply();
    began.resolve();
    return new Promise((_resolve,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));
  });
  const job=batch({items:[{label:'joy'},{label:'neutral'},{label:'sadness'}]});
  const running=job.run();
  await began.promise;
  assert.deepEqual(statuses(job),['done','running','pending']);
  job.stop();
  await running;
  assert.equal(signals.length,2);assert.ok(signals[1].aborted);
  assert.deepEqual(statuses(job),['done','skipped','skipped']);
  const previous=job.items[0].output;
  assert.equal(previous.dataUrl,dataUrl);
  await job.retry('neutral',{seed:0});
  assert.deepEqual(statuses(job),['done','done','skipped']);
  assert.equal(job.items[0].output,previous);assert.equal(job.items[1].output.seed,0);
  const aborted=batch({signal:AbortSignal.abort()});
  await aborted.run();
  assert.deepEqual(statuses(aborted),['skipped','skipped']);
  assert.equal(signals.length,3);
});

test('replacement before, during or after one request rejects the batch and never publishes a stale reply',async t=>{
  let owner=0;
  t.mock.method(TALibraryDB,'identity',()=>owner);
  const calls=t.mock.method(client,'generate',async()=>{
    owner++;return [{dataUrl}];
  });
  const before=batch({});
  owner++;
  await assert.rejects(before.run(),{code:'library-changed'});
  assert.equal(calls.mock.callCount(),0);
  const after=batch({});
  await assert.rejects(after.run(),{code:'library-changed'});
  assert.equal(calls.mock.callCount(),1);
  assert.ok(after.items.every(row=>row.status==='skipped' && !row.output));
  await assert.rejects(after.retry('joy'),{code:'library-changed'});
  calls.mock.restore();
  for(const clear of [false,true]){
    const began=Promise.withResolvers();
    const transport=t.mock.method(globalThis,'fetch',(_url,{signal})=>new Promise((_resolve,reject)=>{
      began.resolve(signal);
      signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
    }));
    const job=batch({}), observed=assert.rejects(job.run(),{code:'library-changed'});
    const signal=await began.promise;
    if(clear)assert.ok(await gallery.clearForLibrary());
    else owner++;
    await observed;
    assert.ok(signal.aborted);assert.equal(transport.mock.callCount(),1);
    assert.deepEqual(statuses(job),['skipped','skipped']);
    transport.mock.restore();
  }
});

test('retry on a new queue runs just one label, and a stale database revision cannot be retried',async t=>{
  const calls=t.mock.method(client,'generate',async (_cfg,p)=>{
    if(p.seed===7)throw diagnostic('library-changed');
    return [{dataUrl,seed:p.seed}];
  });
  const job=batch({});
  await job.retry('joy',{seed:0,prompt:'big smile'});
  assert.equal(calls.mock.callCount(),1);
  assert.deepEqual(statuses(job),['pending','done']);
  const first=job.items[1].output;
  await assert.rejects(job.retry('joy',{seed:7}),{code:'library-changed'});
  await assert.rejects(job.run(),{code:'library-changed'});
  await assert.rejects(job.retry('neutral'),{code:'library-changed'});
  assert.equal(calls.mock.callCount(),2);
  assert.equal(job.items[1].output,first);
});

test('external abort during a request ignores even a late successful reply',async t=>{
  const controller=new AbortController(),started=Promise.withResolvers(),response=Promise.withResolvers();
  const calls=t.mock.method(client,'generate',async (_cfg,_params,{signal})=>{
    started.resolve(signal);return response.promise;
  });
  const job=batch({signal:controller.signal}),running=job.run();
  const inner=await started.promise;
  controller.abort();
  assert.ok(inner.aborted);
  response.resolve([{dataUrl}]);
  await running;
  assert.deepEqual(statuses(job),['skipped','skipped']);
  assert.ok(job.items.every(row=>!row.output));
  assert.equal(calls.mock.callCount(),1);
});

function chunk(kind,data) {
  const raw=Buffer.alloc(data.length+12);
  raw.writeUInt32BE(data.length);raw.write(kind,4);data.copy(raw,8);
  raw.writeUInt32BE(TAPng.crc32(raw.subarray(4,-4)),raw.length-4);
  return raw;
}
// Store the scanlines without deflate compression to cross both limits predictably.
function raster(width,height) {
  const header=Buffer.alloc(13);
  header.writeUInt32BE(width);header.writeUInt32BE(height,4);header[8]=8;header[9]=6;
  const rows=Buffer.alloc(height*(width*4+1));
  return Buffer.concat([bytes(dataUrl).subarray(0,8),chunk('IHDR',header),chunk('tEXt',Buffer.from('chara\0private')),
    chunk('IDAT',deflateSync(rows,{level:0})),chunk('IEND',Buffer.alloc(0))]);
}
test('compression uses the portrait ladder, preserves aspect, strips metadata and emits ST-valid PNGs',async t=>{
  const draws=[],closed=[];
  globalThis.createImageBitmap=async blob=>{
    const source=Buffer.from(await blob.arrayBuffer());
    return {width:source.readUInt32BE(16),height:source.readUInt32BE(20),close(){closed.push(true);}};
  };
  globalThis.OffscreenCanvas=class {
    getContext(){return {drawImage:(...args)=>draws.push(args.slice(1))};}
    async convertToBlob({type}){return new Blob([raster(this.width,this.height)],{type});}
  };
  t.after(()=>{delete globalThis.createImageBitmap;delete globalThis.OffscreenCanvas;});
  const source={dataUrl:A.dataUrl(raster(640,640)),bytes:1,width:1,height:1,key:'discard-me'};
  for(const [tier,expected,limit] of [['standard',448,1_000_000],['compact',352,500_000],['original',640,Infinity]]){
    const [png,small]=await E.compress([source,{dataUrl}],tier);
    assert.equal(png.width,expected);assert.equal(png.height,expected);
    assert.deepEqual(Object.keys(png).sort(),['bytes','dataUrl','height','width']);
    assert.equal(png.bytes,bytes(png.dataUrl).length);assert.ok(png.bytes<=limit);
    assert.ok(!bytes(png.dataUrl).includes(Buffer.from('chara')));
    assert.equal(small.dataUrl,dataUrl);
    bundle.checkImage('joy.png',bytes(png.dataUrl),true);
  }
  const [long]=await E.compress([{dataUrl:A.dataUrl(raster(1601,8))}],'original');
  assert.equal(long.width,1600);assert.equal(long.height,8);
  assert.equal(closed.length,3);
  assert.deepEqual(draws.at(-1),[0,0,1601,8,0,0,1600,8]);
  await assert.rejects(E.compress([source],'unsupported'),{code:'invalid-params'});
  await assert.rejects(E.compress([source],'standard',AbortSignal.abort()),{code:'cancelled'});
  await assert.rejects(E.compress([{dataUrl:'data:image/png;base64,AAAA'}]),{code:'invalid-image'});
});

test('a validated provider output cannot cross library identity through the compression helper',async t=>{
  t.mock.method(globalThis,'fetch',async()=>reply());
  const [output]=await client.generate(sd,{prompt:'portrait'});
  assert.equal((await E.compress([output]))[0].dataUrl,dataUrl);
  t.mock.method(TALibraryDB,'identity',()=>'library-two');
  await assert.rejects(E.compress([output]),{code:'library-changed'});
});

test('D02 normal gallery clear leaves both in-flight and completed expression outputs eligible in this library',async t=>{
  const entered=Promise.withResolvers(),gate=Promise.withResolvers();
  const calls=t.mock.method(globalThis,'fetch',async(_url,{signal})=>{
    entered.resolve(signal);await gate.promise;return reply();
  });
  await gallery.add({dataUrl});
  const job=batch({}),running=job.run();
  const result=running.then(()=>true,err=>err.code);
  const signal=await entered.promise;
  try{await gallery.clear();assert.equal(signal.aborted,false);}
  finally{gate.resolve();await result;}
  assert.equal(await result,true);
  assert.equal(calls.mock.callCount(),2);
  assert.deepEqual(statuses(job),['done','done']);
  await gallery.add({dataUrl});await gallery.clear();
  assert.equal((await gallery.list()).length,0);
  const outputs=job.items.map(item=>item.output);
  assert.deepEqual((await E.compress(outputs)).map(item=>item.dataUrl),[dataUrl,dataUrl]);
  t.mock.method(TALibraryDB,'identity',()=>'library-after-replacement');
  await assert.rejects(E.compress(outputs),{code:'library-changed'});
  await assert.rejects(job.retry('joy'),{code:'library-changed'});
});

test('S04 batch prompts check text credentials and standalone short values without changing ordinary labels',async t=>{
  const sent=[];
  t.mock.method(globalThis,'fetch',async(_url,init)=>{sent.push(JSON.parse(init.body));return reply();});
  globalThis.NIJANModel={load:()=>({key:'writer-key-fixture',vertexProxyKey:'proxy-fixture',
    customHeaders:[{name:'X-Route',value:'326577'}]})};
  t.after(()=>{delete globalThis.NIJANModel;});
  const queue=batch({items:[{label:'joy',prompt:'ink writer-key-fixture'},{label:'fear',prompt:'route 326577 for portrait'},
    {label:'love',prompt:'ink proxy-fixture'},{label:'smile',prompt:'model-326577-v1, 12326577'}]});
  await queue.run();
  assert.deepEqual(queue.items.map(row=>row.code),['unsafe-input','unsafe-input','unsafe-input',undefined]);
  assert.equal(sent.length,1);assert.match(sent[0].prompt,/model-326577-v1, 12326577/);
  assert.doesNotMatch(JSON.stringify(sent),/writer-key-fixture|proxy-fixture|route 326577/);
  for(const change of [{negativePrompt:'writer-key-fixture'},{base:'route 326577'},{template:'ink proxy-fixture'}]){
    const unsafe=batch(change);await unsafe.run();assert.ok(unsafe.items.every(row=>row.code==='unsafe-input'));
  }
  assert.equal(sent.length,1);
});

test('S03 U02 a revoked profile stops a batch before subsequent items can request more images',async t=>{
  const calls=t.mock.method(client,'generate',async()=>{throw diagnostic('profile-changed');});
  const job=batch({});
  await assert.rejects(job.run(),{code:'profile-changed'});
  assert.equal(calls.mock.callCount(),1);assert.equal(job.items[1].status,'skipped');
  assert.ok(job.items.every(item=>!item.output));
});

test('D16 selected quick-reply entries, saved replies and tests protect a new sticker rule across ID spellings',()=>{
  require('../js/entry-impact.js');
  const check=(ref,extra={})=>TAEntryImpact.referencesEntries({worldBooks:[{id:0,entries:[{id:0},{id:'other'}]}],...extra},'0',[0],ref);
  const ref={bookId:0,scope:'selected',entryIds:['0']};
  assert.equal(check(ref),true);
  assert.equal(check({...ref,bookId:1}),false);
  assert.equal(check({...ref,scope:'relevant'}),false);
  assert.equal(check({...ref,entryIds:['other']}),false);
  assert.equal(check(null,{quickReplySets:[{id:'reply',workSource:ref}]}),true);
  assert.equal(check(null,{dialogueTests:[{id:0,bookId:'0',expectations:[{id:'0'}]}]}),true);
  assert.equal(check(null),false);
});
