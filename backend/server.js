// ===================== IMPORTS =====================

const express = require("express");
const cors = require("cors");
const mongoose = require("mongoose");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const { OAuth2Client } = require("google-auth-library");
const { randomBytes, createHash, timingSafeEqual } = require("node:crypto");
const path = require("node:path");
const { recallRatings, nextReview, timelineEvents } = require("../frontend/prep-rules");
const { createAuthLimiter } = require("./auth-rate-limit");
const { createMailer } = require("./mailer");
const { requestObservability } = require("./observability");
const DevTrackImport = require("../frontend/workspace-import");

require("dotenv").config({ quiet: true });

// ===================== DB CONNECTION =====================

const MONGODB_URI = process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/devtrack";

if (process.env.NODE_ENV === "production" &&
	(!process.env.JWT_SECRET || Buffer.byteLength(process.env.JWT_SECRET) < 32 ||
	 process.env.JWT_SECRET === "replace-with-a-long-random-secret")) {
	throw new Error("Configure a strong JWT_SECRET before starting in production");
}
const jwtSecret = process.env.JWT_SECRET || randomBytes(32);
// A fixed, non-secret bcrypt hash keeps the password check present for unknown accounts.
const dummyPasswordHash = "$2b$10$ltMvbNRcIkX5khPidHjwYO6fOhMcz2DpWslvOwhUNOmN5elZwvr8y";
const production = process.env.NODE_ENV === "production";
const sessionTtlDays = Number(process.env.SESSION_TTL_DAYS || 7);
if (!Number.isInteger(sessionTtlDays) || sessionTtlDays < 1 || sessionTtlDays > 90) {
	throw new Error("SESSION_TTL_DAYS must be an integer from 1 to 90");
}
const sessionTtlMs = sessionTtlDays * 24 * 60 * 60 * 1000;
const sessionCookie = "devtrack_session";
const csrfCookie = "devtrack_csrf";
const appOrigin = (process.env.APP_ORIGIN || "http://localhost:3000").replace(/\/+$/, "");
const devAuthTokens = !production && process.env.DEVTRACK_AUTH_TOKEN_RESPONSE === "1";
// Automated tests register many synthetic accounts from one loopback address.
// Production always keeps the real per-IP budgets.
const testRateLimits = !production && process.env.DEVTRACK_TEST_RATE_LIMITS === "1";
const mailer = createMailer();

mongoose.connect(MONGODB_URI, { serverSelectionTimeoutMS: 5000 })
	.then(() => console.log("MongoDB connected"))
	.catch(err => {
		console.error("MongoDB connection failed:", err.name);
		process.exitCode = 1;
		shutdown();
	});

// ===================== SCHEMAS =====================

const userSchema = new mongoose.Schema({
	name: { type: String, required: true, trim: true, maxlength: 80 },
	email: { type: String, required: true, unique: true, lowercase: true, trim: true },
	password: { type: String },
	provider: { type: String, enum: ["local", "google"], default: "local" },
	googleId: { type: String, unique: true, sparse: true },
	emailVerifiedAt: Date,
	// Incremented to revoke stateless legacy tokens that predate server sessions.
	tokenVersion: { type: Number, default: 0 },
	// Incremented by transactional workspace restores to serialize imports per owner.
	workspaceRevision: { type: Number, default: 0 }
}, { timestamps: true });

const User = mongoose.model("User", userSchema);

const sessionSchema = new mongoose.Schema({
	userId: { type: String, required: true, index: true },
	tokenHash: { type: String, required: true, unique: true },
	csrfHash: { type: String, required: true },
	expiresAt: { type: Date, required: true },
	lastUsedAt: Date
}, { timestamps: true });
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
const Session = mongoose.model("Session", sessionSchema);

const authTokenSchema = new mongoose.Schema({
	userId: { type: String, required: true, index: true },
	kind: { type: String, enum: ["verify", "reset"], required: true },
	tokenHash: { type: String, required: true, unique: true },
	expiresAt: { type: Date, required: true },
	usedAt: Date
}, { timestamps: true });
authTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
const AuthToken = mongoose.model("AuthToken", authTokenSchema);

function hashValue(value) {
	return createHash("sha256").update(String(value)).digest("hex");
}

function parseCookies(header) {
	const result = Object.create(null);
	for (const part of String(header || "").split(";")) {
		const index = part.indexOf("=");
		if (index < 1) continue;
		const name = part.slice(0, index).trim();
		const value = part.slice(index + 1).trim();
		if (!name || name in result) continue;
		try { result[name] = decodeURIComponent(value); } catch { /* Ignore malformed cookie values. */ }
	}
	return result;
}

function cookieOptions(req, httpOnly, maxAge) {
	return { httpOnly, secure: production || req.secure, sameSite: "lax", path: "/", ...(maxAge !== undefined && { maxAge }) };
}

function setSessionCookies(req, res, token, csrf) {
	res.cookie(sessionCookie, token, cookieOptions(req, true, sessionTtlMs));
	res.cookie(csrfCookie, csrf, cookieOptions(req, false, sessionTtlMs));
}

function clearSessionCookies(req, res) {
	res.clearCookie(sessionCookie, cookieOptions(req, true));
	res.clearCookie(csrfCookie, cookieOptions(req, false));
}

async function createSession(req, res, userId) {
	const token = randomBytes(32).toString("base64url");
	const csrf = randomBytes(32).toString("base64url");
	const expiresAt = new Date(Date.now() + sessionTtlMs);
	await Session.create({ userId, tokenHash: hashValue(token), csrfHash: hashValue(csrf), expiresAt, lastUsedAt: new Date() });
	setSessionCookies(req, res, token, csrf);
	// Keep the number of active sessions bounded per account.
	const active = await Session.find({ userId, expiresAt: { $gt: new Date() } }).sort({ createdAt: -1 }).select("_id").lean();
	if (active.length > 20) {
		await Session.deleteMany({ _id: { $in: active.slice(20).map(item => item._id) } });
	}
	return { expiresAt };
}

function issueLegacyToken(user) {
	return jwt.sign(
		{ userId: user._id.toString(), tv: user.tokenVersion ?? 0 },
		jwtSecret,
		{ expiresIn: process.env.JWT_EXPIRES_IN || "1d" }
	);
}

async function revokeAllCredentials(userId) {
	await Session.deleteMany({ userId });
	await AuthToken.deleteMany({ userId });
	await User.updateOne({ _id: userId }, { $inc: { tokenVersion: 1 } });
}

function validNewPassword(password) {
	return typeof password === "string" && password.length >= 8 && Buffer.byteLength(password) <= 72
		&& /[A-Za-z]/.test(password) && /\d/.test(password);
}

