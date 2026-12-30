import {contextSelect, updateContextSelect, type ReviewContext} from "./reviewContext";
import type {KeepPosition, RecordKeep, UndoOffer} from "./undoKeep";
import {Scope, Notice, ItemView, setIcon, setTooltip, TFile, WorkspaceLeaf} from "obsidian";
import {Change, MergeView} from "@codemirror/merge";
import {drawSelection, EditorView, keymap, lineNumbers} from "@codemirror/view";
import {defaultKeymap, history, historyField, historyKeymap} from "@codemirror/commands";
import {Compartment, EditorState} from "@codemirror/state";
import type {ExternalDiffSettings} from "./settings";
import {applyKeep, planKeep, type KeepHost} from "./keepAsIs";
import {keepHint, readyToKeep, reviewLabels, summarizeReviews, reviewDecision, type BulkScope} from "./reviewActions";
import {ConfirmActionModal} from "./ConfirmActionModal";
import {batchRenameSource, type BatchRenameAction} from "./renameBatch";
import {InlineMove} from "./inlineMove";
import type {MovePreview} from "./renameAssociationOperations";
import {renderRenameSuggestions} from "./renameSuggestions";
import {renamePaths, renderFilename} from "./renamePaths";
import {DiffToolbar, type DiffDisplaySetting} from "./diffToolbar";
import {selectExportEntries} from "./export/reviewEntries";
import {ExportModal} from "./export/ExportModal";
import {folderScopes, inFolder, ReviewFolderPicker, type FolderScope} from "./reviewFolders";
import type {RequestKeep} from "./keepAsIsModal";
import {reviewKey} from "./reviewKeys";
import {ReviewNavigation} from "./reviewNavigation";
import {Overview} from "./overview";
import {initialMode, reviewBar, reviewDisplay, whileLoading, type ViewMode} from "./viewModes";
import {alignSection, rememberPosition, visibleIndex} from "./reviewScroll";
import {DiffScrollbar} from "./diffScrollbar";
import {ReviewControls} from "./reviewControls";
import {hasDraft, unresolvedRename, renameOnly, noContentChanges, type ReviewSnapshot} from "./reviewDraft";
import {createHorizontalScrollSync, synchronizedScroll} from "./syncScroll";
import {patienceDiff} from "./patienceDiff";
import {compactReview, moreButton} from "./compactReview";
import {showBulkMenu, showFileMenu} from "./reviewMenus";
import {listAction} from "./reviewStatus";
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
	onKeepGroup?: (target?: string) => void;
	onShowReview?: (target: string) => void;
	onFindRename?: (target?: string) => void;
	onPreviewMove?: (target: string) => Promise<MovePreview>;
	onKeepMove?: (move: MovePreview, current: () => boolean) => Promise<void>;
	onConfirmRename?: (target: string, move?: MovePreview) => Promise<void>;
	onKeepSeparate?: () => void;
	onResumeMatching?: () => void;
	onUndoRename?: () => Promise<void>;
	onSavedDrafts?: () => void;
	onReviewRenameSource?: (source: string) => void;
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
	unchangedBadge?: HTMLElement;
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
	private lineWrapping = new Compartment();
	private wordLevelHighlighting: boolean;
	private reviewNavigation?: ReviewNavigation;
	private contextControl?: HTMLSelectElement;
	private context: ReviewContext;
	private toolbar: DiffToolbar | null = null;
	private applying = new Set<string>();
	private selectionAnchor?: FileSection;
	private omissionStatus?: HTMLElement;

	constructor(leaf: WorkspaceLeaf, private settings: ExternalDiffSettings, private matchingStatus: () => string = () => "",
		private saveDisplaySettings: () => Promise<void> = () => Promise.resolve(),
		private batchRename?: (paths: string[], action: BatchRenameAction) => void,
		private requestKeep?: RequestKeep, private recordKeep?: RecordKeep, private keepHost?: () => KeepHost,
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
		if (contextChanged && this.contextControl) updateContextSelect(this.contextControl, this.settings);
		this.contentEl?.querySelectorAll<HTMLElement>("[data-drift-setting]").forEach(button => {
			button.setAttribute("aria-pressed", String(this.settings[button.dataset.driftSetting as DiffDisplaySetting]));
		});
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

	private toggleDisplaySetting(key: DiffDisplaySetting): void {
		this.settings[key] = !this.settings[key];
		this.saveDisplay();
	}

	private saveDisplay(): void {
		this.updateSettings();
		void this.saveDisplaySettings().catch(error => {
			new Notice(error instanceof Error ? error.message : "Could not save display settings.");
		});
	}

	getViewType(): string {
		return DIFF_VIEW_TYPE;
	}

	private updateContrast(): void {
		this.containerEl.classList.toggle("diff-view-contrast",
			this.settings.wordLevelHighlighting && this.settings.contrastChangedText);
	}

	getDisplayText(): string {
		const count = this.sections.size;
		return count ? `Diffs (${count})` : "External Diffs";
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
		if (same) {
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
			setTooltip(section.openButton, section.openButton.disabled ? "File missing. Restore or link it before opening." : "Open file in new tab");
		}
		const unchanged = noContentChanges(diff);
		if (section.unchanged !== unchanged) {
			if (this.mode !== "Review" && (unchanged || section.unchanged === true)) section.expanded = !unchanged;
			section.unchanged = unchanged;
			if (section.mergeContainer?.isConnected) this.setExpanded(path, section, section.expanded);
		}
		section.unchangedNote?.toggle(unchanged);
		section.unchangedNote?.setText(diff.returnedToOriginal
			? "This file changed earlier, then returned to the saved original. No content changes remain."
			: "No changes remain. The current file contents match the saved original.");
		this.updateFileActions(path, section);
		section.reviewControls?.update(diff.conflicted, diff.missing, diff.deleted);
		// During initial layout, count the whole queue once after all headers exist.
		if (this.reviewNavigation) this.updateBulkCounts();
	}

	private updateFileActions(path: string, section: FileSection): void {
		const {diff} = section;
		const compact = !section.expanded && this.mode === "Continuous";
		const action = listAction(diff);
		const review = compact && action.review;
		if (compact) section.compact?.();
		const linked = unresolvedRename(diff);
		if (section.acceptButton) {
			section.acceptButton.disabled = !compact && linked && !diff.onKeepGroup;
			section.acceptButton.classList.toggle("diff-keep-group", !compact && linked);
		}
		section.unchangedBadge?.toggle(!compact && noContentChanges(diff));
		section.rejectButton?.toggle(!linked && !noContentChanges(diff));
		const labels = reviewLabels(diff);
		section.acceptButton?.setText(review ? action.text : linked ? "Close linked reviews without deciding…" : labels.keep);
		section.rejectButton?.setText(labels.restore);
		if (section.acceptButton) section.acceptButton.title = review ? action.hint : linked
			? "Close both sides of the possible rename. Drift does not record a rename."
			: diff.deleted ? `Leave ${path} deleted and close its review. Other files are not changed.` : keepHint(diff);
		if (section.rejectButton) section.rejectButton.title = diff.deleted ? `Restore the saved original at ${path}. Other files are not changed.` : labels.restore;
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
				case "s": navigation.skip(); break;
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
			if (key === "a") { if (section.inline) section.inline.decide(); else diff.onKeepGroup?.(); }
			return;
		}
		if (key === "r") { this.confirmFile(path); return; }
		if (key === "a" && readyToKeep(diff)) void this.handleAccept(path);
		else if (key === "ctrl/cmd+enter" && diff.draftContent !== diff.newContent && !diff.missing && !diff.deleted && !diff.conflicted) this.acceptFile(path);
		else new Notice("Use the file actions to review this decision.");
	}

	private acceptFile(path: string, saveResult = false): void {
		const diff = this.sections.get(path)?.diff;
		if (!diff) return;
		if (unresolvedRename(diff)) { diff.onKeepGroup?.(); return; }
		if (saveResult || (diff.deleted && (hasDraft(diff) || diff.conflicted)) || (diff.missing && !diff.deleted) || diff.savedDrafts?.length ||
			(diff.renameUndo && hasDraft({...diff, draftContent: diff.newContent}))) {
			this.confirmFile(path, "accept", saveResult);
		} else void this.handleAccept(path);
	}

	private confirmFile(path: string, operation: "restore" | "accept" = "restore", saveResult = false): void {
		const diff = this.sections.get(path)?.diff;
		if (!diff || unresolvedRename(diff) || noContentChanges(diff)) return;
		const restore = operation === "restore";
		const labels = reviewLabels(diff);
		const action = restore ? labels.restore : saveResult ? "Restore result" : labels.keep;
		const decision = reviewDecision(diff);
		const destination = restore && diff.originalPath ? path + " → " + diff.originalPath : path;
		const message = restore ? "This changes the file and discards any drafts."
			: saveResult || (diff.missing && !diff.deleted) ? "This recreates the file and closes the review."
			: diff.deleted ? "Keeping the deletion discards the saved comparison and any drafts. The file remains deleted."
			: "Closing this review discards saved alternatives.";
		new ConfirmActionModal(this.app, action + "?", destination + " — " + message, action, () => {
			const current = reviewDecision(diff);
			if (this.sections.get(path)?.diff !== diff || decision.some((v, i) => v !== current[i])) {
				new Notice("Review changed. Check it again before continuing.");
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

	private openFileMenu(button: HTMLElement, path: string, section: FileSection, folders: FolderScope[], expand?: () => void): void {
		const {diff} = section;
		const extra: [string, () => void][] = [];
		if (diff.deleted && !diff.deletionOnly && !unresolvedRename(diff)) extra.push(["Restore result…", () => this.acceptFile(path, true)]);
		if (diff.missing && !diff.deleted) extra.push(["Discard review…", () => new ConfirmActionModal(this.app, "Discard missing-file review?",
			"This removes the saved comparison and draft. It does not change files.", "Discard review", () => { void this.keepDeletion(path, section); }).open()]);
		const single = this.mode === "Review";
		showFileMenu(button, {
			diff, extra, folders, move: section.inline,
			open: !single && this.app.vault.getAbstractFileByPath(path) instanceof TFile ? () => { void this.openReviewedFile(path, section); } : undefined,
			expand: section.expanded && this.mode !== "Overview" ? undefined : expand,
			restore: single ? undefined : () => this.confirmFile(path),
			keepFolder: scope => this.requestKeep?.(scope.paths, scope.question),
		});
	}

	private openBulkMenu(button: HTMLElement, entries: [string, FileSection][], scope: BulkScope): void {
		const counts = summarizeReviews(entries.map(([, section]) => section.diff));
		const paths = entries.map(([path]) => path);
		showBulkMenu(button, {
			scope, count: entries.length, unchanged: counts.unchanged, restorable: counts.restore,
			canExport: [...this.sections.values()].some(({diff}) => !unresolvedRename(diff) &&
				(diff.oldContent !== diff.draftContent || !!diff.deleted || !!diff.originalPath || !!diff.created)),
			closeUnchanged: () => { void this.handleAcceptAll(paths, true); },
			closeAll: () => this.requestKeep?.(paths, `Close ${scope} reviews without deciding?`),
			restore: () => this.confirmRestoreAll(entries, scope),
			exportDiff: () => {
				const {entries: files, omitted} = selectExportEntries([...this.sections].map(([path, section]) => [path, section.diff] as const));
				new ExportModal(this.app, files, this.settings.exportFilenameTemplate, this.settings.exportContextLines, this.settings.exportUnicodePaths, omitted).open();
			},
		});
	}

	/** Refresh the undo bar. It stays below the list, so that the list does not move under the pointer. */
	showUndo(): void {
		const container = this.containerEl.children[1] as HTMLElement;
		container.querySelector(".drift-undo-bar")?.remove();
		const offer = this.undoOffer?.();
		if (!offer || !this.sections.size) return;
		const bar = container.createDiv({cls: "drift-undo-bar", attr: {role: "status"}});
		bar.createSpan({text: `Closed ${offer.count} ${offer.count === 1 ? "review" : "reviews"}.`});
		const button = bar.createEl("button", {cls: "diff-view-btn", text: "Undo"});
		button.title = "Open these reviews again. You have one minute.";
		button.addEventListener("click", () => { button.disabled = true; offer.run(); });
	}

	private render(restore?: (area: HTMLElement) => void): void {
		this.renderMode(restore);
		this.showUndo();
	}

	private renderMode(restore?: (area: HTMLElement) => void): void {
		if (this.reviewNavigation) this.removeChild(this.reviewNavigation);
		if (this.toolbar) this.removeChild(this.toolbar);
		this.omissionStatus = undefined;
		this.toolbar = null;
		this.contextControl = undefined;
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
			container.createDiv({cls: "diff-view-empty", text: "No pending changes."});
			return;
		}

		if (this.mode === "Review" && this.queue && !this.queue.some(path => this.sections.has(path))) {
			this.mode = this.reviewParent;
			this.queue = undefined;
			container.removeClass("drift-focused");
		}
		const bar = reviewBar(container, this.mode, this.reviewParent, mode => this.switchMode(mode));
		if (this.mode === "Overview") {
			for (const section of this.sections.values()) this.releaseSection(section);
			this.overview.render(container, bar, this.sections, {
				open: (path, queue) => { this.queue = queue; this.focusFile(path); },
				keepFolder: scope => this.requestKeep?.(scope.paths, scope.question),
				keepReady: paths => { void this.handleAcceptAll(paths); },
				fileMenu: (button, path, folders) => {
					const section = this.sections.get(path);
					if (section) this.openFileMenu(button, path, section, folders);
				},
				bulkMenu: (button, paths, scope) => {
					const chosen = new Set(paths);
					this.openBulkMenu(button, [...this.sections].filter(([path]) => chosen.has(path)), scope);
				},
				accept: path => { void this.handleAccept(path, false, false); },
			});
			if (focused?.matches(".drift-overview-tools input")) {
				const search = container.querySelector<HTMLInputElement>(".drift-overview-tools input");
				search?.focus({preventScroll: true});
				search?.setSelectionRange((focused as HTMLInputElement).selectionStart, (focused as HTMLInputElement).selectionEnd);
			}
			return;
		}
		const focusedMode = this.mode === "Review";
		const paths = this.queue?.filter(path => this.sections.has(path)) ?? [...this.sections.keys()];
		this.contextControl = contextSelect(bar, this.app, this.settings, () => this.saveDisplay());
		reviewDisplay(bar, this.settings, key => this.toggleDisplaySetting(key));
		if (focusedMode) {
			if (!this.activePath || !paths.includes(this.activePath)) this.activePath = paths[0];
		} else this.renderToolbar(container);
		if (!focusedMode) for (const section of this.sections.values()) {
			if (!section.placed && this.sections.size > LARGE_REVIEW) section.expanded = false;
			section.placed = true;
		}
		const frame = container.createDiv({cls: "drift-scroll-frame"});
		const scrollArea = frame.createDiv({cls: "diff-view-scroll"});
		scrollArea.hide(); // One layout after all editors exist instead of one for each.

		for (const [path, section] of this.sections) {
			if (focusedMode && path !== this.activePath) {
				this.releaseSection(section);
				section.layoutKey = this.layoutKey(path, section.diff);
				continue;
			}
			const block = scrollArea.createDiv({cls: "diff-view-section"});

			// Collapsible header
			const header = block.createDiv({cls: "diff-view-section-header"});
			section.header = header;
			const checkbox = header.createEl("input", {type: "checkbox", cls: "diff-view-select", attr: {"aria-label": `Select ${path}`}});
			checkbox.checked = !!section.selected;
			section.checkbox = checkbox;
			checkbox.addEventListener("click", event => {
				const entries = [...this.sections.values()];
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
				filename.createSpan({cls: "drift-move-badge", text: "Possible rename"});
			} else if (section.diff.originalPath) {
				renamePaths(filename, section.diff.originalPath, path);
			} else renderFilename(filename, path);
			setTooltip(filename, section.diff.originalPath ? `${section.diff.originalPath} → ${path}` : path, {placement: "bottom"});
			left.addEventListener("click", () => {
				if (focusedMode || !left.doc.getSelection()?.isCollapsed) return;
				const pinned = block.getBoundingClientRect().top < scrollArea.getBoundingClientRect().top;
				this.fold(path, section, !section.expanded);
				if (section.expanded || pinned) alignSection(scrollArea, block);
			});
			section.unchangedBadge = header.createSpan({text: "Unchanged", cls: "diff-view-unchanged-badge"});

			const actions = header.createDiv({cls: "diff-view-actions"});
			section.openButton = actions.createEl("button", {cls: "clickable-icon diff-view-btn-open", attr: {"aria-label": "Open file in new tab"}});
			setIcon(section.openButton, "external-link");
			section.openButton.addEventListener("click", () => { void this.openReviewedFile(path, section); });
			const rejectBtn = actions.createEl("button", {cls: "diff-view-btn diff-view-btn-reject", text: "Restore original"});
			const acceptBtn = actions.createEl("button", {cls: "diff-view-btn diff-view-btn-accept", text: "Keep current"});

			section.acceptButton = acceptBtn;
			section.rejectButton = rejectBtn;
			section.compact = compactReview(left, path, section.diff, parent => this.overview.summary(parent, section.diff));
			moreButton(actions, `More actions for ${path}`, button => {
				const paths = [...this.sections.keys()];
				this.openFileMenu(button, path, section, folderScopes(paths, path), focusedMode ? undefined : () => left.click());
			});
			section.unchangedNote = block.createDiv({cls: "diff-view-unchanged-note", attr: {role: "status", "aria-live": "polite"}});
			this.updateReviewStatus(path);
			acceptBtn.addEventListener("click", e => {
				e.stopPropagation();
				if (!section.expanded && listAction(section.diff).review) left.click();
				else this.acceptFile(path);
			});
			rejectBtn.addEventListener("click", (e) => { e.stopPropagation(); this.confirmFile(path); });

			const key = this.layoutKey(path, section.diff);
			if (candidate && section.inline && section.suggestions && section.mergeContainer && section.layoutKey === key) {
				block.append(section.suggestions, section.mergeContainer);
				section.inline.attach(actions);
				this.setExpanded(path, section, focusedMode || section.expanded);
				continue;
			}
			section.suggestions = block.createDiv({cls: "diff-view-rename-suggestions"});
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
				if (section.diff.savedDrafts?.length) {
					const saved = section.suggestions.createEl("button", {text: `Saved drafts… (${section.diff.savedDrafts.length})`});
					saved.addEventListener("click", () => section.diff.onSavedDrafts?.());
				}
			} else renderRenameSuggestions(section.suggestions, section.diff, this.settings.trackFileRenames);
			section.layoutKey = key;
			if (section.reviewControls) {
				if (focusedMode) header.appendChild(section.reviewControls.labels);
				else section.mergeContainer.prepend(section.reviewControls.labels);
			}
			this.setExpanded(path, section, focusedMode || section.expanded);
		}
		scrollArea.show();
		this.updateBulkCounts();
		const active = this.activePath;
		const displayed = focusedMode && active ? new Map([[active, this.sections.get(active)!]]) : this.sections;
		this.reviewNavigation = this.addChild(new ReviewNavigation(scrollArea, displayed, path => {
			const section = this.sections.get(path);
			if (section) this.setExpanded(path, section, true);
		}, focusedMode && active ? {
			index: paths.indexOf(active), count: paths.length,
			go: index => { if (paths[index]) this.focusFile(paths[index]); },
		} : undefined));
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
		section.unchangedBadge = section.unchangedNote = undefined;
	}

	private rememberContinuous(): void {
		if (this.mode === "Continuous") {
			const area = this.scrollArea;
			this.continuousPosition = rememberPosition(area, this.sections);
			this.collapsed = new Set([...this.sections].filter(([, section]) => !section.expanded).map(([path]) => path));
			if (area) this.activePath = [...this.sections.keys()][visibleIndex(area, [...this.sections.values()])];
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
			if (!path) { new Notice("No matching reviews."); return; }
			this.queue = paths;
			this.focusFile(path);
			return;
		}
		this.rememberContinuous();
		if (mode === "Continuous") for (const [path, section] of this.sections) section.expanded = !this.collapsed.has(path) && !noContentChanges(section.diff);
		if (mode === "Review") this.reviewParent = "Continuous";
		this.mode = mode;
		this.queue = undefined;
		this.render(mode === "Continuous" ? this.continuousPosition : undefined);
		if (mode === "Continuous" && !this.continuousPosition && this.activePath) {
			const block = this.sections.get(this.activePath)?.header?.parentElement;
			if (block && this.scrollArea) alignSection(this.scrollArea, block);
		}
	}

	private focusFile(path: string): void {
		this.rememberContinuous();
		if (this.mode !== "Review") this.reviewParent = this.mode;
		this.activePath = path;
		this.mode = "Review";
		this.render();
	}

	private renderToolbar(container: HTMLElement): void {
		this.toolbar = this.addChild(new DiffToolbar(container, this.sections.size > 1,
			(value, button) => {
				if (!value || this.sections.size <= LARGE_REVIEW) { this.foldAll(value); return; }
				const count = [...this.sections.values()].filter(section => !section.expanded).length;
				if (!count) return;
				new ConfirmActionModal(this.app, `Expand ${count} ${count === 1 ? "comparison" : "comparisons"}?`,
					"This can be slow and use a lot of memory. You can also expand files one at a time.",
					"Continue", () => whileLoading(button, () => this.foldAll(true))).open();
			}, () => {
				const paths = this.bulkEntries().filter(([, section]) => !readyToKeep(section.diff)).map(([path]) => path);
				if (paths[0]) { this.queue = paths; this.focusFile(paths[0]); }
			}, () => { void this.handleAcceptAll(); }, button => {
				const entries = this.bulkEntries();
				this.openBulkMenu(button, entries, entries.some(([, section]) => section.selected) ? "selected" : "all");
			}, () => {
				const selectAll = ![...this.sections.values()].every(section => section.selected);
				for (const section of this.sections.values()) {
					section.selected = selectAll;
					if (section.checkbox) section.checkbox.checked = selectAll;
				}
				this.updateBulkCounts();
			}, this.batchRename && {
				confirm: () => this.openRenameBatch("confirm"), separate: () => this.openRenameBatch("separate"),
			}, () => new ReviewFolderPicker(this.app, this.sections.keys(), folder => {
				this.selectionAnchor = undefined;
				for (const [path, section] of this.sections) {
					section.selected = inFolder(path, folder);
					if (section.checkbox) section.checkbox.checked = section.selected;
				}
				this.updateBulkCounts();
			}).open()));

		this.omissionStatus = container.createDiv({cls: "diff-view-review-status", attr: {"aria-live": "polite"}});
		this.updateOmissions();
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
		try { for (const [path, section] of this.sections) this.fold(path, section, expanded); }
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
			labels.createSpan({text: "Original"});
			labels.createSpan({text: "Destination on disk"});
		} else {
			section.reviewControls = this.addChild(new ReviewControls(section.mergeContainer,
				() => section.mergeView?.b, section.diff.onReviewLatest));
			if (this.mode === "Review") section.header?.appendChild(section.reviewControls.labels);
			if (renameOnly(section.diff)) {
				section.mergeContainer.createDiv({text: "No content changes.", cls: "diff-view-review-status"});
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
					EditorView.contentAttributes.of({"aria-label": move ? "Destination on disk" : "Result, editable draft"}),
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
					this.lineWrapping.of(this.settings.wordWrap ? EditorView.lineWrapping : []),
				],
			},
			parent: section.mergeContainer,
			revertControls: readOnly ? undefined : "a-to-b",
			renderRevertControl: () => {
				const btn = createEl("button");
				btn.className = "diff-view-revert-btn";
				btn.textContent = "→";
				btn.title = "Restore original block";
				btn.setAttribute("aria-label", "Restore original block");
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
			new Notice("The file is missing. Restore or link it before opening.");
			return;
		}
		try { await this.app.workspace.getLeaf("tab").openFile(file); }
		catch { new Notice("Could not open the file. The review remains open."); }
	}

	/** Accept current state of editor B (includes any partial chunk reverts). */
	private async handleAccept(path: string, saveResult = false, advance = true, record = this.recordKeep): Promise<void> {
		const section = this.sections.get(path);
		if (!section || this.applying.has(path) || unresolvedRename(section.diff)) return;
		if (section.diff.deleted && !saveResult) {
			await this.keepDeletion(path, section, advance, record);
			return;
		}
		const content = section.mergeView
			? section.mergeView.b.state.doc.toString()
			: section.diff.draftContent;
		this.applying.add(path);
		try {
			const kept = this.recordKeep && !section.diff.missing && !section.diff.deleted && content === section.diff.newContent &&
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
		if (section.diff.deleted) record?.([section.diff]);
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
		const order = this.queue ?? [...this.sections.keys()];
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
		if (this.mode !== "Continuous") {
			this.queue = undefined;
			this.focusFile(path);
		} else this.reviewNavigation?.open([...this.sections.keys()].indexOf(path));
	}

	private openRenameBatch(action: BatchRenameAction): void {
		const paths = [...this.sections].filter(([, section]) => section.selected && batchRenameSource(section.diff)).map(([path]) => path);
		if (paths.length) this.batchRename?.(paths, action);
	}

	private updateBulkCounts(): void {
		if (!this.toolbar) return;
		this.toolbar?.setRenameCount([...this.sections.values()].filter(section => section.selected && batchRenameSource(section.diff)).length);
		const selected = [...this.sections.values()].filter(section => section.selected).length;
		this.toolbar?.setCounts(summarizeReviews(this.bulkEntries().map(([, section]) => section.diff)), selected, this.sections.size);
	}

	private bulkEntries(): [string, FileSection][] {
		const entries = [...this.sections];
		return entries.some(([, section]) => section.selected) ? entries.filter(([, section]) => section.selected) : entries;
	}

	private confirmRestoreAll(entries: [string, FileSection][], scope: BulkScope): void {
		const counts = summarizeReviews(entries.map(([, section]) => section.diff));
		const approved = new Map(entries.map(([path, section]) => [path, {diff: section.diff, decision: reviewDecision(section.diff)}]));
		new ConfirmActionModal(this.app, `Restore ${scope} originals?`,
			`Restore ${counts.restore} files to their original contents and paths. This includes ${counts.deleted} deleted files, ${counts.renamed} renames, and ${counts.created} new files to move to trash. ${counts.drafts} edited drafts will be discarded. ${counts.unresolved + counts.conflicts} unresolved or unavailable reviews are excluded.`,
			"Restore originals", () => { void this.handleRejectAll(approved); }).open();
	}

	/** Verify the scoped batch against disk, then refresh once and record a single Undo. */
	private async handleAcceptAll(paths = this.bulkEntries().map(([path]) => path), unchangedOnly = false): Promise<void> {
		const eligible = paths.filter(path => {
			const diff = this.sections.get(path)?.diff;
			return diff && (unchangedOnly ? noContentChanges(diff) : readyToKeep(diff));
		});
		if (!eligible.length || !this.keepHost) return;
		const host = this.keepHost();
		const groups = planKeep(host, eligible).filter(group => group.files.length === 1 &&
			group.reviews.every(({path, review}) => this.sections.get(path)?.diff === review));
		const closed = await applyKeep(host, groups);
		if (closed < eligible.length) new Notice(`Closed ${closed} of ${eligible.length}. Check the remaining reviews for changes.`);
	}

	/** Reject all files and close the diff view. */
	private async handleRejectAll(approved?: Map<string, {diff: PendingDiff; decision: readonly unknown[]}>): Promise<void> {
		let skipped = 0;
		for (const [path, section] of [...this.sections]) {
			if (approved && !approved.has(path)) continue;
			const expected = approved?.get(path);
			const current = approved && reviewDecision(section.diff);
			if (current && (!expected || expected.diff !== section.diff || expected.decision.some((value, index) => value !== current[index]))) { skipped++; continue; }
			if (unresolvedRename(section.diff) || section.diff.conflicted && !section.diff.missing) { skipped++; continue; }
			if (noContentChanges(section.diff)) continue;
			await this.handleReject(path, false);
		}
		new Notice(`Restoration finished. ${skipped} unresolved reviews skipped; ${this.sections.size} reviews remain open, including any failed operations.`);
	}

	/** Remove a resolved file and re-render or close if empty. */
	removeFile(path: string, advance = false): void {
		const restore = rememberPosition(this.scrollArea, this.sections);
		const section = this.sections.get(path);
		const focused = this.mode === "Review" && this.activePath === path;
		const order = this.queue ?? [...this.sections.keys()];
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
