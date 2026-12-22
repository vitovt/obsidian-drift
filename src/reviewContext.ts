import {validContextLines} from "./export/unifiedDiff";
import {App, Modal, Setting} from "obsidian";
import type {ExternalDiffSettings} from "./settings";

export type ReviewContext = number | "full";
type Preferences = Pick<ExternalDiffSettings, "reviewContextLines" | "customReviewContext">;

const presets = [0, 1, 2, 3, 5, 10, 20];

export function updateContextSelect(select: HTMLSelectElement, settings: Preferences): void {
	const current = settings.reviewContextLines;
	const counts = new Set(presets);
	if (typeof current === "number") counts.add(current);
	if (settings.customReviewContext) counts.add(settings.customReviewContext);
	select.empty();
	for (const count of [...counts].sort((a, b) => a - b)) {
		const text = count === 0 ? "Changes only" : `±${count} ${count === 1 ? "line" : "lines"}`;
		select.createEl("option", {value: String(count), text});
	}
	select.createEl("option", {value: "full", text: "Full file"});
	select.createEl("option", {value: "custom", text: "Custom…"});
	select.value = String(current);
}

export function contextSelect(parent: HTMLElement, app: App, settings: Preferences, save: () => void): HTMLSelectElement {
	const control = parent.createSpan({cls: "drift-context-control"});
	const select = control.createEl("select", {cls: "drift-context", attr: {
		"aria-label": "Review context lines", title: "Unchanged lines before and after each change",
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
		this.titleEl.setText("Review context lines");
		const form = this.contentEl.createEl("form");
		const field = new Setting(form).setName("Lines on each side")
			.setDesc("Enter a whole number. Zero shows only changed blocks.");
		const input = field.controlEl.createEl("input", {type: "number", attr: {
			min: "0", max: String(Number.MAX_SAFE_INTEGER), step: "1", required: "", "aria-label": "Lines on each side",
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
