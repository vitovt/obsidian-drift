import type {ReviewContext} from "./reviewContext";
import {currentChangeField} from "./currentChange";
import {addTooltip, labelledBy} from "./tooltip";
import {type KeepPosition, type RecordKeep, type UndoOffer} from "./undoKeep";
import {Scope, Notice, ItemView, setIcon, setTooltip, TFile, WorkspaceLeaf} from "obsidian";
import {Change, MergeView} from "@codemirror/merge";
import {drawSelection, EditorView, keymap, lineNumbers} from "@codemirror/view";
import {defaultKeymap, history, historyField, historyKeymap} from "@codemirror/commands";
import {Compartment, EditorState} from "@codemirror/state";
import type {ExternalDiffSettings} from "./settings";
import {hasQuestions, keptPaths, planKeep, prepareKeep, type KeepHost} from "./keepAsIs";
import {KeepModal, keepFolderLabel, keepScopes, keepTree, type KeepScope} from "./keepModal";
import {keepHint, restoreHint, readyToKeep, reviewLabels, summarizeReviews, reviewDecision, count} from "./reviewActions";
import {ConfirmActionModal} from "./ConfirmActionModal";
import {batchRenameSource, type BatchRenameAction} from "./renameBatch";
import {InlineMove} from "./inlineMove";
import type {MovePreview} from "./renameAssociationOperations";
import {answer, noteIcon, renderRenameSuggestions, savedEdits} from "./renameSuggestions";
import {renamePaths, renderFilename} from "./renamePaths";
import {DiffToolbar, ToolRow} from "./diffToolbar";
import {bulkFiles, ReviewFilter, toggleSelection} from "./reviewFilter";
import {selectExportEntries} from "./export/reviewEntries";
import {ExportModal} from "./export/ExportModal";
import {byFolder, folderAndSubfolders, folderFiles, parentFolder, ReviewFolderPicker} from "./reviewFolders";
import {reviewKey} from "./reviewKeys";
import {ReviewNavigation} from "./reviewNavigation";
import {Overview} from "./overview";
import {initialMode, namedButton, ReviewBar, showDisplayMenu, whileLoading, type ViewMode} from "./viewModes";
import {rememberPosition} from "./reviewScroll";
import {DiffScrollbar} from "./diffScrollbar";
import {editableVersion, ReviewControls} from "./reviewControls";
import {hasDraft, unresolvedRename, renameOnly, noContentChanges, type ReviewSnapshot} from "./reviewDraft";
import {createHorizontalScrollSync, synchronizedScroll} from "./syncScroll";
import {patienceDiff} from "./patienceDiff";
import {compactReview, moreButton} from "./compactReview";
import {showBulkMenu, showFileMenu, showFolderMenu} from "./reviewMenus";
import {listAction, renderStatus, reviewStatuses, statusTone} from "./reviewStatus";
import {wordDiff} from "./wordDiff";
import {foldUnchangedExtension, applyContext, toggleFold} from "./foldUnchanged";

/** Line-based diff using patience algorithm, converted to CodeMirror Change[] with character offsets. */
function lineDiff(a: string, b: string): readonly Change[] {
	const aLines = a.split("\n");
	const bLines = b.split("\n");
	const diff = patienceDiff(aLines, bLines);

	const changes: Change[] = [];
	let curA = 0, curB = 0;
	let i = 0;
	while (i < diff.lines.length) {
		const entry = diff.lines[i]!;
		if (entry.aIndex >= 0 && entry.bIndex >= 0) {
			// Matched line — advance both positions
			const sep = entry.aIndex < aLines.length - 1 ? 1 : 0;
			curA += entry.line.length + sep;
			curB += entry.line.length + (entry.bIndex < bLines.length - 1 ? 1 : 0);
			i++;
			continue;
		}
		// Accumulate consecutive deletions/insertions into one Change
		const fromA = curA, fromB = curB;
		while (i < diff.lines.length) {
			const e = diff.lines[i]!;
			if (e.aIndex >= 0 && e.bIndex >= 0) break;
			if (e.bIndex === -1) {
				curA += e.line.length + (e.aIndex < aLines.length - 1 ? 1 : 0);
			} else {
				curB += e.line.length + (e.bIndex < bLines.length - 1 ? 1 : 0);
			}
			i++;
		}
		changes.push(new Change(fromA, curA, fromB, curB));
	}
	return changes;
}

const cannotOpen = "Drift cannot open this file.";

/** Each comparison needs two editors, so longer lists start collapsed. */
const LARGE_REVIEW = 20;

export const DIFF_VIEW_TYPE = "external-diff-view";

export interface PendingDiff extends ReviewSnapshot {
	missing?: boolean;
	/** Session-only history and selection; only the draft text is persisted. */
	editorState?: EditorState;
	onAccept: (content: string) => Promise<boolean>;
	onCloseUnchanged?: () => Promise<boolean>;
	onReject: () => Promise<boolean>;
	onKeepDeletion: () => Promise<boolean>;
	/** Keep both files of a rename. Without a target, this file is the new one. */
	onKeepRename?: (target?: string) => Promise<void>;
	onShowReview?: (target: string) => void;
	onFindRename?: (target?: string) => void;
	onPreviewMove?: (target: string) => Promise<MovePreview>;
	onKeepMove?: (move: MovePreview, current: () => boolean) => Promise<void>;
	onConfirmRename?: (target: string, move?: MovePreview) => Promise<void>;
	onKeepSeparate?: () => void;
	onResumeMatching?: () => void;
	onUndoRename?: () => Promise<void>;
	onSavedDrafts?: () => void;
	onConfirmSource?: (source: string) => Promise<void>;
	onSeparateRenamePair?: (source: string) => void;
	onSeparateRenameTarget?: () => void;
	onDraftChange: (content: string) => void;
	onReviewLatest: () => Promise<void>;
}

interface FileSection {
	selected?: boolean;
	checkbox?: HTMLInputElement;
	diff: PendingDiff;
	expanded: boolean;
	/** Continuous has already chosen whether this file starts collapsed. */
	placed?: boolean;
	displaysDeletion?: boolean;
	mergeView: MergeView | null;
	mergeContainer: HTMLElement | null;
	chevron?: HTMLElement;
	header?: HTMLElement;
	acceptButton?: HTMLButtonElement;
	compact?: () => void;
	openButton?: HTMLButtonElement;
	rejectButton?: HTMLButtonElement;
	scrollbar?: DiffScrollbar;
	reviewControls?: ReviewControls;
	suggestions?: HTMLElement;
	inline?: InlineMove;
	layoutKey?: string;
	unchanged?: boolean;
	/** The status of an open comparison. */
	status?: HTMLElement;
	unchangedNote?: HTMLElement;
}

