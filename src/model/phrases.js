/* Settings labels are translated. Provider names, deployment names and model IDs are literal. */
(function(root) {
  'use strict';
  const languages=['zh','en','ja','ru','ko','th'];
  const row=values=>Object.fromEntries(languages.map((lang,i)=>[lang,values[i]]));
  const phrases=[
    ['Cohere 支持跟随模型或关闭推理。','For Cohere, use the model default or turn reasoning off.','Cohere ではモデルの既定設定を使うか、推論をオフにできます。','Для Cohere можно оставить настройки модели по умолчанию или отключить рассуждения.','Cohere에서는 모델 기본값을 사용하거나 추론을 끌 수 있습니다.','สำหรับ Cohere ให้ใช้ค่าเริ่มต้นของโมเดลหรือปิดการให้เหตุผล'],
    ['模型目录缓存空间有限。重新打开后，请连接以查看完整列表。','Model cache space is limited. Reconnect after reopening to see the full list.','モデル一覧のキャッシュ容量が限られています。次回は再接続すると一覧をすべて表示できます。','Место для кеша моделей ограничено. После перезапуска подключитесь снова, чтобы увидеть весь список.','모델 목록의 캐시 공간이 부족합니다. 다시 열면 연결하여 전체 목록을 확인하세요.','พื้นที่แคชรายการโมเดลมีจำกัด เมื่อเปิดใหม่ ให้เชื่อมต่ออีกครั้งเพื่อดูรายการทั้งหมด'],
    ['存储空间不足，模型配置未保存。请释放空间后重试。','There is not enough storage to save the model settings. Free up space and try again.','空き容量不足のため、モデル設定を保存できませんでした。空き容量を確保してから再試行してください。','Не хватает места для сохранения настроек модели. Освободите место и повторите попытку.','저장 공간이 부족해 모델 설정을 저장하지 못했습니다. 공간을 확보한 후 다시 시도하세요.','พื้นที่จัดเก็บไม่พอ จึงบันทึกการตั้งค่าโมเดลไม่ได้ โปรดเพิ่มพื้นที่ว่างแล้วลองอีกครั้ง'],
    ['切换提供方会保留此配置的密钥和请求头。要单独保存另一套凭据，请新建配置。','Switching providers keeps this profile’s key and headers. Create a new profile to use separate credentials.','提供元を切り替えても、この設定のキーとヘッダーは残ります。別の認証情報を使うときは設定を新規作成してください。','При смене поставщика ключ и заголовки сохраняются в этом профиле. Для других учётных данных создайте новый профиль.','제공업체를 바꿔도 이 프로필의 키와 헤더가 유지됩니다. 다른 인증 정보를 따로 저장하려면 새 프로필을 만드세요.','เมื่อเปลี่ยนผู้ให้บริการ โปรไฟล์นี้จะยังเก็บคีย์และส่วนหัวเดิมไว้ หากต้องการใช้ข้อมูลยืนยันตัวตนแยกกัน ให้สร้างโปรไฟล์ใหม่'],
    ['撤销本次输入','Discard this input','今回の入力を取り消す','Отменить ввод','이번 입력 취소','ยกเลิกข้อมูลที่เพิ่งป้อน'],
    ['Ollama 密钥可留空，无需填写占位词 ollama。','Leave the Ollama key blank. The placeholder “ollama” is optional.','Ollama のキー欄は空で構いません。仮の「ollama」は不要です。','Поле ключа Ollama можно оставить пустым. Вводить «ollama» не нужно.','Ollama 키는 비워 두세요. 임시 값인 “ollama”를 입력할 필요가 없습니다.','เว้นช่องคีย์ Ollama ว่างได้ ไม่ต้องใส่คำว่า “ollama” แทนคีย์'],
    ['模型提供方','Model provider','モデル提供元','Поставщик модели','모델 제공업체','ผู้ให้บริการโมเดล'],
    ['鉴权方式','Authentication','認証方法','Способ аутентификации','인증 방식','วิธียืนยันตัวตน'],
    ['Express · API 密钥','Express · API key','Express · API キー','Express · Ключ API','Express · API 키','Express · คีย์ API'],
    ['Full · 服务账号 JSON','Full · Service account JSON','Full · サービス アカウントの JSON','Full · JSON сервисного аккаунта','Full · 서비스 계정 JSON','Full · JSON ของบัญชีบริการ'],
    ['反向代理','Reverse proxy','リバースプロキシ','Обратный прокси','리버스 프록시','พร็อกซีย้อนกลับ'],
    ['区域','Region','リージョン','Регион','리전','ภูมิภาค'],
    ['项目 ID（可选）','Project ID (optional)','プロジェクト ID（任意）','ID проекта (необязательно)','프로젝트 ID(선택 사항)','รหัสโปรเจกต์ (ไม่บังคับ)'],
    ['粘贴服务账号 JSON','Paste service account JSON','サービス アカウントの JSON を貼り付け','Вставьте JSON сервисного аккаунта','서비스 계정 JSON 붙여넣기','วาง JSON ของบัญชีบริการ'],
    ['导入 JSON 文件','Import JSON file','JSON ファイルを読み込む','Импортировать файл JSON','JSON 파일 가져오기','นำเข้าไฟล์ JSON'],
    ['清除服务账号','Clear service account','サービス アカウントを消去','Удалить сервисный аккаунт','서비스 계정 지우기','ล้างบัญชีบริการ'],
    ['粘贴或导入后将自动读取项目 ID。','Paste or import the JSON to detect the project ID.','貼り付けまたは読み込み後にプロジェクト ID を自動で取得します。','Вставьте или импортируйте JSON, чтобы определить ID проекта.','JSON을 붙여넣거나 가져오면 프로젝트 ID를 자동으로 읽습니다.','วางหรือนำเข้า JSON เพื่ออ่านรหัสโปรเจกต์โดยอัตโนมัติ'],
    ['反代地址','Reverse proxy URL','リバースプロキシの URL','URL обратного прокси','리버스 프록시 URL','URL พร็อกซีย้อนกลับ'],
    ['反代密钥','Reverse proxy key','リバースプロキシのキー','Ключ обратного прокси','리버스 프록시 키','คีย์พร็อกซีย้อนกลับ'],
    ['部署名','Deployment name','デプロイ名','Имя развёртывания','배포 이름','ชื่อการปรับใช้'],
    ['API 版本','API version','API バージョン','Версия API','API 버전','เวอร์ชัน API'],
    ['Cloudflare 账户 ID','Cloudflare account ID','Cloudflare アカウント ID','ID аккаунта Cloudflare','Cloudflare 계정 ID','รหัสบัญชี Cloudflare'],
    ['HTTP-Referer（可选）','HTTP-Referer (optional)','HTTP-Referer（任意）','HTTP-Referer (необязательно)','HTTP-Referer(선택 사항)','HTTP-Referer (ไม่บังคับ)'],
    ['X-Title（可选）','X-Title (optional)','X-Title（任意）','X-Title (необязательно)','X-Title(선택 사항)','X-Title (ไม่บังคับ)'],
    ['允许本地地址免密钥连接','Allow local endpoints without a key','ローカルの接続先ではキーを省略できるようにする','Разрешить подключение к локальным адресам без ключа','로컬 주소에 키 없이 연결 허용','อนุญาตให้เชื่อมต่อกับที่อยู่ในเครื่องโดยไม่ใช้คีย์'],
    ['通过桌面主进程请求，避免跨域限制','Send requests through the desktop app to avoid CORS restrictions','デスクトップアプリ経由で送信して CORS 制限を回避する','Отправлять запросы через приложение для обхода ограничений CORS','CORS 제한을 피하려면 데스크톱 앱을 통해 요청 보내기','ส่งคำขอผ่านแอปเดสก์ท็อปเพื่อหลีกเลี่ยงข้อจำกัด CORS'],
    ['本地模型无需占位密钥。','Local models do not need a placeholder key.','ローカルモデルでは仮のキーは不要です。','Для локальных моделей фиктивный ключ не нужен.','로컬 모델에는 임시 키가 필요하지 않습니다.','โมเดลในเครื่องไม่ต้องใช้คีย์จำลอง'],
    ['免密钥仅适用于本机和局域网地址。','Keyless access is limited to this device and the local network.','キーなしで接続できるのはこの端末とローカルネットワークのみです。','Без ключа можно подключаться только к этому устройству и локальной сети.','이 기기와 로컬 네트워크에만 키 없이 연결할 수 있습니다.','เชื่อมต่อโดยไม่ใช้คีย์ได้เฉพาะอุปกรณ์นี้และเครือข่ายภายในเท่านั้น'],
    ['额外请求头','Additional request headers','追加のリクエストヘッダー','Дополнительные заголовки запроса','추가 요청 헤더','ส่วนหัวคำขอเพิ่มเติม'],
    ['添加请求头','Add header','ヘッダーを追加','Добавить заголовок','헤더 추가','เพิ่มส่วนหัว'],
    ['移除请求头','Remove header','ヘッダーを削除','Удалить заголовок','헤더 삭제','ลบส่วนหัว'],
    ['请求头名称','Header name','ヘッダー名','Имя заголовка','헤더 이름','ชื่อส่วนหัว'],
    ['请求头值','Header value','ヘッダー値','Значение заголовка','헤더 값','ค่าส่วนหัว'],
    ['确认','Confirm','確認','Подтвердить','확인','ยืนยัน'],
    ['搜索模型 ID（最多显示 300 个匹配项）','Search model IDs (up to 300 matches shown)','モデル ID を検索（最大 300 件表示）','Поиск по ID модели (до 300 совпадений)','모델 ID 검색(최대 300개 표시)','ค้นหารหัสโมเดล (แสดงผลสูงสุด 300 รายการ)'],
  ];
  const templates={
    'model.accountProject':row(['已读取服务账号 · 项目 {project}','Service account loaded · Project {project}','サービス アカウントを読み込みました · プロジェクト {project}','Сервисный аккаунт загружен · Проект {project}','서비스 계정 로드됨 · 프로젝트 {project}','อ่านบัญชีบริการแล้ว · โปรเจกต์ {project}']),
    'model.connected':row(['已连接 {provider}，读取到 {count} 个模型。','Connected to {provider} · Models found ({count})','{provider} に接続し、モデルを {count} 件取得しました。','Подключено к {provider} · Найдено моделей: {count}','{provider} 연결 성공 · 모델 {count}개를 찾았습니다.','เชื่อมต่อกับ {provider} แล้ว พบ {count} โมเดล']),
    'model.tested':row(['{provider} 测试成功，{model} 已回复。','{provider} test passed · {model} replied.','{provider} のテスト成功 · {model} から応答がありました。','Проверка {provider} прошла успешно · {model} ответила.','{provider} 테스트 성공 · {model} 모델이 응답했습니다.','ทดสอบ {provider} สำเร็จ · {model} ตอบกลับแล้ว']),
  };
  root.TAI18n?.add?.(Object.fromEntries(phrases.map(values=>[values[0],row(values)])),templates);
})(globalThis);