async function createAuthToken(userId, kind, ttlMs) {
	const token = randomBytes(32).toString("base64url");
	await AuthToken.create({ userId, kind, tokenHash: hashValue(token), expiresAt: new Date(Date.now() + ttlMs) });
	return token;
}

async function sendAuthEmail(user, kind, token) {
	const link = appOrigin + (kind === "verify" ? "/verify.html?token=" : "/recovery.html?token=") + encodeURIComponent(token);
	const subject = kind === "verify" ? "Verify your DevTrack email" : "Reset your DevTrack password";
	const text = kind === "verify"
		? "Confirm your email for DevTrack: " + link + "\nThis link expires in 24 hours."
		: "Reset your DevTrack password: " + link + "\nThis link expires in 1 hour. If you did not request it, ignore this email.";
	try {
		const result = await mailer.send({ to: user.email, subject, text });
		return result.delivered;
	} catch {
		return false;
	}
}

const practiceStates = ["To do", "Attempted", "Solved"];
const applicationStages = ["Saved", "Applied", "OA", "Interview", "Offer", "Rejected", "Withdrawn"];
const notesField = { type: String, trim: true, maxlength: 4000 };
const linkField = {
	type: String,
	trim: true,
	maxlength: 2048,
	validate: value => !value || URL.canParse(value) && ["http:", "https:"].includes(new URL(value).protocol)
};
const dateField = {
	type: String,
	validate: value => {
		if (!value) return true;
		if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
		const date = new Date(value);
		return Number.isFinite(+date) && date.toISOString().slice(0, 10) === value;
	}
};

const dsaSchema = new mongoose.Schema({
	id: { type: Number },
	problem: { type: String, required: true, trim: true, maxlength: 200 },
	platform: { type: String, required: true, trim: true, maxlength: 80 },
	difficulty: { type: String, required: true, enum: ["Easy", "Medium", "Hard"] },
	state: { type: String, enum: practiceStates, default: "Solved", required: true },
	solvedAt: Date,
	tags: {
		type: [{ type: String, trim: true, maxlength: 40 }],
		validate: tags => tags.length <= 8
	},
	notes: notesField,
	url: linkField,
	reviewOn: dateField,
	reviews: [{ day: String, rating: { type: String, enum: recallRatings }, interval: Number, nextOn: String }],
	userId: { type: String, required: true, index: true }
}, { timestamps: true, optimisticConcurrency: true });

dsaSchema.index({ userId: 1, _id: -1 });
const DSA = mongoose.model("DSA", dsaSchema);

const appSchema = new mongoose.Schema({
	id: { type: Number },
	company: { type: String, required: true, trim: true, maxlength: 120 },
	role: { type: String, required: true, trim: true, maxlength: 120 },
	status: { type: String, required: true, enum: applicationStages },
	notes: notesField,
	description: notesField,
	url: linkField,
	followUpOn: dateField,
	rounds: [{
		title: { type: String, required: true, trim: true, maxlength: 120 },
		date: dateField,
		notes: notesField,
		problemIds: [String],
		tasks: [{ text: { type: String, required: true, trim: true, maxlength: 180 }, done: Boolean, _id: false }]
	}],
	timeline: [{ at: Date, text: String, _id: false }],
	userId: { type: String, required: true, index: true }
}, { timestamps: true, optimisticConcurrency: true });

appSchema.index({ userId: 1, _id: -1 });
const Application = mongoose.model("Application", appSchema);
const sheetSchema = new mongoose.Schema({
	title: { type: String, required: true, trim: true, maxlength: 120 },
	problemIds: [String],
	userId: { type: String, required: true, index: true }
}, { timestamps: true });
sheetSchema.index({ userId: 1, _id: -1 });
const Sheet = mongoose.model("Sheet", sheetSchema);

// ===================== APP SETUP =====================

const app = express();
app.disable("x-powered-by");
const proxyHops = process.env.TRUST_PROXY_HOPS || "0";
if (!/^[0-5]$/.test(proxyHops)) throw new Error("TRUST_PROXY_HOPS must be an integer from 0 to 5");
if (proxyHops !== "0") app.set("trust proxy", Number(proxyHops));
app.use(requestObservability());
app.use((req, res, next) => {
	res.set({
		"X-Content-Type-Options": "nosniff",
		"X-Frame-Options": "DENY",
		"Referrer-Policy": "strict-origin-when-cross-origin",
		"Permissions-Policy": "camera=(), microphone=(), geolocation=()"
	});
	next();
});
const allowedOrigins = (process.env.CORS_ORIGINS || "http://localhost:5500,http://127.0.0.1:5500")
	.split(",")
	.map(origin => origin.trim())
	.filter(Boolean);

app.use(cors((req, callback) => {
	const origin = req.get("Origin");
	const sameOrigin = origin === `${req.protocol}://${req.get("host")}`;
	callback(null, { origin: !origin || sameOrigin || allowedOrigins.includes(origin) });
}));
// Workspace JSON restores can exceed the normal request limit. Skip the default
// parser for that route; it authenticates first, then reads up to 2 MB.
const jsonBodyParser = express.json({ limit: "100kb" });
const importBodyParser = express.json({ limit: "2mb" });
app.use((req, res, next) => req.path === "/api/v1/account/import" ? next() : jsonBodyParser(req, res, next));
app.use(express.static(path.join(__dirname, "..", "frontend")));

// ===================== GOOGLE CLIENT =====================

// GOOGLE_CERTS_URL is a non-production test hook for exercising the real
// google-auth-library verification path against a local certificate endpoint.
const googleCertsUrl = process.env.GOOGLE_CERTS_URL || "";
if (production && googleCertsUrl) throw new Error("GOOGLE_CERTS_URL is disabled in production");
if (googleCertsUrl && !(URL.canParse(googleCertsUrl) && ["http:", "https:"].includes(new URL(googleCertsUrl).protocol))) {
	throw new Error("GOOGLE_CERTS_URL must be an http(s) URL");
}
const client = new OAuth2Client({
	clientId: process.env.GOOGLE_CLIENT_ID || undefined,
	...(googleCertsUrl && { endpoints: {
		oauth2FederatedSignonPemCertsUrl: googleCertsUrl,
		oauth2FederatedSignonJwkCertsUrl: googleCertsUrl
	} })
});

// ===================== SERVER =====================

const PORT = Number(process.env.PORT) || 3000;

const server = app.listen(PORT, () => {
	console.log(`Server running on port ${PORT}`);
});

let shuttingDown = false;
function shutdown() {
	if (shuttingDown) return;
	shuttingDown = true;
	const deadline = setTimeout(() => {
		console.error("Graceful shutdown timed out");
		process.exit(1);
	}, 10000);
	deadline.unref();
	server.close(async error => {
		try { await mongoose.disconnect(); }
		catch { error = error || new Error("Database disconnect failed"); }
		clearTimeout(deadline);
		if (error) { console.error("Graceful shutdown failed"); process.exitCode = 1; }
	});
	server.closeIdleConnections?.();
}
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);

