import {App, Modal, Setting} from "obsidian";
import type {PendingDiff} from "./DiffView";
import {canKeep, hasQuestions, keepSummary, keptPaths, type KeepPlan, type KeptRename, type PreparedKeep} from "./keepAsIs";
import {candidateLabel} from "./renameSimilarity";
import {count} from "./reviewActions";
import {parentFolder} from "./reviewFolders";
import {reviewStatuses, type ReviewStatus} from "./reviewStatus";

/** The files that one Keep button is for. */
export interface KeepScope {
	/** The question in the dialog. */
	title: string;
	/** "8 from this folder" */
	from: string;
	/** Paths in this folder are "here". */
	folder?: string;
	/** The button cannot say which files it includes, so always ask. */
	ask?: boolean;
}

const kindNames: Partial<Record<ReviewStatus, string>> = {
	"Changed": "changed", "Deleted": "deleted", "Renamed": "renamed", "New file": "new", "No difference": "unchanged",
};
const folderName = (folder: string) => folder || "Vault root";

export const keepScopes = {
	folder: (folder: string): KeepScope => ({title: `Keep the folder "${folderName(folder)}"?`, from: "from this folder", folder}),
	shownFolder: (folder: string): KeepScope => ({title: `Keep the shown files in "${folderName(folder)}"?`, from: "shown", folder}),
	tree: (folder: string): KeepScope => ({title: `Keep the folder "${folder}" and its subfolders?`, from: "from these folders", ask: true}),
	selected: {title: "Keep the selected files?", from: "selected"},
	shown: {title: "Keep the shown files?", from: "shown", ask: true},
	all: {title: "Keep all files?", from: "from the list", ask: true},
} as const;

export const keepTree = "Keep folder and subfolders…";

/** A number means that exactly this number of files leaves the list. "…" means that a dialog opens first. */
export function keepFolderLabel(plan: KeepPlan, filtered = false): string | undefined {
	if (!canKeep(plan)) return undefined;
	const name = filtered ? "Keep shown files" : "Keep folder";
	return hasQuestions(plan) ? `${name}…` : `${name} (${plan.files.length})`;
}

export function keepManyLabel(plan: KeepPlan, scope: KeepScope): string | undefined {
	if (!canKeep(plan)) return undefined;
	if (scope === keepScopes.all) return "Keep all…";
	if (scope === keepScopes.shown) return "Keep shown files…";
	return hasQuestions(plan) ? "Keep selected…" : `Keep ${count(plan.files.length)}`;
}

export function keepHintFor(label: string): string {
	return label.endsWith("…") ? "First see which files leave the list." : "Files on disk do not change. The files leave the list.";
}

const fileName = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** One question for a group of files. The dialog shows every file, and how the total is calculated. */
export class KeepModal extends Modal {
	constructor(app: App, private range: KeepScope, private requested: string[], private keep: PreparedKeep,
		private reviews: ReadonlyMap<string, PendingDiff>, private confirm: (plainOnly: boolean) => void) { super(app); }

	onOpen(): void {
		const {plan} = this.keep;
		this.modalEl.addClass("drift-keep-modal");
		this.titleEl.setText(this.range.title);
		this.contentEl.createEl("p", {text: "Files on disk do not change. The files leave the list."});
		const list = this.contentEl.createDiv({cls: "drift-keep-list"});
		this.files(list, plan.files);
		this.renames(list, plan.renames);
		if (plan.unclear.length) this.rows(this.group(list, `${count(plan.unclear.length)} without one clear match`,
			"Drift does not know if these files were renamed. Only these files leave the list."),
		plan.unclear.map(path => [path, this.matches(path)]));
		if (plan.stay.length) this.rows(this.group(list, `${count(plan.stay.length)} ${plan.stay.length === 1 ? "stays" : "stay"} in the list`),
			plan.stay.map(({path, reason}) => [path, reason]));
		this.total(plan);
		const buttons = new Setting(this.contentEl)
			.addButton(button => button.setButtonText("Cancel").onClick(() => this.close()));
		const finish = (plainOnly: boolean) => { this.close(); this.confirm(plainOnly); };
		if (plan.files.length && hasQuestions(plan)) {
			buttons.addButton(button => button.setButtonText(`Keep only ${count(plan.files.length)}`)
				.setTooltip("The other files stay in the list.").onClick(() => finish(true)));
		}
		buttons.addButton(button => button.setButtonText(`Keep ${keepSummary(plan)}`).setCta().onClick(() => finish(false)));
	}

	onClose(): void { this.contentEl.empty(); }