export class DiffView extends ItemView {
	private overview = new Overview();
	private initializedMode = false;
	private mode: ViewMode = "Continuous";
	private reviewParent: "Overview" | "Continuous" = "Overview";
	private activePath?: string;
	private queue?: string[];
	private collapsed = new Set<string>();
	private reviewPosition?: {section: FileSection; offset: number; target?: string};
	private continuousPosition?: (area: HTMLElement) => void;
	private sections = new Map<string, FileSection>();
	private filter = new ReviewFilter();
	/** The files that the filter shows in this view. */
	private shown = new Map<string, FileSection>();
	private filterTimer?: number;
	private bar?: ReviewBar;
	private lineWrapping = new Compartment();
	private wordLevelHighlighting: boolean;
	private reviewNavigation?: ReviewNavigation;
	private context: ReviewContext;
	private toolbar: DiffToolbar | null = null;
	/** In the first row, and in the empty tab. */
	private undoButtons: HTMLButtonElement[] = [];
	private applying = new Set<string>();
	private selectionAnchor?: FileSection;
	private omissionStatus?: HTMLElement;

	constructor(leaf: WorkspaceLeaf, private settings: ExternalDiffSettings, private matchingStatus: () => string = () => "",
		private saveDisplaySettings: () => Promise<void> = () => Promise.resolve(),
		private batchRename?: (paths: string[], action: BatchRenameAction) => void,
		private recordKeep?: RecordKeep, private keepHost?: () => KeepHost,
		private undoOffer?: () => UndoOffer | undefined) {
		super(leaf);
		this.context = settings.reviewContextLines;
		this.wordLevelHighlighting = settings.wordLevelHighlighting;
		this.scope = new Scope(this.app.scope);
		this.scope.register(["Mod"], "Enter", event => {
			const navigation = this.reviewNavigation;
			if (!this.settings.reviewShortcuts || !navigation || reviewKey(event) !== "ctrl/cmd+enter") return;
			const target = event.target as HTMLElement;
			if (target !== this.containerEl.ownerDocument.body && !this.contentEl.contains(target)) return;
			if (!event.repeat) this.keyboardDecision(navigation, "ctrl/cmd+enter", target);
			return false;
		});
	}

	/** Rebuild diffs only when the algorithm changes; preserve current content. */
	updateSettings(): void {
		const contextChanged = this.context !== this.settings.reviewContextLines;
		this.context = this.settings.reviewContextLines;
		const restore = contextChanged ? this.reviewNavigation?.rememberChange() : undefined;
		this.updateContrast();
		const algorithmChanged = this.wordLevelHighlighting !== this.settings.wordLevelHighlighting;
		this.wordLevelHighlighting = this.settings.wordLevelHighlighting;
		for (const [path, section] of this.sections) {
			if (!section.mergeView) continue;
			if (algorithmChanged) {
				if (!section.inline || section.inline.preview) this.createMergeView(path, section);
				continue;
			}
			if (contextChanged) applyContext(section.mergeView, this.context);
			for (const editor of [section.mergeView.a, section.mergeView.b]) {
				if (editor.lineWrapping === this.settings.wordWrap) continue;
				editor.dispatch({
					effects: this.lineWrapping.reconfigure(this.settings.wordWrap ? EditorView.lineWrapping : []),
				});
			}
			section.scrollbar?.refresh();
		}
		restore?.();
		this.reviewNavigation?.refresh();
	}

	private saveDisplay(): void {
		this.updateSettings();
		void this.saveDisplaySettings().catch(error => {
			new Notice(error instanceof Error ? error.message : "Drift cannot save the settings.");
		});
	}

	getViewType(): string {
		return DIFF_VIEW_TYPE;
	}

	private updateContrast(): void {
		this.containerEl.classList.toggle("drift-mark-words", this.settings.wordLevelHighlighting);
		this.containerEl.classList.toggle("diff-view-contrast",
			this.settings.wordLevelHighlighting && this.settings.contrastChangedText);
	}

	getDisplayText(): string {
		const count = this.sections.size;
		return count ? `Drift (${count})` : "Drift";
	}

	getIcon(): string {
		return "git-compare";
	}

	/** Check if the view has no file sections. */
	isEmpty(): boolean {
		return this.sections.size === 0;
	}

	private get scrollArea(): HTMLElement | null {
		return this.containerEl?.querySelector<HTMLElement>(".diff-view-scroll") ?? null;
	}

	/** Add or update a file's diff. */
	addFile(path: string, diff: PendingDiff): void {
		const restore = rememberPosition(this.scrollArea, this.sections);
		const previous = this.sections.get(path);
		if (previous) this.destroyMergeView(previous);
		this.sections.set(path, {diff, selected: previous?.selected, expanded: previous?.expanded ?? true, placed: previous?.placed, unchanged: previous?.unchanged, mergeView: null, mergeContainer: null});
		this.render(restore);
	}

	syncFiles(diffs: Map<string, PendingDiff>): void {
		const area = this.scrollArea;
		const restore = rememberPosition(area, this.sections);
		const keys = [...this.sections.keys()];
		const same = diffs.size === this.sections.size && [...diffs].every(([path, diff], index) => {
			const section = this.sections.get(path);
			return keys[index] === path && section?.diff === diff && (this.mode === "Overview" ?
				this.overview.current(diff) : section.layoutKey === this.layoutKey(path, diff));
		});
		// A new tab without files must still say that the list is empty.
		if (same && (diffs.size || this.contentEl.hasChildNodes())) {
			if (this.mode === "Overview") return;
			for (const [path, section] of this.sections) {
				this.updateReviewStatus(path);
				if (section.suggestions && !section.inline) renderRenameSuggestions(section.suggestions, section.diff, this.settings.trackFileRenames);
			}
			this.updateOmissions();
			if (area) restore?.(area);
			return;
		}
		const oldByPath = new Map(this.sections);
		const old = new Map([...this.sections].map(([path, section]) => [section.diff, {path, section}]));
		const moved = new Map<string, string>();
		this.sections.clear();
		for (const [path, diff] of diffs) {
			const prior = old.get(diff);
			const previous = prior?.section;
			if (prior && prior.path !== path) moved.set(prior.path, path);
			old.delete(diff);
			this.sections.set(path, previous ?? {diff, selected: oldByPath.get(path)?.selected, expanded: oldByPath.get(path)?.expanded ?? true, placed: oldByPath.get(path)?.placed, unchanged: oldByPath.get(path)?.unchanged, mergeView: null, mergeContainer: null});
		}
		for (const {section} of old.values()) this.destroyMergeView(section);
		if (this.activePath) this.activePath = moved.get(this.activePath) ?? this.activePath;
		if (this.queue && moved.size) this.queue = [...new Set(this.queue.map(path => moved.get(path) ?? path))];
		this.render(restore);
	}

