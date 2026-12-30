const { test } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

const browserModule = process.env.BLINK_BROWSER_MODULE;
const browserExecutable = process.env.BLINK_BROWSER_EXECUTABLE;
const frontend = path.resolve(__dirname, "../../frontend");

test("Blink invalidates stale cross-tab results and saves demo retrospectives", {
	skip: !browserModule || !browserExecutable ? "Set BLINK_BROWSER_MODULE and BLINK_BROWSER_EXECUTABLE for browser checks" : false,
	timeout: 30000
}, async () => {
	const server = http.createServer(async (request, response) => {
		try {
			const name = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
			const file = path.resolve(frontend, "." + name);
			if (!file.startsWith(frontend + path.sep)) throw new Error("Invalid path");
			const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json" };
			const body = await fs.readFile(file);
			response.writeHead(200, { "Content-Type": types[path.extname(file)] || "application/octet-stream" });
			response.end(body);
		} catch { response.writeHead(404); response.end(); }
	});
	await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
	let browser;
	try {
		const { chromium } = require(browserModule);
		browser = await chromium.launch({ executablePath: browserExecutable, headless: true });
		const context = await browser.newContext();
		const first = await context.newPage();
		await first.setViewportSize({ width: 390, height: 844 });
		const url = `http://127.0.0.1:${server.address().port}/dashboard.html?demo=1#assistant`;
		await first.goto(url);
		await first.goto(url.replace("#assistant", "#applications"));
		await first.getByRole("button", { name: "Board", exact: true }).click();
		assert.equal(await first.getByRole("button", { name: "Board", exact: true }).getAttribute("aria-pressed"), "true");
		await first.getByRole("button", { name: "Edit Northstar Labs" }).click();
		await first.getByLabel("Stage", { exact: true }).selectOption("Offer");
		await first.getByRole("button", { name: "Save entry" }).click();
		await first.getByRole("heading", { name: "Offer · 2" }).waitFor();
		assert.equal(await first.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true);
		await first.goto(url.replace("#assistant", "#report"));
		await first.getByRole("heading", { name: "Review activity" }).waitFor();
		assert.equal(await first.getByText("Recorded ratings, not unique problems. Older history may be incomplete.").isVisible(), true);
		assert.equal(await first.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true);
		await first.goto(url);
		const [calendarDownload] = await Promise.all([first.waitForEvent("download"), first.getByRole("button", { name: "Export calendar" }).click()]);
		const calendarText = await fs.readFile(await calendarDownload.path(), "utf8");
		assert.match(calendarText, /BEGIN:VCALENDAR/);
		assert.match(calendarText, /UID:demo-/);
		assert.doesNotMatch(calendarText, /DTSTART:.*T/);
		const [download] = await Promise.all([first.waitForEvent("download"), first.getByRole("button", { name: "Export workspace" }).click()]);
		const exported = JSON.parse(await fs.readFile(await download.path(), "utf8"));
		assert.equal(exported.format, "devtrack-workspace");
		assert.equal(exported.demo, true);
		assert.ok(exported.records.practice.length && exported.records.applications.length && exported.records.sheets.length);
		assert.equal(Object.hasOwn(exported, "token"), false);
		await first.evaluate(async () => {
			await BlinkVectorStore.initialize("demo");
			await BlinkVectorStore.save("demo", [{ hash: "synthetic", vector: [1, 2] }]);
		});
		const second = await context.newPage();
		await second.goto(url);
		await second.evaluate(() => {
			const key = "devtrack.workspace.demo.v1", value = JSON.parse(localStorage.getItem(key));
			value.practice.pop();
			localStorage.setItem(key, JSON.stringify(value));
		});
		await first.getByText("This workspace changed in another tab. Reload before using Blink.").waitFor();
		const cached = await first.evaluate(async () => {
			await BlinkVectorStore.initialize("demo");
			return (await BlinkVectorStore.load("demo", ["synthetic"]))[0];
		});
		assert.equal(cached, null);
		await first.getByLabel("Question or topic").fill("queue");
		await first.getByRole("button", { name: "Find prep steps" }).click();
		assert.equal(await first.getByText("This workspace changed in another tab. Reload before using Blink.").isVisible(), true);
		await first.evaluate(() => {
			const key = "devtrack.workspace.demo.v1", value = JSON.parse(localStorage.getItem(key));
			value.applications[0].rounds = [{ _id: "past-round", title: "Past screen", date: "2020-01-01", notes: "Existing notes", tasks: [], problemIds: [] }];
			localStorage.setItem(key, JSON.stringify(value));
		});
		await first.reload();
		await first.getByRole("button", { name: "Review a past interview" }).click();
		await first.getByLabel("Questions asked").fill("queue traversal");
		await first.getByRole("button", { name: "Preview retrospective" }).click();
		await first.getByRole("button", { name: "Save retrospective and selected tasks" }).click();
		await first.getByText("Retrospective saved with 0 tasks.").waitFor();
		const notes = await first.evaluate(() => JSON.parse(localStorage.getItem("devtrack.workspace.demo.v1")).applications[0].rounds[0].notes);
		assert.match(notes, /Existing notes/);
		assert.match(notes, /Questions asked: queue traversal/);
		for (const width of [320, 390, 768, 1440]) {
			await first.setViewportSize({ width, height: 900 });
			assert.equal(await first.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true,
				"Retrospective should fit at " + width + "px");
		}
	} finally {
		if (browser) await browser.close();
		await new Promise(resolve => server.close(resolve));
	}
});

