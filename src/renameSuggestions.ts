import {Notice, setIcon} from "obsidian";
import type {PendingDiff} from "./DiffView";
import {renameAnswers, renameHints} from "./reviewActions";

/** Run an answer that can fail, and show the reason. */
export function answer(run: Promise<void> | undefined): void {
	void run?.catch(error => new Notice(error instanceof Error ? error.message : "This did not work. Nothing changed. Try again."));
}

/** The block above the comparison is a question or a note about the full file. */
export function noteIcon(container: HTMLElement): void {
	if (container.childElementCount) setIcon(container.createSpan({cls: "drift-note-icon"}), "circle-help");
}

export function savedEdits(container: HTMLElement, diff: PendingDiff): void {
	if (!diff.savedDrafts?.length || !diff.onSavedDrafts) return;
	const saved = container.createEl("button", {text: `My saved edits (${diff.savedDrafts.length})…`});
	saved.title = "See your other edits of this file.";
	saved.addEventListener("click", () => diff.onSavedDrafts?.());
}

/** Update the question independently of the editable comparison. A file with similar files shows it in the comparison. */
export function renderRenameSuggestions(container: HTMLElement, diff: PendingDiff, tracking: boolean): void {
	container.empty();
	fillSuggestions(container, diff, tracking);
	noteIcon(container);
}

function fillSuggestions(container: HTMLElement, diff: PendingDiff, tracking: boolean): void {
	savedEdits(container, diff);
	if (diff.missing || diff.deleted) {
		if (diff.renameDecisionPending) container.createDiv({text: `Was ${diff.path} renamed?`});
		else if (tracking && !diff.renameDismissed) container.createDiv({text: "Drift found no similar file. You can choose a file."});
		const choose = container.createEl("button", {text: renameAnswers.choose});
		choose.title = renameHints.choose;
		choose.addEventListener("click", () => diff.onFindRename?.());
		return;
	}
	const sources = diff.renameSources ?? [];
	for (const source of sources) {
		const row = container.createDiv({cls: "drift-rename-question"});
		row.createSpan({text: `Was ${source} renamed to this file?`});
		if (sources.length < 2) return;
		const no = row.createEl("button", {text: renameAnswers.no});
		no.title = renameHints.no;
		no.addEventListener("click", () => diff.onSeparateRenamePair?.(source));
		const compare = row.createEl("button", {text: renameAnswers.compare});
		compare.title = renameHints.compare;
		compare.addEventListener("click", () => answer(diff.onConfirmSource?.(source)));
	}
}
