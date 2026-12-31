const VISIBLE = 10000;

/** One short message at the bottom center of the Drift tab. It stays if the user opens another tab or closes this one. */
export class UndoPopup {
	private element?: HTMLElement;
	private timer?: number;

	constructor(private area: () => HTMLElement | undefined) {}

	show(text: string, undo?: () => void): void {
		this.hide();
		const area = this.area();
		const place = area?.getBoundingClientRect();
		// The size is zero while another tab hides the Drift tab.
		const doc = place?.width ? area!.ownerDocument : activeWindow.document;
		const element = this.element = doc.body.createDiv({cls: "drift-undo-popup", attr: {role: "status"}});
		element.createSpan({text});
		if (place?.width) element.setCssStyles({
			left: `${place.left + place.width / 2}px`,
			bottom: `${element.win.innerHeight - place.bottom + 16}px`,
			maxWidth: `${place.width - 24}px`,
		});
		if (undo) element.createEl("button", {cls: "diff-view-btn", text: "Undo keep"}).addEventListener("click", undo);
		element.addEventListener("click", () => this.hide());
		this.timer = window.setTimeout(() => this.hide(), VISIBLE);
	}

	hide(): void {
		window.clearTimeout(this.timer);
		this.element?.remove();
		this.element = undefined;
	}
}
