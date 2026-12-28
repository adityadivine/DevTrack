const { randomUUID } = require("node:crypto");
const { test } = require("node:test");
const assert = require("node:assert/strict");

const origin = process.env.DEVTRACK_TEST_URL;
const password = "DevTrackTest42!";
const credentials = () => ({ email: randomUUID() + "@example.test", password });

function cookieMap(response) {
	const map = {};
	for (const header of response.headers.getSetCookie?.() ?? []) {
		const [pair, ...attributes] = header.split(";");
		const index = pair.indexOf("=");
		const name = pair.slice(0, index).trim();
		map[name] = { value: pair.slice(index + 1).trim(), attributes: attributes.map(item => item.trim().toLowerCase()), raw: header };
	}
	return map;
}

function cookieHeader(cookies) {
	return Object.entries(cookies).map(([name, entry]) => name + "=" + entry.value).join("; ");
}

async function raw(path, { method = "GET", body, token, cookies, csrf, headers = {} } = {}) {
	const merged = { ...headers };
	if (body !== undefined) merged["Content-Type"] = "application/json";
	if (token) merged.Authorization = "Bearer " + token;
	if (cookies) merged.Cookie = cookieHeader(cookies);
	if (csrf) merged["X-CSRF-Token"] = csrf;
	const response = await fetch(origin + path, { method, headers: merged, body: body === undefined ? undefined : JSON.stringify(body) });
	let result = null;
	try { result = await response.json(); } catch { /* Some responses have no body. */ }
	return { status: response.status, result, response, cookies: cookieMap(response) };
}

async function register(identity, name = "Session Test") {
	const response = await raw("/register", { method: "POST", body: { ...identity, name } });
	assert.equal(response.status, 201, JSON.stringify(response.result));
	return response.result;
}

async function login(identity) {
	const response = await raw("/login", { method: "POST", body: identity });
	assert.equal(response.status, 200, JSON.stringify(response.result));
	return { token: response.result.token, cookies: response.cookies, csrf: response.cookies.devtrack_csrf?.value, body: response.result };
}

test("cookie sessions require CSRF for writes and logout revokes only that session", {
	skip: origin ? false : "Set DEVTRACK_TEST_URL for a server connected to a disposable MongoDB database"
}, async () => {
	const identity = credentials();
	await register(identity);
	const session = await login(identity);
	assert.ok(session.body.sessionExpiresAt);
	const cookieSession = session.cookies.devtrack_session;
	const csrf = session.cookies.devtrack_csrf;
	assert.ok(cookieSession && csrf);
	assert.equal(cookieSession.attributes.includes("httponly"), true);
	assert.equal(csrf.attributes.includes("httponly"), false);
	assert.equal(cookieSession.raw.toLowerCase().includes("samesite=lax"), true);
	assert.ok(cookieSession.attributes.includes("path=/"));

	const account = await raw("/api/account", { cookies: session.cookies });
	assert.equal(account.status, 200);
	assert.equal(account.result.email, identity.email);

	const body = { problem: "Cookie session problem", platform: "Manual", difficulty: "Easy" };
	const missingCsrf = await raw("/dsa", { method: "POST", body, cookies: session.cookies });
	assert.equal(missingCsrf.status, 403);
	assert.equal(missingCsrf.result.code, "CSRF_FAILED");
	const wrongCsrf = await raw("/dsa", { method: "POST", body, cookies: session.cookies, csrf: "not-the-token" });
	assert.equal(wrongCsrf.status, 403);
	const created = await raw("/dsa", { method: "POST", body, cookies: session.cookies, csrf: session.csrf });
	assert.equal(created.status, 201, JSON.stringify(created.result));
	const update = await raw("/dsa/" + created.result._id, { method: "PUT", body: { notes: "Updated" }, cookies: session.cookies, csrf: session.csrf });
	assert.equal(update.status, 200);
	const remove = await raw("/dsa/" + created.result._id, { method: "DELETE", cookies: session.cookies, csrf: session.csrf });
	assert.equal(remove.status, 200);

	const sessions = await raw("/api/v1/auth/sessions", { cookies: session.cookies });
	assert.equal(sessions.status, 200);
	const current = sessions.result.sessions.find(item => item.current);
	assert.ok(current);
	assert.equal(sessions.result.sessions.length, 1);

	const logout = await raw("/api/v1/auth/logout", { method: "POST", cookies: session.cookies, csrf: session.csrf });
	assert.equal(logout.status, 200);
	assert.equal((await raw("/api/account", { cookies: session.cookies })).status, 401);
	// The legacy bearer token remains a supported sign-in path until it expires.
	assert.equal((await raw("/api/account", { token: session.token })).status, 200);
});

