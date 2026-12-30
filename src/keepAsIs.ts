import {TFile, type Vault} from "obsidian";
import type {PendingDiff} from "./DiffView";
import {associationPreview, previewCurrent, rebuildRenameSources} from "./renameAssociation";
import {hasDraft, unresolvedRename} from "./reviewDraft";
import {count} from "./reviewActions";

export interface KeepHost {
	vault: Pick<Vault, "getAbstractFileByPath" | "read">;
	reviews: Map<string, PendingDiff>;
	baselines: Map<string, string>;
	busy(path: string): boolean;
	active(): boolean;
	recordKeep?(reviews: PendingDiff[]): void;
	/** The new files of the renames can no longer be a match for another file. */
	changed(renamed: string[]): void;
}

export interface KeptRename {
	from: string;
	to: string;
	score: number;
	/** The new file is also in the list, so two files leave it. */
	listed: boolean;
}

/** What happens to a group of files if the user keeps them. */
export interface KeepPlan {
	/** Files without a question. */
	files: string[];
	/** Missing files with exactly one similar file. Both files belong to one decision. */
	renames: KeptRename[];
	/** Files with the question "Renamed?" but without exactly one match. Only these files leave the list. */
	unclear: string[];
	/** Files that stay, because the user could lose something. */
	stay: {path: string; reason: string}[];
}

function obstacle(review: PendingDiff): string | undefined {
	if (hasDraft(review)) return "it has your edit";
	if (review.conflicted) return "it changed again";
	if (review.missing && !review.deleted && !unresolvedRename(review)) return "the file is not there";
	return undefined;
}

export function planKeep(reviews: ReadonlyMap<string, PendingDiff>, paths: Iterable<string>): KeepPlan {
	return keepPlanner(reviews)(paths);
}

/** Read the matches once, then plan many folders of the same list. */
export function keepPlanner(reviews: ReadonlyMap<string, PendingDiff>): (paths: Iterable<string>) => KeepPlan {
	const claims = new Map<string, number>();
	for (const review of reviews.values()) {
		for (const {path} of review.renameCandidates ?? []) claims.set(path, (claims.get(path) ?? 0) + 1);
	}
	const match = (path: string, review: PendingDiff): KeptRename | undefined => {
		const from = review.renameCandidates?.length ? path : review.renameSources?.[0];
		const source = reviews.get(from ?? "");
		if (!from || !source || !(source.missing || source.deleted) || source.renameCandidates?.length !== 1 || claims.has(from)) return;
		const {path: to, score} = source.renameCandidates[0]!;
		const target = reviews.get(to);
		if ((path !== from && path !== to) || claims.get(to) !== 1 || target?.missing || target?.deleted || target?.renameCandidates?.length) return;
		return {from, to, score, listed: !!target};
	};
	return paths => {
		const plan: KeepPlan = {files: [], renames: [], unclear: [], stay: []};
		const paired = new Set<string>();
		for (const path of new Set(paths)) {
			const review = reviews.get(path);
			if (!review) continue;
			const reason = obstacle(review);
			if (reason) { plan.stay.push({path, reason}); continue; }
			if (!unresolvedRename(review)) { plan.files.push(path); continue; }
			const rename = match(path, review);
			if (!rename) { plan.unclear.push(path); continue; }
			const other = path === rename.from ? rename.to : rename.from;
			const partner = reviews.get(other);
			const blocked = partner && obstacle(partner);
			if (blocked) plan.stay.push({path, reason: `it belongs to ${other}, and ${blocked}`});
			else if (!paired.has(rename.from)) { paired.add(rename.from); plan.renames.push(rename); }
		}
		return plan;
	};
}

/** The click also does something that the button does not say, so a dialog must show it first. */
export function hasQuestions(plan: KeepPlan): boolean {
	return plan.renames.length + plan.unclear.length > 0;
}

export function canKeep(plan: KeepPlan): boolean {
	return plan.files.length > 0 || hasQuestions(plan);
}

/** Files and renames are different units: "1 file + 7 renames". */
export function keepSummary({files, renames, unclear}: Pick<KeepPlan, "files" | "renames" | "unclear">): string {
	const single = files.length + unclear.length;
	return [single && count(single), renames.length && count(renames.length, "rename")].filter(Boolean).join(" + ");
}

/** All paths that leave the list. */
export function keptPaths(plan: KeepPlan): string[] {
	return [...plan.files, ...plan.unclear, ...plan.renames.flatMap(({from, to, listed}) => listed ? [from, to] : [from])];
}

/** The state of one file. A later change to the file or to its review makes it invalid. */
function capture(host: KeepHost, path: string) {
	const review = host.reviews.get(path);
	const file = host.vault.getAbstractFileByPath(path);
	const preview = review && associationPreview(review);
	const links = () => JSON.stringify([review?.renameCandidates ?? [], review?.renameSources ?? []]);
	const expectedLinks = links();
	const expected = review ? review.newContent : host.baselines.get(path);
	const absent = !!(review?.deleted || review?.missing);
	const modified = file instanceof TFile ? file.stat?.mtime : undefined;
	const size = file instanceof TFile ? file.stat?.size : undefined;
	const current = () => {
		if (host.busy(path) || host.reviews.get(path) !== review || host.vault.getAbstractFileByPath(path) !== file) return false;
		if (review && preview && (links() !== expectedLinks || !previewCurrent(preview, review) || obstacle(review))) return false;
		if (absent) return !file;
		return file instanceof TFile && file.path === path && file.stat?.mtime === modified && file.stat?.size === size;
	};
	return {path, review, absent, current, async check() {
		if (!current()) return false;
		if (absent) return true;
		return file instanceof TFile && (expected === undefined || await host.vault.read(file) === expected);
	}};
}

type Group = ReturnType<typeof capture>[];

export interface PreparedKeep {
	plan: KeepPlan;
	/** Returns the number of files that left the list. */
	run(plainOnly?: boolean): Promise<number>;
}

/** Remember the files as the user sees them now. Later changes are found when the action runs. */
export function prepareKeep(host: KeepHost, paths: Iterable<string>): PreparedKeep {
	const plan = planKeep(host.reviews, paths);
	const plain = plan.files.map(path => [capture(host, path)]);
	const rest = [...plan.unclear.map(path => [capture(host, path)]),
		...plan.renames.map(({from, to}) => [capture(host, from), capture(host, to)])];
	return {plan, run: (plainOnly = false) => applyKeep(host, plainOnly ? plain : [...plain, ...rest])};
}

/** Check all files first, then close their reviews in one step. The two files of a rename close together. No vault writes. */
async function applyKeep(host: KeepHost, groups: Group[]): Promise<number> {
	const checked: Group[] = [];
	for (const group of groups) {
		try {
			let valid = true;
			for (const file of group) {
				if (!host.active()) return 0;
				if (!await file.check()) { valid = false; break; }
			}
			if (valid) checked.push(group);
		} catch { /* Files that cannot be read stay in the list. */ }
	}
	if (!host.active()) return 0;
	const closing = checked.filter(group => group.every(file => file.current()));
	const closed: PendingDiff[] = [];
	for (const {path, review, absent} of closing.flat()) {
		if (!review) continue;
		if (absent) host.baselines.delete(path);
		else host.baselines.set(path, review.newContent);
		host.reviews.delete(path);
		closed.push(review);
	}
	if (closed.length) {
		host.recordKeep?.(closed);
		rebuildRenameSources(host.reviews);
		host.changed(closing.flatMap(group => group[1]?.path ?? []));
	}
	return closed.length;
}
