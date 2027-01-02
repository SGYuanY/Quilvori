# Quilvori · SillyTavern sync

[← Back to the project](../README.md) · [简体中文](zh/sillytavern-sync.md)

[User guide](user-guide.md) · **SillyTavern sync** · [Storage and backups](storage-and-backups.md) · [Troubleshooting](troubleshooting.md)

- [Deliver a chat preset](#section-1)
- [Import, export, and SillyTavern](#section-2)
- [Sync an existing SillyTavern character card](#section-3)
- [Sync a standalone SillyTavern world book](#section-4)
- [Check or reconnect SillyTavern files](#section-5)

<a name="guide-sync"></a>

<a name="section-1"></a>

## Deliver a chat preset

Save a working copy, then open **Export / Sync to SillyTavern**. Compare the selected scope, private blocks and extension data before choosing a route.

| Route | When to use it | Last check |
| --- | --- | --- |
| Desktop direct sync | You can select the local SillyTavern profile. Companion is optional. | Preview the paths and changes. Save a copy if entries cannot be matched safely. |
| Companion pack | Move a preset between devices or include related material. | Update Quilvori Companion first. Review the import, save, then activate only if wanted. |
| Standard JSON | Import a single preset with SillyTavern’s own controls. | Pick the chat completion preset importer and check the active preset afterwards. |

### Local fields and sharing

Import removes credentials, server addresses, custom headers, provider settings and nested request overrides such as `include_body` and `exclude_body`. The removal report identifies fields without printing their values. Ordinary extension data can survive a round trip. A script found in a third-party file is inspected as text. Read untrusted scripts and regular expressions before enabling them elsewhere.

The public export omits private blocks by default. Inspect the extension report for possible copies. Keep a private backup if you need the local draft. When comparing an update, distinguish your copy, the earlier common version and the incoming version. Review deleted keys as well as changed values. A desktop overwrite can preserve device fields from the existing file. If a hidden field belongs to an array that cannot be aligned safely, save a new copy.

The global regex option starts off. Check every same-name conflict and the paths of both files before confirming a joint change. Keep the local receipt and avoid editing these files in SillyTavern during the operation. If a write stops halfway, reconnect the same profile and use the recovery prompt.

### Install and use Quilvori Companion

In the desktop delivery window, choose the local installation or update action, select the intended SillyTavern installation and review the file list. The extension directory keeps its compatibility name `quilvori-story`. With the Web edition, download the Companion ZIP and follow the extension installation instructions. After installation, reload SillyTavern and check the extensions panel. The integration targets SillyTavern 1.20.2.

A `.quilvori-st.json` file containing native presets uses format v2 and requires Companion 1.16.5 or newer. Files without native presets can still use v1. Each native preset has a 16 MiB UTF-8 limit. Start with a separate copy in the destination profile. **Saving and activating are separate actions.** Check the saved name before selecting it. If a refresh fails after saving, check the list before attempting another write.

Open the Companion drawer to stage grouped switches. Review their impact on other chats before confirming. The cliché radar flags repeated wording locally without rewriting the chat. A diagnostic receipt marked `pre_network_client_observation` describes what the client saw before sending. It cannot confirm server delivery or model behavior. Review the anonymous report before sharing it.

> Earlier guides called the legacy block editor **Prompt assembly**. Open **Chat Presets** for full native presets, including sampling settings. The older block editor is available when legacy material exists.

<a name="section-2"></a>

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

In the character editor, select a companion world book and expand the SillyTavern bundle. Choose expressions and Quick Reply sets, then review the paths. The ZIP contains a character PNG with the embedded book, the separate World Info JSON, and your selected assets. Check for existing files before extracting the ZIP into a SillyTavern user folder.

On desktop, **Sync to local SillyTavern** previews additions, updates and unchanged items. For a matching PNG, a safe merge keeps the installed card’s current chat, favorite flag, third-party extensions and version-specific v2/v3 fields. If the cards cannot be merged safely, the whole-card replacement stays unchecked. Selecting it may discard private fields. Leave it unchecked and change the filename to keep both cards.

The companion extension installs as a unit. Files that already match are skipped. Avoid editing the profile during sync. **Undo last sync** verifies the profile, local receipt, file identities and contents before restoring anything. If sync is interrupted, reconnect to the same profile and follow the recovery prompt. Keep the entire `.quilvori-st-sync` folder until recovery is complete.

Receipts from older versions and backups moved from another profile cannot be verified automatically. Preserve a copy of the whole backup folder and check the files against the installed originals before deciding what to restore.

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

<a name="section-3"></a>

## Sync an existing SillyTavern character card

In card and world-book comparisons, you can select the local draft or the SillyTavern file for every difference across all pages. If the list includes conflicts and one-sided changes, you can limit the selection to conflicts. You can still change individual fields before confirming. A portrait with only one available source keeps that source.

Open the character in Quilvori and compare it with its installed PNG in SillyTavern’s `data/<profile>/characters/` folder. You can also select a card JSON for exchange. The review shows changes to card fields and embedded world-book entries. If another character shares that book, accepting an incoming edit links this character to its own revised copy. For PNGs, you can also review portrait changes. If the PNG’s v2 and v3 records disagree, choose which text to use, then resolve any remaining conflicts.

On desktop, confirm the comparison to update the selected file under its existing name. Keeping the installed PNG’s filename preserves SillyTavern’s association with the character’s chats. Refresh SillyTavern and reopen the character. **Restore previous file** recovers the original file bytes. To recover the Quilvori manuscript, open its **Version history**.

In a browser, confirmation offers the merged PNG or JSON for download when the selected file needs changes. To keep an existing character’s chats, replace its installed PNG with the downloaded PNG under the same filename. Select that installed file again in Quilvori to verify it. Until verification, Quilvori asks you to review differences if either copy changes again.

<a name="section-4"></a>

## Sync a standalone SillyTavern world book

In the world-book editor, choose **Compare a SillyTavern file** and select its World Info JSON. Check the names on first link. Later comparisons use the last common version and the native entry UID, including UID 0. Expand a field to read the common, local and file values. Resolve conflicting changes, then confirm.

The desktop edition backs up the original file on this device, checks it again before replacement, and reads back the saved result. Refresh the SillyTavern page and open the book to load the new file. **Restore previous file** restores its original bytes. The browser edition downloads a merged JSON when needed. Import it into SillyTavern and select the installed file again to verify it. Device file links stay outside library backups. **Version history → Changes in this operation** shows the fields changed by a recorded AI edit or sync.

<a name="section-5"></a>

## Check or reconnect SillyTavern files

Open **Tavern file sync** from the collection or a work page. Choose a SillyTavern user folder containing `characters/` and `worlds/`, or select individual files. The overview reads the selected files, including character portraits. It shows the time of the check and distinguishes independent edits from conflicting edits to the same field. On desktop, **Check again** can also read already-linked files.

If another work already uses the file, the overview names its owner before you can transfer the link. For a PNG with different V2 and V3 text, select an edition to preview its fields before linking. To include new or renamed files, check the folder again on desktop or reselect it in the browser.

On a new device, restore your backup and open the readback report on the Backup page. Review the restored links and run a book’s saved dialogue cases. Full backups can include a character or world book’s last known filename and file digest. File grants, common manuscripts and model credentials stay on the device. Pick the correct file, especially if several copies match, and choose **Link this file**. Use **Review fields** to apply individual changes. The Web edition lets you download a merged copy and reselect the installed file to verify it.

---

[← Back to the project](../README.md) · [User guide](user-guide.md) · [SillyTavern sync](sillytavern-sync.md) · [Storage and backups](storage-and-backups.md) · [Troubleshooting](troubleshooting.md)
