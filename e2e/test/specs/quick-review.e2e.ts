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
    await $("button=Close 2 unchanged").click();
    await $(".drift-undo-keep").waitForDisplayed();
    expect(await $(".drift-undo-keep").getText()).toContain("(2)");
    await $("button=Clear filters").click();
    expect((await $$(".drift-overview-row")).length).toBe(3);
    await $(".drift-undo-keep").click();
    await $("button=Close 3 unchanged").waitForDisplayed();
    expect((await $$(".drift-overview-row")).length).toBe(5);
  });
});
