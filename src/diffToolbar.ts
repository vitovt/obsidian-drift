import {moreButton} from "./compactReview";
import {bulkHints, compareLabel, count} from "./reviewActions";
import {keepHintFor, keepManyLabel} from "./keepModal";
import type {KeepPlan} from "./keepAsIs";
import type {BulkFiles} from "./reviewFilter";
import {addTooltip} from "./tooltip";
import {namedButton} from "./viewModes";
import {Component, setIcon, setTooltip} from "obsidian";

export function iconButton(parent: HTMLElement, icon: string, label: string): HTMLButtonElement {
	const button = parent.createEl("button", {cls: "clickable-icon", attr: {"aria-label": label}});
	setIcon(button, icon);
	setTooltip(button, label);
	return button;
}

/** One button: it selects all files, or it clears the selection if any file is selected. */
function updateSelectionButton(button: HTMLButtonElement, selected: number, total: number): void {
	const label = selected ? "Select none" : "Select all";
	button.disabled = !selected && total === 0;
	button.setAttribute("aria-label", label);
	button.toggleClass("is-active", selected > 0);
	button.setAttribute("aria-pressed", !selected ? "false" : selected < total ? "mixed" : "true");
	setIcon(button, selected ? "list-x" : "list-checks");
	setTooltip(button, label);
}

/** The second row: files, changes, Display, actions. The files have the same width in One by one and All together, so
 * the buttons for changes and Display are at the same place. In a narrow tab, the select button and the actions
 * go to a line of their own together. */
export class ToolRow {
	/** Show or hide many, and move between files. */
	readonly files: HTMLElement;
	/** Move between changes. */
	readonly changes: HTMLElement;
	/** Actions for many files. */
	readonly actions: HTMLElement;
	/** The place of the "File 1 of 7" buttons. */
	readonly position: HTMLElement;
	readonly selection?: HTMLButtonElement;

	/** The list has no comparisons, so it does not have the group for changes. */
	constructor(container: HTMLElement, select?: () => void, display?: (button: HTMLElement) => void) {
		const row = container.createDiv({cls: `diff-view-toolbar${display ? "" : " is-list"}`});
		if (select) {
			this.selection = iconButton(row, "list-checks", "Select all");
			this.selection.addClass("diff-view-toggle-selection");
			this.selection.addEventListener("click", select);
		}
		this.files = row.createDiv({cls: "drift-tools drift-tools-files"});
		this.position = this.files.createDiv({cls: "drift-tools-position"});
		this.changes = row.createDiv({cls: "drift-tools drift-tools-changes"});
		const settings = display && row.createDiv({cls: "drift-tools drift-tools-display"});
		this.actions = row.createDiv({cls: "drift-tools drift-tools-actions"});
		if (!settings) return;
		const button = namedButton(settings, "settings-2", "Display", "drift-display");
		button.setAttribute("aria-haspopup", "menu");
		addTooltip(button, "Display", "How to show the comparisons");
		button.addEventListener("click", () => display(button));
	}
}

interface BulkActions {
	/** "Open all folders" or "Show all comparisons". */
	open: string;
	close: string;
	fold(open: boolean, button: HTMLElement): void;
	select(): void;
	keep(files: BulkFiles): void;
	compare(paths: string[]): void;
	menu(button: HTMLElement, paths: string[]): void;
	display?(button: HTMLElement): void;
}

/** The second row for many files. It is the same in List and in All together. */
export class DiffToolbar extends Component {
	readonly row: ToolRow;
	private summary: HTMLElement;
	private open: HTMLButtonElement;
	private close: HTMLButtonElement;
	private keep: HTMLButtonElement;
	private questions: HTMLButtonElement;
	private questionText: HTMLElement;
	private more: HTMLButtonElement;
	private current?: BulkFiles;

	constructor(container: HTMLElement, actions: BulkActions) {
		super();
		const row = this.row = new ToolRow(container, () => actions.select(), actions.display && (button => actions.display!(button)));
		this.open = iconButton(row.files, "unfold-vertical", actions.open);
		this.open.addEventListener("click", () => actions.fold(true, this.open));
		this.close = iconButton(row.files, "fold-vertical", actions.close);
		this.close.addEventListener("click", () => actions.fold(false, this.close));
		// In All together the first group has no room, because its width is the same as in One by one.
		this.summary = (actions.display ? row.actions : row.files).createSpan({cls: "drift-summary", attr: {"aria-live": "polite"}});
		this.questions = namedButton(row.actions, "circle-help", "", "drift-review-remaining");
		this.questionText = this.questions.querySelector<HTMLElement>(".drift-name-text")!;
		this.questions.addEventListener("click", () => { if (this.current) actions.compare(this.current.questions); });
		this.keep = row.actions.createEl("button", {cls: "diff-view-btn mod-cta drift-keep-ready"});
		this.keep.addEventListener("click", () => { if (this.current) actions.keep(this.current); });
		this.more = moreButton(row.actions, "More actions", button => actions.menu(button, this.current?.paths ?? []), "drift-bulk-more");
	}

	/** `shown` is the number of files that the filter shows. */
	update(files: BulkFiles, plan: KeepPlan, shown: number, fold?: {open: boolean; close: boolean; all: number}): void {
		this.current = files;
		const {selected, hidden} = files;
		updateSelectionButton(this.row.selection!, selected + hidden, shown);
		if (fold) { this.open.disabled = !fold.open; this.close.disabled = !fold.close; }
		// All together shows the number of files beside the arrows.
		const summary = [fold && (shown === fold.all ? count(shown) : `${shown} of ${count(fold.all)} shown`),
			selected && `${selected} selected`,
			hidden && `${hidden}${selected ? " more" : ""} selected but hidden`].filter(Boolean).join(" · ");
		this.summary.setText(summary);
		addTooltip(this.summary, summary);
		const label = files.blocked ? undefined : keepManyLabel(plan, files.scope);
		this.keep.toggle(!!label);
		this.keep.setText(label ?? "");
		this.keep.title = keepHintFor(label ?? "");
		const compare = compareLabel(files.questions.length);
		this.questions.toggle(!files.blocked && files.questions.length > 0);
		this.questionText.setText(compare);
		this.questions.dataset.count = String(files.questions.length);
		addTooltip(this.questions, compare, bulkHints.compare);
		this.more.disabled = files.blocked || !files.paths.length;
		this.more.title = files.blocked ? bulkHints.hidden : "";
	}
}
