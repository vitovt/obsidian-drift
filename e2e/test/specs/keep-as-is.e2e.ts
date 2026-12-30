import ObsidianApp from "../pageobjects/ObsidianApp";

async function seedGroup() {
  await browser.execute(async () => {
    // @ts-expect-error Obsidian global
    const plugin = app.plugins.plugins.drift;
    const source = plugin.makeDiffCallbacks("old/source.md", "old", "old");
    Object.assign(source, {missing: true, deleted: true, renameCandidates: [{path: "target.md", score: 1}]});
    const target = plugin.makeDiffCallbacks("target.md", "different history", "current");
    target.renameSources = ["old/source.md"];
    const draft = plugin.makeDiffCallbacks("draft.md", "original", "disk");
    draft.draftContent = "my draft";
    plugin.pendingDiffs.clear();
    for (const review of [source, target, draft]) plugin.pendingDiffs.set(review.path, review);
    plugin.renameMatcher.created.clear();
    const view = await plugin.ensureDiffTab();
    view.syncFiles(plugin.pendingDiffs);
  });
  await ObsidianApp.focusDiffTab();
  await ObsidianApp.waitForDiffSectionCount(3);
}

const pending = () => browser.execute(() => {
  // @ts-expect-error Obsidian global
  return [...app.plugins.plugins.drift.pendingDiffs.keys()];
});

describe("Yes, keep", () => {
  it("keeps both files from the new file, leaves drafts and notes, and undoes the pair", async () => {
    await ObsidianApp.setReviewSettings({trackFileRenames: true, trackFileDeletions: true});
    await ObsidianApp.createNoteViaApi("target.md", "current");
    await ObsidianApp.createNoteViaApi("draft.md", "disk");
    await seedGroup();
    const target = (await $$(".diff-view-section"))[1]!;
    expect(await target.$(".diff-view-rename-suggestions").getText()).toBe("Was old/source.md renamed to this file?");
    expect(await target.$(".diff-view-btn-reject").getText()).toBe("No, different files");
    await target.$("button=Yes, keep").click();
    await ObsidianApp.waitForDiffSectionCount(1);
    expect(await pending()).toEqual(["draft.md"]);
    expect(await ObsidianApp.readFileFromVault("target.md")).toBe("current");
    expect(await ObsidianApp.readFileFromVault("draft.md")).toBe("disk");
    expect((await ObsidianApp.getMergeViewContent())?.b).toBe("my draft");
    await $(".drift-undo-bar button").click();
    await ObsidianApp.waitForDiffSectionCount(3);
    expect(await pending()).toEqual(["old/source.md", "target.md", "draft.md"]);
  });

  it("works from the deleted file and from the popup when the files cannot be joined", async () => {
    await seedGroup();
    await $(".drift-move-action").waitForEnabled();
    expect(await $(".drift-move-action").getText()).toBe("Yes, keep");
    await ObsidianApp.clickFileMenu("old/source.md", "Yes, compare");
    await $(".diff-rename-options button").waitForDisplayed();
    expect(await $(".diff-rename-modal").getText()).toContain("Drift cannot join the two files, because target.md also has changes");
    expect(await browser.execute(() => {
      const area = document.querySelector(".diff-rename-modal .modal-content")!;
      const footer = document.querySelector(".diff-rename-footer")!;
      area.scrollTop = 0;
      const before = footer.getBoundingClientRect();
      area.scrollTop = area.scrollHeight;
      const after = footer.getBoundingClientRect();
      return before.top >= area.getBoundingClientRect().bottom - 1 && before.top === after.top && after.bottom <= innerHeight;
    })).toBe(true);
    await browser.saveScreenshot("/tmp/drift-rename-footer.png");
    await $(".diff-rename-options").$("button=Yes, keep").click();
    await ObsidianApp.waitForDiffSectionCount(1);
    expect(await pending()).toEqual(["draft.md"]);
    await seedGroup();
    await $(".drift-move-action").waitForEnabled();
    await $(".drift-move-action").click();
    await ObsidianApp.waitForDiffSectionCount(1);
    expect(await ObsidianApp.readFileFromVault("target.md")).toBe("current");
  });
});

describe("Folder acceptance", () => {
  it("offers a folder with and without subfolders and keeps one folder without a popup", async () => {
    await browser.execute(async () => {
      // @ts-expect-error Obsidian global
      const plugin = app.plugins.plugins.drift;
      plugin.pendingDiffs.clear();
      for (const path of ["Work/a.md", "Work/Sub/b.md", "Workshop/c.md", "root.md"]) {
        const review = plugin.makeDiffCallbacks(path, "old", "old");
        Object.assign(review, {deleted: true, missing: true, renameDismissed: true});
        plugin.pendingDiffs.set(path, review);
      }
      (await plugin.ensureDiffTab()).syncFiles(plugin.pendingDiffs);
    });
    await ObsidianApp.focusDiffTab();
    await $(".diff-select-folder").click();
    const choices = await $$(".suggestion-item").map(item => item.getText());
    expect(choices).toEqual(["Vault root · 1", "Work · 1", "Work and subfolders · 2", "Work/Sub · 1", "Workshop · 1"]);
    await $(".suggestion-item*=Work and subfolders").click();
    expect((await $$(".diff-view-select:checked")).length).toBe(2);
    await $('[aria-label="More actions for Work/a.md"]').click();
    await $(".menu-item-title*=Keep folder (1)").click();
    await ObsidianApp.waitForDiffSectionCount(3);
    await $('[aria-label="More actions for root.md"]').click();
    await $(".menu-item-title*=Keep folder (1)").click();
    await ObsidianApp.waitForDiffSectionCount(2);
    expect(await $(".diff-view-filepath").getText()).toBe("Work/Sub/b.md");
  });
});
