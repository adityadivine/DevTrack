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

test("the import view previews and restores a workspace JSON export with validation and deduplication", {
	skip, timeout: 60000
}, async () => {
	const token = await signIn();
	const existing = await api("/dsa", { method: "POST", token,
		body: { problem: "Existing Problem", platform: "LeetCode", difficulty: "Easy", state: "Solved", notes: "Keep this note" } });
	assert.equal(existing.status, 201);
	const keepId = existing.result._id;
	const payload = {
		format: "devtrack-account-export", version: 1, exportedAt: "2030-01-05T10:00:00.000Z",
		account: { email: "ignored@example.test" },
		records: {
			practice: [
				{ _id: "old-graph", problem: "Imported Graph", platform: "LeetCode", difficulty: "Medium", state: "Solved",
					tags: ["graphs", "BFS"], notes: "Use a queue.", url: "https://example.test/graph",
					solvedAt: "2030-01-02T10:00:00.000Z", userId: "someone-else" },
				{ _id: "old-existing", problem: " existing   problem ", platform: "LEETCODE", difficulty: "Hard", state: "Attempted" },
				{ _id: "old-broken", problem: "Broken Date", platform: "LeetCode", difficulty: "Easy", state: "Solved", reviewOn: "2030-02-30" }
			],
			applications: [{
				_id: "old-app", company: "Acme", role: "Engineer", status: "Applied", notes: "Round one booked",
				rounds: [{ title: "Screen", problemIds: ["old-graph", keepId, "missing"] }]
			}],
			sheets: [{ _id: "old-sheet", title: "Imported sheet", problemIds: ["old-graph", keepId] }]
		}
	};
	const text = JSON.stringify(payload);
	let browser;
	try {
		browser = await require(browserModule).chromium.launch({ executablePath: browserExecutable, headless: true });
		const context = await browser.newContext();
		await context.addInitScript(token => localStorage.setItem("token", token), token);
		const page = await context.newPage();
		page.setDefaultTimeout(10000);
		await page.goto(origin + "/dashboard.html#import");
		await page.getByRole("heading", { name: "Restore workspace JSON" }).waitFor();
		await page.locator('input[type="file"][accept*=".json"]').setInputFiles({
			name: "workspace.json", mimeType: "application/json", buffer: Buffer.from(text)
		});
		await page.waitForFunction(value => [...document.querySelectorAll("textarea")].some(node => node.value === value), text);
		await page.getByRole("button", { name: "Review JSON file" }).click();
		await page.getByRole("heading", { name: "Import preview" }).waitFor();
		await page.getByText("1 ready · 1 duplicate · 1 rejected").waitFor();
		await page.getByText("problem 3 · Broken Date").waitFor();
		assert.equal(await page.getByRole("button", { name: "Import 3 records" }).isEnabled(), true);
		await page.getByRole("button", { name: "Import 3 records" }).click();
		await page.getByText("Import finished with 3 records. Review the rejected entries below.").waitFor();
		await page.getByRole("heading", { name: "Import result" }).waitFor();
		await page.getByText("1 problem imported").waitFor();
		await page.getByText("problem 3 · Broken Date").waitFor();
		await page.getByRole("link", { name: "Practice" }).click();
		await page.getByText("2 of 2 entries").waitFor();
		await page.getByText("Imported Graph").first().waitFor();
		await page.getByRole("link", { name: "Applications" }).click();
		await page.getByText("Acme").first().waitFor();
		await page.getByRole("link", { name: "Study sheets" }).click();
		await page.getByText("Imported sheet").first().waitFor();

		const [practice, applications, sheets] = await Promise.all([
			api("/dsa", { token }), api("/applications", { token }), api("/sheets", { token })
		]);
		assert.equal(practice.result.length, 2);
		const original = practice.result.find(item => item._id === keepId);
		assert.equal(original.notes, "Keep this note");
		const imported = practice.result.find(item => item.problem === "Imported Graph");
		assert.ok(imported);
		assert.equal(imported.userId, original.userId);
		assert.equal(imported.reviews?.length ?? 0, 0);
		assert.equal(applications.result.length, 1);
		assert.deepEqual(applications.result[0].rounds[0].problemIds, [imported._id, keepId]);
		assert.equal(sheets.result.length, 1);
		assert.deepEqual(sheets.result[0].problemIds, [imported._id, keepId]);
	} finally { if (browser) await browser.close(); }
});

test("the demo workspace restores JSON into the labeled browser store and reports rejected rows", {
	skip, timeout: 60000
}, async () => {
	const payload = {
		format: "devtrack-workspace", version: 1,
		records: {
			practice: [
				{ _id: "demo-import-1", problem: "Flow Import", platform: "Manual", difficulty: "Easy", state: "Solved", tags: [" import "] },
				{ _id: "demo-import-2", problem: "Bad Link", platform: "Manual", difficulty: "Easy", state: "Solved", url: "javascript:alert(1)" }
			],
			applications: [], sheets: []
		}
	};
	let browser;
	try {
		browser = await require(browserModule).chromium.launch({ executablePath: browserExecutable, headless: true });
		const context = await browser.newContext();
		const page = await context.newPage();
		page.setDefaultTimeout(10000);
		await page.goto(origin + "/dashboard.html?demo=1#import");
		await page.getByRole("heading", { name: "Restore workspace JSON" }).waitFor();
		await page.getByLabel("Or paste workspace JSON").fill(JSON.stringify(payload));
		await page.getByRole("button", { name: "Review JSON file" }).click();
		await page.getByText("1 ready · 0 duplicate · 1 rejected").waitFor();
		await page.getByRole("button", { name: "Import 1 record" }).click();
		await page.getByText("Import finished with 1 record. Review the rejected entries below.").waitFor();
		await page.getByText("1 problem imported").waitFor();
		await page.getByRole("link", { name: "Practice" }).click();
		await page.getByText("Flow Import").first().waitFor();
		await page.reload();
		await page.getByText("Flow Import").first().waitFor();
		const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("devtrack.workspace.demo.v1") ?? "null"));
		assert.ok(stored);
		assert.equal(stored.practice.filter(item => item.problem === "Flow Import").length, 1);
		assert.equal(stored.practice.some(item => item.problem === "Bad Link"), false);
	} finally { if (browser) await browser.close(); }
});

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
