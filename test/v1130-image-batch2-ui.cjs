/* Real preload, encrypted profiles and IndexedDB, with loopback image services and a disposable ST profile. */
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const http=require('node:http');
const os=require('node:os');
const path=require('node:path');
const vm=require('node:vm');
const {once}=require('node:events');
const {zipSync}=require('fflate');
const {app,BrowserWindow,dialog,session}=require('electron');
const {poll,waitForWorkbench}=require('./desktop-readiness.cjs');

const profile=process.env.QUILVORI_TEST_PROFILE;
if(!profile || path.dirname(profile)!==os.tmpdir() || !path.basename(profile).startsWith('quilvori-ui-'))
  throw Error('Run through scripts/test-ui.mjs with an isolated profile');
const device=path.join(profile,'image-batch2');
app.setPath('userData',device);app.setPath('sessionData',device);
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
const calls=[],outside=[],errors=[],art={},key='batch2-synthetic-provider-key';
let origin='',blockOnce=true,stallAt=-1,active=0,peak=0,serviceStop;
const server=http.createServer(async(req,res)=>{
  try{
    const chunks=[];
    for await(const chunk of req)chunks.push(chunk);
    const data=JSON.parse(Buffer.concat(chunks).toString());
    const novel=req.url==='/novel/ai/generate-image';
    assert.equal(req.method,'POST');
    assert.ok(novel || /^\/gemini\/v1beta\/models\/[^/]+:generateContent$/.test(req.url),'Unexpected provider path');
    assert.ok(novel?req.headers.authorization==='Bearer '+key:req.headers['x-goog-api-key']===key);
    const params=data.parameters,parts=data.contents?.[0].parts;
    const refs=novel?params.director_reference_images:parts.filter(p=>p.inlineData).map(p=>p.inlineData.data);
    const prompt=novel?data.input:parts.at(-1).text;
    const ratio=data.generationConfig?.imageConfig.aspectRatio;
    const label=prompt.match(/\b(neutral|joy|anger|sadness|surprise|embarrassment|WiNk)\b|眨眼|取消/u)?.[0];
    const call={novel,prompt,label,ratio,seed:params?.seed,count:params?.n_samples,refs:refs?.length,
      portrait:refs?.[0]===art.neutral,closed:false};
    calls.push(call);
    peak=Math.max(peak,++active);
    res.on('close',()=>{active--;call.closed=true;});
    if(calls.length===stallAt)return; // Only an actual IPC cancellation can release this response.
    const json=(value,status=200)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(value));};
    if(serviceStop?.at===calls.length){
      if(serviceStop.status!==401)res.setHeader('Retry-After','120');
      return json({message:'DO-NOT-ECHO'},serviceStop.status);
    }
    if(novel){
      if(label==='anger' && blockOnce){
        blockOnce=false;
        return json({error:{message:'content_filter '+key}},400);
      }
      assert.ok(art[label],'Unknown sprite');
      res.writeHead(200,{'Content-Type':'application/zip'});
      res.end(zipSync({'output.png':[Buffer.from(art[label],'base64'),{level:0}]}));
    }else{
      const image=refs.length?art['chibi-'+label]:art[ratio];
      assert.ok(image,'Unexpected expression or wallpaper ratio');
      json({candidates:[{content:{parts:[{inlineData:{mimeType:'image/png',data:image}}]}}]});
    }
  }catch(error){errors.push(error.message);res.destroy();}
});
const fetchLocal=globalThis.fetch;
globalThis.fetch=(url,init)=>{
  if(!origin || new URL(url).origin!==origin){
    outside.push(new URL(url).hostname);throw Error('Non-fixture fetch');
  }
  return fetchLocal(url,init);
};
require('node:https').request=()=>{outside.push('HTTPS download');throw Error('Unexpected image download');};
app.on('browser-window-created',(_event,win)=>{
  win.hide();win.webContents.setBackgroundThrottling(false);
  if(process.platform==='win32'){win.setSkipTaskbar(true);win.setOpacity(0);win.showInactive();}
  win.webContents.on('console-message',({level,message})=>{if(level==='error')errors.push(message);});
});
app.whenReady().then(()=>session.defaultSession.webRequest.onBeforeRequest((req,done)=>{
  const network=/^(?:https?|wss?|ftp):/i.test(req.url);
  if(network)outside.push(new URL(req.url).hostname);
  done({cancel:network});
}));
require('../electron/main');

// Deterministic local artwork makes the reference, each expression and the two crops distinguishable.
function illustrations(){
  function draw(mood,small=false){
    const scene=mood.includes(':'),wide=mood==='21:9';
    const canvas=document.createElement('canvas'),c=canvas.getContext('2d');
    const w=canvas.width=scene?(wide?1344:1024):768,h=canvas.height=scene?576:small?768:1152;
    const ink='#232545',gold='#f5bf71',ivory='#fff0cf',plum='#573956',teal='#387481';
    const path=(d,color,line=0)=>{
      const p=new Path2D(d);
      if(line){c.strokeStyle=color;c.lineWidth=line;c.stroke(p);}else{c.fillStyle=color;c.fill(p);}
    };
    const dot=(x,y,r,color,ry=r)=>{
      c.beginPath();c.ellipse(x,y,r,ry,0,0,Math.PI*2);c.fillStyle=color;c.fill();
    };
    const sky=c.createLinearGradient(0,0,0,h);
    sky.addColorStop(0,scene?'#182245':'#385070');sky.addColorStop(.56,scene?'#b37693':'#e5a288');sky.addColorStop(1,'#143754');
    if(!small){
      c.fillStyle=sky;c.fillRect(0,0,w,h);
      for(let i=1;i<=170;i++)dot(i*79%w,i*i*71%h,(i%5)/2,ivory);
    }
    c.lineJoin=c.lineCap='round';
    if(scene){
      const sun=wide?1040:753;
      dot(sun,155,103,'#fde9c72e');dot(sun,155,88,ivory);
      for(let i=0;i<3;i++){
        let ridge='M0 576';
        for(let x=0;x<=w+60;x+=46)ridge+='L'+x+' '+(229+67*i+42*Math.sin(x*.017+i)+25*Math.cos(x*.04));
        path(ridge+'L'+w+' 576Z',['#7b6282','#4b4b72','#244364'][i]);
      }
      const water=c.createLinearGradient(0,357,0,h);
      water.addColorStop(0,'#6a7497');water.addColorStop(1,'#132845');c.fillStyle=water;c.fillRect(0,357,w,219);
      for(let i=0;i<115;i++)dot(sun+Math.sin(i*42)*(10+i),362+i*1.9,6+i*.4,'#fee09777',1.1);
      for(let i=0;i<75;i++)dot(i*59%w,359+i*137%209,13,'#9ce5e94d',1);
      path('M0 293L232 385L437 421L0 445Z M0 482L391 561L515 576H0Z',ink);
      c.translate(158,0);
      for(let j=0;j<3;j++){
        c.save();c.translate(0,341-j*80);c.scale(1-j*.16,1);
        path('M-80 51H80V-34H-80Z',plum);
        for(let x=-65;x<80;x+=27)path('M'+x+' 32v-49h17v49Z',gold);
        path('M-130 -53Q-61 -37 0 -109Q56 -38 130 -53L92 -21H-92Z',ink);
        path('M-129 -52Q-61 -37 0 -109Q56 -38 129 -52',gold,3);
        c.restore();
      }
      path('M0 22V92',ink,4);dot(0,54,7,gold);
      c.translate(w-158,0);
      path('M0 0V576H-282L-74 470L-38 260L-94 164L-236 100L-109 131L-31 180L-75 16Z',ink);
      for(let i=0;i<92;i++)dot(-i*89%255,i*59%103,8+i%19,i%3?'#302e53':'#984d69');
      for(const [x,y] of [[-179,218],[-97,270]]){
        path('M'+x+' 65V'+y,ink,3);dot(x,y,45,'#ffbb6a33');dot(x,y,24,'#f58263',34);
        dot(x,y,15,gold,31);dot(x,y-33,14,ink,4);dot(x,y+33,14,ink,4);
        path('M'+x+' '+(y+35)+'v40',gold,4);
      }
    }else{
      c.translate(384,small?296:378);c.scale(small?1.12:1,small?1.12:1);
      if(!small){dot(0,0,325,ivory);dot(0,0,312,'#ddb38c');}
      path('M-258 451Q-213 322 -236 75Q-281 -239 -6 -241Q280 -232 233 112Q214 341 284 451Z',ink);
      path('M-287 786L-264 419Q-234 295 -78 245V137H78V245Q242 292 266 419L287 786Z','#eeae97');
      path('M-380 811L-286 403Q-259 287 -107 228L0 326L107 228Q259 287 286 403L380 811Z',teal);
      path('M-128 239L-89 208L0 303L89 208L128 239L-53 524L-90 496L-25 352Z',ivory);
      path('M-105 225L-18 340M105 225L-63 508M-214 385L-148 774M190 380L140 772',gold,9);
      path('M-169 466L91 256L179 360L-139 578Z',ink);dot(3,391,37,gold);dot(3,391,24,teal);
      if(small){c.scale(1.08,.94);c.translate(0,4);}
      dot(0,0,198,'#ffdbb7',226);
      for(const side of [-1,1]){
        c.save();c.scale(side,1);
        dot(106,96,38,mood==='embarrassment'?'#ee8182':'#ed999488',15);
        if(mood==='joy' || (mood==='眨眼' && side===1))path('M41 52Q78 9 121 50',ink,13);
        else{
          const r=small?34:mood==='surprise'?27:20;
          dot(79,47,r,ink,r*1.24);dot(79,56,r*.7,'#b67343');dot(71,37,r*.32,'white');
          path('M41 29Q77 1 126 18',ink,10);
        }
        path(mood==='anger'?'M41 10L123 -25':mood==='sadness'?'M44 -28Q72 0 118 -4':'M44 -14Q79 -31 119 -17',plum,8);
        if(mood==='sadness')dot(108,85,10,'#95e5fd',17);
        c.restore();
      }
      if(mood==='surprise')dot(0,139,19,plum,26);
      else if(mood==='joy')path('M-49 120Q0 141 49 120Q0 222 -49 120',plum);
      else path(['anger','sadness'].includes(mood)?'M-25 148Q0 123 25 148':'M-30 129Q0 155 30 129',plum,9);
      path('M-215 190Q-294 -79 -172 -187Q76 -343 213 -113Q250 38 167 194Q197 7 61 -106Q42 -43 -34 -10L-13 -84Q-78 7 -169 19Q-192 120 -157 254Z',ink);
      path('M-186 -93Q-95 -231 75 -183Q-13 -184 -68 -116L-65 -148Q-153 -114 -186 -93','#414664');
      dot(-187,-77,45,'#e48176');dot(-187,-77,23,gold);
      path('M-207 -43L-231 185M-182 -37L-191 124',gold,5);
      dot(-231,196,14,gold,24);dot(-191,131,11,ivory,18);
    }
    // Force a real size reduction on one item in both tiers and on the wide wallpaper.
    if(mood==='joy' || wide){
      const frame=c.getImageData(0,0,w,h),pixels=frame.data;
      let x=44017;
      for(let i=0;i<pixels.length;i++)if(i%4!==3){
        x=(Math.imul(x,1664525)+1013904223)>>>0;pixels[i]+=(x>>>28)-8;
      }
      c.putImageData(frame,0,0);
    }
    return canvas.toDataURL().split(',')[1];
  }
  const output={'16:9':draw('16:9'),'21:9':draw('21:9')};
  for(const mood of ['neutral','joy','anger','sadness','embarrassment','surprise','眨眼']){
    output[mood]=draw(mood);output['chibi-'+mood]=draw(mood,true);
  }
  return output;
}

const languages=['zh','en','ja','ru','ko','th'];
async function lexicon(run){
  const phrases={},templates={};
  const source=await fs.readFile(path.join(__dirname,'../src/image/phrases.js'),'utf8');
  vm.runInNewContext(source,{TAI18n:{add:(p,t)=>{Object.assign(phrases,p);Object.assign(templates,t);}}});
  const tokens=text=>(text.match(/\{\{[^{}]+\}\}|\{[A-Za-z_]\w*\}/g) || []).sort();
  for(const [name,row] of [...Object.entries(phrases),...Object.entries(templates)]){
    for(const lang of languages){
      assert.ok(row[lang]?.trim(),name+' missing '+lang);
      assert.deepEqual(tokens(row[lang]),tokens(row.zh),name+' '+lang);
    }
  }
  for(const name of ['AI 批量生成表情/贴纸','AI 生成壁纸','采纳为当前主题壁纸'])assert.ok(phrases[name],name);
  const missing=await run((p,t,langs)=>{
    const bad=[];
    for(const [key,row] of Object.entries({...p,...t}))for(const lang of langs){
      if(TAI18n.t(key,undefined,lang)!==row[lang])bad.push(key+' '+lang);
    }
    const e=TAImageExpressions;
    if(e.standard!==TAStSyncMerge.ST_DEFAULT_EXPRESSIONS || e.standard.length!==28)bad.push('ST labels');
    const catalog=TAI18n.catalog().phrases;
    for(const value of e.standard){
      const key=e.labelKey(value),row=catalog[key];
      // Some Japanese labels (困惑 and 失望) have exactly the same spelling as Chinese.
      if(!row || langs.some(lang=>{
        const expected=lang==='zh'?key:row[lang];
        return !expected?.trim() || TAI18n.t(key,undefined,lang)!==expected;
      }))bad.push(value);
    }
    return bad;
  },phrases,templates,languages);
  assert.deepEqual(missing,[]);
  console.log('Verified all',Object.keys(phrases).length,'image phrases and',Object.keys(templates).length,
    'templates in six languages, including standard labels. No missing keys or mismatched placeholders.');
}

