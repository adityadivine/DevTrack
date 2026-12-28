const devtrackApiOrigin = ["localhost", "127.0.0.1"].includes(location.hostname) && location.port === "5500"
	? location.protocol + "//" + location.hostname + ":3000"
	: location.origin;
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
