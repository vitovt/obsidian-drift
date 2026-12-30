import {browser, $, $$, expect} from '@wdio/globals';
import ObsidianApp from '../pageobjects/ObsidianApp';

describe('Review header actions', () => {
  it('selects all files, or clears the selection if any file is selected', async () => {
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
    expect(await toggle.getAttribute('aria-label')).toBe('Select all');
    await toggle.click();
    expect(await checked()).toBe(3);
    expect(await toggle.getAttribute('aria-label')).toBe('Select none');
    await toggle.click();
    expect(await checked()).toBe(0);
    await $('.diff-view-select').click();
    expect(await checked()).toBe(1);
    expect(await toggle.getAttribute('aria-pressed')).toBe('mixed');
    expect(await toggle.getAttribute('aria-label')).toBe('Select none');
    await toggle.click();
    expect(await checked()).toBe(0);
    const boxes = await $$('.diff-view-select');
    await boxes[0].click();
    await browser.performActions([{type: 'key', id: 'range-keyboard', actions: [{type: 'keyDown', value: '\uE008'}]}]);
    try { await boxes[2].click(); } finally { await browser.releaseActions(); }
    expect(await checked()).toBe(3);
    await boxes[1].click();
    await browser.performActions([{type: 'key', id: 'range-keyboard', actions: [{type: 'keyDown', value: '\uE008'}]}]);
    try { await boxes[0].click(); } finally { await browser.releaseActions(); }
    expect(await checked()).toBe(1);
    expect(await boxes[2].isSelected()).toBe(true);
    await toggle.click();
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
    await sections[0].$('.drift-more').click();
    await $('.menu-item-title*=Open file in new tab').click();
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

  it('aligns an expanded header with the top of the list, and shows the last file without blank space below', async () => {
    await browser.execute(async () => {
      // @ts-expect-error Obsidian global
      const plugin = app.plugins.plugins.drift;
      plugin.pendingDiffs.clear();
      for (let i = 0; i < 20; i++) {
        const path = `scroll-review-${i}.md`;
        plugin.pendingDiffs.set(path, plugin.makeDiffCallbacks(path, 'Original', 'Current'));
      }
      const view = await plugin.ensureDiffTab();
      view.syncFiles(plugin.pendingDiffs);
    });
    await ObsidianApp.focusDiffTab();
    await ObsidianApp.waitForDiffSectionCount(20);
    await $('[aria-label="Hide all comparisons"]').click();
    const alignment = () => browser.execute(() => {
      const scroll = document.querySelector('.diff-view-scroll')!;
      const header = document.querySelector('.diff-view-section-header.is-expanded')!;
      return Math.abs(header.getBoundingClientRect().top - scroll.getBoundingClientRect().top);
    });
    const sections = await $$('.diff-view-section');
    await sections[3].$('.diff-view-section-left').click();
    await browser.waitUntil(async () => (await alignment()) < 2);
    // Closing a review must not jump to another header.
    await sections[3].$('.diff-view-section-left').click();
    await sections[19].$('.diff-view-section-left').click();
    await browser.waitUntil(async () => browser.execute(() => {
      const scroll = document.querySelector('.diff-view-scroll')!.getBoundingClientRect();
      const last = document.querySelector('.diff-view-section:last-child')!;
      return last.classList.contains('is-current') && Math.abs(last.getBoundingClientRect().bottom - scroll.bottom) < 2;
    }));
    expect(await sections[19].$('.diff-view-btn-accept').isDisplayed()).toBe(true);
    expect(await sections[19].$('.drift-more').isDisplayed()).toBe(true);
  });

});
