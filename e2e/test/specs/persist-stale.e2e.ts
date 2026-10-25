import ObsidianApp from "../pageobjects/ObsidianApp";

describe("Persistence", () => {
  it("retains a returned-content review on reload until explicitly closed", async () => {
    const originalContent = "Stale test original";
    await ObsidianApp.createNoteViaApi("returned.md", originalContent);
    await ObsidianApp.modifyFileExternally("returned.md", "Stale test - modified");
    await ObsidianApp.waitForDiffTab();
    await ObsidianApp.modifyFileExternally("returned.md", originalContent);
    await $(".diff-view-unchanged-note").waitForExist();
    await browser.execute(async () => {
      // @ts-expect-error Obsidian global
      const plugin = app.plugins.plugins.drift;
      // @ts-expect-error Obsidian global
      await app.plugins.disablePlugin("drift");
      await plugin.saveQueue;
      // @ts-expect-error Obsidian global
      await app.plugins.enablePlugin("drift");
    });
    await browser.waitUntil(async () => browser.execute(() => {
      // @ts-expect-error Obsidian global
      return !!app.plugins.plugins.drift?.baselineReady;
    }));
    await ObsidianApp.openDiffViewer();
    await $("button=Close review").waitForExist();
    await ObsidianApp.focusDiffTab();
    expect(await $(".diff-view-unchanged-note").getText()).toContain("No content changes remain");
    await $("button=Close review").click();
    expect(await ObsidianApp.readFileFromVault("returned.md")).toBe(originalContent);
  });
});
