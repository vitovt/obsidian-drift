import ObsidianApp from "../pageobjects/ObsidianApp";

/** The counter, the highlighted file, the number of files on the screen and the blank space below the last file. */
const state = () => browser.execute(() => {
  const area = document.querySelector<HTMLElement>(".diff-view-scroll")!;
  const box = area.getBoundingClientRect();
  const blocks = [...area.querySelectorAll<HTMLElement>(".diff-view-section")];
  const current = area.querySelectorAll<HTMLElement>(".is-current");
  return {
    counter: document.querySelector(".diff-review-navigation .drift-counter")!.textContent,
    current: current.length === 1 ? blocks.indexOf(current[0]!) + 1 : -current.length,
    visible: blocks.filter(block => block.getBoundingClientRect().bottom > box.top + 1 && block.getBoundingClientRect().top < box.bottom - 1).length,
    blank: Math.round(Math.max(0, box.bottom - blocks.at(-1)!.getBoundingClientRect().bottom)),
  };
});
const reaches = async (file: number, total: number) => {
  await browser.waitUntil(async () => { const now = await state(); return now.counter === `File ${file} of ${total}` && now.current === file; },
    {timeoutMsg: `not on file ${file} of ${total}`});
  const now = await state();
  expect(now.blank).toBeLessThan(2);
  return now;
};

describe("The end of a long list", () => {
  it("fills the screen and highlights the file that the counter shows", async () => {
    await browser.execute(async () => {
      // @ts-expect-error Obsidian global
      const plugin = app.plugins.plugins.drift;
      plugin.settings.defaultView = "Overview";
      plugin.pendingDiffs.clear();
      for (let i = 1; i <= 60; i++) {
        const path = `note-${String(i).padStart(2, "0")}.md`;
        plugin.pendingDiffs.set(path, plugin.makeDiffCallbacks(path, "one\nsame\nthree", "1\nsame\n3"));
      }
      (await plugin.ensureDiffTab()).syncFiles(plugin.pendingDiffs);
    });
    await ObsidianApp.focusDiffTab();
    // Open the last file one by one, then go to the full list.
    await browser.execute(() => { [...document.querySelectorAll<HTMLElement>(".drift-overview-row .drift-name")].pop()!.click(); });
    await $(".diff-view-filepath").waitForDisplayed();
    await $("button=All together").click();
    await $(".diff-view-toolbar").waitForDisplayed();
    expect((await reaches(60, 60)).visible).toBeGreaterThan(5);
    await browser.saveScreenshot("/tmp/drift-list-end.png");
    const nav = (label: string) => $(`.diff-review-navigation [aria-label="${label}"]`);
    expect(await nav("Next file").isEnabled()).toBe(false);
    await nav("Previous file").click();
    await reaches(59, 60);
    for (const change of [1, 2]) {
      await nav("Next change").click();
      await browser.waitUntil(async () => (await ObsidianApp.counters()).includes(`Change ${change} of 2`));
    }
    await nav("Previous file").click();
    expect((await reaches(58, 60)).visible).toBeGreaterThan(3);
    await nav("Next file").click();
    await nav("Next file").click();
    await reaches(60, 60);
    // Scrolling away moves the highlight to the first file on the screen.
    // The wheel event stops Drift from holding the file in its place after a click, the same as a real scroll.
    await browser.execute(() => {
      const area = document.querySelector(".diff-view-scroll")!;
      area.dispatchEvent(new WheelEvent("wheel", {bubbles: true}));
      area.scrollTop = 0;
    });
    await reaches(1, 60);
  });

  it("stays filled when the last files leave the list", async () => {
    await browser.execute(() => { document.querySelector(".diff-view-scroll")!.scrollTop = 1e6; });
    await browser.execute(() => {
      // @ts-expect-error Obsidian global
      const plugin = app.plugins.plugins.drift;
      for (const path of [...plugin.pendingDiffs.keys()].slice(30)) plugin.pendingDiffs.delete(path);
      plugin.getExistingDiffView().syncFiles(plugin.pendingDiffs);
    });
    await ObsidianApp.waitForDiffSectionCount(30);
    const now = await state();
    expect(now.visible).toBeGreaterThan(5);
    expect(now.blank).toBeLessThan(2);
    expect(now.counter).toBe(`File ${now.current} of 30`);
  });
});
