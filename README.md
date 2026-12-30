# Drift

Review changes to Markdown notes in one place inside Obsidian. Drift compares the previous text with changes from external editors, AI agents, scripts, plugins, and synchronization tools, and lets you keep the current file, restore the original, or edit a result draft before saving.

![Drift demo](demo.gif)

## Selecting reviews and confirming renames

Use the checkbox beside a file to limit the bulk actions to selected files. With no selection, they apply to all files. The compact selection icon beside Expand/Collapse selects all files when none or some are selected; when all are selected, it clears every checkbox. Its icon and tooltip show the next action. Clearing selection returns to the all-files scope. Unresolved rename decisions and other existing safety exclusions still apply; export continues to include all eligible reviews independently of selection.

The **Word wrap** and **Word-level highlighting** icons beside the context selector toggle the same saved options as Settings. Active buttons show which options are enabled, and changes apply to all open diff panels.

Review shows **Restore original** beside the keep button. The **Open file in new tab** button in Review, or **… → Open file in new tab** in Continuous, opens the current file on disk in a new tab without applying or closing its review. It opens the current path of a confirmed rename, and is hidden for missing files. Edited review drafts remain in the comparison until explicitly saved.

Possible renames compare the saved original with the proposed destination on disk directly in Review and Continuous. The destination is read-only. Candidate scores measure similarity to the last observed version when the match was found. A destination can match that version exactly while still containing earlier edits since the saved original. If the destination matches the original, Drift shows only the path change. For multiple matches, select one explicitly, even if you prefer the first suggestion.

**Keep move** or **Keep move & edits** rechecks the exact comparison and closes the selected pair without writing notes. **Undo keep** restores the pending decision in its original list position and returns to it in Review or Continuous. A stale comparison offers **Refresh comparison**. Drafts, conflicts, competing sources or incompatible histories require further review. The inline preview has a 1 MB limit.

Use **… → Link and continue editing** to associate a compatible move while keeping its comparison open. **Advanced comparison…** opens the detailed dialog. **Treat as separate files** dismisses the suggestions for that source. Changed folder and filename segments are bold with a dashed underline for the old path and a solid underline for the new path. Both paths are selectable. Copy-path icons still copy the full paths. Confirmed renames also show the old and current paths in the file header.

**Undo association** reopens the rename decision; it does not move files. New confirmations save the pre-association review snapshots, so undo remains available after restart and later content updates. Edited drafts are preserved; editor undo/redo history remains session-only. Older renames without saved association history show a disabled Undo button with an explanation. Undo is blocked if the associated file is missing, the paths have changed, or another file/review occupies the source path. Deletion actions remain disabled until you confirm a rename again or choose **Treat as separate files**, including after a restart. Once treated separately, **Restore file** restores the old path and **Keep deletion** leaves that path deleted; neither changes the other file.

## Settings layout

Dependent controls share an indented block with a vertical divider. **High-contrast word highlighting** appears below **Word-level highlighting** only while it is enabled; hiding it preserves its value. Editor API event filters and File API child switches use the same layout. **Debug log location** is also indented beneath Debug logging, but remains available after logging is disabled so the completed log path can still be copied.

## What gets reviewed

**Review file API operations** is a master switch with three indented child settings. Turning it off hides the children and preserves their values:

- **Review file content changes** defaults on: text written through file APIs by plugins, integrations, or Obsidian. Initial file creation also follows **Review newly created files**.
- **Review file renames and moves** defaults off: includes manual renames and moves in Obsidian as well as plugin operations.
- **Review file deletions** defaults off: includes manual deletions in Obsidian as well as plugin operations.

The rename and deletion children also require **Track renames and deletions**. External filesystem operations continue to follow the existing external detection settings. Existing reviews follow ignored internal renames without adding a new original-path change. These defaults also apply when upgrading from settings that do not yet contain the child options; the saved master-switch value is retained. Editor API review remains independent.