app.get("/api/health", (req, res) => {
	res.json({
		status: "ok",
		database: mongoose.connection.readyState === 1 ? "connected" : "not-connected"
	});
});

app.get("/api/ready", (req, res) => {
	const ready = mongoose.connection.readyState === 1;
	res.status(ready ? 200 : 503).json({ status: ready ? "ready" : "unavailable" });
});

app.get("/api/config", (req, res) => {
	res.json({
		googleClientId: process.env.GOOGLE_CLIENT_ID || null,
		features: { devAuthTokens, mailDelivery: mailer.enabled, mailProvider: mailer.provider }
	});
});

// ===================== REGISTER =====================

// Authentication throttles are stored in MongoDB so every API process shares
// one budget per client. Expired counters are removed by the TTL index.
const rateLimitSchema = new mongoose.Schema({
	_id: { type: String, required: true },
	count: { type: Number, required: true },
	resetAt: { type: Date, required: true },
	updatedAt: Date
}, { versionKey: false, collection: "authratelimits" });
rateLimitSchema.index({ resetAt: 1 }, { expireAfterSeconds: 0 });
const RateLimitCounter = mongoose.model("RateLimitCounter", rateLimitSchema);
function rateLimitCollection() {
	return mongoose.connection.readyState === 1
		? mongoose.connection.collection(RateLimitCounter.collection.name)
		: null;
}
function authLimiter(options) {
	return createAuthLimiter({ ...options, getCollection: rateLimitCollection, prefix: options.prefix });
}

const registrationLimiter = authLimiter({ prefix: "register", limit: testRateLimits ? 10000 : 30, windowMs: 60 * 60 * 1000 });
const signInLimiter = authLimiter({ prefix: "signin", limit: testRateLimits ? 10000 : 20, skipSuccessfulRequests: true });

app.post("/register", registrationLimiter, async (req, res) => {
	try {
		const name = String(req.body.name || "").trim();
		const email = String(req.body.email || "").trim().toLowerCase();
		const password = String(req.body.password || "");

		if (!name || !email || !password) {
			return res.status(400).json({ error: "Missing fields" });
		}
		if (name.length > 80 || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
			return res.status(400).json({ error: "Enter a valid email" });
		}
		if (password.length < 8 || Buffer.byteLength(password) > 72 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
			return res.status(400).json({ error: "Use at least 8 characters with a letter and a number, up to 72 bytes" });
		}

		const existing = await User.findOne({ email });
		if (existing) return res.status(409).json({ error: "User already exists" });

		const hashedPassword = await bcrypt.hash(password, 10);
		const user = new User({ name, email, password: hashedPassword, provider: "local" });
		await user.save();
		const verifyToken = await createAuthToken(user._id.toString(), "verify", 24 * 60 * 60 * 1000);
		const verificationSent = await sendAuthEmail(user, "verify", verifyToken);

		return res.status(201).json({
			message: "User registered", verificationSent,
			...(devAuthTokens && { devVerifyToken: verifyToken })
		});
	} catch (err) {
		if (err.code === 11000) return res.status(409).json({ error: "User already exists" });
		return res.status(500).json({ error: "Registration failed" });
	}
});

// ===================== LOGIN =====================

app.post("/login", signInLimiter, async (req, res) => {
	try {
		const email = String(req.body.email || "").trim().toLowerCase();
		const password = String(req.body.password || "");

		if (!email || !password) return res.status(400).json({ error: "Missing fields" });

		const user = await User.findOne({ email });
		const usablePassword = user?.provider === "local" && Boolean(user.password);
		const isMatch = await bcrypt.compare(password, usablePassword ? user.password : dummyPasswordHash);
		if (!usablePassword || !isMatch) return res.status(401).json({ error: "Invalid credentials" });

		const { expiresAt } = await createSession(req, res, user._id.toString());
		return res.json({ token: issueLegacyToken(user), sessionExpiresAt: expiresAt.toISOString() });
	} catch (err) {
		return res.status(500).json({ error: "Login failed" });
	}
});

// ===================== GOOGLE AUTH =====================

app.post("/auth/google", signInLimiter, async (req, res) => {
	try {
		const { token } = req.body;
		if (!token || !process.env.GOOGLE_CLIENT_ID) {
			return res.status(400).json({ error: "Google authentication is not configured" });
		}

		const ticket = await client.verifyIdToken({
			idToken: token,
			audience: process.env.GOOGLE_CLIENT_ID
		});

		const payload = ticket.getPayload();
		const email = String(payload.email || "").trim().toLowerCase();
		const name = String(payload.name || email.split("@")[0]).trim();
		const subject = String(payload.sub || "").trim();
		if (!email || !payload.email_verified || !subject) {
			return res.status(401).json({ error: "Google account email must be verified" });
		}

		let user = await User.findOne({ googleId: subject });
		if (!user) {
			user = await User.findOne({ email });
			if (user && user.googleId && user.googleId !== subject) {
				return res.status(409).json({ error: "This email is linked to a different Google account." });
			}
			if (user && user.provider !== "google") {
				// Never merge a password account into a Google sign-in by email alone.
				return res.status(409).json({
					error: "An account with this email already exists. Sign in with your password, then link Google from your account settings.",
					code: "GOOGLE_LINK_REQUIRED"
				});
			}
			if (user) {
				// Legacy Google accounts created before stable subject IDs are attached
				// only after Google confirms a verified email for this subject.
				user.googleId = subject;
				user.emailVerifiedAt = user.emailVerifiedAt || new Date();
				await user.save();
			} else {
				user = await User.create({ name, email, provider: "google", googleId: subject, emailVerifiedAt: new Date() });
			}
		}

		const { expiresAt } = await createSession(req, res, user._id.toString());
		return res.json({ token: issueLegacyToken(user), sessionExpiresAt: expiresAt.toISOString() });
	} catch (err) {
		if (err && err.code === 11000) return res.status(409).json({ error: "This Google account is already linked." });
		return res.status(401).json({ error: "Invalid Google token" });
	}
});

async function verifiedGoogleIdentity(token) {
	if (!token || !process.env.GOOGLE_CLIENT_ID) throw new Error("Google authentication is not configured");
	const ticket = await client.verifyIdToken({ idToken: String(token), audience: process.env.GOOGLE_CLIENT_ID });
	const payload = ticket.getPayload();
	const email = String(payload?.email || "").trim().toLowerCase();
	const subject = String(payload?.sub || "").trim();
	if (!email || !payload?.email_verified || !subject) throw new Error("Google account email must be verified");
	return { email, subject };
}

