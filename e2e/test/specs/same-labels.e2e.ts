import ObsidianApp from "../pageobjects/ObsidianApp";

describe("Labels in the lists", () => {
  it("shows the same status and main button for a file in Overview and Continuous", async () => {
    await browser.execute(async () => {
      // @ts-expect-error Obsidian global
      const plugin = app.plugins.plugins.drift;
      plugin.settings.defaultView = "Overview";
      plugin.pendingDiffs.clear();
      const add = async (path: string, before: string, extra: object, exists = true) => {
        if (exists) await plugin.app.vault.create(path, "current");
        plugin.baselines.set(path, "current");
        plugin.pendingDiffs.set(path, Object.assign(plugin.makeDiffCallbacks(path, before, "current"), extra));
      };
      const gone = {deleted: true, missing: true};
      await add("changed.md", "before", {});
      await add("draft.md", "before", {draftContent: "edited"});
      await add("same.md", "current", {});
      await add("fresh.md", "", {created: true});
      await add("removed.md", "before", {...gone, deletionOnly: true, renameDismissed: true}, false);
      await add("old.md", "before", {...gone, renameCandidates: [{path: "target.md", score: 0.93}]}, false);
      await add("target.md", "before", {renameSources: ["old.md"]});
      plugin.renameMatcher.created.clear();
      (await plugin.ensureDiffTab()).syncFiles(plugin.pendingDiffs);
    });
    await ObsidianApp.focusDiffTab();
    const overview = await browser.execute(() => Object.fromEntries([...document.querySelectorAll(".drift-overview-row")].map(row =>
      [row.querySelector(".drift-name")!.getAttribute("title"), [row.querySelector(".drift-kind")!.textContent,
        row.querySelector(".drift-row-keep")?.textContent ?? "Compare"]])));
    expect(overview).toEqual({
      "changed.md": ["Changed", "Keep"], "draft.md": ["Save my edit?", "Compare"], "same.md": ["No difference", "Keep"],
      "fresh.md": ["New file", "Keep"], "removed.md": ["Deleted", "Keep deleted"],
      "old.md": ["Renamed?", "Compare"], "target.md": ["Renamed?", "Compare"],
    });
    expect(await $(".drift-keep-ready").getText()).toBe("Keep all…");
    expect(await $(".drift-review-remaining").getText()).toBe("Compare 3 files");
    await browser.saveScreenshot("/tmp/drift-labels-overview.png");
    await (await $$(".drift-overview-row .drift-more"))[0]!.click();
    await browser.saveScreenshot("/tmp/drift-labels-menu.png");
    await $(".menu-item-title*=Restore old version").click();
    await $(".modal").$("button=Cancel").click();
    await $("button=All together").click();
    await $(".diff-view-toolbar").waitForDisplayed();
    await $('[aria-label="Hide all comparisons"]').click();
    const continuous = await browser.execute(() => Object.fromEntries([...document.querySelectorAll(".diff-view-section-header")].map(row =>
      [row.querySelector(".drift-compact-title")!.getAttribute("title"), [row.querySelector(".drift-kind")!.textContent,
        row.querySelector(".diff-view-btn-accept")!.textContent]])));
    expect(continuous).toEqual(overview);
    expect(await $(".drift-keep-ready").getText()).toBe("Keep all…");
    expect(await $(".drift-review-remaining").getText()).toBe("Compare 3 files");
    await browser.saveScreenshot("/tmp/drift-labels-continuous.png");
    await $("button=Keep all…").click();
    const modal = $(".drift-keep-modal");
    expect(await modal.getText()).toContain("4 files + 1 rename × 2 files = 6 files leave the list");
    await browser.saveScreenshot("/tmp/drift-labels-keep.png");
    await modal.$("button=Keep 4 files + 1 rename").waitForDisplayed();
    await modal.$("button=Keep only 4 files").click();
    await $(".drift-undo-popup").waitForDisplayed();
    await browser.saveScreenshot("/tmp/drift-labels-undo.png");
  });
});
