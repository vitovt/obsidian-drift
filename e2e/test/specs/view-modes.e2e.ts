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
    expect(await $(".drift-modes [aria-pressed=true]").getText()).toBe("All together");
    await browser.saveScreenshot("/tmp/drift-continuous-stage3.png");
    await $('[aria-label="Hide all comparisons"]').click();
    await $(".drift-modes").$("button=One by one").click();
    await ObsidianApp.waitForDiffSectionCount(1);
    expect((await $$(".cm-mergeView")).length).toBe(1);
    expect(await $(".diff-view-section-header .diff-view-review-labels").isDisplayed()).toBe(true);
    expect(await $(".diff-view-btn-reject").isDisplayed()).toBe(true);
    expect(await $(".diff-view-btn-reject").getText()).toBe("Restore old version");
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
    await $('[aria-label="Go to bottom"]').click();
    await browser.waitUntil(async () => browser.execute(() => {
      const area = document.querySelector(".diff-view-scroll")!;
      const undo = document.querySelector(".diff-view-history-actions")!.getBoundingClientRect();
      return area.scrollTop > 100 && undo.top >= area.getBoundingClientRect().top && undo.bottom < area.getBoundingClientRect().bottom;
    }));
    await browser.saveScreenshot("/tmp/drift-review-stage3.png");
    await $("button=List").click();
    await $(".drift-modes").$("button=One by one").click();
    await browser.waitUntil(async () => browser.execute(() => document.querySelector(".diff-view-scroll")!.scrollTop > 100));
    await $('[aria-label="Next file"]').click();
    expect(await $(".diff-view-filepath").getText()).toBe("second.md");
    await $(".diff-view-btn-accept").click();
    await browser.waitUntil(async () => (await $(".diff-view-filepath").getText()) === "third.md");
    await $('[aria-label="Previous file"]').click();
    expect((await ObsidianApp.getMergeViewContent())?.b).toBe("draft\n".repeat(150) + "current");
    await $("button=All together").click();
    await ObsidianApp.waitForDiffSectionCount(2);
    expect((await $$(".diff-view-section-header.is-expanded")).length).toBe(0);
    await $(".diff-view-section-left").click();
    await $('.diff-view-history-actions [aria-label="Undo"]').click();
    expect((await ObsidianApp.getMergeViewContent())?.b).toBe("current");
    expect(await ObsidianApp.readFileFromVault("first.md")).toBe("current");
  });

  it("scopes review and acceptance to matches and restores overview state", async () => {
    await seed(["Work/a.md", "Work/b.md", "Work/Sub/c.md", "Personal/d.md"]);
    await $(".drift-modes").$("button=List").click();
    expect((await $$(".cm-mergeView")).length).toBe(0);
    expect((await $$(".drift-folder")).length).toBe(3);
    await browser.saveScreenshot("/tmp/drift-overview-stage3.png");
    const work = '.drift-folder-group[data-path="Work"]';
    expect((await $$(work + " .drift-overview-row")).length).toBe(2);
    expect(await browser.execute(selector => {
      const group = document.querySelector(selector)!;
      return group.querySelector(".drift-overview-row input")!.getBoundingClientRect().left >
        group.querySelector(".drift-folder input")!.getBoundingClientRect().left;
    }, work)).toBe(true);
    await $(work + " .drift-folder .drift-name").click();
    expect((await $$(".drift-overview-row")).length).toBe(2);
    expect(await $('[data-path="Work/Sub/c.md"] input').isDisplayed()).toBe(true);
    await $(work + " .drift-folder .drift-name").click();
    await $('[aria-label="Close all folders"]').click();
    expect((await $$(".drift-overview-row")).length).toBe(0);
    expect((await $$(".drift-folder")).length).toBe(3);
    expect(await $('[aria-label="Close all folders"]').isEnabled()).toBe(false);
    await $('[aria-label="Open all folders"]').click();
    expect((await $$(".drift-overview-row")).length).toBe(4);
    await $('[aria-label="Select all"]').click();
    expect((await $$(".drift-overview-row input:checked")).length).toBe(4);
    await $('[aria-label="Select none"]').click();
    expect((await $$(".drift-overview-row input:checked")).length).toBe(0);
    await $('[data-path="Personal/d.md"] input').click();
    const search = $(".drift-review-bar input");
    await search.setValue("work/");
    expect((await $$(".drift-overview-row")).length).toBe(3);
    expect(await $(".drift-bulk-more").isEnabled()).toBe(false);
    expect(await $(".drift-summary").getText()).toContain("3 of 4 files shown · 1 selected but hidden");
    await $('[aria-label="Select all in Work"]').click();
    expect(await $(".drift-keep-ready").getText()).toBe("Keep 2 files");
    expect(await $(".drift-summary").getText()).toContain("2 selected · 1 more selected but hidden");
    await $(".drift-overview-row .drift-name").click();
    await ObsidianApp.waitForDiffSectionCount(1);
    expect(await $(".diff-view-filepath").getText()).toBe("Work/a.md");
    await $('[aria-label="Next file"]').click();
    expect(await $(".diff-view-filepath").getText()).toBe("Work/b.md");
    await $("button=List").click();
    expect(await $(".drift-review-bar input").getValue()).toBe("work/");
    expect((await $$(".drift-overview-row input:checked")).length).toBe(2);
    await $(".drift-keep-ready").click();
    await browser.waitUntil(async () => (await $$(".drift-overview-row")).length === 1);
    await $(".drift-overview-row .drift-name").click();
    await $(".diff-view-btn-accept").click();
    await $(".drift-overview-list").waitForDisplayed();
    expect(await $(".drift-overview-list").getText()).toContain("No files to show");
    await $('[aria-label="Show all files"]').click();
    expect(await $(".drift-overview-row .drift-name").getText()).toBe("d.md");
    expect(await $('[data-path="Personal/d.md"] input').isSelected()).toBe(true);
    expect(await $('[aria-label="Show all files"]').isDisplayed()).toBe(false);
    await search.setValue("nothing");
    await $('[aria-label="Select none"]').click();
    await $('[aria-label="Show all files"]').click();
    expect(await $('[data-path="Personal/d.md"] input').isSelected()).toBe(false);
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
    expect(await $(".drift-back").getText()).toBe("List");
    await reopen("Continuous");
    await ObsidianApp.waitForDiffSectionCount(5);
  });

  it("refreshes conflict filters and retains the search input on an unchanged sync", async () => {
    await $(".drift-modes").$("button=List").click();
    const conflict = (path: string) => browser.execute(name => {
      // @ts-expect-error Obsidian global
      const plugin = app.plugins.plugins.drift;
      const review = plugin.pendingDiffs.get(name);
      review.onDraftChange("draft");
      review.conflicted = true;
      plugin.getExistingDiffView().updateReviewStatus(name);
    }, path);
    // A status without files cannot be selected.
    await $(".drift-filter").click();
    expect(await browser.execute(() => [...document.querySelectorAll(".menu .menu-item.is-disabled .drift-menu-title")].map(el => el.textContent))).toContain("Compare again?");
    await ObsidianApp.clickMenuItem("All files");
    await conflict("b.md");
    await ObsidianApp.chooseFilter("Compare again?");
    expect(await $$(".drift-overview-row .drift-name").map(name => name.getText())).toEqual(["b.md"]);
    const retained = await browser.execute(() => {
      // @ts-expect-error Obsidian global
      const plugin = app.plugins.plugins.drift;
      const view = plugin.getExistingDiffView();
      const input = document.querySelector(".drift-review-bar input");
      view.syncFiles(plugin.pendingDiffs);
      return input === document.querySelector(".drift-review-bar input");
    });
    expect(retained).toBe(true);
    await conflict("a.md");
    expect((await $$(".drift-overview-row")).length).toBe(2);
    expect(await $(".drift-overview-row .drift-name").getText()).toBe("a.md");
    expect(await $(".drift-kind").getText()).toBe("Compare again?");
    expect(await $(".drift-overview-row .drift-row-keep").isExisting()).toBe(false);
  });
});
