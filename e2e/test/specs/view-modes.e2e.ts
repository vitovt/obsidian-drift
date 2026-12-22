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
  it("shows one editor, skips, advances and preserves draft history across modes", async () => {
    await seed(["first.md", "second.md", "third.md"]);
    await $("button=Continuous").click();
    await $('[aria-label="Collapse all files"]').click();
    await $("button=Review").click();
    await ObsidianApp.waitForDiffSectionCount(1);
    expect((await $$(".cm-mergeView")).length).toBe(1);
    await browser.execute(() => {
      // @ts-expect-error Obsidian global
      const editor = app.workspace.getLeavesOfType("external-diff-view")[0].view.sections.get("first.md").mergeView.b;
      editor.dispatch({changes: {from: 0, insert: "draft "}});
    });
    await $("button=Skip").click();
    expect(await $(".diff-view-filepath").getText()).toBe("second.md");
    await $(".diff-view-btn-accept").click();
    await browser.waitUntil(async () => (await $(".diff-view-filepath").getText()) === "third.md");
    await $('[aria-label="Previous file"]').click();
    expect((await ObsidianApp.getMergeViewContent())?.b).toBe("draft current");
    await $("button=Continuous").click();
    await ObsidianApp.waitForDiffSectionCount(2);
    expect((await $$(".diff-view-section-header.is-expanded")).length).toBe(0);
    await $(".diff-view-section-left").click();
    await $('.diff-view-history-actions [aria-label="Undo"]').click();
    expect((await ObsidianApp.getMergeViewContent())?.b).toBe("current");
    expect(await ObsidianApp.readFileFromVault("first.md")).toBe("current");
  });
});
