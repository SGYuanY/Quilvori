import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {deflateSync} from 'node:zlib';
import {webcrypto} from 'node:crypto';
import vm from 'node:vm';
import {zipSync} from 'fflate';
import {createDownloader} from '../electron/remote-import.js';
import {createModelTransport} from '../electron/model-transport.js';
import navigation from '../electron/navigation.js';

const require=createRequire(import.meta.url);
require('../js/png.js');
const {TAImageProviders:P, TAImageAdapters:A, TAImageZip:Z}=require('../js/image-studio.js');
const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
const encoded=value=>Buffer.from(JSON.stringify(value));
const chunk=(type,data)=>{
  const bytes=Buffer.alloc(12+data.length);
  bytes.writeUInt32BE(data.length);bytes.write(type,4);data.copy(bytes,8);
  bytes.writeUInt32BE(TAPng.crc32(bytes.subarray(4,-4)),bytes.length-4);
  return bytes;
};
function raster(width=2,height=3) {
  const header=Buffer.alloc(13);
  header.writeUInt32BE(width);header.writeUInt32BE(height,4);header[8]=8;header[9]=6;
  const pixels=Buffer.alloc(height*(width*4+1),255);
  for (let row=0;row<height;row++) pixels[row*(width*4+1)]=0;
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),
    chunk('IDAT',deflateSync(pixels)),chunk('IEND',Buffer.alloc(0))]);
}
const png=raster(), b64=png.toString('base64'), dataUrl='data:image/png;base64,'+b64;
const reference={dataUrl,name:'画室.png'}, svg=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>');
const params={prompt:'a lighthouse',negativePrompt:'lettering',width:768,height:1152,steps:24,cfg:5,
  seed:0,count:1,aspectRatio:'2:3',imageSize:'1K'};
const key='image-fixture-key';
const config=(providerId,extra={})=>({providerId,key,model:P.getProvider(providerId).models[0],...extra});
const code=pattern=>err=>pattern.test(err.code || err.message);
const parse=request=>JSON.parse(request.body);

test('all trusted pages share the isolated image bundle and stylesheet exactly once',()=>{
  for (const name of navigation.appPages) {
    const html=read(name);
    assert.equal(html.split('js/image-studio.js').length,2,name);
    assert.equal(html.split('css/image-studio.css').length,2,name);
    assert.ok(html.indexOf('js/model-providers.js')<html.indexOf('js/image-studio.js'));
    assert.ok(html.indexOf('js/image-studio.js')<html.indexOf('js/views.js'));
  }
  assert.doesNotMatch(read('js/authoring-preview.js'),/namespace TAImageProviders|TAImageAdapters\.build/);
});

test('four groups, exact built-in choices, custom IDs and local-only key exemption',()=>{
  assert.equal(P.groups.length,4);
  assert.deepEqual(P.providers.map(p=>p.id).sort(),
    ['ark','comfyui','custom','gemini','novelai','openai','sdwebui','siliconflow','vertexai','xai']);
  for (const model of ['nai-diffusion-4-5-full','nai-diffusion-4-5-curated','nai-diffusion-5-full','nai-diffusion-5-curated'])
    assert.ok(P.getProvider('novelai').models.includes(model));
  for (const id of ['gemini','vertexai']) {
    const {models}=P.getProvider(id);
    assert.equal(models[0],'gemini-nano-banana-2.1');
    for (const model of ['gemini-3.1-flash-image','gemini-3.1-flash-lite-image','gemini-3-pro-image','gemini-2.5-flash-image'])
      assert.ok(models.includes(model));
  }
  for (const id of ['sdwebui','comfyui']) {
    assert.equal(P.getProvider(id).allowEmptyKey,true);
    for (const baseUrl of ['http://localhost:8188','http://127.0.0.1:7860','http://[::1]:7860']) {
      assert.ok(P.isLoopback(baseUrl));P.validateConfig(config(id,{baseUrl,key:''}),false);
    }
    for (const baseUrl of ['https://localhost.example.org','https://127.0.0.1.example.org','https://example.org','http://192.168.1.3'])
      assert.throws(()=>P.validateConfig(config(id,{baseUrl,key:''}),false),baseUrl);
  }
  for (const item of P.providers.filter(p=>!p.allowEmptyKey))
    assert.throws(()=>P.validateConfig(config(item.id,{key:'',baseUrl:'https://provider.example/v1'})),item.id);
  const custom=config('custom',{model:'my-illustrator',baseUrl:'https://art.example/v1'});
  P.validateConfig(custom);
  for (const baseUrl of ['file:///local','javascript:alert(1)','http://art.example','https://user:pass@art.example',
      'https://art.example/?api_key=secret','https://art.example/#secret'])
    assert.throws(()=>P.validateConfig({...custom,baseUrl}),baseUrl);
  for (const name of ['Host','Content-Length','X-Forwarded-Host','Cookie','Authorization','X-Goog-Api-Key','X_GoogApiKey',
      'Connection','Content-Type','Sec-Fetch-Site','__proto__','Not a header'])
    assert.throws(()=>P.validateHeaders([{name,value:'x'}]),name);
  assert.throws(()=>P.validateHeaders([{name:'X-Test',value:'a\r\nb'}]));
  assert.throws(()=>P.validateHeaders([{name:'X-Test',value:'a'},{name:'x-test',value:'b'}]));
  assert.equal(P.validateHeaders([{name:'X-Route',value:'illustrations'}])[0].value,'illustrations');
  for (const edit of [{width:0},{height:1e7},{steps:-1},{steps:1e6},{cfg:-1},{cfg:Infinity},{count:0},
      {count:5},{count:1.1},{seed:1.1},{seed:2**45},{aspectRatio:'1:0'},{prompt:'  '}])
    assert.throws(()=>P.validateParams({...params,...edit}),JSON.stringify(edit));
  assert.equal(P.validateParams({...params,count:4}).count,4);
});

