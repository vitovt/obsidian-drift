import {Component, setIcon, setTooltip} from "obsidian";
import {redo, redoDepth, undo, undoDepth} from "@codemirror/commands";
import type {EditorView} from "@codemirror/view";

export const editableVersion = "New version (you can edit)";

/** Labels and draft actions, kept outside the scrolling editor content. */
export class ReviewControls extends Component {
	/** A message about the file, then the titles of the two columns. */
	readonly head: HTMLElement;
	private resultLabel: HTMLElement;
	private undoButton: HTMLButtonElement;
	private redoButton: HTMLButtonElement;
	private status: HTMLElement;
	private statusRow: HTMLElement;
	private missingLabel: HTMLElement;

	constructor(container: HTMLElement, private getEditor: () => EditorView | undefined) {
		super();
		this.head = container.createDiv();
		this.register(() => this.head.remove());
		this.statusRow = this.head.createDiv({cls: "diff-view-review-status"});
		this.status = this.statusRow.createSpan({attr: {"aria-live": "polite"}});
		const labels = this.head.createDiv({cls: "diff-view-review-labels"});
		const original = labels.createDiv({cls: "diff-view-original-label"});
		original.createSpan({text: "Old version"});
		this.missingLabel = original.createSpan({cls: "diff-view-file-missing"});
		const result = labels.createDiv({cls: "diff-view-result-label"});
		this.resultLabel = result.createSpan({text: editableVersion});

		const actions = result.createDiv({cls: "diff-view-history-actions"});
		this.undoButton = actions.createEl("button", {cls: "clickable-icon", attr: {"aria-label": "Undo"}});
		this.redoButton = actions.createEl("button", {cls: "clickable-icon", attr: {"aria-label": "Redo"}});
		setIcon(this.undoButton, "undo-2");
		setIcon(this.redoButton, "redo-2");
		setTooltip(this.undoButton, "Undo");
		setTooltip(this.redoButton, "Redo");
		for (const [button, command] of [[this.undoButton, undo], [this.redoButton, redo]] as const) {
			this.registerDomEvent(button, "click", () => {
				const editor = this.getEditor();
				if (!editor) return;
				command(editor);
				editor.focus();
			});
		}
	}

	update(conflicted: boolean, missing = false, deleted = false): void {
		this.missingLabel.toggle(missing);
		this.missingLabel.setText(deleted ? "Deleted" : "Deleted?");
		setTooltip(this.missingLabel, deleted ? "" : "Drift did not see what happened to this file.");
		this.resultLabel.setText(deleted && !this.getEditor()?.state.doc.length ? "Deleted" : editableVersion);
		const editor = this.getEditor();
		this.undoButton.disabled = !editor || undoDepth(editor.state) === 0;
		this.redoButton.disabled = !editor || redoDepth(editor.state) === 0;
		this.statusRow.toggle(missing || conflicted);
		this.status.setText(missing
			? "Keep the file deleted, or restore it."
			: conflicted
			? "The file changed again. Compare it with your edit before you save."
			: "");
	}
}
