const { test } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

const browserModule = process.env.BLINK_BROWSER_MODULE;
const browserExecutable = process.env.BLINK_BROWSER_EXECUTABLE;
const liveOrigin = process.env.DEVTRACK_TEST_URL;
const frontend = path.resolve(__dirname, "../../frontend");
const skipBrowser = !browserModule || !browserExecutable
	? "Set BLINK_BROWSER_MODULE and BLINK_BROWSER_EXECUTABLE for browser accessibility checks" : false;
const widths = [320, 390, 768, 1024, 1440];
const workspaceViews = [
	["overview", "Overview"],
	["practice", "Practice"],
	["applications", "Applications"],
	["sheets", "Study sheets"],
	["report", "Weekly report"],
	["assistant", "Blink"],
	["import", "Import"]
];
const publicPages = [
	["index.html", "Prepare for your next technical interview."],
	["login.html", "Sign in to DevTrack"],
	["register.html", "Create your workspace"],
	["recovery.html", "Recover your account"],
	["verify.html", "Verify your email"]
];

// Runs in the page. It checks rendered horizontal overflow, accessible names on
// interactive controls, heading structure and visible text contrast. It ignores
// sr-only/aria-hidden text, closed dialogs and disabled controls, which are not
// exposed as normal reading content.
function auditPage() {
	const issues = [];
	const root = document.documentElement;
	if (root.scrollWidth > root.clientWidth + 1) {
		issues.push(`Horizontal overflow: ${root.scrollWidth} > ${root.clientWidth}`);
	}
	if (!root.lang) issues.push("Document is missing lang");
	if (!document.querySelector("main")) issues.push("Document is missing a main landmark");
	if (!document.title.trim()) issues.push("Document is missing a title");

	const isRendered = element => {
		if (!element || element.closest("[hidden], dialog:not([open])")) return false;
		const style = getComputedStyle(element);
		if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) return false;
		if (style.clipPath && style.clipPath.includes("inset(50%)")) return false;
		const rect = element.getBoundingClientRect();
		return rect.width > 0 && rect.height > 0;
	};
	const accessibleName = element => {
		const label = element.getAttribute("aria-label");
		if (label && label.trim()) return label.trim();
		const labelledBy = element.getAttribute("aria-labelledby");
		if (labelledBy) {
			const text = labelledBy.split(/\s+/).map(id => document.getElementById(id)?.textContent ?? "").join(" ").trim();
			if (text) return text;
		}
		if (element.labels?.length) {
			const text = [...element.labels].map(item => item.innerText ?? item.textContent ?? "").join(" ").trim();
			if (text) return text;
		}
		if (element.tagName === "INPUT" && ["submit", "button", "reset"].includes(element.type)) return element.value.trim();
		const text = (element.innerText ?? element.textContent ?? "").replace(/\s+/g, " ").trim();
		if (text) return text;
		return (element.getAttribute("title") ?? "").trim() || (element.querySelector("img[alt]")?.getAttribute("alt") ?? "").trim();
	};

	const interactive = document.querySelectorAll('button, a[href], input:not([type="hidden"]), select, textarea, [role="button"], [tabindex]:not([tabindex="-1"])');
	for (const element of interactive) {
		if (!isRendered(element)) continue;
		if (element.matches(":disabled, [aria-disabled='true']")) continue;
		if (!accessibleName(element)) {
			issues.push(`Unnamed control: <${element.tagName.toLowerCase()}>${element.id ? "#" + element.id : ""}`);
		}
	}

	const headings = [...document.querySelectorAll("h1, h2, h3, h4, h5, h6")]
		.filter(heading => isRendered(heading) && !heading.closest("[aria-hidden='true']"))
		.map(heading => ({ level: Number(heading.tagName.slice(1)), text: (heading.innerText ?? heading.textContent ?? "").trim() }));
	if (headings.filter(heading => heading.level === 1).length !== 1) {
		issues.push(`Expected one h1, found ${headings.filter(heading => heading.level === 1).length}`);
	}
	let previousLevel = headings[0]?.level ?? 1;
	for (const heading of headings) {
		if (heading.level > previousLevel + 1) {
			issues.push(`Heading level skips from h${previousLevel} to h${heading.level}: ${heading.text}`);
		}
		previousLevel = heading.level;
	}

	const parseColor = value => {
		const match = String(value).match(/^rgba?\(([^)]+)\)$/i);
		if (!match) return null;
		const parts = match[1].split(/[,\s/]+/).filter(Boolean).map(Number);
		if (parts.length < 3 || parts.slice(0, 3).some(value => !Number.isFinite(value))) return null;
		return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 && Number.isFinite(parts[3]) ? parts[3] : 1 };
	};
	const blend = (top, bottom) => {
		const alpha = top.a + bottom.a * (1 - top.a);
		if (alpha <= 0) return { r: 0, g: 0, b: 0, a: 0 };
		return {
			r: (top.r * top.a + bottom.r * bottom.a * (1 - top.a)) / alpha,
			g: (top.g * top.a + bottom.g * bottom.a * (1 - top.a)) / alpha,
			b: (top.b * top.a + bottom.b * bottom.a * (1 - top.a)) / alpha,
			a: alpha
		};
	};
	const backgroundFor = element => {
		const layers = [];
		for (let node = element; node; node = node.parentElement) {
			const color = parseColor(getComputedStyle(node).backgroundColor);
			if (!color || color.a <= 0) continue;
			layers.push(color);
			if (color.a >= 1) break;
		}
		let result = { r: 255, g: 255, b: 255, a: 1 };
		if (layers.length) {
			result = layers[layers.length - 1].a >= 1 ? layers[layers.length - 1] : blend(layers[layers.length - 1], result);
			for (let index = layers.length - 2; index >= 0; index--) result = blend(layers[index], result);
		}
		return result;
	};
	const luminance = ({ r, g, b }) => {
		const channel = value => {
			const normalized = value / 255;
			return normalized <= 0.03928 ? normalized / 12.92 : Math.pow((normalized + 0.055) / 1.055, 2.4);
		};
		return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
	};
	const contrast = (foreground, background) => {
		const first = luminance(foreground);
		const second = luminance(background);
		return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
	};

	const seen = new Set();
	for (const element of document.querySelectorAll("body *")) {
		if (!isRendered(element) || element.closest("[aria-hidden='true']")) continue;
		if (element.closest(":disabled, [aria-disabled='true']")) continue;
		const text = [...element.childNodes]
			.filter(node => node.nodeType === Node.TEXT_NODE)
			.map(node => node.textContent.replace(/\s+/g, " ").trim())
			.filter(Boolean).join(" ");
		if (!text) continue;
		const style = getComputedStyle(element);
		// Skip visually hidden text helpers and elements with their own clipping.
		if (style.clipPath && style.clipPath.includes("inset(50%)")) continue;
		const foreground = parseColor(style.color);
		if (!foreground) continue;
		const background = backgroundFor(element);
		const composited = foreground.a < 1 ? blend(foreground, background) : foreground;
		const ratio = contrast(composited, background);
		const size = parseFloat(style.fontSize);
		const weight = Number(style.fontWeight) || 400;
		const large = size >= 24 || (size >= 18.66 && weight >= 700);
		const minimum = large ? 3 : 4.5;
		if (ratio + 0.01 < minimum) {
			const key = `${style.color}|${style.backgroundColor}|${style.fontSize}|${text.slice(0, 24)}`;
			if (!seen.has(key)) {
				seen.add(key);
				issues.push(`Low contrast ${ratio.toFixed(2)}:1 (needs ${minimum}:1) for "${text.slice(0, 48)}"`);
			}
		}
	}
	return issues;
}

