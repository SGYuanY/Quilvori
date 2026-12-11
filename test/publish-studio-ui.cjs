'use strict';
const assert=require('node:assert/strict');
const {unzipSync}=require('fflate');
const suite=require('./desktop-fixture.cjs');
const {poll}=require('./desktop-readiness.cjs');
require('../js/png.js');

suite('publish-studio',async({win,open,run,wait,click,input,key,download})=>{
  const remote=[], csp=[];
  win.webContents.session.webRequest.onBeforeRequest((req,done)=>{
    const external=/^(https?|wss?|ftp):/i.test(req.url);
    if (external) remote.push(req.url);
    done({cancel:external});
  });
  win.webContents.on('console-message',({level,message})=>{
    if (level==='error' && /content.security.policy|violates.*directive/i.test(message)) csp.push(message);
  });
  await open('characters');
  const before=await run(async()=>{
    window.publishViolations=[];
    document.addEventListener('securitypolicyviolation',e=>publishViolations.push(e.effectiveDirective));
    TAI18n.save({lang:'en'});
    const canvas=document.createElement('canvas');canvas.width=320;canvas.height=240;
    const ctx=canvas.getContext('2d'),gradient=ctx.createLinearGradient(0,0,320,240);
    gradient.addColorStop(0,'#093d7a');gradient.addColorStop(1,'#fca441');ctx.fillStyle=gradient;ctx.fillRect(0,0,320,240);
    const lib=TAStore.emptyLibrary(), vendor={source:{edition:0},unknown:['色',0,false]};
    const source={postUrl:'https://example.org/private-source',author:{name:'Source credit'},license:{status:'personal'}};
    const card={id:0,name:'馆主',description:'The keeper at the gate.',personality:'Quiet.',scenario:'At the gate.',
      first_mes:'A welcome.',alternate_greetings:['Another welcome.'],mes_example:'<START> dialogue',system_prompt:'Keep this prompt.',
      post_history_instructions:'Keep this ending.',creator_notes:'Private editorial note',tags:['draft','finished'],
      creator:'',character_version:'',source,avatarAssetId:'0',embeddedBookId:'0',expressionAssetIds:[],
      stMetadata:{header:{custom_header:13},extra:{vendor_extra:vendor},extensions:{quilvori_source:source,custom_mod:vendor}}};
    lib.characters=[card,{...card,id:'sibling',name:'Sibling'}];
    lib.worldBooks=[{id:0,name:'Gate Lore',description:'World facts.',source,stBookExtensions:{quilvori_source:source,mod:vendor},
      entries:[{id:0,comment:'Gate',keys:['gate'],content:'The gate opens.',enabled:true,constant:true}]}];
    lib.assets=[{id:0,kind:'avatar',name:'Landscape.png',mime:'image/png',dataUrl:canvas.toDataURL()}];
    lib.regexScripts=[{id:0,scriptName:'话语',findRegex:'/hello/g',replaceString:'good day',placement:[2]}];
    lib.quickReplySets=[{id:0,name:'Greetings',workSource:{characterId:'0',bookId:'0'},replies:[{id:0,label:'Enter',message:'Open the gate.'}]}];
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);
    TAUI.state.sel.character='0';TAUI.state.cardView='edit';TAUI.go('characters');
    return structuredClone({card:TAStore.byId(TAUI.state.lib.characters,'0'),book:TAStore.byId(TAUI.state.lib.worldBooks,'0')});
  });
  const crop='[data-act="portrait-studio"]', publish='[data-act="publish-kit"]';
  const ps=k=>'[data-ps="'+k+'"]', pk=k=>'[data-pk="'+k+'"]';
  const ready=async()=>{
    try {
      await poll(()=>run(()=>document.querySelector('[data-ps="save"]')?.disabled===false),'actual crop encoding',500);
    } catch (error) {
      const details=await run(()=>['tier','source','output','status'].map(k=>{
        const el=document.querySelector('[data-ps="'+k+'"]');return el?.value || el?.textContent;
      }));
      throw Error(error.message+' '+JSON.stringify(details),{cause:error});
    }
  };
  const choose=(s,v)=>run((selector,value)=>{
    const el=document.querySelector(selector);el.value=value;
    el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));
  },s,v);
  await click(crop);await ready();
  const source=await run(()=>document.querySelector('[data-ps="source"]').textContent);
  assert.match(source,/320 × 240 px/);
  await choose(ps('aspect'),'1:1');await choose(ps('tier'),'original');await ready();
  assert.ok(await run(()=>{
    const square=document.querySelector('[data-ps="crop"]'), avatar=document.querySelector('[data-ps="avatar"]'), card=document.querySelector('[data-ps="card"]');
    const pixel=c=>[...c.getContext('2d').getImageData(c.width/2,c.height/2,1,1).data];
    return square.width===square.height && avatar.width===avatar.height && card.width/card.height===2/3 &&
      [square,avatar,card].every(c=>pixel(c)[3]===255) && getComputedStyle(avatar).borderRadius==='50%';
  }));
  await choose(ps('aspect'),'2:3');await input(ps('zoom'),'2');await ready();
  const imageBefore=await run(()=>{const c=document.querySelector('[data-ps="crop"]');c.focus();return c.toDataURL();});
  key('Right',['shift']);await wait(old=>document.querySelector('[data-ps="crop"]').toDataURL()!==old,'keyboard pan',imageBefore);
  const point=await run(()=>{
    const c=document.querySelector('[data-ps="crop"]');c.scrollIntoView({block:'center',behavior:'instant'});
    const r=c.getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2),afterKey:c.toDataURL()};
  });
  win.webContents.sendInputEvent({type:'mouseDown',x:point.x,y:point.y,button:'left',clickCount:1});
  win.webContents.sendInputEvent({type:'mouseMove',x:point.x+25,y:point.y+20,modifiers:['leftButtonDown']});
  win.webContents.sendInputEvent({type:'mouseUp',x:point.x+25,y:point.y+20,button:'left',clickCount:1});
  await wait(old=>document.querySelector('[data-ps="crop"]').toDataURL()!==old,'pointer pan',point.afterKey);
  await click(ps('reset'));await ready();assert.equal(await run(()=>document.querySelector('[data-ps="zoom"]').value),'1');

  async function pickImage(type,noise=false) {
    const bytes=await run(async(mime,random)=>{
      const canvas=document.createElement('canvas');canvas.width=random?1170:64;canvas.height=random?1170:48;
      const ctx=canvas.getContext('2d'),pixels=ctx.createImageData(canvas.width,canvas.height);
      let seed=12345;
      for (let i=0;i<pixels.data.length;i+=4) {
        seed=(Math.imul(seed,1664525)+1013904223)>>>0;
        pixels.data[i]=seed>>>24;pixels.data[i+1]=seed>>>16;pixels.data[i+2]=seed>>>8;pixels.data[i+3]=255;
      }
      ctx.putImageData(pixels,0,0);
      const blob=mime==='image/gif'?new Blob([Uint8Array.from(atob('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=='),s=>s.charCodeAt(0))],{type:mime}):
        await new Promise(resolve=>canvas.toBlob(resolve,mime));
      const old=TAUI.pickFile;
      TAUI.pickFile=async()=>{TAUI.pickFile=old;return new File([blob],'fixture.'+mime.slice(6),{type:mime});};
      return blob.size;
    },type,noise);
    await click(ps('file'));await wait(size=>document.querySelector('[data-ps="source"]').textContent.includes(size+' bytes'),'selected local '+type,bytes);
    await ready();return bytes;
  }
  for (const type of ['image/jpeg','image/webp','image/gif']) await pickImage(type);
  await choose(ps('aspect'),'1:1');await pickImage('image/png',true);
  const sizes=[];
  for (const tier of ['original','standard','compact']) {
    await choose(ps('tier'),tier);await ready();
    const output=await run(()=>document.querySelector('[data-ps="output"]').textContent);
    const match=/Output (\d+) × (\d+) px · [\d.]+ KB \((\d+) bytes\)/.exec(output);
    assert.ok(match,output);sizes.push({width:+match[1],height:+match[2],bytes:+match[3]});
  }
  assert.ok(sizes[0].bytes>1_000_000 && sizes[1].bytes<=1_000_000 && sizes[2].bytes<=500_000);
  assert.ok(sizes[0].width>sizes[1].width && sizes[1].width>sizes[2].width);
  await click(ps('save'));
  await wait(()=>!document.querySelector('.portrait-studio') && TAUI.state.lib.assets.length===2,'new portrait and history committed');
  const saved=await run(async()=>{
    const lib=TAUI.state.lib,card=TAStore.byId(lib.characters,'0'),asset=TAStore.byId(lib.assets,card.avatarAssetId);
    const old=TAStore.byId(lib.assets,'0'), {width,height,png}=await TAPortraitImage.read(asset.dataUrl);
    const [row]=await TAHistory.list('characters',card.id);
    return {card,oldStillValid:(await TAPortraitImage.read(old.dataUrl)).width===320,history:row.value,reason:row.reason,width,height,bytes:png.length};
  });
  assert.equal(saved.oldStillValid,true);assert.equal(saved.reason,'裁剪立绘前');assert.deepEqual(saved.history,before.card);
  assert.deepEqual({...saved.card,avatarAssetId:before.card.avatarAssetId,updatedAt:before.card.updatedAt},{...before.card,updatedAt:before.card.updatedAt});
  assert.notEqual(String(saved.card.avatarAssetId),'0');assert.deepEqual({width:saved.width,height:saved.height,bytes:saved.bytes},sizes[2]);

  await click(publish);
  await wait(()=>document.querySelector('[data-pk="zip"]')?.disabled===false,'poster from saved portrait');
  const audit=await run(()=>document.querySelector('[data-pk="audit"]').innerText);
  for (const finding of ['Draft tags','creator notes','local source','Missing author','Missing work version']) assert.ok(audit.includes(finding),finding);
  assert.ok(await run(()=>document.querySelector('[data-pk="source"]').checked && document.querySelector('[data-pk="world"]').checked &&
    !!document.querySelector('[data-pk-tag][value="draft"]').parentElement.querySelector('[data-no-translate]')));
  await input(pk('creator'),'Published Artist');await input(pk('version'),'2.0');
  await click('[data-pk-tag]');await click(pk('notes'));await click('[data-pk-regex][value="0"]');await click('[data-pk-qr][value="0"]');
  for (const [control,path] of [['world','worlds/'],['poster-file','-poster.png'],['readme','README.txt']]) {
    await click(pk(control));assert.ok(!(await run(()=>document.querySelector('[data-pk="files"]').textContent)).includes(path));await click(pk(control));
  }
  const sample=()=>run(()=>[...document.querySelector('[data-pk="poster"]').getContext('2d').getImageData(2,2,1,1).data]);
  const dark=await sample();await choose(pk('theme'),'paper');assert.notDeepEqual(await sample(),dark);
  win.setSize(520,800);
  await wait(()=>{const d=document.querySelector('.publish-kit');return window.innerWidth<720 && d.scrollWidth<=d.clientWidth+1;},'narrow dialog fits viewport');
  const poster=await download(pk('png'));assert.equal(poster.filename,'馆主-poster.png');
  const header=TAPng.checkedChunks(poster.bytes)[0].data;assert.deepEqual([header.readUInt32BE(0),header.readUInt32BE(4)],[960,1280]);
  const archive=await download(pk('zip')), files=unzipSync(archive.bytes), names=Object.keys(files);
  assert.equal(archive.filename,'馆主.zip');
  assert.deepEqual(names,['characters/馆主.png','worlds/Gate Lore.json','regex/话语.json','QuickReplies/Greetings.json','馆主-poster.png','README.txt']);
  assert.deepEqual(names,await run(()=>Array.from(document.querySelectorAll('[data-pk="files"] li'),li=>li.textContent)));
  const decode=p=>new TextDecoder('utf-8',{fatal:true}).decode(files[p]);
  const card=JSON.parse(TAPng.readChara(files[names[0]])), world=JSON.parse(decode(names[1]));
  assert.deepEqual(card.data.tags,['finished']);assert.equal(card.data.creator_notes,'');assert.equal(card.creatorcomment,'');
  assert.equal(card.data.creator,'Published Artist');assert.equal(card.data.character_version,'2.0');
  assert.deepEqual(card.data.extensions.custom_mod,before.card.stMetadata.extensions.custom_mod);
  assert.deepEqual(card.data.vendor_extra,before.card.stMetadata.extra.vendor_extra);assert.equal(card.custom_header,13);
  assert.deepEqual(card.data.character_book.extensions.mod,before.book.stBookExtensions.mod);
  assert.deepEqual(world.extensions.mod,before.book.stBookExtensions.mod);assert.equal(world.entries['0'].content,'The gate opens.');
  assert.doesNotMatch(JSON.stringify(card)+JSON.stringify(world)+decode('README.txt'),/Private editorial note|quilvori_source|private-source/);
  assert.equal(JSON.parse(decode(names[2])).replaceString,'good day');assert.equal(JSON.parse(decode(names[3])).qrList[0].message,'Open the gate.');
  assert.deepEqual(Buffer.from(files[names[4]]),poster.bytes);
  assert.match(decode('README.txt'),/Published Artist/);assert.match(decode('README.txt'),/2\.0/);
  assert.ok(names.every(name=>decode('README.txt').includes(name)));
  assert.deepEqual(await run(()=>({card:TAStore.byId(TAUI.state.lib.characters,0),book:TAStore.byId(TAUI.state.lib.worldBooks,'0')})),{card:saved.card,book:before.book});
  await click(pk('close'));win.setSize(1280,900);
  await run(()=>{document.querySelector('.revision-panel').open=true;});
  await wait(()=>document.querySelector('[data-restore]')?.disabled===false,'restore saved portrait version');
  await click('[data-restore]');await wait(()=>!!document.querySelector('#modal-root [data-act=yes]'),'restore confirmation');
  await click('#modal-root [data-act=yes]');
  await wait(()=>TAStore.sameId(TAStore.byId(TAUI.state.lib.characters,0).avatarAssetId,0),'old artwork restored');
  assert.equal(await run(()=>TAUI.state.lib.assets.length),2);

  // Pause after the bitmap was encoded, then edit the same record or leave its editor.
  for (const change of ['edit','navigate']) {
    await click(crop);await ready();
    await run(()=>{
      const button=document.querySelector('[data-ps="save"]'), apply=button.onclick;
      window.publishGuardDone=false;
      button.onclick=()=>apply().finally(()=>{window.publishGuardDone=true;});
      const make=TACardPortraits.makeAsset;
      TACardPortraits.makeAsset=async(...args)=>{
        TACardPortraits.makeAsset=make;
        await new Promise(resolve=>{window.releasePortrait=resolve;});
        return make(...args);
      };
    });
    await click(ps('save'));await wait(()=>typeof window.releasePortrait==='function','portrait validation in flight');
    await run(action=>{
      if (action==='edit') {
        TAStore.byId(TAUI.state.lib.characters,0).description='Concurrent edit';TAUI.markDirty('characters',0);
      } else {TAUI.state.sel.character='sibling';TAUI.renderStage();}
      const release=window.releasePortrait;delete window.releasePortrait;release();
    },change);
    await wait(()=>publishGuardDone,'save finished after changing draft or selection');
    if (change==='edit') {
      await wait(()=>document.querySelector('[data-ps="status"]').textContent===TAUI.t('sync.staleWork'),'conflicting edit rejected');
      await click(ps('close'));
    } else {
      await wait(()=>!document.querySelector('.portrait-studio'),'old editor removed');
    }
    assert.deepEqual(await run(()=>{const lib=TAUI.state.lib,c=TAStore.byId(lib.characters,'0');return [lib.assets.length,c.description,c.avatarAssetId];}),
      [2,'Concurrent edit',before.card.avatarAssetId]);
  }
  assert.deepEqual(remote,[]);assert.deepEqual(csp,[]);assert.deepEqual(await run(()=>publishViolations),[]);
  console.log('Portrait Studio and Publish Kit passed: four local image formats, compressed PNG sizes '+sizes.map(s=>s.bytes).join('/')+
    ' bytes, two previews, history restore, stale edits, six ZIP entries, both posters, immutable originals, 0 external requests, 0 CSP errors.');
});
