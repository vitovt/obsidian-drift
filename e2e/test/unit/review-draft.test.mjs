import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import {build} from 'esbuild';
import {createRequire} from 'node:module';
// The plugin takes its timers from the main window.
globalThis.window ??= globalThis;
const rootRequire = createRequire(new URL('../../../package.json', import.meta.url));
const {EditorState} = rootRequire('@codemirror/state');
const {history, historyField, undo, redo, undoDepth} = rootRequire('@codemirror/commands');

const mock = `
export class Component {}
export class Plugin {}
export class ItemView { app = {}; }
export class Scope { register() {} }
export class FileView {}
export class FileSystemAdapter {}
export class SearchComponent {}
export class Menu {}
export class Modal {}
export class FuzzySuggestModal {}
export class PluginSettingTab {}
export class Setting {}
export class App {}
export class MarkdownView {}
export class TAbstractFile {}
export class TFolder extends TAbstractFile {}
export class TFile { constructor(path) { this.path = path; this.extension = path.split('.').pop(); } }
export class Notice { constructor() {} }
export function setIcon() {}
export function setTooltip() {}
`;
const result = await build({
  stdin: {contents: `export {default as Plugin} from './src/main'; export {EditorSaves} from './src/editorSaves'; export {ProgrammaticEdits} from './src/programmaticEdits'; export {DEFAULT_SETTINGS} from './src/settings'; export * from './src/reviewDraft'; export {isIgnored} from './src/ignoreList'; export * from './src/renameAssociation'; export * from './src/renameBatch'; export * from './src/keepAsIs'; export {folderChoices} from './src/reviewFolders'; export {restoreSavedDraft} from './src/savedDraftModal'; export {TFile} from 'obsidian'; export {FileLifecycle} from './src/fileLifecycle'; export {DiffView} from './src/DiffView'; export {InternalOperations} from './src/internalOperations'; export {RenameMatcher} from './src/renameMatcher'; export {RenameReviewModal} from './src/renameReviewModal'; export * from './src/renameSimilarity'; export * from './src/renameSearch'; export {renderRenameSuggestions} from './src/renameSuggestions'; export * from './src/checkpoint'; export * from './src/reviewActions'; export {selectExportEntries} from './src/export/reviewEntries';`, resolveDir: process.cwd()},
  bundle: true, write: false, platform: 'node', format: 'esm',
  plugins: [{name: 'mock-obsidian', setup(b) {
    b.onResolve({filter: /^obsidian$/}, () => ({path: 'obsidian', namespace: 'mock'}));
    b.onResolve({filter: /^electron$/}, () => ({path: 'electron', namespace: 'electron-mock'}));
    b.onLoad({filter: /.*/, namespace: 'electron-mock'}, () => ({contents: 'export const shell = {};', loader: 'js'}));
    b.onLoad({filter: /.*/, namespace: 'mock'}, () => ({contents: mock, loader: 'js'}));
  }}],
});
const {prepareKeep, planKeep, keepSummary, folderChoices, prepareRenameBatch, applyRenameBatchRow, DEFAULT_SETTINGS, isIgnored, noContentChanges, planAssociation, restoreSavedDraft, searchRenameFiles, renderRenameSuggestions, ProgrammaticEdits, EditorSaves, reviewDecision, reviewLabels, summarizeReviews, checkpoint, readCheckpoint, Plugin, TFile, FileLifecycle, DiffView, InternalOperations, RenameMatcher, RenameReviewModal, fingerprint, similarity, selectExportEntries, restoreReview, ReviewConflictError, writeReviewedContent} = await import(
  'data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].text).toString('base64'));

function setup(disk = 'external') {
  const plugin = new Plugin();
  plugin.persistence = {save: data => plugin.saveData(data)};
  const file = new TFile('note.md');
  const io = {disk, writes: 0, fail: false};
  plugin.persistState = () => {};
  plugin.settings = {...DEFAULT_SETTINGS};
  plugin.app = {workspace: {getLeavesOfType: () => []}, vault: {
    getAbstractFileByPath: () => file,
    read: async () => io.disk,
    process: async (_, transform) => {
      if (io.fail) throw new Error('Disk unavailable');
      io.disk = transform(io.disk);
      io.writes++;
      return io.disk;
    },
  }};
  const diff = plugin.makeDiffCallbacks(file.path, 'original', 'external');
  plugin.pendingDiffs.set(file.path, diff);
  return {plugin, file, io, diff};
}

test('Keep cannot recreate a file that disappeared after rendering', async () => {
  const {plugin, diff} = setup();
  plugin.app.vault.getAbstractFileByPath = () => null;
  let created = false;
  plugin.app.vault.create = async () => { created = true; };
  assert.equal(await diff.onAccept(diff.newContent), false);
  assert.equal(created, false);
  assert.equal(plugin.pendingDiffs.size, 1);
});

test('explicit restore actions recreate missing results and originals', async () => {
  for (const accept of [true, false]) {
    const {plugin, diff, io, file} = setup();
    plugin.app.vault.getAbstractFileByPath = () => null;
    plugin.app.vault.createFolder = async () => {};
    let created;
    plugin.app.vault.create = async (path, content) => { created = {path, content}; return file; };
    diff.onDraftChange('edited draft');
    plugin.refreshMissingReviews();
    const apply = () => accept ? diff.onAccept(diff.draftContent) : diff.onReject();
    assert.equal(await apply(), true);
    assert.deepEqual(created, {path: 'note.md', content: accept ? 'edited draft' : 'original'});
    assert.equal(plugin.pendingDiffs.size, 0);
    assert.equal(io.writes, 0);
  }
});

test('a reappearing file is checked against the reviewed contents', async () => {
  const {plugin, diff, file, io} = setup();
  plugin.app.vault.getAbstractFileByPath = () => null;
  plugin.refreshMissingReviews();
  plugin.app.vault.getAbstractFileByPath = () => file;
  io.disk = 'new Dropbox contents';
  assert.equal(await diff.onReject(), false);
  assert.equal(diff.conflicted, true);
  assert.equal(io.writes, 0);
});

test('failed recreation preserves the review and never falls back to overwriting', async () => {
  const {plugin, diff, io} = setup();
  plugin.app.vault.getAbstractFileByPath = () => null;
  plugin.refreshMissingReviews();
  plugin.app.vault.create = async () => { throw new Error('File already exists'); };
  const originalError = console.error;
  console.error = () => {};
  try { assert.equal(await diff.onAccept('draft'), false); }
  finally { console.error = originalError; }
  assert.equal(plugin.pendingDiffs.size, 1);
  assert.equal(io.writes, 0);
});

test('restores legacy entries and retains returned content reviews', () => {
  assert.deepEqual(restoreReview({oldContent:'a', newContent:'b'}, 'a'),
    {oldContent:'a', newContent:'a', draftContent:'a', conflicted:false, returnedToOriginal:true});
  assert.deepEqual(restoreReview({oldContent:'a', newContent:'b'}, 'c'),
    {oldContent:'a', newContent:'c', draftContent:'c', conflicted:false});
});

test('ignoring empty baselines skips only the first fill and preserves existing reviews', () => {
  for (const enabled of [false, true]) {
    const {plugin, file} = setup();
    plugin.pendingDiffs.clear();
    plugin.settings.ignoreEmptyFileChanges = enabled;
    plugin.getExistingDiffView = () => ({addFile() {}, updateReviewStatus() {}});
    plugin.handleExternalChange(file.path, '', 'first content');
    assert.equal(plugin.pendingDiffs.size, enabled ? 0 : 1);
    if (enabled) {
      assert.equal(plugin.baselines.get(file.path), 'first content');
      plugin.handleExternalChange(file.path, plugin.baselines.get(file.path), 'later edit');
      assert.equal(plugin.pendingDiffs.get(file.path).oldContent, 'first content');
    }
    const pending = plugin.pendingDiffs.get(file.path);
    pending.onDraftChange('my draft');
    plugin.handleExternalChange(file.path, '', 'another external edit');
    assert.equal(plugin.pendingDiffs.get(file.path), pending);
    assert.equal(pending.draftContent, 'my draft');
  }
});

test('preserves fully reverted drafts and flags changes made while closed', () => {
  const entry = {oldContent:'a', newContent:'b', draftContent:'a'};
  assert.deepEqual(restoreReview(entry, 'b'), {...entry, conflicted:false});
  assert.deepEqual(restoreReview(entry, 'c'), {...entry, conflicted:true});
});

test('draft edits and full reverts never write or resolve the file', () => {
  const {plugin, io, diff, file} = setup();
  diff.onDraftChange('hand-edited');
  diff.onDraftChange('original');
  assert.equal(io.disk, 'external');
  assert.equal(io.writes, 0);
  assert.equal(plugin.pendingDiffs.get(file.path), diff);
  assert.equal(plugin.serializePendingDiffs()[0].draftContent, 'original');
});

test('accept writes the draft; reject restores the original', async () => {
  for (const accept of [true, false]) {
    const {plugin, io, diff, file} = setup();
    diff.onDraftChange('reviewed');
    assert.equal(await (accept ? diff.onAccept(diff.draftContent) : diff.onReject()), true);
    assert.equal(io.disk, accept ? 'reviewed' : 'original');
    assert.equal(plugin.pendingDiffs.has(file.path), false);
  }
});

test('stale accept and reject preserve both disk and draft', async () => {
  for (const accept of [true, false]) {
    const {plugin, io, diff, file} = setup('newer external change');
    diff.onDraftChange('reviewed');
    assert.equal(await (accept ? diff.onAccept(diff.draftContent) : diff.onReject()), false);
    assert.equal(io.disk, 'newer external change');
    assert.equal(io.writes, 0);
    assert.equal(diff.conflicted, true);
    assert.equal(plugin.pendingDiffs.get(file.path), diff);
  }
});

test('external changes preserve a draft until explicitly reviewed', async () => {
  const {plugin, io, diff, file} = setup();
  diff.onDraftChange('reviewed');
  io.disk = 'new external';
  plugin.handleExternalChange(file.path, 'original', io.disk);
  assert.equal(plugin.pendingDiffs.get(file.path), diff);
  assert.equal(diff.draftContent, 'reviewed');
  assert.equal(diff.conflicted, true);
  await diff.onReviewLatest();
  const next = plugin.pendingDiffs.get(file.path);
  assert.equal(next.oldContent, 'new external');
  assert.equal(next.newContent, 'new external');
  assert.equal(next.draftContent, 'reviewed');
  assert.equal(next.conflicted, false);
  assert.equal(io.writes, 0);
  assert.equal(await next.onAccept(next.draftContent), true);
  assert.equal(io.disk, 'reviewed');
});

test('restores draft text after reload without touching disk', async () => {
  const {plugin, io, diff, file} = setup();
  diff.onDraftChange('persisted draft');
  const entries = plugin.serializePendingDiffs();
  plugin.pendingDiffs.clear();
  await plugin.restorePendingDiffs(entries);
  assert.equal(plugin.pendingDiffs.get(file.path).draftContent, 'persisted draft');
  assert.equal(io.disk, 'external');
  assert.equal(io.writes, 0);
});

test('failed writes keep the review and clear the self-write marker', async () => {
  const {plugin, io, diff, file} = setup();
  io.fail = true;
  const originalError = console.error;
  console.error = () => {};
  try { assert.equal(await diff.onAccept('reviewed'), false); }
  finally { console.error = originalError; }
  assert.equal(plugin.pendingDiffs.get(file.path), diff);
  assert.equal(plugin.selfModifyPaths.has(file.path), false);
});

test('compare happens inside process and conflict never marks a self-write', async () => {
  let marked = false;
  const vault = {process: async (_, transform) => transform('changed just before writing')};
  await assert.rejects(writeReviewedContent(vault, {}, 'external', 'draft', () => {marked = true}), ReviewConflictError);
  assert.equal(marked, false);
});

test('history restores reverted blocks and survives editor recreation', () => {
  let state = EditorState.create({doc:'external', extensions:[history()]});
  state = state.update({changes:{from:0,to:8,insert:'original'}, userEvent:'revert'}).state;
  assert.equal(undoDepth(state), 1);
  const saved = state;
  state = EditorState.create({doc:state.doc, extensions:[history(), historyField.init(() => saved.field(historyField))]});
  const target = {get state(){return state}, dispatch(tr){state = tr.state}};
  assert.equal(undo(target), true);
  assert.equal(state.doc.toString(), 'external');
  assert.equal(redo(target), true);
  assert.equal(state.doc.toString(), 'original');
});

test('accept untouched content acknowledges without writing', async () => {
  const {diff, io, plugin} = setup();
  assert.equal(await diff.onAccept(diff.draftContent), true);
  assert.equal(io.writes, 0);
  assert.equal(plugin.pendingDiffs.size, 0);
});

test('keep shows a newer disk version instead of closing a text that was not on the screen', async () => {
  const {diff, file, io, plugin} = setup();
  const before = diff.oldContent;
  io.disk = 'newer disk version';
  assert.equal(await diff.onAccept(diff.draftContent), false);
  assert.equal(plugin.pendingDiffs.get(file.path), diff);
  assert.equal(diff.oldContent, before); assert.equal(diff.conflicted, false);
  assert.equal(diff.newContent, io.disk); assert.equal(diff.draftContent, io.disk);
  assert.equal(io.writes, 0);
  assert.equal(await diff.onAccept(diff.draftContent), true);
  assert.equal(plugin.pendingDiffs.size, 0); assert.equal(io.writes, 0);
});

test('keep preserves a draft that was typed while a newer disk version was read', async () => {
  const {diff, io, plugin} = setup();
  plugin.app.vault.read = async () => { diff.onDraftChange('typed during read'); return 'newer disk version'; };
  assert.equal(await diff.onAccept(diff.draftContent), false);
  assert.equal(diff.draftContent, 'typed during read'); assert.equal(diff.conflicted, true);
  assert.equal(plugin.pendingDiffs.size, 1); assert.equal(io.writes, 0);
});

function lifecycleSetup() {
  const state = setup();
  const {plugin, file, io} = state;
  plugin.settings.trackFileRenames = true;
  plugin.settings.trackFileDeletions = true;
  const files = new Map([[file.path, file]]);
  plugin.app.vault.getAbstractFileByPath = path => files.get(path) ?? null;
  plugin.baselines.set(file.path, 'original');
  let changed = 0;
  const lifecycle = new FileLifecycle({vault: plugin.app.vault, settings: plugin.settings,
    baselines: plugin.baselines, reviews: plugin.pendingDiffs,
    make: (...args) => plugin.makeDiffCallbacks(...args),
    renamed: (file, oldPath) => plugin.renameMatcher?.rename(file, oldPath), changed: () => { changed++; }});
  plugin.app.vault.rename = async (f, path) => {
    if (files.has(path)) throw new Error('occupied');
    files.delete(f.path); f.path = path; files.set(path, f);
  };
  plugin.app.vault.createFolder = async path => files.set(path, {path});
  plugin.app.vault.create = async (path, content) => {
    if (files.has(path)) throw new Error('occupied');
    const f = new TFile(path); files.set(path, f); io.disk = content; io.writes++; return f;
  };
  const rename = next => {
    const old = file.path; files.delete(old); file.path = next; files.set(next, file);
    lifecycle.rename(file, old);
  };
  return {...state, files, lifecycle, rename, changed: () => changed};
}

test('confirmed renames preserve identity, order, draft and history through a chain', async () => {
  const {plugin, diff, rename, io} = lifecycleSetup();
  diff.onDraftChange('my draft');
  const state = diff.editorState = EditorState.create({doc: 'my draft', extensions: [history()]});
  plugin.pendingDiffs.set('last.md', plugin.makeDiffCallbacks('last.md', 'a', 'b'));
  rename('second.md'); rename('third.md');
  assert.deepEqual([...plugin.pendingDiffs.keys()], ['third.md', 'last.md']);
  assert.equal(plugin.pendingDiffs.get('third.md'), diff);
  assert.equal(diff.editorState, state);
  assert.equal(diff.originalPath, 'note.md');
  assert.equal(await diff.onAccept('my draft'), true);
  assert.equal(io.disk, 'my draft');
  assert.equal(plugin.pendingDiffs.has('third.md'), false);
});

test('pure rename can be kept without writes or restored without content writes', async () => {
  for (const restore of [false, true]) {
    const {plugin, rename, io, file} = lifecycleSetup();
    plugin.pendingDiffs.clear(); io.disk = 'original';
    rename('new.md');
    const diff = plugin.pendingDiffs.get('new.md');
    assert.equal(await (restore ? diff.onReject() : diff.onAccept(diff.draftContent)), true);
    assert.equal(file.path, restore ? 'note.md' : 'new.md');
    assert.equal(io.writes, 0);
  }
});

test('renaming back removes a pure rename and folder events only migrate existing reviews', () => {
  const {plugin, rename, lifecycle} = lifecycleSetup();
  plugin.pendingDiffs.clear(); rename('new.md'); rename('note.md');
  assert.equal(plugin.pendingDiffs.size, 0);
  plugin.baselines.set('folder/a.md', 'a'); plugin.baselines.set('folder/b.md', 'b');
  const diff = plugin.makeDiffCallbacks('folder/a.md', 'a', 'A');
  plugin.pendingDiffs.set('folder/a.md', diff);
  lifecycle.rename({path: 'moved'}, 'folder');
  assert.deepEqual([...plugin.pendingDiffs.keys()], ['moved/a.md']);
  assert.equal(plugin.baselines.get('moved/b.md'), 'b');
  assert.equal(diff.originalPath, 'folder/a.md');
});

test('occupied original paths block restoration before any content write', async () => {
  const {rename, diff, files, io} = lifecycleSetup();
  rename('new.md');
  files.set('note.md', new TFile('note.md'));
  const log = console.error; console.error = () => {};
  try { assert.equal(await diff.onReject(), false); } finally { console.error = log; }
  assert.equal(io.writes, 0); assert.equal(io.disk, 'external');
});

test('deletion preserves existing drafts; keep deletion never writes', async () => {
  const {files, file, lifecycle, diff, io, plugin} = lifecycleSetup();
  diff.onDraftChange('precious draft'); files.delete(file.path);
  lifecycle.deleted(file);
  await new Promise(resolve => setTimeout(resolve, 550));
  assert.equal(diff.deleted, true); assert.equal(diff.draftContent, 'precious draft');
  assert.equal(diff.deletionOnly, false);
  assert.equal(await diff.onKeepDeletion(), true);
  assert.equal(io.writes, 0); assert.equal(plugin.pendingDiffs.size, 0);
  lifecycle.dispose();
});

test('transient deletion is ignored and standalone deletion restores parents', async () => {
  const {files, file, lifecycle, plugin, io} = lifecycleSetup();
  plugin.pendingDiffs.clear();
  files.delete(file.path); lifecycle.deleted(file); files.set(file.path, file);
  await new Promise(resolve => setTimeout(resolve, 550));
  assert.equal(plugin.pendingDiffs.size, 0);
  plugin.baselines.set('gone/note.md', 'saved');
  lifecycle.deleted({path: 'gone'});
  await new Promise(resolve => setTimeout(resolve, 550));
  const diff = plugin.pendingDiffs.get('gone/note.md');
  assert.equal(diff.deletionOnly, true);
  assert.equal(await diff.onReject(), true);
  assert.equal(io.disk, 'saved'); assert.ok(files.has('gone')); assert.ok(files.has('gone/note.md'));
  lifecycle.dispose();
});

test('lifecycle reviews preserve paths and drafts across restart', async () => {
  const {plugin, diff, rename, files} = lifecycleSetup();
  rename('new.md'); diff.deleted = true; diff.draftContent = 'draft';
  files.clear();
  const entries = plugin.serializePendingDiffs();
  plugin.pendingDiffs.clear();
  await plugin.restorePendingDiffs(entries);
  const restored = plugin.pendingDiffs.get('new.md');
  assert.equal(restored.originalPath, 'note.md'); assert.equal(restored.deleted, true);
  assert.equal(restored.draftContent, 'draft'); assert.equal(restored.missing, true);
});


test('bulk acceptance skips edited drafts and acknowledges deletions and renames without writes', async () => {
  const {plugin, diff, rename, io} = lifecycleSetup();
  rename('renamed.md');
  const edited = plugin.makeDiffCallbacks('draft.md', 'old', 'external');
  edited.draftContent = 'hand edited';
  let saved = 0; edited.onAccept = async () => { saved++; return true; };
  const deleted = plugin.makeDiffCallbacks('deleted.md', 'gone', 'gone');
  deleted.deleted = true;
  plugin.pendingDiffs.set('deleted.md', deleted);
  const view = new DiffView({}, {});
  view.keepHost = () => ({...plugin.keepHost(), active: () => true, changed: () => {
    for (const path of ['renamed.md', 'deleted.md']) if (!plugin.pendingDiffs.has(path)) view.sections.delete(path);
  }});
  view.sections.set('renamed.md', {diff, mergeView: null});
  view.sections.set('draft.md', {diff: edited, mergeView: null});
  view.sections.set('deleted.md', {diff: deleted, mergeView: null});
  view.removeFile = path => view.sections.delete(path);
  view.keepFiles([...view.sections.keys()], {});
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual([...view.sections.keys()], ['draft.md']);
  assert.equal(saved, 0); assert.equal(io.writes, 0);
});

test('a rename during a content write check cannot apply a stale path', async () => {
  const {plugin, diff, rename, io} = lifecycleSetup();
  const process = plugin.app.vault.process;
  plugin.app.vault.process = async (file, transform) => { rename('moved.md'); return process(file, transform); };
  assert.equal(await diff.onReject(), false);
  assert.equal(io.writes, 0); assert.equal(io.disk, 'external');
  assert.equal(plugin.pendingDiffs.get('moved.md'), diff);
});

test('deletion decisions refuse to dismiss a file that reappeared', async () => {
  const {diff, plugin, io} = lifecycleSetup();
  diff.deleted = true;
  assert.equal(await diff.onKeepDeletion(), false);
  assert.equal(plugin.pendingDiffs.size, 1); assert.equal(io.writes, 0);
});

test('external rename round trip clears the returning path without inferring a rename', async () => {
  const {plugin, files, file, io, lifecycle} = lifecycleSetup();
  const originalPath = 'Лев віза.md', temporaryPath = 'Лев_віза.md';
  plugin.pendingDiffs.clear(); plugin.baselines.clear(); files.clear();
  file.path = originalPath; files.set(originalPath, file);
  io.disk = 'unchanged contents'; plugin.baselines.set(originalPath, io.disk);
  const renderedOrders = [];
  plugin.getExistingDiffView = () => ({syncFiles: reviews => renderedOrders.push([...reviews.keys()]), updateReviewStatus() {}});
  try {
    files.delete(originalPath); lifecycle.deleted(file);
    const temporary = new TFile(temporaryPath); files.set(temporaryPath, temporary);
    await plugin.handleCreate(temporary);
    await new Promise(resolve => setTimeout(resolve, 550));
    assert.equal(plugin.pendingDiffs.get(originalPath).deleted, true);
    assert.equal(plugin.pendingDiffs.has(temporaryPath), false);

    files.delete(temporaryPath); lifecycle.deleted(temporary);
    const returning = new TFile(originalPath); files.set(originalPath, returning);
    await plugin.handleCreate(returning);
    assert.equal(plugin.pendingDiffs.has(originalPath), false);
    assert.deepEqual(renderedOrders.at(-1), []);
    assert.equal(plugin.baselines.get(originalPath), io.disk);
    await new Promise(resolve => setTimeout(resolve, 550));
    // Without a confirmed rename event, the other pathname remains a deletion.
    assert.equal(plugin.pendingDiffs.get(temporaryPath).deleted, true);
    assert.equal(io.writes, 0);
  } finally { lifecycle.dispose(); }
});

test('returning files preserve edited drafts and distinguish unchanged and different contents', async () => {
  for (const current of ['external', 'another version']) {
    const {plugin, diff, files, io} = lifecycleSetup();
    diff.deleted = true; diff.missing = true;
    diff.onDraftChange('my edited draft');
    const state = diff.editorState = EditorState.create({doc: diff.draftContent, extensions: [history()]});
    const returning = new TFile('note.md'); files.set('note.md', returning); io.disk = current;
    await plugin.handleCreate(returning);
    assert.equal(plugin.pendingDiffs.get('note.md'), diff);
    assert.equal(diff.draftContent, 'my edited draft');
    assert.equal(diff.editorState, state);
    assert.equal(diff.conflicted, current !== 'external');
    assert.equal(diff.deleted, false); assert.equal(diff.missing, false);
    assert.equal(io.writes, 0);
  }
});

test('a returning file with changed content becomes a content review', async () => {
  const {plugin, diff, io, file} = lifecycleSetup();
  diff.deleted = true; diff.deletionOnly = true; diff.missing = true;
  io.disk = 'replacement contents';
  await plugin.handleCreate(file);
  const updated = plugin.pendingDiffs.get('note.md');
  assert.equal(updated.oldContent, 'original');
  assert.equal(updated.draftContent, 'replacement contents');
  assert.equal(!!updated.deleted, false); assert.equal(!!updated.deletionOnly, false);
  assert.equal(io.writes, 0);
});

test('returning original content keeps a confirmed rename review', async () => {
  const {plugin, diff, rename, io, file} = lifecycleSetup();
  rename('new.md'); diff.deleted = true; diff.missing = true;
  io.disk = diff.oldContent;
  await plugin.handleCreate(file);
  const updated = plugin.pendingDiffs.get('new.md');
  assert.equal(updated.originalPath, 'note.md');
  assert.equal(updated.newContent, updated.oldContent);
  assert.equal(io.writes, 0);
});

test('stale create-event reads cannot resolve a replacement file review', async () => {
  const {plugin, files, file, diff, io} = lifecycleSetup();
  let finishRead;
  plugin.app.vault.read = () => new Promise(resolve => { finishRead = resolve; });
  const pending = plugin.handleCreate(file);
  files.set(file.path, new TFile(file.path));
  finishRead('original'); await pending;
  assert.equal(plugin.pendingDiffs.get(file.path), diff);
  assert.equal(plugin.baselines.get(file.path), 'original');
  assert.equal(io.writes, 0);
});


test('internal operation markers cover folder children, failures, and cleanup', async () => {
  let observer;
  const vault = {
    delete: async file => { assert.equal(observer.isInternal(file.path + '/child.md'), true); throw new Error('failed'); },
    trash: async file => vault.delete(file), rename: async () => {}, create: async () => {},
  };
  const original = vault.delete;
  observer = new InternalOperations(vault);
  await assert.rejects(vault.trash({path: 'folder'}), /failed/);
  assert.equal(observer.isInternal('folder/child.md'), false);
  observer.dispose(); assert.equal(vault.delete, original);
});

test('internal renames follow existing reviews but create none by default', () => {
  const {plugin, lifecycle, files, file, diff} = lifecycleSetup();
  files.delete('note.md'); file.path = 'renamed.md'; files.set(file.path, file);
  lifecycle.rename(file, 'note.md', true);
  assert.equal(plugin.pendingDiffs.get('renamed.md'), diff);
  plugin.pendingDiffs.clear();
  file.path = 'again.md'; lifecycle.rename(file, 'renamed.md', true);
  assert.equal(plugin.pendingDiffs.size, 0);
});

test('API deletion reviews obey their independent setting', async () => {
  for (const trackApiChanges of [false, true]) {
    const {plugin, lifecycle, files, file} = lifecycleSetup();
    plugin.settings.trackApiChanges = trackApiChanges;
    plugin.settings.trackApiDeletions = true;
    plugin.pendingDiffs.clear(); files.clear(); lifecycle.deleted(file, true);
    await new Promise(resolve => setTimeout(resolve, 550));
    assert.equal(plugin.pendingDiffs.size, trackApiChanges ? 1 : 0);
    lifecycle.dispose();
  }
});


const matchText = Array.from({length: 100}, (_, i) => `Paragraph ${i}: the project records item_${i}, observations and decisions for later review.`).join('\n');
function matcherSetup() {
  const state = lifecycleSetup();
  const {plugin, files, io} = state;
  const contents = new Map();
  plugin.app.vault.read = async file => contents.get(file.path) ?? io.disk;
  const matcher = new RenameMatcher({vault: plugin.app.vault, settings: plugin.settings,
    reviews: plugin.pendingDiffs, baselines: plugin.baselines, busy: path => plugin.applying.has(path), changed() {},
    createReview: (path, original, result) => plugin.makeDiffCallbacks(path, original, result)});
  plugin.renameMatcher = matcher;
  const deleted = (path, text = matchText) => {
    files.delete(path);
    const diff = plugin.makeDiffCallbacks(path, text, text);
    diff.deleted = true; diff.deletionOnly = true; diff.matchContent = text;
    plugin.pendingDiffs.set(path, diff); return diff;
  };
  const created = (path, text = matchText) => {
    files.set(path, new TFile(path)); contents.set(path, text); matcher.observe(path, text, true);
  };
  plugin.pendingDiffs.clear(); files.clear();
  return {...state, matcher, contents, deleted, created};
}

test('quick rename confirmation revalidates exact matches after cache expiration or eviction', async () => {
  for (const reason of ['expired', 'evicted']) {
    const {matcher, deleted, created, plugin, io} = matcherSetup();
    try {
      const diff = deleted('old.md'); created('new.md'); await matcher.refresh();
      const editor = diff.editorState = EditorState.create({doc: 'edited draft', extensions: [history()]});
      diff.draftContent = 'edited draft';
      if (reason === 'expired') matcher.created.get('new.md').observed -= 31 * 60 * 1000;
      else for (let i = 0; i < 128; i++) created(`unrelated-${i}.md`, 'unrelated');
      await matcher.refresh();
      assert.equal(matcher.created.has('new.md'), false);
      assert.equal(diff.renameCandidates[0].path, 'new.md');
      assert.equal(await matcher.confirmCandidate('old.md', diff, 'new.md'), true);
      assert.equal(plugin.pendingDiffs.get('new.md'), diff);
      assert.equal(diff.oldContent, matchText);
      assert.equal(diff.draftContent, 'edited draft'); assert.equal(diff.editorState, editor);
      assert.equal(io.writes, 0);
      await matcher.undo(diff);
      assert.equal(plugin.pendingDiffs.get('old.md'), diff);
      assert.equal(diff.draftContent, 'edited draft');
    } finally { matcher.dispose(); }
  }
});

test('quick rename confirmation requests preview for changed or uncached approximate matches', async () => {
  const {matcher, deleted, created, contents, plugin, io} = matcherSetup();
  try {
    const diff = deleted('old.md'); created('new.md'); await matcher.refresh();
    contents.set('new.md', matchText + '\nChanged after matching');
    assert.equal(await matcher.confirmCandidate('old.md', diff, 'new.md'), false);
    assert.equal(plugin.pendingDiffs.get('old.md'), diff);
    matcher.created.clear();
    diff.renameCandidates = [{path: 'new.md', score: .9}];
    assert.equal(await matcher.confirmCandidate('old.md', diff, 'new.md'), false);
    assert.equal(diff.path, 'old.md'); assert.equal(io.writes, 0);
    const current = contents.get('new.md');
    await matcher.confirm('old.md', diff, 'new.md', current);
    assert.equal(plugin.pendingDiffs.get('new.md'), diff);
  } finally { matcher.dispose(); }
});

test('quick rename confirmation still accepts a cached approximate match', async () => {
  const {matcher, deleted, created, plugin} = matcherSetup();
  try {
    const diff = deleted('old.md'); created('new.md', matchText.replace('item_42', 'updated_item'));
    await matcher.refresh();
    assert.ok(diff.renameCandidates[0].score < 1);
    assert.equal(await matcher.confirmCandidate('old.md', diff, 'new.md'), true);
    assert.equal(plugin.pendingDiffs.get('new.md'), diff);
  } finally { matcher.dispose(); }
});

test('quick rename fallback opens the chosen candidate even with multiple suggestions', async () => {
  const {matcher, deleted, created, contents, plugin} = matcherSetup();
  const originalOpen = RenameReviewModal.prototype.open;
  let opened;
  RenameReviewModal.prototype.open = function () { opened = this; };
  try {
    const diff = deleted('old.md'); created('a.md'); created('b.md'); await matcher.refresh();
    contents.set('b.md', 'changed contents');
    await diff.onConfirmRename('b.md');
    assert.ok(opened instanceof RenameReviewModal);
    assert.equal(opened.initialPath, 'b.md'); assert.equal(opened.diff, diff);
    assert.equal(plugin.pendingDiffs.get('old.md'), diff);
  } finally {
    if (originalOpen) RenameReviewModal.prototype.open = originalOpen;
    else delete RenameReviewModal.prototype.open;
    matcher.dispose();
  }
});

test('uncached exact confirmation retains path, review and busy guards', async () => {
  for (const reason of ['returned', 'occupied', 'busy', 'moved', 'replaced']) {
    const {matcher, deleted, created, plugin, files, io} = matcherSetup();
    try {
      const diff = deleted('old.md'); created('new.md'); await matcher.refresh(); matcher.created.clear();
      if (reason === 'returned') files.set('old.md', new TFile('old.md'));
      if (reason === 'occupied') plugin.pendingDiffs.set('new.md', plugin.makeDiffCallbacks('new.md', 'other original', matchText));
      if (reason === 'busy') plugin.applying.add('new.md');
      if (reason === 'replaced') plugin.pendingDiffs.set('old.md', {...diff});
      if (reason === 'moved') plugin.app.vault.read = async file => {
        files.delete('new.md'); file.path = 'elsewhere.md'; files.set(file.path, file); return matchText;
      };
      if (reason === 'occupied') assert.equal(await matcher.confirmCandidate('old.md', diff, 'new.md'), false);
      else await assert.rejects(matcher.confirmCandidate('old.md', diff, 'new.md'), /changed|cannot join/);
      assert.equal(diff.path, 'old.md'); assert.equal(diff.oldContent, matchText);
      assert.equal(io.writes, 0);
    } finally { matcher.dispose(); }
  }
});

test('candidate cache and suggestions follow repeated native moves without renewing expiry', async () => {
  const {matcher, lifecycle, deleted, created, files, contents, plugin, io} = matcherSetup();
  try {
    const diff = deleted('old.md'); created('new.md'); await matcher.refresh();
    const candidate = matcher.created.get('new.md');
    const observed = candidate.observed -= 60 * 1000;
    const file = files.get('new.md');
    for (const next of ['nested/new.md', 'elsewhere/final.md']) {
      const previous = file.path;
      files.delete(previous); file.path = next; files.set(next, file);
      contents.set(next, contents.get(previous)); contents.delete(previous);
      lifecycle.rename(file, previous);
      assert.equal(matcher.created.has(previous), false);
      assert.equal(matcher.created.get(next), candidate);
      assert.equal(diff.renameCandidates[0].path, next);
      await matcher.refresh();
      assert.equal(diff.renameCandidates[0].path, next);
      assert.deepEqual(matcher.serializeCandidates(), [[next, observed]]);
    }
    assert.equal(await matcher.confirmCandidate('old.md', diff, file.path), true);
    assert.equal(plugin.pendingDiffs.get(file.path), diff); assert.equal(io.writes, 0);
  } finally { matcher.dispose(); lifecycle.dispose(); }
});

test('saved suggestions follow moves with tracking disabled and no cache', async () => {
  const {matcher, lifecycle, deleted, created, files, contents, plugin} = matcherSetup();
  try {
    const diff = deleted('old.md'); created('new.md'); await matcher.refresh();
    matcher.created.clear(); plugin.settings.trackFileRenames = false;
    const file = files.get('new.md'); files.delete(file.path);
    file.path = 'moved.md'; files.set(file.path, file); contents.set(file.path, matchText);
    lifecycle.rename(file, 'new.md'); await matcher.refresh();
    assert.deepEqual(diff.renameCandidates, [{path: 'moved.md', score: 1}]);
    assert.equal(matcher.created.size, 0);
    assert.equal(await matcher.confirmCandidate('old.md', diff, 'moved.md'), true);
  } finally { matcher.dispose(); lifecycle.dispose(); }
});

test('folder moves migrate nested candidates and review references but respect path boundaries', async () => {
  const {matcher, lifecycle, deleted, created, files, contents, plugin, io} = matcherSetup();
  try {
    const source = deleted('old.md');
    created('folder/a.md'); created('folder/nested/b.md'); created('folder-other/c.md');
    const target = plugin.makeDiffCallbacks('folder/a.md', 'initial', matchText);
    target.draftContent = 'precious draft';
    const editor = target.editorState = EditorState.create({doc: target.draftContent, extensions: [history()]});
    plugin.pendingDiffs.set(target.path, target);
    await matcher.refresh();
    const unaffected = matcher.created.get('folder-other/c.md');
    for (const [path, file] of [...files]) {
      if (!path.startsWith('folder/')) continue;
      files.delete(path); file.path = 'moved/' + path.slice('folder/'.length); files.set(file.path, file);
      contents.set(file.path, contents.get(path)); contents.delete(path);
    }
    lifecycle.rename({path: 'moved'}, 'folder');
    assert.equal(plugin.pendingDiffs.get('moved/a.md'), target);
    assert.equal(target.draftContent, 'precious draft'); assert.equal(target.editorState, editor);
    assert.deepEqual(target.renameSources, ['old.md']);
    assert.deepEqual(new Set(source.renameCandidates.map(c => c.path)), new Set(['moved/a.md', 'moved/nested/b.md', 'folder-other/c.md']));
    assert.equal(matcher.created.get('folder-other/c.md'), unaffected);
    await matcher.refresh();
    assert.equal(await matcher.confirmCandidate('old.md', source, 'moved/a.md'), false);
    assert.equal(await matcher.confirmCandidate('old.md', source, 'moved/nested/b.md'), true);
    assert.equal(target.draftContent, 'precious draft'); assert.equal(io.writes, 0);
  } finally { matcher.dispose(); lifecycle.dispose(); }
});

test('rename collisions preserve destination cache, suggestions and independent drafts', async () => {
  const {matcher, lifecycle, deleted, created, files, contents, plugin, io} = matcherSetup();
  try {
    const source = deleted('old.md'); created('moving.md'); created('occupied.md', 'other cached contents');
    const destinationCache = matcher.created.get('occupied.md');
    const movingReview = plugin.makeDiffCallbacks('moving.md', 'moving original', matchText);
    const destinationReview = plugin.makeDiffCallbacks('occupied.md', 'destination original', 'other cached contents');
    destinationReview.draftContent = 'destination draft';
    plugin.pendingDiffs.set('moving.md', movingReview); plugin.pendingDiffs.set('occupied.md', destinationReview);
    plugin.settings.trackFileRenames = false;
    source.renameCandidates = [{path: 'moving.md', score: 1}, {path: 'occupied.md', score: .85}];
    const file = files.get('moving.md'); files.delete(file.path);
    file.path = 'occupied.md'; files.set(file.path, file); contents.set(file.path, matchText);
    lifecycle.rename(file, 'moving.md');
    assert.equal(matcher.created.get('occupied.md'), destinationCache);
    assert.equal(matcher.created.has('moving.md'), false);
    assert.deepEqual(source.renameCandidates, [{path: 'occupied.md', score: .85}]);
    assert.equal(plugin.pendingDiffs.get('moving.md'), movingReview);
    assert.equal(plugin.pendingDiffs.get('occupied.md'), destinationReview);
    assert.equal(destinationReview.draftContent, 'destination draft');
    assert.equal(await matcher.confirmCandidate('old.md', source, 'occupied.md'), false);
    assert.equal(io.writes, 0);
  } finally { matcher.dispose(); lifecycle.dispose(); }
});

test('moves out of Markdown remove candidates instead of leaving actionable suggestions', async () => {
  const {matcher, lifecycle, deleted, created, files} = matcherSetup();
  try {
    const source = deleted('old.md'); created('new.md'); await matcher.refresh();
    const file = files.get('new.md'); files.delete(file.path);
    file.path = 'new.txt'; file.extension = 'txt'; files.set(file.path, file);
    lifecycle.rename(file, 'new.md');
    assert.equal(matcher.created.size, 0); assert.deepEqual(source.renameCandidates, []);
  } finally { matcher.dispose(); lifecycle.dispose(); }
});

test('native moves cancel an in-flight matching pass before it restores stale paths', async () => {
  const {matcher, lifecycle, deleted, created, files, contents} = matcherSetup();
  try {
    const source = deleted('old.md'); created('new.md'); await matcher.refresh();
    const pending = matcher.refresh();
    const file = files.get('new.md'); files.delete(file.path);
    file.path = 'moved.md'; files.set(file.path, file); contents.set(file.path, matchText);
    lifecycle.rename(file, 'new.md');
    await pending;
    assert.equal(source.renameCandidates[0].path, 'moved.md');
    await matcher.refresh();
    assert.equal(source.renameCandidates[0].path, 'moved.md');
  } finally { matcher.dispose(); lifecycle.dispose(); }
});

test('fingerprints tolerate small edits and reflow, but reject empty and unrelated text', () => {
  const original = fingerprint(matchText);
  assert.equal(similarity(original, fingerprint(matchText)), 1);
  assert.ok(similarity(original, fingerprint(matchText.replace('item_50', 'updated_item'))) > .9);
  assert.ok(similarity(original, fingerprint(matchText.replaceAll('\n', ' '))) > .99);
  assert.equal(fingerprint('   '), null);
  assert.equal(fingerprint('x'.repeat(256 * 1024 + 1)), null);
  assert.equal(similarity(fingerprint('short note'), fingerprint('short changed note')), 0);
  assert.ok(similarity(original, fingerprint('Completely unrelated vocabulary '.repeat(200))) < .8);
});

test('rename candidates are ordered by similarity and support either event order', async () => {
  for (const creationFirst of [false, true]) {
    const {matcher, deleted, created} = matcherSetup();
    try {
      let diff;
      if (!creationFirst) diff = deleted('old.md');
      created('changed.md', matchText.replaceAll('item_50', 'replacement'));
      created('exact.md');
      if (creationFirst) diff = deleted('old.md');
      await matcher.refresh();
      assert.deepEqual(diff.renameCandidates.map(c => c.path), ['exact.md', 'changed.md']);
      assert.equal(diff.renameCandidates[0].score, 1);
      assert.ok(diff.renameCandidates[1].score > .9);
      assert.equal(diff.path, 'old.md'); // Suggestions never associate automatically.
    } finally { matcher.dispose(); }
  }
});

test('ambiguous identical notes remain separate candidates until selected', async () => {
  const {matcher, deleted, created, plugin, io} = matcherSetup();
  try {
    const diff = deleted('old.md'); created('a.md'); created('b.md');
    await matcher.refresh();
    assert.deepEqual(diff.renameCandidates.map(c => c.path), ['a.md', 'b.md']);
    assert.equal(plugin.pendingDiffs.has('old.md'), true);
    assert.equal(io.writes, 0);
  } finally { matcher.dispose(); }
});

test('unresolved deletions can match files delivered much later', async () => {
  const {matcher, deleted, created} = matcherSetup();
  try {
    const diff = deleted('old.md'); await matcher.refresh();
    assert.deepEqual(diff.renameCandidates, []);
    // There is no short source-expiry window for a pending deletion review.
    created('arrived-later.md', matchText.replace('item_42', 'edited_item'));
    await matcher.refresh();
    assert.equal(diff.renameCandidates[0].path, 'arrived-later.md');
  } finally { matcher.dispose(); }
});

test('confirming a changed rename preserves Original and writes no files', async () => {
  const {matcher, deleted, created, plugin, io} = matcherSetup();
  try {
    const diff = deleted('old.md'); const current = matchText.replace('item_42', 'edited_item');
    created('new.md', current); await matcher.refresh();
    await matcher.confirm('old.md', diff, 'new.md', current);
    assert.equal(plugin.pendingDiffs.has('old.md'), false);
    assert.equal(plugin.pendingDiffs.get('new.md'), diff);
    assert.equal(diff.originalPath, 'old.md'); assert.equal(diff.oldContent, matchText);
    assert.equal(diff.draftContent, current); assert.equal(diff.deleted, false);
    assert.equal(io.writes, 0);
  } finally { matcher.dispose(); }
});

test('confirming a rename preserves an edited draft and session history', async () => {
  const {matcher, deleted, created, io} = matcherSetup();
  try {
    const diff = deleted('old.md'); diff.draftContent = 'hand edited draft';
    const state = diff.editorState = EditorState.create({doc: diff.draftContent, extensions: [history()]});
    const current = matchText.replace('item_42', 'remote_edit');
    created('new.md', current); await matcher.refresh();
    await matcher.confirm('old.md', diff, 'new.md', current);
    assert.equal(diff.draftContent, 'hand edited draft'); assert.equal(diff.editorState, state);
    assert.equal(diff.conflicted, true); assert.equal(io.writes, 0);
  } finally { matcher.dispose(); }
});

test('confirmation rechecks preview contents and refuses another edited review', async () => {
  const {matcher, deleted, created, contents, plugin, io} = matcherSetup();
  try {
    const diff = deleted('old.md'); created('new.md'); await matcher.refresh();
    contents.set('new.md', 'changed after preview');
    await assert.rejects(matcher.confirm('old.md', diff, 'new.md', matchText), /changed/);
    contents.set('new.md', matchText);
    const other = plugin.makeDiffCallbacks('new.md', 'initial', matchText);
    other.draftContent = 'precious other draft'; plugin.pendingDiffs.set('new.md', other);
    await assert.rejects(matcher.confirm('old.md', diff, 'new.md', matchText), /cannot join/);
    assert.equal(plugin.pendingDiffs.get('old.md'), diff); assert.equal(other.draftContent, 'precious other draft');
    assert.equal(io.writes, 0);
  } finally { matcher.dispose(); }
});

test('bulk restore and export skip both sides of unresolved rename suggestions', async () => {
  const {matcher, deleted, created, plugin, io} = matcherSetup();
  try {
    const source = deleted('old.md'); created('new.md');
    const target = plugin.makeDiffCallbacks('new.md', 'initial', matchText);
    plugin.pendingDiffs.set('new.md', target); await matcher.refresh();
    assert.deepEqual(target.renameSources, ['old.md']);
    const view = new DiffView({}, {});
    view.sections.set('old.md', {diff: source, mergeView: null});
    view.sections.set('new.md', {diff: target, mergeView: null});
    view.removeFile = path => view.sections.delete(path);
    await view.handleRejectAll();
    assert.equal(view.sections.size, 2); assert.equal(io.writes, 0);
    assert.deepEqual(selectExportEntries(plugin.pendingDiffs), {entries: [], omitted: 2});
    matcher.keepSeparate(source); await matcher.refresh();
    assert.deepEqual(target.renameSources, []);
    assert.equal(selectExportEntries(plugin.pendingDiffs).entries.length, 2);
  } finally { matcher.dispose(); }
});

test('saved uncertain matches stay excluded after restart and revalidate selected paths', async () => {
  const {matcher, deleted, created, plugin} = matcherSetup();
  try {
    deleted('old.md'); created('new.md'); await matcher.refresh();
    const saved = plugin.serializePendingDiffs();
    plugin.pendingDiffs.clear(); await plugin.restorePendingDiffs(saved);
    assert.equal(selectExportEntries(plugin.pendingDiffs).omitted, 1);
    await matcher.restore(); await matcher.refresh();
    assert.equal(plugin.pendingDiffs.get('old.md').renameCandidates[0].path, 'new.md');
  } finally { matcher.dispose(); }
});

test('candidate collection is bounded during bulk creation', () => {
  const {matcher, created} = matcherSetup();
  try {
    for (let i = 0; i < 200; i++) created(`file-${i}.md`, `Nonempty note ${i}`);
    assert.equal(matcher.created.size, 128);
    assert.equal(matcher.created.has('file-0.md'), false);
  } finally { matcher.dispose(); }
});


test('empty creation remains eligible when an external editor fills it later', async () => {
  const {matcher, deleted, created, contents} = matcherSetup();
  try {
    const diff = deleted('old.md'); created('new.md', '');
    await matcher.refresh(); assert.deepEqual(diff.renameCandidates, []);
    contents.set('new.md', matchText); matcher.observe('new.md', matchText);
    await matcher.refresh(); assert.equal(diff.renameCandidates[0].path, 'new.md');
  } finally { matcher.dispose(); }
});

test('disabling matching preserves unresolved suggestions and bulk exclusions', async () => {
  const {matcher, deleted, created, plugin} = matcherSetup();
  try {
    const diff = deleted('old.md'); created('new.md'); await matcher.refresh();
    plugin.settings.trackFileRenames = false; await matcher.refresh();
    assert.equal(diff.renameCandidates[0].path, 'new.md');
    assert.equal(selectExportEntries(plugin.pendingDiffs).omitted, 1);
    matcher.keepSeparate(diff); await matcher.refresh();
    assert.equal(selectExportEntries(plugin.pendingDiffs).omitted, 0);
  } finally { matcher.dispose(); }
});

test('rename confirmation requires a refreshed preview after errors', async () => {
  const modal = Object.create(RenameReviewModal.prototype);
  modal.confirmButton = {disabled: false};
  let message = '';
  modal.status = {addClass() {}, setText(value) { message = value; }};
  modal.path = 'old.md'; modal.diff = {deleted: true}; modal.closed = false;
  let attempts = 0; let closed = false;
  modal.matcher = {async confirm() { attempts++; throw new Error('The files changed. Open a new preview before confirming.'); }};
  modal.close = () => { closed = true; };

  await modal.confirm();
  assert.match(message, /First choose a file/);
  assert.equal(modal.confirmButton.disabled, false);

  modal.selected = {path: 'new.md', content: 'preview'};
  await modal.confirm();
  assert.match(message, /files changed/);
  assert.equal(modal.confirmButton.disabled, true);
  assert.equal(attempts, 1);
  assert.equal(closed, false);

  modal.matcher.confirm = async () => { attempts++; };
  await modal.confirm();
  assert.equal(attempts, 1);
  modal.confirmButton.disabled = false; // Refresh preview succeeds.
  modal.selected.valid = true;
  await modal.confirm();
  assert.equal(attempts, 2);
  assert.equal(closed, true);
});

test('replacement saves compare against the previous baseline', async () => {
  const {plugin, lifecycle, files, file, io} = lifecycleSetup();
  plugin.pendingDiffs.clear();
  plugin.ensureDiffTab = async () => ({addFile() {}});
  files.delete(file.path); lifecycle.deleted(file);
  const replacement = new TFile(file.path);
  files.set(file.path, replacement); io.disk = 'replacement content';
  await plugin.handleCreate(replacement);
  lifecycle.flushDeletions(); lifecycle.dispose();
  assert.equal(plugin.pendingDiffs.get(file.path).oldContent, 'original');
  assert.equal(plugin.pendingDiffs.get(file.path).newContent, 'replacement content');
});

test('missing content reviews preserve edited drafts across restart', async () => {
  const {plugin, diff} = setup();
  diff.draftContent = 'precious edited draft';
  const saved = plugin.serializePendingDiffs();
  plugin.pendingDiffs.clear();
  plugin.app.vault.getAbstractFileByPath = () => null;
  await plugin.restorePendingDiffs(saved);
  const restored = plugin.pendingDiffs.get('note.md');
  assert.equal(restored.draftContent, 'precious edited draft');
  assert.equal(restored.missing, true);
});

test('matching visits older pending sources beyond one bounded batch', async () => {
  const {matcher, deleted, created} = matcherSetup();
  try {
    const oldest = deleted('oldest.md');
    for (let i = 0; i < 129; i++) deleted(`missing-${i}.md`, `different short text ${i}`);
    created('moved.md');
    await matcher.refresh();
    assert.equal(oldest.renameCandidates[0].path, 'moved.md');
    assert.ok(matcher.sources.size <= 128);
  } finally { matcher.dispose(); }
});

test('ignored API writes preserve an existing external review', async () => {
  const {plugin, diff, file, io} = setup();
  plugin.settings.trackApiContentChanges = false;
  file.saving = true; io.disk = 'plugin changed it again';
  plugin.app.vault.cachedRead = async () => io.disk;
  await plugin.handleModify(file);
  assert.equal(plugin.pendingDiffs.get(file.path), diff);
  assert.equal(diff.oldContent, 'original');
  assert.equal(diff.conflicted, true);
});

test('API review is independent of typing review', async () => {
  const {plugin, file, io} = setup();
  plugin.settings.trackApiChanges = true;
  plugin.settings.trackApiContentChanges = true;
  plugin.settings.trackInAppChanges = false;
  plugin.ensureDiffTab = async () => ({addFile() {}});
  plugin.baselines.set(file.path, 'original');
  file.saving = true; io.disk = 'AI API write';
  plugin.app.vault.cachedRead = async () => io.disk;
  await plugin.handleModify(file);
  assert.equal(plugin.pendingDiffs.get(file.path).newContent, 'AI API write');
  assert.equal(plugin.pendingDiffs.get(file.path).internalReview, false);
});

test('external creation opens a review, persists, and rejects to trash', async () => {
  const {plugin, file, io} = setup('new note');
  plugin.pendingDiffs.clear(); plugin.baselineReady = true; plugin.settings.reviewNewFiles = true;
  plugin.ensureDiffTab = async () => ({addFile() {}});
  let trashed = false;
  plugin.app.fileManager = {trashFile: async () => { trashed = true; }};
  await plugin.handleCreate(file);
  await plugin.creationQueue.flush(file.path);
  assert.equal(plugin.pendingDiffs.get(file.path).created, true);
  const saved = plugin.serializePendingDiffs(); plugin.pendingDiffs.clear();
  await plugin.restorePendingDiffs(saved);
  const diff = plugin.pendingDiffs.get(file.path);
  assert.equal(diff.created, true);
  assert.equal(await diff.onReject(), true);
  assert.equal(trashed, true); assert.equal(io.writes, 0);
});

test('creation review refuses to trash contents changed since review', async () => {
  const {plugin, diff, io} = setup(); diff.created = true;
  let trashed = false; plugin.app.fileManager = {trashFile: async () => { trashed = true; }};
  io.disk = 'another device wrote this';
  assert.equal(await diff.onReject(), false);
  assert.equal(trashed, false); assert.equal(diff.conflicted, true);
});

test('editor autosaves do not become plugin reviews when typing review is off', async () => {
  const {plugin, file} = setup('my typing');
  plugin.pendingDiffs.clear(); plugin.settings.trackApiChanges = true;
  plugin.typingContents.set(file.path, 'my typing');
  plugin.baselines.set(file.path, 'my typing');
  file.saving = true;
  plugin.app.vault.cachedRead = async () => 'my typing';
  await plugin.handleModify(file);
  assert.equal(plugin.pendingDiffs.size, 0);
  assert.equal(plugin.baselines.get(file.path), 'my typing');
});

test('delayed URL autosave never reverses a newer editor link conversion', async () => {
  for (const withDraft of [false, true]) {
    const {plugin, file, diff} = setup();
    if (!withDraft) plugin.pendingDiffs.clear();
    else diff.draftContent = 'precious draft';
    plugin.settings.trackApiChanges = true;
    plugin.settings.trackApiContentChanges = true;
    plugin.ensureDiffTab = async () => ({addFile() {}});
    const raw = 'https://example.com/';
    const linked = '[Example](https://example.com/)';
    plugin.typingContents.set(file.path, raw);
    plugin.typingContents.set(file.path, linked);
    plugin.baselines.set(file.path, linked);
    file.saving = true;
    for (const saved of [raw, linked]) {
      plugin.app.vault.cachedRead = async () => saved;
      await plugin.handleModify(file);
      assert.equal(plugin.baselines.get(file.path), linked);
      assert.equal(plugin.pendingDiffs.size, withDraft ? 1 : 0);
      if (withDraft) {
        assert.equal(plugin.pendingDiffs.get(file.path), diff);
        assert.equal(diff.draftContent, 'precious draft');
      }
    }
    if (!withDraft) {
      // A later API write of that same raw URL is a real change, not an autosave.
      plugin.app.vault.cachedRead = async () => raw;
      await plugin.handleModify(file);
      assert.equal(plugin.pendingDiffs.get(file.path).oldContent, linked);
      assert.equal(plugin.pendingDiffs.get(file.path).newContent, raw);
    }
  }
});

test('editor advancing during an autosave read does not rewind the baseline', async () => {
  const {plugin, file} = setup();
  plugin.pendingDiffs.clear(); plugin.settings.trackApiChanges = true;
  plugin.typingContents.set(file.path, 'URL');
  plugin.baselines.set(file.path, 'URL');
  file.saving = true;
  let resolveRead;
  plugin.app.vault.cachedRead = () => new Promise(resolve => { resolveRead = resolve; });
  const pending = plugin.handleModify(file);
  plugin.typingContents.set(file.path, 'Markdown link');
  plugin.baselines.set(file.path, 'Markdown link');
  resolveRead('URL'); await pending;
  assert.equal(plugin.pendingDiffs.size, 0);
  assert.equal(plugin.baselines.get(file.path), 'Markdown link');
});

test('startup reconciles offline edits, creations, deletions and rename candidates', async () => {
  const {plugin, matcher, files, contents} = matcherSetup();
  try {
    plugin.settings.reviewWhileClosed = true;
    plugin.settings.reviewNewFiles = true;
    plugin.savedBaselines = [['edited.md', 'before'], ['old.md', matchText]];
    for (const [path, text] of [['edited.md', 'after'], ['moved.md', matchText]]) {
      files.set(path, new TFile(path)); contents.set(path, text);
    }
    plugin.app.vault.getMarkdownFiles = () => [...files.values()];
    plugin.ensureDiffTab = async () => ({syncFiles() {}});
    let persisted;
    plugin.saveData = async data => { persisted = data; };
    await plugin.initializeBaselinesAndRestore();
    await matcher.refresh();
    assert.equal(plugin.pendingDiffs.get('edited.md').oldContent, 'before');
    assert.equal(plugin.pendingDiffs.get('edited.md').newContent, 'after');
    assert.equal(plugin.pendingDiffs.get('moved.md').created, true);
    assert.equal(plugin.pendingDiffs.get('old.md').renameCandidates[0].path, 'moved.md');
    assert.equal(new Map(persisted.baselines).get('edited.md'), 'after');
  } finally { matcher.dispose(); }
});

test('first startup establishes checkpoints without reviewing existing notes', async () => {
  const {plugin, matcher, files, contents} = matcherSetup();
  try {
    plugin.settings.reviewWhileClosed = true;
    files.set('existing.md', new TFile('existing.md')); contents.set('existing.md', 'existing');
    plugin.app.vault.getMarkdownFiles = () => [...files.values()];
    plugin.saveData = async () => {};
    await plugin.initializeBaselinesAndRestore();
    assert.equal(plugin.pendingDiffs.size, 0);
    assert.equal(plugin.baselines.get('existing.md'), 'existing');
  } finally { matcher.dispose(); }
});

test('startup read failures keep checkpoint text and edited review drafts', async () => {
  const {plugin, matcher, files, deleted} = matcherSetup();
  try {
    plugin.settings.reviewWhileClosed = true;
    const diff = deleted('unreadable.md'); diff.draftContent = 'saved draft';
    plugin.restoredDiffs = plugin.serializePendingDiffs(); plugin.pendingDiffs.clear();
    plugin.savedBaselines = [['unreadable.md', 'previous checkpoint']];
    files.set('unreadable.md', new TFile('unreadable.md'));
    plugin.app.vault.getMarkdownFiles = () => [...files.values()];
    plugin.app.vault.read = async () => { throw new Error('sync lock'); };
    plugin.ensureDiffTab = async () => ({syncFiles() {}});
    plugin.saveData = async () => {};
    await plugin.initializeBaselinesAndRestore();
    assert.equal(plugin.baselines.get('unreadable.md'), 'previous checkpoint');
    assert.equal(plugin.pendingDiffs.get('unreadable.md').draftContent, 'saved draft');
  } finally { matcher.dispose(); }
});

test('startup scan bounds concurrent reads and preserves per-file failures', async () => {
  const files = Array.from({length: 15}, (_, i) => new TFile(`${i}.md`));
  let active = 0, peak = 0;
  const {contents, unavailable} = await readCheckpoint({
    getMarkdownFiles: () => files,
    getAbstractFileByPath: path => files.find(f => f.path === path),
    read: async file => {
      active++; peak = Math.max(active, peak);
      await new Promise(resolve => setTimeout(resolve, 1)); active--;
      if (file.path === '3.md') throw new Error('locked');
      return file.path;
    },
  });
  assert.equal(contents.size, 14); assert.deepEqual([...unavailable], ['3.md']);
  assert.ok(peak <= 4);
});

test('rename dismissal is reversible and manual association can be undone', async () => {
  const {matcher, deleted, created, plugin} = matcherSetup();
  try {
    const diff = deleted('old.md'); created('new.md');
    await matcher.refresh(); matcher.keepSeparate(diff); await matcher.refresh();
    assert.equal(diff.renameCandidates.length, 0);
    matcher.resume(diff); await matcher.refresh();
    assert.equal(diff.renameCandidates[0].path, 'new.md');
    await matcher.confirm('old.md', diff, 'new.md', matchText);
    diff.draftContent = 'draft edited after association';
    await diff.onUndoRename();
    assert.equal(plugin.pendingDiffs.get('old.md'), diff);
    assert.equal(diff.deleted, true);
    assert.equal(diff.draftContent, 'draft edited after association');
    assert.equal(plugin.pendingDiffs.has('new.md'), false);
  } finally { matcher.dispose(); }
});

test('suggestion-only updates leave comparison editors intact', () => {
  const {diff} = setup();
  const view = Object.create(DiffView.prototype);
  view.settings = {trackFileRenames: true};
  view.sections = new Map([['note.md', {diff, layoutKey: view.layoutKey('note.md', diff), mergeView: {sentinel: true}}]]);
  view.updateReviewStatus = () => {};
  view.updateExportAvailability = () => {};
  let rebuilt = false; view.render = () => { rebuilt = true; };
  diff.renameSources = ['missing.md'];
  view.syncFiles(new Map([['note.md', diff]]));
  assert.equal(rebuilt, false);
  assert.equal(view.sections.get('note.md').mergeView.sentinel, true);
});

test('new files establish a baseline by default, remain rename candidates, and later edits are reviewed', async () => {
  const {plugin, matcher, deleted, files, contents} = matcherSetup();
  try {
    plugin.baselineReady = true; plugin.settings.reviewNewFiles = false;
    plugin.ensureDiffTab = async () => ({addFile() {}});
    const source = deleted('old.md');
    const file = new TFile('copied.md'); files.set(file.path, file); contents.set(file.path, matchText);
    await plugin.handleCreate(file);
    await plugin.creationQueue.flush(file.path);
    assert.equal(plugin.pendingDiffs.has(file.path), false);
    assert.equal(plugin.baselines.get(file.path), matchText);
    await matcher.refresh();
    assert.equal(source.renameCandidates[0].path, file.path);
    const changed = matchText + '\nLater edit'; contents.set(file.path, changed);
    await plugin.handleModify(file);
    assert.equal(plugin.pendingDiffs.get(file.path).oldContent, matchText);
    assert.equal(plugin.pendingDiffs.get(file.path).newContent, changed);
    assert.equal(plugin.pendingDiffs.get(file.path).created, false);
  } finally { matcher.dispose(); }
});

test('bulk restoration never applies new or changed reviews outside its confirmation', async () => {
  const {diff} = setup();
  const view = Object.create(DiffView.prototype);
  view.sections = new Map([['note.md', {diff}]]);
  const approved = new Map([['note.md', {diff, decision: reviewDecision(diff)}]]);
  diff.draftContent = 'draft changed while dialog was open';
  view.sections.set('later.md', {diff: {...diff}});
  let restored = 0; view.handleReject = async () => { restored++; };
  await view.handleRejectAll(approved);
  assert.equal(restored, 0);
});

test('keep and restore labels and counts describe actual lifecycle effects', () => {
  const {diff} = setup();
  assert.equal(reviewLabels(diff).keep, 'Keep');
  diff.originalPath = 'old.md';
  assert.equal(reviewLabels(diff).restore, 'Restore old version');
  diff.missing = true;
  assert.equal(reviewLabels(diff).keep, 'Keep deleted');
  const counts = summarizeReviews([diff]);
  assert.equal(counts.keep, 0); assert.equal(counts.restore, 1);
  assert.equal(counts.conflicts, 0); assert.equal(counts.unavailable, 1);
});

test('each status has only the buttons that it needs', () => {
  const labels = fields => reviewLabels(Object.assign(setup().diff, fields));
  const gone = {deleted: true, missing: true}, restore = 'Restore old version';
  assert.deepEqual(labels({}), {keep: 'Keep', restore});
  assert.deepEqual(labels({draftContent: 'edit'}), {keep: 'Save my edit', restore});
  assert.deepEqual(labels({draftContent: 'edit', conflicted: true}), {keep: 'Compare again'});
  assert.deepEqual(labels({created: true}), {keep: 'Keep', restore: 'Move to trash'});
  assert.deepEqual(labels(gone), {keep: 'Keep deleted', restore});
  assert.deepEqual(labels({missing: true, draftContent: 'edit', conflicted: true}), {keep: 'Keep deleted', restore});
  assert.deepEqual(labels({...gone, created: true}), {keep: 'Keep deleted', restore: undefined});
  assert.deepEqual(labels({...gone, renameCandidates: [{path: 'a.md', score: 1}]}), {keep: 'Yes, keep', restore: 'No, different files'});
  assert.deepEqual(labels({renameSources: ['a.md', 'b.md']}), {});
});

test('initial copy create/modify events settle into one baseline, independently of empty-file setting', async () => {
  const {plugin, file, io} = setup('');
  plugin.pendingDiffs.clear(); plugin.baselineReady = true;
  plugin.settings.reviewNewFiles = false; plugin.settings.ignoreEmptyFileChanges = false;
  plugin.ensureDiffTab = async () => ({addFile() {}});
  await plugin.handleCreate(file);
  io.disk = 'initial copied content';
  await plugin.handleModify(file);
  await plugin.creationQueue.flush(file.path);
  assert.equal(plugin.pendingDiffs.size, 0);
  assert.equal(plugin.baselines.get(file.path), 'initial copied content');
  io.disk = 'later edit'; await plugin.handleModify(file);
  assert.equal(plugin.pendingDiffs.get(file.path).oldContent, 'initial copied content');
  assert.equal(plugin.pendingDiffs.get(file.path).newContent, 'later edit');
});


test('editor autosave history expires and stays bounded', () => {
  const originalNow = Date.now;
  let now = 1000;
  Date.now = () => now;
  try {
    const saves = new EditorSaves();
    saves.set('note.md', 'old editor text');
    now += 10001;
    assert.equal(saves.consume('note.md', 'old editor text'), false);
    for (let i = 0; i < 100; i++) saves.set('note.md', `version ${i}`);
    assert.equal(saves.consume('note.md', 'version 0'), false);
    assert.equal(saves.consume('note.md', 'version 99'), true);
    assert.equal(saves.consume('note.md', 'version 99'), false);
    saves.set('large.md', 'x'.repeat(9 * 1024 * 1024));
    assert.equal(saves.entries.length, 0);
  } finally { Date.now = originalNow; }
});


test('Editor API tracking preserves nested calls, receivers, exceptions and cleanup', () => {
  const tracker = new ProgrammaticEdits();
  let path = 'note.md';
  const prototype = {
    replaceRange(text) {
      assert.equal(this, editor);
      assert.equal(tracker.isActive(path), true);
      if (text === 'fail') throw new Error('edit failed');
      return text;
    },
    replaceSelection(text) { return this.replaceRange(text); },
  };
  const editor = Object.create(prototype);
  tracker.sync([{editor, path: () => path}]);
  const wrapped = editor.replaceRange;
  tracker.sync([{editor, path: () => path}]);
  assert.equal(editor.replaceRange, wrapped);
  assert.equal(editor.replaceSelection('link'), 'link');
  assert.equal(tracker.isActive(path), false);
  assert.throws(() => editor.replaceSelection('fail'), /edit failed/);
  assert.equal(tracker.isActive(path), false);
  path = 'renamed.md';
  assert.equal(editor.replaceRange('new text'), 'new text');
  tracker.sync([]);
  assert.equal(Object.hasOwn(editor, 'replaceRange'), false);
  tracker.sync([{editor, path: () => path}]);
  const originalWrapper = editor.replaceRange;
  editor.replaceRange = function(text) { return text; };
  tracker.dispose();
  assert.notEqual(editor.replaceRange, originalWrapper);
  const detached = new ProgrammaticEdits();
  const receiver = {replaceRange() { return detached.isActive('other.md'); }};
  detached.sync([{editor: receiver, path: () => 'other.md'}]);
  const retainedWrapper = receiver.replaceRange;
  detached.dispose();
  assert.equal(retainedWrapper.call(receiver), false);
});


test('programmatic conversion retains older autosave versions and its forward review', async () => {
  const {plugin, file} = setup();
  plugin.pendingDiffs.clear(); plugin.settings.trackApiChanges = true;
  plugin.ensureDiffTab = async () => ({addFile() {}});
  const raw = 'https://example.com/';
  const linked = '[Example](https://example.com/)';
  plugin.typingContents.set(file.path, raw);
  plugin.baselines.set(file.path, raw);
  const editor = {replaceRange() {
    plugin.handleExternalChange(file.path, raw, linked);
    plugin.typingContents.set(file.path, linked);
  }};
  plugin.programmaticEdits.sync([{editor, path: () => file.path}]);
  editor.replaceRange();
  file.saving = true;
  for (const text of [raw, linked]) {
    plugin.app.vault.cachedRead = async () => text;
    await plugin.handleModify(file);
    assert.equal(plugin.pendingDiffs.get(file.path).oldContent, raw);
    assert.equal(plugin.pendingDiffs.get(file.path).newContent, linked);
    assert.equal(plugin.baselines.get(file.path), linked);
  }
  plugin.programmaticEdits.dispose();
});

function persistenceFixture(t) {
  const previousWindow = globalThis.window;
  let now = 0;
  let nextId = 0;
  const timers = new Map();
  globalThis.window = {
    setTimeout(callback, delay) {
      const id = ++nextId;
      timers.set(id, {callback, due: now + delay});
      return id;
    },
    clearTimeout(id) { timers.delete(id); },
  };
  t.after(() => {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  });
  const plugin = new Plugin();
  plugin.persistence = {save: data => plugin.saveData(data)};
  plugin.settings = {reviewWhileClosed: true};
  plugin.baselineReady = true;
  const writes = [];
  plugin.saveData = async data => { writes.push(data); };
  return {plugin, writes, async advance(ms) {
    now += ms;
    for (const [id, timer] of timers) {
      if (timer.due <= now) { timers.delete(id); timer.callback(); }
    }
    await plugin.saveQueue;
  }};
}

test('continuous edits defer full-state persistence until five seconds idle', async t => {
  const {plugin, writes, advance} = persistenceFixture(t);
  let snapshots = 0;
  const serialize = plugin.serializePendingDiffs.bind(plugin);
  plugin.serializePendingDiffs = () => { snapshots++; return serialize(); };
  for (let i = 0; i < 120; i++) {
    plugin.baselines.set('note.md', `edit ${i}`);
    plugin.persistState();
    await advance(250);
  }
  assert.equal(writes.length, 0);
  assert.equal(snapshots, 0);
  await advance(4749);
  assert.equal(writes.length, 0);
  await advance(1);
  assert.equal(writes.length, 1);
  assert.equal(snapshots, 1);
  assert.deepEqual(writes[0].baselines, [['note.md', 'edit 119']]);
  await advance(10000);
  assert.equal(writes.length, 1);
});

test('unload flushes pending drafts and cancels the idle timer', async t => {
  const {plugin, writes, advance} = persistenceFixture(t);
  plugin.app = {vault: {}};
  plugin.pendingDiffs.set('note.md', {oldContent: 'old', newContent: 'new', draftContent: 'draft'});
  plugin.persistState();
  plugin.onunload();
  await plugin.saveQueue;
  assert.equal(writes.length, 1);
  assert.equal(writes[0].pendingDiffs[0].draftContent, 'draft');
  plugin.persistState();
  await advance(10000);
  assert.equal(writes.length, 1);
});

test('explicit saves cancel deferred saves and wait for prior writes', async t => {
  const {plugin, writes, advance} = persistenceFixture(t);
  let release;
  plugin.saveData = data => {
    writes.push(data);
    return new Promise(resolve => { release = resolve; });
  };
  const first = plugin.saveState();
  await Promise.resolve();
  plugin.persistState();
  const second = plugin.saveState();
  plugin.baselines.set('note.md', 'latest');
  assert.equal(writes.length, 1);
  release();
  await first;
  await Promise.resolve();
  assert.equal(writes.length, 2);
  assert.deepEqual(writes[1].baselines, [['note.md', 'latest']]);
  release();
  await second;
  await advance(10000);
  assert.equal(writes.length, 2);
});

test('editor updates defer existing saves without persisting checkpoint-only changes when disabled', async t => {
  const {plugin, writes, advance} = persistenceFixture(t);
  plugin.settings = {enabled: true, reviewWhileClosed: false};
  plugin.getPathForEditorView = () => 'note.md';
  const onUpdate = plugin.createDetectionExtension()[1].value;
  const update = {docChanged: true, transactions: [], state: {doc: {toString: () => 'typed'}}, view: {}};
  onUpdate(update);
  await advance(6000);
  assert.equal(writes.length, 0);
  assert.equal(plugin.baselines.get('note.md'), 'typed');
  plugin.persistState(); // A pending review still needs saving.
  await advance(4000);
  onUpdate(update);
  await advance(4000);
  assert.equal(writes.length, 0);
  await advance(1000);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].baselines, undefined);
});

