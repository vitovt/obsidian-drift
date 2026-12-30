import {hasDraft, renameOnly, unresolvedRename, noContentChanges, type ReviewSnapshot} from "./reviewDraft";

type Review = ReviewSnapshot & {missing?: boolean};

export function reviewLabels(diff: Review): {keep: string; restore: string} {
	return {
		keep: noContentChanges(diff) ? "Close review" : diff.deleted ? "Keep deletion" : diff.missing ? "Restore result" : diff.draftContent !== diff.newContent ? "Save result" : diff.created ? "Keep new file" : renameOnly(diff) ? "Keep rename" : "Keep current",
		restore: diff.created ? "Trash new file" : diff.deleted ? diff.deletionOnly ? "Restore file" : "Restore original" : renameOnly(diff) ? "Restore original path" : "Restore original",
	};
}

export function keepHint(diff: Review): string {
	if (noContentChanges(diff)) return "Close this unchanged review.";
	if (diff.deleted) return "Keep this file deleted and close its review.";
	if (diff.missing) return "Recreate the missing file with the result shown.";
	if (hasDraft(diff)) return "Write your edited result to disk and close this review.";
	return "Accept the current path and contents without writing to disk.";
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

export type BulkScope = "all" | "matching" | "selected";

export function keepLabel(scope: BulkScope, count: number, ready: number): string {
	if (scope === "all") return `Keep ${ready} ready`;
	return ready < count ? `Keep ${ready} ready of ${count} ${scope}` : `Keep ${ready} ${scope}`;
}

/** The files that "Keep ready" leaves open. */
export function reviewOthersLabel(others: number, ready: number): string {
	return `Review ${others} ${ready ? "other" : "file"}${others === 1 ? "" : "s"}`;
}

export const bulkHints = {
	keep: "Keep the current files and deletions. Drafts, conflicts and possible renames stay open.",
	review: "Open only the files that need your decision, one by one.",
};
