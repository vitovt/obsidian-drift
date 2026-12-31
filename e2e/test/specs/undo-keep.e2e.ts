import ObsidianApp from "../pageobjects/ObsidianApp";

const listed = () => browser.execute(() => {
  // @ts-expect-error Obsidian global
  return [...app.plugins.plugins.drift.pendingDiffs.keys()];
});

const seed = (paths: string[]) => browser.execute(async (names: string[]) => {
  // @ts-expect-error Obsidian global
  const plugin = app.plugins.plugins.drift;
  plugin.settings.defaultView = "Overview";
  plugin.pendingDiffs.clear();
  for (const path of names) {
    if (!plugin.app.vault.getAbstractFileByPath(path)) await plugin.app.vault.create(path, "current");
    plugin.baselines.set(path, "current");
    plugin.pendingDiffs.set(path, plugin.makeDiffCallbacks(path, "original", "current"));
  }
  (await plugin.ensureDiffTab()).syncFiles(plugin.pendingDiffs);
}, paths);

const keepRow = async (name: string) => {
  const count = (await listed()).length;
  await browser.execute((path: string) => {
    const row = [...document.querySelectorAll(".drift-overview-row")].find(item => item.querySelector(".drift-name")!.textContent === path)!;
    [...row.querySelectorAll("button")].find(button => button.textContent === "Keep")!.click();
  }, name);
  await browser.waitUntil(async () => (await listed()).length === count - 1);
};

const popupText = (text: string) => browser.waitUntil(async () =>
  await $(".drift-undo-popup").isExisting() && (await $(".drift-undo-popup").getText()).startsWith(text), {timeoutMsg: text});

