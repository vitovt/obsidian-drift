import ObsidianApp from "../pageobjects/ObsidianApp";

async function seed(paths: string[]) {
  await browser.execute(async names => {
    // @ts-expect-error Obsidian global
    const plugin = app.plugins.plugins.drift;
    const vault = plugin.app.vault;
    plugin.pendingDiffs.clear();
    for (const path of names) {
      const folder = path.substring(0, path.lastIndexOf("/"));
      if (folder && !vault.getAbstractFileByPath(folder)) await vault.createFolder(folder);
      if (!vault.getAbstractFileByPath(path)) await vault.create(path, "current");
      plugin.baselines.set(path, "current");
      plugin.pendingDiffs.set(path, plugin.makeDiffCallbacks(path, "original", "current"));
    }
    const view = await plugin.ensureDiffTab();
    view.syncFiles(plugin.pendingDiffs);
  }, paths);
  await ObsidianApp.focusDiffTab();
}

describe("Review modes", () => {
  it("shows one editor, moves, advances and preserves draft history across modes", async () => {
    await seed(["first.md", "second.md", "third.md"]);
    expect(await $(".drift-modes [aria-pressed=true]").getText()).toBe("Continuous");
    await browser.saveScreenshot("/tmp/drift-continuous-stage3.png");
    await $('[aria-label="Collapse all files"]').click();
    await $('.drift-modes [aria-label="Review"]').click();
    await ObsidianApp.waitForDiffSectionCount(1);
    expect((await $$(".cm-mergeView")).length).toBe(1);
    expect(await $(".diff-view-section-header .diff-view-review-labels").isDisplayed()).toBe(true);
    expect(await $(".diff-view-btn-reject").isDisplayed()).toBe(true);
    expect(await $(".diff-view-btn-reject").getText()).toBe("Restore original");
    const openTabs = () => browser.execute(() =>
      // @ts-expect-error Obsidian global
      app.workspace.getLeavesOfType("markdown").filter((leaf: any) => leaf.view.file?.path === "first.md").length);
    const tabs = await openTabs();
    await $(".diff-view-btn-open").click();
    await browser.waitUntil(async () => (await openTabs()) === tabs + 1);
    await ObsidianApp.focusDiffTab();
    await browser.execute(() => {
      // @ts-expect-error Obsidian global
      const editor = app.workspace.getLeavesOfType("external-diff-view")[0].view.sections.get("first.md").mergeView.b;
      editor.dispatch({changes: {from: 0, insert: "draft\n".repeat(150)}});
    });
    await $('[aria-label="Bottom of file"]').click();
    await browser.waitUntil(async () => browser.execute(() => {
      const area = document.querySelector(".diff-view-scroll")!;
      const undo = document.querySelector(".diff-view-history-actions")!.getBoundingClientRect();
      return area.scrollTop > 100 && undo.top >= area.getBoundingClientRect().top && undo.bottom < area.getBoundingClientRect().bottom;
    }));
    await browser.saveScreenshot("/tmp/drift-review-stage3.png");
    await $("button=Overview").click();
    await $('.drift-modes [aria-label="Review"]').click();
    await browser.waitUntil(async () => browser.execute(() => document.querySelector(".diff-view-scroll")!.scrollTop > 100));
    await $('[aria-label="Next file"]').click();
    expect(await $(".diff-view-filepath").getText()).toBe("second.md");
    await $(".diff-view-btn-accept").click();
    await browser.waitUntil(async () => (await $(".diff-view-filepath").getText()) === "third.md");
    await $('[aria-label="Previous file"]').click();
    expect((await ObsidianApp.getMergeViewContent())?.b).toBe("draft\n".repeat(150) + "current");
    await $("button=Continuous").click();
    await ObsidianApp.waitForDiffSectionCount(2);
    expect((await $$(".diff-view-section-header.is-expanded")).length).toBe(0);
    await $(".diff-view-section-left").click();
    await $('.diff-view-history-actions [aria-label="Undo"]').click();
    expect((await ObsidianApp.getMergeViewContent())?.b).toBe("current");
    expect(await ObsidianApp.readFileFromVault("first.md")).toBe("current");
  });

  it("scopes review and acceptance to matches and restores overview state", async () => {
    await seed(["Work/a.md", "Work/b.md", "Work/Sub/c.md", "Personal/d.md"]);
    await $('.drift-modes [aria-label="Overview"]').click();
    expect((await $$(".cm-mergeView")).length).toBe(0);
    expect((await $$(".drift-folder")).length).toBe(3);
    await browser.saveScreenshot("/tmp/drift-overview-stage3.png");
    const work = '.drift-folder-group[aria-label="Work"]';
    expect((await $$(work + " .drift-overview-row")).length).toBe(2);
    expect(await browser.execute(selector => {
      const group = document.querySelector(selector)!;
      return group.querySelector(".drift-overview-row input")!.getBoundingClientRect().left >
        group.querySelector(".drift-folder input")!.getBoundingClientRect().left;
    }, work)).toBe(true);
    await $(work + " .drift-folder .drift-name").click();
    expect((await $$(".drift-overview-row")).length).toBe(2);
    expect(await $('[aria-label="Select Work/Sub/c.md"]').isDisplayed()).toBe(true);
    await $(work + " .drift-folder .drift-name").click();
    await $('[aria-label="Collapse all folders"]').click();
    expect((await $$(".drift-overview-row")).length).toBe(0);
    expect((await $$(".drift-folder")).length).toBe(3);
    expect(await $('[aria-label="Collapse all folders"]').isEnabled()).toBe(false);
    await $('[aria-label="Expand all folders"]').click();
    expect((await $$(".drift-overview-row")).length).toBe(4);
    await $('[aria-label="Select all files"]').click();
    expect((await $$(".drift-overview-row input:checked")).length).toBe(4);
    await $('[aria-label="Deselect all files"]').click();
    expect((await $$(".drift-overview-row input:checked")).length).toBe(0);
    await $('[aria-label="Select Personal/d.md"]').click();
    const search = $('[aria-label="Filter reviews"]');
    await search.setValue("work/");
    expect((await $$(".drift-overview-row")).length).toBe(3);
    expect(await $(".drift-bulk-more").isEnabled()).toBe(false);
    await $('[aria-label="Select matching files"]').click();
    expect((await $$(".drift-overview-row input:checked")).length).toBe(3);
    expect(await $(".drift-bulk").getText()).toContain("1 hidden excluded");
    await $('[aria-label="Deselect matching files"]').click();
    await $('[aria-label="Select matches in Work"]').click();
    await ObsidianApp.clickBulkMenu("Close selected without deciding (2)");
    const modal = $(".diff-keep-modal");
    expect(await modal.getText()).toContain("Work/b.md");
    expect(await modal.getText()).not.toContain("Personal/d.md");
    await modal.$("button=Cancel").click();
    await $(".drift-overview-row .drift-name").click();
    await ObsidianApp.waitForDiffSectionCount(1);
    expect(await $(".diff-view-filepath").getText()).toBe("Work/a.md");
    await $('[aria-label="Next file"]').click();
    expect(await $(".diff-view-filepath").getText()).toBe("Work/b.md");
    await $("button=Overview").click();
    expect(await $('[aria-label="Filter reviews"]').getValue()).toBe("work/");
    expect((await $$(".drift-overview-row input:checked")).length).toBe(2);
    await ObsidianApp.clickBulkMenu("Close selected without deciding (2)");
    await $(".diff-keep-confirm").click();
    await browser.waitUntil(async () => (await $$(".drift-overview-row")).length === 1);
    await $(".drift-overview-row .drift-name").click();
    await $(".diff-view-btn-accept").click();
    await $(".drift-overview-list").waitForDisplayed();
    expect(await $(".drift-overview-list").getText()).toContain("No matching");
    await $("button=Clear filters").click();
    expect(await $(".drift-overview-row .drift-name").getText()).toBe("d.md");
    expect(await $('[aria-label="Select Personal/d.md"]').isSelected()).toBe(true);
  });

  it("opens a large queue in Overview and respects explicit mode preferences on reopen", async () => {
    const reopen = async (preference: string) => {
      await browser.execute(async mode => {
        // @ts-expect-error Obsidian global
        const plugin = app.plugins.plugins.drift;
        plugin.settings.defaultView = mode;
        await plugin.saveSettings();
        plugin.getExistingDiffView()?.leaf.detach();
      }, preference);
      await ObsidianApp.openDiffViewer();
      await ObsidianApp.focusDiffTab();
    };
    await seed(["a.md", "b.md", "c.md", "d.md", "e.md"]);
    await reopen("Automatic");
    await $(".drift-overview-row").waitForDisplayed();
    expect((await $$(".drift-overview-row")).length).toBe(5);
    expect((await $$(".cm-mergeView")).length).toBe(0);
    await reopen("Review");
    await ObsidianApp.waitForDiffSectionCount(1);
    expect(await $(".drift-back").getText()).toBe("Overview");
    await reopen("Continuous");
    await ObsidianApp.waitForDiffSectionCount(5);
  });

  it("refreshes conflict filters and retains the search input on an unchanged sync", async () => {
    await $('.drift-modes [aria-label="Overview"]').click();
    await $('[aria-label="Change type"]').selectByAttribute("value", "Conflict");
    expect((await $$(".drift-overview-row")).length).toBe(0);
    const retained = await browser.execute(() => {
      // @ts-expect-error Obsidian global
      const plugin = app.plugins.plugins.drift;
      const view = plugin.getExistingDiffView();
      const input = document.querySelector(".drift-overview-tools input");
      view.syncFiles(plugin.pendingDiffs);
      const same = input === document.querySelector(".drift-overview-tools input");
      const review = plugin.pendingDiffs.get("a.md");
      review.onDraftChange("draft");
      review.conflicted = true;
      view.updateReviewStatus("a.md");
      return same;
    });
    expect(retained).toBe(true);
    expect(await $(".drift-overview-row .drift-name").getText()).toBe("a.md");
    expect(await $(".drift-kind").getText()).toBe("Conflict");
    expect(await $(".drift-overview-row .drift-row-keep").isExisting()).toBe(false);
  });
});
