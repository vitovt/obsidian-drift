import {DriftMenu} from "./driftMenu";
import type {PendingDiff} from "./DiffView";
import {keepScopes, type KeepScope} from "./keepModal";
import {readyToKeep} from "./reviewActions";
import {reviewStatuses, type ReviewStatus} from "./reviewStatus";

interface Row {
	diff: PendingDiff;
	selected?: boolean;
}

/** First the statuses with a question, then the kinds of change. */
const groups: ReviewStatus[][] = [
	["Renamed?", "Compare again?", "Save my edit?", "Deleted?"],
	["Changed", "Deleted", "Renamed", "New file", "No difference"],
];

/** One filter for all views: a part of the name, and one status. */
export class ReviewFilter {
	query = "";
	status?: ReviewStatus;

	get active(): boolean {
		return !!this.status || !!this.query.trim();
	}

	clear(): void {
		this.query = "";
		this.status = undefined;
	}

	private named(path: string, diff: PendingDiff): boolean {
		const term = this.query.trim().toLowerCase();
		return !term || [path, diff.originalPath, ...diff.renameCandidates?.map(item => item.path) ?? []].some(name => name?.toLowerCase().includes(term));
	}

	matches(path: string, diff: PendingDiff): boolean {
		return this.named(path, diff) && (!this.status || reviewStatuses(diff).includes(this.status));
	}

	/** The numbers are for the files that Find shows. A status without files stays visible, but it cannot be selected. */
	showMenu(button: HTMLElement, rows: ReadonlyMap<string, Row>, changed: () => void): void {
		const found = [...rows].filter(([path, {diff}]) => this.named(path, diff));
		const totals = new Map<ReviewStatus, number>();
		for (const [, {diff}] of found) for (const status of reviewStatuses(diff)) totals.set(status, (totals.get(status) ?? 0) + 1);
		const menu = new DriftMenu();
		const add = (name: string, status: ReviewStatus | undefined, total: number) => {
			const on = this.status === status;
			menu.radio(name, on, () => { this.status = status; changed(); }, {note: String(total), disabled: !total && !on && !!status});
		};
		add("All files", undefined, found.length);
		for (const group of groups) {
			menu.separator();
			for (const status of group) add(status, status, totals.get(status) ?? 0);
		}
		menu.showBelow(button);
	}
}

/** "Select none" also clears the files that the filter hides. */
export function toggleSelection(all: ReadonlyMap<string, Row>, shown: ReadonlyMap<string, Row>): void {
	const clear = [...all.values()].some(row => row.selected);
	for (const row of (clear ? all : shown).values()) row.selected = !clear;
}

/** The files that a button above the files is for: the selected files, or all files that the filter shows. */
export interface BulkFiles {
	paths: string[];
	scope: KeepScope;
	/** Files with a question. */
	questions: string[];
	selected: number;
	/** Selected files that the filter hides. */
	hidden: number;
	/** All selected files are hidden, so the buttons cannot say what they are for. */
	blocked: boolean;
}

export function bulkFiles(all: ReadonlyMap<string, Row>, shown: ReadonlyMap<string, Row>): BulkFiles {
	const chosen = [...shown].filter(([, row]) => row.selected);
	const hidden = [...all].filter(([path, row]) => row.selected && !shown.has(path)).length;
	const files = chosen.length ? chosen : [...shown];
	return {
		paths: files.map(([path]) => path),
		scope: chosen.length ? keepScopes.selected : shown.size === all.size ? keepScopes.all : keepScopes.shown,
		questions: files.filter(([, {diff}]) => !readyToKeep(diff)).map(([path]) => path),
		selected: chosen.length, hidden, blocked: !!hidden && !chosen.length,
	};
}
