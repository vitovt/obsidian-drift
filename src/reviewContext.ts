import {validContextLines} from "./export/unifiedDiff";
import {App, Modal, Setting} from "obsidian";
import {DriftMenu} from "./driftMenu";
import type {ExternalDiffSettings} from "./settings";

export type ReviewContext = number | "full";
type Preferences = Pick<ExternalDiffSettings, "reviewContextLines" | "customReviewContext">;

export const nearbyLines = "Nearby lines";
export const nearbyHint = "How many lines to show around each change.";

const presets = [0, 1, 2, 3, 5, 10, 20];

const lineLabel = (value: ReviewContext) => value === "full" ? "All lines" : `${value} nearby ${value === 1 ? "line" : "lines"}`;
const otherNumber = "Other number…";

function choices(settings: Preferences): number[] {
	const current = settings.reviewContextLines;
	const counts = new Set(presets);
	if (typeof current === "number") counts.add(current);
	if (settings.customReviewContext) counts.add(settings.customReviewContext);
	return [...counts].sort((a, b) => a - b);
}

function setContext(settings: Preferences, value: ReviewContext): void {
	settings.reviewContextLines = value;
	if (typeof value === "number" && !presets.includes(value)) settings.customReviewContext = value;
}

/** The short value for the Display menu. */
export function nearbyValue(settings: Preferences): string {
	return settings.reviewContextLines === "full" ? "All lines" : String(settings.reviewContextLines);
}

/** The same choices as in the settings, as a menu. */
export function showNearbyLines(button: HTMLElement, app: App, settings: Preferences, save: () => void): void {
	const apply = (value: ReviewContext) => { setContext(settings, value); save(); };
	const menu = new DriftMenu();
	for (const value of [...choices(settings), "full"] as ReviewContext[]) {
		menu.radio(lineLabel(value), settings.reviewContextLines === value, () => apply(value));
	}
	menu.separator();
	menu.action(otherNumber, "pencil", () => new ContextModal(app, settings.reviewContextLines, apply).open());
	menu.showBelow(button);
}

function updateContextSelect(select: HTMLSelectElement, settings: Preferences): void {
	select.empty();
	for (const value of [...choices(settings), "full"] as ReviewContext[]) select.createEl("option", {value: String(value), text: lineLabel(value)});
	select.createEl("option", {value: "custom", text: otherNumber});
	select.value = String(settings.reviewContextLines);
}

export function contextSelect(parent: HTMLElement, app: App, settings: Preferences, save: () => void): HTMLSelectElement {
	const control = parent.createSpan({cls: "drift-context-control"});
	const select = control.createEl("select", {cls: "drift-context", attr: {
		"aria-label": nearbyLines, title: nearbyHint,
	}});
	const apply = (value: ReviewContext) => {
		setContext(settings, value);
		updateContextSelect(select, settings);
		save();
	};
	updateContextSelect(select, settings);
	select.addEventListener("change", () => {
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
