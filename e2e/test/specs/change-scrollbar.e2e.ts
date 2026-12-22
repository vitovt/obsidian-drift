import ObsidianApp from "../pageobjects/ObsidianApp";

describe("Diff overview scrollbar", () => {
  it("maps both files and jumps to an offscreen removal below its pinned header", async () => {
    await browser.execute(async () => {
      // @ts-expect-error Obsidian global
      const plugin = app.plugins.plugins.drift;
      const lines = (label: string, count: number) => Array.from({length: count}, (_, i) => label + " " + (i + 1));
      const first = lines("Context", 5);
      const middle = lines("More context", 6);
      const last = lines("Last section", 5);
      const original = [...first, ...middle, ...lines("Removed", 20), ...last, "Before"].join("\n");
      const result = [...first, ...lines("Added", 20), ...middle, ...last, "After"].join("\n");
      for (const path of ["one.md", "two.md"]) {
        await plugin.app.vault.create(path, result);
        plugin.baselines.set(path, result);
        plugin.pendingDiffs.set(path, plugin.makeDiffCallbacks(path, original, result));
      }
      (await plugin.ensureDiffTab()).syncFiles(plugin.pendingDiffs);
    });
    await ObsidianApp.focusDiffTab();
    await browser.waitUntil(async () => (await $$(".drift-change-mark")).length === 6);
    for (const type of ["added", "removed", "modified"]) {
      expect((await $$(".drift-change-mark.is-" + type)).length).toBe(2);
    }
    await $$(".drift-change-mark.is-removed")[1]!.click();
    await browser.waitUntil(async () => (await $(".diff-review-navigation").getText()).includes("File 2 / 2"));
    await browser.waitUntil(async () => (await $(".diff-review-navigation").getText()).includes("Change 2 / 3"));
    expect(Number(await $(".drift-change-track").getAttribute("aria-valuenow"))).toBeGreaterThan(50);
    await browser.saveScreenshot("/tmp/drift-scrollbar-continuous.png");
    for (const context of ["0", "full", "2"]) {
      await $(".drift-context").selectByAttribute("value", context);
      await browser.waitUntil(async () => {
        const nav = await $(".diff-review-navigation").getText();
        return nav.includes("File 2 / 2") && nav.includes("Change 2 / 3") &&
          (await $$(".drift-change-mark")).length === 6;
      });
    }
  });

  it("tracks the focused file, scrolling, draft edits and mode changes", async () => {
    await $('.diff-review-navigation [aria-label="Review"]').click();
    await browser.waitUntil(async () => (await $$(".drift-change-mark")).length === 3);
    await $(".drift-change-mark.is-modified").click();
    await browser.waitUntil(async () => (await $(".diff-review-navigation").getText()).includes("Change 3 / 3"));
    await browser.execute(() => document.querySelector<HTMLElement>(".drift-change-track")!.focus());
    await browser.keys("Home");
    await browser.waitUntil(async () => (await $(".drift-change-track").getAttribute("aria-valuenow")) === "0");
    await browser.saveScreenshot("/tmp/drift-scrollbar-review.png");
    const {x, y} = await browser.execute(() => {
      const thumb = document.querySelector(".drift-change-thumb")!.getBoundingClientRect();
      return {x: Math.round(thumb.left + thumb.width / 2), y: Math.round(thumb.top + thumb.height / 2)};
    });
    await browser.action("pointer").move({x, y}).down().move({x, y: y + 90, duration: 250}).up().perform();
    await browser.waitUntil(async () => Number(await $(".drift-change-track").getAttribute("aria-valuenow")) > 10);
    await browser.execute(() => {
      // @ts-expect-error Obsidian global
      const editor = app.plugins.plugins.drift.getExistingDiffView().sections.get("two.md").mergeView.b;
      editor.dispatch({changes: {from: editor.state.doc.length - 5, to: editor.state.doc.length, insert: "Before"}});
    });
    await browser.waitUntil(async () => (await $$(".drift-change-mark")).length === 2);
    await $(".drift-back").click();
    await $('[aria-label="Collapse all files"]').click();
    await $(".drift-change-track").waitForDisplayed({reverse: true});
    await $('.diff-review-navigation [aria-label="Overview"]').click();
    expect(await $(".drift-change-track").isExisting()).toBe(false);
  });
});
