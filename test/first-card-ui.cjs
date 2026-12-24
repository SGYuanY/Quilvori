'use strict';
const assert=require('node:assert/strict');
const {once}=require('node:events');
const http=require('node:http');

require('./desktop-fixture.cjs')('first-card',async({open,run,wait,click,input,win})=>{
  const action=name=>'[data-first-action="'+name+'"]';
  const passage='[data-first-passage="alternate_greetings[0]"]';
  const shown=selector=>wait(q=>!!document.querySelector(q),selector,selector);
  const ready=()=>shown(action('adopt'));
  const idea='[data-first-start] a[href*="first-card-idea"]';
  const resume='[data-first-start] a[href*="first-card-resume"]';
  const saved=()=>run(async()=>{
    await NIJANStudio.flushPersist();
    return TACreationSessions.get(document.querySelector('.creation-sessions').dataset.sessionId);
  });
  const noRetiredTools=async()=>{
    const found=await run(()=>document.querySelector(
      '.session-memory,[data-creation-presets],[data-act=editor-copilot],#card-ai,#lore-ai')?.outerHTML);
    assert.equal(found,undefined);
  };
  const expert=async()=>{
    await click(action('expert'));await shown('.ai-create '+action('wizard'));
    await noRetiredTools();
    for(const key of ['sample','idea'])await shown('.ai-create '+action(key));
  };
  async function roundTrip(next){
    const prior=await saved();
    await expert();
    assert.equal(await run(()=>document.querySelector('#ai-brief').value),prior.brief);
    await click(action('wizard'));await shown(action(next));
    const row=await saved();
    for(const key of ['id','brief','writingSelections','firstCard','boundWorks'])
      assert.deepEqual(row[key],prior[key],key);
    assert.equal(row.drafts.creationBatchId,prior.drafts.creationBatchId);
    assert.deepEqual(row.drafts.plans,prior.drafts.plans);
    assert.ok(!JSON.stringify(row).includes('firstCardExpert'));
    assert.equal(await run(()=>JSON.stringify(sessionStorage).includes('firstCardExpert')),false);
    await noRetiredTools();
  }
  async function partialAndShared(){
    const start=await saved(),batch=start.drafts.creationBatchId;
    await expert();
    await click('[data-create-module=character] [data-apply]');
    await wait(()=>TAUI.state.lib.characters.some(c=>c.name==='林秋'),'adopt one character');
    await shown('#ai-undo');
    await click(action('wizard'));await shown('[data-first-partial]');
    const partial=await saved();
    assert.equal(partial.id,start.id);assert.ok(partial.boundWorks.characterId!=null);
    assert.equal(partial.boundWorks.bookId,null);assert.equal(partial.firstCard.delivery.adopted,false);
    assert.deepEqual(await run(()=>['已入库','待采纳'].map(key=>
      document.querySelector('[data-first-partial]').textContent.includes(TAUI.t(key)))),[true,true]);
    await expert();await click('#ai-undo');
    await wait(()=>!TAUI.state.lib.characters.some(c=>c.name==='林秋'),'undo partial adoption');
    await click(action('wizard'));await ready();
    const row=await saved();
    assert.equal(row.id,start.id);assert.equal(row.drafts.creationBatchId,batch);
    await expert();
    const shelf=()=>run(batch=>['character','world'].map(kind=>TAStudioDrafts.findSaved(batch,kind)),batch);
    const before=await shelf();
    const peer=await run(async row=>TACreationSessions.save({...row,id:'peer',title:'Peer'},null),row);
    await click(action('wizard'));await shown(action('separate'));
    assert.equal(await run(()=>!!document.querySelector('[data-first-action=adopt],[data-first-passage]')),false);
    await click(action('separate'));await ready();
    const after=await saved();
    assert.equal(after.id,start.id);assert.notEqual(after.drafts.creationBatchId,batch);
    assert.deepEqual(await shelf(),before);
    assert.deepEqual(await run(()=>TACreationSessions.get('peer')),peer);
    console.log('Same session, partial adoption, undo, shared-batch blocking and explicit separation passed.');
  }
  async function resized(width){
    // On fractional Windows display scales the native size can round by a pixel.
    const inspector=win.webContents.debugger;
    if(!inspector.isAttached())inspector.attach('1.3');
    await inspector.sendCommand('Emulation.setDeviceMetricsOverride',{width,height:890,deviceScaleFactor:1,mobile:false});
    await wait(width=>innerWidth===width,'viewport '+width,width);
  }
  async function fits(selector){
    const failures=await run(async selector=>{
      await document.fonts.ready;
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      const host=document.querySelector(selector);
      const failures=[];
      if(document.documentElement.scrollWidth>innerWidth+1)failures.push('page '+document.documentElement.scrollWidth);
      if(host.scrollWidth>host.clientWidth+1)failures.push(selector+' '+host.scrollWidth+'/'+host.clientWidth);
      for(const el of host.querySelectorAll('button,a,textarea,summary,select,[data-first-payload]')){
        const rect=el.getBoundingClientRect();
        if(rect.width && (rect.left< -1 || rect.right>innerWidth+1))
          failures.push(el.outerHTML.slice(0,125)+' '+rect.left+' '+rect.right);
      }
      return failures;
    },selector);
    assert.deepEqual(failures,[],selector+' overflow '+JSON.stringify(failures));
  }
  async function translatedLayout(){
    await resized(320);
    for(const lang of ['zh','en','ja','ru','ko','th']){
      await run(async lang=>{
        TAI18n.save({lang,motion:'off'});TAI18n.apply();await TAUI.go('home');TAUI.renderStage();
      },lang);
      await shown(resume);await fits('[data-first-start]');
      await click(resume);await shown(action('acknowledge'));
      assert.equal(await run(()=>document.querySelector('[data-first-field=idea]').value),'夜班渡口');
      assert.equal(await run(()=>document.querySelector('[data-first-action=send]').disabled),true);
      assert.equal(await run(()=>document.querySelector('[data-first-action=expert]').textContent),
        await run(()=>TAUI.t('切换到专家创作台')));
      if(lang!=='zh')assert.doesNotMatch(await run(()=>document.querySelector('[data-first-card]').innerText),
        /切换到专家创作台|我知道可能已计费|预计输入|用我的想法开始|我的第一张角色卡|first\./);
      await run(()=>{document.querySelector('[data-first-payload]').closest('details').open=true;});
      await fits('[data-first-card]');await fits('[data-first-budget]');await noRetiredTools();
    }
    await run(()=>{TAI18n.save({lang:'zh',motion:'off'});TAI18n.apply();});
    await click(action('acknowledge'));
    await wait(()=>!document.querySelector('[data-first-action=send]')?.disabled,'user acknowledged unknown outcome');
    const row=await saved();
    assert.deepEqual(row.firstCard.budget,{maxRequests:3,usedRequests:1,outcomeUnknown:false});
    await click(action('offline'));await ready();
    const sample=await saved();
    assert.equal(sample.id,row.id);assert.deepEqual(sample.firstCard.budget,row.firstCard.budget);
    for(const lang of ['zh','en','ja','ru','ko','th']){
      await run(lang=>{TAI18n.save({lang,motion:'off'});TAI18n.apply();TAUI.renderStage();},lang);
      await ready();await fits('[data-first-card]');
      assert.equal(await run(()=>document.documentElement.dataset.motion),'off');
      assert.equal(await run(()=>document.querySelectorAll('[data-first-hit=true]').length),2);
    }
    await resized(390);
    for(const motion of ['full','gentle','off']){
      await run(motion=>{
        TAI18n.save({lang:'zh',motion});TAI18n.apply();
        const theme=TAUI.ensureTheme();
        theme.kind='sillytavern';theme.useRoomPalette=false;
        Object.assign(theme.vars,TARoomTheme.presets.find(p=>p.id==='ivory-frost').vars);
        TAUI.applyTheme();TAUI.renderStage();
      },motion);
      await ready();await fits('[data-first-card]');
      assert.equal(await run(()=>document.body.matches('.st-imported-theme[data-page-scheme=light]')),true);
      assert.equal(await run(()=>document.documentElement.dataset.motion),motion);
    }
    await click(action('leave'));await shown('#ai-brief');
    assert.notEqual((await saved()).id,row.id);
    assert.equal(await run(()=>document.querySelector('#ai-brief').value),'');
    assert.equal(await run(()=>!!document.querySelector('[data-first-action=wizard]')),false);
    await noRetiredTools();
    console.log('Cold resume, unknown outcome, six languages at 320px, three motion settings and imported theme at 390px passed.');
  }

  let example;
  const packets=[];
  const server=http.createServer(async(req,res)=>{
    res.setHeader('Access-Control-Allow-Origin','*');
    res.setHeader('Access-Control-Allow-Methods','POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers','Content-Type,Authorization');
    res.setHeader('Access-Control-Allow-Private-Network','true');
    if(req.method==='OPTIONS'){res.writeHead(204);return res.end();}
    if(req.method!=='POST' || req.url!=='/v1/chat/completions'){res.writeHead(404);return res.end();}
    const chunks=[];for await(const chunk of req)chunks.push(chunk);
    const packet=JSON.parse(Buffer.concat(chunks)),data=JSON.parse(packet.messages.at(-1).content);
    packets.push(packet);
    if(data.idea==='夜班渡口'){
      // A valid HTTP response ending mid-stream has no known completion.
      res.writeHead(200,{'Content-Type':'text/event-stream'});
      return res.end('data: {"choices":[{"delta":{"content":"partial"}}]}\n\n');
    }
    const answer=data.slot?{text:'听雨药铺里的回信。'}:data.brief?example.candidate:
      {...example.brief,clarifications:[{question:'时间？',recommendation:'夜里'}]};
    res.writeHead(200,{'Content-Type':'application/json'});
    res.end(JSON.stringify({choices:[{message:{content:JSON.stringify(answer)},finish_reason:'stop'}]}));
  });
  async function send(next,cap){
    const disclosed=await run(()=>JSON.parse(document.querySelector('[data-first-payload]').textContent));
    const count=packets.length;
    await click(action('send'));await shown(action(next));
    assert.equal(packets.length,count+1);
    const packet=packets.at(-1);
    assert.equal(packet.max_completion_tokens,cap);
    assert.deepEqual(JSON.parse(packet.messages.at(-1).content),disclosed);
    assert.ok(!JSON.stringify(packet).includes('不要发出这份资料'));
    return disclosed;
  }
  try{
    await open('index');
    if(process.env.QUILVORI_TEST_PHASE==='first-card-restart')return await translatedLayout();
    await run(()=>{
      document.querySelector('[data-boot-skip]')?.click();
      TAI18n.save({lang:'zh',motion:'off',bootAnimation:'off',hideStarterGuide:true});TAI18n.apply();TAUI.renderStage();
    });
    await shown('[data-first-start]');await noRetiredTools();
    assert.equal(await run(()=>NIJANModel.configured()),false);
    await click('[data-first-start] a[href*="first-card-sample"]');
    await ready();
    await roundTrip('adopt');
    await partialAndShared();
    assert.equal(await run(()=>document.querySelectorAll('[data-first-milestone]').length),4);
    assert.equal(await run(()=>location.hash),'#/studio');
    const before=await run(()=>document.querySelector('.creation-sessions').dataset.sessionId);
    await click(action('background'));
    await wait(()=>!document.querySelector('[data-first-passage="description"] button'),'background locked');
    await click(passage+' button');
    await input('[data-first-field="manual"]','Rainbell Pharmacy · 手改第二段');
    await click(action('compare'));await shown(action('apply'));await click(action('apply'));
    await wait(q=>document.querySelector(q)?.innerText.includes('手改第二段'),'manual greeting',passage);
    await shown(action('undo'));
    await click(passage+' button');await input('[data-first-field="quote"]','手改第二段');
    await click(action('add-quote'));
    await wait(()=>!document.querySelector('[data-first-editor]'),'quote saved');
    assert.equal(await run(()=>!!document.querySelector('[data-first-action="undo"]')),false);
    await click(passage+' button');await click(action('unlock-quote'));
    await wait(()=>!document.querySelector('[data-first-editor]'),'quote removed');
    await click(action('copy'));
    await wait(id=>document.querySelector('[data-first-action="adopt"]') &&
      document.querySelector('.creation-sessions').dataset.sessionId!==id,'independent copy',before);
    const copyId=await run(()=>document.querySelector('.creation-sessions').dataset.sessionId);
    await run(()=>TAUI.go('home'));
    await shown('[data-first-start] a[href*="first-card-resume"]');
    await click('[data-first-start] a[href*="first-card-resume"]');
    await ready();
    assert.equal(await run(()=>document.querySelector('.creation-sessions').dataset.sessionId),copyId);
    await click(action('adopt'));await shown(action('playtest'));
    assert.ok(await run(()=>TAUI.state.lib.characters.some(c=>c.alternate_greetings?.[0]?.includes('手改第二段') &&
      TAStore.byId(TAUI.state.lib.worldBooks,c.embeddedBookId)?.entries.length===2)));
    await roundTrip('playtest');
    const preview=await run(()=>{
      const lib=TAUI.state.lib,card=lib.characters.find(c=>c.alternate_greetings?.[0]?.includes('手改第二段'));
      const book=TAStore.byId(lib.worldBooks,card.embeddedBookId),original=book.entries;
      const inspect=keys=>{
        book.entries=[{...original[1],keys}];TAUI.renderStage();
        const place=document.querySelector('[data-first-passage="entries[1].content"]');
        const background=document.querySelector('[data-first-passage="description"]');
        return [place.querySelector('small').textContent.startsWith(TAUI.t('命中关键词')),
          !!place.closest('.qv-first-pair'),!!background.closest('details')];
      };
      try{return [inspect(['  手改第二段 ']),inspect(['','   ','missing'])];}
      finally{book.entries=original;TAUI.renderStage();}
    });
    assert.deepEqual(preview,[[true,true,true],[false,true,true]]);
    await click(action('undo'));await ready();
    assert.ok(await run(()=>!TAUI.state.lib.characters.some(c=>c.alternate_greetings?.[0]?.includes('手改第二段'))));
    await click(action('adopt'));await shown(action('playtest'));await click(action('playtest'));
    await shown('[data-playtest-group="active"] [data-playtest-hit]');
    assert.deepEqual(await run(()=>['为什么出现这段','本次没加载哪些内容','需在 SillyTavern 验证'].map(title=>
      [...document.querySelectorAll('[data-playtest-group] h4')].some(el=>el.textContent.includes(TAUI.t(title))))),[true,true,true]);
    await run(()=>{
      const select=document.querySelector('[data-playtest-pick="greeting"]');
      select.value='1';select.dispatchEvent(new Event('change',{bubbles:true}));
    });
    await wait(()=>document.querySelector('[data-playtest-pick="greeting"]')?.value==='1','second greeting');
    await click('[data-playtest-return-opening]');
    await wait(()=>document.activeElement?.dataset.greet==='0' && document.activeElement.value.includes('手改第二段'),'exact greeting');
    await run(()=>TAUI.go('studio'));
    await shown('[data-playtest-group="skipped"] [data-playtest-return-entry]');
    const entryId=await run(()=>document.querySelector('[data-playtest-group="skipped"] [data-playtest-hit]').dataset.playtestHit);
    await click('[data-playtest-group="skipped"] [data-playtest-return-entry]');
    await wait(id=>TAUI.state.route==='lore' && TAStore.sameId(TAUI.state.sel.entry,id),'skipped entry',entryId);
    console.log('Offline sample, copy, resume, adoption, undo and direct playtest editor targets passed.');
    example=await run(()=>TAFirstCardSample.ferry(false));
    server.listen(0,'127.0.0.1');await once(server,'listening');
    const origin='http://127.0.0.1:'+server.address().port;
    win.webContents.session.webRequest.onBeforeRequest(({url},done)=>
      done({cancel:/^https?:/.test(url) && new URL(url).origin!==origin}));
    await run(()=>TAUI.go('home'));
    const alternate=await run(async origin=>{
      const lib=structuredClone(TAUI.state.lib);
      lib.writingReferences=['河畔的纸条。','不要发出这份资料。'].map((text,id)=>({id,edition:'v1',
        ...TAWritingReferences.fromText(id?'private.txt':'port.txt',text,'world')}));
      await TAUI.commitLibrary(lib);
      const base={protocol:'chat',model:'alpha',key:'fixture',baseUrl:origin+'/v1'};
      NIJANModel.save(base);
      const active=NIJANModel.profiles().find(p=>p.active).id;
      NIJANModel.newProfile('Alternate');NIJANModel.save({...base,model:'beta'});
      const other=NIJANModel.profiles().find(p=>p.active).id;
      NIJANModel.selectProfile(active);await NIJANModel.flushCredentials();return other;
    },origin);
    await click(idea);
    await shown('[data-first-field="idea"]');
    await input('[data-first-field="idea"]','想写渡口与药铺，加入掷骰');
    assert.ok(await run(()=>document.querySelector('[data-first-status]').innerText.includes(TAUI.t('目前只能生成故事草稿，变量、库存、掷骰和演出不会自动运行。'))));
    const budgets=await run(async()=>{
      const idea=document.querySelector('[data-first-field="idea"]');
      idea.focus();idea.setSelectionRange(2,5);
      const disabled=()=>document.querySelector('[data-first-action="send"]')?.disabled;
      NIJANModel.save({contextWindow:1024});NIJANStudio.paintConnection();
      const small=disabled(),budget=document.querySelector('[data-first-budget]');
      const prior=budget.textContent;
      NIJANModel.save({model:'updated-model',contextWindow:32768});window.dispatchEvent(new Event('quilvori-credential-status'));
      const large=disabled(),updated=prior!==budget.textContent && budget.textContent.includes('updated-model') &&
        document.querySelector('[data-first-card] [data-profile-id]').textContent.includes('updated-model');
      NIJANModel.save({model:''});NIJANStudio.paintConnection();
      const offline=!!document.querySelector('[data-first-action="settings"]') && disabled()===undefined;
      NIJANModel.save({model:'alpha',contextWindow:32768});await NIJANModel.flushCredentials();
      window.dispatchEvent(new Event('quilvori-credential-status'));
      return [small,large,updated,offline,disabled(),idea===document.activeElement,idea.value,idea.selectionStart,idea.selectionEnd];
    });
    assert.deepEqual(budgets,[true,false,true,true,false,true,'想写渡口与药铺，加入掷骰',2,5]);
    await click('[data-first-source]');await shown(action('remove-source'));
    await run(()=>{document.querySelector('[data-first-slot]').value='description';});
    await input('[data-first-field="quote"]','林秋在河街');
    await click(action('add-quote'));await shown(action('unlock-quote'));
    await roundTrip('send');
    assert.deepEqual((await send('answers',2048)).references,[{name:'port.txt',text:'河畔的纸条。'}]);
    assert.equal(await run(()=>document.querySelector('[data-first-field="answer-0"]').value),'夜里');
    await input('[data-first-field="answer-0"]','午夜');
    await run(()=>NIJANStudio.flushPersist());
    await open('studio');
    await shown(action('answers'));
    assert.equal(await run(()=>document.querySelector('[data-first-field="answer-0"]').value),'午夜');
    await click(action('answers'));await shown(action('send'));
    const draft=await send('adopt',6144);
    assert.equal(draft.answers[0].answer,'午夜');
    assert.deepEqual(draft.lockedQuotes,[{slot:'description',text:'林秋在河街'}]);
    await click(action('background'));
    await wait(()=>!document.querySelector('[data-first-passage="description"] button'),'background locked');
    await roundTrip('adopt');
    assert.equal(await run(()=>!!document.querySelector('[data-first-passage="description"] button')),false);
    const original=await run(q=>document.querySelector(q+' p').textContent,passage);
    await click(passage+' button');await input('[data-first-field="instruction"]','只改这一段');
    await input('[data-first-field="manual"]','尚未采纳的手改');
    assert.deepEqual(await run(()=>{
      const field=key=>document.querySelector('[data-first-field="'+key+'"]');
      const manual=field('manual');manual.focus();
      NIJANModel.save({contextWindow:1024});NIJANStudio.paintConnection();
      const disabled=document.querySelector('[data-first-action="send"]').disabled;
      NIJANModel.save({contextWindow:32768});NIJANStudio.paintConnection();
      return [disabled,document.querySelector('[data-first-action="send"]').disabled,manual===document.activeElement,
        field('manual').value,field('instruction').value];
    }),[true,false,true,'尚未采纳的手改','只改这一段']);
    await run(id=>{
      const field=document.querySelector('[data-first-card] [data-profile-id]');
      field.value=id;field.dispatchEvent(new Event('change',{bubbles:true}));
    },alternate);
    const revision=await send('apply',2048);
    assert.deepEqual([packets.at(-1).model,await run(()=>NIJANModel.load().model),revision.slot],
      ['beta','alpha','alternate_greetings[0]']);
    assert.deepEqual(revision.lockedQuotes,[]);
    assert.equal(await run(q=>document.querySelector(q+' p').textContent,passage),original);
    await click(action('apply'));await shown(action('undo'));
    assert.equal(await run(q=>document.querySelector(q+' p').textContent,passage),'听雨药铺里的回信。');
    await click(action('undo'));
    await wait((q,prior)=>document.querySelector(q+' p')?.textContent===prior,'reverted opening',passage,original);
    await click(passage+' button');await input('[data-first-field="instruction"]','再改一次');
    assert.equal(await run(()=>document.querySelector('[data-first-action=send]').disabled),true);
    assert.deepEqual((await saved()).firstCard.budget,{maxRequests:3,usedRequests:3,outcomeUnknown:false});
    await run(()=>TAUI.go('home'));await click(idea);await shown('[data-first-field=idea]');
    await input('[data-first-field=idea]','夜班渡口');
    await send('acknowledge',2048);
    assert.equal(packets.length,4);
    const row=await saved();
    assert.deepEqual(row.firstCard.budget,{maxRequests:3,usedRequests:1,outcomeUnknown:true});
    assert.equal(await run(()=>document.querySelector('[data-first-action=send]').disabled),true);
    console.log('Loopback payloads match disclosure for brief, draft and local revision. Undo, quota and interrupted stream passed.');
  }catch(error){
    console.error(await run(()=>({route:TAUI.state.route,toast:document.querySelector('#toasts')?.innerText,
      stage:document.querySelector('#stage')?.innerText.slice(0,1300),modal:document.querySelector('#modal-root.show')?.innerText})));
    throw error;
  }finally{
    if(server.listening){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
  }
});
