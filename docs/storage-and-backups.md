# Quilvori · Storage and backups

[← Back to the project](../README.md) · [简体中文](zh/storage-and-backups.md)

[User guide](user-guide.md) · [SillyTavern sync](sillytavern-sync.md) · **Storage and backups** · [Troubleshooting](troubleshooting.md)

- [Preset history and pending work](#section-1)
- [Storage, backups, and updates](#section-2)

<a name="guide-storage"></a>

<a name="preset-history"></a>

<a name="section-1"></a>

## Preset history and pending work

Quilvori v1.16.5 uses **IndexedDB v7**. The database schema number, the `backupVersion: 2` JSON format and the version of a Companion pack describe different things. Back up before upgrading or switching machines. Keep the old profile separate if you still need to run an older build.

Preset snapshots have their own history. Open **More tools → Snapshot history** to compare a saved version before restoring. The list loads summaries in pages and reads a snapshot when you open it. A preset deletion checks links and offers an immediate undo for 15 seconds. The local recycle bin and your backup serve different purposes.

A pending AI proposal belongs to its library. Minimize it to continue later. After a reload, use the recovery banner in **Chat Presets**. If the source changed, compare the current version first. A live review may let you create a new preset from the earlier snapshot. A restored proposal whose source no longer matches can be read or copied without overwriting newer work.

Save important proposals before closing. If local storage is full or unavailable, temporary storage may last only for the current tab. If saving fails, copy the text while it is still visible. Replacing a library clears its pending proposal. Do not rely on the tray or a full backup to transfer an unapplied proposal to another device.

<a name="section-2"></a>

## Storage, backups, and updates

On the Backup page, choose **Verify a backup** and select a JSON file. Quilvori restores it into a temporary IndexedDB database, reads the saved content back, and runs the dialogue cases against their restored books. The report lists work and asset counts, broken links and unreadable images used by your works. If an older backup omits journal notes, plot beats, graph nodes or edges, or HTML memory, the restore preview shows how many local items a replacement would clear. Choose **Merge in** to keep content those fields omit. A failed dialogue expectation means the restored book behaved differently from the author's expectation. The report lists storage differences separately.

You can cancel the rehearsal or close its report and continue working in your daily library. To use the verified file, choose **Review restore options** and confirm the restore you want. **Verify a backup** is also available on the recovery screen if the daily library is unreadable.

Two browser tabs can save ordinary text edits to different works. If both edit the same work, choose **Review unsaved edits** beside the save status, compare the fields, and select the values to keep from this tab. After a full library replacement, export the pending tab from Backup before reopening the latest library. Snapshot restore lists missing attachments and lets you keep a current link, choose a replacement, or detach it.

Your library and revision history use IndexedDB in the current browser or desktop profile. On upgrade, Quilvori migrates the previous localStorage library and archives the original bytes in the same transaction. **Full-library backup → Download pre-migration library** retrieves that copy. Browser profiles, addresses and ports can have separate libraries. Use the same entry point each time and move your current library with backup export and restore.

> **Migration history.** The v5 and v6 steps below describe earlier releases. The current database version is v7.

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

---

[← Back to the project](../README.md) · [User guide](user-guide.md) · [SillyTavern sync](sillytavern-sync.md) · [Storage and backups](storage-and-backups.md) · [Troubleshooting](troubleshooting.md)
