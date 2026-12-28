const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");

const browserModule = process.env.BLINK_BROWSER_MODULE;
const browserExecutable = process.env.BLINK_BROWSER_EXECUTABLE;
const origin = process.env.DEVTRACK_TEST_URL;
const skip = !browserModule || !browserExecutable || !origin
	? "Set browser paths and DEVTRACK_TEST_URL for the isolated integration check" : false;

async function api(route, { method = "GET", body, token } = {}) {
	const headers = {};
	if (body !== undefined) headers["Content-Type"] = "application/json";
	if (token) headers.Authorization = "Bearer " + token;
	const response = await fetch(origin + route, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
	const result = await response.json().catch(() => null);
	return { status: response.status, result };
}

async function signIn() {
	const identity = { email: randomUUID() + "@example.test", password: "DevTrackTest42!" };
	assert.equal((await api("/register", { method: "POST", body: { ...identity, name: "Pagination Browser" } })).status, 201);
	const login = await api("/login", { method: "POST", body: identity });
	assert.equal(login.status, 200);
	return login.result.token;
}

test("the dashboard loads all records through cursor-paginated versioned endpoints", {
	skip, timeout: 60000
}, async () => {
	const token = await signIn();
	const created = await Promise.all([
		...Array.from({ length: 101 }, (_, index) => api("/dsa", { method: "POST", token,
			body: { problem: "Paged problem " + String(index).padStart(3, "0"), platform: "Manual", difficulty: "Easy" } })),
		...Array.from({ length: 3 }, (_, index) => api("/applications", { method: "POST", token,
			body: { company: "Paged company " + index, role: "Engineer", status: "Saved" } })),
		...Array.from({ length: 2 }, (_, index) => api("/sheets", { method: "POST", token,
			body: { title: "Paged sheet " + index, problemIds: [] } }))
	]);
	assert.ok(created.every(response => response.status === 201));
	let browser;
	try {
		browser = await require(browserModule).chromium.launch({ executablePath: browserExecutable, headless: true });
		const context = await browser.newContext();
		await context.addInitScript(token => localStorage.setItem("token", token), token);
		const page = await context.newPage();
		page.setDefaultTimeout(10000);
		const requests = [];
		page.on("request", request => {
			if (request.method() !== "GET") return;
			const url = new URL(request.url());
			requests.push(url.pathname + url.search);
		});
		await page.goto(origin + "/dashboard.html#practice");
		await page.getByText("101 of 101 entries").waitFor();
		assert.equal(await page.locator("#record-list .record-row").count(), 101);
		const practicePages = requests.filter(entry => entry.startsWith("/api/v1/practice?"));
		assert.equal(practicePages.length, 2);
		assert.equal(practicePages[0], "/api/v1/practice?limit=100");
		assert.match(practicePages[1], /^\/api\/v1\/practice\?limit=100&cursor=[a-f\d]{24}$/);
		assert.equal(requests.some(entry => entry.startsWith("/api/v1/applications?limit=100")), true);
		assert.equal(requests.some(entry => entry.startsWith("/api/v1/sheets?limit=100")), true);
		for (const legacy of ["/dsa", "/applications", "/sheets"]) {
			assert.equal(requests.some(entry => entry === legacy || entry.startsWith(legacy + "?")), false,
				"dashboard must not load the legacy full list at " + legacy);
		}
		await page.getByRole("link", { name: "Applications" }).click();
		await page.getByText("3 of 3 entries").waitFor();
		await page.getByRole("link", { name: "Study sheets" }).click();
		await page.getByText("Paged sheet 1").waitFor();
	} finally { if (browser) await browser.close(); }
});

test("the dashboard rejects a malformed cursor page and keeps retry available", {
	skip, timeout: 30000
}, async () => {
	const token = await signIn();
	let browser;
	try {
		browser = await require(browserModule).chromium.launch({ executablePath: browserExecutable, headless: true });
		const context = await browser.newContext();
		await context.addInitScript(token => localStorage.setItem("token", token), token);
		const page = await context.newPage();
		page.setDefaultTimeout(8000);
		await page.route("**/api/v1/sheets?*", route => route.fulfill({
			status: 200, contentType: "application/json", body: JSON.stringify({ items: "not-an-array", nextCursor: null })
		}));
		await page.goto(origin + "/dashboard.html");
		await page.getByText("Could not load the workspace. DevTrack returned an invalid page.").waitFor();
		assert.equal(await page.getByRole("button", { name: "Reload entries" }).isEnabled(), true);
	} finally { if (browser) await browser.close(); }
});
