import {Notice, setIcon, setTooltip} from "obsidian";
import {patienceDiff} from "./patienceDiff";
import {addTooltip} from "./tooltip";

/** Emphasize only the segments that changed. Keep separators out of the emphasis. */
export function renderFilename(container: HTMLElement, path: string, other?: string): void {
	const parts = path.split("/");
	const common = new Set(other === undefined ? [] :
		patienceDiff(parts, other.split("/")).lines.filter(line => line.aIndex >= 0 && line.bIndex >= 0).map(line => line.aIndex));
	const text = container.createSpan({cls: "diff-rename-filename"});
	addTooltip(text, path);
	for (const [index, part] of parts.entries()) {
		if (index) text.appendText("/");
		if (other === undefined ? index === parts.length - 1 : !common.has(index)) text.createEl("strong", {text: part});
		else text.appendText(part);
	}
}

/** Compact direction labels with full paths available for copying. */
export function renamePath(container: HTMLElement, label: string, path: string, copy = false, from?: string): void {
	const item = container.createSpan({cls: "diff-rename-path"});
	item.createSpan({text: label, cls: "drift-path-label"});
	renderFilename(item, path, from);
	if (!copy) return;
	const button = item.createEl("button", {cls: "clickable-icon"});
	setIcon(button, "copy");
	setTooltip(button, `Copy path: ${path}`);
	button.addEventListener("click", () => {
		void navigator.clipboard.writeText(path).then(() => new Notice("Path copied"), () => new Notice("Drift cannot copy the path."));
	});
}

export function renamePaths(container: HTMLElement, from: string, to: string, copy = false): void {
	const row = container.createDiv({cls: "diff-rename-paths"});
	renamePath(row, "Old name", from, copy, to);
	renamePath(row, "New name", to, copy, from);
}