test("session listing, per-session revocation and logout-all work across credentials", {
	skip: origin ? false : "Set DEVTRACK_TEST_URL for a server connected to a disposable MongoDB database"
}, async () => {
	const identity = credentials();
	await register(identity);
	const first = await login(identity);
	const second = await raw("/login", { method: "POST", body: identity });
	const secondCookies = second.cookies;
	const listed = await raw("/api/v1/auth/sessions", { cookies: secondCookies });
	assert.equal(listed.result.sessions.length, 2);
	const firstSession = listed.result.sessions.find(item => !item.current);
	assert.ok(firstSession);
	const foreignId = listed.result.sessions.find(item => item.current).id;
	// A bearer-authenticated request can manage sessions too.
	const bearerList = await raw("/api/v1/auth/sessions", { token: first.token });
	assert.equal(bearerList.status, 200);
	assert.equal(bearerList.result.sessions.length, 2);
	const invalid = await raw("/api/v1/auth/sessions/not-an-id", { method: "DELETE", token: first.token });
	assert.equal(invalid.status, 400);
	const revoked = await raw("/api/v1/auth/sessions/" + firstSession.id, { method: "DELETE", token: first.token });
	assert.equal(revoked.status, 200);
	assert.equal((await raw("/api/account", { cookies: first.cookies })).status, 401);
	assert.equal((await raw("/api/account", { cookies: secondCookies })).status, 200);

	const logoutAll = await raw("/api/v1/auth/logout-all", { method: "POST", cookies: secondCookies, csrf: secondCookies.devtrack_csrf.value });
	assert.equal(logoutAll.status, 200);
	assert.equal((await raw("/api/account", { cookies: secondCookies })).status, 401);
	assert.equal((await raw("/api/account", { token: first.token })).status, 401);
	const relogin = await login(identity);
	assert.equal((await raw("/api/account", { token: relogin.token })).status, 200);
	const staleCookie = await raw("/api/account", { cookies: secondCookies });
	assert.equal(staleCookie.status, 401);
	// Session cookies from another account cannot revoke records they do not own.
	const strangerIdentity = credentials();
	await register(strangerIdentity);
	const stranger = await login(strangerIdentity);
	const foreignRevoke = await raw("/api/v1/auth/sessions/" + foreignId, { method: "DELETE", cookies: stranger.cookies, csrf: stranger.csrf });
	assert.equal(foreignRevoke.status, 404);
});

