import {App, ButtonComponent, Component, Modal, Notice, Setting, TextComponent} from "obsidian";
import {availableFilename, formatExportFilename} from "./filename";
import {inspectDestination, openExport, saveExport} from "./files";
import {count} from "../reviewActions";
import {createUnifiedExport, ExportEntry} from "./unifiedDiff";

export class ExportModal extends Modal {
	private lifetime = new Component();
	private filename!: TextComponent;
	private status!: HTMLElement;
	private exportButton!: ButtonComponent;
	private checkVersion = 0;
	private closed = false;
	private saving = false;
	private openAfterExport = true;
	private date = new Date();
	private patch = "";

	constructor(app: App, private entries: ExportEntry[], private template: string, private context: number, private unicodePaths: boolean, private omitted = 0) {
		super(app);
	}

	onOpen(): void {
		this.lifetime.load();
		this.titleEl.setText("Export changes");
		if (this.omitted) this.contentEl.createEl("p", {text: `${count(this.omitted)} not included. First answer the question: Renamed?`});
		this.contentEl.createEl("p", {text: `${count(this.entries.length)} · old version → new version · ${count(this.context, "nearby line")}`});
		this.contentEl.createEl("p", {text: "Drift saves the file in the main folder of the vault."});
		new Setting(this.contentEl).setName("File name").addText(text => {
			this.filename = text;
			text.inputEl.addClass("diff-export-filename");
			text.setDisabled(true).onChange(() => { void this.validate(); });
		});
		this.status = this.contentEl.createDiv({cls: "diff-export-status", attr: {"aria-live": "polite"}});
		this.status.setText("Preparing…");
		new Setting(this.contentEl).setName("Open after export")
			.addToggle(toggle => toggle.setValue(this.openAfterExport).onChange(value => { this.openAfterExport = value; }));
		new Setting(this.contentEl)
			.addButton(button => button.setButtonText("Cancel").onClick(() => this.close()))
			.addButton(button => {
				this.exportButton = button.setButtonText("Export").setCta().setDisabled(true).onClick(() => { void this.export(); });
			});
		const refresh = () => { if (!this.saving) void this.validate(); };
		this.lifetime.registerEvent(this.app.vault.on("create", refresh));
		this.lifetime.registerEvent(this.app.vault.on("delete", refresh));
		this.lifetime.registerEvent(this.app.vault.on("rename", refresh));
		void this.prepare();
	}

	private async prepare(): Promise<void> {
		try {
			const name = await availableFilename(formatExportFilename(this.template, this.date),
				path => this.app.vault.adapter.exists(path));
			if (this.closed) return;
			this.patch = createUnifiedExport(this.entries, this.context, this.date, this.unicodePaths);
			if (!this.patch) throw new Error("There are no changes to export.");
			this.filename.setValue(name).setDisabled(false);
			await this.validate();
			this.filename.inputEl.focus();
		} catch (error) { this.showError(error); }
	}

	private async validate(): Promise<boolean> {
		const version = ++this.checkVersion;
		this.exportButton.setDisabled(true);
		try {
			const result = await inspectDestination(this.app, this.filename.getValue());
			if (this.closed || version !== this.checkVersion) return false;
			this.status.toggleClass("is-error", !!result.error || result.exists);
			this.status.toggleClass("is-available", !result.error && !result.exists);
			this.status.setText(result.error ?? (result.exists
				? "This file exists. Drift will replace it."
				: "Drift will create a new file."));
			this.exportButton.setDisabled(!!result.error || !this.patch || this.saving);
			return !result.error;
		} catch (error) {
			if (version === this.checkVersion) this.showError(error);
			return false;
		}
	}

	private async export(): Promise<void> {
		if (this.saving || !this.patch || !await this.validate() || this.saving || this.closed) return;
		this.saving = true;
		this.exportButton.setDisabled(true);
		this.filename.setDisabled(true);
		const name = this.filename.getValue();
		try {
			const file = await saveExport(this.app, name, this.patch);
			new Notice(`Saved to ${file.path}`);
			this.close();
			if (this.openAfterExport) {
				try { await openExport(this.app, file); }
				catch { new Notice(`Saved to ${file.path}. Drift cannot open it.`); }
			}
		} catch (error) {
			this.saving = false;
			this.filename.setDisabled(false);
			this.exportButton.setDisabled(false);
			this.showError(error);
		}
	}

	private showError(error: unknown): void {
		if (this.closed) return;
		this.status.removeClass("is-available");
		this.status.addClass("is-error");
		this.status.setText(error instanceof Error ? error.message : "Drift cannot export the changes.");
	}

	onClose(): void {
		this.closed = true;
		this.checkVersion++;
		this.lifetime.unload();
		this.contentEl.empty();
	}
}
