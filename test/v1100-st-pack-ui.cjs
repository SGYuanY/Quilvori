/* Real file downloads with no desktop bridge or network. All authors and works are synthetic. */
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const suite=require('./desktop-fixture.cjs');
require('../js/png');

suite('v1100-st-pack',async({win,open,run,click,wait,input,download})=>{
  const external=[],csp=[],api=win.webContents.debugger;
  win.webContents.session.webRequest.onBeforeRequest((request,done)=>{
    const network=/^(https?|wss?|ftp):/i.test(request.url);
    if(network)external.push(request.url);
    done({cancel:network});
  });
  win.webContents.on('console-message',({message})=>{
    if(/content security policy|violates.*directive/i.test(message))csp.push(message);
  });
  const snapshot=()=>run(()=>JSON.stringify([TAUI.state.lib,TALibraryDB.revision(),TAStudioDrafts.pending()]));
  const cardOf=pack=>TAPng.cardVariants(Buffer.from(pack.character.base64,'base64')).chara.data;
  async function fits(selector,sample){
    for(const width of [430,1280]){
      await api.sendCommand('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false});
      await wait(w=>innerWidth===w,'viewport '+width,width);
      const bounds=await run(async selector=>{
        await document.fonts.ready;
        const button=document.querySelector(selector);
        button.scrollIntoView({block:'center',behavior:'instant'});
        await new Promise(requestAnimationFrame);
        const rect=button.getBoundingClientRect();
        return {visible:!!rect.width && !button.disabled && rect.left>=0 && rect.right<=innerWidth,
          overflow:[document.documentElement,document.querySelector('#stage'),button.parentElement,button]
            .filter(n=>n.scrollWidth>n.clientWidth).map(n=>[n.tagName,n.className,n.scrollWidth,n.clientWidth])};
      },selector);
      assert.deepEqual(bounds,{visible:true,overflow:[]},selector+' at '+width+'px');
      if(sample && process.env.QUILVORI_PACK_SAMPLE_DIR){
        await run(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
        const image=await win.webContents.capturePage();
        assert.ok(!image.isEmpty(),'painted package preview at '+width);
        await fs.writeFile(path.join(process.env.QUILVORI_PACK_SAMPLE_DIR,'sample-'+sample+'-'+width+'.png'),image.toPNG());
      }
    }
  }
  async function pack(selector='[data-st-pack]',sample){
    await wait(q=>!!document.querySelector(q),'export control '+selector,selector);
    await fits(selector,sample);
    const previous=await run(()=>JSON.parse(sessionStorage.getItem(TASystemMessages.key)||'[]').map(row=>row.id));
    const before=await snapshot(),{filename,bytes}=await download(selector);
    assert.match(filename,/\.quilvori-st\.json$/);
    const feedback=await run((name,prior)=>{
      const request='已请求下载酒馆资源包，请在浏览器中确认保存结果。';
      const rows=JSON.parse(sessionStorage.getItem(TASystemMessages.key)).filter(row=>row.title===name && !prior.includes(row.id));
      return {receipt:rows.map(row=>[row.severity,row.summary.includes(TAUI.t(request))]),
        slip:document.querySelector('#export-slip .export-slip span')?.textContent===TAUI.t(request)};
    },filename,previous);
    assert.deepEqual(feedback,{receipt:[['info',true]],slip:true},'N01: Web downloads report only a request');
    const doc=JSON.parse(bytes.toString('utf8'));
    assert.equal(doc.format,'quilvori.st-pack.v1');
    assert.ok(!Object.hasOwn(doc,'chatPresets') && !Object.hasOwn(doc,'minCompanionVersion'));
    if(doc.character)assert.equal(filename,doc.character.stem+'.quilvori-st.json');
    assert.equal(await snapshot(),before,'download leaves the live library, database revision and draft shelf intact');
    return doc;
  }
  function assertKit(doc){
    assert.equal(doc.character.name,'Aster');
    const card=cardOf(doc);
    assert.equal(card.character_book.entries[0].content,'Signal at dusk.');
    assert.equal(card.extensions.world,'Harbor');
    assert.match(card.first_mes,/Hello![\s\S]*<tides>[\s\S]*Trust/);
    assert.equal(card.first_mes.split('<tides>').length,2);
    assert.match(card.post_history_instructions,/Remember the tide\.[\s\S]*<tides>/);
    assert.equal(card.post_history_instructions.split('<tides>').length,2);
    assert.deepEqual(doc.regexScripts.map(s=>s.scriptName),['Tide watch','Signal']);
    assert.match(doc.regexScripts[0].findRegex,/Trust/);
    assert.equal(doc.regexScripts[1].replaceString,'chime');
    assert.deepEqual(card.extensions.regex_scripts.map(s=>[s.id,s.findRegex]),doc.regexScripts.map(s=>[s.id,s.findRegex]));
    assert.deepEqual(doc.worldBooks.map(b=>b.name),['Harbor']);
    assert.equal(doc.worldBooks[0].data.entries['0'].content,'Signal at dusk.');
    assert.deepEqual(doc.quickReplySets.map(q=>[q.version,q.name,q.qrList[0].message]),[[2,'Crew','Raise the signal.']]);
  }

  await open('index');api.attach('1.3');
  await run(async()=>{
    TAI18n.save({lang:'zh'});
    const lib=TAStore.emptyLibrary();
    lib.regexScripts.push({id:0,scriptName:'Unrelated local script',findRegex:'unchanged',placement:[2]});
    await TAUI.commitLibrary(lib,[],true);
    const virtual=structuredClone(lib),inputs={brief:'A keeper at the harbor',modules:TACreationBundle.modules};
    const plan=(kind,value,batchId=0)=>TACreativeBatch.plan(virtual,kind,{[kind]:value},{},{batchId,inputs});
    const plans=[
      plan('character',{name:'Aster',description:'Maps the coast.',first_mes:'Hello!',post_history_instructions:'Remember the tide.'}),
      plan('world',{name:'Harbor',entries:[{comment:'Towers',keys:['tower'],content:'Signal at dusk.'}]},'0'),
      plan('status',{title:'Tide watch',tagName:'tides',theme:'scroll',motion:'shimmer',layout:'single',ornament:'corner',
        accentColor:'#ac864d',fields:[{type:'meter',label:'Trust',value:45,min:0,max:100}]}),
      plan('regex',{scriptName:'Signal',findRegex:'/bell/g',replaceString:'chime'}),
      plan('quick',{name:'Crew',replies:[{label:'Call',message:'Raise the signal.'}]}),
    ];
    await TAStudioDrafts.keep(plans[0]);await TAStudioDrafts.keep(plans[1]);
    sessionStorage.setItem('realmweave-studio.v2',JSON.stringify({mode:'create',creationBatchId:0,...inputs,plans}));
  });
  await open('studio');
  assert.equal(await run(()=>!!globalThis.nijanDesktop),false);
  assert.equal(await run(()=>document.querySelectorAll('[data-create-module]').length),5);
  const exportDraft='[data-st-pack="0"]';
  assertKit(await pack(exportDraft,'studio-pack'));
  assert.deepEqual(await run(()=>[TAUI.state.lib.characters.length,TAUI.state.lib.worldBooks.length,
    TAUI.state.lib.regexScripts.length,TAUI.state.lib.quickReplySets.length,TAStudioDrafts.pending().length]),[0,0,1,0,2]);
  const cardId=await run(()=>document.querySelector('[data-create-module=character]').dataset.plan);
  await click('[data-create-module=character] [data-apply-one]');
  await wait(()=>TAUI.state.lib.characters.length===1 && TAStudioDrafts.pending().length===1,'one adopted card');
  assertKit(await pack(exportDraft));
  assert.equal(await run(()=>TAUI.state.lib.characters[0].first_mes),'Hello!','mixed export binds only the copy');
  const worldId=await run(()=>document.querySelector('[data-create-module=world]').dataset.plan);
  await click('[data-adopt-bundle="0"]');
  await wait(()=>!!document.querySelector('.bundle-result [data-st-pack]'),'adopted batch export');
  await run(async()=>{
    const lib=structuredClone(TAUI.state.lib);
    lib.characters[0].description='Revised after adoption.';
    await TAUI.commitLibrary(lib);
  });
  await open('studio');
  for(const id of [worldId,cardId]){
    await click('[data-discard="'+id+'"]');
    await wait(id=>!document.querySelector('[data-plan="'+id+'"]'),'closed adopted preview',id);
  }
  const adopted=await pack('.bundle-result [data-st-pack]');
  assertKit(adopted);
  assert.equal(cardOf(adopted).description,'Revised after adoption.');

  await run(async()=>{
    const lib=TAStore.emptyLibrary(),source={characterId:'0'};
    const canvas=document.createElement('canvas');canvas.width=canvas.height=2;
    const dataUrl=canvas.toDataURL();
    lib.assets=[{id:0,kind:'expression',name:'calm.png',mime:'image/png',dataUrl}];
    lib.stickerPacks=[{id:0,name:'Sea',stickers:[{name:'joy.png',dataUrl}]}];
    lib.characters=[{...TACharacterEditor.create(),id:0,name:'Mara',description:'A guide.',embeddedBookId:'0',
      expressionAssetIds:['0'],stickerPackId:'0',stMetadata:{extensions:{vendor:{keep:0}}}}];
    lib.worldBooks=[{id:0,name:'Pier',entries:[{id:0,keys:['bell'],comment:'Bell',content:'Ring twice.',stUid:0}]}];
    lib.promptPresets=[{id:0,name:'Beacon',workSource:source,stOrderCharacterId:0,
      blocks:[{id:0,name:'Signal',role:'system',kind:'system',enabled:true,content:'Write briefly.'}]}];
    lib.promptPresets.push({id:2,name:'Book style',workSource:{bookId:0},blocks:[{id:0,content:'Book instructions.'}]});
    lib.regexScripts=[{id:0,scriptName:'Watch',findRegex:'dawn',replaceString:'morning',placement:[2],workSource:source},
      {id:1,scriptName:'Unrelated',findRegex:'other',placement:[2]},
      {id:2,scriptName:'Book filter',findRegex:'hook',placement:[2],workSource:{bookId:'0'}}];
    lib.quickReplySets=[{id:0,name:'Guide',workSource:source,replies:[{id:0,label:'Call',message:'Ring twice.'}]},
      {id:1,name:'Other',replies:[{id:1,label:'Continue',message:'Sail.'}]}];
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);
  });
  await open('characters');await click('[data-act=view-edit]');await click('#st-bundle > summary');
  const characterPack='#st-bundle [data-st-pack]';
  const card=await pack(characterPack,'character-pack');
  assert.equal(card.character.name,'Mara');
  assert.deepEqual(cardOf(card).extensions.vendor,{keep:0});
  assert.equal(cardOf(card).character_book.entries[0].content,'Ring twice.');
  assert.deepEqual(card.expressions.map(row=>[row.character,row.name,row.mime]).sort(),[['Mara','calm.png','image/png'],['Mara','joy.png','image/png']]);
  assert.deepEqual(card.worldBooks.map(b=>b.name),['Pier']);
  assert.deepEqual(card.regexScripts.map(s=>s.id),[0,2]);
  assert.deepEqual(card.quickReplySets.map(q=>q.name),['Guide']);
  assert.deepEqual(card.promptPresets.map(p=>[p.name,p.stOrderCharacterId]),[['Beacon',0],['Book style',undefined]]);
  // The same checked selection must reach the JSON download without changing
  // the saved library. Both settings groups are opt-in, including for old packs.
  for(const key of ['expressionConfig','quickReplyBindings'])assert.equal(Object.hasOwn(card,key),false);
  const bundleControl=key=>'#st-bundle [data-'+key+']';
  assert.ok(await run(q=>document.querySelector(q).textContent.includes('calm') &&
    !document.querySelector(q).textContent.includes('joy'),bundleControl('custom-labels')));
  await click(bundleControl('sync-expressions'));
  await click(bundleControl('bind-quick-replies'));
  const initial=await pack(characterPack);
  assert.deepEqual(initial.expressionConfig,{customLabels:['calm'],folderOverride:'Mara'});
  assert.deepEqual(initial.quickReplyBindings,{enableExtension:true,sets:['Guide']});
  const selectOption=(key,value)=>run((q,value)=>{
    const select=document.querySelector(q);
    select.value=value;
    if(select.value!==value)throw Error('Missing option '+value);
    select.dispatchEvent(new Event('change',{bubbles:true}));
  },bundleControl(key),value);
  await selectOption('fallback-expression','calm');
  await selectOption('filter-available','false');
  await click(bundleControl('qr')+'[value="1"]');
  await input(bundleControl('bundle-name'),'Mara voyage');
  const configured=await pack(characterPack,'expression-config');
  assert.deepEqual(configured.expressionConfig,{customLabels:['calm'],folderOverride:'Mara voyage',
    fallbackExpression:'calm',filterAvailable:false});
  assert.deepEqual(configured.quickReplyBindings,{enableExtension:true,sets:['Guide','Other']});
  assert.ok(configured.expressions.every(row=>row.character==='Mara voyage'));
  assert.deepEqual(configured.quickReplySets.map(row=>row.name),['Guide','Other']);
  await click(bundleControl('expression'));
  const justStandard=await pack(characterPack);
  assert.equal(justStandard.expressionConfig.customLabels?.length ?? 0,0);
  assert.equal(Object.hasOwn(justStandard.expressionConfig,'fallbackExpression'),false);
  await click(bundleControl('expression'));
  await input(bundleControl('bundle-name'),'Mara');
  await click(bundleControl('qr')+'[value="1"]');
  await click(bundleControl('sync-expressions'));
  await click(bundleControl('bind-quick-replies'));
  const attach=value=>run(async value=>{
    const select=document.querySelector('#attach-book');
    select.value=value;
    select.dispatchEvent(new Event('change',{bubbles:true}));
    await TAUI.flush();
    return ['regex','preset'].map(key=>document.querySelector('[data-bundle-'+key+'][value="2"]').checked);
  },value);
  assert.deepEqual(await attach(''),[false,false]);
  assert.deepEqual(await attach('0'),[true,true]);
  await click('[data-bundle-regex][value="2"]');
  assert.deepEqual(await attach(''),[false,false]);
  assert.deepEqual(await attach('0'),[false,true],'keep a manual opt-out when changing books');
  await click('[data-bundle-preset][value="2"]');
  for(const key of ['pack','world-file','bundle-regex','bundle-preset','qr'])await click('#st-bundle [data-'+key+']');
  const filtered=await pack(characterPack);
  assert.deepEqual(filtered.expressions.map(row=>row.name),['calm.png']);
  assert.equal(cardOf(filtered).character_book.entries[0].content,'Ring twice.');
  for(const name of ['worldBooks','regexScripts','quickReplySets','promptPresets'])assert.equal(filtered[name]?.length ?? 0,0);

  // A pack created on the world-book page follows that book into the bundle.
  // Sharing the same book must not select another character's display rule.
  await run(async()=>{
    const lib=structuredClone(TAUI.state.lib);
    const dataUrl=TAStore.byId(lib.assets,'0').dataUrl;
    const pack={id:7,name:'Harbor gestures',mode:'both',stickers:[{name:'salute.png',dataUrl}]};
    lib.stickerPacks.push(pack);
    TAStore.byId(lib.worldBooks,'0').stickerPackId='7';
    const {tags,...rule}=TAWorkEditorTools.stickerRule('Mara',pack.stickers);
    for(const characterId of ['0','guest'])lib.regexScripts.push({...rule,id:'quilvori-sticker-'+characterId,
      scriptName:'Salute '+characterId,workSource:{characterId,bookId:'0',stickerPackId:'7'}});
    await TAUI.commitLibrary(lib);
  });
  await open('characters');await click('[data-act=view-edit]');await click('#st-bundle > summary');
  const bookPack=bundleControl('pack')+'[value="7"]';
  const selectedBookPack=()=>run(q=>document.querySelector(q).checked,bookPack);
  assert.equal(await selectedBookPack(),true);
  const linked=await pack(characterPack);
  assert.ok(linked.expressions.some(row=>row.name==='salute.png'));
  assert.deepEqual(linked.regexScripts.filter(row=>row.scriptName.startsWith('Salute')).map(row=>row.scriptName),['Salute 0']);
  await attach('');assert.equal(await selectedBookPack(),false);
  await attach('0');assert.equal(await selectedBookPack(),true);
  await click(bookPack);
  await attach('');await attach('0');assert.equal(await selectedBookPack(),false);
  assert.equal((await pack(characterPack)).regexScripts.some(row=>row.scriptName.startsWith('Salute')),false);

  await run(()=>TAI18n.save({lang:'en'}));
  await open('prompts');await run(()=>TAUI.openAddress('prompts.html?tab=legacy'));
  await input('#blocks textarea','An edited prompt.');await run(()=>TAUI.flush());
  const prompt=(await pack()).promptPresets[0];
  assert.equal(prompt.stOrderCharacterId,0);
  assert.equal(prompt.blocks[0].content,'An edited prompt.');
  assert.equal(prompt.data.prompts.filter(row=>row.marker===true).length,9);
  assert.equal(prompt.data.prompts.find(row=>row.identifier==='0').content,'An edited prompt.');
  await open('regex');assert.deepEqual((await pack()).regexScripts.map(s=>[s.id,s.findRegex]),[[0,'dawn']]);
  await open('quick');assert.deepEqual((await pack()).quickReplySets.map(q=>[q.name,q.qrList[0].message]),[['Guide','Ring twice.']]);

  await open('sections');
  for(const key of ['style','bond','format'])await click('[data-sec='+key+']');
  await run(async()=>{
    await TAUI.flush();
    const lib=structuredClone(TAUI.state.lib);
    TAStore.byId(lib.promptPresets,'preset_sections').blocks.find(b=>b.id==='sec_style').content='Edited style.';
    await TAUI.commitLibrary(lib);TAUI.renderStage();
  });
  await click('.section-transfer > summary');
  const sections=await pack('.section-transfer [data-st-pack]');
  assert.deepEqual(sections.regexScripts.map(s=>s.id),['sec_format_rx']);
  assert.deepEqual(sections.quickReplySets.map(q=>q.name),['Output format']);
  assert.ok(sections.quickReplySets[0].qrList.length);
  assert.deepEqual(sections.worldBooks.map(w=>w.name),['Quilvori sections']);
  assert.ok(Object.keys(sections.worldBooks[0].data.entries).length);
  const [preset]=sections.promptPresets;
  assert.ok(!preset.disabledIdentifiers.includes('sec_pov'),'a never-synced POV must not disable an existing native slot');
  assert.equal(preset.blocks.find(b=>b.id==='sec_style').content,'Edited style.');
  assert.equal(preset.data.prompts.filter(row=>row.marker===true).length,9);
  // N01: hold the desktop response open and deliver an unconfirmed result.
  const pending=await run(()=>{
    document.querySelector('#export-slip').replaceChildren();
    window.nijanDesktop={waitForBundleDownload:url=>new Promise(resolve=>{
      window.finishDownload=resolve;window.requestedURL=url;
    })};
    document.addEventListener('click',function prevent(event){
      if(!event.target.closest('a[download]'))return;
      event.preventDefault();document.removeEventListener('click',prevent,true);
    },true);
    const before=sessionStorage.getItem(TASystemMessages.key);
    document.querySelector('.section-transfer [data-st-pack]').click();
    return {waiting:window.requestedURL?.startsWith('blob:'),unchanged:before===sessionStorage.getItem(TASystemMessages.key),
      empty:!document.querySelector('#export-slip').textContent};
  });
  assert.deepEqual(pending,{waiting:true,unchanged:true,empty:true});
  const rejected=await run(async()=>{
    const before=JSON.parse(sessionStorage.getItem(TASystemMessages.key)).map(row=>row.id);
    window.finishDownload('unconfirmed');
    await new Promise(resolve=>setTimeout(resolve,0));
    const added=JSON.parse(sessionStorage.getItem(TASystemMessages.key)).filter(row=>!before.includes(row.id));
    return {rows:added.map(row=>[row.severity,row.summary.includes(TAUI.t('未能确认酒馆资源包下载完成，请检查下载记录。'))]),
      empty:!document.querySelector('#export-slip').textContent};
  });
  assert.deepEqual(rejected,{rows:[['error',true]],empty:true});
  // N05: capture the final text supplied to copyText without touching the clipboard.
  const details=await run(()=>{
    const paths=Array.from({length:10},(_,i)=>'service/'+i+'/'+'localmodel'.repeat(5));
    const row=TASystemMessagePanel.toast('Connected','Model','success',{category:'ai',event:'模型连接成功',
      models:[...paths,'api-key: private-fixture'],model:paths[0],detail:'Selected · '+paths[0]});
    const original=TAUI.copyText;
    let copied='';
    try {
      TAUI.copyText=text=>{copied=text;};
      TASystemMessagePanel.open(row.id);
      const expanded=document.querySelector('[data-message-card][data-expanded=true]');
      expanded.querySelector('[data-copy-message]').click();
      return {list:copied.includes(paths.join('\n')),detail:copied.includes(row.detail),safe:!copied.includes('private-fixture'),
        untranslated:expanded.querySelector('[data-message-models]').hasAttribute('data-no-translate')};
    } finally { TAUI.copyText=original; document.querySelector('[data-messages-close]').click(); }
  });
  assert.deepEqual(details,{list:true,detail:true,safe:true,untranslated:true});
  api.detach();
  assert.deepEqual(external,[]);assert.deepEqual(csp,[]);
  console.log('Single-file ST packs: pending, mixed and adopted AI kits, checked card resources, prompts, regex, quick replies and sections. 430/1280 px, external requests: 0, CSP errors: 0.');
});
