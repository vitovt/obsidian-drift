import type {PendingDiff} from "./DiffView";
import type {MovePreview} from "./renameAssociationOperations";
import {candidateLabel} from "./renameSimilarity";
import {renameAnswers, renameHints} from "./reviewActions";
import {renamePaths} from "./renamePaths";

const chooseName = "Choose the new name";

/** The preview owns no editor state. Only the currently displayed read may enable Keep. */
export class InlineMove {
	private generation = 0;
	selected = false;
	private picker?: HTMLSelectElement;
	private status: HTMLElement;
	private paths: HTMLElement;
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
			const picker = this.picker = control.createEl("select", {attr: {"aria-label": chooseName}});
			picker.createEl("option", {value: "", text: `${candidates.length} similar files`}).disabled = true;
			for (const {path, score} of candidates) picker.createEl("option", {value: path, text: `${candidateLabel(score)} · ${path}`});
			picker.value = "";
			picker.addEventListener("change", () => {
				this.selected = true;
				this.target = picker.value;
				void this.load();
			});
		}
		this.status = line.createSpan({attr: {role: "status"}});
		this.button.addEventListener("click", () => this.decide());
	}

	/** Take the place of the hidden Keep button, so the main button is at the same place for all files. */
	attach(actions: HTMLElement): void {
		actions.insertBefore(this.button, actions.querySelector(".diff-view-btn-accept"));
	}

	start(): void {
		if (!this.started) void this.load();
	}

	private action(text: string, busy = false): void {
		this.button.setText(text);
		this.button.title = busy ? "Reading the file…"
			: !this.preview ? "Read the file again."
			: !this.selected ? renameHints.choose
			: this.preview.reason ? renameHints.compare
			: renameHints.keep;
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
		this.action("Reading…", true);
		try {
			const move = await this.diff.onPreviewMove!(this.target);
			if (generation !== this.generation || !this.active()) return;
			this.preview = move;
			const change = move.content === this.diff.oldContent ? "Only the name changed." : "The name and the text changed.";
			this.status.setText(move.reason ? `${change} ${move.reason}` : change);
			this.display(move);
			this.onReady?.();
			this.onReady = undefined;
			this.action(!this.selected ? chooseName : move.reason ? renameAnswers.compare : renameAnswers.keep);
		} catch (error) {
			if (generation === this.generation && this.active()) this.failed(error);
		}
	}

	private failed(error: unknown): void {
		this.preview = undefined;
		this.status.setText(error instanceof Error ? error.message : "Drift cannot read this file. Nothing changed.");
		this.action("Compare again");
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
		this.action("Reading…", true);
		const answered = move.reason ? this.diff.onConfirmRename!(this.target, move).then(() => {
			// The two files need a choice in a popup. The question stays here until then.
			if (this.active() && this.preview === move) this.action(renameAnswers.compare);
		}) : this.diff.onKeepMove!(move, () => this.active() && this.preview === move);
		void answered.catch(error => {
			if (this.active()) this.failed(error);
		});
	}
}