async function exercise(){
  server.listen(0,'127.0.0.1');await once(server,'listening');
  origin='http://127.0.0.1:'+server.address().port;
  const win=BrowserWindow.getAllWindows()[0],api=win.webContents.debugger;
  const run=(fn,...args)=>win.webContents.executeJavaScript('('+fn.toString()+')(...'+JSON.stringify(args)+')',true);
  const wait=async(fn,label,...args)=>{
    try{await poll(()=>run(fn,...args),label,320);}
    catch(error){
      const info=await run(()=>[...document.querySelectorAll('[data-is=status],[data-ix=status],.toast,[role=alert]')]
        .map(el=>el.innerText).filter(Boolean).join(' / ').slice(-460));
      throw Error(error.message+' · '+info+' · '+errors.join(', '));
    }
  };
  const ix=k=>'[data-ix="'+k+'"]',is=k=>'[data-is="'+k+'"]';
  const chip=k=>'input[data-expression="'+k+'"]',item=(label,k)=>'[data-item="'+label+'"] '+ix(k);
  const panel='dialog.expression-panel[open]',review='dialog.is-review[open]';
  const opener='#sticker-host .sticker-controls [data-act="image-expressions"][aria-haspopup="dialog"]';
  const wallButton='[data-act="image-wallpaper"][aria-haspopup="dialog"]';
  const toastAction=id=>'.toast[data-toast-id="'+id+'"]:not(.toast-leaving) .toast-action';
  const undo=toastAction('image-expression-undo'),wallUndo=toastAction('image-wallpaper-undo');
  const visible=s=>wait(q=>!!document.querySelector(q)?.getClientRects().length,'visible '+s,s);
  const absent=s=>wait(q=>!document.querySelector(q),'closed '+s,s);
  const value=s=>run(q=>document.querySelector(q).value,s);
  const checked=s=>run(q=>document.querySelector(q).checked,s);
  const text=s=>run(q=>document.querySelector(q).innerText.trim(),s);
  const interact=(s,v)=>run((selector,value)=>{
    const el=document.querySelector(selector);
    if(!el)throw Error('Missing '+selector);
    for(let node=el.parentElement;node;node=node.parentElement)if(node.tagName==='DETAILS')node.open=true;
    if(el.disabled || !el.getClientRects().length || el.closest('[inert],[hidden]'))throw Error('Unavailable '+selector);
    el.focus({preventScroll:true});
    if(value===null){el.click();return;}
    el.value=value;
    if(el.value!==value)throw Error('Value rejected '+selector+' '+value);
    el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));
  },s,v);
  const click=s=>interact(s,null);
  const check=async(s,on=true)=>{if(await checked(s)!==on)await click(s);assert.equal(await checked(s),on,s);};
  const idle=()=>wait(()=>document.querySelector('dialog.image-studio[open]')?.getAttribute('aria-busy')==='false','workshop idle');
  const act=async(s)=>{await click(s);await idle();};
  const viewport=async(width,height)=>{
    await api.sendCommand('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
    await wait((w,h)=>innerWidth===w && innerHeight===h,'viewport',width,height);
  };
  const shot=async(name,selector)=>{
    const dir=process.env.QUILVORI_BATCH2_SAMPLE_DIR;
    if(!dir)return;
    await run(async s=>{
      await document.fonts.ready;
      const el=document.querySelector(s);
      if(!el?.getClientRects().length)throw Error('Missing screenshot target '+s);
      for(const image of el.querySelectorAll('img[src]')){image.loading='eager';await image.decode();}
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    },selector);
    const frame=await api.sendCommand('Page.captureScreenshot',{format:'png',fromSurface:true,captureBeyondViewport:false});
    const bytes=Buffer.from(frame.data,'base64');
    assert.ok(bytes.length>15000,'Blank screenshot '+name);
    await fs.mkdir(dir,{recursive:true});
    await fs.writeFile(path.join(dir,name+'.png'),bytes);
  };
  const layout=async(selector,context)=>{
    const issues=await run(async selector=>{
      await document.fonts.ready;
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      const box=document.querySelector(selector),issues=[];
      if(!box?.getClientRects().length)throw Error('Missing '+selector);
      const bounds=box.getBoundingClientRect();
      if(bounds.top< -1 || bounds.bottom>innerHeight+1)issues.push('dialog height');
      const nodes='header,footer,section,article,figure,figcaption,button,label,summary,details,fieldset,output,select,'+
        '.is-row,.is-grid,.is-scroll,.is-workspace,.theme-sample,.theme-sample-window,.theme-sample-msg,[data-ix]';
      for(const el of [box,...box.querySelectorAll(nodes)]){
        if(!el.clientWidth || !el.getClientRects().length)continue;
        const r=el.getBoundingClientRect(),style=getComputedStyle(el);
        const overflow=!el.matches('input,textarea,select') && el.scrollWidth>el.clientWidth+2;
        const cut=style.overflowY==='hidden' && el.scrollHeight>el.clientHeight+2;
        if(overflow || cut || r.left< -1 || r.right>innerWidth+1)
          issues.push([el.tagName,el.className,el.dataset.ix || el.dataset.is,el.clientWidth,el.scrollWidth]);
      }
      if(/\b(?:image|expressions?)\.[a-z]\w*\b|\{(?:count|label|added|skipped|replaced)\}/i.test(box.innerText))
        issues.push('unresolved translation');
      return issues;
    },selector);
    assert.deepEqual(issues,[],context+' '+JSON.stringify(issues));
  };
  const go=async route=>{
    await run(id=>{TAUI.go(id);},route);
    await wait(id=>TAUI.state.route===id && !!document.querySelector('#stage > *'),'route '+route,route);
  };
  const openPack=async()=>{
    await run(()=>{document.querySelector('#sticker-host').closest('details').open=true;});
    await click(opener);await idle();
    assert.ok(await run(s=>document.querySelector(s).contains(document.activeElement),panel));
  };
  const closePack=async()=>{await click(ix('close'));await absent(panel);};
  const choose=async labels=>{
    await click(ix('none'));
    for(const label of labels)await click(chip(label));
  };
  const status=()=>run(()=>Object.fromEntries([...document.querySelectorAll('[data-item][data-status]')]
    .map(el=>[el.dataset.item,el.dataset.status])));
  async function accessibleTiles(labels){
    const verbs=await run(()=>{
      const ids=[...document.querySelectorAll('.ix-tile .ix-title[data-no-translate]')].map(el=>el.id);
      if(!ids.every(Boolean) || new Set(ids).size!==ids.length)throw Error('Missing or duplicate expression name');
      return ['放大预览','选择采纳','重试'].map(key=>TAUI.t(key));
    });
    const {nodes}=await api.sendCommand('Accessibility.getFullAXTree');
    const named=role=>nodes.filter(n=>!n.ignored && n.role.value===role).map(n=>n.name?.value);
    assert.deepEqual(named('article').sort(),[...labels].sort());
    for(const [index,verb] of verbs.entries()){
      const names=named(index===1?'checkbox':'button');
      for(const label of labels)assert.equal(names.filter(name=>name===verb+' '+label).length,1,verb+' '+label+' '+JSON.stringify(names));
      assert.ok(!names.includes(verb),'no unqualified action '+verb);
    }
  }
  const original=()=>run(()=>['characters','worldBooks','stickerPacks','regexScripts','assets']
    .every(kind=>TAStore.sameValue(TAUI.state.lib[kind],window.beforeBatch[kind])));
  const confirm=async()=>{
    await visible(review+' '+ix('confirm'));await click(review+' '+ix('confirm'));
  };
  const adopted=async()=>{await absent(panel);await visible(undo);};
  const revert=async(id=undo)=>{
    await click(id);
    await wait(()=>['characters','worldBooks','stickerPacks','regexScripts','assets']
      .every(k=>TAStore.sameValue(TAUI.state.lib[k],window.beforeBatch[k])),'exact adoption rollback');
  };
  await waitForWorkbench(run,'index');api.attach('1.3');
  await api.sendCommand('Emulation.setFocusEmulationEnabled',{enabled:true});
  await viewport(1440,1050);
  Object.assign(art,await run(illustrations));
  assert.ok(Buffer.from(art.joy,'base64').length>1_000_000 && Buffer.from(art['chibi-joy'],'base64').length>500_000);
  assert.ok(Buffer.from(art['21:9'],'base64').length>512_000);
  const profiles=await run(async(base,key,avatar,oldImage,oldWall)=>{
    document.querySelector('[data-boot-skip]')?.click();TAI18n.save({lang:'zh',motion:'off',bootAnimation:'off'});
    await Promise.all([TAImageClient.ready,NIJANModel.ready]);
    const noRef=await TAImageClient.save({name:'不支持参考图',config:{providerId:'openai',
      baseUrl:base+'/unsupported/v1',model:'dall-e-3',key}});
    const gemini=await TAImageClient.save({name:'月下湖 · Gemini',config:{providerId:'gemini',
      baseUrl:base+'/gemini/v1beta',model:'gemini-3.1-flash-image',key}});
    const novel=await TAImageClient.save({name:'灯影 · NovelAI',config:{providerId:'novelai',
      baseUrl:base+'/novel/ai/generate-image',model:'nai-diffusion-4-5-full',key}});
    const lib=TAStore.emptyLibrary(),url='data:image/png;base64,';
    lib.assets=[{id:0,name:'星遥 · 主立绘.png',kind:'avatar',mime:'image/png',dataUrl:url+avatar},
      {id:'old',name:'旧月色.png',kind:'background',mime:'image/png',dataUrl:url+oldWall}];
    lib.characters=[{...TACharacterEditor.create(),id:0,name:'星遥',description:'墨蓝长发，湖绿交领外衣，发间缀一朵山茶。',
      first_mes:'不发送开场白',embeddedBookId:'0',avatarAssetId:'0',stickerPackId:'0',
      stMetadata:{extensions:{vendor:{keep:0}}}}];
    lib.worldBooks=[{id:0,name:'月汀夜话',description:'暮色里的水乡。',stickerPackId:0,entries:[
      {...TAWorldEditor.createEntry(),id:0,comment:'镜湖',keys:['月汀'],content:'湖面如镜，远山与楼阁倒映在紫色薄暮中。'},
      {...TAWorldEditor.createEntry(),id:1,comment:'渡口',content:'不发送隐藏条目。'}]},
      {id:1,name:'旧京',entries:[{...TAWorldEditor.createEntry(),id:'0',comment:'旧城',content:'不发送旧书内容。'}]}];
    lib.writingReferences=[
      {...TAWritingReferences.fromText('星遥 · 外貌','眼睛：琥珀色。\n饰品：流苏金簪。','appearance'),id:0,edition:'r1'},
      {...TAWritingReferences.fromText('夜景 · 光影','满月与暖金色的灯笼。','style'),id:'scene',edition:'r2'}];
    lib.stickerPacks=[{id:0,name:'星遥 · 常用',mode:'sprites',vendor:{edition:9},
      stickers:[{name:'joy.png',dataUrl:url+oldImage,future:'keep'}]}];
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);
    TAUI.state.cardView='edit';TAUI.state.sel.character='0';TAUI.state.sel.book='0';TAUI.go('characters');
    window.beforeBatch=structuredClone(TAUI.state.lib);
    window.batchEvents=0;
    document.addEventListener('quilvori:stickers-changed',()=>window.batchEvents++,true);
    return {noRef:noRef.id,novel:novel.id,gemini:gemini.id,storage:TAImageClient.storage,
      ref:(await TAImageClient.reference(url+avatar)).split(',')[1]};
  },origin,key,art.neutral,art.sadness,art['16:9']);
  art.neutral=profiles.ref;
  assert.equal(profiles.storage,'desktop');
  await wait(()=>!document.querySelector('[data-boot-skip]'),'startup');
  await lexicon(run);

  // Inspect real exports, including the native character card and scoped regex payload.
  const verifyPack=async(mode,limit)=>{
    const result=await run(async()=>{
      const lib=TAUI.state.lib,card=TAStore.byId(lib.characters,'0'),book=TAStore.byId(lib.worldBooks,0);
      const pack=TAStore.byId(lib.stickerPacks,card.stickerPackId),images=pack.stickers;
      const rows=TAWorkEditorTools.inspectStickers(images);
      if(rows.some(row=>row.error))throw Error('Workshop rejected an adopted image');
      const bundle=TAStBundle.plan(lib,card,book,{name:card.name,packs:[pack.id],expressions:[],quickReplies:[],
        regexScripts:lib.regexScripts.map(s=>s.id),worldFile:true});
      const files=await TAStBundle.materialize(bundle,TACharacterEditor.makeCardPng);
      const exports=files.filter(f=>f.path.startsWith('characters/'+card.name+'/'));
      const rule=TAWorkEditorTools.stickerRule(card.name,images);
      const owned=book.entries.find(e=>TAStBundle.stickerEntries(lib,book).has(e));
      const script=lib.regexScripts.find(s=>TAStore.sameId(s.workSource?.stickerPackId,pack.id));
      const valid=images.every((image,index)=>{
        const file=TAStBundle.expressionFilename(image),label=TAStSyncMerge.expressionLabel(file);
        return rows[index].file===file && rows[index].label===label && exports.some(f=>f.path.endsWith('/'+file))
          && image.dataUrl.startsWith('data:image/png;base64,') && TAPlaytest.safeExpression(image);
      });
      const custom=TAStBundle.settingsFor(bundle,{syncExpressions:true}).expressionConfig?.customLabels || [];
      return {mode:pack.mode,names:images.map(v=>v.name),files:rows.map(r=>r.file),valid,custom,
        max:Math.max(...exports.map(f=>f.bytes.length)),count:exports.length,
        archive:TAStBundle.zip(files).size,scoped:bundle[0].scopedScripts?.length || 0,
        linked:!!owned && !!script && TAStore.sameId(owned.id,script.workSource.entryIds[0]) &&
          owned.enabled && owned.constant && rule.tags.every(tag=>owned.content.includes(tag)) &&
          rule.findRegex===script.findRegex && rule.replaceString===script.replaceString &&
          rule.placement[0]===script.placement[0] && script.markdownOnly && !script.promptOnly};
    });
    assert.equal(result.mode,mode);assert.equal(result.valid,true);assert.equal(result.count,result.names.length);
    assert.ok(result.archive>0 && result.max>0 && result.max<=limit,JSON.stringify(result));
    if(mode!=='sprites'){assert.ok(result.linked);assert.equal(result.scoped,1);}
    return result;
  };

  // Use the desktop sync preview on the actual output, with just the directory picker answered locally.
  const tavern=await fs.mkdtemp(path.join(await fs.realpath(profile),'batch2-st-'));
  const reader=path.join(tavern,'data','reader');
  await fs.mkdir(path.join(reader,'characters'),{recursive:true});
  await fs.mkdir(path.join(reader,'themes'));
  const settings=path.join(reader,'settings.json'),initialSettings='{"extension_settings":{"test_field":42}}';
  await fs.writeFile(settings,initialSettings);
  const syncPack=async(mode,names,copy=null)=>{
    const id=k=>'#st-sync [data-st-sync="'+k+'"]';
    const done=async kind=>{
      await wait(()=>document.querySelector('#st-sync')?.getAttribute('aria-busy')==='false','local ST preview');
      const [state,message]=await run(s=>{
        const el=document.querySelector(s);return [el.dataset.kind,el.textContent];
      },id('status'));
      if(kind)assert.equal(state,kind,message);else assert.notEqual(state,'error',message);
    };
    await run(copy=>{
      const bundle=document.querySelector('#st-bundle');
      for(let el=bundle;el;el=el.parentElement)if(el.tagName==='DETAILS')el.open=true;
      // A linked world book may have an older independent pack. Sync only this character's chosen pack.
      const packId=TAStore.byId(TAUI.state.lib.characters,copy?.card ?? 0).stickerPackId;
      for(const box of bundle.querySelectorAll('[data-pack]'))if(box.checked!==TAStore.sameId(box.value,packId))box.click();
    },copy);
    assert.ok((await text('#st-bundle [data-files]')).includes(mode==='chat'?'joy.png':'joy-2.png'));
    if(mode==='sprites')await check('#st-bundle [data-sync-expressions]');
    await click('#st-bundle [data-install]');await done();
    const previous=dialog.showOpenDialog;
    try{
      dialog.showOpenDialog=async()=>({canceled:false,filePaths:[tavern]});
      await click(id('browse'));await done();
    }finally{dialog.showOpenDialog=previous;}
    assert.equal(await value(id('user')),'reader');
    await click(id('apply'));await done('success');
    const dir=path.join(reader,'characters','星遥'),card=path.join(reader,'characters','星遥.png');
    assert.deepEqual((await fs.readdir(dir)).sort(),[...names].sort());
    const expected=await run(copy=>{
      const lib=TAUI.state.lib,pack=TAStore.byId(lib.stickerPacks,copy?.pack ?? lib.characters[0].stickerPackId);
      return Object.fromEntries(pack.stickers.map(row=>[TAStBundle.expressionFilename(row),row.dataUrl.split(',')[1]]));
    },copy);
    for(const name of names)assert.ok((await fs.readFile(path.join(dir,name))).equals(Buffer.from(expected[name],'base64')),name);
    const ext=JSON.parse(await fs.readFile(settings,'utf8')).extension_settings;
    assert.equal(ext.test_field,42);
    if(mode==='sprites'){
      assert.deepEqual(ext.expressions.custom,['眨眼']);
      assert.deepEqual(ext.expressionOverrides,[{name:'星遥',path:'星遥'}]);
    }else{
      require('../js/png');
      const data=TAPng.cardVariants(await fs.readFile(card)).chara.data;
      assert.ok(data.extensions.regex_scripts.some(rule=>rule.replaceString.includes('joy.png')));
      if(copy)assert.deepEqual(data.extensions.regex_scripts.map(row=>row.id),[copy.native]);
      assert.ok(data.character_book.entries.some(entry=>entry.content.includes('[表情:joy]')));
      assert.equal(ext.expressions,undefined);
    }
    await click(id('rollback'));await done('success');
    assert.equal(await fs.readFile(settings,'utf8'),initialSettings);
    await assert.rejects(fs.stat(card),{code:'ENOENT'});
    for(const name of names)await assert.rejects(fs.stat(path.join(dir,name)),{code:'ENOENT'});
    await click(id('close'));await absent('#st-sync');
    console.log('ST',mode,'desktop apply and rollback checked',names.length,'PNG files byte for byte.');
  };

  await openPack();
  assert.equal(await value(ix('profile')),profiles.novel);
  assert.equal(await value(ix('mode')),'sprites');assert.equal(await value(ix('pack-mode')),'sprites');
  assert.equal(await value(ix('destination')),'current');assert.equal(await value(ix('tier')),'standard');
  assert.equal(await value(ix('strategy')),'variant');
  assert.equal(await run(()=>document.querySelectorAll('input[data-expression]').length),28);
  await click(ix('config'));
  await wait(()=>document.querySelector('dialog.image-studio:not(.expression-panel) [data-is=config]')?.open,'shared image settings');
  await click(is('close'));await absent('dialog.image-studio:not(.expression-panel)');await idle();
  const upload=async valid=>{
    await run(valid=>{
      const transfer=new DataTransfer(),file=document.querySelector('[data-ix=files]');
      const bytes=valid?Uint8Array.fromBase64(TAUI.state.lib.assets[1].dataUrl.split(',')[1]):new Uint8Array([7,8,9]);
      transfer.items.add(new File([bytes],'外部参考.png',{type:'image/png'}));
      file.files=transfer.files;file.dispatchEvent(new Event('change',{bubbles:true}));
    },valid);
    await idle();
  };
  await interact(ix('profile'),profiles.noRef);await idle();
  assert.deepEqual(await run(()=>[document.querySelector('[data-ix=generate]').disabled,document.querySelector('[data-ix=reference]').hidden,
    document.querySelector('[data-ix=ref-note]').dataset.code]),[true,false,'unsupported-reference']);
  await interact(ix('profile'),profiles.novel);await idle();
  assert.equal(await run(()=>document.querySelector('[data-ix=ref-note]').dataset.referenceMode),'character_reference');
  await upload(false);
  assert.deepEqual(await run(()=>[document.querySelector('[data-ix=generate]').disabled,document.querySelector('[data-ix=reference]').hidden,
    document.querySelector('[data-ix=ref-note]').dataset.code]),[true,true,'bad-reference']);
  await upload(true);assert.equal(await text(ix('reference')+' figcaption[data-no-translate]'),'外部参考.png');
  await interact(ix('asset-source'),'0');await idle();
  assert.equal(await text(ix('reference')+' figcaption[data-no-translate]'),'星遥 · 主立绘.png');
  await act(ix('clear'));await act(ix('use-current'));
  assert.ok(await run(async()=>{
    const el=document.querySelector('[data-ix=reference] img');await el.decode();
    return el.naturalWidth===768 && el.src===await TAImageClient.reference(TAUI.state.lib.assets[0].dataUrl);
  }));
  for(const [group,count] of [['all',28],['extended',12],['common',6]]){
    await click(ix(group));assert.equal(await run(()=>document.querySelectorAll('input[data-expression]:checked').length),count);
  }
  for(const label of ['../bad','Joy']){
    await interact(ix('custom'),label);await click(ix('add'));
    assert.equal(Object.keys(await status()).length,6);
    assert.ok(await text(ix('status')));
  }
  await interact(ix('custom'),'眨眼');await click(ix('add'));
  await check(panel+' [data-writing="0"]');
  await act(ix('craft'));
  const base=await value(ix('prompt'));
  assert.match(base,/湖绿交领外衣/);assert.match(base,/琥珀色/);assert.doesNotMatch(base,/开场白|隐藏条目/);
  assert.equal(calls.length,0);
  await run(()=>{document.querySelector('[data-ix=body]').scrollTop=0;});
  assert.ok(await run(()=>[...document.querySelectorAll('.expression-panel [data-item]')].every(row=>
    row.querySelector('.ix-title[data-no-translate]') && row.querySelector('[data-ix=file][data-no-translate]') &&
    row.querySelector('[data-ix=tweak][data-no-translate]'))));
  await layout(panel,'sprite selection');await shot('01-expression-workshop',panel);
  await interact(item('眨眼','tweak'),'轻轻眨左眼');
  await act(ix('generate'));
  const initial=await status();
  assert.equal(calls.length,7,JSON.stringify(initial)+' '+errors);
  assert.equal(initial.anger,'failed');assert.equal(Object.values(initial).filter(v=>v==='done').length,6);
  assert.equal(await run(()=>document.querySelector('[data-item=anger]').dataset.code),'safety-blocked');
  assert.equal(calls.at(-1).label,'眨眼');assert.match(calls.at(-1).prompt,/轻轻眨左眼/);
  assert.ok(calls.every(c=>c.count===1 && c.novel && c.refs===1 && c.portrait));
  assert.ok(await original(),'Previews changed the library');
  await run(()=>{const body=document.querySelector('[data-ix=body]');body.scrollTop=body.scrollHeight;});
  await shot('02-partial-failure',panel);
  await interact(item('anger','seed'),'0');await interact(item('anger','tweak'),'眉间微蹙');
  await act(item('anger','retry'));
  assert.equal(calls.length,8);assert.equal(calls.at(-1).seed,0);assert.match(calls.at(-1).prompt,/眉间微蹙/);
  assert.ok(Object.values(await status()).every(s=>s==='done'));
  const accepted=await run(()=>document.querySelector('[data-item=anger] img').src);
  blockOnce=true;await interact(item('anger','seed'),'');await act(item('anger','retry'));
  assert.equal((await status()).anger,'failed');
  assert.ok(await run(src=>document.querySelector('[data-item=anger] img').src===src,accepted));
  assert.ok(await checked(item('anger','accept')));
  await act(item('anger','retry'));assert.equal((await status()).anger,'done');
  const commonLabels=['neutral','joy','anger','sadness','embarrassment','surprise'];
  await accessibleTiles([...commonLabels,'眨眼']);
  await click(chip('眨眼'));await accessibleTiles(commonLabels);await click(chip('眨眼'));
  console.log('U03 · Chromium AX tree has unique article, zoom, adoption and retry names for six and seven tiles.');
  await click(item('joy','zoom'));await visible(review+' img');await click(review+' '+ix('back'));await absent(review);
  await check(item('surprise','accept'),false);
  for(const [strategy,name] of [['skip','joy.png'],['replace','joy.png'],['variant','joy-2.png']]){
    await interact(ix('strategy'),strategy);
    assert.equal(await text(item('joy','file')),name);
    assert.ok(await run(s=>!!document.querySelector('[data-item=joy] [data-conflict="'+s+'"]'),strategy));
  }
  await click(ix('adopt'));await visible(review);
  assert.match(await text(review),/新增 6 .*差分 1 .*覆盖 0 .*跳过 0 /);
  await click(review+' '+ix('back'));await idle();assert.ok(await original());
  await click(ix('adopt'));await confirm();await adopted();
  const sprites=await verifyPack('sprites',1_000_000);
  assert.equal(sprites.count,7);assert.ok(sprites.files.includes('joy-2.png') && !sprites.files.includes('surprise.png'));
  assert.deepEqual(sprites.custom,['眨眼']);
  assert.ok(await run(()=>window.batchEvents>0 && TAStore.sameValue(TAUI.state.lib.stickerPacks[0].stickers[0],
    window.beforeBatch.stickerPacks[0].stickers[0]) && document.querySelector('#st-bundle [data-pack]')?.checked));
  await syncPack('sprites',sprites.files);
  await revert();
  console.log('Sprites: original portrait, 28/12/6 presets, custom label, safety block, isolated retry, verified ZIP and exact undo.',sprites.max,'bytes max.');

  // Keep the first paid result after cancellation. Replace exactly one existing file.
  await openPack();await choose(['joy','sadness','anger']);
  const start=calls.length;stallAt=start+2;
  await click(ix('generate'));await poll(()=>calls.length===stallAt,'second expression in flight');
  const held=calls.at(-1);
  await click(ix('stop'));await idle();await poll(()=>held.closed,'cancelled request closed at the server');
  assert.equal(calls.length,start+2);
  assert.deepEqual(await status(),{joy:'done',sadness:'skipped',anger:'skipped'});
  await interact(ix('strategy'),'skip');await act(ix('adopt'));assert.ok(await original());
  assert.match(await text(ix('status')),/跳过 1 /);
  await interact(ix('strategy'),'replace');await click(ix('adopt'));await visible(review);
  assert.match(await text(review),/新增 0 .*覆盖 1 /);
  await confirm();await adopted();
  const replaced=await verifyPack('sprites',1_000_000);
  assert.deepEqual(replaced.files,['joy.png']);
  assert.ok(await run(()=>TAUI.state.lib.stickerPacks[0].stickers[0].dataUrl!==window.beforeBatch.stickerPacks[0].stickers[0].dataUrl &&
    TAUI.state.lib.stickerPacks[0].stickers[0].future==='keep'));
  await revert();
  console.log('Stop aborted the in-flight response; only the completed replacement was adopted and undone.');

  // Chat stickers are one durable action even when the destination and its rules are new.
  await openPack();
  await interact(ix('profile'),profiles.gemini);await idle();
  await interact(ix('mode'),'chibi');await idle();
  assert.equal(await value(ix('pack-mode')),'chat');
  await check(ix('transparent'));await interact(ix('prompt'),'墨蓝长发，琥珀色眼睛，湖绿交领外衣。');
  await click(ix('common'));
  const chibiStart=calls.length;
  await act(ix('generate'));
  assert.equal(calls.length,chibiStart+6);
  assert.ok(calls.slice(chibiStart).every(r=>!r.novel && r.refs===1 && r.portrait && r.ratio==='1:1' &&
    /透明|transparent/i.test(r.prompt) && /Q 版|chibi/i.test(r.prompt)));
  await interact(ix('destination'),'new');await interact(ix('name'),'星遥 · 闲聊');
  await interact(ix('tier'),'compact');await interact(ix('target'),'0');await idle();await check(ix('link'));
  await layout(panel,'chibi grid');
  await shot('03-chibi-review',panel);
  await viewport(430,900);
  await run(()=>document.querySelector('[data-ix=proof]').scrollIntoView({block:'start',behavior:'instant'}));
  await layout(panel,'completed chibi review, 430px');await shot('03b-chibi-narrow',panel);
  await viewport(1440,1050);
  await run(()=>{document.querySelector('[data-ix=body]').scrollTop=0;});
  await click(ix('adopt'));await visible(review);assert.match(await text(review),/新增 6 .*覆盖 0 /);
  await shot('04-chibi-confirm',review);
  await run(()=>{
    const save=TAStore.save;
    TAStore.save=async()=>{TAStore.save=save;throw Error('Rejected fixture write');};
  });
  await confirm();await idle();
  assert.ok(await original(),'Failed commit changed a book, a script or a binding');
  assert.ok(await text(ix('status')));
  await click(ix('adopt'));await confirm();await adopted();
  const chat=await verifyPack('chat',500_000);
  assert.equal(chat.count,6);assert.deepEqual(chat.custom,[]);
  assert.ok(await run(async()=>{
    const {stickerPacks:packs,characters:[card],worldBooks:[book]}=TAUI.state.lib;
    const before=window.beforeBatch;
    return packs.length===2 && !TAStore.sameId(card.stickerPackId,0) &&
      TAStore.byId(packs,card.stickerPackId).name==='星遥 · 闲聊' && book.entries.length===3 &&
      TAStore.sameValue(before.stickerPacks[0],TAStore.byId(packs,'0')) &&
      TAStore.sameValue(before.characters[0],(await TAHistory.list('characters','0'))[0].value) &&
      TAStore.sameValue(before.worldBooks[0],(await TAHistory.list('worldBooks',0))[0].value);
  }));
  await syncPack('chat',chat.files);
  await revert();
  console.log('Chibi: transparent inline reference, compact PNGs, failed write atomicity, new pack, world rule, scoped ST regex and rollback.',chat.max,'bytes max.');

  // Ambiguous legacy ownership must keep the same choice and snapshot protections as manual linking.
  await run(async()=>{
    const lib=structuredClone(TAUI.state.lib),book=lib.worldBooks[0];
    for(const id of [0,'copied']){
      const entry={...(id===0?book.entries[0]:TAWorldEditor.createEntry()),id,comment:'旧规则 '+id,
        content:'保留作者原文 '+id,workSource:{bookId:'0',characterId:0,stickerPackId:'0'}};
      if(id===0)book.entries[0]=entry;else book.entries.push(entry);
    }
    await TAUI.commitLibrary(lib);
    window.priorBatch=window.beforeBatch;window.beforeBatch=structuredClone(lib);
    TAUI.renderStage();
  });
  await openPack();await choose(['joy','neutral']);
  await interact(ix('pack-mode'),'both');await interact(ix('target'),'0');await idle();await check(ix('link'));
  await interact(ix('strategy'),'skip');await act(ix('generate'));
  await click(ix('adopt'));await visible(review);assert.match(await text(review),/新增 1 .*覆盖 0 .*跳过 1 /);
  await confirm();await visible('[data-sticker-entry]');
  assert.equal(await value('[data-sticker-entry]'),'');
  await click(review+' '+ix('back'));await idle();assert.ok(await original());
  await click(ix('adopt'));await confirm();await visible('[data-sticker-entry]');
  await interact('[data-sticker-entry]','0');await confirm();await adopted();
  const both=await verifyPack('both',1_000_000);
  assert.deepEqual(both.files,['joy.png','neutral.png']);
  assert.ok(await run(()=>{
    const {worldBooks:[book],regexScripts:[script],stickerPacks:[pack]}=TAUI.state.lib;
    return TAStore.byId(book.entries,'copied').content==='保留作者原文 copied' &&
      TAStore.sameId(script.workSource.entryIds[0],'0') && TAStore.byId(book.entries,'0').content.includes('[表情:neutral]') &&
      TAStore.sameValue(pack.stickers[0],window.beforeBatch.stickerPacks[0].stickers[0]);
  }));
  await run(()=>{window.linkedBatch=structuredClone(TAUI.state.lib);});
  await revert();
  // Re-enter the same linked rule, including a zero script ID, and verify an in-place update.
  const linkedState=await run(async()=>{
    const edit=window.linkedBatch;
    edit.regexScripts[0].id=0;
    edit.regexScripts[0].vendor={version:7};
    await TAUI.commitLibrary(edit);TAUI.renderStage();
    window.beforeBatch=structuredClone(edit);
    return edit.regexScripts[0].replaceString;
  });
  await openPack();await choose(['surprise']);await interact(ix('pack-mode'),'both');await check(ix('link'));
  await act(ix('generate'));await click(ix('adopt'));await confirm();await adopted();
  assert.ok(await run(old=>{
    const lib=TAUI.state.lib,script=TAStore.byId(lib.regexScripts,'0'),book=TAStore.byId(lib.worldBooks,0);
    return lib.regexScripts.length===1 && script.vendor.version===7 && script.replaceString!==old &&
      script.replaceString.includes('surprise.png') && TAStore.sameId(script.workSource.entryIds[0],0) &&
      book.entries.length===3 && TAStore.byId(book.entries,'0').content.includes('[表情:surprise]');
  },linkedState));
  await verifyPack('both',1_000_000);await revert();
  await run(async()=>{
    window.beforeBatch=window.priorBatch;
    await TAUI.commitLibrary(structuredClone(window.beforeBatch));TAUI.renderStage();
  });
  await go('lore');
  // An unbound book starts with a new pack and no implied portrait.
  await run(()=>{TAUI.state.sel.book='1';TAUI.renderStage();});
  await openPack();
  assert.equal(await value(ix('destination')),'new');
  assert.ok(await run(()=>document.querySelector('[data-ix=reference]').hidden));
  await interact(ix('asset-source'),'0');await idle();await choose(['neutral']);await act(ix('generate'));
  assert.ok(calls.at(-1).portrait);
  await click(ix('adopt'));await confirm();await adopted();
  assert.ok(await run(()=>{
    const lib=TAUI.state.lib,book=TAStore.byId(lib.worldBooks,1);
    return TAStore.byId(lib.stickerPacks,book.stickerPackId)?.stickers[0].name==='neutral.png' &&
      TAStore.sameValue(TAStore.byId(lib.worldBooks,0),window.beforeBatch.worldBooks[0]);
  }));
  await revert();
  await run(()=>{TAUI.state.sel.book='0';TAUI.renderStage();});
  await openPack();await interact(ix('target'),'0');await idle();
  await choose(['neutral']);await act(ix('generate'));
  assert.ok(calls.at(-1).portrait,'Related world-book character must supply the selected portrait');
  await interact(ix('destination'),'new');await interact(ix('name'),'镜湖');
  await click(ix('adopt'));await confirm();await adopted();
  assert.ok(await run(()=>!TAStore.sameId(TAUI.state.lib.worldBooks[0].stickerPackId,0) &&
    TAStore.sameId(TAUI.state.lib.characters[0].stickerPackId,0)));
  await revert();
  console.log('Existing pack: skip, both modes, ambiguous legacy rule cancellation, explicit ID 0 selection, world-book binding and undo passed.');

  // Asset and world-book entries share the strict wallpaper conversion and reversible adoption.
  const readyStudio=async s=>{
    await click(s);await idle();
    assert.ok(await run(()=>!document.querySelector('[data-is=status][data-tone=error]')));
  };
  const gallery=async()=>{
    await act(is('generate'));
    const status=await run(()=>[document.querySelector('[data-is=status]').dataset.tone,document.querySelector('[data-is=status]').textContent]);
    assert.notEqual(status[0],'error',status[1]);await visible(is('adopt'));
  };
  const validWallpaper=async id=>run(async id=>{
    const a=TAStore.byId(TAUI.state.lib.assets,id),url=TAThemeAppearance.wallpaperUrl(a);
    if(!url || a.mime!=='image/webp' || !/\.webp$/i.test(a.name) || url!==a.dataUrl)return false;
    const raw=Uint8Array.fromBase64(url.split(',')[1]),header=TAWallpaperImport.inspect(raw);
    const img=new Image();img.src=url;await img.decode();
    return a.bytes===raw.length && raw.length<=500*1024 && header.width===a.width && header.height===a.height &&
      a.width===img.naturalWidth && a.height===img.naturalHeight && Math.max(a.width,a.height)<=1600;
  },id);
  for(const route of ['lore','assets']){
    await go(route);await readyStudio('#stage [data-act="image-studio"]');
    if(route==='lore'){
      await interact(is('prompt'),'水上的灯笼');await interact(is('aspectRatio'),'16:9');await gallery();
    }
    await interact(is('kind'),'background');await check(is('compress-wallpaper'));
    await click(is('asset'));await visible(review+' img');
    assert.ok(await run(()=>document.querySelector('.is-review img').src.startsWith('data:image/webp;base64,')));
    await click(is('confirm'));await visible(toastAction('image-undo'));
    const assetId=await run(()=>TAUI.state.lib.assets[0].id);
    assert.ok(await validWallpaper(assetId));
    assert.ok(await run(id=>{
      const select=document.createElement('select');TAThemeLibrary.backgroundOptions(select,id);
      return select.value===id && select.selectedOptions[0].hasAttribute('data-no-translate');
    },assetId));
    await revert(toastAction('image-undo'));
  }
  await run(async()=>{
    // Reuse numeric 0 in an unrelated asset class after the portrait flows.
    const lib=structuredClone(TAUI.state.lib);
    TAStore.byId(lib.assets,'0').id='portrait';
    TAStore.byId(lib.characters,0).avatarAssetId='portrait';
    TAStore.byId(lib.assets,'old').id=0;
    await TAUI.commitLibrary(lib);
    const theme=TAThemeLibrary.fromText(JSON.stringify({name:'月汀 · 灯火',
      main_text_color:'#f6eeda',user_mes_blur_tint_color:'#36505a',bot_mes_blur_tint_color:'#493454',
      chat_tint_color:'rgba(18, 23, 48, 0.56)',blur_tint_color:'rgba(20, 30, 55, 0.75)',blur_strength:2}),'moon.json');
    theme.backgroundAssetId=0;
    await TAThemeLibrary.save(theme);
    TAUI.state.sel.book='0';
  });
  await go('themes');await visible(wallButton);
  const bg='[data-workshop-background]',preview='[data-workshop-preview]';
  const name='[data-workshop-name]',ink='input[type=color][data-st-color=main_text_color]';
  const sample=is('wallpaper-preview');
  const edited='镜湖 · 星遥的夜航';
  await interact(name,edited);await interact(ink,'#ffdfac');
  const old=await run(s=>document.querySelector(s).style.backgroundImage,preview);
  assert.match(old,/data:image\/png/);assert.equal(await value(bg),'0');
  await readyStudio(wallButton);
  assert.equal(await value(is('aspectRatio')),'16:9');
  assert.equal(await value(is('world-book')),'0');
  await interact(is('world-book'),'1');await check('[data-entry="0"]');
  await interact(is('world-book'),'');
  assert.equal(await run(()=>document.querySelectorAll('[data-is=checks] [data-entry]').length),0);
  await interact(is('prompt'),'夜航 · 自由写词');await gallery();
  assert.equal(calls.at(-1).ratio,'16:9');assert.equal(calls.at(-1).refs,0);
  assert.match(calls.at(-1).prompt,/夜航 · 自由写词/);
  await interact(is('world-book'),'0');
  await check('[data-is=checks] [data-entry="0"]');await check('[data-is=checks] [data-entry="1"]',false);
  await check('[data-is=checks] [data-writing="scene"]');
  const prior=calls.length;await act(is('craft'));
  const scene=await value(is('prompt'));
  assert.match(scene,/远山与楼阁/);assert.match(scene,/暖金色的灯笼/);assert.doesNotMatch(scene,/琥珀色|隐藏条目|旧书内容/);
  assert.equal(calls.length,prior,'Local prompt assembly sent a request');
  await interact(is('aspectRatio'),'21:9');
  assert.equal(await value(is('width')),'1344');assert.equal(await value(is('height')),'576');
  await gallery();
  assert.equal(calls.at(-1).ratio,'21:9');assert.match(calls.at(-1).prompt,/镜/);
  assert.equal(calls.at(-1).refs,0);
  await run(()=>{document.querySelector('[data-is=body]').scrollTop=90;});
  await shot('05-world-scene', 'dialog.image-studio');
  const inspectSample=async()=>{
    await click(is('adopt'));await visible(sample);
    await layout(review,'theme preview');
    const info=await run((selector,preview)=>{
      const box=document.querySelector(selector),origin=document.querySelector(preview);
      const data=box.style.backgroundImage.match(/data:image\/webp;base64,[A-Za-z0-9+/=]+/)?.[0];
      const bytes=data && Uint8Array.fromBase64(data.split(',')[1]);
      return {title:box.querySelector('.theme-sample-head strong[data-no-translate]')?.textContent,
        colors:['--sample-ink','--sample-user','--sample-bot'].every(k=>!!box.style.getPropertyValue(k) &&
          box.style.getPropertyValue(k)===origin.style.getPropertyValue(k)),
        bubbles:['user','bot'].every(k=>!!box.querySelector('.theme-sample-window .theme-sample-msg.'+k)),
        size:bytes && TAWallpaperImport.inspect(bytes),bytes:bytes?.length};
    },sample,preview);
    assert.equal(info.title,edited);
    assert.ok(info.colors && info.bubbles && info.bytes>0 && info.bytes<=512000);
    assert.deepEqual(info.size,{mime:'image/webp',width:1344,height:576});
    return info.bytes;
  };
  const size=await inspectSample();
  await shot('06-wallpaper-theme-preview',review);
  await click(is('back'));await idle();assert.equal(await value(bg),'0');
  await inspectSample();await click(is('confirm'));await absent('dialog.image-studio[open]');await visible(wallUndo);
  assert.ok(await run((s,p)=>TAThemeWorkshop.unsaved() && document.querySelector(s).value!=='0' &&
    document.querySelector(p).style.backgroundImage.includes('data:image/webp') &&
    TAUI.state.lib.assets.length===2 && TAUI.state.lib.themes.find(t=>t.kind==='sillytavern').backgroundAssetId===0,bg,preview));
  assert.equal(await value(ink),'#ffdfac');assert.equal(await value(name),edited);
  await interact('[data-workshop-author]','灯下手记');
  await click(wallUndo);await wait(s=>document.querySelector(s).value==='0','old wallpaper restored',bg);
  assert.equal(await run(s=>document.querySelector(s).style.backgroundImage,preview),old);
  assert.equal(await value(ink),'#ffdfac');assert.equal(await value(name),edited);
  assert.equal(await value('[data-workshop-author]'),'灯下手记');assert.ok(await run(()=>TAThemeWorkshop.unsaved()));
  const useWide=async()=>{
    await readyStudio(wallButton);
    await run(async()=>{
      const rows=await TAImageGallery.list(),draft=rows.find(row=>row.width===1344 && row.height===576);
      document.querySelector('[data-draft-id="'+draft.id+'"]').click();
    });
    await inspectSample();await click(is('confirm'));await absent('dialog.image-studio[open]');await visible(wallUndo);
  };
  // A previous local wallpaper can itself be an unsaved, temporary asset.
  await run(()=>{
    const file=document.querySelector('[data-workshop-wallpaper]'),transfer=new DataTransfer();
    const png=Uint8Array.fromBase64(TAStore.byId(TAUI.state.lib.assets,'0').dataUrl.split(',')[1]);
    transfer.items.add(new File([png],'本机临时图.png',{type:'image/png'}));
    file.files=transfer.files;file.dispatchEvent(new Event('change',{bubbles:true}));
  });
  await wait(s=>document.querySelector(s).selectedOptions[0]?.textContent==='本机临时图.png','local draft image',bg);
  const temporary=await value(bg),tempURL=await run(s=>document.querySelector(s).style.backgroundImage,preview);
  await useWide();await click(wallUndo);
  assert.equal(await value(bg),temporary);
  assert.equal(await run(s=>document.querySelector(s).style.backgroundImage,preview),tempURL);
  assert.equal(await run(()=>TAUI.state.lib.assets.length),2);
  await useWide();await interact(bg,'0');await absent(wallUndo);
  assert.equal(await run(s=>document.querySelector(s).style.backgroundImage,preview),old);
  await useWide();
  const applied=await value(bg);assert.ok(applied && applied!=='0');
  await click('[data-workshop-apply]');
  await wait(id=>{
    const lib=TAUI.state.lib,theme=TAStore.byId(lib.themes,lib.activeThemeId);
    const url=TAThemeAppearance.wallpaperUrl(TAStore.byId(lib.assets,id));
    return !TAThemeWorkshop.unsaved() && TAStore.sameId(theme?.backgroundAssetId,id) && theme.author==='灯下手记' &&
      !!url && document.body.classList.contains('st-theme-wallpaper') && document.body.style.getPropertyValue('--st-wallpaper').includes(url);
  },'saved and active wallpaper',applied);
  await absent(wallUndo);assert.ok(await validWallpaper(applied));
  await run(s=>document.querySelector(s).scrollIntoView({block:'center',behavior:'instant'}),wallButton);
  await shot('07-applied-workshop',preview);
  await useWide();await click(wallUndo);
  assert.equal(await value(bg),applied);
  assert.equal(await run(()=>TAThemeWorkshop.unsaved()),false,'Undo in a previously saved theme restores its clean state');
  console.log('Wallpaper: world and asset undo, opt-in local craft, 16:9 and 21:9, real theme overlay, reversible draft and saved theme passed.',size,'WebP bytes.');

  // The same immutable fixtures in every layout, with no external fonts or requests.
  const appearance=(lang,scheme)=>run((lang,scheme)=>{
    TAI18n.save({lang});
    const theme=TAUI.state.lib.themes.find(v=>v.kind!=='sillytavern');
    TAUI.state.lib.activeThemeId=theme.id;
    const preset=TARoomTheme.presets.find(p=>p.id===(scheme==='light'?'ivory-frost':'starlight-amethyst'));
    theme.useRoomPalette=false;theme.vars={...theme.vars,...preset.vars};TAUI.applyTheme();TAUI.renderStage();
  },lang,scheme);
  await go('characters');
  for(const width of [430,1440]){
    await viewport(width,width===430?900:1050);
    for(const lang of languages)for(const scheme of ['dark','light']){
      const context=lang+' '+scheme+' '+width;
      await appearance(lang,scheme);await openPack();
      assert.deepEqual(await run(s=>[document.documentElement.lang.split('-')[0],document.body.dataset.pageScheme,
        document.querySelector(s).innerText.trim()===TAI18n.t('AI 批量生成表情/贴纸')],opener),[lang,scheme,true],context);
      await layout(panel,'sprites '+context);
      if(width===430 && lang==='zh' && scheme==='light'){
        await shot('08-narrow-light',panel);
        await run(()=>document.querySelector('[data-ix=matrix]').scrollIntoView({block:'start',behavior:'instant'}));
        await shot('08b-narrow-selection',panel);
      }
      await interact(ix('mode'),'chibi');await idle();
      await layout(panel,'chibi '+context);
      if(width===1440 && lang==='en' && scheme==='light')await shot('09-english-chibi',panel);
      await closePack();
    }
  }
  await go('themes');await viewport(430,900);
  for(const lang of languages){
    await appearance(lang,'light');await readyStudio(wallButton);
    const ratios=await run(()=>[TAImageProviders.ratios,[...document.querySelector('[data-is=aspectRatio]').options].map(op=>op.value)]);
    assert.deepEqual(ratios[1].filter(r=>r!=='custom').sort(),[...ratios[0]].sort());
    await layout('dialog.image-studio','wallpaper '+lang);
    await click(is('adopt'));await visible(sample);await layout(review,'theme sample '+lang);
    if(lang==='en')await shot('10-narrow-wallpaper-en',review);
    await click(is('back'));await idle();await click(is('close'));await absent('dialog.image-studio[open]');
  }
  console.log('Layout passed: 6 languages × 2 themes × 2 widths for both expression modes; 6 narrow wallpaper reviews.');

  await viewport(1440,1050);await appearance('zh','dark');await go('characters');
  await openPack();await choose(['neutral']);await act(ix('generate'));
  await click(ix('adopt'));await visible(review);
  await run(()=>{TAStore.byId(TAUI.state.lib.stickerPacks,'0').name='保留并发编辑';});
  await confirm();await idle();
  assert.ok(await run(()=>document.querySelector('[data-ix=status]').dataset.tone==='error' &&
    TAUI.state.lib.stickerPacks[0].name==='保留并发编辑' && TAUI.state.lib.stickerPacks[0].stickers.length===1));
  await closePack();await openPack();await choose(['neutral']);await act(ix('generate'));
  await click(ix('adopt'));await confirm();await adopted();
  await run(async()=>{
    const pack=TAStore.byId(TAUI.state.lib.stickerPacks,0);
    pack.name='后续修改';TAUI.markDirty('stickerPacks',pack.id);await TAUI.flush();
  });
  await click(undo);
  await wait(()=>!![...document.querySelectorAll('.toast:not(.toast-leaving)')].find(t=>/变化|无法/.test(t.innerText)),
    'undo conflict warning');
  assert.ok(await run(()=>TAUI.state.lib.stickerPacks[0].name==='后续修改' && TAUI.state.lib.stickerPacks[0].stickers.length===2));
  assert.ok(await run(key=>[JSON.stringify(TAUI.state.lib),document.body.innerText,
    localStorage.getItem('nijan-image-model'),sessionStorage.getItem(TASystemMessages.key)].every(v=>!v?.includes(key)),key));
  for(const erase of [false,true]){
    const before=await run(()=>TALibraryDB.identity());
    await openPack();await choose(['neutral','anger']);stallAt=calls.length+1;
    await click(ix('generate'));await poll(()=>calls.length===stallAt,'active request before replacement');
    const held=calls.at(-1);
    assert.ok(!held.closed);
    if(!erase){
      const rejected=await run(async()=>{
        const invalid=TAStore.emptyLibrary();invalid.characters=[{id:1},{id:1}];
        try{await TAUI.commitLibrary(invalid,[],false,null,{resetWorldEditors:true});return false;}catch{return true;}
      });
      assert.ok(rejected && !held.closed,'Rejected replacement must preserve the active request');
      await visible(panel);
    }
    await run(async erase=>{
      const next=erase?TAStore.emptyLibrary():structuredClone(window.beforeBatch);
      await TAUI.commitLibrary(next,[],erase,null,{resetWorldEditors:true});TAUI.renderStage();
    },erase);
    await absent(panel);await poll(()=>held.closed,'underlying request aborted by library change');
    assert.equal(calls.length,stallAt);assert.notEqual(await run(()=>TALibraryDB.identity()),before);
    assert.equal(await run(async()=>(await TAImageGallery.list()).length),0);
    if(!erase)assert.ok(await original());
  }
  assert.ok(await run(()=>!TAUI.state.lib.stickerPacks.length && !TAUI.state.lib.characters.length && TAImageClient.active()?.hasKey));
  // Fresh copies keep the fixture's numeric IDs and original portrait. Isolate
  // each undo scenario with a real, committed library and a separate snapshot budget.
  async function freshBatch({bound=false,future=false}={}){
    await run(async(bound,future,profile)=>{
      const lib=structuredClone(window.beforeBatch);
      lib.regexScripts=[];lib.quickReplySets=[];
      if(!bound){
        lib.stickerPacks=[];delete lib.characters[0].stickerPackId;delete lib.worldBooks[0].stickerPackId;
      }
      await TAUI.commitLibrary(lib,[],true);
      if(future){
        const state={drafts:[],records:[],limits:[{kind:'characters',id:0,keep:1}],versions:[{
          kind:'characters',id:0,value:{...lib.characters[0],name:'Future edition'},label:'Imported',reason:'Archive',time:Date.now()+3600000}]};
        const file=await TAFormats.backupBlob(TAFormats.backupOf(lib,state));
        const session=await TABackupPreview.prepare(file,{revision:TALibraryDB.revision(),indexed:true});
        const {candidate,expectedState,token}=await session.resolve('replace');
        await TAUI.commitLibrary(candidate,[],false,null,{transfer:TAWorkBackup.transfer({token},expectedState,'replace'),resetWorldEditors:true});
      }
      await TAImageClient.select(profile);
      TAUI.state.sel.character='0';TAUI.state.sel.book='0';TAUI.state.cardView='edit';TAUI.go('characters');TAUI.renderStage();
      window.waveBase=structuredClone(TAUI.state.lib);
    },bound,future,profiles.novel);
  }
  const clearToasts=()=>run(()=>{for(const el of document.querySelectorAll('.toast'))el.dismissToast?.(true);});
  async function expectBlocked(button){
    await run(()=>{for(const el of document.querySelectorAll('.toast:not([data-toast-id])'))el.dismissToast?.(true);});
    await click(button);
    await wait(()=>[...document.querySelectorAll('.toast:not(.toast-leaving) .toast-message')]
      .some(el=>el.textContent.includes('无法直接撤销')),'guarded undo warning');
  }
  async function makeBatch(labels,{link=false,replace=false}={}){
    await openPack();await choose(labels);
    if(link){
      await interact(ix('pack-mode'),'both');await interact(ix('target'),'0');await idle();await check(ix('link'));
    }
    if(replace)await interact(ix('strategy'),'replace');
    await act(ix('generate'));
    assert.deepEqual(await status(),Object.fromEntries(labels.map(label=>[label,'done'])));
    assert.ok(await run(()=>document.querySelector('dialog.expression-panel[open] [data-ix=adopt]')?.disabled===false),
      'completed batch must keep a live adoption control');
  }
  const commitBatch=async()=>{await click(ix('adopt'));await confirm();await adopted();};
  const seedGallery=()=>run(async()=>{
    const canvas=document.createElement('canvas');canvas.width=128;canvas.height=96;
    const c=canvas.getContext('2d');c.fillStyle='#417196';c.fillRect(0,0,90,90);
    await TAImageGallery.add({dataUrl:canvas.toDataURL(),seed:42});
  });

  for(const httpStatus of [401,429,503]){
    await freshBatch();await openPack();await choose(['joy','anger','sadness']);
    const before=calls.length;
    serviceStop={at:before+2,status:httpStatus};
    await act(ix('generate'));serviceStop=undefined;
    assert.equal(calls.length,before+2);
    assert.deepEqual(await status(),{joy:'done',anger:'failed',sadness:'skipped'});
    const message=await text(ix('status'));
    assert.match(message,httpStatus===401?/鉴权失败.*停止/:/限流.*停止/);assert.doesNotMatch(message,/DO-NOT-ECHO/);
    assert.ok(await checked(item('joy','accept')));
    await act(item('sadness','retry'));assert.equal(calls.length,before+3);assert.equal(calls.at(-1).label,'sadness');
    await act(item('anger','retry'));assert.equal(calls.length,before+4);
    assert.deepEqual(await status(),{joy:'done',anger:'done',sadness:'done'});
    if(httpStatus===503){
      await closePack();await run(()=>TAI18n.save({lang:'en'}));await openPack();await act(ix('generate'));
      await accessibleTiles(commonLabels);
      for(const custom of ['WiNk','取消']){
        await interact(ix('custom'),custom);await click(ix('add'));art[custom]=art['眨眼'];
      }
      await click(ix('generate'));await confirm();await idle();await accessibleTiles([...commonLabels,'WiNk','取消']);
      for(const custom of ['WiNk','取消'])assert.equal(await text('[data-item="'+custom+'"] .ix-title[data-no-translate]'),custom);
      assert.equal(await run(()=>TAUI.t('取消')),'Cancel');
    }
    await closePack();
  }
  await run(()=>TAI18n.save({lang:'zh'}));
  await freshBatch();await openPack();await choose(['joy','anger','sadness']);
  serviceStop={at:calls.length+2,status:429};await act(ix('generate'));serviceStop=undefined;
  await commitBatch();
  assert.deepEqual(await run(()=>TAUI.state.lib.stickerPacks[0].stickers.map(s=>s.name)),['joy.png']);
  console.log('P06 U03 · desktop 401/429/503 halt, paid frame adoption, individual retries and mixed-case AX labels passed.');

  await freshBatch({future:true});await seedGallery();
  await makeBatch(['joy','anger']);
  await click(ix('config'));await visible('dialog.image-studio:not(.expression-panel)[aria-busy=false]');
  assert.equal(await run(()=>document.querySelector('dialog.expression-panel').getAttribute('aria-busy')),'true',
    'keep the parent busy until the child closes and its profile refresh finishes');
  await click(is('clear'));await visible(review+' '+is('confirm'));await click(is('confirm'));
  await visible('dialog.image-studio:not(.expression-panel)[aria-busy=false]');
  await click(is('close'));await absent('dialog.image-studio:not(.expression-panel)');await idle();
  assert.deepEqual(await status(),{joy:'done',anger:'done'});
  assert.equal(await run(async()=>(await TAImageGallery.list()).length),0);
  await run(()=>{
    const save=TAStore.save;
    TAStore.save=async()=>{TAStore.save=save;throw Object.assign(Error('same library conflict'),{code:'library-changed'});};
  });
  await click(ix('adopt'));await confirm();await idle();
  assert.deepEqual(await status(),{joy:'done',anger:'done'});
  await run(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  assert.match(await text(ix('status')),/资料库已变化/);
  await commitBatch();
  assert.deepEqual(await run(async()=>{
    const inventory=await TAHistory.inventory('characters','0');
    const live=TAUI.state.lib.characters[0];
    return [TAUI.state.lib.stickerPacks[0].stickers.length,inventory.limit,inventory.rows.length,
      inventory.rows[0].reason,TAHistory.snapshotSeq(live)===inventory.rows[0].seq];
  }),[2,1,1,'采纳所选表情',true]);
  await click(undo);await wait(()=>!TAUI.state.lib.stickerPacks.length && TAStore.sameValue(TAUI.state.lib.characters,waveBase.characters),
    'exact expression undo after a gallery clear and a future import');
  await freshBatch({future:true});await makeBatch(['neutral']);await commitBatch();
  await run(async()=>{const card=TAUI.state.lib.characters[0];card.description='Later hand edit';TAUI.markDirty('characters',0);await TAUI.flush();});
  await expectBlocked(undo);
  assert.deepEqual(await run(()=>[TAUI.state.lib.characters[0].description,TAUI.state.lib.stickerPacks.length]),['Later hand edit',1]);
  console.log('D02 D10 · nested gallery clear, same-library conflict, exact future-snapshot undo and later edits passed.');

  await freshBatch({bound:true});
  await run(async()=>{
    for(const kind of ['characters','worldBooks']){
      await TAHistory.save(kind,TAUI.state.lib[kind][0],'Original manuscript');
      await TAHistory.clean(TAHistory.cleanupPlan(await TAHistory.inventory(kind,'0'),1));
    }
    const next=structuredClone(TAUI.state.lib);
    next.characters[0].description='Newer text';next.worldBooks[0].description='Updated world';
    await TAUI.commitLibrary(next);TAUI.renderStage();
  });
  async function checkManuscript(){
    const intact=await run(async()=>{
      const {library,state}=await TALibraryDB.workingState(true);
      const exported=TAFormats.readBackup(JSON.parse(await (await TAFormats.backupBlob(TAFormats.backupOf(library,state))).text()));
      const versions=exported.workState.versions;
      for(const kind of ['characters','worldBooks']){
        const [version]=await TAHistory.list(kind,'0'),live=library[kind][0];
        if(version?.label!=='Original manuscript' || !TAHistory.diff(version.value,live).length ||
          !TAStore.sameValue(version.value,waveBase[kind][0]) || (await TAHistory.inventory(kind,0)).limit!==1)return false;
      }
      return versions.length===2 && versions.every(row=>row.label==='Original manuscript');
    });
    assert.ok(intact,'a pack-only edit must not consume the character or book history budget');
  }
  for(let round=0;round<2;round++){
    await makeBatch(['joy'],{replace:true});await commitBatch();await checkManuscript();
    assert.ok(await run(()=>TAUI.state.lib.stickerPacks[0].stickers[0].dataUrl!==waveBase.stickerPacks[0].stickers[0].dataUrl));
    await click(undo);
    await wait(()=>TAStore.sameValue(TAUI.state.lib.stickerPacks,waveBase.stickerPacks),'exact replacement bytes restored');
    await checkManuscript();
  }
  await run(async()=>{
    const [row]=await TAHistory.list('characters',0);await TAHistory.restore(row,TAUI.state.lib.characters[0]);
  });
  assert.ok(await run(()=>TAUI.state.lib.characters[0].description===waveBase.characters[0].description));
  console.log('D11 · two replacement and rollback cycles retain both manual snapshots, v2 versions and restorable text.');

  for(const use of ['selected','saved','removed','none']){
    await freshBatch();await makeBatch(['neutral'],{link:true});await commitBatch();
    const entryId=await run(()=>TAUI.state.lib.worldBooks[0].entries.at(-1).id);
    if(use==='selected' || use==='removed'){
      await go('quick');await interact('[data-ref-world]','0');await interact('[data-ref-scope]','selected');
      const control='.reply-entry-choices input[value="'+entryId+'"]';
      await check(control);
      if(use==='removed')await check(control,false);
    }else if(use==='saved'){
      await run(async id=>{
        const set={id:0,name:'Reading',replies:[],workSource:{bookId:'0',entryIds:[id]}};
        await TAUI.commitLibrary({...TAUI.state.lib,quickReplySets:[set]});
      },entryId);
    }
    if(use==='selected' || use==='saved'){
      await expectBlocked(undo);
      assert.ok(await run(id=>{
        const {lib,replyReference}=TAUI.state;
        return !!TAStore.byId(lib.worldBooks[0].entries,id) && TAStore.hasReplySources(lib,replyReference) &&
          lib.regexScripts.length===1 && lib.stickerPacks.length===1;
      },entryId));
      if(use==='selected')assert.ok(await checked('.reply-entry-choices input[value="'+entryId+'"]'));
    }else{
      await click(undo);
      await wait(()=>!TAUI.state.lib.stickerPacks.length && !TAUI.state.lib.regexScripts.length &&
        TAStore.sameValue(TAUI.state.lib.worldBooks,waveBase.worldBooks),'unused rule removed');
    }
  }
  console.log('D16 · temporary and saved quick replies block undo, cleared and unused references allow it.');

  // Replace only the native file picker. The backup worker, review dialog,
  // transaction, readback and history restoration use the application code.
  async function restoreBackup(action,copy=false){
    await go('backup');
    const revision=await run(()=>{
      const original=TAUI.pickFile;
      TAUI.pickFile=async()=>{TAUI.pickFile=original;return new File([window.waveBackup],'wave.json',{type:'application/json'});};
      return TALibraryDB.revision();
    });
    await click('#load-backup');await visible('#modal-root [data-act=replace]');
    if(copy){
      const chosen=await run(()=>{
        const copied=new Set();
        for(const row of document.querySelectorAll('[data-merge-choice]')){
          const [,address]=JSON.parse(row.dataset.mergeChoice),kind=address[0];
          if(!['characters','worldBooks','stickerPacks','regexScripts'].includes(kind))continue;
          row.value='copy';if(row.value!=='copy')throw Error('Unavailable copy');
          row.dispatchEvent(new Event('change',{bubbles:true}));copied.add(kind);
        }
        return [...copied].sort();
      });
      assert.deepEqual(chosen,['characters','regexScripts','stickerPacks','worldBooks']);
    }
    await click('#modal-root [data-act='+action+']');await absent('#modal-root.show');
    if(action!=='no')await wait(seq=>TALibraryDB.revision()>seq && TAUI.state.save==='saved' &&
      !!document.querySelector('[data-restore-verification]'),'committed '+action,revision);
  }
  await freshBatch();
  await makeBatch(['joy'],{link:true});await commitBatch();
  await run(()=>{window.waveFirst=structuredClone(TAUI.state.lib);});
  await makeBatch(['anger'],{link:true});await commitBatch();
  await run(async()=>{
    const {library,state}=await TALibraryDB.workingState(true);
    window.waveBackup=await TAFormats.backupBlob(TAFormats.backupOf(library,state));
    const original=waveFirst;
    original.characters[0].name='Local Rain';original.worldBooks[0].name='Local Book';
    original.stickerPacks[0].name='Local Pack';original.regexScripts[0].scriptName='Local Display';
    await TAUI.commitLibrary(original,[],true);TAUI.renderStage();
  });
  await restoreBackup('merge',true);
  const split=await run(()=>{
    const lib=TAUI.state.lib,copy=k=>lib[k].find(row=>row.backupCopyOf!=null);
    return {card:copy('characters').id,book:copy('worldBooks').id,script:copy('regexScripts').id,
      native:copy('regexScripts').stId,pack:copy('stickerPacks').id,original:lib.regexScripts[0].stId};
  });
  assert.notEqual(split.native,split.original);
  for(const kind of ['current','regexScripts','worldBooks']){
    const checkedCopy=await run(async(kind,ids)=>{
      const pick=(key,id)=>TAStore.byId(TAUI.state.lib[key],id);
      if(kind!=='current'){
        const id=kind==='regexScripts'?ids.script:ids.book;
        const history=await TAHistory.list(kind,id);
        const row=history.find(row=>kind==='regexScripts'?row.value.replaceString.includes('joy.png'):
          row.value.entries.some(entry=>entry.workSource?.stickerPackId!=null));
        if(!row)throw Error('Missing copied version '+kind);
        await TAHistory.restore(row,pick(kind,id));
        if(!TAStore.sameValue(pick(kind,id),row.value))throw Error('Snapshot restoration drift');
      }
      const lib=TAUI.state.lib,card=pick('characters',ids.card),world=pick('worldBooks',ids.book);
      const script=pick('regexScripts',ids.script),entry=world.entries.find(row=>row.workSource?.stickerPackId!=null);
      const valid=[entry,script].every(({workSource:src})=>src.characterId===card.id && src.bookId===world.id && src.stickerPackId===ids.pack);
      const originals=['characters','worldBooks','stickerPacks','regexScripts'].every(key=>TAStore.sameValue(lib[key][0],waveFirst[key][0]));
      const plan=TAStBundle.plan(lib,card,world,{name:card.name,packs:[ids.pack],expressions:[],quickReplies:[],regexScripts:[ids.script]});
      const files=await TAStBundle.materialize(plan,TACharacterEditor.makeCardPng);
      const packet=TAStPack.parse(TAStPack.serialize({files})),bytes=TAStPack.bytes(packet.character);
      const {scope}=TAStSyncMerge.scopeStickers(bytes,packet.regexScripts,packet.expressions);
      const data=TAStPack.cardData(bytes).data;
      return {originals,valid,entry:entry.enabled && TAStore.sameId(script.workSource.entryIds[0],entry.id),
        counts:[TAStBundle.stickerEntries(lib,lib.worldBooks[0]).size,TAStBundle.stickerEntries(lib,world).size],
        scripts:scope?.scripts.map(row=>row.id),native:data.extensions.regex_scripts.map(row=>row.id),
        scoped:plan[0].scopedScripts.length,files:packet.expressions.map(row=>row.name).sort(),
        manual:scope.manual,active:data.character_book.entries.some(e=>e.enabled && e.content.includes('[表情:joy]')),
        kept:script.backupCopyOf!=null && world.backupCopyOf!=null};
    },kind,split);
    assert.deepEqual(checkedCopy,{originals:true,valid:true,entry:true,counts:[1,1],scripts:[split.native],native:[split.native],
      scoped:1,files:['anger.png','joy.png'],manual:false,active:true,kept:true},kind+' '+JSON.stringify(checkedCopy));
  }
  await run(ids=>{
    TAUI.state.cardView='edit';TAUI.state.sel.character=ids.card;TAUI.state.sel.book=ids.book;TAUI.go('characters');TAUI.renderStage();
  },split);
  await visible('#st-bundle');
  assert.deepEqual(await run(()=>[...document.querySelectorAll('#st-bundle [data-bundle-regex]:checked')].map(box=>box.value)),[split.script]);
  await syncPack('chat',['joy.png','anger.png'],split);
  console.log('D04 · actual v2 merge and restored rule and book retain independent originals, ST pack, scoped script and desktop sync.');

  // Two real rule owners share pack 0. Keep native IDs independent from
  // local zero IDs, and check the default checkboxes as well as export bytes.
  async function sharedPack({manual=false,mixed=false}={}){
    await freshBatch({bound:true});
    await run(async(manual,mixed)=>{
      let lib=structuredClone(TAUI.state.lib);
      const pack=lib.stickerPacks[0];pack.mode='both';
      const image=pack.stickers[0];
      if(mixed){
        const canvas=document.createElement('canvas');canvas.width=48;canvas.height=48;
        canvas.getContext('2d').fillRect(0,0,24,24);
        image.name='joy.webp';image.dataUrl=canvas.toDataURL('image/webp');
      }else image.label='amusement';
      lib.characters.push({...structuredClone(lib.characters[0]),id:'00',name:'Second Actor',embeddedBookId:1,stickerPackId:0});
      lib.worldBooks[1].stickerPackId='0';lib.worldBooks[1].name='Second Book';
      for(let i=0;i<2;i++)lib=await TAWorkEditorTools.linkStickers(pack,lib.characters[i],lib.worldBooks[i],{library:lib,link:true});
      lib.regexScripts[1].id=0;lib.regexScripts[1].vendor={extension:7};
      const book=lib.worldBooks[1],entry=book.entries.at(-1);
      book.entries[0].id='before';entry.id=0;lib.regexScripts[1].workSource.entryIds=['0'];
      entry.workSource.stickerPackId='0';entry.workSource.bookId='1';
      if(manual==='entry')entry.content+=' Hand-written';
      if(manual==='script')lib.regexScripts[1].findRegex='custom-expression';
      if(manual==='ambiguous')lib.regexScripts[1].workSource.entryIds=['before','0'];
      if(manual==='missing-id')delete lib.regexScripts[1].stId;
      if(manual==='disabled'){entry.enabled=false;lib.regexScripts[1].disabled=true;}
      await TAUI.commitLibrary(TAStore.verify(lib),[],true);TAUI.renderStage();
      window.sharedBefore=structuredClone(TAUI.state.lib);
    },manual,mixed);
  }
  const sharedExports=async(files,tag,ids=['0','00'])=>{
    for(const id of ids){
      const result=await run(async(id,tag)=>{
        const lib=TAUI.state.lib,card=TAStore.byId(lib.characters,id),book=TAStore.byId(lib.worldBooks,TAEntryImpact.cardBook(card));
        TAUI.state.sel.character=card.id;TAUI.state.sel.book=book.id;TAUI.go('characters');TAUI.renderStage();
        const selected=key=>[...document.querySelectorAll('#st-bundle [data-'+key+']:checked')].map(e=>e.value);
        const actions=['zip','st-pack','install'].map(key=>document.querySelector('#st-bundle [data-'+key+']')?.disabled);
        const script=lib.regexScripts.find(s=>TAStore.sameId(s.workSource?.characterId,card.id));
        const plan=TAStBundle.plan(lib,card,book,{name:card.name,packs:selected('pack'),expressions:selected('expression'),
          regexScripts:selected('bundle-regex'),quickReplies:[],worldFile:true});
        const assets=await TAStBundle.materialize(plan,TACharacterEditor.makeCardPng);
        const zip=TAStBundle.zip(assets),packet=TAStPack.parse(TAStPack.serialize({files:assets}));
        const bytes=TAStPack.bytes(packet.character);
        const {scope}=TAStSyncMerge.scopeStickers(bytes,packet.regexScripts,packet.expressions);
        const entry=book.entries.find(row=>TAStBundle.stickerEntries(lib,book).has(row));
        return {actions,zip:zip.size>0,files:packet.expressions.map(row=>row.name).sort(),scoped:plan[0].scopedScripts.length,
          safe:scope?.scripts.length===1 && scope.scripts[0].id===script.stId && !scope.manual,
          tag:entry.content.includes('[表情:'+tag+']')};
      },id,tag);
      assert.deepEqual(result,{actions:[false,false,false],zip:true,files:[...files].sort(),scoped:1,safe:true,tag:true},id);
    }
    await run(()=>{TAUI.state.sel.character='0';TAUI.state.sel.book=0;TAUI.renderStage();});
  };
  const sharedIntact=()=>['characters','worldBooks','regexScripts','stickerPacks'].every(key=>TAStore.sameValue(sharedBefore[key],TAUI.state.lib[key]));
  await sharedPack();
  await makeBatch(['joy'],{replace:true});
  assert.equal(await value(ix('pack-mode')),'both','retain existing shared mode without relying on an explicit link');
  await click(ix('adopt'));await visible(review+' '+ix('impact'));
  await run(()=>{TAUI.state.lib.worldBooks[1].entries.at(-1).content+=' authored during review';});
  await confirm();await idle();
  assert.ok(await run(()=>document.querySelector('[data-ix=status]').dataset.tone==='error' &&
    TAUI.state.lib.worldBooks[1].entries.at(-1).content.endsWith(' authored during review') &&
    TAStore.sameValue(TAUI.state.lib.stickerPacks,sharedBefore.stickerPacks) &&
    TAStore.sameValue(TAUI.state.lib.regexScripts,sharedBefore.regexScripts)));
  await closePack();
  await sharedPack();
  await run(async()=>{
    const lib=structuredClone(TAUI.state.lib);
    lib.characters[1].expressionAssetIds=['independent'];
    lib.assets.push({...lib.assets[0],name:'joy.png',kind:'expression',id:'independent'});
    await TAUI.commitLibrary(lib);TAUI.renderStage();window.sharedBefore=structuredClone(TAUI.state.lib);
  });
  await makeBatch(['joy'],{replace:true});await click(ix('adopt'));await visible(review+' '+ix('impact'));
  assert.match(await text(review),/导出文件冲突/);
  assert.ok(await run(()=>document.querySelector('.ix-review [data-ix=confirm]').disabled));
  await click(review+' '+ix('back'));await idle();assert.ok(await run(sharedIntact));await closePack();
  for(const mixed of [false,true]){
    await sharedPack({mixed});
    const old=mixed?'joy.webp':'amusement.png',tag=mixed?'joy':'amusement';
    await sharedExports([old],tag);
    await makeBatch(['joy'],{replace:true,link:true});
    assert.ok((await text(item('joy','previous'))).includes(old));
    await click(ix('adopt'));await visible(review+' '+ix('impact'));
    const impact=await text(review+' '+ix('impact'));
    for(const term of ['Second Actor','Second Book',old,'joy.png','自动贴纸规则'])assert.ok(impact.includes(term),term+' '+impact);
    await click(review+' '+ix('back'));await idle();assert.ok(await run(sharedIntact));
    await commitBatch();
    assert.ok(await run(()=>TAUI.state.lib.regexScripts.length===2 && TAUI.state.lib.regexScripts.every((row,i)=>
      row.id===sharedBefore.regexScripts[i].id && row.stId===sharedBefore.regexScripts[i].stId &&
      row.replaceString.includes('/joy.png') && !row.replaceString.includes('amusement')) &&
      TAStore.byId(TAUI.state.lib.regexScripts,'0').vendor.extension===7));
    await sharedExports(['joy.png'],'joy');
    await click(undo);await wait(sharedIntact,'both cards and rules restored exactly');
    await sharedExports([old],tag);
    await makeBatch(['joy'],{replace:true,link:true});
    await click(ix('adopt'));await visible(review);await click(ix('keep-variant'));await idle();
    assert.equal(await value(ix('strategy')),'variant');assert.equal(await text(item('joy','file')),'joy-2.png');
    await commitBatch();await sharedExports([old,'joy-2.png'],tag);
    await click(undo);await wait(sharedIntact,'variant undo');
  }
  for(const manual of ['entry','script','ambiguous','missing-id']){
    await sharedPack({manual});await makeBatch(['joy'],{replace:true,link:true});
    await click(ix('adopt'));await visible(review+' '+ix('impact'));
    assert.match(await text(review),/手改或无法确认归属/);
    assert.ok(await run(()=>document.querySelector('.ix-review [data-ix=confirm]').disabled));
    assert.ok(await run(sharedIntact));
    if(manual==='entry'){
      await click(ix('keep-new'));await idle();assert.equal(await value(ix('destination')),'new');
      await commitBatch();
      assert.ok(await run(()=>TAUI.state.lib.stickerPacks.length===2 &&
        TAStore.sameValue(TAUI.state.lib.stickerPacks[0],sharedBefore.stickerPacks[0]) &&
        TAStore.sameValue(TAUI.state.lib.regexScripts,sharedBefore.regexScripts) &&
        TAStore.sameValue(TAUI.state.lib.worldBooks,sharedBefore.worldBooks)));
      await sharedExports(['amusement.png'],'amusement',['00']);
      await click(undo);await wait(sharedIntact,'new pack undo');await sharedExports(['amusement.png'],'amusement');
    }else{
      await click(ix('keep-variant'));await idle();await commitBatch();
      assert.ok(await run(()=>TAStore.sameValue(TAUI.state.lib.regexScripts,sharedBefore.regexScripts) &&
        TAStore.sameValue(TAUI.state.lib.worldBooks,sharedBefore.worldBooks)));
      await click(undo);await wait(sharedIntact,'hand-edited owner undo');
    }
  }
  await sharedPack({manual:'disabled'});await makeBatch(['joy'],{replace:true,link:true});await commitBatch();
  assert.ok(await run(()=>TAUI.state.lib.worldBooks[1].entries.at(-1).enabled===false && TAUI.state.lib.regexScripts[1].disabled));
  await sharedExports(['joy.png'],'joy');
  await syncPack('chat',['joy.png']);
  console.log('D08 D09 · shared WebP and alias replacements, variants, both default ZIP/ST exports, opt-out, manual rules and undo passed.');

  for(const full of [false,true]){
    await run(async full=>{
      const {library,state}=await TALibraryDB.workingState(true);
      window.waveBackup=await TAFormats.backupBlob(TAFormats.backupOf(library,full?state:undefined));
    },full);
    await restoreBackup('replace');
    await wait(()=>document.querySelector('[data-verification-status]')?.textContent===TAUI.t('verifyRestore.match'),'clean restored sticker pack');
    await sharedExports(['joy.png'],'joy');
  }
  await run(async()=>{
    const {library,state}=await TALibraryDB.workingState(true);
    library.stickerPacks[0].stickers[0].dataUrl='data:image/png;base64,AAAA';
    window.waveBackup=await TAFormats.backupBlob(TAFormats.backupOf(library,state));
  });
  await restoreBackup('replace');
  await visible('[data-verification-list=attention]');
  await run(()=>{document.querySelector('[data-verification-list=attention]').open=true;});
  await visible('[data-verification-list=attention] li');
  assert.ok(await run(async()=>{
    const list=document.querySelector('[data-verification-list=attention]'),lib=(await TALibraryDB.readCommittedLibrary()).library;
    return list.closest('[data-no-translate]') && list.querySelectorAll('li').length===1 &&
      [lib.stickerPacks[0].name,'stickers[0]','joy.png',TAUI.t('verifyRestore.imageUnreadable')].every(term=>list.innerText.includes(term)) &&
      lib.stickerPacks[0].stickers[0].dataUrl==='data:image/png;base64,AAAA';
  }));
  console.log('D12 · real v1 and v2 restores retain healthy ST exports and identify the damaged embedded image without deleting it.');

  // A just-adopted background can be in use before the theme has ever been saved.
  const importTheme=async title=>{
    await go('themes');
    await run(title=>{
      const field=document.querySelector('[data-workshop-file]'),dt=new DataTransfer();
      dt.items.add(new File([JSON.stringify({name:title,main_text_color:'#ffffff',blur_tint_color:'#102839',blur_strength:2})],
        'draft.json',{type:'application/json'}));
      field.files=dt.files;field.dispatchEvent(new Event('change',{bubbles:true}));
    },title);
    await wait(title=>document.querySelector('[data-workshop-name]')?.value===title,'imported theme',title);
  };
  for(const use of ['unsaved','saved','switched','unused']){
    await freshBatch();
    await run(async()=>{
      const lib=structuredClone(TAUI.state.lib);lib.assets[0].id='portrait';lib.characters[0].avatarAssetId='portrait';
      lib.assets[1].id=0;await TAUI.commitLibrary(lib);
    });
    await seedGallery();await go('assets');await readyStudio('#stage [data-act=image-studio]');
    await interact(is('kind'),'background');await click(is('asset'));await visible(review);await click(is('confirm'));
    const button=toastAction('image-undo');
    await visible(button);
    const asset=await run(()=>TAUI.state.lib.assets[0].id);
    await importTheme('Theme '+use);
    if(use!=='unused'){
      await interact(bg,asset);
      assert.ok(await run(id=>TAThemeWorkshop.unsaved() && TAThemeWorkshop.referencesAsset(id) &&
        document.querySelector('[data-workshop-preview]').style.backgroundImage.includes(TAStore.byId(TAUI.state.lib.assets,id).dataUrl),asset));
      if(use==='switched'){
        await interact(bg,'0');
        assert.ok(await run(()=>TAThemeWorkshop.referencesAsset(0) && TAThemeWorkshop.referencesAsset('0')));
      }
    }
    const saveTheme=async()=>{
      await click('[data-workshop-save]');
      await wait(()=>!TAThemeWorkshop.unsaved() && TAUI.state.lib.themes.some(theme=>theme.kind==='sillytavern'),'theme saved');
    };
    if(use==='saved')await saveTheme();
    if(['unsaved','saved'].includes(use)){
      await expectBlocked(button);
      assert.equal(await value(bg),asset);
      if(use==='unsaved')await saveTheme();
      assert.ok(await run(async id=>{
        const {library}=await TALibraryDB.readCommittedLibrary();
        return library.themes.some(theme=>theme.backgroundAssetId===id) && !!TAStore.byId(library.assets,id);
      },asset));
    }else{
      await click(button);
      await wait(id=>!TAStore.byId(TAUI.state.lib.assets,id),'unreferenced asset rolled back',asset);
      if(use==='switched'){assert.equal(await value(bg),'0');await saveTheme();}
    }
  }
  console.log('D13 · saved and unsaved background use, switched wallpaper with ID 0 and unreferenced undo passed.');

  for(const [id,activate] of [[0,false],['0',true]]){
    await freshBatch();
    await run(async id=>{
      const lib=TAStore.emptyLibrary();
      const make=name=>TAThemeLibrary.fromText(JSON.stringify({name,main_text_color:'#fdfdfd',blur_tint_color:'#162735'}),'theme.json');
      const canvas=document.createElement('canvas');canvas.width=128;canvas.height=96;
      const c=canvas.getContext('2d');c.fillStyle='#417196';c.fillRect(0,0,90,90);
      const {png}=await TAPortraitImage.read(canvas.toDataURL());
      const prepared=await TAWallpaperImport.prepare(png);
      lib.assets=[{id,name:'Zero.webp',kind:'background',...prepared}];
      lib.themes=[{id:'first',...make('First')},{id,...make('Active')}];lib.activeThemeId=id;
      window.waveBackup=await TAFormats.backupBlob(TAFormats.backupOf(lib));
    },id);
    await restoreBackup('replace');await seedGallery();await go('themes');
    assert.equal(await value(name),'Active');
    await readyStudio(wallButton);await click(is('adopt'));await visible(sample);await click(is('confirm'));await visible(wallUndo);
    assert.ok(await run(()=>TAThemeWorkshop.unsaved() &&
      document.querySelector('[data-workshop-preview]').style.backgroundImage.includes(TAUI.state.lib.assets[0].dataUrl)));
    await click(activate?'[data-workshop-apply]':'[data-workshop-save]');
    await wait(()=>!TAThemeWorkshop.unsaved() && document.body.classList.contains('st-theme-wallpaper'),'deduplicated zero wallpaper applied');
    assert.equal(await value(bg),'0');
    const active=()=>run(async()=>{
      const {library}=await TALibraryDB.readCommittedLibrary(),theme=TAStore.byId(library.themes,library.activeThemeId);
      return [library.assets.length,library.themes.length,library.activeThemeId,theme.id,theme.name,theme.backgroundAssetId,
        document.body.classList.contains('st-theme-wallpaper'),
        getComputedStyle(document.body).getPropertyValue('--st-wallpaper').includes(library.assets[0].dataUrl)];
    });
    assert.deepEqual(await active(),[1,2,id,id,'Active',id,true,true]);
    await run(async()=>{
      const {library,state}=await TALibraryDB.workingState(true);
      window.waveBackup=await TAFormats.backupBlob(TAFormats.backupOf(library,state));
      await TAUI.commitLibrary(TAStore.emptyLibrary(),[],true);TAUI.applyTheme();
    });
    await restoreBackup('replace');await go('themes');
    assert.deepEqual(await active(),[1,2,id,id,'Active',id,true,true]);
    assert.equal(await value(name),'Active');assert.equal(await value(bg),'0');
  }
  console.log('D14 D15 · actual gallery adoption deduplicates zero-ID WebP and retains the second active theme through v1/v2 restore.');

  for(const operation of ['cancel','failure','merge','works','full','erase']){
    await freshBatch();
    const title='Wallpaper '+operation;
    const owner=await run(async full=>{
      const lib=TAStore.emptyLibrary();
      const state=full?{versions:[],limits:[],drafts:[],records:[]}:undefined;
      window.waveBackup=await TAFormats.backupBlob(TAFormats.backupOf(lib,state));
      return TALibraryDB.identity();
    },operation==='full');
    await seedGallery();await importTheme(title);await readyStudio(wallButton);
    await click(is('adopt'));await visible(sample);await click(is('confirm'));await visible(wallUndo);
    const previous=await run(()=>{
      window.detachedSave=document.querySelector('[data-workshop-save]');
      return document.querySelector('[data-workshop-preview]').style.backgroundImage;
    });
    assert.match(previous,/data:image\/webp/);
    if(operation==='failure'){
      assert.ok(await run(async()=>{
        const invalid=TAStore.emptyLibrary();invalid.characters=[{id:1},{id:1}];
        try{await TAUI.commitLibrary(invalid,[],false,null,{resetWorldEditors:true});return false;}catch{return true;}
      }));
    }else if(operation==='erase'){
      await go('backup');await click('#backup-clear');await click('#modal-root [data-act=yes]');
      await wait(old=>TALibraryDB.identity()!==old && TAUI.state.save==='saved','erase complete',owner);
    }else await restoreBackup(operation==='merge'?'merge':operation==='cancel'?'no':'replace');
    const retained=['cancel','failure','merge'].includes(operation);
    assert.deepEqual(await run((id,selector)=>[TALibraryDB.identity()===id,TAThemeWorkshop.unsaved(),!!document.querySelector(selector)],
      owner,wallUndo),[retained,retained,retained],operation);
    await go('themes');
    if(retained){
      assert.equal(await value(name),title);
      assert.equal(await run(s=>document.querySelector(s).style.backgroundImage,preview),previous);
    }else{
      assert.equal(await run(async()=>(await TAImageGallery.list()).length),0);
      assert.ok(await run(async(title,previous)=>{
        await detachedSave.onclick();
        const {library}=await TALibraryDB.readCommittedLibrary();
        return document.querySelector('[data-workshop-name]')?.value!==title &&
          document.querySelector('[data-workshop-preview]')?.style.backgroundImage!==previous &&
          !library.themes.some(theme=>theme.name===title) && !library.assets.some(asset=>previous.includes(asset.dataUrl));
      },title,previous),operation);
    }
  }
  await clearToasts();
  console.log('D03 · AI wallpaper survives failure, cancellation and merge, but is discarded after works-only/full restore or erase.');
  assert.equal(peak,1,'Batch requests must be serial');assert.deepEqual(outside,[]);assert.deepEqual(errors,[]);
  console.log('Stale undo refused. Library replacement and erase closed the panel and cancelled in-flight IPC; failed replacement preserved it.');
  console.log('Image batch 2 passed. Loopback calls:',calls.length,'peak concurrency:',peak,'external requests:',outside.length,
    'console or server errors:',errors.length);
}

app.whenReady().then(exercise).then(()=>finish(0),error=>{
  console.error(error.stack || error,errors);finish(1);
});
function finish(status){server.close();server.closeAllConnections();app.exit(status);}
