import {Notice, TFile, type App} from "obsidian";
import type {DiffView, PendingDiff} from "./DiffView";
import {ReviewConflictError, writeReviewedContent, unresolvedRename, noContentChanges} from "./reviewDraft";

const changedAgain = "The file changed again. Compare again.";
const checkLatest = "The file changed again. Check the new text.";
const cannotRead = "Drift cannot read this file. Nothing changed.";
const answerFirst = "First answer the question: Renamed?";

interface ReviewHost {
	app: App;
	reviews: Map<string, PendingDiff>;
	baselines: Map<string, string>;
	applying: Set<string>;
	selfModifyPaths: Set<string>;
	refreshMissing(): void;
	view(): DiffView | null;
	changed(): void;
	make(path: string, original: string, result: string): PendingDiff;
	setRestoringPath(path: string | null): void;
}

/** File effects and their preconditions, separate from detection and presentation. */
export class ReviewOperations {
	constructor(private host: ReviewHost) {}

	/** Close only the unchanged version shown; never write, create or move a file. */
	async closeUnchanged(path: string, diff: PendingDiff): Promise<boolean> {
		const {reviews, app, applying} = this.host;
		if (reviews.get(path) !== diff || applying.has(path) || !noContentChanges(diff)) return false;
		const file = app.vault.getAbstractFileByPath(path);
		if (!(file instanceof TFile)) { this.host.refreshMissing(); return false; }
		applying.add(path);
		try {
			const current = await app.vault.read(file);
			if (reviews.get(path) !== diff || file.path !== path || app.vault.getAbstractFileByPath(path) !== file || !noContentChanges(diff)) return false;
			if (current !== diff.oldContent) {
				this.showLatest(path, diff, current);
				return false;
			}
			reviews.delete(path);
			this.host.baselines.set(path, current);
			this.host.changed();
			return true;
		} catch {
			new Notice(cannotRead);
			return false;
		} finally { applying.delete(path); }
	}

	/** A filesystem event may still be queued, or tracking was off. Show the text that was read now. */
	private showLatest(path: string, diff: PendingDiff, current: string): void {
		diff.newContent = diff.draftContent = diff.matchContent = current;
		diff.returnedToOriginal = undefined;
		diff.editorState = undefined;
		this.host.baselines.set(path, current);
		this.host.view()?.addFile(path, diff);
		this.host.changed();
		new Notice(checkLatest);
	}