test('plugin migrates inline data and reloads per-note state through its lifecycle', async () => {
  const files = new Map();
  let disk = {settings: {reviewWhileClosed: true}, baselines: [['note.md', 'before']],
    pendingDiffs: [{path: 'note.md', oldContent: 'before', newContent: 'external', draftContent: 'draft'}]};
  const create = () => {
    const plugin = new Plugin();
    plugin.manifest = {id: 'drift', dir: '.obsidian/plugins/drift'};
    plugin.app = {vault: {adapter: {
      exists: async () => true,
      list: async () => ({files: [...files.keys()], folders: []}),
      mkdir: async () => {},
      read: async path => files.get(path),
      write: async (path, text) => { files.set(path, text); },
      remove: async path => { files.delete(path); },
    }}};
    plugin.loadData = async () => disk;
    plugin.saveData = async data => { disk = JSON.parse(JSON.stringify(data)); };
    return plugin;
  };
  const plugin = create();
  await plugin.loadSettings();
  assert.equal(plugin.savedBaselines[0][1], 'before');
  // Saving before the startup scan must preserve restored data too.
  await plugin.saveState();
  assert.equal(disk.storage.version, 1);
  assert.equal(disk.baselines, undefined);
  assert.equal(disk.pendingDiffs, undefined);
  assert.equal(files.size, 2);
  const reloaded = create();
  await reloaded.loadSettings();
  assert.deepEqual(reloaded.savedBaselines, [['note.md', 'before']]);
  assert.equal(reloaded.restoredDiffs[0].draftContent, 'draft');
});

