import type {PendingDiff} from "./DiffView";
import {associationPreview, previewCurrent, type AssociationPreview} from "./renameAssociation";
import {RenameContentChangedError, type MovePreview} from "./renameAssociationOperations";
import type {RenameMatcher} from "./renameMatcher";
import {fingerprint, similarity} from "./renameSimilarity";
import type {RecordKeep} from "./undoKeep";

export type BatchRenameAction = "keep" | "separate";
export interface RenameBatchRow {
	sourcePath: string;
	source: PendingDiff;
	targetPath?: string;
	preview: AssociationPreview;
	candidates: string;
	move?: MovePreview;
	score?: number;
	reason?: string;
}

export function batchRenameSource(diff: PendingDiff): boolean {
	return !!((diff.missing || diff.deleted) && (diff.renameCandidates?.length || diff.renameDecisionPending));
}

function candidateState(diff: PendingDiff): string { return JSON.stringify(diff.renameCandidates ?? []); }

/** Capture only the selected pairs. Reading and checking never closes a review. */
export async function prepareRenameBatch(matcher: RenameMatcher, reviews: Map<string, PendingDiff>, paths: string[], action: BatchRenameAction, active: () => boolean = () => true): Promise<RenameBatchRow[]> {
	const rows: RenameBatchRow[] = [];
	for (const sourcePath of [...new Set(paths)]) {
		if (!active()) break;
		const source = reviews.get(sourcePath);
		if (!source) continue;
		const targetPath = source.renameCandidates?.[0]?.path;
		const row: RenameBatchRow = {sourcePath, source, targetPath,
			preview: associationPreview(source, reviews.get(targetPath ?? "")), candidates: candidateState(source)};
		rows.push(row);
		if (!batchRenameSource(source)) { row.reason = "The files changed. Compare again."; continue; }
		if (action === "separate") continue;
		if (!targetPath || source.renameCandidates?.length !== 1) { row.reason = "There are two or more similar files. Choose one."; continue; }
		try {
			const move = await matcher.previewMove(source, targetPath);
			row.reason = move.reason;
			if (row.reason) continue;
			row.move = move;
			const text = source.matchContent ?? source.newContent;
			if (text === move.content) row.score = 1;
			else {
				const a = fingerprint(text), b = fingerprint(move.content);
				row.score = a && b ? similarity(a, b) : 0;
				if (row.score < 0.8) row.reason = "The files changed. Compare again.";
			}
		} catch (error) { row.reason = error instanceof Error ? error.message : "Drift cannot read this file. Nothing changed."; }
	}
	return rows;
}

/** Each row uses the same checks as the answer for one file. */
export async function applyRenameBatchRow(matcher: RenameMatcher, reviews: Map<string, PendingDiff>, row: RenameBatchRow, action: BatchRenameAction, record: RecordKeep): Promise<void> {
	if (row.reason) throw new Error(row.reason);
	if (action === "keep") {
		if (!row.move) throw new RenameContentChangedError();
		await matcher.keepMove(row.move, record, () => true);
		return;
	}
	const source = reviews.get(row.sourcePath);
	if (source !== row.source || !previewCurrent(row.preview, source, reviews.get(row.targetPath ?? "")) ||
		candidateState(source) !== row.candidates || !batchRenameSource(source)) throw new RenameContentChangedError();
	matcher.keepSeparate(source);
}
