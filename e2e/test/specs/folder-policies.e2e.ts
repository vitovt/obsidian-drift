import ObsidianApp from "../pageobjects/ObsidianApp";

describe("Folder policies", () => {
  it("persists an opt-in rule and resumes from the latest skipped edit", async () => {
    await browser.execute(async () => {
      // @ts-expect-error Obsidian global
      const vault = app.vault;
      await vault.createFolder("Generated");
      await vault.create("Generated/test.md", "old");
    });
    const setPolicy = async (value: string) => {
      await $('.nav-folder-title[data-path="Generated"]').click({button: "right"});
      await $("div=Folder review policy…").click();
      await $(".drift-policy select").selectByAttribute("value", value);
      await $(".drift-policy").$("button=Save policy").click();
      await $(".drift-policy").waitForExist({reverse: true});
    };
    await setPolicy("edits");
    await ObsidianApp.reloadPlugin();
    await ObsidianApp.modifyFileExternally("Generated/test.md", "trusted");
    await browser.waitUntil(async () => browser.execute(() => {
      // @ts-expect-error Obsidian global
      return app.plugins.plugins.drift.baselines.get("Generated/test.md") === "trusted";
    }));
    expect(await browser.execute(() => {
      // @ts-expect-error Obsidian global
      return app.plugins.plugins.drift.pendingDiffs.size;
    })).toBe(0);
    await setPolicy("inherit");
    await ObsidianApp.modifyFileExternally("Generated/test.md", "review");
    await ObsidianApp.focusDiffTab();
    await ObsidianApp.waitForDiffSectionCount(1);
    expect(await ObsidianApp.getMergeViewContent()).toEqual({a: "trusted", b: "review"});
  });

  if (process.env.DRIFT_TEST_NAVIGATOR) it("adds a single Notebook Navigator policy action before and after a Drift reload", async () => {
    await browser.execute(async () => {
      // @ts-expect-error Obsidian global
      const host = app;
      await host.vault.createFolder("NavigatorTest");
      await host.plugins.loadManifests();
      await host.plugins.enablePlugin("notebook-navigator");
      await host.plugins.plugins["notebook-navigator"].activateView();
    });
    await $("button=Maybe later").click();
    for (const reload of [false, true]) {
      if (reload) await ObsidianApp.reloadPlugin();
      const folder = $(".nn-navigation-pane-content").$("span=NavigatorTest");
      await folder.waitForDisplayed();
      await browser.execute(() => {
        const node = [...document.querySelectorAll(".nn-navigation-pane-content span")].find(el => el.textContent === "NavigatorTest")!;
        node.dispatchEvent(new MouseEvent("contextmenu", {bubbles: true, cancelable: true, button: 2, clientX: 120, clientY: 160}));
      });
      await $("div=Folder review policy…").waitForDisplayed();
      expect((await $$("div=Folder review policy…")).length).toBe(1);
      await $("div=Folder review policy…").click();
      expect(await $(".drift-policy strong").getText()).toBe("NavigatorTest/");
      await $(".drift-policy").$("button=Cancel").click();
    }
  });
});