test('missing legacy reviews survive restart and link with tracking disabled', async () => {
  const {matcher, plugin, files, created, io} = matcherSetup();
  try {
    plugin.settings.trackFileRenames = false;
    plugin.settings.trackFileDeletions = false;
    const entries = ['old.md', 'vokoscreenNG-old.md'].map(path => ({path, oldContent: 'original ' + path, newContent: matchText}));
    await plugin.restorePendingDiffs(entries);
    assert.equal(plugin.pendingDiffs.size, 2);
    const diff = plugin.pendingDiffs.get('old.md');
    assert.equal(diff.missing, true); assert.equal(diff.deleted, undefined);
    created('known.md'); plugin.baselines.set('known.md', matchText);
    await matcher.confirm('old.md', diff, 'known.md', matchText);
    assert.equal(diff.oldContent, 'original old.md');
    assert.equal(plugin.pendingDiffs.get('known.md'), diff);
    assert.equal(plugin.pendingDiffs.has('vokoscreenNG-old.md'), true);
    const saved = plugin.serializePendingDiffs();
    plugin.pendingDiffs.clear(); await plugin.restorePendingDiffs(saved);
    const restored = plugin.pendingDiffs.get('known.md');
    await matcher.undo(restored);
    assert.equal(plugin.pendingDiffs.get('old.md').oldContent, 'original old.md');
    assert.equal(plugin.pendingDiffs.get('old.md').missing, true);
    assert.equal(files.has('known.md'), true); assert.equal(io.writes, 0);
  } finally { matcher.dispose(); }
});