	private group(list: HTMLElement, title: string, note?: string): HTMLElement {
		const group = list.createDiv({cls: "drift-keep-group"});
		group.createEl("strong", {text: title});
		if (note) group.createDiv({cls: "drift-keep-note", text: note});
		return group;
	}

	private rows(group: HTMLElement, rows: string[][]): void {
		for (const [path, note] of rows) {
			const row = group.createDiv({cls: "drift-keep-row", attr: {title: path!}});
			row.createSpan({text: fileName(path!)});
			if (note) row.createSpan({cls: "drift-keep-note", text: note});
		}
	}

	private status(path: string): ReviewStatus { return reviewStatuses(this.reviews.get(path)!)[0]!; }

	/** The files by folder. If there is more than one folder, the folders are closed at first. */
	private files(list: HTMLElement, paths: string[]): void {
		if (!paths.length) return;
		const totals = new Map<string | undefined, number>(), folders = new Map<string, string[]>();
		for (const path of paths) {
			const status = kindNames[this.status(path)], folder = parentFolder(path);
			totals.set(status, (totals.get(status) ?? 0) + 1);
			folders.set(folder, [...folders.get(folder) ?? [], path]);
		}
		const kinds = [...totals].map(([kind, number]) => `${number} ${kind}`);
		const group = this.group(list, kinds.length === 1 ? count(paths.length, `${[...totals.keys()][0]} file`) : `${count(paths.length)}: ${kinds.join(", ")}`);
		for (const [folder, own] of [...folders].sort(([a], [b]) => a.localeCompare(b))) {
			const rows = own.map(path => [path, this.status(path)]);
			if (folder === this.range.folder && folders.size === 1) { this.rows(group, rows); continue; }
			const details = group.createEl("details");
			details.open = folders.size === 1;
			details.createEl("summary", {text: `${folderName(folder)} · ${count(own.length)}`});
			this.rows(details, rows);
		}
	}

	private place(folder: string): string {
		return folder === this.range.folder ? "here" : `in ${folderName(folder)}`;
	}

	private renames(list: HTMLElement, renames: KeptRename[]): void {
		const groups = new Map<string, KeptRename[]>();
		for (const rename of renames) {
			const from = parentFolder(rename.from), to = parentFolder(rename.to);
			const places = from === to ? `both files ${this.place(to)}` : `old file ${this.place(from)} → new file ${this.place(to)}`;
			const key = places + (rename.listed ? "" : ", not in the list");
			groups.set(key, [...groups.get(key) ?? [], rename]);
		}
		for (const [places, items] of groups) {
			const group = this.group(list, `${count(items.length, "rename")} (${places})`);
			for (const {from, to, score} of items) {
				const row = group.createDiv({cls: "drift-keep-row", attr: {title: `${from} → ${to}`}});
				row.createSpan({text: `${fileName(from)} → ${fileName(to)}`});
				row.createSpan({cls: "drift-keep-note", text: candidateLabel(score)});
			}
		}
	}

	private matches(path: string): string {
		const review = this.reviews.get(path)!;
		const names = [...review.renameCandidates?.map(item => item.path) ?? [], ...review.renameSources ?? []].map(fileName);
		return names.length ? `similar to ${names.join(", ")}` : "no similar file";
	}

	/** Show the calculation, so that nobody must guess why 1 + 7 becomes 15. */
	private total(plan: KeepPlan): void {
		const both = plan.renames.filter(rename => rename.listed).length, one = plan.renames.length - both;
		const parts = [plan.files.length && count(plan.files.length), plan.unclear.length && count(plan.unclear.length),
			both && `${count(both, "rename")} × 2 files`, one && `${count(one, "rename")} × 1 file`].filter(Boolean);
		const paths = keptPaths(plan);
		const total = `${count(paths.length)} ${paths.length === 1 ? "leaves" : "leave"} the list`;
		const box = this.contentEl.createDiv({cls: "drift-keep-total"});
		box.createDiv().createEl("strong", {text: plan.renames.length || parts.length > 1 ? `${parts.join(" + ")} = ${total}` : total});
		const requested = new Set(this.requested);
		const others = new Map<string, number>();
		for (const path of paths) if (!requested.has(path)) others.set(parentFolder(path), (others.get(parentFolder(path)) ?? 0) + 1);
		if (!others.size) return;
		const outside = [...others.values()].reduce((sum, value) => sum + value, 0);
		box.createDiv({text: [`${paths.length - outside} ${this.range.from}`,
			...[...others].map(([folder, number]) => `${number} from ${folderName(folder)}`)].join(", ")});
	}
}
