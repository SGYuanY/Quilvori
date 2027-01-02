# Quilvori · Troubleshooting

[← Back to the project](../README.md) · [简体中文](zh/troubleshooting.md)

[User guide](user-guide.md) · [SillyTavern sync](sillytavern-sync.md) · [Storage and backups](storage-and-backups.md) · **Troubleshooting**

- [Preset and Companion checks](#section-1)
- [Troubleshooting](#section-2)
- [Tests and source layout](#section-3)
- [Contributing](#section-4)
- [License](#section-5)

<a name="guide-help"></a>

<a name="section-1"></a>

## Preset and Companion checks

- **A rule is missing from the outgoing context.** In **Inspect context**, select the same scope and trigger. Check group exclusions, the enabled flag, local-only status and whether the block is in that scope’s order. Marker text comes from the selected works.
- **An old tab reports a changed library.** Preserve any unsaved text or download the pending copy. Reopen the current library before retrying. Never clear browser data as a first step.
- **Only one batch failed.** Check the associated message and model limits. Retry that batch, split it if offered, or continue with the completed batches. Review the affected fields before applying. A new request can incur another charge.
- **The preset saved but is not active in SillyTavern.** Refresh the list, verify the saved name and choose the activation action. For a v2 pack, check the installed Companion version.
- **An export looks different.** Check the removal report, local-only blocks and the original file on the destination device. Keep a backup of your local copy before importing an update.

For profile migration or a damaged library, start with [backup verification](storage-and-backups.md).

<a name="section-2"></a>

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

<a name="section-3"></a>

## Tests and source layout

```bash
npm run validate
npm run typecheck
```

`npm run validate` checks JavaScript syntax, typed formats, restore and work-tracking logic, generated browser scripts, and the behavior tests. `npm run typecheck` runs standalone TypeScript verification across all typed modules (`src/formats/`, `src/image/`, `src/model/`, `src/story/`, `src/work/`, etc.). After editing source modules, run `npm run build:formats`. CI uses Node.js 22 and 24 on Ubuntu and Windows.

Tests use sample data and mock interfaces rather than paid model calls. They cover format round trips, folder deduplication, lossless moves, metadata organization, editable scope, optional blanks, stale previews, apply/undo, evidence, transport protocols, reasoning parameters, locales, page palettes, attribution sanitization, resource catalogs, and bounded wallpaper imports.

`js/` contains the interface, library model, and AI workflows; `electron/` supplies the desktop file bridge; `css/` contains styles; `test/` contains automated checks. The web app uses regular scripts without a bundler.

<a name="section-4"></a>

## Contributing

Read [CONTRIBUTING.md](../CONTRIBUTING.md) for setup, validation, translation keys, data-preservation expectations, and resource attribution. Commit messages and pull-request titles/descriptions are written in English.

<a name="section-5"></a>

## License

Quilvori is licensed under the **GNU General Public License, version 3 only** — SPDX identifier **GPL-3.0-only**. Read the complete [LICENSE](../LICENSE), the scope and history in [LICENSING.md](../LICENSING.md), and the attribution and third-party notices in [NOTICE](../NOTICE).

You may use, modify, and redistribute the application, including commercially. When you distribute covered modified versions, the covered derivative work must remain under GPLv3; retain the required notices and provide the Corresponding Source as required by the license. Private modifications do not create a general obligation to post source code publicly. No additional noncommercial restriction is imposed.

Earlier revisions distributed under MIT retain their original grants; this license change does not revoke those rights. The current release uses GPL-3.0-only, not an “or later” option. See [licensing history](../LICENSING.md) for the distinction.

Third-party fonts, artwork, and referenced resource works keep their own terms. Bundled Sarasa fonts have a separate [font license](../fonts/OFL-Sarasa.txt). Resource preview images are **not licensed under the application's GPLv3 license**, and no general external redistribution license was found in the reviewed author posts. See [resource preview attribution](../img/resources/ATTRIBUTION.md) for creator credits, original posts, and recorded status. The project license does not grant additional rights to redistribute those works.

---

[← Back to the project](../README.md) · [User guide](user-guide.md) · [SillyTavern sync](sillytavern-sync.md) · [Storage and backups](storage-and-backups.md) · [Troubleshooting](troubleshooting.md)
