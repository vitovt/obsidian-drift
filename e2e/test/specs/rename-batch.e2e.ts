import {browser, $, $$, expect} from '@wdio/globals';
import ObsidianApp from '../pageobjects/ObsidianApp';

const original = Array.from({length: 60}, (_, i) => `Paragraph ${i}: report [item](reports/item-${i}.md)`).join('\n');
const current = original.replaceAll('reports/', '../../reports/');

async function seed() {
  await browser.execute(async (a: string, b: string) => {
    // @ts-expect-error Obsidian global
    const plugin = app.plugins.plugins.drift;
    plugin.pendingDiffs.clear();
    const sources = [['first.md', a], ['second.md', b]];
    for (const [path, text] of sources) {
      const source = plugin.makeDiffCallbacks(`old/${path}`, 'Earliest original', a);
      Object.assign(source, {deleted: true, missing: true, matchContent: a, renameCandidates: [{path, score: path === 'first.md' ? 1 : .98}]});
      plugin.pendingDiffs.set(`old/${path}`, source);
      plugin.baselines.set(path, text);
    }
    const target = plugin.makeDiffCallbacks('second.md', a, b);
    target.renameSources = ['old/second.md'];
    plugin.pendingDiffs.set('second.md', target);
    // Use persisted suggestions independently of candidate cache lifetime.
    plugin.renameMatcher.created.clear();
    const view = await plugin.ensureDiffTab();
    view.syncFiles(plugin.pendingDiffs);
    for (const section of view.sections.values()) {
      section.selected = false;
      if (section.checkbox) section.checkbox.checked = false;
    }
    view.updateBulkCounts();
    plugin.persistState();
  }, original, current);
  await ObsidianApp.focusDiffTab();
  await ObsidianApp.waitForDiffSectionCount(3);
  await $('.diff-view-toggle-selection').click();
}

