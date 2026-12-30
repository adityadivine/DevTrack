const { randomUUID, generateKeyPairSync, createSign } = require("node:crypto");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const http = require("node:http");
const net = require("node:net");
const path = require("node:path");
const { disposableDatabaseUri, dropDatabase } = require("./test-database");

const mongoUri = process.env.MONGODB_URI;
const databaseUri = disposableDatabaseUri(mongoUri, "google_auth");
const password = "DevTrackTest42!";
const clientId = "devtrack-test-client.apps.googleusercontent.com";

async function unusedPort() {
	const listener = net.createServer();
	await new Promise(resolve => listener.listen(0, "127.0.0.1", resolve));
	const port = listener.address().port;
	await new Promise(resolve => listener.close(resolve));
	return port;
}

function base64url(value) {
	return Buffer.from(typeof value === "string" ? value : JSON.stringify(value)).toString("base64url");
}

function signedGoogleToken({ privateKey, sub, email, name = "Google Tester", emailVerified = true, audience = clientId, issuer = "https://accounts.google.com" }) {
	const now = Math.floor(Date.now() / 1000);
	const header = { alg: "RS256", typ: "JWT", kid: "devtrack-test-key" };
	const payload = {
		iss: issuer, aud: audience, sub, email, email_verified: emailVerified, name,
		iat: now, exp: now + 3600
	};
	const input = base64url(header) + "." + base64url(payload);
	const signature = createSign("RSA-SHA256").update(input).sign(privateKey).toString("base64url");
	return input + "." + signature;
}

test("Google sign-in and account linking verify real RS256 tokens through the configured certificate endpoint", {
	skip: mongoUri ? false : "Set MONGODB_URI for a disposable MongoDB database",
	timeout: 60000
}, async () => {
	const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
	const certificates = { "devtrack-test-key": publicKey.export({ type: "spki", format: "pem" }) };
	const certServer = http.createServer((req, res) => {
		if (req.url !== "/oauth2/v1/certs") { res.writeHead(404).end(); return; }
		res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "max-age=3600" });
		res.end(JSON.stringify(certificates));
	});
	await new Promise(resolve => certServer.listen(0, "127.0.0.1", resolve));
	const certsUrl = `http://127.0.0.1:${certServer.address().port}/oauth2/v1/certs`;
	const port = await unusedPort();
	const origin = `http://127.0.0.1:${port}`;
	const child = spawn(process.execPath, ["server.js"], {
		cwd: path.resolve(__dirname, ".."),
		env: {
			...process.env,
			NODE_ENV: "development",
			PORT: String(port),
			MONGODB_URI: databaseUri,
			JWT_SECRET: "test-secret-only-for-disposable-google-auth",
			GOOGLE_CLIENT_ID: clientId,
			GOOGLE_CERTS_URL: certsUrl,
			APP_ORIGIN: origin,
			DEVTRACK_TEST_RATE_LIMITS: "1",
			DEVTRACK_AUTH_TOKEN_RESPONSE: "0"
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
		return { status: response.status, result, response };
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
		assert.equal(config.result.googleClientId, clientId);

		const googleEmail = `google-${randomUUID()}@example.test`;
		const googleSub = "google-sub-" + randomUUID();
		const token = signedGoogleToken({ privateKey, sub: googleSub, email: googleEmail });

		const signIn = await request("/auth/google", { method: "POST", body: { token } });
		assert.equal(signIn.status, 200, JSON.stringify(signIn.result));
		const account = await request("/api/account", { token: signIn.result.token });
		assert.equal(account.status, 200);
		assert.equal(account.result.email, googleEmail);
		assert.equal(account.result.provider, "google");
		assert.equal(account.result.googleLinked, true);
		assert.equal(account.result.emailVerified, true);

		// Signing in again resolves the stable subject instead of creating a second account.
		const again = await request("/auth/google", { method: "POST", body: { token: signedGoogleToken({ privateKey, sub: googleSub, email: googleEmail }) } });
		assert.equal(again.status, 200);
		const repeatAccount = await request("/api/account", { token: again.result.token });
		assert.equal(repeatAccount.result.createdAt, account.result.createdAt);

		// Unverified email, wrong audience, wrong issuer and tampered tokens are rejected.
		for (const badToken of [
			signedGoogleToken({ privateKey, sub: googleSub, email: googleEmail, emailVerified: false }),
			signedGoogleToken({ privateKey, sub: googleSub, email: googleEmail, audience: "another-client" }),
			signedGoogleToken({ privateKey, sub: googleSub, email: googleEmail, issuer: "https://evil.example.test" }),
			token.slice(0, -4) + "AAAA"
		]) {
			const rejected = await request("/auth/google", { method: "POST", body: { token: badToken } });
			assert.equal(rejected.status, 401, JSON.stringify(rejected.result));
		}

		// A password account cannot be merged by email alone, but can link Google after verifying the same email.
		const identity = { email: `local-${randomUUID()}@example.test`, password };
		assert.equal((await request("/register", { method: "POST", body: { ...identity, name: "Local Tester" } })).status, 201);
		const login = await request("/login", { method: "POST", body: identity });
		assert.equal(login.status, 200);
		const localToken = login.result.token;
		const sameEmailGoogle = signedGoogleToken({ privateKey, sub: "link-sub-" + randomUUID(), email: identity.email });
		const mergeAttempt = await request("/auth/google", { method: "POST", body: { token: sameEmailGoogle } });
		assert.equal(mergeAttempt.status, 409);
		assert.equal(mergeAttempt.result.code, "GOOGLE_LINK_REQUIRED");

		const wrongEmailGoogle = signedGoogleToken({ privateKey, sub: "wrong-sub-" + randomUUID(), email: `other-${randomUUID()}@example.test` });
		const wrongLink = await request("/api/v1/auth/google/link", { method: "POST", token: localToken, body: { token: wrongEmailGoogle } });
		assert.equal(wrongLink.status, 409);
		const link = await request("/api/v1/auth/google/link", { method: "POST", token: localToken, body: { token: sameEmailGoogle } });
		assert.equal(link.status, 200, JSON.stringify(link.result));
		assert.equal(link.result.googleLinked, true);
		const linkedAccount = await request("/api/account", { token: localToken });
		assert.equal(linkedAccount.result.googleLinked, true);
		assert.equal(linkedAccount.result.provider, "local");
		// The linked Google subject is now owned by this account, so it cannot link to another.
		const otherIdentity = { email: `other-${randomUUID()}@example.test`, password };
		assert.equal((await request("/register", { method: "POST", body: { ...otherIdentity, name: "Other Tester" } })).status, 201);
		const otherLogin = await request("/login", { method: "POST", body: otherIdentity });
		const stolen = await request("/api/v1/auth/google/link", { method: "POST", token: otherLogin.result.token, body: { token: sameEmailGoogle } });
		assert.equal(stolen.status, 409);
		const unlink = await request("/api/v1/auth/google/link", { method: "DELETE", token: localToken });
		assert.equal(unlink.status, 200);
		assert.equal((await request("/api/account", { token: localToken })).result.googleLinked, false);
	} finally {
		if (!exited) {
			child.kill("SIGTERM");
			await Promise.race([exit, new Promise(resolve => setTimeout(resolve, 3000))]);
			if (!exited) child.kill("SIGKILL");
		}
		await new Promise(resolve => certServer.close(resolve));
		await dropDatabase(databaseUri);
	}
});