test("signed-in retrospective saves selected tasks and rejects stale records", {
	skip: !browserModule || !browserExecutable || !process.env.DEVTRACK_TEST_URL ? "Set browser paths and DEVTRACK_TEST_URL for the isolated integration check" : false,
	timeout: 30000
}, async () => {
	const origin = process.env.DEVTRACK_TEST_URL;
	const identity = { email: randomUUID() + "@example.test", password: "DevTrackTest42!" };
	async function api(route, method = "GET", body, token) {
		const response = await fetch(origin + route, { method, headers: { ...(body ? { "Content-Type": "application/json" } : {}),
			...(token ? { Authorization: "Bearer " + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
		const result = await response.json();
		assert.ok(response.ok, JSON.stringify(result));
		return result;
	}
	await api("/register", "POST", { ...identity, name: "Browser Test" });
	const { token } = await api("/login", "POST", identity);
	const other = { email: randomUUID() + "@example.test", password: "DevTrackTest42!" };
	await api("/register", "POST", { ...other, name: "Other Test" });
	const otherToken = (await api("/login", "POST", other)).token;
	await api("/dsa", "POST", { problem: "Private other account", platform: "Manual", difficulty: "Easy" }, otherToken);
	const practice = await api("/dsa", "POST", { problem: "Queue traversal", platform: "Manual", difficulty: "Easy", notes: "queue traversal", reviewOn: "2030-01-02" }, token);
	const application = await api("/applications", "POST", { company: "Example", role: "Engineer", status: "Interview" }, token);
	await api("/applications/" + application._id, "PUT", { rounds: [
		{ title: "Past screen", date: "2020-01-01", notes: "Existing notes", tasks: [], problemIds: [] }
	] }, token);
	let browser;
	try {
		browser = await require(browserModule).chromium.launch({ executablePath: browserExecutable, headless: true });
		const context = await browser.newContext();
		await context.addInitScript(value => localStorage.setItem("token", value), token);
		const page = await context.newPage();
		page.setDefaultTimeout(10000);
		await page.goto(origin + "/dashboard.html#assistant");
		const [calendarDownload] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export calendar" }).click()]);
		const calendarText = await fs.readFile(await calendarDownload.path(), "utf8");
		assert.ok(calendarText.includes("Review: Queue traversal"));
		assert.equal(calendarText.includes("Private other account"), false);
		const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export workspace" }).click()]);
		const exported = JSON.parse(await fs.readFile(await download.path(), "utf8"));
		assert.equal(exported.demo, false);
		assert.equal(exported.account.email, identity.email);
		assert.equal(Object.hasOwn(exported.account, "password"), false);
		assert.deepEqual(exported.records.practice.map(item => item.problem), ["Queue traversal"]);
		assert.equal(JSON.stringify(exported).includes(token), false);
		await page.goto(origin + "/dashboard.html#applications");
		await page.getByRole("button", { name: "Board", exact: true }).click();
		await page.getByRole("button", { name: "Edit Example" }).click();
		await page.getByLabel("Stage", { exact: true }).selectOption("Offer");
		await page.getByRole("button", { name: "Save entry" }).click();
		await page.getByRole("heading", { name: "Offer · 1" }).waitFor();
		const moved = (await api("/applications", "GET", undefined, token)).find(item => item._id === application._id);
		assert.equal(moved.status, "Offer");
		assert.ok(moved.timeline.some(event => event.text.includes("Offer")));
		await page.goto(origin + "/dashboard.html#assistant");
		await page.getByRole("button", { name: "Review a past interview" }).click();
		await page.getByLabel("Questions asked").fill("queue traversal");
		await page.getByRole("button", { name: "Preview retrospective" }).click();
		await page.getByLabel("Review Queue traversal").check();
		await page.getByRole("button", { name: "Save retrospective and selected tasks" }).click();
		await page.getByText("Retrospective saved with 1 task.").waitFor();
		const saved = (await api("/applications", "GET", undefined, token)).find(item => item._id === application._id);
		assert.match(saved.rounds[0].notes, /Questions asked: queue traversal/);
		assert.match(saved.rounds[0].notes, /Existing notes/);
		assert.equal(saved.rounds[0].tasks[0].text, "Review Queue traversal");
		await page.reload();
		await page.getByRole("button", { name: "Review a past interview" }).click();
		await page.getByLabel("Questions asked").fill("another question");
		await page.getByRole("button", { name: "Preview retrospective" }).click();
		await api("/applications/" + application._id, "PUT", { notes: "Changed in another client" }, token);
		await page.getByRole("button", { name: "Save retrospective and selected tasks" }).click();
		await page.getByText("This interview changed. Reload and review the retrospective again.").waitFor();
		await page.reload();
		await page.getByRole("button", { name: "Review a past interview" }).click();
		await page.getByLabel("Questions asked").fill("queue traversal");
		await page.getByRole("button", { name: "Preview retrospective" }).click();
		await page.getByLabel("Review Queue traversal").check();
		await api("/dsa/" + practice._id, "PUT", { problem: "Renamed traversal" }, token);
		await page.getByRole("button", { name: "Save retrospective and selected tasks" }).click();
		await page.getByText("A selected practice problem changed or is no longer available. Reload and review again.").waitFor();
		await page.goto(origin + "/dashboard.html#practice");
		await page.reload();
		await page.getByRole("button", { name: "Edit Renamed traversal" }).click();
		await page.getByLabel("Private notes").fill("Unsaved notes to preserve");
		await api("/dsa/" + practice._id, "PUT", { notes: "Updated in another client" }, token);
		await page.getByRole("button", { name: "Save entry" }).click();
		await page.getByText("This problem changed during editing. Refresh and try again.").waitFor();
		assert.equal(await page.getByLabel("Private notes").inputValue(), "Unsaved notes to preserve");
	} finally { if (browser) await browser.close(); }
});
