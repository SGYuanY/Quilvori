<p align="center"><img src="img/quilvori.png" width="148" height="148" alt="Quilvori · 叙翎集"></p>

# Quilvori · 叙翎集

A local collection room and writing workspace for SillyTavern characters and worlds.

**English** · [中文](README.zh.md) · [日本語](README.ja.md) · [Русский](README.ru.md) · [한국어](README.ko.md) · [ไทย](README.th.md)

Quilvori prepares material for SillyTavern. Edit character cards and world books, work with a model you configure, and export the results to SillyTavern. Manual editing, importing, local checks, and backups work independently; AI features require a separate model service.

## Quilvori 1.3.0

A full visual refresh built around the **Editorial Gallery** layout, a refreshed brand identity, offline Chinese literary display typography, and fluid shimmer micro-interactions:

- **New emblem, animated artistic wordmark, and boot ceremony.** Introduces the redesigned Quilvori star-feather emblem, dynamic bilingual artistic wordmark (`叙翎集 · Quilvori`), and the **Star-Feather Opening** startup ceremony with one-click skip (`Esc`) and full replay/toggle controls in **Settings → Appearance & language**.
- **Offline Chinese display typography (`ZCOOL XiaoWei`).** Bundles the full-charset SIL OFL 1.1 `ZCOOL XiaoWei` typeface for Chinese page titles, sidebar navigation, book covers, and section headings, paired with `Yellowtail` English script subtitles and `Sarasa UI SC` body text (including an upstream `unicode-range` guard for `回` / `U+56DE`).
- **Editorial Gallery workspace redesign.** Rebuilds **World Books** with a 3D cover medallion hero bar, primary board and editor immediately above the fold, glass fold cards, and a two-column auxiliary dock below; upgrades **Character Cards** with a sticky left portrait poster showcase and an aligned pill world-book selector; compacts **Player Personas** into a single-line archive header, spotlight card, full-height sticky shelf, and framed AI rewrite card; upgrades **Theme Workshop** into a three-zone studio with four-dot palette cards, two-column metadata, and a sticky locked live chat preview; and refines **AI Studio**, **Prompts**, **Relationship Graph**, **Consistency**, **Assets**, and grouped-card **Settings**.
- **Aurora-Glass toasts, capsule buttons, and Stardust Feather motion.** Introduces four-tier capsule buttons with floating action islands, semantic Aurora-Glass toast notifications, custom sleek `<textarea>` scrollbars and resizers, strict anti-wrap topbar guardrails, and the refined **Stardust Feather** cursor halo and click-spark feedback (which automatically fades out over editable inputs and honors **Motion intensity** and `prefers-reduced-motion`).

