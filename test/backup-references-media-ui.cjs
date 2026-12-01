'use strict';
const assert=require('node:assert/strict');
const suite=require('./desktop-fixture.cjs');

suite('backup-references-media',async({open,run,wait,click,file,win})=>{
  await open('backup');
  const outside=[];
  win.webContents.session.webRequest.onBeforeRequest((request,done)=>{
    if(/^https?:/.test(request.url)){outside.push(new URL(request.url).hostname);done({cancel:true});}else done({});
  });
  const packet=await run(async()=>{
    TAI18n.save({lang:'en'});TAI18n.apply();
    const daily=TAStore.emptyLibrary();daily.characters=[{id:'daily',name:'Current card'}];
    await TAUI.commitLibrary(TAStore.verify(daily),[],true);TAUI.go('backup');
    const canvas=document.createElement('canvas');canvas.width=2;canvas.height=3;
    const ctx=canvas.getContext('2d');ctx.fillStyle='navy';ctx.fillRect(0,0,2,3);
    const mislabeled=canvas.toDataURL('image/webp').replace('data:image/webp;','data:image/png;');
    const svg=TAStore.demoLibrary().assets[0].dataUrl;
    const source=TAStore.emptyLibrary();
    source.characters=[{id:0,name:'Twin',description:'Private manuscript.',avatarAssetId:'empty'},{id:'00',name:'Twin',avatarAssetId:'bad'},
      {id:7,name:'Guide',avatarAssetId:'good',expressionAssetIds:['external']},
      {id:'traveller',name:'Traveller',avatarAssetId:'external'}];
    source.personas=[{id:0,name:'Reader',profile:'default-user',avatarKey:'Reader.png',avatarAssetId:'bad'}];
    source.worldBooks=[{id:0,name:'World',coverAssetId:'svg',entries:[]}];
    source.assets=[{id:'empty',name:'Empty',kind:'avatar',dataUrl:''},{id:'bad',name:'Broken',kind:'avatar',dataUrl:'data:image/png;base64,iVBORw0KGgoAAAA='},
      {id:'good',name:'Portrait',kind:'avatar',dataUrl:mislabeled},{id:'svg',name:'Original illustration',kind:'avatar',dataUrl:svg},
      {id:'external',name:'Unavailable offline',kind:'expression',dataUrl:'https://offline-asset.invalid/fixture.png'}];
    source.groups=[{id:0,name:'Night crew',members:[{characterId:'0'},{characterId:'missing-member'}]}];
    source.graph={nodes:[{id:0,label:'Quay'},{id:'00',label:'Keeper',characterId:'0'},{id:7,label:'Lost keeper',characterId:'missing-node-card'}],
      edges:[{id:0,label:'From quay',from:'0',to:'00'},{id:7,label:'Lost road',from:0,to:'missing-endpoint'}]};
    source.chats=[{id:0,name:'Log',messages:[]}];
    source.timeline={notes:[{id:0,title:'Untied',floor:0},{id:'00',title:'Old log',chatId:'0'}],beats:[{id:0,title:'Lost log',chatId:'missing-chat'}]};
    const p=TAFormats.backupOf(TAStore.verify(source),{drafts:[],versions:[],limits:[],records:[]});
    window.expectedMedia=new Map(p.library.assets.map(x=>[x.id,x.dataUrl]));
    return p;
  });
  const openList=async selector=>{
    await run(selector=>{document.querySelector(selector).open=true;},selector);
    await wait(selector=>!!document.querySelector(selector+' li'),selector+' populated',selector);
  };
  const warnings=async selector=>{
    await openList(selector);
    return run(sel=>Array.from(document.querySelectorAll(sel+' li span:first-child, '+sel+' li:not(:has(span))'),el=>el.textContent),selector);
  };
  const expectWarnings=lines=>{
    const words=['Night crew','missing-member','members[1].characterId','Lost road','missing-endpoint','Lost keeper','missing-node-card',
      'Lost log','missing-chat','Twin (#0)','Twin (#00)','(#bad)','(#empty)','Reader','expressionAssetIds[0]','(#external)'];
    assert.equal(lines.length,9,lines.join('\n'));for(const word of [...words,'Traveller'])assert.ok(lines.some(text=>text.includes(word)),word);
    assert.doesNotMatch(lines.join(' '),/Untied|Old log|From quay|Original illustration|Private manuscript|data:image|offline-asset\.invalid/);
  };
  await file(packet,'synthetic-library.json');await click('#verify-backup');
  await wait(()=>document.querySelector('[data-backup-rehearsal]')?.dataset.rehearsalState==='complete','rehearsal complete');
  assert.equal(await run(()=>!!document.querySelector('[data-rehearsal-list=differences]')),false);
  expectWarnings(await warnings('[data-rehearsal-list=attention]'));
  assert.deepEqual(await run(()=>TAUI.state.lib.characters.map(c=>c.id)),['daily']);

  await click('[data-rehearsal-restore]');
  await wait(()=>!!document.querySelector('#modal-root [data-act=replace]'),'normal restore confirmation');
  await click('#modal-root [data-act=replace]');
  await wait(()=>document.querySelector('[data-verification-status]')?.textContent===TAUI.t('verifyRestore.matchWithLinks',{count:9}),'stored match with nine warnings');
  const selector='[data-verification-list=attention]';
  const listed=await warnings(selector);expectWarnings(listed);
  async function visit(word,verify){
    const index=listed.findIndex(line=>line.includes(word));assert.notEqual(index,-1);
    await click(selector+' li:nth-child('+(index+1)+') [data-verify-action]');
    await wait(verify,'exact target '+word);
    await click('[data-nav=backup]');await openList(selector);
  }
  await visit('missing-member',()=>TAUI.state.route==='groups' && TAUI.state.sel.group===0 && document.activeElement?.dataset.member==='1');
  await visit('missing-endpoint',()=>TAUI.state.route==='graph' && TAUI.state.sel.edge===7 && document.activeElement?.textContent.includes('Lost road'));
  await visit('missing-node-card',()=>TAUI.state.route==='graph' && TAUI.state.sel.node===7 && document.activeElement?.dataset.node==='7');
  await visit('missing-chat',()=>TAUI.state.route==='timeline' && TAUI.state.sel.tl===0 && TAUI.state.sel.tlKind==='beat' && document.activeElement?.matches('[data-note-chat]'));
  await visit('(#bad)',()=>TAUI.state.route==='assets' && TAUI.state.sel.asset==='bad' && document.querySelector('#asset-side [data-field=name]')?.value==='Broken');
  const stored=await run(async()=>{
    const {library}=await TALibraryDB.readCommittedLibrary();
    const data=id=>TAStore.byId(library.assets,id).dataUrl;
    let exported;try{await TAPortraitImage.read(data('bad'));}catch(error){exported=error.code;}
    return {same:library.assets.every(a=>window.expectedMedia.get(a.id)===a.dataUrl),
      text:library.characters[0].description,bad:exported,good:(await TAPortraitImage.read(data('good'))).width,svg:(await TAPortraitImage.read(data('svg'))).width};
  });
  assert.deepEqual(stored,{same:true,text:'Private manuscript.',bad:'card.localPortrait',good:2,svg:512});
  await click('[data-nav=home]');
  assert.equal(await run(()=>[...document.images].some(img=>img.getAttribute('src')?.startsWith('https://offline-asset.invalid'))),false);
  assert.deepEqual(outside,[],'verification and its asset link keep external URLs offline');
  console.log('Rehearsal and actual restore locate missing group, graph and journal links, distinguish broken from valid raster/SVG assets and preserve original data.');
});
