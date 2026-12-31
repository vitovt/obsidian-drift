import {App, FuzzySuggestModal} from "obsidian";

/** The order of the list: by folder, then by name. */
export function byFolder<T>(files: Iterable<[string, T]>): [string, T][] {
	return [...files].sort(([a], [b]) => parentFolder(a).localeCompare(parentFolder(b)) || a.localeCompare(b));
}

export function parentFolder(path: string): string {
	return path.slice(0, Math.max(0, path.lastIndexOf("/")));
}

/** The files that are directly in the folder of this file. */
export function folderFiles(all: string[], path: string): string[] {
	return all.filter(item => parentFolder(item) === parentFolder(path));
}

/** Empty for the vault root: its subfolders are the full list. */
export function folderAndSubfolders(all: string[], folder: string): string[] {
	return folder ? all.filter(item => item.startsWith(folder + "/")) : [];
}

export interface FolderChoice {
	label: string;
	paths: string[];
}

/** One choice for the folder. A second one exists only if its subfolders also have files. */
export function folderChoices(paths: Iterable<string>): FolderChoice[] {
	const direct = new Map<string, string[]>(), tree = new Map<string, string[]>();
	const add = (map: Map<string, string[]>, folder: string, path: string) => {
		if (!map.has(folder)) map.set(folder, []);
		map.get(folder)!.push(path);
	};
	for (const path of paths) {
		add(direct, parentFolder(path), path);
		for (let folder = parentFolder(path); folder; folder = parentFolder(folder)) add(tree, folder, path);
	}
	return [...new Set([...direct.keys(), ...tree.keys()])].sort((a, b) => a.localeCompare(b)).flatMap(folder => {
		const own = direct.get(folder) ?? [], all = tree.get(folder) ?? [];
		const choices: FolderChoice[] = own.length ? [{label: folder || "Vault root", paths: own}] : [];
		if (all.length > own.length) choices.push({label: `${folder} and subfolders`, paths: all});
		return choices;
	});
}

export class ReviewFolderPicker extends FuzzySuggestModal<FolderChoice> {
	constructor(app: App, private paths: Iterable<string>, private select: (paths: string[]) => void) {
		super(app);
		this.setPlaceholder("Select a folder");
		this.setInstructions([{command: "Enter", purpose: "Select only this folder"}]);
	}

	getItems(): FolderChoice[] { return folderChoices(this.paths); }
	getItemText({label, paths}: FolderChoice): string { return `${label} · ${paths.length}`; }
	onChooseItem({paths}: FolderChoice): void { this.select(paths); }
}
