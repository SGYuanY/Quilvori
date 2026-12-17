'use strict';
const assert=require('node:assert/strict');
const http=require('node:http');
const {once}=require('node:events');
const suite=require('./desktop-fixture.cjs');
const {poll,waitForWorkbench}=require('./desktop-readiness.cjs');
const frameStyles=require('./status-frame-styles.cjs');
require('../js/png.js');

suite('v180-creation-bundle',async({win,open,run,click,input,wait,download})=>{
  const requests=[],outside=[],csp=[];
  const server=http.createServer(async(req,res)=>{
    res.setHeader('Access-Control-Allow-Origin','*');
    res.setHeader('Access-Control-Allow-Headers','Content-Type,Authorization');
    res.setHeader('Access-Control-Allow-Methods','POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Private-Network','true');
    if(req.method==='OPTIONS'){res.writeHead(204);res.end();return;}
    const chunks=[];for await(const chunk of req)chunks.push(chunk);
    const body=JSON.parse(Buffer.concat(chunks).toString());
    requests.push({res,input:JSON.parse(body.messages.at(-1).content)});
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port,secret='fixture-status-secret';
  win.webContents.session.webRequest.onBeforeRequest((request,done)=>{
    const external=/^(https?|wss?|ftp):/i.test(request.url) && new URL(request.url).origin!==origin;
    if(external)outside.push(request.url);done({cancel:external});
  });
  win.webContents.on('console-message',({message})=>{if(/content security policy|violates.*directive/i.test(message))csp.push(message);});
  const api=win.webContents.debugger,{media,styles,detachFrame}=frameStyles(api);
  const select=(s,v)=>run((selector,value)=>{const el=document.querySelector(selector);el.value=value;el.dispatchEvent(new Event('change',{bubbles:true}));},s,v);
  const frame='iframe[sandbox=""][referrerpolicy="no-referrer"]';
  const draft=kind=>'[data-create-module="'+kind+'"] ';
  const guide='[data-starter-guide]';
  const kit=['character','world','status','regex','quick'];
  const spec={status:{title:'Tide watch',tagName:'tides',theme:'scroll',motion:'shimmer',layout:'single',ornament:'corner',
    accentColor:'#ac864d',fields:[{type:'meter',label:'Trust',value:45,min:0,max:100}]}};
  const revision=structuredClone(spec);Object.assign(revision.status,{theme:'cyber',layout:'double',motion:'breathe'});
  revision.status.fields.push({type:'fold',label:'Inventory',value:'Compass'});
  let received=0;
  async function next(){
    await poll(()=>requests.length>received,'loopback request '+(received+1));
    return requests[received++];
  }
  function answer(request,output){
    request.res.writeHead(200,{'Content-Type':'application/json'});
    request.res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{content:typeof output==='string'?output:JSON.stringify(output)}}]}));
  }
  async function animated(selector,name){
    await media('no-preference');
    await poll(async()=>{
      const css=await styles(selector),rule=css.keyframes?.find(r=>r.name===name);
      return css.name===name && css.playState==='running' && rule?.steps.includes('0%') && rule.steps.includes('100%');
    },'matched sandbox keyframes '+name);
  }
  async function appearance(selector){
    const result=await run(selector=>{
      const theme=TAUI.ensureTheme(),vars={...theme.vars},original=theme.useRoomPalette;
      try{
        theme.useRoomPalette=false;
        return [['#25232b','#f7eeee'],['#f8f4ed','#272031']].map(([paper,ink])=>{
          Object.assign(theme.vars,{paper,ink});TAUI.applyTheme();
          const el=document.querySelector(selector),style=getComputedStyle(el);
          return {ink:style.color,widths:[document.documentElement,document.querySelector('#stage'),el].map(n=>[n.clientWidth,n.scrollWidth]),
            overflow:[...document.querySelectorAll('#stage *')].filter(n=>n.getBoundingClientRect().right>innerWidth+1).slice(0,12).map(n=>[n.tagName,n.className])};
        });
      }finally{theme.vars=vars;theme.useRoomPalette=original;TAUI.applyTheme();}
    },selector);
    assert.notEqual(result[0].ink,result[1].ink,selector+' follows theme ink');
    assert.ok(result.every(row=>row.widths.every(([client,scroll])=>client>0 && scroll<=client+1)),'430px '+selector+' fits '+JSON.stringify(result));
  }
  const library=()=>run(()=>JSON.stringify(TAUI.state.lib));
  async function reload(){
    // The theme preview can queue a save. An unfinished write blocks navigation.
    await wait(()=>TAUI.state.save==='saved','library saved before reload');
    const loaded=once(win.webContents,'did-finish-load',{signal:AbortSignal.timeout(30000)});
    win.webContents.reload();
    await loaded;
    await waitForWorkbench(run,'index');
  }
  try{
    await open('index');api.attach('1.3');await media('no-preference');
    await api.sendCommand('Emulation.setDeviceMetricsOverride',{width:430,height:850,deviceScaleFactor:1,mobile:false});
    await run(async()=>{
      const lib=TAStore.emptyLibrary();
      lib.characters=[{...TACharacterEditor.create(),id:0,name:'Beacon',description:'Tide keeper.',personality:'Quiet.',scenario:'At sea.',
        stMetadata:{extensions:{untouched:{zero:0}}}}];
      await TAUI.commitLibrary(lib,[],true);TAI18n.save({lang:'en',motion:'full'});TAUI.go('home');
    });
    assert.equal(await run(()=>document.querySelector('[data-app-version]').textContent),'v1.12.0');
    await appearance(guide);await click(guide+' summary');
    await wait(()=>JSON.parse(localStorage.getItem('nijan-ui')).hideStarterGuide===true,'collapsed preference');
    await reload();await wait(()=>document.querySelector('[data-starter-guide]')?.open===false,'collapsed after reload');
    await click(guide+' summary');await wait(()=>JSON.parse(localStorage.getItem('nijan-ui')).hideStarterGuide===false,'expanded preference');
    await reload();await wait(()=>document.querySelector('[data-starter-guide]')?.open===true,'expanded after reload');
    await click(guide+' [href*="lore-extractor"]');await wait(()=>!!document.querySelector('dialog.extract-dialog[open]'),'extractor shortcut');
    await click('[data-x=close]');await run(()=>TAUI.go('home'));
    await click(guide+' [href*="publish-kit"]');await wait(()=>!!document.querySelector('dialog.publish-kit[open],dialog.publish-kit-dialog[open]'),'publish shortcut');
    await run(()=>document.querySelector('dialog[open]').close());await run(()=>TAUI.go('home'));
    await click(guide+' [href*="status-builder"]');await wait(()=>!!document.querySelector('[data-sb-title]'),'builder shortcut');
    await click('[data-sb-settings]');
    assert.equal(await run(()=>document.querySelector('[data-settings-version]').textContent),'Quilvori v1.12.0');
    await click('#set-close');
    await run(async(base,key)=>{
      await NIJANModel.ready;NIJANModel.save({baseUrl:base+'/v1',model:'loopback',key,protocol:'chat'});await NIJANModel.flushCredentials();
    },origin,secret);
    await select('[data-sb-ai-card]','0');assert.equal(await run(()=>document.querySelector('[data-sb-card]').value),'0');
    await input('[data-sb-brief]','A gold scroll showing trust.');await click('[data-sb-auto]');
    const automatic=await next();
    assert.deepEqual(automatic.input.card,{name:'Beacon',description:'Tide keeper.',personality:'Quiet.',scenario:'At sea.'});
    assert.ok(automatic.input.currentDraft.fields.length);assert.match(automatic.input.brief,/gold scroll/);
    answer(automatic,spec);await wait(()=>document.querySelector('[data-sb-title]').value==='Tide watch','generated spec in the editor');
    await animated(frame+'[data-sb-frame]','qv-shimmer');
    await input('[data-sb-brief]','Add inventory and use two columns.');await click('[data-sb-design]');
    const follow=await next();assert.deepEqual(follow.input.currentDraft,spec.status);answer(follow,revision);
    await wait(()=>document.querySelector('[data-sb-layout]').value==='double','second design');
    await animated('[data-sb-frame]','qv-breathe');await appearance('.sb-ai');
    await input('[data-sb-brief]','Try a revision');await click('[data-sb-design]');
    const invalid=await next();answer(invalid,'prefix '+JSON.stringify(spec));
    await wait(()=>document.querySelector('[data-sb-stop]').hidden,'strict parse rejection');
    assert.equal(await run(()=>NIJANModel.history().at(-1).status),'error');
    assert.equal(await run(()=>document.querySelector('[data-sb-theme]').value),'cyber');
    await click('[data-sb-design]');await next();await click('[data-sb-stop]');
    await wait(()=>NIJANModel.history().at(-1).status==='cancelled','cancellation');
    await input('[data-sb-brief]','Test the scope log');await click('[data-sb-design]');
    const logged=await next(),echo=structuredClone(revision);echo.status.fields[1].value=secret;answer(logged,echo);
    await wait(()=>NIJANModel.history().at(-1).status==='validated','redacted record');
    assert.ok(await run(key=>{const record=NIJANModel.history().at(-1);return record.scope.includes('Beacon') && !JSON.stringify(record).includes(key);},secret));
    await click('[data-sb-tour-open]');
    for(let i=1;i<=4;i++){
      assert.ok(await run(i=>!document.querySelector('[data-sb-tour]').hidden &&
        document.querySelector('[data-sb-tour-step]').textContent===TAUI.t('statusAI.step',{step:i}) &&
        !!document.querySelector('.sb-tour-target'),i));
      if(i===2){await click('[data-sb-tour-prev]');await click('[data-sb-tour-next]');}
      if(i===4)assert.equal(await run(()=>document.querySelectorAll('[data-sb-tour-import] li').length),2);
      await click('[data-sb-tour-next]');
    }
    await click('[data-sb-tour-open]');await click('[data-sb-tour-next]');
    await run(()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));
    assert.ok(await run(()=>document.querySelector('[data-sb-tour]').hidden && document.activeElement.hasAttribute('data-sb-tour-open') && !document.querySelector('.sb-tour-target')));
    await click('[data-sb-tour-open]');await click('[data-sb-tour-skip]');
    await click('[data-sb-apply]');await wait(()=>TAStore.byId(TAUI.state.lib.characters,'0').stMetadata.extensions.regex_scripts?.length===1,'card-embedded workshop result');
    const localId=await run(()=>TAUI.state.lib.regexScripts[0].id);
    await input('[data-sb-brief]','Change the fold to Cargo');await click('[data-sb-design]');
    const again=structuredClone(revision);again.status.fields[1].label='Cargo';answer(await next(),again);
    await wait(()=>document.querySelector('[data-sb-stop]').hidden && document.querySelector('[data-sb-embed]').checked,'revised saved bar');
    await click('[data-sb-apply]');
    await wait(()=>TAStore.byId(TAUI.state.lib.characters,0).first_mes.includes('Cargo:'),'reapply revised format');
    assert.deepEqual(await run(()=>{const lib=TAUI.state.lib,card=TAStore.byId(lib.characters,0);
      return [lib.regexScripts.map(s=>s.id),card.stMetadata.extensions.regex_scripts.map(s=>s.id),
        card.first_mes.split('<tides>').length-1,card.post_history_instructions.split('<tides>').length-1,card.stMetadata.extensions.untouched];
    }),[[localId],[localId],1,1,{zero:0}]);
    await detachFrame();await run(()=>TAUI.go('home'));await click(guide+' [href*="create-kit"]');
    await wait(()=>!!document.querySelector('.mode-create [data-complete-kit]'),'creation shortcut');
    await click('[data-module=backup]');await click('[data-module=status]');await click('[data-complete-kit]');
    assert.deepEqual(await run(()=>[...document.querySelectorAll('[data-module]:checked')].map(e=>e.dataset.module)),kit);
    const before=await library();
    const character={character:{name:'Aster',description:'Maps the coast.',first_mes:'Hello!',post_history_instructions:'Remember the tide.'}};
    const world={world:{name:'Harbor',entries:[{comment:'Towers',keys:['tower'],content:'Signal at dusk.'}]}};
    const regex={regex:{scriptName:'Signal',findRegex:'/bell/g',replaceString:'chime'}},quick={quick:{name:'Crew',replies:[{label:'Call',message:'Raise the signal.'}]}};
    await input('#ai-brief','Design a coastal keeper and a playable kit.');await click('#ai-create');
    answer(await next(),character);answer(await next(),world);
    const design=await next();assert.deepEqual(design.input.created.character,character.character);assert.equal(design.input.created.world.entries[0].content,'Signal at dusk.');
    answer(design,spec);answer(await next(),regex);answer(await next(),quick);
    await wait(()=>!NIJANStudio.running() && document.querySelectorAll('[data-create-module]').length===5,'five reviewed drafts');
    assert.equal(await library(),before);
    await animated('[data-draft-status]','qv-shimmer');
    assert.ok(await run(s=>!!document.querySelector(s),draft('status')+frame));
    await run(()=>TAI18n.save({motion:'gentle'}));await poll(async()=>(await styles('[data-draft-status]')).duration==='12s','gentle draft motion');
    await run(()=>TAI18n.save({motion:'off'}));await poll(async()=>(await styles('[data-draft-status]')).name==='none','static draft');
    await run(()=>TAI18n.save({motion:'full'}));await media('reduce');
    await poll(async()=>(await styles('[data-draft-status]')).name==='none','system reduced motion in draft');
    await media('no-preference');
    await wait(()=>document.querySelector('[data-draft-trial]')?.textContent==='chime','automatic Worker sample');
    await click(draft('regex')+'[data-edit-draft]');await input(draft('regex')+'[data-inline-field=replaceString]','ring');
    await wait(()=>document.querySelector('[data-draft-trial]').textContent==='ring','live Worker refinement');
    await click(draft('regex')+'[data-save-inline-draft]');
    await click(draft('character')+'[data-lock-plan]');await wait(()=>document.querySelector('[data-create-module=character]')?.dataset.locked==='true','durable character lock');
    await click(draft('status')+'[data-rerun-module]');await input(draft('status')+'[data-rerun-instruction]','Use cyber neon.');
    await click(draft('status')+'[data-start-module-rerun]');
    const rerun=await next();assert.equal(rerun.input.instruction,'Use cyber neon.');
    assert.deepEqual(rerun.input.created.character,character.character);assert.equal(rerun.input.currentDraft.title,'Tide watch');answer(rerun,revision);
    await wait(()=>!NIJANStudio.running() && !!document.querySelector('[data-create-module=status] [data-edit-draft]'),'one module rerun');
    await click(draft('status')+'[data-edit-draft]');
    await input(draft('status')+'[data-inline-field=title]','Night log');
    await select(draft('status')+'[data-inline-field=theme]','gothic');
    await select(draft('status')+'[data-inline-field=motion]','shimmer');
    await input(draft('status')+'[data-inline-field=label]','Trust at sea');
    await animated('[data-draft-status]','qv-shimmer');
    assert.ok(await run(()=>document.querySelector('[data-draft-status]').srcdoc.includes('Night log')));
    await click(draft('status')+'[data-save-inline-draft]');
    await wait(()=>document.querySelector('[data-create-module=status] [data-inline-draft-editor]')?.hidden,'saved status draft');
    await appearance('.draft-live-preview');
    // A fresh durable world revision makes the studio's older preview stale.
    // The other draft removal, snapshots and library write must abort with it.
    const pendingCardId=await run(async()=>{
      const rows=TAStudioDrafts.pending(),card=rows.find(r=>r.plan.task==='create:character').plan;
      const world=structuredClone(rows.find(r=>r.plan.task==='create:world').plan);
      await TAStudioDrafts.keep(world,true);
      return card.operations[0].value.id;
    });
    await click('[data-adopt-bundle]');
    await wait(()=>[...document.querySelectorAll('#toast,.toast')].some(el=>el.textContent.includes(TAUI.t('草稿已在另一窗口更新，请重新打开。'))),'atomic rejection of stale peer');
    assert.equal(await library(),before);
    assert.deepEqual(await run(async id=>[TAStudioDrafts.pending().length,(await TAHistory.list('characters',id)).length],pendingCardId),[2,0]);
    await run(()=>{NIJANStudio.refreshSavedDrafts();TAUI.renderStage();});await click('[data-adopt-bundle]');
    await wait(()=>!!document.querySelector('[data-bundle-png]'),'atomic kit adoption');
    const saved=await run(async()=>{
      const lib=TAUI.state.lib,c=lib.characters.find(c=>c.name==='Aster'),b=TAStore.byId(lib.worldBooks,c.embeddedBookId);
      return {card:c,book:b,scripts:lib.regexScripts,quick:lib.quickReplySets.at(-1),history:(await TAHistory.list('characters',c.id))[0],drafts:TAStudioDrafts.pending().length};
    });
    assert.equal(saved.drafts,0);assert.equal(saved.book.name,'Harbor');assert.equal(saved.card.avatarAssetId,null);
    assert.equal(saved.history.value.first_mes,'Hello!');assert.ok(saved.history.operationChanges.some(c=>c.path==='first_mes'));
    assert.equal(saved.quick.workSource.characterId,saved.card.id);assert.equal(saved.quick.workSource.bookId,saved.book.id);
    const committed=await library(),png=await download('[data-bundle-png]');
    const data=JSON.parse(TAPng.readChara(png.bytes)).data;
    assert.equal(png.filename,'Aster.png');assert.equal(data.character_book.entries[0].content,'Signal at dusk.');
    assert.equal(data.first_mes,saved.card.first_mes);assert.match(data.first_mes,/Trust at sea/);
    assert.match(data.post_history_instructions,/<tides>/);
    assert.deepEqual(data.extensions.regex_scripts.map(s=>s.scriptName),['Night log','Signal']);
    assert.equal(data.extensions.regex_scripts[1].replaceString,'ring');
    for(const script of data.extensions.regex_scripts)assert.ok(saved.scripts.some(s=>s.id===script.id && s.findRegex===script.findRegex));
    assert.equal(await library(),committed);
    await click('[data-bundle-open]');await wait(()=>TAUI.state.route==='characters' && TAUI.state.sel.character===TAUI.state.lib.characters.find(c=>c.name==='Aster').id,'open finished card');
    await run(()=>TAUI.go('studio'));await click('[data-bundle-workshop]');await wait(()=>document.querySelector('[data-sb-title]')?.value==='Night log','continue with the adopted spec');
    await run(()=>TAUI.go('studio'));await reload();await wait(()=>!!document.querySelector('[data-bundle-png]'),'undo receipt after reload');
    await click('#ai-undo');await wait(()=>document.querySelectorAll('[data-create-module]').length===5 && TAStudioDrafts.pending().length===2,'restore all pending drafts');
    const restored=JSON.parse(await library()),baseline=JSON.parse(before);
    // Every durable library write advances its save timestamp, including an undo.
    assert.ok(Date.parse(restored.meta.updatedAt)>=Date.parse(baseline.meta.updatedAt));
    assert.deepEqual(restored,{...baseline,meta:{...baseline.meta,updatedAt:restored.meta.updatedAt}});
    assert.equal(await run(()=>document.querySelector('[data-create-module=character]').dataset.locked),'true');
    assert.ok(await run(()=>document.querySelector('[data-draft-status]').srcdoc.includes('Night log') && !document.querySelector('[data-bundle-png]')));
    // A08. Adopt the character alone, then install a different workshop bar
    // before accepting its remaining companions. No action may silently stack them.
    await click(draft('character')+'[data-apply-one]');
    await wait(()=>TAUI.state.lib.characters.some(c=>c.name==='Aster') && TAStudioDrafts.pending().length===1,'standalone character adoption');
    await run(()=>TAUI.openAddress(TAStatusBuilderPanel.address(TAUI.state.lib.characters.find(c=>c.name==='Aster').id)));
    await wait(()=>!!document.querySelector('[data-sb-live-preset=romance]'),'workshop on adopted character');
    await click('[data-sb-live-preset=romance]');await input('[data-sb-tag]','legacy');
    for(const q of ['[data-sb-choice=rule]','[data-sb-choice=greeting]','[data-sb-choice=script]','[data-sb-embed]'])
      if(!await run(q=>document.querySelector(q).checked,q))await click(q);
    await click('[data-sb-apply]');
    await wait(()=>TAUI.state.lib.characters.find(c=>c.name==='Aster')?.statusBar?.spec.tagName==='legacy' &&
      !document.querySelector('[data-status-builder]').inert && TAUI.state.save==='saved','first installation on its own');
    const installed=JSON.parse(await library()),prior=installed.characters.find(c=>c.name==='Aster');
    assert.match(prior.first_mes,/<legacy>/);assert.match(prior.post_history_instructions,/<legacy>/);
    assert.equal(prior.stMetadata.extensions.regex_scripts.length,1);
    await run(()=>TAUI.go('studio'));
    const ask=async action=>{
      await click('[data-adopt-bundle]');
      await wait(()=>!!document.querySelector('#modal-root [data-act=migrate]'),'explicit status migration choice');
      await click('#modal-root [data-act='+action+']');
      await wait(()=>!document.querySelector('#modal-root.show'),'choice closed');
    };
    await ask('cancel');
    assert.deepEqual(JSON.parse(await library()),installed,'cancel leaves the entire library intact');
    await ask('migrate');
    await wait(()=>!!document.querySelector('[data-bundle-png]') && TAUI.state.save==='saved','adopt with migration');
    const migrated=await run(async id=>{
      const lib=(await TALibraryDB.workingState(true)).library,card=TAStore.byId(lib.characters,id);
      const chat=TAPlaytest.createSession({cardId:id,bookId:card.embeddedBookId},card);
      const {modelMessages}=TAPlaytest.buildTurn(TAPlaytest.appendUser(chat,'Call the crew.'),lib);
      return {card,wire:modelMessages.map(m=>m.content).join('\n')};
    },prior.id);
    assert.equal(migrated.card.statusBar.spec.tagName,'tides');
    assert.deepEqual(migrated.card.stMetadata.extensions.regex_scripts.map(s=>s.scriptName),['Night log','Signal']);
    assert.match(migrated.wire,/Trust at sea/);assert.doesNotMatch(migrated.wire,/<legacy>/);
    for(const [field,text] of [['first_mes','Hello!'],['post_history_instructions','Remember the tide.']]){
      assert.ok(migrated.card[field].includes(text));assert.equal(migrated.card[field].split('<tides>').length-1,1);
    }
    await click('#ai-undo');
    await wait(()=>!document.querySelector('[data-bundle-png]') && TAStudioDrafts.pending().length===1,'undo only the migration and its companions');
    assert.deepEqual(await run(async id=>TAStore.byId((await TALibraryDB.workingState(true)).library.characters,id),prior.id),prior);
    assert.deepEqual(JSON.parse(await library()).regexScripts,installed.regexScripts);
    console.log('A08: workshop installation, cancel, confirmed migration, actual playtest messages and durable undo passed.');
    assert.equal(requests.length,received);assert.deepEqual(outside,[]);assert.deepEqual(csp,[]);
    console.log('v1.8 kit: '+received+' loopback requests, live sandbox keyframes, Worker trials, four tour steps, guide shortcuts, snapshots, PNG readback and complete undo. 430px, light/dark, external requests: 0, CSP errors: 0.');
  }finally{
    await detachFrame();if(api.isAttached())api.detach();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
  }
});
