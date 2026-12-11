(function(root) {
  'use strict';
  const langs=['zh','en','ja','ru','ko','th'];
  const phrases=[
    ['宏检查与酒馆预览','Macro check and tavern preview','マクロチェックと酒場プレビュー','Проверка макросов и предпросмотр таверны','매크로 검사 및 타번 미리보기','ตรวจแมโครและดูตัวอย่างในทาเวิร์น'],
    ['宏检查与展开预览','Macro check and expansion','マクロチェックと展開プレビュー','Проверка и раскрытие макросов','매크로 검사 및 확장 미리보기','ตรวจแมโครและดูข้อความที่แทนค่า'],
    ['展开文本','Expanded text','展開したテキスト','Раскрытый текст','확장한 텍스트','ข้อความที่แทนค่าแล้ว'],
    ['纯文本','Plain text','プレーンテキスト','Обычный текст','일반 텍스트','ข้อความล้วน'],
    ['状态栏渲染预览','Rendered status panel','ステータス欄の表示','Предпросмотр панели статуса','상태창 렌더링 미리보기','ตัวอย่างแผงสถานะ'],
    ['预览方式','Preview mode','プレビュー形式','Режим просмотра','미리보기 방식','รูปแบบตัวอย่าง'],
    ['预览开场白','Greeting to preview','プレビューする挨拶','Приветствие для просмотра','미리 볼 인사말','คำทักทายที่จะแสดง'],
    ['默认角色名','Default character name','既定のキャラクター名','Имя персонажа по умолчанию','기본 캐릭터 이름','ชื่อตัวละครเริ่มต้น'],
    ['默认玩家名','Default player name','既定のプレイヤー名','Имя игрока по умолчанию','기본 플레이어 이름','ชื่อผู้เล่นเริ่มต้น'],
    ['套用已启用的兼容正则脚本','Apply enabled compatible regex scripts','有効な互換正規表現を適用','Применить включённые совместимые регулярные выражения','활성화된 호환 정규식 적용','ใช้สคริปต์นิพจน์ปรกติที่เปิดใช้งานและรองรับ'],
    ['未发现宏问题。','No macro issues found.','マクロに問題はありません。','Проблем с макросами не найдено.','매크로 문제가 없습니다.','ไม่พบปัญหาในแมโคร'],
    ['预览已达到长度或复杂度上限。','Preview reached its size or complexity limit.','プレビューが長さまたは複雑さの上限に達しました。','Достигнут предел размера или сложности предпросмотра.','미리보기 길이 또는 복잡도 한도에 도달했습니다.','ตัวอย่างถึงขีดจำกัดความยาวหรือความซับซ้อนแล้ว'],
  ];
  const templates={
    location:['第 {line} 行，第 {column} 列','Line {line}, column {column}','{line} 行 {column} 列','Строка {line}, столбец {column}','{line}행 {column}열','บรรทัด {line} คอลัมน์ {column}'],
    unclosed:['{token} 缺少结束括号。','Missing closing braces for {token}.','{token} の閉じ括弧がありません。','Для {token} отсутствуют закрывающие скобки.','{token}의 닫는 괄호가 없습니다.','ขาดวงเล็บปิดสำหรับ {token}'],
    extraClose:['多余的结束括号 {token}。','Unexpected closing braces {token}.','余分な閉じ括弧 {token} があります。','Лишние закрывающие скобки {token}.','닫는 괄호 {token}가 남습니다.','มีวงเล็บปิด {token} เกินมา'],
    unknown:['未识别的宏 {name}。','Unrecognized macro {name}.','不明なマクロ {name}。','Неизвестный макрос {name}.','알 수 없는 매크로 {name}.','ไม่รู้จักแมโคร {name}'],
    suggest:['是否想写 {name}？','Did you mean {name}?','{name} のつもりですか？','Возможно, имелось в виду {name}?','{name}을(를) 뜻하셨나요?','หมายถึง {name} หรือไม่'],
    uninitialized:['变量 {name} 在此处读取前尚未赋值。','Variable {name} has no earlier assignment.','変数 {name} はここまでに設定されていません。','До этого чтения переменной {name} не присвоено значение.','변수 {name}을(를) 읽기 전에 값이 지정되지 않았습니다.','ตัวแปร {name} ยังไม่มีค่าก่อนอ่านตรงนี้'],
  };
  const row=values=>Object.fromEntries(langs.map((lang,i)=>[lang,values[i]]));
  root.TAI18n?.add(Object.fromEntries(phrases.map(values=>[values[0],row(values)])),
    Object.fromEntries(Object.entries(templates).map(([key,values])=>['authoringMacro.'+key,row(values)])));
})(globalThis);
