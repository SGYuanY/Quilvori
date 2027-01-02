import assert from 'node:assert/strict';
import test from 'node:test';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {client,debugPort,until} from '../scripts/smoke-chromium.mjs';

// Use the shipped entry pages, IndexedDB and DOM in a throwaway Chrome profile.
// The search and greeting suites share this fixture, not the user's browser.
export async function withWorkbench(page,exercise){
  const chrome=process.env.CHROME_BIN || (process.platform==='win32'
    ?path.join(process.env.ProgramFiles,'Google','Chrome','Application','chrome.exe')
    :process.platform==='darwin'?'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome':'google-chrome');
  const url=new URL('../'+page+'.html',import.meta.url).href;
  const port=await debugPort();
  const profile=await mkdtemp(path.join(os.tmpdir(),'quilvori-p12-'));
  let browser,tab;
  try{
    browser=spawn(chrome,['--headless=new','--disable-background-networking','--disable-gpu','--no-first-run',
      '--no-default-browser-check','--remote-debugging-port='+port,'--user-data-dir='+profile,url],
      {windowsHide:true,stdio:'ignore'});
    let error;
    browser.on('error',cause=>{error=cause;});
    const target=await until(async()=>{
      if(error)throw error;
      if(browser.exitCode!==null)throw Error('Chrome exited with '+browser.exitCode);
      const res=await fetch('http://127.0.0.1:'+port+'/json/list').catch(()=>null);
      return res?.ok && (await res.json()).find(t=>t.url.startsWith(url));
    },page);
    tab=await client(target.webSocketDebuggerUrl);
    const run=tab.evaluate;
    await until(()=>run(()=>!!window.TAUI?.state.lib && !!document.querySelector('#stage > *')),'workbench');
    await run(()=>{
      TAI18n.save({lang:'zh',bootAnimation:'off'});TAWorkspace.dismissBootSplash();
      window.q=selector=>document.querySelector(selector);
      window.click=selector=>{
        const node=q(selector);
        if(!node || node.matches(':disabled') || node.closest('[inert]'))throw Error('Unavailable '+selector);
        node.click();
      };
      window.edit=(selector,value)=>{
        const node=q(selector);node.value=value;
        node.dispatchEvent(new Event(node.matches('select')?'change':'input',{bubbles:true}));
      };
      window.settle=()=>new Promise(resolve=>setTimeout(resolve,0));
    });
    await exercise(run);
    assert.deepEqual(tab.exceptions,[]);
  }finally{
    if(tab){await tab.send('Browser.close').catch(()=>{});tab.socket.close();}
    if(browser?.pid && browser.exitCode===null && browser.signalCode===null){
      const closed=once(browser,'exit');browser.kill();await closed;
    }
    await rm(profile,{recursive:true,force:true,maxRetries:10,retryDelay:150});
  }
}

