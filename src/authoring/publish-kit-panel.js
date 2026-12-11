(function(root) {
  'use strict';
  // Wrap by grapheme, preferring word boundaries when a line contains spaces.
  function textBlock(ctx,value,x,y,width,maxLines,leading) {
    const source=String(value ?? '').trim().replace(/\r\n?/g,'\n');
    const sample=source.slice(0,4096), lines=[];
    let line='', truncated=sample.length<source.length;
    for (const {segment} of new Intl.Segmenter(undefined,{granularity:'grapheme'}).segment(sample)) {
      if (segment==='\n') {lines.push(line);line='';}
      else if (line && ctx.measureText(line+segment).width>width) {
        const space=line.lastIndexOf(' ');
        if (space>line.length/2) {lines.push(line.slice(0,space));line=line.slice(space+1)+segment;}
        else {lines.push(line);line=segment.trimStart();}
      } else line+=segment;
      if (lines.length===maxLines) {truncated=true;break;}
    }
    if (lines.length<maxLines && line) lines.push(line);
    if (truncated && lines.length) {
      const last=Array.from(lines.pop().trimEnd());
      while (last.length && ctx.measureText(last.join('')+'…').width>width) last.pop();
      lines.push(last.join('')+'…');
    }
    lines.forEach((row,i)=>ctx.fillText(row,x,y+i*leading,width));
  }
  function drawPoster(canvas,card,stats,portrait,theme,t) {
    const ctx=canvas.getContext('2d'), light=theme==='paper';
    const paper=light?'#f6efdf':'#171e2b', ink=light?'#30291f':'#f8f2e8';
    const accent=light?'#7e5427':'#e4bd80', panel=light?'#e9ddc6':'#283344';
    ctx.fillStyle=paper;ctx.fillRect(0,0,960,1280);
    ctx.strokeStyle=accent;ctx.lineWidth=2;ctx.strokeRect(27,27,906,1226);
    ctx.fillStyle=panel;ctx.fillRect(55,58,410,532);
    ctx.textBaseline='top';
    if (portrait) {
      const rect=root.TAPortraitStudio.computeCropRect({naturalWidth:portrait.width,naturalHeight:portrait.height,aspect:'free'});
      const w=Math.min(rect.sw,rect.sh*410/532), h=Math.min(rect.sh,rect.sw*532/410);
      ctx.drawImage(portrait,(rect.sw-w)/2,(rect.sh-h)/2,w,h,55,58,410,532);
    } else {
      ctx.fillStyle=accent;ctx.font='104px serif';ctx.textAlign='center';
      ctx.fillText(Array.from(card.name || '◇')[0],260,267,350);ctx.textAlign='left';
    }
    function block(value,x,y,width,lines,leading,font,color=ink) {
      ctx.font=font;ctx.fillStyle=color;textBlock(ctx,value,x,y,width,lines,leading);
    }
    block(t('角色规格'),501,68,398,1,30,'24px sans-serif',accent);
    block(card.name || '—',501,126,393,3,63,'bold 54px serif');
    block(t('发布署名'),501,343,394,1,25,'21px sans-serif',accent);
    block(card.creator || '—',501,378,394,2,36,'30px sans-serif');
    block(t('发布版本'),501,467,394,1,26,'21px sans-serif',accent);
    block(card.character_version ?? '—',501,503,394,2,34,'29px sans-serif');
    block((card.tags || []).map(tag=>'#'+tag).join('   '),55,615,850,2,32,'24px sans-serif',accent);
    ctx.fillStyle=panel;ctx.fillRect(55,703,850,113);
    block(t('publish.size',stats),78,724,803,1,37,'bold 32px serif');
    block(t('publish.counts',stats),78,772,803,1,30,'22px sans-serif');
    block(t('作品简介'),56,853,845,1,30,'bold 25px sans-serif',accent);
    block(card.description || '—',56,899,845,3,37,'28px serif');
    ctx.fillStyle=accent;ctx.fillRect(56,1031,848,1);
    block(t('开场白节选'),56,1057,845,1,32,'bold 25px sans-serif',accent);
    block(card.first_mes || (card.alternate_greetings || []).find(s=>s.trim()) || '—',56,1104,845,3,38,'28px serif');
  }

  function open(character,companion,opener,makeCardPng) {
    const ui=root.TAUI, kit=root.TAPublishKit, store=root.TAStore, formats=root.TAFormats;
    const {t,esc}=ui, label=key=>esc(t(key));
    const original=structuredClone(character), book=companion ? structuredClone(companion) : null;
    const lib=ui.state.lib, asset=store.byId(lib.assets,original.avatarAssetId);
    const hasPortrait=original.avatarAssetId!=null && original.avatarAssetId!=='';
    const report=kit.auditPublish(original,book);
    const stem=root.TAStBundle.portableStem(original.name,'character');
    const dialog=document.createElement('dialog');dialog.className='publication-dialog publish-kit';
    dialog.setAttribute('aria-labelledby','publish-kit-title');
    const checkbox=(key,title,checked=false,disabled=false)=>
      `<label class="check"><input type="checkbox" data-pk="${key}" ${checked?'checked':''} ${disabled?'disabled':''}>${label(title)}</label>`;
    const choices=(attribute,items,name)=>items.map(item=>`<label class="check"><input type="checkbox" data-pk-${attribute}
      value="${esc(item.id)}"><span data-no-translate>${esc(item[name] || item.id)}</span></label>`).join('');
    dialog.innerHTML=`<header><h2 id="publish-kit-title">${label('发卡打包与宣传图')}</h2>
      <button type="button" class="btn" data-pk="close">${label('关闭')}</button></header>
      <p class="studio-work-name" data-no-translate>${esc(original.name)}</p>
      <div class="publish-columns"><div class="studio-stack"><section class="studio-stack">
        <h3>${label('发布体检与脱敏')}</h3><p class="help">${label('仅作用于本次导出，不改原稿。')}</p>
        <ul class="publish-audit" data-pk="audit">${(report.issues.length?report.issues:['原稿体检通过']).map(issue=>
          `<li>${label(issue)}</li>`).join('')}</ul>
        <div class="studio-pair"><label class="field">${label('发布署名')}<input data-pk="creator" data-no-translate></label>
        <label class="field">${label('发布版本')}<input data-pk="version" data-no-translate></label></div>
        ${checkbox('source','剥离本地来源信息',true)}${checkbox('notes','清空创作者备注')}
        ${report.draftTags.length?`<fieldset><legend>${label('移除选中的草稿标签')}</legend>${report.draftTags.map(tag=>
          `<label class="check"><input type="checkbox" data-pk-tag value="${esc(tag)}"><span data-no-translate>${esc(tag)}</span></label>`).join('')}</fieldset>`:''}
      </section><section class="studio-stack"><h3>${label('包含的配套文件')}</h3>
        ${checkbox('world','另附独立世界书 JSON',!!book,!book)}
        ${lib.regexScripts.length?`<fieldset><legend>${label('配套正则脚本')}</legend>${choices('regex',lib.regexScripts,'scriptName')}</fieldset>`:''}
        ${lib.quickReplySets.length?`<fieldset><legend>${label('快捷回复集')}</legend>${choices('qr',lib.quickReplySets,'name')}</fieldset>`:''}
        ${checkbox('poster-file','附带宣传长图',true)}${checkbox('readme','附带安装说明',true)}
        <h4>${label('包内文件')}</h4><ul class="publish-files" data-pk="files" data-no-translate></ul>
      </section></div><section class="studio-stack publish-preview"><h3>${label('宣传规格长图预览')}</h3>
        <label class="field">${label('海报配色')}<select data-pk="theme"><option value="night">${label('星缎暗夜')}</option>
        <option value="paper">${label('宣纸暖白')}</option></select></label>
        <canvas width="960" height="1280" data-pk="poster" role="img" aria-label="${label('宣传规格长图预览')}"></canvas>
        <p class="studio-spec" data-pk="stats"></p><button class="btn" type="button" data-pk="png" disabled>${label('下载宣传长图')}</button>
      </section></div><footer><p role="status" data-pk="status"></p>
        <button type="button" class="btn btn-primary" data-pk="zip" disabled>${label('下载发卡分享 ZIP')}</button></footer>`;
    opener.after(dialog);
    const get=key=>dialog.querySelector('[data-pk="'+key+'"]');
    const checked=attribute=>[...dialog.querySelectorAll('[data-pk-'+attribute+']:checked')].map(node=>node.value);
    get('creator').value=original.creator ?? '';get('version').value=original.character_version ?? '';
    const poster=get('poster'), status=get('status'), pngButton=get('png'), zipButton=get('zip');
    const mounted=()=>dialog.open && dialog.isConnected && store.sameId(ui.state.sel.character,original.id);
    let portrait, portraitPng, imageReady=!hasPortrait, imageError='', busy=false, valid=false;
    function selection() {
      const entries=[{path:'characters/'+stem+'.png',kind:'card'}];
      if (book && get('world').checked) entries.push({path:'worlds/'+root.TAStBundle.portableStem(book.name,'world')+'.json',kind:'world'});
      for (const id of checked('regex')) {
        const row=store.byId(lib.regexScripts,id);
        entries.push({path:'regex/'+root.TAStBundle.portableStem(row.scriptName,'regex')+'.json',kind:'regex',row});
      }
      for (const id of checked('qr')) {
        const row=store.byId(lib.quickReplySets,id);
        entries.push({path:'QuickReplies/'+root.TAStBundle.portableStem(row.name,'quick-reply')+'.json',kind:'qr',row});
      }
      if (get('poster-file').checked) entries.push({path:stem+'-poster.png',kind:'poster'});
      if (get('readme').checked) entries.push({path:'README.txt',kind:'readme'});
      return entries;
    }
    function cleanCopy() {
      return kit.sanitizeForPublish(original,book,{creator:get('creator').value,
        version:get('version').value===String(original.character_version ?? '')?undefined:get('version').value,
        clearNotes:get('notes').checked,stripSource:get('source').checked,removeDraftTags:checked('tag')});
    }
    function refresh() {
      const copy=cleanCopy(), stats=kit.statistics(copy.card,copy.book);
      drawPoster(poster,copy.card,stats,portrait,get('theme').value,t);
      get('stats').textContent=t('publish.size',stats)+' · '+t('publish.counts',stats);
      const paths=selection().map(entry=>entry.path);
      get('files').replaceChildren(...paths.map(path=>{const li=document.createElement('li');li.textContent=path;return li;}));
      try {kit.validatePublishPaths(paths);valid=true;status.textContent=imageError?t(imageError):imageReady?'':t('正在读取立绘…');}
      catch (error) {valid=false;status.textContent=t(error.message);}
      pngButton.disabled=busy || !imageReady;zipButton.disabled=busy || !imageReady || !valid;
    }
    function posterBytes() {
      // Snapshot the fixed-size poster during the click. A hidden or resizing
      // window can defer canvas.toBlob beyond the native download gesture.
      const prefix='data:image/png;base64,', url=poster.toDataURL('image/png');
      if (!url.startsWith(prefix)) throw new Error('portrait.encode');
      const encoded=url.slice(prefix.length);
      return Uint8Array.fromBase64 ? Uint8Array.fromBase64(encoded) : Uint8Array.from(atob(encoded),ch=>ch.charCodeAt(0));
    }
    async function download(kind) {
      if (busy || !imageReady || !mounted()) return;
      busy=true;
      const controls=[...dialog.querySelectorAll('select,input,button')].filter(node=>node!==get('close') && !node.disabled);
      controls.forEach(node=>{node.disabled=true;});
      try {
        if (kind==='png') {
          ui.downloadBlob(stem+'-poster.png',new Blob([posterBytes()],{type:'image/png'}));
        } else {
          const {card,book:world}=cleanCopy(), entries=structuredClone(selection()), paths=entries.map(e=>e.path);
          kit.validatePublishPaths(paths);
          const stats=kit.statistics(card,world), encoder=new TextEncoder();
          const files=[];
          for (const entry of entries) {
            if (!mounted()) return;
            let bytes;
            switch(entry.kind) {
              case 'card':
                bytes=portraitPng ? root.TAPng.embedChara(portraitPng,JSON.stringify(formats.characterToCard(card,world))) : await makeCardPng(card,world);
                break;
              case 'world': bytes=encoder.encode(JSON.stringify(formats.bookToWorldInfo(world),null,2));break;
              case 'regex': bytes=encoder.encode(JSON.stringify(formats.regexToExport([entry.row])[0],null,2));break;
              case 'qr': bytes=encoder.encode(JSON.stringify(formats.qrToExport(entry.row),null,2));break;
              case 'poster': bytes=posterBytes();break;
              case 'readme': bytes=encoder.encode(kit.buildReadme(card,stats,paths,t));break;
            }
            files.push({path:entry.path,bytes});
          }
          if (mounted()) ui.downloadBlob(stem+'.zip',new Blob([kit.buildPublishZip(files)],{type:'application/zip'}));
        }
      } catch (error) {
        if (mounted()) status.textContent=t(error.code || error.message);
      } finally {
        busy=false;controls.forEach(node=>{node.disabled=false;});
        pngButton.disabled=!imageReady;zipButton.disabled=!imageReady || !valid;
      }
    }
    dialog.oninput=refresh;
    get('close').onclick=()=>dialog.close();
    pngButton.onclick=()=>download('png');zipButton.onclick=()=>download('zip');
    dialog.onclose=()=>{portrait?.close();dialog.remove();};
    dialog.showModal();refresh();
    if (hasPortrait) (async()=>{
      try {
        const {png}=await root.TAPortraitImage.read(asset?.dataUrl || '');
        const image=await createImageBitmap(new Blob([png],{type:'image/png'}));
        if (!mounted()) {image.close();return;}
        portrait=image;portraitPng=png;imageReady=true;
      } catch {imageError='card.localPortrait';}
      if (mounted()) refresh();
    })();
  }
  root.TAPublishKitPanel={open};
})(globalThis);
