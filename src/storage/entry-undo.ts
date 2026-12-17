// Invert only the world-book edit the author made. Other entries can change
// between an edit and its undo, including via an import or a SillyTavern sync.
(() => {
  type Id = string | number;
  interface Entry {id: Id; stUid?: Id | null; stExtensions?:Record<string,unknown>; [field: string]: unknown}
  interface FieldChange {key: string; group?:'stExtensions'; keepEmpty?:boolean; before: unknown; after: unknown}
  type Edit = {kind:'edit'; id:Id; stUid?:Id|null; changes:FieldChange[]};
  type Identity = Pick<Entry,'id'|'stUid'>;
  type Neighbours = {previous?:Identity;next?:Identity};
  type Outline = {kind:'outline';edits:Edit[]} | {kind:'outline';moved:Identity;before:Neighbours;after:Neighbours};
  type Step = Edit | Outline | {kind:'add'; entry:Entry} |
    {kind:'remove'; entry:Entry; index:number; previous?:Id; next?:Id};
  const app=globalThis as typeof globalThis & {
    structuredClone<T>(value:T):T;
    TAStore:{sameId(left:unknown,right:unknown):boolean; sameValue(left:unknown,right:unknown):boolean; idKey(id:unknown):string|undefined};
  };
  const same=(a:unknown,b:unknown)=>app.TAStore.sameValue(a,b);
  const fieldValue=(entry:Entry,field:FieldChange)=>field.group ? entry[field.group]?.[field.key] : entry[field.key];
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
    if(movedId!=null){
      const from=indexOf(before,movedId),to=indexOf(after,movedId),entry=before[from];
      if(!entry || !matches(after[to],entry))throw new Error('lore.undoConflict');
      const step:Outline={kind:'outline',moved:identity(entry),before:neighbours(before,from),after:neighbours(after,to)};
      return ()=>{if(from!==to)push(stack,step);};
    }
    const edits:Edit[]=[];
    for(const [index,entry] of before.entries()){
      const next=after[index];
      if(entry===next)continue;
      if(!next || !matches(next,entry))throw new Error('lore.undoConflict');
      const changes=['enabled','constant','category','position','depth','order']
        .filter(key=>!same(entry[key],next[key]))
        .map(key=>({key,before:entry[key],after:next[key]}));
      if(changes.length)edits.push({kind:'edit',...identity(entry),changes});
    }
    return ()=>{if(edits.length)push(stack,{kind:'outline',edits});};
  }
  function undoOutline(entries:Entry[],step:Outline):Entry[]{
    const result=entries.slice();
    if('moved' in step){
      const at=indexOf(entries,step.moved.id),entry=entries[at];
      if(!entry || !matches(entry,step.moved) || !matches(entries[at-1],step.after.previous) ||
         !matches(entries[at+1],step.after.next))throw new Error('lore.undoConflict');
      result.splice(at,1);
      const target=step.before.previous ? indexOf(result,step.before.previous.id)+1 : 0;
      if(!matches(result[target-1],step.before.previous) || !matches(result[target],step.before.next))
        throw new Error('lore.undoConflict');
      result.splice(target,0,entry);
      return result;
    }
    // One index for the whole batch. Never modify the live list or force an
    // overlapping change, even if the conflict is in the very last entry.
    const positions=new Map(entries.map((entry,index)=>[app.TAStore.idKey(entry.id),index]));
    if(positions.size!==entries.length)throw new Error('lore.undoConflict');
    for(const edit of step.edits){
      const index=positions.get(app.TAStore.idKey(edit.id)) ?? -1,current=entries[index];
      if(!current || !matches(current,edit))throw new Error('lore.undoConflict');
      const restored={...current};
      for(const {key,before,after} of edit.changes){
        if(!same(current[key],after))throw new Error('lore.undoConflict');
        if(before===undefined)delete restored[key];
        else restored[key]=before;
      }
      result[index]=restored;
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
    if(!current || (step.stUid!=null && !app.TAStore.sameId(current.stUid,step.stUid)))throw new Error('lore.undoConflict');
    const restored={...current};
    let changed=false;
    for(const field of step.changes){
      const {key,before,after,group}=field, actual=fieldValue(current,field);
      if(same(actual,before))continue;
      if(!restoreFields && !same(actual,after))throw new Error('lore.undoConflict');
      if(group){
        const members={...restored[group]};
        if(before===undefined)delete members[key];
        else members[key]=app.structuredClone(before);
        if(Object.keys(members).length || field.keepEmpty)restored[group]=members;
        else delete restored[group];
      }else if(before===undefined)delete restored[key];
      else restored[key]=app.structuredClone(before);
      changed=true;
    }
    if(!changed)return entries;
    const result=entries.slice();result[index]=restored;return result;
  }
  Object.assign(globalThis,{TAEntryUndo:{added,removed,edited,undo,fieldValue,prepareOutline}});
})();
