import ObsidianApp from "../pageobjects/ObsidianApp";

describe("Quick review", () => {
  it("closes only matching unchanged files and undoes the batch", async () => {
    await browser.execute(async () => {
      // @ts-expect-error Obsidian global
      const plugin = app.plugins.plugins.drift;
      plugin.settings.defaultView = "Overview";
      for (const path of ["same1.md", "same2.md", "other.md", "changed.md", "draft.md"]) {
        await plugin.app.vault.create(path, "current");
        plugin.baselines.set(path, "current");
        const diff = plugin.makeDiffCallbacks(path, path === "changed.md" ? "before" : "current", "current");
        if (path === "draft.md") diff.draftContent = "edited";
        plugin.pendingDiffs.set(path, diff);
      }
      (await plugin.ensureDiffTab()).syncFiles(plugin.pendingDiffs);
    });
    await ObsidianApp.focusDiffTab();
    await $('[aria-label="Filter reviews"]').setValue("same");
    expect(await $(".drift-keep-ready").getText()).toBe("Keep 2 matching");
    await ObsidianApp.clickBulkMenu("Close 2 unchanged");
    await $(".drift-undo-keep").waitForDisplayed();
    expect(await $(".drift-undo-keep").getText()).toContain("(2)");
    await $("button=Clear filters").click();
    expect((await $$(".drift-overview-row")).length).toBe(3);
    expect(await $(".drift-undo-bar").getText()).toContain("Closed 2 reviews.");
    await $(".drift-undo-bar").$("button=Undo").click();
    await browser.waitUntil(async () => (await $$(".drift-overview-row").length) === 5);
    await $(".drift-undo-bar").waitForExist({reverse: true});
    expect((await $$(".drift-overview-row")).length).toBe(5);
    await browser.saveScreenshot("/tmp/drift-overview7.png");
    await $("button=Review 1 other").click();
    expect(await $(".diff-view-filepath").getText()).toBe("draft.md");
    await $("button=Overview").click();
    expect(await browser.execute(() => {
      const button = document.querySelector<HTMLButtonElement>('.drift-modes [aria-label="Continuous"]')!;
      if (!button.title) return false;
      button.click();
      return button.getAttribute("aria-busy") === "true" && !!button.querySelector(".drift-loading");
    })).toBe(true);
    await $(".diff-view-toolbar").waitForDisplayed();
    expect(await $(".drift-loading").isExisting()).toBe(false);
    await $('[aria-label="Collapse all files"]').click();
    await browser.saveScreenshot("/tmp/drift-compact.png");
    await $('[aria-label="More actions for changed.md"]').click();
    await $(".menu-item-title*=Restore original").click();
    await $(".modal").$("button=Cancel").click();
    expect(await ObsidianApp.readFileFromVault("changed.md")).toBe("current");
    await $("button=Review 1 other").click();
    expect(await browser.execute(() => {
      const button = document.querySelector<HTMLButtonElement>('.drift-modes [aria-label="Continuous"]')!;
      if (!button.title) return false;
      button.click();
      return button.getAttribute("aria-busy") === "true" && !!button.querySelector(".drift-loading");
    })).toBe(true);
    await $(".diff-view-toolbar").waitForDisplayed();
    expect(await $(".drift-loading").isExisting()).toBe(false);
    expect((await $$(".diff-view-section-header.is-expanded")).length).toBe(0);
    await $("button=Keep 4 ready").click();
    await ObsidianApp.waitForDiffSectionCount(1);
    expect(await ObsidianApp.readFileFromVault("draft.md")).toBe("current");
  });
});
