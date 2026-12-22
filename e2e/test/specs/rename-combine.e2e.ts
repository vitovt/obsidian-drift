import {browser, $, expect} from '@wdio/globals';
import ObsidianApp from '../pageobjects/ObsidianApp';

// Reproduce the accumulated delete/create/edit state independently of event ordering.
describe('Combining rename reviews', () => {
  it('combines, reloads, undoes and explicitly reconciles two drafts', async () => {
    const a = Array.from({length: 60}, (_, i) => `Paragraph ${i}: [report](reports/item-${i}.md)`).join('\n');
    const b = a.replaceAll('reports/', '../../reports/');
    await ObsidianApp.setReviewSettings({trackFileRenames: true, trackFileDeletions: true, reviewNewFiles: false});
    await ObsidianApp.createNoteViaApi('moved.md', b);
    await browser.execute(async (original: string, current: string) => {
      // @ts-expect-error Obsidian application global
      const plugin = app.plugins.plugins.drift;
      plugin.pendingDiffs.clear();
      const source = plugin.makeDiffCallbacks('old.md', 'Earliest original', original);
      Object.assign(source, {deleted: true, missing: true, matchContent: original});
      const target = plugin.makeDiffCallbacks('moved.md', original, current);
      plugin.pendingDiffs.set('old.md', source); plugin.pendingDiffs.set('moved.md', target);
      plugin.renameMatcher.observe('moved.md', current, true);
      await plugin.renameMatcher.refresh();
      await plugin.ensureDiffTab();
    }, a, b);
    await ObsidianApp.focusDiffTab();
    await ObsidianApp.waitForDiffSectionCount(2);
    await browser.waitUntil(async () => await $('.drift-move-action').isEnabled());
    await $('.drift-has-move .drift-more').click();
    await $('.menu-item-title*=Link and continue editing').click();
    await ObsidianApp.waitForDiffSectionCount(1);
    const read = () => browser.execute(() => {
      // @ts-expect-error Obsidian application global
      const plugin = app.plugins.plugins.drift;
      return [...plugin.pendingDiffs].map(([path, review]: [string, any]) => ({path,
        original: review.oldContent, result: review.draftContent, saved: review.savedDrafts}));
    });
    expect((await read())[0]).toMatchObject({path: 'moved.md', original: 'Earliest original', result: b});
    expect(await ObsidianApp.readFileFromVault('moved.md')).toBe(b);
    await browser.execute(async () => {
      // @ts-expect-error Obsidian application global
      const plugin = app.plugins.plugins.drift;
      // @ts-expect-error Obsidian application global
      await app.plugins.disablePlugin('drift');
      await plugin.saveQueue;
      // @ts-expect-error Obsidian application global
      await app.plugins.enablePlugin('drift');
    });
    await browser.waitUntil(async () => browser.execute(() => {
      // @ts-expect-error Obsidian application global
      return !!app.plugins.plugins.drift?.baselineReady;
    }));
    await ObsidianApp.openDiffViewer();
    await browser.waitUntil(async () => (await $('button=Undo association').isExisting()));
    await ObsidianApp.focusDiffTab();
    await $('button=Undo association').click();
    await ObsidianApp.waitForDiffSectionCount(2);
    await browser.execute(() => {
      // @ts-expect-error Obsidian application global
      const plugin = app.plugins.plugins.drift;
      plugin.pendingDiffs.get('old.md').onDraftChange('source draft');
      plugin.pendingDiffs.get('moved.md').onDraftChange('target draft');
    });
    await browser.waitUntil(async () => await $('.drift-move-action').isEnabled());
    await $('.drift-has-move .drift-more').click();
    await $('.menu-item-title*=Link and continue editing').click();
    const modal = $('.diff-rename-modal'); await modal.waitForDisplayed();
    const confirm = modal.$('button=Confirm rename');
    await browser.waitUntil(async () => (await modal.$('button=Use target draft').isExisting()));
    expect(await confirm.isEnabled()).toBe(false);
    await browser.saveScreenshot('/tmp/drift-rename-resolution.png');
    await modal.$('button=Use target draft').click();
    expect(await confirm.isEnabled()).toBe(true);
    await confirm.click();
    await modal.waitForExist({reverse: true});
    await ObsidianApp.waitForDiffSectionCount(1);
    expect((await read())[0]).toMatchObject({original: 'Earliest original', result: 'target draft'});
    expect(await ObsidianApp.readFileFromVault('moved.md')).toBe(b);
    await browser.execute(() => {
      // @ts-expect-error Obsidian application global
      app.plugins.plugins.drift.pendingDiffs.get('moved.md').onDraftChange('edited after linking');
    });
    await $('button=Undo association').click();
    await ObsidianApp.waitForDiffSectionCount(2);
    expect((await read()).find((r: any) => r.path === 'old.md')).toMatchObject({result: 'source draft',
      saved: [{label: 'Result edited after association', content: 'edited after linking'}]});
    await $('button*=Saved drafts').click();
    await $('button=Restore this draft').click();
    expect((await read()).find((r: any) => r.path === 'old.md').result).toBe('edited after linking');
    expect(await ObsidianApp.readFileFromVault('moved.md')).toBe(b);
  });

  it('offers a usable exit for an independent destination review', async () => {
    const a = Array.from({length: 60}, (_, i) => `Template paragraph ${i}: document item_${i} for later review.`).join('\n');
    const b = a + 'Independent update';
    await ObsidianApp.createNoteViaApi('independent.md', b);
    await browser.execute(async (original: string, current: string) => {
      // @ts-expect-error Obsidian application global
      const plugin = app.plugins.plugins.drift;
      plugin.pendingDiffs.clear();
      const source = plugin.makeDiffCallbacks('missing.md', original, original);
      Object.assign(source, {deleted: true, missing: true, matchContent: original});
      const target = plugin.makeDiffCallbacks('independent.md', 'Different original', current);
      plugin.pendingDiffs.set('missing.md', source); plugin.pendingDiffs.set('independent.md', target);
      plugin.renameMatcher.observe('independent.md', current, true);
      await plugin.renameMatcher.refresh();
      await plugin.ensureDiffTab();
    }, a, b);
    await ObsidianApp.focusDiffTab();
    await ObsidianApp.waitForDiffSectionCount(2);
    // Inspect the link directly from the destination, without finding the source row.
    await $('button=Review link…').click();
    const modal = $('.diff-rename-modal'); await modal.waitForDisplayed();
    await browser.waitUntil(async () => (await modal.$('button=Treat this pair as separate').isExisting()));
    expect(await modal.$('button=Confirm rename').isEnabled()).toBe(false);
    expect(await modal.getText()).toContain('different content history');
    await modal.$('button=Treat this pair as separate').click();
    await modal.waitForExist({reverse: true});
    await browser.waitUntil(async () => browser.execute(() => {
      // @ts-expect-error Obsidian application global
      return app.plugins.plugins.drift.pendingDiffs.get('independent.md').renameSources.length === 0;
    }));
    const result = await browser.execute(() => {
      // @ts-expect-error Obsidian application global
      const plugin = app.plugins.plugins.drift;
      return {count: plugin.pendingDiffs.size, excluded: plugin.pendingDiffs.get('missing.md').renameExcluded,
        original: plugin.pendingDiffs.get('independent.md').oldContent};
    });
    expect(result).toEqual({count: 2, excluded: ['independent.md'], original: 'Different original'});
    expect(await ObsidianApp.readFileFromVault('independent.md')).toBe(b);
  });

});
