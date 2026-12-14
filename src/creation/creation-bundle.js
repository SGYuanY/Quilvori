/* Prepare one reversible proposal from the reviewed drafts, without touching the live library. */
(function(root){
  'use strict';
  const modules=['character','world','status','regex','quick'];
  const eligible=op=>!op.applied && !op.rejected;
  const pending=plan=>plan.task.startsWith('create:') && plan.operations.some(eligible);
  function appendBlock(original,block){
    if(!original)return block;
    if(('\n\n'+original+'\n\n').includes('\n\n'+block+'\n\n'))return original;
    return original+'\n\n'+block;
  }
  function prepare(lib,plans,batchId,t){
    const ai=root.NIJANAI,store=root.TAStore;
    const batch=plans.filter(p=>store.sameId(p.batchId,batchId) && p.task.startsWith('create:'));
    const members=batch.filter(pending);
    if(members.length<2)throw Error('至少需要两份同批待采纳草稿。');
    const operations=members.flatMap(p=>structuredClone(p.operations.filter(eligible)));
    const additions=new Map(operations.filter(op=>op.kind==='add').map(op=>[op.key,op]));
    const draftWorks=operations.filter(op=>op.kind==='add' && ['characters','worldBooks','regexScripts'].includes(op.path[0]))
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
    const receipt=ai.commit(next,{id:store.uid('bundle'),operations,task:'creation-bundle'});
    receipt.bundle={batchId,plans:structuredClone(members),cardId:character?.add || targets.length ? character.value.id : undefined,
      status:spec,scriptId:spec ? status.value.id : undefined};
    return {next,targets,draftWorks,receipt,members};
  }
  root.TACreationBundle={modules,pending,prepare};
})(globalThis);