	updateReviewStatus(path: string): void {
		const section = this.sections.get(path);
		if (!section) return;
		const diff = section.diff;
		if (this.mode === "Overview") {
			if (!this.overview.current(diff)) this.render();
			return;
		}
		if (section.openButton) {
			section.openButton.disabled = !(this.app.vault.getAbstractFileByPath(path) instanceof TFile);
			setTooltip(section.openButton, section.openButton.disabled ? cannotOpen : "Open file in new tab");
		}
		const unchanged = noContentChanges(diff);
		if (section.unchanged !== unchanged) {
			if (this.mode !== "Review" && (unchanged || section.unchanged === true)) section.expanded = !unchanged;
			section.unchanged = unchanged;
			if (section.mergeContainer?.isConnected) this.setExpanded(path, section, section.expanded);
		}
		section.unchangedNote?.toggle(unchanged);
		this.updateFileActions(path, section);
		section.reviewControls?.update(diff.conflicted, diff.missing, diff.deleted);
		// During initial layout, count the whole queue once after all headers exist.
		if (this.reviewNavigation) this.updateBulkCounts();
	}

	private updateFileActions(path: string, section: FileSection): void {
		const {diff} = section;
		const compact = !section.expanded && this.mode === "Continuous";
		if (compact) section.compact?.();
		const labels = reviewLabels(diff);
		const action = compact ? listAction(diff) : {text: labels.keep, hint: keepHint(diff)};
		if (section.suggestions) section.suggestions.className = `diff-view-rename-suggestions ${statusTone(reviewStatuses(diff)[0]!)}`;
		section.status?.toggle(!compact);
		if (section.status && !compact) {
			section.status.empty();
			renderStatus(section.status, diff);
		}
		if (section.acceptButton) {
			section.acceptButton.toggle(!!action.text);
			section.acceptButton.setText(action.text ?? "");
			section.acceptButton.title = action.hint;
		}
		if (section.rejectButton) {
			section.rejectButton.toggle(!!labels.restore);
			section.rejectButton.setText(labels.restore ?? "");
			section.rejectButton.title = restoreHint(diff);
		}
	}

	onOpen(): Promise<void> {
		this.registerDomEvent(this.containerEl.ownerDocument, "keydown", event => {
			const navigation = this.reviewNavigation;
			if (!navigation || !this.settings.reviewShortcuts || this.app.workspace.getActiveViewOfType(DiffView) !== this) return;
			const doc = this.containerEl.ownerDocument;
			if (event.target !== doc.body && !this.contentEl.contains(event.target as Node)) return;
			if (doc.querySelector(".modal-container, .menu, .suggestion-container")) return;
			const key = reviewKey(event);
			if (!key || key === "ctrl/cmd+enter" || (key === "escape" && this.mode !== "Review")) return;
			event.preventDefault();
			if (event.repeat) return;
			switch (key) {
				case "j": navigation.move(1); break;
				case "k": navigation.move(-1); break;
				case "n": navigation.jump(1); break;
				case "p": navigation.jump(-1); break;
				case "escape": this.switchMode(this.reviewParent); break;
				default: this.keyboardDecision(navigation, key, event.target as HTMLElement);
			}
		}, true);
		return Promise.resolve();
	}

	private keyboardDecision(navigation: ReviewNavigation, key: "a" | "r" | "ctrl/cmd+enter", target: HTMLElement): void {
		const path = navigation.currentPath();
		if (!path || this.applying.size) return;
		const section = this.sections.get(path);
		if (!section?.expanded || (target.closest(".cm-editor") && !section.mergeView?.b.dom.contains(target))) return;
		const {diff} = section;
		if (unresolvedRename(diff)) {
			if (key === "a") { if (section.inline) section.inline.decide(); else this.acceptFile(path); }
			return;
		}
		if (key === "r" && reviewLabels(diff).restore) this.confirmFile(path);
		else if (key === "a" && readyToKeep(diff)) void this.handleAccept(path);
		else if (key === "ctrl/cmd+enter" && diff.draftContent !== diff.newContent && !diff.missing && !diff.deleted && !diff.conflicted) this.acceptFile(path);
		else new Notice("This key does not work here. Use the buttons.");
	}

	private acceptFile(path: string, saveResult = false): void {
		const diff = this.sections.get(path)?.diff;
		if (!diff) return;
		if (unresolvedRename(diff)) { if (reviewLabels(diff).keep) answer(diff.onKeepRename?.()); return; }
		if (diff.conflicted && !diff.missing) { void diff.onReviewLatest(); return; }
		const saved = diff.savedDrafts?.length || diff.renameUndo && hasDraft({...diff, draftContent: diff.newContent});
		if (saveResult || (diff.missing || diff.deleted ? hasDraft(diff) : saved)) this.confirmFile(path, "accept", saveResult);
		else void this.handleAccept(path);
	}

	private confirmFile(path: string, operation: "restore" | "accept" = "restore", saveResult = false): void {
		const diff = this.sections.get(path)?.diff;
		if (!diff || unresolvedRename(diff)) return;
		const restore = operation === "restore";
		const labels = reviewLabels(diff);
		const action = restore ? labels.restore : saveResult ? "Restore new version" : labels.keep;
		if (!action) return;
		const decision = reviewDecision(diff);
		const destination = restore && diff.originalPath ? path + " → " + diff.originalPath : path;
		const edited = hasDraft(diff);
		const message = !restore ? saveResult ? "Drift creates the file again."
			: diff.missing || diff.deleted ? "Your edit will be lost." : "Your other saved edits will be lost."
			: renameOnly(diff) ? "The file gets its old name."
			: diff.created ? "The new file goes to the trash." + (edited ? " Your edit will be lost." : "")
			: `The new version${edited ? " and your edit" : ""} will be lost.`;
		new ConfirmActionModal(this.app, action + "?", destination + " — " + message, action, () => {
			const current = reviewDecision(diff);
			if (this.sections.get(path)?.diff !== diff || decision.some((v, i) => v !== current[i])) {
				new Notice("The file changed while this window was open. Compare again.");
				return;
			}
			if (restore) void this.handleReject(path);
			else void this.handleAccept(path, saveResult);
		}).open();
	}

	onClose(): Promise<void> {
		for (const section of this.sections.values()) {
			this.destroyMergeView(section);
		}
		this.sections.clear();
		return Promise.resolve();
	}