test('NovelAI generation, precise reference and img2img serialize different parameters',async()=>{
  const cfg=config('novelai',{model:'nai-personal'});
  const req=A.build(cfg,{...params,count:2,sampler:'k_euler'});
  assert.equal(req.url,'https://image.novelai.net/ai/generate-image');
  assert.equal(req.method,'POST');assert.equal(req.headers.Authorization,'Bearer '+key);
  const {input,model,action,parameters:p}=parse(req);
  assert.deepEqual([input,model,action],[params.prompt,cfg.model,'generate']);
  assert.deepEqual([p.width,p.height,p.steps,p.scale,p.sampler,p.n_samples,p.seed,p.negative_prompt],
    [768,1152,24,5,'k_euler',2,0,'lettering']);
  const ref={...params,references:[reference],referenceMode:'character_reference',strength:0.7,fidelity:0.85};
  const precise=parse(A.build(cfg,ref)).parameters;
  assert.deepEqual(precise.director_reference_images,[b64]);
  assert.deepEqual(precise.director_reference_strength_values,[0.7]);
  assert.ok(Math.abs(precise.director_reference_secondary_strength_values[0]-0.15)<1e-6);
  assert.throws(()=>A.build(cfg,{...ref,vibe_transfer:[reference]}));
  const edit=parse(A.build(cfg,{...ref,referenceMode:'img2img',noise:0.2}));
  assert.equal(edit.action,'img2img');
  assert.deepEqual([edit.parameters.image,edit.parameters.strength,edit.parameters.noise],[b64,0.7,0.2]);
  const output=await A.decode(cfg,zipSync({'a.png':[png,{level:0}],'b.png':[png,{level:6}]}));
  assert.deepEqual(output.map(v=>v.dataUrl),[dataUrl,dataUrl]);
});

test('bounded ZIP checks central and local metadata, paths, CRC and actual inflation',async()=>{
  const archive=zipSync({'frames/a.png':png});
  assert.deepEqual(Buffer.from((await Z.extract(archive))[0]),png);
  for (const name of ['../a.png','.. /a.png','foo/../a.png','/a.png','C:/a.png','foo\\..\\a.png'])
    await assert.rejects(Z.extract(zipSync({[name]:png})),name);
  for (const body of [svg,Buffer.from('not an image')])
    await assert.rejects(Z.extract(zipSync({'fake.png':body})));
  await assert.rejects(Z.extract(zipSync(Object.fromEntries(Array.from({length:17},(_,i)=>[i+'.png',png])))));
  const broken=Buffer.from(archive);
  const central=broken.indexOf(Buffer.from('504b0102','hex'));
  assert.ok(central>0);
  for (const [offset,value] of [[8,9],[central+10,99],[central+16,1],[central+24,16*1024*1024+1],
      [central+42,0xffffffff],[30,0x2e2e2f61]]) {
    const altered=Buffer.from(broken);altered.writeUInt32LE(value,offset);
    await assert.rejects(Z.extract(altered),'invalid metadata at '+offset);
  }
  await assert.rejects(Z.extract(archive.subarray(0,-1)));
  // A dishonest deflate stream expands past the size declared in both headers.
  const bomb=Buffer.from(zipSync({'a.png':new Uint8Array(16*1024*1024+1)}));
  const index=bomb.indexOf(Buffer.from('504b0102','hex'));
  bomb.writeUInt32LE(16,22);bomb.writeUInt32LE(16,index+24);
  await assert.rejects(Z.extract(bomb));
  const large=Buffer.alloc(11*1024*1024);png.copy(large);
  await assert.rejects(Z.extract(zipSync({'a.png':large,'b.png':large,'c.png':large})));
});

test('Gemini and all Vertex routes keep inline references, exact image settings and distinct auth',async t=>{
  const settings={...params,references:[reference,reference]};
  const google=config('gemini'), request=A.build(google,settings), payload=parse(request);
  assert.match(request.url,/\/models\/gemini-nano-banana-2\.1:generateContent$/);
  assert.equal(request.headers['x-goog-api-key'],key);
  assert.deepEqual(payload.generationConfig.responseModalities,['IMAGE','TEXT']);
  assert.deepEqual(payload.generationConfig.imageConfig,{aspectRatio:'2:3',imageSize:'1K'});
  const parts=payload.contents[0].parts;
  assert.ok(parts.some(part=>part.text?.includes(params.prompt)));
  assert.deepEqual(parts.filter(p=>p.inlineData).map(p=>p.inlineData),Array(2).fill({mimeType:'image/png',data:b64}));
  const result=encoded({candidates:[{content:{parts:[{text:'ok'},{inlineData:{mimeType:'image/png',data:b64}}]}}]});
  assert.equal((await A.decode(google,result))[0].dataUrl,dataUrl);
  await assert.rejects(A.decode(google,encoded({promptFeedback:{blockReason:'SAFETY'}})),code(/safety|blocked/));
  await assert.rejects(A.decode(google,encoded({candidates:[{finishReason:'IMAGE_SAFETY'}]})),code(/safety|blocked/));
  await assert.rejects(A.decode(google,encoded({error:{status:'RESOURCE_EXHAUSTED'}}),429),code(/quota/));
  const vertex=config('vertexai',{vertexRegion:'us-central1',vertexAuthMode:'express'});
  const express=A.build(vertex,params);
  assert.match(express.url,/^https:\/\/us-central1-aiplatform\.googleapis\.com\/v1\/publishers\/google\/models\/.*:generateContent$/);
  assert.equal(express.headers['x-goog-api-key'],key);
  assert.equal((await A.decode(vertex,result))[0].dataUrl,dataUrl);
  const proxy=A.build({...vertex,vertexAuthMode:'proxy',vertexProxyUrl:'https://proxy.example/path/v1beta1/projects/demo/locations/global/publishers/google/models',
    vertexProxyKey:'proxy-access'},params);
  assert.equal(proxy.url,'https://proxy.example/path/v1beta1/projects/demo/locations/global/publishers/google/models/'+vertex.model+':generateContent');
  assert.equal(proxy.headers.Authorization,'Bearer proxy-access');
  assert.ok(!JSON.stringify(proxy.headers).includes(key));
  globalThis.nijanDesktop={vertexAccessToken(){},modelRequest(){}};
  t.after(()=>{delete globalThis.nijanDesktop;});
  const vertexServiceAccount=JSON.stringify({type:'service_account',project_id:'studio-test',client_email:'qa@example.org',
    private_key:'-----BEGIN PRIVATE KEY-----\nMIIEfake\n-----END PRIVATE KEY-----'});
  const full=A.build({...vertex,vertexAuthMode:'full',vertexServiceAccount},params,'oauth-access');
  assert.equal(full.url,'https://us-central1-aiplatform.googleapis.com/v1/projects/studio-test/locations/us-central1/publishers/google/models/'+vertex.model+':generateContent');
  assert.equal(full.headers.Authorization,'Bearer oauth-access');
  assert.doesNotMatch(JSON.stringify(full),/PRIVATE KEY|MIIEfake|image-fixture-key/);
});

