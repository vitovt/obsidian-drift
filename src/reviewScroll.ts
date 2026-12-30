interface ScrollSection {
	header?: HTMLElement;
}

export function visibleIndex(area: HTMLElement, sections: ScrollSection[]): number {
	const top = area.getBoundingClientRect().top;
	return sections.findIndex(section => (section.header?.parentElement?.getBoundingClientRect().bottom ?? top) > top + 0.5);
}

export function onScreen(area: HTMLElement, block: HTMLElement): boolean {
	const view = area.getBoundingClientRect(), box = block.getBoundingClientRect();
	return box.bottom > view.top + 0.5 && box.top < view.bottom - 0.5;
}

/** Move a section to the top. A list always fills the screen, so its last files can stay lower.
 * A single file can have space below it, so that each change can move to the top. */
export function alignSection(area: HTMLElement, block: HTMLElement, offset = 0): void {
	const top = area.scrollTop + block.getBoundingClientRect().top - area.getBoundingClientRect().top + offset;
	area.setCssProps({"--diff-view-scroll-tail": "0px"});
	const tail = area.childElementCount > 1 ? 0 : Math.max(0, Math.ceil(top + area.clientHeight - area.scrollHeight));
	if (tail) area.setCssProps({"--diff-view-scroll-tail": `${tail}px`});
	area.scrollTop = top;
}

/** Capture before a merge editor is destroyed or a section changes its path. */
export function rememberPosition<T extends ScrollSection>(area: HTMLElement | null, sections: Map<string, T>) {
	if (!area || !area.clientHeight) return;
	const entries = [...sections];
	const index = visibleIndex(area, [...sections.values()]);
	const current = entries[index];
	const block = current?.[1].header?.parentElement;
	if (!block || !current) return;
	const offset = area.getBoundingClientRect().top - block.getBoundingClientRect().top;
	return (next: HTMLElement) => {
		const retained = [...sections.values()].includes(current[1]) ? current[1] : sections.get(current[0]);
		const fallback = entries.slice(index + 1).find(([path]) => sections.has(path));
		const target = retained ?? (fallback ? sections.get(fallback[0]) : [...sections.values()].pop());
		const element = target?.header?.parentElement;
		if (element) alignSection(next, element, retained && offset < element.offsetHeight ? offset : 0);
	};
}