| Setting | Default | Behavior |
| --- | --- | --- |
| Enable change detection | On | Review changes to known Markdown files. |
| Review newly created files | **Off** | New files establish a baseline and remain eligible for rename matching. Later edits are reviewed. Enable to review the initial creation too. |
| Ignore changes to empty files | Off | When enabled, the first content written to a zero-character file becomes its baseline. Whitespace is not empty. Existing reviews are preserved. This is independent of reviewing new files. |
| Review other editor changes | Off | Include typing, pasting, and changes not recognized as Editor API calls, including plugins that modify CodeMirror directly. |
| Review Editor API changes (experimental) | Off | Review programmatic calls through supported Editor API methods, including link-title formatting. This identifies a write path, not the author. |
| Review file API operations | On | Include operations through Obsidian file APIs, from plugins, integrations, or Obsidian itself. Supported Editor API calls follow **Review Editor API changes**; other editor changes follow **Review other editor changes**. |
| Review changes made while closed | On | Store local Markdown content checkpoints and compare them during the next startup. |
| Track renames and deletions (experimental) | Off | Review missing files and suggest possible renames. |

New-file events settle for 250 ms of inactivity (up to two seconds) so an empty creation event followed immediately by copied contents establishes one baseline. Edits after that settling period are reviewed.

For example, with the defaults, copying `notes.md` into the vault creates **no review**. Editing it afterward creates a content review. If the copied file is a possible destination for a missing note, it can still appear as a rename candidate. Enabling **Ignore changes to empty files** additionally skips the first fill of an empty file.

Origin detection uses editor transactions and file APIs. It cannot reliably identify every tool or distinguish an Obsidian file operation from a plugin using the same API. Unknown filesystem writes are treated as external. Disabling API review does not dismiss an existing external review: a later API write can instead mark it as needing a fresh comparison. An AI tool writing through an Obsidian API is covered by API review; one writing directly to disk is covered by external detection.

On the `experimental/programmatic-editor-reviews` branch, **Review Editor API changes (experimental)** wraps `replaceRange`, `replaceSelection`, `setValue`, and `transaction` on open Markdown editors. For example, an existing plain URL followed by an API replacement produces Original = URL and Result = Markdown link. Successive plugin replacements continue the same review and preserve edited Result drafts. The option defaults off; existing saved preferences are retained. Its event-list controls are shown only while it is enabled, with their contents preserved when hidden. The fixed, disabled toggle beside **Changes outside Obsidian** indicates that external changes are always included while global detection is enabled.

This is partial classification, not plugin attribution. Obsidian itself can call these APIs, including in response to user actions. Plugins that dispatch directly to CodeMirror, retained method references that bypass the wrappers, and calls before an editor is attached may not be recognized. A paste plugin can insert a placeholder through the API before fetching its title; that initial insertion can also be reviewed. There is no promise that every paste plugin produces a plain-URL baseline. Disabling API review does not discard an existing review.

**Treat these events as manual edits**, below the Editor API toggle, controls which transaction annotations take precedence over the API route. Defaults are `input.type`, `input.paste`, `delete`, `undo`, and `redo`, one per line. Names are case-sensitive and match dot-separated subtypes (`delete` also matches `delete.backward`); wildcards are not supported. Blank lines and duplicate names are ignored. An empty field removes all exceptions. **Restore defaults** restores the initial list; changes apply immediately and persist across restarts.

Matching changes follow **Review other editor changes (probably not needed)**. Leave that toggle off to ignore them. This covers annotated typing, ordinary paste, and Markdown list continuation; a later unannotated Better Paste transformation can still create a review against the text you pasted. Plugins supplying matching annotations also follow the other-editor toggle: this is an event filter, not a plugin blacklist. Events without an annotation do not match. Copy additional names from `userEvents` in [the debug log](docs/editor-debug.md); debug defaults off.

Wrappers mark only their synchronous call scope, support nested calls, and are restored on editor removal or plugin unload without replacing another plugin's newer wrapper. No stack inspection, vault scan, or new filesystem watcher is added. Drift also recognizes recent editor versions when delayed autosaves arrive, so an earlier URL save does not become a reverse review. Autosave matching is bounded to 64 versions and 8 Mi characters across files, with a 10-second lifetime.

The first run establishes the checkpoint; it cannot recover changes made before installation. With checkpoints enabled, subsequent startup compares the current vault against the last saved observations, including changes delivered by Dropbox while Obsidian was closed. It reuses the startup Markdown scan, with four concurrent reads. Read failures keep the previous checkpoint and saved drafts and show a retry notice. There is no additional filesystem watcher or continuous polling.