test('OpenAI-compatible generations, binary edits and untrusted response URLs',async()=>{
  for (const id of ['openai','ark','siliconflow','xai','custom']) {
    const cfg=config(id,id==='custom'?{baseUrl:'https://art.example/v1',model:'local-custom'}:{});
    const gen=A.build(cfg,params);
    assert.match(gen.url,/\/images\/generations$/);
    assert.ok(parse(gen).prompt.includes(params.prompt));
    assert.equal((await A.decode(cfg,encoded({data:[{b64_json:b64}]})))[0].dataUrl,dataUrl);
  }
  const cfg=config('openai',{model:'gpt-image-1'});
  const edit=A.build(cfg,{...params,references:[reference]});
  assert.match(edit.url,/\/images\/edits$/);
  const image=edit.multipart.find(v=>v.name==='image');
  assert.deepEqual(Buffer.from(image.value),png);
  assert.equal(image.type,'image/png');
  assert.ok(edit.multipart.some(v=>v.name==='prompt' && v.value.includes('lighthouse')));
  const url='https://art.example/paint.png?signature=test';
  assert.equal((await A.decode(cfg,encoded({data:[{url}]})))[0].url,url);
  for (const bad of ['http://example.org/a','file:///secret','https://user@example.org/a','https://localhost./a',
      'https://127.1/a','https://0x7f000001','https://2130706433','https://10.0.0.1','https://192.168.1.20',
      'https://169.254.169.254','https://172.16.0.2','https://100.64.1.1','https://[::1]','https://[fe80::1]',
      'https://[fd00::1]','https://[::ffff:127.0.0.1]','https://printer.local','https://host.internal']) {
    assert.throws(()=>P.remoteUrl(bad),bad);
    await assert.rejects(A.decode(cfg,encoded({data:[{url:bad}]})),bad);
  }
  for (const bad of [svg,Buffer.from('plain text'),Buffer.alloc(16*1024*1024+1)])
    assert.throws(()=>A.dataUrl(bad));
  await assert.rejects(A.decode(cfg,encoded({data:[{b64_json:svg.toString('base64')}]})));
});

test('A1111 and Forge txt2img, img2img, models and samplers',async()=>{
  const cfg=config('sdwebui',{key:'',baseUrl:'http://127.0.0.1:7860',model:'local.safetensors'});
  const req=A.build(cfg,{...params,sampler:'Euler a',count:3});
  assert.equal(req.url,cfg.baseUrl+'/sdapi/v1/txt2img');
  assert.ok(!Object.keys(req.headers).some(s=>s.toLowerCase()==='authorization'));
  const p=parse(req);
  assert.deepEqual([p.prompt,p.negative_prompt,p.batch_size,p.width,p.height,p.seed,p.cfg_scale,p.sampler_name],
    [params.prompt,params.negativePrompt,3,768,1152,0,5,'Euler a']);
  const edit=A.build(cfg,{...params,references:[reference],strength:0.6,referenceMode:'img2img'});
  assert.match(edit.url,/\/sdapi\/v1\/img2img$/);
  assert.ok(parse(edit).init_images[0].endsWith(b64));assert.equal(parse(edit).denoising_strength,0.6);
  for (const [kind,path,source,expected] of [['models','sd-models',{title:'model name'},'model name'],
    ['samplers','samplers',{name:'Euler a'},'Euler a']]) {
    const req=A.test(cfg,kind);
    assert.equal(req.method,'GET');assert.equal(req.url,cfg.baseUrl+'/sdapi/v1/'+path);
    assert.deepEqual(A.catalog(encoded([source]),kind),[expected]);
  }
  assert.deepEqual((await A.decode(cfg,encoded({images:[b64,dataUrl]}))).map(v=>v.dataUrl),[dataUrl,dataUrl]);
});

const nodes={
  3:{class_type:'KSampler',inputs:{seed:123,positive:['6',0],negative:['7',0]}},
  5:{class_type:'EmptyLatentImage',inputs:{width:512,height:512,batch_size:1}},
  6:{class_type:'CLIPTextEncode',inputs:{text:'before'}},7:{class_type:'CLIPTextEncode',inputs:{text:'before'}},
  8:{class_type:'LoadImage',inputs:{image:'old.png'}},
};
const bindings={prompt:'6.inputs.text',negative:'7.inputs.text',width:'5.inputs.width',height:'5.inputs.height',
  seed:'3.inputs.seed',image:'8.inputs.image',count:'5.inputs.batch_size'};
