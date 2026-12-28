const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const net = require("node:net");
const path = require("node:path");

test("server drains connections and exits during shutdown", {
	skip: !process.env.MONGODB_URI ? "Requires a disposable MongoDB" : false,
	timeout: 20000
}, async () => {
	const listener = net.createServer();
	await new Promise(resolve => listener.listen(0, "127.0.0.1", resolve));
	const port = listener.address().port;
	await new Promise(resolve => listener.close(resolve));
	const child = spawn(process.execPath, ["-e", 'require("./server"); process.on("message", () => { process.emit("SIGTERM"); process.disconnect(); });'], {
		cwd: path.resolve(__dirname, ".."),
		env: { ...process.env, PORT: String(port), JWT_SECRET: "test-secret-only-for-disposable-server" },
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
	} finally { if (!exited) child.kill("SIGKILL"); }
});
