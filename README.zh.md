<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/branding/hero-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/branding/hero-light.svg">
    <img src="docs/branding/hero-light.svg" width="520" alt="Quilvori · 叙翎集">
  </picture>
</h1>

<p align="center"><strong>为 SillyTavern 写角色、搭世界，试试同一场戏能演出几种对白。</strong></p>

<p align="center">
  作品保存在本机，离线也能编辑、检查和导出。<br>
  想让 AI 帮忙改稿或绘图时，接入自己的模型 API 即可。换服务商时，作品留在原处。<br>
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
  <a href="#get-quilvori">下载</a> · <a href="#first-steps">快速开始</a> · <a href="#new-in-1165">更新亮点</a> · <a href="#studio-tools">核心能力</a> · <a href="#see-quilvori">界面实拍</a> · <a href="#read-more">深度文档</a> · <a href="#join-in">参与贡献</a>
</p>

<p align="center">
  <a href="README.md">English</a> · <strong>简体中文</strong> · <a href="README.ja.md">日本語</a> · <a href="README.ru.md">Русский</a> · <a href="README.ko.md">한국어</a> · <a href="README.th.md">ไทย</a>
</p>

[![叙翎集收藏室中的米拉、潮汐图册与继续上次创作入口](docs/screenshots/collection.png)](docs/screenshots/collection.png)

<a name="new-in-1165"></a>

## 更新亮点 · v1.16.5

- **对话预设工作台**支持直接编辑酒馆原生 JSON。按组开关规则，跨预设借用单个提示块，在发送透视里查看每一块的位置和占比。
- **AI 预设助手**可以从几句创作意图起草规则。逐条勾选想采纳的建议，收起到后台后也能回来继续看。
- **同卡 A/B 试聊**让同一角色带着两套预设回答同一个问题。备用开场白可以调序，也可以直接换成主开场白。
- **官方酒馆伴侣**支持成组切换规则，实聊时可用只读套话雷达。桌面版可以一键安装伴侣，也能导出文件另行导入。
- **长稿改写**可以单独重试失败批次，保留已完成的内容。聊天阅览器支持跨页搜索和书签定位。

