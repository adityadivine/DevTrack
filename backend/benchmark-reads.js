// Destructive only to the synthetic account this script creates in a dedicated local database.
const mongoose = require("mongoose");
const { randomUUID } = require("node:crypto");
const { performance } = require("node:perf_hooks");

async function main() {
	const origin = new URL(process.env.DEVTRACK_TEST_URL || "http://invalid.local");
	const mongo = new URL(process.env.MONGODB_URI || "mongodb://invalid.local/invalid");
	const loopback = hostname => ["127.0.0.1", "localhost", "[::1]"].includes(hostname);
	if (process.env.DEVTRACK_ALLOW_BENCHMARK !== "1" || !loopback(origin.hostname) || !loopback(mongo.hostname)
		|| !/^\/devtrack_benchmark_[a-z0-9_]+$/i.test(mongo.pathname)) {
		throw new Error("Use loopback services, a devtrack_benchmark_* database and DEVTRACK_ALLOW_BENCHMARK=1.");
	}
	const marker = randomUUID();
	const concurrency = 5;
	const identity = { email: marker + "@benchmark.invalid", password: "BenchOnly123!" };
	let token, account, connection;
	async function request(route, options = {}) {
		const response = await fetch(origin.origin + route, { method: options.method ?? "GET", headers: {
			...(options.body ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: "Bearer " + token } : {})
		}, body: options.body ? JSON.stringify(options.body) : undefined });
		const body = await response.json();
		if (!response.ok) throw new Error("Benchmark API request failed with status " + response.status);
		return body;
	}
	try {
		await request("/register", { method: "POST", body: { ...identity, name: "Synthetic Benchmark" } });
		token = (await request("/login", { method: "POST", body: identity })).token;
		account = await request("/api/account");
		connection = await mongoose.createConnection(mongo.toString()).asPromise();
		const syntheticUser = await connection.collection("users").findOne({ _id: new mongoose.Types.ObjectId(account._id), email: identity.email });
		if (!syntheticUser) throw new Error("The API and benchmark database do not match.");
		const collection = connection.collection("dsas");
		const samples = [];
		let count = 0;
		for (const target of [100, 1000, 5000]) {
			const rows = Array.from({ length: target - count }, (_, index) => ({
				problem: "Synthetic problem " + (count + index), platform: marker, difficulty: "Easy", state: "Solved",
				userId: String(account._id), tags: ["benchmark"], notes: "Synthetic benchmark record.", createdAt: new Date(), updatedAt: new Date()
			}));
			await collection.insertMany(rows);
			count = target;
			for (const [mode, route] of [["full", "/dsa"], ["page", "/api/v1/practice?limit=100"]]) {
				await request(route);
				const durations = [];
				await Promise.all(Array.from({ length: concurrency }, async () => {
					for (let iteration = 0; iteration < 4; iteration++) {
						const start = performance.now();
						const data = await request(route);
						durations.push(performance.now() - start);
						if ((mode === "full" ? data.length : data.items.length) !== (mode === "full" ? target : 100)) {
							throw new Error("Unexpected synthetic record count.");
						}
					}
				}));
				durations.sort((a, b) => a - b);
				samples.push({ records: target, mode, samples: durations.length, p50Ms: durations[9], p95Ms: durations[18] });
			}
		}
		console.log(JSON.stringify({ concurrency, samples, note: "Warm local requests from one synthetic account, including JSON parsing; not a representative staging load test." }, null, 2));
	} finally {
		if (connection) {
			try {
				if (account) {
					await connection.collection("dsas").deleteMany({ userId: String(account._id), platform: marker });
					await connection.collection("users").deleteOne({ _id: new mongoose.Types.ObjectId(account._id), email: identity.email });
				}
			} finally { await connection.close(); }
		}
	}
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
