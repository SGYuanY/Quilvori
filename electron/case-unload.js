'use strict';

const prompts={
  en:['Discard unsaved dialogue test edits and leave?','Keep editing','Discard and leave'],
  zh:['放弃未保存的对话测试用例修改并离开？','继续编辑','放弃并离开'],
  ja:['未保存の会話テストケースの編集を破棄して閉じますか？','編集を続ける','破棄して閉じる'],
  ru:['Отменить несохранённые изменения тестовых диалогов и выйти?','Продолжить редактирование','Отменить изменения и выйти'],
  ko:['저장하지 않은 대화 테스트 변경 사항을 버리고 나갈까요?','계속 편집','버리고 나가기'],
  th:['ต้องการทิ้งการแก้ไขกรณีทดสอบบทสนทนาที่ยังไม่ได้บันทึกแล้วออกหรือไม่','แก้ไขต่อ','ทิ้งแล้วออก'],
};

function installCaseUnload(ipc,dialog,ownerFor){
  ipc.on('dialogue:confirm-unload',(event,language)=>{
    let discard=false;
    try{
      const win=ownerFor(event);
      if(win){
        const lang=typeof language==='string'?language.toLowerCase().split('-')[0]:'en';
        const [message,keep,leave]=Object.hasOwn(prompts,lang)?prompts[lang]:prompts.en;
        discard=dialog.showMessageBoxSync(win,{type:'warning',title:'Quilvori',message,buttons:[keep,leave],
          defaultId:0,cancelId:0,noLink:true})===1;
      }
    }catch{/* A disappearing window or unavailable native dialog must preserve the edit. */}
    event.returnValue=discard;
  });
}

module.exports={installCaseUnload};
