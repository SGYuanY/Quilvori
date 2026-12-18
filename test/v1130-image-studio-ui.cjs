/* Real sandboxed preload and vault. No account, external service or production profile. */
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const http=require('node:http');
const {once}=require('node:events');
const {zipSync}=require('fflate');
const {deflateSync}=require('node:zlib');
require('../js/png.js');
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
let origin='',polls=0,pending=false,waveReply,catalogReply,sdReply;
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
    if(waveReply?.at===calls.length){
      const current=waveReply;
      if(current.failure==='stop'){res.once('close',()=>{current.closed=true;});return;}
      if(current.failure==='invalid')return json({candidates:[{content:{parts:[{inlineData:{mimeType:'image/png',data:'AAAA'}}]}}]});
      return json({error:{message:'fixture failure'}},current.failure);
    }
    if(p==='/system_stats')return json({devices:[]});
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
    if(catalogReply && (p==='/sdapi/v1/sd-models' || p==='/sdapi/v1/samplers'))return json(...catalogReply);
    if(sdReply && (p==='/sdapi/v1/txt2img' || p==='/sdapi/v1/img2img'))return json(sdReply);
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

function transparencyFixtures(){
  function chunk(name,bytes){
    const block=Buffer.alloc(12+bytes.length);
    block.writeUInt32BE(bytes.length);block.write(name,4);bytes.copy(block,8);
    block.writeUInt32BE(TAPng.crc32(block.subarray(4,-4)),block.length-4);
    return block;
  }
  function make(color,w,h,blocks,rows){
    const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(w);ihdr.writeUInt32BE(h,4);ihdr[8]=8;ihdr[9]=color;
    return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',ihdr),...blocks,
      chunk('IDAT',deflateSync(rows)),chunk('IEND',Buffer.alloc(0))]);
  }
  return {
    indexed:make(3,2,1,[chunk('PLTE',Buffer.from([50,90,10,180,0,90])),chunk('tRNS',Buffer.from([0,255]))],Buffer.from([0,0,1])),
    redundant:make(6,5,9,[chunk('tRNS',Buffer.from('PRIVATE-PNG-'.repeat(180)))],Buffer.alloc(9*21)),
  };
}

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

