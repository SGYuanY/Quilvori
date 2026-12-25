'use strict';
const assert=require('node:assert/strict');
const {readFile}=require('node:fs/promises');
const path=require('node:path');
const {setTimeout:delay}=require('node:timers/promises');
const {BrowserWindow,ipcMain}=require('electron');
const {installDownloadReceipts}=require('../electron/navigation');
const {poll,waitForWorkbench}=require('./desktop-readiness.cjs');

require('./desktop-fixture.cjs')('desktop-download',async({win:fixture})=>{
  const root=path.resolve(__dirname,'..'),session=fixture.webContents.session;
  const win=new BrowserWindow({show:false,width:1280,height:900,webPreferences:{
    session,sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false,
    preload:path.join(root,'electron','preload.js'),
  }});
  installDownloadReceipts(win,root);
  ipcMain.handle('folders:get',()=>({}));
  ipcMain.handle('restore-points:status',()=>({ok:true,value:{enabled:false,points:[]}}));
  const run=(fn,...args)=>win.webContents.executeJavaScript('('+fn.toString()+')(...'+JSON.stringify(args)+')',true);
  const click=key=>run(key=>{
    const button=document.querySelector('[data-first-action="'+key+'"]');
    if(!button || button.disabled)throw Error('Unavailable '+key);
    if(button.closest('details'))button.closest('details').open=true;
    button.click();
  },key);
  const unlocked=()=>poll(()=>run(()=>{
    const host=document.querySelector('[data-first-card]');
    return host && !host.hasAttribute('aria-busy') && !host.dataset.firstSaving &&
      ['png','json','world','edit-opening-0','edit-opening-1','edit-place-0','edit-place-1','copy','playtest']
        .every(key=>host.querySelector('[data-first-action="'+key+'"]')?.disabled===false);
  }),'interactive delivery panel');
  const exported=()=>run(()=>document.querySelector('[data-first-milestone=exported]').dataset.done==='true');

  async function download(kind,cancel){
    const dest=path.join(process.env.QUILVORI_TEST_PROFILE,'sample-'+kind+(cancel?'-cancelled':''));
    let state,started;
    // Production registers first. Only replace the native destination picker
    // with a deterministic choice in the disposable test profile.
    session.once('will-download',(_event,item,source)=>{
      assert.equal(source,win.webContents);
      item.setSavePath(dest);
      started=item.getURL();
      item.once('done',(_event,result)=>{state=result;});
      if(cancel)item.cancel();
    });
    // Small local blobs can finish even before DownloadItem.pause(). Hold
    // the native handoff instead, then let Chromium read the original URL.
    if(!cancel)await run(()=>{
      const click=HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click=function(){
        HTMLAnchorElement.prototype.click=click;
        window.pendingLink=this;
      };
    });
    await click(kind);
    if(!cancel){
      await poll(()=>run(()=>!!window.pendingLink),kind+' save prompt');
      await delay(2200);
      assert.equal(state,undefined);
      assert.deepEqual(await run(()=>{
        const host=document.querySelector('[data-first-card]');
        return [host.dataset.firstSaving,host.getAttribute('aria-busy'),
          [...host.querySelectorAll('[data-first-action],[data-first-verify]')].every(el=>el.disabled),
          !window.revoked.includes(window.pendingLink.href)];
      }),['true','true',true,true]);
      await run(()=>{
        const link=window.pendingLink;delete window.pendingLink;
        document.body.append(link);link.click();link.remove();
      });
    }
    await poll(()=>started,kind+' download');
    assert.match(started,/^blob:/);
    await poll(()=>state,kind+' completion');
    assert.equal(state,cancel?'cancelled':'completed');
    await unlocked();
    assert.equal(await run(url=>window.revoked.filter(u=>u===url).length,started),1);
    if(cancel){
      assert.equal(await run(()=>window.cancelCode),'download-cancelled');
      assert.equal(await run(()=>document.querySelector('[data-first-status]').textContent),'已取消保存文件。');
      assert.equal(await exported(),false);
    }else{
      const bytes=await readFile(dest);
      assert.deepEqual(bytes,Buffer.from(await run(async()=>Array.from(new Uint8Array(await window.lastExport.arrayBuffer())))));
      const data=kind==='png'?await run(bytes=>JSON.parse(TAPng.readChara(Uint8Array.from(bytes))),Array.from(bytes)):JSON.parse(bytes);
      assert.equal(Object.keys(kind==='world'?data.entries:data.data.character_book.entries).length,2);
      assert.equal(await exported(),kind!=='world');
    }
  }

  try{
    await win.loadFile(path.join(root,'index.html'));await waitForWorkbench(run,'index');
    await run(()=>{
      document.querySelector('[data-boot-skip]')?.click();
      TAI18n.save({lang:'zh',motion:'off',hideStarterGuide:true});TAI18n.apply();TAUI.renderStage();
      document.querySelector('[data-first-start] a[href*="first-card-sample"]').click();
    });
    await poll(()=>run(()=>!!document.querySelector('[data-first-action=adopt]:enabled')),'offline sample');
    await click('adopt');await unlocked();
    await run(()=>{
      window.revoked=[];
      const revoke=URL.revokeObjectURL.bind(URL);
      URL.revokeObjectURL=url=>{window.revoked.push(url);revoke(url);};
      document.addEventListener('tavern-export',e=>{window.lastExport=e.detail.blob;});
      for(const key of ['downloadBlob','downloadJson']){
        const original=TAUI[key];
        TAUI[key]=async(...args)=>{
          window.cancelCode=null;
          try{return await original(...args);}catch(error){window.cancelCode=error.code;throw error;}
        };
      }
    });
    for(const kind of ['png','json','world'])await download(kind,true);
    for(const kind of ['world','png','json'])await download(kind,false);
    await click('edit-place-0');
    await poll(()=>run(()=>document.activeElement?.matches('#lore-editor [data-field=content]')),'edit after download');
    console.log('Real preload and desktop receipts passed for PNG, card JSON and World Info. Cancel, delayed save, bytes and editor verified.');
  }catch(error){
    console.error(await run(()=>[document.querySelector('[data-first-card]')?.dataset.firstSaving,
      document.querySelector('#stage')?.innerText.slice(0,650),document.querySelector('#toasts')?.innerText,
      document.querySelector('#modal-root.show')?.innerText]));
    throw error;
  }finally{win.destroy();}
});
