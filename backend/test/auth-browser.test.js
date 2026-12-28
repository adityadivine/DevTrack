const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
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

test("cookie sign-in, CSRF-authenticated writes, sign-out and password recovery work in the browser", {
	skip, timeout: 45000
}, async () => {
	const identity = { email: randomUUID() + "@example.test", password: "DevTrackTest42!" };
	assert.equal((await api("/register", { method: "POST", body: { ...identity, name: "Cookie Browser" } })).status, 201);
	let browser;
	try {
		browser = await require(browserModule).chromium.launch({ executablePath: browserExecutable, headless: true });
		const context = await browser.newContext();
		const page = await context.newPage();
		page.setDefaultTimeout(8000);
		await page.goto(origin + "/login.html");
		await page.getByLabel("Email").fill(identity.email);
		await page.getByLabel("Password", { exact: true }).fill(identity.password);
		await page.getByRole("button", { name: "Sign in", exact: true }).click();
		await page.waitForURL("**/dashboard.html");
		await page.getByRole("heading", { name: "Overview", exact: true }).waitFor();
		assert.equal(await page.evaluate(() => localStorage.getItem("token")), null);
		const cookies = await context.cookies(origin);
		assert.equal(cookies.find(cookie => cookie.name === "devtrack_session")?.httpOnly, true);
		assert.equal(cookies.find(cookie => cookie.name === "devtrack_csrf")?.httpOnly, false);

		const created = await page.evaluate(async () => {
			await devtrackRequest("/dsa", { method: "POST", authenticated: true,
				body: { problem: "Cookie flow problem", platform: "Manual", difficulty: "Easy" } });
			return devtrackRequest("/dsa", { authenticated: true });
		});
		assert.deepEqual(created.map(item => item.problem), ["Cookie flow problem"]);

		await page.goto(origin + "/dashboard.html#practice");
		await page.reload();
		await page.getByText("Cookie flow problem").waitFor();
		const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export workspace" }).click()]);
		const exported = JSON.parse(await fs.readFile(await download.path(), "utf8"));
		assert.equal(exported.demo, false);
		assert.equal(exported.account.email, identity.email);
		assert.deepEqual(exported.records.practice.map(item => item.problem), ["Cookie flow problem"]);
		assert.equal(JSON.stringify(exported).includes(identity.password), false);

		await page.getByRole("link", { name: "Sign out" }).click();
		await page.waitForURL("**/login.html");
		assert.equal(await page.evaluate(() => fetch("/api/account", { credentials: "same-origin" }).then(response => response.status)), 401);

		const recovery = await api("/api/v1/auth/recovery/request", { method: "POST", body: { email: identity.email } });
		assert.equal(recovery.status, 200);
		if (recovery.result.devResetToken) {
			await page.goto(origin + "/recovery.html?token=" + encodeURIComponent(recovery.result.devResetToken));
			await page.getByLabel("New password", { exact: true }).fill("NewPassword42!");
			await page.getByLabel("Confirm new password").fill("NewPassword42!");
			await page.getByRole("button", { name: "Set new password" }).click();
			await page.getByText("Password updated. Sign in with your new password.").waitFor();
			await page.goto(origin + "/login.html");
			await page.getByLabel("Email").fill(identity.email);
			await page.getByLabel("Password", { exact: true }).fill(identity.password);
			await page.getByRole("button", { name: "Sign in", exact: true }).click();
			await page.getByText("Invalid credentials").waitFor();
			await page.getByLabel("Password", { exact: true }).fill("NewPassword42!");
			await page.getByRole("button", { name: "Sign in", exact: true }).click();
			await page.waitForURL("**/dashboard.html");
			await page.getByRole("heading", { name: "Overview", exact: true }).waitFor();
		}
		// Public password pages stay usable at narrow and desktop widths.
		for (const width of [320, 390, 1440]) {
			await page.setViewportSize({ width, height: 900 });
			await page.goto(origin + "/recovery.html");
			assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true, "Recovery page overflow at " + width);
		}
	} finally { if (browser) await browser.close(); }
});

test("account page exports data, revokes sessions, and deletes an account after confirmation", {
	skip, timeout: 45000
}, async () => {
	const identity = { email: randomUUID() + "@example.test", password: "DevTrackTest42!" };
	assert.equal((await api("/register", { method: "POST", body: { ...identity, name: "Account Browser" } })).status, 201);
	const login = await api("/login", { method: "POST", body: identity });
	assert.equal(login.status, 200);
	await api("/dsa", { method: "POST", token: login.result.token, body: { problem: "Account export problem", platform: "Manual", difficulty: "Medium" } });
	let browser;
	try {
		browser = await require(browserModule).chromium.launch({ executablePath: browserExecutable, headless: true });
		const context = await browser.newContext();
		await context.addInitScript(token => localStorage.setItem("token", token), login.result.token);
		const page = await context.newPage();
		page.setDefaultTimeout(8000);
		await page.goto(origin + "/account.html");
		await page.getByText(identity.email).waitFor();
		assert.equal(await page.getByText("Verified", { exact: true }).count(), 0);
		await page.getByText("Not verified").waitFor();
		const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export workspace JSON" }).click()]);
		const exported = JSON.parse(await fs.readFile(await download.path(), "utf8"));
		assert.equal(exported.account.email, identity.email);
		assert.deepEqual(exported.records.practice.map(item => item.problem), ["Account export problem"]);
		for (const width of [320, 390, 768, 1440]) {
			await page.setViewportSize({ width, height: 900 });
			assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true, "Account page overflow at " + width);
		}
		await page.setViewportSize({ width: 1280, height: 900 });
		await page.getByLabel("Confirm your password").fill(identity.password);
		await page.getByRole("button", { name: "Delete account permanently" }).click();
		await page.getByRole("dialog").getByRole("button", { name: "Delete account" }).click();
		await page.waitForURL("**/index.html?deleted=1");
		assert.equal((await api("/login", { method: "POST", body: identity })).status, 401);
		assert.equal((await api("/api/account", { token: login.result.token })).status, 401);
	} finally { if (browser) await browser.close(); }
});
