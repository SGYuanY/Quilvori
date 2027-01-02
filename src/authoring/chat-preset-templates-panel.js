// Templates are ordinary versioned documents. Official designs always
// produce a fresh copy, and removing a pin never deletes a document.
(function(root){
  'use strict';
  const catalog=root.TAChatPresetCatalog,core=root.TAChatPresets,ops=root.TAChatPresetStitch;
  const {el,raw,row,label,input,info,modal,t,lib,badge,docStats,action}=root.TAChatPresetPanel.helpers;

  function details(title,initial,save,summary=''){
    const box=modal(title,'template-details'),name=input('template-name',initial);
    const note=input('template-note',summary,'textarea');
    note.maxLength=400;note.rows=3;
    box.body.append(label('预设名称',name),label('母版简介',note),
      el('div','cp-dialog-foot',box.button('confirm-template','保存',async()=>{
        if(!name.value.trim() || !core.safeLocalText(name.value) || !core.safeLocalText(note.value) || note.value.length>400)
          throw Error('chatPreset.invalid');
        await save(name.value.trim(),note.value);
        box.close();
      },true)));
    name.focus();name.select();
  }
  function saveAs(ctx){
    details('存为我的母版',ctx.doc.name,(name,summary)=>
      ctx.create(catalog.saveAsTemplate(ctx.doc,{name,summary}),'存为我的母版'),ctx.doc.meta.templateSummary);
  }
  async function derive(ctx,source=ctx.doc){
    ctx.guard(source);
    const next=structuredClone(source),now=new Date().toISOString();
    next.id=core.uid('chat');next.name+=' · '+t('工作预设');
    delete next.meta.isTemplate;
    delete next.meta.templateSummary;
    Object.assign(next.meta,{derivedFrom:source.id,createdAt:now,updatedAt:now});
    await ctx.create(next,'以此派生工作预设');
  }
  function unmark(ctx,source=ctx.doc,parent){
    const box=modal('转为普通预设','unmark-template',source.name);
    box.body.append(info('保留所有规则，移除母版标记'),
      el('div','cp-dialog-foot',box.button('confirm-unmark','转为普通预设',async()=>{
        await ctx.convertTemplate(source);
        box.close();parent?.close();
      },true)));
  }
  function directory(doc,official){
    const list=el('details','cp-rule-directory',el('summary',null,t('查看规则目录')));
    for(const p of doc.prompts){
      if(ops.isMarker(p) || ops.isSeparator(p))continue;
      list.append(row(p.injection_position===1?badge('@D'+p.injection_depth,'soft',true):null,
        raw('span',official?t(p.name):p.name || p.identifier)));
    }
    return list;
  }
  function open(ctx){
    const box=modal('母版库','templates'),grid=el('div','cp-template-grid');
    const mine=lib().chatPresets.filter(doc=>doc.meta.isTemplate);
    const blank=action('blank-template','+ 新建空白母版',()=>details('新建空白母版','',async(name,summary)=>{
      await ctx.create(catalog.createBlankTemplate(name,summary),'新建空白母版');box.close();
    }));
    const official=action('official-templates','官方精选母版',()=>paint(true));
    const custom=action('my-templates','📌 我的母版',()=>paint(false));
    const writing=action('authoring-templates','写卡底层母版',()=>paint(true,true));
    const tabs=el('div','cp-pills',official,custom,writing);
    const header=el('div','cp-bank-bar',tabs,blank),caption=el('p','help');
    box.body.append(header,caption,grid);
    function paint(isOfficial,authoring=false){
      const instantiate=authoring?catalog.instantiateAuthoring:catalog.instantiate;
      writing.setAttribute('aria-pressed',String(authoring));
      official.setAttribute('aria-pressed',String(isOfficial && !authoring));
      custom.setAttribute('aria-pressed',String(!isOfficial));
      caption.textContent=t(isOfficial?'官方母版只读，创建后可自由编辑副本。':'编辑母版不会改变已派生的预设。');
      grid.replaceChildren();
      const rows=authoring?catalog.listAuthoring():isOfficial?catalog.list():mine;
      if(!rows.length)grid.append(info('还没有母版，可以从空白开始或另存官方母版。'));
      rows.forEach((item,index)=>{
        const doc=authoring?catalog.getAuthoring(item.id):isOfficial?catalog.get(item.id):item;
        const name=isOfficial?t(item.name):doc.name,summary=isOfficial?t(item.summary):doc.meta.templateSummary;
        const card=el('article','cp-template-card qv-glass-panel');
        card.dataset.cpTemplate=String(doc.id);
        card.dataset.tone=String(index%5);
        const tags=row(...doc.meta.tags.map(tag=>badge(isOfficial?t(tag):tag,'soft',true)));
        const head=el('div','cp-template-heading',raw('span',String(index+1).padStart(2,'0'),'cp-index'),raw('h3',name));
        card.append(head);
        if(summary)card.append(raw('p',summary));
        if(tags.childElementCount)card.append(tags);
        card.append(info('chatPreset.shelfMeta',docStats(doc)),directory(doc,isOfficial));
        if(isOfficial){
          const create=box.button('use-template','以此创建预设',async()=>{
            await ctx.create(instantiate(item.id,{name}),'以此创建预设');box.close();
          },true);
          const copy=box.button('copy-template','另存为我的母版',async()=>{
            await ctx.create(instantiate(item.id,{name,asTemplate:true,templateSummary:summary}),'存为我的母版');
            box.close();
          });
          card.append(row(create,copy));
        }else{
          const use=box.button('derive-template','以此派生工作预设',async()=>{await derive(ctx,doc);box.close();},true);
          const edit=box.button('edit-template','编辑母版',()=>{ctx.guard(doc);box.close();ctx.open(doc.id);});
          card.append(row(use,edit,action('unmark-template','转为普通预设',()=>unmark(ctx,doc,box))));
        }
        grid.append(card);
      });
    }
    paint(true);
  }
  root.TAChatPresetTemplates={open,derive,saveAs,unmark};
})(globalThis);
