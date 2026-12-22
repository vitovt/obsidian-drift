import {setIcon, setTooltip} from "obsidian";
import type {DiffDisplaySetting} from "./diffToolbar";

const modes = ["Overview", "Review", "Continuous"] as const;
export type ViewMode = typeof modes[number];

export function initialMode(preference: string, count: number): ViewMode {
	return modes.find(mode => mode === preference) ?? (count >= 5 ? "Overview" : "Continuous");
}

export function modeBar(container: HTMLElement, current: ViewMode, choose: (mode: ViewMode) => void) {
	const bar = container.createDiv({cls: "drift-modes"});
	const tabs = bar.createDiv({cls: "drift-tabs", attr: {role: "group", "aria-label": "View mode"}});
	for (const mode of modes) {
		const button = tabs.createEl("button", {text: mode, attr: {"aria-pressed": String(current === mode)}});
		button.addEventListener("click", () => { if (mode !== current) choose(mode); });
	}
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
