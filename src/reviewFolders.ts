import {App, FuzzySuggestModal} from "obsidian";

export function parentFolder(path: string): string {
	return path.slice(0, Math.max(0, path.lastIndexOf("/")));
}

export function inFolder(path: string, folder: string): boolean {
	return folder ? path.startsWith(folder + "/") : !path.includes("/");
}

function label(folder: string): string {
	return folder ? `${folder}/ (including subfolders)` : "Vault root (direct files only)";
}

export function folderCounts(paths: Iterable<string>): Map<string, number> {
	const counts = new Map<string, number>();
	for (const path of paths) {
		let folder = parentFolder(path);
		do {
			counts.set(folder, (counts.get(folder) ?? 0) + 1);
			folder = parentFolder(folder);
		} while (folder);
	}
	return counts;
}

export interface FolderScope {
	label: string;
	question: string;
	paths: string[];
}

/** The folder without its subfolders comes first. The second scope exists only if subfolders have reviews. */
export function folderScopes(all: string[], path: string, filtered = false): FolderScope[] {
	const folder = parentFolder(path);
	const name = `“${folder || "Vault root"}”`;
	const what = filtered ? `matching files in ${name}` : `folder ${name}`;
	const direct = all.filter(item => parentFolder(item) === folder);
	const nested = all.filter(item => !folder || inFolder(item, folder));
	const more = nested.length > direct.length;
	const scopes = [{label: `Keep ${what} (${direct.length})…`, question: `Keep ${what}${more ? " without subfolders" : ""}?`, paths: direct}];
	if (more && folder) scopes.push({label: `Keep ${what} and subfolders (${nested.length})…`, question: `Keep ${what} and its subfolders?`, paths: nested});
	return scopes;
}

export class ReviewFolderPicker extends FuzzySuggestModal<string> {
	private counts: Map<string, number>;

	constructor(app: App, paths: Iterable<string>, private select: (folder: string) => void) {
		super(app);
		this.setPlaceholder("Select reviews by folder");
		this.setInstructions([{command: "Enter", purpose: "Replace the current selection"}]);
		this.counts = folderCounts(paths);
	}

	getItems(): string[] { return [...this.counts.keys()].sort((a, b) => a.localeCompare(b)); }
	getItemText(folder: string): string { return `${label(folder)} · ${this.counts.get(folder)}`; }
	onChooseItem(folder: string): void { this.select(folder); }
}