[**查看完整更新日志与下载文件 →**](https://github.com/SGYuanY/Quilvori/releases/latest)

<a name="studio-tools"></a>

## 核心能力

| 创作环节 | 可以这样用 |
| --- | --- |
| **角色卡与世界书** | 给 PNG 或 JSON 角色卡关联世界书，输入一句对白，看看它会触发哪些条目。 |
| **流式世界书蓝图** | 按批起草条目，边生成边看进度，也能切到另一份作品继续写。 |
| **对话预设与 AI 助手** | 从母版起步，组合规则积木，或让助手提出改法。私密笔记可以设为仅本地保留。 |
| **AI 绘卷工坊** | 制作角色立绘与封面，批量准备 28 种标准表情或自定义贴纸。 |
| **动态状态栏与 A/B 试聊** | 给场景配上状态栏，固定角色和对话起点，对照两版回复。 |
| **模型接入** | 从 30 多种文本服务商预设中选择，或连接本地端点。生图模型单独配置。 |
| **酒馆同步** | 桌面端直连比对再写入，也能导出伴侣整合包或标准 JSON。 |
| **本地存储与备份** | 对照快照、撤销改动，在临时资料库中演练恢复，确认备份可用。 |

<a name="see-quilvori"></a>

## 界面实拍

点击图片查看原图。以下均为英文实机界面，使用虚构作品。收藏室、聊天阅览和对话预设相关图片取自 v1.16.5，其余工具图保留自 v1.16.0。

<table>
  <tr>
    <td width="50%" align="center">
      <a href="docs/screenshots/chat-presets.png"><img src="docs/screenshots/chat-presets.png" alt="规则分组与注入深度"></a>
      <br><strong>规则分组与注入深度</strong></td>
    <td width="50%" align="center">
      <a href="docs/screenshots/preset-ai-assistant.png"><img src="docs/screenshots/preset-ai-assistant.png" alt="等待逐项采纳的提案"></a>
      <br><strong>等待逐项采纳的提案</strong></td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <a href="docs/screenshots/world-blueprint.png"><img src="docs/screenshots/world-blueprint.png" alt="Quilvori v1.16.0 非模态流式蓝图工作台，展示四步流程、AI 精写与原文直插混排、单条选模型与实时进度"></a>
      <br><strong>非模态流式蓝图工作台</strong></td>
    <td width="50%" align="center">
      <a href="docs/screenshots/ai-studio.png"><img src="docs/screenshots/ai-studio.png" alt="Quilvori v1.16.0 AI 创作工作台，展示创作会话记录、按次选模型、单次最大输出状态、参考卡书 Token 汇总与蓝图入口"></a>
      <br><strong>AI 创作工作台与分批写作</strong></td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <a href="docs/screenshots/noir-collection.png"><img src="docs/screenshots/noir-collection.png" alt="Quilvori v1.16.5 极夜黑曜纯黑高定主题预设下的收藏室画廊"></a>
      <br><strong>极夜黑曜主题预设</strong></td>
    <td width="50%" align="center">
      <a href="docs/screenshots/image-studio.png"><img src="docs/screenshots/image-studio.png" alt="AI 绘卷工坊，展示视觉反推工具、提示词来源、参考图与本机草稿画廊"></a>
      <br><strong>AI 绘卷工坊（立绘、封面与壁纸）</strong></td>
  </tr>
</table>

<details>
<summary>展开更多工具与编辑器</summary>

<table>
  <tr>
    <td width="50%" align="center">
      <a href="docs/screenshots/first-card-wizard.png"><img src="docs/screenshots/first-card-wizard.png" alt="我的第一张角色卡引导向导，展示 6 步流程、四态交付进度条、单轮请求预算与可编辑开场/地点稿段"></a>
      <br><strong>我的第一张角色卡向导</strong></td>
    <td width="50%" align="center">
      <a href="docs/screenshots/world-book.png"><img src="docs/screenshots/world-book.png" alt="世界书工作台，展示书封徽章、胶囊操作栏、条目目录与剧情条件编辑区"></a>
      <br><strong>世界书工作台</strong></td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <a href="docs/screenshots/character-editor.png"><img src="docs/screenshots/character-editor.png" alt="角色卡编辑器，展示立绘展台、精简创作工具栏与分栏表单"></a>
      <br><strong>角色卡编辑器</strong></td>
    <td width="50%" align="center">
      <a href="docs/screenshots/expression-workshop.png"><img src="docs/screenshots/expression-workshop.png" alt="AI 批量表情包与 Q 版贴纸工坊，展示 NovelAI 精准参考与同名冲突处理"></a>
      <br><strong>AI 批量表情包与 Q 版贴纸</strong></td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <a href="docs/screenshots/theme-workshop.png"><img src="docs/screenshots/theme-workshop.png" alt="主题工坊三区工作室，展示配色卡片、透明度调色与实时壁纸聊天气泡预览"></a>
      <br><strong>主题工坊</strong></td>
    <td width="50%" align="center">
      <a href="docs/screenshots/player-personas.png"><img src="docs/screenshots/player-personas.png" alt="玩家人设页面，展示档案选择栏、主卡预览与绑定世界书"></a>
      <br><strong>玩家人设管理</strong></td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <a href="docs/screenshots/context-assembler.png"><img src="docs/screenshots/context-assembler.png" alt="离线上下文预览，展示 SillyTavern 真实注入顺序与多分类 Token 占比条"></a>
      <br><strong>离线上下文预览</strong></td>
    <td width="50%" align="center">
      <a href="docs/screenshots/chat-reader.png"><img src="docs/screenshots/chat-reader.png" alt="聊天阅览与跨页书签"></a>
      <br><strong>聊天阅览与跨页书签</strong></td>
  </tr>
</table>

</details>

<a name="get-quilvori"></a>

## 下载

| 平台 | 下载文件 | 第一次打开 |
| --- | --- | --- |
| Windows x64 | [Portable `.exe`](https://github.com/SGYuanY/Quilvori/releases/latest) | 双击便携版程序。 |
| macOS · Apple silicon | [`arm64.dmg`](https://github.com/SGYuanY/Quilvori/releases/latest) | 将 Quilvori 拖入「应用程序」，再从那里打开。 |
| macOS · Intel | [`x64.dmg`](https://github.com/SGYuanY/Quilvori/releases/latest) | 将 Quilvori 拖入「应用程序」，再从那里打开。 |
| Web | [`web.zip`](https://github.com/SGYuanY/Quilvori/releases/latest) | 解压后，在含有 `index.html` 的目录启动本地服务。 |

请用随包的 `.sha256` 文件核对下载内容。Mac 首次打开如需确认，请参阅 [Apple 官方指引](https://support.apple.com/zh-cn/102445)。

<a name="first-steps"></a>

## 快速开始

**先离线试写一场戏。** 保存[「雾港的大副」示例卡](examples/harbor-letter.json)，点击「导入角色卡」，改一句开场白，再导出副本。全程无需 API 密钥。

**使用网页版。** 在解压目录中用 Python 3 启动本地服务。

```bash
python3 -m http.server 8765 --bind 127.0.0.1
```

Windows 可将 `python3` 换成 `py`。打开[本地工作台](http://127.0.0.1:8765/)，使用期间保持服务运行。下次用相同的浏览器配置、地址和端口返回原资料库。

### 从源码运行

准备 Git、Node.js 22.12 或更高版本和 npm，再运行以下命令启动桌面版。

```bash
git clone https://github.com/SGYuanY/Quilvori.git
cd Quilvori
npm ci
npm start
```

Windows 安装依赖后也可双击 [Start-Quilvori.cmd](Start-Quilvori.cmd) 启动。

<a name="read-more"></a>

## 深度文档

| 手册 | 内容 |
| --- | --- |
| [使用手册](docs/zh/user-guide.md) | 从写第一张卡到管理预设、联合审稿和试聊。 |
| [酒馆同步](docs/zh/sillytavern-sync.md) | 选择格式、安装伴侣、核对文件并处理冲突。 |
| [存储与备份](docs/zh/storage-and-backups.md) | 演练恢复、找回单件作品、换机迁移。 |
| [常见问题](docs/zh/troubleshooting.md) | 排查设置、恢复工作和运行测试。 |
| [雾港的大副](examples/harbor-letter.json) | 可直接导入的中文 V2 JSON 示例卡。 |
| [贡献指南](CONTRIBUTING.md) | 开发环境、翻译规范与素材署名。 |

<a name="join-in"></a>

## 参与贡献

提交改动前请先读[贡献指南](CONTRIBUTING.md)。安装依赖后，在仓库根目录分别运行两项检查。

```bash
npm run validate
npm run typecheck
```

## 许可证

Quilvori 采用 **GNU 通用公共许可证第 3 版，仅此版本**，SPDX 标识为 **GPL-3.0-only**。请阅读完整 [LICENSE](LICENSE)、范围与历史说明 [LICENSING.md](LICENSING.md)，以及版权和第三方声明 [NOTICE](NOTICE)。

允许使用、修改、分发，也允许商业使用。分发受该许可证覆盖的修改版本时，相关衍生作品必须继续采用 GPLv3，保留必要声明，并按许可证要求提供对应源码（Corresponding Source）。只在私下修改、使用，不会因此产生必须向公众发布源码的一般义务；本项目没有附加“禁止商用”限制。

先前以 MIT 许可证分发的版本，其已授予权利不会因这次变更被撤销。当前版本采用 GPL-3.0-only，不包含“或更新版本”选项，详见[许可历史](LICENSING.md)。

第三方字体、图片与资源作品仍受各自条款约束。随附更纱黑体的[字体许可证](fonts/OFL-Sarasa.txt)保持独立。资源预览图**不按本项目的 GPLv3 许可证授权**；已检查的原作者帖子中未找到通用的外部转载许可。逐项署名、原帖与状态见[资源预览署名说明](img/resources/ATTRIBUTION.md)。项目许可证不会额外授予这些作品的转载权。