const comfy={providerId:'comfyui',baseUrl:'http://127.0.0.1:8188',key:'',workflow:JSON.stringify(nodes),bindings};
const history={job:{status:{completed:true,status_str:'success'},outputs:{9:{images:[{filename:'art 1.png',subfolder:'final',type:'output'}]}}}};
test('ComfyUI only binds existing scalar inputs and only fetches outputs from its configured backend',()=>{
  const upload=A.upload(comfy,reference);
  assert.equal(upload.url,comfy.baseUrl+'/upload/image');
  assert.ok(upload.multipart.some(f=>f.name==='image' && f.value instanceof Uint8Array));
  const filename=A.uploaded(encoded({name:'local.png',subfolder:'',type:'input'}));
  const req=A.build(comfy,{...params,references:[reference],count:2},'',filename);
  assert.equal(req.url,comfy.baseUrl+'/prompt');assert.equal(req.method,'POST');
  const graph=parse(req).prompt;
  assert.equal(graph[3].inputs.seed,0);assert.deepEqual(graph[3].inputs.positive,['6',0]);
  assert.equal(graph[6].inputs.text,params.prompt);assert.equal(graph[7].inputs.text,params.negativePrompt);
  assert.deepEqual(graph[5].inputs,{width:768,height:1152,batch_size:2});
  assert.equal(graph[8].inputs.image,'local.png');assert.equal(JSON.parse(comfy.workflow)[6].inputs.text,'before');
  for (const name of ['__proto__.inputs.text','6.inputs.__proto__','6.inputs.constructor','6.class_type',
      '6.inputs.nonexistent','10.inputs.text','3.inputs.positive'])
    assert.throws(()=>A.build({...comfy,bindings:{prompt:name}},params),name);
  for (const workflow of ['{}','[]','{"nodes":[],"links":[]}','bad json','{"__proto__":{"inputs":{},"class_type":"Test"}}'])
    assert.throws(()=>A.build({...comfy,workflow},params));
  assert.throws(()=>A.uploaded(encoded({name:'../private.png'})));
  const id=A.promptId(encoded({prompt_id:'job'}));
  assert.equal(A.history(comfy,id).url,comfy.baseUrl+'/history/job');
  assert.throws(()=>A.history(comfy,'../admin'));
  assert.deepEqual(A.views(comfy,id,encoded({})),[]);
  assert.throws(()=>A.views(comfy,id,encoded({job:{status:{status_str:'error'}}})));
  const view=new URL(A.views(comfy,id,encoded(history))[0].url);
  assert.equal(view.origin+view.pathname,comfy.baseUrl+'/view');
  assert.deepEqual(Object.fromEntries(view.searchParams),{filename:'art 1.png',subfolder:'final',type:'output'});
  const mixed=structuredClone(history);
  mixed.job.outputs[1]={images:[{filename:'draft.png',type:'temp'}]};
  assert.deepEqual(A.views(comfy,id,encoded(mixed)).map(req=>req.url),[view.href]);
  const hostile=structuredClone(history);
  hostile.job.outputs[9].images[0].filename='../../secret';
  assert.throws(()=>A.views(comfy,id,encoded(hostile)));
});

test('generated image GET pins DNS, rejects any private answer and drops all provider headers',async()=>{
  const owner=Object.assign(new EventEmitter(),{isDestroyed:()=>false});
  const address={address:'93.184.216.34',family:4};
  const url='https://art.example/image.png?signature=signed';
  const calls=[];
  let answers=[address],status=200,headers={};
  const downloadImage=createDownloader({image:true,lookup:async()=>answers,request:(target,options,ready)=>{
    const req=new EventEmitter();
    calls.push({target,options});
    req.end=()=>queueMicrotask(()=>{
      const res=new PassThrough();res.statusCode=status;res.headers=headers;
      ready(res);res.end(png);
    });
    return req;
  }});
  const transport=createModelTransport({downloadImage,fetchImpl:()=>assert.fail('unpinned request')});
  const events=[];
  const fetchImage=()=>transport.request(owner,{requestId:'download',url,imageDownload:true,method:'GET',
    headers:{Authorization:'Bearer test','X-Private':'do not forward'}},e=>events.push(e));
  for (const internal of ['127.0.0.1','::1','192.168.4.7','169.254.169.254','fd00::2','::ffff:127.0.0.1','192.88.99.8','3fff::1']) {
    answers=[address,{address:internal,family:internal.includes(':')?6:4}];
    assert.deepEqual(await fetchImage(),{ok:false,code:'private-url'});
  }
  assert.equal(calls.length,0);
  answers=[address];status=302;headers={location:'https://other.example/new'};
  assert.deepEqual(await fetchImage(),{ok:false,code:'redirect'});assert.equal(calls.length,1);
  status=200;headers={'content-length':String(16*1024*1024+1)};
  assert.deepEqual(await fetchImage(),{ok:false,code:'too-large'});
  headers={'content-encoding':'gzip'};
  assert.deepEqual(await fetchImage(),{ok:false,code:'network'});
  status=404;headers={};assert.deepEqual(await fetchImage(),{ok:false,code:'network'});
  status=200;
  headers={'content-type':'image/png'};
  assert.deepEqual(await fetchImage(),{ok:true});assert.equal(events.length,2);
  assert.deepEqual(Buffer.from(events[1].bytes),png);
  const {options,target}=calls.at(-1);
  assert.equal(target.href,url);assert.equal(options.agent,false);
  assert.doesNotMatch(JSON.stringify(options.headers),/authorization|cookie|x-private|bearer/i);
  let pinned;options.lookup('art.example',{all:true},(err,ips)=>{assert.ifError(err);pinned=ips;});
  assert.deepEqual(pinned,[address]);
});

