import {Component, setIcon, setTooltip} from "obsidian";
import type {MergeView} from "@codemirror/merge";
import {alignSection, visibleIndex} from "./reviewScroll";

interface Section {
	header?: HTMLElement;
	expanded: boolean;
	diff: {conflicted: boolean};
	mergeView: MergeView | null;
}

// Use document geometry, since CodeMirror only renders the visible lines.
function changeTop(merge: MergeView, index: number): number {
	const chunk = merge.chunks[index]!;
	const deletion = chunk.fromB === chunk.toB;
	const editor = deletion ? merge.a : merge.b;
	const pos = deletion ? chunk.fromA : chunk.fromB;
	return editor.documentTop + editor.lineBlockAt(pos).top;
}

function currentChange(merge: MergeView, edge: number): number {
	let low = 0, high = merge.chunks.length;
	while (low < high) {
		const mid = Math.floor((low + high) / 2);
		if (changeTop(merge, mid) <= edge + 2) low = mid + 1;
		else high = mid;
	}
	return low - 1;
}

export class ReviewNavigation extends Component {
	private frame?: number;
	private fileCount: HTMLElement;
	private changeCount: HTMLElement;
	private previousFile: HTMLButtonElement;
	private nextFile: HTMLButtonElement;
	private previousChange: HTMLButtonElement;
	private nextChange: HTMLButtonElement;

	constructor(private area: HTMLElement, private sections: Map<string, Section>,
		private expand: (path: string) => void,
		choose: (mode: "Overview" | "Review") => void,
		private focus?: {index: number; count: number; go: (index: number) => void}) {
		super();
		const bar = area.parentElement!.createDiv({cls: "diff-review-navigation"});
		area.before(bar);
		const button = (label: string, icon: string, action: () => void) => {
			const el = bar.createEl("button", {cls: "clickable-icon", attr: {"aria-label": label}});
			setIcon(el, icon);
			setTooltip(el, label);
			this.registerDomEvent(el, "click", action);
			return el;
		};
		if (!focus) {
			for (const [mode, icon] of [["Overview", "list-tree"], ["Review", "scan-text"]] as const) {
				const link = bar.createEl("button", {cls: "diff-view-btn drift-view-link", attr: {"aria-label": mode}});
				setIcon(link.createSpan(), icon);
				link.createSpan({text: mode, cls: "drift-link-text"});
				setTooltip(link, mode);
				this.registerDomEvent(link, "click", () => choose(mode));
			}
		}
		this.previousFile = button("Previous file", "chevron-left", () => this.move(-1));
		this.fileCount = bar.createSpan({cls: "drift-counter"});
		this.nextFile = button("Next file", "chevron-right", () => this.move(1));
		if (focus) {
			const skip = bar.createEl("button", {cls: "diff-view-btn", text: "Skip"});
			skip.disabled = focus.count < 2;
			this.registerDomEvent(skip, "click", () => this.skip());
		}
		this.previousChange = button("Previous change", "arrow-up", () => this.jump(-1));
		this.changeCount = bar.createSpan({cls: "drift-counter"});
		this.nextChange = button("Next change", "arrow-down", () => this.jump(1));
		button("Top of file", "arrow-up-to-line", () => this.edge(false));
		button("Bottom of file", "arrow-down-to-line", () => this.edge(true));
		this.registerDomEvent(area, "scroll", () => this.refresh());
		const observer = new ResizeObserver(() => this.refresh());
		observer.observe(area);
		this.register(() => {
			observer.disconnect();
			if (this.frame !== undefined) area.win.cancelAnimationFrame(this.frame);
		});
		this.refresh();
	}

	currentPath(): string | undefined {
		return [...this.sections.keys()][this.state().file];
	}

	skip(): void {
		if (this.focus) {
			if (this.focus.count > 1) this.focus.go((this.focus.index + 1) % this.focus.count);
		} else if (this.sections.size > 1) this.open((this.state().file + 1) % this.sections.size);
	}

	move(step: number): void {
		if (this.focus) this.focus.go(this.focus.index + step);
		else this.open(this.state().file + step);
	}

	private state() {
		const sections = [...this.sections.values()];
		const file = visibleIndex(this.area, sections);
		const section = sections[file];
		const merge = section?.expanded ? section.mergeView : null;
		const edge = this.area.getBoundingClientRect().top + (section?.header?.offsetHeight ?? 0) + 8;
		const change = merge ? currentChange(merge, edge) : -1;
		return {file, section, merge, change, edge};
	}

	refresh(): void {
		if (this.frame !== undefined) return;
		this.frame = this.area.win.requestAnimationFrame(() => {
			this.frame = undefined;
			const {file, merge, change} = this.state();
			const count = merge?.chunks.length ?? 0;
			const position = this.focus?.index ?? file;
			const total = this.focus?.count ?? this.sections.size;
			this.fileCount.setText(`File ${position + 1} / ${total}`);
			this.changeCount.setText(count ? `Change ${change < 0 ? "–" : change + 1} / ${count}` : "Change —");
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
		alignSection(this.area, block);
		// Keep any unresolved rename choices visible before the comparison.
		const suggestions = block.querySelector<HTMLElement>(".diff-view-rename-suggestions");
		if (firstChange && !section.diff.conflicted && !suggestions?.childElementCount && section.mergeView?.chunks.length && this.state().change < 0) {
			this.jump(1);
		}
		this.refresh();
	}

	jump(direction: number): void {
		const {merge, section, change, edge} = this.state();
		const block = section?.header?.parentElement;
		const index = change + direction;
		if (!merge || !block || !merge.chunks[index]) return;
		const offset = changeTop(merge, index) - edge + this.area.getBoundingClientRect().top - block.getBoundingClientRect().top;
		alignSection(this.area, block, offset);
		this.refresh();
	}

	private edge(bottom: boolean): void {
		const block = this.state().section?.header?.parentElement;
		if (block) alignSection(this.area, block, bottom ? Math.max(0, block.offsetHeight - this.area.clientHeight) : 0);
	}
}
