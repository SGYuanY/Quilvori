/* Shared import feedback, editor controls, attached media and JSON editing. */
(function (root) {
  const folded=name=>name.normalize('NFC').toLowerCase();
  // ST replaces a sprite by its entire filename stem, including any variant suffix.
  function stickerKeys(name,file){
    return {original:folded(name),exported:folded(file),stem:folded(file.slice(0,file.lastIndexOf('.')))};
  }
  if(typeof module!=='undefined' && module.exports){
    module.exports={stickerKeys};
    if(!root.TAUI)return;
  }
  const UI = root.TAUI;
  const F = root.TAFormats;
  const Store = root.TAStore;
  const {readImage,commitCurrentLibrary}=UI;

  function showReading(host, title, reading) {
    if (!host) return;
    host.replaceChildren();
    if (!reading) return;
    const eyebrow = document.createElement('p');
    eyebrow.className = 'eyebrow';
    eyebrow.textContent = title;
    host.appendChild(eyebrow);
    const lesson = document.createElement('div');
    host.appendChild(lesson);
    UI.fillLesson(lesson, reading.steps || []);
    const flags = document.createElement('div');
    host.appendChild(flags);
    if (!reading.issues || !reading.issues.length) {
      const ok = document.createElement('p');
      ok.className = 'rx-ok';
      ok.textContent = UI.t('import.clean');
      flags.appendChild(ok);
      return;
    }
    reading.issues.forEach((issue) => {
      const line = document.createElement('p');
      line.className = 'rx-bad';
      line.textContent = String(issue.text || '').includes(issue.where) ? issue.text : `${issue.where}：${issue.text}`;
      flags.appendChild(line);
    });
  }

  function mountChips(host, list, placeholder, onChange, scope) {
    const paint = (focus) => {
      host.innerHTML = `${list.map((item, index) => `<button type="button" class="chip" data-no-translate data-i="${index}">${UI.esc(item)} ×</button>`).join('')}<input class="chip-input" placeholder="${UI.esc(placeholder)}"><small class="ctx-chip-size" data-no-translate>${UI.esc(root.TAContextPanel.sizeText(root.TAContext.estimate(list.join(', '))))}</small>`;
      host.querySelectorAll('.chip').forEach((button) => {
        button.onclick = () => {
          const previous=list.slice();
          list.splice(Number(button.dataset.i), 1);
          paint(false);
          onChange(previous);
          UI.markDirty(...scope);
        };
      });
      const input = host.querySelector('.chip-input');
      input.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        const value = input.value.trim();
        const previous=list.slice();
        if (value && !list.includes(value)) list.push(value);
        paint(true);
        onChange(previous);
        UI.markDirty(...scope);
      });
      if (focus) input.focus();
    };
    paint(false);
  }

  const standardHints = ['钦佩','好笑','愤怒','恼火','赞同','关心','困惑','好奇','渴望','失望','不赞同','厌恶','尴尬','兴奋',
    '害怕','感激','悲痛','喜悦','爱意','紧张','乐观','自豪','恍然大悟','如释重负','懊悔','难过','惊讶','平静'];
  const invalidName='文件名无效，请检查保留字、路径字符和长度。';
  const invalidLabel='标签无效，不能包含路径字符、点或连字符。';
  const duplicateName='文件名或导出名重复，忽略大小写。';
  const invalidImage='图片无效或格式不支持，请使用 PNG、JPEG、GIF、WebP 或 AVIF。';
  const changed='资料库已变化，请重新打开。';
  const escPattern=value=>value.replace(/[.*+?^${}()|[\]\\/]/g,'\\$&');
  const escAlt=value=>value.replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
    .replace(/'/g,'&#39;').replace(/\$/g,'&#36;').replace(/{/g,'&#123;').replace(/}/g,'&#125;');

  function stickerInfo(image){
    const bundle=root.TAStBundle, merge=root.TAStSyncMerge;
    try{
      bundle.segment(image.name);
      if(image.name!==image.name.trim() || /[\u0080-\u009f\ud800-\udfff]/u.test(image.name))throw Error();
      if(!/\.(png|jpe?g|gif|webp|avif)$/i.test(image.name))return {error:'改名后请保留原图片格式。'};
      const suffix=image.name.slice(image.name.lastIndexOf('.')+1).toLowerCase().replace(/^jpg$/,'jpeg');
      if(!image.dataUrl?.slice(0,32).toLowerCase().startsWith('data:image/'+suffix+';base64,')){
        return {error:/^data:image\/(?:png|jpeg|gif|webp|avif);base64,/i.test(image.dataUrl)?'改名后请保留原图片格式。':invalidImage};
      }
    }catch{return {error:invalidName};}
    try{
      const file=bundle.expressionFilename(image),label=merge.expressionLabel(file);
      if(/[-.]|{{|}}/.test(image.label || '') || /{{|}}/.test(file))throw Error();
      return {file,label};
    }catch{return {error:invalidLabel};}
  }

  function inspectFiles(images,forExport){
    const originals=new Map(),exports=new Map(),stems=new Map();
    return images.map(image=>{
      const row=stickerInfo(image);
      if(!row.error){
        const {original,exported,stem}=stickerKeys(image.name,row.file);
        const checks=[[originals,original],[exports,exported]];
        if(forExport)checks.push([stems,stem]);
        for(const [names,key] of checks){
          const other=names.get(key);
          if(other)other.error=row.error=duplicateName;
          else names.set(key,row);
        }
      }
      return row;
    });
  }
  const inspectStickers=images=>inspectFiles(images,true);

  // Each branch captures only the literal "[". ST 1.19 fills unchosen captures
  // with an empty string before evaluating its built-in conditional macros.
  // No untrusted part of a message becomes an HTML attribute or a macro argument.
  function stickerRule(folder,stickers,forExport=false){
    const directory=encodeURIComponent(root.TAStBundle.segment(folder));
    if(!stickers?.length)throw Error('请先添加图片。');
    // Local display rules can still address legacy files by full name.
    // Newly adopted packs must also pass the extensionless sprite check.
    const rows=inspectFiles(stickers,forExport),patterns=[],replacements=[],tags=[];
    const invalid=rows.find(row=>row.error);
    if(invalid)throw Error(invalid.error);
    const labels=root.TAStBundle.stickerTags(rows.map(({file,label},i)=>({file,label:stickers[i].label || label})));
    for(const [index,{file}] of rows.entries()){
      const tag=labels[index];
      tags.push('[表情:'+tag+']');
      const image='<img class="quilvori-sticker" src="/characters/'+directory+'/'+encodeURIComponent(file)+'" alt="'+escAlt(tag)+'">';
      patterns.push('(\\[)(?:表情|sticker):'+escPattern(tag)+'\\]');
      replacements.push(stickers.length===1?image:'{{if::$'+(index+1)+'::'+image+'}}');
    }
    return {tags,findRegex:'/'+patterns.join('|')+'/gi',replaceString:replacements.join(''),
      placement:[2],markdownOnly:true,promptOnly:false,trimStrings:[],substituteRegex:0,disabled:false,
      runOnEdit:true,minDepth:null,maxDepth:null};
  }

  async function chooseStickerEntry(candidates,prompt=stickerPrompt){
    const content=document.createElement('div');
    content.className='stack';
    const select=document.createElement('select'),preview=document.createElement('pre');
    select.dataset.stickerEntry='';
    select.setAttribute('aria-label',UI.t('选择要更新的贴纸条目'));
    select.innerHTML=stickerOptions([['','新建贴纸条目']])+stickerOptions(candidates.map(entry=>
      [entry.id,(entry.comment || UI.t('未命名'))+' · #'+entry.id]),null,true);
    preview.dataset.noTranslate='';
    select.onchange=()=>{preview.textContent=Store.byId(candidates,select.value)?.content ?? '';};
    content.append(select,preview);
    if(!await prompt('选择要更新的贴纸条目',UI.t('无法确认原来的贴纸条目。请选择要覆盖的条目，或新建一条并保留现有内容。'),
        content,'更新贴纸规则'))return false;
    return Store.byId(candidates,select.value);
  }

  // Preview and commit must agree, including a mode change that only pauses a rule.
  function stickerLock(book,entry,changes){
    if(entry?.locked!==true)return null;
    const field=Object.keys(changes).find(key=>!Store.sameValue(entry[key],changes[key]));
    return field?{target:'entry',bookId:book.id,id:entry.id,field,action:'set'}:null;
  }
  function assertStickerWrites(blocked){
    if(blocked.length)throw root.TAWorkLocks?.blocked?.(blocked) ??
      Object.assign(new Error(UI.t('只读锁已开启')),{code:'work-locked',lockedSkipped:blocked});
  }
  // AI adoption stages the same owned entry and script in its candidate library.
  // Its caller commits the binding, images and linked works in one transaction.
  async function linkStickers(pack,character,book,staged=null){
    const live=UI.state.lib;
    let lib=staged?.library ?? live;
    if(staged?.changeMode){
      lib={...lib,worldBooks:stickerModeBooks(lib,pack,pack.mode).worldBooks};
      book=Store.byId(lib.worldBooks,book?.id);
      if(!staged.link)return lib;
    }
    if(!character || !book)throw Error('请先选择目标角色和世界书。');
    const folder=root.TAStBundle.portableStem(character.name,'character');
    if(Store.byId(lib.stickerPacks,pack.id)!==pack || Store.byId(lib.characters,character.id)!==character ||
        Store.byId(lib.worldBooks,book.id)!==book)throw Error(changed);
    const {tags,...rule}=stickerRule(folder,pack.stickers,!!staged);
    const matches=row=>Store.sameId(row.workSource?.stickerPackId,pack.id) &&
      Store.sameId(row.workSource?.characterId,character.id) && Store.sameId(row.workSource?.bookId,book.id);
    const candidates=book.entries.filter(matches),scripts=lib.regexScripts.filter(matches);
    // Share exact entry ownership with mode changes and export. A stale link
    // never authorizes taking over a different, possibly handwritten copy.
    const owned=root.TAStBundle.stickerEntries(lib,book);
    let entry=candidates.find(row=>owned.has(row));
    if(!entry && candidates.length){
      const signature=()=>[pack,character.name,book,lib.regexScripts.filter(matches)];
      const before=structuredClone(signature());
      entry=await chooseStickerEntry(candidates,staged?.prompt);
      if(entry===false)return false;
      if(UI.state.lib!==live || Store.byId(lib.stickerPacks,pack.id)!==pack ||
          Store.byId(lib.characters,character.id)!==character || Store.byId(lib.worldBooks,book.id)!==book ||
          (entry && Store.byId(book.entries,entry.id)!==entry) ||
          scripts.some(script=>Store.byId(lib.regexScripts,script.id)!==script) ||
          !Store.sameValue(before,signature()))throw Error(changed);
    }
    const script=scripts.find(row=>Array.isArray(row.workSource.entryIds) &&
      row.workSource.entryIds.some(id=>Store.sameId(id,entry?.id))) ?? scripts[0];
    const source={stickerPackId:pack.id,characterId:character.id,bookId:book.id};
    const nextEntry={...(entry || root.TAWorldEditor.createEntry()),comment:UI.t('贴纸规则')+' · '+pack.name,
      content:UI.t('sticker.instructions',{tags:tags.join(' ')}),constant:true,enabled:entry?.enabled ?? true,selective:false,
      workSource:{...(entry?.workSource ?? source)}};
    const hit=stickerLock(book,entry,nextEntry);
    if(hit)assertStickerWrites([hit]);
    const id=script?.id ?? 'quilvori-sticker-'+Store.uid();
    const nextScript={...script,id,stId:script?.stId ?? id,scriptName:UI.t('贴纸显示')+' · '+folder+' · '+pack.name,
      ...rule,disabled:script?.disabled ?? false,workSource:{...script?.workSource,...source,entryIds:[nextEntry.id]}};
    // A spelling difference alone is not an edit. A real regeneration
    // records the IDs as stored on the current owners and entry.
    const linkedIds=script?.workSource.entryIds;
    const sameLink=Array.isArray(linkedIds) && linkedIds.length===1 && Store.sameId(linkedIds[0],nextEntry.id);
    if(sameLink && Store.sameValue(nextEntry,entry) && Store.sameValue({...nextScript,workSource:script.workSource},script))
      return staged?lib:undefined;
    if(entry && !entry.locked)Object.assign(nextEntry.workSource,source);
    const replace=(rows,previous,next)=>previous?rows.map(row=>row===previous?next:row):[...rows,next];
    const nextBook={...book,entries:replace(book.entries,entry,nextEntry)};
    const next={...lib,worldBooks:replace(lib.worldBooks,book,nextBook),regexScripts:replace(lib.regexScripts,script,nextScript)};
    if(staged)return next;
    await root.TAHistory.commitWorks(next,[['worldBooks',book]],{reason:'贴纸规则',recordChanges:true});
  }

  function stickerField(key,control){
    return '<label class="field"><span class="field-label">'+UI.esc(UI.t(key))+'</span>'+control+'</label>';
  }
  function stickerOptions(rows,current,raw=false){
    const selected=typeof current==='boolean'?String(current):current;
    return rows.map(([value,label])=>'<option value="'+UI.esc(value)+'"'+(Store.sameId(selected,value)?' selected':'')+
      (raw?' data-no-translate':'')+'>'+UI.esc(raw?label:UI.t(label))+'</option>').join('');
  }
  function stickerButton(id,label,primary=false){
    return '<button type="button" class="btn btn-small'+(primary?' btn-primary':'')+'" '+id+'>'+UI.esc(UI.t(label))+'</button>';
  }
  function stickerPrompt(title,body,content,confirm){
    const action='sticker-confirm';
    const result=UI.ask({title:UI.t(title),body,content,actions:[
      {id:'cancel',label:UI.t('取消')},{id:action,label:UI.t(confirm),kind:'btn-primary'}]});
    const note=document.querySelector('#modal-root .modal > p');
    if(note)note.dataset.noTranslate='';
    return result.then(value=>value===action);
  }

  async function cropStickers(images){
    const studio=root.TAPortraitStudio,content=document.createElement('div');
    content.className='sticker-crop';
    const list=images.map((image,index)=>[index,image.name]);
    const select=(key,rows,value,raw)=>'<select data-crop="'+key+'">'+stickerOptions(rows,value,raw)+'</select>';
    const slider=key=>'<input type="range" data-crop="'+key+'" min="'+(key==='zoom'?1:-1)+'" max="'+(key==='zoom'?4:1)+'" step="0.01" value="'+(key==='zoom'?1:0)+'">';
    content.innerHTML='<canvas width="320" height="240"></canvas><div class="stack">'+
      stickerField('文件名',select('image',list,0,true))+
      stickerField('裁剪比例',select('aspect',[['free','保持原比例'],['1:1','1:1'],['2:3','2:3'],['3:4','3:4']],'free'))+
      stickerField('输出档位',select('tier',[['original','原画质（最长边 1600 px）'],['standard','标准（≤ 1 MB）'],['compact','紧凑（≤ 500 KB）']],'standard'))+
      stickerField('缩放',slider('zoom'))+stickerField('水平偏移',slider('offsetX'))+stickerField('垂直偏移',slider('offsetY'))+
      stickerButton('data-crop="reset"','居中复位')+'</div>';
    const field=key=>content.querySelector('[data-crop="'+key+'"]'),canvas=content.querySelector('canvas');
    const params=bitmap=>({naturalWidth:bitmap.width,naturalHeight:bitmap.height,aspect:field('aspect').value,
      zoom:+field('zoom').value,offsetX:+field('offsetX').value,offsetY:+field('offsetY').value});
    function draw(surface,bitmap,rect,width,height){
      surface.width=width;surface.height=height;
      surface.getContext('2d').drawImage(bitmap,rect.sx,rect.sy,rect.sw,rect.sh,0,0,width,height);
    }
    async function decode(image){
      if(!root.TAPlaytest.safeExpression(image))throw Error(invalidImage);
      const bytes=Uint8Array.from(atob(image.dataUrl.split(',')[1]),c=>c.charCodeAt(0));
      try{return await createImageBitmap(new Blob([bytes]));}catch{throw Error(invalidImage);}
    }
    let preview=await decode(images[0]),request=0;
    function paint(){
      const rect=studio.computeCropRect({...params(preview),maxSide:480});
      draw(canvas,preview,rect,rect.width,rect.height);
    }
    content.oninput=paint;
    field('reset').onclick=()=>{field('zoom').value=1;field('offsetX').value=field('offsetY').value=0;paint();};
    field('image').onchange=async()=>{
      const pending=++request;
      try{
        const next=await decode(images[+field('image').value]);
        if(pending!==request){next.close();return;}
        preview.close();preview=next;paint();
      }catch(error){UI.toast(UI.t(error.message),{kind:'error'});}
    };
    try{
      paint();
      if(!await stickerPrompt('规格裁剪与压缩',UI.t('sticker.crop',{count:images.length})+' '+
          UI.t('更改会应用到所有使用这套表情的作品。裁剪会覆盖原图，动图只保留第一帧。'),content,images.length>1?'批量裁剪':'裁剪此图'))return;
    }finally{request++;preview.close();}
    const result=[],surface=new OffscreenCanvas(1,1);
    for(const image of images){
      const bitmap=await decode(image);
      try{
        const input=params(bitmap),rect=studio.computeCropRect(input),plan=studio.planOutputs(input,field('tier').value);
        let encoded;
        for(const {width,height} of plan.sizes){
          draw(surface,bitmap,rect,width,height);
          const blob=await surface.convertToBlob({type:'image/png'});
          if(blob.size<=plan.limit){encoded=await UI.readDataUrl(blob);break;}
        }
        if(!encoded)throw Error('portrait.encode');
        result.push({...image,name:image.name.replace(/\.[^.]+$/,'')+'.png',dataUrl:encoded});
      }finally{bitmap.close();}
    }
    return result;
  }


  function stickerModeBooks(lib,pack,mode){
    const targets=[],blocked=[];
    const worldBooks=lib.worldBooks.map(book=>{
      const owned=root.TAStBundle.stickerEntries(lib,book);
      let edited=false;
      const change=(entry,patch)=>{
        const hit=stickerLock(book,entry,patch);
        if(hit)blocked.push(hit);
        edited=true;
        return {...entry,...patch};
      };
      const entries=book.entries.map(entry=>{
        const source=entry.workSource;
        if(!owned.has(entry) || !Store.sameId(source.stickerPackId,pack.id))return entry;
        if(mode==='sprites'){
          if(entry.enabled===false)return entry;
          return change(entry,{enabled:false,workSource:{...source,stickerPaused:true}});
        }
        if(source.stickerPaused!==true)return entry;
        const workSource={...source};
        delete workSource.stickerPaused;
        return change(entry,{enabled:true,workSource});
      });
      if(!edited)return book;
      targets.push(['worldBooks',book]);
      return {...book,entries};
    });
    assertStickerWrites(blocked);
    return {worldBooks,targets};
  }

  function mountSticker(stage,owner){
    const host=stage.querySelector('#sticker-host');
    if(!host)return;
    const lib=UI.state.lib,world=UI.state.route==='lore',collection=world?'worldBooks':'characters';
    const packs=lib.stickerPacks ?? [],pack=Store.byId(packs,owner?.stickerPackId),images=pack?.stickers || [];
    const {t,esc}=UI,query=selector=>host.querySelector(selector);
    const standard=root.TAStSyncMerge.ST_DEFAULT_EXPRESSIONS;
    const options=standard.map((label,index)=>[label,label+' · '+t(standardHints[index])]);
    const modes=[['sprites','原生立绘差分'],['chat','聊天内嵌表情包'],['both','立绘和聊天同时启用']];
    const works=(rows,selected)=>{
      const names=root.TAWorkRelations.duplicateNames(rows);
      return stickerOptions(rows.map(item=>[item.id,root.TAWorkPage.itemLabel(item,names)]),Store.byId(rows,selected)?.id,true);
    };
    const prior=pack && lib.regexScripts.find(script=>Store.sameId(script.workSource?.stickerPackId,pack.id) &&
      Store.sameId(world?script.workSource?.bookId:script.workSource?.characterId,owner?.id))?.workSource;
    const linked=world && pack?lib.characters.filter(card=>Store.sameId(card.stickerPackId,pack.id) ||
      Store.sameId(card.embeddedBookId ?? card.source?.embeddedBookId,owner?.id)):[];
    const selected=world?prior?.characterId ?? (linked.length===1?linked[0].id:null):
      owner?.embeddedBookId ?? owner?.source?.embeddedBookId ?? prior?.bookId;
    const nameField=(key,value)=>'<input type="text" data-no-translate data-sticker-'+key+' value="'+esc(value)+'" autocomplete="off" spellcheck="false">';
    const mode=pack?.mode ?? 'sprites';
    const unchanged=stickerOptions([['','沿用酒馆设置']]);
    const thumbnail=(image,index)=>'<article data-sticker-index="'+index+'">'+
      '<figure><img loading="lazy" decoding="async" alt="" data-no-translate></figure>'+
      stickerField('文件名',nameField('name',image.name))+
      stickerField('表情标签',nameField('label',image.label))+
      stickerField('一键映射标准表情','<select data-sticker-standard>'+stickerOptions([['','请选择标准表情']])+stickerOptions(options,null,true)+'</select>')+
      '<output data-sticker-kind></output><div class="help">'+esc(t('实际导出文件名'))+' · <span data-sticker-file data-no-translate></span></div>'+
      '<small role="alert" data-sticker-error></small><div class="row">'+stickerButton('data-sticker-crop','裁剪此图')+
      stickerButton('data-sticker-delete','删除此图')+'</div></article>';
    host.innerHTML='<section class="paper stack sticker-workshop"><h3>'+esc(t('表情包与差分工坊'))+'</h3>'+
      '<div class="sticker-controls">'+stickerField('使用的一套','<select id="pack-select">'+
        stickerOptions([['','不使用']])+works(packs,pack?.id)+'</select>')+
      (pack?stickerField('表情模式','<select id="pack-mode">'+stickerOptions(modes,mode)+'</select>'):'')+
      '<div class="row">'+stickerButton('id="pack-new"','新建一套')+stickerButton('id="pack-export"','导出表情文件夹')+'</div>'+
      stickerButton('data-act="image-expressions" aria-haspopup="dialog"','AI 批量生成表情/贴纸',true)+'</div>'+
      '<div class="sticker-drop" data-sticker-drop>'+stickerButton('id="pack-add"','加入图片',true)+
      '<span>'+esc(t('将多张图片拖到这里，或点击加入图片。'))+'</span></div>'+
      (pack?'<div class="sticker-controls" data-sprite-settings>'+
        stickerField('回退表情','<select id="pack-fallback">'+unchanged+'</select>')+
        stickerField('仅使用可用表情','<select id="pack-filter">'+unchanged+stickerOptions([['true','启用过滤'],['false','停用过滤']],pack.filterAvailable)+'</select>')+
      '</div><div data-chat-settings><div class="sticker-controls">'+
        stickerField(world?'目标角色':'目标世界书','<select id="pack-target">'+stickerOptions([['','不选用']])+
          works(world?lib.characters:lib.worldBooks,selected)+'</select>')+
        stickerButton('id="pack-generate"','生成/更新配套贴纸规则与显示正则',true)+'</div>'+
        '<p class="help">'+esc(t('添加、改名或删除后，请重新生成贴纸规则。'))+
          (images.length>1?' '+esc(t('多图贴纸需要酒馆默认启用的新版宏引擎。')):'')+'</p></div>'+
      '<div class="row"><span class="help">'+esc(t('表情标签留空时使用文件名。连字符或点后面的部分会保留为差分后缀。'))+'</span>'+
        stickerButton('id="pack-crop-all"','批量裁剪')+'</div>'+
      '<div class="sticker-gallery">'+images.map(thumbnail).join('')+'</div>':'')+'</section>';

    function refresh(){
      if(!host.isConnected)return;
      const scroll=stage.scrollTop,open=host.closest('details')?.open;
      UI.renderStage();
      const details=stage.querySelector('#sticker-host')?.closest('details');
      if(open && details)details.open=true;
      stage.scrollTop=scroll;
    }
    function notify(){
      UI.markDirty('stickerPacks',pack.id);
      stage.querySelector('#st-bundle')?.dispatchEvent(new CustomEvent('quilvori:stickers-changed'));
    }
    let busy=false,invalid=false;
    const guarded=handler=>async()=>{
      if(busy)return;
      busy=true;host.setAttribute('aria-busy','true');
      try{await handler();}
      catch(error){UI.toast(t(error.message),{kind:'error'});}
      finally{busy=false;host.removeAttribute('aria-busy');}
    };
    const opener=query('[data-act="image-expressions"]');
    opener.onclick=guarded(async()=>{
      if(!owner)throw Error('先选定一张卡或一本书');
      if(invalid)throw Error('请先修正标记有误的图片。');
      await root.TAImageExpressionPanel.open({collection,targetId:owner.id,otherId:query('#pack-target')?.value,opener});
    });
    query('#pack-select').onchange=event=>{
      if(!owner){UI.toast(t('先选定一张卡或一本书'));return;}
      owner.stickerPackId=Store.byId(packs,event.target.value)?.id ?? null;
      UI.markDirty(collection,owner.id);refresh();
    };
    query('#pack-new').onclick=guarded(async()=>{
      if(!owner)throw Error('先选定一张卡或一本书');
      const expected=owner.stickerPackId;
      const content=document.createElement('div');
      content.innerHTML=stickerField('表情包名称',nameField('pack',t('一套表情')));
      const input=content.querySelector('input');
      const pending=stickerPrompt('新建一套',t('一套可以同时挂到人物卡和世界书。没选的话，导出只有卡和世界书。'),content,'新建一套');
      input.select();
      if(!await pending || !input.value.trim())return;
      await commitCurrentLibrary(candidate=>{
        const current=Store.byId(candidate[collection],owner.id);
        if(!current || ((Store.idKey(expected)!==undefined || Store.idKey(current.stickerPackId)!==undefined) &&
            !Store.sameId(current.stickerPackId,expected)))throw Error(changed);
        const next={id:Store.uid('pack'),name:input.value.trim(),mode:'sprites',stickers:[]};
        (candidate.stickerPacks ??= []).push(next);current.stickerPackId=next.id;
      });
      refresh();
    });
    query('#pack-export').onclick=()=>{
      if(!pack){UI.toast(t('这张卡或这本书没有表情包'));return;}
      if(host.querySelector('input:invalid')){UI.toast(t('请先修正标记有误的图片。'));return;}
      return exportStickerFiles(pack,owner.name || pack.name);
    };
    async function add(files){
      if(!pack)throw Error('先选定一套表情包');
      if(!files?.length)return;
      const additions=[];
      if(files.length>root.TAStBundle.maxFiles || files.reduce((n,file)=>n+file.size,0)>root.TAStBundle.maxBytes)
        throw Error('资源包最多支持 4096 个文件、256 MiB');
      for(const file of files){
        const image={name:file.name,dataUrl:await readImage(file)};
        const error=stickerInfo(image).error;
        if(error || !root.TAPlaytest.safeExpression(image))throw Error(file.name+' · '+t(error || invalidImage));
        additions.push(image);
      }
      await commitCurrentLibrary(candidate=>{
        const current=Store.byId(candidate.stickerPacks,pack.id);
        if(!current || !Store.byId(candidate[collection],owner.id))throw Error(changed);
        const previous=current.stickers || [],all=[...previous,...additions];
        const conflict=inspectStickers(all).slice(previous.length).find(row=>row.error);
        if(conflict)throw Error(conflict.error);
        current.stickers=all;
      });
      refresh();
    }
    query('#pack-add').onclick=guarded(async()=>{
      if(!pack)throw Error('先选定一套表情包');
      await add(await UI.pickFile('image/png,image/jpeg,image/gif,image/webp,image/avif',true));
    });
    const drop=query('[data-sticker-drop]');
    host.ondragover=event=>{event.preventDefault();event.stopPropagation();drop.classList.add('hot');};
    host.ondragleave=event=>{event.stopPropagation();if(!host.contains(event.relatedTarget))drop.classList.remove('hot');};
    host.ondrop=event=>{
      event.preventDefault();event.stopPropagation();drop.classList.remove('hot');
      const files=Array.from(event.dataTransfer?.files || []);
      return guarded(()=>add(files))();
    };
    if(!pack)return;
    const target=query('#pack-target'),fallback=query('#pack-fallback');
    if(!world)stage.querySelector('#attach-book')?.addEventListener('change',event=>{
      target.value=event.target.value;
      target.dispatchEvent(new Event('change'));
    });
    const tiles=Array.from(host.querySelectorAll('[data-sticker-index]'),(tile,index)=>{
      const image=images[index],safe=root.TAPlaytest.safeExpression(image);
      const preview=tile.querySelector('img');
      if(safe)preview.src=UI.imageUrl(image);else preview.hidden=true;
      const name=tile.querySelector('[data-sticker-name]'),label=tile.querySelector('[data-sticker-label]');
      const mapping=tile.querySelector('[data-sticker-standard]');
      name.oninput=label.oninput=()=>validate(true);
      mapping.onchange=()=>{label.value=mapping.value;validate(true);};
      tile.querySelector('[data-sticker-delete]').onclick=guarded(()=>revise(index,true));
      tile.querySelector('[data-sticker-crop]').onclick=guarded(()=>revise(index,false));
      return {tile,image,name,label,safe};
    });
    function validate(save=false){
      const draft=tiles.map(({image,name,label})=>{
        const next={...image,name:name.value};
        if(label.value)next.label=label.value;
        else if(next.label)delete next.label;
        return next;
      });
      const entries=inspectStickers(draft);
      invalid=false;
      for(const [index,{tile,name,label,safe}] of tiles.entries()){
        const row=entries[index],problem=row.error || (!safe?invalidImage:'');
        const text=problem?t(problem):'';
        invalid ||= !!problem;
        tile.querySelector('[data-sticker-error]').textContent=text;
        tile.querySelector('[data-sticker-file]').textContent=row.file || '—';
        tile.dataset.invalid=String(!!problem);
        name.setCustomValidity(row.error && row.error!==invalidLabel?text:'');
        label.setCustomValidity(row.error===invalidLabel?text:'');
        label.placeholder=row.label || '';
        const kind=tile.querySelector('[data-sticker-kind]');
        kind.textContent=!row.label?'':t(standard.includes(row.label)?'ST 标准标签':
          pack.mode==='chat'?'自定义标签（仅聊天）':'自定义标签（同步时自动注册）');
        kind.dataset.standard=String(standard.includes(row.label));
      }
      if(save){
        // Bad legacy images remain untouched and must not block an unrelated
        // rename. Check the final names against both saved and edited rows.
        const final=inspectStickers(draft.map((row,i)=>entries[i].error?images[i]:row));
        let edited=false;
        for(const [index,row] of draft.entries()){
          const image=images[index];
          if(entries[index].error || final[index].error || (image.name===row.name && image.label===row.label))continue;
          edited=true;image.name=row.name;
          if(row.label!=null)image.label=row.label;else delete image.label;
        }
        if(edited)notify();
      }
      const labels=new Set(entries.flatMap(row=>row.label?[row.label]:[]));
      const selected=pack.fallbackExpression && folded(pack.fallbackExpression);
      if(selected)labels.add(selected);
      fallback.innerHTML=unchanged+stickerOptions(Array.from(labels,label=>[label,label]),selected,true);
    }
    function showMode(){
      query('[data-sprite-settings]').hidden=pack.mode==='chat';
      query('[data-chat-settings]').hidden=!['both','chat'].includes(pack.mode);
      validate();
    }
    query('#pack-mode').onchange=async event=>{
      // The mode and all affected books must be saved together or remain unchanged.
      try{
        if(UI.state.lib!==lib || Store.byId(lib.stickerPacks,pack.id)!==pack)throw Error(changed);
        const mode=event.target.value,{worldBooks,targets}=stickerModeBooks(lib,pack,mode);
        if(!targets.length){pack.mode=mode;showMode();notify();return;}
        const stickerPacks=packs.map(row=>row===pack?{...pack,mode}:row);
        await root.TAHistory.commitWorks({...lib,stickerPacks,worldBooks},targets,{reason:'表情模式',recordChanges:true});
        refresh();
      }catch(error){
        event.target.value=pack.mode ?? 'sprites';
        UI.toast(t(error.message),{kind:'error'});
      }
    };
    fallback.onchange=()=>{
      if(fallback.value)pack.fallbackExpression=fallback.value;else delete pack.fallbackExpression;
      notify();
    };
    query('#pack-filter').onchange=event=>{
      if(!event.target.value)delete pack.filterAvailable;else pack.filterAvailable=event.target.value==='true';
      notify();
    };
    async function revise(index,remove){
      const snapshot=structuredClone(images);
      if(remove){
        if(!await stickerPrompt('删除此图',t('sticker.delete',{name:snapshot[index].name}),null,'删除此图'))return;
      }else if(!images.length)throw Error('请先添加图片。');
      else if(index===null?invalid:tiles[index].tile.dataset.invalid==='true')throw Error('请先修正标记有误的图片。');
      const updated=remove?[]:await cropStickers(index===null?snapshot:[snapshot[index]]);
      if(!updated)return;
      await commitCurrentLibrary(candidate=>{
        const current=Store.byId(candidate.stickerPacks,pack.id);
        if(!current || !Store.sameValue(current.stickers,snapshot))throw Error(changed);
        if(index===null)current.stickers=updated;else current.stickers.splice(index,1,...updated);
        const conflict=!remove && inspectStickers(current.stickers).find((row,i)=>(index===null || i===index) && row.error);
        if(conflict)throw Error(conflict.error);
      });
      refresh();
    }
    query('#pack-crop-all').onclick=guarded(()=>revise(null,false));
    query('#pack-generate').onclick=guarded(async()=>{
      // Keep local rule repair available for an imported pack that already
      // has a stem collision. Never use a rejected edit or damaged image.
      // stickerRule still validates every original name and full export path.
      if(invalid && tiles.some(({name,label,image,safe})=>!safe || name.value!==image.name ||
          label.value!==(image.label ?? '')))throw Error('请先修正标记有误的图片。');
      const card=world?Store.byId(lib.characters,target.value):owner;
      const book=world?owner:Store.byId(lib.worldBooks,target.value);
      if(await linkStickers(pack,card,book)===false)return;
      refresh();UI.toast(t('已更新世界书条目与显示正则。'),{kind:'success'});
    });
    showMode();
  }


  async function exportStickerFiles(pack, characterName, cardReceipt) {
    const transaction = cardReceipt?.transaction ?? root.TASystemMessagePanel?.beginExport();
    const filename = cardReceipt?.filename || pack.name;
    const report = (message, kind) => {
      UI.showExport(filename, [cardReceipt?.message, message].filter(Boolean).join(' '),transaction);
      UI.toast(message, {kind,transaction,showDetails:true});
    };
    const stickers = pack.stickers || [];
    if (!stickers.length) {
      report(UI.t('这套表情包里还没有图片。'), 'info');
      return;
    }
    const failureText = err => {
      const key = {
        'invalid-expression-folder':'请先设置人物卡文件夹，再导出表情。',
        'invalid-expression-name':'export.expressionData','invalid-expression-export':'export.expressionData',
        'duplicate-expression-name':'export.expressionData','invalid-expression-image':'export.expressionData',
        'unsafe-expression-file':'export.expressionTarget','invalid-expression-path':'export.expressionTarget',
        'expression-changed':'export.expressionChanged','expression-busy':'export.expressionBusy',
        'expression-filesystem':'export.expressionFilesystem','expression-recovery':'export.expressionRecovery',
      }[err?.code];
      return key ? UI.t(key,{path:err.recovery || err.file || characterName}) : UI.t(err?.reason || err?.message || 'write-failed');
    };
    try {
      const files = root.TAStBundle.expressionFiles(characterName,stickers.map(image=>
        image.label || pack.mode && !stickerInfo(image).error?{...image,name:root.TAStBundle.expressionFilename(image)}:image));
      if (root.nijanDesktop) {
        const paths = await root.nijanDesktop.getPaths();
        if (!paths?.cards) {
          report(UI.t('请先设置人物卡文件夹，再导出表情。'), 'warning');
          return;
        }
        const dest = await root.nijanDesktop.writeExpressions({folder:paths.cards,character:characterName,files,lang:root.TAI18n?.prefs.lang});
        if (!dest || dest.canceled) {
          report(UI.t('已取消表情导出。'), 'info');
          return;
        }
        if(dest.ok===false){
          report(UI.t('export.expressionsFailed',{reason:failureText(dest)}),'error');
          return;
        }
        const written=UI.t('export.expressionsWritten',{count:files.length,path:dest.directory || dest});
        report(dest.cleanup?written+' '+UI.t('export.expressionCleanup',{path:dest.cleanup}):written,dest.cleanup?'warning':'success');
        return;
      }
      for (const sticker of files) {
        const link = document.createElement('a');
        link.href = sticker.dataUrl;
        link.download = sticker.name;
        document.body.appendChild(link);
        try { link.click(); } finally { link.remove(); }
      }
      report(UI.t('export.expressionsRequested', {count:files.length, path:`characters/${characterName}/`}), 'info');
    } catch (error) {
      if (error.name === 'AbortError') report(UI.t('已取消表情导出。'), 'info');
      else report(UI.t('export.expressionsFailed', {reason:failureText(error)}), 'error');
    }
  }

  function mountJson(stage, kind, owner) {
    const host = stage.querySelector('#json-host');
    if (!host || !owner || !root.TAI18n || !root.TAI18n.prefs.jsonMode) { if (host) host.innerHTML = ''; return; }
    const collection = kind === 'card' ? 'characters' : 'worldBooks';
    const serialize = work => kind === 'card' ? F.characterToCard(work,null) : F.bookToWorldInfo(work);
    const identities=work=>kind==='card'?null:work.entries.map(entry=>[Store.idKey(entry.id),entry.stUid,entry.workSource]);
    const data = serialize(owner), before = JSON.stringify([data,identities(owner)]);
    host.innerHTML = `<details class="paper"><summary>JSON 互转</summary><textarea id="json-box" rows="8">${UI.esc(JSON.stringify(data, null, 2))}</textarea><button type="button" class="btn" id="json-back">从 JSON 转回</button></details>`;
    host.querySelector('#json-back').onclick = async () => {
      try {
        const raw = host.querySelector('#json-box').value;
        const lib = UI.state.lib, current = Store.byId(lib[collection],owner.id);
        if (!current || !Store.sameId(current.id,owner.id) || JSON.stringify([serialize(current),identities(current)]) !== before) {
          throw new Error(UI.t('资料库已变化，请重新打开。'));
        }
        const target = structuredClone(current);
        const next = {...lib,[collection]:lib[collection].map(row=>row===current ? target : row)};
        let scopes = [[collection,current.id]];
        if (kind === 'card') {
          const {card} = root.TAFolderImport.parseCard({name:'card.json'},new TextEncoder().encode(raw));
          if (card.book) {
            const companion = root.TAFolderImport.makeBook(card.book,card.name+' · '+UI.t('世界书'),true);
            next.worldBooks = [companion,...lib.worldBooks]; card.embeddedBookId = companion.id;
            scopes = undefined;
          }
          delete card.book;
          // Native JSON intentionally has no authority over local locks.
          const locks=F.lockedFields(current.lockedFields);
          if(locks.some(key=>!Store.sameValue(data.data[key],card[key])))
            throw Error(UI.t('已锁定，点击解锁后手改'));
          Object.assign(target,card);
          if(locks.length){
            target.lockedFields=locks;
            for(const key of locks)if(Object.hasOwn(current,key))target[key]=current[key];else delete target[key];
          }
        } else {
          const prior = new Map(F.entryNumbers(target.entries).map((uid,index)=>[uid,target.entries[index]]));
          const book = F.worldInfoToBook(JSON.parse(raw),owner.name);
          // JSON carries native UIDs, never authority to manage a local rule.
          // Reject ambiguous matches on either side, including 0 and "0".
          function duplicates(keys){
            const seen=new Set(),repeated=new Set();
            for(const key of keys)if(key!==undefined){
              if(seen.has(key))repeated.add(key);
              seen.add(key);
            }
            return repeated;
          }
          const repeated=duplicates(book.entries.map(entry=>entry.stUid));
          const duplicateSource=duplicates(target.entries.map(entry=>Store.idKey(entry.stUid)));
          const duplicateIds=duplicates(target.entries.map(entry=>Store.idKey(entry.id)));
          book.entries = book.entries.map(entry => {
            const previous = prior.get(entry.stUid);
            prior.delete(entry.stUid);
            // Standalone World Info omits embedded-only fields unless it includes originalData.
            if (previous?.stEmbedded && !current.stOriginalData) {
              entry.stEmbedded = {...previous.stEmbedded,...entry.stEmbedded};
            }
            const trusted=previous?.workSource && !repeated.has(entry.stUid) && Store.idKey(previous.id)!==undefined &&
              !duplicateIds.has(Store.idKey(previous.id)) && !duplicateSource.has(Store.idKey(previous.stUid)) &&
              Store.sameId(previous.workSource.bookId,current.id);
            return {...entry,id:previous?.id ?? Store.uid('lore'),...(previous?.graphSource ? {graphSource:previous.graphSource} : {}),
              ...(trusted?{workSource:previous.workSource}:{})};
          });
          const protectedRows=current.entries.filter(entry=>entry.locked===true);
          if(protectedRows.length){
            const revised=F.bookToWorldInfo(book),indexed=new Map(book.entries.map(row=>[Store.idKey(row.id),row]));
            for(const row of protectedRows){
              const edited=indexed.get(Store.idKey(row.id));
              if(!edited || !Store.sameValue(data.entries[edited.stUid],revised.entries[edited.stUid]))
                throw Error(UI.t('已锁定，点击解锁后手改'));
              Object.assign(edited,structuredClone(row));
            }
          }
          Object.assign(target,book);
        }
        await root.TAHistory.commitWorks(next,[[collection,current]],{reason:'JSON 互转前',scopes});
        UI.renderStage();
      } catch (error) { UI.toast(error.message || '这份 JSON 转不回来'); }
    };
  }

  function paintFindings(host, findings) {
    if (!host) return;
    const buckets = { empty: [], name: [], rule: [], model: [] };
    findings.forEach((item) => {
      const title = String(item.title || '');
      const bucket = item.evidence ? 'model' : /空|empty/i.test(title) ? 'empty' : /名|typo|发色|瞳/i.test(title) ? 'name' : /模型|语义/.test(title) ? 'model' : 'rule';
      buckets[bucket].push(item);
    });
    const block = (key, label) => `<section><h4>${UI.t(label)}</h4>${buckets[key].length ? buckets[key].map((item) => `<p><strong>${UI.esc(UI.t(item.severity === 'error' ? '冲突' : item.severity === 'warn' ? '存疑' : '备注'))}</strong> ${UI.esc(UI.t(item.title))}${item.entry ? ` · ${UI.esc(item.entry)}` : ''}${item.place ? ` · ${UI.esc(item.place)}` : ''}。${UI.esc(item.detail || '')}</p>`).join('') : `<p class="help">${UI.t('这里还没有。')}</p>`}</section>`;
    host.innerHTML = `${block('empty', '空栏')}${block('name', '名字与笔误')}${block('rule', '恒定规矩')}${block('model', '模型判断')}`;
  }

  async function runPersona(host, character, bookId) {
    if (!character) { UI.toast('先有一张角色卡'); return; }
    const findings = F.checkConsistency(UI.state.lib, character.id, bookId ?? null);
    paintFindings(host, findings);
  }

  async function fillGaps(character) {
    if (!character) { UI.toast('先有一张角色卡'); return; }
    root.NIJANOrganizePanel.open({ kind: 'character', cardId: character.id });
  }

  function mountAiBar(stage, page) {
    if (!stage || stage.querySelector('.ai-toolbar')) return;
    const host = document.createElement('section');
    host.className = 'paper stack ai-toolbar';
    const cards = UI.state.lib.characters || [];
    const books = UI.state.lib.worldBooks || [];
    host.innerHTML = `<div class="row"><label class="field"><span class="field-label">${UI.t('角色卡')}</span><select data-logic-card>${cards.map((item) => `<option value="${UI.esc(item.id)}"${Store.sameId(item.id,UI.state.sel.character) ? ' selected' : ''}>${UI.esc(item.name || '未命名')}</option>`).join('')}</select></label><label class="field"><span class="field-label">${UI.t('世界书')}</span><select data-logic-book>${books.map((item) => `<option value="${UI.esc(item.id)}"${Store.sameId(item.id,UI.state.sel.book) ? ' selected' : ''}>${UI.esc(item.name || '未命名')}</option>`).join('')}</select></label></div><div class="row"><button type="button" class="btn" data-ai="persona">${UI.t('本地规则检查')}</button><button type="button" class="btn" data-ai="logic">${UI.t('AI 逻辑与人设检查')}</button><button type="button" class="btn" data-ai="gaps">${UI.t(page === 'book' ? 'AI 整理条目' : '整理分栏')}</button></div><p class="model-progress"></p><div class="ai-check-grid" data-ai-out></div>`;
    const toolbar = stage.querySelector('.toolbar');
    if (toolbar) toolbar.insertAdjacentElement('afterend', host);
    else stage.prepend(host);
    host.querySelectorAll('[data-logic-card], [data-logic-book]').forEach((select) => UI.enhanceSelect(select));
    const out = host.querySelector('[data-ai-out]');
    const chosenCard = () => UI.charById(host.querySelector('[data-logic-card]').value);
    const chosenBook = () => Store.byId(UI.state.lib.worldBooks,host.querySelector('[data-logic-book]').value);
    const progress = host.querySelector('.model-progress');
    host.querySelector('[data-ai="persona"]').onclick = () => {
      progress.textContent = UI.t('正在检查…');
      const card = chosenCard();
      const book = chosenBook();
      runPersona(out, card, book && book.id);
      progress.textContent = UI.t('检查写完了');
    };
    const syncTask = root.TATaskActivity.bindReview(host,{
      button:host.querySelector('[data-ai="logic"]'),progress,output:out,
      source:()=>({card:root.NIJANStudio.cardContent(chosenCard()),book:root.NIJANStudio.bookContent(chosenBook())})
    });
    // The review can target other works without retargeting the editor underneath it.
    host.querySelector('[data-logic-card]').addEventListener('change',syncTask);
    host.querySelector('[data-logic-book]').addEventListener('change',syncTask);
    host.querySelector('[data-ai="gaps"]').onclick = () => {
      progress.textContent = '';
      if (page === 'book') {
        const book = chosenBook();
        if (book) root.NIJANOrganizePanel.open({ kind: 'world', bookId: book.id });
        else UI.toast('先选一本世界书');
      } else fillGaps(chosenCard()).catch((error) => UI.toast(error.message));
    };
  }

  root.TAWorkEditorTools = {showReading,mountChips,mountSticker,stickerRule,exportStickerFiles,mountJson,mountAiBar,
    inspectStickers,linkStickers,stickerKeys,stickerLock,assertStickerWrites};
})(globalThis);
