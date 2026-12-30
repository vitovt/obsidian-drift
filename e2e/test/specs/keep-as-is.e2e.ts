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

describe("Close without deciding", () => {
  it("requires opt-in for outside reviews and closes the group without touching drafts or notes", async () => {
    await ObsidianApp.setReviewSettings({trackFileRenames: true, trackFileDeletions: true});
    await ObsidianApp.createNoteViaApi("target.md", "current");
    await ObsidianApp.createNoteViaApi("draft.md", "disk");
    await seedGroup();
    await ObsidianApp.clickBulkMenu("without deciding");
    expect(await $(".diff-keep-modal").getText()).toContain("Edited or saved draft");
    await $(".diff-keep-modal").$("button=Cancel").click();
    await ObsidianApp.waitForDiffSectionCount(3);
    await $(".diff-view-select").click();
    await ObsidianApp.clickBulkMenu("without deciding");
    expect(await $(".diff-keep-confirm").isEnabled()).toBe(false);
    const text = await $(".diff-keep-modal").getText();
    expect(text).toContain("Can’t close on its own (1)");
    expect(text).toContain("old/source.md (deleted) → possibly target.md");
    expect(text).toContain("Also close 1 linked review in other folders");
    expect(text).toContain("0 of 1 review can close. Select the option below");
    await browser.saveScreenshot("/tmp/drift-keep-dialog.png");
    await $(".diff-keep-extra input").click();
    expect(await $(".diff-keep-confirm").getText()).toBe("Close 2 reviews");
    await $(".diff-keep-confirm").click();
    await ObsidianApp.waitForDiffSectionCount(1);
    expect(await ObsidianApp.readFileFromVault("target.md")).toBe("current");
    expect(await ObsidianApp.readFileFromVault("draft.md")).toBe("disk");
    expect((await ObsidianApp.getMergeViewContent())?.b).toBe("my draft");
    expect(await browser.execute(() => {
      // @ts-expect-error Obsidian global
      return !!app.vault.getAbstractFileByPath("old/source.md");
    })).toBe(false);
  });

  it("offers one group decision from both rows and a blocked rename preview", async () => {
    await seedGroup();
    expect((await $$(".diff-view-section .diff-keep-group")).length).toBe(2);
    await $('[aria-label="Collapse all files"]').click();
    await $(".drift-more").click();
    await $(".menu-item-title*=Close linked reviews").click();
    expect(await $(".diff-keep-confirm").getText()).toBe("Close 2 reviews");
    await $(".diff-keep-modal").$("button=Cancel").click();
    await $(".diff-view-section-left").click();
    await $("button=Review options…").click();
    await $(".diff-rename-options .diff-keep-group").waitForDisplayed();
    expect(await $(".diff-rename-modal").getText()).toContain("different content history");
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
    await $(".diff-rename-options .diff-keep-group").click();
    expect(await $(".diff-keep-confirm").getText()).toBe("Close 2 reviews");
    await $(".diff-keep-confirm").click();
    await ObsidianApp.waitForDiffSectionCount(1);
    expect(await $(".drift-compact-name strong").getText()).toBe("draft.md");
    await $(".diff-view-section").$("button=Review").click();
    expect((await ObsidianApp.getMergeViewContent())?.b).toBe("my draft");
    expect(await ObsidianApp.readFileFromVault("target.md")).toBe("current");
  });
});

describe("Folder acceptance", () => {
  it("selects descendants, excludes sibling prefixes and keeps the folder independently of checkboxes", async () => {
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
    await $(".suggestion-item*=Work/ (including subfolders)").click();
    expect((await $$(".diff-view-select:checked")).length).toBe(2);
    await ObsidianApp.clickBulkMenu("without deciding");
    expect(await $(".diff-keep-modal").getText()).toContain("Work/Sub/b.md");
    await $(".diff-keep-modal").$("button=Cancel").click();
    await $('[aria-label="More actions for root.md"]').click();
    await $(".menu-item-title*=Keep folder “Vault root” (1)").click();
    expect(await $(".diff-keep-modal").getText()).toContain("Keep folder “Vault root” without subfolders?");
    expect(await $(".diff-keep-confirm").getText()).toBe("Close 1 review");
    await $(".diff-keep-modal").$("button=Cancel").click();
    await $('[aria-label="More actions for Work/a.md"]').click();
    await $(".menu-item-title*=Keep folder “Work” (1)").click();
    expect(await $(".diff-keep-modal").getText()).not.toContain("Work/Sub/b.md");
    await $(".diff-keep-modal").$("button=Cancel").click();
    await $('[aria-label="More actions for Work/a.md"]').click();
    await $(".menu-item-title*=Keep folder “Work” and subfolders (2)").click();
    await $(".diff-keep-confirm").click();
    await ObsidianApp.waitForDiffSectionCount(2);
    expect(await $(".diff-view-filepath").getText()).toBe("Workshop/c.md");
  });
});
