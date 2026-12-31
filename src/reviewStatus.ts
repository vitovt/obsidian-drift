import {setIcon} from "obsidian";
import type {PendingDiff} from "./DiffView";
import {keepHint, readyToKeep, reviewLabels} from "./reviewActions";
import {candidateLabel} from "./renameSimilarity";
import {hasDraft, noContentChanges, unresolvedRename} from "./reviewDraft";

/** All statuses, the most urgent first. Every view uses these words. A question mark means that the user must answer. */
const icons = {
	"Renamed?": "git-compare",
	"Compare again?": "alert-triangle",
	"Save my edit?": "pencil",
	"Deleted?": "file-question",
	"Deleted": "file-minus",
	"Renamed": "corner-up-right",
	"New file": "file-plus",
	"No difference": "check",
	"Changed": "file-pen",
} as const;
export const compareFile = "Compare";
export const compareHint = "See the old and new versions.";

export type ReviewStatus = keyof typeof icons;
const names = Object.keys(icons) as ReviewStatus[];

/** Yellow: the user must answer. Red: the file is not there. Blue: the file changed. */
export function statusTone(status: ReviewStatus): string {
	return status.endsWith("?") ? "is-question" : status === "Deleted" ? "is-deleted" : status === "No difference" ? "is-same" : "is-changed";
}

export function reviewStatuses(diff: PendingDiff): ReviewStatus[] {
	const found = new Set<ReviewStatus>();
	const gone = diff.missing || diff.deleted;
	if (unresolvedRename(diff)) found.add("Renamed?");
	if (diff.conflicted && !gone) found.add("Compare again?");
	if (hasDraft(diff) && !gone) found.add("Save my edit?");
	if (gone) found.add(unresolvedRename(diff) || readyToKeep(diff) ? "Deleted" : "Deleted?");
	if (diff.originalPath) found.add("Renamed");
	if (diff.created) found.add("New file");
	if (noContentChanges(diff)) found.add("No difference");
	if (!found.size || (!diff.created && !gone && diff.oldContent !== diff.newContent)) found.add("Changed");
	return names.filter(name => found.has(name));
}

/** The status, with the match score of a possible rename or the number of changed lines. */
export function renderStatus(parent: HTMLElement, diff: PendingDiff, lineCounts?: (parent: HTMLElement) => void): void {
	const statuses = reviewStatuses(diff);
	const status = statuses[0]!;
	const label = parent.createSpan({cls: `drift-kind ${statusTone(status)}`, attr: {title: statuses.length > 1 ? statuses.join(", ") : ""}});
	setIcon(label.createSpan({cls: "drift-kind-icon"}), icons[status]);
	label.createSpan({text: status});
	const match = diff.renameCandidates?.[0];
	if (match) {
		parent.createSpan({cls: "drift-stats", text: `${Math.floor(match.score * 100)}%`, attr: {title: candidateLabel(match.score)}});
	} else lineCounts?.(parent);
}

/** The main button of a file in a list. Files that need a decision never close from the list. */
export function listAction(diff: PendingDiff): {text: string; hint: string; review: boolean} {
	return readyToKeep(diff) ? {text: reviewLabels(diff).keep!, hint: keepHint(diff), review: false}
		: {text: compareFile, hint: compareHint, review: true};
}
