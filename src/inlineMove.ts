import type {PendingDiff} from "./DiffView";
import type {MovePreview} from "./renameAssociationOperations";
import {renamePaths} from "./renamePaths";

/** The preview owns no editor state. Only the currently displayed read may enable Keep. */
export class InlineMove {
	private generation = 0;
	selected = false;
	private picker?: HTMLSelectElement;
	private status: HTMLElement;
	private paths: HTMLElement;
	private score: HTMLElement;
	private button: HTMLButtonElement;
	private started = false;
	preview?: MovePreview;
	onReady?: () => void;
	target: string;

	constructor(private diff: PendingDiff, parent: HTMLElement, actions: HTMLElement,
		private display: (move?: MovePreview) => void, private active: () => boolean) {
		const candidates = diff.renameCandidates!;
		this.target = candidates[0]!.path;
		this.selected = candidates.length === 1;
		this.button = actions.createEl("button", {cls: "diff-view-btn mod-cta drift-move-action"});
		this.attach(actions);
		this.paths = parent.createDiv();
		const line = parent.createDiv({cls: "drift-move-line"});
		if (!this.selected) {
			const control = line.createSpan({cls: "drift-context-control"});
			const picker = this.picker = control.createEl("select", {attr: {"aria-label": "Choose destination"}});
			picker.createEl("option", {value: "", text: `${candidates.length} matches · previewing first`}).disabled = true;
			for (const {path, score} of candidates) picker.createEl("option", {value: path, text: `${Math.floor(score * 100)}% · ${path}`});
			picker.value = "";
			picker.addEventListener("change", () => {
				this.selected = true;
				this.target = picker.value;
				void this.load();
			});
		}
		this.score = line.createSpan({cls: "drift-move-score"});
		this.status = line.createSpan({attr: {role: "status"}});
		this.button.addEventListener("click", () => this.decide());
	}

	attach(actions: HTMLElement): void {
		actions.prepend(this.button);
	}

	start(): void {
		if (!this.started) void this.load();
	}

	private action(text: string, busy = false): void {
		this.button.setText(text);
		this.button.disabled = busy;
		if (this.picker) this.picker.disabled = busy;
	}

	private async load(): Promise<void> {
		this.started = true;
		const generation = ++this.generation;
		this.preview = undefined;
		this.display();
		this.paths.empty();
		renamePaths(this.paths, this.diff.path!, this.target, true);
		this.status.setText("");
		this.score.setText("");
		this.action("Loading…", true);
		try {
			const move = await this.diff.onPreviewMove!(this.target);
			if (generation !== this.generation || !this.active()) return;
			this.preview = move;
			const same = move.content === this.diff.oldContent;
			const score = this.diff.renameCandidates?.find(item => item.path === this.target)?.score;
			this.score.setText(same ? "Identical contents" : score && score < 1 ? `${Math.floor(score * 100)}% match` : "Content changed");
			this.status.setText(move.reason ?? (same ? "Only the path changed." : ""));
			this.display(move);
			this.onReady?.();
			this.onReady = undefined;
			this.action(!this.selected ? "Choose match" : move.reason ? "Review options…" : same ? "Keep move" : "Keep move & edits");
		} catch (error) {
			if (generation === this.generation && this.active()) this.failed(error);
		}
	}

	private failed(error: unknown): void {
		this.preview = undefined;
		this.status.setText(error instanceof Error ? error.message : "Comparison unavailable.");
		this.action("Refresh comparison");
	}

	decide(): void {
		if (this.button.disabled || !this.active()) return;
		const move = this.preview;
		if (!move) { void this.load(); return; }
		if (!this.selected) {
			this.picker?.focus();
			try { this.picker?.showPicker?.(); } catch { /* Focus still allows keyboard selection. */ }
			return;
		}
		if (move.reason) { this.diff.onFindRename?.(this.target); return; }
		this.action("Checking…", true);
		void this.diff.onKeepMove!(move, () => this.active() && this.preview === move).catch(error => {
			if (this.active()) this.failed(error);
		});
	}
}
