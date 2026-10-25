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
	if (target) container.createEl("p", {text: "This will combine two pending reviews. The original comes from the missing file; both previous reviews remain available by undoing the association. Content changes remain pending."});
	if (plan.kind === "combine") return "combine";
	container.createEl("p", {text: plan.reason});
	showText(container, "Source original", source.oldContent);
	showText(container, "Source draft base", source.newContent);
	if (source.matchContent !== undefined && source.matchContent !== source.newContent) showText(container, "Source last observed version", source.matchContent);
	showText(container, "Source draft", source.draftContent);
	if (target) {
		showText(container, "Target original", target.oldContent);
		showText(container, "Target draft base", target.newContent);
		showText(container, "Target draft", target.draftContent);
	}
	const label = container.createEl("label", {text: "Combined result (editable)"});
	const result = label.createEl("textarea", {cls: "diff-rename-draft", attr: {"aria-label": "Combined result"}});
	result.value = current;
	const controls = container.createDiv();
	for (const [text, content] of [["Use source draft", source.draftContent],
		...(target ? [["Use target draft", target.draftContent]] : []), ["Use current file", current]]) {
		const button = controls.createEl("button", {text});
		button.addEventListener("click", () => { result.value = content!; choose(content!); });
	}
	result.addEventListener("input", () => choose(result.value));
	container.createEl("p", {text: "Choose a version above or edit the result to enable confirmation. Saving it to the file is a separate review action."});
	return "choose";
}
