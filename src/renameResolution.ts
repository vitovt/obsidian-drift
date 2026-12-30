import type {PendingDiff} from "./DiffView";
import {planAssociation, type AssociationPreview} from "./renameAssociation";

function showText(container: HTMLElement, label: string, text: string): void {
	const details = container.createEl("details");
	details.createEl("summary", {text: label});
	const area = details.createEl("textarea", {cls: "diff-rename-draft", attr: {"aria-label": label}});
	area.value = text;
	area.readOnly = true;
}

/** Explicit draft selection only; neither similarity nor a diff algorithm chooses a winner. */
export function renderRenameResolution(container: HTMLElement, source: PendingDiff, preview: AssociationPreview,
	current: string, choose: (result: string) => void): "combine" | "choose" | "blocked" {
	container.empty();
	const target = preview.target;
	const plan = planAssociation(source, target, current);
	if (plan.kind === "blocked") {
		container.createEl("p", {text: plan.reason, cls: "diff-rename-status is-error"});
		return "blocked";
	}
	if (target) container.createEl("p", {text: "Both files have changes in the list."});
	if (plan.kind === "combine") return "combine";
	container.createEl("p", {text: plan.reason});
	const name = (path?: string) => path?.split("/").pop() ?? "";
	// Files in different folders can have the same name. Then only the full path is clear.
	const same = name(source.path) === name(target?.path);
	const x = (same ? source.path : name(source.path)) ?? "", y = (same ? target?.path : name(target?.path)) ?? "";
	showText(container, `${x}: old version`, source.oldContent);
	showText(container, `${x}: version that I edited`, source.newContent);
	if (source.matchContent !== undefined && source.matchContent !== source.newContent) showText(container, `${x}: last version`, source.matchContent);
	showText(container, `${x}: my edit`, source.draftContent);
	if (target) {
		showText(container, `${y}: old version`, target.oldContent);
		showText(container, `${y}: version that I edited`, target.newContent);
		showText(container, `${y}: my edit`, target.draftContent);
	}
	const label = container.createEl("label", {text: "Text to use (you can edit)"});
	const result = label.createEl("textarea", {cls: "diff-rename-draft", attr: {"aria-label": "Text to use"}});
	result.value = current;
	const controls = container.createDiv();
	for (const [text, content] of [[`Use my edit of ${x}`, source.draftContent],
		...(target ? [[`Use my edit of ${y}`, target.draftContent]] : []), ["Use the new version", current]]) {
		const button = controls.createEl("button", {text});
		button.addEventListener("click", () => { result.value = content!; choose(content!); });
	}
	result.addEventListener("input", () => choose(result.value));
	return "choose";
}
