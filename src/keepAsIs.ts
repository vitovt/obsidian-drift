import {TFile, type Vault} from "obsidian";
import type {PendingDiff} from "./DiffView";
import {associationPreview, previewCurrent, rebuildRenameSources} from "./renameAssociation";
import {unresolvedRename, type ReviewSnapshot} from "./reviewDraft";

export interface KeepHost {
	vault: Pick<Vault, "getAbstractFileByPath" | "read">;
	reviews: Map<string, PendingDiff>;
	baselines: Map<string, string>;
	busy(path: string): boolean;
	active(): boolean;
	recordKeep?(reviews: PendingDiff[]): void;
	changed(): void;
}

function hasDraft(review: ReviewSnapshot): boolean {
	if (review.draftContent !== review.newContent || review.savedDrafts?.length) return true;
	const undo = review.renameUndo;
	if (!undo) return false;
	// Undo can recover a custom combined result even after the active draft
	// has returned to the file contents.
	const combined = undo.resultDraft;
	if (combined !== undefined && combined !== review.newContent &&
		combined !== undo.source.draftContent && combined !== undo.target?.draftContent) return true;
	return hasDraft(undo.source) || !!undo.target && hasDraft(undo.target);
}

function protection(review: PendingDiff): string | undefined {
	if (hasDraft(review)) return "Edited or saved draft";
	if (review.conflicted) return "Content conflict";
	if (review.missing && !review.deleted && !unresolvedRename(review)) return "Missing file needs recovery";
	return undefined;
}

// Include destinations without their own review so two missing files pointing
// to the same destination cannot be resolved as independent decisions.
function connections(reviews: Map<string, PendingDiff>) {
	const graph = new Map<string, Set<string>>();
	function edge(a: string, b: string) {
		if (!graph.has(a)) graph.set(a, new Set());
		graph.get(a)!.add(b);
	}
	for (const [path, review] of reviews) {
		for (const other of [...(review.renameSources ?? []), ...(review.renameCandidates ?? []).map(item => item.path)]) {
			edge(path, other);
			edge(other, path);
		}
	}
	return graph;
}

function capture(host: KeepHost, path: string) {
	const review = host.reviews.get(path);
	const file = host.vault.getAbstractFileByPath(path);
	const preview = review && associationPreview(review);
	const links = () => JSON.stringify([review?.renameCandidates ?? [], review?.renameSources ?? []]);
	const originalLinks = links();
	const expected = review ? review.newContent : host.baselines.get(path);
	const absent = !!(review?.deleted || review?.missing);
	const modified = file instanceof TFile ? file.stat?.mtime : undefined;
	const size = file instanceof TFile ? file.stat?.size : undefined;
	const current = () => {
		if (host.busy(path) || host.reviews.get(path) !== review || host.vault.getAbstractFileByPath(path) !== file) return false;
		if (review && preview && (links() !== originalLinks || !previewCurrent(preview, review) || protection(review))) return false;
		if (absent) return !file;
		return file instanceof TFile && file.path === path && file.stat?.mtime === modified && file.stat?.size === size;
	};
	return {path, review, absent, current, async check() {
		if (!current()) return false;
		if (absent) return true;
		if (!(file instanceof TFile)) return false;
		const text = await host.vault.read(file);
		return expected === undefined || text === expected;
	}};
}

export function planKeep(host: KeepHost, paths: string[]) {
	const graph = connections(host.reviews);
	const requested = new Set(paths);
	const visited = new Set<string>();
	const groups: KeepGroup[] = [];
	for (const path of requested) {
		if (visited.has(path) || !host.reviews.has(path)) continue;
		const members = new Set([path]);
		for (const member of members) {
			visited.add(member);
			for (const other of graph.get(member) ?? []) members.add(other);
		}
		const files = [...members].map(name => capture(host, name));
		const reviews = files.filter((item): item is ReviewedFile => !!item.review);
		const extra = reviews.filter(item => !requested.has(item.path)).map(item => item.path);
		const blocked = reviews.flatMap(({path, review}) => {
			const reason = protection(review);
			return reason ? [`${path} — ${reason}`] : [];
		});
		groups.push({files, reviews, extra, blocked});
	}
	return groups;
}

type ReviewedFile = ReturnType<typeof capture> & {review: PendingDiff};

export interface KeepGroup {
	files: ReturnType<typeof capture>[];
	reviews: ReviewedFile[];
	extra: string[];
	blocked: string[];
}

/** Validate first, then commit each connected group synchronously. No vault writes. */
export async function applyKeep(host: KeepHost, groups: KeepGroup[], includeExtra = false) {
	const checked: KeepGroup[] = [];
	for (const group of groups) {
		if (group.blocked.length || (group.extra.length && !includeExtra)) continue;
		try {
			let valid = true;
			for (const item of group.files) {
				if (!host.active()) return 0;
				if (!await item.check()) { valid = false; break; }
			}
			if (valid) checked.push(group);
		} catch { /* Leave the entire group open on a read failure. */ }
	}
	if (!host.active()) return 0;
	const graph = connections(host.reviews);
	const closed: PendingDiff[] = [];
	for (const group of checked) {
		const members = new Set(group.files.map(item => item.path));
		if (group.files.some(item => !item.current() ||
			[...(graph.get(item.path) ?? [])].some(path => !members.has(path)))) continue;
		for (const {path, review, absent} of group.reviews) {
			if (absent) host.baselines.delete(path);
			else host.baselines.set(path, review.newContent);
			host.reviews.delete(path);
			closed.push(review);
		}
	}
	if (closed.length) {
		host.recordKeep?.(closed);
		rebuildRenameSources(host.reviews);
		host.changed();
	}
	return closed.length;
}
