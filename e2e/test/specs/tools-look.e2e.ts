import ObsidianApp from "../pageobjects/ObsidianApp";

/** A narrow tab has the same buttons, with less text. */
const width = (value: string) => browser.execute((size: string) => {
  document.querySelector<HTMLElement>(".diff-view-container")!.closest<HTMLElement>(".workspace-split.mod-root")!.style.maxWidth = size;
}, value);

const tooltip = async (selector: string) => {
  await $(".drift-review-bar input").moveTo();
  await $(selector).moveTo();
  return $(selector).getAttribute("title");
};

describe("Look of the tools", () => {
  before(async () => {
    await browser.execute(async () => {
      // @ts-expect-error Obsidian global
      const host = app;
      // Some themes put wide frames around the tab. The wide layout must have room for them.
      (window as any).electronWindow.setBounds({x: 0, y: 0, width: 1400, height: 900});
      host.workspace.leftSplit.collapse();
      host.workspace.rightSplit.collapse();
      const plugin = host.plugins.plugins.drift;
      plugin.settings.defaultView = "Continuous";
      const text = (word: string) => Array.from({length: 40}, (_, i) => i % 15 === 3 ? `${i} ${word}` : `${i} same`).join("\n");
      for (const path of ["a.md", "b.md"]) {
        await host.vault.create(path, text("new"));
        plugin.pendingDiffs.set(path, plugin.makeDiffCallbacks(path, text("old"), text("new")));
        plugin.baselines.set(path, text("new"));
      }
      (await plugin.ensureDiffTab()).syncFiles(plugin.pendingDiffs);
    });
    await ObsidianApp.focusDiffTab();
    await ObsidianApp.waitForDiffSectionCount(2);
  });

  after(() => width(""));

  it("marks the change that the counter shows, on both sides", async () => {
    const marked = () => browser.execute(() => [...document.querySelectorAll(".drift-current-change")].map(el => el.textContent));
    expect(await marked()).toEqual([]);
    await $('[aria-label="Next change"]').click();
    await browser.waitUntil(async () => (await ObsidianApp.counters()).endsWith("Change 1 of 3"));
    expect(await marked()).toEqual(["3 old", "3 new"]);
    await $('[aria-label="Next change"]').click();
    await browser.waitUntil(async () => (await ObsidianApp.counters()).endsWith("Change 2 of 3"));
    expect(await marked()).toEqual(["18 old", "18 new"]);
    await $('[aria-label="Next file"]').click();
    await browser.waitUntil(async () => (await marked()).length === 0);
  });

  it("does not repeat a visible text in a tooltip", async () => {
    expect(await browser.execute(() => [...document.querySelectorAll<HTMLElement>(".diff-view-container :is([title], [aria-label])")]
      .filter(el => el.innerText.trim() && [el.title, el.ariaLabel].includes(el.innerText.trim())).map(el => el.className))).toEqual([]);
    expect(await tooltip(".drift-display")).toBe("How to show the comparisons");
    expect(await tooltip(".drift-counter")).toBe("");
    // A button without a text still has its name.
    await $('[aria-label="Go to bottom"]').moveTo();
    await browser.waitUntil(async () => await $(".tooltip").isExisting() && (await $(".tooltip").getText()) === "Go to bottom");
    await width("660px");
    await browser.waitUntil(async () => (await tooltip(".drift-display")) === "Display · How to show the comparisons");
    expect(await tooltip(".drift-counter")).toBe("File 2 of 2");
  });

  it("keeps Display beside the changes in a narrow tab, and puts the actions on their own line", async () => {
    const top = (selector: string) => $(selector).getLocation("y");
    expect(Math.abs(await top(".drift-display") - await top('[aria-label="Go to bottom"]'))).toBeLessThan(4);
    expect(Math.abs(await top(".diff-view-toggle-selection") - await top(".drift-keep-ready"))).toBeLessThan(4);
    expect(await top(".drift-keep-ready")).toBeGreaterThan(await top(".drift-display") + 20);
  });
});
