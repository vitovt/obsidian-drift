import {setIcon, setTooltip} from "obsidian";
import type {DiffDisplaySetting} from "./diffToolbar";

const modes = ["Overview", "Review", "Continuous"] as const;
export type ViewMode = typeof modes[number];

export function initialMode(preference: string, count: number): ViewMode {
	return modes.find(mode => mode === preference) ?? (count >= 5 ? "Overview" : "Continuous");
}

export function reviewBar(container: HTMLElement, parent: "Overview" | "Continuous", back: () => void) {
	const bar = container.createDiv({cls: "drift-review-bar"});
	const button = bar.createEl("button", {cls: "diff-view-btn drift-back"});
	setIcon(button.createSpan(), "arrow-left");
	button.createSpan({text: parent === "Overview" ? "Back to overview" : "Back to continuous"});
	button.addEventListener("click", back);
	return bar;
}

export function reviewDisplay(bar: HTMLElement, settings: Record<DiffDisplaySetting, boolean>,
	toggle: (key: DiffDisplaySetting) => void): void {
	for (const [key, icon, label] of [
		["wordWrap", "wrap-text", "Word wrap"],
		["wordLevelHighlighting", "whole-word", "Word-level highlighting"],
	] as const) {
		const button = bar.createEl("button", {cls: "clickable-icon", attr: {"aria-label": label, "aria-pressed": String(settings[key])}});
		setIcon(button, icon);
		setTooltip(button, label);
		button.addEventListener("click", () => {
			toggle(key);
			button.setAttribute("aria-pressed", String(settings[key]));
		});
	}
}
