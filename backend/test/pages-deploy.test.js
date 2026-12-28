const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { normalizeApiOrigin, renderPagesConfig, writePagesConfig } = require("../tools/pages-config");

const frontendDir = path.resolve(__dirname, "../../frontend");
const apiSource = fs.readFileSync(path.join(frontendDir, "api.js"), "utf8");

function contextFor({ location, configured = "", token = "", cookie = "" } = {}) {
	const store = new Map(token ? [["token", token]] : []);
	const requests = [];
	const context = {
		window: { DEVTRACK_API_ORIGIN: configured },
		location,
		document: { cookie },
		localStorage: {
			getItem: key => store.has(key) ? store.get(key) : null,
			setItem: (key, value) => store.set(key, String(value)),
			removeItem: key => store.delete(key)
		},
		AbortSignal: { timeout: () => undefined },
		URL,
		console,
		fetch: async (url, options) => {
			requests.push({ url, options });
			return { ok: true, status: 200, json: async () => ({ ok: true }) };
		}
	};
	vm.runInNewContext(apiSource, context, { filename: "frontend/api.js" });
	return { context, requests };
}

test("GitHub Pages runtime config accepts only a bare HTTP(S) origin", async () => {
	assert.equal(normalizeApiOrigin(""), "");
	assert.equal(normalizeApiOrigin("  https://api.example.test/  "), "https://api.example.test");
	assert.equal(normalizeApiOrigin("http://localhost:3000"), "http://localhost:3000");
	assert.equal(normalizeApiOrigin("https://api.example.test:8443/"), "https://api.example.test:8443");
	for (const invalid of [
		"https://api.example.test/path", "https://user:pass@api.example.test",
		"https://api.example.test?query=1", "https://api.example.test#fragment",
		"ftp://api.example.test", "not a url"
	]) {
		assert.throws(() => normalizeApiOrigin(invalid), /PAGES_API_ORIGIN must be/, invalid);
	}
	assert.match(renderPagesConfig("https://api.example.test/"), /window\.DEVTRACK_API_ORIGIN = "https:\/\/api\.example\.test";/);
	assert.match(renderPagesConfig(""), /window\.DEVTRACK_API_ORIGIN = "";/);
	assert.throws(() => renderPagesConfig('https://api.example.test/"</script>'), /PAGES_API_ORIGIN must be/);

	const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "devtrack-pages-config-"));
	try {
		const out = path.join(dir, "config.js");
		const result = writePagesConfig(out, "https://api.example.test/");
		assert.equal(result.ok, true);
		assert.equal(result.apiOrigin, "https://api.example.test");
		assert.match(await fsp.readFile(out, "utf8"), /window\.DEVTRACK_API_ORIGIN = "https:\/\/api\.example\.test";/);
	} finally {
		await fsp.rm(dir, { recursive: true, force: true });
	}
});

test("static pages load runtime configuration before api.js", () => {
	assert.match(fs.readFileSync(path.join(frontendDir, "config.js"), "utf8"), /window\.DEVTRACK_API_ORIGIN = "";/);
	for (const file of ["login.html", "register.html", "account.html", "recovery.html", "verify.html", "dashboard.html"]) {
		const html = fs.readFileSync(path.join(frontendDir, file), "utf8");
		const configIndex = html.indexOf('src="config.js"');
		const apiIndex = html.indexOf('src="api.js"');
		assert.ok(configIndex !== -1, file + " must load config.js");
		assert.ok(apiIndex !== -1, file + " must load api.js");
		assert.ok(configIndex < apiIndex, file + " must load config.js before api.js");
	}
});

test("api.js routes requests to a configured API origin using bearer tokens across origins", async () => {
	const location = { origin: "https://adityadivine.github.io", hostname: "adityadivine.github.io", port: "", protocol: "https:", pathname: "/DevTrack/dashboard.html" };
	const { context, requests } = contextFor({
		location, configured: "https://api.example.test/", token: "stored-token", cookie: "devtrack_csrf=csrf-value"
	});
	await context.devtrackRequest("/api/v1/practice?limit=100", { authenticated: true });
	assert.equal(requests.length, 1);
	assert.equal(requests[0].url, "https://api.example.test/api/v1/practice?limit=100");
	assert.equal(requests[0].options.credentials, "omit");
	assert.equal(requests[0].options.headers.Authorization, "Bearer stored-token");
	assert.equal(requests[0].options.headers["X-CSRF-Token"], undefined);

	await context.devtrackRequest("/sheets", { method: "POST", authenticated: true, body: { title: "Synthetic" } });
	assert.equal(requests[1].url, "https://api.example.test/sheets");
	assert.equal(requests[1].options.credentials, "omit");
	assert.equal(requests[1].options.headers.Authorization, "Bearer stored-token");
	assert.equal(requests[1].options.headers["X-CSRF-Token"], undefined);
	assert.equal(requests[1].options.body, '{"title":"Synthetic"}');
});

test("api.js keeps same-origin CSRF behavior and ignores malformed configured origins", async () => {
	const location = { origin: "https://adityadivine.github.io", hostname: "adityadivine.github.io", port: "", protocol: "https:", pathname: "/DevTrack/dashboard.html" };
	const same = contextFor({ location, configured: "", cookie: "devtrack_csrf=csrf-value" });
	await same.context.devtrackRequest("/dsa/123", { method: "PUT", authenticated: true, body: { notes: "private" } });
	assert.equal(same.requests[0].url, "https://adityadivine.github.io/dsa/123");
	assert.equal(same.requests[0].options.credentials, "same-origin");
	assert.equal(same.requests[0].options.headers["X-CSRF-Token"], "csrf-value");
	assert.equal(same.requests[0].options.headers.Authorization, undefined);

	for (const configured of ["https://api.example.test/path", "https://user:pass@api.example.test",
		"javascript:alert(1)", "https://api.example.test?query=1", "https://api.example.test#fragment"]) {
		const ignored = contextFor({ location, configured });
		await ignored.context.devtrackRequest("/api/config");
		assert.equal(ignored.requests[0].url, "https://adityadivine.github.io/api/config", configured);
	}

	const local = { origin: "http://localhost:5500", hostname: "localhost", port: "5500", protocol: "http:", pathname: "/dashboard.html" };
	const port5500 = contextFor({ location: local });
	await port5500.context.devtrackRequest("/api/config");
	assert.equal(port5500.requests[0].url, "http://localhost:3000/api/config");
	assert.equal(port5500.requests[0].options.credentials, "omit");

	const override = contextFor({ location: local, configured: "http://127.0.0.1:4000" });
	await override.context.devtrackRequest("/api/config");
	assert.equal(override.requests[0].url, "http://127.0.0.1:4000/api/config");
});

test("pages workflow builds Blink workers, writes config and deploys the frontend artifact", () => {
	const workflow = fs.readFileSync(path.resolve(__dirname, "../../.github/workflows/pages.yml"), "utf8");
	for (const expected of [
		"branches: [main]", "workflow_dispatch:", "pages: write", "id-token: write",
		"npm --prefix backend ci", "npm --prefix backend run build:blink",
		"node backend/tools/pages-config.js frontend/config.js",
		"actions/configure-pages@v5", "actions/upload-pages-artifact@v3",
		"path: frontend", "actions/deploy-pages@v4", "name: github-pages"
	]) {
		assert.ok(workflow.includes(expected), "pages workflow must include " + expected);
	}
});
