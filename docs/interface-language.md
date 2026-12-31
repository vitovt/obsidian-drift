# Interface language

This document is the list of names in the interface, and the reason for each name. Use these names for new buttons, messages and documentation.
"Before" is the text in the plugin before this change. "After" is the text now. **N** is a number. **X** and **Y** are file names.

## Rules

1. One action has one name. One name has one action.
2. Two buttons for the same action are not on the screen at the same time.
3. A question mark means: you must answer. Without a question mark, the file is ready to keep.
4. The question uses the same words as the answer button.
5. **Keep** never changes a file, and you can undo it. It asks first only if the click also does something that the button does not say.
6. **Restore** changes a file, so it always asks first.
7. A number always has the same form. 0, 1 and 100% are not special. A number on a button is exactly what the click does. Files and renames are different units, so they have separate numbers: "1 file + 7 renames". There is one exception, see 17: "3 changes" instead of "Change 0 of 3".
8. **…** at the end of a button means that a dialog opens first. The dialog has one question.
9. Short sentences and common words (Simplified Technical English).
10. A tooltip never repeats a text that is on the screen. It is only for a button without a text, a short or cut text, or a fact that the screen does not show.

## 1. Two names for one action: results of the code scan

### 1a. The same result, different names

| Names now | What the code does | After |
|---|---|---|
| Keep N ready · Close N unchanged · Close all without deciding · Keep folder · Keep matching files · Keep N selected | One function (`applyKeep`). Only the list of files is different. "Without deciding" also accepts possible renames. | One name: **Keep N files** |
| Keep current · Keep new file · Keep rename · Close review | The file does not change and leaves the list. | One name: **Keep** |
| Keep deletion · Discard review | One function (`keepDeletion`). | One name: **Keep deleted** |
| Restore result (button, for a missing file) · Restore result… (menu, for a deleted file) | One function. Drift creates the file again with the last text. | One name: **Restore new version** |
| Restore original · Restore file · Restore original path | One function. The old text, name and place come back. | One name: **Restore old version** |
| Keep move · Keep move & edits · Close linked reviews without deciding | Two functions, but the same result: both files leave the list and nothing changes on disk. Drift does not store the rename in any of them. | One name: **Yes, keep** |
| Confirm rename · Link and continue editing · Confirm selected renames | One function. The two files become one file, which stays in the list. | One name: **Yes, compare** |
| Treat as separate files · Treat this pair as separate · Review this file separately · Treat selected as separate | Drift does not suggest the pair again. | One name: **No, different files** |
| Review match… · Review link… · Review options… · Advanced comparison… · Link to existing file… | All open the same popup. | One name: **Choose another file…** |
| Undo association · Look for matches again | Two functions, but the same result for you: the question comes back. | One name: **Ask again** |
| Refresh comparison · Refresh preview · Review latest changes | Drift reads the file again and compares it. | One name: **Compare again** |
| Undo (in the tab) · Undo keep (N) (status bar) · Undo last keep (command) | One function. | One name: **Undo keep** |
| Enable change detection (setting) · Toggle external change detection (command) | The same switch. | One name: **Track changes** |
| Ignore list · Ignore all changes (folder rule) | The same result for a folder. | One word: **Ignore** |
| Proceed (when you edit a note that is in the list) | Accepts the new version and removes the file from the list. This is Keep. | **Keep and edit** |

### 1b. Two controls for the same action

| Now | After |
|---|---|
| **Skip** and **>** | Remove **Skip** and the **S** key. On the last file, **>** is off, the same as **<** on the first file. |
| **Undo** in the Drift tab and **Undo keep** in the status bar, at the same time | Show it in the Drift tab. Show it in the status bar only if the Drift tab is not open. |
| **Keep folder** on the folder row and in the … menu of each file (Overview) | In List, only on the folder row. In All together, there are no folder rows, so it stays in the … menu. |
| **Keep folder and subfolders** and **Select folder** + Keep | Remove the first. **Select folder** gives both choices: "Work" and "Work and subfolders". |
| **Expand comparison** in the … menu and a click on the row (Continuous) | Remove it from the menu. |
| **Clear selection** and the select button | One button. If nothing is selected: **Select all**. If something is selected: **Select none**, also for hidden files. |
| **Close N unchanged** and the filter "Unchanged" + Keep | Remove the first. |
| **Clear filters**, always visible | Show it only when a filter is on. |

### 1c. One name for two different things

