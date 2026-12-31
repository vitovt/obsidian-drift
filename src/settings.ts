import {contextSelect, nearbyHint, nearbyLines, type ReviewContext} from "./reviewContext";
import {policySettings} from "./folderPolicyUI";
import type {FolderRule} from "./folderPolicies";
import {reviewKeys} from "./reviewKeys";
import {App, Notice, PluginSettingTab, Setting} from "obsidian";
import {displayNames, viewNames, type ViewMode} from "./viewModes";
import type ExternalDiffPlugin from "./main";
import {DEFAULT_EXPORT_TEMPLATE} from "./export/filename";
import {addExportSettings} from "./export/settings";
import {undoLimits} from "./undoKeep";

export const DEFAULT_MANUAL_EDITOR_EVENTS = "input.type\ninput.paste\ndelete\nundo\nredo";

export function manualEditorEvents(value: string): string[] {
	return [...new Set(value.split(/\r?\n/).map(event => event.trim()).filter(Boolean))];
}

export interface ExternalDiffSettings {
	debug: boolean;
	enabled: boolean;
	trackInAppChanges: boolean;
	trackApiChanges: boolean;
	trackApiContentChanges: boolean;
	trackApiRenames: boolean;
	trackApiDeletions: boolean;
	trackProgrammaticChanges: boolean;
	manualEditorEvents: string;
	reviewWhileClosed: boolean;
	reviewNewFiles: boolean;
	trackFileRenames: boolean;
	trackFileDeletions: boolean;
	ignoreEmptyFileChanges: boolean;
	folderRules: FolderRule[];
	ignoreList: string;
	focusDiffOnChange: boolean;
	reviewShortcuts: boolean;
	undoKeeps: number;
	defaultView: ViewMode | "Automatic";
	reviewContextLines: ReviewContext;
	customReviewContext?: number;
	wordWrap: boolean;
	wordLevelHighlighting: boolean;
	contrastChangedText: boolean;
	exportFilenameTemplate: string;
	exportContextLines: number;
	exportUnicodePaths: boolean;
}

export const DEFAULT_SETTINGS: ExternalDiffSettings = {
	debug: false,
	enabled: true,
	trackInAppChanges: false,
	trackApiChanges: true,
	trackApiContentChanges: true,
	trackApiRenames: false,
	trackApiDeletions: false,
	trackProgrammaticChanges: false,
	manualEditorEvents: DEFAULT_MANUAL_EDITOR_EVENTS,
	reviewWhileClosed: true,
	reviewNewFiles: false,
	trackFileRenames: false,
	trackFileDeletions: false,
	ignoreEmptyFileChanges: false,
	folderRules: [],
	ignoreList: "",
	focusDiffOnChange: false,
	reviewShortcuts: true,
	undoKeeps: 10,
	defaultView: "Automatic",
	reviewContextLines: 3,
	wordWrap: false,
	wordLevelHighlighting: false,
	contrastChangedText: false,
	exportFilenameTemplate: DEFAULT_EXPORT_TEMPLATE,
	exportContextLines: 3,
	exportUnicodePaths: true,
};

type Toggle = {[K in keyof ExternalDiffSettings]: ExternalDiffSettings[K] extends boolean ? K : never}[keyof ExternalDiffSettings] & string;

const keyNames: Record<string, string> = {"ctrl/cmd+enter": "Ctrl/Cmd+Enter", escape: "Esc"};
const needsRenames = "Also includes what you do in the file list of Obsidian. The setting for renamed and deleted files must be on.";

export class ExternalDiffSettingTab extends PluginSettingTab {
	plugin: ExternalDiffPlugin;

