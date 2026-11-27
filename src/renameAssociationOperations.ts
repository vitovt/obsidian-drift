import {TFile, type Vault} from "obsidian";
import type {PendingDiff} from "./DiffView";
import {snapshotReview, type RenameUndo} from "./reviewDraft";
import {markPresent} from "./reviewTransitions";
import {associationPreview, previewCurrent, planAssociation, rebuildRenameSources, AssociationChoiceError, type AssociationPreview} from "./renameAssociation";

interface Host {
	vault: Vault;
	reviews: Map<string, PendingDiff>;
	baselines: Map<string, string>;
	busy(path: string): boolean;
	changed(): void;
	createReview(path: string, original: string, result: string): PendingDiff;
}

export class RenameContentChangedError extends Error {
	constructor() { super("The files or drafts changed. Open a new preview before confirming."); }
}

export interface AssociationOptions {
	preview?: AssociationPreview;
	result?: string;
	/** Additional batch constraints, checked after the last asynchronous read. */
	validate?: () => void;
}

/** File reads and an atomic in-memory transition; never writes Markdown files. */
export class RenameAssociationOperations {
	private active = new Set<string>();
	private disposed = false;
	private undoEditors = new WeakMap<RenameUndo, {source: PendingDiff["editorState"]; target: PendingDiff["editorState"]}>();
	constructor(private host: Host, private associated: (path: string) => void,
		private undone: (path: string, current: string) => void) {}

	dispose(): void { this.disposed = true; }

	async confirm(sourcePath: string, diff: PendingDiff, targetPath: string, expected: string, options: AssociationOptions = {}): Promise<void> {
		await this.run(sourcePath, targetPath, async () => {
			const {vault, reviews} = this.host;
			const target = vault.getAbstractFileByPath(targetPath);
			if (!(target instanceof TFile) || target.extension !== "md" || targetPath === sourcePath) throw new Error("Select an existing Markdown file at a different path.");
			const preview = options.preview ?? associationPreview(diff, reviews.get(targetPath));
			const current = await vault.read(target);
			if (this.disposed || reviews.get(sourcePath) !== diff || vault.getAbstractFileByPath(sourcePath) ||
				target.path !== targetPath || vault.getAbstractFileByPath(targetPath) !== target ||
				this.host.busy(sourcePath) || this.host.busy(targetPath) ||
				!previewCurrent(preview, diff, reviews.get(targetPath))) throw new Error("The files or drafts changed. Open a new preview before confirming.");
			if (current !== expected) throw new RenameContentChangedError();
			options.validate?.();
			const other = reviews.get(targetPath);
			const plan = planAssociation(diff, other, current);
			if (plan.kind === "blocked") throw new Error(plan.reason);
			if (options.result !== undefined && !options.preview) throw new Error("Preview both reviews before choosing a combined result.");
			if (plan.kind === "choose" && options.result === undefined && (other || options.preview)) throw new AssociationChoiceError(plan.reason);
			const result = options.result ?? (plan.kind === "combine" ? plan.result : diff.draftContent);
			const before = snapshotReview(diff), beforeTarget = other && snapshotReview(other);
			const beforeEditor = diff.editorState, targetEditor = other?.editorState;
			const legacyConflict = !other && options.result === undefined && diff.draftContent !== diff.newContent && diff.newContent !== current;
			if (result !== diff.draftContent) diff.editorState = other && result === other.draftContent ? other.editorState : undefined;
			diff.newContent = legacyConflict ? diff.newContent : current;
			diff.draftContent = result;
			diff.conflicted = legacyConflict;
			diff.originalPath ??= sourcePath;
			diff.path = targetPath;
			if (diff.originalPath === targetPath) diff.originalPath = undefined;
			markPresent(diff);
			diff.renameDismissed = false;
			diff.renameSources = [];
			diff.matchContent = current;
			diff.internalReview = false;
			diff.savedDrafts = [...(diff.savedDrafts ?? []), ...(other?.savedDrafts ?? [])];
			const entries = [...reviews];
			const links = entries.flatMap(([source, review]) => ((source === sourcePath ? before : review).renameCandidates ?? [])
				.filter(candidate => candidate.path === targetPath).map(candidate => ({source, score: candidate.score})));
			reviews.clear();
			for (const [path, entry] of entries) {
				if (path !== targetPath) reviews.set(path === sourcePath ? targetPath : path, entry);
			}
			// Keep undo even on a round trip with identical contents.
			this.host.baselines.delete(sourcePath);
			this.host.baselines.set(targetPath, current);
			for (const entry of reviews.values()) entry.renameCandidates = entry.renameCandidates?.filter(candidate => candidate.path !== targetPath);
			diff.renameUndo = {sourcePath, targetPath, source: before, target: beforeTarget, resultDraft: result, links};
			this.undoEditors.set(diff.renameUndo, {source: beforeEditor, target: targetEditor});
			rebuildRenameSources(reviews);
			this.associated(targetPath);
			this.host.changed();
		});
	}

