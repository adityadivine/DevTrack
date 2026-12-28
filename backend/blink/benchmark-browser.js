// Optional local browser benchmark; does not load a model or private workspace data.
const http = require("node:http");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");

async function main() {
	const browserModule = process.env.BLINK_BROWSER_MODULE;
	const executablePath = process.env.BLINK_BROWSER_EXECUTABLE;
	if (!browserModule || !executablePath) throw new Error("Set BLINK_BROWSER_MODULE and BLINK_BROWSER_EXECUTABLE.");
	const frontend = path.resolve(__dirname, "../../frontend");
	const server = http.createServer(async (request, response) => {
		try {
			const pathname = new URL(request.url, "http://localhost").pathname;
			if (pathname === "/") {
				response.writeHead(200, { "Content-Type": "text/html" });
				response.end('<!doctype html><script src="/blink/retrieval.js"></script>');
				return;
			}
			if (pathname.startsWith("/blink/")) {
				const file = path.resolve(frontend, "." + pathname);
				if (!file.startsWith(frontend + path.sep)) throw new Error("Invalid path");
				response.writeHead(200, { "Content-Type": "text/javascript" });
				response.end(await fs.readFile(file));
				return;
			}
			response.writeHead(404);
			response.end();
		} catch { response.writeHead(404); response.end(); }
	});
	await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
	let browser;
	try {
		browser = await require(browserModule).chromium.launch({ executablePath, headless: true });
		const page = await browser.newPage();
		await page.goto(`http://127.0.0.1:${server.address().port}/`);
		const results = await page.evaluate(() => {
			const median = values => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
			return [100, 1000, 5000].map(count => {
				const workspace = { practice: Array.from({ length: count }, (_, i) => ({
					_id: String(i), problem: "Synthetic problem " + i, state: "Solved",
					tags: [i % 7 ? "arrays" : "graphs"], notes: "Review boundary cases and queue traversal for this synthetic record."
				})) };
				const build = [], search = [];
				let chunks = 0;
				for (let iteration = 0; iteration < 6; iteration++) {
					const start = performance.now(), docs = BlinkRetrieval.documents(workspace), built = performance.now();
					BlinkRetrieval.search("graph queue boundary", docs, 40);
					const finished = performance.now();
					chunks = docs.length;
					if (iteration) { build.push(built - start); search.push(finished - built); }
				}
				return { records: count, chunks, medianBuildMs: median(build), medianSearchMs: median(search),
					heapBytes: performance.memory?.usedJSHeapSize ?? null };
			});
		});
		const graphResults = await page.evaluate(async () => {
			const median = values => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
			const ask = (worker, payload) => new Promise((resolve, reject) => {
				const timeout = setTimeout(() => reject(new Error("Graph worker timed out")), 10000);
				const handler = event => {
					if (event.data.id !== payload.id) return;
					clearTimeout(timeout);
					worker.removeEventListener("message", handler);
					event.data.error ? reject(new Error(event.data.error)) : resolve(event.data);
				};
				worker.addEventListener("message", handler);
				worker.postMessage(payload);
			});
			const results = [];
			for (const count of [100, 1000, 5000]) {
				const workspace = { practice: Array.from({ length: count }, (_, i) => ({
					_id: String(i), problem: "Synthetic problem " + i, state: "Solved",
					tags: [i % 7 ? "arrays" : "graphs"], notes: "Review boundary cases and queue traversal for this synthetic record."
				})) };
				const docs = BlinkRetrieval.documents(workspace);
				const worker = new Worker("/blink/graph-worker.js");
				const times = [];
				let response;
				for (let iteration = 0; iteration < 4; iteration++) {
					const start = performance.now();
					response = await ask(worker, { id: iteration, query: "queue traversal boundary", documents: docs,
						workspace: { practice: workspace.practice, applications: [] }, today: "2026-01-04" });
					if (iteration) times.push(performance.now() - start);
				}
				worker.terminate();
				results.push({ records: count, chunks: docs.length, hits: response.hits.length,
					evidence: response.evidence, medianInvokeMs: median(times) });
			}
			return results;
		});
		console.log(JSON.stringify({ platform: os.platform(), release: os.release(), cpu: os.cpus()[0]?.model,
			browser: browser.version(), results, graphResults,
			notes: "Warm synthetic runs; heap is a browser-reported snapshot, not peak memory. Graph timings include structured-clone and worker messaging. No model inference." }, null, 2));
	} finally {
		if (browser) await browser.close();
		await new Promise(resolve => server.close(resolve));
	}
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
