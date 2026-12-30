// Optional staged writing. A draft and its cursor share the same revision-
// checked write. Session history additionally keeps pre-draft outline pages.
(function(root){
  'use strict';
  const tr=(key,vars)=>root.TAUI.t(key,vars),store=()=>root.TAStore;
  const creation=()=>root.NIJANCreation,batches=()=>root.TABatchRunner;
  const model=()=>root.NIJANModel;
  const densities={short:'精简 · 约 300 字',standard:'标准 · 约 800 字',deep:'深度 · 1,500 字以上'};
  const defaults=kind=>kind==='world'?{count:12,length:'standard'}:{alternateCount:2,includeInstructions:false};
  const validText=v=>typeof v==='string' && !!v.trim();
  const titleKey=title=>(title ?? '').trim().toLowerCase();
  const missingProgress='草稿缺少分批断点，无法安全续写。请另起一稿、定向改稿或清除断点。';
  const invalidProgress='分批断点与草稿不符或已损坏。请清除断点后再试，已有稿件会保留。';
  const saveError='保存当前会话失败，请重试。';
  const stale='样稿已变化，请重新提出修改要求。';
  const updating=new WeakSet();
  // Retry choices live for one action only. Neither the session nor its
  // portable draft checkpoint stores a provider override.
  const worldRetries=new WeakMap();
  const retryProfiles=new WeakMap();
  function paintConnection(disabled){
    for(const picker of document.querySelectorAll('[data-create-batch-model]')){
      const selected=retryProfiles.get(picker);
      if(selected)root.TAProfilePicker.refresh(picker,selected(),disabled);
    }
  }
  const lookup=(s,batch,kind)=>s.plans.find(row=>row.task==='create:'+kind && store().sameId(row.batchId,batch));
  const work=plan=>plan?.operations.find(op=>op.kind==='add')?.value;
  function check(ok,message='pair.invalidValue'){
    if(!ok)throw Object.assign(Error(tr(message)),{code:'invalid-work'});
  }
  function decode(input,raw){
    if(input.worldOutline){
      check(validText(raw?.name) && Array.isArray(raw.rows) && raw.rows.length===input.worldOutline.count &&
        raw.rows.every(title=>validText(title) && Array.from(title).length<=120) &&
        Object.keys(raw).every(key=>['name','rows'].includes(key)));
      const rows=raw.rows.map(title=>title.trim());
      check(new Set(rows.map(titleKey)).size===rows.length);
      return {name:raw.name.trim(),rows};
    }
    // The normal character decoder requires a name and supplies defaults.
    // A pass must instead be checked before filling *any* absent field.
    batches().mergeCharacterPass(input.currentDraft || {},input.characterPass,raw);
    return raw;
  }
  // A damaged local cursor must remain visible until the author clears it.
  // Match the portable checkpoint bounds without serializing the manuscript.
  const bounded=(n,max)=>Number.isSafeInteger(n) && n>=0 && n<=max;
  const nextStep=run=>Math.min(61,run.step+1);
  const imageData=value=>/data\s*:\s*image\s*\/[^,]*;\s*base64\s*,/i.test(value);
  function validProgress(run,kind){
    const cfg=run?.settings,rows=run?.rows;
    if(!cfg || typeof cfg!=='object' || Array.isArray(cfg) || !bounded(run.step,61) || !bounded(run.cursor,60) ||
       run.planId!=null && !validText(run.planId) && !Number.isSafeInteger(run.planId) ||
       (run.target!==undefined && (!bounded(run.target,60) || run.cursor>run.target)) ||
       (Object.hasOwn(run,'stopAt') && (kind!=='world' || run.done || !bounded(run.stopAt,run.target) || run.stopAt<run.cursor)) ||
       !Array.isArray(rows) || rows.length>(run.target ?? 60) ||
       !['running','paused','stopped','failed','completed'].includes(run.status) ||
       !!run.done!==(run.status==='completed') || run.done && run.cursor!==run.target ||
       ['cut','done','salvaged'].some(k=>Object.hasOwn(run,k) && typeof run[k]!=='boolean') ||
       ['name','error'].some(k=>Object.hasOwn(run,k) && (typeof run[k]!=='string' || imageData(run[k]))) ||
       run.size!==undefined && (!bounded(run.size,4) || !run.size) ||
       run.passBudget!==undefined && (!Number.isSafeInteger(run.passBudget) || run.passBudget<1))return false;
    if(kind==='character')return !rows.length && bounded(cfg.alternateCount,12) && typeof cfg.includeInstructions==='boolean';
    return bounded(cfg.count,60) && cfg.count>=6 && Object.hasOwn(densities,cfg.length) &&
      (run.target===undefined || run.target<=cfg.count) && run.cursor<=rows.length &&
      rows.every(v=>validText(v) && Array.from(v).length<=120 && !imageData(v)) &&
      new Set(rows.map(titleKey)).size===rows.length;
  }
  function brokenDraft(plan){
    const saved=plan?.adaptive;
    return saved!=null && (!store().sameId(saved.batchId,plan.batchId) ||
      saved.planId!=null && !store().sameId(saved.planId,plan.id) || !validProgress(saved,plan.task.slice(7)));
  }
  function brokenSession(s,kind,run,plan){
    return run!=null && (!store().sameId(run.batchId,s.creationBatchId) || !validProgress(run,kind) ||
      run.planId!=null && plan && !store().sameId(run.planId,plan.id));
  }
  function settings(s,kind,persist){
    const object=v=>v && typeof v==='object' && !Array.isArray(v);
    if(!object(s.adaptive))s.adaptive={};
    if(!object(s.adaptive[kind]))s.adaptive[kind]=defaults(kind);
    const option=s.adaptive[kind];
    const plan=lookup(s,s.creationBatchId,kind),saved=plan?.adaptive;
    if(brokenDraft(plan))return option;
    const run=option.progress;
    // Older sessions could mark the same completed write as failed. Repeated
    // refills can also reach the portable step ceiling, where the draft wins.
    const repair=saved && run && saved.step===run.step && store().sameId(run.batchId,s.creationBatchId) &&
      store().sameId(run.planId,plan.id) &&
      (saved.done && (!run.done || run.status!=='completed') ||
        saved.step===61 && !s.busy && (run.cursor!==saved.cursor || !!run.done!==!!saved.done ||
          // A second deletion can enlarge a pending refill without moving the cursor.
          !brokenSession(s,kind,run,plan) && (saved.target!==run.target || saved.stopAt!==run.stopAt)));
    if(saved && (run==null || repair || run.step<saved.step && !brokenSession(s,kind,run,plan))){
      option.progress=structuredClone(saved);
      for(const key of Object.keys(defaults(kind)))option[key]=saved.settings?.[key] ?? defaults(kind)[key];
      option.enabled=true;
      if(repair && persist)persist();
    }
    return option;
  }
  function incomplete(s,kind,opt){
    const run=opt.progress,plan=lookup(s,s.creationBatchId,kind);
    if(brokenDraft(plan) || brokenSession(s,kind,run,plan))return invalidProgress;
    if(run?.planId!=null && !plan?.adaptive && !plan?.operations.some(op=>op.applied))return missingProgress;
  }
  function controls(kind,opt){
    if(kind==='world'){
      check(Number.isInteger(opt.count) && opt.count>=6 && opt.count<=60 && Object.hasOwn(densities,opt.length));
      return {count:opt.count,length:opt.length};
    }
    check(Number.isInteger(opt.alternateCount) && opt.alternateCount>=0 && opt.alternateCount<=12);
    return {alternateCount:opt.alternateCount,includeInstructions:opt.includeInstructions===true};
  }
  function budget(kind,id){
    const task='create:'+kind,b=model().outputBudget(task,id);
    const outputCap=Math.min(b.wireMaxOutput ?? b.effectiveMaxOutput,kind==='world'?16384:32768);
    return {outputCap,safeOutputTokens:Math.min(b.safeOutputTokens,root.TAModelProviders.textTarget(outputCap,b.thinkingReserve))};
  }
  function compact(input,kind){
    // Avoid serializing the whole evolving manuscript on every append.
    const context=structuredClone(input);
    delete context.currentDraft;delete context.previousDrafts?.[kind];delete context.created?.[kind];
    delete context.lockedEntries;delete context.lockedEntryIds;
    return context;
  }
  function indexOfBook(book){
    return book?.entries.map(({comment,keys,secondaryKeys})=>({comment,keys,secondaryKeys})) || [];
  }
  function previousCard(plan){
    if(!plan)return {};
    const value=creation().draftResult({...plan,result:undefined}).character;
    // Materialized drafts include empty placeholders for unwritten fields.
    return Object.fromEntries(Object.entries(value).filter(([key,v])=>
      creation().isLocked(plan,key) || (Array.isArray(v)?v.length:validText(v))));
  }
  async function generate(kind,options,h){
    const {s,signal,inputs,batchId,created,virtual,lib,draftGuard,persist,refresh}=h;
    const task='create:'+kind,opt=settings(s,kind),config=controls(kind,opt);
    const progress=opt.progress??={batchId,settings:config,step:0,cursor:0,rows:[]};
    const retry=kind==='world' && progress.status==='failed' && worldRetries.get(progress);
    let profileId=retry?.profileId ?? h.profileId;
    const stopAt=progress.stopAt;
    const ctx=compact(options.contextFor(kind),kind);
    let plan=lookup(s,batchId,kind),record;
    const stamp=()=>JSON.stringify([plan?.draftRevision,plan?.locked,plan?.lockedFields,plan?.lockedEntryIds,work(plan)]);
    let expected=stamp();
    const current=()=>options.active() && !signal.aborted && lookup(s,batchId,kind)===plan && stamp()===expected;
    function guard(){
      signal.throwIfAborted();
      check(current() && (!plan || !creation().fixed(plan)),'样稿已变化，请重新提出修改要求。');
    }
    guard();
    if(progress.planId!=null)check(store().sameId(progress.planId,plan?.id),'样稿已变化，请重新提出修改要求。');
    if(h.skip)check(h.resumeKind===kind && plan && progress.status==='failed' && progress.cursor<progress.target &&
      (kind==='character'?progress.cursor>=2:progress.planId!=null && progress.cursor<progress.rows.length &&
        progress.cursor<(stopAt ?? progress.target)));
    progress.status='running';
    delete progress.error;
    async function checkpoint(){
      guard();
      if(await persist()===false)throw Error(saveError);
      guard();refresh();
    }
    const send=async input=>{
      guard();
      const prior=model().recordFor(signal);
      try{
        return await model().runTask(task,input,{signal,profileId,workBatch:batchId,draftId:plan?.id,
          label:tr(kind==='character'?'分阶段创作角色卡':'分批创作世界书'),
          creationInput:inputs,writingSelections:inputs.writingSelections});
      }finally{
        profileId=h.profileId;
        const last=model().recordFor(signal);record=last!==prior?last:null;
      }
    };
    async function publish(result,patch){
      guard();
      const sourceKey=record?.sourceKey || (record?.output && await root.TACreationRecords.sourceKey(record.output));
      guard();
      const receipt={recordId:record?.workOrigin || record?.id,sourceKey,inputs,context:ctx};
      let next;
      if(kind==='world' && plan){
        next=creation().appendWorld(lib(),plan,result,receipt);
        next.creationInput=structuredClone(inputs);
        if(patch.cursor!==undefined){
          const added=work(next).entries.length-work(plan).entries.length;
          patch.cursor=progress.cursor+Math.min(added,result.world.entries.length);
          patch.done=patch.cursor===progress.target;
          if(added<result.world.entries.length){
            progress.status='paused';
            progress.error='部分条目未写入，请检查重复标题后继续。';
          }
        }
        creation().withdraw(virtual,plan);
        root.NIJANAI.commit(virtual,structuredClone(next));
      }else{
        next=root.TACreativeBatch.plan(virtual,kind,result,ctx,{previous:plan,batchId,...receipt});
        if(plan?.writingReport)next.writingReport=root.TAWritingSourceReview.afterRevision(plan,next);
      }
      await saveDraft(next,patch);
    }
    async function saveDraft(next,patch){
      guard();
      const saved={...progress,...patch,settings:config,step:nextStep(progress),planId:next.id};
      const reached=stopAt!=null && saved.cursor>=stopAt;
      if(saved.done || reached)delete saved.stopAt;
      next.adaptive=structuredClone({...saved,status:saved.done?'completed':'paused'});
      await root.TAStudioDrafts.keep(next,!!plan,draftGuard(current));
      guard();
      if(plan)s.plans[s.plans.indexOf(plan)]=next;
      else s.plans.push(next);
      if(store().sameId(s.writingDraftId,plan?.id) || inputs.modules.filter(root.TACreativeBatch.isWork).length===1)
        root.TAWritingSourceSession?.attach(s,next,true);
      plan=next;expected=stamp();created[kind]=creation().draftResult(next)[kind];
      // Until the draft commits, a failed write must retry under the same cap.
      if(saved.done || reached)delete progress.stopAt;
      Object.assign(progress,saved,{status:saved.done?'completed':reached?'paused':progress.status});
      await checkpoint();
    }
    async function world(){
      if(opt.fromId!=null && !progress.salvaged){
        const source=store().byId(model().history(),opt.fromId);
        const part=source?.task===task && store().sameId(source.workBatch,batchId) &&
          root.NIJANCreationOutput.salvage(source)?.result;
        if(part){
          record=source;
          await publish(part,{salvaged:true});
        }
        delete opt.fromId;
      }
      progress.target??=Math.max(0,config.count-(work(plan)?.entries.length || 0));
      check(Number.isInteger(progress.target) && progress.target>=0 && progress.target<=60 &&
        Array.isArray(progress.rows) && progress.rows.length<=progress.target && progress.rows.every(validText));
      const goal=stopAt==null?progress.target:Math.min(progress.target,stopAt);
      if(h.skip){
        // Retire just the blocked title. Persist the cursor with the unchanged
        // draft before asking for anything else. shortfall() counts the gap.
        const cursor=progress.cursor+1;
        await saveDraft(structuredClone(plan),{cursor,done:cursor===progress.target});
        if(cursor===goal)return;
      }
      if(retry?.cut)progress.cut=true;
      // A restored checkpoint may already be at its boundary. Settle it
      // without charging for a row from the still-paused original queue.
      if(!progress.target || progress.cursor===stopAt){
        if(plan)return saveDraft(structuredClone(plan),{done:progress.cursor===progress.target});
        delete progress.stopAt;
        progress.status='paused';
        return checkpoint();
      }
      while(progress.cursor<goal && progress.status==='running'){
        // A manual rename during a pause can take the name of a future
        // entry. Keep the saved prefix, then refill only the missing titles.
        const bookTitles=work(plan)?.entries.map(row=>row.comment) ?? [];
        const used=new Set(bookTitles.map(titleKey));
        const remaining=progress.rows.slice(progress.cursor).filter(title=>!used.has(titleKey(title)));
        progress.rows=progress.rows.slice(0,progress.cursor).concat(remaining);
        if(progress.rows.length<goal){
          // Salvaged entries occupy book positions outside this batch's queue.
          const offset=bookTitles.length+remaining.length;
          const missing=goal-progress.rows.length;
          const count=Math.min(missing,12,Math.max(1,Math.floor((budget(kind,profileId).safeOutputTokens-256)/96)));
          // Reserve old titles after a rename, but count only real slots above.
          const known=new Set(),existing=[];
          for(const title of bookTitles.concat(progress.rows)){
            const key=titleKey(title);
            if(!key || known.has(key))continue;
            known.add(key);existing.push(title);
          }
          const page=await send({...ctx,worldOutline:{offset,count,existing,length:config.length,name:work(plan)?.name || progress.name}});
          guard();
          check(page.rows.every(title=>!known.has(titleKey(title))),'返回的条目均与现有标题重复。');
          progress.name??=work(plan)?.name || page.name;
          progress.rows.push(...page.rows);await checkpoint();
          continue;
        }
        const limit=budget(kind,profileId),length=config.length;
        const count=Math.min(goal-progress.cursor,batches().worldBatchSize({
          length,safeOutputTokens:limit.safeOutputTokens,previousSize:progress.size,truncated:progress.cut}));
        const titles=progress.rows.slice(progress.cursor,progress.cursor+count);
        const input={...ctx,worldBatch:{...limit,count,titles,length,name:work(plan)?.name || progress.name,offset:progress.cursor}};
        if(plan)input.append={name:work(plan).name,count,existing:indexOfBook(work(plan))};
        // Record the actual failed size, which can differ from the last
        // published size at the end of a queue or after an AIMD reduction.
        progress.size=count;progress.cut=false;
        let result,cut=false;
        try{result=await send(input);}
        catch(error){
          if(error.code!=='incomplete-output')throw error;
          guard();cut=true;
          result=record && root.NIJANCreationOutput.salvage(record)?.result;
        }
        const entries=result?.world.entries || [];
        check(entries.length<=count && (cut || entries.length===count));
        const cursor=progress.cursor+entries.length,patch={size:count,cut,cursor,done:cursor===progress.target};
        if(entries.length){
          // A short pin can occur in a planned title. Check the corresponding
          // wire spelling by position, then publish only the local title.
          let wireTitles;
          const local=entries.map((row,i)=>{
            const title=row.comment.trim();
            if(title===titles[i])return row;
            check(inputs.writingSelections?.length);
            wireTitles??=root.TAWritingSourceSession.maskPins({worldBatch:{titles}},inputs.writingSelections).worldBatch.titles;
            check(title===wireTitles[i]);
            return {...row,comment:titles[i]};
          });
          await publish({world:{name:progress.name,entries:local}},patch);
        }else Object.assign(progress,patch);
        if(cut && count===1 && !progress.done){
          progress.status='paused';progress.error='单条仍被截断，请降低密度或重试。';
          await checkpoint();
        }else if(!entries.length && progress.status==='paused')await checkpoint();
      }
    }
    async function character(){
      progress.passBudget??=budget(kind,profileId).safeOutputTokens;
      const passes=batches().characterPasses({...config,safeOutputTokens:progress.passBudget});
      progress.target=passes.length;
      if(h.skip){
        const cursor=progress.cursor+1;
        check(cursor<=passes.length);
        await saveDraft(structuredClone(plan),{cursor,done:cursor===passes.length});
      }
      while(progress.cursor<passes.length && progress.status==='running'){
        const prior=previousCard(plan),step=passes[progress.cursor];
        const pass={...step,...budget(kind,profileId)};
        // Preserve manual text, including new greetings written during a pause.
        pass.fields=step.fields.filter(field=>!plan || !creation().isLocked(plan,field) &&
          (field==='alternate_greetings' || !Object.hasOwn(prior,field)));
        if(step.pass===3){
          pass.offset=prior.alternate_greetings?.length || 0;
          pass.count=Math.min(step.count,config.alternateCount-pass.offset);
        }
        if(step.pass===4)pass.offset=prior.alternate_greetings?.length || 0;
        if(!pass.fields.length || step.pass===1 && prior.name || step.pass===2 && prior.first_mes ||
            step.pass===3 && pass.count<=0){
          progress.cursor++;continue;
        }
        if(step.pass===2)check(pass.fields.includes('first_mes'),'只读锁已开启');
        if(step.pass>2)check(validText(prior.first_mes),'只读锁已开启');
        const raw=await send({...ctx,currentDraft:prior,characterPass:pass});
        const character=batches().mergeCharacterPass(prior,pass,raw);
        const cursor=progress.cursor+1;
        await publish({character},{cursor,done:cursor===passes.length});
      }
      // Manual edits may have filled the last fields without another model reply.
      if(!progress.done && progress.cursor===passes.length)await saveDraft(structuredClone(plan),{done:true});
    }
    try{
      check(Number.isInteger(progress.cursor) && progress.cursor>=0 && progress.cursor<=60);
      await checkpoint();
      if(kind==='world')await world();else await character();
      return progress.done;
    }catch(error){
      if(!signal.aborted && current()){
        // The final draft has already committed. Only the session needs a retry.
        progress.status=progress.done?'completed':stopAt!=null && progress.cursor>=stopAt?'paused':'failed';
        progress.error=progress.done?saveError:error.message;
        error.recordId??=record?.id;
        await persist();
      }
      throw error;
    }
  }
  async function run(options,host){
    const {modules}=options,{s,batchId}=host;
    if(host.enabled && !validText(host.instruction)){
      for(const kind of modules)if(root.TACreativeBatch.isWork(kind)){
        const opt=settings(s,kind),problem=incomplete(s,kind,opt);
        check(!problem,problem);
        check(!(opt.progress?.done && opt.progress.error),saveError);
      }
    }
    function enabled(kind){
      if(!host.enabled || !root.TACreativeBatch.isWork(kind) || validText(host.instruction))return false;
      const opt=settings(s,kind);
      return opt.enabled && !opt.progress?.done && (!!opt.progress || opt.fromId!=null || !lookup(s,batchId,kind));
    }
    async function ordinary(selected){
      const result=await root.TACreativeBatch.run({...options,modules:selected});
      // Keep the old checkpoint until its replacement has actually arrived.
      if(store().sameId(s.creationBatchId,batchId))for(const kind of result.delivered){
        const opt=s.adaptive?.[kind];
        if(opt){delete opt.progress;delete opt.fromId;}
      }
      return result;
    }
    if(host.skip)check(modules.length===1 && modules[0]===host.resumeKind && enabled(host.resumeKind),
      '样稿已变化，请重新提出修改要求。');
    if(!modules.some(enabled))return ordinary(modules);
    const delivered=[],issues=[];
    for(const kind of modules){
      if(!options.active())break;
      if(!enabled(kind)){
        const row=await ordinary([kind]);
        delivered.push(...row.delivered);issues.push(...row.issues);
        continue;
      }
      try{
        if(!await generate(kind,options,host))return {delivered,issues,paused:true};
        delivered.push(kind);options.settle(kind,null);
      }catch(error){
        if(!options.active() || host.signal.aborted)break;
        const issue={kind,reason:error.message,recordId:error.recordId};
        // A module retry would re-generate a finished draft.
        options.settle(kind,s.adaptive[kind].progress?.done?null:issue);
        issues.push(issue);break;
      }
    }
    return {delivered,issues};
  }

  function node(tag,text){
    const el=document.createElement(tag);
    if(text!=null)el.textContent=text;return el;
  }
  function button(action,title,click,disabled,vars){
    const el=node('button',tr(title,vars));el.type='button';el.className='btn btn-small';
    el.dataset.createBatchAction=action;el.disabled=!!disabled;el.onclick=click;return el;
  }
  function shortfall(run,actual){
    return Math.max(0,run.settings.count-actual-(run.target-run.cursor));
  }
  function refillProgress(run,entries,gap){
    check(gap>0,stale);
    // Deleting another row during a failed refill adds to its outstanding
    // work. Count that work before retiring any more executed titles.
    const pending=run.stopAt!=null?run.stopAt-run.cursor:0;
    const next=structuredClone(run),grow=Math.min(gap,next.settings.count-next.target);
    next.target+=grow;
    // Converted drafts can have an initial prefix outside the plan. Only
    // retire executed titles when the target has no room left to grow.
    const used=new Set(entries.map(e=>titleKey(e.comment)));
    let remove=gap-grow;
    next.rows=run.rows.filter((title,i)=>{
      if(!remove || i>=run.cursor || used.has(titleKey(title)))return true;
      remove--;next.cursor--;return false;
    });
    check(!remove,stale);
    const cap=Math.min(next.target,next.cursor+pending+gap);
    if(cap<next.target)next.stopAt=cap;
    else delete next.stopAt;
    delete next.error;
    return Object.assign(next,{step:nextStep(run),done:false,status:'paused'});
  }
  function retryAtCeiling(saved,run){
    // Equal steps no longer imply equal writes at the portable ceiling.
    // Never discard a newer outline or reopen an already settled refill.
    return saved?.step===61 && !saved.done && run.step===61 && run.status==='failed' && run.error===saveError &&
      store().sameId(run.batchId,saved.batchId) && store().sameId(run.planId,saved.planId) &&
      run.cursor===saved.cursor && run.stopAt===saved.stopAt && run.target===saved.target &&
      store().sameValue(run.rows,saved.rows);
  }
  async function retrySession(plan,opt,persist){
    const saved=plan?.adaptive,run=opt.progress;
    check(saved && !brokenDraft(plan) && (saved.done && run.done || retryAtCeiling(saved,run)) && saved.step===run.step &&
      store().sameId(run.batchId,plan.batchId) && store().sameId(run.planId,plan.id),stale);
    const clean=run.done?{...run}:structuredClone(saved);delete clean.error;
    opt.progress=clean;
    try{if(await persist()===false)throw Error(saveError);}
    catch(error){if(opt.progress===clean)opt.progress=run;throw error;}
  }
  async function changeCheckpoint(s,kind,plan,opt,refill,current,persist){
    const {progress:run,fromId}=opt;
    let next=plan;
    if(refill || plan?.adaptive!=null){
      check(!plan.operations.some(op=>op.applied),stale);
      next={...plan};
      if(refill){
        check(!creation().fixed(plan) && run.status!=='running' && !incomplete(s,kind,opt),stale);
        const entries=work(plan).entries,gap=shortfall(run,entries.length);
        next.adaptive=refillProgress(run,entries,gap);
      }else delete next.adaptive;
      const active=()=>current(plan,run);
      await root.TAStudioDrafts.keep(next,true,{active});
      if(!active())return false;
      s.plans[s.plans.indexOf(plan)]=next;
      if(store().sameId(s.writingDraftId,next.id))s.writingDraftRevision=next.draftRevision;
    }
    if(refill)opt.progress=structuredClone(next.adaptive);
    else delete opt.progress;
    delete opt.fromId;
    const progress=opt.progress;
    try{if(await persist()===false)throw Error(saveError);}
    catch(error){
      // The draft write already succeeded. Keep the stale session visible
      // so clearing again can retry just the remaining session write.
      if(!refill && s.adaptive?.[kind]===opt && opt.progress===undefined){
        if(run!==undefined)opt.progress=run;
        if(fromId!==undefined)opt.fromId=fromId;
        // persist() writes the tab snapshot before the durable session. Sync
        // the restored cursor to that tab without attempting another DB write.
        if(current(next,run))root.NIJANStudio?.refreshSavedDrafts?.();
      }
      throw error;
    }
    // Navigation can replace the active session while its write is queued.
    return refill && current(next,progress) && !creation().fixed(next);
  }
  function mount(stage,s,{generateCreation,persist,cancel,refresh}){
    const place=stage.querySelector('#ai-create')?.parentElement;
    if(!place)return;
    for(const kind of ['world','character']){
      const world=kind==='world',opt=settings(s,kind,persist),run=opt.progress;
      const plan=lookup(s,s.creationBatchId,kind),problem=incomplete(s,kind,opt);
      if(!problem && !s.busy && run?.status==='running')run.status='paused';
      const details=node('details'),summary=node('summary',tr(world?'分批创作世界书':'分阶段创作角色卡'));
      details.dataset[world?'createBatchWorld':'createBatchCard']='';
      details.className='bp-extra';details.open=!!opt.enabled;
      const form=node('div');form.className='bp-grid';
      function field(key,title,type,params){
        const check=type==='checkbox',label=node('label'),control=node(type==='select'?'select':'input');
        label.className=check?'bp-check':'field';
        control.dataset.createBatchField=key;
        if(type==='select'){
          for(const [value,name] of Object.entries(params))control.add(new Option(tr(name),value));
        }else control.type=type;
        if(type==='number'){control.min=params[0];control.max=params[1];control.step='1';}
        if(check){control.checked=!!opt[key];label.append(control,node('span',tr(title)));}
        else{control.value=opt[key];label.append(node('span',tr(title)),control);}
        control.disabled=s.busy || !!run && !['length','enabled'].includes(key);
        control.onchange=()=>{
          if(type==='number' && (!control.validity.valid || !Number.isInteger(control.valueAsNumber))){
            control.value=opt[key];return;
          }
          opt[key]=check?control.checked:type==='number'?control.valueAsNumber:control.value;
          if(key==='enabled' && control.checked){
            const box=stage.querySelector('[data-module="'+kind+'"]');
            if(box && !box.checked){box.checked=true;box.dispatchEvent(new Event('change',{bubbles:true}));}
          }
          persist();
        };
        form.append(label);
      }
      field('enabled','启用分批写作','checkbox');
      if(world){
        field('count','目标条目数（6–60）','number',[6,60]);
        field('length','字数档位','select',densities);
      }else{
        field('alternateCount','备用开场数（0–12）','number',[0,12]);
        field('includeInstructions','生成系统和历史后指令','checkbox');
      }
      details.append(summary,form,node('p',tr(world?'先列目录，再分批写入草稿。截断时自动缩小批次。':'依次写骨架、主开场和对话、备用开场及可选指令。')));
      details.append(node('small',tr('每批单独请求并保存。已分批的模块不再额外接力润色。')));
      if(run || problem){
        const bar=node('div');bar.className='row';bar.dataset.createBatchStatus=run?.status;
        const resume=skip=>{opt.enabled=true;return generateCreation('',null,0,null,kind,skip);};
        const batch=s.creationBatchId,project=s.project;
        const current=(draft,progress)=>!s.busy && bar.isConnected!==false && s.project===project &&
          store().sameId(batch,s.creationBatchId) && s.adaptive?.[kind]===opt &&
          opt.progress===progress && lookup(s,batch,kind)===draft;
        async function update(action){
          if(updating.has(s) || !current(plan,run))return;
          updating.add(s);
          const form=bar.closest?.('.ai-workbench'),inert=form?.inert;
          if(form)form.inert=true;
          let resumeRefill=false;
          try{
            if(action==='retry-save')await retrySession(plan,opt,persist);
            else resumeRefill=await changeCheckpoint(s,kind,plan,opt,action==='refill',current,persist);
          }catch(error){
            root.TAUI.toast(tr(error.message),{kind:'warning'});
          }finally{
            updating.delete(s);
            if(form)form.inert=inert;
            if(bar.isConnected!==false)refresh();
          }
          if(resumeRefill)return resume(false);
        }
        if(problem){
          details.open=true;
          const warning=node('p',tr(problem));warning.setAttribute('role','alert');
          bar.dataset.createBatchStatus='missing';
          bar.append(warning,button('clear','清除分批断点',()=>update('clear'),s.busy));
          details.append(bar);place.before(details);continue;
        }
        const phase=run.done?'已完成':run.status==='failed'?'本批失败':run.status==='running'?'执行中':'已暂停';
        const count=world && run.planId==null?run.rows.length:run.cursor;
        const actual=world && run.planId!=null?work(plan)?.entries?.length:undefined;
        const total=run.target ?? opt.count ?? '…';
        bar.append(node('strong',actual!=null && actual!==count?
          tr('adaptive.progressActual',{phase:tr(phase),done:count,total,actual}):
          tr(phase)+' · '+(world && run.planId==null?tr('目录蓝图')+' · ':'')+count+' / '+total));
        const retrySave=run.done ? !!run.error : retryAtCeiling(plan?.adaptive,run);
        if(run.status==='running'){
          bar.append(button('pause','暂停',()=>{run.status='paused';persist();refresh();}),
            button('stop','停止',()=>{run.status='stopped';cancel('已停止');persist();refresh();}));
        }else if(retrySave){
          bar.append(button('retry-save','重试保存会话',()=>update('retry-save'),s.busy));
        }else if(!run.done){
          bar.append(button('resume',run.status==='failed'?'重试本阶段':'继续剩余批次',()=>resume(false),s.busy));
          const failedWorld=world && run.status==='failed' && run.error!==saveError;
          const goal=run.stopAt ?? run.target;
          if(!world && run.status==='failed' && run.cursor>=2 ||
              failedWorld && run.planId!=null && run.cursor<goal && run.cursor<run.rows.length)
            bar.append(button('skip','跳过本批并继续',()=>resume(true),s.busy));
          if(failedWorld){
            let profileId=s.profileId;
            const retry=async cut=>{
              if(!current(plan,run) || worldRetries.has(run))return;
              worldRetries.set(run,{profileId,cut});
              try{return await resume(false);}finally{worldRetries.delete(run);}
            };
            if(root.TAProfilePicker){
              const picker=root.TAProfilePicker.create({profileId,disabled:s.busy,onChange:id=>{profileId=id;}});
              picker.dataset.createBatchModel=kind;
              retryProfiles.set(picker,()=>profileId);
              bar.append(picker,button('retry-model','调整模型重试',()=>retry(false),s.busy));
            }
            if(run.size>1 && run.rows.length>=goal && goal-run.cursor>1)
              bar.append(button('halve','减半批量重试',()=>retry(true),s.busy));
          }
        }
        if(actual!=null && !s.busy && run.status!=='running' && !retrySave && !creation().fixed(plan)){
          const gap=shortfall(run,actual);
          if(gap>0)bar.append(button('refill','adaptive.refill',()=>update('refill'),false,{count:gap}));
        }
        details.append(bar);
        if(run.error){
          const warning=node('p',tr(run.error));warning.dataset.noTranslate='';warning.setAttribute('role','alert');
          details.append(warning);
        }
      }
      place.before(details);
    }
  }
  function offer(row,record,s,generate){
    if(record?.task!=='create:world' || record.errorCode!=='incomplete-output' ||
      record.recovery?.context?.worldBatch || s.adaptive?.world?.progress)return;
    row.append(button('convert','转为 AIMD 分批续写',()=>{
      const opt=settings(s,'world');
      opt.enabled=true;opt.fromId=record.id;
      return generate('',null,0,null,'world');
    },s.busy));
  }
  root.TACreationAdaptive={run,mount,offer,decode,paintConnection};
})(globalThis);
