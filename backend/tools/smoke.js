#!/usr/bin/env node
// Smoke-checks a deployed or local staging server. --full registers, signs in,
// creates, exports and deletes one synthetic account, then confirms it is gone.
const { randomUUID } = require("node:crypto");
const { checkHealth } = require("./healthcheck");

const timeoutMs = Number(process.env.SMOKE_TIMEOUT_MS) || 15000;

function parseArgs(argv) {
	const options = { url: process.env.SMOKE_URL || `http://127.0.0.1:${process.env.PORT || 3000}`, full: false };
	for (let index = 0; index < argv.length; index++) {
		const arg = argv[index];
		if (arg === "--full") options.full = true;
		else if (arg === "--url" && argv[index + 1]) options.url = argv[++index];
		else if (arg.startsWith("--url=")) options.url = arg.slice("--url=".length);
		else throw new Error("Unknown argument: " + arg);
	}
	let url;
	try { url = new URL(options.url); } catch { throw new Error("Smoke URL must be a valid http(s) URL"); }
	if (!["http:", "https:"].includes(url.protocol)) throw new Error("Smoke URL must use http or https");
	options.url = url.toString().replace(/\/+$/, "");
	return options;
}

async function request(baseUrl, pathname, { method = "GET", token, body, expected = [200] } = {}) {
	const headers = {};
	if (token) headers.Authorization = "Bearer " + token;
	if (body !== undefined) headers["Content-Type"] = "application/json";
	const response = await fetch(baseUrl + pathname, {
		method,
		headers,
		body: body === undefined ? undefined : JSON.stringify(body),
		signal: AbortSignal.timeout(timeoutMs)
	});
	let result = null;
	const text = await response.text();
	try { result = text ? JSON.parse(text) : null; } catch { /* Some checks inspect plain text only. */ }
	if (!expected.includes(response.status)) {
		throw new Error(`${method} ${pathname} returned HTTP ${response.status}${result?.error ? ": " + result.error : ""}`);
	}
	return { status: response.status, result, text, headers: response.headers };
}

async function runSmoke({ url, full = false }) {
	const health = await checkHealth(url, { timeout: timeoutMs });
	const home = await request(url, "/");
	if (!/DevTrack/i.test(home.text)) throw new Error("Homepage did not contain the DevTrack title");
	await request(url, "/dashboard.html?demo=1");
	await request(url, "/config.js");
	const summary = {
		ok: true, url, health: health["/api/health"]?.status ?? "ok",
		ready: health["/api/ready"]?.status ?? "ready", frontend: true, full
	};
	if (!full) return summary;

	const email = `smoke-${randomUUID()}@example.test`;
	const password = `Smoke-${randomUUID()}a1!`;
	let token = null;
	let deleted = false;
	try {
		const registered = await request(url, "/register", {
			method: "POST", expected: [201], body: { name: "Synthetic Smoke Check", email, password }
		});
		if (!registered.result?.message) throw new Error("Registration response was missing its message");
		const login = await request(url, "/login", { method: "POST", body: { email, password } });
		token = login.result?.token;
		if (!token) throw new Error("Login response did not include a legacy API token");
		const account = await request(url, "/api/account", { token });
		if (account.result?.email !== email) throw new Error("Account endpoint returned a different identity");
		const created = await request(url, "/dsa", {
			method: "POST", token, expected: [201],
			body: { problem: "Synthetic smoke problem", platform: "Manual", difficulty: "Easy", state: "To do", notes: "Created by smoke check." }
		});
		const listing = await request(url, "/api/v1/practice?limit=10", { token });
		if (!Array.isArray(listing.result?.items) || !listing.result.items.some(item => item.problem === "Synthetic smoke problem")) {
			throw new Error("Created smoke record was not returned by the versioned practice page");
		}
		const exported = await request(url, "/api/v1/account/export", { token });
		if (exported.result?.format !== "devtrack-account-export") throw new Error("Export endpoint returned an unexpected format");
		if (typeof exported.result?.atomic !== "boolean") throw new Error("Export response did not report atomic snapshot support");
		const removedToken = token;
		const removed = await request(url, "/api/v1/account", { method: "DELETE", token, body: { password } });
		deleted = true;
		token = null;
		await request(url, "/api/account", { token: removedToken, expected: [401] });
		return {
			...summary, accountCycle: true, exportAtomic: exported.result.atomic,
			deleted: Boolean(removed.result?.message ?? removed.result?.deleted ?? removed.result?.counts),
			createdId: Boolean(created.result?._id)
		};
	} finally {
		if (token && !deleted) {
			await request(url, "/api/v1/account", { method: "DELETE", token, body: { password } }).catch(() => {});
		}
	}
}

if (require.main === module) {
	(async () => {
		const options = parseArgs(process.argv.slice(2));
		const result = await runSmoke(options);
		console.log(JSON.stringify(result));
	})().catch(error => {
		console.error("Smoke check failed: " + error.message);
		process.exitCode = 1;
	});
}

module.exports = { parseArgs, request, runSmoke };
