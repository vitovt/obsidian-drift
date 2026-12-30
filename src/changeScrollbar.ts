import {Component} from "obsidian";
import {changeMarks, revealChange, type ChangeMark, type Section} from "./changePositions";

const kinds = {added: "added", removed: "removed", modified: "changed"};
const symbols = {added: "+", removed: "−", modified: "±"};

/** One track for the actual scroll area, including every expanded file in Continuous. */
export class ChangeScrollbar extends Component {
	private track: HTMLElement;
	private thumb: HTMLElement;
	private markers: HTMLElement;
	private marks: ChangeMark[] = [];
	private buckets: ChangeMark[][] = [];
	private extent = 0;
	private height = 0;
	private dirty = true;
	private correction?: number;

	constructor(private area: HTMLElement, private sections: Map<string, Section>, refresh: () => void,
		private select: (mark: ChangeMark) => void) {
		super();
		const track = this.track = area.parentElement!.createDiv({cls: "drift-change-track", attr: {
			role: "scrollbar", tabindex: "0", "aria-label": "Map of changes", "aria-orientation": "vertical",
			"aria-valuemin": "0", "aria-valuemax": "100",
			title: "Map of changes · Select a mark to go to the change",
		}});
		area.id = "drift-scroll-" + crypto.randomUUID();
		track.setAttribute("aria-controls", area.id);
		this.thumb = track.createDiv({cls: "drift-change-thumb"});
		this.markers = track.createDiv({cls: "drift-change-marks"});

		const observer = new ResizeObserver(refresh);
		for (const section of sections.values()) {
			const block = section.header?.parentElement;
			if (block) observer.observe(block);
		}
		this.register(() => { observer.disconnect(); track.remove(); });
		const cancel = () => {
			if (this.correction !== undefined) area.win.cancelAnimationFrame(this.correction);
			this.correction = undefined;
		};
		this.register(cancel);
		for (const event of ["pointerdown", "wheel", "keydown"] as const) {
			this.registerDomEvent(area.ownerDocument, event, cancel, true);
		}
		this.registerDomEvent(track, "keydown", event => {
			const step = area.clientHeight * 0.9;
			const positions: Record<string, number> = {
				Home: 0, End: area.scrollHeight, ArrowDown: area.scrollTop + 40, ArrowUp: area.scrollTop - 40,
				PageDown: area.scrollTop + step, PageUp: area.scrollTop - step,
			};
			const next = positions[event.key];
			if (typeof next !== "number") return;
			event.preventDefault();
			area.scrollTop = next;
		});
		this.registerDomEvent(track, "wheel", event => {
			if (event.ctrlKey) return;
			event.preventDefault();
			area.scrollTop += event.deltaY * (event.deltaMode === 1 ? 20 : event.deltaMode === 2 ? area.clientHeight : 1);
		}, {passive: false});

		let dragOffset = 0;
		let pending: {mark: ChangeMark; y: number} | undefined;
		const drag = (y: number) => {
			const travel = track.clientHeight - this.thumb.offsetHeight;
			if (travel > 0) area.scrollTop = (y - track.getBoundingClientRect().top - dragOffset) *
				(area.scrollHeight - area.clientHeight) / travel;
		};
		this.registerDomEvent(track, "pointerdown", event => {
			if (event.button !== 0) return;
			event.preventDefault();
			const target = event.target as HTMLElement;
			const mark = this.buckets[Number(target.dataset.bucket)]?.[0];
			pending = mark ? {mark, y: event.clientY} : undefined;
			const thumb = this.thumb.getBoundingClientRect();
			const inside = event.clientY >= thumb.top && event.clientY <= thumb.bottom;
			dragOffset = inside ? event.clientY - thumb.top : thumb.height / 2;
			track.setPointerCapture(event.pointerId);
			if (!pending && !inside) drag(event.clientY);
		});
		this.registerDomEvent(track, "pointermove", event => {
			if (!track.hasPointerCapture(event.pointerId)) return;
			if (pending && Math.abs(event.clientY - pending.y) < 4) return;
			pending = undefined;
			drag(event.clientY);
		});
		this.registerDomEvent(track, "pointerup", event => {
			if (pending && track.hasPointerCapture(event.pointerId)) this.jumpTo(pending.mark);
			pending = undefined;
		});
	}

	private jumpTo(mark: ChangeMark): void {
		const {section, index} = mark;
		const merge = section.mergeView;
		const chunk = merge?.chunks[index];
		this.settle(() => {
			if (!merge || merge !== section.mergeView || merge.chunks[index] !== chunk || !section.expanded) return false;
			revealChange(this.area, section, index);
			return true;
		});
		this.select(mark);
	}

	// Offscreen editors have estimated line heights until CodeMirror measures
	// them in the viewport. Follow that measurement, stopping on user input.
	settle(align: () => boolean): void {
		if (this.correction !== undefined) this.area.win.cancelAnimationFrame(this.correction);
		let frames = 5;
		const step = () => {
			this.correction = undefined;
			if (align() && --frames) this.correction = this.area.win.requestAnimationFrame(step);
		};
		step();
	}

	invalidate(): void { this.dirty = true; }

	update(): void {
		const {scrollTop, scrollHeight, clientHeight} = this.area;
		const range = scrollHeight - clientHeight;
		this.track.toggle(range > 1);
		if (range <= 1 || !clientHeight) return;
		const height = this.track.clientHeight;
		const progress = Math.min(1, Math.max(0, scrollTop / range));
		const size = Math.min(height, Math.max(18, height * clientHeight / scrollHeight));
		this.thumb.style.height = size + "px";
		this.thumb.style.top = progress * (height - size) + "px";
		this.track.setAttribute("aria-valuenow", String(Math.round(progress * 100)));
		if (this.dirty) this.marks = changeMarks(this.area, this.sections);
		if (this.dirty || this.extent !== scrollHeight || this.height !== height) {
			this.paint(height, scrollHeight);
			this.height = height;
			this.extent = scrollHeight;
			this.dirty = false;
		}
	}

	private paint(height: number, extent: number): void {
		// Bound the number of DOM nodes even for thousands of changed blocks.
		const rows = Math.max(1, Math.floor(height / 15));
		this.buckets = [];
		for (const mark of this.marks) {
			const row = Math.min(rows - 1, Math.max(0, Math.floor(mark.top / extent * rows)));
			(this.buckets[row] ??= []).push(mark);
		}
		this.markers.empty();
		this.buckets.forEach((group, row) => {
			const first = group[0]!;
			const kind = group.every(mark => mark.kind === first.kind) ? first.kind : "modified";
			const label = first.path + " · Change " + (first.index + 1) + " · " + kinds[first.kind];
			const marker = this.markers.createSpan({cls: "drift-change-mark is-" + kind, text: symbols[kind], attr: {
				"data-bucket": String(row), title: group.length === 1 ? label : label + " · " + (group.length - 1) + " more",
			}});
			marker.style.top = (row + 0.5) * height / rows + "px";
		});
	}
}
