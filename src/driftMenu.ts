import {Menu} from "obsidian";

interface Extra {
	/** The choice that is on. */
	on?: boolean;
	/** Text at the right side. */
	note?: string;
	disabled?: boolean;
}

/** A menu that looks the same in all themes. A circle means one choice of the group, a square means on or off. */
export class DriftMenu {
	private menu = new Menu().setUseNativeMenu(false);

	action(label: string, icon: string, run: () => void, {note, on, disabled = false}: Extra = {}): void {
		const title = new DocumentFragment();
		title.createSpan({cls: `drift-menu-title${on ? " is-on" : ""}`, text: label});
		if (note !== undefined) title.createSpan({cls: "drift-menu-note", text: note});
		this.menu.addItem(item => item.setTitle(title).setIcon(icon).setDisabled(disabled).onClick(run));
	}

	radio(label: string, on: boolean, run: () => void, extra?: Extra): void {
		this.action(label, on ? "circle-dot" : "circle", run, {...extra, on});
	}

	checkbox(label: string, on: boolean, run: () => void): void {
		this.action(label, on ? "check-square" : "square", run);
	}

	separator(): void {
		this.menu.addSeparator();
	}

	showBelow(button: HTMLElement): void {
		const rect = button.getBoundingClientRect();
		this.menu.showAtPosition({x: rect.left, y: rect.bottom + 4}, button.ownerDocument);
	}
}
