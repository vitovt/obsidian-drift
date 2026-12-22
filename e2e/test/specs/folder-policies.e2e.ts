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
});
