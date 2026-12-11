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
    const remote=/^(?:https?|wss?|ftp):/.test(request.url);
    if (remote) requests.push(request.url);
    done({cancel:remote});
  });
  const choose=(selector,value)=>run((s,v)=>{
    const el=document.querySelector(s);el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}));
  },selector,value);
  const text=selector=>run(s=>document.querySelector(s).textContent,selector);
  const frameWith=(selector,expected)=>frameContains(['<'+selector+'>'+expected+'</'+selector+'>']);
  async function frameContains(fragments) {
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
          return fragments.every(fragment=>outerHTML.includes(fragment));
        } finally { if (session) await api.sendCommand('Target.detachFromTarget',{sessionId:session}); }
      },'rendered '+fragments.join(', '));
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
      post_history_instructions:'Keep this direction.  \n',system_prompt:'Keep this system prompt.',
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
  await run(()=>TAUI.flush());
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
  await open('regex');
  assert.ok(await run(()=>!!document.querySelector('#new-rx') && !document.querySelector('[data-status-builder]')));
  await click('[data-sb-launch]');await click('[data-sb-back]');
  assert.ok(await run(()=>!!document.querySelector('#new-rx')));
  await win.loadFile(require('node:path').join(__dirname,'..','regex.html'),{query:{tool:'status-builder',card:'0'}});
  await wait(()=>document.querySelector('[data-sb-card]')?.value==='0','standalone query selects numeric card zero');
  await click('[data-sb-back]');
  await run(()=>TAUI.openAddress('characters.html#0'));
  const originalCard=await run(()=>structuredClone(TAStore.byId(TAUI.state.lib.characters,'0')));
  const oldScripts=await run(()=>structuredClone(TAUI.state.lib.regexScripts));
  assert.equal(await run(()=>document.querySelector('[data-sb-card-link]').getAttribute('href')),'regex.html?tool=status-builder&card=0');
  await click('[data-sb-card-link]');
  assert.deepEqual(await run(()=>[document.querySelector('[data-sb-card]').value,document.querySelector('[data-sb-apply]').disabled,
    ...Array.from(document.querySelectorAll('[data-sb-choice]'),node=>node.checked)]),['0',true,false,false,false]);

  await click('[data-sb-preset=mystery]');await frameContains(['class="qv-status qv-status-parchment"','<progress value="35" max="100"']);
  await click('[data-sb-preset=rpg]');await choose('[data-sb-theme]','minimal');
  await input('[data-sb-title]','Travel log $1');await input('[data-sb-tag]',' 00!Quest-log');
  const row=(index,key)=>'[data-sb-row="'+index+'"] [data-sb-field="'+key+'"]';
  await input(row(1,'min'),'10');await input(row(1,'max'),'150');await input(row(1,'value'),'75');
  await choose('[data-sb-kind]','note');await click('[data-sb-add]');
  await input(row(6,'label'),'Dock note');await input(row(6,'value'),'Literal $1 $& $$ and <angle>');
  await click('[data-sb-row="6"] [data-sb-move=up]');
  assert.equal(await run(()=>document.querySelector('[data-sb-row="5"] [data-sb-field=label]').value),'Dock note');
  await click('[data-sb-row="5"] [data-sb-move=down]');
  await choose('[data-sb-kind]','badge');await click('[data-sb-add]');await click('[data-sb-row="7"] [data-sb-move=remove]');
  assert.equal(await run(()=>document.querySelectorAll('[data-sb-row]').length),7);
  const rendered=['class="qv-status qv-status-minimal"','<code>Travel log $1</code>','<progress value="75" max="150"',
    '<span>75/150</span>','<details><summary><code>Inventory</code></summary>','<code>Dock note</code>',
    '<code>Literal $1 $&amp; $$ and &lt;angle&gt;</code>'];
  await frameContains(rendered);

  win.setSize(590,850);
  await wait(()=>{
    const editor=document.querySelector('.sb-editor'),out=document.querySelector('.sb-output'),panel=document.querySelector('[data-status-builder]');
    return out.getBoundingClientRect().top>=editor.getBoundingClientRect().bottom && panel.scrollWidth<=panel.clientWidth+1;
  },'builder columns stack within a narrow window');
  win.setSize(1280,900);
  await run(()=>{TAUI.copyText=async value=>{window.builderCopied=value;};});
  const copied={};
  for (const key of ['promptRule','greetingBlock','findRegex','replaceString']) {
    const selector='[data-sb-source="'+key+'"]';
    await run(s=>document.querySelector(s).closest('details').querySelector('summary').click(),selector);
    await click('[data-sb-copy="'+key+'"]');copied[key]=await run(()=>window.builderCopied);
    assert.equal(copied[key],await text(selector));
  }
  assert.match(copied.greetingBlock,/^<quest-log>\n/);
  assert.equal(await run(()=>TAUI.state.lib.regexScripts.length),oldScripts.length);
  assert.deepEqual(await run(()=>TAStore.byId(TAUI.state.lib.characters,0)),originalCard);

  for (const choice of ['rule','greeting','script']) await click('[data-sb-choice="'+choice+'"]');
  const priorVersions=await run(()=>TAHistory.inventory('characters',0).then(history=>history.rows.length));
  await run(async()=>{
    const database=TALibraryDB.database;
    try {
      TALibraryDB.database=()=>null;
      await document.querySelector('[data-sb-apply]').onclick();
    } finally { TALibraryDB.database=database; }
  });
  assert.deepEqual(await run(()=>TAStore.byId(TAUI.state.lib.characters,0)),originalCard);
  assert.deepEqual(await run(()=>TAUI.state.lib.regexScripts),oldScripts);
  assert.equal(await run(()=>TAHistory.inventory('characters',0).then(history=>history.rows.length)),priorVersions);
  await click('[data-sb-apply]');
  await wait(()=>TAUI.state.lib.regexScripts[0].scriptName==='Travel log $1','card and regex saved together');
  const added=await run(()=>structuredClone(TAUI.state.lib.regexScripts[0]));
  assert.equal(added.findRegex,copied.findRegex);assert.equal(added.replaceString,copied.replaceString);
  const applied=await run(()=>TAStore.byId(TAUI.state.lib.characters,'0'));
  assert.deepEqual(applied,{...originalCard,updatedAt:applied.updatedAt,
    first_mes:originalCard.first_mes+'\n\n'+copied.greetingBlock,
    post_history_instructions:originalCard.post_history_instructions+'\n\n'+copied.promptRule});
  assert.deepEqual(await run(()=>TAUI.state.lib.regexScripts.slice(1)),oldScripts);
  const snapshot=await run(async()=>(await TAHistory.list('characters',0))[0]);
  assert.equal(snapshot.reason,'应用状态栏前');assert.deepEqual(snapshot.value,originalCard);
  assert.deepEqual(snapshot.operationChanges.map(change=>change.path).sort(),['first_mes','post_history_instructions']);
  const workerMs=await run(async(sample)=>{
    const script=TAUI.state.lib.regexScripts[0],runner=TARegexRunner.createRunner();
    const start=performance.now();
    const [result]=await runner.run(script.findRegex,[sample],script.replaceString);
    if (!result.ok || result.matches.length || result.replaced!==sample) throw Error('Unclosed block was not preserved');
    return Math.round(performance.now()-start);
  },copied.greetingBlock.replace('</quest-log>','x'.repeat(90000)));
  console.log('Builder worker rejected a 90k-character incomplete block in '+workerMs+' ms (including worker startup).');
  await click('[data-sb-open]');
  assert.equal(await run(()=>document.querySelector('#rx-body [data-field=scriptName]').value),'Travel log $1');
  assert.equal(await run(()=>TAUI.state.sel.regex),added.id);
  await open('characters');await click('[data-act=view-edit]');await click('[data-authoring-editor=card] > summary');
  await click('[data-authoring-regex]');await choose('[data-authoring-mode]','status');await frameContains(rendered);
  await click('.revision-panel > summary');
  await wait(()=>!!document.querySelector('.revision-panel [data-restore]:not(:disabled)'),'original card can be restored');
  await click('.revision-panel [data-restore]');await click('#modal-root [data-act=yes]');
  await wait(original=>TAStore.byId(TAUI.state.lib.characters,0).first_mes===original,'original greeting restored',originalCard.first_mes);
  const restored=await run(()=>TAStore.byId(TAUI.state.lib.characters,0));
  assert.deepEqual(restored,{...originalCard,updatedAt:restored.updatedAt});

  await click('[data-sb-card-link]');
  await click('[data-sb-choice=rule]');
  await choose('[data-sb-destination]','system_prompt');
  const systemRule=await text('[data-sb-source=promptRule]');
  await click('[data-sb-apply]');
  await wait(rule=>TAStore.byId(TAUI.state.lib.characters,'0').system_prompt.endsWith(rule),'system prompt appended alone',systemRule);
  const systemOnly=await run(()=>TAStore.byId(TAUI.state.lib.characters,0));
  assert.deepEqual(systemOnly,{...restored,updatedAt:systemOnly.updatedAt,system_prompt:restored.system_prompt+'\n\n'+systemRule});
  assert.equal(await run(()=>TAUI.state.lib.regexScripts.length),oldScripts.length+1);
  await choose('[data-sb-card]','');await input('[data-sb-title]','Separate script');
  await click('[data-sb-save]');await wait(()=>TAUI.state.lib.regexScripts[0].scriptName==='Separate script','standalone script saved');
  await click('[data-sb-undo]');
  await wait(()=>TAUI.state.lib.regexScripts[0].scriptName==='Travel log $1','only the standalone script removed');
  assert.deepEqual(await run(()=>TAUI.state.lib.regexScripts),[added,...oldScripts]);
  assert.deepEqual(await run(()=>TAStore.byId(TAUI.state.lib.characters,0)),systemOnly);
  await click('[data-sb-save]');await wait(()=>TAUI.state.lib.regexScripts[0].scriptName==='Separate script','new script saved again');
  await click('[data-sb-open]');await input('#rx-body [data-field=scriptName]','Edited elsewhere');
  await run(()=>TAUI.flush());await click('[data-sb-launch]');await click('[data-sb-undo]');
  assert.equal(await run(()=>TAUI.state.lib.regexScripts[0].scriptName),'Edited elsewhere');
  assert.ok(await run(()=>[...document.querySelectorAll('.toast-message')].some(node=>node.textContent===TAUI.t('脚本或其引用已变化，请在正则列表中检查。'))));

  assert.deepEqual(requests,[]);assert.deepEqual(csp,[]);
  console.log('Card, world, regex and assembler previews passed with 0 external requests and 0 CSP errors.');
  console.log('Status-Bar Builder: direct and card links, draft, sandbox, clipboard, append, snapshot restore and guarded script undo passed.');
});