	private openFileMenu(button: HTMLElement, path: string, section: FileSection): void {
		const {diff} = section;
		const single = this.mode === "Review";
		const gone = !!(diff.missing || diff.deleted) && !unresolvedRename(diff);
		showFileMenu(button, {
			diff, move: section.inline,
			restoreNew: gone && diff.draftContent !== diff.oldContent ? () => this.acceptFile(path, true) : undefined,
			open: !single && this.app.vault.getAbstractFileByPath(path) instanceof TFile ? () => { void this.openReviewedFile(path, section); } : undefined,
			restore: section.expanded && this.mode !== "Overview" ? undefined : () => this.confirmFile(path),
			folder: this.mode === "Continuous" ? this.folderActions(path) : undefined,
		});
	}

	/** This view has no folder rows, so the folder actions are in the menu of each file. */
	private folderActions(path: string): {label: string; run: () => void}[] {
		const all = [...this.shown.keys()], folder = parentFolder(path), filtered = this.shown.size < this.sections.size;
		const own = folderFiles(all, path), tree = folderAndSubfolders(all, folder);
		const label = keepFolderLabel(planKeep(this.reviews(), own), filtered);
		return [
			...label ? [{label, run: () => this.keepFiles(own, filtered ? keepScopes.shownFolder(folder) : keepScopes.folder(folder))}] : [],
			...!filtered && tree.length > own.length ? [{label: keepTree, run: () => this.keepFiles(tree, keepScopes.tree(folder))}] : [],
		];
	}

	private reviews(): Map<string, PendingDiff> {
		return new Map([...this.sections].map(([path, {diff}]) => [path, diff]));
	}

	private openBulkMenu(button: HTMLElement, paths: string[], selectFolder?: () => void): void {
		const chosen = new Set(paths), entries = [...this.sections].filter(([path]) => chosen.has(path));
		const counts = summarizeReviews(entries.map(([, section]) => section.diff));
		showBulkMenu(button, {
			restorable: counts.restore,
			renames: entries.filter(([, {diff}]) => batchRenameSource(diff) && diff.renameCandidates?.length).map(([path]) => path),
			questions: entries.filter(([, {diff}]) => batchRenameSource(diff)).map(([path]) => path),
			answerRenames: (paths, action) => this.batchRename?.(paths, action),
			canExport: [...this.sections.values()].some(({diff}) => !unresolvedRename(diff) &&
				(diff.oldContent !== diff.draftContent || !!diff.deleted || !!diff.originalPath || !!diff.created)),
			restore: () => this.confirmRestoreAll(entries), selectFolder,
			exportDiff: () => {
				const {entries: files, omitted} = selectExportEntries([...this.sections].map(([path, section]) => [path, section.diff] as const));
				new ExportModal(this.app, files, this.settings.exportFilenameTemplate, this.settings.exportContextLines, this.settings.exportUnicodePaths, omitted).open();
			},
		});
	}

	/** The button is always there, so that it never moves another button. */
	private addUndo(parent: HTMLElement): void {
		const button = namedButton(parent, "history", "Undo keep", "drift-undo-keep");
		button.addEventListener("click", () => this.undoOffer?.()?.run());
		this.undoButtons.push(button);
		this.showUndo();
	}

	/** The button says which keep it will undo. */
	showUndo(): void {
		const offer = this.undoOffer?.();
		for (const button of this.undoButtons) {
			button.disabled = !offer;
			addTooltip(button, "Undo keep", offer ? `Put back ${offer.what}` : "There is no keep to undo.");
		}
	}

