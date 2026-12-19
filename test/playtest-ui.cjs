'use strict';
const assert=require('node:assert/strict');
const http=require('node:http');
const path=require('node:path');
const {once}=require('node:events');
const {BrowserWindow}=require('electron');
const suite=require('./desktop-fixture.cjs');
const {poll}=require('./desktop-readiness.cjs');

suite('playtest',async({open,run,wait,click,input,win})=>{
  const requests=[];
  const server=http.createServer(async(req,res)=>{
    res.setHeader('Access-Control-Allow-Origin','*');res.setHeader('Access-Control-Allow-Methods','GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers','Content-Type, x-goog-api-key, x-api-key, anthropic-version, anthropic-dangerous-direct-browser-access');
    res.setHeader('Access-Control-Allow-Private-Network','true');
    if(req.method==='OPTIONS'){res.writeHead(204);res.end();return;}
    const data=[];for await(const chunk of req)data.push(chunk);
    requests.push({url:req.url,headers:req.headers,key:req.headers['x-goog-api-key'],body:data.length?JSON.parse(Buffer.concat(data).toString('utf8')):null,res});
    if(req.url==='/v1/models'){
      res.writeHead(200,{'Content-Type':'application/json'});
      res.end(JSON.stringify({data:[{id:'claude-loopback',display_name:'Loopback',max_tokens:8192}],has_more:false}));
    }else{
      const type=req.url.endsWith('/count_tokens')?'application/json':'text/event-stream';
      res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-cache'});res.flushHeaders();
    }
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port;
  win.webContents.session.webRequest.onBeforeRequest((d,done)=>done({cancel:/^https?:/.test(d.url) && new URL(d.url).origin!==base}));
  const action=id=>'[data-playtest-action="'+id+'"]',pick=id=>'[data-playtest-pick="'+id+'"]';
  const select=(selector,value)=>run((q,v)=>{const field=document.querySelector(q);field.value=v;field.dispatchEvent(new Event('change',{bubbles:true}));},selector,value);
  const get=async n=>{await poll(()=>requests.length>=n,'request '+n);return requests[n-1];};
  const frame=(request,value)=>request.res.write('data: '+JSON.stringify(value)+'\n\n');
  const finish=(request,text)=>{frame(request,{candidates:[{content:{parts:[{text}]},finishReason:'STOP'}]});request.res.end();};
  try{
    await open('studio');
    await run(async()=>{
      await NIJANModel.ready;TAI18n.save({lang:'en'});
      const lib=TAStore.emptyLibrary();
      lib.themes=[{id:'fixture-theme',name:'Fixture',vars:{}}];lib.activeThemeId='fixture-theme';
      lib.characters=[{id:0,name:'Mara',description:'{{char}} greets {{user}}.',first_mes:'The old dock.',alternate_greetings:['Wait here.'],embeddedBookId:'7'}];
      const gate={version:1,id:'letter',speaker:'Mara',reveal:'Read the letter',alternative:'Burn it'};
      lib.worldBooks=[{id:7,name:'Port',entries:[
        {id:0,comment:'Sealed letter',position:'before_char',constant:true,content:'The letter was signed.',stExtensions:{quilvori_story:gate}},
        {id:1,comment:'Harbor',position:'after_char',keys:['quay'],content:'Arrive at the pier.'},
        {id:2,comment:'Weather',keys:['/fog/i'],content:'Uncertain.'},
      ]}];
      lib.personas=[{...TAPersonas.create('default-user',()=> 'player'),id:0,name:'Reader',description:'A visitor.'}];
      lib.promptPresets=[{id:0,name:'Voice',blocks:[{id:0,name:'Tone',content:'Keep the tone.',enabled:true}]}];
      lib.dialogueTests=[{id:'existing',bookId:7,name:'Existing test',dialogue:'Original.',budget:128,scanDepth:2,recursion:false,expectations:[]}];
      await TAUI.commitLibrary(TAStore.verify(lib),[],true);
      window.readPT=async()=>{
        const db=TALibraryDB.database(),names=Array.from(db.objectStoreNames);
        const tx=db.transaction(names,'readonly');return JSON.stringify(await Promise.all(names.map(name=>new Promise((yes,no)=>{
          const r=tx.objectStore(name).getAll();r.onsuccess=()=>yes([name,r.result]);r.onerror=()=>no(r.error);
        }))));
      };
      window.ptBefore=JSON.stringify(TAUI.state.lib);window.ptDisk=await readPT();
      window.ptLegacy=localStorage.getItem('tavern-atelier.library.v1');window.ptWrites=[];
      window.ptListeners=new Set();
      const add=window.addEventListener.bind(window),remove=window.removeEventListener.bind(window);
      window.addEventListener=(type,fn,...options)=>{if(type==='nijan-task')ptListeners.add(fn);return add(type,fn,...options);};
      window.removeEventListener=(type,fn,...options)=>{if(type==='nijan-task')ptListeners.delete(fn);return remove(type,fn,...options);};
      for(const [api,key] of [[TAUI,'markDirty'],[TAUI,'commitLibrary'],[TARestorePoints,'beforeChange']]){
        const original=api[key];api[key]=function(...args){ptWrites.push(key);return original.apply(this,args);};
      }
    });
    await click('[data-mode=playtest]');
    await wait(()=>!!document.querySelector('[data-playtest-input]'),'playtest mounted');
    assert.ok(await run(()=>document.querySelector('[data-playtest-action=send]').disabled));
    await click(action('settings'));await wait(()=>!!document.querySelector('#set-base'),'model settings from playtest');
    await click('#set-close');
    await run(async base=>{
      NIJANModel.save({baseUrl:base+'/v1beta',protocol:'gemini',key:'fixture-only',model:'fixture',temperature:0.3});
      await NIJANModel.flushCredentials();
    },base);
    await select(pick('card'),'0');assert.equal(await run(()=>document.querySelector('[data-playtest-pick=book]').value),'7');
    await select(pick('greeting'),'1');await select(pick('persona'),'0');await select(pick('preset'),'0');
    await click(action('choice')+'[data-choice=reveal]');
    await wait(()=>document.querySelector('[data-playtest-hit="0"]')?.dataset.kind==='constant','story branch unlock');
    assert.equal(await run(()=>document.querySelector('[data-choice=reveal]').getAttribute('aria-pressed')),'true');
    await input('[data-playtest-param=contextWindow]','1');
    await wait(()=>!document.querySelector('.playtest-inspector .assembler-warning').hidden,'over the context window');
    await input('[data-playtest-param=contextWindow]','8192');
    await input('[data-playtest-param=budget]','0');
    await wait(()=>document.querySelector('[data-playtest-hit="0"]')?.dataset.kind==='skipped' &&
      document.querySelector('[data-playtest-hit="0"]').textContent.includes(TAUI.t('超出预算')),'over-budget entries');
    assert.ok(await run(()=>document.querySelector('[data-playtest-hit="2"]').textContent.includes(TAUI.t('需在 SillyTavern 验证'))));
    await input('[data-playtest-param=budget]','2048');
    await input('[data-playtest-input]','Which quay?');
    await wait(()=>document.querySelector('[data-playtest-hit="1"]')?.dataset.kind==='triggered','live world trigger');
    assert.ok(await run(()=>document.querySelector('.playtest-inspector .assembler-bar').children.length===6));
    await click(action('send'));
    const first=await get(1);assert.equal(first.key,'fixture-only');
    assert.equal(first.url,'/v1beta/models/fixture:streamGenerateContent?alt=sse');
    assert.equal(first.body.systemInstruction.parts[0].text,['Keep the tone.','The letter was signed.','A visitor.','Mara greets Reader.','Arrive at the pier.'].join('\n\n'));
    assert.deepEqual(first.body.contents,[{role:'model',parts:[{text:'Wait here.'}]},{role:'user',parts:[{text:'Read the letter'},{text:'Which quay?'}]}]);
    frame(first,{candidates:[{content:{parts:[{thought:true,text:'A mock summary.'}]}}]});
    await wait(()=>document.querySelector('[data-playtest-live] details pre')?.textContent==='A mock summary.','streamed thought');
    assert.ok(await run(()=>!document.querySelector('[data-playtest-live] details').open && !document.querySelector('[data-playtest-live] details').hidden));
    await click('[data-nav=quick]');await wait(()=>TAUI.state.route==='quick' && NIJANStudio.running(),'background navigation');
    frame(first,{candidates:[{content:{parts:[{text:'<em>First</em> '}]}}]});
    await click('[data-nav=studio]');await wait(()=>document.querySelector('[data-playtest-live] .playtest-text')?.textContent==='<em>First</em> ','stream reattached');
    assert.equal(await run(()=>ptListeners.size),1);
    await click('[data-mode=context]');
    assert.ok(await run(()=>document.querySelector('[data-mode=playtest]').dataset.running==='true'));
    finish(first,'answer.');
    await wait(()=>!NIJANStudio.running(),'background completion');await click('[data-mode=playtest]');
    await wait(()=>document.querySelector('.playtest-message:last-child .playtest-text')?.textContent==='<em>First</em> answer.','complete response');
    assert.ok(await run(()=>!document.querySelector('.playtest-message em') && document.querySelector('.playtest-message:last-child pre').hasAttribute('data-no-translate')));
    await input('[data-playtest-input]','Next turn');await click(action('send'));
    const second=await get(2);assert.match(JSON.stringify(second.body.contents),/First<\/em> answer/);assert.doesNotMatch(JSON.stringify(second.body),/A mock summary/);
    finish(second,'Accepted second reply');await wait(()=>!NIJANStudio.running(),'second answer');
    await click(action('regenerate'));const retry=await get(3);assert.deepEqual(retry.body,second.body);
    await click(action('stop'));await wait(()=>!NIJANStudio.running(),'stopped regeneration');
    assert.equal(await run(()=>document.querySelector('.playtest-message:last-child .playtest-text').textContent),'Accepted second reply');
    await input('[data-playtest-input]','Unsent draft');await click(action('edit'));
    assert.equal(await run(()=>document.querySelector('[data-playtest-input]').value),'Accepted second reply');
    await click(action('cancel-edit'));
    assert.equal(await run(()=>document.querySelector('[data-playtest-input]').value),'Unsent draft');
    await input('[data-playtest-input]','');
    await run(()=>[...document.querySelectorAll('.playtest-message[data-role=user] [data-playtest-action=edit-message]')].at(-1).click());
    await input('[data-playtest-input]','Revised quay question');await click(action('send'));
    assert.equal(requests.length,3);
    await click(action('send'));const edited=await get(4);assert.doesNotMatch(JSON.stringify(edited.body),/Accepted second reply|Next turn/);
    finish(edited,'Answer after editing');await wait(()=>!NIJANStudio.running(),'edited request success');
    assert.deepEqual(await run(async()=>[JSON.stringify(TAUI.state.lib)===ptBefore,await readPT()===ptDisk,
      localStorage.getItem('tavern-atelier.library.v1')===ptLegacy,ptWrites,TAUI.state.lib.chats.length,ptListeners.size]),[true,true,true,[],0,0]);
    assert.ok(await run(()=>{const raw=sessionStorage.getItem('quilvori-playtest.v1');return raw.includes('Answer after editing') && !raw.includes('fixture-only');}));
    // Reload the page in the same tab to exercise the independent cache and saved request snapshot.
    await open('studio');await wait(()=>document.querySelector('.playtest-message:last-child .playtest-text')?.textContent==='Answer after editing','cached transcript');
    await click(action('save-case'));
    try{
      await wait(()=>TAUI.state.lib.dialogueTests.length===2 && document.querySelector('[data-playtest-action=save-case]')?.disabled,'append a single case');
    }catch(error){
      const state=await run(()=>({cases:TAUI.state.lib.dialogueTests.map(c=>c.id),saved:TAUI.state.save,
        notices:[...document.querySelectorAll('#toasts [data-message]')].map(n=>n.dataset.message),
        turn:JSON.parse(sessionStorage.getItem('quilvori-playtest.v1')).session.turns.at(-1),disabled:document.querySelector('[data-playtest-action=save-case]')?.disabled}));
      throw Error(error.message+' '+JSON.stringify(state),{cause:error});
    }
    assert.ok(await run(()=>{const lib=TAUI.state.lib,row=lib.dialogueTests[1];
      return lib.dialogueTests[0].id==='existing' && row.bookId===7 && row.dialogue.endsWith('Revised quay question') &&
        !row.dialogue.includes('Answer after editing') && !!row.storyScene && TADialogueTests.run(lib.worldBooks[0],row).status==='pass';
    }));
    await select('[data-playtest-target]','entry:0');await click(action('revise'));
    await wait(()=>document.querySelector('[data-mode=pair]')?.getAttribute('aria-selected')==='true' &&
      document.querySelector('[data-precise-editor]')?.open && document.querySelector('[data-pair-book]')?.value==='7' &&
      document.querySelector('#ai-book-pick')?.value==='7' && document.querySelector('[data-target="0"]:checked') &&
      document.querySelector('#ai-original')?.value==='The letter was signed.','revision of the exact numeric entry');
    await click('[data-mode=playtest]');await select('[data-playtest-target]','card');await click(action('revise'));
    await wait(()=>document.querySelector('#ai-card-pick')?.value==='0' && document.querySelector('#ai-book-pick')?.value==='7' &&
      document.querySelector('#ai-original')?.value==='{{char}} greets {{user}}.','card revision retains the companion book');
    await open('backup');
    assert.ok(await run(()=>TAUI.state.lib.dialogueTests.length===2 && TAUI.state.lib.chats.length===0 &&
      TADialogueTests.run(TAUI.state.lib.worldBooks[0],TAUI.state.lib.dialogueTests[1]).status==='pass'));
    const other=new BrowserWindow({show:false,webPreferences:{session:win.webContents.session,contextIsolation:true,nodeIntegration:false}});
    try{
      await other.loadFile(path.join(__dirname,'..','studio.html'));
      assert.equal(await other.webContents.executeJavaScript("sessionStorage.getItem('quilvori-playtest.v1')"),null);
    }finally{other.destroy();}
    await click('[data-nav=studio]');await click('[data-mode=playtest]');await click(action('restart'));await click('[data-act=cancel]');
    assert.ok(await run(()=>document.querySelector('.playtest-history').textContent.includes('Answer after editing')));
    await click(action('restart'));await click('[data-act=restart]');
    await wait(()=>document.querySelectorAll('.playtest-message').length===1,'clean session with selected greeting');
    assert.ok(await run(()=>{const s=JSON.parse(sessionStorage.getItem('quilvori-playtest.v1')).session;
      return s.messages[0].content==='Wait here.' && !s.turns.length && !s.storyChoices.length && TAUI.state.lib.dialogueTests.length===2;}));
    console.log('Playtest: native Gemini loopback SSE, streaming thought/output, background retention, stop/regenerate/edit, session reload, replayable case and both directed revision targets passed. No library writes before explicit save.');
    await click(action('settings'));await click('[data-provider=anthropic]');
    assert.deepEqual(await run(()=>[document.querySelector('#set-base').value,document.querySelector('#set-protocol').value,
      document.querySelector('#model-reasoning-help').textContent.includes('Claude')]),['https://api.anthropic.com/v1','anthropic',true]);
    await input('#set-base',base+'/v1');await input('#set-key','claude-test-only');await click('#set-connect');
    await wait(()=>!!document.querySelector('#set-model option[value=claude-loopback]'),'Claude model discovery');
    await select('#set-model','claude-loopback');await select('#set-reasoning','medium');await click('#set-close');
    await wait(()=>!document.querySelector('#set-base'),'saved Claude configuration');
    assert.ok(await run(()=>!localStorage.getItem('nijan-model').includes('claude-test-only')));
    await input('[data-playtest-input]','Claude on the quay');await click(action('send'));
    const claude=await get(6);
    assert.equal(claude.url,'/v1/messages');assert.equal(claude.headers['x-api-key'],'claude-test-only');
    assert.equal(claude.headers['anthropic-version'],'2023-06-01');assert.equal(claude.body.model,'claude-loopback');
    assert.equal(claude.body.thinking.budget_tokens,2048);assert.ok(!Object.hasOwn(claude.body,'temperature'));
    const emit=(event,data)=>claude.res.write('event: '+event+'\r\ndata: '+JSON.stringify(data)+'\r\n\r\n');
    emit('content_block_delta',{delta:{type:'thinking_delta',thinking:'Harbor notes.'}});
    await wait(()=>document.querySelector('[data-playtest-live] details pre')?.textContent==='Harbor notes.','live Claude thought');
    await click('[data-nav=quick]');
    emit('content_block_delta',{delta:{type:'text_delta',text:'潮水 '}});await click('[data-nav=studio]');
    await wait(()=>document.querySelector('[data-playtest-live] .playtest-text')?.textContent==='潮水 ','reattached Claude text');
    emit('content_block_delta',{delta:{type:'text_delta',text:'rises.'}});
    emit('message_delta',{delta:{stop_reason:'end_turn'}});emit('message_stop',{});claude.res.end();
    await wait(()=>!NIJANStudio.running() && document.querySelector('.playtest-message:last-child .playtest-text')?.textContent==='潮水 rises.','Claude final frame');
    console.log('Claude provider preset, discovery, encrypted credential, streamed reasoning and reattached final response passed on loopback.');

    await click('[data-mode=context]');
    const sample='[data-assembler-dialogue]',measure='[data-assembler-count]',cancel='[data-assembler-cancel]';
    const curve='[data-assembler-input=tokenProfile]';
    await input(sample,'user: '+'星港航路 night, Ω! 🙂 '.repeat(12));
    const countLocal=()=>run(()=>Number(document.querySelector('.assembler-metrics strong').textContent.match(/[\d,]+/)[0].replaceAll(',','')));
    await run(()=>new Promise(resolve=>requestAnimationFrame(()=>resolve(true))));
    assert.equal(await run(s=>document.querySelector(s).value,curve),'balanced');
    const balanced=await countLocal();await select(curve,'deepseek');
    const local=await countLocal();assert.ok(local<balanced);
    await select('[data-assembler-window-preset]','4096');assert.equal(requests.length,6);
    await click(measure);const counted=await get(7);
    assert.equal(counted.url,'/v1/messages/count_tokens');assert.equal(counted.headers['x-api-key'],'claude-test-only');
    assert.ok(counted.body.messages.some(m=>m.content.includes('星港航路')));assert.ok(!counted.body.thinking && !counted.body.max_tokens);
    assert.deepEqual(await run(()=>[document.querySelector('[data-assembler-count]').disabled,document.querySelector('[data-assembler-cancel]').hidden]),[true,false]);
    counted.res.end(JSON.stringify({input_tokens:4100}));
    await wait((estimated)=>document.querySelector('[data-assembler-exact]')?.textContent===
      TAUI.t('assembler.exact',{exact:'4,100',diff:'+'+(4100-estimated).toLocaleString('en')}) &&
      document.querySelector('.assembler-metrics').textContent.includes(TAUI.t('assembler.exactOver',{n:'4'})),'exact count and context warning',local);
    await input(sample,'user: Revised sample');
    assert.equal(await run(()=>document.querySelector('[data-assembler-exact]').textContent),'');
    assert.equal(requests.length,7);
    for(const [q,value] of [['[data-assembler-pick=card]','0'],['[data-assembler-pick=book]',''],['[data-assembler-pick=preset]','0'],
      ['[data-assembler-pick=persona]','0'],[sample,'user: Latest sample'],[cancel,null],['[data-mode=pair]',null]]){
      const next=requests.length+1;await click(measure);const pending=await get(next);
      assert.equal(pending.url,'/v1/messages/count_tokens');
      if(q===sample)await input(q,value);else if(value===null)await click(q);else await select(q,value);
      await poll(()=>pending.res.destroyed,'network cancellation after '+q);
      assert.equal(await run(()=>document.querySelector('[data-assembler-exact]')?.textContent || ''),'');
      assert.equal(requests.length,next);
    }
    await click('[data-mode=context]');assert.equal(await run(s=>document.querySelector(s).value,curve),'deepseek');
    const lastCount=requests.length+1;await click(measure);const fresh=await get(lastCount);
    fresh.res.end(JSON.stringify({input_tokens:12}));
    await wait(()=>document.querySelector('.assembler-metrics')?.textContent.includes(TAUI.t('assembler.exactFits',{n:'4,084'})),'fresh count after navigation');
    console.log('Context Assembler: manual Claude counts, signed difference, window warning, curve persistence and cancellation on every context change passed on loopback.');
  }finally{
    const closed=once(server,'close');server.close();server.closeAllConnections();await closed;
  }
});
