/* Real sandboxed preload and vault. No account, external service or production profile. */
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const http=require('node:http');
const {once}=require('node:events');
const {zipSync}=require('fflate');
const {app,BrowserWindow,session}=require('electron');
const {poll,waitForWorkbench}=require('./desktop-readiness.cjs');

const profile=process.env.QUILVORI_TEST_PROFILE;
if(!profile || path.dirname(profile)!==os.tmpdir() || !path.basename(profile).startsWith('quilvori-ui-'))
  throw Error('Isolated profile required');
const device=path.join(profile,'image-studio');
app.setPath('userData',device);app.setPath('sessionData',device);
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
const calls=[],outside=[],errors=[],art=[];
const key='isolated-image-token-qa',routeKey='private-route-qa',textKey='isolated-text-token-qa';
let origin='',polls=0,pending=false;
const server=http.createServer(async(req,res)=>{
  try {
    const url=new URL(req.url,origin), p=url.pathname, chunks=[];
    if(p==='/web/sdapi/v1/txt2img'){
      res.setHeader('Access-Control-Allow-Origin','*');
      res.setHeader('Access-Control-Allow-Headers','Content-Type');
      res.setHeader('Access-Control-Allow-Methods','POST,OPTIONS');
      res.setHeader('Access-Control-Allow-Private-Network','true');
      if(req.method==='OPTIONS'){res.writeHead(204);res.end();return;}
    }
    for await(const part of req)chunks.push(part);
    const raw=Buffer.concat(chunks), type=req.headers['content-type'] || '';
    const data=type.includes('application/json')?JSON.parse(raw.toString()):null;
    const call={path:p,method:req.method,data,auth:req.headers.authorization==='Bearer '+key,
      routed:req.headers['x-image-route']===routeKey,google:req.headers['x-goog-api-key']===key,
      noKey:!req.headers.authorization && !req.headers['x-goog-api-key'],
      multipart:type.startsWith('multipart/form-data; boundary=') && raw.includes('name="image"') &&
        raw.includes(Buffer.from([137,80,78,71,13,10,26,10]))};
    calls.push(call);
    // CORS headers are deliberately absent on the desktop routes.
    const json=(value,status=200)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(value));};
    if(p==='/text/v1/chat/completions') {
      const content=JSON.stringify({prompt:'Amber eyes, ocean-blue coat, silver earrings',negativePrompt:'blurry reflections'});
      return json({choices:[{message:{content},finish_reason:'stop'}]});
    }
    if(p==='/nai/user/subscription')return json({active:true});
    if(p==='/nai/ai/generate-image'){
      const zip=zipSync({'first.png':[art[0],{level:0}],'second.png':[art[1],{level:6}]});
      res.writeHead(200,{'Content-Type':'application/zip'});
      res.write(zip.subarray(0,9));res.end(zip.subarray(9));return;
    }
    if(p.startsWith('/google/') && p.endsWith(':generateContent'))
      return json({candidates:[{content:{parts:[{text:'illustration'},{inlineData:{mimeType:'image/png',data:art[2].toString('base64')}}]}}]});
    if(p==='/openai/v1/images/generations' || p==='/openai/v1/images/edits')
      return json({data:[{b64_json:art[1].toString('base64')}]});
    if(p==='/sdapi/v1/sd-models')return json([{title:'Harbor XL'},{title:'Linework'}]);
    if(p==='/sdapi/v1/samplers')return json([{name:'Euler a'},{name:'DPM++ 2M'}]);
    if(p==='/sdapi/v1/txt2img' || p==='/sdapi/v1/img2img' || p==='/web/sdapi/v1/txt2img')
      return json({images:[art[0].toString('base64')]});
    if(p==='/upload/image')return json({name:'uploaded.png',type:'input',subfolder:'refs'});
    if(p==='/prompt'){polls=0;return json({prompt_id:'scene-77'});}
    if(p==='/history/scene-77'){
      if(++polls===1 || pending)return json({});
      return json({'scene-77':{status:{completed:true,status_str:'success'},
        outputs:{9:{images:[{filename:'blue moon.png',subfolder:'harbor',type:'output'}]}}}});
    }
    if(p==='/view' && url.searchParams.get('filename')==='blue moon.png' && url.searchParams.get('subfolder')==='harbor'){
      res.writeHead(200,{'Content-Type':'image/png'});res.end(art[2]);return;
    }
    if(p.startsWith('/redirect/')){res.writeHead(307,{location:origin+'/must-not-follow'});res.end();return;}
    if(p.startsWith('/private/'))return json({data:[{url:'https://127.0.0.1/image.png'}]});
    if(p.startsWith('/svg/'))return json({data:[{b64_json:Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString('base64')}]});
    if(p.startsWith('/broken/'))return json({data:[{b64_json:art[0].subarray(0,55).toString('base64')}]});
    if(p.startsWith('/denied/'))return json({error:{message:'echo '+key+' '+routeKey}},401);
    errors.push('unexpected path '+p);json({},404);
  }catch{errors.push('loopback fixture failed');res.destroy();}
});

