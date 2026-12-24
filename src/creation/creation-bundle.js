/* Prepare one reversible proposal from the reviewed drafts, without touching the live library. */
(function(root){
  'use strict';
  const modules=['character','world','status','regex','quick'];
  const eligible=op=>!op.applied && !op.rejected;
  const pending=plan=>plan.task.startsWith('create:') && plan.operations.some(eligible);
  function adoptions(lib,plans,previous){
    const {byId,sameId}=root.TAStore;
    // Closing an adopted preview leaves its book/card in the library. Reserve
    // the link until Undo or until a different work is actually adopted.
    const bound={characterId:byId(lib.characters,previous.characterId)?.id ?? null,
      bookId:byId(lib.worldBooks,previous.bookId)?.id ?? null,
      statusId:byId(lib.regexScripts,previous.statusId)?.id ?? null,
      regexIds:previous.regexIds.filter(id=>byId(lib.regexScripts,id))};
    const names=[];
    for(const plan of plans)for(const op of plan.operations){
      const kind=op.path[0];
      if(op.kind!=='add' || !op.applied || !Array.isArray(lib[kind]))continue;
      const item=byId(lib[kind],op.value.id);
      if(!item)continue;
      if(kind==='characters')bound.characterId=item.id;
      if(kind==='worldBooks')bound.bookId=item.id;
      if(kind==='regexScripts'){
        if(plan.task==='create:status')bound.statusId=item.id;
        else if(!bound.regexIds.some(id=>sameId(id,item.id)))bound.regexIds.push(item.id);
      }
      if(item.name || item.scriptName)names.push(item.name || item.scriptName);
    }
    const ready=(bound.characterId!=null || bound.bookId!=null) && !plans.some(pending);
    return {bound,names,status:ready?'adopted':'draft_ready'};
  }
  function prepare(lib,plans,batchId,t,choice='migrate'){
    return assemble(lib,plans,batchId,t,false,choice);
  }
  // A partially adopted batch has two sources of IDs. Never assemble a
  // proposal against a different live work from the one bound to the session.
  function checkBindings(lib,plans,batchId,bound){
    if(!bound)return;
    const store=root.TAStore;
    for(const plan of plans){
      if(!store.sameId(plan.batchId,batchId) || !plan.task.startsWith('create:'))continue;
      for(const op of plan.operations){
        if(plan.task==='create:quick' && eligible(op)){
          const link=op.value?.workSource;
          for(const [key,choice] of [['characterId','cardId'],['bookId','bookId']]){
            const expected=store.idKey(plan.creationInput?.[choice]) ?? bound[key];
            if(expected!=null && store.idKey(link?.[key])!==undefined && !store.sameId(expected,link[key]))
              throw Error('资料库已变化，请重新打开。');
          }
        }
        if(!op.applied || op.kind!=='add')continue;
        const collection=op.path[0];
        const ids=collection==='characters'?[bound.characterId]:collection==='worldBooks'?[bound.bookId]:
          collection==='regexScripts'?(plan.task==='create:status'?[bound.statusId]:bound.regexIds):null;
        if(ids && (!ids.some(id=>store.sameId(id,op.value.id)) || !store.byId(lib[collection],op.value.id)))
          throw Error('资料库已变化，请重新打开。');
      }
    }
  }
  const sectionNames={style:'文风',pov:'人称和视角',bond:'关系边界',safe:'安全词和停止条件',
    format:'输出格式',r18:'sections.r18Name',nsfw:'sections.nsfwName'};
  function sectionConflicts(lib,ops){
    return ops.filter(op=>{
      if(!eligible(op) || op.kind!=='set' || op.path?.length!==1 || op.path[0]!=='sections')return false;
      const live=lib?.sections?.[op.field];
      return live && (live.on===true || String(live.custom || '').trim() || String(live.text || '').trim()) &&
        !root.NIJANAI.same(live,op.after);
    });
  }
  // Keep the proposals untouched until the write succeeds. A kept field is
  // still available for later review, a skipped field is no longer pending.
  async function resolveSectionConflicts(lib,ops,t,plans){
    const conflicts=sectionConflicts(lib,ops),excludedKeys=new Set(),skipped=new Set();
    const result={excludedKeys,skipped};
    if(!conflicts.length)return result;
    const ui=root.TAUI,owner=root.TALibraryDB?.identity?.(),revision=ui.editingRevision?.();
    const before=structuredClone({sections:lib.sections,plans});
    const content=document.createElement('div'),controls=new Map();
    content.className='stack qv-section-review';
    function column(section,label){
      const box=document.createElement('div'),title=document.createElement('strong'),value=document.createElement('p');
      title.textContent=t(label)+' · '+t(section.on?'sections.enabled':'sections.disabled');
      value.dataset.noTranslate='';
      value.textContent=String(section.custom || '').trim()?section.custom:section.text || '—';
      box.append(title,value);
      return box;
    }
    for(const op of conflicts){
      const group=document.createElement('section'),heading=document.createElement('h4'),pair=document.createElement('div');
      heading.textContent=t(sectionNames[op.field]);
      pair.className='grid-2';
      pair.append(column(lib.sections[op.field],'当前段落预设'),column(op.after,'本次创作建议'));
      const select=document.createElement('select');
      select.dataset.sectionConflictChoice=op.field;
      select.setAttribute('aria-label',heading.textContent);
      for(const [value,label] of [['keep','保留旧段落预设（不写入）'],['overwrite','覆盖为本次新内容'],['skip','跳过此项（标记为已跳过）']]){
        const option=document.createElement('option');
        option.value=value;option.textContent=t(label);select.append(option);
      }
      select.value='keep';controls.set(op.key,select);
      group.append(heading,pair,select);content.append(group);
    }
    const answer=await ui.ask({title:t('确认是否覆盖现有段落预设'),body:t('只有选择覆盖的段落才会替换原有内容。'),content,
      actions:[{id:'cancel',label:t('取消')},{id:'confirm',label:t('确认采纳'),kind:'btn-primary'}]});
    if(answer!=='confirm')return null;
    if(lib!==ui.state.lib || owner!==root.TALibraryDB?.identity?.() || revision!==ui.editingRevision?.() ||
        !root.TAStore.sameValue(before,{sections:lib.sections,plans}))throw Error('资料库已变化，请重新打开。');
    for(const [key,select] of controls){
      if(select.value!=='overwrite')excludedKeys.add(key);
      if(select.value==='skip')skipped.add(key);
    }
    return result;
  }
  function markSkipped(plans,skipped){
    if(skipped?.size)for(const plan of plans)for(const op of plan.operations)if(skipped.has(op.key))op.rejected=true;
  }
  function pendingMembers(batch,forExport=false){
    const members=batch.filter(pending);
    if(!forExport && members.length<2)throw Error('至少需要两份同批待采纳草稿。');
    return members;
  }
  async function prepareForAdoption(lib,plans,batchId,t,bound){
    checkBindings(lib,plans,batchId,bound);
    const selected=()=>plans.filter(p=>root.TAStore.sameId(p.batchId,batchId) && p.task.startsWith('create:'));
    const batch=selected(),ops=pendingMembers(batch).flatMap(plan=>plan.operations);
    const review=await resolveSectionConflicts(lib,ops,t,batch);
    if(!review)return null;
    const current=selected();
    if(batch.length!==current.length || batch.some((plan,i)=>plan!==current[i]))throw Error('资料库已变化，请重新打开。');
    checkBindings(lib,plans,batchId,bound);
    const assembleChoice=choice=>assemble(lib,plans,batchId,t,false,choice,review);
    let proposal,card,blocked=false;
    try{
      proposal=assembleChoice();
      card=proposal.migration?.card;
    }catch(error){
      if(!error.statusCard)throw error;
      card=error.statusCard;blocked=true;
    }
    if(!card)return proposal;
    const ui=root.TAUI,store=root.TAStore,revision=ui.editingRevision?.(),owner=root.TALibraryDB?.identity?.();
    const before=structuredClone({card,plans:selected(),sections:lib.sections});
    const actions=[{id:'cancel',label:t('取消')},{id:'keep',label:t('保留原状态栏')}];
    if(!blocked)actions.push({id:'migrate',label:t('迁移状态栏'),kind:'btn-primary'});
    let body=t(blocked?'已有状态栏的原文或脚本已变化，无法安全迁移。':
      '此卡已有状态栏。迁移会更新已核实的段落、内置脚本和常驻规则，停用原独立脚本。保留则只将新脚本存为停用状态。');
    const readers=proposal?.migration?.readers;
    if(readers?.length){
      const paragraph=document.createElement('p');paragraph.dataset.noTranslate='';
      paragraph.textContent=[body,t('此书由多个角色共用。建议只写入本卡提示词，或先关联独立世界书。'),
        ...readers.map(row=>(row.name || '')+' (#'+row.id+')')].join('\n');
      body=paragraph;
    }
    const choice=await ui.ask({title:t('迁移状态栏'),body,actions});
    if(choice!=='keep' && (choice!=='migrate' || blocked))return null;
    if(lib!==ui.state.lib || owner!==root.TALibraryDB?.identity?.() || revision!==ui.editingRevision?.() ||
        !store.sameValue(before,{card,plans:selected(),sections:lib.sections}))throw Error('资料库已变化，请重新打开。');
    checkBindings(lib,plans,batchId,bound);
    return assembleChoice(choice);
  }
  function assemble(lib,plans,batchId,t,forExport,choice='migrate',{excludedKeys,skipped}={}){
    const ai=root.NIJANAI,store=root.TAStore;
    const batch=plans.filter(p=>store.sameId(p.batchId,batchId) && p.task.startsWith('create:'));
    const members=pendingMembers(batch,forExport);
    // Count the original batch above even if only one manuscript survives review.
    const operations=members.flatMap(p=>structuredClone(p.operations.filter(op=>eligible(op) && !excludedKeys?.has(op.key))));
    if(!forExport && !operations.length)return {members,skipped,receipt:null};
    const additions=new Map(operations.filter(op=>op.kind==='add').map(op=>[op.key,op]));
    const draftWorks=forExport?[]:operations.filter(op=>op.kind==='add' && ['characters','worldBooks','regexScripts'].includes(op.path[0]))
      .map(op=>[op.path[0],structuredClone(op.value)]);
    const targets=[];
    function source(kind){
      const plan=batch.find(p=>p.task==='create:'+kind);
      const op=plan?.operations.find(op=>op.kind==='add' && (op.applied || eligible(op)));
      if(!op)return null;
      const add=additions.get(op.key),collection=op.path[0];
      const value=add ? add.value : store.byId(lib[collection],op.value.id);
      return value ? {plan,add,collection,value,original:op.value} : null;
    }
    function bind(source,changes){
      const edited=Object.entries(changes).filter(([field,after])=>!ai.same(source.value[field],after));
      if(edited.length && !source.add && source.collection==='characters')targets.push([source.collection,source.value]);
      for(const [field,after] of edited){
        const before=source.value[field];
        if(source.add)source.add.value[field]=after;
        else{
          operations.push({key:store.uid('op'),kind:'set',path:[source.collection],id:source.value.id,field,before,after});
        }
      }
    }
    const character=source('character'),world=source('world'),status=source('status'),regex=source('regex'),quick=source('quick');
    // A later delivery in this batch must not replay links between two adopted works.
    const linkCardTo=other=>character && other && (character.add || other.add);
    let spec,compiled,migration;
    if(status?.add || linkCardTo(status)){
      spec=root.TAStatusAI.validate(status.plan.result).status;
      compiled=root.TAStatusBuilder.compileStatusBar(spec,t);
      if(status.add)Object.assign(status.add.value,compiled.regexScript);
      else{
        // A reopened draft may still reference the previous compiler's output.
        // Reuse the workshop's exact checks without upgrading the adopted script.
        const editor=root.TAStatusLiveEditor;
        if(!editor.matchesGenerated(status.value,compiled.regexScript,spec,status.original.id,t))
          throw Error('原稿在预览后发生了变化，请重新生成建议。');
        editor.checkScriptOwner(lib,status.value.id,character.value.id);
      }
    }
    if(character){
      const card=character.value,changes={};
      // An empty string is a deliberate unlink in the character editor.
      if(linkCardTo(world) && card.embeddedBookId==null && card.source?.embeddedBookId==null)
        changes.embeddedBookId=world.value.id;
      let embedded=card;
      if(linkCardTo(status) && card.statusBar?.version===1 && choice==='keep'){
        // Keep the selected card and its only active protocol exactly as they
        // were. The separate draft script must not become a second active one.
        if(status.add)status.add.value.disabled=true;
        spec=undefined;
      }else if(linkCardTo(status)){
        const editor=root.TAStatusLiveEditor,prior=card.statusBar?.version===1?card.statusBar:null;
        const bookId=changes.embeddedBookId ?? card.embeddedBookId ?? card.source?.embeddedBookId;
        const destination='post_history_instructions';
        try{
          const text=editor.writtenChanges(card,compiled,{destination,rule:true,greeting:true},prior?.written);
          Object.assign(changes,text.changes);
          const bar=changes.statusBar={version:1,spec:structuredClone(spec),scriptId:status.value.id,
            ...(store.idKey(bookId)!==undefined?{bookId}:{}),destination,writeWorldEntry:false,written:text.written};
          if(prior){
            const moved=editor.migrate(lib,card,status.value,compiled,bar,t);
            embedded=moved.embedded;
            migration={card,readers:moved.updated?editor.otherReaders(lib,card):[]};
            if(moved.retire){
              targets.push(['regexScripts',moved.retire]);
              bind({collection:'regexScripts',value:moved.retire},{disabled:true});
            }
            if(moved.updated){
              const {book,entry,updated}=moved;
              targets.push(['worldBooks',book]);
              for(const [field,after] of Object.entries(updated))if(!ai.same(entry[field],after))
                operations.push({key:store.uid('op'),kind:'set',path:['worldBooks'],id:book.id,entryId:entry.id,
                  field,before:entry[field],after});
            }
          }else embedded=root.TARegexWorkshop.embedInCard(card,status.value,{matchName:false});
        }catch(error){
          if(!prior || !['status-migration','status-text-edited'].includes(error.code))throw error;
          throw Object.assign(new Error(error.message),{statusCard:card});
        }
      }
      if(linkCardTo(regex))embedded=root.TARegexWorkshop.embedInCard(embedded,regex.value,{matchName:false});
      if(embedded!==card)changes.stMetadata=embedded.stMetadata;
      bind(character,changes);
    }
    if(quick && (quick.add || character?.add || world?.add)){
      const original=quick.value.workSource || {};
      const link={...original};
      // New replies may refer to skipped virtual works. Keep valid library references,
      // and only fill an existing reply's missing endpoint if the author left it alone.
      function resolve(collection,key,peer){
        const saved=store.byId(lib[collection],original[key]);
        if(quick.add)return saved ?? peer?.value;
        const previous=quick.original.workSource?.[key];
        const unchanged=store.sameId(original[key],previous) || (store.idKey(previous)===undefined && original[key]===previous);
        if(peer?.add && !saved && unchanged)return peer.value;
      }
      const card=resolve('characters','characterId',character),book=resolve('worldBooks','bookId',world);
      if(card)Object.assign(link,{characterId:card.id,characterName:card.name});
      else if(quick.add && original.characterId!=null)Object.assign(link,{characterId:'',characterName:''});
      if(book){
        const ids=store.sameId(original.bookId,book.id) && Array.isArray(original.entryIds) ? original.entryIds : [];
        Object.assign(link,{bookId:book.id,bookName:book.name,entryIds:ids.filter(id=>store.byId(book.entries,id))});
      }else if(quick.add && (original.bookId!=null || original.entryIds!=null))
        Object.assign(link,{bookId:'',bookName:'',entryIds:[]});
      if(Object.keys(link).length)bind(quick,{workSource:link});
    }
    const next=structuredClone(lib);
    const receipt=operations.length && ai.commit(next,{id:store.uid('bundle'),operations,task:'creation-bundle'});
    if(forExport)return {next};
    // Undo owns only this adoption. Remember IDs of previously delivered works
    // separately so closing their previews cannot remove them from the package.
    const previous=batch.filter(plan=>exportable(plan) && !pending(plan)).map(plan=>({
      task:plan.task,batchId,result:plan.task==='create:status'?structuredClone(plan.result):undefined,
      operations:plan.operations.filter(op=>op.applied).map(({kind,path,field,value})=>({kind,path,field,value:{id:value?.id}})),
    }));
    receipt.bundle={batchId,plans:structuredClone(members),cardId:character?.add || targets.length ? character.value.id : undefined,
      status:spec,scriptId:spec ? status.value.id : undefined,previous};
    markSkipped(receipt.bundle.plans,skipped);
    return {next,targets,draftWorks,receipt,members,migration,skipped};
  }

  const nativeTasks=new Set([...modules,'prompt','sections'].map(kind=>'create:'+kind));
  const exportable=plan=>nativeTasks.has(plan.task) && plan.operations.some(op=>op.applied || eligible(op));

  // A closed preview still belongs to its adoption receipt. Use only the IDs in
  // that receipt to locate current library versions, never the pre-adoption text.
  function packPlans(plans,receipt){
    const batch=plans.slice();
    for(const saved of [...(receipt?.plans || []),...(receipt?.previous || [])]){
      if(batch.some(plan=>plan.task===saved.task && root.TAStore.sameId(plan.batchId,saved.batchId)))continue;
      batch.push({...saved,operations:saved.operations.filter(op=>!op.rejected).map(op=>({...op,applied:true}))});
    }
    return batch.filter(exportable);
  }

  // Use the same eligible operations as adoption and transfer, including
  // accepted works whose previews the author has already closed.
  function destinations(plans,batchId,receipt){
    const selected=plan=>root.TAStore.sameId(plan.batchId,batchId) && plan.task.startsWith('create:');
    // A reload or a retry can change insertion order, not the order of destinations.
    const order=[...new Set(['character','world','status','regex','sections','quick','prompt','memory',
      ...Object.keys(root.NIJANAI.MODULES)])];
    const kinds=items=>{
      const found=new Set(items.filter(selected).map(p=>p.task.slice(7)));
      return order.filter(kind=>found.has(kind));
    };
    const local=[...plans,...(receipt?.plans || [])].filter(plan=>
      !nativeTasks.has(plan.task) && plan.operations.some(op=>op.applied || eligible(op)));
    return {
      pending:kinds(plans.filter(pending)),
      pack:kinds(packPlans(plans,receipt)),
      local:kinds(local),
    };
  }

  async function transfer(lib,plans,batchId,t){
    const store=root.TAStore,formats=root.TAFormats,bundle=root.TAStBundle;
    const batch=plans.filter(plan=>store.sameId(plan.batchId,batchId) && exportable(plan));
    const {next}=assemble(lib,batch,batchId,t,true);
    const works={};
    for(const plan of batch){
      const op=plan.operations.find(op=>op.kind==='add' && (op.applied || eligible(op)));
      if(!op)continue;
      const work=store.byId(next[op.path[0]],op.value.id);
      if(!work)throw Error('目标已不存在，请重新选择。');
      works[plan.task.slice(7)]=work;
    }
    const {character,world,status,regex,quick,prompt}=works;
    const files=[],presets=prompt?[prompt]:[],scripts=formats.regexToExport([status,regex].filter(Boolean));
    const add=(path,value)=>files.push({path,bytes:new TextEncoder().encode(JSON.stringify(value,null,2))});
    const book=world && {...formats.statusBook(character,world),name:bundle.portableStem(world.name,'world')};
    if(book)add('worlds/'+book.name+'.json',formats.bookToWorldInfo(book));
    if(quick)add('QuickReplies/'+bundle.quickReplyFilename(quick.name),formats.qrToExport(quick));
    // Generate only the sections authored in this batch. Do not transfer other
    // local sections or disable unrelated blocks in the recipient's preset.
    const sections=batch.find(plan=>plan.task==='create:sections');
    if(sections){
      const scope=store.emptyLibrary();
      for(const op of sections.operations){
        if((op.applied || eligible(op)) && Object.hasOwn(scope.sections,op.field))scope.sections[op.field]=next.sections[op.field];
      }
      const extra=root.TASections.syncPackage(scope);
      files.push(...extra.files);scripts.push(...extra.regex);
      for(const preset of extra.presets)presets.push({...preset,disabledIdentifiers:[]});
    }
    if(character){
      const name=bundle.portableStem(character.name,'character');
      const embedded=store.sameId(character.embeddedBookId ?? character.source?.embeddedBookId,book?.id)?book:null;
      const bytes=await root.TACharacterEditor.makeCardPng({...character,name},embedded);
      files.unshift({path:'characters/'+name+'.png',bytes});
    }
    const title=character?.name || book?.name || quick?.name || presets[0]?.name || scripts[0]?.scriptName;
    return {name:bundle.portableStem(title,'Quilvori'),assets:{files,regex:scripts,presets}};
  }
  root.TACreationBundle={modules,pending,adoptions,prepare,prepareForAdoption,packPlans,transfer,destinations,
    sectionConflicts,resolveSectionConflicts,markSkipped};
})(globalThis);
