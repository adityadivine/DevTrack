const { randomUUID } = require("node:crypto");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const mongoose = require("mongoose");
const { createAuthLimiter, createMongoRateLimitStore } = require("../auth-rate-limit");

const mongoUri = process.env.MONGODB_URI;

async function listen(app) {
	const server = await new Promise(resolve => {
		const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
	});
	return { server, url: `http://127.0.0.1:${server.address().port}` };
}

function limitedApp({ limit, windowMs, skipSuccessfulRequests = false, getCollection, prefix, handler }) {
	const app = express();
	app.post("/login",
		createAuthLimiter({ limit, windowMs, skipSuccessfulRequests, getCollection, prefix }),
		handler ?? ((req, res) => res.status(req.query.success === "1" ? 200 : 401).end()));
	return app;
}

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
	const app = limitedApp({ limit: 2, windowMs: 60000, skipSuccessfulRequests: true });
	const { server, url } = await listen(app);
	try {
		for (const query of ["?success=1", "?success=1", "", ""]) {
			const response = await fetch(url + "/login" + query, { method: "POST" });
			assert.equal(response.status, query ? 200 : 401);
		}
		assert.equal((await fetch(url + "/login", { method: "POST" })).status, 429);
	} finally { await new Promise(resolve => server.close(resolve)); }
});

test("shared MongoDB counters enforce one budget across server instances and reset after the window", {
	skip: mongoUri ? false : "Set MONGODB_URI for the disposable shared rate-limit test"
}, async () => {
	const connection = await mongoose.createConnection(mongoUri).asPromise();
	const collection = connection.collection("authratelimits");
	const prefix = "test-" + randomUUID();
	const getCollection = () => collection;
	const apps = await Promise.all([
		listen(limitedApp({ limit: 3, windowMs: 60000, getCollection, prefix: "shared-" + prefix })),
		listen(limitedApp({ limit: 3, windowMs: 60000, getCollection, prefix: "shared-" + prefix }))
	]);
	const successes = await Promise.all([0, 1].map(() => listen(limitedApp({
		limit: 2, windowMs: 60000, skipSuccessfulRequests: true, getCollection, prefix: "success-" + prefix
	}))));
	const resets = await Promise.all([
		listen(limitedApp({ limit: 1, windowMs: 180, getCollection, prefix: "reset-" + prefix })),
		listen(limitedApp({ limit: 1, windowMs: 180, getCollection, prefix: "reset-" + prefix }))
	]);
	try {
		for (const index of [0, 1, 0]) {
			assert.equal((await fetch(apps[index].url + "/login?success=1", { method: "POST" })).status, 200);
		}
		const blocked = await fetch(apps[1].url + "/login?success=1", { method: "POST" });
		assert.equal(blocked.status, 429);
		assert.ok(blocked.headers.get("retry-after"));

		const [successA, successB] = await Promise.all(successes);
		for (const [index, query] of [[0, "?success=1"], [1, "?success=1"], [0, ""], [1, ""]]) {
			const response = await fetch((index === 0 ? successA : successB).url + "/login" + query, { method: "POST" });
			assert.equal(response.status, query ? 200 : 401);
		}
		assert.equal((await fetch(successB.url + "/login", { method: "POST" })).status, 429);

		const [resetA, resetB] = await Promise.all(resets);
		assert.equal((await fetch(resetA.url + "/login?success=1", { method: "POST" })).status, 200);
		assert.equal((await fetch(resetB.url + "/login?success=1", { method: "POST" })).status, 429);
		await new Promise(resolve => setTimeout(resolve, 280));
		assert.equal((await fetch(resetB.url + "/login?success=1", { method: "POST" })).status, 200);

		const counters = await collection.find({ _id: { $regex: "^(shared|success|reset)-" + prefix } }).toArray();
		// One shared counter per limiter prefix; blocked attempts still increment the shared total.
		assert.equal(counters.length, 3);
		const byPrefix = Object.fromEntries(counters.map(counter => [counter._id.split("-")[0], counter]));
		assert.ok(byPrefix.shared.count >= 3);
		assert.ok(byPrefix.success.count >= 2);
		assert.equal(byPrefix.reset.count, 1);
		assert.ok(counters.every(counter => counter.resetAt instanceof Date && counter.count > 0));
	} finally {
		await Promise.all([...apps, ...successes, ...resets].map(entry => new Promise(resolve => entry.server.close(resolve))));
		await collection.deleteMany({ _id: { $regex: "^(shared|success|reset)-" + prefix } }).catch(() => {});
		await connection.close();
	}
});

test("MongoDB rate-limit store falls back to a local guard when counters are unavailable", async () => {
	const store = createMongoRateLimitStore({ getCollection: () => { throw new Error("database unavailable"); }, prefix: "fallback", windowMs: 60000 });
	store.init({ windowMs: 60000 });
	assert.equal((await store.increment("127.0.0.1")).totalHits, 1);
	assert.equal((await store.increment("127.0.0.1")).totalHits, 2);
	await store.decrement("127.0.0.1");
	assert.equal((await store.increment("127.0.0.1")).totalHits, 2);
	await store.resetKey("127.0.0.1");
	assert.equal((await store.increment("127.0.0.1")).totalHits, 1);
});
