// Exercise shipped controls with disposable works and an isolated loopback model.
'use strict';
const assert=require('node:assert/strict');
const {once}=require('node:events');
const http=require('node:http');
const os=require('node:os');
const path=require('node:path');
const {app,BrowserWindow,session}=require('electron');
const {poll,waitForWorkbench}=require('../../test/desktop-readiness.cjs');
const profile=process.env.QUILVORI_TEST_PROFILE;
assert.ok(profile && path.dirname(profile)===os.tmpdir() && path.basename(profile).startsWith('quilvori-ui-'));
const fs=require('node:fs/promises');
const {setTimeout:delay}=require('node:timers/promises');
app.setPath('userData',profile);
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
setTimeout(()=>{console.error('Preset workbench timeout');app.exit(1);},200000).unref();
const external=[],errors=[],requests=[],answers=[];
function respond(res,answer){
  res.writeHead(200,{'Content-Type':'application/json'});
  res.end(JSON.stringify({choices:[{message:{content:JSON.stringify(answer)},finish_reason:'stop'}]}));
}
const server=http.createServer(async(req,res)=>{
  res.setHeader('Access-Control-Allow-Origin','*');
  res.setHeader('Access-Control-Allow-Methods','POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers','Content-Type,Authorization');
  res.setHeader('Access-Control-Allow-Private-Network','true');
  if(req.method==='OPTIONS'){res.writeHead(204);return res.end();}
  const chunks=[];
  for await(const chunk of req)chunks.push(chunk);
  requests.push({url:req.url,body:Buffer.concat(chunks).toString()});
  const answer=answers.shift();
  if(!answer){res.writeHead(500);return res.end();}
  if(typeof answer==='function')return answer(res);
  respond(res,answer);
});
app.whenReady().then(async()=>{
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  const isolated=session.fromPartition('persist:p10-workbench');
  isolated.webRequest.onBeforeRequest(({url},done)=>{
    const outside=/^(https?|wss?|ftp):/i.test(url) && new URL(url).origin!==origin;
    if(outside)external.push(url);
    done({cancel:outside});
  });
  const win=new BrowserWindow({show:false,width:1100,height:900,webPreferences:{session:isolated,
    nodeIntegration:false,contextIsolation:true,backgroundThrottling:false}});
  win.webContents.on('console-message',({level,message})=>{
    if(level==='error' || /content security policy|violates.*directive/i.test(message))errors.push(message);
  });
  const run=(fn,...args)=>win.webContents.executeJavaScript('('+fn.toString()+')(...'+JSON.stringify(args)+')',true);
  const debug=win.webContents.debugger;
  const reduced=app.commandLine.hasSwitch('force-prefers-reduced-motion');
  const button=key=>'[data-cp="'+key+'"]',field=key=>'[data-cp-field="'+key+'"]';
  const wait=(fn,what,...args)=>poll(()=>run(fn,...args),what,240);
  const visible=q=>wait(selector=>document.querySelector(selector)?.getClientRects().length,q,q);
  const click=selector=>run(q=>{
    const node=[...document.querySelectorAll(q)].find(item=>item.getClientRects().length);
    if(!node || node.matches(':disabled') || node.closest('[inert]'))
      throw Error('Unavailable '+q+' '+(document.querySelector('.cp-message:not([hidden])')?.textContent || ''));
    node.click();
  },selector);
  const idle=()=>wait(()=>!document.querySelector('.cp-dialog[aria-busy=true]') && !document.querySelector('#app').inert,
    'workbench transaction');
  const act=async(key,parent='')=>{await click(parent+' '+button(key));await idle();};
  const more=async key=>{await act('more-tools');await act(key,'.cp-more-menu');};
  const edit=(key,value)=>run((key,value)=>{
    const node=[...document.querySelectorAll('[data-cp-field="'+key+'"]')].find(item=>item.getClientRects().length);
    if(!node || node.disabled || node.closest('[inert]'))throw Error('Missing field '+key);
    node.value=String(value);
    if(node.value!==String(value))throw Error('No such option '+key);
    node.dispatchEvent(new Event(node.matches('select')?'change':'input',{bubbles:true}));
  },key,value);
  const current=()=>run(()=>TAStore.byId(TAUI.state.lib.chatPresets,document.querySelector('[data-cp-field=library]').value));
  const revision=()=>run(()=>TALibraryDB.revision());
  const message=()=>run(()=>[...document.querySelectorAll('.cp-dialog .cp-message:not([hidden])')].at(-1)?.textContent);
  const recipes=()=>run(()=>TAUI.state.lib.settings.customPresetRecipes);
  const choose=id=>click('[data-cp-block="'+id+'"]');
  const pick=id=>click('[data-cp-recipe="'+id+'"] input');
  const payload=()=>JSON.parse(JSON.parse(requests.at(-1).body).messages.at(-1).content);
  const sample=async name=>{
    const dir=process.env.QUILVORI_WORKBENCH_SAMPLES;
    if(!dir)return;
    await run(async()=>{
      for(const toast of document.querySelectorAll('#toasts .toast'))toast.dismissToast?.(true);
      await document.fonts.ready;
      return document.body.offsetHeight;
    });
    await delay(420);
    const {data}=await debug.sendCommand('Page.captureScreenshot',{format:'png',fromSurface:true,captureBeyondViewport:false});
    await fs.writeFile(path.join(dir,name+'.png'),Buffer.from(data,'base64'));
  };
  const size=async width=>{
    await debug.sendCommand('Emulation.setDeviceMetricsOverride',{width,height:940,deviceScaleFactor:1,mobile:false});
    await wait(w=>innerWidth===w,'viewport',width);
  };
  const theme=async(lang,scheme)=>{
    assert.equal(await run((lang,scheme)=>{
      TAI18n.save({lang});TAI18n.apply();
      const theme=TAUI.ensureTheme();theme.useRoomPalette=false;
      Object.assign(theme.vars,TARoomTheme.presets.find(p=>p.id===(scheme==='light'?'ivory-frost':'noir-couture')).vars);
      TAUI.applyTheme();TAUI.renderStage();
      document.getElementById('stage').scrollTop=0;
      return document.body.dataset.pageScheme;
    },lang,scheme),scheme);
  };
  const layout=async tag=>{
    const result=await run(async()=>{
      await document.fonts.ready;
      const nodes=[...document.querySelectorAll('html,#stage,.cp-native,.cp-editor-top,.cp-toolbar-split,.cp-block-actions,'+
        '.cp-hero,.cp-shelf-bar,.cp-dialog,.cp-more-menu,.cp-dialog-foot,.cp-body,.cp-template-card,.cp-recipe-card,'+
        '.cp-proposal-banner,.cp-saved-title,.cp-confirm,.cp-ai-cards,.cp-wizard,.cp-work-picker,.cp-feature,.cp-script-split,.cp-code,.cp-cart,.cp-grid,.cp-pills,.cp-chips,.cp-actions')];
      const visible=nodes.filter(n=>n.clientWidth);
      return {overflow:visible.filter(n=>{
        const rect=n.getBoundingClientRect();
        return n.scrollWidth>n.clientWidth+1 || rect.left < -1 || rect.right>innerWidth+1;
      }).map(n=>[n.className||n.id,n.scrollWidth,n.clientWidth,n.getBoundingClientRect().left]),
        motion:visible.filter(n=>n.matches('.qv-glass-panel')).map(n=>[getComputedStyle(n).animationName,getComputedStyle(n).transitionDuration]),
        off:document.documentElement.dataset.motion==='off',reduced:matchMedia('(prefers-reduced-motion: reduce)').matches};
    });
    assert.deepEqual(result.overflow,[],tag+' '+JSON.stringify(result.overflow));
    if(reduced)assert.ok(result.reduced);
    if(reduced || result.off){
      for(const style of result.motion)assert.deepEqual(style,['none','0s']);
    }
  };
  await win.loadFile(path.join(__dirname,'../../prompts.html'));
  await waitForWorkbench(run,'prompts');debug.attach('1.3');
  await run(async origin=>{
    await NIJANModel.ready;
    TAI18n.save({lang:'zh',bootAnimation:'off'});TAI18n.apply();
    TAWorkspace.dismissBootSplash();
    NIJANModel.save({providerId:'custom',protocol:'chat',baseUrl:origin+'/v1',useDesktopProxy:false,
      key:'test-only',model:'sample-writer',contextWindow:128000,reasoningEffort:'none'});
    const fast=NIJANModel.duplicateProfile('default','速读');
    NIJANModel.save({model:'sample-reader',contextWindow:128000});
    NIJANModel.selectProfile('default');NIJANModel.setFastProfile(fast);
    await NIJANModel.flushCredentials();
    const lib=TAStore.emptyLibrary();
    const doc=TAChatPresetCatalog.instantiate('mystery_pacing',{name:'雨港来信 · 叙事规则'});
    doc.id=0;
    const extra=[{identifier:0,name:'雨夜来信',content:'Keep the sender unknown.',role:'system'},
      {identifier:'00',name:'作者手记',content:'PRIVATE_DO_NOT_SEND',role:'system'},
      {identifier:'divider',name:'=== 分界 ===',content:''},
      {identifier:'credential',name:'资料',content:'api_key=TEST_DO_NOT_SEND',role:'system'}];
    doc.prompts.push(...extra);
    doc.prompts.find(p=>p.identifier==='knowledge').content='Original boundary.';
    const order=doc.prompt_order[0].order;
    order.push(...extra.map(({identifier})=>({identifier,enabled:false})));
    doc.prompt_order[0].character_id=0;doc.meta.activeScopeId=0;
    doc.prompt_order.push({character_id:'00',order:structuredClone(order)});
    doc.meta.noSendIdentifiers=['00'];doc.meta.lockedIdentifiers=['player_agency'];
    lib.chatPresets=[doc];
    lib.characters=[{...TACharacterEditor.create(),id:0,name:'雾岛遥',embeddedBookId:'0',description:'海港的侦探。',
      system_prompt:'Check the tide.',stMetadata:{extensions:{depth_prompt:{prompt:'Follow clues.',depth:0,role:1}}}}];
    lib.worldBooks=[{id:0,name:'镜湾',entries:[{id:'0',comment:'灯塔',content:'鹿鸣港停电了。',keys:['港口']},
      {id:'00',comment:'栈桥',content:'OMIT_ENTRY',keys:['木桥']}]}];
    lib.personas=[{id:0,profile:'sample',avatarKey:'visitor.png',name:'林池',description:'谨慎的旅人。'}];
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);
    TAUI.renderStage();
  },origin);
  const script={type:'script',id:0,name:'雨港手帐 · 示例',enabled:true,
    button:{buttons:[{name:'打开手帐',visible:true},{name:'收起面板',visible:false}]},
    content:['// === 初始化面板 ===','window.p10Executed = true; document.body.appendChild(panel);',
      '// --- 远端资料 ---','fetch("https://examples.invalid/private?key=HIDDEN_QUERY");',
      'const api_key="NEVER_SHOW"; // search_here','const picture="data:image/png;base64,'+'B'.repeat(512)+'";',
      '// 3. 预设与规则','getPreset(); getTavernRegexes(); localStorage.getItem("sample");'].join('\n')};
  await run(data=>{TAUI.pickFile=async()=>new File([JSON.stringify(data)],'sample.json',{type:'application/json'});},script);
  await size(1440);
  // Initialize the theme before measuring any read-only interaction.
  await run(async()=>{TAUI.ensureTheme();await TAUI.flush();});
  const initial=await revision();
  await act('ai-hub');await visible('.cp-wizard');await act('ai-home');
  assert.equal(await run(()=>document.querySelectorAll('.cp-ai-card:disabled').length),5);
  await act('ai-close');
  await click('[data-cp-open="0"]');
  assert.deepEqual(await run(()=>[...document.querySelectorAll('.cp-focus-actions button')].map(b=>b.dataset.cp)),
    ['ai-hub','structure','stitch','import','sync']);
  assert.ok(await run(()=>document.querySelectorAll('.cp-editor-id input').length===1 &&
    document.querySelector('.cp-switch [data-cp-field=library]').value==='0' &&
    document.querySelector('[data-cp-field=noSendIdentifiers]').closest('label').textContent.includes('仅本地保留') &&
    !document.querySelector('.cp-native').textContent.includes('不送模')));
  await act('more-tools');
  assert.deepEqual(await run(()=>[...document.querySelectorAll('.cp-more-menu button small')].map(n=>n.parentNode.dataset.cp)),
    ['open-recipes','open-templates','save-as-template','export','duplicate','history','undo','migrate','assets','new','delete-preset']);
  assert.ok(await run(()=>document.querySelector('.cp-focus-actions [data-cp=import]').title===TAUI.t('检查文件并另存到书架')));
  await wait(()=>document.activeElement.closest('.cp-more-menu'),'menu focus');
  for(const type of ['keyDown','keyUp'])await debug.sendCommand('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await wait(()=>!document.querySelector(':popover-open') && document.activeElement.dataset.cp==='more-tools','menu escape');
  await act('more-tools');await visible(':popover-open');
  for(const type of ['mousePressed','mouseReleased'])
    await debug.sendCommand('Input.dispatchMouseEvent',{type,x:4,y:4,button:'left',clickCount:1});
  await wait(()=>!document.querySelector(':popover-open'),'menu light dismiss');
  await run(()=>{TAI18n.save({motion:'off'});TAI18n.apply();});
  assert.ok(await run(()=>document.documentElement.dataset.motion==='off'));
  await act('ai-hub');await layout('motion off');await act('ai-close');
  await run(()=>{TAI18n.save({motion:'full'});TAI18n.apply();});

  const languages=['zh','en','ja','ru','ko','th'],translated=new Set();
  for(const width of [1440,390]){
    await size(width);
    for(const scheme of ['light','dark'])for(const lang of languages){
      const tag=width+'-'+scheme;
      await theme(lang,scheme);
      await act('back-shelf');await layout('shelf '+tag+' '+lang);
      await click('[data-cp-open="0"]');
      const capture=lang==='zh' && ((width===1440)===(scheme==='light'));
      const reverse=lang==='zh' && !capture;
      await layout('editor '+tag+' '+lang);
      if(capture)await sample('01-editor-'+tag);
      await act('more-tools');
      await layout('menu '+tag+' '+lang);
      if(lang==='zh')assert.ok(await run(()=>{
        const menu=document.querySelector('.cp-more-menu');
        return menu.scrollHeight<=menu.clientHeight+1;
      }),tag+' clipped menu');
      if(reverse)await sample('02-tools-'+tag);
      await act('open-templates','.cp-more-menu');
      assert.equal(await run(()=>document.querySelectorAll('.cp-template-card').length),5);
      await layout('templates '+tag+' '+lang);
      if(capture)await sample('03-templates-'+tag);
      await act('close');
      await act('open-recipes','.cp-scope-bar');
      assert.equal(await run(()=>document.querySelectorAll('.cp-categories button').length),5);
      await pick('first_person');await pick('second_person');
      assert.ok(await run(()=>!document.querySelector('[data-cp-recipe=first_person] input').checked &&
        document.querySelector('[data-cp-recipe=second_person] input').checked && document.querySelector('.cp-cart [role=status]').textContent));
      await click('[data-category=guardrails]');await pick('knowledge');
      await layout('recipes '+tag+' '+lang);
      if(reverse)await sample('04-blocks-'+tag);
      await act('close');
      await act('import');await visible('.cp-script-inspector');
      assert.ok(await run(()=>document.querySelectorAll('[data-feature]').length===6 &&
        document.querySelector('.cp-script-inspector').textContent.includes('打开手帐')));
      await click('[data-cp-line="3"]');
      await visible('[data-cp-hit="3"]');
      await edit('script-search','SEARCH_HERE');await act('search-script');
      const text=await run(()=>document.querySelector('.cp-script-inspector').textContent);
      assert.match(text,/examples\.invalid/);assert.match(text,/image\/png/);assert.match(text,/\[redacted\]/);
      assert.doesNotMatch(text,/HIDDEN_QUERY|NEVER_SHOW|B{128}|base64|\/private/);
      assert.ok(await run(()=>!window.p10Executed && !!document.querySelector('[data-cp-hit="5"][data-no-translate]') &&
        !document.querySelector('.cp-script-inspector :is(img,video,iframe,script)')));
      await layout('inspector '+tag+' '+lang);
      if(capture)await sample('05-script-'+tag);
      await act('close');
      await act('ai-hub');
      const titles=await run(()=>[...document.querySelectorAll('aside.cp-ai-drawer .cp-ai-card strong')].map(el=>el.textContent));
      assert.equal(titles.length,6);translated.add(titles.join('/'));
      await layout('assistant '+tag+' '+lang);
      if(reverse)await sample('06-assistant-'+tag);
      await act('architect');await click('[data-cp=genre-chip]:nth-child(4)');
      await click('.cp-work-picker summary');await edit('work-card','0');
      assert.equal(await run(()=>document.querySelector('[data-cp-field=work-book]').value),'0');
      await layout('wizard references '+tag+' '+lang);
      await act('wizard-next');await click(field('pain-point')+'[value=cliche]');
      await layout('wizard symptoms '+tag+' '+lang);
      await act('wizard-next');await click('[data-cp=pov-chip]');
      await layout('wizard options '+tag+' '+lang);
      await act('ai-close');
    }
  }
  assert.equal(translated.size,6);assert.equal(await revision(),initial);
  assert.equal(requests.length,0);assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
  console.log('Five primary actions, menu focus, six locales, 24 layouts, three-step wizard and static script inspection passed.');
  await size(1440);await theme('zh','light');
  assert.equal(await revision(),initial);
  const tr=key=>run(key=>TAUI.t(key),key);
  const docById=id=>run(id=>TAStore.byId(TAUI.state.lib.chatPresets,id),id);
  const marketplace=()=>act('open-recipes','.cp-scope-bar');
  const snapshot=()=>run(async()=>(await TAChatPresetHistory.read()).snapshots);
  const blocked=async()=>{
    assert.ok(await run(()=>['explain-block','revise-block','save-recipe'].every(key=>
      !document.querySelector('[data-cp="'+key+'"]:enabled'))));
  };
  await choose('00');await blocked();
  assert.ok(await run(()=>document.querySelector('.cp-block-actions').textContent.includes('仅本地保留')));
  for(const id of ['chatHistory','divider']){await choose(id);await blocked();}
  await choose('credential');await act('save-recipe');await act('confirm-recipe');
  assert.equal(await message(),await tr('chatPreset.badRecipe'));
  assert.equal(await recipes(),undefined);assert.equal(await revision(),initial);
  await act('close');await click(field('noSendIdentifiers'));
  await choose(0);await act('explain-block');
  assert.ok(await run(()=>!document.querySelector('.cp-ai-drawer') &&
    document.getElementById('toasts').textContent.includes(TAUI.t('请先保存或放弃编辑。'))));
  assert.equal(requests.length,0);
  await act('save');await idle();
  assert.deepEqual((await current()).meta.noSendIdentifiers,['00','credential']);
  await choose(0);
  const explanation={summary:'Withhold the sender.',whatItControls:'Identity.',impactIfDisabled:'Early reveal.',tips:['Add a clue.']};
  answers.push(explanation);
  await act('explain-block');
  assert.equal(requests.length,1,await message());
  assert.equal(JSON.parse(requests[0].body).model,'sample-reader');
  assert.equal(payload().target.identifier,0);assert.equal(payload().scopeId,0);
  assert.equal(payload().target.content,'Keep the sender unknown.');
  assert.deepEqual(await run(()=>[...document.querySelectorAll('[data-cp-proposal=explain_block] [data-no-translate]')]
    .map(n=>n.textContent)),[explanation.summary,explanation.whatItControls,explanation.impactIfDisabled,...explanation.tips],await message());
  await act('ai-home');await act('explain_block');
  assert.ok(await run(()=>['00','chatHistory','divider','credential'].every(id=>
    !document.querySelector('[data-cp-field=explain-id] option[value="'+id+'"]'))));
  await edit('explain-id','knowledge');await act('ai-close');
  await act('save-recipe');await edit('recipe-name','密信');await edit('recipe-category','guardrails');
  await act('confirm-recipe');
  const [saved]=await recipes();
  assert.deepEqual(saved,{id:saved.id,name:'密信',role:'system',category:'guardrails',placement:'before_history',
    content:'Keep the sender unknown.'});
  console.log('Single-block privacy, dirty drafts, fast model, raw explanations and safe recipe capture passed.');

  await marketplace();await act('my-recipes');await pick(saved.id);
  await act('new-recipe');await edit('recipe-name','环境音');await edit('recipe-content','Use ambient sounds.');
  await edit('recipe-position','at_depth');await edit('recipe-depth',0);await edit('recipe-order',23);
  await act('confirm-recipe');
  const [,made]=await recipes();
  assert.equal(made.depth,0);assert.equal(made.order,23);
  const customCard='[data-cp-recipe="'+made.id+'"]';
  await act('edit-recipe',customCard);await edit('recipe-position','after_history');
  await edit('recipe-content','Use distant bells.');await act('confirm-recipe');
  const [,changed]=await recipes();
  assert.equal(changed.content,'Use distant bells.');assert.equal(changed.placement,'after_history');
  assert.ok(!('depth' in changed || 'order' in changed));
  await act('delete-recipe',customCard);
  assert.equal((await recipes()).length,2);
  await act('confirm-delete-recipe');assert.deepEqual(await recipes(),[saved]);
  assert.ok(await run(()=>document.querySelector('[data-cp-field=recipe-id]').checked));
  await act('assemble-preset');await edit('assembled-name','信封');
  const start=performance.now();await act('confirm-assemble');
  console.log('Offline preset assembly, including commit and render (ms):',Math.round(performance.now()-start));
  const assembled=await current();
  assert.ok(!assembled.meta.isTemplate && assembled.name==='信封' &&
    assembled.prompts.some(p=>p.identifier===saved.id && p.content===saved.content));
  await marketplace();await act('my-recipes');await act('delete-recipe');await act('confirm-delete-recipe');
  assert.equal(await run(()=>Object.hasOwn(TAUI.state.lib.settings,'customPresetRecipes')),false);
  assert.deepEqual(await current(),assembled);
  await act('official-recipes');
  const ids=new Set();
  for(const key of ['pov','guardrails','prose','dialogue','layout']){
    await click('[data-category='+key+']');
    const rows=await run(()=>[...document.querySelectorAll('[data-cp-recipe]')].map(card=>
      [card.dataset.cpRecipe,card.querySelector('pre[data-no-translate]')?.textContent]));
    assert.ok(rows.length>0);for(const [id,body] of rows){assert.ok(body);ids.add(id);}
  }
  assert.equal(ids.size,24);
  await click('[data-category=pov]');await pick('first_person');await act('clear-recipes');
  assert.ok(await run(()=>[...document.querySelectorAll('.cp-cart button')].every(n=>n.disabled)));
  await pick('first_person');await pick('second_person');
  await act('assemble-template');await edit('assembled-name','潮声');await edit('assembled-summary','第二人称');
  await act('confirm-assemble');
  const assembledPin=await current();
  assert.equal(assembledPin.meta.isTemplate,true);assert.equal(assembledPin.meta.templateSummary,'第二人称');
  assert.ok(assembledPin.prompts.some(p=>p.identifier==='second_person') &&
    !assembledPin.prompts.some(p=>p.identifier==='first_person'));
  await edit('library','0');
  const base=await current(),historyBefore=await snapshot();
  await marketplace();await pick('player_agency');await act('append-recipes');
  await visible(button('apply-recipes'));await edit('recipe-policy','overwrite');
  assert.ok(await run(()=>!document.querySelector('[data-cp=apply-recipes]') &&
    document.querySelector('[data-cp-dialog=append-recipes]').textContent.includes(TAUI.t('chatPreset.locked'))));
  await act('close','[data-cp-dialog=append-recipes]');await act('clear-recipes');
  await click('[data-category=guardrails]');await pick('knowledge');await act('append-recipes');
  await edit('recipe-policy','overwrite');
  assert.match(await run(()=>document.querySelector('[data-cp-impact]')?.textContent),/00/);
  // This fixture moved the catalog scope. Stale shortcuts require an explicit decision.
  await act('apply-recipes');
  assert.equal(await message(),await tr('请先确认如何处理失效引用。'));
  assert.deepEqual(await current(),base);
  await edit('references','keep');await act('apply-recipes');
  const updated=await current();
  assert.notEqual(updated.prompts.find(p=>p.identifier==='knowledge').content,'Original boundary.',await message());
  assert.deepEqual(updated.prompt_order[1],base.prompt_order[1]);
  assert.equal((await snapshot()).length,historyBefore.length+1);
  await more('undo');await poll(async()=>JSON.stringify(await current())===JSON.stringify(base),'undo append');
  assert.deepEqual(await current(),base);
  console.log('All 24 recipes, exclusive cart, personal CRUD, assembly, locked overwrite, shared impact and undo passed.');

  await act('back-shelf');
  assert.deepEqual(await run(()=>[...document.querySelectorAll('.cp-hero-actions button')].map(n=>n.dataset.cp)),
    ['open-templates','open-recipes','ai-hub','import','shelf-deliver','new']);
  await act('open-templates');
  const official=await run(()=>TAChatPresetCatalog.get(TAChatPresetCatalog.list()[0].id));
  await click('.cp-template-card summary');
  assert.ok(await run(()=>document.querySelector('.cp-template-card details[open]').textContent.length>20));
  await act('use-template');const copy=await current();
  assert.notEqual(copy.id,official.id);assert.ok(!copy.meta.isTemplate);assert.deepEqual(copy.prompts,official.prompts);
  await more('open-templates');await act('copy-template');const pin=await current();
  assert.ok(pin.meta.isTemplate && pin.meta.templateSummary);
  assert.notEqual(pin.id,copy.id);assert.deepEqual(pin.prompts,copy.prompts);
  await more('open-templates');await act('my-templates');await act('blank-template');
  await edit('template-name','空白母版');await edit('template-note','草案');await act('confirm-template');
  const blank=await current();
  assert.ok(blank.meta.isTemplate && blank.meta.templateSummary==='草案');
  assert.ok(await run(()=>document.querySelector('.cp-template-mode').textContent.includes('母版编辑模式')));
  for(const invalid of ['a'.repeat(401),'api_key=FAKE']){
    await edit('template-summary',invalid);await act('save');
    assert.deepEqual(await current(),blank);
  }
  await edit('template-summary','沿用港湾叙事风格');await edit('name','港湾母版');await act('save');
  const edited=await current();
  assert.equal(edited.meta.templateSummary,'沿用港湾叙事风格');assert.equal(edited.name,'港湾母版');
  await act('derive-template','.cp-template-mode');
  const derived=await current();
  assert.equal(derived.meta.derivedFrom,blank.id);assert.ok(!derived.meta.isTemplate && !derived.meta.templateSummary);
  assert.deepEqual(derived.prompts,edited.prompts);assert.deepEqual(await docById(blank.id),edited);
  await more('save-as-template');await edit('template-name','保留副本');await act('confirm-template');
  const savedPin=await current();assert.ok(savedPin.meta.isTemplate);assert.notEqual(savedPin.id,derived.id);
  await act('back-shelf');await edit('shelf-filter','template');
  assert.ok(await run(id=>{
    const card=document.querySelector('[data-cp-card="'+id+'"]');
    return card.querySelector('.cp-card-tags').textContent.includes('我的母版') &&
      card.querySelector('p[data-no-translate]').textContent==='沿用港湾叙事风格' &&
      !document.querySelector('[data-cp-card="0"]');
  },blank.id));
  await edit('shelf-filter','work');
  assert.ok(await run(id=>!!document.querySelector('[data-cp-card="0"]') && !document.querySelector('[data-cp-card="'+id+'"]'),blank.id));
  await act('open-templates');await act('my-templates');
  await act('edit-template','[data-cp-template="'+blank.id+'"]');assert.deepEqual(await current(),edited);
  const beforeUnmark=await snapshot();
  await more('unmark-template');assert.deepEqual(await current(),edited);await act('confirm-unmark');
  const work=await current();
  assert.equal(work.id,edited.id);assert.ok(!('isTemplate' in work.meta));assert.deepEqual(work.prompts,edited.prompts);
  assert.equal((await snapshot()).length,beforeUnmark.length+1);
  assert.deepEqual(await run(id=>TAChatPresetCatalog.get(id),official.id),official);
  assert.deepEqual(await docById(0),base);assert.equal(requests.length,1);
  await edit('library','0');await choose(0);
  console.log('Official copies, blank and saved templates, shelf filters, safe edits, derivation and unpin passed.');

  const reference=async(mode,manual=true)=>{
    await click('.cp-work-picker summary');await edit('work-card',0);await edit('work-persona',0);
    assert.deepEqual(await run(()=>['work-book','work-mode','work-range'].map(key=>
      document.querySelector('[data-cp-field="'+key+'"]').value)),['0','dedicated','auto']);
    if(manual){await edit('work-range','selected');await click(field('work-entry')+'[value="0"]');}
    await edit('work-mode',mode);
  };
  const budget=()=>run(()=>document.querySelector('[data-cp-budget] strong')?.textContent);
  for(const language of ['en_strong','bilingual','zh_only']){
    const dedicated=language!=='bilingual',mode=dedicated?'dedicated':'genre_generic';
    await act('ai-hub');await act('architect');await act('wizard-next');
    assert.equal(await message(),await tr('请先选择或填写题材。'));
    await click('[data-cp=genre-chip]:nth-child(4)');await click(field('target-model-family')+'[value=claude]');
    await reference(mode);
    await act('wizard-next');assert.equal(await run(()=>document.querySelectorAll('[data-cp-field=pain-point]').length),10);
    await click(field('pain-point')+'[value=ooc]');await click(field('pain-point')+'[value=impersonation]');
    await act('wizard-next');await act('wizard-back');await act('wizard-next');
    await act('pov-chip');await click(field('length-feel')+'[value=short]');
    assert.equal(await run(()=>document.querySelector('[data-cp-field=rule-language]').value),'en_strong');
    await edit('rule-language',language);await edit('brief-freeNote','多留线索。');
    await act('inspect-architect');
    const scope=await budget();
    assert.ok(scope?.includes(dedicated?'作品专配':'同题材通用'),await message());
    if(dedicated)for(const name of ['镜湾','林池','雾岛遥'])assert.ok(scope.includes(name),scope);
    const plan={name:'潮汐 · '+language,summary:'灯塔来信',
      blocks:[{name:'Voice',role:'system',placement:'main',content:'Keep clues consistent.'}]};
    answers.push(plan);await act('request-architect');
    const {brief,workContext}=payload();
    assert.equal(JSON.parse(requests.at(-1).body).model,'sample-writer');
    assert.deepEqual(brief,{genre:'悬疑推理',targetModelFamily:'claude',painPoints:['impersonation','ooc'],pov:'第三人称限知',
      lengthFeel:'short',ruleLanguage:language,detailLevel:'standard',freeNote:'多留线索。'});
    assert.equal(workContext.mode,mode);assert.equal(workContext.summary.includedEntries,1);
    assert.equal(workContext.summary.totalEntries,2);
    assert.equal(await run(()=>!!document.querySelector('[data-cp-field=link-works]')),dedicated,await message());
    if(dedicated){
      assert.equal(workContext.cardDirectives.system_prompt,'Check the tide.');
      assert.equal(workContext.card.name,'雾岛遥');assert.equal(workContext.persona.name,'林池');
      assert.equal(workContext.book.entries[0].content,'鹿鸣港停电了。');
      if(language==='en_strong')await click(field('link-works'));
    }else{
      assert.doesNotMatch(requests.at(-1).body,/镜湾|林池|雾岛遥|鹿鸣港|Check the tide|Follow clues/);
      assert.ok(workContext.card.traits && !workContext.cardDirectives);
    }
    const asTemplate=language!=='zh_only';
    await act(asTemplate?'pin-architect':'apply-architect');
    const doc=await current();
    assert.equal(doc.name,plan.name,await message());assert.equal(!!doc.meta.isTemplate,asTemplate);
    if(asTemplate)assert.equal(doc.meta.templateSummary,plan.summary);
    assert.deepEqual(doc.meta.linkedWorks,language==='en_strong'?{characterIds:[0],worldBookIds:[0],personaIds:[0]}:undefined);
  }
  await edit('library',0);
  await act('ai-hub');await act('prescribe');await click(field('symptom'));
  await edit('rule-language','bilingual');await reference('genre_generic',false);
  await act('inspect-prescribe');assert.match(await budget(),/同题材通用/);
  answers.push({summary:'Check pacing.',prescriptions:[{action:'toggle_hint',target:0,suggestedEnabled:true,
    title:'Enable clue',reason:'Give a hint.'}]});
  await act('request-prescribe');
  assert.equal(payload().ruleLanguage,'bilingual');assert.equal(payload().workContext.mode,'genre_generic');
  assert.ok(await run(()=>!!document.querySelector('[data-cp-hint="0"]')),await message());
  await act('ai-close');
  console.log('Three rule languages, dedicated links, anonymized works, manual entries and prescription shared options passed.');

  const pending=async key=>{
    let response;
    answers.push(res=>{response=res;});
    await click(button(key));
    await poll(()=>!!response,'loopback request '+key);
    return response;
  };
  const legacyKey='quilvori.chatPresetProposal.v1';
  const key=legacyKey+':'+await run(()=>TALibraryDB.identity());
  const stored=()=>run(key=>JSON.parse(localStorage.getItem(key) || sessionStorage.getItem(key)),key);
  const unloadBlocked=()=>run(()=>!dispatchEvent(new Event('beforeunload',{cancelable:true})));
  const decide=async id=>{
    const selector='#modal-root .cp-confirm [data-act="'+id+'"]';
    await visible(selector);
    assert.ok(await run(q=>{
      const button=document.querySelector(q),rect=button.getBoundingClientRect();
      return document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2)?.closest('button')===button;
    },selector),'confirmation must be above the nonmodal drawer');
    await click(selector);await idle();
  };
  const reviewLocked=async kind=>{
    assert.ok(await run(kind=>{
      const drawer=document.querySelector('.cp-ai-drawer'),picker=drawer.querySelector('[data-profile-picker]');
      const foot=picker.closest('.cp-dialog-foot'),fields=foot.previousElementSibling;
      return !!drawer.querySelector('[data-cp-proposal='+kind+'] [data-cp-proposal-banner]') &&
        fields.inert && fields.hidden && !fields.getClientRects().length && !foot.getClientRects().length &&
        TAChatPresetAIPanel.hasPendingProposal() && !TABgTaskTray.running();
    },kind),'proposal review hides and locks request controls');
    assert.ok(await unloadBlocked());
    assert.equal((await stored())?.kind,kind);
  };
  const revise=async()=>{
    await choose(0);await act('revise-block');await edit('revise-mode','slim');
    assert.deepEqual(await run(()=>[...document.querySelectorAll('[data-cp-field=revise-id]:checked')].map(n=>n.value)),['0']);
  };
  await revise();await act('inspect-revise');
  const stopped=await pending('request-revise');
  assert.ok(!('ruleLanguage' in payload()) && !('workContext' in payload()));
  await act('ai-minimize');await visible('.qv-bg-task[data-status=running]');
  await visible('[data-toast-id=preset-ai-minimized]');
  await click(button('ai-hub'));await visible('[data-cp-dialog=revise][aria-busy=true]');
  await act('ai-close');
  await poll(()=>stopped.destroyed,'drawer close aborts HTTP');
  assert.ok(await run(()=>!TABgTaskTray.running() && !document.querySelector('.qv-bg-task,.cp-ai-drawer')));

  const response={mode:'slim',summary:'Shortened.',changes:[{identifier:0,content:'Keep it secret.'}]};
  await revise();await reference('dedicated');await edit('rule-language','zh_only');
  await act('inspect-revise');assert.match(await budget(),/镜湾/);
  const beforeEdit=requests.length;
  await run(async()=>{
    const lib=structuredClone(TAUI.state.lib);
    TAStore.byId(lib.characters,'0').system_prompt='Review the new directive.';
    await TAUI.commitLibrary(lib);
  });
  await act('request-revise');
  assert.equal(await message(),await tr('chatPreset.stale'));
  assert.equal(requests.length,beforeEdit,'changed work cannot pass a previous preflight');
  await act('inspect-revise');
  const delayed=await pending('request-revise');
  assert.equal(payload().workContext.cardDirectives.system_prompt,'Review the new directive.');
  assert.equal(payload().ruleLanguage,'zh_only');assert.equal(payload().workContext.card.name,'雾岛遥');
  assert.equal(payload().targets[0].identifier,0);
  for(const page of ['characters','lore']){
    await run(page=>{TAUI.go(page);},page);await visible('.qv-bg-task[data-status=running]');
    assert.ok(await run(page=>TAUI.state.route===page && TABgTaskTray.running() && !document.querySelector('.cp-ai-drawer'),page));
    assert.ok(await run(()=>!document.querySelector('[data-toast-id=preset-ai-minimized]')));
    assert.ok(!delayed.destroyed);
  }
  await run(async()=>{
    const lib=structuredClone(TAUI.state.lib);
    TAStore.byId(lib.chatPresets,'0').prompts.find(p=>p.identifier===0).content='User edit while away.';
    await TAUI.commitLibrary(lib);
  });
  const editedElsewhere=await docById(0),concurrentRevision=await revision();
  respond(delayed,response);
  await visible('.qv-bg-task[data-status=ready]');
  assert.ok(await run(()=>document.querySelector('#toasts [data-toast-id^=bg-task-]')?.textContent.includes('查看结果')));
  assert.ok(await run(()=>!document.querySelector('[data-toast-id=preset-ai-minimized]')));
  await click('.qv-bg-open');await visible('[data-cp-proposal=revise]');
  assert.ok(await run(()=>TAUI.state.route==='prompts' && !document.querySelector('dialog:modal') &&
    document.querySelector('[data-cp-proposal=revise]').textContent.includes('Keep it secret.')));
  await act('apply-revise');assert.equal(await message(),await tr('chatPreset.stale'));
  assert.deepEqual(await docById(0),editedElsewhere);assert.equal(await revision(),concurrentRevision);
  await reviewLocked('revise');
  await act('ai-close');await visible('.cp-confirm');
  await sample('proposal-close');
  await decide('keep');await visible(button('apply-revise'));
  await act('ai-close');await decide('minimize');await visible('.qv-bg-task[data-status=ready]');
  assert.ok(await unloadBlocked());
  await visible('[data-toast-id=preset-ai-minimized] .toast-action');
  await click('.qv-bg-close');await decide('keep');await visible('.qv-bg-task[data-status=ready]');
  await click('.qv-bg-close');await decide('open');await visible(button('apply-revise'));
  assert.ok(await run(()=>!document.querySelector('[data-toast-id=preset-ai-minimized]')));
  await act('ai-close');await decide('discard');
  assert.equal(await stored(),null);
  assert.ok(!await unloadBlocked());

  await revise();await act('inspect-revise');
  const live=await pending('request-revise');
  await act('ai-minimize');respond(live,response);await visible('.qv-bg-task[data-status=ready]');
  await act('ai-hub');await visible('[data-cp-proposal=revise]');
  await edit('name','仍在编辑');await act('apply-revise');
  assert.equal(await message(),await tr('请先保存或放弃编辑。'));
  assert.deepEqual(await current(),editedElsewhere);await act('discard');
  await act('apply-revise');
  assert.equal((await current()).prompts.find(p=>p.identifier===0).content,'Keep it secret.',await message());
  assert.ok(await run(()=>!TABgTaskTray.running() && !document.querySelector('.qv-bg-task,.cp-ai-drawer')));
  for(const request of requests)assert.doesNotMatch(request.body,/PRIVATE_DO_NOT_SEND|TEST_DO_NOT_SEND|OMIT_ENTRY|NEVER_SHOW/);
  assert.equal(requests.length,8);
  console.log('Running and ready restore, cancellation, navigation, concurrent edits and clean adoption passed.');

  const plan={name:'独立构建',summary:'沿海题材',blocks:[
    {name:'Setting',role:'system',placement:'main',content:'Describe the coast.'}]};
  const startPlan=async(withWork=false)=>{
    await act('ai-hub');await act('architect');await act('genre-chip');
    if(withWork)await reference('dedicated');
    await act('wizard-next');await act('wizard-next');await act('inspect-architect');
    return pending('request-architect');
  };
  const changeCard=async description=>{
    await run(()=>{TAUI.go('characters');});
    await visible('.qv-bg-task[data-status=running]');
    await run(async description=>{
      const lib=structuredClone(TAUI.state.lib);
      TAStore.byId(lib.characters,'0').description=description;
      await TAUI.commitLibrary(lib);
    },description);
  };
  const restore=async(res,answer,kind)=>{
    respond(res,answer);
    await visible('.qv-bg-task[data-status=ready]');await click('.qv-bg-open');
    await visible('[data-cp-proposal='+kind+']');await idle();
  };
  // An already sent projection is independent of later edits to its references.
  const original=await current(),refPlan=await startPlan(true);
  assert.equal(payload().workContext.card.description,'海港的侦探。');
  await changeCard('新描述。');await restore(refPlan,plan,'architect');
  await click(field('link-works'));await act('apply-architect');
  const generated=await current();
  assert.notEqual(generated.id,original.id,await message());assert.equal(generated.name,plan.name);
  assert.deepEqual(generated.meta.linkedWorks,{characterIds:[0],worldBookIds:[0],personaIds:[0]});
  assert.deepEqual(await docById(original.id),original);await edit('library',0);

  await revise();await reference('dedicated');await act('inspect-revise');
  const refEdit=await pending('request-revise');
  assert.equal(payload().workContext.card.description,'新描述。');
  await act('ai-minimize');await click(button('explain-block'));
  await visible('[data-cp-dialog=revise][aria-busy=true]');
  assert.ok(!refEdit.destroyed);
  await changeCard('第二版描述。');
  await restore(refEdit,{mode:'slim',changes:[{identifier:0,content:'Let it rain.'}]},'revise');
  const sentBeforeShortcut=requests.length;
  await act('ai-minimize');await act('explain-block');
  assert.equal(await message(),await tr('请先处理当前提案，或关闭助手后再切换工具。'));
  assert.equal(requests.length,sentBeforeShortcut);
  assert.ok(await run(()=>document.querySelector('[data-cp-proposal=revise]').textContent.includes('Let it rain.')));
  await act('apply-revise');
  assert.equal((await current()).prompts.find(p=>p.identifier===0).content,'Let it rain.',await message());

  await act('ai-hub');await act('prescribe');await click(field('symptom'));
  await reference('dedicated');await act('inspect-prescribe');
  const refAdvice=await pending('request-prescribe');
  assert.equal(payload().workContext.card.description,'第二版描述。');
  await changeCard('保存后的新描述。');
  await restore(refAdvice,{summary:'Clarify the limit.',prescriptions:[{action:'edit',target:'knowledge',
    title:'Knowledge',reason:'Limit what is known.',content:'Describe only what is seen.'}]},'prescribe');
  await act('apply-prescribe');
  assert.equal((await current()).prompts.find(p=>p.identifier==='knowledge').content,'Describe only what is seen.',await message());
  assert.equal(await run(()=>TAStore.byId(TAUI.state.lib.characters,'0').description),'保存后的新描述。');

  // A new design has no source preset. Saving a different preset cannot invalidate it.
  await act('ai-hub');await act('architect');await act('ai-home');
  assert.ok(await run(()=>!document.querySelector('.cp-ai-card[data-cp=revise]').disabled));
  await act('ai-close');
  const separate=await startPlan();
  assert.ok(await run(()=>!document.querySelector('.cp-ai-drawer .cp-dialog-head-left .cp-badge')));
  await act('ai-minimize');await edit('name','原预设已改名');await act('save');
  const renamed=await current();
  assert.equal(renamed.name,'原预设已改名');assert.equal(renamed.id,0);
  await restore(separate,plan,'architect');assert.notEqual(await message(),await tr('chatPreset.stale'));
  await act('pin-architect');
  const pinned=await current();
  assert.ok(pinned.meta.isTemplate && pinned.id!==renamed.id,await message());
  assert.equal(pinned.meta.templateSummary,plan.summary);assert.deepEqual(await docById(0),renamed);

  const bad=await startPlan();
  respond(bad,{...plan,summary:'Bell\u0007signal'});await idle();await act('pin-architect');
  const safe=await current();
  assert.ok(safe.id!==pinned.id && safe.meta.isTemplate && !('templateSummary' in safe.meta),await message());
  assert.ok(safe.prompts.some(p=>p.content===plan.blocks[0].content));
  console.log('Post-send card edits, pending proposal protection, independent designs and unsafe summary omission passed.');

  // Finished read-only results can be replaced by a new block or a structure diagnosis.
  await edit('library',0);await choose(0);answers.push(explanation);await act('explain-block');
  assert.equal(payload().target.identifier,0);
  await act('ai-minimize');await act('ai-hub');await visible('[data-cp-proposal=explain_block]');
  await choose('knowledge');const before=requests.length;
  answers.push({...explanation,summary:'Limit knowledge.'});await act('explain-block');
  assert.equal(requests.length,before+1);assert.equal(payload().target.identifier,'knowledge');
  assert.equal(await run(()=>document.querySelector('[data-cp-proposal=explain_block] p').textContent),'Limit knowledge.');
  await act('structure');await act('diagnose');
  assert.ok(await run(()=>!!document.querySelector('[data-cp-dialog=diagnose] [data-cp-budget]')));
  assert.equal(requests.length,before+1,'diagnosis requires confirmation');
  answers.push({summary:'No issues.',findings:[]});await act('request-diagnose');
  await visible('[data-cp-diagnosis]');await act('revise-block');
  assert.equal(await run(()=>document.querySelector('[data-cp-field=revise-id]:checked').value),'knowledge');
  await act('ai-close');

  // Old cards can carry the only book ID in their source. Zero must survive the fallback.
  await run(async()=>{
    const lib=structuredClone(TAUI.state.lib);
    delete lib.characters[0].embeddedBookId;
    lib.characters[0].source={embeddedBookId:0};
    await TAUI.commitLibrary(lib);
  });
  const linked=await startPlan(true);
  assert.equal(payload().workContext.summary.bookName,'镜湾');
  await act('ai-minimize');
  await run(async()=>{await TAUI.commitLibrary({...TAUI.state.lib,personas:[]});});
  await restore(linked,plan,'architect');await click(field('link-works'));await act('apply-architect');
  const partial=await current();
  assert.notEqual(partial.id,0,await message());
  assert.deepEqual(partial.meta.linkedWorks,{characterIds:[0],worldBookIds:[0]});

  await act('ai-hub');await act('architect');await click('.cp-work-picker summary');
  await edit('work-card',0);assert.equal(await run(()=>document.querySelector('[data-cp-field=work-book]').value),'0');
  await run(async()=>{await TAUI.commitLibrary({...TAUI.state.lib,characters:[],worldBooks:[]});});
  await edit('work-range','selected');
  assert.equal(await message(),await tr('chatPreset.stale'));
  assert.ok(await run(()=>!document.querySelector('[data-cp-field=work-book]').value &&
    !document.querySelector('[data-cp-field=work-entry]')));
  await edit('work-card','');
  for(const key of ['work-card','work-book']){
    await edit(key,0);
    assert.equal(await message(),await tr('chatPreset.stale'));
    assert.equal(await run(q=>document.querySelector(q).value,field(key)),'');
  }
  await act('ai-close');assert.deepEqual(errors,[]);

  // Real reloads exercise browser storage, the unload guard and fresh
  // projection receipts. Never recover a proposal by resending its request.
  const priorRequests=requests.length;
  const reload=async()=>{
    const count=requests.length;
    assert.ok(await unloadBlocked());
    const allowReload=event=>event.preventDefault();
    const ready=once(win.webContents,'did-finish-load');
    win.webContents.once('will-prevent-unload',allowReload);
    win.reload();await ready;
    win.webContents.removeListener('will-prevent-unload',allowReload);
    await waitForWorkbench(run,'prompts');
    await run(async()=>{await NIJANModel.ready;await NIJANModel.flushCredentials();});
    await visible('[data-cp-saved-proposal]');
    assert.ok(!await unloadBlocked(),'a stored result alone must not block unrelated navigation');
    assert.equal(requests.length,count);
  };
  await edit('library',0);
  const full={...plan,blocks:[...plan.blocks,{name:'Light',role:'system',placement:'at_depth',
    depth:1,content:'Follow the light.'}],samplingHint:{temperature:0.62}};
  const design=await startPlan();
  respond(design,full);await idle();await reviewLocked('architect');
  await click(field('proposal-private-slot'));await click(field('apply-sampling'));
  await click(field('architect-block')+'[value="0"]');
  assert.ok(await run(()=>document.querySelector('[data-cp-field=private-slot]').checked));
  assert.ok((await stored()).includePrivateSlot);
  await click(button('revise-brief'));await decide('keep');await reviewLocked('architect');
  await run(()=>document.querySelector('.cp-ai-drawer').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));
  await visible('[data-toast-id=preset-ai-minimized] .toast-action');
  await click('[data-toast-id=preset-ai-minimized] .toast-action');await reviewLocked('architect');
  await act('ai-minimize');await act('back-shelf');await act('ai-hub');
  assert.notEqual(await message(),await tr('请先处理当前提案，或关闭助手后再切换工具。'));
  await reviewLocked('architect');
  await reload();
  for(const width of [390,1440]){
    await size(width);
    for(const scheme of ['dark','light'])for(const lang of languages){
      await theme(lang,scheme);
      await visible('[data-cp-saved-proposal]');
      await layout('proposal recovery '+lang+' '+width+' '+scheme);
      if(width===390 && lang==='ru' && scheme==='dark')await sample('proposal-mobile');
    }
  }
  await theme('zh','light');
  await sample('proposal-recovery');
  await act('discard-saved-proposal');await decide('keep');
  assert.equal((await stored()).proposal.name,full.name);
  await click('[data-cp-open="0"]');await visible('[data-cp-saved-proposal]');
  await act('ai-hub');await visible('.cp-ai-drawer [data-cp-saved-proposal]');
  await act('restore-saved-proposal','.cp-ai-drawer');
  await reviewLocked('architect');
  assert.deepEqual(await run(()=>[...document.querySelectorAll('[data-cp-field=architect-block],'+
    '[data-cp-field=apply-sampling],[data-cp-field=proposal-private-slot]')].map(n=>n.checked)),[false,true,true,true]);
  await sample('proposal-review');
  await act('ai-minimize');await visible('.qv-bg-task[data-status=ready]');
  await click('.qv-bg-open');await act('apply-architect');
  const recovered=await current();
  assert.equal(recovered.name,full.name,await message());
  assert.equal(recovered.rawParams.temperature,.62);
  assert.equal(recovered.meta.noSendIdentifiers.length,1);
  assert.deepEqual(recovered.prompts.filter(p=>p.content).map(p=>p.content),['Follow the light.']);
  assert.equal(await stored(),null);
  assert.ok(!await unloadBlocked());

  const generateRevision=async(content=response.changes[0].content)=>{
    await revise();await act('inspect-revise');
    await edit('revise-search','雨夜');await click(field('revise-enabled'));await click(field('revise-selectable'));
    await visible(button('request-revise'));
    answers.push({...response,changes:[{identifier:0,content}]});await act('request-revise');await reviewLocked('revise');
    const record=await stored();
    assert.equal(record.presetId,0);assert.equal(record.scopeId,0);
    assert.deepEqual(record.params.selectedIdentifiers,[0]);
    assert.doesNotMatch(JSON.stringify(record),/catalog|workContext|rawParams|prompts|PRIVATE_DO_NOT_SEND|TEST_DO_NOT_SEND|HIDDEN_ID|noSendIdentifiers/);
  };
  await edit('library',0);
  await generateRevision();
  await click(button('revise-brief'));await decide('discard');
  assert.equal(await stored(),null);await visible(button('inspect-revise'));
  assert.ok(!await unloadBlocked());await act('ai-close');
  await generateRevision();await act('ai-minimize');
  await click('.qv-bg-close');await decide('discard');
  assert.equal(await stored(),null);assert.ok(!await unloadBlocked());
  await generateRevision();await act('ai-minimize');await reload();
  await act('restore-saved-proposal');await reviewLocked('revise');await act('apply-revise');
  assert.equal((await current()).prompts.find(p=>p.identifier===0).content,'Keep it secret.',await message());
  assert.equal(await stored(),null);
  await generateRevision('Only the new copy gets this text.');await act('ai-minimize');
  await edit('name','手工保存版');await act('save');
  const manuallySaved=await current();
  await click('.qv-bg-open');await visible(button('apply-copy'));
  await click(field('revise-change'));
  assert.ok(await run(()=>document.querySelector('[data-cp=apply-copy]').disabled));
  await click(field('revise-change'));
  await act('apply-revise');assert.equal(await message(),await tr('chatPreset.stale'));
  await sample('proposal-copy');await act('apply-copy');
  const savedCopy=await current();
  assert.notEqual(savedCopy.id,0,await message());assert.equal(savedCopy.meta.derivedFrom,0);
  assert.ok(savedCopy.name.includes(await tr('AI 提案副本')) && !savedCopy.meta.isTemplate && !savedCopy.meta.templateSummary);
  assert.equal(savedCopy.prompts.find(p=>p.identifier===0).content,'Only the new copy gets this text.');
  assert.deepEqual(await docById(0),manuallySaved);assert.equal(await stored(),null);
  await edit('library',0);
  await generateRevision();await act('ai-minimize');
  await edit('name','刷新前另改');await act('save');
  const latest=await current();
  await reload();await act('restore-saved-proposal');await visible(button('copy-proposal'));
  assert.ok(await run(()=>{
    const view=document.querySelector('[data-cp-proposal=revise]');
    return view.textContent.includes('Keep it secret.') && !view.querySelector('[data-cp=apply-copy],[data-cp=apply-revise]');
  }));
  await act('discard-saved-proposal');await decide('discard');
  assert.deepEqual(await docById(0),latest);assert.equal(await stored(),null);
  await click('[data-cp-open="0"]');
  assert.equal(requests.length-priorRequests,6);

  // A read-only toggle in a mixed prescription must not discard the edits.
  await act('ai-hub');await act('prescribe');await click(field('symptom'));
  await edit('chat-sample','The tide is turning.');await act('inspect-prescribe');
  answers.push({summary:'Review the clues.',prescriptions:[
    {action:'toggle_hint',title:'Switch',target:0,reason:'Keep it active.',suggestedEnabled:true},
    {action:'edit',title:'Boundary',target:'knowledge',reason:'Check the source.',content:'Only visible clues.'}]});
  await act('request-prescribe');await reviewLocked('prescribe');
  await act('locate-prescription');await visible('.qv-bg-task[data-status=ready]');
  assert.ok(await unloadBlocked());await reload();
  await act('restore-saved-proposal');await reviewLocked('prescribe');
  await act('apply-prescribe');
  assert.equal((await current()).prompts.find(p=>p.identifier==='knowledge').content,'Only visible clues.',await message());
  assert.equal(await stored(),null);
  await act('ai-hub');await act('organize');await act('inspect-organize');
  answers.push({mode:'organize_ui',groups:[{name:'Harbor',members:[0]}],toggleableIdentifiers:[0]});
  await act('request-organize');await reviewLocked('organize');
  await reload();await act('restore-saved-proposal');await reviewLocked('organize');
  await act('apply-organize');
  assert.ok(await run(()=>TAChatPresetUIMeta.read(TAStore.byId(TAUI.state.lib.chatPresets,'0'),0)
    .scope?.groups.some(g=>g.name==='Harbor' && TAStore.sameId(g.members[0],0))),await message());
  assert.equal(await stored(),null);
  // Exercise both quota fallback paths without disabling library persistence.
  const storageMode=mode=>run((key,mode)=>{
    if(!mode){Storage.prototype.setItem=window.originalSetItem;return;}
    window.originalSetItem=Storage.prototype.setItem;
    Storage.prototype.setItem=function(name,value){
      if(name===key && (mode==='deny' || this===localStorage))throw new DOMException('Full','QuotaExceededError');
      return window.originalSetItem.call(this,name,value);
    };
  },key,mode);
  await storageMode('session');
  await generateRevision();
  assert.ok(await run(key=>!localStorage.getItem(key) && !!sessionStorage.getItem(key),key));
  await storageMode(null);await reload();await act('restore-saved-proposal');
  await reviewLocked('revise');
  await click(button('revise-brief'));await decide('discard');
  assert.equal(await run(()=>document.querySelector('[data-cp-field=revise-mode]').value),'slim');
  assert.equal(await stored(),null);await act('ai-close');
  await click('[data-cp-open="0"]');await storageMode('deny');
  const denied=await startPlan();respond(denied,plan);await idle();
  assert.equal(await stored(),null);assert.ok(await unloadBlocked());
  assert.ok(await run(()=>document.querySelector('[data-cp-proposal-banner]').textContent.includes(
    TAUI.t('无法暂存当前提案，请在关闭或刷新前保存。'))));
  await act('apply-architect');
  assert.equal((await current()).name,plan.name);
  await storageMode(null);
  assert.ok(await run((key,legacyKey,plan)=>{
    const api=TAChatPresetAIPanel;
    const valid={version:1,identity:TALibraryDB.identity(),kind:'architect',savedAt:new Date().toISOString(),
      proposal:plan,links:null,includePrivateSlot:false,dedicated:false};
    const large={...plan,blocks:Array.from({length:20},()=>({...plan.blocks[0],content:'灯'.repeat(10000)}))};
    const other={...valid,identity:'other-library'};
    const invalid=[{...valid,identity:'bad/key'},{...valid,version:2},{...valid,proposal:large},
      {...valid,kind:'diagnose'},{...valid,proposal:{...plan,api_key:'invalid'}},{...valid,proposal:{...plan,blocks:[]}}];
    for(const slot of [key,legacyKey]){
      const records=slot===key?[other,...invalid]:invalid;
      for(const value of ['{bad',...records.map(record=>JSON.stringify(record))]){
        localStorage.setItem(slot,value);
        if(api.savedProposalSummary() || localStorage.getItem(slot)!==null)return false;
      }
    }
    const text=JSON.stringify(other),foreignKey=legacyKey+':'+other.identity;
    localStorage.setItem(legacyKey,text);localStorage.setItem(foreignKey,text);
    if(api.savedProposalSummary())return false;
    try{api.restoreSavedProposal();return false;}catch(error){if(error.message!=='chatPreset.stale')throw error;}
    api.clearSaved();
    if(localStorage.getItem(legacyKey)!==text || localStorage.getItem(foreignKey)!==text)return false;
    localStorage.removeItem(legacyKey);localStorage.removeItem(foreignKey);
    return true;
  },key,legacyKey,plan));
  const proposalRequests=requests.length-priorRequests;
  assert.equal(proposalRequests,10);
  console.log('Proposal controls, reload, safe copy, read-only recovery and privacy passed.');

  // A replacement library must still invalidate even a document-independent result.
  const oldLibrary=await startPlan();
  respond(oldLibrary,plan);await idle();await visible(button('apply-architect'));
  assert.ok(await run(async()=>{
    const owner=TALibraryDB.identity(),save=document.querySelector('[data-cp=apply-architect]');
    await TAUI.commitLibrary(TAStore.emptyLibrary(),[],true);
    TAUI.renderStage();await save.onclick();
    return owner!==TALibraryDB.identity() && !TAUI.state.lib.chatPresets.length &&
      !document.querySelector('.cp-ai-drawer,.qv-bg-task') && !TABgTaskTray.running();
  }));
  assert.equal(requests.length-proposalRequests,18);
  assert.equal(await stored(),null);
  for(const legacy of [false,true])await proposalWindows(legacyKey,plan,legacy);
  for(const request of requests)assert.doesNotMatch(request.body,/PRIVATE_DO_NOT_SEND|TEST_DO_NOT_SEND|OMIT_ENTRY|NEVER_SHOW/);
  console.log('Read-only shortcuts, legacy source book, deleted choices, surviving links and library replacement passed.');

  assert.deepEqual(answers,[]);assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
  console.log('P10-3 workbench passed. Loopback POSTs:',requests.length,'Reduced motion:',reduced,
    'External requests:',external.length,'Console/CSP errors:',errors.length);
}).then(()=>{server.close();app.exit(0);},error=>{console.error(error.stack || error,errors);server.close();app.exit(1);});

