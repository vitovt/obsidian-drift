import {Menu, Notice} from "obsidian";
import type {PendingDiff} from "./DiffView";
import type {InlineMove} from "./inlineMove";
import type {BulkScope} from "./reviewActions";
import {reviewLabels} from "./reviewActions";
import {noContentChanges, unresolvedRename} from "./reviewDraft";

export interface FileMenu {
	diff: PendingDiff;
	/** Omit actions that the view already shows as buttons. */
	open?: () => void;
	expand?: () => void;
	restore?: () => void;
	extra: [label: string, run: () => void][];
	folder?: {count: number; keep(): void};
	/** The move on screen. Without it, the lists offer only the actions that need no comparison. */
	move?: InlineMove;
}

export interface BulkMenu {
	scope: BulkScope;
	restorable: number;
	canExport: boolean;
	restore(): void;
	exportDiff(): void;
}

function showBelow(button: HTMLElement, fill: (item: (label: string, icon: string, run: () => void) => void) => void): void {
	const menu = new Menu();
	fill((label, icon, run) => {
		menu.addItem(entry => entry.setTitle(label).setIcon(icon).onClick(() => { if (button.isConnected) run(); }));
	});
	const rect = button.getBoundingClientRect();
	menu.showAtPosition({x: rect.left, y: rect.bottom});
}

/** The same file actions in every view. */
export function showFileMenu(button: HTMLElement, options: FileMenu): void {
	const {diff, move} = options;
	showBelow(button, item => {
		if (options.open) item("Open file in new tab", "external-link", options.open);
		if (options.expand) item("Expand comparison", "unfold-vertical", options.expand);
		if (options.restore && !unresolvedRename(diff) && !noContentChanges(diff)) {
			item(reviewLabels(diff).restore + "…", diff.created ? "trash" : "undo", options.restore);
		}
		for (const [label, run] of options.extra) item(label, "file", run);
		const {folder} = options;
		if (folder?.count) item(`Keep folder (${folder.count})`, "folder-check", () => folder.keep());
		if (!unresolvedRename(diff)) return;
		if (move) {
			const target = move.target;
			item("Advanced comparison…", "git-compare", () => diff.onFindRename?.(target));
			const preview = move.selected && options.expand === undefined ? move.preview : undefined;
			if (preview) item("Link and continue editing", "link", () => {
				if (move.preview !== preview) return;
				void diff.onConfirmRename?.(target, preview).catch(error => new Notice(String(error)));
			});
			item("Treat as separate files", "unlink", () => diff.onKeepSeparate?.());
		}
		if (diff.onKeepGroup) item("Close linked reviews without deciding…", "check", () => diff.onKeepGroup?.());
	});
}

/** The same actions for many files in Overview and Continuous. */
export function showBulkMenu(button: HTMLElement, options: BulkMenu): void {
	showBelow(button, item => {
		if (options.restorable) item(`Restore ${options.scope} originals (${options.restorable})…`, "undo", () => options.restore());
		if (options.canExport) item("Export diff…", "download", () => options.exportDiff());
	});
}
