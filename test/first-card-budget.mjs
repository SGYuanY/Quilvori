import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import vm from 'node:vm';

// The normal suite is provider-free and headless. Add --ui for the optional
// file:// exercise using the same isolated desktop fixture as test:ui.
const require=createRequire(import.meta.url);
if(process.versions.electron)desktop();
else if(process.argv.includes('--ui')){
  const profile=mkdtempSync(path.join(tmpdir(),'quilvori-ui-'));
  const env={...process.env,QUILVORI_TEST_PROFILE:profile,QUILVORI_TEST_PHASE:'first-card',QUILVORI_STRICT_UI:'1'};
  delete env.ELECTRON_RUN_AS_NODE;
  try{
    for(const phase of ['first-card','first-card-budget-restart']){
      env.QUILVORI_TEST_PHASE=phase;
      const result=spawnSync(require('electron'),['--user-data-dir='+profile,'--disable-gpu',require.resolve('./ui-runner.cjs'),
        fileURLToPath(import.meta.url)],{env,stdio:'inherit',windowsHide:true});
      if(result.error)throw result.error;
      process.exitCode=result.status ?? 1;
      if(process.exitCode)break;
    }
  }finally{
    if(path.dirname(profile)===path.resolve(tmpdir()) && path.basename(profile).startsWith('quilvori-ui-'))
      rmSync(profile,{recursive:true,force:true,maxRetries:8,retryDelay:200});
  }
}else unitTests();