	private render(restore?: (area: HTMLElement) => void): void {
		const chosen = this.reviewNavigation?.chosen;
		if (this.reviewNavigation) this.removeChild(this.reviewNavigation);
		if (this.toolbar) this.removeChild(this.toolbar);
		this.omissionStatus = undefined;
		this.toolbar = null;
		this.reviewNavigation = undefined;
		this.updateContrast();
		const focused = this.containerEl.ownerDocument.activeElement as HTMLElement | null;
		const container = this.containerEl.children[1] as HTMLElement;
		container.empty();
		container.addClass("diff-view-container");
		if (!this.initializedMode && this.sections.size) {
			this.mode = initialMode(this.settings.defaultView, this.sections.size);
			this.initializedMode = true;
		}
		container.classList.toggle("drift-focused", this.mode === "Review");

		if (this.sections.size === 0) {
			container.createDiv({cls: "diff-view-empty", text: "All done. No files in the list."});
			this.addUndo(container.createDiv({cls: "drift-empty-actions"}));
			return;
		}

		if (this.mode === "Review" && this.queue && !this.queue.some(path => this.sections.has(path))) {
			this.mode = this.reviewParent;
			this.queue = undefined;
			container.removeClass("drift-focused");
		}
		this.shown = this.findShown();
		this.bar ??= new ReviewBar(this.filter, {
			choose: mode => this.switchMode(mode),
			filter: () => this.filterSoon(),
			rows: () => this.sections,
			undo: parent => this.addUndo(parent),
		});
		container.append(this.bar.el);
		this.bar.update(this.mode, this.reviewParent);
		this.showUndo();
		if (focused && this.bar.el.contains(focused)) focused.focus({preventScroll: true});
		if (this.mode === "Overview") {
			for (const section of this.sections.values()) this.releaseSection(section);
			this.toolbar = this.overview.render(container, this, this.sections, this.shown, {
				open: (path, queue) => { this.queue = queue; this.focusFile(path); },
				keep: (paths, scope) => this.keepFiles(paths, scope),
				folderMenu: (button, label, run) => showFolderMenu(button, label, run),
				fileMenu: (button, path) => {
					const section = this.sections.get(path);
					if (section) this.openFileMenu(button, path, section);
				},
				bulkMenu: (button, paths) => {
					this.openBulkMenu(button, paths);
				},
				accept: path => { void this.handleAccept(path, false, false); },
			});
			return;
		}
		const focusedMode = this.mode === "Review";
		const paths = this.queue?.filter(path => this.sections.has(path)) ?? [...this.shown.keys()];
		let row: ToolRow;
		if (focusedMode) {
			if (!this.activePath || !paths.includes(this.activePath)) this.activePath = paths[0];
			row = new ToolRow(container, undefined, button => this.openDisplay(button));
		} else {
			row = this.renderToolbar(container).row;
		}
		if (!paths.length) {
			for (const [path, section] of this.sections) { this.releaseSection(section); section.layoutKey = this.layoutKey(path, section.diff); }
			container.createDiv({cls: "diff-view-empty", text: "No files to show."});
			this.updateBulkCounts();
			return;
		}
		if (!focusedMode) for (const section of this.shown.values()) {
			if (!section.placed && this.shown.size > LARGE_REVIEW) section.expanded = false;
			section.placed = true;
		}
		const frame = container.createDiv({cls: "drift-scroll-frame"});
		const scrollArea = frame.createDiv({cls: "diff-view-scroll"});
		scrollArea.hide(); // One layout after all editors exist instead of one for each.

		for (const [path, section] of this.sections) {
			if (focusedMode ? path !== this.activePath : !this.shown.has(path)) {
				this.releaseSection(section);
				section.layoutKey = this.layoutKey(path, section.diff);
				continue;
			}
			const block = scrollArea.createDiv({cls: "diff-view-section", attr: {"data-path": path}});

			// Collapsible header
			const header = block.createDiv({cls: "diff-view-section-header"});
			section.header = header;
			const checkbox = header.createEl("input", {type: "checkbox", cls: "diff-view-select"});
			checkbox.checked = !!section.selected;
			section.checkbox = checkbox;
			checkbox.addEventListener("click", event => {
				const entries = [...this.shown.values()];
				const anchor = this.selectionAnchor && entries.indexOf(this.selectionAnchor);
				if (event.shiftKey && anchor !== undefined && anchor >= 0) {
					const index = entries.indexOf(section);
					for (const entry of entries.slice(Math.min(anchor, index), Math.max(anchor, index) + 1)) {
						entry.selected = checkbox.checked;
						if (entry.checkbox) entry.checkbox.checked = checkbox.checked;
					}
				} else {
					section.selected = checkbox.checked;
					this.selectionAnchor = section;
				}
				this.updateBulkCounts();
			});

			const left = header.createDiv({cls: "diff-view-section-left"});
			section.chevron = left.createSpan({cls: `diff-view-chevron ${section.expanded ? "is-expanded" : ""}`, text: "›"});
			const filename = left.createSpan({cls: "diff-view-filepath"});
			const candidate = !!section.diff.renameCandidates?.length && !!section.diff.onPreviewMove;
			header.classList.toggle("drift-has-move", candidate);
			if (candidate) {
				filename.createEl("strong", {text: path.split("/").pop()});
			} else if (section.diff.originalPath) {
				renamePaths(filename, section.diff.originalPath, path);
			} else renderFilename(filename, path);
			labelledBy(checkbox, filename);
			left.addEventListener("click", () => {
				if (focusedMode || !left.doc.getSelection()?.isCollapsed) return;
				const pinned = block.getBoundingClientRect().top < scrollArea.getBoundingClientRect().top;
				this.fold(path, section, !section.expanded);
				if (section.expanded || pinned) this.reviewNavigation?.align(block);
				if (section.expanded) this.reviewNavigation?.show(path);
			});
			section.status = header.createDiv({cls: "drift-status"});

			const actions = header.createDiv({cls: "diff-view-actions"});
			section.openButton = actions.createEl("button", {cls: "clickable-icon diff-view-btn-open", attr: {"aria-label": "Open file in new tab"}});
			setIcon(section.openButton, "external-link");
			section.openButton.addEventListener("click", () => { void this.openReviewedFile(path, section); });
			const rejectBtn = actions.createEl("button", {cls: "diff-view-btn diff-view-btn-reject"});
			const acceptBtn = actions.createEl("button", {cls: `diff-view-btn diff-view-btn-accept${focusedMode ? " mod-cta" : ""}`});

			section.acceptButton = acceptBtn;
			section.rejectButton = rejectBtn;
			section.compact = compactReview(left, path, section.diff, parent => this.overview.summary(parent, section.diff));
			moreButton(actions, "More actions", button => this.openFileMenu(button, path, section));
			section.unchangedNote = block.createDiv({cls: "diff-view-unchanged-note", text: "There is no difference now.", attr: {role: "status", "aria-live": "polite"}});
			this.updateReviewStatus(path);
			acceptBtn.addEventListener("click", e => {
				e.stopPropagation();
				if (!section.expanded && listAction(section.diff).review) left.click();
				else this.acceptFile(path);
			});
			rejectBtn.addEventListener("click", (e) => {
				e.stopPropagation();
				const {diff} = section;
				if (!unresolvedRename(diff)) this.confirmFile(path);
				else if (diff.missing || diff.deleted) diff.onKeepSeparate?.();
				else diff.onSeparateRenameTarget?.();
			});

			// One order in all views: the file, the question about the file, the titles of the columns, the text.
			// In One by one they are all in the header, so they stay on the screen.
			const noteArea = focusedMode ? header : block;
			const key = this.layoutKey(path, section.diff);
			if (candidate && section.inline && section.suggestions && section.mergeContainer && section.layoutKey === key) {
				noteArea.append(section.suggestions);
				block.append(section.mergeContainer);
				section.inline.attach(actions);
				this.setExpanded(path, section, focusedMode || section.expanded);
				continue;
			}
			section.suggestions = noteArea.createDiv({cls: "diff-view-rename-suggestions"});
			section.inline = undefined;
			if (!candidate && section.mergeContainer && section.layoutKey === key) block.appendChild(section.mergeContainer);
			else {
				this.destroyMergeView(section);
				section.mergeContainer = block.createDiv({cls: "diff-view-merge cm-s-obsidian mod-cm6"});
			}
			if (candidate) {
				const inline: InlineMove = new InlineMove(section.diff, section.suggestions, actions, () => {
					this.destroyMergeView(section);
					section.mergeContainer?.empty();
					this.showMove(path, section);
					this.reviewNavigation?.refresh();
				}, () => section.inline === inline && !!section.header?.isConnected && this.sections.get(path) === section);
				section.inline = inline;
				savedEdits(section.suggestions, section.diff);
				noteIcon(section.suggestions);
			} else renderRenameSuggestions(section.suggestions, section.diff, this.settings.trackFileRenames);
			section.layoutKey = key;
			if (section.reviewControls) {
				if (focusedMode) header.appendChild(section.reviewControls.head);
				else section.mergeContainer.prepend(section.reviewControls.head);
			}
			this.setExpanded(path, section, focusedMode || section.expanded);
		}
		scrollArea.show();
		this.updateBulkCounts();
		const active = this.activePath;
		const displayed = focusedMode && active ? new Map([[active, this.sections.get(active)!]]) : this.shown;
		this.reviewNavigation = this.addChild(new ReviewNavigation(scrollArea, displayed, path => {
			const section = this.sections.get(path);
			if (section) this.setExpanded(path, section, true);
		}, {files: row.position, changes: row.changes}, focusedMode && active ? {
			index: paths.indexOf(active), count: paths.length,
			go: index => { if (paths[index]) this.focusFile(paths[index]); },
		} : undefined, focusedMode ? undefined : chosen));
		if (restore) restore(scrollArea);
		else if (focusedMode) {
			const position = this.reviewPosition;
			const current = active && this.sections.get(active);
			if (position && current === position.section && position.target === current.inline?.target) {
				const resume = () => { if (scrollArea.isConnected) scrollArea.scrollTop = position.offset; };
				if (current.inline && !current.inline.preview) current.inline.onReady = resume;
				else resume();
			} else this.reviewNavigation.open(0, true);
			this.reviewPosition = undefined;
		}
		if (focused && container.contains(focused)) focused.focus({preventScroll: true});
	}

