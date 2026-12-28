const devtrackConfiguredApiOrigin = (() => {
	const configured = typeof window.DEVTRACK_API_ORIGIN === "string"
		? window.DEVTRACK_API_ORIGIN.trim().replace(/\/+$/, "")
		: "";
	if (!configured) return "";
	try {
		const url = new URL(configured);
		if (!["http:", "https:"].includes(url.protocol) || url.username || url.password
			|| url.search || url.hash || url.origin !== configured) return "";
		return url.origin;
	} catch {
		return "";
	}
})();
const devtrackApiOrigin = devtrackConfiguredApiOrigin
	|| (["localhost", "127.0.0.1"].includes(location.hostname) && location.port === "5500"
		? location.protocol + "//" + location.hostname + ":3000"
		: location.origin);
const devtrackSameOrigin = devtrackApiOrigin === location.origin;

function devtrackCookie(name) {
	for (const part of document.cookie.split(";")) {
		const index = part.indexOf("=");
		if (index < 1) continue;
		if (part.slice(0, index).trim() === name) {
			try { return decodeURIComponent(part.slice(index + 1).trim()); } catch { return ""; }
		}
	}
	return "";
}

async function devtrackRequest(path, { method = "GET", authenticated = false, body } = {}) {
	const headers = { Accept: "application/json" };
	if (authenticated) {
		// A stored bearer token keeps the separately hosted static frontend and
		// older clients working. Same-origin sign-ins use the HttpOnly session cookie.
		const token = localStorage.getItem("token");
		if (token) headers.Authorization = "Bearer " + token;
		else if (!["GET", "HEAD", "OPTIONS"].includes(method)) {
			const csrf = devtrackCookie("devtrack_csrf");
			if (csrf) headers["X-CSRF-Token"] = csrf;
		}
	}
	if (body !== undefined) headers["Content-Type"] = "application/json";
	let response;
	try {
		response = await fetch(devtrackApiOrigin + path, {
			method, headers, credentials: devtrackSameOrigin ? "same-origin" : "omit",
			body: body === undefined ? undefined : JSON.stringify(body),
			signal: AbortSignal.timeout(12000)
		});
	} catch {
		throw new Error("Could not reach DevTrack. Check your connection and try again.");
	}
	if (authenticated && response.status === 401) {
		if (typeof closeBlinkModels === "function") closeBlinkModels();
		if (typeof BlinkVectorStore !== "undefined") {
			try { await BlinkVectorStore.clear(); } catch { /* Storage may be unavailable. */ }
		}
		localStorage.removeItem("token");
		if (!/\/login\.html$/.test(location.pathname)) location.replace("login.html");
		throw new Error("Your session has expired. Sign in again.");
	}
	const result = await response.json().catch(() => null);
	if (!response.ok || result === null) throw new Error(result?.error || "DevTrack could not complete the request.");
	return result;
}

const devtrackCollectionPaths = {
	practice: "/api/v1/practice",
	applications: "/api/v1/applications",
	sheets: "/api/v1/sheets"
};

async function devtrackLoadPages(path, { limit = 100, maxPages = 200 } = {}) {
	if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error("Invalid page size.");
	const items = [];
	const seen = new Set();
	let cursor = "";
	for (let page = 0; page < maxPages; page++) {
		const query = "?limit=" + limit + (cursor ? "&cursor=" + encodeURIComponent(cursor) : "");
		const result = await devtrackRequest(path + query, { authenticated: true });
		if (!result || !Array.isArray(result.items)
			|| !(result.nextCursor === null || (typeof result.nextCursor === "string" && result.nextCursor.length > 0))) {
			throw new Error("DevTrack returned an invalid page.");
		}
		for (const item of result.items) {
			const id = item && typeof item === "object" ? String(item._id ?? "") : "";
			if (!id) throw new Error("DevTrack returned a record without a stable ID.");
			if (seen.has(id)) throw new Error("DevTrack returned a duplicate record while paging.");
			seen.add(id);
			items.push(item);
		}
		if (result.nextCursor === null) return items;
		if (result.nextCursor === cursor) throw new Error("DevTrack returned a repeating page cursor.");
		cursor = result.nextCursor;
	}
	throw new Error("This workspace is too large to load at once.");
}

function devtrackLoadCollection(kind) {
	const path = devtrackCollectionPaths[kind];
	if (!path) throw new Error("Unknown collection.");
	return devtrackLoadPages(path);
}
