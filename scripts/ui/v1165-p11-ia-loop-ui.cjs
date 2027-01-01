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
  const isolated=session.fromPartition('persist:p11-ia-loop');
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
    const closing=node.matches('[data-preset-close],[data-preset-stitch]') && node.closest('dialog.authoring-presets');
    node.click();
    if(closing && (closing.open || closing.isConnected || document.querySelector('dialog.authoring-presets')))
      throw Error('Snippet dialog must be removed synchronously on '+q);
  },selector);
  const idle=()=>wait(()=>!document.querySelector('.cp-dialog[aria-busy=true]') && !document.querySelector('#app').inert,
    'workbench transaction');
  const act=async(key,parent='')=>{await click(parent+' '+button(key));await idle();};
  const more=async key=>{await act('more-tools');await act(key,'.cp-more-menu');};
  const current=()=>run(()=>TAStore.byId(TAUI.state.lib.chatPresets,document.querySelector('[data-cp-field=library]').value));
  const payload=()=>JSON.parse(JSON.parse(requests.at(-1).body).messages.at(-1).content);
  const sample=async(name,selector)=>{
    const dir=process.env.QUILVORI_P11_SAMPLES;
    if(!dir)return;
    await run(async selector=>{
      if(selector)document.querySelector(selector)?.scrollIntoView({block:"center",behavior:"instant"});
      for(const toast of document.querySelectorAll('#toasts .toast'))toast.dismissToast?.(true);
      await document.fonts.ready;
      return document.body.offsetHeight;
    },selector);
    await fs.mkdir(dir,{recursive:true});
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
        '.cp-migration,.cp-linked,.cp-work-presets,[data-studio-style],.authoring-presets,.preset-body,.playtest-config,.cp-ai-cards,.cp-wizard,.cp-work-picker,.cp-feature,.cp-script-split,.cp-code,.cp-cart,.cp-grid,.cp-pills,.cp-chips,.cp-actions')];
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
    await NIJANModel.flushCredentials();
    const lib=TAStore.emptyLibrary();
    const doc=TAStore.demoLibrary().chatPresets[0];
    doc.id=0;doc.meta.linkedWorks={characterIds:['00'],worldBookIds:['00']};
    doc.prompts[0].content='PRIVATE_FIXTURE';doc.meta.noSendIdentifiers=['blk_sys'];
    const template=TAChatPresets.createDefaultChatPreset('港湾 · 对话母版');
    template.id='00';template.meta.isTemplate=true;template.meta.templateSummary='用对白串联两岸的故事。';
    lib.chatPresets=[doc,template];
    lib.characters=[{...TACharacterEditor.create(),id:0,name:'林澈',embeddedBookId:'0',description:'林澈守着雾港的灯塔。',first_mes:'起雾了。'},
      {...TACharacterEditor.create(),id:'00',name:'沈听雨',description:'听雨楼的主人。'}];
    lib.worldBooks=[{id:0,name:'雾港',entries:[{id:0,comment:'灯塔',content:'林澈每晚点亮灯塔。',keys:['灯塔']}]},
      {id:'00',name:'听雨楼',entries:[]}];
    lib.personas=[{id:0,profile:'sample',avatarKey:'guest.png',name:'旅人',description:'追寻灯塔的旅人。'}];
    const binding={enabled:true,presetId:'0',scopeId:100001,blockMode:'selected',blockIds:['blk_style']};
    lib.settings.authoringBasePreset={version:1,default:binding,byProfile:{writer:{...binding,presetId:0}}};
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);
    TAUI.renderStage();
  },origin);
  const go=address=>run(url=>TAUI.openAddress(url),address);
  const change=(q,value)=>run((q,value)=>{
    const el=document.querySelector(q);
    if(!el || el.disabled || el.closest('[inert]'))throw Error('Missing input '+q);
    el.value=value;
    el.dispatchEvent(new Event(el.matches('select')?'change':'input',{bubbles:true}));
  },q,value);
  const values=(...keys)=>run(keys=>keys.map(key=>document.querySelector('[data-cp-field="'+key+'"]').value),keys);
  const closeFragments=async()=>{
    await click('[data-preset-close]');
    await wait(()=>!document.querySelector('dialog.authoring-presets'),'close snippets');
  };
  const card=()=>go('characters.html#0'),book=()=>go('lore.html#0');
  const studio=()=>go('studio.html?tool=create-kit');
  const zh=()=>theme('zh','dark');
  await size(1440);await zh();
  assert.deepEqual(await run(()=>[...document.querySelectorAll('.nav-list > [data-nav]')].map(n=>n.dataset.nav)),
    ['home','resources','studio','characters','personas','lore','prompts','themes','graph','check']);
  assert.ok(await run(()=>document.querySelector('[data-nav=sections]').hidden &&
    document.querySelector('[data-prompts-pane=native]') && !document.querySelector('[data-prompts-tab], [data-prompts-legacy-link], [data-cp=convert]')));
  await sample('01-shelf');
  await go('sections.html?part=style');
  assert.ok(await run(()=>!document.querySelector('[data-nav=sections]').hidden && document.activeElement.matches('[data-sec=style]')));
  await run(()=>{
    TAUI.state.lib.promptPresets=[{id:0,name:'旧规则',blocks:[{id:0,role:'system',kind:'system',enabled:true,name:'节奏',content:'留白。'}]}];
    TAUI.go('prompts');
  });
  await visible('[data-prompts-legacy-link]');await visible(button('convert'));
  await click('[data-prompts-legacy-link]');await visible('#blocks .block');
  await click('[data-prompts-native-link]');await visible('[data-cp-view=shelf]');
  await go('prompts.html#0');await visible('#blocks .block');
  await run(()=>{TAUI.state.lib.promptPresets=[];});
  await go('prompts.html?tab=authoring');
  await visible('dialog.authoring-presets[open]');await closeFragments();
  assert.ok(await run(()=>{
    const snippets=TAAuthoringPresetsPanel;
    let selected;
    const first=snippets.open({onSelect:row=>{selected=row;}});
    first.querySelector('[data-preset-apply]').click();
    if(!selected || first.open || first.isConnected)return false;
    const second=snippets.open();
    first.dispatchEvent(new Event('close'));
    if(snippets.open()!==second)return false;
    second.requestClose();
    return !second.open && !document.querySelector('dialog.authoring-presets');
  }),'selection, late close and native cancel leave no stale dialog');
  await run(()=>TAUI.renderStage());
  assert.ok(await run(()=>!document.querySelector('dialog.authoring-presets, [data-prompts-legacy-link]')));
  console.log('Native navigation, migration, zero hash, section and fragment links passed.');

  const bindings=()=>run(()=>TAUI.state.lib.settings.authoringBasePreset);
  const original=await bindings();
  const hasPreset=()=>run(()=>!!TAStore.byId(TAUI.state.lib.chatPresets,0));
  await run(()=>TALibraryDB.saveChatPresetSync('0',{file:'Rain.json'}));
  await click('[data-cp-card="0"] [data-cp=card-delete]');
  await visible('#modal-root [data-act=yes]');
  const prompt=await run(()=>document.querySelector('#modal-root').textContent);
  for(const text of ['Rain.json','默认写卡基础预设','writer','沈听雨','听雨楼','不删除酒馆目录中的文件'])assert.ok(prompt.includes(text),prompt);
  await sample('02-confirm');
  await click('#modal-root [data-act=no]');await idle();
  assert.ok(await hasPreset());assert.deepEqual(await bindings(),original);
  await click('[data-cp-card="0"] [data-cp=card-delete]');await visible('#modal-root [data-act=yes]');
  await click('#modal-root [data-act=yes]');
  const undo='[data-toast-id="removed-chatPresets-0"] .toast-action';
  await visible(undo);
  assert.equal(await hasPreset(),false);
  assert.equal(await run(()=>TALibraryDB.readChatPresetSync(0)),null);
  const base=await bindings();
  for(const b of [base.default,base.byProfile.writer])assert.deepEqual(b,{enabled:false,presetId:null,scopeId:null,blockMode:'selected',blockIds:[]});
  await wait(()=>document.querySelector('[data-trash-badge]').textContent==='1','trash count');
  await click(undo);await wait(()=>TAUI.state.lib.chatPresets.length===2,'toast undo');
  assert.deepEqual(await bindings(),original);
  assert.equal(await run(()=>TALibraryDB.readChatPresetSync(0)),null);
  await click('[data-cp-open="0"]');await change(field('name'),'未保存');
  await more('delete-preset');
  assert.ok(await run(()=>!document.querySelector('#modal-root.show') && document.querySelector('[data-cp=save]:enabled') &&
    [...document.querySelectorAll('.toast-message')].some(node=>node.textContent.includes(TAUI.t('请先保存或放弃编辑。')))));
  await run(async()=>{
    const a=TALibraryActions,lib=TAUI.state.lib;
    const removed=a.remove(lib,a.plan(lib,'worldBooks','00'));
    await TAUI.commitLibrary(removed.library);TAUI.renderStage();
    if(document.querySelector('[data-cp-field=name]').value!=='未保存' ||
        document.querySelector('[data-cp-linked-works]').textContent.includes('听雨楼'))throw Error('Lost draft or stale link');
    await TAUI.commitLibrary(a.undo(TAUI.state.lib,removed.receipt));TAUI.renderStage();
  });
  assert.deepEqual(await values('name'),['未保存']);
  assert.ok(await run(()=>document.querySelector('[data-cp-linked-works]').textContent.includes('听雨楼')));
  await act('discard');await more('delete-preset');await visible('#modal-root [data-act=yes]');
  await click('#modal-root [data-act=yes]');await visible('[data-cp-view=shelf]');
  await click('.nav-foot [data-trash-open]');await visible('[data-trash-inspect]');await click('[data-trash-inspect]');
  await visible('[data-trash-restore]');
  const detail=await run(()=>document.querySelector('[data-trash-detail]').textContent);
  assert.match(detail,/句子宁短勿满/);assert.match(detail,/沈听雨/);assert.doesNotMatch(detail,/PRIVATE_FIXTURE/);
  await sample('03-trash');
  await click('[data-trash-restore]');await wait(()=>TAUI.state.lib.chatPresets.length===2 && !document.querySelector('[data-trash-restore]'),'restore');
  await click('[data-trash-close]');assert.deepEqual(await bindings(),original);
  await wait(()=>document.querySelector('[data-trash-badge]').hidden,'empty trash');
  await click('[data-cp-card="00"] [data-cp=card-delete]');await visible('#modal-root [data-act=yes]');
  await click('#modal-root [data-act=yes]');await visible('[data-toast-id="removed-chatPresets-00"] .toast-action');
  await click('[data-toast-id="removed-chatPresets-00"] .toast-action');await wait(()=>TAUI.state.lib.chatPresets.length===2,'template undo');
  console.log('Shelf and editor deletion, draft guard, bindings, baseline, toast, badge and private-safe restoration passed.');

  await studio();await visible('[data-studio-style]');await visible('[data-fragment-open]');
  assert.ok(await run(()=>!document.querySelector('[data-module=prompt],a[href="sections.html?part=style"]')));
  await click('[data-style-on]');await click('[data-style-preset=spare]');
  await change('[data-style-custom]','用短句留白，少用形容词。');
  assert.ok(await run(()=>!document.querySelector('[data-nav=sections]').hidden),'style immediately reveals sections');
  assert.equal(await run(()=>NIJANModel.writingGuide().style),'用短句留白，少用形容词。');
  await run(()=>TAUI.flush());
  await sample('04-studio','[data-studio-style]');
  await click('[data-fragment-open]');await visible('dialog.authoring-presets[open]');await closeFragments();
  await card();await visible('.qv-card-toolbar [data-fragment-open]');
  assert.ok(await run(()=>!document.querySelector('[data-nav=sections]').hidden));
  assert.deepEqual(await run(()=>[...document.querySelectorAll('[data-fragment-save]')].map(n=>n.dataset.fragmentSave)),
    ['description','personality','scenario','first_mes','system_prompt','post_history_instructions']);
  await click('[data-fragment-open]');await visible('[data-preset-new]');
  assert.equal(await run(()=>document.querySelector('#preset-title').textContent),'写卡片段库');
  await sample('05-snippets');await closeFragments();
  await run(()=>{for(const n of document.querySelectorAll('#char-body details'))n.open=true;});
  await click('[data-fragment-save=description]');
  assert.equal(await run(()=>document.querySelector('[data-preset-content]').value),'林澈守着雾港的灯塔。');
  await run(()=>{
    const dialog=document.querySelector('dialog.authoring-presets[open]');
    dialog.querySelector('[data-preset-save]').addEventListener('click',()=>{
      assertWriting();
      dialog.requestClose();
      assertWriting();
    },{once:true});
    function assertWriting(){
      if(!dialog.open || !dialog.isConnected || !dialog.querySelector('[data-preset-close]').disabled)
        throw Error('Cancel interrupted a pending library write');
    }
  });
  await click('[data-preset-save]');await visible('[data-preset-edit]');
  const source=await run(()=>TAUI.state.lib.authoringPresets[0].id);
  await click('[data-preset-apply="'+source+'"]');
  assert.equal(await run(()=>document.querySelector('[data-preset-card]').value),'0');
  await change('[data-preset-card]','00');
  await click('[data-preset-preview]');await visible('[data-preset-adapted]');
  assert.equal(await run(()=>document.querySelector('[data-preset-adapted]').value),'沈听雨守着雾港的灯塔。');
  await click('[data-preset-commit]');await visible('[data-preset-undo]');
  assert.match(await run(()=>TAStore.byId(TAUI.state.lib.characters,'00').description),/沈听雨守着雾港的灯塔/);
  await click('[data-preset-undo]');await wait(()=>TAStore.byId(TAUI.state.lib.characters,'00').description==='听雨楼的主人。','undo applied snippet');
  await closeFragments();
  await book();await visible('[data-fragment-open]');await visible('[data-fragment-save=entry]');
  await click('[data-fragment-save=entry]');await visible('[data-preset-save]');
  assert.equal(await run(()=>document.querySelector('[data-preset-kind]').value),'world_entry');
  await click('[data-preset-save]');await wait(()=>TAUI.state.lib.authoringPresets.length===2,'saved world snippet');
  await closeFragments();await click('[data-fragment-open]');await visible('[data-preset-new]');
  await click('[data-preset-apply="'+source+'"]');
  assert.deepEqual(await run(()=>['kind','book'].map(k=>document.querySelector('[data-preset-'+k+']').value)),['world_entry','0']);
  await closeFragments();
  await click('[data-work-preset-open]');await visible('[data-cp-dialog=architect]');
  assert.deepEqual(await values('work-card','work-book'),['','0']);
  await act('ai-close');await go('index.html?work=character#0');await visible('[data-work-preset-open]');
  await click('[data-work-preset-open]');await visible('[data-cp-dialog=architect]');
  assert.deepEqual(await values('work-card','work-book'),['0','0']);await act('ai-close');
  console.log('Writing style, snippet capture, cross-character adaptation, undo, and work page entry passed.');

  await card();await visible('[data-work-preset-open]');
  await click('[data-work-preset-open]');await visible('[data-cp-dialog=architect]');
  assert.deepEqual(await values('work-mode','work-card','work-book'),['dedicated','0','0']);
  assert.ok(await run(()=>document.querySelector('.cp-work-picker').open));
  await change(field('work-persona'),'0');await act('genre-chip');
  await sample('06-dedicated','.cp-work-picker');
  await act('wizard-next');await act('wizard-next');await act('inspect-architect');
  answers.push({name:'雾港 · 灯塔来信',summary:'用细节交代潮汐。',
    blocks:[{name:'叙事视角',role:'system',placement:'main',content:'用灯塔的光线表现潮汐变化。'}]});
  await act('request-architect');await visible(field('link-works'));
  assert.equal(payload().workContext.card.name,'林澈');
  assert.ok(await run(()=>document.querySelector('[data-cp-field=link-works]').checked));
  await act('apply-architect');await visible('[data-cp-linked-works]');
  const created=await current();
  assert.deepEqual(created.meta.linkedWorks,{characterIds:[0],worldBookIds:[0],personaIds:[0]});
  const id=created.id;
  // Keep the default scope active, then test a different scope in the chat.
  await run(async id=>{
    const lib=structuredClone(TAUI.state.lib),doc=TAStore.byId(lib.chatPresets,id);
    doc.prompt_order.push({...structuredClone(doc.prompt_order[0]),character_id:0});
    await TAUI.commitLibrary(TAStore.verify(lib));TAUI.renderStage();
  },id);
  await click('[data-cp-linked-works] summary');await act('edit-links');
  await click('[data-cp-field=link-persona][value="0"]');await act('save-links');
  assert.equal((await current()).meta.linkedWorks.personaIds,undefined);
  await more('undo');
  await wait(id=>TAStore.byId(TAUI.state.lib.chatPresets,id).meta.linkedWorks.personaIds?.[0]===0,'undo links',id);
  assert.ok(await run(id=>!JSON.stringify(TAChatPresets.exportNativePreset(TAStore.byId(TAUI.state.lib.chatPresets,id))).includes('linkedWorks'),id));
  await click('[data-cp-linked-works] summary');
  await sample('07-linked','[data-cp-linked-works]');
  await act('test-linked');await visible('[data-playtest-action=tune-preset]');
  const chat=()=>run(()=>JSON.parse(sessionStorage.getItem('quilvori-playtest.v1')).session);
  const start=await chat();
  assert.deepEqual([start.cardId,start.bookId,start.personaId,start.presetKind,start.presetId,start.scopeId],
    [0,0,0,'native',id,created.meta.activeScopeId]);
  await change('[data-playtest-pick=scope]','0');
  assert.equal((await chat()).scopeId,0);
  const reply='潮水刚退，灯光落在湿亮的石阶上。';
  answers.push(res=>{
    res.writeHead(200,{'Content-Type':'application/json'});
    res.end(JSON.stringify({choices:[{message:{role:'assistant',content:reply},finish_reason:'stop'}]}));
  });
  await change('[data-playtest-input]','灯塔亮了吗？');await click('[data-playtest-action=send]');
  await wait(()=>!TAPlaytestPanel.running(),'chat finished');
  assert.equal((await chat()).messages.at(-1).content,reply,await run(()=>document.querySelector('.playtest-notice').textContent));
  await sample('08-playtest','[data-playtest-action=tune-preset]');
  await click('[data-playtest-action=tune-preset]');await visible('[data-cp-dialog=prescribe]');
  assert.equal((await current()).id,id);
  assert.deepEqual(await values('work-card','work-book','work-persona','chat-sample'),['0','0','0',reply]);
  assert.ok(!decodeURIComponent(await run(()=>location.href)).includes(reply));
  await sample('09-prescribe',field('chat-sample'));
  await click(field('symptom'));await act('inspect-prescribe');
  answers.push({summary:'保留克制的节奏。',prescriptions:[{action:'toggle_hint',target:created.prompts.find(p=>!p.marker).identifier,
    suggestedEnabled:false,title:'试试更短的回复',reason:'收束描写。'}]});
  await act('request-prescribe');
  assert.equal(payload().scopeId,0);assert.deepEqual(payload().chatSamples,[reply]);
  assert.ok(!requests.at(-1).body.includes('PRIVATE_FIXTURE'));
  await act('ai-close');await run(()=>TAUI.renderStage());
  assert.ok(await run(()=>!document.querySelector('.cp-ai-drawer')));
  await run(id=>TAChatPresetPanel.openPreset(id,{assistant:'prescribe',scopeId:'missing'}),id);
  assert.ok(await run(()=>document.querySelector('.cp-ai-drawer .cp-message').textContent===TAUI.t('chatPreset.scope') &&
    !document.querySelector('[data-cp=inspect-prescribe]')));
  await act('ai-close');
  await click('[data-cp-linked-works] summary');await act('open-character');
  await visible('[data-work-presets]');await click('[data-work-presets] summary');
  await click('[data-work-preset-id="'+id+'"]');assert.equal((await current()).id,id);
  await click('[data-cp-linked-works] summary');await act('open-book');
  await visible('[data-work-presets]');await click('[data-work-presets] summary');
  await click('[data-work-preset-id="'+id+'"]');assert.equal((await current()).id,id);
  await click('[data-cp-linked-works] summary');await act('refine-linked');
  assert.equal(await run(()=>TAUI.state.route),'studio');
  await go('index.html?work=character#0');await visible('.work-page-group [data-work-preset-id]');
  await click('.work-page-group [data-work-preset-id]');assert.equal((await current()).id,id);
  await act('back-shelf');
  console.log('Dedicated design, links, undo, test chat, prescription sample and card/book/refinement links passed.');

  const titles={zh:'对话预设',en:'Chat Presets',ja:'会話プリセット',ru:'Пресеты чата',ko:'대화 프리셋',th:'พรีเซ็ตแชต'};
  for(const width of [390,1440]){
    await size(width);
    for(const scheme of ['light','dark'])for(const [lang,title] of Object.entries(titles)){
      const tag=width+' '+scheme+' '+lang;
      await theme(lang,scheme);
      assert.equal(await run(()=>document.querySelector('[data-nav=prompts] [data-label]').textContent),title);
      await layout('shelf '+tag);
      await click('[data-cp-open="'+id+'"]');await click('[data-cp-linked-works] summary');
      await layout('links '+tag);
      await act('test-linked');await visible('[data-playtest-action=tune-preset]');
      assert.equal((await chat()).messages.at(-1).content,reply);
      await layout('test chat '+tag);
      await click('[data-playtest-action=tune-preset]');await visible('[data-cp-dialog=prescribe]');
      await layout('prescribe '+tag);await act('ai-close');await act('back-shelf');
      await studio();await layout('studio '+tag);
      await click('[data-fragment-open]');await layout('snippets '+tag);await closeFragments();
      await card();await layout('card '+tag);
      await book();await layout('world '+tag);
      await go('prompts.html');
    }
  }
  assert.equal(answers.length,0);assert.equal(requests.length,3);
  await size(1440);await zh();
  const drawerKind=()=>run(()=>document.querySelector('.cp-ai-drawer')?.dataset.cpDialog);
  const jumpFrom=async(open,status)=>{
    await open();
    await visible('.qv-bg-task[data-status='+status+']');
    await click('[data-work-presets] summary');
    await click('[data-work-preset-open]');
    assert.equal(await run(()=>document.querySelectorAll('.qv-bg-task').length),0);
  };
  const hint={action:'toggle_hint',target:created.prompts.find(p=>!p.marker).identifier,
    suggestedEnabled:false,title:'Try a pause',reason:'Slow down the scene.'};
  for(const [kind,answer] of [
    ['diagnose',{summary:'No issues.',findings:[]}],
    ['explain_block',{summary:'Lighting.',whatItControls:'Tone.',impactIfDisabled:'Less detail.',tips:[]}],
    ['prescribe',{summary:'Check pacing.',prescriptions:[hint]}],
    ['diagnose',res=>{res.writeHead(500);res.end('Unavailable');}],
  ]){
    const fail=typeof answer==='function';
    await click('[data-cp-open="'+id+'"]');await act('ai-hub');await act(kind);
    if(kind==='prescribe')await click(field('symptom'));
    await act('inspect-'+kind);
    answers.push(answer);await act('request-'+kind);
    if(!fail)await visible('[data-cp-proposal="'+kind+'"]');
    if(kind==='diagnose' && !fail){
      await act('ai-minimize');await act('back-shelf');await act('ai-hub');
      assert.equal(await drawerKind(),kind,'untargeted shelf action resumes the report');
    }
    await jumpFrom(fail?book:card,fail?'error':'ready');
    assert.equal(await drawerKind(),'architect','dedicated shortcut replaces finished '+kind);
    assert.deepEqual(await values('work-mode','work-card','work-book'),['dedicated',fail?'':'0','0']);
    assert.ok(await run(()=>document.querySelector('.cp-work-picker').open));
    await act('ai-close');
  }
  // An explicit target cannot displace an in-flight request or unreviewed edits.
  await act('ai-hub');await act('genre-chip');await act('wizard-next');await act('wizard-next');await act('inspect-architect');
  let pending;
  answers.push(res=>{pending=res;});await click(button('request-architect'));
  await poll(()=>!!pending,'held architect request');
  const reviewFirst=()=>run(()=>document.querySelector('.cp-ai-drawer .cp-message:not([hidden])')?.textContent===
    TAUI.t('请先处理当前提案，或关闭助手后再切换工具。'));
  await jumpFrom(card,'running');
  assert.ok(await reviewFirst());assert.ok(!pending.destroyed);
  assert.ok(await run(()=>TABgTaskTray.running() && document.querySelector('[data-cp-dialog=architect]').getAttribute('aria-busy')==='true'));
  respond(pending,{name:'Pending lighthouse',summary:'Pending review',
    blocks:[{name:'Light',role:'system',placement:'main',content:'Follow the light.'}]});
  await idle();await visible('[data-cp-proposal=architect]');
  await jumpFrom(()=>go('index.html?work=character#0'),'ready');
  assert.ok(await reviewFirst());
  assert.ok(await run(()=>document.querySelector('[data-cp-proposal=architect]').textContent.includes('Pending lighthouse')));
  await visible(button('apply-architect'));await act('ai-close');
  assert.equal(answers.length,0);assert.equal(requests.length,8);
  await card();await click('[data-fragment-open]');await click('[data-preset-apply="'+source+'"]');
  await change('[data-preset-mode]','ai');
  let adaptation;
  answers.push(res=>{adaptation=res;});await click('[data-preset-preview]');
  await poll(()=>!!adaptation,'snippet adaptation in flight');
  assert.ok(await run(()=>{
    const dialog=document.querySelector('dialog.authoring-presets[open]');
    dialog.requestClose();
    return !dialog.open && !document.querySelector('dialog.authoring-presets');
  }),'native cancel dismisses an in-flight adaptation synchronously');
  await poll(()=>adaptation.destroyed,'closing the snippet dialog aborts its request');
  await click('[data-fragment-open]');await click('[data-preset-stitch="'+source+'"]');
  await visible('[data-cp-dialog=stitch]');
  assert.equal(await run(()=>document.querySelector('[data-cp-source]:checked')?.dataset.cpSource),String(source));
  await act('close');
  assert.equal(answers.length,0);assert.equal(requests.length,9);
  assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
  console.log('P11-1 passed. 24 layouts,',requests.length,'loopback POSTs, 0 external requests, 0 console/CSP errors. Reduced motion:',reduced);
}).then(()=>{server.close();app.exit(0);},error=>{console.error(error.stack || error,errors);server.close();app.exit(1);});
