const { randomUUID } = require("node:crypto");
const { test } = require("node:test");
const assert = require("node:assert/strict");

const origin = process.env.DEVTRACK_TEST_URL;
const password = "DevTrackTest42!";
const credentials = () => ({ email: randomUUID() + "@example.test", password });

async function request(path, { method = "GET", body, token, expected = 200 } = {}) {
	const headers = {};
	if (body !== undefined) headers["Content-Type"] = "application/json";
	if (token) headers.Authorization = "Bearer " + token;
	const response = await fetch(origin + path, {
		method, headers, body: body === undefined ? undefined : JSON.stringify(body)
	});
	const result = await response.json();
	assert.equal(response.status, expected, JSON.stringify(result));
	return result;
}

async function account() {
	const identity = credentials();
	await request("/register", { method: "POST", body: { ...identity, name: "Test Developer" }, expected: 201 });
	const { token } = await request("/login", { method: "POST", body: identity });
	return token;
}

test("Mongo-backed practice and application lifecycle and owner isolation", {
	skip: origin ? false : "Set DEVTRACK_TEST_URL for a server connected to a disposable MongoDB database"
}, async () => {
	assert.equal((await request("/api/ready")).status, "ready");
	const [owner, stranger] = await Promise.all([account(), account()]);
	await request("/dsa", { expected: 401 });

	const problem = await request("/dsa", {
		method: "POST", token: owner, expected: 201,
		body: {
			problem: "Test graphs", platform: "Manual", difficulty: "Medium", state: "Attempted",
			reviewOn: "2030-02-28", notes: "Start with a queue.", tags: ["graphs"], url: "https://example.test/problem"
		}
	});
	assert.equal(problem.solvedAt, null);
	assert.equal(problem.reviewOn, "2030-02-28");
	assert.deepEqual(problem.tags, ["graphs"]);
	assert.deepEqual(await request("/dsa", { token: stranger }), []);
	await request("/dsa/" + problem._id, { method: "PUT", token: stranger, body: { state: "Solved" }, expected: 404 });
	await request("/dsa/" + problem._id, { method: "DELETE", token: stranger, expected: 404 });
	for (const body of [{ reviewOn: "2030-02-30" }, { url: "ftp://example.test" }, { tags: "graphs" }]) {
		await request("/dsa/" + problem._id, { method: "PUT", token: owner, body, expected: 400 });
	}
	const solved = await request("/dsa/" + problem._id, { method: "PUT", token: owner, body: { state: "Solved" } });
	assert.ok(Date.parse(solved.solvedAt));
	const revised = await request("/dsa/" + problem.id, { method: "PUT", token: owner, body: { reviewOn: "" } });
	assert.equal(revised.solvedAt, solved.solvedAt);
	assert.equal(revised.notes, "Start with a queue.");
	assert.equal(revised.reviewOn, "");

	const legacy = await request("/dsa", {
		method: "POST", token: owner, expected: 201,
		body: { problem: "Legacy form", platform: "Manual", difficulty: "Easy" }
	});
	assert.equal(legacy.state, "Solved");

	const application = await request("/applications", {
		method: "POST", token: owner, expected: 201,
		body: {
			company: "Example Studio", role: "Engineer", status: "Saved", followUpOn: "2030-03-01",
			notes: "Send portfolio", url: "https://example.test/jobs/1"
		}
	});
	assert.deepEqual(await request("/applications", { token: stranger }), []);
	await request("/applications/" + application._id, {
		method: "PUT", token: stranger, expected: 404, body: { status: "Rejected" }
	});
	await request("/applications/" + application._id, { method: "DELETE", token: stranger, expected: 404 });
	const advanced = await request("/applications/" + application._id, {
		method: "PUT", token: owner, body: { status: "Interview" }
	});
	assert.equal(advanced.status, "Interview");
	assert.equal(advanced.followUpOn, "2030-03-01");
	assert.equal(advanced.notes, "Send portfolio");

	await request("/applications/" + application._id, { method: "DELETE", token: owner });
	await request("/dsa/" + problem._id, { method: "DELETE", token: owner });
	await request("/dsa/" + legacy._id, { method: "DELETE", token: owner });
	assert.deepEqual(await request("/applications", { token: owner }), []);
	assert.deepEqual(await request("/dsa", { token: owner }), []);
});
