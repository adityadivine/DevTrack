const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const path = require("node:path");

test("read benchmark refuses nonlocal or non-dedicated databases", () => {
	for (const env of [
		{ DEVTRACK_TEST_URL: "http://127.0.0.1:3000", MONGODB_URI: "mongodb://127.0.0.1/devtrack", DEVTRACK_ALLOW_BENCHMARK: "1" },
		{ DEVTRACK_TEST_URL: "https://example.invalid", MONGODB_URI: "mongodb://127.0.0.1/devtrack_benchmark_test", DEVTRACK_ALLOW_BENCHMARK: "1" },
		{ DEVTRACK_TEST_URL: "http://127.0.0.1:3000", MONGODB_URI: "mongodb://127.0.0.1/devtrack_benchmark_test", DEVTRACK_ALLOW_BENCHMARK: "0" }
	]) {
		const result = spawnSync(process.execPath, [path.join(__dirname, "../benchmark-reads.js")], { env: { ...process.env, ...env }, encoding: "utf8" });
		assert.equal(result.status, 1);
		assert.match(result.stderr, /devtrack_benchmark_/);
	}
});
