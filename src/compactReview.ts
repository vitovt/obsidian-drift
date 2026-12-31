import {setIcon} from "obsidian";
import type {PendingDiff} from "./DiffView";
import {renderStatus} from "./reviewStatus";
import {addTooltip} from "./tooltip";

export function moreButton(parent: HTMLElement, label: string, open: (button: HTMLElement) => void, cls = "drift-more"): HTMLButtonElement {
	const more = parent.createEl("button", {cls: `diff-view-btn ${cls}`, attr: {"aria-label": label, "aria-haspopup": "menu"}});
	setIcon(more, "ellipsis");
	more.addEventListener("click", () => open(more));
	return more;
}

/** The title of a collapsed file. Returns the function that refreshes its status. */
export function compactReview(left: HTMLElement, path: string, diff: PendingDiff, lineCounts: (parent: HTMLElement) => void): () => void {
	const title = left.createDiv({cls: "drift-compact-title"});
	addTooltip(title, path);
	const name = title.createDiv({cls: "drift-compact-name"});
	const slash = path.lastIndexOf("/");
	name.createEl("strong", {text: path.slice(slash + 1)});
	if (slash >= 0) name.createEl("small", {text: path.slice(0, slash)});
	const info = title.createDiv({cls: "drift-compact-info"});
	return () => {
		info.empty();
		renderStatus(info, diff, lineCounts);
	};
}
