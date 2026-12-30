import ObsidianApp from "../pageobjects/ObsidianApp";

describe("Review navigation", () => {
  it("pins actions and preserves the visible file when an earlier review closes", async () => {
    const paths = ["first.md", "second.md", "third.md"];
    for (const path of paths) await ObsidianApp.modifyFileExternally(path, "Original\nshared one\nshared two\nshared three\nEnd");
    await browser.waitUntil(async () => browser.execute(names => {
      // @ts-expect-error Obsidian global
      return names.every(path => app.plugins.plugins.drift.baselines.has(path));
    }, paths));
    const lines = Array.from({length: 160}, (_, i) => `Added line ${i}`);
    for (const [i, path] of paths.entries()) {
      await ObsidianApp.modifyFileExternally(path, lines.join("\n") + "\nshared one\nshared two\nshared three\nChanged end");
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
    const nav = (label: string) => $(`.diff-review-navigation [aria-label="${label}"]`);
    const status = (text: string) => browser.waitUntil(async () => (await $(".diff-review-navigation").getText()).includes(text));
    await nav("Next file").click();
    await status("File 2 of 2");
    await nav("Next change").click();
    await status("Change 1 of 2");
    await nav("Next change").click();
    await status("Change 2 of 2");
    expect(await nav("Next change").isEnabled()).toBe(false);
    await nav("Previous change").click();
    await status("Change 1 of 2");
    await nav("Go to bottom").click();
    await nav("Go to top").click();
    await nav("Previous file").click();
    await status("File 1 of 2");
    expect(await nav("Previous file").isEnabled()).toBe(false);
    await browser.execute(() => {
      const blocks = document.querySelectorAll(".diff-view-section");
      blocks[1]!.querySelector<HTMLElement>(".diff-view-section-left")!.click();
    });
    await nav("Go to bottom").click();
    await $(".diff-view-section .diff-view-btn-accept").click();
    await ObsidianApp.waitForDiffSectionCount(1);
    await status("File 1 of 1");
    await status("Change 1 of 2");
    expect(await $(".diff-view-section-header.is-expanded").isExisting()).toBe(true);
    expect(await $(".diff-view-filepath").getText()).toContain("third.md");
  });
});
