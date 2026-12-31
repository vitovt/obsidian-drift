import ObsidianApp from "../pageobjects/ObsidianApp";

describe("Quick review", () => {
  it("keeps only the matching files and undoes the batch", async () => {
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
    await $('[aria-label="Find"]').setValue("same");
    expect(await $(".drift-keep-ready").getText()).toBe("Keep shown files…");
    await $(".drift-keep-ready").click();
    await $(".drift-keep-modal").$("button=Keep 2 files").click();
    await $(".drift-undo-popup").waitForDisplayed();
    expect(await $(".drift-undo-keep").getAttribute("title")).toBe("Put back 2 files");
    await $("button=Show all files").click();
    expect((await $$(".drift-overview-row")).length).toBe(3);
    expect(await $(".drift-undo-popup").getText()).toContain("Kept 2 files.");
    await $(".drift-undo-popup").$("button=Undo keep").click();
    await browser.waitUntil(async () => (await $$(".drift-overview-row").length) === 5);
    await browser.waitUntil(async () => (await $(".drift-undo-popup").getText()) === "Back in the list: 2 files");
    expect(await $(".drift-undo-keep").isEnabled()).toBe(false);
    expect((await $$(".drift-overview-row")).length).toBe(5);
    await browser.saveScreenshot("/tmp/drift-overview7.png");
    await $("button=Compare 1 file").click();
    expect(await $(".diff-view-filepath").getText()).toBe("draft.md");
    await $("button=List").click();
    expect(await browser.execute(() => {
      const button = document.querySelector<HTMLButtonElement>('.drift-modes [aria-label="All together"]')!;
      if (!button.title) return false;
      button.click();
      return button.getAttribute("aria-busy") === "true" && !!button.querySelector(".drift-loading");
    })).toBe(true);
    await $(".diff-view-toolbar").waitForDisplayed();
    expect(await $(".drift-loading").isExisting()).toBe(false);
    await $('[aria-label="Hide all comparisons"]').click();
    await browser.saveScreenshot("/tmp/drift-compact.png");
    await ObsidianApp.clickFileMenu("changed.md", "Restore old version");
    await $(".modal").$("button=Cancel").click();
    expect(await ObsidianApp.readFileFromVault("changed.md")).toBe("current");
    await $("button=Compare 1 file").click();
    expect(await browser.execute(() => {
      const button = document.querySelector<HTMLButtonElement>('.drift-modes [aria-label="All together"]')!;
      if (!button.title) return false;
      button.click();
      return button.getAttribute("aria-busy") === "true" && !!button.querySelector(".drift-loading");
    })).toBe(true);
    await $(".diff-view-toolbar").waitForDisplayed();
    expect(await $(".drift-loading").isExisting()).toBe(false);
    expect((await $$(".diff-view-section-header.is-expanded")).length).toBe(0);
    await $("button=Keep all…").click();
    expect(await $(".drift-keep-modal").getText()).toContain("1 file stays in the list");
    await $(".drift-keep-modal").$("button=Keep 4 files").click();
    await ObsidianApp.waitForDiffSectionCount(1);
    expect(await ObsidianApp.readFileFromVault("draft.md")).toBe("current");
  });
});
