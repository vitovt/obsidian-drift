import {Component, setIcon} from "obsidian";
import type {PendingDiff} from "./DiffView";
import {moreButton} from "./compactReview";
import {unresolvedRename} from "./reviewDraft";
import {keepPlanner} from "./keepAsIs";
import {keepFolderLabel, keepHintFor, keepScopes, keepTree, type KeepScope} from "./keepModal";
import {byFolder, folderAndSubfolders, parentFolder} from "./reviewFolders";
import {compareFile, compareHint, listAction, renderStatus} from "./reviewStatus";
import {DiffToolbar} from "./diffToolbar";
import {bulkFiles, toggleSelection} from "./reviewFilter";
import {addTooltip, labelledBy} from "./tooltip";
import {patienceDiff} from "./patienceDiff";

interface Row {
	diff: PendingDiff;
	selected?: boolean;
}

interface Actions {
	open(path: string, queue: string[]): void;
	keep(paths: string[], scope: KeepScope): void;
	folderMenu(button: HTMLElement, label: string, run: () => void): void;
	fileMenu(button: HTMLElement, path: string): void;
	bulkMenu(button: HTMLElement, paths: string[]): void;
	accept(path: string): void;
}

function check(parent: HTMLElement, rows: Row[], update: () => void): HTMLInputElement {
	const box = parent.createEl("input", {type: "checkbox"});
	box.checked = rows.length > 0 && rows.every(row => row.selected);
	box.indeterminate = !box.checked && rows.some(row => row.selected);
	box.disabled = !rows.length;
	box.addEventListener("change", () => {
		for (const row of rows) row.selected = box.checked;
		update();
	});
	return box;
}

type Counts = {before: string; after: string; added: number; removed: number};

/** Session state survives opening a comparison and returning to the list. */
export class Overview {
	/** The files on the screen, in the order of the list. */
	paths: string[] = [];
	private collapsed = new Set<string>();
	private scroll = 0;
	private counts = new WeakMap<PendingDiff, Counts>();
	private versions = new WeakMap<PendingDiff, readonly unknown[]>();

	private version(diff: PendingDiff): readonly unknown[] {
		return [diff.oldContent, diff.newContent, diff.draftContent, diff.originalPath, diff.renameUndo,
			diff.created, diff.deleted, diff.missing, diff.conflicted, diff.savedDrafts?.length,
			diff.renameDecisionPending, JSON.stringify(diff.renameCandidates ?? []), unresolvedRename(diff)];
	}

	current(diff: PendingDiff): boolean {
		const previous = this.versions.get(diff);
		return !!previous && this.version(diff).every((value, i) => value === previous[i]);
	}

	summary(parent: HTMLElement, diff: PendingDiff): void {
		const before = diff.created ? "" : diff.oldContent;
		const after = diff.deleted ? "" : diff.draftContent;
		if (before === after || before.length + after.length > 128 * 1024) return;
		let counts = this.counts.get(diff);
		if (!counts || counts.before !== before || counts.after !== after) {
			const lines = (text: string) => text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
			const result = patienceDiff(lines(before), lines(after));
			let added = 0, removed = 0;
			for (const line of result.lines) {
				if (line.aIndex < 0) added++;
				if (line.bIndex < 0) removed++;
			}
			counts = {before, after, added, removed};
			this.counts.set(diff, counts);
		}
		const stats = parent.createSpan({cls: "drift-stats"});
		stats.createSpan({cls: "drift-added", text: `+${counts.added}`});
		stats.createSpan({cls: "drift-removed", text: `−${counts.removed}`});
	}

	/** Show the start of the list, for example after the filter changes. */
	top(): void {
		this.scroll = 0;
	}

