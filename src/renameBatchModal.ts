import {App, Modal, Notice, type Vault} from "obsidian";
import type {PendingDiff} from "./DiffView";
import type {RenameMatcher} from "./renameMatcher";
import {candidateLabel} from "./renameSimilarity";
import {renderFilename} from "./renamePaths";
import {prepareRenameBatch, applyRenameBatchRow, type BatchRenameAction, type RenameBatchRow} from "./renameBatch";

export class RenameBatchModal extends Modal {
	private running = false;
	private closed = false;
	constructor(app: App, private vault: Vault, private reviews: Map<string, PendingDiff>, private matcher: RenameMatcher,
		private paths: string[], private action: BatchRenameAction) { super(app); }

	onOpen(): void {
		this.modalEl.addClass("diff-rename-batch-modal");
		this.titleEl.setText(this.action === "confirm" ? "Confirm selected renames" : "Treat selected as separate files");
		this.contentEl.createEl("p", {text: this.action === "confirm"
			? "Check the old and new paths. Content similarity does not prove file identity. Linking keeps the originals, drafts and undo history; it does not change files or accept their content changes."
			: "Reject suggested links for the selected missing-file reviews. Originals and drafts are kept. No deletions or content changes are accepted. You can look for matches again later."});
		const status = this.contentEl.createEl("p", {text: "Checking selected reviews…", attr: {role: "status"}});
		const list = this.contentEl.createDiv({cls: "diff-rename-batch-list"});
		const controls = this.contentEl.createDiv({cls: "diff-rename-batch-controls"});
		const cancel = controls.createEl("button", {text: "Cancel"});
		cancel.title = "Close this window.";
		cancel.addEventListener("click", () => this.close());
		const confirm = controls.createEl("button", {text: "Checking…", cls: "mod-cta diff-rename-batch-confirm"});
		confirm.title = this.action === "confirm" ? "Link eligible pairs and leave content edits open." : "Dismiss the eligible links and leave files unchanged.";
		confirm.disabled = true;
		void prepareRenameBatch(this.vault, this.reviews, this.paths, this.action, () => !this.closed).then(rows => {
			if (this.closed) return;
			const eligible = rows.filter(row => !row.reason);
			const labels = new Map<RenameBatchRow, HTMLElement>();
			const groups = new Map<string, HTMLElement>();
			for (const row of rows) {
				const folder = (path: string) => path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "Vault root";
				const group = this.action === "confirm" && row.targetPath ? `${folder(row.sourcePath)} → ${folder(row.targetPath)}` : folder(row.sourcePath);
				let groupEl = groups.get(group);
				if (!groupEl) {
					groupEl = list.createDiv();
					const heading = groupEl.createEl("h4", {cls: "diff-rename-batch-heading"});
					if (this.action === "confirm" && row.targetPath) {
						const from = folder(row.sourcePath), to = folder(row.targetPath);
						renderFilename(heading, from, to);
						heading.appendText(" → ");
						renderFilename(heading, to, from);
					} else heading.setText(group);
					groups.set(group, groupEl);
				}
				const item = groupEl.createDiv({cls: "diff-rename-batch-row"});
				renderFilename(item.createDiv(), row.sourcePath, row.targetPath);
				if (this.action === "confirm" && row.targetPath) {
					const destination = item.createDiv({text: "→ "});
					renderFilename(destination, row.targetPath, row.sourcePath);
				}
				const detail = item.createDiv();
				if (row.reason) { detail.setText(row.reason); detail.addClass("diff-rename-batch-error"); }
				else if (this.action === "separate") detail.setText("Ready to reject suggested links.");
				else detail.createSpan({
					cls: `diff-rename-match-score is-${row.score === 1 ? "identical" : (row.score ?? 0) >= 0.97 ? "similar" : "different"}`,
					text: candidateLabel(row.score ?? 0),
				});
				labels.set(row, detail);
			}
			status.setText(`${eligible.length} ready · ${rows.length - eligible.length} require individual review.`);
			confirm.setText(this.action === "confirm" ? `Confirm renames (${eligible.length})` : `Treat as separate (${eligible.length})`);
			confirm.disabled = eligible.length === 0;
			let finished = false;
			confirm.addEventListener("click", () => {
				if (finished) { this.close(); return; }
				if (this.running) return;
				this.running = true;
				confirm.disabled = true;
				cancel.setText("Stop after current file");
				void (async () => {
					let done = 0, failed = 0;
					for (const row of eligible) {
						if (this.closed) break;
						try {
							await applyRenameBatchRow(this.matcher, this.reviews, row, this.action);
							done++;
							labels.get(row)?.setText(this.action === "confirm" ? "Linked. Review remains open; undo is available." : "Links rejected. Review remains open.");
						} catch (error) {
							failed++;
							labels.get(row)?.setText(error instanceof Error ? error.message : "Could not apply this decision.");
							labels.get(row)?.addClass("diff-rename-batch-error");
						}
						status.setText(`${done} completed · ${failed} failed · ${eligible.length - done - failed} remaining.`);
						await new Promise<void>(resolve => setTimeout(resolve, 0));
					}
					this.running = false;
					finished = true;
					cancel.remove();
					confirm.setText("Finished");
					confirm.disabled = false;
					new Notice(`${done} rename decisions applied; ${failed} failed; ${rows.length - done - failed} skipped or not processed. Reviews remain open.`);
				})();
			});
		}).catch(error => { if (!this.closed) status.setText(error instanceof Error ? error.message : "Could not check selected reviews."); });
	}
	onClose(): void { this.closed = true; this.contentEl.empty(); }
}
