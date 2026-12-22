export const reviewKeys = {
	j: "Next file",
	k: "Previous file",
	n: "Next change",
	p: "Previous change",
	s: "Skip file",
	escape: "Back to previous view",
};

export type ReviewKey = keyof typeof reviewKeys;

export function reviewKey(event: KeyboardEvent): ReviewKey | undefined {
	if (event.defaultPrevented || event.isComposing || event.altKey || event.shiftKey || event.ctrlKey || event.metaKey) return;
	const target = event.target as HTMLElement;
	if (target.isContentEditable || target.closest("input, textarea, select, .cm-editor, [role=textbox]")) return;
	const key = event.key.toLowerCase();
	return Object.prototype.hasOwnProperty.call(reviewKeys, key) ? key as ReviewKey : undefined;
}
