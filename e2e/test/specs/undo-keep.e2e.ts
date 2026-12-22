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
      await $("button=Keep folder (2)…").click();
      await $(".diff-keep-confirm").click();
      await $(".drift-overview-list").waitForExist({reverse: true});
      expect(await $(".drift-undo-keep").getText()).toContain("(2)");
    };
    await keep();
    await $(".drift-undo-keep").click();
    await $(".drift-overview-list").waitForDisplayed();
    expect((await $$(".drift-overview-row")).length).toBe(2);
    expect(await ObsidianApp.readFileFromVault("a.md")).toBe("current");
    await keep();
    await ObsidianApp.modifyFileExternally("b.md", "newer");
    await $(".drift-undo-keep").click();
    await $(".drift-undo-keep").waitForDisplayed({reverse: true});
    expect(await browser.execute(() => {
      // @ts-expect-error Obsidian global
      return app.plugins.plugins.drift.pendingDiffs.has("a.md");
    })).toBe(false);
    expect(await ObsidianApp.readFileFromVault("b.md")).toBe("newer");
  });
});
