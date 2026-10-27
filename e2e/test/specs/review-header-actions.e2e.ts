import {browser, $, $$, expect} from '@wdio/globals';
import ObsidianApp from '../pageobjects/ObsidianApp';

describe('Review header actions', () => {
  it('selects all from an empty or partial selection and clears a complete selection', async () => {
    await ObsidianApp.createNoteViaApi('first.md', 'First current contents');
    await ObsidianApp.createNoteViaApi('second.md', 'Second current contents');
    await browser.execute(async () => {
      // @ts-expect-error Obsidian global
      const plugin = app.plugins.plugins.drift;
      plugin.pendingDiffs.clear();
      for (const [path, current] of [['first.md', 'First current contents'], ['second.md', 'Second current contents']]) {
        plugin.pendingDiffs.set(path, plugin.makeDiffCallbacks(path, 'Original contents', current));
      }
      const missing = plugin.makeDiffCallbacks('missing.md', 'Missing original', 'Missing result');
      missing.missing = true;
      plugin.pendingDiffs.set('missing.md', missing);
      const view = await plugin.ensureDiffTab();
      view.syncFiles(plugin.pendingDiffs);
    });
    await ObsidianApp.focusDiffTab();
    await ObsidianApp.waitForDiffSectionCount(3);
    const toggle = $('.diff-view-toggle-selection');
    const checked = async () => (await $$('.diff-view-select:checked')).length;
    expect(await checked()).toBe(0);
    expect(await toggle.getAttribute('aria-label')).toBe('Select all files');
    await toggle.click();
    expect(await checked()).toBe(3);
    expect(await toggle.getAttribute('aria-label')).toBe('Clear selection');
    await toggle.click();
    expect(await checked()).toBe(0);
    await $('.diff-view-select').click();
    expect(await checked()).toBe(1);
    expect(await toggle.getAttribute('aria-pressed')).toBe('mixed');
    await toggle.click();
    expect(await checked()).toBe(3);
    await toggle.click();
    expect(await checked()).toBe(0);
  });
});
