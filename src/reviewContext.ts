import {validContextLines} from "./export/unifiedDiff";
import {App, Modal, Setting} from "obsidian";
import type {ExternalDiffSettings} from "./settings";

export type ReviewContext = number | "full";
type Preferences = Pick<ExternalDiffSettings, "reviewContextLines" | "customReviewContext">;

export const nearbyLines = "Nearby lines";
export const nearbyHint = "How many lines to show around each change.";

const presets = [0, 1, 2, 3, 5, 10, 20];

export function updateContextSelect(select: HTMLSelectElement, settings: Preferences): void {
	const current = settings.reviewContextLines;
	const counts = new Set(presets);
	if (typeof current === "number") counts.add(current);
	if (settings.customReviewContext) counts.add(settings.customReviewContext);
	select.empty();
	for (const count of [...counts].sort((a, b) => a - b)) {
		select.createEl("option", {value: String(count), text: `${count} nearby ${count === 1 ? "line" : "lines"}`});
	}
	select.createEl("option", {value: "full", text: "All lines"});
	select.createEl("option", {value: "custom", text: "Other number…"});
	select.value = String(current);
}

export function contextSelect(parent: HTMLElement, app: App, settings: Preferences, save: () => void): HTMLSelectElement {
	const control = parent.createSpan({cls: "drift-context-control"});
	const select = control.createEl("select", {cls: "drift-context", attr: {
		"aria-label": nearbyLines, title: nearbyHint,
	}});
	const apply = (value: ReviewContext) => {
		settings.reviewContextLines = value;
		if (typeof value === "number" && !presets.includes(value)) settings.customReviewContext = value;
		updateContextSelect(select, settings);
		save();
	};
	updateContextSelect(select, settings);
	select.addEventListener("change", () => {
		if (select.closest(".diff-view-container")) select.blur();
		if (select.value === "custom") {
			select.value = String(settings.reviewContextLines);
			new ContextModal(app, settings.reviewContextLines, apply).open();
		} else apply(select.value === "full" ? "full" : Number(select.value));
	});
	return select;
}

class ContextModal extends Modal {
	constructor(app: App, private initial: ReviewContext, private apply: (value: number) => void) { super(app); }
	onOpen(): void {
		this.titleEl.setText(nearbyLines);
		const form = this.contentEl.createEl("form");
		const field = new Setting(form).setName(nearbyLines)
			.setDesc("Enter 0 or more.");
		const input = field.controlEl.createEl("input", {type: "number", attr: {
			min: "0", max: String(Number.MAX_SAFE_INTEGER), step: "1", required: "", "aria-label": nearbyLines,
		}});
		input.value = this.initial === "full" ? "" : String(this.initial);
		const actions = new Setting(form);
		actions.controlEl.createEl("button", {type: "button", text: "Cancel"}).onclick = () => this.close();
		actions.controlEl.createEl("button", {type: "submit", cls: "mod-cta", text: "Apply"});
		form.onsubmit = event => {
			event.preventDefault();
			const count = input.valueAsNumber;
			if (!validContextLines(count)) return;
			this.close();
			this.apply(count);
		};
		input.select();
	}
	onClose(): void { this.contentEl.empty(); }
}
