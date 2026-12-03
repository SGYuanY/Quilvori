// Invert only the world-book edit the author made. Other entries can change
// between an edit and its undo, including via an import or a SillyTavern sync.
(() => {
  type Id = string | number;
  interface Entry {id: Id; stUid?: Id | null; stExtensions?:Record<string,unknown>; [field: string]: unknown}
  interface FieldChange {key: string; group?:'stExtensions'; keepEmpty?:boolean; before: unknown; after: unknown}
  type Edit = {kind:'edit'; id:Id; stUid?:Id|null; changes:FieldChange[]};
  type Step = Edit | {kind:'add'; entry:Entry} |
    {kind:'remove'; entry:Entry; index:number; previous?:Id; next?:Id};
  const app=globalThis as typeof globalThis & {
    structuredClone<T>(value:T):T;
    TAStore:{sameId(left:unknown,right:unknown):boolean; sameValue(left:unknown,right:unknown):boolean};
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
  function undo(entries:Entry[],step:Step,restoreFields=false):Entry[] {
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
  Object.assign(globalThis,{TAEntryUndo:{added,removed,edited,undo,fieldValue}});
})();
