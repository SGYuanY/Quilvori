'use strict';
// Exercise the real editor, studio and local storage. The fixture forbids
// external traffic. No request leaves the queued model below.
const assert=require('node:assert/strict');
const suite=require('./desktop-fixture.cjs');

suite('v1140-batch1',async({open,run,wait,click,input})=>{
  await open('index');
  const change=(s,v)=>run((s,v)=>{
    const el=document.querySelector(s);
    if(!el || el.disabled)throw Error('Unavailable '+s);
    el.value=v;
    if(el.value!==v)throw Error('Missing option '+v);
    el.dispatchEvent(new Event('change',{bubbles:true}));
  },s,v);
  const has=selector=>wait(s=>!!document.querySelector(s),selector,selector);
  const id=await run(async()=>{
    TAI18n.save({lang:'zh'});TAI18n.apply();
    const lib=TAStore.emptyLibrary(),ch=TACharacterEditor.create(),entry=TAWorldEditor.createEntry();
    Object.assign(ch,{id:0,name:'渡船人（示例）',description:'The ferry runs at noon.',lockedFields:['description','tags','alternate_greetings'],embeddedBookId:'0'});
    Object.assign(entry,{id:0,comment:'渡口',content:'The ferry runs at dusk.',locked:true,keys:['ferry'],stUid:0});
    lib.characters=[ch];lib.worldBooks=[{id:0,name:'雾港（示例）',description:'A tidal harbor.',entries:[entry]},
      {id:'other',name:'山林（示例）',entries:[{...entry,id:'alt',comment:'山路',locked:false}]}];
    lib.writingReferences=[{id:0,edition:'v1',...TAWritingReferences.fromText('外貌示例','上官醺的雨伞。\n'+('银灰色的伞面缀着细细的水珠。\n').repeat(120)+'这段原文只留在本地。','world')}];
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);
    await NIJANModel.ready; NIJANModel.save({baseUrl:'https://qa.invalid/v1',model:'writer',key:'fixture-test',protocol:'chat'});
    const first=NIJANModel.profiles().find(r=>r.active).id;
    NIJANModel.newProfile('润色（示例）');
    NIJANModel.save({baseUrl:'https://qa.invalid/v1',model:'polish',key:'fixture-other',protocol:'chat'});
    const second=NIJANModel.profiles().find(r=>r.active).id;NIJANModel.selectProfile(first);await NIJANModel.flushCredentials();
    window.calls=[];window.answers=[];
    window.fetch=async (url,o)=>{
      if(url!=='https://qa.invalid/v1/chat/completions')throw Error('Unexpected provider destination');
      const body=JSON.parse(o.body);
      calls.push({model:body.model,messages:body.messages});
      const data=answers.shift();if(!data)throw Error('Extra call');
      const content=typeof data==='string'?data:JSON.stringify(data);
      return new Response(JSON.stringify({choices:[{message:{content},finish_reason:'stop'}],
        usage:{prompt_tokens:4000,prompt_tokens_details:{cached_tokens:3500},completion_tokens:100}}),
        {headers:{'content-type':'application/json'}});
    };
    Object.assign(TAUI.state.sel,{character:'0',book:'0',entry:'0'});TAUI.state.cardView='edit';TAUI.go('characters');
    return {first,second};
  });
  const results=async(...values)=>run(v=>{window.answers.push(...v);},values);
  const session=()=>run(()=>{NIJANStudio.flushPersist();return JSON.parse(sessionStorage.getItem('realmweave-studio.v2'));});
  const idle=async()=>wait(()=>!NIJANStudio.running() && !window.answers.length,'AI finished');
  const status=async()=>run(()=>({status:document.querySelector('#ai-status')?.innerText,
    message:document.querySelector('#toast')?.innerText,err:NIJANModel.history().at(-1)?.error,
    running:NIJANStudio.running(),modal:document.querySelector('#modal-root.show')?.innerText,
    calls:calls.map(c=>c.model),queued:answers.length}));
  try{
    await has('#char-form');
    await run(()=>TAUI.openSettings());
    await has('#model-prefix-cache');
    assert.ok(await run(()=>document.querySelector('#model-prefix-cache').checked));
    await click('#model-prefix-cache');
    await wait(()=>NIJANModel.load().prefixCache===false,'disable prefix cache');
    await click('#model-prefix-cache');
    await wait(()=>NIJANModel.load().prefixCache===true,'enable prefix cache');
    await click('#set-close');
    console.log('Advanced cache setting saved and re-enabled');
    assert.equal(await run(()=>document.querySelectorAll('[data-field-lock]').length),11);
    assert.ok(await run(()=>document.querySelector('[data-field=description]').readOnly && document.querySelector('#add-greet').disabled && document.querySelector('#char-tags input').disabled));
    await click('[data-field-lock="description"]');
    await wait(()=>!document.querySelector('[data-field=description]')?.readOnly,'manual unlock');
    await click('[data-field-lock="description"]');
    await wait(()=>document.querySelector('[data-field=description]')?.readOnly,'manual relock');
    await run(()=>TAUI.go('lore'));
    await has('[data-entry-lock="0"]');
    assert.ok(await run(()=>document.querySelector('[data-field=content]').readOnly && document.querySelector('#del-entry').disabled));
    await click('.entry [data-entry-lock="0"]');
    await wait(()=>document.querySelector('[data-field=content]')?.readOnly===false,'directory unlock');
    await click('#lore-editor [data-entry-lock="0"]');
    await wait(()=>document.querySelector('.entry [data-entry-lock]')?.getAttribute('aria-pressed')==='true','directory relock');
    await click('[data-outline-select="0"]');
    await click('#outline-unlock');
    await wait(()=>TAStore.byId(TAUI.state.lib.worldBooks,0).entries[0].locked===false,'bulk unlock');
    await click('#lore-undo');
    await wait(()=>TAStore.byId(TAUI.state.lib.worldBooks,0).entries[0].locked===true,'bulk unlock undo');
    console.log('Outline lock transaction undone on ID zero');
    await run(()=>NIJANStudio.openPair('character',0));
    await has('[data-pair-card]');
    assert.equal(await run(()=>document.querySelector('[data-pair-book]').value),'0');
    await click('[data-pair-protection] > summary');
    await has('[data-pair-field-lock="scenario"]');
    await click('[data-pair-field-lock="scenario"]');
    await wait(()=>TAUI.state.lib.characters[0].lockedFields.includes('scenario'),'pair card lock saved');
    await click('[data-pair-entry-lock="0"]');
    await wait(()=>!TAUI.state.lib.worldBooks[0].entries[0].locked,'pair book lock removed');
    await click('[data-pair-entry-lock="0"]');
    await wait(()=>TAUI.state.lib.worldBooks[0].entries[0].locked,'pair book lock restored');
    await click('[data-pair-protection] > summary');
    await run(()=>{TAUI.state.lib.characters[0].embeddedBookId='other';TAUI.renderStage();});
    assert.equal(await run(()=>document.querySelector('[data-pair-book]').value),'other');
    await change('[data-pair-book]','0');
    await run(()=>TAUI.renderStage());
    assert.equal(await run(()=>document.querySelector('[data-pair-book]').value),'0','manual pick preserved');
    await run(()=>{TAUI.state.lib.characters[0].embeddedBookId='0';TAUI.renderStage();});
    await change('[data-pair-panel] [data-profile-id]',id.second);
    const citation={target:'character',id:'0',field:'description',quote:'at noon'};
    const revise={summary:'Align details',suggestions:[{title:'Ferry',advice:'Align the ferry time.',sources:[citation],changes:[{target:'character',id:0,field:'description',value:'A new departure.'}]}]};
    await input('[data-pair-note]','调整角色描述，保持渡口时间一致。');
    await click('[data-pair-action=revise]');
    await has('[data-act="lock-reference"]');
    assert.equal(await run(()=>calls.length),0);
    await results(revise);
    await click('[data-act="lock-reference"]');
    await idle();await has('[data-locked-skipped]');
    assert.equal(await run(()=>calls[0].model),'polish');
    const meta=await run(()=>{
      const record=NIJANModel.history().at(-1);
      return [record.profileName,record.model,record.usageStats.cachedInputTokens,NIJANModel.usageLabel(record.usageStats)];
    });
    assert.deepEqual(meta.slice(0,3),['润色（示例）','polish',3500]);
    assert.match(meta[3],/命中缓存 3,500 Token/);
    assert.equal(await run(()=>TAUI.state.lib.characters[0].description),'The ferry runs at noon.');
    assert.equal(await run(()=>document.querySelectorAll('[data-pair-report] ~ .ai-change').length),0);
    // Consecutive rounds refer to different locked targets. The top action
    // must refer to the visible round, even when no editable rows survived.
    const retried={summary:'Review the pier',suggestions:[{...revise.suggestions[0],changes:[
      {target:'entry',id:'0',field:'content',value:'A different time.'}]}]};
    for(const [answer,expected] of [[retried,'渡口'],[revise,'描述与外貌']]){
      await input('[data-pair-followup]','再核对一次。');
      await click('[data-pair-refine]');await has('[data-act="lock-reference"]');
      await results(answer);await click('[data-act="lock-reference"]');await idle();
      assert.ok(await run(text=>document.querySelector('[data-locked-skipped] li').textContent.includes(text),expected));
      assert.equal(await run(()=>document.querySelectorAll('[data-unlock-rewrite]').length),1);
    }
    await results(revise);
    await click('[data-unlock-rewrite]');await idle();await has('[data-operation]:enabled');
    assert.equal(await run(()=>TAUI.state.lib.characters[0].lockedFields.includes('description')),false);
    assert.equal(await run(()=>TAUI.state.lib.worldBooks[0].entries[0].locked),true);
    await click('[data-plan] [data-apply]:enabled');
    await wait(()=>TAUI.state.lib.characters[0].description==='A new departure.','single rewrite applied');
    assert.equal(await run(()=>NIJANModel.profiles().find(x=>x.active).id),id.first);
    console.log('Editor locks, pair alignment, preflight without network, ignored locked changes, unlock/rewrite and profile separation OK');
    await input('[data-pair-note]','微调情景。');
    await click('[data-pair-action=revise]');
    await has('[data-act="lock-unlock"]');
    await results({summary:'Check only',suggestions:[]});
    await click('[data-act="lock-unlock"]');
    await idle();
    assert.ok(!await run(()=>TAUI.state.lib.characters[0].lockedFields.includes('scenario')));
    assert.ok(!await run(()=>JSON.parse(calls.at(-1).messages[1].content).lockedCardFields?.includes('scenario')));
    console.log('Preflight unlock-and-send uses new lock scope');
    await run(()=>TAUI.go('characters'));
    await has('[data-field-lock="description"]');
    await click('[data-field-lock="description"]');
    await wait(()=>document.querySelector('[data-field=description]')?.readOnly,'locked for copilot');
    assert.equal(await run(()=>!!document.querySelector('[data-act=editor-copilot]')),false);
    await run(()=>{
      const panel=TAEditorCopilotPanel,sync=panel.sync;
      window.restoreSync=()=>{panel.sync=sync;};
      panel.sync=()=>{
        if(document.querySelector('#char-form') && !document.querySelector('[data-act=editor-copilot]'))
          panel.mount(document.querySelector('.toolbar'));
        sync();
      };
      panel.sync();
    });
    await click('.toolbar [data-act=editor-copilot]');
    await has('[data-copilot-drawer] [data-profile-id]');
    await change('[data-copilot-drawer] [data-profile-id]',id.second);
    await input('[data-copilot-instruction]','校准时间。');
    const co={summary:'Test',suggestions:[{kind:'set',target:'character',id:0,field:'description',value:'Copilot proposal.',sources:[{...citation,quote:'new departure'}]}]};
    await results(co);
    await click('[data-copilot-action=revise]');await has('[data-copilot-result] [data-locked-skipped]');
    assert.equal(await run(()=>calls.at(-1).model),'polish');
    await results(co);
    await click('[data-copilot-result] [data-unlock-rewrite]');await has('[data-copilot-operation]');
    assert.equal(await run(()=>TAUI.state.lib.characters[0].description),'A new departure.');
    await click('[data-copilot-close]');
    await run(()=>restoreSync());
    console.log('Copilot locked-only output stays visible, unlock/rewrite produces a fresh preview');
    await run(()=>{NIJANStudio.selectKit();TAUI.go('studio');});
    await has('#ai-brief');
    await run(()=>{for(const box of document.querySelectorAll('[data-module]'))if(box.checked!==(box.dataset.module==='character'))box.click();});
    await input('#ai-brief','创作雾港守望者克拉拉。');
    for(const s of ['[data-writing-references]','[data-writing-document="0"]']){
      await has(s);if(!await run(q=>document.querySelector(q).open,s))await click(s+' > summary');
    }
    await has('[data-writing-part]');
    await click('[data-writing-part]');await has('[data-writing-priority]');
    await change('[data-writing-priority]','verbatim-patch');
    await input('[data-writing-from]','上官醺');
    await input('[data-writing-to]','克拉拉');
    await input('[data-writing-setting]','雾港，蒸汽时代，守夜人');
    await change('[data-writing-document] [data-profile-id]',id.second);
    await results({summary:'职业道具调整',patches:[
      {quote:'克拉拉的雨伞。',replace:'克拉拉的灯笼。',reason:'夜间照明'},
      {quote:'这段原文只留在本地。',replace:'可以改。',reason:'不采纳的建议'},
      {quote:'大海深处。',replace:'岸上。',reason:'找不到引文'},
      {quote:'水珠',replace:'水滴',reason:'重复引文'}]});
    await click('[data-writing-patch]');
    await has('[data-writing-proposals]');
    assert.equal(await run(()=>document.querySelectorAll('[data-writing-patch-pick]').length),2);
    assert.equal(await run(()=>calls.at(-1).model),'polish');
    await click('[data-writing-patch-pick="0"]');
    await click('[data-writing-confirm-patch]');
    assert.match((await session()).writingSelections[0].patchedText,/克拉拉的灯笼。.*这段原文只留在本地。/s);
    console.log('Reference UI: local rename, filtered conflicts, exact selective patch, per-call profile OK');
    await click('[data-relay-toggle]');
    await has('[data-polish-picker] [data-profile-id]');
    await change('[data-polish-picker] [data-profile-id]',id.second);

    const first={character:{name:'克拉拉',description:'起草稿 [[QV_PIN:1]]',first_mes:'等潮水。'}};
    const second={character:{name:'克拉拉',description:'润色稿 [[QV_PIN:1]]',first_mes:'等潮水。'}};
    await results(first,second);
    await click('#ai-create');
    await idle();await has('[data-relay-version="draft"]');
    const plan=async()=>{const s=await session();return s.plans.find(p=>p.batchId===s.creationBatchId && p.task==='create:character');};
    assert.match((await plan()).operations[0].value.description,/润色稿.*克拉拉的灯笼/s);
    assert.match((await plan()).operations[0].value.description,/这段原文只留在本地/);
    const served=await run(()=>calls.slice(-2)); assert.deepEqual(served.map(c=>c.model),['writer','polish']);
    for(const req of served){assert.doesNotMatch(JSON.stringify(req),/这段原文只留在本地/);assert.match(JSON.stringify(req),/QV_PIN:1/);}
    await click('[data-relay-version="draft"]');
    await wait(()=>document.querySelector('[data-relay-version="draft"]')?.getAttribute('aria-pressed')==='true','draft version selected');
    assert.match((await plan()).operations[0].value.description,/起草稿.*克拉拉的灯笼/s);
    await click('[data-relay-version="polished"]');
    await wait(()=>document.querySelector('[data-relay-version="polished"]')?.getAttribute('aria-pressed')==='true','polished version');
    assert.match((await plan()).operations[0].value.description,/润色稿/);
    assert.equal(await run(()=>NIJANModel.profiles().find(x=>x.active).id),id.first);
    await click('#ai-create-new');
    if(!await run(()=>document.querySelector('[data-relay-toggle]').checked))await click('[data-relay-toggle]');
    await change('[data-polish-picker] [data-profile-id]',id.second);
    await input('#ai-brief','重试接力。');
    await results({character:{name:'克拉拉',description:'底稿未动。'}},{status:'error',error:'Synthetic refusal.'});
    await click('#ai-create');
    await idle();
    assert.equal((await plan()).operations[0].value.description,'底稿未动。');
    await has('[data-relay-failed]');
    console.log('Two-stage drafting, rollback on invalid polish, pin isolation and switching verified');
  } catch(e){console.error(await status());throw e;}
});
