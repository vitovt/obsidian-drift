import {Plugin, TFile} from "obsidian";
import type {ViewMode} from "./viewModes";
import type {PendingDiff} from "./DiffView";
import {snapshotReview} from "./reviewDraft";
import {rebuildRenameSources} from "./renameAssociation";
import {keepSummary, planKeep} from "./keepAsIs";
import {count} from "./reviewActions";
import {UndoPopup} from "./undoPopup";

export const undoLimits = {min: 1, max: 50};

export type RecordKeep = (reviews: PendingDiff[], destination?: string) => void;

/** One keep that can be undone. */
export interface UndoOffer {
	/** The path of one file, or for example "1 file + 7 renames". */
	what: string;
	run: () => void;
}

export interface KeepUndo {
	record: RecordKeep;
	/** Forget the oldest keeps above the limit. */
	trim: () => void;
}

export interface KeepPosition {
	order: string[];
	mode: ViewMode;
	parent: "Continuous" | "Overview";
	queue?: string[];
}

/** The last keeps, newest last. They are in memory only and do not depend on the review tab. */
export function installKeepUndo(plugin: Plugin, pending: Map<string, PendingDiff>, baselines: Map<string, string>,
	busy: (path: string) => boolean, make: (path: string, before: string, after: string) => PendingDiff,
	position: () => KeepPosition | undefined, refresh: (path: string, previous?: KeepPosition) => Promise<void>,
	limit: () => number, area: () => HTMLElement | undefined, announce: (offer?: UndoOffer) => void): KeepUndo {
	const vault = plugin.app.vault;
	const popup = new UndoPopup(area);
	const steps: UndoOffer[] = [];
	const last = () => steps[steps.length - 1];
	let running = false;
	const trim = () => {
		steps.splice(0, steps.length - limit());
		announce(last());
	};
	plugin.register(() => {
		steps.length = 0;
		popup.hide();
	});
	plugin.addCommand({
		id: "undo-last-keep", name: "Undo keep",
		checkCallback: checking => {
			if (!steps.length || running) return false;
			if (!checking) last()?.run();
			return true;
		},
	});
	const record: RecordKeep = (reviews, destination) => {
		if (!reviews.length) return;
		const previous = position();
		const snapshots = reviews.map(diff => ({...snapshotReview(diff), missing: diff.missing}));
		const expected = new Map<string, string | undefined>();
		for (const review of snapshots) {
			expected.set(review.path!, review.missing || review.deleted ? undefined : review.newContent);
		}
		for (const review of snapshots) {
			if (review.originalPath && !expected.has(review.originalPath)) expected.set(review.originalPath, undefined);
			for (const {path} of review.renameCandidates ?? []) {
				// A match that is still in the list has its own checks.
				if ((!destination || destination === path) && !expected.has(path) && !pending.has(path)) expected.set(path, baselines.get(path));
			}
		}
		/** The first file that is not as it was after the keep. Only its text is important, not its date. */
		const changedFile = async () => {
			const seen: (() => string | undefined)[] = [];
			for (const [path, text] of expected) {
				const file = vault.getAbstractFileByPath(path);
				const modified = file instanceof TFile ? file.stat.mtime : undefined;
				const changed = () => busy(path) || pending.has(path) || vault.getAbstractFileByPath(path) !== file ||
					file instanceof TFile && file.stat.mtime !== modified ? path : undefined;
				if (changed()) return path;
				if (text === undefined ? file : !(file instanceof TFile) || await vault.read(file).catch(() => undefined) !== text) return path;
				seen.push(changed);
			}
			// A file can change while Drift reads the others.
			return seen.map(changed => changed()).find(path => path);
		};
		const reopen = async () => {
			const changed = await changedFile();
			// A newer keep, or a reload, came first.
			if (last() !== step) return;
			steps.pop();
			announce(last());
			if (changed) {
				popup.show(`Drift cannot undo this keep, because ${changed} changed.`);
				return;
			}
			for (const snapshot of snapshots) {
				const path = snapshot.path!;
				pending.set(path, Object.assign(make(path, snapshot.oldContent, snapshot.newContent), snapshot));
			}
			if (previous) {
				// Keep the original iteration order, including any reviews received since Keep.
				const order = new Set([...previous.order, ...pending.keys()]);
				for (const path of order) {
					const review = pending.get(path);
					if (review) { pending.delete(path); pending.set(path, review); }
				}
			}
			rebuildRenameSources(pending);
			await refresh(snapshots[0]!.path!, previous);
			popup.show(`Back in the list: ${step.what}`);
		};
		// These reviews are closed, so also count a file that a group keep does not include.
		const {files, renames, unclear, stay} = planKeep(new Map(snapshots.map(review => [review.path!, review as PendingDiff])), snapshots.map(review => review.path!));
		const summary = destination ? count(1, "rename") : keepSummary({files: [...files, ...stay.map(({path}) => path)], renames, unclear});
		const step: UndoOffer = {
			what: destination ? `${snapshots[0]!.path} → ${destination}` : snapshots.length === 1 ? snapshots[0]!.path! : summary,
			run: () => {
				if (running) return;
				running = true;
				void reopen().finally(() => { running = false; });
			},
		};
		steps.push(step);
		trim();
		popup.show(`Kept ${summary}.`, step.run);
	};
	return {record, trim};
}
