import {DriftMenu} from "./driftMenu";
import type {PendingDiff} from "./DiffView";
import type {InlineMove} from "./inlineMove";
import type {BatchRenameAction} from "./renameBatch";
import {count, renameAnswers, reviewLabels} from "./reviewActions";
import {answer} from "./renameSuggestions";
import {unresolvedRename} from "./reviewDraft";

export interface FileMenu {
	diff: PendingDiff;
	/** Omit actions that the view already shows as buttons. */
	open?: () => void;
	restore?: () => void;
	/** Only for a deleted file whose two versions are different. */
	restoreNew?: () => void;
	folder?: {label: string; run: () => void}[];
	/** The pair on screen, if the view shows the comparison. */
	move?: InlineMove;
}

export interface BulkMenu {
	restorable: number;
	canExport: boolean;
	/** Deleted files with a similar file, and all files that wait for an answer. */
	renames: string[];
	questions: string[];
	answerRenames(paths: string[], action: BatchRenameAction): void;
	restore(): void;
	exportDiff(): void;
	selectFolder?: () => void;
}

function showBelow(button: HTMLElement, fill: (item: (label: string, icon: string, run: () => void) => void) => void): void {
	const menu = new DriftMenu();
	fill((label, icon, run) => menu.action(label, icon, () => { if (button.isConnected) run(); }));
	menu.showBelow(button);
}

export function showFolderMenu(button: HTMLElement, label: string, run: () => void): void {
	showBelow(button, item => item(label, "folder-check", run));
}

/** The same file actions in every view. */
export function showFileMenu(button: HTMLElement, options: FileMenu): void {
	const {diff, move} = options;
	showBelow(button, item => {
		if (options.open) item("Open file in new tab", "external-link", options.open);
		const {restore} = reviewLabels(diff);
		if (options.restore && restore && !unresolvedRename(diff)) item(restore + "…", diff.created ? "trash" : "undo", options.restore);
		if (options.restoreNew) item("Restore new version…", "file-plus", options.restoreNew);
		for (const {label, run} of options.folder ?? []) item(label, "folder-check", run);
		if (unresolvedRename(diff)) {
			const candidates = diff.renameCandidates ?? [], sources = diff.renameSources ?? [];
			if (candidates.length) {
				const target = move?.target ?? candidates[0]!.path;
				// With two or more similar files, the user must choose first.
				if (move ? move.selected : candidates.length === 1) {
					item(renameAnswers.compare, "link", () => answer(diff.onConfirmRename?.(target, move?.preview)));
				}
				item(renameAnswers.choose, "file-search", () => diff.onFindRename?.(target));
			} else if (sources.length === 1) item(renameAnswers.compare, "link", () => answer(diff.onConfirmSource?.(sources[0]!)));
		} else if (diff.renameUndo) item(renameAnswers.again, "circle-help", () => answer(diff.onUndoRename?.()));
		else if ((diff.missing || diff.deleted) && (diff.renameDismissed || diff.renameExcluded?.length)) {
			item(renameAnswers.again, "circle-help", () => diff.onResumeMatching?.());
		}
	});
}

/** The same actions for many files in Overview and Continuous. */
export function showBulkMenu(button: HTMLElement, options: BulkMenu): void {
	showBelow(button, item => {
		if (options.selectFolder) item("Select a folder…", "folder-search", options.selectFolder);
		if (options.restorable) item(`Restore old versions (${options.restorable})…`, "undo", () => options.restore());
		const {renames, questions} = options;
		if (renames.length) item(`Yes, keep ${count(renames.length, "rename")}…`, "check", () => options.answerRenames(renames, "keep"));
		if (questions.length) item(`${renameAnswers.no} (${questions.length})…`, "unlink", () => options.answerRenames(questions, "separate"));
		if (options.canExport) item("Export changes…", "download", () => options.exportDiff());
	});
}
