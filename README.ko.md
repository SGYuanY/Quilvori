<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/branding/hero-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/branding/hero-light.svg">
    <img src="docs/branding/hero-light.svg" width="520" alt="Quilvori · 叙翎集">
  </picture>
</h1>

<p align="center"><strong>SillyTavern 캐릭터와 세계를 만들고 같은 장면에서 대사를 비교해 보세요.</strong></p>

<p align="center">
  작품은 내 기기에 저장됩니다. 오프라인에서도 편집하고 검사하고 내보낼 수 있습니다.<br>
  AI로 글을 다듬거나 그림을 만들 때는 원하는 모델 API를 연결하세요. 제공업체를 바꿔도 작품을 옮길 필요가 없습니다.<br>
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
  <a href="#get-quilvori">다운로드</a> · <a href="#first-steps">빠른 시작</a> · <a href="#new-in-1165">새 기능</a> · <a href="#studio-tools">주요 기능</a> · <a href="#see-quilvori">화면 미리보기</a> · <a href="#read-more">사용 설명서</a> · <a href="#join-in">기여하기</a>
</p>

<p align="center">
  <a href="README.md">English</a> · <a href="README.zh.md">简体中文</a> · <a href="README.ja.md">日本語</a> · <a href="README.ru.md">Русский</a> · <strong>한국어</strong> · <a href="README.th.md">ไทย</a>
</p>

[![미라와 조수 지도, 최근 원고로 돌아가는 버튼이 있는 컬렉션](docs/screenshots/collection.png)](docs/screenshots/collection.png)

<a name="new-in-1165"></a>

## 새 기능 · v1.16.5

- **채팅 프리셋** 편집기에서 SillyTavern JSON을 열어 규칙 그룹을 켜고 끄거나 다른 프리셋의 블록을 가져오세요. 실제 전송 순서와 비중도 확인할 수 있습니다.
- **프리셋 도우미**가 짧은 설명을 바탕으로 규칙을 제안합니다. 원하는 항목만 골라 적용하고, 창을 접어 둔 뒤 나중에 검토를 이어 가세요.
- **A/B 대화 테스트**로 같은 캐릭터에 프리셋 두 개를 적용해 답변을 비교합니다. 대체 인사말을 정렬하거나 첫 인사말과 맞바꿀 수 있습니다.
- **Quilvori Companion**으로 규칙을 한꺼번에 바꾸고 대화에서 반복되는 표현을 읽기 전용으로 확인하세요. 데스크톱 앱에서 바로 설치할 수 있습니다.
- **장문 수정** 중 실패한 묶음만 다시 시도하고 완성된 부분은 그대로 둡니다. 대화 기록에서는 여러 페이지를 검색하고 책갈피로 돌아갈 수 있습니다.