	constructor(app: App, plugin: ExternalDiffPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display(): void {
		const {containerEl, plugin} = this;
		const {settings} = plugin;
		containerEl.empty();

		const section = (name: string): HTMLElement => {
			const group = containerEl.createDiv({cls: "drift-settings-section"});
			new Setting(group).setName(name).setHeading();
			return group;
		};
		/** One switch. Its children are visible only while it is on, and keep their values. */
		const toggle = (parent: HTMLElement, key: Toggle, name: string, description: string, children = false): HTMLElement | undefined => {
			let block: HTMLElement | undefined;
			new Setting(parent).setName(name).setDesc(description)
				.addToggle(control => control.setValue(settings[key]).onChange(async value => {
					settings[key] = value;
					block?.toggle(value);
					await plugin.saveSettings();
				}));
			if (!children) return;
			block = parent.createDiv({cls: "drift-settings-children"});
			block.toggle(settings[key]);
			return block;
		};

		const track = section("What to track");
		toggle(track, "enabled", "Track changes", "Drift shows notes that other programs changed.");
		toggle(track, "reviewWhileClosed", "Show changes made while Obsidian was closed", "Drift saves a copy of your notes to compare them at the next start.");
		new Setting(track)
			.setName("Files to ignore")
			.setDesc("One file, folder or pattern on each line.")
			.addTextArea(text => {
				text.setPlaceholder("Private/note.md\nArchive/\n**/draft-*.md\n*.tmp\nNotes/day-?.md")
					.setValue(settings.ignoreList)
					.onChange(async value => {
						settings.ignoreList = value;
						await plugin.saveSettings();
					});
				text.inputEl.rows = 7;
				text.inputEl.cols = 35;
				text.inputEl.spellcheck = false;
				text.inputEl.setAttribute("aria-label", "Files to ignore");
			});

		policySettings(containerEl.createDiv({cls: "drift-settings-section drift-policies"}), plugin);

		const files = section("New, renamed and deleted files");
		toggle(files, "reviewNewFiles", "Show new files", "Show a new note in the list when it appears.");
		new Setting(files)
			.setName("Show renamed and deleted files (experimental)")
			.setDesc("Drift asks if a missing note was renamed.")
			.addToggle(control => control.setValue(settings.trackFileRenames).onChange(async value => {
				settings.trackFileRenames = settings.trackFileDeletions = value;
				await plugin.saveSettings();
			}));
		toggle(files, "ignoreEmptyFileChanges", "Ignore the first text in an empty file", "Useful for programs that create an empty note first.");

		const display = section("How to show it");
		new Setting(display)
			.setName("Start with")
			// eslint-disable-next-line obsidianmd/ui/sentence-case -- List and All together are names of views.
			.setDesc("Automatic uses List for 5 or more files, and All together for fewer.")
			.addDropdown(dropdown => dropdown
				.addOptions({Automatic: "Automatic", ...viewNames})
				.setValue(settings.defaultView)
				.onChange(async value => {
					settings.defaultView = value as ExternalDiffSettings["defaultView"];
					await plugin.saveSettings();
				}));
		const context = new Setting(display).setName(nearbyLines).setDesc(nearbyHint);
		contextSelect(context.controlEl, this.app, settings, () => { void plugin.saveSettings(); });
		toggle(display, "wordWrap", displayNames.wordWrap, "Show the full line on the screen, without a scroll bar.");
		const words = toggle(display, "wordLevelHighlighting", displayNames.wordLevelHighlighting, "Mark the words that changed, not only the lines.", true)!;
		toggle(words, "contrastChangedText", "Use strong colours", "Put a red or green background behind the changed words.");
		toggle(display, "focusDiffOnChange", "Go to Drift when a file changes", "Without it, Drift opens in the background.");
		toggle(display, "reviewShortcuts", "Keyboard keys",
			Object.entries(reviewKeys).map(([key, action]) => `${keyNames[key] ?? key.toUpperCase()}: ${action}`).join(" · "));

		const advanced = section("Advanced");
		const api = toggle(advanced, "trackApiChanges", "Show changes made by plugins", "Also includes changes that Obsidian itself makes to files.", true)!;
		toggle(api, "trackApiContentChanges", "Text changes", "Text that plugins write to files.");
		toggle(api, "trackApiRenames", "Renamed and moved files", needsRenames);
		toggle(api, "trackApiDeletions", "Deleted files", needsRenames);
		const editor = toggle(advanced, "trackProgrammaticChanges", "Show changes that plugins make in an open note (experimental)", "Drift cannot recognise all plugins.", true)!;
		let resetText = () => {};
		new Setting(editor)
			.setName("Count these events as my typing")
			.setDesc("One event name on each line.")
			.addTextArea(text => {
				text.setValue(settings.manualEditorEvents);
				text.inputEl.rows = 6;
				text.inputEl.cols = 25;
				text.inputEl.spellcheck = false;
				text.inputEl.setAttribute("aria-label", "Count these events as my typing");
				resetText = () => { text.setValue(DEFAULT_MANUAL_EDITOR_EVENTS); };
				text.onChange(async value => {
					settings.manualEditorEvents = value;
					await plugin.saveSettings();
				});
			})
			.addButton(button => button.setButtonText("Use default list").onClick(async () => {
				settings.manualEditorEvents = DEFAULT_MANUAL_EDITOR_EVENTS;
				resetText();
				await plugin.saveSettings();
			}));
		toggle(advanced, "trackInAppChanges", "Show my own typing", "Usually off.");
		new Setting(advanced)
			.setName("Keeps that you can undo")
			.setDesc("A folder keep counts as one. After a restart, you cannot undo older keeps.")
			.addSlider(slider => slider.setLimits(undoLimits.min, undoLimits.max, 1).setValue(settings.undoKeeps).setDynamicTooltip()
				.onChange(async value => {
					settings.undoKeeps = value;
					await plugin.saveSettings();
				}));
		addExportSettings(advanced, plugin);
		new Setting(advanced)
			.setName("Error log")
			.setDesc("The log contains file names, but no note text.")
			.addToggle(control => control.setValue(settings.debug).onChange(async value => {
				if (!value) plugin.debugLog.write("debug.disabling");
				if (value) await plugin.debugLog.start();
				settings.debug = value;
				if (value) plugin.startDebugMonitoring();
				plugin.debugLog.write("debug.enabled");
				if (!value) await plugin.debugLog.stop();
				await plugin.saveSettings();
			}));
		// The location is also necessary after the log is turned off.
		new Setting(advanced.createDiv({cls: "drift-settings-children"}))
			.setName("Location of the error log")
			.setDesc("Copy the path of the last log file.")
			.addButton(button => button.setButtonText("Copy location").onClick(async () => {
				try {
					const path = await plugin.debugLog.location();
					if (!path) { new Notice("First turn on the error log."); return; }
					await navigator.clipboard.writeText(path);
					new Notice(`Location copied: ${path}`, 10000);
				} catch { new Notice("Drift could not copy the location."); }
			}));
	}
}
