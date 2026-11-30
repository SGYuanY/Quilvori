'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
require('../js/png.js');

// Exercise the browser picker with files on disk so changes between selections
// are visible through the same input and change event as a user's second scan.
module.exports=async function checkRefreshAndEditions({run,open,wait,click,win}){
  const temp=await fs.realpath(os.tmpdir()),dir=await fs.mkdtemp(path.join(temp,'quilvori-overview-recheck-'));
  const debuggerApi=win.webContents.debugger,ownsDebug=!debuggerApi.isAttached();
  const worlds=path.join(dir,'worlds'),cards=path.join(dir,'characters'),late=path.join(worlds,'Late.json'),png=path.join(cards,'Editions.png');
  const cardRow='[data-overview-work="39"][data-kind="characters"]';
  const bookRow='[data-overview-work="41"][data-kind="worldBooks"]';
  const folder='[data-overview-pick="directory"]',refresh='[data-overview-refresh]',link='[data-overview-link]';
  const edits=['Paper edition at dusk.','Digital edition at dawn.'];
  const card={spec:'chara_card_v2',spec_version:'2.0',data:{name:'Editions',description:edits[0]}};
  const updated={spec:'chara_card_v3',spec_version:'3.0',data:{name:'Editions',description:edits[1]}};
  const art=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGOYJq70HwAD5QHPU17lfAAAAABJRU5ErkJggg==','base64');
  const bytes=Buffer.from(TAPng.writeCardVariants(art,{chara:card,ccv3:updated}));
  const book={name:'Late',entries:{0:{uid:0,key:['wharf'],content:'A new arrival.'}}};
  async function idle(){
    await wait(()=>!!document.querySelector('[data-overview-work]')&&!document.querySelector('[data-overview-refresh]').disabled,'the finished scan');
  }
  async function choose(button){
    let timer,observe;
    const chooser=new Promise((resolve,reject)=>{
      timer=setTimeout(()=>reject(Error('No browser folder chooser')),6500);
      observe=(_event,method,params)=>{if(method==='Page.fileChooserOpened')resolve(params);};
      debuggerApi.on('message',observe);
    });
    try{
      const [,event]=await Promise.all([click(button),chooser]);
      await debuggerApi.sendCommand('DOM.setFileInputFiles',{backendNodeId:event.backendNodeId,files:[dir]});
    }finally{clearTimeout(timer);debuggerApi.removeListener('message',observe);}
    await idle();
  }
  const edition=value=>run(v=>{
    const select=document.querySelector('[data-overview-edition]');select.focus();select.value=v;
    select.dispatchEvent(new Event('change',{bubbles:true}));
  },value);
  const excerpt=text=>wait(value=>document.querySelector('.file-overview-excerpt')?.textContent===value,'text of the selected edition',text);
  const binding=()=>run(()=>TALibraryDB.workBinding('characters',39));
  const status=()=>run(sel=>document.querySelector(sel).dataset.status,bookRow);
  const closer=()=>click('.file-overview-dialog [data-act=close]');
  try{
    await fs.mkdir(worlds);await fs.mkdir(cards);await fs.writeFile(png,bytes);
    await open('index');
    await run(async doc=>{
      TAI18n.save({lang:'en'});TAI18n.apply();
      const lib=TAStore.emptyLibrary();lib.characters=[{id:39,name:'Editions',description:'Local draft.'}];
      const b=TAFolderImport.makeBook(doc,'Late');b.id=41;lib.worldBooks=[b];
      await TAUI.commitLibrary(TAStore.verify(lib),[],true);TAUI.renderStage();
    },book);
    if(ownsDebug)debuggerApi.attach('1.3');
    await debuggerApi.sendCommand('Page.enable');await debuggerApi.sendCommand('DOM.enable');
    await debuggerApi.sendCommand('Page.setInterceptFileChooserDialog',{enabled:true});
    const before=await run(()=>TALibraryDB.revision());
    await click('[data-sync-overview-open]');await idle();await choose(folder);
    assert.equal(await status(),'unbound');
    await fs.writeFile(late,JSON.stringify(book));await choose(refresh);
    assert.equal(await status(),'first');
    await fs.rename(late,path.join(worlds,'Renamed.json'));await choose(refresh);await click(bookRow);
    await wait(()=>document.querySelector('[data-overview-candidate]')?.selectedOptions[0]?.textContent.includes('Renamed.json'),'the renamed candidate');
    assert.equal(await run(()=>[...document.querySelector('[data-overview-candidate]').options].some(o=>o.textContent.includes('Late.json'))),false);
    // The browser exposes dismissal via "cancel". The next genuine selection
    // still reads the changed directory even though this one was dismissed.
    await run(()=>{
      const pick=HTMLInputElement.prototype.click;
      HTMLInputElement.prototype.click=function(){HTMLInputElement.prototype.click=pick;this.dispatchEvent(new Event('cancel'));};
    });
    await click(refresh);await idle();
    assert.ok(await run(()=>document.querySelector('[data-overview-candidate]').selectedOptions[0].textContent.includes('Renamed.json')));
    await fs.unlink(path.join(worlds,'Renamed.json'));await choose(refresh);
    assert.equal(await status(),'unbound');
    await click(cardRow);
    await wait(()=>!!document.querySelector('.file-overview-diffs summary'),'the two original editions');
    assert.equal(await run(()=>!!document.querySelector('[data-overview-link]')),false);
    assert.ok(await run(()=>{const select=document.querySelector('[data-overview-edition]');return select.labels.length===1&&
      select.options[1].value==='chara'&&select.options[2].value==='ccv3';}));
    await click('.file-overview-diffs summary');
    await wait(texts=>{const body=document.querySelector('.file-overview-diffs').textContent;return texts.every(text=>body.includes(text));},'the two original text values',edits);
    await edition('chara');await excerpt(edits[0]);
    await wait(()=>document.querySelector('.file-overview-art img')?.naturalWidth===1,'the cover difference');
    assert.equal(await binding(),null);
    await edition('');await wait(()=>!document.querySelector('[data-overview-link]'),'no edition is confirmed');
    // Hold a V2 read until V3 has finished. A late read may never replace the
    // selected text, cover or edition handed to the single-work reviewer.
    await run(()=>{
      const original=TACardPortraits.inspect;
      TACardPortraits.inspect=async(...args)=>{
        TACardPortraits.inspect=original;
        await new Promise(resolve=>{window.releaseSlowEdition=resolve;});
        const result=await original(...args);window.slowEditionDone=true;return result;
      };
    });
    await edition('chara');await wait(()=>!!window.releaseSlowEdition,'the delayed edition read');
    await edition('ccv3');await excerpt(edits[1]);
    await run(()=>{window.releaseSlowEdition();});await wait(()=>window.slowEditionDone,'the obsolete edition read to finish');
    assert.equal(await run(()=>document.querySelector('.file-overview-excerpt').textContent),edits[1]);
    assert.ok(await run(()=>document.activeElement===document.querySelector('[data-overview-edition]')));
    await closer();assert.equal(await binding(),null);assert.equal(await run(()=>TALibraryDB.revision()),before);
    assert.deepEqual(await fs.readFile(png),bytes);
    await click('[data-sync-overview-open]');await idle();await choose(folder);await click(cardRow);
    await edition('ccv3');await excerpt(edits[1]);await click(link);
    await wait(()=>!!document.querySelector('[data-overview-review]')&&document.querySelector('[data-overview-edition]')?.value==='ccv3','the linked file and its reviewed edition');
    const linked=await binding();assert.equal(linked.name,'Editions.png');
    await click('[data-overview-review]');
    await wait(()=>!!document.querySelector('[data-sync-review]'),'the selected edition in the single-work field review');
    assert.ok(await run(()=>document.querySelector('[data-sync-review]').textContent.includes('V3 · ccv3')));
    await run(()=>{for(const detail of document.querySelectorAll('[data-sync-review] details'))detail.open=true;});
    await wait(text=>[...document.querySelectorAll('[data-sync-review] pre')].some(e=>e.textContent===text),'the selected card text in field review',edits[1]);
    await click('[data-act=no]');
    assert.deepEqual(await binding(),linked);
    assert.equal(await run(()=>TAStore.byId(TAUI.state.lib.characters,39).description),'Local draft.');
    assert.deepEqual(await fs.readFile(png),bytes);
    console.log('Folder rechecks detected additions, a rename and removal. Both PNG editions, a late preview and the digest-bound editor handoff passed.');
  }finally{
    if(debuggerApi.isAttached()){
      await debuggerApi.sendCommand('Page.setInterceptFileChooserDialog',{enabled:false});
      if(ownsDebug)debuggerApi.detach();
    }
    const safe=await fs.realpath(dir);
    assert.equal(path.dirname(safe),temp);assert.ok(path.basename(safe).startsWith('quilvori-overview-recheck-'));
    await fs.rm(safe,{recursive:true,force:true,maxRetries:5,retryDelay:100});
  }
};
