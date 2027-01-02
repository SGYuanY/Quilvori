/* Shared by the download receipt and the preset delivery dialog. */
(function(root){
  'use strict';
  const guides={
    character:["打开酒馆的「角色管理」。","点「导入角色」，选择刚保存的 PNG 或 JSON。"],
    world:["打开酒馆的「世界信息」。","点「导入世界书」，选择保存的 JSON，再为角色或聊天启用它。"],
    regex:["打开酒馆的「扩展」，找到「正则表达式」。","点「导入」，选择 JSON，核对脚本和作用范围后再启用。"],
    preset:["打开酒馆顶部的「AI 响应配置」，找到「Chat Completion 预设」。","点「导入预设」图标，选择保存的 .json 文件。","在下拉框选中该预设。本机连接与密钥不受影响。"],
    pack:["先安装官方伴侣。导入对话预设需 1.16.5 或更高版本。","在酒馆伴侣中打开 .quilvori-st.json，预览并选中要导入的内容。","确认导入。预设会另存，需要时再选择激活。"],
    companion:["解压 ZIP，找到 quilvori-story 文件夹。","将整个文件夹放入酒馆用户目录的 extensions/，刷新酒馆。"],
  };
  const routes={characters:'character',lore:'world',regex:'regex',prompts:'preset'};
  const t=key=>root.TAUI.t(key);
  function inferKind(file){
    if(/\.quilvori-st\.json$/i.test(file))return 'pack';
    if(file==='Quilvori-ST-story.zip')return 'companion';
    const route=root.TAUI.state?.route;
    if(route==='characters' && /\.png$/i.test(file))return 'character';
    // Legacy prompt blocks are copied manually, never imported as a preset.
    if(route==='prompts' && document.getElementById('export-preset'))return;
    if(/\.json$/i.test(file))return routes[route];
  }
  function steps(kind){
    if(!Object.hasOwn(guides,kind))return null;
    const list=document.createElement('ol');
    list.dataset.exportSteps=kind;
    for(const key of guides[kind]){
      const item=document.createElement('li');
      item.textContent=t(key);
      list.append(item);
    }
    return list;
  }
  function button(key,attr,click){
    const node=document.createElement('button');
    node.type='button';node.className='btn btn-small';
    node.textContent=t(key);node.dataset[attr]='';node.onclick=click;
    return node;
  }
  function guide(slip,list){
    const controls=document.createElement('div');
    controls.className='export-guide';
    function paint(expanded){
      const quiet=root.TAI18n.prefs.hideExportGuide;
      if(!expanded){
        controls.replaceChildren(button('显示导入步骤','exportShowGuide',()=>paint(true)));
        return;
      }
      const toggle=button(quiet?'恢复默认显示步骤':'熟手免提醒（下次收起步骤）',quiet?'exportRestoreGuide':'exportQuiet',()=>{
        root.TAI18n.save({hideExportGuide:!quiet});
        paint(quiet);
      });
      controls.replaceChildren(list,toggle);
    }
    paint(!root.TAI18n.prefs.hideExportGuide);
    slip.append(controls);
  }

  // Only the latest download can populate the visible receipt. Never use the
  // filename alone to match a delayed IPC response across repeated exports.
  let current;
  function track(url,file){
    current?.cancel?.();
    current=undefined;
    const bridge=root.nijanDesktop;
    if(!bridge?.onExportReveal || !bridge.revealExport)return;
    const record=current={url,file};
    record.cancel=bridge.onExportReveal(url,token=>{
      if(current!==record || !token || record.token)return;
      record.token=token;
      record.attach?.();
    });
  }
  function show(host,{file,summary,options}){
    const record=current;
    // An older waitForSave may settle after a newer receipt is already visible.
    const mismatched=options?.downloadUrl && options.downloadUrl!==record?.url;
    if(mismatched && record?.slip?.parentNode===host)return;
    const slip=document.createElement('div');
    slip.className='export-slip';slip.setAttribute('role','status');
    const name=document.createElement('b'),description=document.createElement('span');
    name.dataset.noTranslate=description.dataset.noTranslate='';
    name.textContent=file;description.textContent=summary;
    const close=button('知道了','close',()=>{
      if(current?.slip===slip){current.cancel?.();current=undefined;}
      slip.remove();
    });
    slip.append(name,description,close);
    const list=steps(options?.kind ?? inferKind(file));
    if(list)guide(slip,list);
    host.replaceChildren(slip);

    // Only an explicit match can refresh an existing card receipt after the sticker export.
    if(!record || record.file!==file || mismatched || (record.slip && !options?.downloadUrl))return;
    record.slip=slip;
    record.attach=()=>{
      if(current!==record || slip.parentNode!==host)return;
      const reveal=button('打开所在文件夹','exportReveal',async()=>{
        reveal.disabled=true;
        try{
          if((await root.nijanDesktop.revealExport(record.token))?.ok){reveal.disabled=false;return;}
        }catch{ /* A closed window or expired grant is unavailable. */ }
        if(slip.parentNode===host)root.TAUI.toast(t('无法定位文件，文件可能已移动或链接已过期。'),{kind:'warning'});
      });
      slip.insertBefore(reveal,close);
    };
    if(record.token)record.attach();
  }
  root.TAExportSlip={track,show,steps};
})(globalThis);
