import {App, Modal, Notice, setTooltip} from "obsidian";
import {applyKeep, planKeep, type KeepGroup, type KeepHost} from "./keepAsIs";
import {unresolvedRename} from "./reviewDraft";

export type RequestKeep = (paths: string[], scope: string) => void;

function plural(count: number, noun = "review"): string {
	return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

function parent(path: string): string {
	return path.slice(0, path.lastIndexOf("/") + 1);
}

function section(container: HTMLElement, label: string, hint: string, lines: string[], note?: string): void {
	if (!lines.length) return;
	const details = container.createEl("details");
	details.open = true;
	const heading = details.createEl("summary", {text: label});
	setTooltip(heading, hint);
	if (note) details.createEl("p", {text: note});
	for (const text of lines) details.createDiv({text});
}

/** Show each possible rename as a pair instead of two unrelated paths. */
function describe(group: KeepGroup): string[] {
	const name = ({path, absent}: KeepGroup["files"][number]) => absent ? `${path} (deleted)` : path;
	const shown = new Set<string>();
	const lines: string[] = [];
	for (const row of group.reviews) {
		const targets = unresolvedRename(row.review) ? row.review.renameCandidates ?? [] : [];
		if (!targets.length) continue;
		shown.add(row.path);
		for (const target of targets) shown.add(target.path);
		lines.push(`${name(row)} → possibly ${targets.map(target => target.path).join(" or ")}`);
	}
	for (const row of group.reviews) {
		if (shown.has(row.path)) continue;
		lines.push(row.review.originalPath ? `${row.review.originalPath} → ${name(row)}` : name(row));
	}
	return lines;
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
		this.titleEl.setText(`Keep ${this.scopeLabel}?`);
		this.contentEl.createEl("p", {text: "Accept the files as they are now, close their reviews and discard the comparisons. No files are moved, changed or deleted."});
		const eligible = this.groups.filter(group => !group.blocked.length);
		const waiting = eligible.filter(group => group.extra.length);
		const blocked = this.groups.filter(group => group.blocked.length);
		const extra = waiting.flatMap(group => group.extra);
		const requested = new Set(this.groups.flatMap(group => group.reviews.map(row => row.path).filter(path => !group.extra.includes(path))));
		const folders = new Set([...requested].map(parent));
		const elsewhere = extra.every(path => !folders.has(parent(path))) ? "in other folders" : "that you did not include";
		const summary = this.contentEl.createDiv({cls: "diff-keep-summary", attr: {"aria-live": "polite"}});
		const list = this.contentEl.createDiv({cls: "diff-keep-list"});
		let include = false;
		if (extra.length) {
			const label = this.contentEl.createEl("label", {cls: "diff-keep-extra"});
			const checkbox = label.createEl("input", {type: "checkbox"});
			const text = label.createDiv();
			text.createDiv({text: `Also close ${plural(extra.length, "linked review")} ${elsewhere}`});
			text.createEl("small", {text: "Closes both sides of each possible rename without confirming that the file was renamed."});
			checkbox.addEventListener("change", () => { include = checkbox.checked; render(); });
		}
		const actions = this.contentEl.createDiv({cls: "diff-keep-actions"});
		const cancel = actions.createEl("button", {text: "Cancel"});
		cancel.title = "Leave these reviews open.";
		cancel.addEventListener("click", () => this.close());
		const confirm = actions.createEl("button", {cls: "mod-cta diff-keep-confirm"});
		const render = () => {
			const ready = eligible.filter(group => include || !group.extra.length);
			const rows = ready.flatMap(group => group.reviews);
			const total = requested.size + (include ? extra.length : 0);
			const reason = rows.length ? "" : waiting.length
				? " Select the option below to close both sides of each possible rename."
				: " Open these files in Review to decide on them one by one.";
			summary.setText(`${rows.length} of ${plural(total)} can close.${reason}`);
			list.empty();
			section(list, `Will close (${rows.length})`, "These files stay exactly as they are now. Only their reviews close.",
				ready.flatMap(describe));
			if (!include) {
				const alone = waiting.flatMap(group => group.reviews).length - extra.length;
				section(list, `Can’t close on ${alone === 1 ? "its" : "their"} own (${alone})`,
					"Closing only one side would leave the other review without the file that it may belong to.",
					waiting.flatMap(describe), `Possible renames linked to files ${elsewhere}. Both sides must close together.`);
			}
			section(list, `Need a separate decision (${blocked.flatMap(group => group.reviews).length})`,
				"Nothing here closes. Open the files in Review to save, restore or discard them.",
				blocked.flatMap(group => [...group.blocked, ...group.reviews
					.filter(row => !group.blocked.some(line => line.startsWith(`${row.path} — `)))
					.map(row => `${row.path} — Linked to a file that needs a decision`)]));
			section(list, "Possible new locations without a review", "Drift suggested these files as rename destinations. They have no review to close and stay unchanged.",
				ready.flatMap(group => group.files.filter(item => !item.review).map(item => item.path)));
			confirm.disabled = !rows.length;
			confirm.title = rows.length ? "Close the listed reviews without changing files on disk." : `Nothing can close yet.${reason}`;
			confirm.setText(`Close ${plural(rows.length)}`);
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