	render(container: HTMLElement, owner: Component, sections: ReadonlyMap<string, Row>, shown: ReadonlyMap<string, Row>, actions: Actions): DiffToolbar {
		const plan = keepPlanner(new Map([...sections].map(([path, {diff}]) => [path, diff])));
		for (const row of sections.values()) this.versions.set(row.diff, this.version(row.diff));
		const matches = byFolder(shown);
		const paths = this.paths = matches.map(([path]) => path);
		const folders = new Set(paths.map(parentFolder));
		const toolbar = owner.addChild(new DiffToolbar(container, {
			open: "Open all folders", close: "Close all folders",
			fold: open => {
				for (const folder of folders) {
					if (open) this.collapsed.delete(folder);
					else this.collapsed.add(folder);
				}
				draw();
			},
			select: () => { toggleSelection(sections, shown); draw(); },
			keep: files => actions.keep(files.paths, files.scope),
			compare: questions => actions.open(questions[0]!, questions),
			menu: (button, files) => actions.bulkMenu(button, files),
		}));
		const everything = shown.size === sections.size;
		const list = container.createDiv({cls: "drift-overview-list"});
		list.addEventListener("scroll", () => { this.scroll = list.scrollTop; });
		const draw = () => {
			const files = bulkFiles(sections, new Map(matches));
			toolbar.update(files, plan(files.paths), shown.size, {
				open: [...folders].some(folder => this.collapsed.has(folder)),
				close: [...folders].some(folder => !this.collapsed.has(folder)),
				all: sections.size,
			});
			list.empty();
			if (!matches.length) list.createDiv({cls: "diff-view-empty", text: "No files to show."});
			const groups = new Map<string, typeof matches>();
			for (const entry of matches) {
				const folder = parentFolder(entry[0]);
				if (!groups.has(folder)) groups.set(folder, []);
				groups.get(folder)!.push(entry);
			}
			for (const [folder, files] of groups) {
				const label = folder || "Vault root";
				const group = list.createEl("section", {cls: "drift-folder-group", attr: {"data-path": label}});
				const head = group.createDiv({cls: "drift-folder"});
				check(head, files.map(([, row]) => row), draw).setAttribute("aria-label", `Select all in ${label}`);
				const folded = this.collapsed.has(folder);
				const title = head.createEl("button", {cls: "drift-name", attr: {"aria-expanded": String(!folded)}});
				addTooltip(title, label);
				setIcon(title.createSpan(), folded ? "chevron-right" : "chevron-down");
				setIcon(title.createSpan(), folded ? "folder" : "folder-open");
				title.createSpan({cls: "drift-folder-path", text: label});
				title.createSpan({cls: "drift-folder-count", text: String(files.length)});
				title.addEventListener("click", () => {
					if (folded) this.collapsed.delete(folder);
					else this.collapsed.add(folder);
					draw();
				});
				const own = files.map(([path]) => path);
				const keepText = keepFolderLabel(plan(own), !everything);
				if (keepText) {
					const keep = head.createEl("button", {cls: "diff-view-btn drift-folder-keep", text: keepText});
					keep.title = keepHintFor(keepText);
					keep.addEventListener("click", () => actions.keep(own, everything ? keepScopes.folder(folder) : keepScopes.shownFolder(folder)));
				}
				const tree = everything ? folderAndSubfolders(paths, folder) : [];
				if (tree.length > own.length) {
					moreButton(head, "More actions", button => actions.folderMenu(button, keepTree, () => actions.keep(tree, keepScopes.tree(folder))));
				}
				if (folded) continue;
				for (const [path, row] of files) {
					const item = group.createDiv({cls: "drift-overview-row", attr: {"data-path": path}});
					const box = check(item, [row], draw);
					const {diff} = row;
					const name = path.split("/").pop()!;
					const target = diff.renameCandidates?.[0];
					const text = diff.originalPath ? `${diff.originalPath} → ${name}` : target ? `${name} → ${target.path}?` : name;
					const open = item.createEl("button", {cls: "drift-name", text});
					addTooltip(open, path);
					labelledBy(box, open);
					open.addEventListener("click", () => actions.open(path, paths));
					renderStatus(item, diff, parent => this.summary(parent, diff));
					const action = listAction(diff);
					const review = item.createEl("button", {cls: "diff-view-btn drift-row-compare", text: compareFile});
					review.title = compareHint;
					review.addEventListener("click", () => actions.open(path, paths));
					if (!action.review) {
						const keep = item.createEl("button", {cls: "diff-view-btn drift-row-keep", text: action.text});
						keep.title = action.hint;
						keep.addEventListener("click", () => {
							if (this.current(diff) && sections.get(path) === row) actions.accept(path);
						});
					}
					moreButton(item, "More actions", button => actions.fileMenu(button, path));
				}
			}
			list.scrollTop = this.scroll;
		};
		draw();
		return toolbar;
	}
}
