const { randomUUID } = require("node:crypto");

const requestIdPattern = /^[A-Za-z0-9._-]{8,64}$/;

function requestIdFrom(value) {
	return typeof value === "string" && requestIdPattern.test(value) ? value : randomUUID();
}

function safePath(url) {
	const raw = String(url || "/");
	const end = raw.search(/[?#]/);
	const pathname = end === -1 ? raw : raw.slice(0, end);
	return pathname.length > 200 ? pathname.slice(0, 200) : pathname;
}

function requestLogEntry(req, res, durationMs) {
	return {
		time: new Date().toISOString(),
		level: res.statusCode >= 500 ? "error" : res.statusCode >= 400 ? "warn" : "info",
		event: "http_request",
		requestId: req.requestId,
		method: req.method,
		path: safePath(req.originalUrl || req.url),
		status: res.statusCode,
		durationMs: Number.isFinite(durationMs) ? Math.round(durationMs * 10) / 10 : null
	};
}

// Adds a correlation ID to every response and structured error body, then emits
// one JSON access log line that excludes query strings, headers, bodies and
// authenticated user data.
function requestObservability({ log = line => console.log(line) } = {}) {
	return (req, res, next) => {
		req.requestId = requestIdFrom(req.get("X-Request-Id"));
		res.set("X-Request-Id", req.requestId);
		const started = process.hrtime.bigint();
		const json = res.json.bind(res);
		res.json = body => {
			if (body && typeof body === "object" && !Array.isArray(body) && typeof body.error === "string"
				&& !Object.hasOwn(body, "requestId")) {
				body = { ...body, requestId: req.requestId };
			}
			return json(body);
		};
		res.on("finish", () => {
			const durationMs = Number(process.hrtime.bigint() - started) / 1e6;
			log(JSON.stringify(requestLogEntry(req, res, durationMs)));
		});
		next();
	};
}

module.exports = { requestIdFrom, safePath, requestLogEntry, requestObservability };