test('manual missing-file linking preserves drafts and refuses independent histories', async () => {
  const {matcher, plugin, created, deleted} = matcherSetup();
  try {
    const diff = deleted('old.md'); diff.deleted = undefined; diff.missing = true;
    diff.draftContent = 'precious draft';
    created('new.md', 'remote revision');
    const other = plugin.makeDiffCallbacks('new.md', 'independent original', 'remote revision');
    plugin.pendingDiffs.set('new.md', other);
    await assert.rejects(matcher.confirm('old.md', diff, 'new.md', 'remote revision'), /cannot join/);
    assert.equal(plugin.pendingDiffs.get('new.md'), other);
    plugin.pendingDiffs.delete('new.md');
    await matcher.confirm('old.md', diff, 'new.md', 'remote revision');
    assert.equal(diff.oldContent, matchText); assert.equal(diff.draftContent, 'precious draft');
    assert.equal(diff.conflicted, true);
  } finally { matcher.dispose(); }
});

test('missing-file controls offer manual linking without rename tracking', () => {
  const buttons = [];
  const container = {empty() {}, removeAttribute() {}, createEl(tag, options) {
    if (tag === 'button') buttons.push(options.text);
    return {addEventListener() {}};
  }};
  renderRenameSuggestions(container, {missing: true}, false);
  assert.deepEqual(buttons, ['Choose another file…']);
});

