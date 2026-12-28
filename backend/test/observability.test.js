const { test } = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const { requestIdFrom, safePath, requestObservability } = require("../observability");

test("request IDs accept safe correlation values and replace unsafe input", () => {
	assert.equal(requestIdFrom("trace-1234_abc"), "trace-1234_abc");
	assert.notEqual(requestIdFrom("short"), "short");
	assert.match(requestIdFrom("short"), /^[a-f\d-]{36}$/);
	assert.notEqual(requestIdFrom("contains spaces"), "contains spaces");
	assert.notEqual(requestIdFrom("x".repeat(65)), "x".repeat(65));
	assert.notEqual(requestIdFrom(undefined), requestIdFrom(null));
	assert.equal(safePath("/api/v1/practice?token=secret#fragment"), "/api/v1/practice");
	assert.equal(safePath("/" + "a".repeat(300)).length, 200);
	assert.equal(safePath("/login?email=private@example.test"), "/login");
});

test("request middleware adds IDs to responses and logs only bounded request metadata", async () => {
	const lines = [];
	const app = express();
	app.use(requestObservability({ log: line => lines.push(line) }));
	app.use(express.json());
	app.get("/ok", (req, res) => res.json({ result: "fine" }));
	app.post("/private", (req, res) => res.status(422).json({ error: "Invalid field" }));
	app.post("/broken", (req, res) => res.status(400).json({ error: "Malformed test input", code: "INVALID_JSON" }));
	app.use((req, res) => res.status(404).json({ error: "Route not found", code: "NOT_FOUND" }));
	app.use((err, req, res, next) => res.status(400).json({ error: "Malformed JSON", code: "INVALID_JSON" }));
	const server = await new Promise(resolve => { const instance = app.listen(0, "127.0.0.1", () => resolve(instance)); });
	try {
		const base = `http://127.0.0.1:${server.address().port}`;
		const ok = await fetch(base + "/ok?token=query-secret", { headers: { "X-Request-Id": "trace-1234_abc" } });
		assert.equal(ok.headers.get("x-request-id"), "trace-1234_abc");
		assert.deepEqual(await ok.json(), { result: "fine" });
		assert.equal(ok.headers.get("cache-control"), null);

		const invalid = await fetch(base + "/private?email=private%40example.test", {
			method: "POST", headers: { "Content-Type": "application/json", "X-Request-Id": "bad id" },
			body: JSON.stringify({ notes: "private note content", email: "private@example.test" })
		});
		const invalidId = invalid.headers.get("x-request-id");
		assert.match(invalidId, /^[a-f\d-]{36}$/);
		assert.deepEqual(await invalid.json(), { error: "Invalid field", requestId: invalidId });

		const notFound = await fetch(base + "/missing?q=secret");
		assert.match(notFound.headers.get("x-request-id"), /^[a-f\d-]{36}$/);
		const notFoundBody = await notFound.json();
		assert.equal(notFoundBody.code, "NOT_FOUND");
		assert.equal(notFoundBody.requestId, notFound.headers.get("x-request-id"));

		const malformed = await fetch(base + "/broken", {
			method: "POST", headers: { "Content-Type": "application/json" }, body: '{"notes":"private"'
		});
		const malformedBody = await malformed.json();
		assert.equal(malformed.status, 400);
		assert.equal(malformedBody.error, "Malformed JSON");
		assert.equal(malformedBody.requestId, malformed.headers.get("x-request-id"));

		assert.equal(lines.length, 4);
		const entries = lines.map(line => JSON.parse(line));
		assert.deepEqual(entries.map(entry => entry.status), [200, 422, 404, 400]);
		for (const entry of entries) {
			assert.equal(entry.event, "http_request");
			assert.equal(typeof entry.requestId, "string");
			assert.equal(typeof entry.durationMs, "number");
			assert.ok(entry.durationMs >= 0);
		}
		assert.equal(entries[0].requestId, "trace-1234_abc");
		assert.equal(entries[0].path, "/ok");
		assert.equal(entries[1].level, "warn");
		assert.equal(entries[2].level, "warn");
		assert.equal(entries[3].path, "/broken");
		for (const line of lines) {
			for (const secret of ["query-secret", "private%40example.test", "private note content", "private@example.test", "q=secret", "notes"]) {
				assert.equal(line.includes(secret), false, "logs must not contain " + secret);
			}
		}
	} finally { await new Promise(resolve => server.close(resolve)); }
});