Settings and a record index are stored in the plugin's `data.json`; checkpoint text and review drafts live in separate per-note JSON records in its `state/` directory inside the vault configuration folder. No telemetry or network requests are made by Drift. If your sync tool includes that folder, it can sync this data too. Sync or back up `data.json` and `state/` together. A missing or unreadable referenced record stops plugin loading rather than discarding saved state; finish synchronization or restore the missing record, then reload Drift. Older Drift versions cannot read the new record index.

Disabling **Review changes made while closed** removes checkpoint references on the next save and cleans up their records; pending reviews and drafts remain.

Routine saves wait for five seconds without changes, so continuous typing keeps checkpoints and drafts in memory. Settings changes save immediately, and plugin unload attempts a final save. Writes remain serialized. A changed note writes only its checkpoint and/or review record plus the index; unchanged records are reused, and a save with no changes does not write. Legacy `data.json` contents migrate automatically after their replacement records have been written successfully. Obsolete records are removed only after the new index saves. A single very large note or review can still make its own record expensive to save. An abrupt process or storage failure can lose changes since the last save, including a continuous typing session; unload saves are best-effort. Checkpoints are observations, not a version history or backup.

## Review actions

The left pane shows **Original**. The right pane shows **Result (Editable)**. Restoring a block with the arrow, typing in Result, and Undo/Redo change the draft only.

| Situation | Actions |
| --- | --- |
| Content changed | **Keep current** acknowledges the file without writing. **Restore original** restores the previous contents. |
| Draft edited | **Save result** writes the draft after checking that the file has not changed again. |
| File renamed | **Keep rename** keeps its current path. **Restore original path** reverses a pure rename. For a rename with content changes, **Restore original** restores both contents and path. |
| File deleted | **Keep deletion** leaves it deleted. **Restore file** recreates the original. If a content draft existed, **Restore result** can recreate that draft. |
| File missing without deletion metadata | **Restore result**, **Restore original**, or **Discard review**. Discarding a review asks before removing its saved draft. |
| New-file review enabled | **Keep new file**, **Save result** after editing, or **Trash new file**, using Obsidian's deletion preference. |

Keeping a deletion asks before discarding an edited draft. Restoring a missing file creates missing parent folders and never overwrites an occupied path. Restoring a renamed path requires its original parent folder to exist and the destination to be free. Case-only restoration may be blocked on case-insensitive filesystems. Content writes and path changes are separate operations; a partial failure leaves the review available with an error explaining what to check. Drift uses `Vault.rename` and does not additionally update links in other notes.

Restore and Trash ask for confirmation whether invoked by mouse or keyboard. Keep and Close acknowledge the current state. Saving an edited result requires an explicit save. Bulk Keep protects edited and saved alternative drafts, including drafts in rename history.

**… → Close N unchanged** closes only the unchanged reviews in the current scope. Drift checks the files again and offers one Undo.

Overview and Continuous show the same two bulk buttons:

- **Keep N ready** keeps the current files and deletions, and never writes files. It includes unchanged files. It does not close drafts, missing files, conflicts or possible renames. With a selection or a filter, the button names the scope, for example **Keep 2 ready of 3 selected**.
- **Review N others** opens only the files that need your decision, one by one.

The **…** menu beside them contains **Close N unchanged**, **Close all without deciding…**, **Restore all originals…** and **Export diff…**. Restore shows a confirmation with the number of files, renames, deletions, new files to trash and drafts to discard. It restores original contents **and paths**. Possible renames and conflicts stay open.

If the file changes while you have an edited draft, Drift keeps the draft and shows **Review latest changes**. This starts a comparison with the latest disk text on the left and your saved draft on the right. It does not write the file. The new left side becomes the baseline for **Restore original**. Undo history resets when starting that new comparison or reloading the plugin; otherwise it survives collapsing and reopening comparisons. Draft text survives restarts, including when its file has disappeared.

Editing a note directly while an external review is pending shows a warning before discarding that review and draft. Typing-only reviews, when enabled, do not repeatedly interrupt ordinary typing.

## Renames and synchronization

