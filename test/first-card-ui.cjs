'use strict';
const assert=require('node:assert/strict');
const {once}=require('node:events');
const http=require('node:http');
const path=require('node:path');
const {writeFile}=require('node:fs/promises');
const {BrowserWindow}=require('electron');
const {unzipSync}=require('fflate');
const pack=require('../js/st-pack.js');
const {waitForWorkbench}=require('./desktop-readiness.cjs');

require('./desktop-fixture.cjs')('first-card',async({open,run,wait,click,input,download,win})=>{
  const action=name=>'[data-first-action="'+name+'"]';
  const passage='[data-first-passage="alternate_greetings[0]"]';
  const shown=selector=>wait(q=>!!document.querySelector(q),selector,selector);
  const ready=()=>shown(action('adopt'));
  const idea='[data-first-start] a[href*="first-card-idea"], [data-starter-guide] a[href*="first-card-idea"]';
  const resume='[data-first-start] a[href*="first-card-resume"], [data-first-resume-slot] a[href*="first-card-resume"]';
  const openHomeIdea=async()=>{
    await run(()=>{const guide=document.querySelector('[data-starter-guide]');if(guide && !document.querySelector('[data-first-start]'))guide.open=true;});
    await shown(idea);await click(idea);
  };
  const saved=()=>run(async()=>{
    await NIJANStudio.flushPersist();
    return TACreationSessions.get(document.querySelector('.creation-sessions').dataset.sessionId);
  });
  const sessionId=()=>run(()=>document.querySelector('.creation-sessions').dataset.sessionId);
  async function sampleShot(name){
    const folder=process.env.QUILVORI_UI_ARTIFACTS;
    if(!folder)return;
    await run(async()=>{
      document.querySelectorAll('.toast-close').forEach(button=>button.click());
      await document.fonts.ready;
      await new Promise(resolve=>setTimeout(resolve,500));
    });
    const inspector=win.webContents.debugger;
    if(!inspector.isAttached())inspector.attach('1.3');
    const {data}=await inspector.sendCommand('Page.captureScreenshot',{format:'png'});
    await writeFile(path.join(folder,'sample-'+name+'.png'),Buffer.from(data,'base64'));
  }
  const countSessions=()=>run(async()=>{
    await NIJANStudio.flushPersist();
    return (await TACreationSessions.summaries()).length;
  });
  async function blankSessions(){
    const start='[data-session-new=character]',pair='[data-session-new=pair-refine]',field='[data-first-field=idea]';
    const count=await countSessions();
    for(let i=0;i<2;i++){
      await run(()=>TAUI.go('home'));await shown(idea);await click(idea);await shown(field);
      assert.equal(await countSessions(),count);
      await click(action('leave'));await shown('#ai-brief');
      assert.equal(await countSessions(),count);
    }
    assert.deepEqual(await run(()=>Array.from(document.querySelectorAll('[data-session-new]'),el=>el.textContent)),
      ['+ 新建创作','+ 新精修']);
    const fresh=async(button,focus)=>{
      await click(button);
      await wait(q=>document.activeElement?.matches(q),'new session focus '+focus,focus);
      return (await saved()).id;
    };
    const blank=await fresh(start,'#ai-brief');
    const stamp=(await saved()).updatedAt;
    for(let i=0;i<3;i++)assert.equal(await fresh(start,'#ai-brief'),blank);
    assert.equal((await saved()).updatedAt,stamp);
    assert.equal(await countSessions(),count+1);
    const review=await fresh(pair,'[data-pair-note]');
    assert.equal(await fresh(pair,'[data-pair-note]'),review);
    assert.equal(await fresh(start,'#ai-brief'),blank);
    assert.equal(await countSessions(),count+2);
    await click(action('idea'));await shown(field);
    assert.equal((await saved()).id,blank);
    await click(pair);await shown('[data-pair-note]');
    const history='[data-session-open="'+blank+'"]';
    await shown(history);await click(history);await shown(field);
    assert.equal(await fresh(start,'#ai-brief'),blank);
    assert.equal((await saved()).firstCard,undefined);
    await click(action('idea'));await shown(field);
    await click(action('leave'));await shown('#ai-brief');
    assert.equal((await saved()).id,blank);
    assert.equal(await countSessions(),count+2);
    await click(action('idea'));await shown(field);
    await run(()=>TAUI.go('home'));await shown('[data-first-start]');
    await click('[data-first-start] a[href*="first-card-sample"]');await ready();
    assert.equal((await saved()).id,blank);
    assert.equal(await countSessions(),count+2);
    console.log('Blank wizard, creation, revision and history reuse kept one row per workflow.');
  }
  async function historyViews(id){
    async function returnTo(selector,view){
      const prior=await saved();
      assert.equal(prior.lastView,view);
      await click('[data-session-new=pair-refine]');
      await wait(id=>document.querySelector('.creation-sessions')?.dataset.sessionId!==id &&
        !!document.querySelector('[data-pair-note]'),'separate revision',id);
      const entry='[data-session-open="'+id+'"]';
      await shown(entry);await click(entry);
      await wait((id,q)=>document.querySelector('.creation-sessions')?.dataset.sessionId===id &&
        !!document.querySelector(q),'history view '+view,id,selector);
      assert.equal(await sessionId(),id);
      assert.deepEqual((await saved()).firstCard,prior.firstCard);
      assert.equal(await run(()=>JSON.stringify(sessionStorage).includes('firstCardExpert')),false);
    }
    await returnTo('[data-first-delivery]','first-card');
    await expert();await returnTo('[data-continue-project]','create');
    await open('studio');await shown('[data-continue-project]');await shown(action('wizard'));
    assert.equal(await sessionId(),id);
    assert.equal(await run(()=>JSON.stringify(sessionStorage).includes('firstCardExpert')),false);
    await click('[data-continue-project]');await shown('[data-pair-note]');
    await input('[data-pair-note]','保留这句精修要求');
    await returnTo('[data-pair-note]','pair');
    assert.equal(await run(()=>document.querySelector('[data-pair-note]').value),'保留这句精修要求');
    await click('[data-mode=create]');await shown('[data-first-delivery]');
    await returnTo('[data-first-delivery]','first-card');
    await open('studio');await shown('[data-first-delivery]');
    assert.equal(await sessionId(),id);
    await expert();await click('[data-continue-project]');await shown('[data-pair-note]');
    assert.equal(await run(()=>document.querySelector('[data-pair-note]').value),'保留这句精修要求');
    await run(id=>TAUI.openAddress('studio.html?tool=first-card-resume&session='+encodeURIComponent(id)),id);
    await shown('[data-first-delivery]');
    console.log('History reopened delivery, expert creation and continued revision with the same pending note.');
  }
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
      await shown(resume);
      const homeFirstContainer=await run(()=>document.querySelector('[data-first-start]')?'[data-first-start]':'.qv-home-workband');
      assert.equal(homeFirstContainer,'.qv-home-workband','returning author home hides first-start banner and shows resume link in L1 workband');
      await fits(homeFirstContainer);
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

  async function blueprintEntry(selector){
    await shown(selector);
    assert.deepEqual(await run(q=>{
      const button=document.querySelector(q);
      return [button.disabled,button.textContent.includes('暂未开放（重构中）'),button.title,
        !!document.querySelector('[data-open-presets]')];
    },selector),[false,false,'',false]);
    await click(selector);await shown('section.world-blueprint[role=region] [data-bp=close]');
    assert.equal(await run(()=>document.querySelector('#app').inert ||
      !!document.querySelector('dialog.world-blueprint,[data-open-presets]')),false);
    await click('[data-bp=close]');
    await wait(q=>!!document.querySelector(q) && !document.querySelector('[data-world-blueprint]'),'close blueprint',selector);
    assert.equal(await run(()=>!!document.querySelector('[data-open-presets]')),false);
  }

  async function deliveryChecks(id){
    const panel='[data-first-delivery]',verify='[data-first-verify]',modified='[data-first-modified]';
    const confirm='#modal-root [data-act="first-saved"]',extra='[data-first-passage="alternate_greetings[1]"]';
    const reopen=async()=>{
      await run(id=>TAUI.openAddress('studio.html?tool=first-card-resume&session='+encodeURIComponent(id)),id);
      await shown(panel);assert.equal((await saved()).id,id);
    };
    async function state(exported=false,stVerified=false){
      const expected={generated:true,adopted:true,exported,stVerified};
      await wait(values=>Object.entries(values).every(([key,value])=>{
        const el=document.querySelector('[data-first-milestone="'+key+'"]');
        return el?.dataset.done===String(value) && el.getAttribute('aria-label').endsWith(TAUI.t(value?'已完成':'未完成'));
      }),'milestones '+JSON.stringify(expected),expected);
      const row=await saved();
      assert.deepEqual(row.firstCard.delivery,expected);
      assert.equal(await run(()=>document.querySelector('[data-first-verify]').checked),stVerified);
      return row.firstCard;
    }
    const disabled=q=>run(q=>document.querySelector(q).disabled,q);
    const capture=async kind=>{
      await run(()=>{
        window.reviewedPanel=document.querySelector('[data-first-delivery]');
        reviewedPanel.querySelector('details').open=true;
      });
      return download(action(kind));
    };
    const settled=()=>wait(()=>!reviewedPanel.isConnected,'redrawn after download');
    async function web(kind){
      const file=await capture(kind);
      await shown(confirm);
      await click(confirm);await settled();
      return file;
    }
    async function reloadSession(){
      await click('[data-session-reload]');await shown('#modal-root [data-act=yes]');await click('#modal-root [data-act=yes]');
      await wait(()=>!document.querySelector('[data-session-conflict]:not([hidden])') &&
        document.querySelector('.creation-sessions')?.dataset.sessionId,'reload newer session');
    }
    const png=bytes=>JSON.parse(TAPng.readChara(bytes)).data;
    async function change(update){
      await run(async(id,update)=>{
        const row=await TACreationSessions.get(id),lib=structuredClone(TAUI.state.lib);
        const {card,book}=TACreationSessions.currentWorks(row,lib);
        if(update.add)card.alternate_greetings.push(update.add);
        if(update.remove)card.alternate_greetings.pop();
        if('greeting' in update)card.alternate_greetings[0]=update.greeting;
        if(update.disable!==undefined)book.entries[0].enabled=!update.disable;
        if(update.missing)book.entries.shift();
        await TAUI.commitLibrary(lib,[],false);TAUI.renderStage();
      },id,update);
      await shown(panel);
    }
    async function layout(){
      const base=await run(()=>structuredClone(TAUI.ensureTheme()));
      for(const [width,light] of [[320,false],[390,true]]){
        await resized(width);
        for(const lang of ['en','ja','ru','ko','th','zh']){
          const labels=await run((lang,light)=>{
            TAI18n.save({lang,motion:'off'});TAI18n.apply();
            const theme=TAUI.ensureTheme();
            theme.useRoomPalette=!light;
            if(light)Object.assign(theme.vars,{bg:'#eff6ef',lacquer:'#e0eee5',paper:'#fbfff9',ink:'#123e38',accent:'#176c56'});
            TAUI.applyTheme();TAUI.renderStage();
            const panel=document.querySelector('[data-first-delivery]');
            panel.querySelector('details').open=true;
            const walker=document.createTreeWalker(panel,NodeFilter.SHOW_TEXT),labels=[];
            for(let el;el=walker.nextNode();)if(!el.parentElement.closest('[data-no-translate]'))labels.push(el.textContent);
            return [document.body.dataset.pageScheme,labels.join(' '),panel.querySelectorAll('ol li').length];
          },lang,light);
          assert.equal(labels[0],light?'light':'dark');assert.equal(labels[2],4);
          assert.doesNotMatch(labels[1],/first\.\w+|\{(?:count|number)\}/);
          if(lang!=='zh')assert.doesNotMatch(labels[1],/嵌入世界书|修改这里|已填写|导出|已启用|已停用|试跑/);
          await fits(panel);await fits('[data-first-card]');
        }
      }
      await resized(1280);
      await run(base=>{
        const theme=TAUI.ensureTheme();
        Object.assign(theme,base);
        if(!Object.hasOwn(base,'useRoomPalette'))delete theme.useRoomPalette;
        TAUI.applyTheme();TAUI.renderStage();
      },base);
    }

    await reopen();
    const original=await state();
    assert.equal(original.step,'playtest');
    await historyViews(id);
    assert.ok(await disabled(verify));
    assert.equal(await run(()=>!!document.querySelector('[data-first-action=sync]')),false);
    await click(action('edit-place-1'));
    await wait(()=>document.activeElement?.matches('#lore-editor [data-field=content]') &&
      document.activeElement.value.includes('梅花印'),'exact place editor');
    await blueprintEntry('[data-blueprint-expand]');
    await reopen();
    await capture('png');await shown(confirm);await state();
    await click('#modal-root [data-act=cancel]');await settled();await state();
    // A reviewed download must not attest to a new library revision.
    await capture('json');await shown(confirm);
    await run(async id=>{
      const row=await TACreationSessions.get(id),lib=structuredClone(TAUI.state.lib);
      TACreationSessions.currentWorks(row,lib).card.personality+='。新笔记';
      await TAUI.commitLibrary(lib,[],false);
    },id);
    await click(confirm);await settled();await state();
    await wait(()=>document.querySelector('[data-first-status]')?.textContent.includes('作品已有新修改'),'stale download notice');
    assert.match(await run(()=>document.querySelector('[data-first-status]').textContent),/作品已有新修改/);

    await change({greeting:' '});
    assert.match(await run(()=>document.querySelector('[data-first-incomplete]').innerText),/两段开场/);
    await run(()=>document.querySelector('[data-first-incomplete]').scrollIntoView({block:'center'}));
    await sampleShot('incomplete');
    for(const key of ['png','json','zip','pack','copy'])assert.ok(await disabled(action(key)),key);
    assert.equal(await disabled(action('world')),false);
    assert.equal(Object.keys(JSON.parse((await web('world')).bytes).entries).length,2);
    await state();
    const edited='听雨药铺的新开场。';
    await change({greeting:edited,disable:true});
    assert.equal(await run(()=>!!document.querySelector('[data-first-incomplete]')),false);
    assert.deepEqual(await run(()=>[...document.querySelectorAll('[data-first-hit]')].map(el=>el.dataset.firstHit)),
      ['false','true','false','true']);
    assert.match(await run(()=>document.querySelector('[data-first-delivery]').innerText),/已启用 1 条/);
    await change({disable:false});
    await run(()=>{
      window.nijanDesktop={waitForBundleDownload:()=>new Promise(resolve=>{window.completeSave=resolve;})};
      TAUI.renderStage();
    });
    await shown(action('sync'));
    for(const result of ['cancelled','unconfirmed','completed']){
      const file=await capture('png');
      const data=png(file.bytes);
      assert.equal(data.alternate_greetings[0],edited);
      assert.match(data.personality,/新笔记/);
      assert.equal(data.character_book.entries.length,2);
      await state();
      await run(result=>{completeSave(result);delete window.completeSave;},result);
      await settled();await state(result==='completed');
      if(result!=='completed')assert.equal(await run(()=>document.querySelector('[data-first-status]').textContent),
        result==='cancelled'?'已取消保存文件。':'未能确认文件保存完成，请检查下载记录。');
    }
    assert.equal(await run(q=>!!document.querySelector(q),modified),false);
    await click(action('sync'));await shown('[data-card-sync]');await reopen();
    await run(()=>{delete window.nijanDesktop;TAUI.renderStage();});
    for(const kind of ['zip','pack']){
      const {bytes}=await web(kind);
      let data,world;
      if(kind==='zip'){
        const files=unzipSync(bytes),paths=Object.keys(files);
        assert.equal(paths.length,2);
        data=png(files[paths.find(p=>p.startsWith('characters/'))]);
        world=JSON.parse(Buffer.from(files[paths.find(p=>p.startsWith('worlds/'))]));
      }else{
        const doc=pack.parse(bytes.toString('utf8'));
        data=png(pack.bytes(doc.character));world=doc.worldBooks[0].data;
      }
      assert.equal(data.alternate_greetings[0],edited);
      assert.deepEqual(data.character_book.entries.map(e=>e.content),Object.values(world.entries).map(e=>e.content));
      assert.doesNotMatch(JSON.stringify({data,world}),/"(?:lockedFields|locked|firstCard|delivery)"\s*:/);
      await state(true);
    }
    await click(verify);await state(true,true);
    await click(verify);await state(true);
    await click(verify);await state(true,true);

    // Changing the greeting count must reopen delivery on Home. Both the
    // checklist and the manuscript should use the actual alternate index.
    const third='山上的钟楼。';
    await change({add:third});await shown(modified);
    assert.equal(await disabled(verify),false);
    await run(()=>TAUI.go('home'));
    const ownLink='a[href*="first-card-resume"][href*="'+id+'"]';
    await shown(ownLink);await click(ownLink);await shown(modified);
    assert.equal(await run(q=>document.querySelector(q+' strong').textContent,extra),'第 3 段开场');
    await click(action('edit-opening-2'));
    await wait(text=>document.activeElement?.dataset.greet==='1' && document.activeElement.value===text,'third greeting field',third);
    await reopen();
    await click(verify);await state(true,false);
    assert.ok(await disabled(verify));
    const data=JSON.parse((await web('json')).bytes).data;
    assert.deepEqual(data.alternate_greetings,[edited,third]);
    const indexed=await state(true);
    assert.equal(indexed.openings.length,3);
    assert.deepEqual(indexed.openings.slice(0,2).map(o=>[o.id,o.label]),original.openings.map(o=>[o.id,o.label]));
    assert.equal(indexed.openings[2].slot,'alternate_greetings[1]');
    assert.ok(indexed.openings[2].label.trim());
    assert.equal(await run(q=>!!document.querySelector(q),modified),false);
    await click(verify);await state(true,true);
    await run(()=>TAUI.go('home'));await shown('.qv-home-workband');
    assert.equal(await run(()=>!!document.querySelector('[data-first-start]')),false,'adopted user character hides first-start banner on home');
    await run(()=>TACreationSessions.list());
    assert.equal(await run(q=>!!document.querySelector(q),ownLink),false);
    // A restored session may carry exact wording for a third greeting.
    // Removing that greeting must trim its lock without dropping other locks.
    await run(async(id,third)=>{
      const row=await TACreationSessions.get(id);
      row.firstCard.lockedQuotes=[{slot:'first_mes',text:'芦花渡口'},{slot:'alternate_greetings[1]',text:third}];
      await TACreationSessions.save(row,row.updatedAt);
    },id,third);
    await reopen();
    assert.equal((await saved()).firstCard.lockedQuotes.length,2);
    await change({remove:true});await shown(modified);
    assert.equal(await run(q=>!!document.querySelector(q),extra),false);
    await web('png');
    const shortened=await state(true);
    assert.equal(shortened.openings.length,2);
    assert.deepEqual(shortened.lockedQuotes,[{slot:'first_mes',text:'芦花渡口'}]);
    assert.equal(await run(q=>!!document.querySelector(q),modified),false);
    await change({missing:true,add:third});
    await shown('[data-first-missing-location]');
    assert.ok(await disabled(action('copy')));
    assert.equal(await run(q=>document.querySelector(q).textContent,action('edit-place-0')),'打开世界书');
    await click(action('edit-place-0'));
    await wait(()=>TAUI.state.route==='lore' && document.activeElement?.dataset.bookField==='name','surviving book editor');
    await reopen();
    assert.equal(await run(()=>document.querySelector('[data-first-delivery] [data-first-hit]').dataset.firstHit),'false');
    await layout();
    assert.ok(await disabled(action('copy')));
    const remaining=png((await web('png')).bytes);
    assert.deepEqual(remaining.alternate_greetings,[edited,third]);assert.equal(remaining.character_book.entries.length,1);
    assert.equal(JSON.parse((await web('json')).bytes).data.character_book.entries.length,1);
    assert.equal(Object.keys(JSON.parse((await web('world')).bytes).entries).length,1);
    await state(true);

    // A second window wins after the user requested a file but before the
    // browser confirms. The old window must not clear its modified banner.
    await change({remove:true});await shown(modified);
    await capture('png');await shown(confirm);
    const peer=new BrowserWindow({show:false,webPreferences:{session:win.webContents.session,
      contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
    const other=(fn,...args)=>peer.webContents.executeJavaScript('('+fn.toString()+')(...'+JSON.stringify(args)+')',true);
    try{
      await peer.loadFile(path.join(__dirname,'..','index.html'));await waitForWorkbench(other,'index');
      const changed=await other(async id=>{
        const row=await TACreationSessions.get(id);
        return TACreationSessions.save({...row,title:'另一窗口的首卡',renamed:true},row.updatedAt);
      },id);
      await click(confirm);await settled();
      await wait(()=>document.querySelector('[data-session-conflict]')?.hidden===false,'concurrent session conflict');
      assert.deepEqual(await other(id=>TACreationSessions.get(id),id),changed);
      assert.equal(changed.firstCard.openings.length,3);
      await shown(modified);
    }finally{peer.destroy();}
    await reloadSession();
    await reopen();
    await web('json');await state(true);
    // Simulate a rejected IDB transaction after the revision check.
    await run(()=>{
      const save=TACreationSessions.save;
      TACreationSessions.save=async(row,stamp)=>{
        if(row.firstCard?.delivery.stVerified){
          TACreationSessions.save=save;
          throw Object.assign(Error('创作会话已在别处更新，请重新打开。'),{code:'session-conflict'});
        }
        return save(row,stamp);
      };
    });
    await click(verify);
    await wait(()=>document.querySelector('[data-session-conflict]')?.hidden===false &&
      !document.querySelector('[data-first-verify]').checked,'failed verification rolled back');
    assert.deepEqual(await run(async id=>[(await TACreationSessions.get(id)).firstCard.delivery.stVerified,
      JSON.parse(sessionStorage.getItem('realmweave-studio.v2')).project.firstCard.delivery.stVerified,
      document.querySelector('[data-first-milestone=stVerified]').dataset.done],id),[false,false,'false']);
    await reloadSession();
    await open('index');
    console.log('Live export, native save, browser confirmation, extra greetings, missing locations, six locales and concurrent writes passed.');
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
    await run(()=>{NIJANStudio.selectKit();return TAUI.go('studio');});
    await blueprintEntry('[data-blueprint-new]');
    await blankSessions();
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
    await deliveryChecks(copyId);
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
    await openHomeIdea();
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
    const extend=async confirm=>{
      const count=packets.length;
      await click(action('extend-budget'));await shown('#modal-root [data-act=extend]');
      assert.match(await run(()=>document.querySelector('#modal-root').innerText),/额外接口费用/);
      await click('#modal-root [data-act='+(confirm?'extend':'cancel')+']');
      await wait(()=>!document.querySelector('[data-first-saving]'),'budget choice settled');
      assert.equal(packets.length,count);
      return (await saved()).firstCard.budget;
    };
    assert.deepEqual(await extend(false),{maxRequests:3,usedRequests:3,outcomeUnknown:false});
    await click(action('extend-budget'));await shown('#modal-root [data-act=extend]');
    const changed=await run(async()=>{
      const row=await TACreationSessions.get(document.querySelector('.creation-sessions').dataset.sessionId);
      return TACreationSessions.save({...row,title:'另一窗口保留的想法'},row.updatedAt);
    });
    await click('#modal-root [data-act=extend]');
    await shown('[data-session-conflict]:not([hidden])');
    assert.deepEqual(await saved(),changed);
    assert.equal(await run(()=>JSON.parse(sessionStorage.getItem('realmweave-studio.v2')).project.firstCard.budget.maxRequests),3);
    await click('[data-session-reload]');await shown('#modal-root [data-act=yes]');await click('#modal-root [data-act=yes]');
    await wait(()=>!document.querySelector('[data-session-conflict]:not([hidden])') &&
      !!document.querySelector('[data-first-action=extend-budget]:enabled'),'updated budget after conflict');
    await click(passage+' button');await input('[data-first-field="instruction"]','再改一次');
    assert.deepEqual(await extend(true),{maxRequests:6,usedRequests:3,outcomeUnknown:false});
    assert.match(await run(()=>document.querySelector('[data-first-requests]').innerText),/3 \/ 6/);
    await send('apply',2048);
    assert.equal((await saved()).firstCard.budget.usedRequests,4);
    // Three interrupted attempts without a draft require two distinct choices:
    // increasing the limit must not acknowledge a possibly billed request.
    await run(()=>TAUI.go('home'));await openHomeIdea();await shown('[data-first-field=idea]');
    await input('[data-first-field=idea]','夜班渡口');
    for(let i=0;i<3;i++){
      await send(i===2?'extend-budget':'acknowledge',2048);
      if(i<2){await click(action('acknowledge'));await shown(action('send')+':enabled');}
    }
    await run(()=>document.querySelector('[data-first-action=extend-budget]').scrollIntoView({block:'center'}));
    await sampleShot('request-limit');
    assert.deepEqual(await extend(true),{maxRequests:6,usedRequests:3,outcomeUnknown:true});
    assert.equal(await run(()=>document.querySelector('[data-first-action=send]').disabled),true);
    await click(action('acknowledge'));await shown(action('send')+':enabled');
    await input('[data-first-field=idea]','夜班渡口的来信');
    await send('answers',2048);
    assert.deepEqual((await saved()).firstCard.budget,{maxRequests:6,usedRequests:4,outcomeUnknown:false});
    await run(()=>TAUI.go('home'));await openHomeIdea();await shown('[data-first-field=idea]');
    await input('[data-first-field=idea]','夜班渡口');
    await send('acknowledge',2048);
    assert.equal(packets.length,9);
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