	/** Apply only to the version reviewed, leaving failed/conflicting drafts open. */
	async completeReview(path: string, diff: PendingDiff, content: string, accept = false): Promise<boolean> {
		if (this.host.reviews.get(path) !== diff || this.host.applying.has(path)) return false;
		const recovering = diff.missing || diff.deleted;
		this.host.refreshMissing();
		const file = this.host.app.vault.getAbstractFileByPath(path);
		if (unresolvedRename(diff)) { new Notice(answerFirst); return false; }

		if (diff.conflicted && !diff.missing) {
			new Notice(changedAgain);
			return false;
		}
		this.host.applying.add(path);
		try {
			if (diff.created && !accept) {
				if (file instanceof TFile) {
					const current = await this.host.app.vault.read(file);
					if (current !== diff.newContent || file.path !== path || this.host.reviews.get(path) !== diff) throw new ReviewConflictError();
					await this.host.app.fileManager.trashFile(file);
				}
				this.host.reviews.delete(path);
				this.host.baselines.delete(path);
				this.host.changed();
				return true;
			}
			const restorePath = diff.originalPath && !accept;
			if (restorePath) {
				const target = diff.originalPath!;
				if (this.host.app.vault.getAbstractFileByPath(target)) throw new Error("Another file has the old name.");
				const parent = target.slice(0, target.lastIndexOf("/"));
				if (target.includes("/") && !this.host.app.vault.getAbstractFileByPath(parent)) throw new Error("The old folder is not there. Create it, then try again.");
			}
			if (!(file instanceof TFile)) {
				if (accept && !recovering) throw new ReviewConflictError();
				await this.ensureParentFolders(path);
				// create refuses an occupied path, including files arriving during sync.
				if (this.host.reviews.get(path) !== diff) throw new ReviewConflictError();
				await this.host.app.vault.create(path, content);
				if (restorePath) {
					const recreated = this.host.app.vault.getAbstractFileByPath(path);
					if (!(recreated instanceof TFile)) throw new ReviewConflictError();
					this.host.setRestoringPath(path);
					try { await this.host.app.vault.rename(recreated, diff.originalPath!); }
					finally { this.host.setRestoringPath(null); }
				}
			} else if (content === diff.newContent) {
				// Acknowledgement must not emit a write. The user can keep only the text that was on the screen.
				const current = await this.host.app.vault.read(file);
				if (this.host.reviews.get(path) !== diff || file.path !== path || this.host.app.vault.getAbstractFileByPath(path) !== file) return false;
				if (current !== diff.newContent) {
					if (!accept || diff.draftContent !== diff.newContent) throw new ReviewConflictError();
					this.showLatest(path, diff, current);
					return false;
				}
			} else {
				await writeReviewedContent(this.host.app.vault, file, diff.newContent, content, () => {
					if (this.host.reviews.get(path) !== diff || file.path !== path || this.host.app.vault.getAbstractFileByPath(path) !== file) throw new ReviewConflictError();
					this.host.selfModifyPaths.add(path);
				});
			}
			if (file instanceof TFile && (file.path !== path || this.host.app.vault.getAbstractFileByPath(path) !== file)) throw new ReviewConflictError();
			if (file instanceof TFile && !(accept && content === diff.newContent)) {
				// A later rename failure must not make the successful content write look stale.
				diff.newContent = content;
			}
			if (restorePath && file instanceof TFile) {
				if (file.path !== path || this.host.reviews.get(path) !== diff) throw new ReviewConflictError();
				this.host.setRestoringPath(path);
				try { await this.host.app.vault.rename(file, diff.originalPath!); }
				finally { this.host.setRestoringPath(null); }
				this.host.baselines.delete(path);
			}
			if (this.host.reviews.get(path) === diff) this.host.reviews.delete(path);
			if (!(file instanceof TFile)) {
				diff.deleted = false;
				diff.missing = false;
			}
			this.host.baselines.set(restorePath ? diff.originalPath! : path, content);
			this.host.changed();
			return true;
		} catch (error) {
			this.host.selfModifyPaths.delete(path);
			if (error instanceof ReviewConflictError) {
				diff.conflicted = true;
				this.host.view()?.updateReviewStatus(path);
				new Notice(changedAgain);
			} else {
				console.error("Drift: could not apply review", error);
				new Notice(`Drift cannot do this. ${error instanceof Error ? error.message : ""} Your edit is safe in Drift.`, 12000);
			}
			this.host.changed();
			return false;
		} finally {
			this.host.applying.delete(path);
		}
	}

	private async ensureParentFolders(path: string): Promise<void> {
		const parts = path.split("/");
		parts.pop();
		let parent = "";
		for (const part of parts) {
			parent = parent ? `${parent}/${part}` : part;
			if (!this.host.app.vault.getAbstractFileByPath(parent)) await this.host.app.vault.createFolder(parent);
		}
	}

	keepDeletion(path: string, diff: PendingDiff): Promise<boolean> {
		if (unresolvedRename(diff)) { new Notice(answerFirst); return Promise.resolve(false); }
		if (this.host.reviews.get(path) !== diff || this.host.applying.has(path)) return Promise.resolve(false);
		if (this.host.app.vault.getAbstractFileByPath(path)) {
			this.host.refreshMissing();
			new Notice("The file is back. Compare again.");
			return Promise.resolve(false);
		}
		this.host.reviews.delete(path);
		this.host.baselines.delete(path);
		this.host.changed();
		return Promise.resolve(true);
	}

	/** Compare the preserved draft against the latest disk version, without writing. */
	async reviewLatest(path: string, previous: PendingDiff): Promise<void> {
		if (this.host.reviews.get(path) !== previous || this.host.applying.has(path)) return;
		const file = this.host.app.vault.getAbstractFileByPath(path);
		if (!(file instanceof TFile)) return;
		try {
			const current = await this.host.app.vault.read(file);
			if (this.host.reviews.get(path) !== previous) return;
			const diff = this.host.make(path, previous.renameUndo ? previous.oldContent : current, current);
			diff.draftContent = previous.draftContent;
			diff.renameSources = previous.renameSources;
			diff.originalPath = previous.originalPath;
			diff.created = previous.created;
			diff.renameUndo = previous.renameUndo;
			diff.savedDrafts = previous.savedDrafts;
			diff.renameExcluded = previous.renameExcluded;
			this.host.reviews.set(path, diff);
			this.host.view()?.addFile(path, diff);
			this.host.changed();
		} catch (error) {
			console.error("Drift: could not read latest version", error);
			new Notice(cannotRead);
		}
	}

}
