import {Notice, Plugin, TFile} from "obsidian";
import type {ViewMode} from "./viewModes";
import type {PendingDiff} from "./DiffView";
import {snapshotReview} from "./reviewDraft";
import {rebuildRenameSources} from "./renameAssociation";
import {keepSummary, planKeep} from "./keepAsIs";
import {count} from "./reviewActions";

export const undoHint = "Put these files back in the list. You have one minute.";

export type RecordKeep = (reviews: PendingDiff[], destination?: string) => void;

/** The last closed reviews, while they can still be reopened. */
export interface UndoOffer {
	/** For example "1 file + 7 renames". */
	summary: string;
	run(): void;
}

export interface KeepPosition {
	order: string[];
	mode: ViewMode;
	parent: "Continuous" | "Overview";
	queue?: string[];
}

/** A single short-lived batch, independent of the lifetime of the review tab. */
export function installKeepUndo(plugin: Plugin, pending: Map<string, PendingDiff>, baselines: Map<string, string>,
	busy: (path: string) => boolean, make: (path: string, before: string, after: string) => PendingDiff,
	position: () => KeepPosition | undefined, refresh: (path: string, previous?: KeepPosition) => Promise<void>,
	announce: (offer?: UndoOffer) => void): RecordKeep {
	const status = plugin.addStatusBarItem();
	const kept = status.createSpan();
	const button = status.createEl("button", {cls: "drift-undo-keep", text: "Undo keep"});
	button.title = undoHint;
	const vault = plugin.app.vault;
	let undo: (() => Promise<void>) | undefined;
	let timer: number | undefined;
	// The Drift tab has its own button. Show this one only if the tab is not open.
	const show = () => status.toggle(!!undo && !position());
	const clear = () => {
		window.clearTimeout(timer);
		undo = undefined;
		show();
		announce();
	};
	clear();
	plugin.register(clear);
	plugin.registerEvent(plugin.app.workspace.on("layout-change", show));
	plugin.registerDomEvent(button, "click", () => { void undo?.(); });
	plugin.addCommand({
		id: "undo-last-keep", name: "Undo keep",
		checkCallback: checking => {
			if (!undo || button.disabled) return false;
			if (!checking) void undo();
			return true;
		},
	});
	return (reviews, destination) => {
		if (!reviews.length) return;
		clear();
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
		const checks = [...expected].map(([path, text]) => {
			const file = vault.getAbstractFileByPath(path);
			const modified = file instanceof TFile ? file.stat.mtime : undefined;
			const current = () => !busy(path) && !pending.has(path) && vault.getAbstractFileByPath(path) === file &&
				(file instanceof TFile ? file.path === path && file.stat.mtime === modified : !file);
			return {current, async verify() {
				if (!current()) return false;
				return text === undefined ? !file : file instanceof TFile && await vault.read(file) === text;
			}};
		});
		const reopen = async () => {
			if (button.disabled) return;
			button.disabled = true;
			try {
				for (const check of checks) {
					if (undo !== reopen) return;
					if (!await check.verify()) throw new Error();
				}
				if (undo !== reopen) return;
				if (!checks.every(check => check.current())) throw new Error();
			} catch {
				if (undo === reopen) {
					clear();
					new Notice("Drift cannot undo this keep, because a file changed.");
				}
				return;
			}
			clear();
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
		};
		// These reviews are closed, so also count a file that a group keep does not include.
		const {files, renames, unclear, stay} = planKeep(new Map(snapshots.map(review => [review.path!, review as PendingDiff])), snapshots.map(review => review.path!));
		const summary = destination ? count(1, "rename") : keepSummary({files: [...files, ...stay.map(({path}) => path)], renames, unclear});
		undo = reopen;
		button.disabled = false;
		kept.setText(`Kept ${summary}. `);
		show();
		announce({summary, run: () => { void reopen(); }});
		timer = window.setTimeout(clear, 60000);
	};
}