if(process.argv[1]===fileURLToPath(import.meta.url))test('native drafts follow their library and protect real navigation',async t=>{
  await withWorkbench('prompts',async run=>{
    await run(async()=>{
      const lib=TAStore.emptyLibrary();
      lib.chatPresets=[0,'00'].map(id=>({...TAChatPresets.createDefaultChatPreset('Original '+id),id}));
      await TAUI.commitLibrary(TAStore.verify(lib),[],true);
      TAUI.renderStage();
      window.cp=TAChatPresetPanel;
      window.nameField='[data-cp-field=name]';
      window.events=[];
      addEventListener('quilvori-preset-drafts',()=>events.push(cp.unsaved()));
      cp.openPreset('0');
      window.pill=()=>q('#save-pill').textContent.trim();
      window.leave=choice=>{
        const result=TAUI.openAddress('characters.html');
        if(result!==false)throw Error('navigation did not wait');
        click('#modal-root [data-act='+choice+']');
      };
    });
    await t.test('one event per dirty transition, real storage status wins, same-page changes do not prompt',async()=>{
      assert.deepEqual(await run(()=>{
        const before=cp.unsaved();
        edit(nameField,'A');edit(nameField,'Edited');
        const dirty=[cp.unsaved(),pill(),q('#save-pill').classList.contains('dirty')];
        const statuses=['dirty','saving','error','saved'].map(state=>{
          TAUI.state.save=state;dispatchEvent(new Event('quilvori-case-drafts'));return pill();
        });
        const same=TAUI.openAddress('prompts.html?tab=native');
        return [before,events,dirty,statuses,same,q(nameField).value,!!q('#modal-root.show'),
          ...[TAUI.openAddress,TAUI.go,TAUI.show].map(fn=>[fn.constructor.name,fn.length])];
      }),[false,[true],[true,'对话预设未保存',true],['待写入','正在写入…','未能写入','对话预设未保存'],true,'Edited',false,
        ['Function',1],['Function',1],['Function',1]]);
    });
    await t.test('web unload blocks, native choice covers drafts but cannot release a pending write',async()=>{
      assert.deepEqual(await run(()=>{
        const blocked=()=>!dispatchEvent(new Event('beforeunload',{cancelable:true}));
        const web=blocked(),calls=[];
        window.nijanDesktop={confirmCaseUnload:lang=>{calls.push(lang);return false;}};
        const stay=blocked();
        nijanDesktop.confirmCaseUnload=lang=>{calls.push(lang);return true;};
        const leave=blocked();
        TAUI.state.save='saving';
        const writing=blocked();
        TAUI.state.save='saved';delete window.nijanDesktop;
        return [web,stay,leave,writing,calls];
      }),[true,true,false,true,['zh-CN','zh-CN']]);
    });
    await t.test('cancel, Escape, backdrop and repeated requests preserve the URL and draft',async()=>{
      assert.deepEqual(await run(async()=>{
        const href=location.href,n=history.length;
        leave('stay');await settle();
        const a=document.createElement('a');a.href='lore.html';document.body.append(a);
        const prevented=!a.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true}));
        const original=q('#confirm-dialog-title');
        const second=TAUI.go('home');
        const same=original===q('#confirm-dialog-title');
        original.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));await settle();
        TAUI.go('home');q('#modal-root').click();await settle();
        return [prevented,second,same,!!q('#modal-root.show'),TAUI.state.route,location.href===href,history.length===n,q(nameField).value];
      }),[true,false,true,false,'prompts',true,true,'Edited']);
    });
    await t.test('keep leaves the pill and unload protection active, discard restores the persisted name',async()=>{
      assert.deepEqual(await run(async()=>{
        leave('keep');await settle();
        const kept=[TAUI.state.route,cp.unsaved(),pill(),!dispatchEvent(new Event('beforeunload',{cancelable:true}))];
        cp.openPreset(0);const value=q(nameField).value;
        leave('discard');await settle();
        const route=TAUI.state.route;
        cp.openPreset(0);
        return [kept,value,route,cp.unsaved(),q(nameField).value,events];
      }),[['characters',true,'对话预设未保存',true],'Edited','characters',false,'Original 0',[true,false]]);
    });
    await t.test('invalid and failed saves stay put, then both drafts save before a single history push',async()=>{
      assert.deepEqual(await run(async()=>{
        edit(nameField,'First');
        edit('[data-cp-field=library]','00');edit(nameField,'Second');
        q(nameField).setCustomValidity('invalid');
        leave('save');await settle();
        const invalid=[TAUI.state.route,cp.unsaved(),TAUI.state.lib.chatPresets[0].name];
        q(nameField).setCustomValidity('');
        const commit=TAUI.commitLibrary;
        TAUI.commitLibrary=async()=>{throw Error('fixture failure');};
        leave('save');await settle();
        TAUI.commitLibrary=commit;
        return [invalid,TAUI.state.route,cp.unsaved(),q(nameField).value,q('#toasts').textContent.includes('fixture failure')];
      }),[['prompts',true,'Original 0'],'prompts',true,'Second',true]);
      const before=await run(()=>{const count=history.length;leave('save');return count;});
      await until(()=>run(()=>TAUI.state.route==='characters'),'saved departure');
      assert.deepEqual(await run(async()=>[cp.unsaved(),history.length,TAUI.state.lib.chatPresets.map(p=>p.name),
        (await TAChatPresetHistory.read()).snapshots.map(s=>s.value.name).sort()]),[false,before+1,['First','Second'],['Original 0','Original 00']]);
    });
    await t.test('a failure on the second write keeps its draft editable and retries only the remaining work',async()=>{
      assert.deepEqual(await run(async()=>{
        await TAUI.commitLibrary(structuredClone(TAUI.state.lib),[],true);
        cp.openPreset(0);edit(nameField,'Saved once');
        edit('[data-cp-field=library]','00');edit(nameField,'Retained');
        edit('[data-cp-field=library]','0');
        const commit=TAUI.commitLibrary;
        let count=0;
        TAUI.commitLibrary=(...args)=>{if(++count===2)throw Error('interrupted');return commit(...args);};
        let error;
        try{await cp.saveUnsaved();}catch(e){error=e.message;}finally{TAUI.commitLibrary=commit;}
        const result=[error,cp.unsaved(),TAUI.state.lib.chatPresets.map(d=>d.name),q('[data-cp=save]').disabled];
        edit('[data-cp-field=library]','00');
        result.push(q(nameField).value);
        await cp.saveUnsaved();
        return [...result,cp.unsaved(),TAUI.state.lib.chatPresets.map(d=>d.name)];
      }),['interrupted',true,['Saved once','Second'],true,'Retained',false,['Saved once','Retained']]);
    });
    await t.test('discard button, explicit save, deleted items and replacement release dirty state',async()=>{
      await run(()=>{
        cp.openPreset(0);edit(nameField,'temporary');click('[data-cp=discard]');
        if(cp.unsaved())throw Error('discarded draft retained');
        edit(nameField,'Manual');click('[data-cp=save]');
      });
      await until(()=>run(()=>!cp.unsaved() && TAUI.state.lib.chatPresets[0].name==='Manual'),'manual save');
      assert.deepEqual(await run(async()=>{
        edit(nameField,'to remove');TAUI.state.lib.chatPresets.shift();cp.removed('0');
        const removed=cp.unsaved();cp.openPreset('00');edit(nameField,'old library');
        const copy=TAStore.emptyLibrary();
        copy.chatPresets=[{...TAChatPresets.createDefaultChatPreset('New library'),id:'00'}];
        await TAUI.commitLibrary(TAStore.verify(copy),[],true);
        cp.openPreset('00');
        return [removed,cp.unsaved(),q(nameField).value,events.slice(-8),pill()!=='对话预设未保存'];
      }),[false,false,'New library',[true,false,true,false,true,false,true,false],true]);
    });
  });
});
