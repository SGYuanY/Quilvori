(function(root){
  'use strict';
  const ui=()=>root.TAUI, store=()=>root.TAStore, tr=(key,values)=>ui().t(key,values);
  function node(tag,text,cls){
    const el=document.createElement(tag);
    if(text!=null)el.textContent=text;
    if(cls)el.className=cls;
    return el;
  }
  function authored(tag,text,cls){const el=node(tag,text,cls);el.dataset.noTranslate='';return el;}
  function button(text,cls='btn'){const el=node('button',text,cls);el.type='button';return el;}
  function field(title,control){
    const label=node('label',null,'field');label.append(node('span',tr(title),'field-label'),control);return label;
  }
  function linkedBook(lib,card){return store().byId(lib.worldBooks,card?.embeddedBookId ?? card?.source?.embeddedBookId);}
  const transferred=new WeakSet();
  function noteTransfer(lib,{kind,id,owners}){
    if(kind!=='worldBooks' || !owners?.length)return;
    const book=store().byId(lib.worldBooks,id);
    if(book)transferred.add(book);
  }
  function selection(s,lib){
    if(!s.pairSelection){
      const card=store().byId(lib.characters,s.cardId);
      s.pairSelection={cardId:card?.id ?? '',bookId:linkedBook(lib,card)?.id ?? '',manualBook:false,entries:null,note:''};
    }
    const p=s.pairSelection,card=store().byId(lib.characters,p.cardId);
    if(p.cardId!=='' && p.cardId!=null && !card || p.bookId!=='' && p.bookId!=null && !store().byId(lib.worldBooks,p.bookId))
      delete p.batchOff;
    p.cardId=card?.id ?? '';p.bookId??='';p.entries??=null;p.note??='';p.writeScope??=null;
    if(p.manualBook && p.bookId!=='' && !store().byId(lib.worldBooks,p.bookId))p.manualBook=false;
    if(card && !p.manualBook){
      const book=linkedBook(lib,card);
      if(book && transferred.delete(book))p.alignment='已自动对齐角色卡最新关联的世界书。';
      // Older sessions could review an independent book before this card
      // ever had a link. Preserve that valid review until an explicit change.
      const known=p.followedLink || card.embeddedBookId!=null || card.source?.embeddedBookId!=null;
      const invalid=p.bookId!=='' && !store().byId(lib.worldBooks,p.bookId);
      p.followedLink=!!book;
      if((known || invalid) && store().idKey(p.bookId)!==store().idKey(book?.id)){
        delete p.batchOff;
        Object.assign(p,{bookId:book?.id ?? '',entries:null,lockPage:{},lockSearch:'',
          alignment:book?'已自动对齐角色卡最新关联的世界书。':'角色卡已解除联书，已清除上次选书。'});
        if(p.writeScope)Object.assign(p.writeScope,{entryIds:[],allowAddEntries:false});
      }
    }
    const book=store().byId(lib.worldBooks,p.bookId);
    p.bookId=book?.id ?? '';
    if(!book)p.entries=null;
    if(p.writeScope){
      // Losing a work or entry must narrow the scope, never silently turn it off.
      const selected=new Set((Array.isArray(p.writeScope.entryIds)?p.writeScope.entryIds:[]).map(store().idKey));
      const keys=Array.isArray(p.writeScope.cardFields)?p.writeScope.cardFields:[];
      const entryIds=(book?.entries || []).filter(e=>selected.has(store().idKey(e.id))).map(e=>e.id);
      if(!Array.isArray(p.writeScope.entryIds))p.writeScope.entryIds=[];
      // Keep the mounted pager's reference while restoring canonical order and
      // the actual numeric/string form before the next review or follow-up.
      p.writeScope.entryIds.length=0;
      for(const id of entryIds)p.writeScope.entryIds.push(id);
      p.writeScope.cardFields=card?root.TAPairReview.fields.character.filter(k=>keys.includes(k)):[];
      p.writeScope.allowAddEntries=!!book && p.writeScope.allowAddEntries===true;
      p.entries=null;
    }
    return p;
  }
  function openWork(s,lib,kind,id){
    const p=selection(s,lib);
    let card,book;
    if(kind==='character'){
      card=store().byId(lib.characters,id);book=linkedBook(lib,card);
    }else{
      book=store().byId(lib.worldBooks,id);
      const readers=book ? root.TAWorkRelations.readers(lib,book.id) : [];
      card=store().byId(readers,p.cardId) || (readers.length===1?readers[0]:null);
    }
    const manual=p.manualBook && kind==='character' && store().sameId(p.cardId,card?.id);
    if(manual)book=store().byId(lib.worldBooks,p.bookId);
    const cardId=card?.id ?? '',bookId=book?.id ?? '';
    if(store().idKey(p.cardId)!==store().idKey(cardId) || store().idKey(p.bookId)!==store().idKey(bookId)){
      delete p.batchOff;
      Object.assign(p,{cardId,bookId,entries:null,writeScope:null,scopeOpen:false,note:''});
    }
    p.manualBook=kind==='book' || !!manual;p.followedLink=!p.manualBook && !!book;
    p.lockPage={};p.lockSearch='';s.mode='pair';
  }
  function workPicker(title,items,selected,attribute){
    const select=node('select');select.dataset[attribute]='';select.dataset.noTranslate='';
    select.add(new Option(tr('不选用'),''));
    const duplicates=root.TAWorkRelations.duplicateNames(items);
    for(const item of items)select.add(new Option(root.TAWorkPage.itemLabel(item,duplicates),String(item.id)));
    select.value=String(selected);
    return {select,label:field(title,select)};
  }
  function entryOptions(host,book,selected,write,busy,changed){
    const search=authored('input');search.type='search';search.dataset[write?'pairWriteSearch':'pairSearch']='';
    const pager=node('nav'),list=node('div',null,'ai-target-list');list.dataset[write?'pairWriteEntries':'pairEntries']='';
    host.append(field('按名称或正文查找',search),pager,list);
    const duplicates=root.TAWorkRelations.duplicateNames(book.entries.map(e=>({name:e.comment})));
    const {idKey,sameId}=store(),selection=new Set(selected.map(idKey));
    const show=root.TACollectionControls.mountGalleryPager(pager,{},rows=>{
      list.replaceChildren(...rows.map(entry=>{
        const label=node('label',null,'check'),check=node('input'),key=idKey(entry.id);
        check.type='checkbox';check.disabled=busy;
        check.dataset[write?'pairWriteEntry':'pairEntry']=key;check.checked=selection.has(key);
        check.onchange=()=>{
          if(check.checked){selection.add(key);selected.push(entry.id);}
          else{selection.delete(key);const index=selected.findIndex(id=>sameId(id,entry.id));if(index>=0)selected.splice(index,1);}
          changed();
        };
        label.append(check,authored('span',root.TAWorkPage.itemLabel({id:entry.id,name:entry.comment},duplicates)));return label;
      }));
    });
    search.oninput=()=>{
      const q=search.value.trim().toLowerCase();
      show(book.entries.filter(e=>[e.comment,e.content,e.id].join(' ').toLowerCase().includes(q)),true);
    };
    show(book.entries);
  }
  function writeOptions(host,p,card,book,busy,persist,refresh,update){
    if(!card && !book)return;
    const panel=node('details',null,'pair-write-scope'),scope=p.writeScope;
    panel.dataset.pairScope='';panel.open=p.scopeOpen ?? !!scope;
    panel.ontoggle=()=>{if(panel.isConnected)p.scopeOpen=panel.open;};
    const summary=node('summary');
    panel.append(summary);host.append(panel);
    function caption(){
      summary.textContent=tr('限定局部可写范围')+(scope?' · '+tr('pair.writeCount',{
        card:scope.cardFields.length,entries:scope.entryIds.length})+(scope.allowAddEntries?' · '+tr('允许新增世界书条目'):''):'');
    }
    function option(attr,key,title,checked,change){
      const line=node('label',null,'check'),box=node('input');box.type='checkbox';box.checked=checked;box.disabled=busy;
      box.dataset[attr]=key;box.onchange=()=>change(box.checked);line.append(box,node('span',title));return line;
    }
    caption();
    panel.append(node('p',tr('pair.scopeHelp'),'help'),option('pairLimit','',tr('只允许修改勾选项'),!!scope,on=>{
      p.scopeOpen=true;p.entries=null;
      p.writeScope=on?{cardFields:[],entryIds:[],allowAddEntries:false}:null;persist();refresh();
    }));
    if(!scope)return;
    const changed=()=>{caption();persist();update();};
    if(card){
      const list=node('div',null,'pair-field-options');
      for(const key of root.TAPairReview.fields.character){
        list.append(option('pairField',key,fieldLabel(key),scope.cardFields.includes(key),on=>{
          scope.cardFields=on?[...scope.cardFields,key]:scope.cardFields.filter(f=>f!==key);changed();
        }));
      }
      panel.append(node('h4',tr('允许修改的角色栏位')),list);
    }
    if(book){
      panel.append(node('h4',tr('允许修改的世界书条目')),option('pairAllowAdd','',tr('允许新增世界书条目'),scope.allowAddEntries,on=>{
        scope.allowAddEntries=on;changed();
      }));
      if(book.entries.length)entryOptions(panel,book,scope.entryIds,true,busy,changed);
    }
  }
  function controls(host,p,lib,{persist,refresh,request,onSelection,batches},busy){
    const card=store().byId(lib.characters,p.cardId),book=store().byId(lib.worldBooks,p.bookId);
    const cardPick=workPicker('pair.card',lib.characters,p.cardId,'pairCard');
    const bookPick=workPicker('pair.book',lib.worldBooks,p.bookId,'pairBook');
    cardPick.select.disabled=bookPick.select.disabled=busy;
    const changed=()=>{
      delete p.batch;delete p.batchOff;
      p.lockPage={};p.lockSearch='';p.writeScope=null;p.scopeOpen=false;
      onSelection?.(p);persist();refresh();
    };
    const pickers=node('div',null,'grid-2');pickers.append(cardPick.label,bookPick.label);host.append(pickers);
    if(p.alignment){
      const notice=node('p',tr(p.alignment),'help');notice.dataset.pairAligned='';notice.setAttribute('role','status');
      host.append(notice);delete p.alignment;persist();
    }
    if(p.manualBook && card){
      const follow=button(tr('跟随角色卡关联的世界书'),'btn btn-small');follow.dataset.pairAuto='';follow.disabled=busy;
      follow.onclick=()=>{p.manualBook=false;p.followedLink=true;p.bookId=linkedBook(lib,card)?.id ?? '';p.entries=null;changed();};host.append(follow);
    }
    root.TAWorkLocks.panel(host,card,book,p,()=>{persist();refresh();},busy);
    root.TACanonLintPanel.mountBrake(host,()=>({card:store().byId(ui().state.lib.characters,p.cardId),
      book:store().byId(ui().state.lib.worldBooks,p.bookId)}),busy);
    const updateRadar=root.TAClicheRadarPanel?.mountPair(host,p);
    const picker=root.TAProfilePicker.create({profileId:p.profileId,disabled:busy,onChange:id=>{
      p.profileId=id;persist();paintConnection();root.NIJANStudio?.paintConnection?.();budgetHint?.();
    }});
    picker.dataset.studioRequest='';host.append(picker);
    cardPick.select.onchange=()=>{
      const chosen=store().byId(lib.characters,cardPick.select.value);
      p.cardId=chosen?.id ?? '';
      if(!chosen && book)p.manualBook=true;
      if(!p.manualBook){p.bookId=linkedBook(lib,chosen)?.id ?? '';p.followedLink=p.bookId!=='';p.entries=null;}
      p.note='';changed();
    };
    bookPick.select.onchange=()=>{
      p.bookId=store().byId(lib.worldBooks,bookPick.select.value)?.id ?? '';
      p.manualBook=true;p.entries=null;p.note='';changed();
    };
    const count=node('p',null,'help');count.dataset.pairCount='';count.setAttribute('role','status');
    if(book){
      if(p.entries!==null){const ids=new Set(p.entries.map(store().idKey));p.entries=book.entries.filter(e=>ids.has(store().idKey(e.id))).map(e=>e.id);}
      const range=node('select');range.dataset.pairRange='';
      range.add(new Option(tr('pair.all'),'all'));range.add(new Option(tr('pair.selected'),'selected'));
      range.value=p.entries===null?'all':'selected';range.disabled=busy || !!p.writeScope || (!book.entries.length && p.entries===null);
      host.append(field('pair.range',range),count);
      range.onchange=()=>{p.entries=range.value==='all'?null:[];persist();refresh();};
      const readers=root.TAWorkRelations.readers(lib,book.id);
      if(readers.length>1)host.append(node('p',tr('pair.shared',{count:readers.length}),'help'));
      if(card && !store().sameId(linkedBook(lib,card)?.id,book.id))host.append(node('p',tr('pair.independent'),'help'));
    }
    const note=authored('textarea');note.dataset.pairNote='';note.value=p.note;
    note.readOnly=busy && !!p.batch;
    note.rows=2;note.placeholder=tr('pair.noteHint');note.oninput=()=>{p.note=note.value;persist();budgetHint?.();};
    const advice=button(tr('pair.advice')),revise=button(tr('pair.revise'),'btn btn-primary');
    const clarify=button(tr('先核对理解'));clarify.dataset.pairAction='clarify';
    clarify.onclick=()=>request('clarify');
    advice.dataset.pairAction='advice';revise.dataset.pairAction='revise';
    function update(){
      const total=book?.entries.length || 0,n=p.entries===null?total:p.entries.length;
      count.textContent=tr('pair.count',{count:n,total});
      clarify.disabled=advice.disabled=busy || (!card && !book) || (p.entries!==null && !n);
      const scope=p.writeScope;
      revise.disabled=advice.disabled || !!(scope && !scope.cardFields.length && !scope.entryIds.length && !scope.allowAddEntries) ||
        !!p.batch && p.batch.snapshot?.status!=='completed';
      budgetHint?.();
    }
    const updateRange=()=>{update();refreshRetries();updateRadar?.();};
    if(book && p.entries!==null)entryOptions(host,book,p.entries,false,busy,()=>{persist();updateRange();});
    writeOptions(host,p,card,book,busy,persist,refresh,updateRange);
    if(!card && !book)host.append(node('p',tr('pair.choose'),'help'));
    const actions=node('div',null,'row');
    advice.onclick=()=>request('advice');revise.onclick=()=>request('revise');
    actions.append(revise,advice,clarify);
    if(busy){const stop=button(tr('停止'));stop.dataset.pairStop='';actions.append(stop);}
    host.append(field('pair.note',note));
    const budgetHint=batches && root.TAPairBatchPanel.controls(host,p,lib,batches);
    host.append(actions);update();
  }
  function targetLabel(kind){return tr({character:'角色卡',book:'世界书',entry:'世界书条目'}[kind]);}
  function fieldLabel(name){return tr(root.NIJANAI.CARD_FIELDS[name] || root.NIJANAI.ENTRY_FIELDS[name] || name);}
  function opLabel(plan,op){
    if(op.kind==='add-entry' || op.kind==='delete-entry')return plan.result.suggestions[op.adviceIndex].title+' · '+op.label;
    const kind=op.path[0]==='characters'?'character':op.entryId==null?'book':'entry';
    const name=kind==='entry'?op.label+' (#'+op.entryId+')':op.label;
    return plan.result.suggestions[op.adviceIndex].title+' · '+targetLabel(kind)+' / '+name+' / '+fieldLabel(op.field);
  }
  function operationPreview(op){
    const badge={'set':'修改栏位','add-entry':'新增条目','delete-entry':'删除条目'}[op.kind];
    const esc=ui().esc;
    const tag='<span class="pair-op-type" data-pair-kind="'+esc(op.kind)+'">'+esc(tr(badge))+'</span>';
    if(op.kind==='set')return {tag};
    const deleted=op.kind==='delete-entry',row=deleted?op.before:op.value;
    const impact=deleted && root.TAEntryImpact.inspect(ui().state.lib,op.id,[op.entryId]);
    const warning=impact && (impact.cases.length || impact.quickReplies.length || root.TAStoryRules?.hasRule(row));
    let settings='';
    if(!deleted){
      const position=root.TAFormats.positionById(row.position).label;
      const rows=[['主关键词',row.keys.join(', ')],['次关键词',row.secondaryKeys.join(', ')],
        ['恒定启用',tr(row.constant?'是':'否')],['启用',tr(row.enabled?'是':'否')],['使用次关键词',tr(row.selective?'是':'否')],
        ['注入位置',tr(position)],['深度',row.depth],['顺序',row.order]];
      settings='<details><summary>'+esc(tr('条目触发设置'))+'</summary><dl>'+rows.map(([name,value])=>
        '<dt>'+esc(tr(name))+'</dt><dd data-no-translate>'+esc(value)+'</dd>').join('')+'</dl></details>';
    }
    return {tag,body:'<div class="pair-entry-preview"><strong data-no-translate>'+esc(row.comment)+'</strong>'+
      (deleted?'<p><b>'+esc(tr('删除理由'))+'</b> <span data-no-translate>'+esc(op.reason)+'</span></p>':'')+
      '<pre data-no-translate>'+esc(row.content)+'</pre>'+settings+(warning?'<p class="help">'+esc(tr('此条目关联了剧情规则、快捷回复或测试，采用前请核对。'))+'</p>':'')+'</div>'};
  }
  function clarifyCard(host,plan,request,persist,busy,intents=[['advice','按此只提建议'],['revise','按此拟改稿']]){
    const result=plan.result, answers=plan.answers ??= [];
    const card=node('section',null,'pair-clarify stack');
    card.dataset.pairClarify='';card.setAttribute('aria-label',tr('AI 理解确认卡'));
    card.append(node('h4',tr('AI 理解确认卡')),authored('p',result.understanding),authored('p',result.scopeNote,'help'));
    if(result.assumptions.length){
      const list=node('ul');for(const assumption of result.assumptions)list.append(authored('li',assumption));
      card.append(node('h5',tr('前提假设')),list);
    }
    result.questions.forEach((q,i)=>{
      const box=node('fieldset'),legend=authored('legend',q.question),answer=authored('input');
      answer.dataset.pairAnswer=String(i);answer.value=answers[i] ?? '';answer.disabled=busy;
      const chips=node('div',null,'row pair-chips');
      const update=()=>{answers[i]=answer.value;for(const chip of chips.children)chip.setAttribute('aria-pressed',String(chip.textContent===answer.value));persist();};
      answer.oninput=update;box.append(legend);
      if(q.hint)box.append(authored('p',q.hint,'help'));
      for(const value of q.options || []){
        const chip=button(value,'btn btn-small');chip.dataset.noTranslate='';chip.dataset.pairOption='';
        chip.setAttribute('aria-pressed',String(value===answer.value));chip.disabled=busy;
        chip.onclick=()=>{answer.value=value;update();answer.focus();};chips.append(chip);
      }
      box.append(chips,field('我的回答',answer));card.append(box);
    });
    const correction=authored('textarea');correction.rows=2;correction.dataset.pairCorrection='';
    correction.value=plan.correction ?? '';correction.disabled=busy;correction.oninput=()=>{plan.correction=correction.value;persist();};
    const actions=node('div',null,'row');
    for(const [intent,key] of intents){
      const go=button(tr(key));go.dataset.pairConfirm=intent;go.disabled=busy;
      go.onclick=()=>request(intent,plan,null,{clarifications:root.TAPairReview.confirm(result,answers,correction.value)});
      actions.append(go);
    }
    card.append(field('补充或纠正 AI 的理解',correction),actions);host.append(card);
  }
  function followup(host,plan,request,persist,busy){
    const note=authored('textarea');note.rows=2;note.dataset.pairFollowup='';note.value=plan.followUpNote ?? '';
    const go=button(tr('按新意见微调'));go.dataset.pairRefine='';
    const update=()=>{go.disabled=busy || !note.value.trim();};note.disabled=busy;
    note.oninput=()=>{plan.followUpNote=note.value;update();persist();};update();
    go.onclick=()=>request(plan.pair.intent,plan,null,{followUpInstruction:note.value.trim()});
    host.append(field('不满意？继续微调这份方案',note),go);
  }
  const retryTargets=new WeakMap();
  function paintConnection(disabled){
    for(const picker of document.querySelectorAll('[data-pair-retry-model],[data-pair-rewrite-model]')){
      const target=retryTargets.get(picker);
      if(target)root.TAProfilePicker.refresh(picker,target(),disabled);
    }
  }
  function iteration(article,plan,index,request,persist,busy,p){
    const actions=node('div',null,'row draft-actions'),lock=button('','btn btn-small');
    const rewrite=button(tr('只重改这条'),'btn btn-small'),box=node('div');
    const note=authored('textarea'),send=button(tr('重拟这条建议'),'btn btn-primary');
    const ops=plan.operations.filter(op=>op.adviceIndex===index);
    article.dataset.pairIndex=lock.dataset.pairLock=rewrite.dataset.pairRewrite=String(index);
    note.dataset.pairRewriteNote=send.dataset.pairRewriteSend=String(index);
    lock.disabled=note.disabled=send.disabled=busy;
    note.rows=2;note.value=plan.rewriteNotes?.[index] ?? '';
    note.oninput=()=>{(plan.rewriteNotes ??= {})[index]=note.value;persist();};
    let profileId,picker;
    send.onclick=()=>request(plan.pair.intent,plan,null,{rewriteIndex:index,followUpInstruction:note.value.trim(),profileId});
    const show=open=>{
      rewrite.setAttribute('aria-expanded',String(open));box.hidden=!open;
      if(open){
        if(!picker){
          profileId=p?.profileId ?? '';
          picker=root.TAProfilePicker.create({profileId,disabled:busy,onChange:id=>{profileId=id;}});
          picker.dataset.pairRewriteModel=String(index);
          retryTargets.set(picker,()=>profileId);
          send.before(picker);
        }else root.TAProfilePicker.refresh(picker,profileId,busy);
        note.focus();
      }
    };
    const update=()=>{
      const locked=plan.lockedAdvice?.includes(index) ?? false;
      lock.setAttribute('aria-pressed',String(locked));lock.textContent=tr(locked?'解锁这条建议':'锁定保留');
      rewrite.disabled=busy || locked || (ops.length>0 && ops.every(op=>op.applied));
      if(rewrite.disabled)show(false);
    };
    lock.onclick=()=>{
      const locks=new Set(plan.lockedAdvice);
      if(locks.has(index))locks.delete(index);else locks.add(index);
      plan.lockedAdvice=[...locks];plan.pair.revision=store().uid('review');
      update();persist();refreshRetries();
    };
    rewrite.onclick=()=>show(box.hidden);
    actions.append(lock,rewrite);box.append(field('这条建议的修改要求（可留空）',note),send);
    article.append(actions,box);show(false);update();
  }
  function rawReply(details,result,kind){
    if(!result?.recordId || !result.rawReply || typeof result.rawReply!=='string')return false;
    const raw=button(tr('查看完整原始回复（系统消息中心）'),'btn btn-small');
    raw.dataset[kind+'Raw']='';
    raw.onclick=()=>root.TASystemMessagePanel.open({taskId:result.recordId,output:result.rawReply});
    const actions=node('div',null,'row draft-actions');
    actions.append(raw);details.append(actions);
    return true;
  }
  function retryButton(row,label,kind,number,busy,send){
    const go=button(tr(label),'btn btn-small');
    go.dataset[kind+'RetryOmitted']=String(number);
    go.disabled=busy;
    go.onclick=async()=>{
      if(go.disabled)return;
      go.disabled=true;
      try{await send();}
      catch(error){ui().toast(tr(error.message),{kind:'warning'});}
      finally{go.disabled=busy;}
    };
    row.append(go);
  }
  function editOmissions(host,plan,{book,disabled,retry}){
    if(!plan.omitted?.length)return;
    const details=node('details'),list=node('ul',null,'work-outcomes');
    details.dataset.editOmitted='';
    details.append(node('summary',tr('pair.editOmitted',{count:plan.omitted.length})));
    rawReply(details,plan.result,'edit');
    for(const [index,item] of plan.omitted.entries()){
      const {target,id,field,reason=''}=item,row=node('li'),number=index+1;
      const owner=target==='character'?store().byId(ui().state.lib.characters,id):store().byId(book?.entries,id);
      const label=target==='character'||target==='entry'?targetLabel(target):target;
      const dictionary=target==='character'?root.NIJANAI.CARD_FIELDS:root.NIJANAI.ENTRY_FIELDS;
      const known=Object.hasOwn(dictionary,field);
      row.dataset.editOmission=String(number);
      row.append(authored('strong',[label,item.name ?? owner?.name ?? owner?.comment,
        store().idKey(id)!==undefined?'#'+id:'',known?fieldLabel(field):field].filter(Boolean).join(' · ') || '#'+number));
      const message=known && reason===dictionary[field]+'的格式不正确。' ? tr('work.invalidField',{field:fieldLabel(field)}) :
        String(reason).startsWith('模型返回了不支持的字段：') ? tr('模型返回了不支持的栏位。') : tr(reason);
      row.append(node('p',message,'help'));
      if(retry && known){
        try{
          root.NIJANAI.retryEditOmission(ui().state.lib,plan,item);
          retryButton(row,'只补写这一项','edit',number,disabled,()=>retry(item));
        }catch(error){
          if(error.message!=='pair.outside' && error.message!==reason)row.append(node('small',tr(error.message),'help'));
        }
      }
      list.append(row);
    }
    details.append(list);
    const request=host.querySelector('.ai-plan-request');
    if(request)request.after(details);else host.append(details);
  }
  // Scope checkboxes and suggestion locks update in place, without a Studio repaint.
  const retryPanels=new WeakMap(),retryDrafts=new WeakMap();
  function refreshRetries(){
    for(const panel of document.querySelectorAll('[data-pair-omitted]'))retryPanels.get(panel)?.();
  }
  function omissions(host,plan,request,busy,p){
    const result=plan.result ?? plan;
    if(!result.omitted?.length)return;
    const details=node('details'),list=node('ul',null,'work-outcomes');
    details.dataset.pairOmitted='';
    details.append(node('summary',tr('pair.omitted',{count:result.omitted.length})),
      node('p',tr('以下建议仅供参考，不会写入作品。'),'help'));
    if(!rawReply(details,result,'pair'))details.append(node('p',tr('这份旧审稿记录未保存原始回复。'),'help'));
    const core=root.TAPairReview,candidates=[];
    const byNumber=new Map((result.omittedDetails || []).map(item=>[item.number+':'+item.reason,item]));
    for(const issue of result.omitted){
      const item=byNumber.get(issue.number+':'+issue.reason),row=node('li'),heading=node('span','#'+issue.number);
      row.dataset.pairOmission=String(issue.number);
      if(item?.title){
        const title=authored('strong',item.title);title.dataset.pairOmittedTitle='';
        heading.append(' · ',title);
      }
      if(item?.targetSummary?.length){
        const targets=item.targetSummary.map(({target,id,field})=>
          targetLabel(target)+(target==='entry'?' #'+id:'')+' / '+(field==='entries'?tr('新增条目'):fieldLabel(field)));
        heading.append(authored('small',' · '+targets.join(' · '),'help'));
      }
      const reason=node('p',tr(issue.reason),'help');reason.dataset.pairOmittedReason='';
      row.append(heading,reason);
      if(item?.failedDetail){
        const location=authored('small',item.failedDetail,'help');location.dataset.pairFailedDetail='';
        row.append(location);
      }
      if(item?.advice){
        const advice=authored('blockquote',item.advice,'ai-model-thought help');
        advice.dataset.pairOmittedAdvice='';row.append(advice);
      }
      if(item?.retry && p && request)candidates.push({row,item});
      list.append(row);
    }
    details.append(list);host.append(details);
    if(!candidates.length)return;
    const refresh=()=>{
      const lib=ui().state.lib;
      for(const el of details.querySelectorAll('[data-pair-retry-omitted],[data-pair-retry-options]'))el.remove();
      let input;
      try{
        input=core.manuscripts(store().byId(lib.characters,p.cardId),store().byId(lib.worldBooks,p.bookId),
          p.entries,true,p.writeScope);
      }catch{return;} // A missing selection invalidates retry, but keeps the diagnostic visible.
      for(const {row,item} of candidates){
        try{core.retryOmitted(plan,item,'',input);}
        catch{continue;} // Already applied, locked or outside this selection.
        // Follow-ups reuse the plan and omission numbers, but replace the detail objects.
        let draft=retryDrafts.get(item);
        if(!draft){draft={note:'',profileId:undefined,open:false};retryDrafts.set(item,draft);}
        let picker;
        const note=authored('textarea');
        note.rows=2;note.disabled=busy;note.dataset.pairRetryNote=String(item.number);
        note.value=draft.note;
        note.oninput=()=>{draft.note=note.value;};
        // Only untouched omissions inherit the live panel choice. An explicit
        // empty ID follows the global connection, even if the panel changes.
        const target=()=>draft.profileId ?? p.profileId ?? '';
        const send=async()=>{
          const profileId=target();
          if(picker)root.TAProfilePicker.refresh(picker,profileId,busy);
          if(profileId && !root.NIJANModel.listProfiles().some(row=>row.id===profileId))
            throw Error('本次选择的模型配置已不存在，请重新选择。');
          const opts={retryOmitted:item,profileId};
          if(note.value.trim())opts.followUpInstruction=note.value.trim();
          await request(plan.pair.intent,plan,null,opts);
          if(!plan.result?.omittedDetails?.includes(item))retryDrafts.delete(item);
        };
        retryButton(row,'只重拟这条','pair',item.number,busy,send);
        const extra=node('details',null,'stack');
        extra.dataset.pairRetryOptions=String(item.number);
        extra.append(node('summary',tr('调整模型或补充说明')));
        const sendCustom=button(tr('按以上设置重拟'),'btn btn-small btn-primary');
        sendCustom.dataset.pairRetrySend=String(item.number);sendCustom.disabled=busy;
        sendCustom.onclick=async()=>{
          if(sendCustom.disabled)return;
          sendCustom.disabled=true;
          try{await send();}
          catch(error){ui().toast(tr(error.message),{kind:'warning'});}
          finally{sendCustom.disabled=busy;}
        };
        extra.append(field('这条建议的修改要求（可留空）',note),sendCustom);
        const mountPicker=()=>{
          if(!root.TAProfilePicker?.create)return;
          if(!picker){
            picker=root.TAProfilePicker.create({profileId:target(),disabled:busy,onChange:id=>{draft.profileId=id;}});
            picker.dataset.pairRetryModel=String(item.number);
            retryTargets.set(picker,target);
            sendCustom.before(picker);
          }else root.TAProfilePicker.refresh(picker,target(),busy);
        };
        extra.ontoggle=()=>{
          draft.open=extra.open;
          if(extra.open)mountPicker();
        };
        if(draft.open){extra.open=true;mountPicker();}
        row.append(extra);
      }
    };
    retryPanels.set(details,refresh);refresh();
  }
  function report(host,plan,request,persist,busy,p){
    const {pair,result}=plan,lib=ui().state.lib,book=store().byId(lib.worldBooks,pair.bookId);
    host.append(authored('p',[pair.cardName,pair.bookName].filter(Boolean).join(' × '),'pair-works'));
    if(book)host.append(node('small',tr('pair.read',{count:pair.count,total:pair.total}),'help'));
    if('summary' in result)host.append(authored('p',result.summary));
    if(pair.intent==='clarify'){clarifyCard(host,plan,request,persist,busy);return;}
    if(result.scopeSkipped?.length){
      const notice=node('section',null,'qv-lock-alert'),list=node('ul');
      notice.dataset.pairScopeSkipped='';notice.setAttribute('role','status');
      notice.append(node('strong',tr('pair.outsideWriteScope')),list);
      for(const hit of result.scopeSkipped){
        const name=hit.target==='entry'?(store().byId(book?.entries,hit.id)?.comment || '')+' (#'+hit.id+')':
          hit.target==='book'?pair.bookName:pair.cardName;
        list.append(authored('li',name+' · '+(hit.action==='add-entry'?tr('新增条目'):
          hit.action==='delete-entry'?tr('删除条目'):fieldLabel(hit.field))));
      }
      host.prepend(notice);
    }
    root.TAWorkLocks.skipped(host,plan,{card:store().byId(lib.characters,pair.cardId),book,disabled:busy,
      canRetry:hit=>root.TAPairReview.sameWriteScope(pair.writeScope,p?.writeScope,plan) &&
        root.TAPairReview.writable(p?.writeScope,hit) && (hit.target==='character'?store().sameId(hit.id,pair.cardId):
        !p?.entries || p.entries.some(id=>store().sameId(id,hit.id))),
      retry:hit=>request('revise',plan,null,{unlocked:hit})});
    omissions(host,plan,request,busy,p);
    const checks=[];
    result.suggestions.forEach((item,index)=>{
      const article=node('article',null,'pair-advice');
      if(pair.intent==='advice'){
        const label=node('label',null,'check'),check=node('input');check.type='checkbox';check.checked=plan.pickedAdvice?.includes(index) ?? true;
        check.dataset.pairAdvice=String(index);checks.push(check);label.append(check,authored('strong',item.title));article.append(label);
      }else article.append(authored('h4',item.title));
      article.append(authored('p',item.advice));
      const citations=node('details');citations.append(node('summary',tr('pair.sources')));
      for(const source of item.sources){
        const target={kind:source.target,id:source.id,field:source.field};if(target.kind==='entry')target.parentId=pair.bookId;
        const name=target.kind==='character'?pair.cardName:target.kind==='book'?pair.bookName:store().byId(book?.entries,source.id)?.comment || String(source.id);
        const link=authored('a',targetLabel(source.target)+' / '+name+(source.target==='entry'?' (#'+source.id+')':'')+' / '+fieldLabel(source.field));
        link.href=root.TASearch.href(target);citations.append(link,authored('blockquote',source.quote || tr('pair.blank')));
      }
      article.append(citations);iteration(article,plan,index,request,persist,busy,p);host.append(article);
    });
    if(checks.length){
      const go=button(tr('pair.follow'));go.dataset.pairFollow='';
      const selected=()=>checks.filter(check=>check.checked).map(check=>Number(check.dataset.pairAdvice));
      go.disabled=busy || !selected().length;
      for(const c of checks)c.onchange=()=>{plan.pickedAdvice=selected();go.disabled=busy || !plan.pickedAdvice.length;persist();};
      const actions=node('div',null,'row draft-actions');
      go.onclick=()=>request('revise',plan,selected());actions.append(go);host.append(actions);
    }
  }
  root.TAPairReviewPanel={selection,openWork,noteTransfer,controls,paintConnection,report,followup,opLabel,operationPreview,clarifyCard,editOmissions};
})(globalThis);
