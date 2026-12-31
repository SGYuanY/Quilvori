# Quilvori 仓库编码规则

本规则适用于仓库内的所有编码任务。项目约定与命令见 [CONTRIBUTING.md](CONTRIBUTING.md) 和 [package.json](package.json)。

## 1. 生成文件边界

严禁手工编辑以下 35 个生成产物。必须修改对应的源文件，运行 `npm run build:formats` 重新生成，并将源码与所有受影响的产物放在同一次提交中。源文件映射见 [scripts/build-formats.mjs](scripts/build-formats.mjs)，构建时会核对这份清单。

```text
js/formats.js
js/chat-presets.js
js/chat-preset-ui.js
js/model-providers.js
js/image-studio.js
js/story-rules.js
extensions/quilvori-story/rules.js
js/story-turn.js
js/story-kit.js
js/story-editor.js
js/work-restore.js
js/work-outcomes.js
js/world-sync.js
js/card-sync.js
js/sync-overview.js
js/restore-verification.js
js/entry-impact.js
js/work-page.js
js/record-edits.js
js/pair-review.js
js/persona-settings.js
js/dialogue-tests.js
js/personas.js
js/text-analysis.js
extensions/quilvori-story/text-analysis.js
js/authoring-preview.js
js/context-assembler.js
js/playtest.js
js/writing-references.js
js/linked-review.js
js/locales-ru-ko-th.js
js/studio.js
js/ui.js
js/views.js
extensions/quilvori-story/pack.js
```

以下四个经典脚本按构建清单中的顺序组装。各源文件必须能单独通过 `node --check`，入口 HTML 继续加载原路径。

| 手写源码 | 生成产物 | 组装约定 |
| --- | --- | --- |
| `src/locales/ru-ko-th/*.js` | `js/locales-ru-ko-th.js` | 用 `module.exports` 导出含 `phrases`、`templates` 的静态 JSON 对象。短语与模板的键不能重复，每项列全 `ru`、`ko`、`th`。 |
| `src/studio/*.js` | `js/studio.js` | 各工厂共享私有的 `studioSession`，由 `index.js` 安装事件和 `NIJANStudio`。 |
| `src/shell/*.js` | `js/ui.js` | 声明片段共用一个闭包，由 `settings.js` 导出 `TAUI`。 |
| `src/views/*.js` | `js/views.js` | 页面函数共用一个闭包，由 `backup-guide.js` 调用 `TALibraryDB.start` 注册视图。 |

多数生成产物来自 `src/`。`extensions/quilvori-story/pack.js` 使用 `js/store.js`、`js/prompt-presets.js`、`js/st-bundle.js`、`js/st-pack.js` 中的 `<st-pack>` 片段，以及完整的 `js/png.js`、`js/st-sync-merge.js`。修改这些输入后还需一并生成 `js/story-kit.js`。

共享剧情规则只改 `src/story/rules.ts`。剧情扩展包还读取 `extensions/quilvori-story/` 下的手写扩展文件和根目录 `LICENSE`，变更这些输入后也要重新生成。见 [scripts/build-story-kit.mjs](scripts/build-story-kit.mjs)。
绘卷工坊的生图协议、配置、草稿和提示词只在 `src/image/*.ts` 中维护，六语文案与面板在同目录的 `phrases.js`、`studio-panel.js` 和 `expression-panel.js` 中维护。生图配置独立使用 `nijan-image-model`。
若变更各页共享的脚本、加载顺序或带 `data-shared` 的样式，修改 `index.html` 的共享脚本块或样式链接，用同一构建命令同步其他入口页，并一并提交。

## 2. 数据与兼容性红线

- 不得重命名持久化存储键 `tavern-atelier.library.v1`、`nijan-ui`、`nijan-model`，也不得重命名 Windows 用户资料目录 `%APPDATA%\nijan`。
- 不得重命名兼容扩展字段 `realmweave_category`、`quilvori_source`、`quilvori_story`。导入再导出时必须保留未知的兼容扩展数据。
- 查找或比较角色、世界书、条目 ID 时，必须兼容数字 ID 和字符串 ID，包括 `0` 和 `"0"`。查找优先用 `TAStore.byId`，比较优先用 `TAStore.sameId`。

## 3. 国际化

新增面向用户的界面文案必须通过 `TAUI.t` 或 `TAI18n.t` 显示，并补齐 `zh`、`en`、`ja`、`ru`、`ko`、`th` 六种语言。普通短语使用中文原文作键，带变量的文案使用翻译模板。各语言的占位符名称、格式和数量必须完全一致。保留作者原文的 `data-no-translate` 边界。

## 4. 改动范围与交付

- 只改当前任务白名单内的文件和问题。禁止无关重构，不得删除、跳过或弱化已有测试。
- 每个行为修复必须补一个精准的回归测试，用最小样例复现原问题，并断言修复后可观察的结果。
- 完成后必须在仓库根目录分别运行 `npm run validate` 和 `npm run typecheck`。交付时逐条汇报真实执行结果和退出状态。失败或未运行的检查须注明原因。