| Name now | Different meanings | After |
|---|---|---|
| **Review** | A view, a button, one file in the list, the act of deciding | View: **One by one**. Button: **Compare**. One item: **file**. |
| **Overview** | A view, and the map beside the scroll bar | View: **List**. Map: **Map of changes**. |
| **Undo** | Undo typing, undo a keep, undo a rename answer | **Undo** · **Undo keep** · **Ask again** |
| **Restore** | Old version, a saved draft, one part, default settings | **Restore old version** · **Use this edit** · **Restore this part** · **Use default list** |
| **Match** | Agrees with the filter, or a similar file | **shown** · **similar file** |
| **Missing** and **Deleted** | The file is not there. For "Missing", Drift did not see the deletion. | **Deleted?** and **Deleted** |

### 1d. A different style at border values

| Now | After | |
|---|---|---|
| 93% similar to last version · Exact last-version match | **93% similar** · **100% same text** | Always a number first. |
| +1 (the other number is hidden when it is 0) | **+1 −0** | Always two numbers. |
| Changes only · ±1 line · ±3 lines · Full file | **0 nearby lines** · **1 nearby line** · **3 nearby lines** · **All lines** | |
| Change — · Change – / 3 · Change 1 / 3 | **0 changes** · **3 changes** · **Change 1 of 3** | See 17. |
| Keep 4 ready · Keep 3 selected · Keep 2 ready of 3 selected · Keep 2 matching | **Keep 4 files** · **Keep 3 files** · **Keep 2 files** | N is always the number of files that Drift will keep. |
| Review 3 others · Review 1 other · Review 3 files | **Compare 3 files** · **Compare 1 file** | |

## 2. The simple interface

Above the list there are only two buttons and one menu:

> 7 files   **[ Keep 4 files ]**   **[ Compare 3 files ]**   **…**

- **Keep 4 files**: the files without a question mark.
- **Compare 3 files**: the files with a question mark.
- If you select files or use a filter, the two buttons use only those files.

Each file has only the buttons that it needs:

| Status | Buttons in the list | Buttons in the comparison |
|---|---|---|
| Changed · Renamed | Compare · Keep | Restore old version · Keep |
| New file | Compare · Keep | Move to trash · Keep |
| Deleted | Compare · Keep deleted | Restore old version · Keep deleted |
| No difference | Compare · Keep | Keep |
| **Renamed?** | Compare | No, different files · Yes, keep |
| **Deleted?** | Compare | Restore old version · Keep deleted |
| **Save my edit?** | Compare | Restore old version · Save my edit |
| **Compare again?** | Compare | Compare again |

The … menu for many files (only items that have files):

- Restore old versions (N)…
- Yes, keep N renames… (shows the pairs X → Y first)
- No, different files (N)…
- Export changes…

The … menu for one file:

- Open file in new tab
- Restore old version…
- Restore new version… (only if the file is deleted and the two versions are different)
- Keep folder (N) (only in All together)
- Yes, compare · Choose another file… (only for **Renamed?**)
- Ask again (only after an answer)

## 3. Views and moving between files

| Before | After | Explanation |
|---|---|---|
| Overview | **List** | |
| Review | **One by one** | |
| Continuous | **All together** | |
| Group, filter and select pending files. | (removed) | See rule 10. The name of the view is enough. |
| Compare one file at a time. | (removed) | |
| Browse all comparisons in one scrollable list. Long lists open collapsed. | (removed) | |
| Return to overview (Esc) | Go back to List (Esc) | |
| Skip | (removed) | The same as **>**. |
| File 1 / 7 | File 1 of 7 | |
| Previous file · Next file · Previous change · Next change | No change | |
| Top of file · Bottom of file | Go to top · Go to bottom | |
| Expand all files · Collapse all files | Show all comparisons · Hide all comparisons | |
| Expand all folders · Collapse all folders | Open all folders · Close all folders | "Close" is now only for folders and windows. |
| Expand N comparisons? This can be slow and use a lot of memory. … · Continue | Show N comparisons? This can be slow. You can also open files one at a time. · Show comparisons | |
| Loading comparisons | Loading comparisons… | |
| No pending changes. · No pending reviews. | All done. No files in the list. | |

## 4. Status

| Before | After | Explanation |
|---|---|---|
| Modified | **Changed** | |
| New | **New file** | |
| Deleted | **Deleted** | |
| Renamed | **Renamed** | |
| Unchanged | **No difference** | |
| Possible rename | **Renamed?** | Answer: Yes, keep · Yes, compare · No, different files |
| Missing | **Deleted?** | The file is not there, but Drift did not see the deletion. Answer: Keep deleted · Restore. |
| Draft | **Save my edit?** | You changed the text in Drift, but it is not in the file. |
| Conflict | **Compare again?** | The file changed after you edited it in Drift. |

