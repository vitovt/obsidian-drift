import {reviewLifecycle} from "./folderPolicies";
import {TFile, type TAbstractFile, type Vault} from "obsidian";
import type {PendingDiff} from "./DiffView";
import type {ExternalDiffSettings} from "./settings";
import {associationPreview, AssociationChoiceError, planAssociation, rebuildRenameSources} from "./renameAssociation";
import type {RecordKeep} from "./undoKeep";
import {fileGone, type MovePreview, RenameAssociationOperations, RenameContentChangedError, type AssociationOptions} from "./renameAssociationOperations";
import {fingerprint, similarity, MAX_MATCH_TEXT, type Fingerprint} from "./renameSimilarity";
import {moveRenameCandidates} from "./renameCandidateMoves";

const MAX_CANDIDATES = 128;
const MAX_TEXT = 2 * 1024 * 1024;
const RETENTION_MS = 30 * 60 * 1000;
interface Candidate {text: string; print?: Fingerprint | null; observed: number}
interface Host {
	vault: Vault;
	settings: ExternalDiffSettings;
	reviews: Map<string, PendingDiff>;
	baselines: Map<string, string>;
	changed(): void;
	busy(path: string): boolean;
	createReview(path: string, oldContent: string, newContent: string): PendingDiff;
}

/** Event-only candidate collection; no vault scan and no automatic associations. */
export class RenameMatcher {
	private created = new Map<string, Candidate>();
	private timer: number | undefined;
	private generation = 0;
	private disposed = false;
	private sources = new Map<PendingDiff, Fingerprint | null>();
	private nextSource = 0;
	status = "";
	private limited = false;
	private associations: RenameAssociationOperations;
	constructor(private host: Host) {
		this.associations = new RenameAssociationOperations(host,
			path => { this.created.delete(path); this.schedule(); },
			(path, current) => { this.observe(path, current, true); this.schedule(); });
	}

	previewMove(source: PendingDiff, path: string) { return this.associations.previewMove(source, path); }
	keepMove(move: MovePreview, record: RecordKeep, current: () => boolean) {
		return this.associations.keepMove(move, record, current);
	}

	/** These files are the answer for one missing file. Do not suggest them for another one. */
	matched(paths: string[]): void {
		for (const path of paths) this.created.delete(path);
		this.schedule();
	}

	preview(diff: PendingDiff, path: string) { return associationPreview(diff, this.host.reviews.get(path)); }

	observe(path: string, text: string, created = false): void {
		if (this.disposed || !this.host.settings.enabled || !this.host.settings.trackFileRenames) return;
		if (!reviewLifecycle(path, this.host.settings)) return;
		if (!created && !this.created.has(path)) return;
		const previous = this.created.get(path);
		if (text.length > MAX_MATCH_TEXT) { this.limited = true; this.created.delete(path); this.schedule(); return; }
		this.created.delete(path);
		this.created.set(path, {text, print: previous?.text === text ? previous.print : undefined, observed: Date.now()});
		let size = [...this.created.values()].reduce((sum, value) => sum + value.text.length, 0);
		while (this.created.size > MAX_CANDIDATES || size > MAX_TEXT) {
			const first = [...this.created.keys()][0]!;
			size -= this.created.get(first)!.text.length;
			this.created.delete(first);
			this.limited = true;
		}
		this.schedule();
	}

	/** FileLifecycle notifies and persists after moving both reviews and candidates. */
	rename(file: TAbstractFile, oldPath: string): void {
		if (this.disposed) return;
		moveRenameCandidates(this.created, this.host.reviews, this.host.vault, file, oldPath);
		this.schedule();
	}

	schedule(): void {
		this.generation++;
		if (this.timer) window.clearTimeout(this.timer);
		if (!this.disposed) this.timer = window.setTimeout(() => { this.timer = undefined; void this.refresh(); }, 250);
	}

