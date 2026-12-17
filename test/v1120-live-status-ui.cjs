/* A real isolated library, sandbox Workers and a local streaming model. */
'use strict';
const assert=require('node:assert/strict');
const http=require('node:http');
const path=require('node:path');
const {once}=require('node:events');
const suite=require('./desktop-fixture.cjs');
const {poll,waitForWorkbench}=require('./desktop-readiness.cjs');
const pack=require('../js/st-pack.js');

suite('v1120-live-status',async({win,open,run,click,input,wait,download})=>{
  const requests=[],external=[],errors=[],api=win.webContents.debugger;
  const server=http.createServer(async(req,res)=>{
    res.setHeader('Access-Control-Allow-Origin','*');
    res.setHeader('Access-Control-Allow-Headers','Content-Type,x-goog-api-key');
    res.setHeader('Access-Control-Allow-Methods','POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Private-Network','true');
    if(req.method==='OPTIONS'){res.writeHead(204);res.end();return;}
    const chunks=[];for await(const chunk of req)chunks.push(chunk);
    res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache'});res.flushHeaders();
    requests.push({body:JSON.parse(Buffer.concat(chunks).toString()),res});
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  win.webContents.session.webRequest.onBeforeRequest((request,done)=>{
    const remote=/^(?:https?|wss?|ftp):/i.test(request.url) && new URL(request.url).origin!==origin;
    if(remote)external.push(request.url);
    done({cancel:remote});
  });
  win.webContents.on('console-message',({level,message})=>{if(level==='error')errors.push(message);});
  const select=(selector,value)=>run((q,v)=>{
    const node=document.querySelector(q);if(!node || node.disabled)throw Error('Unavailable '+q);
    node.value=v;if(node.value!==v)throw Error('Missing '+v+' in '+q);
    node.dispatchEvent(new Event('change',{bubbles:true}));
  },selector,String(value));
  const text=selector=>run(q=>document.querySelector(q).textContent,selector);
  const value=selector=>run(q=>document.querySelector(q).value,selector);
  const disabled=selector=>run(q=>document.querySelector(q).disabled,selector);
  const available=q=>wait(s=>document.querySelector(s)?.disabled===false,'enabled '+q,q);
  const source=key=>'[data-sb-source="'+key+'"]';
  const row=i=>'[data-sb-row="'+i+'"] ';
  const control=(i,key)=>row(i)+'[data-sb-field="'+key+'"]';
  const stage=(i,key)=>row(1)+'[data-sb-stage="'+i+'"] [data-sb-stage-field="'+key+'"]';
  const action=id=>'[data-playtest-action="'+id+'"]',send=action('send'),apply=action('status-apply');
  const debug='[data-playtest-status]',turn='[data-status-turn]',compose='[data-playtest-input]';
  const field=i=>'[data-status-field="'+i+'"] ',number='[data-status-number]',slider='[data-status-range]',mood='[data-status-enum]';
  const snapshot=()=>run(()=>{const {characters,worldBooks,regexScripts}=TAUI.state.lib;return {characters,worldBooks,regexScripts};});
  const session=()=>run(()=>JSON.parse(sessionStorage.getItem('quilvori-playtest.v1')).session);
  async function fits(width,selector){
    await api.sendCommand('Emulation.setDeviceMetricsOverride',{width,height:910,deviceScaleFactor:1,mobile:false});
    await wait(w=>innerWidth===w,'viewport '+width,width);
    const overflow=await run(async q=>{
      await document.fonts.ready;await new Promise(requestAnimationFrame);
      return Array.from(document.querySelectorAll('html,#stage,'+q)).filter(node=>node.clientWidth>0 && node.scrollWidth>node.clientWidth+1)
        .map(node=>[node.tagName,node.className,node.clientWidth,node.scrollWidth]);
    },selector);
    assert.deepEqual(overflow,[],width+'px layout');
  }
  async function openWorkshop(){
    await win.loadFile(path.join(__dirname,'..','regex.html'),{query:{tool:'status-builder',card:'0'}});
    await waitForWorkbench(run,'regex');
    await wait(()=>document.querySelector('[data-sb-card]')?.value==='0','load card zero');
  }
  async function checkAll(){
    for(const q of ['[data-sb-choice=rule]','[data-sb-choice=greeting]','[data-sb-choice=script]','[data-sb-embed]','[data-sb-world]'])
      if(!await run(q=>document.querySelector(q).checked,q))await click(q);
  }
  async function saveBar(){
    await available('[data-sb-apply]');await click('[data-sb-apply]');
    await wait(()=>!document.querySelector('[data-status-builder]').inert && !document.querySelector('[data-sb-receipt]').hidden &&
      !document.querySelector('[data-sb-world]').checked && TAUI.state.save==='saved','saved bar and receipt');
  }
  async function request(prompt){
    const index=requests.length;
    if(prompt!==null)await input(compose,prompt);
    const target=prompt===null?action('regenerate'):send;
    await available(target);await click(target);
    await poll(()=>requests.length>index,'loopback request '+(index+1));
    assert.ok(await disabled(apply),'no writes to an in-flight request');
    return requests[index];
  }
  function stream({res},text,end=false){
    res.write('data: '+JSON.stringify({candidates:[{content:{parts:[{text}]},...(end?{finishReason:'STOP'}:{})}]})+'\n\n');
    if(end)res.end();
  }
  async function finish(request,content){
    stream(request,content,true);
    await wait(()=>!NIJANStudio.running() && !document.querySelector('[data-playtest-live]'),'stream completed');
  }
  const warnings=()=>run(()=>[...document.querySelectorAll('[data-status-warning]')].map(el=>el.dataset.statusWarning).sort());
  const first='At the harbor.  \nOld text.',instruction='Keep the author’s directions.';
  const message=(trust,state,place='灯塔')=>'<harbor>\n地点: '+place+'\n信任 [0..100]: '+trust+'/100\n心情: '+state+'\n</harbor>';
  const rule='守约时增加，失信时减少。',greeting=message(42,'平静');
  try{
    await open('index');api.attach('1.3');
    await run(async(first,instruction)=>{
      TAI18n.save({lang:'en'});
      const lib=TAStore.emptyLibrary();
      lib.characters=[{...TACharacterEditor.create(),id:0,name:'Mara',description:'Lighthouse keeper',embeddedBookId:'0',
        first_mes:first,post_history_instructions:instruction,alternate_greetings:['A different opening.'],
        stMetadata:{extensions:{vendor:{zero:0}}}},
        {...TACharacterEditor.create(),id:'legacy',name:'Legacy',first_mes:'Old note\n<stats>\nHP [-10..10]: 0/10\n</stats>'},
        {...TACharacterEditor.create(),id:'empty',name:'Plain',first_mes:'A quiet morning.'}];
      lib.worldBooks=[{id:0,name:'Port',entries:[{id:'0',stUid:0,content:'Handwritten.',keys:['lighthouse'],comment:'Keep this.'}]}];
      await TAUI.commitLibrary(TAStore.verify(lib),[],true);
    },first,instruction);
    await openWorkshop();
    const before=await snapshot();
    await select('[data-sb-card]','empty');
    assert.ok(await disabled('[data-sb-world]'));assert.ok((await text('[data-sb-world-hint]')).trim());
    await select('[data-sb-card]','0');
    for(const name of ['romance','rpg']){
      await click('[data-sb-live-preset='+name+']');
      assert.ok(await run(()=>document.querySelector('[data-sb-options]').value &&
        document.querySelector('[data-sb-step]').value && document.querySelectorAll('[data-sb-stage]').length>=2));
    }
    await click('[data-sb-preset=romance]');
    for(let i=5;i>0;i--)await click(row(i)+'[data-sb-move=remove]');
    await input('[data-sb-title]','Harbor watch');await input('[data-sb-tag]','harbor');
    await input(control(0,'label'),'地点');await input(control(0,'value'),'灯塔');
    await select('[data-sb-kind]','meter');await click('[data-sb-add]');
    await input(control(1,'label'),'信任');await input(control(1,'value'),'42');
    await click(row(1)+'[data-sb-dynamic] > summary');
    await input(row(1)+'[data-sb-rule]',rule);await input(row(1)+'[data-sb-step]','5');
    await click(row(1)+'[data-sb-add-stage]');
    await input(stage(0,'max'),'44');await input(stage(0,'label'),'陌生');await input(stage(0,'guidance'),'保持距离。');
    await click(row(1)+'[data-sb-add-stage]');
    await input(stage(1,'min'),'44');await input(stage(1,'label'),'熟稔');await input(stage(1,'guidance'),'分享近况。');
    await checkAll();
    assert.ok(await disabled('[data-sb-apply]'),'closed intervals cannot share an endpoint');
    assert.ok(await run(q=>!document.querySelector(q).hidden,row(1)+'[data-sb-error]'));
    await input(stage(1,'min'),'45');await available('[data-sb-apply]');
    await select('[data-sb-kind]','enum');await click('[data-sb-add]');
    await input(control(2,'label'),'心情');await input(row(2)+'[data-sb-options]','设置, 平静\n保存，平静\nRemove');
    await click(row(2)+'[data-sb-remove-option="3"]');
    await select(control(2,'value'),'平静');await input(row(2)+'[data-sb-rule]','随互动变化。');
    assert.deepEqual(await run(q=>[...document.querySelector(q).options].map(o=>o.textContent),control(2,'value')),['设置','平静','保存']);
    assert.ok(await run(()=>[...document.querySelectorAll('[data-sb-stage-field],[data-sb-rule],[data-sb-options],select[data-sb-field] option')]
      .every(node=>node.hasAttribute('data-no-translate'))));
    assert.equal(await text(source('greetingBlock')),greeting);
    const prompt=await text(source('promptRule')),entry=JSON.parse(await text(source('worldEntry')));
    assert.ok(prompt.endsWith(greeting) && entry.content.includes(rule) && entry.content.includes('±5'));
    await run(()=>{TAUI.copyText=async value=>{window.copied=value;};});
    await click('.sb-world-source > summary');await click('[data-sb-copy=worldEntry]');
    assert.deepEqual(JSON.parse(await run(()=>window.copied)),entry);
    for(const width of [390,1280])await fits(width,'[data-status-builder],.sb-field,.sb-stage,.sb-world-source');
    // Simulate a failed durable write without making any of the three works visible.
    await run(async()=>{
      const db=TALibraryDB.database;
      try{TALibraryDB.database=()=>null;await document.querySelector('[data-sb-apply]').onclick();}
      finally{TALibraryDB.database=db;}
    });
    assert.deepEqual(await snapshot(),before);
    await saveBar();
    const original=await snapshot(),card=original.characters[0],book=original.worldBooks[0],script=original.regexScripts[0];
    const bar=card.statusBar,managed=book.entries[1];
    assert.deepEqual([bar.version,bar.scriptId,bar.bookId,bar.worldEntryId,bar.writeWorldEntry],[1,script.id,0,managed.id,true]);
    assert.deepEqual(bar.written,{first_mes:greeting,post_history_instructions:prompt});
    assert.equal(card.first_mes,first+'\n\n'+greeting);assert.equal(card.post_history_instructions,instruction+'\n\n'+prompt);
    assert.deepEqual(card.stMetadata.extensions.regex_scripts,[script]);
    assert.deepEqual(book.entries[0],before.worldBooks[0].entries[0]);
    assert.deepEqual(managed,{...entry,id:bar.worldEntryId,workSource:{statusBar:true,characterId:0,bookId:0}});
    assert.deepEqual(bar.spec.fields[1].stages,[{min:0,max:44,label:'陌生',guidance:'保持距离。'},
      {min:45,max:100,label:'熟稔',guidance:'分享近况。'}]);
    assert.deepEqual(bar.spec.fields[2],{type:'enum',label:'心情',value:'平静',options:['设置','平静','保存'],rule:'随互动变化。'});
    await openWorkshop();assert.deepEqual(await snapshot(),original);
    assert.equal(await value(control(2,'value')),'平静');assert.equal(await value(stage(1,'guidance')),'分享近况。');
    assert.equal(await value(row(1)+'[data-sb-step]'),'5');assert.equal(await value(row(1)+'[data-sb-rule]'),rule);
    assert.equal(await text(source('promptRule')),prompt);assert.deepEqual(JSON.parse(await text(source('worldEntry'))),entry);
    await input('[data-sb-title]','Discard this draft');await click('[data-sb-load]');
    assert.equal(await value('[data-sb-title]'),'Harbor watch');
    await input('[data-sb-title]','Updated watch');await input(row(1)+'[data-sb-rule]','Second edition.');
    await checkAll();await saveBar();
    const updated=await snapshot();
    assert.equal(updated.regexScripts.length,1);assert.equal(updated.regexScripts[0].id,script.id);
    assert.equal(updated.regexScripts[0].scriptName,'Updated watch');
    assert.equal(updated.worldBooks[0].entries.length,2);assert.equal(updated.worldBooks[0].entries[1].id,managed.id);
    assert.ok(updated.worldBooks[0].entries[1].content.includes('Second edition.'));
    assert.equal(updated.characters[0].first_mes,card.first_mes);
    assert.ok(!updated.characters[0].post_history_instructions.includes(rule));
    const history=await run(async id=>Promise.all([['characters','0'],['worldBooks',0],['regexScripts',id]]
      .map(async([kind,key])=>(await TAHistory.list(kind,key))[0].value)),script.id);
    assert.deepEqual(history,[card,book,script]);
    await click('[data-sb-undo]');
    await wait(()=>!document.querySelector('[data-status-builder]').inert && document.querySelector('[data-sb-receipt]').hidden,'atomic undo');
    assert.deepEqual(await snapshot(),original);
    console.log('Workshop: live presets, custom fields and exact reload, constant world entry, script history, failed save and atomic undo passed.');

    await click('[data-sb-load]');await select('[data-sb-destination]','system_prompt');
    await click('[data-sb-apply]');
    await wait(()=>!!document.querySelector('#modal-root [data-act=migrate]'),'choose status destination migration');
    await click('#modal-root [data-act=migrate]');
    await wait(()=>TAUI.state.lib.characters[0].statusBar.destination==='system_prompt' &&
      !document.querySelector('[data-status-builder]').inert && TAUI.state.save==='saved','status destination moved');
    const moved=(await snapshot()).characters[0];
    assert.equal(moved.post_history_instructions,instruction);
    assert.equal(moved.system_prompt,prompt);
    assert.deepEqual(moved.statusBar.written,{first_mes:greeting,system_prompt:prompt});
    await click('[data-sb-undo]');
    await wait(()=>!document.querySelector('[data-status-builder]').inert && document.querySelector('[data-sb-receipt]').hidden,'undo status move');
    assert.deepEqual(await snapshot(),original);
    console.log('A08: migrated the workshop prompt and restored the previous destination with a single undo.');

    await click('[data-sb-load]');await select('[data-sb-destination]','system_prompt');
    await input(row(1)+'[data-sb-rule]','New rules for this card only.');
    await click('[data-sb-world]');await click('[data-sb-apply]');
    await wait(()=>document.querySelector('#modal-root')?.textContent.includes('skip the superseded rule'),'explain the card-only migration');
    await click('#modal-root [data-act=migrate]');
    await wait(()=>TAUI.state.lib.characters[0].statusBar.skipWorldEntry===true &&
      !document.querySelector('[data-status-builder]').inert && TAUI.state.save==='saved','preserve original rule in the book');
    const cardOnly=await snapshot();
    assert.deepEqual(cardOnly.worldBooks,original.worldBooks);
    const activeRules=await run(lib=>{
      const card=lib.characters[0],book=lib.worldBooks[0];
      const assembled=TAContextAssembler.assemble({card,book,greetingIndex:0,budget:4096});
      return TAContextAssembler.toModelMessages(assembled).map(row=>row.content).join('\n');
    },cardOnly);
    assert.ok(activeRules.includes('New rules for this card only.') && !activeRules.includes(rule));
    await click('[data-sb-undo]');
    await wait(()=>!document.querySelector('[data-status-builder]').inert && document.querySelector('[data-sb-receipt]').hidden,'undo card-only move');
    assert.deepEqual(await snapshot(),original);
    console.log('A08: moving only the card prompt skipped the superseded rule without changing the source book.');

    // The previous script may lag behind a deliberately book-only edit.
    // Reload to require a durable historical match, then resave the first edition.
    await click('[data-sb-load]');
    for(const q of ['[data-sb-choice=rule]','[data-sb-choice=greeting]','[data-sb-choice=script]','[data-sb-embed]'])await click(q);
    await input('[data-sb-title]','Book only');await input(row(1)+'[data-sb-rule]','Watch the tide.');await saveBar();
    const partial=await snapshot();
    assert.deepEqual(partial.regexScripts,original.regexScripts);
    assert.equal(partial.characters[0].first_mes,card.first_mes);
    assert.ok(partial.worldBooks[0].entries[1].content.includes('Watch the tide.'));
    await openWorkshop();
    await input('[data-sb-title]','Watch again');await checkAll();await saveBar();
    const resynced=await snapshot();
    assert.deepEqual(resynced.regexScripts.map(s=>s.id),[script.id]);
    assert.equal(resynced.characters[0].stMetadata.extensions.regex_scripts[0].scriptName,'Watch again');
    assert.equal(resynced.worldBooks[0].entries.length,2);
    await input('[data-sb-title]','Harbor watch');await input(row(1)+'[data-sb-rule]',rule);await checkAll();await saveBar();
    const baseline=await snapshot();
    assert.deepEqual(baseline,{...original,characters:[{...card,updatedAt:baseline.characters[0].updatedAt},...original.characters.slice(1)],
      worldBooks:[{...book,updatedAt:baseline.worldBooks[0].updatedAt}]});
    console.log('Resynced a book-only revision using an earlier verified script after reloading.');

    await open('studio');await click('[data-mode=playtest]');
    await run(async origin=>{
      await NIJANModel.ready;
      NIJANModel.save({baseUrl:origin+'/v1beta',protocol:'gemini',key:'local-test-only',model:'fixture'});
      await NIJANModel.flushCredentials();TAPlaytestPanel.paintConnection();
    },origin);
    const pick=key=>'[data-playtest-pick="'+key+'"]';
    await select(pick('card'),'0');
    await wait(()=>document.querySelector('[data-playtest-status][data-source=card]')?.open,'automatic status detection');
    assert.equal(await value(turn),'0');assert.equal(await text(field(1)+'[data-status-stage]'),'陌生');
    assert.ok(await run(()=>!!document.querySelector('[data-status-ok]')));
    assert.ok(await run(()=>[...document.querySelectorAll('[data-status-label],[data-status-value],[data-status-stage],[data-status-guidance],[data-status-enum] option')]
      .every(node=>node.hasAttribute('data-no-translate'))));
    const one=await request('Keep the promise.');
    stream(one,'First reply.');
    await wait(()=>document.querySelector('[data-playtest-live] .playtest-text')?.textContent==='First reply.','stream fragment');
    await finish(one,'\n'+message(49,'设置'));
    assert.equal(await value(turn),'1');
    assert.equal(await text(field(1)+'[data-status-delta=up]'),'+7');
    assert.equal(await text(field(1)+'[data-status-transition]'),'陌生 → 熟稔');
    assert.equal(await text(field(1)+'[data-status-guidance]'),'分享近况。');
    assert.equal(await text(field(2)+'[data-status-change]'),'平静 → 设置');
    assert.deepEqual(await warnings(),['step_exceeded']);
    assert.equal(await text('[data-status-warning] strong[data-no-translate]'),'信任');
    await select(turn,0);
    assert.equal(await text(field(1)+'[data-status-value]'),'42');
    assert.ok(await run(q=>!document.querySelector(q),apply),'a historical turn is read-only');
    await select(turn,1);
    await finish(await request(null),'Outside.\n'+message(110,'invalid'));
    assert.deepEqual(await warnings(),['invalid_enum','out_of_range','step_exceeded']);
    assert.ok(await disabled(apply));
    await click(action('swipe-prev'));assert.deepEqual(await warnings(),['step_exceeded']);
    await click(action('swipe-next'));assert.equal(await text(field(1)+'[data-status-value]'),'110');
    await input(number,'43');await select(mood,'平静');await click(action('status-reset'));
    assert.equal(await value(number),'110');assert.equal(await value(mood),'invalid');assert.ok(await disabled(apply));
    await click(action('swipe-prev'));
    await finish(await request('Next morning.'),'No report today.');
    assert.deepEqual(await warnings(),['missing_block']);
    assert.equal(await value(number),'49','missing values are prefilled from the last valid observation');
    await click(action('edit'));assert.ok(await disabled(apply));await click(action('cancel-edit'));
    await input(number,'44');assert.equal(await value(slider),'44');
    await select(mood,'保存');await click(apply);
    const repaired='No report today.\n\n'+message(44,'保存');
    assert.equal((await session()).messages.at(-1).content,repaired);
    assert.equal(await text(field(1)+'[data-status-delta=down]'),'-5');
    assert.deepEqual(await warnings(),[]);
    const three=await request('Check repairs.');
    assert.ok(three.body.contents.some(m=>m.role==='model' && m.parts.some(p=>p.text===repaired)));
    const pre='Written before.\n',tail='\nWritten after.',actual=pre+message(46,'保存')+tail;
    await finish(three,actual);
    await input(compose,'Continue without losing this draft.');
    await input(number,'41');assert.equal(await value(slider),'41');
    assert.equal(await text('[data-status-draft-stage]'),'陌生');
    await click(action('status-reset'));assert.equal(await value(number),'46');
    for(const width of [390,1280])await fits(width,'[data-playtest-panel],.playtest-inspector,[data-playtest-status],.pt-status-fields,[data-status-field]');
    // Use an actual pointer drag, including Chromium's native range input events.
    const pos=await run(async q=>{
      const node=document.querySelector(q);
      node.scrollIntoView({block:'center',behavior:'instant'});await new Promise(requestAnimationFrame);
      const {left,top,width,height}=node.getBoundingClientRect();
      if(!width || !height || document.elementFromPoint(left+width/2,top+height/2)!==node)throw Error('Hidden range input');
      return {left,top,width,height};
    },slider);
    for(const [type,fraction] of [['mousePressed',0.46],['mouseMoved',0.32],['mouseReleased',0.32]]){
      await api.sendCommand('Input.dispatchMouseEvent',{type,button:'left',buttons:type==='mouseReleased'?0:1,clickCount:1,
        x:pos.left+pos.width*fraction,y:pos.top+pos.height/2});
    }
    await wait(()=>Number(document.querySelector('[data-status-number]').value)<44,'slider drag mirrors to number');
    assert.equal(await value(slider),await value(number));
    assert.equal(await text('[data-status-draft-stage]'),'陌生');
    await input(slider,'43');assert.equal(await value(number),'43');
    await select(mood,'设置');await input('[data-status-text]','海岸 & {{user}}');
    await click('[data-playtest-messages] > summary');
    await click(apply);
    const changed=pre+message(43,'设置','海岸 &amp; &#123;&#123;user&#125;&#125;')+tail;
    assert.equal((await session()).messages.at(-1).content,changed);
    assert.equal(await value(compose),'Continue without losing this draft.');
    assert.equal(await value('[data-playtest-view]'),'next');
    assert.deepEqual(await warnings(),[]);
    await wait(expected=>[...document.querySelectorAll('[data-playtest-messages] pre[data-no-translate]')]
      .some(node=>node.textContent===expected),'new assistant text in next context',changed);
    await wait(()=>{
      const frame=document.querySelector('.playtest-message:last-child iframe.playtest-preview[sandbox=""][referrerpolicy="no-referrer"]');
      return frame?.srcdoc.includes('<progress value="43" max="100"') && frame.srcdoc.includes('qv-badge') &&
        frame.srcdoc.includes('设置') && frame.srcdoc.includes('Written after.') && frame.srcdoc.includes("script-src 'none'");
    },'updated real Worker preview');
    await click(debug+' > summary');await wait(()=>!document.querySelector('[data-playtest-status]').open,'fold status panel');
    await open('studio');
    await wait(()=>!!document.querySelector('[data-playtest-status][data-source=card]'),'reload of edited conversation');
    assert.ok(!await run(()=>document.querySelector('[data-playtest-status]').open));
    await click(debug+' > summary');
    assert.equal(await value(number),'43');assert.equal(await value(mood),'设置');
    const next=await request('Last question.');
    const transcript=next.body.contents.filter(m=>m.role==='model').flatMap(m=>m.parts.map(p=>p.text));
    assert.equal(transcript.at(-1),changed);
    assert.ok(!transcript.includes(actual),'the superseded reading is gone');
    assert.doesNotMatch(JSON.stringify(next.body),/qv-badge|qv-status|<progress/);
    await finish(next,changed);assert.deepEqual(await warnings(),['no_change']);
    assert.equal(await run(()=>document.querySelector('[data-status-warning]').dataset.level),'info');
    await select(turn,2);assert.equal(await text(field(1)+'[data-status-value]'),'44');
    await click(action('restart'));await click('#modal-root [data-act=restart]');
    await wait(()=>document.querySelector('[data-status-turn]')?.value==='0','restart at greeting');
    assert.equal(await value(number),'42');
    await input(number,'39');await click(apply);
    assert.equal((await session()).messages[0].content,first+'\n\n'+message(39,'平静'));
    await select(pick('greeting'),1);assert.deepEqual(await warnings(),['missing_block']);
    await select(pick('card'),'legacy');
    assert.ok(await run(()=>document.querySelector('[data-playtest-status][data-source=inferred]')?.open));
    assert.equal(await value(number),'0');
    await input(number,'-5');await click(apply);
    assert.equal((await session()).messages[0].content,'Old note\n<stats>\nHP [-10..10]: -5/10\n</stats>');
    await select(pick('card'),'empty');
    assert.ok(await run(()=>!!document.querySelector('[data-playtest-status][data-source=none]:not([open])') &&
      !document.querySelector('[data-status-field]')));
    assert.deepEqual(await snapshot(),baseline,'playtest edits never modify the library');
    console.log('Playtest: loopback streaming, swipes, diffs, warnings, range drag, next prompt, reload, greeting, legacy and plain cards passed.');

    await open('characters');await click('[data-act=view-edit]');await click('#st-bundle > summary');
    const {filename,bytes}=await download('#st-bundle [data-st-pack]');
    assert.match(filename,/\.quilvori-st\.json$/);
    const packet=pack.parse(bytes.toString('utf8')),native=pack.cardData(pack.bytes(packet.character)).data;
    assert.equal(native.first_mes,card.first_mes);assert.equal(native.post_history_instructions,card.post_history_instructions);
    assert.equal(native.extensions.regex_scripts[0].findRegex,script.findRegex);
    assert.deepEqual(native.extensions.vendor,{zero:0});
    assert.equal(packet.regexScripts[0].id,script.id);
    const find=rows=>Object.values(rows).filter(row=>row.content===managed.content && row.constant);
    assert.equal(find(native.character_book.entries).length,1);
    assert.equal(find(packet.worldBooks[0].data.entries).length,1);
    assert.doesNotMatch(JSON.stringify([native,packet]),/"(?:statusBar|worldEntryId|workSource|written)":/);
    assert.deepEqual(await snapshot(),baseline);

    // Load a synthetic reviewed batch, and exercise the real inline draft editor.
    await run(async()=>{
      const virtual=structuredClone(TAUI.state.lib),inputs={brief:'Follow the light',modules:TACreationBundle.modules};
      const plan=(kind,value)=>TACreativeBatch.plan(virtual,kind,{[kind]:value},{},{batchId:0,inputs});
      const status=TAStatusBuilder.createLivePreset('romance');
      status.fields=[status.fields[2],status.fields[4]];
      const plans=[plan('character',{name:'Scout',description:'The lookout',first_mes:'Ahoy.'}),
        plan('world',{name:'Cape',entries:[{comment:'Tower',content:'A beacon.',keys:['tower']}]}),
        plan('status',status),plan('regex',{scriptName:'Wave',findRegex:'/wave/g',replaceString:'wave back'}),
        plan('quick',{name:'Directions',replies:[{label:'Look',message:'Look up.'}]})];
      await TAStudioDrafts.keep(plans[0]);await TAStudioDrafts.keep(plans[1]);
      sessionStorage.setItem('realmweave-studio.v2',JSON.stringify({mode:'create',creationBatchId:0,...inputs,plans}));
    });
    await open('studio');
    const draft='[data-create-module=status] ';
    await click(draft+'[data-edit-draft]');
    const inline=(i,key)=>draft+'[data-inline-draft-editor] fieldset.draft-editor-fields:nth-child('+i+') [data-inline-field="'+key+'"]';
    await select(inline(1,'type'),'enum');await input(inline(1,'options'),'保存,设置\n确认');
    await select(inline(1,'value'),'设置');await input(inline(1,'rule'),'Switch on arrival.');
    await select(inline(2,'type'),'text');await select(inline(2,'type'),'meter');
    await input(inline(2,'stepLimit'),'3.25');await input(inline(2,'rule'),'Move slowly.');
    await click(draft+'[data-save-inline-draft]');
    await wait(()=>document.querySelector('[data-create-module=status] [data-inline-draft-editor]')?.hidden,'new types compile after editing');
    await click('[data-adopt-bundle="0"]');
    await wait(()=>!!document.querySelector('[data-bundle-workshop]'),'adopt live kit');
    const scout=(await snapshot()).characters.find(c=>c.name==='Scout');
    const [state,gauge]=scout.statusBar.spec.fields;
    assert.deepEqual(state,{type:'enum',label:state.label,value:'设置',options:['保存','设置','确认'],rule:'Switch on arrival.'});
    assert.deepEqual(gauge,{type:'meter',label:gauge.label,min:0,max:100,value:50,stepLimit:3.25,rule:'Move slowly.'});
    assert.match(scout.post_history_instructions,/±3\.25/);
    await click('#ai-undo');await wait(()=>TAUI.state.lib.characters.length===3 && TAStudioDrafts.pending().length===2,'undo the five drafts');
    assert.deepEqual(await snapshot(),baseline);
    console.log('Inline meter/enum/text changes, complete live kit adoption and exact undo passed.');

    // A02. Edit the actual card duplicate with the workshop's default switches.
    await run(()=>{TAUI.state.sel.character=0;TAUI.state.cardView='edit';TAUI.go('characters');});
    await click('[data-act=dup]');
    const duplicateId=await run(async()=>{
      await TAUI.flush();
      const id=TAUI.state.sel.character;TAUI.openAddress(TAStatusBuilderPanel.address(id));return id;
    });
    assert.deepEqual(await run(()=>['choice=script','embed','world'].map(k=>document.querySelector('[data-sb-'+k+']').checked)),
      [false,true,false]);
    await input('[data-sb-title]','Private watch');await input(control(0,'label'),'Private location');await saveBar();
    const published=await run(async()=>(await TALibraryDB.readCommittedLibrary()).library);
    const duplicate=published.characters.find(row=>row.id===duplicateId);
    assert.notEqual(duplicate.statusBar.scriptId,script.id);
    assert.equal(duplicate.statusBar.worldEntryId,undefined);
    assert.equal(duplicate.stMetadata.extensions.regex_scripts[0].id,duplicate.statusBar.scriptId);
    assert.equal(duplicate.stMetadata.extensions.regex_scripts[0].scriptName,'Private watch');
    assert.deepEqual(published.characters.find(row=>row.id===0),baseline.characters[0]);
    assert.deepEqual(published.regexScripts,baseline.regexScripts);
    assert.deepEqual(published.worldBooks,baseline.worldBooks);
    console.log('A02: the duplicate owns a private status script. The original card, global script and book are unchanged.');

    // A07. A shared book must list its other readers before a new rule is saved.
    await click('[data-sb-world]');await click('[data-sb-apply]');
    await wait(()=>!!document.querySelector('#modal-root [data-act=card]'),'shared-book scope');
    assert.match(await text('#modal-root p[data-no-translate]'),/Mara \(#0\)/);
    assert.ok(await run(()=>document.activeElement===document.querySelector('#modal-root [data-act=card]')));
    await click('#modal-root [data-act=no]');
    assert.deepEqual((await snapshot()).worldBooks,baseline.worldBooks);
    await click('[data-sb-apply]');
    await wait(()=>!!document.querySelector('#modal-root [data-act=card]'),'choose card-only rules');
    await click('#modal-root [data-act=card]');
    await wait(id=>TAUI.state.save==='saved' && !document.querySelector('[data-sb-world]').checked &&
      !!TAStore.byId(TAUI.state.lib.characters,id).statusBar.written.post_history_instructions,'rule saved to the card only',duplicateId);
    assert.deepEqual((await snapshot()).worldBooks,baseline.worldBooks);
    console.log('A07: shared readers are visible. Cancelling and writing to the card only both leave the shared book intact.');

    // A03. A body conflict is visible and atomic. The duplicate entry belongs to its author.
    const selectRule=()=>run(id=>TAUI.openAddress(TASearch.href({kind:'entry',id,parentId:0,field:'content'})),managed.id);
    const workshop=()=>run(()=>TAUI.openAddress(TAStatusBuilderPanel.address(0)));
    await selectRule();
    await input('#lore-editor [data-field=content]','Handwritten rule.');await click('#lore-editor [data-field=enabled]');
    await run(()=>TAUI.flush());await workshop();await click('[data-sb-load]');
    const handwritten=await snapshot();
    await input('[data-sb-title]','New skin');await click('[data-sb-apply]');
    await wait(()=>!!document.querySelector('#modal-root .integrity-diff pre[data-no-translate]'),'rule conflict diff');
    assert.ok((await text('#modal-root .integrity-diff')).includes('Handwritten rule.'));
    assert.deepEqual(await snapshot(),handwritten);
    await click('#modal-root [data-act=no]');await selectRule();await click('#dup-entry');
    await input('#lore-editor [data-field=content]','Private copy.');await run(()=>TAUI.flush());
    const copy=(await snapshot()).worldBooks[0].entries.find(row=>row.content==='Private copy.');
    assert.equal(copy.workSource?.statusBar,undefined);
    await selectRule();await click('#del-entry');
    await wait(()=>!!document.querySelector('#modal-root [data-act=yes]:enabled'),'delete original rule');
    await click('#modal-root [data-act=yes]');
    await wait(id=>!TAStore.byId(TAUI.state.lib.worldBooks[0].entries,id),'original removed',managed.id);
    await workshop();await click('[data-sb-load]');await click('[data-sb-apply]');
    await wait(()=>!!document.querySelector('#modal-root [data-act=yes]'),'create a replacement entry explicitly');
    await click('#modal-root [data-act=yes]');
    await wait(()=>TAUI.state.lib.worldBooks[0].entries.length===3 && TAUI.state.save==='saved','new managed rule saved');
    const restored=(await snapshot()).worldBooks[0].entries;
    assert.deepEqual(restored.find(row=>row.id===copy.id),copy);
    assert.equal(restored.filter(row=>row.workSource?.statusBar).length,1);
    console.log('A03: manual edits blocked the transaction. A confirmed new rule left the author’s copy intact.');

    // D01. Keep the document alive across the clear, a late response and same-ID replacements.
    const isolated=await run(async()=>{
      const {runTask,configured}=NIJANModel,before=TALibraryDB.identity();
      let finish,signal,sent;
      NIJANModel.configured=()=>true;
      NIJANModel.runTask=(_kind,input,options)=>new Promise(resolve=>{
        signal=options.signal;finish=()=>resolve({status:{...input.currentDraft,title:'Late old result'}});
      });
      const design=()=>{
        const brief=document.querySelector('[data-sb-brief]');
        brief.value='Design a bar';brief.oninput();
        return document.querySelector('[data-sb-design]').onclick();
      };
      try{
        const pending=design();
        await TAUI.commitLibrary(TAStore.emptyLibrary(),[],true);
        finish();await pending;
        TAUI.openAddress(TAStatusBuilderPanel.address());
        NIJANModel.runTask=async(_kind,input)=>{sent=input;return {status:input.currentDraft};};
        await design();
        return {replaced:before!==TALibraryDB.identity(),aborted:signal.aborted,card:sent.card,title:sent.currentDraft.title,
          expected:TAStatusBuilder.createPreset('romance',TAUI.t).title,undo:!document.querySelector('[data-sb-receipt]').hidden};
      }finally{Object.assign(NIJANModel,{runTask,configured});}
    });
    assert.deepEqual(isolated,{replaced:true,aborted:true,card:null,title:isolated.expected,expected:isolated.expected,undo:false});
    await run(async card=>{
      const next=TAStore.emptyLibrary();
      card.statusBar.spec.title='Another library';next.characters=[card];
      await TAUI.commitLibrary(TAStore.verify(next),[],false,null,{resetWorldEditors:true});
      TAUI.openAddress(TAStatusBuilderPanel.address(0));
    },card);
    assert.equal(await value('[data-sb-title]'),'Another library');
    const revise=title=>run(async title=>{
      const next=structuredClone(TAUI.state.lib);next.characters[0].statusBar.spec.title=title;
      await TAUI.commitLibrary(next);TAUI.renderStage();
    },title);
    await revise('Restored in this library');
    assert.equal(await value('[data-sb-title]'),'Restored in this library');
    await input('[data-sb-title]','Unsaved local draft');await revise('Changed again');
    assert.equal(await value('[data-sb-title]'),'Unsaved local draft');
    assert.ok((await text('[data-sb-notice]')).includes('draft'));
    await click('[data-sb-load]');assert.equal(await value('[data-sb-title]'),'Changed again');
    await run(async()=>{
      const next=TAStore.emptyLibrary();
      next.characters=[{...TACharacterEditor.create(),id:0,name:'Blank'}];
      await TAUI.commitLibrary(TAStore.verify(next),[],true);TAUI.renderStage();
    });
    await input('[data-sb-title]','Draft for an empty card');
    await run(async bar=>{
      const next=structuredClone(TAUI.state.lib);
      next.characters[0].statusBar=bar;
      await TAUI.commitLibrary(next);TAUI.renderStage();
    },card.statusBar);
    assert.equal(await value('[data-sb-title]'),'Draft for an empty card');
    assert.ok((await text('[data-sb-notice]')).includes('draft'));
    await click('[data-sb-choice=rule]');await click('[data-sb-apply]');
    await wait(()=>!!document.querySelector('#modal-root [data-act=no]'),'confirm overwrite of the first saved configuration');
    await click('#modal-root [data-act=no]');
    assert.deepEqual((await snapshot()).characters[0].statusBar,card.statusBar);
    console.log('D01: clear cancelled design and removed the old draft and undo. Remount refreshed clean drafts and preserved edits.');
    assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
    console.log('Downloaded and decoded live ST pack. No external requests or console errors. Reduced motion:',
      await run(()=>matchMedia('(prefers-reduced-motion:reduce)').matches));
  }finally{
    if(api.isAttached())api.detach();
    server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
  }
});