// ===================== AUTH MIDDLEWARE =====================

async function authMiddleware(req, res, next) {
	res.set("Cache-Control", "private, no-store");
	try {
		const header = req.headers.authorization;
		if (header) {
			if (!header.startsWith("Bearer ")) return res.status(401).json({ error: "Invalid token" });
			let decoded;
			try {
				decoded = jwt.verify(header.slice(7), jwtSecret, { algorithms: ["HS256"] });
			} catch (err) {
				return res.status(401).json({ error: err.name === "TokenExpiredError" ? "Token expired" : "Invalid token" });
			}
			if (!mongoose.isObjectIdOrHexString(decoded.userId)) return res.status(401).json({ error: "Invalid token" });
			const user = await User.findById(decoded.userId).select("tokenVersion").lean();
			if (!user || (decoded.tv ?? 0) !== (user.tokenVersion ?? 0)) {
				return res.status(401).json({ error: "Invalid token" });
			}
			req.user = { userId: String(user._id) };
			req.authType = "bearer";
			return next();
		}

		const cookies = parseCookies(req.headers.cookie);
		const raw = cookies[sessionCookie];
		if (!raw) return res.status(401).json({ error: "No token provided" });
		const session = await Session.findOne({ tokenHash: hashValue(raw), expiresAt: { $gt: new Date() } });
		if (!session) {
			clearSessionCookies(req, res);
			return res.status(401).json({ error: "Session expired. Sign in again." });
		}
		if (!["GET", "HEAD", "OPTIONS"].includes(req.method)) {
			const supplied = req.get("x-csrf-token") || "";
			const cookieValue = cookies[csrfCookie] || "";
			const expected = Buffer.from(session.csrfHash, "hex");
			const actual = Buffer.from(hashValue(supplied), "hex");
			if (!supplied || supplied !== cookieValue || expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
				return res.status(403).json({ error: "This request could not be verified. Reload the page and try again.", code: "CSRF_FAILED" });
			}
		}
		if (!await User.exists({ _id: session.userId })) {
			await Session.deleteOne({ _id: session._id });
			clearSessionCookies(req, res);
			return res.status(401).json({ error: "Invalid session" });
		}
		if (!session.lastUsedAt || Date.now() - session.lastUsedAt.getTime() > 60000) {
			Session.updateOne({ _id: session._id }, { $set: { lastUsedAt: new Date() } }).catch(() => {});
		}
		req.user = { userId: session.userId };
		req.sessionId = String(session._id);
		req.authType = "session";
		return next();
	} catch (error) { return next(error); }
}

app.get("/api/account", authMiddleware, async (req, res, next) => {
	try {
		const user = await User.findById(req.user.userId)
			.select("name email provider emailVerifiedAt googleId createdAt updatedAt").lean();
		if (!user) return res.status(404).json({ error: "Account not found" });
		res.json({
			name: user.name, email: user.email, provider: user.provider,
			emailVerified: Boolean(user.emailVerifiedAt),
			googleLinked: Boolean(user.googleId),
			createdAt: user.createdAt, updatedAt: user.updatedAt
		});
	} catch (error) { next(error); }
});

// ===================== SESSION AND ACCOUNT LIFECYCLE =====================

const recoveryLimiter = authLimiter({ prefix: "recovery", limit: testRateLimits ? 10000 : 10, windowMs: 60 * 60 * 1000 });
const confirmLimiter = authLimiter({ prefix: "confirm", limit: testRateLimits ? 10000 : 30, windowMs: 15 * 60 * 1000 });

app.get("/api/v1/auth/sessions", authMiddleware, async (req, res, next) => {
	try {
		const sessions = await Session.find({ userId: req.user.userId, expiresAt: { $gt: new Date() } })
			.sort({ createdAt: -1 }).select("createdAt lastUsedAt expiresAt").lean();
		res.json({ sessions: sessions.map(item => ({
			id: String(item._id), createdAt: item.createdAt, lastUsedAt: item.lastUsedAt ?? item.createdAt,
			expiresAt: item.expiresAt, current: String(item._id) === req.sessionId
		})) });
	} catch (error) { next(error); }
});

app.delete("/api/v1/auth/sessions/:id", authMiddleware, async (req, res, next) => {
	try {
		if (!mongoose.isObjectIdOrHexString(req.params.id)) return res.status(400).json({ error: "Invalid session ID." });
		const deleted = await Session.findOneAndDelete({ _id: req.params.id, userId: req.user.userId });
		if (!deleted) return res.status(404).json({ error: "Session not found." });
		if (String(deleted._id) === req.sessionId) clearSessionCookies(req, res);
		return res.json({ message: "Session revoked." });
	} catch (error) { return next(error); }
});

app.post("/api/v1/auth/logout", authMiddleware, async (req, res, next) => {
	try {
		if (req.sessionId) await Session.deleteOne({ _id: req.sessionId, userId: req.user.userId });
		clearSessionCookies(req, res);
		res.json({ message: "Signed out." });
	} catch (error) { next(error); }
});

app.post("/api/v1/auth/logout-all", authMiddleware, async (req, res, next) => {
	try {
		const result = await Session.deleteMany({ userId: req.user.userId });
		await AuthToken.deleteMany({ userId: req.user.userId });
		await User.updateOne({ _id: req.user.userId }, { $inc: { tokenVersion: 1 } });
		clearSessionCookies(req, res);
		res.json({ message: "Signed out everywhere.", revokedSessions: result.deletedCount });
	} catch (error) { next(error); }
});

app.post("/api/v1/auth/google/link", authMiddleware, async (req, res) => {
	try {
		const { token } = req.body || {};
		if (!token || !process.env.GOOGLE_CLIENT_ID) return res.status(400).json({ error: "Google authentication is not configured" });
		let identity;
		try { identity = await verifiedGoogleIdentity(token); }
		catch (error) { return res.status(401).json({ error: error.message === "Google authentication is not configured" ? error.message : "Invalid Google token" }); }
		const user = await User.findById(req.user.userId);
		if (!user) return res.status(404).json({ error: "Account not found." });
		if (user.email.toLowerCase() !== identity.email) {
			return res.status(409).json({ error: "Sign in to Google with the same email as this DevTrack account." });
		}
		if (user.googleId && user.googleId !== identity.subject) {
			return res.status(409).json({ error: "This account is already linked to a different Google account." });
		}
		const conflict = await User.findOne({ googleId: identity.subject, _id: { $ne: user._id } }).select("_id").lean();
		if (conflict) return res.status(409).json({ error: "This Google account is linked to another DevTrack account." });
		user.googleId = identity.subject;
		user.emailVerifiedAt = user.emailVerifiedAt || new Date();
		await user.save();
		return res.json({ message: "Google account linked.", googleLinked: true });
	} catch (error) {
		if (error && error.code === 11000) return res.status(409).json({ error: "This Google account is linked to another DevTrack account." });
		return next(error);
	}
});

