import {browser, $, expect} from '@wdio/globals';
import ObsidianApp from '../pageobjects/ObsidianApp';

describe('Reviews whose changes were reverted', () => {
  it('explains the return, persists it, permits inspection and reopens on a new change', async () => {
    const original = 'Original note\n' + Array.from({length: 40}, (_, i) => `Paragraph ${i}: evidence_${i}`).join('\n');
    await ObsidianApp.createNoteViaApi('returned.md', original);
    await ObsidianApp.modifyFileExternally('returned.md', original + '\nExternal update');
    await ObsidianApp.waitForDiffTab(); await ObsidianApp.focusDiffTab();
    await browser.waitUntil(async () => (await ObsidianApp.getMergeViewContent())?.b === original + '\nExternal update');
    await ObsidianApp.modifyFileExternally('returned.md', original);
    await $('.diff-view-unchanged-note').waitForDisplayed();
    expect(await $('.diff-view-unchanged-note').getText()).toContain('changed earlier, then returned');
    expect(await $('.diff-view-unchanged-badge').getText()).toBe('No changes');
    expect(await $('.diff-view-btn-reject').isDisplayed()).toBe(false);
    expect(await $('.diff-view-merge').isDisplayed()).toBe(false);
    expect(await $('button=Close review').isDisplayed()).toBe(true);
    await browser.saveScreenshot('/tmp/drift-unchanged-review.png');
    await $('.diff-view-section-left').click();
    expect(await $('.diff-view-merge').isDisplayed()).toBe(true);
    expect(await ObsidianApp.getMergeViewContent()).toEqual({a: original, b: original});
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
    await $('.diff-view-unchanged-note').waitForExist();
    await ObsidianApp.focusDiffTab();
    expect(await $('.diff-view-unchanged-note').isDisplayed()).toBe(true);
    expect(await $('.diff-view-merge').isDisplayed()).toBe(false);
    await ObsidianApp.modifyFileExternally('returned.md', original + '\nNew external update');
    await browser.waitUntil(async () => (await ObsidianApp.getMergeViewContent())?.b === original + '\nNew external update');
    expect(await $('.diff-view-unchanged-note').isDisplayed()).toBe(false);
    expect(await $('.diff-view-btn-reject').isDisplayed()).toBe(true);
    expect(await $('button=Keep current').isDisplayed()).toBe(true);
    await ObsidianApp.modifyFileExternally('returned.md', original);
    await $('button=Close review').waitForExist();
    const before = await browser.execute(() => {
      // @ts-expect-error Obsidian global
      return app.vault.getAbstractFileByPath('returned.md').stat.mtime;
    });
    await $('button=Close review').click();
    await browser.waitUntil(async () => browser.execute(() => {
      // @ts-expect-error Obsidian global
      return app.plugins.plugins.drift.pendingDiffs.size === 0;
    }));
    const after = await browser.execute(() => {
      // @ts-expect-error Obsidian global
      return app.vault.getAbstractFileByPath('returned.md').stat.mtime;
    });
    expect(after).toBe(before);
    expect(await ObsidianApp.readFileFromVault('returned.md')).toBe(original);
  });
});
