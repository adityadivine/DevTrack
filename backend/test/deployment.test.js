const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");

const root = path.resolve(__dirname, "../..");
const liveOrigin = process.env.DEVTRACK_TEST_URL;
const run = promisify(execFile);

test("container image and staging compose stack use production defaults and a replica set", () => {
	const dockerfile = fs.readFileSync(path.join(root, "Dockerfile"), "utf8");
	for (const expected of [
		"FROM node:22", "npm --prefix backend ci", "npm --prefix backend run build:blink",
		"NODE_ENV=production", "npm ci --omit=dev", "USER node", "HEALTHCHECK",
		"tools/healthcheck.js", "COPY --from=build /app/frontend /app/frontend"
	]) {
		assert.ok(dockerfile.includes(expected), "Dockerfile must include " + expected);
	}
	const compose = fs.readFileSync(path.join(root, "docker-compose.staging.yml"), "utf8");
	for (const expected of [
		"mongo:8.0", "\"--replSet\", \"rs0\"", "rs.initiate", "isWritablePrimary",
		"service_completed_successfully", "MONGODB_URI: mongodb://mongo:27017/devtrack_staging?replicaSet=rs0",
		"NODE_ENV: production", "JWT_SECRET: ${STAGING_JWT_SECRET:?", "stop_grace_period: 15s",
		"127.0.0.1:${STAGING_PORT:-3000}:3000", "tools/healthcheck.js"
	]) {
		assert.ok(compose.includes(expected), "staging compose must include " + expected);
	}
	for (const forbidden of ["DEVTRACK_TEST_RATE_LIMITS", "DEVTRACK_AUTH_TOKEN_RESPONSE", "DEVTRACK_DEV_MAIL", "GOOGLE_CERTS_URL"]) {
		assert.equal(compose.includes(forbidden), false, "staging compose must not set " + forbidden);
	}
	const ignore = fs.readFileSync(path.join(root, ".gitignore"), "utf8");
	assert.match(ignore, /staging\.env/);
	const example = fs.readFileSync(path.join(root, "staging.env.example"), "utf8");
	for (const expected of ["STAGING_JWT_SECRET=", "STAGING_APP_ORIGIN=", "STAGING_GOOGLE_CLIENT_ID=", "STAGING_MAIL_ENDPOINT=", "STAGING_MAIL_API_KEY=", "STAGING_MAIL_FROM="]) {
		assert.ok(example.includes(expected), "staging.env.example must include " + expected);
	}
	const dockerignore = fs.readFileSync(path.join(root, ".dockerignore"), "utf8");
	for (const expected of ["backend/node_modules", "backend/.env", "frontend/blink/*-worker.js", "staging.env"]) {
		assert.ok(dockerignore.includes(expected), ".dockerignore must include " + expected);
	}
});

test("health and smoke tools reject invalid URLs before sending requests", async () => {
	for (const tool of ["healthcheck.js", "smoke.js"]) {
		await assert.rejects(run(process.execPath, [path.join(root, "backend/tools", tool), "--url", "ftp://example.test"], { timeout: 5000 }),
			error => /must (be a valid http\(s\) URL|use http or https)/.test(error.stderr));
	}
});

test("health and full smoke tools verify a live server and delete their synthetic account", {
	skip: liveOrigin ? false : "Set DEVTRACK_TEST_URL for the live health/smoke check",
	timeout: 45000
}, async () => {
	const health = await run(process.execPath, [path.join(root, "backend/tools/healthcheck.js"), "--url", liveOrigin], { timeout: 10000 });
	const healthResult = JSON.parse(health.stdout);
	assert.equal(healthResult.ok, true);
	assert.equal(healthResult.health, "ok");
	assert.equal(healthResult.ready, "ready");

	const smoke = await run(process.execPath, [path.join(root, "backend/tools/smoke.js"), "--url", liveOrigin, "--full"], { timeout: 30000 });
	const result = JSON.parse(smoke.stdout);
	assert.equal(result.ok, true);
	assert.equal(result.full, true);
	assert.equal(result.accountCycle, true);
	assert.equal(result.deleted, true);
	assert.equal(result.createdId, true);
	assert.equal(typeof result.exportAtomic, "boolean");
});
