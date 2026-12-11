'use strict';
const assert=require('node:assert/strict');
const suite=require('./desktop-fixture.cjs');
const {poll}=require('./desktop-readiness.cjs');

suite('authoring-preview',async({win,open,run,click,input,wait})=>{
  const csp=[],requests=[];
  win.webContents.on('console-message',({level,message})=>{
    if (level==='error' && /content security policy/i.test(message)) csp.push(message);
  });
  win.webContents.session.webRequest.onBeforeRequest((request,done)=>{
    const remote=/^https?:/.test(request.url);
    if (remote) requests.push(request.url);
    done({cancel:remote});
  });
  const choose=(selector,value)=>run((s,v)=>{
    const el=document.querySelector(s);el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}));
  },selector,value);
  const text=selector=>run(s=>document.querySelector(s).textContent,selector);
  async function frameWith(selector,expected) {
    await wait(()=>!!document.querySelector('iframe.status-preview-frame'),'preview frame mounted');
    assert.deepEqual(await run(()=>{
      const f=document.querySelector('iframe.status-preview-frame');
      return [f.getAttribute('sandbox'),f.getAttribute('referrerpolicy')];
    }),['','no-referrer']);
    // Read the actual Chromium DOM without injecting JavaScript into a scriptless frame.
    const api=win.webContents.debugger;api.attach('1.3');
    try {
      await poll(async()=>{
        const frame=win.webContents.mainFrame.frames.find(f=>f.url==='about:srcdoc');
        if (!frame) return false;
        assert.equal(frame.origin,'null');
        const {root}=await api.sendCommand('DOM.getDocument');
        const {nodeId}=await api.sendCommand('DOM.querySelector',{nodeId:root.nodeId,selector:'iframe.status-preview-frame'});
        if (!nodeId) return false;
        const {node}=await api.sendCommand('DOM.describeNode',{nodeId,depth:1,pierce:true});
        let session, documentId=node.contentDocument?.backendNodeId;
        try {
          if (!documentId) {
            const {targetInfos}=await api.sendCommand('Target.getTargets');
            const target=targetInfos.find(info=>info.type==='iframe' && info.targetId===node.frameId);
            if (!target) return false;
            session=(await api.sendCommand('Target.attachToTarget',{targetId:target.targetId,flatten:true})).sessionId;
            documentId=(await api.sendCommand('DOM.getDocument',{},session)).root.backendNodeId;
          }
          const {outerHTML}=await api.sendCommand('DOM.getOuterHTML',{backendNodeId:documentId},session);
          assert.doesNotMatch(outerHTML,/<script\b|\sonerror=|<img[^>]*src="https?:|data-script-executed=/i);
          return outerHTML.includes('<'+selector+'>'+expected+'</'+selector+'>');
        } finally { if (session) await api.sendCommand('Target.detachFromTarget',{sessionId:session}); }
      },'rendered '+expected);
    } finally { api.detach(); }
  }
  const primary='{{char}} greets {{user}} · {{chra}}', alt='{{user}} · {{persona}} · SIGNAL\n'+
    '<script>window.pwn=1;document.documentElement.dataset.scriptExecuted=1</script>'+
    '<img src="https://example.invalid/p.png" onerror="window.pwn=1">'+
    '<style>@import "https://example.invalid/card.css";details{display:grid;background:url(https://example.invalid/bg.png)}</style>';
  await open('index');
  await run(async(first,alternate)=>{
    const lib=TAStore.emptyLibrary();
    lib.characters=[{...TACharacterEditor.create(),id:0,name:'Iris',description:'Card {{chra}}',first_mes:first,
      alternate_greetings:[alternate],embeddedBookId:'0',stMetadata:{extensions:{regex_scripts:[
        {findRegex:'<summary>Dock</summary>',replaceString:'<summary>Dock light</summary>',placement:[2],markdownOnly:true},
      ]}}}];
    lib.personas=[{...TAPersonas.create('default-user',()=> 'p'),id:0,name:'设置',description:'the pilot'}];
    lib.worldBooks=[{id:0,name:'Harbor',entries:[
      {id:0,comment:'Tide',constant:true,enabled:true,position:'before_char',content:'{{char}} / {{user}} / {{getvar::tide}}'},
      {id:1,comment:'Excluded',enabled:false,position:'after_char',content:'{{neverIncludeThis}}'}]}];
    const rx={id:'signal',scriptName:'Signal',findRegex:'SIGNAL',replaceString:'<details open><summary>Dock</summary></details>',
      placement:[2],trimStrings:[],disabled:false};
    lib.regexScripts=[rx,{...rx,id:'off',disabled:true,findRegex:'Dock',replaceString:'Disabled'},
      {...rx,id:'input',placement:[1],findRegex:'Dock',replaceString:'Input only'}];
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);
    TAI18n.save({lang:'en'});TAUI.go('characters');
    const original=TARegexRunner.createRunner;
    TARegexRunner.createRunner=()=>{
      const worker=original();
      return {cancel(){worker.cancel();},async run(pattern,samples,replacement){
        const result=await worker.run(pattern,samples,replacement);
        if (samples[0].includes('Earlier sample')) await new Promise(resolve=>{window.releaseEarlier=resolve;});
        return result;
      }};
    };
  },primary,alt);
  await click('[data-act=view-edit]');
  await click('[data-authoring-editor=card] > summary');
  await wait(()=>document.querySelector('[data-macro-issue=unknown]')?.textContent.includes('{{char}}'),'card typo suggestion');
  assert.equal(await text('#prev-mes'),primary);
  await choose('[data-authoring-persona]','0');
  assert.match(await text('[data-authoring-text]'),/Iris greets 设置/);
  await choose('[data-authoring-greeting]','1');
  await wait(()=>document.querySelector('[data-authoring-text]').textContent.includes('设置 · the pilot'),'alternate with numeric persona');
  assert.equal(await text('[data-authoring-diagnostics]'),'No macro issues found.');
  await click('[data-authoring-regex]');
  await wait(()=>document.querySelector('[data-authoring-text]').textContent.includes('<summary>Dock light</summary>'),'global and card-scoped workers');
  await choose('[data-authoring-mode]','status');await frameWith('summary','Dock light');
  assert.equal(await run(()=>window.pwn),undefined);
  assert.deepEqual(await run(()=>[TAUI.state.lib.characters[0].first_mes,TAUI.state.lib.characters[0].alternate_greetings[0]]),[primary,alt]);
  await choose('[data-authoring-mode]','text');
  await input('[data-greet="0"]','Earlier sample SIGNAL');
  await wait(()=>typeof window.releaseEarlier==='function','delayed previous result');
  await input('[data-greet="0"]','Later sample SIGNAL');
  await wait(()=>document.querySelector('[data-authoring-text]').textContent.includes('Later sample <details'),'new worker result');
  await run(async()=>{window.releaseEarlier();await new Promise(requestAnimationFrame);});
  assert.match(await text('[data-authoring-text]'),/^Later sample <details/);
  await open('lore');await click('.entry[data-id="0"]');
  await click('[data-authoring-editor=world] > summary');await choose('[data-authoring-persona]','0');
  await wait(()=>document.querySelector('[data-macro-issue=uninitialized]')?.textContent.includes('tide'),'world entry diagnosis');
  assert.equal(await text('[data-authoring-text]'),'Iris / 设置 / ');
  assert.equal(await run(()=>document.querySelector('[data-authoring-card]').value),'0');
  await choose('[data-authoring-card]','');assert.match(await text('[data-authoring-text]'),/^Character/);
  const original='{{char}} / {{user}} / {{getvar::tide}}';
  assert.equal(await run(()=>TAUI.state.lib.worldBooks[0].entries[0].content),original);
  await input('#lore-editor [data-field=content]','{{setvar::tide::2}}{{getvar::tide}}');
  assert.equal(await text('[data-authoring-text]'),'2');
  await input('#lore-editor [data-field=content]',original);await run(()=>TAUI.flush());

  await open('regex');await input('#lab','SIGNAL');await click('#run-rx');
  await wait(()=>document.querySelector('#lab-out').textContent.includes('<summary>Dock</summary>'),'existing text trial');
  await choose('[data-authoring-mode]','status');await frameWith('summary','Dock');
  await input('[data-field=replaceString]','<strong>New $&</strong>');await frameWith('strong','New SIGNAL');
  await input('#lab','<em>No match</em>');await frameWith('em','No match');
  await choose('[data-authoring-mode]','text');
  assert.equal(await run(()=>document.querySelector('#lab-out').hidden),false);
  assert.match(await text('#lab-out'),/<em>No match<\/em>/);

  await open('studio');await click('[data-mode=context]');
  await choose('[data-assembler-pick=card]','0');
  await click('[data-assembler-macro-issues] > summary');
  await wait(()=>document.querySelector('[data-assembler-macro-issues]')?.textContent.includes('{{chra}}'),'included card diagnostic');
  const report=await text('[data-assembler-macro-issues]');
  assert.match(report,/Tide/);assert.match(report,/tide/);assert.doesNotMatch(report,/neverIncludeThis|Excluded/);
  const totals=await text('.assembler-metrics strong');
  await run(()=>{window.authoringCopy='';TAUI.copyText=value=>{window.authoringCopy=value;};});
  await click('[data-assembler-copy]');const before=await run(()=>authoringCopy);
  assert.match(before,/\{\{chra\}\}/);assert.match(before,/\{\{getvar::tide\}\}/);
  await click('[data-assembler-macro-issues] > summary');await click('[data-assembler-copy]');
  assert.equal(await text('.assembler-metrics strong'),totals);assert.equal(await run(()=>authoringCopy),before);
  await choose('[data-assembler-pick=card]','');await choose('[data-assembler-pick=book]','');
  assert.equal(await run(()=>document.querySelector('[data-assembler-macro-issues]').hidden),true);
  assert.deepEqual(requests,[]);assert.deepEqual(csp,[]);
  console.log('Card, world, regex and assembler previews passed with 0 external requests and 0 CSP errors.');
});
