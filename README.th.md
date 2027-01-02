<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/branding/hero-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/branding/hero-light.svg">
    <img src="docs/branding/hero-light.svg" width="520" alt="Quilvori · 叙翎集">
  </picture>
</h1>

<p align="center"><strong>สร้างตัวละครและโลกสำหรับ SillyTavern แล้วลองเทียบบทสนทนาในฉากเดียวกัน</strong></p>

<p align="center">
  คลังงานอยู่ในเครื่องของคุณ แก้ไข ตรวจสอบ และส่งออกแบบออฟไลน์ได้<br>
  เมื่อต้องการให้ AI ช่วยเขียนหรือวาดภาพ ให้เชื่อมต่อ API ของโมเดลที่เลือก เปลี่ยนผู้ให้บริการได้โดยไม่ต้องย้ายงาน<br>
  <a href="LICENSE">GPL-3.0-only</a>
</p>

<p align="center">
  <a href="https://github.com/SGYuanY/Quilvori/actions/workflows/checks.yml"><img alt="Checks" src="https://github.com/SGYuanY/Quilvori/actions/workflows/checks.yml/badge.svg"></a>
  <a href="https://github.com/SGYuanY/Quilvori/releases/latest"><img alt="Release" src="https://img.shields.io/github/v/release/SGYuanY/Quilvori?label=release&amp;color=e07a3d"></a>
  <a href="https://github.com/SGYuanY/Quilvori/stargazers"><img alt="GitHub stars" src="https://img.shields.io/github/stars/SGYuanY/Quilvori?style=flat&amp;color=2b7bb9"></a>
  <a href="LICENSE"><img alt="GPL-3.0-only" src="https://img.shields.io/badge/license-GPL--3.0--only-6f5cc3"></a>
  <a href="#get-quilvori"><img alt="Windows, macOS, Web" src="https://img.shields.io/badge/platforms-Windows%20%7C%20macOS%20%7C%20Web-2e8b7d"></a>
  <a href="#read-more"><img alt="SillyTavern V2 / V3 cards · 1.20.2" src="https://img.shields.io/badge/SillyTavern-v2%20%2F%20v3%20%7C%201.20.2-c45d8b"></a>
</p>

<p align="center">
  <a href="#get-quilvori">ดาวน์โหลด</a> · <a href="#first-steps">เริ่มต้น</a> · <a href="#new-in-1165">มีอะไรใหม่</a> · <a href="#studio-tools">ความสามารถ</a> · <a href="#see-quilvori">ภาพหน้าจอ</a> · <a href="#read-more">คู่มือ</a> · <a href="#join-in">ร่วมพัฒนา</a>
</p>

<p align="center">
  <a href="README.md">English</a> · <a href="README.zh.md">简体中文</a> · <a href="README.ja.md">日本語</a> · <a href="README.ru.md">Русский</a> · <a href="README.ko.md">한국어</a> · <strong>ไทย</strong>
</p>

[![ห้องสะสมพร้อมมิรา แผนที่น้ำขึ้นน้ำลง และปุ่มกลับไปแก้ต้นฉบับล่าสุด](docs/screenshots/collection.png)](docs/screenshots/collection.png)

<a name="new-in-1165"></a>

## มีอะไรใหม่ · v1.16.5

- **พรีเซ็ตแชต** เปิดไฟล์ JSON ของ SillyTavern ได้โดยตรง สลับกฎเป็นกลุ่ม ยืมบล็อกจากพรีเซ็ตอื่น แล้วตรวจลำดับและสัดส่วนของแต่ละบล็อกก่อนส่ง
- **ผู้ช่วยพรีเซ็ต** ร่างกฎจากคำอธิบายสั้น ๆ เลือกรับทีละข้อหรือย่อหน้าต่างแล้วกลับมาตรวจข้อเสนอภายหลังได้
- **ทดสอบแบบ A/B** ใช้ตัวละครเดียวกันเปรียบเทียบสองพรีเซ็ต จัดลำดับคำทักทายสำรองและสลับกับคำทักทายหลักได้
- **Quilvori Companion** สลับกฎเป็นกลุ่มและช่วยชี้สำนวนซ้ำระหว่างแชตแบบอ่านอย่างเดียว ติดตั้งจากแอปเดสก์ท็อปได้
- **แก้ต้นฉบับขนาดใหญ่** ลองใหม่เฉพาะชุดที่ล้มเหลวโดยเก็บส่วนที่สำเร็จไว้ ค้นประวัติแชตข้ามหน้าและย้อนกลับไปยังบุ๊กมาร์กได้

