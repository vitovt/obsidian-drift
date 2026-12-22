import type {TFile, Vault} from "obsidian";

export interface LifecycleState {
	path?: string;
	created?: boolean;
	originalPath?: string;
	deleted?: boolean;
	/** A deletion review that did not replace an existing content review. */
	deletionOnly?: boolean;
	internalReview?: boolean;
	matchContent?: string;
	renameCandidates?: {path: string; score: number}[];
	renameSources?: string[];
	renameDismissed?: boolean;
	/** Undoing an association requires an explicit new rename/separate decision. */
	renameDecisionPending?: boolean;
	renameUndo?: RenameUndo;
	/** Alternatives retained when undoing an association after further draft edits. */
	savedDrafts?: {label: string; content: string}[];
	/** Explicitly rejected source/target pairs must not be suggested again. */
	renameExcluded?: string[];
	/** A recorded content change subsequently returned to the saved original. */
	returnedToOriginal?: boolean;
}

export interface RenameUndo {
	sourcePath: string;
	targetPath: string;
	source: ReviewSnapshot;
	target?: ReviewSnapshot;
	resultDraft?: string;
	links?: {source: string; score: number}[];
}

/** Only review data: no callbacks or CodeMirror state enter persisted snapshots. */
export function snapshotReview(review: ReviewSnapshot): ReviewSnapshot {
	return {
		oldContent: review.oldContent, newContent: review.newContent,
		draftContent: review.draftContent, conflicted: review.conflicted,
		path: review.path, originalPath: review.originalPath, created: review.created,
		deleted: review.deleted, deletionOnly: review.deletionOnly,
		internalReview: review.internalReview, matchContent: review.matchContent,
		renameCandidates: review.renameCandidates?.map(candidate => ({...candidate})),
		renameSources: review.renameSources?.slice(), renameDismissed: review.renameDismissed,
		renameDecisionPending: review.renameDecisionPending,
		renameUndo: review.renameUndo,
		savedDrafts: review.savedDrafts?.map(draft => ({...draft})),
		renameExcluded: review.renameExcluded?.slice(),
		returnedToOriginal: review.returnedToOriginal,
	};
}

export function unresolvedRename(diff: LifecycleState): boolean {
	return !!(diff.renameDecisionPending || diff.renameCandidates?.length || diff.renameSources?.length);
}

export function renameOnly(diff: ReviewSnapshot): boolean {
	return !!diff.originalPath && !diff.created && !diff.deleted && diff.oldContent === diff.newContent && diff.draftContent === diff.newContent;
}

/** An existing, ordinary file with no draft, lifecycle decision or recovery data. */
export function noContentChanges(diff: ReviewSnapshot & {missing?: boolean}): boolean {
	return !diff.missing && !diff.deleted && !diff.created && !diff.originalPath && !diff.renameUndo &&
		!diff.savedDrafts?.length && !diff.conflicted && !unresolvedRename(diff) &&
		diff.oldContent === diff.newContent && diff.draftContent === diff.newContent &&
		(diff.matchContent ?? diff.newContent) === diff.newContent;
}

export interface ReviewSnapshot extends LifecycleState {
	oldContent: string;
	/** The disk version against which this draft was reviewed. */
	newContent: string;
	draftContent: string;
	conflicted: boolean;
}

export interface PersistedDiffEntry extends LifecycleState {
	path: string;
	oldContent: string;
	newContent: string;
	draftContent?: string;
}

export function restoreReview(entry: PersistedDiffEntry, current: string): ReviewSnapshot | null {
	const draft = entry.draftContent ?? entry.newContent;
	if (draft !== entry.newContent) {
		return {oldContent: entry.oldContent, newContent: entry.newContent,
			draftContent: draft, conflicted: current !== entry.newContent};
	}
	if (current === entry.oldContent) {
		if (entry.created || entry.deleted || entry.originalPath) return null;
		return {oldContent: current, newContent: current, draftContent: current, conflicted: false,
			returnedToOriginal: entry.returnedToOriginal || entry.newContent !== entry.oldContent || undefined};
	}
	return {oldContent: entry.oldContent, newContent: current, draftContent: current, conflicted: false};
}

export class ReviewConflictError extends Error {
	constructor() {
		super("The file changed after this review started.");
	}
}

/** Compare inside Vault.process so checking and writing use one file operation. */
export async function writeReviewedContent(vault: Pick<Vault, "process">, file: TFile,
	expected: string, result: string, beforeWrite: () => void): Promise<void> {
	await vault.process(file, current => {
		if (current !== expected) throw new ReviewConflictError();
		beforeWrite();
		return result;
	});
}

export function hasDraft(review: ReviewSnapshot): boolean {
	if (review.draftContent !== review.newContent || review.savedDrafts?.length) return true;
	const undo = review.renameUndo;
	if (!undo) return false;
	// Undo can recover a custom combined result even after the active draft
	// has returned to the file contents.
	const combined = undo.resultDraft;
	if (combined !== undefined && combined !== review.newContent &&
		combined !== undo.source.draftContent && combined !== undo.target?.draftContent) return true;
	return hasDraft(undo.source) || !!undo.target && hasDraft(undo.target);
}
