# Lifecycle review testing

Use a disposable vault. Run `npm run build`, copy `main.js`, `manifest.json`, and `styles.css` into `.obsidian/plugins/drift/`, and reload Drift. Do not copy plugin `data.json` from a different vault.

## Defaults and copied files

1. Leave **Show new files** off. Copy a nonempty Markdown file into the vault from outside it: no creation review should appear.
2. Edit that file externally: expect the old version to contain the copied text and the new version to contain the edit.
3. Enable **Show renamed and deleted files (experimental)**. Move a known file externally: the new path remains eligible for matching even though new-file reviews are off.
4. Enable **Show new files** and copy another file: expect **Keep** and **Move to trash**. Edit the new version and expect **Save my edit**. Keeping it must not change its modification time.
5. Test an empty creation with both settings combinations. **Ignore the first text in an empty file** only suppresses the first fill of an empty baseline without a pending review; it does not control initial creation reviews.

## Edits and replacement saves

1. Modify an existing file externally. **Keep** acknowledges it without writing. If the file changed again and the new text is not on the screen, **Keep** shows the new text and the file stays in the list. **Restore old version** restores its previous content.
2. Delete and recreate a known path quickly with different text, as an atomic-save editor might: expect a content review, not a silently replaced baseline.
3. Edit the new version, restore a block, and use Undo/Redo. The disk must not change until **Save my edit**.
4. Update the file externally while a draft exists. **Compare again** must retain the draft and use current disk text as the new comparison baseline.
5. Change the file again immediately before saving/restoring: the operation must refuse to overwrite the new version and retain the review.

## Origins

1. With **Show my own typing** off, type and wait for autosave: no new review.
2. With **Show changes made by plugins** on, write via `vault.modify`, frontmatter APIs, or a connected AI tool: expect review for both open and closed notes.
3. Turn API review off and repeat: no new review. If an external review already existed, the API write must not silently dismiss it.
4. Enable typing review: typing should be included without repeated edit-warning prompts for an untouched typing review.
5. Recognized moves must keep existing reviews usable even with detection or lifecycle creation disabled. API-origin classification includes in-app file operations; test this separately from typing.
6. With **Show my own typing** off and **Show changes that plugins make in an open note (experimental)** on, enter a URL, then replace it through `editor.replaceRange`: expect URL → Markdown link. Wait for autosaves and verify the direction stays correct. Test with Auto Link Title too: its initial API insertion/placeholder may also become part of the review.
7. Repeat with the Editor API option off: no new review from supported editor methods. File API review remains independent. Confirm ordinary keyboard typing stays excluded when other editor changes are off.
8. Exercise nested `replaceSelection`/`replaceRange`, `setValue`, and `transaction`; test several notes and split editors, switching files, closing/reopening leaves, and reloading Drift. Direct CodeMirror edits follow the other-editor setting.
9. Make an edit of the new version, then let another editor API replacement occur: retain the draft and mark a conflict. Check Undo/Redo and ordinary paste with the real plugins you use; Obsidian's own Editor API calls may also be included.
10. A pre-existing incorrect, unedited reverse review can be dismissed with **Keep**, which retains the current disk contents.

## Renames and decisions

1. Rename a known file with `mv`. Expect **Renamed?** and its best candidate. Preview and confirm: the file must not be written or moved by confirmation.
2. Repeat with small content edits. The preview uses last known contents; the subsequent review preserves the old version.
3. Create duplicate/template destinations. Scores indicate similarity; no association happens without confirmation.
4. Edit the new version before moving. Confirm the association: draft and available Undo/Redo survive. Select **Ask again**, then **Yes, compare** again. Later edits must survive **Ask again**.
5. Select **No, different files**, then **Ask again**. The answer must be reversible. Test manual selection too.
6. Change a candidate after preview: confirmation must request a fresh preview. An independently edited destination review must not be discarded.
7. For pure renames, test **Keep** and **Restore old version**. For renames plus edits, **Restore old version** must restore both contents and initial path; **Save my edit** keeps the current path.
8. Occupy the original path: restoration must fail before changing content. Test a missing original folder and case-only rename on applicable filesystems.
9. Rename a folder: existing review objects and drafts follow it. Exceed 128 missing sources and verify older sources still get examined. Large creation batches show matching-limit feedback.
10. Rename out and back. The original-path review clears when its content is unchanged and no draft remains. Without confirmed identity, a temporary-path deletion review may remain.

## Missing files and deletions