app.delete("/api/v1/auth/google/link", authMiddleware, async (req, res, next) => {
	try {
		const user = await User.findById(req.user.userId);
		if (!user) return res.status(404).json({ error: "Account not found." });
		if (user.provider === "google") return res.status(400).json({ error: "Google is the only sign-in method for this account." });
		await User.updateOne({ _id: user._id }, { $unset: { googleId: 1 } });
		res.json({ message: "Google account unlinked.", googleLinked: false });
	} catch (error) { next(error); }
});

app.post("/api/v1/auth/verify/confirm", confirmLimiter, async (req, res, next) => {
	try {
		const token = typeof req.body?.token === "string" ? req.body.token : "";
		if (!token || token.length > 200) return res.status(400).json({ error: "This verification link is invalid or has expired." });
		const record = await AuthToken.findOneAndUpdate(
			{ tokenHash: hashValue(token), kind: "verify", usedAt: null, expiresAt: { $gt: new Date() } },
			{ $set: { usedAt: new Date() } });
		if (!record) return res.status(400).json({ error: "This verification link is invalid or has expired." });
		await User.updateOne({ _id: record.userId }, { $set: { emailVerifiedAt: new Date() } });
		res.json({ message: "Email verified." });
	} catch (error) { next(error); }
});

app.post("/api/v1/auth/verify/resend", authMiddleware, confirmLimiter, async (req, res, next) => {
	try {
		const user = await User.findById(req.user.userId).lean();
		if (!user) return res.status(404).json({ error: "Account not found." });
		if (user.emailVerifiedAt) return res.status(400).json({ error: "Email is already verified." });
		const token = await createAuthToken(user._id.toString(), "verify", 24 * 60 * 60 * 1000);
		const sent = await sendAuthEmail(user, "verify", token);
		res.json({ message: "If delivery is configured, a verification email is on its way.", verificationSent: sent,
			...(devAuthTokens && { devVerifyToken: token }) });
	} catch (error) { next(error); }
});

app.post("/api/v1/auth/recovery/request", recoveryLimiter, async (req, res, next) => {
	try {
		const email = String(req.body?.email || "").trim().toLowerCase();
		const generic = { message: "If an account with that email exists, a recovery link has been sent." };
		if (!email || email.length > 254) return res.json(generic);
		const user = await User.findOne({ email });
		if (!user || user.provider !== "local" || !user.password) return res.json(generic);
		await AuthToken.deleteMany({ userId: user._id.toString(), kind: "reset", usedAt: null });
		const token = await createAuthToken(user._id.toString(), "reset", 60 * 60 * 1000);
		const sent = await sendAuthEmail(user, "reset", token);
		res.json({ ...generic, recoverySent: sent, ...(devAuthTokens && { devResetToken: token }) });
	} catch (error) { next(error); }
});

app.post("/api/v1/auth/recovery/confirm", confirmLimiter, async (req, res, next) => {
	try {
		const token = typeof req.body?.token === "string" ? req.body.token : "";
		const password = req.body?.password;
		if (!token || token.length > 200) return res.status(400).json({ error: "This recovery link is invalid or has expired." });
		if (!validNewPassword(password)) {
			return res.status(400).json({ error: "Use at least 8 characters with a letter and a number, up to 72 bytes" });
		}
		const record = await AuthToken.findOneAndUpdate(
			{ tokenHash: hashValue(token), kind: "reset", usedAt: null, expiresAt: { $gt: new Date() } },
			{ $set: { usedAt: new Date() } });
		if (!record) return res.status(400).json({ error: "This recovery link is invalid or has expired." });
		const user = await User.findById(record.userId);
		if (!user || user.provider !== "local") return res.status(400).json({ error: "This recovery link is invalid or has expired." });
		user.password = await bcrypt.hash(password, 10);
		user.emailVerifiedAt = user.emailVerifiedAt || new Date();
		await user.save();
		await revokeAllCredentials(String(user._id));
		res.json({ message: "Password updated. Sign in with your new password." });
	} catch (error) { next(error); }
});

// Replica-set and sharded deployments support snapshot transactions. Standalone
// servers keep the per-query/per-record fallback and report `atomic: false`.
let transactionSupport;
function supportsTransactions() {
	if (!transactionSupport) {
		transactionSupport = (async () => {
			try {
				const client = mongoose.connection.getClient();
				if (!client) return false;
				const hello = await client.db("admin").command({ hello: 1 });
				return Boolean(hello.setName || hello.msg === "isdbgrid");
			} catch {
				transactionSupport = undefined;
				return false;
			}
		})();
	}
	return transactionSupport;
}

class ImportValidationError extends Error {}

async function createWithSession(Model, document, session) {
	if (!session) return Model.create(document);
	const [created] = await Model.create([document], { session });
	return created;
}

async function readAccountSnapshot(userId, session) {
	const one = async (Model, select) => {
		const query = Model.findById(userId).select(select);
		if (session) query.session(session);
		return query.lean();
	};
	const many = async Model => {
		const query = Model.find({ userId }).sort({ createdAt: -1 });
		if (session) query.session(session);
		return query.lean();
	};
	if (session) {
		return {
			user: await one(User, "name email provider emailVerifiedAt googleId createdAt updatedAt"),
			practice: await many(DSA),
			applications: await many(Application),
			sheets: await many(Sheet)
		};
	}
	const [user, practice, applications, sheets] = await Promise.all([
		one(User, "name email provider emailVerifiedAt googleId createdAt updatedAt"),
		many(DSA),
		many(Application),
		many(Sheet)
	]);
	return { user, practice, applications, sheets };
}

app.get("/api/v1/account/export", authMiddleware, async (req, res, next) => {
	try {
		const userId = req.user.userId;
		let snapshot;
		let atomic = false;
		if (await supportsTransactions()) {
			const session = await mongoose.startSession();
			try {
				await session.withTransaction(async () => {
					snapshot = await readAccountSnapshot(userId, session);
				}, { readConcern: { level: "snapshot" }, readPreference: "primary" });
				atomic = true;
			} finally { await session.endSession(); }
		} else {
			snapshot = await readAccountSnapshot(userId, null);
		}
		const { user, practice, applications, sheets } = snapshot;
		if (!user) return res.status(404).json({ error: "Account not found." });
		res.json({
			format: "devtrack-account-export", version: 1, exportedAt: new Date().toISOString(), atomic,
			account: {
				name: user.name, email: user.email, provider: user.provider,
				emailVerified: Boolean(user.emailVerifiedAt), googleLinked: Boolean(user.googleId),
				createdAt: user.createdAt, updatedAt: user.updatedAt
			},
			records: { practice, applications, sheets }
		});
	} catch (error) { next(error); }
});

