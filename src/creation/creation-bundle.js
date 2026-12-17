/* Prepare one reversible proposal from the reviewed drafts, without touching the live library. */
(function(root){
  'use strict';
  const modules=['character','world','status','regex','quick'];
  const eligible=op=>!op.applied && !op.rejected;
  const pending=plan=>plan.task.startsWith('create:') && plan.operations.some(eligible);
  const appendBlock=(original,block)=>root.TAStatusLive.updateWrittenText(original,block);
  function prepare(lib,plans,batchId,t){
    return assemble(lib,plans,batchId,t,false);
  }
  function assemble(lib,plans,batchId,t,forExport){
    const ai=root.NIJANAI,store=root.TAStore;
    const batch=plans.filter(p=>store.sameId(p.batchId,batchId) && p.task.startsWith('create:'));
    const members=batch.filter(pending);
    if(!forExport && members.length<2)throw Error('至少需要两份同批待采纳草稿。');
    const operations=members.flatMap(p=>structuredClone(p.operations.filter(eligible)));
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
    let spec,compiled;
    if(status?.add || linkCardTo(status)){
      spec=root.TAStatusAI.validate(status.plan.result).status;
      compiled=root.TAStatusBuilder.compileStatusBar(spec,t);
      if(status.add)Object.assign(status.add.value,compiled.regexScript);
      else if(character && ['findRegex','replaceString'].some(key=>status.value[key]!==compiled.regexScript[key]))
        throw Error('原稿在预览后发生了变化，请重新生成建议。');
    }
    if(character){
      const card=character.value,changes={};
      // An empty string is a deliberate unlink in the character editor.
      if(linkCardTo(world) && card.embeddedBookId==null && card.source?.embeddedBookId==null)
        changes.embeddedBookId=world.value.id;
      if(linkCardTo(status)){
        changes.post_history_instructions=appendBlock(card.post_history_instructions,compiled.promptRule);
        changes.first_mes=appendBlock(card.first_mes,compiled.greetingBlock);
        // The prompt already contains all update rules. Keep the reviewed
        // book untouched and include the editor metadata in the same receipt.
        const bookId=changes.embeddedBookId ?? card.embeddedBookId ?? card.source?.embeddedBookId;
        changes.statusBar={version:1,spec:structuredClone(spec),scriptId:status.value.id,
          ...(store.idKey(bookId)!==undefined ? {bookId} : {}),destination:'post_history_instructions',writeWorldEntry:false,
          written:{post_history_instructions:compiled.promptRule,first_mes:compiled.greetingBlock}};
      }
      let embedded=card;
      for(const script of [status,regex])if(linkCardTo(script))embedded=root.TARegexWorkshop.embedInCard(embedded,script.value,{matchName:false});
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
    return {next,targets,draftWorks,receipt,members};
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
    const book=world && {...world,name:bundle.portableStem(world.name,'world')};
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
  root.TACreationBundle={modules,pending,prepare,packPlans,transfer,destinations};
})(globalThis);
