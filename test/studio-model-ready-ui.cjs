'use strict';
const assert = require('node:assert/strict');
const suite = require('./desktop-fixture.cjs');

suite('studio-model-ready', async ({open, run, wait, click, input, win}) => {
  const seedProfiles = () => run(async () => {
    await NIJANModel.ready;
    NIJANModel.save({model:'alpha-writer', baseUrl:'https://alpha.example.invalid/v1', key:'fixture-alpha'});
    NIJANModel.newProfile('Beta');
    NIJANModel.save({model:'beta-writer', baseUrl:'https://beta.example.invalid/v1', key:'fixture-beta', protocol:'chat', contextWindow:64000});
    await NIJANModel.flushCredentials();
  });
  const betaVisible = () => wait(() =>
    document.querySelector('#ai-connection')?.textContent === 'beta-writer' &&
    document.querySelector('#studio-profile')?.selectedOptions[0]?.text === 'Beta' &&
    document.querySelector('#ai-model-details')?.textContent.includes('64000'), 'active Beta connection');

  if (process.env.QUILVORI_TEST_PHASE === 'studio-model-prepare') {
    await open('backup');
    await seedProfiles();
    await open('studio');
    await betaVisible();
    const rejected=await run(()=>{
      const api=NIJANModel,save=api.save,select=api.selectProfile;
      const issue='Fixture configuration write failed';
      const fail=()=>{throw Error(issue);};
      const change=(id,value,type)=>{
        const el=document.getElementById(id);el.value=value;
        el.dispatchEvent(new Event(type,{bubbles:true}));
      };
      const before=api.load(),active=api.profiles().find(row=>row.active).id;
      try{
        api.selectProfile=fail;
        change('studio-profile','default','change');
        const studioRestored=document.getElementById('studio-profile').value===active;
        document.querySelector('[data-shell=settings]').click();
        change('connection-profiles','default','change');
        const settingsRestored=document.getElementById('connection-profiles').value===active;
        api.save=fail;
        const fields=[
          ['set-protocol','responses','change',before.protocol],['model-id','unsaved','input',before.model],
          ['set-key','unsaved','input',before.key],['model-window','84','input',String(before.contextWindow)],
          ['model-idle-minutes','8','change',String(before.idleMinutes)],
        ];
        const restored=fields.map(([id,value,type,expected])=>{
          change(id,value,type);return document.getElementById(id).value===expected;
        });
        return studioRestored && settingsRestored && restored.every(Boolean) &&
          !![...document.querySelectorAll('.toast-error')].find(el=>el.textContent.includes(issue)) &&
          api.load().key===before.key;
      }finally{api.save=save;api.selectProfile=select;}
    });
    assert.ok(rejected,'failed setting writes restore the active connection and displayed values');
    await click('#set-close');
    await wait(()=>!document.querySelector('#modal-root.show'),'settings close after normal writes resume');
    const saving=await run(async()=>{
      const api=NIJANModel,old=api.load(),prefs={...TAI18n.prefs};
      const save=api.save,savePrefs=TAI18n.save,list=api.listModels,ping=api.testMessage;
      const open=()=>document.querySelector('[data-shell=settings]').click();
      const field=id=>document.getElementById(id);
      const edit=(id,value,event='input')=>{const el=field(id);el.value=value;el.dispatchEvent(new Event(event,{bubbles:true}));};
      let modelWrites=0,preferenceWrites=0;
      const requests=[];
      api.save=patch=>{modelWrites++;return save(patch);};
      TAI18n.save=patch=>{preferenceWrites++;return savePrefs(patch);};
      api.listModels=async()=>{requests.push(api.load().baseUrl);return [api.load().model];};
      api.testMessage=async()=>{requests.push(api.load().model);return 'OK';};
      try{
        const version=localStorage.getItem('nijan-model');
        open();await field('set-close').onclick();
        const viewed=[modelWrites,preferenceWrites,version===localStorage.getItem('nijan-model')];
        const stage=field('stage').firstElementChild;
        open();
        for(let i=1;i<=3;i++){
          edit('set-base','https://fixture-'+i+'.invalid');edit('set-temp',(0.7+i/10).toFixed(1));
          edit('set-scale',(1+i*0.05).toFixed(2));edit('set-chars',600+50*i);edit('set-cursor',32+2*i);
        }
        const during=[modelWrites,preferenceWrites];
        await new Promise(ok=>setTimeout(ok,240));
        const idle=[modelWrites,preferenceWrites,api.load().temperature,TAI18n.prefs.replyChars,field('set-cursor-n').textContent];
        edit('set-base','https://flush.invalid');await field('set-connect').onclick();
        edit('model-id','flush-test');await field('set-test').onclick();
        edit('set-chars',950);await field('set-close').onclick();
        const stable=field('stage').firstElementChild===stage;
        open();field('set-teach').click();
        const redrawn=field('stage').firstElementChild!==stage;
        await field('set-close').onclick();await new Promise(ok=>setTimeout(ok,220));
        return {viewed,during,idle,requests,stable,redrawn,counts:[modelWrites,preferenceWrites],chars:TAI18n.prefs.replyChars};
      }finally{
        api.save=save;TAI18n.save=savePrefs;api.listModels=list;api.testMessage=ping;
        save(old);savePrefs(prefs);await api.flushCredentials();
      }
    });
    assert.deepEqual(saving,{viewed:[0,0,true],during:[0,0],idle:[1,1,1,750,'38'],
      requests:['https://flush.invalid','flush-test'],stable:true,redrawn:true,counts:[3,3],chars:950});
    const switched=await run(async()=>{
      const api=NIJANModel,beta=api.profiles().find(row=>row.active).id,original=api.load();
      document.querySelector('[data-shell=settings]').click();
      const edit=(id,value,type)=>{const el=document.getElementById(id);el.value=value;el.dispatchEvent(new Event(type,{bubbles:true}));};
      edit('set-base','https://beta-edited.invalid','input');
      edit('connection-profiles','default','change');
      const other=api.load().baseUrl;
      edit('connection-profiles',beta,'change');
      const edited=document.getElementById('set-base').value;
      await document.getElementById('set-close').onclick();
      api.save(original);await api.flushCredentials();
      return [other,edited];
    });
    assert.deepEqual(switched,['https://alpha.example.invalid/v1','https://beta-edited.invalid']);
    await run(() => localStorage.setItem('nijan-model', '{"broken":'));
    await open('backup');
    await run(async () => {
      await NIJANModel.ready;
      await NIJANModel.rebuildCredentials(NIJANModel.credentialStatus().recoveryToken);
    });
    await seedProfiles();
    console.log('An intact connection is visible on reopening the studio. Two rebuilt profiles are saved for the restart.');
    return;
  }

  // Hold key decryption while the editor opens, then release it after text has been entered.
  function holdDecryption() {
    const original = SubtleCrypto.prototype.decrypt;
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    SubtleCrypto.prototype.decrypt = async function (...args) { await gate; return original.apply(this, args); };
    window.releaseFixtureKeys = () => { SubtleCrypto.prototype.decrypt = original; release(); };
  }
  await win.loadURL('about:blank');
  win.webContents.debugger.attach('1.3');
  try {
    await win.webContents.debugger.sendCommand('Page.enable');
    await win.webContents.debugger.sendCommand('Page.addScriptToEvaluateOnNewDocument', {source:'(' + holdDecryption + ')()'});
    await open('studio');
    assert.ok(await run(() => NIJANModel.credentialStatus().opening && document.querySelector('#studio-profile').disabled));
    await input('#ai-instruction', 'Keep this edit');
    await run(() => {
      window.fixtureEditor = document.activeElement;
      fixtureEditor.setSelectionRange(2, 7);
      window.releaseFixtureKeys();
    });
    await betaVisible();
    assert.ok(await run(() => document.activeElement === window.fixtureEditor && fixtureEditor.value === 'Keep this edit' &&
      fixtureEditor.selectionStart === 2 && fixtureEditor.selectionEnd === 7 && !document.querySelector('#studio-profile').disabled));
  } finally {
    win.webContents.debugger.detach();
  }

  await click('[data-mode=create]');
  await input('#ai-brief', 'Write a harbor scene.');
  await input('#ai-creation-message', 'Discuss the lighthouse.');
  await run(() => {
    window.fetch = async (url, init) => {
      if (url !== 'https://beta.example.invalid/v1/chat/completions' || init.headers.Authorization !== 'Bearer fixture-beta' ||
          JSON.parse(init.body).model !== 'beta-writer') throw Error('Unexpected connection');
      return new Promise(resolve => {
        window.finishFixtureReply = () => resolve(new Response(JSON.stringify({choices:[{message:{
          content:JSON.stringify({reply:'The light stays on.'}),
        }}]}), {headers:{'Content-Type':'application/json'}}));
      });
    };
  });
  await click('#ai-discuss');
  await wait(() => NIJANStudio.running() && !!window.finishFixtureReply, 'pending Beta request');
  await input('#ai-creation-message', 'Next paragraph');
  await run(() => {
    window.fixtureEditor = document.activeElement;
    const original = TAModelKeyCodec.open;
    TAModelKeyCodec.open = async () => { throw Error('Temporarily locked fixture'); };
    window.unlockFixture = () => { TAModelKeyCodec.open = original; };
    window.dispatchEvent(new StorageEvent('storage', {key:'nijan-model'}));
  });
  await wait(() => NIJANModel.credentialStatus().locked && !document.querySelector('#studio-profile').options.length &&
    !!document.querySelector('#ai-model-details').textContent, 'locked connection shown in the studio');
  await run(async () => { window.unlockFixture(); await NIJANModel.retryCredentials(); });
  await betaVisible();
  assert.ok(await run(() => NIJANStudio.running() && document.querySelector('#studio-profile').disabled &&
    document.activeElement === window.fixtureEditor && fixtureEditor.value === 'Next paragraph'));
  await run(() => window.finishFixtureReply());
  await wait(() => !NIJANStudio.running() && document.querySelector('.ai-creation-conversation').textContent.includes('The light stays on.'), 'completed discussion');
  assert.ok(await run(() => !document.querySelector('#studio-profile').disabled && document.querySelector('#ai-creation-message').value === 'Next paragraph'));
  console.log('Cold start and credential retry refresh the active connection, preserve the focused editor and finish the original request.');
});