describe("Undo keep", () => {
  it("undoes one keep after another, newest first, and takes no space", async () => {
    await seed(["a.md", "b.md", "c.md", "d.md"]);
    await ObsidianApp.focusDiffTab();
    const button = $(".drift-undo-keep");
    expect(await button.isEnabled()).toBe(false);
    expect(await button.getAttribute("title")).toBe("There is no keep to undo.");
    const layout = () => browser.execute(() => {
      const list = document.querySelector(".drift-overview-list")!.getBoundingClientRect();
      return [list.top, list.bottom];
    });
    for (const view of ["All together", "One by one", "List"]) {
      await $(`button=${view}`).click();
      await browser.waitUntil(async () => (await $(".drift-modes").$(`button=${view}`).getAttribute("aria-pressed")) === "true");
      await browser.saveScreenshot(`/tmp/drift-undo-${view.replaceAll(" ", "-")}.png`);
      // The new button must not make a second line.
      expect(await browser.execute(() => {
        const tops = [...document.querySelector(".drift-review-bar")!.children].filter(item => item.getBoundingClientRect().width).map(item => {
          const box = item.getBoundingClientRect();
          return box.top + box.height / 2;
        });
        return Math.max(...tops) - Math.min(...tops) < 10;
      })).toBe(true);
    }
    const before = await layout();
    await keepRow("a.md");
    await keepRow("b.md");
    await keepRow("c.md");
    await popupText("Kept 1 file.");
    expect((await $$(".drift-undo-popup")).length).toBe(1);
    expect(await layout()).toEqual(before);
    expect(await browser.execute(() => {
      const popup = document.querySelector(".drift-undo-popup")!.getBoundingClientRect();
      const tab = document.querySelector(".drift-undo-keep")!.closest(".workspace-leaf")!.getBoundingClientRect();
      return Math.abs(popup.left + popup.width / 2 - tab.left - tab.width / 2) < 2 && popup.bottom < tab.bottom && popup.top > tab.top + tab.height / 2;
    })).toBe(true);
    await browser.saveScreenshot("/tmp/drift-undo-popup.png");
    for (const [path, left] of [["c.md", 2], ["b.md", 3], ["a.md", 4]] as const) {
      expect(await button.getAttribute("title")).toContain(`Put back ${path}`);
      await button.click();
      await popupText(`Back in the list: ${path}`);
      expect((await listed()).length).toBe(left);
    }
    expect(await listed()).toEqual(["a.md", "b.md", "c.md", "d.md"]);
    expect(await button.isEnabled()).toBe(false);
    expect(await ObsidianApp.readFileFromVault("a.md")).toBe("current");
  });

  it("names a changed file, continues with the keep before it, and compares only the text", async () => {
    await keepRow("a.md");
    await keepRow("b.md");
    // Tracking is off, so that the changed files do not come back by themselves.
    await browser.execute(() => {
      // @ts-expect-error Obsidian global
      app.plugins.plugins.drift.settings.enabled = false;
    });
    await ObsidianApp.modifyFileExternally("b.md", "newer");
    await ObsidianApp.modifyFileExternally("a.md", "other");
    await ObsidianApp.modifyFileExternally("a.md", "current");
    await ObsidianApp.undoKeep();
    await popupText("Drift cannot undo this keep, because b.md changed.");
    expect(await listed()).toEqual(["c.md", "d.md"]);
    expect(await ObsidianApp.readFileFromVault("b.md")).toBe("newer");
    await ObsidianApp.undoKeep();
    await popupText("Back in the list: a.md");
    expect(await listed()).toEqual(["a.md", "c.md", "d.md"]);
    await browser.execute(() => {
      // @ts-expect-error Obsidian global
      app.plugins.plugins.drift.settings.enabled = true;
    });
  });

  it("forgets the oldest keeps above the limit in the settings", async () => {
    await keepRow("a.md");
    await keepRow("c.md");
    const limit = (value: number) => browser.execute(async (keeps: number) => {
      // @ts-expect-error Obsidian global
      const plugin = app.plugins.plugins.drift;
      plugin.settings.undoKeeps = keeps;
      await plugin.saveSettings();
    }, value);
    await limit(1);
    await ObsidianApp.undoKeep();
    await popupText("Back in the list: c.md");
    expect(await $(".drift-undo-keep").isEnabled()).toBe(false);
    await limit(10);
  });

  it("stays available after the last file closes the tab", async () => {
    await seed(["a.md", "c.md"]);
    await ObsidianApp.focusDiffTab();
    await $("button=Keep folder (2)").click();
    await $(".drift-overview-list").waitForExist({reverse: true});
    await popupText("Kept 2 files.");
    await browser.saveScreenshot("/tmp/drift-undo-closed.png");
    await $(".drift-undo-popup button").click();
    await $(".drift-overview-list").waitForDisplayed();
    expect(await listed()).toEqual(["a.md", "c.md"]);
    await $("button=Keep folder (2)").click();
    await $(".drift-overview-list").waitForExist({reverse: true});
    // The popup closes itself. The button is also in the empty tab.
    await $(".drift-undo-popup").waitForExist({reverse: true, timeout: 15000});
    await browser.execute(() => {
      // @ts-expect-error Obsidian global
      app.commands.executeCommandById("drift:open-diff-viewer");
    });
    await $(".diff-view-empty").waitForDisplayed();
    await browser.saveScreenshot("/tmp/drift-undo-empty.png");
    await $(".drift-undo-keep").click();
    await $(".drift-overview-list").waitForDisplayed();
    expect(await listed()).toEqual(["a.md", "c.md"]);
  });

  it("shows the number and brings back the edit of a deleted file", async () => {
    await browser.execute(async () => {
      // @ts-expect-error Obsidian global
      const plugin = app.plugins.plugins.drift;
      plugin.pendingDiffs.clear();
      const gone = plugin.makeDiffCallbacks("gone.md", "old", "old");
      Object.assign(gone, {deleted: true, missing: true, deletionOnly: true, draftContent: "my edit"});
      plugin.pendingDiffs.set("gone.md", gone);
      plugin.pendingDiffs.set("other.md", plugin.makeDiffCallbacks("other.md", "before", "after"));
      (await plugin.ensureDiffTab()).syncFiles(plugin.pendingDiffs);
    });
    await ObsidianApp.focusDiffTab();
    await $("button=All together").click();
    await ObsidianApp.waitForDiffSectionCount(2);
    await $(".diff-view-section .diff-view-btn-accept").click();
    await $(".modal").$("button=Keep deleted").click();
    await $(".drift-undo-popup").waitForDisplayed();
    expect(await $(".drift-undo-popup").getText()).toContain("Kept 1 file.");
    await $(".drift-undo-popup button").click();
    await ObsidianApp.waitForDiffSectionCount(2);
    expect(await browser.execute(() => {
      // @ts-expect-error Obsidian global
      return app.plugins.plugins.drift.pendingDiffs.get("gone.md").draftContent;
    })).toBe("my edit");
  });
});
