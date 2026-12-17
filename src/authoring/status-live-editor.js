// Shared field controls for the workshop and the inline creation draft.
(function(root){
  'use strict';
  const builder=root.TAStatusBuilder, limits=builder.limits;
  const t=key=>root.TAUI.t(key);
  const expanded=new WeakSet();
  const dynamic=f=>f.type==='enum' || f.rule!==undefined || f.stepLimit!==undefined || f.stages!==undefined;
  function checked(spec){
    try{return root.TAStatusAI.validateManual(spec);}catch{return null;}
  }
  function savedSpec(card){
    return card?.statusBar?.version===1 ? checked(card.statusBar.spec) : null;
  }
  function setType(row,type){
    row.type=type;
    delete row.options;
    for(const key of ['min','max','stepLimit','stages'])delete row[key];
    if(type==='meter')Object.assign(row,{min:0,max:100,value:50});
    else if(type==='enum'){
      const options=[t('平静'),t('雀跃')];
      Object.assign(row,{options,value:options[0]});
    }else row.value=String(row.value ?? '');
  }
  function issue(row){
    if(row.type==='enum' && (!row.options.length || row.options.length>limits.options ||
      row.options.some(v=>v.length>limits.option)))return '请填写 1–24 个不同选项，每项最多 64 字。';
    if(row.type==='meter'){
      const {min,max,value,stepLimit,stages=[]}=row;
      const number=n=>Number.isFinite(n) && Math.round(n*1000)/1000===n;
      if(![min,max,value].every(number) || min>=max || value<min || value>max ||
        min < -limits.number || max>limits.number)return '请检查上下限和示例值，数值最多保留三位小数。';
      if(stepLimit!==undefined && (!number(stepLimit) || stepLimit<=0 || stepLimit>Math.round((max-min)*1000)/1000))
        return '变化幅度须为正数，不能超过总范围，最多三位小数。';
      let last=-Infinity;
      for(const stage of stages){
        if(!number(stage.min) || !number(stage.max) || stage.min<min || stage.max>max ||
          stage.min>stage.max || stage.min<=last)return '阶段区间须按顺序排列，不可重叠或超出上下限。';
        last=stage.max;
      }
      if(stages.some(stage=>!stage.label.trim()))return '请填写每个阶段的名称。';
    }
    if(!row.label.trim())return '请填写字段标签。';
    return checked({title:'Status',tagName:'status',theme:'minimal',fields:[row]}) ? '' : '请使用单行纯文本，并检查字数限制。';
  }
  function report(host,row){
    const output=host.querySelector('[data-sb-error]'), message=issue(row);
    output.textContent=message ? t(message) : '';
    output.hidden=!message;
    return !message;
  }
  function node(tag,caption,cls){
    const el=document.createElement(tag);
    if(cls)el.className=cls;
    if(caption)el.textContent=t(caption);
    return el;
  }
  function button(label,key,action){
    const el=node('button',label,'btn btn-small');
    el.type='button';el.dataset[key]='';el.onclick=action;
    return el;
  }
  function field(host,label,input){
    const box=node('label',null,'field');
    input.dataset.noTranslate='';
    box.append(node('span',label,'field-label'),input);host.append(box);
  }
  function input(host,obj,key,label,limit,oninput,optional=false){
    const el=node('input');
    if(limit){el.type='text';el.maxLength=limit;}
    else{el.type='number';el.step='0.001';}
    el.value=obj[key] ?? '';
    el.oninput=()=>{
      if(optional && !el.value && !el.validity.badInput)delete obj[key];
      else obj[key]=limit ? el.value : el.valueAsNumber;
      oninput();
    };
    field(host,label,el);return el;
  }

  // A backslash quotes a literal comma or backslash in an existing option.
  function optionText(values){return values.map(value=>value.replace(/[\\,，]/g,'\\$&')).join('\n');}
  function parseOptions(text){
    const result=new Set();
    let current='';
    for(let i=0;i<text.length;i++){
      const c=text[i];
      if(c==='\\' && /[\\,，]/.test(text[i+1]))current+=text[++i];
      else if(/[,\n，\r]/.test(c)){if(current.trim())result.add(current.trim());current='';}
      else current+=c;
    }
    if(current.trim())result.add(current.trim());
    return Array.from(result);
  }
  function enumEditor(host,row,select,changed){
    const area=node('textarea'), choices=node('div',null,'sb-options');
    area.rows=3;area.maxLength=limits.options*(limits.option*2+1);
    area.dataset.sbOptions='';area.dataset.inlineField='options';
    area.value=optionText(row.options);select.dataset.noTranslate='';
    field(host,'允许的选项',area);
    const add=button('添加选项','sbAddOption',()=>{
      if(row.options.length>=limits.options)return;
      area.value=optionText(row.options)+(row.options.length ? '\n' : '');
      area.focus();area.setSelectionRange(area.value.length,area.value.length);
    });
    host.append(node('small','用逗号或换行分隔，点选项可移除。','help'),choices,add);
    function paint(){
      add.disabled=row.options.length>=limits.options;
      select.replaceChildren();choices.replaceChildren();
      for(const [index,value] of row.options.slice(0,limits.options).entries()){
        const option=node('option');option.value=value;option.textContent=value;
        option.dataset.noTranslate='';select.add(option);
        const remove=button(null,'sbRemoveOption',()=>{
          row.options.splice(index,1);
          area.value=optionText(row.options);paint();changed();
          (choices.children[index] ?? choices.lastElementChild ?? area).focus();
        });
        remove.dataset.sbRemoveOption=String(index);
        const name=node('span');name.dataset.noTranslate='';name.textContent=value;
        remove.append(name,' ×');remove.title=t('删除');choices.append(remove);
      }
      if(!row.options.includes(row.value))row.value=row.options[0] ?? '';
      select.value=row.value;select.disabled=!row.options.length;
    }
    area.oninput=()=>{row.options=parseOptions(area.value);paint();changed();};
    area.onblur=()=>{area.value=optionText(row.options);};
    select.onchange=()=>{row.value=select.value;changed();};
    paint();
  }
  function meterEditor(host,row,changed){
    const step=input(host,row,'stepLimit','单轮最大变化幅度',null,changed,true);
    step.min='0.001';step.dataset.sbStep='';step.dataset.inlineField='stepLimit';
    const list=node('div',null,'sb-stages');
    const add=button('添加阶段','sbAddStage',()=>{
      const stages=row.stages ??= [];
      if(stages.length>=limits.stages)return;
      const last=stages.at(-1)?.max;
      const min=last===undefined ? row.min : Math.round((last+(Number.isInteger(last) && last+1<=row.max?1:0.001))*1000)/1000;
      stages.push({min:Math.min(min,row.max),max:row.max,label:''});paint();changed();
      list.lastElementChild.querySelector('[data-sb-stage-field="label"]').focus();
    });
    host.append(node('strong','阶段阈值规则表'),list,add);
    function paint(){
      const stages=row.stages ?? [];
      add.disabled=stages.length>=limits.stages;list.replaceChildren();
      for(const [index,stage] of stages.entries()){
        const box=node('fieldset',null,'sb-stage');
        box.dataset.sbStage=String(index);
        const number=node('legend');number.textContent=String(index+1);box.append(number);
        const range=node('div',null,'sb-inputs');box.append(range);
        for(const [key,name,limit] of [['min','下限'],['max','上限'],['label','阶段名',limits.stageLabel],['guidance','行为指引',limits.guidance]]){
          const el=input(limit?box:range,stage,key,name,limit,changed,key==='guidance');
          el.dataset.sbStageField=key;
        }
        box.append(button('删除阶段','sbRemoveStage',()=>{
          stages.splice(index,1);if(!stages.length)delete row.stages;
          paint();changed();add.focus();
        }));
        list.append(box);
      }
    }
    paint();
  }
  function attach(host,row,refresh){
    const fold=node('details',null,'sb-dynamic'), controls=node('div',null,'sb-dynamic-controls');
    const error=node('small',null,'sb-field-error');error.dataset.sbError='';error.setAttribute('role','status');
    fold.dataset.sbDynamic='';fold.open=expanded.has(row) || row.type==='enum';
    fold.ontoggle=()=>{if(fold.open)expanded.add(row);else expanded.delete(row);};
    fold.append(node('summary','动态变量更新规则'),controls);host.append(fold,error);
    const changed=()=>{report(host,row);refresh();};
    if(row.type==='enum')enumEditor(controls,row,host.querySelector('select[data-sb-field="value"],select[data-inline-field="value"]'),changed);
    const rule=input(controls,row,'rule','更新触发规则',limits.rule,changed,true);
    rule.dataset.sbRule='';rule.dataset.inlineField='rule';
    if(row.type==='meter')meterEditor(controls,row,changed);
    report(host,row);
  }

  const bookFor=(lib,card)=>root.TAStore.byId(lib.worldBooks,card?.embeddedBookId ?? card?.source?.embeddedBookId);
  const attachedTo=(card,id)=>{
    const rows=card?.stMetadata?.extensions?.regex_scripts;
    return Array.isArray(rows) && rows.find(row=>root.TAStore.sameId(row?.id,id));
  };
  function load(lib,card){
    const spec=savedSpec(card);
    if(!spec)return null;
    const bar=card.statusBar,book=bookFor(lib,card);
    const destination=bar.destination==='system_prompt' ? 'system_prompt' : 'post_history_instructions';
    return {spec,preset:null,destination,boundCardId:card.id,embedId:bar.scriptId,written:bar.written,
      rule:!!bar.written?.[destination],greeting:!!bar.written?.first_mes,
      script:!!root.TAStore.byId(lib.regexScripts,bar.scriptId),embed:!!attachedTo(card,bar.scriptId),
      world:!!book && bar.writeWorldEntry===true && root.TAStore.sameId(book.id,bar.bookId)};
  }
  const append=(original,addition,previous)=>root.TAStatusLive.updateWrittenText(original,addition,previous);
  function ownedEntry(card,book,bar){
    const store=root.TAStore;
    const owns=entry=>entry?.workSource?.statusBar===true && store.sameId(entry.workSource.characterId,card.id) &&
      store.sameId(entry.workSource.bookId,book.id);
    const linked=store.sameId(bar.bookId,book.id) && store.byId(book.entries,bar.worldEntryId);
    return owns(linked) ? linked : book.entries.find(owns);
  }
  const scriptConflict='脚本或其引用已变化，请在正则列表中检查。';
  function matches(existing,candidate){
    return candidate && Object.keys(candidate).every(key=>root.TAStore.sameValue(existing[key],candidate[key]));
  }
  async function verifyEarlierScripts(lib,card,previous,unverified){
    // An author can update only a prompt or book for several editions before
    // updating the scripts. Require an exact compiled version for this card/ID.
    const store=root.TAStore, revision=root.TAUI.editingRevision?.(), expected=structuredClone({card,previous});
    const versions=await root.TAHistory.list('characters',card.id);
    if((root.TAUI.state && root.TAUI.state.lib!==lib) || revision!==root.TAUI.editingRevision?.() ||
      !store.sameValue(store.byId(lib.characters,card.id),expected.card) ||
      (previous && !store.sameValue(store.byId(lib.regexScripts,previous.id),expected.previous)))
      throw new Error('资料库已变化，请重新打开。');
    for(const {value} of versions){
      if(!store.sameId(value?.id,card.id) || !store.sameId(value?.statusBar?.scriptId,card.statusBar?.scriptId))continue;
      const spec=savedSpec(value);
      if(!spec)continue;
      const script=builder.compileStatusBar(spec,t).regexScript;
      unverified=unverified.filter(current=>!matches(current,script));
      if(!unverified.length)return;
    }
    throw new Error(scriptConflict);
  }
  async function save(lib,card,draft,compiled){
    const store=root.TAStore, embed=!!card && draft.embed, saveScript=!card || draft.script;
    const spec=checked({...draft.spec,title:draft.spec.title.trim() ? draft.spec.title : t('当前状态'),
      tagName:builder.normalizeTagName(draft.spec.tagName)});
    if(!spec)throw new Error('请先修正状态栏中的无效字段。');
    const old=savedSpec(card), prior=old ? card.statusBar : {};
    const bound=card && store.sameId(draft.boundCardId,card.id);
    const known=prior.scriptId ?? (bound ? draft.embedId : null);
    const id=store.idKey(known)!==undefined ? known : store.uid('rx');
    const previous=saveScript && store.byId(lib.regexScripts,id);
    const attached=embed && attachedTo(card,id);
    const script={...compiled.regexScript,id:previous?.id ?? attached?.id ?? id};
    // An ID alone (or a matching title) is not proof of ownership, especially
    // after a partial restore or a manual edit in the regex workshop.
    const expected=old && builder.compileStatusBar(old,t).regexScript;
    const unknown=[previous,attached].filter(existing=>existing && !matches(existing,expected) && !matches(existing,compiled.regexScript));
    if(unknown.length){
      if(!old || !root.TAHistory.list)throw new Error(scriptConflict);
      await verifyEarlierScripts(lib,card,previous,unknown);
    }
    const next={...lib}, targets=[], draftWorks=[];
    const managed=!!card && (!!old || embed || draft.world || spec.fields.some(dynamic));
    const written={};
    if(card){
      const changed={...(embed ? root.TARegexWorkshop.embedInCard(card,script,{matchName:false}) : card),updatedAt:new Date().toISOString()};
      const destination=draft.destination==='system_prompt' ? 'system_prompt' : 'post_history_instructions';
      const last=prior.written ?? (bound ? draft.written : null);
      for(const key of ['first_mes','post_history_instructions','system_prompt']){
        if(typeof last?.[key]==='string')written[key]=last[key];
      }
      if(draft.rule){
        changed[destination]=append(card[destination],compiled.promptRule,written[destination]);
        written[destination]=compiled.promptRule;
      }
      if(draft.greeting){
        changed.first_mes=append(card.first_mes,compiled.greetingBlock,written.first_mes);
        written.first_mes=compiled.greetingBlock;
      }
      // Static, append-only edits intentionally retain the old card shape.
      if(managed){
        const book=bookFor(lib,card);
        const bar={version:1,spec,destination,writeWorldEntry:!!draft.world,written};
        if(saveScript || embed)bar.scriptId=script.id;
        else if(store.idKey(known)!==undefined)bar.scriptId=known;
        if(book){
          bar.bookId=book.id;
          const original=ownedEntry(card,book,prior);
          if(original)bar.worldEntryId=original.id;
          if(draft.world){
            const entry={...original,...compiled.worldEntry,id:original?.id ?? store.uid('entry'),
              workSource:{...original?.workSource,statusBar:true,characterId:card.id,bookId:book.id}};
            const entries=original ? book.entries.map(row=>row===original ? entry : row) : [...book.entries,entry];
            next.worldBooks=lib.worldBooks.map(row=>row===book ? {...book,entries,updatedAt:changed.updatedAt} : row);
            targets.push(['worldBooks',book]);bar.worldEntryId=entry.id;
          }
        }else if(draft.world)throw new Error('此角色卡未关联世界书。');
        changed.statusBar=bar;
      }
      next.characters=lib.characters.map(row=>row===card ? changed : row);
      targets.push(['characters',card]);
    }
    if(previous){
      next.regexScripts=lib.regexScripts.map(row=>row===previous ? {...row,...script} : row);
      targets.push(['regexScripts',previous]);
    }else if(saveScript){
      next.regexScripts=[script,...lib.regexScripts];
      if(managed)draftWorks.push(['regexScripts',script]);
    }
    const receipt=structuredClone({
      works:managed ? targets.map(([kind,before])=>({kind,before,after:store.byId(next[kind],before.id)})) : [],
      cardId:managed ? card.id : undefined,script:saveScript ? store.byId(next.regexScripts,script.id) : null,created:saveScript && !previous,
    });
    await root.TAHistory.commitWorks(next,targets,{reason:'应用状态栏前',historyRequired:!!card,recordChanges:!!card,draftWorks,
      scopes:receipt.created ? undefined : targets.map(([kind,work])=>[kind,work.id])});
    return {receipt,written,embedId:managed && (saveScript || embed) ? script.id : known};
  }
  async function undo(lib,receipt){
    const store=root.TAStore, targets=[];
    let next={...lib}, trash;
    for(const {kind,before,after} of receipt.works){
      const current=store.byId(lib[kind],before.id);
      if(!store.sameValue(current,after))throw new Error('应用后内容又有改动，请先处理后续改动，避免撤销覆盖它。');
      if(kind==='worldBooks'){
        const retained=new Set(before.entries.map(row=>store.idKey(row.id)));
        const added=current.entries.filter(row=>!retained.has(store.idKey(row.id))).map(e=>e.id);
        if(added.length){
          const refs=root.TAEntryImpact.inspect(lib,current.id,added);
          const linked=lib.characters.some(c=>!store.sameId(c.id,receipt.cardId) &&
            store.sameId(c.statusBar?.bookId ?? c.embeddedBookId ?? c.source?.embeddedBookId,current.id) &&
            added.some(id=>store.sameId(c.statusBar?.worldEntryId,id)));
          if(linked || refs.cases.length || refs.quickReplies.length)throw new Error('新增内容已有后续引用，请先解除关联再撤销。');
        }
      }
      targets.push([kind,current]);
      next[kind]=lib[kind].map(row=>row===current ? structuredClone(before) : row);
    }
    if(receipt.created){
      const ops=root.TALibraryActions, script=receipt.script;
      if(!store.sameValue(store.byId(lib.regexScripts,script.id),script) ||
        next.characters.some(c=>!store.sameId(c.id,receipt.cardId) && store.sameId(c.statusBar?.scriptId,script.id)))throw new Error(scriptConflict);
      const plan=ops.plan(next,'regexScripts',script.id);
      if(plan.refs.length)throw new Error(scriptConflict);
      const result=ops.remove(next,plan);
      next=result.library;trash={add:result.trash};
    }
    await root.TAHistory.commitWorks(next,targets,{reason:'撤销本次状态栏应用',historyRequired:!!targets.length,recordChanges:true,trash});
  }
  root.TAStatusLiveEditor={savedSpec,setType,attach,report,bookFor,load,save,undo};
})(globalThis);