	private releaseSection(section: FileSection): void {
		if (!section.header && !section.mergeContainer) return;
		this.destroyMergeView(section);
		section.mergeContainer = null;
		section.header = section.checkbox = section.chevron = section.suggestions = undefined;
		section.acceptButton = section.openButton = section.rejectButton = undefined;
		section.compact = undefined;
		section.inline = undefined;
		section.status = section.unchangedNote = undefined;
	}

	private rememberContinuous(): void {
		if (this.mode === "Continuous") {
			const area = this.scrollArea;
			this.continuousPosition = rememberPosition(area, this.sections);
			this.collapsed = new Set([...this.sections].filter(([, section]) => !section.expanded).map(([path]) => path));
			this.activePath = this.reviewNavigation?.currentPath();
		}
	}

	private switchMode(mode: ViewMode): void {
		if (this.mode === "Review" && this.activePath) {
			const section = this.sections.get(this.activePath);
			if (section) this.reviewPosition = {section, offset: this.scrollArea?.scrollTop ?? 0, target: section.inline?.target};
		}
		if (mode === "Review" && this.mode === "Overview") {
			const paths = this.overview.paths;
			const path = this.activePath && paths.includes(this.activePath) ? this.activePath : paths[0];
			if (!path) { new Notice("No files to show."); return; }
			this.queue = paths;
			this.focusFile(path);
			return;
		}
		this.rememberContinuous();
		this.shown = new Map();
		if (mode === "Continuous") for (const [path, section] of this.sections) section.expanded = !this.collapsed.has(path) && !noContentChanges(section.diff);
		if (mode === "Review") this.reviewParent = "Continuous";
		this.mode = mode;
		this.queue = undefined;
		this.render(mode === "Continuous" ? this.continuousPosition : undefined);
		if (mode === "Continuous" && this.activePath) this.reviewNavigation?.show(this.activePath);
	}

	private focusFile(path: string): void {
		this.rememberContinuous();
		if (this.mode !== "Review") this.reviewParent = this.mode;
		this.activePath = path;
		this.mode = "Review";
		this.render();
	}

	private renderToolbar(container: HTMLElement): DiffToolbar {
		const toolbar = this.toolbar = this.addChild(new DiffToolbar(container, {
			open: "Show all comparisons", close: "Hide all comparisons",
			fold: (open, button) => {
				if (!open || this.shown.size <= LARGE_REVIEW) { this.foldAll(open); return; }
				const hidden = [...this.shown.values()].filter(section => !section.expanded).length;
				if (!hidden) return;
				new ConfirmActionModal(this.app, `Show ${count(hidden, "comparison")}?`,
					"This can be slow. You can also open files one at a time.",
					"Show comparisons", () => whileLoading(button, () => this.foldAll(true))).open();
			},
			select: () => { toggleSelection(this.sections, this.shown); this.showSelection(); },
			keep: files => this.keepFiles(files.paths, files.scope),
			compare: paths => { this.queue = paths; this.focusFile(paths[0]!); },
			menu: (button, paths) => this.openBulkMenu(button, paths, () => new ReviewFolderPicker(this.app, [...this.shown.keys()], chosen => {
				this.selectionAnchor = undefined;
				for (const [path, section] of this.sections) section.selected = chosen.includes(path);
				this.showSelection();
			}).open()),
			display: button => this.openDisplay(button),
		}));
		this.omissionStatus = container.createDiv({cls: "diff-view-review-status", attr: {"aria-live": "polite"}});
		this.updateOmissions();
		return toolbar;
	}

	private showSelection(): void {
		for (const section of this.sections.values()) if (section.checkbox) section.checkbox.checked = !!section.selected;
		this.updateBulkCounts();
	}

	private openDisplay(button: HTMLElement): void {
		showDisplayMenu(button, this.app, this.settings, () => this.saveDisplay());
	}

	/** While you look at a file, it stays on the screen, also if your edit changes its status. */
	private findShown(): Map<string, FileSection> {
		const stay = this.mode === "Overview" ? undefined : this.shown;
		return new Map([...this.sections].filter(([path, section]) => stay?.has(path) || this.filter.matches(path, section.diff)));
	}

	private filterChanged(): void {
		this.rememberContinuous();
		this.shown = new Map();
		this.overview.top();
		this.continuousPosition = undefined;
		if (this.mode === "Review") {
			const shown = this.findShown();
			// The files have the order of the view that you came from.
			const files = (this.reviewParent === "Overview" ? byFolder(shown) : [...shown]).map(([path]) => path);
			this.queue = files.length ? files : undefined;
		}
		this.render();
	}

	/** Typing can rebuild many comparisons, so wait for a short pause. The list is fast. */
	private filterSoon(): void {
		window.clearTimeout(this.filterTimer);
		if (this.mode === "Overview") this.filterChanged();
		else this.filterTimer = window.setTimeout(() => this.filterChanged(), 200);
	}

	/** A file that comes back must not stay behind the filter. */
	private ensureShown(path: string): void {
		const section = this.sections.get(path);
		if (!section || this.shown.has(path) || this.filter.matches(path, section.diff)) return;
		this.filter.clear();
		this.render();
	}

	private layoutKey(path: string, diff: PendingDiff): string {
		return JSON.stringify([path, diff.originalPath, diff.deleted, diff.deletionOnly, diff.created, renameOnly(diff), noContentChanges(diff), diff.renameCandidates, diff.savedDrafts?.length]);
	}

	private updateOmissions(): void {
		const matching = this.matchingStatus?.() ?? "";
		this.omissionStatus?.setText(matching);
		this.omissionStatus?.toggle(!!matching);
	}

	private foldAll(expanded: boolean): void {
		const area = this.scrollArea;
		const restore = rememberPosition(area, this.sections);
		// Each editor measures itself when created. Hide the list to avoid a full layout for every file.
		area?.hide();
		try { for (const [path, section] of this.shown) this.fold(path, section, expanded); }
		finally { area?.show(); }
		if (area) restore?.(area);
	}

	/** Free the editors of a file the reader collapses. The draft and its undo history stay in the review.
	 * Do not call this from an editor update: it would destroy the editor during its own transaction. */
	private fold(path: string, section: FileSection, expanded: boolean): void {
		this.setExpanded(path, section, expanded);
		if (!expanded && section.mergeView) this.destroyMergeView(section);
	}