async function executeImport({ userId, payload, session }) {
	const load = async (Model, select) => {
		const query = Model.find({ userId }).select(select);
		if (session) query.session(session);
		return query.lean();
	};
	let practice, applications, sheets;
	if (session) {
		practice = await load(DSA, "_id problem platform");
		applications = await load(Application, "_id company role");
		sheets = await load(Sheet, "_id title");
	} else {
		[practice, applications, sheets] = await Promise.all([
			load(DSA, "_id problem platform"),
			load(Application, "_id company role"),
			load(Sheet, "_id title")
		]);
	}
	let plan;
	try { plan = DevTrackImport.planWorkspaceImport(payload, { practice, applications, sheets }); }
	catch (error) { throw new ImportValidationError(error.message); }

	const imported = { practice: 0, applications: 0, sheets: 0 };
	const duplicates = {
		practice: plan.collections.practice.duplicates.length,
		applications: plan.collections.applications.duplicates.length,
		sheets: plan.collections.sheets.duplicates.length
	};
	const rejected = [];
	for (const kind of DevTrackImport.collections) {
		for (const item of plan.collections[kind].rejected) rejected.push({ kind, ...item });
	}
	const now = new Date();
	const nowIso = now.toISOString();
	const idMap = new Map();
	const validPracticeIds = new Set(practice.map(item => String(item._id)));
	const practiceByReadyIndex = new Map();
	let droppedLinks = 0;
	const handleRecordError = (error, entry) => {
		// Inside a transaction a non-validation write error has already aborted the
		// transaction, so let it roll back instead of pretending a partial import.
		if (session && error?.name !== "ValidationError") throw error;
		rejected.push({ ...entry, reason: error.name === "ValidationError" ? error.message : "Could not save this record." });
	};

	for (const duplicate of plan.collections.practice.duplicates) {
		if (duplicate.match !== "existing" || !duplicate.targetId) continue;
		for (const sourceId of duplicate.sourceIds) idMap.set(sourceId, duplicate.targetId);
	}
	for (const [readyIndex, entry] of plan.collections.practice.ready.entries()) {
		try {
			const created = await createWithSession(DSA, {
				...entry.record,
				solvedAt: entry.record.state === "Solved"
					? entry.record.solvedAt ? new Date(entry.record.solvedAt) : now : null,
				userId
			}, session);
			imported.practice++;
			practiceByReadyIndex.set(readyIndex, String(created._id));
			validPracticeIds.add(String(created._id));
			for (const sourceId of entry.sourceIds) idMap.set(sourceId, String(created._id));
		} catch (error) {
			handleRecordError(error, { kind: "practice", index: entry.index, label: entry.label });
		}
	}
	for (const duplicate of plan.collections.practice.duplicates) {
		if (duplicate.match !== "file") continue;
		const target = practiceByReadyIndex.get(duplicate.readyIndex);
		if (target) for (const sourceId of duplicate.sourceIds) idMap.set(sourceId, target);
	}
	const remapProblems = ids => {
		const mapped = [];
		const seen = new Set();
		let dropped = 0;
		for (const id of ids) {
			const target = idMap.get(id) ?? (validPracticeIds.has(id) ? id : "");
			if (!target) { dropped++; continue; }
			if (!seen.has(target)) { seen.add(target); mapped.push(target); }
		}
		return { mapped, dropped };
	};

	for (const entry of plan.collections.applications.ready) {
		try {
			let dropped = 0;
			const rounds = entry.record.rounds.map(round => {
				const result = remapProblems(round.problemIds);
				dropped += result.dropped;
				return { ...round, problemIds: result.mapped };
			});
			const events = entry.record.timeline.length ? entry.record.timeline : timelineEvents(null, entry.record, nowIso);
			await createWithSession(Application, {
				...entry.record,
				rounds,
				timeline: events.map(event => ({ at: new Date(event.at), text: event.text })),
				userId
			}, session);
			imported.applications++;
			droppedLinks += dropped;
		} catch (error) {
			handleRecordError(error, { kind: "applications", index: entry.index, label: entry.label });
		}
	}
	for (const entry of plan.collections.sheets.ready) {
		try {
			const result = remapProblems(entry.record.problemIds);
			await createWithSession(Sheet, { title: entry.record.title, problemIds: result.mapped, userId }, session);
			imported.sheets++;
			droppedLinks += result.dropped;
		} catch (error) {
			handleRecordError(error, { kind: "sheets", index: entry.index, label: entry.label });
		}
	}
	return { format: plan.format, version: plan.version, imported, duplicates, rejected, droppedLinks };
}

app.post("/api/v1/account/import", authMiddleware, importBodyParser, async (req, res, next) => {
	try {
		const userId = req.user.userId;
		let report;
		let atomic = false;
		if (await supportsTransactions()) {
			const session = await mongoose.startSession();
			try {
				await session.withTransaction(async () => {
					// Writing the owner row serializes concurrent imports and forces a
					// retry instead of letting both transactions insert duplicates.
					const updated = await User.updateOne({ _id: userId }, { $inc: { workspaceRevision: 1 } }, { session });
					if (updated.matchedCount === 0) throw new ImportValidationError("Account not found.");
					report = await executeImport({ userId, payload: req.body, session });
				}, { readConcern: { level: "snapshot" }, writeConcern: { w: "majority" } });
				atomic = true;
			} catch (error) {
				if (error instanceof ImportValidationError) {
					return res.status(400).json({ error: error.message, code: "INVALID_IMPORT" });
				}
				throw error;
			} finally { await session.endSession(); }
		} else {
			try { report = await executeImport({ userId, payload: req.body, session: null }); }
			catch (error) {
				if (error instanceof ImportValidationError) {
					return res.status(400).json({ error: error.message, code: "INVALID_IMPORT" });
				}
				throw error;
			}
		}
		res.json({ ...report, atomic });
	} catch (error) { next(error); }
});

app.delete("/api/v1/account", authMiddleware, async (req, res, next) => {
	try {
		const user = await User.findById(req.user.userId);
		if (!user) return res.status(401).json({ error: "Invalid session" });
		if (user.provider === "local" && user.password) {
			const password = typeof req.body?.password === "string" ? req.body.password : "";
			const matches = await bcrypt.compare(password, user.password);
			if (!matches) return res.status(403).json({ error: "Password is incorrect." });
		} else if (req.body?.confirm !== "delete my account") {
			return res.status(400).json({ error: 'Type "delete my account" to confirm.' });
		}
		const userId = String(user._id);
		const counts = {
			practice: (await DSA.deleteMany({ userId })).deletedCount,
			applications: (await Application.deleteMany({ userId })).deletedCount,
			sheets: (await Sheet.deleteMany({ userId })).deletedCount,
			sessions: (await Session.deleteMany({ userId })).deletedCount,
			tokens: (await AuthToken.deleteMany({ userId })).deletedCount
		};
		await User.deleteOne({ _id: user._id });
		clearSessionCookies(req, res);
		res.json({ message: "Account deleted.", deleted: counts });
	} catch (error) { next(error); }
});

