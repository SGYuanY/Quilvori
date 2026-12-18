(function(root) {
  'use strict';
  const clampOffset = v => Math.max(-1,Math.min(1,v));

  function open(character, opener, initialSource = null) {
    const ui = root.TAUI, store = root.TAStore, core = root.TAPortraitStudio;
    const {t,esc} = ui, label = key=>esc(t(key));
    const original = structuredClone(character), fingerprint = JSON.stringify(original);
    const oldAsset = store.byId(ui.state.lib.assets,original.avatarAssetId);
    const oldUrl = oldAsset?.dataUrl;
    const identity = root.TALibraryDB?.identity?.();
    const route = ui.state.route, selection = store.idKey(ui.state.sel.character);
    const dialog = document.createElement('dialog');
    if (initialSource) dialog.dataset.imageCrop='';
    dialog.className = 'publication-dialog portrait-studio'; dialog.setAttribute('aria-labelledby','portrait-studio-title');
    dialog.innerHTML = `<header><h2 id="portrait-studio-title">${label('裁剪与头像预览')}</h2>
      <button type="button" class="btn" data-ps="close">${label('关闭')}</button></header>
      <p class="studio-work-name" data-no-translate>${esc(character.name)}</p>
      <div class="portrait-columns"><section>
        <div class="portrait-stage"><canvas data-ps="crop" width="420" height="480" tabindex="0"
          aria-label="${label('裁剪画布')}" aria-describedby="portrait-pan-guide"></canvas></div>
        <p class="help" id="portrait-pan-guide">${label('拖动图片调整构图，方向键微调，Shift 加快移动。')}</p>
        <button type="button" class="btn" data-ps="file">${label('选择本地图片')}</button>
      </section><section class="studio-stack">
        <div class="studio-pair"><label class="field">${label('裁剪比例')}<select data-ps="aspect">
          ${[['2:3','酒馆竖卡'],['3:4','半身竖图'],['1:1','方形头像'],['free','原图比例']].map(([key,name])=>
            `<option value="${key}">${key==='free'?'':key+' · '}${label(name)}</option>`).join('')}</select></label>
        <label class="field">${label('输出档位')}<select data-ps="tier">
          ${[['original','原画质（最长边 1600 px）'],['standard','标准（≤ 1 MB）'],['compact','紧凑（≤ 500 KB）']].map(([key,name])=>
            `<option value="${key}" ${key==='standard'?'selected':''}>${label(name)}</option>`).join('')}</select></label></div>
        <label class="field">${label('缩放')} <output data-ps="scale">1×</output>
          <input data-ps="zoom" type="range" min="1" max="4" step="0.01" value="1"></label>
        <button type="button" class="btn" data-ps="reset">${label('居中复位')}</button>
        <div class="portrait-previews"><figure><canvas width="144" height="144" data-ps="avatar"></canvas>
          <figcaption>${label('酒馆圆形头像')}</figcaption></figure><figure><canvas width="128" height="192" data-ps="card"></canvas>
          <figcaption>${label('酒馆竖版卡片')}</figcaption></figure></div>
        <p class="studio-spec" data-ps="source"></p><p class="studio-spec" data-ps="output" aria-live="polite"></p>
      </section></div><footer><p role="status" data-ps="status"></p>
        <button type="button" class="btn btn-primary" data-ps="save" disabled>${label('保存为角色立绘')}</button></footer>`;
    if (opener?.isConnected) opener.after(dialog);
    else document.body.append(dialog);
    const get = key=>dialog.querySelector('[data-ps="'+key+'"]');
    const main = get('crop'), zoom = get('zoom'), save = get('save'), status = get('status');
    let bitmap, sourceName, offsetX = 0, offsetY = 0, generation = 0, loadId = 0, pickId = 0, timer, ready, drag, saving = false;
    const mounted = ()=>dialog.isConnected && dialog.open;
    const selected = ()=>mounted() && identity === root.TALibraryDB?.identity?.() &&
      (initialSource ? ui.state.route===route && store.idKey(ui.state.sel.character)===selection :
        store.sameId(ui.state.sel.character,original.id));
    const input = ()=>({naturalWidth:bitmap.width,naturalHeight:bitmap.height,aspect:get('aspect').value,
      zoom:Number(zoom.value),offsetX,offsetY});
    function currentCard() {
      const current = store.byId(ui.state.lib.characters,original.id);
      if (!selected() || !current || JSON.stringify(current)!==fingerprint ||
          store.byId(ui.state.lib.assets,original.avatarAssetId)?.dataUrl!==oldUrl) throw new Error('sync.staleWork');
      return current;
    }
    function draw(canvas,rect,cover = false) {
      const ctx = canvas.getContext('2d'), {width,height} = canvas;
      let {sx,sy,sw,sh} = rect;
      if (cover) {
        const w = Math.min(sw,sh*width/height), h = Math.min(sh,sw*height/width);
        sx += (sw-w)/2; sy += (sh-h)/2; sw=w; sh=h;
      }
      ctx.clearRect(0,0,width,height);
      ctx.drawImage(bitmap,sx,sy,sw,sh,0,0,width,height);
    }
    function invalidate() {
      ++generation; clearTimeout(timer); ready=null; save.disabled=true;
    }
    async function encode(revision,rect,plan) {
      const canvas = new OffscreenCanvas(1,1);
      const sizes=plan.sizes;
      try {
        for (let i=0;i<sizes.length;i++) {
          const {width,height}=sizes[i];
          if (revision!==generation || !mounted()) return;
          canvas.width=width; canvas.height=height; draw(canvas,rect);
          const blob = await canvas.convertToBlob({type:'image/png'});
          if (revision!==generation || !mounted()) return;
          if (blob.size>plan.limit) {
            // Skip intermediate rungs that would still exceed the budget at the measured bytes/pixel.
            const targetPixels=width*height*plan.limit/blob.size;
            while (i+2<sizes.length && sizes[i+1].width*sizes[i+1].height>targetPixels) i++;
            continue;
          }
          ready=blob; get('output').textContent=t('portrait.output',{width,height,bytes:blob.size,kb:(blob.size/1000).toFixed(1)});
          save.disabled=false; return;
        }
        throw new Error('portrait.encode');
      } catch {
        if (revision===generation && mounted()) get('output').textContent=t('portrait.encode');
      }
    }
    function refresh() {
      invalidate();
      if (!bitmap || saving) return;
      const crop=input(), rect=core.computeCropRect(crop), scale=600/Math.max(rect.sw,rect.sh);
      main.width=Math.max(1,Math.round(rect.sw*scale)); main.height=Math.max(1,Math.round(rect.sh*scale));
      draw(main,rect); draw(get('avatar'),rect,true); draw(get('card'),rect,true);
      get('scale').value=Number(zoom.value)+'×'; get('output').textContent=t('正在编码 PNG…');
      const revision=generation, plan=core.planOutputs(crop,get('tier').value);
      timer=setTimeout(()=>encode(revision,rect,plan),50);
    }
    async function load(source,name) {
      const request=++loadId;
      invalidate(); drag=null; bitmap?.close(); bitmap=null;
      for (const canvas of dialog.querySelectorAll('canvas')) canvas.getContext('2d').clearRect(0,0,canvas.width,canvas.height);
      get('source').textContent=get('output').textContent=''; status.textContent=t('正在读取立绘…');
      try {
        let blob=source;
        if (initialSource && source===initialSource.dataUrl) {
          source=await root.TAImageClient.reference(source);
          if (!selected() || loadId!==request) return;
        }
        if (typeof source==='string') {
          if (!/^data:/i.test(source)) throw new Error('card.localPortrait');
          blob=await (await fetch(source)).blob();
        }
        let image;
        try { image=await createImageBitmap(blob); }
        catch {
          const {png}=await root.TAPortraitImage.read(blob);
          image=await createImageBitmap(new Blob([png],{type:'image/png'}));
        }
        if (!selected() || loadId!==request) { image.close(); return; }
        bitmap=image; sourceName=name; zoom.value='1'; offsetX=offsetY=0;
        get('source').textContent=t('portrait.source',{width:image.width,height:image.height,bytes:blob.size});
        status.textContent=''; refresh();
      } catch {
        if (mounted() && loadId===request) status.textContent=t('card.localPortrait');
      }
    }
    get('file').onclick=async()=>{
      const request=++pickId;
      const file=await ui.pickFile('.png,.jpg,.jpeg,.webp,.gif,image/png,image/jpeg,image/webp,image/gif');
      if (file && request===pickId && selected() && !saving) await load(file,file.name);
    };
    get('aspect').onchange=get('tier').onchange=zoom.oninput=refresh;
    get('reset').onclick=()=>{zoom.value='1';offsetX=offsetY=0;refresh();};
    main.onkeydown=event=>{
      if (!bitmap || saving || !['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)) return;
      event.preventDefault();
      const {sw,sh}=core.computeCropRect(input()), step=event.shiftKey?10:1;
      const dx=Number(event.key==='ArrowRight')-Number(event.key==='ArrowLeft');
      const dy=Number(event.key==='ArrowDown')-Number(event.key==='ArrowUp');
      offsetX=clampOffset(offsetX+2*dx*step/Math.max(1,bitmap.width-sw));
      offsetY=clampOffset(offsetY+2*dy*step/Math.max(1,bitmap.height-sh)); refresh();
    };
    main.onpointerdown=event=>{
      if (!bitmap || saving || !event.isPrimary || event.button!==0) return;
      main.focus(); main.setPointerCapture(event.pointerId);
      drag={id:event.pointerId,x:event.clientX,y:event.clientY,offsetX,offsetY,rect:core.computeCropRect(input())};
    };
    main.onpointermove=event=>{
      if (!drag || drag.id!==event.pointerId || !bitmap || saving) return;
      const box=main.getBoundingClientRect(),{sw,sh}=drag.rect;
      offsetX=clampOffset(drag.offsetX+2*(drag.x-event.clientX)*sw/(box.width*Math.max(1,bitmap.width-sw)));
      offsetY=clampOffset(drag.offsetY+2*(drag.y-event.clientY)*sh/(box.height*Math.max(1,bitmap.height-sh))); refresh();
    };
    main.onlostpointercapture=main.onpointercancel=main.onpointerup=()=>{drag=null;};
    save.onclick=async()=>{
      if (!ready || saving) return;
      saving=true;
      const blob=ready, controls=[...dialog.querySelectorAll('button,select,input')];
      for (const control of controls) control.disabled=true;
      try {
        currentCard();
        const {png}=await root.TAPortraitImage.read(blob);
        const asset=await root.TACardPortraits.makeAsset(store.uid('asset'),(sourceName || original.name || 'portrait').replace(/\.[^.]+$/,'')+'.png',png);
        const current=currentCard(), lib=ui.state.lib;
        const updated={...current,avatarAssetId:asset.id,updatedAt:new Date().toISOString()};
        delete updated.folderAvatarPending;
        await root.TAHistory.commitWorks({...lib,assets:[...lib.assets,asset],
          characters:lib.characters.map(card=>store.sameId(card.id,current.id)?updated:card)},
          [['characters',original]],{reason:'裁剪立绘前',historyRequired:true,recordChanges:true});
        if (mounted()) dialog.close();
        if (initialSource ? ui.state.route===route : store.sameId(ui.state.sel.character,original.id) && opener?.isConnected) {
          ui.renderStage();
          if (initialSource) document.querySelector('[data-act="image-studio"]')?.focus();
        }
        if (initialSource && root.TAImageStudioPanel?.saved)
          root.TAImageStudioPanel.saved('characters',original,updated,t('已保存裁剪立绘'));
        else ui.toast(t('已保存裁剪立绘'),{kind:'success'});
      } catch (err) {
        if (mounted()) status.textContent=t(err.code || err.message);
      } finally {
        saving=false;
        for (const control of controls) control.disabled=false;
        save.disabled=!ready;
      }
    };
    get('close').onclick=()=>dialog.close();
    dialog.oncancel=event=>{if (saving) event.preventDefault();};
    dialog.onclose=()=>{invalidate();++loadId;bitmap?.close();dialog.remove();};
    dialog.showModal();
    if (initialSource) load(initialSource.dataUrl,typeof initialSource.name==='string'?initialSource.name:'');
    else if (oldUrl) load(oldUrl,oldAsset.name);
    else status.textContent=t(oldAsset || original.avatarAssetId!=null && original.avatarAssetId!=='' ? 'card.localPortrait' : '选择图片开始裁剪。');
  }
  root.TAPortraitStudioPanel={open};
})(globalThis);
