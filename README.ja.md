<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/branding/hero-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/branding/hero-light.svg">
    <img src="docs/branding/hero-light.svg" width="520" alt="Quilvori · 叙翎集">
  </picture>
</h1>

<p align="center"><strong>SillyTavern のキャラクターと世界を作り、同じ場面でセリフを試す。</strong></p>

<p align="center">
  作品は手元の端末に保存され、編集・チェック・書き出しはオフラインで使えます。<br>
  AI での推敲や画像生成には、お好みのモデルの API を接続できます。接続先を変えても作品の移行は不要です。<br>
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
  <a href="#get-quilvori">ダウンロード</a> · <a href="#first-steps">クイックスタート</a> · <a href="#new-in-1165">新機能</a> · <a href="#studio-tools">主な機能</a> · <a href="#see-quilvori">画面紹介</a> · <a href="#read-more">ガイド</a> · <a href="#join-in">開発に参加</a>
</p>

<p align="center">
  <a href="README.md">English</a> · <a href="README.zh.md">简体中文</a> · <strong>日本語</strong> · <a href="README.ru.md">Русский</a> · <a href="README.ko.md">한국어</a> · <a href="README.th.md">ไทย</a>
</p>

[![ミラと潮汐図のコレクション、直前の原稿を開くボタン](docs/screenshots/collection.png)](docs/screenshots/collection.png)

<a name="new-in-1165"></a>

## 新機能 · v1.16.5

- **チャットプリセット**で SillyTavern の JSON を直接編集できます。ルールをグループ単位で切り替え、ほかのプリセットからブロックを借りて、送信順と割合を確認できます。
- **プリセットアシスタント**は短い設定からルールを提案します。必要な項目だけを選べるほか、作業をバックグラウンドに移して後から確認できます。
- **A/B テスト**では同じキャラクターに二通りのプリセットで話しかけられます。別の挨拶を並べ替えたり、最初の挨拶と入れ替えたりできます。
- **Quilvori Companion** でルールをまとめて切り替え、チャット中の決まり文句を読み取り専用で確認できます。デスクトップ版からのインストールにも対応しました。
- **長文の推敲**では、完了分を残して失敗したバッチだけを再試行できます。チャット履歴はページをまたいで検索でき、しおりから再開できます。

