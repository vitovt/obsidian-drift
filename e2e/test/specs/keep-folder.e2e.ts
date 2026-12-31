import ObsidianApp from "../pageobjects/ObsidianApp";

/** One plain change and 7 renames from the vault root, and 4 renames inside the folder. */
async function seed() {
  await browser.execute(async () => {
    // @ts-expect-error Obsidian global
    const host = app;
    const plugin = host.plugins.plugins.drift;
    plugin.settings.defaultView = "Overview";
    plugin.pendingDiffs.clear();
    if (!host.vault.getAbstractFileByPath("Area")) await host.vault.createFolder("Area");
    const add = async (path: string, fields = {}, exists = true) => {
      if (exists && !host.vault.getAbstractFileByPath(path)) await host.vault.create(path, "current");
      const review = plugin.makeDiffCallbacks(path, "before", "current");
      plugin.pendingDiffs.set(path, Object.assign(review, fields));
      if (exists) plugin.baselines.set(path, "current");
    };
    const pair = async (from: string, to: string) => {
      await add(from, {missing: true, deleted: true, renameCandidates: [{path: to, score: 0.99}]}, false);
      await add(to, {renameSources: [from]});
    };
    await add("plain.md");
    for (let i = 0; i < 7; i++) await pair(`lesson-${i}.md`, `Area/Lesson ${i}.md`);
    for (let i = 0; i < 4; i++) await pair(`Area/draft-${i}.md`, `Area/Topic ${i}.md`);
    plugin.renameMatcher.created.clear();
    (await plugin.ensureDiffTab()).syncFiles(plugin.pendingDiffs);
  });
  await ObsidianApp.focusDiffTab();
}

const pending = () => browser.execute(() => {
  // @ts-expect-error Obsidian global
  return app.plugins.plugins.drift.pendingDiffs.size;
});

const folderButton = (name: string) => $(`.drift-folder-group[aria-label="${name}"]`).$(".drift-folder-keep");

describe("Keep a folder with possible renames", () => {
  it("shows every rename and the calculation, keeps both files and undoes all of them", async () => {
    await seed();
    expect(await pending()).toBe(23);
    expect(await folderButton("Vault root").getText()).toBe("Keep folder…");
    await folderButton("Vault root").click();
    const text = await ObsidianApp.keepDialog();
    expect(text).toContain('Keep the folder "Vault root"?');
    expect(text).toContain("1 changed file");
    expect(text).toContain("7 renames (old file here → new file in Area)");
    expect(text).toContain("lesson-3.md → Lesson 3.md 99% similar");
    expect(text).toContain("1 file + 7 renames × 2 files = 15 files leave the list");
    expect(text).toContain("8 from this folder, 7 from Area");
    await browser.saveScreenshot("/tmp/drift-keep-root.png");
    await $(".drift-keep-modal").$("button=Cancel").click();
    expect(await pending()).toBe(23);
    await folderButton("Vault root").click();
    await $(".drift-keep-modal").$("button=Keep 1 file + 7 renames").click();
    await browser.waitUntil(async () => (await pending()) === 8);
    expect(await $(".drift-undo-popup").getText()).toContain("Kept 1 file + 7 renames.");
    await $(".drift-undo-popup").$("button=Undo keep").click();
    await browser.waitUntil(async () => (await pending()) === 23);
    expect(await ObsidianApp.readFileFromVault("Area/Lesson 1.md")).toBe("current");
  });

  it("explains a folder that has only renames, and can keep only the plain files", async () => {
    await folderButton("Area").click();
    const text = await ObsidianApp.keepDialog();
    expect(text).toContain("4 renames (both files here)");
    expect(text).toContain("7 renames (old file in Vault root → new file here)");
    expect(text).toContain("11 renames × 2 files = 22 files leave the list");
    expect(text).toContain("15 from this folder, 7 from Vault root");
    await browser.saveScreenshot("/tmp/drift-keep-area.png");
    await $(".drift-keep-modal").$("button=Cancel").click();
    await folderButton("Vault root").click();
    await $(".drift-keep-modal").$("button=Keep only 1 file").click();
    await browser.waitUntil(async () => (await pending()) === 22);
    await folderButton("Area").click();
    await $(".drift-keep-modal").$("button=Keep 11 renames").click();
    await browser.waitUntil(async () => (await pending()) === 0);
  });

  it("asks first for subfolders and lists each folder with its number", async () => {
    await browser.execute(async () => {
      // @ts-expect-error Obsidian global
      const plugin = app.plugins.plugins.drift;
      for (const path of ["Work/a.md", "Work/Sub/b.md", "Work/Sub/c.md", "Workshop/d.md"]) {
        plugin.pendingDiffs.set(path, Object.assign(plugin.makeDiffCallbacks(path, "old", "old"), {deleted: true, missing: true, renameDismissed: true}));
      }
      (await plugin.ensureDiffTab()).syncFiles(plugin.pendingDiffs);
    });
    await ObsidianApp.focusDiffTab();
    expect(await folderButton("Work").getText()).toBe("Keep folder (1)");
    await $('.drift-folder-group[aria-label="Work"] .drift-folder .drift-more').click();
    await $(".menu-item-title*=Keep folder and subfolders").click();
    const text = await ObsidianApp.keepDialog();
    expect(text).toContain("3 deleted files Work · 1 file Work/Sub · 2 files");
    await browser.saveScreenshot("/tmp/drift-keep-tree.png");
    await $(".drift-keep-modal").$("button=Keep 3 files").click();
    await browser.waitUntil(async () => (await pending()) === 1);
  });
});