// Stable, visually distinct local PNG fixtures. A blank or stale crop cannot match both previews.
function samples(){
  function draw(i) {
    const landscape=i===2, canvas=document.createElement('canvas');
    canvas.width=landscape?1024:768;canvas.height=landscape?576:1152;
    const c=canvas.getContext('2d'),w=canvas.width,h=canvas.height;
    const fill=(d,color)=>{c.fillStyle=color;c.fill(new Path2D(d));};
    const circle=(x,y,r,color)=>{c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fillStyle=color;c.fill();};
    const gradient=(top,bottom)=>{
      const g=c.createLinearGradient(0,0,0,h);g.addColorStop(0,top);g.addColorStop(1,bottom);return g;
    };
    c.fillStyle=i===0?gradient('#203b6c','#d68179'):gradient('#153947','#77a7a4');c.fillRect(0,0,w,h);
    for(let j=0;j<130;j++)circle((j*337+31)%w,(j*j*17+123)%h,(j%5)/2,'#fce9b9bf');
    const ink=i===0?'#211e3e':'#102635',gold='#efc386',light=i===0?'#fbcbaf':'#d2eee1';
    if(landscape){
      circle(655,189,115,'#feefc8');
      fill('M0 230L137 308L262 249L401 375L591 297L683 338L875 256L1024 315V576H0Z','#285064');
      fill('M0 405H1024V576H0Z','#173951');
      for(let j=0;j<70;j++)c.fillStyle=j%2?'#ffdfa544':'#68afa855',c.fillRect(629+Math.sin(j*23)*j,406+j*2,20+j/2,2);
      fill('M0 283L110 322L220 354L324 395L457 507L0 576Z M1024 320L891 364L822 450L751 491L1024 536Z',ink);
      fill('M235 363L254 182H280L307 382Z','#e3c9a7');
      fill('M257 183L264 371L306 382L280 183ZM237 181H295V193H237ZM243 141L266 119L292 141Z',ink);
      c.fillStyle=gold;c.fillRect(249,146,36,30);
      fill('M285 146L619 73L621 226L285 176Z','#ffe8a82b');
    }else{
      circle(388,405,307,light);circle(388,405,292,i===0?'#e4a78c':'#85b8b2');
      fill('M243 213C412 91 657 214 615 486C599 645 715 767 765 882L160 1075C149 838 200 733 155 523Q117 312 243 213Z',ink);
      fill('M305 463L464 470L463 720L288 739Q348 650 305 463Z','#c5846e');
      fill('M285 247Q465 182 557 357L534 454L565 512L530 527Q513 629 460 635Q323 619 265 504Q179 340 285 247Z','#f2c3a4');
      fill('M177 361Q181 161 400 157Q596 159 619 389Q526 384 416 259Q449 348 375 441L366 374Q334 454 251 475L247 550L163 502Z',ink);
      fill('M268 429Q199 385 246 498Q265 534 300 500Z','#de9f86');
      fill('M433 424Q481 396 520 422Q483 418 435 445Z M443 459Q482 438 514 452Q477 492 443 459Z',ink);
      circle(486,459,10,gold);circle(490,455,3,'white');
      fill('M489 562Q509 548 530 550Q514 567 489 562Z','#a05652');
      fill('M0 1152L31 979Q63 796 295 684L461 775L546 705Q742 806 768 1014V1152Z',i===0?'#483657':'#1d4857');
      fill('M253 700L289 663L476 766L535 676L575 708L463 1022Z',light);
      fill('M73 1152L181 697L232 636L487 1025L535 766L588 708L738 1152Z',ink);
      fill('M235 643L480 998L269 816Z M553 734L500 1075L595 866Z',gold);
      circle(259,514,10,gold);c.fillStyle=gold;c.fillRect(257,519,4,88);
      fill('M259 572L274 603L259 641L244 603Z',light);
      for(let j=0;j<6;j++)circle(133+j*26,341-j*19,j%2?9:5,gold);
      for(let j=0;j<64;j++)circle((j*237)%w,844+((j*97)%309),j%4,'#f2c28499');
    }
    return canvas.toDataURL().split(',')[1];
  }
  return [0,1,2].map(draw);
}

const unwrapped=globalThis.fetch;
globalThis.fetch=(url,init)=>{
  if(!origin || new URL(url).origin!==origin){
    outside.push(new URL(url).hostname);
    throw Error('Desktop destination outside fixture');
  }
  return unwrapped(url,init);
};
// The public-image downloader uses node:https, which does not pass through fetch.
require('node:https').request=url=>{
  outside.push(new URL(url).hostname);
  throw Error('Unexpected HTTPS download');
};
app.on('browser-window-created',(_event,win)=>{
  win.hide();win.webContents.setBackgroundThrottling(false);
  if(process.platform==='win32'){
    win.setSkipTaskbar(true);win.setOpacity(0);win.showInactive();
  }
  win.webContents.on('console-message',({level,message})=>{if(level==='error')errors.push(message);});
});
function offline(scope,allowWebFixture=false) {
  scope.webRequest.onBeforeRequest((req,done)=>{
    const request=/^(?:https?|wss?|ftp):/i.test(req.url) &&
      !(allowWebFixture && req.url===origin+'/web/sdapi/v1/txt2img');
    if(request)outside.push(new URL(req.url).hostname);
    done({cancel:request});
  });
}
app.whenReady().then(()=>offline(session.defaultSession));
require('../electron/main');

const evaluate=win=>(fn,...args)=>win.webContents.executeJavaScript('('+fn.toString()+')(...'+JSON.stringify(args)+')',true);
async function reload(win,run){
  const loaded=once(win.webContents,'did-finish-load',{signal:AbortSignal.timeout(30000)});
  win.webContents.reload();await loaded;await waitForWorkbench(run,'image');
  await run(async()=>{await Promise.all([NIJANModel.ready,TAImageClient.ready]);return true;});
}

