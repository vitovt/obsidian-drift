import {ChangeScrollbar} from "./changeScrollbar";
import {Component, setIcon, setTooltip} from "obsidian";
import type {MergeView} from "@codemirror/merge";
import {alignSection, onScreen, visibleIndex} from "./reviewScroll";
import {changeTop, revealChange, type Section} from "./changePositions";

function currentChange(merge: MergeView, edge: number): number {
	let low = 0, high = merge.chunks.length;
	while (low < high) {
		const mid = Math.floor((low + high) / 2);
		if (changeTop(merge, mid) <= edge + 2) low = mid + 1;
		else high = mid;
	}
	return low - 1;
}

/** The file that the reader selected. The index finds the next file if this one leaves the list. */
export interface ChosenFile {
	path: string;
	index: number;
}

export class ReviewNavigation extends Component {
	/** At the end of a list, a file or change cannot always move to the top. Remember it while it is on the screen. */
	private change?: {section: Section; index: number};
	private marked?: HTMLElement;
	private scrollbar: ChangeScrollbar;
	private frame?: number;
	private fileCount: HTMLElement;
	private changeCount: HTMLElement;
	private previousFile: HTMLButtonElement;
	private nextFile: HTMLButtonElement;
	private previousChange: HTMLButtonElement;
	private nextChange: HTMLButtonElement;

	constructor(private area: HTMLElement, private sections: Map<string, Section>,
		private expand: (path: string) => void,
		private focus?: {index: number; count: number; go: (index: number) => void}, public chosen?: ChosenFile) {
		super();
		if (chosen && !sections.has(chosen.path)) {
			const index = Math.min(chosen.index, sections.size - 1);
			this.chosen = {path: [...sections.keys()][index]!, index};
		}
		const frame = area.parentElement!;
		const bar = frame.parentElement!.createDiv({cls: "diff-review-navigation"});
		frame.parentElement!.querySelector(".drift-review-bar")?.after(bar);
		this.scrollbar = this.addChild(new ChangeScrollbar(area, sections, () => this.refresh(), mark => this.select(mark.path, mark.index)));
		const button = (label: string, icon: string, action: () => void) => {
			const el = bar.createEl("button", {cls: "clickable-icon", attr: {"aria-label": label}});
			setIcon(el, icon);
			setTooltip(el, label);
			this.registerDomEvent(el, "click", action);
			return el;
		};
		this.previousFile = button("Previous file", "chevron-left", () => this.move(-1));
		this.fileCount = bar.createSpan({cls: "drift-counter"});
		this.nextFile = button("Next file", "chevron-right", () => this.move(1));
		this.previousChange = button("Previous change", "arrow-up", () => this.jump(-1));
		this.previousChange.addClass("drift-first-change");
		this.changeCount = bar.createSpan({cls: "drift-counter"});
		this.nextChange = button("Next change", "arrow-down", () => this.jump(1));
		button("Go to top", "arrow-up-to-line", () => this.edge(false));
		button("Go to bottom", "arrow-down-to-line", () => this.edge(true));
		this.registerDomEvent(area, "scroll", () => this.refresh(false));
		const observer = new ResizeObserver(() => this.refresh());
		observer.observe(area);
		this.register(() => {
			observer.disconnect();
			if (this.frame !== undefined) area.win.cancelAnimationFrame(this.frame);
		});
		this.refresh();
	}

	/** The same pixel offset may be in a different file after refolding. */
	rememberChange(): (() => void) | undefined {
		const {section, change} = this.state();
		if (!section || !this.area.scrollTop) return;
		return () => {
			if (change >= 0) revealChange(this.area, section, change);
			else if (section.header?.parentElement) alignSection(this.area, section.header.parentElement);
		};
	}

	private select(path: string, change?: number): void {
		const section = this.sections.get(path);
		if (!section) return;
		this.chosen = {path, index: [...this.sections.keys()].indexOf(path)};
		this.change = change === undefined ? undefined : {section, index: change};
		this.refresh();
	}

	/** Make this the current file, and scroll only if it is not on the screen. */
	show(path: string): void {
		const block = this.sections.get(path)?.header?.parentElement;
		if (!block) return;
		if (!onScreen(this.area, block)) this.align(block);
		this.select(path);
	}

