"use strict";

const BlinkVectorStore = (() => {
	const databaseName = "devtrack-blink-vectors-v1";
	const storeName = "vectors";
	const revision = "Xenova/all-MiniLM-L6-v2@5356e92506bd45bf15c2295d5c8e19b5bc7abf94:q8";
	let database;
	let activeScope;
	let epoch = 0;

	async function scopeFor(token, demo) {
		if (demo) return "demo";
		if (!token) throw new Error("Sign in before using local vector storage.");
		const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
		return "session-" + [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
	}

	function open() {
		if (database) return Promise.resolve(database);
		return new Promise((resolve, reject) => {
			const request = indexedDB.open(databaseName, 1);
			request.onupgradeneeded = () => request.result.createObjectStore(storeName, { keyPath: "key" });
			request.onerror = () => reject(new Error("Local vector storage is unavailable."));
			request.onsuccess = () => {
				database = request.result;
				database.onversionchange = () => { database.close(); database = null; };
				resolve(database);
			};
		});
	}

	function transactionDone(transaction) {
		return new Promise((resolve, reject) => {
			transaction.oncomplete = () => resolve();
			transaction.onabort = transaction.onerror = () => reject(new Error("Local vector storage could not be updated."));
		});
	}

	async function initialize(scope) {
		const version = epoch;
		const db = await open();
		if (version !== epoch) throw new Error("Local vector storage session changed.");
		const transaction = db.transaction(storeName, "readwrite");
		const store = transaction.objectStore(storeName);
		const cursor = store.openCursor();
		cursor.onsuccess = () => {
			const current = cursor.result;
			if (!current) return;
			if (current.value.scope !== scope || current.value.revision !== revision) current.delete();
			current.continue();
		};
		await transactionDone(transaction);
		if (version !== epoch) throw new Error("Local vector storage session changed.");
		activeScope = scope;
	}

	async function fingerprint(content) {
		const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(revision + "\n" + content));
		return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
	}

	async function load(scope, keys) {
		if (scope !== activeScope) throw new Error("Local vector storage session changed.");
		const db = await open();
		const transaction = db.transaction(storeName, "readonly");
		const store = transaction.objectStore(storeName);
		const requests = keys.map(key => store.get(scope + ":" + key));
		const values = await Promise.all(requests.map(request => new Promise((resolve, reject) => {
			request.onsuccess = () => resolve(request.result?.vector ?? null);
			request.onerror = () => reject(new Error("Local vector storage could not be read."));
		})));
		return values;
	}

	async function save(scope, entries) {
		const version = epoch;
		if (scope !== activeScope) throw new Error("Local vector storage session changed.");
		const db = await open();
		if (version !== epoch || scope !== activeScope) throw new Error("Local vector storage session changed.");
		const transaction = db.transaction(storeName, "readwrite");
		const store = transaction.objectStore(storeName);
		for (const entry of entries) store.put({ key: scope + ":" + entry.hash, scope, revision, vector: entry.vector });
		await transactionDone(transaction);
	}

	async function prune(scope, allowed) {
		const version = epoch;
		if (scope !== activeScope) throw new Error("Local vector storage session changed.");
		const keep = new Set(allowed.map(key => scope + ":" + key));
		const db = await open();
		if (version !== epoch || scope !== activeScope) throw new Error("Local vector storage session changed.");
		const transaction = db.transaction(storeName, "readwrite");
		const cursor = transaction.objectStore(storeName).openCursor();
		cursor.onsuccess = () => {
			const current = cursor.result;
			if (!current) return;
			if (current.value.scope === scope && !keep.has(current.key)) current.delete();
			current.continue();
		};
		await transactionDone(transaction);
	}

	async function clear() {
		epoch++;
		activeScope = undefined;
		const db = await open();
		const transaction = db.transaction(storeName, "readwrite");
		transaction.objectStore(storeName).clear();
		await transactionDone(transaction);
	}

	async function clearIfPresent() {
		epoch++;
		activeScope = undefined;
		if (typeof indexedDB === "undefined") return;
		if (!database && typeof indexedDB.databases === "function") {
			const databases = await indexedDB.databases();
			if (!databases.some(entry => entry.name === databaseName)) return;
		}
		await clear();
	}

	return { scopeFor, initialize, fingerprint, load, save, prune, clear, clearIfPresent };
})();