// Independent renderer windows share Web Crypto, localStorage, Web Locks and
// IndexedDB. The fetch boundary records request bytes and never contacts a host.
async function waveWindows(){
  const partition=session.fromPartition('wave1-shared');
  offline(partition);
  const windows=[];
  async function openWindow(){
    const win=new BrowserWindow({show:false,width:1440,height:1024,webPreferences:{
      session:partition,sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
    windows.push(win);
    const run=evaluate(win);
    await win.loadFile(path.join(__dirname,'..','assets.html'));
    await waitForWorkbench(run,'assets');
    await run(async()=>{
      document.querySelector('[data-boot-skip]')?.click();
      TAI18n.save({lang:'zh',motion:'off',bootAnimation:'off'});
      await Promise.all([TAImageClient.ready,NIJANModel.ready]);
      const canvas=document.createElement('canvas');canvas.width=48;canvas.height=48;
      canvas.getContext('2d').fillRect(4,4,28,28);
      const q=window.wave={data:canvas.toDataURL(),wire:[],events:[]};
      q.el=(key,type='is')=>document.querySelector('[data-'+type+'="'+key+'"]');
      q.set=(key,value,type)=>{const el=q.el(key,type);el.value=value;
        el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));};
      q.busy=()=>document.querySelector('dialog.image-studio[open]')?.getAttribute('aria-busy');
      q.open=async(type='is')=>{
        if(type==='ix')await TAImageExpressionPanel.open({collection:'characters',targetId:'0'});
        else await TAImageStudioPanel.open({mode:type==='world'?'world':'character',targetId:0});
      };
      q.close=()=>{TAImageStudioPanel.close();TAImageExpressionPanel.close();};
      q.saveText=async(route,model='writer')=>{
        NIJANModel.save({providerId:'custom',protocol:'chat',model,baseUrl:'http://127.0.0.1:49111/'+route+'/v1',
          key:'text-credential-qa',useDesktopProxy:false,customHeaders:[{name:'X-Route',value:'text-routing-qa'}]});
        await NIJANModel.flushCredentials();
      };
      q.saveImage=(route,id)=>TAImageClient.save({id,name:route,config:{providerId:'gemini',
        baseUrl:'http://127.0.0.1:49111/'+route+'/v1beta',key:'image-credential-qa',model:'fixture-image',
        customHeaders:[{name:'X-Color',value:'326577'}]}});
      q.hold=()=>new Promise(resolve=>{
        const tx=TALibraryDB.database().transaction('library','readwrite'),table=tx.objectStore('library');
        const deadline=performance.now()+12000;
        q.held=true;
        function loop(){resolve();if(q.held && performance.now()<deadline)table.getKey('current').onsuccess=loop;}
        table.getKey('current').onsuccess=loop;
      });
      q.raw=()=>new Promise((resolve,reject)=>{
        const req=indexedDB.open('quilvori-image-drafts');
        req.onerror=()=>reject(req.error);
        req.onsuccess=()=>{
          const db=req.result,read=db.transaction('gallery').objectStore('gallery').get('current');
          read.onsuccess=()=>{resolve(JSON.stringify(read.result ?? {}));db.close();};
          read.onerror=()=>reject(read.error);
        };
      });
      addEventListener('nijan-task',({detail:{id,label,status,scope}})=>q.events.push({id,label,status,scope}));
      const original=window.fetch;
      window.fetch=async(url,options)=>{
        if(/^(?:data|blob):/.test(String(url)))return original(url,options);
        const {origin,pathname}=new URL(url);
        if(origin!=='http://127.0.0.1:49111')throw Error('Unplanned fixture endpoint');
        q.wire.push({pathname,body:options.body,signal:options.signal});
        if(pathname.endsWith('/chat/completions')){
          const content=JSON.stringify({prompt:'clean blue coat',negativePrompt:'blur'});
          return Response.json({choices:[{message:{content},finish_reason:'stop'}]});
        }
        if(!pathname.endsWith(':generateContent'))throw Error('Unexpected image endpoint');
        if(q.delay)await q.delay.promise;
        return Response.json({candidates:[{content:{parts:[{inlineData:{mimeType:'image/png',data:q.data.split(',')[1]}}]}}]});
      };
    });
    return run;
  }
  try{
    const a=await openWindow(),api=windows[0].webContents.debugger;
    api.attach('1.3');
    const wait=(fn,label,...args)=>poll(()=>a(fn,...args),label,230);
    const idle=()=>wait(()=>wave.busy()==='false','active workshop idle');
    const act=async(key,type='is')=>{await a((k,t)=>wave.el(k,t).click(),key,type);await idle();};
    const count=()=>a(()=>wave.wire.length);
    const current=await a(async()=>{
      const lib=TAStore.emptyLibrary();
      lib.characters=[{...TACharacterEditor.create(),id:0,name:'Rain',description:'CHECKED ink unsaved-image-qa',
        personality:'PERSONALITY',tags:['TAGS'],first_mes:'EXCLUDED greeting'}];
      lib.worldBooks=[{id:0,name:'Moon',description:'HARBOR',entries:[{...TAWorldEditor.createEntry(),id:'0',content:'HILL'}]}];
      await TAUI.commitLibrary(TAStore.verify(lib),[],true);
      TAUI.state.sel.character=0;TAUI.state.sel.book='0';TAUI.state.sel.entry=0;
      await wave.saveImage('art-A');
      return TALibraryDB.identity();
    });
    const b=await openWindow();
    assert.equal(await b(()=>TALibraryDB.identity()),current);
    const setText=async(route,model='writer')=>{
      await b((name,model)=>wave.saveText(name,model),route,model);
      await wait((name,id)=>!NIJANModel.credentialStatus().opening && NIJANModel.load().baseUrl.includes('/'+name+'/') &&
        NIJANModel.configured()===!!id,'text connection '+route,route,model);
    };
    async function notice(type,active,total){
      const state=await a((type,active,total)=>{
        const field=key=>wave.el(key,type),button=field('craft'),sources=field('sources');
        const method=TAUI.t(active?'仅将勾选的内容交给文本模型提炼。':'未配置文本模型，将在本机拼装提示词。');
        const amount=TAUI.t('image.sources',{count:total});
        const desc=button.getAttribute('aria-describedby')?.split(/\s+/).map(id=>document.getElementById(id)) ?? [];
        const visible=el=>!!el?.checkVisibility() && !!el.getClientRects().length;
        const initial=sources.open,checked=[...field('checks').querySelectorAll('input:checked')];
        const expanded=!active || initial && checked.every(visible);
        sources.open=false;
        const text=desc.map(el=>el?.textContent).join(' ');
        const always=visible(button) && desc.every(visible) && text.includes(method) && text.includes(amount);
        return {method,amount,expanded,always,count:checked.length,title:button.textContent.trim()};
      },type,active,total);
      assert.ok(state.always && state.expanded && state.count===total,JSON.stringify(state));
      const tree=await api.sendCommand('Accessibility.getFullAXTree');
      const button=tree.nodes.find(n=>!n.ignored && n.role?.value==='button' && n.name?.value?.includes(state.title));
      assert.ok(button?.description?.value?.includes(state.method) && button.description.value.includes(state.amount),
        'the accessibility description must retain the method and count when collapsed');
    }
    async function scope(expected){
      const detail=await a(expected=>{
        const event=wave.events.filter(row=>row.status==='validated').at(-1);
        const row=JSON.parse(sessionStorage.getItem(TASystemMessages.key)).find(r=>r.taskId===event.id);
        const text=TAUI.t('image.promptScope',expected);
        TASystemMessagePanel.open(row.id);
        const box=document.querySelector('[data-message-card][data-expanded=true]');
        const shown=box.querySelector('[data-message-text="发送范围"]').textContent;
        let copied='';
        const saved=TAUI.copyText;
        try{TAUI.copyText=value=>{copied=value;};box.querySelector('[data-copy-message]').click();}
        finally{TAUI.copyText=saved;document.querySelector('[data-messages-close]').click();}
        return {title:row.title,label:event.label,scope:event.scope,stored:row.scope,shown,copied,text};
      },expected);
      assert.equal(detail.label,'提炼绘图提示词');assert.equal(detail.title,detail.label);
      for(const value of [detail.scope,detail.stored,detail.shown])assert.equal(value,detail.text);
      assert.ok(detail.copied.includes(detail.text));assert.doesNotMatch(detail.copied,/连接测试|CHECKED|EXCLUDED|VOID-|credential-qa/);
    }
    await a(()=>wave.open());
    await notice('is',false,3);
    await act('craft');assert.equal(await count(),0);
    assert.equal(await a(()=>wave.events.length),0);
    await setText('A');
    await act('craft');assert.equal(await count(),0,'enabling a model requires another click');
    await notice('is',true,3);
    await a(()=>{wave.set('key','unsaved-image-qa');wave.el('sources').open=true;});
    await act('craft');
    const first=await a(()=>wave.wire.at(-1).body);
    assert.match(first,/CHECKED/);assert.match(first,/PERSONALITY/);assert.match(first,/TAGS/);
    assert.doesNotMatch(first,/EXCLUDED|unsaved-image-qa/);
    await scope({fields:3,world:0,entries:0,references:0});
    await a(()=>{for(const el of wave.el('checks').querySelectorAll('input:checked'))el.click();});
    await notice('is',true,0);await act('craft');assert.equal(await count(),1);
    await a(()=>wave.close());
    for(const type of ['is','ix']){
      await setText('start-'+type);
      await a(t=>wave.open(t),type);
      await notice(type,true,type==='is'?3:1);
      await a(t=>{wave.el('sources',t).open=true;
        for(const el of wave.el('checks',t).querySelectorAll('input:checked'))if(el.dataset.field && el.dataset.field!=='description')el.click();
      },type);
      for(const [route,model] of [['switch-'+type,'other-writer'],['same-name-'+type,'other-writer'],['disabled-'+type,'']]){
        const before=await count();
        await b(()=>wave.hold());
        try{
          await a(t=>wave.el('craft',t).click(),type);
          await wait(()=>wave.busy()==='true','craft waiting on library');
          await setText(route,model);
        }finally{await b(()=>{wave.held=false;});}
        await idle();assert.equal(await count(),before,'no automatic request to '+route);
        assert.match(await a(t=>wave.el('status',t).textContent,type),/重新确认/);
        await notice(type,!!model,1);
        await act('craft',type);
        assert.equal(await count(),before+Number(!!model));
        if(model){
          const request=await a(()=>({pathname:wave.wire.at(-1).pathname,body:wave.wire.at(-1).body}));
          assert.equal(request.pathname,'/'+route+'/v1/chat/completions');
          assert.match(request.body,/CHECKED/);assert.doesNotMatch(request.body,/PERSONALITY|TAGS|EXCLUDED/);
          await scope({fields:1,world:0,entries:0,references:0});
        }
      }
      await a(()=>wave.close());
    }
    await a(async()=>{
      const json={characters:[{appearance:'amber eyes',access_token:'VOID-ACCESS',authorization:'VOID-AUTH',api_key:'VOID-KEY',
        private_key:'-----BEGIN PRIVATE KEY-----\nVOID-PRIVATE\n-----END PRIVATE KEY-----',clientSecret:[{name:'VOID-SECRET'}],
        outfit:'gold coat'}]};
      const doc=TAWritingReferences.parse('appearance.json',new TextEncoder().encode(JSON.stringify(json)),'auto',true);
      const refs=[{...doc,id:0,edition:'ref-a'}, {...TAWritingReferences.fromText('Not selected','EXCLUDED notes'),id:'unused',edition:'ref-b'}];
      await TAUI.commitLibrary(TAStore.verify({...TAUI.state.lib,writingReferences:refs}));
      await wave.open();
      for(const el of wave.el('checks').querySelectorAll('input:checked'))el.click();
      document.querySelector('[data-writing="0"]').click();
    });
    await notice('is',false,1);
    await act('craft');
    const local=await a(()=>wave.el('prompt').value);
    assert.match(local,/amber eyes/);assert.match(local,/gold coat/);assert.doesNotMatch(local,/VOID-|EXCLUDED|PRIVATE KEY/);
    await act('generate');
    const surfaces=await a(async()=>[wave.wire.at(-1).body,JSON.stringify(await TAImageGallery.list()),await wave.raw()]);
    for(const value of surfaces){assert.match(value,/amber eyes/);assert.doesNotMatch(value,/VOID-|EXCLUDED|PRIVATE KEY/);}
    await setText('notes');
    await act('craft');await act('craft');
    const notes=await a(()=>wave.wire.at(-1).body);
    assert.match(notes,/gold coat/);assert.doesNotMatch(notes,/VOID-|EXCLUDED|CHECKED|PRIVATE KEY/);
    await scope({fields:0,world:0,entries:0,references:1});
    const beforeSecrets=await count();
    for(const value of ['text-credential-qa','text-routing-qa','326577','image-credential-qa','temporary-route-qa']){
      await a(value=>{wave.set('customHeaders','X-Draft: temporary-route-qa');wave.set('prompt','illustration '+value);},value);
      await act('generate');
      assert.equal(await count(),beforeSecrets);
      assert.match(await a(()=>wave.el('status').textContent),/凭证/);
      assert.ok(!(await a(()=>wave.raw())).includes(value));
    }
    await a(async()=>{
      wave.close();await wave.open('world');
      for(const el of wave.el('checks').querySelectorAll('[data-entry],[data-field]'))if(!el.checked)el.click();
    });
    await act('craft');await scope({fields:0,world:1,entries:1,references:0});
    const world=await a(()=>wave.wire.at(-1).body);
    assert.match(world,/HARBOR/);assert.match(world,/HILL/);assert.doesNotMatch(world,/CHECKED|EXCLUDED/);
    await a(async()=>{wave.close();await NIJANModel.askJson('Return JSON',{prompt:'manual'});});
    assert.equal(await a(()=>wave.events.at(-1).scope),'发送范围未记录。');
    // Changing a secret and changing it back during task publication invalidates
    // the original consent even though the current endpoint and key match.
    assert.deepEqual(await a(async()=>{
      const before=wave.wire.length,expectedConnection=NIJANModel.connectionIdentity();
      let diagnostic,changed=false;
      function rotate({detail}){
        if(detail.status!=='running' || changed)return;
        changed=true;
        const {key}=NIJANModel.load();
        NIJANModel.save({key:'temporary-text-key-qa'});NIJANModel.save({key});
      }
      addEventListener('nijan-task',rotate);
      try{await NIJANModel.askJson('Return JSON',{prompt:'CHECKED'},undefined,{expectedConnection});}
      catch(error){diagnostic=error.code;}
      finally{removeEventListener('nijan-task',rotate);await NIJANModel.flushCredentials();}
      return [changed,diagnostic,wave.wire.length-before];
    }),[true,'connection-changed',0]);
    console.log('S01 S02 S04 S05 U01 · both panels, same-name endpoint changes, consent, raw drafts, copied scope and accessibility tree passed.');

    await a(async()=>{await wave.open();wave.set('prompt','woodcut');});
    const priorLock=await count();
    await b(()=>wave.hold());
    try{
      await a(()=>wave.el('generate').click());
      await wait(()=>wave.busy()==='true','waiting on transaction');
      assert.equal(await a(async()=>{
        wave.el('stop').click();
        await new Promise(resolve=>setTimeout(resolve,200));
        return wave.busy();
      }),'false','stop releases the panel while IndexedDB is still held');
      await idle();
      assert.match(await a(()=>wave.el('status').textContent),/停止/);
      assert.ok(await b(()=>wave.held));
    }finally{await b(()=>{wave.held=false;});}
    await a(()=>TALibraryDB.assertCurrent());assert.equal(await count(),priorLock);
    await b(()=>new Promise(resolve=>{
      const gate=Promise.withResolvers();wave.unlockProfile=gate.resolve;
      wave.profileLock=navigator.locks.request('nijan-image-model',()=>{resolve();return gate.promise;});
    }));
    try{
      await a(()=>wave.el('generate').click());
      await wait(async()=> (await navigator.locks.query()).pending.some(item=>item.name==='nijan-image-model'),'queued profile reader');
      await act('stop');
      assert.match(await a(()=>wave.el('status').textContent),/停止/);
      assert.ok(await a(async()=>!(await navigator.locks.query()).pending.some(item=>item.name==='nijan-image-model')));
    }finally{await b(async()=>{wave.unlockProfile();await wave.profileLock;});}
    assert.equal(await count(),priorLock);

    // Observe real storage events with an outstanding, deliberately late response.
    const start=async()=>{
      const before=await count();
      await a(()=>{
        wave.delay=Promise.withResolvers();wave.set('prompt','serial portrait');wave.set('count','3');
        wave.el('generate').click();
      });
      await wait(n=>wave.wire.length===n+1,'first frame in flight',before);
      return before;
    };
    const finish=async before=>{
      await wait(()=>wave.wire.at(-1).signal.aborted,'outstanding fetch aborted before release');
      await a(()=>{wave.delay.resolve();wave.delay=null;});
      await a(()=>new Promise(resolve=>setTimeout(resolve,50)));
      assert.equal(await count(),before+1,'no new POST after grant was withdrawn');
    };
    const issued=await start();
    await b(async()=>{await TAImageClient.remove(TAImageClient.active().id);});
    await finish(issued);await idle();
    assert.equal(await a(()=>wave.el('name').value),'');
    assert.equal(await a(async()=>(await TAImageGallery.list()).length),1,'no partial result from a revoked profile');
    await a(async()=>{wave.close();await wave.open();});
    assert.equal(await a(()=>wave.el('name').value),'');
    await a(()=>{
      wave.set('provider','gemini');wave.set('name','Art B');wave.set('baseUrl','http://127.0.0.1:49111/art-B/v1beta');
      wave.set('key','replacement-qa');wave.set('prompt','new library preview');
    });
    await act('save-profile');await act('generate');
    assert.match(await a(()=>wave.wire.at(-1).pathname),/^\/art-B\//);
    const other=await b(async()=>{await TAImageClient.refresh();return (await wave.saveImage('art-C')).id;});
    await a(async()=>{wave.close();await wave.open('ix');});
    assert.equal(await a(()=>wave.el('profile','ix').value),other);
    await b(async()=>{await wave.saveImage('art-D',TAImageClient.active().id);});
    await a(()=>{wave.el('none','ix').click();document.querySelector('[data-expression="joy"]').click();});
    const beforeChange=await count();
    await act('generate','ix');
    assert.equal(await count(),beforeChange,'a stale batch must request confirmation');
    assert.match(await a(()=>wave.el('profile','ix').selectedOptions[0].textContent),/art-D/);
    await act('generate','ix');assert.match(await a(()=>wave.wire.at(-1).pathname),/^\/art-D\//);
    await a(async()=>{wave.close();await wave.open();wave.set('name','local unsaved');wave.set('key','old-typed-token');});
    await b(async()=>{await wave.saveImage('art-E',TAImageClient.active().id);});
    await act('save-profile');
    assert.deepEqual(await a(()=>[wave.el('name').value,wave.el('key').value]),['art-E','']);
    const changed=await start();
    await b(async()=>{await wave.saveImage('art-F',TAImageClient.active().id);});
    await finish(changed);await idle();
    assert.equal(await a(()=>wave.el('name').value),'art-F');
    console.log('S03 U02 P08 · held transaction, revoked in-flight profile, reopened and refreshed editors passed.');

    // A stale pin observation can only trigger another review of the same image.
    await a(async()=>{wave.close();await TAImageGallery.clear();await TAImageGallery.add({dataUrl:wave.data});await wave.open();});
    const fresh=await openWindow();
    await fresh(async()=>{const [row]=await TAImageGallery.list();await TAImageGallery.pin(row.id,true);});
    await a(()=>wave.el('remove').click());
    await wait(()=>!!wave.el('confirm'),'newly pinned draft asks again');
    assert.ok(await fresh(async()=>(await TAImageGallery.list())[0].pinned));
    await fresh(async()=>{const [row]=await TAImageGallery.list();await TAImageGallery.pin(row.id,false);});
    await a(()=>wave.el('confirm').click());await idle();
    assert.equal(await fresh(async()=>(await TAImageGallery.list()).length),1,'the changed prompt cannot delete an unpinned draft');
    await fresh(async()=>{const [row]=await TAImageGallery.list();await TAImageGallery.pin(row.id,true);});
    await a(()=>wave.el('remove').click());await wait(()=>!!wave.el('confirm'),'second pin rechecked');
    await a(()=>wave.el('confirm').click());await idle();
    assert.equal(await fresh(async()=>(await TAImageGallery.list()).length),0);

    // Keep both dialogs open while another window replaces the library.
    await a(async()=>{wave.close();await wave.open('ix');wave.el('config','ix').click();});
    await wait(()=>document.querySelector('dialog.image-studio:not(.expression-panel)[aria-busy=false]')!=null,'nested sheet ready');
    const erase=await start();
    await fresh(async()=>{await TAUI.commitLibrary(TAStore.emptyLibrary(),[],true);});
    await finish(erase);
    await wait(()=>!document.querySelector('dialog.image-studio[open]'),'both stale dialogs closed');
    assert.equal(await fresh(async()=>(await TAImageGallery.list()).length),0);

    const seed=run=>run(async()=>{
      const [row]=await TAImageGallery.add({dataUrl:wave.data,seed:42,params:{prompt:'new owner'}});
      await TAImageGallery.pin(row.id,true);return row.id;
    });
    const verify=async(run,id)=>assert.deepEqual(await run(async()=>(await TAImageGallery.list()).map(d=>[d.id,d.seed,d.pinned])),[[id,42,true]]);
    await seed(fresh);
    await fresh(async()=>{
      const remove=IDBObjectStore.prototype.delete;
      wave.failed=0;wave.restore=()=>{IDBObjectStore.prototype.delete=remove;};
      IDBObjectStore.prototype.delete=function(key){
        if(this.transaction.db.name==='quilvori-image-drafts' && this.name==='gallery' && key==='current' && !wave.failed++){
          throw new DOMException('Synthetic deletion failure','AbortError');
        }
        return remove.call(this,key);
      };
      await TAUI.commitLibrary(TAStore.emptyLibrary(),[],true);
    });
    await poll(()=>fresh(()=>wave.failed===1),'one failed cleanup');await fresh(()=>wave.restore());
    const next=await openWindow();
    assert.equal(await next(async()=>(await TAImageGallery.list()).length),0);
    const id=await seed(next);
    for(let i=0;i<2;i++){
      await fresh(async()=>{await TAImageStudioPanel.open({mode:'asset'});wave.close();});
      await verify(fresh,id);await verify(next,id);
    }
    await reload(windows.at(-1),next);await verify(next,id);
    await fresh(async()=>{
      const lib=structuredClone(TAUI.state.lib);
      lib.characters=[{...TACharacterEditor.create(),id:0,name:'Visible before erase'}];
      await TAUI.commitLibrary(lib);
    });
    await a(()=>new Promise(resolve=>{
      const gate=Promise.withResolvers();wave.release=gate.resolve;
      wave.lock=navigator.locks.request('quilvori-image-drafts',()=>{resolve();return gate.promise;});
    }));
    const owner=await fresh(()=>TALibraryDB.identity());
    let newId;
    try{
      await fresh(()=>{wave.commit=TAUI.commitLibrary(TAStore.emptyLibrary(),[],true).then(()=>{wave.saved=true;});});
      await poll(()=>fresh(id=>TALibraryDB.identity()!==id,owner),'new identity committed with gallery still locked');
      await new Promise(resolve=>setTimeout(resolve,900));
      assert.deepEqual(await fresh(async()=>[wave.saved,TAUI.state.save,document.getElementById('app').inert,
        TAUI.state.lib.characters.length,(await TALibraryDB.readCommittedLibrary()).library.characters.length]),[true,'saved',false,0,0]);
      const writer=await openWindow();
      newId=await seed(writer);await verify(writer,newId);
    }finally{await a(async()=>{wave.release();await wave.lock;});}
    await fresh(()=>wave.commit);await verify(fresh,newId);
    await reload(windows.at(-1),evaluate(windows.at(-1)));await verify(evaluate(windows.at(-1)),newId);
    console.log('D01 D02 D06 D07 S03 · cross-window pin race, nested replacement, failed deletion, held gallery lock and restart passed.');
  }finally{for(const win of windows)if(!win.isDestroyed())win.destroy();}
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
  assert.ok(await run(()=>!document.querySelector('[data-is=lock]').checked &&
    document.querySelector('[data-is=metrics]').textContent.includes('种子未知')),'P05 a legacy sequence hint must not lock');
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
  const refState=()=>run(()=>{
    const note=document.querySelector('[data-is=ref-note]');
    return [document.querySelector('[data-is=generate]').disabled,note.dataset.code,note.hidden,note.textContent];
  });
  const rejectedAt=calls.length;
  for(const [provider,model] of [['openai','dall-e-3'],['xai','grok-2-image'],['ark','doubao-seedream-3-0-t2i-250415']]){
    await setProvider(provider,'/openai/v1');await set('model',model);
    const state=await refState();assert.deepEqual(state.slice(0,3),[true,'unsupported-reference',false]);assert.match(state[3],/参考图/);
    await click(q('clear-references'));assert.equal((await refState())[0],false);
    await set('asset-source','0');await idle('unsupported after selecting picture');
    assert.deepEqual(await refState(),state);
    await run(()=>document.querySelector('[data-is=generate]').click());
    assert.equal(calls.length,rejectedAt);
  }
  await setProvider('comfyui','','');assert.equal((await refState())[1],'unsupported-reference');
  await setProvider('openai','/openai/v1');assert.deepEqual((await refState()).slice(0,3),[false,'',true]);
  console.log('P02 · image-first and model-first unsupported combinations disable generation with zero sends.');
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

  await show();await setProvider('sdwebui','','');
  for(const [body,httpStatus] of [[{code:401,status:'UNAUTHENTICATED'},200],[{code:403},200],[{},403]]){
    catalogReply=[{...body,message:'PRIVATE-AUTH-TEXT'},httpStatus];
    const state=await act('connect',true);
    assert.equal(state.tone,'error');assert.match(state.text,/鉴权失败/);assert.doesNotMatch(state.text,/已连接|PRIVATE-/);
  }
  catalogReply=[{unsupported:true}];assert.match((await act('connect',true)).text,/格式不符/);
  catalogReply=[[]];const emptyDirectory=await act('connect');
  assert.equal(emptyDirectory.tone,'ok');assert.match(emptyDirectory.text,/0 个模型.*0 个采样器/);
  catalogReply=null;await act('connect');
  console.log('P09 · wrapped and HTTP auth failures are redacted errors, empty and populated catalogs succeed.');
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
  const invalidAt=calls.length;
  for(const [binding,wrong,right] of [['prompt','5.inputs.width','6.inputs.text'],['seed','6.inputs.text','3.inputs.seed'],
    ['image','3.inputs.steps','8.inputs.image']]){
    await set('bind-'+binding,wrong);
    assert.equal((await refState())[1],'invalid-workflow');
    await act('save-profile',true);await act('generate',true);assert.equal(calls.length,invalidAt);
    await set('bind-'+binding,right);
  }
  assert.equal((await refState())[1],'');
  await set('prompt','Moonlit lighthouse');await set('negativePrompt','letters');await set('seed','27');
  await set('aspectRatio','16:9');await act('generate');
  assert.ok(calls.find(r=>r.path==='/upload/image')?.multipart);
  const submitted=calls.find(r=>r.path==='/prompt');
  assert.ok(submitted.noKey);
  const workflow=submitted.data.prompt;
  assert.equal(workflow[8].inputs.image,'refs/uploaded.png');
  assert.equal(workflow[6].inputs.text,'Moonlit lighthouse');
  assert.equal(workflow[7].inputs.text,'letters');assert.equal(workflow[3].inputs.seed,27);
  assert.match(await run(()=>document.querySelector('[data-is=metrics]').textContent),/请求种子 27/);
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
  // S04 S06 S09: compare the form with the headers actually seen by the server.
  await run(async()=>{
    const canvas=document.createElement('canvas');canvas.width=120;canvas.height=120;
    const ref={id:0,name:'Fixture.png',kind:'avatar',mime:'image/png',dataUrl:canvas.toDataURL()};
    await TAUI.commitLibrary({...TAUI.state.lib,assets:[ref]});
  });
  await goto('assets');await show();
  await setProvider('custom','/openai/v1');await set('model','fixture-art');
  await expand('extras');await set('customHeaders','X-Image-Route: '+routeKey);await act('save-profile');
  await set('prompt','harbor sunset');
  for(const suffix of ['/','///']){
    await expand('config');await set('baseUrl',origin+'/openai/v1'+suffix);
    assert.ok(await run(()=>['key','customHeaders'].every(k=>document.querySelector('[data-is="'+k+'"]').placeholder.includes('沿用')) &&
      !document.querySelector('[data-is=clearSecrets]').closest('label').hidden));
    await act('generate');assert.ok(calls.at(-1).auth && calls.at(-1).routed);
    await expand('config');await set('key','explicitly-supplied-qa');await act('generate');
    assert.ok(!calls.at(-1).auth && calls.at(-1).routed);
  }
  await expand('config');await click(q('clearSecrets'));await set('key','');
  let prior=calls.length;
  await act('connect',true);await act('generate',true);await act('save-profile',true);assert.equal(calls.length,prior);
  await set('key',key);await act('generate');assert.ok(calls.at(-1).auth && !calls.at(-1).routed);
  await expand('config');await act('save-profile');assert.ok(await run(()=>!TAImageClient.active().hasHeaders));
  await set('baseUrl',origin+'/openai/v1/different');
  assert.ok(await run(()=>!document.querySelector('[data-is=key]').placeholder && document.querySelector('[data-is=clearSecrets]').closest('label').hidden));
  prior=calls.length;await act('generate',true);assert.equal(calls.length,prior);

  await setProvider('comfyui','','');await set('bind-prompt','6.inputs.text');await set('bind-image','8.inputs.image');
  await act('connect');
  assert.equal(calls.at(-1).path,'/system_stats','an empty graph must still allow a connection check');
  prior=calls.length;
  await set('asset-source','0');await idle('workflow reference before rejected upload');
  for(const bad of [{auth:JSON.stringify({access_token:'VOID-nested-credential'})},{notes:textKey},{'Api-Key':'VOID-direct-credential'}]){
    const raw=JSON.stringify({...graph,9:{class_type:'Plugin',inputs:bad}});
    await run(raw=>{
      const field=document.querySelector('[data-is=workflow-file]'),dt=new DataTransfer();
      dt.items.add(new File([raw],'fixture.json',{type:'application/json'}));field.files=dt.files;
      field.dispatchEvent(new Event('change',{bubbles:true}));
    },raw);
    await idle('reject workflow on import',true);
    assert.equal(await value('workflow'),'');
    await set('workflow',raw);await act('save-profile',true);
    const result=await act('generate',true);assert.doesNotMatch(result.text,/VOID-|isolated-text-token/);
    assert.equal(calls.length,prior);await set('workflow','');
  }
  console.log('S04 S06 S09 · endpoint reuse, clearing credentials and decoded ComfyUI import/save/send checks passed.');

  // A first frame must be shown exactly once even if the next request fails or is stopped.
  await click(q('clear-references'));await setProvider('gemini','/google/v1beta');await set('prompt','harbor at dusk');
  await act('save-profile');
  const clearGallery=async()=>{await click(q('clear'));await confirm();await idle('clear wave gallery');};
  await clearGallery();
  // The service may return different seeds, or a fixed, unbound workflow may
  // send identical prompts. Verify the actual IndexedDB rows and retry controls.
  await setProvider('sdwebui','','');await set('seed','0');await set('count','2');
  sdReply={images:[art[0].toString('base64'),art[1].toString('base64')],info:JSON.stringify({all_seeds:[90210,91919]})};
  await act('generate');await click(q('close'));await closed();await show();
  const seedUI=async(index,source,seed,text)=>{
    await choose(index);
    assert.deepEqual(await run(async n=>{
      const row=(await TAImageGallery.list())[n];return [row.seedSource,row.seed ?? null];
    },index),[source,seed]);
    assert.ok(await run((n,expected)=>document.querySelector('[data-is=metrics]').textContent.includes(expected) &&
      document.querySelectorAll('[data-is=preview]')[n].getAttribute('aria-label').includes(expected),index,text));
    await click(q('zoom'));
    assert.ok(await run(expected=>document.querySelector('dialog.is-zoom').textContent.includes(expected),text));
    await click(q('back'));await click(q('reuse'));
    assert.equal(await value('seed'),String(seed ?? ''));
    assert.equal(await run(()=>document.querySelector('[data-is=lock]').checked),source==='actual');
  };
  await seedUI(0,'actual',90210,'实际种子 90210');await seedUI(1,'actual',91919,'实际种子 91919');
  await setProvider('sdwebui','','');await set('seed','0');delete sdReply.info;await act('generate');
  await seedUI(0,'requested',0,'请求种子 0');await seedUI(1,'unknown',null,'种子未知');
  sdReply=null;
  await setProvider('comfyui','','');await set('workflow',JSON.stringify(graph).replace('"seed":12','"seed":777'));
  await set('bind-prompt','6.text');await set('count','3');await set('seed','0');
  const sentAt=calls.length;await act('generate');
  assert.deepEqual(calls.slice(sentAt).filter(r=>r.path==='/prompt').map(r=>r.data.prompt[3].inputs.seed),[777,777,777]);
  await click(q('close'));await closed();await show();
  for(const index of [0,1,2])await seedUI(index,'unknown',null,'种子未知');
  await clearGallery();
  console.log('P03 P05 · mismatched workflow fields stay local, actual, requested and unknown seeds survive reopening and reuse.');

  const {indexed,redundant}=transparencyFixtures();
  const localImage=async(bytes,failed)=>{await run(data=>{
    const input=document.querySelector('[data-is=files]'),dt=new DataTransfer();
    dt.items.add(new File([Uint8Array.fromBase64(data)],'transparency.png',{type:'image/png'}));
    input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));
  },bytes.toString('base64'));await idle('PNG transparency',failed);};
  await setProvider('sdwebui','','');await set('count','1');await set('prompt','Indexed preview');
  const markerAt=calls.length;
  assert.equal(redundant.readUInt32BE(33),2160);
  assert.ok(await run(bytes=>TAPortraitImage.readable('data:image/png;base64,'+bytes),redundant.toString('base64')),
    'the ordinary decoder accepts this redundant RGBA transparency chunk');
  await localImage(redundant,true);
  assert.equal(calls.length,markerAt);assert.equal(await gallerySize(),0);
  assert.ok(await run(()=>!document.querySelector('[data-is=references] img')));
  sdReply={images:[redundant.toString('base64')]};await act('generate',true);
  assert.equal(await gallerySize(),0);assert.equal(await nodeCount(),0);
  await localImage(indexed,false);sdReply={images:[indexed.toString('base64')]};await act('generate');
  assert.equal(calls.at(-1).data.init_images[0],indexed.toString('base64'));
  assert.equal(await run(async()=>(await TAImageGallery.list())[0].dataUrl.split(',')[1]),indexed.toString('base64'));
  const resultPNG=await download(q('download'),'indexed.png');await idle('transparent download');
  assert.deepEqual(resultPNG.bytes,indexed);
  assert.deepEqual(await run(async data=>{
    const image=new Image();image.src='data:image/png;base64,'+data;await image.decode();
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);
    const pixels=ctx.getImageData(0,0,2,1).data;return [pixels[3],pixels[7]];
  },resultPNG.bytes.toString('base64')),[0,255]);
  await click(q('clear-references'));await clearGallery();sdReply=null;
  await setProvider('gemini','/google/v1beta');await set('prompt','harbor at dusk');
  console.log('S08 · forbidden RGBA tRNS rejected, palette transparency preserved in upload, gallery and downloaded PNG.');
  for(const [failure,message] of [[429,/配额/],[504,/超时/],['stop',/停止/]]){
    const before=calls.length;
    waveReply={at:before+2,failure};
    await set('count','3');await set('seed','0');await click(q('generate'));
    if(failure==='stop'){
      await poll(()=>calls.length===before+2,'second image in flight');
      await click(q('stop'));await poll(()=>waveReply.closed,'stopped desktop request released');
    }
    const result=await idle('partial generation '+failure);
    assert.equal(calls.length,before+2);
    assert.match(result.text,message);assert.match(result.text,/1\s*\/\s*3/);
    assert.equal(await nodeCount(),1);assert.equal(await gallerySize(),1);
    assert.deepEqual((await download(q('download'),'partial-'+failure+'.png')).bytes,art[2]);await idle('download paid frame');
    waveReply=null;
    if(failure===429){
      assert.equal(await value('count'),'2');
      await act('generate');assert.equal(calls.length,before+4);assert.equal(await gallerySize(),3);
      assert.deepEqual(await run(async()=>(await TAImageGallery.list()).map(row=>row.seed).sort()),[0,1,2]);
    }
    await clearGallery();
  }
  console.log('P01 · quota, timeout and user stop preserve the first decoded image, retry sends only missing frames.');

  await set('count','1');
  for(const failure of ['stop','invalid']){
    waveReply={at:calls.length+1,failure};
    await click(q('generate'));
    if(failure==='stop'){
      await poll(()=>calls.length===waveReply.at,'first image in flight');
      await click(q('stop'));await poll(()=>waveReply.closed,'cancelled initial request closed');
    }
    await idle('no session fallback for '+failure,failure==='invalid');
    assert.equal(await gallerySize(),0);assert.equal(await nodeCount(),0);
    waveReply=null;
  }
  for(const fault of ['quota','abort','read','list']){
    await run(fault=>{
      const proto=IDBObjectStore.prototype,put=proto.put,get=proto.get;
      const target=store=>store.name==='gallery' && store.transaction.db.name==='quilvori-image-drafts';
      let wrote=false;
      window.waveFaults=0;
      window.undoFault=()=>{proto.put=put;proto.get=get;};
      proto.put=function(...args){
        if(target(this)){
          wrote=true;
          if(fault==='quota'){waveFaults++;throw new DOMException('Fixture quota','QuotaExceededError');}
          if(fault==='abort'){waveFaults++;this.transaction.abort();return;}
        }
        return put.apply(this,args);
      };
      proto.get=function(...args){
        if(target(this) && (fault==='read' || fault==='list' && wrote)){
          waveFaults++;throw new DOMException('Fixture read','UnknownError');
        }
        return get.apply(this,args);
      };
    },fault);
    try{
      const result=await act('generate');
      assert.ok(await run(()=>waveFaults>0));
      assert.equal(result.tone,'warning');assert.doesNotMatch(result.text,/已生成.*草稿|已保存/);
      assert.equal(await nodeCount(),1);
      assert.ok(await run(()=>document.querySelector('[data-is=preview][aria-pressed=true]')?.hasAttribute('data-temporary') &&
        !document.querySelector('[data-is=temporary]').hidden && document.querySelector('[data-is=pin]').hidden));
      assert.deepEqual((await download(q('download'),'session-'+fault+'.png')).bytes,art[2]);
      await idle('temporary download during storage failure');
      if(fault==='read'){
        await act('remove');
        assert.equal(await nodeCount(),0);
        assert.equal(await run(()=>document.querySelector('[data-is=selection]').hidden),true);
      }
    }finally{await run(()=>undoFault());}
    assert.equal(await gallerySize(),fault==='list'?1:0);
    if(fault==='list'){
      await run(async()=>{await TAUI.commitLibrary(TAStore.emptyLibrary(),[],true);});
      await closed();await show();assert.equal(await nodeCount(),0);
    }else if(fault!=='read')await clearGallery();
  }
  await set('prompt','stored after recovery');await act('generate');assert.equal(await gallerySize(),1);
  assert.ok(await run(()=>!document.querySelector('[data-temporary]')));
  await click(q('close'));await closed();
  console.log('D05 · quota, transaction abort, unavailable reads and failed list after commit retain a downloadable session image only in the same library.');

  // D10: import an actual v2 state with the opposing snapshot one hour ahead.
  for(const target of ['character','world'])for(const stale of [false,true]){
    const kind=target==='character'?'characters':'worldBooks',field=target==='character'?'avatarAssetId':'coverAssetId';
    const previous=await run(async(kind,field,stale)=>{
      const lib=TAStore.emptyLibrary();
      lib.characters=[{...TACharacterEditor.create(),id:0,name:'Portrait'}];
      lib.worldBooks=[{id:'0',name:'Cover',entries:[]}];
      const work=lib[kind][0];
      const state={drafts:[],records:[],limits:[{kind,id:work.id,keep:1}],versions:[
        {kind,id:work.id,time:Date.now()+(stale?-1:1)*3600000,reason:'Archive',label:'Other device',value:{...work,name:'Old edition'}}]};
      const file=await TAFormats.backupBlob(TAFormats.backupOf(lib,state));
      const backup=await TABackupPreview.prepare(file,{revision:TALibraryDB.revision(),indexed:true});
      const {candidate,expectedState,token}=await backup.resolve('replace');
      await TAUI.commitLibrary(candidate,[],false,null,{transfer:TAWorkBackup.transfer({token},expectedState,'replace'),resetWorldEditors:true});
      TAUI.state.sel.character='0';TAUI.state.sel.book=0;TAUI.state.cardView='edit';
      TAUI.go(kind==='characters'?'characters':'lore');
      const canvas=document.createElement('canvas');canvas.width=256;canvas.height=384;
      canvas.getContext('2d').fillRect(0,0,256,384);
      await TAImageGallery.add({dataUrl:canvas.toDataURL()});
      return {value:TAUI.state.lib[kind][0][field] ?? null,count:(await TAHistory.list(kind,0)).length};
    },kind,field,stale);
    assert.equal(previous.count,1);
    await show();await click(q('adopt'));
    if(target==='character'){await cropReady();await click(ps('save'));}
    else await confirm();
    await closed();await waitUndo();
    const after=await run(async(kind,field,stale)=>{
      const live=TAUI.state.lib[kind][0],inventory=await TAHistory.inventory(kind,'0');
      if(stale){live.name='Later hand edit';TAUI.markDirty(kind,live.id);await TAUI.flush();}
      return [live[field],inventory.limit,inventory.rows.length,inventory.rows[0].label,TAHistory.snapshotSeq(live),inventory.rows[0].seq];
    },kind,field,stale);
    assert.notEqual(after[0],previous.value);
    assert.deepEqual(after.slice(1,4),[1,1,'']);assert.equal(after[4],after[5]);
    await run(()=>{for(const toast of document.querySelectorAll('.toast:not([data-toast-id=image-undo])'))toast.dismissToast?.(true);});
    await click(undo);
    if(stale){
      await wait(()=>[...document.querySelectorAll('.toast-message')].some(el=>el.textContent.includes('无法直接撤销')),'outdated undo refused');
      assert.deepEqual(await run((k,f)=>[TAUI.state.lib[k][0][f],TAUI.state.lib[k][0].name],kind,field),[after[0],'Later hand edit']);
    }else await wait((k,f,old)=>(TAUI.state.lib[k][0][f] ?? null)===old,'future snapshot undo '+kind,kind,field,previous.value);
  }
  console.log('D10 · imported future portrait/cover histories, exact seq receipts and guarded stale undo passed.');
  await waveWindows();
  await webVault();
  assert.deepEqual(outside,[]);assert.deepEqual(errors,[]);
  console.log('Verified redaction and downloaded backup, 6 languages × 2 widths × 2 themes, gallery isolation after erase, reload and replacement.');
  console.log('Image studio passed. Loopback calls:',calls.length,'external requests:',outside.length,'console or server errors:',errors.length);
  server.close();server.closeAllConnections();app.exit(0);
}).catch(error=>{server.close();server.closeAllConnections();console.error(error.stack || error);app.exit(1);});
