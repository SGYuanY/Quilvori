(function(root){
  'use strict';
  const transient=new WeakMap(), pageSize=28;
  const ui=()=>root.TAUI, tr=(key,vars)=>ui().t(key,vars), core=()=>root.TAWritingReferences;
  const same=(a,b)=>root.TAStore.sameId(a,b);
  const categories={appearance:'外貌档案',personality:'性格底稿',style:'文风规范',world:'世界观铁律',other:'其他'};
  function categoryPicker(value,all=false){
    const select=el('select');
    select.add(new Option(tr(all?'全部':'未分类'),''));
    for(const [key,label] of Object.entries(categories))select.add(new Option(tr(label),key));
    select.value=core().categoryOf(value) || '';
    return select;
  }
  function el(tag,content,cls){
    const node=document.createElement(tag);
    if(content!=null)node.textContent=content;
    if(cls)node.className=cls;
    return node;
  }
  function authored(tag,text){const node=el(tag,text);node.dataset.noTranslate='';return node;}
  function btn(key,action,primary=false){
    const node=el('button',tr(key),'btn btn-small'+(primary?' btn-primary':''));
    node.type='button';node.onclick=action;return node;
  }
  function field(key,control){
    const label=el('label',null,'field');label.append(el('span',tr(key),'field-label'),control);return label;
  }
  const priorities={normal:'普通参考',anchor:'硬锚点',verbatim:'原文直插','verbatim-patch':'原文直插 · 局部校准'};
  function pinPreview(container,row){
    container.replaceChildren();
    if(!row.parts.length)return;
    try{
      const text=core().pinText(row),hits=core().scanOldNames(text,row.replacements,100);
      const preview=el('details',null,'writing-file-preview'),body=authored('pre','');
      preview.append(el('summary',tr(row.patchedText===undefined?'换名后原文':'已确认的直插定稿')),body);
      let at=0;
      for(const {start,end} of hits){
        if(start<at)continue;
        body.append(text.slice(at,start),authored('mark',text.slice(start,end)));at=end;
      }
      body.append(text.slice(at));
      if(hits.length){
        const warning=el('p',tr('仍有旧名，请核对高亮处。'),'help');
        warning.setAttribute('role','status');container.append(warning);preview.open=true;
      }
      container.append(preview);
    }catch(e){container.append(el('p',tr(e.message),'help'));}
  }
  function pinControls({host,get,replace,local,key,brief,live,s}){
    const initial=get(),slots=el('select'),names=el('div',null,'stack'),preview=el('div'),patches=el('div',null,'stack');
    slots.dataset.writingSlot=key;
    for(const [value,label] of Object.entries({auto:'自动选择位置','card:description':'角色卡描述','world:new-entry':'世界书独立条目'}))
      slots.add(new Option(tr(label),value));
    slots.value=initial.targetSlot || 'auto';
    slots.onchange=()=>replace({...get(),targetSlot:slots.value});
    host.append(el('p',tr('writing.pinHelp'),'help'),field('直插位置',slots),names,preview,patches);
    const memo=local.patches.get(key) || {profileId:'',setting:brief(),picked:new Set()};
    local.patches.set(key,memo);
    if(memo.edition!==initial.edition || memo.source!==undefined && memo.source!==core().pinSource(initial)){
      memo.controller?.abort();memo.report=null;memo.error='';memo.edition=initial.edition;
    }
    function invalidate(){
      memo.controller?.abort();memo.report=null;memo.error='';memo.picked.clear();
    }
    function mappings(){
      names.replaceChildren();
      const current=get().replacements || [],rows=current.length?current.slice():[{from:'',to:''}];
      function update(list){
        const next={...get(),replacements:list};
        delete next.patchedText;
        invalidate();replace(next);pinPreview(preview,next);drawPatch();
      }
      for(const [i,pair] of rows.entries()){
        const from=el('input'),to=el('input'),line=el('div',null,'row');
        from.dataset.writingFrom=key;to.dataset.writingTo=key;
        for(const input of [from,to]){input.maxLength=256;input.dataset.noTranslate='';}
        from.value=pair.from;to.value=pair.to;
        from.oninput=to.oninput=()=>{rows[i]={from:from.value,to:to.value};update(rows.slice());};
        const remove=btn('删除',()=>{update(rows.filter((_,n)=>n!==i));mappings();});
        line.append(field('旧名或旧词',from),field('新名或新词',to),remove);names.append(line);
      }
      const add=btn('添加换名规则',()=>{update([...rows,{from:'',to:''}]);mappings();names.querySelectorAll('[data-writing-from]')[rows.length]?.focus();});
      add.disabled=rows.length>=128;names.append(add);
    }
    function drawPatch(){
      patches.replaceChildren();
      if(get().priority!=='verbatim-patch' || !get().parts.length)return;
      const settings=el('textarea'),status=el('p',null,'help');
      settings.dataset.writingSetting=key;settings.dataset.noTranslate='';settings.rows=3;settings.maxLength=4000;
      settings.value=memo.setting;settings.disabled=!!memo.controller;
      settings.oninput=()=>{memo.setting=settings.value;invalidate();patches.querySelector('[data-writing-proposals]')?.remove();};
      status.setAttribute('role','status');
      patches.append(field('新作品的世界观、时代与身份',settings));
      if(root.TAProfilePicker)patches.append(root.TAProfilePicker.create({profileId:memo.profileId,disabled:!!memo.controller,
        onChange:id=>{memo.profileId=id;}}));
      const ask=btn('生成局部逻辑校准补丁',async()=>{
        if(memo.controller || s.busy)return;
        if(!memo.setting.trim()){status.textContent=tr('请先填写新作品的设定。');settings.focus();return;}
        const controller=new AbortController();
        try{
          live();
          const row=get(),source=core().pinSource(row),setting=memo.setting;
          if(!source.trim())throw Error('writing.invalidSelection');
          memo.source=source;memo.controller=controller;memo.report=null;memo.picked.clear();memo.error='';drawPatch();
          const raw=await root.NIJANModel.askJson(root.NIJANAI.prompt('verbatim-patch'),{source,setting},controller.signal,
            {profileId:memo.profileId,task:'verbatim-patch',label:tr('生成局部逻辑校准补丁')});
          live();
          const current=get();
          if(controller.signal.aborted || current.edition!==row.edition || current.priority!=='verbatim-patch' ||
             memo.setting!==setting || core().pinSource(current)!==source)throw Error('writing.stale');
          memo.report=core().validatePatches(source,raw);
        }catch(e){
          memo.error=controller.signal.aborted?'':tr(e.message);
        }finally{
          if(memo.controller===controller)memo.controller=null;
          if(patches.isConnected)drawPatch();else local.repaint?.();
        }
      },true);
      ask.dataset.writingPatch=key;ask.disabled=!!s.busy || !!memo.controller;
      patches.append(el('p',tr('writing.patchHelp'),'help'),ask,status);
      if(memo.controller)patches.append(btn('取消',()=>memo.controller?.abort()));
      status.textContent=memo.controller?tr('正在生成补丁…'):memo.error;
      const result=memo.report;
      if(!result)return;
      const box=el('section',null,'writing-evidence stack');box.dataset.writingProposals=key;patches.append(box);
      box.append(authored('p',result.summary));
      if(result.omitted)box.append(el('p',tr('writing.patchOmitted',{count:result.omitted}),'help'));
      if(!result.patches.length){box.append(el('p',tr('没有可用的局部补丁。'),'help'));return;}
      const confirm=btn('仅采用勾选的补丁',()=>{
        try{
          live();
          const row=get(),source=core().pinSource(row);
          if(memo.report!==result || source!==memo.source || row.priority!=='verbatim-patch')throw Error('writing.stale');
          const patchedText=core().applyPatches(source,result.patches,memo.picked);
          const updated={...row,patchedText};replace(updated);invalidate();drawPatch();pinPreview(preview,updated);
          preview.querySelector('details').open=true;
        }catch(e){status.textContent=tr(e.message);}
      },true);
      confirm.dataset.writingConfirmPatch=key;confirm.disabled=!memo.picked.size || !!s.busy;
      result.patches.forEach((item,i)=>{
        const card=el('label',null,'paper writing-finding'),checkbox=el('input'),diff=authored('blockquote','');
        checkbox.type='checkbox';checkbox.checked=memo.picked.has(i);checkbox.dataset.writingPatchPick=i;
        checkbox.onchange=()=>{if(checkbox.checked)memo.picked.add(i);else memo.picked.delete(i);confirm.disabled=!memo.picked.size || !!s.busy;};
        const del=authored('del',item.quote),ins=authored('ins',item.replace);
        del.style.color='var(--danger)';ins.style.color='var(--ok)';
        diff.append(del,' → ',ins);card.append(checkbox,authored('span',item.reason),diff);box.append(card);
      });
      box.append(confirm);
    }
    mappings();pinPreview(preview,initial);drawPatch();
  }
  function mount(anchor,s,persist){
    const panel=el('details',null,'writing-references');panel.dataset.writingReferences='';
    if(s.writingDraftId!=null)panel.dataset.writingFor=s.writingDraftId;
    const heading=el('summary'),body=el('div',null,'writing-reference-body');
    panel.append(heading,body);panel.open=!!s.writingPanelOpen;
    anchor.after(panel);
    const activeLibrary=()=>root.TALibraryDB?.identity?.() ?? null;
    const identity=activeLibrary();
    if(transient.get(s)?.identity!==identity)transient.set(s,{identity,pending:[],patches:new Map(),expanded:new Set(),query:new Map(),pages:new Map(),message:'',filter:'',form:null});
    const local=transient.get(s);
    const docs=()=>ui().state.lib.writingReferences || [];
    const brief=()=>s.mode==='pair'?s.pairSelection?.note || s.instruction:[s.brief,s.creationMessage].filter(Boolean).join('\n');
    const selected=id=>root.TAStore.byId(s.writingSelections,id);
    const defaults=doc=>({id:doc.id,edition:doc.edition,name:doc.name,use:doc.category==='style'?'style':'facts',note:'',parts:[],
      ...(doc.priority==='verbatim'?{priority:'verbatim',targetSlot:'card:description'}:{})});
    const changed=(doc,row)=>!!row?.parts.length &&
      (doc.edition!==row.edition || doc.name!==row.name || !core().matchesSelection(doc,row.parts));
    function replace(row){
      const index=s.writingSelections.findIndex(item=>same(item.id,row.id));
      if(index<0)s.writingSelections.push(row);else s.writingSelections[index]=row;
      persist();count();
    }
    function count(){
      const n=s.writingSelections.reduce((sum,r)=>sum+r.parts.length,0);
      heading.textContent=n?tr('writing.selected',{count:n}):tr('writing.title');
    }
    const feedback=e=>{local.message=tr(e.message || String(e));local.repaint?.();};
    function live(){
      if(identity!==activeLibrary() || !ui().state.lib)throw Error('资料库已变化，请重新打开。');
    }
    async function add(files,prior=null){
      if(local.saving || local.reading)return;
      local.reading=true;
      try{
        for(const file of files){
          const pending={name:file.name,encoding:'auto',file:null,doc:null,error:'',prior:prior && structuredClone(prior),category:prior?prior.category:local.filter};
          if(file.size>core().limits.bytes)pending.error='writing.limit';
          else {
            try{pending.file=await file.arrayBuffer();pending.doc=core().parse(file.name,pending.file,'auto',true);}
            catch(error){pending.error=error.code || error.message;}
          }
          live();local.pending.push(pending);
        }
        local.message='';panel.open=true;
      }catch(error){feedback(error);}
      finally{local.reading=false;local.repaint?.();}
    }
    async function save(form){
      if(local.saving || local.reading || (!form && (!local.pending.length || local.pending.some(p=>!p.doc))))return;
      local.saving=true;local.repaint?.();
      try{
        live();const lib=ui().state.lib;
        const changes=form?[{...form,doc:core().fromText(form.title,form.body,form.category,form.prior)}]:local.pending;
        const {next,changed,scopes}=root.TAWritingSourceSession.updateDocuments(lib.writingReferences || [],changes);
        await ui().commitLibrary({...lib,writingReferences:next},[],false,null,{scopes});
        if(form)local.form=null;else local.pending=[];
        for(const row of changed){
          const key=String(row.id);
          if(local.filter && (row.category || 'other')!==local.filter)local.filter='';
          local.expanded.add(key);local.query.delete(key);local.pages.delete(key);
        }
        local.message=tr('writing.saved',{count:changed.length});
      }catch(error){feedback(error);}
      finally{local.saving=false;local.repaint?.();}
    }
    function startForm(doc){
      if(local.form || local.saving)return;
      const source=doc && core().editorSource(doc);
      local.form={title:doc?.name || '',category:doc?doc.category:local.filter,
        body:source?.body || '',legacy:source?.legacy,prior:doc && structuredClone(doc)};
      local.message='';redraw();
      body.querySelector('[data-writing-title]')?.focus();
    }
    function editor(form){
      const box=el('section',null,'writing-file-preview stack'),title=el('input'),text=el('textarea'),category=categoryPicker(form.category);
      title.dataset.writingTitle='';title.dataset.noTranslate='';title.maxLength=255;title.value=form.title;
      category.dataset.writingCategory='';
      text.dataset.writingBody='';text.dataset.noTranslate='';text.rows=7;text.value=form.body;
      const sync=()=>{form.title=title.value;form.body=text.value;form.category=category.value;};
      title.oninput=text.oninput=category.onchange=sync;
      const saveForm=btn('保存档案',()=>{sync();save(form);},true),cancel=btn('取消',()=>{
        local.form=null;local.message='';redraw();body.querySelector('[data-writing-new]')?.focus();
      });
      saveForm.dataset.writingSaveForm='';
      for(const control of [title,text,category,saveForm,cancel])control.disabled=!!local.saving;
      saveForm.disabled ||= !!local.reading;
      const actions=el('div',null,'row');actions.append(saveForm,cancel);
      box.append(el('strong',tr(form.prior?'编辑档案':'新建档案')),field('档案标题',title),field('档案分类',category));
      if(form.legacy)box.append(el('p',tr('旧档案仅保存了片段。修改正文后将按纯文本重新分段。'),'help'));
      box.append(field(!form.legacy && form.prior?.format==='json'?'JSON 正文':'正文',text),actions);
      return box;
    }
    function picker(prior=null){
      const input=el('input');input.type='file';input.accept='.txt,.md,.json';input.multiple=!prior;input.hidden=true;
      if(prior)input.dataset.writingUpdate=String(prior.id);else input.dataset.writingFiles='';
      input.onchange=()=>{const files=Array.from(input.files || []);input.value='';if(files.length)add(files,prior);};
      return input;
    }
    function pendingRow(p){
      const article=el('section',null,'writing-file-preview');
      article.append(authored('strong',p.name));
      const encoding=el('select');encoding.dataset.writingEncoding='';
      for(const [value,label] of [['auto',tr('writing.auto')],['utf-8','UTF-8'],['utf-16le','UTF-16 LE'],['utf-16be','UTF-16 BE'],['gb18030','GB18030 / GBK']])encoding.add(new Option(label,value));
      encoding.value=p.encoding;encoding.disabled=!p.file || !!local.saving;
      encoding.onchange=()=>{
        p.encoding=encoding.value;p.doc=null;p.error='';
        try{p.doc=core().parse(p.name,p.file,p.encoding,true);}catch(e){p.error=e.code || e.message;}
        redraw();
      };
      const category=categoryPicker(p.category);category.dataset.writingImportCategory='';category.disabled=!!local.saving;
      category.onchange=()=>{p.category=category.value;};
      article.append(field('writing.decode',encoding),field('档案分类',category));
      if(p.doc){
        article.append(el('small',tr('writing.previewCount',{count:p.doc.parts.length})));
        const sample=p.doc.parts.slice(0,3).map(part=>part.label+'\n'+part.text.slice(0,260)).join('\n\n');
        article.append(authored('pre',sample));
      }else article.append(el('p',tr(p.error),'help'));
      const remove=btn('取消',()=>{local.pending=local.pending.filter(row=>row!==p);redraw();});
      remove.disabled=!!local.saving;article.append(remove);return article;
    }
    const visible=doc=>!local.filter || (doc?.category || 'other')===local.filter;
    function recommend(){
      const conditions=brief();
      if(!conditions.trim()){local.message=tr('writing.needBrief');redraw();return;}
      try{
        const rows=[],current=docs();
        for(const doc of current){
          const prior=selected(doc.id);
          if(!visible(doc) || changed(doc,prior))continue;
          rows.push(root.TAWritingSourceSession.select(doc,core().recommend(doc,conditions),prior,conditions));
        }
        for(const old of s.writingSelections){
          if(!visible(root.TAStore.byId(current,old.id))){rows.push(old);continue;}
          if(!old.parts.length || rows.some(row=>same(row.id,old.id)))continue;
          // A draft can keep an older edition even after the reusable file is gone.
          const doc={...old,format:old.parts[0].key.startsWith('json:')?'json':'txt',encoding:'utf-8',body:null};
          const keys=new Set(core().recommend(doc,conditions));
          rows.push(root.TAWritingSourceSession.withParts(old,old.parts.filter(part=>keys.has(part.key))));
        }
        s.writingSelections=rows.filter(row=>row.parts.length || row.anchor || core().isPin(row) || row.note || row.use!=='facts');
        for(const row of rows)if(row.parts.length)local.expanded.add(String(row.id));
        const count=rows.reduce((n,row)=>n+(visible(root.TAStore.byId(current,row.id))?row.parts.length:0),0);
        local.message=count?tr('writing.picked',{count}):tr('writing.noMatches');
        persist();redraw();
      }catch(error){feedback(error);}
    }
    function documentsRow(doc,frozen){
      const key=String(doc.id),group=el('details',null,'writing-source');
      group.dataset.writingDocument=key;group.open=local.expanded.has(key);
      const summary=el('summary'),inside=el('div',null,'writing-source-fields');
      const paintTitle=()=>{
        const row=selected(doc.id),n=row?.parts.length || 0;
        const name=frozen || !changed(doc,row)?doc.name:row.name;
        summary.replaceChildren(authored('strong',name),el('small',tr('writing.count',{count:n})));
        if(!frozen)summary.append(el('small',tr(categories[doc.category || 'other'])));
        if(n && core().priority(row)!=='normal'){
          const badge=el('small',tr(priorities[core().priority(row)]));
          if(core().isPin(row))badge.dataset.verbatimBadge='';
          summary.append(badge);
        }
      };
      group.append(summary,inside);paintTitle();
      const get=()=>selected(doc.id) || defaults(doc);
      function drawFields(){
        inside.replaceChildren();
        const prior=get(),old=!!frozen || changed(doc,prior);
        const controls=el('div',null,'grid-2'),use=el('select'),note=el('input');
        use.add(new Option(tr('writing.facts'),'facts'));use.add(new Option(tr('writing.style'),'style'));use.value=prior.use;
        use.dataset.writingUse=key;note.value=prior.note;note.maxLength=1000;note.dataset.writingNote=key;note.dataset.noTranslate='';
        use.onchange=()=>replace({...get(),use:use.value});note.oninput=()=>replace({...get(),note:note.value});
        controls.append(field('writing.use',use),field('writing.note',note));inside.append(controls);
        const lock=el('label',null,'check'),anchor=el('input'),priority=el('select');
        for(const [value,label] of Object.entries(priorities))priority.add(new Option(tr(label),value));
        priority.dataset.writingPriority=key;priority.value=core().priority(prior);
        anchor.type='checkbox';anchor.dataset.writingAnchor=key;anchor.checked=priority.value==='anchor';
        function choose(value){
          const row={...get(),priority:value};
          if(value==='anchor')row.anchor=true;else delete row.anchor;
          delete row.patchedText;
          local.patches.get(key)?.controller?.abort();local.patches.delete(key);
          replace(root.TAWritingSourceSession.withParts(row,row.parts,old?null:doc));
          paintTitle();drawFields();
        }
        priority.onchange=()=>choose(priority.value);
        anchor.onchange=()=>choose(anchor.checked?'anchor':'normal');
        lock.append(anchor,el('span',tr('锁定为高优先级硬锚点')));
        if(s.mode==='create' || core().isPin(prior))inside.append(field('插入与优先级',priority));
        if(!core().isPin(prior))inside.append(lock);
        const actions=el('div',null,'row');
        if(!frozen){
          const edit=btn('编辑档案',()=>startForm(doc));edit.dataset.writingEdit=key;edit.disabled=!!local.form || !!local.saving;
          const input=picker(doc);actions.append(edit,input,btn('writing.update',()=>input.click()),btn('删除',async()=>{
            const edition=doc.edition;
            const body=authored('p',tr('writing.delete',{name:doc.name}));
            if(await ui().ask({title:tr('writing.title'),body,actions:[{id:'no',label:tr('取消')},{id:'yes',label:tr('删除'),kind:'btn-danger'}]})!=='yes')return;
            try{
              live();const lib=ui().state.lib,existing=lib.writingReferences.find(row=>same(row.id,doc.id));
              if(!existing || existing.edition!==edition)throw Error('writing.stale');
              await ui().commitLibrary({...lib,writingReferences:lib.writingReferences.filter(row=>!same(row.id,doc.id))});
              local.repaint?.();
            }catch(error){feedback(error);}
          }));
        }
        if(old){
          inside.append(el('p',tr(frozen?'writing.archived':'writing.changed'),'help'));
          if(!frozen)actions.append(btn('writing.adoptVersion',()=>{
            const current=get(),row=root.TAWritingSourceSession.reselect(doc,current,brief());
            const missing=current.parts.length-row.parts.length;
            local.message=missing?tr('writing.unmatched',{count:row.parts.length,missing}):tr('writing.updated',{count:row.parts.length});
            replace(row);redraw();
          }));
        }
        if(prior.parts.length)actions.append(btn('writing.clearFile',()=>{
          local.patches.get(key)?.controller?.abort();local.patches.delete(key);
          s.writingSelections=s.writingSelections.filter(row=>!same(row.id,doc.id));persist();redraw();
        }));
        inside.append(actions);
        const parts=old?prior.parts:doc.parts;
        const filter=el('input');filter.type='search';filter.value=local.query.get(key)||'';
        filter.placeholder=tr('writing.find');filter.setAttribute('aria-label',filter.placeholder);
        const rows=el('div',null,'writing-parts'),nav=el('div',null,'row');
        function drawRows(){
          const query=filter.value.trim().toLocaleLowerCase();
          const matches=query?parts.filter(p=>(p.label+' '+p.text).toLocaleLowerCase().includes(query)):parts;
          const last=Math.max(0,Math.ceil(matches.length/pageSize)-1),page=Math.min(local.pages.get(key)||0,last);
          local.pages.set(key,page);rows.replaceChildren();nav.replaceChildren();
          const picked=new Map(get().parts.map(p=>[p.key,p])),badges=new Map();
          function paintBadges(selection){
            for(const [id,badge] of badges){
              const role=selection.get(id)?.subject;
              badge.hidden=!role;badge.textContent=role?tr('writing.'+role):'';
            }
          }
          for(const part of matches.slice(page*pageSize,(page+1)*pageSize)){
            const label=el('label',null,'writing-part'),box=el('input'),copy=el('span');box.type='checkbox';box.checked=picked.has(part.key);
            box.dataset.writingPart=part.key;
            copy.append(authored('strong',part.label),authored('span',part.text));label.append(box,copy);rows.append(label);
            const badge=el('small');copy.append(badge);badges.set(part.key,badge);
            box.onchange=()=>{
              const current=get(),keys=new Set(current.parts.map(p=>p.key));
              if(box.checked)keys.add(part.key);else keys.delete(part.key);
              replace(old?root.TAWritingSourceSession.withParts(current,current.parts.filter(p=>keys.has(p.key))):root.TAWritingSourceSession.select(doc,[...keys],current,brief()));
              paintTitle();
              if(old || !current.parts.length || !keys.size || core().isPin(current))drawFields();
              else paintBadges(new Map(get().parts.map(p=>[p.key,p])));
            };
          }
          paintBadges(picked);
          if(!matches.length)rows.append(el('p',tr('writing.noParts'),'help'));
          if(last){
            const prev=btn('上一页',()=>{local.pages.set(key,page-1);drawRows();});
            const next=btn('下一页',()=>{local.pages.set(key,page+1);drawRows();});
            prev.disabled=!page;next.disabled=page===last;nav.append(prev,el('small',(page+1)+' / '+(last+1)),next);
          }
        }
        filter.oninput=()=>{local.query.set(key,filter.value);local.pages.set(key,0);drawRows();};
        if(parts.length>8)inside.append(filter);
        inside.append(rows,nav);drawRows();
        if(core().isPin(prior))pinControls({host:inside,get,replace,local,key,brief,live,s});
      }
      group.ontoggle=()=>{if(group.open){local.expanded.add(key);if(!inside.childNodes.length)drawFields();}else local.expanded.delete(key);};
      if(group.open)drawFields();return group;
    }
    function redraw(){
      if(!panel.isConnected)return;
      count();body.replaceChildren();
      if(!panel.open)return;
      const bar=el('div',null,'row'),input=picker(),pick=btn('writing.import',()=>input.click()),auto=btn('writing.recommend',recommend,true);
      pick.disabled=!!local.reading || !!local.saving;auto.dataset.writingRecommend='';
      auto.disabled=(!docs().length && !s.writingSelections.some(row=>row.parts.length)) || !!s.busy;
      const create=btn('新建档案',()=>startForm());create.dataset.writingNew='';create.disabled=!!local.form || !!local.saving;
      const filter=categoryPicker(local.filter,true);filter.dataset.writingFilter='';
      filter.onchange=()=>{local.filter=filter.value;local.message='';redraw();body.querySelector('[data-writing-filter]')?.focus();};
      const appearance=btn('从图片拆解外貌与穿搭档案',()=>root.TAVisionCardPanel.openAppearance({opener:appearance,onSaved:doc=>{
        live();
        if(!panel.isConnected)return;
        local.filter='';local.expanded.add(root.TAStore.idKey(doc.id));
        replace(root.TAWritingSourceSession.select(doc,doc.parts.map(part=>part.key),defaults(doc),brief()));
        local.message=tr('writing.saved',{count:1});redraw();
      }}));
      appearance.dataset.writingAppearance='';appearance.disabled=!!local.reading || !!local.saving || !!s.busy;
      bar.append(create,appearance,input,pick,auto);body.append(bar,el('p',tr('writing.help'),'help'),field('按档案分类筛选',filter));
      if(local.filter){
        const hidden=s.writingSelections.reduce((n,row)=>n+(visible(root.TAStore.byId(docs(),row.id))?0:row.parts.length),0);
        if(hidden)body.append(el('p',tr('writing.outsideFilter',{count:hidden}),'help'));
      }
      const owner=s.mode==='create'?root.TAStore.byId(s.plans,s.writingDraftId):null;
      const name=owner?.operations.find(op=>op.kind==='add')?.value.name;
      if(name)body.append(authored('small',tr('writing.editingFor',{name})));
      if(local.form)body.append(editor(local.form));
      if(local.pending.length){
        for(const p of local.pending)body.append(pendingRow(p));
        const saveFiles=btn('writing.keep',()=>save(),true);saveFiles.dataset.writingSave='';saveFiles.disabled=local.saving || local.reading || local.pending.some(p=>!p.doc);
        body.append(saveFiles);
      }
      if(local.message){const status=el('p',local.message,'help');status.setAttribute('role','status');body.append(status);}
      for(const doc of docs())if(visible(doc))body.append(documentsRow(doc,false));
      for(const row of s.writingSelections)if(row.parts.length && visible() && !root.TAStore.byId(docs(),row.id))body.append(documentsRow(row,true));
    }
    panel.ondragover=e=>{if(e.dataTransfer?.types.includes('Files'))e.preventDefault();};
    panel.ondrop=e=>{if(e.dataTransfer?.files.length){e.preventDefault();e.stopPropagation();panel.open=true;add(Array.from(e.dataTransfer.files));}};
    panel.ontoggle=()=>{if(panel.isConnected){s.writingPanelOpen=panel.open;persist();redraw();}};
    local.repaint=redraw;redraw();
  }
  function chooseDraftSources(windowSelection,savedSelection,fromReport=false){
    if(document.querySelector('#modal-root.show'))return Promise.resolve(null);
    const content=el('div',null,'integrity-content stack');
    const otherLabel=fromReport?'writing.useReportSources':'writing.savedSources';
    for(const [key,selection] of [['writing.windowSources',windowSelection],[otherLabel,savedSelection]]){
      const details=el('details',null,'writing-evidence');
      details.append(el('summary',tr(key)));
      if(!selection.length)details.append(el('p',tr('writing.noSources')));
      for(const source of selection){
        details.append(authored('strong',source.name),el('small',tr('writing.'+source.use)));
        if(core().priority(source)!=='normal')details.append(el('small',tr(priorities[core().priority(source)])));
        if(core().isPin(source))details.append(authored('blockquote',core().pinText(source)));
        if(source.note)details.append(authored('p',source.note));
        for(const part of source.parts)details.append(authored('small',part.label),authored('blockquote',part.text));
      }
      content.append(details);
    }
    const actions=[{id:'cancel',label:tr('取消')},{id:fromReport?'report-sources':'saved-sources',label:tr(otherLabel),kind:'btn-primary'}];
    if(!fromReport)actions.push({id:'window-sources',label:tr('writing.windowSources')});
    return ui().ask({title:tr(fromReport?'writing.reportSelectionTitle':'writing.conflictTitle'),
      body:tr(fromReport?'writing.reportSelectionHelp':'writing.conflictDetail'),content,actions});
  }
  root.TAWritingSourcePanel={mount,chooseDraftSources};
})(globalThis);