async function createFrontendServer() {
	const server = http.createServer(async (request, response) => {
		try {
			const pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
			const file = path.resolve(frontend, "." + pathname);
			if (!file.startsWith(frontend + path.sep)) throw new Error("Invalid path");
			const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json" };
			const body = await fs.readFile(file);
			response.writeHead(200, { "Content-Type": types[path.extname(file)] || "application/octet-stream" });
			response.end(body);
		} catch {
			response.writeHead(404);
			response.end("Not found");
		}
	});
	await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
	return { server, origin: `http://127.0.0.1:${server.address().port}` };
}

async function newContext(browser, { theme = "dark", reducedMotion = "no-preference" } = {}) {
	const context = await browser.newContext({ reducedMotion });
	await context.route("**/*", route => {
		const url = route.request().url();
		if (url.startsWith("http://127.0.0.1:") || url.startsWith("http://localhost:")) return route.continue();
		return route.abort();
	});
	if (theme !== "dark") await context.addInitScript(value => localStorage.setItem("theme", value), theme);
	return context;
}

test("public pages and every workspace view meet responsive, semantic and contrast checks", {
	skip: skipBrowser, timeout: 120000
}, async () => {
	const { server, origin } = await createFrontendServer();
	let browser;
	try {
		browser = await require(browserModule).chromium.launch({ executablePath: browserExecutable, headless: true });
		for (const theme of ["dark", "light"]) {
			// Audit stable final colors without sampling mid-transition frames.
			const context = await newContext(browser, { theme, reducedMotion: "reduce" });
			const page = await context.newPage();
			page.setDefaultTimeout(8000);
			for (const [file, heading] of publicPages) {
				await page.setViewportSize({ width: 1440, height: 900 });
				await page.goto(`${origin}/${file}`);
				await page.getByRole("heading", { level: 1, name: heading }).waitFor();
				for (const width of widths) {
					await page.setViewportSize({ width, height: 900 });
					const issues = await page.evaluate(auditPage);
					assert.deepEqual(issues, [], `${file} ${theme} ${width}px: ${issues.join("; ")}`);
				}
			}
			await page.setViewportSize({ width: 1440, height: 900 });
			await page.goto(`${origin}/dashboard.html?demo=1#overview`);
			await page.locator("#overview-content").waitFor({ state: "visible" });
			for (const width of widths) {
				await page.setViewportSize({ width, height: 900 });
				for (const [view, title] of workspaceViews) {
					await page.evaluate(hash => { location.hash = hash; }, view);
					await page.getByRole("heading", { level: 1, name: title, exact: true }).waitFor();
					if (view === "overview") await page.locator("#overview-content").waitFor({ state: "visible" });
					const issues = await page.evaluate(auditPage);
					assert.deepEqual(issues, [], `workspace#${view} ${theme} ${width}px: ${issues.join("; ")}`);
				}
			}
			await context.close();
		}
	} finally {
		if (browser) await browser.close();
		await new Promise(resolve => server.close(resolve));
	}
});

