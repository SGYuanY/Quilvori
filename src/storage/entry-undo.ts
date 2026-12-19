// Invert only the world-book edit the author made. Other entries can change
// between an edit and its undo, including via an import or a SillyTavern sync.
(() => {
  type Id = string | number;
  interface Entry {id: Id; stUid?: Id | null; stExtensions?:Record<string,unknown>; stSettings?:Record<string,unknown>;
    workSource?:Record<string,unknown>; [field: string]: unknown}
  interface FieldChange {key: string; group?:'stExtensions'|'stSettings'|'workSource'; keepEmpty?:boolean; before: unknown; after: unknown}
  type Edit = {kind:'edit'; id:Id; stUid?:Id|null; changes:FieldChange[]; stickerOwner?:string};
  type Identity = Pick<Entry,'id'|'stUid'>;
  type Neighbours = {previous?:Identity;next?:Identity};
  type Outline = {kind:'outline';edits:Edit[];move?:{moved:Identity;before:Neighbours;after:Neighbours}};
  type Step = Edit | Outline | {kind:'add'; entry:Entry} |
    {kind:'remove'; entry:Entry; index:number; previous?:Id; next?:Id};
  const app=globalThis as typeof globalThis & {
    structuredClone<T>(value:T):T;
    TAStore:{sameId(left:unknown,right:unknown):boolean; sameValue(left:unknown,right:unknown):boolean; idKey(id:unknown):string|undefined};
  };
  const same=(a:unknown,b:unknown)=>app.TAStore.sameValue(a,b);
  const fieldValue=(entry:Entry,field:FieldChange)=>field.group ? entry[field.group]?.[field.key] : entry[field.key];
  const stickerOwner=(entry:Entry)=>JSON.stringify(['stickerPackId','bookId','characterId'].map(key=>
    app.TAStore.idKey(entry.workSource?.[key])));
  function enabledChanges(before:Entry,after:Entry):FieldChange[]{
    const changes:FieldChange[]=[];
    if(!same(before.enabled,after.enabled))changes.push({key:'enabled',before:before.enabled,after:after.enabled});
    if(!same(before.workSource?.stickerPaused,after.workSource?.stickerPaused))
      changes.push({group:'workSource',key:'stickerPaused',before:before.workSource?.stickerPaused,after:after.workSource?.stickerPaused});
    return changes;
  }
  function restore(entry:Entry,{group,key,before,keepEmpty}:FieldChange){
    if(group){
      const members={...entry[group]};
      if(before===undefined)delete members[key];
      else members[key]=app.structuredClone(before);
      if(Object.keys(members).length || keepEmpty)entry[group]=members;
      else delete entry[group];
    }else if(before===undefined)delete entry[key];
    else entry[key]=app.structuredClone(before);
  }
  const indexOf=(entries:Entry[],id:Id|undefined)=>entries.findIndex(row=>app.TAStore.sameId(row.id,id));
  function push(stack:Step[],step:Step) {
    stack.push(step);
    if(stack.length>40)stack.shift();
  }
  function added(stack:Step[],entry:Entry) {
    push(stack,{kind:'add',entry:app.structuredClone(entry)});
  }
  function removed(stack:Step[],entries:Entry[],entry:Entry) {
    const index=indexOf(entries,entry.id);
    if(index<0)throw new Error('lore.undoConflict');
    push(stack,{kind:'remove',entry:app.structuredClone(entry),index,
      previous:entries[index-1]?.id,next:entries[index+1]?.id});
  }
  function edited(stack:Step[],entry:Entry,fields:FieldChange[],typing?:Edit):Edit|undefined {
    const changes=fields.filter(change=>!same(change.before,change.after));
    if(!changes.length)return typing;
    const current=changes[0]!,previous=typing?.changes[0];
    // Consecutive keystrokes in one focused field form one undo step. Both
    // endpoints must match so an intervening edit can never join this group.
    if(typing && typing===stack.at(-1) && changes.length===1 && typing.changes.length===1 &&
       typing.id===entry.id && previous?.key===current.key && previous.group===current.group && same(previous.after,current.before)){
      previous.after=app.structuredClone(current.after);
      if(!same(previous.before,previous.after))return typing;
      stack.pop();return;
    }
    const step:Edit={kind:'edit',id:entry.id,stUid:entry.stUid,changes:app.structuredClone(changes)};
    if(changes.some(c=>c.group==='workSource'))step.stickerOwner=stickerOwner(entry);
    push(stack,step);return step;
  }
  const identity=({id,stUid}:Entry):Identity=>({id,stUid});
  function matches(entry:Identity|undefined,expected:Identity|undefined){
    if(!entry || !expected)return entry===expected;
    return app.TAStore.sameId(entry.id,expected.id) &&
      (expected.stUid==null ? entry.stUid==null : app.TAStore.sameId(entry.stUid,expected.stUid));
  }
  function neighbours(entries:Entry[],index:number):Neighbours {
    const previous=entries[index-1],next=entries[index+1];
    return {previous:previous && identity(previous),next:next && identity(next)};
  }
  // Capture only changed settings or the two gaps around a move. Publish the
  // step after the history transaction succeeds, even if its view has closed.
  function prepareOutline(stack:Step[],before:Entry[],after:Entry[],movedId?:Id){
    if(before.length!==after.length)throw new Error('lore.undoConflict');
    const edits:Edit[]=[];
    if(movedId!=null){
      const from=indexOf(before,movedId),to=indexOf(after,movedId),entry=after[to];
      if(from<0 || !entry)throw new Error('lore.undoConflict');
      // Capture only new UID assignments and native hints, not the manuscript.
      // Restoring each field independently also preserves later vendor edits.
      const prior=new Map(before.map(row=>[app.TAStore.idKey(row.id),row]));
      for(const next of after){
        const previous=prior.get(app.TAStore.idKey(next.id));
        if(!previous || (previous.stUid!=null && !matches(previous,next)))throw new Error('lore.undoConflict');
        prior.delete(app.TAStore.idKey(next.id));
        if(next===previous)continue;
        const changes:FieldChange[]=[];
        if(previous.stUid==null && next.stUid!=null)changes.push({key:'stUid',before:previous.stUid,after:next.stUid});
        for(const [group,key] of [['stSettings','displayIndex'],['stExtensions','display_index']] as const){
          const old=previous[group]?.[key],value=next[group]?.[key];
          if(!same(old,value))changes.push({group,key,before:old,after:value});
        }
        if(changes.length)edits.push({kind:'edit',...identity(next),changes});
      }
      const step:Outline={kind:'outline',edits,move:{moved:identity(entry),before:neighbours(before,from),after:neighbours(after,to)}};
      return ()=>{if(from!==to)push(stack,step);};
    }
    for(const [index,entry] of before.entries()){
      const next=after[index];
      if(entry===next)continue;
      if(!next || !matches(next,entry))throw new Error('lore.undoConflict');
      const changes=enabledChanges(entry,next).concat(['constant','category','position','depth','order','locked']
        .filter(key=>!same(entry[key],next[key]))
        .map(key=>({key,before:entry[key],after:next[key]})));
      if(changes.length)edits.push({kind:'edit',...identity(entry),changes,
        ...(changes.some(c=>c.group==='workSource') && {stickerOwner:stickerOwner(next)})});
    }
    return ()=>{if(edits.length)push(stack,{kind:'outline',edits});};
  }
  function undoOutline(entries:Entry[],step:Outline):Entry[]{
    const result=entries.slice();
    // One index for the whole batch. Never modify the live list or force an
    // overlapping change, even if the conflict is in the very last entry.
    const positions=new Map(entries.map((entry,index)=>[app.TAStore.idKey(entry.id),index]));
    if(positions.size!==entries.length)throw new Error('lore.undoConflict');
    for(const edit of step.edits){
      const index=positions.get(app.TAStore.idKey(edit.id)) ?? -1,current=entries[index];
      if(!current || !matches(current,edit) || (edit.stickerOwner && stickerOwner(current)!==edit.stickerOwner))
        throw new Error('lore.undoConflict');
      const restored={...current};
      for(const field of edit.changes){
        if(field.key!=='stUid' && !same(fieldValue(current,field),field.after))throw new Error('lore.undoConflict');
        restore(restored,field);
      }
      result[index]=restored;
    }
    if(step.move){
      const {moved,before,after}=step.move,at=indexOf(entries,moved.id);
      if(!matches(entries[at],moved) || !matches(entries[at-1],after.previous) ||
         !matches(entries[at+1],after.next))throw new Error('lore.undoConflict');
      const entry=result.splice(at,1)[0]!;
      const target=before.previous ? indexOf(result,before.previous.id)+1 : 0;
      if(!matches(result[target-1],before.previous) || !matches(result[target],before.next))
        throw new Error('lore.undoConflict');
      result.splice(target,0,entry);
    }
    return result;
  }
  function undo(entries:Entry[],step:Step,restoreFields=false):Entry[] {
    if(step.kind==='outline')return undoOutline(entries,step);
    const id=step.kind==='edit'?step.id:step.entry.id;
    const index=indexOf(entries,id),current=entries[index];
    if(step.kind==='remove'){
      if(current){
        if(same(current,step.entry))return entries;
        throw new Error('lore.undoConflict');
      }
      if(step.entry.stUid!=null && entries.some(entry=>app.TAStore.sameId(entry.stUid,step.entry.stUid)))
        throw new Error('lore.undoConflict');
      // Reinsert at a surviving neighbour without moving the intervening edits.
      let at=indexOf(entries,step.next);
      if(at<0){
        const previous=indexOf(entries,step.previous);
        at=previous>=0?previous+1:Math.min(step.index,entries.length);
      }
      const result=entries.slice();result.splice(at,0,app.structuredClone(step.entry));return result;
    }
    if(step.kind==='add'){
      if(!current)return entries;
      if(!same(current,step.entry))throw new Error('lore.undoConflict');
      return entries.filter(row=>row!==current);
    }
    if(!current || (step.stUid!=null && !app.TAStore.sameId(current.stUid,step.stUid)) ||
        (step.stickerOwner && stickerOwner(current)!==step.stickerOwner))throw new Error('lore.undoConflict');
    const restored={...current};
    let changed=false;
    for(const field of step.changes){
      const {before,after}=field, actual=fieldValue(current,field);
      if(same(actual,before))continue;
      if(!restoreFields && !same(actual,after))throw new Error('lore.undoConflict');
      restore(restored,field);
      changed=true;
    }
    if(!changed)return entries;
    const result=entries.slice();result[index]=restored;return result;
  }
  Object.assign(globalThis,{TAEntryUndo:{added,removed,edited,undo,fieldValue,enabledChanges,prepareOutline}});
})();
