import {App, Modal, Notice, Setting} from "obsidian";
import type {PendingDiff} from "./DiffView";

/** Restore an alternative without losing the draft it replaces. */
export function restoreSavedDraft(review: PendingDiff, content: string): void {
	if (review.draftContent === content) return;
	if (!review.savedDrafts?.some(draft => draft.content === review.draftContent)) {
		(review.savedDrafts ??= []).push({label: "My edit before I used a saved edit", content: review.draftContent});
	}
	review.editorState = undefined;
	review.onDraftChange(content);
}

export class SavedDraftModal extends Modal {
	constructor(app: App, private review: PendingDiff, private restore: (content: string) => boolean) { super(app); }
	onOpen(): void {
		this.titleEl.setText("My saved edits");
		this.contentEl.createEl("p", {text: "Drift saves these edits while the file is in the list. Using one does not change the file."});
		for (const draft of this.review.savedDrafts ?? []) {
			this.contentEl.createEl("p", {text: draft.label});
			const area = this.contentEl.createEl("textarea", {cls: "diff-rename-draft", attr: {"aria-label": draft.label}});
			area.value = draft.content; area.readOnly = true;
			new Setting(this.contentEl).addButton(button => button.setButtonText("Use this edit").onClick(() => {
				if (this.restore(draft.content)) this.close();
				else new Notice("The file changed while this window was open. Compare again.");
			}));
		}
	}
	onClose(): void { this.contentEl.empty(); }
}