## 5. Decisions

### One file

| Before | After | Explanation |
|---|---|---|
| Review (button) · Expand comparison | **Compare** | |
| Keep current · Keep new file · Keep rename · Close review | **Keep** | |
| Keep deletion · Discard review | **Keep deleted** | Only "Keep" could sound like "keep the file". |
| Save result | **Save my edit** | This writes to the file, so it is not Keep. |
| Restore original · Restore file · Restore original path | **Restore old version** | |
| Restore result | **Restore new version** | |
| Trash new file | **Move to trash** | |
| Restore original block | **Restore this part** | |
| Open file in new tab | No change | |
| More actions for X · Show more actions. | More actions | |

### Many files

| Before | After | Explanation |
|---|---|---|
| Keep N ready · Keep N selected · Keep N matching · Close N unchanged | **Keep N files** | |
| Close all / selected / matching without deciding (N)… | (removed) | Use **Keep N files**, and **Yes, keep N renames…** for the pairs. |
| Close linked reviews without deciding… | (removed) | **Yes, keep** |
| Review N others · Review N files | **Compare N files** | |
| Keep folder (N)… · Keep matching files (N)… | **Keep folder (N)** · **Keep shown files (N)** | No popup, because Keep never asks. Without subfolders. |
| Keep folder "X" and subfolders (N)… | (removed) | Use **Select folder**. |
| Restore all / selected / matching originals (N)… | **Restore old versions (N)…** | |
| Confirm selected renames… (N) | **Yes, keep N renames…** | One step. Before, you had to confirm and then keep. |
| Treat selected as separate… (N) | **No, different files (N)…** | |
| Export diff… | **Export changes…** | |
| More bulk actions | More actions | |
| Closed N reviews. Undo · Undo keep (N) · Undo last keep | Kept N files. **Undo keep** | The same name in the tab, status bar and commands. |

### Hints

| Before | After |
|---|---|
| Accept the current path and contents without writing to disk. · Close this unchanged review. · Keep the current files and deletions. Drafts, conflicts and possible renames stay open. | The file stays as it is now. It leaves the list. |
| Keep this file deleted and close its review. · Leave X deleted and close its review. Other files are not changed. | The file stays deleted. It leaves the list. |
| Write your edited result to disk and close this review. | Drift writes your text to the file. |
| Recreate the missing file with the result shown. | Drift creates the file again with the new version. |
| Restore the saved original at X. Other files are not changed. | Drift puts the old version back. It asks first. |
| Open the comparison. · Open the comparison. This file needs your decision. | See the old and new versions. |
| Open only the files that need your decision, one by one. | These files have a question. See them one by one. |
| Check which reviews will close. Subfolders are not included. | Files with a question stay in the list. Subfolders are not included. |
| Open these reviews again. You have one minute. · Reopen the last kept reviews and return to the first restored file. | Put these files back in the list. You have one minute. |

## 6. The comparison

| Before | After | Explanation |
|---|---|---|
| Original | **Old version** | The same words as the button. |
| Result (Editable) · Result, editable draft | **New version (you can edit)** | |
| Destination on disk | **New version** | |
| File deleted · — file deleted | Deleted | The same words as the status. |
| — file missing · The file may have been deleted, moved, or renamed. | Deleted? · Drift did not see what happened to this file. | |
| Renamed from: X | Old name: X | |
| Undo · Redo | No change | Only for typing. |
| Lines around a change (Review context lines) | Nearby lines | See 1d for the values. |
| Custom… · Lines on each side · Enter a whole number. Zero shows only changed blocks. | Other number… · Nearby lines · Enter 0 or more. | |
| Unchanged lines before and after each change | How many lines to show around each change | |
| N unchanged lines | N lines without changes | |
| Word wrap · Word-level highlighting | Wrap long lines · Mark changed words | The same names in the settings. |
| Diff overview · Drag to scroll · Select a change to jump to it | Map of changes · Select a mark to go to the change | |
| Scroll both diff panes horizontally | Scroll both versions sideways | |
| This file changed earlier, then returned to the saved original. … · No changes remain. … | There is no difference now. | |
| No content changes. | Only the name changed. | |
| File changed again. Review the latest version before applying your draft. · Review latest changes | The file changed again. Compare it with your edit before you save. · **Compare again** | |
| File missing. Restore the result, restore the original, or discard this review. · Keep the deletion or explicitly restore a saved version. | Keep the file deleted, or restore it. | |
| Saved drafts… (N) · Restore this draft | My saved edits (N)… · Use this edit | |
| These versions are retained until this review is resolved. … | Drift saves these edits while the file is in the list. "Use this edit" does not change the file. | |
| Recover versions preserved by undoing an association. … | See your other edits of this file. | |
| Result before restoring a saved draft · Result edited after association · Combined result | My edit before I used a saved edit · My edit after the rename answer · My combined text | |

