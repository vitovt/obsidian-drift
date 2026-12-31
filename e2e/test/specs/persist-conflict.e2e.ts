import ObsidianApp from "../pageobjects/ObsidianApp";

describe("Persistence", () => {
  it("should preserve newer disk content until the latest version is reviewed", async () => {
    await ObsidianApp.createNewNote("Conflict test original");
    const filePath = await ObsidianApp.getActiveFilePath();

    await ObsidianApp.modifyFileExternally(filePath, "Conflict test - external");
    await ObsidianApp.waitForDiffTab();

    // Modify the file internally (suppresses detection, so the diff still shows
    // the old external change while the file on disk has moved on)
    await ObsidianApp.editFileInternally(filePath, "Conflict test - sneaky edit");

    // Keep must not close a text that the user has not seen.
    await ObsidianApp.clickAccept(0);
    await browser.waitUntil(() => browser.execute(() =>
      [...document.querySelectorAll(".notice")].some(notice => notice.textContent === "The file changed again. Check the new text.")));
    await browser.waitUntil(async () => (await ObsidianApp.getMergeViewContent())?.b === "Conflict test - sneaky edit");
    expect((await ObsidianApp.getMergeViewContent())?.a).toBe("Conflict test original");
    expect((await $$(".diff-view-container")).length).toBe(1);
    expect(await $(".drift-undo-popup").isExisting()).toBe(false);

    // The new text is on the screen now, so Keep closes it and writes nothing.
    await ObsidianApp.clickAccept(0);
    await browser.waitUntil(async () => (await $$(".diff-view-container")).length === 0);
    expect(await $(".drift-undo-popup").getText()).toContain("Kept 1 file.");
    expect(await ObsidianApp.readFileFromVault(filePath)).toBe("Conflict test - sneaky edit");
  });
});