[**ดูบันทึกการเปลี่ยนแปลงฉบับเต็มและไฟล์ดาวน์โหลด →**](https://github.com/SGYuanY/Quilvori/releases/latest)

<a name="studio-tools"></a>

## ความสามารถ

| งาน | สิ่งที่ทำได้ |
| --- | --- |
| **การ์ดตัวละครและสมุดโลก** | เชื่อมการ์ด PNG หรือ JSON กับสมุดโลก แล้วลองว่าบทพูดหนึ่งบรรทัดเรียกรายการใดบ้าง |
| **พิมพ์เขียวโลก** | ร่างรายการเป็นชุด ดูเนื้อหาที่ทยอยแสดงและแก้งานอื่นได้ระหว่างรอ |
| **พรีเซ็ตและผู้ช่วย AI** | เริ่มจากแม่แบบ ผสมบล็อกกฎ หรือขอคำแนะนำในการแก้ไข เลือกเก็บบันทึกส่วนตัวไว้ในเครื่องได้ |
| **สตูดิโอภาพ** | สร้างภาพตัวละครและปก เตรียมสีหน้ามาตรฐาน 28 แบบหรือชุดสติกเกอร์ของตนเอง |
| **บทสนทนา** | สร้างแถบสถานะแบบไดนามิกและเทียบคำตอบสองแบบจากฉากเดียวกัน |
| **โมเดล** | เลือกการตั้งค่าผู้ให้บริการข้อความกว่า 30 รายหรือโมเดลในเครื่อง ตั้งค่าโมเดลภาพแยกต่างหาก |
| **SillyTavern** | ตรวจความต่างก่อนซิงก์จากเดสก์ท็อป หรือส่งออกชุดไฟล์ Companion หรือ JSON มาตรฐาน |
| **คลังในเครื่อง** | เทียบสแนปช็อต ย้อนการแก้ไข และทดลองกู้คืนไฟล์สำรองในคลังชั่วคราว |

<a name="see-quilvori"></a>

## ภาพหน้าจอ

คลิกเพื่อดูภาพเต็ม ภาพทั้งหมดเป็นหน้าจอภาษาอังกฤษที่ใช้งานสมมติ ภาพห้องสะสม ประวัติแชต และพรีเซ็ตมาจาก v1.16.5 ส่วนเครื่องมืออื่นมาจาก v1.16.0

<table>
  <tr>
    <td width="50%" align="center">
      <a href="docs/screenshots/chat-presets.png"><img src="docs/screenshots/chat-presets.png" alt="กลุ่มกฎและความลึกของการแทรก"></a>
      <br><strong>กลุ่มกฎและความลึกของการแทรก</strong></td>
    <td width="50%" align="center">
      <a href="docs/screenshots/preset-ai-assistant.png"><img src="docs/screenshots/preset-ai-assistant.png" alt="เลือกข้อเสนอที่จะใช้"></a>
      <br><strong>เลือกข้อเสนอที่จะใช้</strong></td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <a href="docs/screenshots/world-blueprint.png"><img src="docs/screenshots/world-blueprint.png" alt="พื้นที่ทำงานพิมพ์เขียวหนังสือโลกแบบสตรีมมิงไม่บล็อกหน้าจอ (v1.16.0)"></a>
      <br><strong>พื้นที่ทำงานพิมพ์เขียวหนังสือโลก</strong></td>
    <td width="50%" align="center">
      <a href="docs/screenshots/ai-studio.png"><img src="docs/screenshots/ai-studio.png" alt="AI สตูดิโอและการร่างแบบแบ่งชุดอัตโนมัติ (v1.16.0)"></a>
      <br><strong>AI สตูดิโอและการร่างแบบแบ่งชุด</strong></td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <a href="docs/screenshots/noir-collection.png"><img src="docs/screenshots/noir-collection.png" alt="ธีม Obsidian Noir สีดำล้วนพร้อมพื้นหลังนูนแบบออร์แกนิก (v1.16.5)"></a>
      <br><strong>ธีม Obsidian Noir</strong></td>
    <td width="50%" align="center">
      <a href="docs/screenshots/image-studio.png"><img src="docs/screenshots/image-studio.png" alt="AI Image Studio สำหรับสร้างภาพตัวละคร ปก และวอลเปเปอร์"></a>
      <br><strong>AI Image Studio (ภาพตัวละคร ปก และวอลเปเปอร์)</strong></td>
  </tr>
</table>

<details>
<summary>ดูเครื่องมือและตัวแก้ไขเพิ่มเติม</summary>

<table>
  <tr>
    <td width="50%" align="center">
      <a href="docs/screenshots/first-card-wizard.png"><img src="docs/screenshots/first-card-wizard.png" alt="ตัวช่วยสร้างการ์ดตัวละครใบแรก"></a>
      <br><strong>ตัวช่วยสร้างการ์ดใบแรก</strong></td>
    <td width="50%" align="center">
      <a href="docs/screenshots/world-book.png"><img src="docs/screenshots/world-book.png" alt="โต๊ะแก้ไขหนังสือโลก"></a>
      <br><strong>โต๊ะแก้ไขหนังสือโลก</strong></td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <a href="docs/screenshots/character-editor.png"><img src="docs/screenshots/character-editor.png" alt="ตัวแก้ไขการ์ดตัวละครพร้อมภาพตัวอย่างด้านซ้าย"></a>
      <br><strong>ตัวแก้ไขการ์ดตัวละคร</strong></td>
    <td width="50%" align="center">
      <a href="docs/screenshots/expression-workshop.png"><img src="docs/screenshots/expression-workshop.png" alt="เวิร์กชอปสร้างชุดสีหน้าและสติกเกอร์จิบิด้วย AI แบบกลุ่ม"></a>
      <br><strong>ชุดสีหน้าและสติกเกอร์จิบิ AI แบบกลุ่ม</strong></td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <a href="docs/screenshots/theme-workshop.png"><img src="docs/screenshots/theme-workshop.png" alt="เวิร์กชอปธีมแบบ 3 ส่วนพร้อมตัวอย่างวอลเปเปอร์ในแชตแบบเรียลไทม์"></a>
      <br><strong>เวิร์กชอปธีม</strong></td>
    <td width="50%" align="center">
      <a href="docs/screenshots/player-personas.png"><img src="docs/screenshots/player-personas.png" alt="หน้าจัดการตัวตนผู้เล่น"></a>
      <br><strong>ตัวตนผู้เล่น</strong></td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <a href="docs/screenshots/context-assembler.png"><img src="docs/screenshots/context-assembler.png" alt="ตัวแสดงตัวอย่างบริบทแบบออฟไลน์และแถบสัดส่วนโทเค็น"></a>
      <br><strong>ตัวอย่างบริบทแบบออฟไลน์</strong></td>
    <td width="50%" align="center">
      <a href="docs/screenshots/chat-reader.png"><img src="docs/screenshots/chat-reader.png" alt="อ่านแชตและบุ๊กมาร์ก"></a>
      <br><strong>อ่านแชตและบุ๊กมาร์ก</strong></td>
  </tr>
</table>

</details>

<a name="get-quilvori"></a>

## ดาวน์โหลด

| ระบบ | ไฟล์ | เปิดครั้งแรก |
| --- | --- | --- |
| Windows x64 | [Portable `.exe`](https://github.com/SGYuanY/Quilvori/releases/latest) | ดับเบิลคลิกไฟล์แบบพกพา |
| macOS · Apple silicon | [`arm64.dmg`](https://github.com/SGYuanY/Quilvori/releases/latest) | ลาก Quilvori ลงในโฟลเดอร์ Applications แล้วเปิดจากที่นั่น |
| macOS · Intel | [`x64.dmg`](https://github.com/SGYuanY/Quilvori/releases/latest) | ลาก Quilvori ลงในโฟลเดอร์ Applications แล้วเปิดจากที่นั่น |
| Web | [`web.zip`](https://github.com/SGYuanY/Quilvori/releases/latest) | แตกไฟล์และเปิดเซิร์ฟเวอร์ในเครื่องจากโฟลเดอร์ที่มี `index.html` |

ตรวจสอบไฟล์ที่ดาวน์โหลดกับไฟล์ `.sha256` ที่ตรงกัน หาก Mac ขออนุญาตเมื่อเปิดครั้งแรก โปรดดู[คำแนะนำของ Apple](https://support.apple.com/th-th/102445)

<a name="first-steps"></a>

## เริ่มต้น

**ลองแบบออฟไลน์ก่อน** บันทึก[การ์ดตัวอย่างภาษาจีน](examples/harbor-letter.json) แล้วเลือกนำเข้าการ์ดตัวละคร แก้คำทักทายแรกและส่งออกสำเนา ขั้นตอนนี้ไม่ต้องใช้คีย์ API

**รุ่นเว็บ** เปิดเซิร์ฟเวอร์ด้วย Python 3 ในโฟลเดอร์ที่แตกไฟล์ไว้

```bash
python3 -m http.server 8765 --bind 127.0.0.1
```

บน Windows ใช้ `py` แทน `python3` ได้ เปิด[หน้าทำงาน](http://127.0.0.1:8765/) และปล่อยให้เซิร์ฟเวอร์ทำงานอยู่ ใช้โปรไฟล์เบราว์เซอร์ ที่อยู่ และพอร์ตเดิมเพื่อกลับมาที่คลังเดิม

### เปิดจากซอร์สโค้ด

ติดตั้ง Git, Node.js 22.12 ขึ้นไป และ npm แล้วใช้คำสั่งต่อไปนี้เพื่อเปิดแอปเดสก์ท็อป

```bash
git clone https://github.com/SGYuanY/Quilvori.git
cd Quilvori
npm ci
npm start
```

บน Windows หลังจากรัน `npm ci` แล้ว ยังเปิดผ่าน [Start-Quilvori.cmd](Start-Quilvori.cmd) ได้ด้วย

<a name="read-more"></a>

## คู่มือ

| คู่มือ | เนื้อหา |
| --- | --- |
| [คู่มือผู้ใช้](docs/th/guide.md#guide-use) | สร้างการ์ด เลือกพรีเซ็ต และตรวจต้นฉบับ |
| [ซิงก์กับ SillyTavern](docs/th/guide.md#guide-sync) | เลือกรูปแบบ ติดตั้งส่วนขยาย และเทียบไฟล์ |
| [การเก็บข้อมูลและสำรอง](docs/th/guide.md#guide-storage) | ทดลองกู้คืน แก้ความขัดแย้ง และย้ายอุปกรณ์ |
| [การแก้ปัญหา](docs/th/guide.md#guide-help) | ตรวจการตั้งค่า กู้คืนงาน และทดสอบ |
| [ต้นเรือแห่งท่าเรือหมอก](examples/harbor-letter.json) | การ์ดตัวอย่างภาษาจีนแบบ V2 JSON |
| [ร่วมพัฒนา](CONTRIBUTING.md) | การเตรียมเครื่องมือ การแปล และเครดิต (ภาษาอังกฤษ) |

<a name="join-in"></a>

## ร่วมพัฒนา

ก่อนเสนอการเปลี่ยนแปลง โปรดอ่าน[แนวทางร่วมพัฒนา](CONTRIBUTING.md) ติดตั้งแพ็กเกจที่จำเป็นแล้วรันทั้งสองคำสั่งในโฟลเดอร์หลักของโครงการ

```bash
npm run validate
npm run typecheck
```

## ใบอนุญาต

Quilvori ใช้ **GNU General Public License รุ่น 3 เท่านั้น** โดยมีตัวระบุ SPDX เป็น **GPL-3.0-only** อ่านเงื่อนไขฉบับเต็มใน [LICENSE](LICENSE) ขอบเขตและประวัติใน [LICENSING.md](LICENSING.md) และประกาศผู้ถือสิทธิ์กับบุคคลที่สามใน [NOTICE](NOTICE)

อนุญาตให้ใช้ แก้ไข และแจกจ่าย รวมถึงใช้เชิงพาณิชย์ เมื่อแจกจ่ายเวอร์ชันดัดแปลงที่อยู่ภายใต้ใบอนุญาต งานดัดแปลงส่วนที่ครอบคลุมต้องคง GPLv3 เก็บประกาศที่จำเป็น และให้ซอร์สโค้ดที่สอดคล้องกัน (Corresponding Source) ตามเงื่อนไขของใบอนุญาต การแก้ไขและใช้เป็นการส่วนตัวไม่ได้ทำให้ต้องเผยแพร่ซอร์สต่อสาธารณะโดยทั่วไป และไม่มีข้อจำกัดเพิ่มว่าต้องใช้แบบไม่แสวงหากำไรเท่านั้น

สิทธิ์ที่เคยให้กับรุ่นก่อนหน้าซึ่งแจกจ่ายภายใต้ MIT ไม่ถูกเพิกถอนจากการเปลี่ยนครั้งนี้ รุ่นปัจจุบันใช้ GPL-3.0-only โดยไม่มีตัวเลือก “หรือรุ่นที่ใหม่กว่า” ดู[ประวัติใบอนุญาต](LICENSING.md)เพิ่มเติม

ฟอนต์ ภาพ และผลงานของบุคคลที่สามยังใช้เงื่อนไขของเจ้าของแต่ละราย Sarasa มี[ใบอนุญาตฟอนต์](fonts/OFL-Sarasa.txt)แยกต่างหาก ภาพตัวอย่างทรัพยากร**ไม่ได้รับอนุญาตภายใต้ GPLv3 ของแอป** และไม่พบสิทธิ์แจกจ่ายภายนอกแบบทั่วไปในโพสต์ผู้สร้างที่ตรวจแล้ว ดูเครดิต ต้นทาง และสถานะใน[รายการเครดิตภาพ](img/resources/ATTRIBUTION.md) ใบอนุญาตโครงการไม่ได้ให้สิทธิ์เพิ่มเติมในการแจกจ่ายผลงานเหล่านั้น
