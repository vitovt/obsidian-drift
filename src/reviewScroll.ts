interface ScrollSection {
	header?: HTMLElement;
}

export function visibleIndex(area: HTMLElement, sections: ScrollSection[]): number {
	const top = area.getBoundingClientRect().top;
	return sections.findIndex(section => (section.header?.parentElement?.getBoundingClientRect().bottom ?? top) > top + 0.5);
}

/** Align even a short final section without leaving permanent blank space after the list. */
export function alignSection(area: HTMLElement, block: HTMLElement, offset = 0): void {
	const top = area.scrollTop + block.getBoundingClientRect().top - area.getBoundingClientRect().top + offset;
	area.setCssProps({"--diff-view-scroll-tail": "0px"});
	const tail = Math.max(0, Math.ceil(top + area.clientHeight - area.scrollHeight));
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
		if (element) alignSection(next, element, retained ? Math.min(offset, element.offsetHeight - 1) : 0);
	};
}