test('explicit vault search finds known paths, ranks exact matches, and cancels', async () => {
  const {matcher, plugin, created, files} = matcherSetup();
  try {
    plugin.settings.trackFileRenames = false;
    created('known.md'); created('edited.md', matchText + '\nAn additional sentence.');
    for (const file of files.values()) file.stat = {size: 100};
    plugin.app.vault.getMarkdownFiles = () => [...files.values()];
    plugin.baselines.set('known.md', matchText);
    const results = await searchRenameFiles(plugin.app.vault, 'old.md', matchText, () => false, () => {});
    assert.equal(results[0].path, 'known.md'); assert.equal(results[0].score, 1);
    assert.equal(results[1].path, 'edited.md');
    let cancelled = false;
    const stopped = await searchRenameFiles(plugin.app.vault, 'old.md', matchText, () => cancelled, () => { cancelled = true; });
    assert.deepEqual(stopped, []);
  } finally { matcher.dispose(); }
});

test('recent creation metadata survives restart, updates contents and retains expiry', async () => {
  const {matcher, plugin, created, contents, deleted} = matcherSetup();
  try {
    created('new.md', 'first contents');
    const saved = matcher.serializeCandidates();
    matcher.created.clear(); contents.set('new.md', matchText);
    const diff = deleted('old.md'); diff.deleted = undefined; diff.missing = true;
    await matcher.restore(saved); await matcher.refresh();
    assert.equal(diff.renameCandidates[0].path, 'new.md');
    assert.equal(matcher.serializeCandidates()[0][1], saved[0][1]);
    matcher.created.clear(); diff.renameCandidates = [];
    await matcher.restore([['new.md', Date.now() - 31 * 60 * 1000]]);
    assert.deepEqual(matcher.serializeCandidates(), []);
  } finally { matcher.dispose(); }
});

test('manual linking refuses a source that reappears during confirmation', async () => {
  const {matcher, plugin, created, deleted, files} = matcherSetup();
  try {
    const diff = deleted('old.md'); diff.deleted = undefined; diff.missing = true;
    created('new.md');
    plugin.app.vault.read = async () => { files.set('old.md', new TFile('old.md')); return matchText; };
    await assert.rejects(matcher.confirm('old.md', diff, 'new.md', matchText), /changed/);
    assert.equal(plugin.pendingDiffs.get('old.md'), diff);
    assert.equal(plugin.pendingDiffs.has('new.md'), false);
  } finally { matcher.dispose(); }
});

function occupiedMatch(state, {sourceDraft, targetDraft} = {}) {
  const {deleted, created, plugin} = state;
  const source = deleted('old.md');
  source.oldContent = 'earliest original';
  const current = matchText.replace('item_42', 'docs/testreports/item_42');
  created('new.md', current);
  const target = plugin.makeDiffCallbacks('new.md', matchText, current);
  if (sourceDraft !== undefined) source.draftContent = sourceDraft;
  if (targetDraft !== undefined) target.draftContent = targetDraft;
  plugin.pendingDiffs.set('new.md', target);
  return {source, target, current};
}

