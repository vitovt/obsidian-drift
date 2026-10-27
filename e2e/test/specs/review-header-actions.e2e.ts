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

  it('opens the current renamed file in a new tab without saving its review draft', async () => {
    await browser.execute(async () => {
      // @ts-expect-error Obsidian global
      const view = app.workspace.getLeavesOfType('external-diff-view')[0].view;
      const editor = view.sections.get('first.md').mergeView.b;
      editor.dispatch({changes: {from: 0, to: editor.state.doc.length, insert: 'Unsaved review draft'}});
      // Open it once: the header action must still create another tab.
      // @ts-expect-error Obsidian global
      const file = app.vault.getAbstractFileByPath('first.md');
      // @ts-expect-error Obsidian global
      await app.workspace.getLeaf('tab').openFile(file);
      // @ts-expect-error Obsidian global
      await app.vault.rename(file, 'renamed.md');
    });
    await ObsidianApp.focusDiffTab();
    const sections = await $$('.diff-view-section');
    expect(await sections[2].$('.diff-view-btn-open').isEnabled()).toBe(false);
    const tabCount = () => browser.execute(() => {
      // @ts-expect-error Obsidian global
      return app.workspace.getLeavesOfType('markdown').filter((leaf: any) => leaf.view.file?.path === 'renamed.md').length;
    });
    const before = await tabCount();
    expect(before).toBe(1);
    await sections[0].$('.diff-view-btn-open').click();
    await browser.waitUntil(async () => (await tabCount()) === before + 1);
    const state = await browser.execute(() => {
      // @ts-expect-error Obsidian global
      const plugin = app.plugins.plugins.drift;
      // @ts-expect-error Obsidian global
      return {active: app.workspace.getActiveFile()?.path, count: plugin.pendingDiffs.size,
        draft: plugin.pendingDiffs.get('renamed.md').draftContent};
    });
    expect(state).toEqual({active: 'renamed.md', count: 3, draft: 'Unsaved review draft'});
    expect(await ObsidianApp.readFileFromVault('renamed.md')).toBe('First current contents');
  });

});
