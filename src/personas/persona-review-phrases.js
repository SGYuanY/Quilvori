(function (root) {
  'use strict';
  if (!root.TAI18n) return;
  const languages = ['zh', 'en', 'ja', 'ru', 'ko', 'th'];
  const phrases = {
    'persona.formatProfile': ['请填写这份人设所属的酒馆用户档案。','Enter the SillyTavern user profile these personas belong to.','ペルソナの所属先のユーザープロフィールを入力してください。','Укажите профиль пользователя SillyTavern для этих персон.','페르소나가 속한 SillyTavern 사용자 프로필을 입력하세요.','ระบุโปรไฟล์ผู้ใช้ SillyTavern ของเพอร์โซนาเหล่านี้'],
    'persona.formatBackup': ['请选择从酒馆「玩家人设」导出的人设备份 JSON。','Choose a JSON backup exported from SillyTavern Persona Management.','SillyTavern のペルソナ管理で書き出した JSON を選んでください。','Выберите JSON из раздела управления персонами SillyTavern.','SillyTavern 페르소나 관리에서 내보낸 JSON을 선택하세요.','เลือกไฟล์ JSON ที่ส่งออกจากหน้าจัดการเพอร์โซนาของ SillyTavern'],
    'persona.formatIdentity': ['请检查人设名称与头像文件名。每项描述都需要对应的身份。','Check the persona names and avatar filenames. Each descriptor needs a matching identity.','名前とアバターのファイル名を確認してください。各記述には対応するペルソナが必要です。','Проверьте имена и файлы аватаров. Каждому описанию нужна соответствующая персона.','이름과 아바타 파일명을 확인하세요. 각 설명에는 해당 페르소나가 있어야 합니다.','ตรวจชื่อและชื่อไฟล์อวตาร แต่ละคำอธิบายต้องมีเพอร์โซนาที่ตรงกัน'],
    'persona.formatDescriptor': ['人设描述或注入设置的格式有误。','A persona description or injection setting has an invalid format.','ペルソナの説明または挿入設定の形式を確認してください。','Неверный формат описания или параметров вставки персоны.','페르소나 설명이나 삽입 설정의 형식이 잘못되었습니다.','รูปแบบคำอธิบายหรือการตั้งค่าการแทรกไม่ถูกต้อง'],
    'persona.formatDefault': ['要设置默认身份，请先将对应的人设加入这个档案。','To set this default, first include the corresponding persona in this profile.','既定にするペルソナを先にこのプロフィールに追加してください。','Чтобы назначить персону по умолчанию, сначала добавьте её в этот профиль.','기본으로 지정할 페르소나를 먼저 이 프로필에 추가하세요.','เพิ่มเพอร์โซนาที่ต้องการตั้งเป็นค่าเริ่มต้นลงในโปรไฟล์นี้ก่อน'],
    'persona.formatAmbiguous': ['同一档案内有重复的头像文件名，请先检查对应人设。','This profile contains duplicate avatar filenames. Check the matching personas first.','同じプロフィールに同一名のアバターがあります。対応するペルソナを確認してください。','В профиле совпадают имена файлов аватаров. Проверьте соответствующие персоны.','프로필에 같은 아바타 파일명이 있습니다. 해당 페르소나를 확인하세요.','โปรไฟล์นี้มีชื่อไฟล์อวตารซ้ำกัน โปรดตรวจเพอร์โซนาที่เกี่ยวข้อง'],
    'persona.formatStale': ['原文、关联资料或默认身份已改变，请重新预览后再采用。','The original text, linked work or default has changed. Review the current version before applying.','原文、リンク先、または既定の設定が変わりました。最新版を確認してください。','Исходный текст, привязка или выбор по умолчанию изменились. Обновите предпросмотр.','원문, 연결 자료 또는 기본값이 변경되었습니다. 다시 미리 본 뒤 적용하세요.','ต้นฉบับ งานที่เชื่อมโยง หรือค่าเริ่มต้นเปลี่ยนไป โปรดดูตัวอย่างใหม่ก่อนใช้'],
    'persona.aiTitle': ['AI 人设改稿','Revise persona with AI','AI でペルソナを推敲','Редактура персоны с ИИ','AI로 페르소나 수정','ปรับแก้เพอร์โซนาด้วย AI'],
    'persona.aiFieldTitle': ['称号','Title','肩書き','Титул','칭호','ฉายา'],
    'persona.aiScope': ['将姓名、称号、描述和你的要求发给所选模型。采用修改时会保存改前快照。','Sends the name, title, description and your instructions to the selected model. Accepting edits saves a snapshot first.','名前、肩書き、説明、依頼内容を選択中のモデルに送ります。修正の採用前にスナップショットを保存します。','Выбранная модель получит имя, титул, описание и ваш запрос. Перед применением правок сохранится снимок.','선택한 모델에 이름, 칭호, 설명과 요청을 보냅니다. 적용 전 스냅샷을 저장합니다.','ส่งชื่อ ฉายา คำอธิบาย และคำขอไปยังโมเดลที่เลือก เมื่อใช้การแก้ไขจะเก็บสแนปช็อตไว้ก่อน'],
    'persona.aiBrief': ['改稿要求','Revision instructions','推敲の依頼','Что изменить','수정 요청','คำขอแก้ไข'],
    'persona.aiExample': ['例如：保留出身，把说话习惯写得更具体。','For example, keep the backstory and make the speaking style more specific.','例：来歴を残し、話し方を具体的にする。','Например, сохранить биографию и уточнить манеру речи.','예: 배경은 유지하고 말투를 더 구체적으로 써 주세요.','เช่น คงภูมิหลังไว้และระบุลักษณะการพูดให้ชัดขึ้น'],
    'persona.aiRequest': ['生成改稿预览','Preview AI edits','修正案を作成','Подготовить правки','AI 수정안 미리보기','สร้างตัวอย่างการแก้ไข'],
    'persona.aiRunning': ['正在拟稿，可以切换栏目。','Drafting edits. You can switch pages.','推敲中です。別のページに移動できます。','Правки готовятся. Можно перейти в другой раздел.','수정안 작성 중입니다. 다른 페이지로 이동할 수 있습니다.','กำลังร่างการแก้ไข คุณสามารถเปลี่ยนหน้าได้'],
    'persona.aiPreview': ['人设改稿可供比较。','Persona edits are ready to compare.','ペルソナの修正案を比較できます。','Правки персоны готовы к сравнению.','페르소나 수정안을 비교할 수 있습니다.','การแก้ไขเพอร์โซนาพร้อมให้เปรียบเทียบ'],
    'persona.aiSaved': ['人设已保存，可在版本历史中恢复改前内容。','Persona saved. Restore the previous version from version history.','保存しました。変更前の内容は履歴から復元できます。','Персона сохранена. Предыдущую редакцию можно восстановить из истории.','저장했습니다. 버전 기록에서 이전 내용을 복구할 수 있습니다.','บันทึกแล้ว กู้คืนฉบับก่อนหน้าได้จากประวัติเวอร์ชัน'],
    'persona.aiOpen': ['打开人设改稿','Open persona edits','修正案を開く','Открыть правки','수정안 열기','เปิดการแก้ไขเพอร์โซนา'],
    'persona.aiInvalid': ['模型返回的改稿格式有误，请重试。可改栏位为姓名、称号和描述。','The model returned an invalid revision. Retry with changes to the name, title or description.','修正案の形式を確認できません。名前、肩書き、説明を対象に再試行してください。','Неверный формат правок. Повторите запрос для имени, титула или описания.','수정안 형식이 잘못되었습니다. 이름, 칭호 또는 설명에 대해 다시 요청하세요.','รูปแบบการแก้ไขไม่ถูกต้อง โปรดลองอีกครั้งโดยแก้ชื่อ ฉายา หรือคำอธิบาย'],
  };
  root.TAI18n.add({}, Object.fromEntries(Object.entries(phrases).map(([key, translations]) =>
    [key, Object.fromEntries(languages.map((language, index) => [language, translations[index]]))])));
})(globalThis);
