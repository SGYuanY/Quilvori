/* One wizard per Studio session. Only the portable firstCard state and
   normal Studio drafts are saved. Requests and previews stay in memory. */
(function(root){
  'use strict';
  const tr=(key,vars)=>root.TAUI?.t?.(key,vars) ?? root.TAI18n?.t?.(key,vars) ?? key;
  const store=()=>root.TAStore, core=()=>root.TAFirstCard;
  const same=(a,b)=>store().sameId(a,b);
  const clone=value=>root.structuredClone(value);
  const work=plan=>plan.operations[0].value;
  const warning='目前只能生成故事草稿，变量、库存、掷骰和演出不会自动运行。';
  const stale='原稿在预览后发生了变化，请重新生成建议。';
  const unknown='上次请求结果未知，已暂停自动重试。';
  const exhausted='本轮请求次数已用完，可以继续手动编辑。';
  const missing='目标已不存在，请重新选择。';
  const conflict='创作会话已在别处更新，请重新打开。';
  const shared='另一个会话也在使用这批草稿。请先分离，避免覆盖对方的内容。';
  const mismatch='原稿与这份首卡记录不符。可以保留想法和锁定原句，重新起稿。';
  const sampleLanguage=()=>root.TAI18n?.prefs?.lang==='en';
  const sessions=new WeakMap();
  let entry;
  function check(ok,message=stale,code='stale'){
    if(!ok)throw Object.assign(Error(message),{code});
  }
  function queueEntry(tool,id){entry={tool,id};}
  const manuscript=p=>['create:character','create:world'].includes(p?.task);
  const partial=meta=>!!meta?.firstCard && !meta.firstCard.delivery.adopted &&
    (meta.boundWorks?.characterId!=null || meta.boundWorks?.bookId!=null);
  function pairOf(form,lookup=false){
    const batch=form?.creationBatchId;
    if(store().idKey(batch)===undefined)return [];
    const plans=Array.isArray(form.plans)?form.plans.filter(p=>manuscript(p) && same(p.batchId,batch)):[];
    return ['character','world'].flatMap(kind=>{
      const saved=lookup && root.TALibraryDB?.database?.() && root.TAStudioDrafts.findSaved(batch,kind);
      return saved?[saved]:plans.filter(p=>p.task==='create:'+kind);
    });
  }
  function validManuscript(meta,form,lookup=false){
    const pair=pairOf(form,lookup);
    if(!meta.firstCard.delivery.generated)return !pair.length && !partial(meta);
    if(pair.some(p=>!p.operations?.[0]?.applied && root.TAStudioDrafts?.libraryItem?.(p)))return false;
    try{
      return partial(meta)?root.TACreationSessionsPanel.verifyFirstPair(meta,pair):core().verifyDraft(meta.firstCard,pair);
    }catch{return false;}
  }
  function readOnly(s){
    const state=s.project?.firstCard;
    if(!state || partial(s.project) || state.delivery.adopted)return false;
    return !!sessions.get(s)?.blocked || state.delivery.generated && !validManuscript(s.project,s);
  }
  async function resumeLink(host){
    if(!host || !root.TACreationSessions)return;
    const owner=root.TALibraryDB?.identity?.();
    try{
      const rows=await root.TACreationSessions.list();
      const pending=rows.filter(r=>{
        if(!r?.firstCard || store().idKey(r.id)===undefined || (r.libraryIdentity && r.libraryIdentity!==owner))return false;
        try{
          const {generated,adopted,exported,stVerified}=r.firstCard.delivery;
          // verifyDraft already validates generated drafts. Check the other
          // states individually so one broken record cannot hide good links.
          if(!generated || adopted)core().normalize(r.firstCard);
          if(!adopted)return r.status!=='adopted' && validManuscript(r,r.drafts,true);
          const {card,book}=root.TACreationSessions.currentWorks(r);
          if(!card || !book)return false;
          return !exported || !stVerified || core().openingsChanged(r.firstCard,card);
        }catch{return false;}
      });
      if(!pending.length || !host.isConnected || owner!==root.TALibraryDB?.identity?.())return;
      const compact=Boolean(host.hasAttribute?.('data-first-resume-slot'));
      const more=pending.length>1?fold('其他未完成的首卡'):null;
      pending.forEach((row,index)=>{
        const link=node('a',tr(row.firstCard.delivery.adopted?'继续导出首卡':'继续上次首卡'),compact?'btn btn-small':'btn');
        link.href='studio.html?tool=first-card-resume&session='+encodeURIComponent(row.id);
        if(more && row.title)link.append(original('span',' · '+row.title));
        (index?more:host).append(link);
      });
      if(more)host.append(more);
    }catch{/* History remains optional on a device without session storage. */}
  }
  // The live flag is private. Only the session's lastView is portable.
  function switchView(s,expert){
    const view=sessions.get(s);
    if(!view || s.busy || !view.active())return;
    Object.defineProperty(s,'firstCardExpert',{value:expert,writable:true,configurable:true});
    view.checkedBatch=undefined;
    if(!readOnly(s) && !s.project?.conflict && s.project?.stamp)view.schedulePersist();
    view.refresh();
  }
  function launchers(host,busy,s){
    if(!host)return;
    const bar=node('div','','row qv-first-launchers');
    if(s?.project?.firstCard){
      const back=node('button',tr('返回首卡向导'),'btn btn-primary');
      back.type='button';back.dataset.firstAction='wizard';back.disabled=busy;
      back.onclick=()=>switchView(s,false);
      bar.append(back);
    }
    for(const [tool,label] of [['sample','试用样例'],['idea','用我的想法开始']]){
      const button=node('button',tr(label),'btn btn-small');
      button.type='button';button.disabled=busy;button.dataset.firstAction=tool;
      button.onclick=()=>root.TAUI.openAddress('studio.html?tool=first-card-'+tool);
      bar.append(button);
    }
    host.prepend(bar);
  }

  function openingLabel(i){
    return i<2?slotNames[i]:tr('first.extraOpening',{number:i+1});
  }
  // Slot identifiers and revisions only travel to the local validator.
  function passages(draft){
    const [actor,book]=draft.plans,card=work(actor),entries=work(book).entries;
    const locked=field=>actor.locked || actor.lockedFields?.includes(field) || card.lockedFields?.includes(field);
    const result=draft.firstCard.openings.map(({id,slot},i)=>{
      const text=i?card.alternate_greetings[i-1]:card.first_mes;
      return {slot,label:openingLabel(i),text,primary:true,locked:locked(i?'alternate_greetings':'first_mes'),
        target:{openingId:id,revision:core().revision(text)}};
    });
    draft.firstCard.brief.locations.forEach(({entryId},i)=>{
      const entry=store().byId(entries,entryId);
      if(!entry)return;
      const {id,content,comment,keys,enabled,locked}=entry;
      result.push({
        slot:'entries['+i+'].content',label:i?'第二处地点':'第一处地点',text:content,comment,keys,enabled,primary:true,openingIndex:i,
        locked:book.locked || locked || book.lockedEntryIds?.some(key=>same(key,id)),
        target:{entryId:id,revision:core().revision(content)},
      });
    });
    for(const field of ['description','personality','scenario']){
      const text=card[field];
      result.push({slot:field,label:root.NIJANAI.CARD_FIELDS[field],text,locked:locked(field),
        target:{field,revision:core().revision(text)}});
    }
    return result;
  }
  const backgroundLocked=plan=>plan.lockedFields?.includes('description') || work(plan).lockedFields?.includes('description');
  function offline(lib,idea,firstCard,batchId){
    return root.TAFirstCardSample.create(lib,idea,{batchId,firstCard,language:sampleLanguage() && !idea.trim()?'en':undefined});
  }
  function initial(s){
    delete s.firstCardExpert;delete s.project.lastView;
    s.project.kind='character';
    const batchId=s.creationBatchId=store().uid('first');
    const state=core().project(root.TAFirstCardSample.ferry(sampleLanguage()).brief,{batchId,source:'blank'});
    state.step='brief';
    s.project.firstCard=state;
    s.modules=['character','world'];
  }

  // The draft shelf and session have separate optimistic revisions. Stage
  // both writes in the same transaction, then publish the new view together.
  async function publish(s,h,draft,guard){
    const meta=s.project,expected=meta.stamp,libraryIdentity=root.TALibraryDB.identity();
    // The builder uses string keys for local IDs. Keep the original batch
    // type when publishing into an existing session, including numeric zero.
    const batch=same(s.creationBatchId,draft.batchId)?s.creationBatchId:draft.batchId,changes=[];
    const plans=draft.plans.map(plan=>{
      if(plan.batchId!==batch && same(plan.batchId,batch))plan={...plan,batchId:batch};
      const prior=store().byId(s.plans,plan.id);
      if(prior && store().sameValue(prior,plan))return prior;
      const change=root.TAStudioDrafts.onUndo(plan);
      if(!change)return plan;
      change.expected=prior?.draftRevision ?? null;
      changes.push(change);
      return clone(change.row.plan);
    });
    const projected={...s,project:{...meta,firstCard:draft.firstCard},creationBatchId:batch,
      plans:s.plans.filter(p=>!same(p.batchId,batch) || !manuscript(p)).concat(plans)};
    const row=h.snapshotSession(projected,projected.project);
    if(changes.length){
      row.libraryIdentity=libraryIdentity;
      row.updatedAt=root.TACreationSessions.nextTime(meta.updatedAt);
      const valid=()=>guard() && meta.stamp===expected && !meta.conflict;
      check(valid());
      await root.TAUI.commitLibrary(h.lib(),[],false,changes,{session:{row,expected,libraryIdentity,guard:valid,exclusiveBatch:batch}});
      projected.project.updatedAt=projected.project.stamp=row.updatedAt;
    }
    check(h.data()===s && s.project===meta);
    Object.assign(meta,projected.project);
    s.plans=projected.plans;s.creationBatchId=batch;
    if(changes.length){
      h.saveSession(s);h.remember(s);h.ctx.historyPanel?.refresh(meta);
    }else await h.persist();
  }
  function session(s,h){
    const meta=s.project,active=h.sessionGuard(s);
    // Full replacement removes the old batch. Only ungenerated ideas can
    // start a fresh one here. Generated history must stay detached.
    if(!meta.firstCard.delivery.generated && store().idKey(s.creationBatchId)===undefined)
      s.creationBatchId=store().uid('first');
    const view={notice:'',editor:null,diff:null,undo:null};
    const current=()=>active() && s.mode==='create' && s.project===meta && !meta.conflict;
    const draft=()=>{
      const plans=pairOf(s);
      check(plans.length===2 && plans[0].task==='create:character' && plans[1].task==='create:world',missing);
      return {batchId:s.creationBatchId,firstCard:meta.firstCard,plans};
    };
    const fingerprint=()=>core().revision(JSON.stringify([s.creationBatchId,s.brief,s.writingSelections,
      {...meta.firstCard,budget:null},h.creationPlans(s.creationBatchId,s)]));
    const validPair=()=>validManuscript(meta,s);
    async function checkOwnership(){
      if(meta.firstCard.delivery.adopted){view.blocked=null;return;}
      const occupied=meta.stamp && root.TALibraryDB.database() &&
        await root.TACreationSessions.sharedBatch(s.creationBatchId,meta.id);
      view.blocked=!validPair()?mismatch:occupied?shared:null;
    }
    async function separate(){
      if(!current() || !view.blocked)return;
      const saved=await root.TACreationSessionsPanel.separate(h.ctx,s,meta,h.snapshotSession);
      if(saved){
        sessions.delete(s);h.saveSession(s);h.remember(s);h.refresh();
      }
    }
    async function fresh(stamp){
      check(current() && stamp===fingerprint());
      const saved=await h.flushPersist();
      check(saved!==false && current(),conflict,'session-conflict');
      if(meta.stamp && root.TALibraryDB.database()){
        const live=await root.TACreationSessions.get(meta.id);
        check(live && live.updatedAt===meta.stamp,conflict,'session-conflict');
        await checkOwnership();
        check(!view.blocked,view.blocked);
        if(meta.firstCard.delivery.adopted || partial(meta))await root.TALibraryDB.assertCurrent();
        if(meta.firstCard.delivery.generated && !meta.firstCard.delivery.adopted){
          for(const plan of draft().plans){
            if(plan.operations[0].applied)continue;
            const row=await root.TAStudioDrafts.readCurrent(plan);
            check((row?.revision ?? null)===(plan.draftRevision ?? null),'草稿已在另一窗口更新，请重新打开。');
          }
        }
      }
      check(current() && stamp===fingerprint());
    }
    async function commit(next,stamp,remember=false){
      await fresh(stamp);
      const before=remember && clone(draft());
      next.firstCard.budget=clone(meta.firstCard.budget);
      await publish(s,h,next,()=>current() && stamp===fingerprint());
      view.undo=before?{before,stamp:fingerprint()}:null;
      view.diff=view.editor=null;
    }
    async function setQuotes(lockedQuotes){
      const state=meta.firstCard,previous=state.lockedQuotes;
      const next=core().normalize({...state,lockedQuotes}).lockedQuotes;
      await fresh(fingerprint());
      check(state===meta.firstCard && state.lockedQuotes===previous);
      // persist snapshots the live session into the tab cache before its
      // revision-checked database write. Roll both back on a failed save.
      state.lockedQuotes=next;
      try{
        check(await h.persist()!==false,conflict,'session-conflict');
      }catch(error){
        state.lockedQuotes=previous;
        if(h.data()===s)h.saveSession?.(s);
        throw error;
      }
      view.undo=null;
      view.keep();
    }
    function edit(slot){
      const item=passages(draft()).find(p=>p.slot===slot);
      check(item && !item.locked,'只读锁已开启','locked');
      view.diff=null;
      view.editor={...item,stamp:fingerprint(),instruction:'',manual:item.text};
    }
    function preview(result,editor=view.editor){
      check(editor && editor===view.editor && editor.stamp===fingerprint());
      const after=passages(result).find(p=>p.slot===editor.slot);
      view.diff={before:editor.text,after:after.text,stamp:editor.stamp,target:editor.target};
    }
    function material(task){
      const {brief,lockedQuotes,clarifications}=meta.firstCard;
      if(task==='first-card:revise'){
        const {slot,text,instruction}=view.editor;
        return {name:work(draft().plans[0]).name,tone:brief.tone,slot,text,instruction,
          lockedQuotes:lockedQuotes.filter(q=>q.slot===slot)};
      }
      const references=s.writingSelections.flatMap(r=>root.TAWritingReferences.isPin(r)?[]:
        r.parts.map(p=>({name:r.name,text:p.text})));
      const source={idea:s.brief,references};
      if(task==='first-card:brief')return source;
      const answers=clarifications.filter(q=>!q.skipped).map(q=>({question:q.question,answer:q.answer || q.recommendation}));
      return {...source,brief,answers,lockedQuotes};
    }
    const inspect=task=>root.NIJANModel.inspectRequestBudget(task,material(task),{profileId:s.profileId});
    async function request(task,paint){
      const editor=view.editor,stamp=fingerprint(),state=meta.firstCard,budget=state.budget;
      check(!h.ctx.controller && !s.busy && !meta.conflict);
      check(!budget.outcomeUnknown,unknown,'outcome-unknown');
      check(budget.usedRequests<budget.maxRequests,exhausted,'budget');
      if(task==='first-card:revise')check(editor && editor.stamp===stamp && editor.instruction.trim());
      const local={firstCard:clone(state),batchId:s.creationBatchId,idea:s.brief,source:'idea',library:h.lib()};
      if(editor)Object.assign(local,{draft:clone(draft()),target:editor.target});
      const profileId=s.profileId,controller=h.ctx.controller=new AbortController(),signal=controller.signal;
      s.busy=true;
      const valid=()=>!signal.aborted && h.ctx.controller===controller && current() && s.profileId===profileId && stamp===fingerprint();
      let sent=false,reserved=false;
      try{
        paint();
        await fresh(stamp);
        check(valid());
        const result=await root.NIJANModel.runTask(task,material(task),{signal,profileId,
          validateContext:local,maxAttempts:budget.maxRequests-budget.usedRequests,
          async onAttempt(){
            check(valid());
            check(budget.usedRequests<budget.maxRequests,exhausted,'budget');
            // Reserve against the session revision before negotiation. Even
            // simultaneous clicks in two windows must share the last slot.
            reserved=true;budget.usedRequests++;
            budget.outcomeUnknown=true;
            paint();
            check(await h.persist()!==false,conflict,'session-conflict');
            signal.throwIfAborted();
            check(valid());
          },
          onDispatch(){reserved=false;sent=true;},
        });
        signal.throwIfAborted();
        check(valid());
        await fresh(stamp);
        check(valid());
        budget.outcomeUnknown=false;
        if(task==='first-card:brief'){
          result.budget=budget;
          for(const q of result.clarifications)q.answer=q.recommendation;
          meta.firstCard=result;
        }else if(task==='first-card:draft'){
          await publish(s,h,{...result,firstCard:{...result.firstCard,budget}},valid);
        }else preview(result,editor);
      }catch(error){
        if(reserved)budget.usedRequests--;
        if(sent || reserved)budget.outcomeUnknown=!!error.outcomeUnknown;
        throw error;
      }finally{
        if(h.ctx.controller===controller){
          h.ctx.controller=null;s.busy=false;
          if(current() && (sent || reserved))await h.persist();
        }
      }
    }
    return Object.assign(view,{draft,edit,material,inspect,request,fresh,fingerprint,setQuotes,checkOwnership,validPair,separate,
      stop:()=>h.ctx.controller?.abort(),
      async sample(){await commit(offline(h.lib(),s.brief,meta.firstCard,s.creationBatchId),fingerprint());},
      previewManual(){
        const editor=view.editor;
        preview(core().revise(draft(),editor.target,{text:editor.manual}));
      },
      keep(){view.diff=view.editor=null;},
      async apply(){
        const {stamp,target,after}=view.diff;
        await commit(core().revise(draft(),target,{text:after}),stamp,true);
      },
      async lockBackground(){
        const next=clone(draft()),actor=next.plans[0],locked=backgroundLocked(actor);
        // The ordinary draft editor reads the plan lock. The adopted card
        // reads the field lock on the work itself.
        for(const row of [actor,work(actor)]){
          const fields=new Set(row.lockedFields);
          if(locked)fields.delete('description');else fields.add('description');
          row.lockedFields=[...fields];
        }
        await commit(next,fingerprint());
      },
      async revert(){
        const {before,stamp}=view.undo;
        before.plans.forEach((plan,i)=>{plan.draftRevision=draft().plans[i].draftRevision;});
        await commit(before,stamp);
      },
      async undoAdoption(){
        const receipt=s.receipt;
        // Both the card and its book can have independent device bindings.
        for(const {kind,id} of root.NIJANAI.addedWorks(receipt))
          check(!await root.TALibraryDB.workBinding(kind,id),'新增内容已有后续引用，请先解除关联再撤销。');
        check(current() && s.receipt===receipt);
        await h.undo();
      },
      async copy(){
        const stamp=fingerprint();
        await fresh(stamp);
        const copy=meta.firstCard.delivery.adopted ? root.TAFirstCardDelivery?.copy?.(s,h.lib()) : core().saveAs(h.lib(),draft());
        check(copy,missing);
        if(!meta.firstCard.delivery.adopted)copy.firstCard.budget={maxRequests:3,usedRequests:0,outcomeUnknown:false};
        const libraryIdentity=root.TALibraryDB.identity(),revision=meta.stamp,batch=copy.batchId;
        const guard=()=>current() && meta.stamp===revision && stamp===fingerprint();
        const changes=copy.plans.map(plan=>root.TAStudioDrafts.onUndo(plan)).filter(Boolean);
        const title=meta.firstCard.delivery.adopted ? work(copy.plans[0]).name :
          Array.from((s.brief || '').trim().split('\n')[0]).slice(0,48).join('');
        const row=root.TACreationSessions.create({kind:'character',status:'draft_ready',lastView:'first-card',
          title,brief:s.brief || '',writingSelections:s.writingSelections || [],modelProfileId:s.profileId ?? '',
          firstCard:copy.firstCard,drafts:{modules:['character','world'],creationBatchId:batch,
            plans:changes.length ? [] : copy.plans}});
        check(guard());
        try{
          if(root.TALibraryDB.database()){
            check(changes.length===2);
            await root.TAUI.commitLibrary(h.lib(),[],false,changes,{session:{row,expected:null,libraryIdentity,guard,exclusiveBatch:batch}});
          }else await root.TACreationSessions.save(row,null);
        }catch(error){
          // A collision on the new ID must not mark the source as conflicted.
          if(error.code==='session-conflict')throw Error(conflict);
          throw error;
        }
        if(current())check(await h.open(row.id),missing);
      },
    });
  }

  function node(tag,text='',className=''){
    const el=document.createElement(tag);
    el.textContent=text;
    if(className)el.className=className;
    return el;
  }
  function original(tag,text){
    const el=node(tag,text);el.dataset.noTranslate='';return el;
  }
  function fold(title){
    const el=node('details');el.append(node('summary',tr(title)));return el;
  }
  function field(host,title,value,change,key,rows=3){
    const label=node('label','','field'),area=original('textarea','');
    label.append(node('span',tr(title),'field-label'),area);host.append(label);
    area.rows=rows;area.value=value;area.dataset.firstField=key;area.oninput=()=>change(area.value);
    return area;
  }
  const steps=['brief','clarify','draft','revise','playtest','delivery'];
  const labels=['一句话想法','补充细节','确认简报','修改草稿','去沙盒试聊','交付与导出'];
  const slots=['first_mes','alternate_greetings[0]','entries[0].content','entries[1].content','description','personality','scenario'];
  const slotNames=['主开场','第二段开场','第一处地点','第二处地点','人物背景','性格','情景'];
  function render(host,s,h,view){
    const state=s.project.firstCard,budget=state.budget;
    const paint=()=>{if(host.isConnected && h.data()===s)render(host,s,h,view);};
    const update=()=>{h.schedulePersist();estimate?.();};
    let estimate;
    function markSaving(){
      host.dataset.firstSaving='true';
      host.setAttribute('aria-busy','true');
      for(const el of host.querySelectorAll?.('[data-first-action],[data-first-verify]') ?? [])
        if(el.dataset.firstAction!=='stop')el.disabled=true;
    }
    async function act(fn){
      if(view.saving || s.busy || h.data()!==s)return;
      const blocked=view.blocked;
      view.saving=true;view.notice='';view.keywordConflict=null;
      markSaving();
      try{await fn();}
      catch(error){
        if(error.code==='session-conflict' && !s.project.conflict)h.conflict(error);
        if(error.code==='offline-keywords')view.keywordConflict=error;
        else view.notice=tr(error.name==='AbortError'?'已停止，原稿已保留。':error.message);
      }finally{
        view.saving=false;
        delete host.dataset.firstSaving;
        host.removeAttribute('aria-busy');
        // A commit (including adoption) may replace this host before the
        // action settles. Release the busy state on the current panel too.
        if(h.data()!==s || !blocked && view.blocked || !host.isConnected && view.host?.isConnected && sessions.get(s)===view)h.refresh();
        else paint();
      }
    }
    function button(parent,label,key,fn,primary=false,vars){
      const el=node('button',tr(label,vars),'btn'+(primary?' btn-primary':''));
      el.type='button';el.dataset.firstAction=key;el.onclick=()=>act(fn);
      parent.append(el);return el;
    }
    function bar(parent){
      const row=node('div','','row');parent.append(row);return row;
    }
    host.paintConnection=null;
    host.replaceChildren();
    const top=bar(host);
    top.append(node('h2',tr('我的第一张角色卡')));
    button(top,'普通创作','leave',async()=>{
      const panel=root.TACreationSessionsPanel;
      if(panel.isBlankStudioSession(s,s.project,'character')){
        panel.clearBlankWizard(s);
        if(s.project.stamp)await h.persist();else h.saveSession(s);
        h.refresh();document.querySelector('#ai-brief')?.focus({preventScroll:true});
        return;
      }
      await h.open(null,'character');
    });
    const partlyAdopted=partial(s.project);
    const expert=parent=>button(parent,partlyAdopted?'切回专家创作台继续采纳或撤销':'切换到专家创作台','expert',
      ()=>switchView(s,true),partlyAdopted);
    if(!view.blocked && !readOnly(s))expert(top);
    const adopted=state.delivery.adopted;
    if(view.blocked || readOnly(s)){
      const history=node('section','','paper stack');
      history.dataset.firstHistory='';
      history.append(node('strong',tr(partlyAdopted && view.blocked===mismatch?stale:view.blocked || '首卡草稿已断开关联，此处仅保留创作记录。')));
      if(view.blocked){
        if(view.notice && view.notice!==tr(view.blocked))history.append(node('p',view.notice));
        if(!partlyAdopted || view.blocked===shared)button(bar(history),'分离为独立草稿','separate',view.separate,true).disabled=!!s.project.conflict;
      }
      if(s.brief)history.append(node('h3',tr('一句话想法')),original('p',s.brief));
      summary(history);
      for(const q of state.clarifications){
        history.append(original('strong',q.question),original('small',tr('推荐')+' · '+q.recommendation));
        if(q.answer)history.append(original('p',q.answer));
        if(q.skipped)history.append(node('small',tr('已跳过此问题')));
      }
      for(const q of state.lockedQuotes)history.append(node('strong',tr('锁定原句')),original('p',q.text));
      launchers(bar(history),false);
      host.append(history);
      if(view.saving)markSaving();
      return;
    }
    const nav=node('ol','','qv-first-steps');
    const step=adopted?(state.step==='playtest'?4:5):state.delivery.generated?3:steps.indexOf(state.step);
    labels.forEach((label,i)=>{
      const li=node('li',tr(label));
      if(i===step)li.setAttribute('aria-current','step');
      nav.append(li);
    });
    host.append(nav);
    root.TAFirstCardDelivery?.progress(host,state,{node,tr});
    const status=node('p','','help');status.setAttribute('role','status');
    status.dataset.firstStatus='';status.dataset.noTranslate='';
    status.textContent=[view.notice,core().notice(state),s.project.conflict?tr(conflict):''].filter(Boolean).join(' · ');
    status.hidden=!status.textContent;host.append(status);
    if(view.keywordConflict){
      const {from,to,words,quotes}=view.keywordConflict;
      const panel=node('section','','paper stack'),label=slot=>tr(slotNames[slots.indexOf(slot)]);
      panel.dataset.firstKeywordConflict='';panel.setAttribute('role','alert');
      panel.append(original('p',tr('first.keywordConflict',{slot:label(from),words:words.join(' / ')})));
      for(const quote of quotes)panel.append(original('p',quote.text));
      const actions=bar(panel);
      button(actions,'first.moveQuotes','move-quotes',async()=>{
        const next=state.lockedQuotes.map(q=>q.slot===from && quotes.some(item=>item.text===q.text)?{...q,slot:to}:q);
        await view.setQuotes(next);
      },true,{slot:label(to)});
      button(actions,'返回调整原句','adjust-quotes',async()=>{
        state.step='brief';view.expandQuotes=true;await h.persist();
      });
      host.append(panel);
    }
    if(!adopted && !partlyAdopted){
      const connection=bar(host),picker=root.TAProfilePicker.create({profileId:s.profileId,disabled:s.busy,
        onChange:id=>{s.profileId=id;h.persist();host.paintConnection?.();}});
      connection.append(picker);
      root.TAAuthoringPresetPanel?.mountCompactBadge?.(connection,{
        task:()=>state.delivery.generated?'first-card:revise':state.step==='draft'?'first-card:draft':'first-card:brief',
        profileId:()=>s.profileId,busy:()=>s.busy || view.saving,
      });
      const usage=node('strong',tr('first.requests',{used:budget.usedRequests,max:budget.maxRequests}));
      usage.dataset.firstRequests='';connection.append(usage);
      if(s.busy){
        const stop=button(connection,'停止','stop',()=>{});
        stop.onclick=()=>{view.stop();stop.disabled=true;};
        host.append(node('p',tr('正在等待模型回复。'),'help'));
        for(const el of host.querySelectorAll('button'))if(el!==stop)el.disabled=true;
        return;
      }
      const offline=node('div','','row');
      offline.append(node('span',tr('离线模式。可试用样例或手改，连接并解锁模型后可继续。'),'help'));
      button(offline,'模型配置','settings',()=>root.TAUI.openSettings());
      button(offline,'刷新模型状态','refresh',()=>{});
      // Only update model controls. Replacing the wizard here would discard
      // focus, selections and uncommitted quote text on credential events.
      host.paintConnection=()=>{
        if(!host.isConnected || s.busy || h.data()!==s)return;
        root.TAProfilePicker.refresh(picker,s.profileId);
        connection.refreshAuthoringBadge?.();
        if(root.NIJANModel.configured(s.profileId))offline.remove();
        else if(!offline.parentNode)connection.append(offline);
        estimate?.();
      };
      host.paintConnection();
      if(budget.outcomeUnknown){
        const paused=bar(host);paused.append(node('strong',tr(unknown)));
        if(budget.usedRequests<budget.maxRequests)button(paused,'我知道可能已计费，允许再次请求','acknowledge',async()=>{
          await view.fresh(view.fingerprint());budget.outcomeUnknown=false;await h.persist();
        });
      }
      if(budget.usedRequests>=budget.maxRequests){
        const more=bar(host),label='追加 3 次请求继续本轮';
        more.append(node('strong',tr(exhausted)));
        button(more,label,'extend-budget',async()=>{
          const stamp=view.fingerprint();
          const choice=await root.TAUI.ask({title:tr('为本轮追加 3 次请求？'),
            body:tr('继续请求模型可能产生额外接口费用。确认追加后不会自动发送请求。'),
            actions:[{id:'cancel',label:tr('取消')},{id:'extend',label:tr(label),kind:'btn-primary'}]});
          if(choice!=='extend')return;
          await view.fresh(stamp);
          check(state===s.project.firstCard);
          s.project.firstCard=core().extendBudget(state,3);
          try{
            check(await h.persist()!==false,conflict,'session-conflict');
          }catch(error){
            s.project.firstCard=state;
            if(h.data()===s)h.saveSession(s);
            throw error;
          }
        });
      }
    }

    function requestPanel(parent,task,label){
      const panel=node('section','','qv-first-budget stack'),scope=original('p',''),counts=node('p','','help');
      panel.dataset.firstBudget='';
      if(task==='first-card:revise'){
        const editor=view.editor;
        field(panel,'只改这里的要求',editor.instruction,value=>{editor.instruction=value;estimate?.();},'instruction',2);
      }
      const details=fold('查看本次发送的原文'),body=original('p','');
      body.dataset.firstPayload='';details.append(body);panel.append(scope,counts,details);
      const send=button(panel,label,'send',()=>view.request(task,paint),true);
      estimate=()=>{
        send.disabled=true;
        if(!root.NIJANModel.configured(s.profileId)){panel.remove();return;}
        if(!panel.parentNode)parent.append(panel);
        try{
          const info=view.inspect(task);
          if(!info)throw Error('模型配置已失效');
          scope.textContent=info.model+' · '+info.scope;
          counts.textContent=tr(info.reason)+' '+tr('first.tokens',{input:info.inputTokens,reply:info.outputTokens,
            thinking:info.thinkingTokens,safety:info.safetyTokens,left:Math.max(0,info.remainingTokens)});
          body.textContent=JSON.stringify(info.input,null,2);
          send.disabled=!!view.saving || !info.fits || budget.outcomeUnknown || budget.usedRequests>=budget.maxRequests ||
            (task==='first-card:brief' && !s.brief.trim()) || (task==='first-card:revise' && !view.editor?.instruction.trim());
        }catch(error){scope.textContent=tr(error.message);counts.textContent=body.textContent='';}
      };
      estimate();
    }
    function quotes(parent,passage){
      const section=fold('锁定原句'),list=state.lockedQuotes;
      for(const q of list){
        if(passage && q.slot!==passage.slot)continue;
        const row=bar(section);
        const opening=state.openings.findIndex(o=>o.slot===q.slot);
        row.append(node('strong',tr(opening<0?slotNames[slots.indexOf(q.slot)]:openingLabel(opening))),original('span',q.text));
        button(row,'解锁原句','unlock-quote',()=>view.setQuotes(list.filter(item=>item!==q)));
      }
      const place=node('select');place.setAttribute('aria-label',tr('放入位置'));place.dataset.firstSlot='';
      if(!passage){
        slots.forEach((slot,i)=>{
          const option=node('option',tr(slotNames[i]));option.value=slot;place.append(option);
        });
        section.append(place);
      }
      const area=field(section,'逐字保留的原句','',()=>{},'quote',2);
      button(section,'锁定原句','add-quote',async()=>{
        const text=area.value,slot=passage?.slot ?? place.value;
        check(text.trim() && (!passage || passage.text.includes(text)),'请填写原句，改稿时原句必须在选中段落内。');
        if(!list.some(q=>q.slot===slot && q.text===text))await view.setQuotes([...list,{slot,text}]);
      });
      parent.append(section);
    }
    function references(parent){
      const docs=h.lib().writingReferences || [];
      if(!docs.length && !s.writingSelections.length)return;
      const section=fold('选择参考片段');
      const selected=bar(section);
      for(const row of s.writingSelections){
        selected.append(original('span',row.name));
        button(selected,'移除','remove-source',()=>{
          s.writingSelections=s.writingSelections.filter(r=>r!==row);return h.persist();
        });
      }
      for(const doc of docs){
        const group=node('details');group.append(original('summary',doc.name));
        for(const part of doc.parts){
          const label=node('label','','check'),box=node('input');
          box.type='checkbox';box.dataset.firstSource=part.key;
          const attached=()=>store().byId(s.writingSelections,doc.id);
          box.checked=!!attached()?.parts.some(p=>p.key===part.key);
          box.onchange=()=>act(async()=>{
            const old=attached(),keys=new Set(old?.parts.map(p=>p.key));
            if(box.checked)keys.add(part.key);else keys.delete(part.key);
            const next=keys.size && root.TAWritingSourceSession.select(doc,[...keys],undefined,s.brief);
            s.writingSelections=s.writingSelections.filter(r=>r!==old);
            if(next)s.writingSelections.push(next);
            await h.persist();
          });
          label.append(box,original('span',part.label+' · '+part.text.slice(0,100)));group.append(label);
        }
        section.append(group);
      }
      parent.append(section);
    }
    function offlineActions(card){
      card.append(node('p',tr('离线小样沿用「渡口与药铺」，把想法放进情景。'),'help'));
      const actions=bar(card);
      button(actions,'离线制作小样','offline',view.sample,budget.usedRequests>=budget.maxRequests);
      return actions;
    }
    function brief(){
      const card=node('section','','paper stack');
      const prior=state.source==='blank'?[]:state.brief.limitations;
      field(card,'一句话想法',s.brief,value=>{
        s.brief=value;
        const detected=core().project(root.TAFirstCardSample.ferry(sampleLanguage()).brief,
          {batchId:s.creationBatchId,idea:value});
        state.brief.limitations=[...new Set([...prior,...detected.brief.limitations])];
        status.textContent=state.brief.limitations.length?tr(warning):'';
        status.hidden=!status.textContent;update();
      },'idea');
      quotes(card);references(card);
      if(view.expandQuotes){
        card.querySelector('[data-first-field=quote]').closest('details').open=true;
        view.expandQuotes=false;
      }
      button(offlineActions(card),'试用样例','sample',()=>root.TAUI.openAddress('studio.html?tool=first-card-sample'));
      requestPanel(card,'first-card:brief','整理首卡想法');
      host.append(card);
    }
    function clarify(){
      const card=node('section','','paper stack');
      state.clarifications.forEach((q,i)=>{
        card.append(original('strong',q.question),original('small',tr('推荐')+' · '+q.recommendation));
        field(card,'我的回答',q.answer,value=>{q.answer=value;q.skipped=false;update();},'answer-'+i,2);
      });
      const proceed=choice=>{
        for(const q of state.clarifications){
          q.skipped=choice==='skip';
          if(choice==='recommended')q.answer=q.recommendation;
          if(choice==='custom' && !q.answer.trim())q.skipped=true;
        }
        state.step='draft';return h.persist();
      };
      const actions=bar(card);
      button(actions,'返回想法','back',()=>{state.step='brief';return h.persist();});
      button(actions,'全部跳过','skip',()=>proceed('skip'));
      button(actions,'按推荐继续','recommend',()=>proceed('recommended'));
      button(actions,'使用我的回答','answers',()=>proceed('custom'),true);
      offlineActions(card);
      host.append(card);
    }
    function summary(card){
      const b=state.brief;
      card.append(original('strong',[b.genre,b.tone,b.player].join(' · ')));
      for(const p of b.characters)card.append(original('p',[p.name,p.role].join(' · ')));
      for(const p of b.locations)card.append(original('p',[...new Set([p.name,...p.keywords])].join(' · ')));
    }
    function confirm(){
      const card=node('section','','paper stack');
      summary(card);
      host.append(card);
      button(bar(card),'返回修改','back',()=>{state.step=state.clarifications.length?'clarify':'brief';return h.persist();});
      button(offlineActions(card),'另开离线样例','sample',()=>root.TAUI.openAddress('studio.html?tool=first-card-sample'));
      quotes(card);requestPanel(card,'first-card:draft','写首卡草稿');
    }
    function revision(parent){
      const editor=view.editor;
      const panel=node('section','','qv-first-edit paper stack');panel.dataset.firstEditor=editor.slot;
      panel.append(node('h3',tr(editor.label)));
      if(view.diff){
        const pair=node('div','','qv-first-pair');
        for(const [key,label] of [['before','修改前'],['after','修改后']]){
          const part=node('article');part.dataset.firstDiff=key;
          part.append(node('strong',tr(label)),original('p',view.diff[key]));pair.append(part);
        }
        panel.append(pair);
        const controls=bar(panel);
        button(controls,'保留','keep',view.keep);
        button(controls,'只换这里','apply',view.apply,true);
      }else{
        field(panel,'手动修改',editor.manual,value=>{editor.manual=value;},'manual',5);
        const controls=bar(panel);
        button(controls,'取消','cancel',view.keep);
        button(controls,'对照修改','compare',view.previewManual,true);
        quotes(panel,editor);
        requestPanel(panel,'first-card:revise','局部修改首卡');
      }
      parent.append(panel);
      panel.scrollIntoView?.({block:'nearest'});
    }
    function manuscript(){
      const live=(adopted || partlyAdopted) && root.TACreationSessions.currentWorks({...s.project,writingSelections:s.writingSelections},h.lib());
      const draft=!adopted && view.draft();
      const card=adopted || partlyAdopted && s.project.boundWorks.characterId!=null ? live.card : work(draft.plans[0]);
      const book=adopted || partlyAdopted && s.project.boundWorks.bookId!=null ? live.book : work(draft.plans[1]);
      const editable=!adopted && !partlyAdopted;
      check(card && book,missing);
      const summary=node('section','','paper stack');
      const heading=bar(summary);
      heading.append(original('h3',card.name),original('span',[state.brief.genre,state.brief.tone].join(' · ')));
      if(editable)button(heading,backgroundLocked(draft.plans[0])?'解锁背景':'锁定背景','background',view.lockBackground);
      summary.append(original('p',card.description));
      host.append(summary);
      const actions=bar(summary);
      if(adopted){
        actions.append(node('strong',tr('整套草稿已采纳')));
        if(s.receipt?.bundle && same(s.receipt.bundle.batchId,s.creationBatchId))
          button(actions,'整组撤销','undo',view.undoAdoption);
        if(root.TAFirstCardDelivery?.mount)
          root.TAFirstCardDelivery.mount(host,s,h,view,{node,original,bar,button,fold,tr,act,check,openingLabel},live,actions);
        else button(actions,'去沙盒试聊','playtest',()=>root.NIJANStudio.openPlaytest({kind:'character',id:card.id}),true);
      }else if(partlyAdopted){
        summary.dataset.firstPartial='';
        for(const [kind,key] of [['角色卡','characterId'],['世界书','bookId']])
          actions.append(node('strong',tr(kind)+' · '+tr(s.project.boundWorks[key]!=null?'已入库':'待采纳')));
        if(live.card && live.book)actions.append(node('strong',tr('其他预览待采纳')));
      }else{
        button(actions,'另存新副本','copy',view.copy);
        if(view.undo)button(actions,'整组撤销','undo',view.revert);
        button(actions,'整套采纳','adopt',async()=>{
          await view.fresh(view.fingerprint());
          core().verifyDraft(state,view.draft().plans);
          await h.adoptBundle(s.creationBatchId);
          if(s.project.firstCard.delivery.adopted){view.keep();view.undo=null;}
        },true).disabled=!!view.diff;
      }
      if(view.editor && editable)revision(host);
      const grid=node('section','','qv-first-pair'),details=fold('查看原文和关键词触发预览');
      const greetings=[card.first_mes,...card.alternate_greetings ?? []];
      const items=!editable ? greetings.map((text,i)=>({slot:i?'alternate_greetings['+(i-1)+']':'first_mes',
        label:openingLabel(i),primary:true,text})).concat(
        state.brief.locations.flatMap((place,i)=>{
          const row=store().byId(book.entries,place.entryId);
          return row?[{slot:slots[i+2],label:slotNames[i+2],text:row.content,comment:row.comment,keys:row.keys,
            enabled:row.enabled,primary:true,openingIndex:i}]:[];
        }),['description','personality','scenario'].map(slot=>({slot,label:root.NIJANAI.CARD_FIELDS[slot],text:card[slot]})))
        : passages(draft);
      for(const item of items){
        const piece=node('article','','paper');piece.dataset.firstPassage=item.slot;
        const line=bar(piece);line.append(node('strong',tr(item.label)));
        if(item.comment)line.append(original('b',item.comment));
        if(editable && !item.locked)button(line,'修改这里','edit',()=>view.edit(item.slot));
        if(item.locked)line.append(node('span',tr('只读锁已开启'),'tag'));
        piece.append(original('p',item.text || ''));
        if(item.openingIndex!==undefined){
          const {keys,hits}=core().keywordPreview(item,greetings[item.openingIndex] ?? '');
          piece.dataset.firstHit=String(!!hits.length);
          const label=tr(hits.length?'命中关键词':'主关键词未命中');
          piece.append(original('small',keys.length?label+' · '+(hits.length?hits:keys).join(' / '):label));
        }
        (item.primary?grid:details).append(piece);
      }
      details.append(original('p',s.brief));
      for(const q of state.lockedQuotes)details.append(original('p',tr('锁定原句')+' · '+q.text));
      host.append(grid,details);
    }
    try{
      if(adopted || state.delivery.generated)manuscript();
      else if(state.step==='clarify')clarify();
      else if(state.step==='draft')confirm();
      else brief();
    }catch(error){
      status.textContent=tr(error.message);status.hidden=false;
    }
    if(view.saving)markSaving();
  }
  async function enter(next,h){
    if(next.tool==='first-card-resume'){
      check(store().idKey(next.id)!==undefined,missing);
      if(!await h.open(next.id))return;
      const s=h.data();
      check(s.project?.firstCard,missing);
      s.mode='create';s.continuing=false;
      Object.defineProperty(s,'firstCardExpert',{value:false,writable:true,configurable:true});
      h.saveSession(s);
      if(s.project.stamp && !readOnly(s) && s.project.lastView && s.project.lastView!=='first-card')h.schedulePersist();
    }else{
      const current=h.data();
      if(!root.TACreationSessionsPanel.isBlankStudioSession(current,current.project,'character') &&
         !await h.open(null,{kind:'character',deferSave:true}))return;
      const s=h.data();
      sessions.delete(s);
      initial(s);
      if(next.tool==='first-card-sample'){
        s.project.title=tr('渡口与药铺');s.project.renamed=true;
        await session(s,h).sample();
      }else if(s.project.stamp)await h.persist();
      else h.saveSession(s);
    }
    h.refresh();
  }
  function mount(stage,s,h){
    if(entry){
      const next=entry;entry=null;
      // The previous session may still be active until switchSession finishes.
      // Do not expose its actions while resolving the requested link.
      const pending=node('section','','ai-workbench');
      pending.setAttribute('aria-busy','true');stage.replaceChildren(pending);
      Promise.resolve().then(()=>enter(next,h)).catch(error=>{
        root.TAUI.toast(tr(error.message),{kind:'warning'});
      }).finally(()=>{if(pending.isConnected)h.refresh();});
      return true;
    }
    const state=s.project?.firstCard;
    if(!state)return false;
    // Never offer a new target for a detached card, even if its last view
    // was the expert editor or a continued pair review.
    const detached=s.mode==='pair' && s.continuing && !state.delivery.adopted && !partial(s.project) && readOnly(s);
    if(s.mode!=='create' && !detached)return false;
    let view=sessions.get(s);
    if(!view || view.project!==s.project || !view.active()){
      view=session(s,h);
      view.schedulePersist=h.schedulePersist;
      view.active=h.sessionGuard(s);view.project=s.project;
      sessions.set(s,view);
    }
    view.refresh=h.refresh;
    if(!Object.hasOwn(s,'firstCardExpert') && s.project.lastView==='create')
      Object.defineProperty(s,'firstCardExpert',{value:true,writable:true,configurable:true});
    if(s.firstCardExpert && !readOnly(s))return false;
    const host=node('section','','ai-workbench mode-create qv-first-card');
    view.host=host;
    host.dataset.firstCard='';
    stage.replaceChildren(host);
    const show=()=>{
      render(host,s,h,view);
      h.mountSessionHistory(stage,s,{readOnly:!!view.blocked || readOnly(s)});
    };
    // Never flash another owner's text while checking a legacy batch. A full
    // restore with no batch remains an archive, not a new draft.
    const batch=store().idKey(s.creationBatchId);
    if(batch!==undefined && !state.delivery.adopted && view.checkedBatch!==batch){
      host.setAttribute('aria-busy','true');
      view.checkOwnership().then(()=>{
        if(!host.isConnected || !view.active())return;
        host.removeAttribute('aria-busy');view.checkedBatch=batch;show();
      }).catch(error=>{if(host.isConnected)host.textContent=tr(error.message);});
    }else{
      // Undo replaces the array but not its owner. Validate its new contents
      // synchronously so the sidebar stays available when the commit returns.
      if(state.delivery.adopted)view.blocked=null;
      else if(batch!==undefined && !view.validPair())view.blocked=mismatch;
      show();
    }
    return true;
  }
  root.TAFirstCardPanel={queueEntry,resumeLink,launchers,mount,session,passages,readOnly,
    paintConnection:()=>root.document?.querySelector?.('[data-first-card]')?.paintConnection?.()};
})(globalThis);