Enable **Track renames and deletions (experimental)** for this workflow. Upgrades combine the previous separate rename/deletion settings: if either was enabled, the combined setting is enabled.

Confirmed Obsidian rename events move existing reviews to the new path, preserving their Original, draft, and session history. **Renamed from** retains the initial path through a chain of moves. Existing reviews follow recognized moves even when creating new lifecycle reviews is disabled. Recent candidate entries and saved suggestions also follow these events, including repeated file and folder moves, without renewing cache retention. An occupied destination cache entry or suggestion takes precedence over an incoming one. Files moved out of Markdown are removed from matching. Folder rename events migrate existing reviews and baselines without creating one review per unchanged child.

External tools can deliver a rename as deletion plus creation, in either order. Drift compares a missing file's **last known contents** with recent creations. It checks identical contents and then overlap of word-sequence fingerprints. Original and edited Result are preserved separately.

- A review shows its best candidate and either **Identical contents** or a **content similarity** percentage. This is evidence, not certainty.
- Select **Advanced comparison…** to preview **Last known contents → Candidate**. A sole candidate is previewed automatically. Alternatives are ordered by similarity.
- **Confirm rename** links the review to the already-existing destination. It does not move or modify files. A destination content review can be combined when its Original equals the source's last reviewed version and both histories are current. The combined review keeps the source Original and the destination Result; content changes remain pending. Independent destination histories and lifecycle reviews are protected.
- If a source draft needs rebasing or both reviews have edited drafts, the preview requires an explicit choice: source draft, target draft, current file, or an edited combined result. Both draft bases and originals can be inspected. A changed preview must be refreshed before retrying confirmation.
- **Undo association** restores both pre-association reviews, including their drafts, after restart as well as in the current session. Starting a latest-version comparison preserves association history and its initial Original. Editor undo/redo history is session-only. It does not move files.
- **Saved drafts…** exposes a custom combined result or later draft edits preserved when undo restores two earlier reviews. Restoring an alternative also retains the draft it replaces. These versions remain available until that review is resolved. Confirmed native moves keep the active undo binding at the current path; earlier association history is retained through successive links.
- **Treat as separate files** dismisses automatic suggestions for that missing review. **Look for matches again** reverses the dismissal. **Link to existing file…** / **Select another file…** allow manual selection for every missing review, even with rename and deletion tracking disabled. Missing reviews retain their Original and draft across restart. **Find matches in vault** searches existing Markdown files, including paths already in checkpoints; it is cancellable and reads current contents. Search skips files larger than 256 KiB and bounds fuzzy matching with the automatic fingerprint limits; manual selection remains available for larger files.
- A destination review offers **Review link…** for each source, **Treat this pair as separate**, and **Review this file separately**. The last action rejects its incoming suggestions without accepting either file's changes. Pair rejections survive refresh, restart and native target moves; other candidates remain available. **Look for matches again** clears rejections, and manual selection can still link a rejected pair. Incompatible previews explain the reason and offer pair separation instead of an unusable confirmation.

Unresolved sources and candidate reviews are excluded from **Keep / Restore** bulk actions and export, with a visible omission count. Resolve or dismiss the association first. Disabling matching does not silently accept saved associations. Duplicate/template notes require confirmation even when their contents are identical.

For a deliberate folder move, select the missing-file reviews and choose **Confirm selected renames…**. The dialog groups old → new paths by folder and shows current content similarity. Confirming links eligible pairs without accepting their content changes; each association keeps its own **Undo association**, including after restart. Multiple candidates, competing sources, edited drafts, conflicts and incompatible destination histories require individual review. Files and review versions are checked again before every association. Failures are reported per file while independent pairs continue; closing the dialog stops after the current file.

**Treat selected as separate…** rejects suggestions only for the selected missing-file reviews. It keeps originals and drafts and accepts no deletions. Afterwards, use **Keep N selected** if you want to acknowledge those deletions, or **Look for matches again** to resume matching.

Select a checkbox, then **Shift + click** another checkbox to select or clear the range between them in the current review order. The last checkbox determines whether the range is selected or cleared.

Deletions wait 500 ms so temporary replacements can settle. Delete/create saves at the same path compare the replacement against the previous baseline. A returning original with unchanged contents and no edited draft clears an obsolete review. An unconfirmed external rename round trip can still leave a review for the temporary filename; the plugin does not invent an association.

