'use strict';
const assert=require('node:assert/strict');
const http=require('node:http');
const {once}=require('node:events');
const path=require('node:path');
const {mkdir,writeFile}=require('node:fs/promises');
const suite=require('./desktop-fixture.cjs');
const {poll}=require('./desktop-readiness.cjs');

suite('v1110-expression-pack',async({win,open,run,wait,click,input})=>{
  const blocked=[],requests=[];
  const server=http.createServer(async(req,res)=>{
    res.setHeader('Access-Control-Allow-Origin','*');
    res.setHeader('Access-Control-Allow-Headers','Content-Type,x-goog-api-key');
    res.setHeader('Access-Control-Allow-Methods','POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Private-Network','true');
    if(req.method==='OPTIONS'){res.writeHead(204);res.end();return;}
    const data=[];for await(const part of req)data.push(part);
    res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache'});res.flushHeaders();
    requests.push({body:JSON.parse(Buffer.concat(data).toString('utf8')),res});
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  win.webContents.session.webRequest.onBeforeRequest((request,done)=>{
    const forbidden=/^(https?|wss?|ftp):/i.test(request.url) && new URL(request.url).origin!==origin;
    if(forbidden)blocked.push(request.url);
    done({cancel:forbidden});
  });
  const select=(selector,value)=>run((q,v)=>{
    const el=document.querySelector(q);el.value=v;
    if(el.value!==v)throw Error('Missing option '+v+' at '+q);
    el.dispatchEvent(new Event('change',{bubbles:true}));
  },selector,value);
  const confirm='#modal-root [data-act=sticker-confirm]';
  const action=id=>'[data-playtest-action="'+id+'"]',portrait='[data-playtest-portrait]';
  const row=(i,kind)=>'[data-sticker-index="'+i+'"] [data-sticker-'+kind+']';
  const selectPack=()=>run(()=>{document.querySelector('#sticker-host').closest('details').open=true;});
  const names=()=>run(()=>TAStore.byId(TAUI.state.lib.stickerPacks,'0').stickers.map(image=>image.name));
  const ready=()=>wait(()=>TAUI.state.save==='saved' && !document.querySelector('#sticker-host[aria-busy=true]'),'saved workshop');
  const flush=()=>run(()=>TAUI.flush());
  const openPack=async page=>{
    await open(page);
    await run(page=>{
      TAUI.state.sel[page==='characters'?'character':'book']=0;
      TAUI.state.cardView='edit';TAUI.renderStage();
    },page);
    await selectPack();
  };
  const api=win.webContents.debugger;
  // A sandboxed document cannot run scripts. Inspect the live image through
  // the test debugger, including out-of-process frames, without changing the sandbox.
  async function renderedSticker(){
    let sessionId;
    const send=(method,params={})=>api.sendCommand(method,params,sessionId);
    try{
      let doc;
      await poll(async()=>{
        const {root}=await send('DOM.getDocument');
        const {nodeId}=await send('DOM.querySelector',{nodeId:root.nodeId,selector:'.playtest-message:last-child iframe'});
        if(!nodeId)return false;
        const {node}=await send('DOM.describeNode',{nodeId,depth:1,pierce:true});
        if(node.contentDocument){
          const pushed=await send('DOM.pushNodesByBackendIdsToFrontend',{backendNodeIds:[node.contentDocument.backendNodeId]});
          doc=pushed.nodeIds[0];
        }else{
          const {targetInfos}=await send('Target.getTargets');
          const target=targetInfos.find(t=>t.type==='iframe' && t.targetId===node.frameId);
          if(!target)return false;
          sessionId=(await send('Target.attachToTarget',{targetId:target.targetId,flatten:true})).sessionId;
          doc=(await send('DOM.getDocument')).root.nodeId;
        }
        return !!doc;
      },'sandboxed reply frame');
      await poll(async()=>{
        const {nodeId}=await send('DOM.querySelector',{nodeId:doc,selector:'img.quilvori-sticker'});
        if(!nodeId)return false;
        const {object}=await send('DOM.resolveNode',{nodeId});
        const {result}=await send('Runtime.callFunctionOn',{objectId:object.objectId,returnByValue:true,
          functionDeclaration:`function(){return this.complete && this.naturalWidth===240 && this.naturalHeight===180 &&
            this.alt==='细雨+伞' && this.src.startsWith('data:image/webp;base64,') &&
            this.ownerDocument.body.textContent.includes('雨声真好听。');}`});
        return result.value===true;
      },'decoded local WebP and the real reply body inside the isolated frame');
    }finally{if(sessionId)await api.sendCommand('Target.detachFromTarget',{sessionId});}
  }
  async function layout(area,width){
    if(!api.isAttached())api.attach('1.3');
    await api.sendCommand('Emulation.setDeviceMetricsOverride',{width,height:1180,deviceScaleFactor:1,mobile:false});
    await wait(width=>innerWidth===width,'viewport '+width,width);
    const selectors=area==='workshop'?['#sticker-host','.sticker-workshop','.sticker-gallery','[data-sticker-index]']:
      ['[data-playtest-panel]','.playtest-chat','.playtest-expressions','.playtest-expression-options','.playtest-history'];
    const focus=area==='workshop'?(width<500?'.sticker-gallery':'#sticker-host'):'.playtest-expressions';
    const issues=await run(async (selectors,focus)=>{
      await document.fonts.ready;
      const target=document.querySelector(focus),history=document.querySelector('.playtest-history');
      for(let i=0;i<2;i++){
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        target.scrollIntoView({block:'start',behavior:'instant'});
        if(history)history.scrollTop=history.scrollHeight;
      }
      return selectors.flatMap(q=>[...document.querySelectorAll(q)].filter(el=>
        el.clientWidth<1 || el.scrollWidth>el.clientWidth+1).map(el=>[q,el.clientWidth,el.scrollWidth]));
    },selectors,focus);
    assert.deepEqual(issues,[],area+' at '+width);
    await wait(q=>{
      const target=document.querySelector(q),before=target.getBoundingClientRect();
      target.scrollIntoView({block:'start',behavior:'instant'});
      return before.top>=0 && before.top<innerHeight*.5;
    },'visible '+focus,focus);
    if(area==='playtest')await renderedSticker();
    else await wait(()=>document.querySelector('.sticker-gallery img')?.naturalWidth>0,'decoded gallery');
    const dir=process.env.QUILVORI_EXPRESSION_SAMPLE_DIR;
    if(dir){
      await mkdir(dir,{recursive:true});
      await run(q=>new Promise(resolve=>{
        document.querySelector(q).scrollIntoView({block:'start',behavior:'instant'});
        requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)));
      }),focus);
      const shot=await win.webContents.capturePage();
      assert.ok(!shot.isEmpty());
      await writeFile(path.join(dir,area+'-'+width+'.png'),shot.toPNG());
    }
  }
  try{
    await open('characters');
    const original=await run(async()=>{
      TAI18n.save({lang:'zh'});
      const lib=TAStore.emptyLibrary();
      // Small real raster fixtures with distinct expressions and formats.
      function art(tone,mood,mime='png'){
        const canvas=document.createElement('canvas');canvas.width=240;canvas.height=180;
        const c=canvas.getContext('2d');c.fillStyle=tone;c.fillRect(0,0,240,180);
        c.translate(120,93);c.lineWidth=5;c.lineCap='round';c.strokeStyle='#533d38';
        const circle=(x,y,r,color)=>{c.fillStyle=color;c.beginPath();c.arc(x,y,r,0,2*Math.PI);c.fill();};
        c.fillStyle='#fff1cf';c.beginPath();c.moveTo(-60,-25);c.lineTo(-49,-73);c.lineTo(-11,-45);
        c.lineTo(11,-45);c.lineTo(49,-73);c.lineTo(60,-25);c.fill();
        c.beginPath();c.ellipse(0,2,66,57,0,0,Math.PI*2);c.fill();
        for(const side of [-1,1]){
          circle(39*side,12,9,'#f6b9a9');
          if(mood==='joy'){c.beginPath();c.arc(side*24,-3,8,Math.PI,Math.PI*2);c.stroke();}
          else circle(side*24,-6,mood==='surprise'?8:5,'#533d38');
        }
        if(mood==='surprise')circle(0,17,9,'#724846');
        else{c.beginPath();c.arc(0,8,11,.25,Math.PI-.25);c.stroke();}
        return canvas.toDataURL('image/'+mime);
      }
      const joy=art('#cce1db','joy'),more=art('#f7d7ba','surprise'),custom=art('#d9d6ef','calm','webp');
      lib.characters=[{...TACharacterEditor.create(),id:0,name:'浅夏 & 雨',stickerPackId:'0',expressionAssetIds:['0'],embeddedBookId:'0',
        first_mes:'你来了！今天想去哪儿？ [表情:joy]',stMetadata:{extensions:{other:{keep:true}}}}];
      lib.worldBooks=[{id:0,name:'夏日手记',stickerPackId:0,entries:[{id:0,comment:'旧条目',content:'原文',keys:['书店']}]},
        {id:7,name:'冬日手记',entries:[]}];
      lib.stickerPacks=[{id:0,name:'夏日表情',tagPrefix:'legacy',future:{version:42},stickers:[{name:'joy.png',dataUrl:joy,future:'keep'}]},
        {id:'00',name:'另一个包',stickers:[{name:'secret.png',dataUrl:more}]}];
      lib.assets=[{id:0,name:'neutral.png',kind:'expression',dataUrl:art('#f4e8c6','neutral')}];
      await TAUI.commitLibrary(TAStore.verify(lib),[],true);
      TAUI.state.sel.character=0;TAUI.state.cardView='edit';TAUI.renderStage();
      return {joy,more,custom};
    });
    await selectPack();
    assert.equal(await run(()=>document.querySelector('#pack-select').value),'0');
    assert.equal(await run(()=>document.querySelector('#pack-mode').value),'sprites');
    assert.equal(await run(()=>document.querySelector('[data-sticker-standard]').options.length),29);
    assert.ok(await run(()=>Array.from(document.querySelectorAll('[data-sticker-standard] option')).slice(1)
      .every((option,i)=>option.value===TAStSyncMerge.ST_DEFAULT_EXPRESSIONS[i] && /[\u4e00-\u9fff]/u.test(option.textContent))));
    // A later reassignment must win while the naming dialog is open. Merely
    // changing a numeric ID's representation must not cause the same conflict.
    await click('#pack-new');
    await input('[data-sticker-pack]','冲突时不应写入');
    await run(()=>{TAStore.byId(TAUI.state.lib.characters,0).stickerPackId='00';});
    await click(confirm);await ready();
    assert.deepEqual(await run(()=>[TAUI.state.lib.stickerPacks.length,TAUI.state.lib.characters[0].stickerPackId]),[2,'00']);
    await run(()=>{TAStore.byId(TAUI.state.lib.characters,0).stickerPackId='0';});
    await click('#pack-new');
    await input('[data-sticker-pack]','临时表情');
    await run(()=>{TAUI.state.lib.characters=TAUI.state.lib.characters.map(card=>({...card,stickerPackId:0}));});
    await click(confirm);
    await wait(()=>document.querySelector('#pack-select')?.value.startsWith('pack_'),'new pack created with the desktop dialog');
    await select('#pack-select','0');await flush();await ready();
    await run(async({more,custom})=>{
      const transfer=new DataTransfer();
      for(const [url,name] of [[more,'wow.png'],[custom,'rain.webp']]){
        const blob=await (await fetch(url)).blob();transfer.items.add(new File([blob],name,{type:blob.type}));
      }
      const target=document.querySelector('[data-sticker-drop]');
      for(const type of ['dragover','drop'])target.dispatchEvent(new DragEvent(type,{dataTransfer:transfer,bubbles:true,cancelable:true}));
    },original);
    await wait(()=>document.querySelectorAll('[data-sticker-index]').length===3,'batch drop committed to the selected pack');
    assert.deepEqual(await names(),['joy.png','wow.png','rain.webp']);
    await input(row(0,'name'),'WOW.PNG');
    assert.equal(await run(()=>document.querySelectorAll('#sticker-host [data-invalid=true]').length),2);
    await flush();await openPack('characters');
    assert.deepEqual(await names(),['joy.png','wow.png','rain.webp'],'a collision cannot rename either image on disk');
    await input(row(1,'name'),'../wow.png');
    assert.ok(await run(q=>!document.querySelector(q).checkValidity(),row(1,'name')));
    await input(row(1,'name'),'sparkle.png');
    await select(row(1,'standard'),'surprise');
    await input(row(2,'label'),'../outside');
    assert.ok(await run(q=>!document.querySelector(q).checkValidity(),row(2,'label')));
    await input(row(2,'label'),'小雨+伞');
    assert.deepEqual(await run(()=>Array.from(document.querySelectorAll('[data-sticker-file]'),el=>el.textContent)),
      ['joy.png','surprise.png','小雨+伞.webp']);
    await select('#pack-mode','chat');
    assert.ok(await run(()=>document.querySelector('[data-sprite-settings]').hidden && !document.querySelector('[data-chat-settings]').hidden));
    await select('#pack-mode','both');await select('#pack-fallback','joy');await select('#pack-filter','false');
    await flush();await ready();
    await layout('workshop',1280);await layout('workshop',390);
    // Exercise a long caption in the actual themed editor. A global nowrap
    // rule used to clip Russian and Thai text even though the gallery fit.
    const captions=await run(async()=>{
      const original=JSON.stringify(TAUI.state.lib.stickerPacks),captions=[];
      for(const lang of ['en','ja','ru','ko','th','zh']){
        TAI18n.save({lang});TAUI.renderStage();
        const host=document.querySelector('#sticker-host');
        host.closest('details').open=true;
        await document.fonts.ready;
        await new Promise(requestAnimationFrame);
        const button=host.querySelector('#pack-generate'),label=host.querySelectorAll('[data-sticker-label]')[2];
        if(button.scrollWidth>button.clientWidth+1 || button.scrollHeight>button.clientHeight+1)
          throw Error('Truncated sticker action in '+lang);
        if(label.value!=='小雨+伞' || !label.hasAttribute('data-no-translate') || JSON.stringify(TAUI.state.lib.stickerPacks)!==original)
          throw Error('Changed authored content in '+lang);
        captions.push(button.textContent);
      }
      return captions;
    });
    assert.equal(new Set(captions).size,6);
    await api.sendCommand('Emulation.clearDeviceMetricsOverride');
    await click(row(1,'crop'));
    await wait(()=>!!document.querySelector('[data-crop=aspect]'),'crop preview');
    await select('[data-crop=aspect]','1:1');await click(confirm);await ready();
    const dimensions=()=>run(async()=>Promise.all(TAUI.state.lib.stickerPacks[0].stickers.map(async image=>{
      const img=new Image();img.src=image.dataUrl;await img.decode();return [img.width,img.height];
    })));
    assert.deepEqual(await dimensions(),[[240,180],[180,180],[240,180]]);
    await click('#pack-crop-all');
    await wait(()=>!!document.querySelector('[data-crop=tier]'),'batch crop dialog');
    await select('[data-crop=aspect]','3:4');await select('[data-crop=tier]','compact');await click(confirm);await ready();
    assert.deepEqual(await dimensions(),[[135,180],[135,180],[135,180]]);
    await click(row(2,'delete'));await click('#modal-root [data-act=cancel]');await ready();
    assert.equal((await names()).length,3);
    await click(row(2,'delete'));await click(confirm);await ready();
    assert.deepEqual(await names(),['joy.png','sparkle.png']);
    await run(async url=>{
      const file=new File([await (await fetch(url)).blob()],'rain.webp',{type:'image/webp'}),old=TAUI.pickFile;
      TAUI.pickFile=async(accept,multiple)=>multiple?[file]:null;
      try{await document.querySelector('#pack-add').onclick();}finally{TAUI.pickFile=old;}
    },original.custom);
    await input(row(2,'label'),'小雨+伞');await flush();await ready();
    assert.equal(await run(()=>document.querySelector('#pack-target').value),'0');
    assert.ok(await run(async()=>{
      const save=TAStore.save;TAStore.save=async()=>{throw Error('fixture rejected');};
      try{await document.querySelector('#pack-generate').onclick();}
      finally{TAStore.save=save;}
      const lib=TAUI.state.lib;
      return !lib.regexScripts.length && lib.worldBooks[0].entries.length===1;
    }),'failed storage leaves neither half of a sticker rule');
    await click('#pack-generate');await ready();
    const linked=()=>run(()=>{
      const {characters:[card],worldBooks:[book],stickerPacks:[pack],regexScripts:[script]}=TAUI.state.lib;
      const rule=book.entries.find(entry=>entry.workSource);
      return {card:card.stMetadata.extensions,pack:[pack.tagPrefix,pack.future,pack.stickers[0].future,pack.fallbackExpression,pack.filterAvailable],
        id:script.id,source:script.workSource,placement:script.placement,markdown:script.markdownOnly,prompt:script.promptOnly,
        entryId:rule.id,constant:rule.constant,content:rule.content,old:book.entries[0].content,
        counts:[book.entries.length,TAUI.state.lib.regexScripts.length]};
    });
    const before=await linked();
    assert.deepEqual(before.counts,[2,1]);assert.equal(before.old,'原文');assert.equal(before.constant,true);
    assert.deepEqual(before.pack,['legacy',{version:42},'keep','joy',false]);
    assert.deepEqual(before.card,{other:{keep:true}});
    assert.deepEqual(before.source,{stickerPackId:0,characterId:0,bookId:0,entryIds:[before.entryId]});
    assert.deepEqual(before.placement,[2]);assert.equal(before.markdown,true);assert.equal(before.prompt,false);
    assert.ok(before.content.includes('[表情:joy] [表情:surprise] [表情:小雨+伞]'));
    await click('#pack-generate');await ready();assert.deepEqual(await linked(),before);
    await openPack('lore');
    assert.deepEqual(await names(),['joy.png','sparkle.png','rain.webp']);
    await input(row(2,'label'),'细雨+伞');await click('#pack-generate');await ready();
    const updated=await linked();
    assert.deepEqual({...updated,content:before.content},before);
    assert.ok(updated.content.includes('[表情:细雨+伞]') && !updated.content.includes('[表情:小雨+伞]'));
    await open('studio');
    await run(async origin=>{
      await NIJANModel.ready;
      NIJANModel.save({baseUrl:origin+'/v1beta',protocol:'gemini',key:'fixture-only',model:'fixture'});
      await NIJANModel.flushCredentials();
    },origin);
    await click('[data-mode=playtest]');await select('[data-playtest-pick=card]','0');
    await wait(()=>document.querySelector('[data-playtest-portrait]')?.alt==='joy','greeting expression');
    const ruleChecked=()=>run(()=>document.querySelector('[data-playtest-regex]').checked);
    assert.equal(await ruleChecked(),true);
    await select('[data-playtest-pick=book]','7');
    assert.equal(await ruleChecked(),false,'same card with another book does not automatically enable the script');
    await select('[data-playtest-pick=book]','0');assert.equal(await ruleChecked(),true);
    assert.equal(await run(()=>document.querySelectorAll('[data-playtest-expression]').length),4);
    assert.ok(await run(()=>!document.querySelector('[data-playtest-expression=secret]') &&
      [...document.querySelectorAll('[data-playtest-expression]')].every(button=>button.hasAttribute('data-no-translate'))));
    await click('[data-playtest-expression=neutral]');assert.equal(await run(q=>document.querySelector(q).alt,portrait),'neutral');
    await input('[data-playtest-input]','下雨了，我们去书店吧。');await click(action('send'));
    await poll(()=>requests.length===1,'first streaming request');
    const first=requests[0];
    assert.ok(first.body.systemInstruction.parts.some(part=>part.text.includes('[表情:细雨+伞]')));
    assert.doesNotMatch(JSON.stringify(first.body),/data:image|quilvori-sticker/);
    const stream=({res},text,end=false)=>{
      res.write('data: '+JSON.stringify({candidates:[{content:{parts:[{text}]},...(end?{finishReason:'STOP'}:{})}]})+'\n\n');
      if(end)res.end();
    };
    const reply='好呀！我带了伞，我们走小路吧。[sticker:细雨+伞]';
    stream(first,reply);
    await wait(()=>document.querySelector('[data-playtest-live]') && document.querySelector('[data-playtest-portrait]')?.alt==='细雨+伞',
      'automatic expression changes before the stream finishes');
    stream(first,' 雨声真好听。',true);
    const frame='.playtest-message:last-child iframe[sandbox=""][referrerpolicy="no-referrer"]';
    await wait((q,src)=>document.querySelector(q)?.srcdoc.includes(src),'local WebP image in the isolated display',frame,original.custom);
    const doc=await run(q=>document.querySelector(q).srcdoc,frame);
    assert.match(doc,/script-src 'none'/);assert.match(doc,/雨声真好听。/);
    assert.doesNotMatch(doc,/\/characters\/|{{if|<script|onerror|srcset/);
    assert.ok(await run(()=>!document.querySelector('.playtest-history img') &&
      !sessionStorage.getItem('quilvori-playtest.v1').includes('data:image')));
    await layout('playtest',1280);await layout('playtest',390);
    await click(action('raw'));
    assert.equal(await run(()=>document.querySelector('.playtest-message:last-child .playtest-text').textContent),reply+' 雨声真好听。');
    await click(action('rendered'));await click(action('regenerate'));
    await poll(()=>requests.length===2,'second streaming request');
    stream(requests[1],'[情绪:surprise] 我看见彩虹了！',true);
    await wait(()=>document.querySelector('[data-playtest-portrait]')?.alt==='surprise' && !!document.querySelector('[data-playtest-swipe]'),
      'named emotion after regeneration');
    await click(action('swipe-prev'));
    await wait(()=>document.querySelector('[data-playtest-portrait]')?.alt==='细雨+伞','swiping restores the prior expression');

    // D04. An actual editor duplicate, edited and reopened before and after regeneration.
    await openPack('lore');
    await run(async()=>{
      const lib=TAUI.state.lib,book=TAStore.byId(lib.worldBooks,0);
      const rule=TAStore.byId(book.entries,lib.regexScripts[0].workSource.entryIds[0]);
      TAStore.byId(book.entries,0).id='manual';
      rule.id=0;rule.workSource.vendor={kept:true};rule.stExtensions={vendor:{unknown:3}};
      lib.regexScripts[0].workSource.entryIds=['0'];
      TAUI.markDirty('worldBooks',book.id);TAUI.markDirty('regexScripts',lib.regexScripts[0].id);
      await TAUI.flush();TAUI.state.sel.entry=0;TAUI.renderStage();
    });
    await click('#dup-entry');
    await wait(()=>TAUI.state.lib.worldBooks[0].entries.length===3 &&
      document.querySelector('#lore-editor [data-field=content]')?.value.includes('[表情:joy]'),'duplicated sticker entry');
    const draft='Handwritten note for a new scene.\n[表情:keep]';
    await input('#lore-editor [data-field=content]',draft);await flush();await openPack('characters');
    const readRules=()=>run(()=>{
      const {worldBooks:[book],regexScripts:[script]}=TAUI.state.lib;
      const [copy]=book.entries,original=TAStore.byId(book.entries,'0');
      return {copy:copy.content,owner:copy.workSource.stickerPackId ?? null,vendor:copy.workSource.vendor,
        ext:copy.stExtensions.vendor,original:original.content,bound:script.workSource.entryIds,script:script.id};
    });
    const saved=await readRules();
    assert.equal(saved.copy,draft);assert.equal(saved.owner,null);
    assert.deepEqual(saved.vendor,{kept:true});assert.deepEqual(saved.ext,{unknown:3});
    await input(row(0,'name'),'love.png');await click('#pack-generate');await ready();await openPack('characters');
    const regenerated=await readRules();
    assert.equal(regenerated.copy,draft);assert.match(regenerated.original,/\[表情:love\]/);
    assert.deepEqual(regenerated.bound,[0]);assert.equal(regenerated.script,before.id);
    // Old backups may have the same automatic source on both rows. Prefer
    // the recorded entry ID, then require a real choice when the link is stale.
    await run(()=>{
      const lib=TAUI.state.lib;
      lib.worldBooks[0].entries[0].workSource.stickerPackId='0';
      lib.regexScripts[0].workSource.entryIds=['0'];
    });
    await input(row(0,'name'),'peace.png');await click('#pack-generate');await ready();
    assert.match((await readRules()).original,/\[表情:peace\]/);assert.equal((await readRules()).copy,draft);
    await run(()=>{TAUI.state.lib.regexScripts[0].workSource.entryIds=['manual'];});
    await input(row(0,'name'),'smile.png');await click('#pack-generate');
    const chooseEntry='#modal-root [data-sticker-entry]';
    await wait(q=>!!document.querySelector(q),'ambiguous sticker target requires a choice',chooseEntry);
    assert.equal(await run(q=>document.querySelector(q).value,chooseEntry),'');
    await click('#modal-root [data-act=cancel]');await ready();
    assert.equal((await readRules()).copy,draft);assert.match((await readRules()).original,/\[表情:peace\]/);
    await click('#pack-generate');await select(chooseEntry,'0');
    assert.ok(await run(()=>document.querySelector('#modal-root pre[data-no-translate]').textContent.includes('[表情:peace]')));
    await click(confirm);await ready();await openPack('characters');
    const chosen=await readRules();
    assert.equal(chosen.copy,draft);assert.deepEqual(chosen.bound,[0]);assert.match(chosen.original,/\[表情:smile\]/);

    // S04. The same pack is used in a second book, with one rule already paused by its author.
    await run(async()=>{
      const lib=TAUI.state.lib,second=TAStore.byId(lib.worldBooks,7);
      for(const id of [1,2]){
        lib.characters.push({...TACharacterEditor.create(),id,name:'Reader '+id,embeddedBookId:'7',stickerPackId:'0'});
        second.entries.push({...TAWorldEditor.createEntry(),id,enabled:id===1,constant:true,content:'Other rule '+id,
          workSource:{characterId:String(id),bookId:'7',stickerPackId:0}});
      }
      TAUI.markDirty();await TAUI.flush();
    });
    const states=()=>run(()=>TAUI.state.lib.worldBooks.flatMap(book=>book.entries
      .filter(entry=>entry.workSource?.stickerPackId!=null).map(e=>[e.enabled,e.workSource.stickerPaused ?? null])));
    await select('#pack-mode','sprites');await ready();await openPack('characters');
    assert.deepEqual(await states(),[[true,null],[false,true],[false,true],[false,null]]);
    assert.equal((await readRules()).copy,draft);
    assert.ok(await run(async()=>[0,7].every(id=>TAUI.state.lib.worldBooks.some(book=>book.id===id)) &&
      (await TAHistory.list('worldBooks','0')).some(version=>version.reason==='表情模式')));
    await select('#pack-mode','both');await ready();await openPack('characters');
    assert.deepEqual(await states(),[[true,null],[true,null],[true,null],[false,null]]);

    // S03, S08, S10, S11, S13. Restore a zero-ID linked book, then update its rule twice.
    const gif='data:image/gif;base64,R0lGODdhAQABAIEAAP+AAQAAAAAAAAAAACwAAAAAAQABAAAIBAABBAQAOw==';
    const copied=await run(async(png,gif)=>{
      TAPlaytestPanel.reset();
      const source={bookId:'0',characterId:'0',stickerPackId:'0'};
      const file=TAStore.verify({
        characters:[{...TACharacterEditor.create(),id:0,name:'Aster',stickerPackId:'0',embeddedBookId:'0',first_mes:
          '`[表情:joy]`\n```html\n<img src="/characters/Sailor/joy-2.png" alt="joy">\n[表情:joy]\n```\n[表情:joy-2]'}],
        worldBooks:[{id:0,name:'Port',entries:[{...TAWorldEditor.createEntry(),id:0,constant:true,content:'[表情:old]',workSource:source}]}],
        stickerPacks:[{id:0,name:'Expressions',mode:'both',fallbackExpression:'e\u0301',stickers:[
          {name:'joy-2.png',dataUrl:png},{name:'joy-2.gif',dataUrl:gif},{name:'joy]2.png',dataUrl:png},
          {name:'σ-1.png',dataUrl:png},{name:'ς-2.png',dataUrl:png},{name:'rain-1.png',label:'é',dataUrl:png},
          {name:'rain-2.png',label:'e\u0301',dataUrl:png}]}],
      });
      const live=TAStore.emptyLibrary(),plan=TAWorkRestore.review(live,file,null,'characters','0'),snapshots=new Set();
      const dependencies=new Set(TAWorkRestore.dependencies(plan,snapshots).map(d=>d.key));
      const result=TAWorkRestore.materialize(live,plan,{mode:'copy',snapshots,dependencies},TAStore.uid);
      await TAUI.commitLibrary(result.candidate);
      TAUI.state.sel.character=result.work.id;TAUI.renderStage();
      return result.work.id;
    },original.joy,gif);
    await selectPack();
    assert.deepEqual(await run(()=>{
      const select=document.querySelector('#pack-fallback');
      return [select.value,[...select.options].filter(o=>o.value.normalize('NFC')==='é').length,
        TAUI.state.lib.stickerPacks[0].fallbackExpression];
    }),['é',1,'e\u0301'],'show one normalized fallback without rewriting the unedited pack');
    await select('#pack-fallback','joy');await select('#pack-fallback','é');await flush();
    assert.equal(await run(()=>TAUI.state.lib.stickerPacks[0].fallbackExpression),'é');
    for(let i=0;i<2;i++){await click('#pack-generate');await ready();}
    const split=await run(async()=>{
      const lib=TAUI.state.lib,card=lib.characters[0],book=lib.worldBooks[0],script=lib.regexScripts[0];
      lib.characters.push({...card,id:'shared',name:'Reader',stickerPackId:null});
      TAUI.markDirty();await TAUI.flush();
      const raw=TAFormats.characterToCard(card,book);
      raw.data.character_book.name='New port';
      const file=new File([JSON.stringify(raw)],'Aster.json',{type:'application/json'});
      const view=await TACardSyncSession.prepare(await TACardSyncSession.inspect(card.id,file));
      await TACardSyncSession.apply(view,Object.fromEntries(view.rows.map(row=>[row.key,
        row.field==='character_book.name'?'disk':'local'])));
      TAUI.renderStage();
      const next=TAUI.state.lib;
      return [book.id!==next.characters[0].embeddedBookId,TAStore.sameId(next.characters[1].embeddedBookId,book.id),
        next.worldBooks[0].name,next.worldBooks[0].entries.length,next.regexScripts.length,next.regexScripts[0].id===script.id,
        TAStore.sameId(next.regexScripts[0].workSource.bookId,next.worldBooks[0].id)];
    });
    assert.deepEqual(split,[true,true,'New port',1,1,true,true]);
    await selectPack();
    await input(row(2,'name'),'calm.png');
    for(let i=0;i<2;i++){await click('#pack-generate');await ready();}
    assert.ok(await run(async()=>{
      const lib=TAUI.state.lib,card=lib.characters[0],book=lib.worldBooks[0],script=lib.regexScripts[0];
      if(book.entries.length!==1 || lib.regexScripts.length!==1 || script.workSource.entryIds[0]!==0 ||
          !book.entries[0].content.includes('[表情:joy-2]') || !book.entries[0].content.includes('[表情:calm]'))return false;
      card.name='Sailor';TAUI.markDirty('characters',card.id);return TAUI.flush();
    }));
    await open('studio');await click('[data-mode=playtest]');await select('[data-playtest-pick=card]',copied);
    await wait((q,image)=>document.querySelector(q)?.srcdoc.includes(image),'renamed character and same-stem GIF',frame,gif);
    const visible=()=>run((q,p)=>{
      const button=document.querySelector('[data-playtest-expression][aria-pressed=true]');
      return {html:document.querySelector(q).srcdoc,photo:document.querySelector(p).src,
        file:button.title,tag:button.dataset.playtestExpression,script:TAUI.state.lib.regexScripts[0].replaceString};
    },frame,portrait);
    const shown=await visible();
    assert.equal(shown.photo,gif);assert.equal(shown.file,'joy-2.gif');assert.equal(shown.tag,'joy-2');
    assert.match(shown.script,/\/characters\/Aster\//);assert.doesNotMatch(shown.script,/Sailor/);
    assert.ok(shown.html.includes('<code>[表情:joy]</code>'));
    assert.ok(shown.html.includes('<pre><code>&lt;img src=&quot;/characters/Sailor/joy-2.png&quot;'));
    assert.ok(!shown.html.includes('data:image/png;base64,'));
    await click(action('raw'));await click(action('rendered'));
    await wait(q=>!!document.querySelector(q),'repainted greeting',frame);
    assert.deepEqual(await visible(),shown);
    assert.ok(await run(()=>{
      TAUI.state.lib.stickerPacks[0].stickers[1].name='laughter.gif';
      TAPlaytestPanel.mount(document.querySelector('[data-playtest-panel]'));
      const checkbox=document.querySelector('[data-playtest-regex]');
      return checkbox.disabled && !checkbox.checked && document.querySelector('.playtest-modes [role=alert]')?.textContent===
        TAUI.t('添加、改名或删除后，请重新生成贴纸规则。');
    }));
    assert.deepEqual(blocked,[]);
    console.log('Verified linked expression packs, crops, atomic sticker rule updates, streaming sprites and isolated previews.');
  }finally{if(api.isAttached())api.detach();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});
