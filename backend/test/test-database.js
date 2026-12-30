const { randomUUID } = require("node:crypto");
const { MongoClient } = require("mongodb");

// Each spawned test server gets its own disposable database so shared
// counters and records cannot leak between tests or across repeated runs.
function disposableDatabaseUri(baseUri, label = "spawned") {
	if (!baseUri) return baseUri;
	const url = new URL(baseUri);
	url.pathname = "/devtrack_" + label + "_" + randomUUID().replace(/-/g, "").slice(0, 16);
	return url.toString();
}

async function dropDatabase(uri) {
	if (!uri) return;
	const client = new MongoClient(uri);
	try {
		await client.connect();
		await client.db().dropDatabase();
	} finally {
		await client.close().catch(() => {});
	}
}

module.exports = { disposableDatabaseUri, dropDatabase };
