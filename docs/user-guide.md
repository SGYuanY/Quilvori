# Quilvori · User guide

A local collection room and writing workspace for SillyTavern characters and worlds.

Quilvori prepares material for SillyTavern. Edit character cards and world books, work with a model you configure, and export the results to SillyTavern. Manual editing, importing, local checks, and backups work independently; AI features require a separate model service.

[Download the latest release (Windows, Apple Silicon Mac, Intel Mac, Web) and view release notes](https://github.com/SGYuanY/Quilvori/releases/latest)

[← Back to the project](../README.md) · [简体中文](zh/user-guide.md)

**User guide** · [SillyTavern sync](sillytavern-sync.md) · [Storage and backups](storage-and-backups.md) · [Troubleshooting](troubleshooting.md)

<details>
<summary>On this page</summary>

- [A first preset for a harbor mystery](#section-1)
- [Quick start](#section-2)
- [Your first session](#section-3)
- [What you can do](#section-4)
- [Collection gallery and page colors](#section-5)
- [Resource directory and creator attribution](#section-6)
- [Connect an AI model](#section-7)
- [AI Image Studio, batch expressions & scene wallpapers](#section-8)
- [Player personas](#section-9)
- [AI workflows](#section-10)
- [Organize character fields](#section-11)
- [Organize world-book metadata](#section-12)
- [Dynamic world books and turn replay](#section-13)
- [Context tools and search](#section-14)
- [Pages and tools](#section-15)
- [What’s new in v1.16.0](#section-16)
- [See the workbench](#section-17)

</details>

<a name="guide-use"></a>

<a name="section-1"></a>

## A first preset for a harbor mystery

Try [Harbor Letter](../examples/harbor-letter.json) in the card editor, or use a character of your own. Open **Chat Presets** beside **World book**. You can edit the card and play a scene without making a preset. The example below adds a rule to test what the first mate could have witnessed.

1. Start with a copy from **Templates**, import SillyTavern JSON, or use **More tools → Copy a legacy preset** when your library contains older prompt blocks. Copying leaves the original in place. Save a design as your own template to reuse it on another story.
2. Open **Groups and modes**. Put first-person and third-person rules in an exclusive group. Save a short-reply mode, then use a second mode for a longer scene. In **Pro mode**, check the active character scope before changing the order. A block definition can be shared by several scopes.
3. Select **Borrow blocks** to bring in a rule from another preset. For example, “A witness can describe only what they could see from the pier.” Check the source, shared uses and identifier conflicts before applying. Locked blocks are protected. Use **Rule block library** for offline assembly and save a useful block for later.
4. Open **Inspect context** and change the trigger. The eight system markers show where SillyTavern supplies material such as the card and history. The main sequence and fixed-depth rules use different positions. `@D0` is at the latest turn. A higher depth moves the rule back into history. Select a segment to inspect its text and estimated share. A local estimate cannot tell you exactly what a provider received.
5. Save the preset, then open an A/B playtest with the same card, world book and opening. Change only the preset or scope. Ask “What was on the far side of the pier?” Compare which answers invent a detail. Both sides keep their own preset and sampling snapshots.

[![Pro mode, rule groups and fixed-depth controls](screenshots/chat-presets.png)](screenshots/chat-presets.png)

### Review an assistant proposal

Open **Preset assistant** and choose **Build from scratch**. Give the genre and optional reference works, select the problems to avoid, then choose the viewpoint and length. Inspect the preview before sending it to your configured model. Calls may incur charges. For an existing preset, diagnose a conflict, request a targeted fix, rewrite or split selected rules, organize groups, or ask for an explanation of one rule.

Read each proposed block and its position. Keep only the changes you want. A blank private block starts local and disabled. **Local only** excludes that block from model requests. Review any copies you pasted elsewhere separately. Save the result as a new preset or template.

[![Reviewing a fictional three-rule proposal before saving](screenshots/preset-ai-assistant.png)](screenshots/preset-ai-assistant.png)

### Writing presets and background work

**Use as writing preset** lets you select rules for supported drafting tasks. Choose a library default or an override for a model profile. Review the conflict check and final message order first. Use a writing copy to keep conversation rules separate. Technical steps can omit creative rules, and the task still controls its required output format.

The frosted task tray keeps long operations visible while you change pages. Reopen a minimized assistant, image, expression, image-to-card or extraction task from the tray. Check the proposed targets before applying. Closing a running task and minimizing it have different effects. See [proposal recovery](storage-and-backups.md#preset-history) before replacing a library.

### Openings and reading

In a card, expand a long alternate greeting, move it, or swap it with the first message. Undo the swap if the scene starts in the wrong place. In the chat reader, choose 20, 30, 50 or 100 messages per page. Search the whole conversation or follow a bookmark to another page. Use **Ctrl+K** to jump to a preset rule or a matching passage in a card.

> Earlier guides called the legacy block editor **Prompt assembly**. Open **Chat Presets** for full native presets, including sampling settings. The older block editor is available when legacy material exists.

<a name="section-2"></a>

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

On Windows, after installing dependencies, you can also double-click [Start-Quilvori.cmd](../Start-Quilvori.cmd). It locates the project relative to itself, so it also works when invoked from another working directory. It closes the console after the Electron process is successfully spawned and keeps errors visible when startup fails.

`npm start` uses [scripts/start.mjs](../scripts/start.mjs) and stays attached to the terminal; Ctrl+C stops that launched process. Both entry points require Node.js 22.12 or newer and the project's installed Electron. Missing dependencies produce a clear `npm ci` remedy; the launcher does not download packages automatically or fall back to a global Electron. Repeated launches restore the existing desktop window.

Electron opens the same interface and can read cards and books from folders you select.

<a name="section-3"></a>

## Your first session

1. A fresh library loads the Tingyu House demo. Try editing, checking, and exporting; the unnamed traveler is an intentionally incomplete draft.
2. Import character-card JSON/PNG or world-book JSON from the sidebar, or drop files onto the relevant page.
3. Use **Organize fields** on a character or **Organize entries with AI** on a world book to sort existing material.
4. For rewriting, open **AI creation → Edit existing**, select a precise scope, and describe the change.
5. Review suggestions, apply what you want, export to SillyTavern, and keep a full-library backup.

Loading the demo and clearing the library require confirmation. Loading the demo replaces the current library, so back up your own work first.

<a name="section-4"></a>

## What you can do

- Build large 60–300 entry world books through the **non-modal streaming World Blueprint workspace** and **adaptive AIMD batch drafting** with cold-restart checkpoint recovery, protected verbatim anchors, and targeted gap refills.

- Start a complete character card and companion world book through the **My First Character Card** guided wizard—with an offline sample, per-request token/budget preflight, sandbox trigger explanations, and atomic save/undo.
- Browse your collection as a portrait and book-cover gallery with 9 organic relief workspace palettes plus the **Obsidian Noir** pure-black theme preset.
- Discover public-source cards, world books, and wallpapers with creator credit and links to the original posts.
- Edit descriptions, personality, scenarios, greetings, example dialogue, and role instructions with a live preview, field locks, and verbatim quote protection.
- Generate character portraits, world-book covers, batch SillyTavern expression sprites (28 standard + custom labels), chibi chat stickers, and 16:9 / 21:9 theme wallpapers in **AI Image Studio**.
- Move mixed character notes into appropriate fields while retaining the original wording and existing destination content.
- Name untitled world entries, classify them, organize large books in an **ensemble outline view**, and suggest precise primary keywords without rewriting their bodies.
- Connect **30+ text AI providers** (OpenAI, Claude, Gemini, Vertex AI Express/OAuth2/Proxy, DeepSeek, OpenRouter, Cohere v2, Azure OpenAI, Workers AI, and keyless local Ollama/LM Studio/vLLM) plus isolated image-model profiles, with per-request model selection and optional two-stage drafting.
- Ask AI to edit selected fields, entries, or a text selection; compare the result before applying it, with undo support, resilient continuation for truncated long drafts, and in-place retry for isolated bad items.
- Keep **persistent creation sessions** on your device, attach **reusable writing reference archives**, and run **cross-work canon consistency checks** with atomic renames.
- Build **dynamic status-bar variables and live HUD cards**, preview SillyTavern context assembly offline, explain why lore entries triggered or missed in sandbox playtest, and compare two revisions side by side in **A/B playtest**.
- Package cards, world books, expression/sticker packs, Quick Replies, and regex into one-click `.quilvori-st.json` / ZIP bundles or sync directly to local SillyTavern with duplicate guards and rollback.
- Work with prompts, regex, quick replies, relationship graphs, timelines, and HTML memory.

<a name="section-5"></a>

## Collection gallery and page colors

Open a cover to view its work page. It lists the embedded book, linked expressions, Quick Replies, pending AI drafts, snapshots and the last file check. Open a world book to see the character cards that use it. **Back to collection** restores the filter, page and scroll position. In the character editor, the Main prompt and Post-history instructions fields are named alongside their SillyTavern counterparts.

Use the pin beside a cover’s title to keep a card or world book at the front of the shelf. Unpinning restores its usual position. Pins travel with library backups and stay local when you export to SillyTavern.

The **Collection** home page displays large character portraits and decorative world-book covers, with search, type filters, original-text previews, and quiet **Write a character card** / **Write a world book** actions. Missing portraits use a title cover; the gallery never replaces artwork automatically unless you explicitly generate or upload an image.

Pages share typography and controls but use different muted palettes: mist purple for the collection, blue-violet for AI creation, rose gray for characters, sage for world books, champagne for writing tools, slate blue for structural tools, warm brown for reading, plum for narrative planning, smoky pink for assets and resources, and graphite for utilities. The collection adds bookplate scrollwork, corner ornaments, and a colophon seal.

In **Settings → Appearance & language**, use **Use colors by workspace** to follow these palettes, pick a curated preset such as **Obsidian Noir**, **Starlight Amethyst**, **Ivory Frost**, or **Jade Mist**, or adjust the colors for a custom theme. Saved custom colors remain available. Sarasa UI fonts, a quill cursor, text size, spacing, and reduced-motion support complete the shared interface.

Fresh profiles start in **English**. A saved, supported language choice is preserved when you update. Chinese, English, Japanese, Russian, Korean, and Thai are available; switching the interface language never translates your authored cards, world books, or source attribution.

### SillyTavern themes

Open **Theme workshop** to import a JSON file or paste a Discord post or attachment link. The catalog credits Selenis for *Lavender Blossoms*, Dascard for *Inkflow Radiance (PC)* and GrizzyBurr for *Solarized Light*. Use the original post to obtain the preset if a local copy is unavailable. The preview uses sample messages. Edit colors and opacity, select a local wallpaper, then save a copy or export native ST JSON. The file retains its source CSS and attribution.

In the desktop workshop, enter your SillyTavern installation, data folder or user directory and connect. Choose the intended profile if several are listed. You can read and switch its existing themes, or install an edited copy. Refresh an open SillyTavern tab to see the change. Original custom CSS is opt-in when applying to ST. Wallpapers and the optional Info Board are separate resources.

<a name="section-6"></a>

## Resource directory and creator attribution

**Resource catalog** is a curated directory of character cards, world books, and wallpapers. Browse creator-supplied preview images, filter by type, search titles/authors/tags, open a full image, and follow related works. Each entry names its author, links to the original post, and displays the recorded usage information. It is a source directory, not a mirror of your private library or an automatic Discord search service.

Use **Open original post** to read the author's instructions and obtain the current attachment link. Discord may require your account and server membership. The directory cannot bypass those requirements or resolve arbitrary post links into files. Expiring attachment URLs must be copied again from the original post.

- **Cards and world books:** the directory opens the existing link-import preview. When a work has no confirmed redistribution permission, the catalog has no bundled downloadable file: paste an attachment URL you obtained from the original source. Card PNG/JSON and world-book JSON downloads are limited to 12 MB. The browser is subject to source-site CORS rules; desktop imports may work where browser imports do not.
- **Wallpapers:** choose an original PNG, JPEG, or WebP file or paste its HTTPS attachment URL. SVG, HTML, and UI theme files are not accepted. The input is limited to 12 MB, 8192 pixels per edge, and 40 megapixels. The saved local copy is reduced to at most 1600 pixels on its longest edge and 500 KB; this is not an archival 4K download. Obtain full-resolution originals from the author.
- **Before saving:** review the preview and source information. Imported cards, books, and wallpapers retain sanitized author and original-post metadata. The local editors show this information in collapsed source details; character/world-book exports preserve it in the `quilvori_source` extension. Temporary download signatures and account tokens are not retained in public attribution.

An “unknown” usage status is not permission to redistribute. Public visibility does not place a work under this repository's GPLv3 license. Follow the original creator's terms and support them in the original post's comments if you enjoy their work; Quilvori does not post messages or comments on your behalf.

<a name="section-7"></a>

## Connect an AI model

Open **Settings → Model connection**:

1. Pick from **30+ built-in provider presets** or enter any custom API base URL (such as `https://api.openai.com/v1`), rather than a single request endpoint.
2. Enter your API key (or leave it blank for keyless local backends such as Ollama, LM Studio, vLLM, KoboldCpp, and llama.cpp), choose a protocol, and connect.
3. Select a model from the provider list or enter a model ID. The settings display the context window and reasoning levels when the provider supplies them. You can enter a known context length manually.
4. Save separate named profiles for writing, review, and image generation. Switch text profiles in AI Studio and image profiles in **AI Image Studio**.
5. Optionally select reasoning effort. The default sends no extra reasoning parameter; supported levels depend on the service and model.

Supported text protocols include OpenAI-compatible **Responses** and **Chat Completions**, native **Anthropic Claude**, **Google Gemini**, **Vertex AI** (Express API Key, Full OAuth2 / Service Account JSON, and Proxy modes), **Cohere v2**, **Azure OpenAI**, and **Cloudflare Workers AI**. Automatic mode tries Responses first and switches when the endpoint is unsupported. Choose Chat Completions explicitly for services that only support it. Authentication failures and invalid responses are reported as errors.

Higher reasoning effort usually takes longer. If a level is unsupported, select the model default or a supported level. Availability, output quality, and fees depend on your model provider.

Each model profile has an idle timeout of 1–60 minutes, with a default of 5 minutes. Each incoming chunk starts a new interval. The task record distinguishes waiting for the first data from a stream that has stalled.

Manual work can stay offline. When you request AI generation, organization, discussion, review, or image generation, only the selected source text, references, instructions, and relevant conversation are sent to your configured endpoint. Desktop model keys (`nijan-model` for text and `nijan-image-model` for images) use operating-system encryption (Windows user protection or macOS Keychain). The web edition encrypts keys with a non-extractable Web Crypto key held in this browser’s IndexedDB. Migration verifies that every saved key can be decrypted before replacing the old settings. Card exports and library backups omit all model and image credentials.

<a name="section-8"></a>

## AI Image Studio, batch expressions & scene wallpapers

**AI Image Studio** keeps image-generation profiles isolated in `nijan-image-model` with its own encrypted credentials and supports four provider groups:

- **NovelAI** (V4.5 / V5, including **Precise Reference** character consistency and ZIP archive unpacking).
- **Google Gemini & Vertex AI** (Nano Banana / Imagen image endpoints).
- **OpenAI-compatible image APIs** (OpenAI Images, Seedream, SiliconFlow, xAI, and custom endpoints).
- **Keyless local backends** (**Stable Diffusion WebUI** and **ComfyUI** over loopback/local addresses, with SSRF and origin safeguards on desktop).

Key workflows:

- **Character portraits & world-book covers:** open **Generate AI portrait** in the character editor or **Generate AI cover** in the world-book editor. Draft prompts locally from selected character/world fields and saved reference notes (or refine them with your text model), attach reference portraits, inspect up to 24 session drafts, crop and preview before applying, and undo safely through version history.
- **Batch expressions & chibi chat stickers:** open **Generate expressions and stickers with AI** from a character’s **Expressions & stickers** panel to queue 6 essentials, 12 expanded, all 28 SillyTavern standard expressions, or custom labels. Choose **ST expression sprites** or **Chibi chat stickers**, handle filename conflicts (`keep both`, `overwrite`, or `skip`), retry individual tiles, and apply selected assets directly into `stickerPacks` with automatic SillyTavern display regex and one-click undo.
- **World-book scene → Theme Workshop wallpaper:** generate 16:9 or 21:9 scene art from world-book entries, compress it locally to WebP (≤ 1600 px / 500 KB) via the bounded wallpaper pipeline, save it to the asset library, and preview it live behind chat bubbles in **Theme workshop**.

In the relationship graph, select cast members to share their names and IDs. HTML memory has its own character and world-book selectors. AI backup notes use your writing request and the counts of cards and books. Downloading a library backup runs locally.

<a name="section-9"></a>

## Player personas

Open **Player personas** in the sidebar and choose the SillyTavern user profile. Create a player identity or import a native Persona backup and compare each conflict. Edit the name, title, description, portrait, linked world book and injection settings. Each identity keeps its avatar filename, so two players can share a name. AI edits show a field comparison and save the previous version when accepted.

For a new identity, restore the exported Persona JSON in SillyTavern and import its portrait separately. For an existing identity, close that profile’s SillyTavern tabs and open **Update this persona in SillyTavern**. The desktop app previews changes to the selected `settings.json` and can undo its write. The Web edition downloads an updated copy for you to put back in the selected profile.

<a name="section-10"></a>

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

### Status-bar workshop, reusable references, canon checks & A/B playtest

- **Dynamic status-bar workshop:** author visual HUD status bars with typed variables, update rules, stage conditions, and an interactive **Live Playtest** simulator that tests variable transitions and exports ready-to-use regex/world-book rules for SillyTavern.
- **Reusable writing references & hard anchors:** store style guides, character sheets, and world rules once in **Writing references** and attach them selectively across AI Studio, character editing, and AI Image Studio prompt drafting.
- **Cross-work canon check & ensemble outline:** audit names, terms, and hard canon rules across cards and linked world books, run atomic cross-work renames with preview and undo, and switch large world books into the **Ensemble outline** grouping mode for fast batch curation.
- **A/B playtest & offline Context Assembler:** preview exact SillyTavern injection order and category token shares offline, test characters in the sandbox chat, or run side-by-side **A/B playtest** comparisons against two prompt/book revisions.
- **Expression packs & `.quilvori-st.json` one-click bundles:** manage 28 standard SillyTavern expressions and inline chat sticker packs, export single-file `.quilvori-st.json` or ZIP bundles, and sync cleanly with local SillyTavern profiles with full rollback.

<a name="section-11"></a>

## Organize character fields

Click **Organize fields** in the character editor. Add optional preferences and request a preview.

- The organizer considers description, personality, scenario, first greeting, dialogue examples, system prompt, post-history instructions, and creator notes.
- Each suggestion names its source, destination, and reason, with a before/after field comparison.
- Original fragments are moved verbatim and appended to existing destination content. Unselected or uncertain material remains where it was.
- Removing from the source and adding to the destination apply together. Unmatched quotations, overlapping fragments, and changed source text block application.

This workflow organizes existing material; it does not invent missing history. Review the proposed classifications, and leave optional fields blank when appropriate.

<a name="section-12"></a>

## Organize world-book metadata

Use **Organize entries with AI** for the current entry, untitled entries or entries missing trigger words, or the entire current book. **Organize this entry** is also available in the entry editor.

- Categories cover characters, relationships, locations, factions, rules, history, items, plot, and other material. The directory can group entries by content category.
- By default, only untitled/new entries receive names. Renaming an existing title requires a separate option.
- Suggested primary keywords come from the entry body or original title. Applying them appends new words and preserves all existing primary and secondary keys.
- Always-on entries may have no keywords. Changing activation mode requires enabling the separate permission option.
- Switching to keyword activation requires at least one primary key. Body text, enabled state, selective conditions, injection position, depth, and order are not reset by organization.

Every suggestion includes evidence and a reason. Apply selected entries and undo as needed. Categories are exported through the `realmweave_category` extension field in world books and embedded character books; they do not replace SillyTavern activation settings.

<a name="section-13"></a>

## Dynamic world books and turn replay

To try a complete scene, import the original Chinese sample card and its embedded book. Start two chats and try giving the first mate the letter in one and burning it in the other. [Harbor Letter sample card](../examples/harbor-letter.json)

In **World books**, select an entry and choose **Add story condition**. Choose the character who can learn it, write a player action that reveals it and optionally add an alternative. For example, let the first mate learn that the captain survived when the player chooses **Hand over the letter**. **Burn the letter** keeps that entry closed. Use **Try branches** to try both routes and rewind. The normal world-book trigger, position, probability and budget still apply after a condition opens.

1. Export the world book or a character card with the book embedded. In the world-book toolbar, open the additional actions and choose **Download the SillyTavern story extension**.
2. Extract the ZIP into the `extensions` directory of your SillyTavern user profile. In a standard installation the manifest ends up at `data/default-user/extensions/quilvori-story/manifest.json`. Reload Tavern and import or link the exported book to your character.
3. Open a single-character chat. Player choices appear above the message box. Choosing one records a normal player turn. The next reply uses the current model connection. The extension evaluates the currently selected chat and reply variant on each scan. Controlled entries are exported switched off for installations without the companion.
4. Open a reply’s extra actions to export its turn record or replay in a new chat branch from the preceding player turn. A replay uses the current Tavern character, persona, manuscript and model settings. The record shows what Tavern activated and, when verifiable, which entry text reached a chat-completion request. Historical replies without a recording are marked as reconstructed.
5. In the world-book editor, expand **Review a Tavern turn**. Open the record, compare a second replay of the same scene, or save a verified turn as a dialogue case. Rewriting that case’s conversation saves a separate text case and preserves the recorded actions on the original. A turn export contains the preceding conversation and original reply. Keep it with the author's local working material.

In SillyTavern 1.18, the companion can confirm a Before Character or After Character entry by tracing its World Info message into the outgoing chat-completion request. Named outlets, depth injections, combined system messages and rewritten prompts can leave the source uncertain. In those cases the turn record shows the activation result and marks injection as unverified. Older records retain their excerpts, and existing saved dialogue expectations remain available.

<a name="section-14"></a>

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

<a name="section-15"></a>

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

<a name="section-16"></a>

## What’s new in v1.16.0

- **Non-modal streaming World Blueprint workspace (unblocked):** Both **Create a world book from a blueprint** and **Expand with a blueprint** are now open by default in an embedded non-modal workspace. Browse your collection, character cards, or world books while entries stream in the background via a persistent bottom dock; inspect live reasoning, streaming output, prefix-cache hits, and errors in System Messages; toggle between Simple and Advanced views; and resume interrupted 60+ entry blueprints cleanly after a full cold restart.
- **Large-scale adaptive batch writing engine:** Large world books now draft in adaptive AIMD batches (automatically halving batch sizes on output truncation, persisting durable checkpoints after every batch, and supporting targeted delete-and-refill without regenerating completed entries). Large character cards draft through an ordered 4-pass pipeline (skeleton, main greeting & dialogue, batched alternate greetings, and optional instruction layers).
- **Two-stage paired Card & Book revision & anchor patches:** Paired reviews now support a lightweight planning pass (`pair-review:plan`) with user confirmation, lock-aware batch splitting, prefix-cache reuse, per-batch retry, and unique-anchor `patches` for long fields—dramatically reducing output token bloat while preserving exact diffs and atomic undo.
- **Output-cap & continuation resilience overhaul:** Blank **Max output tokens** now follows the provider’s own ceiling by default (removing premature artificial caps on OpenAI, DeepSeek, Gemini, and custom gateways) with a dedicated **Settings → Max output tokens** card (`Follow API` / `16384` / `32768` / `65536` presets) and per-profile tuning from recovery panels. Truncated drafts preserve recoverable continuation ancestors across safety blocks, interrupted SSE streams, and profile switches; single-item omitted retries (`Retry this item only`) frame edits in literary context with inline model/note overrides, strict target-profile validation, and zero wasted rounds on duplicate interrupted fragments.

See the full release notes and downloads on the [GitHub Releases page](https://github.com/SGYuanY/Quilvori/releases/latest).

<a name="section-17"></a>

## See the workbench

Open any image at full size. The English UI shows fictional works. The collection, chat reader and preset views show v1.16.5, with the other tools shown in v1.16.0.

<details>
<summary>Screenshots</summary>

<a href="screenshots/collection.png"><img src="screenshots/collection.png" alt="Quilvori Collection room gallery in English showing v1.16.5 badge, organic relief backplate, resume card, and fictional character and world-book covers"></a>

<table>
  <tr>
    <td width="50%"><a href="screenshots/world-blueprint.png"><img src="screenshots/world-blueprint.png" alt="Non-modal streaming World Blueprint workspace in Quilvori v1.16.0 with four-step pipeline, mixed AI and verbatim sources, per-entry model controls, and live progress"></a></td>
    <td width="50%"><a href="screenshots/ai-studio.png"><img src="screenshots/ai-studio.png" alt="AI Studio in Quilvori v1.16.0 with creation session history, per-request model picker, max-output status, reference token summary, and World Blueprint entry"></a></td>
  </tr>
  <tr>
    <td align="center">Non-modal World Blueprint workspace (v1.16.0)</td>
    <td align="center">AI Studio &amp; batch drafting (v1.16.0)</td>
  </tr>
  <tr>
    <td width="50%"><a href="screenshots/first-card-wizard.png"><img src="screenshots/first-card-wizard.png" alt="My First Character Card guided wizard with six steps, four-stage delivery progress, per-request budget, and editable draft passages"></a></td>
    <td width="50%"><a href="screenshots/noir-collection.png"><img src="screenshots/noir-collection.png" alt="Quilvori Collection gallery using the Obsidian Noir pure-black theme preset with organic embossed backplate (v1.16.5)"></a></td>
  </tr>
  <tr>
    <td align="center">My First Character Card wizard</td>
    <td align="center">Obsidian Noir theme preset (v1.16.5)</td>
  </tr>
  <tr>
    <td width="50%"><a href="screenshots/world-book.png"><img src="screenshots/world-book.png" alt="World book workbench with illustrated cover medallion, action capsule, entry directory, and story-condition editor"></a></td>
    <td width="50%"><a href="screenshots/character-editor.png"><img src="screenshots/character-editor.png" alt="Character card editor with portrait showcase, streamlined writing tools, and structured card fields"></a></td>
  </tr>
  <tr>
    <td align="center">World book workbench</td>
    <td align="center">Character card editor</td>
  </tr>
  <tr>
    <td width="50%"><a href="screenshots/image-studio.png"><img src="screenshots/image-studio.png" alt="AI Image Studio generating character portraits with vision tools, prompt sources, reference images, and local draft gallery"></a></td>
    <td width="50%"><a href="screenshots/expression-workshop.png"><img src="screenshots/expression-workshop.png" alt="AI Batch Expressions and Chibi Stickers workshop with NovelAI Precise Reference and conflict controls"></a></td>
  </tr>
  <tr>
    <td align="center">AI Image Studio (portraits, covers &amp; wallpapers)</td>
    <td align="center">AI Batch Expressions &amp; Chibi Stickers</td>
  </tr>
</table>

<details>
<summary>See Theme Workshop, Player Personas, and offline Context Assembler</summary>

<table>
  <tr>
    <td width="33%"><a href="screenshots/theme-workshop.png"><img src="screenshots/theme-workshop.png" alt="Theme workshop three-zone studio with palette cards, color controls, and live wallpaper chat preview"></a></td>
    <td width="33%"><a href="screenshots/player-personas.png"><img src="screenshots/player-personas.png" alt="Player personas manager with profile selector, persona spotlight card, and linked world book"></a></td>
    <td width="33%"><a href="screenshots/context-assembler.png"><img src="screenshots/context-assembler.png" alt="Offline Context Assembler showing SillyTavern injection order and multi-category token share bar"></a></td>
  </tr>
  <tr>
    <td align="center">Theme workshop</td>
    <td align="center">Player personas</td>
    <td align="center">Offline Context Assembler</td>
  </tr>
</table>

</details>

</details>

---

[← Back to the project](../README.md) · [User guide](user-guide.md) · [SillyTavern sync](sillytavern-sync.md) · [Storage and backups](storage-and-backups.md) · [Troubleshooting](troubleshooting.md)