test('compatible move and subsequent edits combine two reviews without accepting changes', async () => {
  const state = matcherSetup(); const {matcher, plugin, io} = state;
  try {
    const {source, target, current} = occupiedMatch(state);
    await matcher.refresh();
    assert.deepEqual(target.renameSources, ['old.md']);
    await matcher.confirm('old.md', source, 'new.md', current);
    assert.equal(plugin.pendingDiffs.size, 1);
    assert.equal(plugin.pendingDiffs.get('new.md'), source);
    assert.equal(source.oldContent, 'earliest original');
    assert.equal(source.newContent, current); assert.equal(source.draftContent, current);
    assert.equal(source.originalPath, 'old.md'); assert.equal(source.conflicted, false);
    assert.deepEqual(source.renameSources, []); assert.deepEqual(source.renameCandidates, []);
    assert.equal(source.renameUndo.target.oldContent, target.oldContent);
    assert.equal(plugin.baselines.get('new.md'), current);
    assert.equal(io.writes, 0);
    await matcher.undo(source);
    assert.equal(plugin.pendingDiffs.size, 2);
    assert.equal(source.oldContent, 'earliest original');
    assert.equal(plugin.pendingDiffs.get('new.md').oldContent, matchText);
    assert.equal(plugin.pendingDiffs.get('new.md').draftContent, current);
    assert.equal(io.writes, 0);
  } finally { matcher.dispose(); }
});

test('combining preserves the only target draft and its session editor history', async () => {
  const state = matcherSetup(); const {matcher, plugin} = state;
  try {
    const {source, target, current} = occupiedMatch(state, {targetDraft: 'reviewed target draft'});
    const editor = target.editorState = EditorState.create({doc: target.draftContent, extensions: [history()]});
    await matcher.confirm('old.md', source, 'new.md', current);
    assert.equal(source.draftContent, 'reviewed target draft'); assert.equal(source.editorState, editor);
    assert.equal(source.newContent, current); assert.equal(source.conflicted, false);
    const saved = JSON.parse(JSON.stringify(plugin.serializePendingDiffs()));
    plugin.pendingDiffs.clear(); await plugin.restorePendingDiffs(saved);
    const restored = plugin.pendingDiffs.get('new.md');
    await matcher.undo(restored);
    assert.equal(plugin.pendingDiffs.get('new.md').draftContent, 'reviewed target draft');
    assert.equal(plugin.pendingDiffs.get('old.md').oldContent, 'earliest original');
  } finally { matcher.dispose(); }
});

test('association detects draft and destination changes during asynchronous reads', async () => {
  for (const change of ['source', 'target', 'replace']) {
    const state = matcherSetup(); const {matcher, plugin} = state;
    try {
      const {source, target, current} = occupiedMatch(state);
      plugin.app.vault.read = async () => {
        if (change === 'source') source.draftContent = 'changed during read';
        if (change === 'target') target.draftContent = 'changed during read';
        if (change === 'replace') plugin.pendingDiffs.set('new.md', plugin.makeDiffCallbacks('new.md', matchText, current));
        return current;
      };
      await assert.rejects(matcher.confirm('old.md', source, 'new.md', current), /changed/);
      assert.equal(plugin.pendingDiffs.get('old.md'), source); assert.equal(plugin.pendingDiffs.size, 2);
    } finally { matcher.dispose(); }
  }
});

test('association locks both paths across simultaneous confirmations', async () => {
  const state = matcherSetup(); const {matcher, plugin} = state;
  try {
    const {source, current} = occupiedMatch(state);
    let release;
    plugin.app.vault.read = () => new Promise(resolve => { release = () => resolve(current); });
    const pending = matcher.confirm('old.md', source, 'new.md', current);
    await assert.rejects(matcher.confirm('old.md', source, 'new.md', current), /Compare again/);
    release(); await pending;
    assert.equal(plugin.pendingDiffs.size, 1);
  } finally { matcher.dispose(); }
});

test('undo restores competing candidate links without discarding their originals', async () => {
  const state = matcherSetup(); const {matcher, deleted, plugin} = state;
  try {
    const {source, current} = occupiedMatch(state);
    const competitor = deleted('another.md');
    await matcher.refresh();
    assert.ok(competitor.renameCandidates.some(candidate => candidate.path === 'new.md'));
    await matcher.confirm('old.md', source, 'new.md', current);
    assert.equal(plugin.pendingDiffs.get('another.md'), competitor);
    assert.deepEqual(competitor.renameCandidates, []);
    await matcher.undo(source);
    assert.ok(competitor.renameCandidates.some(candidate => candidate.path === 'new.md'));
    assert.deepEqual(new Set(plugin.pendingDiffs.get('new.md').renameSources), new Set(['old.md', 'another.md']));
  } finally { matcher.dispose(); }
});

test('source and two-draft histories require explicit resolution and preserve both alternatives', async () => {
  for (const twoDrafts of [false, true]) {
    const state = matcherSetup(); const {matcher, plugin, io} = state;
    try {
      const {source, target, current} = occupiedMatch(state, {sourceDraft: 'source work', targetDraft: twoDrafts ? 'target work' : undefined});
      await matcher.refresh();
      assert.equal(planAssociation(source, target, current).kind, 'choose');
      assert.equal(await matcher.confirmCandidate('old.md', source, 'new.md'), false);
      await assert.rejects(matcher.confirm('old.md', source, 'new.md', current), /Choose or write/);
      assert.equal(plugin.pendingDiffs.size, 2);
      const preview = matcher.preview(source, 'new.md');
      await matcher.confirm('old.md', source, 'new.md', current, {preview, result: 'explicit combined work'});
      assert.equal(source.oldContent, 'earliest original'); assert.equal(source.newContent, current);
      assert.equal(source.draftContent, 'explicit combined work'); assert.equal(source.conflicted, false);
      const entries = JSON.parse(JSON.stringify(plugin.serializePendingDiffs()));
      plugin.pendingDiffs.clear(); await plugin.restorePendingDiffs(entries);
      const restored = plugin.pendingDiffs.get('new.md');
      restored.onDraftChange('more work after linking');
      await matcher.undo(restored);
      assert.equal(plugin.pendingDiffs.get('old.md').draftContent, 'source work');
      assert.equal(plugin.pendingDiffs.get('new.md').draftContent, twoDrafts ? 'target work' : current);
      assert.ok(restored.savedDrafts.some(draft => draft.content === 'more work after linking'));
      assert.ok(restored.savedDrafts.some(draft => draft.content === 'explicit combined work'));
      restoreSavedDraft(restored, 'more work after linking');
      assert.equal(restored.draftContent, 'more work after linking');
      assert.ok(restored.savedDrafts.some(draft => draft.content === 'source work'));
      assert.equal(io.writes, 0);
    } finally { matcher.dispose(); }
  }
});

test('explicit resolution rejects stale preview drafts and a replaced target review', async () => {
  for (const change of ['source', 'target', 'replacement']) {
    const state = matcherSetup(); const {matcher, plugin} = state;
    try {
      const {source, target, current} = occupiedMatch(state, {sourceDraft: 'source work', targetDraft: 'target work'});
      const preview = matcher.preview(source, 'new.md');
      if (change === 'source') source.draftContent = 'new source work';
      if (change === 'target') target.draftContent = 'new target work';
      if (change === 'replacement') plugin.pendingDiffs.set('new.md', {...target});
      await assert.rejects(matcher.confirm('old.md', source, 'new.md', current, {preview, result: 'old choice'}), /changed/);
      assert.equal(plugin.pendingDiffs.size, 2);
    } finally { matcher.dispose(); }
  }
});

test('conflicted destination drafts must be reconciled against current disk contents', async () => {
  const state = matcherSetup(); const {matcher, contents, plugin} = state;
  try {
    const {source, target, current} = occupiedMatch(state, {targetDraft: 'target work'});
    const latest = current + '\nexternal change'; contents.set('new.md', latest); target.conflicted = true;
    const preview = matcher.preview(source, 'new.md');
    await assert.rejects(matcher.confirm('old.md', source, 'new.md', latest), /Choose or write/);
    await matcher.confirm('old.md', source, 'new.md', latest, {preview, result: 'resolved latest draft'});
    assert.equal(source.newContent, latest); assert.equal(source.conflicted, false);
    await matcher.undo(source);
    const restored = plugin.pendingDiffs.get('new.md');
    assert.equal(restored.draftContent, 'target work'); assert.equal(restored.conflicted, true);
    assert.equal(plugin.baselines.get('new.md'), latest);
  } finally { matcher.dispose(); }
});

test('independent originals and destination lifecycle histories cannot be overridden by draft choice', async () => {
  for (const field of ['original', 'created', 'originalPath', 'deleted', 'renameUndo']) {
    const state = matcherSetup(); const {matcher, plugin} = state;
    try {
      const {source, target, current} = occupiedMatch(state);
      if (field === 'original') target.oldContent = 'unrelated original';
      else target[field] = field === 'originalPath' ? 'another.md' : field === 'renameUndo' ? {sourcePath: 'a.md', targetPath: 'new.md', source: {...target}} : true;
      const preview = matcher.preview(source, 'new.md');
      await assert.rejects(matcher.confirm('old.md', source, 'new.md', current, {preview, result: 'forced choice'}), /cannot join/);
      assert.equal(plugin.pendingDiffs.get('new.md'), target); assert.equal(plugin.pendingDiffs.get('old.md'), source);
    } finally { matcher.dispose(); }
  }
});

test('successive associations retain prior undo after serialization and native target moves', async () => {
  const state = matcherSetup(); const {matcher, deleted, created, plugin, files, contents, lifecycle} = state;
  try {
    const source = deleted('old.md'); created('middle.md');
    await matcher.confirm('old.md', source, 'middle.md', matchText);
    const previous = source.renameUndo;
    files.delete('middle.md'); source.deleted = true; source.missing = true;
    created('new.md');
    await matcher.confirm('middle.md', source, 'new.md', matchText);
    assert.equal(source.renameUndo.source.renameUndo, previous);
    const entries = JSON.parse(JSON.stringify(plugin.serializePendingDiffs()));
    plugin.pendingDiffs.clear(); await plugin.restorePendingDiffs(entries);
    const restored = plugin.pendingDiffs.get('new.md');
    const file = files.get('new.md'); files.delete('new.md'); file.path = 'moved.md'; files.set(file.path, file);
    contents.set('moved.md', matchText); lifecycle.rename(file, 'new.md');
    assert.equal(restored.renameUndo.targetPath, 'moved.md');
    await matcher.undo(restored);
    assert.equal(plugin.pendingDiffs.get('middle.md'), restored);
    assert.equal(restored.renameUndo.sourcePath, 'old.md'); assert.equal(restored.originalPath, 'old.md');
    // Recreate the intermediate destination so the earlier association can also be undone.
    created('middle.md'); restored.deleted = false; restored.missing = false;
    await matcher.undo(restored);
    assert.equal(plugin.pendingDiffs.get('old.md'), restored); assert.equal(restored.renameUndo, undefined);
  } finally { matcher.dispose(); lifecycle.dispose(); }
});

test('reviewing latest associated contents keeps the initial Original and both undo snapshots', async () => {
  const state = matcherSetup(); const {matcher, plugin, contents} = state;
  try {
    const {source, current} = occupiedMatch(state);
    await matcher.confirm('old.md', source, 'new.md', current);
    source.draftContent = 'user work';
    const saved = source.renameUndo;
    contents.set('new.md', current + '\nnew change');
    await source.onReviewLatest();
    const latest = plugin.pendingDiffs.get('new.md');
    assert.equal(latest.oldContent, 'earliest original'); assert.equal(latest.renameUndo, saved);
    assert.equal(latest.draftContent, 'user work');
    await matcher.undo(latest);
    assert.equal(plugin.pendingDiffs.size, 2);
    assert.equal(plugin.pendingDiffs.get('new.md').conflicted, true);
  } finally { matcher.dispose(); }
});

test('undo retains a custom combined result even without subsequent edits', async () => {
  const state = matcherSetup(); const {matcher} = state;
  try {
    const {source, current} = occupiedMatch(state, {sourceDraft: 'source work', targetDraft: 'target work'});
    await matcher.confirm('old.md', source, 'new.md', current, {preview: matcher.preview(source, 'new.md'), result: 'custom merged work'});
    await matcher.undo(source);
    assert.ok(source.savedDrafts.some(draft => draft.content === 'custom merged work'));
    assert.equal(source.draftContent, 'source work');
  } finally { matcher.dispose(); }
});

test('rejecting a single pair preserves other candidates and survives restart and refresh', async () => {
  const state = matcherSetup(); const {matcher, plugin, created} = state;
  try {
    const {source, target} = occupiedMatch(state);
    created('alternative.md');
    await matcher.refresh();
    matcher.separatePair('old.md', 'new.md');
    assert.equal(source.renameDismissed, undefined);
    assert.deepEqual(target.renameSources, []);
    assert.deepEqual(source.renameCandidates.map(candidate => candidate.path), ['alternative.md']);
    const saved = JSON.parse(JSON.stringify(plugin.serializePendingDiffs()));
    plugin.pendingDiffs.clear(); await plugin.restorePendingDiffs(saved); await matcher.refresh();
    const restored = plugin.pendingDiffs.get('old.md');
    assert.deepEqual(restored.renameExcluded, ['new.md']);
    assert.deepEqual(restored.renameCandidates.map(candidate => candidate.path), ['alternative.md']);
    matcher.resume(restored); await matcher.refresh();
    assert.ok(restored.renameCandidates.some(candidate => candidate.path === 'new.md'));
  } finally { matcher.dispose(); }
});

test('reviewing a target separately unlocks it immediately without accepting any changes', async () => {
  const state = matcherSetup(); const {matcher, plugin, deleted, io} = state;
  try {
    const {source, target} = occupiedMatch(state, {targetDraft: 'independent work'});
    const other = deleted('another.md');
    await matcher.refresh();
    assert.equal(target.renameSources.length, 2);
    matcher.separateTarget('new.md');
    assert.deepEqual(target.renameSources, []);
    assert.equal(summarizeReviews([target]).unresolved, 0);
    assert.equal(target.draftContent, 'independent work'); assert.equal(target.oldContent, matchText);
    assert.equal(plugin.pendingDiffs.size, 3); assert.equal(io.writes, 0);
    assert.deepEqual(source.renameExcluded, ['new.md']); assert.deepEqual(other.renameExcluded, ['new.md']);
    await matcher.refresh(); assert.deepEqual(target.renameSources, []);
  } finally { matcher.dispose(); }
});

test('rejected pairs follow native target moves and cannot be restored accidentally by undo', async () => {
  const state = matcherSetup(); const {matcher, deleted, files, contents, lifecycle, plugin} = state;
  try {
    const {source, current} = occupiedMatch(state);
    const other = deleted('another.md'); await matcher.refresh();
    await matcher.confirm('old.md', source, 'new.md', current);
    matcher.separatePair('another.md', 'new.md');
    const file = files.get('new.md'); files.delete('new.md'); file.path = 'moved.md'; files.set(file.path, file);
    contents.set('moved.md', current); lifecycle.rename(file, 'new.md');
    assert.deepEqual(other.renameExcluded, ['moved.md']);
    await matcher.undo(source); await matcher.refresh();
    assert.ok(!other.renameCandidates.some(candidate => candidate.path === 'moved.md'));
    assert.equal(plugin.pendingDiffs.get('moved.md').renameSources.includes('another.md'), false);
  } finally { matcher.dispose(); lifecycle.dispose(); }
});

test('a pair rejected while its preview is open invalidates that confirmation', async () => {
  const state = matcherSetup(); const {matcher, plugin} = state;
  try {
    const {source, current} = occupiedMatch(state); await matcher.refresh();
    const preview = matcher.preview(source, 'new.md');
    matcher.separatePair('old.md', 'new.md');
    await assert.rejects(matcher.confirm('old.md', source, 'new.md', current, {preview}), /changed/);
    assert.equal(plugin.pendingDiffs.size, 2);
  } finally { matcher.dispose(); }
});

test('modal confirmation disables draft controls and invalidates a failed preview', async () => {
  const modal = Object.create(RenameReviewModal.prototype);
  const controls = [{disabled: false}, {disabled: false}];
  modal.resolutionEl = {querySelectorAll() { return controls; }};
  modal.confirmButton = {disabled: false};
  modal.selected = {path: 'new.md', content: 'disk', preview: {}};
  modal.status = {addClass() {}, setText() {}};
  modal.matcher = {async confirm() {
    assert.equal(modal.confirming, true);
    assert.ok(controls.every(control => control.disabled));
    throw new Error('Changed during confirmation');
  }};
  await modal.confirm();
  assert.equal(modal.confirming, false);
  assert.equal(modal.selected.valid, false);
  assert.equal(modal.confirmButton.disabled, true);
});

