'use strict';
const assert=require('node:assert/strict');
const http=require('node:http');
const {once}=require('node:events');
const suite=require('./desktop-fixture.cjs');
const {poll}=require('./desktop-readiness.cjs');
const frameStyles=require('./status-frame-styles.cjs');

suite('v1100-playtest-sandbox',async({win,open,run,wait,click,input})=>{
  const requests=[],outside=[],csp=[];
  const server=http.createServer(async(req,res)=>{
    res.setHeader('Access-Control-Allow-Origin','*');
    res.setHeader('Access-Control-Allow-Headers','Content-Type,x-goog-api-key');
    res.setHeader('Access-Control-Allow-Methods','POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Private-Network','true');
    if(req.method==='OPTIONS'){res.writeHead(204);res.end();return;}
    const chunks=[];for await(const chunk of req)chunks.push(chunk);
    res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache'});res.flushHeaders();
    requests.push({res,body:JSON.parse(Buffer.concat(chunks).toString('utf8'))});
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  win.webContents.session.webRequest.onBeforeRequest((req,done)=>{
    const external=/^(?:https?|wss?|ftp):/i.test(req.url) && new URL(req.url).origin!==origin;
    if(external)outside.push(req.url);done({cancel:external});
  });
  win.webContents.on('console-message',({message})=>{if(/content security policy|violates.*directive/i.test(message))csp.push(message);});
  const api=win.webContents.debugger,{media,styles,detachFrame}=frameStyles(api);
  const action=id=>'[data-playtest-action="'+id+'"]',reply=action('quick-reply');
  const pick=(id,value)=>run((id,value)=>{
    const el=document.querySelector('[data-playtest-pick="'+id+'"]');
    el.value=value;el.dispatchEvent(new Event('change',{bubbles:true}));
  },id,value);
  const text=q=>run(q=>document.querySelector(q).textContent,q);
  const available=q=>wait(q=>!!document.querySelector(q+':not(:disabled)'),'enabled '+q,q);
  const direct='[data-playtest-direct]',compose='[data-playtest-input]',first='.playtest-message:first-child ',last='.playtest-message:last-child ';
  const frame='iframe[sandbox=""][referrerpolicy="no-referrer"]';
  const quickLabels=()=>run(q=>Array.from(document.querySelectorAll(q),b=>b.textContent).sort(),reply);
  const openPicker=async kind=>{
    const selector='[data-playtest-'+kind+'-picker]';
    if(!await run(q=>document.querySelector(q).open,selector))await click(selector+' > summary');
  };
  async function request(n){
    await poll(()=>requests.length>=n,'local Gemini request '+n);
    return requests[n-1];
  }
  function stream({res},part,end=false){
    res.write('data: '+JSON.stringify({candidates:[{content:{parts:[part]},...(end?{finishReason:'STOP'}:{})}]})+'\n\n');
    if(end)res.end();
  }
  async function fits(width){
    await api.sendCommand('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false});
    await wait(w=>innerWidth===w,'viewport '+width,width);
    await openPicker('regex');await openPicker('quick');
    assert.ok(await run(q=>{
      const button=document.querySelector(q);
      return parseFloat(getComputedStyle(button).borderTopLeftRadius)>=button.offsetHeight/2;
    },reply),'quick replies keep their capsule shape under the active theme');
    const overflow=await run(()=>['html','#stage','[data-playtest-panel]','.playtest-chat','.playtest-history',
      '.playtest-message','.playtest-inspector','[data-playtest-quick-picker]','[data-playtest-regex-picker]'].flatMap(q=>
      [...document.querySelectorAll(q)].filter(el=>el.clientWidth<1 || el.scrollWidth>el.clientWidth+1).map(el=>[q,el.clientWidth,el.scrollWidth])));
    assert.deepEqual(overflow,[],width+'px playtest layout');
  }
  async function rendered(selector,expected,hits){
    await wait((selector,expected,hits)=>{
      const box=document.querySelector(selector),doc=box?.querySelector('iframe')?.srcdoc;
      return doc?.includes(expected) && box.querySelector('[data-playtest-hits]')?.dataset.playtestHits===String(hits);
    },'Worker-rendered '+expected,selector.trim(),expected,hits);
    const doc=await run(q=>document.querySelector(q).srcdoc,selector+frame);
    assert.match(doc,/<section class="qv-status /);
    assert.match(doc,/script-src 'none'/);
    assert.doesNotMatch(doc,/onerror=|<script\b|example\.invalid|duplicate|forbidden/i);
    assert.ok(await run(()=>!document.querySelector('.playtest-message .qv-status,.playtest-message img,.playtest-message script') && !window.leaked));
  }
  async function swipe(index,kind,thought){
    await wait((index,kind,thought)=>document.querySelector('[data-playtest-swipe]')?.textContent.trim()===index+' / 2' &&
      document.querySelector('[data-playtest-view]')?.value==='sent' &&
      document.querySelector('[data-playtest-hit="0"]')?.dataset.kind===kind &&
      document.querySelector('.playtest-message:last-child .playtest-reasoning pre')?.textContent===thought,
    'selected reply '+index+' and its sent inspection',index,kind,thought);
  }
  try{
    await open('studio');api.attach('1.3');
    const reduced=await run(()=>matchMedia('(prefers-reduced-motion: reduce)').matches);
    await media(reduced?'reduce':'no-preference');
    const fixture=await run(async()=>{
      await NIJANModel.ready;TAI18n.save({lang:'en',motion:'full'});
      const lib=TAStore.emptyLibrary(),bar=TAStatusBuilder.compileStatusBar({title:'Tide watch',tagName:'tide',motion:'shimmer',
        fields:[{type:'text',label:'Water',value:'Calm'}]});
      const unsafe='<script>window.leaked=1</script><img src="https://example.invalid/tide" onerror="window.leaked=1">';
      const rx=(id,findRegex,replaceString,options={})=>({id,scriptName:String(id),findRegex,replaceString,...options});
      const embedded=[
        {...bar.regexScript,id:'bar',replaceString:bar.regexScript.replaceString+unsafe},
        rx(0,'/Bell/g','Chime'),rx('empty','/marker/g','Harbor',{placement:[]}),rx('user','/player/g','guest ({{Match}})',{placement:[1]}),
        rx('off','/Chime/g','forbidden-disabled',{disabled:true}),rx('prompt','/Chime/g','forbidden-prompt',{promptOnly:true}),
        rx('other','/Chime/g','forbidden-placement',{placement:[5]}),
        rx('native-empty','/Chime/g','forbidden-empty',{placement:[],markdownOnly:true}),
        rx('aged','/GREETING/g','EARLY GREETING',{placement:[2],markdownOnly:true,minDepth:1}),
      ];
      const greeting='Bell marker player GREETING\n'+bar.greetingBlock;
      const prior='<START>\n{{user}}: Old prompt\n{{char}}: Old reply';
      lib.characters=[{...TACharacterEditor.create(),id:0,name:'Mara',embeddedBookId:'7',first_mes:greeting,mes_example:prior,
        stMetadata:{extensions:{regex_scripts:embedded,vendor:{zero:0}}}}];
      lib.worldBooks=[{id:7,name:'Port',entries:[{id:0,comment:'Pier',keys:['quay'],content:'Use the bridge.',position:'after_char'}]}];
      lib.worldBooks.push({id:0,name:'Canal',entries:[{id:0,comment:'Banks',keys:['quay'],content:'Use the canal.'}]});
      lib.personas=[{...TAPersonas.create('default-user',()=> 'pilot'),id:0,name:'Reader'}];
      lib.regexScripts=[rx('0','/Chime/g','duplicate'),rx('00','/marker/g','Dock $0',{placement:[2],markdownOnly:true,promptOnly:true,maxDepth:0}),rx('broken','/(/g','bad'),rx('hold','/pending/g','wait'),
        rx('seed','/GREETING/g','xy'.repeat(300)),rx('grow','/xy/g','z'.repeat(1000)),rx('after','/zzzz/g','stop')];
      lib.quickReplySets=[
        {id:0,name:'Crew',workSource:{characterId:'0'},replies:[{id:0,label:'Signal',message:'{{user}} asks {{char}} at the quay. Bell marker player'}]},
        {id:'port',name:'Harbor',workSource:{bookId:'7'},stSettings:{disableSend:true},replies:[
          {id:0,label:'Sail',message:'Cast off.'},{id:1,label:'Hidden',message:'Not shown.',stSettings:{isHidden:true}}]},
        {id:'manual',name:'Paragraphs'.repeat(12),replies:[{id:0,label:'Continue',message:'Continue.'}]},
      ];
      await TAUI.commitLibrary(TAStore.verify(lib),[],true);
      // Observe the actual disposable Workers and hold just one request until the panel cancels it.
      window.trials=[];
      window.Worker=class extends Worker{
        postMessage(data,...args){
          if(Array.isArray(data?.samples)){
            trials.push({pattern:data.pattern,samples:data.samples});
            if(data.pattern==='/pending/g'){window.held=this;return;}
          }
          super.postMessage(data,...args);
        }
        terminate(){if(window.held===this)window.cancelled=true;super.terminate();}
      };
      return {greeting,prior,block:bar.greetingBlock,statusRegex:bar.regexScript.findRegex};
    });
    await click('[data-mode=playtest]');await pick('card','0');await pick('persona','0');
    await rendered(first,'Chime Harbor player GREETING',3);
    assert.ok(await run(()=>document.querySelector('[data-playtest-action=rendered]').getAttribute('aria-pressed')==='true'));
    await poll(async()=>(await styles(first+frame)).name===(reduced?'none':'qv-shimmer'),'status respects system motion');
    await run(()=>TAI18n.save({motion:'gentle'}));
    await poll(async()=>(await styles(first+frame)).duration==='12s','gentle status animation');
    await run(()=>TAI18n.save({motion:'off'}));
    await wait(()=>document.querySelector('.playtest-history iframe').srcdoc.includes('animation:none!important'),'motion preference reaches srcdoc');
    await poll(async()=>(await styles(first+frame)).name==='none','motion disabled in the live frame');
    await detachFrame();
    await click(action('raw'));
    assert.equal(await text(first+'.playtest-text'),fixture.greeting);
    assert.ok(await run(()=>!document.querySelector('.playtest-history iframe') &&
      document.querySelector('.playtest-text').hasAttribute('data-no-translate')));
    await click(action('rendered'));await rendered(first,'Chime Harbor player GREETING',3);
    await openPicker('regex');
    assert.ok(await run(()=>!document.querySelector('[data-playtest-regex="0"]')),'embedded numeric ID shadows the library string ID');
    await click('[data-playtest-regex="00"]');await rendered(first,'Chime Dock Harbor player GREETING',4);
    await click('[data-playtest-regex="broken"]');
    await wait(()=>!!document.querySelector('.playtest-message [data-playtest-error]')?.textContent.trim(),'invalid Worker pattern warning');
    await click('[data-playtest-regex="broken"]');await rendered(first,'Chime Dock Harbor player GREETING',4);
    for(const id of ['seed','grow','after'])await click('[data-playtest-regex="'+id+'"]');
    await wait(()=>document.querySelector('.playtest-message [data-playtest-error]')?.textContent===TAUI.t('预览已达到长度或复杂度上限。'),
      'stop oversized replacements before the next Worker');
    assert.ok(await run(()=>!trials.some(t=>t.pattern==='/zzzz/g')));
    await click(first+action('toggle-raw'));assert.equal(await text(first+'.playtest-text'),fixture.greeting);
    for(const id of ['after','grow','seed'])await click('[data-playtest-regex="'+id+'"]');
    await rendered(first,'Chime Dock Harbor player GREETING',4);
    const hold='[data-playtest-regex="hold"]';
    await click(hold);
    await wait(()=>document.querySelector('.playtest-message [data-playtest-error]')?.textContent.includes(
      TAUI.t('正则试跑已超时，请调整表达式或缩短样例。')),'real Worker deadline and translated warning');
    await click(hold);await rendered(first,'Chime Dock Harbor player GREETING',4);
    await run(()=>{window.held=null;window.cancelled=false;});
    await click(hold);await wait(()=>!!window.held,'pending Worker for the active session');
    await click('[data-mode=context]');
    assert.ok(await run(()=>new Promise(resolve=>requestAnimationFrame(()=>resolve(window.cancelled && !document.querySelector('[data-playtest-panel]'))))),
      'leaving the panel terminates a pending Worker before its timeout');
    await click('[data-mode=playtest]');await click(hold);await rendered(first,'Chime Dock Harbor player GREETING',4);
    assert.deepEqual(await quickLabels(),['Sail','Signal']);
    assert.ok(await run(q=>[...document.querySelectorAll(q)].every(el=>el.hasAttribute('data-no-translate')),reply));
    assert.ok(await run(q=>document.querySelector(q).disabled,direct),'offline direct send is disabled');
    await openPicker('quick');await click('[data-playtest-quick-set="manual"]');await click('[data-playtest-quick-set="port"]');
    assert.deepEqual(await quickLabels(),['Continue','Signal']);
    await click('[data-playtest-quick-set="manual"]');await click('[data-playtest-quick-set="port"]');
    const user='Reader asks Mara at the quay. Bell marker player';
    await click(reply);
    assert.equal(await run(q=>document.querySelector(q).value,compose),user);
    await wait(()=>document.querySelector('[data-playtest-hit="0"]')?.dataset.kind==='triggered','quick reply updates next preview');
    await run(q=>[...document.querySelectorAll(q)].find(el=>el.textContent==='Sail').click(),reply);
    assert.equal(await run(q=>document.querySelector(q).value,compose),user+'\nCast off.');
    assert.equal(requests.length,0);
    await input(compose,'');
    await run(async base=>{
      NIJANModel.save({baseUrl:base+'/v1beta',protocol:'gemini',key:'fixture-only',model:'fixture'});
      await NIJANModel.flushCredentials();TAPlaytestPanel.paintConnection();
    },origin);
    await available(direct);await click(direct);
    await input(compose,'draft');
    await run(q=>[...document.querySelectorAll(q)].find(el=>el.textContent==='Sail').click(),reply);
    assert.equal(await run(q=>document.querySelector(q).value,compose),'draft\nCast off.');
    assert.equal(requests.length,0,'disableSend still fills the composer with direct sending enabled');
    await input(compose,'');await click(reply);
    const a=await request(1);
    assert.ok(await run(q=>document.querySelector(q).disabled,direct),'direct send disabled while streaming');
    const wire=body=>body.contents.flatMap(m=>m.parts.map(p=>p.text));
    assert.deepEqual(wire(a.body),['Old prompt','Old reply',fixture.greeting,user]);
    assert.match(a.body.systemInstruction.parts[0].text,/Use the bridge/);
    const alpha='Bell marker player ALPHA\n'+fixture.block,beta='Bell marker player BETA\n'+fixture.block;
    stream(a,{thought:true,text:'Secret A'});stream(a,{text:'Bell marker player ALPHA'});
    await wait(()=>document.querySelector('[data-playtest-live] .playtest-text')?.textContent==='Bell marker player ALPHA','plain streaming fragment');
    stream(a,{text:'\n'+fixture.block},true);
    await rendered(last,'Chime Dock Harbor player ALPHA',4);
    await wait(user=>document.querySelector('.playtest-message[data-role=user] .playtest-text')?.textContent===user.replace('player','guest (player)'),
      'user placement is independent of assistant placement',user);
    await rendered(first,'Chime Harbor player EARLY GREETING',4);
    assert.ok(await run((greeting,alpha,pattern)=>[greeting,alpha].every(raw=>
      trials.some(t=>t.pattern==='/marker/g' && t.samples.includes(raw)) &&
      trials.some(t=>t.pattern===pattern && t.samples.includes(raw.replace('marker','Dock marker')))) &&
      trials.some(t=>t.pattern==='/Bell/g'),fixture.greeting,alpha,fixture.statusRegex),'global scripts run before embedded status rendering');
    assert.ok(await run(()=>!trials.some(t=>t.pattern==='/Chime/g')),'disabled, prompt-only, duplicate and wrong-placement scripts never reach a Worker');
    await click(last+action('toggle-raw'));assert.equal(await text(last+'.playtest-text'),alpha);
    assert.ok(await run(q=>!!document.querySelector(q),first+frame),'single raw view leaves the greeting rendered');
    await click(last+action('toggle-raw'));await rendered(last,'Chime Dock Harbor player ALPHA',4);
    // The two requests use different budgets, so the sent inspections and saved cases are distinguishable.
    await pick('book','0');await input('[data-playtest-param=budget]','0');await click(action('regenerate'));
    const b=await request(2);assert.deepEqual(b.body.contents,a.body.contents);assert.doesNotMatch(JSON.stringify(b.body),/Use the bridge/);
    stream(b,{thought:true,text:'Secret B'});stream(b,{text:beta},true);
    await swipe(2,'skipped','Secret B');await rendered(last,'Chime Dock Harbor player BETA',4);
    await fits(430);await fits(1280);
    await click(action('swipe-prev'));await swipe(1,'triggered','Secret A');await rendered(last,'Chime Dock Harbor player ALPHA',4);
    assert.match(await text(action('save-case')),/Port/);
    await click(action('save-case'));
    await wait(()=>TAUI.state.lib.dialogueTests.length===1 && document.querySelector('[data-playtest-action=save-case]')?.disabled,'saved first candidate input');
    assert.deepEqual(await run(()=>{const row=TAUI.state.lib.dialogueTests[0];
      return [row.dialogue,row.budget,row.expectations[0].active,TADialogueTests.run(TAUI.state.lib.worldBooks[0],row).status,row.bookId];
    }),[fixture.greeting+'\n'+user,2048,true,'pass',7]);
    await available(action('swipe-next'));await click(action('swipe-next'));await swipe(2,'skipped','Secret B');
    await available(action('save-case'));
    await click(action('swipe-prev'));await swipe(1,'triggered','Secret A');
    assert.ok(await run(()=>document.querySelector('[data-playtest-action=save-case]').disabled),'case saved on this swipe only');
    await open('studio');await swipe(1,'triggered','Secret A');await rendered(last,'Chime Dock Harbor player ALPHA',4);
    assert.ok(await run(()=>document.querySelector('[data-playtest-regex="00"]').checked &&
      !document.querySelector('[data-playtest-direct]').checked),'restore selected scripts without re-arming direct send');
    // A queued change can mutate the same card in place while the action waits for a save.
    const prior=fixture.prior+'\nConcurrent edit.';
    await run(prior=>{
      const flush=TAUI.flush;
      TAUI.flush=async()=>{
        TAUI.flush=flush;
        TAStore.byId(TAUI.state.lib.characters,'0').mes_example=prior;TAUI.markDirty('characters',0);
        return flush();
      };
    },prior);
    await click(action('save-example'));
    await wait(prior=>TAStore.byId(TAUI.state.lib.characters,0).mes_example===prior && TAUI.state.save==='saved' &&
      document.querySelector('[data-playtest-action=save-example]')?.disabled===false,'stale example save refused',prior);
    assert.equal(await run(async()=> (await TAHistory.list('characters',0)).length),0);
    await click(action('save-example'));
    const example=prior+'\n<START>\n{{user}}: '+user+'\n{{char}}: '+alpha;
    await wait(example=>TAStore.byId(TAUI.state.lib.characters,'0').mes_example===example,'selected raw example on card zero',example);
    const snapshot=await run(async()=> (await TAHistory.list('characters','0'))[0]);
    assert.equal(snapshot.value.mes_example,prior);assert.equal(snapshot.value.id,0);
    await input(compose,'Next question');await available(action('send'));await click(action('send'));
    const next=await request(3);
    assert.deepEqual(wire(next.body),['Old prompt','Old reply\nConcurrent edit.',user,alpha,fixture.greeting,user,alpha,'Next question']);
    assert.doesNotMatch(JSON.stringify(next.body),/Secret [AB]|BETA|qv-status|Chime|guest/);
    stream(next,{text:'Done.'},true);await wait(()=>!NIJANStudio.running(),'next turn completed');
    await click(action('swipe-next'));await click('#modal-root [data-act=cancel]');
    assert.deepEqual(await run(()=>[document.querySelectorAll('.playtest-message').length,
      document.querySelector('[data-playtest-swipe]').textContent,document.querySelector('.playtest-message:last-child .playtest-text').textContent]),
    [5,'1 / 2','Done.']);
    await click(action('swipe-next'));await click('#modal-root [data-act=switch]');await swipe(2,'skipped','Secret B');
    assert.equal(await run(()=>document.querySelectorAll('.playtest-message').length),3,'confirmed switch trims later turns');
    await click('.playtest-message[data-role=user] '+action('edit-message'));
    await input(compose,'Changed earlier question');await click(action('send'));
    assert.deepEqual(await run(()=>{const s=JSON.parse(sessionStorage.getItem('quilvori-playtest.v1')).session;
      return [s.messages.length,s.turns.length,!!document.querySelector('[data-playtest-swipe]'),JSON.stringify(s).includes('BETA')];
    }),[2,0,false,false]);
    await open('characters');await click('[data-act=view-edit]');await click('.revision-panel > summary');
    await available('.revision-panel [data-restore]');await click('.revision-panel [data-restore]');await click('#modal-root [data-act=yes]');
    await wait(prior=>TAStore.byId(TAUI.state.lib.characters,0).mes_example===prior,'undo via character history',prior);
    assert.deepEqual(await run(()=>TAStore.byId(TAUI.state.lib.characters,'0').stMetadata),snapshot.value.stMetadata);
    // Exercise a split example in a fresh session. Editing the copy keeps the conversation intact.
    await open('studio');
    await run(()=>{
      TAPlaytestPanel.reset();
      const lib=TAUI.state.lib,card=TAStore.byId(lib.characters,0);
      const prompt=TAPlaytest.appendUser(TAPlaytest.createSession({personaId:0},card),'Question');
      const session=TAPlaytest.finishTurn(prompt,TAPlaytest.buildTurn(prompt,lib),'Notes\nSystem: Morning');
      sessionStorage.setItem('quilvori-playtest.v1',JSON.stringify({session}));
    });
    await click('[data-mode=playtest]');await click(last+action('save-example'));
    const confirm='#modal-root [data-act=save-example]',editor='#modal-root [data-example-role=assistant]';
    await wait(q=>document.querySelector(q)?.disabled,'unsafe example cannot be saved',confirm);
    assert.deepEqual(await run(()=>Array.from(document.querySelectorAll('[data-example-preview] pre[data-no-translate]'),el=>el.textContent)),
      ['Question','Notes','Morning']);
    await click('#modal-root [data-act=cancel]');
    assert.equal(await run(()=>TAStore.byId(TAUI.state.lib.characters,0).mes_example),prior);
    await available(last+action('save-example'));await click(last+action('save-example'));
    await input(editor,'Notes\n“System: Morning”');await available(confirm);await click(confirm);
    await wait(prior=>TAStore.byId(TAUI.state.lib.characters,0).mes_example===prior+'\n<START>\n{{user}}: Question\n{{char}}: Notes\n“System: Morning”',
      'only the confirmed example copy is stored',prior);
    assert.equal(await text(last+'.playtest-text'),'Notes\nSystem: Morning');
    assert.equal(requests.length,3);assert.deepEqual(outside,[]);assert.deepEqual(csp,[]);
    console.log('Playtest sandbox: loopback SSE, real Workers and sandbox motion, quick replies, swipe inspections and cases, card-zero history rollback. 430/1280 px, external requests: 0, CSP errors: 0.');
  }finally{
    await detachFrame();if(api.isAttached())api.detach();
    server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
  }
});