## 7. Renamed?

The question is: **Was X renamed to Y?**

| Answer | What happens |
|---|---|
| **Yes, keep** | Both files leave the list. You are done. |
| **Yes, compare** | The two files become one file. Then you can edit, restore or keep it. |
| **No, different files** | The question goes away. X is **Deleted** and Y is **New file**. |
| **Choose another file…** | You choose the new name yourself. |
| **Ask again** | You change your answer. |

| Before | After |
|---|---|
| Keep move · Keep move & edits · Close linked reviews without deciding… | **Yes, keep** |
| Confirm rename · Link and continue editing | **Yes, compare** |
| Treat as separate files · Treat this pair as separate · Review this file separately | **No, different files** |
| Review match… · Review link… · Review options… · Advanced comparison… · Link to existing file… · Select another file… | **Choose another file…** |
| Undo association · Look for matches again | **Ask again** |
| Choose match · Choose destination · N matches · previewing first | Choose the new name · N similar files |
| Preview (button) | Compare |
| Refresh preview · Refresh comparison | Compare again |
| Find matches in vault · Cancel search | Find similar files · Stop |
| Possible rename · N% ; possible match. | Renamed? · N% similar |
| N other possible matches available. | N more similar files |
| From · To | Old name · New name |
| Matches original — Only the path changed. | Only the name changed. |
| Matches last version — … · Content changed — … | The name and the text changed. |
| This file is a possible rename destination. Review a link or continue with this file separately. | Was X renamed to this file? |
| No automatic match yet. … · No automatic match found. … · No matches found. … | Drift found no similar file. You can choose a file. |
| Association undone. Select a renamed file or treat these as separate files to enable deletion actions. | Was X renamed? |
| Undo unavailable: this older rename has no saved association history. | Drift cannot ask again. This rename is from an older version of Drift. |
| Link to existing file (title) | Was X renamed? |
| Matches compare the last observed source text with each candidate. … · Your edited result and undo history will be preserved. … | (removed) · Your edit is safe. |
| Confirm rename links this review to the selected file without moving or modifying files. | Files on disk do not change. |
| The selected file has its own unfinished review … (all variants) | Drift cannot join the two files, because Y also has changes in the list. "Yes, keep" and "No, different files" work. |
| Select the renamed Markdown file | Choose the new name of the file |
| Possible matches — preview before linking. · Searching vault… · Checking N of M files… · Search cancelled. | Similar files · Searching… · Checked N of M files · Stopped. |

In the blocked case, **Yes, keep** is not possible now. It will use the function of "Close linked reviews", which already works there.

### Hints

| Before | After |
|---|---|
| Accept this path and its current contents without writing to disk. · Associate with X. … · Check the linked group before keeping the current files and paths. · Close both sides of the possible rename. … | Files on disk do not change. |
| Link these paths and keep any content changes open for review. · Link eligible pairs and leave content edits open. | The two files become one file in the list. |
| Dismiss this suggestion … · Dismiss suggested links … · Dismiss only this link … · Dismiss the eligible links … · Reject the suggested links … · Separating this pair opens … | Drift does not suggest this pair again. Files on disk do not change. |
| Checking the destination on disk. · Loading preview… | Reading the file… |
| Read the destination again before keeping this move. · Read the selected file again and recheck the link. | Read the file again. |
| Select which destination belongs to this file. · Compare possible destinations or select another file. · Pick a destination manually and preview it. | Choose the new name of this file. |
| Inspect the link and resolve the issue before keeping the move. | There is a problem with this pair. Select it to see more. |
| Compare this destination with the last observed file. · Preview this suggested destination before linking it. | Compare the two files. |
| Search the vault for files with similar text. · Search again for possible destinations. · Stop looking for additional matches. | Look for files with similar text. · Stop the search. |
| Reopen the rename decision without moving files. … | Drift asks this question again. Files do not change. |
| Preview a candidate before confirming the rename. · Select a file first. | First choose a file. |
| Close this preview without confirming a rename. · Close this window. | Nothing changes. |

