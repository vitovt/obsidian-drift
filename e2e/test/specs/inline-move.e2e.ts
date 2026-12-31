import ObsidianApp from "../pageobjects/ObsidianApp";

/** The space between the end of each label and its path, and the left side of each path. */
const names = (width: string) => browser.execute((size: string) => {
  document.querySelector<HTMLElement>(".diff-view-container")!.closest<HTMLElement>(".workspace-split.mod-root")!.style.maxWidth = size;
  return [...document.querySelectorAll(".drift-has-move .diff-rename-path, .drift-has-move ~ .diff-view-rename-suggestions .diff-rename-path")].map(row => {
    const label = document.createRange();
    label.selectNodeContents(row.querySelector(".drift-path-label")!);
    const left = row.querySelector(".diff-rename-filename")!.getBoundingClientRect().left;
    return {space: left - label.getBoundingClientRect().right, left};
  });
}, width);

describe("Inline move review", () => {
  it("compares the destination, protects stale reads, advances and restores the decision", async () => {
    await browser.execute(async () => {
      // @ts-expect-error Obsidian global
      const plugin = app.plugins.plugins.drift;
      plugin.settings.defaultView = "Review";
      const before = "Report\nStatus: Draft\nOwner: Alex";
      const current = "Report\nStatus: Approved\nOwner: Sam";
      const vault = plugin.app.vault;
      await vault.createFolder("Projects/history");
      for (const [path, content] of [["Projects/history/Report.md", current], ["other.md", before], ["next.md", before]]) {
        await vault.create(path, content);
        plugin.baselines.set(path, content);
      }
      const path = "Projects/runs/Report.md";
      const source = plugin.makeDiffCallbacks(path, before, before);
      Object.assign(source, {missing:true, deleted:true, deletionOnly:true, matchContent:current, renameCandidates:[{path:"Projects/history/Report.md",score:1}]});
      plugin.pendingDiffs.set(path, source);
      plugin.pendingDiffs.set("next.md", plugin.makeDiffCallbacks("next.md", "old", before));
      (await plugin.ensureDiffTab()).syncFiles(plugin.pendingDiffs);
    });
    await ObsidianApp.focusDiffTab();
    await $("button=Yes, keep").waitForDisplayed();
    expect((await ObsidianApp.getMergeViewContent())?.b).toContain("Approved");
    expect(await $(".drift-move-line").getText()).toContain("The name and the text changed.");
    expect(await $(".diff-rename-paths strong").getText()).toBe("runs");
    expect(await $(".diff-rename-path:last-child strong").getText()).toBe("history");
    for (const width of ["560px", ""]) {
      const [from, to] = await names(width);
      expect(Math.min(from!.space, to!.space)).toBeGreaterThan(4);
      expect(from!.left).toBe(to!.left);
    }
    expect(await $(".diff-view-revert-btn").isExisting()).toBe(false);
    // The order stays the same after the list changes.
    for (let i = 0; i < 2; i++) {
      expect(await browser.execute(() => [...document.querySelectorAll<HTMLElement>(".drift-has-move .diff-view-actions > button")]
        .filter(button => button.offsetWidth).map(button => button.innerText || button.ariaLabel)))
        .toEqual(["Drift cannot open this file.", "No, different files", "Yes, keep", "More actions"]);
      await browser.execute(() => {
        // @ts-expect-error Obsidian global
        const plugin = app.plugins.plugins.drift;
        plugin.getExistingDiffView().syncFiles(plugin.pendingDiffs);
      });
    }
    await browser.saveScreenshot("/tmp/drift-stage8-review.png");
    await browser.execute(() => {
      // @ts-expect-error Obsidian global
      const vault = app.vault;
      const read = vault.read.bind(vault);
      vault.read = async (file: any) => {
        if (file.path === "Projects/history/Report.md") { vault.read = read; return "later version"; }
        return read(file);
      };
    });
    await $(".drift-move-action").click();
    await $("button=Compare again").click();
    await $("button=Yes, keep").click();
    await $(".drift-undo-popup").waitForDisplayed();
    expect(await $(".diff-view-filepath").getText()).toBe("next.md");
    await ObsidianApp.undoKeep();
    await $("button=Yes, keep").waitForDisplayed();
    await browser.waitUntil(async () => (await ObsidianApp.counters()).startsWith("File 1 of 2 "));
    await $("button=All together").click();
    await ObsidianApp.waitForDiffSectionCount(2);
    await browser.execute(() => {
      // @ts-expect-error Obsidian global
      const plugin = app.plugins.plugins.drift;
      plugin.pendingDiffs.get("Projects/runs/Report.md").renameCandidates.push({path:"other.md",score:1});
      plugin.getExistingDiffView().syncFiles(plugin.pendingDiffs);
    });
    await $("button=Choose the new name").waitForDisplayed();
    await $('[aria-label="Choose the new name"]').selectByAttribute("value", "other.md");
    await $("button=Yes, keep").waitForDisplayed();
    expect(await $(".drift-move-line").getText()).toContain("Only the name changed");
    expect(await $(".drift-has-move").parentElement().$(".cm-mergeView").isExisting()).toBe(false);
    await browser.saveScreenshot("/tmp/drift-stage8-continuous.png");
    await browser.execute(() => {
      // @ts-expect-error Obsidian global
      const plugin = app.plugins.plugins.drift;
      plugin.pendingDiffs.delete("next.md");
      plugin.getExistingDiffView().syncFiles(plugin.pendingDiffs);
    });
    expect(await $('[aria-label="Choose the new name"]').getValue()).toBe("other.md");
    await browser.execute(() => {
      // @ts-expect-error Obsidian global
      const plugin = app.plugins.plugins.drift;
      const path = "next.md";
      plugin.pendingDiffs.set(path, plugin.makeDiffCallbacks(path, "old", plugin.baselines.get(path)));
      plugin.getExistingDiffView().syncFiles(plugin.pendingDiffs);
    });
    await $("button=Yes, keep").click();
    await ObsidianApp.waitForDiffSectionCount(1);
    expect(await ObsidianApp.readFileFromVault("Projects/history/Report.md")).toContain("Approved");
    await ObsidianApp.undoKeep();
    await ObsidianApp.waitForDiffSectionCount(2);
    await browser.waitUntil(async () => browser.execute(() => {
      const area = document.querySelector(".diff-view-scroll")!;
      const section = document.querySelector(".diff-view-section-header")!;
      return section.classList.contains("drift-has-move") && section.classList.contains("is-expanded") &&
        Math.abs(section.getBoundingClientRect().top - area.getBoundingClientRect().top) < 2;
    }));
  });
});
