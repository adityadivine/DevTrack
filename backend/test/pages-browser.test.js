const { test } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs/promises");
const path = require("node:path");

const browserModule = process.env.BLINK_BROWSER_MODULE;
const browserExecutable = process.env.BLINK_BROWSER_EXECUTABLE;
const frontend = path.resolve(__dirname, "../../frontend");

test("the static frontend works from a GitHub Pages style project subpath", {
	skip: !browserModule || !browserExecutable ? "Set BLINK_BROWSER_MODULE and BLINK_BROWSER_EXECUTABLE for browser checks" : false,
	timeout: 30000
}, async () => {
	const requested = [];
	const server = http.createServer(async (request, response) => {
		try {
			const pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
			requested.push(pathname);
			if (!pathname.startsWith("/DevTrack/")) { response.writeHead(404); response.end(); return; }
			const relative = pathname.slice("/DevTrack/".length) || "index.html";
			const file = path.resolve(frontend, relative);
			if (!file.startsWith(frontend + path.sep)) { response.writeHead(403); response.end(); return; }
			const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json" };
			const body = await fs.readFile(file);
			response.writeHead(200, { "Content-Type": types[path.extname(file)] || "application/octet-stream" });
			response.end(body);
		} catch {
			response.writeHead(404);
			response.end();
		}
	});
	await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
	let browser;
	try {
		const base = "http://127.0.0.1:" + server.address().port;
		const { chromium } = require(browserModule);
		browser = await chromium.launch({ executablePath: browserExecutable, headless: true });
		const page = await browser.newPage();
		page.setDefaultTimeout(8000);
		const errors = [];
		page.on("pageerror", error => errors.push(error.message));
		await page.goto(base + "/DevTrack/index.html");
		assert.equal(await page.getByRole("heading", { level: 1 }).textContent(), "Prepare for your next technical interview.");
		await page.getByRole("link", { name: "Try the demo", exact: true }).click();
		await page.waitForURL("**/DevTrack/dashboard.html?demo=1");
		await page.getByRole("heading", { name: "Overview", exact: true }).waitFor();
		await page.getByText("Sample data. Edits stay in this browser.").waitFor();
		assert.equal(await page.evaluate(() => window.DEVTRACK_API_ORIGIN), "");
		await page.goto(base + "/DevTrack/dashboard.html?demo=1#practice");
		await page.getByRole("button", { name: "Edit Merge Intervals" }).waitFor();

		const graphResult = await page.evaluate(() => new Promise((resolve, reject) => {
			const worker = new Worker("blink/graph-worker.js");
			const timeout = setTimeout(() => { worker.terminate(); reject(new Error("Graph worker timed out")); }, 5000);
			worker.onmessage = event => { clearTimeout(timeout); worker.terminate(); resolve(event.data); };
			worker.onerror = () => { clearTimeout(timeout); worker.terminate(); reject(new Error("Graph worker failed")); };
			worker.postMessage({
				id: 1, query: "queue traversal",
				documents: [{ type: "practice", id: "p1", title: "Graph search", field: "notes",
					content: "Breadth first search uses a queue." }],
				workspace: { practice: [{ _id: "p1", problem: "Graph search", state: "Solved", solvedAt: "2026-01-02", notes: "Breadth first" }], applications: [] },
				today: "2026-01-04"
			});
		}));
		assert.equal(graphResult.evidence, "sufficient");
		assert.equal(graphResult.hits[0].id, "p1");
		assert.equal(errors.length, 0, errors.join("\n"));
		assert.ok(requested.includes("/DevTrack/config.js"), "config.js must load from the project subpath");
		assert.ok(requested.includes("/DevTrack/blink/graph-worker.js"), "Blink worker must load from the project subpath");
		assert.equal(requested.filter(pathname => pathname !== "/favicon.ico").every(pathname => pathname.startsWith("/DevTrack/")), true,
			"the static site must not request assets from the domain root: " + requested.join(", "));
	} finally {
		if (browser) await browser.close();
		await new Promise(resolve => server.close(resolve));
	}
});
