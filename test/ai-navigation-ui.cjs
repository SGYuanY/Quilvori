/* A real desktop window against a delayed loopback provider. Run via npm run test:ui. */
const {app,BrowserWindow,session}=require('electron');
const assert=require('node:assert/strict');
const path=require('node:path'),os=require('node:os'),http=require('node:http');
const {once}=require('node:events');
const {waitForWorkbench}=require('./desktop-readiness.cjs');
const root=path.join(__dirname,'..'),profile=process.env.QUILVORI_TEST_PROFILE;
if (!profile || path.dirname(profile)!==os.tmpdir() || !path.basename(profile).startsWith('quilvori-ui-'))throw Error('An isolated UI test profile is required.');
app.setPath('userData',profile);
let win,controller;
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const server=http.createServer(async(req,res)=>{
  res.setHeader('Access-Control-Allow-Origin','*');
  res.setHeader('Access-Control-Allow-Methods','GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers','Content-Type,Authorization');
  res.setHeader('Access-Control-Allow-Private-Network','true');
  if(req.method==='OPTIONS'){res.writeHead(204);return res.end();}
  if(req.url!=='/v1/chat/completions'){res.writeHead(404);return res.end();}
  const chunks=[];for await(const part of req)chunks.push(part);
  const envelope=JSON.parse(Buffer.concat(chunks));
  controller={context:JSON.parse(envelope.messages.at(-1).content),res};
});
const evaluate=(fn,...args)=>win.webContents.executeJavaScript('('+fn.toString()+')(...'+JSON.stringify(args)+')',true);
async function waitFor(predicate,description){
  for(let i=0;i<120;i++){if(await predicate())return;await delay(35);}
  const status=await evaluate(()=>document.querySelector('#ai-status,.organize-status,[data-assist-go] ~ [role=status],#check-progress')?.textContent);
  throw Error(description+' timed out. '+status);
}
const check=(fn,label)=>waitFor(()=>evaluate(fn),label);
const click=selector=>evaluate(q=>{const element=document.querySelector(q);if(!element||element.disabled)throw Error('Disabled or missing '+q);element.click();},selector);
const fill=(selector,value)=>evaluate((q,v)=>{const input=document.querySelector(q);input.value=v;input.dispatchEvent(new Event('input',{bubbles:true}));},selector,value);
const change=(selector,value)=>evaluate((q,v)=>{const input=document.querySelector(q);input.value=v;input.dispatchEvent(new Event('change',{bubbles:true}));},selector,value);
async function navigate(route){await click('[data-nav="'+route+'"]');await waitFor(()=>evaluate(expected=>TAUI.state.route===expected && !!document.querySelector('#stage > *'),route),route);}
async function received(){await waitFor(()=>!!controller,'provider request');const req=controller;controller=null;return req;}
function reply(req,payload,code=200){
  req.res.writeHead(code,{'Content-Type':'application/json'});
  req.res.end(JSON.stringify(code===200?{choices:[{finish_reason:'stop',message:{content:JSON.stringify(payload)}}]}:{error:{message:'fixture failure'}}));
}
async function test(){
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const sandbox=session.fromPartition('persist:navigation-fixture');
  sandbox.webRequest.onBeforeRequest((d,cb)=>cb({cancel:/^https?:/.test(d.url) && new URL(d.url).hostname!=='127.0.0.1'}));
  win=new BrowserWindow({show:false,webPreferences:{session:sandbox,nodeIntegration:false,contextIsolation:true}});
  await win.loadFile(path.join(root,'characters.html'));
  await waitForWorkbench(evaluate,'characters');
  await evaluate(async port=>{
    NIJANModel.save({key:'fixture',baseUrl:'http://127.0.0.1:'+port+'/v1',protocol:'chat',model:'fixture'});
    const lib=TAStore.emptyLibrary();
    const base={tags:[],alternate_greetings:[],expressionAssetIds:[],first_mes:'',mes_example:'',personality:'',scenario:''};
    lib.characters.push({...base,id:'alpha',name:'Alpha',description:'Quiet beyond the ridge.'},{...base,id:'bravo',name:'Bravo',description:'Walks past the market.'});
    lib.worldBooks.push({id:'one',name:'Fixture',entries:[{id:'ridge',comment:'The ridge',content:'Northern slope.',keys:['slope'],secondaryKeys:[],enabled:true,position:'before_char',order:100}]});
    await TAUI.commitLibrary(lib);TAUI.state.cardView='edit';TAUI.state.sel.character='alpha';TAUI.renderStage();
    window.navigationProbe=crypto.randomUUID();
  },server.address().port);
  const documentId=await evaluate(()=>window.navigationProbe);
  await navigate('studio');await click('[data-mode=create]');await fill('#ai-brief','Write the missing archivist.');
  assert.deepEqual(await evaluate(()=>[document.querySelector('#ai-card-pick').value,document.querySelector('#ai-book-pick').value]),['','']);
  await evaluate(()=>document.querySelectorAll('[data-module]').forEach(el=>{el.checked=false;el.dispatchEvent(new Event('change',{bubbles:true}));}));
  assert.ok(await evaluate(()=>document.querySelector('#ai-create').disabled && document.querySelector('#ai-create-adjust').disabled));
  await evaluate(()=>document.querySelector('#ai-create').click());assert.equal(controller,undefined);
  await evaluate(()=>document.querySelectorAll('[data-module]').forEach(el=>{el.checked=el.dataset.module==='character';el.dispatchEvent(new Event('change',{bubbles:true}));}));
  await click('#ai-create');const create=await received();await navigate('home');await navigate('studio');
  assert.deepEqual(create.context.reference,{card:null,book:null});assert.equal(create.context.availableCharacters,undefined);
  assert.ok(await evaluate(()=>document.querySelector('.ai-workbench').dataset.busy==='true'));
  await navigate('lore');reply(create,{character:{name:'Archive Clerk',description:'Collects maps.'}});
  await check(()=>!NIJANStudio.running(),'off-page completion');await navigate('studio');
  assert.match(await evaluate(()=>document.querySelector('.ai-previews').textContent),/Archive Clerk/);
  await fill('#ai-creation-message','Does the atlas work?');await click('#ai-discuss');const discussion=await received();
  assert.deepEqual(discussion.context.reference,{card:null,book:null});assert.equal(discussion.context.availableCharacters,undefined);
  await navigate('quick');reply(discussion,{reply:'Keep the atlas scene.'});
  await check(()=>!NIJANStudio.running(),'discussion');await navigate('studio');
  assert.match(await evaluate(()=>document.querySelector('.ai-creation-conversation').textContent),/Keep the atlas scene/);
  await click('#ai-create-new');await change('#ai-card-pick','alpha');await change('#ai-book-pick','one');
  await evaluate(()=>document.querySelectorAll('[data-module]').forEach(el=>{el.checked=el.dataset.module==='group';el.dispatchEvent(new Event('change',{bubbles:true}));}));
  await evaluate(()=>document.querySelector('.ai-module-choices ~ details').open=true);
  await check(()=>!!document.querySelector('[data-cast-character="bravo"]'),'explicit group cast picker');
  await click('[data-cast-character="bravo"]');await click('#ai-create');const group=await received();
  assert.deepEqual(group.context.availableCharacters,[{id:'alpha',name:'Alpha'},{id:'bravo',name:'Bravo'}]);
  assert.deepEqual([group.context.reference.card.id,group.context.reference.book.id],['alpha','one']);
  assert.doesNotMatch(JSON.stringify(group.context),/Walks past the market/);
  reply(group,{group:{name:'Fixture cast',members:[{characterId:'bravo',talkativeness:.5}]}});
  await check(()=>!NIJANStudio.running() && document.querySelector('.ai-previews').textContent.includes('Fixture cast'),'selected group available for adoption');
  await evaluate(()=>NIJANStudio.openFor({kind:'character',cardId:'alpha',fields:['description']}));
  assert.ok(await evaluate(()=>document.querySelector('[data-mode=pair][aria-selected=true]') &&
    document.querySelector('[data-pair-card]').value==='alpha' && document.querySelector('[data-precise-editor]').open));
  const reviseLabel=await evaluate(()=>document.querySelector('#ai-revise').textContent);
  await evaluate(()=>{
    const send=NIJANModel.runTask;
    NIJANModel.runTask=(...args)=>{
      NIJANModel.runTask=send;
      window.savedOnSend=JSON.parse(sessionStorage.getItem('realmweave-studio.v2')).instruction;
      return send(...args);
    };
  });
  await fill('#ai-instruction','Mention an atlas.');await click('#ai-revise');const revision=await received();
  assert.equal(await evaluate(()=>window.savedOnSend),'Mention an atlas.');
  assert.deepEqual(await evaluate(()=>[document.querySelector('#ai-revise').disabled,document.querySelector('#ai-revise').textContent,
    document.querySelector('#ai-stop').disabled]),[true,reviseLabel,false]);
  await navigate('characters');await evaluate(()=>NIJANStudio.openFor({kind:'character',cardId:'bravo',fields:['description']}));
  reply(revision,{changes:[{target:'character',id:'alpha',fields:{description:'Quiet with an atlas.'}}]});
  await check(()=>!NIJANStudio.running(),'targeted proposal');await navigate('studio');
  assert.equal(await evaluate(()=>document.querySelector('#ai-revise').disabled),false);
  await evaluate(()=>{
    const apply=TAHistory.apply;
    TAHistory.apply=(...args)=>{
      TAHistory.apply=apply;
      window.savedOnApply=JSON.parse(sessionStorage.getItem('realmweave-studio.v2')).instruction;
      return apply(...args);
    };
  });
  await fill('#ai-instruction','Retain the next edit while adopting this one.');
  await evaluate(()=>{const op=[...document.querySelectorAll('[data-plan]')].find(n=>n.textContent.includes('Quiet with an atlas.'));if(!op)throw Error('Expected original target');op.querySelector('[data-apply-one]').click();});
  await check(()=>TAUI.state.lib.characters.find(c=>c.id==='alpha').description==='Quiet with an atlas.','apply original target');
  assert.equal(await evaluate(()=>window.savedOnApply),'Retain the next edit while adopting this one.');
  assert.equal(await evaluate(()=>TAUI.state.lib.characters.find(c=>c.id==='bravo').description),'Walks past the market.');
  // Extensions may still opt into the review toolbar on each editor mount.
  async function mountCardReview(){
    assert.equal(await evaluate(()=>!!document.querySelector('#card-ai,[data-ai=logic]')),false);
    await evaluate(()=>TAWorkEditorTools.mountAiBar(document.querySelector('#stage'),'card'));
  }
  await navigate('characters');await evaluate(()=>{TAUI.state.sel.character='alpha';TAUI.renderStage();});
  await mountCardReview();
  await click('[data-ai=logic]');const toolbarReview=await received();await navigate('home');reply(toolbarReview,{items:[]});
  await check(()=>!TATaskActivity.pending(),'editor review completion');await navigate('characters');
  await mountCardReview();
  assert.ok(await evaluate(()=>document.querySelector('[data-ai-out]').textContent.trim().length>0));
  await click('[data-card-organize]');
  await click('[data-organize-generate]');const org=await received();await click('[data-organize-close]');await navigate('lore');
  reply(org,{moves:[{from:'description',to:'personality',quote:'Quiet with an atlas.',reason:'Describes a habit.'}]});
  await check(()=>!NIJANOrganizePanel.running(),'organize in background');await navigate('characters');await click('[data-card-organize]');
  assert.match(await evaluate(()=>document.querySelector('.organize-preview').textContent),/Quiet with an atlas/);await click('[data-organize-close]');
  await navigate('check');await change('#check-char','alpha');await click('#semantic-check');const review=await received();await change('#check-char','bravo');await navigate('home');
  reply(review,{items:[{severity:'error',kind:'logic',title:'Atlas claim',detail:'Only one statement was supplied.',entry:'Alpha',place:'card.description',evidence:['Quiet with an atlas.']}]});
  await check(()=>!TATaskActivity.pending() && TAUI.state.lib.settings.aiReviews?.at(-1)?.items[0]?.severity==='warn','single-passage report saved as needing confirmation');
  await navigate('check');assert.equal(await evaluate(()=>document.querySelector('#model-check .ai-review')!==null),false);
  await change('#check-char','alpha');assert.ok(await evaluate(()=>!!document.querySelector('#model-check .ai-review')));
  const grades=await evaluate(()=>{
    const report=TAUI.state.lib.settings.aiReviews.at(-1), original=TAUI.downloadJson;
    report.items[0].severity='error'; // A report saved by v0.2.0, with the same single quotation.
    let exported;
    TAUI.downloadJson=(_name,data)=>{exported=data.aiReview.items[0].severity;};
    try { document.querySelector('#export-check').click(); } finally { TAUI.downloadJson=original; }
    return [exported,document.querySelector('#model-check .review-heading .tag').textContent,TAUI.t('需要确认')];
  });
  assert.equal(grades[0],'warn');assert.equal(grades[1],grades[2]);
  await navigate('regex');await fill('[data-assist]','Use abc as a sample.');await click('[data-assist-go]');const rx=await received();
  await navigate('home');reply(rx,{regex:{scriptName:'Paused regex',findRegex:'abc',replaceString:'red'}});
  await check(()=>!TATaskActivity.pending(),'auxiliary draft');await navigate('regex');
  assert.match(await evaluate(()=>document.querySelector('[data-assist-preview]').textContent),/Paused regex/);
  assert.equal(await evaluate(()=>TAUI.state.lib.regexScripts.length),0);
  await click('[data-assist-go]');const canceled=await received();await navigate('home');await navigate('regex');await click('[data-cancel-task]');
  reply(canceled,{regex:{scriptName:'Discarded',findRegex:'.',replaceString:'bad'}});await delay(120);
  assert.ok(!await evaluate(()=>document.querySelector('[data-assist-preview]').textContent.includes('Discarded')));
  await click('[data-assist-go]');const error=await received();await navigate('home');reply(error,{},503);
  await check(()=>!TATaskActivity.pending(),'error return');await navigate('regex');assert.match(await evaluate(()=>document.querySelector('.ai-assist .model-progress').textContent),/503/);
  const routeBefore=await evaluate(()=>location.href);
  await evaluate(()=>TASearch.open({kind:'entry',parentId:'one',id:'ridge',field:'content'}));await check(()=>document.activeElement.dataset.field==='content','field jump');
  const link=await evaluate(()=>location.href);await evaluate(()=>history.back());await check(()=>TAUI.state.route==='regex','history back');
  assert.equal(await evaluate(()=>location.href),routeBefore);await evaluate(()=>history.forward());await check(()=>TAUI.state.route==='lore' && TAUI.state.sel.entry==='ridge','history forward');
  assert.equal(await evaluate(()=>window.navigationProbe),documentId);
  await win.loadURL(link);
  await waitForWorkbench(evaluate,'lore');
  await check(()=>document.activeElement.dataset.field==='content'&&TAUI.state.sel.entry==='ridge','reopened shareable field address');
  await evaluate(async()=>{
    const lib=structuredClone(TAUI.state.lib);
    lib.worldBooks[0].entries.push({id:0,comment:'Selection test',content:'before OLD after',keys:[],secondaryKeys:[],enabled:true});
    await TAUI.commitLibrary(lib);NIJANStudio.openFor({kind:'world',bookId:'one',entryId:0});
  });
  await evaluate(()=>{const field=document.querySelector('#ai-original');field.focus();field.setSelectionRange(7,10);});
  await click('#ai-use-selection');
  for(const [previous,next] of [['OLD','LONGER'],['LONGER','FINAL']]){
    await fill('#ai-instruction','Replace the selected word with '+next);await click('#ai-revise');const nextEdit=await received();
    assert.equal(nextEdit.context.selection.text,previous);
    reply(nextEdit,{changes:[{target:'entry',id:0,fields:{content:'before '+next+' after'}}]});
    await check(()=>!NIJANStudio.running(),'selection draft');assert.doesNotMatch(await evaluate(()=>document.querySelector('#ai-status').textContent),/[\u3400-\u9fff]/u);
    await evaluate(word=>[...document.querySelectorAll('[data-plan]')].find(p=>p.textContent.includes('before '+word+' after')).querySelector('[data-apply-one]').click(),next);
    await waitFor(()=>evaluate(word=>NIJANStudio.editContext('next').selection?.text===word,next),'updated zero selection');
    assert.doesNotMatch(await evaluate(()=>document.querySelector('#ai-status').textContent),/[\u3400-\u9fff]/u);
  }
  await click('#ai-undo');await check(()=>NIJANStudio.editContext('next').selection?.text==='LONGER','undo tracked numeric-zero selection');
  await fill('#ai-instruction','Revise this selection again.');await click('#ai-revise');const outside=await received();
  reply(outside,{changes:[{target:'entry',id:0,fields:{content:'Changed outside the selected text.'}}]});
  await check(()=>!NIJANStudio.running(),'out of bounds suggestion');
  const localized=await evaluate(()=>{
    const message='模型修改了选区外的原文，建议未写入。',rows=[];
    for(const lang of ['zh','en','ja','ru','ko','th']){
      TAI18n.save({lang});TAUI.renderStage();rows.push([lang,document.querySelector('#ai-status').textContent,TAUI.t(message)]);
    }
    TAI18n.save({lang:'en'});TAUI.renderStage();return rows;
  });
  assert.equal(new Set(localized.map(row=>row[1])).size,6);
  for(const [lang,shown,expected] of localized)assert.equal(shown,expected,lang);
  assert.equal(await evaluate(()=>TAUI.state.lib.worldBooks[0].entries.find(e=>e.id===0).content),'before LONGER after');
  for(const [id,alias] of [[0,'0'],['0',0]]){
    await evaluate(async id=>{
      const lib=TAStore.emptyLibrary();
      lib.worldBooks=[{id,name:'Port',entries:[{...TAWorldEditor.createEntry(),id,stUid:0,comment:'Dock',keys:['boat'],
        content:'The dock is at the harbor.',category:'other'}]}];
      await TAUI.commitLibrary(TAStore.verify(lib),[],true);
      TAUI.state.sel.book=id;TAUI.state.sel.entry=id;TAUI.go('lore');TAUI.renderStage();
    },id);
    await click('#lore-ai-organize');
    const row={id:alias,category:'location',activation:'keep',reason:'A place',evidence:'at the harbor.'};
    await click('[data-organize-generate]');const duplicate=await received();
    assert.equal(duplicate.context.book.entries[0].id,id);
    reply(duplicate,{entries:[row,{...row,id}]});
    await check(()=>!NIJANOrganizePanel.running(),'duplicate review');
    assert.ok(await evaluate(()=>document.querySelector('[data-organize-apply]').disabled && !document.querySelector('[data-organize-choice]')));
    await click('[data-organize-generate]');reply(await received(),{entries:[row]});
    await check(()=>!NIJANOrganizePanel.running(),'mixed ID review');
    assert.equal(await evaluate(()=>document.querySelectorAll('[data-organize-choice]:checked').length),1);
    await click('[data-organize-choice]');assert.ok(await evaluate(()=>document.querySelector('[data-organize-apply]').disabled));
    await click('[data-organize-choice]');await click('[data-organize-apply]');
    await check(()=>!!document.querySelector('[data-organize-undo]:enabled'),'organize applied');
    assert.deepEqual(await evaluate(async()=>{
      const [book]=(await TALibraryDB.workingState(true)).library.worldBooks;
      return [book.id,book.entries[0].id,book.entries[0].category,book.entries[0].content];
    }),[id,id,'location','The dock is at the harbor.']);
    await click('[data-organize-undo]');await check(()=>TAUI.state.lib.worldBooks[0].entries[0].category==='other','organize undo');
    await click('[data-organize-close]');
  }
  console.log('AI creation, discussion, edits, organizing, reviews and page requests survive navigation; cancellation, errors, field links and browser history verified.');
}
app.whenReady().then(test).then(()=>finish(0),e=>{console.error(e);finish(1);});
function finish(code){if(win&&!win.isDestroyed())win.destroy();server.closeAllConnections?.();server.close();app.exit(code);}