function desktop(){
  require('./desktop-fixture.cjs')('first-card',async({open,run,wait,click,input,win})=>{
    const action=name=>'[data-first-action="'+name+'"]';
    const passage='[data-first-passage="alternate_greetings[0]"]';
    const shown=(selector,label=selector)=>wait(q=>!!document.querySelector(q),label,selector);
    const ready=()=>shown(action('adopt'));
    const ideas=['渡口的来信','渡口的回信','渡口的信使'];
    const locationQuote='你今天去过听雨药铺吗？',collision='听雨药铺的柜台和印泥';
    const saved=()=>run(async()=>{
      await NIJANStudio.flushPersist();
      return TACreationSessions.get(document.querySelector('.creation-sessions').dataset.sessionId);
    });
    async function exhaust(idea,auto){
      await run(async auto=>{
        await TAUI.go('home');
        NIJANModel.save({protocol:auto?'auto':'chat',model:'budget-test',contextWindow:32768,
          baseUrl:'https://budget.invalid/v1',key:'fixture'});
        await NIJANModel.flushCredentials();
        window.calls=[];
        window.fetch=async(url,{body})=>{
          calls.push([new URL(url).pathname,!!JSON.parse(body).response_format]);
          if(auto && calls.length===1)return Response.json({error:{message:'unsupported endpoint'}},{status:404});
          if(auto && calls.length===2)return Response.json({error:{message:'response_format unsupported'}},{status:400});
          const result=auto || calls.length===1?{...TAFirstCardSample.ferry(false).brief,limitations:['staging'],
            clarifications:[{question:'几点出发？',recommendation:'日出'}]}:{};
          return Response.json({choices:[{message:{content:JSON.stringify(result)},finish_reason:'stop'}]});
        };
      },auto);
      await click('[data-first-start] a[href*="first-card-idea"]');await shown('[data-first-field=idea]');
      await input('[data-first-field=idea]',idea);
      await input('[data-first-field=quote]','别忘了回信。');await click(action('add-quote'));await shown(action('unlock-quote'));
      await input('[data-first-field=quote]',locationQuote);await click(action('add-quote'));
      await wait(()=>document.querySelectorAll('[data-first-action=unlock-quote]').length===2,'second quote saved');
      const start=await saved();
      await click(action('send'));await shown(action('answers'));
      await input('[data-first-field=answer-0]','清晨');
      if(auto){
        assert.deepEqual(await run(()=>window.calls),[['/v1/responses',false],['/v1/chat/completions',true],['/v1/chat/completions',false]]);
      }else{
        await click(action('skip'));await shown(action('send'));
        for(const attempt of [2,3]){
          await click(action('send'));
          await wait(n=>window.calls.length===n && !!document.querySelector('[data-first-action=send]'),'rejected draft '+attempt,attempt);
        }
        assert.equal(await run(()=>document.querySelector('[data-first-action=send]').disabled),true);
      }
      const row=await saved();
      assert.equal(row.id,start.id);assert.equal(row.drafts.creationBatchId,start.drafts.creationBatchId);
      assert.equal(row.firstCard.step,auto?'clarify':'draft');
      assert.deepEqual(row.firstCard.budget,{maxRequests:3,usedRequests:3,outcomeUnknown:false});
      assert.equal(row.firstCard.delivery.generated,false);
      assert.equal(await run(()=>window.calls.length),3);
      // Keep a separate exhausted session for a collision with every alternative.
      await run(async({row,collision})=>{
        const fresh=TACreationSessions.create();
        await TACreationSessions.save({...row,id:fresh.id,title:'冲突 '+row.brief,
          drafts:{...row.drafts,creationBatchId:TAStore.uid('first')},
          firstCard:{...row.firstCard,lockedQuotes:[{slot:'first_mes',text:collision}]}},null);
      },{row,collision});
    }
    async function seedTranslatedSteps(){
      await run(async()=>{
        for(const lang of ['en','ja','ru','ko','th'])for(const step of ['brief','clarify','draft']){
          for(const full of [false,true]){
            const id=['offline',lang,step,full].join('-'),batchId=TAStore.uid('first');
            const text=full?'Rainbell Pharmacy counter shutters':'Were you at Rainbell Pharmacy today?';
            const firstCard=TAFirstCard.project({...TAFirstCardSample.ferry(true).brief,
              clarifications:[{question:'When?',recommendation:'Tonight'}]},
              {batchId,lockedQuotes:[{slot:'first_mes',text}]});
            firstCard.step=step;firstCard.budget.usedRequests=3;
            await TACreationSessions.save(TACreationSessions.create({id,firstCard,title:id,brief:'A courier at the pier.',
              drafts:{creationBatchId:batchId,plans:[]}}));
          }
        }
      });
    }
    async function translatedSteps(){
      for(const lang of ['en','ja','ru','ko','th']){
        await run(lang=>{TAI18n.save({lang,motion:'off'});TAI18n.apply();},lang);
        for(const step of ['brief','clarify','draft'])for(const full of [false,true]){
          const id=['offline',lang,step,full].join('-');
          await run(id=>TAUI.openAddress('studio.html?tool=first-card-resume&session='+id),id);
          await wait(id=>document.querySelector('.creation-sessions')?.dataset.sessionId===id &&
            !!document.querySelector('[data-first-action=offline]'),'reopened '+id,id);
          const prior=await saved(),batch=prior.drafts.creationBatchId;
          assert.equal(prior.firstCard.step,step);assert.equal(prior.firstCard.budget.usedRequests,3);
          await click(action('offline'));
          if(full){
            await shown(action('move-quotes'));
            const message=await run(()=>document.querySelector('[data-first-keyword-conflict]').textContent);
            assert.match(message,/Rainbell Pharmacy/);assert.doesNotMatch(message,/原句|模型没有|改锁到|first\./);
            assert.deepEqual(await saved(),prior);
            assert.equal(await run(batch=>['world','character'].some(k=>!!TAStudioDrafts.findSaved(batch,k)),batch),false);
            await click(action('move-quotes'));
            await wait(()=>!document.querySelector('[data-first-keyword-conflict]'),'quote moved '+id);
            await click(action('offline'));
          }
          await ready();
          const row=await saved(),slot=full?'alternate_greetings[0]':'first_mes';
          assert.deepEqual(row.firstCard.budget,prior.firstCard.budget);
          assert.deepEqual(row.firstCard.lockedQuotes,[{slot,text:prior.firstCard.lockedQuotes[0].text}]);
          assert.deepEqual(row.firstCard.brief.locations[1].keywords,[full?'Rainbell Pharmacy':'counter']);
          assert.ok(await run((slot,text)=>document.querySelector('[data-first-passage="'+slot+'"] p').textContent.includes(text),
            slot,prior.firstCard.lockedQuotes[0].text));
          assert.deepEqual(await run(()=>window.calls),[]);
        }
      }
      console.log('Five additional locales at 3/3: 30 cold-start cases covered default fallback and full conflicts in all three steps.');
    }
    async function resumeExhausted(){
      await run(()=>{
        TAI18n.save({lang:'zh',motion:'off'});TAI18n.apply();TAUI.renderStage();
        window.calls=[];window.fetch=async url=>{calls.push(url);throw Error('Unexpected retry');};
      });
      for(const [i,idea] of ideas.entries()){
        await run(()=>TAUI.go('home'));
        const prior=await run(async idea=>(await TACreationSessions.list()).find(r=>r.brief===idea && !r.title.startsWith('冲突 ')),idea);
        const link='[data-first-start] a[href*="session='+prior.id+'"]';
        await shown(link);await click(link);await shown(i===0?action('answers'):action('send'));
        if(i===2){
          await click(action('back'));await shown(action('answers'));
          await click(action('back'));await shown('[data-first-field=idea]');
          assert.equal(await run(()=>document.querySelector('[data-first-field=idea]').value),idea);
        }
        await click(action('offline'));await ready();
        assert.deepEqual(await run(batch=>{
          const card=TAStudioDrafts.findSaved(batch,'character').operations[0].value;
          const book=TAStudioDrafts.findSaved(batch,'world').operations[0].value;
          return [card.first_mes.includes('你今天去过听雨药铺吗？'),book.entries[1].keys,window.calls];
        },prior.drafts.creationBatchId),[true,['柜台'],[]]);
        await click(passage+' button');await input('[data-first-field=manual]','听雨药铺 · 离线手稿');
        await click(action('compare'));await shown(action('apply'));await click(action('apply'));
        await wait(q=>document.querySelector(q)?.textContent.includes('离线手稿'),'offline edit',passage);
        const row=await saved();
        assert.equal(row.id,prior.id);assert.equal(row.brief,idea);assert.equal(row.firstCard.step,'revise');
        assert.equal(row.drafts.creationBatchId,prior.drafts.creationBatchId);
        assert.deepEqual(row.firstCard.budget,{maxRequests:3,usedRequests:3,outcomeUnknown:false});
        assert.deepEqual(row.firstCard.clarifications,[{question:'几点出发？',recommendation:'日出',answer:'清晨',skipped:i!==0}]);
        assert.deepEqual(row.firstCard.brief.limitations,['staging']);
        assert.deepEqual(row.firstCard.lockedQuotes,[{slot:'first_mes',text:'别忘了回信。'},{slot:'first_mes',text:locationQuote}]);
        assert.deepEqual(await run(batch=>{
          const card=TAStudioDrafts.findSaved(batch,'character').operations[0].value;
          return [card.scenario,card.first_mes.includes('别忘了回信。'),card.alternate_greetings[0],window.calls];
        },row.drafts.creationBatchId),[idea,true,'听雨药铺 · 离线手稿',[]]);
        await run(()=>TAUI.go('home'));
        const copy=await run(async idea=>(await TACreationSessions.list()).find(r=>r.title==='冲突 '+idea),idea);
        const next='[data-first-start] a[href$="session='+copy.id+'"]';
        await shown(next);await click(next);await shown(i===0?action('answers'):action('send'));
        if(i===2){
          await click(action('back'));await shown(action('answers'));
          await click(action('back'));await shown('[data-first-field=idea]');
        }
        const start=await saved();
        await click(action('offline'));await shown(action('move-quotes'));
        assert.deepEqual(await saved(),start);
        assert.equal(await run(batch=>!!TAStudioDrafts.findSaved(batch,'character'),copy.drafts.creationBatchId),false);
        if(i===0){
          await click(action('adjust-quotes'));await shown('[data-first-field=idea]');
          assert.ok(await run(()=>document.querySelector('[data-first-field=quote]').closest('details').open));
          assert.deepEqual((await saved()).firstCard.lockedQuotes,start.firstCard.lockedQuotes);
          await click(action('offline'));await shown(action('move-quotes'));
        }
        await click(action('move-quotes'));
        await wait(()=>!document.querySelector('[data-first-keyword-conflict]'),'author confirmed new slot');
        await click(action('offline'));await ready();
        const moved=await saved();
        assert.deepEqual(moved.firstCard.lockedQuotes,[{slot:'alternate_greetings[0]',text:collision}]);
        assert.equal(moved.id,copy.id);assert.deepEqual(moved.firstCard.budget,start.firstCard.budget);
        assert.ok(await run((q,text)=>document.querySelector(q+' p').textContent.includes(text),passage,collision));
        assert.deepEqual(await run(()=>window.calls),[]);
      }
      await translatedSteps();
      console.log('Cold restart at 3/3: clarification, failed draft and back to idea all edited offline in place with zero new requests. Keyword fallback and confirmed conflicts passed.');
    }
    try{
      await open('index');
      if(process.env.QUILVORI_TEST_PHASE==='first-card-budget-restart')return await resumeExhausted();
      assert.equal(await run(()=>NIJANModel.configured()),false);
      await click('[data-first-start] a[href*="first-card-sample"]');
      await ready();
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
      await run(()=>{
        const select=document.querySelector('[data-playtest-pick="greeting"]');
        select.value='1';select.dispatchEvent(new Event('change',{bubbles:true}));
      });
      await wait(()=>document.querySelector('[data-playtest-pick="greeting"]')?.value==='1','second greeting');
      await click('[data-playtest-action="return-opening"]');
      await wait(()=>document.activeElement?.dataset.greet==='0' && document.activeElement.value.includes('手改第二段'),'exact greeting');
      await run(()=>TAUI.go('studio'));
      await shown('[data-playtest-group="skipped"] [data-playtest-action="return-entry"]');
      const entryId=await run(()=>document.querySelector('[data-playtest-group="skipped"] [data-playtest-hit]').dataset.playtestHit);
      await click('[data-playtest-group="skipped"] [data-playtest-action="return-entry"]');
      await wait(id=>TAUI.state.route==='lore' && TAStore.sameId(TAUI.state.sel.entry,id),'skipped entry',entryId);
      const returns=await run(async()=>{
        const lib=TAUI.state.lib,card=lib.characters.find(c=>c.alternate_greetings?.[0]?.includes('手改第二段'));
        const base=TAPlaytest.appendUser(TAPlaytest.createSession({bookId:card.embeddedBookId},card),'Hello');
        const cached=TAPlaytest.finishTurn(base,TAPlaytest.buildTurn(base,lib),'Reply');
        delete cached.lastInspection.bookId;
        cached.bookId=cached.turns[0].bookId=null;
        TAPlaytestPanel.reset();
        sessionStorage.setItem('quilvori-playtest.v1',JSON.stringify({session:cached}));
        const toast=TAUI.toast,validate=TAPlaytest.validSession,notes=[];
        let live;
        try{
          TAPlaytest.validSession=s=>{live=s;return validate(s);};
          TAUI.go('studio');
          const entry=document.querySelector('[data-playtest-action="return-entry"]');
          const greeting=document.querySelector('[data-playtest-action="return-opening"]');
          TAUI.toast=(text,options)=>notes.push([text===TAUI.t('playtest.missing'),options.kind]);
          // A queued handler can still run after its target disappears.
          live.cardId=null;
          await entry.onclick();await greeting.onclick();
          return [entry.disabled,notes];
        }finally{TAPlaytest.validSession=validate;TAUI.toast=toast;TAPlaytestPanel.reset();}
      });
      assert.deepEqual(returns,[true,[[true,'error'],[true,'error']]]);
      console.log('Offline home sample, scoped edit, copy, resume, bundle adoption/undo and exact playtest returns passed.');

      const install=()=>run(async()=>{
        await NIJANModel.ready;
        window.calls=[];
        window.fetch=async(url,{body})=>{
          if(url!=='https://first-card.invalid/v1/chat/completions')throw Error('Unexpected request');
          const stop=document.querySelector('[data-first-action="stop"]');
          window.dispatchEvent(new Event('quilvori-credential-status'));
          if(!stop?.isConnected || stop.disabled)throw Error('Connection event replaced the running request');
          const {model,messages}=JSON.parse(body),data=JSON.parse(messages[1].content);
          calls.push({model,data});
          const {brief,candidate}=TAFirstCardSample.ferry(false);
          const answer=data.slot?{text:'听雨药铺里的回信。'}:data.brief?candidate:
            {...brief,clarifications:[{question:'时间？',recommendation:'夜里'}]};
          return Response.json({choices:[{message:{content:JSON.stringify(answer)},finish_reason:'stop'}]});
        };
      });
      await run(()=>TAUI.go('home'));
      await install();
      const alternate=await run(async()=>{
        const lib=structuredClone(TAUI.state.lib);
        lib.writingReferences=['河畔的纸条。','不要发出这份资料。'].map((text,id)=>({id,edition:'v1',
          ...TAWritingReferences.fromText(id?'private.txt':'port.txt',text,'world')}));
        await TAUI.commitLibrary(lib);
        const base={protocol:'chat',model:'alpha',key:'fixture',baseUrl:'https://first-card.invalid/v1'};
        NIJANModel.save(base);
        const active=NIJANModel.profiles().find(p=>p.active).id;
        NIJANModel.newProfile('Alternate');NIJANModel.save({...base,model:'beta'});
        const other=NIJANModel.profiles().find(p=>p.active).id;
        NIJANModel.selectProfile(active);await NIJANModel.flushCredentials();return other;
      });
      await click('[data-first-start] a[href*="first-card-idea"]');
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
      await click(action('send'));await shown(action('answers'));
      assert.deepEqual(await run(()=>calls[0].data.references),[{name:'port.txt',text:'河畔的纸条。'}]);
      assert.equal(await run(()=>document.querySelector('[data-first-field="answer-0"]').value),'夜里');
      await input('[data-first-field="answer-0"]','午夜');
      await run(()=>NIJANStudio.flushPersist());
      await open('studio');await install();
      await shown(action('answers'));
      assert.equal(await run(()=>document.querySelector('[data-first-field="answer-0"]').value),'午夜');
      await click(action('answers'));await shown(action('send'));await click(action('send'));await ready();
      assert.equal(await run(()=>calls[0].data.answers[0].answer),'午夜');
      assert.deepEqual(await run(()=>calls[0].data.lockedQuotes),[{slot:'description',text:'林秋在河街'}]);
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
      await click(action('send'));await shown(action('apply'));
      assert.deepEqual(await run(()=>[calls.at(-1).model,NIJANModel.load().model,calls.at(-1).data.slot]),
        ['beta','alpha','alternate_greetings[0]']);
      assert.deepEqual(await run(()=>calls.at(-1).data.lockedQuotes),[]);
      const id=await run(()=>document.querySelector('.creation-sessions').dataset.sessionId);
      const {BrowserWindow}=require('electron'),other=new BrowserWindow({show:false,webPreferences:{
        session:win.webContents.session,contextIsolation:true,nodeIntegration:false}});
      try{
        await other.loadFile(fileURLToPath(new URL('../index.html',import.meta.url)));
        const execute=(fn,...args)=>other.webContents.executeJavaScript('('+fn.toString()+')(...'+JSON.stringify(args)+')',true);
        await require('./desktop-readiness.cjs').waitForWorkbench(execute,'index');
        await execute(async id=>{
          const row=await TACreationSessions.get(id);
          await TACreationSessions.save({...row,title:'Other editor'},row.updatedAt);
        },id);
        await click(action('apply'));
        await wait(()=>document.querySelector('[data-session-conflict]')?.hidden===false,'stale wizard blocked');
        assert.equal(await execute(async id=>(await TACreationSessions.get(id)).title,id),'Other editor');
        assert.ok(await run(q=>!document.querySelector(q).textContent.includes('药铺里的回信'),passage));
      }finally{other.destroy();}
      console.log('Mock brief, clarification reload, draft, one-off profile and real two-window stale write protection passed.');
      await click('[data-session-reload]');await shown('#modal-root [data-act=yes]');await click('#modal-root [data-act=yes]');
      await wait(()=>document.querySelector('[data-session-conflict]')?.hidden===true,'reload after peer update');
      for(const [i,idea] of ideas.entries())await exhaust(idea,i===0);
      await seedTranslatedSteps();
    }catch(error){
      console.error(await run(()=>({route:TAUI.state.route,toast:document.querySelector('#toasts')?.innerText,
        stage:document.querySelector('#stage')?.innerText.slice(0,1300),modal:document.querySelector('#modal-root.show')?.innerText})));
      throw error;
    }
  });
}


