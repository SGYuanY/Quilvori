/* SillyTavern package export. Filenames and titles stay in their original language. */
(function (root) {
  'use strict';
  // The matching ru, ko and th entries live in themes-expressions.js.
  root.TAI18n.add({
    '选择要更新的贴纸条目': {en:'Choose a sticker entry to update',ja:'更新するスタンプの項目を選択'},
    '无法确认原来的贴纸条目。请选择要覆盖的条目，或新建一条并保留现有内容。': {en:'The original sticker entry could not be identified. Choose one to overwrite, or create a new entry to keep all existing content.',ja:'元のスタンプの項目を特定できませんでした。上書きする項目を選ぶか、既存の内容を残して新しい項目を作成してください。'},
    '新建贴纸条目': {en:'Create a new sticker entry',ja:'スタンプの項目を新規作成'},
    '更新贴纸规则': {en:'Update sticker rules',ja:'スタンプのルールを更新'},
  });
  const rows = {
    '为角色绑定所选快捷回复集，保留酒馆的插件停用设置': [
      'Bind the selected Quick Reply sets to this character. If the extension is disabled globally, leave it disabled.',
      '選択したクイック返信セットをキャラクターに関連付ける。拡張機能全体の無効設定は維持する',
      'Привязать выбранные наборы быстрых ответов к персонажу, сохранив глобальный запрет на запуск расширения',
      '선택한 빠른 답장 세트를 캐릭터에 연결하고 전역 확장 기능 비활성화 설정 유지',
      'ผูกชุดตอบกลับด่วนที่เลือกกับตัวละครและคงการตั้งค่าปิดส่วนขยายทั้งระบบไว้'],
    '已取消下载酒馆资源包。':['SillyTavern package download cancelled.','SillyTavern パッケージのダウンロードをキャンセルしました。','Загрузка пакета SillyTavern отменена.','SillyTavern 패키지 다운로드를 취소했습니다.','ยกเลิกการดาวน์โหลดแพ็กเกจ SillyTavern แล้ว'],
    '未能确认酒馆资源包下载完成，请检查下载记录。':['Could not confirm the SillyTavern download. Check your downloads.','SillyTavern パッケージの保存を確認できません。ダウンロード履歴をご確認ください。','Не удалось подтвердить загрузку пакета SillyTavern. Проверьте историю загрузок.','SillyTavern 패키지 다운로드를 확인하지 못했습니다. 다운로드 기록을 확인하세요.','ยืนยันการดาวน์โหลดแพ็กเกจ SillyTavern ไม่ได้ โปรดตรวจสอบประวัติการดาวน์โหลด'],
    '酒馆单文件包已导出':["SillyTavern pack exported","SillyTavern 用単一ファイルを書き出しました","Файл пакета SillyTavern экспортирован","SillyTavern 단일 파일 팩 내보내기 완료","ส่งออกแพ็กเกจ SillyTavern แบบไฟล์เดียวแล้ว"],
    '酒馆 ZIP 已导出':["SillyTavern ZIP exported","SillyTavern 用 ZIP を書き出しました","ZIP-архив SillyTavern экспортирован","SillyTavern ZIP 내보내기 완료","ส่งออก ZIP สำหรับ SillyTavern แล้ว"],
    '这些图片可导出。同步表情设置前，请先改名或取消勾选。': ['You can export these images. Rename or deselect them before syncing expression settings.','これらの画像は書き出せます。表情設定を同期する前に名前を変更するか、選択を外してください。','Эти изображения можно экспортировать. Перед синхронизацией настроек эмоций переименуйте их или снимите выделение.','이 이미지는 내보낼 수 있어요. 표정 설정을 동기화하려면 이름을 바꾸거나 선택을 해제하세요.','ส่งออกรูปภาพเหล่านี้ได้ โปรดเปลี่ยนชื่อหรือยกเลิกการเลือกก่อนซิงค์การตั้งค่าอารมณ์'],
    '自定义表情标签': ['Custom expression labels','カスタム表情ラベル','Свои метки эмоций','사용자 지정 표정 태그','ป้ายกำกับอารมณ์ที่กำหนดเอง'],
    '同步写入酒馆表情设置（自定义标签与目录映射）': ['Sync expression settings to SillyTavern (custom labels and sprite folder)','SillyTavern に表情設定を同期する（カスタムラベルとフォルダーの割り当て）','Синхронизировать настройки эмоций с SillyTavern (свои метки и привязка папки)','SillyTavern에 표정 설정 동기화(사용자 지정 태그 및 폴더 연결)','ซิงค์การตั้งค่าอารมณ์กับ SillyTavern (ป้ายกำกับที่กำหนดเองและการผูกโฟลเดอร์)'],
    '导入后自动为该角色启用已选快捷回复集': ['Enable the selected Quick Reply sets for this character on import','インポート時に選択したクイック返信セットをこのキャラクターで有効にする','При импорте включить выбранные наборы быстрых ответов для этого персонажа','가져올 때 이 캐릭터에 선택한 빠른 답장 세트 사용','เปิดใช้ชุดตอบกลับด่วนที่เลือกให้ตัวละครนี้โดยอัตโนมัติเมื่อนำเข้า'],
    '勾选的设置会随单文件包或本机同步生效。ZIP 只包含资源文件。': ['Selected settings apply when importing a single-file pack or syncing locally. ZIP archives contain resource files only.','選択した設定は単一ファイルのインポート時またはローカル同期時に適用されます。ZIP にはリソースファイルのみが含まれます。','Выбранные настройки применяются при импорте пакета одним файлом или локальной синхронизации. ZIP содержит только файлы ресурсов.','선택한 설정은 단일 파일 팩을 가져오거나 로컬에 동기화할 때 적용돼요. ZIP에는 리소스 파일만 들어 있어요.','การตั้งค่าที่เลือกจะมีผลเมื่อนำเข้าชุดไฟล์เดียวหรือซิงค์ในเครื่อง ไฟล์ ZIP มีเฉพาะไฟล์ทรัพยากร'],
    '仅原生立绘和双开模式会注册表情。': ['Only sprites and dual-mode packs register expressions.','表情を登録するのは立ち絵と併用モードのみです。','Эмоции регистрируются только для спрайтов и наборов с обоими режимами.','표정은 기본 스프라이트 모드와 두 모드 동시 사용 시에만 등록돼요.','ลงทะเบียนอารมณ์เฉพาะภาพตัวละครและชุดที่ใช้ทั้งสองโหมดเท่านั้น'],
    '酒馆资源包': ['SillyTavern package','SillyTavern パッケージ','Пакет SillyTavern','SillyTavern 패키지','แพ็กเกจ SillyTavern'],
    '画廊分页': ['Gallery pages','ギャラリーのページ','Страницы галереи','갤러리 페이지','หน้าของแกลเลอรี'],
    '包内角色名': ['Character name in the package','パッケージ内のキャラクター名','Имя персонажа в пакете','패키지에 사용할 캐릭터 이름','ชื่อตัวละครในแพ็กเกจ'],
    '内嵌世界书': ['Embedded world book','埋め込みワールドブック','Встроенная книга мира','내장 월드북','เวิลด์บุ๊กที่ฝังในตัวละคร'],
    '另附独立世界书 JSON': ['Include a separate world book JSON file','ワールドブックの JSON ファイルも同梱','Включить отдельный JSON-файл книги мира','별도의 월드북 JSON 파일 포함','แนบไฟล์ JSON ของเวิลด์บุ๊กแยกด้วย'],
    '表情包': ['Expression packs','表情パック','Наборы эмоций','표정 팩','ชุดภาพแสดงอารมณ์'],
    '角色关联表情': ['Expressions attached to this character','このキャラクターに紐づく表情','Эмоции, привязанные к персонажу','이 캐릭터에 연결된 표정','ภาพแสดงอารมณ์ที่ผูกกับตัวละครนี้'],
    '包内文件': ['Files in the package','パッケージ内のファイル','Файлы в пакете','패키지에 포함된 파일','ไฟล์ในแพ็กเกจ'],
    '表情图的文件名对应酒馆表情标签。快捷回复集可在酒馆的快捷回复设置中启用。': ['Expression image filenames correspond to SillyTavern expression labels. Enable imported sets in SillyTavern’s Quick Reply settings.','表情画像のファイル名は SillyTavern の表情ラベルに対応します。読み込んだセットはクイック返信の設定で有効にできます。','Имена файлов эмоций соответствуют меткам эмоций SillyTavern. Импортированные наборы включаются в настройках быстрых ответов SillyTavern.','표정 이미지 파일 이름은 SillyTavern의 표정 라벨에 대응합니다. 가져온 세트는 SillyTavern의 빠른 답장 설정에서 활성화하세요.','ชื่อไฟล์ภาพตรงกับป้ายกำกับอารมณ์ใน SillyTavern เปิดใช้ชุดข้อความที่นำเข้าได้ในการตั้งค่า Quick Reply ของ SillyTavern'],
    '解压到酒馆用户目录，再刷新酒馆。也可以在相应的酒馆工具中分别导入。': ['Extract the ZIP into your SillyTavern user directory and refresh SillyTavern. You can also import individual files through the corresponding SillyTavern tools.','ZIP を SillyTavern のユーザーディレクトリに展開し、SillyTavern を再読み込みしてください。各ファイルは対応するツールから個別に読み込むこともできます。','Распакуйте ZIP в каталог пользователя SillyTavern и обновите страницу. Отдельные файлы также можно импортировать через соответствующие инструменты SillyTavern.','ZIP 파일을 SillyTavern 사용자 폴더에 풀고 SillyTavern을 새로 고치세요. 각 파일을 해당 도구에서 개별적으로 가져올 수도 있습니다.','แตกไฟล์ ZIP ลงในโฟลเดอร์ผู้ใช้ SillyTavern แล้วรีเฟรช SillyTavern หรือนำเข้าไฟล์แต่ละรายการผ่านเครื่องมือที่เกี่ยวข้อง'],
    '下载 ZIP': ['Download ZIP','ZIP をダウンロード','Скачать ZIP','ZIP 다운로드','ดาวน์โหลด ZIP'],
    '安装到酒馆用户目录': ['Install in a SillyTavern user directory','SillyTavern のユーザーディレクトリにインストール','Установить в каталог пользователя SillyTavern','SillyTavern 사용자 폴더에 설치','ติดตั้งในโฟลเดอร์ผู้ใช้ SillyTavern'],
    '正在准备资源包…': ['Preparing package…','パッケージを準備中…','Подготовка пакета…','패키지 준비 중…','กำลังเตรียมแพ็กเกจ…'],
    '已取消': ['Canceled','キャンセルしました','Отменено','취소됨','ยกเลิกแล้ว'],
    '已安装到': ['Installed in','インストール先','Каталог установки','설치 위치','ติดตั้งแล้วใน'],
    '已导出': ['Exported','書き出しました','Экспортировано','내보냄','ส่งออกแล้ว'],
    '文件名不能用于酒馆目录': ['This name cannot be used in a SillyTavern directory','この名前は SillyTavern のディレクトリで使用できません','Это имя нельзя использовать в каталоге SillyTavern','이 이름은 SillyTavern 폴더에서 사용할 수 없습니다','ไม่สามารถใช้ชื่อนี้ในโฟลเดอร์ SillyTavern ได้'],
    '资源包的目录结构无效': ['The package directory layout is invalid.','パッケージのディレクトリ構成が無効です。','Недопустимая структура каталогов пакета.','패키지의 폴더 구조가 올바르지 않습니다.','โครงสร้างโฟลเดอร์ของแพ็กเกจไม่ถูกต้อง'],
    '两项资源使用同一个文件名': ['Two items use the same filename','同じファイル名の項目が二つあります','У двух ресурсов одинаковое имя файла','두 항목이 같은 파일 이름을 사용합니다','ทรัพยากรสองรายการใช้ชื่อไฟล์เดียวกัน'],
    '文件内容无效': ['Invalid file content','ファイルの内容が無効です','Недопустимое содержимое файла','파일 내용이 올바르지 않습니다','เนื้อหาไฟล์ไม่ถูกต้อง'],
    '资源包最多支持 4096 个文件、256 MiB': ['A package supports up to 4,096 files and 256 MiB.','1 つのパッケージの上限は 4,096 ファイル、256 MiB です。','В одном пакете может быть до 4096 файлов общим объёмом до 256 МиБ.','패키지 하나에는 최대 4,096개 파일, 총 256 MiB까지 담을 수 있습니다.','หนึ่งแพ็กเกจรองรับได้สูงสุด 4,096 ไฟล์ รวมไม่เกิน 256 MiB'],
    '无法读取表情图片': ['The expression image could not be read','表情画像を読み込めません','Не удалось прочитать изображение эмоции','표정 이미지를 읽을 수 없습니다','อ่านภาพแสดงอารมณ์ไม่ได้'],
    '请选择包含 characters 和 worlds 的酒馆用户目录': ['Choose a SillyTavern user directory containing characters and worlds.','characters と worlds が入っている SillyTavern のユーザーディレクトリを選択してください。','Выберите каталог пользователя SillyTavern с папками characters и worlds.','characters와 worlds가 있는 SillyTavern 사용자 폴더를 선택하세요.','เลือกโฟลเดอร์ผู้ใช้ SillyTavern ที่มีโฟลเดอร์ characters และ worlds'],
    '目标目录包含链接或已经变更': ['The destination directory contains a link or has changed','対象ディレクトリにリンクが含まれているか、ディレクトリが変更されました','Каталог назначения изменился или содержит ссылку','대상 폴더에 링크가 있거나 폴더가 변경되었습니다','โฟลเดอร์ปลายทางมีลิงก์หรือมีการเปลี่ยนแปลง'],
    '目标文件已存在': ['The destination file already exists','同名のファイルが既にあります','Файл назначения уже существует','대상 파일이 이미 있습니다','มีไฟล์ชื่อนี้อยู่ที่ปลายทางแล้ว'],
    '写入失败，请检查磁盘空间和权限': ['Could not write the package. Check disk space and permissions.','書き込みに失敗しました。空き容量と権限を確認してください。','Не удалось записать пакет. Проверьте свободное место и права доступа.','패키지를 쓸 수 없습니다. 디스크 공간과 권한을 확인하세요.','เขียนแพ็กเกจไม่ได้ โปรดตรวจสอบพื้นที่ว่างและสิทธิ์การเขียน'],
    '该磁盘不支持安全安装，请下载 ZIP': ['This disk cannot publish files safely. Download the ZIP instead.','このディスクでは安全にインストールできません。ZIP をダウンロードしてください。','Эта файловая система не поддерживает безопасную установку. Скачайте ZIP.','이 디스크는 안전한 설치를 지원하지 않습니다. ZIP 파일을 다운로드하세요.','ดิสก์นี้ไม่รองรับการติดตั้งแบบปลอดภัย โปรดดาวน์โหลด ZIP'],
    '清理未完成，请检查列出的路径': ['Cleanup was incomplete. Check these paths','後片付けが完了しませんでした。次のパスを確認してください','Очистка не завершена. Проверьте указанные пути','정리가 완료되지 않았습니다. 표시된 경로를 확인하세요','ล้างไฟล์ไม่สำเร็จ โปรดตรวจสอบพาธที่ระบุ'],
  };
  root.TAI18n.add(Object.fromEntries(Object.entries(rows).map(([key,values]) => [key,
    Object.fromEntries(['en','ja','ru','ko','th'].map((lang,index) => [lang,values[index]])),
  ])), {
    'bundle.receipt':{
      zh:"角色卡 {cards}、世界书 {worlds}、表情 {expressions}、快捷回复 {replies}、正则 {regex}、预设 {presets}。",
      en:"Cards ({cards}) · World books ({worlds}) · Expressions ({expressions}) · Quick Replies ({replies}) · Regex scripts ({regex}) · Presets ({presets})",
      ja:"キャラクターカード {cards}、ワールドブック {worlds}、表情 {expressions}、クイック返信 {replies}、正規表現 {regex}、プリセット {presets}。",
      ru:"Карточки ({cards}) · Книги мира ({worlds}) · Эмоции ({expressions}) · Быстрые ответы ({replies}) · Регулярные выражения ({regex}) · Пресеты ({presets})",
      ko:"캐릭터 카드 {cards}개, 월드북 {worlds}개, 표정 {expressions}개, 빠른 답장 {replies}개, 정규식 {regex}개, 프리셋 {presets}개.",
      th:"การ์ดตัวละคร {cards} สมุดโลก {worlds} ภาพแสดงอารมณ์ {expressions} ชุดตอบกลับด่วน {replies} สคริปต์นิพจน์ทั่วไป {regex} พรีเซ็ต {presets}",
    },
  });
})(globalThis);