test('a source draft based on an older observed version can be explicitly reconciled', async () => {
  const state = matcherSetup(); const {matcher, plugin} = state;
  try {
    const {source, target, current} = occupiedMatch(state, {sourceDraft: 'draft based on earlier contents'});
    source.matchContent = matchText + '\nlast source update'; source.conflicted = true;
    target.oldContent = source.matchContent;
    assert.equal(planAssociation(source, target, current).kind, 'choose');
    const preview = matcher.preview(source, 'new.md');
    await matcher.confirm('old.md', source, 'new.md', current, {preview, result: 'reconciled work'});
    assert.equal(source.oldContent, 'earliest original'); assert.equal(source.conflicted, false);
    await matcher.undo(source);
    assert.equal(source.matchContent, matchText + '\nlast source update');
    assert.equal(source.draftContent, 'draft based on earlier contents');
    assert.equal(plugin.pendingDiffs.get('new.md').oldContent, source.matchContent);
  } finally { matcher.dispose(); }
});

test('external change and reversion keep a no-change review until explicit closure', async () => {
  const {plugin, file, io} = setup('original');
  plugin.getExistingDiffView = () => null;
  plugin.ensureDiffTab = async () => ({addFile() {}});
  plugin.pendingDiffs.clear();
  plugin.handleExternalChange(file.path, 'original', 'external');
  io.disk = 'original'; plugin.handleExternalChange(file.path, 'external', 'original');
  const review = plugin.pendingDiffs.get(file.path);
  assert.equal(noContentChanges(review), true); assert.equal(review.returnedToOriginal, true);
  assert.equal(reviewLabels(review).keep, 'Keep');
  const counts = summarizeReviews([review]);
  assert.equal(counts.unchanged, 1); assert.equal(counts.restore, 0);
  assert.equal(selectExportEntries(plugin.pendingDiffs).entries.length, 0);
  const saved = JSON.parse(JSON.stringify(plugin.serializePendingDiffs()));
  plugin.pendingDiffs.clear(); await plugin.restorePendingDiffs(saved);
  const restored = plugin.pendingDiffs.get(file.path);
  assert.equal(noContentChanges(restored), true); assert.equal(restored.returnedToOriginal, true);
  assert.equal(await restored.onCloseUnchanged(), true);
  assert.equal(plugin.pendingDiffs.size, 0); assert.equal(io.disk, 'original'); assert.equal(io.writes, 0);
});

test('restored equal legacy texts do not invent an earlier change', async () => {
  const {plugin, file, io} = setup('original');
  plugin.pendingDiffs.clear();
  await plugin.restorePendingDiffs([{path: file.path, oldContent: 'original', newContent: 'original'}]);
  const restored = plugin.pendingDiffs.get(file.path);
  assert.equal(noContentChanges(restored), true); assert.equal(restored.returnedToOriginal, undefined);
  io.disk = 'next change'; plugin.ensureDiffTab = async () => ({addFile() {}});
  plugin.handleExternalChange(file.path, 'original', io.disk);
  const next = plugin.pendingDiffs.get(file.path);
  assert.equal(noContentChanges(next), false); assert.equal(next.returnedToOriginal, undefined);
  assert.equal(next.oldContent, 'original'); assert.equal(next.newContent, 'next change');
});

test('no-change closure refreshes a newer disk version instead of silently acknowledging it', async () => {
  const {plugin, file, io} = setup('newer disk version');
  const review = plugin.makeDiffCallbacks(file.path, 'original', 'original');
  plugin.pendingDiffs.set(file.path, review);
  assert.equal(await review.onCloseUnchanged(), false);
  assert.equal(plugin.pendingDiffs.get(file.path), review);
  assert.equal(review.oldContent, 'original'); assert.equal(review.newContent, io.disk);
  assert.equal(review.draftContent, io.disk); assert.equal(noContentChanges(review), false);
  assert.equal(io.writes, 0);
});

test('no-change closure preserves a draft edited during the file read', async () => {
  const {plugin, file, io} = setup('original');
  const review = plugin.makeDiffCallbacks(file.path, 'original', 'original');
  plugin.pendingDiffs.set(file.path, review);
  plugin.app.vault.read = async () => { review.onDraftChange('work started during read'); return io.disk; };
  assert.equal(await review.onCloseUnchanged(), false);
  assert.equal(review.draftContent, 'work started during read');
  assert.equal(plugin.pendingDiffs.size, 1); assert.equal(io.writes, 0);
});

test('no-change status never hides lifecycle decisions, conflicts or saved drafts', async () => {
  for (const extra of [{missing:true}, {deleted:true}, {created:true}, {originalPath:'old.md'},
    {conflicted:true}, {draftContent:'edited'}, {renameSources:['old.md']}, {renameCandidates:[{path:'next.md',score:1}]},
    {renameDecisionPending:true}, {matchContent:'new disk version'}, {savedDrafts:[{label:'work',content:'precious'}]},
    {renameUndo:{sourcePath:'old.md',targetPath:'note.md',source:{}}}]) {
    const {plugin, file, io} = setup('original');
    const review = Object.assign(plugin.makeDiffCallbacks(file.path, 'original', 'original'), extra);
    plugin.pendingDiffs.set(file.path, review);
    assert.equal(noContentChanges(review), false, JSON.stringify(extra));
    assert.equal(await review.onCloseUnchanged(), false); assert.equal(plugin.pendingDiffs.size, 1);
    assert.equal(io.writes, 0);
  }
});

test('no-change sections collapse once, allow inspection and reopen on subsequent changes', () => {
  const {plugin, file} = setup('original');
  const review = plugin.makeDiffCallbacks(file.path, 'original', 'original');
  const view = Object.create(DiffView.prototype);
  const section = {diff:review, expanded:true, unchanged:false};
  view.sections = new Map([[file.path, section]]);
  view.updateBulkCounts = () => {};
  view.updateReviewStatus(file.path); assert.equal(section.expanded, false);
  section.expanded = true; // Inspect identical text manually.
  view.updateReviewStatus(file.path); assert.equal(section.expanded, true);
  section.expanded = false;
  review.newContent = review.draftContent = 'new changes';
  view.updateReviewStatus(file.path); assert.equal(section.expanded, true);
  assert.equal(reviewLabels(review).keep, 'Keep');
});

test('an atomic replacement returning original content keeps the explanatory review', async () => {
  const {plugin, diff, io, files} = lifecycleSetup();
  const replacement = new TFile('note.md'); files.set('note.md', replacement); io.disk = 'original';
  await plugin.handleCreate(replacement);
  assert.equal(plugin.pendingDiffs.get('note.md'), diff);
  assert.equal(noContentChanges(diff), true); assert.equal(diff.returnedToOriginal, true);
  assert.equal(io.writes, 0);
});


test('ignore patterns match paths and folder boundaries with literal regex characters', () => {
  for (const [pattern, yes, no] of [
    ['Archive/', 'Archive/sub/note.md', 'Archives/note.md'],
    ['Private/note.md', 'Private/note.md', 'other/Private/note.md'],
    ['*.tmp', 'nested/file.tmp', 'nested/file.md'],
    ['**/draft-*.md', 'nested/draft-note.md', 'nested/normal.md'],
    ['Notes/day-?.md', 'Notes/day-1.md', 'Notes/day-12.md'],
    ['a[1].md', 'a[1].md', 'a1.md'],
    ['/root.md', 'root.md', 'nested/root.md'],
  ]) {
    assert.equal(isIgnored(yes, pattern), true, pattern);
    assert.equal(isIgnored(no, pattern), false, pattern);
  }
  assert.equal(isIgnored('note.md', '# comment\n\n'), false);
});

test('ignored changes establish baselines while existing drafts remain protected', () => {
  const {plugin, file, diff} = setup();
  plugin.settings.ignoreList = '*.md';
  diff.onDraftChange('precious draft');
  plugin.handleExternalChange(file.path, 'external', 'new disk contents');
  assert.equal(diff.draftContent, 'precious draft');
  assert.equal(diff.conflicted, true);
  plugin.pendingDiffs.clear();
  plugin.handleExternalChange(file.path, 'new disk contents', 'ignored update');
  assert.equal(plugin.pendingDiffs.size, 0);
  assert.equal(plugin.baselines.get(file.path), 'ignored update');
});

test('ignore list excludes automatic candidates and deletion reviews', async () => {
  const {matcher, plugin, created, deleted, lifecycle, file, files} = matcherSetup();
  try {
    plugin.settings.ignoreList = 'ignored/';
    const source = deleted('source.md');
    created('ignored/candidate.md');
    await matcher.refresh();
    assert.deepEqual(source.renameCandidates, []);
    file.path = 'ignored/deleted.md'; files.delete(file.path);
    plugin.baselines.set(file.path, 'original');
    lifecycle.deleted(file); lifecycle.flushDeletions();
    assert.equal(plugin.pendingDiffs.has(file.path), false);
  } finally { matcher.dispose(); lifecycle.dispose(); }
});


test('many renames keep only the selected pairs and return all their reviews for one undo', async () => {
  const state = matcherSetup(); const {matcher, plugin, deleted, created, io, contents} = state;
  try {
    const first = deleted('old/first.md'); first.oldContent = 'Earliest original';
    const second = deleted('old/second.md');
    const untouched = deleted('old/untouched.md');
    created('new/first.md'); created('new/second.md', matchText + '\nNew line'); created('new/untouched.md');
    first.renameCandidates = [{path: 'new/first.md', score: 1}];
    second.renameCandidates = [{path: 'new/second.md', score: .98}];
    untouched.renameCandidates = [{path: 'new/untouched.md', score: 1}];
    const rows = await prepareRenameBatch(matcher, plugin.pendingDiffs, ['old/first.md', 'old/second.md'], 'keep');
    assert.equal(rows.length, 2); assert.ok(rows.every(row => !row.reason));
    assert.equal(rows[0].score, 1); assert.ok(rows[1].score < 1);
    const kept = [];
    for (const row of rows) await applyRenameBatchRow(matcher, plugin.pendingDiffs, row, 'keep', reviews => kept.push(...reviews));
    assert.deepEqual(kept, [first, second]);
    assert.deepEqual([...plugin.pendingDiffs.keys()], ['old/untouched.md']);
    assert.equal(plugin.baselines.get('new/second.md'), contents.get('new/second.md'));
    assert.equal(plugin.baselines.has('old/first.md'), false);
    assert.equal(io.writes, 0);
  } finally { matcher.dispose(); }
});

test('batch rename rejects ambiguous candidates and competing sources, including unselected sources', async () => {
  const {matcher, plugin, deleted, created} = matcherSetup();
  try {
    created('one.md'); created('two.md');
    const a = deleted('a.md'), b = deleted('b.md');
    a.renameCandidates = [{path: 'one.md', score: 1}, {path: 'two.md', score: 1}];
    let [row] = await prepareRenameBatch(matcher, plugin.pendingDiffs, ['a.md'], 'keep');
    assert.match(row.reason, /two or more similar files/);
    a.renameCandidates = [{path: 'one.md', score: 1}]; b.renameCandidates = [{path: 'one.md', score: .9}];
    [row] = await prepareRenameBatch(matcher, plugin.pendingDiffs, ['a.md'], 'keep');
    assert.match(row.reason, /Two files are similar to one\.md/);
    await assert.rejects(applyRenameBatchRow(matcher, plugin.pendingDiffs, row, 'keep', () => {}));
    assert.equal(plugin.pendingDiffs.get('a.md'), a);
  } finally { matcher.dispose(); }
});

test('batch rename leaves source and target edited drafts for individual review', async () => {
  for (const side of ['source', 'target', 'both']) {
    const state = matcherSetup(); const {matcher, plugin} = state;
    try {
      const {source, target} = occupiedMatch(state);
      source.renameCandidates = [{path: 'new.md', score: .98}];
      if (side !== 'target') source.draftContent = 'Source draft';
      if (side !== 'source') target.draftContent = 'Target draft';
      const [row] = await prepareRenameBatch(matcher, plugin.pendingDiffs, ['old.md'], 'keep');
      assert.match(row.reason, /edit is not in the file/);
      assert.equal(plugin.pendingDiffs.size, 2);
    } finally { matcher.dispose(); }
  }
});

test('keep accepts a pair with any history, but not a new file that changed after its review', async () => {
  for (const change of ['none', 'history', 'disk']) {
    const state = matcherSetup(); const {matcher, plugin} = state;
    try {
      const {source, target} = occupiedMatch(state);
      source.renameCandidates = [{path: 'new.md', score: .98}];
      if (change === 'history') target.oldContent = 'Unrelated original';
      if (change === 'disk') target.newContent = target.draftContent = 'Older text';
      const [row] = await prepareRenameBatch(matcher, plugin.pendingDiffs, ['old.md'], 'keep');
      if (change === 'disk') { assert.match(row.reason, /changed/); continue; }
      assert.equal(row.reason, undefined);
      let kept;
      await applyRenameBatchRow(matcher, plugin.pendingDiffs, row, 'keep', reviews => { kept = reviews; });
      assert.deepEqual(kept, [source, target]); assert.equal(plugin.pendingDiffs.size, 0);
    } finally { matcher.dispose(); }
  }
});

test('batch rename rechecks file contents, drafts, candidates, and competing claims after preview', async () => {
  for (const change of ['disk', 'draft', 'candidate', 'competition', 'move', 'source-present']) {
    const {matcher, plugin, deleted, created, contents, files} = matcherSetup();
    try {
      const source = deleted('old.md'); created('new.md');
      source.renameCandidates = [{path: 'new.md', score: 1}];
      const [row] = await prepareRenameBatch(matcher, plugin.pendingDiffs, ['old.md'], 'keep');
      if (change === 'disk') contents.set('new.md', 'New external changes');
      if (change === 'draft') source.draftContent = 'New draft';
      if (change === 'candidate') source.renameCandidates.push({path: 'other.md', score: .9});
      if (change === 'competition') deleted('another.md').renameCandidates = [{path: 'new.md', score: 1}];
      if (change === 'move') files.delete('new.md');
      if (change === 'source-present') files.set('old.md', new TFile('old.md'));
      await assert.rejects(applyRenameBatchRow(matcher, plugin.pendingDiffs, row, 'keep', () => {}));
      assert.equal(plugin.pendingDiffs.get('old.md'), source);
      assert.equal(source.originalPath, undefined);
    } finally { matcher.dispose(); }
  }
});

test('batch rename detects changes during preparation and continues after an independent row fails', async () => {
  const {matcher, plugin, deleted, created, contents} = matcherSetup();
  try {
    const a = deleted('a.md'), b = deleted('b.md'); created('new-a.md'); created('new-b.md');
    a.renameCandidates = [{path: 'new-a.md', score: 1}]; b.renameCandidates = [{path: 'new-b.md', score: 1}];
    const read = plugin.app.vault.read;
    plugin.app.vault.read = async file => { a.draftContent = 'Draft during read'; return read(file); };
    const [stale] = await prepareRenameBatch(matcher, plugin.pendingDiffs, ['a.md'], 'keep');
    assert.match(stale.reason, /changed/);
    plugin.app.vault.read = read; a.draftContent = a.newContent;
    const rows = await prepareRenameBatch(matcher, plugin.pendingDiffs, ['a.md', 'b.md'], 'keep');
    contents.set('new-a.md', 'Changed after preview');
    await assert.rejects(applyRenameBatchRow(matcher, plugin.pendingDiffs, rows[0], 'keep', () => {}));
    await applyRenameBatchRow(matcher, plugin.pendingDiffs, rows[1], 'keep', () => {});
    assert.deepEqual([...plugin.pendingDiffs.values()], [a]);
    assert.ok(b);
  } finally { matcher.dispose(); }
});

test('batch separation rejects only selected source links without accepting deletions or drafts', async () => {
  const state = matcherSetup(); const {matcher, plugin, deleted, created, io} = state;
  try {
    const {source, target} = occupiedMatch(state, {sourceDraft: 'Source draft', targetDraft: 'Target draft'});
    source.renameCandidates = [{path: 'new.md', score: .98}]; target.renameSources = ['old.md'];
    const other = deleted('other.md'); created('other-new.md'); other.renameCandidates = [{path: 'other-new.md', score: 1}];
    const [row] = await prepareRenameBatch(matcher, plugin.pendingDiffs, ['old.md'], 'separate');
    await applyRenameBatchRow(matcher, plugin.pendingDiffs, row, 'separate', () => assert.fail('nothing is kept'));
    assert.equal(source.renameDismissed, true); assert.deepEqual(source.renameCandidates, []);
    assert.equal(source.draftContent, 'Source draft'); assert.equal(target.draftContent, 'Target draft');
    assert.deepEqual(target.renameSources, []);
    assert.equal(plugin.pendingDiffs.size, 3);
    assert.equal(other.renameCandidates.length, 1); assert.equal(io.writes, 0);
    matcher.resume(source); assert.equal(source.renameDismissed, false);
  } finally { matcher.dispose(); }
});

