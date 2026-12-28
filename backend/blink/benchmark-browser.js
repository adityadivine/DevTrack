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
	const retrieval = await fs.readFile(path.join(frontend, "blink/retrieval.js"));
	const server = http.createServer((request, response) => {
		if (request.url === "/retrieval.js") {
			response.writeHead(200, { "Content-Type": "text/javascript" });
			response.end(retrieval);
		} else {
			response.writeHead(200, { "Content-Type": "text/html" });
			response.end('<!doctype html><script src="/retrieval.js"></script>');
		}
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
		console.log(JSON.stringify({ platform: os.platform(), release: os.release(), cpu: os.cpus()[0]?.model,
			browser: browser.version(), results, notes: "Warm synthetic runs; heap is a browser-reported snapshot, not peak memory. No model inference." }, null, 2));
	} finally {
		if (browser) await browser.close();
		await new Promise(resolve => server.close(resolve));
	}
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
