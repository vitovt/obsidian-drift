import {App, FuzzySuggestModal, setIcon, setTooltip} from "obsidian";

function parent(path: string): string {
	return path.slice(0, Math.max(0, path.lastIndexOf("/")));
}

export function inFolder(path: string, folder: string): boolean {
	return folder ? path.startsWith(folder + "/") : !path.includes("/");
}

function label(folder: string): string {
	return folder ? `${folder}/ (including subfolders)` : "Vault root (direct files only)";
}

export function folderAction(container: HTMLElement, path: string, keep: (folder: string, scope: string) => void): void {
	const folder = parent(path);
	const scope = label(folder);
	const title = `Keep folder as is… ${scope}`;
	const button = container.createEl("button", {cls: "clickable-icon diff-keep-folder", attr: {"aria-label": title}});
	setIcon(button, "folder-check");
	setTooltip(button, title);
	button.addEventListener("click", () => keep(folder, scope));
}

export class ReviewFolderPicker extends FuzzySuggestModal<string> {
	private counts = new Map<string, number>();

	constructor(app: App, paths: Iterable<string>, private select: (folder: string) => void) {
		super(app);
		this.setPlaceholder("Select reviews by folder");
		this.setInstructions([{command: "Enter", purpose: "Replace the current selection"}]);
		for (const path of paths) {
			let folder = parent(path);
			do {
				this.counts.set(folder, (this.counts.get(folder) ?? 0) + 1);
				folder = parent(folder);
			} while (folder);
		}
	}

	getItems(): string[] { return [...this.counts.keys()].sort((a, b) => a.localeCompare(b)); }
	getItemText(folder: string): string { return `${label(folder)} · ${this.counts.get(folder)}`; }
	onChooseItem(folder: string): void { this.select(folder); }
}
