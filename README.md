<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/branding/hero-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/branding/hero-light.svg">
    <img src="docs/branding/hero-light.svg" width="520" alt="Quilvori · 叙翎集">
  </picture>
</h1>

<p align="center"><strong>Write SillyTavern characters, build their worlds and test how they speak.</strong></p>

<p align="center">
  Keep your library on your device. Edit, check and export offline.<br>
  For AI writing or illustration, connect a model API of your choice. Switch providers without moving your work.<br>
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
  <a href="#get-quilvori">Download</a> · <a href="#first-steps">Quick start</a> · <a href="#new-in-1165">What’s new</a> · <a href="#studio-tools">Features</a> · <a href="#see-quilvori">Screenshots</a> · <a href="#read-more">Guides</a> · <a href="#join-in">Contribute</a>
</p>

<p align="center">
  <strong>English</strong> · <a href="README.zh.md">简体中文</a> · <a href="README.ja.md">日本語</a> · <a href="README.ru.md">Русский</a> · <a href="README.ko.md">한국어</a> · <a href="README.th.md">ไทย</a>
</p>

[![Mira Vale and the Tide Atlas in the Quilvori collection, with a shortcut back to the last draft](docs/screenshots/collection.png)](docs/screenshots/collection.png)

<a name="new-in-1165"></a>

## What’s new · v1.16.5

- **Chat Presets** brings native SillyTavern JSON into the editor. Switch rule groups, borrow a block from another preset and inspect what goes into a reply.
- **Preset assistant** turns a short brief into rules you can review one at a time. Minimize a task and come back to its proposal without losing your place.
- **A/B playtests** run the same character with two saved setups. Reorder alternate greetings, or swap one into the opening line before you test.
- **Quilvori Companion** adds grouped switches and a read-only cliché radar in SillyTavern. Install it from the desktop app or transfer a preset as a file.
- **Long projects** can resume a failed batch without redoing completed work. The chat reader keeps your bookmarks and searches across pages.

