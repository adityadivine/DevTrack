const { test } = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const { createAuthLimiter } = require("../auth-rate-limit");

test("authentication limiter returns 429 after its configured request budget", async () => {
	const app = express();
	app.post("/login", createAuthLimiter({ limit: 2, windowMs: 60000 }), (req, res) => res.json({ ok: true }));
	const server = await new Promise(resolve => { const instance = app.listen(0, "127.0.0.1", () => resolve(instance)); });
	try {
		const url = `http://127.0.0.1:${server.address().port}/login`;
		for (const expected of [200, 200, 429]) {
			const response = await fetch(url, { method: "POST" });
			assert.equal(response.status, expected);
			if (expected === 429) {
				assert.ok(response.headers.get("retry-after"));
				assert.deepEqual(await response.json(), { error: "Too many attempts. Wait and try again." });
			}
		}
	} finally { await new Promise(resolve => server.close(resolve)); }
});

test("successful sign-ins do not consume the failed-attempt budget", async () => {
	const app = express();
	app.post("/login", createAuthLimiter({ limit: 2, windowMs: 60000, skipSuccessfulRequests: true }),
		(req, res) => res.status(req.query.success === "1" ? 200 : 401).end());
	const server = await new Promise(resolve => { const instance = app.listen(0, "127.0.0.1", () => resolve(instance)); });
	try {
		const url = `http://127.0.0.1:${server.address().port}/login`;
		for (const query of ["?success=1", "?success=1", "", ""]) {
			const response = await fetch(url + query, { method: "POST" });
			assert.equal(response.status, query ? 200 : 401);
		}
		assert.equal((await fetch(url, { method: "POST" })).status, 429);
	} finally { await new Promise(resolve => server.close(resolve)); }
});
