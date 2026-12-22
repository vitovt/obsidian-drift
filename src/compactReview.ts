import {Menu, setIcon} from "obsidian";
import type {PendingDiff} from "./DiffView";
import {hasDraft, noContentChanges, unresolvedRename} from "./reviewDraft";
import {readyToKeep, reviewLabels} from "./reviewActions";

export function needsReview(diff: PendingDiff): boolean {
	return !readyToKeep(diff) || !!diff.deleted || !!diff.originalPath || !!diff.renameUndo;
}

function status(diff: PendingDiff): [string, string] {
	if (diff.conflicted) return ["alert-triangle", "Conflict"];
	if (unresolvedRename(diff)) {
		const match = diff.renameCandidates?.[0];
		return ["git-compare", match ? `Rename? ${Math.floor(match.score * 100)}%` : "Linked"];
	}
	if (hasDraft(diff)) return ["pencil", "Draft"];
	if (diff.deleted) return ["file-minus", "Deleted"];
	if (diff.missing) return ["file-question", "Missing"];
	if (diff.originalPath) return ["corner-up-right", "Renamed"];
	if (diff.created) return ["file-plus", "New"];
	if (noContentChanges(diff)) return ["check", ""];
	return ["file-pen", "Modified"];
}

export function compactReview(left: HTMLElement, actions: HTMLElement, path: string, diff: PendingDiff,
	summary: (parent: HTMLElement) => void, expand: () => void, keepFolder: HTMLButtonElement,
	open: HTMLButtonElement, restore: HTMLButtonElement): () => void {
	const title = left.createDiv({cls: "drift-compact-title", attr: {title: path}});
	const icon = title.createSpan();
	const name = title.createDiv({cls: "drift-compact-name"});
	const slash = path.lastIndexOf("/");
	name.createEl("strong", {text: path.slice(slash + 1)});
	if (slash >= 0) name.createEl("small", {text: path.slice(0, slash)});
	const info = title.createDiv({cls: "drift-compact-info"});
	const more = actions.createEl("button", {cls: "diff-view-btn drift-more", attr: {"aria-label": `More actions for ${path}`, "aria-haspopup": "menu"}});
	setIcon(more, "ellipsis");
	more.addEventListener("click", () => {
		const menu = new Menu();
		const item = (label: string, glyph: string, run: () => void, disabled = false) => {
			menu.addItem(entry => entry.setTitle(label).setIcon(glyph).setDisabled(disabled).onClick(() => {
				if (more.isConnected) run();
			}));
		};
		item("Open file in new tab", "external-link", () => open.click(), open.disabled);
		item(keepFolder.getAttribute("aria-label") ?? "Keep folder…", "folder-check", () => keepFolder.click());
		if (unresolvedRename(diff)) {
			item("Review rename decisions", "git-compare", expand);
			if (diff.onKeepGroup) item("Keep linked reviews as is…", "check", () => diff.onKeepGroup?.());
		} else if (!noContentChanges(diff)) {
			item(reviewLabels(diff).restore + "…", diff.created ? "trash" : "undo", () => restore.click(), restore.disabled);
		}
		item("Expand comparison", "unfold-vertical", expand);
		const rect = more.getBoundingClientRect();
		menu.showAtPosition({x: rect.left, y: rect.bottom});
	});
	return () => {
		const [glyph, label] = status(diff);
		setIcon(icon, glyph);
		info.empty();
		if (label === "Modified") summary(info);
		if (!info.childElementCount) info.setText(label);
	};
}
