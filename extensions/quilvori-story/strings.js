const messages = {
    en: {
        choices: 'Story choices', trace: 'Export turn', replay: 'Replay in a branch',
        reconstruct: 'Replay with current settings', traceHint: 'Save this turn and its world-book evidence to open in Quilvori.',
        replayHint: 'Open a new branch at the previous player message and generate with the current settings.',
        invalid: 'A story rule is invalid or has a duplicate ID. Review the active books in Quilvori.',
        busy: 'Finish the current action first.', changed: 'The chat or rule changed. Choose again.',
        draft: 'Send or clear your draft and attachments before replaying.',
        offline: 'Connect a model in SillyTavern to replay this turn.',
        added: 'Story choice added to the chat. Send when ready for a reply.',
        single: 'Open a one-character chat to use story replay.',
        preceding: 'Replay needs a character reply immediately after a player message.',
        failed: 'The story action could not finish. Check the current chat and SillyTavern connection.',
    },
    zh: {
        choices: '剧情选择', trace: '导出本轮', replay: '在分支重演',
        reconstruct: '按当前设置重演', traceHint: '保存本轮对话和世界书依据，在叙翎集中查看。',
        replayHint: '从上一条玩家消息新建分支，使用当前设定重新生成。',
        invalid: '有剧情规则损坏或编号重复。请在叙翎集中检查当前启用的世界书。',
        busy: '请先完成当前操作。', changed: '聊天或规则已更改，请重新选择。',
        draft: '请先发送或清空输入框的草稿和附件，再重演这轮。',
        offline: '请先在酒馆中连接模型，再重演这轮。',
        added: '剧情选择已写入聊天，可在准备好时让角色回复。',
        single: '请打开单角色聊天再使用剧情重演。',
        preceding: '请选择紧接在玩家消息后的角色回复进行重演。',
        failed: '剧情操作未完成，请检查当前聊天和酒馆连接。',
    },
    ja: {
        choices: '物語の選択', trace: 'このターンを書き出す', replay: '分岐で再演', reconstruct: '現在の設定で再演',
        traceHint: 'このターンと世界書の根拠を保存し、Quilvori で開きます。', replayHint: '直前のプレイヤー発言から分岐し、現在の設定で生成します。',
        invalid: '無効なルールか重複した ID があります。Quilvori で使用中の世界書を確認してください。',
        busy: '現在の操作が終わるまでお待ちください。', changed: 'チャットまたはルールが変わりました。選択し直してください。',
        draft: '再演の前に下書きと添付ファイルを送信または消去してください。', offline: '再演するには SillyTavern でモデルに接続してください。',
        added: '選択をチャットに追加しました。準備ができたら返信を生成してください。', single: '一対一のチャットで再演してください。',
        preceding: 'プレイヤーの発言に続くキャラクターの返信を選んでください。', failed: '現在のチャットと SillyTavern の接続を確認してください。',
    },
    ko: {
        choices: '이야기 선택', trace: '이 턴 내보내기', replay: '분기에서 다시 진행', reconstruct: '현재 설정으로 다시 진행',
        traceHint: '이 턴과 세계관 항목의 근거를 저장하여 Quilvori에서 엽니다.', replayHint: '직전 플레이어 메시지에서 분기를 만들고 현재 설정으로 생성합니다.',
        invalid: '잘못된 규칙이나 중복 ID가 있습니다. Quilvori에서 활성 세계관을 확인하세요.', busy: '현재 작업을 먼저 마치세요.',
        changed: '대화 또는 규칙이 바뀌었습니다. 다시 선택하세요.', draft: '초안과 첨부 파일을 보내거나 지운 다음 다시 진행하세요.',
        offline: '먼저 SillyTavern에서 모델에 연결하세요.', added: '선택을 대화에 추가했습니다. 준비되면 답변을 생성하세요.',
        single: '일대일 대화에서 다시 진행하세요.', preceding: '플레이어 메시지 바로 다음의 캐릭터 답변을 선택하세요.',
        failed: '현재 대화와 SillyTavern 연결을 확인하세요.',
    },
    ru: {
        choices: 'Сюжетный выбор', trace: 'Экспорт хода', replay: 'Повторить в ветке', reconstruct: 'Повторить с текущими настройками',
        traceHint: 'Сохранить ход и сведения о книге мира для Quilvori.', replayHint: 'Создать ветку с предыдущей реплики игрока и повторить генерацию.',
        invalid: 'Правило недействительно или его ID повторяется. Проверьте активные книги в Quilvori.',
        busy: 'Сначала завершите текущее действие.', changed: 'Чат или правило изменились. Повторите выбор.',
        draft: 'Сначала отправьте или очистите черновик и вложения.', offline: 'Подключите модель в SillyTavern для повтора.',
        added: 'Выбор добавлен в чат. Запросите ответ, когда будете готовы.', single: 'Откройте чат с одним персонажем.',
        preceding: 'Выберите ответ персонажа сразу после реплики игрока.', failed: 'Проверьте текущий чат и соединение с SillyTavern.',
    },
    th: {
        choices: 'ตัวเลือกเนื้อเรื่อง', trace: 'ส่งออกเทิร์นนี้', replay: 'เล่นซ้ำในสาขาใหม่', reconstruct: 'เล่นซ้ำด้วยการตั้งค่าปัจจุบัน',
        traceHint: 'บันทึกเทิร์นและหลักฐานจากเวิลด์บุ๊กเพื่อเปิดใน Quilvori', replayHint: 'สร้างสาขาจากข้อความผู้เล่นก่อนหน้า แล้วสร้างคำตอบด้วยการตั้งค่าปัจจุบัน',
        invalid: 'กฎไม่ถูกต้องหรือมีรหัสซ้ำ โปรดตรวจสอบเวิลด์บุ๊กที่เปิดใช้ใน Quilvori', busy: 'โปรดทำรายการปัจจุบันให้เสร็จก่อน',
        changed: 'แชตหรือกฎเปลี่ยนไป โปรดเลือกอีกครั้ง', draft: 'ส่งหรือล้างข้อความร่างและไฟล์แนบก่อนเล่นซ้ำ',
        offline: 'เชื่อมต่อโมเดลใน SillyTavern ก่อนเล่นซ้ำ', added: 'เพิ่มตัวเลือกลงในแชตแล้ว ขอคำตอบเมื่อพร้อม',
        single: 'เปิดแชตกับตัวละครเดียวเพื่อเล่นซ้ำ', preceding: 'เลือกคำตอบของตัวละครที่ตามหลังข้อความผู้เล่นทันที',
        failed: 'โปรดตรวจสอบแชตปัจจุบันและการเชื่อมต่อกับ SillyTavern',
    },
};

export function label(key) {
    const language = (globalThis.SillyTavern?.getContext().getCurrentLocale?.() || document.documentElement.lang || 'en')
        .toLowerCase().split(/[-_]/)[0];
    return messages[language]?.[key] || messages.en[key];
}
