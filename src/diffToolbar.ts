import {moreButton} from "./compactReview";
import {bulkHints, keepLabel, reviewOthersLabel} from "./reviewActions";
import {Component, setIcon, setTooltip} from "obsidian";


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
	private keepButton?: HTMLButtonElement;
	readonly summary: HTMLElement;
	private counts: HTMLElement;
	private selectionButton: HTMLButtonElement;
	private renameActions?: HTMLElement;
	private renameButton?: HTMLButtonElement;
	private separateButton?: HTMLButtonElement;
	constructor(container: HTMLElement, multiple: boolean, expand: (value: boolean, button: HTMLElement) => void,
		reviewOthers: () => void, keepReady: () => void, openMenu: (button: HTMLElement) => void, toggleSelection: () => void,
		batch: {confirm: () => void; separate: () => void} | undefined, selectFolder: () => void) {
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
		if (multiple) {
			this.keepButton = actions.createEl("button", {cls: "diff-view-btn mod-cta drift-keep-ready"});
			this.keepButton.title = bulkHints.keep;
			this.registerDomEvent(this.keepButton, "click", keepReady);
		}
		this.remaining = actions.createEl("button", {cls: "diff-view-btn drift-review-remaining"});
		this.remaining.title = bulkHints.review;
		this.registerDomEvent(this.remaining, "click", reviewOthers);
		moreButton(actions, "More bulk actions", openMenu, "drift-bulk-more");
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
	setCounts(counts: {keep: number; unchanged?: number; drafts: number; unresolved: number; unavailable: number}, selected = 0, total = 0): void {
		const count = selected || total;
		const others = count - counts.keep;
		this.remaining.toggle(others > 0);
		this.remaining.setText(reviewOthersLabel(others, counts.keep));
		updateSelectionButton(this.selectionButton, selected, total);
		this.keepButton?.setText(keepLabel(selected ? "selected" : "all", count, counts.keep));
		this.keepButton?.toggle(counts.keep > 0);
		this.counts.setText([`${total} pending`, selected && `${selected} selected`, counts.unchanged && `${counts.unchanged} unchanged`,
			counts.drafts && `${counts.drafts} draft${counts.drafts === 1 ? "" : "s"}`, counts.unresolved && `${counts.unresolved} awaiting rename decisions`,
			counts.unavailable && `${counts.unavailable} unavailable`].filter(Boolean).join(" · "));
	}
	setRenameCount(count: number): void {
		this.renameActions?.toggle(count > 0);
		this.renameButton?.setText(`Confirm selected renames… (${count})`);
		this.separateButton?.setText(`Treat selected as separate… (${count})`);
	}
}
