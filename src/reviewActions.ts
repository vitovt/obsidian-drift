import {hasDraft, unresolvedRename, noContentChanges, type ReviewSnapshot} from "./reviewDraft";

type Review = ReviewSnapshot & {missing?: boolean};

/** The answers to the question "Renamed?". Each answer has the same name in every view. */
export const renameAnswers = {
	keep: "Yes, keep",
	compare: "Yes, compare",
	no: "No, different files",
	choose: "Choose another file…",
	again: "Ask again",
};

export const renameHints = {
	keep: "Files on disk do not change.",
	compare: "The two files become one file in the list.",
	no: "Drift does not suggest this pair again. Files on disk do not change.",
	choose: "Choose the new name of this file.",
};

/** The two buttons above a comparison. A missing label means that the button is not necessary. */
export function reviewLabels(diff: Review): {keep?: string; restore?: string} {
	if (unresolvedRename(diff)) {
		// If two files are similar to this one, each of them has its own buttons.
		if ((diff.renameSources?.length ?? 0) > 1) return {};
		return {keep: diff.renameCandidates?.length || diff.renameSources?.length ? renameAnswers.keep : undefined, restore: renameAnswers.no};
	}
	if (diff.conflicted && !diff.missing) return {keep: "Compare again"};
	if (noContentChanges(diff)) return {keep: "Keep"};
	const gone = diff.missing || diff.deleted;
	return {
		keep: gone ? "Keep deleted" : diff.draftContent !== diff.newContent ? "Save my edit" : "Keep",
		restore: !diff.created ? "Restore old version" : gone ? undefined : "Move to trash",
	};
}

export function keepHint(diff: Review): string {
	if (unresolvedRename(diff)) return renameHints.keep;
	if (diff.missing || diff.deleted) return "The file stays deleted. It leaves the list.";
	if (diff.conflicted) return "See the file as it is now, and your edit.";
	if (diff.draftContent !== diff.newContent) return "Drift writes your text to the file.";
	return "The file stays as it is now. It leaves the list.";
}

export function restoreHint(diff: Review): string {
	if (unresolvedRename(diff)) return renameHints.no;
	return diff.created ? "Drift moves the new file to the trash. It asks first." : "Drift puts the old version back. It asks first.";
}

export function readyToKeep(diff: Review): boolean {
	return !unresolvedRename(diff) && !diff.conflicted && (!diff.missing || !!diff.deleted) && !hasDraft(diff);
}

export function summarizeReviews(reviews: Iterable<Review>) {
	const summary = {keep: 0, restore: 0, unchanged: 0, unresolved: 0, drafts: 0, unavailable: 0, conflicts: 0, created: 0, renamed: 0, deleted: 0};
	for (const diff of reviews) {
		if (unresolvedRename(diff)) { summary.unresolved++; continue; }
		if (diff.conflicted && !diff.missing) { summary.unavailable++; summary.conflicts++; continue; }
		if (noContentChanges(diff)) { summary.keep++; summary.unchanged++; continue; }
		summary.restore++;
		if (diff.created) summary.created++;
		if (diff.originalPath) summary.renamed++;
		if (diff.deleted) summary.deleted++;
		if (hasDraft(diff)) summary.drafts++;
		else if (readyToKeep(diff)) summary.keep++;
		else summary.unavailable++;
	}
	return summary;
}

/** Values covered by a destructive confirmation; later changes require a fresh decision. */
export function reviewDecision(diff: Review): readonly unknown[] {
	return [diff.oldContent, diff.newContent, diff.draftContent, diff.originalPath, diff.created, diff.deleted, diff.missing, diff.conflicted, unresolvedRename(diff),
		JSON.stringify(diff.savedDrafts), JSON.stringify(diff.renameUndo)];
}

/** "1 file", "2 files". */
export function count(value: number, noun = "file"): string {
	return `${value} ${noun}${value === 1 ? "" : "s"}`;
}

/** The files without a question. The number is always the number of files that Drift will keep. */
export function keepLabel(ready: number): string {
	return `Keep ${count(ready)}`;
}

/** The files with a question. */
export function compareLabel(others: number): string {
	return `Compare ${count(others)}`;
}

export const bulkHints = {
	keep: "The files stay as they are now. Files with a question stay in the list.",
	compare: "These files have a question. See them one by one.",
	hidden: "The filter hides your selected files. Select \"Show all files\".",
};
