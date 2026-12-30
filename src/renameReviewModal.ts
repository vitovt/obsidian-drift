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
import {fileGone, fileTooLarge, RenameContentChangedError} from "./renameAssociationOperations";
import {answer} from "./renameSuggestions";
import {renameAnswers, renameHints} from "./reviewActions";

const chooseFirst = "First choose a file.";

class RenameFilePicker extends FuzzySuggestModal<TFile> {
	constructor(app: App, private source: string, private select: (file: TFile) => void) {
		super(app);
		this.setPlaceholder("Choose the new name of the file");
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
		this.titleEl.setText(`Was ${this.path.split("/").pop()} renamed?`);
		renamePath(this.contentEl.createDiv({cls: "diff-rename-paths"}), "Old name", this.path, true);
		const candidates = this.diff.renameCandidates ?? [];
		if (!candidates.length) this.contentEl.createEl("p", {text: "Drift found no similar file. You can choose a file."});
		for (const candidate of candidates) {
			const setting = new Setting(this.contentEl);
			renamePath(setting.nameEl, "New name", candidate.path, true, this.path);
			setting
				.setDesc(candidateLabel(candidate.score))
				.addButton(button => button.setButtonText("Compare").setTooltip("Compare the two files.").onClick(() => { void this.select(candidate.path); }));
		}
		this.searchResults = this.contentEl.createDiv();
		new Setting(this.contentEl)
			.addButton(button => button.setButtonText("Find similar files").setTooltip("Look for files with similar text.").onClick(() => { void this.search(); }))
			.addButton(button => button.setButtonText("Stop").setTooltip("Stop the search.").onClick(() => { this.searchGeneration++; this.searchResults.setText("Stopped."); }))
			.addButton(button => button.setButtonText(renameAnswers.choose).setTooltip(renameHints.choose).onClick(() => {
				new RenameFilePicker(this.app, this.path, file => { void this.select(file.path); }).open();
			}))
			.addButton(button => button.setButtonText(renameAnswers.no).setTooltip(renameHints.no).onClick(() => { this.matcher.keepSeparate(this.diff); this.close(); }));
		if (this.diff.draftContent !== this.diff.newContent) this.contentEl.createEl("p", {text: "Your edit is safe."});
		this.paths = this.contentEl.createDiv();
		this.previewEl = this.contentEl.createDiv({cls: "diff-rename-preview"});
		this.resolutionEl = this.contentEl.createDiv();
		const footer = this.footer = this.modalEl.createDiv({cls: "diff-rename-footer"});
		this.status = footer.createDiv({cls: "diff-rename-status", attr: {"aria-live": "polite"}});
		this.status.setText(chooseFirst);
		this.options = footer.createDiv({cls: "diff-rename-options"});
		new Setting(footer)
			.addButton(button => button.setButtonText("Cancel").setTooltip("Nothing changes.").onClick(() => this.close()))
			.addButton(button => button.setButtonText("Compare again").setTooltip("Read the file again.").onClick(() => {
				if (this.requestedPath) void this.select(this.requestedPath);
			}))
			.addButton(button => {
				button.setButtonText(renameAnswers.compare).setTooltip(renameHints.compare).setCta().onClick(() => { void this.confirm(); });
				this.confirmButton = button.buttonEl;
				this.confirmButton.disabled = true;
			});
		const initialPath = this.initialPath ?? (candidates.length === 1 ? candidates[0]!.path : undefined);
		if (initialPath) void this.select(initialPath);
	}

	private async search(): Promise<void> {
		const generation = ++this.searchGeneration;
		const cancelled = () => this.closed || generation !== this.searchGeneration;
		this.searchResults.setText("Searching…");
		try {
			const matches = await searchRenameFiles(this.app.vault, this.path,
				this.diff.matchContent ?? this.diff.newContent, cancelled,
				(checked, total) => { if (!cancelled()) this.searchResults.setText(`Checked ${checked} of ${total} files`); });
			if (cancelled()) return;
			this.searchResults.empty();
			this.searchResults.createEl("p", {text: matches.length ? "Similar files" : "Drift found no similar file. You can choose a file."});
			for (const match of matches) {
				new Setting(this.searchResults).setName(match.path)
					.setDesc(candidateLabel(match.score))
					.addButton(button => button.setButtonText("Compare").setTooltip("Compare the two files.").onClick(() => { void this.select(match.path); }));
			}
		} catch (error) {
			if (!cancelled()) this.showError(error, "This did not work. Nothing changed. Try again.");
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
		this.status.setText("Reading the file…");
		try {
			const file = this.app.vault.getAbstractFileByPath(path);
			if (!(file instanceof TFile) || file.extension !== "md") throw new Error(fileGone);
			if (file.stat.size > 1024 * 1024 || (this.diff.matchContent ?? this.diff.newContent).length > 1024 * 1024) throw new Error(fileTooLarge);
			const preview = this.matcher.preview(this.diff, path);
			const content = await this.app.vault.read(file);
			if (this.closed || generation !== this.generation) return;
			if (file.path !== path || this.app.vault.getAbstractFileByPath(path) !== file) throw new Error(fileGone);
			if (!previewCurrent(preview, this.diff, this.matcher.preview(this.diff, path).target)) throw new RenameContentChangedError();
			const extensions = [lineNumbers(), EditorView.lineWrapping, EditorState.readOnly.of(true), EditorView.editable.of(false)];
			this.preview = new MergeView({parent: this.previewEl,
				a: {doc: this.diff.matchContent ?? this.diff.newContent, extensions}, b: {doc: content, extensions},
				highlightChanges: true, diffConfig: {scanLimit: 500, timeout: 50}});
			this.status.empty();
			renamePaths(this.paths, this.path, path, true);
			this.status.createSpan({text: renameHints.keep});
			this.selected = {path, content, preview};
			const kind = renderRenameResolution(this.resolutionEl, this.diff, preview, content, result => {
				if (this.selected?.preview !== preview || this.selected.valid === false || this.confirming) return;
				this.selected.result = result;
				this.confirmButton.disabled = false;
			});
			if (kind === "blocked") {
				this.previewEl.before(this.resolutionEl);
				this.confirmButton.toggle(false);
				const actions = this.options;
				const current = () => {
					if (previewCurrent(preview, this.diff, this.matcher.preview(this.diff, path).target)) return true;
					this.showError(new RenameContentChangedError());
					return false;
				};
				const keep = actions.createEl("button", {cls: "mod-cta", text: renameAnswers.keep});
				keep.title = renameHints.keep;
				keep.addEventListener("click", () => {
					if (!current()) return;
					this.close();
					answer(this.diff.onKeepRename?.(path));
				});
				const separate = actions.createEl("button", {text: renameAnswers.no});
				separate.title = renameHints.no;
				separate.addEventListener("click", () => {
					if (!current()) return;
					this.matcher.separatePair(this.path, path);
					this.close();
					this.diff.onShowReview?.(path);
				});
			}
			this.confirmButton.disabled = kind !== "combine";
		} catch (error) {
			if (!this.closed && generation === this.generation) this.showError(error, "Drift cannot read this file. Nothing changed.");
		}
	}

	private async confirm(): Promise<void> {
		if (this.confirmButton.disabled || this.selected?.valid === false) return;
		if (!this.selected) {
			this.showError(chooseFirst);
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
				this.showError(error);
				this.selected.valid = false;
				// A stale preview cannot authorize another attempt; "Compare again" re-enables it.
				this.confirmButton.disabled = true;
			}
		} finally {
			this.confirming = false;
		}
	}

	private showError(error: unknown, fallback = "This did not work. Nothing changed. Try again."): void {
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
