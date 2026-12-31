function isCut(el: HTMLElement): boolean {
	return [el, ...Array.from(el.querySelectorAll<HTMLElement>(":not(svg, svg *)"))]
		.some(({scrollWidth, clientWidth}) => clientWidth > 0 && scrollWidth > clientWidth + 1);
}

/** The name of a control for a screen reader. Obsidian shows an aria-label also as a tooltip, but this name is
 * already beside the control. */
export function labelledBy(el: HTMLElement, name: HTMLElement): void {
	name.id ||= `drift-${crypto.randomUUID()}`;
	el.setAttribute("aria-labelledby", name.id);
}

/** A tooltip does not repeat a text that is on the screen. It has the text only if a part of the text is hidden.
 * `extra` is what the screen does not say. */
export function addTooltip(el: HTMLElement, text: string, extra = ""): void {
	el.title = extra;
	el.onpointerenter = () => { el.title = [isCut(el) && text, extra].filter(Boolean).join(" · "); };
}
