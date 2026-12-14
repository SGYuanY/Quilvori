'use strict';
const assert = require('node:assert/strict');
const suite = require('./desktop-fixture.cjs');

suite('library-workflows', async ({open,run,click,input,wait,download}) => {
  await open('index');
  await run(() => TAI18n.save({lang:'zh',jsonMode:true}));

  // A backup from another device has its own copy of entry 0 with the same next native UID.
  const merged=await run(async()=>{
    const base={name:'Bay',entries:{0:{uid:0,comment:'Dock',content:'Dawn'}}};
    const original={...TAFormats.worldInfoToBook(base),id:0};
    original.entries[0].id=0;
    function device(comment){
      const lib=TAStore.verify({worldBooks:[structuredClone(original)]}), entries=lib.worldBooks[0].entries;
      entries.unshift({...structuredClone(entries[0]),id:TAStore.uid('lore'),stUid:TAFormats.nextEntryUid(entries),comment});
      return lib;
    }
    const file=new Blob([JSON.stringify(TAFormats.backupOf(device('remote')))]);
    const preview=await TABackupPreview.prepare(file,{indexed:false,local:device('local')},false);
    const book=(await preview.resolve('merge',new Map())).candidate.worldBooks[0];
    const card={id:0,name:'Mira',embeddedBookId:'0'},raw=TAFormats.characterToCard(card,original);
    TAWorldSync.review(base,book,base);
    TACardSync.review(raw,card,book,raw);
    return Object.fromEntries(book.entries.map(row=>[row.comment,row.stUid]));
  });
  assert.deepEqual(merged,{Dock:0,local:1,remote:2});

  // Reopen the same batch after a saved manual detach. Only the two new modules may change.
  async function seedBatch(batchId,withReplies){
    const worldId=await run(async (batchId,withReplies)=>{
      const lib=TAStore.emptyLibrary();
      await TAUI.commitLibrary(lib,[],true);
      const virtual=structuredClone(lib),inputs={modules:['character','world'],brief:'Pier'};
      if(withReplies)inputs.modules.push('quick');
      const plan=(kind,value,context={})=>TACreativeBatch.plan(virtual,kind,{[kind]:value},context,{batchId,inputs});
      const card=plan('character',{name:'Mira',description:'Keeper',first_mes:'Hello'});
      const world=plan('world',{name:'Bay',entries:[{comment:'Pier',keys:['Pier'],content:'Dawn.'}]});
      const plans=[card,world];
      if(withReplies){
        const context=TACreationAssist.quickContext(virtual,{characterId:virtual.characters[0].id,
          bookId:virtual.worldBooks[0].id,scope:'relevant'},inputs.brief);
        plans.push(plan('quick',{name:'Call',replies:[{label:'Hi',message:'Hello!'}]},context));
      }
      await TAStudioDrafts.keep(card);
      await TAStudioDrafts.keep(world);
      sessionStorage.setItem('realmweave-studio.v2',JSON.stringify({mode:'create',creationBatchId:batchId,...inputs,plans}));
      return world.id;
    },batchId,withReplies);
    await open('studio');
    return '[data-plan="'+worldId+'"]';
  }
  await seedBatch('append',false);
  await click('[data-adopt-bundle="append"]');
  await wait(()=>!!document.querySelector('[data-bundle-open]'),'first linked adoption');
  await open('characters');
  await click('[data-act=view-edit]');
  assert.ok(await run(()=>document.querySelector('#attach-book').value));
  const added=await run(async()=>{
    const select=document.querySelector('#attach-book');
    select.value='';select.dispatchEvent(new Event('change',{bubbles:true}));
    await TAUI.flush();
    const key='realmweave-studio.v2', saved=JSON.parse(sessionStorage.getItem(key));
    saved.modules=['backup','memory'];
    const kinds=NIJANCreation.modulesToRun(saved.modules,saved.plans);
    const {virtual}=NIJANCreation.stageDrafts(TAUI.state.lib,saved.plans,kinds);
    const extra={backup:{note:'Notes'},memory:{html:'<section><h2>Past</h2></section>'}};
    for(const k of kinds)saved.plans.push(TACreativeBatch.plan(virtual,k,{[k]:extra[k]},{},
      {batchId:'append',inputs:{modules:saved.modules,brief:saved.brief}}));
    sessionStorage.setItem(key,JSON.stringify(saved));
    return kinds.sort();
  });
  assert.deepEqual(added,['backup','memory']);
  await open('studio');
  const binding=()=>run(()=>TAUI.state.lib.characters[0].embeddedBookId);
  assert.equal(await binding(),'');
  await click('[data-adopt-bundle="append"]');
  await wait(()=>TAUI.state.lib.settings.backupNote==='Notes','second adoption');
  await open('characters');
  assert.equal(await binding(),'');

  // A skipped source stays skipped across reloads. Restoring it must persist as well.
  const world=await seedBatch('skip',true);
  const toggle=world+' [data-reject-one]';
  async function setSkipped(expected){
    await click(toggle);
    await wait((s,value)=>!!document.querySelector(s+' .ai-change.rejected')===value,'saved draft choice',world,expected);
  }
  await setSkipped(true);
  await open('studio');
  assert.ok(await run(s=>!!document.querySelector(s+' .ai-change.rejected'),world));
  await setSkipped(false);
  await open('studio');
  assert.ok(await run(s=>!!document.querySelector(s+' .ai-change:not(.rejected)'),world));
  await setSkipped(true);
  const single=await run(()=>{
    const plans=JSON.parse(sessionStorage.getItem('realmweave-studio.v2')).plans;
    return plans.find(plan=>plan.task==='create:quick').id;
  });
  await click('[data-apply-one="'+single+'"]');
  await wait(()=>[...document.querySelectorAll('.toast-message')].some(el=>
    el.textContent.includes(TAUI.t('参考作品或条目已移除。请重新选择参考资料，再生成这套回复。'))),'individual adoption rejects dangling sources');
  assert.equal(await run(()=>TAUI.state.lib.quickReplySets.length),0);
  await click('[data-adopt-bundle="skip"]');
  await wait(()=>!!TAUI.state.lib.quickReplySets.length,'adopt without the world book');
  await open('quick');
  const links=await run(()=>{
    const lib=TAUI.state.lib,ref=lib.quickReplySets[0].workSource;
    return [lib.worldBooks.length,TAStore.sameId(ref.characterId,lib.characters[0].id),
      TAStore.hasReplySources(lib,ref),!!document.querySelector('[data-reply-missing]')];
  });
  assert.deepEqual(links,[0,true,true,false]);

  // Both export paths should produce the same book, even after a lossless JSON edit.
  await run(async()=>{
    const lib=TAStore.emptyLibrary();
    const embedded={name:'Bay',entries:[{id:0,keys:['Bell'],comment:'Pier',content:'At dawn.',
      case_sensitive:true,priority:17,use_regex:true,vendor:{label:'X'}}]};
    lib.worldBooks=[{...TAFolderImport.makeBook(embedded,'Bay',true),id:0}];
    lib.characters=[{...TACharacterEditor.create(),id:'mira',name:'Mira',embeddedBookId:'0'}];
    await TAUI.commitLibrary(lib,[],true);
  });
  await open('characters');
  await click('[data-act=view-edit]');
  const attached=async selector=>JSON.parse((await download(selector)).bytes).data.character_book;
  const editor=await attached('[data-act=json]');
  assert.equal(editor.entries.length,1);
  await run(()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'k',ctrlKey:true,bubbles:true})));
  await input('#workspace-command-input','导出角色卡 JSON Mira');
  assert.deepEqual(await attached('#ws-result-0'),editor);
  await open('lore');
  await click('#json-back');
  await wait(async()=>!!(await TAHistory.list('worldBooks',0)).length,'world JSON conversion saved');
  await open('characters');
  const entry=(await attached('[data-act=json]')).entries[0];
  assert.deepEqual([entry.case_sensitive,entry.priority,entry.use_regex,entry.vendor?.label],[true,17,true,'X']);

  // Link import, file import, backup metadata and sync share the renderer's format adapters.
  const metadata=await run(async()=>{
    const credit={author:{name:'A'},postUrl:'https://example.org/post',license:{status:'personal'}};
    const file={name:'Bay',entries:{0:{uid:0,key:['Pier'],content:'Dawn'}}};
    const legacy={...file,originalData:{extensions:{quilvori_source:credit},entries:[
      {id:0,keys:['Pier'],content:'Dawn',extensions:{realmweave_category:'location'}}]}};
    const out=TAFormats.bookToWorldInfo(TAFolderImport.makeBook(legacy,'Bay'));
    const base={...file,extensions:{quilvori_source:credit}};
    const bytes=data=>new TextEncoder().encode(JSON.stringify(data));
    const data=await TALinkImport.prepare({url:'https://example.org/Bay.json',bytes:bytes(base)});
    const lib=TAStore.emptyLibrary(),item=TALinkImport.plan(lib,data,'Bay').operations[0].value;
    item.entries[0].content='Local edit';
    const synced=TAWorldSync.resolve(TAWorldSync.review(base,item,file,'Bay.json')).book;
    lib.worldBooks=[synced];
    const card=bytes({spec:'chara_card_v2',data:{name:'Mira',description:'Keeper',character_version:3}});
    const link=await TALinkImport.prepare({url:'https://example.org/Mira.json',bytes:card},{kind:'character'});
    return {author:out.extensions?.quilvori_source?.author.name,license:out.originalData.extensions.quilvori_source?.license.status,
      category:out.entries[0].extensions?.realmweave_category,matched:TAStore.sameId(TALinkImport.findExisting(lib,data)?.id,item.id),
      versions:[TAFolderImport.parseCard({name:'Mira.json'},card).card.character_version,link.character.character_version]};
  });
  assert.deepEqual(metadata,{author:'A',license:'personal',category:'location',matched:true,versions:[3,3]});
  console.log('Library workflows passed: backup UIDs, adoption choices, reply links, card downloads, metadata and link imports.');
});