[**Full release notes and downloads →**](https://github.com/SGYuanY/Quilvori/releases/latest)

<a name="studio-tools"></a>

## Features

| Workspace | Try this |
| --- | --- |
| **Characters & world books** | Link a PNG or JSON card to a book. Test which entries a line of dialogue triggers. |
| **World Blueprint** | Draft entries in batches, watch them stream in and edit a different work while the blueprint runs. |
| **Presets & writing** | Start from a template, combine rule blocks or ask the assistant for a revision. Keep selected notes local. |
| **Image Studio** | Make portraits and covers, then prepare the 28 standard expressions or a custom sticker pack. |
| **Dialogue** | Build a dynamic status bar and compare two replies against the same scene and character. |
| **Models** | Choose from 30+ text provider presets or a local endpoint. Image generation has separate settings. |
| **SillyTavern** | Compare changes before a desktop sync, send a bundle to the Companion or export standard JSON. |
| **Local storage** | Review snapshots, undo edits and rehearse a backup restore in a temporary library. |

<a name="see-quilvori"></a>

## Screenshots

Open any image at full size. The English UI shows fictional works. The collection, chat reader and preset views show v1.16.5, with the other tools shown in v1.16.0.

<table>
  <tr>
    <td width="50%" align="center">
      <a href="docs/screenshots/chat-presets.png"><img src="docs/screenshots/chat-presets.png" alt="Rule groups and injection depth"></a>
      <br><strong>Rule groups and injection depth</strong></td>
    <td width="50%" align="center">
      <a href="docs/screenshots/preset-ai-assistant.png"><img src="docs/screenshots/preset-ai-assistant.png" alt="A proposal ready for review"></a>
      <br><strong>A proposal ready for review</strong></td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <a href="docs/screenshots/world-blueprint.png"><img src="docs/screenshots/world-blueprint.png" alt="Non-modal streaming World Blueprint workspace in Quilvori v1.16.0 with four-step pipeline, mixed AI and verbatim sources, per-entry model controls, and live progress"></a>
      <br><strong>Non-modal World Blueprint workspace</strong></td>
    <td width="50%" align="center">
      <a href="docs/screenshots/ai-studio.png"><img src="docs/screenshots/ai-studio.png" alt="AI Studio in Quilvori v1.16.0 with creation session history, per-request model picker, max-output status, reference token summary, and World Blueprint entry"></a>
      <br><strong>AI Studio &amp; batch drafting</strong></td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <a href="docs/screenshots/noir-collection.png"><img src="docs/screenshots/noir-collection.png" alt="Quilvori Collection gallery using the Obsidian Noir pure-black theme preset with organic embossed backplate (v1.16.5)"></a>
      <br><strong>Obsidian Noir theme preset</strong></td>
    <td width="50%" align="center">
      <a href="docs/screenshots/image-studio.png"><img src="docs/screenshots/image-studio.png" alt="AI Image Studio generating character portraits with vision tools, prompt sources, reference images, and local draft gallery"></a>
      <br><strong>AI Image Studio (portraits, covers &amp; wallpapers)</strong></td>
  </tr>
</table>

<details>
<summary>More tools and editors</summary>

<table>
  <tr>
    <td width="50%" align="center">
      <a href="docs/screenshots/first-card-wizard.png"><img src="docs/screenshots/first-card-wizard.png" alt="My First Character Card guided wizard with six steps, four-stage delivery progress, per-request budget, and editable draft passages"></a>
      <br><strong>My First Character Card wizard</strong></td>
    <td width="50%" align="center">
      <a href="docs/screenshots/world-book.png"><img src="docs/screenshots/world-book.png" alt="World book workbench with illustrated cover medallion, action capsule, entry directory, and story-condition editor"></a>
      <br><strong>World book workbench</strong></td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <a href="docs/screenshots/character-editor.png"><img src="docs/screenshots/character-editor.png" alt="Character card editor with portrait showcase, streamlined writing tools, and structured card fields"></a>
      <br><strong>Character card editor</strong></td>
    <td width="50%" align="center">
      <a href="docs/screenshots/expression-workshop.png"><img src="docs/screenshots/expression-workshop.png" alt="AI Batch Expressions and Chibi Stickers workshop with NovelAI Precise Reference and conflict controls"></a>
      <br><strong>AI Batch Expressions &amp; Chibi Stickers</strong></td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <a href="docs/screenshots/theme-workshop.png"><img src="docs/screenshots/theme-workshop.png" alt="Theme workshop three-zone studio with palette cards, color controls, and live wallpaper chat preview"></a>
      <br><strong>Theme workshop</strong></td>
    <td width="50%" align="center">
      <a href="docs/screenshots/player-personas.png"><img src="docs/screenshots/player-personas.png" alt="Player personas manager with profile selector, persona spotlight card, and linked world book"></a>
      <br><strong>Player personas</strong></td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <a href="docs/screenshots/context-assembler.png"><img src="docs/screenshots/context-assembler.png" alt="Offline Context Assembler showing SillyTavern injection order and multi-category token share bar"></a>
      <br><strong>Offline Context Assembler</strong></td>
    <td width="50%" align="center">
      <a href="docs/screenshots/chat-reader.png"><img src="docs/screenshots/chat-reader.png" alt="Chat reader and bookmarks"></a>
      <br><strong>Chat reader and bookmarks</strong></td>
  </tr>
</table>

</details>

<a name="get-quilvori"></a>

## Download

| Platform | Download | First launch |
| --- | --- | --- |
| Windows x64 | [Portable `.exe`](https://github.com/SGYuanY/Quilvori/releases/latest) | Double-click the portable executable. |
| macOS · Apple silicon | [`arm64.dmg`](https://github.com/SGYuanY/Quilvori/releases/latest) | Drag Quilvori to Applications and open it there. |
| macOS · Intel | [`x64.dmg`](https://github.com/SGYuanY/Quilvori/releases/latest) | Drag Quilvori to Applications and open it there. |
| Web | [`web.zip`](https://github.com/SGYuanY/Quilvori/releases/latest) | Extract the ZIP and serve the folder containing `index.html`. |

Check your download against the matching `.sha256` file. On a Mac, follow [Apple’s guidance](https://support.apple.com/en-us/102445) if the first launch needs approval.

<a name="first-steps"></a>

## Quick start

**Try one scene offline.** Save [Harbor Letter](examples/harbor-letter.json), a Chinese sample card. Choose **Import card**, change the first greeting and export a new copy. No API key is needed.

**Use the Web edition.** From the extracted folder, run a local server with Python 3.

```bash
python3 -m http.server 8765 --bind 127.0.0.1
```

On Windows, use `py` in place of `python3`. Open [the local app](http://127.0.0.1:8765/) and keep the server running. Use the same browser profile, host and port to return to this library.

### Run from source

Install Git, Node.js 22.12+ and npm, then run the desktop app.

```bash
git clone https://github.com/SGYuanY/Quilvori.git
cd Quilvori
npm ci
npm start
```

On Windows, [Start-Quilvori.cmd](Start-Quilvori.cmd) also launches the app after `npm ci`.

<a name="read-more"></a>

## Guides

| Guide | What you’ll find |
| --- | --- |
| [User guide](docs/user-guide.md) | Build a card, try a preset or review a draft. |
| [SillyTavern sync](docs/sillytavern-sync.md) | Choose a format, install the Companion and compare files. |
| [Storage and backups](docs/storage-and-backups.md) | Rehearse a restore, resolve conflicts and move to another device. |
| [Troubleshooting](docs/troubleshooting.md) | Check settings, recover work and run the tests. |
| [Harbor Letter](examples/harbor-letter.json) | Sample character card in Chinese, V2 JSON. |
| [Contributing](CONTRIBUTING.md) | Development setup, translations and attribution. |

<a name="join-in"></a>

## Contribute

Read the [contribution guide](CONTRIBUTING.md) before opening a pull request. From a source checkout with dependencies installed, run both checks.

```bash
npm run validate
npm run typecheck
```

## License

Quilvori is licensed under the **GNU General Public License, version 3 only** — SPDX identifier **GPL-3.0-only**. Read the complete [LICENSE](LICENSE), the scope and history in [LICENSING.md](LICENSING.md), and the attribution and third-party notices in [NOTICE](NOTICE).

You may use, modify, and redistribute the application, including commercially. When you distribute covered modified versions, the covered derivative work must remain under GPLv3; retain the required notices and provide the Corresponding Source as required by the license. Private modifications do not create a general obligation to post source code publicly. No additional noncommercial restriction is imposed.

Earlier revisions distributed under MIT retain their original grants; this license change does not revoke those rights. The current release uses GPL-3.0-only, not an “or later” option. See [licensing history](LICENSING.md) for the distinction.

Third-party fonts, artwork, and referenced resource works keep their own terms. Bundled Sarasa fonts have a separate [font license](fonts/OFL-Sarasa.txt). Resource preview images are **not licensed under the application's GPLv3 license**, and no general external redistribution license was found in the reviewed author posts. See [resource preview attribution](img/resources/ATTRIBUTION.md) for creator credits, original posts, and recorded status. The project license does not grant additional rights to redistribute those works.