describe('Batch rename decisions', () => {
  it('previews selected pairs, cancels safely, and links without accepting changes', async () => {
    await ObsidianApp.setReviewSettings({trackFileRenames: true, trackFileDeletions: true, reviewNewFiles: false});
    await ObsidianApp.createNoteViaApi('first.md', original);
    await ObsidianApp.createNoteViaApi('second.md', current);
    await seed();
    expect(await $('.diff-view-toolbar .diff-view-btn-accept').isDisplayed()).toBe(false);
    expect(await $('.diff-view-bulk-counts').getAttribute('title')).toContain('bulk keep, restore and export');
    await $('.diff-view-batch-renames').click();
    let modal = $('.diff-rename-batch-modal');
    await modal.waitForDisplayed();
    await browser.waitUntil(async () => (await modal.$('.diff-rename-batch-confirm').isEnabled()));
    expect(await modal.getText()).toContain('2 ready');
    expect(await modal.getText()).toContain('Exact last-version match');
    expect(await modal.getText()).toContain('similar to last version');
    await browser.saveScreenshot('/tmp/drift-rename-batch-preview.png');
    await modal.$('button=Cancel').click();
    await ObsidianApp.waitForDiffSectionCount(3);
    await $('.diff-view-batch-renames').click();
    modal = $('.diff-rename-batch-modal');
    await browser.waitUntil(async () => (await modal.$('.diff-rename-batch-confirm').isEnabled()));
    // Two rapid activations must run the batch only once.
    await browser.execute(() => {
      const button = document.querySelector('.diff-rename-batch-confirm') as HTMLButtonElement;
      button.click(); button.click();
    });
    await browser.waitUntil(async () => (await modal.getText()).includes('2 completed'));
    expect(await modal.$('.diff-rename-batch-confirm').isEnabled()).toBe(true);
    await browser.saveScreenshot('/tmp/drift-rename-batch.png');
    await modal.$('button=Finished').click();
    await ObsidianApp.waitForDiffSectionCount(2);
    const state = await browser.execute(() => {
      // @ts-expect-error Obsidian global
      return [...app.plugins.plugins.drift.pendingDiffs].map(([path, review]: [string, any]) => ({path, original: review.oldContent, undo: !!review.renameUndo, target: !!review.renameUndo?.target}));
    });
    expect(state).toEqual([
      {path: 'first.md', original: 'Earliest original', undo: true, target: false},
      {path: 'second.md', original: 'Earliest original', undo: true, target: true},
    ]);
    expect(await ObsidianApp.readFileFromVault('first.md')).toBe(original);
    expect(await ObsidianApp.readFileFromVault('second.md')).toBe(current);
    await browser.execute(async () => {
      // @ts-expect-error Obsidian global
      const plugin = app.plugins.plugins.drift;
      // @ts-expect-error Obsidian global
      await app.plugins.disablePlugin('drift');
      await plugin.saveQueue;
      // @ts-expect-error Obsidian global
      await app.plugins.enablePlugin('drift');
    });
    await browser.waitUntil(async () => browser.execute(() => {
      // @ts-expect-error Obsidian global
      return !!app.plugins.plugins.drift?.baselineReady;
    }));
    await ObsidianApp.openDiffViewer();
    await browser.waitUntil(async () => (await $$('button=Undo association')).length === 2);
    await ObsidianApp.focusDiffTab();
    await browser.execute(async () => {
      // @ts-expect-error Obsidian global
      const plugin = app.plugins.plugins.drift;
      await plugin.pendingDiffs.get('second.md').onUndoRename();
    });
    await ObsidianApp.waitForDiffSectionCount(3);
    expect(await ObsidianApp.readFileFromVault('second.md')).toBe(current);
  });

  it('rejects selected links without accepting deletions, then enables keep selected', async () => {
    await seed();
    await $('.diff-view-batch-separate').click();
    const modal = $('.diff-rename-batch-modal');
    await modal.waitForDisplayed();
    await browser.waitUntil(async () => (await modal.$('.diff-rename-batch-confirm').isEnabled()));
    await modal.$('.diff-rename-batch-confirm').click();
    await browser.waitUntil(async () => (await modal.getText()).includes('2 completed'));
    await modal.$('button=Finished').click();
    await ObsidianApp.waitForDiffSectionCount(3);
    const state = await browser.execute(() => {
      // @ts-expect-error Obsidian global
      const plugin = app.plugins.plugins.drift;
      return {dismissed: plugin.pendingDiffs.get('old/first.md').renameDismissed,
        second: plugin.pendingDiffs.get('old/second.md').renameDismissed,
        sources: plugin.pendingDiffs.get('second.md').renameSources};
    });
    expect(state).toEqual({dismissed: true, second: true, sources: []});
    expect(await $('button=Keep selected (3)').isEnabled()).toBe(true);
    expect(await ObsidianApp.readFileFromVault('first.md')).toBe(original);
    expect(await ObsidianApp.readFileFromVault('second.md')).toBe(current);
  });
  it('explains skipped drafts and reports a file changed after the batch preview', async () => {
    await seed();
    await browser.execute(() => {
      // @ts-expect-error Obsidian global
      app.plugins.plugins.drift.pendingDiffs.get('old/first.md').onDraftChange('Precious source draft');
    });
    await $('.diff-view-batch-renames').click();
    const modal = $('.diff-rename-batch-modal');
    await modal.waitForDisplayed();
    await browser.waitUntil(async () => (await modal.$('.diff-rename-batch-confirm').isEnabled()));
    expect(await modal.getText()).toContain('1 ready · 1 require individual review');
    expect(await modal.getText()).toContain('An edited draft needs individual review');
    await browser.execute(async () => {
      // @ts-expect-error Obsidian global
      const file = app.vault.getAbstractFileByPath('second.md');
      // @ts-expect-error Obsidian global
      await app.vault.modify(file, 'New change while dialog was open');
    });
    await modal.$('.diff-rename-batch-confirm').click();
    await browser.waitUntil(async () => (await modal.getText()).includes('0 completed · 1 failed'));
    expect(await modal.getText()).toContain('changed');
    await modal.$('button=Finished').click();
    const draft = await browser.execute(() => {
      // @ts-expect-error Obsidian global
      return app.plugins.plugins.drift.pendingDiffs.get('old/first.md').draftContent;
    });
    expect(draft).toBe('Precious source draft');
    await ObsidianApp.waitForDiffSectionCount(3);
    expect(await ObsidianApp.readFileFromVault('second.md')).toBe('New change while dialog was open');
  });

});
