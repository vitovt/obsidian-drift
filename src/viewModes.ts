import {App, SearchComponent, setIcon, setTooltip} from "obsidian";
import {DriftMenu} from "./driftMenu";
import {addTooltip} from "./tooltip";
import type {ReviewFilter} from "./reviewFilter";
import {nearbyLines, nearbyValue, showNearbyLines} from "./reviewContext";
import type {ExternalDiffSettings} from "./settings";
import type {PendingDiff} from "./DiffView";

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

/** A button with an icon and a name. A narrow tab shows only the icon. Give it a tooltip with the name. */
export function namedButton(parent: HTMLElement, icon: string, name: string, cls: string): HTMLButtonElement {
	const button = parent.createEl("button", {cls: `diff-view-btn drift-named ${cls}`});
	setIcon(button.createSpan({cls: "drift-named-icon"}), icon);
	button.createSpan({cls: "drift-name-text", text: name});
	return button;
}

interface BarActions {
	choose(mode: ViewMode): void;
	filter(): void;
	rows(): ReadonlyMap<string, {diff: PendingDiff}>;
	undo(parent: HTMLElement): void;
}

/** The first row. It is the same element in all views, so it never moves and keeps the text that you type. */
export class ReviewBar {
	readonly el = createDiv({cls: "drift-review-bar"});
	private views = new Map<ViewMode, HTMLButtonElement>();
	private current?: ViewMode;
	private find: SearchComponent;
	private status: HTMLButtonElement;
	private statusName: HTMLElement;
	private reset: HTMLButtonElement;

	constructor(private filter: ReviewFilter, actions: BarActions) {
		const links = this.el.createDiv({cls: "drift-modes", attr: {role: "group"}});
		for (const mode of modes) {
			const button = links.createEl("button", {cls: "drift-view-link", text: viewNames[mode]});
			this.views.set(mode, button);
			button.addEventListener("click", () => {
				if (mode === this.current || links.hasAttribute("aria-busy")) return;
				if (mode !== "Continuous") { actions.choose(mode); return; }
				links.setAttribute("aria-busy", "true");
				whileLoading(button, () => {
					links.removeAttribute("aria-busy");
					actions.choose(mode);
				});
			});
		}
		this.find = new SearchComponent(this.el).setPlaceholder("Find a file or folder").onChange(value => {
			if (filter.query === value) return;
			filter.query = value;
			actions.filter();
		});
		const tools = this.el.createDiv({cls: "drift-bar-tools"});
		this.status = namedButton(tools, "filter", "Filter", "drift-filter");
		this.status.setAttribute("aria-haspopup", "menu");
		this.statusName = this.status.querySelector<HTMLElement>(".drift-name-text")!;
		setIcon(this.status.createSpan({cls: "drift-caret"}), "chevron-down");
		this.status.addEventListener("click", () => filter.showMenu(this.status, actions.rows(), () => actions.filter()));
		this.reset = tools.createEl("button", {cls: "clickable-icon drift-filter-reset", attr: {"aria-label": "Show all files"}});
		setIcon(this.reset, "x");
		setTooltip(this.reset, "Show all files");
		this.reset.addEventListener("click", () => { filter.clear(); actions.filter(); });
		actions.undo(tools);
	}

	update(mode: ViewMode, parent: ViewMode): void {
		this.current = mode;
		for (const [name, button] of this.views) {
			const back = mode === "Review" && name === parent;
			button.setAttribute("aria-pressed", String(name === mode));
			button.toggleClass("drift-back", back);
			button.title = back ? `Go back to ${viewNames[name]} (Esc)` : "";
		}
		if (this.find.getValue() !== this.filter.query) this.find.setValue(this.filter.query);
		const {status} = this.filter;
		this.statusName.setText(status ?? "Filter");
		addTooltip(this.status, status ?? "Filter", status ? "" : "Show only files with one status");
		this.status.toggleClass("is-active", !!status);
		this.reset.toggle(this.filter.active);
	}
}

/** The menu and the settings have the same names. */
export const displayNames = {wordWrap: "Wrap long lines", wordLevelHighlighting: "Mark changed words"};

/** All settings of a comparison in one menu. */
export function showDisplayMenu(button: HTMLElement, app: App, settings: ExternalDiffSettings, save: () => void): void {
	const menu = new DriftMenu();
	for (const key of ["wordWrap", "wordLevelHighlighting"] as const) {
		menu.checkbox(displayNames[key], settings[key], () => {
			settings[key] = !settings[key];
			save();
		});
	}
	menu.separator();
	menu.action(nearbyLines, "unfold-vertical", () => showNearbyLines(button, app, settings, save), {note: `${nearbyValue(settings)} ▾`});
	menu.showBelow(button);
}
