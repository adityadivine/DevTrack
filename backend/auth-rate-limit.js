const { rateLimit } = require("express-rate-limit");

function createAuthLimiter({ limit = 20, windowMs = 15 * 60 * 1000, skipSuccessfulRequests = false } = {}) {
	return rateLimit({
		windowMs, limit, skipSuccessfulRequests,
		standardHeaders: "draft-8",
		legacyHeaders: false,
		message: { error: "Too many attempts. Wait and try again." }
	});
}

module.exports = { createAuthLimiter };
