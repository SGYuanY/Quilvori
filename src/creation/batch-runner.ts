// Planning is independent of the Studio and storage. Callers own the transport
// and persist snapshots; restoring a checkpoint never starts a billable request.
(() => {
  type Pair=ReturnType<typeof createQuilvoriPairReview>;
  type Manuscripts=ReturnType<Pair['manuscripts']>;
  type Scope=NonNullable<Manuscripts['writeScope']>;
  type Reviewed=Parameters<Pair['combine']>[0];
  type Id=string|number;
  type Budget=number|{safeOutputTokens:number;effectiveMaxOutput?:number;thinkingReserve?:number};
  type Proposal=Scope & {title:string;rationale:string};
  type Group=Proposal & {id:string;estimatedTokens:number;safeOutputTokens:number};
  type Target={kind:'field';field:string}|{kind:'entry';id:Id}|{kind:'add'};
  type Filter={group:number;target:Target;reason:'locked'|'scope'|'duplicate'};
  type Row=Record<string,unknown>;
  const app=globalThis as typeof globalThis & {
    TAPairReview:Pair;
    TAStore:{idKey(id:unknown):string|undefined;byId<T extends {id:Id}>(rows:T[],id:unknown):T|undefined};
    TAModelProviders?:{estimatePayload(text:string):number};
    TAFirstCard?:{revision(text:string):string};
  };
  const pair=()=>app.TAPairReview;
  const key=(id:unknown)=>app.TAStore.idKey(id);
  const valid=(v:unknown):v is string=>typeof v==='string' && !/[\ud800-\udfff]/u.test(v);
  const filled=(v:unknown):v is string=>valid(v) && !!v.trim();
  const object=(v:unknown):v is Row=>!!v && typeof v==='object' && !Array.isArray(v);
  const clone=<T>(v:T)=>structuredClone(v);
  function check(value:unknown,reason='pair.invalid'):asserts value{
    if(!value)throw Error(reason);
  }
  function allowance(budget:Budget){
    const limit=typeof budget==='number'?budget:budget.safeOutputTokens;
    check(Number.isSafeInteger(limit) && limit>0);
    // Tiny reported caps can be below the normal 2048-token planning floor.
    return typeof budget==='number' || !budget.effectiveMaxOutput ? limit :
      Math.min(limit,Math.max(1,budget.effectiveMaxOutput-(budget.thinkingReserve ?? 0)));
  }
  const scopeOf=({cardFields,entryIds,allowAddEntries}:Scope):Scope=>({cardFields:[...cardFields],entryIds:[...entryIds],allowAddEntries});
  function targets(scope:Scope):Target[]{
    return [...scope.cardFields.map(field=>({kind:'field' as const,field})),
      ...scope.entryIds.map(id=>({kind:'entry' as const,id})),...scope.allowAddEntries?[{kind:'add' as const}]:[]];
  }
  function scopeOfTargets(items:Target[]):Scope{
    return {cardFields:items.flatMap(t=>t.kind==='field'?[t.field]:[]),
      entryIds:items.flatMap(t=>t.kind==='entry'?[t.id]:[]),allowAddEntries:items.some(t=>t.kind==='add')};
  }
  function targetKey(t:Target){
    return t.kind==='entry'?'e:'+key(t.id):t.kind==='field'?'c:'+t.field:'add';
  }
  function cost(input:Manuscripts,target:Target){
    if(target.kind==='add')return 1600;
    const value=target.kind==='entry' ? app.TAStore.byId(input.book?.entries ?? [],target.id) : input.card?.[target.field];
    const serialized=JSON.stringify(value ?? '');
    // Each proposed operation also carries an address, citation and short advice.
    return 160+(app.TAModelProviders?.estimatePayload(serialized) ?? Math.ceil(serialized.length*1.4));
  }
  type Advice=NonNullable<Manuscripts['selectedAdvice']>[number];
  function matches(input:Manuscripts,advice:Advice,t:Target){
    return advice.sources.some(({target,id,field})=>{
      if(key(id)===undefined || !Object.hasOwn(pair().fields,target) || !pair().fields[target].includes(field))return false;
      if(t.kind==='field')return target==='character' && key(input.card?.id)===key(id) && t.field===field;
      if(t.kind==='entry')return target==='entry' && key(t.id)===key(id);
      return !!input.book && (target==='entry'?!!app.TAStore.byId(input.book.entries,id):
        key(target==='book'?input.book.id:input.card?.id)===key(id));
    });
  }
  function exclusion(input:Manuscripts,t:Target):'locked'|'scope'|undefined{
    const {writeScope:scope,lockedCardFields,lockedEntryIds}=input;
    if(t.kind==='field'){
      if(lockedCardFields?.includes(t.field))return 'locked';
      if(scope && !scope.cardFields.includes(t.field))return 'scope';
    }else if(t.kind==='entry'){
      if(lockedEntryIds?.some(id=>key(id)===key(t.id)))return 'locked';
      if(scope && !scope.entryIds.some(id=>key(id)===key(t.id)))return 'scope';
    }else if(!input.book || scope && !scope.allowAddEntries)return 'scope';
    if(input.selectedAdvice && !input.selectedAdvice.some(item=>matches(input,item,t)))return 'scope';
  }
  function batchTargets(input:Manuscripts){
    const scope=input.writeScope ?? {cardFields:pair().fields.character.filter(f=>input.card && (input.selectedAdvice || input.card[f]!=null)),
      entryIds:input.book?.entries.map(e=>e.id) ?? [],allowAddEntries:false};
    return targets(scope).filter(t=>!exclusion(input,t));
  }
  function shouldBatchPair(input:Manuscripts,budget:Budget){
    return batchTargets(input).reduce((n,t)=>n+cost(input,t),0)>allowance(budget);
  }
  function validateGroup(input:Manuscripts,raw:unknown,index:number):Proposal{
    function outside(path:string,value?:unknown):never{
      const detail=['groups['+index+'].'+path,pair().protocolPart(value)].filter(Boolean).join(' · ');
      throw Object.assign(Error('pair.outside'),{code:'pair-validation',detail});
    }
    check(object(raw) && filled(raw.title) && filled(raw.rationale) && Array.isArray(raw.cardFields) &&
      Array.isArray(raw.entryIds) && typeof raw.allowAddEntries==='boolean' &&
      (raw.cardFields.length || raw.entryIds.length || raw.allowAddEntries));
    if(raw.allowAddEntries && !input.book)outside('allowAddEntries');
    const cardFields=raw.cardFields.map((field:unknown,i)=>{
      if(!input.card || !filled(field) || !pair().fields.character.includes(field))outside('cardFields['+i+']',field);
      return field;
    });
    const entryIds=raw.entryIds.map((id:unknown,i)=>{
      const entry=app.TAStore.byId(input.book?.entries ?? [],id);
      if(!entry)outside('entryIds['+i+']',id);
      return entry.id;
    });
    return {title:raw.title,rationale:raw.rationale,cardFields,entryIds,allowAddEntries:raw.allowAddEntries};
  }
  function validatePairPlan(input:Manuscripts,raw:unknown){
    check(object(raw) && filled(raw.summary) && Array.isArray(raw.groups) && raw.groups.length &&
      Object.keys(raw).every(k=>['summary','groups'].includes(k)));
    const groups=raw.groups.map((g:unknown,i)=>{
      check(object(g) && Object.keys(g).every(k=>['title','rationale','cardFields','entryIds','allowAddEntries'].includes(k)));
      return validateGroup(input,g,i);
    });
    return {summary:raw.summary,groups};
  }
  function makeGroup(input:Manuscripts,g:Proposal,items:Target[],id:string,safeOutputTokens:number):Group{
    return {id,title:g.title,rationale:g.rationale,...scopeOfTargets(items),safeOutputTokens,
      estimatedTokens:items.reduce((n,t)=>n+cost(input,t),0)};
  }
  function planPairBatches(input:Manuscripts,raw:unknown,budget:Budget){
    const plan=validatePairPlan(input,raw),limit=allowance(budget),seen=new Set<string>();
    const groups:Group[]=[],filtered:Filter[]=[];
    for(const [index,g] of plan.groups.entries()){
      let pending:Target[]=[],used=0,part=0;
      const flush=()=>{
        if(pending.length)groups.push(makeGroup(input,g,pending,'g'+(index+1)+'.'+(++part),limit));
        pending=[];used=0;
      };
      for(const target of targets(g)){
        const id=targetKey(target),reason=exclusion(input,target) ?? (seen.has(id)?'duplicate':undefined);
        if(reason){filtered.push({group:index+1,target,reason});continue;}
        seen.add(id);
        const size=cost(input,target);
        // A single long field stays one destination and can use local patches.
        if(used+size>limit)flush();
        pending.push(target);used+=size;
      }
      flush();
    }
    return {summary:plan.summary,groups,filtered};
  }

  type Status='awaiting_confirm'|'running'|'paused'|'stopped'|'failed'|'completed';
  type Item=Group & {enabled:boolean;status:'pending'|'running'|'completed'|'failed'|'skipped';summary?:string;error?:string;empty?:boolean};
  const pending=(group:Item)=>group.enabled && group.status==='pending';
  type Snapshot={version:1;profileId:string;revision:string;status:Status;confirmed?:boolean;groups:Item[];reviewed:Reviewed|null};
  type Retry={note?:string;retryHint?:string};
  type BatchInput=Manuscripts & {intent:'revise';batch:{title:string;rationale:string;safeOutputTokens:number;note?:string;retryReason?:string;retryDetail?:string};
    previousBatches:{title:string;summary:string}[]};
  type Options={manuscripts:Manuscripts;groups:Group[];profileId?:string;
    runBatch(input:BatchInput,options:{group:Group;profileId:string;signal:AbortSignal}):Promise<Reviewed>;
    combine?:Pair['combine'];onChange?(state:Snapshot):void;
    onGroupError?(id:string,code:string,error:unknown,signal:AbortSignal):void;
    retryHint?(id:string):string|undefined};
  // Only the projected plan, never the request, error object, connection or
  // original raw reply, crosses the checkpoint boundary.
  function portable<T>(value:T):T{
    return JSON.parse(JSON.stringify(value,(k,v)=>{
      if(/^(?:__proto__|prototype|constructor|rawReply|api[_-]?key|keyMaterial|(?:api|access|refresh)?[_-]?token|authorization|private[_-]?key|credentials|password|secret|headers|customHeaders|config|dataUrl)$/i.test(k))return;
      if(typeof v==='string')check(!/data\s*:\s*image\/[^,]*;\s*base64\s*,|-----BEGIN [^-]*PRIVATE KEY-----/i.test(v),'pair.invalidValue');
      return v;
    }));
  }
  function fingerprint(value:Manuscripts){
    const text=JSON.stringify(value);
    // The isolated pair-review bundle can run without the first-card module.
    return app.TAFirstCard?.revision(text) ??
      Array.from(text).reduce((hash,ch)=>Math.imul(hash,31)+ch.codePointAt(0)!|0,0).toString(36);
  }
  function revisionBasis(input:Manuscripts & {sessionMemoryDigest?:Row}){
    const basis={...input};
    if(basis.sessionMemoryDigest){
      const {acceptedSummary,updatedAt,...memory}=basis.sessionMemoryDigest;
      if(memory.toneAndGenre || (Array.isArray(memory.lockedFacts) && memory.lockedFacts.length) ||
          (Array.isArray(memory.rejectedDirections) && memory.rejectedDirections.length))basis.sessionMemoryDigest=memory;
      else delete basis.sessionMemoryDigest;
    }
    return fingerprint(basis);
  }
  const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
  // Reconstruct only the checkpoint comparison copy. Every request still reads
  // the live manuscript, and a second edit to an accepted destination is stale.
  function rollbackApplied(live:Manuscripts,preview:Reviewed|null){
    const basis=clone(live),{card,book,writeScope}=basis;
    if(!preview)return basis;
    check(Array.isArray(preview.operations),'pair.stale');
    const removed=[];
    for(const op of preview.operations){
      if(!op.applied)continue;
      const character=op.path[0]==='characters';
      check(op.path.length===1 && (character?card && op.kind==='set' && op.entryId==null:
        op.path[0]==='worldBooks' && book) && key(op.id)===key(character?card?.id:book?.id),'pair.stale');
      if(op.kind==='set'){
        const target=character?'character':op.entryId==null?'book':'entry';
        const row=character?card:op.entryId==null?book:app.TAStore.byId(book?.entries ?? [],op.entryId);
        check(row && pair().fields[target].includes(op.field) && same(row[op.field],op.after),'pair.stale');
        if(op.before===undefined)delete row[op.field];
        else row[op.field]=op.before;
      }else if(op.kind==='add-entry'){
        check(book,'pair.stale');
        const row=app.TAStore.byId(book.entries,op.value.id);
        check(row && same(pair().project(row,'entry'),pair().project({...op.value,id:row.id},'entry')),'pair.stale');
        book.entries.splice(book.entries.indexOf(row),1);
        book.scope.totalEntries--;
      }else{
        check(book && op.kind==='delete-entry' && key(op.entryId)===key(op.before.id) &&
          !app.TAStore.byId(book.entries,op.entryId),'pair.stale');
        removed.push(op);
      }
    }
    if(book && removed.length){
      const selected=book.scope.mode==='selected_entries'?preview.pair.entryIds:null;
      // Later batches see a shorter book. Sort and insert in the same
      // coordinate system, using the original selection for a partial read.
      const restore=removed.map(op=>({op,index:selected?selected.findIndex(id=>key(id)===key(op.entryId)):op.beforeIndex}));
      for(const {op,index} of restore.sort((a,b)=>a.index-b.index)){
        check(Number.isSafeInteger(index) && index>=0 && index<=book.entries.length,'pair.stale');
        book.entries.splice(index,0,pair().project(op.before,'entry'));
        book.scope.totalEntries++;
      }
      // The picker drops deleted rows when it refreshes an explicit write scope.
      if(writeScope){
        const wanted=new Set([...writeScope.entryIds.map(key),...removed.map(op=>key(op.entryId))]);
        writeScope.entryIds=book.entries.filter(row=>wanted.has(key(row.id))).map(row=>row.id);
      }
    }
    return basis;
  }
  const hardErrors=new Set(['auth-failed','missing-key','invalid-key','no-endpoint','invalid-url','no-model','profile-missing',
    'connection-changed','rate-limited','pair.stale','session-save-failed']);
  const localErrors=new Set(['safety-blocked','incomplete-output','invalid-output','empty-output','header-echo','pair-validation',
    'writing.invalidSelection','request-failed','network','timeout','first-byte-timeout','idle-timeout','protocol-error','cors',
    'model-not-found','invalid-work','input-too-large','interrupted','cancelled']);
  function errorCode(error:unknown){
    if(!object(error))return 'request-failed';
    const http=Number(error.httpStatus ?? error.status ?? error.code);
    if(http===401 || http===403)return 'auth-failed';
    if(http===429)return 'rate-limited';
    const code=error.message==='pair.stale'?'pair.stale':error.code ?? error.message;
    return typeof code==='string' && code.length<=64 && (hardErrors.has(code) || localErrors.has(code) ||
      /^(?:pair\.[a-z]+|budget-[a-z-]+)$/i.test(code))?code:'request-failed';
  }
  function createPairBatchRunner(options:Options){
    const input=clone(options.manuscripts),profileId=options.profileId ?? '',combine=options.combine ?? pair().combine;
    let basis=input,revision=revisionBasis(input);
    const permitted=new Set(options.groups.flatMap(g=>targets(g).map(targetKey)));
    function checkedGroups(rows:Group[],source:Manuscripts):Item[]{
      const ids=new Set<string>(),seen=new Set<string>();
      const list=rows.map((raw,i)=>{
        const g=validateGroup(source,raw,i),items=targets(g);
        check(filled(raw.id) && !ids.has(raw.id));ids.add(raw.id);
        for(const t of items){
          const key=targetKey(t);
          check(!exclusion(source,t) && permitted.has(key),'pair.outsideWriteScope');
          check(!seen.has(key),'pair.duplicate');seen.add(key);
        }
        return {...makeGroup(source,g,items,raw.id,allowance(raw.safeOutputTokens)),enabled:true,status:'pending' as const};
      });
      check(seen.size===permitted.size);
      return list;
    }
    // On restore, deleted targets can be checked only after the preview is
    // available. New plans are checked before the first confirmation.
    let groups:Item[]=options.groups.map(g=>({...scopeOf(g),id:g.id,title:g.title,rationale:g.rationale,
      estimatedTokens:g.estimatedTokens,safeOutputTokens:g.safeOutputTokens,enabled:true,status:'pending'}));
    let status:Status='awaiting_confirm',confirmed=false,reviewed:Reviewed|null=null;
    let controller:AbortController|undefined,job:Promise<void>|undefined;
    function serialize():Snapshot{return portable({version:1 as const,profileId,revision,status,confirmed,groups,reviewed});}
    function emit(){options.onChange?.(serialize());}
    function find(id:string){
      const group=groups.find(g=>g.id===id);check(group,'pair.outside');return group;
    }
    function toggleGroup(id:string,enabled:boolean){
      check(status==='awaiting_confirm' && typeof enabled==='boolean');
      find(id).enabled=enabled;emit();
    }
    function reorderGroups(ids:string[]){
      check(status==='awaiting_confirm' && ids.length===groups.length && new Set(ids).size===ids.length);
      groups=ids.map(find);emit();
    }
    function validateReview(plan:Reviewed,scope:Scope,fresh=false){
      check(plan?.pair && Array.isArray(plan.operations) && filled(plan.result?.summary) && Array.isArray(plan.result?.suggestions) &&
        pair().sameWriteScope(plan.pair.writeScope,scope) && key(plan.pair.cardId)===key(input.card?.id) &&
        key(plan.pair.bookId)===key(input.book?.id),'pair.outsideWriteScope');
      check(plan.operations.every(op=>Number.isInteger(op.adviceIndex) && !!plan.result.suggestions[op.adviceIndex] &&
        (!fresh || !op.applied && !op.rejected)));
      pair().checkSources({characters:input.card?[input.card]:[],worldBooks:input.book?[input.book]:[]},plan,
        plan.result.suggestions.map((_,i)=>i));
    }
    function settled(rows:Item[],waiting:Status='paused'):Status{
      return rows.some(pending)?waiting:rows.some(g=>g.status==='failed')?'failed':'completed';
    }
    function restore(snapshot:Snapshot){
      check(!job && status==='awaiting_confirm' && snapshot?.version===1 &&
        snapshot.profileId===profileId && Array.isArray(snapshot.groups),'pair.stale');
      const saved=portable(snapshot),original=rollbackApplied(input,saved.reviewed);
      const hash=revisionBasis(original);
      check(saved.revision===hash || saved.confirmed===undefined && saved.revision===fingerprint(original),'pair.stale');
      const next=checkedGroups(saved.groups,original);
      for(const [i,g] of next.entries()){
        const row=saved.groups[i]!;
        check(typeof row.enabled==='boolean' && ['pending','running','completed','failed','skipped'].includes(row.status));
        check(row.enabled || row.status==='pending');
        g.enabled=row.enabled;g.status=row.status==='running'?'pending':row.status;
        if(row.summary)g.summary=row.summary;
        if(row.error)g.error=errorCode({code:row.error});
        if(row.empty===true){check(g.status==='completed');g.empty=true;}
      }
      const done=next.filter(g=>g.status==='completed');
      check(!!done.length===!!saved.reviewed);
      if(saved.reviewed){
        validateReview(saved.reviewed,scopeOfTargets(done.flatMap(targets)));
        if(!saved.reviewed.result.suggestions.length)for(const g of done)g.empty=true;
        // A checkpoint cannot turn a populated destination into a retryable one.
        for(const g of done.filter(g=>g.empty)){
          check(!saved.reviewed.operations.some(op=>op.kind==='add-entry'?g.allowAddEntries:
            op.entryId!=null?g.entryIds.some(id=>key(id)===key(op.entryId)):op.kind==='set' && g.cardFields.includes(op.field)));
        }
      }
      check(['awaiting_confirm','running','paused','stopped','failed','completed'].includes(saved.status));
      const approved=saved.confirmed ?? (saved.status!=='awaiting_confirm' &&
        (saved.status!=='stopped' || next.some(g=>g.status!=='pending')));
      check(typeof approved==='boolean' && (approved?saved.status!=='awaiting_confirm':
        ['awaiting_confirm','stopped'].includes(saved.status) && next.every(g=>g.status==='pending')));
      check(saved.status!=='completed' || settled(next)==='completed');
      groups=next;reviewed=saved.reviewed;confirmed=approved;basis=original;revision=hash;
      status=['awaiting_confirm','stopped','paused'].includes(saved.status)?saved.status:settled(next);
      emit();
    }
    function batchInput(group:Item,optionsForRetry:Retry):BatchInput{
      const previousBatches=groups.filter(g=>g.status==='completed').map(g=>({title:g.title,summary:g.summary ?? ''}));
      const batch:BatchInput['batch']={title:group.title,rationale:group.rationale,safeOutputTokens:group.safeOutputTokens};
      if(filled(optionsForRetry.note))batch.note=optionsForRetry.note.trim();
      if(group.error){
        batch.retryReason=group.error;
        const detail=optionsForRetry.retryHint ?? options.retryHint?.(group.id);
        if(detail && /^(?:pair\.|pair-validation)/.test(group.error) && detail.length<=300 &&
          /^(?:changes|addEntries|deleteEntries|sources|groups)(?:\[\d+\])?(?:\.\w+(?:\[\d+\])?)*(?: (?:·|\/) [\w.#:-]+){0,3}$/.test(detail))
          batch.retryDetail=detail;
      }
      const context:BatchInput={...clone(input),intent:'revise',writeScope:scopeOf(group),previousBatches,batch};
      if(context.selectedAdvice){
        const destinations=targets(group);
        context.selectedAdvice=context.selectedAdvice.filter(item=>destinations.some(t=>matches(input,item,t)));
        check(context.selectedAdvice.length,'pair.outside');
      }
      return context;
    }
    async function execute(queue:Item[],retry:Retry,waiting:Status){
      for(const group of queue){
        if(status!=='running')break;
        controller=new AbortController();
        const {signal}=controller;
        group.status='running';emit();
        if(signal.aborted)return;
        try{
          const fresh=await options.runBatch(batchInput(group,retry),{group:clone(group),profileId,signal});
          if(signal.aborted)return;
          validateReview(fresh,group,true);
          // A later deletion addresses the original order even after earlier
          // deletions have shifted the current indices. Undo has its own receipt.
          if(basis.book?.scope.mode==='full')for(const op of fresh.operations){
            if(op.kind==='delete-entry')op.beforeIndex=basis.book.entries.findIndex(row=>key(row.id)===key(op.entryId));
          }
          const next=reviewed ? {...reviewed,...combine(clone(reviewed),clone(fresh),'batch')} : fresh;
          const safe=portable(next);
          if(reviewed?.pair.entryIds)safe.pair.entryIds=reviewed.pair.entryIds;
          validateReview(safe,scopeOfTargets(groups.filter(g=>g===group || g.status==='completed').flatMap(targets)));
          reviewed=safe;group.summary=Array.from(fresh.result.summary.split(/[\r\n。！？.!?]/u,1)[0] ?? '').slice(0,160).join('');
          group.status='completed';delete group.error;
          if(!fresh.result.suggestions.length && !fresh.operations.length)group.empty=true;
        }catch(error){
          if(signal.aborted)return;
          group.status='failed';group.error=errorCode(error);
          if(hardErrors.has(group.error))status='paused';
          options.onGroupError?.(group.id,group.error,error,signal);
        }finally{controller=undefined;}
        const pausedByError=group.error && hardErrors.has(group.error);
        if(!pausedByError && (group===queue.at(-1) || status!=='running'))status=settled(groups,waiting);
        emit();
      }
    }
    function start(queue:Item[],retry:Retry={}){
      check(!job && confirmed && queue.length);
      const waiting=status==='stopped'?'stopped':'paused';
      status='running';
      job=Promise.resolve().then(()=>execute(queue,retry,waiting)).finally(()=>{job=undefined;});
      return job;
    }
    function confirmAndStart(){
      check(status==='awaiting_confirm' && groups.some(g=>g.enabled),'pair.choose');
      const checked=checkedGroups(groups,input);
      groups=checked.map((g,i)=>({...g,enabled:groups[i]!.enabled}));
      confirmed=true;
      return start(groups.filter(pending));
    }
    function pause(){if(status==='running'){status='paused';emit();}}
    function resume(){
      check(confirmed && !job && (status==='paused' || status==='stopped'));
      return start(groups.filter(pending));
    }
    function stop(){
      if(status==='stopped' || status==='completed')return;
      status='stopped';controller?.abort();
      for(const g of groups)if(g.status==='running')g.status='pending';
      emit();
    }
    function recoverable(id:string){
      const group=find(id);
      check(!job && confirmed && group.enabled && (group.status!=='completed' || group.empty));
      return group;
    }
    function skipGroup(id:string){
      const group=recoverable(id);
      check(group.status==='failed' || pending(group));
      group.status='skipped';
      status=settled(groups,status==='stopped'?'stopped':'paused');emit();
    }
    function retry(id:string,split:boolean,retryOptions:Retry={}){
      const group=recoverable(id),items=targets(group);
      check(!split || items.length>1,'pair.outside');
      if(group.empty){
        const done=groups.filter(g=>g!==group && g.status==='completed');
        if(done.length)reviewed!.pair.writeScope=scopeOfTargets(done.flatMap(targets));
        else reviewed=null;
        group.status='pending';delete group.empty;delete group.summary;
      }
      if(!split)return start([group],retryOptions);
      const mid=Math.ceil(items.length/2);
      const children=[items.slice(0,mid),items.slice(mid)].map((part,i)=>({
        ...makeGroup(input,group,part,group.id+'-'+(i+1),group.safeOutputTokens),enabled:true,status:'pending' as const,error:group.error}));
      groups.splice(groups.indexOf(group),1,...children);
      return start(children,{...retryOptions,retryHint:retryOptions.retryHint ?? options.retryHint?.(id)});
    }
    function retryFailed(retryOptions:Retry={}){
      return start(groups.filter(g=>g.status==='failed'),retryOptions);
    }
    return {toggleGroup,reorderGroups,confirmAndStart,pause,resume,stop,skipGroup,retryFailed,
      retryGroup:(id:string,o?:Retry)=>retry(id,false,o),splitAndRetryGroup:(id:string,o?:Retry)=>retry(id,true,o),
      serialize,restore,get state(){return serialize();},get status(){return status;},
      get groups(){return clone(groups);},get reviewed(){return clone(reviewed);}};
  }

  function worldBatchSize({length,safeOutputTokens,previousSize,truncated=false}:
    {length:'short'|'standard'|'deep';safeOutputTokens:number;previousSize?:number;truncated?:boolean}){
    if(length==='deep')return 1;
    const cap=length==='short'?4:2;
    const affordable=Math.max(1,Math.floor(allowance(safeOutputTokens)/(length==='short'?768:1600)));
    const prior=previousSize && Number.isInteger(previousSize) && previousSize>0 ? previousSize : 0;
    const target=truncated ? Math.max(1,Math.floor((prior || cap)/2)) : prior?prior+1:cap;
    return Math.min(cap,affordable,target);
  }
  type Pass={pass:1|2|3|4;fields:string[];offset?:number;count?:number};
  function characterPasses({alternateCount=0,includeInstructions=false,safeOutputTokens=8192}={}){
    check(Number.isSafeInteger(alternateCount) && alternateCount>=0);
    const passes:Pass[]=[{pass:1,fields:['name','description','personality','scenario','creator_notes','tags']},
      {pass:2,fields:['first_mes','mes_example']}];
    const batch=allowance(safeOutputTokens)>=4096?2:1;
    for(let i=0;i<alternateCount;i+=batch)
      passes.push({pass:3,fields:['alternate_greetings'],offset:i,count:Math.min(batch,alternateCount-i)});
    if(includeInstructions)passes.push({pass:4,fields:['system_prompt','post_history_instructions'],offset:alternateCount});
    return passes;
  }
  function mergeCharacterPass(previous:Row,pass:Pass,response:unknown){
    check(object(response) && (!Object.hasOwn(response,'character') || Object.keys(response).length===1),'pair.invalidValue');
    const part=object(response) && Object.hasOwn(response,'character') ? response.character : response;
    check(object(part) && Object.keys(part).length && Object.keys(part).every(f=>pass.fields.includes(f)),'pair.outside');
    check(pass.pass===1 ? !Object.keys(previous).length && filled(part.name) :
      filled(previous.name) && (pass.pass===2 ? filled(part.first_mes) : filled(previous.first_mes)),'pair.invalidValue');
    if(pass.pass===4){
      const greetings=previous.alternate_greetings ?? [];
      check(Array.isArray(greetings) && greetings.length===pass.offset,'pair.invalidValue');
    }
    const result=clone(previous);
    for(const [field,value] of Object.entries(part)){
      if(field==='alternate_greetings'){
        const prior=previous[field] ?? [];
        check(Array.isArray(prior) && prior.length===pass.offset && Array.isArray(value) &&
          value.length===pass.count && value.every(filled),'pair.invalidValue');
        result[field]=[...prior,...value];
      }else{
        check(!Object.hasOwn(previous,field) && (field==='tags'?Array.isArray(value) && value.every(filled):valid(value)),'pair.invalidValue');
        result[field]=clone(value);
      }
    }
    return result;
  }
  Object.assign(globalThis,{TABatchRunner:{pairOutputLimit:allowance,shouldBatchPair,batchTargets,revisionBasis,validatePairPlan,planPairBatches,createPairBatchRunner,
    worldBatchSize,characterPasses,mergeCharacterPass}});
})();
