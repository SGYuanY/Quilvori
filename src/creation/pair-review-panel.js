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
  function selection(s,lib){
    if(!s.pairSelection){
      const card=store().byId(lib.characters,s.cardId);
      s.pairSelection={cardId:card?.id ?? '',bookId:linkedBook(lib,card)?.id ?? '',manualBook:false,entries:null,note:''};
    }
    return s.pairSelection;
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
    const cardId=card?.id ?? '',bookId=book?.id ?? '';
    if(p.cardId!==cardId || p.bookId!==bookId)Object.assign(p,{cardId,bookId,entries:null,note:''});
    p.manualBook=kind==='book';s.mode='pair';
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
    cardPick.select.onchange=()=>{
      const chosen=store().byId(lib.characters,cardPick.select.value);
      p.cardId=chosen?.id ?? '';
      if(!p.manualBook){p.bookId=linkedBook(lib,chosen)?.id ?? '';p.entries=null;}
      p.note='';persist();refresh();
    };
    bookPick.select.onchange=()=>{
      p.bookId=store().byId(lib.worldBooks,bookPick.select.value)?.id ?? '';
      p.manualBook=true;p.entries=null;p.note='';persist();refresh();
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
      if(card && linkedBook(lib,card)?.id!==book.id)host.append(node('p',tr('pair.independent'),'help'));
    }
    const note=node('textarea');note.dataset.pairNote='';note.value=p.note;
    note.rows=2;note.placeholder=tr('pair.noteHint');note.oninput=()=>{p.note=note.value;persist();};
    const advice=button(tr('pair.advice')),revise=button(tr('pair.revise'),'btn btn-primary');
    advice.dataset.pairAction='advice';revise.dataset.pairAction='revise';
    function update(){
      const total=book?.entries.length || 0,n=p.entries===null?total:p.entries.length;
      count.textContent=tr('pair.count',{count:n,total});
      advice.disabled=revise.disabled=busy || !card || !book || (p.entries!==null && !n);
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
    actions.append(advice,revise);
    if(busy){const stop=button(tr('停止'));stop.dataset.pairStop='';actions.append(stop);}
    host.append(field('pair.note',note),actions);update();
  }
  function targetLabel(kind){return tr({character:'角色卡',book:'世界书',entry:'世界书条目'}[kind]);}
  function fieldLabel(name){return tr(root.NIJANAI.CARD_FIELDS[name] || root.NIJANAI.ENTRY_FIELDS[name] || name);}
  function opLabel(plan,op){
    const kind=op.path[0]==='characters'?'character':op.entryId==null?'book':'entry';
    const name=kind==='entry'?op.label+' (#'+op.entryId+')':op.label;
    return plan.result.suggestions[op.adviceIndex].title+' · '+targetLabel(kind)+' / '+name+' / '+fieldLabel(op.field);
  }
  function report(host,plan,request,persist,busy){
    const {pair,result}=plan,lib=ui().state.lib,book=store().byId(lib.worldBooks,pair.bookId);
    host.append(authored('p',pair.cardName+' × '+pair.bookName,'pair-works'),node('small',tr('pair.read',{count:pair.count,total:pair.total}),'help'),authored('p',result.summary));
    if(result.omitted?.length){
      const details=node('details'),list=node('ul');
      details.dataset.pairOmitted='';
      details.append(node('summary',tr('pair.omitted',{count:result.omitted.length})),list);
      for(const issue of result.omitted)list.append(node('li','#'+issue.number+' · '+tr(issue.reason)));
      host.append(details);
    }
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
      article.append(citations);host.append(article);
    });
    if(checks.length){
      const go=button(tr('pair.follow'));go.dataset.pairFollow='';
      const selected=()=>checks.filter(check=>check.checked).map(check=>Number(check.dataset.pairAdvice));
      go.disabled=busy || !selected().length;
      for(const c of checks)c.onchange=()=>{plan.pickedAdvice=selected();go.disabled=busy || !plan.pickedAdvice.length;persist();};
      go.onclick=()=>request('revise',plan,selected());host.append(go);
    }
  }
  root.TAPairReviewPanel={selection,openWork,controls,report,opLabel};
})(globalThis);
