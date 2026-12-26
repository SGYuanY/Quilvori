/* A draft carries only the selected text. Its sources may later be revised or removed. */
(function(root){
  'use strict';
  const core=()=>root.TAWritingReferences;
  const id=value=>typeof value==='string' && value.trim().length>0 || Number.isSafeInteger(value);
  const same=(a,b)=>root.TAStore?.sameId?.(a,b) ?? (id(a) && id(b) && String(a)===String(b));
  const filename=value=>typeof value==='string' && value.trim() && !/[\\/]/.test(value);
  const text=value=>typeof value==='string' && value.trim().length>0;
  function valid(list){
    if(!Array.isArray(list))return false;
    const ids=new Set();
    return list.every(row=>{
      if(!row || !id(row.id) || ids.has(String(row.id)) || !text(row.edition) || !filename(row.name) ||
         !['facts','style'].includes(row.use) || typeof row.note!=='string' || !Array.isArray(row.parts) ||
         (row.anchor!==undefined && typeof row.anchor!=='boolean') || !core().validOptions(row) ||
         row.parts.length>core().limits.parts)return false;
      ids.add(String(row.id));
      const seen=new Set();
      return row.parts.every(p=>{
        if(!p || !text(p.key) || seen.has(p.key) || !text(p.label) || typeof p.text!=='string' ||
           [p.leading,p.separator,p.trailing].some(gap=>gap!==undefined && (typeof gap!=='string' || !/^\s+$/u.test(gap))) ||
           (p.subject!==undefined && !['female_lead','male_lead'].includes(p.subject)))return false;
        seen.add(p.key);return true;
      });
    });
  }
  function options(row){
    if(!row)return {};
    return {...(row.priority!==undefined?{priority:row.priority}:{}),
      ...(row.anchor===true && core().priority(row)==='anchor'?{anchor:true}:{}),
      ...(row.targetSlot!==undefined?{targetSlot:row.targetSlot}:{}),
      ...(row.replacements?{replacements:row.replacements.map(({from,to})=>({from,to}))}:{}),
      ...(row.patchedText!==undefined?{patchedText:row.patchedText}:{})};
  }
  function snapshot(list=[]){
    if(!valid(list))throw Error('writing.invalidSelection');
    return list.filter(row=>row.parts.length).map(row=>{
      const {id,edition,name,use,note}=row;
      return {id,edition,name,use,note,...options(row),
        parts:row.parts.map(({key,label,text,subject,separator,leading,trailing})=>({key,label,text,...(subject?{subject}:{}),
          ...(leading?{leading}:{}),...(trailing?{trailing}:{}),
          ...(separator!==undefined?{separator}:{})}))};
    });
  }
  function pins(rows){
    return rows.filter(core().isPin).map((row,i)=>{
      const body=core().pinText(row);
      if(!text(body))throw Error('writing.invalidSelection');
      return {row,body,placeholder:'[[QV_PIN:'+(i+1)+']]',targetSlot:row.targetSlot || 'auto'};
    });
  }
  function request(list){
    const rows=snapshot(list),items=pins(rows),ordered=pinVariants(items);
    let n=0;
    const references=rows.map(row=>{
      const {name:file,use,note}=row;
      if(core().isPin(row)){
        const {body,placeholder,targetSlot}=items[n++];
        const summary=core().pinSummary(body,maskText(note,ordered));
        return {file,use,note:'',priority:row.priority,placeholder,targetSlot,excerpts:[{location:targetSlot,text:summary}]};
      }
      return {file,use,note,...(core().priority(row)==='anchor'?{priority:'anchor'}:{}),
        excerpts:row.parts.map(p=>({location:p.label,text:p.text,...(p.subject?{subject:p.subject}:{})}))};
    });
    return maskReferences(references,ordered);
  }
  // Separate previously expanded passages before inspecting placeholders.
  // A literal marker inside an author's text is data, even on a later pass.
  function fragments(value,ordered){
    const found=ordered.filter(item=>value.includes(item.body));
    const markers=value.matchAll(marker);
    let token=markers.next().value;
    if(!found.length && !token)return [value];
    const parts=[];let start=0;
    while(start<value.length){
      let next=null,at=value.length;
      for(const item of found){
        const i=value.indexOf(item.body,start);
        if(i>=0 && i<at){next=item;at=i;}
      }
      // A short pin such as "1" must not split a returned marker. A longer
      // literal passage can itself contain a quoted marker and wins first.
      while(token && token.index<start)token=markers.next().value;
      const end=next?at+next.body.length:at;
      if(token && (token.index<at || token.index<end && token.index+token[0].length>end)){
        // Only expanded passages have a body. A raw token is still awaiting
        // expansion, even if the selected manuscript is a single digit.
        next={placeholder:token[0]};at=token.index;
      }
      if(!next)break;
      if(at>start)parts.push(value.slice(start,at));
      parts.push(next);start=at+(next.body ?? next.placeholder).length;
    }
    if(start<value.length)parts.push(value.slice(start));
    return parts;
  }
  const longest=items=>items.toSorted((a,b)=>b.body.length-a.body.length);
  const marker=/\[\[QV_PIN:\d+\]\]/g;
  const combine=(parts,expand)=>parts.map(part=>typeof part==='string'?part:part.body ?? expand(part.placeholder)).join('');
  // Textareas normalize newlines, instructions trim white space, and earlier
  // drafts can still contain the source before a rename or an accepted patch.
  function pinVariants(items){
    return longest(items.flatMap(({row,body,placeholder})=>{
      const seeds=new Set([body]),variants=new Set();
      if(row.patchedText!==undefined)seeds.add(core().pinSource(row));
      if(row.replacements?.length)seeds.add(core().pinSource({parts:row.parts}));
      for(const seed of seeds){
        const lf=seed.replace(/\r\n?/g,'\n');
        for(const value of new Set([seed,lf,lf.replace(/\n/g,'\r\n')])){
          variants.add(value).add(value.trimStart()).add(value.trimEnd()).add(value.trim());
        }
        variants.add(lf.replace(/\s+/gu,' ').trim());
      }
      return [...variants].filter(text).map(body=>({body,placeholder}));
    }));
  }
  function maskText(value,ordered){
    if(!ordered.length || !value)return value;
    return fragments(value,ordered).map(part=>typeof part==='string'?part:part.placeholder).join('');
  }
  // A note, a partial sample or an ordinary excerpt can contain a different
  // pin. Check the visible text too, preserving unrelated formatting.
  function maskReferences(refs,ordered){
    if(!ordered.length)return refs;
    const hide=value=>{
      if(typeof value!=='string')return value;
      const masked=maskText(value,ordered),visible=masked.replace(/\s+/gu,' ');
      if(visible===masked)return masked;
      const checked=maskText(visible,ordered);
      return checked===visible?masked:checked;
    };
    return refs.map(ref=>{
      if(!Array.isArray(ref?.excerpts))return ref;
      const copy={...ref};
      if(ref.file)copy.file=hide(ref.file);
      if(ref.note)copy.note=hide(ref.note);
      copy.excerpts=ref.excerpts.map(p=>{
        let text=hide(p.text);
        if(ref.placeholder && typeof text==='string')text=core().trimPinSummary(text);
        return {...p,text,...(!ref.placeholder && p.location?{location:hide(p.location)}:{})};
      });
      return copy;
    });
  }
  // A targeted revision cannot add a passage to another field. Keep both
  // the stored operation and its preview expanded, even if the marker is lost.
  function restoreEdits(operations,inputs){
    if(!inputs?.writingSelections?.length)return;
    const ordered=pinVariants(pins(snapshot(inputs.writingSelections)));
    if(!ordered.length)return;
    const values=v=>Array.isArray(v)?v:typeof v==='string'?[v]:[];
    for(const op of operations){
      if(op.kind!=='set')continue;
      // Each alternate greeting owns its own occurrences. Moving a token to
      // another item must not make up for an omission in the original item.
      const before=values(op.before),after=values(op.after),restored=after.slice();
      for(let i=0;i<Math.max(before.length,after.length);i++){
        const needed=new Map();
        for(const part of fragments(typeof before[i]==='string'?before[i]:'',ordered)){
          if(typeof part==='string' || part.body===undefined)continue;
          // The same token can stand for several spellings in one field.
          const slot=needed.get(part.placeholder) ?? {bodies:[],used:0};
          slot.bodies.push(part.body);needed.set(part.placeholder,slot);
        }
        const take=token=>{
          const slot=needed.get(token);
          if(!slot || slot.used>=slot.bodies.length)throw Error('writing.invalidSelection');
          return slot.bodies[slot.used++];
        };
        if(typeof after[i]!=='string'){
          if(needed.size)throw Error('writing.invalidSelection');
          continue;
        }
        let value=fragments(after[i],ordered).map(item=>typeof item==='string'?item:take(item.placeholder)).join('');
        for(const slot of needed.values()){
          if(slot.used===slot.bodies.length)continue;
          // Keep the existing single-passage fallback. Repeated passages
          // cannot be safely reconstructed at an arbitrary position.
          if(slot.bodies.length>1 || Array.isArray(op.before))throw Error('writing.invalidSelection');
          value=[value,slot.bodies[0]].filter(Boolean).join('\n\n');
        }
        restored[i]=value;
      }
      if(Array.isArray(op.after))op.after=restored;
      else if(typeof op.after==='string')op.after=restored[0];
    }
  }
  const protocolKeys=new Set(['writingReferences','pinnedVerbatim','modules','intent','language','page','selectedCast',
    'writeScope','lockedFields','lockedCardFields','lockedEntryIds','characterPass']);
  const routingKeys=new Set(['id','ids','stUid','uid','field','fields','cardFields','target','role','lockedFields',
    'lockedCardFields','kind','mode','position','updatedAt','createdAt','length','stage','source','task','intent','language',
    'status','priority','targetSlot','placeholder','use','action','activation','modules','page']);
  function maskPins(input,list){
    // A later task can see a previously expanded draft three times. Only
    // replace text in outgoing copies, never in the local revision or receipt.
    const raw=key=>Array.isArray(input[key]) && input[key].some(row=>Array.isArray(row?.parts));
    const selected=list?.length?list:input.writingSelections ??
      (raw('writingReferences')?input.writingReferences:raw('pinnedVerbatim')?input.pinnedVerbatim:[]);
    if(!Array.isArray(selected) || !selected.length || !selected.some(core().isPin))return input;
    const items=pins(snapshot(selected));
    if(!items.length)return input;
    const output={...input};
    if(!input.writingReferences && input.writingSelections?.length)output.writingReferences=request(selected);
    delete output.writingSelections;
    const ordered=pinVariants(items);
    // A continuation may carry an older, already serialized summary.
    for(const key of ['writingReferences','pinnedVerbatim']){
      if(Array.isArray(input[key]))output[key]=maskReferences(raw(key)?request(input[key]):input[key],ordered);
    }
    // Only a script beat can use a speaker as a cast ID or narrator token.
    // A name typed in place of an ID is still authored text.
    const speaker=value=>value==='narrator' || value==='旁白' ||
      Array.isArray(input.availableCharacters) && input.availableCharacters.some(card=>same(card?.id,value));
    function mask(value,key,beat=false){
      // Lists of field names and IDs are protocol data. A fields object,
      // however, carries authored values and needs the same protection.
      if(Array.isArray(value))return value.map(item=>mask(item,key,key==='beats'));
      if(value && typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>
        [k,beat && k==='speaker' && speaker(v)?v:mask(v,k)]));
      if(typeof value!=='string' || routingKeys.has(key) || /Ids?$/.test(key))return value;
      return maskText(value,ordered);
    }
    for(const key of Object.keys(output)){
      if(!protocolKeys.has(key))output[key]=mask(output[key],key);
    }
    return output;
  }
  function restorePins(plan,inputs=plan.creationInput,context={},appendFrom=0){
    const kind=plan.task?.slice(7);
    if(!['character','world'].includes(kind) || !inputs?.writingSelections?.length)return plan;
    const items=pins(snapshot(inputs.writingSelections));
    if(!items.length)return plan;
    const op=plan.operations.find(item=>item.kind==='add'),work=op.value;
    const both=inputs.modules?.includes('character') && inputs.modules.includes('world');
    const world=kind==='world',byToken=new Map(items.map(item=>[item.placeholder,item]));
    const destination=item=>!both || (item.targetSlot==='world:new-entry')===world;
    const ordered=longest(items);
    const allowed=(item,field)=>destination(item) && (world?field==='content':
      field==='description' || item.targetSlot==='auto' &&
        ['personality','scenario','first_mes','mes_example','creator_notes','alternate_greetings'].includes(field));
    const done=new Set(),pinnedEntries=new Map(),locked=new Set((plan.lockedEntryIds || []).map(root.TAStore.idKey));
    const entries=world?work.entries:[work],slots=[];
    for(const [position,row] of entries.entries()){
      const fields=world?root.NIJANAI.ENTRY_FIELDS:root.NIJANAI.CARD_FIELDS;
      for(const field of Object.keys(fields)){
        const value=row[field],array=Array.isArray(value);
        for(const [index,body] of (array?value:[value]).entries()){
          if(typeof body!=='string')continue;
          const slot={row,field,index,parts:fragments(body,ordered),array,protected:world?position<appendFrom || row.locked===true || locked.has(root.TAStore.idKey(row.id)):
            plan.lockedFields?.includes(field) || work.lockedFields?.includes(field)};
          slots.push(slot);
          for(const item of slot.parts)if(typeof item!=='string' && item.body!==undefined && allowed(item,field))done.add(item);
        }
      }
    }
    function pinEntry(entry,item){
      entry.locked=true;
      const renamed=item.row.replacements?.filter(r=>r.from && r.to.trim() && item.body.includes(r.to))
        .sort((a,b)=>b.from.length-a.from.length)[0];
      const hero=[context.created?.character?.name,context.previousDrafts?.character?.name,renamed?.to,
        context.reference?.card?.name].find(text);
      if(hero)entry.keys=[...new Set([hero,...(entry.keys || [])])];
      if(!locked.has(root.TAStore.idKey(entry.id))){
        locked.add(root.TAStore.idKey(entry.id));
        (plan.lockedEntryIds??=[]).push(entry.id);
      }
    }
    for(const slot of slots){
      if(slot.protected)continue;
      const {row,field,index,parts,array}=slot;
      // A single expansion pass preserves literal dollar signs and even other
      // placeholder-looking strings inside the author's own manuscript.
      const expanded=combine(parts,token=>{
        const item=byToken.get(token);
        if(!item || !allowed(item,field) || done.has(item))return '';
        done.add(item);
        if(world)pinnedEntries.set(row,item);
        return item.body;
      });
      if(array)row[field][index]=expanded;
      else row[field]=expanded;
    }
    for(const [entry,item] of pinnedEntries)pinEntry(entry,item);
    for(const item of items){
      if(!destination(item) || done.has(item))continue;
      if(!world){
        if(plan.lockedFields?.includes('description') || work.lockedFields?.includes('description'))throw Error('只读锁已开启');
        work.description=[work.description,item.body].filter(Boolean).join('\n\n');
      }else{
        const entry={id:root.TAStore.uid('lore'),comment:item.row.name,content:item.body,keys:[],secondaryKeys:[],
          enabled:true,constant:false,selective:false,position:'before_char',depth:4,order:100,outletName:''};
        pinEntry(entry,item);work.entries.push(entry);
      }
    }
    if(world)work.entries=work.entries.filter((entry,index)=>index<appendFrom || entry.locked===true || text(entry.content));
    const result=root.NIJANCreation.draftResult({...plan,result:undefined});
    root.NIJANAI.validate(plan.task,result,context);
    plan.result=result;
    plan.pinWarnings=pinWarnings(plan,inputs.writingSelections);
    return plan;
  }
  function pinWarnings(plan,list=plan.creationInput?.writingSelections || []){
    const mappings=list.filter(core().isPin).flatMap(row=>row.replacements || []);
    if(!mappings.length)return [];
    const hits=[],world=plan.task==='create:world',work=plan.operations.find(item=>item.kind==='add')?.value;
    if(!work)return [];
    for(const row of world?work.entries:[work]){
      for(const field of Object.keys(world?root.NIJANAI.ENTRY_FIELDS:root.NIJANAI.CARD_FIELDS)){
        const values=row[field];
        for(const [index,body] of (Array.isArray(values)?values:[values]).entries()){
          if(typeof body!=='string')continue;
          for(const hit of core().scanOldNames(body,mappings,100-hits.length)){
            hits.push({...hit,field,name:world?row.comment:work.name,...(world?{entryId:row.id}:{}),
              ...(Array.isArray(values)?{index}:{})});
          }
          if(hits.length>=100)return hits;
        }
      }
    }
    return hits;
  }
  // Retain exact separators between adjacent TXT passages. Never insert the
  // headings or unselected paragraphs that lie between two selected parts.
  function withParts(row,parts,doc){
    const next={...row,parts};
    if(next.patchedText!==undefined && (row.parts.length!==parts.length || parts.some((p,i)=>
        p.key!==row.parts[i].key || p.text!==row.parts[i].text)))delete next.patchedText;
    if(core().isPin(next) && doc)next.parts=core().pinParts(doc,parts);
    return next;
  }
  function select(doc,keys,prior,brief,matched){
    const roles=core().roleHints(doc,keys,brief || '');
    // Ownership was confirmed when the passage was chosen. A later instruction
    // may omit the role, but must not detach or reassign that passage.
    if(same(doc.id,prior?.id) && prior?.parts?.some(p=>p.subject)){
      const confirmed=matched ?? (doc.edition===prior.edition && core().matchesSelection(doc,prior.parts)
        ? new Map(prior.parts.map(p=>[p.key,p])) : core().matchingParts(doc,prior.parts));
      for(const [key,part] of confirmed)if(part.subject)roles.set(key,part.subject);
    }
    const current={id:doc.id,edition:doc.edition,name:doc.name,use:prior?.use || (doc.category==='style'?'style':'facts'),note:prior?.note || '',
      ...options(prior),parts:prior?.parts || []};
    if(doc.edition!==prior?.edition)delete current.patchedText;
    return withParts(current,core().select(doc,keys).map(p=>roles.has(p.key)?{...p,subject:roles.get(p.key)}:p),doc);
  }
  function reselect(doc,prior,brief){
    const matched=core().matchingParts(doc,prior.parts);
    return select(doc,[...matched.keys()],prior,brief,matched);
  }
  // File imports and in-app edits use the same optimistic update. An imported
  // backup might reuse an edition token, so compare the entire previous row.
  function updateDocuments(documents,changes){
    const store=root.TAStore,next=documents.slice(),changed=[];
    for(const {prior,doc,category} of changes){
      const live=prior && store.byId(next,prior.id);
      if(prior && (!live || !store.sameValue(live,{...prior,id:live.id})))throw Error('writing.stale');
      const row={...live,...doc,id:live?.id ?? store.uid('source'),edition:store.uid('edition')};
      const normalized=core().categoryOf(category);
      if(normalized)row.category=normalized;else delete row.category;
      if(!core().valid(row))throw Error('writing.invalidSelection');
      if(live)next[next.indexOf(live)]=row;
      else next.push(row);
      changed.push(row);
    }
    const scopes=changes.every(p=>p.prior)?changed.map(row=>['writingReferences',row.id]):undefined;
    return {next,changed,scopes};
  }
  function frozen(plan){return plan.creationInput?.writingSelections || [];}
  function edited(state,plan){
    if(plan && same(state.writingDraftId,plan.id) && state.writingDraftRevision===(plan.draftRevision??null)){
      state.writingSelectionEdited=!root.TAStore.sameValue(snapshot(state.writingSelections),frozen(plan));
    }
  }
  function attach(state,plan,keepWindow=false){
    state.writingDraftId=plan.id;
    state.writingDraftRevision=plan.draftRevision??null;
    if(keepWindow)edited(state,plan);
    else{state.writingSelections=snapshot(frozen(plan));state.writingSelectionEdited=false;}
  }
  // Return false only when adopting a newer revision would discard an author's pending choices.
  function reconcile(state,plan,previous){
    if(!same(state.writingDraftId,plan.id)){attach(state,plan);return true;}
    if(state.writingDraftRevision===(plan.draftRevision??null))return true;
    if(state.writingSelectionEdited && !root.TAStore.sameValue(snapshot(state.writingSelections),frozen(plan))){
      if(!same(previous?.id,plan.id) || previous.draftRevision!==state.writingDraftRevision ||
          !root.TAStore.sameValue(frozen(previous),frozen(plan)))return false;
      attach(state,plan,true);return true;
    }
    attach(state,plan);return true;
  }
  root.TAWritingSourceSession={valid,snapshot,request,select,reselect,updateDocuments,edited,attach,reconcile,
    maskPins,restorePins,restoreEdits,pinWarnings,withParts};
})(globalThis);
