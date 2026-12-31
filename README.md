# Drift

Review changes to Markdown notes in one place inside Obsidian. Drift compares the previous text with changes from external editors, AI agents, scripts, plugins, and synchronization tools, and lets you keep the file, restore the old version, or edit the new version before you save it.

![Drift demo](demo.gif)

## Select files

Use the checkboxes to choose files. The buttons above the list then use only those files. Without a selection, they use all shown files. **Shift + click** selects or clears all files between two checkboxes.

One button above the list is **Select all** if nothing is selected, and **Select none** if something is selected. **Select none** also clears files that the filter hides. The line beside it shows the numbers, for example "3 of 7 files shown · 2 selected · 1 more selected but hidden". Files that the filter hides never change. The **✕** beside **Filter** is **Show all files**. It removes the filter and the search text, and keeps your selection.

**Open file in new tab** opens the note as it is on disk. It does not change the list, and it does not include your edit in Drift. In **One by one** it is a button. In the other views it is in the **…** menu.

## Renamed files

If a file is not there and Drift finds a similar file, the status is **Renamed?**. The question mark means that you must answer. The comparison shows the old text and the new file on disk. You cannot edit the new file there.

| Answer | What happens |
| --- | --- |
| **Yes, keep** | Both files leave the list. Files on disk do not change. **Undo keep** puts them back. |
| **Yes, compare** | The two files become one file in the list. Then you can edit, restore or keep it. |
| **No, different files** | Drift does not suggest this pair again. Each file has its own status. |
| **Choose another file…** | You choose the new name yourself. |
| **Ask again** | You change your answer. Files on disk do not change. |

**Yes, keep** and **No, different files** are above the comparison, for the old file and for the new file. The other answers are in the **…** menu. If two or more files are similar, first choose the new name. If the file changed during the comparison, the button is **Compare again**.

**Yes, keep** is not possible while you have an edit that is not in the file, or if the file changed again. Then the button is **Yes, compare**. Drift compares files up to 1 MB. The changed parts of a name are bold. Icons beside the names copy the full paths.

**Ask again** also works after a restart. Your edits are safe, but the undo history of the editor is not saved. It is not in the menu if the rename is from an older version of Drift that did not save the two files.

## Settings

Common settings are at the top. Rare settings are in **Advanced**. Some settings have more settings below them, with a line at the left side. These are visible only while the main setting is on. If you turn it off, Drift keeps their values.

