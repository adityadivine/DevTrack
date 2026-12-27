// ===================== IMPORTS =====================

const express = require("express");
const cors = require("cors");
const mongoose = require("mongoose");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const { OAuth2Client } = require("google-auth-library");

require("dotenv").config();

// ===================== DB CONNECTION =====================

const MONGODB_URI = process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/devtrack";

if (!process.env.JWT_SECRET && process.env.NODE_ENV === "production") {
	throw new Error("JWT_SECRET is required in production");
}

mongoose.connect(MONGODB_URI)
	.then(() => console.log("MongoDB connected"))
	.catch(err => {
		console.error("MongoDB connection failed:", err.message);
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

const dsaSchema = new mongoose.Schema({
	id: { type: Number },
	problem: { type: String, required: true, trim: true, maxlength: 200 },
	platform: { type: String, required: true, trim: true, maxlength: 80 },
	difficulty: { type: String, required: true, enum: ["Easy", "Medium", "Hard"] },
	userId: { type: String, required: true, index: true }
}, { timestamps: true });

const DSA = mongoose.model("DSA", dsaSchema);

const appSchema = new mongoose.Schema({
	id: { type: Number },
	company: { type: String, required: true, trim: true, maxlength: 120 },
	role: { type: String, required: true, trim: true, maxlength: 120 },
	status: { type: String, required: true, enum: ["Applied", "OA", "Interview", "Offer", "Rejected"] },
	userId: { type: String, required: true, index: true }
}, { timestamps: true });

const Application = mongoose.model("Application", appSchema);

// ===================== APP SETUP =====================

const app = express();
const allowedOrigins = (process.env.CORS_ORIGINS || "http://localhost:5500,http://127.0.0.1:5500")
	.split(",")
	.map(origin => origin.trim())
	.filter(Boolean);

app.use(cors({
	origin(origin, callback) {
		if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
		return callback(new Error("Origin not allowed by CORS"));
	}
}));
app.use(express.json({ limit: "100kb" }));

// ===================== GOOGLE CLIENT =====================

const client = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

// ===================== SERVER =====================

const PORT = Number(process.env.PORT) || 3000;

app.listen(PORT, () => {
	console.log(`Server running on port ${PORT}`);
});

app.get("/", (req, res) => {
	res.json({ status: "ok", service: "DevTrack API" });
});

app.get("/api/health", (req, res) => {
	res.json({
		status: "ok",
		database: mongoose.connection.readyState === 1 ? "connected" : "not-connected"
	});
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
		if (!/^\S+@\S+\.\S+$/.test(email)) {
			return res.status(400).json({ error: "Enter a valid email" });
		}
		if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
			return res.status(400).json({ error: "Password must contain 8 characters, letters, and numbers" });
		}

		const existing = await User.findOne({ email });
		if (existing) return res.status(409).json({ error: "User already exists" });

		const hashedPassword = await bcrypt.hash(password, 10);
		const user = new User({ name, email, password: hashedPassword, provider: "local" });
		await user.save();

		return res.status(201).json({ message: "User registered" });
	} catch (err) {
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
			process.env.JWT_SECRET || "dev-only-change-this-secret",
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
		if (!email) return res.status(401).json({ error: "Google account has no email" });

		let user = await User.findOne({ email });
		if (!user) {
			user = await User.create({ name, email, provider: "google" });
		}

		const jwtToken = jwt.sign(
			{ userId: user._id.toString() },
			process.env.JWT_SECRET || "dev-only-change-this-secret",
			{ expiresIn: process.env.JWT_EXPIRES_IN || "1d" }
		);

		return res.json({ token: jwtToken });
	} catch (err) {
		return res.status(401).json({ error: "Invalid Google token" });
	}
});

// ===================== AUTH MIDDLEWARE =====================

function authMiddleware(req, res, next) {
	const header = req.headers.authorization;
	if (!header || !header.startsWith("Bearer ")) {
		return res.status(401).json({ error: "No token provided" });
	}

	const token = header.split(" ")[1];
	try {
		const decoded = jwt.verify(token, process.env.JWT_SECRET || "dev-only-change-this-secret");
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
			id: req.body.id || Date.now(),
			problem: req.body.problem,
			platform: req.body.platform,
			difficulty: req.body.difficulty,
			userId: req.user.userId
		});
		res.status(201).json(entry);
	} catch (err) {
		res.status(400).json({ error: err.message });
	}
});

app.delete("/dsa/:id", authMiddleware, async (req, res) => {
	const deleted = await DSA.findOneAndDelete({ id: Number(req.params.id), userId: req.user.userId });
	if (!deleted) return res.status(404).json({ error: "DSA entry not found" });
	res.json({ message: "Deleted" });
});

app.put("/dsa/:id", authMiddleware, async (req, res) => {
	try {
		const updated = await DSA.findOneAndUpdate(
			{ id: Number(req.params.id), userId: req.user.userId },
			{
				problem: req.body.problem,
				platform: req.body.platform,
				difficulty: req.body.difficulty
			},
			{ new: true, runValidators: true }
		);
		if (!updated) return res.status(404).json({ error: "DSA entry not found" });
		res.json(updated);
	} catch (err) {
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
			id: req.body.id || Date.now(),
			company: req.body.company,
			role: req.body.role,
			status: req.body.status,
			userId: req.user.userId
		});
		res.status(201).json(entry);
	} catch (err) {
		res.status(400).json({ error: err.message });
	}
});

app.delete("/applications/:id", authMiddleware, async (req, res) => {
	const deleted = await Application.findOneAndDelete({ id: Number(req.params.id), userId: req.user.userId });
	if (!deleted) return res.status(404).json({ error: "Application not found" });
	res.json({ message: "Deleted" });
});

app.put("/applications/:id", authMiddleware, async (req, res) => {
	try {
		const updated = await Application.findOneAndUpdate(
			{ id: Number(req.params.id), userId: req.user.userId },
			{
				company: req.body.company,
				role: req.body.role,
				status: req.body.status
			},
			{ new: true, runValidators: true }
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
	console.error(err.message);
	res.status(500).json({ error: "Internal server error" });
});

