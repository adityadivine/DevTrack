// ===================== IMPORTS =====================

const express = require("express");
const cors = require("cors");
const mongoose = require("mongoose");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const { OAuth2Client } = require("google-auth-library");
const { randomBytes } = require("node:crypto");
const path = require("node:path");

require("dotenv").config({ quiet: true });

// ===================== DB CONNECTION =====================

const MONGODB_URI = process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/devtrack";

if (process.env.NODE_ENV === "production" &&
	(!process.env.JWT_SECRET || Buffer.byteLength(process.env.JWT_SECRET) < 32 ||
	 process.env.JWT_SECRET === "replace-with-a-long-random-secret")) {
	throw new Error("Configure a strong JWT_SECRET before starting in production");
}
const jwtSecret = process.env.JWT_SECRET || randomBytes(32);

mongoose.connect(MONGODB_URI, { serverSelectionTimeoutMS: 5000 })
	.then(() => console.log("MongoDB connected"))
	.catch(err => {
		console.error("MongoDB connection failed:", err.name);
		process.exitCode = 1;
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
	userId: { type: String, required: true, index: true }
}, { timestamps: true, optimisticConcurrency: true });

const DSA = mongoose.model("DSA", dsaSchema);

const appSchema = new mongoose.Schema({
	id: { type: Number },
	company: { type: String, required: true, trim: true, maxlength: 120 },
	role: { type: String, required: true, trim: true, maxlength: 120 },
	status: { type: String, required: true, enum: applicationStages },
	notes: notesField,
	url: linkField,
	followUpOn: dateField,
	userId: { type: String, required: true, index: true }
}, { timestamps: true });

const Application = mongoose.model("Application", appSchema);

// ===================== APP SETUP =====================

const app = express();
app.disable("x-powered-by");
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

app.listen(PORT, () => {
	console.log(`Server running on port ${PORT}`);
});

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

app.post("/register", async (req, res) => {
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

app.post("/login", async (req, res) => {
	try {
		const email = String(req.body.email || "").trim().toLowerCase();
		const password = String(req.body.password || "");

		if (!email || !password) return res.status(400).json({ error: "Missing fields" });

		const user = await User.findOne({ email });
		if (!user || user.provider === "google") {
			return res.status(401).json({ error: "Invalid credentials" });
		}

		const isMatch = await bcrypt.compare(password, user.password || "");
		if (!isMatch) return res.status(401).json({ error: "Invalid credentials" });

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

app.post("/auth/google", async (req, res) => {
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

// ===================== DSA ROUTES =====================

function entryFilter(req) {
	const { id } = req.params;
	const owner = { userId: req.user.userId };
	if (mongoose.isObjectIdOrHexString(id)) return { ...owner, _id: id };
	return { ...owner, id: /^\d+$/.test(id) ? Number(id) : -1 };
}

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
const applicationFields = ["company", "role", "status", "notes", "url", "followUpOn"];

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

app.delete("/dsa/:id", authMiddleware, async (req, res) => {
	const deleted = await DSA.findOneAndDelete(entryFilter(req));
	if (!deleted) return res.status(404).json({ error: "DSA entry not found" });
	res.json({ message: "Deleted" });
});

app.put("/dsa/:id", authMiddleware, async (req, res) => {
	try {
		const entry = await DSA.findOne(entryFilter(req));
		if (!entry) return res.status(404).json({ error: "DSA entry not found" });
		const wasSolved = entry.state === "Solved";
		entry.set(copyFields(req.body, problemFields));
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
			id: req.body.id || Date.now(),
			userId: req.user.userId
		});
		res.status(201).json(entry);
	} catch (err) {
		res.status(400).json({ error: err.message });
	}
});

app.delete("/applications/:id", authMiddleware, async (req, res) => {
	const deleted = await Application.findOneAndDelete(entryFilter(req));
	if (!deleted) return res.status(404).json({ error: "Application not found" });
	res.json({ message: "Deleted" });
});

app.put("/applications/:id", authMiddleware, async (req, res) => {
	try {
		const updated = await Application.findOneAndUpdate(
			entryFilter(req),
			copyFields(req.body, applicationFields),
			{ returnDocument: "after", runValidators: true }
		);
		if (!updated) return res.status(404).json({ error: "Application not found" });
		res.json(updated);
	} catch (err) {
		res.status(400).json({ error: err.message });
	}
});

app.use((req, res) => {
	res.status(404).json({ error: "Route not found" });
});

app.use((err, req, res, next) => {
	if (err.type === "entity.parse.failed") return res.status(400).json({ error: "Malformed JSON" });
	if (err.type === "entity.too.large") return res.status(413).json({ error: "Request is too large" });
	console.error(err.name);
	res.status(500).json({ error: "Internal server error" });
});