| Setting | Default | What it does |
| --- | --- | --- |
| Track changes | On | Shows changes to known Markdown notes. While it is on, changes from outside Obsidian are always included. |
| Show changes made while Obsidian was closed | On | Saves a copy of your notes and compares them at the next start. |
| Files to ignore | Empty | See [Files to ignore](#files-to-ignore). |
| Folder rules | None | See [Folder rules](#folder-rules). |
| Show new files | **Off** | Shows a new note in the list when it appears. If it is off, Drift shows only later changes to the note. A new note can still be the new name of a missing note. |
| Show renamed and deleted files (experimental) | Off | Shows missing notes and asks if a note was renamed. |
| Ignore the first text in an empty file | Off | The first text in a file with zero characters does not open a comparison. A space is also a character. Files that are in the list stay there. This setting does not depend on **Show new files**. |

These settings are in **Advanced**:

| Setting | Default | What it does |
| --- | --- | --- |
| Show changes made by plugins | On | Includes changes through the file API of Obsidian: by plugins, by connected tools, or by Obsidian itself. |
| — Text changes | On | Text that is written to files. For new files, **Show new files** must also be on. |
| — Renamed and moved files | Off | Also includes what you rename and move in Obsidian. **Show renamed and deleted files** must also be on. |
| — Deleted files | Off | Also includes what you delete in Obsidian. **Show renamed and deleted files** must also be on. |
| Show changes that plugins make in an open note (experimental) | Off | Includes changes through the Editor API, for example a plugin that adds the title of a link. |
| — Count these events as my typing | List | See below. |
| Show my own typing | Off | Includes typing, pasting, and all changes in the editor that Drift does not recognise as Editor API calls. |
| Keeps that you can undo | 10 | How many keeps **Undo keep** can put back, from 1 to 50. See **Undo a keep** below. |
| Error log | Off | Writes a log for a bug report. It contains file names, but no note text. **Copy location** also works after you turn the log off. |

If you rename a file that is in the list, it stays in the list with its new name, also if renamed files are not shown.

New-file events settle for 250 ms of inactivity (up to two seconds) so an empty creation event followed immediately by copied contents establishes one baseline. Edits after that settling period are reviewed.

For example, with the defaults, copying `notes.md` into the vault creates **no review**. Editing it afterward creates a content review. If the copied file is a possible destination for a missing note, it can still appear as a rename candidate. Enabling **Ignore the first text in an empty file** additionally skips the first fill of an empty file.

Origin detection uses editor transactions and file APIs. It cannot reliably identify every tool or distinguish an Obsidian file operation from a plugin using the same API. Unknown filesystem writes are treated as external. Disabling API review does not dismiss an existing external review: a later API write can instead mark it as needing a fresh comparison. An AI tool writing through an Obsidian API is covered by API review; one writing directly to disk is covered by external detection.

On the `experimental/programmatic-editor-reviews` branch, **Show changes that plugins make in an open note (experimental)** wraps `replaceRange`, `replaceSelection`, `setValue`, and `transaction` on open Markdown editors. For example, an existing plain URL followed by an API replacement gives the URL as the old version and the Markdown link as the new version. Successive plugin replacements continue the same review and preserve your edits in Drift. The option defaults off; existing saved preferences are retained. Its event-list controls are shown only while it is enabled, with their contents preserved when hidden.

This is partial classification, not plugin attribution. Obsidian itself can call these APIs, including in response to user actions. Plugins that dispatch directly to CodeMirror, retained method references that bypass the wrappers, and calls before an editor is attached may not be recognized. A paste plugin can insert a placeholder through the API before fetching its title; that initial insertion can also be reviewed. There is no promise that every paste plugin produces a plain-URL baseline. Disabling API review does not discard an existing review.

**Count these events as my typing**, below this setting, controls which transaction annotations take precedence over the API route. Defaults are `input.type`, `input.paste`, `delete`, `undo`, and `redo`, one per line. Names are case-sensitive and match dot-separated subtypes (`delete` also matches `delete.backward`); wildcards are not supported. Blank lines and duplicate names are ignored. An empty field removes all exceptions. **Use default list** restores the initial list; changes apply immediately and persist across restarts.

Matching changes follow **Show my own typing**. Leave it off to ignore them. This covers annotated typing, ordinary paste, and Markdown list continuation; a later unannotated Better Paste transformation can still create a review against the text you pasted. Plugins supplying matching annotations also follow **Show my own typing**: this is an event filter, not a plugin blacklist. Events without an annotation do not match. Copy additional names from `userEvents` in [the error log](docs/editor-debug.md), which is off by default.

Wrappers mark only their synchronous call scope, support nested calls, and are restored on editor removal or plugin unload without replacing another plugin's newer wrapper. No stack inspection, vault scan, or new filesystem watcher is added. Drift also recognizes recent editor versions when delayed autosaves arrive, so an earlier URL save does not become a reverse review. Autosave matching is bounded to 64 versions and 8 Mi characters across files, with a 10-second lifetime.

The first run establishes the checkpoint; it cannot recover changes made before installation. With checkpoints enabled, subsequent startup compares the current vault against the last saved observations, including changes delivered by Dropbox while Obsidian was closed. It reuses the startup Markdown scan, with four concurrent reads. Read failures keep the previous checkpoint and saved drafts and show a retry notice. There is no additional filesystem watcher or continuous polling.

Settings and a record index are stored in the plugin's `data.json`; checkpoint text and review drafts live in separate per-note JSON records in its `state/` directory inside the vault configuration folder. No telemetry or network requests are made by Drift. If your sync tool includes that folder, it can sync this data too. Sync or back up `data.json` and `state/` together. A missing or unreadable referenced record stops plugin loading rather than discarding saved state; finish synchronization or restore the missing record, then reload Drift. Older Drift versions cannot read the new record index.

Disabling **Show changes made while Obsidian was closed** removes checkpoint references on the next save and cleans up their records; pending reviews and drafts remain.

Routine saves wait for five seconds without changes, so continuous typing keeps checkpoints and drafts in memory. Settings changes save immediately, and plugin unload attempts a final save. Writes remain serialized. A changed note writes only its checkpoint and/or review record plus the index; unchanged records are reused, and a save with no changes does not write. Legacy `data.json` contents migrate automatically after their replacement records have been written successfully. Obsolete records are removed only after the new index saves. A single very large note or review can still make its own record expensive to save. An abrupt process or storage failure can lose changes since the last save, including a continuous typing session; unload saves are best-effort. Checkpoints are observations, not a version history or backup.

## Review actions

The left side shows the **Old version**. The right side shows the **New version**, and you can edit it. The arrow beside a change (**Restore this part**) puts the old text back in the new version. Drift does not write to the file until you select **Save my edit**.

Each file has one status. If the status has a question mark, you must answer. The other files are ready to keep.

| Status | Actions |
| --- | --- |
| **Changed**, **Renamed** | **Keep**: the file stays as it is now. **Restore old version**: the old text, name and place come back. |
| **New file** | **Keep**, or **Move to trash**. Obsidian's setting for deleted files applies. |
| **Deleted** | **Keep deleted**, or **Restore old version**: Drift creates the file again. |
| **No difference** | **Keep**. The file changed, but it is now the same as the old version. |
| **Renamed?** | See [Renamed files](#renamed-files). |
| **Deleted?** | The file is not there, but Drift did not see the deletion, or you have an edit of this file. **Keep deleted**, or **Restore old version**. |
| **Save my edit?** | You changed the text in Drift, but it is not in the file. **Save my edit** writes it to the file. |
| **Compare again?** | The file changed after you edited it in Drift. **Compare again** shows the file as it is now beside your edit. |

**Keep** never changes a file, so it does not ask first. You can undo it with **Undo keep**. If the file changed again and the new text was not on the screen, the file stays in the list and shows the new text. **Keep deleted** asks only if you have an edit that will be lost. **Restore old version** and **Move to trash** change a file, so they always ask first. For a deleted file, the **…** menu also has **Restore new version** if its last text was different.

Restoring a deleted file also creates its folders, and never replaces another file. To restore an old name, the old folder must be there and the old name must be free. Some systems do not allow a restore if only capital letters are different. Drift changes the text and the name in two steps. If one step does not work, the file stays in the list with a message. Drift does not update links in other notes.

Above the list there are two buttons:

- **Keep N files** keeps the files without a question. N is always the number of files that Drift will keep.
- **Compare N files** opens the files with a question, one by one.

If you select files or use a filter, the buttons use only those files. The **…** menu beside them has **Restore old versions (N)…** and **Export changes…**. Before a restore, Drift shows how many files come back, get their old name or go to the trash, and how many edits will be lost. Files with the status **Renamed?** or **Compare again?** do not change.

**Compare again** does not write to the file. The file as it is now becomes the old version, and your edit stays on the right. This starts a new undo history. Your edits stay after a restart, also if the file is not there.

If you edit a note that is in the Drift list, Drift warns you before your edit in Drift is lost. If the list shows only your own typing, there is no warning.

## Renames and synchronization

Enable **Show renamed and deleted files (experimental)** for this workflow. Upgrades combine the previous separate rename/deletion settings: if either was enabled, the combined setting is enabled.

Confirmed Obsidian rename events move existing reviews to the new path, preserving the old version, your edit, and the session history. Drift keeps the initial path through a chain of moves. Existing reviews follow recognized moves even when creating new lifecycle reviews is disabled. Recent candidate entries and saved suggestions also follow these events, including repeated file and folder moves, without renewing cache retention. An occupied destination cache entry or suggestion takes precedence over an incoming one. Files moved out of Markdown are removed from matching. Folder rename events migrate existing reviews and baselines without creating one review per unchanged child.

External tools can deliver a rename as deletion plus creation, in either order. Drift compares a missing file's **last known contents** with recent creations. It checks identical contents and then overlap of word-sequence fingerprints. The old version and your edit are preserved separately.

- The number, for example **93% similar** or **100% same text**, compares the last text that Drift saw with the new file. It is a sign, not a proof.
- **Yes, compare** joins the two files in the list. The old version comes from the missing file. The new version is the file on disk. If you edited one or both files in Drift, a popup asks which text to use.
- Drift cannot join two files if the new file has other changes in the list, for example its own rename. Then a popup tells you the reason, and **Yes, keep** and **No, different files** work.
- **Choose another file…** works for every missing file, also if rename tracking is off. **Find similar files** reads all Markdown files in the vault, except files larger than 256 KiB. You can choose a larger file yourself.
- After **Ask again**, Drift saves your later edits of the joined file. **My saved edits…** shows them until the file leaves the list. **Use this edit** does not change the file.

Files with the question **Renamed?** are not part of **Restore** and export for many files. **Keep** for many files shows them in a dialog first.

To answer for many files, use the **…** menu above the list. It uses the selected files, or all shown files:

- **Yes, keep N renames…** shows all pairs of old and new names, by folder. One click keeps them, and one **Undo keep** puts them back. Pairs with a question stay in the list: two or more similar files, an edit, or a file that changed.
- **No, different files (N)…** also shows the files first. It does not keep the deletions.

Deletions wait 500 ms so temporary replacements can settle. Delete/create saves at the same path compare the replacement against the previous baseline. A returning original with unchanged contents and no edited draft clears an obsolete review. An unconfirmed external rename round trip can still leave a review for the temporary filename; the plugin does not invent an association.

Matching uses at most eight suggestions at 80% similarity or above. Empty files are not matched; short or highly repetitive files require exact contents. Automatic fingerprints accept up to 256 Ki characters and 60,000 tokens. Recent creation candidates are bounded by 128 paths, 30 minutes since their last observation, and 2 Mi characters. Source fingerprint caching has the same count/text bounds, but **all pending missing sources are examined in batches**, including older unresolved deletions. Fingerprinting and comparison yield between batches. A visible status indicates matching in progress or candidates excluded by size/capacity limits.

If deletion arrives first, its unresolved review can match a creation delivered much later. If creation expires before deletion arrives, select it manually. Saved suggestions and a bounded list of recent creation paths/timestamps survive restart. Candidate text is reread on startup, and restarting does not renew its retention period. Subsequent edits update a candidate rather than removing it. Startup checkpoint reconciliation can identify newly present paths, but changes that leave no observable difference between checkpoints cannot be reconstructed. Large reorganizations can exceed candidate retention limits. Manual preview is limited to approximately 1 MB. See [measured performance](docs/rename-performance.md) and the [testing checklist](docs/lifecycle-testing.md).

## Display and navigation

Drift opens in a background tab by default. Enable **Go to Drift when a file changes** to switch automatically. Use the command **Drift: Open** to open it again.

If a file changes and later gets its old text back, it stays in the list with the status **No difference**, also after a restart. **Keep** removes it from the list. If the file changes again, the comparison comes back.

A comparison folds the lines without changes. If a line is too long, one scroll bar moves both versions sideways. The **Display** menu has **Wrap long lines** and **Mark changed words**. The settings have the same names. Both are off by default. They do not change your edits.

## Export changes

**Export changes…** saves the list as a patch file (unified diff). The files stay in the list. The export has your edits, and also the files whose comparison is hidden. It does not have files with the status **No difference**. Files with the status **Renamed?** are not included, and the window shows their number.

Drift saves the file in the main folder of the vault. You can change the file name. If the file exists, a red text tells you that Drift will replace it. In the settings you can set the default file name (`drift-%Y-%m-%d_%H-%M.diff.txt`), the nearby lines (`3`) and how to write names with special letters. The date codes are `%Y`, `%m`, `%d`, `%H`, `%M`, `%S`, and `%%` for a percent sign.

With **Open after export**, Obsidian opens `.md` files, Drift opens `.txt` files, and your system opens other files.

Patches preserve viewer order, CRLF, and missing final newlines. Creation reviews use `/dev/null` as the source; tracked deletions use it as the destination. A deletion exports the deletion even if a draft remains available for recovery. Rename sections use the **current path** with uppercase warning comments: the patch does not rename files. Pure renames export metadata only. Empty-file creation/deletion uses Git metadata; use Git for those cases.

In a vault with the old versions:

```sh
git apply --check drift-2026-10-02_14-05.diff.txt
git apply drift-2026-10-02_14-05.diff.txt
# For ordinary text hunks, GNU patch is also supported:
patch -p1 < drift-2026-10-02_14-05.diff.txt
```

For zero-context exports, add `--unidiff-zero` to Git commands. Exports cover pending reviews, not every file in the vault or a complete backup.

## Installation and development

Install Drift from the [Obsidian community plugin directory](https://community.obsidian.md/plugins/drift), or download `main.js`, `manifest.json`, and `styles.css` from a release into `<Vault>/.obsidian/plugins/drift/` and enable it in **Settings → Community plugins**. This experimental branch must be built locally to use its unreleased features.

```sh
npm ci
npm run build
npm run lint
npm run test:review
npm run test:diff
npm run test:export
npm run bench:rename
```

Copy the three plugin files into a disposable test vault and reload Drift. `npm run dev` watches sources, but copying and reloading are still required. Generated `main.js` and dependencies are excluded from Git. Export tests require Git and GNU patch.

End-to-end tests launch a separate Obsidian profile; see [test environment notes](e2e/LEARNINGS.md). Manual Dropbox testing requires another device and is listed separately in the checklist.

The commands are **Drift: Open**, **Drift: Track changes: turn on or off** and **Drift: Undo keep**. Their IDs do not change, so your own keys continue to work.

Persistence benchmark and profiling instructions: [Persistence performance](docs/persistence-performance.md).

## Files to ignore

**Settings → Drift → Files to ignore** accepts one file, folder or shell pattern per line. Paths containing `/` start at the vault root; names without `/` match at any depth. Folder entries include descendants. Matching is case-sensitive: `*` matches within a name, `**` crosses folders, and `?` matches one character. Blank lines and lines starting with `#` are skipped. For example:

```text
Private/note.md
Archive/
**/draft-*.md
*.tmp
Notes/day-?.md
```

Ignored paths do not create new content, creation, rename or deletion reviews, including changes found at startup. Automatic rename matching skips them. Existing reviews and drafts remain available and continue tracking their current file; manual linking/search remains available. Checkpoints still follow observed contents, so removing an entry resumes detection from the latest observed version.

## Views

| View | Use it to |
| --- | --- |
| **List** | See all files in a list, by folder. You can find, filter and select files, and keep a full folder. |
| **One by one** | See one file at a time. |
| **All together** | See all comparisons on one page. |

The first row is the same in all views: the three views, **Find**, **Filter** and **Undo keep**. **Filter** shows one status, for example **Renamed?**, and the number of files for each status. The search and the filter stay when you change the view. The second row has the tools of the view: files at the left, then changes, then **Display** and the buttons for many files. In a narrow tab, some buttons show only an icon. Point at the icon to see its name.

All views show the same status and the same buttons for a file. Your edits, the selection and the scroll position stay when you change the view. In **One by one**, **Esc** goes back to the view before.

**List** shows for each file the number of added and removed lines, for example **+3 −1**, or how similar a renamed file is. It does not count lines in files with more than 128,000 characters together. The icons above the list are **Open all folders**, **Close all folders** and **Select all**. **Find** also accepts a folder: type `Work/` to see all files in Work and its subfolders. **Compare** opens the file in **One by one**, with only the files that the filter shows.

In **All together** the current file has a colour and a line at the left side. "File 3 of 7", **Previous file** and **Next file** use this file. A file becomes current if you open it or go to it. If it is no longer on the screen, the first file on the screen is current. The list always fills the screen, so the last files can stay in the lower part.

**All together** starts with hidden comparisons if there are more than 20 files, because many open comparisons are slow. Click a file to show or hide its comparison. **Show all comparisons** asks first if there are more than 20 files. If you hide a comparison, your edit and its undo history stay.

**Settings → Drift → Start with** sets the view at the start. **Automatic** uses **List** for five or more files, and **All together** for fewer. New changes do not change the view of an open tab.

### Move between files and changes

**Previous file** and **Next file** do not make a decision. The file stays in the list. **Previous change** and **Next change** go to the parts that changed. The counter shows "3 changes" at the start, and "Change 1 of 3" after you go to a change. This change has a stronger colour and a line at its left side, in both versions. **Go to top** and **Go to bottom** stay in the same file.

After a decision in **One by one**, or for the open file at the top of **All together**, Drift goes to the next file. If a file has a question about its name, Drift shows the question first.

## Keep many files

The number on a button is exactly the number of files that leave the list. If a button has **…** at the end, a dialog opens first, because the click also does something that the button does not say.

| Button | It is for |
| --- | --- |
| **Keep folder (N)** or **Keep folder…** | The files in one folder, without subfolders. The checkboxes are ignored. |
| **Keep folder and subfolders…** | Also the files in all subfolders. It is in the **…** menu, only if subfolders have files. |
| **Keep N files** or **Keep selected…** | The files that you selected. |
| **Keep all…** or **Keep shown files…** | All files in the list, or the files that the filter shows. |

In **List** the folder buttons are on the folder row. In **All together** they are in the **…** menu of each file.

The dialog opens if there are possible renames, and always for all files or subfolders. It shows:

- the files without a question, by folder
- each possible rename as "old name → new name". Both files leave the list, also if one of them is in another folder
- the files without one clear match. Only these files leave the list, not the similar files in other folders
- the files that stay in the list, for example because they have your edit
- the calculation, for example "1 file + 7 renames × 2 files = 15 files leave the list".

**Keep only N files** keeps only the files without a question. Files on disk never change, and you can undo it. If a file changes while the dialog is open, it stays in the list.

To select a folder first, use **Select a folder** in the **…** menu above the files in **All together**. If subfolders have files, the list shows two choices: "Work" and "Work and subfolders". Your choice replaces the checkbox selection.

### Keyboard keys

In **One by one** and **All together** you can use these keys. Click outside the text first, because letters go into the text while you edit. You can turn the keys off in **Settings → Drift → Keyboard keys**.

| Key | Action |
| --- | --- |
| **J** / **K** | Next file / previous file |
| **N** / **P** | Next change / previous change |
| **A** | **Keep**, **Keep deleted** or **Yes, keep** |
| **R** | **Restore old version** or **Move to trash**. Drift asks first. |
| **Ctrl+Enter** (Mac: **Cmd+Enter**) | **Save my edit**, also while you edit |
| **Esc** | Go back from **One by one** |

If a key does not work for the file, Drift tells you to use the buttons.

### Undo a keep

**Undo keep** is in the top row of the Drift tab, in all views. Each click puts back one more keep, from the newest to the oldest. A folder keep is one click. Point at the button to see what it will put back. The button is gray if there is no keep to undo.

After each keep, a popup also shows the button for 10 seconds at the bottom of the Drift tab. The popup stays if you open another tab. If the last file leaves the list, the Drift tab closes. Then use the popup, or open Drift again: the button is in the empty tab. There is also a command, **Drift: Undo keep**.

Undo puts comparisons back in the list. It never writes to a file. Drift first compares the text of all files of that keep. If one of them changed, Drift tells you its name and changes nothing, and the next click undoes the keep before it. A file that was changed and then changed back to the same text is not a problem.

Drift remembers the last 10 keeps. To change the number, use **Settings → Drift → Advanced → Keeps that you can undo** (1 to 50). Drift forgets all keeps when you reload Drift or close Obsidian. **Undo keep** does not undo **Save my edit**, **Restore old version** or **Move to trash**.

### Folder rules

To set a rule, right-click a folder in the file list of Obsidian or in Notebook Navigator (with folder menu support) and select **Folder rule…**. You can also use **Settings → Drift → Folder rules → Add folder**. Choose a rule and select **Save rule**. To remove a rule, choose **Same as the folder above**.

A rule is for new changes in the folder and its subfolders. The rule of the nearest folder is used. Drift compares capital and small letters in folder names. If you move the folder, the rule stays at the old path. **Files to ignore** and the main settings are stronger than a rule. At first, no folder has a rule.

| Rule | What Drift shows |
| --- | --- |
| Show all changes | All changes that the main settings allow, also inside a folder with another rule |
| Keep text changes automatically. Show the rest | New, renamed and deleted files |
| Show text changes and new files | Text changes and new files |
| Show renamed and deleted files | Renamed and deleted files |
| Ignore | Nothing |

To join a renamed file, the rules of the old and the new folder must both show renamed files. Files that are in the list stay there, with your edits. Drift remembers the text that a rule skipped, also at the start, so it does not show it later. **Undo keep** does not work for these changes. It is not important who made the change.

### Map of changes

The bar at the right side of the comparison is a map. Green **+** is added text, red **−** is removed text, and amber **±** is changed text. Select a mark to go to the change. If changes are near each other, they have one mark, and it goes to the first change. The outlined part shows where you are. You can drag it, or use the mouse wheel, the arrow keys, Page Up, Page Down, Home and End.

### Nearby lines

Open **Display → Nearby lines**. This list sets how many lines Drift shows around each change. The default is **3 nearby lines**. **0 nearby lines** shows only the changes. **All lines** shows the full file. **Other number…** accepts any number from 0.

Select "N lines without changes" to show these lines on both sides. Select it again to hide them. Drift saves your choice. It does not change your edits or the export.

If you restore a part, its lines fold again, and undo shows them again. Lines that you opened stay open while you edit.
