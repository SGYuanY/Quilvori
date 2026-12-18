/// <reference lib="dom" />
// In-memory batches own no credentials, gallery records or library writes.
// The panel reviews the plan before committing the selected PNGs as one edit.
const TAImageExpressions=(()=>{
  type Mode='sprites'|'chibi';
  type Strategy='replace'|'variant'|'skip';
  type Tier='standard'|'compact'|'original';
  type Sticker={name:string;label?:string;dataUrl:string};
  type Crop={naturalWidth:number;naturalHeight:number;aspect:'free'};
  type Size={width:number;height:number};
  type Pixels=Awaited<ReturnType<typeof ImagePrivate.raster>>;
  type Config=TAImageProviders.Config;
  type Tuning={prompt?:string;seed?:number};
  type Item={
    label:string;prompt:string;seed:number;
    status:'pending'|'running'|'done'|'failed'|'skipped';code?:string;output?:ImagePrivate.Output;
  };
  type Options={
    config:Config;profileId?:string;revision?:string;mode:Mode;transparent?:boolean;reference?:string;
    base?:string;template?:string;negativePrompt?:string;items:readonly (Tuning & {label:string})[];
    signal?:AbortSignal;onChange?:(item:Item,items:readonly Item[])=>void;
  };
  const app=globalThis as typeof globalThis & {
    TAStSyncMerge:{ST_DEFAULT_EXPRESSIONS:readonly string[];expressionLabel(file:string):string};
    TAStBundle:{
      maxFiles:number;maxBytes:number;segment(name:string):string;expressionFilename(image:Sticker):string;
      checkImage(path:string,bytes:Uint8Array,decode:boolean):void|Promise<void>;
    };
    TAPortraitStudio:{
      computeCropRect(input:Crop):{sx:number;sy:number;sw:number;sh:number};
      planOutputs(input:Crop,tier:Tier):{sizes:Size[];limit:number};
    };
  };
  const {failure,safeError,scope}=ImagePrivate;
  const maxItems=64;
  const standard=()=>app.TAStSyncMerge.ST_DEFAULT_EXPRESSIONS;
  const common=Object.freeze(['neutral','joy','anger','sadness','embarrassment','surprise']);
  const presets=Object.freeze({
    common,extended:Object.freeze([...common,'love','fear','confusion','excitement','nervousness','relief']),
    get all(){return standard();},
  });
  const hints=['钦佩','好笑','愤怒','恼火','赞同','关心','困惑','好奇','渴望','失望','不赞同','厌恶','尴尬','兴奋',
    '害怕','感激','悲痛','喜悦','爱意','紧张','乐观','自豪','恍然大悟','如释重负','懊悔','难过','惊讶','平静'];
  const fold=(text:string)=>text.normalize('NFC').toLowerCase();
  const labelKey=(label:string)=>hints[standard().indexOf(fold(label))] ?? label;
  function template(mode:Mode,transparent=false) {
    const key=mode==='sprites'?'保持同一角色的五官、发型、服装、光照与构图，只通过面部微表情、眼神和细微姿态表现情绪。':
      transparent?'Q 版二头身贴纸，保留角色的发型和服装特征，夸张表情，完整轮廓，居中构图，透明背景。':
        'Q 版二头身贴纸，保留角色的发型和服装特征，夸张表情，完整轮廓，居中构图，纯色背景。';
    return ImagePrivate.host.TAI18n?.t(key) ?? key;
  }

  function filename(label:string,suffix='') {
    const bundle=app.TAStBundle;
    try{
      // Only the MIME type is consulted by expressionFilename. No image is needed to preview a plan.
      const name=bundle.segment(label+suffix+'.png');
      const file=bundle.expressionFilename({name,label,dataUrl:'data:image/png;base64,'});
      if(file===name && app.TAStSyncMerge.expressionLabel(file)===fold(label))return file;
    }catch{/* Report a studio diagnostic without forwarding the authored name. */}
    throw failure('invalid-label');
  }
  function validateLabel(raw:string,others:readonly string[]=[]) {
    if(typeof raw!=='string' || !raw || raw.length>255 || raw!==raw.trim() || /[-.]|{{|}}/.test(raw))
      throw failure('invalid-label');
    const label=raw.normalize('NFC'),key=fold(label);
    filename(label);
    if(others.some(other=>fold(other)===key))throw failure('duplicate-label');
    return label;
  }
  function labelsFor(values:readonly string[]) {
    if(!Array.isArray(values) || values.length>maxItems)throw failure('invalid-params');
    const labels:string[]=[];
    for(const value of values)labels.push(validateLabel(value,labels));
    return labels;
  }
  function plan(labels:readonly string[],pack?:{stickers:readonly Sticker[]}|null,strategy:Strategy='variant') {
    if(!['replace','variant','skip'].includes(strategy))throw failure('invalid-params');
    const images=pack?.stickers ?? [],bundle=app.TAStBundle;
    if(!Array.isArray(images))throw failure('invalid-pack');
    // A native ST bundle always includes the card PNG alongside the selected pack.
    if(images.length+1>bundle.maxFiles)throw failure('too-large');
    // An original and an export can alias different images, or two candidates
    // can address a single old image. Neither case permits an implicit winner.
    const names=new Map<string,number>(),claimed=new Set<number>();
    function reserve(name:string,index:number) {
      const key=fold(name),old=names.get(key);
      names.set(key,old===undefined || old===index?index:-1);
    }
    for(const [index,image] of images.entries()){
      try{
        reserve(bundle.segment(image.name),index);
        reserve(bundle.expressionFilename(image),index);
      }catch{throw failure('invalid-pack');}
    }
    let count=images.length+1;
    return labelsFor(labels).map(label=>{
      let name=filename(label),index=-1,status:'add'|Strategy='add';
      const hit=names.get(fold(name));
      if(hit!==undefined){
        status=strategy;
        if(strategy==='replace'){
          if(hit<0 || claimed.has(hit))throw failure('ambiguous-conflict');
          claimed.add(hit);index=hit;
        }else if(strategy==='variant'){
          let n=2;
          do{name=filename(label,'-'+n++);}while(names.has(fold(name)));
        }
      }
      if(status==='add' || status==='variant'){
        if(++count>bundle.maxFiles)throw failure('too-large');
        reserve(name,-1);
      }
      return {label,name,file:name,status,index};
    });
  }

  function referencePlan(config:Config) {
    const unsupported=(code='unsupported-reference')=>({supported:false,mode:'',code});
    try{
      const {id,protocol}=TAImageProviders.requireProvider(config);
      const model=TAImageProviders.modelId(config);
      if(/^dall-e-3$/i.test(model) || id==='xai' && /^grok-2-image/i.test(model) ||
        id==='ark' && /-t2i(?:-|$)/i.test(model))return unsupported();
      if(protocol==='comfyui'){
        const path=config.bindings?.image;
        if(typeof path!=='string' || !path.trim())return unsupported();
        TAImageAdapters.workflow(config);
      }
      const mode=protocol==='novelai'?'character_reference':protocol==='gemini'?'inlineData':
        protocol==='sdwebui'?'img2img':protocol==='comfyui'?'bindings.image':
          id==='ark' || id==='siliconflow'?'image':'edits';
      return {supported:true,mode,code:''};
    }catch(error){return unsupported(safeError(error,'invalid-provider').code);}
  }
  function seedFor(seed=-1,prior?:number) {
    if(seed===-1){
      const next=crypto.getRandomValues(new Uint32Array(1))[0]!;
      return next===prior?(next+1)>>>0:next;
    }
    if(!Number.isSafeInteger(seed) || seed<0 || seed>0xffffffff)throw failure('invalid-params');
    return seed;
  }
  function createBatch(options:Options) {
    const {mode,reference,profileId,revision,base='',negativePrompt='',signal,onChange}=options;
    if(!['sprites','chibi'].includes(mode) || !Array.isArray(options.items) ||
        !options.items.length || options.items.length>maxItems)throw failure('invalid-params');
    const config=structuredClone(options.config),route=referencePlan(config);
    if(reference && !route.supported)throw failure(route.code);
    const transparent=mode==='chibi' && options.transparent===true;
    const overlay=options.template ?? template(mode,transparent);
    const references=reference?[{dataUrl:reference}]:[];
    const labels=labelsFor(options.items.map(item=>item?.label));
    const items:Item[]=options.items.map(({prompt='',seed},index)=>({
      label:labels[index]!,prompt,seed:seedFor(seed),status:'pending',
    }));
    const expected=scope();
    let changed=false;
    const stale=()=>changed ||= scope()!==expected;
    let active:AbortController|undefined;
    const stop=()=>active?.abort();
    function checkLibrary() {
      if(stale()){stop();throw failure('library-changed');}
    }
    function parameters(item:Item):TAImageProviders.Params {
      const prompt=[base,overlay,item.label,item.prompt].filter(Boolean).join('\n');
      TAImageClient.assertSafe(prompt,config);
      TAImageClient.assertSafe(negativePrompt,config);
      const layout=mode==='sprites'?{width:768,height:1152,aspectRatio:'2:3'}:{width:1024,height:1024,aspectRatio:'1:1'};
      return {...layout,prompt,negativePrompt,seed:item.seed,count:1,transparent,references,
        referenceMode:route.mode==='img2img'?'img2img':'character_reference'};
    }
    function publish(item:Item,status:Item['status'],code?:string) {
      item.status=status;
      if(code)item.code=code;else delete item.code;
      onChange?.(item,items);
    }
    async function execute(queue:Item[]) {
      if(active)throw failure('invalid-params');
      const controller=new AbortController();
      active=controller;
      if(signal?.aborted)stop();else signal?.addEventListener('abort',stop,{once:true});
      // Ordinary gallery clears cannot expire an independent expression batch.
      ImagePrivate.tasks.add(controller);
      const watch=typeof setInterval==='function'?setInterval(()=>{if(stale())stop();},100):undefined;
      try{
        await ImagePrivate.wait(TAImageClient.ready,controller.signal).catch(error=>{
          if(!controller.signal.aborted)throw error;
        });
        checkLibrary();
        for(const item of queue){
          checkLibrary();
          if(controller.signal.aborted)break;
          publish(item,'running');
          checkLibrary();
          if(controller.signal.aborted)break;
          let output:ImagePrivate.Output;
          try{
            const [result]=await TAImageClient.generate(config,parameters(item),{profileId,revision,batch:true,signal:controller.signal});
            if(!result)throw failure('invalid-image');
            output=result;
          }catch(error){
            checkLibrary();
            const code=safeError(error).code;
            if(code==='library-changed'){changed=true;stop();throw failure(code);}
            if(code==='profile-changed' || code==='library-revision'){stop();throw failure(code);}
            if(controller.signal.aborted || code==='cancelled'){stop();break;}
            // Keep the previous approved candidate visible if a retry failed.
            publish(item,'failed',code);
            continue;
          }
          checkLibrary();
          if(controller.signal.aborted)break;
          item.output=output;
          publish(item,'done');
        }
        checkLibrary();
        return items;
      }finally{
        if(watch!==undefined)clearInterval(watch);
        ImagePrivate.tasks.delete(controller);
        signal?.removeEventListener('abort',stop);
        active=undefined;
        for(const item of queue)if(item.status==='pending' || item.status==='running')publish(item,'skipped');
      }
    }
    async function retry(label:string,{seed,prompt}:Tuning={}) {
      checkLibrary();
      const item=items.find(row=>fold(row.label)===fold(label));
      if(!item || active)throw failure('invalid-params');
      item.seed=seedFor(seed,item.seed);
      if(prompt!==undefined)item.prompt=prompt;
      item.status='pending';
      return execute([item]);
    }
    return {items,run:()=>execute(items.filter(item=>item.status==='pending')),stop,retry};
  }

  function pngBytes(image:Pixels) {
    return ImagePrivate.bytes(image.dataUrl.slice(image.dataUrl.indexOf(',')+1));
  }
  async function compress(outputs:readonly {dataUrl:string}[],tier:Tier='standard',signal?:AbortSignal) {
    if(!Array.isArray(outputs) || outputs.length>maxItems || !['original','standard','compact'].includes(tier))
      throw failure('invalid-params');
    const expected=scope(),library=ImagePrivate.identity(),studio=app.TAPortraitStudio,bundle=app.TAStBundle;
    function live() {
      if(scope()!==expected)throw failure('library-changed');
      if(signal?.aborted)throw failure('cancelled');
    }
    async function encode(image:Pixels) {
      const input:Crop={naturalWidth:image.width,naturalHeight:image.height,aspect:'free'};
      const rect=studio.computeCropRect(input),{sizes,limit}=studio.planOutputs(input,tier);
      if(image.bytes<=limit && sizes[0]?.width===image.width && sizes[0]?.height===image.height)return image;
      const bitmap=await createImageBitmap(new Blob([pngBytes(image)],{type:'image/png'}));
      try{
        const canvas=new OffscreenCanvas(1,1);
        for(const {width,height} of sizes){
          live();
          canvas.width=width;canvas.height=height;
          const ctx=canvas.getContext('2d');
          if(!ctx)throw failure('invalid-image');
          ctx.imageSmoothingQuality='high';
          ctx.drawImage(bitmap,rect.sx,rect.sy,rect.sw,rect.sh,0,0,width,height);
          const blob=await canvas.convertToBlob({type:'image/png'});
          live();
          if(blob.size>limit)continue;
          const url=TAImageAdapters.dataUrl(new Uint8Array(await blob.arrayBuffer()));
          return ImagePrivate.raster(url,signal);
        }
        throw failure('too-large');
      }finally{bitmap.close();}
    }
    const result:Pixels[]=[];
    let total=0;
    try{
      live();
      await ImagePrivate.wait(TAImageClient.assertLibrary(library),signal);
      for(const output of outputs){
        const owner=ImagePrivate.owners.get(output);
        if(owner!==undefined && owner!==expected)throw failure('library-changed');
        const known=ImagePrivate.decoded.get(output);
        const image=known && known.dataUrl===output.dataUrl?known:await ImagePrivate.raster(output.dataUrl,signal);
        live();
        const png=await encode(image);
        live();
        if((total+=png.bytes)>bundle.maxBytes)throw failure('too-large');
        await bundle.checkImage('expression.png',pngBytes(png),true);
        live();
        result.push({...png});
      }
      await ImagePrivate.wait(TAImageClient.assertLibrary(library),signal);
      live();
      return result;
    }catch(error){live();throw safeError(error,'invalid-image');}
  }
  return Object.freeze({get standard(){return standard();},maxItems,presets,labelKey,template,
    validateLabel,plan,referencePlan,createBatch,compress});
})();