// ===================== DSA ROUTES =====================

function entryFilter(req) {
	const id = req.resolvedEntryId ?? req.params.id;
	const owner = { userId: req.user.userId };
	if (mongoose.isObjectIdOrHexString(id)) return { ...owner, _id: id };
	return { ...owner, id: /^\d+$/.test(id) ? Number(id) : -1 };
}

function resolveLegacyId(Model) {
	return async (req, res, next) => {
		const id = req.params.id;
		if (mongoose.isObjectIdOrHexString(id) || !/^\d+$/.test(id)) return next();
		if (!Number.isSafeInteger(Number(id))) return res.status(400).json({ error: "Use the record's stable ID." });
		try {
			const matches = await Model.find({ userId: req.user.userId, id: Number(id) }).select("_id").limit(2).lean();
			if (matches.length > 1) return res.status(409).json({ error: "This legacy ID matches multiple records. Use the record's stable ID." });
			if (!matches.length) return res.status(404).json({ error: "Record not found" });
			req.resolvedEntryId = String(matches[0]._id);
			return next();
		} catch (error) { return next(error); }
	};
}

function deleteOwnedRecord(Model, label) {
	return async (req, res, next) => {
		try {
			const filter = entryFilter(req);
			const hasVersion = req.body && Object.hasOwn(req.body, "recordVersion");
			if (hasVersion) {
				const version = req.body.recordVersion;
				if (!Number.isSafeInteger(version) || version < 0) return res.status(400).json({ error: "Invalid record version" });
				Object.assign(filter, version === 0 ? { $or: [{ __v: 0 }, { __v: { $exists: false } }] } : { __v: version });
			}
			const deleted = await Model.findOneAndDelete(filter);
			if (deleted) return res.json({ message: "Deleted" });
			if (hasVersion && await Model.exists(entryFilter(req))) return res.status(409).json({ error: label + " changed. Reload before deleting." });
			return res.status(404).json({ error: label + " not found" });
		} catch (error) { return next(error); }
	};
}

function paginatedRecords(Model) {
	return async (req, res, next) => {
		try {
			const limitText = req.query.limit ?? "50";
			const cursor = req.query.cursor;
			if (typeof limitText !== "string" || !/^(?:[1-9]|[1-9]\d|100)$/.test(limitText)
				|| (cursor !== undefined && (typeof cursor !== "string" || !/^[a-f\d]{24}$/i.test(cursor)))) {
				return res.status(400).json({ error: "Use a page size from 1 to 100 and a valid cursor." });
			}
			const limit = Number(limitText);
			const filter = { userId: req.user.userId, ...(cursor && { _id: { $lt: new mongoose.Types.ObjectId(cursor) } }) };
			const items = await Model.find(filter).sort({ _id: -1 }).limit(limit + 1).lean();
			const hasMore = items.length > limit;
			if (hasMore) items.pop();
			return res.json({ items, nextCursor: hasMore ? String(items.at(-1)._id) : null });
		} catch (error) { return next(error); }
	};
}

app.get("/api/v1/practice", authMiddleware, paginatedRecords(DSA));
app.get("/api/v1/applications", authMiddleware, paginatedRecords(Application));
app.get("/api/v1/sheets", authMiddleware, paginatedRecords(Sheet));

function copyFields(source, fields) {
	if (!source || typeof source !== "object" || Array.isArray(source)) {
		throw new TypeError("Expected a JSON object");
	}
	const selected = fields.filter(key => Object.hasOwn(source, key));
	for (const key of selected) {
		const value = source[key];
		const valid = key === "tags" ? Array.isArray(value) && value.every(tag => typeof tag === "string")
			: typeof value === "string";
		if (!valid) throw new TypeError(`Invalid ${key} value`);
	}
	return Object.fromEntries(selected.map(key => [key, source[key]]));
}

const problemFields = ["problem", "platform", "difficulty", "state", "tags", "notes", "url", "reviewOn"];
const applicationFields = ["company", "role", "status", "notes", "url", "followUpOn", "description"];

async function ownedProblemIds(ids, userId) {
	if (!Array.isArray(ids) || ids.length > 200 || ids.some(id => typeof id !== "string" || !mongoose.isObjectIdOrHexString(id))) {
		throw new TypeError("Select up to 200 valid practice entries.");
	}
	const unique = [...new Set(ids)];
	if (unique.length && await DSA.countDocuments({ _id: { $in: unique }, userId }) !== unique.length) {
		throw new TypeError("One of the selected practice entries is unavailable.");
	}
	return unique;
}

async function validatedRounds(rounds, entry) {
	if (!Array.isArray(rounds) || rounds.length > 30) throw new TypeError("Use at most 30 interview rounds.");
	const existing = new Map(entry.rounds.map(round => [String(round._id), round]));
	const used = new Set();
	return Promise.all(rounds.map(async round => {
		const fields = copyFields(round, ["title", "date", "notes"]);
		const old = existing.get(round._id);
		if (round._id !== undefined && (!old || used.has(round._id))) throw new TypeError("Invalid interview round.");
		if (old) used.add(round._id);
		if (!Array.isArray(round.tasks) || round.tasks.length > 30) throw new TypeError("Use at most 30 checklist items per interview.");
		const tasks = round.tasks.map(task => {
			if (!task || typeof task.text !== "string" || typeof task.done !== "boolean") throw new TypeError("Invalid checklist item.");
			return { text: task.text, done: task.done };
		});
		const storedIds = new Set(old?.problemIds ?? []);
		const ids = round.problemIds;
		if (!Array.isArray(ids) || ids.length > 200 || ids.some(id => typeof id !== "string")) {
			throw new TypeError("Select up to 200 valid practice entries.");
		}
		await ownedProblemIds(ids.filter(id => !storedIds.has(id)), entry.userId);
		return { ...fields, ...(old && { _id: old._id }), tasks, problemIds: [...new Set(ids)] };
	}));
}

app.get("/dsa", authMiddleware, async (req, res) => {
	try {
		const data = await DSA.find({ userId: req.user.userId }).sort({ createdAt: -1 });
		res.json(data);
	} catch (err) {
		res.status(500).json({ error: "Could not load DSA entries" });
	}
});

