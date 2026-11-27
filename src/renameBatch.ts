import {TFile, type Vault} from "obsidian";
import type {PendingDiff} from "./DiffView";
import {associationPreview, previewCurrent, planAssociation, type AssociationPreview} from "./renameAssociation";
import type {RenameMatcher} from "./renameMatcher";
import {fingerprint, similarity} from "./renameSimilarity";

export type BatchRenameAction = "confirm" | "separate";
export interface RenameBatchRow {
	sourcePath: string;
	source: PendingDiff;
	targetPath?: string;
	preview: AssociationPreview;
	candidates: string;
	content?: string;
	score?: number;
	reason?: string;
}

export function batchRenameSource(diff: PendingDiff): boolean {
	return !!((diff.missing || diff.deleted) && (diff.renameCandidates?.length || diff.renameDecisionPending));
}

function candidateState(diff: PendingDiff): string { return JSON.stringify(diff.renameCandidates ?? []); }

function pairProblem(reviews: Map<string, PendingDiff>, row: RenameBatchRow): string | undefined {
	const source = reviews.get(row.sourcePath);
	if (source !== row.source || !previewCurrent(row.preview, source, reviews.get(row.targetPath ?? "")) ||
		candidateState(source) !== row.candidates || !batchRenameSource(source)) return "The review or suggested links changed. Reopen this dialog.";
	if (!row.targetPath || source.renameCandidates?.length !== 1) return "Select a single match in Review match first.";
	if ([...reviews].some(([path, other]) => path !== row.sourcePath && other.renameCandidates?.some(candidate => candidate.path === row.targetPath))) {
		return "Another missing-file review also suggests this destination. Review the links individually.";
	}
	return undefined;
}

/** Capture only the selected pairs. Reading and checking never accepts a review. */
export async function prepareRenameBatch(vault: Vault, reviews: Map<string, PendingDiff>, paths: string[], action: BatchRenameAction, active: () => boolean = () => true): Promise<RenameBatchRow[]> {
	const rows: RenameBatchRow[] = [];
	for (const sourcePath of [...new Set(paths)]) {
		if (!active()) break;
		const source = reviews.get(sourcePath);
		if (!source) continue;
		const targetPath = source.renameCandidates?.[0]?.path;
		const row: RenameBatchRow = {sourcePath, source, targetPath,
			preview: associationPreview(source, reviews.get(targetPath ?? "")), candidates: candidateState(source)};
		rows.push(row);
		if (!batchRenameSource(source)) { row.reason = "Not an unresolved missing-file review."; continue; }
		if (action === "separate") continue;
		row.reason = pairProblem(reviews, row);
		if (row.reason || !targetPath) continue;
		const target = vault.getAbstractFileByPath(targetPath);
		if (vault.getAbstractFileByPath(sourcePath) || !(target instanceof TFile) || target.extension !== "md") {
			row.reason = "The source is present or the destination is missing. Review the paths again."; continue;
		}
		try {
			const current = await vault.read(target);
			row.reason = pairProblem(reviews, row);
			if (row.reason) continue;
			if (vault.getAbstractFileByPath(sourcePath) || target.path !== targetPath || vault.getAbstractFileByPath(targetPath) !== target) {
				row.reason = "The files moved or reappeared while checking. Reopen this dialog."; continue;
			}
			const other = reviews.get(targetPath);
			if (source.conflicted || other?.conflicted) { row.reason = "A content conflict needs individual review."; continue; }
			if (source.draftContent !== source.newContent || other && other.draftContent !== other.newContent) {
				row.reason = "An edited draft needs individual review."; continue;
			}
			const plan = planAssociation(source, other, current);
			if (plan.kind !== "combine") { row.reason = plan.reason; continue; }
			row.content = current;
			const text = source.matchContent ?? source.newContent;
			if (text === current) row.score = 1;
			else {
				const a = fingerprint(text), b = fingerprint(current);
				row.score = a && b ? similarity(a, b) : 0;
				if (row.score < 0.8) row.reason = "The current contents no longer support this suggestion. Review the match individually.";
			}
		} catch (error) { row.reason = error instanceof Error ? error.message : "Could not read the destination."; }
	}
	return rows;
}

/** Each row uses the same guarded, persistent, undoable association as a single confirmation. */
export async function applyRenameBatchRow(matcher: RenameMatcher, reviews: Map<string, PendingDiff>, row: RenameBatchRow, action: BatchRenameAction): Promise<void> {
	if (row.reason) throw new Error(row.reason);
	if (action === "separate") {
		const source = reviews.get(row.sourcePath);
		if (source !== row.source || !previewCurrent(row.preview, source, reviews.get(row.targetPath ?? "")) ||
			candidateState(source) !== row.candidates || !batchRenameSource(source)) throw new Error("The review changed. Reopen this dialog.");
		matcher.keepSeparate(source);
		return;
	}
	const problem = pairProblem(reviews, row);
	if (problem) throw new Error(problem);
	if (row.content === undefined || !row.targetPath) throw new Error("Preview this pair before confirming.");
	await matcher.confirm(row.sourcePath, row.source, row.targetPath, row.content, {preview: row.preview, validate: () => {
		const changed = pairProblem(reviews, row);
		if (changed) throw new Error(changed);
	}});
}
