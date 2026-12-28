const fs = require("node:fs/promises");
const path = require("node:path");
const { randomBytes } = require("node:crypto");

// Delivery is optional and feature-flagged. Messages contain account action
// links, so they are never written to application logs.
function createMailer({ env = process.env, outboxDir = path.join(__dirname, ".mail-outbox") } = {}) {
	const production = env.NODE_ENV === "production";
	const httpConfigured = Boolean(env.MAIL_API_KEY && env.MAIL_FROM && env.MAIL_ENDPOINT);
	const fileEnabled = !production && env.DEVTRACK_DEV_MAIL === "1";
	const provider = httpConfigured ? "http" : fileEnabled ? "file" : "disabled";

	async function send({ to, subject, text }) {
		if (provider === "disabled") return { delivered: false, provider };
		if (provider === "file") {
			await fs.mkdir(outboxDir, { recursive: true });
			const name = Date.now() + "-" + randomBytes(6).toString("hex") + ".json";
			await fs.writeFile(path.join(outboxDir, name), JSON.stringify({ to, subject, text, createdAt: new Date().toISOString() }, null, 2), { mode: 0o600 });
			return { delivered: true, provider };
		}
		const response = await fetch(env.MAIL_ENDPOINT, {
			method: "POST",
			headers: { "Content-Type": "application/json", Authorization: "Bearer " + env.MAIL_API_KEY },
			body: JSON.stringify({ from: env.MAIL_FROM, to: [to], subject, text }),
			signal: AbortSignal.timeout(10000)
		});
		return { delivered: response.ok, provider };
	}

	return { provider, enabled: provider !== "disabled", send };
}

module.exports = { createMailer };