app.post("/dsa", authMiddleware, async (req, res) => {
	try {
		const entry = await DSA.create({
			...copyFields(req.body, problemFields),
			id: req.body.id || Date.now(),
			solvedAt: (req.body.state ?? "Solved") === "Solved" ? new Date() : null,
			userId: req.user.userId
		});
		res.status(201).json(entry);
	} catch (err) {
		res.status(400).json({ error: err.message });
	}
});

app.delete("/dsa/:id", authMiddleware, resolveLegacyId(DSA), deleteOwnedRecord(DSA, "Problem"));

app.put("/dsa/:id", authMiddleware, resolveLegacyId(DSA), async (req, res) => {
	try {
		const entry = await DSA.findOne(entryFilter(req));
		if (!entry) return res.status(404).json({ error: "DSA entry not found" });
		if (Object.hasOwn(req.body, "recordVersion")) {
			if (!Number.isSafeInteger(req.body.recordVersion) || req.body.recordVersion < 0) return res.status(400).json({ error: "Invalid record version" });
			if (req.body.recordVersion !== (entry.__v ?? 0)) return res.status(409).json({ error: "This problem changed during editing. Refresh and try again." });
		}
		const wasSolved = entry.state === "Solved";
		entry.set(copyFields(req.body, problemFields));
		if (Object.hasOwn(req.body, "recallRating")) {
			const review = nextReview(req.body.reviewDay, req.body.recallRating, entry.reviews.at(-1));
			entry.reviewOn = review.nextOn;
			entry.reviews = [...entry.reviews, review].slice(-500);
		}
		if (entry.state === "Solved" && !wasSolved) entry.solvedAt = new Date();
		if (entry.state !== "Solved") entry.solvedAt = null;
		await entry.save();
		res.json(entry);
	} catch (err) {
		if (err.name === "VersionError") {
			return res.status(409).json({ error: "This problem changed during editing. Refresh and try again." });
		}
		res.status(400).json({ error: err.message });
	}
});

// ===================== APPLICATION ROUTES =====================

app.get("/applications", authMiddleware, async (req, res) => {
	try {
		const data = await Application.find({ userId: req.user.userId }).sort({ createdAt: -1 });
		res.json(data);
	} catch (err) {
		res.status(500).json({ error: "Could not load applications" });
	}
});

app.post("/applications", authMiddleware, async (req, res) => {
	try {
		const entry = await Application.create({
			...copyFields(req.body, applicationFields),
			timeline: timelineEvents(null, req.body),
			id: req.body.id || Date.now(),
			userId: req.user.userId
		});
		res.status(201).json(entry);
	} catch (err) {
		res.status(400).json({ error: err.message });
	}
});

app.delete("/applications/:id", authMiddleware, resolveLegacyId(Application), deleteOwnedRecord(Application, "Application"));

app.put("/applications/:id", authMiddleware, resolveLegacyId(Application), async (req, res) => {
	try {
		const entry = await Application.findOne(entryFilter(req));
		if (!entry) return res.status(404).json({ error: "Application not found" });
		if (Object.hasOwn(req.body, "recordVersion")) {
			if (!Number.isSafeInteger(req.body.recordVersion) || req.body.recordVersion < 0) return res.status(400).json({ error: "Invalid record version" });
			if (req.body.recordVersion !== (entry.__v ?? 0)) return res.status(409).json({ error: "This application changed. Reload and try again." });
		}
		if (Object.hasOwn(req.body, "roundVersion") && req.body.roundVersion !== (entry.__v ?? 0)) {
			return res.status(409).json({ error: "This application changed. Reload and try again." });
		}
		const before = entry.toObject();
		entry.set(copyFields(req.body, applicationFields));
		if (Object.hasOwn(req.body, "rounds")) entry.rounds = await validatedRounds(req.body.rounds, entry);
		entry.timeline = [...entry.timeline, ...timelineEvents(before, entry)].slice(-500);
		await entry.save();
		res.json(entry);
	} catch (err) {
		if (err.name === "VersionError") return res.status(409).json({ error: "This application changed. Reload and try again." });
		res.status(400).json({ error: err.message });
	}
});

app.get("/sheets", authMiddleware, async (req, res) => {
	res.json(await Sheet.find({ userId: req.user.userId }).sort({ createdAt: -1 }));
});

app.post("/sheets", authMiddleware, async (req, res) => {
	try {
		const fields = copyFields(req.body, ["title"]);
		const userId = req.user.userId;
		const problemIds = await ownedProblemIds(req.body.problemIds, userId);
		res.status(201).json(await Sheet.create({ ...fields, problemIds, userId }));
	} catch (err) {
		res.status(400).json({ error: err.message });
	}
});

app.put("/sheets/:id", authMiddleware, async (req, res) => {
	try {
		const sheet = await Sheet.findOne(entryFilter(req));
		if (!sheet) return res.status(404).json({ error: "Study sheet not found." });
		const fields = copyFields(req.body, ["title"]);
		const problemIds = await ownedProblemIds(req.body.problemIds, req.user.userId);
		let versionFilter = {};
		if (Object.hasOwn(req.body, "recordVersion")) {
			const version = req.body.recordVersion;
			if (!Number.isSafeInteger(version) || version < 0) return res.status(400).json({ error: "Invalid record version" });
			versionFilter = version === 0 ? { $or: [{ __v: 0 }, { __v: { $exists: false } }] } : { __v: version };
		}
		const updated = await Sheet.findOneAndUpdate({ _id: sheet._id, userId: req.user.userId, ...versionFilter },
			{ $set: { ...fields, problemIds }, $inc: { __v: 1 } }, { new: true, runValidators: true });
		if (!updated) return res.status(409).json({ error: "This study sheet changed. Reload and try again." });
		return res.json(updated);
	} catch (err) {
		res.status(400).json({ error: err.message });
	}
});

app.delete("/sheets/:id", authMiddleware, deleteOwnedRecord(Sheet, "Study sheet"));

app.use((req, res) => {
	res.status(404).json({ error: "Route not found", code: "NOT_FOUND" });
});

app.use((err, req, res, next) => {
	if (res.headersSent) return next(err);
	if (err.type === "entity.parse.failed") return res.status(400).json({ error: "Malformed JSON", code: "INVALID_JSON" });
	if (err.type === "entity.too.large") return res.status(413).json({ error: "Request is too large", code: "PAYLOAD_TOO_LARGE" });
	console.error(JSON.stringify({
		time: new Date().toISOString(),
		level: "error",
		event: "unhandled_error",
		requestId: req.requestId ?? null,
		error: err?.name ?? "Error"
	}));
	res.status(500).json({ error: "Internal server error", code: "INTERNAL_ERROR" });
});