test("keyboard navigation, dialogs, focus return and chart alternatives work in the demo workspace", {
	skip: skipBrowser, timeout: 45000
}, async () => {
	const { server, origin } = await createFrontendServer();
	let browser;
	try {
		browser = await require(browserModule).chromium.launch({ executablePath: browserExecutable, headless: true });
		const context = await newContext(browser);
		const page = await context.newPage();
		page.setDefaultTimeout(8000);
		await page.setViewportSize({ width: 1280, height: 900 });
		// Load without a #hash so sequential focus starts at the top of the document.
		await page.goto(`${origin}/dashboard.html?demo=1`);
		await page.locator("#overview-content").waitFor({ state: "visible" });

		// Skip link is the first tab stop, displays a visible focus indicator and moves into main.
		await page.keyboard.press("Tab");
		const firstFocus = await page.evaluate(() => {
			const active = document.activeElement;
			const style = getComputedStyle(active);
			return { text: active?.textContent?.trim(), className: active?.className, hash: location.hash,
				outlineStyle: style.outlineStyle, outlineWidth: parseFloat(style.outlineWidth) };
		});
		assert.match(firstFocus.text, /Skip to content/);
		assert.equal(firstFocus.className, "skip");
		assert.notEqual(firstFocus.outlineStyle, "none");
		assert.ok(firstFocus.outlineWidth >= 2, "Skip link focus ring should be at least 2px");
		await page.keyboard.press("Enter");
		assert.equal(await page.evaluate(() => location.hash), "#main");
		await page.keyboard.press("Tab");
		const afterSkip = await page.evaluate(() => !document.activeElement.closest(".rail"));
		assert.equal(afterSkip, true, "Tab after skipping should enter main content, not the rail");

		// Rail navigation exposes the current view and keyboard activation changes content.
		await page.getByRole("link", { name: "Practice", exact: true }).focus();
		await page.keyboard.press("Enter");
		await page.getByRole("heading", { level: 1, name: "Practice", exact: true }).waitFor();
		assert.equal(await page.getByRole("link", { name: "Practice", exact: true }).getAttribute("aria-current"), "page");
		assert.equal(await page.getByRole("heading", { level: 1 }).count(), 1);

		// Screen-reader equivalent values for the activity chart.
		await page.evaluate(() => { location.hash = "overview"; });
		await page.locator("#overview-content").waitFor({ state: "visible" });
		const chart = page.getByRole("list", { name: "Daily solved problems" });
		assert.equal(await chart.getByRole("listitem").count(), 7);
		assert.match(await chart.getByRole("listitem").first().textContent(), /solved/);
		assert.match(await page.locator("#chart-footer").textContent(), /solved in the last 7 days/);
		assert.equal(await page.locator("#chart").getAttribute("aria-label"), "Daily solved problems");

		// Command palette opens by shortcut, traps focus and returns focus to its trigger on Escape.
		await page.locator("#command-open").focus();
		await page.keyboard.press("Control+k");
		const commandDialog = page.getByRole("dialog", { name: "Search workspace" });
		await commandDialog.waitFor({ state: "visible" });
		assert.equal(await page.evaluate(() => document.activeElement.id), "command-search");
		for (let index = 0; index < 8; index++) {
			await page.keyboard.press("Tab");
			assert.equal(await page.evaluate(() => Boolean(document.activeElement?.closest("dialog[open]"))), true, "Focus must stay inside the command dialog");
		}
		await page.keyboard.press("Escape");
		await commandDialog.waitFor({ state: "hidden" });
		assert.equal(await page.evaluate(() => document.activeElement.id), "command-open");
		// Opening from the button and cancelling returns focus to the same button.
		await page.locator("#command-open").click();
		await commandDialog.waitFor({ state: "visible" });
		await page.getByRole("button", { name: "Close search" }).click();
		await commandDialog.waitFor({ state: "hidden" });
		assert.equal(await page.evaluate(() => document.activeElement.id), "command-open");

		// Editor dialog is labelled, starts on its first field, traps focus and restores it.
		const addProblem = page.getByRole("button", { name: "Log problem" });
		await addProblem.focus();
		await page.keyboard.press("Enter");
		const editor = page.getByRole("dialog", { name: "Log a problem" });
		await editor.waitFor({ state: "visible" });
		const startingField = await page.evaluate(() => document.activeElement?.getAttribute("name"));
		assert.equal(startingField, "problem");
		for (let index = 0; index < 12; index++) {
			await page.keyboard.press("Tab");
			assert.equal(await page.evaluate(() => Boolean(document.activeElement?.closest("dialog[open]"))), true, "Focus must stay inside the editor dialog");
		}
		await page.keyboard.press("Escape");
		await editor.waitFor({ state: "hidden" });
		assert.equal(await page.evaluate(() => document.activeElement?.textContent?.includes("Log problem")), true, "Escape should return focus to the opener");
		await addProblem.click();
		await editor.waitFor({ state: "visible" });
		await page.getByRole("button", { name: "Cancel" }).click();
		await editor.waitFor({ state: "hidden" });
		assert.equal(await page.evaluate(() => document.activeElement?.textContent?.includes("Log problem")), true, "Cancel should return focus to the opener");

		// Saving by keyboard announces success and returns focus to a sensible control.
		await addProblem.click();
		await editor.waitFor({ state: "visible" });
		await editor.getByLabel("Problem name").fill("Accessible keyboard problem");
		await editor.getByLabel("Platform").fill("Manual");
		await editor.getByRole("button", { name: "Save entry" }).press("Enter");
		await page.locator("#announcement").filter({ hasText: "Entry saved." }).waitFor({ state: "visible" });
		assert.equal(await editor.isVisible(), false);
		assert.equal(await page.evaluate(() => Boolean(document.activeElement?.isConnected)), true);

		// Stage filters expose pressed state for keyboard users.
		await page.evaluate(() => { location.hash = "applications"; });
		await page.getByRole("heading", { level: 1, name: "Applications", exact: true }).waitFor();
		const boardButton = page.getByRole("button", { name: "Board", exact: true });
		await boardButton.focus();
		await page.keyboard.press("Enter");
		assert.equal(await boardButton.getAttribute("aria-pressed"), "true");
		assert.equal(await page.getByRole("button", { name: "List", exact: true }).getAttribute("aria-pressed"), "false");
		await context.close();
	} finally {
		if (browser) await browser.close();
		await new Promise(resolve => server.close(resolve));
	}
});