async function webVault(){
  const webSession=session.fromPartition('image-web-vault');offline(webSession,true);
  const win=new BrowserWindow({show:false,webPreferences:{session:webSession,sandbox:true,contextIsolation:true,nodeIntegration:false}});
  const run=evaluate(win);
  try {
    await win.loadFile(path.join(__dirname,'..','assets.html'));await waitForWorkbench(run,'assets');
    const result=await run(async(key,routeKey)=>{
      await TAImageClient.ready;
      const prior=localStorage.getItem('nijan-model');
      await TAImageClient.save({name:'Web image',config:{providerId:'openai',key,model:'gpt-image-1',
        customHeaders:[{name:'X-Image-Route',value:routeKey}]}});
      const raw=localStorage.getItem('nijan-image-model');
      const material=await new Promise((resolve,reject)=>{
        const open=indexedDB.open('nijan-image-model');
        open.onsuccess=()=>{
          const db=open.result,req=db.transaction('keys').objectStore('keys').get('nijan-image-model');
          req.onsuccess=()=>{resolve(req.result);db.close();};req.onerror=()=>reject(req.error);
        };
        open.onerror=()=>reject(open.error);
      });
      let blocked=false;
      try{await crypto.subtle.exportKey('raw',material);}catch{blocked=true;}
      return [!window.nijanDesktop,material.algorithm.name,material.extractable,blocked,
        !!raw && !raw.includes(key) && !raw.includes(routeKey),prior===localStorage.getItem('nijan-model')];
    },key,routeKey);
    assert.deepEqual(result,[true,'AES-GCM',false,true,true,true]);
    await reload(win,run);
    assert.ok(await run((key,routeKey)=>TAImageClient.active()?.hasKey && TAImageClient.secrets().includes(key) &&
      TAImageClient.secrets().includes(routeKey),key,routeKey));
    const webResult=await run(async baseUrl=>{
      const images=await TAImageClient.generate({providerId:'sdwebui',baseUrl,key:''},{prompt:'blue sky'});
      const [row]=await TAImageGallery.add(images);
      const ok=await TAPortraitImage.readable(row.dataUrl);
      const canvas=document.createElement('canvas');canvas.width=112;canvas.height=96;
      const conversions=[];
      for(const mime of ['image/webp','image/jpeg']){
        const normalized=await TAImageClient.reference(canvas.toDataURL(mime));
        conversions.push(normalized.startsWith('data:image/png;base64,') && await TAPortraitImage.readable(normalized));
      }
      return [row.width,row.height,ok,...conversions];
    },origin+'/web');
    assert.deepEqual(webResult,[768,1152,true,true,true]);
    assert.ok(calls.some(r=>r.path==='/web/sdapi/v1/txt2img' && r.noKey));
    await reload(win,run);
    assert.equal(await run(async()=>(await TAImageGallery.list()).length),1);
    await run(()=>{
      const raw=JSON.parse(localStorage.getItem('nijan-image-model'));
      const part=raw.profiles[0].parts[0];
      raw.profiles[0].parts[0]=(part[0]==='A'?'B':'A')+part.slice(1);
      localStorage.setItem('nijan-image-model',JSON.stringify(raw));
    });
    await reload(win,run);
    assert.equal(await run(()=>TAImageClient.locked() && !TAImageClient.active()),true);
    console.log('Browser fetch, JPEG/WebP references, durable gallery and web AES-GCM passed: non-exportable key, restart and ciphertext tamper detection.');
  }finally{win.destroy();}
}

