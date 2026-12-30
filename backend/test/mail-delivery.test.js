const { randomUUID } = require("node:crypto");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const http = require("node:http");
const net = require("node:net");
const path = require("node:path");
const { createMailer } = require("../mailer");
const { disposableDatabaseUri, dropDatabase } = require("./test-database");

const mongoUri = process.env.MONGODB_URI;
const databaseUri = disposableDatabaseUri(mongoUri, "mail_delivery");
const apiKey = "re_test_synthetic_key";
const from = "DevTrack <no-reply@example.test>";
const appOrigin = "https://app.example.test";

async function unusedPort() {
	const listener = net.createServer();
	await new Promise(resolve => listener.listen(0, "127.0.0.1", resolve));
	const port = listener.address().port;
	await new Promise(resolve => listener.close(resolve));
	return port;
}

function tokenFromMail(mail, pathname) {
	const link = mail.text.split(/\s+/).find(part => part.includes(pathname));
	assert.ok(link, "mail should contain " + pathname + ": " + mail.text);
	const url = new URL(link);
	assert.equal(url.origin, appOrigin);
	assert.equal(url.pathname, pathname);
	return url.searchParams.get("token");
}

test("mailer stays disabled without configuration and validates feature flags", async () => {
	const disabled = createMailer({ env: { NODE_ENV: "production" } });
	assert.equal(disabled.provider, "disabled");
	assert.equal(disabled.enabled, false);
	assert.deepEqual(await disabled.send({ to: "a@example.test", subject: "s", text: "t" }), { delivered: false, provider: "disabled" });
	const partial = createMailer({ env: { NODE_ENV: "production", MAIL_ENDPOINT: "https://mail.example.test/send", MAIL_FROM: from } });
	assert.equal(partial.provider, "disabled");
	const httpConfigured = createMailer({ env: { NODE_ENV: "production", MAIL_ENDPOINT: "https://mail.example.test/send", MAIL_FROM: from, MAIL_API_KEY: apiKey } });
	assert.equal(httpConfigured.provider, "http");
	assert.equal(httpConfigured.enabled, true);
});

