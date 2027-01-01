(function(root){
  'use strict';
  const row=(zh,en,ja,ru,ko,th)=>({zh,en,ja,ru,ko,th});
  root.TAI18n?.add?.({
    '后台任务':row('后台任务','Background tasks','バックグラウンドタスク','Фоновые задачи','백그라운드 작업','งานเบื้องหลัง'),
    '任务已在运行。':row('任务已在运行。','This task is already running.','このタスクは実行中です。','Задача уже выполняется.','이미 실행 중인 작업입니다.','งานนี้กำลังทำงานอยู่'),
    '目标已更改，请重新检查后再应用。':row('目标已更改，请重新检查后再应用。','The target changed. Review it before applying.','対象が変わりました。適用前に確認してください。','Объект изменён. Проверьте его перед применением.','대상이 바뀌었습니다. 적용하기 전에 확인하세요.','เป้าหมายเปลี่ยนไปแล้ว โปรดตรวจสอบก่อนนำไปใช้'),
    '查看结果':row('查看结果','View result','結果を見る','Показать результат','결과 보기','ดูผลลัพธ์'),
    '查看详情':row('查看详情','View details','詳細を見る','Подробнее','자세히 보기','ดูรายละเอียด'),
  },{
    'bgTask.running':row('{name} · 进行中','{name} · Running','{name} · 実行中','{name} · Выполняется','{name} · 진행 중','{name} · กำลังทำงาน'),
    'bgTask.ready':row('{name} · 已完成','{name} · Complete','{name} · 完了','{name} · Готово','{name} · 완료','{name} · เสร็จแล้ว'),
    'bgTask.error':row('{name} · 未完成','{name} · Failed','{name} · 失敗','{name} · Ошибка','{name} · 실패','{name} · ไม่สำเร็จ'),
    'bgTask.cancel':row('取消任务「{name}」','Cancel “{name}”','「{name}」をキャンセル','Отменить «{name}»','‘{name}’ 취소','ยกเลิก “{name}”'),
    'bgTask.close':row('关闭任务「{name}」','Dismiss “{name}”','「{name}」を閉じる','Закрыть «{name}»','‘{name}’ 닫기','ปิด “{name}”'),
  });
})(globalThis);
