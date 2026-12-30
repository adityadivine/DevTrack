// Keep sequential focus inside the topmost modal dialog. Native <dialog> makes
// the page inert, but Chromium can still move focus to <body> when Tabbing past
// the last control. Wrapping explicitly keeps keyboard focus predictable.
document.addEventListener("keydown", event => {
	if (event.key !== "Tab" || event.altKey || event.ctrlKey || event.metaKey) return;
	const dialogs = [...document.querySelectorAll("dialog[open]")];
	const dialog = dialogs[dialogs.length - 1];
	if (!dialog) return;
	const selector = [
		"a[href]",
		"button:not([disabled])",
		"input:not([disabled]):not([type='hidden'])",
		"select:not([disabled])",
		"textarea:not([disabled])",
		"[tabindex]:not([tabindex='-1'])"
	].join(",");
	const focusable = [...dialog.querySelectorAll(selector)].filter(element =>
		!element.hidden && element.getClientRects().length > 0 && getComputedStyle(element).visibility !== "hidden");
	if (!focusable.length) {
		event.preventDefault();
		return;
	}
	const first = focusable[0];
	const last = focusable[focusable.length - 1];
	const active = document.activeElement;
	if (event.shiftKey) {
		if (active === first || !dialog.contains(active)) {
			event.preventDefault();
			last.focus();
		}
	} else if (active === last || !dialog.contains(active)) {
		event.preventDefault();
		first.focus();
	}
});
