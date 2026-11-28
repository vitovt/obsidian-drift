import {Notice, setIcon, setTooltip} from "obsidian";
import {patienceDiff} from "./patienceDiff";

/** Emphasize matching path components, including folders shared across a move. */
export function renderFilename(container: HTMLElement, path: string, other?: string): void {
	const parts = path.split("/");
	const common = new Set(other === undefined ? [parts.length - 1] :
		patienceDiff(parts, other.split("/")).lines.filter(line => line.aIndex >= 0 && line.bIndex >= 0).map(line => line.aIndex));
	const text = container.createSpan({cls: "diff-rename-filename"});
	text.title = path;
	for (const [index, part] of parts.entries()) {
		const value = part + (index < parts.length - 1 ? "/" : "");
		if (common.has(index)) text.createEl("strong", {text: value});
		else text.appendText(value);
	}
}

/** Compact direction labels with full paths available for copying. */
export function renamePath(container: HTMLElement, label: string, path: string, copy = false, from?: string): void {
	const item = container.createSpan({cls: "diff-rename-path"});
	item.createSpan({text: `${label}: `});
	renderFilename(item, path, from);
	if (!copy) return;
	const button = item.createEl("button", {cls: "clickable-icon", attr: {"aria-label": `Copy ${label.toLowerCase()} path`}});
	setIcon(button, "copy");
	setTooltip(button, `Copy path: ${path}`);
	button.addEventListener("click", () => {
		void navigator.clipboard.writeText(path).then(() => new Notice("Path copied"), () => new Notice("Could not copy path."));
	});
}

export function renamePaths(container: HTMLElement, from: string, to: string, copy = false): void {
	const row = container.createDiv({cls: "diff-rename-paths"});
	renamePath(row, "From", from, copy, to);
	row.createSpan({text: "→", attr: {"aria-hidden": "true"}});
	renamePath(row, "To", to, copy, from);
}
