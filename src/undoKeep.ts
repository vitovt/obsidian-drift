import {Notice, Plugin, TFile} from "obsidian";
import type {PendingDiff} from "./DiffView";
import {snapshotReview} from "./reviewDraft";
import {rebuildRenameSources} from "./renameAssociation";

export type RecordKeep = (reviews: PendingDiff[], destination?: string) => void;

/** A single short-lived batch, independent of the lifetime of the review tab. */
export function installKeepUndo(plugin: Plugin, pending: Map<string, PendingDiff>, baselines: Map<string, string>,
	busy: (path: string) => boolean, make: (path: string, before: string, after: string) => PendingDiff,
	refresh: () => Promise<void>): RecordKeep {
	const status = plugin.addStatusBarItem();
	const button = status.createEl("button", {cls: "drift-undo-keep"});
	const vault = plugin.app.vault;
	let undo: (() => Promise<void>) | undefined;
	let timer: number | undefined;
	const clear = () => {
		window.clearTimeout(timer);
		undo = undefined;
		status.hide();
	};
	clear();
	plugin.register(clear);
	plugin.registerDomEvent(button, "click", () => { void undo?.(); });
	plugin.addCommand({
		id: "undo-last-keep", name: "Undo last keep",
		checkCallback: checking => {
			if (!undo || button.disabled) return false;
			if (!checking) void undo();
			return true;
		},
	});
	return (reviews, destination) => {
		if (!reviews.length) return;
		clear();
		const snapshots = reviews.map(diff => ({...snapshotReview(diff), missing: diff.missing}));
		const expected = new Map<string, string | undefined>();
		for (const review of snapshots) {
			expected.set(review.path!, review.missing || review.deleted ? undefined : review.newContent);
		}
		for (const review of snapshots) {
			if (review.originalPath && !expected.has(review.originalPath)) expected.set(review.originalPath, undefined);
			for (const {path} of review.renameCandidates ?? []) {
				if ((!destination || destination === path) && !expected.has(path)) expected.set(path, baselines.get(path));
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
					new Notice("Could not verify the files or reviews. Nothing was reopened.");
				}
				return;
			}
			clear();
			for (const snapshot of snapshots) {
				const path = snapshot.path!;
				pending.set(path, Object.assign(make(path, snapshot.oldContent, snapshot.newContent), snapshot));
			}
			rebuildRenameSources(pending);
			await refresh();
		};
		undo = reopen;
		button.disabled = false;
		button.setText(`Undo keep (${reviews.length})`);
		status.show();
		timer = window.setTimeout(clear, 60000);
	};
}