[**更新履歴と配布ファイル →**](https://github.com/SGYuanY/Quilvori/releases/latest)

<a name="studio-tools"></a>

## 主な機能

| 作業 | できること |
| --- | --- |
| **カードとワールドブック** | PNG や JSON のカードにブックを関連付け、どのセリフがどの項目を呼び出すか試せます。 |
| **ワールドブループリント** | 項目をバッチで作成し、生成の進み具合を見ながら別の作品も編集できます。 |
| **プリセットと AI** | テンプレートからルールを組み立て、AI に修正案を依頼できます。非公開メモは端末内に残せます。 |
| **画像スタジオ** | 立ち絵や表紙を作成し、標準の表情 28 種やオリジナルのスタンプを用意できます。 |
| **会話テスト** | 動的ステータスバーを組み立て、同じ場面から始めた二つの返答を比べられます。 |
| **モデル** | 30 以上のテキスト用プロバイダー設定やローカル接続を選べます。画像生成は別に設定します。 |
| **SillyTavern 連携** | デスクトップ版から差分を確認して同期するか、拡張機能用パックや標準 JSON を書き出します。 |
| **ローカル保存** | 履歴を比較して変更を取り消し、一時ライブラリでバックアップの復元を試せます。 |

<a name="see-quilvori"></a>

## 画面紹介

画像を開くと原寸で確認できます。架空の作品を使った英語版の画面です。コレクション、チャット履歴、プリセットは v1.16.5、その他は v1.16.0 を使用しています。

<table>
  <tr>
    <td width="50%" align="center">
      <a href="docs/screenshots/chat-presets.png"><img src="docs/screenshots/chat-presets.png" alt="ルールグループと挿入の深さ"></a>
      <br><strong>ルールグループと挿入の深さ</strong></td>
    <td width="50%" align="center">
      <a href="docs/screenshots/preset-ai-assistant.png"><img src="docs/screenshots/preset-ai-assistant.png" alt="採用する提案を選択"></a>
      <br><strong>採用する提案を選択</strong></td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <a href="docs/screenshots/world-blueprint.png"><img src="docs/screenshots/world-blueprint.png" alt="非モーダル・ストリーミング対応ワールドブループリント作業画面（v1.16.0）"></a>
      <br><strong>非モーダル・ワールドブループリント</strong></td>
    <td width="50%" align="center">
      <a href="docs/screenshots/ai-studio.png"><img src="docs/screenshots/ai-studio.png" alt="AI スタジオと適応バッチ執筆（v1.16.0）"></a>
      <br><strong>AI スタジオ・バッチ執筆</strong></td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <a href="docs/screenshots/noir-collection.png"><img src="docs/screenshots/noir-collection.png" alt="漆黒オブシディアン・ノワールテーマ（v1.16.5）のコレクション画面"></a>
      <br><strong>オブシディアン・ノワールテーマ</strong></td>
    <td width="50%" align="center">
      <a href="docs/screenshots/image-studio.png"><img src="docs/screenshots/image-studio.png" alt="AI 画像スタジオ（立ち絵・表紙・壁紙生成）"></a>
      <br><strong>AI 画像スタジオ（立ち絵・表紙・壁紙）</strong></td>
  </tr>
</table>

<details>
<summary>ほかのツールとエディターを見る</summary>

<table>
  <tr>
    <td width="50%" align="center">
      <a href="docs/screenshots/first-card-wizard.png"><img src="docs/screenshots/first-card-wizard.png" alt="初めてのキャラクターカード作成ウィザード"></a>
      <br><strong>初めてのキャラクターカード作成ウィザード</strong></td>
    <td width="50%" align="center">
      <a href="docs/screenshots/world-book.png"><img src="docs/screenshots/world-book.png" alt="ワールドブック編集画面"></a>
      <br><strong>ワールドブック編集</strong></td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <a href="docs/screenshots/character-editor.png"><img src="docs/screenshots/character-editor.png" alt="キャラクターカード編集画面とライブプレビュー"></a>
      <br><strong>キャラクターカード編集</strong></td>
    <td width="50%" align="center">
      <a href="docs/screenshots/expression-workshop.png"><img src="docs/screenshots/expression-workshop.png" alt="AI 一括表情差分・ちびキャラステッカー工房"></a>
      <br><strong>AI 一括表情差分・チャットステッカー</strong></td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <a href="docs/screenshots/theme-workshop.png"><img src="docs/screenshots/theme-workshop.png" alt="テーマ工房の3カラム編集と壁紙付きチャットプレビュー"></a>
      <br><strong>テーマ工房</strong></td>
    <td width="50%" align="center">
      <a href="docs/screenshots/player-personas.png"><img src="docs/screenshots/player-personas.png" alt="プレイヤーペルソナ管理画面"></a>
      <br><strong>プレイヤーペルソナ</strong></td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <a href="docs/screenshots/context-assembler.png"><img src="docs/screenshots/context-assembler.png" alt="オフライン・コンテキストプレビューとトークン内訳"></a>
      <br><strong>オフライン・コンテキストプレビュー</strong></td>
    <td width="50%" align="center">
      <a href="docs/screenshots/chat-reader.png"><img src="docs/screenshots/chat-reader.png" alt="チャット履歴としおり"></a>
      <br><strong>チャット履歴としおり</strong></td>
  </tr>
</table>

</details>

<a name="get-quilvori"></a>

## ダウンロード

| 環境 | ファイル | 初回の起動 |
| --- | --- | --- |
| Windows x64 | [Portable `.exe`](https://github.com/SGYuanY/Quilvori/releases/latest) | ポータブル版をダブルクリックします。 |
| macOS · Apple silicon | [`arm64.dmg`](https://github.com/SGYuanY/Quilvori/releases/latest) | Quilvori を「アプリケーション」にドラッグし、そこから開きます。 |
| macOS · Intel | [`x64.dmg`](https://github.com/SGYuanY/Quilvori/releases/latest) | Quilvori を「アプリケーション」にドラッグし、そこから開きます。 |
| Web | [`web.zip`](https://github.com/SGYuanY/Quilvori/releases/latest) | 展開後、`index.html` のあるフォルダーでローカルサーバーを起動します。 |

対応する `.sha256` でファイルを検証してください。Mac で初回起動の許可が必要な場合は [Apple の案内](https://support.apple.com/ja-jp/102445)をご覧ください。

<a name="first-steps"></a>

## クイックスタート

**まずはオフラインで。** [中国語のサンプルカード](examples/harbor-letter.json)を保存し、カードのインポートから読み込みます。最初の挨拶を書き換え、コピーを書き出してみましょう。API キーは不要です。

**ウェブ版。** 展開したフォルダーから Python 3 で起動します。

```bash
python3 -m http.server 8765 --bind 127.0.0.1
```

Windows では `python3` を `py` に置き換えられます。[作業画面](http://127.0.0.1:8765/)を開き、使用中はサーバーを起動したままにします。同じライブラリを使うにはプロファイル、アドレス、ポートをそろえてください。

### ソースから起動

Git、Node.js 22.12 以上、npm を用意してデスクトップ版を起動します。

```bash
git clone https://github.com/SGYuanY/Quilvori.git
cd Quilvori
npm ci
npm start
```

Windows では `npm ci` の実行後に [Start-Quilvori.cmd](Start-Quilvori.cmd) からも起動できます。

<a name="read-more"></a>

## ガイド

| 資料 | 内容 |
| --- | --- |
| [ユーザーガイド](docs/ja/guide.md#guide-use) | カード作成、チャットプリセット、推敲。 |
| [SillyTavern と同期](docs/ja/guide.md#guide-sync) | 交換形式、拡張機能、ファイルの比較。 |
| [保存とバックアップ](docs/ja/guide.md#guide-storage) | 復元のテスト、競合の解決、移行。 |
| [トラブルシューティング](docs/ja/guide.md#guide-help) | 設定、復旧、テスト。 |
| [霧の港の一等航海士](examples/harbor-letter.json) | 中国語のカード例（V2 JSON）。 |
| [貢献ガイド](CONTRIBUTING.md) | 開発環境、翻訳、クレジット（英語）。 |

<a name="join-in"></a>

## 開発に参加

変更を提案する前に[貢献ガイド](CONTRIBUTING.md)をご覧ください。依存関係をインストールし、リポジトリ直下で両方の検査を実行します。

```bash
npm run validate
npm run typecheck
```

## ライセンス

Quilvori は **GNU General Public License バージョン 3 のみ**、SPDX 識別子 **GPL-3.0-only** で提供されます。全文は [LICENSE](LICENSE)、対象範囲と経緯は [LICENSING.md](LICENSING.md)、著作権と第三者の通知は [NOTICE](NOTICE) を参照してください。

利用、変更、再配布、および商用利用が認められます。ライセンス対象の改変版を配布する場合、対象となる派生物にも GPLv3 を適用し、必要な表示を保持して、ライセンスに従って対応するソースコード（Corresponding Source）を提供してください。私的な変更・利用だけで、ソースを一般公開する義務が生じるわけではありません。非商用限定という追加制限は設けていません。

以前 MIT で配布された版への許諾は、この変更で取り消されません。現在の版は GPL-3.0-only であり、「またはそれ以降」という選択肢は含みません。[ライセンスの経緯](LICENSING.md)を確認してください。

第三者のフォント、画像、参照作品にはそれぞれの条件が適用されます。同梱 Sarasa の[フォントライセンス](fonts/OFL-Sarasa.txt)は独立しています。素材プレビュー画像は**アプリの GPLv3 によって許諾されるものではありません**。確認した作者投稿には一般的な外部再配布許可が見つかっていません。[画像の出典と状況](img/resources/ATTRIBUTION.md)を確認してください。プロジェクトのライセンスがこれらの作品に新たな再配布権を与えることはありません。
