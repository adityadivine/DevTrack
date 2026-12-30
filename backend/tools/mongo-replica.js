#!/usr/bin/env node
// Initializes a disposable single-node MongoDB replica set for transactional
// integration tests. Never point this at a shared or production deployment.
const { MongoClient } = require("mongodb");

async function initReplicaSet(uri, { timeoutMs = 30000, log = console.log } = {}) {
	if (!uri) throw new Error("Provide a MongoDB URI, for example mongodb://127.0.0.1:27018");
	const parsed = new URL(uri);
	const host = parsed.host;
	if (!host) throw new Error("MongoDB URI must include a host and port");
	const client = new MongoClient(uri, { directConnection: true, serverSelectionTimeoutMS: 2000 });
	let connected = false;
	const connectDeadline = Date.now() + timeoutMs;
	while (!connected) {
		try { await client.connect(); connected = true; }
		catch (error) {
			if (Date.now() >= connectDeadline) throw error;
			await new Promise(resolve => setTimeout(resolve, 500));
		}
	}
	try {
		const admin = client.db("admin");
		const status = await admin.command({ replSetGetStatus: 1 }).catch(() => null);
		if (!status) {
			const hello = await admin.command({ hello: 1 });
			if (!hello.setName) {
				try {
					await admin.command({
						replSetInitiate: { _id: "rs0", members: [{ _id: 0, host }] }
					});
				} catch (error) {
					// AlreadyInitialized is safe when two jobs race to initialize.
					if (error.code !== 23) throw error;
				}
			}
		}
		const deadline = Date.now() + timeoutMs;
		while (Date.now() < deadline) {
			const hello = await admin.command({ hello: 1 });
			if (hello.isWritablePrimary) {
				log("Replica set " + (hello.setName ?? "rs0") + " is writable primary at " + host);
				return { setName: hello.setName ?? "rs0", host };
			}
			await new Promise(resolve => setTimeout(resolve, 250));
		}
		throw new Error("Replica set did not elect a writable primary within " + timeoutMs + "ms");
	} finally {
		await client.close();
	}
}

if (require.main === module) {
	initReplicaSet(process.argv[2] || process.env.MONGODB_TRANSACTION_URI).catch(error => {
		console.error(error.message);
		process.exitCode = 1;
	});
}

module.exports = { initReplicaSet };
