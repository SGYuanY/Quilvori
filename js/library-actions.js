/* Scoped, reversible removals. Paths identify stable records, including group members. */
(function(root) {
  'use strict';
  const copy = value => structuredClone(value);
  const store = typeof module !== 'undefined' && module.exports ? require('./store') : root.TAStore;
  if(typeof module !== 'undefined' && module.exports) require('./entry-impact');
  const eqId = store.sameId;
  const same = store.sameValue;
  const match = (key,value) => ({key,value});
  const id = value => match('id',value);
  const stale = () => { throw new Error('资料库已变化，请重新打开。'); };
  function at(value,path) {
    for(const step of path) {
      if (typeof step === 'object') value = Array.isArray(value) ? value.find(row => eqId(row[step.key],step.value)) : undefined;
      else value = value != null && Object.hasOwn(value,step) ? value[step] : undefined;
    }
    return value;
  }
  function fields(row,keys) {
    return Object.fromEntries(keys.filter(k=>Object.hasOwn(row,k)).map(k=>[k,copy(row[k])]));
  }
  // A later deletion may remove a target while its owner is absent. Record
  // the links that actually resolved before deletion, including entry-level links.
  function* outgoingLinks(collection,work) {
    switch(collection) {
      case 'characters':
        yield ['角色头像','assets',work.avatarAssetId];
        for(const id of work.expressionAssetIds || [])yield ['角色表情','assets',id];
        yield ['关联世界书','worldBooks',work.embeddedBookId];
        yield ['来源世界书','worldBooks',work.source?.embeddedBookId];
        yield ['表情包','stickerPacks',work.stickerPackId];
        yield ['正则','regexScripts',work.statusBar?.scriptId];
        break;
      case 'worldBooks':
        yield ['世界书封面','assets',work.coverAssetId];
        yield ['表情包','stickerPacks',work.stickerPackId];
        break;
      case 'personas':
        yield ['素材','assets',work.avatarAssetId];
        yield ['关联世界书','worldBooks',work.worldBookId];
        break;
      case 'groups':
        for(const member of work.members || [])yield ['群组成员','characters',member.characterId];
        break;
      case 'scripts':
        for(const beat of work.beats || [])if(beat.speaker!=='narrator')yield ['角色卡','characters',beat.speaker];
        break;
      case 'quickReplySets': {
        const ref=work.workSource;
        yield ['角色卡','characters',ref?.characterId];
        yield ['关联世界书','worldBooks',ref?.bookId];
        if(Array.isArray(ref?.entryIds))for(const entry of ref.entryIds)yield ['条目','worldBooks',ref.bookId,entry];
        break;
      }
      case 'dialogueTests':
        yield ['关联世界书','worldBooks',work.bookId];
        for(const entry of work.expectations || [])yield ['条目','worldBooks',work.bookId,entry.id];
        break;
    }
  }
  function linkLookup(lib) {
    const collections=new Map(),bookEntries=new Map();
    return ([bucket,id,entry])=>{
      const key=store.idKey(id);
      if(key===undefined)return false;
      if(!collections.has(bucket))collections.set(bucket,new Map((lib[bucket] || []).map(row=>[store.idKey(row.id),row])));
      const target=collections.get(bucket).get(key);
      if(!target || entry===undefined)return target;
      if(!bookEntries.has(key))bookEntries.set(key,new Map(target.entries.map(row=>[store.idKey(row.id),row])));
      return bookEntries.get(key).get(store.idKey(entry));
    };
  }
  const types = {characters:'角色卡',personas:'persona.titlePage',worldBooks:'世界书',dialogueTests:'dialogue.cases',chats:'聊天',groups:'群组',regexScripts:'正则',quickReplySets:'快捷回复',scripts:'剧本',promptPresets:'提示词',chatPresets:'对话预设',assets:'素材'};
  const workKeys={characters:'characterIds',worldBooks:'worldBookIds',personas:'personaIds'};
  const bindingKeys=['enabled','presetId','scopeId','blockIds'];
  function linkedWorks(lib,preset) {
    const related=[];
    for(const [collection,key] of Object.entries(workKeys)){
      for(const target of preset.meta.linkedWorks?.[key] || []){
        const work=store.byId(lib[collection],target);
        if(work)related.push({type:'linkedWork',location:[types[collection],work.name || '#'+work.id]});
      }
    }
    return related;
  }
  function dependencies(lib,collection,target) {
    const refs=[];
    function add(type,path,location,keys,active=true) {
      refs.push({type,path,location,keys,active});
    }
    if(collection==='chatPresets'){
      const base=lib.settings?.authoringBasePreset,path=['settings','authoringBasePreset'];
      if(eqId(base?.default.presetId,target))
        add('authoringBaseDefault',[...path,'default'],['默认写卡基础预设'],bindingKeys);
      for(const [profile,binding] of Object.entries(base?.byProfile || {})){
        if(eqId(binding.presetId,target))
          add('authoringBaseProfile',[...path,'byProfile',profile],['写卡基础预设',profile],bindingKeys);
      }
    }
    const workKey=workKeys[collection];
    if(workKey)for(const preset of lib.chatPresets || []){
      if(preset.meta.linkedWorks?.[workKey]?.some(value=>eqId(value,target)))
        add('linkedWork',['chatPresets',id(preset.id),'meta'],['对话预设',preset.name],['linkedWorks']);
    }
    if(collection==='assets') {
      for(const persona of lib.personas || []) if(eqId(persona.avatarAssetId,target))
        add('avatar',['personas',id(persona.id)],['persona.titlePage',persona.name || persona.id,persona.profile,persona.avatarKey],['avatarAssetId']);
      for(const card of lib.characters || []) {
        const path=['characters',id(card.id)], name=card.name || card.id;
        if(eqId(card.avatarAssetId,target)) add('avatar',path,['角色头像',name],['avatarAssetId']);
        if((card.expressionAssetIds || []).some(value=>eqId(value,target))) add('expressions',path,['角色表情',name],['expressionAssetIds']);
      }
      for(const book of lib.worldBooks || []) if(eqId(book.coverAssetId,target))
        add('bookCover',['worldBooks',id(book.id)],['世界书封面',book.name || book.id],['coverAssetId']);
      if(eqId(lib.settings?.chatBackgroundAssetId,target)) add('chatBackground',['settings'],['聊天背景'],['chatBackgroundAssetId']);
      for(const theme of lib.themes || []) if(eqId(theme.backgroundAssetId,target))
        add('themeBackground',['themes',id(theme.id)],['主题壁纸',theme.name || theme.id],['backgroundAssetId']);
    }
    if (collection==='characters') {
      for(const group of lib.groups || []) for(const member of group.members || []) if(eqId(member.characterId,target))
        add('member',['groups',id(group.id),'members',match('characterId',member.characterId)],['群组',group.name || group.id]);
      for(const script of lib.scripts || []) (script.beats || []).forEach((beat,i)=>{
        if(beat.speaker!=='narrator' && eqId(beat.speaker,target))
          add('speaker',['scripts',id(script.id),'beats',id(beat.id)],['剧本',script.name || script.id,'#'+(i+1)],['speaker','speakerName']);
      });
      for(const node of lib.graph?.nodes || []) if(eqId(node.characterId,target))
        add('node',['graph','nodes',id(node.id)],['关系图',node.label || node.id],['characterId','label']);
    }
    if(collection==='worldBooks') {
      for(const link of root.TAEntryImpact.bookLinks(lib,target)) {
        const row=link.row,name=row.name || row.id;
        if(link.kind==='cases')add('dialogueCase',['dialogueTests',id(row.id)],['dialogue.cases',row.name]);
        else if(link.kind==='personas')
          add('personaBook',['personas',id(row.id)],['persona.titlePage',name,row.profile,row.avatarKey],['worldBookId','lorebook']);
        else if(link.kind==='characters'){
          const path=['characters',id(row.id)],location=['角色卡',name];
          if(link.source){path.push('source');location.push('来源');}
          add('embedded',path,location,['embeddedBookId'],link.active);
        }else if(link.kind==='quickReplies')
          add('replyBook',['quickReplySets',id(row.id),'workSource'],['快捷回复',name],['bookId','bookName','entryIds']);
      }
    }
    if(collection==='personas')for(const item of lib.settings?.personaDefaults || [])if(eqId(item.id,target))
      add('defaultPersona',['settings','personaDefaults',match('profile',item.profile)],['persona.default',item.profile]);
    if(collection==='regexScripts')
      for(const card of lib.characters || [])if(eqId(card.statusBar?.scriptId,target))
        add('statusScript',['characters',id(card.id),'statusBar'],['角色卡',card.name || card.id],['scriptId']);
    if(collection==='characters')
      for(const set of lib.quickReplySets || []) if(root.TAEntryImpact.replyMatches(set.workSource,undefined,target))
        add('replyCard',['quickReplySets',id(set.id),'workSource'],['快捷回复',set.name || set.id],['characterId','characterName']);
    if(collection==='graph.nodes') {
      for(const edge of lib.graph?.edges || []) if(eqId(edge.from,target) || eqId(edge.to,target))
        add('edge',['graph','edges',id(edge.id)],['关系图',edge.label || edge.id],['from','to']);
    }
    if(collection==='stickerPacks') {
      for(const bucket of ['characters','worldBooks']) for(const work of lib[bucket] || []) if(eqId(work.stickerPackId,target))
        add('pack',[bucket,id(work.id)],[types[bucket],work.name || work.id],['stickerPackId']);
    }
    if(collection==='chats') {
      for(const key of ['notes','beats']) for(const note of lib.timeline?.[key] || []) if(eqId(note.chatId,target))
        add('journal',['timeline',key,id(note.id)],['剧情手记',note.title || note.id],['chatId','floor','messageStamp']);
    }
    const folderKind={characters:'cards',worldBooks:'worlds',chats:'chats'}[collection];
    if(folderKind) for(const [key,source] of Object.entries(lib.settings?.folderImports || {})) {
      if(source?.kind===folderKind && eqId(source.id,target))
        add('source',['settings','folderImports'],['文件夹导入',key],[key]);
    }
    return refs;
  }
  // Apply the inverse receipt to a structural copy of its affected paths. A
  // surviving owner may lose a link or regain one through a field in this receipt.
  function undoReferences(lib,operations) {
    const removed=new Map();
    for(const op of operations) if(op.kind==='add') {
      const bucket=op.path.join('.');
      if(!removed.has(bucket))removed.set(bucket,{path:op.path,ids:new Set()});
      removed.get(bucket).ids.add(String(op.value.id));
    }
    if(!removed.size)return [];
    function update(value,path,replace) {
      if(!path.length)return replace(value);
      const [step,...rest]=path;
      const key=typeof step==='string'?step:value.findIndex(row=>eqId(row[step.key],step.value));
      const next=Array.isArray(value)?value.slice():{...value};
      next[key]=update(value[key],rest,replace);
      return next;
    }
    let surviving=lib;
    for(const op of operations.slice().reverse()) if(op.kind==='set') {
      const path=[...op.path];
      if(op.id!=null)path.push(id(op.id));
      if(op.entryId!=null)path.push('entries',id(op.entryId));
      surviving=update(surviving,path,row=>{
        const next={...row,[op.field]:op.before};
        if(op.before===undefined)delete next[op.field];
        return next;
      });
    }
    for(const {path,ids} of removed.values())
      surviving=update(surviving,path,rows=>rows.filter(row=>!ids.has(String(row.id))));
    const refs=[];
    for(const [bucket,{ids}] of removed) for(const target of ids)
      refs.push(...dependencies(surviving,bucket,target).filter(ref=>ref.active));
    return refs;
  }
  function plan(lib,collection,workId,captureWork=true) {
    if(!Object.hasOwn(types,collection)) throw new Error('存档结构无效');
    const row=at(lib,[collection,id(workId)]);
    if(!row) stale();
    const refs=dependencies(lib,collection,row.id).map(({keys,...ref})=>{
      const owner=at(lib,ref.path);
      return {...ref,before:keys ? fields(owner,keys) : copy(owner)};
    });
    return {collection,id:row.id,work:captureWork?copy(row):row,refs};
  }
  function remove(lib,original,mode='keep',replacementId) {
    const {collection,work,refs}=original,current=plan(lib,collection,original.id,false);
    if(!same(current.work,work) || !same(current.refs,refs)) stale();
    if(refs.some(ref=>ref.type==='statusScript'))throw new Error('角色卡的状态栏仍在使用此脚本，无法删除。');
    const replacement=mode==='replace'?at(lib,['characters',id(replacementId)]):null;
    if(!['keep','unlink','replace'].includes(mode) || (mode==='replace' && (!replacement || collection!=='characters' || eqId(replacement.id,work.id)))) stale();
    const next=copy(lib),ops=[],links=new Map(),lookup=linkLookup(lib);
    const related=refs.map(({type,location})=>({type,location})),labels=new Set();
    let location;
    function patch(path,keys,updates) {
      const row=at(next,path),before=fields(row,keys);
      for(const key of keys) {
        if(Object.hasOwn(updates,key)) Object.defineProperty(row,key,{enumerable:true,configurable:true,writable:true,value:updates[key]});
        else delete row[key];
      }
      ops.push({path,before,after:fields(row,keys),keys,location});
    }
    function drop(path,selector) {
      const rows=at(next,path),index=rows.findIndex(row=>eqId(row[selector.key],selector.value));
      if(index<0) stale();
      const before=rows[index-1]?.[selector.key],after=rows[index+1]?.[selector.key], [value]=rows.splice(index,1);
      if(path.length===1)for(const [role,...link] of outgoingLinks(path[0],value)){
        const target=lookup(link);
        if(!target)continue;
        links.set(JSON.stringify(link.map(String)),link);
        const signature=JSON.stringify([role,...link.map(String)]);
        if(path[0]!==collection || labels.has(signature))continue;
        labels.add(signature);
        const linkedName=target.comment || target.name || target.scriptName;
        const address=[role];
        if(link.length===3)address.push(lookup(link.slice(0,2)).name || '#'+link[1]);
        address.push(linkedName ? linkedName+' (#'+target.id+')' : '#'+target.id);
        related.push({type:'attachment',location:address});
      }
      ops.push({path,selector,before,after,index,value,location});
    }
    for(const ref of refs) {
      const {type,path,before}=ref,keys=Object.keys(before);
      location=ref.location;
      if(type==='authoringBaseDefault' || type==='authoringBaseProfile'){
        patch(path,bindingKeys,{enabled:false,presetId:null,scopeId:null,blockIds:[]});
      } else if(type==='linkedWork'){
        const key=workKeys[collection],linked={...before.linkedWorks};
        const remaining=linked[key].filter(value=>!eqId(value,work.id));
        if(replacement && !remaining.some(value=>eqId(value,replacement.id)))remaining.push(replacement.id);
        if(remaining.length)linked[key]=remaining;
        else delete linked[key];
        patch(path,['linkedWorks'],Object.keys(linked).length?{linkedWorks:linked}:{});
      } else if(type==='member') {
        const parent=path.slice(0,-1),sel=path[path.length-1];
        if(!replacement || at(next,parent).some(row=>eqId(row.characterId,replacement.id))) drop(parent,sel);
        else {
          // The membership's key itself changes. Use the replacement key when validating undo.
          patch(path,['characterId'],{characterId:replacement.id});
          ops[ops.length-1].path=[...parent,match('characterId',replacement.id)];
        }
      } else if(type==='speaker') {
        const desired=replacement?{speaker:String(replacement.id)}:mode==='keep'?{speaker:'',speakerName:work.name || String(work.id)}:{speaker:''};
        patch(path,['speaker','speakerName'],desired);
      } else if(type==='node') {
        patch(path,['characterId','label'],{characterId:replacement?.id ?? null,label:replacement?.name || before.label || work.name || String(work.id)});
      } else if(type==='replyCard') {
        patch(path,['characterId','characterName'],{characterId:replacement?.id ?? '',characterName:replacement?.name || before.characterName || work.name || ''});
      } else if(type==='embedded') {
        const fallback=at(next,path).source?.embeddedBookId;
        patch(path,['embeddedBookId'],{embeddedBookId:fallback!=null && !eqId(fallback,work.id) ? '' : null});
      }
      else if(type==='replyBook') patch(path,['bookId','bookName','entryIds'],{bookId:'',bookName:before.bookName || work.name || '',entryIds:[]});
      else if(type==='personaBook') patch(path,['worldBookId','lorebook'],{worldBookId:null,lorebook:''});
      else if(type==='defaultPersona' || type==='dialogueCase') drop(path.slice(0,-1),path.at(-1));
      else if(type==='journal') patch(path,['chatId','floor','messageStamp'],{floor:null});
      else if(type==='source') patch(path,keys,{});
      else if(type==='expressions') {
        const list=before.expressionAssetIds,remaining=list.filter(value=>!eqId(value,work.id));
        at(next,path).expressionAssetIds=remaining;
        ops.push({path,expressions:{id:work.id,before:list,after:remaining},location});
      } else if(['avatar','bookCover','chatBackground','themeBackground'].includes(type)) {
        patch(path,keys,{[keys[0]]:type==='themeBackground'?'':null});
      }
    }
    location=[types[collection],work.name || work.scriptName || String(work.id)];
    drop([collection],id(work.id));
    if(links.size)ops.at(-1).attachments=[...links.values()];
    // A preset's work links are informational, never hard restore dependencies.
    if(collection==='chatPresets')related.push(...linkedWorks(lib,work));
    const summary={id:store.uid('trash'),collection,workId:work.id,name:String(location[1]),deletedAt:Date.now()};
    return {library:next,receipt:ops,trash:{summary,receipt:ops,related}};
  }
  function restoreExpressions(row,receipt) {
    const current=row.expressionAssetIds;
    if(same(current,receipt.after)) {row.expressionAssetIds=copy(receipt.before);return;}
    // Match each surviving occurrence once, even when a legacy list repeats a neighbor.
    const positions=new Map(),insertions=new Map();
    for(let i=current.length-1;i>=0;i--) {
      const key=String(current[i]);
      if(!positions.has(key))positions.set(key,[]);
      positions.get(key).push(i);
    }
    let previous=-1,pending=[];
    function insertBefore(index) {
      if(pending.length)insertions.set(index,(insertions.get(index) || []).concat(pending));
      pending=[];
    }
    for(const value of receipt.before) {
      if(eqId(value,receipt.id)) {pending.push(value);continue;}
      const index=positions.get(String(value))?.pop();
      if(index!==undefined) {insertBefore(index);previous=index;}
    }
    insertBefore(previous+1);
    const restored=current.flatMap((value,i)=>(insertions.get(i) || []).concat(value));
    row.expressionAssetIds=restored.concat(insertions.get(current.length) || []);
  }
  // Previews edit temporary copies of the touched paths. Opening a detail
  // need not clone unrelated chats, images or the deleted manuscript.
  function previewPath(next) {
    const owned=new WeakSet([next]);
    return path=>{
      let parent=next;
      for(const step of path){
        const key=typeof step==='object' && Array.isArray(parent)
          ? parent.findIndex(row=>eqId(row[step.key],step.value)) : step;
        if(!Object.hasOwn(parent,key))return;
        const value=parent[key];
        if(value===null || typeof value!=='object')return;
        if(!owned.has(value)){
          parent[key]=Array.isArray(value)?value.slice():{...value};
          owned.add(parent[key]);
        }
        parent=parent[key];
      }
      return parent;
    };
  }
  function undo(lib,ops,preview=false) {
    const next=preview ? {...lib} : copy(lib);
    const edit=preview ? previewPath(next) : path=>at(next,path);
    for(const op of [...ops].reverse()) {
      const row=edit(op.path);
      const conflict=(message='trash.changedLink')=>{throw Object.assign(new Error(message),{location:op.location});};
      if(!row)conflict();
      if(op.expressions){
        if(!Array.isArray(row.expressionAssetIds) || row.expressionAssetIds.some(value=>eqId(value,op.expressions.id)))conflict();
        restoreExpressions(row,op.expressions);
      }
      else if(op.selector) {
        if(!Array.isArray(row))conflict();
        if(row.some(item=>eqId(item[op.selector.key],op.selector.value)))conflict('trash.collision');
        if(op.path.length===1 && op.path[0]==='personas' && row.some(item=>store.personaIdentity(item)===store.personaIdentity(op.value)))conflict('trash.collision');
        const after=row.findIndex(item=>eqId(item[op.selector.key],op.after)), before=row.findIndex(item=>eqId(item[op.selector.key],op.before));
        const index=after>=0?after:before>=0?before+1:Math.min(op.index,row.length);
        const restored=preview?op.value:copy(op.value);
        if(!preview && op.path[0]==='chatPresets' && restored.meta.linkedWorks){
          const linked=restored.meta.linkedWorks;
          for(const [bucket,key] of Object.entries(workKeys))if(linked[key]?.length){
            linked[key]=linked[key].filter(value=>store.byId(next[bucket],value));
            if(!linked[key].length)delete linked[key];
          }
          if(!Object.keys(linked).length)delete restored.meta.linkedWorks;
        }
        row.splice(index,0,restored);
      } else {
        if(!op.keys.every(key=>Object.hasOwn(row,key)===Object.hasOwn(op.after,key) && store.sameValue(row[key],op.after[key])))conflict();
        const selector=op.path.at(-1);
        if(selector?.key==='characterId' && at(next,op.path.slice(0,-1)).some(other=>other!==row && eqId(other.characterId,op.before.characterId)))conflict();
        for(const key of op.keys) {
          if(Object.hasOwn(op.before,key)) Object.defineProperty(row,key,{enumerable:true,configurable:true,writable:true,value:copy(op.before[key])});
          else delete row[key];
        }
      }
    }
    // Check the completed candidate so that a book and its cases can come back
    // together. Throw before the caller can commit any part of a broken undo.
    const exists=linkLookup(next);
    for(const op of ops)for(const link of op.attachments || [])if(!exists(link)){
      throw Object.assign(new Error('请先恢复缺少的关联项，再撤销删除。'),{code:'undo-dependency',link});
    }
    return next;
  }
  function trashWork(record){
    const {summary,receipt}=record || {},removed=Array.isArray(receipt) && receipt.at(-1);
    const damaged=()=>{throw new Error('trash.damaged');};
    if(!summary || !Object.hasOwn(types,summary.collection) || !removed || removed.path?.length!==1 ||
       removed.path[0]!==summary.collection || removed.selector?.key!=='id' ||
       !eqId(removed.selector.value,summary.workId) || !eqId(removed.value?.id,summary.workId))damaged();
    const selector=step=>step && ['id','characterId','profile'].includes(step.key) && store.idKey(step.value)!==undefined;
    const location=value=>Array.isArray(value) && typeof value[0]==='string';
    if(!Array.isArray(record.related) || !record.related.every(ref=>location(ref?.location)))damaged();
    for(const op of receipt){
      if(!Array.isArray(op?.path) || typeof op.path[0]!=='string' ||
         !op.path.every(step=>typeof step==='string' || selector(step)) || !location(op.location))damaged();
      if(op.selector){
        if(!selector(op.selector) || !Number.isInteger(op.index) || op.index<0 ||
           !eqId(op.value?.[op.selector.key],op.selector.value))damaged();
      }else if(op.expressions){
        if(store.idKey(op.expressions.id)===undefined || !Array.isArray(op.expressions.before) || !Array.isArray(op.expressions.after))damaged();
      }else if(!Array.isArray(op.keys) || !op.keys.every(key=>typeof key==='string') ||
               !op.before || typeof op.before!=='object' || !op.after || typeof op.after!=='object')damaged();
      if(op.attachments!==undefined && (!Array.isArray(op.attachments) || !op.attachments.every(link=>
        Array.isArray(link) && (link.length===2 || link.length===3) && typeof link[0]==='string' &&
        link.slice(1).every(part=>store.idKey(part)!==undefined))))damaged();
    }
    return removed.value;
  }
  function previewTrash(lib,record){
    const work=trashWork(record),related=[...record.related];
    if(record.summary.collection==='worldBooks'){
      for(const entry of work.entries || [])related.push({type:'entry',location:['条目',entry.comment || entry.keys?.join(', ') || '#'+entry.id]});
    }
    try{
      undo(lib,record.receipt,true);
      return {work,related,canRestore:true};
    }catch(error){
      const {message,location,link}=error;
      return {work,related,canRestore:false,problem:{message,location,link}};
    }
  }
  function restoreTrash(lib,record){
    trashWork(record);
    return undo(lib,record.receipt);
  }
  function referenceLabel(ref,translate) {
    const [kind,...where]=ref.location;
    return [translate(kind),...where].join(' › ');
  }
  const api={dependencies,linkedWorks,undoReferences,referenceLabel,plan,remove,undo,previewTrash,restoreTrash,types};
  if(typeof module!=='undefined' && module.exports) module.exports=api;
  else root.TALibraryActions=api;
})(globalThis);
