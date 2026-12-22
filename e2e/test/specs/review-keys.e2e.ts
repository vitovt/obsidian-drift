import ObsidianApp from "../pageobjects/ObsidianApp";

describe("Review shortcuts", () => {
  it("navigates files, skips and returns without acting on filter text", async () => {
    await browser.execute(async () => {
      // @ts-expect-error Obsidian global
      const plugin = app.plugins.plugins.drift;
      plugin.settings.defaultView = "Overview";
      for (const path of ["one.md", "two.md"]) {
        await plugin.app.vault.create(path, "current");
        plugin.baselines.set(path, "current");
        plugin.pendingDiffs.set(path, plugin.makeDiffCallbacks(path, "original", "current"));
      }
      (await plugin.ensureDiffTab()).syncFiles(plugin.pendingDiffs);
    });
    await ObsidianApp.focusDiffTab();
    const search = $('[aria-label="Filter reviews"]');
    await search.setValue("jknpsar");
    expect(await search.getValue()).toBe("jknpsar");
    await $("button=Clear filters").click();
    await $(".drift-overview-row .drift-name").click();
    for (const [key, file] of [["j", "two.md"], ["k", "one.md"], ["s", "two.md"], ["s", "one.md"]]) {
      await browser.keys(key);
      expect(await $(".diff-view-filepath").getText()).toBe(file);
    }
    await browser.keys("Escape");
    await $(".drift-overview-list").waitForDisplayed();
    expect((await $$(".drift-overview-row")).length).toBe(2);
  });
});
