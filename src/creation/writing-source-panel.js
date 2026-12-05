(function(root){
  'use strict';
  const transient=new WeakMap(), pageSize=28;
  const ui=()=>root.TAUI, tr=(key,vars)=>ui().t(key,vars), core=()=>root.TAWritingReferences;
  const same=(a,b)=>root.TAStore.sameId(a,b);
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
  function mount(anchor,s,persist){
    const panel=el('details',null,'writing-references');panel.dataset.writingReferences='';
    if(s.writingDraftId)panel.dataset.writingFor=s.writingDraftId;
    const heading=el('summary'),body=el('div',null,'writing-reference-body');
    panel.append(heading,body);panel.open=!!s.writingPanelOpen;
    anchor.after(panel);
    if(!transient.has(s))transient.set(s,{pending:[],expanded:new Set(),query:new Map(),pages:new Map(),message:''});
    const local=transient.get(s);
    const activeLibrary=()=>root.TALibraryDB?.identity?.() ?? null;
    const identity=activeLibrary();
    if(local.identity!==identity){local.pending=[];local.expanded.clear();local.identity=identity;}
    const docs=()=>ui().state.lib.writingReferences || [];
    const brief=()=>[s.brief,s.creationMessage].filter(Boolean).join('\n');
    const selected=id=>s.writingSelections.find(row=>same(row.id,id));
    const defaults=doc=>({id:doc.id,edition:doc.edition,name:doc.name,use:'facts',note:'',parts:[]});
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
          const pending={name:file.name,encoding:'auto',file:null,doc:null,error:'',prior:prior && {id:prior.id,edition:prior.edition}};
          if(file.size>core().limits.bytes)pending.error='writing.limit';
          else {
            try{pending.file=await file.arrayBuffer();pending.doc=core().parse(file.name,pending.file);}
            catch(error){pending.error=error.code || error.message;}
          }
          live();local.pending.push(pending);
        }
        local.message='';panel.open=true;
      }catch(error){feedback(error);}
      finally{local.reading=false;local.repaint?.();}
    }
    async function save(){
      if(local.saving || local.reading || !local.pending.length || local.pending.some(p=>!p.doc))return;
      local.saving=true;local.repaint?.();
      try{
        live();const lib=ui().state.lib,list=[...(lib.writingReferences || [])],changed=[];
        for(const p of local.pending){
          const row={...p.doc,id:p.prior?.id ?? root.TAStore.uid('source'),edition:root.TAStore.uid('edition')};
          if(p.prior){
            const index=list.findIndex(x=>same(x.id,row.id));
            if(index<0 || list[index].edition!==p.prior.edition)throw Error('writing.stale');
            list[index]=row;
          }else list.push(row);
          changed.push(row);
        }
        const scopes=local.pending.every(p=>p.prior)?changed.map(row=>['writingReferences',row.id]):undefined;
        await ui().commitLibrary({...lib,writingReferences:list},[],false,null,{scopes});
        local.pending=[];for(const row of changed)local.expanded.add(String(row.id));
        local.message=tr('writing.saved',{count:changed.length});
      }catch(error){feedback(error);}
      finally{local.saving=false;local.repaint?.();}
    }
    function picker(prior=null){
      const input=el('input');input.type='file';input.accept='.txt,.json';input.multiple=!prior;input.hidden=true;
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
        try{p.doc=core().parse(p.name,p.file,p.encoding);}catch(e){p.error=e.code || e.message;}
        redraw();
      };
      article.append(field('writing.decode',encoding));
      if(p.doc){
        article.append(el('small',tr('writing.previewCount',{count:p.doc.parts.length})));
        const sample=p.doc.parts.slice(0,3).map(part=>part.label+'\n'+part.text.slice(0,260)).join('\n\n');
        article.append(authored('pre',sample));
      }else article.append(el('p',tr(p.error),'help'));
      const remove=btn('取消',()=>{local.pending=local.pending.filter(row=>row!==p);redraw();});
      remove.disabled=!!local.saving;article.append(remove);return article;
    }
    function recommend(){
      const conditions=brief();
      if(!conditions.trim()){local.message=tr('writing.needBrief');redraw();return;}
      try{
        const rows=[],current=docs();
        for(const doc of current){
          const prior=selected(doc.id);
          if(changed(doc,prior))continue;
          rows.push(root.TAWritingSourceSession.select(doc,core().recommend(doc,conditions),prior,conditions));
        }
        for(const old of s.writingSelections){
          if(!old.parts.length || rows.some(row=>same(row.id,old.id)))continue;
          // A draft can keep an older edition even after the reusable file is gone.
          const doc={...old,format:old.name.toLowerCase().endsWith('.json')?'json':'txt',encoding:'utf-8'};
          const keys=new Set(core().recommend(doc,conditions));
          rows.push({...old,parts:old.parts.filter(part=>keys.has(part.key))});
        }
        s.writingSelections=rows.filter(row=>row.parts.length || row.note || row.use!=='facts');
        for(const row of rows)if(row.parts.length)local.expanded.add(String(row.id));
        const count=rows.reduce((n,row)=>n+row.parts.length,0);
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
      };
      group.append(summary,inside);paintTitle();
      const get=()=>selected(doc.id) || defaults(doc);
      function drawFields(){
        inside.replaceChildren();
        const prior=get(),old=!!frozen || changed(doc,prior);
        const controls=el('div',null,'grid-2'),use=el('select'),note=el('input');
        use.add(new Option(tr('writing.facts'),'facts'));use.add(new Option(tr('writing.style'),'style'));use.value=prior.use;
        use.dataset.writingUse=key;note.value=prior.note;note.maxLength=1000;note.dataset.writingNote=key;
        use.onchange=()=>replace({...get(),use:use.value});note.oninput=()=>replace({...get(),note:note.value});
        controls.append(field('writing.use',use),field('writing.note',note));inside.append(controls);
        const actions=el('div',null,'row');
        if(!frozen){
          const input=picker(doc);actions.append(input,btn('writing.update',()=>input.click()),btn('删除',async()=>{
            const edition=doc.edition;
            if(await ui().ask({title:tr('writing.title'),body:tr('writing.delete',{name:doc.name}),actions:[{id:'no',label:tr('取消')},{id:'yes',label:tr('删除'),kind:'btn-danger'}]})!=='yes')return;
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
            const current=get(),keys=core().reselect(doc,current.parts,brief());
            const row=root.TAWritingSourceSession.select(doc,keys,current,brief());
            local.message=tr('writing.updated',{count:row.parts.length});replace(row);redraw();
          }));
        }
        if(prior.parts.length)actions.append(btn('writing.clearFile',()=>{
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
          const picked=new Map(get().parts.map(p=>[p.key,p]));
          for(const part of matches.slice(page*pageSize,(page+1)*pageSize)){
            const label=el('label',null,'writing-part'),box=el('input'),copy=el('span');box.type='checkbox';box.checked=picked.has(part.key);
            box.dataset.writingPart=part.key;
            copy.append(authored('strong',part.label),authored('span',part.text));label.append(box,copy);rows.append(label);
            const badge=el('small');copy.append(badge);
            const role=picked.get(part.key)?.subject;
            badge.hidden=!role;if(role)badge.textContent=tr('writing.'+role);
            box.onchange=()=>{
              const current=get(),keys=new Set(current.parts.map(p=>p.key));
              if(box.checked)keys.add(part.key);else keys.delete(part.key);
              replace(old?{...current,parts:current.parts.filter(p=>keys.has(p.key))}:root.TAWritingSourceSession.select(doc,[...keys],current,brief()));
              const updated=get().parts.find(p=>p.key===part.key);
              badge.hidden=!updated?.subject;badge.textContent=updated?.subject?tr('writing.'+updated.subject):'';
              paintTitle();if(old || !current.parts.length || !keys.size)drawFields();
            };
          }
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
      bar.append(input,pick,auto);body.append(bar,el('p',tr('writing.help'),'help'));
      const owner=s.plans.find(plan=>plan.id===s.writingDraftId);
      const name=owner?.operations.find(op=>op.kind==='add')?.value.name;
      if(name)body.append(authored('small',tr('writing.editingFor',{name})));
      if(local.pending.length){
        for(const p of local.pending)body.append(pendingRow(p));
        const saveFiles=btn('writing.keep',save,true);saveFiles.dataset.writingSave='';saveFiles.disabled=local.saving || local.reading || local.pending.some(p=>!p.doc);
        body.append(saveFiles);
      }
      if(local.message){const status=el('p',local.message,'help');status.setAttribute('role','status');body.append(status);}
      for(const doc of docs())body.append(documentsRow(doc,false));
      for(const row of s.writingSelections)if(row.parts.length && !docs().some(doc=>same(doc.id,row.id)))body.append(documentsRow(row,true));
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
