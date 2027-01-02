/* Generated from src/story/. */
(function (root) {
  if (!root.TAI18n) return;
  const languages = ['zh','en','ja','ru','ko','th'];
  const rows = {
    condition:['剧情条件','Story condition','物語の条件','Сюжетное условие','이야기 조건','เงื่อนไขเนื้อเรื่อง'],
    add:['添加剧情条件','Add story condition','物語の条件を追加','Добавить условие','이야기 조건 추가','เพิ่มเงื่อนไขเนื้อเรื่อง'],
    edit:['编辑条件','Edit condition','条件を編集','Изменить условие','조건 편집','แก้ไขเงื่อนไข'],
    repair:['修复条件','Repair condition','条件を修復','Исправить условие','조건 복구','ซ่อมแซมเงื่อนไข'],
    try:['分支试玩','Try branches','分岐を試す','Проверить ветви','분기 플레이테스트','ทดลองเล่นแต่ละเส้นทาง'],
    kit:['下载官方酒馆伴侣 (.zip)','Download Quilvori Companion (.zip)','Quilvori 公式酒場コンパニオンをダウンロード (.zip)','Скачать официальный компаньон Quilvori (.zip)','Quilvori 공식 선술집 컴패니언 다운로드 (.zip)','ดาวน์โหลด Quilvori Companion อย่างเป็นทางการ (.zip)'],
    empty:['选择一项玩家行动，决定角色从何时起可以读到这个条目。','Choose the player action that makes this entry available to a character.','この項目をキャラクターに開示するプレイヤーの行動を選びます。','Выберите действие игрока, после которого запись станет доступна персонажу.','인물이 이 항목을 볼 수 있게 하는 플레이어 행동을 정하세요.','เลือกการกระทำของผู้เล่นที่จะเปิดรายการนี้ให้ตัวละคร'],
    invalid:['无法读取这个条目的剧情条件。修复后可以继续试玩。','This entry has an unreadable condition. Repair it to try its branches.','この項目の条件を読み取れません。修復すると分岐を試せます。','Условие записи не читается. Исправьте его для проверки ветвей.','이 항목의 조건을 읽을 수 없습니다. 복구하면 분기를 시험할 수 있습니다.','ไม่สามารถอ่านเงื่อนไขของรายการนี้ได้ ซ่อมแซมเพื่อทดลองแต่ละเส้นทาง'],
    ruleSummary:['{speaker}在玩家选择「{action}」后可读到本条。','Available to {speaker} after the player chooses “{action}”.','プレイヤーが「{action}」を選ぶと、{speaker}に開示されます。','Запись доступна персонажу «{speaker}», когда игрок выбирает «{action}».','플레이어가 ‘{action}’을 선택하면 {speaker}에게 공개됩니다.','เปิดให้ {speaker} เมื่อผู้เล่นเลือก “{action}”'],
    unsaved:['剧情条件有未保存的更改','Unsaved story condition','物語の条件に未保存の変更があります','Сюжетное условие не сохранено','저장하지 않은 이야기 조건','มีเงื่อนไขเนื้อเรื่องที่ยังไม่บันทึก'],
    speaker:['向哪个角色开放','Character who can learn this','開示するキャラクター','Кто может узнать об этом','이 내용을 알게 될 인물','ตัวละครที่จะรับรู้ข้อมูลนี้'],
    speakerPlaceholder:['当前发言角色','Current speaker','現在の話者','Текущий говорящий','현재 발화자','ตัวละครที่กำลังพูด'],
    speakerHelp:['留空使用当前发言角色。限定一人时，填写其在酒馆中的角色名。','Leave blank for the current speaker, or enter a character’s name as it appears in SillyTavern.','空欄なら現在の話者が対象です。特定の人物に限る場合は酒場での名前を入力します。','Оставьте поле пустым для текущего говорящего или укажите имя персонажа из SillyTavern.','비워 두면 현재 발화자에게 적용됩니다. 한 명에게만 적용하려면 SillyTavern의 인물 이름을 입력하세요.','เว้นว่างเพื่อใช้กับผู้พูดปัจจุบัน หรือใส่ชื่อตัวละครให้ตรงกับที่ใช้ใน SillyTavern'],
    reveal:['开放条目的行动','Action that unlocks the entry','項目を開示する行動','Действие, открывающее запись','항목을 여는 행동','การกระทำที่เปิดรายการ'],
    revealPlaceholder:['把密信交给大副','Give the letter to the first mate','一等航海士に密書を渡す','Передать письмо старпому','일등항해사에게 편지 건네기','ยื่นจดหมายให้ต้นเรือ'],
    alternative:['保持隐藏的另一项行动（可选）','Alternative action that keeps it hidden (optional)','秘密のままにする別の行動（任意）','Другое действие, оставляющее запись скрытой (необязательно)','계속 숨기는 대안 행동 (선택)','การกระทำอีกทางที่ยังคงปิดรายการ (ไม่บังคับ)'],
    alternativePlaceholder:['把密信投入火盆','Burn the letter','密書を火鉢に入れる','Сжечь письмо','편지 태우기','เผาจดหมาย'],
    save:['保存并试玩','Save and try','保存して試す','Сохранить и проверить','저장하고 시험하기','บันทึกและทดลองเล่น'],
    discard:['取消编辑','Cancel edit','編集を取り消す','Отменить правку','편집 취소','ยกเลิกการแก้ไข'],
    changed:['剧情条件已在别处更改。取消编辑后再打开，可以载入最新条件。','This condition changed elsewhere. Cancel this edit and reopen it to load the current rule.','条件が別の場所で変更されました。編集を取り消し、開き直すと最新の条件を読み込めます。','Условие изменилось в другом месте. Отмените правку и заново откройте условие.','다른 곳에서 조건을 수정했습니다. 편집을 취소하고 다시 열어 최신 조건을 불러오세요.','เงื่อนไขถูกเปลี่ยนจากที่อื่น ให้ยกเลิกการแก้ไขแล้วเปิดใหม่เพื่อโหลดเงื่อนไขปัจจุบัน'],
    remove:['移除剧情条件','Remove story condition','物語の条件を削除','Убрать сюжетное условие','이야기 조건 제거','นำเงื่อนไขเนื้อเรื่องออก'],
    removeHelp:['下次导出时，这个条目将按普通世界书设置触发。可从世界书的「撤销」恢复剧情条件。','On the next export, this entry will follow the usual world-book triggers. Use Undo in the world book to restore the condition.','次回の書き出しから、通常のワールドブックの条件で発動します。ブックの「元に戻す」で条件を復元できます。','При следующем экспорте запись будет использовать обычные триггеры книги. Отмена в редакторе книги вернёт условие.','다음 내보내기부터 일반 월드북 발동 설정을 따릅니다. 월드북의 실행 취소로 조건을 복원할 수 있습니다.','เมื่อส่งออกครั้งถัดไป รายการนี้จะใช้เงื่อนไขการเปิดใช้ปกติของเวิลด์บุ๊ก กดเลิกทำในเวิลด์บุ๊กเพื่อกู้เงื่อนไขกลับคืน'],
    invalidActions:['请填写开放行动。填写另一项行动时，请使用不同的名称。','Enter an unlock action. Give the alternative a different name if you add one.','開示する行動を入力してください。別の行動を加える場合は異なる名前にします。','Введите открывающее действие. Для альтернативы используйте другое название.','항목을 여는 행동을 입력하세요. 대안 행동에는 다른 이름을 사용하세요.','กรอกการกระทำที่เปิดรายการ หากมีทางเลือกอื่นให้ใช้ชื่อต่างกัน'],
    savedOnly:['本次试玩使用已保存的条件。选择「保存并试玩」即可测试正在编辑的改动。','This rehearsal uses the saved condition. Choose Save and try to test your edits.','この試遊には保存済みの条件を使用します。「保存して試す」で編集内容を試せます。','Проверяется сохранённое условие. Выберите «Сохранить и проверить», чтобы испытать правку.','저장한 조건으로 시험 중입니다. 편집한 내용을 시험하려면 저장하고 시험하기를 누르세요.','การทดลองนี้ใช้เงื่อนไขที่บันทึกแล้ว เลือกบันทึกและทดลองเล่นเพื่อทดสอบสิ่งที่แก้ไข'],
    trySpeaker:['以谁的视角试玩','Rehearsal speaker','試す話者','Говорящий для проверки','시험할 발화자','ผู้พูดสำหรับการทดลอง'],
    back:['退回选择前','Rewind to the choice','選択前に戻る','Вернуться к выбору','선택 전으로 돌아가기','ย้อนกลับไปก่อนเลือก'],
    routes:['回看分支','Revisit a branch','分岐を振り返る','Вернуться к ветви','분기 다시 보기','กลับไปดูเส้นทาง'],
    start:['选择前','Before the choice','選択前','До выбора','선택 전','ก่อนตัดสินใจ'],
    disabled:['条目已停用','Entry disabled','項目は無効です','Запись отключена','항목 비활성화됨','ปิดใช้รายการแล้ว'],
    otherSpeaker:['当前发言角色不在开放范围内','Outside this speaker’s scope','この話者は開示の対象外です','Недоступно этому говорящему','이 발화자에게는 공개되지 않음','ไม่เปิดให้ผู้พูดคนนี้'],
    eligible:['剧情已解锁，可进入候选','Unlocked and eligible for scanning','開示済み・スキャン対象','Условие выполнено, запись доступна для сканирования','조건 충족 · 스캔 후보','ปลดล็อกแล้วและเข้าข่ายการสแกน'],
    locked:['剧情尚未解锁','Story condition locked','物語の条件は未達成','Сюжетное условие не выполнено','이야기 조건 미충족','ยังไม่ปลดล็อกเงื่อนไขเนื้อเรื่อง'],
    source:['第 {turn} 条消息 · {action}','Message {turn} · {action}','メッセージ {turn} · {action}','Сообщение {turn} · {action}','메시지 {turn} · {action}','ข้อความที่ {turn} · {action}'],
    prediction:['试玩显示候选条目。实际注入还取决于酒馆的关键词和预算，可在对话回放中查看。','Rehearsal shows eligibility. SillyTavern also applies its triggers and budget; the turn replay shows the recorded outcome.','試遊では候補への採否を確認します。実際の挿入には酒場のトリガーと予算も適用され、結果は会話の再現で確認できます。','Проверка показывает допуск. SillyTavern также применяет триггеры и бюджет. Итог виден в записи хода.','시험은 후보 여부를 보여줍니다. 실제 삽입은 SillyTavern의 키워드와 예산에도 따르며 대화 재생에서 기록을 확인할 수 있습니다.','การทดลองแสดงว่ารายการเข้าข่ายหรือไม่ SillyTavern ยังพิจารณาทริกเกอร์และงบโทเคน ดูผลที่บันทึกไว้ได้ในการเล่นซ้ำ'],
  };
  root.TAI18n.add({}, Object.fromEntries(Object.entries(rows).map(([key,values]) =>
    ['story.' + key, Object.fromEntries(languages.map((language,index) => [language,values[index]]))])));
})(globalThis);
(function(root){
  const rows={
    install:['解压官方酒馆伴侣 ZIP，将 quilvori-story 文件夹放入酒馆用户目录的 extensions/ 下，再刷新酒馆。','Extract the Quilvori Companion ZIP, put the quilvori-story folder in extensions/ in your SillyTavern user profile, then reload SillyTavern.','公式コンパニオンの ZIP を展開し、quilvori-story フォルダーを SillyTavern のユーザーディレクトリ内の extensions/ に置き、再読み込みします。','Распакуйте ZIP официального компаньона, поместите папку quilvori-story в extensions/ своего профиля SillyTavern и обновите страницу.','공식 컴패니언 ZIP을 풀고 quilvori-story 폴더를 SillyTavern 사용자 폴더의 extensions/ 안에 넣은 뒤 새로고침하세요.','แตก ZIP ของ Companion อย่างเป็นทางการ วางโฟลเดอร์ quilvori-story ใน extensions/ ของโปรไฟล์ผู้ใช้ SillyTavern แล้วรีโหลดหน้าเว็บ'],
    title:['回看酒馆实况','Review a Tavern turn','酒場のターンを確認','Просмотр хода в Tavern','Tavern 턴 살펴보기','ทบทวนเทิร์นใน Tavern'],
    guide:['在酒馆回复的书本按钮中导出回合记录，可与当前规则或另一次重演对照。','Export a turn from the reply’s story controls in SillyTavern to compare it with this rule or another replay.','SillyTavern の返信からターン記録を書き出して、現在のルールや別の再演と比較します。','Экспортируйте ход из меню ответа SillyTavern и сравните его с текущим правилом или повтором.','SillyTavern 답변의 스토리 메뉴에서 턴 기록을 내보내 현재 규칙이나 다른 재연과 비교하세요.','ส่งออกบันทึกเทิร์นจากเมนูเรื่องราวของคำตอบใน SillyTavern เพื่อเทียบกับกฎปัจจุบันหรือการเล่นซ้ำ'],
    load:['打开回合记录','Open turn record','ターン記録を開く','Открыть запись хода','턴 기록 열기','เปิดบันทึกเทิร์น'],
    compare:['对比另一份重演记录','Compare a replay','再演記録と比較','Сравнить с повтором','재연 기록과 비교','เทียบกับการเล่นซ้ำ'],
    clear:['关闭记录','Close records','記録を閉じる','Закрыть записи','기록 닫기','ปิดบันทึก'],
    invalid:['无法读取此回合记录。请选择酒馆扩展导出的 JSON。','This turn record could not be read. Choose a JSON exported by the Tavern extension.','記録を読み込めません。拡張機能から出力した JSON を選んでください。','Не удалось прочесть ход. Выберите JSON из расширения Tavern.','턴 기록을 읽을 수 없습니다. Tavern 확장에서 내보낸 JSON을 선택하세요.','อ่านบันทึกไม่ได้ โปรดเลือก JSON ที่ส่งออกจากส่วนขยาย Tavern'],
    large:['回合记录超过 16 MiB。','The turn record exceeds 16 MiB.','ターン記録が 16 MiB を超えています。','Размер записи превышает 16 МиБ.','턴 기록이 16 MiB를 초과합니다.','บันทึกเทิร์นมีขนาดเกิน 16 MiB'],
    mismatch:['说话人或先前的对话不同，请选择从同一轮开始的重演。','The speaker or earlier dialogue differs. Choose a replay of the same turn.','話者か直前の会話が異なります。同じターンの再演を選んでください。','Говорящий или предыстория отличаются. Выберите повтор того же хода.','화자 또는 앞선 대화가 다릅니다. 같은 턴의 재연을 선택하세요.','ผู้พูดหรือบทสนทนาก่อนหน้าไม่ตรงกัน โปรดเลือกการเล่นซ้ำจากเทิร์นเดียวกัน'],
    original:['原回复','Original reply','元の返信','Исходный ответ','원래 답변','คำตอบเดิม'],
    revised:['重演回复','Replay reply','再演の返信','Ответ при повторе','재연 답변','คำตอบเมื่อเล่นซ้ำ'],
    captured:['当轮记录','Recorded at generation','生成時の記録','Записано при генерации','생성 시점 기록','บันทึกขณะสร้างคำตอบ'],
    changed:['先前的聊天已修改，当前推演采用导出时的对话。','Earlier chat was edited. The current-rule preview uses the exported conversation.','過去の会話が編集されたため、現在の予測には書き出し時の会話を使用します。','История изменена. Для просмотра текущего правила используется экспортированный диалог.','이전 대화가 수정되어 현재 규칙 미리보기는 내보낸 대화를 사용합니다.','มีการแก้ประวัติ การทดสอบกฎปัจจุบันใช้บทสนทนาตอนส่งออก'],
    reconstructed:['按当前设置重建','Reconstructed with current settings','現在の設定で再構成','Восстановлено по текущим настройкам','현재 설정으로 재구성','สร้างใหม่จากการตั้งค่าปัจจุบัน'],
    history:['此前的对话','Preceding conversation','直前までの会話','Предшествующий диалог','앞선 대화','บทสนทนาก่อนหน้า'],
    unmatched:['记录中没有可唯一对应此条目的规则。','No rule in this record uniquely matches this entry.','この項目に一意に対応するルールがありません。','В записи нет однозначного соответствия этой статье.','기록에서 이 항목에 해당하는 규칙을 특정할 수 없습니다.','ไม่พบกฎที่ตรงกับรายการนี้เพียงรายการเดียว'],
    current:['当前稿推演','Current manuscript preview','現在の原稿で予測','Проверка текущей рукописи','현재 원고 미리보기','ทดสอบกับต้นฉบับปัจจุบัน'],
    locked:['剧情未开放','Story locked','条件未達成','Сюжет закрыт','스토리 잠김','ยังไม่ปลดล็อก'],
    eligible:['剧情已开放','Story unlocked','条件達成','Сюжет открыт','스토리 열림','ปลดล็อกแล้ว'],
    'other-speaker':['仅对指定角色开放','Different speaker','対象外の話者','Другой говорящий','다른 화자','ผู้พูดคนละคน'],
    disabled:['作者已停用','Disabled by author','作者が無効化','Отключено автором','작성자가 비활성화함','ผู้เขียนปิดไว้'],
    invalidRule:['规则无效或编号重复','Invalid or duplicate rule','無効または重複したルール','Правило повреждено или дублируется','규칙이 잘못되었거나 중복됨','กฎไม่ถูกต้องหรือซ้ำกัน'],
    confirmed:['已在本轮提示中确认正文','Text confirmed in the prompt','プロンプト内の本文を確認','Текст найден в запросе','프롬프트에서 본문 확인됨','พบข้อความในพรอมป์ของเทิร์นนี้'],
    legacyExcerpt:['旧记录摘录（来源未核实）','Earlier excerpt (source unverified)','以前の記録の抜粋（出典未確認）','Отрывок прежней записи (источник не подтверждён)','이전 기록 발췌 (출처 미확인)','ข้อความจากบันทึกเดิม (ยังไม่ยืนยันที่มา)'],
    'not-injected':['本轮未注入','Not injected this turn','このターンに未挿入','Не включено в запрос','이 턴에 삽입되지 않음','ไม่ได้แทรกในเทิร์นนี้'],
    unverified:['未能确认是否注入','Injection unverified','挿入は未確認','Включение не подтверждено','삽입 여부 미확인','ยังยืนยันการแทรกไม่ได้'],
    activated:['酒馆已激活','Activated by Tavern','酒場で発動','Активировано Tavern','Tavern에서 활성화됨','Tavern เปิดใช้งานแล้ว'],
    'not-activated':['酒馆未激活','Not activated by Tavern','酒場で未発動','Не активировано Tavern','Tavern에서 활성화되지 않음','Tavern ไม่ได้เปิดใช้งาน'],
    activationUnknown:['激活情况未确认','Activation unverified','発動は未確認','Активация не подтверждена','활성화 여부 미확인','ยังยืนยันการเปิดใช้งานไม่ได้'],
    budget:['酒馆世界书预算不足，跳过了这段正文。','Tavern skipped this text because the world-book budget was exhausted.','酒場の予算を超えたため、この本文は挿入されませんでした。','Текст пропущен из-за лимита бюджета книги мира.','세계관 예산이 부족해 이 본문이 제외되었습니다.','Tavern ข้ามข้อความนี้เพราะงบของเวิลด์บุ๊กไม่เพียงพอ'],
    save:['存为本书的对话用例','Save as dialogue case','会話テストとして保存','Сохранить как тест диалога','대화 테스트로 저장','บันทึกเป็นกรณีทดสอบบทสนทนา'],
    caseName:['用例名','Case name','テスト名','Название теста','테스트 이름','ชื่อกรณีทดสอบ'],
    openCase:['打开已存用例','Open saved case','保存したテストを開く','Открыть сохранённый тест','저장한 테스트 열기','เปิดกรณีทดสอบที่บันทึก'],
    cannotSave:['原始聊天和已确认的条目激活记录齐全时，可存为回归用例。','A regression case needs the original history and a verified activation for a matching entry.','回帰テストには元の履歴と一致する項目の発動記録が必要です。','Для теста нужны исходная история и подтверждённая активация соответствующей статьи.','회귀 테스트에는 원래 기록과 일치하는 항목의 활성화 확인이 필요합니다.','การบันทึกกรณีทดสอบต้องมีประวัติเดิมและผลการเปิดใช้ที่ยืนยันได้ของรายการที่ตรงกัน'],
    noEvents:['缺少该轮的剧情动作记录','Recorded story actions required','ターンの行動記録が必要','Нужны записи сюжетных действий','기록된 스토리 행동 필요','ต้องมีบันทึกการกระทำในเรื่อง'],
    caseEdits:['此用例包含酒馆动作记录。改写对话会另存一份普通用例，原始回合可继续复测。','This case includes recorded actions. Saving rewritten dialogue creates a separate plain-text case and keeps the recorded turn available.','このケースには行動記録があります。会話を書き換えて保存すると、元のターンを残して別のテキストケースを作ります。','Тест содержит записанные действия. Изменённый диалог сохраняется отдельным текстовым тестом, а исходный ход остаётся доступен.','이 사례에는 행동 기록이 있습니다. 대화를 수정하면 새 텍스트 사례로 저장하며 원본 턴도 계속 사용할 수 있습니다.','กรณีนี้มีบันทึกการกระทำ เมื่อแก้บทสนทนาจะบันทึกเป็นกรณีข้อความแยกและเก็บเทิร์นเดิมไว้'],
    saveCopy:['另存为普通用例','Save as a separate text case','別のテキストケースとして保存','Сохранить отдельным текстовым тестом','새 텍스트 사례로 저장','บันทึกเป็นกรณีข้อความแยก'],
    turn:['第 {n} 轮','Turn {n}','ターン {n}','Ход {n}','{n}번째 턴','เทิร์น {n}'],
  };
  const langs=['zh','en','ja','ru','ko','th'];
  root.TAI18n?.add({},Object.fromEntries(Object.entries(rows).map(([key,values])=>
    ['storyTurn.'+key,Object.fromEntries(langs.map((lang,i)=>[lang,values[i]]))])));
})(globalThis);
(function(root){
  'use strict';
  const sessions=new Map();
  const element=(tag,text)=>{const el=document.createElement(tag);if(text!=null)el.textContent=text;return el;};
  const button=(label,action)=>{const el=element('button',label);el.type='button';el.className='btn btn-small';el.onclick=action;return el;};
  const t=(name,vars)=>root.TAUI.t('storyTurn.'+name,vars);
  const status=key=>t(key==='invalid'?'invalidRule':key);
  function reconcileBooks(books,reset) {
    if(reset){sessions.clear();return;}
    const keys=new Set((books || []).map(book=>String(book.id)));
    for(const key of sessions.keys())if(!keys.has(key))sessions.delete(key);
  }
  function sameScene(a,b){
    return a.speaker===b.speaker && a.messages.length===b.messages.length && a.messages.every((m,i)=>{
      const n=b.messages[i],first=m.extra?.quilvori_story_event,second=n.extra?.quilvori_story_event;
      return m.is_user===n.is_user && m.name===n.name && m.mes===n.mes &&
        first?.ruleId===second?.ruleId && first?.choice===second?.choice;
    });
  }
  function mount(host,{book,entry}){
    const ui=root.TAUI,store=root.TAStore,tools=root.TAStoryTurn,rules=root.TAStoryRules;
    const key=String(book.id),state=sessions.get(key) || {open:false};
    host.replaceChildren();
    const panel=element('details');panel.className='story-turn-panel';panel.open=state.open;
    const summary=element('summary',t('title')),body=element('div');body.className='stack';panel.append(summary,body);host.append(panel);
    panel.ontoggle=()=>{if(sessions.get(key)===state)state.open=panel.open;};
    function remember(){sessions.set(key,state);state.open=panel.open;}
    function render(){
      body.replaceChildren();
      const actions=element('div');actions.className='row';
      body.append(element('p',t('guide')),actions);
      function picker(label,compare){
        const input=element('input');input.type='file';input.accept='.json,application/json';input.hidden=true;
        input.dataset.storyTurnFile=compare?'compare':'original';
        const choose=button(label,()=>input.click());actions.append(choose,input);
        input.onchange=async()=>{
          const file=input.files?.[0];if(!file)return;
          choose.disabled=true;
          try{
            if(file.size>16*1024*1024)throw Error('storyTurn.large');
            let data;
            try{data=tools.read(JSON.parse((await file.text()).replace(/^\uFEFF/,'')));}catch{throw Error('storyTurn.invalid');}
            if(!host.isConnected)return;
            if(compare){
              if(!state.before || !sameScene(state.before,data))throw Error('storyTurn.mismatch');
              state.after=data;
            }else{state.before=data;state.after=null;state.caseId=null;state.name='';}
            remember();render();
          }catch(error){ui.toast(ui.t(error.message),{kind:'error'});}
          finally{choose.disabled=false;input.value='';}
        };
      }
      picker(t('load'),false);
      if(!state.before)return;
      picker(t('compare'),true);
      actions.append(button(t('clear'),()=>{sessions.delete(key);state.before=state.after=null;state.caseId=null;render();}));
      const comparison=element('div');comparison.className='story-turn-comparison';body.append(comparison);
      function record(trace,title){
        const block=element('section');block.className='story-turn-record stack';
        const head=element('h4',title+' · '+trace.speaker+' · '+t('turn',{n:trace.turn}));
        const provenance=trace.origin==='reconstructed'?'reconstructed':trace.historyStatus==='changed'?'changed':'captured';
        block.append(head,element('small',[t(provenance),trace.model].filter(Boolean).join(' · ')));
        const quote=element('blockquote',trace.reply);quote.dataset.noTranslate='';quote.className='story-turn-quote';block.append(quote);
        const match=tools.matches(trace,book).get(entry);
        if(match){
          const outcome=element('p',[status(match.status),t(match.activation==='unverified'?'activationUnknown':match.activation),t(match.injection)].join(' · '));
          outcome.dataset.storyTurnOutcome='';block.append(outcome);
          if(match.reason==='budget')block.append(element('small',t('budget')));
          if(match.evidence){const evidence=element('small',match.evidence);evidence.dataset.noTranslate='';block.append(evidence);}
          if(match.legacyExcerpt){
            const excerpt=element('small',match.legacyExcerpt);excerpt.dataset.noTranslate='';
            block.append(element('small',t('legacyExcerpt')),excerpt);
          }
        }else block.append(element('p',t('unmatched')));
        comparison.append(block);
      }
      record(state.before,t('original'));
      if(state.after)record(state.after,t('revised'));
      const gate=rules.rule(entry);
      if(gate){
        const unique=book.entries.filter(e=>rules.rule(e)?.id===gate.id).length===1;
        const current=unique?rules.decision(gate,state.before.messages,state.before.speaker):{status:'invalid'};
        body.append(element('p',t('current')+' · '+status(rules.authoredEnabled(entry)?current.status:'disabled')+
          (current.turn?' · '+t('turn',{n:current.turn}):'')));
      }
      const transcript=element('details');transcript.append(element('summary',t('history')));
      transcript.ontoggle=()=>{
        if(!transcript.open || transcript.children.length>1)return;
        const text=element('div',state.before.messages.map(m=>m.name+' · '+m.mes).join('\n\n'));
        text.dataset.noTranslate='';text.className='story-turn-quote';transcript.append(text);
      };
      body.append(transcript);
      const trace=state.before,expected=tools.expectations(trace,book),dialogue=trace.messages.map(m=>m.mes).join('\n');
      if(!expected.length || !dialogue.trim()){body.append(element('small',t('cannotSave')));return;}
      const controls=element('div');controls.className='row';body.append(controls);
      if(state.caseId!=null && store.byId(ui.state.lib.dialogueTests,state.caseId)){
        controls.append(button(t('openCase'),()=>root.TADialogueTestPanel.openCase(book.id,state.caseId)));return;
      }
      const label=element('label',t('caseName')),name=element('input');name.type='text';
      name.value=state.name ?? '';if(!name.value)name.value=trace.speaker+' · '+t('turn',{n:trace.turn});
      name.oninput=()=>{state.name=name.value;};label.append(name);controls.append(label);
      const save=button(t('save'),async()=>{
        if(!name.value.trim()){name.focus();return;}
        save.disabled=true;
        try{
          if(ui.state.save!=='saved' && (!await ui.flush() || ui.state.save!=='saved'))throw Error('dialogue.saveFirst');
          if(!host.isConnected || state.before!==trace || sessions.get(key)!==state)return;
          const lib=ui.state.lib,live=store.byId(lib.worldBooks,book.id);
          if(!live || !store.sameValue(expected,tools.expectations(trace,live)))throw Error('资料库已变化，请重新打开。');
          const item={id:store.uid('case'),bookId:live.id,name:name.value.trim(),dialogue,expectations:expected,
            scanDepth:live.stBookFields?.scan_depth ?? 2,budget:live.stBookFields?.token_budget ?? 2048,
            recursion:!!live.stBookFields?.recursive_scanning,storyScene:tools.captureScene(trace)};
          await ui.commitLibrary({...lib,dialogueTests:[...lib.dialogueTests,item]},[],false);
          state.caseId=item.id;ui.toast(ui.t('dialogue.saved',{name:item.name}),{kind:'success'});if(host.isConnected)render();
        }catch(error){ui.toast(ui.t(error.message),{kind:'error'});}finally{save.disabled=false;}
      });save.dataset.storyTurnSave='';controls.append(save);
    }
    render();
  }
  root.TAStoryReplay={mount,reconcileBooks};
})(globalThis);
/* World-book rules, per-entry drafts and local branch rehearsal. */
(function (root) {
  'use strict';
  const sessions = new Map();
  const pending = new Set();
  const ui = () => root.TAUI;
  const t = (key, values) => ui().t('story.' + key, values);
  const sourceRule = entry => entry.stExtensions?.quilvori_story;
  const copy = value => structuredClone(value);
  const same = (a, b) => root.TAStore.sameValue(a, b);

  function node(tag, text, className) {
    const element = document.createElement(tag);
    if (text !== undefined) element.textContent = text;
    if (className) element.className = className;
    return element;
  }
  function action(text, selector, handler, style = 'btn btn-small') {
    const button = node('button', text, style);
    button.type = 'button';
    button.setAttribute('data-story-' + selector, '');
    button.onclick = handler;
    return button;
  }
  function field(label, input, help) {
    const wrap = node('label', undefined, 'story-field');
    wrap.append(node('span', label, 'field-label'), input);
    if (help) wrap.append(node('span', help, 'help'));
    return wrap;
  }
  function fieldsOf(rule) {
    return {speaker:rule?.speaker ?? '', reveal:rule?.reveal ?? '', alternative:rule?.alternative ?? ''};
  }
  function dirty(state) {
    return !!state.draft && !same(state.draft.fields, state.draft.original);
  }
  function firstPending() {
    const state = pending.values().next().value;
    return state ? {bookId:state.bookId, entryId:state.entryId} : null;
  }
  const guardUnload = () => pending.size > 0;
  function notify(wasDirty) {
    if (wasDirty !== guardUnload()) root.dispatchEvent(new Event('quilvori-story-drafts'));
  }
  function trackDraft(state) {
    const wasDirty = guardUnload();
    if (dirty(state)) pending.add(state);
    else pending.delete(state);
    notify(wasDirty);
  }
  function reconcileBooks(previous, next, reset = false) {
    if (!sessions.size || (!reset && previous === next)) return;
    const wasDirty = guardUnload();
    if (reset) { sessions.clear(); pending.clear(); }
    else {
      for (const [key, state] of sessions) {
        const book = root.TAStore.byId(next, state.bookId);
        if (!root.TAStore.byId(book?.entries, state.entryId)) { sessions.delete(key); pending.delete(state); }
      }
    }
    notify(wasDirty);
  }
  function kitButton(suffix = '') {
    const button = action(t('kit'), 'kit' + suffix, async () => {
      button.disabled = true;
      try { await root.TAStoryKit.download(ui()); }
      catch (error) { ui().toast(ui().t(error.message), {kind:'error'}); }
      finally { button.disabled = false; }
    }, 'btn');
    if (!root.nijanDesktop?.stSyncInspect) return button;
    const buttons = document.createDocumentFragment();
    buttons.append(button, action(ui().t('一键安装/更新官方伴侣'), 'install' + suffix,
      () => root.TAStSyncPanel.open({story:true}), 'btn'));
    return buttons;
  }
  function mount(host, {book, entry, onChange}) {
    const rules = root.TAStoryRules;
    const key = JSON.stringify([String(book.id), String(entry.id)]);
    const state = sessions.get(key) || {bookId:book.id, entryId:entry.id, mode:'closed'};
    const remember = () => sessions.set(key, state);
    const rule = () => rules.rule(entry);
    const replayHost = node('div', undefined, 'story-replay-disclosure');
    replayHost.setAttribute('data-story-replay', '');
    host.className = 'story-rule-panel';
    host.setAttribute('aria-label', t('condition'));
    host.setAttribute('data-no-translate', '');
    const header = node('div', undefined, 'story-rule-heading');
    const heading = node('div', undefined, 'story-rule-label');
    const summary = node('p', undefined, 'help');
    heading.append(node('h4', t('condition')), summary);
    const actions = node('div', undefined, 'story-actions');
    const editButton = action('', 'edit', () => {
      remember();
      if (state.mode === 'edit') { state.mode = 'closed'; render(); return; }
      state.mode = 'edit'; render();
      body.querySelector('[data-story-speaker]')?.focus({preventScroll:true});
    });
    const playButton = action(t('try'), 'preview', () => {
      remember();
      state.mode = state.mode === 'play' ? 'closed' : 'play';
      render();
    });
    const unsaved = node('span', t('unsaved'), 'story-pending');
    unsaved.hidden = true;
    actions.append(unsaved, editButton, playButton);
    header.append(heading, actions);
    const body = node('div', undefined, 'story-rule-body');
    host.replaceChildren(header, body, replayHost);
    if (root.nijanDesktop?.stSyncInspect) {
      const companion = node('div', undefined, 'story-actions');
      companion.append(kitButton('-inline'));
      host.append(companion);
    }
    root.TAStoryReplay.mount(replayHost, {book, entry});

    function makeDraft() {
      const fields = fieldsOf(rule());
      return {base:copy(sourceRule(entry)), original:{...fields}, fields};
    }
    function hideDraft() {
      delete state.draft;
      trackDraft(state);
    }
    function speakerList() {
      const list = node('datalist');
      list.id = 'quilvori-story-speakers';
      const names = new Set(ui().state.lib.characters.map(card => card.name).filter(Boolean));
      for (const name of names) list.append(new Option(name));
      return list;
    }
    function paintForm() {
      if (!state.draft || (!dirty(state) && !same(state.draft.base, sourceRule(entry)))) state.draft = makeDraft();
      const draft = state.draft;
      const form = node('form', undefined, 'story-rule-form');
      const list = speakerList();
      const inputs = {};
      for (const name of ['speaker','reveal','alternative']) {
        const input = node('input');
        input.type = 'text'; input.id = 'quilvori-story-' + name;
        input.setAttribute('data-story-' + name, '');
        input.value = draft.fields[name];
        input.autocomplete = 'off';
        input.placeholder = t(name + 'Placeholder');
        if (name === 'speaker') input.setAttribute('list', list.id);
        if (name === 'reveal') input.required = true;
        inputs[name] = input;
        form.append(field(t(name), input, name === 'speaker' ? t('speakerHelp') : undefined));
      }
      form.append(list);
      const errorLine = node('p', undefined, 'story-error');
      errorLine.setAttribute('role', 'alert');
      const stale = () => !same(draft.base, sourceRule(entry));
      function error(message) {
        errorLine.textContent = message; errorLine.hidden = !message;
      }
      error(stale() ? t('changed') : '');
      const buttons = node('div', undefined, 'story-actions');
      const save = action(t('save'), 'save', null, 'btn btn-small btn-primary');
      save.type = 'submit';
      const cancel = action(t('discard'), 'cancel', () => {
        hideDraft(); state.mode = 'closed'; render(); editButton.focus({preventScroll:true});
      });
      buttons.append(save, cancel);
      if (rules.hasRule(entry)) buttons.append(action(t('remove'), 'remove', async () => {
        const expected = copy(draft.base);
        if (stale()) { error(t('changed')); return; }
        const answer = await ui().ask({title:t('remove'), body:t('removeHelp'),
          actions:[{id:'cancel',label:ui().t('取消')},{id:'remove',label:t('remove'),kind:'btn-danger'}]});
        if (answer !== 'remove' || !host.isConnected) return;
        try {
          onChange(null, expected); hideDraft();
          root.TAStoryReplay.mount(replayHost, {book, entry});
          delete state.rehearsal; state.mode = 'closed'; render(); editButton.focus({preventScroll:true});
        } catch (problem) { error(ui().t(problem.message)); }
      }, 'btn btn-small btn-danger'));
      for (const [name,input] of Object.entries(inputs)) input.oninput = () => {
        draft.fields[name] = input.value;
        unsaved.hidden = !dirty(state);
        error(stale() ? t('changed') : '');
        trackDraft(state);
      };
      form.onsubmit = event => {
        event.preventDefault();
        if (stale()) { error(t('changed')); return; }
        const candidate = {version:1, id:rule()?.id ?? root.TAStore.uid('story'), ...draft.fields};
        const normalized = rules.rule({stExtensions:{quilvori_story:candidate}});
        if (!normalized) {
          error(t('invalidActions'));
          (candidate.reveal.trim() ? inputs.alternative : inputs.reveal).focus(); return;
        }
        try {
          onChange(normalized, draft.base); hideDraft();
          root.TAStoryReplay.mount(replayHost, {book, entry});
          state.mode = 'play'; render(); playButton.focus({preventScroll:true});
        } catch (problem) { error(ui().t(problem.message)); }
      };
      form.append(errorLine, buttons);
      body.append(form);
    }
    function paintPlay(current) {
      const signature = JSON.stringify(current);
      if (state.rehearsal?.signature !== signature) {
        state.rehearsal = {signature, route:'start', messages:{}, speaker:current.speaker};
      }
      const scene = state.rehearsal;
      const panel = node('div', undefined, 'story-rehearsal');
      if (dirty(state)) panel.append(node('p', t('savedOnly'), 'help'));
      const list = speakerList();
      const speaker = node('input');
      speaker.type = 'text'; speaker.value = scene.speaker; speaker.placeholder = t('speakerPlaceholder');
      speaker.id = 'quilvori-story-play-speaker'; speaker.setAttribute('list', list.id);
      speaker.setAttribute('data-story-play-speaker', '');
      const controls = node('div', undefined, 'story-actions');
      const outcomes = node('div', undefined, 'story-outcome');
      outcomes.setAttribute('aria-live','polite');
      const status = node('strong'); status.setAttribute('data-story-status','');
      const evidence = node('p');
      const excerpt = node('blockquote');
      const note = node('p', t('prediction'), 'help');
      outcomes.append(status, evidence, excerpt, note);
      const choices = ['reveal', ...(current.alternative ? ['alternative'] : [])];
      for (const choice of choices) {
        const button = action(current[choice], 'choice', () => {
          const mes = current[choice];
          scene.messages[choice] = {is_user:true, mes, extra:{quilvori_story_event:rules.marker(current,choice,mes)}};
          scene.route = choice; update(); back.focus({preventScroll:true});
        }, choice === 'reveal' ? 'btn btn-small btn-primary' : 'btn btn-small');
        button.dataset.storyChoice = choice;
        controls.append(button);
      }
      const history = node('div', undefined, 'story-play-history');
      const back = action(t('back'), 'back', () => {
        scene.route = 'start'; update(); controls.querySelector('button').focus({preventScroll:true});
      });
      const select = node('select'); select.setAttribute('data-story-branch','');
      const routes = field(t('routes'), select);
      select.onchange = () => { scene.route = select.value; update(); };
      speaker.oninput = () => { scene.speaker = speaker.value; update(); };
      history.append(back, routes);
      function update() {
        const messages = scene.messages[scene.route] ? [scene.messages[scene.route]] : [];
        const result = rules.decision(current, messages, scene.speaker);
        const enabled = rules.authoredEnabled(entry);
        const eligible = enabled && result.status === 'eligible';
        outcomes.dataset.eligible = String(eligible);
        status.textContent = t(!enabled ? 'disabled' : result.status === 'other-speaker' ? 'otherSpeaker' : eligible ? 'eligible' : 'locked');
        evidence.textContent = result.choice ? t('source',{turn:result.turn, action:current[result.choice]})
          : scene.route === 'start' ? t('start') : current[scene.route];
        const text = eligible ? entry.content || '' : '';
        if (excerpt.textContent !== text) excerpt.textContent = text;
        excerpt.hidden = !excerpt.textContent;
        controls.hidden = scene.route !== 'start';
        back.disabled = scene.route === 'start';
        const options = Object.keys(scene.messages);
        routes.hidden = !options.length;
        select.replaceChildren(new Option(t('start'), 'start'), ...options.map(choice => new Option(current[choice],choice)));
        select.value = scene.route;
      }
      panel.append(field(t('trySpeaker'),speaker),list,controls,outcomes,history);
      body.append(panel); update();
    }
    function render() {
      const current = rule();
      const invalid = !current && rules.hasRule(entry);
      summary.textContent = current ? t('ruleSummary',{speaker:current.speaker || t('speakerPlaceholder'), action:current.reveal})
        : t(invalid ? 'invalid' : 'empty');
      editButton.textContent = t(current ? 'edit' : invalid ? 'repair' : 'add');
      playButton.hidden = !current;
      if (!current && state.mode === 'play') state.mode = 'closed';
      editButton.setAttribute('aria-expanded',String(state.mode === 'edit'));
      playButton.setAttribute('aria-expanded',String(state.mode === 'play'));
      unsaved.hidden = !dirty(state);
      body.replaceChildren();
      body.hidden = state.mode === 'closed';
      if (state.mode === 'edit') paintForm();
      if (state.mode === 'play' && current) paintPlay(current);
    }
    render();
  }
  root.TAStoryEditor = {mount, kitButton, firstPending, guardUnload, reconcileBooks};
})(globalThis);
