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
      return value ? {plan,add,collection,value} : null;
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
    let spec,compiled;
    if(status){
      spec=root.TAStatusAI.validate(status.plan.result).status;
      compiled=root.TAStatusBuilder.compileStatusBar(spec,t);
      if(status.add)Object.assign(status.add.value,compiled.regexScript);
      else if(character && ['findRegex','replaceString'].some(key=>status.value[key]!==compiled.regexScript[key]))
        throw Error('原稿在预览后发生了变化，请重新生成建议。');
    }
    if(character){
      const card=character.value,changes={};
      if(world)changes.embeddedBookId=world.value.id;
      if(status){
        changes.post_history_instructions=appendBlock(card.post_history_instructions,compiled.promptRule);
        changes.first_mes=appendBlock(card.first_mes,compiled.greetingBlock);
      }
      let embedded=card;
      for(const script of [status,regex])if(script)embedded=root.TARegexWorkshop.embedInCard(embedded,script.value,{matchName:false});
      if(embedded!==card)changes.stMetadata=embedded.stMetadata;
      bind(character,changes);
    }
    if(quick && (character || world)){
      const original=quick.value.workSource || {};
      const link={...original};
      if(character)Object.assign(link,{characterId:character.value.id,characterName:character.value.name});
      if(world){
        const ids=store.sameId(original.bookId,world.value.id) ? original.entryIds || [] : [];
        Object.assign(link,{bookId:world.value.id,bookName:world.value.name,entryIds:ids.filter(id=>store.byId(world.value.entries,id))});
      }
      bind(quick,{workSource:link});
    }
    const next=structuredClone(lib);
    const receipt=ai.commit(next,{id:store.uid('bundle'),operations,task:'creation-bundle'});
    receipt.bundle={batchId,plans:structuredClone(members),cardId:character?.value.id,
      status:spec,scriptId:status?.value.id};
    return {next,targets,draftWorks,receipt,members};
  }
  root.TACreationBundle={modules,pending,prepare};
})(globalThis);
