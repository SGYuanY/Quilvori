import assert from 'node:assert/strict';
import test from 'node:test';
import {withWorkbench} from './preset-unsaved-guard.mjs';

// Use real dialogs, routing, native close events and an isolated IndexedDB. Hold
// model replies at the client boundary to control edits, retries and cancellation.
test('AI sheets keep their original session and guard writes across navigation', async t=>{
  await withWorkbench('characters',async run=>{
    await run(async()=>{
      await Promise.all([NIJANModel.ready,TAImageClient.ready]);
      const canvas=document.createElement('canvas');
      canvas.width=canvas.height=128;
      canvas.getContext('2d').fillRect(0,0,128,128);
      const dataUrl=canvas.toDataURL();
      const image={id:'draft',dataUrl,width:128,height:128,bytes:512,name:'sample.png',providerId:'sdwebui'};
      const profile={id:'local',name:'Local',config:{providerId:'sdwebui',baseUrl:'http://127.0.0.1:7860',model:'Local'}};
      const lib=TAStore.emptyLibrary();
      lib.characters=[0,'00'].map(id=>({...TACharacterEditor.create(),id,name:'Card '+id,description:'Before',avatarAssetId:'0'}));
      lib.assets=[{id:0,kind:'avatar',name:image.name,mime:'image/png',dataUrl}];
      lib.worldBooks=[0,1].map(id=>({id,name:'Book '+id,description:'Before',entries:[]}));
      lib.chatPresets=[{...TAChatPresets.createDefaultChatPreset('Original'),id:0}];
      await TAUI.commitLibrary(TAStore.verify(lib),[],true);
      window.card=()=>TAStore.byId(TAUI.state.lib.characters,0);
      window.home=()=>{
        TAUI.state.sel.character='0'; TAUI.state.sel.book='0'; TAUI.state.cardView='edit'; TAUI.go('characters');
      };
      home();
      window.blocked=()=>!dispatchEvent(new Event('beforeunload',{cancelable:true}));
      window.calls=[];
      function hold(signal){
        return new Promise((resolve,reject)=>{
          window.pending={signal,resolve,reject}; calls.push(pending);
          signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
        });
      }
      window.NIJANModel={...NIJANModel,configured:()=>true,runTask:(_kind,_body,{signal})=>hold(signal)};
      window.TAImageClient={...TAImageClient,active:()=>profile,profiles:()=>[profile],
        async generate(_cfg,_params,{signal}){await hold(signal);return [image];},assertResults(){}};
      window.TAImageGallery={...TAImageGallery,list:async()=>[],add:async()=>{
        if(window.pauseSave)await new Promise(resolve=>{window.finishSave=resolve;});
        throw Object.assign(Error('full'),{code:'gallery-storage'});
      }};
      window.TAImageExpressions={...TAImageExpressions,createBatch({items,signal,onChange}){
        const batch={items,stop(){batch.stopped=true;},async run(){
          await hold(signal);
          Object.assign(items[0],{status:'done',output:image}); onChange(items[0]);
          await hold(signal);
          Object.assign(items[1],{status:'failed',code:'network'}); onChange(items[1]);
        }};
        return batch;
      }};
      window.untilPanel=async predicate=>{
        for(let i=0;i<200;i++){
          if(predicate())return;
          await new Promise(resolve=>setTimeout(resolve,15));
        }
        throw Error('Panel timeout '+predicate+' '+[...document.querySelectorAll('dialog [role=status]')].map(n=>n.textContent));
      };
      window.ready=async()=>untilPanel(()=>q('.qv-bg-task')?.dataset.status==='ready');
      window.held=async selector=>{
        const n=calls.length;
        click(selector);
        await untilPanel(()=>calls.length===n+1);
      };
      window.hide=async selector=>{
        if(!blocked() || TABgTaskTray.running())throw Error('wrong foreground guard');
        click(selector); TAUI.go('assets'); await settle();
        if(!blocked() || !TABgTaskTray.running() || pending.signal.aborted || q('dialog[open]'))throw Error('lost background request');
      };
      window.restorePanel=()=>{
        if(!q('#toasts [data-toast-id^="bg-task-"] .toast-action') || TABgTaskTray.running())throw Error('missing notification');
        click('.qv-bg-open');
      };
      window.stale=()=>q('dialog[open] [role=status]').textContent.includes(TAUI.t('sync.staleWork'));
      window.startVision=async()=>{
        home();click('[data-act=vision-card]');
        await untilPanel(()=>q('[data-x=run]')?.disabled===false);
        await held('[data-x=run]');
      };
    });

    await t.test('the shared minimize label and task templates resolve in all six locales',async()=>{
      assert.deepEqual(await run(()=>{
        const bad=[];
        for(const key of ['收起到后台','AI 绘卷工坊','AI 批量生成表情/贴纸','立绘反推设定','长文本拆卡',
          '看图反推生图提示词','精准外貌与穿搭档案拆解','图文一致性核对','bgTask.running','bgTask.ready','bgTask.error']){
          for(const lang of ['zh','en','ja','ru','ko','th']){
            const value=TAI18n.t(key,undefined,lang);
            if(!value?.trim() || lang!=='zh' && value===key ||
              (value.match(/\{\w+\}/g)||[]).join()!==(key.startsWith('bgTask.')?'{name}':''))bad.push([key,lang]);
          }
        }
        return bad;
      }),[]);
    });
    await t.test('restoring a running workshop reuses the request and protects gallery writes',async()=>{
      assert.deepEqual(await run(async()=>{
        await TAImageStudioPanel.open({mode:'character',targetId:0});
        edit('[data-is=prompt]','Moon');
        const dialog=q('dialog.image-studio');
        await held('[data-is=generate]');const request=pending;
        await hide('[data-is=minimize]');await TAImageStudioPanel.open({mode:'asset'});
        const same=q('dialog[open]')===dialog && !request.signal.aborted && request===pending;
        click('[data-is=minimize]');window.pauseSave=true;request.resolve();
        await untilPanel(()=>window.finishSave);
        const saving=q('.qv-bg-close').disabled && blocked() && TABgTaskTray.running();
        window.pauseSave=false;finishSave();await ready();click('.qv-bg-close');
        return [same,saving,!dialog.isConnected && !blocked()];
      }),[true,true,true]);
    });
    await t.test('a degraded gallery keeps its temporary preview and rejects a replaced avatar',async()=>{
      assert.deepEqual(await run(async()=>{
        await TAImageStudioPanel.open({mode:'character',targetId:0});
        edit('[data-is=prompt]','Lake');
        await held('[data-is=generate]');await hide('[data-is=minimize]');
        const asset=TAUI.state.lib.assets[0],before=asset.dataUrl;
        asset.dataUrl=document.createElement('canvas').toDataURL(); TAUI.state.sel.character='00';
        pending.resolve();await ready();
        const warning=q('.qv-bg-open small').textContent.includes(TAUI.t('草稿存储异常，请在关闭前下载本轮图片。'));
        restorePanel();
        const loaded=!!q('dialog[open] [data-temporary]') && TAStore.sameId(TAUI.state.sel.character,'0');
        click('[data-is=adopt]');await untilPanel(()=>q('dialog[open]')?.ariaBusy==='false');
        const blocked=stale() && !q('.portrait-studio');
        click('[data-is=close]');asset.dataUrl=before;
        return [warning,loaded,blocked];
      }),[true,true,true]);
    });
    await t.test('each frame updates the capsule, a new lock protects the original pack',async()=>{
      assert.deepEqual(await run(async()=>{
        home();await TAImageExpressionPanel.open({collection:'characters',targetId:'0'});
        await held('[data-ix=generate]');await hide('[data-ix=minimize]');
        const first=pending;
        first.resolve();await untilPanel(()=>pending!==first);
        const progress=q('.qv-bg-open small').textContent===q('[data-ix=summary]').textContent;
        card().lockedFields=['description'];pending.resolve();await ready();restorePanel();
        const frame=!!q('.expression-panel[open] [data-status=done] img');
        click('[data-ix=adopt]');await settle();
        const blocked=stale() && !q('.ix-review') && TAUI.state.lib.stickerPacks.length===0;
        click('[data-ix=close]');delete card().lockedFields;
        return [progress,frame,blocked];
      }),[true,true,true]);
    });
    await t.test('entry reuse, stop and retry, stale card and settled dismissal',async()=>{
      assert.deepEqual(await run(async()=>{
        await startVision();const dialog=q('dialog.extract-dialog'),first=pending;
        await hide('[data-x=minimize]');
        home();click('[data-act=vision-card]');
        const reused=q('dialog[open]')===dialog && pending===first && !first.signal.aborted;
        click('[data-x=stop]');await untilPanel(()=>!q('[data-x=run]').disabled);
        await held('[data-x=run]');await hide('[data-x=minimize]');
        card().description='Later edit';pending.resolve({description:'Proposal'});await ready();
        restorePanel();click('[data-x=apply]');await settle();
        const blocked=stale() && q('[data-after]').textContent.includes('Proposal') && card().description==='Later edit';
        click('[data-x=minimize]');click('.qv-bg-close');
        return [reused,first.signal.aborted,blocked,!dialog.isConnected];
      }),[true,true,true,true]);
    });
    await t.test('a deleted book preserves the preview, and a cancelled preset departure keeps the capsule',async()=>{
      assert.deepEqual(await run(async()=>{
        TAUI.go('lore');click('[data-act=lore-extractor]');edit('[data-x=source]','Light at the harbor.');
        await held('[data-x=run]');await hide('[data-x=minimize]');
        TAUI.state.lib.worldBooks.splice(0,1); TAUI.state.sel.book=1;
        TAUI.go('prompts'); TAChatPresetPanel.openPreset(0);edit('[data-cp-field=name]','Keep draft');
        pending.resolve({character:{},entries:[{comment:'Harbor',keys:['light'],secondaryKeys:[],content:'Lamp'}]});
        await ready();restorePanel();click('#modal-root [data-act=stay]');await settle();
        const stayed=TAUI.state.route==='prompts' && !q('dialog[open]') && !!q('.qv-bg-open');
        click('.qv-bg-open');click('#modal-root [data-act=discard]');
        await untilPanel(()=>TAUI.state.route==='lore');
        if(!q('.extract-dialog[open]'))click('.qv-bg-open');
        click('[data-x=apply]');await settle();
        const protectedBook=stale() && !!q('[data-entry]') && TAUI.state.lib.worldBooks[0].entries.length===0;
        click('[data-x=close]');return [stayed,protectedBook];
      }),[true,true]);
    });
    await t.test('a nested prompt can return to the same live studio',async()=>{
      assert.deepEqual(await run(async()=>{
        home();await TAImageStudioPanel.open({mode:'character',targetId:0});
        click('[data-is=vision-prompt]');await untilPanel(()=>!q('[data-x=run]').disabled);
        await held('[data-x=run]');await hide('[data-x=minimize]');
        pending.resolve({positivePrompt:'lake',negativePrompt:'fog',styleNotes:'ink',appearanceAnchors:[]});
        await ready();restorePanel();click('[data-x=apply]');await untilPanel(()=>!q('.vision-tool'));
        const prompts=['prompt','negativePrompt'].map(key=>q('dialog[open] [data-is='+key+']').value);
        click('[data-is=close]');return prompts;
      }),['lake','fog']);
    });
    await t.test('nested vision tools release the top layer, restore their host and refuse detached writes',async()=>{
      assert.deepEqual(await run(async()=>{
        home();await TAImageStudioPanel.open({mode:'character',targetId:0});
        click('[data-is=vision-prompt]');await untilPanel(()=>!q('[data-x=run]').disabled);
        await held('[data-x=run]');await hide('[data-x=minimize]');
        pending.resolve({positivePrompt:'lake',negativePrompt:'fog',styleNotes:'ink',appearanceAnchors:[]});
        await ready();restorePanel();
        const host=q('dialog.image-studio[open]');
        click('[data-x=minimize]');TAImageStudioPanel.close();click('.qv-bg-open');
        click('[data-x=apply]');await settle();
        const blocked=stale() && !host.isConnected && q('.vision-tool[open] pre').textContent==='lake';
        click('[data-x=close]');return [!!host,blocked];
      }),[true,true]);
    });
    await t.test('appearance references survive a detached writing host, without calling it',async()=>{
      assert.deepEqual(await run(async()=>{
        home();let notified=false;
        const opener=q('[data-act=vision-card]');
        TAVisionCardPanel.openAppearance({opener,onSaved(){notified=true;},
          sources:[{dataUrl:TAUI.state.lib.assets[0].dataUrl,label:'用当前头像'}]});
        await untilPanel(()=>!q('[data-x=run]').disabled);
        await held('[data-x=run]');await hide('[data-x=minimize]');
        pending.resolve({summary:'Lantern',appearanceText:'Blue jacket',tags:['blue']});
        await ready();restorePanel();click('[data-x=save-reference]');
        await untilPanel(()=>!q('.vision-tool'));
        return [opener.isConnected,notified,JSON.stringify(TAUI.state.lib.writingReferences).includes('Blue jacket'),
          q('#toasts').textContent.includes(TAUI.t('sync.staleWork'))];
      }),[false,false,true,true]);
    });
    await t.test('failed tasks reopen with their error, cancel and erase abort only live requests',async()=>{
      assert.deepEqual(await run(async()=>{
        await startVision();await hide('[data-x=minimize]');
        pending.reject(Error('请选择一张立绘开始分析。'));await untilPanel(()=>q('.qv-bg-task')?.dataset.status==='error');
        restorePanel();const error=q('[data-x=status]').textContent;
        await held('[data-x=run]');await hide('[data-x=minimize]');const second=pending;
        click('.qv-bg-close');
        const gone=second.signal.aborted && !q('.extract-dialog') && !q('.qv-bg-task');
        await startVision();await hide('[data-x=minimize]');
        let denied=false;
        try{await TAUI.commitLibrary(TAStore.emptyLibrary(),[],false,null,{resetWorldEditors:true});}catch{denied=true;}
        const kept=denied && !pending.signal.aborted;
        await TAUI.commitLibrary(TAStore.emptyLibrary(),[],true);
        return [error,gone,kept,pending.signal.aborted,!q('.extract-dialog') && !q('.qv-bg-task') && !blocked()];
      }),['请选择一张立绘开始分析。',true,true,true,true]);
    });
  });
});
