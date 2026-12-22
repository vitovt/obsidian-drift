import {FuzzySuggestModal, Modal, Setting, TFolder} from "obsidian";
import type Drift from "./main";
import {policies, type Policy} from "./folderPolicies";

class PolicyModal extends Modal {
	constructor(private plugin: Drift, private folder: string, private changed?: () => void) {
		super(plugin.app);
	}

	onOpen(): void {
		this.titleEl.setText("Folder review policy");
		const area = this.contentEl;
		area.addClass("drift-policy");
		area.createEl("strong", {text: this.folder + "/"});
		area.createEl("p", {text: "Applies to future changes from any source in this folder and its subfolders. More specific rules take priority. Existing reviews stay open."});
		const rule = this.plugin.settings.folderRules.find(item => item.folder === this.folder);
		let policy: Policy | "inherit" = rule?.policy ?? "inherit";
		const choice = new Setting(area).setName("Policy");
		const describe = () => choice.setDesc({
			inherit: "Use the parent folder’s rule or the global tracking settings.",
			all: "Review every change enabled in global settings, even inside a trusted folder.",
			edits: "Skip edits to existing notes. Still review tracked creations, renames and deletions.",
			content: "Skip renames and deletions. Still review tracked edits and new files.",
			lifecycle: "Skip edits and new files. Still review tracked renames and deletions.",
			ignore: "Skip all new reviews, including deletions and renames.",
		}[policy]);
		choice.addDropdown(dropdown => dropdown.addOptions({inherit: "Inherit", ...policies}).setValue(policy).onChange(value => {
			policy = value as typeof policy;
			describe();
		}));
		describe();
		area.createEl("p", {text: "Skipped changes cannot be reopened with undo. The ignore list and disabled tracking options still apply."});
		new Setting(area)
			.addButton(button => button.setButtonText("Cancel").onClick(() => this.close()))
			.addButton(button => button.setButtonText("Save policy").setCta().onClick(async () => {
				const rules = this.plugin.settings.folderRules.filter(item => item.folder !== this.folder);
				if (policy !== "inherit") rules.push({folder: this.folder, policy});
				this.plugin.settings.folderRules = rules;
				await this.plugin.saveSettings();
				this.changed?.();
				this.close();
			}));
	}
	onClose(): void { this.contentEl.empty(); }
}

class FolderPicker extends FuzzySuggestModal<string> {
	constructor(private plugin: Drift, private changed: () => void) {
		super(plugin.app);
		this.setPlaceholder("Choose a folder for a review policy");
	}
	getItems(): string[] { return this.app.vault.getAllFolders(false).map(folder => folder.path); }
	getItemText(path: string): string { return path; }
	onChooseItem(path: string): void { new PolicyModal(this.plugin, path, this.changed).open(); }
}

export function folderMenu(plugin: Drift): void {
	plugin.registerEvent(plugin.app.workspace.on("file-menu", (menu, file) => {
		if (!(file instanceof TFolder) || file.isRoot()) return;
		menu.addItem(item => item.setTitle("Folder review policy…").setIcon("folder-check")
			.onClick(() => new PolicyModal(plugin, file.path).open()));
	}));
}

export function policySettings(area: HTMLElement, plugin: Drift): void {
	const render = () => {
		area.empty();
		new Setting(area).setName("Folder review policies").setHeading()
			.setDesc("Choose which changes need review. Select inherit to remove a rule.")
			.addButton(button => button.setButtonText("Add folder").onClick(() => new FolderPicker(plugin, render).open()));
		for (const {folder, policy} of [...plugin.settings.folderRules].sort((a, b) => a.folder.localeCompare(b.folder))) {
			new Setting(area).setName(folder + "/").setDesc(policies[policy])
				.addButton(button => button.setButtonText("Edit").onClick(() => new PolicyModal(plugin, folder, render).open()));
		}
	};
	render();
}