### Many renames

| Before | After |
|---|---|
| Confirm selected renames · Check the old and new paths. … | Were these files renamed? · Check the old and new names. Files on disk do not change. |
| Treat selected as separate files · Reject suggested links for the selected missing-file reviews. … | Are these different files? · Drift does not suggest these pairs again. Files on disk do not change. |
| Confirm renames (N) · Treat as separate (N) | Yes, keep N renames · No, different files (N) |
| N ready · N require individual review. | N ready · N have a question |
| Preview suggested links before confirming them. … · Dismiss suggested links and review each file independently. | You see the pairs first. |
| Linked reviews are excluded from bulk keep, restore and export. … | Files with a question are not part of these actions. |
| Stop after current file · Finished | Stop · Close window |
| N completed · N failed · N remaining. · N rename decisions applied; N failed; N skipped or not processed. … | N done · N failed · N left |
| Linked. Review remains open; undo is available. · Links rejected. Review remains open. · Ready to reject suggested links. | Kept · Different files · Ready |
| Checking selected reviews… · Could not check selected reviews. | Checking files… · Drift cannot check the files. |

### Two edits for one renamed file

| Before | After |
|---|---|
| This will combine two pending reviews. … | Both files have changes in the list. Choose the text to use. |
| Source original · Source draft base · Source last observed version · Source draft | X: old version · X: version that I edited · X: last version · X: my edit |
| Target original · Target draft base · Target draft | Y: old version · Y: version that I edited · Y: my edit |
| Combined result (editable) | Text to use (you can edit) |
| Use source draft · Use target draft · Use current file | Use my edit of X · Use my edit of Y · Use the new version |
| Choose a version above or edit the result to enable confirmation. … · The source draft was edited against an older file version. … · Both reviews will be preserved for undo. … · Preview both reviews before choosing a combined result. | Choose or write the text to use. The file does not change yet. |

## 8. Popups and messages

The popup "Keep … as is / Close without deciding" is removed, with all its texts. Keep does not ask.

| Before | After |
|---|---|
| Restore original? This changes the file and discards any drafts. | Restore old version? The new version and your edit will be lost. |
| Restore result? This recreates the file and closes the review. | Restore new version? Drift creates the file again. |
| Keeping the deletion discards the saved comparison and any drafts. The file remains deleted. · Discard missing-file review? … | Keep deleted? Your edit will be lost. (Only if you have an edit.) |
| Closing this review discards saved alternatives. | Your other saved edits will be lost. |
| Restore all originals? Restore N files to their original contents and paths. This includes … · Restore originals | Restore old versions of N files? Then a list: N deleted files come back · N files get their old name · N new files go to trash · N of my edits will be lost. · Restore N files |
| Pending external changes · Editing this file will accept its current disk contents and discard any review draft. … · Proceed | This note is in the Drift list · If you edit it here, Drift keeps the new version. Your edit in Drift will be lost. · **Keep and edit** |
| Cancel | No change |
| Closed N of M. Check the remaining reviews for changes. · Closed N of M reviews. … | Kept N of M files. The others changed. They stay in the list. |
| Restoration finished. N unresolved reviews skipped; … | Done. N files stay in the list. |
| Review changed. Check it again … · The review changed. Reopen … · The reviews changed. Refresh … · The files or drafts changed. … · The candidates changed. … · The file changed after this review started. · The files changed or a review operation is already in progress. … | The file changed while this window was open. Compare again. |
| The file changed again. Its review remains open. · The file changed again. Review the latest changes … · Review the latest file changes before applying this draft. · Resolve the content conflict before linking. | The file changed again. Compare again. |
| Resolve the possible rename before applying this review. · Resolve the possible rename first. | First answer the question: Renamed? |
| Use the file actions to review this decision. | This key does not work here. Use the buttons. |
| Could not check the file. … · Could not read the latest version. … · Comparison unavailable. · Destination unavailable. · Could not load preview. · Could not read the destination. | Drift cannot read this file. Nothing changed. |
| Could not open the file. … · The file is missing. Restore or link it before opening. | Drift cannot open this file. |
| Could not finish applying the review. … Your draft is still available; check the file before retrying. | Drift cannot save the file. Your edit is safe in Drift. |
| Could not verify the files or reviews. Nothing was reopened. | Drift cannot undo this keep, because a file changed. |
| Could not complete the review update. … · Could not confirm rename. · Could not undo association. · Could not apply this decision. · Could not search the vault. | This did not work. Nothing changed. Try again. |
| Could not save display settings. | Drift cannot save the settings. |
| The original path is occupied. Nothing was changed. | Another file has the old name. Nothing changed. |
| The original folder is missing. Restore it before restoring the path. | The old folder is not there. Create it, then try again. |
| The file has reappeared. Review its current contents before continuing. | The file is back. Compare again. |
| The selected Markdown file is no longer available. · This match is no longer available. … · The selected file moved. Select it again. · Select an existing Markdown file at a different path. | This file is not there now. Choose another file. |
| Another source also matches this destination. … · Another missing-file review also suggests this destination. … | Two files are similar to Y. Answer for each file. |
| Review saved drafts before linking. | First check "My saved edits". |
| Undo data is not available for this older association. · The associated file is missing. … · The paths or reviews changed. Resolve them … | Drift cannot ask again, because the files changed. |
| File exceeds the 1 MB preview limit. · This file exceeds the 1 MB rename preview limit. | This file is too large to compare (more than 1 MB). |
| Select a single match in Review match first. | There are two or more similar files. Choose one. |
| Not an unresolved missing-file review. · The source is present or the destination is missing. … · The current contents no longer support this suggestion. … | The files changed. Compare again. |
| A content conflict needs individual review. · An edited draft needs individual review. · Preview this pair before confirming. | Compare again? · Save my edit? · Compare first. |
| The review or suggested links changed. … · The files moved or reappeared while checking. … | The files changed. Open this window again. |
| Copy path: X · Path copied · Could not copy path. | No change |
| Checking N missing files for rename matches… | Looking for renamed files (N)… |
| Some files exceed automatic matching limits. … | Some files are too large to check. You can choose a file. |
| Drift could not read N files. … reload Drift to retry. | Drift cannot read N files. To try again, turn Drift off and on. |
| Drift could not save reviews. Keep this session open … | Drift cannot save the list. Do not close Obsidian. Check the free disk space. |

