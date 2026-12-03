'use strict';
const assert = require('node:assert/strict');
const suite = require('./desktop-fixture.cjs');

suite('story-editor', async ({open,run,wait,click,input,win}) => {
  await open('lore');
  await run(async () => {
    TAI18n.save({lang:'en'});
    const lib = TAStore.emptyLibrary();
    lib.worldBooks = [{id:0,name:'Ink harbor',entries:[
      {id:0,comment:'Private letter',keys:['letter'],content:'The captain is alive.',stUid:0,
        stExtensions:{vendor:{revision:1}}},
      {id:'other',comment:'The pier',content:'Two lanterns.',keys:['pier'],stUid:1},
    ]}];
    lib.characters = [{id:'mate',name:'Mate'}];
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);
    TAUI.openAddress(TASearch.href({kind:'entry',id:0,parentId:0,field:'content'}));
  });
  const select = (id = 0) => run(id => TAUI.openAddress(TASearch.href({kind:'entry',id,parentId:0,field:'content'})),id);
  const rule = () => run(() => TAStoryRules.rule(TAStore.byId(TAUI.state.lib.worldBooks[0].entries,0)));
  const status = () => run(() => document.querySelector('[data-story-status]').textContent);
  const idle = () => wait(() => TAUI.state.save === 'saved' && !document.querySelector('#app').inert, 'saved manuscript');
  const dirty = () => run(() => TAStoryEditor.guardUnload());
  const unveil = 'Hand the letter to the mate <now>', burn = 'Burn the letter & envelope';
  await click('[data-story-edit]');
  await input('[data-story-speaker]','Mate');
  await input('[data-story-reveal]',unveil);
  await input('[data-story-alternative]',unveil);
  await click('[data-story-save]');
  assert.equal(await rule(),null);
  assert.ok(await run(() => document.querySelector('[data-story-editor] [role=alert]').textContent.length > 0));
  await input('[data-story-alternative]',burn);
  assert.ok(await dirty());
  await select('other');
  await click('[data-nav="home"]');
  await select();
  assert.equal(await run(() => document.querySelector('[data-story-alternative]').value),burn);
  assert.deepEqual(await run(() => TAStoryEditor.firstPending()),{bookId:0,entryId:0});
  assert.equal(await run(() => document.querySelector('#save-pill').textContent), 'Unsaved story condition');
  await click('[data-story-save]'); await idle();
  const first = await rule();
  assert.equal(first.reveal,unveil); assert.equal(first.alternative,burn); assert.equal(first.speaker,'Mate');
  assert.equal(await dirty(),false);
  assert.equal(await status(),'Story condition locked');
  await click('[data-story-choice="reveal"]');
  assert.equal(await status(),'Unlocked and eligible for scanning');
  assert.ok(await run(() => document.querySelector('.story-outcome').textContent.includes('The captain is alive.')));
  await input('[data-story-play-speaker]','Admiral');
  assert.equal(await status(),'Outside this speaker’s scope');
  await input('[data-story-play-speaker]','Mate');
  await click('[data-story-back]');
  assert.equal(await status(),'Story condition locked');
  await click('[data-story-choice="alternative"]');
  assert.equal(await status(),'Story condition locked');
  assert.ok(await run(() => document.querySelector('.story-outcome blockquote').hidden));
  await run(() => {
    const picker = document.querySelector('[data-story-branch]');
    picker.value = 'reveal'; picker.dispatchEvent(new Event('change',{bubbles:true}));
  });
  assert.equal(await status(),'Unlocked and eligible for scanning');

  // Localized controls can change language without translating authored action text.
  for (const lang of ['zh','en','ja','ru','ko','th']) {
    const translated = await run(lang => {
      TAI18n.save({lang}); TAUI.renderStage();
      return {status:document.querySelector('[data-story-status]').textContent,expected:TAUI.t('story.eligible'),
        reveal:document.querySelector('[data-story-choice="reveal"]').textContent};
    },lang);
    assert.equal(translated.status,translated.expected); assert.notEqual(translated.status,'story.eligible');
    assert.equal(translated.reveal,unveil);
  }
  await run(() => { TAI18n.save({lang:'en'}); TAUI.renderStage(); });
  await click('#dup-entry'); await idle();
  assert.notEqual(await run(() => TAStoryRules.rule(TAUI.state.lib.worldBooks[0].entries[0]).id),first.id);
  await select(); await click('[data-story-edit]');
  await click('[data-story-remove]'); await click('#modal-root [data-act=cancel]');
  assert.equal((await rule()).id,first.id);
  await click('[data-story-remove]'); await click('#modal-root [data-act=remove]'); await idle();
  assert.equal(await rule(),null);
  await run(async () => {
    const lib=TAUI.state.lib, book=lib.worldBooks[0];
    const next={...book,entries:book.entries.map(entry=>entry.id===0
      ? {...entry,stExtensions:{...entry.stExtensions,vendor:{revision:2}}} : entry)};
    await TAUI.commitLibrary({...lib,worldBooks:[next]},[],false,null,{scopes:[['worldBooks',book.id]]});
    TAUI.renderStage();
  });
  await click('#lore-undo');
  await wait(() => TAStoryRules.rule(TAStore.byId(TAUI.state.lib.worldBooks[0].entries,0)), 'undo restored the gate');
  assert.equal(await run(() => TAStore.byId(TAUI.state.lib.worldBooks[0].entries,0).stExtensions.vendor.revision),2);
  await open('lore'); await select();
  assert.deepEqual(await rule(),first);

  await click('[data-story-preview]');
  await click('[data-story-choice="reveal"]');
  await click('#lore-editor [data-field=enabled]');
  assert.equal(await status(),'Entry disabled');
  await click('#lore-editor [data-field=enabled]');
  assert.equal(await status(),'Unlocked and eligible for scanning');
  for (const width of [390,720,1280]) {
    win.setContentSize(width,900);
    assert.ok(await run(() => {
      const panel=document.querySelector('[data-story-editor]'), bound=panel.getBoundingClientRect();
      return [...panel.querySelectorAll('button,input,select,p,blockquote,strong,summary')].every(el=>{
        const rect=el.getBoundingClientRect();
        return !rect.width || (rect.right<=bound.right+1 && rect.left>=bound.left-1);
      });
    }),'controls and output stay within the panel at '+width+'px');
  }
  // Simulate an external edit of the very same rule while an author has a draft.
  await click('[data-story-edit]'); await input('[data-story-reveal]','My unfinished choice');
  await run(async () => {
    const lib=TAUI.state.lib,book=TAStore.byId(lib.worldBooks,0);
    const next={...book,entries:book.entries.map(entry=>entry.id!==0 ? entry : {...entry,stExtensions:{
      ...entry.stExtensions,quilvori_story:{...entry.stExtensions.quilvori_story,reveal:'Later external choice'}
    }})};
    await TAUI.commitLibrary({...lib,worldBooks:[next]},[],false,null,{scopes:[['worldBooks',book.id]]});
    TAUI.renderStage();
  });
  await click('[data-story-save]');
  assert.equal((await rule()).reveal,'Later external choice');
  assert.equal(await run(()=>document.querySelector('[data-story-reveal]').value),'My unfinished choice');
  assert.ok(await run(()=>document.querySelector('[data-story-editor] [role=alert]').textContent.includes('elsewhere')));
  await click('[data-story-cancel]');
  await run(async () => {
    const lib=TAUI.state.lib,book=TAStore.byId(lib.worldBooks,0);
    const next={...book,entries:book.entries.map(entry=>entry.id!==0 ? entry : {...entry,stExtensions:{
      ...entry.stExtensions,quilvori_story:null
    }})};
    await TAUI.commitLibrary({...lib,worldBooks:[next]},[],false,null,{scopes:[['worldBooks',book.id]]});
    TAUI.renderStage();
  });
  assert.equal(await run(()=>document.querySelector('[data-story-edit]').textContent),'Repair condition');
  await click('[data-story-edit]'); await input('[data-story-reveal]','Open it'); await click('[data-story-save]');
  assert.equal((await rule()).reveal,'Open it');
  console.log('Authored and rehearsed a condition through the editor with stable drafts, two branches, per-speaker scope, six locales, independent duplicates, undo and a fresh reopen.');
});