app.whenReady().then(async()=>{
  server.listen(0,'127.0.0.1');await once(server,'listening');
  origin='http://127.0.0.1:'+server.address().port;
  const win=BrowserWindow.getAllWindows()[0], run=evaluate(win), api=win.webContents.debugger;
  const wait=(fn,label,...args)=>poll(()=>run(fn,...args),label,260);
  const q=k=>'[data-is="'+k+'"]',ps=k=>'[data-ps="'+k+'"]',opener='#stage [data-act="image-studio"]';
  const undo='.toast[data-toast-id="image-undo"]:not(.toast-leaving) .toast-action';
  const click=selector=>run(s=>{
    const el=document.querySelector(s);
    if(!el || el.disabled || !el.getClientRects().length || el.closest('[inert]'))throw Error('Unavailable control '+s);
    el.focus({preventScroll:true});el.click();
  },selector);
  const input=(selector,value)=>run((s,v)=>{
    const el=document.querySelector(s);
    if(!el || el.disabled || !el.getClientRects().length || el.closest('[inert]'))throw Error('Unavailable field '+s);
    el.value=v;
    if(el.value!==v)throw Error('Value rejected by '+s);
    el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));
  },selector,value);
  const set=(field,v)=>input(q(field),v);
  const value=field=>run(s=>document.querySelector(s).value,q(field));
  const expand=(field,state=true)=>run((s,open)=>{document.querySelector(s).open=open;},q(field),state);
  const idle=async(label,failed=false)=>{
    await wait(()=>document.querySelector('dialog.image-studio')?.getAttribute('aria-busy')==='false',label);
    const status=await run(()=>{const el=document.querySelector('[data-is="status"]');return {tone:el.dataset.tone,text:el.textContent};});
    assert.equal(status.tone==='error',failed,label+' · '+status.text);
    return status;
  };
  const act=async(field,failed=false)=>{await click(q(field));return idle(field,failed);};
  const show=async()=>{
    await click(opener);await idle('image studio');
    assert.ok(await run(()=>document.querySelector('dialog.image-studio[open]')?.contains(document.activeElement)));
  };
  const closed=()=>wait(()=>!document.querySelector('.image-studio[open]'),'workshop closed');
  const setProvider=async(id,path,credential=key)=>{
    await expand('config');await click(q('new-profile'));
    await set('provider',id);await set('baseUrl',origin+path);
    if(credential)await set('key',credential);
  };
  const download=async(selector,base)=>{
    const dest=path.join(device,base);
    let timer,receive;
    const promise=new Promise((resolve,reject)=>{
      timer=setTimeout(()=>reject(Error('Download timeout '+base)),10000);
      receive=(_e,item)=>{
        item.setSavePath(dest);
        item.once('done',(_event,state)=>state==='completed'?resolve(item.getFilename()):reject(Error('Download '+state)));
      };
      win.webContents.session.once('will-download',receive);
    });
    try{
      const [name]=await Promise.all([promise,click(selector)]);
      return {name,bytes:await fs.readFile(dest)};
    }finally{clearTimeout(timer);win.webContents.session.removeListener('will-download',receive);}
  };
  const viewport=async(width,height=1000)=>{
    await api.sendCommand('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
    await wait(w=>innerWidth===w,'viewport '+width,width);
  };
  const shot=async(name,selector)=>{
    const dir=process.env.QUILVORI_IMAGE_SAMPLE_DIR;
    if(!dir)return;
    await run(async selector=>{
      await document.fonts.ready;
      const target=document.querySelector(selector);
      if(!target?.getClientRects().length)throw Error('Missing screenshot target '+selector);
      const box=target.getBoundingClientRect();
      if(box.bottom<=0 || box.top>=innerHeight)target.scrollIntoView({block:'center',behavior:'instant'});
      for(const img of target.querySelectorAll('img[src]')){
        img.loading='eager';await img.decode();
      }
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    },selector);
    const image=await api.sendCommand('Page.captureScreenshot',{format:'png',fromSurface:true,captureBeyondViewport:false});
    assert.ok(image.data.length>3000);
    await fs.mkdir(dir,{recursive:true});await fs.writeFile(path.join(dir,name+'.png'),Buffer.from(image.data,'base64'));
  };
  const gallerySize=()=>run(async()=>(await TAImageGallery.list()).length);
  const choose=async index=>{
    await run(n=>{
      const el=document.querySelectorAll('[data-is="preview"]')[n];el.focus({preventScroll:true});el.click();
    },index);
    await wait(n=>document.querySelectorAll('[data-is="preview"]')[n].getAttribute('aria-pressed')==='true','selected draft',index);
  };
  const nodeCount=()=>run(()=>document.querySelectorAll('[data-is="preview"]').length);
  const waitUndo=()=>wait(selector=>!!document.querySelector(selector),'undo offer',undo);
  const confirm=async()=>{
    await wait(()=>!!document.querySelector('dialog.is-review[open]'),'review open');
    await click(q('confirm'));
  };
  const goto=async route=>{
    await run(id=>{TAUI.go(id);},route);
    await wait(id=>TAUI.state.route===id && !!document.querySelector('#stage > *'),'route '+route,route);
  };
  await waitForWorkbench(run,'index');api.attach('1.3');
  await api.sendCommand('Emulation.setFocusEmulationEnabled',{enabled:true});
  await viewport(1440,1050);
  for(const sample of await run(samples))art.push(Buffer.from(sample,'base64'));
  const before=await run(async()=>{
    document.querySelector('[data-boot-skip]')?.click();TAI18n.save({lang:'zh',motion:'off',bootAnimation:'off'});
    await Promise.all([TAImageClient.ready,NIJANModel.ready]);
    const canvas=document.createElement('canvas');canvas.width=360;canvas.height=360;
    const ctx=canvas.getContext('2d'),sky=ctx.createLinearGradient(0,0,0,360);
    sky.addColorStop(0,'#292c59');sky.addColorStop(1,'#ed9991');ctx.fillStyle=sky;ctx.fillRect(0,0,360,360);
    ctx.fillStyle='#ffdea9';ctx.beginPath();ctx.arc(162,164,78,0,Math.PI*2);ctx.fill();
    ctx.fillStyle='#524571';ctx.fill(new Path2D('M0 146L98 207L204 172L360 112V360H0Z'));
    ctx.fillStyle='#2f305a';ctx.fill(new Path2D('M0 199L229 230L360 171V360H0Z'));
    ctx.fillStyle='#1d2340';ctx.fillRect(0,236,360,124);
    ctx.fillStyle='#ffdca662';
    for(let j=0;j<27;j++)ctx.fillRect(125+Math.sin(j*13)*42,240+j*4,36+(j%4)*15,1.6);
    const library=TAStore.emptyLibrary();
    library.assets=[{id:0,name:'旧画稿.png',kind:'avatar',mime:'image/png',dataUrl:canvas.toDataURL()}];
    library.characters=[{id:0,name:'澄澜',description:'靛青海军大衣，站在灯塔下。',personality:'安静敏锐',tags:['航海','夜色'],
      first_mes:'这份问候不应发送',avatarAssetId:'0',expressionAssetIds:[],alternate_greetings:[],
      stMetadata:{extensions:{vendor:{extra:[0,false,'x']}}}}];
    library.worldBooks=[{id:'0',name:'灯海群岛',description:'黄昏的海港与潮汐',coverAssetId:0,
      entries:[{id:0,comment:'守望塔',keys:['海港'],content:'满月升起，山脊上亮起白色灯塔。',position:'before_char',enabled:true}]}];
    library.writingReferences=[{...TAWritingReferences.fromText('澄澜 · 外貌档案','眼睛：琥珀色虹膜。\n服饰：银色长耳坠。','appearance'),id:0,edition:'s1'},
      {...TAWritingReferences.fromText('剧情梗概','未勾选的秘密设定','other'),id:'unused',edition:'s2'}];
    await TAUI.commitLibrary(TAStore.verify(library),[],true);
    TAUI.state.cardView='edit';TAUI.state.sel.character='0';TAUI.go('characters');
    return structuredClone({card:TAUI.state.lib.characters[0],book:TAUI.state.lib.worldBooks[0],
      textConfig:localStorage.getItem('nijan-model'),storage:TAImageClient.storage,configured:NIJANModel.configured()});
  });
  assert.equal(before.storage,'desktop');assert.equal(before.configured,false);
  await wait(()=>!document.querySelector('[data-boot-skip]'),'boot finished');

  await show();
  assert.equal(await value('provider'),'novelai');
  await set('name','海港 · 胶片');await set('baseUrl',origin+'/nai/ai/generate-image');await set('key',key);
  await expand('extras');await set('customHeaders','X-Image-Route: '+routeKey);
  await act('connect');await act('save-profile');
  const initial=await run((key,routeKey)=>{
    const raw=localStorage.getItem('nijan-image-model'), fields=['model','prompt','negativePrompt'];
    return {hidden:!!raw && !raw.includes(key) && !raw.includes(routeKey),text:localStorage.getItem('nijan-model'),
      has:TAImageClient.active().hasKey && TAImageClient.active().hasHeaders,
      empty:['key','customHeaders'].every(k=>!document.querySelector('[data-is="'+k+'"]').value),
      protected:fields.every(k=>document.querySelector('[data-is="'+k+'"]').hasAttribute('data-no-translate'))};
  },key,routeKey);
  assert.deepEqual(initial,{hidden:true,text:before.textConfig,has:true,empty:true,protected:true});
  await shot('01-config','dialog.image-studio');
  await expand('config',false);await expand('sources');
  await click('[data-writing="0"]');await set('style','tags');
  const count=calls.length;
  await act('craft');
  const draft=await value('prompt');
  assert.match(draft,/琥珀色虹膜/);assert.match(draft,/银色长耳坠/);assert.match(draft,/靛青海军大衣/);
  assert.equal(draft.split('服饰').length,2);assert.equal(draft.split('眼睛').length,2);
  assert.doesNotMatch(draft,/未勾选|问候/);assert.ok(await value('negativePrompt'));
  assert.equal(calls.length,count,'local craft does not contact a provider');
  assert.equal(await gallerySize(),0);
  await act('use-current');
  assert.ok(await run(()=>document.querySelector('[data-is="references"] figcaption[data-no-translate]')?.textContent==='旧画稿.png'));
  await set('strength','0.72');await set('fidelity','0.85');
  await set('count','2');await set('seed','0');await set('prompt',draft+', rim light');
  await expand('sources',false);await act('generate');
  assert.equal(await nodeCount(),2);assert.equal(await gallerySize(),2);
  const nai=calls.find(r=>r.path==='/nai/ai/generate-image');
  assert.ok(nai?.auth && nai.routed);assert.match(nai.data.input,/rim light/);
  assert.equal(nai.data.parameters.n_samples,2);
  assert.equal(nai.data.parameters.director_reference_images.length,1);
  assert.deepEqual(nai.data.parameters.director_reference_strength_values,[0.72]);
  assert.equal(nai.data.parameters.seed,0);
  const untouched=await run(()=>[TAUI.state.lib.characters[0],TAUI.state.lib.assets.length]);
  assert.deepEqual(untouched,[before.card,1]);
  await choose(1);
  await run(()=>{document.querySelector('[data-is="body"]').scrollTop=78;});
  await shot('02-gallery','dialog.image-studio');
  await click(q('zoom'));await wait(()=>!!document.querySelector('dialog.is-zoom[open]'),'zoom');
  await click(q('back'));
  await set('prompt','edited');await click(q('reuse'));
  assert.equal(await value('prompt'),draft+', rim light');assert.equal(await value('seed'),'1');
  const downloaded=await download(q('download'),'art.png');await idle('PNG download');
  assert.match(downloaded.name,/\.png$/i);assert.deepEqual(downloaded.bytes,art[1]);
  await act('pin');
  assert.ok(await run(async()=>(await TAImageGallery.list())[1].pinned));
  await click(q('adopt'));await closed();
  const cropReady=()=>wait(()=>document.querySelector('[data-ps="save"]')?.disabled===false,'crop encoding');
  await cropReady();
  assert.equal(await run(()=>TAUI.state.lib.characters[0].avatarAssetId),'0');
  assert.ok(await run(()=>document.querySelector('[data-ps="source"]').textContent.includes('768 × 1152')));
  for(const ratio of ['1:1','3:4','2:3']){
    await input(ps('aspect'),ratio);await cropReady();
    const value=await run(()=>['crop','avatar','card'].map(name=>{
      const el=document.querySelector('[data-ps="'+name+'"]');
      return [el.width/el.height,el.getContext('2d').getImageData(el.width/2,el.height/2,1,1).data[3]];
    }));
    const [a,b]=ratio.split(':').map(Number);
    assert.deepEqual(value,[[a/b,255],[1,255],[2/3,255]]);
  }
  await input(ps('zoom'),'1.35');await cropReady();
  const start=await run(()=>{
    const canvas=document.querySelector('[data-ps="crop"]');canvas.scrollIntoView({block:'center',behavior:'instant'});
    const box=canvas.getBoundingClientRect();return {x:Math.round(box.x+box.width/2),y:Math.round(box.y+box.height/2),pixels:canvas.toDataURL()};
  });
  const {x,y}=start;
  for (const [type,dx,dy] of [['mouseDown',0,0],['mouseMove',26,18],['mouseUp',26,18]])
    win.webContents.sendInputEvent({type,x:x+dx,y:y+dy,button:'left',clickCount:1,modifiers:type==='mouseMove'?['leftButtonDown']:[]});
  await wait(p=>document.querySelector('[data-ps="crop"]').toDataURL()!==p,'dragged crop',start.pixels);
  await cropReady();await shot('03-crop','dialog.portrait-studio');
  await click(ps('save'));await waitUndo();
  const portrait=await run(async()=>{
    const card=TAUI.state.lib.characters[0],asset=TAStore.byId(TAUI.state.lib.assets,card.avatarAssetId);
    const image=await TAPortraitImage.read(asset.dataUrl);
    return {changed:!TAStore.sameId(card.avatarAssetId,0),ratio:image.width/image.height,
      history:(await TAHistory.list('characters','0'))[0]?.value,kind:asset.kind};
  });
  assert.ok(portrait.changed && Math.abs(portrait.ratio-2/3)<0.002);
  assert.equal(portrait.kind,'avatar');assert.deepEqual(portrait.history,before.card);
  await shot('03b-portrait-adopted','#stage .qv-card-toolbar');
  await click(undo);
  await wait(()=>TAUI.state.lib.characters[0].avatarAssetId==='0','undo portrait to original id and type');
  assert.deepEqual(await run(()=>TAUI.state.lib.characters[0]),before.card);
  console.log('NovelAI ZIP, local appearance prompt, two previews, download, all crop ratios, pointer drag and exact portrait undo passed.');

  await reload(win,run);
  assert.equal(await gallerySize(),2);
  assert.equal(await run(()=>TAImageClient.active().name),'海港 · 胶片');
  await goto('lore');await show();
  assert.equal(await run(()=>document.querySelector('[data-is="source-note"]').textContent),
    '未配置文本模型，将在本机拼装提示词。');
  const savedText=await run(async(base,key)=>{
    NIJANModel.save({baseUrl:base+'/text/v1',model:'harbor-writer',key,protocol:'chat',useDesktopProxy:true});
    await NIJANModel.flushCredentials();
    return localStorage.getItem('nijan-model');
  },origin,textKey);
  const priorCalls=calls.length;
  await act('craft');
  assert.equal(calls.length,priorCalls,'a text model enabled after opening must not receive a local-only extraction');
  assert.equal(await value('prompt'),'');
  await setProvider('gemini','/google/v1beta');await set('name','月光 · Nano Banana');
  await act('save-profile');
  assert.equal(await run(()=>localStorage.getItem('nijan-model')),savedText);
  assert.equal(await value('model'),'gemini-nano-banana-2.1');
  await expand('config',false);await expand('sources');
  assert.ok(await run(()=>document.querySelector('[data-entry="0"]').checked));
  await act('craft');
  assert.match(await value('prompt'),/Amber eyes/);
  const task=calls.find(r=>r.path==='/text/v1/chat/completions');
  assert.ok(task);assert.match(JSON.stringify(task.data),/白色灯塔/);
  assert.doesNotMatch(JSON.stringify(task.data),/未勾选|琥珀色虹膜|isolated-image-token/);
  await set('prompt','满月升起，白色灯塔与深蓝海港。');
  await act('use-current');await set('asset-source','0');await idle('second reference');
  await click(q('transparent'));await act('generate');
  const google=calls.find(r=>r.path.endsWith(':generateContent'));
  assert.ok(google.google);assert.equal(google.data.contents[0].parts.filter(p=>p.inlineData).length,2);
  assert.equal(google.data.generationConfig.imageConfig.aspectRatio,'16:9');
  assert.match(google.data.contents[0].parts.at(-1).text,/transparent/);
  assert.equal(await nodeCount(),3);
  await click(q('adopt'));
  await wait(()=>!!document.querySelector('.is-review[open]'),'cover confirmation');
  assert.equal(await run(()=>document.querySelectorAll('.is-review img').length),2);
  await shot('04-cover-confirm','dialog.is-review');
  await click(q('back'));await idle('cancel cover');
  assert.deepEqual(await run(()=>TAUI.state.lib.worldBooks[0]),before.book);
  await click(q('adopt'));await confirm();await closed();await waitUndo();
  const cover=await run(async()=>{
    const book=TAUI.state.lib.worldBooks[0],asset=TAStore.byId(TAUI.state.lib.assets,book.coverAssetId);
    const img=document.querySelector('img[data-book-cover]');await img.decode();
    return {id:book.coverAssetId,kind:asset.kind,width:img.naturalWidth,history:(await TAHistory.list('worldBooks',0))[0]?.value};
  });
  assert.ok(cover.id && cover.id!==0);assert.equal(cover.kind,'background');assert.equal(cover.width,1024);
  assert.deepEqual(cover.history,before.book);
  await shot('05-cover-adopted','#stage .qc-book-toolbar');
  await click(undo);
  await wait(()=>TAUI.state.lib.worldBooks[0].coverAssetId===0,'undo previous cover');
  assert.deepEqual(await run(()=>TAUI.state.lib.worldBooks[0]),before.book);
  console.log('Gemini, text model extraction, two references, cover confirmation, cancel, adoption and exact undo passed.');

  await goto('assets');await show();
  await expand('config');
  const storedIds=await run(()=>TAImageClient.profiles().map(p=>p.id));
  assert.equal(storedIds.length,2);
  await set('profile',storedIds[0]);await idle('profile switch');
  assert.equal(await value('provider'),'novelai');
  await set('baseUrl',origin+'/changed');
  await act('connect',true);
  assert.ok(!calls.some(r=>r.path.startsWith('/changed')),'old credentials cannot follow endpoint edits');
  await set('profile',storedIds[1]);await idle('profile reselect');
  assert.equal(await value('provider'),'gemini');
  await setProvider('openai','/openai/v1');await set('prompt','A little harbor seal with a green scarf');
  const cleanCalls=calls.length;
  await set('negativePrompt',key);await act('generate',true);
  assert.equal(calls.length,cleanCalls,'do not send credentials accidentally pasted into prompts');
  await set('negativePrompt','blur');
  await act('generate');
  assert.ok(calls.find(r=>r.path==='/openai/v1/images/generations')?.auth);
  await run(()=>{
    const input=document.querySelector('[data-is="files"]'),dt=new DataTransfer();
    const bytes=Uint8Array.from(atob(TAStore.byId(TAUI.state.lib.assets,'0').dataUrl.split(',')[1]),c=>c.charCodeAt(0));
    dt.items.add(new File([bytes],'画室 · 参考.png',{type:'image/png'}));input.files=dt.files;
    input.dispatchEvent(new Event('change',{bubbles:true}));
  });
  await idle('local upload');
  assert.equal(await run(()=>document.querySelector('[data-is="references"] figcaption').textContent),'画室 · 参考.png');
  await act('generate');
  assert.ok(calls.find(r=>r.path==='/openai/v1/images/edits')?.multipart);
  await click(q('clear-references'));
  await set('kind','expression');
  const assetCount=()=>run(()=>TAUI.state.lib.assets.length);
  const initialAssets=await assetCount();
  await click(q('asset'));await wait(()=>!!document.querySelector('.is-review[open]'),'asset review');
  assert.equal(await assetCount(),initialAssets);
  await confirm();await closed();await waitUndo();
  assert.equal(await assetCount(),initialAssets+1);
  assert.equal(await run(()=>TAStore.byId(TAUI.state.lib.assets,TAUI.state.sel.asset).kind),'expression');
  await click(undo);
  await wait(n=>TAUI.state.lib.assets.length===n,'atomic asset undo',initialAssets);

  await show();await setProvider('sdwebui','','');await act('connect');
  assert.equal(await value('model'),'Harbor XL');assert.equal(await value('sampler'),'Euler a');
  await set('prompt','A sketch of a lighthouse');await act('generate');
  assert.ok(calls.find(r=>r.path==='/sdapi/v1/txt2img')?.noKey);
  await set('asset-source','0');await idle('SD asset reference');await act('generate');
  assert.ok(calls.find(r=>r.path==='/sdapi/v1/img2img')?.data.init_images[0]);
  assert.equal(await nodeCount(),7);
  const graph={
    3:{class_type:'KSampler',inputs:{seed:12,steps:30,cfg:5}},
    5:{class_type:'EmptyLatentImage',inputs:{width:512,height:512,batch_size:1}},
    6:{class_type:'CLIPTextEncode',inputs:{text:'old'}},7:{class_type:'CLIPTextEncode',inputs:{text:'old negative'}},
    8:{class_type:'LoadImage',inputs:{image:'old.png'}},
  };
  await setProvider('comfyui','','');
  await run(graph=>{
    const el=document.querySelector('[data-is="workflow-file"]'),dt=new DataTransfer();
    dt.items.add(new File([JSON.stringify(graph)],'harbor-api.json',{type:'application/json'}));
    el.files=dt.files;el.dispatchEvent(new Event('change',{bubbles:true}));
  },graph);
  await idle('Comfy workflow import');assert.deepEqual(JSON.parse(await value('workflow')),graph);
  for(const [name,node] of Object.entries({prompt:'6.inputs.text',negative:'7.inputs.text',seed:'3.inputs.seed',
    image:'8.inputs.image',width:'5.inputs.width',height:'5.inputs.height',count:'5.inputs.batch_size',
    steps:'3.inputs.steps',cfg:'3.inputs.cfg'}))await set('bind-'+name,node);
  await set('prompt','Moonlit lighthouse');await set('negativePrompt','letters');await set('seed','27');
  await set('aspectRatio','16:9');await act('generate');
  assert.ok(calls.find(r=>r.path==='/upload/image')?.multipart);
  const submitted=calls.find(r=>r.path==='/prompt');
  assert.ok(submitted.noKey);
  const workflow=submitted.data.prompt;
  assert.equal(workflow[8].inputs.image,'refs/uploaded.png');
  assert.equal(workflow[6].inputs.text,'Moonlit lighthouse');
  assert.equal(workflow[7].inputs.text,'letters');assert.equal(workflow[3].inputs.seed,27);
  assert.deepEqual(workflow[5].inputs,{width:1024,height:576,batch_size:1});
  assert.ok(polls>=2);assert.equal(await nodeCount(),8);
  pending=true;
  const promptCalls=calls.filter(r=>r.path==='/prompt').length;
  await click(q('generate'));
  await poll(()=>calls.filter(r=>r.path==='/prompt').length>promptCalls && polls>0,'Comfy polling');
  await click(q('stop'));await idle('cancelled job');
  pending=false;
  assert.equal(await nodeCount(),8);
  await act('remove');assert.equal(await gallerySize(),7);
  await click(q('close'));await closed();
  assert.ok(await run(selector=>document.activeElement===document.querySelector(selector),opener));
  // An explicit target can be opened from another page. A stale editor or
  // modified target cannot silently commit, even if the ID is still identical.
  await run(async()=>{
    TAUI.state.sel.character='another';
    await TAImageStudioPanel.open({mode:'character',targetId:'0'});
  });
  await idle('explicit target');await click(q('adopt'));await cropReady();
  await run(()=>{TAUI.state.lib.characters[0].description+=' guard';});
  await click(ps('save'));
  await wait(()=>document.querySelector('[data-ps="status"]')?.textContent.includes(TAUI.t('sync.staleWork')),'stale crop rejected');
  assert.equal(await assetCount(),initialAssets);
  await click(ps('close'));
  await wait(()=>!document.querySelector('.portrait-studio'),'stale crop dismissed');
  await run(async original=>{
    TAUI.state.lib.characters[0].description=original;
    await TAImageStudioPanel.open({mode:'character',targetId:'0'});
  },before.card.description);
  await idle('explicit target reopened');await click(q('adopt'));await cropReady();await click(ps('save'));await waitUndo();
  assert.equal(await run(()=>TAUI.state.sel.character),'another');
  assert.notEqual(await run(()=>TAUI.state.lib.characters[0].avatarAssetId),'0');
  await click(undo);await wait(()=>TAUI.state.lib.characters[0].avatarAssetId==='0','other page undo');
  assert.deepEqual(await run(()=>TAUI.state.lib.characters[0]),before.card);
  await run(()=>{TAUI.state.sel.character=0;});
  await show();await click(q('zoom'));
  const keyboard=key=>{for(const type of ['keyDown','keyUp'])win.webContents.sendInputEvent({type,keyCode:key});};
  keyboard('Escape');
  await wait(()=>!document.querySelector('dialog.is-review[open]') && document.activeElement?.dataset.is==='zoom','zoom keyboard return');
  keyboard('Escape');await closed();
  assert.ok(await run(selector=>document.activeElement===document.querySelector(selector),opener));
  console.log('OpenAI generations and binary edits, asset adoption and undo, SD models, samplers and Comfy upload, history, view and stop passed.');

  // Failures are handled locally. Do not allow an echoed credential to reach the UI or backup.
  const result=await run(async(base,key,routeKey,textKey)=>{
    const codes=[];
    for(const path of ['redirect','private','svg','broken','denied']){
      try{
        await TAImageClient.generate({providerId:'openai',key,baseUrl:base+'/'+path,model:'gpt-image-1'},{prompt:'testing'});
        codes.push('accepted');
      }catch(err){codes.push(err.code);}
    }
    const detail='Credential check '+key+' · '+routeKey+' · '+textKey;
    TASystemMessagePanel.record({category:'alerts',event:'界面警告',severity:'warning',summary:detail,detail});
    const drafts=await TAImageGallery.list(),stored=sessionStorage.getItem(TASystemMessages.key);
    const surfaces=[localStorage.getItem('nijan-image-model'),JSON.stringify(TAUI.state.lib),JSON.stringify(drafts),
      stored,JSON.stringify(TAImageClient.profiles()),document.body.innerText];
    return {codes,clean:surfaces.every(value=>value && ![key,routeKey,textKey].some(s=>value.includes(s))),
      statuses:JSON.parse(stored).filter(r=>String(r.taskId).startsWith('image-')).map(r=>r.status)};
  },origin,key,routeKey,textKey);
  assert.deepEqual(result.codes,['redirect','unsafe-url','invalid-image','invalid-image','auth-failed']);
  assert.equal(result.clean,true);assert.ok(result.statuses.includes('validated'));
  assert.ok(result.statuses.includes('cancelled') && result.statuses.includes('error'));
  assert.ok(!calls.some(r=>r.path==='/must-not-follow'));
  const languages=['zh','en','ja','ru','ko','th'];
  for(const width of [430,1440]){
    await viewport(width,width===430?880:1050);
    for(const lang of languages)for(const scheme of ['dark','light']){
      await run((lang,scheme)=>{
        TAI18n.save({lang});
        const theme=TAUI.ensureTheme();
        const preset=TARoomTheme.presets.find(p=>p.id===(scheme==='light'?'ivory-frost':'starlight-amethyst'));
        theme.useRoomPalette=false;theme.vars={...theme.vars,...preset.vars};
        TAUI.applyTheme();TAUI.renderStage();
      },lang,scheme);
      await show();
      await expand('config');
      const dimensions=await run(async()=>{
        await document.fonts.ready;
        const dialog=document.querySelector('dialog.image-studio');
        const mismatches=[];
        for(const el of [dialog,...dialog.querySelectorAll('header, section, footer, details, .is-row, .is-grid, .is-scroll, .is-workspace, .is-tiles, button, label')]){
          if(!el.clientWidth || !el.getClientRects().length)continue;
          const rect=el.getBoundingClientRect();
          if(el.scrollWidth>el.clientWidth+2 || rect.left < -1 || rect.right>innerWidth+1)
            mismatches.push([el.tagName,el.className,el.dataset.is,el.clientWidth,el.scrollWidth]);
        }
        return {scheme:document.body.dataset.pageScheme,lang:document.documentElement.lang.split('-')[0],
          title:document.querySelector('#image-studio-title').textContent,expected:TAI18n.t('AI 绘卷工坊'),
          unlocalized:/\bimage\.[a-z]+\b/i.test(dialog.innerText),mismatches};
      });
      assert.equal(dimensions.scheme,scheme);assert.equal(dimensions.lang,lang);
      assert.equal(dimensions.title,dimensions.expected);
      if(lang!=='zh')assert.notEqual(dimensions.title,'AI 绘卷工坊');
      assert.equal(dimensions.unlocalized,false);
      assert.deepEqual(dimensions.mismatches,[],[lang,scheme,width,JSON.stringify(dimensions.mismatches)].join(' '));
      if(width===1440 && lang==='en' && scheme==='light')await shot('07-config-en-light','dialog.image-studio');
      if(width===430 && lang==='zh' && scheme==='light'){
        await expand('config',false);
        await run(()=>document.querySelector('[data-is="proof"]').scrollIntoView({block:'start',behavior:'instant'}));
        await shot('06-narrow-light','dialog.image-studio');
      }
      await click(q('close'));await closed();
    }
  }
  await run(()=>TAI18n.save({lang:'zh'}));
  await goto('backup');
  const backup=await download('#save-backup','backup.json');
  const json=backup.bytes.toString('utf8');
  assert.ok(json.includes('灯海群岛') && json.includes('澄澜'));
  for(const forbidden of [key,routeKey,textKey,'nijan-image-model','quilvori-image-drafts','Moonlit lighthouse','rim light','A sketch of a lighthouse'])
    assert.ok(!json.includes(forbidden),'credential or draft leaked into exported backup');
  const oldIdentity=await run(()=>TALibraryDB.identity());
  assert.ok(await gallerySize()>0);
  await click('#backup-clear');await click('#modal-root [data-act="yes"]');
  await wait(id=>!TAUI.state.lib.characters.length && TALibraryDB.identity()!==id,'clear library',oldIdentity);
  assert.equal(await gallerySize(),0);
  assert.ok(await run(()=>TAImageClient.active()?.hasKey));
  await reload(win,run);assert.equal(await gallerySize(),0);
  await goto('assets');await show();
  await set('prompt','New collection');await act('generate');
  assert.equal(await gallerySize(),1);
  await click(q('clear'));await confirm();await idle('delete all drafts');
  assert.equal(await gallerySize(),0);
  // Pinned images never get evicted, and a paid result remains reviewable for this session.
  await run(async()=>{
    const canvas=document.createElement('canvas');canvas.width=128;canvas.height=96;
    const row={dataUrl:canvas.toDataURL(),model:'fixture',params:{prompt:'local'}};
    const added=await TAImageGallery.add(Array.from({length:24},()=>row));
    for(const item of added)await TAImageGallery.pin(item.id,true);
  });
  await act('generate');
  assert.equal(await gallerySize(),24);
  assert.equal(await run(()=>document.querySelectorAll('[data-is="preview"][data-temporary]').length),1);
  assert.ok(await run(()=>document.querySelector('[data-is="preview"][aria-pressed="true"]').hasAttribute('data-temporary')));
  const transient=await download(q('download'),'transient.png');await idle('temporary download');
  assert.deepEqual(transient.bytes,art[2]);
  await click(q('clear'));await confirm();await idle('clear pinned and transient');
  assert.equal(await nodeCount(),0);
  await act('generate');assert.equal(await gallerySize(),1);
  await expand('config');await click(q('remove-profile'));await confirm();await idle('removed image profile');
  assert.equal(await run(()=>TAImageClient.profiles().length),1);
  const failedReplace=await run(async()=>{
    const lib=TAStore.emptyLibrary();
    lib.characters=[{id:1,name:'duplicate'},{id:1,name:'duplicate'}];
    try{await TAUI.commitLibrary(lib,[],false,null,{resetWorldEditors:true});return false;}
    catch{return true;}
  });
  assert.ok(failedReplace);assert.equal(await gallerySize(),1);
  assert.ok(await run(()=>!!document.querySelector('dialog.image-studio[open]')));
  await run(async()=>{await TAUI.commitLibrary(TAStore.emptyLibrary(),[],false,null,{resetWorldEditors:true});});
  await closed();assert.equal(await gallerySize(),0);
  await run(async()=>{
    const lib=TAStore.emptyLibrary();
    lib.characters=[{id:0,name:'Mariner'}];
    await TAUI.commitLibrary(TAStore.verify(lib));
    TAUI.go('backup');
    const canvas=document.createElement('canvas');canvas.width=200;canvas.height=300;
    const [image]=await TAImageGallery.add({dataUrl:canvas.toDataURL()});
    TAPortraitStudioPanel.open(TAUI.state.lib.characters[0],undefined,image);
  });
  await cropReady();
  await run(async()=>{await TAUI.commitLibrary(TAStore.emptyLibrary(),[],true);});
  await wait(()=>!document.querySelector('[data-image-crop]'),'library clear removes a detached generated crop');
  assert.equal(await gallerySize(),0);
  await webVault();
  assert.deepEqual(outside,[]);assert.deepEqual(errors,[]);
  console.log('Verified redaction and downloaded backup, 6 languages × 2 widths × 2 themes, gallery isolation after erase, reload and replacement.');
  console.log('Image studio passed. Loopback calls:',calls.length,'external requests:',outside.length,'console or server errors:',errors.length);
  server.close();server.closeAllConnections();app.exit(0);
}).catch(error=>{server.close();server.closeAllConnections();console.error(error.stack || error);app.exit(1);});
