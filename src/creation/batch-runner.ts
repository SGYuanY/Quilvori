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
  function exclusion(input:Manuscripts,t:Target):'locked'|'scope'|undefined{
    const {writeScope:scope,lockedCardFields,lockedEntryIds}=input;
    if(t.kind==='field'){
      if(lockedCardFields?.includes(t.field))return 'locked';
      if(scope && !scope.cardFields.includes(t.field))return 'scope';
    }else if(t.kind==='entry'){
      if(lockedEntryIds?.some(id=>key(id)===key(t.id)))return 'locked';
      if(scope && !scope.entryIds.some(id=>key(id)===key(t.id)))return 'scope';
    }else if(scope && !scope.allowAddEntries)return 'scope';
  }
  function shouldBatchPair(input:Manuscripts,budget:Budget){
    const scope=input.writeScope ?? {cardFields:pair().fields.character.filter(f=>input.card?.[f]!=null),
      entryIds:input.book?.entries.map(e=>e.id) ?? [],allowAddEntries:false};
    return targets(scope).reduce((n,t)=>n+(exclusion(input,t)?0:cost(input,t)),0)>allowance(budget);
  }
  function validateGroup(input:Manuscripts,raw:unknown):Proposal{
    check(object(raw) && filled(raw.title) && filled(raw.rationale) && Array.isArray(raw.cardFields) &&
      Array.isArray(raw.entryIds) && typeof raw.allowAddEntries==='boolean' &&
      (raw.cardFields.length || raw.entryIds.length || raw.allowAddEntries));
    check(!raw.allowAddEntries || input.book,'pair.outside');
    const cardFields=raw.cardFields.map((field:unknown)=>{
      check(input.card && filled(field) && pair().fields.character.includes(field),'pair.outside');
      return field;
    });
    const entryIds=raw.entryIds.map((id:unknown)=>{
      const entry=app.TAStore.byId(input.book?.entries ?? [],id);
      check(entry,'pair.outside');
      return entry.id;
    });
    return {title:raw.title,rationale:raw.rationale,cardFields,entryIds,allowAddEntries:raw.allowAddEntries};
  }
  function validatePairPlan(input:Manuscripts,raw:unknown){
    check(object(raw) && filled(raw.summary) && Array.isArray(raw.groups) && raw.groups.length &&
      Object.keys(raw).every(k=>['summary','groups'].includes(k)));
    const groups=raw.groups.map((g:unknown)=>{
      check(object(g) && Object.keys(g).every(k=>['title','rationale','cardFields','entryIds','allowAddEntries'].includes(k)));
      return validateGroup(input,g);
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
  type Item=Group & {enabled:boolean;status:'pending'|'running'|'completed'|'failed';summary?:string;error?:string};
  const pending=(group:Item)=>group.enabled && group.status==='pending';
  type Snapshot={version:1;profileId:string;revision:string;status:Status;groups:Item[];reviewed:Reviewed|null};
  type BatchInput=Manuscripts & {intent:'revise';batch:{title:string;rationale:string;safeOutputTokens:number};
    previousBatches:{title:string;summary:string}[]};
  type Options={manuscripts:Manuscripts;groups:Group[];profileId?:string;
    runBatch(input:BatchInput,options:{group:Group;profileId:string;signal:AbortSignal}):Promise<Reviewed>;
    combine?:Pair['combine'];onChange?(state:Snapshot):void};
  // Only the projected plan, never the request, error object, connection or
  // original raw reply, crosses the checkpoint boundary.
  function portable<T>(value:T):T{
    return JSON.parse(JSON.stringify(value,(k,v)=>{
      if(/^(?:__proto__|prototype|constructor|rawReply|api[_-]?key|keyMaterial|(?:api|access|refresh)?[_-]?token|authorization|private[_-]?key|credentials|password|secret|headers|customHeaders|config|dataUrl)$/i.test(k))return;
      if(typeof v==='string')check(!/data\s*:\s*image\/[^,]*;\s*base64\s*,|-----BEGIN [^-]*PRIVATE KEY-----/i.test(v),'pair.invalidValue');
      return v;
    }));
  }
  function createPairBatchRunner(options:Options){
    const input=clone(options.manuscripts),profileId=options.profileId ?? '',combine=options.combine ?? pair().combine;
    const original=JSON.stringify(input);
    // The isolated pair-review bundle can be used without the first-card module.
    const revision=app.TAFirstCard?.revision(original) ??
      Array.from(original).reduce((hash,ch)=>Math.imul(hash,31)+ch.codePointAt(0)!|0,0).toString(36);
    const permitted=new Set(options.groups.flatMap(g=>targets(g).map(targetKey)));
    function checkedGroups(rows:Group[]):Item[]{
      const ids=new Set<string>(),seen=new Set<string>();
      const list=rows.map(raw=>{
        const g=validateGroup(input,raw),items=targets(g);
        check(filled(raw.id) && !ids.has(raw.id));ids.add(raw.id);
        for(const t of items){
          const key=targetKey(t);
          check(!exclusion(input,t) && permitted.has(key),'pair.outsideWriteScope');
          check(!seen.has(key),'pair.duplicate');seen.add(key);
        }
        return {...makeGroup(input,g,items,raw.id,allowance(raw.safeOutputTokens)),enabled:true,status:'pending' as const};
      });
      check(seen.size===permitted.size);
      return list;
    }
    let groups=checkedGroups(options.groups),status:Status='awaiting_confirm',reviewed:Reviewed|null=null;
    let controller:AbortController|undefined,job:Promise<void>|undefined;
    function serialize():Snapshot{return portable({version:1 as const,profileId,revision,status,groups,reviewed});}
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
    function validateReview(plan:Reviewed,scope:Scope){
      check(plan?.pair && Array.isArray(plan.operations) && filled(plan.result?.summary) && Array.isArray(plan.result?.suggestions) &&
        pair().sameWriteScope(plan.pair.writeScope,scope) && key(plan.pair.cardId)===key(input.card?.id) &&
        key(plan.pair.bookId)===key(input.book?.id),'pair.outsideWriteScope');
      check(plan.operations.every(op=>Number.isInteger(op.adviceIndex) && !!plan.result.suggestions[op.adviceIndex] && !op.applied));
      pair().checkSources({characters:input.card?[input.card]:[],worldBooks:input.book?[input.book]:[]},plan,
        plan.result.suggestions.map((_,i)=>i));
    }
    function restore(snapshot:Snapshot){
      check(!job && status==='awaiting_confirm' && snapshot?.version===1 && snapshot.revision===revision &&
        snapshot.profileId===profileId && Array.isArray(snapshot.groups),'pair.stale');
      const saved=portable(snapshot),next=checkedGroups(saved.groups);
      for(const [i,g] of next.entries()){
        const row=saved.groups[i]!;
        check(typeof row.enabled==='boolean' && ['pending','running','completed','failed'].includes(row.status));
        check(row.enabled || row.status==='pending');
        g.enabled=row.enabled;g.status=row.status==='running'?'pending':row.status;
        if(row.summary)g.summary=row.summary;
        if(row.error)g.error=row.error;
      }
      const done=next.filter(g=>g.status==='completed'),failed=next.filter(g=>g.status==='failed');
      check(failed.length<=1 && !!done.length===!!saved.reviewed);
      if(saved.reviewed)validateReview(saved.reviewed,scopeOfTargets(done.flatMap(targets)));
      check(['awaiting_confirm','running','paused','stopped','failed','completed'].includes(saved.status));
      check(saved.status!=='awaiting_confirm' || next.every(g=>g.status==='pending'));
      check(saved.status!=='completed' || next.every(g=>!g.enabled || g.status==='completed'));
      groups=next;reviewed=saved.reviewed;
      status=saved.status==='awaiting_confirm' || saved.status==='stopped' ? saved.status : failed.length?'failed':
        next.some(pending)?'paused':'completed';
      emit();
    }
    async function execute(){
      while(status==='running'){
        const group=groups.find(pending);
        if(!group){status='completed';emit();return;}
        controller=new AbortController();
        const {signal}=controller;
        group.status='running';emit();
        if(signal.aborted)return;
        const previousBatches=groups.filter(g=>g.status==='completed').map(g=>({title:g.title,summary:g.summary ?? ''}));
        const context:BatchInput={...clone(input),intent:'revise',writeScope:scopeOf(group),previousBatches,
          batch:{title:group.title,rationale:group.rationale,safeOutputTokens:group.safeOutputTokens}};
        try{
          const fresh=await options.runBatch(context,{group:clone(group),profileId,signal});
          if(signal.aborted)return;
          validateReview(fresh,group);
          // A failed merger cannot mutate a previously published preview.
          const next=reviewed ? {...reviewed,...combine(clone(reviewed),clone(fresh),'batch')} : fresh;
          const safe=portable(next);
          validateReview(safe,scopeOfTargets(groups.filter(g=>g===group || g.status==='completed').flatMap(targets)));
          const summary=Array.from(fresh.result.summary.split(/[\r\n。！？.!?]/u,1)[0] ?? '').slice(0,160).join('');
          reviewed=safe;group.summary=summary;
          group.status='completed';
          if(!groups.some(pending))status='completed';
        }catch(error){
          if(signal.aborted)return;
          group.status='failed';status='failed';
          const code=object(error)?error.code:null;
          group.error=typeof code==='string' && /^[a-z.-]{1,64}$/i.test(code) ? code : 'request-failed';
        }finally{controller=undefined;}
        emit();
      }
    }
    function start(){
      status='running';
      job??=Promise.resolve().then(execute).finally(()=>{job=undefined;});
      return job;
    }
    function confirmAndStart(){
      check(status==='awaiting_confirm' && groups.some(g=>g.enabled),'pair.choose');
      return start();
    }
    function pause(){if(status==='running'){status='paused';emit();}}
    function resume(){check(status==='paused');return start();}
    function stop(){
      if(status==='stopped' || status==='completed')return;
      status='stopped';controller?.abort();
      for(const g of groups)if(g.status==='running')g.status='pending';
      emit();
    }
    function retry(id:string,split:boolean){
      const group=find(id);
      check(!job && status==='failed' && group.status==='failed');
      if(split){
        const items=targets(group),mid=Math.ceil(items.length/2);
        check(items.length>1,'pair.outside');
        const children=[items.slice(0,mid),items.slice(mid)].map((part,i)=>({
          ...makeGroup(input,group,part,group.id+'-'+(i+1),group.safeOutputTokens),enabled:true,status:'pending' as const}));
        groups.splice(groups.indexOf(group),1,...children);
      }else{group.status='pending';delete group.error;}
      return start();
    }
    return {toggleGroup,reorderGroups,confirmAndStart,pause,resume,stop,retryGroup:(id:string)=>retry(id,false),
      splitAndRetryGroup:(id:string)=>retry(id,true),serialize,restore,get state(){return serialize();},
      get status(){return status;},get groups(){return clone(groups);},get reviewed(){return clone(reviewed);}};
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
  Object.assign(globalThis,{TABatchRunner:{pairOutputLimit:allowance,shouldBatchPair,validatePairPlan,planPairBatches,createPairBatchRunner,
    worldBatchSize,characterPasses,mergeCharacterPass}});
})();