	async refresh(): Promise<void> {
		const generation = ++this.generation;
		const {reviews, vault, settings} = this.host;
		const pending = [...reviews].filter(([, diff]) => (diff.missing || diff.deleted) && !diff.renameDismissed && reviewLifecycle(diff.path ?? "", settings));
		const start = this.nextSource % Math.max(1, pending.length);
		const sources = [...pending.slice(start), ...pending.slice(0, start)];
		for (const [path, candidate] of this.created) {
			if (Date.now() - candidate.observed > RETENTION_MS || !(vault.getAbstractFileByPath(path) instanceof TFile)) this.created.delete(path);
		}
		this.status = settings.enabled && settings.trackFileRenames && sources.length ? `Looking for renamed files (${sources.length})…` : "";
		this.host.changed();
		for (const candidate of this.created.values()) {
			if (candidate.print === undefined) candidate.print = fingerprint(candidate.text);
			await new Promise<void>(resolve => window.setTimeout(resolve, 0));
			if (this.disposed || generation !== this.generation) return;
		}
		for (const source of this.sources.keys()) if (!sources.some(([, diff]) => diff === source)) this.sources.delete(source);
		const results = new Map<string, {path: string; score: number}[]>();
		let batchText = 0;
		let batchCount = 0;
		if (settings.enabled && settings.trackFileRenames) {
			for (const [path, diff] of sources) {
				const text = diff.matchContent ?? diff.newContent;
				if (batchCount >= MAX_CANDIDATES || batchText + text.length > MAX_TEXT) {
					await new Promise<void>(resolve => window.setTimeout(resolve, 0));
					if (this.disposed || generation !== this.generation) return;
					batchText = batchCount = 0;
				}
				batchText += text.length;
				batchCount++;
				this.nextSource = (this.nextSource + 1) % Math.max(1, pending.length);
				let source = this.sources.get(diff);
				if (source === undefined || source?.text !== text) {
					source = fingerprint(text);
					this.sources.delete(diff);
					this.sources.set(diff, source);
					let cachedText = [...this.sources.values()].reduce((sum, value) => sum + (value?.text.length ?? 0), 0);
					while (this.sources.size > MAX_CANDIDATES || cachedText > MAX_TEXT) {
						const oldest = [...this.sources.keys()][0]!;
						cachedText -= this.sources.get(oldest)?.text.length ?? 0;
						this.sources.delete(oldest);
					}
				}
				if (!source || vault.getAbstractFileByPath(path)) continue;
				const candidates: {path: string; score: number}[] = [];
				let comparisons = 0;
				for (const [target, candidate] of this.created) {
					if (reviewLifecycle(target, settings) && candidate.print && target !== path && !diff.renameExcluded?.includes(target) && vault.getAbstractFileByPath(target) instanceof TFile) {
						const score = similarity(source, candidate.print);
						if (score >= 0.8) candidates.push({path: target, score});
					}
					if (++comparisons % 8 === 0) {
						await new Promise<void>(resolve => window.setTimeout(resolve, 0));
						if (this.disposed || generation !== this.generation) return;
					}
				}
				candidates.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));
				results.set(path, candidates.slice(0, 8));
				await new Promise<void>(resolve => window.setTimeout(resolve, 0));
				if (this.disposed || generation !== this.generation) return;
			}
		}
		if (this.disposed || generation !== this.generation) return;
		const before = JSON.stringify([...reviews.values()].map(diff => [diff.renameCandidates ?? [], diff.renameSources ?? []]));
		for (const diff of reviews.values()) diff.renameSources = [];
		for (const [path, diff] of reviews) {
			// Keep saved suggestions until explicitly resolved, even after cache eviction.
			const previous = diff.renameCandidates ?? [];
			const suggested = [...(results.get(path) ?? []), ...previous.filter(candidate => !settings.enabled || !settings.trackFileRenames || !this.created.has(candidate.path))]
				.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path)).slice(0, 8);
			diff.renameCandidates = (diff.missing || diff.deleted) && !diff.renameDismissed && reviewLifecycle(path, settings)
				? suggested.filter(candidate => candidate.path !== path && reviewLifecycle(candidate.path, settings) && !diff.renameExcluded?.includes(candidate.path) && vault.getAbstractFileByPath(candidate.path) instanceof TFile) : [];
			for (const candidate of diff.renameCandidates) {
				const target = reviews.get(candidate.path);
				if (target) (target.renameSources ??= []).push(path);
			}
		}
		const after = JSON.stringify([...reviews.values()].map(diff => [diff.renameCandidates ?? [], diff.renameSources ?? []]));
		this.status = this.limited ? "Some files are too large to check. You can choose a file." : "";
		if (before !== after || sources.length || this.limited) this.host.changed();
	}

	keepSeparate(diff: PendingDiff): void {
		diff.renameDecisionPending = false;
		diff.renameDismissed = true;
		diff.renameCandidates = [];
		rebuildRenameSources(this.host.reviews);
		this.schedule();
		this.host.changed();
	}

	resume(diff: PendingDiff): void {
		diff.renameDismissed = false;
		diff.renameExcluded = [];
		this.schedule();
		this.host.changed();
	}

	/** Reject a pair without dismissing other candidates or accepting either review. */
	separatePair(sourcePath: string, targetPath: string): void {
		this.separatePairs([sourcePath], targetPath);
	}

	separateTarget(targetPath: string): void {
		// Use current links, not a UI snapshot: another candidate may have arrived.
		const sources = [...this.host.reviews].filter(([, review]) => review.renameCandidates?.some(candidate => candidate.path === targetPath));
		this.separatePairs(sources.map(([source]) => source), targetPath);
	}

	private separatePairs(sourcePaths: string[], targetPath: string): void {
		for (const path of sourcePaths) {
			const source = this.host.reviews.get(path);
			if (!source) continue;
			source.renameExcluded = [...new Set([...(source.renameExcluded ?? []), targetPath])];
			source.renameCandidates = source.renameCandidates?.filter(candidate => candidate.path !== targetPath);
			if (!source.renameCandidates?.length) source.renameDecisionPending = false;
		}
		rebuildRenameSources(this.host.reviews);
		this.schedule();
		this.host.changed();
	}

	/** False means a fresh preview is required; no association has been made. */
	async confirmCandidate(sourcePath: string, diff: PendingDiff, targetPath: string): Promise<boolean> {
		const candidate = this.created.get(targetPath);
		const suggestion = diff.renameCandidates?.find(item => item.path === targetPath);
		if (!suggestion) {
			throw new Error(fileGone);
		}
		// Exact suggestions can be revalidated against the source after cache eviction.
		const expected = suggestion.score === 1 ? diff.matchContent ?? diff.newContent : candidate?.text;
		if (expected === undefined) return false;
		if (planAssociation(diff, this.host.reviews.get(targetPath), expected).kind !== "combine") return false;
		try {
			await this.confirm(sourcePath, diff, targetPath, expected);
			return true;
		} catch (error) {
			if (error instanceof RenameContentChangedError || error instanceof AssociationChoiceError) return false;
			throw error;
		}
	}

	async confirm(sourcePath: string, diff: PendingDiff, targetPath: string, expected: string, options?: AssociationOptions): Promise<void> {
		await this.associations.confirm(sourcePath, diff, targetPath, expected, options);
	}

	async undo(diff: PendingDiff): Promise<void> { await this.associations.undo(diff); }

	serializeCandidates(): [string, number][] {
		return [...this.created].filter(([, candidate]) => Date.now() - candidate.observed <= RETENTION_MS)
			.map(([path, candidate]) => [path, candidate.observed]);
	}

	async restore(recent: [string, number][] = []): Promise<void> {
		for (const [path, observed] of recent.slice(-MAX_CANDIDATES)) {
			if (this.disposed) return;
			if (!Number.isFinite(observed) || Date.now() - observed > RETENTION_MS || observed > Date.now()) continue;
			const file = this.host.vault.getAbstractFileByPath(path);
			if (!(file instanceof TFile) || file.extension !== "md") continue;
			try {
				const text = await this.host.vault.read(file);
				if (file.path !== path || this.host.vault.getAbstractFileByPath(path) !== file) continue;
				this.observe(path, text, true);
				const candidate = this.created.get(path);
				if (candidate) candidate.observed = observed;
			} catch { /* Retry through explicit vault search if sync interrupts the read. */ }
		}
		const paths = [...new Set([...this.host.reviews.values()].flatMap(diff => diff.renameCandidates?.map(candidate => candidate.path) ?? []))].slice(0, MAX_CANDIDATES);
		for (const path of paths) {
			if (this.disposed) return;
			if (this.created.has(path)) continue;
			const file = this.host.vault.getAbstractFileByPath(path);
			if (!(file instanceof TFile)) continue;
			try { this.observe(path, await this.host.vault.read(file), true); }
			catch { /* Keep the source review when a sync operation interrupts a read. */ }
		}
		this.schedule();
	}

	dispose(): void {
		this.disposed = true;
		this.generation++;
		if (this.timer) window.clearTimeout(this.timer);
		this.created.clear();
		this.sources.clear();
		this.associations.dispose();
	}
}