test("verification and recovery emails are delivered through the HTTP endpoint and tokens work end-to-end", {
	skip: mongoUri ? false : "Set MONGODB_URI for a disposable MongoDB database",
	timeout: 60000
}, async () => {
	const requests = [];
	let failNext = false;
	const mailServer = http.createServer(async (request, response) => {
		const chunks = [];
		for await (const chunk of request) chunks.push(chunk);
		const text = Buffer.concat(chunks).toString("utf8");
		const entry = {
			method: request.method,
			url: request.url,
			authorization: request.headers.authorization,
			contentType: request.headers["content-type"],
			body: text ? JSON.parse(text) : null
		};
		requests.push(entry);
		if (failNext) {
			failNext = false;
			response.writeHead(503, { "Content-Type": "application/json" });
			response.end(JSON.stringify({ error: "temporary outage" }));
			return;
		}
		response.writeHead(200, { "Content-Type": "application/json" });
		response.end(JSON.stringify({ id: "mail-" + requests.length }));
	});
	await new Promise(resolve => mailServer.listen(0, "127.0.0.1", resolve));
	const mailEndpoint = `http://127.0.0.1:${mailServer.address().port}/emails`;
	const port = await unusedPort();
	const origin = `http://127.0.0.1:${port}`;
	const child = spawn(process.execPath, ["server.js"], {
		cwd: path.resolve(__dirname, ".."),
		env: {
			...process.env,
			NODE_ENV: "development",
			PORT: String(port),
			MONGODB_URI: databaseUri,
			JWT_SECRET: "test-secret-only-for-disposable-mail",
			APP_ORIGIN: appOrigin,
			MAIL_ENDPOINT: mailEndpoint,
			MAIL_API_KEY: apiKey,
			MAIL_FROM: from,
			DEVTRACK_TEST_RATE_LIMITS: "1",
			DEVTRACK_AUTH_TOKEN_RESPONSE: "0",
			DEVTRACK_DEV_MAIL: "0"
		},
		stdio: "ignore"
	});
	let exited = false;
	const exit = new Promise(resolve => child.once("exit", () => { exited = true; resolve(); }));
	async function request(pathname, { method = "GET", token, body } = {}) {
		const headers = {};
		if (token) headers.Authorization = "Bearer " + token;
		if (body !== undefined) headers["Content-Type"] = "application/json";
		const response = await fetch(origin + pathname, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
		let result = null;
		try { result = await response.json(); } catch { /* Empty response. */ }
		return { status: response.status, result };
	}
	try {
		let ready = false;
		for (let attempt = 0; attempt < 100 && !ready; attempt++) {
			if (exited) throw new Error("Server exited before becoming ready");
			try { ready = (await fetch(origin + "/api/ready")).ok; } catch { /* Not listening yet. */ }
			if (!ready) await new Promise(resolve => setTimeout(resolve, 100));
		}
		assert.equal(ready, true);
		const config = await request("/api/config");
		assert.equal(config.result.features.mailDelivery, true);
		assert.equal(config.result.features.mailProvider, "http");
		assert.equal(config.result.features.devAuthTokens, false);

		const identity = { email: `mail-${randomUUID()}@example.test`, password: "DevTrackTest42!" };
		const registration = await request("/register", { method: "POST", body: { ...identity, name: "Mail Tester" } });
		assert.equal(registration.status, 201, JSON.stringify(registration.result));
		assert.equal(registration.result.verificationSent, true);
		assert.equal(registration.result.devVerifyToken, undefined);
		assert.equal(requests.length, 1);
		assert.equal(requests[0].method, "POST");
		assert.equal(requests[0].url, "/emails");
		assert.equal(requests[0].authorization, "Bearer " + apiKey);
		assert.match(requests[0].contentType, /^application\/json/);
		assert.equal(requests[0].body.from, from);
		assert.deepEqual(requests[0].body.to, [identity.email]);
		assert.match(requests[0].body.subject, /Verify/);
		const verifyToken = tokenFromMail(requests[0].body, "/verify.html");
		assert.ok(verifyToken);
		assert.equal((await request("/api/v1/auth/verify/confirm", { method: "POST", body: { token: verifyToken } })).status, 200);
		assert.equal((await request("/api/v1/auth/verify/confirm", { method: "POST", body: { token: verifyToken } })).status, 400);
		const login = await request("/login", { method: "POST", body: identity });
		assert.equal(login.status, 200);
		const account = await request("/api/account", { token: login.result.token });
		assert.equal(account.result.emailVerified, true);

		const unknown = await request("/api/v1/auth/recovery/request", { method: "POST", body: { email: `missing-${randomUUID()}@example.test` } });
		assert.equal(unknown.status, 200);
		assert.match(unknown.result.message, /If an account/);
		assert.equal(requests.length, 1);

		const recovery = await request("/api/v1/auth/recovery/request", { method: "POST", body: { email: identity.email } });
		assert.equal(recovery.status, 200);
		assert.equal(recovery.result.recoverySent, true);
		assert.equal(requests.length, 2);
		assert.match(requests[1].body.subject, /Reset/);
		const resetToken = tokenFromMail(requests[1].body, "/recovery.html");
		assert.equal((await request("/api/v1/auth/recovery/confirm", { method: "POST", body: { token: resetToken, password: "NewPassword42!" } })).status, 200);
		assert.equal((await request("/api/v1/auth/recovery/confirm", { method: "POST", body: { token: resetToken, password: "AnotherPassword42!" } })).status, 400);
		assert.equal((await request("/login", { method: "POST", body: identity })).status, 401);
		const nextLogin = await request("/login", { method: "POST", body: { email: identity.email, password: "NewPassword42!" } });
		assert.equal(nextLogin.status, 200);

		// A provider outage is reported without blocking registration.
		failNext = true;
		const outageIdentity = { email: `outage-${randomUUID()}@example.test`, password: "DevTrackTest42!" };
		const outage = await request("/register", { method: "POST", body: { ...outageIdentity, name: "Outage Tester" } });
		assert.equal(outage.status, 201, JSON.stringify(outage.result));
		assert.equal(outage.result.verificationSent, false);
		assert.equal(requests.length, 3);
	} finally {
		if (!exited) {
			child.kill("SIGTERM");
			await Promise.race([exit, new Promise(resolve => setTimeout(resolve, 3000))]);
			if (!exited) child.kill("SIGKILL");
		}
		await new Promise(resolve => mailServer.close(resolve));
		await dropDatabase(databaseUri);
	}
});
