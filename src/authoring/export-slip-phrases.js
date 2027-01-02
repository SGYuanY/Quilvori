(function(root){
  if(!root.TAI18n)return;
  const languages=['zh','en','ja','ru','ko','th'];
  const rows=[
    ["打开酒馆的「角色管理」。","Open Character Management in SillyTavern.","SillyTavern の「キャラクター管理」を開きます。","Откройте управление персонажами в SillyTavern.","SillyTavern에서 캐릭터 관리를 여세요.","เปิดการจัดการตัวละครใน SillyTavern"],
    ["点「导入角色」，选择刚保存的 PNG 或 JSON。","Choose Import character and select the saved PNG or JSON.","「キャラクターをインポート」で保存した PNG または JSON を選びます。","Нажмите «Импорт персонажа» и выберите сохранённый PNG или JSON.","캐릭터 가져오기를 누르고 저장한 PNG 또는 JSON을 선택하세요.","กดนำเข้าตัวละครแล้วเลือกไฟล์ PNG หรือ JSON ที่บันทึกไว้"],
    ["打开酒馆的「世界信息」。","Open World Info in SillyTavern.","SillyTavern の「ワールド情報」を開きます。","Откройте «Информацию о мире» в SillyTavern.","SillyTavern에서 세계 정보를 여세요.","เปิดข้อมูลโลกใน SillyTavern"],
    ["点「导入世界书」，选择保存的 JSON，再为角色或聊天启用它。","Import the saved JSON as a lorebook, then enable it for a character or chat.","保存した JSON をワールドブックとして読み込み、キャラクターまたはチャットで有効にします。","Импортируйте сохранённый JSON как книгу мира и включите её для персонажа или чата.","저장한 JSON을 월드북으로 가져와 캐릭터나 채팅에 적용하세요.","นำเข้า JSON ที่บันทึกเป็นสมุดโลก แล้วเปิดใช้กับตัวละครหรือแชต"],
    ["打开酒馆的「扩展」，找到「正则表达式」。","Open Extensions in SillyTavern and find Regex.","SillyTavern の「拡張機能」で「正規表現」を開きます。","Откройте «Расширения» в SillyTavern и найдите Regex.","SillyTavern 확장 기능에서 정규식을 찾으세요.","เปิดส่วนขยายใน SillyTavern แล้วหา Regex"],
    ["点「导入」，选择 JSON，核对脚本和作用范围后再启用。","Import the JSON and review the scripts and their scope before enabling them.","JSON を読み込み、スクリプトと適用範囲を確認してから有効にします。","Импортируйте JSON и проверьте скрипты и область действия перед включением.","JSON을 가져온 뒤 스크립트와 적용 범위를 확인하고 활성화하세요.","นำเข้า JSON แล้วตรวจสคริปต์และขอบเขตก่อนเปิดใช้"],
    ["打开酒馆顶部的「AI 响应配置」，找到「Chat Completion 预设」。","Open AI Response Configuration at the top of SillyTavern and find Chat Completion presets.","SillyTavern 上部の「AI 応答設定」で「Chat Completion プリセット」を開きます。","Откройте настройки ответов ИИ вверху SillyTavern и найдите пресеты Chat Completion.","SillyTavern 상단의 AI 응답 설정에서 Chat Completion 프리셋을 찾으세요.","เปิดการตั้งค่าการตอบของ AI ด้านบน SillyTavern แล้วหาพรีเซ็ต Chat Completion"],
    ["点「导入预设」图标，选择保存的 .json 文件。","Click the Import preset icon and select the saved .json file.","プリセットのインポートアイコンから保存した .json ファイルを選びます。","Нажмите значок импорта пресета и выберите сохранённый файл .json.","프리셋 가져오기 아이콘을 눌러 저장한 .json 파일을 선택하세요.","กดไอคอนนำเข้าพรีเซ็ตแล้วเลือกไฟล์ .json ที่บันทึกไว้"],
    ["在下拉框选中该预设。本机连接与密钥不受影响。","Select the preset from the list. Local connections and keys stay unchanged.","一覧でプリセットを選びます。ローカルの接続設定とキーは変わりません。","Выберите пресет в списке. Локальные подключения и ключи не изменятся.","목록에서 프리셋을 선택하세요. 로컬 연결과 키는 그대로 유지됩니다.","เลือกพรีเซ็ตจากรายการ การเชื่อมต่อและคีย์ในเครื่องจะไม่เปลี่ยนแปลง"],
    ["先安装官方伴侣。导入对话预设需 1.16.5 或更高版本。","Install Quilvori Companion. Chat presets require version 1.16.5 or later.","公式コンパニオンをインストールします。会話プリセットには 1.16.5 以降が必要です。","Установите Quilvori Companion. Для пресетов чата нужна версия 1.16.5 или новее.","공식 컴패니언을 설치하세요. 대화 프리셋은 1.16.5 이상이 필요합니다.","ติดตั้ง Quilvori Companion ก่อน พรีเซ็ตแชตต้องใช้รุ่น 1.16.5 ขึ้นไป"],
    ["在酒馆伴侣中打开 .quilvori-st.json，预览并选中要导入的内容。","Open the .quilvori-st.json in Companion, preview it and select what to import.","コンパニオンで .quilvori-st.json を開き、プレビューで読み込む内容を選びます。","Откройте .quilvori-st.json в компаньоне, проверьте содержимое и выберите нужные элементы.","컴패니언에서 .quilvori-st.json을 열고 미리 보기에서 가져올 항목을 선택하세요.","เปิด .quilvori-st.json ใน Companion ตรวจตัวอย่างแล้วเลือกรายการที่จะนำเข้า"],
    ["确认导入。预设会另存，需要时再选择激活。","Confirm import. Presets are saved as new copies. Activate one when ready.","読み込みを確定します。プリセットは別名で保存され、後で有効にできます。","Подтвердите импорт. Пресеты сохраняются отдельно, активируйте их при необходимости.","가져오기를 확인하세요. 프리셋은 새로 저장되며 원할 때 활성화할 수 있습니다.","ยืนยันการนำเข้า พรีเซ็ตจะบันทึกเป็นชุดใหม่ เปิดใช้ได้เมื่อต้องการ"],
    ["解压 ZIP，找到 quilvori-story 文件夹。","Extract the ZIP and locate the quilvori-story folder.","ZIP を展開し、quilvori-story フォルダーを探します。","Распакуйте ZIP и найдите папку quilvori-story.","ZIP을 풀고 quilvori-story 폴더를 찾으세요.","แตก ZIP แล้วหาโฟลเดอร์ quilvori-story"],
    ["将整个文件夹放入酒馆用户目录的 extensions/，刷新酒馆。","Place the whole folder in extensions/ in your SillyTavern user profile and reload SillyTavern.","SillyTavern のユーザーディレクトリ内の extensions/ にフォルダーごと置き、再読み込みします。","Поместите папку целиком в extensions/ своего профиля SillyTavern и обновите страницу.","폴더 전체를 SillyTavern 사용자 폴더의 extensions/ 안에 넣고 새로고침하세요.","วางทั้งโฟลเดอร์ใน extensions/ ของโปรไฟล์ผู้ใช้ SillyTavern แล้วรีโหลดหน้าเว็บ"],
    ["熟手免提醒（下次收起步骤）","Hide steps from now on","次回から手順を折りたたむ","Скрывать инструкции","앞으로 단계 접기","ซ่อนขั้นตอนในครั้งถัดไป"],
    ["显示导入步骤","Show import steps","読み込み手順を表示","Показать шаги импорта","가져오기 단계 보기","แสดงขั้นตอนนำเข้า"],
    ["恢复默认显示步骤","Always show steps","常に手順を表示","Всегда показывать шаги","단계 항상 표시","แสดงขั้นตอนเสมอ"],
    ["打开所在文件夹","Show in folder","保存先フォルダーを開く","Показать в папке","저장 폴더 열기","เปิดโฟลเดอร์ที่จัดเก็บ"],
    ["无法定位文件，文件可能已移动或链接已过期。","Cannot locate this file. It may have moved or the link may have expired.","ファイルが見つかりません。移動したか、リンクの期限が切れた可能性があります。","Не удалось найти файл. Возможно, он перемещён или ссылка устарела.","파일을 찾을 수 없습니다. 이동했거나 링크가 만료되었을 수 있습니다.","หาไฟล์ไม่พบ ไฟล์อาจถูกย้ายหรือลิงก์หมดอายุแล้ว"],
  ];
  const phrases={};
  for(const row of rows)phrases[row[0]]=Object.fromEntries(languages.map((lang,i)=>[lang,row[i]]));
  root.TAI18n.add(phrases);
})(globalThis);
