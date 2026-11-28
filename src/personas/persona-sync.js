(function(root) {
  'use strict';
  const words={
    heading:['更新酒馆中的已有身份','Update this persona in SillyTavern','酒場の既存ペルソナを更新','Обновить персону в SillyTavern','SillyTavern의 기존 페르소나 업데이트','อัปเดตตัวตนเดิมใน SillyTavern'],
    desktop:['关闭该用户的酒馆页面，选择其 settings.json，核对并勾选要写回的字段。','Close the SillyTavern tabs for this profile. Choose its settings.json and review the fields to update.','このユーザーの酒場タブを閉じ、settings.json を選択して更新項目を確認してください。','Закройте вкладки этого профиля SillyTavern, выберите settings.json и отметьте поля для записи.','이 프로필의 술집 탭을 닫고 settings.json을 선택한 뒤 변경할 항목을 확인하세요.','ปิดแท็บ SillyTavern ของโปรไฟล์นี้ เลือก settings.json แล้วตรวจช่องที่จะอัปเดต'],
    browser:['选择酒馆的用户目录，对比其中的 settings.json。下载修改后的副本，关闭该用户的酒馆页面，再用副本替换原文件。','Choose the SillyTavern user folder to compare its settings.json. Download the revised copy, close this profile’s SillyTavern tabs, then replace the original.','酒場のユーザーフォルダーを選んで settings.json を比較します。更新版を保存し、タブを閉じて元ファイルを置き換えてください。','Выберите папку пользователя и сравните settings.json. Скачайте обновлённую копию, закройте вкладки профиля и замените исходный файл.','사용자 폴더에서 settings.json을 비교하세요. 수정본을 받은 뒤 해당 프로필 탭을 닫고 원본을 교체하세요.','เลือกโฟลเดอร์ผู้ใช้เพื่อเทียบ settings.json ดาวน์โหลดสำเนาที่แก้ ปิดแท็บโปรไฟล์ แล้วแทนไฟล์เดิม'],
    pick:['选择 settings.json','Choose settings.json','settings.json を選ぶ','Выбрать settings.json','settings.json 선택','เลือก settings.json'],
    folder:['选择用户目录','Choose user folder','ユーザーフォルダーを選ぶ','Выбрать папку пользователя','사용자 폴더 선택','เลือกโฟลเดอร์ผู้ใช้'],
    profile:['请选择此人设所属的酒馆用户目录及其 settings.json。','Choose the matching SillyTavern profile folder and its settings.json.','このペルソナのユーザーフォルダーと settings.json を選んでください。','Выберите папку нужного профиля и его settings.json.','이 페르소나의 프로필 폴더와 settings.json을 선택하세요.','เลือกโฟลเดอร์โปรไฟล์ที่ตรงกันและไฟล์ settings.json ของโปรไฟล์นั้น'],
    missing:['该档案中没有这个头像标识。要新增身份，请在酒馆导入人设备份。','This avatar key is absent from the profile. To add the persona, restore a persona backup in SillyTavern.','このアバター ID は登録されていません。新規ペルソナは酒場でバックアップから復元してください。','Этого ключа аватара нет в профиле. Чтобы добавить персону, импортируйте резервную копию в SillyTavern.','이 프로필에 해당 아바타 키가 없습니다. 새 페르소나는 술집에서 백업을 가져오세요.','โปรไฟล์นี้ไม่มีคีย์รูปนี้ หากต้องการเพิ่มตัวตน ให้นำเข้าไฟล์สำรองใน SillyTavern'],
    invalid:['无法读取此人设或设置文件，请重新选择。','The persona or settings file could not be read. Choose it again.','ペルソナまたは設定を読み取れません。選び直してください。','Не удалось прочитать персону или настройки. Выберите файл заново.','페르소나 또는 설정 파일을 읽을 수 없습니다. 다시 선택하세요.','อ่านตัวตนหรือไฟล์ตั้งค่าไม่ได้ โปรดเลือกใหม่'],
    stale:['人设或文件在预览后已改变，请重新对比。','The persona or file changed after preview. Compare again.','プレビュー後に変更されました。再度比較してください。','После просмотра персона или файл изменились. Сравните заново.','미리보기 후 페르소나 또는 파일이 바뀌었습니다. 다시 비교하세요.','ตัวตนหรือไฟล์เปลี่ยนหลังดูตัวอย่าง โปรดเปรียบเทียบใหม่'],
    identical:['所选人设的可编辑字段已一致。','The editable persona fields match.','編集可能な項目は一致しています。','Редактируемые поля совпадают.','편집 가능한 항목이 일치합니다.','ช่องข้อมูลที่แก้ไขได้ตรงกันแล้ว'],
    write:['写回勾选的字段','Write selected fields','選択した項目を書き込む','Записать выбранные поля','선택한 항목 쓰기','เขียนช่องที่เลือก'],
    export:['下载修改后的 settings.json','Download revised settings.json','更新した settings.json を保存','Скачать обновлённый settings.json','수정한 settings.json 다운로드','ดาวน์โหลด settings.json ที่แก้ไข'],
    again:['再次选择同一用户目录，确认下载前的文件版本。','Choose the same profile folder again to check the current file before downloading.','ダウンロード前に同じフォルダーを選び、最新版を確認してください。','Перед скачиванием повторно выберите ту же папку профиля.','다운로드 전에 같은 프로필 폴더를 다시 선택해 현재 파일을 확인하세요.','เลือกโฟลเดอร์โปรไฟล์เดิมอีกครั้งเพื่อตรวจฉบับล่าสุดก่อนดาวน์โหลด'],
    written:['人设已写回，重新打开酒馆即可查看。','Persona updated. Reopen SillyTavern to see it.','書き込みました。酒場を開き直して確認してください。','Персона обновлена. Откройте SillyTavern заново.','페르소나가 업데이트되었습니다. 술집을 다시 여세요.','อัปเดตตัวตนแล้ว เปิด SillyTavern อีกครั้งเพื่อดูผล'],
    downloaded:['已生成 settings.json 副本。请保留原文件后再替换。','The settings.json copy is ready. Keep the original before replacing it.','settings.json のコピーを作成しました。元ファイルを保管してから置き換えてください。','Копия settings.json готова. Сохраните оригинал перед заменой.','settings.json 사본이 준비되었습니다. 원본을 보관한 후 교체하세요.','สำเนา settings.json พร้อมแล้ว เก็บไฟล์เดิมไว้ก่อนแทนที่'],
    undo:['还原上次写回的设置文件','Restore the previous settings file','書き込み前の設定に戻す','Восстановить предыдущие настройки','직전 설정 파일 복원','คืนไฟล์ตั้งค่าก่อนเขียน'],
    undoBody:['将此用户的 settings.json 恢复为上次写回前的原文件。','Restore this profile’s settings.json to its exact contents before the last write.','このユーザーの settings.json を直前の書き込み前に戻します。','Вернуть settings.json этого профиля к точной копии перед последней записью.','이 프로필의 settings.json을 마지막 쓰기 직전 내용으로 복원합니다.','คืน settings.json ของโปรไฟล์นี้เป็นไฟล์เดิมก่อนการเขียนครั้งล่าสุด'],
    restored:['已还原酒馆设置文件。','The SillyTavern settings file was restored.','酒場の設定を復元しました。','Файл настроек восстановлен.','술집 설정 파일을 복원했습니다.','คืนไฟล์ตั้งค่าของ SillyTavern แล้ว'],
  };
  const langs=['zh','en','ja','ru','ko','th'];
  root.TAI18n?.add({},Object.fromEntries(Object.entries(words).map(([key,vals])=>[
    'personaSync.'+key,Object.fromEntries(langs.map((lang,index)=>[lang,vals[index]]))])));
  const t=(key)=>root.TAUI.t(key),tr=key=>t('personaSync.'+key);
  const positions={0:'inPrompt',1:'legacyPosition',2:'aboveNote',3:'belowNote',4:'atDepth',9:'disabled'};
  const roles=['systemRole','userRole','assistantRole'];
  function display(field,value){
    if(field==='position')return t('persona.'+positions[value]);
    if(field==='role')return t('persona.'+roles[value]);
    return String(value) || '—';
  }
  const codes={'missing-persona':'missing',profile:'profile',changed:'stale',invalid:'invalid',unbound:'stale'};
  function message(error) {
    const code=error?.code || error?.message || '';
    if(!code.startsWith('persona-sync-'))return tr('invalid');
    const reason=code.slice('persona-sync-'.length);
    return codes[reason]?tr(codes[reason]):t('world-sync-'+reason);
  }
  function node(tag,text,cls) {
    const el=document.createElement(tag);
    if(text!=null)el.textContent=text;
    if(cls)el.className=cls;
    return el;
  }
  function mount(host,row) {
    const ui=root.TAUI, format=root.TAPersonaSettings;
    const {id,profile,avatarKey}=row;
    const desktop=root.nijanDesktop?.personaSyncPick ? root.nijanDesktop : null;
    const details=node('details',null,'paper'), content=node('div',null,'stack');
    details.dataset.personaSync='';details.append(node('summary',tr('heading')),content);
    host.replaceChildren(details);
    const identity=node('p',profile+' / '+avatarKey,'help');
    identity.dataset.noTranslate='';
    content.append(identity,node('p',tr(desktop?'desktop':'browser'),'help'));
    const actions=node('div',null,'row'), pick=node('button',tr(desktop?'pick':'folder'),'btn');
    const file=node('input');file.type='file';file.hidden=true;file.dataset.personaSyncFile='';
    if(desktop)file.accept='.json';else file.webkitdirectory=true;
    const apply=node('button',tr(desktop?'write':'export'),'btn btn-primary'),undo=node('button',tr('undo'),'btn');
    for(const b of [pick,apply,undo])b.type='button';
    pick.dataset.personaSyncPick='';apply.dataset.personaSyncApply='';undo.dataset.personaSyncUndo='';
    const list=node('div',null,'stack'), status=node('p',null,'help');
    status.setAttribute('role','status');status.dataset.personaSyncStatus='';
    actions.append(pick,file,apply,undo);content.append(actions,list,status);
    let preview=null, busy=false, handle=null, confirmFile=false, choices=new Map();
    const view=()=>root.TAStore.byId(ui.state.lib.personas,id);
    function currentValues(){
      const current=view();
      if(!current || current.avatarKey!==avatarKey || current.profile!==profile)throw Error('persona-sync-changed');
      const native=root.TAPersonas.native(current,ui.state.lib);
      return format.values(native.name,native.descriptor);
    }
    function refreshButtons(){
      pick.disabled=busy;
      apply.hidden=!choices.size;apply.disabled=busy || ![...choices.values()].some(check=>check.checked);
      undo.hidden=!preview?.canRestore;undo.disabled=busy;
    }
    function draw(state){
      preview=state;choices=new Map();list.replaceChildren();
      const local=currentValues();
      state.local=local;
      for(const field of format.fields){
        const prev=state.persona.values[field],next=local[field];
        if(prev===next)continue;
        const label=node('label',null,'check'),check=node('input');check.type='checkbox';check.checked=true;
        check.dataset.personaSyncField=field;check.onchange=refreshButtons;choices.set(field,check);
        label.append(check,node('strong',t('persona.'+field)));
        const pair=node('div',null,'ai-diff');
        for(const [k,v] of [['修改前',prev],['修改后',next]]){
          const group=node('div'),pre=node('pre',display(field,v));pre.dataset.noTranslate='';
          group.append(node('small',t(k),'help'),pre);pair.append(group);
        }
        const box=node('div');box.append(label,pair);list.append(box);
      }
      status.textContent=choices.size?'':tr('identical');refreshButtons();
    }
    function clear(){preview=null;handle=null;choices.clear();list.replaceChildren();}
    async function run(action){
      if(busy)return;
      busy=true;refreshButtons();
      try{await action();}
      catch(error){if(error?.name!=='AbortError'){clear();status.textContent=message(error);}}
      finally{busy=false;refreshButtons();}
    }
    function checkLocal(){
      if(!host.isConnected || !preview)throw Error('persona-sync-changed');
      const local=currentValues(), changes={};
      for(const [field,check] of choices)if(check.checked){
        if(local[field]!==preview.local[field])throw Error('persona-sync-changed');
        changes[field]=local[field];
      }
      return format.checkedChanges(changes);
    }
    async function readWeb(selected){
      if(!selected || selected.name!=='settings.json')throw Error('persona-sync-profile');
      if(selected.size>32*1024*1024)throw Error('persona-sync-too-large');
      const bytes=await selected.arrayBuffer(),hash=await root.TAFileSync.digest(bytes);
      const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
      return {text,hash};
    }
    async function compare(selected){
      if(!host.isConnected)return;
      if(desktop){
        draw(await desktop.personaSyncPick(selected,profile,avatarKey));
      }else{
        const {hash,text}=await readWeb(selected);
        draw({hash,persona:format.inspect(text,avatarKey),canRestore:false});
      }
    }
    async function downloadCopy(selected){
      const {hash,text}=await readWeb(selected);
      if(hash!==preview?.hash)throw Error('persona-sync-changed');
      const output=format.patch(text,avatarKey,checkLocal());
      if(new Blob([output]).size>32*1024*1024)throw Error('persona-sync-too-large');
      ui.downloadText('settings.json',output,'application/json');status.textContent=tr('downloaded');
    }
    async function fromDirectory(dir){
      if(dir.name!==profile)throw Error('persona-sync-profile');
      return (await dir.getFileHandle('settings.json')).getFile();
    }
    pick.onclick=()=>{
      confirmFile=false;
      if(!desktop && typeof root.showDirectoryPicker==='function'){
        run(async()=>{
          const dir=await root.showDirectoryPicker({mode:'read'});
          await compare(await fromDirectory(dir));handle=dir;
        });
      }else file.click();
    };
    file.onchange=()=>{
      const selected=desktop?file.files[0]:[...file.files].find(f=>f.webkitRelativePath===profile+'/settings.json');
      file.value='';
      const confirm=confirmFile;confirmFile=false;
      run(async()=>{
        if(!selected)throw Error('persona-sync-profile');
        if(confirm)await downloadCopy(selected);
        else{handle=null;await compare(selected);}
      });
    };
    apply.onclick=()=>{
      if(!desktop && !handle){confirmFile=true;status.textContent=tr('again');file.click();return;}
      run(async()=>{
        if(!desktop){await downloadCopy(await fromDirectory(handle));return;}
        draw(await desktop.personaSyncWrite(preview.target,preview.hash,checkLocal(),crypto.randomUUID()));
        status.textContent=tr('written');
      });
    };
    undo.onclick=()=>run(async()=>{
      const answer=await ui.ask({title:tr('undo'),body:tr('undoBody'),
        actions:[{id:'restore-persona-file',label:tr('undo')},{id:'no',label:t('取消')}]});
      if(answer!=='restore-persona-file' || !host.isConnected)return;
      currentValues();
      draw(await desktop.personaSyncRestore(preview.target,preview.hash,crypto.randomUUID()));
      status.textContent=tr('restored');
    });
    refreshButtons();
  }
  root.TAPersonaSync={mount};
})(globalThis);