### Search and selection

| Before | After |
|---|---|
| Find a file or folder | No change |
| Filter reviews · Change type | Find · Status |
| Clear filters · Show all pending reviews without clearing selections. | Show all files · Your selection stays. |
| 3 of 7 files · 2 selected · 1 hidden excluded | 3 of 7 files shown · 2 selected · 1 more selected but hidden |
| 7 pending · 1 unchanged · 2 drafts · 2 awaiting rename decisions · 1 unavailable | 7 files · 2 selected |
| Select all files · Select matching files · Select matches in X | Select all · Select all in X |
| Deselect all files · Deselect matching files · Clear selection · Deselect all files, including hidden selections. | Select none |
| Some selected files are hidden by the filter. Clear the selection first. | The filter hides your selected files. Select "Show all files". |
| Select folder · Select reviews by folder · Replace the current selection | Select a folder · Select only this folder |
| X/ (including subfolders) · Vault root (direct files only) | X · X and subfolders · Vault root |
| No matching reviews. | No files to show. |

## 9. Export

| Before | After | Explanation |
|---|---|---|
| Export diff | Export changes | |
| N files · Original → Result · 3 context lines | N files · old version → new version · 3 nearby lines | |
| N unresolved rename items omitted. Resolve them in the viewer to include them. | N files are not included. First answer the question: Renamed? | |
| Exports the current review snapshot to the vault root. | Drift saves the file in the main folder of the vault. | |
| Preparing export… · Could not export the diff. · Could not read the exported file. · Invalid template. | Preparing… · Drift cannot export the changes. · Drift cannot read this file. · This file name is not correct. | |
| Filename | File name | |
| Filename is available. A new file will be created. | Drift will create a new file. | |
| File exists and will be overwritten! | This file exists. Drift will replace it. | |
| Open after export · Open .md and .txt in a new tab; use the system application for other extensions. | Open after export | The hint is not necessary. |
| Diff exported to X · Export saved to X, but it could not be opened. | Saved to X · Saved to X. Drift cannot open it. | |

## 10. Name, commands and keys

| Before | After |
|---|---|
| External Diffs · Diffs (N) (tab) | **Drift** · **Drift (N)** |
| Open diff viewer | Open (Obsidian shows "Drift: Open") |
| Toggle external change detection | Track changes: turn on or off |
| Undo last keep | Undo keep |
| J / K · N / P | No change: next / previous file · next / previous change |
| S — Skip file | (removed) |
| A — Keep current | A — Keep |
| R — Confirm restore | R — Restore old version (asks first) |
| Ctrl+Enter — Save edited result | Ctrl+Enter — Save my edit |
| Esc — Back to previous view | Esc — Go back |