	/** Move a file to the top, also while its comparison still grows to its full height. */
	align(block: HTMLElement): void {
		this.scrollbar.settle(() => {
			if (!block.isConnected) return false;
			alignSection(this.area, block);
			return true;
		});
	}

	private current(sections: Section[]): number {
		const chosen = this.chosen && this.sections.get(this.chosen.path);
		const block = chosen?.header?.parentElement;
		return chosen && block && onScreen(this.area, block) ? sections.indexOf(chosen) : visibleIndex(this.area, sections);
	}

	currentPath(): string | undefined {
		return [...this.sections.keys()][this.state().file];
	}

	move(step: number): void {
		if (this.focus) this.focus.go(this.focus.index + step);
		else this.open(this.state().file + step);
	}

	private state() {
		const sections = [...this.sections.values()];
		const file = this.current(sections);
		const section = sections[file];
		const merge = section?.expanded ? section.mergeView : null;
		const edge = this.area.getBoundingClientRect().top + (section?.header?.offsetHeight ?? 0) + 8;
		const chosen = this.change?.section === section && merge?.chunks[this.change!.index] ? this.change!.index : -1;
		const top = merge && chosen >= 0 ? changeTop(merge, chosen) : -Infinity;
		const visible = top >= edge - 10 && top < this.area.getBoundingClientRect().bottom;
		const change = !merge ? -1 : visible ? chosen : currentChange(merge, edge);
		return {file, section, merge, change};
	}

	refresh(geometry = true): void {
		if (geometry) this.scrollbar.invalidate();
		if (this.frame !== undefined) return;
		this.frame = this.area.win.requestAnimationFrame(() => {
			this.frame = undefined;
			this.scrollbar.update();
			const {file, section, merge, change} = this.state();
			const block = this.focus ? undefined : section?.header?.parentElement ?? undefined;
			if (this.marked !== block) {
				this.marked?.removeClass("is-current");
				this.marked?.removeAttribute("aria-current");
				block?.addClass("is-current");
				block?.setAttribute("aria-current", "true");
				this.marked = block;
			}
			const count = merge?.chunks.length ?? 0;
			const position = this.focus?.index ?? file;
			const total = this.focus?.count ?? this.sections.size;
			this.fileCount.setText(`File ${position + 1} of ${total}`);
			this.changeCount.setText(`Change ${change + 1} of ${count}`);
			this.previousFile.disabled = position <= 0;
			this.nextFile.disabled = position < 0 || position + 1 >= total;
			this.previousChange.disabled = change <= 0;
			this.nextChange.disabled = change + 1 >= count;
		});
	}

	/** Only follow a decision if the reader is still on that file when it completes. */
	successor(path: string): number | undefined {
		const {file} = this.state();
		if (file < 0 || [...this.sections.keys()][file] !== path) return;
		return file + 1 < this.sections.size ? file : 0;
	}

	open(index: number, firstChange = false): void {
		const entry = [...this.sections][index];
		if (!entry) return;
		const [path, section] = entry;
		if (!section.expanded) this.expand(path);
		const block = section.header?.parentElement;
		if (!block) return;
		this.align(block);
		this.select(path);
		// Keep any unresolved rename choices visible before the comparison.
		const suggestions = block.querySelector<HTMLElement>(".diff-view-rename-suggestions");
		if (firstChange && !section.diff.conflicted && !suggestions?.childElementCount && section.mergeView?.chunks.length && this.state().change < 0) {
			this.jump(1);
		}
		this.refresh();
	}

	jump(direction: number): void {
		const {section, change} = this.state();
		if (!section?.mergeView?.chunks[change + direction]) return;
		this.scrollbar.settle(() => {
			revealChange(this.area, section, change + direction);
			return section.expanded;
		});
		const path = [...this.sections].find(([, item]) => item === section)![0];
		this.select(path, change + direction);
	}

	private edge(bottom: boolean): void {
		this.change = undefined;
		const block = this.state().section?.header?.parentElement;
		if (block) alignSection(this.area, block, bottom ? Math.max(0, block.offsetHeight - this.area.clientHeight) : 0);
	}
}
