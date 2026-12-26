'use strict';
const assert=require('node:assert/strict');
const http=require('node:http');
const {once}=require('node:events');
const suite=require('./desktop-fixture.cjs');
const {poll}=require('./desktop-readiness.cjs');

suite('editor-copilot',async({win,open,run,wait,click,input,key})=>{
  const requests=[],external=[],csp=[];
  const server=http.createServer(async(req,res)=>{
    res.setHeader('Access-Control-Allow-Origin','*');
    res.setHeader('Access-Control-Allow-Headers','Content-Type,Authorization');
    res.setHeader('Access-Control-Allow-Methods','POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Private-Network','true');
    if(req.method==='OPTIONS'){res.writeHead(204);res.end();return;}
    const chunks=[];for await(const chunk of req)chunks.push(chunk);
    const body=JSON.parse(Buffer.concat(chunks).toString());
    requests.push({res,body,input:JSON.parse(body.messages.at(-1).content)});
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port,secret='copilot-fixture-private-key';
  win.webContents.session.webRequest.onBeforeRequest((r,done)=>{
    const outside=/^(https?|wss?|ftp):/i.test(r.url) && new URL(r.url).origin!==origin;
    if(outside)external.push(r.url);done({cancel:outside});
  });
  win.webContents.on('console-message',({level,message})=>{
    if(level==='error' && /content.security.policy|violates.*directive/i.test(message))csp.push(message);
  });
  const trigger='.toolbar [data-act=editor-copilot]',drawer='[data-copilot-drawer]',scope='[data-copilot-scope]';
  const select=(selector,value)=>run((s,v)=>{const el=document.querySelector(s);el.value=v;
    el.dispatchEvent(new Event('change',{bubbles:true}));},selector,value);
  const action=name=>'[data-copilot-action="'+name+'"]';
  const op=(kind,control)=>'[data-copilot-operation][data-kind="'+kind+'"] [data-copilot-'+control+']';
  const idle=()=>wait(()=>!!document.querySelector('[data-copilot-live][data-running=false]'),'drawer finished');
  const openDrawer=async(selector=trigger)=>{await click(selector);await wait(()=>!!document.querySelector('[data-copilot-drawer]'),'open drawer');};
  async function send(selector){
    const shown=await run(()=>[...document.querySelectorAll('[data-copilot-scope] [data-ref-included-id]')].map(e=>{
      if(!e.hasAttribute('data-no-translate'))throw Error('Missing reference text boundary');
      return [e.dataset.refIncludedId,e.textContent];
    }));
    const n=requests.length;await click(selector);await poll(()=>requests.length>n,'loopback request '+(n+1));
    const r=requests[n],ref=r.input.reference.book;
    assert.deepEqual((ref?.entries || []).map(e=>[String(e.id),e.comment || String(e.id)]),shown);
    assert.deepEqual((ref?.scope.includedEntryIds || []).map(String),shown.map(row=>row[0]));
    assert.ok(JSON.stringify(r.body).length<=350000);
    assert.doesNotMatch(JSON.stringify(r.input),/stExtensions|originalPayload|private-work-extension/);
    return r;
  }
  function reply(r,result){
    r.res.writeHead(200,{'Content-Type':'application/json'});
    r.res.end(JSON.stringify({choices:[{message:{content:JSON.stringify(result)},finish_reason:'stop'}]}));
  }
  const summary=(...suggestions)=>({summary:'Harbor edits',suggestions});
  const cite=(target,id,field,quote)=>({target,id,field,quote});
  const add={kind:'add-entry',entry:{comment:'Tide',content:'Dawn crossings.',keys:['tide']},sources:[cite('book','0','name','Harbor')]};
  const del={kind:'delete-entry',id:'0',reason:'Duplicate schedule.',sources:[cite('entry','0','content','Old table')]};
  const setEntry={kind:'set',target:'entry',id:'1',field:'content',value:'Signal dawn arrivals.',sources:[cite('entry',1,'content','Evening arrivals.')]};
  const safe=value=>{for(const token of [secret,'fixture.bearer','data:image','YWJjZA==','YWJj'.repeat(32)])assert.ok(!value.includes(token),'unredacted task data');};
  const book=()=>run(()=>JSON.stringify(TAStore.byId(TAUI.state.lib.worldBooks,0)));
  try{
    await open('index');
    win.webContents.debugger.attach('1.3');
    await win.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled',{enabled:true});
    await run(async(base,key)=>{
      window.drawerViolations=[];document.addEventListener('securitypolicyviolation',e=>drawerViolations.push(e.effectiveDirective));
      TAI18n.save({lang:'en',motion:'full'});await NIJANModel.ready;
      NIJANModel.save({baseUrl:base+'/v1',model:'loopback-writer',key,protocol:'chat'});await NIJANModel.flushCredentials();
      const lib=TAStore.emptyLibrary();
      lib.worldBooks=[{id:0,name:'Harbor',description:'Harbor notes.',entries:[
        {id:1,comment:'Beacon',content:'Evening arrivals.',keys:['tower']},
        {id:0,comment:'Schedule',content:'Old table',keys:[],originalPayload:{private:'private-work-extension'},stExtensions:{unknown:[0,false]}},
        {id:'pier',comment:'Pier',content:'Timber',keys:[]}]},{id:'empty',name:'New book',description:'',entries:[]}];
      lib.dialogueTests=[{id:'test',bookId:'0',name:'Old route',dialogue:'Test arrival',budget:400,scanDepth:2,recursion:false,
        expectations:[{id:'0',name:'Schedule',active:true}]}];
      await TAUI.commitLibrary(TAStore.verify(lib),[],true);TAUI.go('home');
    },origin,secret);
    assert.equal(await run(()=>document.querySelector('[data-app-version]').textContent),'v1.15.0');
    await click('[data-workspace=settings]');assert.equal(await run(()=>document.querySelector('[data-settings-version]').textContent),'Quilvori v1.15.0');
    await click('#set-close');
    await run(()=>{TAUI.state.sel.book='0';TAUI.state.sel.entry='1';TAUI.go('lore');});
    assert.equal(await run(()=>!!document.querySelector('[data-act=editor-copilot],#lore-ai,[data-open-presets],[data-save-preset]')),false);
    assert.ok(await run(()=>!!document.querySelector('#lore-aux-dock #book-import')));
    await run(()=>{TAUI.state.cardView='edit';TAUI.go('characters');});
    assert.equal(await run(()=>!!document.querySelector('[data-act=editor-copilot],#card-ai,[data-canon-link]')),false);
    await run(()=>TAUI.go('lore'));
    // Keep the legacy drawer tests independent of the retired editor controls.
    await run(()=>{
      const panel=TAEditorCopilotPanel, sync=panel.sync;
      panel.sync=()=>{
        const host=document.querySelector('#stage .ws-editor-heading .row') || document.querySelector('#stage .toolbar');
        if(host && (TAUI.state.route==='lore' || document.querySelector('#char-form')) &&
          !document.querySelector('#stage [data-act=editor-copilot]'))panel.mount(host,true);
        sync();
      };
      panel.sync();
    });
    await openDrawer('[data-act=editor-copilot]');
    assert.ok(await run(()=>document.querySelector('#lore-ai-edit') && document.querySelector('[data-act=ai-edit-entry]') &&
      document.querySelector('[data-ref-card]').textContent===TAUI.t('仅世界书模式')));
    await select('[data-copilot-range]','book');
    await select('[data-ref-book-mode]','selected');await click('[data-ref-entry="0"]');await select('[data-ref-book-mode]','full');
    await wait(()=>{const d=document.querySelector('[data-copilot-drawer]').getBoundingClientRect(),e=document.querySelector('#stage').getBoundingClientRect(),
      top=document.querySelector('#save-pill').getBoundingClientRect();return d.top>=top.bottom-1 && e.right<=d.left+1 && e.width>240;},'editor beside drawer below save capsule');
    const before=await book();
    await input('[data-copilot-instruction]','Align the schedule, add a tide entry and remove the duplicate.');
    const understand=await send(action('clarify'));assert.equal(understand.input.reference.card,null);assert.equal(understand.input.targets[0].id,1);
    understand.res.writeHead(200,{'Content-Type':'text/event-stream'});
    const event=delta=>understand.res.write('data: '+JSON.stringify({choices:[{delta}]})+'\n\n');
    event({reasoning_content:'Checking the tides. '+secret+' Bearer fixture.bearer data:image/png;base64,YWJjZA== '+'YWJj'.repeat(38)});
    await wait(()=>document.querySelector('[data-copilot-thinking][data-no-translate]').textContent.includes('Checking the tides.'),'live reasoning before response');
    safe(await run(()=>document.querySelector('[data-copilot-live]').textContent));
    await click('[data-shell=messages]');
    await wait(()=>document.querySelector('[data-message-card][data-expanded=true] [data-message-text="思考过程"]')?.textContent.includes('Checking the tides.'),'same live reasoning in message center');
    safe(await run(()=>document.querySelector('[data-message-center]').textContent));await click('[data-messages-close]');
    const understanding={understanding:'Keep the harbor consistent.',scopeNote:'Only Harbor.',assumptions:['Keep the beacon.'],questions:[{question:'Which tide?',options:['Dawn','Dusk']}]};
    event({content:JSON.stringify(understanding)});understand.res.end('data: [DONE]\n\n');await idle();
    await click('[data-pair-option]');await input('[data-pair-correction]','Retain the bell.');
    assert.equal(await book(),before);
    const draft=await send('[data-copilot-confirm]');assert.equal(draft.input.clarifications.questions[0].answer,'Dawn');
    assert.equal(draft.input.clarifications.correction,'Retain the bell.');reply(draft,summary(setEntry,add,del));await idle();
    assert.ok(await run(()=>document.querySelector('[data-kind=delete-entry]').textContent.includes(TAUI.t('此条目关联了剧情规则、快捷回复或测试，采用前请核对。'))));
    await click('[data-copilot-apply-checked]');
    await wait(()=>document.querySelector('[data-copilot-undo]') && document.querySelector('#lore-editor [data-field=content]').value==='Signal dawn arrivals.' &&
      [...document.querySelectorAll('.ctx-directory-rows .entry')].some(e=>e.textContent.includes('Tide')),'batch adoption updates editor and directory');
    const snap=await run(async()=>{const rows=await TAHistory.list('worldBooks','0');return [JSON.stringify(rows[0].value),rows[0].operationChanges];});
    assert.equal(snap[0],before);assert.equal(snap[1].length,3);
    await click('[data-copilot-undo]');await wait(()=>document.querySelector('#lore-editor [data-field=content]').value==='Evening arrivals.','batch undo');
    assert.equal(await book(),before);
    await click(op('set','apply'));await wait(()=>document.querySelector('#lore-editor [data-field=content]').value==='Signal dawn arrivals.','individual adoption');
    await click(op('delete-entry','skip'));await input('[data-copilot-followup]','Build on the adopted line.');
    const follow=await send('[data-copilot-refine]');
    assert.equal(follow.input.targets[0].value.content,'Signal dawn arrivals.');
    assert.deepEqual(follow.input.previousProposal.operations.map(o=>o.status),['applied','pending','rejected']);
    reply(follow,summary({...setEntry,value:'Overwrite it.',sources:[cite('entry',1,'content','Signal dawn arrivals.')]}));await idle();
    assert.ok(await run(()=>document.querySelector('[data-copilot-phase]').textContent.includes(TAUI.t('已采用的修改受到保护'))));
    assert.ok(await run(()=>!!document.querySelector('.toast-error[data-message-id] [data-toast-details]')));
    await click('.toast-error[data-message-id] [data-toast-details]');
    await wait(()=>document.querySelector('[data-message-card][data-expanded=true]')?.textContent.includes(TAUI.t('已采用的修改受到保护')) ||
      document.querySelector('[data-message-card][data-expanded=true]')?.textContent.includes('已采用的修改受到保护'),'error deep link');
    await click('[data-messages-close]');
    await click(op('add-entry','apply'));await wait(()=>TAUI.state.lib.worldBooks[0].entries.length===4,'single add');
    const newId=await run(()=>String(TAUI.state.lib.worldBooks[0].entries.at(-1).id));
    await click('.ctx-directory-rows .entry[data-id="'+newId+'"]');
    await wait(()=>document.querySelector('[data-copilot-work]').textContent.includes('Tide'),'switching entries rebinds drawer');
    const stopped=await send(action('clarify'));await click('[data-copilot-stop]');await idle();stopped.res.end();
    assert.equal(await run(()=>NIJANModel.history().at(-1).status),'cancelled');

    const pending=await send(action('revise'));
    await select('#book-select','empty');
    await wait(()=>document.querySelector('[data-copilot-work]').textContent==='New book','new book during request');
    if(!pending.res.destroyed)reply(pending,summary(add));
    const first=await send(action('revise'));assert.equal(first.input.reference.book.entries.length,0);assert.equal(first.input.reference.card,null);
    reply(first,summary({...add,sources:[cite('book','empty','description','')]}));await idle();
    await click(op('add-entry','apply'));await wait(()=>TAStore.byId(TAUI.state.lib.worldBooks,'empty').entries.length===1 &&
      !!document.querySelector('[data-copilot-undo]'),'first entry in an empty book');
    await click('[data-copilot-undo]');await wait(()=>TAStore.byId(TAUI.state.lib.worldBooks,'empty').entries.length===0,'empty book restored');

    await run(async()=>{
      const next=structuredClone(TAUI.state.lib);
      next.characters=[{...TACharacterEditor.create(),id:'other',name:'Other',embeddedBookId:0},
        {...TACharacterEditor.create(),id:0,name:'Pilot',description:'Pilots the ferry.',embeddedBookId:'0'}];
      await TAUI.commitLibrary(next);TAUI.state.sel.character='0';TAUI.state.sel.book='0';TAUI.state.sel.entry='1';TAUI.go('lore');
    });
    await wait(()=>document.querySelector('[data-copilot-peer]')?.value==='0','prefer selected linked card zero');
    const linked=await send(action('clarify'));assert.equal(linked.input.reference.card.id,0);reply(linked,understanding);await idle();
    await select('[data-copilot-peer]','');assert.ok(await run(()=>document.querySelector('[data-ref-card]').textContent===TAUI.t('仅世界书模式')));
    await run(()=>{TAUI.state.cardView='edit';TAUI.go('characters');});
    await wait(()=>document.querySelector('[data-copilot-work]')?.textContent==='Pilot','card editor binding');
    assert.equal(await run(()=>document.querySelector('[data-copilot-peer]').value),'0');
    await select('[data-copilot-peer]','');
    const cardField='#char-form [data-field=description]';
    const cardEdit=quote=>({kind:'set',target:'character',id:'0',field:'description',value:'Pilots the night ferry.',sources:[cite('character',0,'description',quote)]});
    const stale=await send(action('revise'));assert.equal(stale.input.reference.book,null);assert.deepEqual(stale.input.cardFields,['description']);
    await input(cardField,'Handwritten draft');reply(stale,summary(cardEdit('Pilots the ferry.')));await idle();
    assert.ok(await run(()=>document.querySelector('[data-copilot-phase]').textContent===TAUI.t('pair.stale') && !document.querySelector('[data-copilot-apply]')));
    const fresh=await send(action('revise'));reply(fresh,summary(cardEdit('Handwritten draft')));await idle();
    await input(cardField,'Latest handwritten draft');await click(op('set','apply'));
    assert.equal(await run(()=>TAStore.byId(TAUI.state.lib.characters,0).description),'Latest handwritten draft');
    const latest=await send(action('revise'));reply(latest,summary(cardEdit('Latest handwritten draft')));await idle();
    await click(op('set','apply'));await wait(()=>document.querySelector('#char-form [data-field=description]').value==='Pilots the night ferry.','card form refreshed');
    await click('[data-copilot-undo]');await wait(()=>document.querySelector('#char-form [data-field=description]').value==='Latest handwritten draft','card undo refreshed');

    const palettes=await run(()=>{
      const theme=TAUI.ensureTheme(),previous={...theme.vars},room=theme.useRoomPalette;
      try{return [['#25232b','#f7eeee'],['#f8f4ed','#272031']].map(([paper,ink])=>{
        theme.useRoomPalette=false;Object.assign(theme.vars,{paper,ink});TAUI.applyTheme();
        const style=getComputedStyle(document.querySelector('[data-copilot-drawer]'));return [style.backgroundColor,style.color];
      });}finally{theme.vars=previous;theme.useRoomPalette=room;TAUI.applyTheme();}
    });
    assert.deepEqual(palettes,[['rgb(37, 35, 43)','rgb(247, 238, 238)'],['rgb(248, 244, 237)','rgb(39, 32, 49)']]);
    await win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
    const glow=()=>run(()=>{const s=getComputedStyle(document.querySelector('[data-copilot-drawer]'),'::before');return [s.animationName,parseFloat(s.animationDuration),Number(s.opacity)];});
    const full=await glow();await run(()=>TAI18n.save({motion:'gentle'}));const gentle=await glow();
    assert.ok(full[0]!=='none' && full[1]>0 && gentle[1]>full[1] && gentle[2]<full[2]);
    await run(()=>TAI18n.save({motion:'off'}));assert.equal((await glow())[0],'none');
    await run(()=>TAI18n.save({motion:'full'}));
    await win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
    assert.equal((await glow())[0],'none');
    await win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia',{features:[]});
    await win.webContents.debugger.sendCommand('Emulation.setDeviceMetricsOverride',{width:430,height:800,deviceScaleFactor:1,mobile:false});
    await wait(()=>{const d=document.querySelector('[data-copilot-drawer]'),b=d.querySelector('[data-copilot-body]'),r=d.getBoundingClientRect();
      return innerWidth===430 && Math.abs(r.left)<1 && Math.abs(r.right-430)<1 && b.scrollWidth<=b.clientWidth+1 &&
        getComputedStyle(d.querySelector('.copilot-fields')).gridTemplateColumns.split(' ').length===1 && document.documentElement.scrollWidth<=431;},'430px full-width drawer without overflow');
    await run(()=>document.querySelector('[data-copilot-close]').focus());key('Escape');
    await wait(()=>!document.querySelector('[data-copilot-drawer]') && document.activeElement?.matches('[data-act=editor-copilot]'),'Escape returns focus after editor refresh');
    await click('[data-act=view-gallery]');assert.equal(await run(()=>document.querySelectorAll('[data-act=editor-copilot]').length),0);
    safe(await run(()=>JSON.stringify(NIJANModel.history())));safe(await run(()=>sessionStorage.getItem(TASystemMessages.key)));
    assert.deepEqual(external,[]);assert.deepEqual(csp,[]);assert.deepEqual(await run(()=>drawerViolations),[]);
    console.log('Editor copilot: '+requests.length+' real loopback requests, card/book/empty book, streamed and redacted events, guarded edits, durable history, exact undo, focus, palettes, motion, 430px, 0 external requests and 0 CSP errors.');
  }finally{
    server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
  }
});
