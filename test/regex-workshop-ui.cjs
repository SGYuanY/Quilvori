'use strict';
const assert=require('node:assert/strict');
const http=require('node:http');
const {once}=require('node:events');
const suite=require('./desktop-fixture.cjs');
const {poll}=require('./desktop-readiness.cjs');
require('../js/png.js');

suite('regex-workshop',async({win,open,run,click,input,wait,download})=>{
  const requests=[],external=[],csp=[];
  const server=http.createServer(async(req,res)=>{
    res.setHeader('Access-Control-Allow-Origin','*');res.setHeader('Access-Control-Allow-Headers','Content-Type,Authorization');
    res.setHeader('Access-Control-Allow-Methods','POST,OPTIONS');res.setHeader('Access-Control-Allow-Private-Network','true');
    if(req.method==='OPTIONS'){res.writeHead(204);res.end();return;}
    const chunks=[];for await(const chunk of req)chunks.push(chunk);
    const body=JSON.parse(Buffer.concat(chunks).toString());requests.push({res,input:JSON.parse(body.messages.at(-1).content)});
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port, secret='private-workshop-fixture';
  win.webContents.session.webRequest.onBeforeRequest((req,done)=>{
    const outside=/^(?:https?|wss?|ftp):/i.test(req.url) && new URL(req.url).origin!==origin;
    if(outside)external.push(req.url);done({cancel:outside});
  });
  win.webContents.on('console-message',({message})=>{if(/content security policy|violates.*directive/i.test(message))csp.push(message);});
  const select=(s,v)=>run((selector,value)=>{const el=document.querySelector(selector);el.value=value;el.dispatchEvent(new Event('change',{bubbles:true}));},s,v);
  const rx=()=>run(()=>structuredClone(TAStore.byId(TAUI.state.lib.regexScripts,'0')));
  const card=()=>run(()=>structuredClone(TAStore.byId(TAUI.state.lib.characters,'0')));
  const getText=s=>run(selector=>document.querySelector(selector).textContent,s);
  const fit=selector=>run(selector=>[document.documentElement,document.querySelector('#stage'),document.querySelector(selector)].every(el=>el.scrollWidth<=el.clientWidth+1),selector);
  const api=win.webContents.debugger;
  let reduced='no-preference', frameSession=null, frameTargetId=null;
  async function detachFrame() {
    if (!frameSession) return;
    const old=frameSession; frameSession=null; frameTargetId=null;
    await api.sendCommand('Target.detachFromTarget',{sessionId:old}).catch(()=>{});
  }
  async function media(value) {
    reduced=value;
    await api.sendCommand('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value}]});
    if (frameSession) await api.sendCommand('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value}]},frameSession).catch(()=>detachFrame());
  }
  // Inspect actual computed CSS through DevTools, including out-of-process sandboxed frames.
  // Keep any OOPIF session attached across polls so emulated media stays active while animations tick.
  async function styles() {
    try{
      const {root}=await api.sendCommand('DOM.getDocument');
      const frame=await api.sendCommand('DOM.querySelector',{nodeId:root.nodeId,selector:'[data-sb-frame]'});
      if(!frame.nodeId)return {};
      const {node}=await api.sendCommand('DOM.describeNode',{nodeId:frame.nodeId,depth:1,pierce:true});
      let session,doc;
      if(node.contentDocument){
        const pushed=await api.sendCommand('DOM.pushNodesByBackendIdsToFrontend',{backendNodeIds:[node.contentDocument.backendNodeId]});
        doc=pushed.nodeIds[0];
      }else{
        const {targetInfos}=await api.sendCommand('Target.getTargets');
        const target=targetInfos.find(t=>t.type==='iframe' && t.targetId===node.frameId);
        if(!target)return {};
        if(frameTargetId!==target.targetId){
          await detachFrame();
          frameSession=(await api.sendCommand('Target.attachToTarget',{targetId:target.targetId,flatten:true})).sessionId;
          frameTargetId=target.targetId;
          await api.sendCommand('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:reduced}]},frameSession);
          await api.sendCommand('DOM.enable',{},frameSession);
          await api.sendCommand('CSS.enable',{},frameSession);
        }
        session=frameSession;
        doc=(await api.sendCommand('DOM.getDocument',{},session)).root.nodeId;
      }
      if(!session){await api.sendCommand('DOM.enable');await api.sendCommand('CSS.enable');}
      async function computed(selector){
        const {nodeId}=await api.sendCommand('DOM.querySelector',{nodeId:doc,selector},session);
        if(!nodeId)return {style:{},keyframes:[]};
        const [{computedStyle},{cssKeyframesRules=[]}]=await Promise.all([
          api.sendCommand('CSS.getComputedStyleForNode',{nodeId},session),
          api.sendCommand('CSS.getMatchedStylesForNode',{nodeId},session),
        ]);
        return {
          style:Object.fromEntries(computedStyle.map(({name,value})=>[name,value])),
          keyframes:cssKeyframesRules.map(rule=>({
            name:rule.animationName?.text,
            steps:(rule.keyframes || []).map(frame=>frame.keyText?.text),
            css:(rule.keyframes || []).map(frame=>frame.style?.cssText || ''),
          })),
        };
      }
      const status=await computed('.qv-status'),body=await computed('body');
      return {
        name:status.style['animation-name'],
        duration:status.style['animation-duration'],
        playState:status.style['animation-play-state'],
        keyframes:status.keyframes,
        bg:body.style['background-color'],
      };
    }catch{
      await detachFrame();
      return {};
    }
  }
  const revision=name=>'[data-regex-revise-'+name+']';
  async function propose(){
    const n=requests.length;await click(revision('go'));await poll(()=>requests.length===n+1,'loopback revision request');return requests[n];
  }
  function reply(request,regex){
    request.res.writeHead(200,{'Content-Type':'application/json'});
    request.res.end(JSON.stringify({choices:[{message:{content:JSON.stringify({regex})},finish_reason:'stop'}]}));
  }
  async function restore(){
    await click('.revision-panel > summary');
    await wait(()=>document.querySelector('.revision-panel [data-restore]')?.disabled===false,'restorable version');
    await click('.revision-panel [data-restore]');await click('#modal-root [data-act=yes]');
  }
  try{
    await open('index');win.setContentSize(1800,950);api.attach('1.3');await media('no-preference');
    await run(async()=>{
      TAI18n.save({lang:'en',motion:'full'});
      const lib=TAStore.emptyLibrary(), canvas=document.createElement('canvas');
      lib.assets=[{id:0,name:'Portrait',kind:'avatar',mime:'image/png',dataUrl:canvas.toDataURL()}];
      lib.characters=[{...TACharacterEditor.create(),id:0,avatarAssetId:0,name:'Harbor',first_mes:'Original',
        stMetadata:{header:{vendorHeader:1},extra:{vendorExtra:2},extensions:{vendor:{keep:[0,false]},regex_scripts:[{id:'old',scriptName:'Keep',extra:true}]}}}];
      const base={scriptName:'Bell',findRegex:'/bell/g',replaceString:'ring',placement:[2],disabled:false};
      lib.regexScripts=[{...base,id:0,custom:'keep'},{...base,id:'next',scriptName:'Ring',findRegex:'ring',replaceString:'chime'},
        {...base,id:2,scriptName:'Disabled',disabled:true}];
      await TAUI.commitLibrary(TAStore.verify(lib),[],true);TAUI.state.sel.regex='0';TAUI.go('regex');
    });
    const original=await card(), initial=await rx();
    await click('[data-sb-launch]');await select('[data-sb-card]','0');
    assert.deepEqual(await run(()=>[document.querySelector('[data-sb-embed]').checked,document.querySelector('.sb-source-fold').open,
      document.querySelectorAll('.sb-source-fold details [data-sb-copy]').length]),[false,false,4]);
    await select('[data-sb-theme]','aurora');await select('[data-sb-motion]','shimmer');
    await select('[data-sb-layout]','double');await select('[data-sb-ornament]','heart');
    await select('[data-sb-viewport]','phone');
    assert.equal(await run(()=>document.querySelector('[data-sb-frame]').getBoundingClientRect().width),390);
    await poll(async()=>{
      const s=await styles();
      const kf=s.keyframes?.find(rule=>rule.name==='qv-shimmer');
      return s.name==='qv-shimmer' && s.duration==='7s' && s.playState==='running' && s.bg==='rgb(32, 29, 40)' &&
        kf && kf.steps.includes('0%') && kf.steps.includes('100%') && kf.css.some(c=>c.includes('180%')) && kf.css.some(c=>c.includes('-80%'));
    },'running shimmer keyframes on a dark phone canvas');
    await select('[data-sb-background]','light');await select('[data-sb-viewport]','desktop');
    assert.ok(await run(()=>document.querySelector('[data-sb-frame]').getBoundingClientRect().width>390));
    await poll(async()=>(await styles()).bg==='rgb(245, 239, 230)','light frame background');
    await run(()=>TAI18n.save({motion:'gentle'}));await poll(async()=>(await styles()).duration==='12s','gentle duration');
    await run(()=>TAI18n.save({motion:'off'}));await poll(async()=>(await styles()).name==='none','app motion off');
    await run(()=>TAI18n.save({motion:'full'}));await media('reduce');await poll(async()=>(await styles()).name==='none','reduced motion');
    await media('no-preference');win.setContentSize(430,850);assert.ok(await fit('[data-status-builder]'),'430px builder');
    assert.deepEqual(await run(()=>[document.querySelector('[data-sb-frame]').getAttribute('sandbox'),
      document.querySelector('[data-sb-frame]').getAttribute('referrerpolicy')]),['','no-referrer']);
    await click('[data-sb-embed]');await click('[data-sb-apply]');
    await wait(()=>TAStore.byId(TAUI.state.lib.characters,0).stMetadata.extensions.regex_scripts.length===2,'embed without changing greeting or rules');
    const embedded=await card();assert.equal(embedded.first_mes,original.first_mes);
    assert.deepEqual(embedded.stMetadata.extensions.vendor,original.stMetadata.extensions.vendor);
    assert.equal(await run(()=>TAUI.state.lib.regexScripts.length),3);
    await run(()=>{TAUI.state.sel.character=0;TAUI.state.cardView='edit';TAUI.go('characters');});
    const png=JSON.parse(TAPng.readChara((await download('[data-act=png]')).bytes));
    assert.deepEqual(png.data.extensions.regex_scripts,embedded.stMetadata.extensions.regex_scripts);
    assert.equal(png.vendorHeader,1);assert.equal(png.data.vendorExtra,2);
    await restore();await wait(()=>TAStore.byId(TAUI.state.lib.characters,0).stMetadata.extensions.regex_scripts.length===1,'character history rollback');
    assert.deepEqual((await card()).stMetadata,original.stMetadata);
    await run(()=>TAUI.go('regex'));
    for(const key of ['think','thought','status','blank','action']){
      await click('[data-regex-scene="'+key+'"]');
      await wait(()=>!document.querySelector('[data-keep-regex]').disabled,'Worker verified scene '+key);
      assert.equal(await getText('[data-template-preview]'),await run(()=>document.querySelector('[data-regex-example=expected]').value));
    }
    await click('[data-regex-reset]');await wait(()=>document.querySelector('[data-template-preview]').textContent==='The lights went out.','reset narrator');
    await click('[data-rx-flag=i]');assert.equal((await rx()).findRegex,'/bell/gi');
    await input('[data-field=findRegex]','/bell/g');assert.equal(await run(()=>document.querySelector('[data-rx-flag=i]').checked),false);
    await click('[data-regex-fill-example]');await wait(()=>document.querySelector('[data-regex-highlight] mark')?.textContent==='bell','generated example matched');
    const sample='<tag>'+Array(12).fill('bell').join(' ')+'</tag>';
    await input('#lab',sample);await click('#run-rx');
    await wait(()=>document.querySelectorAll('[data-regex-highlight] mark').length===12,'all twelve hits highlighted');
    assert.deepEqual(await run(()=>{const h=document.querySelector('[data-regex-highlight]');return [h.textContent,!!h.querySelector('tag'),h.lastElementChild.dataset.matchNumber];}),[sample,false,'12']);
    await input('#lab','bell bell');await click('[data-regex-chain] > summary');
    await click('[data-regex-chain-all]');assert.equal(await run(()=>document.querySelectorAll('[data-regex-chain-list] input:checked').length),2);
    await click('[data-regex-chain-run]');await wait(()=>document.querySelector('[data-regex-chain-out]').textContent==='chime ring','ordered sequence');
    assert.match(await getText('[data-regex-chain-steps]'),/Step 1 · Bell · matched.*Step 2 · Ring · matched/s);
    await run(()=>{document.querySelector('[data-regex-chain-run]').click();document.querySelector('[data-regex-chain-stop]').click();});
    await wait(()=>document.querySelector('[data-regex-chain-out]').textContent===TAUI.t('正则串联已停止。'),'sequence cancellation');
    assert.deepEqual(await rx(),initial);
    await click('[data-regex-embed] > summary');await select('[data-regex-card]','0');await click('[data-regex-embed-go]');
    await wait(()=>TAStore.byId(TAUI.state.lib.characters,0).stMetadata.extensions.regex_scripts.some(s=>TAStore.sameId(s.id,'0')),'embed current script zero');
    await click('[data-regex-revise] > summary');await input(revision('brief'),'Replace every bell with a wave');
    await click(revision('go'));await wait(()=>[...document.querySelectorAll('.toast-actions button')].some(el=>el.textContent===TAUI.t('打开模型设置')),'model settings action');
    await run(async(base,key)=>{
      await NIJANModel.ready;NIJANModel.save({baseUrl:base+'/v1',model:'workshop-loopback',key,protocol:'chat'});await NIJANModel.flushCredentials();
    },origin,secret);
    await input('#lab','bell bell');await input(revision('expected'),'wave wave');
    const invalid=await propose();reply(invalid,{findRegex:'/(/g',replaceString:''});
    await wait(()=>!document.querySelector('[data-regex-revise-go]').disabled && document.querySelector('[data-regex-revise-status]').textContent,'invalid Worker trial');
    assert.ok(await run(()=>document.querySelector('[data-regex-revise-preview]').hidden));
    const stale=await propose();assert.deepEqual(stale.input.regex,{scriptName:'Bell',findRegex:'/bell/g',replaceString:'ring'});
    assert.equal(stale.input.sample,'bell bell');assert.equal(stale.input.expected,'wave wave');
    await input('[data-field=replaceString]','manual');reply(stale,{findRegex:'/bell/g',replaceString:'wave'});
    await wait(()=>document.querySelector('[data-regex-revise-status]').textContent===TAUI.t('当前正则在 AI 返回期间已被手改，请重新检查后再采用。'),'manual edit protected');
    assert.equal((await rx()).replaceString,'manual');
    const good=await propose();reply(good,{findRegex:'/bell/gi',replaceString:'wave'});
    await wait(()=>!document.querySelector('[data-regex-revise-apply]').disabled,'validated revision ready');
    assert.deepEqual(await Promise.all(['before-find','after-find','before-replace','after-replace','before-output','after-output'].map(k=>getText(revision(k)))),
      ['/bell/g','/bell/gi','manual','wave','manual manual','wave wave']);
    assert.ok(await fit('#rx-body'),'430px regex editor and before/after diff');
    assert.equal((await rx()).replaceString,'manual');
    await click(revision('apply'));await wait(()=>TAStore.byId(TAUI.state.lib.regexScripts,0).replaceString==='wave','adoption transaction');
    const history=await run(async()=>(await TAHistory.list('regexScripts','0'))[0]);
    assert.equal(history.value.replaceString,'manual');assert.equal(history.value.id,0);assert.equal((await rx()).custom,'keep');
    await restore();await wait(()=>TAStore.byId(TAUI.state.lib.regexScripts,'0').replaceString==='manual','regex history rollback');
    const messages=await run(()=>JSON.parse(sessionStorage.getItem(TASystemMessages.key)).filter(row=>row.title===TAUI.t('让 AI 帮我改这条正则')));
    assert.ok(messages.some(row=>row.status==='validated'));assert.ok(messages.some(row=>row.status==='error'));
    assert.ok(!JSON.stringify(messages).includes(secret));assert.deepEqual(external,[]);assert.deepEqual(csp,[]);
    console.log('Status motion, real card PNG, rollback, regex trials, loopback AI review and stale guards passed at 430px with zero external requests or CSP errors.');
  }finally{
    await detachFrame();
    if(api.isAttached())api.detach();
    server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
  }
});
