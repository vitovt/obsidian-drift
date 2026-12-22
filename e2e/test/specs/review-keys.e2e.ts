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

  it("confirms restore, protects typing and distinguishes keeping from saving", async () => {
    await $(".drift-overview-row .drift-name").click();
    await browser.keys("r");
    await $(".modal").$("button=Cancel").click();
    expect(await ObsidianApp.readFileFromVault("one.md")).toBe("current");
    await browser.keys("a");
    await browser.waitUntil(async () => (await $(".diff-view-filepath").getText()) === "two.md");
    await $(".drift-undo-keep").click();
    await $(".drift-undo-keep").waitForDisplayed({reverse: true});
    expect(await browser.execute(() => {
      // @ts-expect-error Obsidian global
      return app.plugins.plugins.drift.pendingDiffs.get("one.md")?.oldContent;
    })).toBe("original");
    await browser.waitUntil(async () => (await $(".diff-view-filepath").getText()) === "one.md");
    await $$(".cm-content")[1]!.click();
    await browser.keys("ajrs");
    const draft = (await ObsidianApp.getMergeViewContent())!.b;
    expect(draft).toContain("ajrs");
    await $(".diff-view-filepath").click();
    await browser.keys("a");
    expect(await ObsidianApp.readFileFromVault("one.md")).toBe("current");
    await $$(".cm-content")[1]!.click();
    await browser.action("key").down("\uE009").down("\uE007").up("\uE007").up("\uE009").perform();
    await browser.waitUntil(async () => (await ObsidianApp.readFileFromVault("one.md")) === draft);
  });
});