Matching uses at most eight suggestions at 80% similarity or above. Empty files are not matched; short or highly repetitive files require exact contents. Automatic fingerprints accept up to 256 Ki characters and 60,000 tokens. Recent creation candidates are bounded by 128 paths, 30 minutes since their last observation, and 2 Mi characters. Source fingerprint caching has the same count/text bounds, but **all pending missing sources are examined in batches**, including older unresolved deletions. Fingerprinting and comparison yield between batches. A visible status indicates matching in progress or candidates excluded by size/capacity limits.

If deletion arrives first, its unresolved review can match a creation delivered much later. If creation expires before deletion arrives, select it manually. Saved suggestions and a bounded list of recent creation paths/timestamps survive restart. Candidate text is reread on startup, and restarting does not renew its retention period. Subsequent edits update a candidate rather than removing it. Startup checkpoint reconciliation can identify newly present paths, but changes that leave no observable difference between checkpoints cannot be reconstructed. Large reorganizations can exceed candidate retention limits. Manual preview is limited to approximately 1 MB. See [measured performance](docs/rename-performance.md) and the [testing checklist](docs/lifecycle-testing.md).

## Display and navigation

Drift opens in a background tab by default. Enable **Focus diff tab on external change** to switch automatically. Use **Open diff viewer** to reopen it.

If a file changes and later returns to its Original, its review keeps the status **Unchanged**, including after restart. Expand it to see the explanation in a multi-file list. The comparison collapses automatically and can be expanded for inspection. **Close review** checks the current file and closes the review without writing it; if new changes arrive, the ordinary comparison reopens instead. Existing equal-text reviews also show the status, without claiming an earlier reversion that Drift did not record. Edited or saved drafts, conflicts and pending lifecycle decisions keep their normal controls.

Comparisons support collapsible unchanged regions, per-file collapse, synchronized scrolling, and a shared horizontal scrollbar. **Word wrap** is off by default. **Word-level highlighting** uses patience diff for line alignment and character diff inside changed blocks. **High-contrast word highlighting** adds red/green backgrounds with white text. Changing the diff algorithm preserves draft text and available session history. Suggestion updates preserve existing comparison editors, selection, and scroll position.

## Export a review

**Export diff** saves pending Original → Result comparisons as a unified patch without resolving reviews. The snapshot includes collapsed sections and edited drafts. Unchanged content-only reviews are omitted. Unresolved rename sources/candidates are excluded, with a visible count.

Exports are saved in the vault root. Settings provide a filename template (`drift-%Y-%m-%d_%H-%M.diff.txt`), context lines (default `3`), and readable Unicode paths (on by default). Supported filename tokens are `%Y`, `%m`, `%d`, `%H`, `%M`, `%S`, and `%%`, using local time. Folder paths are not permitted. The dialog suggests a free filename; selecting an occupied filename shows a red overwrite message, and **Export** overwrites it without another popup.

**Open after export** initially defaults on. Markdown opens in a new Obsidian tab, text in a read-only Drift tab, and other extensions through the system application. A failed open leaves the export saved.

Patches preserve viewer order, CRLF, and missing final newlines. Creation reviews use `/dev/null` as the source; tracked deletions use it as the destination. A deletion exports the deletion even if a draft remains available for recovery. Rename sections use the **current path** with uppercase warning comments: the patch does not rename files. Pure renames export metadata only. Empty-file creation/deletion uses Git metadata; use Git for those cases.

From a vault containing the Original versions:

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

Commands retain stable IDs: **Open diff viewer** and **Toggle external change detection**.

Persistence benchmark and profiling instructions: [Persistence performance](docs/persistence-performance.md).

## Ignore list

Settings → Drift → **Ignore list** accepts one file, folder or shell pattern per line. Paths containing `/` start at the vault root; names without `/` match at any depth. Folder entries include descendants. Matching is case-sensitive: `*` matches within a name, `**` crosses folders, and `?` matches one character. Blank lines and lines starting with `#` are skipped. For example:

```text
Private/note.md
Archive/
**/draft-*.md
*.tmp
Notes/day-?.md
```

