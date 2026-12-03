'use strict';
const assert = require('node:assert/strict');
const suite = require('./desktop-fixture.cjs');

suite('source-editions', async ({open, run, click, input, wait, download, win}) => {
  await open('characters');
  await run(async () => {
    await TAUI.commitLibrary(TAStore.emptyLibrary(),[],true);
    TAUI.renderStage();
  });
  win.setContentSize(420,800);
  for (const kind of ['character','world']) {
    const route = kind === 'character' ? 'characters' : 'lore';
    const collection = kind === 'character' ? 'characters' : 'worldBooks';
    await open(route);
    async function preview(author, catalog=false) {
      const postUrl='https://example.org/posts/'+author, url='https://example.org/attachments/'+author+'.json';
      await run(({author,postUrl,url,kind,catalog})=>{
        const attribution={author:{name:author},postUrl};
        const extensions={quilvori_source:attribution};
        const doc=kind==='character'
          ? {spec:'chara_card_v2',spec_version:'2.0',data:{name:'Gate',description:'A keeper at dusk.',extensions}}
          : {name:'Gate',entries:{0:{uid:0,comment:'Gates',key:['gate'],content:'Gate at dusk.'}},extensions};
        TALinkImport.download=async()=>({url,filename:'work.json',bytes:new TextEncoder().encode(JSON.stringify(doc))});
        if (catalog) TALinkImportPanel.open({kind,attribution});
        else document.querySelector(kind==='character'?'[data-card-link-import]':'[data-link-import]').click();
      },{author,postUrl,url,kind,catalog});
      await input('[data-link-url]',url);
      await click('[data-link-form] [type=submit]');
      await wait(()=>!!document.querySelector('[data-link-apply]'),'parsed work');
    }
    async function rows() {
      return run(c=>TAUI.state.lib[c].map(w=>[w.id,w.source.author.name,w.source.postUrl]),collection);
    }
    await preview('Alice');
    await click('[data-link-apply]');
    await wait(c=>TAUI.state.lib[c].length===1&&!document.querySelector('[data-link-apply]'),'first edition saved',collection);
    const first=await rows();
    await preview('Bea',true);
    assert.deepEqual(await run(()=>[...document.querySelectorAll('.link-credit-review dd b')].map(el=>el.textContent)),['Alice','Bea']);
    assert.deepEqual(await run(()=>[...document.querySelectorAll('.link-credit-review a')].map(a=>a.href)),['https://example.org/posts/Alice','https://example.org/posts/Bea']);
    assert.ok(await run(()=>document.querySelector('[data-link-apply]').disabled && document.querySelector('[data-link-keep-source]').disabled));
    await click('[data-link-source-confirm]');
    await click('[data-link-apply]');
    await wait(()=>!document.querySelector('[data-link-apply]'),'existing edition opened');
    assert.deepEqual(await rows(),first);
    await preview('Bea');
    await click('[data-link-keep-source]');
    await wait(c=>TAUI.state.lib[c].length===2&&!document.querySelector('[data-link-apply]'),'source edition saved',collection);
    const both=await rows();
    assert.deepEqual(both.find(row=>row[0]===first[0][0]),first[0]);
    const bea=both.find(row=>row[1]==='Bea');
    assert.equal(bea[2],'https://example.org/posts/Bea');
    await open(route);
    assert.deepEqual(await rows(),both);
    await preview('Bea');
    assert.equal(await run(()=>document.querySelector('[data-link-keep-source]')!==null),false);
    await click('[data-link-apply]');
    await wait(()=>!document.querySelector('[data-link-apply]'),'credited work reopened');
    const file=await download(kind==='character'?'[data-act=json]':'#export-book');
    const doc=JSON.parse(file.bytes);
    assert.equal((doc.data || doc).extensions.quilvori_source.author.name,'Bea');
    assert.deepEqual(await rows(),both);
  }
  await open('index');
  for (const query of ['Bea','https://example.org/posts/Bea']) {
    await input('[data-collection-search]',query);
    await wait(()=>document.querySelectorAll('[data-collection-open]').length===2,'matching credited card and book');
    const bylines=await run(()=>[...document.querySelectorAll('.collection-caption p')].map(el=>el.textContent.trim()));
    assert.deepEqual(bylines,['Bea','Bea']);
  }
  await click('[data-collection-open][data-collection-type=book]');
  await wait(()=>document.querySelector('.ws-resource-source')?.innerText.includes('Bea'),'credited work page');
  assert.ok(await run(()=>!!document.querySelector('.ws-resource-source a[href="https://example.org/posts/Bea"]')));
  console.log('Two works with different credits can be kept, reopened, and exported from either importer.');
});