// The old tab retains L1 in memory after the other tab replaces it with L2.
// Exercise the same controls with IndexedDB and with the legacy web store.
async function proposalWindows(key,plan,legacy){
  const isolated=session.fromPartition('proposal-windows-'+legacy),windows=[];
  const open=async page=>{
    const win=new BrowserWindow({show:false,webPreferences:{session:isolated,backgroundThrottling:false}});
    windows.push(win);
    if(legacy){
      await win.loadURL('about:blank');
      const debug=win.webContents.debugger;
      debug.attach('1.3');await debug.sendCommand('Page.enable');
      await debug.sendCommand('Page.addScriptToEvaluateOnNewDocument',{source:'Object.defineProperty(window,"indexedDB",{value:undefined})'});
    }
    const run=(fn,...args)=>win.webContents.executeJavaScript('('+fn.toString()+')(...'+JSON.stringify(args)+')',true);
    await win.loadFile(path.join(__dirname,'../../'+page+'.html'));
    if(legacy)win.webContents.debugger.detach();
    await waitForWorkbench(run,page);
    assert.equal(await run(()=>!!TALibraryDB.database()),!legacy);
    return run;
  };
  const replace=async()=>{
    const lib=TAStore.emptyLibrary();
    lib.chatPresets=[TAChatPresets.createDefaultChatPreset('Source')];
    await TAUI.commitLibrary(lib,[],true);
    TAUI.renderStage();
    return TALibraryDB.identity();
  };
  const record=id=>JSON.stringify({version:1,identity:id,kind:'architect',savedAt:new Date().toISOString(),
    proposal:plan,links:null,includePrivateSlot:false,dedicated:false});
  const read=slot=>localStorage.getItem(slot);
  const restoreAndEdit=()=>{
    TAChatPresetAIPanel.restoreSavedProposal();
    document.querySelector('[data-cp-field=proposal-private-slot]').click();
  };
  try{
    const current=await open('prompts'),first=await current(replace),old=await open('index');
    assert.equal(await old(()=>TALibraryDB.identity()),first);
    const prior=record(first),firstSlot=key+':'+first;
    await current((slot,value)=>localStorage.setItem(slot,value),firstSlot,prior);
    const unrelated=record('unrelated');
    await current((key,text)=>localStorage.setItem(key,text),key,unrelated);
    const second=await current(replace),secondSlot=key+':'+second;
    assert.notEqual(first,second);assert.equal(await current(read,firstSlot),null);
    assert.equal(await current(read,key),unrelated);

    // A legitimate pre-upgrade record survives the stale tab visiting and clearing.
    const bare=record(second);
    await current((key,text)=>localStorage.setItem(key,text),key,bare);
    await old(()=>TAUI.go('prompts'));
    assert.equal(await old(()=>TAChatPresetAIPanel.savedProposalSummary()),null);
    await old(()=>TAChatPresetAIPanel.clearSaved());
    assert.equal(await current(read,key),bare);
    await current(restoreAndEdit);
    const saved=await current(read,secondSlot);
    assert.equal(JSON.parse(saved).includePrivateSlot,true);
    assert.equal(await current(read,key),null);

    // A second reviewer replacing the same slot must survive the first reviewer's edit and dismissal.
    const newer=JSON.stringify({...JSON.parse(saved),savedAt:'2030-01-01T00:00:00.000Z'});
    await current((slot,text,previous)=>{
      localStorage.setItem(slot,text);
      document.querySelector('[data-cp-field=proposal-private-slot]').click();
      TAChatPresetAIPanel.clearSaved(previous);
    },secondSlot,newer,saved);
    assert.equal(await current(read,secondSlot),newer);

    // An older session-only proposal may still be open in the other window.
    await old((key,text)=>sessionStorage.setItem(key,text),key,prior);
    await old(restoreAndEdit);
    if(legacy){
      assert.equal(await old(()=>TAStore.legacyRevision()),null);
      assert.equal(await old(read,firstSlot),null);
      assert.equal(await old(key=>sessionStorage.getItem(key),key),prior);
    }
    await old(()=>TAChatPresetAIPanel.clearSaved());
    assert.equal(await current(read,secondSlot),newer);
    windows[0].destroy();
    const reopened=await open('prompts');
    assert.equal(await reopened(()=>TALibraryDB.identity()),second);
    await reopened(()=>document.querySelector('[data-cp=restore-saved-proposal]').click());
    await poll(()=>reopened(()=>document.querySelector('[data-cp-field=proposal-private-slot]')?.checked),'restored private slot');
    await reopened(()=>document.querySelector('[data-cp=apply-architect]').click());
    await poll(()=>reopened(name=>TAUI.state.lib.chatPresets.some(p=>p.name===name && p.meta.noSendIdentifiers.length===1),plan.name),
      'apply proposal in its original library');
    assert.equal(await reopened(read,secondSlot),null);
    console.log('Cross-window proposal isolation, legacy migration and restored application passed:',legacy?'localStorage':'IndexedDB');
  }finally{for(const win of windows)if(!win.isDestroyed())win.destroy();}
}