test("reduced motion disables entrance and view animations", {
	skip: skipBrowser, timeout: 30000
}, async () => {
	const { server, origin } = await createFrontendServer();
	let browser;
	try {
		browser = await require(browserModule).chromium.launch({ executablePath: browserExecutable, headless: true });
		const check = async reducedMotion => {
			const context = await newContext(browser, { reducedMotion });
			const page = await context.newPage();
			await page.goto(`${origin}/index.html`);
			await page.getByRole("heading", { level: 1 }).waitFor();
			const landingAnimation = await page.evaluate(() => getComputedStyle(document.querySelector(".opening h1")).animationName);
			await page.goto(`${origin}/dashboard.html?demo=1#overview`);
			await page.locator("#overview-content").waitFor({ state: "visible" });
			await page.evaluate(() => { location.hash = "practice"; });
			await page.getByRole("heading", { level: 1, name: "Practice", exact: true }).waitFor();
			const workspace = await page.evaluate(() => ({
				runningAnimations: document.getAnimations().filter(animation => animation.playState === "running").length,
				barAnimation: getComputedStyle(document.querySelector(".chart-bar") ?? document.body).animationName
			}));
			await context.close();
			return { landingAnimation, ...workspace };
		};
		const reduced = await check("reduce");
		assert.equal(reduced.landingAnimation, "none");
		assert.equal(reduced.runningAnimations, 0);
		const normal = await check("no-preference");
		assert.notEqual(normal.landingAnimation, "none");
	} finally {
		if (browser) await browser.close();
		await new Promise(resolve => server.close(resolve));
	}
});

