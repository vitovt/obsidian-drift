# Drift

**See what changed in your vault, and decide what stays.**

Drift shows the changes that AI agents, sync tools, scripts and other plugins make to your notes. You compare the old and the new text inside Obsidian, and then you keep the change, put back a part, or restore the old version.

[![Drift demo: compare changes, put back one part, keep a folder, undo](media/demo.gif)](media/demo.mp4)

## The problem

An AI agent works in your vault. It corrects one note, adds links to ten others, moves a file, and changes a date that was right. A sync tool or a script can do the same. Obsidian shows you only the result. You do not know which notes changed, what was there before, or that something changed at all.

## The approach

You do not have to forbid these tools. They are useful. But the vault is yours, so you must be able to see:

- **what** changed, in which notes, and when you were not looking
- **how** it was before
- **what to do** with each change: keep it, correct it, or put the old text back.

Drift does not ask who made a change, and it does not depend on one AI tool. It compares your notes with the last text that it saw.

## The solution

Drift is a review list for your vault. Each changed note goes into the list and stays there until you decide.

### See the changes

- **All sources in one list**: AI agents, external editors, scripts, sync tools, and other plugins.
- **Changes made while Obsidian was closed** are in the list at the next start.
- **Three views**: a list by folder, one file at a time, or all comparisons on one page.
- **Clear comparisons**: old and new version side by side, marked words, a map of changes, and only the lines near a change.
- **New, renamed and deleted notes**: Drift compares the text and finds the new name of a missing note (experimental, off by default).

### Decide

- **Keep** a file, a selection, a folder, or all files. Keep never changes a file.
- **Undo keep** puts the last keeps back in the list.
- **Restore this part** puts back one change and leaves the others.
- **Edit the new version** in the comparison, and save it when it is ready.
- **Restore the old version**, also for a deleted note. Drift asks first.
- **Export** the changes as a patch file.

### Choose what you see

- **Folder rules**: for example, ignore one folder, or keep text changes in it automatically.
- **Files to ignore**: files, folders and patterns.
- **Filter and search** for large lists, and **keyboard keys** for fast work.

All functions and settings are in the [guide](docs/guide.md).

## Screenshots

| | |
| --- | --- |
| ![List of changed notes by folder](media/list.png) **List**: all changed notes, by folder | ![Old and new version side by side](media/compare.png) **One by one**: put back one part with the arrow |
| ![All comparisons on one page](media/all-together.png) **All together**: all comparisons on one page | ![A note with a possible new name](media/renamed.png) **Renamed?**: Drift finds the new name |

## Installation

This version of Drift is not in the community directory of Obsidian. The Drift that you find there is the original plugin.

### With BRAT

1. Install [BRAT](https://community.obsidian.md/plugins/obsidian42-brat).
2. Open **Settings → BRAT** and select **Add beta plugin**.
3. Enter `https://github.com/vitovt/obsidian-drift`.

### Manually

1. Download `main.js`, `manifest.json` and `styles.css` from the [latest release](https://github.com/vitovt/obsidian-drift/releases/latest).
2. Copy them to `<Vault>/.obsidian/plugins/drift/`.
3. Reload Obsidian and enable **Drift** in **Settings → Community plugins**.

This version has the same ID as the original Drift, so it replaces it in the same folder. Drift works only on desktop.

## First steps

1. Enable Drift. It remembers the text of your notes. It cannot show changes from before this moment.
2. Let a tool change some notes. A **Drift** tab opens in the background.
3. Open the tab and decide. The command **Drift: Open** opens it again at any time.

Drift is not a backup and not a version history. Keep your usual backup.

## Compatibility

- **[Retroma](https://github.com/emarpiee/Retroma)**: compatible, and tested with version 3.1.1 of this theme.
- **Notebook Navigator**: you can set folder rules from its folder menu.

## Privacy

- Drift works on your computer. It makes no network requests and has no telemetry.
- Drift saves its settings, the last text of your notes and your edits in its plugin folder inside the vault. If you sync this folder, this data is synced too.
- **Files outside the vault**: only if you turn on **Settings → Drift → Advanced → Error log**, Drift writes a log to the temporary folder of your system. The log helps to find errors. It has file names and technical details, but no note text. It is off by default.
- **Clipboard**: Drift writes to it only when you select a copy button.

## Development

See [development](docs/development.md). Changes in each version are in the [release notes](release-notes/).

## Credits

The great idea behind Drift, and the first version, are by [Ryan Brown](https://github.com/ryanbbrown/obsidian-drift). [Vitovt](https://github.com/vitovt) developed it further into a tool that follows large numbers of changes and helps you to handle them.

License: [0BSD](LICENSE).
