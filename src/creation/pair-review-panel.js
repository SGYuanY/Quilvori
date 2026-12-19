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
        Object.assign(p,{bookId:book?.id ?? '',entries:null,lockPage:{},lockSearch:'',
          alignment:book?'已自动对齐角色卡最新关联的世界书。':'角色卡已解除联书，已清除上次选书。'});
      }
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
    if(!store().sameId(p.cardId,cardId) || !store().sameId(p.bookId,bookId))Object.assign(p,{cardId,bookId,entries:null,note:''});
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
  function controls(host,p,lib,{persist,refresh,request},busy){
    const card=store().byId(lib.characters,p.cardId),book=store().byId(lib.worldBooks,p.bookId);
    const cardPick=workPicker('pair.card',lib.characters,p.cardId,'pairCard');
    const bookPick=workPicker('pair.book',lib.worldBooks,p.bookId,'pairBook');
    const pickers=node('div',null,'grid-2');pickers.append(cardPick.label,bookPick.label);host.append(pickers);
    if(p.alignment){
      const notice=node('p',tr(p.alignment),'help');notice.dataset.pairAligned='';notice.setAttribute('role','status');
      host.append(notice);delete p.alignment;persist();
    }
    if(p.manualBook && card){
      const follow=button(tr('跟随角色卡关联的世界书'),'btn btn-small');follow.dataset.pairAuto='';follow.disabled=busy;
      follow.onclick=()=>{p.manualBook=false;p.followedLink=true;persist();refresh();};host.append(follow);
    }
    const picker=root.TAProfilePicker.create({profileId:p.profileId,disabled:busy,onChange:id=>{
      p.profileId=id;persist();root.NIJANStudio.paintConnection();
    }});
    picker.dataset.studioRequest='';host.append(picker);
    const presets=button(tr('规则与人设预设库'),'btn btn-small');
    presets.dataset.openPresets='';presets.disabled=busy;presets.setAttribute('aria-haspopup','dialog');
    presets.onclick=()=>root.TAAuthoringPresetsPanel.open({cardId:card?.id,bookId:book?.id,profileId:p.profileId});
    host.append(presets);
    root.TAWorkLocks.panel(host,card,book,p,()=>{persist();refresh();},busy);
    cardPick.select.onchange=()=>{
      const chosen=store().byId(lib.characters,cardPick.select.value);
      p.cardId=chosen?.id ?? '';
      if(!p.manualBook){p.bookId=linkedBook(lib,chosen)?.id ?? '';p.followedLink=p.bookId!=='';p.entries=null;}
      p.note='';p.lockPage={};p.lockSearch='';persist();refresh();
    };
    bookPick.select.onchange=()=>{
      p.bookId=store().byId(lib.worldBooks,bookPick.select.value)?.id ?? '';
      p.manualBook=true;p.entries=null;p.note='';p.lockPage={};p.lockSearch='';persist();refresh();
    };
    const count=node('p',null,'help');count.dataset.pairCount='';count.setAttribute('role','status');
    if(book){
      if(p.entries!==null){const ids=new Set(book.entries.map(e=>String(e.id)));p.entries=p.entries.filter(id=>ids.has(String(id)));}
      const range=node('select');range.dataset.pairRange='';
      range.add(new Option(tr('pair.all'),'all'));range.add(new Option(tr('pair.selected'),'selected'));
      range.value=p.entries===null?'all':'selected';range.disabled=!book.entries.length && p.entries===null;
      host.append(field('pair.range',range),count);
      range.onchange=()=>{p.entries=range.value==='all'?null:[];persist();refresh();};
      const readers=root.TAWorkRelations.readers(lib,book.id);
      if(readers.length>1)host.append(node('p',tr('pair.shared',{count:readers.length}),'help'));
      if(card && !store().sameId(linkedBook(lib,card)?.id,book.id))host.append(node('p',tr('pair.independent'),'help'));
    }
    const note=authored('textarea');note.dataset.pairNote='';note.value=p.note;
    note.rows=2;note.placeholder=tr('pair.noteHint');note.oninput=()=>{p.note=note.value;persist();};
    const advice=button(tr('pair.advice')),revise=button(tr('pair.revise'),'btn btn-primary');
    const clarify=button(tr('先核对理解'));clarify.dataset.pairAction='clarify';
    clarify.onclick=()=>request('clarify');
    advice.dataset.pairAction='advice';revise.dataset.pairAction='revise';
    function update(){
      const total=book?.entries.length || 0,n=p.entries===null?total:p.entries.length;
      count.textContent=tr('pair.count',{count:n,total});
      clarify.disabled=advice.disabled=revise.disabled=busy || !card || !book || (p.entries!==null && !n);
    }
    if(book && p.entries!==null){
      const search=node('input');search.type='search';search.dataset.pairSearch='';
      const pager=node('nav'),list=node('div',null,'ai-target-list');list.dataset.pairEntries='';
      host.append(field('按名称或正文查找',search),pager,list);
      const duplicates=root.TAWorkRelations.duplicateNames(book.entries.map(e=>({name:e.comment})));
      const selection=new Set(p.entries.map(String)),show=root.TACollectionControls.mountGalleryPager(pager,{},rows=>{
        list.replaceChildren(...rows.map(entry=>{
          const label=node('label',null,'check'),check=node('input');check.type='checkbox';
          check.dataset.pairEntry=String(entry.id);check.checked=selection.has(String(entry.id));
          check.onchange=()=>{if(check.checked){selection.add(String(entry.id));p.entries.push(entry.id);}
            else{selection.delete(String(entry.id));p.entries=p.entries.filter(id=>!store().sameId(id,entry.id));}
            persist();update();};
          label.append(check,authored('span',root.TAWorkPage.itemLabel({id:entry.id,name:entry.comment},duplicates)));return label;
        }));
      });
      search.oninput=()=>{const q=search.value.trim().toLowerCase();show(book.entries.filter(e=>(String(e.comment||'')+' '+String(e.content||'')).toLowerCase().includes(q)),true);};
      show(book.entries);
    }
    if(!card || !book)host.append(node('p',tr('pair.choose'),'help'));
    const actions=node('div',null,'row');
    advice.onclick=()=>request('advice');revise.onclick=()=>request('revise');
    actions.append(clarify,advice,revise);
    if(busy){const stop=button(tr('停止'));stop.dataset.pairStop='';actions.append(stop);}
    host.append(field('pair.note',note),actions);update();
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
  function iteration(article,plan,index,request,persist,busy){
    const actions=node('div',null,'row draft-actions'),lock=button('','btn btn-small');
    const rewrite=button(tr('只重改这条'),'btn btn-small'),box=node('div');
    const note=authored('textarea'),send=button(tr('重拟这条建议'),'btn btn-primary');
    const ops=plan.operations.filter(op=>op.adviceIndex===index);
    article.dataset.pairIndex=lock.dataset.pairLock=rewrite.dataset.pairRewrite=String(index);
    note.dataset.pairRewriteNote=send.dataset.pairRewriteSend=String(index);
    lock.disabled=note.disabled=send.disabled=busy;
    note.rows=2;note.value=plan.rewriteNotes?.[index] ?? '';
    note.oninput=()=>{(plan.rewriteNotes ??= {})[index]=note.value;persist();};
    send.onclick=()=>request(plan.pair.intent,plan,null,{rewriteIndex:index,followUpInstruction:note.value.trim()});
    const show=open=>{
      rewrite.setAttribute('aria-expanded',String(open));box.hidden=!open;
      if(open)note.focus();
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
      update();persist();
    };
    rewrite.onclick=()=>show(box.hidden);
    actions.append(lock,rewrite);box.append(field('这条建议的修改要求（可留空）',note),send);
    article.append(actions,box);show(false);update();
  }
  function omissions(host,result){
    if(!result.omitted?.length)return;
    const details=node('details'),list=node('ul',null,'work-outcomes');
    details.dataset.pairOmitted='';
    details.append(node('summary',tr('pair.omitted',{count:result.omitted.length})),
      node('p',tr('以下建议仅供参考，不会写入作品。'),'help'));
    if(result.recordId && typeof result.rawReply==='string' && result.rawReply){
      const raw=button(tr('查看完整原始回复（系统消息中心）'),'btn btn-small');
      raw.dataset.pairRaw='';
      raw.onclick=()=>root.TASystemMessagePanel.open({taskId:result.recordId,output:result.rawReply});
      const actions=node('div',null,'row draft-actions');
      actions.append(raw);details.append(actions);
    }else details.append(node('p',tr('这份旧审稿记录未保存原始回复。'),'help'));
    const byNumber=new Map((result.omittedDetails || []).map(item=>[item.number,item]));
    for(const issue of result.omitted){
      const item=byNumber.get(issue.number),row=node('li'),heading=node('span','#'+issue.number);
      row.dataset.pairOmission=String(issue.number);
      if(item?.title){
        const title=authored('strong',item.title);title.dataset.pairOmittedTitle='';
        heading.append(' · ',title);
      }
      if(item?.targetSummary?.length){
        const targets=item.targetSummary.map(({target,id,field})=>
          targetLabel(target)+(target==='entry'?' #'+id:'')+' / '+fieldLabel(field));
        heading.append(authored('small',' · '+targets.join(' · '),'help'));
      }
      const reason=node('p',tr(issue.reason),'help');reason.dataset.pairOmittedReason='';
      row.append(heading,reason);
      if(item?.advice){
        const advice=authored('blockquote',item.advice,'ai-model-thought help');
        advice.dataset.pairOmittedAdvice='';row.append(advice);
      }
      list.append(row);
    }
    details.append(list);host.append(details);
  }
  function report(host,plan,request,persist,busy){
    const {pair,result}=plan,lib=ui().state.lib,book=store().byId(lib.worldBooks,pair.bookId);
    host.append(authored('p',pair.cardName+' × '+pair.bookName,'pair-works'),node('small',tr('pair.read',{count:pair.count,total:pair.total}),'help'),...('summary' in result?[authored('p',result.summary)]:[]));
    if(pair.intent==='clarify'){clarifyCard(host,plan,request,persist,busy);return;}
    root.TAWorkLocks.skipped(host,plan,{card:store().byId(lib.characters,pair.cardId),book,disabled:busy,
      retry:hit=>request('revise',plan,null,{unlocked:hit})});
    omissions(host,result);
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
      article.append(citations);iteration(article,plan,index,request,persist,busy);host.append(article);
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
  root.TAPairReviewPanel={selection,openWork,noteTransfer,controls,report,followup,opLabel,operationPreview,clarifyCard};
})(globalThis);
