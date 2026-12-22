import type {MergeView} from "@codemirror/merge";
import {alignSection} from "./reviewScroll";

export interface Section {
	header?: HTMLElement;
	expanded: boolean;
	diff: {conflicted: boolean};
	mergeView: MergeView | null;
}

// Use document geometry, since CodeMirror only renders the visible lines.
export function changeTop(merge: MergeView, index: number): number {
	const chunk = merge.chunks[index]!;
	const deletion = chunk.fromB === chunk.toB;
	const editor = deletion ? merge.a : merge.b;
	const pos = deletion ? chunk.fromA : chunk.fromB;
	return editor.documentTop + editor.lineBlockAt(pos).top;
}

export function revealChange(area: HTMLElement, section: Section, index: number): void {
	const {mergeView: merge, header} = section;
	const block = header?.parentElement;
	if (!merge?.chunks[index] || !header || !block || !section.expanded) return;
	const offset = changeTop(merge, index) - header.offsetHeight - 8 - block.getBoundingClientRect().top;
	alignSection(area, block, offset);
}

export type ChangeKind = "added" | "removed" | "modified";

export interface ChangeMark {
	kind: ChangeKind;
	path: string;
	index: number;
	section: Section;
	top: number;
}

/** Measure in scroll coordinates, including folds, line wrapping and earlier files. */
export function changeMarks(area: HTMLElement, sections: Map<string, Section>): ChangeMark[] {
	const origin = area.getBoundingClientRect().top - area.scrollTop;
	const marks: ChangeMark[] = [];
	for (const [path, section] of sections) {
		const merge = section.mergeView;
		if (!section.expanded || !merge) continue;
		const a = merge.a.documentTop - origin;
		const b = merge.b.documentTop - origin;
		merge.chunks.forEach((chunk, index) => {
			const removed = chunk.fromB === chunk.toB;
			const kind = removed ? "removed" : chunk.fromA === chunk.toA ? "added" : "modified";
			const top = removed ? a + merge.a.lineBlockAt(chunk.fromA).top : b + merge.b.lineBlockAt(chunk.fromB).top;
			marks.push({path, section, kind, top, index});
		});
	}
	return marks;
}
