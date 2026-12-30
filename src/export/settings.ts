import {Setting} from "obsidian";
import type ExternalDiffPlugin from "../main";
import {formatExportFilename} from "./filename";
import {validContextLines} from "./unifiedDiff";

export function addExportSettings(container: HTMLElement, plugin: ExternalDiffPlugin): void {
	const unicode = () => {
		new Setting(container).setName("Show all letters in file names")
			.setDesc("Turn it off if your patch program cannot read special letters.")
			.addToggle(toggle => toggle.setValue(plugin.settings.exportUnicodePaths).onChange(async value => {
				plugin.settings.exportUnicodePaths = value;
				await plugin.saveSettings();
			}));
	};
	const filename = new Setting(container).setName("File name for export")
		// Date format tokens are intentionally case-sensitive.
		// eslint-disable-next-line obsidianmd/ui/sentence-case
		.setDesc("Date codes: %Y %m %d %H %M %S.");
	const preview = filename.descEl.createDiv({cls: "diff-export-status"});
	filename.addText(text => {
		text.setValue(plugin.settings.exportFilenameTemplate).onChange(async value => {
			try {
				preview.setText(`Example: ${formatExportFilename(value)}`);
				preview.removeClass("is-error");
			} catch (error) {
				preview.setText(error instanceof Error ? error.message : "This file name is not correct.");
				preview.addClass("is-error");
				return;
			}
			plugin.settings.exportFilenameTemplate = value;
			await plugin.saveSettings();
		});
	});
	const context = new Setting(container).setName("Nearby lines in export")
		.setDesc("How many lines to export around each change.");
	const error = context.descEl.createDiv({cls: "diff-export-status is-error"});
	context.addText(text => text.setValue(String(plugin.settings.exportContextLines)).onChange(async value => {
		const count = Number(value);
		if (!/^\d+$/.test(value) || !validContextLines(count)) {
			error.setText("Enter 0 or more.");
			return;
		}
		error.setText("");
		plugin.settings.exportContextLines = count;
		await plugin.saveSettings();
	}));
	unicode();
}
