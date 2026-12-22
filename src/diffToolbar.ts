import {keepLabel} from "./reviewActions";
import {Component, setIcon, setTooltip} from "obsidian";
import type {ExternalDiffSettings} from "./settings";

export type DiffDisplaySetting = "wordWrap" | "wordLevelHighlighting";
type DisplaySettings = Pick<ExternalDiffSettings, DiffDisplaySetting>;

export class DiffToolbar extends Component {
	private remaining: HTMLButtonElement;
	private closeButton: HTMLButtonElement;
	private keepAsIs: HTMLButtonElement;
	private keepButton?: HTMLButtonElement;
	private restoreButton?: HTMLButtonElement;
	readonly summary: HTMLElement;
	private counts: HTMLElement;
	private exportButton: HTMLButtonElement;
	private selectionButton: HTMLButtonElement;
	private renameActions?: HTMLElement;
	private renameButton?: HTMLButtonElement;
	private separateButton?: HTMLButtonElement;
	private displayButtons = new Map<DiffDisplaySetting, HTMLButtonElement>();
	constructor(container: HTMLElement, multiple: boolean, expand: (value: boolean) => void,
		reviewRemaining: () => void, closeUnchanged: () => void, accept: () => void, reject: () => void, exportDiff: () => void, toggleSelection: () => void,
		display: {settings: DisplaySettings; toggle: (key: DiffDisplaySetting) => void}, batch: {confirm: () => void; separate: () => void} | undefined,
		selectFolder: () => void, keepAsIs: () => void) {
		super();
		const toolbar = container.createDiv({cls: "diff-view-toolbar"});
		const navigation = toolbar.createDiv({cls: "diff-view-toolbar-navigation"});
		for (const [icon, label, expanded] of [
			["unfold-vertical", "Expand all files", true],
			["fold-vertical", "Collapse all files", false],
		] as const) {
			const button = navigation.createEl("button", {cls: "clickable-icon", attr: {"aria-label": label}});
			setIcon(button, icon);
			setTooltip(button, label);
			this.registerDomEvent(button, "click", () => expand(expanded));
		}
		this.selectionButton = navigation.createEl("button", {cls: "clickable-icon diff-view-toggle-selection", attr: {"aria-label": "Select all files", "aria-pressed": "false"}});
		setIcon(this.selectionButton, "list-checks");
		setTooltip(this.selectionButton, "Select all files");
		this.registerDomEvent(this.selectionButton, "click", toggleSelection);
		const folder = navigation.createEl("button", {cls: "clickable-icon diff-select-folder", attr: {"aria-label": "Select folder"}});
		setIcon(folder, "folder-search");
		setTooltip(folder, "Select folder");
		this.registerDomEvent(folder, "click", selectFolder);
		for (const [key, icon, label] of [
			["wordWrap", "wrap-text", "Word wrap"],
			["wordLevelHighlighting", "whole-word", "Word-level highlighting"],
		] as const) {
			const button = navigation.createEl("button", {cls: "clickable-icon", attr: {"aria-label": label}});
			setIcon(button, icon);
			setTooltip(button, label);
			this.displayButtons.set(key, button);
			this.registerDomEvent(button, "click", () => display.toggle(key));
		}
		this.setDisplaySettings(display.settings);
		const actions = toolbar.createDiv({cls: "diff-view-toolbar-actions"});
		this.closeButton = actions.createEl("button", {cls: "diff-view-btn drift-close-unchanged"});
		this.registerDomEvent(this.closeButton, "click", closeUnchanged);
		if (multiple) {
			const rejectButton = actions.createEl("button", {cls: "diff-view-btn diff-view-btn-reject", text: "Restore originals…"});
			const acceptButton = actions.createEl("button", {cls: "diff-view-btn diff-view-btn-accept", text: "Keep all current"});
			this.keepButton = acceptButton; this.restoreButton = rejectButton;
			setTooltip(rejectButton, "Restore original contents and paths, recover deleted files, and move new files to trash. Review the counts before confirming. Unresolved reviews are skipped.");
			setTooltip(acceptButton, "Acknowledge current contents, renames, and deletions without writing files. Drafts, missing files, conflicts, and unresolved rename candidates remain open.");
			this.registerDomEvent(acceptButton, "click", accept);
			this.registerDomEvent(rejectButton, "click", reject);
		}
		this.remaining = actions.createEl("button", {cls: "diff-view-btn drift-review-remaining"});
		this.registerDomEvent(this.remaining, "click", reviewRemaining);
		this.keepAsIs = actions.createEl("button", {cls: "diff-view-btn diff-keep-as-is"});
		setTooltip(this.keepAsIs, "Close reviews including unresolved renames. Check the scope first. Drafts and conflicts stay open.");
		this.registerDomEvent(this.keepAsIs, "click", keepAsIs);
		if (this.restoreButton) actions.appendChild(this.restoreButton);
		if (batch) {
			this.renameActions = toolbar.createDiv({cls: "diff-view-toolbar-renames"});
			this.renameButton = this.renameActions.createEl("button", {text: "Confirm selected renames…", cls: "diff-view-batch-renames"});
			this.separateButton = this.renameActions.createEl("button", {text: "Treat selected as separate…", cls: "diff-view-batch-separate"});
			this.registerDomEvent(this.renameButton, "click", batch.confirm);
			this.registerDomEvent(this.separateButton, "click", batch.separate);
			this.setRenameCount(0);
		}
		this.summary = toolbar.createDiv({cls: "drift-review-summary"});
		this.counts = this.summary.createDiv({cls: "diff-view-bulk-counts", attr: {"aria-live": "polite"}});
		this.exportButton = actions.createEl("button", {cls: "diff-view-btn", text: "Export diff"});
		this.registerDomEvent(this.exportButton, "click", exportDiff);
	}
	setDisplaySettings(settings: DisplaySettings): void {
		for (const [key, button] of this.displayButtons) button.setAttribute("aria-pressed", String(settings[key]));
	}
	setCounts(counts: {keep: number; restore: number; unchanged?: number; drafts: number; unresolved: number; unavailable: number}, selected = 0, total = 0): void {
		this.closeButton.toggle(!!counts.unchanged);
		this.closeButton.setText(`Close ${counts.unchanged ?? 0} unchanged`);
		const scope = selected ? "selected" : "all";
		const count = selected || total;
		this.remaining.toggle(count > counts.keep);
		this.remaining.setText(`Review ${count - counts.keep} remaining`);
		this.keepAsIs.setText(`Keep ${scope} as is (${count})…`);
		const allSelected = total > 0 && selected === total;
		this.selectionButton.disabled = total === 0;
		this.selectionButton.setAttribute("aria-label", allSelected ? "Clear selection" : "Select all files");
		this.selectionButton.setAttribute("aria-pressed", allSelected ? "true" : selected ? "mixed" : "false");
		setIcon(this.selectionButton, allSelected ? "list-x" : "list-checks");
		setTooltip(this.selectionButton, allSelected ? "Clear selection" : "Select all files");
		if (this.keepButton) { this.keepButton.setText(keepLabel(scope, count, counts.keep)); this.keepButton.toggle(!counts.unchanged || counts.unchanged !== counts.keep); this.keepButton.disabled = counts.keep === 0; }
		if (this.restoreButton) { this.restoreButton.setText(`Restore ${selected ? "selected" : "all originals"}… (${counts.restore})`); this.restoreButton.disabled = counts.restore === 0; }
		this.counts.setText([`${total} pending`, selected && `${selected} selected`, counts.unchanged && `${counts.unchanged} unchanged`,
			counts.drafts && `${counts.drafts} draft${counts.drafts === 1 ? "" : "s"}`, counts.unresolved && `${counts.unresolved} awaiting rename decisions`,
			counts.unavailable && `${counts.unavailable} unavailable`].filter(Boolean).join(" · "));
	}
	setRenameCount(count: number): void {
		this.renameActions?.toggle(count > 0);
		this.renameButton?.setText(`Confirm selected renames… (${count})`);
		this.separateButton?.setText(`Treat selected as separate… (${count})`);
	}

	setExportEnabled(enabled: boolean): void { this.exportButton.disabled = !enabled; }
}
