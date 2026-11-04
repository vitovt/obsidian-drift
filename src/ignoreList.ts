/** Cached, case-sensitive vault-relative shell patterns. No regular-expression input. */
let cached = "";
let patterns: RegExp[] = [];
export function isIgnored(path: string, list = ""): boolean {
	if (list !== cached) {
		cached = list;
		patterns = list.split(/\r?\n/).map(line => line.trim()).filter(line => line && !line.startsWith("#")).map(line => {
			const rooted = line.startsWith("/");
			const pattern = line.replace(/^\/+|\/+$/g, "");
			let expression = "";
			for (let i = 0; i < pattern.length; i++) {
				const character = pattern[i]!;
				if (character === "*" && pattern[i + 1] === "*") {
					i++;
					if (pattern[i + 1] === "/") { i++; expression += "(?:.*/)?"; }
					else expression += ".*";
				} else if (character === "*") expression += "[^/]*";
				else if (character === "?") expression += "[^/]";
				else expression += character.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
			}
			return new RegExp((rooted || pattern.includes("/") ? "^" : "(?:^|/)") + expression + "(?:/.*)?$");
		});
	}
	return patterns.some(pattern => pattern.test(path));
}
