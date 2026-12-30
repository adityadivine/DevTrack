const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const net = require("node:net");
const path = require("node:path");
const { disposableDatabaseUri, dropDatabase } = require("./test-database");

async function unusedPort() {
	const listener = net.createServer();
	await new Promise(resolve => listener.listen(0, "127.0.0.1", resolve));
	const port = listener.address().port;
	await new Promise(resolve => listener.close(resolve));
	return port;
}

test("server exits when its initial database connection fails", { timeout: 15000 }, async () => {
	const databasePort = await unusedPort();
	const port = await unusedPort();
	const child = spawn(process.execPath, ["server.js"], {
		cwd: path.resolve(__dirname, ".."),
		env: { ...process.env, PORT: String(port), MONGODB_URI: `mongodb://127.0.0.1:${databasePort}/unavailable`,
			JWT_SECRET: "test-secret-only-for-disposable-server" },
		stdio: "ignore"
	});
	let exited = false;
	const exit = new Promise(resolve => child.once("exit", (code, signal) => { exited = true; resolve({ code, signal }); }));
	try { assert.deepEqual(await exit, { code: 1, signal: null }); }
	finally { if (!exited) child.kill("SIGKILL"); }
});

test("server drains connections and exits during shutdown", {
	skip: !process.env.MONGODB_URI ? "Requires a disposable MongoDB" : false,
	timeout: 20000
}, async () => {
	const port = await unusedPort();
	const databaseUri = disposableDatabaseUri(process.env.MONGODB_URI, "shutdown_drain");
	const child = spawn(process.execPath, ["-e", 'require("./server"); process.on("message", () => { process.emit("SIGTERM"); process.disconnect(); });'], {
		cwd: path.resolve(__dirname, ".."),
		env: {
			...process.env, PORT: String(port), MONGODB_URI: databaseUri,
			JWT_SECRET: "test-secret-only-for-disposable-server"
		},
		stdio: ["ignore", "ignore", "ignore", "ipc"]
	});
	let exited = false;
	const exit = new Promise(resolve => child.once("exit", (code, signal) => { exited = true; resolve({ code, signal }); }));
	try {
		let ready = false;
		for (let attempt = 0; attempt < 50 && !ready; attempt++) {
			if (exited) throw new Error("Server exited before becoming ready");
			try { ready = (await fetch(`http://127.0.0.1:${port}/api/ready`)).ok; } catch {}
			if (!ready) await new Promise(resolve => setTimeout(resolve, 100));
		}
		assert.equal(ready, true, "Server should connect to the disposable database");
		if (process.platform === "win32") child.send("shutdown");
		else { child.kill("SIGTERM"); child.disconnect(); }
		assert.deepEqual(await exit, { code: 0, signal: null });
	} finally {
		if (!exited) child.kill("SIGKILL");
		await dropDatabase(databaseUri);
	}
});

test("sign-in endpoints share the configured request limit", {
	skip: !process.env.MONGODB_URI ? "Requires a disposable MongoDB" : false,
	timeout: 20000
}, async () => {
	const port = await unusedPort();
	const databaseUri = disposableDatabaseUri(process.env.MONGODB_URI, "shutdown_limit");
	const child = spawn(process.execPath, ["server.js"], {
		cwd: path.resolve(__dirname, ".."),
		env: {
			...process.env, PORT: String(port), MONGODB_URI: databaseUri,
			DEVTRACK_TEST_RATE_LIMITS: "0", GOOGLE_CLIENT_ID: "",
			JWT_SECRET: "test-secret-only-for-disposable-server"
		},
		stdio: "ignore"
	});
	let exited = false;
	const exit = new Promise(resolve => child.once("exit", () => { exited = true; resolve(); }));
	try {
		let ready = false;
		for (let attempt = 0; attempt < 50 && !ready; attempt++) {
			if (exited) throw new Error("Server exited before becoming ready");
			try { ready = (await fetch(`http://127.0.0.1:${port}/api/ready`)).ok; } catch {}
			if (!ready) await new Promise(resolve => setTimeout(resolve, 100));
		}
		assert.equal(ready, true);
		for (let attempt = 0; attempt < 20; attempt++) {
			const response = await fetch(`http://127.0.0.1:${port}/login`, { method: "POST",
				headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "unknown@example.test", password: "invalid" }) });
			assert.equal(response.status, 401);
		}
		const limited = await fetch(`http://127.0.0.1:${port}/auth/google`, { method: "POST",
			headers: { "Content-Type": "application/json" }, body: "{}" });
		assert.equal(limited.status, 429);
		assert.ok(limited.headers.get("retry-after"));
	} finally {
		if (!exited) { child.kill("SIGTERM"); await exit; }
		await dropDatabase(databaseUri);
	}
});
