// ===================== IMPORTS =====================

const express = require("express");
const cors = require("cors");
const mongoose = require("mongoose");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const { OAuth2Client } = require("google-auth-library");
const { randomBytes } = require("node:crypto");
const path = require("node:path");
const { recallRatings, nextReview, timelineEvents } = require("../frontend/prep-rules");
const { createAuthLimiter } = require("./auth-rate-limit");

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
	provider: { type: String, enum: ["local", "google"], default: "local" }
}, { timestamps: true });

const User = mongoose.model("User", userSchema);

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
app.use(express.json({ limit: "100kb" }));
app.use(express.static(path.join(__dirname, "..", "frontend")));

// ===================== GOOGLE CLIENT =====================

const client = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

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
	res.json({ googleClientId: process.env.GOOGLE_CLIENT_ID || null });
});

// ===================== REGISTER =====================

const registrationLimiter = createAuthLimiter({ limit: 30, windowMs: 60 * 60 * 1000 });
const signInLimiter = createAuthLimiter({ skipSuccessfulRequests: true });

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

		return res.status(201).json({ message: "User registered" });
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

		const token = jwt.sign(
			{ userId: user._id.toString() },
			jwtSecret,
			{ expiresIn: process.env.JWT_EXPIRES_IN || "1d" }
		);

		return res.json({ token });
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
		if (!email || !payload.email_verified) {
			return res.status(401).json({ error: "Google account email must be verified" });
		}

		let user = await User.findOne({ email });
		if (!user) {
			user = await User.create({ name, email, provider: "google" });
		}

		const jwtToken = jwt.sign(
			{ userId: user._id.toString() },
			jwtSecret,
			{ expiresIn: process.env.JWT_EXPIRES_IN || "1d" }
		);

		return res.json({ token: jwtToken });
	} catch (err) {
		return res.status(401).json({ error: "Invalid Google token" });
	}
});

// ===================== AUTH MIDDLEWARE =====================

function authMiddleware(req, res, next) {
	res.set("Cache-Control", "private, no-store");
	const header = req.headers.authorization;
	if (!header || !header.startsWith("Bearer ")) {
		return res.status(401).json({ error: "No token provided" });
	}

	const token = header.split(" ")[1];
	try {
		const decoded = jwt.verify(token, jwtSecret, { algorithms: ["HS256"] });
		if (!mongoose.isObjectIdOrHexString(decoded.userId)) {
			return res.status(401).json({ error: "Invalid token" });
		}
		req.user = decoded;
		return next();
	} catch (err) {
		if (err.name === "TokenExpiredError") {
			return res.status(401).json({ error: "Token expired" });
		}
		return res.status(401).json({ error: "Invalid token" });
	}
}

app.get("/api/account", authMiddleware, async (req, res, next) => {
	try {
		const user = await User.findById(req.user.userId).select("name email provider createdAt updatedAt").lean();
		if (!user) return res.status(404).json({ error: "Account not found" });
		res.json(user);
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
	res.status(404).json({ error: "Route not found" });
});

app.use((err, req, res, next) => {
	if (err.type === "entity.parse.failed") return res.status(400).json({ error: "Malformed JSON" });
	if (err.type === "entity.too.large") return res.status(413).json({ error: "Request is too large" });
	console.error(err.name);
	res.status(500).json({ error: "Internal server error" });
});

