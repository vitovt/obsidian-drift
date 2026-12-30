import {App, FuzzySuggestModal, Modal, Setting, TFile} from "obsidian";
import {MergeView} from "@codemirror/merge";
import {EditorView, lineNumbers} from "@codemirror/view";
import {EditorState} from "@codemirror/state";
import type {PendingDiff} from "./DiffView";
import type {RenameMatcher} from "./renameMatcher";
import {searchRenameFiles} from "./renameSearch";
import {candidateLabel} from "./renameSimilarity";
import {renamePath, renamePaths} from "./renamePaths";
import {previewCurrent, type AssociationPreview} from "./renameAssociation";
import {renderRenameResolution} from "./renameResolution";

class RenameFilePicker extends FuzzySuggestModal<TFile> {
	constructor(app: App, private source: string, private select: (file: TFile) => void) {
		super(app);
		this.setPlaceholder("Select the renamed Markdown file");
	}
	getItems(): TFile[] { return this.app.vault.getMarkdownFiles().filter(file => file.path !== this.source); }
	getItemText(file: TFile): string { return file.path; }
	onChooseItem(file: TFile): void { this.select(file); }
}

/** Association changes review metadata only. File contents are never written here. */
export class RenameReviewModal extends Modal {
	private preview?: MergeView;
	private previewEl!: HTMLElement;
	private footer!: HTMLElement;
	private paths!: HTMLElement;
	private options!: HTMLElement;
	private requestedPath?: string;
	private status!: HTMLElement;
	private confirmButton!: HTMLButtonElement;
	private selected?: {path: string; content: string; preview: AssociationPreview; result?: string; valid?: boolean};
	private confirming = false;
	private resolutionEl!: HTMLElement;
	private generation = 0;
	private closed = false;
	private searchGeneration = 0;
	private searchResults!: HTMLElement;

	constructor(app: App, private path: string, private diff: PendingDiff, private matcher: RenameMatcher,
		private initialPath?: string) { super(app); }

	onOpen(): void {
		this.modalEl.addClass("diff-rename-modal");
		this.titleEl.setText("Link to existing file");
		renamePath(this.contentEl.createDiv({cls: "diff-rename-paths"}), "From", this.path, true);
		this.contentEl.createEl("p", {text: "Matches compare the last observed source text with each candidate. The main review compares the saved original with the destination."});
		const candidates = this.diff.renameCandidates ?? [];
		if (!candidates.length) this.contentEl.createEl("p", {text: "No automatic match found. You can select a file manually."});
		for (const candidate of candidates) {
			const setting = new Setting(this.contentEl);
			renamePath(setting.nameEl, "To", candidate.path, true, this.path);
			setting
				.setDesc(candidateLabel(candidate.score))
				.addButton(button => button.setButtonText("Preview").setTooltip("Compare this destination with the last observed file.").onClick(() => { void this.select(candidate.path); }));
		}
		this.searchResults = this.contentEl.createDiv();
		new Setting(this.contentEl)
			.addButton(button => button.setButtonText("Find matches in vault").setTooltip("Search the vault for files with similar text.").onClick(() => { void this.search(); }))
			.addButton(button => button.setButtonText("Cancel search").setTooltip("Stop looking for additional matches.").onClick(() => { this.searchGeneration++; this.searchResults.setText("Search cancelled."); }))
			.addButton(button => button.setButtonText("Select another file…").setTooltip("Pick a destination manually and preview it.").onClick(() => {
				new RenameFilePicker(this.app, this.path, file => { void this.select(file.path); }).open();
			}))
			.addButton(button => button.setButtonText("Treat as separate files").setTooltip("Dismiss suggested links without changing any files.").onClick(() => { this.matcher.keepSeparate(this.diff); this.close(); }));
		if (this.diff.draftContent !== this.diff.newContent) this.contentEl.createEl("p", {text: "Your edited result and undo history will be preserved. The preview compares the last known contents with the selected file."});
		this.paths = this.contentEl.createDiv();
		this.previewEl = this.contentEl.createDiv({cls: "diff-rename-preview"});
		this.resolutionEl = this.contentEl.createDiv();
		const footer = this.footer = this.modalEl.createDiv({cls: "diff-rename-footer"});
		this.status = footer.createDiv({cls: "diff-rename-status", attr: {"aria-live": "polite"}});
		this.status.setText("Preview a candidate before confirming the rename.");
		this.options = footer.createDiv({cls: "diff-rename-options"});
		new Setting(footer)
			.addButton(button => button.setButtonText("Cancel").setTooltip("Close this preview without confirming a rename.").onClick(() => this.close()))
			.addButton(button => button.setButtonText("Refresh preview").setTooltip("Read the selected file again and recheck the link.").onClick(() => {
				if (this.requestedPath) void this.select(this.requestedPath);
			}))
			.addButton(button => {
				button.setButtonText("Confirm rename").setTooltip("Link these paths and keep any content changes open for review.").setCta().onClick(() => { void this.confirm(); });
				this.confirmButton = button.buttonEl;
				this.confirmButton.disabled = true;
			});
		const initialPath = this.initialPath ?? (candidates.length === 1 ? candidates[0]!.path : undefined);
		if (initialPath) void this.select(initialPath);
	}

