/* One local dialog for library management, field capture and reviewed writes. */
(function(root){
  'use strict';
  const core=()=>root.TAAuthoringPresets,ui=()=>root.TAUI,store=()=>root.TAStore;
  const lib=()=>ui().state.lib,t=(key,vars)=>ui().t(key,vars);
  const owner=()=>root.TALibraryDB?.identity?.() ?? null;
  const categories={narrative_law:'叙事法则',world_axiom:'世界公理',persona_pattern:'人设模式',
    style_guide:'文风指南',appearance_anchor:'外貌锚点',other:'其他'};
  const kinds={character_field:'角色卡栏位',world_entry:'世界书新条目'};
  let active,lastReceipt;
  function rememberReceipt(receipt){
    if(receipt?.kind==='authoringPresets' && receipt.owner===owner())lastReceipt=receipt;
  }
  function node(tag,content,cls){
    const element=document.createElement(tag);
    if(content!=null)element.textContent=content;
    if(cls)element.className=cls;
    return element;
  }
  function authored(tag,text,cls){
    const element=node(tag,text,cls);element.dataset.noTranslate='';return element;
  }
  function mark(element,key,value=''){
    element.setAttribute('data-preset-'+key,String(value));return element;
  }
  function button(key,action,attribute,value='',primary=false){
    const element=mark(node('button',t(key),'btn btn-small'+(primary?' btn-primary':'')),attribute,value);
    element.type='button';element.onclick=action;return element;
  }
  function group(cls,...children){
    const element=node('div',null,cls);element.append(...children);return element;
  }
  const actions=(...children)=>group('row preset-actions',...children);
  const grid=(...children)=>group('preset-grid',...children);
  function field(key,input){
    const label=node('label',null,'field');
    label.append(node('span',t(key),'field-label'),input);return label;
  }
  function check(key,input,raw=false){
    const label=node('label',null,'check');
    label.append(input,raw?authored('span',key):node('span',t(key)));return label;
  }
  function edit(key,value,rows=0){
    const control=mark(authored(rows?'textarea':'input'),key);
    if(rows)control.rows=rows;else control.type='text';
    control.value=value ?? '';return control;
  }
  const lines=s=>s.replace(/\r\n?/g,'\n');
  const exact=(control,original)=>lines(original ?? '')===control.value?original ?? '':control.value;
  const list=(control,original=[])=>lines(original.join('\n'))===control.value?original.slice():
    control.value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  function checkbox(key,checked=false,value=''){
    const control=mark(node('input'),key,value);control.type='checkbox';control.checked=checked;return control;
  }
  function select(key,choices,selected){
    const control=mark(node('select'),key);
    for(const [id,label] of Object.entries(choices))control.add(new Option(t(label),id));
    control.value=selected;return control;
  }
  function fieldPicker(value){
    return select('field',Object.fromEntries(core().fields.map(key=>[key,root.NIJANAI.CARD_FIELDS[key]])),value ?? 'system_prompt');
  }
  function workPicker(key,items,id){
    const control=mark(authored('select'),key);
    control.add(new Option(t('不选用'),''));
    const duplicates=root.TAWorkRelations.duplicateNames(items);
    for(const row of items)control.add(new Option(root.TAWorkPage.itemLabel(row,duplicates),store().idKey(row.id)));
    control.value=store().idKey(store().byId(items,id)?.id) ?? '';return control;
  }
  const cardBook=card=>card?.embeddedBookId ?? card?.source?.embeddedBookId;
  const readers=bookId=>lib().characters.filter(card=>store().sameId(cardBook(card),bookId));

  function metadata(source){
    const meta=core().entryMeta(source),host=node('details',null,'stack');
    const constant=checkbox('constant',meta.constant),enabled=checkbox('enabled',meta.enabled),selective=checkbox('selective',meta.selective);
    const pos=select('position',Object.fromEntries(root.TAFormats.POSITIONS.map(p=>[p.id,p.label])),meta.position);
    const depth=edit('depth',meta.depth),order=edit('order',meta.order),category=edit('entry-category',meta.category);
    depth.type=order.type='number';depth.min='0';
    const outlet=edit('outlet',meta.outletName),outletField=field('出口名称',outlet);
    pos.onchange=()=>{outletField.hidden=pos.value!=='outlet';};
    pos.onchange();
    if(pos.value==='outlet' && !outlet.value.trim())host.open=true;
    const keys=edit('keys',meta.keys.join('\n'),3),secondary=edit('secondary',meta.secondaryKeys.join('\n'),3);
    host.append(node('summary',t('触发与注入设置')),
      actions(check('常驻',constant),check('启用',enabled),check('选择性',selective)),
      grid(field('片段注入位置',pos),outletField,field('深度',depth),field('顺序',order),field('条目分类',category)),
      grid(field('主关键词（每行一个）',keys),field('次关键词（每行一个）',secondary)));
    return {host,read:()=>({...meta,constant:constant.checked,enabled:enabled.checked,selective:selective.checked,position:pos.value,
      ...(outlet.value || meta.outletName!==undefined?{outletName:outlet.value}:{}),
      depth:depth.valueAsNumber,order:order.valueAsNumber,keys:list(keys,meta.keys),secondaryKeys:list(secondary,meta.secondaryKeys),
      ...(category.value || meta.category!==undefined?{category:category.value}:{})})};
  }

  function open(options={}){
    if(active?.open)return active;
    return mount(options);
  }
  function renderInline(pane,options={}){
    return mount(options,pane);
  }
  function mount(options,pane){
    const identity=owner(),dialog=node(pane?'section':'dialog',null,'authoring-presets');
    if(!pane)active=dialog;
    if(lastReceipt?.owner!==identity || lastReceipt?.kind==='authoringPresets' &&
      !store().sameValue(lastReceipt.after,lib().authoringPresets))lastReceipt=null;
    let category='',query='',controller=null,busy=false;
    const title=node('h2'),status=mark(authored('p','','help'),'status'),body=node('fieldset',null,'preset-body stack');
    title.id=pane?'fragment-title':'preset-title';dialog.setAttribute('aria-labelledby',title.id);
    status.setAttribute('role','status');status.hidden=true;
    const close=button('关闭',dismiss,'close'),stop=button('停止',()=>controller?.abort(),'stop');
    stop.hidden=true;
    close.hidden=!!pane;
    dialog.append(group('preset-head',title,actions(stop,close)),status,body);
    const live=()=>{
      if(identity!==owner() || (pane?!dialog.isConnected:active!==dialog || !dialog.open))throw Error('资料库已变化，请重新打开。');
    };
    // A hidden window may defer the native close event until it is visible again.
    function dismiss(){
      controller?.abort();
      if(dialog.open)dialog.close();
      dialog.remove();
      if(active===dialog)active=null;
    }
    dialog.oncancel=event=>{
      event.preventDefault();
      if(!busy || controller)dismiss();
    };
    dialog.onclose=dismiss;
    function notice(text='',error=false){
      status.textContent=text;status.hidden=!text;status.classList.toggle('preset-warning',error);
      if(error)status.scrollIntoView({block:'nearest'});
    }
    function failure(error){notice(t(error.message || String(error)),true);}
    function page(key){
      title.textContent=t(key);body.replaceChildren();notice();dialog.scrollTop=0;
    }
    async function transaction(action,message){
      if(busy)return;
      try{
        live();busy=true;close.disabled=body.disabled=true;
        const prior=lastReceipt,receipt=await action();
        const change=receipt ?? prior;
        lastReceipt=receipt;
        if(change?.kind!=='authoringPresets'){
          if(!pane)ui().renderStage();
          options.onApplied?.(change);
        }
        if(pane){
          // This list reads the newly committed library. Rebind the live stage
          // so commitLibrary's deferred refresh won't discard its status.
          live();ui().bindWork();
        }
        category='';query='';browse();notice(t(message));
        if(pane)status.scrollIntoView({block:'nearest'});
      }catch(error){failure(error);}
      finally{busy=false;close.disabled=body.disabled=false;}
    }
    function saveForm(preset,expected,heading='存为片段'){
      page(expected?'编辑片段':heading);
      const name=edit('name',preset.name),cat=select('category',categories,preset.category);
      const target=select('kind',kinds,preset.targetKind),targetField=fieldPicker(preset.targetField);
      const scope=field('角色卡栏位',targetField),meta=metadata(preset.entryMeta);
      const names=edit('source-names',preset.sourceNames.join('\n'),2),notes=edit('notes',preset.notes,2);
      const content=edit('content',preset.content,9);
      name.maxLength=1024;content.maxLength=core().limits.content;notes.maxLength=65536;
      const toggle=()=>{scope.hidden=target.value!=='character_field';meta.host.hidden=!scope.hidden;};
      target.onchange=toggle;toggle();
      const save=button('保存片段',()=>transaction(()=>{
        const row={...preset,name:name.value.trim(),category:cat.value,targetKind:target.value,
          sourceNames:names.value===preset.sourceNames.join('\n')?preset.sourceNames.slice():
            names.value.split(/[\n,，、]/).map(s=>s.trim()).filter(Boolean),content:exact(content,preset.content)};
        if(notes.value || preset.notes!==undefined)row.notes=exact(notes,preset.notes);
        if(target.value==='world_entry'){row.entryMeta=meta.read();delete row.targetField;}
        else{row.targetField=targetField.value;delete row.entryMeta;}
        return core().save(row,expected);
      },'片段已保存。'),'save','',true);
      body.append(grid(field('片段名称',name),field('片段分类',cat),field('默认写入位置',target),scope),meta.host,
        grid(field('原角色名与昵称（每行一个）',names),field('片段备注',notes)),field('片段正文',content),
        actions(button('取消',browse,'back'),save));
      name.focus();
    }
    function discard(preset){
      page('删除片段');body.append(authored('strong',preset.name),node('p',t('确认删除这条本地片段？')),
        actions(button('取消',browse,'back'),button('确认删除片段',()=>transaction(()=>core().remove(preset),'片段已删除。'),'confirm-delete')));
    }
    function download(rows){
      try{
        live();
        const name=Array.isArray(rows)?'quilvori-authoring-presets':ui().safeName(rows.name);
        ui().downloadText(name+'.json',JSON.stringify(core().exportPackage(rows)),'application/json;charset=utf-8');
      }catch(error){failure(error);}
    }
    function chooseImport(presets){
      page('挑选要导入的片段');
      const first=presets[0],selected=presets.map(()=>true);
      const category=select('import-category',{'':'保留各自分类',...categories},
        presets.every(row=>row.category===first.category)?first.category:'');
      const target=select('import-kind',kinds,first.targetKind),targetField=fieldPicker(first.targetField);
      const scope=field('角色卡栏位',targetField),count=mark(node('span',null,'preset-meta'),'import-count');
      const outlet=edit('import-outlet',''),repair=field('为缺少出口名的已选条目补填出口名称',outlet);
      outlet.maxLength=4096;
      outlet.oninput=()=>notice();
      const needsOutlet=row=>row.entryMeta?.position==='outlet' && !row.entryMeta.outletName?.trim();
      count.setAttribute('role','status');
      target.onchange=update;
      const list=node('div',null,'preset-list preset-import-list');
      const confirm=button('导入选中项',()=>{
        if(!repair.hidden && !outlet.value.trim()){
          notice(t('缺少出口名'),true);outlet.focus();return;
        }
        return transaction(saveSelection,'已导入选中的片段。');
      },'import-confirm','',true);
      function saveSelection(){
        const rows=presets.filter((_,i)=>selected[i]).map(source=>{
          const row={...source,category:category.value || source.category,targetKind:target.value};
          if(target.value==='world_entry'){
            row.entryMeta=needsOutlet(source)?{...source.entryMeta,outletName:outlet.value.trim()}:source.entryMeta ?? core().entryMeta();
            delete row.targetField;
          }else{
            row.targetField=targetField.value;delete row.entryMeta;
          }
          return row;
        });
        return core().saveBatch(rows);
      }
      function update(){
        const checked=selected.filter(Boolean).length;
        notice();
        scope.hidden=target.value!=='character_field';
        repair.hidden=target.value!=='world_entry' || !presets.some((row,i)=>selected[i] && needsOutlet(row));
        count.textContent=t('preset.importSelection',{count:checked,total:presets.length});
        confirm.disabled=!checked;
      }
      function toggleAll(checked){
        selected.fill(checked);
        for(const box of list.querySelectorAll('[data-preset-import-row]'))box.checked=checked;
        update();
      }
      let next=0;
      function more(){
        const end=Math.min(next+24,presets.length);
        for(;next<end;next++){
          const i=next,row=presets[i],box=checkbox('import-row',selected[i],i);
          box.onchange=()=>{selected[i]=box.checked;update();};
          const article=node('article',null,'preset-item'),details=node('details');
          details.append(node('summary',t('预览正文')),mark(authored('pre',row.content),'import-preview',i));
          article.append(check(row.name,box,true),details);list.append(article);
        }
        if(next<presets.length){
          const show=button('显示更多片段',()=>{show.remove();more();},'import-more');
          list.append(show);
        }
      }
      body.append(grid(field('片段分类',category),field('默认写入位置',target),scope,repair),
        actions(button('全选',()=>toggleAll(true),'import-all'),button('取消全选',()=>toggleAll(false),'import-none'),count),
        list,actions(button('返回片段库',browse,'back'),confirm));
      more();update();category.focus();
    }
    async function upload(event){
      const opener=event.currentTarget;
      if(busy || opener.disabled)return;
      opener.disabled=true;
      try{
        const file=await ui().pickFile('.json,.txt,.md,application/json,text/plain,text/markdown',false);
        if(!file || !body.contains(opener))return;
        if(file.size>core().limits.bytes)throw Error('片段包过大，请分批导入或导出。');
        const text=await ui().readText(file);
        live();
        if(!body.contains(opener))return;
        const {kind,...result}=core().inspectImport(text,file.name,lib().authoringPresets);
        if(kind==='package')await transaction(()=>core().importPackage(result),'片段已导入，重号项已分配新编号。');
        else if(kind==='text')saveForm(result.preset,null,'新建片段');
        else chooseImport(result.presets);
      }catch(error){if(body.contains(opener))failure(error);}
      finally{opener.disabled=false;}
    }
    function item(row,builtin){
      const preset=structuredClone(row),article=mark(node('article',null,'preset-item'),'item',preset.id);
      const header=node('details'),caption=node('summary');
      caption.append(authored('strong',preset.name));
      header.append(caption);
      const type=preset.targetField?root.NIJANAI.CARD_FIELDS[preset.targetField]:kinds[preset.targetKind];
      const labels=[t(builtin?'内置骨架':'本地片段'),t(categories[preset.category]),t(type)];
      header.append(authored('pre',preset.content));
      if(preset.notes)header.append(authored('p',preset.notes));
      if(preset.sourceNames.length)header.append(authored('p',preset.sourceNames.join(' · ')));
      const tools=actions(button(options.onSelect?'选择此片段':'套用片段',()=>{
        try{
          live();
          if(!store().sameValue(preset,core().byId(lib(),preset.id)))throw Error('资料库已变化，请重新打开。');
          if(options.onSelect){options.onSelect(preset);dismiss();}
          else adaptForm(preset);
        }catch(error){failure(error);}
      },'apply',preset.id,true));
      if(builtin)tools.append(button('克隆到本地库',()=>transaction(
        ()=>core().save({...preset,...core().fresh()}),'片段已保存。'),'clone',preset.id));
      else tools.append(button('编辑',()=>saveForm(preset,preset),'edit',preset.id),
        button('删除',()=>discard(preset),'delete',preset.id));
      tools.append(button('导出 JSON',()=>download(preset),'export',preset.id));
      if(!options.onSelect)tools.append(button('送入积木缝合器',()=>{
        try{
          live();
          if(!store().sameValue(preset,core().byId(lib(),preset.id)))throw Error('资料库已变化，请重新打开。');
          if(!pane)dismiss();
          (options.onSendToStitch ?? root.TAChatPresetPanel.fromFragment)(preset);
        }catch(error){failure(error);}
      },'stitch',preset.id));
      article.append(header,node('small',labels.join(' · '),'preset-meta'),tools);
      return article;
    }
    function browse(){
      page('写卡片段库');
      const search=edit('search',query),filter=select('filter',{'':'全部',...categories},category);
      search.type='search';
      const list=node('div',null,'preset-list'),all=button('导出全部片段',()=>download(lib().authoringPresets),'export-all');
      all.disabled=!lib().authoringPresets.length;
      const tools=actions(button('新建片段',()=>saveForm({...core().fresh(),name:'',category:category || 'other',
        targetKind:options.targetKind ?? 'character_field',sourceNames:[],content:''}),'new','',true),
        button('导入文件',upload,'import'),all);
      if(lastReceipt)tools.append(button('撤销上次片段操作',()=>transaction(()=>core().undo(lastReceipt),
        lastReceipt.kind!=='authoringPresets'?'已撤销上次操作。':'片段操作已撤销。'),'undo'));
      body.append(tools,grid(field('搜索片段名称、正文或备注',search),field('片段分类',filter)),list);
      function render(){
        category=filter.value;query=search.value;list.replaceChildren();
        const needle=query.trim().toLocaleLowerCase();
        const rows=[...lib().authoringPresets,...core().builtins()].filter(p=>
          (!category || p.category===category) && (!needle || [p.name,p.content,p.notes,...p.sourceNames]
            .some(s=>s?.toLocaleLowerCase().includes(needle))));
        if(!rows.length)list.append(node('p',t('没有匹配的片段。'),'help'));
        let count=0;
        function more(){
          const next=rows.slice(count,count+24);count+=next.length;
          for(const row of next)list.append(item(row,core().isBuiltin(row.id)));
          if(count<rows.length){
            const buttonMore=button('显示更多片段',()=>{buttonMore.remove();more();},'more');
            list.append(buttonMore);
          }
        }
        more();
      }
      filter.onchange=search.oninput=render;render();
    }

    function appearance(){
      const host=node('details'),rows=[];
      host.append(node('summary',t('附上外貌参考（可选）')));
      for(const doc of lib().writingReferences || []){
        const selection=store().byId(options.writingSelections,doc.id);
        // A pinned passage is local-only. A checked source sends only those
        // passages, never the rest of the attached document.
        if(selection && (root.TAWritingReferences.isPin(selection) || selection.edition!==doc.edition ||
           !root.TAWritingReferences.matchesSelection(doc,selection.parts)))continue;
        if(doc.category!=='appearance' && !selection?.parts.length)continue;
        const parts=selection?.parts.length?selection.parts:root.TAWritingReferences.select(doc,doc.parts.map(p=>p.key));
        const box=checkbox('reference');box.value=store().idKey(doc.id);
        const details=node('details');details.append(node('summary',t('查看将发送的片段')));
        details.ontoggle=()=>{
          if(details.open && !details.querySelector('pre'))details.append(authored('pre',parts.map(p=>p.text).join('\n\n')));
        };
        host.append(check(doc.name,box,true),details);
        rows.push({doc,parts,box});
      }
      host.hidden=!rows.length;
      return {host,read:()=>rows.filter(row=>row.box.checked).map(({doc,parts})=>{
        const live=store().byId(lib().writingReferences,doc.id);
        if(!live || live.edition!==doc.edition || !root.TAWritingReferences.matchesSelection(live,parts))
          throw Error('资料库已变化，请重新打开。');
        return {name:doc.name,parts};
      })};
    }
    function adaptForm(preset){
      page('套用与跨主角改配');
      const linked=readers(options.bookId),initial=options.cardId ?? (linked.length===1?linked[0].id:undefined);
      const selected=store().byId(lib().characters,initial);
      const card=workPicker('card',lib().characters,initial),book=workPicker('book',lib().worldBooks,options.bookId ?? cardBook(selected));
      const chosenCard=()=>store().byId(lib().characters,card.value),chosenBook=()=>store().byId(lib().worldBooks,book.value);
      const kind=select('kind',kinds,options.targetKind ?? preset.targetKind);
      const targetField=fieldPicker(options.targetField ?? preset.targetField),lock=checkbox('lock');
      const write=select('write',{append:'追加到末尾',replace:'覆盖写入'},'append');
      const cardTools=grid(field('角色卡栏位',targetField),field('写入方式',write));
      const bookTools=grid(field('目标世界书',book),check('落盘后立即上只读锁',lock));
      const destination=grid(field('写入位置',kind),field('目标角色卡',card));
      const mode=select('mode',{local:'本地变量替换',ai:'语义智能改配'},'local');
      const instructions=edit('instruction','',2),referenceBook=workPicker('context-book',lib().worldBooks);
      const references=appearance(),memory=checkbox('memory');
      let profileId=options.profileId ?? '';
      const profile=root.TAProfilePicker.create({profileId,onChange:id=>{profileId=id;reset();}});
      const semantic=group('stack',grid(profile,field('附上参考世界书（可选）',referenceBook)),references.host,
        check('遵循目标新卡的创作共识记忆',memory),
        field('改配批注（可选）',instructions),node('p',t('模型将收到片段正文、目标角色卡的文本和你选择的参考资料。'),'help'));
      const names=node('div',null,'preset-map');
      const mappings=preset.sourceNames.map((from,i)=>{
        const next=mark(authored('input'),'to',i);next.type='text';next.maxLength=256;
        next.value=i?'':selected?.name ?? '';
        const label=node('label',null,'field');
        label.append(authored('span',from+' → '+t(i?'新昵称':'新主角名'),'field-label'),next);
        names.append(label);return {from,next};
      });
      const pairs=()=>mappings.map(({from,next})=>({from,to:next.value.trim()}));
      const preview=button('生成改配预览',run,'preview','',true),results=node('section',null,'stack');
      const hint=node('p',null,'help');
      let rescan;
      function reset(){
        rescan=null;
        results.replaceChildren();results.removeAttribute('data-preset-diff');
        const world=kind.value==='world_entry';
        cardTools.hidden=world;bookTools.hidden=!world;semantic.hidden=mode.value!=='ai';
        preview.textContent=t('生成改配预览');
        hint.textContent=t(mode.value==='local'?'本地替换不消耗 Token，空白映射将保留原词。':'按目标角色设定改配，确认预览后才写入。');
      }
      let bookManual=options.bookId!=null;
      function changedCard(){
        const current=chosenCard();
        if(mappings.length)mappings[0].next.value=current?.name ?? '';
        referenceBook.value='';memory.checked=false;
        if(!bookManual)book.value=store().idKey(cardBook(current)) ?? '';
        reset();
      }
      card.onchange=changedCard;
      book.onchange=()=>{bookManual=true;reset();};
      for(const control of [kind,targetField,mode,referenceBook,references.host,memory])control.onchange=reset;
      for(const {next} of mappings)next.oninput=()=>{
        if(results.querySelector('[data-preset-residues]:not([hidden])'))rescan?.();else reset();
      };
      instructions.oninput=reset;
      reset();
      body.append(authored('strong',preset.name),destination,cardTools,bookTools,field('改配方式',mode),hint,names,semantic,
        actions(button('返回片段库',browse,'back'),preview),results);
      function guard(){
        live();
        if(!store().sameValue(core().byId(lib(),preset.id),preset))throw Error('资料库已变化，请重新打开。');
      }
      async function run(){
        if(busy)return;
        const targetKind=kind.value,world=targetKind==='world_entry',ai=mode.value==='ai';
        const fieldId=world?undefined:targetField.value;
        const signal=(controller=new AbortController()).signal;
        try{
          guard();
          if(world && preset.entryMeta?.position==='outlet' && !preset.entryMeta.outletName?.trim()){
            saveForm(preset,preset);notice(t('缺少出口名'),true);return;
          }
          const target=world?chosenBook():chosenCard();
          if(!target)throw Error(world?'请先选择目标世界书。':'请先选择目标角色卡。');
          const expected=structuredClone(target),identity=structuredClone(chosenCard());
          const context=ai?structuredClone(store().byId(lib().worldBooks,referenceBook.value)):null;
          const referenceRows=ai?references.read():[];
          function current(){
            guard();
            if(kind.value!==targetKind || (!world && fieldId!==targetField.value) ||
               !store().sameValue(identity,chosenCard()) || !store().sameValue(expected,world?chosenBook():chosenCard()) ||
               (context && !store().sameValue(context,store().byId(lib().worldBooks,context.id))))throw Error('资料库已变化，请重新打开。');
            if(ai)references.read();
          }
          busy=true;body.disabled=true;stop.hidden=!ai;
          notice(ai?t('正在改配片段…'):'');
          const result=await core().adapt(preset,{mode:mode.value,targetKind,targetField:fieldId,card:identity,book:context,
            references:referenceRows,replacements:pairs(),profileId,signal,instruction:instructions.value,followMemory:ai && memory.checked});
          if(signal.aborted)return;
          current();notice();showDiff(result,expected,current);
        }catch(error){if(signal.aborted)notice();else failure(error);}
        finally{controller=null;busy=false;body.disabled=false;stop.hidden=true;}
      }
      function showDiff(initial,expected,current){
        results.replaceChildren();mark(results,'diff');
        preview.textContent=t('重新改配');
        const world=kind.value==='world_entry',warning=mark(node('div',null,'preset-warning'),'residues');
        warning.setAttribute('role','alert');
        const input=edit('adapted',initial.adaptedContent,11),name=edit('adapted-name',initial.adaptedName);
        const keys=edit('adapted-keys',initial.adaptedKeys.join('\n'),2);
        const secondary=edit('adapted-secondary',initial.adaptedSecondaryKeys.join('\n'),2);
        const original=authored('pre',preset.content);
        function highlight(){
          const old=lines(preset.content),next=input.value;
          if(old===next){original.textContent=preset.content;return;}
          // Show every changed line. Cap DOM nodes for exceptionally long works.
          const before=old.split('\n',513),after=next.split('\n',513);
          if(before.length>512){original.textContent=preset.content;return;}
          original.replaceChildren();
          before.forEach((line,index)=>{
            if(index)original.append('\n');
            original.append(line===after[index]?line:authored('mark',line));
          });
        }
        const comparison=group('preset-diff',group('stack',node('strong',t('片段原文')),original),field('改配结果（可手改）',input));
        const confirm=button('确认写入',()=>transaction(()=>{
          current();
          return core().apply(preset,read(),{targetKind:kind.value,cardId:card.value,bookId:book.value,expected,
            targetField:initial.targetField,append:write.value==='append',locked:lock.checked,replacements:pairs()});
        },'片段已写入。'),'commit','',true);
        const isLocked=!world && root.TAWorkLocks.locked(expected,initial.targetField);
        let draft=initial;
        function read(){
          return {...draft,adaptedContent:exact(input,draft.adaptedContent),adaptedName:name.value,
            adaptedKeys:list(keys,draft.adaptedKeys),adaptedSecondaryKeys:list(secondary,draft.adaptedSecondaryKeys)};
        }
        function repair(){
          try{
            current();
            const rows=pairs(),fallback=rows[0]?.to || chosenCard()?.name || '';
            if(!fallback && !rows.some(row=>row.to))throw Error('请先填写新主角名或昵称。');
            for(const {next} of mappings)if(!next.value.trim())next.value=fallback;
            draft=core().repair(preset,read(),pairs(),kind.value);
            input.value=draft.adaptedContent;name.value=draft.adaptedName;
            keys.value=draft.adaptedKeys.join('\n');secondary.value=draft.adaptedSecondaryKeys.join('\n');
            notice();checkNames();
          }catch(error){failure(error);}
        }
        function checkNames(){
          const value=read(),hits=core().scan(preset,value,kind.value,pairs());
          highlight();warning.replaceChildren();warning.hidden=!hits.length;
          confirm.disabled=isLocked || !!hits.length || !value.adaptedContent.trim() || world && !value.adaptedName.trim();
          if(!hits.length)return;
          const list=node('ul');
          for(const hit of hits){
            const [key,index]=hit.field.split('.');
            const location=t(root.NIJANAI.ENTRY_FIELDS[key])+(index===undefined?'':' #'+(Number(index)+1));
            list.append(authored('li',hit.from+' · '+location+' · '+(hit.start+1)+'–'+hit.end));
          }
          warning.append(node('strong',t('旧名残留')),node('p',t('仍有旧名，请更正后再写入。')),list,
            actions(button('局部替换为新名',repair,'replace'),button('重新改配',run,'retry')));
        }
        rescan=checkNames;
        for(const control of [input,name,keys,secondary])control.oninput=checkNames;
        results.append(warning);
        if(initial.summary)results.append(authored('p',initial.summary));
        if(initial.notes)results.append(authored('p',initial.notes,'help'));
        if(isLocked)results.append(node('p',t('此栏位已锁定，请先在角色卡中解锁。'),'preset-warning'));
        if(world)results.append(field('新条目名称',name),
          grid(field('主关键词（每行一个）',keys),field('次关键词（每行一个）',secondary)));
        else if(expected[initial.targetField]){
          const before=node('details');
          before.append(node('summary',t('查看目标栏位当前原文')),authored('pre',expected[initial.targetField]));results.append(before);
        }
        results.append(comparison,actions(confirm));checkNames();
        results.scrollIntoView({block:'start'});
      }
    }
    if(pane)pane.replaceChildren(dialog);
    else{document.body.append(dialog);dialog.showModal();}
    if(options.capture)saveForm(options.capture);
    else browse();
    return dialog;
  }
  function saveCard(card,field){
    return open({capture:core().fromCard(card,field),cardId:card.id,targetKind:'character_field',targetField:field});
  }
  function saveEntry(book,entry){
    const source=readers(book.id).map(card=>card.name).filter(Boolean);
    return open({capture:core().fromEntry(entry,source),bookId:book.id,targetKind:'world_entry'});
  }
  function mountOpen(host,options){
    const control=button('写卡片段库',()=>open(options),'library');
    control.dataset.fragmentOpen='';
    control.setAttribute('aria-haspopup','dialog');
    host.append(control);
    return control;
  }
  function mountStudioButton(host,busy){
    mountOpen(host,{}).disabled=!!busy;
  }
  function captureButton(field,capture){
    const control=button('存为片段',()=>{
      try{capture();}catch(error){ui().toast(t(error.message),{kind:'warning'});}
    },'capture');
    control.dataset.fragmentSave=field;
    control.setAttribute('aria-haspopup','dialog');
    return control;
  }
  root.TAAuthoringPresetsPanel={open,saveCard,saveEntry,rememberReceipt,renderInline,mountOpen,mountStudioButton,captureButton};
})(globalThis);
