import {setIcon, setTooltip} from "obsidian";
import type {DiffDisplaySetting} from "./diffToolbar";

const modeHints = {
	Overview: "See all files in a list.",
	Review: "See one file at a time.",
	Continuous: "See all comparisons on one page.",
};

/** The names on the screen. The saved settings keep the internal names. */
export const viewNames = {Overview: "List", Review: "One by one", Continuous: "All together"};

const modes = ["Overview", "Review", "Continuous"] as const;
export type ViewMode = typeof modes[number];

export function initialMode(preference: string, count: number): ViewMode {
	return modes.find(mode => mode === preference) ?? (count >= 5 ? "Overview" : "Continuous");
}

/** Give the compositor a frame to paint the spinner before constructing the editors. */
export function whileLoading(button: HTMLElement, run: () => void): void {
	button.setAttribute("aria-busy", "true");
	const spinner = button.createSpan({cls: "drift-loading", attr: {role: "status", "aria-label": "Loading comparisons…"}});
	button.win.requestAnimationFrame(() => button.win.requestAnimationFrame(() => {
		try { if (button.isConnected) run(); }
		finally {
			spinner.remove();
			button.removeAttribute("aria-busy");
		}
	}));
}

export function reviewBar(container: HTMLElement, current: ViewMode, parent: ViewMode, choose: (mode: ViewMode) => void) {
	const bar = container.createDiv({cls: "drift-review-bar"});
	const links = bar.createDiv({cls: "drift-modes", attr: {role: "group", "aria-label": "View"}});
	for (const mode of modes) {
		const button = links.createEl("button", {cls: "diff-view-btn drift-view-link", text: viewNames[mode],
			attr: {"aria-label": viewNames[mode], "aria-pressed": String(mode === current)}});
		if (current === "Review" && mode === parent) {
			button.addClass("drift-back");
			button.title = `Go back to ${viewNames[mode]} (Esc)`;
		} else button.title = modeHints[mode];
		button.addEventListener("click", () => {
			if (mode === current || links.hasAttribute("aria-busy")) return;
			if (mode !== "Continuous") { choose(mode); return; }
			links.setAttribute("aria-busy", "true");
			whileLoading(button, () => {
				links.removeAttribute("aria-busy");
				choose(mode);
			});
		});
	}
	return bar;
}

/** The buttons and the settings have the same names. */
export const displayNames = {wordWrap: "Wrap long lines", wordLevelHighlighting: "Mark changed words"};

export function reviewDisplay(bar: HTMLElement, settings: Record<DiffDisplaySetting, boolean>,
	toggle: (key: DiffDisplaySetting) => void): void {
	for (const [key, icon, label] of [
		["wordWrap", "wrap-text", displayNames.wordWrap],
		["wordLevelHighlighting", "whole-word", displayNames.wordLevelHighlighting],
	] as const) {
		const button = bar.createEl("button", {cls: "clickable-icon", attr: {"aria-label": label, "aria-pressed": String(settings[key])}});
		button.dataset.driftSetting = key;
		setIcon(button, icon);
		setTooltip(button, label);
		button.addEventListener("click", () => {
			toggle(key);
			button.setAttribute("aria-pressed", String(settings[key]));
		});
	}
}
