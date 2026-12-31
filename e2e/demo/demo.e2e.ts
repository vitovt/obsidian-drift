/**
 * Records docs/media: the demo video and the screenshots. It is not a test.
 * See "Record the demo" in docs/development.md.
 */
import {execFileSync, spawn} from "node:child_process";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import ObsidianApp from "../test/pageobjects/ObsidianApp";
import {notes, renamed} from "./demoVault";

const WIDTH = 1200, HEIGHT = 800;
const out = path.resolve(process.env.DRIFT_DEMO_OUT ?? "demo-out");
const video = !process.env.DRIFT_DEMO_SHOTS_ONLY;
const pause = (ms: number) => browser.pause(video ? ms : Math.min(ms, 400));

/** `raised` leaves room for the popup of Drift. */
async function caption(text: string, raised = false) {
  await browser.execute((value: string, bottom: string) => {
    let box = document.querySelector<HTMLElement>("#demo-caption");
    if (!box) {
      box = document.body.createDiv({attr: {id: "demo-caption"}});
      box.setAttribute("style", "position:fixed;left:50%;bottom:28px;transform:translateX(-50%);z-index:9999;pointer-events:none;"
        + "padding:12px 24px;border-radius:12px;background:#6c4ce0;color:#fff;font:600 21px/1.3 sans-serif;white-space:nowrap;box-shadow:0 6px 24px #0006");
    }
    box.textContent = value;
    box.style.bottom = bottom;
    box.style.display = value ? "" : "none";
  }, text, raised ? "92px" : "28px");
}

let mouse = {x: WIDTH / 2, y: HEIGHT / 2};
/** Moves the real pointer, so the video shows it. */
async function point(end: {x: number; y: number}) {
  if (!video) return;
  for (let i = 1; i <= 24; i++) {
    const t = i / 24, eased = t * t * (3 - 2 * t);
    execFileSync("xdotool", ["mousemove", String(Math.round(mouse.x + (end.x - mouse.x) * eased)), String(Math.round(mouse.y + (end.y - mouse.y) * eased))]);
    await new Promise(resolve => setTimeout(resolve, 16));
  }
  mouse = end;
}

async function click(target: ReturnType<typeof $>) {
  await target.waitForDisplayed();
  const {x, y} = await target.getLocation(), {width, height} = await target.getSize();
  if (video) {
    await point({x: Math.round(x + width / 2), y: Math.round(y + height / 2)});
    await pause(350);
    execFileSync("xdotool", ["click", "1"]);
  } else await target.click();
  await pause(500);
}

/** Popups would hide a part of the screenshot. */
const shot = async (name: string) => {
  if (video) return;
  await $(".drift-undo-popup").waitForDisplayed({reverse: true, timeout: 15000});
  await browser.saveScreenshot(path.join(out, name));
};
const row = (file: string) => $(`.drift-overview-row[data-path="${file}"]`);
const folder = (name: string) => $(`.drift-folder-group[data-path="${name}"]`);

describe("Demo", () => {
  it("records the main features", async () => {
    await fs.mkdir(out, {recursive: true});
    await browser.execute(async (width: number, height: number, folders: string[]) => {
      const host = (window as any).app;
      (window as any).electronWindow.setBounds({x: 0, y: 0, width, height});
      host.workspace.leftSplit.collapse();
      host.workspace.rightSplit.collapse();
      for (const name of folders) await host.vault.createFolder(name);
      const {settings} = host.plugins.plugins.drift;
      Object.assign(settings, {defaultView: "Overview", trackFileRenames: true, trackFileDeletions: true, wordLevelHighlighting: true, wordWrap: true});
      await host.plugins.plugins.drift.saveSettings();
    }, WIDTH, HEIGHT, ["Projects", "Meetings", "Reading", "Inbox"]);
    if (process.env.DRIFT_DEMO_THEME) {
      const theme = process.env.DRIFT_DEMO_THEME, name = path.basename(theme);
      const vault = await browser.execute(() => (window as any).app.vault.adapter.getBasePath() as string);
      await fs.cp(theme, path.join(vault, ".obsidian/themes", name), {recursive: true});
      await browser.execute(async (value: string) => {
        const css = (window as any).app.customCss;
        await css.readThemes();
        css.setTheme(value);
      }, name);
      await browser.pause(1000);
    }
    for (const [file, {before}] of Object.entries(notes)) await ObsidianApp.modifyFileExternally(file, before);
    await browser.waitUntil(() => browser.execute((paths: string[]) => paths.every(file => (window as any).app.plugins.plugins.drift.baselines.has(file)), Object.keys(notes)));
    await browser.execute(async () => {
      const host = (window as any).app;
      await host.workspace.getLeaf().openFile(host.vault.getAbstractFileByPath("Projects/Website relaunch.md"), {state: {mode: "preview"}});
    });
    await browser.pause(3000);

    const recorder = video && spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "x11grab", "-framerate", "30", "-video_size", `${WIDTH}x${HEIGHT}`,
      "-i", process.env.DISPLAY!, "-c:v", "libx264", "-preset", "veryfast", "-crf", "16", "-pix_fmt", "yuv420p", path.join(out, "raw.mkv")], {stdio: ["pipe", "ignore", "inherit"]});
    await caption("An AI agent edits your vault. What did it change?");
    await pause(1800);
    for (const [file, {after}] of Object.entries(notes)) if (after) { await ObsidianApp.modifyFileExternally(file, after); await pause(120); }
    await ObsidianApp.renameFileExternally(renamed.from, renamed.to);
    await browser.waitUntil(() => browser.execute((file: string) => !!(window as any).app.plugins.plugins.drift.pendingDiffs.get(file)?.renameCandidates?.length, renamed.from), {timeout: 15000});
    await pause(700);
    if (video) await click($('.workspace-tab-header[data-type="external-diff-view"]')); else await ObsidianApp.focusDiffTab();
    await caption("Drift lists every changed note, by folder");
    await pause(2300);
    await caption("");
    await shot("list.png");

    await caption("Compare the old and the new version");
    await click(row("Projects/Website relaunch.md").$(".drift-row-compare"));
    await point({x: 640, y: 58});
    await pause(1500);
    await caption("");
    await shot("compare.png");
    await caption("Wrong launch date? Put back only this part");
    await pause(900);
    await click($(".diff-view-revert-btn"));
    await pause(1000);
    await click($(".diff-view-btn-accept"));
    await pause(700);
    await click($(".drift-modes").$("button=List"));

    await caption("Keep a whole folder with one click", true);
    await pause(700);
    await click(folder("Projects").$(".drift-folder-keep"));
    await pause(1500);
    await caption("Changed your mind? Undo it", true);
    await click($(".drift-undo-keep"));
    await pause(1600);

    await caption("Drift also finds renamed notes");
    await click(row(renamed.from).$(".drift-row-compare"));
    await pause(1500);
    await caption("");
    await shot("renamed.png");
    await caption("Drift also finds renamed notes");
    await click($(".drift-move-action"));
    await pause(1000);
    await caption("Know what changed. Decide what stays.", true);
    if (await $(".drift-modes").$("button=List").isExisting()) await click($(".drift-modes").$("button=List"));
    await pause(2200);
    if (recorder) {
      recorder.stdin!.write("q");
      await new Promise(resolve => recorder.on("exit", resolve));
      return;
    }

    await caption("");
    await click($(".drift-modes").$("button=All together"));
    await pause(400);
    await shot("all-together.png");
    await click($(".drift-modes").$("button=List"));
    await click($(".drift-keep-ready"));
    await $(".drift-keep-modal").waitForDisplayed();
    await shot("keep-dialog.png");
  });
});
