const { randomUUID } = require("node:crypto");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const net = require("node:net");
const path = require("node:path");
const { MongoClient } = require("mongodb");

const baseUri = process.env.MONGODB_TRANSACTION_URI;
const password = "DevTrackTest42!";

async function unusedPort() {
	const listener = net.createServer();
	await new Promise(resolve => listener.listen(0, "127.0.0.1", resolve));
	const port = listener.address().port;
	await new Promise(resolve => listener.close(resolve));
	return port;
}

function databaseUri(base, name) {
	const url = new URL(base);
	url.pathname = "/" + name;
	return url.toString();
}

test("replica-set workspace import commits atomically, serializes duplicates and snapshots exports", {
	skip: baseUri ? false : "Set MONGODB_TRANSACTION_URI to a disposable replica set MongoDB",
	timeout: 90000
}, async () => {
	const databaseName = "devtrack_tx_" + randomUUID().replace(/-/g, "").slice(0, 16);
	const uri = databaseUri(baseUri, databaseName);
	const port = await unusedPort();
	const origin = `http://127.0.0.1:${port}`;
	const child = spawn(process.execPath, ["server.js"], {
		cwd: path.resolve(__dirname, ".."),
		env: {
			...process.env,
			NODE_ENV: "development",
			PORT: String(port),
			MONGODB_URI: uri,
			JWT_SECRET: "test-secret-only-for-disposable-replica-set",
			DEVTRACK_AUTH_TOKEN_RESPONSE: "1",
			DEVTRACK_TEST_RATE_LIMITS: "1"
		},
		stdio: "ignore"
	});
	let exited = false;
	const exit = new Promise(resolve => child.once("exit", () => { exited = true; resolve(); }));
	const cleanup = new MongoClient(uri);
	async function request(pathname, { method = "GET", token, body } = {}) {
		const headers = {};
		if (token) headers.Authorization = "Bearer " + token;
		if (body !== undefined) headers["Content-Type"] = "application/json";
		const response = await fetch(origin + pathname, {
			method, headers, body: body === undefined ? undefined : JSON.stringify(body)
		});
		let result = null;
		try { result = await response.json(); } catch { /* Empty response. */ }
		return { status: response.status, result };
	}
	try {
		let ready = false;
		for (let attempt = 0; attempt < 120 && !ready; attempt++) {
			if (exited) throw new Error("Server exited before becoming ready");
			try { ready = (await fetch(origin + "/api/ready")).ok; } catch { /* Not listening yet. */ }
			if (!ready) await new Promise(resolve => setTimeout(resolve, 100));
		}
		assert.equal(ready, true, "Server should connect to the disposable replica set");

		const identity = { email: randomUUID() + "@example.test", password };
		assert.equal((await request("/register", { method: "POST", body: { ...identity, name: "Transaction Tester" } })).status, 201);
		const login = await request("/login", { method: "POST", body: identity });
		assert.equal(login.status, 200, JSON.stringify(login.result));
		const token = login.result.token;

		const payload = {
			format: "devtrack-workspace",
			version: 1,
			records: {
				practice: [
					{ _id: "tx-p1", problem: "Atomic Graph", platform: "LeetCode", difficulty: "Medium", state: "Solved", notes: "Queue" },
					{ _id: "tx-p2", problem: "Atomic Heap", platform: "LeetCode", difficulty: "Hard", state: "Attempted", notes: "Priority" }
				],
				applications: [
					{ _id: "tx-a1", company: "Atomic Co", role: "Engineer", status: "Applied", notes: "Imported" }
				],
				sheets: [
					{ _id: "tx-s1", title: "Atomic Sheet", problemIds: ["tx-p1", "tx-p2"] }
				]
			}
		};
		// Two concurrent restores share the owner's serialization write. One must
		// retry and then skip the rows committed by the other transaction.
		const [first, second] = await Promise.all([
			request("/api/v1/account/import", { method: "POST", token, body: payload }),
			request("/api/v1/account/import", { method: "POST", token, body: payload })
		]);
		assert.equal(first.status, 200, JSON.stringify(first.result));
		assert.equal(second.status, 200, JSON.stringify(second.result));
		assert.equal(first.result.atomic, true);
		assert.equal(second.result.atomic, true);
		assert.equal(first.result.imported.practice + second.result.imported.practice, 2);
		assert.equal(first.result.imported.applications + second.result.imported.applications, 1);
		assert.equal(first.result.imported.sheets + second.result.imported.sheets, 1);

		const exported = await request("/api/v1/account/export", { token });
		assert.equal(exported.status, 200);
		assert.equal(exported.result.atomic, true);
		assert.equal(exported.result.records.practice.length, 2);
		assert.equal(exported.result.records.applications.length, 1);
		assert.equal(exported.result.records.sheets.length, 1);

		// A concurrent export reads one snapshot: it must never see only part of a committed import.
		const secondIdentity = { email: randomUUID() + "@example.test", password };
		assert.equal((await request("/register", { method: "POST", body: { ...secondIdentity, name: "Snapshot Tester" } })).status, 201);
		const secondLogin = await request("/login", { method: "POST", body: secondIdentity });
		assert.equal(secondLogin.status, 200);
		const snapshotToken = secondLogin.result.token;
		const bulkCount = 25;
		const bulk = {
			format: "devtrack-workspace",
			version: 1,
			records: {
				practice: Array.from({ length: bulkCount }, (_, index) => ({
					_id: "snap-p" + index, problem: "Snapshot Problem " + index, platform: "Manual",
					difficulty: "Easy", state: "Solved", notes: "Bulk " + index
				})),
				applications: [],
				sheets: [{ _id: "snap-s1", title: "Snapshot Sheet", problemIds: ["snap-p0"] }]
			}
		};
		const importPromise = request("/api/v1/account/import", { method: "POST", token: snapshotToken, body: bulk });
		const exportPromises = Array.from({ length: 8 }, () =>
			request("/api/v1/account/export", { token: snapshotToken }));
		const [imported, ...exports] = await Promise.all([importPromise, ...exportPromises]);
		assert.equal(imported.status, 200, JSON.stringify(imported.result));
		assert.equal(imported.result.imported.practice, bulkCount);
		for (const snapshot of exports) {
			assert.equal(snapshot.status, 200, JSON.stringify(snapshot.result));
			assert.equal(snapshot.result.atomic, true);
			const practiceCount = snapshot.result.records.practice.length;
			const sheetCount = snapshot.result.records.sheets.length;
			assert.ok((practiceCount === 0 && sheetCount === 0) || (practiceCount === bulkCount && sheetCount === 1),
				`Export saw a partial import: ${practiceCount} practice, ${sheetCount} sheets`);
		}
		const finalExport = await request("/api/v1/account/export", { token: snapshotToken });
		assert.equal(finalExport.result.records.practice.length, bulkCount);
		assert.equal(finalExport.result.records.sheets.length, 1);
	} finally {
		if (!exited) {
			child.kill("SIGTERM");
			await Promise.race([exit, new Promise(resolve => setTimeout(resolve, 3000))]);
			if (!exited) child.kill("SIGKILL");
		}
		try {
			await cleanup.connect();
			await cleanup.db(databaseName).dropDatabase();
		} catch { /* Best-effort cleanup. */ }
		await cleanup.close().catch(() => {});
	}
});
