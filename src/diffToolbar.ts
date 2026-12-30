import {moreButton} from "./compactReview";
import {bulkHints, compareLabel, count} from "./reviewActions";
import {keepHintFor} from "./keepModal";
import {Component, setIcon, setTooltip} from "obsidian";


export type DiffDisplaySetting = "wordWrap" | "wordLevelHighlighting";

export function iconButton(parent: HTMLElement, icon: string, label: string): HTMLButtonElement {
	const button = parent.createEl("button", {cls: "clickable-icon", attr: {"aria-label": label}});
	setIcon(button, icon);
	setTooltip(button, label);
	return button;
}

/** One button: it selects all files, or it clears the selection if any file is selected. */
export function updateSelectionButton(button: HTMLButtonElement, selected: number, total: number): void {
	const label = selected ? "Select none" : "Select all";
	button.disabled = !selected && total === 0;
	button.setAttribute("aria-label", label);
	button.setAttribute("aria-pressed", !selected ? "false" : selected < total ? "mixed" : "true");
	setIcon(button, selected ? "list-x" : "list-checks");
	setTooltip(button, label);
}

export class DiffToolbar extends Component {
	private remaining: HTMLButtonElement;
	private keepButton?: HTMLButtonElement;
	readonly summary: HTMLElement;
	private counts: HTMLElement;
	private selectionButton: HTMLButtonElement;
	constructor(container: HTMLElement, multiple: boolean, expand: (value: boolean, button: HTMLElement) => void,
		reviewOthers: () => void, keepReady: () => void, openMenu: (button: HTMLElement) => void, toggleSelection: () => void,
		selectFolder: () => void) {
		super();
		const toolbar = container.createDiv({cls: "diff-view-toolbar"});
		const navigation = toolbar.createDiv({cls: "diff-view-toolbar-navigation"});
		for (const [icon, label, expanded] of [
			["unfold-vertical", "Show all comparisons", true],
			["fold-vertical", "Hide all comparisons", false],
		] as const) {
			const button = iconButton(navigation, icon, label);
			this.registerDomEvent(button, "click", () => expand(expanded, button));
		}
		this.selectionButton = iconButton(navigation, "list-checks", "Select all");
		this.selectionButton.addClass("diff-view-toggle-selection");
		updateSelectionButton(this.selectionButton, 0, 0);
		this.registerDomEvent(this.selectionButton, "click", toggleSelection);
		const folder = iconButton(navigation, "folder-search", "Select a folder");
		folder.addClass("diff-select-folder");
		this.registerDomEvent(folder, "click", selectFolder);
		const actions = toolbar.createDiv({cls: "diff-view-toolbar-actions"});
		if (multiple) {
			this.keepButton = actions.createEl("button", {cls: "diff-view-btn mod-cta drift-keep-ready"});
			this.registerDomEvent(this.keepButton, "click", keepReady);
		}
		this.remaining = actions.createEl("button", {cls: "diff-view-btn drift-review-remaining"});
		this.remaining.title = bulkHints.compare;
		this.registerDomEvent(this.remaining, "click", reviewOthers);
		moreButton(actions, "More actions", openMenu, "drift-bulk-more");
		this.summary = toolbar.createDiv({cls: "drift-review-summary"});
		this.counts = this.summary.createDiv({cls: "diff-view-bulk-counts", attr: {"aria-live": "polite"}});
	}
	setCounts(keep: string | undefined, others: number, selected: number, total: number): void {
		this.remaining.toggle(others > 0);
		this.remaining.setText(compareLabel(others));
		updateSelectionButton(this.selectionButton, selected, total);
		if (this.keepButton) {
			this.keepButton.toggle(!!keep);
			this.keepButton.setText(keep ?? "");
			this.keepButton.title = keepHintFor(keep ?? "");
		}
		this.counts.setText(count(total) + (selected ? ` · ${selected} selected` : ""));
	}
}
