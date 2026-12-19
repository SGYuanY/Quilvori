/* Exercise real editor forms, IndexedDB, history and loopback SSE with a disposable cast. */
'use strict';
const assert=require('node:assert/strict');
const http=require('node:http');
const fs=require('node:fs/promises');
const path=require('node:path');
const {once}=require('node:events');
const suite=require('./desktop-fixture.cjs');
const {poll}=require('./desktop-readiness.cjs');

suite('v1120-ensemble-studio',async({win,run,wait,open,input,click,key,download})=>{
  const api=win.webContents.debugger,requests=[],external=[],errors=[];
  const server=http.createServer(async(req,res)=>{
    res.setHeader('Access-Control-Allow-Origin','*');
    res.setHeader('Access-Control-Allow-Methods','POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers','Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Private-Network','true');
    if(req.method==='OPTIONS'){res.writeHead(204);res.end();return;}
    const chunks=[];for await(const chunk of req)chunks.push(chunk);
    const body=JSON.parse(Buffer.concat(chunks).toString('utf8'));
    res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache'});res.flushHeaders();
    requests.push({res,body,path:req.url});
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
    const el=document.querySelector(q);
    if(!el || el.disabled)throw Error('Unavailable '+q);
    el.value=v;if(el.value!==v)throw Error('Missing '+v+' in '+q);
    el.dispatchEvent(new Event('change',{bubbles:true}));
  },selector,String(value));
  const text=q=>run(s=>document.querySelector(s).textContent,q);
  const checked=q=>run(s=>document.querySelector(s).checked,q);
  const available=q=>wait(s=>document.querySelector(s)?.disabled===false,'enabled '+q,q);
  const saved=()=>wait(()=>!document.querySelector('#app').inert && TAUI.state.save==='saved','durable save');
  const works=()=>run(()=>{
    const {characters,worldBooks,quickReplySets,regexScripts}=TAUI.state.lib;
    return {characters,worldBooks,quickReplySets,regexScripts};
  });
  const history=kind=>run(k=>TAHistory.list(k,0),kind);
  const frames=()=>run(async()=>{await document.fonts.ready;await new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok)));});
  async function viewport(width,height=960){
    await api.sendCommand('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
    await wait(w=>innerWidth===w,'viewport '+width,width);
    await frames();
  }
  async function fits(selector){
    const overflow=await run(q=>Array.from(document.querySelectorAll('html,#stage,'+q))
      .filter(node=>node.clientWidth>0 && node.scrollWidth>node.clientWidth+1)
      .map(node=>[node.id||node.className||node.tagName,node.clientWidth,node.scrollWidth]),selector);
    assert.deepEqual(overflow,[],selector+' at '+await run(()=>innerWidth)+'px');
  }
  async function shot(name,selector,block='center'){
    const folder=process.env.QUILVORI_ENSEMBLE_SCREENSHOTS;
    if(!folder)return;
    const visible=await run(async(q,b)=>{
      const target=document.querySelector(q),panel=target.closest('[data-ab-panel]'),stage=document.querySelector('#stage');
      await document.fonts.ready;
      // A theme change affects both layout and contrast. Wait for finite transitions before capture.
      const animations=document.getAnimations().filter(a=>a.playState==='running' && a.effect.getComputedTiming().endTime<1500);
      await Promise.allSettled(animations.map(a=>a.finished));
      if(panel && getComputedStyle(panel).position==='sticky'){
        const editor=stage.querySelector('#char-form [data-field=first_mes],#lore-editor [data-field=content]');
        editor.scrollIntoView({block:'center',behavior:'instant'});
        const top=target.getBoundingClientRect().top-panel.getBoundingClientRect().top;
        const pad=target.matches('[data-ab-delta]')?panel.clientHeight*.46:panel.clientHeight*.55;
        panel.scrollTo({top:panel.scrollTop+top-pad,behavior:'instant'});
      }else target.scrollIntoView({block:b,behavior:'instant'});
      await new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok)));
      const rect=target.getBoundingClientRect(),view=stage.getBoundingClientRect();
      return rect.width>0 && rect.bottom>view.top && rect.top<view.bottom;
    },selector,block);
    assert.ok(visible,'visible capture target '+name);
    const image=await api.sendCommand('Page.captureScreenshot',{format:'png',fromSurface:true,captureBeyondViewport:false});
    assert.ok(image.data.length>1000,name);
    await fs.mkdir(folder,{recursive:true});
    await fs.writeFile(path.join(folder,name+'.png'),Buffer.from(image.data,'base64'));
  }
  async function setupModel(){
    await run(async origin=>{
      await NIJANModel.ready;
      NIJANModel.save({baseUrl:origin+'/v1',key:'local-fixture-only',model:'ensemble-fixture',protocol:'chat'});
      await NIJANModel.flushCredentials();
      NIJANStudio.paintConnection();
    },origin);
    await wait(()=>NIJANModel.configured(),'loopback model configured');
  }
  function stream({res},content,finish=false){
    res.write('data: '+JSON.stringify({choices:[{index:0,delta:{content},finish_reason:finish?'stop':null}]})+'\n\n');
    if(finish)res.end('data: [DONE]\n\n');
  }
  async function receive(index,count=1){
    await poll(()=>requests.length>=index+count,'loopback request '+(index+count));
    const batch=requests.slice(index);
    assert.equal(batch.length,count);
    for(const request of batch){
      assert.equal(request.path,'/v1/chat/completions');
      assert.equal(request.body.model,'ensemble-fixture');
      assert.equal(request.body.stream,true);
    }
    return batch;
  }
  async function seed(){
    await open('index');api.attach('1.3');
    await api.sendCommand('Emulation.setFocusEmulationEnabled',{enabled:true});
    await viewport(1480);
    await run(async()=>{
      TAI18n.save({lang:'zh',bootAnimation:'off',hideStarterGuide:true});
      const lib=TAStore.emptyLibrary(),spec={title:'旧称的航海日志',tagName:'status',theme:'minimal',
        fields:[{type:'meter',label:'信任',min:0,max:100,value:10,rule:'同船过夜后增加。'}]};
      const script=TAStatusBuilder.compileStatusBar(spec).regexScript;
      lib.regexScripts=[{...script,id:0}];
      lib.characters=[{...TACharacterEditor.create(),id:0,name:'沈清舟',embeddedBookId:'0',first_mes:'城南渡口的铜铃响了。',
        description:'旧称守着灯塔。身高：182 cm。',personality:'谨慎，习惯在答话前想一想。',scenario:'月初，雾正浓。',
        alternate_greetings:['渡船上只有旧称，身高：181 cm。','岸边传来一声长哨。'],
        statusBar:{version:1,scriptId:0,spec},stMetadata:{extensions:{vendor:{zero:0}}}},
        {...TACharacterEditor.create(),id:'other',name:'另一位领航员',description:'旧称，身高：191 cm。'}];
      const entries=Array.from({length:24},(_,i)=>({...TAWorldEditor.createEntry(),id:i,stUid:i,
        comment:(i<6?'【沈清舟】':i<12?'顾遥·':i<18?'【闻家】':'守夜人·')+
          ['身份','旧约','铜铃','青灯','航线','潮汐'][i%6],
        content:'第'+(i+1)+'页手记，随船寄往江北。',keys:['船册第'+i+'行'],secondaryKeys:[],category:'character',
        stSettings:{role:0,vendorFlag:i},stExtensions:{vendor:{index:i,zero:0}},workSource:{characterId:'0',bookId:0}}));
      Object.assign(entries[0],{comment:'【沈清舟】旧称',content:'旧称，身高：179 cm。',keys:['旧称'],secondaryKeys:['旧称的信物']});
      entries[1].stExtensions.quilvori_story={version:1,id:'oath',speaker:'沈清舟',reveal:'交出船票',alternative:'暂时保密'};
      Object.assign(entries[2],{keys:['铜铃'],content:'旧码头的钟楼已封。'});
      Object.assign(entries[3],{keys:['青灯'],content:'东边的船屋仍亮着灯，木门外还有一双沾着水的草鞋。'});
      Object.assign(entries[4],{constant:true,content:'航线经过临江驿。'});
      Object.assign(entries[6],{comment:'顾遥·旧驿',keys:['临江驿'],content:'驿站的马匹刚被借走。'});
      Object.assign(entries[7],{comment:'顾遥·雪峰',keys:['雪峰寺'],content:'寺门前有十七级石阶，最上一级积着雪。'});
      lib.worldBooks=[{id:0,name:'江上夜航 · 人物簿',entries,stBookFields:{scan_depth:2,token_budget:2048}},
        {id:1,name:'另一卷',entries:Array.from({length:55},(_,i)=>({...TAWorldEditor.createEntry(),id:i,
          comment:'【过客】'+(i===0?'旧称':'船客 '+i),content:'身高：187 cm。'}))}];
      lib.quickReplySets=[{id:0,name:'同舟',workSource:{characterId:'0',bookId:0,entryIds:['0']},
        replies:[{id:'0',label:'询问旧称',title:'旧称',message:'旧称回头。身高：180 cm。'}]},
        {id:1,name:'无关回复',workSource:{characterId:'other',bookId:1},replies:[{id:0,message:'旧称'}]}];
      lib.themes=TARoomTheme.presets.filter(row=>['starlight-amethyst','ivory-frost'].includes(row.id))
        .map(({id,label,vars})=>({id,name:label,vars,useRoomPalette:false}));
      lib.activeThemeId='starlight-amethyst';
      await TAUI.commitLibrary(TAStore.verify(lib),[],true);
    });
    await open('lore');
    await run(async()=>{await NIJANModel.ready;});
    assert.equal(await run(()=>NIJANModel.configured()),false);
    await click('[data-ab-toggle]');
    assert.ok(await run(()=>document.querySelector('[data-ab-run]').disabled &&
      document.querySelector('[data-ab-settings]').getClientRects().length>0));
    await input('[data-ab-input]','铜铃');await click('[data-ab-compare]');
    assert.equal(await run(()=>document.querySelector('[data-ab-delta]').dataset.abDelta),'0');
    assert.match(await text('[data-ab-kept]'),/铜铃/);
    await click('[data-ab-close]');
  }

  async function references(){
    await open('studio');await setupModel();await click('[data-mode=create]');
    const panel='[data-writing-references]';
    async function expand(q){
      if(!await run(s=>document.querySelector(s).open,q))await click(q+' > summary');
    }
    await expand(panel);await available('[data-writing-new]');
    await click('[data-writing-new]');
    await input('[data-writing-title]','江上初稿');
    await select('[data-writing-category]','world');
    await input('[data-writing-body]','身高：169 cm。\n\n旧稿没有提到发色。');
    await click('[data-writing-save-form]');
    await wait(()=>TAUI.state.lib.writingReferences.length===1,'first author edition');
    const first=await run(()=>TAUI.state.lib.writingReferences[0]);
    assert.equal(first.category,'world');
    const doc='[data-writing-document="'+first.id+'"]';
    await expand(doc);await available(doc+' [data-writing-edit]');await click(doc+' [data-writing-edit]');
    assert.equal(await run(()=>document.querySelector('[data-writing-title]').value),'江上初稿');
    assert.match(await run(()=>document.querySelector('[data-writing-body]').value),/169 cm/);
    await input('[data-writing-title]','沈清舟 · 外貌');
    await select('[data-writing-category]','appearance');
    await input('[data-writing-body]','# 领航员\n身高：168 cm，右眼是琥珀色。\n\n随身私笺只写给船主。');
    await click('[data-writing-save-form]');
    await wait(edition=>TAUI.state.lib.writingReferences[0].edition!==edition,'new edition',first.edition);
    const updated=await run(()=>TAUI.state.lib.writingReferences[0]);
    assert.deepEqual([updated.id,updated.name,updated.category,updated.format,updated.parts.length],
      [first.id,'沈清舟 · 外貌','appearance','txt',2]);
    assert.match(await run(()=>document.querySelector('[data-writing-files]').accept),/\.md/i);
    await run(()=>{
      const transfer=new DataTransfer();
      transfer.items.add(new File(['# 叙述习惯\n用短句写潮声。\n\n不选中的另一段。'],'渡口笔记.md',{type:'text/markdown'}));
      document.querySelector('[data-writing-references]').dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:transfer}));
    });
    await available('[data-writing-save]');await click('[data-writing-save]');
    await wait(()=>TAUI.state.lib.writingReferences.length===2,'Markdown saved');await saved();
    const imported=await run(()=>TAUI.state.lib.writingReferences.find(r=>r.name==='渡口笔记.md'));
    assert.equal(imported.format,'txt');assert.equal(imported.parts[0].text,'用短句写潮声。');
    await select('[data-writing-filter]','appearance');
    assert.deepEqual(await run(()=>Array.from(document.querySelectorAll('[data-writing-document]'),n=>n.dataset.writingDocument)),[String(first.id)]);
    await select('[data-writing-filter]','');
    await expand(doc);await available(doc+' [data-writing-part]');
    await click(doc+' [data-writing-part]');await click(doc+' [data-writing-anchor]');
    const note='[data-writing-document="'+imported.id+'"]';
    await expand(note);await available(note+' [data-writing-part]');await click(note+' [data-writing-part]');
    await click('[data-mode=pair]');
    await run(()=>{document.querySelector('[data-precise-editor]').open=true;});
    await click('[data-kind=character]');await select('#ai-card-pick','0');
    if(!await checked('[data-target=description]'))await click('[data-target=description]');
    await expand(panel);await expand(doc);
    await wait(s=>document.querySelector(s+' [data-writing-anchor]')?.checked,'anchor in Edit mode',doc);
    assert.equal(await run(s=>document.querySelector(s+' summary [data-no-translate]').textContent,doc),'沈清舟 · 外貌');
    await input('#ai-instruction','按档案修订外貌，保留渡口的语气。');
    await fits('.writing-references,.writing-source');
    await shot('01-archives-edit',doc);
    assert.equal(requests.length,0,'archive operations are local');
    await available('#ai-revise');await click('#ai-revise');
    const [request]=await receive(0);
    const messages=request.body.messages,context=JSON.parse(messages.at(-1).content);
    assert.equal(context.targets[0].id,0);
    assert.equal(context.writingReferences.length,2);
    const anchor=context.writingReferences.find(r=>r.file==='沈清舟 · 外貌');
    const normal=context.writingReferences.find(r=>r.file==='渡口笔记.md');
    assert.equal(anchor.priority,'anchor');
    assert.equal(Object.hasOwn(normal,'priority'),false);
    assert.deepEqual(anchor.excerpts.map(row=>row.text),['身高：168 cm，右眼是琥珀色。']);
    assert.deepEqual(normal.excerpts.map(row=>row.text),['用短句写潮声。']);
    assert.doesNotMatch(JSON.stringify(request.body),/随身私笺|不选中的另一段|169 cm/);
    assert.match(JSON.stringify(messages.slice(0,-1)),/硬锚点/);
    const result={changes:[{target:'character',id:0,fields:{description:'右眼是琥珀色，身高：168 cm。'}}]};
    stream(request,JSON.stringify(result),true);
    await wait(()=>!NIJANStudio.running() && !!document.querySelector('[data-operation]'),'edit proposal, uncommitted');
    assert.match((await works()).characters[0].description,/182 cm/);
    console.log('Archives: created and edited a classified edition, dropped Markdown, verified only checked excerpts and one anchor on the Edit wire.');
  }

  async function canon(){
    await open('characters');await click('[data-act=view-edit]');
    const before=await works();
    const link=await run(()=>document.querySelector('[data-canon-link]').getAttribute('href'));
    assert.match(link,/check\.html/);assert.equal(new URL(link,'https://example.invalid/').searchParams.get('cardId'),'0');
    await click('[data-canon-link]');
    await wait(()=>!document.querySelector('#check-canon-panel')?.hidden &&
      document.querySelector('#check-canon-tab')?.getAttribute('aria-selected')==='true','character shortcut opens canon');
    assert.deepEqual(await run(()=>['check-char','check-book'].map(id=>document.getElementById(id).value)),['0','0']);
    await run(()=>document.querySelector('#check-canon-tab').focus());key('Home');
    await wait(()=>document.activeElement?.id==='check-local-tab' && !document.querySelector('#findings').hidden,'local tab via Home');
    key('End');await wait(()=>document.activeElement?.id==='check-canon-tab','canon tab via End');
    await select('#canon-prefill','card');
    assert.equal(await run(()=>document.querySelector('#canon-replace').value),'沈清舟');
    await select('#canon-kind','rename');await input('#canon-find','旧称');await input('#canon-replace','清舟');await click('#canon-add');
    const preset=await run(()=>[...document.querySelectorAll('#canon-prefill optgroup option')].find(el=>el.textContent.includes('身高'))?.value);
    assert.ok(preset!=null);await select('#canon-prefill',preset);
    assert.deepEqual(await run(()=>['kind','label','expected','unit'].map(k=>document.querySelector('#canon-'+k).value)),['numeric','身高','168','cm']);
    await select('#canon-kind','numeric');await input('#canon-label','身高');await input('#canon-expected','168');
    await input('#canon-unit','cm');await click('#canon-add');
    await select('#canon-kind','forbid');await input('#canon-find','月初');await input('#canon-note','时间线待校。');
    await click('#canon-add');await click('#canon-scan');
    await wait(()=>!!document.querySelector('[data-canon-target=quickReply]'),'linked quick replies');
    const rows=await run(()=>Array.from(document.querySelectorAll('[data-canon-target]'),el=>
      [el.dataset.canonTarget,el.dataset.canonField,!!el.querySelector('input[data-canon-match]:not(:disabled)')]));
    for(const [kind,fields] of [['character',['description','alternate_greetings']],['entry',['content','comment','keys','secondaryKeys']],
      ['quickReply',['message','title','label']]]){
      for(const field of fields)assert.ok(rows.some(([target,f,writable])=>target===kind && f===field && writable),kind+'.'+field);
    }
    assert.ok(rows.some(([target])=>target==='statusBar') && !rows.some(([target,,writable])=>target==='statusBar' && writable));
    assert.ok(rows.some(([,field,writable])=>field==='scenario' && !writable),'warning-only rule');
    assert.ok(await run(()=>!!document.querySelector('#check-canon-panel mark')));
    await click('#canon-select-all');await available('#canon-apply');
    await fits('#check-canon-panel,.check-tabs');
    await shot('02-canon-review','#check-canon-panel','start');
    // A storage failure must publish neither work nor history and must allow retry.
    await run(async()=>{
      const save=TAStore.save;
      try{
        TAStore.save=async()=>{throw Error('Disk unavailable in fixture');};
        await document.querySelector('#canon-apply').onclick();
      }finally{TAStore.save=save;}
    });
    assert.match(await text('#canon-status'),/Disk unavailable/);
    assert.deepEqual(await works(),before);
    for(const kind of ['characters','worldBooks'])assert.equal((await history(kind)).length,0);
    await click('#canon-apply');
    await wait(()=>TAUI.state.lib.characters[0].description.includes('168 cm'),'all works updated');
    await saved();
    const expected=structuredClone(before);
    const replace=s=>s.replaceAll('旧称','清舟').replace(/身高：\d+/g,'身高：168');
    const card=expected.characters[0],entry=expected.worldBooks[0].entries[0],reply=expected.quickReplySets[0].replies[0];
    card.description=replace(card.description);card.alternate_greetings=card.alternate_greetings.map(replace);
    for(const field of ['comment','content'])entry[field]=replace(entry[field]);
    for(const field of ['keys','secondaryKeys'])entry[field]=entry[field].map(replace);
    for(const field of ['label','message','title'])reply[field]=replace(reply[field]);
    assert.deepEqual(await works(),expected,'exact write set, including unrelated works and read-only status data');
    const storedUndo=()=>run(()=>sessionStorage.getItem('quilvori.canon-lint.undo.v1'));
    const pending=await storedUndo();assert.ok(pending.includes('旧称'));
    await assert.rejects(run(async()=>{
      const erase=TAStore.erase;
      try{
        TAStore.erase=async()=>{throw Error('Rejected clear');};
        await TAUI.commitLibrary(TAStore.emptyLibrary(),[],true);
      }finally{TAStore.erase=erase;}
    }),/Rejected clear/);
    assert.equal(await storedUndo(),pending,'failed clear keeps the same undo available across reload');
    for(const kind of ['characters','worldBooks']){
      const versions=await history(kind);assert.equal(versions.length,1,kind);
      assert.deepEqual(versions[0].value,before[kind][0]);
    }
    await open('check');
    assert.deepEqual(await works(),expected,'new values survived page reload');
    await click('#check-canon-tab');await available('#canon-undo');
    assert.ok(await run(()=>document.querySelector('#canon-undo').getClientRects().length>0));
    await click('#canon-undo');
    await wait(()=>TAUI.state.lib.characters[0].description.includes('182 cm'),'one-click undo after reload');
    await saved();await open('check');
    assert.deepEqual(await works(),before,'undo restores the complete linked set after reopening');
    assert.equal(requests.length,1,'lint uses no model');
    console.log('Canon: keyboard tabs, read-only status, card/alternate/keys/book/replies in one save, reload and exact guarded undo passed.');
  }

  async function outline(){
    await open('lore');
    const row=id=>'.entry[data-id="'+id+'"]',box=id=>'[data-outline-select="'+id+'"]';
    const group='[data-outline-group]',first=group+':has('+row(0)+')';
    const entries=async()=> (await works()).worldBooks[0].entries;
    const before=await entries(),startCount=(await history('worldBooks')).length;
    await select('#lore-group-by','ensemble');
    await wait(s=>document.querySelectorAll(s).length===4,'four cast groups',group);
    await viewport(390,844);
    assert.ok(await run(()=>{
      const list=document.querySelector('.ctx-directory-rows'),head=list.querySelector('[data-outline-toggle]');
      return head.getBoundingClientRect().top>=list.getBoundingClientRect().top-1;
    }),'the initial group header stays reachable above the first selected row');
    await viewport(1480);
    const groups=await run(q=>[...document.querySelectorAll(q)].map(g=>{
      const rows=[...g.querySelectorAll('.entry')],book=TAUI.state.lib.worldBooks[0];
      const tokens=rows.reduce((n,row)=>n+TAContext.entrySize(TAStore.byId(book.entries,row.dataset.id)).tokens,0);
      const stats=g.querySelector('[data-outline-stats]');
      return {count:rows.length,tokens,shown:Number(stats.dataset.tokens),label:stats.textContent};
    }),group);
    for(const g of groups){
      assert.equal(g.count,6);assert.equal(g.shown,g.tokens);
      assert.ok(g.tokens>0 && g.label.includes(String(g.tokens)),g.label);
    }
    await click('#outline-collapse');
    assert.equal(await run(()=>document.querySelectorAll('[data-outline-toggle][aria-expanded=false]').length),4);
    assert.ok(await run(()=>[...document.querySelectorAll('.entry')].every(el=>!el.getClientRects().length)));
    await click('#outline-expand');
    assert.equal(await run(()=>document.querySelectorAll('[data-outline-toggle][aria-expanded=true]').length),4);
    await click(first+' [data-outline-all]');
    assert.equal(await run(()=>document.querySelectorAll('[data-outline-select]:checked').length),6);
    await click(first+' [data-outline-all]');
    await click(box(1));await click(box(0));
    await select('#outline-enabled','false');await select('#outline-constant','true');
    await select('#outline-category','relationship');await select('#outline-position','at_depth');
    await input('#outline-depth','0');await input('#outline-order-base','0');await input('#outline-order-step','7');
    await fits('.qc-book-toolbar,.board,.ctx-directory-rows,#outline-batch');
    await shot('03-outline-batch','#outline-batch','center');
    await click('#outline-apply');
    await wait(()=>TAUI.state.lib.worldBooks[0].entries[1].order===7,'batch in book order');
    await saved();
    const expected=structuredClone(before);
    for(const i of [0,1])Object.assign(expected[i],{enabled:false,constant:true,category:'relationship',position:'at_depth',depth:0,order:7*i});
    assert.deepEqual(await entries(),expected,'only six settings change; ST data and story rule remain intact');
    const versions=await history('worldBooks');
    assert.equal(versions.length,startCount+1);assert.deepEqual(versions[0].value.entries,before);
    for(const id of [0,1])if(!await checked(box(id)))await click(box(id));
    await select('#outline-enabled','true');await select('#outline-constant','false');await click('#outline-apply');
    await wait(()=>TAUI.state.lib.worldBooks[0].entries[0].enabled,'re-enabled');
    await saved();
    for(const i of [0,1])Object.assign(expected[i],{enabled:true,constant:false});
    assert.deepEqual(await entries(),expected,'switch back to keyword activation');
    async function move(direction,at){
      await click('[data-outline-'+direction+'="0"]');
      await wait(i=>TAUI.state.lib.worldBooks[0].entries[i].id===0,'move '+direction,at);
      await saved();
    }
    await move('down',1);await move('up',0);
    assert.deepEqual(await entries(),expected);
    await run((from,to)=>{
      const a=document.querySelector(from),b=document.querySelector(to),dataTransfer=new DataTransfer();
      if(!a.draggable)throw Error('Missing entry drag handle');
      for(const [el,type] of [[a,'dragstart'],[b,'dragover'],[b,'drop'],[a,'dragend']]){
        el.dispatchEvent(new DragEvent(type,{dataTransfer,bubbles:true,cancelable:true}));
      }
    },row(1),row(0));
    await wait(()=>TAUI.state.lib.worldBooks[0].entries[0].id===1,'drop in the same group');await saved();
    await move('up',0);assert.deepEqual(await entries(),expected,'dragging never renumbers order or native UID');
    await input('#lore-filter','雪峰');
    assert.deepEqual(await run(()=>[...document.querySelectorAll('.ctx-directory-rows .entry')].map(el=>el.dataset.id)),['7']);
    await click(row(7));await input('#lore-filter','');
    await input('#lore-editor [data-field=content]','手工校对的一句。');
    await click('[data-qc-more]');await click('#lore-undo');
    await wait(content=>TAUI.state.lib.worldBooks[0].entries[7].content===content,'undo one typed entry',expected[7].content);
    await saved();
    for(const mode of ['category','position','ensemble']){
      await select('#lore-group-by',mode);
      assert.equal(await run(()=>document.querySelectorAll('.ctx-directory-rows .entry').length),24);
      assert.equal(await run(()=>TAUI.state.sel.entry),7);
    }
    const native=JSON.parse((await download('#export-book')).bytes);
    assert.equal(Object.keys(native.entries).length,24);
    assert.equal(native.entries[0].depth,0);assert.equal(native.entries[1].order,7);
    assert.deepEqual(native.entries[1].extensions.quilvori_story,expected[1].stExtensions.quilvori_story);
    await open('lore');assert.deepEqual(await entries(),expected,'persisted ID zero and nonstandard extensions');
    await select('#book-select','1');await select('#lore-group-by','ensemble');
    const firstVisibleId=()=>run(()=>document.querySelector('.ctx-directory-rows .entry').dataset.id);
    await click('[data-outline-down="49"]');
    await wait(()=>TAUI.state.lib.worldBooks[1].entries[50].id===49 && document.activeElement?.dataset.id==='49','moved entry on page 2');
    assert.equal(await firstVisibleId(),'49');
    assert.equal(await run(()=>TAUI.state.sel.entry),0,'moving another entry preserves the editor');
    await click('[data-outline-up="49"]');
    await wait(()=>TAUI.state.lib.worldBooks[1].entries[49].id===49 && document.activeElement?.dataset.id==='49','return to page 1');
    assert.equal(await firstVisibleId(),'0');
    await saved();
    assert.equal(requests.length,1);
    console.log('Outline: four groups / 24 entries, exact tokens, folding, selection, atomic batch, reorder, search, single undo and native export passed.');
  }

  async function compare(page){
    const card=page==='characters';
    await open(page);
    if(card)await click('[data-act=view-edit]');
    else await click('.entry[data-id="4"]');
    await setupModel();
    assert.equal(await run(()=>document.querySelector('[data-ab-toggle]').getAttribute('aria-expanded')),'false');
    await click('[data-ab-toggle]');
    await wait(()=>document.querySelector('[data-ab-panel]')?.getClientRects().length>0,'visible A/B pane');
    const player='今夜的渡船还走吗？',start=requests.length;
    await input('[data-ab-input]',player);await input('[data-ab-budget]','1536');await input('[data-ab-depth]','2');
    if(!card && !await checked('[data-ab-recursion]'))await click('[data-ab-recursion]');
    const field=card?'#char-form [data-field=first_mes]':'#lore-editor [data-field=content]';
    if(!await run(q=>document.querySelector(q).getClientRects().length>0,field))
      await click(card?'#char-form [data-fold=first_mes] .fold-name':'#lore-editor [data-fold=content] .fold-name');
    await input(field,card?'青灯旁的小船正等着你。':'渡船改道，靠岸后沿石阶去雪峰寺。');
    if(!card){
      await select('#lore-group-by','ensemble');
      assert.equal(await run(()=>document.querySelector('[data-ab-input]').value),player,'same book retains the test and its baseline');
    }
    await click('[data-ab-compare]');
    const added=card?'【沈清舟】青灯':'顾遥·雪峰',removed=card?'【沈清舟】铜铃':'顾遥·旧驿';
    await wait((add,remove)=>document.querySelector('[data-ab-added]')?.textContent.includes(add) &&
      document.querySelector('[data-ab-removed]')?.textContent.includes(remove),'live trigger + / − on '+page,added,removed);
    assert.match(await text('[data-ab-kept]'),/航线/);
    assert.ok(Number(await run(()=>document.querySelector('[data-ab-delta]').dataset.abDelta))>0,'positive token delta');
    const messageTexts=await run(()=>['a','b'].map(k=>document.querySelector('[data-ab-messages='+k+']').textContent));
    assert.ok(messageTexts.every(s=>s.includes(player)) && messageTexts[0]!==messageTexts[1]);
    assert.equal(requests.length,start,'local comparison never contacts model');
    assert.ok(await run(()=>TAUI.flush()));
    const edited=await works();
    await shot(card?'04-card-context':'06-book-context','[data-ab-delta]');
    // Stop a real pair in progress and immediately run the same test again.
    if(card){
      await click('[data-ab-run]');const pending=await receive(start,2);
      for(const request of pending)stream(request,'中断前的旧稿');
      await wait(()=>document.querySelector('[data-ab-reply="a"]')?.textContent.includes('中断前'),'stream before abort');
      await click('[data-ab-stop]');await available('[data-ab-run]');
      await poll(()=>pending.every(r=>r.res.destroyed),'both old streams closed');
    }
    const index=requests.length;
    await click('[data-ab-run]');
    const batch=await receive(index,2);
    for(const {body} of batch){
      assert.deepEqual(body.messages.filter(m=>m.role==='user').map(m=>m.content),[player]);
      assert.doesNotMatch(JSON.stringify(body),/随身私笺|另一位领航员|右眼是琥珀色/);
    }
    const markerA=card?'旧码头的钟楼已封':'驿站的马匹刚被借走',markerB=card?'东边的船屋':'寺门前有十七级石阶';
    const a=batch.find(r=>JSON.stringify(r.body.messages).includes(markerA));
    const b=batch.find(r=>JSON.stringify(r.body.messages).includes(markerB));
    assert.ok(a && b && a!==b,'independent assembled sides');
    assert.deepEqual([a,b].map(r=>r.body.messages.map(m=>'['+m.role+']\n'+m.content).join('\n\n')),messageTexts,
      'the two local previews are the prompts actually sent');
    stream(b,'“等一等。”她回身点亮舷灯。');
    stream(a,'“走，末班船。”她把船票递来。');
    await wait(()=>document.querySelector('[data-ab-reply=a]')?.textContent.includes('末班船') &&
      document.querySelector('[data-ab-reply=b]')?.textContent.includes('舷灯'),'simultaneous partial responses');
    stream(b,'\n<status>\n信任 [0..100]: 42/100\n</status>',true);
    stream(a,'\n<status>\n信任 [0..100]: 20/100\n</status>',true);
    const status='[data-ab-field="信任"]';
    await wait(q=>!!document.querySelector(q+' [data-ab-value=b]'),'live status comparison',status);
    assert.match(await text(status+' [data-ab-value=a]'),/20/);assert.match(await text(status+' [data-ab-value=b]'),/42/);
    assert.doesNotMatch(await text('[data-ab-panel]'),/中断前的旧稿/);
    assert.deepEqual(await works(),edited,'model replies are ephemeral');
    for(const [width,scheme] of [[1480,'dark'],[390,'dark'],[390,'light'],[1480,'light']]){
      const actual=await run(s=>{
        TAUI.state.lib.activeThemeId=s==='light'?'ivory-frost':'starlight-amethyst';TAUI.applyTheme();
        return document.body.dataset.pageScheme;
      },scheme);
      assert.equal(actual,scheme);
      await viewport(width);
      await fits('[data-ab-panel],[data-ab-status],[data-ab-reply],.qc-book-toolbar,.board-layout,#char-body');
      const split=await run(selector=>{
        const left=document.querySelector(selector).getBoundingClientRect();
        const right=document.querySelector('[data-ab-panel]').getBoundingClientRect();
        const frame=getComputedStyle(document.querySelector('[data-ab-panel]'),'::after');
        const contained=(frame.display==='none' || frame.content==='none') &&
          [...document.querySelectorAll('.ab-split > :is(#char-preview,.ab-panel,.board)')]
            .every(el=>getComputedStyle(el).position!=='static');
        return {side:left.right<=right.left+1,stack:left.bottom<=right.top+1,contained};
      },card?'#char-form':'#lore-editor');
      assert.ok(split.contained,'decorative borders stay inside the split panes');
      assert.ok(width>1000?split.side:split.stack,JSON.stringify({page,width,scheme,split}));
      if(scheme==='light' && width===1480)await shot(card?'05-card-replies':'07-book-replies',status);
      if(!card && scheme==='light' && width===390)await shot('08-narrow-status',status);
    }
    await run(()=>{TAUI.state.lib.activeThemeId='starlight-amethyst';TAUI.applyTheme();});
    await click('[data-ab-refresh]');await click('[data-ab-compare]');
    assert.ok(!(await text('[data-ab-added]')).includes(added) && !(await text('[data-ab-removed]')).includes(removed),'refreshed baseline');
    if(!card){
      const next=requests.length;
      await click('[data-ab-run]');const pending=await receive(next,2);
      await select('#book-select','1');
      await wait(()=>TAUI.state.sel.book===1 && document.querySelector('[data-ab-toggle]')?.getAttribute('aria-expanded')==='false','other book');
      await poll(()=>pending.every(r=>r.res.destroyed),'switching works cancels both streams');
      await click('[data-ab-toggle]');await input('[data-ab-input]','只属于上一份库');
      await run(async()=>{
        // Different libraries may reuse the same local work numbers.
        const fresh=TAStore.emptyLibrary();
        fresh.worldBooks=[{id:1,name:'新库',entries:[]}];
        await TAUI.commitLibrary(TAStore.verify(fresh),[],true);TAUI.renderStage();
      });
      assert.ok(await run(()=>document.querySelector('[data-ab-panel]').hidden &&
        !document.querySelector('[data-ab-input]').value),'a replacement library cannot inherit the previous baseline');
    }
    console.log('A/B '+page+': local trigger diff, token change, exact same input, concurrent streaming, status, responsive layout and refresh passed.');
  }

  async function storyWhileStreaming(){
    await open('lore');await setupModel();
    await run(async()=>{
      const lib=TAStore.emptyLibrary(),spec={title:'航程',theme:'minimal',tagName:'status',
        fields:[{type:'meter',label:'信任',min:0,max:100,value:10,stepLimit:2}]};
      const greeting='出海。\n'+TAStatusBuilder.compileStatusBar(spec).greetingBlock;
      lib.characters=[{...TACharacterEditor.create(),id:0,name:'海遥',embeddedBookId:'0',
        first_mes:'',alternate_greetings:[greeting],statusBar:{version:1,spec}}];
      lib.worldBooks=[{id:0,name:'港口',entries:[{...TAWorldEditor.createEntry(),id:0,
        stUid:0,comment:'船期',content:'停航。',constant:true,enabled:true}]},{id:1,name:'别卷',entries:[]}];
      await TAUI.commitLibrary(TAStore.verify(lib),[],true);
      Object.assign(TAUI.state.sel,{character:0,book:0,entry:0});TAUI.renderStage();
    });
    await click('[data-ab-toggle]');await input('[data-ab-input]','现在可以出发吗？');
    async function startPair(){
      const start=requests.length;
      await click('[data-ab-run]');const pair=await receive(start,2);
      for(const item of pair){
        assert.match(item.body.messages.find(m=>m.role==='assistant').content,/信任 .*10\/100/);
        stream(item,'等风来。');
      }
      await wait(()=>['a','b'].every(k=>document.querySelector('[data-ab-reply='+k+']')?.textContent.includes('等风来。')),'both replies started');
      return pair;
    }
    const old=await startPair(),hasRule=item=>JSON.stringify(item.body.messages).includes('停航。');
    assert.ok(old.every(hasRule));
    await run(()=>{TAUI.state.lib.worldBooks[1].name='无关改动';TAUI.markDirty('worldBooks',1);});
    await click('[data-story-edit]');await input('[data-story-reveal]','出示车票');await input('[data-story-alternative]','保留票据');
    assert.ok(old.every(item=>!item.res.destroyed),'editing an unrelated book or an unsaved story draft must leave both streams running');
    await click('[data-story-save]');
    await wait(()=>!!TAUI.state.lib.worldBooks[0].entries[0].stExtensions?.quilvori_story,'story rule saved');
    assert.ok(await run(async()=>{await TAUI.flush();return !!(await TALibraryDB.workingState(true)).library.worldBooks[0].entries[0].stExtensions.quilvori_story;}));
    await poll(()=>old.every(item=>item.res.destroyed),'B07: a committed story condition cancels both live HTTP streams');
    await available('[data-ab-run]');
    assert.equal(await text('[data-ab-notice]'),await run(()=>TAUI.t('请重新对比以查看最新改稿。')));
    const fresh=await startPair(),a=fresh.find(hasRule),b=fresh.find(item=>!hasRule(item));
    assert.ok(a && b,'only the saved current side obeys the new story condition');
    const end=n=>'\n<status>\n信任 [0..100]: '+n+'/100\n</status>';
    stream(b,end(30),true);stream(a,end(10),true);
    await wait(()=>!!document.querySelector('[data-ab-warnings=b]'),'A/B status analysis');
    assert.deepEqual(await run(()=>['a','b'].map(k=>Array.from(
      document.querySelectorAll('[data-ab-warnings='+k+'] [data-ab-warning]'),el=>el.dataset.abWarning))),
      [['no_change'],['step_exceeded']],'B08: compare the latest reply on each side against its sent alternative greeting');
    const pending=await startPair();
    await click('[data-story-edit]');await click('[data-story-remove]');
    await wait(()=>!!document.querySelector('#modal-root [data-act=remove]'),'confirm story removal');
    await click('#modal-root [data-act=remove]');
    await poll(()=>pending.every(item=>item.res.destroyed),'B07: removing the condition also cancels the pair');
    await saved();
    console.log('B07/B08: a persisted story gate invalidated both live streams, and step/unchanged warnings used the actual fallback greeting.');
  }

  async function clearCanon(){
    await open('check');
    await run(async()=>{
      const lib=TAStore.emptyLibrary();
      lib.characters=[{...TACharacterEditor.create(),id:0,name:'守夜人',description:'旧称是船长。'}];
      await TAUI.commitLibrary(TAStore.verify(lib),[],true);
      TAUI.state.sel.character=0;TAUI.renderStage();
    });
    await click('#check-canon-tab');await select('#canon-kind','rename');
    await input('#canon-find','旧称');await input('#canon-replace','海潮');await click('#canon-add');await click('#canon-scan');
    await click('#canon-select-all');await available('#canon-apply');await click('#canon-apply');
    await wait(()=>sessionStorage.getItem('quilvori.canon-lint.undo.v1')?.includes('海潮是船长。'),'persisted canon undo');
    await saved();
    assert.deepEqual(await run(async()=>{
      TAUI.go('home');
      await TAUI.commitLibrary(TAStore.emptyLibrary(),[],true);
      return [(await TALibraryDB.workingState(true)).library.characters.length,
        sessionStorage.getItem('quilvori.canon-lint.undo.v1')];
    }),[0,null],'no old text remains, even before reopening the check tab');
  }

  try{
    await seed();await references();await canon();await outline();
    await compare('characters');await compare('lore');await storyWhileStreaming();await clearCanon();
    assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
    console.log('Ensemble studio: no external requests or console errors. Reduced motion:',
      await run(()=>matchMedia('(prefers-reduced-motion:reduce)').matches));
  }catch(error){
    const state=await run(()=>({page:TAUI.state.route,save:TAUI.state.save,
      notice:document.querySelector('#ai-status,[data-ab-notice],#check-canon-panel [role=status]')?.textContent,
      toast:document.querySelector('#toast')?.innerText})).catch(()=>null);
    console.error({state,errors,external,requests:requests.length});
    throw error;
  }finally{
    if(api.isAttached())api.detach();
    server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
  }
});
