#!/usr/bin/env node
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const readline = require("node:readline");
const { once } = require("node:events");
const mongoose = require("mongoose");

const { EJSON } = mongoose.mongo.BSON;
const FORMAT = "devtrack-mongodb-backup";
const VERSION = 1;

function databaseFromUri(uri) {
	const match = /^mongodb(?:\+srv)?:\/\/[^/]+\/([^?]+)/.exec(String(uri || ""));
	if (!match) return "";
	try { return decodeURIComponent(match[1]); } catch { return ""; }
}

function validDatabaseName(name) {
	return typeof name === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(name);
}

function resolveDatabase(uri, requested) {
	const database = requested || databaseFromUri(uri);
	if (!validDatabaseName(database)) {
		throw new Error("Specify a database in the MongoDB URI or with --db.");
	}
	return database;
}

async function backupDatabase({ uri, database, outDir }) {
	if (!uri) throw new Error("Set MONGODB_URI or pass --uri.");
	if (!outDir) throw new Error("Pass --out with an empty or new backup directory.");
	const target = resolveDatabase(uri, database);
	await fsp.mkdir(outDir, { recursive: true });
	if ((await fsp.readdir(outDir)).length) throw new Error("Backup directory must be empty.");
	const client = new mongoose.mongo.MongoClient(uri);
	const manifest = { format: FORMAT, version: VERSION, createdAt: new Date().toISOString(), collections: [] };
	try {
		await client.connect();
		const db = client.db(target);
		const collections = (await db.listCollections({}, { nameOnly: true }).toArray())
			.map(item => item.name)
			.filter(name => !name.startsWith("system."))
			.sort();
		for (const name of collections) {
			const stream = fs.createWriteStream(path.join(outDir, name + ".jsonl"), { flags: "wx", encoding: "utf8" });
			let count = 0;
			try {
				const cursor = db.collection(name).find({}).sort({ _id: 1 });
				for await (const doc of cursor) {
					const line = EJSON.stringify(doc, { relaxed: false }) + "\n";
					if (!stream.write(line)) await once(stream, "drain");
					count++;
				}
				stream.end();
				await once(stream, "finish");
			} catch (error) {
				stream.destroy();
				throw error;
			}
			manifest.collections.push({ name, count });
		}
		// The manifest is written last so an interrupted backup is never mistaken for complete.
		await fsp.writeFile(path.join(outDir, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n", { flag: "wx" });
		return { ok: true, command: "backup", database: target, outDir: path.resolve(outDir),
			collections: manifest.collections, total: manifest.collections.reduce((sum, item) => sum + item.count, 0) };
	} finally {
		await client.close().catch(() => {});
	}
}

async function readJsonLines(file) {
	const records = [];
	const input = fs.createReadStream(file, { encoding: "utf8" });
	const lines = readline.createInterface({ input, crlfDelay: Infinity });
	try {
		for await (const line of lines) {
			if (!line.trim()) throw new Error("Backup file " + path.basename(file) + " contains an empty line.");
			records.push(EJSON.parse(line, { relaxed: false }));
		}
	} finally {
		lines.close();
		input.close();
	}
	return records;
}

async function restoreDatabase({ uri, database, inDir, confirmDatabase, replace = false }) {
	if (!uri) throw new Error("Set MONGODB_URI or pass --uri.");
	if (!inDir) throw new Error("Pass --in with the backup directory.");
	const target = resolveDatabase(uri, database);
	if (confirmDatabase !== target) {
		throw new Error("Restore requires --confirm-database " + target + " to match the target database name.");
	}
	const manifest = JSON.parse(await fsp.readFile(path.join(inDir, "manifest.json"), "utf8"));
	if (manifest?.format !== FORMAT || manifest?.version !== VERSION || !Array.isArray(manifest.collections)) {
		throw new Error("Unsupported or invalid backup manifest.");
	}
	const seen = new Set();
	const loaded = [];
	for (const entry of manifest.collections) {
		if (!entry || typeof entry.name !== "string" || !validDatabaseName(entry.name) || entry.name.startsWith("system.")
			|| !Number.isInteger(entry.count) || entry.count < 0 || seen.has(entry.name)) {
			throw new Error("Backup manifest contains an invalid collection entry.");
		}
		seen.add(entry.name);
		const records = await readJsonLines(path.join(inDir, entry.name + ".jsonl"));
		if (records.length !== entry.count) {
			throw new Error("Backup file " + entry.name + ".jsonl has " + records.length + " records; manifest expects " + entry.count + ".");
		}
		loaded.push({ name: entry.name, count: entry.count, records });
	}
	const client = new mongoose.mongo.MongoClient(uri);
	try {
		await client.connect();
		const db = client.db(target);
		const existing = new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map(item => item.name));
		if (!replace) {
			for (const item of loaded) {
				if (existing.has(item.name) && await db.collection(item.name).estimatedDocumentCount() > 0) {
					throw new Error("Target collection " + item.name + " already has data. Pass --replace to overwrite backup collections.");
				}
			}
		}
		const restored = [];
		for (const item of loaded) {
			if (existing.has(item.name)) await db.collection(item.name).drop();
			if (!item.records.length) {
				await db.createCollection(item.name);
			} else {
				for (let index = 0; index < item.records.length; index += 500) {
					await db.collection(item.name).insertMany(item.records.slice(index, index + 500), { ordered: true });
				}
			}
			const actual = await db.collection(item.name).countDocuments({});
			if (actual !== item.count) throw new Error("Restored " + actual + " records for " + item.name + "; expected " + item.count + ".");
			restored.push({ name: item.name, count: actual });
		}
		return { ok: true, command: "restore", database: target, inDir: path.resolve(inDir),
			collections: restored, total: restored.reduce((sum, item) => sum + item.count, 0), verified: true };
	} finally {
		await client.close().catch(() => {});
	}
}

function parseArgs(argv) {
	const [command, ...rest] = argv;
	const options = { replace: false, help: false };
	const flags = { "--uri": "uri", "--db": "db", "--out": "out", "--in": "in", "--confirm-database": "confirmDatabase" };
	for (let index = 0; index < rest.length; index++) {
		const arg = rest[index];
		if (arg === "--help" || arg === "-h") options.help = true;
		else if (arg === "--replace") options.replace = true;
		else if (Object.hasOwn(flags, arg)) {
			const value = rest[++index];
			if (value === undefined || value.startsWith("--")) throw new Error("Missing value for " + arg);
			options[flags[arg]] = value;
		} else throw new Error("Unknown argument: " + arg);
	}
	return { command, options };
}

const usage = "Usage:\n"
	+ "  node tools/backup-restore.js backup [--uri <mongodb-uri>] [--db <name>] --out <new-directory>\n"
	+ "  node tools/backup-restore.js restore [--uri <mongodb-uri>] [--db <name>] --in <directory> --confirm-database <name> [--replace]\n"
	+ "When --uri is omitted, MONGODB_URI is used. Restore targets the database named in --db or the URI.";

async function main(argv = process.argv.slice(2)) {
	if (argv.includes("--help") || argv.includes("-h")) { console.log(usage); return null; }
	const { command, options } = parseArgs(argv);
	if (!command) { console.log(usage); return null; }
	const uri = options.uri || process.env.MONGODB_URI;
	if (command === "backup") {
		return backupDatabase({ uri, database: options.db, outDir: options.out });
	}
	if (command === "restore") {
		return restoreDatabase({ uri, database: options.db, inDir: options.in,
			confirmDatabase: options.confirmDatabase, replace: options.replace });
	}
	throw new Error("Unknown command: " + command + "\n" + usage);
}

if (require.main === module) {
	main().then(result => {
		if (result) console.log(JSON.stringify(result, null, 2));
	}).catch(error => {
		console.error(error.message);
		process.exitCode = 1;
	});
}

module.exports = { backupDatabase, restoreDatabase, databaseFromUri, parseArgs, main };