## 11. Settings

Common settings stay at the top. Rare settings move to a new section, **Advanced**.

| Before | After | One-sentence description |
|---|---|---|
| Enable change detection | **Track changes** | Drift shows notes that other programs changed. The command uses the same name. |
| Changes outside Obsidian — always included | (removed) | It is always on, so it is not a setting. |
| Review newly created files | **Show new files** | Show a new note in the list when it appears. |
| Track renames and deletions (experimental) | **Show renamed and deleted files** (experimental) | Drift asks if a missing note was renamed. |
| Review changes made while closed | **Show changes made while Obsidian was closed** | Drift saves a copy of your notes to compare them at the next start. |
| Ignore changes to empty files | **Ignore the first text in an empty file** | Useful for programs that create an empty note first. |
| Ignore list | **Files to ignore** | One file, folder or pattern on each line. |
| Folder review policies · Folder review policy… · Save policy | **Folder rules** · Folder rule… · Save rule | Choose what Drift shows for each folder. |
| Inherit | Same as the folder above | |
| Review all tracked changes | Show all changes | |
| Auto-keep edits only | Keep text changes automatically. Show the rest | |
| Review edits and new files only | Show text changes and new files | |
| Review renames and deletions only | Show renamed and deleted files | |
| Ignore all changes | **Ignore** | The same result as "Files to ignore", so the same word. |
| Skipped changes cannot be reopened with undo. … | "Undo keep" does not work for changes that a rule skipped. | |
| Default view (Automatic, Overview, Review, Continuous) | **Start with** (Automatic, List, One by one, All together) | Automatic uses List for 5 or more files, and All together for fewer. |
| Review context lines | **Nearby lines** | How many lines to show around each change. |
| Review shortcuts | **Keyboard keys** | The list of keys from section 10. |
| Focus diff tab on external change | **Go to Drift when a file changes** | |
| Word wrap | **Wrap long lines** | The same name as the button. |
| Word-level highlighting · High-contrast word highlighting | **Mark changed words** · Use strong colours | The same name as the button. |

### Advanced

| Before | After | One-sentence description |
|---|---|---|
| Review file API operations | **Show changes made by plugins** | Also includes changes that Obsidian itself makes to files. |
| Review file content changes · Review file renames and moves · Review file deletions | Text changes · Renamed and moved files · Deleted files | The last two also include what you do in the file list of Obsidian. |
| Review Editor API changes (experimental) | **Show changes that plugins make in an open note** (experimental) | Drift cannot recognise all plugins. |
| Treat these events as manual edits · Restore defaults | Count these events as my typing · Use default list | One event name on each line. |
| Review other editor changes (probably not needed) | **Show my own typing** | Usually off. |
| Export filename template · Export context lines · Readable Unicode paths | File name for export · Nearby lines in export · Show all letters in file names | The date codes stay in the hint. |
| Debug logging · Debug log location · Copy log path | Error log · Location of the error log · Copy location | The log contains file names, but no note text. |

### Settings and folder rules

The long descriptions become one sentence each. Their other details move to the README.

| Before | After |
|---|---|
| Change sources · Review display · New files, renames, and deletions · Diagnostics | What to track · How to show it · New, renamed and deleted files · Error log |
| Enable the file API review types below. … | Choose the kinds of change below. |
| Choose a folder for a review policy · Add folder | Choose a folder for the rule · Add folder |
| Choose which changes need review. Select inherit to remove a rule. | Choose what Drift shows. To remove a rule, select "Same as the folder above". |
| Applies to future changes from any source in this folder and its subfolders. More specific rules take priority. Existing reviews stay open. | The rule is for new changes in this folder and its subfolders. A rule for a subfolder is stronger. |
| Use the parent folder's rule or the global tracking settings. | Use the rule of the folder above, or the main settings. |
| Review every change enabled in global settings, even inside a trusted folder. | Show all changes that the main settings allow. |
| Skip edits to existing notes. Still review tracked creations, renames and deletions. | Do not show text changes. Show new, renamed and deleted files. |
| Skip renames and deletions. Still review tracked edits and new files. | Do not show renamed and deleted files. Show the others. |
| Skip edits and new files. Still review tracked renames and deletions. | Show only renamed and deleted files. |
| Skip all new reviews, including deletions and renames. | Do not show changes in this folder. |
| Enable debug logging first. · Debug log path copied: X · Could not copy the log path. … · Drift could not write its debug log: X | First turn on the error log. · Location copied. · Drift could not copy the location. · Drift could not write the error log: X |
| Changed words, Word wrap and other display hints | One sentence, the same as the setting name |