Ignored paths do not create new content, creation, rename or deletion reviews, including changes found at startup. Automatic rename matching skips them. Existing reviews and drafts remain available and continue tracking their current file; manual linking/search remains available. Checkpoints still follow observed contents, so removing an entry resumes detection from the latest observed version.

## Navigate reviews

Scroll through files and comparisons in one list. The expanded file's header keeps its actions visible. Use **Previous file** and **Next file** to open another review without resolving the current one. **Top of file** returns to the header and any rename decisions. **Bottom of file** jumps to the end of the comparison.

**Previous change** and **Next change** move between changed blocks in the current expanded file without editing the draft or moving the caret. A dash before the total means you are above the first change. The counters follow the top of the visible list as you scroll.

Resolving the expanded file at the top of the list advances to the next pending file, wrapping to the first if needed. Drift goes to the first changed block unless there are review decisions such as a rename or conflict to show first. Resolving a collapsed row or using bulk actions keeps the list compact. To skip a file and leave it pending, select **Next file**.

## Close without deciding

Select **… → Close all without deciding…** to close reviews when you trust the current files, paths and deletions. With checkboxes selected, the action applies only to those reviews. The confirmation shows which comparisons will be discarded. This does not change note contents, restore deleted files or record a rename association.

Drift handles connected rename suggestions together, including multiple missing notes pointing to the same file. Both sides of a possible rename must close together. If one side is outside the files that you keep, the preview shows the pair under **Can’t close on their own**. Select **Also close linked reviews** to include the other side; this does not confirm the rename. Edited and saved drafts, conflicts and missing files needing recovery keep their groups open. A changed or unreadable file also leaves its group open. Other eligible groups can still close.

### Accept a folder

Overview and Continuous show the same status and the same main button for each file. **Keep current**, **Keep deletion**, **Keep new file** and **Close review** act immediately. A file that needs a decision shows only **Review**. Select **…** for file actions, including opening the note, restoring and reviewing linked renames.

**Keep folder** closes the reviews in one folder. It does not include subfolders. If subfolders have reviews, the **…** menu of a file also offers **Keep folder and subfolders**. Both show a preview first. This shortcut ignores checkbox selection. Scope follows the current review path, or the last path for a missing file. The vault root option covers only files directly in the root.

For a parent folder, select **Select folder** in the toolbar and search by path. Choosing a folder replaces the checkbox selection with its pending reviews. Adjust the checkboxes if needed, then select **… → Close selected without deciding…**. These actions apply once and do not change future detection.

### Resolve linked reviews

From either side of a possible rename, select **Close linked reviews without deciding…** to see the whole connected group, even across folders. One confirmation closes the group together if all its reviews are eligible. This action is independent of the checkbox selection.

If **Advanced comparison…** finds incompatible histories, the same action appears above the comparison. To preserve both histories instead, select **Treat this pair as separate**. Drift dismisses only that match and opens the destination review. Other possible links can still be reviewed. Use **Confirm rename** for compatible histories when you want to associate the paths and continue reviewing the content.

## Review modes

Open a file from **Overview** or select **Review** in the top bar to work on a single file with the file actions, pane labels, Undo and Redo pinned above the diff. Select **Overview** or **Continuous** to return to that list. Reopening the same comparison restores your scroll position. **Skip** leaves the review pending and wraps at the end. **Previous file** and **Next file** move without accepting changes. Resolving a file advances to the next pending review.

**Continuous** shows the original expandable list with the existing bulk actions, export, and sticky headers. Switching views preserves drafts and session undo history. With more than 20 pending reviews, files start collapsed so that the list opens quickly. Files you expand stay expanded when you switch views. **Expand all files** then asks for confirmation, because many open comparisons can be slow and use a lot of memory. Collapsing a file frees its editors; drafts and undo history stay, but unchanged blocks that you opened fold again.

**Overview** groups pending files by their immediate folder. The icons above the list expand or collapse all folders and select or deselect all files. They act only on files that match the current filter. Filter by path or change type. The line counts compare Original and Result and are omitted for comparisons over 128 Ki characters. A possible rename shows its similarity score instead. Select a filename or **Review** to step through the matching files. Returning to **Overview** retains your search, filter, selection, collapsed folders and scroll position.