[Download the latest release for Windows, Apple Silicon Mac, Intel Mac or the web](https://github.com/SGYuanY/Quilvori/releases/latest)

## Quilvori 1.2.0

Connect directly to the native Google Gemini API, inspect the full assembled prompt offline, and playtest your character and world book without leaving the workbench:

- **Native Google Gemini API and provider presets.** **Settings → Model connection** adds a native **Gemini (native Google API)** protocol using `x-goog-api-key` header authentication, automatic official context-window detection, streamed thinking summaries, and clear safety or truncation reporting. Five one-click provider presets (**OpenAI**, **Google Gemini**, **DeepSeek**, **OpenRouter**, and **Ollama**) fill the endpoint and recommended protocol without clearing saved encrypted keys.
- **Offline Context Assembler.** **AI Studio → Context Assembler** previews the exact SillyTavern injection order and estimated token breakdown across prompt presets, character card fields, player persona, constant and triggered world-book entries, outlets, and sample dialogue (including card greetings or saved dialogue cases). Includes a six-category token share bar, context-window warning, and one-click copy while staying strictly read-only.
- **In-workbench Playtest sandbox.** **AI Studio → Playtest** runs live streaming multi-turn test chats through your connected model using the same context assembler (supporting main and alternate greetings, collapsible thinking summaries, background completion when switching tabs, and stop/regenerate/edit/restart). The live Turn Inspector displays token usage, world-book trigger status, and clickable `quilvori-story` branch actions. Playtest sessions stay in tab-only cache without touching your library or saved chats; save any turn as a replayable world-book dialogue test case, or jump directly to targeted revision for the card, book, or specific entry.

## Quilvori 1.1.2

This patch fixes edge cases across AI drafting, reviews, model transport, and desktop dialogs, and makes typing and large world-book workflows more responsive:

- **More accurate draft revisions and numeric IDs.** Refining a generated draft now keeps that draft's own reference card and world book instead of picking up edit-mode selections, and applies the reference budget to large books. Numeric IDs such as `0`, `1`, and `2` work consistently across AI edits, review citations, world-book editing, and local consistency checks, and review reports no longer rewrite ordinary numbers in prose. Edit mode disables duplicate revision submits while a request is running.
- **More resilient model connections and streaming.** Model listing checks for `http://` or `https://` endpoints before sending a request. Streaming ignores empty SSE keep-alive frames, reports translated errors for malformed JSON frames, and waits briefly after a final chat choice so trailing token usage is preserved. Failed profile or setting writes report the error and restore the displayed values.
- **Tighter desktop and view boundaries.** Desktop folder imports enforce a 32 MiB per-file limit, theme and bundle pickers stay bound to the active main window, chat backgrounds accept only verified local images, and relationship-graph drags clean up cleanly on pointer cancel or window blur.
- **Smoother editing.** Typing or dragging sliders in Settings no longer redraws the background stage on every input while still preserving the saved revision when closing unchanged. AI Studio world-book search no longer duplicates full entry text into DOM attributes, session draft saves are debounced and flushed before actions, and HTML memory preview updates are debounced.

## Quilvori 1.1.1

Settings can recover saved model connections when their local revision record is missing. If two revisions disagree, choose **Recover saved connections** to review the profile count before confirming. Your profiles keep their existing API keys. Closing Settings after viewing a connection also keeps its revision, so another open window can continue editing.

## Quilvori 1.1.0

In **AI Studio → Create**, open **Writing references** under your brief and drop in TXT or JSON files. Preview the encoding, save the files, and choose the exact passages for this request. **Select for my brief** matches locally. Give each source a purpose such as established facts or style. A draft keeps the text it received, even when a file changes. **Check draft against references** compares a generated card with those passages and links a quoted finding to a targeted revision.

The check reopens with the draft and travels in its full backup. If another window revises the same draft while you are picking passages, you can compare the saved selection with your pending choices before sending.

In the world-book editor, compare an entry with its earlier text or a saved snapshot. Check the passages in the associated cards, keep an intentional exception, or send selected passages for semantic review. Changing which cards participate preserves your choices for individual passages. Each proposed change includes quotations. Accepted edits support snapshots and undo.

On desktop, **Backup → Local restore points** lets you choose a separate folder. After edits settle, Quilvori rehearses the backup and keeps up to five verified copies. The startup recovery screen can read these copies if the active library goes missing. Full local backups contain imported writing references and the excerpts saved with drafts.

## Major release · 1.0.0

Give Iris a sealed letter and she learns the captain survived. Burn it and the secret stays closed on that branch. In **World books**, you can author both choices, rehearse them, and export the companion extension to play the scene in SillyTavern.

- **Review a Tavern turn.** Compare the original reply with a replay, see which entries activated and where their text was confirmed in the model request, and save the recorded scene as a dialogue test.
- **Recover a deleted work.** The local recycle bin keeps cards, books, images and their library links across restarts. Preview the links before restoring. If a newer edit conflicts, both the current draft and the recovery record stay available.
- **Keep each edition’s credit.** Cards and books with matching text can be collected separately by author or original post. The refreshed Collection displays their own artwork.

The Windows portable app now uses a separate temporary folder for each launch. Choose Windows, macOS or Web on the release page.

The 1.0.1 patch keeps verified suggestions from a paired review when another suggestion has a bad citation or conflicts with an edit. The preview lists the excluded suggestions. [Download Quilvori 1.0.1](https://github.com/SGYuanY/Quilvori/releases/tag/v1.0.1)

## See the workbench

Iris Vale and the Alderwick Coast library are fictional. The turn comparison shows two replies from a local test model, recorded in an isolated SillyTavern chat.

<a href="docs/screenshots/collection.png"><img src="docs/screenshots/collection.png" alt="Collection gallery with the original covers for Iris Vale and Alderwick Coast"></a>

<table>
  <tr>
    <td width="50%"><a href="docs/screenshots/story-conditions.png"><img src="docs/screenshots/story-conditions.png" alt="A player hands over the letter and unlocks the captain’s whereabouts in Iris Vale’s branch rehearsal"></a></td>
    <td width="50%"><a href="docs/screenshots/recycle-bin.png"><img src="docs/screenshots/recycle-bin.png" alt="Local recycle bin showing the portrait, expressions, world book and Quick Replies linked to Iris Vale"></a></td>
  </tr>
  <tr>
    <td align="center">Rehearsing a story condition</td>
    <td align="center">Restoring a character and her links</td>
  </tr>
</table>

<details>
<summary>See turn replay, work pages, editors and version history</summary>

<a href="docs/screenshots/turn-replay.png"><img src="docs/screenshots/turn-replay.png" alt="Original and replayed replies with the same world-book passage confirmed in both requests"></a>

Comparing two recorded Tavern turns

<table>
  <tr>
    <td width="50%"><a href="docs/screenshots/character-work-page.png"><img src="docs/screenshots/character-work-page.png" alt="Iris Vale with her embedded world book, expression pack, Quick Replies and related draft"></a></td>
    <td width="50%"><a href="docs/screenshots/shared-world-book.png"><img src="docs/screenshots/shared-world-book.png" alt="Alderwick Coast with the three characters that use it"></a></td>
  </tr>
  <tr>
    <td align="center">Character work page</td>
    <td align="center">Shared world book</td>
  </tr>
  <tr>
    <td width="50%"><a href="docs/screenshots/snapshot-comparison.png"><img src="docs/screenshots/snapshot-comparison.png" alt="The snapshot and current descriptions of Iris Vale in version history"></a></td>
    <td width="50%"><a href="docs/screenshots/review-unsaved-edits.png"><img src="docs/screenshots/review-unsaved-edits.png" alt="Saved and unsaved descriptions of Iris Vale in the field comparison dialog"></a></td>
  </tr>
  <tr>
    <td align="center">Snapshot comparison</td>
    <td align="center">Reviewing edits from two tabs</td>
  </tr>
  <tr>
    <td width="50%"><a href="docs/screenshots/character-editor.png"><img src="docs/screenshots/character-editor.png" alt="Character editor showing Iris Vale and her live card preview"></a></td>
    <td width="50%"><a href="docs/screenshots/world-book-trigger.png"><img src="docs/screenshots/world-book-trigger.png" alt="World-book trigger test showing the entries matched by a sample conversation"></a></td>
  </tr>
  <tr>
    <td align="center">Character editor</td>
    <td align="center">World-book trigger preview</td>
  </tr>
</table>

</details>

## What you can do

- Browse your collection as a portrait and book-cover gallery, with a distinct color palette for each workspace.
- Discover public-source cards, world books, and wallpapers with creator credit and links to the original posts.
- Edit descriptions, personality, scenarios, greetings, example dialogue, and role instructions with a live preview.
- Move mixed character notes into appropriate fields while retaining the original wording and existing destination content.
- Name untitled world entries, classify them, and suggest precise primary keywords without rewriting their bodies.
- Ask AI to edit selected fields, entries, or a text selection; compare the result before applying it, with undo support.
- Adopt ideas, discuss choices, and continue revising the current draft instead of starting over.
- Review facts, characterization, and timelines with source quotations and readable addresses.
- Work with prompts, regex, quick replies, relationship graphs, timelines, and HTML memory.

## Collection gallery and page colors

Open a cover to view its work page. It lists the embedded book, linked expressions, Quick Replies, pending AI drafts, snapshots and the last file check. Open a world book to see the character cards that use it. **Back to collection** restores the filter, page and scroll position. In the character editor, the Main prompt and Post-history instructions fields are named alongside their SillyTavern counterparts.

Use the pin beside a cover’s title to keep a card or world book at the front of the shelf. Unpinning restores its usual position. Pins travel with library backups and stay local when you export to SillyTavern.

The **Collection** home page displays large character portraits and decorative world-book covers, with search, type filters, original-text previews, and quiet **Write a character card** / **Write a world book** actions. Missing portraits use a title cover; the gallery does not generate replacement artwork or change the stored character image.

Pages share typography and controls but use different muted palettes: mist purple for the collection, blue-violet for AI creation, rose gray for characters, sage for world books, champagne for writing tools, slate blue for structural tools, warm brown for reading, plum for narrative planning, smoky pink for assets and resources, and graphite for utilities. The collection adds bookplate scrollwork, corner ornaments, and a colophon seal.

In **Settings → Appearance & language**, use **Use colors by workspace** to follow these palettes, or adjust the colors for a custom theme. Saved custom colors remain available. Sarasa UI fonts, a quill cursor, text size, spacing, and reduced-motion support complete the shared interface.

Fresh profiles start in **English**. A saved, supported language choice is preserved when you update. Chinese, English, Japanese, Russian, Korean, and Thai are available; switching the interface language never translates your authored cards, world books, or source attribution.

### SillyTavern themes

Open **Theme workshop** to import a JSON file or paste a Discord post or attachment link. The catalog credits Selenis for *Lavender Blossoms*, Dascard for *Inkflow Radiance (PC)* and GrizzyBurr for *Solarized Light*. Use the original post to obtain the preset if a local copy is unavailable. The preview uses sample messages. Edit colors and opacity, select a local wallpaper, then save a copy or export native ST JSON. The file retains its source CSS and attribution.

In the desktop workshop, enter your SillyTavern installation, data folder or user directory and connect. Choose the intended profile if several are listed. You can read and switch its existing themes, or install an edited copy. Refresh an open SillyTavern tab to see the change. Original custom CSS is opt-in when applying to ST. Wallpapers and the optional Info Board are separate resources.

## Quick start

Download the repository, or clone it:

```bash
git clone https://github.com/SGYuanY/Quilvori.git
cd Quilvori
```

### Web app

Requires Python 3 and a modern browser. The web app needs no npm dependencies or build step.

```bash
python3 -m http.server 8765 --bind 127.0.0.1
```

On Windows, you can use:

```powershell
py -m http.server 8765 --bind 127.0.0.1
```

Open [http://127.0.0.1:8765/](http://127.0.0.1:8765/) and keep the server running. You may use another port if needed, but each port has a separate browser library.

Opening `index.html` directly also works in browsers that allow the required file-page storage and API requests. Use the local HTTP server if those features are restricted. Export a full backup before leaving a session that cannot save.

### Desktop app

Starting with 0.2, the Windows x64 download is a single portable `.exe`. Double-click it to launch. On macOS, choose the `arm64` disk image for Apple silicon or `x64` for Intel. Open the `.dmg`, drag **Quilvori** into **Applications** and launch it from there. Both editions include Electron. [Download a published version](https://github.com/SGYuanY/Quilvori/releases)

Each desktop download has a matching `.sha256` file. Builds without a publisher certificate use an ad-hoc signature on macOS and may need first-launch approval. [Apple’s guidance for downloads](https://support.apple.com/en-us/102445)

#### Run the desktop app from source

From the repository root, use Node.js 22.12 or newer and npm.

```bash
npm ci
npm start
```

On Windows, after installing dependencies, you can also double-click [Start-Quilvori.cmd](Start-Quilvori.cmd). It locates the project relative to itself, so it also works when invoked from another working directory. It closes the console after the Electron process is successfully spawned and keeps errors visible when startup fails.

`npm start` uses [scripts/start.mjs](scripts/start.mjs) and stays attached to the terminal; Ctrl+C stops that launched process. Both entry points require Node.js 22.12 or newer and the project's installed Electron. Missing dependencies produce a clear `npm ci` remedy; the launcher does not download packages automatically or fall back to a global Electron. Repeated launches restore the existing desktop window.

Electron opens the same interface and can read cards and books from folders you select.

## Your first session

1. A fresh library loads the Tingyu House demo. Try editing, checking, and exporting; the unnamed traveler is an intentionally incomplete draft.
2. Import character-card JSON/PNG or world-book JSON from the sidebar, or drop files onto the relevant page.
3. Use **Organize fields** on a character or **Organize entries with AI** on a world book to sort existing material.
4. For rewriting, open **AI creation → Edit existing**, select a precise scope, and describe the change.
5. Review suggestions, apply what you want, export to SillyTavern, and keep a full-library backup.

Loading the demo and clearing the library require confirmation. Loading the demo replaces the current library, so back up your own work first.

## Connect an AI model

Open **Settings → Model connection**:

1. Enter your provider's API base URL, such as `https://api.openai.com/v1`, rather than a complete request endpoint.
2. Enter your API key, choose a protocol, and connect.
3. Select a model from the provider list or enter a model ID. The settings display the context window and reasoning levels when the provider supplies them. You can enter a known context length manually.
4. Save separate named profiles for writing and review. Switch profiles in the AI creation workspace.
5. Optionally select reasoning effort. The default sends no extra reasoning parameter; supported levels depend on the service and model.

Both OpenAI-compatible **Responses** and **Chat Completions** are supported. Automatic mode tries Responses first and switches when the endpoint is unsupported. Choose Chat Completions explicitly for services that only support it. Authentication failures and invalid responses are reported as errors.

Higher reasoning effort usually takes longer. If a level is unsupported, select the model default or a supported level. Availability, output quality, and fees depend on your model provider.

Each model profile has an idle timeout of 1–60 minutes, with a default of 5 minutes. Each incoming chunk starts a new interval. The task record distinguishes waiting for the first data from a stream that has stalled.

Manual work can stay offline. When you request AI generation, organization, discussion, or review, the selected source text, references, instructions, and relevant conversation are sent to your configured endpoint. Desktop model keys use operating-system encryption (Windows user protection or macOS Keychain). The web edition encrypts keys with a non-extractable Web Crypto key held in this browser’s IndexedDB. Migration verifies that every saved key can be decrypted before replacing the old settings. Card exports and library backups omit model credentials.

In the relationship graph, select cast members to share their names and IDs. HTML memory has its own character and world-book selectors. AI backup notes use your writing request and the counts of cards and books. Downloading a library backup runs locally.

## Player personas

Open **Player personas** in the sidebar and choose the SillyTavern user profile. Create a player identity or import a native Persona backup and compare each conflict. Edit the name, title, description, portrait, linked world book and injection settings. Each identity keeps its avatar filename, so two players can share a name. AI edits show a field comparison and save the previous version when accepted.

For a new identity, restore the exported Persona JSON in SillyTavern and import its portrait separately. For an existing identity, close that profile’s SillyTavern tabs and open **Update this persona in SillyTavern**. The desktop app previews changes to the selected `settings.json` and can undo its write. The Web edition downloads an updated copy for you to put back in the selected profile.

## AI workflows

### Review a character and world book together

Open **Card & book review** from either work page or in AI Studio. Choose an existing character and world book, then send the entire book or selected entries. **Get advice** shows cited passages. Select recommendations to draft edits from them, or use **Suggest edits** directly. Compare the fields and apply the ones you want. Each changed work gets a snapshot in the same save. Export or sync the works when you want these edits in SillyTavern.

### Edit existing material

Choose a character or world book, then select its editable fields or entries. A text selection can limit an edit to one passage. Other material is reference context, and suggestions show a before/after comparison.

Omitted fields retain their values. Clearing existing content requires explicit permission. Clarification requests, incomplete output, out-of-scope fields, or source changes made during a request do not silently overwrite your draft. Applied edits can be undone; undo refuses to overwrite subsequent manual changes.

### Create and continue a draft

Describe your goal and press **Start writing**. Choose modules if needed. **Questions** and **Ideas** are optional. Only answered questions and checked ideas enter the writing request.

The creation conversation uses the current draft and your selected ideas. You can visit other pages in the same window while generation, discussion, organization or review runs. Return to the work that started the task to see its progress or result. Character and world-book previews support revising selected fields or entries.

New character cards and world books are saved locally as drafts. Find **AI drafts awaiting review** in the Collection or the corresponding editor, review the draft, and apply it. **Open in collection** takes you to the saved work. Apply a generated character before applying a group, script or relationship graph that references it.

Open **AI studio → Task history and model output → Generated works** to see a separate row for each requested card or world book. Each row opens the matching draft or adopted work. If one work needs attention, you can still adopt the other. After restarting, you can recover a draft from a usable saved response without sending another model request.

By default, this device keeps the latest 24 card and world-book request records, including a status notice for failed requests with no final text. The same panel also accepts a response copied from an older version. In a discussion, you can reply in ordinary text and revise the draft using the latest exchange.

### Review logic and characterization

Local rules and AI reviews appear separately. Reports explain the conclusion, why it may be a problem, and a possible next step. Quotations include character-field addresses or **world book → entry → field → line** locations.

Open a source quotation and return to the report afterward. Reports preserve their source addresses and are marked outdated when relevant text changes. Optional blank fields appear as notes. A conflict requires two distinct passages that can be located in the source. A single quotation or overlapping excerpts appear under **Needs confirmation** in the report and its JSON export. Review itself does not rewrite the draft.

Large books can be reviewed in selected batches, with the scope stated in the report. Task records separate status, reasoning returned by the service, and results; missing reasoning is reported explicitly.

## Organize character fields

Click **Organize fields** in the character editor. Add optional preferences and request a preview.

- The organizer considers description, personality, scenario, first greeting, dialogue examples, system prompt, post-history instructions, and creator notes.
- Each suggestion names its source, destination, and reason, with a before/after field comparison.
- Original fragments are moved verbatim and appended to existing destination content. Unselected or uncertain material remains where it was.
- Removing from the source and adding to the destination apply together. Unmatched quotations, overlapping fragments, and changed source text block application.

This workflow organizes existing material; it does not invent missing history. Review the proposed classifications, and leave optional fields blank when appropriate.

## Organize world-book metadata

Use **Organize entries with AI** for the current entry, untitled entries or entries missing trigger words, or the entire current book. **Organize this entry** is also available in the entry editor.

- Categories cover characters, relationships, locations, factions, rules, history, items, plot, and other material. The directory can group entries by content category.
- By default, only untitled/new entries receive names. Renaming an existing title requires a separate option.
- Suggested primary keywords come from the entry body or original title. Applying them appends new words and preserves all existing primary and secondary keys.
- Always-on entries may have no keywords. Changing activation mode requires enabling the separate permission option.
- Switching to keyword activation requires at least one primary key. Body text, enabled state, selective conditions, injection position, depth, and order are not reset by organization.

Every suggestion includes evidence and a reason. Apply selected entries and undo as needed. Categories are exported through the `realmweave_category` extension field in world books and embedded character books; they do not replace SillyTavern activation settings.

## Dynamic world books and turn replay

To try a complete scene, import the original Chinese sample card and its embedded book. Start two chats and try giving the first mate the letter in one and burning it in the other. [Harbor Letter sample card](examples/harbor-letter.json)

In **World books**, select an entry and choose **Add story condition**. Choose the character who can learn it, write a player action that reveals it and optionally add an alternative. For example, let the first mate learn that the captain survived when the player chooses **Hand over the letter**. **Burn the letter** keeps that entry closed. Use **Try branches** to try both routes and rewind. The normal world-book trigger, position, probability and budget still apply after a condition opens.

1. Export the world book or a character card with the book embedded. In the world-book toolbar, open the additional actions and choose **Download the SillyTavern story extension**.
2. Extract the ZIP into the `extensions` directory of your SillyTavern user profile. In a standard installation the manifest ends up at `data/default-user/extensions/quilvori-story/manifest.json`. Reload Tavern and import or link the exported book to your character.
3. Open a single-character chat. Player choices appear above the message box. Choosing one records a normal player turn. The next reply uses the current model connection. The extension evaluates the currently selected chat and reply variant on each scan. Controlled entries are exported switched off for installations without the companion.
4. Open a reply’s extra actions to export its turn record or replay in a new chat branch from the preceding player turn. A replay uses the current Tavern character, persona, manuscript and model settings. The record shows what Tavern activated and, when verifiable, which entry text reached a chat-completion request. Historical replies without a recording are marked as reconstructed.
5. In the world-book editor, expand **Review a Tavern turn**. Open the record, compare a second replay of the same scene, or save a verified turn as a dialogue case. Rewriting that case’s conversation saves a separate text case and preserves the recorded actions on the original. A turn export contains the preceding conversation and original reply. Keep it with the author's local working material.

In SillyTavern 1.18, the companion can confirm a Before Character or After Character entry by tracing its World Info message into the outgoing chat-completion request. Named outlets, depth injections, combined system messages and rewritten prompts can leave the source uncertain. In those cases the turn record shows the activation result and marks injection as unverified. Older records retain their excerpts, and existing saved dialogue expectations remain available.

## Context tools and search

Character fields and world-book entries show character counts and estimated tokens. The world-book editor shows enabled always-on costs, keyword conflicts and possible entry links. Paste one message per line, set a scan depth and token budget, then inspect the ordered text for each injection position. Counts use a local estimate. Model tokenizers, macros, probability and other SillyTavern runtime settings can change the result.

The export preview lets you omit disabled entries, compact whitespace, remove repeated paragraphs, split long entries or select a core edition. These choices apply to the exported copy. In either search box, find text across cards, entries, prompts and regex scripts. **Ctrl+K** or **Cmd+K** also opens pages and offers organize and export actions for named works.

### See who uses a world-book entry

Select an entry in the world-book editor and choose **View impact**. The list identifies Quick Reply sets that cite that entry and saved dialogue cases that name it in their expectations. A second group shows characters and player personas linked to the whole book. Select a result to open it, or choose **Run affected cases** to test those saved dialogues.

Before deleting an entry or restoring a book snapshot, use the same list to compare the current and proposed manuscripts. You can close the preview after testing. If another window updates the library, recalculate the list before confirming.

The world-book editor keeps the last 40 entry edits for each book in the current window. Undoing a deletion brings back that entry and preserves later edits to other entries, including changes synced from SillyTavern. If the same field changed again, review both values before restoring its earlier text or skipping the undo step.

### Save a dialogue to test future revisions

Open a world book and expand **Dialogue triggers and injected text**. Enter one message per line, set the scan depth and token budget, then use **Entry expectations** to mark entries that should activate or stay inactive. Give the case a name and choose **Save case**. Each case keeps its dialogue, expectations and scan settings in the library backup.

While a case has unsaved edits, you can switch books and return to it in the same window. The status bar shows the pending case, and refreshing or closing the window asks whether to discard it. **Run affected cases** waits for pending manuscript edits to finish saving and shows the revision it tested.

Use **Test this dialogue** while editing, or **Run saved cases for this book** for the whole suite. **Version comparison** shows a snapshot against the current manuscript, or the current manuscript against selected AI edits. You can also expand **Test the book before applying** inside an AI revision or a proposal to organize entries. The local report identifies missed and unexpected activations, shows injection order within each slot and estimates token changes. Entries that need SillyTavern’s runtime are marked for verification.

## Pages and tools

| Page | Purpose |
| --- | --- |
| Collection | Portrait and book-cover gallery, search, previews, and new-work actions. |
| Resource catalog | Curated original-source cards, world books, and wallpapers with attribution and import previews. |
| Character cards | Edit SillyTavern card fields and import/export JSON or card PNG. |
| World books | Edit entries and injection settings, test triggers, group by position or category. |
| AI creation | Scoped edits, new drafts, conversation, review, and application previews. |
| Writing sections | Start with a style or viewpoint, see what each switch produces, and open its prompt block, world-book entry, regex, or quick reply. |
| Prompt assembly | Order and enable prompt blocks for comparison with a SillyTavern preset. |
| Group cast | Select characters and set scenarios, talkativeness, and speaking behavior. |
| Chat reader | Read JSONL or message arrays; search, bookmark, and copy. |
| Assets | Manage avatars, expressions, and backgrounds saved with the library. |
| Regex scripts | Enter original text, the expected result and an optional example to leave unchanged. Test a local template or ask AI to propose a rule for those examples. Export the finished script to the SillyTavern Regex extension. |
| Quick replies | Create a general set or choose a reference character and world book. Ask for relevant entries or select individual entries. Review the buttons and messages before exporting Quick Reply v2. |
| Story journal | Plan a scene or link a note or story beat to an imported chat message. Open the source from the journal, or open its notes from the message in the chat reader. |
| Relationship graph | Edit nodes and links and export a world book. |
| Consistency checks | Read local/AI reports and navigate to their sources. |
| Group script | Choose speakers from your cards, preview their lines and narration, and save the script for editing or rehearsal in Quilvori. |
| HTML memory | Create HTML memory for JS-Slash-Runner. |
| Full-library backup | Export the local library; restore by replacing or merging. |
| Guide | Instructions and destinations for exported files. |

Appearance, language, writing preferences, and models live in Settings. The Chinese interface uses bundled Sarasa fonts. Six interface languages are available; changing the interface does not translate existing authored text.

## Import, export, and SillyTavern

When a prompt preset contains several execution orders, choose the `character_id` you want to edit. Export keeps that scope’s native identifiers, order and switches. Definitions outside the selected order stay available in the editor and are inactive until enabled.

| Material | Format and destination |
| --- | --- |
| Character card | JSON or PNG with `chara`/`ccv3` data. Use SillyTavern's character import; optionally embed a world book on export. |
| World book | World Info JSON, including support for character-book `entries` arrays. Import in World Info. |
| Regex | Export the current script as a JSON object or all scripts as an array. Import the file through SillyTavern’s Regex extension. |
| Quick replies | Quick Reply v2 JSON, imported through that extension. |
| Expressions | Both bundle and standalone exports use `characters/<character>/<expression>.<ext>` in the SillyTavern profile. For an existing `<character>/expressions` subfolder, set that path as the folder override in Character Expressions. Clear the override to use the default folder again. |
| Prompts | Block configuration for reference, not a complete API preset that replaces model or temperature settings. |
| Group cast | A roster for creating a group after importing its characters, not a universal group import file. |
| Chat reader, story journal and scripts | Quilvori reading and planning files. Configure SillyTavern’s Author’s Note in its chat to inject instructions into the model context. |
| HTML memory | Import as an HTML script in JS-Slash-Runner. |
| Full-library backup | Quilvori library JSON, not a full SillyTavern server backup. |

### Export a character bundle

In the character editor, select a companion world book and expand the SillyTavern bundle. Choose expressions and Quick Reply sets, then review the paths. The ZIP contains a character PNG with the embedded book, the separate World Info JSON, and your selected assets. Extract the ZIP into a SillyTavern user folder. On desktop, **Install into a SillyTavern user folder** writes the same layout and stops if a target filename already exists.

### Read local folders

Expand **Local folders → Scan a SillyTavern user folder** and choose a profile such as `data/default-user`. Review the counts for `characters/*.png|json`, `worlds/*.json` and `chats/<character>/*.jsonl` before importing. The desktop app also supports separate card and world-book folders.

Duplicates are skipped. Changing only the PNG portrait also creates a separate version and preserves local edits. Scanning the same version again reuses its card. A bad file does not stop the other imports, and failures appear in the details. Large avatars are reduced. When storage is full, text is saved first. Scan again after freeing space to add the missing portraits. Reading folders does not modify source cards or books. When a desktop expression export would replace files, review the listed filenames before confirming. A failed batch restores the original files. If another program prevents recovery, Quilvori shows the folder containing the backups and their manifest.

### Import character cards and world books from links

Choose **Import from link** on the world-book page and read a public HTTPS URL. Supported sources include world-book JSON, specific GitHub file pages, and JSON/PNG character cards with embedded books. Card sources contribute only their world book.

The character-card page also offers **Import from link** for card JSON and PNG files containing card data. Preview the portrait, field text, and alternate greetings, then choose whether to include the embedded world book. IndexedDB preserves the original PNG portrait and transparency. With limited storage, the importer can save a preview. File sync keeps the installed portrait when the local image is an automatic preview. A changed source portrait or native world-book entry ID creates a separate edition. You can import only the card first and later read the same URL to add its book while keeping your edited text.

The preview shows the title, entries, always-on count and untitled count. You can search the text and edit the local name. When matching content has a different author or original post, compare the credits and choose **Save a copy with this credit** to collect both editions. Find an edition in the Collection by its credited author or original post URL. Reading that source again opens its own edition, including local edits. An embedded world book keeps its own credit. Updated content from the same source is saved separately. The import notification offers undo and checks for later edits.

Cards also skip duplicates and save source updates separately. Undo can remove the card, avatar, and book added by that import; later edits or references prevent undo from discarding subsequent work.

For Discord, copy the JSON/PNG attachment download URL. Resolving a post or channel requires separate server authorization and a bot integration. Attachment links can expire; copy a fresh one from the original post. No Discord account token or AI call is needed for attachment imports.

Files are limited to 12 MB, with cancellation and timeout handling. Desktop reads public HTTPS files and uses the system proxy for GitHub and Discord CDN attachments when available; web imports depend on the source CORS configuration. If blocked, use desktop or download and import the file. Stored source records omit query parameters, so temporary download signatures are not saved in your library.

## Resource directory and creator attribution

**Resource catalog** is a curated directory of character cards, world books, and wallpapers. Browse creator-supplied preview images, filter by type, search titles/authors/tags, open a full image, and follow related works. Each entry names its author, links to the original post, and displays the recorded usage information. It is a source directory, not a mirror of your private library or an automatic Discord search service.

Use **Open original post** to read the author's instructions and obtain the current attachment link. Discord may require your account and server membership. The directory cannot bypass those requirements or resolve arbitrary post links into files. Expiring attachment URLs must be copied again from the original post.

- **Cards and world books:** the directory opens the existing link-import preview. When a work has no confirmed redistribution permission, the catalog has no bundled downloadable file: paste an attachment URL you obtained from the original source. Card PNG/JSON and world-book JSON downloads are limited to 12 MB. The browser is subject to source-site CORS rules; desktop imports may work where browser imports do not.
- **Wallpapers:** choose an original PNG, JPEG, or WebP file or paste its HTTPS attachment URL. SVG, HTML, and UI theme files are not accepted. The input is limited to 12 MB, 8192 pixels per edge, and 40 megapixels. The saved local copy is reduced to at most 1600 pixels on its longest edge and 500 KB; this is not an archival 4K download. Obtain full-resolution originals from the author.
- **Before saving:** review the preview and source information. Imported cards, books, and wallpapers retain sanitized author and original-post metadata. The local editors show this information in collapsed source details; character/world-book exports preserve it in the `quilvori_source` extension. Temporary download signatures and account tokens are not retained in public attribution.

An “unknown” usage status is not permission to redistribute. Public visibility does not place a work under this repository's GPLv3 license. Follow the original creator's terms and support them in the original post's comments if you enjoy their work; Quilvori does not post messages or comments on your behalf.

## Sync an existing SillyTavern character card

In card and world-book comparisons, you can select the local draft or the SillyTavern file for every difference across all pages. If the list includes conflicts and one-sided changes, you can limit the selection to conflicts. You can still change individual fields before confirming. A portrait with only one available source keeps that source.

Open the character in Quilvori and compare it with its installed PNG in SillyTavern’s `data/<profile>/characters/` folder. You can also select a card JSON for exchange. The review shows changes to card fields and embedded world-book entries. If another character shares that book, accepting an incoming edit links this character to its own revised copy. For PNGs, you can also review portrait changes. If the PNG’s v2 and v3 records disagree, choose which text to use, then resolve any remaining conflicts.

On desktop, confirm the comparison to update the selected file under its existing name. Keeping the installed PNG’s filename preserves SillyTavern’s association with the character’s chats. Refresh SillyTavern and reopen the character. **Restore previous file** recovers the original file bytes. To recover the Quilvori manuscript, open its **Version history**.

In a browser, confirmation offers the merged PNG or JSON for download when the selected file needs changes. To keep an existing character’s chats, replace its installed PNG with the downloaded PNG under the same filename. Select that installed file again in Quilvori to verify it. Until verification, Quilvori asks you to review differences if either copy changes again.

## Sync a standalone SillyTavern world book

In the world-book editor, choose **Compare a SillyTavern file** and select its World Info JSON. Check the names on first link. Later comparisons use the last common version and the native entry UID, including UID 0. Expand a field to read the common, local and file values. Resolve conflicting changes, then confirm.

The desktop edition backs up the original file on this device, checks it again before replacement, and reads back the saved result. Refresh the SillyTavern page and open the book to load the new file. **Restore previous file** restores its original bytes. The browser edition downloads a merged JSON when needed. Import it into SillyTavern and select the installed file again to verify it. Device file links stay outside library backups. **Version history → Changes in this operation** shows the fields changed by a recorded AI edit or sync.

## Check or reconnect SillyTavern files

Open **Tavern file sync** from the collection or a work page. Choose a SillyTavern user folder containing `characters/` and `worlds/`, or select individual files. The overview reads the selected files, including character portraits. It shows the time of the check and distinguishes independent edits from conflicting edits to the same field. On desktop, **Check again** can also read already-linked files.

If another work already uses the file, the overview names its owner before you can transfer the link. For a PNG with different V2 and V3 text, select an edition to preview its fields before linking. To include new or renamed files, check the folder again on desktop or reselect it in the browser.

On a new device, restore your backup and open the readback report on the Backup page. Review the restored links and run a book’s saved dialogue cases. Full backups can include a character or world book’s last known filename and file digest. File grants, common manuscripts and model credentials stay on the device. Pick the correct file, especially if several copies match, and choose **Link this file**. Use **Review fields** to apply individual changes. The Web edition lets you download a merged copy and reselect the installed file to verify it.

## Storage, backups, and updates

On the Backup page, choose **Verify a backup** and select a JSON file. Quilvori restores it into a temporary IndexedDB database, reads the saved content back, and runs the dialogue cases against their restored books. The report lists work and asset counts, broken links and unreadable images used by your works. If an older backup omits journal notes, plot beats, graph nodes or edges, or HTML memory, the restore preview shows how many local items a replacement would clear. Choose **Merge in** to keep content those fields omit. A failed dialogue expectation means the restored book behaved differently from the author's expectation. The report lists storage differences separately.

You can cancel the rehearsal or close its report and continue working in your daily library. To use the verified file, choose **Review restore options** and confirm the restore you want. **Verify a backup** is also available on the recovery screen if the daily library is unreadable.

Two browser tabs can save ordinary text edits to different works. If both edit the same work, choose **Review unsaved edits** beside the save status, compare the fields, and select the values to keep from this tab. After a full library replacement, export the pending tab from Backup before reopening the latest library. Snapshot restore lists missing attachments and lets you keep a current link, choose a replacement, or detach it.

Your library and revision history use IndexedDB in the current browser or desktop profile. On upgrade, Quilvori migrates the previous localStorage library and archives the original bytes in the same transaction. **Full-library backup → Download pre-migration library** retrieves that copy. Browser profiles, addresses and ports can have separate libraries. Use the same entry point each time and move your current library with backup export and restore.

IndexedDB schema v6 stores works as separate records. Editing a card field writes that card and its revision metadata. Editing an image name or a chat bookmark leaves the image data and message body in separate records. Imports and whole-library replacements still validate the complete candidate library.

Opening a v5 library upgrades its database to v6. To keep using v0.2.0 as well, close the app before the upgrade and keep a separate copy of the complete v5 user profile for that version.

The full-library JSON (`backupVersion: 2`) includes your works, pending card and world-book drafts, revision snapshots (including removed works), per-work retention rules, and saved model responses with their original output. Export reads one consistent IndexedDB transaction. Replace restores this state together. Merge keeps both sides, deduplicates matching records and gives conflicting drafts or responses separate IDs. Snapshot retention expands to keep the merged history. Merging more than 24 responses preserves them and raises the subsequent rolling archive window to that count. Older library-only files preserve the working records already on the device. Model connection profiles, API keys and local directory selections stay on the device. Treat the backup as private writing material.

In **Version history → Manage snapshots for this work**, review the number of snapshots and their estimated content size. Preview the dated revisions selected for removal before confirming a retention limit or clearing the work’s history. A blank limit keeps all snapshots. A saved limit also applies to future manual and automatic snapshots. Size estimates use UTF-8 JSON bytes and exclude IndexedDB overhead. **Full-library backup → Library snapshot storage** shows totals and lets you review snapshots left by removed works.

On the Backup page, choose **Restore one work** to find a character, persona or world book and compare it with your current copy. Select the linked books, images, dialogue tests and snapshots to bring back. Each selected test follows its restored book, including a character’s companion book. Differing cases with a shared ID are kept separately. Restoring creates an independent copy by default. Replacing an existing manuscript records its previous text in the same transaction. Older backups can supply the items they contain.

If an earlier version deleted a book and left its dialogue cases behind, open **Dialogue cases without a book** from World books or Backup. Compare each saved expectation with the candidate book’s entry IDs before linking the case. You can also delete a case and undo the deletion.

The storage phase of `npm run test:ui` compares five single-field saves with synthetic 64 KiB and 16 MiB image/chat payloads. It reports median input handling and save times, and measures snapshot growth after five 8 KiB additions to one work. Results depend on the device and describe these test libraries.

Importing an individual chat reading copy restores its messages, bookmarks and original SillyTavern header. When deleting a character, review its references and choose whether to unlink them, replace the character or keep the speaker’s name on script lines.

Open **Recycle bin** from the Collection or Backup page to recover deleted cards, world books, personas, dialogue cases, images, chats, groups, scripts, regex scripts and quick-reply sets, even after restarting Quilvori. Select an item to see its linked works and entries. If a portrait or another linked item is missing, restore it first. If a link has been edited or an ID reused, the bin explains the conflict and keeps the deleted item. The **Undo deletion** notification uses the same recovery process.

The recycle bin stays on this device. Backup files and SillyTavern exports omit its records. Merging a backup retains the bin. Replacing, clearing or recovering the library, or loading the demo, empties it. Restore anything you want to keep before replacing a healthy library. If a browser has both IndexedDB and Web Locks disabled, it can still read and export works. Enable either capability for the same browser and site to use the bin.

Before merging a backup, expand a conflicting field to compare the changed paragraphs. Choose **Keep current** (the default), **Use backup** or **Keep both as separate copies**. Several fields marked for a separate copy create one new work with its own ID. Divergent chat histories keep their respective bookmarks. Alternate values for standalone settings or HTML memory can be opened on the Backup page. Cancelling the preview keeps the current library.

Open **Version history** in either editor to save a named snapshot, compare fields and world-book entries, or restore one work. Applying AI edits also saves its previous version.

The Windows desktop app retains `%APPDATA%\nijan` for its profile and `folders.json`. This internal directory name preserves compatibility; the displayed project name is Quilvori / 叙翎集.

Backups contain your cards, books, images, and other authored material. Keep them somewhere you control, and export before changing computers, browsers, ports, or code versions. Ignore rules cover common local data folders; still inspect staged files before committing so personal work and keys stay out of source control.

With no unresolved local code changes, update using:

```bash
git pull --ff-only
npm ci
```

Restart the desktop app or refresh the web page. Web-only users do not need `npm ci`. Save and resolve local code edits before updating.

## Troubleshooting

**The desktop app does not start.** Check `node --version` (22 or newer), then run `npm ci` from the repository root. Launch with `npm start`, or use `Start-Quilvori.cmd` on Windows. Installing Electron globally is unnecessary. A successful process spawn is not proof that a later application error cannot occur; if the window closes unexpectedly, use `npm start` to keep the terminal output available.

**The character list is empty.** Check that you opened the same browser, port, or desktop app. Import files in the web app, or read configured folders in Electron. Selecting a folder does not share the library with another browser.

**A PNG will not import.** A normal image is not a card. It must contain valid character data; alternatively, use character JSON exported by SillyTavern.

**The selected portrait cannot be read.** Choose **Choose another portrait** to replace the image on this card, or **Save card text as JSON** to keep the manuscript and embedded world book. PNG exports and bundles retain native PNG image data and convert readable JPEG and WebP portraits at their original dimensions, including transparency when present.

**Connection or generation fails.** Check the base URL, key, model, and protocol. Choose Chat Completions for services that require it. Browser cross-origin access depends on the provider. If output is truncated or context is too large, reduce the selected scope and work in batches.

**Settings reports damaged model connections.** In Settings, choose **Rebuild model connections** and confirm. Quilvori keeps the original settings on this device and opens a fresh connection for a new endpoint and API key. If the key store is locked, unlock it and choose **Retry** to use the existing connections.

**Reasoning effort is rejected.** Use the model default or a supported level; models do not all accept the same parameters.

**Storage is full.** Export a backup before reducing large images. Do not clear browser data unless you have verified that your backup can restore the library.

**How do I use an edited card or world book in SillyTavern?** “Saved locally” refers to your Quilvori library. In the character or world-book editor, select the installed file, compare the changes and confirm. The desktop app updates the selected file. In a browser, replace it with the merged download, then select the installed file again to verify it. For a manual card export, open the existing character in SillyTavern and choose **More → Replace / Update → Replace with File**. Import new characters under **Character Management** and standalone books under **World Info**. Choose the desired embedded book in Quilvori’s character editor before syncing or exporting its card.

## Tests and source layout

```bash
npm run validate
```

`npm run validate` checks JavaScript syntax, typed formats, restore and work-tracking logic, generated browser scripts, and the behavior tests. After editing the TypeScript sources, run `npm run build:formats`. CI uses Node.js 22 and 24 on Ubuntu and Windows.

Tests use sample data and mock interfaces rather than paid model calls. They cover format round trips, folder deduplication, lossless moves, metadata organization, editable scope, optional blanks, stale previews, apply/undo, evidence, transport protocols, reasoning parameters, locales, page palettes, attribution sanitization, resource catalogs, and bounded wallpaper imports.

`js/` contains the interface, library model, and AI workflows; `electron/` supplies the desktop file bridge; `css/` contains styles; `test/` contains automated checks. The web app uses regular scripts without a bundler.

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) for setup, validation, translation keys, data-preservation expectations, and resource attribution. Commit messages and pull-request titles/descriptions are written in English.

## License

Quilvori is licensed under the **GNU General Public License, version 3 only** — SPDX identifier **GPL-3.0-only**. Read the complete [LICENSE](LICENSE), the scope and history in [LICENSING.md](LICENSING.md), and the attribution and third-party notices in [NOTICE](NOTICE).

You may use, modify, and redistribute the application, including commercially. When you distribute covered modified versions, the covered derivative work must remain under GPLv3; retain the required notices and provide the Corresponding Source as required by the license. Private modifications do not create a general obligation to post source code publicly. No additional noncommercial restriction is imposed.

Earlier revisions distributed under MIT retain their original grants; this license change does not revoke those rights. The current release uses GPL-3.0-only, not an “or later” option. See [licensing history](LICENSING.md) for the distinction.

Third-party fonts, artwork, and referenced resource works keep their own terms. Bundled Sarasa fonts have a separate [font license](fonts/OFL-Sarasa.txt). Resource preview images are **not licensed under the application's GPLv3 license**, and no general external redistribution license was found in the reviewed author posts. See [resource preview attribution](img/resources/ATTRIBUTION.md) for creator credits, original posts, and recorded status. The project license does not grant additional rights to redistribute those works.
