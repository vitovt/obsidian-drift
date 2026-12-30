import {TFile, type Vault} from "obsidian";
import type {PendingDiff} from "./DiffView";
import {associationPreview, previewCurrent, rebuildRenameSources} from "./renameAssociation";
import {readyToKeep} from "./reviewActions";

export interface KeepHost {
	vault: Pick<Vault, "getAbstractFileByPath" | "read">;
	reviews: Map<string, PendingDiff>;
	baselines: Map<string, string>;
	busy(path: string): boolean;
	active(): boolean;
	recordKeep?(reviews: PendingDiff[]): void;
	changed(): void;
}

/** The state of one file. A later change to the file or to its review makes it invalid. */
function capture(host: KeepHost, path: string, review: PendingDiff) {
	const file = host.vault.getAbstractFileByPath(path);
	const preview = associationPreview(review);
	const absent = !!(review.deleted || review.missing);
	const modified = file instanceof TFile ? file.stat?.mtime : undefined;
	const size = file instanceof TFile ? file.stat?.size : undefined;
	const current = () => {
		if (host.busy(path) || host.reviews.get(path) !== review || host.vault.getAbstractFileByPath(path) !== file ||
			!previewCurrent(preview, review) || !readyToKeep(review)) return false;
		if (absent) return !file;
		return file instanceof TFile && file.path === path && file.stat?.mtime === modified && file.stat?.size === size;
	};
	return {path, review, absent, current, async check() {
		if (!current()) return false;
		return absent || file instanceof TFile && await host.vault.read(file) === review.newContent;
	}};
}

/** Check all files first, then close their reviews in one step. Files with a question stay open. No vault writes. */
export async function applyKeep(host: KeepHost, paths: string[]): Promise<number> {
	const files = paths.flatMap(path => {
		const review = host.reviews.get(path);
		return review && readyToKeep(review) ? [capture(host, path, review)] : [];
	});
	const checked: typeof files = [];
	for (const file of files) {
		if (!host.active()) return 0;
		try { if (await file.check()) checked.push(file); }
		catch { /* A file that cannot be read stays in the list. */ }
	}
	if (!host.active()) return 0;
	const closed = checked.filter(file => file.current());
	for (const {path, review, absent} of closed) {
		if (absent) host.baselines.delete(path);
		else host.baselines.set(path, review.newContent);
		host.reviews.delete(path);
	}
	if (closed.length) {
		host.recordKeep?.(closed.map(file => file.review));
		rebuildRenameSources(host.reviews);
		host.changed();
	}
	return closed.length;
}
