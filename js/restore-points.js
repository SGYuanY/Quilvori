/* Local, opt-in desktop backup. The normal export, rehearsal and restore paths
   supply the format, readback checks and final author confirmation. */
(function(root){
  'use strict';
  const phrases={
    title:['本机自动恢复点','Local restore points','ローカル復元ポイント','Локальные точки восстановления','로컬 복원 지점','จุดกู้คืนในเครื่อง'],
    help:['选择资料库以外的文件夹。存稿有改动时，工作台会在空闲后备份并试恢复，保留最近五份。','Choose a folder outside the app profile. After edits settle, Quilvori rehearses a backup and keeps the five most recent verified copies.','アプリのプロファイル外のフォルダーを選んでください。編集が落ち着くとバックアップの復元を検証し、最新の5件を保持します。','Выберите папку вне профиля приложения. После изменений Quilvori проверит восстановление и сохранит пять последних проверенных копий.','앱 프로필 밖의 폴더를 선택하세요. 편집이 끝나면 복원을 검증하고 최근 사본 5개를 보관합니다.','เลือกโฟลเดอร์นอกโปรไฟล์แอป เมื่อพักการแก้ไข แอปจะทดสอบการกู้คืนและเก็บสำเนาที่ผ่านการตรวจสอบห้าชุดล่าสุด'],
    choose:['选择恢复点文件夹','Choose restore point folder','保存フォルダーを選択','Выбрать папку для копий','복원 지점 폴더 선택','เลือกโฟลเดอร์จุดกู้คืน'],
    now:['立即保存恢复点','Save a restore point now','今すぐ復元ポイントを保存','Сохранить точку сейчас','지금 복원 지점 저장','บันทึกจุดกู้คืนตอนนี้'],
    pause:['暂停自动备份','Pause automatic backups','自動バックアップを一時停止','Приостановить автокопирование','자동 백업 일시 중지','พักการสำรองอัตโนมัติ'],
    resume:['启用自动备份','Enable automatic backups','自動バックアップを有効にする','Включить автокопирование','자동 백업 켜기','เปิดการสำรองอัตโนมัติ'],
    paused:['自动备份已暂停。已有恢复点仍可使用。','Automatic backups are paused. Saved restore points remain available.','自動バックアップを一時停止中です。保存済みの復元ポイントを利用できます。','Автокопирование приостановлено. Сохранённые точки доступны.','자동 백업이 일시 중지되었습니다. 저장된 지점은 사용할 수 있습니다.','พักการสำรองอัตโนมัติอยู่ จุดกู้คืนที่บันทึกแล้วยังใช้ได้'],
    empty:['这个文件夹尚无已验证的恢复点。','This folder has no verified restore points yet.','このフォルダーには検証済みの復元ポイントがありません。','В этой папке ещё нет проверенных точек.','이 폴더에 검증된 복원 지점이 없습니다.','ยังไม่มีจุดกู้คืนที่ตรวจสอบแล้วในโฟลเดอร์นี้'],
    noWorks:['资料库暂无可备份的作品。','There are no works to back up yet.','バックアップできる作品がまだありません。','Пока нет произведений для копирования.','백업할 작품이 아직 없습니다.','ยังไม่มีผลงานให้สำรอง'],
    verify:['正在写入临时资料库并核对存稿…','Checking the saved works in a temporary library…','一時ライブラリで原稿を照合中…','Проверяем работы во временной библиотеке…','임시 라이브러리에서 작품을 대조하는 중…','กำลังตรวจผลงานที่บันทึกในคลังชั่วคราว…'],
    saved:['已验证本机恢复点。','Local restore point verified.','ローカル復元ポイントを検証しました。','Локальная точка проверена.','로컬 복원 지점을 확인했습니다.','ตรวจสอบจุดกู้คืนในเครื่องแล้ว'],
    counts:['{c} 张角色卡，{b} 本世界书，{e} 个条目，{v} 份版本快照，{d} 份草稿','{c} cards, {b} books, {e} entries, {v} snapshots, {d} drafts','カード {c}、ブック {b}、項目 {e}、スナップショット {v}、下書き {d}','Карточки: {c}, книги: {b}, записи: {e}, снимки: {v}, черновики: {d}','카드 {c}장, 월드북 {b}권, 항목 {e}개, 스냅샷 {v}개, 초안 {d}개','การ์ด {c} ใบ หนังสือ {b} เล่ม รายการ {e} ข้อ ภาพบันทึก {v} ชุด ฉบับร่าง {d} ชุด'],
    use:['使用这份恢复点…','Use this restore point…','このポイントから復元…','Использовать эту точку…','이 복원 지점 사용…','ใช้จุดกู้คืนนี้…'],
    download:['下载这份恢复点','Download this restore point','復元ポイントをダウンロード','Скачать эту точку','복원 지점 다운로드','ดาวน์โหลดจุดกู้คืนนี้'],
    folderError:['无法访问恢复点文件夹。请检查磁盘，或重新选择文件夹。','The restore point folder is unavailable. Check the drive or choose the folder again.','復元フォルダーを開けません。ドライブを確認するか選び直してください。','Папка копий недоступна. Проверьте диск или выберите папку снова.','복원 폴더를 열 수 없습니다. 드라이브를 확인하거나 폴더를 다시 선택하세요.','เข้าถึงโฟลเดอร์จุดกู้คืนไม่ได้ ตรวจไดรฟ์หรือเลือกโฟลเดอร์อีกครั้ง'],
    configError:['无法读取本机的恢复点设置。请在「整库备份」或恢复页重新选择原文件夹，以找回已有恢复点并启用自动备份。','Quilvori cannot read the restore point settings. Choose the original folder on the Backup or recovery page to reconnect saved copies and enable automatic backups.','復元ポイントの設定を読み取れません。バックアップ画面または復元画面で元のフォルダーを選び直すと、保存済みのコピーに接続し自動バックアップを再開できます。','Не удалось прочитать настройки точек восстановления. Выберите прежнюю папку на странице копирования или восстановления, чтобы подключить сохранённые копии и включить автокопирование.','복원 지점 설정을 읽을 수 없습니다. 백업 또는 복구 화면에서 원래 폴더를 다시 선택하면 기존 사본을 연결하고 자동 백업을 켤 수 있습니다.','อ่านการตั้งค่าจุดกู้คืนไม่ได้ เลือกโฟลเดอร์เดิมในหน้าสำรองหรือหน้ากู้คืนเพื่อเชื่อมต่อสำเนาที่มีอยู่และเปิดการสำรองอัตโนมัติ'],
    lastFolder:['上次选择的文件夹','Last selected folder','前回選んだフォルダー','Последняя выбранная папка','마지막으로 선택한 폴더','โฟลเดอร์ที่เลือกไว้ครั้งล่าสุด'],
    damaged:['恢复点校验失败。已有可读备份仍保存在原文件夹。','The restore point failed verification. Earlier readable copies remain in the folder.','復元ポイントの検証に失敗しました。既存の有効なコピーは保存されています。','Проверка точки не прошла. Прежние читаемые копии остались в папке.','복원 지점 검증에 실패했습니다. 읽을 수 있는 이전 사본은 폴더에 남아 있습니다.','ตรวจสอบจุดกู้คืนไม่ผ่าน สำเนาเดิมที่อ่านได้ยังอยู่ในโฟลเดอร์'],
    separate:['请选择应用资料目录以外的文件夹。','Choose a folder outside the application data directory.','アプリのデータ領域外のフォルダーを選択してください。','Выберите папку вне каталога данных приложения.','앱 데이터 디렉터리 밖의 폴더를 선택하세요.','เลือกโฟลเดอร์ที่อยู่นอกไดเรกทอรีข้อมูลแอป'],
    stale:['资料库或恢复点目录已改变，请重试。','The library or backup destination changed. Try again.','ライブラリまたは保存先が変わりました。再度お試しください。','Библиотека или папка копий изменилась. Повторите.','라이브러리 또는 저장 위치가 변경되었습니다. 다시 시도하세요.','คลังหรือตำแหน่งสำรองเปลี่ยนไป โปรดลองอีกครั้ง'],
    trim:['已保存恢复点。部分旧副本需在文件夹中整理。','Restore point saved. Some older copies could not be rotated.','保存しました。古いコピーの一部はフォルダーで整理してください。','Точка сохранена. Часть старых копий осталась в папке.','저장했습니다. 일부 이전 사본을 정리하지 못했습니다.','บันทึกจุดกู้คืนแล้ว สำเนาเก่าบางชุดยังไม่ได้หมุนเวียน'],
    proceed:['此次操作前未能建立恢复点，仍要继续吗？','A restore point could not be saved first. Continue with this operation?','操作前に復元ポイントを作れませんでした。続行しますか？','Не удалось создать точку перед операцией. Продолжить?','작업 전 복원 지점을 만들지 못했습니다. 계속할까요?','สร้างจุดกู้คืนก่อนดำเนินการไม่ได้ ต้องการทำต่อหรือไม่'],
    migrate:['迁移前未能建立恢复点。仍要迁移到新版资料库吗？取消后可重新选择备份文件夹，再点「重试」。','Quilvori could not save a restore point before upgrading the library. Upgrade now? Cancel to reconnect your backup folder, then choose Retry.','移行前の復元ポイントを作成できませんでした。今すぐライブラリを移行しますか？キャンセルすると保存先を選び直して再試行できます。','Не удалось создать точку до обновления библиотеки. Обновить сейчас? Если отменить, можно выбрать папку копий и повторить.','이전 전 복원 지점을 만들지 못했습니다. 라이브러리를 지금 이전할까요? 취소한 후 백업 폴더를 다시 연결하고 재시도할 수 있습니다.','สร้างจุดกู้คืนก่อนอัปเกรดคลังไม่ได้ ต้องการอัปเกรดตอนนี้หรือไม่ หากยกเลิก สามารถเลือกโฟลเดอร์สำรองแล้วลองใหม่'],
    cancelled:['已取消此次资料库变更。','Library change cancelled.','ライブラリの変更をキャンセルしました。','Изменение библиотеки отменено.','라이브러리 변경을 취소했습니다.','ยกเลิกการเปลี่ยนแปลงคลังแล้ว'],
    database:['自动恢复点需要可读的 IndexedDB。可以手动导出当前作品库。','Automatic restore points need a readable IndexedDB library. You can export your current works manually.','自動復元ポイントには読み取り可能な IndexedDB が必要です。現在の作品は手動で書き出せます。','Для автоматических точек нужна доступная библиотека IndexedDB. Текущие работы можно экспортировать вручную.','자동 복원 지점에는 읽을 수 있는 IndexedDB가 필요합니다. 현재 작품은 직접 내보낼 수 있습니다.','จุดกู้คืนอัตโนมัติต้องใช้ IndexedDB ที่อ่านได้ คุณยังส่งออกผลงานด้วยตนเองได้'],
  };
  const langs=['zh','en','ja','ru','ko','th'];
  root.TAI18n?.add({},Object.fromEntries(Object.entries(phrases).map(([k,values])=>['points.'+k,
    Object.fromEntries(langs.map((lang,i)=>[lang,values[i]]))])));
  const api=()=>root.nijanDesktop?.restorePoints;
  const t=(key,vars)=>root.TAI18n.t('points.'+key,vars);
  const idleMs=20000,minInterval=5*60000;
  let state=null,healthy=false,timer,active=false,previousAttempt=0,queue=Promise.resolve(),statusMessage='',warned='',view=null,lastEmptyStamp=null;
  const labels=['characters','worldBooks','worldEntries','versions','drafts','records'];
  const hash=async bytes=>Array.from(new Uint8Array(await root.crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
  const stamp=(identity,revision,token)=>hash(new TextEncoder().encode(JSON.stringify([identity,revision,token])));
  const errorKey=error=>{
    const key=String(error?.code || '').replace(/^points\./,'');
    return ['stale','damaged','separate','folderError','database','configError'].includes(key)?key:'damaged';
  };
  function message(key){
    if(key==='saved' || key==='trim')warned='';
    statusMessage=key;render();
  }
  function schedule(){
    clearTimeout(timer);
    if(!healthy || !state?.enabled)return;
    timer=setTimeout(()=>void capture(null,false).catch(()=>schedule()),Math.max(idleMs,previousAttempt+minInterval-Date.now()));
  }
  function hasContent(lib,work){
    const empty=root.TAStore.emptyLibrary();
    return root.TAStore.collections.some(k=>lib[k]?.length) || lib.memoryHtml?.trim() ||
      lib.timeline?.notes?.length || lib.timeline?.beats?.length || lib.graph?.nodes?.length || lib.graph?.edges?.length ||
      JSON.stringify(lib.sections)!==JSON.stringify(empty.sections) || (lib.meta?.name && lib.meta.name!==empty.meta.name) ||
      ['drafts','versions','records','limits'].some(k=>work?.[k]?.length);
  }
  async function verifyAndSave(info,snapshot,key,guard){
    if(!hasContent(snapshot.library,snapshot.state)){lastEmptyStamp=key;message('noWorks');return;}
    lastEmptyStamp=null;
    message('verify');
    const packet=root.TAFormats.backupOf(snapshot.library,snapshot.state,snapshot.syncHints);
    const blob=await root.TAFormats.backupBlob(packet);
    const report=await root.TABackupRehearsal.run(blob);
    if(!report?.verification || report.verification.differences.length)throw Error('readback');
    const bytes=new Uint8Array(await blob.arrayBuffer()),sha256=await hash(bytes);
    if(guard && !await guard())throw Object.assign(new Error(),{code:'points.stale'});
    state=await api().save({generation:info.generation,latest:info.latest,stamp:key,sha256,bytes,
      counts:Object.fromEntries(labels.map(k=>[k,report.counts[k] ?? 0]))});
    message(state.cleanup?'trim':'saved');
  }
  async function captureState(migration,ensure,protecting){
    const info=state=await api().status();
    if(info.configuration==='unreadable')throw Object.assign(new Error(),{code:'points.configError'});
    if(!info.enabled)return;
    if(info.unavailable)throw Object.assign(new Error(),{code:'points.folderError'});
    if(migration){
      const snapshot=await migration();
      if(!hasContent(snapshot.library,snapshot.state))return;
      const mark=await hash(new TextEncoder().encode(JSON.stringify([snapshot.library,snapshot.state])));
      if(info.stamp!==mark || !await api().check(info.generation,info.latest))await verifyAndSave(info,snapshot,mark);
      return;
    }
    if(!healthy){
      if(protecting)throw Object.assign(new Error(),{code:'points.database'});
      return;
    }
    if(!root.TALibraryDB.database())throw Object.assign(new Error(),{code:'points.database'});
    const db=root.TALibraryDB, identity=db.identity(),revision=db.revision();
    const token=(await db.replacementGuard()).token;
    const mark=await stamp(identity,revision,token);
    if(mark===lastEmptyStamp){message('noWorks');return;}
    if(info.stamp===mark && (!ensure || await api().check(info.generation,info.latest))){message('saved');return;}
    const snapshot=await db.workingState(true);
    if(snapshot.revision!==revision || snapshot.token!==token)throw Object.assign(new Error(),{code:'points.stale'});
    const current=async()=>db.identity()===identity && db.revision()===revision && (await db.replacementGuard()).token===token;
    await verifyAndSave(info,snapshot,mark,current);
  }
  function capture(migration,ensure=true,protecting=false){
    if(!api())return Promise.resolve();
    const job=queue.then(async()=>{
      active=true;previousAttempt=Date.now();render();
      try{await captureState(migration,ensure,protecting);}
      catch(error){
        const key=errorKey(error);
        if(warned!==key && !view?.panel.isConnected && root.TAUI?.state?.lib){root.TAUI.toast(t(key),{kind:'warning'});warned=key;}
        message(key);throw error;
      }finally{active=false;render();}
    });
    queue=job.catch(()=>{});
    return job;
  }
  async function beforeChange(migration){
    if(!api())return;
    try{await capture(migration,true,true);}
    catch(error){
      if(!root.confirm(t(errorKey(error))+'\n\n'+t(migration?'migrate':'proceed')))throw new Error(t('cancelled'));
    }
  }
  async function hasPrevious(){
    if(!api())return false;
    try{state=await api().status();return state.configuration==='unreadable' || state.hasSaved || state.points.length>0;}
    catch{return true;} // An unresponsive desktop bridge cannot confirm that this is a fresh profile.
  }
  function start(isHealthy){
    healthy=isHealthy;
    if(!api())return;
    clearTimeout(timer);
    root.addEventListener('quilvori-library-changed',schedule);
    void api().status().then(info=>{
      state=info;schedule();render();
      if(healthy && info.configuration==='unreadable' && warned!=='configError' && !view?.panel.isConnected){
        warned='configError';root.TAUI.toast(t('configError'),{kind:'warning'});
      }
    },()=>message('folderError'));
  }
  function element(tag,content){
    const el=document.createElement(tag);if(content!=null)el.textContent=content;return el;
  }
  function control(key,act,name,small=false){
    const el=element('button',t(key));el.type='button';el.className=small?'btn btn-small':'btn';el.dataset.pointAction=name;
    el.onclick=async()=>{
      const current=view;
      if(current.busy || active)return;
      current.busy=true;render();
      try{await act();}
      catch(error){message(errorKey(error));}
      finally{current.busy=false;render();}
    };
    return el;
  }
  function render(){
    if(!view?.panel.isConnected)return;
    const {body,note}=view;
    note.textContent=statusMessage?t(statusMessage):'';
    const signature=JSON.stringify([state,!!active,view.busy,healthy,root.TAI18n.prefs.lang]);
    if(signature===view.signature)return;
    view.signature=signature;
    const focus=body.contains(document.activeElement)?document.activeElement.dataset.pointAction:null;
    const section=document.createDocumentFragment();
    const controls=element('div');controls.className='row';
    controls.append(control('choose',async()=>{
      const info=await api().pick();if(!info)return;
      state=info;message('');if(healthy)await capture();
    },'choose'));
    if(state?.folder){
      const location=element('p',state.folder);location.className='help';location.dir='auto';location.dataset.noTranslate='';location.style.overflowWrap='anywhere';
      section.append(location);
      controls.append(control(state.enabled?'pause':'resume',async()=>{
        state=await api().enable(state.generation,!state.enabled);message('');
        if(healthy && state.enabled)await capture();else clearTimeout(timer);
      },'enable'));
      if(healthy && state.enabled)controls.append(control('now',()=>capture(),'save'));
    }
    section.append(controls);
    if(state?.folder && !state.enabled)section.append(element('p',t('paused')));
    if(state?.configuration==='unreadable'){
      section.append(element('p',t('configError')));
      if(state.folderHint){
        const hint=element('p',t('lastFolder')+' · '+state.folderHint);hint.className='help';hint.dir='auto';hint.dataset.noTranslate='';hint.style.overflowWrap='anywhere';section.append(hint);
      }
    }else if(state?.unavailable || state?.unreadable)section.append(element('p',t(state.unavailable?'folderError':'damaged')));
    const rows=state?.points || [];
    if(state?.folder && !state.unavailable && !rows.length)section.append(element('p',t('empty')));
    if(rows.length){
      const list=element('ul');list.className='stack';list.dataset.restorePointList='';
      for(const point of rows){
        const li=element('li'),time=element('time',new Date(point.time).toLocaleString(root.TAI18n.prefs.lang));
        time.dateTime=new Date(point.time).toISOString();time.dataset.noTranslate='';
        const counts=point.counts,details=element('p',t('counts',{c:counts.characters,b:counts.worldBooks,e:counts.worldEntries,v:counts.versions,d:counts.drafts}));
        details.className='help';li.append(time,details,control(view.restoreFile?'use':'download',async()=>{
          const current=view;
          const bytes=await api().read(state.generation,point.id);
          if(current!==view || !current.panel.isConnected)return;
          const file=new File([bytes],'Quilvori-'+time.dateTime.replace(/:/g,'-')+'.json',{type:'application/json'});
          if(current.restoreFile)await current.restoreFile(file);
          else root.TAUI.downloadBlob(file.name,file);
        },point.id,true));list.append(li);
      }
      section.append(list);
    }
    body.replaceChildren(section);
    for(const button of body.querySelectorAll('button'))button.disabled=active || view.busy;
    if(focus)Array.from(body.querySelectorAll('button')).find(b=>b.dataset.pointAction===focus)?.focus({preventScroll:true});
  }
  function mount(container,restoreFile){
    if(!api())return;
    const panel=element('section');panel.className='paper stack';panel.dataset.restorePoints='';
    const heading=element('h3',t('title')),help=element('p',t('help')),body=element('div'),note=element('p');
    help.className=note.className='help';note.setAttribute('role','status');note.dataset.pointStatus='';
    panel.append(heading,help,body,note);container.append(panel);
    view={panel,body,note,restoreFile,busy:false,signature:null};render();
    void api().status().then(info=>{state=info;render();},()=>message('folderError'));
  }
  root.TARestorePoints={start,mount,beforeChange,hasPrevious};
})(globalThis);
