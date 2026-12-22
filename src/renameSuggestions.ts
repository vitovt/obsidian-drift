import {Notice} from "obsidian";
import type {PendingDiff} from "./DiffView";
import {candidateLabel} from "./renameSimilarity";
import {renamePaths} from "./renamePaths";

/** Update association controls independently of the editable comparison. */
export function renderRenameSuggestions(container: HTMLElement, diff: PendingDiff, tracking: boolean): void {
	container.empty();
	container.removeAttribute("title");
	if (diff.savedDrafts?.length && diff.onSavedDrafts) {
		const saved = container.createEl("button", {text: `Saved drafts… (${diff.savedDrafts.length})`});
		saved.title = "Recover versions preserved by undoing an association. Available until this review is resolved.";
		saved.addEventListener("click", () => diff.onSavedDrafts?.());
	}
	if (diff.renameUndo && diff.onUndoRename) {
		const undo = container.createEl("button", {text: "Undo association"});
		undo.title = "Reopen the rename decision without moving files. Available until this review is resolved, including after restart.";
		undo.addEventListener("click", () => { void diff.onUndoRename?.().catch(error => {
			new Notice(error instanceof Error ? error.message : "Could not undo association.");
		}); });
	} else if (diff.originalPath) {
		const undo = container.createEl("button", {text: "Undo association"});
		undo.disabled = true;
		const reason = "Undo unavailable: this older rename has no saved association history.";
		undo.title = reason;
		container.title = reason;
	}
	if (diff.missing || diff.deleted) {
		const candidates = diff.renameCandidates ?? [];
		const best = candidates[0];
		if (best) {
			renamePaths(container, diff.path ?? "Missing file", best.path);
			const summary = container.createDiv({cls: "diff-rename-match-summary"});
			summary.createSpan({text: "Possible rename · "});
			const level = best.score === 1 ? "identical" : best.score >= 0.97 ? "similar" : "different";
			summary.createSpan({
				cls: `diff-rename-match-score is-${level}`,
				text: candidateLabel(best.score),
			});
			summary.createSpan({text: "; possible match."});
			if (candidates.length > 1) container.createDiv({text: `${candidates.length - 1} other possible matches available.`});
		} else if (diff.renameDecisionPending) {
			container.createDiv({text: "Association undone. Select a renamed file or treat these as separate files to enable deletion actions."});
		} else if (tracking && !diff.renameDismissed) {
			container.createDiv({text: "No automatic match yet. Large, empty, short, or older files may need manual selection."});
		}
		const choose = container.createEl("button", {text: best ? "Review match…" : "Link to existing file…"});
		choose.title = "Compare possible destinations or select another file.";
		choose.addEventListener("click", () => diff.onFindRename?.());
		if (best) {
			const confirm = container.createEl("button", {text: "Confirm rename"});
			confirm.disabled = !diff.onConfirmRename;
			confirm.title = `Associate with ${best.path}. Opens a preview if the match needs checking. No files are moved or changed.`;
			confirm.addEventListener("click", () => {
				confirm.disabled = true;
				void diff.onConfirmRename?.(best.path).catch(error => {
					new Notice(error instanceof Error ? error.message : "Could not confirm rename.");
				}).finally(() => { confirm.disabled = false; });
			});
		}
		if (best || diff.renameDecisionPending) {
			const separate = container.createEl("button", {text: "Treat as separate files"});
			separate.title = "Dismiss this suggestion and keep files on disk unchanged.";
			separate.addEventListener("click", () => diff.onKeepSeparate?.());
		} else if (diff.renameDismissed || diff.renameExcluded?.length) {
			const resume = container.createEl("button", {text: "Look for matches again"});
			resume.title = "Search again for possible destinations.";
			resume.addEventListener("click", () => diff.onResumeMatching?.());
		}
	} else if (diff.renameSources?.length) {
		container.createDiv({text: "This file is a possible rename destination. Review a link or continue with this file separately."});
		for (const source of diff.renameSources) {
			const row = container.createDiv({text: source});
			const review = row.createEl("button", {text: "Review link…"});
			review.title = "Preview this suggested destination before linking it.";
			review.addEventListener("click", () => diff.onReviewRenameSource?.(source));
			const separate = row.createEl("button", {text: "Treat this pair as separate"});
			separate.title = "Dismiss this suggestion and keep files on disk unchanged.";
			separate.addEventListener("click", () => diff.onSeparateRenamePair?.(source));
		}
		const independent = container.createEl("button", {text: "Review this file separately"});
		independent.title = "Reject the suggested links to this file. Both originals and drafts are kept; no file changes are accepted.";
		independent.addEventListener("click", () => diff.onSeparateRenameTarget?.());
	}
}
