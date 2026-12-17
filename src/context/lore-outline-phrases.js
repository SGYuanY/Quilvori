(function(root){
  if(!root.TAI18n?.add)return;
  const locales=['zh','en','ja','ru','ko','th'];
  const row=values=>Object.fromEntries(locales.map((lang,i)=>[lang,values[i]]));
  const phrases=[
    ['大型世界书的依赖图待更新。','The dependency map for this large world book needs an update.','この大きなワールドブックの依存関係図は更新が必要です。',
      'Карту зависимостей этой большой книги мира нужно обновить.','이 대용량 세계관 책의 의존 관계도를 갱신해야 합니다.','ต้องอัปเดตแผนผังความสัมพันธ์ของหนังสือโลกเล่มใหญ่นี้'],
    ['重新计算依赖图','Recalculate dependency map','依存関係図を再計算','Пересчитать карту зависимостей','의존 관계도 다시 계산','คำนวณแผนผังความสัมพันธ์ใหม่'],
    ['按群像大纲','By ensemble','群像の見出し別','По группам персонажей','인물별 개요','ตามกลุ่มตัวละคร'],
    ['条目批量管理','Manage entries','項目を一括管理','Пакетная правка записей','항목 일괄 관리','จัดการหลายรายการ'],
    ['清除所选条目','Clear selection','選択解除','Снять выделение','선택 해제','ล้างการเลือก'],
    ['展开全部分组','Expand all groups','すべてのグループを展開','Развернуть все группы','모든 그룹 펼치기','ขยายทุกกลุ่ม'],
    ['折叠全部分组','Collapse all groups','すべてのグループを折りたたむ','Свернуть все группы','모든 그룹 접기','ยุบทุกกลุ่ม'],
    ['启用状态','Enabled state','有効・無効','Состояние','사용 상태','สถานะเปิดใช้'],
    ['注入深度 @D','Depth @D','挿入深度 @D','Глубина вставки @D','삽입 깊이 @D','ความลึกการแทรก @D'],
    ['顺序起始值','Starting order','順序の初期値','Начальный порядок','순서 시작값','ลำดับเริ่มต้น'],
    ['顺序递增值','Order increment','順序の増分','Шаг порядка','순서 증가값','ช่วงเพิ่มลำดับ'],
    ['批量应用','Apply to selected','選択項目に適用','Применить к выбранным','선택 항목에 적용','ใช้กับรายการที่เลือก'],
    ['按书内顺序递增。仅改填写的栏位，移动条目不改变注入顺序。','Order increases in book order. Only filled fields change. Moving entries leaves their injection order intact.','書内の並び順に数値を増やします。入力した欄だけが変わり、項目を移動しても挿入順は変わりません。','Значения растут в порядке записей в книге. Меняются только заполненные поля. Перемещение не меняет порядок вставки.','책 안의 항목 순서대로 값이 증가합니다. 입력한 필드만 바뀌며 항목을 이동해도 삽입 순서는 유지됩니다.','เพิ่มค่าตามลำดับในหนังสือ แก้เฉพาะช่องที่กรอก การย้ายรายการจะคงลำดับการแทรกไว้'],
    ['批量修改条目前','Before batch entry edits','項目の一括編集前','До массовой правки записей','항목 일괄 편집 전','ก่อนแก้ไขหลายรายการ'],
    ['移动条目前','Before moving an entry','項目の移動前','До перемещения записи','항목 이동 전','ก่อนย้ายรายการ'],
    ['所选条目无需修改。','No changes to the selected entries.','選択した項目に変更はありません。','Выбранные записи не изменились.','선택한 항목에 변경 사항이 없습니다.','ไม่มีการเปลี่ยนแปลงในรายการที่เลือก'],
  ];
  const templates={
    'outline.summary':['{count} 条 · 启用 {enabled} · 约 {tokens} Token','{count} entries · {enabled} enabled · ≈ {tokens} tokens','{count} 件 · 有効 {enabled} 件 · 約 {tokens} トークン','Записей {count} · включено {enabled} · ≈ {tokens} токенов','{count}개 · 활성 {enabled}개 · 약 {tokens}토큰','{count} รายการ · เปิดใช้ {enabled} · ประมาณ {tokens} โทเคน'],
    'outline.selected':['已选 {count} 条','{count} selected','{count} 件を選択','Выбрано {count}','{count}개 선택','เลือกแล้ว {count} รายการ'],
    'outline.selectGroup':['全选「{title}」中的筛选结果','Select all filtered entries in {title}','「{title}」の絞り込み結果をすべて選択','Выбрать все отфильтрованные записи группы «{title}»','{title} 그룹에서 필터에 맞는 모든 항목 선택','เลือกผลลัพธ์ที่กรองในกลุ่ม {title} ทั้งหมด'],
    'outline.select':['选择条目「{title}」','Select entry {title}','項目「{title}」を選択','Выбрать запись «{title}»','{title} 항목 선택','เลือกรายการ {title}'],
    'outline.up':['将「{title}」在组内上移','Move {title} up in its group','「{title}」をグループ内で上へ移動','Поднять «{title}» в группе','그룹에서 {title} 위로 이동','ย้าย {title} ขึ้นในกลุ่ม'],
    'outline.down':['将「{title}」在组内下移','Move {title} down in its group','「{title}」をグループ内で下へ移動','Опустить «{title}» в группе','그룹에서 {title} 아래로 이동','ย้าย {title} ลงในกลุ่ม'],
    'outline.saved':['已更新 {count} 条世界书条目。','Updated {count} world book entries.','世界書の {count} 件を更新しました。','Обновлено записей книги мира — {count}.','월드북 항목 {count}개를 수정했습니다.','อัปเดตรายการในหนังสือโลกแล้ว {count} รายการ'],
    'outline.stale':['世界书或所选条目已变化，请重新选择。','The book or selected entries changed. Reselect them.','世界書または選択項目が変わりました。選択し直してください。','Книга или записи изменились. Выберите их заново.','월드북이나 선택 항목이 변경되었습니다. 다시 선택하세요.','หนังสือโลกหรือรายการที่เลือกเปลี่ยนไป โปรดเลือกอีกครั้ง'],
    'outline.invalid':['请检查注入位置、深度和顺序。深度不能为负，递增值须为正整数。','Check position, depth and order. Use a nonnegative depth and a positive integer increment.','位置、深度、順序を確認してください。深度は 0 以上、増分は正の整数です。','Проверьте позицию, глубину и порядок. Глубина не может быть отрицательной, шаг должен быть целым и положительным.','위치, 깊이 및 순서를 확인하세요. 깊이는 0 이상, 증가값은 양의 정수여야 합니다.','ตรวจตำแหน่ง ความลึก และลำดับ ความลึกต้องไม่ติดลบ และช่วงเพิ่มต้องเป็นจำนวนเต็มบวก'],
  };
  root.TAI18n.add(Object.fromEntries(phrases.map(values=>[values[0],row(values)])),
    Object.fromEntries(Object.entries(templates).map(([key,values])=>[key,row(values)])));
})(globalThis);
