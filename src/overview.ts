import {setIcon} from "obsidian";
import type {PendingDiff} from "./DiffView";
import {moreButton} from "./compactReview";
import {unresolvedRename} from "./reviewDraft";
import {bulkHints, keepLabel, readyToKeep, reviewOthersLabel, type BulkScope} from "./reviewActions";
import {folderScopes, type FolderScope} from "./reviewFolders";
import {listAction, renderStatus, reviewStatuses, reviewStatusNames} from "./reviewStatus";
import {iconButton, updateSelectionButton} from "./diffToolbar";
import {patienceDiff} from "./patienceDiff";

interface Row {
	diff: PendingDiff;
	selected?: boolean;
}

interface Actions {
	open(path: string, queue: string[]): void;
	keepFolder(scope: FolderScope): void;
	keepReady(paths: string[]): void;
	fileMenu(button: HTMLElement, path: string, folders: FolderScope[]): void;
	bulkMenu(button: HTMLElement, paths: string[], scope: BulkScope): void;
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

function groupName(path: string): string {
	return path.substring(0, path.lastIndexOf("/"));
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
		if (counts.added) stats.createSpan({cls: "drift-added", text: `+${counts.added}`});
		if (counts.removed) stats.createSpan({cls: "drift-removed", text: `−${counts.removed}`});
	}

	render(container: HTMLElement, tools: HTMLElement, sections: Map<string, Row>, actions: Actions): void {
		tools.addClass("drift-overview-tools");
		const search = tools.createEl("input", {type: "search", placeholder: "Find a file or folder", attr: {"aria-label": "Filter reviews"}});
		search.value = this.query;
		const filter = tools.createEl("select", {attr: {"aria-label": "Change type"}});
		const entries = [...sections].sort(([a], [b]) => groupName(a).localeCompare(groupName(b)) || a.localeCompare(b));
		for (const [, row] of entries) this.versions.set(row.diff, this.version(row.diff));
		const tags = new Map(entries.map(([path, row]) => [path, kinds(row.diff)]));
		for (const kind of filters) {
			const count = entries.filter(([path]) => tags.get(path)?.includes(kind)).length;
			filter.createEl("option", {value: kind, text: `${kind} (${count})`});
		}
		filter.value = this.filter;
		const reset = tools.createEl("button", {text: "Clear filters", cls: "diff-view-btn"});
		reset.title = "Show all pending reviews without clearing selections.";
		const bulk = container.createDiv({cls: "drift-bulk"});
		const list = container.createDiv({cls: "drift-overview-list"});
		list.addEventListener("scroll", () => { this.scroll = list.scrollTop; });
		const draw = () => {
			reset.disabled = !this.query && this.filter === "All";
			const term = this.query.trim().toLowerCase();
			const matches = entries.filter(([path, {diff}]) => tags.get(path)?.includes(this.filter) &&
				[path, diff.originalPath, ...diff.renameCandidates?.map(item => item.path) ?? []].some(name => name?.toLowerCase().includes(term)));
			this.paths = matches.map(([path]) => path);
			const selected = matches.filter(([, row]) => row.selected);
			const hidden = entries.filter(([, row]) => row.selected).length - selected.length;
			bulk.empty();
			list.empty();
			const folders = new Set(matches.map(([path]) => groupName(path)));
			for (const [icon, label, folded] of [
				["unfold-vertical", "Expand all folders", false],
				["fold-vertical", "Collapse all folders", true],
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
			const toggle = iconButton(bulk, "list-checks", "Select all files");
			updateSelectionButton(toggle, selected.length, matches.length, everything ? "Select all files" : "Select matching files",
				everything ? "Deselect all files" : "Deselect matching files");
			toggle.addEventListener("click", () => {
				const select = selected.length < matches.length;
				for (const [, row] of matches) row.selected = select;
				draw();
			});
			bulk.createSpan({text: `${matches.length} of ${entries.length} ${entries.length === 1 ? "file" : "files"}${selected.length ? ` · ${selected.length} selected` : ""}${hidden ? ` · ${hidden} hidden excluded` : ""}`});
			const scope = selected.length ? selected : matches;
			const blocked = !!hidden && !selected.length;
			const kind: BulkScope = selected.length ? "selected" : reset.disabled ? "all" : "matching";
			const ready = scope.filter(([, row]) => readyToKeep(row.diff)).map(([path]) => path);
			const others = scope.filter(([, row]) => !readyToKeep(row.diff)).map(([path]) => path);
			if (!blocked && ready.length) {
				const keep = bulk.createEl("button", {cls: "diff-view-btn mod-cta drift-keep-ready", text: keepLabel(kind, scope.length, ready.length)});
				keep.title = bulkHints.keep;
				keep.addEventListener("click", () => actions.keepReady(ready));
			}
			if (!blocked && others.length) {
				const review = bulk.createEl("button", {cls: "diff-view-btn drift-review-remaining", text: reviewOthersLabel(others.length, ready.length)});
				review.title = bulkHints.review;
				review.addEventListener("click", () => actions.open(others[0]!, others));
			}
			const more = moreButton(bulk, "More bulk actions", button => actions.bulkMenu(button, scope.map(([path]) => path), kind), "drift-bulk-more");
			more.disabled = !scope.length || blocked;
			if (blocked) more.title = "Some selected files are hidden by the filter. Clear the selection first.";
			if (hidden || selected.length) {
				const clear = bulk.createEl("button", {text: "Clear selection"});
				clear.title = "Deselect all files, including hidden selections.";
				clear.addEventListener("click", () => { for (const [, row] of entries) row.selected = false; draw(); });
			}
			if (!matches.length) list.createDiv({cls: "diff-view-empty", text: "No matching reviews."});
			const groups = new Map<string, typeof matches>();
			for (const entry of matches) {
				const folder = groupName(entry[0]);
				if (!groups.has(folder)) groups.set(folder, []);
				groups.get(folder)!.push(entry);
			}
			for (const [folder, files] of groups) {
				const label = folder || "Vault root";
				const group = list.createEl("section", {cls: "drift-folder-group", attr: {"aria-label": label}});
				const head = group.createDiv({cls: "drift-folder"});
				check(head, `Select matches in ${label}`, files.map(([, row]) => row), draw);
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
				const scope = folderScopes(this.paths, files[0]![0], !everything)[0]!;
				const folderKeep = head.createEl("button", {cls: "diff-view-btn", text: `Keep ${everything ? "folder" : "matching files"} (${files.length})…`});
				folderKeep.title = "Check which reviews will close. Subfolders are not included.";
				folderKeep.addEventListener("click", () => actions.keepFolder(scope));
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
					const review = item.createEl("button", {cls: "diff-view-btn", text: "Review"});
					review.title = "Open the comparison.";
					review.addEventListener("click", () => actions.open(path, this.paths));
					if (!action.review) {
						const keep = item.createEl("button", {cls: "diff-view-btn drift-row-keep", text: action.text});
						keep.title = action.hint;
						keep.addEventListener("click", () => {
							if (this.current(diff) && sections.get(path) === row) actions.accept(path);
						});
					}
					moreButton(item, `More actions for ${path}`, button => actions.fileMenu(button, path, folderScopes(this.paths, path, !everything)));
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
