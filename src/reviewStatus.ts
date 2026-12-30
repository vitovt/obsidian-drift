import {setIcon} from "obsidian";
import type {PendingDiff} from "./DiffView";
import {keepHint, readyToKeep, reviewLabels} from "./reviewActions";
import {candidateLabel} from "./renameSimilarity";
import {hasDraft, noContentChanges, unresolvedRename} from "./reviewDraft";

/** All statuses, the most urgent first. Every view uses these words. */
const icons = {
	"Conflict": "alert-triangle",
	"Possible rename": "git-compare",
	"Draft": "pencil",
	"Deleted": "file-minus",
	"Missing": "file-question",
	"Renamed": "corner-up-right",
	"New": "file-plus",
	"Unchanged": "check",
	"Modified": "file-pen",
} as const;
export type ReviewStatus = keyof typeof icons;
export const reviewStatusNames = Object.keys(icons) as ReviewStatus[];

export function reviewStatuses(diff: PendingDiff): ReviewStatus[] {
	const found = new Set<ReviewStatus>();
	if (diff.conflicted) found.add("Conflict");
	if (unresolvedRename(diff)) found.add("Possible rename");
	if (hasDraft(diff)) found.add("Draft");
	if (diff.deleted) found.add("Deleted");
	else if (diff.missing) found.add("Missing");
	if (diff.originalPath) found.add("Renamed");
	if (diff.created) found.add("New");
	if (noContentChanges(diff)) found.add("Unchanged");
	if (!found.size || (!diff.created && !diff.missing && !diff.deleted && diff.oldContent !== diff.newContent)) found.add("Modified");
	return reviewStatusNames.filter(name => found.has(name));
}

/** The status, with the match score of a possible rename or the number of changed lines. */
export function renderStatus(parent: HTMLElement, diff: PendingDiff, lineCounts: (parent: HTMLElement) => void): void {
	const statuses = reviewStatuses(diff);
	const status = statuses[0]!;
	const label = parent.createSpan({cls: "drift-kind", attr: {title: statuses.join(", ")}});
	setIcon(label.createSpan({cls: "drift-kind-icon"}), icons[status]);
	label.createSpan({text: status});
	const match = diff.renameCandidates?.[0];
	if (match) {
		parent.createSpan({cls: "drift-stats", text: `${Math.floor(match.score * 100)}%`, attr: {title: candidateLabel(match.score)}});
	} else lineCounts(parent);
}

/** The main button of a file in a list. Files that need a decision never close from the list. */
export function listAction(diff: PendingDiff): {text: string; hint: string; review: boolean} {
	return readyToKeep(diff) ? {text: reviewLabels(diff).keep!, hint: keepHint(diff), review: false}
		: {text: "Review", hint: "Open the comparison. This file needs your decision.", review: true};
}
