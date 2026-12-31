import {App, Modal} from "obsidian";
import type {PendingDiff} from "./DiffView";
import type {RenameMatcher} from "./renameMatcher";
import {candidateLabel} from "./renameSimilarity";
import {renderFilename} from "./renamePaths";
import {count, renameAnswers, renameHints} from "./reviewActions";
import {prepareRenameBatch, applyRenameBatchRow, type BatchRenameAction, type RenameBatchRow} from "./renameBatch";

export class RenameBatchModal extends Modal {
	private running = false;
	private closed = false;
	constructor(app: App, private reviews: Map<string, PendingDiff>, private matcher: RenameMatcher,
		private paths: string[], private action: BatchRenameAction, private kept: (reviews: PendingDiff[]) => void) { super(app); }

	onOpen(): void {
		this.modalEl.addClass("diff-rename-batch-modal");
		const keep = this.action === "keep";
		this.titleEl.setText(keep ? "Were these files renamed?" : "Are these different files?");
		this.contentEl.createEl("p", {text: keep ? `Check the old and new names. ${renameHints.keep}`
			: "Drift does not suggest these pairs again. Files on disk do not change."});
		const status = this.contentEl.createEl("p", {text: "Checking files…", attr: {role: "status"}});
		const list = this.contentEl.createDiv({cls: "diff-rename-batch-list"});
		const controls = this.contentEl.createDiv({cls: "diff-rename-batch-controls"});
		const cancel = controls.createEl("button", {text: "Cancel"});
		cancel.title = "Nothing changes.";
		cancel.addEventListener("click", () => this.close());
		const confirm = controls.createEl("button", {text: "Checking…", cls: "mod-cta diff-rename-batch-confirm"});
		confirm.title = renameHints.keep;
		confirm.disabled = true;
		void prepareRenameBatch(this.matcher, this.reviews, this.paths, this.action, () => !this.closed).then(rows => {
			if (this.closed) return;
			const eligible = rows.filter(row => !row.reason);
			const labels = new Map<RenameBatchRow, HTMLElement>();
			const groups = new Map<string, HTMLElement>();
			for (const row of rows) {
				const folder = (path: string) => path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "Vault root";
				const group = keep && row.targetPath ? `${folder(row.sourcePath)} → ${folder(row.targetPath)}` : folder(row.sourcePath);
				let groupEl = groups.get(group);
				if (!groupEl) {
					groupEl = list.createDiv();
					const heading = groupEl.createEl("h4", {cls: "diff-rename-batch-heading"});
					if (keep && row.targetPath) {
						const from = folder(row.sourcePath), to = folder(row.targetPath);
						renderFilename(heading, from, to);
						heading.appendText(" → ");
						renderFilename(heading, to, from);
					} else heading.setText(group);
					groups.set(group, groupEl);
				}
				const item = groupEl.createDiv({cls: "diff-rename-batch-row"});
				renderFilename(item.createDiv(), row.sourcePath, row.targetPath);
				if (keep && row.targetPath) {
					const destination = item.createDiv({text: "→ "});
					renderFilename(destination, row.targetPath, row.sourcePath);
				}
				const detail = item.createDiv();
				if (row.reason) { detail.setText(row.reason); detail.addClass("diff-rename-batch-error"); }
				else if (!keep) detail.setText("Ready");
				else detail.createSpan({
					cls: `diff-rename-match-score is-${row.score === 1 ? "identical" : (row.score ?? 0) >= 0.97 ? "similar" : "different"}`,
					text: candidateLabel(row.score ?? 0),
				});
				labels.set(row, detail);
			}
			status.setText(`${eligible.length} ready · ${rows.length - eligible.length} with a question`);
			confirm.setText(keep ? `Yes, keep ${count(eligible.length, "rename")}` : `${renameAnswers.no} (${eligible.length})`);
			confirm.disabled = eligible.length === 0;
			let finished = false;
			confirm.addEventListener("click", () => {
				if (finished) { this.close(); return; }
				if (this.running) return;
				this.running = true;
				confirm.disabled = true;
				cancel.setText("Stop");
				void (async () => {
					let done = 0, failed = 0;
					const closed: PendingDiff[] = [];
					for (const row of eligible) {
						if (this.closed) break;
						try {
							await applyRenameBatchRow(this.matcher, this.reviews, row, this.action, reviews => closed.push(...reviews));
							done++;
							labels.get(row)?.setText(keep ? "Kept" : "Different files");
						} catch (error) {
							failed++;
							labels.get(row)?.setText(error instanceof Error ? error.message : "This did not work. Nothing changed. Try again.");
							labels.get(row)?.addClass("diff-rename-batch-error");
						}
						status.setText(`${done} done · ${failed} failed · ${eligible.length - done - failed} left`);
						await new Promise<void>(resolve => window.setTimeout(resolve, 0));
					}
					// One answer for many files needs one Undo.
					if (closed.length) this.kept(closed);
					this.running = false;
					finished = true;
					cancel.remove();
					confirm.setText("Close window");
					confirm.title = "";
					confirm.disabled = false;
				})();
			});
		}).catch(error => { if (!this.closed) status.setText(error instanceof Error ? error.message : "Drift cannot check the files."); });
	}
	onClose(): void { this.closed = true; this.contentEl.empty(); }
}
