import {keepLabel} from "./reviewActions";
import {Component, Menu, setIcon, setTooltip} from "obsidian";


export type DiffDisplaySetting = "wordWrap" | "wordLevelHighlighting";

export function iconButton(parent: HTMLElement, icon: string, label: string): HTMLButtonElement {
	const button = parent.createEl("button", {cls: "clickable-icon", attr: {"aria-label": label}});
	setIcon(button, icon);
	setTooltip(button, label);
	return button;
}

/** One button selects everything or, when everything is selected, clears it. */
export function updateSelectionButton(button: HTMLButtonElement, selected: number, total: number,
	select = "Select all files", clear = "Clear selection"): void {
	const all = total > 0 && selected === total;
	button.disabled = total === 0;
	button.setAttribute("aria-label", all ? clear : select);
	button.setAttribute("aria-pressed", all ? "true" : selected ? "mixed" : "false");
	setIcon(button, all ? "list-x" : "list-checks");
	setTooltip(button, all ? clear : select);
}

export class DiffToolbar extends Component {
	private remaining: HTMLButtonElement;
	private closeButton: HTMLButtonElement;
	private keepAsIs: HTMLButtonElement;
	private keepButton?: HTMLButtonElement;
	private restoreCount = 0;
	private selected = false;
	readonly summary: HTMLElement;
	private counts: HTMLElement;
	private canExport = false;
	private selectionButton: HTMLButtonElement;
	private renameActions?: HTMLElement;
	private renameButton?: HTMLButtonElement;
	private separateButton?: HTMLButtonElement;
	constructor(container: HTMLElement, multiple: boolean, expand: (value: boolean, button: HTMLElement) => void,
		reviewRemaining: () => void, closeUnchanged: () => void, accept: () => void, reject: () => void, exportDiff: () => void, toggleSelection: () => void,
		batch: {confirm: () => void; separate: () => void} | undefined,
		selectFolder: () => void, keepAsIs: () => void) {
		super();
		const toolbar = container.createDiv({cls: "diff-view-toolbar"});
		const navigation = toolbar.createDiv({cls: "diff-view-toolbar-navigation"});
		for (const [icon, label, expanded] of [
			["unfold-vertical", "Expand all files", true],
			["fold-vertical", "Collapse all files", false],
		] as const) {
			const button = iconButton(navigation, icon, label);
			this.registerDomEvent(button, "click", () => expand(expanded, button));
		}
		this.selectionButton = iconButton(navigation, "list-checks", "Select all files");
		this.selectionButton.addClass("diff-view-toggle-selection");
		updateSelectionButton(this.selectionButton, 0, 0);
		this.registerDomEvent(this.selectionButton, "click", toggleSelection);
		const folder = iconButton(navigation, "folder-search", "Select folder");
		folder.addClass("diff-select-folder");
		this.registerDomEvent(folder, "click", selectFolder);
		const actions = toolbar.createDiv({cls: "diff-view-toolbar-actions"});
		this.closeButton = actions.createEl("button", {cls: "diff-view-btn drift-close-unchanged"});
		this.closeButton.title = "Close reviews that match the saved original.";
		this.registerDomEvent(this.closeButton, "click", closeUnchanged);
		if (multiple) {
			const acceptButton = actions.createEl("button", {cls: "diff-view-btn diff-view-btn-accept", text: "Keep all current"});
			this.keepButton = acceptButton;
			setTooltip(acceptButton, "Acknowledge current contents, renames, and deletions without writing files. Drafts, missing files, conflicts, and unresolved rename candidates remain open.");
			this.registerDomEvent(acceptButton, "click", accept);
		}
		this.remaining = actions.createEl("button", {cls: "diff-view-btn drift-review-remaining"});
		this.remaining.title = "Review files that need individual decisions.";
		this.registerDomEvent(this.remaining, "click", reviewRemaining);
		this.keepAsIs = actions.createEl("button", {cls: "diff-view-btn diff-keep-as-is"});
		setTooltip(this.keepAsIs, "Close reviews including unresolved renames. Check the scope first. Drafts and conflicts stay open.");
		this.registerDomEvent(this.keepAsIs, "click", keepAsIs);
		const more = actions.createEl("button", {cls: "diff-view-btn", attr: {"aria-label": "More bulk actions"}});
		more.title = "Show restore and export options for this selection.";
		setIcon(more, "ellipsis");
		this.registerDomEvent(more, "click", () => {
			const menu = new Menu();
			menu.addItem(item => item.setTitle("Export diff").setIcon("download").setDisabled(!this.canExport).onClick(exportDiff));
			if (multiple && this.restoreCount) menu.addItem(item => item
				.setTitle(`Restore ${this.selected ? "selected" : "all originals"} (${this.restoreCount})…`).setIcon("undo").onClick(reject));
			const rect = more.getBoundingClientRect();
			menu.showAtPosition({x: rect.left, y: rect.bottom});
		});
		if (batch) {
			this.renameActions = toolbar.createDiv({cls: "diff-view-toolbar-renames"});
			this.renameButton = this.renameActions.createEl("button", {text: "Confirm selected renames…", cls: "diff-view-batch-renames"});
			this.renameButton.title = "Preview suggested links before confirming them. Content changes stay open.";
			this.separateButton = this.renameActions.createEl("button", {text: "Treat selected as separate…", cls: "diff-view-batch-separate"});
			this.separateButton.title = "Dismiss suggested links and review each file independently.";
			this.registerDomEvent(this.renameButton, "click", batch.confirm);
			this.registerDomEvent(this.separateButton, "click", batch.separate);
			this.setRenameCount(0);
		}
		this.summary = toolbar.createDiv({cls: "drift-review-summary"});
		this.counts = this.summary.createDiv({cls: "diff-view-bulk-counts", attr: {"aria-live": "polite"}});
		this.counts.title = "Linked reviews are excluded from bulk keep, restore and export. Preview linked groups together before closing them.";
	}
	setCounts(counts: {keep: number; restore: number; unchanged?: number; drafts: number; unresolved: number; unavailable: number}, selected = 0, total = 0): void {
		this.closeButton.toggle(!!counts.unchanged);
		this.closeButton.setText(`Close ${counts.unchanged ?? 0} unchanged`);
		const scope = selected ? "selected" : "all";
		const count = selected || total;
		this.remaining.toggle(count > counts.keep);
		this.remaining.setText(`Review ${count - counts.keep} remaining`);
		this.keepAsIs.setText(`Keep ${scope} as is (${count})…`);
		updateSelectionButton(this.selectionButton, selected, total);
		if (this.keepButton) { this.keepButton.setText(keepLabel(scope, count, counts.keep)); this.keepButton.toggle(counts.keep > (counts.unchanged ?? 0)); this.keepButton.disabled = counts.keep === 0; }
		this.restoreCount = counts.restore;
		this.selected = !!selected;
		this.counts.setText([`${total} pending`, selected && `${selected} selected`, counts.unchanged && `${counts.unchanged} unchanged`,
			counts.drafts && `${counts.drafts} draft${counts.drafts === 1 ? "" : "s"}`, counts.unresolved && `${counts.unresolved} awaiting rename decisions`,
			counts.unavailable && `${counts.unavailable} unavailable`].filter(Boolean).join(" · "));
	}
	setRenameCount(count: number): void {
		this.renameActions?.toggle(count > 0);
		this.renameButton?.setText(`Confirm selected renames… (${count})`);
		this.separateButton?.setText(`Treat selected as separate… (${count})`);
	}

	setExportEnabled(enabled: boolean): void { this.canExport = enabled; }
}
