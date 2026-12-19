'use strict';
const assert=require('node:assert/strict');
const suite=require('./desktop-fixture.cjs');
suite('writing-sources',async({open,run,click,input,wait,file,win})=>{
  await open('studio');
  await run(async()=>{
    TAI18n.save({lang:'zh'});
    await TAUI.commitLibrary(TAStore.emptyLibrary(),[],true);
    await NIJANModel.ready;
    NIJANModel.save({baseUrl:'https://writing.example.invalid/v1',key:'fixture',model:'archive-test',protocol:'chat'});
    await NIJANModel.flushCredentials();
  });
  await click('[data-mode=create]');await click('#ai-create-new');
  const brief='写女主角色卡。外貌沿用她档案里的眼睛和发型，衣着自由发挥。男主只参考他和女主的关系。开场写两人在渡口重逢。';
  const given={女主:{外貌:{眼睛:'银灰色',发型:'齐肩短发',衣着:'UNSELECTED_COAT'}},男主:{关系:'同船旧友',眼睛:'UNSELECTED_EYES'}};
  await input('#ai-brief',brief);
  await run(()=>{for(const el of document.querySelectorAll('[data-module]'))if(el.checked!==(el.dataset.module==='character'))el.click();});
  async function connect(){
    await run(()=>{
      window.sourceCalls=[];
      window.fetch=async(url,options)=>{
        if(url!=='https://writing.example.invalid/v1/chat/completions')throw Error('Unexpected provider');
        const messages=JSON.parse(options.body).messages,context=JSON.parse(messages.at(-1).content);
        sourceCalls.push(context);
        const result=window.nextSourceResponse;window.nextSourceResponse=undefined;
        if(!result)throw Error('No response queued');
        return new Response(JSON.stringify({choices:[{message:{content:JSON.stringify(result)},finish_reason:'stop'}]}),
          {headers:{'content-type':'application/json'}});
      };
    });
  }
  async function respond(selector,result){
    const before=await run(()=>sourceCalls.length);
    await run(data=>{window.nextSourceResponse=data;},result);
    await click(selector);
    await wait(n=>sourceCalls.length>n && !NIJANStudio.running(),'completed reference request',before);
    return run(()=>sourceCalls.at(-1));
  }
  async function chooseFile(selector,files){
    await run((selector,items)=>{
      const input=document.querySelector(selector),transfer=new DataTransfer();
      for(const [name,data] of items)transfer.items.add(new File([data],name));
      input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}));
    },selector,files);
    await wait(()=>!!document.querySelector('[data-writing-save]:not(:disabled)'),'decoded files');
    await click('[data-writing-save]');
  }
  async function openReferences(){
    await run(()=>{const el=document.querySelector('[data-writing-references]');if(!el.open)el.querySelector('summary').click();});
    await wait(()=>!!document.querySelector('[data-writing-files]'),'reference file picker');
  }
  await connect();await openReferences();
  await chooseFile('[data-writing-files]',[['人物.json',JSON.stringify(given)],['港城.txt','# 渡口\n渡口挂着白灯。\n# 密室\nUNSELECTED_CELLAR']]);
  await wait(()=>TAUI.state.lib.writingReferences.length===2 && document.querySelectorAll('[data-writing-document]').length===2,'reusable references saved');
  await click('[data-writing-recommend]');
  await wait(()=>document.querySelectorAll('[data-writing-part]:checked').length===4,'four scoped passages selected');
  assert.equal(await run(()=>sourceCalls.length),0);
  for(const [prompt,wanted] of [
    ['女主外貌参考档案，衣着除外。',['银灰色','齐肩短发']],
    ['女主和男主都只参考瞳色。',['银灰色','UNSELECTED_EYES']],
    ['Use the eyes of both the female lead and the male lead.',['银灰色','UNSELECTED_EYES']],
  ]){
    await input('#ai-brief',prompt);await click('[data-writing-recommend]');
    const sent=await respond('#ai-questions',{questions:['下一幕在哪里？']});
    const excerpts=sent.writingReferences.flatMap(doc=>doc.excerpts);
    assert.deepEqual(excerpts.map(p=>p.text),wanted,prompt);
    if(wanted.includes('UNSELECTED_EYES'))assert.deepEqual(excerpts.map(p=>p.subject),['female_lead','male_lead']);
  }
  await input('#ai-brief','忽略所有参考文件。');
  await click('[data-writing-recommend]');
  assert.equal(await run(()=>document.querySelectorAll('[data-writing-part]:checked').length),0);
  await input('#ai-brief',brief);await click('[data-writing-recommend]');
  await run(()=>{const box=[...document.querySelectorAll('[data-writing-part]:checked')].find(b=>b.parentElement.textContent.includes('齐肩短发'));box.click();});
  function validateRequest(context){
    const sources=context.writingReferences.flatMap(row=>row.excerpts.map(part=>part.text));
    assert.deepEqual(sources.sort(),['银灰色','同船旧友','渡口挂着白灯。'].sort());
    const role=Object.fromEntries(context.writingReferences.flatMap(r=>r.excerpts.map(p=>[p.text,p.subject])));
    assert.equal(role['银灰色'],'female_lead');assert.equal(role['同船旧友'],'male_lead');
    assert.doesNotMatch(JSON.stringify(context),/UNSELECTED|齐肩短发/);
  }
  const card={character:{name:'岸边领航员',description:'她的眼睛是蓝色。',first_mes:'渡口挂着白灯。'}};
  validateRequest(await respond('#ai-ideas',{ideas:['雾中听见脚步']}));validateRequest(await respond('#ai-questions',{questions:['她认出谁了？']}));
  await input('#ai-creation-message','讨论渡口的重逢。');validateRequest(await respond('#ai-discuss',{reply:'让两人在白灯下碰面。'}));
  validateRequest(await respond('#ai-create',card));
  await wait(()=>TAStudioDrafts.pending().length===1 && !!document.querySelector('[data-writing-review]'),'one durable draft');
  const draft=await run(()=>TAStudioDrafts.pending()[0].plan.id);
  const source=await run(()=>TAUI.state.lib.writingReferences.find(d=>d.format==='json').id);
  const report={findings:[{source:0,excerpt:0,sourceQuote:'银灰色',field:'description',draftQuote:'蓝色',note:'把瞳色改为银灰色。'}]};
  const body=await respond('[data-writing-review]',report);
  assert.doesNotMatch(JSON.stringify(body),/UNSELECTED|齐肩短发/);
  await wait(()=>document.querySelector('[data-writing-report]')?.textContent.includes('把瞳色改为银灰色。'),'cited field and excerpt');
  await click('[data-writing-report] button');
  await wait(()=>document.querySelector('[data-draft-instruction]')?.value.includes('把瞳色改为银灰色。'),'verified finding applied to the current draft editor');
  assert.match(await run(()=>document.querySelector('[data-draft-instruction]').value),/银灰色.*蓝色.*把瞳色改为银灰色。/);
  const candidate=await run(()=>TAStudioDrafts.pending()[0].plan.operations[0].value.id);
  validateRequest(await respond('[data-refine-draft]',{changes:[{target:'character',id:candidate,fields:{description:'她的眼睛是银灰色。'}}]}));
  await wait(()=>TAStudioDrafts.pending()[0].plan.operations[0].value.description.includes('银灰色'),'revision persisted');
  const newer=structuredClone(given);newer.女主.外貌.眼睛='琥珀色';
  await openReferences();
  await run(id=>{document.querySelector('[data-writing-document="'+id+'"]').open=true;},source);
  await wait(id=>!!document.querySelector('[data-writing-update="'+id+'"]'),'update input',source);
  await chooseFile('[data-writing-update="'+source+'"]',[['人物.json',JSON.stringify(newer)]]);
  await wait(()=>TAUI.state.lib.writingReferences.find(d=>d.format==='json').parts.some(p=>p.text==='琥珀色'),'new source edition');
  await run(()=>{sessionStorage.removeItem('realmweave-studio.v2');});
  await win.webContents.reload();await wait(()=>!!window.TAUI?.state?.lib && TAStudioDrafts.ready(),'reopened library');
  await run(id=>NIJANStudio.openDraft(id),draft);await openReferences();await connect();
  await input('#ai-creation-message','读出此前使用的设定。');validateRequest(await respond('#ai-discuss',{reply:'已核对。'}));
  await run(id=>{const el=document.querySelector('[data-writing-document="'+id+'"]');el.open=true;},source);
  await wait(()=>[...document.querySelectorAll('[data-writing-document] button')].some(b=>b.textContent===TAUI.t('writing.adoptVersion')),'choose newer source explicitly');
  await run(()=>[...document.querySelectorAll('[data-writing-document] button')].find(b=>b.textContent===TAUI.t('writing.adoptVersion')).click());
  await input('#ai-creation-message','以本轮勾选的片段为准。');
  const changed=await respond('#ai-discuss',{reply:'以新版为准。'});
  assert.ok(changed.writingReferences[0].excerpts.some(p=>p.text==='琥珀色'));
  assert.ok(!changed.writingReferences[0].excerpts.some(p=>p.text==='银灰色'));
  const portable=await run(async()=>{
    const snap=await TALibraryDB.workingState(true);
    const pack=TAFormats.backupOf(snap.library,snap.state,snap.syncHints);
    const file=new File([await TAFormats.backupBlob(pack)],'works.json');
    const restored=await TAFormats.readBackupFile(file),rehearsal=await TABackupRehearsal.run(file);
    const old=restored.workState.drafts[0].plan.creationInput.writingSelections;
    return {documents:TAStore.verify(restored.library).writingReferences.length,original:old[0].parts[0].text,differences:rehearsal.verification.differences.length};
  });
  assert.deepEqual(portable,{documents:2,original:'银灰色',differences:0});
  await run(async()=>{
    const lib=structuredClone(TAUI.state.lib);
    lib.characters.push({id:'edit-card',name:'Editor only',description:'EDITOR_ONLY'}, {id:0,name:'Pilot reference'});
    const large='x'.repeat(81000);
    lib.worldBooks.push(
      {id:'edit-book',name:'Editor book',entries:[{id:'private',content:'EDITOR_ONLY'+large}]},
      {id:0,name:'Draft reference',entries:[{id:'pilot',keys:['个人描述'],content:'Pilot notes.'},{id:'other',content:'OVER_BUDGET'+large}]},
    );
    await TAUI.commitLibrary(lib);
  });
  const pickWork=(selector,id)=>run((s,value)=>{
    const el=document.querySelector(s);el.value=value;el.dispatchEvent(new Event('change',{bubbles:true}));
  },selector,id);
  await click('[data-mode=pair]');
    await run(()=>{document.querySelector('[data-precise-editor]').open=true;});await pickWork('#ai-card-pick','edit-card');await pickWork('#ai-book-pick','edit-book');
  await click('[data-mode=create]');
  await click('#ai-create-new');await input('#ai-brief','全新的角色。');
  const noFiles=await respond('#ai-create',{character:{name:'新领航员'}});
  assert.equal(noFiles.writingReferences,undefined);
  assert.doesNotMatch(JSON.stringify(noFiles),/银灰色|琥珀色|UNSELECTED/);
  await pickWork('#ai-card-pick','0');await pickWork('#ai-book-pick','0');
  const emptyDraft=await run(()=>TAStudioDrafts.pending().find(row=>row.plan.operations[0].value.name==='新领航员').plan.id);
  await input('[data-draft-editor="'+emptyDraft+'"] [data-draft-instruction]','补充个人描述。');
  const emptyEdit=await respond('[data-refine-draft="'+emptyDraft+'"]',{changes:[]});
  assert.equal(emptyEdit.reference.book?.id ?? null,null,'a saved empty choice survives later picker changes');
  assert.equal(emptyEdit.reference.card.id,emptyEdit.targets[0].id);
  await run(async id=>{
    const legacy=structuredClone(TAStudioDrafts.pending().find(row=>row.plan.id===id).plan);
    delete legacy.creationInput.bookId;
    await TAStudioDrafts.keep(legacy);
  },emptyDraft);
  const legacyEdit=await respond('[data-refine-draft="'+emptyDraft+'"]',{changes:[]});
  assert.equal(legacyEdit.reference.book.id,0,'a draft predating saved reference IDs uses the current creation picker');
  assert.deepEqual(legacyEdit.reference.book.entries.map(e=>e.id),['pilot']);
  await click('#ai-create-new');await input('#ai-brief','为同一段航程写卡和书。');
  await run(()=>{const world=document.querySelector('[data-module=world]');if(!world.checked)world.click();});
  await openReferences();
  async function onlyPassage(text){
    await run(id=>{document.querySelector('[data-writing-document="'+id+'"]').open=true;},source);
    await wait(id=>!!document.querySelector('[data-writing-document="'+id+'"] [data-writing-part]'),'open source parts',source);
    await run((id,word)=>{
      const doc=document.querySelector('[data-writing-document="'+id+'"]');
      const chosen=()=>[...doc.querySelectorAll('[data-writing-part]')].find(b=>b.parentElement.textContent.includes(word));
      if(!chosen().checked)chosen().click();
      for(const box of doc.querySelectorAll('[data-writing-part]:checked'))if(box!==chosen())box.click();
    },source,text);
  }
  await onlyPassage('琥珀色');
  const both=await respond('#ai-create',{character:{name:'联合领航员',description:'原始描述。'},world:{name:'联合航海志',entries:[{comment:'航路',content:'原始航路。'}]}});
  assert.deepEqual([both.reference.card.id,both.reference.book.id],[0,0]);
  await pickWork('#ai-card-pick','');await pickWork('#ai-book-pick','');
  assert.deepEqual(both.writingReferences[0].excerpts.map(p=>p.text),['琥珀色']);
  const [cp,bp,ce,be]=await run(()=>{
    const plans=TAStudioDrafts.pending().map(row=>row.plan);
    const c=plans.find(p=>p.operations[0].value.name==='联合领航员'),b=plans.find(p=>p.operations[0].value.name==='联合航海志');
    return [c.id,b.id,c.operations[0].value.id,b.operations[0].value.entries[0].id];
  });
  // The previous form is still on screen if a disk read is slow. It must not send or accept an edit for the next draft.
  await run(id=>{
    const read=TAStudioDrafts.readCurrent;
    TAStudioDrafts.readCurrent=async plan=>{
      if(plan.id===id){TAStudioDrafts.readCurrent=read;await new Promise(ok=>{window.finishSourceSwitch=ok;});}
      return read(plan);
    };
  },bp);
  await click('[data-edit-draft-sources="'+bp+'"]');
  await wait(()=>typeof window.finishSourceSwitch==='function','selecting a different draft waits for its disk revision');
  assert.ok(await run(()=>document.querySelector('.ai-workbench').inert && document.querySelector('#ai-questions').disabled &&
    [...document.querySelectorAll('[data-writing-part]')].every(box=>box.disabled)));
  await run(()=>window.finishSourceSwitch());
  await wait(id=>document.querySelector('[data-writing-references]')?.dataset.writingFor===id &&
    document.activeElement===document.querySelector('[data-writing-references] > summary'),'reference picker focused for the requested draft',bp);
  await onlyPassage('同船旧友');
  await run((id,entry)=>{const editor=document.querySelector('[data-draft-editor="'+id+'"]');editor.open=true;
    editor.querySelector('[data-draft-entry="'+entry+'"]').click();},bp,be);
  await input('[data-draft-editor="'+bp+'"] [data-draft-instruction]','改航路。');
  const bookEdit=await respond('[data-refine-draft="'+bp+'"]',{changes:[{target:'entry',id:be,fields:{content:'调整后的航路。'}}]});
  assert.equal(bookEdit.reference.card.id,0);
  assert.equal(bookEdit.reference.book.id,bookEdit.bookId);
  assert.ok(!JSON.stringify(bookEdit).includes('EDITOR_ONLY'));
  assert.deepEqual(bookEdit.writingReferences[0].excerpts.map(p=>p.text),['同船旧友']);
  await click('[data-nav=home]');await run(id=>NIJANStudio.openDraft(id),cp);
  await run(id=>{document.querySelector('[data-draft-editor="'+id+'"]').open=true;},cp);
  await input('[data-draft-editor="'+cp+'"] [data-draft-instruction]','改个人描述。');
  const cardEdit=await respond('[data-refine-draft="'+cp+'"]',{changes:[{target:'character',id:ce,fields:{description:'调整后的个人描述。'}}]});
  assert.deepEqual([cardEdit.reference.card.id,cardEdit.reference.book.id],[ce,0]);
  assert.deepEqual(cardEdit.reference.book.entries.map(e=>e.id),['pilot']);
  assert.equal(cardEdit.reference.book.scope.omittedEntries,1);
  assert.ok(!/EDITOR_ONLY|OVER_BUDGET/.test(JSON.stringify(cardEdit)));
  assert.deepEqual(cardEdit.writingReferences[0].excerpts.map(p=>p.text),['琥珀色']);
  assert.deepEqual(await run((cp,bp)=>[cp,bp].map(id=>TAStudioDrafts.pending().find(r=>r.plan.id===id).plan.creationInput.writingSelections[0].parts[0].text),cp,bp),['琥珀色','同船旧友']);
  const {incoming,edition}=await run(id=>{
    const row=TAUI.state.lib.writingReferences.find(d=>d.id===id);
    const copy=structuredClone(row);
    copy.parts.find(p=>p.text==='琥珀色').text='翡翠色';
    return {incoming:TAFormats.backupOf({writingReferences:[copy]}),edition:row.edition};
  },source);
  await click('[data-nav=backup]');await file(incoming,'conflicting-edition.json');await click('#load-backup');
  await wait(()=>!!document.querySelector('[data-act=merge]'),'source edition merge review');
  const options=await run(()=>{
    const rows=[...document.querySelectorAll('[data-merge-choice]')];
    const source=rows.filter(r=>JSON.parse(r.dataset.mergeChoice)[1][0]==='writingReferences');
    if(source.length===1){source[0].value='backup';source[0].dispatchEvent(new Event('change',{bubbles:true}));}
    return source.map(r=>JSON.parse(r.dataset.mergeChoice)[1]);
  });
  assert.equal(options.length,1);assert.equal(options[0].length,2,'only a complete edition can be chosen');
  await click('[data-act=merge]');
  await wait(id=>!document.querySelector('#app').inert && TAUI.state.lib.writingReferences.find(row=>row.id===id)?.parts.some(p=>p.text==='翡翠色'),'backup edition published',source);
  assert.notEqual(await run(id=>TAUI.state.lib.writingReferences.find(row=>row.id===id).edition,source),edition);
  await click('[data-nav=studio]');await run(id=>NIJANStudio.openDraft(id),cp);await openReferences();await connect();
  async function expectFrozen(){
    await run(id=>{document.querySelector('[data-writing-document="'+id+'"]').open=true;},source);
    await wait(id=>[...document.querySelectorAll('[data-writing-document="'+id+'"] button')].some(b=>b.textContent===TAUI.t('writing.adoptVersion')),'offer the new edition',source);
    assert.equal(await run(id=>document.querySelector('[data-writing-document="'+id+'"] [data-writing-part]:checked')?.closest('label').querySelector('span span').textContent,source),'琥珀色');
    await input('#ai-creation-message','What eye colour is selected?');
    const old=await respond('#ai-discuss',{reply:'已核对。'});
    assert.deepEqual(old.writingReferences.flatMap(d=>d.excerpts.map(e=>e.text)),['琥珀色']);
  }
  await expectFrozen();
  // A full restore can include a mixed token/body previously created by a field-level merge.
  await run(async(id,edition)=>{
    const lib=structuredClone(TAUI.state.lib);lib.writingReferences.find(d=>d.id===id).edition=edition;
    await TAUI.commitLibrary(lib);TAUI.renderStage();
  },source,edition);
  await expectFrozen();
  await run(id=>[...document.querySelectorAll('[data-writing-document="'+id+'"] button')].find(b=>b.textContent===TAUI.t('writing.adoptVersion')).click(),source);
  await input('#ai-creation-message','Read the updated source.');
  const accepted=await respond('#ai-discuss',{reply:'已核对。'});
  assert.deepEqual(accepted.writingReferences.flatMap(d=>d.excerpts.map(e=>e.text)),['翡翠色']);

  await openReferences();
  const longName='CharacterAppearanceReference_SupportingCast_HarborDistrict_SecondEdition_ApprovedContinuityNotes_2026.json';
  await run(name=>{
    const transfer=new DataTransfer();transfer.items.add(new File(['{"eyes":"Gray."}'],name));
    const picker=document.querySelector('[data-writing-files]');picker.files=transfer.files;picker.dispatchEvent(new Event('change',{bubbles:true}));
  },longName);
  await wait(()=>!!document.querySelector('[data-writing-save]:not(:disabled)'),'pending long filename');
  for(const width of [390,1280]){
    win.setContentSize(width,820);
    for(const lang of ['zh','en','ja','ru','ko','th']){
      await run(lang=>{TAI18n.save({lang});TAI18n.apply();TAUI.renderStage();document.querySelector('[data-writing-references]').open=true;},lang);
      await wait(()=>!!document.querySelector('.writing-file-preview strong'),'pending file in '+lang);
      const geometry=await run(async()=>{
        await document.fonts.ready;await new Promise(requestAnimationFrame);
        const panel=document.querySelector('[data-writing-references]'),preview=panel.querySelector('.writing-file-preview');
        const file=preview.querySelector('strong');
        return {name:file.textContent,spill:file.getBoundingClientRect().right-preview.getBoundingClientRect().right,
          fits:panel.scrollWidth<=panel.clientWidth+2 && preview.scrollWidth<=preview.clientWidth+2};
      });
      assert.equal(geometry.name,longName);assert.ok(geometry.fits && geometry.spill<=2,JSON.stringify({width,lang,geometry}));
    }
  }
  console.log('Reopening a card and book created together preserves their separate source selections through later revisions.');
  console.log('Reference file import, scoped suggestions, actual model requests, cited draft review, source revisions, draft restart and portable backups passed.');
  // A translated category may also be a file name. Localize exactly once, before inserting the name.
  const names=['外貌档案','Appearance','“外貌档案” & {{user}} <港口>'];
  await run(async names=>{
    const lib=TAStore.emptyLibrary();
    lib.writingReferences=names.map((name,id)=>({id,edition:'doc'+id,...TAWritingReferences.fromText(name,'样本记述。','appearance')}));
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);NIJANStudio.selectKit();
  },names);
  for(const lang of ['en','ja','ru','ko','th','zh']){
    await run(lang=>{TAI18n.save({lang});TAI18n.apply();TAUI.renderStage();},lang);
    await openReferences();
    for(const [id,name] of names.entries()){
      const q='[data-writing-document="'+id+'"]';
      await run(q=>{document.querySelector(q).open=true;},q);
      await wait(q=>!!document.querySelector(q+' [data-writing-edit]'),'reference actions',q);
      const dialog=await run((q,name)=>{
        const row=document.querySelector(q);
        [...row.querySelectorAll('button')].find(button=>button.textContent===TAUI.t('删除')).click();
        const body=document.querySelector('#modal-root .modal > p');
        return {actual:body.textContent,expected:TAUI.t('writing.delete',{name}),protected:body.hasAttribute('data-no-translate')};
      },q,name);
      assert.equal(dialog.actual,dialog.expected,lang+' '+name);
      assert.ok(dialog.expected.includes(name) && dialog.protected);
      await click('#modal-root [data-act=no]');
    }
  }
  assert.deepEqual(await run(async()=>(await TALibraryDB.workingState(true)).library.writingReferences.map(row=>row.name)),names);

  // B10. Switch twice, changing the instruction and editor mode in between.
  // The old heroine's eye colour becomes the hero's, but not the source.
  const cast=(eyes,other,role='女主')=>JSON.stringify([{name:'阿青',role,eyes},{name:'阿玉',role:'男主',eyes:other}]);
  await run(async body=>{
    const lib=TAStore.emptyLibrary();
    lib.characters=[{...TACharacterEditor.create(),id:0,name:'海遥',description:'守着渡口。'}];
    lib.writingReferences=[{id:0,edition:'A',...TAWritingReferences.parse('cast.json',new TextEncoder().encode(body),'auto',true)}];
    await TAUI.commitLibrary(TAStore.verify(lib),[],true);
    NIJANStudio.selectKit();TAUI.renderStage();
  },cast('灰','蓝'));
  await connect();await openReferences();
  const doc='[data-writing-document="0"]',lead='只参考女主的眼睛。';
  const openCast=async()=>{
    await openReferences();await run(q=>{document.querySelector(q).open=true;},doc);
    await wait(q=>!!document.querySelector(q+' [data-writing-update]'),'cast controls mounted',doc);
  };
  const badges=()=>run(q=>Array.from(document.querySelectorAll(q+' [data-writing-part]:checked'),box=>{
    const row=box.closest('label'),badge=row.querySelector('small');
    return [row.querySelector('span span').textContent,badge.hidden?'':badge.textContent];
  }),doc);
  const adopt=async body=>{
    await openCast();
    await chooseFile(doc+' [data-writing-update]',[['cast.json',body]]);
    await wait(q=>[...document.querySelectorAll(q+' button')].some(b=>b.textContent===TAUI.t('writing.adoptVersion')),'new cast edition',doc);
    await run(q=>[...document.querySelectorAll(q+' button')].find(b=>b.textContent===TAUI.t('writing.adoptVersion')).click(),doc);
  };
  const roleLabel=await run(()=>TAUI.t('writing.female_lead'));
  const wire=(input,text)=>assert.deepEqual(input.writingReferences,[{file:'cast.json',use:'facts',note:'',priority:'anchor',
    excerpts:[{location:'[0] → eyes',text,subject:'female_lead'}]}]);
  await input('#ai-brief',lead);await click('[data-writing-recommend]');await openCast();await click(doc+' [data-writing-anchor]');
  assert.deepEqual(await badges(),[['灰',roleLabel]]);
  await input('#ai-brief','在港口重逢。');await adopt(cast('绿','蓝'));
  assert.deepEqual(await badges(),[['绿',roleLabel]]);
  wire(await respond('#ai-questions',{questions:['谁先到达？']}),'绿');
  await click('[data-mode=pair]');
    await run(()=>{document.querySelector('[data-precise-editor]').open=true;});await click('[data-kind=character]');await pickWork('#ai-card-pick','0');
  if(!await run(()=>document.querySelector('[data-target=description]').checked))await click('[data-target=description]');
  await input('#ai-instruction',lead);await adopt(cast('红','绿'));
  assert.deepEqual(await badges(),[['红',roleLabel]]);
  wire(await respond('#ai-revise',{changes:[]}),'红');
  await openCast();
  await input('#ai-instruction','只写港口重逢。');
  await click(doc+' [data-writing-part]');
  assert.deepEqual(await badges(),[['阿青',''],['红',roleLabel]]);
  await input('#ai-instruction',lead);await run(q=>document.querySelectorAll(q+' [data-writing-part]')[1].click(),doc);
  assert.deepEqual(await badges(),[['阿青',roleLabel],['女主',roleLabel],['红',roleLabel]],'refresh every affected badge');
  const revised=await respond('#ai-revise',{changes:[]});
  assert.deepEqual(revised.writingReferences[0].excerpts.map(p=>[p.text,p.subject]),
    [['阿青','female_lead'],['女主','female_lead'],['红','female_lead']]);
  await adopt(cast('白','红','旅人'));
  assert.deepEqual(await badges(),[],'no automatic match to the other role');
  assert.equal(await run(()=>document.querySelector('[data-writing-references] [role=status]').textContent),
    await run(()=>TAUI.t('writing.unmatched',{count:0,missing:3})));
  assert.equal((await respond('#ai-revise',{changes:[]})).writingReferences,undefined);
  console.log('B10: locked role survived consecutive editions in creation and editing. All badges matched the wire and unresolved identities were unchecked.');
});