[**전체 변경 내역 및 다운로드 →**](https://github.com/SGYuanY/Quilvori/releases/latest)

<a name="studio-tools"></a>

## 주요 기능

| 작업 | 활용 방법 |
| --- | --- |
| **캐릭터 카드와 월드북** | PNG 또는 JSON 카드에 월드북을 연결하고 대사에 어떤 항목이 반응하는지 확인합니다. |
| **월드 블루프린트** | 항목을 나누어 작성하고 생성 과정을 실시간으로 보면서 다른 작품도 편집할 수 있습니다. |
| **프리셋과 AI 도우미** | 템플릿과 규칙 블록을 조합해 수정안을 받습니다. 개인 메모는 로컬에만 보관할 수 있습니다. |
| **이미지 스튜디오** | 초상화와 표지를 만들고 표준 표정 28종이나 맞춤 스티커를 준비합니다. |
| **대화 실험** | 동적 상태창을 만들고 같은 장면에서 시작한 두 답변을 비교합니다. |
| **모델 연결** | 30개 이상의 텍스트 제공업체 설정 또는 로컬 연결을 선택합니다. 이미지 모델은 별도로 설정합니다. |
| **SillyTavern 연동** | 데스크톱에서 차이를 비교하고 동기화하거나 확장 프로그램용 묶음과 표준 JSON을 내보냅니다. |
| **로컬 저장과 복구** | 스냅샷을 비교하고 편집을 취소하거나 임시 라이브러리에서 복원을 연습합니다. |

<a name="see-quilvori"></a>

## 화면 미리보기

이미지를 누르면 원본을 볼 수 있습니다. 모두 가상 작품을 사용한 영어 화면입니다. 컬렉션, 대화 기록, 프리셋은 v1.16.5, 나머지는 v1.16.0에서 촬영했습니다.

<table>
  <tr>
    <td width="50%" align="center">
      <a href="docs/screenshots/chat-presets.png"><img src="docs/screenshots/chat-presets.png" alt="규칙 그룹과 삽입 깊이"></a>
      <br><strong>규칙 그룹과 삽입 깊이</strong></td>
    <td width="50%" align="center">
      <a href="docs/screenshots/preset-ai-assistant.png"><img src="docs/screenshots/preset-ai-assistant.png" alt="적용할 제안 선택"></a>
      <br><strong>적용할 제안 선택</strong></td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <a href="docs/screenshots/world-blueprint.png"><img src="docs/screenshots/world-blueprint.png" alt="비모달 스트리밍 월드 블루프린트 작업 공간 (v1.16.0)"></a>
      <br><strong>비모달 월드 블루프린트 작업 공간</strong></td>
    <td width="50%" align="center">
      <a href="docs/screenshots/ai-studio.png"><img src="docs/screenshots/ai-studio.png" alt="AI 스튜디오 및 적응형 배치 집필 (v1.16.0)"></a>
      <br><strong>AI 스튜디오 · 배치 집필</strong></td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <a href="docs/screenshots/noir-collection.png"><img src="docs/screenshots/noir-collection.png" alt="옵시디언 누아르 순흑 테마 프리셋 (v1.16.5)"></a>
      <br><strong>옵시디언 누아르 테마 프리셋</strong></td>
    <td width="50%" align="center">
      <a href="docs/screenshots/image-studio.png"><img src="docs/screenshots/image-studio.png" alt="AI 이미지 스튜디오 (초상화, 표지 및 배경화면 생성)"></a>
      <br><strong>AI 이미지 스튜디오 (초상화·표지·배경화면)</strong></td>
  </tr>
</table>

<details>
<summary>다른 도구와 편집기 보기</summary>

<table>
  <tr>
    <td width="50%" align="center">
      <a href="docs/screenshots/first-card-wizard.png"><img src="docs/screenshots/first-card-wizard.png" alt="내 첫 캐릭터 카드 마법사"></a>
      <br><strong>내 첫 캐릭터 카드 마법사</strong></td>
    <td width="50%" align="center">
      <a href="docs/screenshots/world-book.png"><img src="docs/screenshots/world-book.png" alt="월드북 편집기 화면"></a>
      <br><strong>월드북 편집기</strong></td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <a href="docs/screenshots/character-editor.png"><img src="docs/screenshots/character-editor.png" alt="캐릭터 카드 편집기와 실시간 미리보기"></a>
      <br><strong>캐릭터 카드 편집기</strong></td>
    <td width="50%" align="center">
      <a href="docs/screenshots/expression-workshop.png"><img src="docs/screenshots/expression-workshop.png" alt="AI 일괄 표정 스프라이트 및 SD 채팅 스티커 공방"></a>
      <br><strong>AI 일괄 표정·채팅 스티커 공방</strong></td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <a href="docs/screenshots/theme-workshop.png"><img src="docs/screenshots/theme-workshop.png" alt="테마 공방 3분할 스튜디오와 실시간 배경화면 채팅 미리보기"></a>
      <br><strong>테마 공방</strong></td>
    <td width="50%" align="center">
      <a href="docs/screenshots/player-personas.png"><img src="docs/screenshots/player-personas.png" alt="플레이어 페르소나 관리 화면"></a>
      <br><strong>플레이어 페르소나</strong></td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <a href="docs/screenshots/context-assembler.png"><img src="docs/screenshots/context-assembler.png" alt="오프라인 컨텍스트 미리보기와 토큰 비율 막대"></a>
      <br><strong>오프라인 컨텍스트 미리보기</strong></td>
    <td width="50%" align="center">
      <a href="docs/screenshots/chat-reader.png"><img src="docs/screenshots/chat-reader.png" alt="대화 기록과 책갈피"></a>
      <br><strong>대화 기록과 책갈피</strong></td>
  </tr>
</table>

</details>

<a name="get-quilvori"></a>

## 다운로드

| 환경 | 파일 | 처음 실행하기 |
| --- | --- | --- |
| Windows x64 | [Portable `.exe`](https://github.com/SGYuanY/Quilvori/releases/latest) | 포터블 실행 파일을 두 번 클릭합니다. |
| macOS · Apple silicon | [`arm64.dmg`](https://github.com/SGYuanY/Quilvori/releases/latest) | Quilvori를 응용 프로그램 폴더로 옮긴 다음 실행합니다. |
| macOS · Intel | [`x64.dmg`](https://github.com/SGYuanY/Quilvori/releases/latest) | Quilvori를 응용 프로그램 폴더로 옮긴 다음 실행합니다. |
| Web | [`web.zip`](https://github.com/SGYuanY/Quilvori/releases/latest) | 압축을 풀고 `index.html`이 있는 폴더에서 로컬 서버를 시작합니다. |

같이 제공되는 `.sha256` 파일로 다운로드를 확인하세요. Mac에서 처음 열 때 승인이 필요하면 [Apple 안내](https://support.apple.com/ko-kr/102445)를 참고하세요.

<a name="first-steps"></a>

## 빠른 시작

**먼저 오프라인으로 체험하세요.** [중국어 예제 카드](examples/harbor-letter.json)를 저장하고 캐릭터 카드 가져오기를 선택하세요. 첫 인사말을 편집한 뒤 사본을 내보내 보세요. API 키 없이도 됩니다.

**웹 버전 실행.** 압축을 푼 폴더에서 Python 3으로 서버를 시작하세요.

```bash
python3 -m http.server 8765 --bind 127.0.0.1
```

Windows에서는 `python3` 대신 `py`를 사용할 수 있습니다. 서버를 켜 둔 채 [작업 화면](http://127.0.0.1:8765/)을 여세요. 같은 라이브러리를 쓰려면 브라우저 프로필과 주소, 포트를 유지하세요.

### 소스에서 실행

Git, Node.js 22.12 이상과 npm을 설치하고 다음 명령으로 데스크톱 앱을 실행합니다.

```bash
git clone https://github.com/SGYuanY/Quilvori.git
cd Quilvori
npm ci
npm start
```

Windows에서는 `npm ci` 실행 후 [Start-Quilvori.cmd](Start-Quilvori.cmd)를 두 번 클릭해도 됩니다.

<a name="read-more"></a>

## 사용 설명서

| 문서 | 주요 내용 |
| --- | --- |
| [사용 설명서](docs/ko/guide.md#guide-use) | 캐릭터 제작, 채팅 프리셋, 초안 검토. |
| [SillyTavern 동기화](docs/ko/guide.md#guide-sync) | 파일 형식 선택, 확장 설치, 변경 사항 비교. |
| [저장과 백업](docs/ko/guide.md#guide-storage) | 복원 연습, 충돌 해결, 기기 이동. |
| [문제 해결](docs/ko/guide.md#guide-help) | 설정 점검, 복구, 테스트. |
| [안개 항구의 일등항해사](examples/harbor-letter.json) | 중국어 예제 카드(V2 JSON). |
| [기여 안내](CONTRIBUTING.md) | 개발 환경, 번역 및 출처 표시(영어). |

<a name="join-in"></a>

## 기여하기

변경 사항을 제안하기 전에 [기여 안내](CONTRIBUTING.md)를 읽어 주세요. 의존성을 설치하고 저장소 루트에서 두 명령을 모두 실행하세요.

```bash
npm run validate
npm run typecheck
```

## 라이선스

Quilvori는 **GNU General Public License 버전 3만** 적용하며 SPDX 식별자는 **GPL-3.0-only**입니다. 전체 조건은 [LICENSE](LICENSE), 범위와 변경 이력은 [LICENSING.md](LICENSING.md), 저작권 및 제3자 고지는 [NOTICE](NOTICE)를 확인하세요.

사용, 수정, 배포 및 상업적 이용이 허용됩니다. 라이선스가 적용되는 수정본을 배포할 때에는 해당 파생 저작물을 GPLv3로 유지하고, 필요한 고지를 보존하며, 라이선스에 따라 해당 소스(Corresponding Source)를 제공해야 합니다. 개인적으로 수정하고 사용하는 것만으로 소스를 대중에게 공개해야 하는 일반적 의무가 생기지는 않습니다. 비상업적 이용만 허용한다는 추가 제한은 없습니다.

과거 MIT로 배포된 버전에 부여된 권리는 이번 변경으로 취소되지 않습니다. 현재 버전은 GPL-3.0-only이며 “또는 이후 버전” 선택을 포함하지 않습니다. 자세한 내용은 [라이선스 이력](LICENSING.md)을 확인하세요.

제3자 글꼴, 이미지와 참조 작품에는 각자의 조건이 적용됩니다. Sarasa의 [글꼴 라이선스](fonts/OFL-Sarasa.txt)는 별도입니다. 리소스 미리보기 이미지는 **앱의 GPLv3로 허가되는 자료가 아닙니다**. 확인한 작가 게시물에서는 일반적인 외부 재배포 허가를 찾지 못했습니다. 작가·원문·상태는 [미리보기 출처](img/resources/ATTRIBUTION.md)에 있습니다. 프로젝트 라이선스가 해당 작품의 추가 재배포 권한을 부여하지는 않습니다.
