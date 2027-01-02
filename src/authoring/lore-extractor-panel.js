(function(root) {
  'use strict';
  function open({card,book,route},opener) {
    const ui=root.TAUI, store=root.TAStore, core=root.TALoreExtractor, shared=root.TAExtractPanel;
    const {label,authored}=shared, lib=ui.state.lib;
    const origin=route==='characters'?card:book;
    function destination(key,title,list,initial,labels) {
      const mode=initial?'existing':key==='card' && route==='lore'?'none':'new';
      const modes=['new','existing','none'];
      return `<div><label class="field">${label(title)}<select data-x="${key}-mode">${modes.map((value,i)=>
        `<option value="${value}" ${mode===value?'selected':''} ${value==='existing' && !list.length?'disabled':''}>${label(labels[i])}</option>`).join('')}
        </select></label><label class="field" data-x="${key}-picker">${label(key==='card'?'角色卡':'世界书')}
        <select data-x="${key}-id" data-no-translate>${list.map(item=>`<option value="${authored(item.id)}"
          ${store.sameId(item.id,initial?.id)?'selected':''}>${authored(item.name)}</option>`).join('')}</select></label></div>`;
    }
    const panel=shared.dialogFor('长文本拆卡',opener,`<label class="field">${label('待拆原文')}
      <textarea rows="7" data-x="source" data-no-translate></textarea></label>
      <div class="extract-actions"><button type="button" class="btn" data-x="import">${label('导入 TXT / Markdown')}</button>
        <span data-x="filename" data-no-translate></span><output data-x="size"></output></div>
      <div class="studio-pair">${destination('card','角色卡目标',lib.characters,card,['新建角色卡','合入已有角色卡','本次不拆角色卡'])}
        ${destination('book','世界书目标',lib.worldBooks,book,['新建世界书','追加到已有世界书','本次不拆世界书'])}</div>
      <label class="check" data-x="link-row"><input type="checkbox" data-x="link">${label('将新世界书关联到角色卡')}</label>
      <label class="field">${label('拆卡偏好（可选）')}<textarea rows="2" data-x="preference" data-no-translate></textarea></label>`,origin);
    if (!panel) return;
    const {get,dialog}=panel, mode=key=>get(key+'-mode').value;
    const table={card:'characters',book:'worldBooks'}, expected={};
    let fileRevision=0, reading=false;
    function capture(key) {
      const item=mode(key)==='existing' && store.byId(ui.state.lib[table[key]],get(key+'-id').value);
      expected[key]=item?structuredClone(item):null;
      get(key+'-picker').hidden=mode(key)!=='existing';
    }
    function linkDefault() {
      get('link-row').hidden=mode('book')!=='new' || mode('card')==='none';
      get('link').checked=mode('book')==='new' && mode('card')==='new';
    }
    for (const key of ['card','book']) {
      capture(key);
      get(key+'-mode').onchange=()=>{capture(key);linkDefault();};
      get(key+'-id').onchange=()=>capture(key);
    }
    linkDefault();
    function check() {
      const current=ui.state.sel[route==='characters'?'character':'book'];
      if (dialog.open && (ui.state.route!==route || route==='characters' && ui.state.cardView==='gallery' ||
          (origin && !store.sameId(current,origin.id))) ||
          (!origin && ui.state.lib[route==='characters'?'characters':'worldBooks'].length))
        throw new Error('sync.staleWork');
      for (const key of ['card','book']) if (mode(key)==='existing') {
        if (!expected[key]) throw new Error('sync.staleWork');
        root.TAExtractFields.current(ui.state.lib[table[key]],expected[key]);
      }
    }
    const requestInput=()=>({sourceText:get('source').value,preference:get('preference').value,
      character:mode('card')!=='none',world:mode('book')!=='none'});
    get('source').oninput=()=>{++fileRevision;reading=false;get('filename').textContent='';};
    get('import').onclick=async()=>{
      const file=await ui.pickFile('.txt,.md,text/plain,text/markdown');
      if (!file || !dialog.open || get('form').disabled) return;
      const id=++fileRevision;
      reading=true;panel.invalidate();
      try {
        if (!/\.(?:md|txt)$/i.test(file.name)) throw new Error();
        const text=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
        if (!dialog.open || id!==fileRevision) return;
        get('source').value=text;get('filename').textContent=file.name;
      } catch {if (id===fileRevision) panel.report(new Error('请选择 UTF-8 编码的 TXT 或 Markdown 文件。'));}
      finally {if (id===fileRevision) {reading=false;panel.refresh();}}
    };
    panel.start({
      problem() {
        const input=requestInput(), size=root.TAContext.estimate(core.normalize(input.sourceText));
        get('size').textContent=ui.t('publish.size',size);
        if (reading) return '正在读取原文…';
        try {core.input(input);return '';} catch (error) {return error.message;}
      },
      check,request:signal=>root.NIJANModel.runTask('extract:lore',requestInput(),{signal}),
      preview(host,result) {
        const isNew=mode('card')==='new', hasCard=Object.keys(result.character).length>0;
        host.innerHTML=`${hasCard?`<section class="studio-stack"><h3>${label('角色卡')}</h3><div class="studio-stack" data-fields></div></section>`:''}
          ${result.entries.length?`<section class="studio-stack"><h3>${label('世界书')}${result.worldBookName && mode('book')==='new'
            ?` · <span data-no-translate>${authored(result.worldBookName)}</span>`:''}</h3><div class="studio-stack" data-entries></div></section>`:''}`;
        const readFields=hasCard?shared.fields(host.querySelector('[data-fields]'),expected.card || {},
          isNew?{name:'',...result.character}:result.character,isNew):()=>({});
        if (result.entries.length) host.querySelector('[data-entries]').innerHTML=result.entries.map((entry,i)=>`<fieldset data-entry="${i}">
          <legend><label class="check"><input type="checkbox" data-select data-keep checked>
            <span data-no-translate>${authored(entry.comment)}</span></label></legend>
          <p>${label(root.NIJANOrganize.CATEGORIES[entry.category] || '未分类')}${entry.reason?` · <span data-no-translate>${authored(entry.reason)}</span>`:''}</p>
          <div class="studio-pair"><label class="field">${label('注入位置')}<select data-position>${root.TAFormats.POSITIONS.map(p=>
            `<option value="${authored(p.id)}" ${p.id===entry.position?'selected':''}>${label(p.label)}</option>`).join('')}</select></label>
            <label class="field">${label('触发方式')}<select data-trigger><option value="keys" ${entry.constant?'':'selected'}>${label('关键词触发')}</option>
              <option value="constant" ${entry.constant?'selected':''}>${label('常驻')}</option></select></label></div>
          <p>${label('主关键词')} · <span data-no-translate>${authored(entry.keys.join(' · '))}</span></p>
          ${entry.secondaryKeys.length?`<p>${label('次关键词')} · <span data-no-translate>${authored(entry.secondaryKeys.join(' · '))}</span></p>`:''}
          <pre data-no-translate>${authored(entry.content)}</pre></fieldset>`).join('');
        return ()=>{
          const entries=[];
          for (const row of host.querySelectorAll('[data-entry]')) if (row.querySelector('[data-keep]').checked) {
            const entry=result.entries[Number(row.dataset.entry)];
            entries.push({...entry,position:row.querySelector('[data-position]').value,constant:row.querySelector('[data-trigger]').value==='constant'});
          }
          return {fields:readFields(),entries,bookName:result.worldBookName || ui.t('新世界书')};
        };
      },
      async commit(selection) {
        const plan=core.plan(ui.state.lib,{...selection,...expected,link:!get('link-row').hidden && get('link').checked},{
          card:()=>({...root.TACharacterEditor.create(),name:ui.t('新角色')}),
          book:name=>({id:store.uid('book'),name,description:'',entries:[]}),entry:root.TAWorldEditor.createEntry
        });
        await root.TAHistory.commitWorks(plan.next,plan.targets,{reason:'长文本拆卡前',historyRequired:true,recordChanges:true});
        return ()=>{
          if (plan.card) ui.state.sel.character=plan.card.id;
          if (plan.book) ui.state.sel.book=plan.book.id;
          const showCard=plan.card && (route==='characters' || !plan.book);
          const target=showCard?plan.card:plan.book;
          root.TASearch.open({kind:showCard?'character':'book',id:target.id,field:'name',selectOnly:true});
        };
      }
    });
  }
  root.TALoreExtractorPanel={open};
})(globalThis);
