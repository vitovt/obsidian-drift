import {Menu, Notice} from "obsidian";
import type {PendingDiff} from "./DiffView";
import type {InlineMove} from "./inlineMove";
import type {BulkScope} from "./reviewActions";
import {reviewLabels} from "./reviewActions";
import {noContentChanges, unresolvedRename} from "./reviewDraft";
import type {FolderScope} from "./reviewFolders";

export interface FileMenu {
	diff: PendingDiff;
	/** Omit actions that the view already shows as buttons. */
	open?: () => void;
	expand?: () => void;
	restore?: () => void;
	extra: [label: string, run: () => void][];
	folders: FolderScope[];
	keepFolder(scope: FolderScope): void;
	/** The move on screen. Without it, the lists offer only the actions that need no comparison. */
	move?: InlineMove;
}

export interface BulkMenu {
	scope: BulkScope;
	count: number;
	unchanged: number;
	restorable: number;
	canExport: boolean;
	closeUnchanged(): void;
	closeAll(): void;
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
		for (const scope of options.folders) item(scope.label, "folder-check", () => options.keepFolder(scope));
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
		if (options.unchanged) item(`Close ${options.unchanged} unchanged`, "check", () => options.closeUnchanged());
		if (options.count) item(`Close ${options.scope} without deciding (${options.count})…`, "check-check", () => options.closeAll());
		if (options.restorable) item(`Restore ${options.scope} originals (${options.restorable})…`, "undo", () => options.restore());
		if (options.canExport) item("Export diff…", "download", () => options.exportDiff());
	});
}
