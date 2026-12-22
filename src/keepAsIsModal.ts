import {App, Modal, Notice} from "obsidian";
import {applyKeep, planKeep, type KeepGroup, type KeepHost} from "./keepAsIs";
import {unresolvedRename} from "./reviewDraft";

export type RequestKeep = (paths: string[], scope: string) => void;

function fileList(container: HTMLElement, label: string, lines: string[], expanded = false): void {
	if (!lines.length) return;
	const details = container.createEl("details");
	details.open = expanded;
	details.createEl("summary", {text: label});
	for (const text of lines) details.createDiv({text});
}

export class KeepAsIsModal extends Modal {
	private closed = false;
	private groups: KeepGroup[];

	constructor(app: App, private host: KeepHost, paths: string[], private scopeLabel: string, linked = false) {
		super(app);
		this.groups = planKeep(host, paths);
		// A manually selected destination may have no automatic link. Treat
		// everything named by this explicit group action as one decision.
		if (linked) this.groups = [{
			files: this.groups.flatMap(group => group.files),
			reviews: this.groups.flatMap(group => group.reviews),
			blocked: this.groups.flatMap(group => group.blocked),
			extra: [],
		}];
	}

	onOpen(): void {
		this.modalEl.addClass("diff-keep-modal");
		this.titleEl.setText("Keep as is?");
		this.contentEl.createEl("strong", {text: this.scopeLabel});
		this.contentEl.createEl("p", {text: "Close reviews and discard their comparisons. Files stay where they are and deleted files stay deleted. Drift won’t move or write notes, or decide which files were renamed."});
		const eligible = this.groups.filter(group => !group.blocked.length);
		const extra = eligible.flatMap(group => group.extra);
		const summary = this.contentEl.createDiv({cls: "diff-keep-summary", attr: {"aria-live": "polite"}});
		const list = this.contentEl.createDiv({cls: "diff-keep-list"});
		let include = false;
		if (extra.length) {
			const label = this.contentEl.createEl("label", {cls: "diff-keep-extra"});
			const checkbox = label.createEl("input", {type: "checkbox"});
			label.createSpan({text: `Include ${extra.length} linked reviews outside this scope`});
			checkbox.addEventListener("change", () => { include = checkbox.checked; render(); });
		}
		const actions = this.contentEl.createDiv({cls: "diff-keep-actions"});
		const cancel = actions.createEl("button", {text: "Cancel"});
		cancel.title = "Leave these reviews open.";
		cancel.addEventListener("click", () => this.close());
		const confirm = actions.createEl("button", {cls: "mod-cta diff-keep-confirm"});
		confirm.title = "Close the listed eligible reviews without changing files on disk.";
		const render = () => {
			const ready = eligible.filter(group => include || !group.extra.length);
			const rows = ready.flatMap(group => group.reviews);
			const deleted = rows.filter(row => row.absent).length;
			const linked = rows.filter(row => unresolvedRename(row.review)).length;
			summary.setText(`${rows.length} to close · ${deleted} absent files · ${linked} awaiting rename decisions`);
			list.empty();
			fileList(list, "Outside this scope", extra, true);
			fileList(list, "Possible destinations with no pending review", ready.flatMap(group =>
				group.files.filter(item => !item.review).map(item => item.path)), true);
			for (const group of this.groups) {
				if (group.blocked.length) {
					fileList(list, `Stays open — ${group.blocked.join(", ")}`, group.reviews.map(row => row.path));
				} else if (group.extra.length && !include) {
					fileList(list, "Stays open unless linked reviews are included", group.reviews.map(row => row.path));
				}
			}
			fileList(list, "Reviews to close", rows.map(row => {
				const name = row.review.originalPath ? `${row.review.originalPath} → ${row.path}` : row.path;
				return row.absent ? `${name} (absent)` : name;
			}), rows.length <= 6);
			confirm.disabled = !rows.length;
			confirm.setText(`Keep as is (${rows.length})`);
		};
		render();
		confirm.addEventListener("click", () => {
			confirm.disabled = true;
			confirm.setText("Checking files…");
			const checkbox = this.contentEl.querySelector<HTMLInputElement>(".diff-keep-extra input");
			if (checkbox) checkbox.disabled = true;
			const expected = eligible.filter(group => include || !group.extra.length).flatMap(group => group.reviews).length;
			void applyKeep({...this.host, active: () => !this.closed && this.host.active()}, this.groups, include).then(closed => {
				if (this.closed) return;
				this.close();
				// A success notice can cover the toolbar during rapid folder review.
				if (closed < expected) {
					new Notice(`Closed ${closed} of ${expected} reviews. Changed, busy or unreadable groups stayed open.`);
				} else if (!this.host.reviews.size) {
					new Notice("No pending reviews.");
				}
			}).catch(() => {
				this.close();
				new Notice("Could not complete the review update. Check the remaining reviews.");
			});
		});
	}

	onClose(): void {
		this.closed = true;
		this.contentEl.empty();
	}
}
