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
      <label class="field">${label('风格或补充要求（可选）')}<textarea data-x="style" data-no-translate rows="2"></textarea></label>`);
    const {get,dialog}=panel;
    let image, loading=false, sourceIsAsset=false, revision=0;
    const fields=()=>Array.from(dialog.querySelectorAll('[data-target]:checked'),el=>el.dataset.target);
    function check() {
      if (!opener.isConnected || ui.state.route!=='characters' || ui.state.cardView==='gallery' || !store.sameId(ui.state.sel.character,original.id) ||
          sourceIsAsset && store.byId(ui.state.lib.assets,original.avatarAssetId)?.dataUrl!==originalUrl) throw new Error('sync.staleWork');
      return root.TAExtractFields.current(ui.state.lib.characters,original);
    }
    async function load(source,name,isAsset) {
      const id=++revision;image=null;loading=true;sourceIsAsset=isAsset;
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
      if (file && dialog.open && !get('form').disabled) load(file,file.name,false);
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
    if (originalUrl) load(originalUrl,asset.name,true);
  }
  root.TAVisionCardPanel={open};
})(globalThis);
