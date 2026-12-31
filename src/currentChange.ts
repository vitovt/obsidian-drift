import type {MergeView} from "@codemirror/merge";
import {RangeSetBuilder, StateEffect, StateField} from "@codemirror/state";
import {Decoration, EditorView, type DecorationSet} from "@codemirror/view";

const setLines = StateEffect.define<{from: number; to: number} | null>();
const line = Decoration.line({class: "drift-current-change"});

/** The lines of the change that the counter shows, for example "Change 2 of 3". */
export const currentChangeField = StateField.define<DecorationSet>({
	create: () => Decoration.none,
	update: (value, tr) => {
		value = value.map(tr.changes);
		for (const effect of tr.effects) {
			if (!effect.is(setLines)) continue;
			const builder = new RangeSetBuilder<Decoration>();
			const {doc} = tr.state;
			for (let pos = effect.value?.from ?? Infinity; pos < (effect.value?.to ?? 0); pos = doc.lineAt(pos).to + 1) {
				builder.add(pos, pos, line);
			}
			value = builder.finish();
		}
		return value;
	},
	provide: field => EditorView.decorations.from(field),
});

export function markCurrentChange(merge: MergeView, chunk?: MergeView["chunks"][number]): void {
	merge.a.dispatch({effects: setLines.of(chunk ? {from: chunk.fromA, to: chunk.toA} : null)});
	merge.b.dispatch({effects: setLines.of(chunk ? {from: chunk.fromB, to: chunk.toB} : null)});
}
