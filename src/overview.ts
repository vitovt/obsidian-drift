import {setIcon} from "obsidian";
import type {PendingDiff} from "./DiffView";
import {moreButton} from "./compactReview";
import {unresolvedRename} from "./reviewDraft";
import {bulkHints, compareLabel, count, readyToKeep} from "./reviewActions";
import {planKeep} from "./keepAsIs";
import {keepFolderLabel, keepHintFor, keepManyLabel, keepScopes, keepTree, type KeepScope} from "./keepModal";
import {folderAndSubfolders, parentFolder} from "./reviewFolders";
import {compareFile, compareHint, listAction, renderStatus, reviewStatuses, reviewStatusNames} from "./reviewStatus";
import {iconButton, updateSelectionButton} from "./diffToolbar";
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

const filters = ["All", ...reviewStatusNames] as const;
type Filter = typeof filters[number];

function kinds(diff: PendingDiff): Filter[] {
	return ["All", ...reviewStatuses(diff)];
}

function check(parent: HTMLElement, label: string, rows: Row[], update: () => void): HTMLInputElement {
	const box = parent.createEl("input", {type: "checkbox", attr: {"aria-label": label}});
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
	private query = "";
	private filter: Filter = "All";
	private collapsed = new Set<string>();
	private scroll = 0;
	private counts = new WeakMap<PendingDiff, Counts>();
	paths: string[] = [];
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

	render(container: HTMLElement, tools: HTMLElement, sections: Map<string, Row>, actions: Actions): void {
		tools.addClass("drift-overview-tools");
		const search = tools.createEl("input", {type: "search", placeholder: "Find a file or folder", attr: {"aria-label": "Find"}});
		search.value = this.query;
		const filter = tools.createEl("select", {attr: {"aria-label": "Status"}});
		const reviews = new Map([...sections].map(([path, {diff}]) => [path, diff]));
		const entries = [...sections].sort(([a], [b]) => parentFolder(a).localeCompare(parentFolder(b)) || a.localeCompare(b));
		for (const [, row] of entries) this.versions.set(row.diff, this.version(row.diff));
		const tags = new Map(entries.map(([path, row]) => [path, kinds(row.diff)]));
		for (const kind of filters) {
			const found = entries.filter(([path]) => tags.get(path)?.includes(kind)).length;
			filter.createEl("option", {value: kind, text: `${kind} (${found})`});
		}
		filter.value = this.filter;
		const reset = tools.createEl("button", {text: "Show all files", cls: "diff-view-btn"});
		reset.title = "Your selection stays.";
		const bulk = container.createDiv({cls: "drift-bulk"});
		const list = container.createDiv({cls: "drift-overview-list"});
		list.addEventListener("scroll", () => { this.scroll = list.scrollTop; });
		const draw = () => {
			reset.toggle(!!this.query || this.filter !== "All");
			const term = this.query.trim().toLowerCase();
			const matches = entries.filter(([path, {diff}]) => tags.get(path)?.includes(this.filter) &&
				[path, diff.originalPath, ...diff.renameCandidates?.map(item => item.path) ?? []].some(name => name?.toLowerCase().includes(term)));
			this.paths = matches.map(([path]) => path);
			const selected = matches.filter(([, row]) => row.selected);
			const hidden = entries.filter(([, row]) => row.selected).length - selected.length;
			bulk.empty();
			list.empty();
			const folders = new Set(matches.map(([path]) => parentFolder(path)));
			for (const [icon, label, folded] of [
				["unfold-vertical", "Open all folders", false],
				["fold-vertical", "Close all folders", true],
			] as const) {
				const button = iconButton(bulk, icon, label);
				button.disabled = [...folders].every(folder => this.collapsed.has(folder) === folded);
				button.addEventListener("click", () => {
					for (const folder of folders) {
						if (folded) this.collapsed.add(folder);
						else this.collapsed.delete(folder);
					}
					draw();
				});
			}
			const everything = matches.length === entries.length;
			const chosen = selected.length + hidden;
			const toggle = iconButton(bulk, "list-checks", "Select all");
			updateSelectionButton(toggle, chosen, matches.length);
			toggle.addEventListener("click", () => {
				// "Select none" also clears the files that the filter hides.
				if (chosen) for (const [, row] of entries) row.selected = false;
				else for (const [, row] of matches) row.selected = true;
				draw();
			});
			bulk.createSpan({text: [everything ? count(entries.length) : `${matches.length} of ${count(entries.length)} shown`,
				selected.length && `${selected.length} selected`,
				hidden && `${hidden}${selected.length ? " more" : ""} selected but hidden`].filter(Boolean).join(" · ")});
			const scope = selected.length ? selected : matches;
			const blocked = !!hidden && !selected.length;
			const range = selected.length ? keepScopes.selected : everything ? keepScopes.all : keepScopes.shown;
			const chosenPaths = scope.map(([path]) => path);
			const label = keepManyLabel(planKeep(reviews, chosenPaths), range);
			const others = scope.filter(([, row]) => !readyToKeep(row.diff)).map(([path]) => path);
			if (!blocked && label) {
				const keep = bulk.createEl("button", {cls: "diff-view-btn mod-cta drift-keep-ready", text: label});
				keep.title = keepHintFor(label);
				keep.addEventListener("click", () => actions.keep(chosenPaths, range));
			}
			if (!blocked && others.length) {
				const review = bulk.createEl("button", {cls: "diff-view-btn drift-review-remaining", text: compareLabel(others.length)});
				review.title = bulkHints.compare;
				review.addEventListener("click", () => actions.open(others[0]!, others));
			}
			const more = moreButton(bulk, "More actions", button => actions.bulkMenu(button, chosenPaths), "drift-bulk-more");
			more.disabled = !scope.length || blocked;
			if (blocked) more.title = bulkHints.hidden;
			if (!matches.length) list.createDiv({cls: "diff-view-empty", text: "No files to show."});
			const groups = new Map<string, typeof matches>();
			for (const entry of matches) {
				const folder = parentFolder(entry[0]);
				if (!groups.has(folder)) groups.set(folder, []);
				groups.get(folder)!.push(entry);
			}
			for (const [folder, files] of groups) {
				const label = folder || "Vault root";
				const group = list.createEl("section", {cls: "drift-folder-group", attr: {"aria-label": label}});
				const head = group.createDiv({cls: "drift-folder"});
				check(head, `Select all in ${label}`, files.map(([, row]) => row), draw);
				const folded = this.collapsed.has(folder);
				const title = head.createEl("button", {cls: "drift-name", attr: {"aria-expanded": String(!folded), title: label}});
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
				const keepText = keepFolderLabel(planKeep(reviews, own), !everything);
				if (keepText) {
					const keep = head.createEl("button", {cls: "diff-view-btn drift-folder-keep", text: keepText});
					keep.title = keepHintFor(keepText);
					keep.addEventListener("click", () => actions.keep(own, everything ? keepScopes.folder(folder) : keepScopes.shownFolder(folder)));
				}
				const tree = everything ? folderAndSubfolders(this.paths, folder) : [];
				if (tree.length > own.length) {
					moreButton(head, "More actions", button => actions.folderMenu(button, keepTree, () => actions.keep(tree, keepScopes.tree(folder))));
				}
				if (folded) continue;
				for (const [path, row] of files) {
					const item = group.createDiv({cls: "drift-overview-row"});
					check(item, `Select ${path}`, [row], draw);
					const {diff} = row;
					const name = path.split("/").pop()!;
					const target = diff.renameCandidates?.[0];
					const text = diff.originalPath ? `${diff.originalPath} → ${name}` : target ? `${name} → ${target.path}?` : name;
					const open = item.createEl("button", {cls: "drift-name", text, attr: {title: path}});
					open.addEventListener("click", () => actions.open(path, this.paths));
					renderStatus(item, diff, parent => this.summary(parent, diff));
					const action = listAction(diff);
					const review = item.createEl("button", {cls: "diff-view-btn", text: compareFile});
					review.title = compareHint;
					review.addEventListener("click", () => actions.open(path, this.paths));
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
		reset.addEventListener("click", () => {
			this.query = search.value = "";
			filter.value = this.filter = "All";
			this.scroll = 0;
			draw();
		});
		const searchChanged = () => {
			if (this.query === search.value) return;
			this.query = search.value;
			this.scroll = 0;
			draw();
		};
		search.addEventListener("input", searchChanged);
		search.addEventListener("change", searchChanged);
		filter.addEventListener("change", () => { this.filter = filter.value as Filter; this.scroll = 0; draw(); });
		draw();
	}
}
