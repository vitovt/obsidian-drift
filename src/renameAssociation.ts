import type {PendingDiff} from "./DiffView";

/** Text references are compared directly; no hashing or encoding note contents. */
function version(review: PendingDiff): readonly unknown[] {
	return [review.oldContent, review.newContent, review.draftContent, review.matchContent,
		review.path, review.originalPath, review.created, review.deleted, review.missing,
		review.conflicted, review.renameUndo, review.savedDrafts, review.renameExcluded,
		review.renameDismissed, review.renameDecisionPending];
}

export interface AssociationPreview {
	source: PendingDiff;
	target?: PendingDiff;
	sourceVersion: readonly unknown[];
	targetVersion?: readonly unknown[];
}

export function associationPreview(source: PendingDiff, target?: PendingDiff): AssociationPreview {
	return {source, target, sourceVersion: version(source), targetVersion: target && version(target)};
}

export function previewCurrent(preview: AssociationPreview, source: PendingDiff, target?: PendingDiff): boolean {
	const equal = (left: readonly unknown[], right: readonly unknown[]) => left.every((value, i) => value === right[i]);
	return preview.source === source && preview.target === target && equal(preview.sourceVersion, version(source))
		&& (!target || !!preview.targetVersion && equal(preview.targetVersion, version(target)));
}

export type AssociationPlan = {kind: "combine"; result: string; from: "source" | "target" | "disk"}
	| {kind: "choose" | "blocked"; reason: string};

/** Compatibility concerns review history, never proof of file identity. */
export function planAssociation(source: PendingDiff, target: PendingDiff | undefined, current: string): AssociationPlan {
	const sourceEdited = source.draftContent !== source.newContent;
	if (!target) {
		if (sourceEdited && (source.conflicted || source.newContent !== current)) return {kind: "choose", reason: "The source draft was edited against an older file version. Choose or edit the combined result before linking."};
		return {kind: "combine", result: sourceEdited ? source.draftContent : current, from: sourceEdited ? "source" : "disk"};
	}
	if (target.created || target.deleted || target.missing || target.originalPath || target.renameUndo || target.renameDecisionPending || target.renameCandidates?.length) {
		return {kind: "blocked", reason: "The selected file has its own unfinished review of a creation, deletion or rename. Keep the current files or separate the pair to review the destination."};
	}
	const lastObserved = source.matchContent ?? source.newContent;
	if (target.oldContent !== source.newContent && target.oldContent !== lastObserved) {
		return {kind: "blocked", reason: "The selected file has its own unfinished review with a different content history. Keep the current files or separate the pair to review the destination."};
	}
	const targetEdited = target.draftContent !== target.newContent;
	if (lastObserved !== source.newContent || source.conflicted || target.conflicted || target.newContent !== current ||
		sourceEdited && (targetEdited || source.newContent !== current)) {
		return {kind: "choose", reason: "Both reviews will be preserved for undo. Choose or edit the combined result before linking; the file on disk will not change."};
	}
	return {kind: "combine", result: targetEdited ? target.draftContent : sourceEdited ? source.draftContent : current,
		from: targetEdited ? "target" : sourceEdited ? "source" : "disk"};
}

export class AssociationChoiceError extends Error {}

/** Rebuild both sides together, before rendering or persisting the new state. */
export function rebuildRenameSources(reviews: Map<string, PendingDiff>): void {
	for (const review of reviews.values()) review.renameSources = [];
	for (const [path, review] of reviews) {
		for (const candidate of review.renameCandidates ?? []) {
			const target = reviews.get(candidate.path);
			if (target) (target.renameSources ??= []).push(path);
		}
	}
}
