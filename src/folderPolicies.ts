import {isIgnored} from "./ignoreList";

export const policies = {
	all: "Show all changes",
	edits: "Keep text changes automatically. Show the rest",
	content: "Show text changes and new files",
	lifecycle: "Show renamed and deleted files",
	ignore: "Ignore",
};
export type Policy = keyof typeof policies;
export interface FolderRule {folder: string; policy: Policy}
interface Settings {folderRules?: FolderRule[]; ignoreList: string}

export function validRules(value: unknown): FolderRule[] {
	if (!Array.isArray(value)) return [];
	const entries: unknown[] = value;
	return entries.filter((rule): rule is FolderRule => !!rule && typeof rule === "object" &&
		"folder" in rule && "policy" in rule && typeof rule.folder === "string" &&
		rule.folder.split("/").every((part: string) => part && part !== "." && part !== "..") &&
		typeof rule.policy === "string" && Object.prototype.hasOwnProperty.call(policies, rule.policy));
}

/** Rules only narrow globally enabled sources. A more specific folder wins. */
export function folderPolicy(path: string, settings: Settings): Policy {
	if (isIgnored(path, settings.ignoreList)) return "ignore";
	let match: FolderRule | undefined;
	for (const rule of settings.folderRules ?? []) {
		if (path.startsWith(rule.folder + "/") && (!match || rule.folder.length > match.folder.length)) match = rule;
	}
	return match?.policy ?? "all";
}

export function reviewContent(path: string, settings: Settings, created: boolean): boolean {
	const policy = folderPolicy(path, settings);
	return policy === "all" || policy === "content" || (created && policy === "edits");
}

export function reviewLifecycle(path: string, settings: Settings): boolean {
	const policy = folderPolicy(path, settings);
	return policy !== "ignore" && policy !== "content";
}
