export const reviewKeys = {
	j: "Next file",
	k: "Previous file",
	n: "Next change",
	p: "Previous change",
	s: "Skip file",
	a: "Keep current",
	r: "Confirm restore",
	"ctrl/cmd+enter": "Save edited result",
	escape: "Back to previous view",
};

export type ReviewKey = keyof typeof reviewKeys;

export function reviewKey(event: KeyboardEvent): ReviewKey | undefined {
	if (event.defaultPrevented || event.isComposing || event.altKey || event.shiftKey) return;
	const target = event.target as HTMLElement;
	if (event.ctrlKey || event.metaKey) {
		if (event.key === "Enter" && !target.closest("input, textarea, select")) return "ctrl/cmd+enter";
		return;
	}
	if (target.isContentEditable || target.closest("input, textarea, select, .cm-editor, [role=textbox]")) return;
	const key = event.key.toLowerCase();
	return Object.prototype.hasOwnProperty.call(reviewKeys, key) ? key as ReviewKey : undefined;
}
