#!/usr/bin/env node
// Checks process liveness and database readiness without printing secrets.
const timeoutMs = Number(process.env.HEALTHCHECK_TIMEOUT_MS) || 5000;

function resolveBaseUrl() {
	const args = process.argv.slice(2);
	let value = process.env.HEALTHCHECK_URL || `http://127.0.0.1:${process.env.PORT || 3000}`;
	for (let index = 0; index < args.length; index++) {
		if (args[index] === "--url" && args[index + 1]) value = args[++index];
		else if (args[index]?.startsWith("--url=")) value = args[index].slice("--url=".length);
	}
	let url;
	try { url = new URL(value); } catch { throw new Error("Health check URL must be a valid http(s) URL"); }
	if (!["http:", "https:"].includes(url.protocol)) throw new Error("Health check URL must use http or https");
	return url.toString().replace(/\/+$/, "");
}

async function checkHealth(baseUrl, { timeout = timeoutMs } = {}) {
	const results = {};
	for (const pathname of ["/api/health", "/api/ready"]) {
		const response = await fetch(baseUrl + pathname, { signal: AbortSignal.timeout(timeout) });
		let body = null;
		try { body = await response.json(); } catch { /* Validate status even for a non-JSON body. */ }
		if (!response.ok) {
			throw new Error(`${pathname} returned HTTP ${response.status}${body?.status ? " (" + body.status + ")" : ""}`);
		}
		results[pathname] = body;
	}
	return results;
}

if (require.main === module) {
	(async () => {
		const baseUrl = resolveBaseUrl();
		const result = await checkHealth(baseUrl);
		console.log(JSON.stringify({ ok: true, url: baseUrl, health: result["/api/health"]?.status ?? "ok", ready: result["/api/ready"]?.status ?? "ready" }));
	})().catch(error => {
		console.error("Health check failed: " + error.message);
		process.exitCode = 1;
	});
}

module.exports = { checkHealth, resolveBaseUrl };
