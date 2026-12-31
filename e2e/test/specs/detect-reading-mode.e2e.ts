import ObsidianApp from "../pageobjects/ObsidianApp";

const listed = () => browser.execute(() => {
  // @ts-expect-error Obsidian global
  return [...app.plugins.plugins.drift.pendingDiffs.keys()];
});

const setMode = (path: string, mode: string) => browser.execute(async (name: string, value: string) => {
  // @ts-expect-error Obsidian global
  const host = app;
  const leaf = host.workspace.getLeavesOfType("markdown")[0] ?? host.workspace.getLeaf();
  await leaf.openFile(host.vault.getAbstractFileByPath(name), {state: {mode: value}});
}, path, mode);

describe("Reading mode", () => {
  it("lists an external change to a note that is open in reading mode", async () => {
    await ObsidianApp.modifyFileExternally("read.md", "one\ntwo\nthree\n");
    await browser.waitUntil(() => browser.execute(() => {
      // @ts-expect-error Obsidian global
      return app.plugins.plugins.drift.baselines.has("read.md");
    }));
    await setMode("read.md", "preview");
    await browser.pause(500);
    await ObsidianApp.modifyFileExternally("read.md", "one\n2\nthree\n");
    await browser.waitUntil(async () => (await listed()).includes("read.md"));
    expect(await ObsidianApp.getMergeViewContent()).toEqual({a: "one\ntwo\nthree\n", b: "one\n2\nthree\n"});

    // The editor gets the text later, when it opens. This is not a new change.
    await ObsidianApp.clickAccept(0);
    await browser.waitUntil(async () => !(await listed()).length);
    await setMode("read.md", "source");
    await browser.pause(1000);
    expect(await listed()).toEqual([]);
    await ObsidianApp.modifyFileExternally("read.md", "one\n2\n3\n");
    await browser.waitUntil(async () => (await listed()).includes("read.md"));
  });

  it("does not list a restore in reading mode", async () => {
    await setMode("read.md", "preview");
    await ObsidianApp.clickReject(0);
    await ObsidianApp.clickModalButton("modal", "Restore old version");
    await browser.waitUntil(async () => (await ObsidianApp.readFileFromVault("read.md")) === "one\n2\nthree\n");
    await browser.pause(1000);
    expect(await listed()).toEqual([]);
  });
});