	private setExpanded(path: string, section: FileSection, expanded: boolean): void {
		section.expanded = expanded;
		this.updateFileActions(path, section);
		this.reviewNavigation?.refresh();
		section.header?.classList.toggle("is-expanded", expanded);
		section.chevron?.classList.toggle("is-expanded", expanded);
		section.mergeContainer?.toggle(expanded);
		if (!expanded) return;
		if (section.inline) {
			section.inline.start();
			if (!section.mergeView) this.showMove(path, section);
		} else if (!section.mergeView) this.createMergeView(path, section);
		section.mergeView?.a.requestMeasure();
		section.mergeView?.b.requestMeasure();
		section.scrollbar?.refresh();
	}

	private showMove(path: string, section: FileSection): void {
		const move = section.inline?.preview;
		if (move && section.expanded && move.content !== section.diff.oldContent) this.createMergeView(path, section);
	}

	private destroyMergeView(section: FileSection): void {
		if (section.mergeView && !section.displaysDeletion && section.mergeView.b.state.doc.toString() === section.diff.draftContent) section.diff.editorState = section.mergeView.b.state;
		if (section.reviewControls) this.removeChild(section.reviewControls);
		section.reviewControls = undefined;
		if (section.scrollbar) this.removeChild(section.scrollbar);
		section.scrollbar = undefined;
		section.mergeView?.destroy();
		section.mergeView = null;
	}

	/** Create (or recreate) the MergeView for a section. */
	private createMergeView(path: string, section: FileSection): void {
		this.destroyMergeView(section);
		if (!section.mergeContainer) return;
		section.mergeContainer.empty();
		const move = section.inline?.preview;
		const readOnly = !!move || !!(section.diff.deleted && section.diff.deletionOnly);
		section.displaysDeletion = readOnly;
		if (move) {
			const labels = section.mergeContainer.createDiv({cls: "diff-view-review-labels"});
			labels.createSpan({text: "Old version"});
			labels.createSpan({text: "New version"});
		} else {
			section.reviewControls = this.addChild(new ReviewControls(section.mergeContainer,
				() => section.mergeView?.b));
			if (this.mode === "Review") section.header?.appendChild(section.reviewControls.head);
			if (renameOnly(section.diff)) {
				section.mergeContainer.createDiv({text: "Only the name changed.", cls: "diff-view-review-status"});
				this.updateReviewStatus(path);
				return;
			}
		}
		const syncScroll = createHorizontalScrollSync();
		const syncScrollEnabled = () => !this.settings.wordWrap;

		const syncA = (index: number) => {
			section.mergeView?.b.dispatch({effects: toggleFold.of(index)});
		};
		const syncB = (index: number) => {
			section.mergeView?.a.dispatch({effects: toggleFold.of(index)});
		};

		section.mergeView = new MergeView({
			a: {
				doc: section.diff.oldContent,
				extensions: [
					...foldUnchangedExtension(syncA),
					synchronizedScroll(syncScroll, () => section.mergeView?.b, syncScrollEnabled, () => section.scrollbar?.dom),
					EditorView.updateListener.of(() => section.scrollbar?.refresh()),
					lineNumbers(),
					currentChangeField,
					this.lineWrapping.of(this.settings.wordWrap ? EditorView.lineWrapping : []),
					EditorView.editable.of(false),
					EditorState.readOnly.of(true),
				],
			},
			b: {
				doc: move?.content ?? (readOnly ? "" : section.diff.draftContent),
				selection: readOnly ? undefined : section.diff.editorState?.selection,
				extensions: [
					history(),
					EditorView.editable.of(!readOnly),
					EditorState.readOnly.of(readOnly),
					EditorState.transactionFilter.of(tr => (readOnly || this.applying.has(path)) && tr.docChanged ? [] : tr),
					...(section.diff.editorState && !readOnly ? [historyField.init(() => section.diff.editorState!.field(historyField))] : []),
					keymap.of([...historyKeymap, ...defaultKeymap]),
					drawSelection(),
					EditorView.contentAttributes.of({"aria-label": move ? "New version" : editableVersion}),
					EditorView.updateListener.of(update => {
						if (move) { if (update.geometryChanged) this.reviewNavigation?.refresh(); return; }
						if (!section.displaysDeletion) section.diff.editorState = update.state;
						if (update.docChanged || update.geometryChanged) this.reviewNavigation?.refresh();
						if (update.docChanged) {
							section.diff.onDraftChange(update.state.doc.toString());
							// MergeView updates the other pane after this listener returns.
							const merge = section.mergeView;
							if (merge && this.context !== "full") {
								const typing = update.transactions.some(tr => tr.isUserEvent("input") || tr.isUserEvent("delete"));
								queueMicrotask(() => {
									if (section.mergeView !== merge || merge.b.state.doc !== update.state.doc) return;
									applyContext(merge, this.context, {typing});
									this.reviewNavigation?.refresh();
								});
							}
						}
						this.updateReviewStatus(path);
					}),
					...foldUnchangedExtension(syncB),
					synchronizedScroll(syncScroll, () => section.mergeView?.a, syncScrollEnabled, () => section.scrollbar?.dom),
					EditorView.updateListener.of(() => section.scrollbar?.refresh()),
					lineNumbers(),
					currentChangeField,
					this.lineWrapping.of(this.settings.wordWrap ? EditorView.lineWrapping : []),
				],
			},
			parent: section.mergeContainer,
			revertControls: readOnly ? undefined : "a-to-b",
			renderRevertControl: () => {
				const btn = createEl("button");
				btn.className = "diff-view-revert-btn";
				btn.textContent = "→";
				btn.setAttribute("aria-label", "Restore this part");
				return btn;
			},
			highlightChanges: true,
			gutter: false,
			diffConfig: {override: this.settings.wordLevelHighlighting ? wordDiff : lineDiff},
		});

		section.scrollbar = this.addChild(new DiffScrollbar(section.mergeContainer,
			section.mergeView, syncScrollEnabled, syncScroll));

		applyContext(section.mergeView, this.context);
		this.updateReviewStatus(path);
	}

	private async openReviewedFile(path: string, section: FileSection): Promise<void> {
		if (this.sections.get(path) !== section) return;
		const file = this.app.vault.getAbstractFileByPath(path);
		if (!(file instanceof TFile)) {
			this.updateReviewStatus(path);
			new Notice(cannotOpen);
			return;
		}
		try { await this.app.workspace.getLeaf("tab").openFile(file); }
		catch { new Notice(cannotOpen); }
	}