A folder checkbox and **Keep folder…** cover the matching rows directly under that heading. Search for a folder path ending in `/` to include descendants across headings. With a filter, the buttons apply only to matching files, including files in collapsed groups. With a selection, only checked matches are included. Hidden selections stay checked and are excluded. Clear the selection to act on all matches. **Continuous** uses the entire list and its existing selection rules.

Choose **Settings → Drift → Review display → Default view** to start in a particular mode. **Automatic** opens Overview when a tab starts with five or more pending files and Continuous for smaller queues. Incoming changes never switch an open tab to another mode just because the count increased.

### Review shortcuts

With Drift active in Review or Continuous, use **J / K** for next / previous file, **N / P** for next / previous change, and **S** to skip without accepting and wrap at the end. **Esc** returns from Review to the view you came from. Click the navigation bar to leave the editor before using letter shortcuts. Disable these keys in **Settings → Drift → Review display → Review shortcuts**.

On an expanded file, **A** keeps the current version and advances. **Ctrl+Enter** (or **Cmd+Enter**) saves an edited result, including from the editor. **R** asks before restoring the original or trashing a new file. On an inline move, **A** invokes the displayed primary action. Other linked reviews open the group preview. **A** also acknowledges a clean deletion. For missing files requiring recovery, conflicts and saved drafts, use the explicit file actions.

### Undo a keep

For 60 seconds after a manual keep, select **Undo** below the list, **Undo keep** in the status bar, or run **Drift: Undo last keep**. The latest single or bulk keep can be reopened even after the tab closes. Drift checks the entire batch and leaves it closed if a file has changed or a new review overlaps it. Undo reopens comparisons without writing notes. It expires on reload and does not reverse saves, restorations or trash operations.

### Folder review policies

Right-click a folder in the file explorer or Notebook Navigator (with folder menu support) and choose **Folder review policy…**, or use **Settings → Drift → Folder review policies → Add folder**. Choose a policy and select **Save policy**. To remove an override, edit it and choose **Inherit**.

Rules apply to future changes in a vault-relative folder and its subfolders. The most specific folder wins. Rules are case-sensitive and stay at the configured path if a folder moves. The ignore list and disabled tracking options still take priority. No folders are trusted by default.

| Policy | Changes that open reviews |
| --- | --- |
| Review all tracked changes | All enabled categories, including inside a trusted parent |
| Auto-keep edits only | New files, renames and deletions |
| Review edits and new files only | Content edits and creations |
| Review renames and deletions only | Moves and deletions |
| Ignore all changes | None |

Both paths must allow rename tracking for a move to be linked. Existing pending reviews and drafts remain subject to review. Skipped content changes update the baseline silently, including changes detected on startup. They cannot be reopened with Undo keep. Rules apply regardless of who made the change.

### Diff overview scrollbar

In **Review** and **Continuous**, the right edge of a scrollable diff shows the visible portion as an outlined handle. Green **+** marks additions, red **−** marks removals and amber **±** marks replacements. Continuous includes all expanded files. Hover over a marker to see its file and change number. Select it to jump below the pinned header. Nearby changes share a marker that opens the first change. Use **Next change** for the others.

Drag the handle, click the track, or use the mouse wheel to scroll. With the scrollbar focused using Tab, use the arrow keys, Page Up, Page Down, Home or End. The track does not add a toolbar row.

### Review context lines

Use the context selector in the Continuous summary row or beside the display controls in Review. **Settings → Drift → Review display → Review context lines** offers the same choices.

- **Changes only** folds all unchanged lines outside the changed blocks.
- **±3 lines** (default) includes three unchanged lines before and after each block. Choose another preset or **Custom…** for any non-negative whole number. Overlapping context is shown once.
- **Full file** shows the entire comparison without folds.

Select an unchanged-line count in either pane to expand that gap on both sides. Select it again to fold it. The display choice and last custom count persist across reloads. Changing the context leaves the draft, undo history, and export context untouched.

Restoring a block refolds the unchanged text. Undo makes the changed block visible again. Gaps you opened manually stay open while editing. If no differences remain, the full comparison stays readable.

The mode buttons stay at the top in all views. Review opens the current filtered list. File navigation stays on the left and change navigation on the right. Continuous places bulk restore and export in **More bulk actions** (…).
