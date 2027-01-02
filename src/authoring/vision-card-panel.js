(function(root) {
  'use strict';
  const accept='.png,.jpg,.jpeg,.webp,.gif,image/png,image/jpeg,image/webp,image/gif';
  const raster=/^image\/(?:png|jpeg|webp|gif)$/;
  const invalid='请选择有效的本地 PNG、JPEG、WebP 或 GIF 图片。';
  function sniffRaster(head) {
    const header=String.fromCharCode(...head);
    if (header.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png';
    if (header.startsWith('\xff\xd8\xff')) return 'image/jpeg';
    if (/^GIF8[79]a/.test(header)) return 'image/gif';
    if (header.startsWith('RIFF') && header.slice(8,12)==='WEBP') return 'image/webp';
    return '';
  }
  async function prepare(source) {
    let blob=source;
    if (typeof source==='string') {
      if (!/^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+=*$/i.test(source)) throw new Error(invalid);
      blob=await (await fetch(source)).blob();
    }
    if (!(blob instanceof Blob)) throw new Error(invalid);
    // Decode a signed raster only. A renamed SVG must never reach the browser image decoder.
    const head=new Uint8Array(await blob.slice(0,24).arrayBuffer());
    const mimeType=blob.type ? blob.type.toLowerCase() : sniffRaster(head);
    if (!raster.test(mimeType)) throw new Error(invalid);
    root.NIJANModel.imageBlock({mimeType,data:btoa(String.fromCharCode(...head))});
    const bitmap=await createImageBitmap(blob.type ? blob : new Blob([blob],{type:mimeType}));
    try {
      const scale=Math.min(1,1024/Math.max(bitmap.width,bitmap.height));
      const width=Math.max(1,Math.round(bitmap.width*scale)), height=Math.max(1,Math.round(bitmap.height*scale));
      const canvas=new OffscreenCanvas(width,height), ctx=canvas.getContext('2d');
      ctx.drawImage(bitmap,0,0,width,height);
      let encoded=await canvas.convertToBlob({type:'image/png'});
      if (encoded.size>2000000) {
        ctx.globalCompositeOperation='destination-over';
        ctx.fillStyle='#fff';ctx.fillRect(0,0,width,height);
        encoded=await canvas.convertToBlob({type:'image/jpeg',quality:.85});
      }
      if (encoded.size>2000000) throw new Error(invalid);
      const url=await root.TAUI.readDataUrl(encoded);
      return {url,width,height,bytes:encoded.size,mimeType:encoded.type,data:url.slice(url.indexOf(',')+1)};
    } finally {bitmap.close();}
  }
  function open(card,opener) {
    const ui=root.TAUI, store=root.TAStore, core=root.TAVisionCard, shared=root.TAExtractPanel, {label,authored}=shared;
    const original=structuredClone(card), asset=store.byId(ui.state.lib.assets,original.avatarAssetId), originalUrl=asset?.dataUrl;
    const panel=shared.dialogFor('立绘反推设定',opener,`<p class="studio-work-name" data-no-translate>${authored(card.name)}</p>
      <div class="extract-image-row"><img data-x="image" alt="${label('本次发送的图片')}" hidden>
        <div><button type="button" class="btn" data-x="file">${label('选择本地图片')}</button>
          <p class="help">${label('临时选图仅用于本次分析。')}</p><span data-x="filename" data-no-translate></span>
          <p class="studio-spec" data-x="size"></p></div></div>
      <fieldset><legend>${label('生成栏位')}</legend>${core.fields.map(key=>`<label class="check">
        <input type="checkbox" data-target="${key}" ${key==='personality'?'':'checked'}>${label(root.NIJANAI.CARD_FIELDS[key])}</label>`).join('')}</fieldset>
      <label class="field">${label('风格或补充要求（可选）')}<textarea data-x="style" data-no-translate rows="2"></textarea></label>`,original);
    if (!panel) return;
    const {get,dialog}=panel;
    let image, loading=false, revision=0;
    const fields=()=>Array.from(dialog.querySelectorAll('[data-target]:checked'),el=>el.dataset.target);
    function check() {
      if (dialog.open && (ui.state.route!=='characters' || ui.state.cardView==='gallery' || !store.sameId(ui.state.sel.character,original.id)) ||
          store.byId(ui.state.lib.assets,original.avatarAssetId)?.dataUrl!==originalUrl) throw new Error('sync.staleWork');
      return root.TAExtractFields.current(ui.state.lib.characters,original);
    }
    async function load(source,name) {
      const id=++revision;image=null;loading=true;
      get('image').hidden=true;get('image').removeAttribute('src');
      get('filename').textContent=name || '';get('size').textContent='';panel.invalidate();
      try {
        const prepared=await prepare(source);
        if (id!==revision || !dialog.isConnected) return;
        image=prepared;get('image').src=image.url;get('image').hidden=false;
        get('size').textContent=ui.t('extract.imageSize',image);
      } catch {if (id===revision) panel.report(new Error(invalid));}
      finally {if (id===revision && dialog.isConnected) {loading=false;panel.refresh();}}
    }
    get('file').onclick=async()=>{
      const file=await ui.pickFile(accept);
      if (file && dialog.open && !get('form').disabled) load(file,file.name);
    };
    panel.start({
      problem:()=>loading?'正在读取立绘…':!image?'请选择一张立绘开始分析。':!fields().length?'请至少选择一个要生成的角色栏位。':'',
      check,
      request:signal=>root.NIJANModel.runTask('vision:card',{fields:fields(),style:get('style').value,name:original.name},
        {images:[{mimeType:image.mimeType,data:image.data,width:image.width,height:image.height}],signal}),
      preview(host,{summary,...proposed}) {
        host.innerHTML=`${summary?`<p data-no-translate>${authored(summary)}</p>`:''}<div class="studio-stack" data-fields></div>`;
        const read=shared.fields(host.querySelector('[data-fields]'),original,proposed,false);
        return ()=>({fields:read(),entries:[]});
      },
      async commit({fields:patch}) {
        const live=check(), lib=ui.state.lib;
        if (!Object.keys(patch).length) throw new Error(root.TAExtractFields.empty);
        const updated={...live,...patch,updatedAt:new Date().toISOString()};
        await root.TAHistory.commitWorks({...lib,characters:lib.characters.map(row=>store.sameId(row.id,live.id)?updated:row)},
          [['characters',original]],{reason:'立绘反推前',historyRequired:true,recordChanges:true});
        return ()=>ui.renderStage();
      }
    });
    if (originalUrl) load(originalUrl,asset.name);
  }
  const titles={prompt:'看图反推生图提示词',appearance:'精准外貌与穿搭档案拆解',consistency:'图文一致性核对'};
  const states={match:'图文相符',conflict:'图文冲突',missing_in_image:'画面未能确认'};
  const identity=()=>root.TALibraryDB.identity();
  const tools=new Map();
  function openTool(kind,options) {
    const previous=tools.get(kind);
    if (previous?.restore()) return previous.dialog;
    previous?.close();
    const {opener,card,onSaved,onApply,onRedraw}=options;
    const ui=root.TAUI, store=root.TAStore, model=root.NIJANModel, core=root.TAVisionCard;
    const {label,authored}=root.TAExtractPanel, {t}=ui, owner=identity(), route=ui.state.route;
    const prompt=kind==='prompt', appearance=kind==='appearance', consistency=kind==='consistency';
    const task='vision:'+kind, original=card && structuredClone(card);
    const avatar=original && store.byId(ui.state.lib.assets,original.avatarAssetId);
    const portrait=avatar?.dataUrl;
    const context=prompt?{providerId:options.providerId,model:options.model}:consistency?{description:original?.description}:{};
    const dialog=document.createElement('dialog');
    dialog.className='publication-dialog extract-dialog vision-tool';
    dialog.dataset.vision=kind;
    dialog.setAttribute('aria-label',t(titles[kind]));
    const button=(id,key,primary=false)=>'<button type="button" class="btn'+(primary?' btn-primary':'')+
      '" data-x="'+id+'">'+label(key)+'</button>';
    dialog.innerHTML='<header><h2>'+label(titles[kind])+'</h2>'+button('minimize','收起到后台')+button('close','关闭')+'</header>'+
      '<fieldset class="extract-input studio-stack" data-x="form">'+
      (original?'<strong data-no-translate>'+authored(original.name)+'</strong>':'')+
      (prompt?'<small data-no-translate>'+authored(core.toolInput(task,context).engine)+'</small>':'')+
      (consistency?'<details><summary>'+label('本次发送的角色描述')+'</summary><pre data-no-translate>'+
        authored(original?.description)+'</pre></details>':'')+
      '<div class="extract-image-row"><img data-x="image" alt="'+label('本次发送的图片')+'" hidden>'+
      '<div class="studio-stack"><div class="extract-actions" data-x="sources">'+button('file','选择本地图片')+'</div>'+
      '<span data-x="filename" data-no-translate></span><p class="studio-spec" data-x="size"></p>'+
      '<p class="help">'+label('临时选图仅用于本次分析。')+'</p></div></div></fieldset>'+
      '<p data-x="hint" class="help" aria-live="polite"></p><div class="extract-actions">'+
      button('run','生成预览',true)+button('stop','停止')+'</div>'+
      '<p role="status" data-x="status"></p><section data-x="review" hidden>'+
      '<div class="studio-stack" data-x="items"></div><div class="extract-actions" data-x="actions"></div></section>';
    const get=key=>dialog.querySelector('[data-x="'+key+'"]');
    const review=get('review'), items=get('items'), actions=get('actions');
    let profileId=options.profileId ?? '', image, generation=0, loading=false, controller, saving=false;
    const picker=root.TAProfilePicker.create({profileId,onChange:id=>{profileId=id;invalidate();}});
    get('form').prepend(picker);
    const mounted=()=>dialog.open && dialog.isConnected;
    const alive=()=>dialog.isConnected && (dialog.open || background.hidden) && owner===identity();
    const background=root.TABgTaskTray.panel({dialog,opener,button:get('minimize'),label:titles[kind],route,
      target:route==='characters'?original:null,detail:()=>get('status').textContent,close,
      guard(){
        if (!alive() || dialog.open && route!==ui.state.route ||
            (onApply || onRedraw) && opener && !opener.isConnected ||
            original && store.byId(ui.state.lib.assets,original.avatarAssetId)?.dataUrl!==portrait) return false;
        options.check?.();
        if (original) root.TAExtractFields.current(ui.state.lib.characters,original);
        return true;
      },
      onOpen(){
        connection();
        if (!background.valid()) get('status').textContent=t('sync.staleWork');
        (controller?get('stop'):actions.querySelector('button:enabled') || get('close')).focus();
      }});
    function check() {
      if (!background.valid()) throw new Error('sync.staleWork');
    }
    async function ready() {
      check();
      await root.TAImageClient.assertLibrary(owner);
      check();
    }
    function problem() {
      if (consistency && !original?.description?.trim()) return '请先填写角色描述，再核对立绘。';
      if (loading) return '正在读取立绘…';
      if (!image) return '请选择一张立绘开始分析。';
      return '';
    }
    function refresh() {
      const hint=problem(), configured=model.configured(profileId), busy=saving || !!controller;
      get('hint').textContent=[!configured && t('先在设置里连接，并选一个模型。'),hint && t(hint)].filter(Boolean).join(' ');
      get('form').disabled=busy; get('run').disabled=busy || !configured || !!hint;
      get('stop').hidden=!controller; get('close').disabled=saving; review.inert=busy;
      background.sync(controller,!review.hidden,saving);
    }
    function invalidate() {
      background.reset(); get('status').textContent=''; review.hidden=true;
      items.replaceChildren(); actions.replaceChildren(); refresh();
    }
    function report(error) {
      const changed=['sync.staleWork','library-changed','library-revision'].includes(error.code || error.message);
      if (alive()) get('status').textContent=t(changed?'sync.staleWork':error.message);
    }
    async function load(source,name) {
      const revision=++generation;
      image=null; loading=true;
      get('image').hidden=true; get('image').removeAttribute('src');
      get('filename').textContent=name || ''; get('size').textContent=''; invalidate();
      try {
        const prepared=await prepare(source);
        if (revision!==generation || !mounted()) return;
        image=prepared; get('image').src=image.url; get('image').hidden=false;
        get('size').textContent=t('extract.imageSize',image);
      } catch { if (revision===generation) report(new Error(invalid)); }
      finally { if (revision===generation && mounted()) {loading=false;refresh();} }
    }
    get('file').onclick=async()=>{
      const file=await ui.pickFile(accept);
      if (file && mounted() && !get('form').disabled) load(file,file.name);
    };
    function control(host,key,title,handler,primary=false) {
      const node=document.createElement('button');
      node.type='button'; node.className='btn'+(primary?' btn-primary':''); node.dataset.x=key;
      node.textContent=t(title); node.onclick=handler; host.append(node); return node;
    }
    function addText(host,tag,content,raw=false) {
      const node=document.createElement(tag);
      if (raw) node.dataset.noTranslate='';
      node.textContent=raw?content:t(content); host.append(node); return node;
    }
    function showText(host,key,content) {
      const section=document.createElement('div');
      addText(section,'small',key); addText(section,'pre',content,true); host.append(section);
    }
    function action(key,title,handler,primary=false) {
      return control(actions,key,title,async()=>{
        if (!mounted() || saving || controller || review.hidden) return;
        saving=true; refresh();
        try {
          await ready();
          const after=await handler();
          if (!alive()) return;
          close();
          await after?.();
        } catch (error) {
          if (mounted()) report(error);
          else ui.toast(t(error.message),{kind:'warning'});
        } finally {saving=false; if (mounted()) refresh();}
      },primary);
    }
    function promptResult(result) {
      showText(items,'正向提示词',result.positivePrompt);
      showText(items,'负向提示词',result.negativePrompt);
      showText(items,'画风与复现要点',result.styleNotes);
      if (result.appearanceAnchors.length) showText(items,'外貌锁定锚点',result.appearanceAnchors.join(' · '));
      action('apply','填入正负向提示词',()=>{onApply(result);},true);
    }
    function appearanceResult(result) {
      const {appearanceText,summary,tags}=result;
      addText(items,'strong',summary,true);
      const block=addText(items,'pre',appearanceText,true); block.dataset.appearanceText='';
      if (tags.length) addText(items,'small',tags.join(' · '),true);
      const field=addText(items,'label','档案标题'); field.className='field';
      const title=document.createElement('input');
      title.dataset.x='title'; title.dataset.noTranslate=''; title.maxLength=255;
      title.value=ui.safeName([original?.name || summary,t('外貌参考档案')].join(' · ').replace(/\s+/g,' '));
      field.append(title);
      const option=addText(items,'label','标记为原文直插块'); option.className='check';
      const pin=document.createElement('input'); pin.type='checkbox'; pin.dataset.x='verbatim'; option.prepend(pin);
      action('save-reference','存为外貌参考档案',async()=>{
        const lib=ui.state.lib, verbatim=pin.checked;
        const doc=root.TAWritingReferences.fromText(title.value,appearanceText,'appearance');
        Object.assign(doc,{tags,summary},verbatim?{priority:'verbatim',targetSlot:'card:description'}:{});
        const {next,changed}=root.TAWritingSourceSession.updateDocuments(lib.writingReferences || [],[{doc,category:'appearance'}]);
        // There is no previous version to snapshot for an additive document.
        await root.TAHistory.commitWorks({...lib,writingReferences:next},[]);
        return async()=>{
          if (owner!==identity()) return;
          if (onSaved && opener && !opener.isConnected) ui.toast(t('sync.staleWork'),{kind:'warning'});
          else await onSaved?.(changed[0],verbatim);
          ui.toast(t('writing.saved',{count:1}),{kind:'success'});
        };
      },true);
      if (!original && !ui.state.lib.characters.length) return;
      let target=original;
      const before=document.createElement('div'); before.className='studio-stack';
      const fill=action('apply','填入角色卡描述',async()=>{
        const lib=ui.state.lib, live=root.TAExtractFields.current(lib.characters,target);
        const patch=root.TAExtractFields.patch(live,{description:appearanceText},{description:{mode:'append'}});
        if (!patch.description) throw new Error('只读锁已开启');
        const updated={...live,...patch,updatedAt:new Date().toISOString()};
        await root.TAHistory.commitWorks({...lib,characters:lib.characters.map(row=>store.sameId(row.id,live.id)?updated:row)},
          [['characters',target]],{reason:'填入外貌档案前',historyRequired:true,recordChanges:true});
        return ()=>{ui.renderStage();ui.toast(t('已应用所选内容'),{kind:'success'});};
      });
      function previewTarget() {
        const locked=root.TAFormats.lockedFields(target?.lockedFields).includes('description');
        fill.disabled=!target || locked; before.replaceChildren();
        if (locked) addText(before,'strong','只读锁已开启');
        else if (target?.description) {
          showText(before,'原稿',target.description);
          addText(before,'small','追加到原内容末尾');
        }
      }
      if (!original) {
        const destination=addText(items,'label','角色卡目标'); destination.className='field';
        const select=document.createElement('select'); select.dataset.x='target';
        const cards=ui.state.lib.characters, dup=root.TAWorkRelations.duplicateNames(cards);
        select.add(new Option(t('不选用'),''));
        for (const row of cards) {
          const choice=new Option(root.TAWorkPage.itemLabel(row,dup),row.id); choice.dataset.noTranslate=''; select.add(choice);
        }
        select.onchange=()=>{target=structuredClone(store.byId(cards,select.value));previewTarget();};
        destination.append(select);
      }
      items.append(before); previewTarget();
    }
    function consistencyResult({summary,findings}) {
      addText(items,'strong',summary,true);
      const discrepancies=findings.filter(row=>row.status!=='match');
      for (const row of [...discrepancies,...findings.filter(row=>row.status==='match')]) {
        const hit=document.createElement('article'); hit.className='vision-finding'; hit.dataset.status=row.status;
        addText(hit,'strong',states[row.status]); addText(hit,'b',row.dimension,true);
        showText(hit,'角色描述',row.cardText); showText(hit,'画面观察',row.imageObservation);
        if (row.suggestion) showText(hit,'修订建议',row.suggestion);
        items.append(hit);
      }
      if (!discrepancies.length) return;
      action('pair','发给协同精修改卡文',()=>()=>{
        const note=[t('按以下图文差异核对角色描述，未能确认的细节保留原文。'),summary,...discrepancies.map(row=>
          [t(states[row.status]),row.dimension,row.cardText,row.imageObservation,row.suggestion].join(' · '))].join('\n');
        root.TAImageStudioPanel.close();
        root.NIJANStudio.openPair('character',original.id,{note});
      },true);
      action('redraw','带修正词去绘卷重绘立绘',()=>()=>{
        const correction=[t('按角色描述还原以下外貌细节。'),...discrepancies.map(row=>row.dimension+' · '+row.cardText)].join('\n');
        if (onRedraw) onRedraw(correction);
        else root.TAImageStudioPanel.open({mode:'character',targetId:original.id,opener,prompt:correction});
      });
    }
    get('run').onclick=async()=>{
      if (!mounted() || controller || saving || problem() || !model.configured(profileId)) return;
      const request=controller=new AbortController(), {signal}=request;
      invalidate(); get('status').textContent=t('正在等待模型…');
      try {
        await ready(); signal.throwIfAborted();
        const {mimeType,data,width,height}=image;
        const result=await model.runTask(task,context,{profileId,images:[{mimeType,data,width,height}],signal});
        signal.throwIfAborted();
        if (!alive()) return;
        if (prompt) promptResult(result);
        else if (appearance) appearanceResult(result);
        else consistencyResult(result);
        review.hidden=false;
        get('status').textContent=background.valid()?'':t('sync.staleWork');
        if (mounted()) review.scrollIntoView({block:'nearest'});
        background.finish(get('status').textContent);
      } catch (error) {
        if (!signal.aborted) {report(error);background.fail(get('status').textContent);}
      } finally {controller=null; if (alive()) refresh();}
    };
    get('stop').onclick=()=>{
      background.reset(); controller?.abort(); refresh(); get('status').textContent=t('已停止，原稿已保留。');
    };
    get('close').onclick=close;
    dialog.oncancel=event=>{if (saving) event.preventDefault();};
    function connection() {if (mounted()) {root.TAProfilePicker.refresh(picker,profileId);refresh();}}
    function close() {
      if (!dialog.isConnected) return;
      tools.delete(kind); background.dispose();
      controller?.abort(); root.removeEventListener('quilvori-credential-status',connection);
      dialog.close(); dialog.remove();
      if (!background.hidden && opener?.isConnected && document.activeElement===document.body) opener.focus({preventScroll:true});
    }
    tools.set(kind,{dialog,close,restore:background.restore,running:()=>!!controller || saving});
    dialog.onclose=()=>{if (!background.hidden && !dialog.open) close();};
    dialog.onkeydown=event=>event.stopPropagation();
    document.body.append(dialog); dialog.showModal();
    root.addEventListener('quilvori-credential-status',connection); model.ready.then(connection);
    const choices=[...(options.sources || [])];
    if (portrait) choices.push({dataUrl:portrait,name:avatar.name,label:'用当前头像'});
    const initial=choices.find(source=>!source.manual);
    for (const [index,source] of choices.entries()) {
      const select=()=>load(source.dataUrl,source.name);
      control(get('sources'),'source-'+index,source.label,select);
      if (source===initial) select();
    }
    refresh(); return dialog;
  }
  root.TAVisionCardPanel={open,
    running:()=>[...tools.values()].some(tool=>tool.running()),
    close:()=>tools.forEach(tool=>tool.close()),
    openPrompt:options=>openTool('prompt',options),
    openAppearance:options=>openTool('appearance',options),
    openConsistency:options=>openTool('consistency',options)};
})(globalThis);