test('desktop accepts only marked binary multipart and bounds headers and streamed image bytes',async()=>{
  const owner=Object.assign(new EventEmitter(),{isDestroyed:()=>false});
  let answer=()=>new Response(png), calls=0;
  const transport=createModelTransport({fetchImpl:async(url,options)=>{
    calls++;assert.deepEqual(Buffer.from(options.body),png);assert.equal(options.redirect,'manual');
    return answer();
  }});
  const payload={imageRequest:true,url:'http://127.0.0.1:8188/upload/image',method:'POST',requestId:'upload',
    body:new Uint8Array(png),headers:{'Content-Type':'multipart/form-data; boundary=qa-studio'}};
  const send=extra=>transport.request(owner,{...payload,...extra},()=>{});
  assert.equal((await send({imageRequest:false})).ok,false);
  assert.equal((await send({headers:{}})).ok,false);
  assert.equal((await send({method:'GET'})).ok,false);
  assert.equal(calls,0);
  assert.deepEqual(await send(),{ok:true});
  answer=()=>Response.redirect('https://elsewhere.example/',307);
  assert.deepEqual(await send(),{ok:false,code:'redirect'});
  answer=()=>new Response(png,{headers:{'content-length':String(32*1024*1024+1)}});
  assert.deepEqual(await send(),{ok:false,code:'too-large'});
  answer=()=>new Response(new ReadableStream({start(c){
    const oneMiB=new Uint8Array(1024*1024);
    for(let n=0;n<33;n++)c.enqueue(oneMiB);
    c.close();
  }}));
  assert.deepEqual(await send(),{ok:false,code:'too-large'});
});

test('the entire image lexicon registers six translations with identical placeholder multisets',()=>{
  const phrases={},templates={};
  const tokens=s=>(s.match(/\{\{[^{}]+\}\}|\{[A-Za-z_]\w*\}/g)||[]).sort();
  vm.runInNewContext(read('src/image/phrases.js'),{TAI18n:{add(p,t){Object.assign(phrases,p);Object.assign(templates,t);}}});
  for (const key of ['AI 生成立绘','AI 生成封面','AI 绘卷工坊','旧画廊清理失败，草稿已隔离。']) assert.ok(phrases[key],key);
  assert.ok(Object.keys(phrases).length>40);assert.ok(Object.keys(templates).length>0);
  for (const [key,row] of [...Object.entries(phrases),...Object.entries(templates)]) {
    assert.deepEqual(Object.keys(row).sort(),['en','ja','ko','ru','th','zh'],key);
    for (const [lang,text] of Object.entries(row)) {
      assert.ok(typeof text==='string' && text.trim(),key+' '+lang);
      assert.deepEqual(tokens(text),tokens(row.zh),key+' '+lang);
    }
    if (Object.hasOwn(phrases,key)) assert.equal(row.zh,key);
  }
});

