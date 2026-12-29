'use strict';
const assert=require('node:assert/strict');
const suite=require('./desktop-fixture.cjs');
const phase='v1160-batch16c',restart=process.env.QUILVORI_TEST_PHASE===phase+'-restart';
const pin='  Light the lamp before the tide turns.\r\n\r\n  The copper key stays ashore.  \r\n';
const manual=n=>'Handwritten '+n+' · 雾港\nDo not replace.';
const numbers=(from,to)=>Array.from({length:to-from+1},(_,i)=>from+i);
const languages=['en','ja','ru','ko','th','zh'];

// Both processes share only the disposable Electron profile. Entry, adoption,
// recovery and undo all go through the same buttons as a normal desktop session.
suite(phase,async({win,open,run,wait,click,input})=>{
  const api=win.webContents.debugger;
  const bp=k=>'[data-bp="'+k+'"]',field=k=>'[data-bp-field="'+k+'"]';
  const row=n=>'.bp-row:nth-child('+n+') ',item=n=>'.bp-queue-item:nth-of-type('+n+') ';
  const create='[data-blueprint-new]',expand='[data-blueprint-expand]',dock='[data-blueprint-dock]';
  const ready=q=>wait(s=>{
    const el=document.querySelector(s);return el && !el.disabled && el.getClientRects().length>0;
  },q,q);
  const press=async q=>{await ready(q);await click(q);};
  const choose=(q,value)=>run((q,value)=>{
    const el=document.querySelector(q);
    if(!el || el.disabled)throw Error('Missing menu '+q);
    el.value=String(value);
    if(el.value!==String(value))throw Error('Missing choice '+value+' in '+q);
    el.dispatchEvent(new Event('change',{bubbles:true}));
  },q,value);
  const go=route=>run(route=>TAUI.go(route),route);
  const close=async()=>{
    await press(bp('close'));await wait(()=>!document.querySelector('[data-world-blueprint]'),'close workspace');
  };
  const saved=()=>run(async()=>{
    if(await NIJANStudio.flushPersist()===false)throw Error('Failed to flush the creation session');
    const id=document.querySelector('.creation-sessions').dataset.sessionId;
    return (await TACreationSessions.get(id)).blueprint;
  });
  const project=()=>run(()=>TAWorldBlueprint.load());
  const works=()=>run(async()=>{
    const {library}=await TALibraryDB.readCommittedLibrary();
    return {cards:library.characters,books:library.worldBooks};
  });
  const log=()=>run(()=>wire);
  const entries=async()=> (await log()).filter(r=>r.kind==='entry').map(r=>r.slot);
  const clearLog=()=>run(()=>{wire.length=0;});
  const install=()=>run(async restart=>{
    await NIJANModel.ready;
    window.wire=[];window.unexpected=[];
    window.fetch=async(url,{body,signal})=>{
      const message=JSON.parse(body),data=JSON.parse(message.messages.at(-1).content);
      const {reference,current}=data,slot=current?.slot,total=reference?.directory?.length;
      const reply=(result,cut=false)=>Response.json({choices:[{message:{content:cut?result:JSON.stringify(result)},
        finish_reason:cut?'length':'stop'}],...(cut?{usage:{completion_tokens:message.max_completion_tokens}}:{})});
      if(url!=='https://atlas.invalid/v1/chat/completions' || body.includes('copper key stays ashore') ||
          body.includes('Original locked text') || body.includes('atlas-fixture-key')){
        unexpected.push('Wrong endpoint or leaked private text');throw Error(unexpected.at(-1));
      }
      if(current?.stage==='outline'){
        const {offset,count}=current;
        wire.push({kind:'outline',offset,count,total,limit:message.max_completion_tokens});
        const rows=reference.directory.slice(offset,offset+count).map((r,i)=>({
          slot:r.slot,source:r.source,category:'Ports',comment:'Pier '+r.slot,
          keys:['pier-'+r.slot],constant:false,position:'before_char',order:100+offset+i,depth:4,
          length:['short','standard','deep'][i%3],summary:'Dock at pier '+r.slot
        }));
        if(window.invalidRow){rows[0].locked=true;window.invalidRow=false;}
        return reply({rows});
      }
      if(data.preset){
        wire.push({kind:'preset',name:data.preset.name});
        return reply({summary:'Arrival',adaptedContent:'OldKeeper ties the rope.',adaptedKeys:['rope'],notes:''});
      }
      if(data.tailAnchor){
        wire.push({kind:'continue',slot,anchor:data.tailAnchor});
        return reply({continuation:data.tailAnchor+' The bell sounds.',done:true});
      }
      if(current?.stage==='draft'){
        wire.push({kind:'entry',slot,total,length:current.length,limit:message.max_completion_tokens});
        if(total===12 && slot===4 || total===60 && slot===25)
          return reply('{"content":"Pier '+slot+' at dusk. Unfinished',true);
        if(!restart && (total===12 && (slot===2 || slot===3) || total===60 && slot===26)){
          return new Response(new ReadableStream({start(controller){
            const send=choice=>controller.enqueue(new TextEncoder().encode('data: '+JSON.stringify({choices:[choice]})+'\n\n'));
            send({delta:{reasoning_content:'Checking the tide'}});
            window.beginText=()=>send({delta:{content:'{"content":"Passage '}});
            window.finishText=()=>{
              send({delta:{content:slot+'."}'},finish_reason:'stop'});controller.close();
            };
            signal.addEventListener('abort',()=>controller.error(signal.reason),{once:true});
          }}),{headers:{'Content-Type':'text/event-stream'}});
        }
        return reply({content:'Passage '+slot+'.'});
      }
      if(data.intent==='revise' && message.messages[0].content.includes('pair-review:plan')){
        wire.push({kind:'plan'});
        return reply({summary:'Check the tide',groups:[{title:'Pier notes',rationale:'Same shore',
          cardFields:['description'],entryIds:[],allowAddEntries:false}]});
      }
      unexpected.push('Unknown request');throw Error('Unexpected model request');
    };
  },restart);
  async function seed(){
    await run(async pin=>{
      document.querySelector('[data-boot-skip]')?.click();
      TAI18n.save({lang:'zh',motion:'off',hideStarterGuide:true,bootAnimation:'off'});TAI18n.apply();
      const lib=TAStore.emptyLibrary();
      const book=(id,n)=>({id,name:'Chart '+id,entries:Array.from({length:n},(_,i)=>({
        ...TAWorldEditor.createEntry(),id:i,comment:'Beacon '+(i+1),category:'Ports',constant:false,keys:['beacon-'+(i+1)],
        content:'Source '+i,order:100+i
      }))});
      lib.characters=[{...TACharacterEditor.create(),id:0,name:'Pilot',description:'East gate.'}];
      lib.worldBooks=[book(0,1),book('twelve',12),book('sixty',60)];
      Object.assign(lib.worldBooks[0].entries[0],{content:'Original locked text',locked:true});
      lib.writingReferences=[{id:0,edition:'first',...TAWritingReferences.fromText('Log',pin,'world')}];
      lib.authoringPresets=[{...TAAuthoringPresets.fromEntry({
        comment:'Rope',keys:['rope'],content:'OldKeeper ties the rope.'},['OldKeeper']),id:'rope'}];
      await TAUI.commitLibrary(TAStore.verify(lib),[],true);
      await NIJANModel.ready;
      NIJANModel.save({providerId:'custom',protocol:'chat',key:'atlas-fixture-key',model:'atlas',
        baseUrl:'https://atlas.invalid/v1',contextWindow:128000,maxOutputTokens:65536,reasoningEffort:'none'});
      await NIJANModel.flushCredentials();
      NIJANStudio.selectKit();TAUI.go('studio');
    },pin);
  }

  async function layouts(selector){
    const modes=[['noir-couture','full',false],['ivory-frost','gentle',false],
      ['jade-mist','off',false],['starlight-amethyst','full',true]];
    for(const [theme,motion,reduce] of modes){
      await api.sendCommand('Emulation.setEmulatedMedia',{features:[
        {name:'prefers-reduced-motion',value:reduce?'reduce':'no-preference'}]});
      await run((id,motion)=>{
        TAI18n.save({motion});TAI18n.apply();
        const theme=TAUI.ensureTheme();theme.useRoomPalette=false;
        Object.assign(theme.vars,TARoomTheme.presets.find(t=>t.id===id).vars);TAUI.applyTheme();
      },theme,motion);
      for(const width of [320,390,1440]){
        await api.sendCommand('Emulation.setDeviceMetricsOverride',{width,height:920,deviceScaleFactor:1,mobile:false});
        const result=await run(async selector=>{
          await document.fonts.ready;
          await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
          const target=document.querySelector(selector),meter=document.querySelector('.bp-progress > span');
          const containers='html,#stage,.world-blueprint,.bp-header,.bp-body,.bp-row,.bp-jump,.bp-queue-item,'+
            '.qv-authoring-tools,.qc-book-actions,[data-blueprint-new],[data-blueprint-expand],'+
            '.bp-actions,.bp-footer,.bp-grid,[data-blueprint-dock],[data-pair-batch-card],[data-pair-group]';
          const overflow=[...document.querySelectorAll(containers)].filter(el=>el.clientWidth && el.scrollWidth>el.clientWidth+1)
            .map(el=>[el.className || el.id,el.clientWidth,el.scrollWidth]).slice(0,4);
          return {view:[innerWidth,document.body.dataset.themePreset,document.documentElement.dataset.motion,
            matchMedia('(prefers-reduced-motion: reduce)').matches],overflow,present:!!target?.getClientRects().length,
            duration:meter?parseFloat(getComputedStyle(meter).transitionDuration):null};
        },selector);
        assert.deepEqual(result.view,[width,theme,motion,reduce]);
        assert.ok(result.present,selector);
        assert.deepEqual(result.overflow,[],selector+' '+width+'px '+theme+' '+JSON.stringify(result.overflow));
        if(result.duration!=null && (motion==='off' || reduce))assert.ok(result.duration<=.001);
      }
    }
    await api.sendCommand('Emulation.setEmulatedMedia',{features:[]});
    await run(()=>{TAI18n.save({motion:'off'});TAI18n.apply();});
  }
  const language=lang=>run(lang=>{TAI18n.save({lang});TAI18n.apply();TAUI.renderStage();},lang);
  async function localizations(launcher,key){
    for(const lang of languages){
      await language(lang);await ready(launcher);
      assert.ok(await run((q,key)=>{
        const el=document.querySelector(q);
        return el.textContent===TAUI.t(key) && !el.title;
      },launcher,key),lang);
      await press(launcher);await ready(field('title'));
      assert.ok(await run(()=>{
        const region=document.querySelector('section.world-blueprint[role=region]');
        return region.querySelector('[data-bp=outline]').textContent===TAUI.t('生成目录蓝图') &&
          region.querySelector('[data-bp-field=title]').hasAttribute('data-no-translate') &&
          !document.querySelector('dialog.world-blueprint,[data-open-presets]') && !document.querySelector('#app').inert;
      }),lang);
      await close();
    }
  }
  const selectBook=async id=>{
    await choose(field('sourceBookId'),id);await press(bp('extract'));
    await wait(id=>TAWorldBlueprint.load()?.skeleton==='book' && TAWorldBlueprint.load()?.rows[0].sourceBookId===id,
      'skeleton '+id,id);
  };
  async function checks(count){
    await press(bp('check'));await ready(bp('commit'));
    assert.deepEqual(await run(()=>{
      const p=TAWorldBlueprint.load(),h=TAWorldBlueprint.health(p,TAUI.state.lib);
      return [p.step,h.selected,h.unfinished,h.orphans,h.collisions,h.warnings,
        document.querySelectorAll('.bp-body .bp-box details > pre[data-no-translate]').length];
    }),[4,count,0,[],[],[],count]);
  }
  async function adoptAndUndo(snapshot,bind){
    const before=await works();
    if(bind)await choose(field('bind'),'replace');
    await press(bp('commit'));await ready(bp('undo'));
    const after=await works(),book=after.books.at(-1);
    assert.equal(after.books.length,before.books.length+1);
    assert.equal(book.name,snapshot.title);
    const summary=entries=>entries.map(({comment,content,locked})=>[comment,content,!!locked]);
    assert.deepEqual(summary(book.entries),summary(snapshot.rows));
    assert.deepEqual(after.books.slice(0,-1),before.books);
    if(bind)assert.equal(after.cards[0].embeddedBookId,book.id);
    else assert.deepEqual(after.cards,before.cards);
    assert.equal(await project(),null);
    if(bind){
      await go('home');await ready(dock);
      const binding={stamp:'qa',name:'Test.json',base:null,needsVerify:true};
      const change=(expected,next)=>run((id,expected,next)=>TAUI.commitLibrary(TAUI.state.lib,[],false,null,
        {fileBinding:{kind:'worldBooks',id,expected,next}}),book.id,expected,next);
      await change(null,binding);await press(bp('return'));await press(bp('undo'));
      await wait(()=>document.querySelector('.world-blueprint > [role=alert]')?.textContent.includes(
        TAUI.t('新增内容已有后续引用，请先解除关联再撤销。')),'bound blueprint undo refused');
      assert.deepEqual(await works(),after);
      assert.deepEqual(await run(id=>TALibraryDB.workBinding('worldBooks',id),book.id),binding);
      await change(binding.stamp,null);
    }
    await press(bp('undo'));await ready(bp('commit'));
    assert.deepEqual(await works(),before);
  }
  async function twelve(){
    await layouts(create);await localizations(create,'蓝图模式建新世界书');await press(create);
    await selectBook('twelve');await choose(field('cardId'),'0');
    await input(field('title'),'Pilot log · 海港');await press(bp('manual'));
    await press('[data-bp-view=advanced]');
    await choose(row(11)+field('source'),'preset');await press(row(11)+bp('preset'));
    await press('[data-preset-apply="rope"]');
    await wait(()=>!document.querySelector('dialog.authoring-presets'),'choose local preset');
    await choose(row(11)+field('adaptMode'),'ai');
    await choose(row(12)+field('source'),'verbatim');await choose(row(12)+field('referenceId'),'0');
    await press(bp('review'));await input(item(1)+field('content'),manual(1));
    await press(item(1)+bp('lock'));await press(bp('back'));
    const before=await project();
    await run(()=>{window.invalidRow=true;});
    await press(bp('outline'));
    await wait(()=>document.querySelector('.world-blueprint > .bp-warning')?.textContent.includes('locked'),'forbidden outline field');
    assert.deepEqual(await project(),before);
    await press(bp('outline'));await ready(row(12)+field('comment'));
    const outlined=await project();
    assert.deepEqual(outlined.rows.map(r=>r.id),before.rows.map(r=>r.id));
    assert.deepEqual(outlined.rows[0],before.rows[0]);
    assert.deepEqual(outlined.rows.slice(-2),before.rows.slice(-2));
    assert.deepEqual(outlined.rows.slice(1,10).map(r=>r.comment),numbers(1,9).map(n=>'Pier '+n));
    assert.deepEqual((await log()).map(r=>[r.kind,r.total,r.count]),[['outline',9,9],['outline',9,9]]);
    await press(bp('start'));
    await wait(()=>document.querySelector('[data-bp-thought]')?.textContent==='Checking the tide','first stream');
    await run(()=>{window.panel=document.querySelector('[data-world-blueprint]');});
    await go('home');await ready(dock);
    const progress=(n,label)=>wait((n,label)=>{
      const text=document.querySelector('[data-blueprint-dock]')?.innerText;
      return text?.includes('Pilot log · 海港') && text.includes(TAUI.t('bp.progress',{count:n,total:12,failed:0})) &&
        text.includes(TAUI.t(label));
    },'background progress '+n,n,label);
    await progress(1,'正在接收推理');await run(()=>beginText());await progress(1,'正在接收正文');
    await go('characters');await progress(1,'正在接收正文');
    await run(()=>finishText());await progress(2,'正在接收推理');
    await go('lore');await progress(2,'正在接收推理');await layouts(dock);
    await press(bp('return'));
    assert.ok(await run(()=>window.panel===document.querySelector('[data-world-blueprint]')));
    await run(()=>{beginText();finishText();});await ready(item(4)+bp('continue'));
    const partial=await project();
    assert.equal(partial.rows[3].pendingText.partialContent,'Pier 4 at dusk.');
    assert.deepEqual(await entries(),numbers(2,10));
    assert.deepEqual((await log()).filter(r=>r.kind==='entry').map(r=>[r.length,r.limit]),
      Array(3).fill([['short',4096],['standard',8192],['deep',16384]]).flat());
    assert.equal(partial.rows[11].content,pin);assert.ok(partial.rows[11].locked);
    assert.equal(partial.rows[10].content,'OldKeeper ties the rope.');
    await press(item(4)+bp('continue'));
    await wait(()=>document.querySelectorAll('.bp-queue-item[data-state=done]').length===12,'12 complete');
    assert.equal((await project()).rows[3].content,'Pier 4 at dusk. The bell sounds.');
    assert.deepEqual((await log()).at(-1),{kind:'continue',slot:4,anchor:'Pier 4 at dusk.'});
    await press(bp('check'));await ready(bp('back'));
    assert.ok(await run(()=>document.querySelector('[data-bp=commit]').disabled &&
      document.querySelector('.bp-body').innerText.includes('OldKeeper')));
    await press(bp('back'));await press(item(11)+bp('repair'));
    const complete=await project();
    assert.equal(complete.rows[10].content,'Pilot ties the rope.');
    assert.equal(complete.rows[0].content,manual(1));assert.ok(complete.rows[0].locked);
    await checks(12);await adoptAndUndo(complete,true);
    assert.deepEqual(await entries(),numbers(2,10));
    console.log('16C · 12 slots, mixed sources, protected text, streamed navigation, explicit continuation, repair, binding and undo passed.');
  }

  async function jump(selector){
    const last=(await project()).rows.at(-1).id;
    await choose(field('jump'),last);
    assert.ok(await run((selector,id)=>{
      const target=document.querySelectorAll(selector)[59],area=document.querySelector('.bp-body').getBoundingClientRect();
      const rect=target.getBoundingClientRect();
      return target===document.activeElement && target.dataset.bpRow===id && rect.top<area.bottom && rect.bottom>area.top;
    },selector,last));
  }
  function interrupted(p){
    assert.equal(p.title,'Atlas 60');assert.equal(p.step,3);assert.equal(p.rows.length,60);
    assert.deepEqual(p.rows.map(r=>r.state),[...Array(24).fill('done'),'error',...Array(35).fill('idle')]);
    assert.deepEqual(p.rows.slice(0,24).map(r=>r.content),numbers(1,24).map(n=>[1,24].includes(n)?manual(n):'Passage '+n+'.'));
    assert.deepEqual(p.rows.flatMap((r,i)=>r.locked?[i+1]:[]),[2,23]);
    assert.equal(p.rows[24].pendingText.partialContent,'Pier 25 at dusk.');
    assert.equal(p.rows[24].pendingText.stage,'draft');
    assert.doesNotMatch(JSON.stringify(p),/data:image|atlas-fixture-key|authorization/i);
  }
  async function stopSixty(){
    await press('[data-bp-step="1"]');await press(bp('clear'));await press('.bp-confirm '+bp('confirm'));
    await wait(()=>!TAWorldBlueprint.load(),'clear the previous blueprint');
    await selectBook('sixty');await input(field('title'),'Atlas 60');await clearLog();
    await run(()=>{NIJANModel.save({maxOutputTokens:7000});});
    await press(bp('outline'));await ready(row(60)+field('comment'));
    assert.deepEqual((await log()).map(r=>[r.offset,r.count,r.total]),numbers(0,9).map(i=>[i*6,6,60]));
    await clearLog();await run(()=>{NIJANModel.save({maxOutputTokens:65536});});
    await press(bp('outline'));await ready(row(60)+field('comment'));
    assert.deepEqual((await log()).map(r=>[r.offset,r.count,r.total]),numbers(0,4).map(i=>[i*12,12,60]));
    await layouts('.bp-table');await jump('.bp-row');
    await press(bp('start'));
    await wait(()=>wire.at(-1)?.slot===26 && document.querySelectorAll('.bp-queue-item[data-state=done]').length===24,'suspended slot 26');
    await input(item(1)+field('content'),manual(1));await input(item(24)+field('content'),manual(24));
    for(const n of [2,23])await press(item(n)+bp('lock'));
    await press(bp('stop'));await ready(bp('check'));
    assert.equal(await run(()=>NIJANModel.history().at(-1).status),'cancelled');
    assert.deepEqual(await entries(),numbers(1,26));
    const stored=await saved();interrupted(stored);
    assert.deepEqual(await project(),stored);
    // A witness in this isolated profile is for comparison only. The next
    // process must rehydrate the actual session without replacing any rows.
    await run(p=>localStorage.setItem('test.16c.before',JSON.stringify(p)),stored);
    console.log('16C · 60 slots, 10×6 low-budget and 5×12 regular pages, 24 done, 2 edits, 2 locks, 1 partial and an in-flight stop saved.');
  }
  async function resumeSixty(){
    assert.equal(await run(()=>sessionStorage.getItem('realmweave-studio.v2')),null);
    await go('studio');await ready(create);
    const before=await run(()=>JSON.parse(localStorage.getItem('test.16c.before')));
    interrupted(before);assert.deepEqual(await saved(),before);
    await press(create);await press(bp('restore'));await ready(bp('check'));
    assert.deepEqual(await project(),before);assert.deepEqual(await log(),[]);
    await layouts('.bp-queue-item');await jump('.bp-queue-item');
    for(const n of [2,23])assert.ok(await run(q=>document.querySelector(q).readOnly,item(n)+field('content')));
    await press(bp('start'));
    await wait(()=>wire.length===35 && document.querySelectorAll('.bp-queue-item[data-state=done]').length===59,'finish 35 remaining rows');
    assert.deepEqual(await entries(),numbers(26,60));
    const next=await project();
    assert.deepEqual(next.rows.slice(0,25),before.rows.slice(0,25));
    await press(item(25)+bp('continue'));
    await wait(()=>document.querySelectorAll('.bp-queue-item[data-state=done]').length===60,'continue slot 25');
    const done=await saved();assert.deepEqual(done.rows.slice(0,24),before.rows.slice(0,24));
    assert.equal(done.rows[24].content,'Pier 25 at dusk. The bell sounds.');
    assert.deepEqual(done.rows.slice(25).map(r=>r.content),numbers(26,60).map(n=>'Passage '+n+'.'));
    assert.equal((await log()).length,36);
    assert.deepEqual((await log()).at(-1),{kind:'continue',slot:25,anchor:'Pier 25 at dusk.'});
    await checks(60);await adoptAndUndo(done,false);await close();
    assert.equal((await log()).length,36);
    console.log('16C · cold restore issued no calls, preserved all 24 completed rows, finished 35 remaining plus one continuation, adopted and undid 60.');
  }
  async function expandZero(){
    await clearLog();
    await run(()=>{Object.assign(TAUI.state.sel,{book:'0',entry:'0'});TAUI.go('lore');});
    await layouts(expand);await localizations(expand,'按蓝图扩写新条目');
    await press(expand);await ready(field('title'));
    assert.deepEqual(await run(()=>{
      const title=document.querySelector('[data-bp-field=title]');return [title.value,title.readOnly];
    }),['Chart 0',true]);
    await press(bp('manual'));
    for(const n of [2,3,4,5])await press(row(n)+field('selected'));
    await input(row(1)+field('comment'),'Extra pier');
    await press(bp('start'));await ready(bp('check'));await checks(1);
    const before=await works();await press(bp('commit'));await ready(bp('undo'));
    const after=await works(),book=after.books[0];
    assert.equal(book.id,0);assert.equal(after.books.length,before.books.length);
    assert.equal(book.entries.length,2);assert.deepEqual(book.entries[0],before.books[0].entries[0]);
    assert.equal(book.entries[1].comment,'Extra pier');assert.equal(book.entries[1].content,'Passage 1.');
    await press(bp('undo'));await ready(bp('commit'));assert.deepEqual(await works(),before);
    await close();assert.deepEqual(await entries(),[1]);
  }
  async function confirmCard(){
    await clearLog();await run(()=>NIJANStudio.openPair('character',0));await ready('[data-pair-note]');
    await input('[data-pair-note]','Compare tide times');
    await press('[data-pair-batch-mode]');await press('[data-pair-action=revise]');
    await ready('[data-pair-batch=confirm]');
    await layouts('[data-pair-batch-card]');
    for(const lang of languages){
      await language(lang);await ready('[data-pair-batch=confirm]');
      assert.ok(await run(()=>document.querySelector('[data-pair-batch=confirm]').textContent===TAUI.t('确认并分批执行') &&
        document.querySelector('[data-pair-group] strong[data-no-translate]').textContent==='Pier notes'),lang);
    }
    assert.equal(await run(()=>document.querySelector('[data-pair-batch-card]').dataset.status),'awaiting_confirm');
    assert.ok(await run(()=>!!document.querySelector('[data-pair-group] strong[data-no-translate]')));
    assert.deepEqual(await log(),[{kind:'plan'}]);
    console.log('16C · book ID 0 expansion and undo, confirmation guard, 320/390/1440px, four themes, three motion modes and reduced motion passed.');
  }
  await open('index');api.attach('1.3');
  try{
    if(!restart)await seed();
    await install();
    if(restart){await resumeSixty();await expandZero();await confirmCard();}
    else{await twelve();await stopSixty();}
    assert.deepEqual(await run(()=>unexpected),[]);
    await run(()=>NIJANStudio.flushPersist());
  }catch(error){
    console.error(await run(()=>({
      route:TAUI.state.route,step:document.querySelector('[aria-current=step]')?.textContent,
      status:document.querySelector('.bp-warning:not([hidden]),[data-bp-error],#ai-status')?.innerText,
      footer:document.querySelector('.bp-footer')?.innerText,latest:NIJANModel.history().at(-1)?.error,
      calls:window.wire?.slice(-3),unexpected:window.unexpected,toast:document.querySelector('#toasts')?.innerText
    })));
    throw error;
  }finally{api.detach();}
});
