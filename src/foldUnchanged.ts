import type {MergeView} from "@codemirror/merge";
import type {ReviewContext} from "./reviewContext";
import {Facet, StateEffect, StateField, RangeSetBuilder, Text} from "@codemirror/state";
import {Decoration, EditorView, WidgetType} from "@codemirror/view";

const foldSyncCallback = Facet.define<(index: number) => void, (index: number) => void>({
	combine: values => values[0] ?? (() => {}),
});

export interface FoldRange {
	from: number;
	to: number;
	lines: number;
}

const setFoldRanges = StateEffect.define<FoldRange[]>();
export const toggleFold = StateEffect.define<number>();

class CollapsedWidget extends WidgetType {
	constructor(readonly lines: number, readonly index: number) { super(); }

	eq(other: CollapsedWidget) {
		return this.lines === other.lines && this.index === other.index;
	}

	/** Render the collapsed region bar. */
	toDOM(view: EditorView) {
		const div = createDiv();
		div.className = "diff-view-fold-widget";
		const icon = div.createSpan();
		icon.className = "diff-collapse-icon";
		icon.textContent = "↕";
		const label = div.createSpan();
		label.textContent = ` ${this.lines} ${this.lines === 1 ? "line" : "lines"} without changes`;
		div.addEventListener("click", () => {
			view.dispatch({effects: toggleFold.of(this.index)});
			view.state.facet(foldSyncCallback)(this.index);
		});
		return div;
	}

	get estimatedHeight() { return 27; }
	ignoreEvent(e: Event) { return e instanceof MouseEvent; }
}

class CollapseBarWidget extends WidgetType {
	constructor(readonly lines: number, readonly index: number) { super(); }

	eq(other: CollapseBarWidget) {
		return this.lines === other.lines && this.index === other.index;
	}

	/** Render the collapse-back bar shown after a region is expanded. */
	toDOM(view: EditorView) {
		const div = createDiv();
		div.className = "diff-view-fold-widget diff-view-fold-expanded";
		const icon = div.createSpan();
		icon.className = "diff-collapse-icon";
		icon.textContent = "↕";
		const label = div.createSpan();
		label.textContent = ` ${this.lines} ${this.lines === 1 ? "line" : "lines"} without changes`;
		div.addEventListener("click", () => {
			view.dispatch({effects: toggleFold.of(this.index)});
			view.state.facet(foldSyncCallback)(this.index);
		});
		return div;
	}

	get estimatedHeight() { return 27; }
	ignoreEvent(e: Event) { return e instanceof MouseEvent; }
}

interface FoldState {
	ranges: FoldRange[];
	foldedIds: Set<number>;
	decorations: ReturnType<typeof buildDecorations>;
}

/** Build decorations from fold ranges and fold state. */
function buildDecorations(ranges: FoldRange[], foldedIds: Set<number>) {
	const builder = new RangeSetBuilder<Decoration>();
	for (let i = 0; i < ranges.length; i++) {
		const r = ranges[i]!;
		if (r.from > r.to) continue;
		if (foldedIds.has(i)) {
			builder.add(r.from, r.to, Decoration.replace({
				widget: new CollapsedWidget(r.lines, i),
				block: true,
			}));
		} else {
			builder.add(r.from, r.from, Decoration.widget({
				widget: new CollapseBarWidget(r.lines, i),
				block: true,
				side: -1,
			}));
		}
	}
	return builder.finish();
}

export const foldField = StateField.define<FoldState>({
	create: () => ({ranges: [], foldedIds: new Set(), decorations: Decoration.none}),
	update: (state, tr) => {
		let changed = false;
		let {ranges, foldedIds} = state;

		if (tr.docChanged) {
			ranges = ranges.map(r => ({
				from: tr.changes.mapPos(r.from),
				to: tr.changes.mapPos(r.to),
				lines: r.lines,
			}));
			changed = true;
		}

		for (const e of tr.effects) {
			if (e.is(setFoldRanges)) {
				ranges = e.value;
				foldedIds = new Set(ranges.map((_, i) => i));
				changed = true;
			}
			if (e.is(toggleFold)) {
				foldedIds = new Set(foldedIds);
				if (foldedIds.has(e.value)) foldedIds.delete(e.value);
				else foldedIds.add(e.value);
				changed = true;
			}
		}

		if (!changed) return state;
		return {ranges, foldedIds, decorations: buildDecorations(ranges, foldedIds)};
	},
	provide: f => EditorView.decorations.from(f, s => s.decorations),
});

/** Create extensions for the custom fold system. onClick syncs the toggle to the sibling editor. */
export function foldUnchangedExtension(onClick: (index: number) => void) {
	return [
		foldField,
		foldSyncCallback.of(onClick),
	];
}

/** Chunks are half-open, including a zero-width side for insertions and deletions. */
export function computeUnchangedRanges(
	doc: Text,
	chunks: readonly {fromA: number; toA: number; fromB: number; toB: number}[],
	side: "a" | "b",
	context: number,
): FoldRange[] {
	if (!chunks.length) return [];
	const ranges: FoldRange[] = [];
	let start = 1;
	function foldThrough(end: number) {
		if (start <= end) {
			ranges.push({from: doc.line(start).from, to: doc.line(end).to, lines: end - start + 1});
		}
	}
	for (const chunk of chunks) {
		const from = side === "a" ? chunk.fromA : chunk.fromB;
		const to = side === "a" ? chunk.toA : chunk.toB;
		foldThrough(doc.lineAt(from).number - 1 - context);
		// CodeMirror can end a chunk one position beyond the document.
		start = (to > doc.length ? doc.lines + 1 : doc.lineAt(to).number) + context;
	}
	foldThrough(doc.lines);
	return ranges;
}

function sameRanges(before: FoldRange[], after: FoldRange[]): boolean {
	return before.length === after.length && after.every(({from, to, lines}, i) =>
		before[i]!.from === from && before[i]!.to === to && before[i]!.lines === lines);
}

/** Keep explicitly opened gaps in sync even when a draft splits or joins chunks. */
export function applyContext(merge: MergeView, context: ReviewContext, edit?: {typing: boolean}): void {
	const {a, b, chunks} = merge;
	const left = context === "full" ? [] : computeUnchangedRanges(a.state.doc, chunks, "a", context);
	const right = context === "full" ? [] : computeUnchangedRanges(b.state.doc, chunks, "b", context);
	const previous = a.state.field(foldField);
	const reopen: StateEffect<number>[] = [];
	if (edit) {
		if (sameRanges(previous.ranges, left) && sameRanges(b.state.field(foldField).ranges, right)) return;
		// Original positions are stable even if text was inserted in Result.
		const opened = previous.ranges.filter((_, index) => !previous.foldedIds.has(index));
		let next = 0;
		const caret = b.state.selection.main.head;
		left.forEach((range, index) => {
			while (next < opened.length && opened[next]!.to < range.from) next++;
			const gap = right[index];
			const editing = edit.typing && gap && gap.from <= caret && caret <= gap.to;
			if (editing || (opened[next] && opened[next]!.from <= range.to)) reopen.push(toggleFold.of(index));
		});
	}
	a.dispatch({effects: [setFoldRanges.of(left), ...reopen]});
	b.dispatch({effects: [setFoldRanges.of(right), ...reopen]});
}