function environment(overrides={}) {
  const storage=new Map([['nijan-model','text-only'],['nijan-ui','prefs'],['tavern-atelier.library.v1','works']]);
  const events=[],checked=[];
  const host=vm.createContext({
    URL,URLSearchParams,Request,Response,Headers,Blob,AbortController,AbortSignal,DOMException,ReadableStream,DecompressionStream,
    TextEncoder,TextDecoder,structuredClone,setTimeout,clearTimeout,btoa,atob,Uint8Array,Uint32Array,ArrayBuffer,DataView,
    crypto:webcrypto,CustomEvent,dispatchEvent:e=>events.push({name:e.type,...e.detail}),
    TAI18n:{t:key=>key,add(){}}, TALibraryDB:{identity:()=>'lib-A'},
    TAPortraitImage:{readable:async source=>{
      checked.push(source);
      const bytes=Buffer.from(source.split(',')[1],'base64');
      TAPng.checkedChunks(bytes);
      return true;
    }},
    localStorage:{getItem:k=>storage.get(k) ?? null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
    fetch:()=>assert.fail('unplanned network request'),
    ...overrides,
  });
  for (const file of ['js/model-providers.js','js/image-studio.js'])
    vm.runInContext(read(file),host,{filename:file});
  return {host,storage,events,checked,client:host.TAImageClient,gallery:host.TAImageGallery,prompts:host.TAImagePromptCraft};
}
const row=()=>({dataUrl,providerId:'openai',model:'qa',seed:0,params:{prompt:'portrait'}});
const imageReply=()=>Response.json({data:[{b64_json:b64}]});

test('encrypted named profiles stay independent, cannot silently rebind keys and survive reload',async()=>{
  const vault=new Map(), calls=[];
  const desktop={
    async sealModelKey(id,plain){const cipher='cipher-'+vault.size;vault.set(cipher,{id,plain});return cipher;},
    async openModelKey(id,blob){const item=vault.get(blob);assert.equal(item.id,id);return item.plain;},
    async modelRequest(payload,emit){
      calls.push(payload);
      emit({type:'headers',status:200});
      const body=encoded({data:[{b64_json:b64}]});
      for(const chunk of [body.subarray(0,4),body.subarray(4)])emit({type:'chunk',bytes:chunk});
      return {ok:true};
    },async cancelModelRequest(){},
  };
  const env=environment({nijanDesktop:desktop}),{client,storage,host}=env;
  const cfg=config('novelai',{customHeaders:[{name:'X-Studio',value:'private-route'}]});
  const one=await client.save({name:'Line art',config:cfg});
  const two=await client.save({name:'Colour',config:config('openai',{key:'other-fixture',customHeaders:cfg.customHeaders})});
  assert.equal(client.active().id,two.id);assert.equal(client.profiles().length,2);
  assert.ok(client.secrets().includes('private-route'));assert.ok(client.secrets().includes(key));
  const plain=storage.get('nijan-image-model');
  assert.ok(plain);assert.ok([...vault.values()].every(item=>item.id.startsWith('nijan-image-model/')));
  assert.doesNotMatch(plain+JSON.stringify(client.profiles()),/private-route|other-fixture|image-fixture-key/);
  assert.deepEqual([...storage].slice(0,3),[['nijan-model','text-only'],['nijan-ui','prefs'],['tavern-atelier.library.v1','works']]);
  const renamed=await client.save({id:two.id,name:'Revised',config:two.config});
  assert.ok(renamed.hasKey && renamed.hasHeaders);
  await assert.rejects(client.generate({...two.config,baseUrl:'https://new.example/v1'},params,{profileId:two.id}),code(/invalid-key/));
  assert.equal(calls.length,0);
  await client.select(one.id);
  const restored=environment({nijanDesktop:desktop,localStorage:host.localStorage}).client;
  await restored.ready;
  assert.equal(restored.active().id,one.id);assert.equal(restored.profiles()[1].name,'Revised');
  const images=await restored.generate(two.config,params,{profileId:two.id});
  assert.equal(images[0].dataUrl,dataUrl);
  assert.equal(calls[0].headers.Authorization,'Bearer other-fixture');
  assert.equal(calls[0].headers['X-Studio'],'private-route');
  await restored.remove(one.id);assert.equal(restored.active().id,two.id);
  await assert.rejects(client.select(two.id),code(/profile-changed/));
  await assert.rejects(client.generate(two.config,params,{profileId:two.id}),code(/profile-changed/));
  assert.equal(calls.length,1,'a stale window may not keep using a deleted or changed profile');
  const record=JSON.parse(storage.get('nijan-image-model'));
  record.profiles[0].revision='a'.repeat(32);
  storage.set('nijan-image-model',JSON.stringify(record));
  const locked=environment({nijanDesktop:desktop,localStorage:host.localStorage}).client;
  await locked.ready;assert.ok(locked.locked());assert.equal(locked.profiles().length,0);
  await assert.rejects(locked.save({name:'Do not overwrite',config:cfg}),code(/credential-unavailable/));
  assert.equal(storage.get('nijan-image-model'),JSON.stringify(record));
});

test('browser transport validates pixels, strips PNG metadata and never passes a redirect or credential to a result URL',async()=>{
  const calls=[],card=Buffer.from(TAPng.embedChara(png,JSON.stringify({name:'secret embedded card'}))).toString('base64');
  let response=()=>Response.json({data:[{b64_json:card}]});
  const env=environment({fetch:async(url,init)=>{calls.push({url,init});return response(url);}});
  const {client,checked,events}=env;
  const cfg=config('openai',{customHeaders:[{name:'X-Route',value:'secret-route'}]});
  const images=await client.generate(cfg,{...params,prompt:params.prompt+' '+key});
  assert.equal(images[0].dataUrl,dataUrl);
  assert.equal(checked.length,2);assert.equal(checked[1],dataUrl);
  assert.deepEqual([images[0].width,images[0].height,images[0].bytes],[2,3,png.length]);
  assert.doesNotMatch(JSON.stringify(images),/image-fixture-key|secret-route/);
  assert.equal(calls[0].init.credentials,'omit');
  assert.ok(['manual','error'].includes(calls[0].init.redirect));
  assert.deepEqual(events.map(e=>e.status),['running','validated']);
  for (const [reply,reason] of [
    [()=>Response.redirect('https://example.org',302),/redirect/],
    [()=>Response.json({data:[{url:'https://127.0.0.1/steal'}]}),/unsafe-url/],
    [()=>Response.json({data:[{url:'https://public-lookalike.example/a'}]}),/browser-url/],
    [()=>Response.json({error:{message:key+' secret-route'}},{status:401}),/auth-failed/],
    [()=>new Response(png,{headers:{'Content-Length':String(32*1024*1024+1)}}),/response-limit/],
    [()=>Response.json({data:[{b64_json:svg.toString('base64')}]}),/invalid-image/],
    [()=>Response.json({data:[{b64_json:png.subarray(0,30).toString('base64')}]}),/invalid-image/],
  ]) {
    response=reply;
    const before=calls.length;
    await assert.rejects(client.generate(cfg,params),code(reason));
    assert.equal(calls.length,before+1);
    assert.equal(events.at(-1).status,'error');
  }
  response=url=>url.startsWith('https://93.184.216.34/')?new Response(png):Response.json({data:[{url:'https://93.184.216.34/only'}]});
  await client.generate(cfg,params);
  const cdn=calls.at(-1);
  assert.equal(cdn.init.method,'GET');assert.equal(Object.keys(cdn.init.headers).length,0);
  assert.equal(cdn.init.credentials,'omit');assert.equal(cdn.init.referrerPolicy,'no-referrer');
  env.host.TAPortraitImage.readable=async()=>false;
  response=imageReply;
  await assert.rejects(client.generate(cfg,params),code(/invalid-image/));
  assert.ok(events.every(e=>e.name==='nijan-task'));
  assert.doesNotMatch(JSON.stringify(events),/image-fixture-key|secret-route|embedded card|lighthouse/);
});

test('ComfyUI multipart, polling, cancellation and timeout do not write to the library or gallery',async()=>{
  const requests=[];let polls=0,hang=false;
  const env=environment({fetch:async(url,init)=>{
    const path=new URL(url).pathname;requests.push({path,init});
    if (path==='/upload/image') return Response.json({name:'reference-qa.png',type:'input',subfolder:''});
    if (path==='/prompt') return Response.json({prompt_id:'job'});
    if (path==='/history/job')return Response.json(++polls===1 || hang?{}:history);
    if (path==='/view')return new Response(png);
    throw Error('unexpected endpoint');
  }});
  const options={...params,references:[reference]};
  const images=await env.client.generate(comfy,options);
  assert.deepEqual(requests.map(r=>r.path),['/upload/image','/prompt','/history/job','/history/job','/view']);
  assert.ok(Buffer.from(requests[0].init.body).includes(png));
  assert.equal(JSON.parse(requests[1].init.body).prompt[8].inputs.image,'reference-qa.png');
  assert.equal(images[0].dataUrl,dataUrl);
  hang=true;
  const controller=new AbortController();
  const operation=env.client.generate(comfy,options,{signal:controller.signal});
  setTimeout(()=>controller.abort(),40);
  await assert.rejects(operation,code(/cancelled/));assert.equal(env.events.at(-1).status,'cancelled');
  await assert.rejects(env.client.generate(comfy,options,{timeoutMs:110}),code(/timeout/));
  assert.equal((await env.gallery.list()).length,0);
  assert.equal(env.storage.get('tavern-atelier.library.v1'),'works');
});

test('gallery caps the serialized payload and count, evicts oldest unpinned and refuses stale results',async()=>{
  let identity='lib-A';
  const env=environment({TALibraryDB:{identity:()=>identity},fetch:async()=>imageReply()});
  const {gallery,client,storage}=env;
  const [first]=await gallery.add({...row(),key:'never-store',customHeaders:[{name:'X-Key',value:'never-store'}],
    params:{...params,references:[reference],secret:'never-store'}});
  assert.doesNotMatch(JSON.stringify(first),/never-store|references|customHeaders|画室\.png/);
  await gallery.pin(first.id,true);
  const [old]=await gallery.add(row());
  for (let i=0;i<23;i++)await gallery.add({...row(),model:'qa'+i});
  const list=await gallery.list();
  assert.equal(list.length,24);assert.equal(list[0].model,'qa22');
  assert.ok(list.some(r=>r.id===first.id && r.pinned));assert.ok(!list.some(r=>r.id===old.id));
  await gallery.remove(list[0].id);assert.equal((await gallery.list()).length,23);
  const stale=await client.generate(config('openai'),params);
  identity='lib-B';
  assert.equal((await gallery.list()).length,0);
  await assert.rejects(gallery.add(stale),code(/library-changed/));
  await assert.rejects(gallery.add(first),code(/library-changed/));
  assert.ok(await gallery.clearForLibrary());
  identity='lib-A';assert.equal((await gallery.list()).length,0);
  assert.equal(storage.size,3);
  assert.equal(gallery.limits.bytes,24*1024*1024);
  // Uncompressed valid PNGs with a color pattern exercise the byte cap below the count cap.
  const random=Buffer.alloc(1024*1024*4);
  for (let i=0,n=1543;i<random.length;i++) {n=(Math.imul(1664525,n)+1013904223)>>>0;random[i]=n>>>24;}
  const block=Buffer.alloc(1024*(4096+1));
  for(let y=0;y<1024;y++)random.copy(block,y*4097+1,y*4096,(y+1)*4096);
  const large=Buffer.concat([raster(1024,1024).subarray(0,33),chunk('IDAT',deflateSync(block,{level:0})),chunk('IEND',Buffer.alloc(0))]);
  const big={...row(),bytes:1,dataUrl:A.dataUrl(large)};
  const kept=await gallery.add(Array.from({length:5},(_,seed)=>({...big,seed})));
  assert.ok(kept.length>=1 && kept.length<5);
  const cached=await gallery.list();
  assert.ok(Buffer.byteLength(JSON.stringify(cached))<=gallery.limits.bytes);
  assert.equal(cached[0].bytes,large.length);
  await gallery.clear();assert.equal((await gallery.list()).length,0);
});

test('clearing the gallery cancels an outstanding provider request before any output can be reused',async()=>{
  const received=Promise.withResolvers();
  const {client,gallery,events}=environment({fetch:async(_url,{signal})=>new Promise((resolve,reject)=>{
    received.resolve();signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
  })});
  const job=client.generate(config('openai'),params);
  await received.promise;
  const observed=assert.rejects(job,code(/cancelled/));
  assert.ok(await gallery.clearForLibrary());
  await observed;
  assert.deepEqual(events.map(e=>e.status),['running','cancelled']);
  assert.equal((await gallery.list()).length,0);
});

test('prompt craft honors explicit sources, local tag mode, structured output and cancellation',async()=>{
  const model={configured:()=>false};
  const {prompts}=environment({NIJANModel:model});
  const character={description:'red coat, long hair',personality:'hidden temperament',tags:['portrait'],first_mes:'private greeting'};
  const appearance={name:'studio notes',category:'appearance',parts:[{label:'Eyes',text:'indigo irises'}],body:'obsolete draft'};
  const outfit={name:'服饰.txt',parts:[{text:'gold earrings'}]};
  const other={name:'dialogue.txt',category:'personality',body:'unrelated'};
  const art={name:'Concept',category:'style',body:'ink illustration'};
  const writingReferences=prompts.visualReferences([appearance,outfit,other,art]);
  assert.equal(writingReferences.length,3);
  const selected={character,fields:['description','tags'],writingReferences,style:'tags'};
  const local=await prompts.craft(selected);
  assert.equal(local.source,'local');
  assert.match(local.prompt,/indigo irises/);assert.match(local.prompt,/gold earrings/);
  assert.match(local.prompt,/red coat/);assert.match(local.prompt,/ink illustration/);
  assert.match(local.prompt,/, /);assert.ok(local.negativePrompt);
  assert.doesNotMatch(local.prompt,/unrelated|private greeting|hidden temperament|obsolete/);
  const labels=await prompts.craft({writingReferences:[{category:'appearance',parts:[
    {label:'服饰',text:'服饰：银色长耳坠。'},{label:'Eyes',text:'Eyes: amber.'}]}]});
  assert.equal(labels.prompt.split('服饰').length,2);
  assert.equal(labels.prompt.split('Eyes').length,2);
  const scene=await prompts.craft({world:{description:'night harbor'},entries:[{content:'moonlit pier'}]});
  assert.match(scene.prompt,/night harbor/);assert.match(scene.prompt,/moonlit pier/);
  assert.match((await prompts.craft({character,fields:['personality']})).prompt,/hidden temperament/);
  await assert.rejects(prompts.craft({fields:[]}),code(/prompt-empty/));
  const calls=[];
  model.configured=()=>true;
  model.askJson=async(...args)=>{calls.push(args);return {prompt:'A portrait in ink.',negativePrompt:'blur'};};
  const controller=new AbortController();
  const crafted=await prompts.craft({...selected,signal:controller.signal});
  assert.deepEqual({...crafted},{prompt:'A portrait in ink.',negativePrompt:'blur',source:'model'});
  assert.match(calls[0][0],/fictional/i);assert.match(calls[0][0],/negativePrompt/);assert.match(calls[0][0],/tags/);
  assert.match(JSON.stringify(calls[0][1]),/indigo irises/);
  assert.doesNotMatch(JSON.stringify(calls[0][1]),/private greeting|hidden temperament|obsolete/);
  assert.equal(calls[0][2],controller.signal);
  controller.abort();
  await assert.rejects(prompts.craft({...selected,signal:controller.signal}),code(/cancelled/));
  assert.equal(calls.length,1);
  model.askJson=async()=>({prompt:'ok',negativePrompt:{}});
  await assert.rejects(prompts.craft(selected),code(/prompt-failed/));
});

test('Vertex Full uses a temporary bearer only on the Google request; profile views and drafts contain no account material',async()=>{
  const account={type:'service_account',project_id:'cloud-fixture',client_email:'image@cloud-fixture.example',
    private_key_id:'synthetic-private-id',private_key:'-----BEGIN PRIVATE KEY-----\nMIIEfake\n-----END PRIVATE KEY-----'};
  const json=JSON.stringify(account),bearer='temporary-image-bearer',calls=[],vault=new Map();
  const desktop={
    async sealModelKey(id,plain){vault.set(id,plain);return 'protected-ciphertext';},
    async openModelKey(id){return vault.get(id);},
    async vertexAccessToken(input){
      assert.equal(input.serviceAccount,json);
      return {ok:true,projectId:account.project_id,accessToken:bearer};
    },
    async modelRequest(input,send){
      calls.push(input);
      send({type:'headers',status:200});
      send({type:'chunk',bytes:encoded({candidates:[{content:{parts:[{inlineData:{mimeType:'image/png',data:b64}}]}}]})});
      return {ok:true};
    },async cancelModelRequest(){},
  };
  const {client,gallery,storage,events}=environment({nijanDesktop:desktop});
  const cfg=config('vertexai',{key:'',vertexRegion:'global',vertexAuthMode:'full',vertexServiceAccount:json});
  const profile=await client.save({name:'Full',config:cfg});
  assert.ok(profile.hasAccount);
  assert.equal(profile.config.vertexServiceAccount,undefined);
  for(const secret of [json,account.client_email,account.private_key,account.private_key_id])assert.ok(client.secrets().includes(secret));
  const results=await client.generate(profile.config,{...params,prompt:'harbor '+account.client_email+' '+bearer,count:2},
    {profileId:profile.id});
  assert.equal(results.length,2);assert.equal(calls.length,2);
  for(const req of calls){
    assert.equal(new URL(req.url).host,'aiplatform.googleapis.com');
    assert.equal(req.headers.Authorization,'Bearer '+bearer);
    assert.ok(!req.body.includes(account.private_key_id));
  }
  assert.ok(!client.secrets().includes(bearer));
  const items=await gallery.add(results);
  const exposed=JSON.stringify([items,events,[...storage],client.profiles(),results]);
  for(const secret of [account.client_email,account.private_key_id,bearer,'MIIEfake'])
    assert.ok(!exposed.includes(secret));
  desktop.vertexAccessToken=async()=>({ok:true,projectId:'different',accessToken:bearer});
  await assert.rejects(client.generate(profile.config,params,{profileId:profile.id}),code(/auth-failed/));
  assert.equal(calls.length,2);
});

test('short local credentials do not corrupt a provider URL, workflow fields or the selected model',async()=>{
  const desktop={sealModelKey:async()=>'cipher'};
  const {client}=environment({nijanDesktop:desktop});
  const custom=config('custom',{model:'a/key',baseUrl:'https://a.example/key/v1',key:'a',
    customHeaders:[{name:'X-Route',value:'key'}]});
  const first=await client.save({name:'local',config:custom});
  assert.equal(first.config.baseUrl,custom.baseUrl);assert.equal(first.config.model,custom.model);
  const workflow=JSON.stringify({a:{class_type:'Custom',inputs:{key:'a'}}});
  const second=await client.save({name:'graph',config:{...comfy,workflow,bindings:{prompt:'a.inputs.key'}}});
  assert.equal(second.config.workflow,workflow);assert.equal(second.config.bindings.prompt,'a.inputs.key');
  assert.equal(first.config.key,undefined);assert.equal(first.config.customHeaders,undefined);
});

test('reference normalization rejects disguised SVG and incomplete pixels before generation',async()=>{
  const {client,checked}=environment();
  const mislabeled='data:image/png;base64,'+svg.toString('base64');
  await assert.rejects(client.reference(mislabeled),code(/invalid-image/));
  await assert.rejects(client.reference('data:image/png;base64,'+png.subarray(0,30).toString('base64')),code(/invalid-image/));
  assert.equal(checked.length,0);
  const embedded=TAPng.embedChara(png,JSON.stringify({name:'private biography'}));
  assert.equal(await client.reference(A.dataUrl(embedded)),dataUrl);
  assert.equal(checked.length,2);
  await assert.rejects(client.reference(dataUrl,AbortSignal.abort()),code(/cancelled/));
});