test('a folder-sized batch keeps all 46 pairs without writing Markdown', async () => {
  const {matcher, plugin, deleted, created, io} = matcherSetup();
  try {
    const paths = [];
    for (let i = 0; i < 46; i++) {
      const path = `old/folder/note-${i}.md`, target = `new/folder/note-${i}.md`;
      const source = deleted(path); created(target);
      source.renameCandidates = [{path: target, score: 1}]; paths.push(path);
    }
    const rows = await prepareRenameBatch(matcher, plugin.pendingDiffs, paths, 'keep');
    assert.equal(rows.length, 46); assert.ok(rows.every(row => !row.reason));
    for (const row of rows) await applyRenameBatchRow(matcher, plugin.pendingDiffs, row, 'keep', () => {});
    assert.equal(plugin.pendingDiffs.size, 0);
    assert.equal(io.writes, 0);
  } finally { matcher.dispose(); }
});

test('batch checking skips conflicted sources and stale low-similarity suggestions and stops when cancelled', async () => {
  const {matcher, plugin, deleted, created} = matcherSetup();
  try {
    const a = deleted('a.md'), b = deleted('b.md'); created('new-a.md'); created('new-b.md', 'Entirely unrelated text');
    a.conflicted = true;
    a.renameCandidates = [{path: 'new-a.md', score: 1}]; b.renameCandidates = [{path: 'new-b.md', score: .9}];
    let rows = await prepareRenameBatch(matcher, plugin.pendingDiffs, ['a.md', 'b.md'], 'keep');
    assert.match(rows[0].reason, /changed again/); assert.match(rows[1].reason, /changed/);
    let reads = 0;
    const read = plugin.app.vault.read;
    plugin.app.vault.read = async file => { reads++; return read(file); };
    rows = await prepareRenameBatch(matcher, plugin.pendingDiffs, ['a.md', 'b.md'], 'keep', () => reads === 0);
    assert.equal(reads, 1); assert.equal(rows.length, 1);
  } finally { matcher.dispose(); }
});


test('batch confirmation rejects new competing claims or candidate changes during its final file read', async () => {
  for (const change of ['competition', 'candidate']) {
    const {matcher, plugin, deleted, created} = matcherSetup();
    try {
      const source = deleted('old.md'); created('new.md');
      source.renameCandidates = [{path: 'new.md', score: 1}];
      const [row] = await prepareRenameBatch(matcher, plugin.pendingDiffs, ['old.md'], 'keep');
      const read = plugin.app.vault.read;
      plugin.app.vault.read = async file => {
        if (change === 'competition') deleted('competitor.md').renameCandidates = [{path: 'new.md', score: 1}];
        else source.renameCandidates = [];
        return read(file);
      };
      await assert.rejects(applyRenameBatchRow(matcher, plugin.pendingDiffs, row, 'keep', () => {}), /changed/);
      assert.equal(plugin.pendingDiffs.get('old.md'), source);
      assert.equal(source.renameUndo, undefined);
    } finally { matcher.dispose(); }
  }
});

function keepFixture() {
  const {plugin, diff, file, io} = setup();
  const source = plugin.makeDiffCallbacks('old.md', 'original', 'old');
  Object.assign(source, {deleted: true, missing: true, renameCandidates: [{path: file.path, score: 1}]});
  diff.renameSources = ['old.md'];
  plugin.pendingDiffs.set('old.md', source);
  plugin.baselines.set('old.md', 'old');
  const files = new Map([[file.path, file]]);
  const host = {reviews: plugin.pendingDiffs, baselines: plugin.baselines,
    vault: {...plugin.app.vault, getAbstractFileByPath: path => files.get(path) ?? null},
    active: () => true, busy: () => false, changed: () => {}};
  return {host, diff, source, io, files, plugin};
}

test('keep closes the ready files and updates checkpoints without writes', async () => {
  const {host, source, diff, io} = keepFixture();
  Object.assign(source, {renameCandidates: []}); diff.renameSources = [];
  assert.equal(await prepareKeep(host, ['note.md', 'old.md', 'unknown.md']).run(), 2);
  assert.equal(host.reviews.size, 0);
  assert.deepEqual([...host.baselines], [['note.md', 'external']]);
  assert.equal(io.writes, 0);
});

test('keep leaves files with an edit, a conflict or an unseen deletion', async () => {
  for (const fields of [{draftContent: 'draft'}, {savedDrafts: [{content: 'saved'}]}, {conflicted: true}, {missing: true},
      {renameUndo: {resultDraft: 'custom combination', source: {draftContent: 'disk', newContent: 'disk'}}},
      {renameUndo: {source: {draftContent: 'draft', newContent: 'disk'}}}]) {
    const {host, diff} = keepFixture();
    host.reviews.delete('old.md');
    Object.assign(diff, {renameSources: []}, fields);
    assert.equal(await prepareKeep(host, ['note.md']).run(), 0);
    assert.equal(host.reviews.size, 1);
  }
});

test('keep skips files that change during the check without affecting other files', async () => {
  for (const change of ['draft', 'disk', 'reappear', 'unreadable', 'link', 'busy', 'replace']) {
    const {host, source, diff, io, files, plugin} = keepFixture();
    Object.assign(source, {renameCandidates: []}); diff.renameSources = [];
    host.reviews.set('gone.md', {...source, path: 'gone.md'});
    const read = host.vault.read;
    host.vault.read = async file => {
      if (change === 'unreadable') throw Error('unreadable');
      if (change === 'draft') diff.draftContent = 'editing';
      if (change === 'disk') io.disk = 'changed';
      if (change === 'reappear') files.set('old.md', new TFile('old.md'));
      if (change === 'link') diff.renameSources = ['more.md'];
      if (change === 'busy') host.busy = path => path === 'note.md';
      if (change === 'replace') host.reviews.set('note.md', plugin.makeDiffCallbacks('note.md', 'a', 'external'));
      return read(file);
    };
    assert.equal(await prepareKeep(host, ['note.md', 'old.md', 'gone.md']).run(), 2, change);
    assert.deepEqual([...host.reviews.keys()], [change === 'reappear' ? 'old.md' : 'note.md'], change);
    assert.equal(io.writes, 0);
  }
});

test('a rename leaves the list with both files or not at all', async () => {
  for (const paths of [['old.md'], ['note.md'], ['note.md', 'old.md']]) {
    const {host, io} = keepFixture();
    let renamed; host.changed = names => { renamed = names; };
    const keep = prepareKeep(host, paths);
    assert.equal(keepSummary(keep.plan), '1 rename');
    assert.equal(await keep.run(true), 0); // Only files without a question.
    assert.equal(await keep.run(), 2);
    assert.equal(host.reviews.size, 0); assert.equal(io.writes, 0);
    assert.deepEqual(renamed, ['note.md']);
  }
  for (const change of ['disk', 'reappear', 'competitor', 'draft']) {
    const {host, diff, io, files} = keepFixture();
    const keep = prepareKeep(host, ['old.md']);
    if (change === 'disk') io.disk = 'changed';
    if (change === 'reappear') files.set('old.md', new TFile('old.md'));
    if (change === 'competitor') diff.renameSources = ['old.md', 'more.md'];
    if (change === 'draft') diff.draftContent = 'editing';
    assert.equal(await keep.run(), 0, change);
    assert.equal(host.reviews.size, 2, change);
  }
  const {host, diff} = keepFixture();
  diff.draftContent = 'my edit';
  assert.deepEqual(prepareKeep(host, ['old.md']).plan.stay, [{path: 'old.md', reason: 'it belongs to note.md, and it has your edit'}]);
});

test('the keep plan counts files and renames separately, also across folders', () => {
  const reviews = new Map();
  const add = (path, fields = {}) => reviews.set(path, {path, oldContent: 'a', newContent: 'b', draftContent: 'b', conflicted: false, ...fields});
  const pair = (from, to) => {
    add(from, {deleted: true, missing: true, renameCandidates: [{path: to, score: .99}]});
    add(to, {renameSources: [from]});
  };
  add('plain.md');
  for (let i = 0; i < 7; i++) pair(`root${i}.md`, `Area/new${i}.md`);
  for (let i = 0; i < 4; i++) pair(`Area/old${i}.md`, `Area/moved${i}.md`);
  const inFolder = folder => [...reviews.keys()].filter(path => path.includes('/') === !!folder);
  const root = planKeep(reviews, inFolder('')), area = planKeep(reviews, inFolder('Area')), all = planKeep(reviews, reviews.keys());
  assert.equal(keepSummary(root), '1 file + 7 renames');
  assert.equal(keepSummary(area), '11 renames');
  assert.equal(keepSummary(all), '1 file + 11 renames');
  // Two missing files that are similar to one new file are not a clear match.
  add('second.md', {deleted: true, missing: true, renameCandidates: [{path: 'Area/new0.md', score: .9}]});
  reviews.get('Area/new0.md').renameSources.push('second.md');
  const unclear = planKeep(reviews, ['root0.md', 'second.md', 'root1.md']);
  assert.deepEqual(unclear.unclear, ['root0.md', 'second.md']);
  assert.equal(keepSummary(unclear), '2 files + 1 rename');
});

test('a folder is offered with its subfolders only if they have files', () => {
  assert.deepEqual(folderChoices(['Work/a.md', 'Work/Sub/b.md', 'Deep/Only/c.md', 'Workshop/d.md', 'root.md']), [
    {label: 'Vault root', paths: ['root.md']},
    {label: 'Deep and subfolders', paths: ['Deep/Only/c.md']},
    {label: 'Deep/Only', paths: ['Deep/Only/c.md']},
    {label: 'Work', paths: ['Work/a.md']},
    {label: 'Work and subfolders', paths: ['Work/a.md', 'Work/Sub/b.md']},
    {label: 'Work/Sub', paths: ['Work/Sub/b.md']},
    {label: 'Workshop', paths: ['Workshop/d.md']},
  ]);
});

test('folder rules narrow content tracking and advance checkpoints without dropping drafts', () => {
  const {plugin} = setup();
  plugin.pendingDiffs.clear();
  plugin.getExistingDiffView = () => ({addFile() {}, updateReviewStatus() {}});
  plugin.settings.folderRules = [
    {folder: 'Bot', policy: 'edits'}, {folder: 'Bot/Private', policy: 'all'},
    {folder: 'Bot/Archive', policy: 'lifecycle'}, {folder: 'Generated', policy: 'ignore'},
    {folder: 'Text', policy: 'content'},
  ];
  plugin.settings.ignoreList = 'Bot/Private/ignored.md';
  for (const [path, created, review] of [
    ['Bot/a.md', false, false], ['Bot/new.md', true, true], ['Bot/Private/p.md', false, true],
    ['Bot/Private/ignored.md', false, false], ['Bot/Archive/a.md', true, false],
    ['Generated/a.md', false, false], ['Text/a.md', false, true], ['Bots/a.md', false, true],
  ]) {
    plugin.handleExternalChange(path, 'old', 'new', false, created);
    assert.equal(plugin.pendingDiffs.has(path), review, path);
    assert.equal(plugin.baselines.get(path), 'new');
  }
  const pending = plugin.pendingDiffs.get('Bot/new.md');
  pending.onDraftChange('draft');
  plugin.handleExternalChange('Bot/new.md', 'new', 'latest');
  assert.equal(pending.draftContent, 'draft');
  assert.equal(pending.conflicted, true);
});

test('folder rules distinguish lifecycle events and protect existing reviews', () => {
  const settings = {...DEFAULT_SETTINGS, trackFileRenames: true, folderRules: [
    {folder: 'Bot', policy: 'edits'}, {folder: 'Archive', policy: 'lifecycle'},
    {folder: 'Generated', policy: 'ignore'}, {folder: 'Text', policy: 'content'},
  ]};
  const reviews = new Map(), baselines = new Map();
  const lifecycle = new FileLifecycle({settings, baselines, reviews, vault: {getAbstractFileByPath: () => null},
    make: (path, text) => ({path, oldContent: text, newContent: text, draftContent: text}), changed() {}});
  for (const folder of ['Bot', 'Archive', 'Generated', 'Text']) {
    const path = folder + '/a.md';
    baselines.set(path, 'old');
    lifecycle.deleted(new TFile(path));
  }
  lifecycle.flushDeletions();
  assert.deepEqual([...reviews.keys()], ['Bot/a.md', 'Archive/a.md']);
  assert.equal(baselines.size, 0);
  baselines.set('Bot/b.md', 'b');
  lifecycle.rename(new TFile('Bot/c.md'), 'Bot/b.md');
  assert.equal(reviews.get('Bot/c.md').originalPath, 'Bot/b.md');
  lifecycle.dispose();
});

test('a reload waits for the outgoing save before reading its state index', async () => {
  const {plugin} = setup();
  const next = new Plugin();
  next.app = plugin.app;
  let finish, read = false;
  plugin.saveState = () => new Promise(resolve => { finish = resolve; });
  next.loadData = async () => { read = true; return {}; };
  next.manifest = {dir: 'drift'};
  next.app.vault.adapter = {exists: async () => false};
  plugin.onunload();
  const loading = next.loadSettings();
  await Promise.resolve();
  assert.equal(read, false);
  finish();
  await loading;
  assert.equal(read, true);
});

test('fast Keep protects alternative drafts and invalidates stale confirmations', async () => {
  const {diff} = setup();
  const decision = reviewDecision(diff);
  diff.savedDrafts = [{label: 'alternative', content: 'edited'}];
  assert.notDeepEqual(reviewDecision(diff), decision);
  const renamed = {...diff, savedDrafts: undefined, renameUndo: {source: diff}};
  const plan = planKeep(new Map([['one', diff], ['two', renamed]]), ['one', 'two']);
  assert.deepEqual(plan.stay.map(item => item.path), ['one', 'two']);
  assert.equal(keepSummary(plan), '');
  const counts = summarizeReviews([diff, renamed]);
  assert.equal(counts.drafts, 2);
  assert.equal(counts.keep, 0);
});

test('conflicted deletions stay in the remaining queue', async () => {
  const {diff} = setup();
  Object.assign(diff, {deleted: true, missing: true, conflicted: true});
  const counts = summarizeReviews([diff]);
  assert.equal(counts.keep, 0);
  assert.equal(counts.unavailable, 1);
  assert.equal(counts.restore, 1);
  assert.deepEqual(planKeep(new Map([['note.md', diff]]), ['note.md']).stay, [{path: 'note.md', reason: 'it changed again'}]);
});

test('keep move verifies the selected pair and records both histories without writes', async () => {
  const {matcher, plugin, deleted, created, io} = matcherSetup();
  try {
    const source = deleted('old.md');
    created('a.md'); created('b.md');
    const target = plugin.makeDiffCallbacks('b.md', '', matchText);
    target.created = true;
    plugin.pendingDiffs.set('b.md', target);
    await matcher.refresh();
    const move = await matcher.previewMove(source, 'b.md');
    assert.equal(move.reason, undefined);
    let kept;
    await matcher.keepMove(move, (reviews, path) => { kept = [reviews, path]; }, () => true);
    assert.deepEqual(kept, [[source, target], 'b.md']);
    assert.equal(plugin.pendingDiffs.size, 0);
    assert.equal(plugin.baselines.get('b.md'), matchText);
    assert.equal(io.writes, 0);
  } finally { matcher.dispose(); }
});

test('inline move rejects stale previews, ambiguous sources and saved drafts', async () => {
  for (const change of ['disk', 'candidate', 'draft', 'other', 'selection', 'source']) {
    const {matcher, deleted, created, plugin, contents} = matcherSetup();
    try {
      const source = deleted('old.md'); created('new.md'); await matcher.refresh();
      const move = await matcher.previewMove(source, 'new.md');
      if (change === 'disk') contents.set('new.md', 'changed');
      if (change === 'candidate') source.renameCandidates.push({path:'later.md',score:1});
      if (change === 'draft') source.savedDrafts = [{label:'alternative',content:'draft'}];
      if (change === 'other') deleted('other.md').renameCandidates = [{path:'new.md',score:1}];
      if (change === 'source') created('old.md');
      await assert.rejects(matcher.keepMove(move, () => assert.fail('unexpected keep'), () => change !== 'selection'));
      assert.equal(plugin.pendingDiffs.get('old.md'), source);
    } finally { matcher.dispose(); }
  }
});
