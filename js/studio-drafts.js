/* Persist accepted model output while the author decides whether to add it to the library. */
(function (root) {
  'use strict';
  const rows=new Map();
  const kinds={'create:character':'characters','create:world':'worldBooks'};
  const keyFor=plan=>plan.batchId+'|'+plan.task;
  const isWork=plan=>!!(plan && Object.hasOwn(kinds,plan.task) && root.TAStore.idKey(plan.batchId)!==undefined);
  let ready=false, generation=0;
  function itemOperation(plan){
    return Array.isArray(plan.operations) && plan.operations.find(op=>op?.kind==='add' && op.path?.[0]===kinds[plan.task] &&
      (typeof op.value?.id==='string' && op.value.id.trim() || Number.isSafeInteger(op.value?.id)));
  }
  function pending(){
    const lib=root.TAUI.state.lib;
    return [...rows.values()].filter(({plan})=>{
      const op=itemOperation(plan);
      return op && !root.TAStore.byId(lib[kinds[plan.task]],op.value.id);
    }).sort((a,b)=>b.time-a.time);
  }
  function changed(){
    root.dispatchEvent(new Event('quilvori-drafts'));
  }
  function replace(list,epoch){
    generation=epoch??0;
    rows.clear();
    let invalid=false;
    for(const row of list){
      if(!isWork(row?.plan) || !itemOperation(row.plan) || row.id!==keyFor(row.plan)){invalid=true;continue;}
      row.plan.draftRevision=row.revision;
      rows.set(row.id,row);
    }
    ready=true;
    if(invalid)throw new Error('本机草稿暂时无法读取，仍可打开已收录作品。');
  }
  async function load(db){
    if(!db){ready=true;return;}
    const tx=db.transaction(['drafts','library']);
    const read=req=>new Promise((resolve,reject)=>{req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
    const [list,epoch]=await Promise.all([read(tx.objectStore('drafts').getAll()),read(tx.objectStore('library').get('creationEpoch'))]);
    replace(list,epoch);
  }
  // A work-only edit in a second window does not change the library head.
  // Check the specific manuscript before reopening it or sending its sources.
  async function readCurrent(plan){
    const db=root.TALibraryDB.database(),key=keyFor(plan);
    if(!db)return rows.get(key);
    const expected=generation,tx=db.transaction(['drafts','library']);
    const read=req=>new Promise((resolve,reject)=>{req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
    const [row,epoch]=await Promise.all([read(tx.objectStore('drafts').get(key)),read(tx.objectStore('library').get('creationEpoch'))]);
    if((epoch??0)!==expected || generation!==expected)throw Error('草稿已在另一窗口更新，请重新打开。');
    if(row && (!isWork(row.plan) || !itemOperation(row.plan) || row.id!==keyFor(row.plan)))throw Error('草稿存储不可用');
    const before=rows.get(key);
    if(row)rows.set(key,row);else rows.delete(key);
    if(before?.revision!==row?.revision)changed();
    return row;
  }
  const revisionOf = row => row?.revision ?? null;
  function updateFor(plan,remove=false){
    const id=keyFor(plan), expected=plan.draftRevision ?? null;
    if(remove)return {id,expected,row:null};
    const revision=root.TAStore.uid('draftrev'),copy=structuredClone(plan);
    copy.draftRevision=revision;
    delete copy.draftSaveError;
    return {id,expected,row:{id,revision,time:Date.now(),plan:copy}};
  }
  // Also used inside the transaction that moves a generated work into or out of the library.
  function writeTo(store,change,abort,canWrite=()=>true){
    if(Array.isArray(change)){for(const row of change)writeTo(store,row,abort,canWrite);return;}
    const get=store.get(change.id);
    get.onsuccess=()=>{
      if(revisionOf(get.result)!==change.expected){
        abort(new Error('草稿已在另一窗口更新，请重新打开。'));
        return;
      }
      if(!canWrite())return;
      if(change.row)store.put(change.row);
      else store.delete(change.id);
    };
  }
  function committed(change){
    if(!change)return;
    for(const item of Array.isArray(change)?change:[change]){
      if(item.row)rows.set(item.id,item.row);
      else rows.delete(item.id);
    }
    changed();
  }
  async function write(change,guardLibrary=false,{signal,active,onCommit}={}){
    const library=root.TALibraryDB,db=library.database(),expected=generation;
    if(!db)throw new Error('草稿存储不可用');
    const current=()=>!signal?.aborted && (!active || active());
    const stopped=()=>signal?.reason || Object.assign(Error('已停止请求，原稿保持原样。'),{name:'AbortError'});
    const transact=matchesHead=>new Promise((resolve,reject)=>{
      // A stopped model task may still be waiting behind the library save queue.
      if(!current())throw stopped();
      const tx=db.transaction(['drafts','library'],'readwrite');
      let failure;
      function abort(error){
        if(failure)return;
        failure=error;
        // An IDB transaction may already have committed before "complete" fires.
        // Let its terminal event decide whether the draft was delivered.
        try{tx.abort();}catch(caught){if(caught.name!=='InvalidStateError')throw caught;}
      }
      const stop=()=>abort(stopped());
      const canWrite=()=>{
        if(!current())stop();
        return !failure;
      };
      const control=tx.objectStore('library');
      const head=guardLibrary?control.get('current'):null;
      const epoch=control.get('creationEpoch');
      epoch.onsuccess=()=>{
        if(!canWrite())return;
        if((epoch.result??0)!==expected || generation!==expected || (head && !matchesHead(head.result))){
          abort(new Error('草稿已在另一窗口更新，请重新打开。'));return;
        }
        library.touchWork(tx);
        writeTo(tx.objectStore('drafts'),change,abort,canWrite);
      };
      signal?.addEventListener('abort',stop,{once:true});
      tx.oncomplete=()=>{signal?.removeEventListener('abort',stop);resolve();};
      tx.onabort=()=>{signal?.removeEventListener('abort',stop);reject(failure || tx.error || new Error('草稿存储不可用'));};
    }).then(()=>{
      committed(change);
      onCommit?.(change);
    });
    if(library.enqueueDraftWrite)await library.enqueueDraftWrite(transact);
    else {
      // Standalone draft stores have no local library write queue.
      const revision=guardLibrary?library.revision():null;
      await transact(head=>(head?.seq??0)===revision);
    }
  }
  async function keep(plan,guardLibrary=false,guard){
    if(!isWork(plan) || !itemOperation(plan) || itemOperation(plan).applied)return;
    const change=updateFor(plan);
    await write(change,guardLibrary,guard);
    plan.draftRevision=change.row.revision;
    delete plan.draftSaveError;
  }
  async function setRejected(plan,op,rejected){
    if(!plan.operations.includes(op) || op.applied)return;
    if(isWork(plan) && root.TALibraryDB?.database()){
      // Publish the choice only after the revision-checked draft write succeeds.
      const next={...plan,operations:plan.operations.map(item=>item===op?{...item,rejected}:item)};
      await keep(next,true);
      plan.draftRevision=next.draftRevision;
      delete plan.draftSaveError;
    }
    op.rejected=rejected;
  }
  async function importSession(plans,library){
    let migrated=false;
    for(const plan of plans){
      if(!isWork(plan) || Object.hasOwn(plan,'draftRevision') || plan.draftSaveError)continue;
      const op=itemOperation(plan);
      if(!op || op.applied || root.TAStore.byId(library[kinds[plan.task]],op.value.id))continue;
      const known=rows.get(keyFor(plan));
      if(known){
        plan.draftRevision=known.revision;
      }else{
        try{await keep(plan);}catch(error){plan.draftSaveError=error.message;}
      }
      migrated=true;
    }
    return migrated;
  }
  function onAdopt(plan,receipt){
    if(!isWork(plan) || !root.TALibraryDB.database() || !receipt.operations.some(op=>op.key===itemOperation(plan)?.key))return null;
    return updateFor(plan,true);
  }
  function onUndo(plan){
    if(!isWork(plan) || !root.TALibraryDB.database())return null;
    return updateFor({...plan,draftRevision:null});
  }
  async function discard(plan){
    if(!isWork(plan) || !root.TALibraryDB.database() || itemOperation(plan)?.applied)return;
    await write(updateFor(plan,true));
  }
  function rehydrate(plans){
    const saved=[...rows.values()].sort((a,b)=>a.time-b.time);
    const keys=new Set(saved.map(row=>row.id));
    const merged=plans.filter(plan=>!isWork(plan) || (!keys.has(keyFor(plan)) && (
      !plan.draftRevision || plan.draftSaveError || itemOperation(plan)?.applied || libraryItem(plan)
    )));
    for(const row of saved){
      const plan=structuredClone(row.plan),op=itemOperation(plan);
      if(op && libraryItem(plan))op.applied=true;
      merged.push(plan);
    }
    return merged;
  }
  function findSaved(batchId,kind){
    return rows.get(batchId+'|create:'+kind)?.plan;
  }
  // A works-only replacement already detached these references in the
  // transaction. Update the shelf without issuing a second database write.
  function detachReferences(){
    for(const {plan} of rows.values())root.TACreationSessions.detachDraft(plan);
  }
  function reset(){rows.clear();generation=root.TALibraryDB?.clearEpoch()??0;changed();}
  function libraryItem(plan){
    if(!isWork(plan))return null;
    const op=itemOperation(plan);
    return op && root.TAStore.byId(root.TAUI.state.lib[kinds[plan.task]],op.value.id);
  }
  function openWork(plan){
    const item=libraryItem(plan);
    if(!item)return;
    root.TASearch.open({kind:plan.task==='create:character'?'character':'book',id:item.id,selectOnly:true,field:'name'});
  }
  function delivery(plan){
    if(!isWork(plan))return '';
    const ui=root.TAUI,esc=ui.esc;
    const item=libraryItem(plan);
    if(!item && itemOperation(plan)?.applied)return '';
    const saved=rows.get(keyFor(plan));
    let text='待收录';
    if(item)text='已收入作品库';
    else if(plan.draftSaveError)text=plan.draftSaveError==='草稿已在另一窗口更新，请重新打开。'?plan.draftSaveError:'本机草稿未能保存，本次生成内容仍可在预览中收录。';
    else if(saved?.plan.id===plan.id)text='已保存到本机草稿';
    const name=item?.name || itemOperation(plan)?.value?.name || '';
    return '<div class="draft-delivery"><strong>'+esc(ui.t(text))+'</strong><span data-no-translate>'+esc(name)+'</span>'+
      (item?'<button type="button" class="btn btn-small" data-open-delivery="'+esc(plan.id)+'">'+esc(ui.t('打开已收录作品'))+'</button>':'')+'</div>';
  }
  function mount(stage,kind){
    const ui=root.TAUI, projectPlans=()=>pending().map(row=>row.plan).filter(plan=>!kind||plan.task==='create:'+kind);
    const box=document.createElement('details');box.className='paper studio-draft-shelf qv-draft-capsule';box.dataset.draftShelf=kind||'all';
    let visible=3;
    const draw=()=>{
      const drafts=projectPlans();
      box.hidden=!drafts.length;
      const summary=document.createElement('summary'),dot=document.createElement('span'),badge=document.createElement('span');
      dot.className='qv-draft-dot';dot.setAttribute('aria-hidden','true');
      badge.className='qv-draft-badge';badge.textContent=String(drafts.length);
      summary.append(dot,ui.t('AI 待收录草稿'),badge);
      const list=document.createElement('div');list.className='draft-shelf-list';
      drafts.slice(0,visible).forEach(plan=>{
        const row=document.createElement('div');row.className='row';
        const name=document.createElement('strong');name.dataset.noTranslate='';name.textContent=itemOperation(plan)?.value.name || ui.t('未命名');
        const btn=document.createElement('button');btn.type='button';btn.className='btn btn-small';btn.textContent=ui.t('查看草稿');btn.dataset.openDraft=plan.id;
        btn.onclick=()=>root.NIJANStudio.openDraft(plan.id);
        row.append(name,btn);list.append(row);
      });
      if(drafts.length>visible){
        const more=document.createElement('button');more.type='button';more.className='btn btn-small';more.textContent=ui.t('显示更多');
        more.onclick=()=>{const firstNew=visible;visible+=8;draw();box.querySelectorAll('[data-open-draft]')[firstNew]?.focus();};
        list.append(more);
      }
      box.replaceChildren(summary,list);
    };
    const anchor=stage.querySelector('.collection-heading,.toolbar,.dropwell');
    if(anchor)anchor.after(box);else stage.prepend(box);
    draw();
    return draw;
  }
  const fields={
    character:['name','description','personality','scenario','first_mes','alternate_greetings','mes_example','system_prompt','post_history_instructions','creator_notes','tags'],
    world:['name'],sections:['style','pov','bond','safe','format','r18','nsfw'],prompt:['name'],group:['name','scenario'],
    chat:['name'],regex:['scriptName','findRegex','replaceString'],quick:['name'],timeline:[],graph:[],script:['name'],memory:['html'],backup:['note'],
  };
  const lists={
    world:{entries:['comment','keys','secondaryKeys','content']},prompt:{blocks:['name','content']},
    group:{members:['characterId','talkativeness']},chat:{messages:['name','mes']},quick:{replies:['label','message']},
    timeline:{notes:['title','body'],beats:['title','summary']},graph:{nodes:['label'],edges:['from','to','label','note']},
    script:{beats:['speaker','line','trigger']},
  };
  const labels={
    style:'文风',pov:'视角',bond:'关系',safe:'边界',format:'格式',r18:'成人设定',nsfw:'亲密设定',
    scriptName:'脚本名',findRegex:'匹配表达式',replaceString:'替换内容',characterId:'角色编号',talkativeness:'话多程度',
    mes:'消息',label:'名称',message:'回复正文',title:'标题',body:'正文',summary:'情节',from:'起点',to:'终点',
    note:'说明',speaker:'说话人',line:'台词',trigger:'触发词',html:'HTML',
    entries:'条目',blocks:'提示词块',members:'成员',messages:'消息',replies:'快捷回复',notes:'作者注',beats:'情节节拍',nodes:'人物',edges:'关系',
  };
  function element(tag,cls,text){
    const el=document.createElement(tag);if(cls)el.className=cls;if(text!=null)el.textContent=text;return el;
  }
  function control(key,attr){
    const el=element('button','btn btn-small',root.TAUI.t(key));el.type='button';el.dataset[attr]='';return el;
  }
  function editorField(box,row,key,locked=false){
    const ui=root.TAUI,dict=root.NIJANAI,label=element('label','field');
    const name=labels[key] || dict.CARD_FIELDS[key] || dict.ENTRY_FIELDS[key] || key;
    const arrays=['keys','secondaryKeys','tags','alternate_greetings'].includes(key);
    const greetings=key==='alternate_greetings';
    const short=['name','comment','speaker','characterId','talkativeness','label','from','to','title','scriptName','trigger'].includes(key);
    const input=element(short?'input':'textarea');
    input.disabled=locked;
    input.dataset.noTranslate='';input.dataset.inlineField=key;
    if(!short)input.rows=arrays || key==='html'?4:2;
    if(key==='talkativeness'){input.type='number';input.min='0';input.max='1';input.step='any';}
    const separator=greetings?'\n---\n':'\n';
    input.value=arrays?(row[key] || []).join(separator):row[key] ?? '';
    input.oninput=()=>{
      if(key==='talkativeness' && input.value===''){delete row[key];return;}
      row[key]=arrays?input.value.split(greetings?/^\s*---\s*$/m:'\n').map(v=>v.trim()).filter(Boolean):key==='talkativeness'?input.valueAsNumber:input.value;
    };
    label.append(element('span','field-label',ui.t(name)),input);
    if(arrays)label.append(element('small','help',ui.t(greetings?'开场白之间用单独一行 --- 分隔':'每行填写一项')));
    box.append(label);
  }
  const statusSamples=new WeakMap();
  let motionObserver;
  function renderStatusFrame(frame){
    const sample=statusSamples.get(frame);
    if(sample===undefined)return;
    const doc=root.TAStatusPreview.srcdoc(sample,{motion:document.documentElement.dataset.motion});
    if(doc!==frame.srcdoc)frame.srcdoc=doc;
  }
  function mountPreview(host,plan){
    const status=plan?.task==='create:status';
    if(!status && plan?.task!=='create:regex')return;
    const ui=root.TAUI,model=root.NIJANCreation.draftResult(plan);
    if(!model?.[status?'status':'regex'])return;
    const section=element('section','draft-live-preview stack');
    host.querySelector('.ai-plan-request').after(section);
    const feedback=element('small','help');feedback.setAttribute('role','status');
    if(status){
      const frame=element('iframe','status-preview-frame');frame.dataset.draftStatus='';frame.dataset.noTranslate='';
      frame.setAttribute('sandbox','');frame.referrerPolicy='no-referrer';frame.title=ui.t('状态栏渲染预览');section.append(frame,feedback);
      if(!motionObserver){
        motionObserver=new MutationObserver(()=>document.querySelectorAll('[data-draft-status]').forEach(renderStatusFrame));
        motionObserver.observe(document.documentElement,{attributes:true,attributeFilter:['data-motion']});
      }
      const paint=(result=model)=>{
        try{
          const spec=root.TAStatusAI.validate(result).status;
          const {sampleRendered}=root.TAStatusBuilder.compileStatusBar(spec,ui.t);
          statusSamples.set(frame,sampleRendered);renderStatusFrame(frame);
          frame.hidden=false;feedback.textContent='';
        }catch(error){feedback.textContent=ui.t(error.message);frame.hidden=true;}
      };
      paint();return paint;
    }
    const runner=root.TARegexRunner.createRunner(),sample=element('textarea'),output=element('pre','snippet');
    const label=element('label','field');label.append(element('span','field-label',ui.t('离线试跑样例')),sample);
    sample.rows=2;sample.maxLength=24000;sample.dataset.noTranslate='';sample.dataset.draftSample='';
    output.dataset.noTranslate='';output.dataset.draftTrial='';section.append(label,feedback,output);
    let script=model.regex,seq=0;
    sample.value=root.TARegexWorkshop.exampleForScript(script,ui.t);
    async function paint(result=model){
      script=result.regex;
      const own=++seq;
      try{
        const [trial]=await runner.run(script.findRegex,[sample.value],script.replaceString);
        if(own!==seq || !host.isConnected)return;
        feedback.textContent=trial.ok ? ui.t('statusAI.matches',{count:trial.matches.length}) : ui.t(trial.error);
        output.textContent=trial.ok ? trial.replaced : '';
      }catch(error){if(own===seq && host.isConnected){feedback.textContent=ui.t(error.message);output.textContent='';}}
    }
    sample.oninput=()=>paint({regex:script});paint();return paint;
  }
  function statusEditor(panel,spec,refresh){
    const b=root.TAStatusBuilder,t=root.TAUI.t,live=root.TAStatusLiveEditor;
    const fields=element('div','draft-editor-fields'),rows=element('div','stack');panel.append(fields,rows);
    function input(host,obj,key,label,choices,type='text',after=refresh){
      const wrapper=element('label','field'),el=element(choices?'select':'input');
      if(choices)for(const [value,text] of Object.entries(choices))el.add(new Option(t(text),value));
      else{el.type=type;el.dataset.noTranslate='';if(type==='number')el.step='any';else if(b.limits[key])el.maxLength=b.limits[key];}
      el.value=obj[key];el.dataset.inlineField=key;
      el[choices?'onchange':'oninput']=()=>{obj[key]=type==='number'?el.valueAsNumber:el.value;after();};
      wrapper.append(element('span','field-label',t(label)),el);host.append(wrapper);
    }
    input(fields,spec,'title','状态栏标题');input(fields,spec,'tagName','包裹标签名');
    input(fields,spec,'theme','主题风格',b.themes);input(fields,spec,'motion','动效',b.motions);
    input(fields,spec,'layout','排版',b.layouts);input(fields,spec,'ornament','边角装饰',b.ornaments);
    input(fields,spec,'accentColor','主题色（可选）',null,'color');
    const add=control('添加字段','inlineAdd');panel.append(add);
    function draw(){
      rows.replaceChildren();add.disabled=spec.fields.length>=b.maxFields;
      for(const [index,row] of spec.fields.entries()){
        const group=element('fieldset','draft-editor-fields');group.append(element('legend','',String(index+1)));
        input(group,row,'type','字段类型',b.kinds,'text',()=>{
          live.setType(row,row.type);
          draw();refresh();rows.children[index].querySelector('select').focus();
        });
        const changed=()=>{live.report(group,row);refresh();};
        input(group,row,'label','字段标签',null,'text',changed);
        input(group,row,'value','示例值',row.type==='enum'?{}:null,row.type==='meter'?'number':'text',changed);
        if(row.type==='meter'){
          input(group,row,'min','下限',null,'number',changed);
          input(group,row,'max','上限',null,'number',changed);
        }
        live.attach(group,row,refresh);
        const remove=control('删除','inlineRemove');remove.disabled=spec.fields.length===1;
        remove.onclick=()=>{spec.fields.splice(index,1);draw();refresh();add.focus();};
        group.append(remove);rows.append(group);
      }
    }
    add.onclick=()=>{spec.fields.push({type:'text',label:t('短文本'),value:''});draw();refresh();rows.lastElementChild.querySelector('input').focus();};
    draw();
  }
  function inlineEditor(panel,plan,save,close,paint){
    const ui=root.TAUI,kind=plan.task.slice(7),result=root.NIJANCreation.draftResult(plan),body=result[kind];
    const entryOrder=(body.entries || []).map((_,i)=>i);
    const heading=element('div',kind==='status'?'stack':'draft-editor-fields');panel.append(heading);
    if(kind==='status')statusEditor(heading,body,()=>paint(result));
    else for(const key of fields[kind])editorField(heading,body,key,root.NIJANCreation.isLocked(plan,key));
    if(kind==='regex')heading.addEventListener('input',()=>paint(result));
    for(const [list,keys] of Object.entries(lists[kind] || {})){
      if(!body[list])continue;
      const rows=element('div','stack'),world=kind==='world';
      function draw(){
        rows.replaceChildren();
        body[list].forEach((item,i)=>{
          if(typeof item==='string'){item={label:item};body[list][i]=item;}
          const group=element('fieldset','draft-editor-fields');
          group.append(element('legend','',ui.t(labels[list])+' '+(i+1)));
          for(const key of keys)editorField(group,item,key);
          if(world){
            const entry=itemOperation(plan).value.entries[entryOrder[i]];
            group.disabled=!!entry && root.NIJANCreation.isLocked(plan,entry.id);
            const remove=control('移除此条目','inlineRemove');
            remove.disabled=group.disabled || body.entries.length===1;
            remove.onclick=()=>{body.entries.splice(i,1);entryOrder.splice(i,1);draw();
              (rows.children[i]?.querySelector('input') || rows.previousElementSibling)?.focus();};
            group.append(remove);
          }
          rows.append(group);
        });
      }
      if(world){
        const add=control('新增条目','inlineAdd');
        add.onclick=()=>{body.entries.push({comment:'',keys:[],secondaryKeys:[],content:''});entryOrder.push(null);draw();rows.lastElementChild.querySelector('input').focus();};
        panel.append(add);
      }
      panel.append(rows);draw();
    }
    const actions=element('div','row'),done=control('保存草稿微调','saveInlineDraft'),cancel=control('取消','cancelInlineDraft');
    done.classList.add('btn-primary');done.onclick=async()=>{
      if(await save(plan,result,entryOrder))document.querySelector('[data-plan="'+CSS.escape(plan.id)+'"] [data-edit-draft]')?.focus();
    };
    cancel.onclick=close;actions.append(done,cancel);panel.append(actions);
  }
  function draftParts(host,plan,{busy,update,rewrite}){
    const op=itemOperation(plan),diff=host.querySelector('.ai-change .ai-diff');
    if(!op || !diff || op.rejected)return;
    const t=root.TAUI.t,world=plan.task==='create:world',work=op.value;
    const list=element('div','stack draft-parts'),full=element('details');
    diff.before(list,full);
    full.append(element('summary','',t('查看完整内容')),diff);
    const items=world?work.entries:Object.keys(root.NIJANAI.CARD_FIELDS);
    const lockAttr=world?'lockEntry':'lockField',rewriteAttr=world?'rewriteEntry':'rewriteField';
    const lockedIds=new Set(plan.lockedEntryIds?.map(root.TAStore.idKey));
    items.forEach((item,index)=>{
      const key=world?item.id:item,locked=world?lockedIds.has(root.TAStore.idKey(key)):root.NIJANCreation.isLocked(plan,key);
      const action=world?{entryId:key}:{field:key};
      const group=element('div','stack'),row=element('div','row');
      const title=element('strong','',world?item.comment:t(root.NIJANAI.CARD_FIELDS[key]));
      if(world)title.dataset.noTranslate='';
      title.id='draft-part-'+plan.id+'-'+index;
      group.setAttribute('role','group');group.setAttribute('aria-labelledby',title.id);
      const lock=control(locked?'已锁定':world?'锁定此条':'锁定此栏',lockAttr);
      lock.dataset[lockAttr]=key;lock.setAttribute('aria-pressed',String(locked));lock.disabled=busy || !!plan.locked;
      async function save(remove=false){
        const top=list.scrollTop;
        if(!await update(plan,null,null,{...action,remove}))return;
        const fresh=document.querySelector('[data-plan="'+CSS.escape(plan.id)+'"] .draft-parts');
        if(!fresh)return;
        fresh.scrollTop=top;
        (fresh.children[index] || fresh.lastElementChild)?.querySelector('[aria-pressed]')?.focus({preventScroll:true});
      }
      lock.onclick=()=>save();
      const revise=control(world?'只重写这条':'只改这一栏',rewriteAttr);
      revise.dataset[rewriteAttr]=key;revise.disabled=lock.disabled || locked;
      revise.onclick=()=>rewrite(plan,action);
      row.append(title,lock,revise);
      if(world){
        const remove=control('移除此条目','removeEntry');
        remove.dataset.removeEntry=key;remove.disabled=revise.disabled || items.length===1;
        remove.onclick=()=>save(true);row.append(remove);
      }
      group.append(row);
      const text=world?item.content:work[key];
      if(text?.length){
        const content=element('div','help',Array.isArray(text)?text.join('\n\n'):text);
        content.dataset.noTranslate='';group.append(content);
      }
      list.append(group);
    });
  }
  function appendPanel(panel,plan,append,close){
    const topic=element('textarea'),count=element('input');
    topic.rows=2;topic.dataset.noTranslate='';topic.dataset.appendTopic='';
    count.type='number';count.min='3';count.max='15';count.step='1';count.value='5';count.required=true;
    count.dataset.appendCount='';
    for(const [input,label] of [[topic,'本轮主题或设定方向（可留空）'],[count,'期望追加条数（3–15）']]){
      const field=element('label','field');
      field.append(element('span','field-label',root.TAUI.t(label)),input);panel.append(field);
    }
    const row=element('div','row'),go=control('开始追加','startAppend'),cancel=control('取消','cancelAppend');
    go.classList.add('btn-primary');cancel.onclick=close;
    go.onclick=()=>{if(count.reportValidity())append(plan,{topic:topic.value.trim(),count:count.valueAsNumber});};
    row.append(go,cancel);panel.append(row);
  }
  function controls(host,plan,{busy,update,rerun,paint,rewrite,append}){
    const heading=host.querySelector('.ai-panel-heading'),actions=element('div','row draft-actions');
    host.dataset.locked=String(!!plan.locked);host.dataset.createModule=plan.task.slice(7);
    const lock=control(plan.locked?'已锁定':'锁定满意','lockPlan');
    lock.setAttribute('aria-pressed',String(!!plan.locked));lock.disabled=busy;
    lock.onclick=async()=>{if(await update(plan))document.querySelector('[data-plan="'+CSS.escape(plan.id)+'"] [data-lock-plan]')?.focus();};
    actions.append(lock);heading.append(actions);
    function toggle(key,attr,boxAttr,draw){
      const button=control(key,attr);button.disabled=busy;
      const panel=element('section','draft-inline-panel');panel.dataset[boxAttr]='';panel.hidden=true;
      panel.id=attr+'-'+plan.id;panel.setAttribute('aria-label',root.TAUI.t(key));heading.after(panel);
      button.setAttribute('aria-controls',panel.id);button.setAttribute('aria-expanded','false');actions.append(button);
      const close=()=>{panel.hidden=true;button.setAttribute('aria-expanded','false');if(attr==='editDraft')paint?.();button.focus();};
      button.onclick=()=>{
        if(!panel.hidden){close();return;}
        panel.replaceChildren();draw(panel,close);
        panel.hidden=false;button.setAttribute('aria-expanded','true');panel.querySelector('input,textarea,button')?.focus();
      };
    }
    if(!plan.locked)toggle('只重跑这一栏','rerunModule','moduleRerunBox',(panel,close)=>{
      const label=element('label','field'),input=element('input');
      input.dataset.noTranslate='';input.dataset.rerunInstruction='';
      label.append(element('span','field-label',root.TAUI.t('只针对这一栏的要求（可留空）')),input);
      const go=control('开始重跑本栏','startModuleRerun'),cancel=control('取消','cancelModuleRerun');
      go.onclick=()=>rerun(input.value.trim(),plan);cancel.onclick=close;panel.append(label,go,cancel);
      input.onkeydown=e=>{if(e.key==='Enter' && !e.isComposing){e.preventDefault();go.click();}};
    });
    if(isWork(plan))draftParts(host,plan,{busy,update,rewrite});
    if(plan.task==='create:world' && !plan.locked){
      toggle('继续追加新条目','appendWorld','appendWorldBox',(panel,close)=>appendPanel(panel,plan,append,close));
    }
    toggle('直接微调','editDraft','inlineDraftEditor',(panel,close)=>inlineEditor(panel,plan,update,close,paint));
  }
  root.TAStudioDrafts={controls,mountPreview,load,readCurrent,replace,detachReferences,keep,setRejected,importSession,discard,findSaved,rehydrate,pending,onAdopt,onUndo,writeTo,committed,ready:()=>ready,isWork,libraryItem,openWork,reset,mount,delivery};
})(globalThis);
