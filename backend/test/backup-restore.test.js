const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const mongoose = require("mongoose");
const { backupDatabase, restoreDatabase, databaseFromUri, parseArgs } = require("../tools/backup-restore");

const uri = process.env.MONGODB_URI;
const { ObjectId } = mongoose.Types;

test("backup and restore helpers validate arguments and URIs", () => {
	assert.equal(databaseFromUri("mongodb://127.0.0.1:27017/devtrack_test"), "devtrack_test");
	assert.equal(databaseFromUri("mongodb+srv://cluster.example.test/sample?retryWrites=true"), "sample");
	assert.equal(databaseFromUri("mongodb://127.0.0.1:27017/"), "");
	assert.throws(() => parseArgs(["backup", "--uri"]), /Missing value/);
	assert.throws(() => parseArgs(["backup", "--unknown"]), /Unknown argument/);
	assert.equal(parseArgs(["restore", "--confirm-database", "target", "--replace"]).options.replace, true);
});

test("backup and restore preserve EJSON types, reconcile counts and require confirmation", {
	skip: uri ? false : "Set MONGODB_URI for the disposable MongoDB restore drill",
	timeout: 30000
}, async () => {
	const suffix = randomUUID().slice(0, 8);
	const sourceName = "devtrack_backup_" + suffix;
	const targetName = "devtrack_restore_" + suffix;
	const root = await fsp.mkdtemp(path.join(os.tmpdir(), "devtrack-backup-test-"));
	const outDir = path.join(root, "snapshot");
	const client = new mongoose.mongo.MongoClient(uri);
	try {
		await client.connect();
		const source = client.db(sourceName);
		const id = new ObjectId();
		await source.collection("users").insertOne({
			_id: id, name: "Synthetic User", email: "synthetic@example.test", createdAt: new Date("2026-01-02T03:04:05.678Z"), tokenVersion: 2
		});
		await source.collection("dsa").insertMany([
			{ _id: new ObjectId(), userId: String(id), problem: "Graph search", tags: ["graphs"], notes: "line 1\nline 2", solvedAt: new Date("2026-01-03T00:00:00.000Z") },
			{ _id: new ObjectId(), userId: String(id), problem: "Binary search", tags: [], notes: "" }
		]);
		await source.collection("empty").insertOne({ _id: new ObjectId(), temporary: true });
		await source.collection("empty").deleteMany({});

		const backup = await backupDatabase({ uri, database: sourceName, outDir });
		assert.equal(backup.ok, true);
		assert.equal(backup.total, 3);
		assert.deepEqual(backup.collections, [{ name: "dsa", count: 2 }, { name: "empty", count: 0 }, { name: "users", count: 1 }]);
		const manifest = JSON.parse(await fsp.readFile(path.join(outDir, "manifest.json"), "utf8"));
		assert.equal(manifest.format, "devtrack-mongodb-backup");
		assert.equal(manifest.version, 1);
		const userLine = (await fsp.readFile(path.join(outDir, "users.jsonl"), "utf8")).trim();
		assert.match(userLine, /"\$oid"/);
		assert.match(userLine, /"\$date"/);
		assert.equal(JSON.stringify(manifest).includes("synthetic@example.test"), false);

		await assert.rejects(() => restoreDatabase({ uri, database: targetName, inDir: outDir, confirmDatabase: sourceName }),
			/confirm-database/);
		const target = client.db(targetName);
		assert.equal(await target.listCollections().toArray().then(items => items.length), 0);

		const restored = await restoreDatabase({ uri, database: targetName, inDir: outDir, confirmDatabase: targetName });
		assert.equal(restored.ok, true);
		assert.equal(restored.verified, true);
		assert.equal(restored.total, 3);
		const restoredUser = await target.collection("users").findOne({ _id: id });
		assert.equal(restoredUser.name, "Synthetic User");
		assert.ok(restoredUser.createdAt instanceof Date);
		assert.equal(restoredUser.createdAt.toISOString(), "2026-01-02T03:04:05.678Z");
		assert.equal(restoredUser.tokenVersion, 2);
		const restoredProblems = await target.collection("dsa").find({}).sort({ problem: 1 }).toArray();
		assert.equal(restoredProblems.length, 2);
		assert.equal(restoredProblems[0].problem, "Binary search");
		assert.equal(restoredProblems[1].notes, "line 1\nline 2");
		assert.ok(restoredProblems[1]._id instanceof ObjectId);
		assert.ok(restoredProblems[1].solvedAt instanceof Date);
		assert.equal(await target.collection("empty").countDocuments({}), 0);

		await assert.rejects(() => restoreDatabase({ uri, database: targetName, inDir: outDir, confirmDatabase: targetName }),
			/already has data/);
		await target.collection("dsa").insertOne({ _id: new ObjectId(), problem: "Extra local record" });
		const replaced = await restoreDatabase({ uri, database: targetName, inDir: outDir, confirmDatabase: targetName, replace: true });
		assert.equal(replaced.total, 3);
		assert.equal(await target.collection("dsa").countDocuments({}), 2);

		const corruptDir = path.join(root, "corrupt");
		await fsp.cp(outDir, corruptDir, { recursive: true });
		const dsaFile = path.join(corruptDir, "dsa.jsonl");
		const lines = (await fsp.readFile(dsaFile, "utf8")).split("\n").filter(Boolean);
		await fsp.writeFile(dsaFile, lines.slice(0, 1).join("\n") + "\n");
		await assert.rejects(() => restoreDatabase({ uri, database: targetName, inDir: corruptDir, confirmDatabase: targetName, replace: true }),
			/manifest expects 2/);
		assert.equal(await target.collection("dsa").countDocuments({}), 2, "failed restore must not clear target data");
	} finally {
		await client.db(sourceName).dropDatabase().catch(() => {});
		await client.db(targetName).dropDatabase().catch(() => {});
		await client.close();
		fs.rmSync(root, { recursive: true, force: true });
	}
});