test("signed-in account page passes accessibility and dialog focus checks when a test server is configured", {
	skip: !skipBrowser && !liveOrigin ? "Set DEVTRACK_TEST_URL for signed-in account accessibility checks" : skipBrowser,
	timeout: 45000
}, async () => {
	const identity = { email: randomUUID() + "@example.test", password: "DevTrackTest42!" };
	const api = async (route, { method = "GET", body, token } = {}) => {
		const headers = {};
		if (body !== undefined) headers["Content-Type"] = "application/json";
		if (token) headers.Authorization = "Bearer " + token;
		const response = await fetch(liveOrigin + route, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
		const result = await response.json().catch(() => null);
		return { status: response.status, result };
	};
	assert.equal((await api("/register", { method: "POST", body: { ...identity, name: "Accessibility Tester" } })).status, 201);
	const login = await api("/login", { method: "POST", body: identity });
	assert.equal(login.status, 200);
	let browser;
	try {
		browser = await require(browserModule).chromium.launch({ executablePath: browserExecutable, headless: true });
		for (const theme of ["dark", "light"]) {
			const context = await browser.newContext({ reducedMotion: "reduce" });
			await context.addInitScript(({ token, theme }) => {
				localStorage.setItem("token", token);
				localStorage.setItem("theme", theme);
			}, { token: login.result.token, theme });
			const page = await context.newPage();
			page.setDefaultTimeout(8000);
			await page.goto(liveOrigin + "/account.html");
			await page.getByText(identity.email).waitFor();
			for (const width of [320, 390, 768, 1440]) {
				await page.setViewportSize({ width, height: 900 });
				const issues = await page.evaluate(auditPage);
				assert.deepEqual(issues, [], `account.html ${theme} ${width}px: ${issues.join("; ")}`);
			}
			// Delete confirmation dialog is labelled, traps focus and returns it to the trigger.
			await page.setViewportSize({ width: 1280, height: 900 });
			await page.getByLabel("Confirm your password").fill(identity.password);
			const trigger = page.getByRole("button", { name: "Delete account permanently" });
			await trigger.focus();
			await page.keyboard.press("Enter");
			const dialog = page.getByRole("dialog", { name: "Delete this account?" });
			await dialog.waitFor({ state: "visible" });
			for (let index = 0; index < 5; index++) {
				await page.keyboard.press("Tab");
				assert.equal(await page.evaluate(() => Boolean(document.activeElement?.closest("dialog[open]"))), true);
			}
			const dialogIssues = await page.evaluate(auditPage);
			assert.deepEqual(dialogIssues, [], `account delete dialog ${theme}: ${dialogIssues.join("; ")}`);
			await page.keyboard.press("Escape");
			await dialog.waitFor({ state: "hidden" });
			assert.equal(await page.evaluate(() => document.activeElement?.id), "delete-account-button");
			await context.close();
		}
	} finally {
		if (browser) await browser.close();
	}
});