## 12. Not changed on purpose

- **Text inside exported files.** Other programs read it.
- **Command IDs and saved settings.** Your keys and settings continue to work.
- **Texts in the error log**, and messages about damaged plugin data. They are for a bug report.

## 13. Differences from the plan

The plan was approved first. These points are different in the plugin:

- **Yes, keep** closes only the two files of the pair. It does not close other files that have a connection to them.
- A rename from an older version of Drift has no **Ask again** in the menu, because the two files were not saved. There is no message about it.
- The number for similar text (93%) is in the row of the file, not above the comparison.
- If more than one status is possible, **Renamed?** is first, because the other decisions depend on it.
- The command is **Open**, not "Open Drift". Obsidian puts the plugin name before each command, so the name would be there twice.
- The number in the tab, **Drift (N)**, can be missing or old. Obsidian reads the name of a tab only at some moments.

## 14. Keep many files

In the first version, **Keep** for many files did not include files with the question **Renamed?**. A folder with only such files had no Keep button. These names replace the names in sections 1, 2 and 5:

| Situation | Text |
|---|---|
| Only files without a question | **Keep folder (8)** · **Keep 8 files**. No dialog. |
| A folder with possible renames | **Keep folder…** · with a filter **Keep shown files…** |
| A selection with possible renames | **Keep selected…** |
| Nothing is selected | **Keep all…** · with a filter **Keep shown files…** |
| Also the subfolders (… menu) | **Keep folder and subfolders…** |
| The question | Keep the folder "Work"? |
| Groups | 1 changed file · 7 renames (old file here → new file in Work) · 2 files without one clear match · 2 files stay in the list |
| The calculation | 1 file + 7 renames × 2 files = 15 files leave the list. 8 from this folder, 7 from Work |
| Answers | **Keep 1 file + 7 renames** · **Keep only 1 file** · Cancel |
| After the click | Kept 1 file + 7 renames. **Undo keep** |
| The new text was not on the screen | The file changed again. Check the new text. |

## 15. The current file

In **All together** the counter "File 3 of 7" is always the highlighted file. There is no blank space below the last file, because then a long list looks like one file.

## 16. Undo keep

These rules replace the undo rows in sections 1, 2 and 8. The area below the list and the button in the status bar are removed.

| Situation | Text |
|---|---|
| Top row of all views, and the empty Drift tab | **Undo keep**. It is always there, so it never moves another button. |
| Point at the button | Put back Work/a.md · Put back 1 file + 7 renames · There is no keep to undo. |
| Popup after a keep, for 10 seconds | Kept 1 file. **Undo keep** |
| Popup after an undo | Back in the list: Work/a.md |
| A file changed after the keep | Drift cannot undo this keep, because Work/a.md changed. |
| Setting | **Keeps that you can undo**: A folder keep counts as one. After a restart, you cannot undo older keeps. |

The popup is at the bottom center, because messages of Obsidian at the top right would cover the **Keep** button in **One by one**.

## 17. Two rows of tools

The names of the views, statuses and decisions do not change. Only the place and the look of the controls change.

| Place | Text | Explanation |
|---|---|---|
| First row, all views | List · One by one · All together · Find a file or folder · Filter · Undo keep | The search and the filter work in all views. |
| **Filter** | All files, then the statuses with a question mark, then the other statuses | One choice. The number beside a status is the number of files. A status without files is gray. The button shows the selected status. |
| **✕** beside **Filter** | Show all files | Only if there is a filter or a search text. It removes both. |
| **Display** | Wrap long lines · Mark changed words · Nearby lines | The first two are on or off. **Nearby lines** opens the list of values. |
| Counter of changes, before you go to a change | 3 changes | "Change 0 of 3" sounds like an error, because there is no change 0. |
| Counter of changes, after you go to a change | Change 1 of 3 | |
| Counter of changes, if the comparison is hidden | Changes hidden | There is nothing to go to. |
| **…** in All together | Select a folder… | It was a button. It is not used often. |

In a narrow tab, a button can show only its icon, and a counter only its numbers. The tooltip then has the full text. The counters and the arrows never disappear. In the narrowest tab, All together has a third row: the select button and the buttons for many files. **Display** always stays beside the changes.

## 18. What is easy to see in a comparison

From strong to weak: the current change (the one in the counter), a changed word, a changed line, normal text, then line numbers and lines without changes.