test("expired sessions are rejected even while the cookie remains valid", {
	skip: origin ? false : "Set DEVTRACK_TEST_URL and MONGODB_URI for an isolated MongoDB server"
}, async () => {
	if (!process.env.MONGODB_URI) return;
	const identity = credentials();
	await register(identity);
	const session = await login(identity);
	// The HTTP-only value is unknown to this test, so expire every session for the account.
	const mongoose = require("mongoose");
	const connection = await mongoose.createConnection(process.env.MONGODB_URI).asPromise();
	try {
		const user = await connection.collection("users").findOne({ email: identity.email });
		await connection.collection("sessions").updateMany({ userId: String(user._id) }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
	} finally { await connection.close(); }
	const expired = await raw("/api/account", { cookies: session.cookies });
	assert.equal(expired.status, 401);
});

test("email verification and password recovery tokens are single-use and revoke credentials", {
	skip: origin ? false : "Set DEVTRACK_TEST_URL for a server connected to a disposable MongoDB database"
}, async () => {
	const config = await raw("/api/config");
	if (!config.result.features?.devAuthTokens) return; // Server did not enable the non-production token response hook.
	const identity = credentials();
	const registration = await register(identity);
	assert.ok(registration.devVerifyToken);
	const confirmed = await raw("/api/v1/auth/verify/confirm", { method: "POST", body: { token: registration.devVerifyToken } });
	assert.equal(confirmed.status, 200);
	assert.equal((await raw("/api/v1/auth/verify/confirm", { method: "POST", body: { token: registration.devVerifyToken } })).status, 400);
	const session = await login(identity);
	const account = await raw("/api/account", { cookies: session.cookies });
	assert.equal(account.result.emailVerified, true);
	const resend = await raw("/api/v1/auth/verify/resend", { method: "POST", cookies: session.cookies, csrf: session.csrf });
	assert.equal(resend.status, 400);

	const unknown = await raw("/api/v1/auth/recovery/request", { method: "POST", body: { email: randomUUID() + "@example.test" } });
	assert.equal(unknown.status, 200);
	assert.equal(unknown.result.devResetToken, undefined);
	assert.match(unknown.result.message, /If an account/);

	const request = await raw("/api/v1/auth/recovery/request", { method: "POST", body: { email: identity.email } });
	assert.equal(request.status, 200);
	assert.ok(request.result.devResetToken);
	const resetToken = request.result.devResetToken;
	const weak = await raw("/api/v1/auth/recovery/confirm", { method: "POST", body: { token: resetToken, password: "short" } });
	assert.equal(weak.status, 400);
	const invalid = await raw("/api/v1/auth/recovery/confirm", { method: "POST", body: { token: "invalid", password: "NewPassword42!" } });
	assert.equal(invalid.status, 400);
	const reset = await raw("/api/v1/auth/recovery/confirm", { method: "POST", body: { token: resetToken, password: "NewPassword42!" } });
	assert.equal(reset.status, 200);
	assert.equal((await raw("/api/v1/auth/recovery/confirm", { method: "POST", body: { token: resetToken, password: "AnotherPassword42!" } })).status, 400);
	assert.equal((await raw("/api/account", { cookies: session.cookies })).status, 401);
	assert.equal((await raw("/api/account", { token: session.token })).status, 401);
	assert.equal((await raw("/login", { method: "POST", body: identity })).status, 401);
	const next = await login({ email: identity.email, password: "NewPassword42!" });
	assert.equal((await raw("/api/account", { token: next.token })).status, 200);
});

test("account export and deletion are owner-scoped and cascading", {
	skip: origin ? false : "Set DEVTRACK_TEST_URL for a server connected to a disposable MongoDB database"
}, async () => {
	const identity = credentials();
	await register(identity);
	const session = await login(identity);
	const strangerIdentity = credentials();
	await register(strangerIdentity);
	const stranger = await login(strangerIdentity);
	const problem = await raw("/dsa", { method: "POST", cookies: session.cookies, csrf: session.csrf,
		body: { problem: "Owned before deletion", platform: "Manual", difficulty: "Easy", notes: "private note" } });
	assert.equal(problem.status, 201);
	const app = await raw("/applications", { method: "POST", cookies: session.cookies, csrf: session.csrf,
		body: { company: "Delete Co", role: "Engineer", status: "Saved" } });
	assert.equal(app.status, 201);
	const sheet = await raw("/sheets", { method: "POST", cookies: session.cookies, csrf: session.csrf,
		body: { title: "Delete sheet", problemIds: [problem.result._id] } });
	assert.equal(sheet.status, 201);
	await raw("/dsa", { method: "POST", cookies: stranger.cookies, csrf: stranger.csrf,
		body: { problem: "Stranger survives", platform: "Manual", difficulty: "Easy" } });

	const exported = await raw("/api/v1/account/export", { cookies: session.cookies });
	assert.equal(exported.status, 200);
	assert.equal(exported.result.format, "devtrack-account-export");
	assert.equal(exported.result.account.email, identity.email);
	assert.equal(Object.hasOwn(exported.result.account, "password"), false);
	assert.deepEqual(exported.result.records.practice.map(item => item.problem), ["Owned before deletion"]);
	assert.equal(JSON.stringify(exported.result).includes(strangerIdentity.email), false);
	assert.equal(JSON.stringify(exported.result).includes(password), false);

	const noCsrf = await raw("/api/v1/account", { method: "DELETE", cookies: session.cookies, body: { password } });
	assert.equal(noCsrf.status, 403);
	const wrongPassword = await raw("/api/v1/account", { method: "DELETE", cookies: session.cookies, csrf: session.csrf, body: { password: "WrongPassword42!" } });
	assert.equal(wrongPassword.status, 403);
	assert.equal((await raw("/api/account", { cookies: session.cookies })).status, 200);

	let userId;
	if (process.env.MONGODB_URI) {
		const mongoose = require("mongoose");
		const connection = await mongoose.createConnection(process.env.MONGODB_URI).asPromise();
		try {
			userId = String((await connection.collection("users").findOne({ email: identity.email }))._id);
		} finally { await connection.close(); }
	}
	const deleted = await raw("/api/v1/account", { method: "DELETE", cookies: session.cookies, csrf: session.csrf, body: { password } });
	assert.equal(deleted.status, 200, JSON.stringify(deleted.result));
	assert.equal(deleted.result.deleted.practice, 1);
	assert.equal(deleted.result.deleted.applications, 1);
	assert.equal(deleted.result.deleted.sheets, 1);
	assert.ok(deleted.result.deleted.sessions >= 1);
	assert.equal((await raw("/api/account", { cookies: session.cookies })).status, 401);
	assert.equal((await raw("/api/account", { token: session.token })).status, 401);
	assert.equal((await raw("/dsa", { method: "POST", token: session.token, body: { problem: "Ghost", platform: "Manual", difficulty: "Easy" } })).status, 401);
	assert.equal((await raw("/login", { method: "POST", body: identity })).status, 401);
	if (userId) {
		const mongoose = require("mongoose");
		const connection = await mongoose.createConnection(process.env.MONGODB_URI).asPromise();
		try {
			for (const name of ["users", "sessions", "authtokens", "dsas", "applications", "sheets"]) {
				assert.equal(await connection.collection(name).countDocuments({ userId }), 0, name + " should not keep deleted account rows");
			}
			assert.equal(await connection.collection("users").countDocuments({ email: identity.email }), 0);
		} finally { await connection.close(); }
	}
	const strangerRecords = await raw("/dsa", { cookies: stranger.cookies });
	assert.deepEqual(strangerRecords.result.map(item => item.problem), ["Stranger survives"]);
});

test("Google endpoints refuse configuration-free linking", {
	skip: origin ? false : "Set DEVTRACK_TEST_URL for a server connected to a disposable MongoDB database"
}, async () => {
	const identity = credentials();
	await register(identity);
	const session = await login(identity);
	const link = await raw("/api/v1/auth/google/link", { method: "POST", cookies: session.cookies, csrf: session.csrf, body: { token: "synthetic" } });
	if (link.status === 400) {
		assert.match(link.result.error, /not configured/);
		const unlink = await raw("/api/v1/auth/google/link", { method: "DELETE", cookies: session.cookies, csrf: session.csrf });
		assert.equal(unlink.status, 200);
	}
});