	/** Accept current state of editor B (includes any partial chunk reverts). */
	private async handleAccept(path: string, saveResult = false, advance = true, record = this.recordKeep): Promise<void> {
		const section = this.sections.get(path);
		if (!section || this.applying.has(path) || unresolvedRename(section.diff)) return;
		if ((section.diff.deleted || section.diff.missing) && !saveResult) {
			await this.keepDeletion(path, section, advance, record);
			return;
		}
		const content = section.mergeView
			? section.mergeView.b.state.doc.toString()
			: section.diff.draftContent;
		this.applying.add(path);
		try {
			const kept = this.recordKeep && !saveResult && content === section.diff.newContent &&
				this.app.vault.getAbstractFileByPath(path) instanceof TFile;
			const completed = noContentChanges(section.diff) ? await section.diff.onCloseUnchanged?.() : await section.diff.onAccept(content);
			if (completed && kept) record?.([section.diff]);
			if (completed && this.sections.get(path) === section) this.removeFile(path, advance);
		} finally {
			this.applying.delete(path);
		}
	}

	private async keepDeletion(path: string, section: FileSection, advance = true, record = this.recordKeep): Promise<void> {
		if (!await section.diff.onKeepDeletion()) return;
		record?.([section.diff]);
		if (this.sections.get(path) === section) this.removeFile(path, advance);
	}

	/** Reject changes for a file. */
	private async handleReject(path: string, advance = true): Promise<void> {
		const section = this.sections.get(path);
		if (!section || this.applying.has(path) || unresolvedRename(section.diff)) return;
		if (noContentChanges(section.diff)) { await this.handleAccept(path, false, advance); return; }
		this.applying.add(path);
		try {
			if (await section.diff.onReject() && this.sections.get(path) === section) this.removeFile(path, advance);
		} finally {
			this.applying.delete(path);
		}
	}

	/** Select the successor before the matcher publishes the updated review map. */
	advanceMove(path: string, remaining: Map<string, PendingDiff>): void {
		const order = this.queue ?? [...this.shown.keys()];
		const index = order.indexOf(path);
		const next = [...order.slice(index + 1), ...order.slice(0, index)].find(name => remaining.has(name));
		if (this.mode === "Review" && this.activePath === path) this.activePath = next;
		else if (this.mode === "Continuous" && this.reviewNavigation?.currentPath() === path && next) {
			queueMicrotask(() => { if (this.mode === "Continuous") this.showReview(next); });
		}
	}

	keepPosition(): KeepPosition {
		return {order: [...this.sections.keys()], mode: this.mode, parent: this.reviewParent, queue: this.queue?.slice()};
	}

	revealUndo(path: string, previous?: KeepPosition): void {
		if (!this.sections.has(path)) return;
		this.ensureShown(path);
		const mode = previous?.mode ?? this.mode;
		if (mode === "Overview") return;
		if (mode === "Review") {
			this.reviewPosition = undefined;
			this.queue = previous?.queue?.includes(path) ? previous.queue : undefined;
			this.reviewParent = previous?.parent ?? this.reviewParent;
			this.mode = "Review";
			this.focusFile(path);
		} else {
			if (this.mode !== "Continuous") this.switchMode("Continuous");
			this.showReview(path);
		}
	}

	showReview(path: string): void {
		this.ensureShown(path);
		if (this.mode !== "Continuous") {
			this.queue = undefined;
			this.focusFile(path);
		} else this.reviewNavigation?.open([...this.shown.keys()].indexOf(path));
	}

	private updateBulkCounts(): void {
		if (!this.toolbar || this.mode !== "Continuous") return;
		const files = bulkFiles(this.sections, this.shown);
		this.toolbar.update(files, planKeep(this.reviews(), files.paths), this.shown.size);
	}

	private confirmRestoreAll(entries: [string, FileSection][]): void {
		const counts = summarizeReviews(entries.map(([, section]) => section.diff));
		const approved = new Map(entries.map(([path, section]) => [path, {diff: section.diff, decision: reviewDecision(section.diff)}]));
		const {deleted, renamed, created, drafts} = counts;
		new ConfirmActionModal(this.app, `Restore old versions of ${count(counts.restore)}?`, [
			"The new versions will be lost.",
			deleted && `Deleted files that come back: ${deleted}`,
			renamed && `Files that get their old name: ${renamed}`,
			created && `New files that go to the trash: ${created}`,
			drafts && `Files with an edit in Drift that will be lost: ${drafts}`,
		].filter(line => typeof line === "string"), `Restore ${count(counts.restore)}`, () => { void this.handleRejectAll(approved); }).open();
	}

	/** Keep the files directly if the button already said everything. If not, show what will happen first. */
	private keepFiles(paths: string[], scope: KeepScope): void {
		if (!this.keepHost) return;
		const host = this.keepHost();
		const prepared = prepareKeep(host, paths.filter(path => host.reviews.get(path) === this.sections.get(path)?.diff));
		const {plan} = prepared;
		const run = async (plainOnly: boolean) => {
			const expected = plainOnly ? plan.files.length : keptPaths(plan).length;
			const closed = await prepared.run(plainOnly);
			if (closed < expected) new Notice(`Kept ${closed} of ${count(expected)}. The others changed. They stay in the list.`);
		};
		if (scope.ask || hasQuestions(plan)) {
			new KeepModal(this.app, scope, paths, prepared, host.reviews, plainOnly => { void run(plainOnly); }).open();
		} else void run(false);
	}

	/** Reject all files and close the diff view. */
	private async handleRejectAll(approved?: Map<string, {diff: PendingDiff; decision: readonly unknown[]}>): Promise<void> {
		for (const [path, section] of [...this.sections]) {
			if (approved && !approved.has(path)) continue;
			const expected = approved?.get(path);
			const current = approved && reviewDecision(section.diff);
			if (current && (!expected || expected.diff !== section.diff || expected.decision.some((value, index) => value !== current[index]))) continue;
			if (unresolvedRename(section.diff) || section.diff.conflicted && !section.diff.missing) continue;
			if (noContentChanges(section.diff)) continue;
			await this.handleReject(path, false);
		}
		new Notice(this.sections.size ? `Done. ${count(this.sections.size)} ${this.sections.size === 1 ? "stays" : "stay"} in the list.` : "Done.");
	}

	/** Remove a resolved file and re-render or close if empty. */
	removeFile(path: string, advance = false): void {
		const restore = rememberPosition(this.scrollArea, this.sections);
		const section = this.sections.get(path);
		const focused = this.mode === "Review" && this.activePath === path;
		const order = this.queue ?? [...this.shown.keys()];
		const next = !focused && advance && section?.expanded ? this.reviewNavigation?.successor(path) : undefined;
		if (section) this.destroyMergeView(section);
		this.sections.delete(path);
		if (this.sections.size === 0) {
			this.leaf.detach();
		} else if (focused) {
			const index = order.indexOf(path);
			const nextPath = [...order.slice(index + 1), ...order.slice(0, index)].find(name => this.sections.has(name));
			if (nextPath) this.focusFile(nextPath);
			else this.switchMode(this.reviewParent);
		} else {
			this.render(restore);
			if (next !== undefined) this.reviewNavigation?.open(next, true);
		}
	}
}
