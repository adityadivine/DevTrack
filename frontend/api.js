const devtrackApiOrigin = ["localhost", "127.0.0.1"].includes(location.hostname) && location.port === "5500"
	? location.protocol + "//" + location.hostname + ":3000"
	: location.origin;

async function devtrackRequest(path, { method = "GET", authenticated = false, body } = {}) {
	const headers = { Accept: "application/json" };
	if (authenticated) headers.Authorization = "Bearer " + localStorage.getItem("token");
	if (body !== undefined) headers["Content-Type"] = "application/json";
	let response;
	try {
		response = await fetch(devtrackApiOrigin + path, {
			method, headers, body: body === undefined ? undefined : JSON.stringify(body),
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
		location.replace("login.html");
		throw new Error("Your session has expired. Sign in again.");
	}
	const result = await response.json().catch(() => null);
	if (!response.ok || result === null) throw new Error(result?.error || "DevTrack could not complete the request.");
	return result;
}
