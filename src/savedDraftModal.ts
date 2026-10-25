import {App, Modal, Notice, Setting} from "obsidian";
import type {PendingDiff} from "./DiffView";

/** Restore an alternative without losing the draft it replaces. */
export function restoreSavedDraft(review: PendingDiff, content: string): void {
	if (review.draftContent === content) return;
	if (!review.savedDrafts?.some(draft => draft.content === review.draftContent)) {
		(review.savedDrafts ??= []).push({label: "Result before restoring a saved draft", content: review.draftContent});
	}
	review.editorState = undefined;
	review.onDraftChange(content);
}

export class SavedDraftModal extends Modal {
	constructor(app: App, private review: PendingDiff, private restore: (content: string) => boolean) { super(app); }
	onOpen(): void {
		this.titleEl.setText("Saved drafts");
		this.contentEl.createEl("p", {text: "These versions are retained until this review is resolved. Restoring a draft changes only the result; it does not write the file."});
		for (const draft of this.review.savedDrafts ?? []) {
			this.contentEl.createEl("p", {text: draft.label});
			const area = this.contentEl.createEl("textarea", {cls: "diff-rename-draft", attr: {"aria-label": draft.label}});
			area.value = draft.content; area.readOnly = true;
			new Setting(this.contentEl).addButton(button => button.setButtonText("Restore this draft").onClick(() => {
				if (this.restore(draft.content)) this.close();
				else new Notice("The review changed. Reopen the saved drafts before restoring.");
			}));
		}
	}
	onClose(): void { this.contentEl.empty(); }
}
