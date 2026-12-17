'use strict';
const assert = require('node:assert/strict');
const http = require('node:http');
const {once} = require('node:events');
const suite = require('./desktop-fixture.cjs');
const {poll} = require('./desktop-readiness.cjs');
const version = require('../package.json').version;

suite('system-messages', async ({win,open,run,wait,click,input,key,download}) => {
  const requests = [], external = [], csp = [];
  const server = http.createServer(async (req,res) => {
    res.setHeader('Access-Control-Allow-Origin','*');
    res.setHeader('Access-Control-Allow-Methods','POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers','Content-Type,Authorization');
    res.setHeader('Access-Control-Allow-Private-Network','true');
    if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString());
    requests.push({res, body, context:JSON.parse(body.messages.at(-1).content)});
  });
  server.listen(0,'127.0.0.1'); await once(server,'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  win.webContents.session.webRequest.onBeforeRequest((request,done) => {
    const outside = /^(https?|wss?|ftp):/i.test(request.url) && new URL(request.url).origin !== base;
    if (outside) external.push(request.url);
    done({cancel:outside});
  });
  win.webContents.on('console-message', ({level,message}) => {
    if (level === 'error' && /content.security.policy|violates.*directive/i.test(message)) csp.push(message);
  });
  const center = '[data-message-center]', trigger = '[data-shell="messages"]', expanded = '[data-message-card][data-expanded="true"]';
  const scope = '[data-ref-scope-panel]', mode = '[data-ref-book-mode]';
  const secret = 'sk-fixture-private-current', token = 'loop.secret.token', b64 = 'YWJj'.repeat(48);
  const sensitive = [secret, 'Bearer '+token, 'data:image/png;base64,YWJjZA==', b64].join(' ');
  const safe = text => {
    for (const v of [secret,'bearer',token,'data:image','YWJjZA==',b64]) assert.ok(!text.toLowerCase().includes(v.toLowerCase()),'private value in message');
  };
  const select = (selector,value) => run((s,v) => {
    const el = document.querySelector(s); el.value = v; el.dispatchEvent(new Event('change',{bubbles:true}));
  },selector,value);
  const rows = () => run(() => JSON.parse(sessionStorage.getItem(TASystemMessages.key) || '[]'));
  const dismiss = async () => { await click('[data-messages-close]'); await wait(() => !document.querySelector('dialog[data-message-center]'),'close messages'); };
  async function send(expectedIds) {
    const declared = await run(() => {
      const panel = document.querySelector('[data-ref-scope-panel]'), lib = TAUI.state.lib;
      return [...panel.querySelectorAll('[data-ref-included-id]')].map(el => {
        const entry = TAStore.byId(TAStore.byId(lib.worldBooks,'0').entries,el.dataset.refIncludedId);
        if (!el.hasAttribute('data-no-translate') || el.textContent !== entry.comment) throw Error('Wrong displayed entry name');
        return entry;
      });
    });
    assert.deepEqual(declared.map(row=>row.id),expectedIds);
    const index = requests.length; await click('#ai-revise'); await poll(() => requests.length > index,'actual loopback request');
    const request = requests[index];
    assert.deepEqual(request.context.reference.book.entries,declared);
    assert.deepEqual(request.context.reference.book.scope.includedEntryIds,expectedIds);
    assert.equal(request.context.reference.card.id,0);
    assert.ok(JSON.stringify(request.body).length <= 350000);
    return request;
  }
  function success(request) {
    request.res.writeHead(200,{'Content-Type':'application/json'});
    request.res.end(JSON.stringify({choices:[{message:{content:'{"changes":[]}'},finish_reason:'stop'}]}));
  }
  const idle = () => wait(() => !NIJANStudio.running(),'finished editing request');
  try {
    await open('index');
    win.webContents.debugger.attach('1.3');
    await win.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled',{enabled:true});
    await win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
    const reopened=await run(()=>{
      TASystemMessagePanel.open();
      document.querySelector('[data-message-filter="storage"]').click();
      document.querySelector('[data-messages-close]').click();
      // Native close events are queued. A second open can occur in the very same turn.
      TASystemMessagePanel.open();
      return [...document.querySelectorAll('[data-message-center]')].map(panel=>[
        panel.open,panel.querySelector('[data-message-filter][aria-pressed=true]').dataset.messageFilter]);
    });
    assert.deepEqual(reopened,[[true,'all']]);await dismiss();
    await run(async (origin,fixtureKey) => {
      window.messageViolations = []; document.addEventListener('securitypolicyviolation',e => messageViolations.push(e.effectiveDirective));
      // Exercise TAUI.copyText and capture the final browser write without replacing the user's system clipboard.
      window.copiedMessages = [];
      Object.defineProperty(navigator.clipboard,'writeText',{configurable:true,value:async text => {copiedMessages.push(text);}});
      await NIJANModel.ready;
      NIJANModel.save({baseUrl:origin+'/v1',key:fixtureKey,model:'mock-writer',protocol:'chat'});
      await NIJANModel.flushCredentials();
      TAI18n.save({lang:'zh',motion:'full'}); TAUI.go('home');
    },base,secret);
    assert.equal(await run(() => document.querySelector('.collection-home [data-app-version][data-no-translate]').textContent),'v'+version);
    await click('[data-workspace="settings"]');
    assert.equal(await run(() => document.querySelector('[data-settings-version][data-no-translate]').textContent),'Quilvori v'+version);
    assert.ok(await run(() => document.querySelector('[data-copy-version]').getBoundingClientRect().width>0));
    await click('[data-copy-version]'); assert.equal(await run(() => copiedMessages.at(-1)),version);
    await click('#set-close'); await wait(() => !document.querySelector('#modal-root.show'),'settings closed');
    await run(async () => {
      const lib = TAStore.emptyLibrary();
      const row = (id,comment,content,constant=false) => ({id,comment,keys:[comment],content,enabled:true,constant,stExtensions:{flag:0}});
      lib.characters = [{...TACharacterEditor.create(),id:'other',name:'Other card'},
        {...TACharacterEditor.create(),id:0,name:'馆主 <A>',description:'Linked reference',embeddedBookId:'0'}];
      lib.worldBooks = [{id:0,name:'书 <B>',description:'Archive',entries:[
        row(0,'Gate zero','Original target'),row('near','Beacon','相关条目。'.repeat(7000),true),
        row(2,'Seasons','其他设定。'.repeat(12000)),row('last','Harbor','Complete original of Harbor')]}];
      await TAUI.commitLibrary(TAStore.verify(lib),[],true);
      TAUI.state.sel.book='0'; TAUI.state.sel.entry='0'; TAUI.go('lore');
      window.undoClicks = 0;
      TAUI.toast('普通提醒', {kind:'info'});
    });
    await download('#export-book');
    const transfers = (await rows()).filter(row => row.event === '世界书导出');
    assert.equal(transfers.length,1); assert.equal(transfers[0].work.id,0);
    await run(privateText => TAUI.toast('测试报错 '+privateText,{kind:'error',duration:1,
      action:{label:'撤销',onClick:()=>{undoClicks++;}}}) && true,sensitive);
    const toastState = await run(() => {
      const toast = document.querySelector('.toast-error:not(.toast-leaving)');
      const progress = toast.querySelector('.toast-track i').getAnimations()[0];
      toast.querySelector('[data-toast-details]').focus();
      return {duration:progress.effect.getTiming().duration, playback:progress.playState,
        actions:toast.querySelectorAll('.toast-action').length, error:document.querySelector('[data-shell="messages"]').dataset.hasError,
        unread:Number(document.querySelector('[data-messages-badge]').textContent)};
    });
    assert.ok(toastState.duration>=8000, JSON.stringify(toastState));
    assert.equal(toastState.playback,'paused',JSON.stringify(toastState));
    assert.equal(toastState.actions,2); assert.equal(toastState.error,'true'); assert.ok(toastState.unread>0);
    assert.notEqual(await run(() => getComputedStyle(document.querySelector('[data-messages-badge]'),'::after').animationName),'none');
    await click('.toast-error:not(.toast-leaving) [data-toast-details]');
    assert.ok(await run(() => document.querySelector('[data-message-card][data-expanded=true]')?.innerText.includes('测试报错')));
    safe(await run(() => document.querySelector('[data-message-center]').textContent));
    await click(expanded+' [data-copy-message]'); safe(await run(() => copiedMessages.at(-1)));
    assert.ok((await run(() => copiedMessages.at(-1))).includes('测试报错'));
    for (const filter of ['alerts','ai','storage','all']) {
      await click('[data-message-filter="'+filter+'"]');
      const count = await run(() => Number(document.querySelector('[data-message-filter][aria-pressed=true] small').textContent));
      assert.equal(await run(() => document.querySelectorAll('[data-message-card]').length),count);
    }
    await input('[data-message-search]','普通提醒'); assert.equal(await run(() => document.querySelectorAll('[data-message-card]').length),1);
    await input('[data-message-search]','');
    await click('[data-message-filter="storage"]');
    await click('[data-message-card] [data-message-toggle]');
    await click(expanded+' [data-message-work]');
    await wait(() => TAStore.sameId(TAUI.state.collectionWork?.id,0) && TAUI.state.collectionWork.kind==='book','open exported work zero');
    await run(() => {
      TAUI.go('lore');
      TAUI.toast('另一次报错',{kind:'error',action:{label:'撤销',onClick:()=>{undoClicks++;}}});
    });
    await click('.toast-error:not(.toast-leaving) .toast-action:not([data-toast-details])');
    assert.equal(await run(() => undoClicks),1);
    await run(async () => {
      const save=TAStore.save;
      try {
        TAStore.save=async()=>{throw Error('fixture save failure');};
        TAUI.markDirty('worldBooks',0);
        if (await TAUI.flush()) throw Error('Expected failed save');
      } finally { TAStore.save=save; }
      const unreadBefore = Number(document.querySelector('[data-messages-badge]').textContent || '0');
      await TAUI.flush();
      TAUI.markDirty('worldBooks',0); await TAUI.flush();
      TAUI.markDirty('worldBooks',0); await TAUI.flush();
      const unreadAfter = Number(document.querySelector('[data-messages-badge]').textContent || '0');
      if (unreadAfter !== unreadBefore) throw Error('Routine autosave inflated unread count: '+unreadBefore+' -> '+unreadAfter);
    });
    const savedRows = await rows();
    assert.ok(savedRows.some(row=>row.category==='storage' && row.severity==='error' && row.event==='资料库保存异常'));
    assert.equal(savedRows.filter(row=>row.event==='资料库已保存').length,1);
    assert.equal(savedRows.find(row=>row.event==='资料库已保存').read,true);
    await click('[data-act="ai-edit-entry"]');
    assert.ok(await run(() => TAUI.state.route==='studio' && document.querySelector('#ai-book-pick').value==='0' &&
      document.querySelector('[data-target="0"]').checked && document.querySelector('#ai-card-pick').value==='0' &&
      document.querySelector('[data-ref-book-mode]').value==='auto'));
    await select('#ai-card-pick',''); assert.ok(await run(() => document.querySelector('[data-ref-card]').dataset.state==='missing'));
    await click('[data-ref-pick-linked-card]'); assert.equal(await run(() => document.querySelector('#ai-card-pick').value),'0');
    await input('#ai-instruction','Revise the target without changing the reference material.');
    assert.match(await run(() => document.querySelector('[data-ref-notice]').textContent),/省略 2 条/);
    const first = await send(['near']);
    assert.deepEqual(first.context.targets.map(t=>t.id),[0]); assert.equal(first.context.reference.book.scope.omittedEntries,2);
    await run(() => TAUI.go('home'));
    first.res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache'});
    const stream = delta => first.res.write('data: '+JSON.stringify({choices:[{delta}]})+'\n\n');
    stream({reasoning_content:'Reading Beacon '+sensitive});
    await wait(() => document.querySelector('[data-shell=messages]').dataset.aiRunning==='true','global live indicator');
    await run(() => document.querySelector('[data-shell=messages]').focus()); await click(trigger);
    await wait(() => document.querySelector('[data-message-card][data-expanded=true] [data-message-text="思考过程"]')?.textContent.includes('Reading Beacon'),'live reasoning before completion');
    assert.equal(await run(() => document.querySelector('[data-message-filter][aria-pressed=true]').dataset.messageFilter),'ai');
    await click('[data-messages-clear]'); await dismiss();
    assert.equal(await run(() => document.querySelector('[data-shell=messages]').dataset.aiRunning),'true');
    await click(trigger);
    await wait(() => document.querySelector('[data-message-text="思考过程"]')?.textContent.includes('Reading Beacon'),'reattach to the cleared live task');
    stream({reasoning_content:' · second fragment'});
    await wait(() => document.querySelector('[data-message-text="思考过程"]')?.textContent.includes('second fragment'),'second live fragment in same card');
    assert.ok(await run(() => document.querySelector('[data-message-text="发送范围"]').textContent.includes('Beacon')));
    await click(expanded+' [data-copy-message]');
    const details = await run(() => copiedMessages.at(-1)); assert.match(details,/Reading Beacon/); safe(details);
    await win.webContents.debugger.sendCommand('Emulation.setDeviceMetricsOverride',
      {width:430,height:820,deviceScaleFactor:1,mobile:false});
    const pulseDuration = () => run(() => parseFloat(getComputedStyle(document.querySelector('[data-shell=messages]'),'::before').animationDuration));
    const fullSpeed = await pulseDuration();
    await run(() => TAI18n.save({motion:'gentle'}));
    assert.ok(fullSpeed>0 && await pulseDuration()>fullSpeed);
    await win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
    assert.equal(await run(() => getComputedStyle(document.querySelector('[data-shell=messages]'),'::before').animationName),'none');
    await win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia',{features:[]});
    const palettes=await run(() => {
      const theme=TAUI.ensureTheme(), previous={...theme.vars}, pref=theme.useRoomPalette;
      try {
        return [['#25232b','#f7eeee'],['#f8f4ed','#272031']].map(([paper,ink])=>{
          theme.useRoomPalette=false; Object.assign(theme.vars,{paper,ink}); TAUI.applyTheme();
          const css=getComputedStyle(document.querySelector('[data-message-center]'));
          return [css.backgroundColor,css.color];
        });
      } finally {theme.vars=previous;theme.useRoomPalette=pref;TAUI.applyTheme();}
    });
    assert.deepEqual(palettes,[['rgb(37, 35, 43)','rgb(247, 238, 238)'],['rgb(248, 244, 237)','rgb(39, 32, 49)']]);
    await run(() => TAI18n.save({motion:'off'}));
    assert.ok(await run(() => document.documentElement.dataset.motion==='off' &&
      getComputedStyle(document.querySelector('[data-shell=messages]'),'::before').animationName==='none' &&
      getComputedStyle(document.querySelector('[data-messages-badge]'),'::after').animationName==='none' &&
      getComputedStyle(document.querySelector('[data-message-card][data-running=true]'),'::before').animationName==='none'));
    await wait(() => innerWidth<=430,'430px viewport');
    const widths=await run(() => {
      const dlg=document.querySelector('[data-message-center]');
      return {viewport:innerWidth, page:document.documentElement.scrollWidth, drawer:dlg.clientWidth, content:dlg.scrollWidth,
        overflow:[...document.querySelectorAll('.top,.top-actions,.top-title,.collection-home,.collection-heading,.main,.stage')].map(el=>[el.className,Math.round(el.getBoundingClientRect().right),el.scrollWidth])};
    });
    assert.ok(widths.content<=widths.drawer+1 && widths.page<=widths.viewport+1,JSON.stringify(widths));
    stream({content:'{"changes":[]}'}); first.res.end('data: [DONE]\n\n');
    await idle(); await wait(() => document.querySelector('[data-shell=messages]').dataset.aiRunning==='false','live badge cleared');
    const ai = (await rows()).filter(row=>row.category==='ai');
    assert.equal(ai.length,1); assert.equal(ai[0].status,'validated'); assert.equal(ai[0].route,'studio'); safe(JSON.stringify(ai));
    key('Escape');
    await wait(() => !document.querySelector('[data-message-center]') && document.activeElement===document.querySelector('[data-shell=messages]'),'Escape restores the trigger');
    await run(() => TAUI.go('studio'));
    await select(mode,'full'); const full = await send(['near',2,'last']);
    assert.equal(full.context.reference.book.scope.overLimit,false); success(full); await idle();
    // Make numeric zero a reference, using a different numeric target in the same book.
    await click('[data-target="0"]'); await click('[data-target="2"]'); await select(mode,'selected');
    await input('[data-ref-search]','Gate zero');
    assert.ok(await run(() => [...document.querySelectorAll('[data-ref-entry]')].filter(el=>!el.closest('label').hidden).length===1));
    await click('[data-ref-entry="0"]'); await input('[data-ref-search]',''); await click('[data-ref-entry="last"]');
    assert.ok(await run(() => !document.querySelector('[data-ref-entry="2"]')));
    assert.ok(await run(() => {
      const p=document.querySelector('[data-ref-scope-panel]'), grid=p.querySelector('.qv-ref-grid');
      return getComputedStyle(grid).gridTemplateColumns.split(' ').length===1 && p.scrollWidth<=p.clientWidth+1 &&
        document.documentElement.scrollWidth<=innerWidth+1;
    }));
    const selected = await send([0,'last']);
    assert.deepEqual(selected.context.targets.map(t=>t.id),[2]);
    selected.res.writeHead(401,{'Content-Type':'application/json'}); selected.res.end(JSON.stringify({error:{message:'Mock authentication failure '+sensitive}}));
    await idle();
    const failed = (await rows()).find(row => row.category==='ai' && row.status==='error');
    assert.ok(failed?.error.includes('401')); assert.ok(failed.settings);
    await click('.toast-error[data-message-id="'+failed.id+'"] [data-toast-details]');
    await wait(id => document.querySelector('[data-message-card][data-expanded=true]')?.dataset.messageCard===id &&
      document.querySelector('[data-message-card][data-expanded=true] [data-message-text="结果与报错"]')?.textContent.includes('401'),'failed task deep link',failed.id);
    await click(expanded+' [data-copy-message]'); safe(await run(() => copiedMessages.at(-1)));
    await click(expanded+' [data-message-settings]'); await wait(() => !document.querySelector('[data-message-center]') && !!document.querySelector('#set-key'),'model settings from failure');
    await click('#set-close'); await wait(() => !document.querySelector('#modal-root.show'),'close settings');
    await click(trigger); await click('[data-messages-read]');
    assert.ok(await run(() => document.querySelector('[data-messages-badge]').hidden && document.querySelector('[data-shell=messages]').dataset.hasError==='false'));
    await click('[data-message-filter="storage"]'); await click('[data-messages-clear]');
    assert.ok(!(await rows()).some(row=>row.category==='storage')); assert.ok((await rows()).some(row=>row.category==='ai'));
    await dismiss();
    await run(async () => {
      const lib=structuredClone(TAUI.state.lib);
      TAStore.byId(lib.worldBooks,0).entries.push({id:'oversize',comment:'Oversize',keys:[],content:'超'.repeat(300000)});
      await TAUI.commitLibrary(lib); TAUI.go('studio');
    });
    await select(mode,'full'); assert.ok(await run(() => document.querySelector('[data-ref-scope-panel]').dataset.overLimit==='true' &&
      document.querySelector('#ai-revise').disabled && document.querySelector('[data-ref-notice]').textContent.includes('最多可装入')));
    await run(async () => {
      const lib=structuredClone(TAUI.state.lib), book=TAStore.byId(lib.worldBooks,0);
      book.entries=book.entries.filter(row=>TAStore.sameId(row.id,0) || TAStore.sameId(row.id,2));
      TAStore.byId(book.entries,0).content='"'.repeat(95000);
      await TAUI.commitLibrary(lib); TAUI.go('studio');
    });
    assert.ok(await run(() => document.querySelector('[data-ref-scope-panel]').dataset.overLimit==='true' && document.querySelector('#ai-revise').disabled));
    // Keep a completed model response in the middle of a long, mixed history.
    const reasoning='Compare the tide tables.\nCheck the last signal.';
    const output='The ferry leaves at dawn.\nBring a lantern.\nEnd of the harbour report.';
    const target=await run((reasoning,output)=>{
      TAI18n.save({motion:'full'});
      const notice=i=>TASystemMessagePanel.record({summary:'Harbour notice '+i+'\nWeather log',category:'system'});
      for(let i=0;i<36;i++)notice(i);
      window.dispatchEvent(new CustomEvent('nijan-task',{detail:{
        id:'long-history',label:'Harbour report',status:'validated',reasoning,output,
      }}));
      for(let i=36;i<72;i++)notice(i);
      return JSON.parse(sessionStorage.getItem(TASystemMessages.key)).find(row=>row.taskId==='long-history').id;
    },reasoning,output);
    const card='[data-message-card="'+target+'"]';
    for(const width of [430,1280]){
      if(width===1280)await win.webContents.debugger.sendCommand('Emulation.clearDeviceMetricsOverride');
      await click(trigger);
      const before=await run(selector=>{
        const list=document.querySelector('[data-message-list]'),cards=[...list.children];
        const fits=cards.every(el=>{
          const head=el.querySelector('[data-message-toggle]');
          return head.offsetHeight>0 && el.clientHeight>=head.scrollHeight;
        });
        const row=document.querySelector(selector);
        list.scrollTop=0;
        const top=cards[0].getBoundingClientRect().top;
        list.scrollTop=list.scrollHeight;
        const moved=list.scrollTop>0 && cards[0].getBoundingClientRect().top<top;
        row.scrollIntoView({block:'center',behavior:'instant'});
        return {count:cards.length,fits,moved,scroll:list.scrollHeight,visible:list.clientHeight,
          overflow:getComputedStyle(list).overflowY,card:row.offsetHeight,detail:row.lastElementChild.offsetHeight};
      },card);
      assert.ok(before.count>=73 && before.fits,JSON.stringify(before));
      assert.ok(before.visible>0 && before.scroll>before.visible && before.moved,JSON.stringify(before));
      assert.ok(['auto','scroll'].includes(before.overflow));
      await click(card+' [data-message-toggle]');
      await wait((s,h,d)=>{
        const row=document.querySelector(s),detail=row.querySelector('[data-message-detail]');
        return row.dataset.expanded==='true' && row.offsetHeight>h+60 && detail.offsetHeight>d+60 &&
          detail.clientHeight>=detail.firstElementChild.scrollHeight-1;
      },'expanded model details fit at '+width+'px',card,before.card,before.detail);
      const visible=await run(s=>{
        const row=document.querySelector(s),list=row.parentElement;
        const body=row.querySelector('[data-message-text="结果与报错"]');
        body.scrollIntoView({block:'center',behavior:'instant'});
        const box=body.getBoundingClientRect();
        const fits=[list,row,body.parentElement].every(el=>{
          const rect=el.getBoundingClientRect();
          return box.top>=rect.top-1 && box.bottom<=rect.bottom+1;
        });
        return {reasoning:row.querySelector('[data-message-text="思考过程"]').innerText,output:body.innerText,
          fits:fits && body.clientHeight>0 && body.scrollHeight<=body.clientHeight+1 &&
            document.elementFromPoint(box.left+box.width/2,box.top+box.height/2)===body};
      },card);
      assert.deepEqual(visible,{reasoning,output,fits:true});
      await dismiss();
    }
    // D03: opening an unclipped, session-only manuscript must recheck all
    // active headers before rendering and again before writing to clipboard.
    const route='regional-writer',extra='synthetic-token-private',marker='temporary receipt marker';
    const beforeCopy=await run(async(route,extra,marker)=>{
      NIJANModel.save({customHeaders:{'X-Route':route,'X-Token':extra}});
      await NIJANModel.flushCredentials();
      TASystemMessagePanel.open({taskId:'header-probe',output:[marker,route,extra,NIJANModel.load().key].join(' ')});
      return copiedMessages.length;
    },route,extra,marker);
    const temporaryText=await run(s=>document.querySelector(s+' [data-message-text="结果与报错"]').textContent,expanded);
    assert.ok(temporaryText.includes(marker));
    assert.doesNotMatch(temporaryText,/regional-writer|synthetic-token-private|sk-fixture-private-current/);
    await click(expanded+' [data-copy-message]');
    await wait(n=>copiedMessages.length>n,'copied temporary manuscript',beforeCopy);
    const copied=await run(()=>copiedMessages.at(-1));
    assert.ok(copied.includes(marker));
    assert.doesNotMatch(copied,/regional-writer|synthetic-token-private|sk-fixture-private-current/);
    await dismiss();
    assert.equal(requests.length,3);
    safe(JSON.stringify(await rows())); assert.deepEqual(external,[]); assert.deepEqual(csp,[]);
    assert.deepEqual(await run(() => messageViolations),[]);
    console.log('System messages: streamed reasoning + 401, clipboard writes scrubbed, three wire payloads matched, zero IDs, 430px, no external traffic or CSP violations.');
  } finally {
    server.closeAllConnections(); await new Promise(resolve=>server.close(resolve));
  }
});
