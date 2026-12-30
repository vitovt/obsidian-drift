import ObsidianApp from "../pageobjects/ObsidianApp";

describe("Undo keep", () => {
  it("reopens the last folder batch after the tab closes and refuses stale batches", async () => {
    await browser.execute(async () => {
      // @ts-expect-error Obsidian global
      const plugin = app.plugins.plugins.drift;
      plugin.settings.defaultView = "Overview";
      for (const path of ["a.md", "b.md"]) {
        await plugin.app.vault.create(path, "current");
        plugin.baselines.set(path, "current");
        plugin.pendingDiffs.set(path, plugin.makeDiffCallbacks(path, "original", "current"));
      }
      (await plugin.ensureDiffTab()).syncFiles(plugin.pendingDiffs);
    });
    await ObsidianApp.focusDiffTab();
    const keep = async () => {
      await $("button=Keep folder (2)").click();
      await $(".drift-overview-list").waitForExist({reverse: true});
      await $(".drift-undo-keep").waitForDisplayed();
      expect(await $(".status-bar").getText()).toContain("Kept 2 files.");
    };
    await keep();
    await $(".drift-undo-keep").click();
    await $(".drift-overview-list").waitForDisplayed();
    expect((await $$(".drift-overview-row")).length).toBe(2);
    await $(".drift-undo-keep").waitForDisplayed({reverse: true});
    expect(await ObsidianApp.readFileFromVault("a.md")).toBe("current");
    await keep();
    await ObsidianApp.modifyFileExternally("b.md", "newer");
    // The new change opens the Drift tab, so undo moves from the status bar to the tab.
    await ObsidianApp.waitForDiffTab();
    await ObsidianApp.focusDiffTab();
    expect(await $(".drift-undo-keep").isDisplayed()).toBe(false);
    await ObsidianApp.undoKeep();
    await $(".drift-undo-bar").waitForExist({reverse: true});
    expect(await browser.execute(() => {
      // @ts-expect-error Obsidian global
      return app.plugins.plugins.drift.pendingDiffs.has("a.md");
    })).toBe(false);
    expect(await ObsidianApp.readFileFromVault("b.md")).toBe("newer");
  });

  it("shows the number and brings back the edit of a deleted file", async () => {
    await browser.execute(async () => {
      // @ts-expect-error Obsidian global
      const plugin = app.plugins.plugins.drift;
      plugin.pendingDiffs.clear();
      const gone = plugin.makeDiffCallbacks("gone.md", "old", "old");
      Object.assign(gone, {deleted: true, missing: true, deletionOnly: true, draftContent: "my edit"});
      plugin.pendingDiffs.set("gone.md", gone);
      plugin.pendingDiffs.set("other.md", plugin.makeDiffCallbacks("other.md", "before", "after"));
      (await plugin.ensureDiffTab()).syncFiles(plugin.pendingDiffs);
    });
    await ObsidianApp.focusDiffTab();
    await $("button=All together").click();
    await ObsidianApp.waitForDiffSectionCount(2);
    await $(".diff-view-section .diff-view-btn-accept").click();
    await $(".modal").$("button=Keep deleted").click();
    await $(".drift-undo-bar").waitForDisplayed();
    expect(await $(".drift-undo-bar").getText()).toContain("Kept 1 file.");
    await $(".drift-undo-bar button").click();
    await ObsidianApp.waitForDiffSectionCount(2);
    expect(await browser.execute(() => {
      // @ts-expect-error Obsidian global
      return app.plugins.plugins.drift.pendingDiffs.get("gone.md").draftContent;
    })).toBe("my edit");
  });
});
