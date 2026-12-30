const { rateLimit } = require("express-rate-limit");

// Shared counters for deployments with more than one process. Each limiter has
// its own key prefix so separate budgets cannot overwrite each other. Windows
// reset atomically in MongoDB and a TTL index removes expired counters.
function createMongoRateLimitStore({ getCollection, prefix = "auth", windowMs = 15 * 60 * 1000 } = {}) {
	const local = new Map();
	let activeWindowMs = windowMs;

	function localIncrement(id, now) {
		let entry = local.get(id);
		if (!entry || entry.resetAt <= now) entry = { count: 0, resetAt: now + activeWindowMs };
		entry.count++;
		local.set(id, entry);
		return { totalHits: entry.count, resetTime: new Date(entry.resetAt) };
	}

	function localKey(key) {
		return prefix + ":" + String(key);
	}

	return {
		localKeys: false,
		init(options) {
			if (Number.isFinite(options?.windowMs) && options.windowMs > 0) activeWindowMs = options.windowMs;
		},
		async increment(key) {
			const id = localKey(key);
			const nowMs = Date.now();
			const now = new Date(nowMs);
			const nextReset = new Date(nowMs + activeWindowMs);
			let collection = null;
			try { collection = typeof getCollection === "function" ? getCollection() : null; }
			catch { collection = null; }
			if (!collection) return localIncrement(id, nowMs);
			try {
				let lastError;
				for (let attempt = 0; attempt < 4; attempt++) {
					try {
						const result = await collection.findOneAndUpdate(
							{ _id: id },
							[{
								$set: {
									count: {
										$cond: [
											{ $lte: [{ $ifNull: ["$resetAt", new Date(0)] }, now] },
											1,
											{ $add: [{ $ifNull: ["$count", 0] }, 1] }
										]
									},
									resetAt: {
										$cond: [
											{ $lte: [{ $ifNull: ["$resetAt", new Date(0)] }, now] },
											nextReset,
											"$resetAt"
										]
									},
									updatedAt: now
								}
							}],
							{ upsert: true, returnDocument: "after" }
						);
						const doc = result?.value ?? result;
						if (doc && Number.isFinite(doc.count) && doc.resetAt) {
							return { totalHits: doc.count, resetTime: new Date(doc.resetAt) };
						}
						lastError = new Error("Rate limit counter was not returned");
					} catch (error) {
						lastError = error;
						if (error?.code !== 11000) throw error;
					}
				}
				throw lastError ?? new Error("Rate limit counter failed");
			} catch {
				// If the counter store is temporarily unavailable, keep a local
				// per-process guard instead of failing every authentication request.
				return localIncrement(id, nowMs);
			}
		},
		async decrement(key) {
			const id = localKey(key);
			const nowMs = Date.now();
			const localEntry = local.get(id);
			if (localEntry && localEntry.count > 0 && localEntry.resetAt > nowMs) localEntry.count--;
			const now = new Date(nowMs);
			let collection = null;
			try { collection = typeof getCollection === "function" ? getCollection() : null; }
			catch { collection = null; }
			if (!collection) return;
			try {
				await collection.updateOne(
					{ _id: id, resetAt: { $gt: now }, count: { $gt: 0 } },
					{ $inc: { count: -1 }, $set: { updatedAt: now } }
				);
			} catch { /* The in-memory fallback already adjusted its own bucket. */ }
		},
		async resetKey(key) {
			const id = localKey(key);
			local.delete(id);
			let collection = null;
			try { collection = typeof getCollection === "function" ? getCollection() : null; }
			catch { collection = null; }
			if (!collection) return;
			try { await collection.deleteOne({ _id: id }); } catch { /* Best effort. */ }
		}
	};
}

function createAuthLimiter({ limit = 20, windowMs = 15 * 60 * 1000, skipSuccessfulRequests = false, getCollection, prefix = "auth" } = {}) {
	const store = typeof getCollection === "function"
		? createMongoRateLimitStore({ getCollection, prefix, windowMs })
		: undefined;
	return rateLimit({
		windowMs, limit, skipSuccessfulRequests,
		standardHeaders: "draft-8",
		legacyHeaders: false,
		message: { error: "Too many attempts. Wait and try again." },
		...(store && { store })
	});
}

module.exports = { createAuthLimiter, createMongoRateLimitStore };