	async undo(diff: PendingDiff): Promise<void> {
		const saved = diff.renameUndo;
		if (!saved) throw new Error("Undo data is not available for this older association.");
		const {sourcePath, targetPath} = saved;
		await this.run(sourcePath, targetPath, async () => {
			const {vault, reviews} = this.host;
			const target = vault.getAbstractFileByPath(targetPath);
			if (!(target instanceof TFile)) throw new Error("The associated file is missing. Restore it before undoing the association.");
			const preview = associationPreview(diff);
			const latest = await vault.read(target);
			if (this.disposed || reviews.get(targetPath) !== diff || diff.path !== targetPath || diff.renameUndo !== saved ||
				vault.getAbstractFileByPath(sourcePath) || reviews.has(sourcePath) ||
				vault.getAbstractFileByPath(targetPath) !== target || target.path !== targetPath ||
				this.host.busy(sourcePath) || this.host.busy(targetPath) || !previewCurrent(preview, diff)) {
				throw new Error("The paths or reviews changed. Resolve them before undoing this association.");
			}
			const draft = diff.draftContent, editor = diff.editorState;
			const alternatives = diff.savedDrafts ?? [];
			const combined = saved.resultDraft;
			const combinedIsAlternative = combined !== undefined && combined !== saved.source.draftContent &&
				combined !== saved.target?.draftContent && combined !== diff.newContent;
			const changedDraft = draft !== (saved.resultDraft ?? diff.newContent);
			Object.assign(diff, snapshotReview(saved.source));
			diff.path = sourcePath;
			diff.missing = true;
			diff.editorState = this.undoEditors.get(saved)?.source;
			if (changedDraft && !saved.target) { diff.draftContent = draft; diff.editorState = editor; }
			if (changedDraft && saved.target && draft !== diff.draftContent && draft !== saved.target.draftContent) {
				diff.savedDrafts = [...(diff.savedDrafts ?? []), {label: "Result edited after association", content: draft}];
			}
			if (combinedIsAlternative && !diff.savedDrafts?.some(item => item.content === combined)) {
				(diff.savedDrafts ??= []).push({label: "Combined result", content: combined});
			}
			for (const alternative of alternatives) {
				if (!diff.savedDrafts?.some(item => item.content === alternative.content)) (diff.savedDrafts ??= []).push(alternative);
			}
			diff.renameDismissed = false;
			diff.renameDecisionPending = true;
			diff.renameCandidates = saved.source.renameCandidates?.filter(candidate => vault.getAbstractFileByPath(candidate.path) instanceof TFile) ?? [];
			reviews.delete(targetPath);
			reviews.set(sourcePath, diff);
			if (saved.target) {
				const other = Object.assign(this.host.createReview(targetPath, saved.target.oldContent, saved.target.newContent), snapshotReview(saved.target));
				other.path = targetPath;
				other.editorState = this.undoEditors.get(saved)?.target;
				other.conflicted = latest !== other.newContent;
				reviews.set(targetPath, other);
			}
			for (const link of saved.links ?? []) {
				const source = reviews.get(link.source);
				if (source && !source.renameDismissed && !source.renameExcluded?.includes(targetPath) &&
					!source.renameCandidates?.some(candidate => candidate.path === targetPath)) {
					(source.renameCandidates ??= []).push({path: targetPath, score: link.score});
				}
			}
			this.host.baselines.set(targetPath, latest);
			rebuildRenameSources(reviews);
			this.undone(targetPath, latest);
			this.host.changed();
		});
	}

	private async run(source: string, target: string, action: () => Promise<void>): Promise<void> {
		if ([source, target].some(path => this.active.has(path) || this.host.busy(path))) throw new Error("The files changed or a review operation is already in progress. Wait and open a new preview.");
		this.active.add(source); this.active.add(target);
		try { await action(); }
		finally { this.active.delete(source); this.active.delete(target); }
	}
}
