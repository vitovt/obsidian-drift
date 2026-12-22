import ObsidianApp from "../pageobjects/ObsidianApp";

describe("Review navigation", () => {
  it("pins actions and preserves the visible file when an earlier review closes", async () => {
    const paths = ["first.md", "second.md", "third.md"];
    for (const path of paths) await ObsidianApp.modifyFileExternally(path, "Original");
    await browser.waitUntil(async () => browser.execute(names => {
      // @ts-expect-error Obsidian global
      return names.every(path => app.plugins.plugins.drift.baselines.has(path));
    }, paths));
    const lines = Array.from({length: 160}, (_, i) => `Added line ${i}`);
    for (const [i, path] of paths.entries()) {
      await ObsidianApp.modifyFileExternally(path, lines.join("\n"));
      await ObsidianApp.waitForDiffSectionCount(i + 1);
    }
    await ObsidianApp.focusDiffTab();
    await browser.execute(() => {
      const area = document.querySelector<HTMLElement>(".diff-view-scroll")!;
      const second = area.children[1]!;
      area.scrollTop += second.getBoundingClientRect().top - area.getBoundingClientRect().top + 300;
    });
    const checkPosition = async () => browser.waitUntil(async () => browser.execute(() => {
      const area = document.querySelector<HTMLElement>(".diff-view-scroll")!;
      const block = [...area.children].find(el => el.querySelector(".diff-view-filepath")?.textContent === "second.md")!;
      const top = area.getBoundingClientRect().top;
      return Math.abs(block.getBoundingClientRect().top - top + 300) < 3 &&
        Math.abs(block.querySelector(".diff-view-section-header")!.getBoundingClientRect().top - top) < 2;
    }));
    await checkPosition();
    await browser.execute(() => document.querySelector<HTMLButtonElement>(".diff-view-section .diff-view-btn-accept")!.click());
    await ObsidianApp.waitForDiffSectionCount(2);
    await checkPosition();
  });
});