1. Delete a known note. After the settling delay, inspect **Keep deleted** and **Restore old version**.
2. Delete a note with an edited draft. Test **Save my edit**, **Restore old version**, and the discard warning on **Keep deleted**.
3. With lifecycle tracking off, make a draft, remove its file, and restart. The draft must remain recoverable as a missing-file review.
4. Use **Restore new version** or **Restore old version** directly, without a permission checkbox. Missing parent folders should be recreated. **Keep deleted** must say that your edit will be lost.
5. Recreate the path with other contents before restoring: never overwrite it silently.

## Startup, sync and persistence

1. The first run establishes a baseline without opening reviews for existing notes.
2. With **Show changes made while Obsidian was closed** on, disable Drift, edit an existing file, add a new one, and rename/delete a known file. Re-enable Drift: expect offline edits and enabled lifecycle reviews. New-file review still follows its own setting.
3. Repeat with an edited draft pending: preserve the draft and mark a conflict if disk content changed.
4. Test a read failure during startup: retain the checkpoint and draft and show a retry notice.
5. Turn checkpoint recording off and save settings: stored checkpoints should be removed while pending reviews remain.
6. Deliver deletion before creation with a long delay, then creation before deletion within the retention window. Both should suggest a match. After the creation window expires, manual selection remains available.
7. **Two-device Dropbox test:** edit and rename offline on another device, then synchronize while Drift is running; repeat while Obsidian is closed and reopen it. Include duplicates, folder moves, and delete/create replacement saves. Verify local results and remote propagation separately. Automated filesystem tests do not validate Dropbox's actual event delivery.

## Bulk actions and export

1. Prepare ordinary edits, an edited draft, a pure rename, rename plus edits, a deletion, an optional new-file review, and an unresolved rename.
2. Check visible counts. **Keep all…** shows every file, rename and total first. It writes nothing, and drafts, missing recovery files and conflicts stay in the list. A rename closes with both files or not at all.
3. **Restore old versions (N)…** previews affected files, new files to trash, renames, deletions, and drafts to discard. Cancel must change nothing. Confirm restores both content and paths consistently.
4. Resolve an ambiguous association while a bulk operation runs: excluded or changed reviews must not be applied under a stale decision.
5. Export collapsed and expanded reviews. Check ordering, creation/deletion `/dev/null` paths, uppercase rename warnings, and omitted-association counts. Deletion export does not export a saved recovery draft.
6. Apply exports with Git and GNU patch in a separate fixture directory. Use Git for empty-file creation/deletion. Test filename collisions and open-after-export routes.

## Automated checks

Run `npm run test:review`, `npm run test:diff`, `npm run test:export`, `npm run build`, and `npm run lint`. Run `npm run bench:rename` for the reproducible matching workload. See [performance results](rename-performance.md) for the measured environment and limits; the benchmark does not render the Obsidian UI.

## Selection and compact rename controls

- Select two of several reviews. Check that Keep/Restore labels and counts reflect only those reviews, and that other reviews remain open after either action. Clear selection and check that the scope returns to all files.
- Select a review, then trigger a file update or confirm its rename. Check that selection follows the review. Opening a restoration confirmation must retain its original scope if selection changes afterward.
- Select **Yes, compare**, then **Ask again**. Check that the deleted file has the question **Renamed?** again and no **Keep deleted** button until you answer. Restart with this decision pending and check the same protection.
- Change or remove a rename target before confirming directly; confirm that stale content or missing files cannot be associated silently. A target with an edited draft must remain protected.
- Select **Choose another file…**, compare another file, and copy each path. Check the direction (old name → new name) and the clipboard contents. Check long paths in collapsed and expanded headers and a narrow pane.

## Persistent association undo

- Confirm a rename, reload the plugin, then undo the association. Check the original deletion review and any absorbed target review are restored without moving files.
- Edit the associated file externally before undoing; the button should remain available. Repeat with an edit of the new version and confirm the draft is retained.
- Create a file at the old path before undoing: the action must explain the conflict and leave both files and reviews intact.
- Older saved renames without the two saved files must not show **Ask again** in the menu.

## File API review types

- Toggle the File API master switch: all three children hide/show together and retain their saved values after restart.
- With content on and rename/deletion off, rename and delete fresh disposable files through Obsidian: no new lifecycle reviews should appear. Existing reviews should follow renamed files without adding a rename change.
- Enable each lifecycle child separately with **Show renamed and deleted files** on: only the selected operation should create a review. Repeat with the master off: neither should create a review.
- Verify a plugin file-content write follows the content child, while external edits and Editor API settings remain independent.