	private async search(): Promise<void> {
		const generation = ++this.searchGeneration;
		const cancelled = () => this.closed || generation !== this.searchGeneration;
		this.searchResults.setText("Searching vault…");
		try {
			const matches = await searchRenameFiles(this.app.vault, this.path,
				this.diff.matchContent ?? this.diff.newContent, cancelled,
				(checked, total) => { if (!cancelled()) this.searchResults.setText(`Checking ${checked} of ${total} files…`); });
			if (cancelled()) return;
			this.searchResults.empty();
			this.searchResults.createEl("p", {text: matches.length ? "Possible matches — preview before linking." : "No matches found. Large or unreadable files may be skipped; select a file manually."});
			for (const match of matches) {
				new Setting(this.searchResults).setName(match.path)
					.setDesc(candidateLabel(match.score))
					.addButton(button => button.setButtonText("Preview").setTooltip("Compare this destination with the last observed file.").onClick(() => { void this.select(match.path); }));
			}
		} catch (error) {
			if (!cancelled()) this.showError(error, "Could not search the vault.");
		}
	}

	private async select(path: string): Promise<void> {
		if (this.confirming) return;
		const generation = ++this.generation;
		this.requestedPath = path;
		this.paths.empty();
		this.options.empty();
		this.selected = undefined;
		this.confirmButton.disabled = true;
		this.preview?.destroy(); this.preview = undefined;
		this.previewEl.empty();
		this.resolutionEl.empty();
		this.previewEl.after(this.resolutionEl);
		this.confirmButton.toggle(true);
		this.status.removeClass("is-error");
		this.status.setText("Loading preview…");
		try {
			const file = this.app.vault.getAbstractFileByPath(path);
			if (!(file instanceof TFile) || file.extension !== "md") throw new Error("The selected Markdown file is no longer available.");
			if (file.stat.size > 1024 * 1024 || (this.diff.matchContent ?? this.diff.newContent).length > 1024 * 1024) throw new Error("This file exceeds the 1 MB rename preview limit.");
			const preview = this.matcher.preview(this.diff, path);
			const content = await this.app.vault.read(file);
			if (this.closed || generation !== this.generation) return;
			if (file.path !== path || this.app.vault.getAbstractFileByPath(path) !== file) throw new Error("The selected file moved. Select it again.");
			if (!previewCurrent(preview, this.diff, this.matcher.preview(this.diff, path).target)) throw new Error("The reviews changed. Refresh the preview before linking.");
			const extensions = [lineNumbers(), EditorView.lineWrapping, EditorState.readOnly.of(true), EditorView.editable.of(false)];
			this.preview = new MergeView({parent: this.previewEl,
				a: {doc: this.diff.matchContent ?? this.diff.newContent, extensions}, b: {doc: content, extensions},
				highlightChanges: true, diffConfig: {scanLimit: 500, timeout: 50}});
			this.status.empty();
			renamePaths(this.paths, this.path, path, true);
			const hint = this.status.createSpan({text: "Confirm rename links this review to the selected file without moving or modifying files."});
			this.selected = {path, content, preview};
			const kind = renderRenameResolution(this.resolutionEl, this.diff, preview, content, result => {
				if (this.selected?.preview !== preview || this.selected.valid === false || this.confirming) return;
				this.selected.result = result;
				this.confirmButton.disabled = false;
			});
			if (kind === "blocked") {
				this.previewEl.before(this.resolutionEl);
				this.confirmButton.toggle(false);
				hint.setText("Separating this pair opens the destination review and keeps both histories.");
				const actions = this.options;
				const current = () => {
					if (previewCurrent(preview, this.diff, this.matcher.preview(this.diff, path).target)) return true;
					this.showError("The reviews changed. Refresh the preview.", "Refresh the preview.");
					return false;
				};
				if (this.diff.onKeepGroup) {
					const keep = actions.createEl("button", {cls: "mod-cta diff-keep-group", text: "Close linked reviews without deciding…"});
					keep.title = "Check the linked group before keeping the current files and paths.";
					keep.addEventListener("click", () => {
						if (!current()) return;
						this.close();
						this.diff.onKeepGroup?.(path);
					});
				}
				const separate = actions.createEl("button", {text: "Treat this pair as separate"});
				separate.title = "Dismiss only this link and keep both files unchanged.";
				separate.addEventListener("click", () => {
					if (!current()) return;
					this.matcher.separatePair(this.path, path);
					this.close();
					this.diff.onShowReview?.(path);
				});
			}
			this.confirmButton.disabled = kind !== "combine";
		} catch (error) {
			if (!this.closed && generation === this.generation) this.showError(error, "Could not load preview.");
		}
	}

	private async confirm(): Promise<void> {
		if (this.confirmButton.disabled || this.selected?.valid === false) return;
		if (!this.selected) {
			this.showError("Preview a candidate before confirming the rename.", "Select a file first.");
			return;
		}
		this.confirmButton.disabled = true;
		this.confirming = true;
		this.resolutionEl?.querySelectorAll<HTMLButtonElement | HTMLTextAreaElement>("button, textarea")
			.forEach(control => { control.disabled = true; });
		try {
			await this.matcher.confirm(this.path, this.diff, this.selected.path, this.selected.content,
				{preview: this.selected.preview, result: this.selected.result});
			this.close();
		} catch (error) {
			if (!this.closed) {
				this.showError(error, "Could not confirm rename.");
				this.selected.valid = false;
				// A stale preview cannot authorize another attempt; Refresh preview re-enables it.
				this.confirmButton.disabled = true;
			}
		} finally {
			this.confirming = false;
		}
	}

	private showError(error: unknown, fallback: string): void {
		this.status.addClass("is-error");
		this.status.setText(error instanceof Error ? error.message : typeof error === "string" ? error : fallback);
	}

	onClose(): void {
		this.closed = true;
		this.generation++;
		this.preview?.destroy();
		this.footer?.remove();
		this.contentEl.empty();
	}
}