function source(name){return readFileSync(new URL('../js/'+name+'.js',import.meta.url),'utf8');}
function unitTests(){
  const scripts=['prompt-presets','formats','store','context-tools','story-rules','story-turn','png','st-bundle','st-sync-merge',
    'personas','context-assembler','playtest','entry-impact','library-actions','creation','creation-output','writing-references',
    'work-outcomes','creative-batch','record-edits','pair-review','authoring-preview','organize','ai-tasks','studio-drafts','model-providers','model']
    .map(name=>new vm.Script(source(name),{filename:name+'.js'}));
  const plain=value=>JSON.parse(JSON.stringify(value));
  const json=(value,status=200)=>Response.json(value,{status});
  const reply=value=>json({choices:[{message:{content:JSON.stringify(value)},finish_reason:'stop'}]});
  const known={protocol:'chat',baseUrl:'https://fixture.invalid/v1',key:'unit-fixture-key',model:'first-writer',contextWindow:32768};
  function fixture(config=known){
    const data=new Map(config?[['nijan-model',JSON.stringify(config)]]:[]);
    const root=vm.createContext({structuredClone,crypto,URL,TextEncoder,TextDecoder,Uint8Array,Blob,Response,ReadableStream,
      Event,CustomEvent,AbortController,DOMException,atob,btoa,setTimeout,clearTimeout,performance,dispatchEvent(){},
      fetch:()=>assert.fail('Unexpected external request'),
      localStorage:{getItem:k=>data.get(k) ?? null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)}});
    for(const script of scripts)script.runInContext(root);
    const lib=root.TAStore.emptyLibrary();
    root.TALibraryDB={database:()=>null,identity:()=>'test',clearEpoch:()=>0};
    root.TAUI={state:{lib,route:'studio'},t:k=>k};
    return {root,lib,model:root.NIJANModel,provider:root.TAModelProviders,bp:root.TAWorldBlueprint};
  }
  const sample=({root,lib},options)=>root.TAFirstCardSample.create(lib,'',{batchId:0,...options});
  function wizard(f,draft=sample(f)){
    const {root,lib}=f,ctx={controller:null},saved=[];
    const s={mode:'create',brief:'',writingSelections:[],creationBatchId:draft.batchId,profileId:'',
      plans:draft.plans,project:{id:'0',firstCard:draft.firstCard}};
    const h={data:()=>s,lib:()=>lib,creationPlans:()=>s.plans,ctx,sessionGuard:()=>()=>true,
      flushPersist:()=>true,snapshotSession:(_s,m)=>m,persist:()=>{saved.push(plain(s.project.firstCard));return true;}};
    const view=root.TAFirstCardPanel.session(s,h);
    return {s,view,saved,h,run:()=>view.request('first-card:revise',()=>{})};
  }
  const second='alternate_greetings[0]',changed='听雨药铺里，隔帘传来一声轻咳。';
  const edit=view=>{view.edit(second);view.editor.instruction='只改第二个开场';};
  const card=d=>d.plans[0].operations[0].value;
  const world=d=>d.plans[1].operations[0].value;

  test('a bare provider VM counts the final envelope once, respects measurements, and partitions five output caps',()=>{
    const {root}=fixture(),bare=vm.createContext({});
    vm.runInContext(source('model-providers'),bare);
    const p=bare.TAModelProviders;
    for(const [protocol,cap] of [['chat',{max_completion_tokens:4096}],['responses',{max_output_tokens:4096}],
      ['anthropic',{max_tokens:4096,thinking:{budget_tokens:1024}}],['gemini',{generationConfig:{maxOutputTokens:4096}}],
      ['cohere',{max_tokens:4096}]]){
      const body={...cap,messages:[{role:'user',content:'“你好”\nТекст · 밤 🌿 คาเฟ่'}]};
      const payload=JSON.stringify(body),input=root.TAContext.estimate(payload).tokens;
      const args={protocol,body,payload,capabilities:{manual:8192,context:1024},task:'first-card:draft',reasoningEffort:'low'};
      const report=p.checkRequestBudget(args);
      assert.equal(report.measured,false);assert.equal(report.inputTokens,input);
      assert.equal(report.contextWindow,8192);assert.equal(report.status,'ok');
      assert.equal(report.thinkingTokens,protocol==='anthropic'?1024:512);
      assert.equal(report.outputTokens+report.thinkingTokens,4096);
      assert.equal(report.totalTokens,input+4096+report.safetyTokens);assert.ok(report.safetyTokens>0);
      const exact=p.checkRequestBudget({...args,measuredInputTokens:4000});
      assert.equal(exact.measured,true);assert.equal(exact.inputTokens,4000);
      assert.equal(exact.remainingTokens,8192-4000-4096-exact.safetyTokens);assert.equal(exact.fits,false);
    }
    const report=p.checkRequestBudget({body:{max_completion_tokens:4096},protocol:'chat',task:'world-blueprint:outline'});
    assert.ok(report.fits && report.uncertainWindow);assert.equal(report.status,'uncertain');
    assert.equal(p.outlineBatch(12,true),3);
    assert.equal(p.checkRequestBudget({body:{text:'江'.repeat(9000),max_completion_tokens:2048},protocol:'chat',task:'first-card:brief'}).fits,false);
  });

  function nativeReply(protocol,text){
    if(protocol==='responses')return json({status:'completed',output_text:text});
    if(protocol==='gemini')return json({candidates:[{content:{parts:[{text}]},finishReason:'STOP'}]});
    if(protocol==='anthropic')return json({content:[{type:'text',text}],stop_reason:'end_turn'});
    return json({choices:[{message:{content:text},finish_reason:'stop'}]});
  }
  const png=size=>{
    const bytes=Buffer.alloc(size,17);
    bytes.write('89504e470d0a1a0a',0,'hex');
    return {type:'image',mimeType:'image/png',data:bytes.toString('base64')};
  };
  for(const protocol of ['chat','responses','gemini','anthropic']){
    test(protocol+' budgets images once per block without counting Base64 or dropping real text',async()=>{
      const config={...known,protocol,contextWindow:128000};
      const {root,model,provider}=fixture(config),image=png(450*1024);
      const messages=(pic,text='Describe')=>[{role:'user',content:[pic,{type:'text',text}]}];
      const inspect=pic=>{
        const body=provider.transportBody(protocol,messages(pic),model.load(),{task:'vision:prompt',reasoningEffort:'auto'});
        const payload=JSON.stringify(body);
        const report=provider.checkRequestBudget({protocol,body,payload,capabilities:{context:128000}});
        assert.equal(JSON.stringify(body),payload);
        assert.equal(provider.checkRequestBudget({protocol,body,measuredInputTokens:77}).inputTokens,77);
        return report;
      };
      const tiny=inspect(png(24)),large=inspect(image);
      assert.ok(large.fits && large.inputTokens>=1600 && large.inputTokens<2200);
      assert.equal(large.inputTokens,tiny.inputTokens);
      const authored='data:image/png;base64,'+image.data;
      const textBody=provider.transportBody(protocol,[{role:'user',content:authored}],model.load(),
        {task:'vision:prompt',reasoningEffort:'auto'});
      assert.equal(provider.checkRequestBudget({protocol,body:textBody,capabilities:{context:128000}}).fits,false);
      const sent=[];
      root.fetch=async(_url,{body})=>{
        sent.push(body);
        return nativeReply(protocol,'{"description":"A blue coat"}');
      };
      for(const contextWindow of [128000,0]){
        model.save({contextWindow});
        let report;
        const opts={onAttempt:(_,budget)=>{report=budget;}};
        await model.complete(messages(image),{...opts,task:'vision:prompt'});
        assert.equal(report.inputTokens,large.inputTokens);
        assert.equal(report.uncertainWindow,!contextWindow);
        const result=await model.runTask('vision:card',{fields:['description']},{...opts,images:[image,image]});
        assert.equal(result.description,'A blue coat');
        assert.ok(report.inputTokens>=3200 && report.inputTokens<6000);
        assert.ok(sent.at(-1).includes(image.data));
      }
      model.save({contextWindow:128000});
      await assert.rejects(model.complete(messages(image,'字'.repeat(95000)),{task:'vision:prompt'}),{code:'budget-exceeded'});
      assert.equal(sent.length,4);
    });
  }

  test('unknown legacy windows preserve the wire limit while known windows and downgraded requests still pause',async()=>{
    const {model,root,provider}=fixture({...known,contextWindow:0});
    const sourceText='港'.repeat(95000),card={id:0,name:'Mara',description:sourceText};
    const pair={...root.TAPairReview.manuscripts(card,{id:0,name:'Port',entries:[]},null),intent:'advice'};
    let calls=0;
    for(const [task,input,result] of [
      ['pair-review',pair,{summary:'OK',suggestions:[]}],
      ['extract:lore',{sourceText,character:false,world:true},{entries:[{comment:'Port',content:'Harbor',keys:['port']}]}],
    ]){
      root.fetch=async(_url,{body})=>{calls++;assert.ok(body.includes(sourceText));return reply(result);};
      model.save({contextWindow:0});
      const report=model.inspectRequestBudget(task,input);
      assert.ok(report.fits && report.uncertainWindow && report.inputTokens>131072);
      assert.equal(report.status,'uncertain');
      await model.runTask(task,input);
      if(task==='pair-review')await assert.rejects(model.runTask(task,{...pair,instruction:'"'.repeat(140000)}),/pair.tooLarge/);
      model.save({contextWindow:64000});
      await assert.rejects(model.runTask(task,input),{code:'budget-exceeded'});
    }
    assert.equal(calls,2);
    for(const task of ['first-card:brief','world-blueprint:outline','pair-review']){
      const body={text:sourceText,...task==='pair-review'?{}:{max_completion_tokens:1024}};
      const report=provider.checkRequestBudget({task,protocol:'chat',body,previousOutputCap:1024});
      assert.equal(report.fits,false);
      assert.equal(report.outputCapOmitted,task==='pair-review');
    }
  });

  test('a 4096-token connection test can run at high effort without relaxing ordinary task checks',async()=>{
    for(const protocol of ['chat','responses','gemini','anthropic']){
      const {model,root}=fixture({...known,protocol,reasoningEffort:'xhigh',contextWindow:4096});
      let calls=0;
      root.fetch=async(_url,{body})=>{
        calls++;
        if(protocol==='anthropic')assert.ok(JSON.parse(body).max_tokens<4096);
        return nativeReply(protocol,'OK');
      };
      assert.equal(await model.testMessage('Ping'),'OK');
      await assert.rejects(model.complete([{role:'user',content:'Ping'}],{task:'edit'}),{code:'budget-exceeded'});
      assert.equal(calls,1);
    }
  });

  test('final wire payload matches inspection, profile switching is local, and only the reviewed second greeting changes',async()=>{
    const f=fixture(),{root,model}=f;
    model.newProfile('Other');model.save({...known,model:'second-writer'});
    const secondId=model.profiles().find(p=>p.active).id;
    model.selectProfile(model.profiles().find(p=>p.id!==secondId).id);
    const {view,s,run}=wizard(f);
    await view.lockBackground();edit(view);
    s.profileId=secondId;
    assert.ok(f.root.NIJANCreation.isLocked(view.draft().plans[0],'description'));
    assert.throws(()=>view.edit('description'),{code:'locked'});
    const before=plain(view.draft()),report=view.inspect('first-card:revise');
    assert.equal(report.model,'second-writer');assert.equal(model.load().model,'first-writer');
    root.fetch=async(_url,{body})=>{
      assert.equal(JSON.parse(body).model,'second-writer');
      assert.equal(root.TAContext.estimate(body).tokens,report.inputTokens);
      const bytes=Buffer.from(body);
      for(const omitted of [card(before).first_mes,card(before).description,world(before).entries[0].content,
        world(before).entries[1].content,before.firstCard.openings[0].id,'library','"draft"','firstCard','boundWorks'])
        assert.equal(bytes.includes(Buffer.from(omitted)),false,omitted);
      const input=JSON.parse(JSON.parse(body).messages[1].content);
      assert.deepEqual(Object.keys(input).sort(),['instruction','lockedQuotes','name','slot','text','tone']);
      assert.equal(input.slot,second);assert.equal(input.text,card(before).alternate_greetings[0]);
      return reply({text:changed});
    };
    await run();
    assert.equal(view.diff.after,changed);assert.equal(view.diff.before,card(before).alternate_greetings[0]);
    assert.deepEqual(plain(s.plans),before.plans);
    view.keep();assert.equal(view.diff,null);assert.deepEqual(plain(s.plans),before.plans);
    edit(view);await run();await view.apply();
    const revised=plain(view.draft());
    assert.deepEqual(card(revised),{...card(before),alternate_greetings:[changed]});
    assert.deepEqual(revised.plans[1],before.plans[1]);
    assert.deepEqual(revised.firstCard.openings[0],before.firstCard.openings[0]);
    assert.equal(revised.firstCard.budget.usedRequests,2);
    await view.revert();assert.deepEqual(plain(s.plans),before.plans);
    await view.lockBackground();view.edit('description');assert.equal(view.editor.text,card(before).description);
    assert.equal(model.load().model,'first-writer');
  });

  test('auto fallback and rejected options spend one request per HTTP call and cannot overrun the limit',async()=>{
    for(const maxRequests of [1,2,3]){
      const f=fixture({...known,protocol:'auto'}),{s,view,run}=wizard(f,sample(f,{maxRequests}));
      edit(view);
      const calls=[];
      f.root.fetch=async(url,{body})=>{
        calls.push([url,JSON.parse(body)]);
        if(calls.length===1)return json({error:{message:'unsupported endpoint'}},404);
        if(calls.length===2)return json({error:{message:'response_format unsupported'}},400);
        return reply({text:changed});
      };
      if(maxRequests<3)await assert.rejects(run(),{code:'budget'});else await run();
      assert.equal(calls.length,maxRequests);assert.match(calls[0][0],/responses$/);
      if(maxRequests>=2)assert.match(calls[1][0],/chat\/completions$/);
      if(maxRequests===3)assert.equal(calls[2][1].response_format,undefined);
      assert.equal(s.project.firstCard.budget.usedRequests,maxRequests);assert.ok(!s.project.firstCard.budget.outcomeUnknown);
      await assert.rejects(run(),{code:'budget'});assert.equal(calls.length,maxRequests);
    }
    const f=fixture();let calls=0;
    f.root.fetch=async()=>{calls++;return json({error:{message:'temperature unsupported'}},400);};
    await assert.rejects(f.model.complete([{role:'user',content:'short'}],{creative:true,maxAttempts:1}),{code:'budget'});
    assert.equal(calls,1);
  });

  test('a stripped output cap is rechecked against the minimum before a retry, including an unknown window',async()=>{
    for(const contextWindow of [0,3600,32768]){
      const f=fixture({...known,contextWindow,reasoningEffort:'high'}),{view,s,run}=wizard(f);
      edit(view);let calls=0;
      f.root.fetch=async(_url,{body})=>{
        if(!calls++){
          assert.equal(JSON.parse(body).max_completion_tokens,2048);
          return json({error:{message:'max_completion_tokens unsupported'}},400);
        }
        assert.ok(!Object.hasOwn(JSON.parse(body),'max_completion_tokens'));
        return reply({text:changed});
      };
      if(contextWindow===32768)await run();
      else await assert.rejects(run(),e=>e.code==='budget-uncertain' && /移除/.test(e.message));
      assert.equal(calls,contextWindow===32768?2:1);
      assert.equal(s.project.firstCard.budget.usedRequests,calls);
      assert.equal(s.project.firstCard.budget.outcomeUnknown,false);
    }
  });

  test('preflight does not spend a request, malformed replies and known length stops leave a manual draft',async()=>{
    const f=fixture({...known,contextWindow:512}),{s,view,run}=wizard(f);
    edit(view);const before=plain(s.plans),budget=s.project.firstCard.budget;
    await assert.rejects(run(),{code:'budget-exceeded'});assert.equal(budget.usedRequests,0);
    f.model.save({contextWindow:8192,model:''});
    await assert.rejects(run());assert.equal(budget.usedRequests,0);
    f.model.save(known);
    for(const [content,finish_reason] of [['{"text":','stop'],['{"text":"partial"}','length']]){
      f.root.fetch=async()=>json({choices:[{message:{content},finish_reason}]});
      await assert.rejects(run());assert.equal(budget.outcomeUnknown,false);
    }
    assert.deepEqual(plain(s.plans),before);
    view.editor.manual=changed;view.previewManual();await view.apply();
    assert.equal(card(view.draft()).alternate_greetings[0],changed);
  });

  test('two windows racing for the last request must save their reservation before dispatch',async()=>{
    const f=fixture(),a=wizard(f,sample(f,{maxRequests:1})),b=wizard(f,sample(f,{maxRequests:1}));
    let owner,calls=0;
    for(const w of [a,b]){
      edit(w.view);
      w.h.persist=async()=>{
        await Promise.resolve();
        owner??=w;
        if(owner!==w)w.s.project.conflict=true;
        return owner===w;
      };
    }
    f.root.fetch=async()=>{assert.ok(owner);calls++;return reply({text:changed});};
    const results=await Promise.allSettled([a.run(),b.run()]);
    assert.equal(calls,1);
    assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
    assert.equal(results.find(r=>r.status==='rejected').reason.code,'session-conflict');
    const rejected=owner===a?b:a;
    assert.equal(rejected.s.project.firstCard.budget.usedRequests,0);
    assert.equal(rejected.s.project.firstCard.budget.outcomeUnknown,false);
  });

  test('a local reservation does not consume first-byte time and cancellation before dispatch refunds the slot',async()=>{
    const f=fixture(),{s,view,run,h}=wizard(f);let calls=0;
    f.root.fetch=async()=>{calls++;return reply({text:changed});};
    const delay=()=>new Promise(resolve=>setTimeout(resolve,40));
    await f.model.complete([{role:'user',content:'Hello'}],{timeoutMs:15,onAttempt:delay});
    assert.equal(calls,1);
    edit(view);
    const held=Promise.withResolvers(),entered=Promise.withResolvers();
    h.persist=()=>{entered.resolve();return held.promise;};
    const pending=run();await entered.promise;view.stop();held.resolve(true);
    await assert.rejects(pending,{code:'cancelled'});
    assert.equal(calls,1);assert.equal(s.project.firstCard.budget.usedRequests,0);
    assert.equal(s.project.firstCard.budget.outcomeUnknown,false);
  });

  test('the transport strips unrelated locked quotes and extra manuscript fields even if a caller passes them',async()=>{
    const f=fixture(),{root,model,lib}=f,draft=sample(f),{firstCard}=draft;
    const quote=card(draft).alternate_greetings[0].slice(0,4);
    firstCard.lockedQuotes=[{slot:second,text:quote},{slot:'description',text:card(draft).description}];
    const {id:openingId,revision}=firstCard.openings[1];
    const local={draft,firstCard,target:{openingId,revision},library:lib};
    const input={...local,name:card(draft).name,slot:second,text:card(draft).alternate_greetings[0],tone:firstCard.brief.tone,
      instruction:'只改这里',lockedQuotes:firstCard.lockedQuotes,world:world(draft)};
    root.fetch=async(_url,{body})=>{
      assert.ok(!body.includes(card(draft).description) && !body.includes(world(draft).entries[1].content));
      assert.deepEqual(JSON.parse(JSON.parse(body).messages[1].content).lockedQuotes,[{slot:second,text:quote}]);
      return reply({text:'不含锁定原句'});
    };
    await assert.rejects(model.runTask('first-card:revise',input,{validateContext:local}),{code:'locked'});
  });

  test('post-dispatch disconnect, first-byte and idle timeouts, and interrupted streams are distinguished from cancellation',async()=>{
    for(const mode of ['offline','first-byte-timeout','idle-timeout','eof']){
      const f=fixture(),{root,model}=f,{s,view,run,saved}=wizard(f);
      edit(view);let calls=0;
      const request=model.runTask;
      model.runTask=(task,input,opts)=>request(task,input,{...opts,timeoutMs:50});
      root.fetch=async(_url,{signal})=>{
        calls++;
        if(mode==='offline')throw TypeError('network disconnected');
        if(mode==='first-byte-timeout')return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason)));
        const body=new ReadableStream({start(controller){
          controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"unfinished"}}]}\n\n'));
          if(mode==='eof')controller.close();
        }});
        return new Response(body,{headers:{'Content-Type':'text/event-stream'}});
      };
      await assert.rejects(run(),e=>e.outcomeUnknown===true && (!mode.endsWith('timeout') || e.code===mode));
      assert.equal(s.project.firstCard.budget.outcomeUnknown,true);assert.equal(saved.at(-1).budget.outcomeUnknown,true);
      await assert.rejects(run(),{code:'outcome-unknown'});assert.equal(calls,1);
    }
  });

  test('cancelled and late results are not applied, a second window and stale opening revisions block acceptance',async()=>{
    for(const mode of ['cancel','late','window','revision']){
      const f=fixture(),{s,view,run}=wizard(f),initial=card(view.draft()).alternate_greetings[0];
      const gate=Promise.withResolvers(),start=Promise.withResolvers();
      edit(view);
      f.root.fetch=async()=>{start.resolve();return gate.promise;};
      const pending=run();await start.promise;
      if(mode==='cancel')view.stop();
      if(mode==='late')s.brief='different project input';
      gate.resolve(reply({text:changed}));
      if(mode==='cancel' || mode==='late'){
        await assert.rejects(pending);assert.equal(view.diff,null);
      }else{
        await pending;
        if(mode==='window'){
          s.project.stamp='before';f.root.TALibraryDB.database=()=>({});
          f.root.TACreationSessions.get=async()=>({updatedAt:'updated elsewhere'});
          await assert.rejects(view.apply(),{code:'session-conflict'});
        }else{
          s.project.firstCard.openings[1].revision=f.root.TAFirstCard.revision('other');
          await assert.rejects(view.apply(),{code:'stale'});
        }
      }
      assert.equal(s.project.firstCard.budget.outcomeUnknown,false);
      assert.equal(card(view.draft()).alternate_greetings[0],initial);
    }
  });

  test('brief, optional answers and draft use local validation without serializing unrelated state',async()=>{
    const f=fixture(),{root}=f,{s,view}=wizard(f);
    const {brief,candidate}=root.TAFirstCardSample.ferry(false);
    s.project.firstCard=root.TAFirstCard.project(brief,{batchId:'0',lockedQuotes:[{slot:'description',text:'三年药'}]});
    s.project.firstCard.step='brief';s.brief='渡口和药铺，包含库存';s.plans=[];
    const calls=[];
    root.fetch=async(_url,{body})=>{
      calls.push(JSON.parse(JSON.parse(body).messages[1].content));
      return reply(calls.length===1?{...brief,clarifications:[{question:'时间？',recommendation:'夜里'}]}:candidate);
    };
    await view.request('first-card:brief',()=>{});
    assert.equal(s.project.firstCard.step,'clarify');assert.equal(s.project.firstCard.clarifications[0].answer,'夜里');
    assert.deepEqual(calls[0],{idea:s.brief,references:[]});
    s.project.firstCard.clarifications[0].answer='午夜';s.project.firstCard.step='draft';
    await view.request('first-card:draft',()=>{});
    assert.equal(s.project.firstCard.step,'revise');assert.equal(s.project.firstCard.budget.usedRequests,2);
    assert.equal(s.plans.length,2);assert.equal(calls[1].answers[0].answer,'午夜');
    assert.equal(calls[1].lockedQuotes[0].text,'三年药');
    assert.doesNotMatch(JSON.stringify(calls),/entryId|firstCard|library|budget|delivery|draftrev/);
    assert.match(root.TAFirstCard.notice(s.project.firstCard),/库存/);
  });

  test('an offline draft keeps model-only limitations, skipped answers, quotes and even an unknown final request',async()=>{
    const f=fixture(),{root}=f,idea='渡口的骰子',quote={slot:'description',text:'林秋怕雷声。'};
    const {brief}=root.TAFirstCardSample.ferry(false);
    const state=root.TAFirstCard.project({...brief,limitations:['staging'],
      clarifications:[{question:'何时？',recommendation:'夜里'},{question:'天气？',recommendation:'小雨'}]},
      {batchId:'test',lockedQuotes:[quote]});
    state.clarifications[0].answer='黎明';state.clarifications[1].skipped=true;
    state.budget={maxRequests:3,usedRequests:3,outcomeUnknown:true};
    const before=plain(state),{s,view}=wizard(f,{firstCard:state,batchId:'test',plans:[]});
    s.brief=idea;
    await view.sample();
    assert.equal(s.creationBatchId,'test');assert.equal(s.project.id,'0');
    assert.equal(s.project.firstCard.step,'revise');
    for(const key of ['budget','clarifications','lockedQuotes'])assert.deepEqual(plain(s.project.firstCard[key]),before[key]);
    assert.deepEqual([...s.project.firstCard.brief.limitations].sort(),['dice','staging']);
    for(const {creationInput} of s.plans){
      assert.equal(creationInput.brief,idea);
      assert.deepEqual([...creationInput.questions],['何时？','天气？']);
      assert.deepEqual(plain(creationInput.answers),[{question:'何时？',answer:'黎明'},{question:'天气？',answer:'小雨'}]);
    }
    assert.ok(card(s).description.includes(quote.text));
    edit(view);view.editor.manual=changed;view.previewManual();await view.apply();
    assert.equal(card(s).alternate_greetings[0],changed);
    assert.deepEqual(plain(s.project.firstCard.budget),before.budget);
    assert.deepEqual(plain(state),before);
  });

  test('offline samples choose native, mutually exclusive lore triggers without editing locked quotes or using a request',async()=>{
    for(const lang of ['zh','en','ja','ru','ko','th'])for(const step of ['brief','clarify','draft']){
      const f=fixture(null),{root,lib}=f,en=lang!=='zh';
      const quote=en?'Were you at RAINBELL Pharmacy today?':'你今天去过听雨药铺吗？';
      const brief=root.TAFirstCardSample.ferry(en).brief;
      const state=root.TAFirstCard.project(brief,{batchId:0,lockedQuotes:[{slot:'first_mes',text:quote}]});
      state.step=step;state.budget.usedRequests=step==='brief'?0:3;
      const {s,view}=wizard(f,{batchId:0,firstCard:state,plans:[]});
      s.brief=en?'A courier brings a parcel.':'渡口来信。';
      await view.sample();
      assert.ok(root.TAFirstCard.verifyDraft(s.project.firstCard,s.plans));
      assert.deepEqual(plain(s.project.firstCard.lockedQuotes),plain(state.lockedQuotes));
      assert.deepEqual(plain(s.project.firstCard.budget),plain(state.budget));
      assert.ok(card(s).first_mes.includes(quote));
      const keys=en?[['Reed Ferry'],['counter']]:[['芦花渡口'],['柜台']];
      assert.deepEqual(plain(s.project.firstCard.brief.locations.map(p=>p.keywords)),keys);
      assert.deepEqual(plain(world(s).entries.map(e=>e.keys)),keys);
      const {next}=root.TACreationBundle.prepare(lib,s.plans,0,root.TAUI.t);
      const [actor]=next.characters,[book]=next.worldBooks;
      for(const greetingIndex of [0,1]){
        const session=root.TAPlaytest.createSession({cardId:actor.id,bookId:book.id,greetingIndex,
          scanDepth:1,budget:500,contextWindow:8192,recursion:false},actor);
        const {assembled}=root.TAPlaytest.buildTurn(session,next);
        assert.deepEqual(Array.from(assembled.simulation.selected,r=>r.entry.id),[book.entries[greetingIndex].id]);
      }
    }
  });

  test('all fallback words occupied requires confirmation on either side, with no partial save or lost lock',async()=>{
    for(const en of [true,false])for(const reverse of [false,true]){
      const f=fixture(null),{root}=f,brief=root.TAFirstCardSample.ferry(en).brief;
      const text=reverse?(en?'REED FERRY brass bell lantern':'芦花渡口的缆绳落在河面上'):
        (en?'Rainbell Pharmacy COUNTER shutters':'听雨药铺的柜台和印泥');
      const from=reverse?second:'first_mes',to=reverse?'first_mes':second;
      const state=root.TAFirstCard.project(brief,{lockedQuotes:[{slot:from,text}]});
      state.budget={maxRequests:3,usedRequests:3,outcomeUnknown:true};
      const {view,s,saved}=wizard(f,{batchId:'test',firstCard:state,plans:[]});
      s.brief=en?'Courier.':'送信人';
      const before=plain(s);
      await assert.rejects(view.sample(),{code:'offline-keywords',from,to});
      assert.deepEqual(plain(s),before);assert.deepEqual(saved,[]);
      await view.setQuotes([{slot:to,text}]);await view.sample();
      assert.ok(root.TAFirstCard.verifyDraft(s.project.firstCard,s.plans));
      assert.deepEqual(plain(s.project.firstCard.budget),before.project.firstCard.budget);
      assert.ok((reverse?card(s).first_mes:card(s).alternate_greetings[0]).includes(text));
    }
  });

  test('a retained idea without a batch gets a fresh local batch before offline or model creation',async()=>{
    for(const task of ['offline','first-card:brief','first-card:draft']){
      const f=fixture(),{root}=f,{brief,candidate}=root.TAFirstCardSample.ferry(false);
      const state=root.TAFirstCard.project(brief,{batchId:'old'});
      state.step=task==='first-card:draft'?'draft':'brief';
      const {s,view}=wizard(f,{batchId:'',firstCard:state,plans:[]});
      s.brief='渡口等人';
      if(task==='offline')await view.sample();
      else{
        root.fetch=async()=>reply(task==='first-card:brief'?brief:candidate);
        await view.request(task,()=>{});
      }
      assert.match(s.creationBatchId,/^first_/);
      assert.ok(s.plans.every(plan=>plan.batchId===s.creationBatchId));
      assert.equal(s.project.id,'0');
    }
  });

  test('returning to an existing idea keeps the original zero batch on both offline drafts and edits',async()=>{
    for(const batchId of [0,'0']){
      const f=fixture(null),{root}=f;
      const firstCard=root.TAFirstCard.project(root.TAFirstCardSample.ferry(false).brief,{batchId});
      firstCard.budget.usedRequests=3;
      const {s,view}=wizard(f,{batchId,firstCard,plans:[]});
      s.brief='渡口';
      await view.sample();
      assert.equal(s.creationBatchId,batchId);
      edit(view);view.editor.manual=changed;view.previewManual();await view.apply();
      assert.equal(s.creationBatchId,batchId);
      assert.deepEqual(Array.from(s.plans,p=>p.batchId),[batchId,batchId]);
    }
  });

  test('locked quotes validate before saving and roll back on both a conflict and a write exception',async()=>{
    const {view,h,s,saved}=wizard(fixture(null));
    const state=s.project.firstCard,original=state.lockedQuotes;
    const slot='description',valid={slot,text:card(view.draft()).description};
    for(const text of ['data:image/png;base64,abc','a\u0000b','\ufffd']){
      await assert.rejects(view.setQuotes([{slot,text}]),{code:'invalid-session'});
      assert.equal(state.lockedQuotes,original);assert.equal(original.length,0);
    }
    assert.equal(saved.length,0);
    await view.setQuotes([valid]);assert.deepEqual(plain(state.lockedQuotes),[valid]);
    const prior=state.lockedQuotes;
    let cached;
    h.saveSession=state=>{cached=plain(state.project.firstCard.lockedQuotes);};
    for(const failure of [()=>false,()=>{throw Error('storage');}]){
      h.persist=()=>{h.saveSession(s);return failure();};
      await assert.rejects(view.setQuotes([]));
      assert.equal(state.lockedQuotes,prior);assert.deepEqual(cached,[valid]);
    }
  });

  test('changing a quote clears the old group undo only after a successful save',async()=>{
    const {view,h}=wizard(fixture(null));
    const save=h.persist;
    for(const list of [[{slot:'description',text:card(view.draft()).description}],[]]){
      edit(view);view.editor.manual+=changed;view.previewManual();await view.apply();
      const undo=view.undo;assert.ok(undo);
      h.persist=()=>false;
      await assert.rejects(view.setQuotes(list));assert.equal(view.undo,undo);
      h.persist=save;
      await view.setQuotes(list);
      assert.equal(view.undo,null);assert.deepEqual(plain(view.draft().firstCard.lockedQuotes),list);
    }
  });

  test('offline home sample and manual copy remain independent, including session ID zero',async()=>{
    const f=fixture(null),{root,lib}=f,{view}=wizard(f);
    assert.ok(!f.model.configured());
    assert.match(source('views'),/studio\.html\?tool=first-card-sample/);
    assert.match(source('views'),/studio\.html\?tool=first-card-idea/);
    assert.match(source('ui'),/TAFirstCardPanel\?\.queueEntry/);
    assert.equal(world(view.draft()).name,'渡口与药铺');
    let link;
    root.document={createElement:()=>({})};
    root.TACreationSessions.list=async()=>[{id:0,firstCard:view.draft().firstCard}];
    await root.TAFirstCardPanel.resumeLink({isConnected:true,append:a=>{link=a;}});
    assert.match(link.href,/first-card-resume&session=0/);
    const original=plain(view.draft());
    edit(view);view.editor.manual=changed;view.previewManual();await view.apply();
    const copy=root.TAFirstCard.saveAs(lib,view.draft());
    assert.equal(card(copy).alternate_greetings[0],changed);assert.notEqual(copy.batchId,original.batchId);
    assert.equal(copy.firstCard.budget.usedRequests,0);assert.notEqual(card(original).alternate_greetings[0],changed);
    await view.revert();assert.deepEqual(plain(view.draft()),original);assert.equal(card(copy).alternate_greetings[0],changed);
  });

  test('all six input languages flag unsupported mechanics without asking a model',()=>{
    const {root}=fixture(null),brief=root.TAFirstCardSample.ferry(false).brief;
    for(const idea of ['变量、库存、掷骰和演出','variables inventory dice staging','変数 所持品 サイコロ 演出',
      'переменные инвентарь броски кубиков сценические эффекты','변수 소지품 주사위 연출','ตัวแปร คลังสิ่งของ ลูกเต๋า เอฟเฟกต์ฉาก']){
      const state=root.TAFirstCard.project(brief,{idea});
      assert.deepEqual([...state.brief.limitations].sort(),['dice','inventory','staging','variables'],idea);
    }
  });

  test('home resumes each unfinished project in this library, skipping completed or broken bindings',async()=>{
    const {root,lib}=fixture(null);
    lib.characters.push({id:0});lib.worldBooks.push({id:'0'});
    const row=(id,adopted,exported=false,stVerified=false)=>({
      id,title:'作品 '+id,libraryIdentity:'test',status:adopted?'adopted':'draft_ready',
      firstCard:{delivery:{generated:true,adopted,exported,stVerified}},
      boundWorks:{characterId:'0',bookId:0,statusId:null,regexIds:[]},writingSelections:[],memoryDigest:{},
    });
    root.TACreationSessions.list=async()=>[
      row('finished',true,true,true),{...row('different',true),libraryIdentity:'other'},
      {...row('deleted',true),boundWorks:{characterId:0,bookId:'missing',regexIds:[]}},
      row('draft',false),row(0,true),row('verify',true,true),
    ];
    const links=[];
    root.document={createElement:tag=>{
      const el={dataset:{},append(){}};
      if(tag==='a')links.push(el);
      return el;
    }};
    await root.TAFirstCardPanel.resumeLink({isConnected:true,append(){}});
    assert.deepEqual(links.map(a=>a.href.split('session=')[1]),['draft','0','verify']);
    assert.deepEqual(links.map(a=>a.textContent),['继续上次首卡','继续导出首卡','继续导出首卡']);
    const finished=row('checked',true,true,true),card=lib.characters[0];
    card.first_mes='渡口';card.alternate_greetings=['药铺'];
    const revisions=()=>[card.first_mes,...card.alternate_greetings].map(text=>({revision:root.TAFirstCard.revision(text)}));
    finished.firstCard.openings=revisions();
    root.TACreationSessions.list=async()=>[finished];
    const resume=async()=>{
      links.length=0;
      await root.TAFirstCardPanel.resumeLink({isConnected:true,append(){}});
      return links.map(a=>a.textContent);
    };
    assert.deepEqual(await resume(),[]);
    card.alternate_greetings[0]='药铺新稿';
    assert.deepEqual(await resume(),['继续导出首卡']);
    assert.match(links[0].href,/session=checked$/);
    finished.firstCard.openings=revisions();
    finished.firstCard.delivery.stVerified=false;
    assert.deepEqual(await resume(),['继续导出首卡']);
    finished.firstCard.delivery.stVerified=true;
    assert.deepEqual(await resume(),[]);
    card.first_mes='渡口新稿';
    assert.deepEqual(await resume(),['继续导出首卡']);
  });
  test('home omits detached or incomplete drafts without linking another batch or a live library item',async()=>{
    const f=fixture(null),{root,lib}=f,{firstCard,plans}=sample(f),[actor,book]=plans;
    root.TALibraryDB.database=()=>true;
    let shelf=[actor,book],row;
    root.TAStudioDrafts.findSaved=(batch,kind)=>shelf.find(p=>root.TAStore.sameId(batch,p.batchId) && p.task==='create:'+kind);
    root.TACreationSessions.list=async()=>[row];
    root.document={createElement:()=>({})};
    async function visible(drafts,expected,state=firstCard){
      row={id:'pending',status:'draft_ready',firstCard:state,drafts};
      const links=[];
      await root.TAFirstCardPanel.resumeLink({isConnected:true,append:a=>links.push(a.href)});
      assert.equal(links.length,expected?1:0);
    }
    const form={creationBatchId:0,plans:[]};
    await visible(form,true);
    await visible({plans:[]},false);
    await visible(form,false,root.TAFirstCard.detach(firstCard));
    await visible({plans:[]},true,root.TAFirstCard.project(root.TAFirstCardSample.ferry(false).brief));
    lib.worldBooks.push(world({plans}));await visible(form,false);lib.worldBooks.pop();
    shelf=[actor];await visible(form,false);
    await visible({...form,plans:[book]},true);
    await visible({...form,plans:[{...book,batchId:'other'}]},false);
    shelf=[actor,book];book.operations[0].applied=true;await visible(form,false);
  });
  const spec=(comment,i)=>({comment,category:'places',keys:['river'],constant:false,position:'before_char',
    depth:4,order:100+i,length:'standard',summary:'A small port.'});
  test('a five-row blueprint uses one request only with sufficient known context',async()=>{
    for(const contextWindow of [0,32768]){
      const {bp,root,lib}=fixture({...known,contextWindow});
      const p=bp.project({rows:Array.from({length:5},(_,i)=>spec('place '+i,i))}),counts=[];
      root.fetch=async(_url,{body})=>{
        const {current}=JSON.parse(JSON.parse(body).messages[1].content);
        counts.push(current.count);
        return reply({rows:Array.from({length:current.count},(_,i)=>spec('written '+(current.offset+i),i))});
      };
      await bp.outline(p,lib);
      assert.deepEqual(counts,contextWindow?[5]:[3,2]);
      assert.equal(p.rows[4].comment,'written 4');
    }
  });
  test('blueprints shrink the real outline request, reduce unknown batches, and pause before losing a finished row',async()=>{
    for(const contextWindow of [0,6000,1024]){
      const {bp,root,lib}=fixture({...known,contextWindow});
      const rows=Array.from({length:12},(_,i)=>spec('place '+i,i));
      rows.push({...spec('done',13),state:'done',content:'never replace',locked:true});
      const p=bp.project({rows}),before=plain(p),calls=[];
      root.fetch=async(_url,{body})=>{
        const {current}=JSON.parse(JSON.parse(body).messages[1].content);
        calls.push(current);
        return reply({rows:Array.from({length:current.count},(_,i)=>spec('written '+(current.offset+i),i))});
      };
      if(contextWindow===1024){
        await assert.rejects(bp.outline(p,lib),e=>e.code==='budget-exceeded' && /空间/.test(e.message));
        assert.deepEqual(plain(p),before);assert.equal(calls.length,0);
      }else{
        await bp.outline(p,lib);
        assert.ok(calls.length>1 && calls.every(c=>c.count<12));
        if(!contextWindow)assert.equal(calls[0].count,3);
        assert.equal(p.rows[11].comment,'written 11');assert.equal(p.rows[12].content,'never replace');
      }
    }
  });

  test('the full entry envelope drops optional prior text first and halts the queue on essential overflow',async()=>{
    const {bp,root,lib,model}=fixture({...known,contextWindow:11000});
    const p=bp.project({rows:[{...spec('done',1),state:'done',content:'甲'.repeat(3200)},spec('new',2)]});
    let prior;
    root.fetch=async(_url,{body})=>{
      prior=JSON.parse(JSON.parse(body).messages[1].content).priorEntries;
      return reply({content:'final'});
    };
    await bp.queue(p,()=>lib).run();
    assert.equal(p.rows[1].content,'final');assert.equal(prior[0].summary,'A small port.');assert.equal(prior[0].content,undefined);
    model.save({contextWindow:1024});let calls=0;
    root.fetch=async()=>{calls++;throw Error('unexpected send');};
    p.rows.push(bp.row(spec('too large',3)),bp.row(spec('later',4)));
    await bp.queue(p,()=>lib).run();
    assert.equal(calls,0);assert.match(p.rows[2].error,/空间/);assert.equal(p.rows[3].state,'idle');
    assert.equal(p.rows[1].content,'final');
  });

  test('two fixed messages explain location, missing and over-budget evidence, ST checks and exact edit targets',()=>{
    const {root,lib}=fixture(),api=root.TAPlaytest;
    const card={id:0,name:'Mara',first_mes:'Hello',alternate_greetings:['','Quiet']};
    const book={id:0,entries:[{id:0,comment:'Ferry',keys:['pier'],content:'Reed boat'},
      {id:1,comment:'Store',keys:['shop'],content:'Medicine '.repeat(200)},
      {id:2,comment:'Private',enabled:false,keys:['shop'],content:'Closed'},
      {id:3,comment:'Empty',keys:['pier'],content:''},
      {id:4,comment:'Runtime',keys:['/port/i'],content:'{{user}}',stSettings:{probability:50,sticky:1}},
      {id:5,comment:'Always',constant:true,content:'A bell'}]};
    lib.characters=[card];lib.worldBooks=[book];
    const session=api.createSession({cardId:'0',bookId:'0',greetingIndex:2,scanDepth:1,budget:64},card);
    const inspect=text=>api.inspect(api.buildTurn(api.appendUser(session,text),lib));
    const pier=inspect('Meet me on the pier'),shop=inspect('I enter the shop');
    const evidence=(turn,id)=>root.TAStore.byId(turn.entries,id);
    assert.deepEqual(plain(evidence(pier,'0').hits),['pier']);assert.ok(evidence(pier,0).tokens>0);
    assert.equal(evidence(pier,5).reason,'常驻生效');
    assert.equal(evidence(pier,1).reason,'主关键词未命中');assert.equal(evidence(shop,1).reason,'超出预算');
    assert.equal(evidence(shop,2).reason,'已停用');assert.equal(evidence(shop,3).reason,'空正文');
    assert.deepEqual(plain(evidence(shop,4).verify),['正则或宏关键词','正文宏展开','概率抽取','跨轮计时']);
    assert.deepEqual(plain(api.editTarget(session,'opening')),{kind:'character',id:0,field:'alternate_greetings',index:1});
    assert.equal(api.editTarget(session,'scenario').field,'scenario');
    assert.deepEqual(plain(api.editTarget({...session,bookId:2},'entry:0',pier)),{kind:'entry',id:'0',parentId:0,field:'content'});
    for(const label of ['为什么出现这段','本次没加载哪些内容','需在 SillyTavern 验证','返回修改'])assert.ok(source('playtest').includes(label));
  });

  test('an activated outlet is only reported as loaded when a sent block uses it',()=>{
    const {root,lib}=fixture(),api=root.TAPlaytest;
    lib.worldBooks=[{id:0,entries:[{id:0,constant:true,position:'outlet',outletName:'scene',content:'A lantern'}]}];
    const session=api.createSession({bookId:'0'});
    const inspect=text=>api.inspect(api.buildTurn(api.appendUser(session,text),lib));
    const unused=inspect('No outlet here');
    assert.equal(unused.entries[0].kind,'skipped');assert.equal(unused.entries[0].reason,'assembler.unused');
    const active=inspect('{{outlet::scene}}');
    assert.equal(active.entries[0].kind,'constant');assert.ok(active.modelMessages.some(m=>m.content.includes('A lantern')));
  });

  test('all new wizard, model and playtest messages have six translations with identical variables',()=>{
    const rows={};
    const context=vm.createContext({TAI18n:{add:(phrases,templates)=>Object.assign(rows,phrases,templates)}});
    for(const name of ['model-providers','authoring-preview','record-edits','playtest'])vm.runInContext(source(name),context);
    for(const key of ['试用样例','用我的想法开始','继续上次首卡','整组撤销','只换这里','first.requests','first.tokens',
      '继续导出首卡','交付与导出','已生成','已入库','已导出','已在 ST 验证','first.enabled','first.copyName',
      '返回想法','首卡草稿已断开关联，此处仅保留创作记录。','已跳过此问题',
      '模型没有返回有效的结果对象。','first.keywordConflict','first.moveQuotes','返回调整原句','分离为独立草稿',
      '另一个会话也在使用这批草稿。请先分离，避免覆盖对方的内容。','原稿与这份首卡记录不符。可以保留想法和锁定原句，重新起稿。',
      '整理首卡想法','写首卡草稿','局部修改首卡','为什么出现这段','本次没加载哪些内容','playtest.entryCost'])assert.ok(rows[key],key);
    const variables=text=>text.match(/\{\w+\}/g)?.sort() || [];
    for(const [key,row] of Object.entries(rows))for(const language of ['zh','en','ja','ru','ko','th']){
      assert.ok(row[language]?.trim(),key+' '+language);
      assert.deepEqual(variables(row[language]),variables(row.zh),key);
    }
  });
}
