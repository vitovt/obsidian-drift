import ObsidianApp from "../pageobjects/ObsidianApp";

const context = () => ObsidianApp.nearbyLines();
const select = (value: string) => ObsidianApp.chooseNearbyLines(
  value === "full" ? "All lines" : value === "custom" ? "Other number…" : `${value} nearby ${value === "1" ? "line" : "lines"}`);
const visible = (side: string) => browser.execute(pane =>
  [...document.querySelectorAll(".cm-merge-" + pane + " .cm-line")].map(el => el.textContent), side);

describe("Review context", () => {
  it("switches between exact context, changes only and the full comparison", async () => {
    await browser.execute(async () => {
      // @ts-expect-error Obsidian global
      const plugin = app.plugins.plugins.drift;
      const path = "Context.md";
      const before = Array.from({length: 17}, (_, i) => "Line " + i);
      const after = [...before];
      after[4] = "Replaced";
      after[12] = "Updated";
      const result = after.join("\n");
      await plugin.app.vault.create(path, result);
      plugin.baselines.set(path, result);
      plugin.pendingDiffs.set(path, plugin.makeDiffCallbacks(path, before.join("\n"), result));
      (await plugin.ensureDiffTab()).syncFiles(plugin.pendingDiffs);
    });
    await ObsidianApp.focusDiffTab();
    expect(await context()).toBe("3");
    expect(await visible("a")).toEqual([1,2,3,4,5,6,7,9,10,11,12,13,14,15].map(i => "Line " + i));
    await select("0");
    expect(await visible("a")).toEqual(["Line 4", "Line 12"]);
    expect(await visible("b")).toEqual(["Replaced", "Updated"]);
    await browser.saveScreenshot("/tmp/drift-changes-only.png");
    await $(".cm-merge-b .diff-view-fold-widget").click();
    expect(await visible("a")).toContain("Line 0");
    expect(await visible("b")).toContain("Line 0");
    await $(".cm-merge-a .diff-view-fold-expanded").click();
    expect(await visible("b")).toEqual(["Replaced", "Updated"]);
    await $(".drift-modes").$("button=One by one").click();
    expect(await context()).toBe("0");
    await select("full");
    expect((await $$(".diff-view-fold-widget")).length).toBe(0);
    expect((await ObsidianApp.getMergeViewContent())!.b.split("\n")).toHaveLength(17);
    await select("1");
    expect(await visible("b")).toEqual(["Line 3", "Replaced", "Line 5", "Line 11", "Updated", "Line 13"]);
    await browser.saveScreenshot("/tmp/drift-one-line.png");
  });

  it("remembers custom context across reloads without changing export settings", async () => {
    await select("custom");
    const input = $('.modal input[aria-label="Nearby lines"]');
    await input.setValue("4");
    await $("button=Apply").click();
    expect(await context()).toBe("4");
    await select("0");
    await select("4");
    await ObsidianApp.reloadPlugin();
    await ObsidianApp.openDiffViewer();
    await ObsidianApp.focusDiffTab();
    expect(await context()).toBe("4");
    await select("0");
    expect(await visible("a")).toEqual(["Line 4", "Line 12"]);
    expect(await browser.execute(() => {
      // @ts-expect-error Obsidian global
      return app.plugins.plugins.drift.settings.exportContextLines;
    })).toBe(3);
  });

  it("refolds a restored block and preserves draft history across context switches", async () => {
    await $(".diff-view-revert-btn").click();
    await browser.waitUntil(async () => (await visible("b")).length === 1);
    expect(await visible("b")).toEqual(["Updated"]);
    await select("full");
    expect((await ObsidianApp.getMergeViewContent())!.b).toContain("Line 4");
    await select("0");
    await $('.diff-view-history-actions [aria-label="Undo"]').click();
    await browser.waitUntil(async () => (await visible("b")).length === 2);
    expect(await visible("b")).toEqual(["Replaced", "Updated"]);
    await $('.diff-view-history-actions [aria-label="Redo"]').click();
    await browser.waitUntil(async () => (await visible("b")).length === 1);
    expect(await ObsidianApp.readFileFromVault("Context.md")).toContain("Replaced");
  });

  it("shows inserted and deleted blocks on their respective sides", async () => {
    await browser.execute(() => {
      // @ts-expect-error Obsidian global
      const plugin = app.plugins.plugins.drift;
      const path = "Context.md";
      const before = "start\nremove\nsame one\nsame two\nsame three\nend";
      const after = "start\nsame one\nsame two\nsame three\ninsert\nend";
      const diff = plugin.makeDiffCallbacks(path, before, after);
      plugin.pendingDiffs.set(path, diff);
      plugin.getExistingDiffView().addFile(path, diff);
    });
    expect(await visible("a")).toEqual(["remove"]);
    expect(await visible("b")).toEqual(["insert"]);
    await browser.saveScreenshot("/tmp/drift-insert-delete.png");
    await select("1");
    expect(await visible("a")).toEqual(["start", "remove", "same one", "same three", "end"]);
    expect(await visible("b")).toEqual(["start", "same one", "same three", "insert", "end"]);
  });
});
