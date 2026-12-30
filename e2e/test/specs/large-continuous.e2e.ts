import ObsidianApp from "../pageobjects/ObsidianApp";

const editors = async () => (await $$(".cm-editor").length);
const expanded = async () => (await $$(".diff-view-section-header.is-expanded").length);

async function seed(count: number, mode: string) {
  await browser.execute(async (total, defaultView) => {
    // @ts-expect-error Obsidian global
    const plugin = app.plugins.plugins.drift;
    plugin.settings.defaultView = defaultView;
    plugin.getExistingDiffView()?.leaf.detach();
    plugin.pendingDiffs.clear();
    for (let i = 0; i < total; i++) {
      const path = `note-${i}.md`;
      plugin.pendingDiffs.set(path, plugin.makeDiffCallbacks(path, "original", "current"));
    }
    (await plugin.ensureDiffTab()).syncFiles(plugin.pendingDiffs);
  }, count, mode);
  await ObsidianApp.focusDiffTab();
}

describe("Large Continuous lists", () => {
  it("keeps 20 files expanded and expands them without a warning", async () => {
    await seed(20, "Continuous");
    await ObsidianApp.waitForDiffSectionCount(20);
    expect(await expanded()).toBe(20);
    await $('[aria-label="Hide all comparisons"]').click();
    expect(await $$(".diff-view-section .cm-editor").length).toBe(0);
    await $('[aria-label="Show all comparisons"]').click();
    expect(await expanded()).toBe(20);
    expect(await $(".modal").isExisting()).toBe(false);
  });

  it("starts collapsed above 20, also as the default view, and warns before expanding all", async () => {
    await seed(21, "Continuous");
    await ObsidianApp.waitForDiffSectionCount(21);
    expect(await expanded()).toBe(0);
    await $('[aria-label="Show all comparisons"]').click();
    expect(await $(".modal").getText()).toContain("Show 21 comparisons?");
    await $(".modal").$("button=Cancel").click();
    expect(await expanded()).toBe(0);
    await $('[aria-label="Show all comparisons"]').click();
    await $(".modal").$("button=Show comparisons").click();
    await browser.waitUntil(async () => (await expanded()) === 21);
    await browser.waitUntil(async () => !(await $(".drift-loading").isExisting()));
  });

  it("remembers opened files across views and collapses new arrivals", async () => {
    await seed(21, "Overview");
    await $("button=All together").click();
    await ObsidianApp.waitForDiffSectionCount(21);
    expect(await expanded()).toBe(0);
    await $(".diff-view-section-left").click();
    await $("button=List").click();
    await browser.execute(() => {
      // @ts-expect-error Obsidian global
      const plugin = app.plugins.plugins.drift;
      plugin.pendingDiffs.set("later.md", plugin.makeDiffCallbacks("later.md", "original", "current"));
      plugin.getExistingDiffView().syncFiles(plugin.pendingDiffs);
    });
    await $("button=All together").click();
    await ObsidianApp.waitForDiffSectionCount(22);
    expect(await expanded()).toBe(1);
  });

  it("frees editors on collapse but keeps the draft and its undo history", async () => {
    const before = await editors();
    await browser.execute(() => {
      // @ts-expect-error Obsidian global
      const section = app.workspace.getLeavesOfType("external-diff-view")[0].view.sections.get("note-0.md");
      section.mergeView.b.dispatch({changes: {from: 0, insert: "draft "}, userEvent: "input.type"});
    });
    await $(".diff-view-section-left").click();
    expect(await editors()).toBe(before - 2);
    await $(".diff-view-section-left").click();
    expect((await ObsidianApp.getMergeViewContent())?.b).toBe("draft current");
    await $('.diff-view-history-actions [aria-label="Undo"]').click();
    expect((await ObsidianApp.getMergeViewContent())?.b).toBe("current");
  });
});
